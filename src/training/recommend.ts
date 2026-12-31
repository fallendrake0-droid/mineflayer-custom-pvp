import { clampDifficulty, DifficultyLevel, DrillMetadata, SkillTag } from './types';
import { TrainingProfile } from './storage';
import { levelInfo, skillSummary, SkillSummary } from './progression';

export interface Recommendation {
  drillId: string;
  name: string;
  reason: string;
  difficulty: DifficultyLevel;
  /** Lowest skill average that triggered the suggestion (100 when the drill is simply new). */
  weaknessScore: number;
}

/**
 * Suggest what to train next.
 *
 * Rules, in order:
 *  1. skills that are measurably weak (low average over recent sessions) map to drills that train them,
 *  2. drills that were never played are offered for breadth — but only after a weakness pass,
 *  3. everything already covered gets a repeat suggestion for the weakest skill,
 *  4. no recorded sessions → the beginner ladder.
 */
export function recommendDrills(
  profile: TrainingProfile,
  drills: readonly DrillMetadata[],
  options: { limit?: number; drillFocus?: Record<string, SkillTag[]> } = {}
): Recommendation[] {
  const limit = options.limit ?? 4;
  const focusMap: Record<string, SkillTag[]> =
    options.drillFocus ?? Object.fromEntries(drills.map((drill) => [drill.id, drill.focus]));
  const skills = skillSummary(profile, focusMap);
  const played = new Set(profile.sessions.map((entry) => entry.result.drillId));
  const recommendations: Recommendation[] = [];
  const used = new Set<string>();

  const weak = skills.filter((summary) => summary.sessions > 0 && summary.average < 75);
  for (const summary of weak) {
    for (const drill of drills) {
      if (used.has(drill.id)) continue;
      if (!drill.focus.includes(summary.skill)) continue;
      used.add(drill.id);
      recommendations.push({
        drillId: drill.id,
        name: drill.name,
        reason: `${summary.label} is your weakest measured skill (${summary.average.toFixed(1)} average over ${summary.sessions} sessions).`,
        difficulty: suggestedDifficulty(profile, drill.id),
        weaknessScore: summary.average,
      });
      break;
    }
    if (recommendations.length >= limit) break;
  }

  if (recommendations.length < limit) {
    const ladder = ['aim', 'spacing', 'combo', 'shield', 'shieldBreak', 'movement', 'reaction', 'decision'];
    for (const id of ladder) {
      if (recommendations.length >= limit) break;
      if (used.has(id) || played.has(id)) continue;
      const drill = drills.find((entry) => entry.id === id);
      if (!drill) continue;
      used.add(id);
      recommendations.push({
        drillId: drill.id,
        name: drill.name,
        reason: 'You have not trained this skill yet.',
        difficulty: 1,
        weaknessScore: 100,
      });
    }
  }

  if (recommendations.length < limit && skills.length > 0) {
    for (const summary of skills) {
      if (recommendations.length >= limit) break;
      const drill = drills.find((entry) => entry.focus.includes(summary.skill) && !used.has(entry.id));
      if (!drill) continue;
      used.add(drill.id);
      recommendations.push({
        drillId: drill.id,
        name: drill.name,
        reason: `Keep building ${summary.label.toLowerCase()} (${summary.average.toFixed(1)} average).`,
        difficulty: suggestedDifficulty(profile, drill.id),
        weaknessScore: summary.average,
      });
    }
  }

  if (recommendations.length === 0) {
    recommendations.push({
      drillId: 'aim',
      name: 'Aim trainer',
      reason: 'Start with the aim ladder: it feeds every other skill.',
      difficulty: 1,
      weaknessScore: 100,
    });
  }
  return recommendations.slice(0, limit);
}

/**
 * Adaptive difficulty for one drill: two strong sessions in a row raise the level, two poor ones
 * lower it. The trainer bot never becomes easier than the player's own results justify.
 */
export function suggestedDifficulty(profile: TrainingProfile, drillId: string): DifficultyLevel {
  const recent = profile.sessions
    .filter((entry) => entry.result.drillId === drillId)
    .slice(-3)
    .map((entry) => entry.result);
  if (recent.length === 0) return clampDifficulty(profile.settings.difficulty);
  const average = recent.reduce((sum, result) => sum + result.score, 0) / recent.length;
  const current = recent[recent.length - 1].difficulty;
  if (average >= 85 && recent.length >= 2) return clampDifficulty(current + 1);
  if (average < 45) return clampDifficulty(current - 1);
  return clampDifficulty(current);
}

export interface ProgressOverview {
  level: ReturnType<typeof levelInfo>;
  sessions: number;
  totalMinutes: number;
  streak: { current: number; best: number };
  skills: SkillSummary[];
  strongest: SkillSummary | null;
  weakest: SkillSummary | null;
}

export function progressOverview(profile: TrainingProfile, drillFocus: Record<string, SkillTag[]>): ProgressOverview {
  const skills = skillSummary(profile, drillFocus);
  const measured = skills.filter((summary) => summary.sessions >= 1);
  const totalTicks = profile.sessions.reduce((sum, entry) => sum + entry.result.durationTicks, 0);
  return {
    level: levelInfo(profile.xp),
    sessions: profile.sessions.length,
    totalMinutes: Math.round(totalTicks / 1200),
    streak: { current: profile.streak.current, best: profile.streak.best },
    skills,
    strongest: measured.length > 0 ? measured[measured.length - 1] : null,
    weakest: measured.length > 0 ? measured[0] : null,
  };
}

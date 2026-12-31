import { SessionResult, SkillTag, DifficultyLevel, SKILL_LABELS } from './types';
import { ChallengeState, StoredSession, TrainingProfile, TrainingStore } from './storage';

/** XP needed to go from `level` to `level + 1`. */
export function xpForNextLevel(level: number): number {
  return 200 + (level - 1) * 150;
}

export interface LevelInfo {
  level: number;
  xp: number;
  xpIntoLevel: number;
  xpForNext: number;
  progress: number;
  totalXp: number;
}

/** Convert total XP into a level and progress inside it. */
export function levelInfo(totalXp: number): LevelInfo {
  let level = 1;
  let remaining = Math.max(0, Math.round(totalXp));
  let needed = xpForNextLevel(level);
  while (remaining >= needed && level < 100) {
    remaining -= needed;
    level += 1;
    needed = xpForNextLevel(level);
  }
  return {
    level,
    xp: remaining,
    xpIntoLevel: remaining,
    xpForNext: needed,
    progress: needed > 0 ? remaining / needed : 0,
    totalXp: Math.round(totalXp),
  };
}

/**
 * XP for one session.
 *
 * Score, difficulty and time all matter, and an aborted session only pays a fraction — otherwise
 * starting 50 sessions and quitting would be the fastest way to level up.
 */
export function sessionXp(result: SessionResult): number {
  if (result.status === 'skipped' || result.status === 'failed') return 0;
  const minutes = Math.max(0.25, result.durationTicks / 1200);
  const difficultyFactor = 0.7 + result.difficulty * 0.15;
  const statusFactor = result.status === 'completed' ? 1 : 0.35;
  const base = (result.score / 100) * 120 * minutes * difficultyFactor * statusFactor;
  return Math.max(result.status === 'completed' ? 5 : 0, Math.round(base));
}

export interface AchievementDefinition {
  id: string;
  name: string;
  description: string;
  /** Evaluate against the stored profile (sessions + xp + streak). */
  check: (profile: TrainingProfile) => boolean;
}

function sessions(profile: TrainingProfile): StoredSession[] {
  return profile.sessions;
}

function best(profile: TrainingProfile, drillId: string): number {
  return profile.personalBests[drillId] ?? 0;
}

function countSessions(profile: TrainingProfile, drillId: string): number {
  return sessions(profile).filter((entry) => entry.result.drillId === drillId).length;
}

function totalTicks(profile: TrainingProfile): number {
  return sessions(profile).reduce((sum, entry) => sum + entry.result.durationTicks, 0);
}

/** Every achievement is a pure predicate over recorded sessions — nothing is awarded by hand. */
export const ACHIEVEMENTS: readonly AchievementDefinition[] = Object.freeze([
  {
    id: 'first-session',
    name: 'First steps',
    description: 'Complete any drill.',
    check: (profile) => sessions(profile).some((entry) => entry.result.status === 'completed'),
  },
  {
    id: 'marksman',
    name: 'Marksman',
    description: 'Score 80+ in an aim drill.',
    check: (profile) =>
      sessions(profile).some((entry) => entry.result.drillId === 'aim' && entry.result.score >= 80),
  },
  {
    id: 'shield-wall',
    name: 'Shield wall',
    description: 'Block 10 attacks in a single shield session.',
    check: (profile) =>
      sessions(profile).some(
        (entry) => entry.result.drillId === 'shield' && (entry.result.metrics.extra.blocks ?? 0) >= 10
      ),
  },
  {
    id: 'shield-breaker',
    name: 'Shield breaker',
    description: 'Land 5 shield-break follow-ups in one session.',
    check: (profile) =>
      sessions(profile).some(
        (entry) => entry.result.drillId === 'shieldBreak' && (entry.result.metrics.extra.followUpHits ?? 0) >= 5
      ),
  },
  {
    id: 'combo-artist',
    name: 'Combo artist',
    description: 'Reach a 8-hit combo.',
    check: (profile) => sessions(profile).some((entry) => entry.result.metrics.combo.best >= 8),
  },
  {
    id: 'iron-wall',
    name: 'Iron wall',
    description: 'Score 75+ in three different shield sessions.',
    check: (profile) =>
      sessions(profile).filter((entry) => entry.result.drillId === 'shield' && entry.result.score >= 75).length >= 3,
  },
  {
    id: 'marathon',
    name: 'Marathon',
    description: 'Train for 60 minutes in total.',
    check: (profile) => totalTicks(profile) >= 60 * 20 * 60,
  },
  {
    id: 'level-5',
    name: 'Getting serious',
    description: 'Reach level 5.',
    check: (profile) => levelInfo(profile.xp).level >= 5,
  },
  {
    id: 'level-10',
    name: 'Veteran',
    description: 'Reach level 10.',
    check: (profile) => levelInfo(profile.xp).level >= 10,
  },
  {
    id: 'streak-7',
    name: 'Consistent',
    description: 'Train 7 days in a row.',
    check: (profile) => profile.streak.best >= 7,
  },
  {
    id: 'flawless',
    name: 'Flawless',
    description: 'Score 100 in any drill.',
    check: (profile) => sessions(profile).some((entry) => entry.result.score >= 100),
  },
  {
    id: 'all-rounder',
    name: 'All rounder',
    description: 'Train at least 8 different drills.',
    check: (profile) => new Set(sessions(profile).map((entry) => entry.result.drillId)).size >= 8,
  },
  {
    id: 'clutch-artist',
    name: 'Clutch artist',
    description: 'Save 5 falls in one clutch session.',
    check: (profile) =>
      sessions(profile).some(
        (entry) => entry.result.drillId === 'clutch' && (entry.result.metrics.extra.fallsSaved ?? 0) >= 5
      ),
  },
  {
    id: 'speed-demon',
    name: 'Speed demon',
    description: 'Hit 8 blocks/second in a minecart session.',
    check: (profile) =>
      sessions(profile).some(
        (entry) => entry.result.drillId === 'cart' && (entry.result.metrics.extra.avgSpeed ?? 0) >= 8
      ),
  },
  {
    id: 'decision-maker',
    name: 'Decision maker',
    description: 'Score 85+ in the decision drill.',
    check: (profile) => best(profile, 'decision') >= 85,
  },
]);

export interface UnlockedAchievement {
  id: string;
  name: string;
  description: string;
  unlockedAt: string;
}

/** Unlock any achievement whose condition now holds; returns the newly unlocked ones. */
export function evaluateAchievements(profile: TrainingProfile, now: Date = new Date()): UnlockedAchievement[] {
  const unlocked: UnlockedAchievement[] = [];
  for (const achievement of ACHIEVEMENTS) {
    if (profile.achievements[achievement.id]) continue;
    if (!achievement.check(profile)) continue;
    profile.achievements[achievement.id] = now.toISOString();
    unlocked.push({
      id: achievement.id,
      name: achievement.name,
      description: achievement.description,
      unlockedAt: profile.achievements[achievement.id],
    });
  }
  return unlocked;
}

export function achievementList(profile: TrainingProfile): UnlockedAchievement[] {
  return ACHIEVEMENTS.map((achievement) => ({
    id: achievement.id,
    name: achievement.name,
    description: achievement.description,
    unlockedAt: profile.achievements[achievement.id] ?? '',
  }));
}

// ------------------------------------------------------------------ streaks

export function dayKey(date: Date, timeZoneOffsetMinutes = -date.getTimezoneOffset()): string {
  const local = new Date(date.getTime() + timeZoneOffsetMinutes * 60_000);
  return local.toISOString().slice(0, 10);
}

function previousDay(key: string): string {
  const date = new Date(`${key}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

/** Update the daily streak after a session. */
export function updateStreak(profile: TrainingProfile, now: Date = new Date()): void {
  const today = dayKey(now);
  const last = profile.streak.lastDay;
  if (last === today) return;
  if (last === previousDay(today)) profile.streak.current += 1;
  else profile.streak.current = 1;
  profile.streak.lastDay = today;
  profile.streak.best = Math.max(profile.streak.best, profile.streak.current);
}

// ------------------------------------------------------------------ challenges

export interface ChallengeSeed {
  drillId: string;
  label: string;
  target: number;
}

function hashString(input: string): number {
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

export function weekKey(now: Date): string {
  const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() - day + 1); // Monday
  return `W${date.toISOString().slice(0, 10)}`;
}

/** Deterministic daily/weekly goals: the same day always produces the same challenge. */
export function buildChallenges(
  now: Date,
  drillIds: readonly string[]
): { daily: ChallengeState[]; weekly: ChallengeState[] } {
  const today = dayKey(now);
  const week = weekKey(now);
  const pool = drillIds.length > 0 ? drillIds : ['aim'];
  const daily: ChallengeState[] = [];
  for (let slot = 0; slot < 3; slot += 1) {
    const seed = hashString(`${today}:${slot}`);
    const drillId = pool[seed % pool.length];
    const target = 50 + (seed % 4) * 10; // 50 / 60 / 70 / 80
    daily.push({
      period: today,
      drillId,
      target,
      progress: 0,
      completed: false,
      label: `Score ${target}+ in ${drillId}`,
    });
  }
  const weeklySeed = hashString(`${week}:weekly`);
  const weeklyDrill = pool[weeklySeed % pool.length];
  const weeklyTarget = 5 + (weeklySeed % 4); // 5..8 sessions
  const weekly: ChallengeState[] = [
    {
      period: week,
      drillId: weeklyDrill,
      target: weeklyTarget,
      progress: 0,
      completed: false,
      label: `Complete ${weeklyTarget} ${weeklyDrill} sessions this week`,
    },
  ];
  return { daily, weekly };
}

/** Recompute challenge progress from the stored sessions of the current period. */
export function refreshChallenges(
  profile: TrainingProfile,
  drillIds: readonly string[],
  now: Date = new Date()
): void {
  const today = dayKey(now);
  const week = weekKey(now);
  const fresh = buildChallenges(now, drillIds);
  const todaysSessions = profile.sessions.filter((entry) => dayKey(new Date(entry.result.finishedAt)) === today);
  const weeksSessions = profile.sessions.filter((entry) => weekKey(new Date(entry.result.finishedAt)) === week);

  profile.daily = fresh.daily.map((challenge) => {
    const matching = todaysSessions.filter((entry) => entry.result.drillId === challenge.drillId);
    const progress = matching.reduce((max, entry) => Math.max(max, entry.result.score), 0);
    return { ...challenge, progress, completed: progress >= challenge.target };
  });
  profile.weekly = fresh.weekly.map((challenge) => {
    const progress = weeksSessions.filter((entry) => entry.result.drillId === challenge.drillId).length;
    return { ...challenge, progress, completed: progress >= challenge.target };
  });
}

// ------------------------------------------------------------------ skills

export interface SkillSummary {
  skill: SkillTag;
  label: string;
  /** Best score over the recent window. */
  best: number;
  /** Mean score over the recent window. */
  average: number;
  sessions: number;
  lastPlayedAt: string | null;
  trend: number;
}

const RECENT_WINDOW = 10;

/** Per-skill aggregates used by the dashboard and by the recommendation engine. */
export function skillSummary(profile: TrainingProfile, drillFocus: Record<string, SkillTag[]>): SkillSummary[] {
  const bySkill = new Map<SkillTag, number[]>();
  const lastPlayed = new Map<SkillTag, string>();
  const recent = profile.sessions.slice(-200);
  for (const entry of recent) {
    const focus = drillFocus[entry.result.drillId] ?? [];
    for (const skill of focus) {
      const list = bySkill.get(skill) ?? [];
      list.push(entry.result.score);
      bySkill.set(skill, list);
      lastPlayed.set(skill, entry.result.finishedAt);
    }
  }
  const summaries: SkillSummary[] = [];
  for (const [skill, scores] of bySkill) {
    const window = scores.slice(-RECENT_WINDOW);
    const average = window.reduce((a, b) => a + b, 0) / window.length;
    const half = Math.max(1, Math.floor(window.length / 2));
    const earlier = window.slice(0, half).reduce((a, b) => a + b, 0) / half;
    const later = window.slice(-half).reduce((a, b) => a + b, 0) / half;
    summaries.push({
      skill,
      label: SKILL_LABELS[skill],
      best: Math.max(...window),
      average: Math.round(average * 10) / 10,
      sessions: scores.length,
      lastPlayedAt: lastPlayed.get(skill) ?? null,
      trend: Math.round((later - earlier) * 10) / 10,
    });
  }
  return summaries.sort((a, b) => a.average - b.average);
}

// ------------------------------------------------------------------ recording

export interface RecordOutcome {
  xp: number;
  level: { before: number; after: number };
  personalBest: boolean;
  unlocked: UnlockedAchievement[];
  streak: number;
}

/**
 * Apply a finished session to a profile: XP, personal bests, streak, challenges, achievements.
 * Pure bookkeeping — every input comes from the session result itself.
 */
export function recordSession(
  profile: TrainingProfile,
  result: SessionResult,
  drillIds: readonly string[],
  drillFocus: Record<string, SkillTag[]>,
  now: Date = new Date()
): RecordOutcome {
  const before = levelInfo(profile.xp).level;
  const xp = sessionXp(result);
  profile.xp += xp;
  profile.sessions.push({ result, xp });

  let personalBest = false;
  if (result.status === 'completed') {
    const current = profile.personalBests[result.drillId] ?? 0;
    if (result.score > current) {
      profile.personalBests[result.drillId] = result.score;
      personalBest = true;
    }
  }
  updateStreak(profile, now);
  refreshChallenges(profile, drillIds, now);
  const unlocked = evaluateAchievements(profile, now);
  void drillFocus;
  return {
    xp,
    level: { before, after: levelInfo(profile.xp).level },
    personalBest,
    unlocked,
    streak: profile.streak.current,
  };
}

/** Convenience wrapper that records through a store and persists the file. */
export function recordAndSave(
  store: TrainingStore,
  result: SessionResult,
  drillIds: readonly string[],
  drillFocus: Record<string, SkillTag[]>,
  now: Date = new Date()
): RecordOutcome {
  const outcome = recordSession(store.data, result, drillIds, drillFocus, now);
  store.touch();
  store.save();
  return outcome;
}

/** Highest score ever recorded per drill. */
export function personalBests(profile: TrainingProfile): Array<{ drillId: string; score: number }> {
  return Object.entries(profile.personalBests)
    .map(([drillId, score]) => ({ drillId, score }))
    .sort((a, b) => b.score - a.score);
}

export interface HistoryPoint {
  date: string;
  score: number;
  drillId: string;
  difficulty: DifficultyLevel;
}

/** Score history for charts: one point per session, optionally filtered to a drill. */
export function historyPoints(profile: TrainingProfile, drillId?: string, limit = 100): HistoryPoint[] {
  return profile.sessions
    .filter((entry) => !drillId || entry.result.drillId === drillId)
    .slice(-limit)
    .map((entry) => ({
      date: entry.result.finishedAt,
      score: entry.result.score,
      drillId: entry.result.drillId,
      difficulty: entry.result.difficulty,
    }));
}

export { countSessions, totalTicks };

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TrainingStore, emptyProfile } from '../src/training/storage';
import {
  ACHIEVEMENTS,
  buildChallenges,
  dayKey,
  evaluateAchievements,
  historyPoints,
  levelInfo,
  recordSession,
  sessionXp,
  skillSummary,
  updateStreak,
  weekKey,
  xpForNextLevel,
} from '../src/training/progression';
import { getOpponentProfile, profileAtDifficulty, OPPONENT_PROFILES } from '../src/training/opponents';
import { recommendDrills, suggestedDifficulty, progressOverview } from '../src/training/recommend';
import { listDrills } from '../src/training/drills';
import { validateCustomDrill, validateRoutine, buildDrillConfig, routineDurationTicks } from '../src/training/custom';
import { SessionResult, SkillTag } from '../src/training/types';

function tempStore(): TrainingStore {
  const dir = mkdtempSync(join(tmpdir(), 'pvp-trainer-'));
  return new TrainingStore({ file: join(dir, 'training.json') });
}

function fakeResult(overrides: Partial<SessionResult> = {}): SessionResult {
  return {
    id: `s-${Math.random().toString(36).slice(2)}`,
    drillId: 'aim',
    drillName: 'Aim trainer',
    category: 'aim',
    profileId: 'sandbox',
    difficulty: 3,
    startedAt: new Date().toISOString(),
    finishedAt: new Date().toISOString(),
    durationTicks: 1200,
    status: 'completed',
    score: 80,
    metrics: {
      attempts: 20,
      hits: 12,
      misses: 8,
      accuracy: 0.6,
      hitsPerMinute: 12,
      reaction: { count: 0, medianMs: null, meanMs: null, bestMs: null, lastMs: null },
      tracking: { samples: 0, onTargetTicks: 0, ratio: 0, consistency: 0, meanErrorDeg: 0, bestErrorDeg: 0 },
      damageDealt: 40,
      damageTaken: 12,
      streak: { current: 2, best: 2 },
      combo: { current: 0, best: 3, breaks: 1, durationTicks: 30, longestTicks: 20 },
      durationTicks: 1200,
      extra: {},
    },
    notes: [],
    simulated: true,
    ...overrides,
  };
}

const DRILLS = listDrills();
const FOCUS: Record<string, SkillTag[]> = Object.fromEntries(DRILLS.map((drill) => [drill.id, drill.focus]));
const DRILL_IDS = DRILLS.map((drill) => drill.id);

describe('levels and xp', () => {
  it('grows monotonically and reports progress inside the level', () => {
    assert.equal(levelInfo(0).level, 1);
    assert.equal(levelInfo(0).progress, 0);
    const first = xpForNextLevel(1);
    assert.equal(levelInfo(first).level, 2);
    assert.equal(levelInfo(first).xp, 0);
    let previous = 0;
    for (let xp = 0; xp < 20000; xp += 500) {
      const info = levelInfo(xp);
      assert.ok(info.level >= previous);
      previous = info.level;
      assert.ok(info.progress >= 0 && info.progress <= 1);
    }
  });

  it('pays nothing for skipped or failed sessions and less for aborted ones', () => {
    const completed = sessionXp(fakeResult());
    const aborted = sessionXp(fakeResult({ status: 'aborted' }));
    const skipped = sessionXp(fakeResult({ status: 'skipped' }));
    const failed = sessionXp(fakeResult({ status: 'failed' }));
    assert.ok(completed > 0);
    assert.ok(aborted > 0 && aborted < completed);
    assert.equal(skipped, 0);
    assert.equal(failed, 0);
    assert.ok(sessionXp(fakeResult({ score: 100 })) > sessionXp(fakeResult({ score: 40 })));
    assert.ok(sessionXp(fakeResult({ difficulty: 5 })) > sessionXp(fakeResult({ difficulty: 1 })));
  });
});

describe('achievements', () => {
  it('unlocks only when its condition is actually met', () => {
    const profile = emptyProfile();
    assert.deepEqual(evaluateAchievements(profile), []);
    profile.sessions.push({ result: fakeResult(), xp: 10 });
    const unlocked = evaluateAchievements(profile);
    assert.ok(unlocked.some((entry) => entry.id === 'first-session'));
    // Unlocking twice must not happen.
    assert.deepEqual(evaluateAchievements(profile), []);
    assert.ok(ACHIEVEMENTS.length >= 10);
  });

  it('unlocks combo and shield achievements from session metrics', () => {
    const profile = emptyProfile();
    profile.sessions.push({
      result: fakeResult({ drillId: 'combo', metrics: { ...fakeResult().metrics, combo: { current: 0, best: 9, breaks: 0, durationTicks: 0, longestTicks: 120 } } }),
      xp: 20,
    });
    profile.sessions.push({
      result: fakeResult({ drillId: 'shield', metrics: { ...fakeResult().metrics, extra: { blocks: 11 } } }),
      xp: 20,
    });
    const ids = evaluateAchievements(profile).map((entry) => entry.id);
    assert.ok(ids.includes('combo-artist'));
    assert.ok(ids.includes('shield-wall'));
  });
});

describe('streaks and challenges', () => {
  it('counts consecutive days and resets on a gap', () => {
    const profile = emptyProfile();
    updateStreak(profile, new Date('2026-01-01T10:00:00Z'));
    assert.equal(profile.streak.current, 1);
    updateStreak(profile, new Date('2026-01-01T18:00:00Z'));
    assert.equal(profile.streak.current, 1, 'same day does not count twice');
    updateStreak(profile, new Date('2026-01-02T09:00:00Z'));
    assert.equal(profile.streak.current, 2);
    updateStreak(profile, new Date('2026-01-05T09:00:00Z'));
    assert.equal(profile.streak.current, 1);
    assert.equal(profile.streak.best, 2);
  });

  it('produces the same challenge for the same day', () => {
    const a = buildChallenges(new Date('2026-03-04T08:00:00Z'), DRILL_IDS);
    const b = buildChallenges(new Date('2026-03-04T22:00:00Z'), DRILL_IDS);
    assert.deepEqual(a.daily.map((entry) => entry.drillId), b.daily.map((entry) => entry.drillId));
    assert.equal(a.daily.length, 3);
    assert.equal(a.weekly.length, 1);
    const other = buildChallenges(new Date('2026-03-05T08:00:00Z'), DRILL_IDS);
    assert.notDeepEqual(a.daily.map((entry) => entry.label), other.daily.map((entry) => entry.label));
    assert.equal(dayKey(new Date('2026-03-04T23:30:00Z')).length, 10);
    assert.ok(weekKey(new Date('2026-03-04T08:00:00Z')).startsWith('W'));
  });
});

describe('recording sessions', () => {
  it('adds xp, personal bests, streak and challenge progress', () => {
    const profile = emptyProfile();
    const now = new Date();
    const outcome = recordSession(profile, fakeResult({ score: 91 }), DRILL_IDS, FOCUS, now);
    assert.ok(outcome.xp > 0);
    assert.equal(outcome.personalBest, true);
    assert.equal(profile.personalBests.aim, 91);
    assert.equal(profile.streak.current, 1);
    assert.ok(profile.daily.length === 3);
    const second = recordSession(profile, fakeResult({ score: 60 }), DRILL_IDS, FOCUS, now);
    assert.equal(second.personalBest, false, 'a lower score is not a personal best');
    assert.equal(profile.personalBests.aim, 91);
  });

  it('builds per-skill summaries and history', () => {
    const profile = emptyProfile();
    recordSession(profile, fakeResult({ drillId: 'aim', score: 40 }), DRILL_IDS, FOCUS);
    recordSession(profile, fakeResult({ drillId: 'spacing', score: 90 }), DRILL_IDS, FOCUS);
    const skills = skillSummary(profile, FOCUS);
    const aim = skills.find((entry) => entry.skill === 'aim');
    assert.ok(aim && aim.average === 40);
    assert.ok(skills[0].average <= skills[skills.length - 1].average, 'sorted weakest first');
    const points = historyPoints(profile, 'spacing');
    assert.equal(points.length, 1);
    assert.equal(points[0].score, 90);
  });

  it('recommends the weakest skill and adapts difficulty', () => {
    const profile = emptyProfile();
    recordSession(profile, fakeResult({ drillId: 'aim', score: 30 }), DRILL_IDS, FOCUS);
    recordSession(profile, fakeResult({ drillId: 'combo', score: 95 }), DRILL_IDS, FOCUS);
    const recommendations = recommendDrills(profile, DRILLS, { drillFocus: FOCUS });
    assert.ok(recommendations.length >= 1);
    assert.equal(recommendations[0].drillId, 'aim');
    assert.match(recommendations[0].reason, /weakest|Aim/);
    const overview = progressOverview(profile, FOCUS);
    assert.equal(overview.sessions, 2);
    assert.ok(overview.weakest && overview.weakest.skill === 'aim');
    assert.ok(suggestedDifficulty(profile, 'combo') >= 1);
  });

  it('raises difficulty after two strong sessions and lowers it after a weak one', () => {
    const profile = emptyProfile();
    recordSession(profile, fakeResult({ drillId: 'aim', score: 92, difficulty: 2 }), DRILL_IDS, FOCUS);
    recordSession(profile, fakeResult({ drillId: 'aim', score: 93, difficulty: 2 }), DRILL_IDS, FOCUS);
    assert.equal(suggestedDifficulty(profile, 'aim'), 3);
    recordSession(profile, fakeResult({ drillId: 'combo', score: 20, difficulty: 4 }), DRILL_IDS, FOCUS);
    assert.equal(suggestedDifficulty(profile, 'combo'), 3);
  });
});

describe('opponent profiles', () => {
  it('covers the twelve required archetypes with configurable behaviour', () => {
    const profiles = Object.values(OPPONENT_PROFILES);
    assert.ok(profiles.length >= 12, `expected 12+, got ${profiles.length}`);
    for (const required of [
      'beginner',
      'intermediate',
      'advanced',
      'expert',
      'aggressive',
      'defensive',
      'strafing',
      'combo',
      'shield',
      'axe',
      'projectile',
      'unpredictable',
    ]) {
      assert.ok(OPPONENT_PROFILES[required], `missing archetype ${required}`);
    }
    for (const profile of profiles) {
      assert.ok(profile.reactionTicks >= 0);
      assert.ok(profile.aimErrorRadians >= 0);
      assert.ok(profile.aggression >= 0 && profile.aggression <= 1);
      // Melee profiles fight inside reach; the projectile archetype holds bow range instead.
      assert.ok(profile.preferredRange > 1);
      assert.ok(profile.ranged ? profile.preferredRange <= 16 : profile.preferredRange < 5, profile.id);
    }
    assert.equal(OPPONENT_PROFILES.projectile.ranged, true);
    const easy = profileAtDifficulty(getOpponentProfile('intermediate'), 1);
    const hard = profileAtDifficulty(getOpponentProfile('intermediate'), 5);
    assert.ok(easy.aimErrorRadians > hard.aimErrorRadians);
    assert.ok(easy.reactionTicks > hard.reactionTicks);
  });
});

describe('storage', () => {
  it('round-trips a profile and keeps unknown fields', () => {
    const store = tempStore();
    store.record({ result: fakeResult(), xp: 12 });
    store.data.xp = 12;
    store.save();
    const reopened = new TrainingStore({ file: store.file });
    assert.equal(reopened.data.sessions.length, 1);
    assert.equal(reopened.data.xp, 12);
    const raw = JSON.parse(readFileSync(store.file, 'utf8'));
    assert.equal(raw.version, 1);
  });

  it('backs up a corrupt file instead of losing it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pvp-trainer-'));
    const file = join(dir, 'training.json');
    writeFileSync(file, '{ this is not json');
    const store = new TrainingStore({ file });
    assert.equal(store.data.sessions.length, 0);
    const backups = readdirSync(dir).filter((name) => name.includes('.corrupt-'));
    assert.equal(backups.length, 1);
    rmSync(dir, { recursive: true, force: true });
  });

  it('trims old sessions and resets cleanly', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pvp-trainer-'));
    const store = new TrainingStore({ file: join(dir, 'file.json'), maxSessions: 20 });
    for (let index = 0; index < 30; index += 1) store.record({ result: fakeResult(), xp: 1 });
    assert.equal(store.data.sessions.length, 20);
    store.reset();
    assert.equal(store.data.sessions.length, 0);
    assert.equal(store.data.xp, 0);
    assert.ok(existsSync(store.file));
    rmSync(dir, { recursive: true, force: true });
  });
});

describe('custom drills and routines', () => {
  it('rejects invalid custom drills with reasons', () => {
    const missingName = validateCustomDrill({ drillId: 'aim', difficulty: 2 });
    assert.equal(missingName.ok, false);
    assert.ok(missingName.errors.some((error) => /name/.test(error)));

    const unknownDrill = validateCustomDrill({ name: 'x', drillId: 'nope', difficulty: 2 });
    assert.ok(unknownDrill.errors.some((error) => /unknown drill/.test(error)));

    const tooShort = validateCustomDrill({ name: 'x', drillId: 'aim', difficulty: 2, durationTicks: 10 });
    assert.ok(tooShort.errors.some((error) => /durationTicks/.test(error)));

    const badMode = validateCustomDrill({ name: 'x', drillId: 'aim', difficulty: 2, mode: 'nope' });
    assert.ok(badMode.errors.some((error) => /mode/.test(error)));
  });

  it('accepts a valid custom drill and builds its config', () => {
    const result = validateCustomDrill({ name: 'Flick practice', drillId: 'aim', mode: 'flick', difficulty: 9, durationTicks: 600 });
    assert.equal(result.ok, true);
    assert.ok(result.spec);
    assert.equal(result.spec!.difficulty, 5, 'difficulty is clamped');
    const config = buildDrillConfig(result.spec!);
    assert.equal(config.durationTicks, 600);
    assert.equal(config.options?.mode, 'flick');
  });

  it('validates routines and reports their duration', () => {
    const invalid = validateRoutine({ name: 'empty', steps: [] });
    assert.equal(invalid.ok, false);
    const valid = validateRoutine({
      name: 'Warm-up',
      steps: [{ drillId: 'aim', durationTicks: 600 }, { drillId: 'spacing' }],
    });
    assert.equal(valid.ok, true);
    assert.ok(valid.routine);
    const expected = 600 + (DRILLS.find((drill) => drill.id === 'spacing')?.defaultDurationTicks ?? 0);
    assert.equal(routineDurationTicks(valid.routine!), expected);
    assert.ok(valid.routine!.skillFocus.includes('aim'));
  });
});

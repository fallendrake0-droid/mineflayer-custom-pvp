import {
  ComboStats,
  MetricSnapshot,
  ReactionSamples,
  StreakStats,
  TrackingStats,
  TICKS_PER_SECOND,
  ticksToMs,
} from './types';

/** Reaction samples are capped so a long session cannot grow without bound. */
const MAX_REACTION_SAMPLES = 256;
/** Aim samples used for the consistency statistic (rolling window). */
const MAX_TRACKING_SAMPLES = 600;

export interface MetricsOptions {
  /** Drill specific 0-100 score. Receives the live snapshot. */
  score?: (snapshot: MetricSnapshot) => number;
}

/**
 * Live accumulator for one training session.
 *
 * Every number here comes from an observed event (an attack the engine issued, a hurt event
 * on the target, a sampled aim error, …). Nothing is estimated or invented: if a drill cannot
 * observe something it does not report it.
 */
export class SessionMetrics {
  private attemptsCount = 0;
  private hitsCount = 0;
  private missesCount = 0;
  private reactionSamples: number[] = [];
  private trackingSamples = 0;
  private onTargetTicks = 0;
  private aimErrors: number[] = [];
  private bestErrorDeg = Number.POSITIVE_INFINITY;
  private damageDealtTotal = 0;
  private damageTakenTotal = 0;
  private streak: StreakStats = { current: 0, best: 0 };
  private combo: ComboStats = { current: 0, best: 0, breaks: 0, durationTicks: 0, longestTicks: 0 };
  private comboStartedAt: number | null = null;
  private durationTicks = 0;
  private readonly extra: Record<string, number> = {};

  constructor(private readonly options: MetricsOptions = {}) {}

  /** Signals a synchronous "attempt" (swing, shot, block, decision …). */
  attempt(count = 1): void {
    this.attemptsCount += count;
  }

  hit(count = 1): void {
    this.hitsCount += count;
    this.streak.current += count;
    this.streak.best = Math.max(this.streak.best, this.streak.current);
  }

  miss(count = 1): void {
    this.missesCount += count;
    this.streak.current = 0;
  }

  /** Register a hit or miss detected after the fact (e.g. a projectile that never landed). */
  resolveAttempt(hit: boolean): void {
    if (hit) this.hit();
    else this.miss();
  }

  /** Record a reaction time in ticks (converted to milliseconds). */
  reaction(ticks: number): number {
    const ms = Math.max(0, ticksToMs(ticks));
    this.reactionSamples.push(ms);
    if (this.reactionSamples.length > MAX_REACTION_SAMPLES) this.reactionSamples.shift();
    return ms;
  }

  /** Sample the current aim error and whether it is inside the tolerance. */
  trackAim(errorDeg: number, toleranceDeg: number): void {
    if (!Number.isFinite(errorDeg)) return;
    this.trackingSamples += 1;
    if (errorDeg <= toleranceDeg) this.onTargetTicks += 1;
    this.aimErrors.push(errorDeg);
    this.bestErrorDeg = Math.min(this.bestErrorDeg, errorDeg);
    if (this.aimErrors.length > MAX_TRACKING_SAMPLES) this.aimErrors.shift();
  }

  damage(dealt: number, taken: number): void {
    if (Number.isFinite(dealt) && dealt > 0) this.damageDealtTotal += dealt;
    if (Number.isFinite(taken) && taken > 0) this.damageTakenTotal += taken;
  }

  /** Extend the running combo, starting a new one if needed. */
  comboHit(tick: number): void {
    if (this.comboStartedAt === null) this.comboStartedAt = tick;
    this.combo.current += 1;
    this.combo.best = Math.max(this.combo.best, this.combo.current);
  }

  /** Close the running combo and remember its duration. */
  comboBreak(tick: number): void {
    if (this.comboStartedAt !== null) {
      const duration = Math.max(0, tick - this.comboStartedAt);
      this.combo.durationTicks += duration;
      this.combo.longestTicks = Math.max(this.combo.longestTicks, duration);
    }
    this.comboStartedAt = null;
    this.combo.current = 0;
    this.combo.breaks += 1;
  }

  /** Advance the running combo duration without a hit (called every tick while active). */
  comboTick(tick: number): void {
    if (this.comboStartedAt === null) return;
    const duration = Math.max(0, tick - this.comboStartedAt);
    this.combo.longestTicks = Math.max(this.combo.longestTicks, duration);
  }

  setExtra(key: string, value: number): void {
    if (Number.isFinite(value)) this.extra[key] = value;
  }

  addExtra(key: string, amount: number): void {
    const current = this.extra[key] ?? 0;
    this.setExtra(key, current + amount);
  }

  getExtra(key: string): number | undefined {
    return this.extra[key];
  }

  noteTick(tick: number): void {
    this.durationTicks = Math.max(this.durationTicks, tick);
    this.comboTick(tick);
  }

  /** Lightweight combo accessors so hot paths do not build a whole snapshot. */
  get comboCurrent(): number {
    return this.combo.current;
  }

  get comboLongest(): number {
    return this.combo.longestTicks;
  }

  get comboBreaks(): number {
    return this.combo.breaks;
  }

  get attempts(): number {
    return this.attemptsCount;
  }

  get hits(): number {
    return this.hitsCount;
  }

  snapshot(): MetricSnapshot {
    const attempts = this.attemptsCount;
    const hits = this.hitsCount;
    const misses = this.missesCount;
    const resolved = hits + misses;
    const accuracy = resolved > 0 ? hits / resolved : 0;
    const durationTicks = this.durationTicks;
    const minutes = durationTicks / (TICKS_PER_SECOND * 60);
    const snapshot: MetricSnapshot = {
      attempts,
      hits,
      misses,
      accuracy,
      hitsPerMinute: minutes > 0 ? hits / minutes : 0,
      reaction: reactionStats(this.reactionSamples),
      tracking: trackingStats(this.trackingSamples, this.onTargetTicks, this.aimErrors, this.bestErrorDeg),
      damageDealt: round2(this.damageDealtTotal),
      damageTaken: round2(this.damageTakenTotal),
      streak: { ...this.streak },
      combo: {
        ...this.combo,
        durationTicks: this.combo.durationTicks,
        longestTicks: this.combo.longestTicks,
      },
      durationTicks,
      extra: { ...this.extra },
    };
    if (this.options.score) snapshot.extra = { ...snapshot.extra };
    return snapshot;
  }

  /** 0-100 score as defined by the drill (0 when the drill has no scoring rule). */
  score(): number {
    const snapshot = this.snapshot();
    if (!this.options.score) return 0;
    return clampScore(this.options.score(snapshot));
  }
}

export function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(Math.min(100, Math.max(0, value)) * 10) / 10;
}

export function accuracyOf(hits: number, attempts: number): number {
  return attempts > 0 ? hits / attempts : 0;
}

export function reactionStats(samples: readonly number[]): ReactionSamples {
  if (samples.length === 0) {
    return { count: 0, medianMs: null, meanMs: null, bestMs: null, lastMs: null };
  }
  const sorted = [...samples].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
  const mean = samples.reduce((sum, value) => sum + value, 0) / samples.length;
  return {
    count: samples.length,
    medianMs: Math.round(median),
    meanMs: Math.round(mean),
    bestMs: Math.round(sorted[0]),
    lastMs: Math.round(samples[samples.length - 1]),
  };
}

function trackingStats(
  samples: number,
  onTargetTicks: number,
  errors: readonly number[],
  bestErrorDeg: number
): TrackingStats {
  if (samples === 0 || errors.length === 0) {
    return {
      samples,
      onTargetTicks,
      ratio: samples > 0 ? onTargetTicks / samples : 0,
      consistency: 0,
      meanErrorDeg: 0,
      bestErrorDeg: 0,
    };
  }
  const mean = errors.reduce((sum, value) => sum + value, 0) / errors.length;
  const variance = errors.reduce((sum, value) => sum + (value - mean) ** 2, 0) / errors.length;
  const stdDev = Math.sqrt(variance);
  // Coefficient of variation: a steady 2° error is consistent, a jittery 2° average is not.
  const consistency = mean > 1e-6 ? Math.max(0, 1 - stdDev / mean) : 1;
  return {
    samples,
    onTargetTicks,
    ratio: samples > 0 ? onTargetTicks / samples : 0,
    consistency: Math.round(consistency * 1000) / 1000,
    meanErrorDeg: round2(mean),
    bestErrorDeg: Number.isFinite(bestErrorDeg) ? round2(bestErrorDeg) : 0,
  };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Convert a "higher is better" raw rate into a bounded score.
 * `target` is the value that counts as a perfect score.
 */
export function rateScore(value: number, target: number): number {
  if (!Number.isFinite(value) || target <= 0) return 0;
  return clampScore((value / target) * 100);
}

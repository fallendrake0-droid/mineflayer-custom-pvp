/**
 * Shared types for the PvP training engine.
 *
 * The engine is deliberately independent of mineflayer: every drill talks to a
 * {@link TrainableBot}, which is satisfied by a real mineflayer bot (through
 * `trainableBotFromMineflayer`) and by the built-in sandbox arena used for offline
 * practice, automated tests and the dashboard preview.
 */

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface ItemLike {
  name?: string;
  slot?: number;
  count?: number;
  durabilityUsed?: number;
  maxDurability?: number;
}

export interface TrainableEntity {
  id: number;
  name?: string;
  username?: string;
  type?: string;
  position: Vec3Like;
  velocity?: Vec3Like;
  yaw?: number;
  pitch?: number;
  height?: number;
  width?: number;
  health?: number;
  onGround?: boolean;
  equipment?: Array<ItemLike | null | undefined>;
  heldItem?: ItemLike | null;
  metadata?: unknown;
}

export interface TrainableBotEntity {
  id?: number;
  position: Vec3Like;
  velocity: Vec3Like;
  yaw: number;
  pitch: number;
  onGround: boolean;
  height?: number;
  width?: number;
  health?: number;
}

/** Minimal event emitter surface (mineflayer bots satisfy this). */
export interface EmitterLike {
  on(event: string, listener: (...args: unknown[]) => void): unknown;
  removeListener?(event: string, listener: (...args: unknown[]) => void): unknown;
  off?(event: string, listener: (...args: unknown[]) => void): unknown;
  emit?(event: string, ...args: unknown[]): unknown;
}

export interface TrainableBot extends EmitterLike {
  username?: string;
  version?: string;
  entity?: TrainableBotEntity;
  health?: number;
  food?: number;
  heldItem?: ItemLike | null;
  entities?: Record<string, TrainableEntity | undefined>;
  players?: Record<string, { username: string; entity?: TrainableEntity }>;
  inventory?: {
    slots?: Array<ItemLike | null | undefined>;
    items?: () => Array<ItemLike | null | undefined>;
  };
  setControlState?(control: string, state: boolean): void;
  getControlState?(control: string): boolean | undefined;
  clearControlStates?(): void;
  look?(yaw: number, pitch: number, force?: boolean): Promise<void> | void;
  lookAt?(point: Vec3Like, force?: boolean): Promise<void> | void;
  attack?(entity: TrainableEntity): void;
  equip?(item: unknown, destination: string): Promise<void> | void;
  /** `offHand` raises the off-hand item (shields live there). */
  activateItem?(offHand?: boolean): void;
  deactivateItem?(): void;
  consume?(): Promise<void> | void;
  setQuickBarSlot?(slot: number): Promise<void> | void;
  /** Chat: used by drills that prompt the human ("equip axe"). */
  chat?(message: string): void;
  /** 1-based hotbar slot the bot currently has selected (mineflayer: `quickBarSlot`). */
  quickBarSlot?: number;
  physics?: { yawSpeed?: number };
}

/**
 * The trainee.
 *
 * With a real server this is *you* — the human player the trainer bot is sparring with.
 * Without a server it is the built-in scripted learner in the sandbox arena.
 * Everything the drills measure is observed from this entity.
 */
export interface StudentHandle {
  readonly id: number;
  readonly name: string;
  readonly entity?: TrainableEntity;
  /** True when the student currently has a shield raised (hand-state flags). */
  isBlocking(): boolean;
  /** Item name in the student's main hand, when the server exposes equipment. */
  heldItemName(): string | undefined;
  /**
   * Whether the shield state can be read at all.
   * `false` on servers that do not send entity metadata for other players; drills then infer
   * blocks from missing damage and say so instead of claiming a known shield state.
   */
  blockingKnown?(): boolean;
  /**
   * Sandbox only: make the simulated learner answer a hotbar prompt after `withinTicks`.
   * Absent for real players — a drill must never assume it exists.
   */
  simulateItemSwap?(itemName: string, withinTicks: number): void;
  /** True when the student supports the sandbox-only `teleport` helper. */
  readonly supportsTeleport: boolean;
  teleport?(position: Vec3Like): void;
  reset?(): void;
}

export type DrillCategory =
  | 'aim'
  | 'spacing'
  | 'defense'
  | 'offense'
  | 'movement'
  | 'projectile'
  | 'reaction'
  | 'environment'
  | 'decision'
  | 'custom';

export type SkillTag =
  | 'aim'
  | 'tracking'
  | 'reaction'
  | 'shielding'
  | 'shieldBreak'
  | 'combo'
  | 'spacing'
  | 'movement'
  | 'crits'
  | 'projectile'
  | 'hotbar'
  | 'cart'
  | 'clutch'
  | 'decision';

export const SKILL_LABELS: Readonly<Record<SkillTag, string>> = Object.freeze({
  aim: 'Aim',
  tracking: 'Tracking',
  reaction: 'Reaction',
  shielding: 'Shielding',
  shieldBreak: 'Shield breaking',
  combo: 'Combos',
  spacing: 'Spacing',
  movement: 'Movement',
  crits: 'Critical hits',
  projectile: 'Projectiles',
  hotbar: 'Hotbar',
  cart: 'Minecart',
  clutch: 'Clutch',
  decision: 'Decision making',
});

/** 1 = beginner … 5 = expert. */
export type DifficultyLevel = 1 | 2 | 3 | 4 | 5;

export const DIFFICULTY_LABELS: Readonly<Record<DifficultyLevel, string>> = Object.freeze({
  1: 'Beginner',
  2: 'Intermediate',
  3: 'Advanced',
  4: 'Expert',
  5: 'Insane',
});

export function clampDifficulty(value: number): DifficultyLevel {
  const rounded = Math.round(Number.isFinite(value) ? value : 3);
  return Math.min(5, Math.max(1, rounded)) as DifficultyLevel;
}

/**
 * Capability a drill needs from the environment. Drills that cannot run report a
 * `skipped` result with the missing capability instead of pretending to measure something.
 */
export type Capability =
  | 'melee'
  | 'shields'
  | 'attackCooldown'
  | 'projectiles'
  | 'arrows'
  | 'minecart'
  | 'vehicle'
  | 'waterBucket'
  | 'blocks'
  | 'food'
  | 'potions'
  | 'elytra'
  | 'opponent';

export interface ReactionSamples {
  count: number;
  medianMs: number | null;
  meanMs: number | null;
  bestMs: number | null;
  lastMs: number | null;
}

export interface TrackingStats {
  /** Ticks that were sampled. */
  samples: number;
  /** Ticks where the crosshair was inside the target's hitbox (with tolerance). */
  onTargetTicks: number;
  /** `onTargetTicks / samples`. */
  ratio: number;
  /** 1 - normalised standard deviation of the per-tick aim error (1 = perfectly steady). */
  consistency: number;
  /** Mean aim error in degrees. */
  meanErrorDeg: number;
  /** Best aim error in degrees. */
  bestErrorDeg: number;
}

export interface StreakStats {
  current: number;
  best: number;
}

export interface ComboStats {
  current: number;
  best: number;
  breaks: number;
  /** Total ticks spent inside an active combo. */
  durationTicks: number;
  /** Longest combo duration in ticks. */
  longestTicks: number;
}

export interface MetricSnapshot {
  attempts: number;
  hits: number;
  misses: number;
  accuracy: number;
  hitsPerMinute: number;
  reaction: ReactionSamples;
  tracking: TrackingStats;
  damageDealt: number;
  damageTaken: number;
  streak: StreakStats;
  combo: ComboStats;
  durationTicks: number;
  /** Drill specific numbers (stage timings, distances, …), documented per drill. */
  extra: Readonly<Record<string, number>>;
}

export type SessionStatus = 'completed' | 'aborted' | 'skipped' | 'failed';

export interface SessionResult {
  /** Unique session id (timestamp + random suffix). */
  id: string;
  drillId: string;
  drillName: string;
  category: DrillCategory;
  profileId: string;
  difficulty: DifficultyLevel;
  startedAt: string;
  finishedAt: string;
  durationTicks: number;
  status: SessionStatus;
  /** 0-100. Only set by drills that define a real scoring rule. */
  score: number;
  metrics: MetricSnapshot;
  /** Human readable notes: why the session ended, what was skipped, what was measured. */
  notes: string[];
  /** True when the session ran without a real Minecraft connection (sandbox arena). */
  simulated: boolean;
}

export interface DrillConfig {
  /** Hard stop after this many ticks (20 ticks = 1 second). 0 = drill decides. */
  durationTicks?: number;
  /** Stop after this many attempts (0 = unlimited). */
  maxAttempts?: number;
  /** Stop when the score reaches this value (0 = disabled). */
  targetScore?: number;
  /** Opponent profile id (see `src/training/opponents.ts`). */
  opponentProfile?: string;
  /** Drill specific options; each drill validates what it understands. */
  options?: Record<string, number | string | boolean>;
}

export interface DrillMetadata {
  id: string;
  name: string;
  category: DrillCategory;
  description: string;
  focus: SkillTag[];
  /** Modes exposed in the UI for this drill (e.g. flick / tracking / strafe). */
  modes?: string[];
  defaultMode?: string;
  requires: Capability[];
  /** Default duration in ticks when the user does not pick one. */
  defaultDurationTicks: number;
  /** Highest realistic score; used for progress charts only, never for scoring. */
  referenceScore: number;
}

export interface TrainablePlayer {
  /** Distance from the bot's eye to the nearest point of the target's hitbox. */
  distance: number;
  /** True when `distance` is inside the bot's measured attack reach. */
  inReach: boolean;
  /** True when the target is inside its own (estimated) reach around the bot. */
  inTheirReach: boolean;
  /** Facing check: is the bot's crosshair within the target box? */
  crosshairOnTarget: boolean;
  /** Absolute aim error in degrees. */
  aimErrorDeg: number;
}

export const TICKS_PER_SECOND = 20;

export function ticksToMs(ticks: number): number {
  return Math.round((ticks / TICKS_PER_SECOND) * 1000);
}

export function msToTicks(ms: number): number {
  return Math.round((ms / 1000) * TICKS_PER_SECOND);
}

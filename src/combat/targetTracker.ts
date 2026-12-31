import type { ItemLike } from './weaponStats';
import { damagePerSecondWithEnchants, getWeaponKind } from './weaponStats';
import type { TargetSelectionStrategy } from './config';
import type { Vec3Like } from './projectile';

/** Minimal entity surface used for targeting, so the tracker is unit testable. */
export interface TargetEntityLike {
  id: number;
  name?: string;
  username?: string;
  displayName?: unknown;
  type?: string;
  kind?: string;
  position: Vec3Like;
  velocity?: Vec3Like;
  height?: number;
  width?: number;
  health?: number;
  yaw?: number;
  isValid?: boolean;
  heldItem?: ItemLike | null;
  equipment?: Array<ItemLike | null | undefined>;
}

export interface TrackedTarget {
  id: number;
  name: string;
  /** Smoothed velocity in blocks/tick. */
  velocity: Vec3Like;
  /** Number of position samples the velocity estimate is based on. */
  sampleCount: number;
  firstSeenTick: number;
  lastSeenTick: number;
  lastPosition: Vec3Like;
  /** Cached line-of-sight result and the tick it was computed on. */
  visible: boolean;
  visibleTick: number;
  /** Distance to the bot on the last update. */
  distance: number;
}

export interface TargetTrackerOptions {
  /** Hard cap on tracked entities (bounded memory for multi-bot setups). */
  maxTrackedTargets: number;
  /** Ticks after which an unseen target is forgotten. */
  staleTicks: number;
  /** Smoothing factor for the velocity exponential moving average (0-1). */
  velocitySmoothing: number;
}

export const DEFAULT_TARGET_TRACKER_OPTIONS: TargetTrackerOptions = Object.freeze({
  maxTrackedTargets: 10,
  staleTicks: 200,
  velocitySmoothing: 0.4,
});

const POSITION_HISTORY = 5;

export interface TargetScoreContext {
  botPosition: Vec3Like;
  botHealth: number;
  strategy: TargetSelectionStrategy;
  maxDistance: number;
  aggression: number;
}

export interface ScoredTarget {
  entity: TargetEntityLike;
  score: number;
  distance: number;
}

function isPlayer(entity: TargetEntityLike): boolean {
  const type = (entity.type ?? entity.kind ?? '').toString().toLowerCase();
  return type.includes('player') || !!entity.username;
}

function nameOf(entity: TargetEntityLike): string {
  return entity.username ?? entity.name ?? `entity#${entity.id}`;
}

function distanceBetween(a: Vec3Like, b: Vec3Like): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/**
 * Bounded, allocation-light tracking of nearby entities with velocity estimation.
 *
 * Replaces ad-hoc per-tick chasing of `bot.entities`: entries are capped, pruned when
 * stale, and velocity is smoothed so aiming and approach logic have a stable signal.
 */
export class TargetTracker {
  private options: TargetTrackerOptions;
  private readonly tracked = new Map<number, TrackedTarget & { history: Array<{ tick: number; position: Vec3Like }> }>();

  constructor(options: Partial<TargetTrackerOptions> = {}) {
    this.options = { ...DEFAULT_TARGET_TRACKER_OPTIONS, ...options };
  }

  setOptions(options: Partial<TargetTrackerOptions>): void {
    this.options = { ...this.options, ...options };
    this.enforceCapacity();
  }

  getOptions(): TargetTrackerOptions {
    return { ...this.options };
  }

  get size(): number {
    return this.tracked.size;
  }

  /** Feed the current position of an entity. */
  observe(entity: TargetEntityLike, tick: number): TrackedTarget {
    let entry = this.tracked.get(entity.id);
    if (!entry) {
      entry = {
        id: entity.id,
        name: nameOf(entity),
        velocity: { x: 0, y: 0, z: 0 },
        sampleCount: 0,
        firstSeenTick: tick,
        lastSeenTick: tick,
        lastPosition: { ...entity.position },
        visible: false,
        visibleTick: -Infinity,
        distance: 0,
        history: [{ tick, position: { ...entity.position } }],
      };
      this.tracked.set(entity.id, entry);
      this.enforceCapacity();
      return entry;
    }

    const history = entry.history;
    const last = history[history.length - 1];
    if (!last || last.tick !== tick) {
      history.push({ tick, position: { ...entity.position } });
      if (history.length > POSITION_HISTORY) history.shift();
    }

    // Estimate velocity over the widest available window.
    if (history.length >= 2) {
      const first = history[0];
      const newest = history[history.length - 1];
      const dt = newest.tick - first.tick;
      if (dt > 0) {
        const measured = {
          x: (newest.position.x - first.position.x) / dt,
          y: (newest.position.y - first.position.y) / dt,
          z: (newest.position.z - first.position.z) / dt,
        };
        const alpha = this.options.velocitySmoothing;
        entry.velocity = {
          x: entry.velocity.x * (1 - alpha) + measured.x * alpha,
          y: entry.velocity.y * (1 - alpha) + measured.y * alpha,
          z: entry.velocity.z * (1 - alpha) + measured.z * alpha,
        };
        entry.sampleCount = history.length;
      }
    } else if (entity.velocity) {
      entry.velocity = { ...entity.velocity };
    }

    entry.lastSeenTick = tick;
    entry.lastPosition = { ...entity.position };
    entry.name = nameOf(entity);
    return entry;
  }

  /** Update the cached line-of-sight result for a target. */
  setVisible(id: number, visible: boolean, tick: number): void {
    const entry = this.tracked.get(id);
    if (!entry) return;
    entry.visible = visible;
    entry.visibleTick = tick;
  }

  /** Cached visibility; `false` when it was never computed. */
  isVisible(id: number): boolean {
    return this.tracked.get(id)?.visible ?? false;
  }

  get(id: number): TrackedTarget | undefined {
    const entry = this.tracked.get(id);
    if (!entry) return undefined;
    const { history: _history, ...rest } = entry;
    void _history;
    return rest;
  }

  forget(id: number): void {
    this.tracked.delete(id);
  }

  clear(): void {
    this.tracked.clear();
  }

  /** Drop stale entries and enforce the capacity bound (oldest lastSeen are evicted). */
  prune(tick: number): void {
    for (const [id, entry] of this.tracked) {
      if (tick - entry.lastSeenTick > this.options.staleTicks) this.tracked.delete(id);
    }
    this.enforceCapacity();
  }

  private enforceCapacity(): void {
    const max = Math.max(1, this.options.maxTrackedTargets);
    if (this.tracked.size <= max) return;
    const entries = [...this.tracked.values()].sort((a, b) => a.lastSeenTick - b.lastSeenTick);
    for (let i = 0; i < entries.length - max; i++) this.tracked.delete(entries[i].id);
  }

  /** Velocity estimate in blocks/tick. */
  getVelocity(id: number): Vec3Like {
    return this.tracked.get(id)?.velocity ?? { x: 0, y: 0, z: 0 };
  }

  /** Linear prediction of an entity's position `ticks` ahead, damped like a real entity. */
  predict(id: number, ticks: number, damping = 0.94): Vec3Like | null {
    const entry = this.tracked.get(id);
    if (!entry) return null;
    const t = Math.max(0, Math.round(ticks));
    let { x, y, z } = entry.lastPosition;
    let { x: vx, y: vy, z: vz } = entry.velocity;
    for (let i = 0; i < t; i++) {
      x += vx;
      y += vy;
      z += vz;
      vx *= damping;
      vz *= damping;
      vy *= damping;
    }
    return { x, y, z };
  }

  /** Snapshot of all tracked ids (cheap iteration for controllers). */
  ids(): number[] {
    return [...this.tracked.keys()];
  }
}

/**
 * Score a candidate target. Higher is better.
 *
 * The score combines proximity, threat (target's weapon damage), the target's remaining
 * health and whether it is facing the bot. Scores are normalised so the different
 * strategies stay comparable.
 */
export function scoreTarget(entity: TargetEntityLike, context: TargetScoreContext): number {
  const distance = distanceBetween(context.botPosition, entity.position);
  if (distance > context.maxDistance) return -Infinity;
  const proximity = 1 - distance / Math.max(context.maxDistance, 1);

  const held = entity.heldItem ?? entity.equipment?.[0] ?? null;
  const weaponThreat = held && getWeaponKind(held.name) !== 'other' ? damagePerSecondWithEnchants(held) : 1;
  const threat = Math.min(1, weaponThreat / 13);

  const health = typeof entity.health === 'number' && entity.health > 0 ? entity.health : 20;
  const finishable = 1 - Math.min(1, health / 20);

  const facing = isFacingBot(entity, context.botPosition) ? 1 : 0;

  switch (context.strategy) {
    case 'nearest':
      return proximity * 100;
    case 'threat':
      return threat * 60 + proximity * 30 + facing * 10;
    case 'lowest_health':
      return finishable * 70 + proximity * 30;
    case 'adaptive':
    default: {
      // Focus what can be finished, but respect danger when the bot is healthy.
      const aggression = Math.max(0, Math.min(1, context.aggression));
      const botPressure = 1 - Math.min(1, context.botHealth / 20);
      return (
        proximity * (40 - 15 * aggression) +
        finishable * (20 + 25 * aggression) +
        threat * (20 + 20 * botPressure) +
        facing * 10
      );
    }
  }
}

/** `true` when the entity's yaw points roughly at the bot. */
export function isFacingBot(entity: TargetEntityLike, botPosition: Vec3Like): boolean {
  if (entity.yaw === undefined || entity.yaw === null) return false;
  const dx = botPosition.x - entity.position.x;
  const dz = botPosition.z - entity.position.z;
  if (dx === 0 && dz === 0) return true;
  // Entity yaw in prismarine is measured such that the look vector is (-sin(yaw), -cos(yaw)).
  const wanted = Math.atan2(-dx, -dz);
  let delta = Math.abs(((wanted - entity.yaw + Math.PI) % (Math.PI * 2)) - Math.PI);
  if (delta > Math.PI) delta = Math.PI * 2 - delta;
  return delta < Math.PI / 3;
}

export interface SelectTargetOptions extends TargetScoreContext {
  /** Only consider players (default true, mobs are ignored for PvP). */
  playersOnly?: boolean;
}

/** Pick the best target from a candidate list, or `null`. */
export function selectTarget(
  candidates: readonly TargetEntityLike[],
  options: SelectTargetOptions
): ScoredTarget | null {
  let best: ScoredTarget | null = null;
  for (const entity of candidates) {
    if (entity.isValid === false) continue;
    if ((options.playersOnly ?? true) && !isPlayer(entity)) continue;
    const score = scoreTarget(entity, options);
    if (!Number.isFinite(score)) continue;
    const distance = distanceBetween(options.botPosition, entity.position);
    if (!best || score > best.score) best = { entity, score, distance };
  }
  return best;
}

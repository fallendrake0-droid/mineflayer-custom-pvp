/**
 * Projectile physics + aiming solver.
 *
 * The per-weapon launch speed (`v0`), gravity and air resistance are **not** invented here:
 * they are read from `@nxg-org/mineflayer-trajectories` (`trajectoryInfo`), the same table
 * that package uses to simulate arrows, so aiming and hit simulation stay consistent.
 *
 * Integration matches vanilla (and that package): a projectile moves by its velocity, then
 * loses `airResistance` of its velocity and `gravity` per tick.
 *
 * Angle convention matches mineflayer: `pitch > 0` looks up (`bot.lookAt` uses
 * `atan2(dy, horizontalDistance)`), `yaw = atan2(-dx, -dz)`.
 */

import { trajectoryInfo } from '@nxg-org/mineflayer-trajectories';

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface ProjectilePhysics {
  /** Launch speed in blocks/tick at full charge/power. */
  readonly speed: number;
  /** Blocks per tick^2. */
  readonly gravity: number;
  /** Fraction of velocity kept per tick (1 - airResistance). */
  readonly drag: number;
  /** Eye height offset used as the launch origin. */
  readonly eyeHeight: number;
}

export interface TargetBox {
  position: Vec3Like;
  height: number;
  width?: number;
}

export interface ShotSolution {
  yaw: number;
  pitch: number;
  /** Ticks until the projectile reaches the target box. */
  ticks: number;
  /** Where the projectile is predicted to be when it enters the target box. */
  hitPosition: Vec3Like;
}

export interface SolverOptions {
  /** Maximum simulated ticks. */
  maxTicks?: number;
  /** Extra tolerance around the target hitbox in blocks. */
  margin?: number;
  /** Where on the target's hitbox to aim, as a fraction of its height (0 = feet, 1 = head). */
  aimHeightRatio?: number;
  /** Include high-arc (lobbed) solutions. */
  allowHighArc?: boolean;
}

const DEFAULT_MAX_TICKS = 100;
const DEFAULT_MARGIN = 0.35;
const DEFAULT_AIM_RATIO = 0.6;

/** Distance kept per tick is `1 - airResistance`; fall back to vanilla 0.99. */
function dragFromInfo(airResistance: unknown): number {
  return typeof airResistance === 'number' ? 1 - airResistance : 0.99;
}

const FALLBACK_PHYSICS: ProjectilePhysics = Object.freeze({
  speed: 3,
  gravity: 0.05,
  drag: 0.99,
  eyeHeight: 1.62,
});

/**
 * Physics for a projectile/weapon key (`bow`, `crossbow`, `trident`, ...).
 * Unknown keys fall back to bow physics so callers never crash on a new item name.
 */
export function getProjectilePhysics(weapon: string | undefined | null): ProjectilePhysics {
  const key = weapon ?? '';
  const info = (trajectoryInfo as Record<string, { v0?: number; g?: number; ph?: number; a?: number }>)[key];
  if (!info) return FALLBACK_PHYSICS;
  return {
    speed: info.v0 ?? FALLBACK_PHYSICS.speed,
    gravity: info.g ?? FALLBACK_PHYSICS.gravity,
    drag: dragFromInfo(info.a),
    eyeHeight: info.ph ?? FALLBACK_PHYSICS.eyeHeight,
  };
}

/** `true` when the trajectories table knows this weapon. */
export function hasProjectilePhysics(weapon: string): boolean {
  return Object.prototype.hasOwnProperty.call(trajectoryInfo, weapon);
}

/**
 * Vanilla bow draw power for a number of ticks spent drawing.
 * `power = (f*f + 2f) / 3` clamped to 1, where `f = ticks / 20`.
 */
export function bowPower(chargeTicks: number): number {
  const f = Math.max(0, Math.min(1, chargeTicks / 20));
  return Math.max(0, Math.min(1, (f * f + 2 * f) / 3));
}

/** Launch speed for a bow draw of `chargeTicks` ticks at full-charge speed `maxSpeed`. */
export function bowLaunchSpeed(chargeTicks: number, maxSpeed: number = getProjectilePhysics('bow').speed): number {
  if (chargeTicks >= 20) return maxSpeed;
  return bowPower(chargeTicks) * maxSpeed;
}

/** Unit direction vector for a mineflayer yaw/pitch pair. */
export function directionFromYawPitch(yaw: number, pitch: number): Vec3Like {
  const cosPitch = Math.cos(pitch);
  return {
    x: -Math.sin(yaw) * cosPitch,
    y: Math.sin(pitch),
    z: -Math.cos(yaw) * cosPitch,
  };
}

/** Yaw that points from `origin` to `target` (mineflayer convention). */
export function yawTo(origin: Vec3Like, target: Vec3Like): number {
  return Math.atan2(-(target.x - origin.x), -(target.z - origin.z));
}

export function horizontalDistance(a: Vec3Like, b: Vec3Like): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  return Math.sqrt(dx * dx + dz * dz);
}

/**
 * Advance a projectile by one tick, matching vanilla integration order.
 * Returns the new position and velocity (inputs are not mutated).
 */
export function stepProjectile(
  position: Vec3Like,
  velocity: Vec3Like,
  physics: ProjectilePhysics
): { position: Vec3Like; velocity: Vec3Like } {
  const moved = { x: position.x + velocity.x, y: position.y + velocity.y, z: position.z + velocity.z };
  const velocityNext = {
    x: velocity.x * physics.drag,
    y: velocity.y * physics.drag - physics.gravity,
    z: velocity.z * physics.drag,
  };
  return { position: moved, velocity: velocityNext };
}

export interface SimulationResult {
  ticks: number;
  position: Vec3Like;
  velocity: Vec3Like;
  /** Tick at which the projectile entered the target box, if it did. */
  hitTick: number | null;
  hitPosition: Vec3Like | null;
}

/**
 * Simulate a projectile until it hits `target` or `maxTicks` elapses.
 * The target box is expanded by `margin` on the horizontal axes (and by the same amount
 * vertically at the top, matching how the game tolerates near misses on the hitbox edge).
 */
export function simulateShot(
  origin: Vec3Like,
  velocity: Vec3Like,
  physics: ProjectilePhysics,
  target: TargetBox | null = null,
  maxTicks: number = DEFAULT_MAX_TICKS,
  margin: number = DEFAULT_MARGIN
): SimulationResult {
  let position = { ...origin };
  let velocityNow = { ...velocity };

  for (let tick = 1; tick <= maxTicks; tick++) {
    const stepped = stepProjectile(position, velocityNow, physics);
    if (target) {
      // Swept test: an arrow moves ~3 blocks per tick, so testing only the end position
      // skips straight through a 0.6-wide hitbox (this is why vanilla uses swept AABBs).
      const hit = segmentBoxIntersection(position, stepped.position, target, margin);
      if (hit) {
        return { ticks: tick, position: stepped.position, velocity: stepped.velocity, hitTick: tick, hitPosition: hit };
      }
    }
    position = stepped.position;
    velocityNow = stepped.velocity;
    if (position.y < -64) break;
  }
  return { ticks: maxTicks, position, velocity: velocityNow, hitTick: null, hitPosition: null };
}

interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

function boxBounds(box: TargetBox, margin: number): Bounds {
  const half = (box.width ?? 0.6) / 2 + margin;
  return {
    minX: box.position.x - half,
    maxX: box.position.x + half,
    minY: box.position.y - margin,
    maxY: box.position.y + box.height + margin,
    minZ: box.position.z - half,
    maxZ: box.position.z + half,
  };
}

/**
 * Swept AABB test (slab method).
 * @returns the position where the segment enters the box, or `null`.
 */
export function segmentBoxIntersection(
  start: Vec3Like,
  end: Vec3Like,
  box: TargetBox,
  margin: number = DEFAULT_MARGIN
): Vec3Like | null {
  const bounds = boxBounds(box, margin);
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const dz = end.z - start.z;

  let tMin = 0;
  let tMax = 1;

  const axes: Array<[origin: number, delta: number, min: number, max: number]> = [
    [start.x, dx, bounds.minX, bounds.maxX],
    [start.y, dy, bounds.minY, bounds.maxY],
    [start.z, dz, bounds.minZ, bounds.maxZ],
  ];

  for (const [origin, delta, min, max] of axes) {
    if (Math.abs(delta) < 1e-12) {
      if (origin < min || origin > max) return null;
      continue;
    }
    const t1 = (min - origin) / delta;
    const t2 = (max - origin) / delta;
    tMin = Math.max(tMin, Math.min(t1, t2));
    tMax = Math.min(tMax, Math.max(t1, t2));
    if (tMin > tMax) return null;
  }

  return {
    x: start.x + dx * tMin,
    y: start.y + dy * tMin,
    z: start.z + dz * tMin,
  };
}

/** `true` when the point lies inside the (margin-expanded) target box. */
export function pointInBox(point: Vec3Like, box: TargetBox, margin: number = DEFAULT_MARGIN): boolean {
  const bounds = boxBounds(box, margin);
  return (
    point.x >= bounds.minX &&
    point.x <= bounds.maxX &&
    point.y >= bounds.minY &&
    point.y <= bounds.maxY &&
    point.z >= bounds.minZ &&
    point.z <= bounds.maxZ
  );
}

/**
 * Analytic low-arc launch pitch for a projectile with gravity and no drag.
 * Returns `null` when the target is out of range for this launch speed.
 */
export function ballisticPitch(origin: Vec3Like, aimPoint: Vec3Like, speed: number, gravity: number): number | null {
  const d = horizontalDistance(origin, aimPoint);
  const dy = aimPoint.y - origin.y;
  if (d < 1e-6) return dy >= 0 ? Math.PI / 2 : -Math.PI / 2;
  if (gravity <= 0) return Math.atan2(dy, d);
  const v2 = speed * speed;
  const discriminant = v2 * v2 - gravity * (gravity * d * d + 2 * dy * v2);
  if (discriminant < 0) return null;
  const tanTheta = (v2 - Math.sqrt(discriminant)) / (gravity * d);
  return Math.atan(tanTheta);
}

/** Analytic high-arc launch pitch (lobbed shots). */
export function ballisticHighPitch(origin: Vec3Like, aimPoint: Vec3Like, speed: number, gravity: number): number | null {
  const d = horizontalDistance(origin, aimPoint);
  const dy = aimPoint.y - origin.y;
  if (d < 1e-6 || gravity <= 0) return null;
  const v2 = speed * speed;
  const discriminant = v2 * v2 - gravity * (gravity * d * d + 2 * dy * v2);
  if (discriminant < 0) return null;
  const tanTheta = (v2 + Math.sqrt(discriminant)) / (gravity * d);
  return Math.atan(tanTheta);
}

/** Aim point on a target's hitbox. */
export function aimPointOf(target: TargetBox, ratio: number = DEFAULT_AIM_RATIO): Vec3Like {
  return {
    x: target.position.x,
    y: target.position.y + target.height * Math.max(0, Math.min(1, ratio)),
    z: target.position.z,
  };
}

function tryPitch(
  origin: Vec3Like,
  target: TargetBox,
  physics: ProjectilePhysics,
  yaw: number,
  pitch: number,
  maxTicks: number,
  margin: number
): ShotSolution | null {
  const dir = directionFromYawPitch(yaw, pitch);
  const velocity = { x: dir.x * physics.speed, y: dir.y * physics.speed, z: dir.z * physics.speed };
  const sim = simulateShot(origin, velocity, physics, target, maxTicks, margin);
  if (sim.hitTick === null || sim.hitPosition === null) return null;
  return { yaw, pitch, ticks: sim.hitTick, hitPosition: sim.hitPosition };
}

/**
 * Solve the launch angles that hit a target.
 *
 * The analytic ballistic solution provides the initial guess and a small deterministic
 * refinement handles drag; this needs a handful of simulations instead of the ~1440 full
 * trajectory scans the previous implementation ran **every physics tick**, which is the
 * single largest CPU regression for multi-bot setups.
 *
 * @returns the best (fastest) solution, or `null` when no solution is found.
 */
export function solveShot(
  origin: Vec3Like,
  target: TargetBox,
  physics: ProjectilePhysics,
  options: SolverOptions = {}
): ShotSolution | null {
  const maxTicks = options.maxTicks ?? DEFAULT_MAX_TICKS;
  const margin = options.margin ?? DEFAULT_MARGIN;
  const aim = aimPointOf(target, options.aimHeightRatio ?? DEFAULT_AIM_RATIO);
  const yaw = yawTo(origin, aim);
  const guesses: number[] = [];

  const low = ballisticPitch(origin, aim, physics.speed, physics.gravity);
  if (low !== null) guesses.push(low);
  if (options.allowHighArc ?? true) {
    const high = ballisticHighPitch(origin, aim, physics.speed, physics.gravity);
    if (high !== null) guesses.push(high);
  }
  // Direct line of sight fallback for point-blank range / zero-gravity projectiles.
  guesses.push(Math.atan2(aim.y - origin.y, Math.max(1e-6, horizontalDistance(origin, aim))));

  const offsets = [0, 0.02, -0.02, 0.05, -0.05, 0.1, -0.1, 0.18, -0.18, 0.3, -0.3, 0.45, -0.45];
  let best: ShotSolution | null = null;
  for (const guess of guesses) {
    if (!Number.isFinite(guess)) continue;
    for (const offset of offsets) {
      const pitch = guess + offset;
      if (pitch < -Math.PI / 2 + 1e-3 || pitch > Math.PI / 2 - 1e-3) continue;
      const solution = tryPitch(origin, target, physics, yaw, pitch, maxTicks, margin);
      if (!solution) continue;
      if (!best || solution.ticks < best.ticks) best = solution;
    }
    // Earliest guess that produces a solution wins; the refinement is only needed when the
    // analytic model (which ignores drag) is slightly off.
    if (best) break;
  }
  return best;
}

/** Predict where a moving entity will be after `ticks`, applying simple velocity damping. */
export function predictEntityPosition(
  position: Vec3Like,
  velocity: Vec3Like,
  ticks: number,
  damping: number = 0.94
): Vec3Like {
  const t = Math.max(0, Math.round(ticks));
  let x = position.x;
  let y = position.y;
  let z = position.z;
  let vx = velocity.x;
  let vy = velocity.y;
  let vz = velocity.z;
  for (let i = 0; i < t; i++) {
    x += vx;
    y += vy;
    z += vz;
    vx *= damping;
    vz *= damping;
    // Entities are affected by gravity while airborne; be conservative and keep y motion.
    vy = vy * damping - (vy > 0 ? 0.08 : 0.0);
    if (Math.abs(vy) < 0.003) vy = 0;
  }
  return { x, y, z };
}

/**
 * Iteratively solve an intercept against a moving target.
 *
 * @param origin launch position (eye height already applied)
 * @param target current target box
 * @param targetVelocity target velocity in blocks/tick
 */
export function solveIntercept(
  origin: Vec3Like,
  target: TargetBox,
  targetVelocity: Vec3Like,
  physics: ProjectilePhysics,
  options: SolverOptions & { damping?: number; iterations?: number } = {}
): ShotSolution | null {
  const iterations = options.iterations ?? 4;
  let predicted: TargetBox = { ...target, position: { ...target.position } };
  let solution: ShotSolution | null = null;

  for (let i = 0; i < iterations; i++) {
    solution = solveShot(origin, predicted, physics, options);
    if (!solution) return null;
    const predictedPosition = predictEntityPosition(
      target.position,
      targetVelocity,
      solution.ticks,
      options.damping ?? 0.94
    );
    const delta = Math.abs(predictedPosition.x - predicted.position.x) +
      Math.abs(predictedPosition.y - predicted.position.y) +
      Math.abs(predictedPosition.z - predicted.position.z);
    predicted = { ...predicted, position: predictedPosition };
    if (delta < 0.05) break;
  }
  return solution;
}

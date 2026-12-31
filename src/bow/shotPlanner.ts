import { Bot } from "mineflayer";
import { AABBComponents, BasicShotInfo, InterceptFunctions, ShotFactory } from "@nxg-org/mineflayer-trajectories";
import { Vec3 } from "vec3";
import { getTargetYaw } from "../calc/mathUtils";
import {
  ShotSolution,
  TargetBox,
  getProjectilePhysics,
  solveIntercept,
  solveShot,
} from "../combat/projectile";

const PIOver3 = Math.PI / 3;

export type CheckedShot = { hit: boolean; yaw: number; pitch: number; ticks: number; shotInfo: BasicShotInfo | null };

export interface ShotPlannerOptions {
  /** Ticks between full aim re-solves (the planner caches in between). */
  cacheTicks: number;
  /** Aim heights (fraction of the target's hitbox) tried, in order, until one is unobstructed. */
  aimHeightRatios: number[];
  /** Extra hitbox tolerance in blocks for the cheap solver. */
  margin: number;
  /** Maximum simulated flight time in ticks. */
  maxTicks: number;
}

export const DEFAULT_SHOT_PLANNER_OPTIONS: ShotPlannerOptions = Object.freeze({
  cacheTicks: 2,
  aimHeightRatios: [0.6, 0.75, 0.45, 0.9, 0.3],
  margin: 0.35,
  maxTicks: 120,
});

interface CachedPlan {
  key: string;
  tick: number;
  result: CheckedShot | null;
}

/**
 * Planning shots for bows, crossbows and throwables.
 *
 * Rewritten around {@link solveShot} / {@link solveIntercept}: the analytic ballistic
 * solution plus a handful of simulations replaces the previous exhaustive scan of ~1440
 * pitches per call, and the result is validated against the real world with a single
 * `ShotFactory` trajectory (which the old code also did, but up to 1440 times).
 *
 * The public methods of the previous implementation are preserved for compatibility.
 */
export class ShotPlanner {
  public weapon: string = "bow";
  private intercepter: InterceptFunctions;
  private options: ShotPlannerOptions;
  private cache: CachedPlan | null = null;
  private planningTick = 0;

  constructor(private bot: Bot, options: Partial<ShotPlannerOptions> = {}) {
    this.intercepter = new InterceptFunctions(bot);
    this.options = { ...DEFAULT_SHOT_PLANNER_OPTIONS, ...options };
  }

  setOptions(options: Partial<ShotPlannerOptions>): void {
    this.options = { ...this.options, ...options };
    this.cache = null;
  }

  /** Advance the internal clock; called once per physics tick by the projectile controller. */
  noteTick(tick: number): void {
    this.planningTick = tick;
  }

  /** Drop the cached plan (call after equipping a different weapon). */
  invalidate(): void {
    this.cache = null;
  }

  /** Eye (launch) position of the bot. */
  private getOrigin(): Vec3 {
    const eyeHeight = (this.bot.entity as unknown as { eyeHeight?: number }).eyeHeight;
    const height = typeof eyeHeight === "number" && Number.isFinite(eyeHeight) ? eyeHeight : 1.62;
    return this.bot.entity.position.offset(0, height, 0);
  }

  private toBox(target: AABBComponents): TargetBox {
    return {
      position: { x: target.position.x, y: target.position.y, z: target.position.z },
      height: target.height,
      width: target.width ?? 0.6,
    };
  }

  /**
   * Validate a solver solution with the real projectile simulation (block collisions included).
   * Returns `null` when a block intercepts the path or the target is missed.
   */
  private validate(target: AABBComponents, solution: ShotSolution): CheckedShot | null {
    const shot = ShotFactory.fromPlayer(
      {
        position: this.bot.entity.position,
        yaw: solution.yaw,
        pitch: solution.pitch,
        velocity: this.bot.entity.velocity,
        onGround: this.bot.entity.onGround,
      },
      this.intercepter,
      this.weapon
    );
    const hit = shot.hitsEntity(target, { yawChecked: false, blockCheck: true })?.shotInfo;
    if (!hit) return null;
    if (!hit.intersectPos) return null;
    return {
      hit: true,
      yaw: solution.yaw,
      pitch: solution.pitch,
      ticks: hit.totalTicks || solution.ticks,
      shotInfo: hit,
    };
  }

  private solve(target: AABBComponents, avgSpeed: Vec3): CheckedShot | null {
    const origin = this.getOrigin();
    const box = this.toBox(target);
    const physics = getProjectilePhysics(this.weapon);

    for (const ratio of this.options.aimHeightRatios) {
      const options = {
        maxTicks: this.options.maxTicks,
        margin: this.options.margin,
        aimHeightRatio: ratio,
      };
      const solution =
        avgSpeed.x * avgSpeed.x + avgSpeed.y * avgSpeed.y + avgSpeed.z * avgSpeed.z > 1e-6
          ? solveIntercept(origin, box, avgSpeed, physics, options)
          : solveShot(origin, box, physics, options);
      if (!solution) continue;
      const validated = this.validate(target, solution);
      if (validated) return validated;
    }
    return null;
  }

  /**
   * Solve a shot at a target.
   *
   * @param target target hitbox
   * @param avgSpeed target velocity in blocks/tick (zero for a stationary target)
   */
  shotToEntity(target: AABBComponents, avgSpeed: Vec3 = new Vec3(0, 0, 0), pitch?: number): CheckedShot | null {
    if (pitch !== undefined && Number.isFinite(pitch)) {
      // Explicit pitch: validate just that one arc.
      const yaw = getTargetYaw(this.bot.entity.position, target.position);
      const solution = { yaw, pitch, ticks: 0, hitPosition: { ...target.position } };
      return this.validate(target, solution);
    }

    const key = `${this.weapon}|${target.position.x.toFixed(2)},${target.position.y.toFixed(2)},${target.position.z.toFixed(2)}|${avgSpeed.x.toFixed(2)},${avgSpeed.y.toFixed(2)},${avgSpeed.z.toFixed(2)}|${this.bot.entity.position.x.toFixed(2)},${this.bot.entity.position.y.toFixed(2)},${this.bot.entity.position.z.toFixed(2)}`;

    if (this.cache && this.cache.key === key && this.planningTick - this.cache.tick <= this.options.cacheTicks) {
      return this.cache.result;
    }

    const result = this.solve(target, avgSpeed);
    this.cache = { key, tick: this.planningTick, result };
    return result;
  }

  /**
   * @deprecated Use {@link shotToEntity}; kept for API compatibility.
   * Returns the launch angles only (no hit validation).
   */
  public getNextShot(target: AABBComponents, yaw: number, minPitch: number = -Math.PI / 2): { yaw: number; pitch: number; ticks: number; shift?: boolean } {
    const box = this.toBox(target);
    const physics = getProjectilePhysics(this.weapon);
    let best: ShotSolution | null = null;
    for (const ratio of this.options.aimHeightRatios) {
      const solution = solveShot(this.getOrigin(), box, physics, {
        maxTicks: this.options.maxTicks,
        margin: this.options.margin,
        aimHeightRatio: ratio,
      });
      if (solution && !best) best = solution;
    }
    const baseYaw = Number.isFinite(yaw) ? yaw : getTargetYaw(this.bot.entity.position, target.position);
    if (!best) return { yaw: baseYaw, pitch: NaN, ticks: NaN };
    return {
      yaw: baseYaw,
      pitch: Math.max(minPitch, best.pitch),
      ticks: best.ticks,
      shift: best.pitch > PIOver3,
    };
  }

  /**
   * @deprecated Use {@link shotToEntity}; kept for API compatibility.
   * Enumerates one candidate per aim height instead of scanning every pitch.
   */
  public getAllPossibleShots(target: AABBComponents, yaw: number) {
    const box = this.toBox(target);
    const physics = getProjectilePhysics(this.weapon);
    const shots: Array<{ yaw: number; pitch: number; ticks: number; shift?: boolean }> = [];
    for (const ratio of this.options.aimHeightRatios) {
      const solution = solveShot(this.getOrigin(), box, physics, {
        maxTicks: this.options.maxTicks,
        margin: this.options.margin,
        aimHeightRatio: ratio,
      });
      if (!solution) continue;
      shots.push({ yaw, pitch: solution.pitch, ticks: solution.ticks, shift: solution.pitch > PIOver3 });
    }
    return shots;
  }

  /** Validate explicit shots against blocks and the target hitbox. */
  public checkForBlockIntercepts(target: AABBComponents, ...shots: Array<{ pitch: number; ticks: number; yaw: number }>): CheckedShot {
    for (const { pitch, yaw } of shots) {
      const validated = this.validate(target, { yaw, pitch, ticks: 0, hitPosition: { ...target.position } });
      if (validated) return validated;
    }
    return { hit: false, yaw: NaN, pitch: NaN, ticks: NaN, shotInfo: null };
  }

  /**
   * @deprecated Use {@link shotToEntity}.
   * Retained so existing callers keep compiling; the solver already explores several yaws.
   */
  public getAlternativeYawShots(target: AABBComponents, ...shots: Array<{ pitch: number; ticks: number; yaw: number }>): CheckedShot {
    const direct = this.checkForBlockIntercepts(target, ...shots);
    if (direct.hit) return direct;
    const solved = this.shotToEntity(target);
    return solved ?? { hit: false, yaw: NaN, pitch: NaN, ticks: NaN, shotInfo: null };
  }
}

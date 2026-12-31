import { Entity } from "prismarine-entity";
import { goals, Movements } from "mineflayer-pathfinder";
import { Bot } from "mineflayer";
import { Vec3 } from "vec3";
import { FollowConfig, FullConfig } from "./swordconfigs";

/** Ticks of movement prediction capped so long paths do not overshoot the target. */
export const MAX_PREDICT_TICKS = 10;

interface PathfinderLike {
  setGoal: (goal: unknown, dynamic?: boolean) => void;
  stop: () => void;
  setMovements?: (movements: unknown) => void;
}

/** Read `bot.pathfinder` without requiring the plugin to be loaded. */
function pathfinderOf(bot: Bot): PathfinderLike | undefined {
  return (bot as unknown as { pathfinder?: PathfinderLike }).pathfinder;
}

/** `true` when mineflayer-pathfinder has been loaded for this bot. */
export function hasPathfinder(bot: Bot): boolean {
  return typeof pathfinderOf(bot)?.setGoal === "function";
}

/**
 * Ensure pathfinder has usable movements (the default movements refuse to sprint/free-move
 * on some maps, which made bots hug walls in melee).
 */
export function ensureMovements(bot: Bot): void {
  const pathfinder = pathfinderOf(bot);
  if (!pathfinder?.setMovements) return;
  try {
    const movements = new Movements(bot);
    movements.allowFreeMotion = true;
    movements.allowParkour = true;
    movements.allowSprinting = true;
    movements.canDig = false;
    pathfinder.setMovements(movements);
  } catch {
    /* older pathfinder versions - keep their defaults */
  }
}

/**
 * Follow goal that continuously re-targets a moving entity using the bot's tracker.
 *
 * The previous version computed `round(sqrt(distance) * predictTicks)` ticks of lookahead,
 * which grew without bound with distance (and produced `NaN` at distance 0). Prediction is
 * now a bounded number of ticks.
 */
export class PredictiveGoal extends goals.GoalFollow {
  public readonly bot: Bot;
  public predictTicks: number;
  constructor(bot: Bot, entity: Entity, range: number, predictTicks: number) {
    super(entity, range);
    this.bot = bot;
    this.predictTicks = Math.max(0, Math.min(MAX_PREDICT_TICKS, Math.round(predictTicks)));
    try {
      bot.tracker?.trackEntity?.(entity);
    } catch {
      /* tracker plugin not loaded */
    }
  }

  override heuristic(node: { x: number; y: number; z: number }) {
    const dx = this.x - node.x;
    const dy = this.y - node.y;
    const dz = this.z - node.z;
    return this.distanceXZ(dx, dz) + Math.abs(dy);
  }

  override isEnd(node: { x: number; y: number; z: number }) {
    const dx = this.x - node.x;
    const dy = this.y - node.y;
    const dz = this.z - node.z;
    return dx * dx + dy * dy + dz * dz <= this.rangeSq;
  }

  override hasChanged() {
    const p = this.predictiveFunction(
      this.entity.position.minus(this.bot.entity.position),
      this.entity.position,
      this.bot.tracker?.getEntitySpeed?.(this.entity) ?? new Vec3(0, 0, 0)
    );
    const dx = this.x - p.x;
    const dy = this.y - p.y;
    const dz = this.z - p.z;
    if (dx * dx + dy * dy + dz * dz > this.rangeSq) {
      this.x = p.x;
      this.y = p.y;
      this.z = p.z;
      return true;
    }
    return false;
  }

  /** Predicted entity position `predictTicks` ahead. */
  public predictiveFunction(delta: Vec3, pos: Vec3, vel: Vec3) {
    // `delta` is kept in the signature for backwards compatibility; prediction only needs
    // the target position and velocity.
    void delta;
    if (this.predictTicks <= 0) return pos.clone();
    const predicted = pos.plus(vel.scaled(this.predictTicks));
    if (!Number.isFinite(predicted.x) || !Number.isFinite(predicted.y) || !Number.isFinite(predicted.z)) {
      return pos.clone();
    }
    return predicted;
  }

  distanceXZ(dx: number, dz: number) {
    dx = Math.abs(dx);
    dz = Math.abs(dz);
    return Math.abs(dx - dz) + Math.min(dx, dz) * Math.SQRT2;
  }
}

export function generateGoal(bot: Bot, entity: Entity, options: FullConfig) {
  switch (options.followConfig.mode) {
    case "jump": {
      // Jump-pathing is not available; fall back to a predictive follow goal instead of
      // returning `undefined` (which used to crash pathfinder with an invalid goal).
      return new PredictiveGoal(bot, entity, options.followConfig.distance, 0);
    }

    case "standard": {
      const tmp2 = new PredictiveGoal(
        bot,
        entity,
        options.followConfig.distance,
        options.followConfig.predictTicks ?? 0
      );
      return tmp2;
    }
    case "custom": {
      return options.followConfig.goal(bot, entity, options);
    }
  }
}

interface ComparableGoal {
  entity?: Entity;
  x?: number;
  y?: number;
  z?: number;
  rangeSq?: number;
}

export function goalEquals(_bot: Bot, currentGoal: unknown, goal: unknown, _options: FullConfig) {
  if (currentGoal == null || goal == null) return false;
  const current = currentGoal as ComparableGoal;
  const next = goal as ComparableGoal;
  if (current === next) return true;
  if (current.entity && next.entity) {
    return (
      current.entity === next.entity &&
      current.x === next.x &&
      current.y === next.y &&
      current.z === next.z &&
      current.rangeSq === next.rangeSq
    );
  }
  return false;
}

/**
 * Send a follow goal to pathfinder.
 * Returns the goal, or `false` when pathfinder is unavailable (callers then fall back to
 * direct control-state movement).
 */
export function followEntity(bot: Bot, goal: unknown, _options: FullConfig): unknown | false {
  const pathfinder = pathfinderOf(bot);
  if (!pathfinder || !goal) return false;
  try {
    ensureMovements(bot);
    pathfinder.setGoal(goal, true);
    return goal;
  } catch {
    return false;
  }
}

export function stopFollow(bot: Bot, _mode?: FollowConfig["mode"]) {
  const pathfinder = pathfinderOf(bot);
  if (!pathfinder) return;
  try {
    pathfinder.stop();
  } catch {
    /* ignore */
  }
}

/**
 * Minimal direct approach used when pathfinder is not loaded: walk toward the target and
 * jump over one-block obstacles. This keeps the library usable without
 * mineflayer-pathfinder instead of throwing inside the tick handler.
 */
export function walkTowards(bot: Bot, target: Vec3, sprint = true): void {
  const entity = bot.entity;
  if (!entity) return;
  const delta = target.minus(entity.position);
  const yaw = Math.atan2(-delta.x, -delta.z);
  void yaw;
  bot.setControlState("forward", true);
  bot.setControlState("sprint", sprint);
  const ahead = bot.blockAt(entity.position.offset(delta.x > 0 ? 1 : -1, 0, delta.z > 0 ? 1 : -1));
  if (ahead && ahead.boundingBox === "block" && entity.onGround) {
    bot.setControlState("jump", true);
  } else {
    bot.setControlState("jump", false);
  }
}

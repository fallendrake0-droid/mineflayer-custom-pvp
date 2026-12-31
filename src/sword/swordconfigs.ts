import { Bot } from "mineflayer";
import type { goals } from "mineflayer-pathfinder";
import { Entity } from "prismarine-entity";
import { CompatibilityManager } from "../compat/compatibility";
import { DeepPartial, mergeConfig } from "../combat/config";

export interface FullConfig {
  genericConfig: GenericConfig;
  tapConfig: TapConfig;
  onHitConfig: OnHitConfig;
  strafeConfig: StrafeConfig;
  swingConfig: SwingBehaviorConfig;
  critConfig: CriticalsConfig;
  shieldConfig: ShieldConfig;
  shieldDisableConfig: ShieldDisableConfig;
  rotateConfig: RotateConfig;
  followConfig: FollowConfig;
  /** Weapon auto-selection (new). */
  weaponConfig: WeaponConfig;
  /** Tick budget for expensive checks (new). */
  perfConfig: PerfConfig;
  /** Movement aggression: 0 = keep distance, 1 = stay glued to the target (new). */
  aggression: number;
  /** Defensive behaviour (new). */
  defenseConfig: DefensiveBehaviorConfig;
  cps?: number; // version specific
}

export type ShieldDisableConfig = {
  enabled: boolean;
  mode: "single" | "double";
};

export type GenericConfig = {
  viewDistance: number;
  attackRange: number;
  tooCloseRange: number;
  missChancePerTick: number;
  enemyReach: number;
  hitThroughWalls: boolean;
};

export type SwingBehaviorConfig = {
  mode: "killaura" | "fullswing";
};

export type StrafeModeConfig = {
  mode: "circle" | "random" | "intelligent";
  maxOffset?: number;
};

export type StrafeConfig = {
  enabled: boolean;
  mode: StrafeModeConfig;
};

export type TapConfig = {
  enabled: boolean;
  mode: "wtap" | "stap" | "sprintcancel";
  delay: number;
};

export type KBConfig =
  | {
    enabled: boolean;
    mode: "jump";
  }
  | { enabled: boolean; mode: "velocity"; hRatio?: number; yRatio: number }
  | { enabled: boolean; mode: "shift" | "jumpshift"; delay?: number };

export type OnHitConfig = {
  enabled: boolean;
  mode: "backoff";
  kbCancel: KBConfig;
  tickCount?: number;
};

export type ReactionCritConfig =
  | {
    enabled: false;
  }
  | { enabled: true; maxWaitTicks?: number; maxWaitDistance?: number; maxPreemptiveTicks?: number };

export type CriticalsConfig = {
  enabled: boolean;
  reaction: ReactionCritConfig;
  mode: "hop" | "shorthop" | "packet";
  /** Only for hop/shorthop. */
  attemptRange?: number;
  /** Only for packet crits. */
  bypass?: boolean;
};

export type ShieldConfig = {
  enabled: boolean;
  mode: "legit" | "blatant";
};

export type RotateConfig = {
  enabled: boolean;
  smooth: boolean;
  lookAtHidden: boolean;
  mode: "legit" | "instant" | "constant" | "silent" | "ignore";
};

export type FollowConfig = {
} & (
  | { mode: "standard", predictTicks?: number, distance: number }
  | { mode: "jump", distance: number }
  | { mode: "custom", goal: (bot: Bot, entity: Entity, options: FullConfig) => goals.Goal }
);

export type WeaponConfig = {
  /** Automatically equip the best weapon for the situation. */
  autoSwitch: boolean;
  /** Swap to an axe while the opponent is shielding. */
  preferShieldBreaker: boolean;
  /** Weapons below this remaining durability fraction are ignored. */
  minDurabilityFraction: number;
  /** Minimum ticks between weapon switches. */
  switchCooldownTicks: number;
};

export type PerfConfig = {
  /** Ticks between line-of-sight raycasts. */
  lineOfSightInterval: number;
  /** Ticks between weapon re-evaluation. */
  weaponEvaluationsInterval: number;
  /** Minimum ticks between pathfinder goal updates (20 / calls per second). */
  pathfinderIntervalTicks: number;
};

export type DefensiveBehaviorConfig = {
  enabled: boolean;
  /** Retreat when health drops to/below this value (0-20). */
  retreatHealth: number;
  /** Stop chasing beyond this distance (blocks). */
  disengageDistance: number;
};

export const defaultConfig: FullConfig = {
  genericConfig: {
    viewDistance: 128,
    attackRange: 3,
    tooCloseRange: 2.5,
    missChancePerTick: 0.0,
    enemyReach: 3,
    hitThroughWalls: false,
  },
  tapConfig: {
    enabled: true,
    mode: "wtap",
    delay: 0,
  },
  strafeConfig: {
    enabled: true,
    mode: {
      mode: "intelligent",
      maxOffset: Math.PI / 2,
    },
  },
  critConfig: {
    enabled: true,
    mode: "hop",
    attemptRange: 2,
    reaction: {
      enabled: true,
      maxPreemptiveTicks: 1,
      maxWaitTicks: 5,
      maxWaitDistance: 5,
    },
  },
  onHitConfig: {
    enabled: true,
    mode: "backoff",
    kbCancel: {
      enabled: true,
      mode: "jump",
    },
  },
  rotateConfig: {
    enabled: true,
    smooth: false,
    lookAtHidden: true,
    mode: "constant",
  },
  shieldConfig: {
    enabled: true,
    mode: "legit",
  },
  shieldDisableConfig: {
    enabled: true,
    mode: "single", // not used rn
  },
  swingConfig: {
    mode: "fullswing",
  },
  followConfig: {
    mode: "standard",
    distance: 3,
    predictTicks: 4,
  },
  weaponConfig: {
    autoSwitch: true,
    preferShieldBreaker: true,
    minDurabilityFraction: 0.1,
    switchCooldownTicks: 10,
  },
  perfConfig: {
    lineOfSightInterval: 2,
    weaponEvaluationsInterval: 4,
    pathfinderIntervalTicks: 5,
  },
  aggression: 0.65,
  defenseConfig: {
    enabled: true,
    retreatHealth: 6,
    disengageDistance: 40,
  },
  cps: 15,
};

/**
 * Build a config for a bot.
 *
 * Version detection is best-effort and must never throw: this used to call
 * `bot.supportFeature()` directly, which throws when the plugin is loaded before the
 * handshake has completed (the documented usage!). Version-specific behaviour is now
 * gated at runtime by the compatibility manager instead of baking it into the config.
 */
export function getConfig(bot: Bot): FullConfig {
  const ret = JSON.parse(JSON.stringify(defaultConfig)) as FullConfig;

  const compat = new CompatibilityManager(bot as never);
  if (compat.supportFeature("doesntHaveOffHandSlot")) {
    if (ret.critConfig.reaction) ret.critConfig.reaction.enabled = false; // don't bother, just hit when you can
    ret.shieldDisableConfig.enabled = false; // no offhand, no need to disable shield
    ret.shieldConfig.enabled = false; // no offhand, no need to use shield
  }

  return ret;
}

/**
 * Deep-merge a partial config over an existing one (runtime reconfiguration).
 * Unknown keys are ignored by the type system; values are not clamped here because the
 * legacy config has no schema, but obviously invalid numbers are corrected.
 */
export function mergeSwordConfig(base: FullConfig, patch: DeepPartial<FullConfig>): FullConfig {
  const merged = mergeConfig(base as unknown as Record<string, unknown>, patch as never) as unknown as FullConfig;
  const positive = (value: number, fallback: number) => (Number.isFinite(value) && value > 0 ? value : fallback);
  merged.genericConfig.attackRange = positive(merged.genericConfig.attackRange, base.genericConfig.attackRange);
  merged.genericConfig.viewDistance = positive(merged.genericConfig.viewDistance, base.genericConfig.viewDistance);
  merged.genericConfig.enemyReach = positive(merged.genericConfig.enemyReach, base.genericConfig.enemyReach);
  merged.genericConfig.tooCloseRange = Math.max(0, merged.genericConfig.tooCloseRange);
  merged.genericConfig.missChancePerTick = Math.min(1, Math.max(0, merged.genericConfig.missChancePerTick));
  merged.perfConfig.lineOfSightInterval = Math.max(1, Math.round(merged.perfConfig.lineOfSightInterval || 1));
  merged.perfConfig.weaponEvaluationsInterval = Math.max(1, Math.round(merged.perfConfig.weaponEvaluationsInterval || 1));
  merged.perfConfig.pathfinderIntervalTicks = Math.max(1, Math.round(merged.perfConfig.pathfinderIntervalTicks || 1));
  merged.aggression = Math.min(1, Math.max(0, Number.isFinite(merged.aggression) ? merged.aggression : 0.65));
  merged.weaponConfig.minDurabilityFraction = Math.min(0.9, Math.max(0, merged.weaponConfig.minDurabilityFraction));
  merged.weaponConfig.switchCooldownTicks = Math.max(0, Math.round(merged.weaponConfig.switchCooldownTicks));
  return merged;
}

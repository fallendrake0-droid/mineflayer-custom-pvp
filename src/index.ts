import type { Bot } from "mineflayer";
import type { Entity } from "prismarine-entity";
import { Shot } from "@nxg-org/mineflayer-trajectories";
import utilPlugin from "@nxg-org/mineflayer-util-plugin";
import trackerPlugin from "@nxg-org/mineflayer-tracker";

import { SwordPvp } from "./sword/swordpvp";
import { BowPVP } from "./bow/bowpvp";
import { CombatController } from "./combat/controller";
import type { PvPConfig } from "./combat/config";
import type { CompatibilityReport } from "./compat/compatibility";

declare module "mineflayer" {
  interface Bot {
    /** Full controller created by this plugin (2.x). */
    pvp: CombatController;
    swordpvp: SwordPvp;
    bowpvp: BowPVP;
  }
  interface BotEvents {
    attackedTarget: (target: Entity, reason?: string, ticks?: number) => void;
    stoppedAttacking: () => void;
    startedAttacking: (target: Entity) => void;
    targetBlockingUpdate: (target: Entity, blocking: boolean) => void;
    /** Emitted once the Minecraft version is known, with the compatibility report. */
    pvpCompatibility: (report: CompatibilityReport) => void;
  }
}

let smoothLookWarned = false;

/**
 * Load the mineflayer plugins this library depends on.
 * Each load is guarded so that reloading the plugin is harmless, and optional plugins
 * (smooth-look) failing to resolve never breaks combat.
 */
function ensurePlugins(bot: Bot): void {
  if (!bot.util) bot.loadPlugin(utilPlugin);
  if (!bot.tracker) bot.loadPlugin(trackerPlugin);

  const botWithLook = bot as Bot & { smoothLook?: unknown };
  if (!botWithLook.smoothLook) {
    try {
      // Optional dependency: only loaded when installed. Pulling three.js into every
      // process for the occasional smooth rotation is not worth it otherwise.
          const lookPlugin = require("@nxg-org/mineflayer-smooth-look") as {
        loader?: (bot: Bot) => void;
        default?: (bot: Bot) => void;
      };
      const loader = lookPlugin.loader ?? lookPlugin.default;
      if (typeof loader === "function") bot.loadPlugin(loader as never);
    } catch {
      if (!smoothLookWarned) {
        smoothLookWarned = true;
        // Not an error: `rotateConfig.smooth` simply falls back to instant lookAt.
        console.info(
          "[mineflayer-custom-pvp] @nxg-org/mineflayer-smooth-look is not installed; smooth rotation is disabled."
        );
      }
    }
  }
}

export interface PluginOptions {
  /** Higher level configuration for the controller. */
  config?: Partial<PvPConfig>;
  /** Log a warning when the server version is not covered by the installed data. */
  warnOnUnsupportedVersion?: boolean;
}

/**
 * mineflayer plugin entry point.
 *
 * Usage (unchanged from 1.x):
 * ```ts
 * bot.loadPlugin(customPVP)
 * bot.once("spawn", () => bot.pvp.attack(nearestPlayer))
 * ```
 *
 * Safe to call before the bot has connected: nothing in here reads
 * `bot.supportFeature` / `bot.version` synchronously.
 */
export default function plugin(bot: Bot, options: PluginOptions = {}): CombatController {
  ensurePlugins(bot);

  const botWithPvp = bot as Bot & { pvp?: CombatController };
  if (botWithPvp.pvp) {
    // Plugin was loaded twice: reuse the existing controller instead of stacking listeners.
    return botWithPvp.pvp;
  }

  const controller = new CombatController(bot, options.config ?? {});

  bot.pvp = controller;
  bot.swordpvp = controller.swordpvp;
  bot.bowpvp = controller.bowpvp;

  let announced = false;
  const announceCompatibility = () => {
    if (announced) return;
    announced = true;
    const report = controller.compat.report();
    if (options.warnOnUnsupportedVersion !== false) controller.compat.warnIfUnverified();
    try {
      bot.emit("pvpCompatibility" as never, report as never);
    } catch {
      /* listeners may throw; never break plugin init */
    }
  };
  // The version is only known after the handshake, which is why this is deferred.
  bot.once("inject_allowed" as never, announceCompatibility as never);
  bot.once("spawn", announceCompatibility);
  if (bot.version) announceCompatibility();

  let disposed = false;
  const disposeOnce = () => {
    if (disposed) return;
    disposed = true;
    controller.dispose();
  };
  bot.once("end", disposeOnce);
  bot.once("kicked", disposeOnce);

  return controller;
}

export { plugin };
export { CombatController } from "./combat/controller";
export type { CombatControllerOptions } from "./combat/controller";
export { SwordPvp } from "./sword/swordpvp";
export { BowPVP, BOW_FULL_DRAW_TICKS, CROSSBOW_LOAD_TICKS, DEFAULT_BOW_PVP_OPTIONS } from "./bow/bowpvp";
export type { BowPvpOptions } from "./bow/bowpvp";
export { ShotPlanner, DEFAULT_SHOT_PLANNER_OPTIONS } from "./bow/shotPlanner";
export type { CheckedShot, ShotPlannerOptions } from "./bow/shotPlanner";

// Configuration
export {
  DEFAULT_PVP_CONFIG,
  mergeConfig,
  normalizeConfig,
  validateConfig,
  requiresRestart,
} from "./combat/config";
export type {
  PvPConfig,
  CombatConfig,
  PerformanceConfig,
  WeaponsConfig,
  DefensiveConfig,
  DeepPartial,
  ConfigValidationResult,
  ConfigValidationIssue,
  TargetSelectionStrategy,
} from "./combat/config";
export { defaultConfig, getConfig, mergeSwordConfig } from "./sword/swordconfigs";
export type {
  FullConfig,
  GenericConfig,
  TapConfig,
  OnHitConfig,
  StrafeConfig,
  SwingBehaviorConfig,
  CriticalsConfig,
  ShieldConfig,
  ShieldDisableConfig,
  RotateConfig,
  FollowConfig,
  WeaponConfig,
  PerfConfig,
  DefensiveBehaviorConfig,
  KBConfig,
  ReactionCritConfig,
} from "./sword/swordconfigs";

// Compatibility
export {
  CompatibilityManager,
  getDependencyVersions,
} from "./compat/compatibility";
export type { CompatibilityReport, DependencyReport, BotLike } from "./compat/compatibility";
export {
  VERIFIED_MAX_VERSION,
  VERIFIED_MAX_PROTOCOL,
  FEATURE_MINIMUM_VERSIONS,
  KNOWN_PROTOCOLS,
  compareVersions,
  getVersionProfile,
  isVerifiedVersion,
  parseVersion,
} from "./compat/versions";
export type { CombatFeature, VersionProfile, SupportLevel } from "./compat/versions";
export { resolveHandStateLayout, HAND_STATE_FLAGS } from "./compat/metadata";
export type { HandStateLayout } from "./compat/metadata";

// Weapons
export {
  WEAPON_STATS,
  getWeaponStats,
  getWeaponKind,
  attackCooldownTicks,
  cooldownProgress,
  damageMultiplier,
  estimateDamage,
  damagePerSecond,
  damagePerSecondWithEnchants,
  enchantDamageBonus,
  durabilityFraction,
  isMeleeWeapon,
} from "./combat/weaponStats";
export type { WeaponStats, WeaponKind, ItemLike, TargetCategory } from "./combat/weaponStats";
export { WeaponManager, classifyTarget, DEFAULT_WEAPON_OPTIONS } from "./combat/weaponManager";
export type { WeaponContext, WeaponCandidate, WeaponManagerOptions } from "./combat/weaponManager";

// Targeting / movement / defence
export { TargetTracker, selectTarget, scoreTarget } from "./combat/targetTracker";
export type { TrackedTarget, TargetEntityLike, ScoredTarget } from "./combat/targetTracker";
export { planMovement, applyPlan, resetControls, blindSide, EMPTY_PLAN } from "./combat/movement";
export type { MovementPlan, MovementInput, MovementState } from "./combat/movement";
export { DefensiveController, defend } from "./combat/defensiveController";
export { decideDefense, assessThreat, armorPoints, armorDamageReduction, isFood } from "./combat/defensive";
export type { DefenseAction, DefenseInput } from "./combat/defensive";

// Projectiles
export {
  getProjectilePhysics,
  hasProjectilePhysics,
  bowPower,
  bowLaunchSpeed,
  directionFromYawPitch,
  simulateShot,
  solveShot,
  solveIntercept,
  predictEntityPosition,
  ballisticPitch,
} from "./combat/projectile";
export type { ProjectilePhysics, ShotSolution, TargetBox } from "./combat/projectile";

// Misc
export * from "./kits";
export { attack } from "./util/customAttack";
export { Shot };

// ---------------------------------------------------------------------------
// PvP Skills Trainer
// ---------------------------------------------------------------------------
export {
  PvpTrainer,
  TrainingStore,
  SandboxArena,
  DrillRunner,
  TrainingDashboard,
  createLiveTraining,
  trainableBotFromMineflayer,
  createDrill,
  listDrills,
  findDrillMetadata,
  drillsByCategory,
  coveredSkills,
  levelInfo,
  sessionXp,
  skillSummary,
  progressOverview,
  recommendDrills,
  suggestedDifficulty,
  recordSession,
  historyPoints,
  personalBests,
  ACHIEVEMENTS,
  achievementList,
  buildChallenges,
  validateCustomDrill,
  validateRoutine,
  buildDrillConfig,
  routineDurationTicks,
  DRILL_FACTORIES,
  defaultStoragePath,
} from "./training";
export type {
  TrainableBot,
  TrainableEntity,
  TrainableBotEntity,
  StudentHandle,
  OpponentHandle,
  OpponentDirective,
  Drill,
  DrillContext,
  DrillEvent,
  DrillConfig,
  DrillMetadata,
  DrillCategory,
  SkillTag,
  DifficultyLevel,
  Capability,
  MetricSnapshot,
  SessionResult,
  SessionStatus,
  TrainingProfile,
  StoredSession,
  RoutineDefinition,
  RoutineStep,
  DashboardState,
  ActiveSession,
  SectionState,
  Recommendation,
  RecordOutcome,
  LevelInfo,
  CustomDrillSpec,
  LiveSetup,
  LiveSetupOptions,
  DashboardServerOptions,
  TrainerOptions,
  StartOptions,
} from "./training";

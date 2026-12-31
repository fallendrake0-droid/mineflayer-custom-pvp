import type { Bot } from 'mineflayer';
import type { Entity } from 'prismarine-entity';
import {
  DeepPartial,
  PvPConfig,
  normalizeConfig,
  validateConfig,
  ConfigValidationResult,
} from './config';
import { CompatibilityManager, CompatibilityReport } from '../compat/compatibility';
import { SwordPvp } from '../sword/swordpvp';
import { BowPVP } from '../bow/bowpvp';
import { CombatInventory, createInventory } from './inventory';
import { WeaponManager } from './weaponManager';
import { DefensiveController } from './defensiveController';
import { TargetEntityLike, TargetTracker, selectTarget } from './targetTracker';
import type { FullConfig } from '../sword/swordconfigs';

export interface CombatControllerOptions {
  /** Validation/normalisation errors are thrown by default; set to true to only warn. */
  tolerateInvalidConfig?: boolean;
  /** Throw when an attack is requested but the item is missing (default false). */
  throwOnMissingWeapon?: boolean;
}

interface BotWithEntities {
  entities?: Record<string, Entity>;
}

/**
 * Top level orchestrator: owns the melee/ranged controllers and the shared managers
 * (weapons, targets, defence) and exposes the typed `PvPConfig`.
 *
 * This is the object exposed as `bot.pvp`; `bot.swordpvp` and `bot.bowpvp` keep working for
 * backwards compatibility.
 */
export class CombatController {
  readonly compat: CompatibilityManager;
  readonly inventory: CombatInventory;
  readonly weapons: WeaponManager;
  readonly targets: TargetTracker;
  readonly defense: DefensiveController;
  readonly swordpvp: SwordPvp;
  readonly bowpvp: BowPVP;

  private currentConfig: PvPConfig;
  private isDisposed = false;
  private cachedTargets?: TargetEntityLike[];
  private cachedTargetsAt = 0;
  /** Whether this controller created (and therefore must dispose) the melee/ranged fighters. */
  private ownsControllers = true;

  constructor(
    private readonly bot: Bot,
    config: DeepPartial<PvPConfig> = {},
    options: CombatControllerOptions = {}
  ) {
    const validation = validateConfig(config);
    if (!validation.valid && !options.tolerateInvalidConfig) {
      const details = validation.errors.map((issue) => `${issue.path}: ${issue.message}`).join('; ');
      throw new RangeError(`Invalid PvP config: ${details}`);
    }
    this.currentConfig = normalizeConfig(config);

    this.compat = new CompatibilityManager(bot as never);
    this.inventory = createInventory(bot as never);
    this.weapons = new WeaponManager(this.compat, this.inventory, {
      minDurabilityFraction: this.currentConfig.weapons.minDurabilityFraction,
      preferShieldBreaker: this.currentConfig.weapons.preferShieldBreaker,
      switchCooldownTicks: this.currentConfig.weapons.switchCooldownTicks,
    });
    this.targets = new TargetTracker({ maxTrackedTargets: this.currentConfig.performance.maxTrackedTargets });
    this.defense = new DefensiveController(this.currentConfig.defense);

    // Reuse the controllers installed by the mineflayer plugin instead of starting a second
    // physics loop: two SwordPvp instances on one bot would double every tick's work.
    const installed = (bot as Bot & { pvp?: CombatController }).pvp;
    if (installed && installed !== this && installed.swordpvp && installed.bowpvp) {
      this.swordpvp = installed.swordpvp;
      this.bowpvp = installed.bowpvp;
      this.ownsControllers = false;
    } else {
      this.swordpvp = new SwordPvp(bot);
      this.bowpvp = new BowPVP(bot, {
        planningInterval: this.currentConfig.performance.projectilePlanningInterval,
      });
      this.ownsControllers = true;
    }

    this.applyConfigToControllers(this.currentConfig);
  }

  /** `true` when the underlying melee/ranged controllers were disposed. */
  get disposed(): boolean {
    return this.isDisposed;
  }

  /** Current (normalised) configuration. */
  get config(): PvPConfig {
    return this.currentConfig;
  }

  /** Compatibility report for the bot's Minecraft version. */
  get compatibility(): CompatibilityReport {
    return this.compat.report();
  }

  /** Validate a partial config without applying it. */
  validate(patch: DeepPartial<PvPConfig>): ConfigValidationResult {
    return validateConfig(patch);
  }

  /**
   * Update configuration at runtime.
   * @throws RangeError for structurally invalid input
   */
  updateConfig(patch: DeepPartial<PvPConfig>): PvPConfig {
    this.currentConfig = normalizeConfig(
      mergeDeep(this.currentConfig as unknown as Record<string, unknown>, patch as never) as unknown as DeepPartial<PvPConfig>
    );
    this.applyConfigToControllers(this.currentConfig);
    return this.currentConfig;
  }

  private applyConfigToControllers(config: PvPConfig): void {
    this.weapons.setOptions({
      minDurabilityFraction: config.weapons.minDurabilityFraction,
      preferShieldBreaker: config.weapons.preferShieldBreaker,
      switchCooldownTicks: config.weapons.switchCooldownTicks,
    });
    this.targets.setOptions({ maxTrackedTargets: config.performance.maxTrackedTargets });
    this.defense.setConfig(config.defense);

    const swordPatch: DeepPartial<FullConfig> = {
      genericConfig: {
        viewDistance: config.combat.maxTargetDistance,
        attackRange: 3,
        hitThroughWalls: false,
      },
      critConfig: { enabled: config.combat.crits && config.combat.enabled },
      strafeConfig: { enabled: config.combat.strafe && config.combat.enabled },
      weaponConfig: {
        autoSwitch: config.combat.weaponSwitching && config.weapons.autoSwitch,
        preferShieldBreaker: config.weapons.preferShieldBreaker,
        minDurabilityFraction: config.weapons.minDurabilityFraction,
        switchCooldownTicks: config.weapons.switchCooldownTicks,
      },
      defenseConfig: {
        enabled: config.combat.defensiveBehavior && config.defense.enabled,
        retreatHealth: config.defense.retreatHealth,
        disengageDistance: config.defense.disengageDistance,
      },
      perfConfig: {
        lineOfSightInterval: config.performance.lineOfSightInterval,
        // `maxPathfinderCallsPerSecond` is a per-second budget; convert it to ticks.
        pathfinderIntervalTicks: Math.max(1, Math.ceil(20 / Math.max(1, config.performance.maxPathfinderCallsPerSecond))),
      },
      aggression: config.combat.aggression,
    };
    this.swordpvp.setOptions(swordPatch);
    this.cachedTargets = undefined;
  }

  /**
   * Players currently within `combat.maxTargetDistance`.
   *
   * The result is cached for `performance.updateInterval` milliseconds: scanning every entity
   * on every tick is the most expensive part of target selection on crowded servers.
   */
  nearbyTargets(): TargetEntityLike[] {
    const now = Date.now();
    if (this.cachedTargets && now - this.cachedTargetsAt < this.currentConfig.performance.updateInterval) {
      return this.cachedTargets;
    }
    const entities = (this.bot as unknown as BotWithEntities).entities;
    if (!entities) return [];
    const botPosition = this.bot.entity?.position;
    if (!botPosition) return [];
    const max = this.currentConfig.combat.maxTargetDistance;
    const result: TargetEntityLike[] = [];
    for (const entity of Object.values(entities)) {
      if (!entity || entity === this.bot.entity) continue;
      if (entity.type !== 'player' && !entity.username) continue;
      const dx = entity.position.x - botPosition.x;
      const dy = entity.position.y - botPosition.y;
      const dz = entity.position.z - botPosition.z;
      if (dx * dx + dy * dy + dz * dz > max * max) continue;
      result.push(entity as unknown as TargetEntityLike);
    }
    this.cachedTargets = result;
    this.cachedTargetsAt = now;
    return result;
  }

  /**
   * Pick the combat style that fits the current distance and inventory.
   *
   * Ranged combat is chosen when a supported bow/crossbow is available *and* the target is
   * beyond `weapons.rangedDistance` (or unreachable in melee).
   */
  chooseStyle(target?: Entity | null): 'melee' | 'ranged' {
    const candidate = target ?? this.selectTarget();
    if (!candidate) return 'melee';
    if (!this.currentConfig.weapons.autoSwitch || !this.weapons.getBestRanged()) return 'melee';
    const botPosition = this.bot.entity?.position;
    if (!botPosition) return 'melee';
    const distance = botPosition.distanceTo(candidate.position);
    return distance > this.currentConfig.weapons.rangedDistance ? 'ranged' : 'melee';
  }

  /** Attack with whichever style {@link chooseStyle} prefers. */
  async engage(target?: Entity | null): Promise<Entity | null> {
    const chosen = target ?? this.selectTarget();
    if (!chosen) return null;
    return this.chooseStyle(chosen) === 'ranged' ? this.attackRanged(chosen) : this.attack(chosen);
  }

  /** Best target according to `combat.targetSelection`, or `null`. */
  selectTarget(candidates?: readonly TargetEntityLike[]): Entity | null {
    // Before the spawn packet there is no `bot.entity`: no position, no possible target.
    const botPosition = this.bot.entity?.position;
    if (!botPosition) return null;
    const list = candidates ?? this.nearbyTargets();
    const scored = selectTarget(list, {
      botPosition,
      botHealth: this.bot.health ?? 20,
      strategy: this.currentConfig.combat.targetSelection,
      maxDistance: this.currentConfig.combat.maxTargetDistance,
      aggression: this.currentConfig.combat.aggression,
    });
    return (scored?.entity as unknown as Entity) ?? null;
  }

  /** Start melee combat with `target`, or with the best target when omitted. */
  async attack(target?: Entity | null): Promise<Entity | null> {
    if (!this.currentConfig.combat.enabled) return null;
    const chosen = target ?? this.selectTarget();
    if (!chosen) return null;
    for (const id of this.targets.ids()) {
      if (id !== chosen.id) this.targets.forget(id);
    }
    this.targets.observe(chosen as unknown as TargetEntityLike, 0);
    await this.swordpvp.attack(chosen);
    return chosen;
  }

  /** Start ranged combat with `target`, or with the best target when omitted. */
  async attackRanged(target?: Entity | null, weapon?: string): Promise<Entity | null> {
    if (!this.currentConfig.combat.enabled) return null;
    const chosen = target ?? this.selectTarget();
    if (!chosen) return null;
    await this.bowpvp.attack(chosen, weapon);
    return chosen;
  }

  /** Stop both combat controllers and release control states. */
  stop(): void {
    this.swordpvp.stop();
    this.bowpvp.stop();
  }

  /**
   * Release all listeners; the controller is unusable afterwards.
   *
   * Controllers adopted from an already installed plugin instance are left alone so that
   * disposing a temporary orchestrator cannot disarm the bot's own combat plugin.
   */
  dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;
    if (this.ownsControllers) {
      this.swordpvp.dispose();
      this.bowpvp.dispose();
    }
    this.targets.clear();
  }
}

/** Minimal deep merge used by {@link CombatController.updateConfig}. */
function mergeDeep<T extends Record<string, unknown>>(base: T, patch: DeepPartial<T>): T {
  const result: Record<string, unknown> = { ...base };
  for (const key of Object.keys(patch)) {
    const incoming = (patch as Record<string, unknown>)[key];
    if (incoming === undefined) continue;
    const existing = result[key];
    if (
      incoming !== null &&
      typeof incoming === 'object' &&
      !Array.isArray(incoming) &&
      existing !== null &&
      typeof existing === 'object' &&
      !Array.isArray(existing)
    ) {
      result[key] = mergeDeep(existing as Record<string, unknown>, incoming as Record<string, unknown>);
    } else {
      result[key] = incoming;
    }
  }
  return result as T;
}

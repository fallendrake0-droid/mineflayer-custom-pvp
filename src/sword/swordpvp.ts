import { AABBUtils } from "@nxg-org/mineflayer-util-plugin";
import { Bot } from "mineflayer";
import { Entity } from "prismarine-entity";
import { Item } from "prismarine-item";
import { EventEmitter } from "events";
import { Vec3 } from "vec3";
import { getTargetYaw, lookingAt } from "../calc/mathUtils";
import { attack } from "../util";
import { FullConfig, getConfig, mergeSwordConfig } from "./swordconfigs";
import { MaxDamageOffset, NewPVPTicks, OldPVPTicks } from "./sworddata";
import { followEntity, generateGoal, goalEquals, hasPathfinder, stopFollow, walkTowards } from "./swordutil";
import { CompatibilityManager } from "../compat/compatibility";
import { CombatInventory, createInventory } from "../combat/inventory";
import { WeaponManager } from "../combat/weaponManager";
import { classifyTarget } from "../combat/weaponManager";
import { getWeaponKind } from "../combat/weaponStats";
import { DeepPartial } from "../combat/config";
import { TargetTracker } from "../combat/targetTracker";
import {
  INITIAL_MOVEMENT_STATE,
  MovementPlan,
  MovementState,
  applyPlan,
  planMovement,
  resetControls,
} from "../combat/movement";
import { ItemLike, cooldownProgress, damageMultiplier, getWeaponStats } from "../combat/weaponStats";
import { defend, DefensiveController } from "../combat/defensiveController";

const { getEntityAABB } = AABBUtils;

const PIOver3 = Math.PI / 3;

interface TrackerLike {
  trackEntity?: (entity: Entity) => void;
  stopTrackingEntity?: (entity: Entity) => void;
  getEntitySpeed?: (entity: Entity) => Vec3 | null;
}

interface UtilLike {
  entity?: {
    isOffHandActive?: (entity?: Entity) => boolean;
    isShielded?: (entity?: Entity) => boolean;
  };
  raytrace?: {
    entityRaytrace?: (
      position: Vec3,
      direction: Vec3,
      maxDistance: number,
      matcher: (entity: Entity) => boolean
    ) => Entity | null;
  };
  getViewDir?: () => Vec3;
  move?: { forceLookAt?: (point: Vec3) => void };
  inv?: {
    customEquip?: (item: Item, destination: string) => Promise<boolean>;
    getAllItems?: () => Array<Item | null>;
  };
}

interface SmoothLookLike {
  lookAt?: (point: Vec3) => unknown;
}

type BotWithPlugins = Bot & {
  tracker?: TrackerLike;
  util?: UtilLike;
  smoothLook?: SmoothLookLike;
};

/**
 * The main melee pvp controller.
 *
 * Public surface (properties, methods, events and the `options` object) is backwards
 * compatible with 1.x. Behavioural fixes over 1.x:
 *
 *  - no `bot.supportFeature()` call during construction (it threw when the plugin was
 *    loaded before the handshake, which is the documented usage),
 *  - every listener is registered once and removed by {@link dispose} (the old version
 *    leaked `physicsTick` handlers for every bot that was created and discarded),
 *  - shield detection uses the version-correct metadata layout instead of a hard-coded
 *    index (index 6 is `pose` on 1.20+, so `util.entity.isOffHandActive` silently failed),
 *  - weapon lookup is exact (`_axe` no longer matches `_pickaxe`),
 *  - attack cooldowns come from a verified weapon table and the vanilla cooldown curve,
 *  - movement is planned as a whole (distance band + adaptive strafing + ledge/ceiling
 *    awareness) and only changed control states are written,
 *  - line-of-sight raycasts and weapon re-evaluation are throttled.
 */
export class SwordPvp extends EventEmitter {
  public ticksToNextAttack: number = 0;
  public ticksSinceTargetAttack: number = 0;
  public ticksSinceLastHurt: number = 0;
  public ticksSinceLastTargetHit: number = 0;
  public ticksSinceLastSwitch: number = 0;
  public wasInRange: boolean = false;
  public wasVisible: boolean = false;
  public meleeAttackRate: MaxDamageOffset;
  public target?: Entity;
  public lastTarget?: Entity;
  /** Tick of the last pathfinder goal update (rate limiting). */
  public lastPathfinderTick = 0;
  public weaponOfChoice: string = "sword";

  private readonly compat: CompatibilityManager;
  private readonly inventory: CombatInventory;
  private readonly weapons: WeaponManager;
  private readonly velocityTracker: TargetTracker;
  private readonly defense: DefensiveController;

  private willBeFirstHit: boolean = true;
  private tickOverride: boolean = false;
  private targetShielding: boolean = false;
  private shieldToggleListener?: (entity: Entity, reason: string, ticks: number) => void;

  private movementState: MovementState = { ...INITIAL_MOVEMENT_STATE };
  private lastPlan?: MovementPlan;
  private targetGoal?: unknown;

  private tick = 0;
  private ticksSinceLastAttack = 1e6;
  private lastEatTick = -Infinity;
  private lastLosTick = -Infinity;
  private lastWeaponEvalTick = -Infinity;
  private lastHealth: number;
  private busy = false;
  private attached = false;
  private disposed = false;
  private kbShiftUntilTick = 0;
  private pendingVelocityListener: ((packet: { entityId: number }) => void) | null = null;
  private readonly boundListeners: Array<[string, (...args: never[]) => void]> = [];

  constructor(public bot: Bot, public options: FullConfig = getConfig(bot)) {
    super();
    this.compat = new CompatibilityManager(bot as never);
    this.inventory = createInventory(bot as never);
    this.weapons = new WeaponManager(this.compat, this.inventory, {
      minDurabilityFraction: options.weaponConfig?.minDurabilityFraction ?? 0.1,
      preferShieldBreaker: options.weaponConfig?.preferShieldBreaker ?? true,
      switchCooldownTicks: options.weaponConfig?.switchCooldownTicks ?? 10,
    });
    this.velocityTracker = new TargetTracker({ maxTrackedTargets: 4 });
    this.defense = new DefensiveController({
      enabled: options.defenseConfig?.enabled ?? true,
      retreatHealth: options.defenseConfig?.retreatHealth ?? 6,
      eatBelowFood: 16,
      useShield: options.shieldConfig?.enabled ?? true,
      disengageDistance: options.defenseConfig?.disengageDistance ?? 40,
    });
    this.lastHealth = this.bot.health ?? 20;

    this.meleeAttackRate = this.compat.supportFeature("doesntHaveOffHandSlot")
      ? new OldPVPTicks(bot, options.cps ?? 15)
      : new NewPVPTicks(bot);

    this.attachListeners();
  }

  // ---------------------------------------------------------------- lifecycle

  private attachListeners(): void {
    if (this.attached || this.disposed) return;
    this.attached = true;
    const bot = this.bot as Bot & { on: (event: string, listener: (...args: never[]) => void) => unknown };
    const register = (event: string, listener: (...args: never[]) => void) => {
      bot.on(event, listener);
      this.boundListeners.push([event, listener]);
    };
    register("physicsTick", this.update as () => void);
    register("physicsTick", this.checkForShield as () => void);
    register("entitySwingArm", this.swingUpdate as (...args: never[]) => void);
    register("entityUpdate", this.hurtUpdate as (...args: never[]) => void);
    register("entityDead", this.removalUpdate as (...args: never[]) => void);
    register("entityGone", this.removalUpdate as (...args: never[]) => void);
    register("health", this.onHealth as (...args: never[]) => void);
    register("end", this.dispose as (...args: never[]) => void);
  }

  /**
   * Remove every listener this instance registered and release control states.
   * Idempotent; also called automatically on bot `end` so short-lived bots do not leak.
   */
  public dispose = (): void => {
    if (this.disposed) return;
    this.disposed = true;
    this.attached = false;
    const bot = this.bot as Bot & { removeListener: (event: string, listener: (...args: never[]) => void) => unknown };
    for (const [event, listener] of this.boundListeners) {
      try {
        bot.removeListener(event, listener);
      } catch {
        /* ignore */
      }
    }
    this.boundListeners.length = 0;
    this.detachVelocityListener();
    this.clearShieldToggleListener();
    this.removeAllListeners();
    this.target = undefined;
    this.lastPlan = undefined;
    this.velocityTracker.clear();
    try {
      resetControls(this.bot);
      stopFollow(this.bot);
    } catch {
      /* disconnected */
    }
  };

  /** @deprecated alias of {@link dispose} kept for symmetry with 1.x call sites. */
  public cleanup(): void {
    this.dispose();
  }

  // ------------------------------------------------------------------ config

  /** Merge new options at runtime (validated/clamped). */
  public setOptions(patch: DeepPartial<FullConfig>): void {
    this.options = mergeSwordConfig(this.options, patch);
    this.weapons.setOptions({
      minDurabilityFraction: this.options.weaponConfig.minDurabilityFraction,
      preferShieldBreaker: this.options.weaponConfig.preferShieldBreaker,
      switchCooldownTicks: this.options.weaponConfig.switchCooldownTicks,
    });
    this.defense.setConfig({
      enabled: this.options.defenseConfig.enabled,
      retreatHealth: this.options.defenseConfig.retreatHealth,
      eatBelowFood: this.defense.getConfig().eatBelowFood,
      useShield: this.options.shieldConfig.enabled,
      disengageDistance: this.options.defenseConfig.disengageDistance,
    });
  }

  /** Compatibility report for the current bot version. */
  public get compatibility() {
    return this.compat.report();
  }

  // ----------------------------------------------------------------- weapons

  changeWeaponState(weapon: string): Item | null {
    const hasWeapon = this.checkForWeapon(weapon);
    if (hasWeapon) {
      this.weaponOfChoice = weapon;
      return hasWeapon;
    }
    return null;
  }

  /**
   * Find a weapon in the inventory.
   *
   * Matching is category based (`sword` matches `diamond_sword`) but never substring based,
   * so `"_axe"` no longer matches `"wooden_pickaxe"`.
   */
  checkForWeapon(weapon?: string): Item | null {
    const wanted = weapon ?? this.weaponOfChoice;
    const wantedKind = getWeaponKind(wanted);
    const hand = this.inventory.getHandItem();
    if (hand && this.itemMatches(hand.name, wanted, wantedKind)) return hand as Item;
    const found = this.inventory.getAllItems().find((item) => this.itemMatches(item.name, wanted, wantedKind));
    return (found as Item) ?? null;
  }

  private itemMatches(name: string, wanted: string, wantedKind: ReturnType<typeof getWeaponKind>): boolean {
    if (name === wanted) return true;
    if (wantedKind === "other") return false;
    return getWeaponKind(name) === wantedKind;
  }

  async equipWeapon(weapon: Item): Promise<boolean> {
    const hand = this.inventory.getHandItem();
    if (hand?.name === weapon.name) return true;
    const equipped = await this.inventory.equip(weapon);
    if (equipped) this.ticksSinceLastSwitch = 0;
    return equipped;
  }

  entityWeapon(entity?: Entity): Item {
    return ((entity ?? this.bot.entity) as Entity & { heldItem?: Item })?.heldItem as Item;
  }

  /**
   * `true` when the entity is blocking with a shield.
   * Uses the version-correct metadata layout and falls back to the raw 1.9+ flags.
   */
  entityShieldStatus(entity?: Entity): boolean {
    const target = entity ?? this.bot.entity;
    if (!target) return false;
    if (!this.compat.supports("shields")) return false;
    if (this.compat.isBlockingWithShield(target as never)) return true;
    const layout = this.compat.handStateLayout;
    if (layout.kind === "unknown") {
      // Last resort for exotic versions: legacy index guess used by 1.x.
      const metadata = (target as unknown as { metadata?: number[] }).metadata;
      return !!metadata && metadata[8] === 3 && (target as Entity & { equipment?: Item[] }).equipment?.[1]?.name === "shield";
    }
    return false;
  }

  /** Ticks the bot still has to wait before its next full-damage hit. */
  getAttackCooldownTicks(): number {
    if (!this.compat.supports("attackCooldown")) return 1;
    return this.weapons.cooldownTicksFor(this.inventory.getHandItem());
  }

  /** Current charge of the attack cooldown in [0, 1]. */
  getAttackCharge(): number {
    if (!this.compat.supports("attackCooldown")) return 1;
    const speed = getWeaponStats(this.inventory.getHandItem()?.name).attackSpeed;
    return cooldownProgress(this.ticksSinceLastAttack, speed);
  }

  /** Damage multiplier the next hit would receive at full charge (1 = perfectly timed). */
  getAttackDamageMultiplier(): number {
    const speed = getWeaponStats(this.inventory.getHandItem()?.name).attackSpeed;
    return damageMultiplier(this.ticksSinceLastAttack, speed);
  }

  // ------------------------------------------------------------------- events

  checkForShield = async (): Promise<void> => {
    if (!this.target || this.busy || this.disposed) return;
    if (!this.options.shieldDisableConfig.enabled) return;
    if (!this.compat.supports("shields")) return;

    if (this.entityShieldStatus(this.target)) {
      if (!this.targetShielding) this.ticksSinceLastSwitch = 0;
      this.setTargetShielding(true);
      if (this.ticksSinceTargetAttack < 3 || this.ticksSinceLastSwitch < 3 || this.tickOverride) return;

      this.busy = true;
      try {
        const axe = this.weapons.getBestMelee({ targetBlocking: true });
        if (!axe || axe.stats.shieldDisableTicks === 0) return;
        const switched = await this.equipWeapon(axe.item as Item);
        if (!switched) return;
        this.weaponOfChoice = axe.stats.kind;
        this.tickOverride = true;
        const bot = this.bot as Bot & { waitForTicks?: (ticks: number) => Promise<void> };
        const wait = (ticks: number) =>
          typeof bot.waitForTicks === "function" ? bot.waitForTicks(ticks) : new Promise<void>((r) => setTimeout(r, ticks * 50));
        await wait(3);
        await this.attemptAttack("disableshield");
        if (this.options.shieldDisableConfig.mode === "double") {
          await wait(3);
          await this.attemptAttack("doubledisableshield");
        }
      } finally {
        this.tickOverride = false;
        this.busy = false;
      }
      return;
    }

    if (this.targetShielding) this.ticksSinceLastSwitch = 0;
    this.setTargetShielding(false);
    if (this.weaponOfChoice.includes("sword") || this.tickOverride) return;
    const sword = this.weapons.getBestMelee();
    if (!sword || this.busy) return;
    this.busy = true;
    try {
      const switched = await this.equipWeapon(sword.item as Item);
      if (switched) {
        this.weaponOfChoice = sword.stats.kind;
        // Swapping the main-hand item restarts the vanilla attack cooldown.
        this.ticksToNextAttack = Math.max(0, this.getAttackCooldownTicks() - 1);
        this.ticksSinceLastAttack = 0;
      }
    } finally {
      this.busy = false;
    }
  };

  swingUpdate = (entity: Entity): void => {
    if (this.target && entity === this.target) {
      this.ticksSinceTargetAttack = 0;
    }
  };

  removalUpdate = (entity: Entity): void => {
    this.velocityTracker.forget(entity.id);
    if (!this.target) return;
    if (entity.id === this.target.id) this.stop();
  };

  private clearShieldToggleListener(): void {
    if (!this.shieldToggleListener) return;
    this.off("attackedTarget", this.shieldToggleListener);
    this.shieldToggleListener = undefined;
  }

  private detachVelocityListener(): void {
    if (!this.pendingVelocityListener) return;
    try {
      this.bot._client.removeListener("entity_velocity", this.pendingVelocityListener as never);
    } catch {
      /* ignore */
    }
    this.pendingVelocityListener = null;
  }

  private onHealth = (): void => {
    const health = this.bot.health ?? 20;
    if (health < this.lastHealth) this.ticksSinceLastHurt = 0;
    this.lastHealth = health;
  };

  /**
   * Knockback reaction.
   *
   * The 1.x version registered a second `entity_velocity` listener and awaited it inside the
   * metadata handler (up to 500 ms per hit, with no guard against overlapping handlers).
   * Index 8 is also `living_entity_flags` on 1.20+, so the old shield/hurt checks were
   * reading the wrong field.
   */
  hurtUpdate = (entity: Entity): void => {
    if (!this.target) return;
    if (entity !== this.bot.entity) return;
    const health = this.bot.health ?? 20;
    if (health >= this.lastHealth) {
      this.lastHealth = health;
      return;
    }
    this.lastHealth = health;
    this.ticksSinceLastHurt = 0;
    if (this.ticksSinceTargetAttack < 6) this.ticksSinceLastTargetHit = 0;

    if (!this.options.onHitConfig.enabled) return;
    const kb = this.options.onHitConfig.kbCancel;
    if (!kb.enabled) return;
    if (!lookingAt(this.bot.entity, this.target, this.options.genericConfig.enemyReach)) return;

    switch (kb.mode) {
      case "velocity":
        this.captureKnockback((packet) => {
          const hit = this.bot.entities[packet.entityId];
          if (hit !== this.bot.entity) return false;
          if (kb.hRatio !== undefined) {
            this.bot.entity.velocity.x *= kb.hRatio;
            this.bot.entity.velocity.z *= kb.hRatio;
          }
          if (kb.yRatio !== undefined) this.bot.entity.velocity.y *= kb.yRatio;
          return true;
        });
        break;
      case "jump":
        this.jumpReset();
        break;
      case "jumpshift":
        this.jumpReset();
        this.bot.setControlState("sneak", true);
        this.kbShiftUntilTick = this.tick + (kb.delay ?? 5);
        break;
      case "shift":
        this.bot.setControlState("sneak", true);
        this.kbShiftUntilTick = this.tick + (kb.delay ?? 5);
        break;
    }

    if (this.options.swingConfig.mode === "fullswing") void this.reactionaryCrit();
  };

  /** Sprint-jump knockback reset (the 1.x "jump" kb-cancel mode). */
  private jumpReset(): void {
    this.bot.setControlState("right", false);
    this.bot.setControlState("left", false);
    this.bot.setControlState("back", false);
    this.bot.setControlState("sneak", false);
    this.bot.setControlState("forward", true);
    this.bot.setControlState("sprint", true);
    this.bot.setControlState("jump", true);
    this.bot.setControlState("jump", false);
  }

  /** One-shot listener for the next `entity_velocity` packet affecting the bot. */
  private captureKnockback(handler: (packet: { entityId: number }) => boolean): void {
    this.detachVelocityListener();
    const listener = (packet: { entityId: number }) => {
      if (!handler(packet)) return;
      this.detachVelocityListener();
    };
    this.pendingVelocityListener = listener;
    try {
      this.bot._client.on("entity_velocity", listener as never);
    } catch {
      this.pendingVelocityListener = null;
    }
  }

  // -------------------------------------------------------------- combat core

  async attack(target: Entity): Promise<void> {
    if (!target) return;
    if (this.target && target.id === this.target.id) return;
    this.stop();
    this.target = target;
    this.ticksToNextAttack = 0;
    this.wasInRange = false;
    this.wasVisible = false;
    this.willBeFirstHit = true;
    this.setTargetShielding(false);
    this.movementState = { ...INITIAL_MOVEMENT_STATE };
    this.lastPlan = undefined;

    const item: ItemLike | null = this.options.weaponConfig.autoSwitch
      ? await this.weapons.ensureWeapon({ targetBlocking: this.entityShieldStatus(target) }, true)
      : this.checkForWeapon();
    if (item && this.options.weaponConfig.autoSwitch) this.weaponOfChoice = getWeaponKind(item.name);

    this.tracker?.trackEntity?.(target);
    this.tracker?.trackEntity?.(this.bot.entity);
    this.velocityTracker.clear();
    this.velocityTracker.observe(target as never, this.tick);
    this.emit("startedAttacking", this.target);
  }

  stop(): void {
    if (!this.target) {
      resetControls(this.bot);
      return;
    }
    this.clearShieldToggleListener();
    this.detachVelocityListener();
    this.lastTarget = this.target;
    this.tracker?.stopTrackingEntity?.(this.target);
    this.target = undefined;
    this.targetGoal = undefined;
    this.setTargetShielding(false);
    this.velocityTracker.clear();
    this.movementState = { ...INITIAL_MOVEMENT_STATE };
    this.lastPlan = undefined;
    stopFollow(this.bot, this.options.followConfig.mode);
    resetControls(this.bot);
    this.emit("stoppedAttacking");
  }

  private get tracker(): TrackerLike | undefined {
    return (this.bot as BotWithPlugins).tracker;
  }

  private get util(): UtilLike | undefined {
    return (this.bot as BotWithPlugins).util;
  }

  // per tick.
  update = (): void => {
    if (this.disposed) return;
    this.tick++;
    if (this.kbShiftUntilTick && this.tick >= this.kbShiftUntilTick) {
      this.kbShiftUntilTick = 0;
      this.bot.setControlState("sneak", false);
    }
    if (!this.target) return;

    this.ensureAttackRate();
    this.ticksToNextAttack = Math.max(-1, this.ticksToNextAttack - 1);
    this.ticksSinceTargetAttack = Math.min(this.ticksSinceTargetAttack + 1, 1e6);
    this.ticksSinceLastHurt = Math.min(this.ticksSinceLastHurt + 1, 1e6);
    this.ticksSinceLastTargetHit = Math.min(this.ticksSinceLastTargetHit + 1, 1e6);
    this.ticksSinceLastSwitch = Math.min(this.ticksSinceLastSwitch + 1, 1e6);
    this.ticksSinceLastAttack = Math.min(this.ticksSinceLastAttack + 1, 1e6);

    this.velocityTracker.observe(this.target as never, this.tick);
    this.velocityTracker.prune(this.tick);
    this.weapons.noteTick(this.tick);

    this.checkRange();
    if (!this.target) return;

    const defenseAction = defend(
      {
        health: this.bot.health ?? 20,
        food: this.bot.food ?? 20,
        armor: this.defense.getArmorPoints(this.bot as never),
        targetDistance: this.botReach(),
        targetDps: this.weaponThreatOf(this.target),
        hasFood: this.defense.hasFood(this.bot as never),
        hasShield: this.shieldEquipped(),
        shieldRaised: this.compat.isOffHandActive(this.bot.entity as never),
        inDangerousTerrain: this.isInDangerousTerrain(),
        ticksSinceHurt: this.ticksSinceLastHurt,
      },
      this.defense.getConfig()
    );
    if (defenseAction === "retreat" || defenseAction === "disengage") {
      this.retreat(defenseAction === "disengage");
      return;
    }
    if (defenseAction === "eat") void this.tryEat();

    this.checkVisibility();
    this.rotate();
    this.updateWeapon();
    this.doMove();
    this.causeCritical();
    this.toggleShield();

    if (this.ticksToNextAttack <= -1 && !this.tickOverride && !this.busy) {
      if (this.options.critConfig.enabled && this.bot.entity.velocity.y <= -0.25 && this.compat.supports("attackCooldown")) {
        this.bot.setControlState("sprint", false);
      }
      if (this.bot.entity.onGround) void this.sprintTap();
      void this.attemptAttack("normal");
    }
  };

  /** Switch between the 1.8 (CPS) and 1.9+ (cooldown) attack rate when the version becomes known. */
  private ensureAttackRate(): void {
    const legacy = this.compat.supportFeature("doesntHaveOffHandSlot");
    if (legacy && !(this.meleeAttackRate instanceof OldPVPTicks)) {
      this.meleeAttackRate = new OldPVPTicks(this.bot, this.options.cps ?? 15);
    } else if (!legacy && !(this.meleeAttackRate instanceof NewPVPTicks)) {
      this.meleeAttackRate = new NewPVPTicks(this.bot);
    }
  }

  private weaponThreatOf(entity: Entity | undefined): number {
    const held = entity ? (entity as Entity & { heldItem?: Item }).heldItem : undefined;
    if (!held) return 1;
    const stats = getWeaponStats(held.name);
    return stats.damage * stats.attackSpeed;
  }

  private retreat(disengage: boolean): void {
    const target = this.target;
    resetControls(this.bot);
    this.lastPlan = undefined;
    if (disengage && target) {
      const away = this.bot.entity.position.minus(target.position).normalize();
      const destination = this.bot.entity.position.plus(away.scaled(8));
      this.bot.lookAt(destination, true).catch(() => undefined);
    }
    this.bot.setControlState("back", true);
    if (this.bot.entity.onGround) this.bot.setControlState("sprint", true);
    this.wasInRange = false;
  }

  private isInDangerousTerrain(): boolean {
    const block = this.bot.blockAt(this.bot.entity.position.offset(0, 0.1, 0));
    if (!block) return false;
    if (block.name === "lava" || block.name === "fire" || block.name === "soul_fire") return true;
    if (this.bot.entity.position.y < -60) return true;
    return false;
  }

  private updateWeapon(): void {
    if (!this.options.weaponConfig.autoSwitch) return;
    if (this.tick - this.lastWeaponEvalTick < Math.max(1, this.options.perfConfig.weaponEvaluationsInterval)) return;
    this.lastWeaponEvalTick = this.tick;
    if (this.busy || !this.target) return;
    const blocking = this.entityShieldStatus(this.target);
    const wanted = this.weapons.getBestMelee({
      targetBlocking: blocking,
      falling: !this.bot.entity.onGround && this.bot.entity.velocity.y < -0.1,
      targetCategory: classifyTarget(this.target.name ?? this.target.username),
    });
    if (!wanted) return;
    const current = this.inventory.getHandItem();
    if (current?.name === wanted.item.name) return;
    if (blocking && getWeaponStats(current?.name).shieldDisableTicks > 0) return;
    this.busy = true;
    void this.equipWeapon(wanted.item as Item)
      .then((equipped) => {
        if (equipped) this.weaponOfChoice = getWeaponKind(wanted.item.name);
      })
      .finally(() => {
        this.busy = false;
      });
  }

  private getEntityEyeHeight(entity: Entity): number {
    // Vanilla interaction reach is measured from the eye position.
    const eyeHeight = (entity as Entity & { eyeHeight?: number }).eyeHeight;
    if (typeof eyeHeight === "number" && Number.isFinite(eyeHeight)) return eyeHeight;
    return entity.height * 0.9;
  }

  private getEntityEyePosition(entity: Entity): Vec3 {
    return entity.position.offset(0, this.getEntityEyeHeight(entity), 0);
  }

  botReach(): number {
    if (!this.target) return 10000;
    return getEntityAABB(this.target).distanceToVec(this.getEntityEyePosition(this.bot.entity));
  }

  targetReach(): number {
    if (!this.target) return 10000;
    return getEntityAABB(this.bot.entity).distanceToVec(this.getEntityEyePosition(this.target));
  }

  checkRange(): void {
    if (!this.target) return;
    // Entities can leave the world without an `entityGone` event (dimension change, a
    // rebuilt entity table). Treat that as the end of the fight instead of swinging at a ghost.
    const entities = (this.bot as Bot & { entities?: Record<string, Entity> }).entities;
    if (entities && !entities[this.target.id]) {
      this.stop();
      return;
    }
    const dist = this.target.position.distanceTo(this.bot.entity.position);
    if (dist > this.options.genericConfig.viewDistance) {
      this.stop();
      return;
    }
    const inRange = this.botReach() <= this.options.genericConfig.attackRange;
    if (!this.wasInRange && inRange && this.options.swingConfig.mode === "killaura") this.ticksToNextAttack = -1;
    this.wasInRange = inRange;
  }

  /** Line of sight, throttled to `perfConfig.lineOfSightInterval` ticks. */
  checkVisibility(force = false): boolean {
    if (!this.target) return false;
    const interval = Math.max(1, this.options.perfConfig.lineOfSightInterval);
    if (!force && this.tick - this.lastLosTick < interval) return this.wasVisible;
    this.lastLosTick = this.tick;

    const target = this.target;
    const bb0 = getEntityAABB(this.bot.entity);
    const bb1 = getEntityAABB(target);
    if (bb0.intersects(bb1)) {
      this.wasVisible = true;
      this.velocityTracker.setVisible(target.id, true, this.tick);
      return true;
    }

    const eyePos = this.getEntityEyePosition(this.bot.entity);
    const reach = Math.max(this.options.genericConfig.attackRange, this.botReach());
    const raytrace = this.util?.raytrace?.entityRaytrace;
    if (raytrace) {
      const hit = raytrace(eyePos, this.getViewDir(), reach, (e) => e.id === target.id);
      this.wasVisible = hit === target || hit?.id === target.id;
    } else {
      // Fallback without the util plugin: distance + facing check.
      const toTarget = target.position.offset(0, target.height / 2, 0).minus(eyePos).normalize();
      this.wasVisible = toTarget.dot(this.getViewDir()) > 0.5 && this.botReach() <= reach;
    }
    this.velocityTracker.setVisible(target.id, this.wasVisible, this.tick);
    return this.wasVisible;
  }

  private getViewDir(): Vec3 {
    const viaUtil = this.util?.getViewDir?.();
    if (viaUtil) return viaUtil;
    const { yaw, pitch } = this.bot.entity;
    return new Vec3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
  }

  async causeCritical(): Promise<boolean> {
    if (!this.options.critConfig.enabled || !this.target) return false;
    if (!this.compat.supports("attackCooldown")) return false;
    const entity = this.bot.entity as Entity & { isInWater?: boolean; isInLava?: boolean };
    if (entity.isInWater || entity.isInLava) return false;
    if (this.ticksToNextAttack > -1) return false;

    switch (this.options.critConfig.mode) {
      case "packet": {
        if (!this.wasInRange || !this.wasVisible || !this.bot.entity.onGround) return false;
        if (!this.options.critConfig.bypass) {
          this.sendPositionOffsets([0.1625, 4.0e-6, 1.1e-6, 0]);
        } else {
          this.bot.setControlState("sprint", false);
          this.sendPositionOffsets([0.11, 0.1100013579, 0.0000013579]);
        }
        return true;
      }
      case "shorthop": {
        if (!this.bot.entity.onGround) return false;
        if (this.botReach() <= (this.options.critConfig.attemptRange || this.options.genericConfig.attackRange)) return false;
        this.bot.setControlState("jump", true);
        this.bot.setControlState("jump", false);
        return true;
      }
      case "hop": {
        if (this.botReach() > (this.options.critConfig.attemptRange || this.options.genericConfig.attackRange)) return false;
        if (!this.bot.entity.onGround) return false;
        if (!this.hasHeadroom()) return false;
        this.bot.setControlState("jump", true);
        this.bot.setControlState("jump", false);
        return true;
      }
      default:
        return false;
    }
  }

  /**
   * Send fake position packets to trigger a server-side crit.
   * Field names differ per version (`onGround` before 1.21.3, `flags` after), so both are
   * written; protodef only serialises the fields the version declares.
   */
  private sendPositionOffsets(offsets: number[]): void {
    for (const offset of offsets) {
      const pos = this.bot.entity.position.offset(0, offset, 0);
      try {
        this.bot._client.write("position", {
          x: pos.x,
          y: pos.y,
          z: pos.z,
          onGround: false,
          flags: { onGround: false, hasHorizontalCollision: undefined },
        } as never);
      } catch {
        /* unsupported packet shape for this version */
      }
    }
  }

  private hasHeadroom(): boolean {
    const pos = this.bot.entity.position;
    const above1 = this.bot.blockAt(pos.offset(0, 1.2, 0));
    const above2 = this.bot.blockAt(pos.offset(0, 2.2, 0));
    if (!above1 || !above2) return false;
    return above1.boundingBox === "empty" && above2.boundingBox === "empty";
  }

  private safeToAdvance(targetPosition: Vec3): boolean {
    const pos = this.bot.entity.position;
    const delta = targetPosition.minus(pos);
    const length = Math.sqrt(delta.x * delta.x + delta.z * delta.z);
    if (length < 1e-3) return true;
    const ahead = pos.offset((delta.x / length) * 0.8, 0, (delta.z / length) * 0.8);
    const below = this.bot.blockAt(new Vec3(ahead.x, Math.floor(ahead.y) - 1, ahead.z));
    if (!below) return true; // unloaded chunk: assume it is walkable
    if (below.boundingBox !== "empty") return true;
    const deeper = this.bot.blockAt(new Vec3(ahead.x, Math.floor(ahead.y) - 3, ahead.z));
    return !!deeper && deeper.boundingBox !== "empty";
  }

  /**
   * Plan and apply this tick's movement.
   * `doMove`/`doStrafe` remain public for backwards compatibility and both delegate here.
   */
  private planAndApplyMovement(): MovementPlan | undefined {
    if (!this.target) {
      resetControls(this.bot);
      this.lastPlan = undefined;
      return undefined;
    }
    const reach = this.botReach();
    const wantJump =
      this.options.critConfig.enabled &&
      this.compat.supports("attackCooldown") &&
      this.ticksToNextAttack <= 0 &&
      this.options.critConfig.mode !== "packet";

    // Far away: prefer pathfinder (or the built-in direct approach without it).
    if (reach > this.options.genericConfig.attackRange + 1.5) {
      const goal = generateGoal(this.bot, this.target, this.options);
      const canRepath = this.tick - this.lastPathfinderTick >= Math.max(1, this.options.perfConfig.pathfinderIntervalTicks);
      if (!this.targetGoal || (!goalEquals(this.bot, this.targetGoal, goal, this.options) && canRepath)) {
        const sent = goal ? followEntity(this.bot, goal, this.options) : false;
        this.lastPathfinderTick = this.tick;
        this.targetGoal = sent === false ? "direct" : sent;
        if (sent === false) walkTowards(this.bot, this.target.position);
      } else if (this.targetGoal === "direct" || !hasPathfinder(this.bot)) {
        walkTowards(this.bot, this.target.position);
      }
      if (this.targetGoal !== "direct" && hasPathfinder(this.bot)) {
        // Pathfinder owns movement; only handle jumping/attacking.
        return undefined;
      }
    } else if (this.targetGoal) {
      stopFollow(this.bot, this.options.followConfig.mode);
      this.targetGoal = undefined;
    }

    const { plan, state } = planMovement(
      {
        botPosition: this.bot.entity.position,
        botYaw: this.bot.entity.yaw,
        onGround: this.bot.entity.onGround,
        reach,
        attackRange: this.options.genericConfig.attackRange,
        tooCloseRange: this.options.genericConfig.tooCloseRange,
        target: {
          position: this.target.position,
          velocity: this.velocityTracker.getVelocity(this.target.id),
          yaw: this.target.yaw,
          blocking: this.targetShielding,
        },
        adaptive: this.options.strafeConfig.mode.mode !== "random",
        strafeEnabled: this.options.strafeConfig.enabled && this.strafeAngleOk(),
        aggression: this.options.aggression,
        hasHeadroom: this.hasHeadroom(),
        safeToAdvance: this.safeToAdvance(this.target.position),
        critWindowReady: wantJump,
        tick: this.tick,
      },
      this.movementState
    );
    this.movementState = state;
    if (this.options.critConfig.mode === "packet") plan.jump = false;
    applyPlan(this.bot, plan, this.lastPlan);
    this.lastPlan = plan;
    return plan;
  }

  /** Legacy strafe gate: only strafe when the opponent is looking roughly at the bot. */
  private strafeAngleOk(): boolean {
    if (!this.target) return false;
    const diff = getTargetYaw(this.target.position, this.bot.entity.position) - this.target.yaw;
    const maxOffset = this.options.strafeConfig.mode.maxOffset ?? PIOver3;
    return Math.abs(diff) < maxOffset || this.options.strafeConfig.mode.mode === "intelligent";
  }

  async doMove(): Promise<void> {
    this.planAndApplyMovement();
  }

  async doStrafe(): Promise<void> {
    this.planAndApplyMovement();
  }

  /**
   * Sprint reset (w-tap / s-tap) so the next hit is a sprint-knockback hit or a critical.
   * Bounded to a couple of ticks instead of the previous unbounded `do...while` loop.
   */
  async sprintTap(): Promise<boolean> {
    if (!this.target) return false;
    if (!this.bot.entity.onGround) return false;
    if (!this.wasInRange || !this.wasVisible) return false;
    if (!this.options.tapConfig.enabled) return false;

    switch (this.options.tapConfig.mode) {
      case "wtap":
        this.bot.setControlState("forward", false);
        this.bot.setControlState("sprint", false);
        this.bot.setControlState("forward", true);
        this.bot.setControlState("sprint", true);
        return true;
      case "stap": {
        if (!this.options.strafeConfig.enabled) return false;
        this.bot.setControlState("forward", false);
        this.bot.setControlState("sprint", false);
        this.bot.setControlState("back", true);
        const bot = this.bot as Bot & { waitForTicks?: (ticks: number) => Promise<void> };
        const wait = (ticks: number) =>
          typeof bot.waitForTicks === "function" ? bot.waitForTicks(ticks) : new Promise<void>((r) => setTimeout(r, ticks * 50));
        await wait(1);
        this.bot.setControlState("back", false);
        this.bot.setControlState("forward", true);
        this.bot.setControlState("sprint", true);
        return true;
      }
      default:
        return false;
    }
  }

  async toggleShield(): Promise<boolean> {
    if (!this.options.shieldConfig.enabled) return false;
    if (!this.compat.supports("shields")) return false;
    if (this.ticksToNextAttack !== -1 || !this.target || !this.wasInRange || !this.wasVisible) return false;
    const shield = this.shieldEquipped();
    if (!shield) return false;
    const wasShieldActive = this.compat.isOffHandActive(this.bot.entity as never);
    this.clearShieldToggleListener();

    if (wasShieldActive && this.options.shieldConfig.mode === "legit") {
      try {
        this.bot.deactivateItem();
      } catch {
        /* ignore */
      }
    }

    this.shieldToggleListener = () => {
      this.clearShieldToggleListener();
      const delay = 3;
      const bot = this.bot as Bot & { waitForTicks?: (ticks: number) => Promise<void> };
      const resume = () => {
        try {
          if (!this.shieldEquipped() || !this.options.shieldConfig.enabled) return;
          if (this.options.shieldConfig.mode !== "legit" && this.compat.isOffHandActive(this.bot.entity as never)) return;
          this.bot.activateItem(true);
        } catch {
          /* ignore */
        }
      };
      if (typeof bot.waitForTicks === "function") void bot.waitForTicks(delay).then(resume);
      else setTimeout(resume, delay * 50);
    };
    this.on("attackedTarget", this.shieldToggleListener);
    return true;
  }

  rotate(): void {
    if (!this.options.rotateConfig.enabled || !this.target) return;
    if (!this.options.rotateConfig.lookAtHidden && !this.wasVisible) return;
    const pos = this.target.position.offset(0, this.target.height * 0.85, 0);

    if (this.options.rotateConfig.mode === "constant") {
      this.lookAt(pos);
      return;
    }
    // Only re-aim when the swing is due, which is when the rotation actually matters.
    if (this.ticksToNextAttack > -1) return;
    switch (this.options.rotateConfig.mode) {
      case "legit":
      case "instant":
        this.lookAt(pos);
        break;
      case "silent":
        try {
          this.util?.move?.forceLookAt?.(pos);
        } catch {
          /* ignore */
        }
        break;
      case "ignore":
        break;
      default:
        break;
    }
  }

  private lookAt(pos: Vec3): void {
    const smooth = this.options.rotateConfig.smooth;
    const smoothLook = (this.bot as BotWithPlugins).smoothLook;
    if (smooth && smoothLook?.lookAt) {
      void Promise.resolve(smoothLook.lookAt(pos)).catch(() => undefined);
      return;
    }
    void this.bot.lookAt(pos, true).catch(() => undefined);
  }

  async reactionaryCrit(noTickLimit = false): Promise<void> {
    const reaction = this.options.critConfig.reaction;
    if (!this.options.critConfig.enabled || !reaction || !reaction.enabled) return;
    if (!this.target || this.tickOverride || this.busy) return;
    this.tickOverride = true;
    try {
      for (let i = 0; i < 12; i++) {
        await this.waitTicks(1);
        if (this.disposed || !this.target) return;
        if (this.bot.entity.onGround) return;
        const maxWaitDistance = reaction.maxWaitDistance;
        if (maxWaitDistance && this.botReach() >= maxWaitDistance) return;
        if (this.bot.entity.velocity.y <= -0.25 && this.ticksToNextAttack <= -1 + (reaction.maxPreemptiveTicks ?? 0)) break;
        if (!noTickLimit && reaction.maxWaitTicks) {
          if (this.ticksToNextAttack <= -1 - reaction.maxWaitTicks) break;
        }
      }
      this.bot.setControlState("sprint", false);
      await this.attemptAttack("reaction");
    } finally {
      this.tickOverride = false;
    }
  }

  private waitTicks(ticks: number): Promise<void> {
    const bot = this.bot as Bot & { waitForTicks?: (ticks: number) => Promise<void> };
    if (typeof bot.waitForTicks === "function") return bot.waitForTicks(ticks);
    return new Promise((resolve) => setTimeout(resolve, ticks * 50));
  }

  async attemptAttack(reason: string): Promise<void> {
    if (!this.target) return;
    if (!this.wasInRange) {
      this.willBeFirstHit = true;
      return;
    }
    if (!this.options.genericConfig.hitThroughWalls && !this.wasVisible) return;
    // A "miss" costs one tick rather than recursing (which could stack without bound).
    if (Math.random() < this.options.genericConfig.missChancePerTick) return;

    const held = this.inventory.getHandItem();
    // The first hit of an engagement should be a sprint hit (extra knockback) unless the
    // config deliberately wants a critical instead.
    if (this.willBeFirstHit && this.compat.supports("attackCooldown")) this.bot.setControlState("sprint", this.bot.entity.onGround);
    attack(this.bot, this.target);
    this.willBeFirstHit = false;

    this.emit("attackedTarget", this.target, reason, this.ticksToNextAttack);
    this.ticksSinceLastAttack = 0;
    const cooldown = this.meleeAttackRate.getTicks((held ?? { name: "other" }) as Item);
    // `update` decrements and fires on <= -1, so store cooldown - 1 to hit the exact window.
    this.ticksToNextAttack = Math.max(0, cooldown - 1);
  }

  /** Eat when out of combat pressure (async, guarded so it never stacks). */
  private async tryEat(): Promise<void> {
    if (this.busy || this.tick - this.lastEatTick < 100) return;
    const food = this.defense.findFood(this.bot as never);
    if (!food) return;
    this.busy = true;
    this.lastEatTick = this.tick;
    try {
      const equipped = await this.inventory.equip(food);
      if (!equipped) return;
      const bot = this.bot as Bot & { consume?: () => Promise<void> };
      if (typeof bot.consume === "function") await bot.consume();
    } catch {
      /* interrupted (damage/knockback) - try again later */
    } finally {
      this.busy = false;
    }
  }

  /** Track the opponent's shield state and notify listeners on changes. */
  private setTargetShielding(blocking: boolean): void {
    if (this.targetShielding === blocking) return;
    this.targetShielding = blocking;
    if (this.target) this.emit("targetBlockingUpdate", this.target, blocking);
  }

  shieldEquipped(): boolean {
    if (!this.compat.supports("shields")) return false;
    return this.inventory.getOffHandItem()?.name === "shield";
  }
}

import { Bot } from "mineflayer";
import { Entity } from "prismarine-entity";
import { Item } from "prismarine-item";
import { Vec3 } from "vec3";
import { CheckedShot, ShotPlanner, ShotPlannerOptions } from "./shotPlanner";
import { CombatInventory, createInventory } from "../combat/inventory";
import { getWeaponKind } from "../combat/weaponStats";
import { hasProjectilePhysics } from "../combat/projectile";

/** Ticks a bow needs to reach full draw (vanilla: 1 second). */
export const BOW_FULL_DRAW_TICKS = 20;
/** Ticks a crossbow needs to load with no Quick Charge. */
export const CROSSBOW_LOAD_TICKS = 25;

export interface BowPvpOptions {
  /** Ammo item names accepted for bows/crossbows. */
  arrowNames: string[];
  /** Ticks between aim recalculations. */
  planningInterval: number;
  /** Ticks between physics ticks at which the charge state machine runs (1 = every tick). */
  chargeInterval: number;
}

export const DEFAULT_BOW_PVP_OPTIONS: BowPvpOptions = Object.freeze({
  arrowNames: ["arrow", "spectral_arrow", "tipped_arrow"],
  planningInterval: 2,
  chargeInterval: 1,
});

interface ChargeState {
  phase: "idle" | "loading" | "loaded" | "drawing";
  startTick: number;
}

/**
 * Ranged combat controller (bows, crossbows, tridents and throwables).
 *
 * Changes from the previous implementation:
 *  - charge timing is driven by physics ticks instead of `performance.now()` polling, so it
 *    matches server-side charge rules and does not drift,
 *  - listeners are attached exactly once and removed by {@link stop}/{@link dispose}
 *    (repeat `attack()` calls used to stack duplicate `physicsTick` handlers forever),
 *  - `activateItem` is no longer called on every tick while charging,
 *  - aiming is throttled and cached by the {@link ShotPlanner}.
 */
export class BowPVP {
  public enabled: boolean = false;
  public weapon: string = "bow";
  public useOffhand: boolean = false;
  public target: Entity | null = null;
  public shotInfo: CheckedShot | null = null;
  public options: BowPvpOptions;

  private planner: ShotPlanner;
  private inventory: CombatInventory;
  private tick = 0;
  private lastPlanTick = -Infinity;
  private charge: ChargeState = { phase: "idle", startTick: 0 };
  private attached = false;
  private disposed = false;

  constructor(private bot: Bot, options: Partial<BowPvpOptions> = {}, plannerOptions: Partial<ShotPlannerOptions> = {}) {
    this.options = { ...DEFAULT_BOW_PVP_OPTIONS, ...options };
    this.planner = new ShotPlanner(bot, plannerOptions);
    this.inventory = createInventory(bot as never);
  }

  // ---------------------------------------------------------------- plumbing

  private attach(): void {
    if (this.attached || this.disposed) return;
    this.attached = true;
    this.bot.on("physicsTick", this.onTick);
    this.bot.on("entityGone", this.onEntityGone);
    this.bot.on("entityDead", this.onEntityGone);
  }

  private detach(): void {
    if (!this.attached) return;
    this.attached = false;
    this.bot.removeListener("physicsTick", this.onTick);
    this.bot.removeListener("entityGone", this.onEntityGone);
    this.bot.removeListener("entityDead", this.onEntityGone);
  }

  private onEntityGone = (entity: Entity): void => {
    if (this.target && entity.id === this.target.id) this.stop();
  };

  /** Release every listener and item state; safe to call more than once. */
  public dispose(): void {
    this.stop();
    this.detachedDispose();
  }

  private detachedDispose(): void {
    this.disposed = true;
    this.detach();
  }

  // ------------------------------------------------------------------- state

  /** Ticks required to charge the current weapon. */
  public chargeTicks(weapon: string = this.weapon): number {
    switch (getWeaponKind(weapon)) {
      case "crossbow": {
        const item = this.inventory.getHandItem() as (Item & { enchants?: Array<{ name: string; lvl: number }> }) | null;
        const quickCharge = item?.enchants?.find((enchant) => enchant.name === "quick_charge")?.lvl ?? 0;
        return Math.max(5, CROSSBOW_LOAD_TICKS - 5 * quickCharge);
      }
      case "bow":
        return BOW_FULL_DRAW_TICKS;
      case "trident":
        return 10;
      default:
        return 0;
    }
  }

  private waitTicks(ticks: number): Promise<void> {
    const bot = this.bot as Bot & { waitForTicks?: (ticks: number) => Promise<void> };
    if (typeof bot.waitForTicks === "function") return bot.waitForTicks(Math.max(0, ticks));
    return new Promise((resolve) => setTimeout(resolve, Math.max(0, ticks) * 50));
  }

  // ------------------------------------------------------------------ weapons

  public hasWeapon(weapon?: string): boolean {
    const wanted = weapon ?? this.weapon;
    return this.inventory.getAllItems().some((item) => this.matchesWeapon(item.name, wanted));
  }

  /** Exact-category matching: `bow` never matches `crossbow`. */
  private matchesWeapon(itemName: string, wanted: string): boolean {
    if (wanted === "crossbow_firework") return itemName === "crossbow";
    if (wanted === "bow") return itemName === "bow";
    if (wanted === "crossbow") return itemName === "crossbow";
    return itemName === wanted || getWeaponKind(itemName) === getWeaponKind(wanted) && getWeaponKind(wanted) !== "other";
  }

  public hasAmmo(weapon?: string): boolean {
    const wanted = weapon ?? this.weapon;
    if (wanted === "crossbow_firework") {
      return this.inventory.getAllItems().some((item) => item.name.includes("firework_rocket"));
    }
    if (wanted === "bow" || wanted === "crossbow") {
      return this.inventory.getAllItems().some((item) => this.options.arrowNames.includes(item.name));
    }
    if (wanted === "trident") return true;
    return this.hasWeapon(wanted);
  }

  /** Equip the desired weapon (and, for fireworks, the rocket in the other hand). */
  public async checkForWeapon(weapon?: string): Promise<boolean> {
    const wanted = weapon ?? this.weapon;
    const current = this.inventory.getHandItem();
    if (current && this.matchesWeapon(current.name, wanted)) return true;
    const found = this.inventory.getAllItems().find((item) => this.matchesWeapon(item.name, wanted));
    if (!found) return false;
    const equipped = await this.inventory.equip(found);
    if (equipped) this.planner.invalidate();
    return equipped;
  }

  public async fireworkSetup(): Promise<boolean> {
    const crossbow = this.inventory.getAllItems().find((item) => item.name === "crossbow");
    const rocket = this.inventory.getAllItems().find((item) => item.name.includes("firework_rocket"));
    if (!crossbow || !rocket) return false;
    this.useOffhand = false;
    const bot = this.bot as Bot & {
      util?: { inv?: { customEquip?: (item: unknown, destination: string) => Promise<boolean>; getHand?: (offhand: boolean) => string } };
    };
    const customEquip = bot.util?.inv?.customEquip;
    if (!customEquip) return false;
    await customEquip(rocket, bot.util?.inv?.getHand?.(true) ?? "off-hand");
    await customEquip(crossbow, bot.util?.inv?.getHand?.(false) ?? "hand");
    this.planner.invalidate();
    return true;
  }

  // ------------------------------------------------------------------ control

  /**
   * Attempt to shoot `entity` with `weapon`.
   * Returns `false` (without touching listeners) when the weapon or ammo is missing.
   */
  public async attack(target: Entity, weapon?: string): Promise<void> {
    if (!target) return;
    if (this.target === target && this.enabled) return;

    if (this.target && this.target.id !== target.id) this.releaseCharge();

    if (weapon === "crossbow_firework") {
      const isSetup = await this.fireworkSetup();
      if (!isSetup) {
        this.stop();
        throw new Error("Cannot fire a firework crossbow: missing crossbow or firework rocket.");
      }
    } else {
      const hasIt = await this.checkForWeapon(weapon);
      if (!hasIt) {
        this.stop();
        throw new Error(`Cannot attack with "${weapon ?? this.weapon}": item not found in inventory.`);
      }
    }

    if (weapon) this.weapon = weapon;
    this.planner.weapon = this.weapon;
    this.planner.invalidate();
    this.target = target;
    this.enabled = true;
    this.charge = { phase: "idle", startTick: this.tick };
    this.attach();
    this.bot.tracker?.trackEntity?.(target);
  }

  /** Aim and fire one shot at explicit angles (awaits the full charge). */
  public async shootAt(yaw?: number, grade?: number, weapon?: string): Promise<void> {
    const equipped = await this.checkForWeapon(weapon);
    if (!equipped) {
      this.stop();
      return;
    }
    if (weapon) this.weapon = weapon;
    const lookYaw = yaw ?? this.bot.entity.yaw;
    const lookPitch = grade ?? this.bot.entity.pitch;
    await this.bot.look(lookYaw, lookPitch, true);
    const ticks = this.chargeTicks(this.weapon);
    this.bot.activateItem(this.useOffhand);
    await this.waitTicks(ticks);
    this.bot.deactivateItem();
  }

  /** Stop ranged combat and release all resources. */
  public stop(): void {
    if (this.target) this.bot.tracker?.stopTrackingEntity?.(this.target);
    this.releaseCharge();
    this.target = null;
    this.shotInfo = null;
    this.enabled = false;
    this.detach();
  }

  private releaseCharge(): void {
    if (this.charge.phase !== "idle") {
      try {
        this.bot.deactivateItem();
      } catch {
        /* disconnected */
      }
    }
    this.charge = { phase: "idle", startTick: this.tick };
  }

  // -------------------------------------------------------------------- ticks

  private onTick = (): void => {
    this.tick++;
    if (!this.enabled || !this.target) return;

    const wantsCharge = this.options.chargeInterval <= 1 || this.tick % this.options.chargeInterval === 0;
    if (!wantsCharge) return;

    if (this.tick % this.options.chargeInterval === 0 || this.lastPlanTick === -Infinity) {
      this.updateAim();
    } else if (this.shotInfo) {
      this.bot.look(this.shotInfo.yaw, this.shotInfo.pitch, true);
    }
    this.runChargeStateMachine();
  };

  private updateAim(): void {
    if (!this.target) return;
    if (this.tick - this.lastPlanTick < this.options.planningInterval) return;
    const speed = this.bot.tracker?.getEntitySpeed?.(this.target) ?? new Vec3(0, 0, 0);
    this.planner.noteTick(this.tick);
    this.shotInfo = this.planner.shotToEntity(this.target, speed);
    this.lastPlanTick = this.tick;
    if (this.shotInfo?.hit) this.bot.look(this.shotInfo.yaw, this.shotInfo.pitch, true);
  }

  private runChargeStateMachine(): void {
    const kind = getWeaponKind(this.weapon);
    if (!hasProjectilePhysics(this.weapon) && kind !== "bow" && kind !== "crossbow") return;
    if (!this.shotInfo?.hit) {
      // No valid aim: keep the bow drawn (cheap) but never release a wasted shot.
      if (this.charge.phase === "idle" && kind === "bow") {
        this.bot.activateItem(this.useOffhand);
        this.charge = { phase: "drawing", startTick: this.tick };
      }
      return;
    }

    const required = Math.max(1, this.chargeTicks(this.weapon));
    switch (kind) {
      case "bow":
      case "trident": {
        if (this.charge.phase === "idle") {
          this.bot.activateItem(this.useOffhand);
          this.charge = { phase: "drawing", startTick: this.tick };
          return;
        }
        if (this.charge.phase === "drawing" && this.tick - this.charge.startTick >= required) {
          this.bot.deactivateItem();
          this.charge = { phase: "idle", startTick: this.tick };
          this.lastPlanTick = this.tick;
        }
        return;
      }
      case "crossbow": {
        if (this.charge.phase === "idle") {
          this.bot.activateItem(this.useOffhand);
          this.charge = { phase: "loading", startTick: this.tick };
          return;
        }
        if (this.charge.phase === "loading" && this.tick - this.charge.startTick >= required) {
          this.bot.deactivateItem();
          this.charge = { phase: "loaded", startTick: this.tick };
          return;
        }
        if (this.charge.phase === "loaded") {
          this.bot.activateItem(this.useOffhand);
          this.bot.deactivateItem();
          this.charge = { phase: "idle", startTick: this.tick };
        }
        return;
      }
      default: {
        // Snowballs, eggs, ender pearls, splash potions: throw instantly when ready.
        this.bot.activateItem(this.useOffhand);
        this.bot.deactivateItem();
        this.charge = { phase: "idle", startTick: this.tick };
      }
    }
  }
}

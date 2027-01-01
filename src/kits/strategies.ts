import { getProjectilePhysics, solveIntercept } from '../combat/projectile';
import { mulberry32 } from '../combat/movement';
import { Capability, Vec3Like } from '../training/types';
import { KitDefinition, StrategyId } from './types';

/**
 * Kit-aware bot strategies.
 *
 * A strategy is a *decision layer*: the generic opponent brain already handles spacing, strafing,
 * shield timing and attack cadence, and this layer adds the part that needs actual knowledge of the
 * kit — when to drop a mace, how to place a crystal, when to spend a potion.
 *
 * Every action is something a normal client can do: select a hotbar slot, right-click, left-click,
 * jump. Nothing here reads game state the bot could not see, and nothing here deals damage directly.
 * When the kit's items are missing or the environment cannot do the thing (no block placement, no
 * elytra physics), the strategy returns an action with `unavailable` set and the caller logs a skip
 * instead of pretending the move happened.
 */

export interface KitHotbarEntry {
  slot: number;
  id: string;
  /** Potion variant for potion items, so splash healing can be told apart from splash poison. */
  potion?: string;
  count: number;
}

export interface KitContext {
  kitId: string;
  kit: KitDefinition;
  tick: number;
  self: {
    position: Vec3Like;
    velocity: Vec3Like;
    onGround: boolean;
    health: number;
    /** Blocks fallen since leaving the ground; 0 while grounded. */
    fallDistance: number;
    blocking: boolean;
  };
  target: {
    position: Vec3Like;
    velocity: Vec3Like;
    health: number;
    blocking: boolean;
  };
  distance: number;
  inReach: boolean;
  attackReady: boolean;
  /** Items currently in the hotbar, in slot order. */
  hotbar: Array<KitHotbarEntry | null>;
  /** Every item the bot knows it has. */
  available: string[];
  offhand: string | null;
  /** Item in the main hand as far as the bot knows (null = unknown). */
  held: string | null;
  capabilities: Partial<Record<Capability, boolean>>;
}

export interface KitAction {
  /** Swing at the current target. */
  attack?: boolean;
  /** Swing at an entity at this position (a placed crystal or charged anchor). */
  attackAt?: Vec3Like;
  jump?: boolean;
  /** Select this hotbar slot before acting. */
  useSlot?: number;
  /** Right-click the held item (throw a potion, place a block, draw a bow, boost a firework). */
  useItem?: boolean;
  /** Release a drawn bow / crossbow. */
  releaseItem?: boolean;
  /** Place `item` at `position` (must be a legal support surface). */
  placeBlock?: { position: Vec3Like; item: string };
  /** Aim override in radians. */
  yaw?: number;
  pitch?: number;
  /** Why the strategy did this — surfaced in the dashboard. */
  reason: string;
  /** Set when the strategy wanted to act but the kit or environment forbids it. */
  unavailable?: string;
}

export interface KitStrategy {
  readonly id: StrategyId;
  readonly name: string;
  /** One decision per tick; `null` means "the generic brain handles it". */
  plan(ctx: KitContext): KitAction | null;
  reset(): void;
}

export function findSlot(ctx: KitContext, id: string, potion?: string): number {
  const entry = ctx.hotbar.find(
    (slot) => !!slot && slot.id === id && (potion === undefined || slot.potion === potion)
  );
  return entry ? entry.slot : -1;
}

export function has(ctx: KitContext, id: string, potion?: string): boolean {
  return ctx.available.includes(id) && (potion === undefined || ctx.hotbar.some((slot) => slot?.potion === potion));
}

function can(ctx: KitContext, capability: Capability): boolean {
  return ctx.capabilities[capability] !== false;
}

/** Falls back to a plain "no extra behaviour" strategy. */
class PassiveStrategy implements KitStrategy {
  constructor(
    readonly id: StrategyId,
    readonly name: string
  ) {}

  plan(): KitAction | null {
    return null;
  }

  reset(): void {}
}

/** Sword: crit timing on the way down, sprint resets and hit-and-run spacing. */
class SwordStrategy implements KitStrategy {
  readonly id: StrategyId = 'sword';
  readonly name = 'Sword footwork';
  private lastHitTick = -100;

  reset(): void {
    this.lastHitTick = -100;
  }

  plan(ctx: KitContext): KitAction | null {
    const sword = ctx.hotbar.find((slot) => !!slot && /_(sword|axe)$/.test(slot.id));
    if (!sword) {
      return ctx.inReach
        ? { reason: 'no melee weapon in the hotbar', unavailable: 'kit item missing' }
        : null;
    }
    // A crit needs a fall and no sprinting; hold the swing until we are on the way down.
    if (ctx.inReach && ctx.attackReady && !ctx.self.onGround && ctx.self.velocity.y < -0.05) {
      this.lastHitTick = ctx.tick;
      return { attack: true, useSlot: sword.slot, reason: 'crit while falling' };
    }
    // After a hit, reset the sprint so the next knockback lands where the bot wants it.
    if (ctx.tick - this.lastHitTick <= 2) {
      return { useSlot: sword.slot, reason: 'sprint reset after the hit' };
    }
    if (ctx.inReach && ctx.attackReady && ctx.self.onGround && ctx.distance > 2.2) {
      return { attack: true, useSlot: sword.slot, reason: 'spacing hit at range' };
    }
    return null;
  }
}

/** Axe: break the shield, then punish with the sword during the 100-tick disable. */
class AxeStrategy implements KitStrategy {
  readonly id: StrategyId = 'axe';
  readonly name = 'Shield break pressure';
  private brokeShieldAt = -1000;

  reset(): void {
    this.brokeShieldAt = -1000;
  }

  plan(ctx: KitContext): KitAction | null {
    const axeSlot = findSlot(ctx, 'netherite_axe') >= 0 ? findSlot(ctx, 'netherite_axe') : findSlot(ctx, 'diamond_axe');
    const swordSlot = findSlot(ctx, 'netherite_sword') >= 0 ? findSlot(ctx, 'netherite_sword') : findSlot(ctx, 'diamond_sword');
    const disabled = ctx.tick - this.brokeShieldAt < 100;
    if (ctx.target.blocking && ctx.inReach && ctx.attackReady) {
      if (axeSlot < 0) return { reason: 'wanted to break the shield but has no axe', unavailable: 'kit item missing' };
      this.brokeShieldAt = ctx.tick;
      return { attack: true, useSlot: axeSlot, reason: 'axe hit disables the shield for 100 ticks' };
    }
    if (disabled && ctx.inReach && ctx.attackReady && swordSlot >= 0) {
      return { attack: true, useSlot: swordSlot, reason: 'sword follow-up while the shield is disabled' };
    }
    if (!ctx.target.blocking && ctx.inReach && swordSlot >= 0 && ctx.attackReady) {
      return { attack: true, useSlot: swordSlot, reason: 'sword is faster against an open target' };
    }
    return null;
  }
}

/**
 * Mace: jump, wind-charge, then hit the target on the way down.
 *
 * A vanilla mace smash needs fall distance; the bot only ever attacks while it is genuinely falling
 * (`fallDistance > 1.5`), so the drill cannot score a "smash" that never left the ground.
 */
class MaceStrategy implements KitStrategy {
  readonly id: StrategyId = 'mace';
  readonly name = 'Mace vertical pressure';
  private state: 'idle' | 'jump' = 'idle';
  private lastJump = -100;

  reset(): void {
    this.state = 'idle';
    this.lastJump = -100;
  }

  plan(ctx: KitContext): KitAction | null {
    const maceSlot = findSlot(ctx, 'mace');
    if (maceSlot < 0) {
      return { reason: 'mace kit without a mace in the hotbar', unavailable: 'kit item missing' };
    }
    const falling = !ctx.self.onGround && ctx.self.fallDistance >= 1.5 && ctx.self.velocity.y < 0;
    if (falling && ctx.inReach && ctx.attackReady) {
      this.state = 'idle';
      return { attack: true, useSlot: maceSlot, reason: `smash from ${ctx.self.fallDistance.toFixed(1)} blocks` };
    }
    if (falling && !ctx.inReach) {
      // Drift towards the target while falling instead of wasting the fall.
      return { useSlot: maceSlot, reason: 'falling: lining the smash up' };
    }
    if (this.state === 'jump') {
      this.state = 'idle';
      const windSlot = findSlot(ctx, 'wind_charge');
      if (windSlot >= 0 && can(ctx, 'projectiles')) {
        return { useSlot: windSlot, useItem: true, reason: 'wind charge to launch a smash' };
      }
      return { reason: 'jumped for a smash' };
    }
    if (ctx.self.onGround && ctx.distance < 4.2 && ctx.tick - this.lastJump > 25) {
      this.lastJump = ctx.tick;
      this.state = 'jump';
      return { jump: true, reason: 'jump to set up a smash' };
    }
    if (ctx.self.onGround && ctx.inReach && ctx.attackReady) {
      return { attack: true, useSlot: maceSlot, reason: 'ground hit with the mace' };
    }
    if (ctx.self.onGround && ctx.held && ctx.held !== 'mace') {
      return { useSlot: maceSlot, reason: 'put the mace back in hand' };
    }
    return null;
  }
}

/** Crystal: obsidian → crystal → detonate, never standing in the blast. */
class CrystalStrategy implements KitStrategy {
  readonly id: StrategyId = 'crystal';
  readonly name = 'Crystal placement';
  private step: 'idle' | 'placedBase' | 'placedCrystal' = 'idle';
  private crystalAt: Vec3Like | null = null;

  reset(): void {
    this.step = 'idle';
    this.crystalAt = null;
  }

  plan(ctx: KitContext): KitAction | null {
    if (!can(ctx, 'blocks')) {
      return { reason: 'crystal placement needs block placement', unavailable: 'blocks' };
    }
    if (!can(ctx, 'melee')) {
      return { reason: 'detonating a crystal needs an attack', unavailable: 'melee' };
    }
    if (this.step === 'placedCrystal' && this.crystalAt) {
      const position = this.crystalAt;
      if (ctx.distance < 2.4) {
        // Too close: the bot would eat its own explosion, so it backs off instead of detonating.
        return { reason: 'refusing to detonate while inside the blast radius' };
      }
      this.step = 'idle';
      this.crystalAt = null;
      return { attackAt: position, reason: 'detonate the crystal' };
    }
    const base = {
      x: Math.floor(ctx.target.position.x),
      y: Math.floor(ctx.target.position.y),
      z: Math.floor(ctx.target.position.z),
    };
    if (this.step === 'placedBase') {
      const crystalSlot = findSlot(ctx, 'end_crystal');
      if (crystalSlot < 0) return { reason: 'no end crystal left', unavailable: 'kit item missing' };
      this.step = 'placedCrystal';
      this.crystalAt = { x: base.x + 0.5, y: base.y + 1, z: base.z + 0.5 };
      return { useSlot: crystalSlot, useItem: true, reason: 'place the crystal on the obsidian' };
    }
    if (ctx.distance < 7) {
      const obsidianSlot = findSlot(ctx, 'obsidian');
      if (obsidianSlot < 0) return { reason: 'no obsidian left', unavailable: 'kit item missing' };
      this.step = 'placedBase';
      return {
        placeBlock: { position: { x: base.x, y: base.y - 1, z: base.z }, item: 'obsidian' },
        useSlot: obsidianSlot,
        reason: 'obsidian base next to the target',
      };
    }
    return null;
  }
}

/** Anchor: place, charge with glowstone, then detonate from a safe distance. */
class AnchorStrategy implements KitStrategy {
  readonly id: StrategyId = 'anchor';
  readonly name = 'Anchor charging';
  private step: 'idle' | 'placed' | 'charged' = 'idle';
  private anchorAt: Vec3Like | null = null;
  private chargesUsed = 0;

  reset(): void {
    this.step = 'idle';
    this.anchorAt = null;
    this.chargesUsed = 0;
  }

  plan(ctx: KitContext): KitAction | null {
    if (!can(ctx, 'blocks')) {
      return { reason: 'anchor PvP needs block placement', unavailable: 'blocks' };
    }
    if (this.step === 'charged' && this.anchorAt) {
      const position = this.anchorAt;
      if (ctx.distance < 4) {
        return { reason: 'too close to the anchor to set it off safely' };
      }
      // A 4th charge kills the placer; the bot never charges past 3.
      this.step = 'idle';
      this.chargesUsed = 0;
      this.anchorAt = null;
      return { attackAt: position, reason: 'detonate the charged anchor' };
    }
    if (this.step === 'placed') {
      const glowstone = findSlot(ctx, 'glowstone');
      if (glowstone < 0) return { reason: 'no glowstone left to charge the anchor', unavailable: 'kit item missing' };
      this.chargesUsed += 1;
      if (this.chargesUsed >= 3) this.step = 'charged';
      return { useSlot: glowstone, useItem: true, reason: `charge the anchor (${this.chargesUsed}/3)` };
    }
    const anchorSlot = findSlot(ctx, 'respawn_anchor');
    if (anchorSlot < 0) return { reason: 'no respawn anchor left', unavailable: 'kit item missing' };
    if (ctx.distance < 6) {
      this.step = 'placed';
      this.anchorAt = {
        x: Math.floor(ctx.target.position.x) + 0.5,
        y: Math.floor(ctx.target.position.y),
        z: Math.floor(ctx.target.position.z) + 0.5,
      };
      return {
        placeBlock: {
          position: {
            x: Math.floor(ctx.target.position.x),
            y: Math.floor(ctx.target.position.y),
            z: Math.floor(ctx.target.position.z),
          },
          item: 'respawn_anchor',
        },
        useSlot: anchorSlot,
        reason: 'place the anchor beside the target',
      };
    }
    return null;
  }
}

/** Potion kit: keep buffs up and heal before it is too late, without healing the opponent. */
class PotStrategy implements KitStrategy {
  readonly id: StrategyId = 'pot';
  readonly name = 'Potion management';
  private lastHeal = -1000;
  private lastBuff = -1000;

  reset(): void {
    this.lastHeal = -1000;
    this.lastBuff = -1000;
  }

  plan(ctx: KitContext): KitAction | null {
    if (!can(ctx, 'potions')) {
      return { reason: 'throwing potions is unavailable here', unavailable: 'potions' };
    }
    const heal = findSlot(ctx, 'splash_potion', 'strong_healing') >= 0
      ? findSlot(ctx, 'splash_potion', 'strong_healing')
      : findSlot(ctx, 'potion', 'healing');
    if (ctx.self.health <= 12 && heal >= 0 && ctx.tick - this.lastHeal > 40) {
      // Splash healing also heals anyone in the cloud, so throw it away from the target.
      if (ctx.distance < 2.5) return { reason: 'holding the heal until there is room to throw it' };
      this.lastHeal = ctx.tick;
      return { useSlot: heal, useItem: true, pitch: -0.9, reason: 'splash heal at our own feet' };
    }
    const strength = findSlot(ctx, 'splash_potion', 'strong_strength');
    if (strength >= 0 && ctx.tick - this.lastBuff > 200 && ctx.distance > 4) {
      this.lastBuff = ctx.tick;
      return { useSlot: strength, useItem: true, pitch: -0.9, reason: 'refresh strength while out of range' };
    }
    const speed = findSlot(ctx, 'splash_potion', 'strong_swiftness');
    if (speed >= 0 && ctx.tick - this.lastBuff > 160 && ctx.distance > 5) {
      this.lastBuff = ctx.tick;
      return { useSlot: speed, useItem: true, pitch: -0.9, reason: 'refresh swiftness while out of range' };
    }
    return null;
  }
}

/** UHC: no regeneration, so the apples are a budget the bot spends deliberately. */
class UhcStrategy implements KitStrategy {
  readonly id: StrategyId = 'uhc';
  readonly name = 'Resource thrift';
  private lastEat = -1000;
  private drawStart = -1;
  private readonly shots = new ShotCache();

  reset(): void {
    this.lastEat = -1000;
    this.drawStart = -1;
    this.shots.reset();
  }

  plan(ctx: KitContext): KitAction | null {
    if (ctx.self.health <= 8 && ctx.tick - this.lastEat > 60) {
      const apple = findSlot(ctx, 'golden_apple');
      if (apple < 0) return { reason: 'out of golden apples at low health', unavailable: 'kit item missing' };
      this.lastEat = ctx.tick;
      this.drawStart = -1;
      return { useSlot: apple, useItem: true, reason: 'golden apple below 4 hearts' };
    }
    if (ctx.distance > 8) {
      const bow = findSlot(ctx, 'bow');
      if (bow < 0) return { reason: 'no bow in the hotbar', unavailable: 'kit item missing' };
      if (!can(ctx, 'arrows')) return { reason: 'shooting needs projectile support', unavailable: 'arrows' };
      // A bow has to be drawn *and released*: `useItem` alone never fires an arrow.
      if (this.drawStart < 0) {
        this.drawStart = ctx.tick;
        return { useSlot: bow, useItem: true, reason: 'start the draw while closing the gap' };
      }
      const solution = this.shots.get(ctx);
      if (ctx.tick - this.drawStart >= 20) {
        this.drawStart = -1;
        return {
          releaseItem: true,
          ...(solution ? { yaw: solution.yaw, pitch: solution.pitch } : {}),
          reason: 'release at full charge',
        };
      }
      return { ...(solution ? { yaw: solution.yaw, pitch: solution.pitch } : {}), reason: 'tracking during the draw' };
    }
    this.drawStart = -1;
    return null;
  }
}

/** Shield kit: keep the guard up, counter only when the opponent is recovering. */
class ShieldStrategy implements KitStrategy {
  readonly id: StrategyId = 'shield';
  readonly name = 'Shield discipline';

  reset(): void {}

  plan(ctx: KitContext): KitAction | null {
    if (!can(ctx, 'shields') || !ctx.offhand) {
      return { reason: 'shield kit without a usable offhand shield', unavailable: 'shields' };
    }
    if (ctx.target.blocking) {
      return { reason: 'mirror the opponent: hold the guard' };
    }
    if (ctx.inReach && ctx.attackReady) {
      const sword = findSlot(ctx, 'diamond_sword') >= 0 ? findSlot(ctx, 'diamond_sword') : findSlot(ctx, 'netherite_sword');
      if (sword >= 0) return { attack: true, useSlot: sword, reason: 'counter while the opponent is open' };
    }
    return { reason: 'hold the shield between exchanges' };
  }
}

/**
 * Cached shooting solution.
 *
 * `solveBow` runs a trajectory search; doing that on every tick while a bow is drawn was measurable
 * work for no benefit (a target does not move 4 ticks' worth between updates). Strategies refresh the
 * solution every fourth tick and reuse it in between.
 */
class ShotCache {
  private tick = -1000;
  private value: { yaw: number; pitch: number } | null = null;

  get(ctx: KitContext, weapon: 'bow' | 'crossbow' = 'bow'): { yaw: number; pitch: number } | null {
    if (ctx.tick - this.tick < 4) return this.value;
    this.tick = ctx.tick;
    this.value = solveBow(ctx, weapon);
    return this.value;
  }

  reset(): void {
    this.tick = -1000;
    this.value = null;
  }
}

/** Shared bow/crossbow shooting solution. */
function solveBow(ctx: KitContext, weapon: 'bow' | 'crossbow' = 'bow'): { yaw: number; pitch: number } | null {
  const physics = getProjectilePhysics(weapon);
  const origin = { x: ctx.self.position.x, y: ctx.self.position.y + 1.62, z: ctx.self.position.z };
  const target = {
    position: ctx.target.position,
    width: 0.6,
    height: 1.8,
  };
  const solution = solveIntercept(origin, target, ctx.target.velocity, physics);
  return solution ? { yaw: solution.yaw, pitch: solution.pitch } : null;
}

/** Bow: draw, lead the target, release at full charge. */
class BowStrategy implements KitStrategy {
  readonly id: StrategyId = 'bow';
  readonly name = 'Bow leading';
  private drawStart = -1;
  private readonly drawTicks = 20;
  private readonly shots = new ShotCache();

  reset(): void {
    this.drawStart = -1;
    this.shots.reset();
  }

  plan(ctx: KitContext): KitAction | null {
    if (!can(ctx, 'arrows')) {
      return { reason: 'shooting needs projectile support', unavailable: 'arrows' };
    }
    const bow = findSlot(ctx, 'bow');
    if (bow < 0) return { reason: 'no bow in the hotbar', unavailable: 'kit item missing' };
    if (ctx.distance < 3) {
      const sword = ctx.hotbar.find((slot) => !!slot && /_sword$/.test(slot.id));
      if (sword && ctx.inReach && ctx.attackReady) {
        this.drawStart = -1;
        return { attack: true, useSlot: sword.slot, reason: 'swap to the sword in melee range' };
      }
    }
    if (this.drawStart < 0) {
      this.drawStart = ctx.tick;
      const solution = this.shots.get(ctx);
      return {
        useSlot: bow,
        useItem: true,
        ...(solution ? { yaw: solution.yaw, pitch: solution.pitch } : {}),
        reason: 'start the draw',
      };
    }
    if (ctx.tick - this.drawStart >= this.drawTicks) {
      this.drawStart = -1;
      const solution = this.shots.get(ctx);
      return {
        releaseItem: true,
        ...(solution ? { yaw: solution.yaw, pitch: solution.pitch } : {}),
        reason: 'release at full charge',
      };
    }
    const solution = this.shots.get(ctx);
    return { ...(solution ? { yaw: solution.yaw, pitch: solution.pitch } : {}), reason: 'tracking during the draw' };
  }
}

/** Crossbow: reload between shots, keep the hotbar swap timing honest. */
class CrossbowStrategy implements KitStrategy {
  readonly id: StrategyId = 'crossbow';
  readonly name = 'Crossbow reload';
  private lastShot = -100;
  /** Quick charge III brings the 25-tick reload down to 10 ticks. */
  readonly reloadTicks = 10;
  private readonly shots = new ShotCache();

  reset(): void {
    this.lastShot = -100;
    this.shots.reset();
  }

  plan(ctx: KitContext): KitAction | null {
    if (!can(ctx, 'arrows')) {
      return { reason: 'shooting needs projectile support', unavailable: 'arrows' };
    }
    const crossbow = findSlot(ctx, 'crossbow');
    if (crossbow < 0) return { reason: 'no crossbow in the hotbar', unavailable: 'kit item missing' };
    if (ctx.tick - this.lastShot < this.reloadTicks) {
      return { reason: 'reloading (quick charge III)' };
    }
    const solution = this.shots.get(ctx, 'crossbow');
    this.lastShot = ctx.tick;
    return {
      useSlot: crossbow,
      useItem: true,
      ...(solution ? { yaw: solution.yaw, pitch: solution.pitch } : {}),
      reason: 'fire the crossbow',
    };
  }
}

/** Trident: throw with loyalty, close with the sword while it flies back. */
class TridentStrategy implements KitStrategy {
  readonly id: StrategyId = 'trident';
  readonly name = 'Trident throws';
  private thrownAt = -100;

  reset(): void {
    this.thrownAt = -100;
  }

  plan(ctx: KitContext): KitAction | null {
    const trident = findSlot(ctx, 'trident');
    if (trident < 0) return { reason: 'no trident in the hotbar', unavailable: 'kit item missing' };
    if (ctx.tick - this.thrownAt < 60) {
      const sword = ctx.hotbar.find((slot) => !!slot && /_sword$/.test(slot.id));
      if (sword && ctx.inReach && ctx.attackReady) {
        return { attack: true, useSlot: sword.slot, reason: 'sword while the trident returns' };
      }
      return null;
    }
    if (ctx.distance > 4 && can(ctx, 'projectiles')) {
      this.thrownAt = ctx.tick;
      return { useSlot: trident, useItem: true, reason: 'throw the trident with loyalty' };
    }
    return null;
  }
}

/** Elytra: boost while gliding, never claim a landing the physics cannot confirm. */
class ElytraStrategy implements KitStrategy {
  readonly id: StrategyId = 'elytra';
  readonly name = 'Elytra glide';
  private lastBoost = -100;

  reset(): void {
    this.lastBoost = -100;
  }

  plan(ctx: KitContext): KitAction | null {
    if (!can(ctx, 'elytra')) {
      return { reason: 'elytra flight is not modelled in this environment', unavailable: 'elytra' };
    }
    const fireworks = findSlot(ctx, 'firework_rocket');
    if (!ctx.self.onGround && ctx.self.velocity.y < -0.35 && fireworks >= 0 && ctx.tick - this.lastBoost > 15) {
      this.lastBoost = ctx.tick;
      return { useSlot: fireworks, useItem: true, reason: 'firework boost to arrest the glide' };
    }
    if (ctx.self.onGround && ctx.target.position.y - ctx.self.position.y > 2 && fireworks >= 0) {
      this.lastBoost = ctx.tick;
      return { jump: true, useSlot: fireworks, useItem: true, reason: 'launch into a glide' };
    }
    return null;
  }
}

const STRATEGY_FACTORIES: Record<StrategyId, () => KitStrategy> = {
  sword: () => new SwordStrategy(),
  axe: () => new AxeStrategy(),
  mace: () => new MaceStrategy(),
  crystal: () => new CrystalStrategy(),
  anchor: () => new AnchorStrategy(),
  pot: () => new PotStrategy(),
  uhc: () => new UhcStrategy(),
  shield: () => new ShieldStrategy(),
  bow: () => new BowStrategy(),
  crossbow: () => new CrossbowStrategy(),
  trident: () => new TridentStrategy(),
  elytra: () => new ElytraStrategy(),
  none: () => new PassiveStrategy('none', 'No armour brawling'),
  custom: () => new PassiveStrategy('custom', 'Custom kit'),
};

/** Stateful strategy instance for one bot (do not share between bots). */
export function createStrategy(id: StrategyId): KitStrategy {
  const factory = STRATEGY_FACTORIES[id] ?? STRATEGY_FACTORIES.custom;
  return factory();
}

/** Strategy ids that exist, for validation and docs. */
export function strategyIds(): StrategyId[] {
  return Object.keys(STRATEGY_FACTORIES) as StrategyId[];
}

/** Deterministic random source for strategies that need one (tests pass a seed). */
export function strategyRandom(seed: number): () => number {
  return mulberry32(seed);
}

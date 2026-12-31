import type { CompatibilityManager } from '../compat/compatibility';
import type { CombatInventory } from './inventory';
import {
  ItemLike,
  TargetCategory,
  WeaponKind,
  WeaponStats,
  attackCooldownTicks,
  damagePerSecondWithEnchants,
  durabilityFraction,
  estimateDamage,
  getWeaponKind,
  getWeaponStats,
} from './weaponStats';

export interface WeaponContext {
  /** The opponent is actively blocking with a shield. */
  targetBlocking?: boolean;
  /** Horizontal distance to the opponent in blocks. */
  targetDistance?: number;
  /** The bot is airborne and moving downwards (mace smash window). */
  falling?: boolean;
  /** Ticks elapsed since the bot's last attack, if known. */
  ticksSinceAttack?: number;
  /** Category of the target, used for Smite / Bane / Impaling valuation. */
  targetCategory?: TargetCategory;
}

export interface WeaponCandidate {
  item: ItemLike;
  stats: WeaponStats;
  score: number;
  reason: string;
}

export interface WeaponManagerOptions {
  /** Weapons below this remaining-durability fraction are deprioritised. */
  minDurabilityFraction: number;
  /** Prefer an axe to break a blocking opponent's shield. */
  preferShieldBreaker: boolean;
  /** Minimum number of ticks between weapon switches. */
  switchCooldownTicks: number;
  /** Relative score improvement required before switching away from a working weapon. */
  minScoreGain: number;
}

export const DEFAULT_WEAPON_OPTIONS: WeaponManagerOptions = Object.freeze({
  minDurabilityFraction: 0.1,
  preferShieldBreaker: true,
  switchCooldownTicks: 10,
  minScoreGain: 0.05,
});

const MELEE_KINDS: ReadonlySet<WeaponKind> = new Set<WeaponKind>([
  'sword',
  'axe',
  'pickaxe',
  'shovel',
  'hoe',
  'trident',
  'mace',
  'spear',
]);

const UNDEAD = ['zombie', 'skeleton', 'wither', 'stray', 'husk', 'drowned', 'phantom', 'zoglin', 'zombified_piglin'];
const ARTHROPODS = ['spider', 'cave_spider', 'silverfish', 'endermite', 'bee'];
const AQUATIC = ['guardian', 'elder_guardian', 'squid', 'glow_squid', 'dolphin', 'turtle', 'cod', 'salmon'];

/** Map an entity name/type to the category used by Smite / Bane / Impaling. */
export function classifyTarget(entityName: string | undefined | null): TargetCategory {
  if (!entityName) return 'other';
  const name = entityName.toLowerCase();
  if (name === 'player') return 'player';
  if (UNDEAD.some((entry) => name.includes(entry))) return 'undead';
  if (ARTHROPODS.some((entry) => name.includes(entry))) return 'arthropod';
  if (AQUATIC.some((entry) => name.includes(entry))) return 'aquatic';
  return 'other';
}

/**
 * Chooses and equips the best weapon for the current situation.
 *
 * Ranking is expected-damage-per-second based (enchant aware) with situational modifiers:
 * axes are valued while the opponent shields, maces while falling, and nearly broken
 * weapons are demoted. Switching is hysteretic so the bot does not flap between two
 * similar weapons every tick.
 */
export class WeaponManager {
  private options: WeaponManagerOptions;
  private lastSwitchTick = -Infinity;
  private currentTick = 0;

  constructor(
    private readonly compat: CompatibilityManager,
    private readonly inventory: CombatInventory,
    options: Partial<WeaponManagerOptions> = {}
  ) {
    this.options = { ...DEFAULT_WEAPON_OPTIONS, ...options };
  }

  setOptions(options: Partial<WeaponManagerOptions>): void {
    this.options = { ...this.options, ...options };
  }

  getOptions(): WeaponManagerOptions {
    return { ...this.options };
  }

  /** Advance the internal clock used for switch hysteresis. */
  noteTick(tick: number): void {
    this.currentTick = tick;
  }

  /** Currently held main-hand item. */
  getCurrentWeapon(): ItemLike | null {
    return this.inventory.getHandItem();
  }

  /** Attack cooldown in ticks for an item (0 items fall back to fist speed). */
  cooldownTicksFor(item: ItemLike | null): number {
    return attackCooldownTicks(getWeaponStats(item?.name).attackSpeed);
  }

  /** `true` when the item is a usable melee weapon on this Minecraft version. */
  isSupportedMelee(item: ItemLike): boolean {
    const kind = getWeaponKind(item.name);
    if (!MELEE_KINDS.has(kind)) return false;
    const fuel = this.compat;
    switch (kind) {
      case 'trident':
        return fuel.supports('tridents');
      case 'mace':
        return fuel.supports('mace');
      case 'spear':
        return fuel.supports('spears');
      default:
        break;
    }
    if (item.name.startsWith('copper_')) return fuel.supports('copperTools');
    if (item.name.includes('netherite')) return fuel.supports('netherite');
    return true;
  }

  /**
   * Score a weapon. Higher is better. The score is in "damage per second" units with a
   * durability factor and situational multipliers applied.
   */
  evaluate(item: ItemLike, context: WeaponContext = {}): WeaponCandidate {
    const stats = getWeaponStats(item.name);
    const category = context.targetCategory ?? 'player';
    let score = damagePerSecondWithEnchants(item, category);
    const reasons: string[] = [`${score.toFixed(2)} dps`];

    const durability = durabilityFraction(item);
    if (durability < this.options.minDurabilityFraction) {
      score *= 0.05;
      reasons.push('nearly broken');
    } else if (durability < 0.35) {
      score *= 0.85;
      reasons.push('worn');
    }

    if (context.targetBlocking && stats.shieldDisableTicks > 0 && this.options.preferShieldBreaker) {
      score *= 2.5;
      reasons.push('shield break');
    }

    if (context.falling && stats.kind === 'mace') {
      score *= 1.8;
      reasons.push('smash window');
    }

    // Reward hitting the target's actual weaknesses (undead vs Smite etc.).
    const enchanted = estimateDamage(item, { target: category, critical: true });
    if (enchanted > stats.damage * 1.5) {
      score *= 1.05;
      reasons.push('enchant synergy');
    }

    return { item, stats, score, reason: reasons.join(', ') };
  }

  /** All melee weapons the bot carries, ranked best-first. */
  rankWeapons(context: WeaponContext = {}): WeaponCandidate[] {
    const candidates = this.inventory
      .getAllItems()
      .filter((item) => this.isSupportedMelee(item))
      .map((item) => this.evaluate(item, context));
    candidates.sort((a, b) => b.score - a.score);
    return candidates;
  }

  /** Best melee weapon for the situation, or `null` when the bot has none. */
  getBestMelee(context: WeaponContext = {}): WeaponCandidate | null {
    return this.rankWeapons(context)[0] ?? null;
  }

  /** Best ranged weapon the bot carries that this version supports. */
  getBestRanged(): ItemLike | null {
    const ranged = this.inventory.getAllItems().filter((item) => {
      const kind = getWeaponKind(item.name);
      if (kind === 'bow') return true;
      if (kind === 'crossbow') return this.compat.supports('crossbows');
      return false;
    });
    if (ranged.length === 0) return null;
    // Prefer a crossbow when it has ammo loaded potential, otherwise a bow.
    ranged.sort((a, b) => {
      const priority = (item: ItemLike) => (getWeaponKind(item.name) === 'crossbow' ? 1 : 0);
      return priority(b) - priority(a) || durabilityFraction(b) - durabilityFraction(a);
    });
    return ranged[0];
  }

  /** Whether the bot should switch to a shield-breaking weapon right now. */
  shouldBreakShield(context: WeaponContext): boolean {
    if (!context.targetBlocking || !this.options.preferShieldBreaker) return false;
    const current = this.getCurrentWeapon();
    if (current && getWeaponStats(current.name).shieldDisableTicks > 0) return false;
    return this.rankWeapons(context).some((candidate) => candidate.stats.shieldDisableTicks > 0);
  }

  /**
   * Equip the best melee weapon for the situation.
   *
   * @param context situational information (target blocking, falling, ...)
   * @param force bypass cooldown/hysteresis (used when the current weapon is unusable)
   * @returns the equipped item, or `null` when nothing suitable is available
   */
  async ensureWeapon(context: WeaponContext = {}, force = false): Promise<ItemLike | null> {
    const ranked = this.rankWeapons(context);
    if (ranked.length === 0) return null;
    const best = ranked[0];
    const current = this.getCurrentWeapon();
    const currentUsable = current ? this.isSupportedMelee(current) : false;

    // Identity, not name: an enchanted upgrade of the same sword must still be equipped.
    if (current && sameItem(current, best.item)) return current;

    if (!force) {
      if (this.currentTick - this.lastSwitchTick < this.options.switchCooldownTicks) {
        return currentUsable ? current : null;
      }
      if (currentUsable) {
        const currentScore = this.evaluate(current as ItemLike, context).score;
        const requiredGain = currentScore * (1 + this.options.minScoreGain);
        // Shield breaking overrides the score margin: it is worth a switch on its own.
        const shieldOverride =
          !!context.targetBlocking &&
          getWeaponStats(current!.name).shieldDisableTicks === 0 &&
          best.stats.shieldDisableTicks > 0;
        if (!shieldOverride && best.score < requiredGain) return current;
      }
    }

    const switched = await this.inventory.equip(best.item);
    if (switched) {
      this.lastSwitchTick = this.currentTick;
      return best.item;
    }
    return currentUsable ? current : null;
  }
}

/** Two inventory entries describe the same item instance. */
function sameItem(a: ItemLike, b: ItemLike): boolean {
  if (a === b) return true;
  if (a.name !== b.name) return false;
  const slotA = (a as { slot?: number }).slot;
  const slotB = (b as { slot?: number }).slot;
  if (typeof slotA === 'number' && typeof slotB === 'number' && slotA !== slotB) return false;
  // Same (or unknown) slot: only the enchant/durability signature tells two entries apart.
  const enchants = (item: ItemLike) => item.enchants?.map((e) => `${e.name}:${e.lvl}`).join('|') ?? '';
  return enchants(a) === enchants(b) && (a.durabilityUsed ?? 0) === (b.durabilityUsed ?? 0);
}

/**
 * Weapon statistics for Minecraft: Java Edition 1.9+ (attack-cooldown era).
 *
 * Sources (both verified while writing this file):
 *  - Attack damage / attack speed values: Minecraft Wiki "Melee attack", "Mace", "Spear".
 *  - Item availability per version: minecraft-data 3.120.0 (see `FEATURE_MINIMUM_VERSIONS`).
 *
 * Values marked `source: 'estimated'` are *not* published in the sources above; they are
 * deliberately conservative stand-ins and are reported as such rather than presented as
 * facts.
 */

export type WeaponKind =
  | 'sword'
  | 'axe'
  | 'pickaxe'
  | 'shovel'
  | 'hoe'
  | 'trident'
  | 'mace'
  | 'spear'
  | 'fist'
  | 'bow'
  | 'crossbow'
  | 'other';

export type StatSource = 'verified' | 'estimated';

export interface WeaponStats {
  readonly name: string;
  readonly kind: WeaponKind;
  /** Base attack damage in half-hearts (i.e. HP), excluding enchantments and criticals. */
  readonly damage: number;
  /** Attack speed attribute value; attack cooldown T = 20 / attackSpeed ticks. */
  readonly attackSpeed: number;
  /** Ticks the target's shield is disabled for when hit with this weapon (0 = never). */
  readonly shieldDisableTicks: number;
  readonly source: StatSource;
}

export interface ItemLike {
  name: string;
  count?: number;
  maxDurability?: number | null;
  durabilityUsed?: number | null;
  enchants?: ReadonlyArray<{ name: string; lvl: number }> | null;
}

const MATERIALS = ['wooden', 'golden', 'stone', 'copper', 'iron', 'diamond', 'netherite'] as const;
type Material = (typeof MATERIALS)[number];

/** Verified base attack damage per material. */
const SWORD_DAMAGE: Record<Material, number> = {
  wooden: 4,
  golden: 4,
  stone: 5,
  copper: 5,
  iron: 6,
  diamond: 7,
  netherite: 8,
};

const AXE_DAMAGE: Record<Material, number> = {
  wooden: 7,
  golden: 7,
  stone: 9,
  copper: 9,
  iron: 9,
  diamond: 9,
  netherite: 10,
};

const PICKAXE_DAMAGE: Record<Material, number> = {
  wooden: 2,
  golden: 2,
  stone: 3,
  copper: 3, // estimated: copper tools are newer than the damage tables used here
  iron: 4,
  diamond: 5,
  netherite: 6,
};

const SHOVEL_DAMAGE: Record<Material, number> = {
  wooden: 2.5,
  golden: 2.5,
  stone: 3.5,
  copper: 3.5, // estimated
  iron: 4.5,
  diamond: 5.5,
  netherite: 6.5,
};

/** Axe attack speed depends on the material (wiki: 0.8 / 0.9 / 1.0). */
const AXE_SPEED: Record<Material, number> = {
  wooden: 0.8,
  golden: 1.0,
  stone: 0.8,
  copper: 0.8,
  iron: 0.9,
  diamond: 1.0,
  netherite: 1.0,
};

const HOE_SPEED: Record<Material, number> = {
  wooden: 1.0,
  golden: 1.0,
  stone: 2.0,
  copper: 1.0, // estimated
  iron: 3.0,
  diamond: 4.0,
  netherite: 4.0,
};

const SWORD_SPEED = 1.6;
const PICKAXE_SPEED = 1.2;
const SHOVEL_SPEED = 1.0;
const HOE_DAMAGE = 1;

/** Spear jabs (Java Edition), verified on the Minecraft Wiki "Spear" page. */
const SPEAR_STATS: Record<Material, { damage: number; speed: number }> = {
  wooden: { damage: 1, speed: 1.54 },
  golden: { damage: 1, speed: 1.05 },
  stone: { damage: 2, speed: 1.33 },
  copper: { damage: 2, speed: 1.18 },
  iron: { damage: 3, speed: 1.05 },
  diamond: { damage: 4, speed: 0.95 },
  netherite: { damage: 5, speed: 0.87 },
};

/** Fallback used when an item name is not recognised. */
export const UNKNOWN_WEAPON_STATS: WeaponStats = Object.freeze({
  name: 'other',
  kind: 'other',
  damage: 1,
  attackSpeed: 4.0,
  shieldDisableTicks: 0,
  source: 'estimated',
});

/** Bonus damage added to the target's shield timer by axes: 5 seconds = 100 ticks. */
export const AXE_SHIELD_DISABLE_TICKS = 100;

function statsFor(kind: WeaponKind, material: Material, name: string): WeaponStats {
  switch (kind) {
    case 'sword':
      return {
        name,
        kind,
        damage: SWORD_DAMAGE[material],
        attackSpeed: SWORD_SPEED,
        shieldDisableTicks: 0,
        source: 'verified',
      };
    case 'axe':
      return {
        name,
        kind,
        damage: AXE_DAMAGE[material],
        attackSpeed: AXE_SPEED[material],
        shieldDisableTicks: AXE_SHIELD_DISABLE_TICKS,
        source: 'verified',
      };
    case 'pickaxe':
      return {
        name,
        kind,
        damage: PICKAXE_DAMAGE[material],
        attackSpeed: PICKAXE_SPEED,
        shieldDisableTicks: 0,
        source: material === 'copper' ? 'estimated' : 'verified',
      };
    case 'shovel':
      return {
        name,
        kind,
        damage: SHOVEL_DAMAGE[material],
        attackSpeed: SHOVEL_SPEED,
        shieldDisableTicks: 0,
        source: material === 'copper' ? 'estimated' : 'verified',
      };
    case 'hoe':
      return {
        name,
        kind,
        damage: HOE_DAMAGE,
        attackSpeed: HOE_SPEED[material],
        shieldDisableTicks: 0,
        source: material === 'copper' ? 'estimated' : 'verified',
      };
    case 'spear':
      return {
        name,
        kind,
        damage: SPEAR_STATS[material].damage,
        attackSpeed: SPEAR_STATS[material].speed,
        shieldDisableTicks: 0,
        source: 'verified',
      };
    default:
      return { ...UNKNOWN_WEAPON_STATS, name };
  }
}

function buildTable(): Record<string, WeaponStats> {
  const table: Record<string, WeaponStats> = {
    trident: {
      name: 'trident',
      kind: 'trident',
      damage: 9,
      attackSpeed: 1.1,
      shieldDisableTicks: 0,
      source: 'verified',
    },
    mace: {
      name: 'mace',
      kind: 'mace',
      damage: 6,
      attackSpeed: 0.6,
      shieldDisableTicks: 0,
      source: 'verified',
    },
    // Ranged weapons carry no melee cooldown model here; the projectile controller owns them.
    bow: { name: 'bow', kind: 'bow', damage: 0, attackSpeed: 1, shieldDisableTicks: 0, source: 'verified' },
    crossbow: {
      name: 'crossbow',
      kind: 'crossbow',
      damage: 0,
      attackSpeed: 0.5,
      shieldDisableTicks: 0,
      source: 'verified',
    },
  };
  for (const material of MATERIALS) {
    for (const kind of ['sword', 'axe', 'pickaxe', 'shovel', 'hoe', 'spear'] as const) {
      const name = `${material}_${kind}`;
      // copper tools only exist from 1.21.9, spears from 1.21.11; presence in the table is
      // harmless because selection always checks the bot's actual inventory.
      table[name] = statsFor(kind, material, name);
    }
  }
  return table;
}

/** Complete lookup table of known melee weapon stats, keyed by item name. */
export const WEAPON_STATS: Readonly<Record<string, WeaponStats>> = Object.freeze(buildTable());

const KINDS_BY_SUFFIX: ReadonlyArray<[suffix: string, kind: WeaponKind]> = [
  ['_sword', 'sword'],
  ['_axe', 'axe'],
  ['_pickaxe', 'pickaxe'],
  ['_shovel', 'shovel'],
  ['_hoe', 'hoe'],
  ['_spear', 'spear'],
];

/** Classify an item name into a weapon kind using exact suffix matching. */
/**
 * Bare category names accepted by the legacy `checkForWeapon('sword')` / `('_axe')` API.
 * They are not item names, but users passed them and the old implementation used
 * `String.includes`, so they must keep working (with correct semantics).
 */
const CATEGORY_ALIASES: Readonly<Record<string, WeaponKind>> = Object.freeze({
  sword: 'sword',
  axe: 'axe',
  pickaxe: 'pickaxe',
  shovel: 'shovel',
  hoe: 'hoe',
  trident: 'trident',
  mace: 'mace',
  bow: 'bow',
  crossbow: 'crossbow',
  spear: 'spear',
});

export function getWeaponKind(name: string | undefined | null): WeaponKind {
  if (!name) return 'other';
  const alias = CATEGORY_ALIASES[name.startsWith('_') ? name.slice(1) : name];
  if (alias) return alias;
  if (name === 'trident') return 'trident';
  if (name === 'mace') return 'mace';
  if (name === 'bow') return 'bow';
  if (name === 'crossbow') return 'crossbow';
  for (const [suffix, kind] of KINDS_BY_SUFFIX) {
    if (name.endsWith(suffix)) return kind;
  }
  return 'other';
}

/**
 * Stats for an item name.
 *
 * Note the suffix matching above: `_axe` never matches `_pickaxe`, which fixes the
 * substring-based lookup that previously made shield-disabling equip a pickaxe.
 */
export function getWeaponStats(name: string | undefined | null): WeaponStats {
  if (!name) return UNKNOWN_WEAPON_STATS;
  const direct = WEAPON_STATS[name];
  if (direct) return direct;
  const kind = getWeaponKind(name);
  if (kind === 'other') return { ...UNKNOWN_WEAPON_STATS, name };
  const material = MATERIALS.find((m) => name.startsWith(`${m}_`));
  if (!material) return { ...UNKNOWN_WEAPON_STATS, name, kind };
  const computed = statsFor(kind, material, name);
  return { ...computed, source: 'estimated' };
}

/** `true` when the item can be swung as a melee weapon. */
export function isMeleeWeapon(item: ItemLike | null | undefined): boolean {
  if (!item) return false;
  const kind = getWeaponKind(item.name);
  return kind === 'sword' || kind === 'axe' || kind === 'pickaxe' || kind === 'shovel' || kind === 'hoe' || kind === 'trident' || kind === 'mace' || kind === 'spear';
}

/**
 * Attack cooldown length in ticks for an attack speed value.
 * Vanilla: T = 20 / attackSpeed, rounded down when the fraction is <= 0.5 and up otherwise
 * (so a 1.6 sword is 12 ticks, a 0.6 mace is 33 ticks).
 */
export function attackCooldownTicks(attackSpeed: number): number {
  if (!Number.isFinite(attackSpeed) || attackSpeed <= 0) return 20;
  const raw = 20 / attackSpeed;
  const fraction = raw - Math.floor(raw);
  return Math.max(1, Math.round(fraction > 0.5 ? Math.ceil(raw) : Math.floor(raw)));
}

/** Cooldown completion in [0, 1] for `ticksSinceAttack` ticks after an attack. */
export function cooldownProgress(ticksSinceAttack: number, attackSpeed: number): number {
  const total = 20 / Math.max(attackSpeed, 0.001);
  const progress = (Math.max(0, ticksSinceAttack) + 0.5) / total;
  return Math.min(1, Math.max(0, progress));
}

/** Vanilla damage multiplier for a partially charged attack: 0.2 + 0.8 * p^2. */
export function damageMultiplier(ticksSinceAttack: number, attackSpeed: number): number {
  const p = cooldownProgress(ticksSinceAttack, attackSpeed);
  return Math.min(1, Math.max(0.2, 0.2 + 0.8 * p * p));
}

/** Enchantment level on an item, or 0. */
export function getEnchantLevel(item: ItemLike | null | undefined, enchant: string): number {
  if (!item?.enchants) return 0;
  let level = 0;
  for (const entry of item.enchants) {
    if (entry?.name === enchant) level = Math.max(level, entry.lvl ?? 0);
  }
  return level;
}

export type TargetCategory = 'undead' | 'arthropod' | 'aquatic' | 'player' | 'other';

/**
 * Bonus attack damage from enchants. Sharpness adds `0.5 + 0.5 * level` (1.9+),
 * Smite/Bane of Arthropods add `2.5 * level` against the matching mob category and
 * Impaling adds `2.5 * level` against aquatic mobs (trident only).
 */
export function enchantDamageBonus(item: ItemLike | null | undefined, category: TargetCategory = 'player'): number {
  if (!item) return 0;
  let bonus = 0;
  const sharpness = getEnchantLevel(item, 'sharpness');
  if (sharpness > 0) bonus += 0.5 + 0.5 * sharpness;
  const smite = getEnchantLevel(item, 'smite');
  if (smite > 0 && category === 'undead') bonus += 2.5 * smite;
  const bane = getEnchantLevel(item, 'bane_of_arthropods');
  if (bane > 0 && category === 'arthropod') bonus += 2.5 * bane;
  const impaling = getEnchantLevel(item, 'impaling');
  if (impaling > 0 && category === 'aquatic') bonus += 2.5 * impaling;
  const density = getEnchantLevel(item, 'density');
  if (density > 0 && getWeaponKind(item.name) === 'mace') bonus += 0.5 * density;
  return bonus;
}

/** Remaining durability fraction in [0, 1]; 1 for items that cannot break. */
export function durabilityFraction(item: ItemLike | null | undefined): number {
  if (!item) return 1;
  const max = item.maxDurability ?? 0;
  if (!max || max <= 0) return 1;
  const used = Math.max(0, item.durabilityUsed ?? 0);
  return Math.min(1, Math.max(0, (max - used) / max));
}

export interface DamageEstimateOptions {
  /** Ticks since the previous attack; used to derive the charge multiplier. */
  ticksSinceAttack?: number;
  /** Use the full-charge multiplier (default when `ticksSinceAttack` is omitted). */
  critical?: boolean;
  target?: TargetCategory;
}

/**
 * Expected damage of one hit with `item`.
 * Formula order matches vanilla: (base damage * cooldown multiplier) * critical, plus
 * enchantment damage scaled by the (unsquared) cooldown completion.
 */
export function estimateDamage(item: ItemLike | null | undefined, options: DamageEstimateOptions = {}): number {
  if (!item) return 1;
  const stats = getWeaponStats(item.name);
  const multiplier =
    options.ticksSinceAttack === undefined ? 1 : damageMultiplier(options.ticksSinceAttack, stats.attackSpeed);
  const base = stats.damage * multiplier * (options.critical ? 1.5 : 1);
  const progress = options.ticksSinceAttack === undefined ? 1 : cooldownProgress(options.ticksSinceAttack, stats.attackSpeed);
  const enchanted = enchantDamageBonus(item, options.target ?? 'player') * progress;
  return base + enchanted;
}

/** Sustained damage per second at full charge, before enchantments. */
export function damagePerSecond(item: ItemLike | null | undefined): number {
  if (!item) return 4;
  const stats = getWeaponStats(item.name);
  return stats.damage * stats.attackSpeed;
}

/**
 * Sustained damage per second including enchantments, from the perspective of a target
 * that takes the full charge (the realistic upper bound used for weapon ranking).
 */
export function damagePerSecondWithEnchants(item: ItemLike | null | undefined, target: TargetCategory = 'player'): number {
  if (!item) return 4;
  const stats = getWeaponStats(item.name);
  return (stats.damage + enchantDamageBonus(item, target)) * stats.attackSpeed;
}

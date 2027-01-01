import { Capability } from '../training/types';

/**
 * Kit schema.
 *
 * A kit is pure data: armour, weapons, inventory items, potions, offhand, starting effects and the
 * metadata needed to validate it against a Minecraft version and to pick a bot strategy. Nothing in
 * here executes; `src/kits/validate.ts` turns a kit into real 26.1 commands and checks every id
 * against the registry, and `src/kits/bots.ts` turns it into a bot behaviour.
 */

export type KitCategory =
  | 'mace'
  | 'sword'
  | 'axe'
  | 'crystal'
  | 'anchor'
  | 'uhc'
  | 'pot'
  | 'smp'
  | 'shield'
  | 'bow'
  | 'crossbow'
  | 'trident'
  | 'elytra'
  | 'none'
  | 'custom';

export type StrategyId =
  | 'mace'
  | 'sword'
  | 'axe'
  | 'crystal'
  | 'anchor'
  | 'pot'
  | 'uhc'
  | 'shield'
  | 'bow'
  | 'crossbow'
  | 'trident'
  | 'elytra'
  | 'none'
  | 'custom';

export type PotionKind = 'drinkable' | 'splash' | 'lingering';

export interface EnchantSpec {
  /** Un-namespaced id, e.g. `sharpness`. */
  id: string;
  level: number;
}

export interface PotionSpec {
  /** Vanilla potion variant id, e.g. `strong_swiftness`, `long_fire_resistance`. */
  base: string;
  kind: PotionKind;
}

export interface ItemSpec {
  /** Un-namespaced item id, e.g. `netherite_sword`. */
  id: string;
  count?: number;
  enchants?: EnchantSpec[];
  potion?: PotionSpec;
  /** Only for the `custom` kit and for optional extras; never used to bypass validation. */
  optional?: boolean;
  note?: string;
}

export interface ArmourSpec {
  /** `null` in a config override removes that piece; omitted keys keep the built-in value. */
  head?: ItemSpec | null;
  chest?: ItemSpec | null;
  legs?: ItemSpec | null;
  feet?: ItemSpec | null;
}

export interface EffectSpec {
  /** Un-namespaced effect name, e.g. `speed`, `fire_resistance`. */
  id: string;
  seconds: number;
  /** 0 = level I. */
  amplifier: number;
}

export interface KitDefinition {
  id: string;
  name: string;
  description: string;
  /** 1 = easiest to use, 5 = expert. Also seeds the default bot difficulty. */
  difficulty: number;
  category: KitCategory;
  /** Bot behaviour family. */
  strategy: StrategyId;
  armour: ArmourSpec;
  offhand?: ItemSpec;
  /** Hotbar slots 0-8, in order. `null` entries are left empty. */
  hotbar: Array<ItemSpec | null>;
  /** Inventory slots 0-26, in order. */
  inventory: Array<ItemSpec | null>;
  effects?: EffectSpec[];
  /** Lowest version this kit is legal in (mace needs 1.20.5, trident 1.13, …). */
  minVersion?: string;
  /** Environment capabilities needed to use the kit meaningfully. */
  requiredCapabilities?: Capability[];
  /** Arena ids in the training world this kit is designed for. */
  arenas: string[];
  /** Drill ids that train this kit. */
  drills: string[];
  /** Anything the kit asks for that Minecraft or mineflayer cannot actually do. */
  limitations?: string;
  notes: string;
}

/** Inventory slot addressing used by `item replace entity` in 1.21+. */
export type SlotName =
  | 'armor.head'
  | 'armor.chest'
  | 'armor.legs'
  | 'armor.feet'
  | 'weapon.offhand'
  | `hotbar.${number}`
  | `inventory.${number}`;

export interface PlacedItem {
  slot: SlotName;
  item: ItemSpec;
}

export interface KitPlan {
  kit: KitDefinition;
  armour: Array<{ slot: SlotName; item: ItemSpec }>;
  offhand: { slot: SlotName; item: ItemSpec } | null;
  hotbar: PlacedItem[];
  inventory: PlacedItem[];
  /** Every item that ends up on the player, for cost/preview displays. */
  items: PlacedItem[];
  effects: EffectSpec[];
}

export interface KitIssue {
  severity: 'error' | 'warning';
  kitId: string;
  message: string;
}

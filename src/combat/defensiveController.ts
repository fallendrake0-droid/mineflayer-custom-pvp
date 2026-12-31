import type { DefensiveConfig } from './config';
import { DEFAULT_PVP_CONFIG } from './config';
import {
  DefenseAction,
  DefenseInput,
  armorPoints,
  decideDefense,
  isFood,
} from './defensive';
import type { ItemLike } from './weaponStats';

/** Convenience wrapper around {@link decideDefense} for call sites that already have a config. */
export function defend(input: DefenseInput, config: DefensiveConfig): DefenseAction {
  return decideDefense(input, config);
}

interface InventoryBotLike {
  inventory?: { slots?: Array<ItemLike | null | undefined>; items?: () => Array<ItemLike | null | undefined> };
  getEquipmentDestSlot?: (destination: string) => number;
  util?: { inv?: { getAllItems?: () => Array<ItemLike | null | undefined> } };
}

const ARMOR_DESTINATIONS = ['head', 'torso', 'legs', 'feet'] as const;
const ARMOR_FALLBACK_SLOTS = [5, 6, 7, 8];

/**
 * Holds the defensive configuration and reads armour/food state from a bot.
 *
 * Kept separate from {@link decideDefense} so the decision logic stays pure and testable.
 */
export class DefensiveController {
  private config: DefensiveConfig;

  constructor(config: Partial<DefensiveConfig> = {}) {
    this.config = { ...DEFAULT_PVP_CONFIG.defense, ...config };
  }

  getConfig(): DefensiveConfig {
    return { ...this.config };
  }

  setConfig(patch: Partial<DefensiveConfig>): void {
    this.config = { ...this.config, ...patch };
    this.config.retreatHealth = Math.min(20, Math.max(0, this.config.retreatHealth));
    this.config.eatBelowFood = Math.min(20, Math.max(0, Math.round(this.config.eatBelowFood)));
    this.config.disengageDistance = Math.max(4, this.config.disengageDistance);
  }

  /** Armour points (0-20) of the bot's currently equipped armour. */
  getArmorPoints(bot: InventoryBotLike): number {
    const slots = bot.inventory?.slots;
    if (!Array.isArray(slots)) return 0;
    const equipment: Array<ItemLike | null | undefined> = [];
    for (let i = 0; i < ARMOR_DESTINATIONS.length; i++) {
      let slot = ARMOR_FALLBACK_SLOTS[i];
      try {
        const resolved = bot.getEquipmentDestSlot?.(ARMOR_DESTINATIONS[i]);
        if (typeof resolved === 'number') slot = resolved;
      } catch {
        /* ignore */
      }
      equipment.push(slots[slot] ?? null);
    }
    return armorPoints(equipment);
  }

  /** First edible item the bot carries. */
  findFood(bot: InventoryBotLike): ItemLike | null {
    const items = bot.util?.inv?.getAllItems?.() ?? bot.inventory?.items?.() ?? [];
    for (const item of items) {
      if (item && isFood(item)) return item;
    }
    return null;
  }

  hasFood(bot: InventoryBotLike): boolean {
    return this.findFood(bot) !== null;
  }

  /** Decide the defensive action for this tick. */
  decide(input: DefenseInput): DefenseAction {
    return decideDefense(input, this.config);
  }
}

import { ItemLike } from './weaponStats';

/**
 * Thin, defensive wrapper around mineflayer's inventory API.
 *
 * The previous implementation called `bot.util.inv.*` unconditionally, so a bot that
 * failed to load `@nxg-org/mineflayer-util-plugin` (or a unit test with a stub bot) would
 * throw deep inside combat code. Everything here degrades to plain mineflayer calls.
 */
export interface InventoryBotLike {
  heldItem?: ItemLike | null;
  inventory?: {
    slots?: Array<ItemLike | null | undefined>;
    items?: () => Array<ItemLike | null | undefined>;
  };
  util?: {
    inv?: {
      getAllItems?: () => Array<ItemLike | null | undefined>;
      customEquip?: (item: ItemLike, destination: string) => Promise<boolean>;
    };
  };
  getEquipmentDestSlot?: (destination: string) => number;
  equip?: (item: ItemLike, destination: string) => Promise<unknown>;
}

export interface CombatInventory {
  /** Item currently in the main hand, if any. */
  getHandItem(): ItemLike | null;
  /** Item currently in the off-hand, if any. */
  getOffHandItem(): ItemLike | null;
  /** Every item the bot carries (inventory + armour + off-hand), deduplicated by slot. */
  getAllItems(): ItemLike[];
  /** Equip an item into the main hand. Resolves to whether the item is now held. */
  equip(item: ItemLike): Promise<boolean>;
}

export function createInventory(bot: InventoryBotLike): CombatInventory {
  const slotIndex = (destination: 'hand' | 'off-hand'): number => {
    try {
      const slot = bot.getEquipmentDestSlot?.(destination);
      if (typeof slot === 'number') return slot;
    } catch {
      /* ignore - older mineflayer without getEquipmentDestSlot */
    }
    return destination === 'hand' ? 36 : 45;
  };

  const handSlot = () => slotIndex('hand');
  const offHandSlot = () => slotIndex('off-hand');

  const allItems = (): ItemLike[] => {
    const collected: Array<ItemLike | null | undefined> = [];
    try {
      const viaUtil = bot.util?.inv?.getAllItems?.();
      if (Array.isArray(viaUtil)) collected.push(...viaUtil);
    } catch {
      /* ignore */
    }
    if (collected.length === 0) {
      try {
        const slots = bot.inventory?.slots;
        if (Array.isArray(slots)) collected.push(...slots);
      } catch {
        /* ignore */
      }
    }
    if (collected.length === 0) {
      try {
        collected.push(...(bot.inventory?.items?.() ?? []));
      } catch {
        /* ignore */
      }
    }
    const seen = new Set<string>();
    const result: ItemLike[] = [];
    for (const item of collected) {
      if (!item || !item.name) continue;
      const key = itemKey(item);
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(item);
    }
    return result;
  };

  return {
    getHandItem(): ItemLike | null {
      try {
        const slot = bot.inventory?.slots?.[handSlot()];
        if (slot) return slot;
      } catch {
        /* ignore */
      }
      return bot.heldItem ?? null;
    },
    getOffHandItem(): ItemLike | null {
      try {
        return bot.inventory?.slots?.[offHandSlot()] ?? null;
      } catch {
        return null;
      }
    },
    getAllItems: allItems,
    async equip(item: ItemLike): Promise<boolean> {
      if (this.getHandItem()?.name === item.name) return true;
      try {
        const viaUtil = bot.util?.inv?.customEquip;
        if (viaUtil) return await viaUtil(item, 'hand');
        if (bot.equip) {
          await bot.equip(item as never, 'hand');
          return true;
        }
      } catch {
        return false;
      }
      return false;
    },
  };
}

function itemKey(item: ItemLike): string {
  const slot = (item as { slot?: number }).slot;
  if (typeof slot === 'number') return `slot:${slot}`;
  const enchants = item.enchants?.map((e) => `${e.name}:${e.lvl}`).join('|') ?? '';
  return `${item.name}:${item.durabilityUsed ?? 0}:${enchants}`;
}

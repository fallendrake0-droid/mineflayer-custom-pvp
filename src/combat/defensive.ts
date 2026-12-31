/**
 * Defensive decision making: retreat, eat, shield and disengage.
 *
 * All decisions are pure functions over a snapshot so they can be tested without a bot.
 */

import type { DefensiveConfig } from './config';
import type { ItemLike } from './weaponStats';
import { damagePerSecondWithEnchants } from './weaponStats';

/** Armour points per slot. Values from the Minecraft Wiki armour table. */
const ARMOR_POINTS: Readonly<Record<string, [helmet: number, chest: number, legs: number, boots: number]>> = Object.freeze({
  leather: [1, 3, 2, 1],
  golden: [2, 5, 3, 1],
  chainmail: [2, 5, 4, 1],
  iron: [2, 6, 5, 2],
  diamond: [3, 8, 6, 3],
  netherite: [3, 8, 6, 3],
  turtle_helmet: [2, 0, 0, 0],
});

const ARMOR_SLOT_NAMES: ReadonlyArray<keyof { helmet: 0; chest: 1; legs: 2; boots: 3 }> = ['helmet', 'chest', 'legs', 'boots'];
const ARMOR_SLOT_SUFFIX: Readonly<Record<string, string>> = {
  helmet: 'helmet',
  chest: 'chestplate',
  legs: 'leggings',
  boots: 'boots',
};

/**
 * Total armour points (0-20) for a set of equipped items.
 * `items` is a 4-element array ordered helmet, chestplate, leggings, boots.
 */
export function armorPoints(items: ReadonlyArray<ItemLike | null | undefined>): number {
  let total = 0;
  for (let slot = 0; slot < ARMOR_SLOT_NAMES.length; slot++) {
    const item = items[slot];
    if (!item?.name) continue;
    if (item.name === 'turtle_helmet') {
      total += ARMOR_POINTS.turtle_helmet[0];
      continue;
    }
    const suffix = ARMOR_SLOT_SUFFIX[ARMOR_SLOT_NAMES[slot]];
    if (!item.name.endsWith(suffix)) continue;
    const material = item.name.slice(0, item.name.length - suffix.length - 1);
    const points = ARMOR_POINTS[material];
    if (points) total += points[slot];
  }
  return Math.min(20, total);
}

/**
 * Approximate fraction of incoming melee damage absorbed by armour.
 * Vanilla's formula also depends on armour toughness and hit damage; this is a conservative
 * approximation used only for threat assessment (never for reported damage values).
 */
export function armorDamageReduction(points: number): number {
  return Math.min(0.8, Math.max(0, points) * 0.04);
}

export interface DefenseInput {
  /** Bot health in half-hearts (0-20). */
  health: number;
  /** Food level (0-20). */
  food: number;
  /** Armour points (0-20). */
  armor: number;
  /** Distance to the current opponent in blocks. */
  targetDistance: number;
  /** Opponent forward-set damage per second (0 when unknown). */
  targetDps: number;
  hasFood: boolean;
  hasShield: boolean;
  /** The off-hand shield is currently raised. */
  shieldRaised: boolean;
  /** The bot is in lava, on fire, or over the void. */
  inDangerousTerrain: boolean;
  /** Ticks since the bot last took damage (used to find safe eating windows). */
  ticksSinceHurt: number;
}

export type DefenseAction =
  | 'none'
  | 'retreat'
  | 'disengage'
  | 'eat'
  | 'raise_shield'
  | 'lower_shield'
  | 'escape_terrain';

/** Rough 0-1 threat level of the opponent, weighted by the bot's own protection. */
export function assessThreat(input: Pick<DefenseInput, 'targetDps' | 'targetDistance' | 'armor' | 'health'>): number {
  const effectiveDps = Math.max(0, input.targetDps) * (1 - armorDamageReduction(input.armor));
  const proximity = Math.max(0, 1 - input.targetDistance / 12);
  const vulnerability = 1 - Math.min(1, Math.max(0, input.health) / 20);
  return Math.min(1, (effectiveDps / 12) * 0.6 + proximity * 0.25 + vulnerability * 0.15);
}

/**
 * Decide the single most important defensive action for this tick.
 *
 * Priority: escape terrain > disengage > retreat > eat > shield.
 */
export function decideDefense(input: DefenseInput, config: DefensiveConfig): DefenseAction {
  if (!config.enabled) return 'none';

  if (input.inDangerousTerrain) return 'escape_terrain';

  if (input.targetDistance > config.disengageDistance) {
    return input.targetDistance > config.disengageDistance * 1.25 ? 'disengage' : 'retreat';
  }

  if (input.health > 0 && input.health <= config.retreatHealth) {
    return 'retreat';
  }

  if (
    config.eatBelowFood >= 0 &&
    input.food < config.eatBelowFood &&
    input.hasFood &&
    (input.targetDistance > 8 || input.ticksSinceHurt > 40)
  ) {
    return 'eat';
  }

  if (config.useShield && input.hasShield) {
    return input.shieldRaised ? 'lower_shield' : 'raise_shield';
  }

  return 'none';
}

/** Whether eating is worth starting right now (food missing and no immediate threat). */
export function shouldEat(input: DefenseInput, config: DefensiveConfig): boolean {
  return decideDefense(input, config) === 'eat';
}

/** Enemies ranked by the damage they could deal to the bot, for threat-based targeting. */
export function rankByThreat(
  enemies: ReadonlyArray<{ id: number; heldItem?: ItemLike | null; distance: number }>
): Array<{ id: number; threat: number; distance: number }> {
  return enemies
    .map((enemy) => {
      const dps = enemy.heldItem ? damagePerSecondWithEnchants(enemy.heldItem) : 1;
      const proximity = Math.max(0, 1 - enemy.distance / 12);
      return { id: enemy.id, threat: dps * 0.7 + proximity * 6, distance: enemy.distance };
    })
    .sort((a, b) => b.threat - a.threat);
}

/** Items that can be eaten (used by the defensive controller to decide whether to try). */
export function isFood(item: ItemLike | null | undefined): boolean {
  if (!item?.name) return false;
  return (
    item.name.endsWith('_apple') ||
    item.name === 'apple' ||
    item.name === 'bread' ||
    item.name === 'carrot' ||
    item.name === 'golden_carrot' ||
    item.name === 'baked_potato' ||
    item.name === 'potato' ||
    item.name === 'beetroot' ||
    item.name === 'beetroot_soup' ||
    item.name === 'mushroom_stew' ||
    item.name === 'rabbit_stew' ||
    item.name === 'suspicious_stew' ||
    item.name === 'cooked_beef' ||
    item.name === 'cooked_porkchop' ||
    item.name === 'cooked_mutton' ||
    item.name === 'cooked_chicken' ||
    item.name === 'cooked_rabbit' ||
    item.name === 'cooked_salmon' ||
    item.name === 'cooked_cod' ||
    item.name === 'beef' ||
    item.name === 'porkchop' ||
    item.name === 'mutton' ||
    item.name === 'chicken' ||
    item.name === 'rabbit' ||
    item.name === 'salmon' ||
    item.name === 'cod' ||
    item.name === 'tropical_fish' ||
    item.name === 'cookie' ||
    item.name === 'melon_slice' ||
    item.name === 'sweet_berries' ||
    item.name === 'glow_berries' ||
    item.name === 'dried_kelp' ||
    item.name === 'honey_bottle'
  );
}

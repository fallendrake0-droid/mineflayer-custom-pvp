import { hasEffect, hasEnchantment, hasItem, registries, snakeCase } from '../world/version';
import { KITS, listKits, resolveKitId } from './catalog';
import { ItemSpec, KitDefinition, KitIssue, KitPlan, PlacedItem, SlotName } from './types';

/**
 * Kit validation and command generation.
 *
 * Everything here is checked against the *installed* Minecraft data for 26.1: item ids, enchantments,
 * stack sizes, potion variants and effect names. The generated commands use 1.21+ item components
 * (`enchantments={levels:{…}}`, `potion_contents={potion:…}`) and 1.21+ slot names
 * (`armor.head`, `weapon.offhand`, `hotbar.N`, `inventory.N`).
 */

/**
 * Vanilla potion variants for 26.1.
 *
 * `minecraft-data` does not ship a potion registry (verified: no `potionsByName` for 26.1), so the
 * list is kept here instead of silently accepting any string.
 */
export const POTION_BASES: readonly string[] = Object.freeze([
  'water',
  'mundane',
  'thick',
  'awkward',
  'night_vision',
  'long_night_vision',
  'invisibility',
  'long_invisibility',
  'leaping',
  'long_leaping',
  'strong_leaping',
  'fire_resistance',
  'long_fire_resistance',
  'swiftness',
  'long_swiftness',
  'strong_swiftness',
  'slowness',
  'long_slowness',
  'strong_slowness',
  'turtle_master',
  'long_turtle_master',
  'strong_turtle_master',
  'water_breathing',
  'long_water_breathing',
  'healing',
  'strong_healing',
  'harming',
  'strong_harming',
  'poison',
  'long_poison',
  'strong_poison',
  'regeneration',
  'long_regeneration',
  'strong_regeneration',
  'strength',
  'long_strength',
  'strong_strength',
  'weakness',
  'long_weakness',
  'luck',
  'slow_falling',
  'long_slow_falling',
  'wind_charged',
  'weaving',
  'oozing',
  'infested',
]);

const ARMOUR_SLOT_PATTERNS: Record<'head' | 'chest' | 'legs' | 'feet', RegExp> = {
  head: /(_helmet|_skull|_head|turtle_helmet|carved_pumpkin)$/,
  chest: /(_chestplate|_tunic|elytra)$/,
  legs: /(_leggings|_pants)$/,
  feet: /_boots$/,
};

/**
 * Arena ids from the map layout.
 *
 * Loaded lazily: `src/world/academy.ts` also imports the kit catalogue (to build the kit hub), so a
 * top-level import here would create a cycle that leaves `SITES` undefined at module init.
 */
function knownDrillIds(): string[] {
  const { listDrills } = require('../training/drills') as { listDrills: () => Array<{ id: string }> };
  return listDrills().map((drill) => drill.id);
}

function knownArenaIds(): string[] {
  const { SITES } = require('../world/academy') as { SITES: Array<{ id: string }> };
  return SITES.map((site) => site.id);
}

export function compareVersions(a: string, b: string): number {
  const parse = (value: string): number[] => value.split(/[.-]/).map((part) => Number.parseInt(part, 10) || 0);
  const left = parse(a);
  const right = parse(b);
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0);
    if (diff !== 0) return diff < 0 ? -1 : 1;
  }
  return 0;
}

/** Stack size from the real 26.1 item registry. */
export function stackSize(id: string): number {
  const item = registries().itemsByName[id] as unknown as { stackSize?: number } | undefined;
  return typeof item?.stackSize === 'number' ? item.stackSize : 64;
}

function armourSlotFor(slot: 'head' | 'chest' | 'legs' | 'feet'): SlotName {
  return `armor.${slot}` as SlotName;
}

/** Validate one item spec in the context of where it is placed. */
export function validateItem(
  kitId: string,
  item: ItemSpec,
  where: 'armour-head' | 'armour-chest' | 'armour-legs' | 'armour-feet' | 'offhand' | 'slot'
): KitIssue[] {
  const issues: KitIssue[] = [];
  const push = (severity: KitIssue['severity'], message: string): void => {
    issues.push({ severity, kitId, message });
  };
  if (!hasItem(item.id)) push('error', `${item.id} is not an item in Minecraft 26.1`);
  const count = item.count ?? 1;
  if (!Number.isInteger(count) || count < 1) push('error', `${item.id}: count must be a positive integer`);
  if (count > stackSize(item.id)) push('error', `${item.id}: ${count} exceeds the stack size ${stackSize(item.id)}`);
  for (const enchant of item.enchants ?? []) {
    if (!hasEnchantment(enchant.id)) push('error', `${item.id}: unknown enchantment ${enchant.id}`);
    if (enchant.level < 1 || enchant.level > 255) push('error', `${item.id}: ${enchant.id} level out of range`);
  }
  if (item.potion) {
    if (!POTION_BASES.includes(item.potion.base)) {
      push('error', `${item.id}: unknown potion variant ${item.potion.base}`);
    }
    const expected =
      item.potion.kind === 'splash' ? 'splash_potion' : item.potion.kind === 'lingering' ? 'lingering_potion' : 'potion';
    if (item.id !== expected) push('error', `${item.id} cannot hold a ${item.potion.kind} potion (use ${expected})`);
  }
  if (where.startsWith('armour-')) {
    const slot = where.replace('armour-', '') as 'head' | 'chest' | 'legs' | 'feet';
    if (hasItem(item.id) && !ARMOUR_SLOT_PATTERNS[slot].test(item.id)) {
      push('error', `${item.id} is not valid armour for the ${slot} slot`);
    }
    if (count !== 1) push('error', `${item.id}: armour must be a single item`);
  }
  if (where === 'offhand' && hasItem(item.id) && /_helmet|_chestplate|_leggings|_boots$/.test(item.id)) {
    push('warning', `${item.id} is armour and will not do anything in the off-hand`);
  }
  return issues;
}

/** Validate a whole kit definition against the 26.1 registries and the map's arenas. */
export function validateKit(kit: KitDefinition): KitIssue[] {
  const issues: KitIssue[] = [];
  const push = (severity: KitIssue['severity'], message: string): void => {
    issues.push({ severity, kitId: kit.id, message });
  };
  if (!/^[a-zA-Z][a-zA-Z0-9]*$/.test(kit.id)) push('error', 'kit id must be alphanumeric');
  if (kit.difficulty < 1 || kit.difficulty > 5) push('error', 'difficulty must be 1-5');
  if (!kit.name || !kit.description) push('error', 'name and description are required');

  for (const [slot, item] of Object.entries(kit.armour)) {
    if (!item) continue;
    issues.push(...validateItem(kit.id, item, `armour-${slot}` as 'armour-head'));
  }
  if (kit.offhand) issues.push(...validateItem(kit.id, kit.offhand, 'offhand'));
  kit.hotbar.forEach((item) => {
    if (item) issues.push(...validateItem(kit.id, item, 'slot'));
  });
  kit.inventory.forEach((item) => {
    if (item) issues.push(...validateItem(kit.id, item, 'slot'));
  });

  const hotbarCount = kit.hotbar.filter(Boolean).length;
  if (hotbarCount > 9) push('error', 'hotbar can hold at most 9 stacks');
  const inventoryCount = kit.inventory.filter(Boolean).length;
  if (inventoryCount > 27) push('error', 'inventory can hold at most 27 stacks');

  for (const effect of kit.effects ?? []) {
    if (!hasEffect(effect.id)) push('error', `unknown effect ${effect.id}`);
    if (effect.seconds < 1) push('error', `effect ${effect.id}: duration must be at least 1 second`);
    if (effect.amplifier < 0 || effect.amplifier > 4) push('error', `effect ${effect.id}: amplifier out of range`);
  }

  const arenaIds = new Set(knownArenaIds());
  for (const arena of kit.arenas) {
    if (!arenaIds.has(arena)) push('error', `arena ${arena} does not exist in the training world`);
  }
  if (!kit.arenas.length) push('warning', 'kit lists no arena');
  const drillIds = new Set(knownDrillIds());
  for (const drill of kit.drills) {
    if (!drillIds.has(drill)) push('error', `drill ${drill} does not exist`);
  }
  if (kit.minVersion && compareVersions(kit.minVersion, '26.1') > 0) {
    push('error', `minVersion ${kit.minVersion} is newer than the target 26.1`);
  }

  // The strategy must be one the bot layer knows.
  const strategies = new Set([
    'mace',
    'sword',
    'axe',
    'crystal',
    'anchor',
    'pot',
    'uhc',
    'shield',
    'bow',
    'crossbow',
    'trident',
    'elytra',
    'none',
    'custom',
  ]);
  if (!strategies.has(kit.strategy)) push('error', `unknown strategy ${kit.strategy}`);

  // A weapon must exist for any kit that expects melee.
  const hasMelee = [kit.hotbar, kit.inventory]
    .flat()
    .some((item) => !!item && /(_sword|_axe|mace|trident)$/.test(item.id));
  if (kit.strategy !== 'custom' && kit.strategy !== 'bow' && kit.strategy !== 'crossbow' && !hasMelee) {
    push('error', 'kit has no melee weapon but its strategy expects one');
  }
  return issues;
}

/** Every kit, validated. */
export function validateCatalog(): KitIssue[] {
  return listKits().flatMap((kit) => validateKit(kit));
}

/**
 * Resolve a kit into concrete slot placement.
 *
 * Throws on a kit that does not fit instead of silently dropping the overflow: a plan is only ever
 * handed to a player when every item has a real slot.
 */
export function planKit(kit: KitDefinition): KitPlan {
  if (kit.hotbar.length > 9) throw new Error(`kit "${kit.id}" has ${kit.hotbar.length} hotbar entries (max 9)`);
  if (kit.inventory.length > 27) {
    throw new Error(`kit "${kit.id}" has ${kit.inventory.length} inventory entries (max 27)`);
  }
  const armour: Array<{ slot: SlotName; item: ItemSpec }> = [];
  for (const slot of ['head', 'chest', 'legs', 'feet'] as const) {
    const item = kit.armour[slot];
    if (item) armour.push({ slot: armourSlotFor(slot), item });
  }
  const hotbar: PlacedItem[] = [];
  kit.hotbar.forEach((item, index) => {
    if (item) hotbar.push({ slot: `hotbar.${index}`, item });
  });
  const inventory: PlacedItem[] = [];
  kit.inventory.forEach((item, index) => {
    if (item) inventory.push({ slot: `inventory.${index}`, item });
  });
  const offhand = kit.offhand ? { slot: 'weapon.offhand' as SlotName, item: kit.offhand } : null;
  return {
    kit,
    armour,
    offhand,
    hotbar,
    inventory,
    items: [...armour, ...(offhand ? [offhand] : []), ...hotbar, ...inventory],
    effects: kit.effects ?? [],
  };
}

/** Item components for 1.21+ commands (enchantments, potion contents). */
export function componentString(item: ItemSpec): string {
  const parts: string[] = [];
  // Since 1.21.5 the enchantment levels map lives directly in the component (no `levels` wrapper).
  if (item.enchants?.length) {
    const levels = item.enchants.map((enchant) => `"minecraft:${enchant.id}":${enchant.level}`).join(',');
    parts.push(`enchantments={${levels}}`);
  }
  if (item.potion) parts.push(`potion_contents={potion:"minecraft:${item.potion.base}"}`);
  return parts.length ? `[${parts.join(',')}]` : '';
}

/** `minecraft:netherite_sword[enchantments=…] 1` */
export function itemStackCommandPart(item: ItemSpec): string {
  return `minecraft:${item.id}${componentString(item)} ${item.count ?? 1}`;
}

/**
 * Commands that hand a kit to a player in 26.1.
 *
 * `clear` first so a kit is never applied on top of an old loadout, then `item replace` per slot
 * (deterministic placement, no inventory shuffling), then the starting effects.
 */
export function kitCommands(kitId: string, target = '@s'): string[] {
  const kit = KITS[resolveKitId(kitId) ?? kitId];
  if (!kit) throw new Error(`unknown kit "${kitId}"`);
  return kitCommandsFrom(kit, target);
}

/** Same as {@link kitCommands}, for a kit definition that did not come from the catalogue (config overrides). */
export function kitCommandsFrom(kit: KitDefinition, target = '@s'): string[] {
  const plan = planKit(kit);
  const errors = validateKit(kit).filter((issue) => issue.severity === 'error');
  if (errors.length) {
    throw new Error(`kit "${kit.id}" is invalid: ${errors.map((issue) => issue.message).join('; ')}`);
  }
  const commands = [`clear ${target}`];
  for (const entry of [...plan.armour, ...(plan.offhand ? [plan.offhand] : []), ...plan.hotbar, ...plan.inventory]) {
    commands.push(`item replace entity ${target} ${entry.slot} with ${itemStackCommandPart(entry.item)}`);
  }
  for (const effect of plan.effects) {
    commands.push(`effect give ${target} minecraft:${effect.id} ${effect.seconds} ${effect.amplifier} true`);
  }
  return commands;
}

/** Human summary of a kit, used by the dashboard and the world README. */
export function describeKit(kit: KitDefinition): {
  id: string;
  name: string;
  description: string;
  difficulty: number;
  category: string;
  armour: string[];
  offhand: string | null;
  hotbar: string[];
  inventory: string[];
  items: number;
  arenas: string[];
  drills: string[];
  limitations: string | null;
} {
  const plan = planKit(kit);
  const label = (item: ItemSpec): string => {
    const enchants = (item.enchants ?? []).map((enchant) => `${enchant.id} ${enchant.level}`).join(', ');
    const potion = item.potion ? ` (${item.potion.base})` : '';
    const count = (item.count ?? 1) > 1 ? ` x${item.count}` : '';
    return `${item.id}${count}${potion}${enchants ? ` [${enchants}]` : ''}`;
  };
  return {
    id: kit.id,
    name: kit.name,
    description: kit.description,
    difficulty: kit.difficulty,
    category: kit.category,
    armour: plan.armour.map((entry) => `${entry.slot}: ${label(entry.item)}`),
    offhand: plan.offhand ? label(plan.offhand.item) : null,
    hotbar: plan.hotbar.map((entry) => `${entry.slot}: ${label(entry.item)}`),
    inventory: plan.inventory.map((entry) => `${entry.slot}: ${label(entry.item)}`),
    items: plan.items.length,
    arenas: [...kit.arenas],
    drills: [...kit.drills],
    limitations: kit.limitations ?? null,
  };
}

/** Effects referenced by kits, normalised the way commands expect them. */
export function knownEffectIds(): string[] {
  return Object.keys(registries().effectsByName).map((name) => snakeCase(name));
}

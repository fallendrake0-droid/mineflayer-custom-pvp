import { EnchantSpec, ItemSpec, KitDefinition, PotionKind } from './types';

/**
 * The kit catalogue.
 *
 * Contents follow the reference inventories in the brief's screenshots (netherite mace totem kit,
 * diamond potion kit, crystal set, anchor set, UHC set, and so on), expressed only with items that
 * exist in Minecraft Java 26.1. Quantities are picked to fit 36 inventory slots + 4 armour slots and
 * are editable data, not code.
 */

const enc = (id: string, level: number): EnchantSpec => ({ id, level });
const it = (id: string, count = 1, extra: Partial<ItemSpec> = {}): ItemSpec => ({ id, count, ...extra });

/**
 * A potion item with its vanilla variant encoded the way 26.1 expects it (potion_contents).
 *
 * Potions stack to 1 in vanilla, so "a stack of splash strength" is really N separate slots; use
 * {@link potions} for that.
 */
const potion = (base: string, kind: PotionKind = 'splash'): ItemSpec => ({
  id: kind === 'splash' ? 'splash_potion' : kind === 'lingering' ? 'lingering_potion' : 'potion',
  count: 1,
  potion: { base, kind },
});

/** `count` potions, each in its own slot (stack size is 1). */
const potions = (base: string, kind: PotionKind, count: number): ItemSpec[] =>
  Array.from({ length: count }, () => potion(base, kind));

const ARMOUR_ENCHANTS = (protection: number): EnchantSpec[] => [
  enc('protection', protection),
  enc('unbreaking', 3),
  enc('mending', 1),
];

const NETHERITE_ARMOUR = (protection = 4): KitDefinition['armour'] => ({
  head: it('netherite_helmet', 1, { enchants: ARMOUR_ENCHANTS(protection) }),
  chest: it('netherite_chestplate', 1, { enchants: ARMOUR_ENCHANTS(protection) }),
  legs: it('netherite_leggings', 1, { enchants: ARMOUR_ENCHANTS(protection) }),
  feet: it('netherite_boots', 1, {
    enchants: [...ARMOUR_ENCHANTS(protection), enc('feather_falling', 4), enc('depth_strider', 3)],
  }),
});

const DIAMOND_ARMOUR = (protection = 4): KitDefinition['armour'] => ({
  head: it('diamond_helmet', 1, { enchants: ARMOUR_ENCHANTS(protection) }),
  chest: it('diamond_chestplate', 1, { enchants: ARMOUR_ENCHANTS(protection) }),
  legs: it('diamond_leggings', 1, { enchants: ARMOUR_ENCHANTS(protection) }),
  feet: it('diamond_boots', 1, {
    enchants: [...ARMOUR_ENCHANTS(protection), enc('feather_falling', 4), enc('depth_strider', 3)],
  }),
});

/** Fills the remaining hotbar/inventory slots from a flat list. */
function slots(entries: Array<ItemSpec | ItemSpec[] | null>, size: number): Array<ItemSpec | null> {
  const flat: Array<ItemSpec | null> = [];
  for (const entry of entries) {
    if (!entry) flat.push(null);
    else if (Array.isArray(entry)) flat.push(...entry);
    else flat.push(entry);
  }
  // Never truncate: an overflowing list is a validation error, not a silent item loss.
  const padded = flat.slice();
  while (padded.length < size) padded.push(null);
  return padded;
}

const TOOL_SET: ItemSpec[] = [
  it('diamond_pickaxe', 1, { enchants: [enc('efficiency', 5), enc('unbreaking', 3)] }),
  it('diamond_axe', 1, { enchants: [enc('efficiency', 4), enc('unbreaking', 3)] }),
];

const MACE_LIMIT =
  'Mace smash damage is modelled by the vanilla server from fall distance; the trainer measures the ' +
  'falling state and the hit, never a damage number it cannot see.';
const CRYSTAL_LIMIT =
  'Crystal and anchor damage depend on server-side explosion logic; the bot only places and detonates ' +
  'when the block underneath is legal, and calls are skipped when block placement is unavailable. ' +
  'Because the trainer never receives a reliable block-placement event from another player, there is no ' +
  'crystal-placement drill: practice is scored through the decision and crit drills instead.';
const ELYTRA_LIMIT =
  'The chest slot is occupied by the elytra, so no chestplate is worn; flight physics are a server ' +
  'concern and mineflayer cannot steer a gliding player precisely, so the elytra capability is off ' +
  'everywhere and the strategy reports it instead of faking a glide.';

export const KITS: Readonly<Record<string, KitDefinition>> = Object.freeze({
  netheriteMace: {
    id: 'netheriteMace',
    name: 'Netherite Mace',
    description: 'Full netherite, mace with density and breach, shield, totems, pearls, wind charges and a crossbow.',
    difficulty: 5,
    category: 'mace',
    strategy: 'mace',
    armour: NETHERITE_ARMOUR(4),
    offhand: it('shield', 1, { enchants: [enc('unbreaking', 3), enc('mending', 1)] }),
    hotbar: slots(
      [
        it('mace', 1, { enchants: [enc('density', 5), enc('breach', 4), enc('unbreaking', 3), enc('mending', 1)] }),
        it('wind_charge', 16),
        it('ender_pearl', 16),
        it('crossbow', 1, { enchants: [enc('quick_charge', 3), enc('multishot', 1), enc('unbreaking', 3)] }),
        it('firework_rocket', 64),
        it('golden_apple', 16),
        potion('strong_strength'),
        potion('strong_swiftness'),
        potion('strong_healing'),
      ],
      9
    ),
    inventory: slots(
      [
        it('totem_of_undying', 1),
        it('totem_of_undying', 1),
        it('obsidian', 64),
        it('ender_chest', 1),
        it('arrow', 64),
        it('enchanted_golden_apple', 2),
        ...TOOL_SET,
      ],
      27
    ),
    minVersion: '1.20.5',
    requiredCapabilities: ['melee', 'shields'],
    arenas: ['bot', 'advanced', 'final', 'combo'],
    drills: ['combo', 'crits', 'reaction', 'movement'],
    limitations: MACE_LIMIT,
    notes: 'The reference totem kit: the mace is for fall attacks, the crossbow for firework pressure.',
  },
  mace: {
    id: 'mace',
    name: 'Mace',
    description: 'Netherite armour with mace, wind charges and golden apples — pure vertical combat.',
    difficulty: 4,
    category: 'mace',
    strategy: 'mace',
    armour: NETHERITE_ARMOUR(4),
    hotbar: slots(
      [
        it('mace', 1, { enchants: [enc('density', 5), enc('wind_burst', 2), enc('unbreaking', 3), enc('mending', 1)] }),
        it('wind_charge', 32),
        it('ender_pearl', 16),
        it('golden_apple', 16),
        potion('strong_strength'),
      ],
      9
    ),
    inventory: slots([it('totem_of_undying', 1), it('totem_of_undying', 1), it('obsidian', 32), ...TOOL_SET], 27),
    minVersion: '1.20.5',
    requiredCapabilities: ['melee'],
    arenas: ['crits', 'advanced', 'bot'],
    drills: ['crits', 'combo', 'movement'],
    limitations: MACE_LIMIT,
    notes: 'Wind burst for re-engaging after a smash; no shield so every trade is a commitment.',
  },
  diamondSword: {
    id: 'diamondSword',
    name: 'Diamond Sword',
    description: 'Full diamond, sharpness V sword, totems and a stack of splash potions for pot PvP.',
    difficulty: 3,
    category: 'sword',
    strategy: 'sword',
    armour: DIAMOND_ARMOUR(4),
    offhand: it('shield', 1, { enchants: [enc('unbreaking', 3)] }),
    hotbar: slots(
      [
        it('diamond_sword', 1, { enchants: [enc('sharpness', 5), enc('unbreaking', 3), enc('mending', 1)] }),
        potion('strong_strength'),
        potion('strong_swiftness'),
        potion('long_fire_resistance'),
        it('golden_apple', 16),
        it('ender_pearl', 16),
        it('totem_of_undying', 1),
        potions('strong_healing', 'splash', 2),
      ],
      9
    ),
    inventory: slots(
      [
        it('totem_of_undying', 1),
        it('totem_of_undying', 1),
        it('cobweb', 16),
        potion('strong_strength'),
        potion('strong_swiftness'),
        potion('strong_healing'),
        it('obsidian', 32),
        it('ender_chest', 1),
        it('enchanted_golden_apple', 2),
        ...TOOL_SET,
      ],
      27
    ),
    requiredCapabilities: ['melee', 'shields'],
    arenas: ['aim', 'combo', 'bot', 'shieldbreak', 'final'],
    drills: ['aim', 'combo', 'spacing', 'crits'],
    notes: 'The pot PvP staple: splash strength/swiftness, fire resistance against crystal pressure.',
  },
  netheriteSword: {
    id: 'netheriteSword',
    name: 'Netherite Sword',
    description: 'Netherite armour and sword, shield, totems and pearls — the all-round duelist kit.',
    difficulty: 3,
    category: 'sword',
    strategy: 'sword',
    armour: NETHERITE_ARMOUR(4),
    offhand: it('shield', 1, { enchants: [enc('unbreaking', 3), enc('mending', 1)] }),
    hotbar: slots(
      [
        it('netherite_sword', 1, { enchants: [enc('sharpness', 5), enc('unbreaking', 3), enc('mending', 1)] }),
        it('golden_apple', 16),
        it('ender_pearl', 16),
        it('wind_charge', 8),
        it('totem_of_undying', 1),
        potion('strong_strength'),
        it('cobweb', 8),
        ...TOOL_SET,
      ],
      9
    ),
    inventory: slots(
      [it('totem_of_undying', 1), it('totem_of_undying', 1), it('obsidian', 32), it('ender_chest', 1)],
      27
    ),
    minVersion: '1.16',
    requiredCapabilities: ['melee', 'shields'],
    arenas: ['aim', 'combo', 'spacing', 'bot', 'final'],
    drills: ['aim', 'combo', 'spacing', 'movement'],
    notes: 'Balanced kit used by the advanced and exam arenas.',
  },
  netheriteAxe: {
    id: 'netheriteAxe',
    name: 'Netherite Axe',
    description: 'Axe pressure kit: netherite axe to disable shields, sword to punish the gap, shield to survive.',
    difficulty: 4,
    category: 'axe',
    strategy: 'axe',
    armour: NETHERITE_ARMOUR(4),
    offhand: it('shield', 1, { enchants: [enc('unbreaking', 3), enc('mending', 1)] }),
    hotbar: slots(
      [
        it('netherite_axe', 1, { enchants: [enc('sharpness', 5), enc('unbreaking', 3), enc('mending', 1)] }),
        it('netherite_sword', 1, { enchants: [enc('sharpness', 5), enc('unbreaking', 3)] }),
        it('golden_apple', 16),
        it('ender_pearl', 8),
        it('totem_of_undying', 1),
        potion('strong_strength'),
      ],
      9
    ),
    inventory: slots([it('totem_of_undying', 1), it('obsidian', 32), ...TOOL_SET], 27),
    minVersion: '1.16',
    requiredCapabilities: ['melee', 'shields'],
    arenas: ['shieldbreak', 'combo', 'bot'],
    drills: ['shieldBreak', 'combo', 'spacing', 'crits'],
    notes: 'The axe disables a shield for 100 ticks in 26.1; the sword follow-up is what the drill scores.',
  },
  crystal: {
    id: 'crystal',
    name: 'Crystal PvP',
    description: 'End crystals and obsidian, blast protection, totems and pearls for crystal PvP.',
    difficulty: 5,
    category: 'crystal',
    strategy: 'crystal',
    armour: {
      ...NETHERITE_ARMOUR(3),
      head: it('netherite_helmet', 1, {
        enchants: [enc('blast_protection', 4), enc('unbreaking', 3), enc('mending', 1)],
      }),
      feet: it('netherite_boots', 1, {
        enchants: [enc('blast_protection', 4), enc('feather_falling', 4), enc('unbreaking', 3), enc('mending', 1)],
      }),
    },
    offhand: it('totem_of_undying', 1),
    hotbar: slots(
      [
        it('end_crystal', 64),
        it('obsidian', 64),
        it('netherite_sword', 1, { enchants: [enc('sharpness', 5), enc('unbreaking', 3)] }),
        it('ender_pearl', 16),
        it('golden_apple', 16),
        it('respawn_anchor', 8),
        it('glowstone', 32),
        it('totem_of_undying', 1),
      ],
      9
    ),
    inventory: slots([it('totem_of_undying', 1), it('end_crystal', 64), it('obsidian', 64), ...TOOL_SET], 27),
    minVersion: '1.16',
    requiredCapabilities: ['melee', 'blocks'],
    arenas: ['bot', 'advanced'],
    drills: ['crits', 'decision'],
    limitations: CRYSTAL_LIMIT,
    notes: 'Blast protection everywhere; obsidian is the placement anchor for every crystal.',
  },
  anchor: {
    id: 'anchor',
    name: 'Anchor PvP',
    description: 'Respawn anchors charged with glowstone, blast protection and a sword for the follow-up.',
    difficulty: 5,
    category: 'anchor',
    strategy: 'anchor',
    armour: {
      ...NETHERITE_ARMOUR(3),
      head: it('netherite_helmet', 1, {
        enchants: [enc('blast_protection', 4), enc('unbreaking', 3), enc('mending', 1)],
      }),
      feet: it('netherite_boots', 1, {
        enchants: [enc('blast_protection', 4), enc('feather_falling', 4), enc('unbreaking', 3), enc('mending', 1)],
      }),
    },
    offhand: it('totem_of_undying', 1),
    hotbar: slots(
      [
        it('respawn_anchor', 8),
        it('glowstone', 64),
        it('netherite_sword', 1, { enchants: [enc('sharpness', 5), enc('unbreaking', 3)] }),
        it('ender_pearl', 16),
        it('golden_apple', 16),
        it('obsidian', 32),
        it('totem_of_undying', 1),
      ],
      9
    ),
    inventory: slots([it('totem_of_undying', 1), it('respawn_anchor', 8), it('glowstone', 64), ...TOOL_SET], 27),
    minVersion: '1.16',
    requiredCapabilities: ['melee', 'blocks'],
    arenas: ['bot', 'advanced'],
    drills: ['crits', 'decision'],
    limitations: CRYSTAL_LIMIT,
    notes: 'Anchor damage is charged by glowstone; over-charging (4 charges) kills the placer too.',
  },
  uhc: {
    id: 'uhc',
    name: 'UHC PvP',
    description: 'No regeneration: bow, sword, water bucket, blocks and a handful of golden apples.',
    difficulty: 4,
    category: 'uhc',
    strategy: 'uhc',
    armour: DIAMOND_ARMOUR(2),
    hotbar: slots(
      [
        it('diamond_sword', 1, { enchants: [enc('sharpness', 3), enc('unbreaking', 3)] }),
        it('bow', 1, { enchants: [enc('power', 3), enc('unbreaking', 3)] }),
        it('arrow', 64),
        it('golden_apple', 8),
        it('water_bucket', 1),
        it('cobblestone', 64),
        it('lava_bucket', 1),
        it('fishing_rod', 1),
      ],
      9
    ),
    inventory: slots([it('arrow', 64), it('cobblestone', 64), it('golden_apple', 4), it('golden_carrot', 16)], 27),
    requiredCapabilities: ['melee', 'arrows'],
    arenas: ['projectile', 'bot', 'clutch'],
    drills: ['projectile', 'hotbar', 'clutch', 'decision'],
    notes: 'Health does not regenerate on its own, so the apples are the resource the drill measures.',
  },
  pot: {
    id: 'pot',
    name: 'Pot PvP',
    description: 'Splash potion duel: strength, swiftness, healing, poison and pearls.',
    difficulty: 4,
    category: 'pot',
    strategy: 'pot',
    armour: DIAMOND_ARMOUR(4),
    offhand: it('shield', 1),
    hotbar: slots(
      [
        it('diamond_sword', 1, { enchants: [enc('sharpness', 5), enc('unbreaking', 3)] }),
        potions('strong_healing', 'splash', 2),
        potion('strong_strength'),
        potion('strong_swiftness'),
        potion('long_fire_resistance'),
        it('ender_pearl', 16),
        it('golden_apple', 16),
        it('totem_of_undying', 1),
      ],
      9
    ),
    inventory: slots(
      [
        it('totem_of_undying', 1),
        potions('strong_healing', 'splash', 2),
        potions('strong_strength', 'splash', 2),
        potions('strong_swiftness', 'splash', 2),
        potion('strong_poison'),
        it('obsidian', 32),
        it('cobweb', 16),
      ],
      27
    ),
    requiredCapabilities: ['melee', 'shields'],
    arenas: ['aim', 'combo', 'bot'],
    drills: ['hotbar', 'combo', 'aim'],
    notes: 'Splash healing also heals an opponent standing in it — the potion drill penalises that.',
  },
  smp: {
    id: 'smp',
    name: 'SMP PvP',
    description: 'Survival-server loadout: netherite, shield, totem, pearls, apples and utility blocks.',
    difficulty: 3,
    category: 'smp',
    strategy: 'shield',
    armour: NETHERITE_ARMOUR(4),
    offhand: it('shield', 1, { enchants: [enc('unbreaking', 3), enc('mending', 1)] }),
    hotbar: slots(
      [
        it('netherite_sword', 1, { enchants: [enc('sharpness', 5), enc('unbreaking', 3), enc('mending', 1)] }),
        it('golden_apple', 16),
        it('ender_pearl', 16),
        it('totem_of_undying', 1),
        it('water_bucket', 1),
        it('cobblestone', 64),
        it('bow', 1, { enchants: [enc('power', 4)] }),
        it('arrow', 32),
        it('lava_bucket', 1),
      ],
      9
    ),
    inventory: slots([it('totem_of_undying', 1), it('obsidian', 32), it('ender_chest', 1), ...TOOL_SET], 27),
    minVersion: '1.16',
    requiredCapabilities: ['melee', 'shields'],
    arenas: ['bot', 'advanced', 'clutch'],
    drills: ['shield', 'combo', 'projectile', 'clutch'],
    notes: 'The "normal server fight" kit: blocks, buckets and a shield matter more than raw damage.',
  },
  shield: {
    id: 'shield',
    name: 'Shield PvP',
    description: 'Shield-first kit for block timing, counterattacks and cooldown discipline.',
    difficulty: 2,
    category: 'shield',
    strategy: 'shield',
    armour: DIAMOND_ARMOUR(3),
    offhand: it('shield', 1, { enchants: [enc('unbreaking', 3)] }),
    hotbar: slots(
      [
        it('diamond_sword', 1, { enchants: [enc('sharpness', 4), enc('unbreaking', 3)] }),
        it('golden_apple', 8),
        it('ender_pearl', 8),
        it('cobblestone', 32),
      ],
      9
    ),
    inventory: slots([it('golden_carrot', 16)], 27),
    requiredCapabilities: ['melee', 'shields'],
    arenas: ['shield', 'shieldbreak', 'bot'],
    drills: ['shield', 'shieldBreak', 'spacing'],
    notes: 'Low damage on purpose: the drill is about blocking, not trading.',
  },
  bow: {
    id: 'bow',
    name: 'Bow PvP',
    description: 'Power V punch bow, arrows, a backup sword and enough apples to survive a rush.',
    difficulty: 3,
    category: 'bow',
    strategy: 'bow',
    armour: DIAMOND_ARMOUR(3),
    hotbar: slots(
      [
        it('bow', 1, { enchants: [enc('power', 5), enc('punch', 2), enc('flame', 1), enc('unbreaking', 3), enc('infinity', 1)] }),
        it('arrow', 1),
        it('diamond_sword', 1, { enchants: [enc('sharpness', 3)] }),
        it('golden_apple', 8),
        it('ender_pearl', 8),
      ],
      9
    ),
    inventory: slots([it('arrow', 64), it('cobblestone', 32)], 27),
    requiredCapabilities: ['arrows'],
    arenas: ['projectile', 'bot'],
    drills: ['projectile', 'spacing', 'movement'],
    notes: 'Infinity means one arrow is enough; the stacks are for drills that disable infinity.',
  },
  crossbow: {
    id: 'crossbow',
    name: 'Crossbow PvP',
    description: 'Quick-charge multishot crossbow with fireworks for area pressure and a sword backup.',
    difficulty: 4,
    category: 'crossbow',
    strategy: 'crossbow',
    armour: DIAMOND_ARMOUR(3),
    hotbar: slots(
      [
        it('crossbow', 1, { enchants: [enc('quick_charge', 3), enc('multishot', 1), enc('piercing', 4), enc('unbreaking', 3)] }),
        it('arrow', 64),
        it('firework_rocket', 32),
        it('diamond_sword', 1, { enchants: [enc('sharpness', 3)] }),
        it('golden_apple', 8),
      ],
      9
    ),
    inventory: slots([it('arrow', 64), it('cobblestone', 32), it('ender_pearl', 8)], 27),
    minVersion: '1.14',
    requiredCapabilities: ['arrows'],
    arenas: ['projectile', 'bot'],
    drills: ['projectile', 'hotbar', 'movement'],
    limitations: 'Multishot firework flight is client-visible only; the drill scores arrow hits it observes.',
    notes: 'Crossbows need reloading — hotbar swaps between shots are part of the practice.',
  },
  trident: {
    id: 'trident',
    name: 'Trident PvP',
    description: 'Impaling loyalty trident with a sword backup; riptide only works near water.',
    difficulty: 4,
    category: 'trident',
    strategy: 'trident',
    armour: DIAMOND_ARMOUR(3),
    offhand: it('shield', 1),
    hotbar: slots(
      [
        it('trident', 1, { enchants: [enc('impaling', 5), enc('loyalty', 3), enc('unbreaking', 3)] }),
        it('diamond_sword', 1, { enchants: [enc('sharpness', 4)] }),
        it('golden_apple', 8),
        it('ender_pearl', 8),
      ],
      9
    ),
    inventory: slots([it('cobblestone', 32)], 27),
    minVersion: '1.13',
    requiredCapabilities: ['melee', 'shields'],
    arenas: ['projectile', 'bot'],
    drills: ['projectile', 'spacing', 'combo'],
    limitations: 'Riptide needs rain or water and cannot be steered; the kit uses loyalty instead.',
    notes: 'Thrown tridents are slow — the drill measures the wind-up and the return.',
  },
  elytra: {
    id: 'elytra',
    name: 'Elytra PvP',
    description: 'Elytra flight with fireworks, helmet/legs/boots armour and a sword for dive attacks.',
    difficulty: 5,
    category: 'elytra',
    strategy: 'elytra',
    armour: {
      head: it('netherite_helmet', 1, { enchants: ARMOUR_ENCHANTS(3) }),
      chest: it('elytra', 1, { enchants: [enc('unbreaking', 3), enc('mending', 1)] }),
      legs: it('netherite_leggings', 1, { enchants: ARMOUR_ENCHANTS(3) }),
      feet: it('netherite_boots', 1, { enchants: [...ARMOUR_ENCHANTS(3), enc('feather_falling', 4)] }),
    },
    hotbar: slots(
      [
        it('netherite_sword', 1, { enchants: [enc('sharpness', 5)] }),
        it('firework_rocket', 64),
        it('ender_pearl', 16),
        it('golden_apple', 16),
        it('wind_charge', 16),
      ],
      9
    ),
    inventory: slots([it('totem_of_undying', 1), it('totem_of_undying', 1), it('firework_rocket', 64)], 27),
    minVersion: '1.9',
    requiredCapabilities: ['melee', 'elytra'],
    arenas: ['bot', 'advanced'],
    drills: ['movement', 'crits'],
    limitations: ELYTRA_LIMIT,
    notes: 'No chestplate: the elytra replaces it, so blast and arrow damage hurt much more.',
  },
  noArmour: {
    id: 'noArmour',
    name: 'No Armour PvP',
    description: 'Nothing but a sharpness V sword, pearls and apples — every hit counts.',
    difficulty: 5,
    category: 'none',
    strategy: 'sword',
    armour: {},
    hotbar: slots(
      [
        it('diamond_sword', 1, { enchants: [enc('sharpness', 5), enc('unbreaking', 3)] }),
        it('ender_pearl', 16),
        it('golden_apple', 16),
        it('cobblestone', 32),
      ],
      9
    ),
    inventory: slots([it('golden_carrot', 16)], 27),
    requiredCapabilities: ['melee'],
    arenas: ['combo', 'spacing', 'bot'],
    drills: ['crits', 'spacing', 'movement', 'combo'],
    notes: 'Glass-cannon kit: nothing absorbs a mistake, which makes spacing errors obvious.',
  },
  beginner: {
    id: 'beginner',
    name: 'Beginner',
    description: 'Iron armour, a gentle sword, a shield and food. The learning kit.',
    difficulty: 1,
    category: 'sword',
    strategy: 'sword',
    armour: {
      head: it('iron_helmet', 1, { enchants: [enc('protection', 1)] }),
      chest: it('iron_chestplate', 1, { enchants: [enc('protection', 1)] }),
      legs: it('iron_leggings', 1, { enchants: [enc('protection', 1)] }),
      feet: it('iron_boots', 1, { enchants: [enc('protection', 1)] }),
    },
    offhand: it('shield', 1),
    hotbar: slots([it('iron_sword', 1, { enchants: [enc('sharpness', 2)] }), it('bread', 8), it('golden_apple', 2)], 9),
    inventory: slots([it('stone_sword', 1)], 27),
    arenas: ['beginner', 'aim', 'spacing', 'clutch'],
    drills: ['aim', 'spacing', 'movement', 'shield'],
    notes: 'Iron-tier on purpose: fights last long enough to practise the basics.',
  },
  advanced: {
    id: 'advanced',
    name: 'Advanced',
    description: 'Full netherite with sword, axe, shield, totem, pearls, potions and blocks.',
    difficulty: 4,
    category: 'smp',
    strategy: 'shield',
    armour: NETHERITE_ARMOUR(4),
    offhand: it('shield', 1, { enchants: [enc('unbreaking', 3), enc('mending', 1)] }),
    hotbar: slots(
      [
        it('netherite_sword', 1, { enchants: [enc('sharpness', 5), enc('unbreaking', 3), enc('mending', 1)] }),
        it('netherite_axe', 1, { enchants: [enc('sharpness', 5), enc('unbreaking', 3)] }),
        it('golden_apple', 16),
        it('ender_pearl', 16),
        it('totem_of_undying', 1),
        potion('strong_strength'),
        potion('strong_swiftness'),
        it('obsidian', 32),
        it('cobblestone', 64),
      ],
      9
    ),
    inventory: slots([it('totem_of_undying', 1), it('enchanted_golden_apple', 2), ...TOOL_SET], 27),
    minVersion: '1.16',
    requiredCapabilities: ['melee', 'shields'],
    arenas: ['advanced', 'final', 'bot', 'hotbar'],
    drills: ['combo', 'shieldBreak', 'hotbar', 'decision', 'aim'],
    notes: 'Everything a real duel needs, no gimmick — used for the final exam.',
  },
  custom: {
    id: 'custom',
    name: 'Custom',
    description: 'Empty template: fill the slots from the kit configuration file, validated like any other kit.',
    difficulty: 3,
    category: 'custom',
    strategy: 'custom',
    armour: {},
    hotbar: slots([], 9),
    inventory: slots([], 27),
    arenas: ['bot'],
    drills: [],
    notes: 'Edit `kits.custom` in your config to build your own tournament kit; nothing is applied until it validates.',
  },
});

/** Old arena kit ids (from the first world release) mapped onto catalogue kits. */
export const KIT_ALIASES: Readonly<Record<string, string>> = Object.freeze({
  starter: 'beginner',
  sword: 'diamondSword',
  axe: 'netheriteAxe',
  full: 'advanced',
  exam: 'advanced',
  cart: 'smp',
  clutch: 'beginner',
});

/** Resolve an id or alias to a catalogue kit id. */
export function resolveKitId(id: string): string | null {
  if (KITS[id]) return id;
  const aliased = KIT_ALIASES[id];
  return aliased && KITS[aliased] ? aliased : null;
}

export function getKit(id: string): KitDefinition | null {
  const resolved = resolveKitId(id);
  return resolved ? KITS[resolved] : null;
}

export function listKits(): KitDefinition[] {
  return Object.values(KITS);
}

/** Kit shown for a drill, used by arena staging and the dashboard. */
export function kitForDrill(drillId: string): KitDefinition | null {
  const match = listKits().find((kit) => kit.drills.includes(drillId));
  return match ?? null;
}

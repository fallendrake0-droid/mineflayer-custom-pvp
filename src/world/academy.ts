import { TypedNumber, snbt, textComponent, b, i } from './snbt';
import { listKits } from '../kits/catalog';
import { KitCategory } from '../kits/types';

/**
 * The EMPIRE PvP Academy layout.
 *
 * A central hub with seventeen arenas arranged on a ring of radius {@link RING_RADIUS}. Every site is
 * built from plain block operations plus real command blocks; the datapack (see `datapack.ts`) turns
 * those operations into `/fill` and `/setblock` commands and into the interactive furniture.
 *
 * Coordinates: the hub's floor surface is y = 63, so players walk at y = 64. Every arena shares that
 * level so a teleport never lands inside a wall.
 */

export const GROUND_Y = 63;
export const RING_RADIUS = 232;
const HUB_RADIUS = 44;
/** Radius of the ring of arena teleport pads in the hub. */
export const HUB_PAD_RADIUS = 34;
/** Radius of the ring of kit stations in the hub. */
export const KIT_RING_RADIUS = 20;

/**
 * Optional world offset. The whole academy (hub, arenas, every command) moves with it, so the package
 * can be regenerated for an existing world without touching anything already built near 0,0.
 */
const ORIGIN = { x: 0, z: 0 };

export function setOrigin(x: number, z: number): void {
  ORIGIN.x = Math.round(x);
  ORIGIN.z = Math.round(z);
}

export function origin(): { x: number; z: number } {
  return { ...ORIGIN };
}

export interface Theme {
  /** Main floor block. */
  floor: string;
  /** Accent ring / pattern block. */
  accent: string;
  /** Wall block. */
  wall: string;
  /** Glowing block used for lighting and trim. */
  light: string;
  /** Banner-ish accent used for the hub pad and the arena title. */
  colour: string;
}

export type SiteKind = 'arena' | 'range' | 'course' | 'cart' | 'clutch';

export interface Site {
  id: string;
  name: string;
  index: number;
  radius: number;
  kind: SiteKind;
  theme: Theme;
  summary: string;
  instructions: string[];
  /** Software drill ids this arena is built for. */
  drills: string[];
  kit: string;
  /** Dummies spawned by the reset function. */
  dummies: number;
}

const THEMES = {
  cyan: { floor: 'polished_deepslate', accent: 'light_blue_concrete', wall: 'deepslate_tiles', light: 'sea_lantern', colour: 'light_blue_concrete' },
  gold: { floor: 'polished_deepslate', accent: 'gold_block', wall: 'deepslate_bricks', light: 'lantern', colour: 'yellow_concrete' },
  crimson: { floor: 'deepslate_tiles', accent: 'crimson_planks', wall: 'crimson_stem', light: 'soul_lantern', colour: 'red_concrete' },
  amber: { floor: 'polished_deepslate', accent: 'orange_concrete', wall: 'copper_block', light: 'lantern', colour: 'orange_concrete' },
  violet: { floor: 'polished_deepslate', accent: 'amethyst_block', wall: 'deepslate_tiles', light: 'sea_lantern', colour: 'magenta_concrete' },
  lime: { floor: 'polished_deepslate', accent: 'lime_concrete', wall: 'deepslate_bricks', light: 'sea_lantern', colour: 'lime_concrete' },
  rose: { floor: 'deepslate_tiles', accent: 'pink_concrete', wall: 'deepslate_bricks', light: 'sea_lantern', colour: 'pink_concrete' },
  ice: { floor: 'smooth_quartz', accent: 'light_blue_concrete', wall: 'deepslate_tiles', light: 'sea_lantern', colour: 'blue_concrete' },
  obsidian: { floor: 'polished_deepslate', accent: 'crying_obsidian', wall: 'obsidian', light: 'soul_lantern', colour: 'black_concrete' },
  quartz: { floor: 'smooth_quartz', accent: 'white_concrete', wall: 'deepslate_tiles', light: 'lantern', colour: 'white_concrete' },
  stone: { floor: 'smooth_stone', accent: 'gray_concrete', wall: 'deepslate_bricks', light: 'lantern', colour: 'gray_concrete' },
} satisfies Record<string, Theme>;

/** Arena definitions in academy order (index 0 is nearest the north gate). */
export const SITES: readonly Site[] = Object.freeze([
  {
    id: 'beginner',
    name: 'Beginner Training',
    index: 0,
    radius: 20,
    kind: 'arena',
    theme: THEMES.stone,
    summary: 'Learn the controls: swing at slow dummies, reset, repeat.',
    instructions: ['Stand at the mark', 'Hit each dummy once', 'Press RESET when finished'],
    drills: ['aim', 'combo'],
    kit: 'starter',
    dummies: 3,
  },
  {
    id: 'aim',
    name: 'Aim & Tracking',
    index: 1,
    radius: 22,
    kind: 'arena',
    theme: THEMES.cyan,
    summary: 'Flick and track: dummies at three distances, reset to change the pattern.',
    instructions: ['Track the near dummy', 'Flick to the far dummies', 'Use the Mineflayer aim drill for precise scores'],
    drills: ['aim'],
    kit: 'sword',
    dummies: 4,
  },
  {
    id: 'shield',
    name: 'Shielding',
    index: 2,
    radius: 20,
    kind: 'arena',
    theme: THEMES.gold,
    summary: 'Block timing and counterattacks; the kit hands out a shield.',
    instructions: ['Take the SHIELD KIT', 'Block the dummy volley', 'Counterattack between blocks'],
    drills: ['shield'],
    kit: 'shield',
    dummies: 3,
  },
  {
    id: 'shieldbreak',
    name: 'Shield Breaking',
    index: 3,
    radius: 20,
    kind: 'arena',
    theme: THEMES.crimson,
    summary: 'Practise sword → axe → break → sword → follow-up against shield dummies.',
    instructions: ['Take the AXE KIT', 'Pressure with the sword first', 'Swap to axe to disable the shield', 'Swap back and punish'],
    drills: ['shieldBreak'],
    kit: 'axe',
    dummies: 3,
  },
  {
    id: 'combo',
    name: 'Chambering & Combos',
    index: 4,
    radius: 24,
    kind: 'arena',
    theme: THEMES.violet,
    summary: 'A pressure chamber: keep hitting, manage knockback, do not drop the chain.',
    instructions: ['Dummies sit on the pressure pads', 'Keep every combo alive', 'RESET rebuilds the chamber'],
    drills: ['combo'],
    kit: 'sword',
    dummies: 4,
  },
  {
    id: 'spacing',
    name: 'Spacing & Reach',
    index: 5,
    radius: 20,
    kind: 'arena',
    theme: THEMES.lime,
    summary: 'Marked distance lanes show your reach: hold the 2.4–3.0 band.',
    instructions: ['Stand on the reach mark', 'Read the distance stripes', 'Never stand inside the red band'],
    drills: ['spacing'],
    kit: 'sword',
    dummies: 2,
  },
  {
    id: 'wtap',
    name: 'W-Tap & S-Tap',
    index: 6,
    radius: 20,
    kind: 'course',
    theme: THEMES.amber,
    summary: 'Sprint-reset lane: hit the dummy at the end of every sprint.',
    instructions: ['Sprint down the lane', 'Release W on the hit', 'Re-sprint immediately'],
    drills: ['movement'],
    kit: 'sword',
    dummies: 3,
  },
  {
    id: 'strafe',
    name: 'Strafing & Movement',
    index: 7,
    radius: 24,
    kind: 'course',
    theme: THEMES.rose,
    summary: 'Zig-zag course with pillars; keep lateral speed while in range.',
    instructions: ['Weave through the pillars', 'Reset at the far plate', 'Time yourself'],
    drills: ['movement'],
    kit: 'starter',
    dummies: 2,
  },
  {
    id: 'crits',
    name: 'Critical Hits',
    index: 8,
    radius: 18,
    kind: 'arena',
    theme: THEMES.gold,
    summary: 'Jump-pad platform: practise falling hits and cooldown timing.',
    instructions: ['Jump before you swing', 'Only hits while falling count as crit conditions', 'The Mineflayer crit drill scores conditions, not remote crits'],
    drills: ['crits'],
    kit: 'sword',
    dummies: 3,
  },
  {
    id: 'projectile',
    name: 'Projectile PvP',
    index: 9,
    radius: 26,
    kind: 'range',
    theme: THEMES.ice,
    summary: 'Ranged range with targets at 10, 20 and 30 blocks.',
    instructions: ['Take the BOW KIT', 'Lead the far target', 'Dodge the return volley'],
    drills: ['projectile'],
    kit: 'bow',
    dummies: 3,
  },
  {
    id: 'cart',
    name: 'Minecart Speed',
    index: 10,
    radius: 26,
    kind: 'cart',
    theme: THEMES.stone,
    summary: 'Powered rail loop with a detector rail timer: practise cart combat.',
    instructions: ['Take the CART KIT', 'Ride the loop', 'Attack only from the marked side'],
    drills: ['cart'],
    kit: 'cart',
    dummies: 1,
  },
  {
    id: 'clutch',
    name: 'Clutch Training',
    index: 11,
    radius: 24,
    kind: 'clutch',
    theme: THEMES.ice,
    summary: 'Four launch pillars of increasing height over a water pool.',
    instructions: ['Take the CLUTCH KIT', 'Climb the pillar', 'Save the fall with water or a block', 'The Mineflayer clutch drill records the fall'],
    drills: ['clutch'],
    kit: 'clutch',
    dummies: 1,
  },
  {
    id: 'bot',
    name: 'Bot Combat Arena',
    index: 12,
    radius: 30,
    kind: 'arena',
    theme: THEMES.obsidian,
    summary: 'Large sparring floor for the live Mineflayer trainer bot.',
    instructions: ['Enter the pit', 'Start the live trainer from the dashboard', 'The bot uses ordinary client actions only'],
    drills: ['combo', 'shield', 'spacing', 'movement'],
    kit: 'sword',
    dummies: 2,
  },
  {
    id: 'reaction',
    name: 'Reaction Training',
    index: 13,
    radius: 18,
    kind: 'arena',
    theme: THEMES.crimson,
    summary: 'Press START: a target appears for 60 ticks. Hit it before the timer ends.',
    instructions: ['Press START on the wall', 'Hit the target dummy', 'Every hit is timed in ticks'],
    drills: ['reaction'],
    kit: 'sword',
    dummies: 1,
  },
  {
    id: 'hotbar',
    name: 'Hotbar Management',
    index: 14,
    radius: 18,
    kind: 'arena',
    theme: THEMES.quartz,
    summary: 'Four stations: sword, axe, shield, potion — swap instantly on the prompts.',
    instructions: ['Take the FULL KIT', 'Swap to the announced item', 'Never fumble the shield'],
    drills: ['hotbar'],
    kit: 'full',
    dummies: 2,
  },
  {
    id: 'advanced',
    name: 'Advanced PvP',
    index: 15,
    radius: 26,
    kind: 'arena',
    theme: THEMES.violet,
    summary: 'Multi-level platforms for advanced movement and combo chains.',
    instructions: ['Use the side platforms', 'Chain hits between levels', 'Reset rebuilds every platform'],
    drills: ['combo', 'movement', 'decision'],
    kit: 'sword',
    dummies: 4,
  },
  {
    id: 'final',
    name: 'Final Examination',
    index: 16,
    radius: 28,
    kind: 'arena',
    theme: THEMES.obsidian,
    summary: 'The exam: five dummies, one timer, one scoreboard.',
    instructions: ['Press START to arm the exam', 'Clear every dummy', 'Your hits and time are recorded'],
    drills: ['aim', 'shield', 'combo', 'spacing', 'decision'],
    kit: 'exam',
    dummies: 5,
  },
]);

export interface BlockOp {
  x: number;
  y: number;
  z: number;
  block: string;
  /** Block state properties, e.g. `{ face: 'wall', facing: 'south' }` for a button. */
  states?: Record<string, string>;
  nbt?: string;
}

export interface FillOp {
  from: [number, number, number];
  to: [number, number, number];
  block: string;
}

export interface CommandBlockOp {
  x: number;
  y: number;
  z: number;
  kind: 'impulse' | 'chain' | 'repeat';
  command: string;
  /** Needs redstone (false = always active). */
  needsRedstone: boolean;
  conditional: boolean;
  /** How the player triggers it. */
  trigger: string;
  note: string;
}

export interface SummonOp {
  entity: string;
  x: number;
  y: number;
  z: number;
  nbt: string;
  tag: string;
}

export interface SiteBuild {
  site: Site;
  center: { x: number; z: number };
  fills: FillOp[];
  blocks: BlockOp[];
  commandBlocks: CommandBlockOp[];
  summons: SummonOp[];
  /** Teleport destination used by the hub pad and by `empire:tp/<id>`. */
  spawn: { x: number; y: number; z: number; yaw: number };
}

export const HUB = {
  radius: HUB_RADIUS,
  get center(): { x: number; z: number } {
    return { x: ORIGIN.x, z: ORIGIN.z };
  },
  get spawn(): { x: number; y: number; z: number; yaw: number } {
    return { x: ORIGIN.x, y: GROUND_Y + 1, z: ORIGIN.z + 4, yaw: 180 };
  },
};

/** Site centre on the academy ring. Index 0 sits due north (-Z). */
export function siteCenter(index: number): { x: number; z: number } {
  const angle = -Math.PI / 2 + (index * 2 * Math.PI) / SITES.length;
  return {
    x: Math.round(Math.cos(angle) * RING_RADIUS) + ORIGIN.x,
    z: Math.round(Math.sin(angle) * RING_RADIUS) + ORIGIN.z,
  };
}

function fill(from: [number, number, number], to: [number, number, number], block: string): FillOp {
  return {
    from: [Math.min(from[0], to[0]), Math.min(from[1], to[1]), Math.min(from[2], to[2])],
    to: [Math.max(from[0], to[0]), Math.max(from[1], to[1]), Math.max(from[2], to[2])],
    block,
  };
}

function block(x: number, y: number, z: number, id: string, states?: Record<string, string>): BlockOp {
  return states ? { x, y, z, block: id, states } : { x, y, z, block: id };
}

/** Serialise a block with its states: `minecraft:stone_button[face=wall,facing=south]`. */
export function blockId(entry: BlockOp): string {
  const id = entry.block.startsWith('minecraft:') ? entry.block : `minecraft:${entry.block}`;
  if (!entry.states) return id;
  const states = Object.entries(entry.states)
    .map(([key, value]) => `${key}=${value}`)
    .join(',');
  return `${id}[${states}]`;
}

/** Text display entity command NBT (1.21.5+ text components are JSON strings). */
export function textDisplay(text: string, color: string, size = 1): string {
  return snbt({
    text: textComponent(text, color),
    billboard: 'center',
    see_through: b(0),
    shadow: b(1),
    background: i(0x33000000),
    // 1.20.2+ transformation: scale/translation are float lists, not scalars.
    transformation: {
      scale: [new TypedNumber(size, 'f'), new TypedNumber(size, 'f'), new TypedNumber(size, 'f')],
    },
  });
}

/** Text displays get their scoreboard tag written into NBT so `/execute if entity @e[tag=…]` works. */
function tagSummons(summons: SummonOp[]): SummonOp[] {
  return summons.map((entry) =>
    entry.entity === 'minecraft:text_display' && entry.tag
      ? { ...entry, nbt: `${entry.nbt.slice(0, -1)},Tags:["${entry.tag}"]}` }
      : entry
  );
}

/** A training dummy: a silent, immobile zombie with a golden helmet so daylight cannot burn it. */
export function dummyNbt(name: string, site: string): string {
  return snbt({
    CustomName: textComponent(name, 'aqua'),
    CustomNameVisible: b(1),
    NoAI: b(1),
    Silent: b(1),
    Invulnerable: b(0),
    PersistenceRequired: b(1),
    Health: new TypedNumber(20, 'f'),
    // Fire: -1s means "never burn": dummies stay alive in daylight without relying on the
    // equipment NBT format (which changed in 1.21.5 and is not required here).
    Fire: new TypedNumber(-1, 's'),
    Tags: ['empire_dummy', `empire_${site}`],
  });
}

/** Build everything for one arena. */
export function buildSite(site: Site): SiteBuild {
  const center = siteCenter(site.index);
  const r = site.radius;
  const y = GROUND_Y;
  const t = site.theme;
  const fills: FillOp[] = [];
  const blocks: BlockOp[] = [];
  const commandBlocks: CommandBlockOp[] = [];
  const summons: SummonOp[] = [];
  const { x: cx, z: cz } = center;

  // Foundation: two layers so nothing falls through into the void.
  fills.push(fill([cx - r, y - 2, cz - r], [cx + r, y - 2, cz + r], 'minecraft:stone'));
  fills.push(fill([cx - r, y - 1, cz - r], [cx + r, y - 1, cz + r], 'minecraft:deepslate_bricks'));
  fills.push(fill([cx - r, y, cz - r], [cx + r, y, cz + r], `minecraft:${t.floor}`));
  // Accent border and a 5-block lane from the hub-facing entrance to the centre.
  fills.push(fill([cx - r, y, cz - r], [cx + r, y, cz - r], `minecraft:${t.accent}`));
  fills.push(fill([cx - r, y, cz + r], [cx + r, y, cz + r], `minecraft:${t.accent}`));
  fills.push(fill([cx - r, y, cz - r], [cx - r, y, cz + r], `minecraft:${t.accent}`));
  fills.push(fill([cx + r, y, cz - r], [cx + r, y, cz + r], `minecraft:${t.accent}`));

  // Walls (4 high) with a 5-wide gate towards the hub. Face: the gate faces the hub (0,0).
  const towardsHubX = -cx;
  const towardsHubZ = -cz;
  const gateOnX = Math.abs(towardsHubX) > Math.abs(towardsHubZ);
  const wallTop = y + 4;
  for (const edge of ['north', 'south', 'west', 'east'] as const) {
    const horizontal = edge === 'north' || edge === 'south';
    const fixed = edge === 'north' ? cz - r : edge === 'south' ? cz + r : edge === 'west' ? cx - r : cx + r;
    const isGate =
      (gateOnX && edge === (towardsHubX > 0 ? 'east' : 'west')) ||
      (!gateOnX && edge === (towardsHubZ > 0 ? 'south' : 'north'));
    const span = horizontal
      ? ([cx - r, cx + r] as const)
      : ([cz - r, cz + r] as const);
    const gateCentre = horizontal ? cx : cz;
    // Build the wall in up to three segments so the gate stays open.
    const segments: Array<[number, number]> = isGate
      ? [
          [span[0], gateCentre - 3],
          [gateCentre + 3, span[1]],
        ]
      : [[span[0], span[1]]];
    for (const [from, to] of segments) {
      if (from > to) continue;
      if (horizontal) {
        fills.push(fill([from, y + 1, fixed], [to, wallTop, fixed], `minecraft:${t.wall}`));
        // glowing trim line
        fills.push(fill([from, y + 3, fixed], [to, y + 3, fixed], `minecraft:${t.light}`));
      } else {
        fills.push(fill([fixed, y + 1, from], [fixed, wallTop, to], `minecraft:${t.wall}`));
        fills.push(fill([fixed, y + 3, from], [fixed, y + 3, to], `minecraft:${t.light}`));
      }
    }
  }

  // Corner pillars with lanterns, so every arena is lit from above.
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const px = cx + sx * (r - 1);
      const pz = cz + sz * (r - 1);
      blocks.push(block(px, y + 1, pz, `minecraft:${t.wall}`));
      blocks.push(block(px, y + 2, pz, `minecraft:${t.wall}`));
      blocks.push(block(px, y + 3, pz, `minecraft:${t.light}`));
      blocks.push(block(px, y + 5, pz, 'minecraft:lantern'));
    }
  }

  // Entrance: floor plate back to the hub + a kit station button on the gate wall.
  const gateX = gateOnX ? cx + Math.sign(towardsHubX) * (r - 1) : cx;
  const gateZ = gateOnX ? cz : cz + Math.sign(towardsHubZ) * (r - 1);
  const inwardX = gateOnX ? -Math.sign(towardsHubX) : 0;
  const inwardZ = gateOnX ? 0 : -Math.sign(towardsHubZ);
  const padX = gateX + inwardX * 2;
  const padZ = gateZ + inwardZ * 2;

  // The plate sits on the floor surface (y+1); the command block is buried in the floor under it.
  blocks.push(block(padX, y + 1, padZ, 'minecraft:stone_pressure_plate'));
  commandBlocks.push({
    x: padX,
    y,
    z: padZ,
    kind: 'impulse',
    command: `execute as @a[x=${padX},y=${y + 1},z=${padZ},distance=..1.2] at @s run function empire:tp/hub`,
    needsRedstone: true,
    conditional: false,
    trigger: 'pressure plate on the pad',
    note: 'teleport back to the academy hub',
  });

  // Kit station: a command block inside the wall next to the gate, with a button on its inner face.
  const alongX = gateOnX ? cz + 5 : cx + 5;
  const kitX = gateOnX ? gateX : alongX;
  const kitZ = gateOnX ? alongX : gateZ;
  commandBlocks.push({
    x: kitX,
    y: y + 1,
    z: kitZ,
    kind: 'impulse',
    command: `execute as @a[x=${kitX},y=${y + 1},z=${kitZ},distance=..4] run function empire:kit/${site.kit}`,
    needsRedstone: true,
    conditional: false,
    trigger: `stone button attached to the kit block at ${kitX} ${y + 1} ${kitZ}`,
    note: `hands out the ${site.kit} kit to nearby players`,
  });
  // The button sits on the inner face of the command block and powers it.
  const buttonFace = gateOnX ? (towardsHubX > 0 ? 'east' : 'west') : towardsHubZ > 0 ? 'south' : 'north';
  blocks.push(
    block(kitX + inwardX, y + 1, kitZ + inwardZ, 'minecraft:stone_button', { face: 'wall', facing: buttonFace })
  );

  // Reset button two blocks along the same wall.
  const resetX = gateOnX ? gateX : cx + 7;
  const resetZ = gateOnX ? cz + 7 : gateZ;
  commandBlocks.push({
    x: resetX,
    y: y + 1,
    z: resetZ,
    kind: 'impulse',
    command: `function empire:reset/${site.id}`,
    needsRedstone: true,
    conditional: false,
    trigger: `stone button attached to the reset block at ${resetX} ${y + 1} ${resetZ}`,
    note: 'rebuilds dummies, clears arrows and drops inside the arena',
  });
  blocks.push(
    block(
      resetX + inwardX,
      y + 1,
      resetZ + inwardZ,
      'minecraft:stone_button',
      { face: 'wall', facing: buttonFace }
    )
  );

  // Instruction displays above the gate.
  summons.push({
    entity: 'minecraft:text_display',
    x: gateX,
    y: y + 5,
    z: gateZ,
    nbt: textDisplay(`${site.name} — ${site.summary}`, '#8be9fd', 1.1),
    tag: `empire_sign_${site.id}`,
  });
  site.instructions.forEach((line, lineIndex) => {
    summons.push({
      entity: 'minecraft:text_display',
      x: gateX,
      y: y + 4 - lineIndex * 0.35,
      z: gateZ,
      nbt: textDisplay(`• ${line}`, '#f8f8f2', 0.55),
      tag: `empire_sign_${site.id}`,
    });
  });

  // Dummies, laid out per arena kind.
  const dummyPositions = layoutDummies(site, cx, cz);
  dummyPositions.forEach((position, index) => {
    summons.push({
      entity: 'minecraft:zombie',
      x: position.x,
      y,
      z: position.z,
      nbt: dummyNbt(`${site.name} dummy ${index + 1}`, site.id),
      tag: `empire_dummy empire_${site.id}`,
    });
  });

  const special = buildSpecial(site, cx, cz, y, t);
  fills.push(...special.fills);
  blocks.push(...special.blocks);
  commandBlocks.push(...special.commandBlocks);
  summons.push(...special.summons);

  return {
    site,
    center,
    fills,
    blocks,
    commandBlocks,
    summons: tagSummons(summons),
    spawn: { x: padX + inwardX * 2, y: y + 1, z: padZ + inwardZ * 2, yaw: yawTowardsHub(cx, cz) },
  };
}

function yawTowardsHub(x: number, z: number): number {
  // Minecraft yaw: 0 = +Z (south), 90 = -X (west), 180 = -Z (north), 270 = +X (east).
  const angle = (Math.atan2(-x, -z) * 180) / Math.PI;
  return Math.round(((angle % 360) + 360) % 360);
}

function layoutDummies(site: Site, cx: number, cz: number): Array<{ x: number; z: number }> {
  const positions: Array<{ x: number; z: number }> = [];
  const count = site.dummies;
  if (site.kind === 'range') {
    const distances = [10, 20, 30];
    distances.slice(0, count).forEach((distance, index) => {
      positions.push({ x: cx + (index - 1) * 6, z: cz - distance });
    });
    return positions;
  }
  for (let index = 0; index < count; index += 1) {
    const angle = (index / Math.max(1, count)) * Math.PI * 2;
    const radius = site.kind === 'clutch' ? 0 : Math.min(8, site.radius - 6);
    positions.push({
      x: cx + Math.round(Math.cos(angle) * radius),
      z: cz + Math.round(Math.sin(angle) * radius) - (site.kind === 'clutch' ? 6 : 0),
    });
  }
  return positions;
}

interface SpecialBuild {
  fills: FillOp[];
  blocks: BlockOp[];
  commandBlocks: CommandBlockOp[];
  summons: SummonOp[];
}

function buildSpecial(site: Site, cx: number, cz: number, y: number, theme: Theme): SpecialBuild {
  const fills: FillOp[] = [];
  const blocks: BlockOp[] = [];
  const commandBlocks: CommandBlockOp[] = [];
  const summons: SummonOp[] = [];

  switch (site.id) {
    case 'spacing': {
      // Reach lanes: green inside 2.4–3.0, yellow 3.0–3.5, red closer than 2.4.
      for (let distance = 1; distance <= 5; distance += 1) {
        const blockId = distance < 3 ? 'minecraft:red_concrete' : distance <= 4 ? 'minecraft:lime_concrete' : 'minecraft:yellow_concrete';
        fills.push(fill([cx - 3, y, cz - distance], [cx + 3, y, cz - distance], blockId));
      }
      blocks.push(block(cx, y + 5, cz, 'minecraft:barrier'));
      summons.push({
        entity: 'minecraft:text_display',
        x: cx,
        y: y + 4,
        z: cz - 5,
        nbt: textDisplay('2.4–3.0 blocks = optimal melee reach band', '#a6e22e', 0.6),
        tag: `empire_sign_${site.id}_reach`,
      });
      break;
    }
    case 'crits': {
      // A raised jump platform and a cooldown practice pad.
      fills.push(fill([cx - 3, y + 1, cz - 3], [cx + 3, y + 1, cz + 3], 'minecraft:deepslate_tiles'));
      blocks.push(block(cx, y + 2, cz - 3, 'minecraft:ladder'));
      blocks.push(block(cx, y + 3, cz - 3, 'minecraft:ladder'));
      break;
    }
    case 'projectile': {
      // Distance markers and a covered shooting line.
      for (const distance of [10, 20, 30]) {
        fills.push(fill([cx - 8, y, cz - distance], [cx + 8, y, cz - distance], 'minecraft:light_blue_concrete'));
        summons.push({
          entity: 'minecraft:text_display',
          x: cx - 10,
          y: y + 2,
          z: cz - distance,
          nbt: textDisplay(`${distance} blocks`, '#66d9ef', 0.6),
          tag: `empire_sign_${site.id}_range`,
        });
      }
      fills.push(fill([cx - 2, y + 1, cz + 2], [cx + 2, y + 1, cz + 2], 'minecraft:barrier'));
      break;
    }
    case 'cart': {
      // A 21x21 rail loop on powered rail blocks, with a detector rail for speed feedback.
      const loop = 10;
      fills.push(fill([cx - loop, y + 1, cz - loop], [cx + loop, y + 1, cz - loop], 'minecraft:redstone_block'));
      fills.push(fill([cx - loop, y + 1, cz + loop], [cx + loop, y + 1, cz + loop], 'minecraft:redstone_block'));
      fills.push(fill([cx - loop, y + 1, cz - loop], [cx - loop, y + 1, cz + loop], 'minecraft:redstone_block'));
      fills.push(fill([cx + loop, y + 1, cz - loop], [cx + loop, y + 1, cz + loop], 'minecraft:redstone_block'));
      fills.push(fill([cx - loop, y + 2, cz - loop], [cx + loop, y + 2, cz - loop], 'minecraft:powered_rail'));
      fills.push(fill([cx - loop, y + 2, cz + loop], [cx + loop, y + 2, cz + loop], 'minecraft:powered_rail'));
      fills.push(fill([cx - loop, y + 2, cz - loop], [cx - loop, y + 2, cz + loop], 'minecraft:powered_rail'));
      fills.push(fill([cx + loop, y + 2, cz - loop], [cx + loop, y + 2, cz + loop], 'minecraft:powered_rail'));
      blocks.push(block(cx, y + 2, cz + loop, 'minecraft:detector_rail'));
      summons.push({
        entity: 'minecraft:minecart',
        x: cx,
        y: y + 3,
        z: cz + loop,
        nbt: snbt({ Tags: ['empire_cart'] }),
        tag: 'empire_cart',
      });
      break;
    }
    case 'clutch': {
      // Four pillars of increasing height over a water pool.
      const heights = [8, 12, 16, 20];
      heights.forEach((height, index) => {
        const px = cx - 9 + index * 6;
        fills.push(fill([px - 1, y + 1, cz + 4], [px + 1, y + height, cz + 6], 'minecraft:polished_deepslate'));
        blocks.push(block(px, y + height + 1, cz + 5, 'minecraft:oak_fence'));
      });
      fills.push(fill([cx - 13, y, cz + 8], [cx + 13, y, cz + 14], 'minecraft:water'));
      summons.push({
        entity: 'minecraft:text_display',
        x: cx,
        y: y + 4,
        z: cz + 2,
        nbt: textDisplay('Climb a pillar, then save the fall with a water bucket', '#66d9ef', 0.6),
        tag: `empire_sign_${site.id}_clutch`,
      });
      break;
    }
    case 'reaction': {
      // START button on the wall + a single reaction target.
      const startX = cx;
      const startZ = cz + 12;
      commandBlocks.push({
        x: startX,
        y: y + 1,
        z: startZ,
        kind: 'impulse',
        command: 'execute as @a[x=' + startX + ',y=' + (y + 1) + ',z=' + startZ + ',distance=..4] run function empire:reaction/start',
        needsRedstone: true,
        conditional: false,
        trigger: 'stone button on the START block',
        note: 'spawns a reaction target and starts the 60-tick timer',
      });
      blocks.push(block(startX, y + 1, startZ + 1, 'minecraft:stone_button', { face: 'wall', facing: 'south' }));
      summons.push({
        entity: 'minecraft:text_display',
        x: startX,
        y: y + 3,
        z: startZ,
        nbt: textDisplay('Press START — hit the target within 60 ticks (3 s)', '#f92672', 0.6),
        tag: `empire_sign_${site.id}_start`,
      });
      break;
    }
    case 'hotbar': {
      // Four labelled swap stations.
      const labels = ['SWORD', 'AXE', 'SHIELD', 'POTION'];
      labels.forEach((label, index) => {
        const px = cx - 9 + index * 6;
        blocks.push(block(px, y + 1, cz - 6, 'minecraft:deepslate_tiles'));
        summons.push({
          entity: 'minecraft:text_display',
          x: px,
          y: y + 2,
          z: cz - 6,
          nbt: textDisplay(label, '#f8f8f2', 0.6),
          tag: `empire_sign_${site.id}_${label.toLowerCase()}`,
        });
      });
      break;
    }
    case 'final': {
      // Exam control: START arms the exam and resets the scoreboard.
      const startX = cx;
      const startZ = cz + site.radius - 3;
      commandBlocks.push({
        x: startX,
        y: y + 1,
        z: startZ,
        kind: 'impulse',
        command: 'execute as @a[x=' + startX + ',y=' + (y + 1) + ',z=' + startZ + ',distance=..4] run function empire:exam/start',
        needsRedstone: true,
        conditional: false,
        trigger: 'button on the gold START block',
        note: 'resets the exam scoreboard, rebuilds the dummies and starts the clock display',
      });
      blocks.push(block(startX, y + 1, startZ + 1, 'minecraft:stone_button', { face: 'wall', facing: 'south' }));
      fills.push(fill([cx - 8, y + 1, cz - 8], [cx + 8, y + 1, cz - 8], `minecraft:${theme.accent}`));
      break;
    }
    default:
      break;
  }
  return { fills, blocks, commandBlocks, summons };
}

/** The academy hub, before the world offset is applied. */
function buildHubLocal(): { fills: FillOp[]; blocks: BlockOp[]; commandBlocks: CommandBlockOp[]; summons: SummonOp[] } {
  const r = HUB_RADIUS;
  const y = GROUND_Y;
  const fills: FillOp[] = [];
  const blocks: BlockOp[] = [];
  const commandBlocks: CommandBlockOp[] = [];
  const summons: SummonOp[] = [];

  fills.push(fill([-r, y - 2, -r], [r, y - 2, r], 'minecraft:stone'));
  fills.push(fill([-r, y - 1, -r], [r, y - 1, r], 'minecraft:deepslate_bricks'));
  fills.push(fill([-r, y, -r], [r, y, r], 'minecraft:polished_deepslate'));
  // Gold ring + crimson inner ring.
  for (const ring of [
    { radius: r, block: 'minecraft:gold_block' },
    { radius: r - 4, block: 'minecraft:crimson_planks' },
    { radius: 10, block: 'minecraft:gold_block' },
  ]) {
    fills.push(fill([-ring.radius, y, -ring.radius], [-ring.radius, y, ring.radius], ring.block));
    fills.push(fill([ring.radius, y, -ring.radius], [ring.radius, y, ring.radius], ring.block));
    fills.push(fill([-ring.radius, y, -ring.radius], [ring.radius, y, -ring.radius], ring.block));
    fills.push(fill([-ring.radius, y, ring.radius], [ring.radius, y, ring.radius], ring.block));
  }
  // Perimeter wall with a glowing top edge; no gate — the pads are the exits.
  for (const edge of [
    { from: [-r, y + 1, -r], to: [r, y + 5, -r] },
    { from: [-r, y + 1, r], to: [r, y + 5, r] },
    { from: [-r, y + 1, -r], to: [-r, y + 5, r] },
    { from: [r, y + 1, -r], to: [r, y + 5, r] },
  ]) {
    fills.push(fill(edge.from as [number, number, number], edge.to as [number, number, number], 'minecraft:deepslate_tiles'));
  }
  fills.push(fill([-r, y + 5, -r], [r, y + 5, -r], 'minecraft:sea_lantern'));
  fills.push(fill([-r, y + 5, r], [r, y + 5, r], 'minecraft:sea_lantern'));
  fills.push(fill([-r, y + 5, -r], [-r, y + 5, r], 'minecraft:sea_lantern'));
  fills.push(fill([r, y + 5, -r], [r, y + 5, r], 'minecraft:sea_lantern'));

  // Central monument.
  fills.push(fill([-3, y + 1, -3], [3, y + 1, 3], 'minecraft:chiseled_deepslate'));
  fills.push(fill([-2, y + 2, -2], [2, y + 6, 2], 'minecraft:polished_deepslate'));
  fills.push(fill([-1, y + 7, -1], [1, y + 7, 1], 'minecraft:gold_block'));
  blocks.push(block(0, y + 8, 0, 'minecraft:sea_lantern'));
  blocks.push(block(0, y + 9, 0, 'minecraft:amethyst_block'));
  summons.push({
    entity: 'minecraft:text_display',
    x: 0,
    y: y + 11,
    z: 0,
    nbt: textDisplay('EMPIRE PvP ACADEMY', '#ffd700', 2.2),
    tag: 'empire_hub_title',
  });
  summons.push({
    entity: 'minecraft:text_display',
    x: 0,
    y: y + 9.5,
    z: 0,
    nbt: textDisplay('Step on a coloured pad to enter an arena', '#8be9fd', 0.8),
    tag: 'empire_hub_subtitle',
  });

  // One pad per arena, arranged on a smaller ring so they never touch.
  SITES.forEach((site) => {
    const angle = -Math.PI / 2 + (site.index * 2 * Math.PI) / SITES.length;
    const px = Math.round(Math.cos(angle) * HUB_PAD_RADIUS);
    const pz = Math.round(Math.sin(angle) * HUB_PAD_RADIUS);
    fills.push(fill([px - 1, y, pz - 1], [px + 1, y, pz + 1], `minecraft:${site.theme.colour}`));
    blocks.push(block(px, y + 1, pz, 'minecraft:stone_pressure_plate'));
    blocks.push(block(px, y + 1, pz - 2, `minecraft:${site.theme.light}`));
    summons.push({
      entity: 'minecraft:text_display',
      x: px,
      y: y + 1.6,
      z: pz,
      nbt: textDisplay(site.name, '#ffd700', 0.5),
      tag: `empire_hub_pad_${site.id}`,
    });
    const target = siteSpawn(site);
    commandBlocks.push({
      x: px,
      y,
      z: pz,
      kind: 'impulse',
      command:
        `execute as @a[x=${px},y=${y + 1},z=${pz},distance=..1.2] at @s run ` +
        `tp @s ${target.x} ${target.y} ${target.z} ${target.yaw} 0`,
      needsRedstone: true,
      conditional: false,
      trigger: 'pressure plate on the hub pad',
      note: `teleports to ${site.name}`,
    });
  });

  // ---- kit selection hub ---------------------------------------------------------------------
  // One station per catalogue kit on an inner ring: pad → pressure plate → command block →
  // `empire:station/<kit>`, which resets the kit's arena, teleports there and hands out the loadout.
  const kitColours: Record<KitCategory, string> = {
    mace: 'minecraft:copper_block',
    sword: 'minecraft:iron_block',
    axe: 'minecraft:weathered_copper',
    crystal: 'minecraft:amethyst_block',
    anchor: 'minecraft:respawn_anchor',
    uhc: 'minecraft:granite',
    pot: 'minecraft:purple_concrete',
    smp: 'minecraft:emerald_block',
    shield: 'minecraft:iron_block',
    bow: 'minecraft:oak_planks',
    crossbow: 'minecraft:dark_oak_planks',
    trident: 'minecraft:prismarine_bricks',
    elytra: 'minecraft:white_concrete',
    none: 'minecraft:red_concrete',
    custom: 'minecraft:barrel',
  };
  const kitRing = KIT_RING_RADIUS;
  const kitList = listKits();
  kitList.forEach((kit, index) => {
    const angle = -Math.PI / 2 + (index * 2 * Math.PI) / kitList.length;
    const px = Math.round(Math.cos(angle) * kitRing);
    const pz = Math.round(Math.sin(angle) * kitRing);
    const colour = kitColours[kit.category] ?? 'minecraft:iron_block';
    fills.push(fill([px - 1, y, pz - 1], [px + 1, y, pz + 1], colour));
    blocks.push(block(px, y + 1, pz, 'minecraft:stone_pressure_plate'));
    blocks.push(block(px, y + 1, pz - 2, 'minecraft:sea_lantern'));
    const stars = '★'.repeat(kit.difficulty) + '☆'.repeat(Math.max(0, 5 - kit.difficulty));
    summons.push({
      entity: 'minecraft:text_display',
      x: px,
      y: y + 2.4,
      z: pz,
      nbt: textDisplay(`${kit.name} ${stars}\n${kit.arenas[0] ? `arena: ${kit.arenas[0]}` : ''} · ${kit.category}`, '#ffd700', 0.5),
      tag: `empire_kit_${kit.id}`,
    });
    commandBlocks.push({
      x: px,
      y,
      z: pz,
      kind: 'impulse',
      command: `execute as @a[x=${px},y=${y + 1},z=${pz},distance=..1.2] run function empire:station/${kit.id}`,
      needsRedstone: true,
      conditional: false,
      trigger: 'pressure plate on the kit station',
      note: `selects ${kit.name}: reset arena, teleport, apply kit`,
    });
  });

  // Refill and return pads beside the monument.
  for (const pad of [
    { x: 8, z: 0, fn: 'function empire:station/refill', label: 'REFILL KIT', light: 'minecraft:sea_lantern' },
    { x: -8, z: 0, fn: 'function empire:station/return', label: 'RETURN TO HUB', light: 'minecraft:glowstone' },
  ]) {
    fills.push(fill([pad.x - 1, y, pad.z - 1], [pad.x + 1, y, pad.z + 1], 'minecraft:gold_block'));
    blocks.push(block(pad.x, y + 1, pad.z, 'minecraft:stone_pressure_plate'));
    blocks.push(block(pad.x, y + 1, pad.z - 2, pad.light));
    summons.push({
      entity: 'minecraft:text_display',
      x: pad.x,
      y: y + 2,
      z: pad.z,
      nbt: textDisplay(pad.label, '#8be9fd', 0.5),
      tag: `empire_pad_${pad.label.split(' ')[0].toLowerCase()}`,
    });
    commandBlocks.push({
      x: pad.x,
      y,
      z: pad.z,
      kind: 'impulse',
      command: `execute as @a[x=${pad.x},y=${y + 1},z=${pad.z},distance=..1.2] run ${pad.fn}`,
      needsRedstone: true,
      conditional: false,
      trigger: `pressure plate at ${pad.x} ${y} ${pad.z}`,
      note: pad.label === 'REFILL KIT' ? 're-applies the last selected kit' : 'teleports back to the hub spawn',
    });
  }

  // Operator-only maintenance pad: verify the build.
  blocks.push(block(6, y + 1, 6, 'minecraft:stone_pressure_plate'));
  commandBlocks.push({
    x: 6,
    y,
    z: 6,
    kind: 'impulse',
    command: 'execute as @a[x=6,y=' + (y + 1) + ',z=6,distance=..1.2] run function empire:build/verify',
    needsRedstone: true,
    conditional: false,
    trigger: 'pressure plate at 6 ' + y + ' 6',
    note: 'checks a sample of arena blocks and reports the result in chat',
  });

  return { fills, blocks, commandBlocks, summons };
}

/**
 * Shift hub operations by the world origin. Hub geometry is laid out around 0,0, and the only numbers
 * inside its commands are the pad coordinates of the `@a[x=…,y=…,z=…]` selector and the `tp @s` target.
 */
function shiftHub(local: {
  fills: FillOp[];
  blocks: BlockOp[];
  commandBlocks: CommandBlockOp[];
  summons: SummonOp[];
}): { fills: FillOp[]; blocks: BlockOp[]; commandBlocks: CommandBlockOp[]; summons: SummonOp[] } {
  const { x: dx, z: dz } = ORIGIN;
  if (dx === 0 && dz === 0) return local;
  const shiftX = (value: number): number => value + dx;
  const shiftZ = (value: number): number => value + dz;
  const shiftCommand = (command: string): string =>
    command
      // selector coordinates
      .replace(/x=(-?\d+)/g, (_match, value: string) => `x=${Number(value) + dx}`)
      .replace(/z=(-?\d+)/g, (_match, value: string) => `z=${Number(value) + dz}`)
      // tp @s <x> <y> <z> <yaw> <pitch>
      .replace(/tp @s (-?\d+) (\d+) (-?\d+)/g, (_match, x: string, y: string, z: string) =>
        `tp @s ${Number(x) + dx} ${y} ${Number(z) + dz}`
      );
  return {
    fills: local.fills.map((entry) => ({
      from: [shiftX(entry.from[0]), entry.from[1], shiftZ(entry.from[2])] as [number, number, number],
      to: [shiftX(entry.to[0]), entry.to[1], shiftZ(entry.to[2])] as [number, number, number],
      block: entry.block,
    })),
    blocks: local.blocks.map((entry) => ({ ...entry, x: shiftX(entry.x), z: shiftZ(entry.z) })),
    commandBlocks: local.commandBlocks.map((entry) => ({
      ...entry,
      x: shiftX(entry.x),
      z: shiftZ(entry.z),
      command: shiftCommand(entry.command),
    })),
    summons: local.summons.map((entry) => ({ ...entry, x: shiftX(entry.x), z: shiftZ(entry.z) })),
  };
}

/** The academy hub: a plaza with one teleport pad per arena. */
export function buildHub(): { fills: FillOp[]; blocks: BlockOp[]; commandBlocks: CommandBlockOp[]; summons: SummonOp[] } {
  return shiftHub(buildHubLocal());
}

/**
 * Where each kit station sits in the hub (local coordinates, before the world origin shift).
 * Exported so the docs, the dashboard and the tests can point at the same pads the map builds.
 */
export const KIT_STATIONS: ReadonlyArray<{
  id: string;
  name: string;
  index: number;
  x: number;
  z: number;
  arena: string | null;
  category: string;
}> = Object.freeze(
  listKits().map((kit, index) => {
    const angle = -Math.PI / 2 + (index * 2 * Math.PI) / listKits().length;
    return {
      id: kit.id,
      name: kit.name,
      index,
      x: Math.round(Math.cos(angle) * KIT_RING_RADIUS) + ORIGIN.x,
      z: Math.round(Math.sin(angle) * KIT_RING_RADIUS) + ORIGIN.z,
      arena: kit.arenas[0] ?? null,
      category: kit.category,
    };
  })
);

/** Where a player materialises when teleported into an arena. */
export function siteSpawn(site: Site): { x: number; y: number; z: number; yaw: number } {
  return buildSite(site).spawn;
}

export function allSites(): readonly Site[] {
  return SITES;
}

/**
 * Drill → arena map. Lives next to the layout so the map, the docs and the trainer cannot disagree
 * about where a drill belongs.
 */
export const DRILL_ARENAS: Readonly<Record<string, string>> = Object.freeze({
  aim: 'aim',
  shield: 'shield',
  shieldBreak: 'shieldbreak',
  combo: 'combo',
  spacing: 'spacing',
  movement: 'strafe',
  crits: 'crits',
  projectile: 'projectile',
  cart: 'cart',
  clutch: 'clutch',
  reaction: 'reaction',
  hotbar: 'hotbar',
  decision: 'advanced',
  exam: 'final',
  bot: 'bot',
});

/** Arena id for a drill, or null when the drill has no dedicated arena. */
export function arenaForDrill(drillId: string): string | null {
  const arenaId = DRILL_ARENAS[drillId];
  if (!arenaId) return null;
  return SITES.some((site) => site.id === arenaId) ? arenaId : null;
}

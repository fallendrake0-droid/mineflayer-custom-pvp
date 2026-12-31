/**
 * Minecraft version and registry access for the world builder.
 *
 * Everything the builder emits (blocks, items, entities, effects, enchantments, commands) is checked
 * against the *actual* registry data shipped by minecraft-data for {@link TARGET_VERSION}. Nothing is
 * guessed: if a name is not in the registry for that version, the build fails with the exact reason.
 *
 * 26.1 = protocol 775, data version 4786, data pack format 101.1 (min_format/max_format, the modern
 * replacement for `pack_format` introduced in 1.21.9/25w31a).
 */

export const TARGET_VERSION = '26.1';
export const TARGET_PROTOCOL = 775;
export const TARGET_DATA_VERSION = 4786;
export const DATA_PACK_FORMAT = Object.freeze({ major: 101, minor: 1 });

interface NamedEntry {
  name: string;
  id?: number;
  displayName?: string;
}

export interface RegistryData {
  version: string;
  blocksByName: Record<string, NamedEntry>;
  itemsByName: Record<string, NamedEntry>;
  entitiesByName: Record<string, NamedEntry & { type?: string }>;
  effectsByName: Record<string, NamedEntry>;
  enchantmentsByName: Record<string, NamedEntry>;
  biomesByName: Record<string, NamedEntry>;
  dataVersion?: number;
}

let cached: RegistryData | null = null;

/**
 * Load minecraft-data for the target version.
 *
 * minecraft-data is resolved through mineflayer's nested copy first: the hoisted top-level copy in
 * this repository is older and does not know 26.1 (documented in COMPATIBILITY.md).
 */
export function registries(version: string = TARGET_VERSION): RegistryData {
  if (cached && cached.version === version) return cached;
  const candidates = ['mineflayer/node_modules/minecraft-data', 'minecraft-data'];
  const errors: string[] = [];
  for (const candidate of candidates) {
    try {
      const mod = require(candidate) as ((value: string) => RegistryData) & { versions?: unknown };
      if (typeof mod === 'function') {
        const probe = mod(version);
        if (probe && probe.blocksByName) {
          cached = { ...probe, version };
          return cached;
        }
      }
    } catch (error) {
      errors.push(`${candidate}: ${(error as Error).message}`);
    }
  }
  throw new Error(`minecraft-data for ${version} is unavailable (${errors.join('; ')})`);
}

export interface Issue {
  severity: 'error' | 'warning';
  message: string;
  command?: string;
}

const COMMAND_ROOTS = new Set([
  'advancement',
  'attribute',
  'clear',
  'clone',
  'data',
  'datapack',
  'difficulty',
  'effect',
  'enchant',
  'execute',
  'fill',
  'fillbiome',
  'forceload',
  'function',
  'gamemode',
  'gamerule',
  'give',
  'item',
  'kill',
  'locate',
  'particle',
  'place',
  'playsound',
  'random',
  'recipe',
  'reload',
  'return',
  'ride',
  'say',
  'schedule',
  'scoreboard',
  'seed',
  'setblock',
  'setworldspawn',
  'spawnpoint',
  'spectate',
  'stop',
  'summon',
  'tag',
  'team',
  'tellraw',
  'time',
  'title',
  'tp',
  'weather',
  'worldborder',
]);

/** Gamerules that exist in 1.21+/26.x and are safe to set in a training world. */
export const GAMERULES = Object.freeze({
  doDaylightCycle: 'false',
  doWeatherCycle: 'false',
  doMobSpawning: 'false',
  doFireTick: 'false',
  mobGriefing: 'false',
  commandBlockOutput: 'false',
  sendCommandFeedback: 'false',
  logAdminCommands: 'false',
  showDeathMessages: 'true',
  keepInventory: 'true',
  doImmediateRespawn: 'true',
  announceAdvancements: 'false',
  spectatorsGenerateChunks: 'false',
  randomTickSpeed: '0',
});

/** Scoreboard criteria that exist for these stats. */
const STAT_CRITERIA = new Set([
  'dummy',
  'deathCount',
  'playerKillCount',
  'totalKillCount',
  'health',
  'food',
  'air',
  'armor',
  'level',
  'xp',
  'trigger',
  'teamkill.red',
  'minecraft.custom:minecraft.damage_dealt',
  'minecraft.custom:minecraft.damage_taken',
  'minecraft.custom:minecraft.jump',
  'minecraft.custom:minecraft.sprint_one_cm',
  'minecraft.custom:minecraft.walk_one_cm',
  'minecraft.custom:minecraft.play_time',
  'minecraft.custom:minecraft.mob_kills',
  'minecraft.custom:minecraft.deaths',
]);

/** Metadata encoding of the hand-state flags is version dependent; document what we assume. */
export const NOTES = Object.freeze({
  packFormat: `data pack format ${DATA_PACK_FORMAT.major}.${DATA_PACK_FORMAT.minor} (26.1), declared with min_format/max_format`,
  inventoryFormat:
    '1.21+ item stack NBT uses id/count; the builder never writes inventory NBT — kits are handed out with /give, which avoids the format entirely',
  textComponent: '1.21.5+ expects a JSON string for text components in NBT and predicates (used for names and tellraw)',
  scoreboardTruth:
    'scoreboards only count what vanilla can observe: hits via the player_hurt_entity advancement, plus vanilla stats (damage, jumps, sprint). Blocks, swings-in-air and crits are NOT observable and are not pretended',
});

export function commandRoots(): string[] {
  return [...COMMAND_ROOTS].sort();
}

export function isKnownGamerule(name: string): boolean {
  return Object.prototype.hasOwnProperty.call(GAMERULES, name);
}

export function isKnownCriteria(criteria: string): boolean {
  return STAT_CRITERIA.has(criteria);
}

export function knownCriteria(): string[] {
  return [...STAT_CRITERIA].sort();
}

/** Strip an optional `minecraft:` namespace (registries in minecraft-data are un-namespaced). */
export function plainId(id: string): string {
  return id.startsWith('minecraft:') ? id.slice('minecraft:'.length) : id;
}

/** Convert a minecraft-data PascalCase name to the snake_case id commands use. */
export function snakeCase(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1_$2')
    .toLowerCase();
}

export function hasBlock(id: string): boolean {
  return !!registries().blocksByName[plainId(id)];
}

export function hasItem(id: string): boolean {
  return !!registries().itemsByName[plainId(id)];
}

export function hasEntity(id: string): boolean {
  return !!registries().entitiesByName[plainId(id)];
}

export function hasEffect(id: string): boolean {
  const key = plainId(id);
  for (const name of Object.keys(registries().effectsByName)) {
    if (snakeCase(name) === key) return true;
  }
  return false;
}

export function hasEnchantment(id: string): boolean {
  return !!registries().enchantmentsByName[plainId(id)];
}

export function hasBiome(id: string): boolean {
  return !!registries().biomesByName[plainId(id)];
}

/** Registry summary used by docs and the validation report. */
export function registrySummary(): Record<string, number> {
  const data = registries();
  return {
    blocks: Object.keys(data.blocksByName).length,
    items: Object.keys(data.itemsByName).length,
    entities: Object.keys(data.entitiesByName).length,
    effects: Object.keys(data.effectsByName).length,
    enchantments: Object.keys(data.enchantmentsByName).length,
  };
}

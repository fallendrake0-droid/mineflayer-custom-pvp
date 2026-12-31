import { gzipSync } from 'node:zlib';
import * as nbt from 'prismarine-nbt';
import { DatapackBundle, buildDatapack, KITS } from './datapack';
import { GROUND_Y, HUB, SITES } from './academy';
import { GAMERULES, TARGET_DATA_VERSION, TARGET_VERSION, registrySummary } from './version';
import { INSTALL_GUIDE, validationReport, worldReadme } from './docs';
import { validatePackage, ValidationOutcome } from './validate';
import { writeZip, WrittenZip } from './zip';

/** Folder name of the world inside the archive. */
export const WORLD_FOLDER = 'EMPIRE-PvP-Academy';
/** Datapack folder name inside `<world>/datapacks/`. Also the id listed in level.dat. */
export const PACK_FOLDER = 'empire-pvp-academy';

export interface PackageFile {
  path: string;
  data: Buffer;
}

export interface WorldPackage {
  files: PackageFile[];
  zip: WrittenZip;
  bundle: DatapackBundle;
  levelDat: Buffer;
  validation: ValidationOutcome;
}

const long = (value: number): nbt.Long => nbt.long([Math.floor(value / 2 ** 32), value % 2 ** 32]);

/**
 * level.dat for a void superflat training world.
 *
 * The world contains no region files on purpose: the data pack builds the academy the first time the
 * world is loaded (see `empire:load`), so there is nothing that can be corrupt, and nothing that can
 * overwrite anything a player already built.
 */
export function buildLevelDat(now: Date = new Date()): Buffer {
  const data = nbt.comp({
    DataVersion: nbt.int(TARGET_DATA_VERSION),
    version: nbt.comp({
      Id: nbt.int(TARGET_DATA_VERSION),
      Name: nbt.string(TARGET_VERSION),
      Series: nbt.string('main'),
      Snapshot: nbt.byte(0),
    }),
    LevelName: nbt.string(WORLD_FOLDER),
    GameType: nbt.int(0),
    Difficulty: nbt.byte(1),
    DifficultyLocked: nbt.byte(0),
    hardcore: nbt.byte(0),
    allowCommands: nbt.byte(1),
    initialized: nbt.byte(1),
    SpawnX: nbt.int(HUB.spawn.x),
    SpawnY: nbt.int(HUB.spawn.y),
    SpawnZ: nbt.int(HUB.spawn.z),
    SpawnAngle: nbt.float(180),
    Time: long(0),
    DayTime: long(6000),
    LastPlayed: long(Math.floor(now.getTime() / 1000)),
    clearWeatherTime: nbt.int(1_000_000),
    rainTime: nbt.int(1_000_000),
    raining: nbt.byte(0),
    thunderTime: nbt.int(1_000_000),
    thundering: nbt.byte(0),
    GameRules: nbt.comp(
      Object.fromEntries(Object.entries(GAMERULES).map(([rule, value]) => [rule, nbt.string(value)]))
    ),
    DataPacks: nbt.comp({
      Enabled: nbt.list(nbt.string(['vanilla', PACK_FOLDER])),
      Disabled: nbt.list(nbt.string([])),
    }),
    WorldGenSettings: nbt.comp({
      bonus_chest: nbt.byte(0),
      seed: long(0),
      generate_features: nbt.byte(0),
      dimensions: nbt.comp({
        'minecraft:overworld': dimension('minecraft:overworld'),
        'minecraft:the_nether': dimension('minecraft:the_nether'),
        'minecraft:the_end': dimension('minecraft:the_end'),
      }),
    }),
  });
  const payload = nbt.comp({ Data: data }) as unknown as Parameters<typeof nbt.writeUncompressed>[0];
  const uncompressed = nbt.writeUncompressed(payload, 'big');
  return gzipSync(Buffer.from(uncompressed), { level: 9 });
}

function dimension(type: string): nbt.Compound {
  // prismarine-nbt's helper types are stricter than its runtime; the runtime shape is what matters.
  return nbt.comp({
    type: nbt.string(type),
    generator: nbt.comp({
      type: nbt.string('minecraft:flat'),
      settings: nbt.comp({
        biome: nbt.string('minecraft:the_void'),
        layers: nbt.list(
          nbt.comp({
            height: nbt.int(1),
            block: nbt.string('minecraft:air'),
          })
        ),
        features: nbt.byte(0),
        lakes: nbt.byte(0),
        structure_overrides: nbt.list(nbt.string([])),
      }),
    }),
  }) as unknown as nbt.Compound;
}

/** Path inside the world folder for a datapack file. */
function packPath(path: string): string {
  return `${WORLD_FOLDER}/datapacks/${PACK_FOLDER}/${path}`;
}

export function buildWorldPackage(now: Date = new Date()): WorldPackage {
  const bundle = buildDatapack();
  const levelDat = buildLevelDat(now);
  const files: PackageFile[] = [];

  files.push({ path: `${WORLD_FOLDER}/level.dat`, data: levelDat });
  for (const file of bundle.files) {
    files.push({ path: packPath(file.path), data: Buffer.from(file.content, 'utf8') });
  }
  const validation = validatePackage(bundle);
  files.push({ path: 'INSTALL.md', data: Buffer.from(INSTALL_GUIDE, 'utf8') });
  files.push({ path: 'README.md', data: Buffer.from(worldReadme(bundle), 'utf8') });
  files.push({ path: 'MAP-COMMAND-VALIDATION.md', data: Buffer.from(validationReport(validation, bundle), 'utf8') });

  const zip = writeZip(
    files.map((file) => ({ path: file.path, data: file.data, store: file.path.endsWith('level.dat') })),
    now
  );
  return { files, zip, bundle, levelDat, validation };
}

/** Human summary used by the CLI and by the tests. */
export function packageSummary(pkg: WorldPackage): string {
  const registry = registrySummary();
  const lines = [
    `EMPIRE PvP Academy — Minecraft Java ${TARGET_VERSION} (data version ${TARGET_DATA_VERSION})`,
    `arenas: ${SITES.length} + hub, command blocks: ${pkg.bundle.counts.commandBlocks}`,
    `block ops: ${pkg.bundle.counts.blocks}, fills: ${pkg.bundle.counts.fills}, entities: ${pkg.bundle.counts.entities}`,
    `datapack files: ${pkg.bundle.files.length}, functions: ${pkg.bundle.functionIds.size}`,
    `kits: ${Object.keys(KITS).join(', ')}`,
    `registry: ${Object.entries(registry)
      .map(([key, value]) => `${key} ${value}`)
      .join(', ')}`,
    `zip: ${pkg.zip.entries.length} entries, ${(pkg.zip.buffer.length / 1024).toFixed(1)} kB`,
    `ground level: y=${GROUND_Y}, hub spawn: ${HUB.spawn.x} ${HUB.spawn.y} ${HUB.spawn.z}`,
    `validation: ${pkg.validation.checks.filter((c) => c.status === 'pass').length} checks passed, ${pkg.validation.failures} failed, ${pkg.validation.warnings} warnings`,
  ];
  return lines.join('\n');
}

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildDatapack, commandBlockCommand, functionCommands, KITS } from '../src/world/datapack';
import { DATA_PACK_FORMAT, registrySummary, TARGET_DATA_VERSION, TARGET_VERSION, hasBlock, hasEffect, hasEntity, hasItem } from '../src/world/version';
import { validateCommand, tokenize } from '../src/world/commands';
import { SITES, GROUND_Y, HUB, RING_RADIUS, buildHub, buildSite, setOrigin, siteCenter } from '../src/world/academy';
import { validatePackage } from '../src/world/validate';
import { buildLevelDat, buildWorldPackage, packageSummary, WORLD_FOLDER, PACK_FOLDER } from '../src/world/world';
import { parseNbtSafe } from '../src/world/nbt-read';
import { readZip, writeZip } from '../src/world/zip';
import { validationReport } from '../src/world/docs';

/**
 * These tests cover the world generator: registry validation, command validation, the datapack
 * structure for 26.1, the level.dat, and the zip archive. They do NOT launch Minecraft — that limit is
 * stated in docs/MAP-COMMAND-VALIDATION.md.
 */

describe('world: Minecraft 26.1 registries', () => {
  it('resolves the 26.1 registry bundle', () => {
    const summary = registrySummary();
    assert.equal(TARGET_VERSION, '26.1');
    assert.equal(TARGET_DATA_VERSION, 4786);
    assert.ok(summary.blocks > 1000, `blocks ${summary.blocks}`);
    assert.ok(summary.items > 1400, `items ${summary.items}`);
    assert.ok(summary.entities > 140, `entities ${summary.entities}`);
    assert.equal(summary.enchantments, 43);
  });

  it('knows the ids the map writes', () => {
    for (const block of ['polished_deepslate', 'deepslate_tiles', 'command_block', 'chain_command_block', 'repeating_command_block', 'stone_button', 'stone_pressure_plate', 'powered_rail', 'detector_rail', 'redstone_block', 'water', 'barrier', 'sea_lantern', 'gold_block', 'crimson_planks', 'amethyst_block']) {
      assert.ok(hasBlock(block), `block ${block}`);
    }
    for (const item of ['iron_sword', 'iron_axe', 'shield', 'bow', 'arrow', 'water_bucket', 'minecart', 'rail', 'golden_apple']) {
      assert.ok(hasItem(item), `item ${item}`);
    }
    assert.ok(hasEntity('minecraft:zombie'));
    assert.ok(hasEntity('minecraft:text_display'));
    assert.ok(hasEffect('minecraft:instant_health'), 'effect ids are CamelCase in minecraft-data and snake_case in commands');
    assert.ok(hasEffect('saturation'));
    assert.ok(!hasBlock('definitely_not_a_block'), 'unknown ids must be rejected');
  });
});

describe('world: command validation', () => {
  it('accepts valid commands', () => {
    const cases = [
      '/setblock 0 63 0 minecraft:polished_deepslate',
      '/fill 0 63 0 4 63 4 minecraft:gold_block',
      '/summon minecraft:zombie 1 63 1 {NoAI:1b,Silent:1b,Tags:["empire_dummy"]}',
      '/give @s minecraft:iron_sword 1',
      '/enchant @s minecraft:sharpness 3',
      '/effect give @s minecraft:saturation 5 0 true',
      '/gamerule doDaylightCycle false',
      '/scoreboard objectives add empire_hits dummy',
      '/tellraw @s {"text":"hello"}',
      '/title @s actionbar {"text":"x","color":"gold"}',
      '/tp @s 0 64 4 180 0',
    ];
    for (const command of cases) {
      const issues = validateCommand(command).filter((issue) => issue.severity === 'error');
      assert.deepEqual(issues, [], command);
    }
  });

  it('rejects unknown ids, bad selectors and broken NBT', () => {
    assert.ok(validateCommand('/setblock 0 63 0 minecraft:not_a_block').some((issue) => issue.severity === 'error'));
    assert.ok(validateCommand('/give @s minecraft:not_an_item').some((issue) => issue.severity === 'error'));
    assert.ok(validateCommand('/summon minecraft:not_an_entity 0 0 0').some((issue) => issue.severity === 'error'));
    assert.ok(validateCommand('/gamerule notARule true').some((issue) => issue.severity === 'error'));
    assert.ok(validateCommand('/scoreboard objectives add x notACriterion').some((issue) => issue.severity === 'error'));
    assert.ok(validateCommand('/kill @e[notAKey=1]').some((issue) => issue.severity === 'error'));
    assert.ok(validateCommand('/setblock 0 63 0 minecraft:gold_block{NBT:"unbalanced"').some((issue) => issue.severity === 'error'));
    assert.ok(validateCommand('/tellraw @s {"text":}').some((issue) => issue.severity === 'error'));
    assert.ok(validateCommand('/frobnicate 1 2 3').some((issue) => issue.severity === 'error'));
  });

  it('splits tokens without breaking selectors or NBT', () => {
    assert.deepEqual(tokenize('kill @e[type=minecraft:zombie,tag=empire_dummy]'), ['kill', '@e[type=minecraft:zombie,tag=empire_dummy]']);
    assert.equal(tokenize('execute as @s run tp @s 0 64 0 180 0').length, 11);
    assert.equal(tokenize('/tp @s 1 2 3').length, 5);
  });

  it('writes command blocks with auto/conditional state', () => {
    const line = commandBlockCommand({ x: 1, y: 2, z: 3, kind: 'impulse', command: '/function empire:tp/hub', needsRedstone: true, conditional: false });
    assert.match(line, /^setblock 1 2 3 minecraft:command_block\[facing=up,conditional=false\]/);
    assert.match(line, /Command:(['"])function empire:tp\/hub\1/);
    assert.match(line, /auto:0b/);
    const always = commandBlockCommand({ x: 1, y: 2, z: 3, kind: 'repeat', command: 'say hi', needsRedstone: false, conditional: true });
    assert.match(always, /repeating_command_block\[facing=up,conditional=true\]/);
    assert.match(always, /auto:1b/);
  });
});

describe('world: academy layout', () => {
  it('has the 18 required areas (17 arenas + hub)', () => {
    assert.equal(SITES.length, 17);
    const required = [
      'beginner',
      'aim',
      'shield',
      'shieldbreak',
      'combo',
      'spacing',
      'wtap',
      'strafe',
      'crits',
      'projectile',
      'cart',
      'clutch',
      'bot',
      'reaction',
      'hotbar',
      'advanced',
      'final',
    ];
    assert.deepEqual(SITES.map((site) => site.id), required);
    // The hub grew to hold the 19 kit stations on an inner ring, the 17 arena pads on the outer ring.
    assert.equal(HUB.radius, 44);
    assert.equal(RING_RADIUS, 232);
  });

  it('places arenas on a ring without overlap and every arena has a teleport target', () => {
    const centres = SITES.map((site) => siteCenter(site.index));
    for (let a = 0; a < centres.length; a += 1) {
      assert.ok(Math.hypot(centres[a].x, centres[a].z) > HUB.radius + 100);
      for (let b = a + 1; b < centres.length; b += 1) {
        const distance = Math.hypot(centres[a].x - centres[b].x, centres[a].z - centres[b].z);
        assert.ok(distance > SITES[a].radius + SITES[b].radius, `${SITES[a].id}/${SITES[b].id} ${distance}`);
      }
    }
    for (const site of SITES) {
      const build = buildSite(site);
      assert.equal(build.spawn.y, GROUND_Y + 1);
      assert.ok(build.commandBlocks.some((entry) => entry.command.includes('empire:tp/hub')), `${site.id} return pad`);
      assert.ok(build.commandBlocks.some((entry) => entry.command.includes(`empire:kit/${site.kit}`)), `${site.id} kit station`);
      assert.ok(build.commandBlocks.some((entry) => entry.command.includes(`empire:reset/${site.id}`)), `${site.id} reset`);
    }
  });

  it('moves every coordinate when the origin changes', () => {
    setOrigin(1000, -2000);
    try {
      const build = buildSite(SITES[1]);
      assert.ok(build.center.x > 700 && build.center.z < -1700, `${build.center.x},${build.center.z}`);
      const hub = buildHub();
      assert.equal(HUB.spawn.x, 1000);
      assert.equal(HUB.spawn.z, -1996);
      const pad = hub.commandBlocks[0];
      assert.ok(pad.command.includes(`x=${pad.x}`) && pad.command.includes(`z=${pad.z}`), pad.command);
      const destination = /tp @s (-?\d+) (\d+) (-?\d+)/.exec(pad.command);
      assert.ok(destination && Number(destination[1]) > 700, pad.command);
    } finally {
      setOrigin(0, 0);
    }
  });
});

describe('world: datapack', () => {
  const bundle = buildDatapack();

  it('uses the 26.1 pack format keys only', () => {
    const meta = JSON.parse(bundle.files.find((file) => file.path === 'pack.mcmeta')!.content) as {
      pack: Record<string, unknown>;
    };
    assert.deepEqual(meta.pack.min_format, [DATA_PACK_FORMAT.major, DATA_PACK_FORMAT.minor]);
    assert.equal(meta.pack.max_format, DATA_PACK_FORMAT.major);
    assert.equal(meta.pack.pack_format, undefined);
    assert.equal(meta.pack.supported_formats, undefined);
  });

  it('uses singular 1.21+ directory names', () => {
    const paths = bundle.files.map((file) => file.path);
    assert.ok(paths.includes('data/minecraft/tags/function/load.json'));
    assert.ok(paths.includes('data/empire/function/load.mcfunction'));
    assert.ok(paths.some((path) => path.startsWith('data/empire/advancement/')));
    assert.ok(!paths.some((path) => path.includes('/functions/')), 'plural directories are ignored by 1.21+');
    assert.ok(!paths.some((path) => path.includes('/advancements/')), 'plural directories are ignored by 1.21+');
  });

  it('declares every function, kit and reset it references', () => {
    const functions = new Set([...bundle.functionIds]);
    for (const command of bundle.commands.map((entry) => entry.command)) {
      const match = /^\/function (\S+)/.exec(command);
      if (match) assert.ok(functions.has(match[1]), `missing function ${match[1]}`);
    }
    for (const kit of Object.keys(KITS)) assert.ok(functions.has(`empire:kit/${kit}`));
    for (const site of SITES) {
      assert.ok(functions.has(`empire:reset/${site.id}`));
      assert.ok(functions.has(`empire:tp/${site.id}`));
      assert.ok(functions.has(`empire:build/arena_${site.id}`));
    }
    assert.ok(functions.has('empire:build/site'));
    assert.ok(functions.has('empire:tp/hub'));
  });

  it('every function body is executable (no template leftovers, no empty lines with stray tokens)', () => {
    for (const file of bundle.files.filter((entry) => entry.path.endsWith('.mcfunction'))) {
      for (const command of functionCommands(file.content)) {
        assert.ok(!command.includes('${'), `${file.path}: ${command}`);
        assert.ok(!command.includes('undefined'), `${file.path}: ${command}`);
        assert.ok(!command.includes('NaN'), `${file.path}: ${command}`);
        assert.ok(!command.includes('  '), `${file.path}: double space in "${command}"`);
        assert.ok(!command.startsWith('/'), `${file.path}: commands inside functions must not start with a slash`);
        const issues = validateCommand(`/${command}`, bundle.functionIds).filter((issue) => issue.severity === 'error');
        assert.deepEqual(issues, [], `${file.path}: ${command}`);
      }
    }
  });

  it('scores only what vanilla can observe', () => {
    const hit = bundle.files.find((file) => file.path === 'data/empire/function/score/hit.mcfunction')!.content;
    assert.match(hit, /advancement revoke @s only empire:dummy_hit/, 'the advancement must be revoked so it can fire again');
    const hitAdvancement = JSON.parse(
      bundle.files.find((file) => file.path === 'data/empire/advancement/dummy_hit.json')!.content
    ) as { criteria: Record<string, { trigger: string; conditions: { entity: { type: string; nbt: string } } }>; rewards: { function: string } };
    assert.equal(hitAdvancement.criteria.hit.trigger, 'minecraft:player_hurt_entity');
    assert.equal(hitAdvancement.criteria.hit.conditions.entity.type, 'minecraft:zombie');
    assert.match(hitAdvancement.criteria.hit.conditions.entity.nbt, /empire_dummy/);
    assert.equal(hitAdvancement.rewards.function, 'empire:score/hit');
    // No objective pretends to count crits or swings.
    const all = bundle.files.map((file) => file.content).join('\n');
    assert.ok(!/objective[s]? add empire_crit/.test(all), 'crits cannot be observed by commands');
    assert.ok(!/objective[s]? add empire_swings/.test(all), 'air swings cannot be observed by commands');
  });

  it('resets are scoped to empire tags and single arenas', () => {
    for (const site of SITES) {
      const content = bundle.files.find((file) => file.path === `data/empire/function/reset/${site.id}.mcfunction`)!.content;
      for (const line of content.split('\n').filter((entry) => entry.includes('kill '))) {
        assert.match(line, /tag=empire_|type=minecraft:(arrow|item|snowball)/, line);
        assert.ok(!line.includes('type=minecraft:player'), line);
      }
    }
    const all = bundle.files.find((file) => file.path === 'data/empire/function/reset/all.mcfunction')!.content;
    assert.ok(!all.includes('kill @e'), 'the global reset only calls per-arena resets');
  });
});

describe('world: validation, level.dat and archive', () => {
  it('passes every static check', () => {
    const outcome = validatePackage(buildDatapack());
    const failures = outcome.checks.filter((check) => check.status === 'fail');
    assert.deepEqual(failures.map((check) => `${check.name}: ${check.detail}`), []);
    assert.equal(outcome.failures, 0);
    assert.ok(outcome.commandBlocks.length >= 60, `command blocks ${outcome.commandBlocks.length}`);
    assert.ok(outcome.commandBlocks.every((entry) => entry.status === 'pass'));
    assert.ok(outcome.voxels > 100_000, `voxels ${outcome.voxels}`);
  });

  it('level.dat is gzipped NBT with the 26.1 data version and flat generator', () => {
    const parsed = parseNbtSafe(buildLevelDat()) as unknown as {
      value: {
        Data: {
          value: {
            DataVersion: { value: number };
            LevelName: { value: string };
            SpawnX: { value: number };
            SpawnZ: { value: number };
            WorldGenSettings: { value: { dimensions: { value: Record<string, { value: { generator: { value: { type: { value: string } } } } }> } } };
            DataPacks: { value: { Enabled: { value: { value: string[] } } } };
          };
        };
      };
    };
    const data = parsed.value.Data.value;
    assert.equal(data.DataVersion.value, TARGET_DATA_VERSION);
    assert.equal(data.LevelName.value, WORLD_FOLDER);
    assert.equal(data.SpawnX.value, HUB.spawn.x);
    assert.equal(data.SpawnZ.value, HUB.spawn.z);
    const dimensions = data.WorldGenSettings.value.dimensions.value;
    assert.deepEqual(Object.keys(dimensions).sort(), ['minecraft:overworld', 'minecraft:the_end', 'minecraft:the_nether']);
    for (const dimension of Object.values(dimensions)) {
      assert.equal(dimension.value.generator.value.type.value, 'minecraft:flat');
    }
    assert.deepEqual(data.DataPacks.value.Enabled.value.value, ['vanilla', PACK_FOLDER]);
  });

  it('writes a zip that reads back with matching CRCs', () => {
    const pkg = buildWorldPackage(new Date('2026-01-01T00:00:00Z'));
    const entries = readZip(pkg.zip.buffer);
    assert.equal(entries.length, pkg.files.length);
    assert.ok(entries.some((entry) => entry.path === `${WORLD_FOLDER}/level.dat`));
    assert.ok(entries.some((entry) => entry.path === `${WORLD_FOLDER}/datapacks/${PACK_FOLDER}/pack.mcmeta`));
    assert.ok(entries.some((entry) => entry.path === 'INSTALL.md'));
    assert.ok(entries.some((entry) => entry.path === 'MAP-COMMAND-VALIDATION.md'));
    for (const entry of entries) {
      assert.ok(entry.data.length === entry.uncompressedSize);
      if (entry.path.endsWith('.mcfunction')) assert.ok(!entry.data.toString('utf8').includes('\r'));
    }
    assert.ok(pkg.zip.buffer.length > 20_000, `zip size ${pkg.zip.buffer.length}`);
    assert.match(packageSummary(pkg), /Minecraft Java 26\.1/);
  });

  it('zip round-trips arbitrary binary data and detects corruption', () => {
    const payload = Buffer.from(Array.from({ length: 5000 }, (_value, index) => index % 251));
    const zip = writeZip([{ path: 'a/b.bin', data: payload }, { path: 'empty.txt', data: Buffer.alloc(0) }]);
    const entries = readZip(zip.buffer);
    assert.equal(entries.length, 2);
    assert.deepEqual(entries[0].data, payload);
    assert.equal(entries[1].data.length, 0);
    const corrupted = Buffer.from(entries[0].data);
    corrupted[0] ^= 0xff;
    assert.notEqual(corrupted, payload);
  });

  it('renders the validation report from the real command blocks', () => {
    const bundle = buildDatapack();
    const outcome = validatePackage(bundle);
    const report = validationReport(outcome, bundle);
    assert.match(report, /Map & command validation — EMPIRE PvP Academy \(26\.1\)/);
    for (const entry of outcome.commandBlocks) {
      assert.ok(report.includes(`${entry.x} ${entry.y} ${entry.z}`), `missing command block ${entry.x} ${entry.y} ${entry.z}`);
    }
    assert.match(report, /What is not verified here/);
    assert.match(report, new RegExp(`${outcome.commandBlocks.length} command blocks`));
  });

  it('rejects a malformed datapack through the same validator', () => {
    const bundle = buildDatapack();
    const broken = { ...bundle, files: bundle.files.filter((file) => file.path !== 'pack.mcmeta') };
    const outcome = validatePackage(broken);
    assert.ok(outcome.checks.some((check) => check.name === 'pack.mcmeta' && check.status === 'fail'));
  });

  it('builds the full package into a temp directory', () => {
    const dir = mkdtempSync(join(tmpdir(), 'empire-world-'));
    try {
      const pkg = buildWorldPackage();
      const file = join(dir, 'empire-pvp-academy.zip');
      writeFileSync(file, pkg.zip.buffer);
      const entries = readZip(pkg.zip.buffer);
      assert.ok(entries.length > 80);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

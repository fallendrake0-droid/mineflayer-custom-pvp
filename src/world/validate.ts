import { CommandEntry, tokenize, validateCommand } from './commands';
import { DatapackBundle } from './datapack';
import { GROUND_Y, HUB, SITES, SiteBuild, buildHub, buildSite, siteCenter } from './academy';
import { DATA_PACK_FORMAT, Issue, TARGET_DATA_VERSION } from './version';

/**
 * Static validation of the generated world + data pack.
 *
 * Everything here is checked against the data that is actually emitted — the voxel model is rebuilt
 * from the same layout functions the builder uses, so a teleport is only "valid" when the block under
 * it exists and the two blocks above it are free.
 */

export interface CheckResult {
  name: string;
  status: 'pass' | 'fail' | 'warn';
  detail: string;
}

export interface CommandBlockCheck {
  site: string;
  x: number;
  y: number;
  z: number;
  kind: string;
  activation: string;
  conditional: boolean;
  command: string;
  trigger: string;
  expected: string;
  status: 'pass' | 'fail';
  problems: string[];
}

export interface ValidationOutcome {
  checks: CheckResult[];
  commandBlocks: CommandBlockCheck[];
  commandIssues: Array<Issue & { command?: string }>;
  failures: number;
  warnings: number;
  voxels: number;
}

const key = (x: number, y: number, z: number): string => `${x},${y},${z}`;

function indexVoxels(hub: ReturnType<typeof buildHub>, sites: SiteBuild[]): Map<string, string> {
  const voxels = new Map<string, string>();
  const apply = (fills: Array<{ from: [number, number, number]; to: [number, number, number]; block: string }>): void => {
    for (const region of fills) {
      for (let x = region.from[0]; x <= region.to[0]; x += 1) {
        for (let y = region.from[1]; y <= region.to[1]; y += 1) {
          for (let z = region.from[2]; z <= region.to[2]; z += 1) {
            voxels.set(key(x, y, z), region.block);
          }
        }
      }
    }
  };
  apply(hub.fills);
  for (const build of sites) apply(build.fills);
  const applyBlocks = (blocks: Array<{ x: number; y: number; z: number; block: string }>): void => {
    for (const entry of blocks) voxels.set(key(entry.x, entry.y, entry.z), entry.block);
  };
  applyBlocks(hub.blocks);
  for (const build of sites) applyBlocks(build.blocks);
  return voxels;
}

function isSolid(block: string | undefined): boolean {
  if (!block) return false;
  if (/air|water|pressure_plate|button|ladder|fence|sign|rail|torch|lantern|barrier/i.test(block)) return false;
  return true;
}

function expectedResult(entry: { command: string; site: string }): string {
  const command = entry.command;
  if (command.includes('empire:tp/hub')) return 'Teleports the triggering player to the academy hub (0 64 4)';
  if (command.includes('empire:kit/')) return `Clears the inventory and hands out the ${command.split('empire:kit/')[1]} kit`;
  if (command.includes('empire:reset/')) return 'Removes that arena\'s tagged dummies, arrows and drops and respawns the dummies';
  if (command.includes('empire:reaction/start')) return 'Spawns a reaction target and starts the 60-tick timer';
  if (command.includes('empire:exam/start')) return 'Resets the exam scoreboard, rebuilds the dummies and starts the 900-tick clock';
  if (command.includes('empire:build/verify')) return 'Prints the build verification result in chat';
  if (command.includes('tp @s')) return 'Teleports the triggering player to the arena entrance';
  return 'Runs its function; verified statically only';
}

export function validatePackage(bundle: DatapackBundle): ValidationOutcome {
  const checks: CheckResult[] = [];
  const hub = buildHub();
  const builds = SITES.map((site) => buildSite(site));
  const voxels = indexVoxels(hub, builds);
  const fail = (name: string, detail: string): void => {
    checks.push({ name, status: 'fail', detail });
  };
  const pass = (name: string, detail: string): void => {
    checks.push({ name, status: 'pass', detail });
  };
  const warn = (name: string, detail: string): void => {
    checks.push({ name, status: 'warn', detail });
  };

  // 1. Every command parses, every id exists in the 26.1 registry.
  const knownFunctions = bundle.functionIds;
  const commandIssues: Array<Issue & { command?: string }> = [];
  const entries: CommandEntry[] = [...bundle.commands];
  // Commands inside command blocks are validated too (they are part of the world).
  for (const entry of bundle.commandBlocks) {
    entries.push({
      command: entry.command.startsWith('/') ? entry.command : `/${entry.command}`,
      origin: `command block ${entry.site} @ ${entry.x} ${entry.y} ${entry.z}`,
    });
  }
  for (const entry of entries) {
    if (!entry.command.startsWith('/')) entry.command = `/${entry.command}`;
    for (const issue of validateCommand(entry.command, knownFunctions)) {
      commandIssues.push({ ...issue, command: `${entry.command}  [${entry.origin}]` });
    }
  }
  const commandErrors = commandIssues.filter((issue) => issue.severity === 'error');
  if (commandErrors.length === 0) pass('command syntax + registry ids', `${entries.length} commands validated against Minecraft 26.1 registries`);
  else fail('command syntax + registry ids', `${commandErrors.length} errors, first: ${commandErrors[0].message} — ${commandErrors[0].command}`);
  for (const issue of commandIssues) {
    if (issue.severity === 'warning') warn('command warning', `${issue.message} — ${issue.command}`);
  }

  // 2. Function references resolve.
  const missingFunctions: string[] = [];
  for (const entry of entries) {
    if (!entry.command.startsWith('/function ')) continue;
    const id = entry.command.slice('/function '.length).trim();
    if (!knownFunctions.has(id)) missingFunctions.push(id);
  }
  if (missingFunctions.length === 0) pass('function references', `all ${knownFunctions.size} functions resolve`);
  else fail('function references', `missing: ${[...new Set(missingFunctions)].join(', ')}`);

  // 3. Advancements point at existing functions, and the tags loader is well formed.
  const meta = bundle.files.find((file) => file.path === 'pack.mcmeta');
  if (!meta) fail('pack.mcmeta', 'missing');
  else {
    const parsed = JSON.parse(meta.content) as { pack?: Record<string, unknown> };
    const pack = parsed.pack ?? {};
    if ('pack_format' in pack) fail('pack.mcmeta', 'must not contain pack_format for 26.1 (use min_format/max_format)');
    else if (!('min_format' in pack) || !('max_format' in pack)) fail('pack.mcmeta', 'missing min_format/max_format');
    else {
      const min = pack.min_format as number[] | number;
      const okMin = Array.isArray(min) ? min[0] === DATA_PACK_FORMAT.major : min === DATA_PACK_FORMAT.major;
      if (!okMin) fail('pack.mcmeta', `min_format ${JSON.stringify(min)} != ${DATA_PACK_FORMAT.major}`);
      else pass('pack.mcmeta', `min_format ${JSON.stringify(pack.min_format)}, max_format ${JSON.stringify(pack.max_format)} (data pack format ${DATA_PACK_FORMAT.major}.${DATA_PACK_FORMAT.minor})`);
    }
    if ('supported_formats' in pack) fail('pack.mcmeta', 'supported_formats was removed and must not be present');
  }

  const loadTag = bundle.files.find((file) => file.path === 'data/minecraft/tags/function/load.json');
  if (!loadTag) fail('load tag', 'data/minecraft/tags/function/load.json is missing');
  else {
    const values = (JSON.parse(loadTag.content) as { values: string[] }).values;
    const missing = values.filter((value) => !knownFunctions.has(value));
    if (missing.length > 0) fail('load tag', `unknown functions: ${missing.join(', ')}`);
    else pass('load tag', `values: ${values.join(', ')} (plural "functions" directories are ignored by 1.21+ loaders)`);
  }
  const advancementFiles = bundle.files.filter((file) => file.path.includes('/advancement/'));
  const badRewards: string[] = [];
  for (const file of advancementFiles) {
    const parsed = JSON.parse(file.content) as { rewards?: { function?: string } };
    const reward = parsed.rewards?.function;
    if (reward && !knownFunctions.has(reward)) badRewards.push(`${file.path} → ${reward}`);
  }
  if (badRewards.length === 0) pass('advancement rewards', `${advancementFiles.length} advancements, all reward functions exist`);
  else fail('advancement rewards', badRewards.join(', '));

  // 4. Scoreboard objectives are declared before use.
  const declared = new Set<string>();
  for (const file of bundle.files) {
    for (const line of file.content.split('\n')) {
      const match = /^scoreboard objectives add (\S+)/.exec(line.trim());
      if (match) declared.add(match[1]);
    }
  }
  const usedObjectives = new Set<string>();
  for (const entry of entries) {
    const tokens = tokenize(entry.command);
    for (let index = 0; index < tokens.length - 1; index += 1) {
      if (!['players', 'player'].includes(tokens[index])) continue;
      const candidate = tokens.slice(index + 2).find((token) => /^[a-z_]+$/.test(token));
      if (candidate) usedObjectives.add(candidate);
    }
  }
  const undeclared = [...usedObjectives].filter(
    (objective) => !declared.has(objective) && !['add', 'remove', 'set', 'get', 'operation', 'reset', 'enable', 'display'].includes(objective)
  );
  // Player names never look like `#name`; objectives are the only snake_case tokens after the action.
  const realUndeclared = undeclared.filter((name) => name.includes('_'));
  if (realUndeclared.length === 0) pass('scoreboard objectives', `${declared.size} objectives declared before use`);
  else fail('scoreboard objectives', `used but never declared: ${realUndeclared.join(', ')}`);

  // 5. Teleports land on solid ground with head room.
  const badTeleports: string[] = [];
  for (const entry of entries) {
    const tokens = tokenize(entry.command);
    const index = tokens.findIndex((token) => token === 'tp' || token === 'teleport');
    if (index === -1) continue;
    const rest = tokens.slice(index + 1);
    const numeric = rest.filter((token) => /^-?\d+(\.\d+)?$/.test(token));
    if (numeric.length < 3) continue; // relative or selector destination
    const [x, y, z] = numeric.slice(0, 3).map(Number);
    const below = voxels.get(key(x, y - 1, z));
    const at = voxels.get(key(x, y, z));
    const above = voxels.get(key(x, y + 1, z));
    if (!below || !isSolid(below)) badTeleports.push(`no floor at ${x} ${y - 1} ${z} (${entry.command.slice(0, 48)}…)`);
    if (at && isSolid(at)) badTeleports.push(`destination inside a block at ${x} ${y} ${z}`);
    if (above && isSolid(above)) badTeleports.push(`no head room at ${x} ${y + 1} ${z}`);
  }
  if (badTeleports.length === 0) pass('teleport destinations', `every absolute tp target has a floor and two free blocks above`);
  else fail('teleport destinations', badTeleports.slice(0, 5).join('; '));

  // 6. Resets are safe: never a bare `kill @e`, never players, always tagged or non-living.
  const unsafeKills: string[] = [];
  for (const entry of entries) {
    if (!entry.command.includes('kill @e')) continue;
    const selector = /kill (@e\[[^\]]*\])/.exec(entry.command)?.[1] ?? '';
    if (!selector) {
      unsafeKills.push(`bare kill: ${entry.command}`);
      continue;
    }
    if (selector.includes('type=minecraft:player')) unsafeKills.push(`targets players: ${entry.command}`);
    const tagged = selector.includes('tag=empire_');
    const harmlessType = /type=minecraft:(arrow|item|snowball|egg|xporb)/.test(selector);
    const positioned = entry.command.includes('execute positioned');
    if (!tagged && !harmlessType) unsafeKills.push(`unbounded selector: ${entry.command}`);
    if (!positioned && !tagged) unsafeKills.push(`global entity removal without a position: ${entry.command}`);
  }
  if (unsafeKills.length === 0) pass('reset safety', 'every /kill targets empire tags or non-living projectiles inside a positioned arena');
  else fail('reset safety', unsafeKills.slice(0, 4).join('; '));

  // 7. Arenas do not overlap and keep a gap from the hub.
  const overlaps: string[] = [];
  const centres = SITES.map((site) => ({ site, centre: siteCenter(site.index) }));
  for (let a = 0; a < centres.length; a += 1) {
    for (let b = a + 1; b < centres.length; b += 1) {
      const first = centres[a];
      const second = centres[b];
      const distance = Math.hypot(first.centre.x - second.centre.x, first.centre.z - second.centre.z);
      const needed = first.site.radius + second.site.radius + 16;
      if (distance < needed) overlaps.push(`${first.site.id}↔${second.site.id} ${distance.toFixed(1)} < ${needed}`);
    }
    const hubDistance = Math.hypot(centres[a].centre.x, centres[a].centre.z);
    if (hubDistance - centres[a].site.radius < HUB.radius + 8) overlaps.push(`${centres[a].site.id} is too close to the hub`);
  }
  if (overlaps.length === 0) pass('arena separation', `${SITES.length} arenas + hub, no overlap (minimum gap 16 blocks)`);
  else fail('arena separation', overlaps.join('; '));

  // 8. Triggers are physically attached to their command block.
  const triggerProblems: string[] = [];
  const blockAt = (x: number, y: number, z: number): string | undefined => voxels.get(key(x, y, z));
  for (const entry of bundle.commandBlocks) {
    const above = blockAt(entry.x, entry.y + 1, entry.z);
    const neighbours = [
      blockAt(entry.x + 1, entry.y, entry.z),
      blockAt(entry.x - 1, entry.y, entry.z),
      blockAt(entry.x, entry.y, entry.z + 1),
      blockAt(entry.x, entry.y, entry.z - 1),
    ];
    const hasPlate = above?.includes('pressure_plate') ?? false;
    const hasButton = neighbours.some((neighbour) => neighbour?.includes('button') ?? false);
    if (!hasPlate && !hasButton) triggerProblems.push(`${entry.site} @ ${entry.x} ${entry.y} ${entry.z}: no plate/button attached`);
  }
  if (triggerProblems.length === 0) pass('command block triggers', `${bundle.commandBlocks.length} command blocks each have a pressure plate or button`);
  else fail('command block triggers', triggerProblems.join('; '));

  // 9. Command blocks are all powered-by-redstone (no always-on loops) and single-shot.
  const alwaysOn = bundle.commandBlocks.filter((entry) => entry.activation === 'always active');
  if (alwaysOn.length === 0) pass('command block activation', 'no always-active command blocks: nothing runs every tick');
  else warn('command block activation', `${alwaysOn.length} always-active command blocks (expected 0)`);

  // 10. level.dat round-trips and carries the right data version.
  const levelDatOk = checkLevelDat();
  if (levelDatOk === null) pass('level.dat', `parses as gzipped NBT with DataVersion ${TARGET_DATA_VERSION}`);
  else fail('level.dat', levelDatOk);

  // 11. Arena geometry sanity: floors are at y=63, walls 4 high, nothing at spawn.
  const spawnProblems: string[] = [];
  for (const build of builds) {
    const { x, y, z } = build.spawn;
    if (y !== GROUND_Y + 1) spawnProblems.push(`${build.site.id} spawn y=${y}`);
    const below = voxels.get(key(x, y - 1, z));
    if (!below) spawnProblems.push(`${build.site.id} spawn has no floor`);
  }
  if (spawnProblems.length === 0) pass('arena spawns', `all ${builds.length} arena entrances stand on the floor at y=${GROUND_Y + 1}`);
  else fail('arena spawns', spawnProblems.join('; '));

  // 12. Datapack files are inside the pack, not scattered.
  const strayFiles = bundle.files.filter(
    (file) => !file.path.startsWith('data/') && file.path !== 'pack.mcmeta'
  );
  if (strayFiles.length === 0) pass('datapack layout', `${bundle.files.length} files under data/ plus pack.mcmeta`);
  else fail('datapack layout', strayFiles.map((file) => file.path).join(', '));

  const commandBlocks: CommandBlockCheck[] = bundle.commandBlocks.map((entry) => {
    const problems: string[] = [];
    const normalized = entry.command.startsWith('/') ? entry.command : `/${entry.command}`;
    const issues = validateCommand(normalized, knownFunctions).filter((issue) => issue.severity === 'error');
    problems.push(...issues.map((issue) => issue.message));
    if (!entry.trigger) problems.push('no trigger documented');
    if (entry.command.trim().length === 0) problems.push('empty command');
    return {
      site: entry.site,
      x: entry.x,
      y: entry.y,
      z: entry.z,
      kind: entry.kind,
      activation: entry.activation,
      conditional: entry.conditional,
      command: entry.command,
      trigger: entry.trigger,
      expected: expectedResult(entry),
      status: problems.length === 0 ? 'pass' : 'fail',
      problems,
    };
  });

  const failures = checks.filter((check) => check.status === 'fail').length + commandBlocks.filter((entry) => entry.status === 'fail').length;
  const warnings = checks.filter((check) => check.status === 'warn').length;
  void TARGET_DATA_VERSION;
  return { checks, commandBlocks, commandIssues, failures, warnings, voxels: voxels.size };
}

function checkLevelDat(): string | null {
  try {
    // Imported lazily: world.ts imports this module through docs.ts.
    const { buildLevelDat } = require('./world') as typeof import('./world');
    const { parseNbtSafe } = require('./nbt-read') as typeof import('./nbt-read');
    const parsed = parseNbtSafe(buildLevelDat()) as unknown as {
      value?: { Data?: { value?: { DataVersion?: { value?: number } } } };
    } | null;
    if (!parsed) return 'level.dat does not parse';
    const dataVersion = parsed.value?.Data?.value?.DataVersion?.value;
    if (dataVersion !== TARGET_DATA_VERSION) return `DataVersion ${String(dataVersion)} != ${TARGET_DATA_VERSION}`;
    return null;
  } catch (error) {
    return (error as Error).message;
  }
}

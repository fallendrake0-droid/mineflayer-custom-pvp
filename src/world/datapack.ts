import { CommandEntry, tokenize } from './commands';
import { Site, SiteBuild, allSites, blockId, buildHub, GROUND_Y, HUB } from './academy';
import { b, snbt } from './snbt';
import { DATA_PACK_FORMAT, GAMERULES, TARGET_VERSION, registrySummary } from './version';
import { KIT_ALIASES, listKits } from '../kits/catalog';
import { kitCommands, planKit } from '../kits/validate';

/**
 * Turns the academy layout into a data pack: functions, tags, advancements and the build script.
 *
 * Directory names are the singular ones used since 1.21: `data/<ns>/function/`,
 * `data/<ns>/advancement/`, `data/minecraft/tags/function/`.
 */

export interface DatapackFile {
  path: string;
  content: string;
}

export interface DatapackBundle {
  files: DatapackFile[];
  /** Function ids (`empire:build/site`) for cross-checking `/function` commands. */
  functionIds: Set<string>;
  /** Every command executed by the pack, with its origin. */
  commands: CommandEntry[];
  /** Every command block placed in the world. */
  commandBlocks: Array<{
    site: string;
    x: number;
    y: number;
    z: number;
    kind: string;
    activation: 'always active' | 'needs redstone';
    conditional: boolean;
    command: string;
    trigger: string;
    note: string;
  }>;
  counts: {
    blocks: number;
    commandBlocks: number;
    entities: number;
    fills: number;
  };
}

const NS = 'empire';
const SITE_INDEX = new Map<Site, number>(allSites().map((site, index) => [site, index]));

/** `minecraft:stone` → `stone` is never needed in commands but keeps ids short in reports. */
function f(lines: string[]): string {
  return `${lines.join('\n')}\n`;
}

/**
 * Kit functions, derived from the kit catalogue in `src/kits`.
 *
 * The full loadout (armour, offhand, hotbar, inventory, effects) comes from the same validated
 * definitions the bots and the dashboard use, so a kit cannot drift between the map and the trainer.
 * The nine original ids survive as alias functions that call their replacement.
 */
type KitSummary = { items: Array<{ id: string; count?: number }>; enchants?: Array<{ id: string; level: number }>; notes: string };

const CANONICAL_KITS: Record<string, KitSummary> = Object.fromEntries(
  listKits().map((kit) => {
    const plan = planKit(kit);
    return [
      kit.id,
      {
        items: plan.items.map((entry) => ({ id: entry.item.id, count: entry.item.count ?? 1 })),
        enchants: plan.items.flatMap((entry) => entry.item.enchants ?? []).slice(0, 4),
        notes: `${kit.name} — ${kit.notes}`,
      },
    ];
  })
);

export const KITS: Record<string, KitSummary> = {
  ...CANONICAL_KITS,
  ...Object.fromEntries(
    Object.entries(KIT_ALIASES).map(([alias, target]) => [
      alias,
      { items: CANONICAL_KITS[target]?.items ?? [], notes: `alias for ${target}` },
    ])
  ),
};

function objectiveLines(): string[] {
  return [
    'scoreboard objectives add empire_hits dummy {"text":"Dummy hits"}',
    'scoreboard objectives add empire_site_hits dummy {"text":"Arena hits this visit"}',
    'scoreboard objectives add empire_deaths deathCount {"text":"Deaths"}',
    'scoreboard objectives add empire_kills playerKillCount {"text":"Kills"}',
    'scoreboard objectives add empire_damage_dealt minecraft.custom:minecraft.damage_dealt {"text":"Damage dealt"}',
    'scoreboard objectives add empire_damage_taken minecraft.custom:minecraft.damage_taken {"text":"Damage taken"}',
    'scoreboard objectives add empire_jumps minecraft.custom:minecraft.jump {"text":"Jumps"}',
    'scoreboard objectives add empire_sprint minecraft.custom:minecraft.sprint_one_cm {"text":"Sprint (cm)"}',
    'scoreboard objectives add empire_site dummy {"text":"Arena id"}',
    'scoreboard objectives add empire_timer dummy {"text":"Timer"}',
    'scoreboard objectives add empire_reaction dummy {"text":"Reaction (ticks)"}',
    'scoreboard objectives add empire_state dummy {"text":"State"}',
    'scoreboard objectives add empire_kit dummy {"text":"Selected kit"}',
    'scoreboard objectives setdisplay sidebar empire_site_hits',
  ];
}

function gameruleLines(): string[] {
  return Object.entries(GAMERULES).map(([rule, value]) => `gamerule ${rule} ${value}`);
}

/** Build one command block `setblock` command. */
export function commandBlockCommand(entry: {
  x: number;
  y: number;
  z: number;
  kind: 'impulse' | 'chain' | 'repeat';
  command: string;
  needsRedstone: boolean;
  conditional: boolean;
}): string {
  const blockName = { impulse: 'command_block', chain: 'chain_command_block', repeat: 'repeating_command_block' }[entry.kind];
  const states = `facing=up,conditional=${entry.conditional ? 'true' : 'false'}`;
  const command = entry.command.startsWith('/') ? entry.command.slice(1) : entry.command;
  const nbt = snbt({
    Command: command,
    auto: b(entry.needsRedstone ? 0 : 1),
    TrackOutput: b(0),
  });
  return `setblock ${entry.x} ${entry.y} ${entry.z} minecraft:${blockName}[${states}]${nbt}`;
}

export function buildDatapack(): DatapackBundle {
  const files: DatapackFile[] = [];
  const commands: CommandEntry[] = [];
  const commandBlocks: DatapackBundle['commandBlocks'] = [];
  let blockCount = 0;
  let entityCount = 0;
  let fillCount = 0;

  const sites = allSites().map((site) => buildSiteCached(site));
  const hub = buildHub();

  const addCommands = (list: string[], origin: string): void => {
    for (const command of list) {
      // Commands are stored in their canonical `/` form; the builder strips the slash when it has to
      // embed one inside a command block's NBT.
      commands.push({ command: command.startsWith('/') ? command : `/${command}`, origin });
    }
  };

  // ---- pack.mcmeta -----------------------------------------------------------------------
  files.push({
    path: 'pack.mcmeta',
    content: `${JSON.stringify(
      {
        pack: {
          description: [
            { text: 'EMPIRE PvP Academy', color: 'gold' },
            { text: '\n17 arenas, command blocks and scoreboards for Minecraft Java ' + TARGET_VERSION, color: 'gray' },
          ],
          min_format: [DATA_PACK_FORMAT.major, DATA_PACK_FORMAT.minor],
          max_format: DATA_PACK_FORMAT.major,
        },
      },
      null,
      2
    )}\n`,
  });

  // ---- build functions --------------------------------------------------------------------
  const buildHubLines: string[] = [];
  buildHubLines.push(`# EMPIRE hub build — generated for Minecraft ${TARGET_VERSION}. Run: /function empire:build/hub`);
  buildHubLines.push('forceload add -32 -32 32 32');
  for (const region of hub.fills) {
    buildHubLines.push(`fill ${region.from.join(' ')} ${region.to.join(' ')} minecraft:${region.block.replace('minecraft:', '')}`);
    fillCount += 1;
  }
  for (const entry of hub.blocks) {
    buildHubLines.push(`setblock ${entry.x} ${entry.y} ${entry.z} ${blockId(entry)}${entry.nbt ? entry.nbt : ''}`);
    blockCount += 1;
  }
  for (const entry of hub.commandBlocks) {
    buildHubLines.push(commandBlockCommand(entry));
    commandBlocks.push({
      site: 'hub',
      x: entry.x,
      y: entry.y,
      z: entry.z,
      kind: entry.kind,
      activation: entry.needsRedstone ? 'needs redstone' : 'always active',
      conditional: entry.conditional,
      command: entry.command,
      trigger: entry.trigger,
      note: entry.note,
    });
    blockCount += 1;
  }
  for (const entry of hub.summons) {
    buildHubLines.push(`summon ${entry.entity} ${entry.x} ${entry.y} ${entry.z} ${entry.nbt}`);
    entityCount += 1;
  }
  buildHubLines.push('forceload remove -32 -32 32 32');
  buildHubLines.push('scoreboard players set #hub empire_state 1');
  addCommands(buildHubLines.filter((line) => line.startsWith('/') || /^(fill|setblock|summon|forceload|scoreboard|gamerule|kill|execute|tp)\b/.test(line)), 'empire:build/hub');
  files.push({ path: `data/${NS}/function/build/hub.mcfunction`, content: f(buildHubLines) });

  const siteFunctionIds: string[] = [];
  for (const build of sites) {
    const site = build.site;
    const lines: string[] = [];
    const half = site.radius + 2;
    lines.push(`# ${site.name} — generated for Minecraft ${TARGET_VERSION}`);
    lines.push(`forceload add ${build.center.x - half} ${build.center.z - half} ${build.center.x + half} ${build.center.z + half}`);
    const origin = `empire:build/arena_${site.id}`;
    for (const region of build.fills) {
      lines.push(`fill ${region.from.join(' ')} ${region.to.join(' ')} minecraft:${region.block.replace('minecraft:', '')}`);
      fillCount += 1;
    }
    for (const entry of build.blocks) {
      lines.push(`setblock ${entry.x} ${entry.y} ${entry.z} ${blockId(entry)}${entry.nbt ? entry.nbt : ''}`);
      blockCount += 1;
    }
    for (const entry of build.commandBlocks) {
      lines.push(commandBlockCommand(entry));
      commandBlocks.push({
        site: site.id,
        x: entry.x,
        y: entry.y,
        z: entry.z,
        kind: entry.kind,
        activation: entry.needsRedstone ? 'needs redstone' : 'always active',
        conditional: entry.conditional,
        command: entry.command,
        trigger: entry.trigger,
        note: entry.note,
      });
      blockCount += 1;
    }
    for (const entry of build.summons) {
      lines.push(`summon ${entry.entity} ${entry.x} ${entry.y} ${entry.z} ${entry.nbt}`);
      entityCount += 1;
    }
    lines.push(`forceload remove ${build.center.x - half} ${build.center.z - half} ${build.center.x + half} ${build.center.z + half}`);
    addCommands(
      lines.filter((line) => /^(fill|setblock|summon|forceload)\b/.test(line)),
      origin
    );
    const functionId = `empire:build/arena_${site.id}`;
    siteFunctionIds.push(functionId);
    files.push({ path: `data/${NS}/function/build/arena_${site.id}.mcfunction`, content: f(lines) });
  }

  const buildAll = [
    '# Builds the whole academy. Run once as an operator: /function empire:build/site',
    'scoreboard players set #built empire_state 0',
    'function empire:build/hub',
    ...siteFunctionIds.map((id) => `function ${id}`),
    'scoreboard players set #built empire_state 1',
    'tellraw @a {"text":"[EMPIRE] Academy built: 17 arenas + hub. Use /function empire:tp/hub","color":"gold"}',
  ];
  addCommands(buildAll.filter((line) => line.startsWith('function') || line.startsWith('scoreboard')), 'empire:build/site');
  files.push({ path: `data/${NS}/function/build/site.mcfunction`, content: f(buildAll) });

  // ---- teleport functions ------------------------------------------------------------------
  const hubSpawn = HUB.spawn;
  files.push({
    path: `data/${NS}/function/tp/hub.mcfunction`,
    content: f([
      '# Back to the academy hub.',
      `tp @s ${hubSpawn.x} ${hubSpawn.y} ${hubSpawn.z} ${hubSpawn.yaw} 0`,
      'tag @s remove arena.active',
      'scoreboard players set @s empire_site -1',
      'scoreboard players set @s empire_site_hits 0',
      'effect give @s minecraft:instant_health 1 4 true',
      'title @s actionbar {"text":"EMPIRE hub","color":"gold"}',
    ]),
  });
  addCommands(
    [
      `tp @s ${hubSpawn.x} ${hubSpawn.y} ${hubSpawn.z} ${hubSpawn.yaw} 0`,
      'tag @s remove arena.active',
      'scoreboard players set @s empire_site -1',
      'scoreboard players set @s empire_site_hits 0',
      'effect give @s minecraft:instant_health 1 4 true',
      'title @s actionbar {"text":"EMPIRE hub","color":"gold"}',
    ],
    'empire:tp/hub'
  );

  for (const build of sites) {
    const site = build.site;
    const index = SITE_INDEX.get(site) ?? 0;
    const spawn = build.spawn;
    const lines = [
      `# Teleport into ${site.name}.`,
      `tp @s ${spawn.x} ${spawn.y} ${spawn.z} ${spawn.yaw} 0`,
      'tag @s add arena.active',
      'scoreboard players set @s empire_site ' + index,
      'scoreboard players set @s empire_site_hits 0',
      `tellraw @s {"text":"[${site.name}] ${site.summary.replace(/"/g, '\\"')}","color":"aqua"}`,
      `title @s subtitle {"text":"${site.instructions[0].replace(/"/g, '\\"')}","color":"gray"}`,
      'title @s title {"text":"' + site.name.replace(/"/g, '\\"') + '","color":"gold"}',
      `effect give @s minecraft:saturation 5 0 true`,
    ];
    files.push({ path: `data/${NS}/function/tp/${site.id}.mcfunction`, content: f(lines) });
    addCommands(lines.filter((line) => !line.startsWith('#')), `empire:tp/${site.id}`);
  }

  // ---- kits --------------------------------------------------------------------------------
  for (const kit of listKits()) {
    // Real slot placement: `clear` then one `item replace` per slot, so a kit is never merged with
    // whatever the player already carried and the hotbar order is exactly the catalogue's.
    const commands = kitCommands(kit.id, '@s');
    const lines = [
      `# ${kit.name} — ${kit.notes}`,
      `# difficulty ${kit.difficulty}/5 · strategy ${kit.strategy} · arenas ${kit.arenas.join(', ')}`,
      ...commands,
      'effect give @s minecraft:saturation 5 0 true',
      `title @s actionbar {"text":"Kit: ${kit.name}","color":"gold"}`,
    ];
    files.push({ path: `data/${NS}/function/kit/${kit.id}.mcfunction`, content: f(lines) });
    addCommands(commands, `empire:kit/${kit.id}`);
  }

  // ---- kit stations --------------------------------------------------------------------------
  // One function per station: remember the choice, reset the arena, teleport, then hand out the kit.
  // The order matters — resetting after the teleport would wipe the kit we just gave out.
  listKits().forEach((kit, index) => {
    const arena = kit.arenas[0] ?? 'bot';
    const lines = [
      `# Select ${kit.name} (${kit.category}, difficulty ${kit.difficulty}/5)`,
      `scoreboard players set @s empire_kit ${index + 1}`,
      `function ${NS}:reset/${arena}`,
      `function ${NS}:tp/${arena}`,
      `function ${NS}:kit/${kit.id}`,
      `title @s subtitle {"text":"${kit.name} — ${kit.strategy} strategy","color":"aqua"}`,
      'title @s title {"text":"Kit selected","color":"gold"}',
    ];
    files.push({ path: `data/${NS}/function/station/${kit.id}.mcfunction`, content: f(lines) });
    addCommands(lines.filter((line) => !line.startsWith('#')), `empire:station/${kit.id}`);
  });

  // Refill re-applies whatever the player selected last (scoreboard = station index).
  const refill = ['# Re-apply the last kit selected at a station', 'clear @s'];
  listKits().forEach((kit, index) => {
    refill.push(`execute as @s[scores={empire_kit=${index + 1}}] run function ${NS}:kit/${kit.id}`);
  });
  refill.push('tellraw @s {"text":"[Refill] loadout restored (select a kit first if this is empty)","color":"gray"}');
  files.push({ path: `data/${NS}/function/station/refill.mcfunction`, content: f(refill) });
  addCommands(refill.filter((line) => !line.startsWith('#')), 'empire:station/refill');

  const backToHub = [
    '# Return to the hub spawn point',
    `tp @s ${HUB.spawn.x} ${HUB.spawn.y} ${HUB.spawn.z} ${HUB.spawn.yaw} 0`,
    'effect give @s minecraft:instant_health 1 4 true',
    'title @s actionbar {"text":"Hub","color":"gold"}',
  ];
  files.push({ path: `data/${NS}/function/station/return.mcfunction`, content: f(backToHub) });
  addCommands(backToHub.filter((line) => !line.startsWith('#')), 'empire:station/return');

  // Backwards compatibility: the nine ids shipped with the first world release still work.
  for (const [alias, target] of Object.entries(KIT_ALIASES)) {
    const lines = [`# Alias kept for older dashboards: ${alias} → ${target}`, `function ${NS}:kit/${target}`];
    files.push({ path: `data/${NS}/function/kit/${alias}.mcfunction`, content: f(lines) });
    addCommands([`function ${NS}:kit/${target}`], `empire:kit/${alias}`);
  }

  // ---- resets ------------------------------------------------------------------------------
  const resetDummySummons = (build: SiteBuild): string[] =>
    build.summons
      .filter((entry) => entry.entity === 'minecraft:zombie')
      .map((entry) => `summon ${entry.entity} ${entry.x} ${entry.y} ${entry.z} ${entry.nbt}`);

  for (const build of sites) {
    const site = build.site;
    const { x: cx, z: cz } = build.center;
    const radius = site.radius + 4;
    const lines = [
      `# Reset ${site.name}. Only empire tags and in-arena arrows/items are removed.`,
      `execute positioned ${cx} ${GROUND_Y} ${cz} run kill @e[type=minecraft:zombie,tag=empire_dummy,tag=empire_${site.id}]`,
      `execute positioned ${cx} ${GROUND_Y} ${cz} run kill @e[type=minecraft:arrow,distance=..${radius}]`,
      `execute positioned ${cx} ${GROUND_Y} ${cz} run kill @e[type=minecraft:item,distance=..${radius}]`,
      `execute positioned ${cx} ${GROUND_Y} ${cz} run kill @e[type=minecraft:snowball,distance=..${radius}]`,
      ...resetDummySummons(build),
      'scoreboard players set @a[tag=arena.active] empire_site_hits 0',
      `tellraw @a[tag=arena.active] {"text":"[${site.name}] Arena reset","color":"green"}`,
    ];
    files.push({ path: `data/${NS}/function/reset/${site.id}.mcfunction`, content: f(lines) });
    addCommands(
      lines.filter((line) => !line.startsWith('#')),
      `empire:reset/${site.id}`
    );
  }
  const resetAll = [
    '# Reset every arena (safe: only empire-tagged dummies, arrows, items and snowballs).',
    ...allSites().map((site) => `function empire:reset/${site.id}`),
    'tellraw @a {"text":"[EMPIRE] All arenas reset","color":"gold"}',
  ];
  files.push({ path: `data/${NS}/function/reset/all.mcfunction`, content: f(resetAll) });
  addCommands(resetAll.filter((line) => line.startsWith('function')), 'empire:reset/all');

  // ---- scoring -----------------------------------------------------------------------------
  const scoreInit = ['# Scoreboards: only quantities vanilla can observe.', ...objectiveLines()];
  files.push({ path: `data/${NS}/function/score/init.mcfunction`, content: f(scoreInit) });
  addCommands(scoreInit.filter((line) => !line.startsWith('#')), 'empire:score/init');

  const scoreHit = [
    '# Runs when a player damages an empire dummy (advancement reward).',
    'scoreboard players add @s empire_hits 1',
    'scoreboard players add @s empire_site_hits 1',
    'execute if entity @e[type=minecraft:zombie,tag=empire_reaction,distance=..6] run function empire:reaction/hit',
    'title @s actionbar {"text":"Hit!","color":"aqua"}',
    'advancement revoke @s only empire:dummy_hit',
  ];
  files.push({ path: `data/${NS}/function/score/hit.mcfunction`, content: f(scoreHit) });
  addCommands(scoreHit.filter((line) => !line.startsWith('#')), 'empire:score/hit');

  const scoreKill = [
    '# Runs when a player kills an empire dummy.',
    'tellraw @s {"text":"Dummy down","color":"gold"}',
    'advancement revoke @s only empire:dummy_kill',
  ];
  files.push({ path: `data/${NS}/function/score/kill.mcfunction`, content: f(scoreKill) });
  addCommands(scoreKill.filter((line) => !line.startsWith('#')), 'empire:score/kill');

  // ---- reaction arena ---------------------------------------------------------------------
  const reactionSite = sites.find((build) => build.site.id === 'reaction');
  const reactionDummy = reactionSite?.summons.find((entry) => entry.entity === 'minecraft:zombie');
  if (reactionSite && reactionDummy) {
    const { x: cx, z: cz } = reactionSite.center;
    const start = [
      '# Reaction drill: 60 ticks to hit the spawned target.',
      'scoreboard players set #reaction empire_timer 60',
      'kill @e[type=minecraft:zombie,tag=empire_reaction]',
      `summon minecraft:zombie ${cx} ${GROUND_Y + 1} ${cz - 4} {CustomName:'{"text":"HIT ME","color":"red"}',CustomNameVisible:1b,NoAI:1b,Silent:1b,PersistenceRequired:1b,Fire:-1s,Tags:["empire_dummy","empire_reaction"]}`,
      'tellraw @a[tag=arena.active] {"text":"Target spawned — 60 ticks!","color":"red"}',
      'schedule function empire:reaction/tick 1t',
    ];
    const tick = [
      '# Countdown for the reaction drill.',
      'scoreboard players remove #reaction empire_timer 1',
      'execute if score #reaction empire_timer matches 1.. run schedule function empire:reaction/tick 1t',
      'execute if score #reaction empire_timer matches ..0 run function empire:reaction/miss',
    ];
    const miss = [
      '# Timer expired without a hit.',
      'kill @e[type=minecraft:zombie,tag=empire_reaction]',
      'scoreboard players set #reaction empire_timer 0',
      'tellraw @a[tag=arena.active] {"text":"Missed — target escaped. Press START to retry.","color":"red"}',
    ];
    const hit = [
      '# A hit landed: reaction ticks = 60 - remaining ticks.',
      'scoreboard players set @s empire_reaction 60',
      'execute if score #reaction empire_timer matches 1.. run scoreboard players operation @s empire_reaction -= #reaction empire_timer',
      'kill @e[type=minecraft:zombie,tag=empire_reaction]',
      'scoreboard players set #reaction empire_timer 0',
      'execute if score @s empire_reaction matches ..60 run tellraw @s {"text":"Reaction recorded (60 ticks = 3 s window)","color":"green"}',
    ];
    for (const [name, lines] of [
      ['start', start],
      ['tick', tick],
      ['miss', miss],
      ['hit', hit],
    ] as const) {
      files.push({ path: `data/${NS}/function/reaction/${name}.mcfunction`, content: f(lines) });
      addCommands(lines.filter((line) => !line.startsWith('#')), `empire:reaction/${name}`);
    }
  }

  // ---- final exam -------------------------------------------------------------------------
  const finalSite = sites.find((build) => build.site.id === 'final');
  if (finalSite) {
    const start = [
      '# Exam: 5 dummies, 900 ticks (45 s) on the clock.',
      'scoreboard players set @a[tag=arena.active] empire_site_hits 0',
      'scoreboard players set #exam empire_timer 900',
      'function empire:reset/final',
      'tellraw @a[tag=arena.active] {"text":"EXAM STARTED — 900 ticks, 5 targets","color":"gold"}',
      'schedule function empire:exam/tick 1t',
    ];
    const tick = [
      '# Exam countdown.',
      'scoreboard players remove #exam empire_timer 1',
      'execute if score #exam empire_timer matches 1.. run schedule function empire:exam/tick 1t',
      'execute if score #exam empire_timer matches ..0 run function empire:exam/end',
    ];
    const end = [
      '# Exam over: report the hit count that vanilla actually recorded.',
      'execute as @a[tag=arena.active] run tellraw @a {"text":"[EMPIRE] Exam finished — check your arena hits on the sidebar","color":"gold"}',
      'scoreboard players set #exam empire_timer 0',
    ];
    for (const [name, lines] of [
      ['start', start],
      ['tick', tick],
      ['end', end],
    ] as const) {
      files.push({ path: `data/${NS}/function/exam/${name}.mcfunction`, content: f(lines) });
      addCommands(lines.filter((line) => !line.startsWith('#')), `empire:exam/${name}`);
    }
  }

  // ---- verify ------------------------------------------------------------------------------
  const sampleSite = sites.find((build) => build.site.id === 'aim') ?? sites[0];
  const verify = [
    '# Spot-check the build and report in chat.',
    `execute if block ${sampleSite.center.x} ${GROUND_Y} ${sampleSite.center.z} minecraft:polished_deepslate run say [EMPIRE] aim floor OK`,
    'execute unless block ' + sampleSite.center.x + ' ' + GROUND_Y + ' ' + sampleSite.center.z + ' minecraft:polished_deepslate run say [EMPIRE] aim floor MISSING — run /function empire:build/site',
    `execute if entity @e[type=minecraft:text_display,tag=empire_hub_title] run say [EMPIRE] hub title OK`,
    'execute if score #built empire_state matches 1 run say [EMPIRE] build flag OK',
    'execute if score #built empire_state matches 1 run tellraw @a {"text":"[EMPIRE] Verification complete","color":"green"}',
  ];
  files.push({ path: `data/${NS}/function/build/verify.mcfunction`, content: f(verify) });
  addCommands(verify.filter((line) => !line.startsWith('#')), 'empire:build/verify');

  // ---- load --------------------------------------------------------------------------------
  const load = [
    '# Loaded by data/minecraft/tags/function/load.json on /reload and world start.',
    ...gameruleLines(),
    'forceload add -32 -32 32 32',
    'function empire:score/init',
    'execute if score #built empire_state matches 0 run function empire:build/site',
    'forceload remove -32 -32 32 32',
    'execute if score #built empire_state matches 1 run tellraw @a {"text":"[EMPIRE] Academy ready. Step on a gold pad to train.","color":"gold"}',
  ];
  files.push({ path: `data/${NS}/function/load.mcfunction`, content: f(load) });
  addCommands(load.filter((line) => !line.startsWith('#')), 'empire:load');

  // ---- tags --------------------------------------------------------------------------------
  files.push({
    path: 'data/minecraft/tags/function/load.json',
    content: `${JSON.stringify({ values: [`${NS}:load`] }, null, 2)}\n`,
  });

  // ---- advancements ------------------------------------------------------------------------
  files.push({
    path: `data/${NS}/advancement/dummy_hit.json`,
    content: `${JSON.stringify(
      {
        criteria: {
          hit: {
            trigger: 'minecraft:player_hurt_entity',
            conditions: {
              entity: { type: 'minecraft:zombie', nbt: '{Tags:["empire_dummy"]}' },
            },
          },
        },
        requirements: [['hit']],
        rewards: { function: `${NS}:score/hit` },
      },
      null,
      2
    )}\n`,
  });
  files.push({
    path: `data/${NS}/advancement/dummy_kill.json`,
    content: `${JSON.stringify(
      {
        criteria: {
          kill: {
            trigger: 'minecraft:player_killed_entity',
            conditions: { entity: { type: 'minecraft:zombie', nbt: '{Tags:["empire_dummy"]}' } },
          },
        },
        requirements: [['kill']],
        rewards: { function: `${NS}:score/kill` },
      },
      null,
      2
    )}\n`,
  });

  const functionIds = new Set<string>();
  for (const file of files) {
    if (file.path.includes('/function/') && file.path.endsWith('.mcfunction')) {
      functionIds.add(`${NS}:${file.path.split(`/function/`)[1].replace(/\.mcfunction$/, '')}`);
    }
  }

  return {
    files,
    functionIds,
    commands,
    commandBlocks,
    counts: { blocks: blockCount, commandBlocks: commandBlocks.length, entities: entityCount, fills: fillCount },
  };
}

const siteCache = new Map<string, SiteBuild>();
function buildSiteCached(site: Site): SiteBuild {
  const cached = siteCache.get(site.id);
  if (cached) return cached;
  // Imported lazily to keep the module graph acyclic for tests.
  const { buildSite } = require('./academy') as typeof import('./academy');
  const build = buildSite(site);
  siteCache.set(site.id, build);
  return build;
}

/** Every command string a function file contributes (comment lines dropped). */
export function functionCommands(content: string): string[] {
  return content
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'));
}

/** True when every token in the command is non-empty (catches accidental double spaces). */
export function hasHoles(command: string): boolean {
  return tokenize(command).some((token) => token.length === 0);
}

export function registryReport(): string {
  const summary = registrySummary();
  return Object.entries(summary)
    .map(([key, value]) => `${key}: ${value}`)
    .join(', ');
}

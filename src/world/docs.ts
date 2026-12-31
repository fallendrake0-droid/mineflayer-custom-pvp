import { KITS, DatapackBundle } from './datapack';
import { HUB_PAD_RADIUS, KIT_RING_RADIUS, KIT_STATIONS } from './academy';
import { listKits } from '../kits/catalog';
import { DRILL_ARENAS, GROUND_Y, HUB, RING_RADIUS, SITES, siteCenter } from './academy';
import { ValidationOutcome } from './validate';
import { DATA_PACK_FORMAT, TARGET_DATA_VERSION, TARGET_PROTOCOL, TARGET_VERSION, registrySummary } from './version';

/** Markdown documents shipped inside the world archive, generated from the same data as the build. */

export function arenaTable(): string {
  const rows = SITES.map((site) => {
    const centre = siteCenter(site.index);
    return `| ${site.index + 1} | **${site.name}** | \`${site.id}\` | ${centre.x}, ${GROUND_Y + 1}, ${centre.z} | ${site.radius * 2 + 1}×${site.radius * 2 + 1} | ${site.kit} | ${site.dummies} | \`empire:tp/${site.id}\` |`;
  });
  return [
    '| # | Arena | Id | Centre (x, y, z) | Floor | Kit | Dummies | Teleport |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows,
  ].join('\n');
}

export function worldReadme(bundle: DatapackBundle): string {
  const kitRows = Object.entries(KITS).map(([id, kit]) => `| \`${id}\` | ${kit.notes} | \`/function empire:kit/${id}\` |`);
  return `# EMPIRE PvP Academy — Minecraft Java ${TARGET_VERSION}

A complete PvP training world for **Minecraft Java ${TARGET_VERSION}** (protocol ${TARGET_PROTOCOL}, data version ${TARGET_DATA_VERSION}).
Everything in it is generated from source in \`src/world\` (\`npm run world:build\`) and validated against the
26.1 block/item/entity registries before it is written.

* **17 arenas + hub**, built automatically on first load by the bundled data pack.
* **${bundle.counts.commandBlocks} command blocks**, every one single-shot, pressure-plate or button triggered, none
  running every tick.
* **Scoreboards that only track what vanilla can observe**: dummy hits (via a \`player_hurt_entity\` advancement),
  deaths, kills, damage dealt/taken, jumps, sprint distance, arena id and the reaction/exam timers.
* **${listKits().length} kits** handed out by \`/function empire:kit/<id>\` (plus 7 legacy aliases), each with
  armour, offhand, hotbar and inventory placed by slot, using 26.1 item ids only.
* **${KIT_STATIONS.length} kit stations** on an inner hub ring (radius ${KIT_RING_RADIUS}), plus \`REFILL KIT\` and
  \`RETURN TO HUB\` pads: a station resets its arena, teleports the player in and applies the kit.

## Arenas

${arenaTable()}

The hub is a ${HUB.radius * 2 + 1}×${HUB.radius * 2 + 1} plaza at y=${GROUND_Y}, spawn point ${HUB.spawn.x} ${HUB.spawn.y} ${HUB.spawn.z}:
one coloured pressure-plate pad per arena on an outer ring of radius ${HUB_PAD_RADIUS}, and one kit station per kit on
an inner ring of radius ${KIT_RING_RADIUS}. Step on an arena pad to enter it, step on a kit station to reset that
kit's arena, teleport there and receive the loadout, or use the refill/return pads beside the monument.

## Arena ↔ drill map

The trainer stages the matching arena automatically when a live session starts with staging enabled
(teleport → reset → kit). This table is generated from the same constant the trainer uses.

| Drill | Arena | Stage with |
| --- | --- | --- |
${Object.entries(DRILL_ARENAS)
  .map(([drill, arena]) => {
    const site = SITES.find((entry) => entry.id === arena);
    return site ? `| \`${drill}\` | ${site.name} | \`/function empire:tp/${site.id}\` + \`empire:reset/${site.id}\` + \`empire:kit/${site.kit}\` |` : '';
  })
  .filter(Boolean)
  .join('\n')}

## Kits

| Kit | Contents | Command |
| --- | --- | --- |
${kitRows.join('\n')}

Kits \`clear\` the player's inventory first. Enchantments are applied to the item that \`/give\` leaves in the
player's hand, which is the first item in each kit list.

## Commands

| Command | Effect |
| --- | --- |
| \`/function empire:build/site\` | Build (or rebuild) the whole academy. Runs automatically on first load. |
| \`/function empire:build/verify\` | Spot-check the build and report in chat. |
| \`/function empire:tp/hub\` | Return to the hub. |
| \`/function empire:tp/<arena>\` | Teleport into an arena. |
| \`/function empire:kit/<kit>\` | Give a kit. |
| \`/function empire:reset/<arena>\` | Reset one arena (dummies, arrows, drops). |
| \`/function empire:reset/all\` | Reset every arena. |
| \`/function empire:reaction/start\` | Start the reaction drill (60 ticks). |
| \`/function empire:exam/start\` | Start the final examination (900 ticks). |

## Scoreboards

\`empire_hits\`, \`empire_site_hits\` (sidebar), \`empire_deaths\`, \`empire_kills\`, \`empire_damage_dealt\`,
\`empire_damage_taken\`, \`empire_jumps\`, \`empire_sprint\`, \`empire_site\`, \`empire_timer\`, \`empire_reaction\`,
\`empire_state\`. Show any of them with \`/scoreboard objectives setdisplay sidebar <objective>\`.

## What vanilla commands cannot measure

The map does **not** pretend to count things a command cannot see: swings in the air, combo chains as a
single number, shield-disable events, or whether a hit was a critical hit. Those skills are scored by the
Mineflayer trainer in \`src/training\` from real client-side events. The in-world scoreboards count only
dummy hits, kills, deaths, jumps, sprint distance, damage and the two timers, and the reaction drill is
measured in ticks through a scheduled function.

## Safety

* Resets only remove entities tagged \`empire_dummy\`/\`empire_*\`, plus arrows, items and snowballs inside the
  arena's own radius. No global \`/kill\`, no player targeting.
* No always-active command blocks, no self-rescheduling loops except the reaction and exam countdowns, which
  stop themselves when the timer reaches zero.
* The world is generated as void superflat; the academy is built at y=${GROUND_Y} with ${RING_RADIUS} blocks between the hub
  and the arena ring, so nothing can collide with an existing build in another world.
`;
}

export const INSTALL_GUIDE = `# Installing EMPIRE PvP Academy (Minecraft Java 26.1)

## Single player

1. Unzip \`EMPIRE-PvP-Academy.zip\`.
2. Copy the folder \`EMPIRE-PvP-Academy\` into your saves directory:
   * Windows: \`%APPDATA%\\.minecraft\\saves\\\`
   * macOS: \`~/Library/Application Support/minecraft/saves/\`
   * Linux: \`~/.minecraft/saves/\`
3. Launch Minecraft Java **26.1**, open **Singleplayer**, select *EMPIRE-PvP-Academy*.
4. The world loads as a void superflat world. The data pack (\`datapacks/empire-pvp-academy\`) builds the hub and
   all 17 arenas the first time the world loads. This takes a moment; wait for the chat message
   \`[EMPIRE] Academy ready\`.
5. You spawn in the hub. Step on a coloured pad to enter an arena, or on a **kit station** to reset that
   kit's arena, teleport there and receive the loadout (19 stations on the inner ring; \`REFILL KIT\` at
   8 64 0 re-applies your last selection, \`RETURN TO HUB\` at -8 64 0 brings you back).

If you ever need to rebuild: \`/function empire:build/site\`.

## Server

1. Set \`level-name=EMPIRE-PvP-Academy\` in \`server.properties\` and drop the world folder into the server directory.
2. Or copy only \`EMPIRE-PvP-Academy/datapacks/empire-pvp-academy\` into an existing world's \`datapacks/\` folder —
   but note that the academy is built at fixed coordinates around 0,0, so only do this in a world where that area
   is free. The generator can be re-run with an offset (\`node lib/world/cli.js build --offset-x 10000\`).
3. \`/reload\` (or restart) to run \`empire:load\`.

## Verifying

\`\`\`
/function empire:build/verify      # prints OK / MISSING lines in chat
/datapack list                     # should list empire-pvp-academy
/scoreboard objectives list        # 13 empire_* objectives
\`\`\`

## Requirements and limits

* Built and validated for **26.1** (data pack format ${DATA_PACK_FORMAT.major}.${DATA_PACK_FORMAT.minor}, declared with
  \`min_format\`/\`max_format\`). Newer pack formats will warn; older clients cannot read it.
* The level.dat declares a void superflat generator. That structure is generated from the documented schema and
  parsed back in the test suite, but it has **not** been launched in a real Minecraft client in this environment —
  see \`MAP-COMMAND-VALIDATION.md\` for exactly what is verified and what is not. If a client refuses the world,
  create a new **Superflat → Void** world yourself and drop the data pack into its \`datapacks\` folder: the academy
  builds itself there, with the same result.
* Cheats are enabled in the world so players can rebuild and teleport; gameplay is survival.
`;

export function validationReport(outcome: ValidationOutcome, bundle: DatapackBundle): string {
  const registry = registrySummary();
  const passes = outcome.checks.filter((check) => check.status === 'pass').length;
  const failures = outcome.checks.filter((check) => check.status === 'fail');
  const warnings = outcome.checks.filter((check) => check.status === 'warn');
  const blockRows = outcome.commandBlocks.map((entry) => {
    const status = entry.status === 'pass' ? 'static ✅' : `static ❌ ${entry.problems.join('; ')}`;
    return `| ${entry.site} | ${entry.x} ${entry.y} ${entry.z} | \`${entry.kind}_command_block\` | ${entry.activation} | ${entry.conditional ? 'yes' : 'no'} | \`${entry.command}\` | ${entry.expected} | ${entry.trigger} | ${status} |`;
  });

  return `# Map & command validation — EMPIRE PvP Academy (${TARGET_VERSION})

Generated from the build data at package time. Every row below exists in the world that ships in
\`EMPIRE-PvP-Academy.zip\`; the table is not maintained by hand.

**Target:** Minecraft Java ${TARGET_VERSION} · protocol ${TARGET_PROTOCOL} · data version ${TARGET_DATA_VERSION} ·
data pack format ${DATA_PACK_FORMAT.major}.${DATA_PACK_FORMAT.minor} (\`min_format\`/\`max_format\`).

**Static validation result:** ${passes} checks passed, ${failures.length} failed, ${warnings.length} warnings,
${outcome.commandBlocks.length} command blocks checked, ${outcome.voxels.toLocaleString('en-GB')} voxels modelled
from the same layout code that writes the world.

## Registries used

| Registry | Entries verified in minecraft-data ${TARGET_VERSION} |
| --- | --- |
| blocks | ${registry.blocks} |
| items | ${registry.items} |
| entities | ${registry.entities} |
| effects | ${registry.effects} |
| enchantments | ${registry.enchantments} |

Every block, item, entity, effect, enchantment, gamerule and scoreboard criterion written by the generator was
looked up in these registries; an unknown id aborts the build instead of shipping.

## Checks

| Check | Status | Detail |
| --- | --- | --- |
${outcome.checks.map((check) => `| ${check.name} | ${check.status === 'pass' ? '✅ pass' : check.status === 'warn' ? '⚠️ warn' : '❌ fail'} | ${check.detail.replace(/\|/g, '\\|')} |`).join('\n')}

## Command blocks

Each entry lists the block type, activation mode, exact command, expected result, the player-facing trigger,
and the static validation status.

| Arena | Position (x y z) | Block | Activation | Conditional | Command | Expected result | Trigger | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
${blockRows.join('\n')}

## Functions (data pack)

\`\`\`
${[...bundle.functionIds].sort().join('\n')}
\`\`\`

Functions are what measure and reset. Every \`/function\` reference above resolves to one of these ids, and the
test suite asserts that the load tag, advancement rewards and command blocks all point at existing functions.

## What is verified, and how

1. **Syntax and registries** — every command is tokenised and checked: command root exists, selectors parse,
   selector arguments are known, coordinates are numeric or relative, block/item/entity/effect/enchantment ids
   exist in minecraft-data ${TARGET_VERSION}, gamerules and scoreboard criteria exist, NBT braces/quotes balance,
   text components are valid JSON.
2. **Function graph** — load tag → \`empire:load\` → build/score/verify; advancement rewards → \`empire:score/*\`;
   command blocks → kits, resets, teleports, reaction and exam.
3. **Voxel model** — the arena layout is rebuilt in memory (${outcome.voxels.toLocaleString('en-GB')} blocks) and every absolute
   teleport is checked to have a solid floor, a free destination and head room.
4. **Trigger attachment** — every command block has a pressure plate directly above it or a button on one of its
   four sides, so it cannot be orphaned.
5. **Reset safety** — every \`/kill\` is inspected: no bare \`@e\`, no player type, and either an \`empire_*\` tag or a
   non-living entity type inside a positioned arena.
6. **Activation discipline** — zero always-active command blocks; the only self-rescheduling functions are the
   reaction (60 ticks) and exam (900 ticks) countdowns, which stop when the timer reaches zero.
7. **level.dat** — written through prismarine-nbt, re-parsed in the test suite, \`DataVersion\` checked against 4786.
8. **Zip integrity** — the archive is read back, every entry is CRCs-checked and decompressed.

## What is not verified here

These need a real Minecraft client/server, which this environment does not provide. They are **not** claimed as
tested:

* That the 26.1 client accepts the generated \`level.dat\` world generator block byte-for-byte (the schema is
  implemented from the documented format; the fallback path is "create a void superflat world and drop the data
  pack in", which is independent of \`level.dat\`).
* That \`player_hurt_entity\` advancement criteria fire on a zombie hit in a live session (standard vanilla
  mechanics: the advancement is revoked inside its own reward function so it can fire repeatedly).
* Real damage numbers, knockback, shield-disable timing and critical-hit detection — these are observations of a
  live server, and the in-world scoreboards deliberately do not claim them. The Mineflayer trainer scores those
  from client events.
* Chunk-boundary behaviour while \`forceload\` is active during a build on a live server.

## Balancing and tick load

* Command blocks are impulse and redstone-triggered: idle cost is zero.
* Resets kill at most the dummies of one arena plus projectiles inside that arena's radius.
* The hub build uses one \`forceload\` per arena for the duration of that arena's \`fill\`/\`setblock\` sequence and
  removes it immediately afterwards.
* Dummies are \`NoAI\`, silent, persistent and fire-immune (\`Fire:-1s\`), so they cost almost nothing per tick and
  cannot die to daylight, despawning or mob griefing.
`;
}

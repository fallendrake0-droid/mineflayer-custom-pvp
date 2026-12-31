# Minecraft compatibility

This document is generated from the versions the code was actually exercised against, not from
release notes. Every claim below was checked with the dependencies listed at the bottom.

## Summary

| | |
| --- | --- |
| Verified range | **1.8.8 (protocol 47) → 26.1 (protocol 775)** |
| Highest version `minecraft-data` 3.120.0 knows | 26.1 (775) |
| **26.4 / 26.4.1 (778 / 779)** | **Not supported.** `createBot({ version: '26.4' })` throws `unsupported protocol version: 26.4` |
| Runtime check | `bot.pvp.compatibility` (see below) |

`CompatibilityManager` never guesses: it asks `minecraft-data` for the target version, then
derives a `VersionProfile` from the version table in `src/compat/versions.ts`.

## Version / protocol table

| Minecraft | Protocol | Verified | Combat features available |
| --- | --- | --- | --- |
| 1.8 – 1.8.9 | 47 | ✅ | CPS clicking, sprint knockback, no cooldown/shield/off-hand |
| 1.9 – 1.12.2 | 107 – 340 | ✅ | attack cooldown, shields, shield disabling, sweep, off-hand |
| 1.13 – 1.13.2 | 393 – 404 | ✅ | + tridents |
| 1.14 – 1.15.2 | 477 – 578 | ✅ | + crossbows |
| 1.16 – 1.20.4 | 735 – 765 | ✅ | + netherite |
| 1.20.5 – 1.21.8 | 766 – 772 | ✅ | + mace, wind charge |
| 1.21.9 – 1.21.11 | 773 – 774 | ✅ | + copper tools |
| 26.1 | 775 | ✅ | + spears (item data only, see limitations) |
| 26.2 – 26.4.1 | 776 – 779 | ❌ | not present in the installed `minecraft-data`; the handshake fails |

"Verified" means: `createBot({ version })` succeeds, the plugin attaches without throwing,
`bot.pvp.compatibility.features` reports the expected flags, combat objects are constructed and
`dispose()` removes all listeners. It does **not** mean a full survival playtest against a real
server was performed — see [Verifying on your own](#verifying-on-your-own).

## Data packs and worlds (26.1)

| Item | Value |
| --- | --- |
| Data pack format for 26.1 | **101.1** |
| `pack.mcmeta` keys | `min_format` + `max_format` (no `pack_format`, no `supported_formats` — since 1.21.9) |
| Data pack directories | `data/<ns>/function/`, `data/<ns>/advancement/`, `data/minecraft/tags/function/` (singular since 1.21) |
| World data version written by the generator | **4786** |
| Registry sizes checked for 26.1 | 1168 blocks · 1506 items · 157 entities · 43 enchantments · 40 effects |

`src/world` writes the world and the data pack against exactly these values. Pack formats for other
versions (88.0 for 1.21.9, 94.1 for 1.21.11, 107.1 for 26.2, 121.0 for 26.3) are **not** supported by
the generator; it emits a 26.1 pack only.

## Feature minimums (source of truth: `src/compat/versions.ts`)

| Feature flag | First version |
| --- | --- |
| `attackCooldown` | 1.9 |
| `offhand` | 1.9 |
| `shields` | 1.9 |
| `shieldDisabling` (axe disable) | 1.9 |
| `sweepAttack` | 1.9 |
| `tridents` | 1.13 |
| `crossbows` | 1.14 |
| `netherite` | 1.16 |
| `mace`, `windCharge` | 1.20.5 |
| `copperTools` | 1.21.9 |
| `spears` | 1.21.11 |

Anything below a minimum is filtered out of weapon selection even if an item somehow appears in
the inventory (a server plugin, a creative-mode operator, a custom data pack).

## What "26.4 compatibility" actually requires

Minecraft 26.4 ("Deep Freeze", 2026-12-08, protocol **778**) and 26.4.1 (2026-12-17, protocol
**779**) are newer than the protocol data shipped with mineflayer 4.39.1. The failure is not in
this library:

```
$ node -e "require('mineflayer').createBot({version:'26.4', host:'localhost'})"
Error: unsupported protocol version: 26.4
```

To support 26.4, one of these has to happen first:

1. `minecraft-data` publishes `pc_26_4` (a branch exists upstream, no release yet) → bump
   `minecraft-data`, then bump this library's `VERIFIED_MAX_VERSION`.
2. `minecraft-protocol` accepts the protocol number and packet IDs.
3. Only then can this library claim 26.4 support — the combat logic is version driven, so it
   will pick up new data automatically, but the claim has to be earned by a passing handshake.

Everything that is *not* blocked by the protocol layer already works for 26.x: the plugin loads
before the handshake, never calls `bot.supportFeature` during injection, derives the hand-state
metadata index per version, and falls back to "unknown version" behaviour instead of crashing.

### Experimental path (not supported, not tested)

If you have a `minecraft-data` checkout with `pc_26_4`, mineflayer accepts raw paths:

```js
const bot = mineflayer.createBot({
  version: '26.4',
  dataPaths: { pc: '/absolute/path/to/minecraft-data/data/pc' },
});
```

This library will then run, but the protocol layout is unverified and **must not** be reported as
"26.4 supported". The compat layer marks any version above 26.1 as `supportLevel: 'unverified'`
and adds a warning to `bot.pvp.compatibility.warnings`.

## Reading the report at runtime

```js
bot.once('spawn', () => {
  const report = bot.pvp.compatibility;
  console.log(report.version);           // '1.21.4'
  console.log(report.protocol);          // 769
  console.log(report.supportLevel);      // 'full' | 'unverified' | 'unknown'
  console.log(report.calendarVersioned); // true for 26.x
  console.log(report.features);          // { attackCooldown: true, ... }
  console.log(report.handStateLayout);   // { kind: 'bitflags', index: 8, source: 'registry' }
  console.log(bot.pvp.compat.summary()); // one-line human readable summary
  console.log(report.dependencies);      // { mineflayer, minecraftProtocol, minecraftData }
  console.log(report.warnings);          // human readable caveats
});
```

The plugin also emits one `pvpCompatibility` event with the same object, after the handshake is
complete (never before: `bot.supportFeature` does not exist until mineflayer has loaded the
version data).

## Version-specific behaviour

### Hand state (shield blocking)

There is **no** entity metadata field for "blocking with a shield" in any supported version. The
vanilla client derives it from the `HandState` flags (`living_entity_flags` on modern versions,
offset 8/9/10 historically). `src/compat/metadata.ts` resolves the correct index per version, the
plugin reports which layout it picked, and shield detection degrades to `false` when the layout is
unknown instead of producing a wrong answer.

### Attack cooldown

- **1.9+**: `T = 20 / attackSpeed` ticks, `p = clamp((t + 0.5) / T, 0, 1)`, damage multiplier
  `0.2 + 0.8p²`, enchantment damage scaled by `p`, crits require `p ≥ 0.848`.
- **1.8**: no cooldown; the controller switches to a click-rate model capped by `cps`.

### Position packets

`position` packets use `x, y, z, onGround` up to 1.21.2 and `x, y, z, flags` from 1.21.11/26.x.
The packet-writing paths set both keys so neither layout breaks.

### Spears and copper tools

Both are data-complete (items, damage, attack speed) but server mechanics differ:

- Copper tools exist from 1.21.9 and are treated like any other material.
- Spears exist from 1.21.11 and use their real jab damage/speed; mineflayer does not implement
  the lunge mechanic, so a spear is used as a normal melee weapon.

## Dependencies this was verified with

| Package | Version |
| --- | --- |
| mineflayer | 4.39.1 |
| minecraft-protocol | 1.68.0 |
| minecraft-data | 3.120.0 (nested under mineflayer; a hoisted 2.x copy is *not* used) |
| @nxg-org/mineflayer-trajectories | 1.2.1 |
| @nxg-org/mineflayer-util-plugin | 1.9.4 |
| @nxg-org/mineflayer-tracker | 1.3.2 |
| mineflayer-pathfinder | 2.4.5 |
| Node.js | 22.22.3 (mineflayer requires ≥ 22) |

If you use a different combination, print `bot.pvp.compatibility.dependencies` — the report always
tells you what is actually loaded.

## Kits and the 26.1 registries

Every kit item, enchantment and effect is resolved through the same 26.1 data used for the world
generator, so an item that does not exist in 26.1 is a validation error, not a silent skip
(`npm run typecheck && node lib/training/cli.js kits` prints the catalogue and any problems).

Two version-specific details matter for kits:

* **Item components** — since 1.21.5 an enchantment map has no `levels` wrapper
  (`enchantments={"minecraft:sharpness":5}`), and potion variants live in
  `potion_contents={potion:"minecraft:strong_healing"}`. Kits generate that form.
* **Potion variants** — 26.1's `minecraft-data` ships no potion registry (verified), so the variant
  list is maintained in `src/kits/validate.ts` and checked on every validation.

See **[docs/KITS.md](docs/KITS.md)** for the catalogue and the per-kit limitations.

## Verifying on your own

```bash
# 1. does my stack even handshake with the version I care about?
node -e "
const { createBot } = require('mineflayer');
const bot = createBot({ host: 'localhost', version: '26.1' });
bot.on('error', (e) => console.log('ERROR', e.message));
bot.once('spawn', () => { console.log('spawned', bot.version); bot.quit(); });
"

# 2. does the combat layer agree?
node -e "
const { createBot } = require('mineflayer');
const plugin = require('@nxg-org/mineflayer-custom-pvp');
const bot = createBot({ host: 'localhost', version: '26.1' });
bot.loadPlugin(plugin);
bot.once('pvpCompatibility', (r) => { console.log(r.supportLevel, r.features); bot.quit(); });
"
```

If step 1 fails, no amount of combat code will help: the version is out of reach for the installed
protocol packages.

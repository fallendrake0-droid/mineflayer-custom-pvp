# Mineflayer Custom PvP

Version-aware melee and projectile PvP for [mineflayer](https://github.com/PrismarineJS/mineflayer) bots.

Swords, axes, tridents, maces and spears; bows, crossbows, tridents and throwables; target
selection, spacing, crits, shield handling, defence and healing — driven by the vanilla
combat rules of the Minecraft version the bot actually connected with.

| | |
| --- | --- |
| **Verified Minecraft range** | 1.8.8 (protocol 47) … 26.1 (protocol 775) |
| **Minecraft 26.4** | ❌ not reachable with current dependencies — see [COMPATIBILITY.md](COMPATIBILITY.md) |
| **Runtime** | Node.js ≥ 22, mineflayer ≥ 4.20 |
| **Tests** | 309 unit/integration tests, `node --test`, no network required |
| **Skills trainer** | 13 drills, 13 opponents, 19 dashboard pages, XP/levels/achievements |
| **Training world** | Minecraft Java **26.1** world + data pack, 17 arenas, 71 command blocks, generated and validated from this repo |

---

## What is in this release

This is a full rework of the combat core. The headline changes:

- **Vanilla-accurate combat math.** Attack cooldown `T = 20 / attackSpeed`, charge
  `p = clamp((t + 0.5) / T, 0, 1)`, damage × `0.2 + 0.8p²`, crit threshold `p ≥ 0.848` and the
  real per-material weapon stats for every supported version (including maces, spears and
  copper tools).
- **A verified compatibility layer** (`src/compat/`) that reports the exact protocol version,
  which combat features exist in it, the hand-state metadata layout for that version and the
  versions of the installed protocol packages. No silent "supported" claims.
- **Real projectile physics.** Bows (v₀ = 3.0), crossbows (3.15), tridents (2.5), gravity 0.05,
  drag 0.99, integrated exactly like the vanilla server, with a swept-AABB solver that hits the
  target hitbox instead of sampling points in the air.
- **A modular engine** in `src/combat/`: `CombatController`, `TargetTracker`, `MovementController`,
  `WeaponManager`, `ProjectileController` (folded into the bow controller and `projectile.ts`),
  `DefensiveController` and `CompatibilityManager`.
- **No leaks.** Listeners are registered exactly once per bot, `dispose()` removes all of them,
  the plugin disposes itself on `end`/`kicked`, and the attack loop no longer spawns a
  `physicsTick` handler per swing (the old implementation leaked two listeners per attack).
- **Typed configuration** with defaults, validation, clamping and runtime updates.
- **Compatibility shims** that keep the old public surface (`bot.swordpvp`, `bot.bowpvp`,
  `bot.pvp.options`, `checkForWeapon('sword')`, …) working.

The details of what was broken before and why it changed are in [AUDIT.md](AUDIT.md) and
[MIGRATION.md](docs/MIGRATION.md).

---

## PvP Skills Trainer

The package also contains a complete **training loop**: the bot is the sparring partner and every
number is measured from *your* play (swings, hits, damage, distance, equipment, reaction time).

- **13 drills** — aim (flick / tracking / reactive / close / long / strafe / **jump** / **sequence**),
  shield, shield break, combo, spacing, movement, projectile, minecart, reaction, clutch, hotbar,
  decisions, crits. The aim drill also reports **acquisition time** and average distance.
- **13 opponent personalities** — the twelve required archetypes (beginner, intermediate, advanced,
  expert, aggressive, defensive, strafing, combo, shield, axe, projectile, unpredictable) plus a
  difficulty-5 `insane`, all with configurable reaction time, aim error and mistakes, scaled by
  difficulty 1–5, plus weakness-based drill recommendations and adaptive difficulty.
- **Dashboard** with 19 pages (overview + aim, shield, shield break, combo, spacing, movement, critical
  hits, projectiles, cart, reaction, clutching, hotbar, decisions, bot arena, custom drills, statistics,
  progression, **world controls**, configuration).
- **Persistent progression** — XP, levels, personal bests, streaks, daily/weekly challenges, skill
  trends, 15 achievements — stored as one atomic JSON file (no database dependency).
- **Two modes** — an offline sandbox with a simulated learner (results flagged `simulated`), or a real
  server where the bot trains *you*.
- **Kit config website** — `/config` on the dashboard edits `kits.json` with server-side validation,
  command preview and hot reload. Start the file from `kits.example.json`. Details:
  **[docs/KITS.md](docs/KITS.md#configuring-kits-without-touching-code)**.
- **Kit library** — 19 validated loadouts (mace, crystal, anchor, pot, UHC, sword, axe, shield, bow,
  crossbow, trident, elytra, SMP, beginner/advanced/custom) that the bots actually fight with: a mace
  bot jumps and smashes, a potion bot heals away from you, a bow bot leads its shots. 7 difficulties ×
  8 personalities per kit, plus 19 in-world kit stations. Details: **[docs/KITS.md](docs/KITS.md)**.

```bash
npm install && npm start             # dashboard on http://localhost:8699, kit editor on /config
node examples/trainer-sandbox.js aim 2
node lib/training/cli.js live --host localhost --username TrainerBot --student YourIGN
node lib/training/cli.js kits                                  # every kit, loadout and limitation
node lib/training/cli.js live --host localhost --username TrainerBot --student YourIGN \
     --kit netheriteAxe --personality aggressive --kitDifficulty expert --stage
```

```ts
import { PvpTrainer } from '@nxg-org/mineflayer-custom-pvp';
const trainer = new PvpTrainer();
trainer.start({ drillId: 'spacing', difficulty: 2 });
setInterval(() => trainer.tick(), 50);
```

Everything about scoring rules, every measured metric, the storage format, the HTTP API and the
limits of what can be observed remotely is in **[docs/TRAINING.md](docs/TRAINING.md)**.

### The training world (Minecraft Java 26.1)

`src/world/` generates a complete world package — no manual building, nothing hand-placed:

```bash
npm run world:build      # -> dist/empire-pvp-academy.zip
npm run world:validate   # 14 static checks against the 26.1 registries
npm run world:report     # regenerate docs/MAP-COMMAND-VALIDATION.md
```

The zip contains a void superflat world with a hub (spawn `0 64 4`, radius 44) and **17 arenas** on a
232-block ring: beginner, aim & tracking, shielding, shield breaking, combos, spacing & reach, W-tap, strafing,
critical hits, projectiles, minecart, clutch, bot arena, reaction, hotbar, advanced and the final exam.
Each arena has its own colour identity, a teleport-back pad, a kit station, a reset button, instruction
displays and training dummies.

* **92 command blocks**, all impulse and pressure-plate/button triggered — zero always-active blocks.
* **19 kits** (`/function empire:kit/<kit>`) plus 7 legacy aliases, **19 kit stations** on an inner hub
  ring plus refill/return pads, 13 scoreboards, 114 functions, 2 advancement sensors. See
  **[docs/KITS.md](docs/KITS.md)**.
* Every block, item, entity, effect, enchantment, gamerule and scoreboard criterion is looked up in
  `minecraft-data` 26.1 before it is written; an unknown id aborts the build.
* Every command block is listed with coordinates, activation mode, command, expected result and trigger
  in **[docs/MAP-COMMAND-VALIDATION.md](docs/MAP-COMMAND-VALIDATION.md)**, which also states exactly
  what could not be verified without a live client.

Installation: **[docs/INSTALL-WORLD.md](docs/INSTALL-WORLD.md)** · world reference:
**[docs/WORLD.md](docs/WORLD.md)** · kits, bots and strategies: **[docs/KITS.md](docs/KITS.md)** ·
audit and limits: **[docs/AUDIT-26.1.md](docs/AUDIT-26.1.md)**.

The dashboard's **World controls** page drives the same functions over a live server connection
(`POST /api/world`); offline it refuses with `409` instead of pretending a command ran.

---

## Installation

```bash
npm install @nxg-org/mineflayer-custom-pvp
```

Peer dependencies (install what you use):

```bash
npm install mineflayer@^4.39.1 mineflayer-pathfinder@^2.4.5
# optional, enables smooth rotations:
npm install @nxg-org/mineflayer-smooth-look@^1.2.4
```

The plugin loads `@nxg-org/mineflayer-util-plugin`, `@nxg-org/mineflayer-tracker` and
`mineflayer-pathfinder` itself when they are not already on the bot.

## Quick start

```js
const mineflayer = require('mineflayer');
const customPVP = require('@nxg-org/mineflayer-custom-pvp'); // callable in CommonJS
const { pathfinder, Movements } = require('mineflayer-pathfinder');

const bot = mineflayer.createBot({ host: 'localhost', username: 'CombatBot', version: '1.21.4' });

bot.loadPlugin(pathfinder);
bot.loadPlugin(customPVP); // adds bot.pvp, bot.swordpvp and bot.bowpvp

// mineflayer runs plugins at `inject_allowed`, so `bot.pvp` exists from then on.
bot.once('spawn', () => {
  const moves = new Movements(bot);
  moves.allowFreeMotion = true;
  moves.allowSprinting = true;
  bot.pathfinder.setMovements(moves);

  // What exactly can this server version do?
  console.log(bot.pvp.compat.summary());

  // Tune combat at runtime.
  bot.pvp.updateConfig({
    combat: { aggression: 0.8, targetSelection: 'threat', maxTargetDistance: 32 },
    defense: { retreatHealth: 8 },
  });
});

bot.on('chat', async (username, message) => {
  if (username === bot.username) return;
  if (message === 'fight me') {
    const target = bot.players[username]?.entity;
    if (!target) return;
    await bot.pvp.attack(target); // melee: picks the best weapon, spaces, crits, shields
  }
  if (message === 'shoot me') await bot.pvp.attackRanged(bot.players[username]?.entity ?? null);
  if (message === 'stop') bot.pvp.stop();
});
```

> `bot.loadPlugin(customPVP, options)` **ignores** the second argument: mineflayer passes its own
> `createBot` options to plugins. To load with a config, wrap the plugin:
>
> ```js
> bot.loadPlugin((b) => customPVP(b, { config: { combat: { crits: false } } }));
> ```
>
> or simply call `bot.pvp.updateConfig({ ... })` once the plugin is loaded (recommended, and what
> the examples do).

TypeScript:

```ts
import plugin, { CombatController, PvPConfig } from '@nxg-org/mineflayer-custom-pvp';
bot.loadPlugin(plugin);
const config: Partial<PvPConfig> = { combat: { aggression: 0.7 } };
bot.pvp.updateConfig(config);
```

## Features

### Target selection (`TargetTracker`, `selectTarget`)
- Velocity estimation from a bounded position history (smoothing + stale pruning).
- Predicted positions with a damping factor, so tracking does not overshoot.
- Strategies: `nearest`, `lowest_health`, `most_threat`, `adaptive` (default), plus score
  weighting by distance, health, held weapon, facing and line of sight.
- `maxTrackedTargets` bounds memory; nothing grows without a cap.

### Melee (`SwordPvp` + `WeaponManager`)
- Weapon stats for every material of sword, axe, pickaxe, shovel, hoe, trident, mace and spear,
  with the enchant bonuses (Sharpness/Smite/Bane/Impaling), durability and cooldown accounted for.
- Automatic switching with hysteresis (`minScoreGain`) and a switch cooldown, so the bot does not
  flip-flop between equal weapons; an enchanted upgrade of the same item *is* picked up.
- Shields: detects the opponent's shield through the version-correct hand-state metadata, disables
  it with an axe (100 ticks for axes), and raises the bot's own shield between its attacks.
- Attack timing on the real weapon cooldown, sprint-reset (w-tap) knockback, jump crits, and
  reaction crits when the target drops into range.
- Strafing and spacing: keeps the opponent inside attack range but outside their reach, circles
  the blind side, alternates direction to avoid obvious patterns.

### Ranged (`BowPVP` + `ShotPlanner`)
- Charge state machine driven by physics ticks (20 ticks for a bow, 25 for a crossbow, reduced by
  Quick Charge), so shots are released fully drawn instead of guessed with timers.
- Ballistic solving with the real launch speeds, gravity and drag, including a swept hitbox test;
  picks the low arc first and validates the shot against the target's current position.
- Ammo detection for arrows, spectral/tipped arrows and crossbow fireworks, off-hand support and
  weapon auto-selection (`bow`, `crossbow`, `trident`, `ender_pearl`, `splash_potion`, `snowball`,
  `egg`, `crossbow_firework`).

### Movement (`planMovement`)
- Pure function returning a `MovementPlan` (`forward`, `back`, `left`, `right`, `jump`, `sneak`,
  `sprint`), so it is testable without a server; the controller applies only deltas.
- Distance control: close the gap, hold the ring, back off when too close.
- Ledge protection (stop advancing when the block ahead is air) and headroom checks before jumps.
- Deterministic, seeded randomness: patterns never repeat forever yet are reproducible in tests.

### Defence (`DefensiveController`)
- Health/food/armour/threat assessment, retreat, disengage, eating (gapples included) and fall
  protection.
- Armour points and damage reduction use the vanilla table; food is searched by real `foodPoints`.

### Compatibility (`CompatibilityManager`)
- Feature gates: `attackCooldown`, `offhand`, `shields`, `shieldDisabling`, `sweepAttack`,
  `tridents`, `crossbows`, `netherite`, `mace`, `windCharge`, `copperTools`, `spears`.
- Works both before and after the handshake: the plugin never calls `bot.supportFeature` while
  the connection is still being set up.
- Emits a `pvpCompatibility` event and exposes `bot.pvp.compatibility`.

## Minecraft compatibility

| Minecraft | Protocol | Status | Notes |
| --- | --- | --- | --- |
| 1.8.8 – 1.8.9 | 47 | ✅ verified | CPS combat, no cooldown, no shields/offhand |
| 1.9 – 1.12.2 | 107 – 340 | ✅ verified | cooldown, shields, sweep, off-hand |
| 1.13 – 1.13.2 | 393 – 404 | ✅ verified | + tridents |
| 1.14 – 1.15.2 | 477 – 578 | ✅ verified | + crossbows |
| 1.16 – 1.20.4 | 735 – 765 | ✅ verified | + netherite |
| 1.20.5 – 1.21.8 | 766 – 772 | ✅ verified | + mace, wind charge |
| 1.21.9 – 1.21.11 | 773 – 774 | ✅ verified | + copper tools |
| 26.1 | 775 | ✅ verified | + spears (jab data available; server-side spear mechanics are data-only) |
| 26.2 / 26.3 | 776 / 777 | ⚠️ unverified | accepted only if your `minecraft-data` ships them |
| **26.4 / 26.4.1** | **778 / 779** | ❌ **unsupported** | mineflayer 4.39.1 / minecraft-protocol 1.68.0 / minecraft-data 3.120.0 reject the version |

Full matrix, per-feature minimums and instructions for checking your own install are in
[COMPATIBILITY.md](COMPATIBILITY.md).

## Configuration

```js
bot.pvp.updateConfig({
  combat: {
    aggression: 0.65,        // 0 = passive, 1 = reckless
    targetSelection: 'adaptive',
    maxTargetDistance: 24,
    crits: true,
    strafe: true,
    adaptiveMovement: true,
    predictiveTargeting: true,
    weaponSwitching: true,
    defensiveBehavior: true,
  },
  performance: {
    updateInterval: 50,           // ms between expensive re-evaluations
    maxTrackedTargets: 10,        // hard cap on the target cache
    lineOfSightInterval: 3,       // ticks between raycasts
    projectilePlanningInterval: 2,
    maxPathfinderCallsPerSecond: 4,
  },
  weapons: { autoSwitch: true, preferShieldBreaker: true, minDurabilityFraction: 0.1, rangedDistance: 12 },
  defense: { retreatHealth: 6, eatBelowFood: 16, useShield: true, disengageDistance: 40 },
});
```

- Unknown keys are ignored, out-of-range numbers are clamped (with a warning) and wrong types
  raise a `RangeError` with the offending path.
- `bot.pvp.validate(patch)` returns `{ valid, errors, warnings }` without applying anything.
- The low-level `bot.swordpvp.options` object is still available and accepts `setOptions(patch)`.

Every field, default and range is documented in [docs/CONFIG.md](docs/CONFIG.md).

## API

- `bot.pvp` → `CombatController` — see [docs/API.md](docs/API.md)
- `bot.swordpvp` → `SwordPvp`, `bot.bowpvp` → `BowPVP` (unchanged entry points)
- Events: `startedAttacking`, `attackedTarget`, `stoppedAttacking`, `targetBlockingUpdate`,
  `pvpCompatibility`

## Examples

| File | What it shows |
| --- | --- |
| [`examples/basic.js`](examples/basic.js) | plugin loading, chat-driven melee/ranged commands |
| [`examples/sword.js`](examples/sword.js) | sword duelling with crits, strafing and shields |
| [`examples/axe.js`](examples/axe.js) | shield-breaking axe play and cooldown discipline |
| [`examples/bow.js`](examples/bow.js) | ballistic bow/crossbow combat |
| [`examples/defensive.js`](examples/defensive.js) | retreating, eating and disengaging |
| [`examples/multi-bot.js`](examples/multi-bot.js) | several bots sharing one process |
| [`examples/trainer-sandbox.js`](examples/trainer-sandbox.js) | offline training session with the simulated learner |
| [`examples/trainer-live.js`](examples/trainer-live.js) | the bot trains a real player on a server |

Run one with `node examples/basic.js <host> [port] [version]`.

## Performance

- One `physicsTick` handler for melee and one for shields per bot — not one per attack.
- Expensive work is throttled: line of sight every `lineOfSightInterval` ticks, weapon scoring
  every `weaponEvaluationsInterval` ticks, shot planning every `projectilePlanningInterval` ticks,
  and `updateInterval` milliseconds between target re-evaluations.
- All caches are bounded (`maxTrackedTargets`, velocity history length, shot cache keyed by
  target + tick).
- Pathfinding is only used when the target is out of range and is rate limited by
  `maxPathfinderCallsPerSecond`.
- `dispose()` releases listeners, timers and control states; the plugin does it automatically on
  `end` and `kicked`.

## Development

```bash
npm install              # dependencies only; the package has no post-install build
npm run build            # tsc + CommonJS interop for lib/index.js
npm run typecheck        # tsc --noEmit
npm run lint             # eslint 9 flat config
npm test                 # builds, compiles the tests, runs node --test
```

The test suite uses a `FakeBot` double (an `EventEmitter` with inventory, entities, control states
and a packet recorder), so it runs offline and finishes in about a second.

## Known limitations

- **Minecraft 26.4 / 26.4.1 cannot be joined.** The version is rejected by `minecraft-protocol`
  during the handshake. See [COMPATIBILITY.md](COMPATIBILITY.md) for what would be needed.
- Spears exist in the item data for 1.21.11+/26.1 and their damage/speed values are encoded, but
  mineflayer does not implement the server-side jab mechanics; the bot treats them as normal melee
  weapons with their real stats.
- Copper tools are only available from 1.21.9; on older versions they are filtered out even if a
  server somehow sends them.
- Shield blocking cannot be read from entity metadata (no such field exists in any supported
  version); the bot infers it from the hand-state flag, which is what the vanilla client uses.
- Smooth look requires the optional `@nxg-org/mineflayer-smooth-look` peer; without it the bot
  uses plain `lookAt`/`look` calls.
- Anti-cheat "blatant" modes (packet crits, shield-disable packets) still exist, but they are only
  as good as the server's tolerance — they are not guaranteed to be undetected.
- **The trainer's live mode was never executed against a real server** in this repository (no server
  in CI). It is typechecked and unit-tested through interface fakes; the sandbox runs the same engine.
  See the limitation list in [docs/TRAINING.md](docs/TRAINING.md#9-limitations-that-cannot-be-tested-live-here).

## License

GPL-3.0. Original work by generel_schwerz; combat engine rework in 2.0 as described in
[AUDIT.md](AUDIT.md).

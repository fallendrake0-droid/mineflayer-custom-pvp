# Migrating from 1.x

The 2.0 release keeps the documented 1.x entry points (`bot.swordpvp`, `bot.bowpvp`,
`bot.swordpvp.options`, `checkForWeapon`, the packet modes) and changes behaviour where 1.x was
wrong. This page lists what actually differs.

## Installation and runtime

| 1.x | 2.0 |
| --- | --- |
| `npm install` failed on a clean clone (`prepublish` + TypeScript 4.9 vs `@types/node` 26) | installs cleanly; `npm test` builds, type-checks and runs the suite |
| `engines.node: ">= 14"` | `"engines.node": ">= 22"` — mineflayer 4.39.1 and minecraft-protocol 1.68.0 require it |
| `bot.loadPlugin(require('pkg'))` passed an object (the plugin was `exports.default`) | `require('pkg')` **is** the plugin function, with all named exports attached; `.default` still exists |

```js
// 1.x needed this workaround:
bot.loadPlugin(require('@nxg-org/mineflayer-custom-pvp').default);
// 2.0 accepts both:
bot.loadPlugin(require('@nxg-org/mineflayer-custom-pvp'));
```

Note that mineflayer ignores extra arguments to `loadPlugin` (it passes its own `createBot` options
to plugins), so configuration goes through `bot.pvp.updateConfig()` or a wrapper:
`bot.loadPlugin((bot) => plugin(bot, { config }))`.

## New surface (additive)

```js
bot.pvp;                        // CombatController: config, targets, weapons, defense, compat
bot.pvp.attack(entity);         // start melee combat with the best weapon for the situation
bot.pvp.engage(entity);         // melee or ranged, chosen from distance + inventory
bot.pvp.selectTarget();         // best nearby target according to combat.targetSelection
bot.pvp.updateConfig({ ... });  // validated runtime configuration
bot.pvp.compatibility;          // version/protocol/feature report
bot.on('pvpCompatibility', (report) => { ... });
```

`bot.swordpvp` and `bot.bowpvp` are the same objects as `bot.pvp.swordpvp` / `bot.pvp.bowpvp`.

## Behaviour changes that may matter

| Area | 1.x | 2.0 | Why |
| --- | --- | --- | --- |
| Weapon lookup | substring: `checkForWeapon('_axe')` matched `wooden_pickaxe` | category/suffix matching; bare categories (`'sword'`, `'_axe'`, `'trident'`) still work | the old behaviour equipped pickaxes to break shields |
| Attack speed | swords `1.7`, shovels `1.1` | swords `1.6`, shovels `1.0`, axes `0.8–1.0`, trident `1.1`, mace `0.6` | vanilla values |
| Cooldown | internal tick counter | `20 / attackSpeed` with the vanilla rounding rule and `0.2 + 0.8p²` damage scaling | crits/knockback depend on `p ≥ 0.848` |
| Repeat `attack()` | added another `physicsTick` handler per call | listeners attached once; safe to call repeatedly | the old code leaked two listeners per attack |
| `stop()` | removed fixed listeners, could leave state behind | idempotent; releases control states and timers | disconnected bots kept drifting |
| Bow charge | `performance.now()` polling + `while (!shotReady) await sleep(50)` | physics-tick state machine (20 ticks bow, 25 crossbow, Quick Charge aware) | no drift, no busy-wait |
| Shield detection | `bot.util.entity.isOffHandActive(entity)` (wrong metadata index) | version-resolved hand-state flags | the old check could report "blocking" for any action |
| Archery physics | `shotFactory` defaults | explicit v₀/gravity/drag + swept-AABB solver | arrows were aimed with a speed the item does not have |
| `tooClose` movement | inverted comparison | distance bands: close / ring / back off | the bot backed off when it should have engaged |
| Config | silent garbage values | validated, clamped, `RangeError` on type errors | `cps = "fast"` used to break combat silently |
| Targets | `bot.tracker` unbounded | `TargetTracker` with `maxTrackedTargets` | long sessions grew memory |
| Version handling | `bot.supportFeature()` in the constructor | version profile from `minecraft-data`, deferred events | loading the plugin pre-spawn threw |

## Configuration migration

1.x tuned combat through `bot.swordpvp.options`:

```js
bot.swordpvp.options.critConfig.enabled = true;
bot.swordpvp.options.shieldConfig.mode = 'packet';
bot.swordpvp.options.cps = 18;
```

This still works. 2.0 additionally offers the validated layer:

```js
bot.pvp.updateConfig({
  combat: { crits: true, aggression: 0.75, targetSelection: 'threat' },
  weapons: { autoSwitch: true, rangedDistance: 16 },
});
```

Both are live; the validated layer writes into the low-level one (`bot.swordpvp.options.aggression`,
`perfConfig.*`, `weaponConfig.*`, `defenseConfig.*`).

`weapons.minScoreGain` (switch hysteresis) exists only on `bot.pvp.weapons.setOptions()`.

## Removed / renamed

Nothing in the documented 1.x API was removed. Internally:

| 1.x | 2.0 |
| --- | --- |
| `src/sword/AttackSpeeds.json` | deleted; stats live in `src/combat/weaponStats.ts` |
| `src/calc/constants.ts` weapon tables | superseded by `src/combat/weaponStats.ts` |
| `Shot` re-export | still exported |
| `bot.bowpvp.planner.weapon` (1.x) | still available; `bowpvp.weapon` is the supported way |

## TypeScript

- Types are strict; `strict: true`, `noUnusedLocals`, `noImplicitAny`.
- `bot.pvp`, `bot.swordpvp`, `bot.bowpvp` and the `pvpCompatibility` event are declared through
  `declare module 'mineflayer'` — importing the package is enough.
- `EntityWeapon` may be `undefined`; the threat scoring and shield code handle it explicitly.

## Checklist

1. Node ≥ 22 and mineflayer ≥ 4.20.
2. `npm install @nxg-org/mineflayer-custom-pvp` (or vendored path).
3. Load the plugin (`bot.loadPlugin(require('pkg'))` now works without `.default`).
4. Load pathfinder before spawn if you rely on pathfinding.
5. Replace hand-rolled target loops with `bot.pvp.engage()` / `selectTarget()` if you want the new
   target selection, or keep `bot.swordpvp.attack(entity)` — both are supported.
6. Move tuning to `bot.pvp.updateConfig()` where possible; keep `bot.swordpvp.setOptions()` for the
   packet/blatant modes.
7. Check `bot.pvp.compatibility` on your target version, especially if it is newer than 26.1.

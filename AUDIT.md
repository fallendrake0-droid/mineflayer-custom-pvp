# Audit: what was wrong with 1.x and what changed

Scope: the code as of commit `71e2708` (`src/index.ts`, `src/sword/*`, `src/bow/*`, `src/calc/*`,
`src/util/*`), the build configuration and the published package metadata. Every item below was
reproduced by reading the old source (quoted lines are from that commit) and, where possible, by a
test that now guards the fixed behaviour.

## Build / packaging / tooling

| # | Finding | Evidence (1.x) | Fix |
| --- | --- | --- | --- |
| 1 | The project could not be installed from a clean clone | `npm install` runs `prepublish` → `tsc` with TypeScript 4.9.5 against `@types/node` 26 → hundreds of type errors, exit code 2 | `package.json` uses TypeScript 5.9, no `prepublish` script, `prepublishOnly` runs clean+build+test |
| 2 | No tests at all | no `test/` directory, no test script | 116 tests (`node --test`) covering target selection, timing, weapons, movement, defence, projectiles, config, compatibility, event cleanup, CJS entry |
| 3 | No linting | no ESLint config | ESLint 9 flat config, `npm run lint` is clean |
| 4 | Wrong runtime requirement | `engines.node: >= 14`, while mineflayer 4.39.1 declares `>=22` | `engines.node: >= 22`, documented in the README |
| 5 | The documented CommonJS usage could not work | `export default plugin` compiles to `exports.default`, so `bot.loadPlugin(require('pkg'))` passed an object | post-build interop step: `require('pkg')` is the plugin function with all named exports attached; `.default` still works |
| 6 | Unused/duplicated data file | `src/sword/AttackSpeeds.json` shipped but no longer referenced | stats live in `src/combat/weaponStats.ts`; the JSON is no longer part of the build inputs |

## Combat correctness

| # | Finding | Evidence (1.x) | Fix |
| --- | --- | --- | --- |
| 7 | Wrong attack speeds | `src/sword/sworddata.ts`: `wooden_sword: 1.7`, `..._shovel: 1.1` | real values: swords 1.6, shovels 1.0, axes 0.8–1.0, trident 1.1, mace 0.6, spear by material |
| 8 | Non-vanilla cooldown model | `NewPVPTicks` used a tick counter unrelated to `20 / attackSpeed` | `attackCooldownTicks(speed)` implements the vanilla rounding rule; tested against the wiki table |
| 9 | Weapon lookup by substring | `bot.swordpvp.checkForWeapon("_axe")` matched `wooden_pickaxe` because of `item.name.includes(weapon)` | suffix/category matching (`getWeaponKind`), with bare category aliases (`'sword'`, `'_axe'`) preserved |
| 10 | An enchanted upgrade of the same item was never equipped | old code compared only item names | `sameItem()` compares slot + enchant/durability signature, so a Sharpness V sword replaces a plain one |
| 11 | Shield state read from a non-existent source | `bot.util.entity.isOffHandActive(entity)` — the util plugin reads metadata index 6, which is not the hand-state field | `resolveHandStateLayout()` per version + `HAND_STATE_FLAGS` bit test, with a warning when the layout is unknown |
| 12 | Shield detection raced | `checkForShield` was an `async` `physicsTick` handler that awaited equips, so consecutive ticks interleaved | single `busy` guard, `ticksSinceLastSwitch`/`ticksSinceTargetAttack` gates, synchronous state transitions |
| 13 | Target hurt tracking raced | `hurtUpdate` used `setTimeout(..., 500)` to clear a flag | tick counters (`ticksSinceLastHurt`, `ticksSinceLastTargetHit`), no timers |
| 14 | Inverted distance logic | `tooClose` compared `>` instead of `<`, so the bot backed off when it should have engaged | `planMovement` distance bands with tests (`tooCloseRange`, `attackRange`) |
| 15 | `entityWeapon()` could return `undefined` and was dereferenced | `return entity?.heldItem as Item` | typed as `Item \| undefined`-safe access, threat scoring uses stats of the *known* item or fist |
| 16 | Bow aiming could look at `undefined` and mis-handled `0` | `shootAt(yaw?, grade?)` used `yaw ?? 0`-style fallbacks that turned a valid `0` into a random default | `ShotPlanner` always returns finite yaw/pitch (`Number.isFinite` guards), yaw `0` is a real value |
| 17 | Bow physics used hard-coded speeds | shooting used `shotFactory` defaults with a baked `speed` | `src/combat/projectile.ts`: v₀ 3.0 / 3.15 / 2.5, gravity 0.05, drag 0.99, integration `move → v = v·drag − g`, swept AABB hit test |
| 18 | Crossbow firework ammo was ignored | `hasAmmo('crossbow')` only searched for `arrow` | ammo list includes fireworks for crossbows, and `crossbow_firework` has its own setup path |

## Lifecycle, performance and memory

| # | Finding | Evidence (1.x) | Fix |
| --- | --- | --- | --- |
| 19 | **Listener leak per attack** | `BowPVP.attack()` did `bot.on("physicsTick", this.getShotInfo)` on every call; only `stop()` removed them | listeners attached once (`attach()` guarded by `attached`), removed by `stop()`/`dispose()`; test asserts repeat attacks keep the count constant |
| 20 | **Listener leak per swing** | `SwordPvp` registered `physicsTick` listeners inside `attemptAttack` and relied on a timeout to remove them | one listener set per bot; `dispose()` is idempotent and removes everything (tests assert 0 remaining) |
| 21 | `EventEmitter` imported from `"stream"` | `src/sword/swordpvp.ts:5` | `node:events` |
| 22 | Busy-wait polling | the bow controller awaited `while (!this.shotReady) await sleep(50)` | state machine driven by `physicsTick`, no polling |
| 23 | Timers survived bot death | `setTimeout` chains not cancelled on `end` | every controller disposes on `end`/`kicked`; the plugin also unregisters on re-load |
| 24 | Unbounded tracking | `bot.tracker.trackEntity()` called on both entities without limits | `TargetTracker` bounded by `performance.maxTrackedTargets`, stale entries pruned |
| 25 | `supportFeature()` called during injection | constructor used `bot.supportFeature("doesntHaveOffHandSlot")` before the handshake | version profile from `minecraft-data`; `supportFeature` is only used after spawn and behind a guard |
| 26 | Config options were decorative | `aggression`, `weapons.rangedDistance`, `performance.updateInterval`, `maxPathfinderCallsPerSecond` were declared but never read | all wired (movement aggression, `chooseStyle`/`engage`, target-scan cache, pathfinder budget) with tests |

## Config and validation

| # | Finding | Evidence (1.x) | Fix |
| --- | --- | --- | --- |
| 27 | Frozen default config was mutated through a shallow spread | discovered during the rework: `mergeConfig` spread `DEFAULT_SWORD_CONFIG`, then assigning to a nested key threw `TypeError: Cannot assign to read only property 'maxTargetDistance'` | `mergeConfig` deep-clones plain objects; `DEFAULT_PVP_CONFIG` stays frozen |
| 28 | No validation | `bot.swordpvp.options.cps = "fast"` silently broke combat | `validateConfig`/`normalizeConfig` with typed errors (`RangeError` with the offending path), clamping + warnings |
| 29 | `getPremonition` mutated its input | `src/calc/mathUtils.ts` modified the caller's entity position | clones the entity before predicting |

## Deliberate non-changes

- **`bot.swordpvp`, `bot.bowpvp`, `bot.swordpvp.options` remain.** They are the documented public
  surface and are used by real bots; the new engine drives them rather than replacing them.
- **Packet-based modes stay.** `critConfig.mode = 'packet'` and `shieldConfig.mode = 'packet'`
  still exist (plus their warnings). They are not "fixed" because they are an intentional choice
  for servers with lenient anti-cheat — but they are not enabled by default.
- **`bot.util`, `bot.tracker`, `bot.pathfinder` remain soft dependencies.** The code degrades
  gracefully when they are missing instead of throwing.

## How to reproduce the audit

```bash
git log --oneline -1          # 71e2708 = audited baseline
git show 71e2708:src/sword/swordpvp.ts | grep -n "physicsTick"   # findings 19/20
git show 71e2708:src/bow/bowpvp.ts | grep -n "setTimeout"        # findings 22/23
npm test                                                          # regression guards
```

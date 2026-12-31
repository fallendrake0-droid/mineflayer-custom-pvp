# Architecture

## Module map

```
src/
  index.ts                 plugin entry: guards, idempotent load, events, CJS-friendly export
  compat/
    versions.ts            version parsing, protocol table, feature minimums, support levels
    metadata.ts            per-version metadata layout (hand state, using item)
    compatibility.ts       CompatibilityManager: report(), supports(), shield helpers
  combat/
    config.ts              PvPConfig defaults, validation, normalisation, deep merge
    controller.ts          CombatController: the orchestrator exposed as bot.pvp
    weaponStats.ts         item stats, materials, enchant bonuses, cooldown/damage maths
    inventory.ts           CombatInventory: hand/off-hand/all items without util-plugin hard deps
    weaponManager.ts       scoring, switching, shield-break decisions, hysteresis
    targetTracker.ts       bounded tracking, velocity estimation, prediction, scoring/selection
    movement.ts            pure MovementPlan planner + applyPlan/resetControls
    defensive.ts           armour/food/threat maths and decideDefense()
    defensiveController.ts stateful defence wrapper bound to a bot inventory
    projectile.ts          vanilla projectile integration, ballistic + intercept solving
  bow/
    shotPlanner.ts         cached aiming solution per target/tick, validation of shots
    bowpvp.ts              ranged controller: charge state machine, ammo, firing
  sword/
    swordconfigs.ts        FullConfig (1.x compatible) + defaults + clamping
    sworddata.ts           legacy re-export of the stat tables
    swordutil.ts           goal generation, pathfinder helpers, follow/stop helpers
    swordpvp.ts            melee controller: tick loop, timing, movement, shield, crits
  calc/                    small maths helpers kept for compatibility
  util/                    customAttack (delegates to bot.attack) and misc helpers
```

Data flows in one direction: `CombatController` owns `CompatibilityManager`, `CombatInventory`,
`WeaponManager`, `TargetTracker`, `DefensiveController` and the two fight controllers. Nothing in
`combat/` imports `sword/` except the controller (which adapts `FullConfig` into `PvPConfig`), so
the engine can be used without the legacy controllers.

## Tick budget

Per bot, per tick:

| Work | Frequency | Where |
| --- | --- | --- |
| melee state machine | every tick | `SwordPvp.update` |
| shield/opponent state | every tick | `SwordPvp.checkForShield` |
| target list scan | cached for `performance.updateInterval` ms | `CombatController.nearbyTargets` |
| line of sight | `perfConfig.lineOfSightInterval` ticks | `SwordPvp.checkVisibility` |
| weapon scoring | `perfConfig.weaponEvaluationsInterval` ticks | `SwordPvp.updateWeapon` |
| pathfinder goal update | `perfConfig.pathfinderIntervalTicks` ticks | `SwordPvp.planAndApplyMovement` |
| shot planning | `performance.projectilePlanningInterval` ticks | `ShotPlanner` |
| ranged charge | every tick while charging | `BowPVP` charge machine |

Nothing runs on timers or `setInterval`; everything is driven by `physicsTick`, which means a
disconnected bot does no work at all.

## Ownership and lifecycle

- The plugin creates one `CombatController` and stores it on `bot.pvp`; loading the plugin again
  returns the same controller.
- A controller constructed later *adopts* `bot.pvp.swordpvp`/`bowpvp` instead of creating a second
  physics loop (`ownsControllers = false`), and its `dispose()` does not disarm the plugin.
- `SwordPvp` and `BowPVP` register their listeners once (`attach()` guarded by an `attached` flag)
  and keep them in a `boundListeners` array. `dispose()` removes every entry, cancels the velocity
  listener and the shield-toggle listener, resets control states and is idempotent.
- The plugin disposes on `end` and `kicked`, so short-lived bots (a lobby of test bots, a swarm)
  release their handlers.

## Bounded state

| Structure | Bound |
| --- | --- |
| `TargetTracker` | `maxTrackedTargets` (1–64), stale pruning by tick |
| velocity history | fixed sample count per entity |
| shot cache | one entry per target, invalidated per planning interval |
| target list cache | invalidated after `updateInterval` ms |
| pathfinder goals | one goal at a time, updated at most every `pathfinderIntervalTicks` |

## Version model

`CompatibilityManager` builds a `VersionProfile` from the version string:

```ts
{ version, protocol, calendarVersioned, supportLevel, verifiedAgainst, features }
```

- `supportLevel`: `verified` (≤ 26.1), `unverified` (known to `minecraft-data` but beyond the
  verified range), `unknown` (no version yet).
- `features` is computed from `FEATURE_MINIMUM_VERSIONS`, never from the item list, so a missing
  item name cannot silently change combat behaviour.
- Metadata layout is resolved separately (`resolveHandStateLayout`) because it depends on the
  registry's metadata keys, which are only available after the handshake.

## Testing strategy

`test/helpers/fakeBot.ts` implements an `EventEmitter` bot with inventory slots, entities, control
state recording, an attack/packet recorder, a `tick()` driver and a realistic metadata registry
double. This lets the suite cover:

- real combat loops (attack cadence, cooldown gaps, target loss, dispose)
- version-dependent branches (1.8 vs 1.21.4 vs 26.1)
- pure maths (ballistics, armour, cooldown, movement planning)
- config validation and clamping
- listener accounting before/after double load and dispose
- the compiled CommonJS entry point

No network, no server, no wall-clock dependence: the whole suite runs in about a second.


## Training engine (`src/training/`)

The trainer reuses the combat tables instead of duplicating them: weapon stats, cooldowns, damage
multipliers and projectile physics all come from `src/combat/`.

```
types.ts        entity/bot/student interfaces, capabilities, metrics snapshot, session result
geometry.ts     reach, hitboxes, aim measurement, angle helpers
metrics.ts      SessionMetrics — the only place hit/miss/combo/reaction math lives
opponents.ts    profiles + OpponentBrain (shared by the sandbox and the live controller)
drill.ts        Drill base class + DrillContext/DrillEvent/OpponentDirective contracts
engine.ts       DrillRunner: tick loop, attempt resolution, combo windows, session limits
sandbox.ts      SandboxArena: an offline arena that implements TrainableBot with a simulated learner
drills/*.ts     one file per skill family, each a small state machine on top of the runner
trainer.ts      PvpTrainer: sessions, storage, progression, dashboard state, routines
realbot.ts      mineflayer adapter (TrainableBot view, student view, live opponent controller)
storage.ts      atomic JSON persistence
progression.ts  XP/levels/achievements/streaks/challenges/skills
recommend.ts    weakness-based recommendations + adaptive difficulty
custom.ts       custom drill and routine validation
server.ts/ui.ts dependency-free dashboard (JSON API + one HTML page)
cli.ts          `dashboard`, `live`, `drills`, `summary` commands
```

Design rules:

- **One measurement path.** Both modes drive the same `DrillRunner`, so a sandbox session and a live
  session produce identical-shaped results.
- **No fabricated metrics.** Anything that cannot be observed (remote crits, remote arrow ownership,
  another player's key presses) is either measured through its observable proxy and labelled, or the
  drill skips with an explanation.
- **Drills own skill logic only.** Attempts, hits, misses, combos and damage are the runner's job.
- **Cleanup always.** The runner removes its listeners on stop; drills unsubscribe through the base
  class; the dashboard closes its server on SIGINT.

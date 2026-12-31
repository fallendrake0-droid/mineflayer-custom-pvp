# Configuration reference

Two layers exist:

1. **`PvPConfig`** — the supported, validated configuration (`bot.pvp.updateConfig(...)`).
2. **`FullConfig`** — the low-level melee options (`bot.swordpvp.options` / `setOptions`), kept for
   backwards compatibility with 1.x.

Everything is optional; only the parts you pass are merged over the defaults.

---

## `PvPConfig`

```ts
import { DEFAULT_PVP_CONFIG } from '@nxg-org/mineflayer-custom-pvp';
bot.pvp.updateConfig({ combat: { aggression: 0.8 }, defense: { retreatHealth: 8 } });
```

Validation rules:

- **Wrong type** (e.g. `aggression: 'high'`, `strafe: 'yes'`, unknown `targetSelection`) → error.
  `updateConfig` throws `RangeError`; `validate()` reports it.
- **Out of range number** → clamped, reported as a warning (`value will be clamped to [min, max]`).
- **Unknown keys** → ignored.
- **Unknown enum value** → error listing the accepted values.

### `combat`

| Key | Type | Default | Range | Effect |
| --- | --- | --- | --- | --- |
| `enabled` | boolean | `true` | – | master switch; `false` disables attacking, crits, strafing and weapon switching |
| `adaptiveMovement` | boolean | `true` | – | let the movement planner adapt spacing per tick instead of holding a fixed offset |
| `predictiveTargeting` | boolean | `true` | – | aim at the velocity-predicted position |
| `weaponSwitching` | boolean | `true` | – | allow automatic weapon selection |
| `defensiveBehavior` | boolean | `true` | – | enable retreat/eat/shield handling |
| `targetSelection` | `'nearest' \| 'threat' \| 'lowest_health' \| 'adaptive'` | `'adaptive'` | – | scoring strategy used by `selectTarget()` |
| `maxTargetDistance` | number | `24` | 1 – 128 | maximum distance (blocks) for a candidate target |
| `aggression` | number | `0.65` | 0 – 1 | 0 keeps distance and backs off early, 1 stays glued to the target; also feeds the movement planner |
| `crits` | boolean | `true` | – | jump/reaction crits |
| `strafe` | boolean | `true` | – | strafe while in range |

### `performance`

| Key | Type | Default | Range | Effect |
| --- | --- | --- | --- | --- |
| `updateInterval` | integer (ms) | `50` | 50 – 1000 | how long `nearbyTargets()`/`selectTarget()` results are cached |
| `maxTrackedTargets` | integer | `10` | 1 – 64 | hard cap on `TargetTracker` entries |
| `lineOfSightInterval` | integer (ticks) | `3` | 1 – 40 | ticks between raycasts |
| `projectilePlanningInterval` | integer (ticks) | `2` | 1 – 40 | ticks between shot recalculations |
| `maxPathfinderCallsPerSecond` | integer | `4` | 1 – 20 | converted to `perfConfig.pathfinderIntervalTicks = ceil(20 / value)` |

### `weapons`

| Key | Type | Default | Range | Effect |
| --- | --- | --- | --- | --- |
| `autoSwitch` | boolean | `true` | – | equip the best weapon automatically |
| `preferShieldBreaker` | boolean | `true` | – | swap to an axe against a shielding opponent |
| `minDurabilityFraction` | number | `0.1` | 0 – 0.9 | weapons below this remaining durability are heavily penalised (not used while nearly broken) |
| `rangedDistance` | number | `12` | 2 – 128 | distance above which `chooseStyle()`/`engage()` prefers ranged combat |
| `switchCooldownTicks` | integer | `10` | 0 – 100 | minimum ticks between weapon swaps |

`minScoreGain` (hysteresis) is not part of `PvPConfig`; it lives on `bot.pvp.weapons.setOptions({ minScoreGain: 0.1 })`
and defaults to `0.05` (5 % improvement required).

### `defense`

| Key | Type | Default | Range | Effect |
| --- | --- | --- | --- | --- |
| `enabled` | boolean | `true` | – | enable defensive behaviour |
| `retreatHealth` | number | `6` | 0 – 20 | retreat at or below this health (0 disables retreating) |
| `eatBelowFood` | integer | `16` | 0 – 20 | eat when food drops below this value (and no enemy is adjacent) |
| `useShield` | boolean | `true` | – | raise the shield between attacks |
| `disengageDistance` | number | `40` | 4 – 256 | give up the chase beyond this distance |

---

## Low-level `FullConfig` (`bot.swordpvp.options`)

Kept for compatibility. Mutate directly or use `setOptions(patch)` (deep merge + sanity clamps).

```js
bot.swordpvp.setOptions({
  genericConfig: { attackRange: 3, tooCloseRange: 2.4 },
  critConfig: { enabled: true, mode: 'hop' },
  strafeConfig: { enabled: true, mode: { mode: 'intelligent', maxOffset: Math.PI / 2 } },
  shieldConfig: { enabled: true, mode: 'legit' },
  shieldDisableConfig: { enabled: true, mode: 'single' },
  weaponConfig: { autoSwitch: true, preferShieldBreaker: true },
  perfConfig: { lineOfSightInterval: 2, weaponEvaluationsInterval: 4, pathfinderIntervalTicks: 5 },
  aggression: 0.65,
});
```

Defaults (`getConfig(bot)`):

| Group | Default |
| --- | --- |
| `genericConfig` | `viewDistance: 128`, `attackRange: 3`, `tooCloseRange: 2.5`, `enemyReach: 3`, `hitThroughWalls: false`, `missChancePerTick: 0` |
| `tapConfig` | `enabled: true`, `mode: 'wtap'`, `delay: 0` |
| `strafeConfig` | `enabled: true`, `mode: { mode: 'intelligent', maxOffset: π/2 }` |
| `critConfig` | `enabled: true`, `mode: 'hop'`, `attemptRange: 2`, `reaction: { enabled: true, maxPreemptiveTicks: 1, maxWaitTicks: 5, maxWaitDistance: 5 }` |
| `onHitConfig` | `enabled: true`, `mode: 'backoff'`, `kbCancel: { enabled: true, mode: 'jump' }` |
| `rotateConfig` | `enabled: true`, `smooth: false`, `lookAtHidden: true`, `mode: 'constant'` |
| `shieldConfig` | `enabled: true`, `mode: 'legit'` |
| `shieldDisableConfig` | `enabled: true`, `mode: 'single'` |
| `swingConfig` | `mode: 'fullswing'` |
| `followConfig` | `mode: 'standard'`, `distance: 3`, `predictTicks: 4` |
| `weaponConfig` | `autoSwitch: true`, `preferShieldBreaker: true`, `minDurabilityFraction: 0.1`, `switchCooldownTicks: 10` |
| `perfConfig` | `lineOfSightInterval: 2`, `weaponEvaluationsInterval: 4`, `pathfinderIntervalTicks: 5` |
| `defenseConfig` | `enabled: true`, `retreatHealth: 6`, `disengageDistance: 40` |
| `aggression` | `0.65` |
| `cps` | `15` (1.8 only) |

Mode values:

- `tapConfig.mode`: `'wtap' | 'stap' | 'none'`
- `critConfig.mode`: `'hop' | 'packet' | 'manual'` (packet crits are blatant; servers may reject them)
- `onHitConfig.mode`: `'backoff' | 'none'`
- `onHitConfig.kbCancel.mode`: `'jump' | 'none'`
- `rotateConfig.mode`: `'legit' | 'instant' | 'constant' | 'silent' | 'ignore'`
- `shieldConfig.mode` / `shieldDisableConfig.mode`: `'legit' | 'packet'` / `'single' | 'double'`
- `swingConfig.mode`: `'killaura' | 'fullswing'`
- `followConfig.mode`: `'standard' | 'jump' | 'custom'`
- `strafeConfig.mode.mode`: `'circle' | 'random' | 'intelligent'`

## Validation helpers

```ts
import { validateConfig, normalizeConfig, mergeConfig, DEFAULT_PVP_CONFIG } from '@nxg-org/mineflayer-custom-pvp';

validateConfig({ combat: { aggression: 7, strafe: 'yes' } });
// {
//   valid: false,
//   errors:   [{ path: 'combat.strafe', message: 'expected a boolean', value: 'yes' }],
//   warnings: [{ path: 'combat.aggression', message: 'value will be clamped to [0, 1]', value: 7 }]
// }

normalizeConfig({ combat: { aggression: 7 } }).combat.aggression; // 1
mergeConfig(DEFAULT_PVP_CONFIG, { combat: { crits: false } });    // new object, defaults untouched
```

`DEFAULT_PVP_CONFIG` is deeply frozen; `mergeConfig` always returns a fresh copy (a shallow spread
used to throw `Cannot assign to read only property`).

## Runtime updates

`updateConfig` applies immediately:

- weapons: `minDurabilityFraction`, `preferShieldBreaker`, `switchCooldownTicks` → `WeaponManager`
- targets: `maxTrackedTargets` → `TargetTracker`
- defence: the whole `defense` block → `DefensiveController`
- melee: `maxTargetDistance` (`genericConfig.viewDistance`), `crits`, `strafe`, weapon config,
  `defenseConfig`, `lineOfSightInterval`, `pathfinderIntervalTicks`, `aggression`
- target cache is invalidated

Nothing requires a reconnect.

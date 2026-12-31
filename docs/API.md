# API reference

Everything is exported from the package root:

```js
const pvp = require('@nxg-org/mineflayer-custom-pvp'); // plugin function + named exports
const { CombatController, SwordPvp, BowPVP, planMovement, solveShot } = pvp;
```

TypeScript type declarations are generated next to the JavaScript (`lib/**/*.d.ts`).

---

## Plugin

### `plugin(bot, options?) => CombatController`

The mineflayer plugin entry point. Also available as `module.exports.default` for transpiled ESM.

```js
bot.loadPlugin(require('@nxg-org/mineflayer-custom-pvp'));

// With options: mineflayer passes *its own* createBot options to plugins, so wrap it.
bot.loadPlugin((bot) => plugin(bot, { config: { combat: { aggression: 0.9 } } }));

// Or just configure after loading (recommended):
bot.loadPlugin(require('@nxg-org/mineflayer-custom-pvp'));
bot.once('spawn', () => bot.pvp.updateConfig({ combat: { aggression: 0.9 } }));
```

`bot.loadPlugin` defers execution until mineflayer emits `inject_allowed`, so `bot.pvp` exists from
that point on (before `spawn`). Loading the same plugin function twice is a no-op both in
mineflayer and in this library.

| Option | Default | Meaning |
| --- | --- | --- |
| `config` | `{}` | Partial `PvPConfig` passed to the controller |
| `warnOnUnsupportedVersion` | `true` | `console.warn` when the server version is not covered by the installed data |

The plugin returns the controller, so `const pvp = plugin(bot)` also works when called directly.

Side effects on the bot:

- `bot.pvp` — the `CombatController`
- `bot.swordpvp`, `bot.bowpvp` — the melee/ranged controllers (unchanged from 1.x)
- loads `@nxg-org/mineflayer-util-plugin`, `@nxg-org/mineflayer-tracker`,
  `mineflayer-pathfinder` and (when installed) `@nxg-org/mineflayer-smooth-look`
  if they are missing

It is safe to load before the connection exists, it never registers the same listener twice, and
it disposes itself on `end`/`kicked`. Loading it a second time returns the existing controller.

### Events

| Event | Payload | When |
| --- | --- | --- |
| `pvpCompatibility` | `CompatibilityReport` | once, after the handshake (or immediately if `bot.version` is already known) |
| `startedAttacking` | `Entity` | melee combat starts |
| `attackedTarget` | `(Entity, reason: string, ticksToNextAttack: number)` | every swing |
| `stoppedAttacking` | – | melee combat stops |
| `targetBlockingUpdate` | `(Entity, blocking: boolean)` | the opponent's shield state changes |

---

## `CombatController` (`bot.pvp`)

```ts
new CombatController(bot, config?: DeepPartial<PvPConfig>, options?: {
  tolerateInvalidConfig?: boolean; // default false: throw RangeError instead of warning
  throwOnMissingWeapon?: boolean;  // default false
})
```

If `bot.pvp` already exists (the plugin was loaded), the new controller *adopts* its
`SwordPvp`/`BowPVP` instead of starting a second physics loop.

### Properties

| Property | Type | Description |
| --- | --- | --- |
| `config` | `PvPConfig` | normalised, frozen-shape configuration (read-only snapshot) |
| `compatibility` | `CompatibilityReport` | version/protocol/features/dependencies report |
| `compat` | `CompatibilityManager` | the live compatibility manager |
| `inventory` | `CombatInventory` | hand/off-hand/all-item access with graceful fallbacks |
| `weapons` | `WeaponManager` | scoring, switching, cooldown lookups |
| `targets` | `TargetTracker` | bounded entity tracking with velocity/prediction |
| `defense` | `DefensiveController` | armour/food/retreat decisions |
| `swordpvp` | `SwordPvp` | melee controller |
| `bowpvp` | `BowPVP` | ranged controller |
| `disposed` | `boolean` | whether this controller has been disposed |

### Methods

| Method | Returns | Description |
| --- | --- | --- |
| `validate(patch)` | `{ valid, errors, warnings }` | validate without applying |
| `updateConfig(patch)` | `PvPConfig` | deep-merge + normalise + push into the controllers; throws `RangeError` on type errors |
| `nearbyTargets()` | `TargetEntityLike[]` | players within `combat.maxTargetDistance`, cached for `performance.updateInterval` ms |
| `selectTarget(candidates?)` | `Entity \| null` | best target by `combat.targetSelection` |
| `chooseStyle(target?)` | `'melee' \| 'ranged'` | ranged when a bow/crossbow is available and the target is beyond `weapons.rangedDistance` |
| `engage(target?)` | `Promise<Entity \| null>` | attack with the style `chooseStyle` picked |
| `attack(target?)` | `Promise<Entity \| null>` | start melee combat |
| `attackRanged(target?, weapon?)` | `Promise<Entity \| null>` | start ranged combat |
| `stop()` | `void` | stop both controllers, release control states |
| `dispose()` | `void` | remove every listener; idempotent |

```js
const target = bot.pvp.selectTarget();          // best of the nearby players
if (target) await bot.pvp.engage(target);       // melee or ranged, whichever fits
...
bot.pvp.updateConfig({ combat: { aggression: 0.9 } });
bot.pvp.stop();
```

---

## `SwordPvp` (`bot.swordpvp`)

### Methods

| Method | Description |
| --- | --- |
| `attack(target)` | start melee combat (equips a weapon, reuses listeners) |
| `stop()` | stop combat and release controls |
| `dispose()` | remove listeners/timers (idempotent) |
| `setOptions(patch)` | deep-merge low-level `FullConfig` |
| `checkForWeapon(name?)` | find a weapon by category (`'sword'`, `'_axe'`, `'trident'`, exact item name) |
| `changeWeaponState(weapon)` | set `weaponOfChoice` and equip the best match |
| `equipWeapon(item)` | equip a specific item |
| `entityWeapon(entity)` | item an entity is holding (may be `undefined`) |
| `entityShieldStatus(entity)` | whether the entity is blocking with a shield |
| `shieldEquipped()` | whether the bot has a shield in the off hand |
| `getAttackCooldownTicks()` / `getAttackCharge()` / `getAttackDamageMultiplier()` | current weapon timing/damage state |
| `botReach()` / `targetReach()` | AABB-based distances |
| `checkVisibility(force?)` | line of sight, throttled by `perfConfig.lineOfSightInterval` |

### Properties

`target`, `lastTarget`, `weaponOfChoice`, `ticksToNextAttack`, `ticksSinceLastAttack`,
`ticksSinceTargetAttack`, `ticksSinceLastHurt`, `wasInRange`, `wasVisible`, `meleeAttackRate`,
`options` (the `FullConfig`, mutable), `compatibility`.

### Low-level config (`options` / `setOptions`)

`FullConfig` keeps every 1.x key and adds `weaponConfig`, `perfConfig`, `defenseConfig`,
`aggression`. See [CONFIG.md](CONFIG.md).

---

## `BowPVP` (`bot.bowpvp`)

| Member | Description |
| --- | --- |
| `attack(target, weapon?)` | start ranged combat (`bow`, `crossbow`, `trident`, `ender_pearl`, `splash_potion`, `snowball`, `egg`, `crossbow_firework`) |
| `shootAt(yaw?, pitch?, weapon?)` | fire once at explicit angles |
| `stop()` / `dispose()` | release listeners and the charged item |
| `hasWeapon(weapon?)` / `hasAmmo(weapon?)` / `checkForWeapon(weapon?)` | inventory checks (async where equipping is involved) |
| `chargeTicks(weapon?)` | ticks needed to fully charge (Quick Charge aware) |
| `fireworkSetup()` | load a firework into a crossbow |
| `planner` | the `ShotPlanner` instance |
| `options` | `BowPvpOptions` (`arrowNames`, `planningInterval`, `chargeInterval`) |
| `target`, `weapon`, `useOffhand`, `shotInfo`, `enabled` | state |

---

## `WeaponManager`

```ts
const manager = bot.pvp.weapons;
manager.getBestMelee({ targetBlocking: true, targetCategory: 'undead', falling: true });
manager.getBestRanged();
manager.rankWeapons(context);          // scored candidates, best first
manager.shouldBreakShield(context);    // does the target's shield need an axe?
await manager.ensureWeapon(context);   // equip with hysteresis
manager.cooldownTicksFor(item);        // attack cooldown in ticks
manager.isSupportedMelee(item);        // version-aware
manager.setOptions(patch); manager.getOptions();
manager.noteTick(tick);                // advances the switch cooldown clock
```

`WeaponContext`: `{ targetBlocking?, targetCategory?: 'undead'|'arthropod'|'aquatic'|'player'|'other', falling? }`
`WeaponCandidate`: `{ item, stats, score, reason }`

## `TargetTracker`

```ts
const tracker = bot.pvp.targets;
tracker.observe(entity, tick);         // -> TrackedTarget
tracker.predict(id, ticks, 0.94);      // -> Vec3 | null (damped)
tracker.getVelocity(id);               // -> Vec3
tracker.isVisible(id); tracker.setVisible(id, true, tick);
tracker.prune(tick); tracker.forget(id); tracker.clear();
tracker.ids(); tracker.size; tracker.get(id);
tracker.setOptions({ maxTrackedTargets: 10, staleTicks: 40, velocitySmoothing: 0.5 });
```

## Movement helpers

```ts
const { plan, state } = planMovement(input, state); // pure, deterministic
applyPlan(bot, plan, previousPlan);                 // writes only the changes
resetControls(bot);                                 // releases forward/back/left/right/jump/sneak/sprint
blindSide(botPosition, target);                     // 'left' | 'right' | undefined
```

`MovementInput`: `{ botPosition, botYaw, onGround, reach, attackRange, tooCloseRange, target,
adaptive, strafeEnabled, aggression, hasHeadroom, safeToAdvance, critWindowReady, tick, seed? }`

## Defence helpers

```ts
const { DefensiveController, decideDefense, assessThreat, armorPoints, isFood } = pvp;

const defense = new DefensiveController({ retreatHealth: 8 });
defense.getArmorPoints(bot);       // 0..20
defense.findFood(bot);             // best food item or null
defense.hasFood(bot);
defense.decide({ health, food, armor, targetDistance, targetDps, hasFood, hasShield, shieldRaised,
                 inDangerousTerrain, ticksSinceHurt }); // -> DefenseAction
```

`DefenseAction`: `'none' | 'raise_shield' | 'lower_shield' | 'eat' | 'retreat' | 'disengage' | 'escape_terrain'`

## Projectile maths

```ts
const { getProjectilePhysics, solveShot, simulateShot, solveIntercept, bowPower } = pvp;

getProjectilePhysics('bow');        // { speed: 3, gravity: 0.05, drag: 0.99, ... }
solveShot(eye, targetBox, physics); // { pitch, yaw, ticks, velocity } | null
simulateShot(origin, velocity, physics, targetBox); // { hitTick, hitPosition, ... }
solveIntercept(shooterEye, targetBox, targetVelocity, physics); // leading shot
```

`TargetBox`: `{ position: Vec3Like, height?: number, width?: number }`

## Compatibility

```ts
const compat = bot.pvp.compat;
compat.supports('mace');            // boolean, per connected version
compat.isOffHandActive(entity);     // hand-state flag
compat.isBlockingWithShield(entity);
compat.isUsingItem(entity);
compat.report();                    // CompatibilityReport
compat.summary();                   // one-line string
compat.warnIfUnverified(log?);      // true when a warning was emitted
compat.refresh();                   // re-read bot.version (after a reconnect)
```

## Config helpers

```ts
const { DEFAULT_PVP_CONFIG, validateConfig, normalizeConfig, mergeConfig } = pvp;

validateConfig({ combat: { aggression: 2 } }); // { valid: true, errors: [], warnings: [...] }
normalizeConfig({ combat: { aggression: 2 } }); // aggression === 1
```

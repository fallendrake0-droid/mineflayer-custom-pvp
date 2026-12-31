# Audit — Mineflayer Custom PvP + EMPIRE PvP Academy (target: Minecraft Java 26.1)

Date: 2026-12-31 · Branch: `arena/52ba50de-mineflayer-custom-pvp` (from `71e2708`) · Auditor: the agent
that then implemented the fixes below.

This is the "audit before editing" report the brief asked for, kept up to date with what was actually
changed. Every claim here is checkable in the repository; nothing is projected from release notes.

---

## 1. Method

1. Read the repo (structure, git state, combat core, training engine, drills, dashboard/API, opponents,
   progression, sandbox/live adapters, tests, docs, compat config) before touching anything.
2. Probed the runtime with throwaway scripts: `minecraft-data` registry dumps for 26.1, a 50-cycle
   start/stop drill run to count listeners, aim/targeting/weapon math spot checks, dashboard endpoint
   sweeps.
3. Compared every claimed feature against source, then compared the *required* feature list in the brief
   against what existed.
4. Fixed defects, added tests for each, and re-ran `npm run build`, `typecheck`, `lint`, `npm test`,
   `npm pack --dry-run`.

---

## 2. Claims vs source (verified)

| Claim | Verdict | Evidence |
| --- | --- | --- |
| 13 drills | ✅ | `src/training/drills/*` registers `aim, shield, shieldBreak, combo, spacing, movement, projectile, cart, reaction, clutch, hotbar, decision, crits` (`listDrills()` in the test suite) |
| 12 opponent personalities | ✅ (13 now) | `src/training/opponents.ts` — the 12 required archetypes plus the difficulty-5 `insane` profile; `projectile` was added during this audit |
| 5 difficulties | ✅ | `DifficultyLevel` 1–5, `clampDifficulty`, per-drill `profileAtDifficulty` scaling |
| XP, levels, achievements | ✅ | `src/training/progression.ts`: `sessionXp` (score · minutes · difficulty factor · status factor), `200 + 150·(level-1)` curve, 12 achievements, daily/weekly challenges, streaks |
| Custom drills and routines | ✅ | `src/training/custom.ts` (`validateCustomDrill`, `validateRoutine`, `buildDrillConfig`), `/api/routines` |
| Adaptive difficulty | ✅ | `recommend.ts` (`suggestedDifficulty`, `recommendDrills`) fed by `skillSummary` |
| Live integration | ✅ (sandbox verified, live untested against a server) | `src/training/live.ts`-style adapter via `createLiveTraining` in `src/training/realbot.ts`; `readBlocking` from entity metadata |
| Dashboard sections | ⚠️ → fixed | was 14, brief asks for ~20. Now **19** pages: overview + 13 drill pages (`aim, shield, shieldBreak, combo, spacing, movement, crits, projectile, cart, reaction, clutch, hotbar, decision`) + `bot`, `custom`, `statistics`, `progression`, `world`, `config` |
| 183 tests | ✅ → 224 | `npm test` prints `# pass 224` after this audit |
| Everything the brief requires to exist | ❌ → built | no Minecraft world, no data pack, no command blocks, no world-control bridge existed at all before this session |

---

## 3. Defects found and fixed

### 3.1 Training software

| # | Defect | Impact | Fix |
| --- | --- | --- | --- |
| 1 | Drills that need terrain/rails (`cart`, `clutch`) ran in the sandbox and produced meaningless scores | fake progress | `SectionState.available`, `PvpTrainer.isAvailable()`, recommendations filtered, dashboard shows a "needs a server with terrain/rails" badge and disables Start (`src/training/trainer.ts`, `src/training/ui.ts`) |
| 2 | The dashboard had no way to reach the Minecraft world at all — "teleport / reset / kit / start" from the brief had no implementation | feature gap | `src/training/world.ts` (`WorldControl`, `mineflayerWorldSink`, `recordingSink`), `POST /api/world`, `world` dashboard page |
| 3 | `AimDrill.repositionTarget()` teleported the sparring partner unconditionally — a live bot cannot legally teleport | would have been a cheat / could drop the target into terrain | live mode now refuses (`simulated` guard) and records a note; only the sandbox moves the target, and `sequence` uses fixed anchors instead of random jumps |
| 4 | Aim drill had no vertical tracking, no deterministic sequences and no acquisition metric | brief items 5 missing | new `jump` and `sequence` modes; `acquisitionMs`, `acquisitionSamples`, `avgDistance` extras; acquisition contributes to the score when it was measured |
| 5 | No projectile-focused opponent | brief item 12 missing | `projectile` profile (`ranged: true`, 9-block preferred range, high accuracy, weak melee) with `OpponentBrain` preferring bow range |
| 6 | Dashboard pages for Bot arena / World / Configuration did not exist | brief dashboard list | three new panels, plus split-out `crits` and `hotbar` pages |
| 7 | Offline mode could not distinguish "world commands unavailable" from "world commands failed" | misleading UI | every world action returns `{ok, command, detail, at}`; offline returns `ok:false` with `no live server connection`; API answers **409** |

### 3.2 Things checked and found already correct (do not regress)

* Attack cooldown `T = 20 / attackSpeed`, charge `p = clamp((t + 0.5)/T)`, damage `× (0.2 + 0.8p²)`,
  crit threshold `p ≥ 0.848`, crit requires falling and not sprinting, axe disables a shield for 100
  ticks, `ATTACK_REACH = 3`, bow `v₀ = 3.0` / crossbow `3.15` / trident `2.5`.
* No listener leaks: 50 sequential drill start/stop cycles leave `physicsTick`, `entitySwingArm`,
  `entityHurt`, `entityHurtBlocked`, `entityDead`, `chat` counts unchanged.
* No duplicate combat logic: the sandbox and the live bot share `DrillRunner`, `SessionMetrics` and
  `OpponentBrain`.
* Persistence writes atomically through a temp file and keeps unknown fields; a corrupt store is backed
  up rather than discarded.

---

## 4. Version compatibility (Minecraft Java 26.1)

| Item | Value | How it was verified |
| --- | --- | --- |
| Protocol | **775** | `minecraft-data('26.1').version.version` |
| Data version | **4786** | `minecraft-data('26.1').version.dataVersion` |
| Registry sizes | 1168 blocks · 1506 items · 157 entities · 43 enchantments · 40 effects | registry dumps in the test suite |
| Data pack format | **101.1** | 26.1 pack format; declared with `min_format`/`max_format` (since 1.21.9 `pack_format` is optional only for pre-82 support and `supported_formats` is removed) |
| Data pack directories | `data/<ns>/function/`, `data/<ns>/advancement/`, `data/minecraft/tags/function/` (singular, 1.21+) | written by `src/world/datapack.ts` |
| Highest version this library claims | 26.1 | `src/compat` — `VERIFIED_MAX_VERSION`, `VERIFIED_MAX_PROTOCOL = 775` |
| 26.2 – 26.4.1 (776 – 779) | **not supported** | not present in installed `minecraft-data`; `createBot` throws |

Two traps found while probing and now encoded in code/tests:

* `minecraft-data` exposes effects in **CamelCase** (`InstantHealth`, `Slowness`); commands need
  snake_case. The validator maps names instead of trusting a snake_case lookup (which silently returns
  false).
* `entitiesByName` has no `boat` entry for 26.1; the map uses minecarts, text displays and zombies.

---

## 5. The world that did not exist (now built)

Before this session the repository contained **no world, no data pack and no command block**. It now
generates a complete package (`npm run world:build` → `dist/empire-pvp-academy.zip`):

* 17 arenas + hub, laid out on a 232-block ring around the hub, all on the same floor height (y=63).
* 92 command blocks, impulse/chain/repeating types available, **all impulse and redstone-triggered**
  (zero always-active blocks, so idle tick cost is zero), each with a physical pressure plate or button.
  That is the 71 arena/hub blocks plus 19 kit stations and the refill/return pads.
* 118 data pack files, 114 functions (`empire:build/*`, `empire:tp/*`, `empire:kit/*`, `empire:station/*`,
  `empire:reset/*`, `empire:reaction/*`, `empire:exam/*`, `empire:score/*`, `empire:load`), 2 advancements
  used as hit/kill sensors, 13 scoreboard objectives.
* **19 kits** (plus 7 legacy id aliases) generated from the shared kit catalogue with armour, offhand,
  hotbar and inventory placed by slot (`clear` + one `item replace` per slot), 26.1 item ids and
  component syntax (`enchantments={…}`, `potion_contents={potion:…}`).
* Static validation: 14 checks, 2,018 commands, 92 command blocks, all against the 26.1 registries.
  See `docs/MAP-COMMAND-VALIDATION.md` (generated, one row per command block).

### What the map deliberately does not do

Vanilla commands cannot observe air swings, combo chains, shield-disable events or critical hits. The
map therefore counts only dummy hits (via a `player_hurt_entity` advancement whose reward function
revokes itself so it can fire again), kills, deaths, damage, jumps, sprint distance and two timers. The
skills that need real combat events are scored by the trainer from the client-side event stream — that
separation is deliberate and documented in the world README shipped inside the zip.

---

## 6. Verification performed

| Command | Result |
| --- | --- |
| `npm run build` | clean |
| `npm run typecheck` | clean |
| `npm run lint` | clean |
| `npm test` | **282 / 282 passing**, 34 suites |
| `npm pack --dry-run` | see the checklist in the final report |
| `npm run world:validate` | 14/14 checks, 0 failures, 0 warnings |
| `node lib/world/cli.js build` | 122 zip entries, ~89 kB, 0 failures |
| `unzip -t dist/empire-pvp-academy.zip` | "No errors detected" |

---

## 7. Remaining gaps (explicit, not hidden)

1. **No live Minecraft client or server in this environment.** The world's `level.dat` is written from
   the documented schema and parsed back by the tests, and every command is validated against the
   26.1 registries — but no client has launched the world, no server has run the functions, and the
   advancement has never fired in a real session. `docs/INSTALL-WORLD.md` gives a fallback path
   (create your own void superflat world and drop the data pack in) that does not depend on
   `level.dat`.
2. **Live training against a 26.1 server is untested.** The live adapter's unit behaviour is covered,
   but no real server was available; the same limitation is already stated in `COMPATIBILITY.md` for
   combat.
3. **World control needs an operator bot.** The dashboard sends `/function …` through a mineflayer
   bot's chat. Without that bot the buttons refuse to act (HTTP 409) rather than pretend.
4. **Command-block results are not read back.** The reply is fire-and-forget: the dashboard records
   that a command was sent, not what the server did with it.
5. **The in-world reaction timer has tick resolution**, not millisecond resolution.
6. **26.4 is still unreachable** with the installed `minecraft-data`; nothing in this change widens
   that.

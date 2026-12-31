# PvP Skills Trainer — build report

Stage-by-stage record of what was implemented, how it was reviewed and tested, and what could not be
verified in this environment. Written while doing the work, not after it.

Environment: Node 22.22.3, TypeScript 5.9.3, mineflayer 4.39.1, verified Minecraft range 1.8.8 … 26.1
(26.4/26.4.1 are not reachable, see [COMPATIBILITY.md](../COMPATIBILITY.md)). No Minecraft server is
available here, so live-mode behaviour is verified through the adapter's fakes and the shared engine.

---

## Stage 1 — Requirements and measurement model

**Built.** Read the requirement list, inspected the existing engine (`src/combat/*`) and decided the
architecture: the bot is the **opponent**, the human is the **student**, drills measure the student
from server-observable signals only.

**Key decision.** An earlier draft had the library attacking the student and crediting hits to the
bot's "progress" — that is fake player progress, so it was discarded. `StudentHandle` was introduced
instead: every drill reads the student's swings, damage, equipment, distance and shield state.

**Verified.** Nothing to run yet; design reviewed against the existing combat tables (reach 3,
cooldown `20/speed`, shield disable 100 ticks for axes).

---

## Stage 2 — Core engine

**Built.** `src/training/{types,geometry,metrics,opponents,drill,engine,sandbox}.ts`.

- `SessionMetrics` is the single place hit/miss/combo/reaction math lives.
- `DrillRunner` resolves attempts: a swing with no damage within 4 ticks is a miss; damage on the
  trainer inside that window is a hit; damage on the student is "taken"; combos break after 40 ticks.
- `SandboxArena` implements `TrainableBot` so drills run offline against a simulated learner, with the
  real combat math (reach, cooldown, damage multiplier, axe shield-disable), ballistics and chat.

**Defects found by running it (and fixed).**
1. `ctx.tick` was wired through a getter that my first patch overwrote — reverted; the getter is the
   only source of the clock.
2. Entity identity: the arena exposed two wrappers for the same entity, so `entityHurt` never matched
   the trainer and **hits were always 0**. Fixed by comparing entity ids and making the bot-facing
   entity the fighter's entity object.
3. Damage was always 0 because the arena synced `bot.health` *after* emitting `entityHurt`. Fixed.
4. The brain held spacing at ~3.3 blocks — "good spacing" that can never land a hit. Melee spacing is
   now clamped to 2.65 blocks.
5. Extras written inside a drill's `score()` were missing from the stored snapshot; the runner now
   scores before snapshotting.

**Tests.** `test/training-sandbox.test.ts` (12 tests: geometry, metrics, fights, shield block, axe
shield-disable, arrows, hotbar simulation, chat).

---

## Stage 3 — Aim, spacing, shield, shield break

**Built.** `drills/aim.ts` (6 modes), `drills/spacing.ts`, `drills/defense.ts` (`ShieldDrill`,
`ShieldBreakDrill`).

**Review notes.**
- Shield breaking is staged from observable state: pressure → your held item becomes an axe → the
  trainer's shield goes down (axe hit, 100 ticks) → your held item is a sword again → follow-up damage.
  No stage is assumed.
- Blocks are counted from `entityHurtBlocked` when the server sends it; otherwise the drill infers a
  block from "no damage within 3 ticks" only when `student.blockingKnown()` is false, records
  `inferredBlocks` and puts the inference in the session notes.

**Tests.** Covered by the drill suite (shield blocks/failed blocks, spacing classification,
shield-break stages, scores in 0–100).

---

## Stage 4 — Combo, movement, reaction, hotbar, decisions, crits

**Built.** `drills/offense.ts`, `drills/movement.ts`, `drills/hotbar.ts`, `drills/decision.ts`.

**Review notes.**
- Reaction stimuli are randomised per stimulus (20–55 ticks) so they cannot be counted down, and a
  defence only counts when it *changes* (shield goes up / step out of reach).
- Hotbar prompts skip items you already hold, so latency is never a free pass.
- Crits: remote crit flags do not exist in the protocol, so the drill scores the observable conditions
  and says so in its notes.
- Decisions: four scenario types, each with a window and an action family read from swings, held item
  and distance.

**Defects found.** Reaction drill counted a response at 0 ms when the shield was already up, and the
hotbar drill's simulated learner had its swap overwritten by its own weapon logic on the next tick
(hand lock added).

**Tests.** 10 drill scenarios + per-metric assertions in `test/training-drills.test.ts`.

---

## Stage 5 — Projectile, minecart, clutch

**Built.** `drills/environment.ts`.

**Review notes.**
- Projectiles are real entities with vanilla gravity/drag and the shared ballistic solver. The
  trainer shoots; dodging is measured by arrow lifecycles and damage.
- Aim mode measures only landing hits, because arrow ownership is not in the protocol.
- Minecart and clutch **skip with an explanation** when the world does not have rails/height. No
  invented numbers.

**Tests.** Arrows fired > 0 in the sandbox, skip paths asserted for cart/clutch/aim-mode.

---

## Stage 6 — Opponents and adaptive difficulty

**Built.** 12 profiles, `OpponentBrain` with `OpponentBehaviour` overrides, `profileAtDifficulty`,
`suggestedDifficulty`, `recommendDrills`.

**Review notes.** Difficulties scale reaction time, aim error, mistakes and cadence; recommendations
come from measured skill averages (weakest first), then untrained drills.

**Tests.** Profile invariants, difficulty scaling (easy has larger aim error and slower reactions),
recommendation ordering, difficulty raise/lower rules.

---

## Stage 7 — Persistence and progression

**Built.** `storage.ts` (atomic JSON, corrupt-file backup, session cap), `progression.ts` (XP, levels,
personal bests, streaks, daily/weekly challenges, 15 achievements, skill summaries, history).

**Review notes.** No database dependency exists in the project, so JSON file storage is the honest
choice; the file is merged into a fresh profile on load and written via temp-file + rename.

**Tests.** Round-trip, corrupt file backup, trimming, reset, XP rules (aborted < completed, skipped =
0), achievement predicates, streak across days, deterministic challenges, personal bests, skill
summaries, recommendations, adaptive difficulty.

---

## Stage 8 — Dashboard and server

**Built.** `trainer.ts` (sessions, dashboard state, routines), `server.ts` (HTTP JSON API + host
allowlist), `ui.ts` (single-page dashboard, responsive, no framework/CDN), `cli.ts`
(`dashboard`/`live`/`drills`/`summary`).

**Review notes.** 14 sections; per-drill start/stop/difficulty/mode/length/score/history; live panel
with score, attempts, hits, accuracy, damage and drill extras; progression panel with level, XP bar,
streak, skills, challenges, achievements and recommendations. Foreign `Host` headers are rejected.

**Verified manually.** Started the server (`node lib/training/cli.js dashboard`), ran a spacing session
end to end: 400 ticks, score 99.5, XP recorded, achievement unlocked, challenge completed, history
point stored; UI script parsed with `node --check`.

**Tests.** `test/training-trainer.test.ts` (11 tests: end-to-end sandbox sessions, stop/replace,
dashboard shape, routines, HTTP start/tick/stop/state/health, bad requests, 403 host, routine API).

---

## Stage 9 — Live adapter

**Built.** `realbot.ts` — `trainableBotFromMineflayer`, `createLiveTraining` (student view + opponent
controller), `readBlocking` (living-entity flags, index 8), weapon cooldown + profile interval pacing,
hotbar weapon selection, off-hand shield activation.

**Review notes / defects found.**
1. Shield state was read from a mineflayer control state that does not exist → the controller now
   tracks its own shield flag and only reports blocks from real metadata.
2. Attack pacing used a wall clock; it now uses an internal 20 Hz tick counter so cooldowns are exact.
3. `lookAt` required a `vec3` instance; replaced with yaw/pitch from the geometry helpers.

**Limitation.** No server here: the adapter is exercised through a fake bot that emits `physicsTick`,
`entitySwingArm` and `entityHurt`. That proves the wiring, the cooldown pacing and the metric path,
**not** real-server behaviour.

**Tests.** `test/training-live.test.ts` (5 tests: metadata parsing incl. unknown, wrapper delegation,
controller movement/attack/shield/detach, full session through the runner with real hit accounting,
drill rules identical outside the sandbox).

---

## Stage 10 — Verification and documentation

**Commands run at the end of the work**

| Command | Result |
| --- | --- |
| `npm run typecheck` | clean |
| `npm run lint` | clean (0 errors, 0 warnings) |
| `npm test` (build + tests + `node --test`) | 183 tests, 183 pass, 0 fail |
| `npm pack --dry-run` | 171 files, 265 kB package, training files included |

**Documentation.** `docs/TRAINING.md` (drills, metrics, scoring, storage, API, limitations),
`docs/ARCHITECTURE.md` (module map and design rules), `README.md` (trainer section, quick start,
examples, limitations), this report.

**Documented limitations** (also in TRAINING.md §9): live sessions were not run against a server;
remote crit flags, arrow ownership and key presses are not transmitted; shield state depends on
metadata index 8 and falls back to inference; minecart/clutch need terrain.

---

## Known gaps / future work

- A real-server smoke test would be the next step; the wiring is ready (`npm run trainer:live`).
- The sandbox learner is competent by design (it uses the same brain as the trainer), so sandbox
  scores are optimistic — they are flagged `simulated` and never presented as player progress.
- Some servers do not send equipment for other players; `heldItemName()` then returns
  `undefined` and item-based drills (hotbar, shield break) need a server that does.

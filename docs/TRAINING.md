# PvP Skills Trainer

A complete training loop built on the same combat engine the bots use. **The bot is the sparring
partner; you are the trainee.** Every number in a session is observed from the world — your swings,
the damage the trainer takes, the damage you take, the distance between you — and turned into
attempts, hits, misses, accuracy, combo state, reaction time and stage timings.

Nothing is simulated into the player's progress. When the sandbox is used (no server), the session
is flagged `simulated: true` and its results are marked in the UI.

---

## 1. Two ways to run it

### Offline sandbox (no server needed)

```bash
npm install
npm start                  # build + dashboard on http://localhost:8699 (kit editor: /config)
npm run trainer            # same thing, without npm's "start" lifecycle
npm run trainer:summary    # your level, skills, recommendations
npm run trainer:drills     # list the drills
npm run kits               # every kit, its loadout and its limitations
```

`npm start` edits `kits.json` in the project root (copy `kits.example.json` to start from a working
override). Pass flags through with `npm start -- --port 8700 --kits ./my-kits.json`.

The sandbox arena contains two fighters: **the trainer** (the bot this library controls) and **the
student** (a simulated learner with a configurable skill profile). Both fight with the real combat
math, real reach, real cooldowns and a real shield-disable rule, so drills exercise the same code
path as a live server. Results are stored with `simulated: true` so they are never mistaken for a
human's progress.

```ts
import { PvpTrainer } from '@nxg-org/mineflayer-custom-pvp';

const trainer = new PvpTrainer();
trainer.start({ drillId: 'aim', difficulty: 2, durationTicks: 1200 });
setInterval(() => trainer.tick(), 50); // 20 ticks per second
```

### Live server (training a real player)

```bash
npm run build
node lib/training/cli.js live --host play.example.net --username TrainerBot --student YourIGN \
     --auth microsoft --profile intermediate
```

```ts
import mineflayer from 'mineflayer';
import { createLiveTraining, PvpTrainer } from '@nxg-org/mineflayer-custom-pvp';

const bot = mineflayer.createBot({ host: 'localhost', username: 'TrainerBot' });
const setup = createLiveTraining(bot, { student: 'YourIGN', profileId: 'intermediate' });
const trainer = new PvpTrainer({
  trainer: setup.trainer,   // the bot, seen as the sparring partner
  student: setup.student,   // your player, observed from entity updates
  opponent: setup.opponent, // drives the bot's body from the shared brain
});

bot.once('spawn', () => trainer.start({ drillId: 'shield', difficulty: 3 }));
```

### Singleplayer world (Open to LAN)

A mineflayer bot cannot attach to a singleplayer world directly — you expose it:

1. In game: **Esc → Open to LAN**, tick **Allow Cheats**, start. Chat prints `Local game hosted on port NNNNN`.
2. Point the trainer at that port on the same machine:

```bash
node lib/training/cli.js live --host 127.0.0.1 --port NNNNN \
     --username TrainerBot --student YourIGN \
     --auth offline --version 26.1 \
     --dashboard --dashPort 8699
```

3. `/op TrainerBot` in chat so the dashboard's **World controls** can run `/function …`.
4. Options → **Pause on lost focus: OFF**, otherwise the integrated server stops ticking while you read
   the dashboard and the bot freezes with it.

The port changes every time you open the world, so the CLI probes the address first and prints the LAN
recipe instead of an `ECONNREFUSED` stack. LAN sessions run with `online-mode=false`, which is why
`--auth offline` is correct; use `--auth microsoft` for public servers. `--version 26.1` matches the
target version of this repository — omit it (or `--version auto`) to let mineflayer detect the server.

The controller only uses ordinary client actions: control states, `look`, `attack`, off-hand
`activateItem` and hotbar selection. It never sends packets a normal client would not send, respects
the real weapon cooldown plus the profile's extra attack interval, and its aim is jittered by the
profile's `aimErrorRadians`.

---

## 2. What is measured, and how

| Metric | Source |
| --- | --- |
| Attempt | A swing you make (`entitySwingArm` for your entity) |
| Hit | Your swing followed by damage on the trainer before the 4-tick window closes |
| Miss | Your swing that produced no damage, or a swing absorbed by the trainer's shield |
| Accuracy | `hits / (hits + misses)` |
| Damage | Health deltas on both fighters, per event (never `20 - health`) |
| Combo | Consecutive hits; a 40-tick gap without a hit breaks the chain |
| Reaction | Ticks between a stimulus (trainer swing / chat prompt) and your answer, in ms |
| Tracking | Per-tick crosshair error against the target hitbox, `onTargetTicks / samples` |
| Consistency | 1 − normalised σ of the per-tick aim error |
| Distance | Eye-to-hitbox distance, the same measure the engine uses for the 3-block reach |
| Knockback | Distance gained by the trainer in the ticks after a landed hit |
| Blocks | Trainer swing + shield up + no damage (or `entityHurtBlocked` when the server sends it) |

Drill-specific numbers live in `metrics.extra` and are documented in each drill's section below.

---

## 3. The drills

### Aim (`aim`)
Modes: `flick`, `tracking`, `reactive`, `close`, `long`, `strafe`, **`jump`**, **`sequence`**.
Records accuracy, hits/min, aim error (mean/best), crosshair consistency, re-acquisition time,
**acquisition time** (`acquisitionMs` = the mean window from losing the crosshair to having it back on
the target, only reported when the crosshair actually left) and **average distance** (`avgDistance`).
`sequence` walks a fixed four-anchor ring instead of random jumps, so two sessions on the same seed are
comparable. `jump` makes the sparring partner leave the ground, so the crosshair has to move on two
axes.

Only the offline sandbox may reposition the target. A live sparring partner walks; the drill refuses to
teleport it and writes a note saying why — teleporting would be an ability a real player does not have,
and it could drop the bot inside terrain.

### Shield (`shield`)
Modes: `block`, `survive`, `counter`. The trainer swings on a fixed cadence (`attackInterval`).
Records blocks, failed blocks, damage taken, counter-hits and the shield-up lead time.
If the server does not expose another player's shield state, blocks are **inferred** from "no
damage within 3 ticks" and the session notes say so (`inferredBlocks` in `extra`).

### Shield break (`shieldBreak`)
Modes: `standard`, `timed`, `moving`. The trainer holds its shield up; you must run the real
technique: pressure with a sword → swap to an axe → break the shield (an axe disables it for 100
ticks in vanilla, implemented in the arena as well) → swap back → land the follow-up.
`extra`: `shieldBreaks`, `followUps`, `attemptsStarted`, `failedAttempts`, `avgStageTicks`.
Every stage is detected from equipment changes and shield state, not from a script you follow.

### Combo chamber (`combo`)
Modes: `pressure`, `punish`. Trainer aggression is cranked up; it shields between hits and strafes
out of reach. `extra`: `bestChain`, `comboBreaks`, `avgKnockback`, `distance`, `hitsLanded`.

### Spacing (`spacing`)
Modes: `hold`, `punish`. Every tick the distance is classified as below the optimal band, inside it,
or beyond your reach. `extra`: `optimalTicks`, `tooCloseTicks`, `tooFarTicks`, `samples`,
`distance`. Warnings are emitted as `message` events (rate limited).

### Movement (`movement`)
Modes: `strafe`, `knockback`, `burst`. Measures lateral speed while in the danger zone, recovery time
after a knockback, and in-and-out bursts. Key presses of another player are never visible, so W-tap
and S-tap training shows up as *distance changes*, not as a key log.

### Reaction (`reaction`)
Modes: `defend`, `punish`. The trainer attacks at randomised intervals (20–55 ticks by default,
configurable) so the stimulus cannot be anticipated. A defence counts only if it *changes*: the
shield goes up, or you step out of reach, within 12 ticks (600 ms).

### Hotbar (`hotbar`)
Modes: `sequence`, `reactive`. The trainer announces an item on chat and times your swap from the
equipment the server reports. Prompts that are already satisfied are skipped so latency is never
faked. `extra`: `prompts`, `answered`, `timeouts`, `avgSwitchTicks`, `bestSwitchTicks`.

### Projectile (`projectile`)
`dodge` — the trainer shoots real arrows (ballistic solve + vanilla gravity/drag) and the drill
counts arrows fired, dodged, hits taken and distance moved.
`aim` — measures *your* landing hits and accuracy; arrow ownership is not in the protocol, so it
never claims a per-arrow hit rate. `aim` mode is skipped in the sandbox with an explanation.

### Minecart (`cart`)
Modes: `race`, `combat`, `pursuit`. The student's cart is found as a minecart entity that follows
them; speed, distance, top speed, stability and collisions are derived from its position deltas.
Requires a world with rails, so it **skips** with a note when there is no cart.

### Clutch (`clutch`)
Monitor mode: every fall over 3.5 blocks is scored by whether fall damage was actually taken. Needs
terrain with height; skipped elsewhere. Watches reality instead of scripting a ledge.

### Decisions (`decision`)
Scenarios the trainer creates (shield up, shield open, pressure, runner). Each has a window and one
correct answer family — axe, attack, disengage, chase — read from your swings, your held item and the
distance. `extra`: `decisions`, `correctDecisions`, `avgDecisionTicks`, `decisionRate`.

### Critical hits (`crits`)
Measures the share of your landed hits thrown while *falling* (airborne, `velocity.y < 0`). Servers
never transmit another player's crit flag, so the drill scores the observable conditions and says so
in the session notes.

---

## 4. Opponents

Thirteen personalities — the twelve required archetypes plus the difficulty-5 `insane`:
`beginner`, `intermediate`, `advanced`, `expert`, `aggressive`, `defensive`, `strafing`, `combo`,
`shield`, `axe`, `projectile`, `unpredictable`, `insane`. Each has reaction ticks, aim error, shield
chance, shield-break chance, strafe frequency, jump chance, preferred range, aggression and miss
chance; `projectile` additionally sets `ranged: true`, which makes the brain hold bow range (9 blocks)
and shoot instead of closing into melee. `profileAtDifficulty(profile, level)` scales them for levels 1–5, and drills can override
individual parts of the behaviour (movement style, forced shield, forced weapon, ranged mode)
without losing the personality.

Melee spacing is clamped to 2.65 blocks: the brain will not "hold good spacing" at 3.3 blocks where
it can never land a hit.

### Kit-aware opponents

The opponent options above describe *how well* the bot plays. A **kit** describes *what it plays
with*: 19 validated loadouts, each with its own strategy layer, plus 7 kit difficulties (Beginner …
Master, Adaptive) and 8 personalities (Aggressive, Defensive, Tactical, Combo-focused,
Movement-focused, Counterattacker, Unpredictable, Survival-focused). Difficulty and personality only
change decisions and timing — never damage, enchantments or gear.

```bash
node lib/training/cli.js kits                       # the whole catalogue
node lib/training/cli.js live --username Bot --student You --kit netheriteMace --personality aggressive
```

The dashboard's **Bot** page has the same selection (`GET /api/kits`, `POST /api/kit`), and in the
sandbox the selected kit is loaded into the virtual trainer so the mace bot really jumps, charges and
smashes. Full kit contents, strategies and per-kit limitations: **[KITS.md](KITS.md)**.

---

## 5. Progression

- **XP** — `score × 120 × minutes × (0.7 + 0.15·difficulty)`; aborted sessions pay 35 %, skipped and
  failed pay nothing.
- **Levels** — `200 + 150·(level − 1)` XP each, up to level 100.
- **Personal bests** per drill.
- **Streaks** by local calendar day (same day counts once, a gap resets to 1, best is kept).
- **Daily challenges** — three per day, deterministic from the date: "score N+ in drill X".
- **Weekly challenge** — a session-count goal for one drill, deterministic per ISO week.
- **Achievements** — 15 pure predicates over the recorded sessions (see
  `src/training/progression.ts`). Nothing is granted by hand.
- **Skills** — per-skill average over the last 10 sessions, with trend, used for recommendations.

### Recommendations & adaptive difficulty

`recommendDrills()` picks drills for your weakest measured skills first, then drills you never
played, then repeats for the next weakest. `suggestedDifficulty()` raises the level after two
sessions averaging 85+ and lowers it after a session below 45.

---

## 6. Persistence

No database dependency exists in this project, so progress is stored as a single JSON file written
atomically (temp file + rename):

```
~/.mineflayer-custom-pvp/training.json     # default, override with --store or StorageOptions.file
```

- Unreadable files are copied to `training.json.corrupt-<timestamp>` and never silently dropped.
- The file is merged into a fresh profile on load, so new fields get defaults and old ones survive.
- Old sessions are trimmed (`maxSessions`, default 2000).

---

## 7. Dashboard

`npm run trainer` serves a single-page dashboard (no framework, no CDN) with **19 pages**: Overview
(headline + live panel), Aim, Shield, Shield break, Combo, Spacing, Movement, Critical hits,
Projectiles, Minecart, Reaction, Clutching, Hotbar, Decisions, **Bot arena**, Custom drills,
Statistics, Progression, **World controls** and **Configuration**. Each drill card has mode,
difficulty, length and a Start button; the live panel shows the current score, attempts, hits,
accuracy, damage and drill extras; the statistics section shows score history and personal bests; the
progression section shows level, XP bar, streak, skills, challenges, achievements and recommendations.

**Arena staging.** With a live map server, pass `--stage` (or send `stage: true` to `/api/start`, or
tick the per-arena **Stage** button on the world page) and the trainer runs three commands before the
session starts: teleport the student into the arena that matches the drill, reset that arena, hand out
its kit. The drill → arena map lives in `src/world/academy.ts` (`DRILL_ARENAS`) and is printed as a
table in `docs/WORLD.md`, so the map, the docs and the trainer cannot drift apart. `--no-world`
detaches the bridge completely; nothing is ever sent silently.

**Bot arena** lists every opponent archetype with its aggression and lets you select one or start a
warm-up against it. **Configuration** edits the default difficulty and offers the guarded progress
wipe. **World controls** is the bridge to the generated Minecraft map: teleport into an arena, reset
one arena or all of them, hand out each kit, start the reaction drill or the exam, verify or rebuild the
build. It sends the same data pack functions the map ships with and it is honest about failure — with
no live server connection every action returns `ok: false` with `no live server connection`, and the
HTTP API answers `409`. The connection status, the arena catalogue (built from `src/world`, so it can
never drift from the map) and the last ten commands are shown on the page.

API (all JSON, local only):

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/state` | everything the UI needs |
| GET | `/api/drills` | drill catalogue |
| GET | `/api/history?drill=` | score history |
| GET | `/api/health` | liveness |
| POST | `/api/start` | `{ drillId, mode, difficulty, durationTicks, ... }` |
| POST | `/api/stop` | stop the running session |
| POST | `/api/tick` | `{ ticks }` — advance the sandbox manually |
| POST | `/api/settings` | default difficulty / opponent profile |
| POST | `/api/routines` | create a routine |
| POST | `/api/routines/:id/start` | run a routine |
| DELETE | `/api/routines/:id` | delete a routine |
| POST | `/api/reset` | wipe progress (`{ "confirm": true }`) |
| POST | `/api/world` | `{ action, arenaId?, kitId? }` — `teleport`, `hub`, `reset`, `stage`, `resetAll`, `kit`, `reaction`, `exam`, `verify`, `rebuild`; `409` when no world connection is attached |

Requests with a foreign `Host` header are rejected (403) so a random web page cannot drive your
trainer through DNS rebinding. Drills whose required capabilities are missing in the current
environment (minecart without rails, clutch without terrain) are flagged `available: false`, shown
with a "needs a server with terrain/rails" badge and left out of the recommendations.

---

## 8. Custom drills and routines

```ts
import { validateCustomDrill, buildDrillConfig, routineDurationTicks } from '@nxg-org/mineflayer-custom-pvp';

const { ok, errors, spec } = validateCustomDrill({
  name: 'Flick practice',
  drillId: 'aim',
  mode: 'flick',
  difficulty: 4,
  durationTicks: 600,
  opponentProfile: 'insane',
});
if (ok) trainer.start({ drillId: spec!.drillId, mode: spec!.mode, difficulty: spec!.difficulty, ...buildDrillConfig(spec!) });
```

Routines chain drills and run each step after the previous one finishes:

```ts
const warmUp = trainer.addRoutine({
  name: 'Warm-up',
  steps: [{ drillId: 'aim', durationTicks: 600 }, { drillId: 'spacing' }, { drillId: 'combo', difficulty: 3 }],
});
trainer.startRoutine(warmUp.id);
```

Success conditions are the real session limits: `durationTicks`, `maxAttempts`, `targetScore`.

---

## 9. Limitations that cannot be tested live here

This repository has no Minecraft server in its CI, so the following are documented instead of
pretended:

1. **Live-bot sessions were not executed against a server** during development. The adapter is
   typechecked and unit-tested through interface fakes only.
2. **Another player's shield state** is read from entity metadata index 8 (living-entity flags) — the
   field the vanilla client uses. If a server does not send it, drills fall back to damage-based
   inference and label it (`inferredBlocks`, session note).
3. **Critical hits of another player are not transmitted.** The crit drill scores conditions only.
4. **Projectile ownership is not transmitted.** The projectile drill measures your landing hits and
   never attributes a specific arrow.
5. **Minecart and clutch drills need terrain and a real server.** They skip with an explanation
   rather than inventing numbers.
6. **W/S-tap key presses are invisible.** Movement drills measure the resulting distance behaviour.
7. **Fixture drift.** The trainer bot's behaviour depends on the version's real mechanics; if a future
   Minecraft version changes reach or shield disabling, the constants in `src/training/geometry.ts`
   and the shared combat tables must be updated with it.

Everything else — aim, spacing, combo, shield, shield-break, movement, reaction, hotbar, decisions and
the whole progression pipeline — runs and is covered by tests in the sandbox.

# EMPIRE PvP Academy — Minecraft Java 26.1

A complete PvP training world for **Minecraft Java 26.1** (protocol 775, data version 4786).
Everything in it is generated from source in `src/world` (`npm run world:build`) and validated against the
26.1 block/item/entity registries before it is written.

* **17 arenas + hub**, built automatically on first load by the bundled data pack.
* **92 command blocks**, every one single-shot, pressure-plate or button triggered, none
  running every tick.
* **Scoreboards that only track what vanilla can observe**: dummy hits (via a `player_hurt_entity` advancement),
  deaths, kills, damage dealt/taken, jumps, sprint distance, arena id and the reaction/exam timers.
* **19 kits** handed out by `/function empire:kit/<id>` (plus 7 legacy aliases), each with
  armour, offhand, hotbar and inventory placed by slot, using 26.1 item ids only.
* **19 kit stations** on an inner hub ring (radius 20), plus `REFILL KIT` and
  `RETURN TO HUB` pads: a station resets its arena, teleports the player in and applies the kit.

## Arenas

| # | Arena | Id | Centre (x, y, z) | Floor | Kit | Dummies | Teleport |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | **Beginner Training** | `beginner` | 0, 64, -232 | 41×41 | starter | 3 | `empire:tp/beginner` |
| 2 | **Aim & Tracking** | `aim` | 84, 64, -216 | 45×45 | sword | 4 | `empire:tp/aim` |
| 3 | **Shielding** | `shield` | 156, 64, -171 | 41×41 | shield | 3 | `empire:tp/shield` |
| 4 | **Shield Breaking** | `shieldbreak` | 208, 64, -103 | 41×41 | axe | 3 | `empire:tp/shieldbreak` |
| 5 | **Chambering & Combos** | `combo` | 231, 64, -21 | 49×49 | sword | 4 | `empire:tp/combo` |
| 6 | **Spacing & Reach** | `spacing` | 223, 64, 63 | 41×41 | sword | 2 | `empire:tp/spacing` |
| 7 | **W-Tap & S-Tap** | `wtap` | 185, 64, 140 | 41×41 | sword | 3 | `empire:tp/wtap` |
| 8 | **Strafing & Movement** | `strafe` | 122, 64, 197 | 49×49 | starter | 2 | `empire:tp/strafe` |
| 9 | **Critical Hits** | `crits` | 43, 64, 228 | 37×37 | sword | 3 | `empire:tp/crits` |
| 10 | **Projectile PvP** | `projectile` | -43, 64, 228 | 53×53 | bow | 3 | `empire:tp/projectile` |
| 11 | **Minecart Speed** | `cart` | -122, 64, 197 | 53×53 | cart | 1 | `empire:tp/cart` |
| 12 | **Clutch Training** | `clutch` | -185, 64, 140 | 49×49 | clutch | 1 | `empire:tp/clutch` |
| 13 | **Bot Combat Arena** | `bot` | -223, 64, 63 | 61×61 | sword | 2 | `empire:tp/bot` |
| 14 | **Reaction Training** | `reaction` | -231, 64, -21 | 37×37 | sword | 1 | `empire:tp/reaction` |
| 15 | **Hotbar Management** | `hotbar` | -208, 64, -103 | 37×37 | full | 2 | `empire:tp/hotbar` |
| 16 | **Advanced PvP** | `advanced` | -156, 64, -171 | 53×53 | sword | 4 | `empire:tp/advanced` |
| 17 | **Final Examination** | `final` | -84, 64, -216 | 57×57 | exam | 5 | `empire:tp/final` |

The hub is a 89×89 plaza at y=63, spawn point 0 64 4:
one coloured pressure-plate pad per arena on an outer ring of radius 34, and one kit station per kit on
an inner ring of radius 20. Step on an arena pad to enter it, step on a kit station to reset that
kit's arena, teleport there and receive the loadout, or use the refill/return pads beside the monument.

## Arena ↔ drill map

The trainer stages the matching arena automatically when a live session starts with staging enabled
(teleport → reset → kit). This table is generated from the same constant the trainer uses.

| Drill | Arena | Stage with |
| --- | --- | --- |
| `aim` | Aim & Tracking | `/function empire:tp/aim` + `empire:reset/aim` + `empire:kit/sword` |
| `shield` | Shielding | `/function empire:tp/shield` + `empire:reset/shield` + `empire:kit/shield` |
| `shieldBreak` | Shield Breaking | `/function empire:tp/shieldbreak` + `empire:reset/shieldbreak` + `empire:kit/axe` |
| `combo` | Chambering & Combos | `/function empire:tp/combo` + `empire:reset/combo` + `empire:kit/sword` |
| `spacing` | Spacing & Reach | `/function empire:tp/spacing` + `empire:reset/spacing` + `empire:kit/sword` |
| `movement` | Strafing & Movement | `/function empire:tp/strafe` + `empire:reset/strafe` + `empire:kit/starter` |
| `crits` | Critical Hits | `/function empire:tp/crits` + `empire:reset/crits` + `empire:kit/sword` |
| `projectile` | Projectile PvP | `/function empire:tp/projectile` + `empire:reset/projectile` + `empire:kit/bow` |
| `cart` | Minecart Speed | `/function empire:tp/cart` + `empire:reset/cart` + `empire:kit/cart` |
| `clutch` | Clutch Training | `/function empire:tp/clutch` + `empire:reset/clutch` + `empire:kit/clutch` |
| `reaction` | Reaction Training | `/function empire:tp/reaction` + `empire:reset/reaction` + `empire:kit/sword` |
| `hotbar` | Hotbar Management | `/function empire:tp/hotbar` + `empire:reset/hotbar` + `empire:kit/full` |
| `decision` | Advanced PvP | `/function empire:tp/advanced` + `empire:reset/advanced` + `empire:kit/sword` |
| `exam` | Final Examination | `/function empire:tp/final` + `empire:reset/final` + `empire:kit/exam` |
| `bot` | Bot Combat Arena | `/function empire:tp/bot` + `empire:reset/bot` + `empire:kit/sword` |

## Kits

| Kit | Contents | Command |
| --- | --- | --- |
| `netheriteMace` | Netherite Mace — The reference totem kit: the mace is for fall attacks, the crossbow for firework pressure. | `/function empire:kit/netheriteMace` |
| `mace` | Mace — Wind burst for re-engaging after a smash; no shield so every trade is a commitment. | `/function empire:kit/mace` |
| `diamondSword` | Diamond Sword — The pot PvP staple: splash strength/swiftness, fire resistance against crystal pressure. | `/function empire:kit/diamondSword` |
| `netheriteSword` | Netherite Sword — Balanced kit used by the advanced and exam arenas. | `/function empire:kit/netheriteSword` |
| `netheriteAxe` | Netherite Axe — The axe disables a shield for 100 ticks in 26.1; the sword follow-up is what the drill scores. | `/function empire:kit/netheriteAxe` |
| `crystal` | Crystal PvP — Blast protection everywhere; obsidian is the placement anchor for every crystal. | `/function empire:kit/crystal` |
| `anchor` | Anchor PvP — Anchor damage is charged by glowstone; over-charging (4 charges) kills the placer too. | `/function empire:kit/anchor` |
| `uhc` | UHC PvP — Health does not regenerate on its own, so the apples are the resource the drill measures. | `/function empire:kit/uhc` |
| `pot` | Pot PvP — Splash healing also heals an opponent standing in it — the potion drill penalises that. | `/function empire:kit/pot` |
| `smp` | SMP PvP — The "normal server fight" kit: blocks, buckets and a shield matter more than raw damage. | `/function empire:kit/smp` |
| `shield` | Shield PvP — Low damage on purpose: the drill is about blocking, not trading. | `/function empire:kit/shield` |
| `bow` | Bow PvP — Infinity means one arrow is enough; the stacks are for drills that disable infinity. | `/function empire:kit/bow` |
| `crossbow` | Crossbow PvP — Crossbows need reloading — hotbar swaps between shots are part of the practice. | `/function empire:kit/crossbow` |
| `trident` | Trident PvP — Thrown tridents are slow — the drill measures the wind-up and the return. | `/function empire:kit/trident` |
| `elytra` | Elytra PvP — No chestplate: the elytra replaces it, so blast and arrow damage hurt much more. | `/function empire:kit/elytra` |
| `noArmour` | No Armour PvP — Glass-cannon kit: nothing absorbs a mistake, which makes spacing errors obvious. | `/function empire:kit/noArmour` |
| `beginner` | Beginner — Iron-tier on purpose: fights last long enough to practise the basics. | `/function empire:kit/beginner` |
| `advanced` | Advanced — Everything a real duel needs, no gimmick — used for the final exam. | `/function empire:kit/advanced` |
| `custom` | Custom — Edit `kits.custom` in your config to build your own tournament kit; nothing is applied until it validates. | `/function empire:kit/custom` |
| `starter` | alias for beginner | `/function empire:kit/starter` |
| `sword` | alias for diamondSword | `/function empire:kit/sword` |
| `axe` | alias for netheriteAxe | `/function empire:kit/axe` |
| `full` | alias for advanced | `/function empire:kit/full` |
| `exam` | alias for advanced | `/function empire:kit/exam` |
| `cart` | alias for smp | `/function empire:kit/cart` |
| `clutch` | alias for beginner | `/function empire:kit/clutch` |

Kits `clear` the player's inventory first. Enchantments are applied to the item that `/give` leaves in the
player's hand, which is the first item in each kit list.

## Commands

| Command | Effect |
| --- | --- |
| `/function empire:build/site` | Build (or rebuild) the whole academy. Runs automatically on first load. |
| `/function empire:build/verify` | Spot-check the build and report in chat. |
| `/function empire:tp/hub` | Return to the hub. |
| `/function empire:tp/<arena>` | Teleport into an arena. |
| `/function empire:kit/<kit>` | Give a kit. |
| `/function empire:reset/<arena>` | Reset one arena (dummies, arrows, drops). |
| `/function empire:reset/all` | Reset every arena. |
| `/function empire:reaction/start` | Start the reaction drill (60 ticks). |
| `/function empire:exam/start` | Start the final examination (900 ticks). |

## Scoreboards

`empire_hits`, `empire_site_hits` (sidebar), `empire_deaths`, `empire_kills`, `empire_damage_dealt`,
`empire_damage_taken`, `empire_jumps`, `empire_sprint`, `empire_site`, `empire_timer`, `empire_reaction`,
`empire_state`. Show any of them with `/scoreboard objectives setdisplay sidebar <objective>`.

## What vanilla commands cannot measure

The map does **not** pretend to count things a command cannot see: swings in the air, combo chains as a
single number, shield-disable events, or whether a hit was a critical hit. Those skills are scored by the
Mineflayer trainer in `src/training` from real client-side events. The in-world scoreboards count only
dummy hits, kills, deaths, jumps, sprint distance, damage and the two timers, and the reaction drill is
measured in ticks through a scheduled function.

## Safety

* Resets only remove entities tagged `empire_dummy`/`empire_*`, plus arrows, items and snowballs inside the
  arena's own radius. No global `/kill`, no player targeting.
* No always-active command blocks, no self-rescheduling loops except the reaction and exam countdowns, which
  stop themselves when the timer reaches zero.
* The world is generated as void superflat; the academy is built at y=63 with 232 blocks between the hub
  and the arena ring, so nothing can collide with an existing build in another world.

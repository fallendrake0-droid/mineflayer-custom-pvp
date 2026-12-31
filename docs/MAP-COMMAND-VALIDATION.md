# Map & command validation — EMPIRE PvP Academy (26.1)

Generated from the build data at package time. Every row below exists in the world that ships in
`EMPIRE-PvP-Academy.zip`; the table is not maintained by hand.

**Target:** Minecraft Java 26.1 · protocol 775 · data version 4786 ·
data pack format 101.1 (`min_format`/`max_format`).

**Static validation result:** 14 checks passed, 0 failed, 0 warnings,
92 command blocks checked, 150,232 voxels modelled
from the same layout code that writes the world.

## Registries used

| Registry | Entries verified in minecraft-data 26.1 |
| --- | --- |
| blocks | 1168 |
| items | 1506 |
| entities | 157 |
| effects | 40 |
| enchantments | 43 |

Every block, item, entity, effect, enchantment, gamerule and scoreboard criterion written by the generator was
looked up in these registries; an unknown id aborts the build instead of shipping.

## Checks

| Check | Status | Detail |
| --- | --- | --- |
| command syntax + registry ids | ✅ pass | 2018 commands validated against Minecraft 26.1 registries |
| function references | ✅ pass | all 114 functions resolve |
| pack.mcmeta | ✅ pass | min_format [101,1], max_format 101 (data pack format 101.1) |
| load tag | ✅ pass | values: empire:load (plural "functions" directories are ignored by 1.21+ loaders) |
| advancement rewards | ✅ pass | 2 advancements, all reward functions exist |
| scoreboard objectives | ✅ pass | 13 objectives declared before use |
| teleport destinations | ✅ pass | every absolute tp target has a floor and two free blocks above |
| reset safety | ✅ pass | every /kill targets empire tags or non-living projectiles inside a positioned arena |
| arena separation | ✅ pass | 17 arenas + hub, no overlap (minimum gap 16 blocks) |
| command block triggers | ✅ pass | 92 command blocks each have a pressure plate or button |
| command block activation | ✅ pass | no always-active command blocks: nothing runs every tick |
| level.dat | ✅ pass | parses as gzipped NBT with DataVersion 4786 |
| arena spawns | ✅ pass | all 17 arena entrances stand on the floor at y=64 |
| datapack layout | ✅ pass | 118 files under data/ plus pack.mcmeta |

## Command blocks

Each entry lists the block type, activation mode, exact command, expected result, the player-facing trigger,
and the static validation status.

| Arena | Position (x y z) | Block | Activation | Conditional | Command | Expected result | Trigger | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| hub | 0 63 -34 | `impulse_command_block` | needs redstone | no | `execute as @a[x=0,y=64,z=-34,distance=..1.2] at @s run tp @s 0 64 -217 0 0` | Teleports the triggering player to the arena entrance | pressure plate on the hub pad | static ✅ |
| hub | 12 63 -32 | `impulse_command_block` | needs redstone | no | `execute as @a[x=12,y=64,z=-32,distance=..1.2] at @s run tp @s 84 64 -199 339 0` | Teleports the triggering player to the arena entrance | pressure plate on the hub pad | static ✅ |
| hub | 23 63 -25 | `impulse_command_block` | needs redstone | no | `execute as @a[x=23,y=64,z=-25,distance=..1.2] at @s run tp @s 156 64 -156 318 0` | Teleports the triggering player to the arena entrance | pressure plate on the hub pad | static ✅ |
| hub | 30 63 -15 | `impulse_command_block` | needs redstone | no | `execute as @a[x=30,y=64,z=-15,distance=..1.2] at @s run tp @s 193 64 -103 296 0` | Teleports the triggering player to the arena entrance | pressure plate on the hub pad | static ✅ |
| hub | 34 63 -3 | `impulse_command_block` | needs redstone | no | `execute as @a[x=34,y=64,z=-3,distance=..1.2] at @s run tp @s 212 64 -21 275 0` | Teleports the triggering player to the arena entrance | pressure plate on the hub pad | static ✅ |
| hub | 33 63 9 | `impulse_command_block` | needs redstone | no | `execute as @a[x=33,y=64,z=9,distance=..1.2] at @s run tp @s 208 64 63 254 0` | Teleports the triggering player to the arena entrance | pressure plate on the hub pad | static ✅ |
| hub | 27 63 20 | `impulse_command_block` | needs redstone | no | `execute as @a[x=27,y=64,z=20,distance=..1.2] at @s run tp @s 170 64 140 233 0` | Teleports the triggering player to the arena entrance | pressure plate on the hub pad | static ✅ |
| hub | 18 63 29 | `impulse_command_block` | needs redstone | no | `execute as @a[x=18,y=64,z=29,distance=..1.2] at @s run tp @s 122 64 178 212 0` | Teleports the triggering player to the arena entrance | pressure plate on the hub pad | static ✅ |
| hub | 6 63 33 | `impulse_command_block` | needs redstone | no | `execute as @a[x=6,y=64,z=33,distance=..1.2] at @s run tp @s 43 64 215 191 0` | Teleports the triggering player to the arena entrance | pressure plate on the hub pad | static ✅ |
| hub | -6 63 33 | `impulse_command_block` | needs redstone | no | `execute as @a[x=-6,y=64,z=33,distance=..1.2] at @s run tp @s -43 64 207 169 0` | Teleports the triggering player to the arena entrance | pressure plate on the hub pad | static ✅ |
| hub | -18 63 29 | `impulse_command_block` | needs redstone | no | `execute as @a[x=-18,y=64,z=29,distance=..1.2] at @s run tp @s -122 64 176 148 0` | Teleports the triggering player to the arena entrance | pressure plate on the hub pad | static ✅ |
| hub | -27 63 20 | `impulse_command_block` | needs redstone | no | `execute as @a[x=-27,y=64,z=20,distance=..1.2] at @s run tp @s -166 64 140 127 0` | Teleports the triggering player to the arena entrance | pressure plate on the hub pad | static ✅ |
| hub | -33 63 9 | `impulse_command_block` | needs redstone | no | `execute as @a[x=-33,y=64,z=9,distance=..1.2] at @s run tp @s -198 64 63 106 0` | Teleports the triggering player to the arena entrance | pressure plate on the hub pad | static ✅ |
| hub | -34 63 -3 | `impulse_command_block` | needs redstone | no | `execute as @a[x=-34,y=64,z=-3,distance=..1.2] at @s run tp @s -218 64 -21 85 0` | Teleports the triggering player to the arena entrance | pressure plate on the hub pad | static ✅ |
| hub | -30 63 -15 | `impulse_command_block` | needs redstone | no | `execute as @a[x=-30,y=64,z=-15,distance=..1.2] at @s run tp @s -195 64 -103 64 0` | Teleports the triggering player to the arena entrance | pressure plate on the hub pad | static ✅ |
| hub | -23 63 -25 | `impulse_command_block` | needs redstone | no | `execute as @a[x=-23,y=64,z=-25,distance=..1.2] at @s run tp @s -156 64 -150 42 0` | Teleports the triggering player to the arena entrance | pressure plate on the hub pad | static ✅ |
| hub | -12 63 -32 | `impulse_command_block` | needs redstone | no | `execute as @a[x=-12,y=64,z=-32,distance=..1.2] at @s run tp @s -84 64 -193 21 0` | Teleports the triggering player to the arena entrance | pressure plate on the hub pad | static ✅ |
| hub | 0 63 -20 | `impulse_command_block` | needs redstone | no | `execute as @a[x=0,y=64,z=-20,distance=..1.2] run function empire:station/netheriteMace` | Runs its function; verified statically only | pressure plate on the kit station | static ✅ |
| hub | 6 63 -19 | `impulse_command_block` | needs redstone | no | `execute as @a[x=6,y=64,z=-19,distance=..1.2] run function empire:station/mace` | Runs its function; verified statically only | pressure plate on the kit station | static ✅ |
| hub | 12 63 -16 | `impulse_command_block` | needs redstone | no | `execute as @a[x=12,y=64,z=-16,distance=..1.2] run function empire:station/diamondSword` | Runs its function; verified statically only | pressure plate on the kit station | static ✅ |
| hub | 17 63 -11 | `impulse_command_block` | needs redstone | no | `execute as @a[x=17,y=64,z=-11,distance=..1.2] run function empire:station/netheriteSword` | Runs its function; verified statically only | pressure plate on the kit station | static ✅ |
| hub | 19 63 -5 | `impulse_command_block` | needs redstone | no | `execute as @a[x=19,y=64,z=-5,distance=..1.2] run function empire:station/netheriteAxe` | Runs its function; verified statically only | pressure plate on the kit station | static ✅ |
| hub | 20 63 2 | `impulse_command_block` | needs redstone | no | `execute as @a[x=20,y=64,z=2,distance=..1.2] run function empire:station/crystal` | Runs its function; verified statically only | pressure plate on the kit station | static ✅ |
| hub | 18 63 8 | `impulse_command_block` | needs redstone | no | `execute as @a[x=18,y=64,z=8,distance=..1.2] run function empire:station/anchor` | Runs its function; verified statically only | pressure plate on the kit station | static ✅ |
| hub | 15 63 14 | `impulse_command_block` | needs redstone | no | `execute as @a[x=15,y=64,z=14,distance=..1.2] run function empire:station/uhc` | Runs its function; verified statically only | pressure plate on the kit station | static ✅ |
| hub | 10 63 18 | `impulse_command_block` | needs redstone | no | `execute as @a[x=10,y=64,z=18,distance=..1.2] run function empire:station/pot` | Runs its function; verified statically only | pressure plate on the kit station | static ✅ |
| hub | 3 63 20 | `impulse_command_block` | needs redstone | no | `execute as @a[x=3,y=64,z=20,distance=..1.2] run function empire:station/smp` | Runs its function; verified statically only | pressure plate on the kit station | static ✅ |
| hub | -3 63 20 | `impulse_command_block` | needs redstone | no | `execute as @a[x=-3,y=64,z=20,distance=..1.2] run function empire:station/shield` | Runs its function; verified statically only | pressure plate on the kit station | static ✅ |
| hub | -10 63 18 | `impulse_command_block` | needs redstone | no | `execute as @a[x=-10,y=64,z=18,distance=..1.2] run function empire:station/bow` | Runs its function; verified statically only | pressure plate on the kit station | static ✅ |
| hub | -15 63 14 | `impulse_command_block` | needs redstone | no | `execute as @a[x=-15,y=64,z=14,distance=..1.2] run function empire:station/crossbow` | Runs its function; verified statically only | pressure plate on the kit station | static ✅ |
| hub | -18 63 8 | `impulse_command_block` | needs redstone | no | `execute as @a[x=-18,y=64,z=8,distance=..1.2] run function empire:station/trident` | Runs its function; verified statically only | pressure plate on the kit station | static ✅ |
| hub | -20 63 2 | `impulse_command_block` | needs redstone | no | `execute as @a[x=-20,y=64,z=2,distance=..1.2] run function empire:station/elytra` | Runs its function; verified statically only | pressure plate on the kit station | static ✅ |
| hub | -19 63 -5 | `impulse_command_block` | needs redstone | no | `execute as @a[x=-19,y=64,z=-5,distance=..1.2] run function empire:station/noArmour` | Runs its function; verified statically only | pressure plate on the kit station | static ✅ |
| hub | -17 63 -11 | `impulse_command_block` | needs redstone | no | `execute as @a[x=-17,y=64,z=-11,distance=..1.2] run function empire:station/beginner` | Runs its function; verified statically only | pressure plate on the kit station | static ✅ |
| hub | -12 63 -16 | `impulse_command_block` | needs redstone | no | `execute as @a[x=-12,y=64,z=-16,distance=..1.2] run function empire:station/advanced` | Runs its function; verified statically only | pressure plate on the kit station | static ✅ |
| hub | -6 63 -19 | `impulse_command_block` | needs redstone | no | `execute as @a[x=-6,y=64,z=-19,distance=..1.2] run function empire:station/custom` | Runs its function; verified statically only | pressure plate on the kit station | static ✅ |
| hub | 8 63 0 | `impulse_command_block` | needs redstone | no | `execute as @a[x=8,y=64,z=0,distance=..1.2] run function empire:station/refill` | Runs its function; verified statically only | pressure plate at 8 63 0 | static ✅ |
| hub | -8 63 0 | `impulse_command_block` | needs redstone | no | `execute as @a[x=-8,y=64,z=0,distance=..1.2] run function empire:station/return` | Runs its function; verified statically only | pressure plate at -8 63 0 | static ✅ |
| hub | 6 63 6 | `impulse_command_block` | needs redstone | no | `execute as @a[x=6,y=64,z=6,distance=..1.2] run function empire:build/verify` | Prints the build verification result in chat | pressure plate at 6 63 6 | static ✅ |
| beginner | 0 63 -215 | `impulse_command_block` | needs redstone | no | `execute as @a[x=0,y=64,z=-215,distance=..1.2] at @s run function empire:tp/hub` | Teleports the triggering player to the academy hub (0 64 4) | pressure plate on the pad | static ✅ |
| beginner | 5 64 -213 | `impulse_command_block` | needs redstone | no | `execute as @a[x=5,y=64,z=-213,distance=..4] run function empire:kit/starter` | Clears the inventory and hands out the starter kit | stone button attached to the kit block at 5 64 -213 | static ✅ |
| beginner | 7 64 -213 | `impulse_command_block` | needs redstone | no | `function empire:reset/beginner` | Removes that arena's tagged dummies, arrows and drops and respawns the dummies | stone button attached to the reset block at 7 64 -213 | static ✅ |
| aim | 84 63 -197 | `impulse_command_block` | needs redstone | no | `execute as @a[x=84,y=64,z=-197,distance=..1.2] at @s run function empire:tp/hub` | Teleports the triggering player to the academy hub (0 64 4) | pressure plate on the pad | static ✅ |
| aim | 89 64 -195 | `impulse_command_block` | needs redstone | no | `execute as @a[x=89,y=64,z=-195,distance=..4] run function empire:kit/sword` | Clears the inventory and hands out the sword kit | stone button attached to the kit block at 89 64 -195 | static ✅ |
| aim | 91 64 -195 | `impulse_command_block` | needs redstone | no | `function empire:reset/aim` | Removes that arena's tagged dummies, arrows and drops and respawns the dummies | stone button attached to the reset block at 91 64 -195 | static ✅ |
| shield | 156 63 -154 | `impulse_command_block` | needs redstone | no | `execute as @a[x=156,y=64,z=-154,distance=..1.2] at @s run function empire:tp/hub` | Teleports the triggering player to the academy hub (0 64 4) | pressure plate on the pad | static ✅ |
| shield | 161 64 -152 | `impulse_command_block` | needs redstone | no | `execute as @a[x=161,y=64,z=-152,distance=..4] run function empire:kit/shield` | Clears the inventory and hands out the shield kit | stone button attached to the kit block at 161 64 -152 | static ✅ |
| shield | 163 64 -152 | `impulse_command_block` | needs redstone | no | `function empire:reset/shield` | Removes that arena's tagged dummies, arrows and drops and respawns the dummies | stone button attached to the reset block at 163 64 -152 | static ✅ |
| shieldbreak | 191 63 -103 | `impulse_command_block` | needs redstone | no | `execute as @a[x=191,y=64,z=-103,distance=..1.2] at @s run function empire:tp/hub` | Teleports the triggering player to the academy hub (0 64 4) | pressure plate on the pad | static ✅ |
| shieldbreak | 189 64 -98 | `impulse_command_block` | needs redstone | no | `execute as @a[x=189,y=64,z=-98,distance=..4] run function empire:kit/axe` | Clears the inventory and hands out the axe kit | stone button attached to the kit block at 189 64 -98 | static ✅ |
| shieldbreak | 189 64 -96 | `impulse_command_block` | needs redstone | no | `function empire:reset/shieldbreak` | Removes that arena's tagged dummies, arrows and drops and respawns the dummies | stone button attached to the reset block at 189 64 -96 | static ✅ |
| combo | 210 63 -21 | `impulse_command_block` | needs redstone | no | `execute as @a[x=210,y=64,z=-21,distance=..1.2] at @s run function empire:tp/hub` | Teleports the triggering player to the academy hub (0 64 4) | pressure plate on the pad | static ✅ |
| combo | 208 64 -16 | `impulse_command_block` | needs redstone | no | `execute as @a[x=208,y=64,z=-16,distance=..4] run function empire:kit/sword` | Clears the inventory and hands out the sword kit | stone button attached to the kit block at 208 64 -16 | static ✅ |
| combo | 208 64 -14 | `impulse_command_block` | needs redstone | no | `function empire:reset/combo` | Removes that arena's tagged dummies, arrows and drops and respawns the dummies | stone button attached to the reset block at 208 64 -14 | static ✅ |
| spacing | 206 63 63 | `impulse_command_block` | needs redstone | no | `execute as @a[x=206,y=64,z=63,distance=..1.2] at @s run function empire:tp/hub` | Teleports the triggering player to the academy hub (0 64 4) | pressure plate on the pad | static ✅ |
| spacing | 204 64 68 | `impulse_command_block` | needs redstone | no | `execute as @a[x=204,y=64,z=68,distance=..4] run function empire:kit/sword` | Clears the inventory and hands out the sword kit | stone button attached to the kit block at 204 64 68 | static ✅ |
| spacing | 204 64 70 | `impulse_command_block` | needs redstone | no | `function empire:reset/spacing` | Removes that arena's tagged dummies, arrows and drops and respawns the dummies | stone button attached to the reset block at 204 64 70 | static ✅ |
| wtap | 168 63 140 | `impulse_command_block` | needs redstone | no | `execute as @a[x=168,y=64,z=140,distance=..1.2] at @s run function empire:tp/hub` | Teleports the triggering player to the academy hub (0 64 4) | pressure plate on the pad | static ✅ |
| wtap | 166 64 145 | `impulse_command_block` | needs redstone | no | `execute as @a[x=166,y=64,z=145,distance=..4] run function empire:kit/sword` | Clears the inventory and hands out the sword kit | stone button attached to the kit block at 166 64 145 | static ✅ |
| wtap | 166 64 147 | `impulse_command_block` | needs redstone | no | `function empire:reset/wtap` | Removes that arena's tagged dummies, arrows and drops and respawns the dummies | stone button attached to the reset block at 166 64 147 | static ✅ |
| strafe | 122 63 176 | `impulse_command_block` | needs redstone | no | `execute as @a[x=122,y=64,z=176,distance=..1.2] at @s run function empire:tp/hub` | Teleports the triggering player to the academy hub (0 64 4) | pressure plate on the pad | static ✅ |
| strafe | 127 64 174 | `impulse_command_block` | needs redstone | no | `execute as @a[x=127,y=64,z=174,distance=..4] run function empire:kit/starter` | Clears the inventory and hands out the starter kit | stone button attached to the kit block at 127 64 174 | static ✅ |
| strafe | 129 64 174 | `impulse_command_block` | needs redstone | no | `function empire:reset/strafe` | Removes that arena's tagged dummies, arrows and drops and respawns the dummies | stone button attached to the reset block at 129 64 174 | static ✅ |
| crits | 43 63 213 | `impulse_command_block` | needs redstone | no | `execute as @a[x=43,y=64,z=213,distance=..1.2] at @s run function empire:tp/hub` | Teleports the triggering player to the academy hub (0 64 4) | pressure plate on the pad | static ✅ |
| crits | 48 64 211 | `impulse_command_block` | needs redstone | no | `execute as @a[x=48,y=64,z=211,distance=..4] run function empire:kit/sword` | Clears the inventory and hands out the sword kit | stone button attached to the kit block at 48 64 211 | static ✅ |
| crits | 50 64 211 | `impulse_command_block` | needs redstone | no | `function empire:reset/crits` | Removes that arena's tagged dummies, arrows and drops and respawns the dummies | stone button attached to the reset block at 50 64 211 | static ✅ |
| projectile | -43 63 205 | `impulse_command_block` | needs redstone | no | `execute as @a[x=-43,y=64,z=205,distance=..1.2] at @s run function empire:tp/hub` | Teleports the triggering player to the academy hub (0 64 4) | pressure plate on the pad | static ✅ |
| projectile | -38 64 203 | `impulse_command_block` | needs redstone | no | `execute as @a[x=-38,y=64,z=203,distance=..4] run function empire:kit/bow` | Clears the inventory and hands out the bow kit | stone button attached to the kit block at -38 64 203 | static ✅ |
| projectile | -36 64 203 | `impulse_command_block` | needs redstone | no | `function empire:reset/projectile` | Removes that arena's tagged dummies, arrows and drops and respawns the dummies | stone button attached to the reset block at -36 64 203 | static ✅ |
| cart | -122 63 174 | `impulse_command_block` | needs redstone | no | `execute as @a[x=-122,y=64,z=174,distance=..1.2] at @s run function empire:tp/hub` | Teleports the triggering player to the academy hub (0 64 4) | pressure plate on the pad | static ✅ |
| cart | -117 64 172 | `impulse_command_block` | needs redstone | no | `execute as @a[x=-117,y=64,z=172,distance=..4] run function empire:kit/cart` | Clears the inventory and hands out the cart kit | stone button attached to the kit block at -117 64 172 | static ✅ |
| cart | -115 64 172 | `impulse_command_block` | needs redstone | no | `function empire:reset/cart` | Removes that arena's tagged dummies, arrows and drops and respawns the dummies | stone button attached to the reset block at -115 64 172 | static ✅ |
| clutch | -164 63 140 | `impulse_command_block` | needs redstone | no | `execute as @a[x=-164,y=64,z=140,distance=..1.2] at @s run function empire:tp/hub` | Teleports the triggering player to the academy hub (0 64 4) | pressure plate on the pad | static ✅ |
| clutch | -162 64 145 | `impulse_command_block` | needs redstone | no | `execute as @a[x=-162,y=64,z=145,distance=..4] run function empire:kit/clutch` | Clears the inventory and hands out the clutch kit | stone button attached to the kit block at -162 64 145 | static ✅ |
| clutch | -162 64 147 | `impulse_command_block` | needs redstone | no | `function empire:reset/clutch` | Removes that arena's tagged dummies, arrows and drops and respawns the dummies | stone button attached to the reset block at -162 64 147 | static ✅ |
| bot | -196 63 63 | `impulse_command_block` | needs redstone | no | `execute as @a[x=-196,y=64,z=63,distance=..1.2] at @s run function empire:tp/hub` | Teleports the triggering player to the academy hub (0 64 4) | pressure plate on the pad | static ✅ |
| bot | -194 64 68 | `impulse_command_block` | needs redstone | no | `execute as @a[x=-194,y=64,z=68,distance=..4] run function empire:kit/sword` | Clears the inventory and hands out the sword kit | stone button attached to the kit block at -194 64 68 | static ✅ |
| bot | -194 64 70 | `impulse_command_block` | needs redstone | no | `function empire:reset/bot` | Removes that arena's tagged dummies, arrows and drops and respawns the dummies | stone button attached to the reset block at -194 64 70 | static ✅ |
| reaction | -216 63 -21 | `impulse_command_block` | needs redstone | no | `execute as @a[x=-216,y=64,z=-21,distance=..1.2] at @s run function empire:tp/hub` | Teleports the triggering player to the academy hub (0 64 4) | pressure plate on the pad | static ✅ |
| reaction | -214 64 -16 | `impulse_command_block` | needs redstone | no | `execute as @a[x=-214,y=64,z=-16,distance=..4] run function empire:kit/sword` | Clears the inventory and hands out the sword kit | stone button attached to the kit block at -214 64 -16 | static ✅ |
| reaction | -214 64 -14 | `impulse_command_block` | needs redstone | no | `function empire:reset/reaction` | Removes that arena's tagged dummies, arrows and drops and respawns the dummies | stone button attached to the reset block at -214 64 -14 | static ✅ |
| reaction | -231 64 -9 | `impulse_command_block` | needs redstone | no | `execute as @a[x=-231,y=64,z=-9,distance=..4] run function empire:reaction/start` | Spawns a reaction target and starts the 60-tick timer | stone button on the START block | static ✅ |
| hotbar | -193 63 -103 | `impulse_command_block` | needs redstone | no | `execute as @a[x=-193,y=64,z=-103,distance=..1.2] at @s run function empire:tp/hub` | Teleports the triggering player to the academy hub (0 64 4) | pressure plate on the pad | static ✅ |
| hotbar | -191 64 -98 | `impulse_command_block` | needs redstone | no | `execute as @a[x=-191,y=64,z=-98,distance=..4] run function empire:kit/full` | Clears the inventory and hands out the full kit | stone button attached to the kit block at -191 64 -98 | static ✅ |
| hotbar | -191 64 -96 | `impulse_command_block` | needs redstone | no | `function empire:reset/hotbar` | Removes that arena's tagged dummies, arrows and drops and respawns the dummies | stone button attached to the reset block at -191 64 -96 | static ✅ |
| advanced | -156 63 -148 | `impulse_command_block` | needs redstone | no | `execute as @a[x=-156,y=64,z=-148,distance=..1.2] at @s run function empire:tp/hub` | Teleports the triggering player to the academy hub (0 64 4) | pressure plate on the pad | static ✅ |
| advanced | -151 64 -146 | `impulse_command_block` | needs redstone | no | `execute as @a[x=-151,y=64,z=-146,distance=..4] run function empire:kit/sword` | Clears the inventory and hands out the sword kit | stone button attached to the kit block at -151 64 -146 | static ✅ |
| advanced | -149 64 -146 | `impulse_command_block` | needs redstone | no | `function empire:reset/advanced` | Removes that arena's tagged dummies, arrows and drops and respawns the dummies | stone button attached to the reset block at -149 64 -146 | static ✅ |
| final | -84 63 -191 | `impulse_command_block` | needs redstone | no | `execute as @a[x=-84,y=64,z=-191,distance=..1.2] at @s run function empire:tp/hub` | Teleports the triggering player to the academy hub (0 64 4) | pressure plate on the pad | static ✅ |
| final | -79 64 -189 | `impulse_command_block` | needs redstone | no | `execute as @a[x=-79,y=64,z=-189,distance=..4] run function empire:kit/exam` | Clears the inventory and hands out the exam kit | stone button attached to the kit block at -79 64 -189 | static ✅ |
| final | -77 64 -189 | `impulse_command_block` | needs redstone | no | `function empire:reset/final` | Removes that arena's tagged dummies, arrows and drops and respawns the dummies | stone button attached to the reset block at -77 64 -189 | static ✅ |
| final | -84 64 -191 | `impulse_command_block` | needs redstone | no | `execute as @a[x=-84,y=64,z=-191,distance=..4] run function empire:exam/start` | Resets the exam scoreboard, rebuilds the dummies and starts the 900-tick clock | button on the gold START block | static ✅ |

## Functions (data pack)

```
empire:build/arena_advanced
empire:build/arena_aim
empire:build/arena_beginner
empire:build/arena_bot
empire:build/arena_cart
empire:build/arena_clutch
empire:build/arena_combo
empire:build/arena_crits
empire:build/arena_final
empire:build/arena_hotbar
empire:build/arena_projectile
empire:build/arena_reaction
empire:build/arena_shield
empire:build/arena_shieldbreak
empire:build/arena_spacing
empire:build/arena_strafe
empire:build/arena_wtap
empire:build/hub
empire:build/site
empire:build/verify
empire:exam/end
empire:exam/start
empire:exam/tick
empire:kit/advanced
empire:kit/anchor
empire:kit/axe
empire:kit/beginner
empire:kit/bow
empire:kit/cart
empire:kit/clutch
empire:kit/crossbow
empire:kit/crystal
empire:kit/custom
empire:kit/diamondSword
empire:kit/elytra
empire:kit/exam
empire:kit/full
empire:kit/mace
empire:kit/netheriteAxe
empire:kit/netheriteMace
empire:kit/netheriteSword
empire:kit/noArmour
empire:kit/pot
empire:kit/shield
empire:kit/smp
empire:kit/starter
empire:kit/sword
empire:kit/trident
empire:kit/uhc
empire:load
empire:reaction/hit
empire:reaction/miss
empire:reaction/start
empire:reaction/tick
empire:reset/advanced
empire:reset/aim
empire:reset/all
empire:reset/beginner
empire:reset/bot
empire:reset/cart
empire:reset/clutch
empire:reset/combo
empire:reset/crits
empire:reset/final
empire:reset/hotbar
empire:reset/projectile
empire:reset/reaction
empire:reset/shield
empire:reset/shieldbreak
empire:reset/spacing
empire:reset/strafe
empire:reset/wtap
empire:score/hit
empire:score/init
empire:score/kill
empire:station/advanced
empire:station/anchor
empire:station/beginner
empire:station/bow
empire:station/crossbow
empire:station/crystal
empire:station/custom
empire:station/diamondSword
empire:station/elytra
empire:station/mace
empire:station/netheriteAxe
empire:station/netheriteMace
empire:station/netheriteSword
empire:station/noArmour
empire:station/pot
empire:station/refill
empire:station/return
empire:station/shield
empire:station/smp
empire:station/trident
empire:station/uhc
empire:tp/advanced
empire:tp/aim
empire:tp/beginner
empire:tp/bot
empire:tp/cart
empire:tp/clutch
empire:tp/combo
empire:tp/crits
empire:tp/final
empire:tp/hotbar
empire:tp/hub
empire:tp/projectile
empire:tp/reaction
empire:tp/shield
empire:tp/shieldbreak
empire:tp/spacing
empire:tp/strafe
empire:tp/wtap
```

Functions are what measure and reset. Every `/function` reference above resolves to one of these ids, and the
test suite asserts that the load tag, advancement rewards and command blocks all point at existing functions.

## What is verified, and how

1. **Syntax and registries** — every command is tokenised and checked: command root exists, selectors parse,
   selector arguments are known, coordinates are numeric or relative, block/item/entity/effect/enchantment ids
   exist in minecraft-data 26.1, gamerules and scoreboard criteria exist, NBT braces/quotes balance,
   text components are valid JSON.
2. **Function graph** — load tag → `empire:load` → build/score/verify; advancement rewards → `empire:score/*`;
   command blocks → kits, resets, teleports, reaction and exam.
3. **Voxel model** — the arena layout is rebuilt in memory (150,232 blocks) and every absolute
   teleport is checked to have a solid floor, a free destination and head room.
4. **Trigger attachment** — every command block has a pressure plate directly above it or a button on one of its
   four sides, so it cannot be orphaned.
5. **Reset safety** — every `/kill` is inspected: no bare `@e`, no player type, and either an `empire_*` tag or a
   non-living entity type inside a positioned arena.
6. **Activation discipline** — zero always-active command blocks; the only self-rescheduling functions are the
   reaction (60 ticks) and exam (900 ticks) countdowns, which stop when the timer reaches zero.
7. **level.dat** — written through prismarine-nbt, re-parsed in the test suite, `DataVersion` checked against 4786.
8. **Zip integrity** — the archive is read back, every entry is CRCs-checked and decompressed.

## What is not verified here

These need a real Minecraft client/server, which this environment does not provide. They are **not** claimed as
tested:

* That the 26.1 client accepts the generated `level.dat` world generator block byte-for-byte (the schema is
  implemented from the documented format; the fallback path is "create a void superflat world and drop the data
  pack in", which is independent of `level.dat`).
* That `player_hurt_entity` advancement criteria fire on a zombie hit in a live session (standard vanilla
  mechanics: the advancement is revoked inside its own reward function so it can fire repeatedly).
* Real damage numbers, knockback, shield-disable timing and critical-hit detection — these are observations of a
  live server, and the in-world scoreboards deliberately do not claim them. The Mineflayer trainer scores those
  from client events.
* Chunk-boundary behaviour while `forceload` is active during a build on a live server.

## Balancing and tick load

* Command blocks are impulse and redstone-triggered: idle cost is zero.
* Resets kill at most the dummies of one arena plus projectiles inside that arena's radius.
* The hub build uses one `forceload` per arena for the duration of that arena's `fill`/`setblock` sequence and
  removes it immediately afterwards.
* Dummies are `NoAI`, silent, persistent and fire-immune (`Fire:-1s`), so they cost almost nothing per tick and
  cannot die to daylight, despawning or mob griefing.

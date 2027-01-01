# Kit library

19 selectable loadouts, one shared schema, validated against the Minecraft **Java 26.1** registries
(protocol 775, data version 4786, data pack format 101.1). The same definitions feed the bots, the
dashboard and the generated world, so a kit cannot drift between the trainer and the map.

```
src/kits/
  types.ts       schema (KitDefinition, ItemSpec, EnchantSpec, PotionSpec, EffectSpec, KitPlan, …)
  catalog.ts     the 19 built-in kits + the legacy id aliases
  validate.ts    registry validation, slot planning, 1.21+ item components, command generation
  registry.ts    the registry: config overrides, enable/disable, arena/drill lookups
  strategies.ts  kit-aware bot decision layers (mace, crystal, potion, bow, …)
  bots.ts        KitBot = brain + personality + difficulty + strategy; kit choice for a bot
  runtime.ts     applying a kit to a real player (clear → item replace → effects) and verifying it
```

## Why the shapes are what they are

* **It is data, not code.** A kit is plain JSON-able data: armour, weapons, inventory, potion
  variants, effects, offhand, capabilities, arenas and drills. Adding a kit never touches the combat
  engine.
* **Items are checked, not trusted.** Every item, enchantment and effect is looked up in the
  installed 26.1 data (`minecraft-data` through mineflayer, see `COMPATIBILITY.md`). Stack sizes are
  taken from the registry, so "splash potion x4" is rejected before it ever reaches a command.
* **Potions carry their variant.** `splash_potion` alone cannot express *strong healing* vs *strong
  poison*, so kits store `potion: { base, kind }` and the command becomes
  `potion_contents={potion:"minecraft:strong_healing"}`. The variant list is hand-maintained and
  validated, because 26.1's minecraft-data ships **no potion registry** (verified; see
  `docs/AUDIT-26.1.md`).
* **Slots are explicit.** `armor.head`, `weapon.offhand`, `hotbar.0-8`, `inventory.0-26`. A kit is
  applied with `clear` followed by one `item replace entity … with …` per slot: deterministic order,
  no inventory shuffling, and no chance of merging two loadouts.

## The 19 kits

| kit | category | difficulty | strategy | arenas | slots |
| --- | --- | --- | --- | --- | --- |
| `netheriteMace` | mace | 5/5 | mace | bot, advanced, final, combo | 22 |
| `mace` | mace | 4/5 | mace | crits, advanced, bot | 14 |
| `diamondSword` | sword | 3/5 | sword | aim, combo, bot, shieldbreak, final | 25 |
| `netheriteSword` | sword | 3/5 | sword | aim, combo, spacing, bot, final | 18 |
| `netheriteAxe` | axe | 4/5 | axe | shieldbreak, combo, bot | 15 |
| `crystal` | crystal | 5/5 | crystal | bot, advanced | 18 |
| `anchor` | anchor | 5/5 | anchor | bot, advanced | 17 |
| `uhc` | uhc | 4/5 | uhc | projectile, bot, clutch | 16 |
| `pot` | pot | 4/5 | pot | aim, combo, bot | 24 |
| `smp` | smp | 3/5 | shield | bot, advanced, clutch | 19 |
| `shield` | shield | 2/5 | shield | shield, shieldbreak, bot | 10 |
| `bow` | bow | 3/5 | bow | projectile, bot | 11 |
| `crossbow` | crossbow | 4/5 | crossbow | projectile, bot | 12 |
| `trident` | trident | 4/5 | trident | projectile, bot | 10 |
| `elytra` | elytra | 5/5 | elytra | bot, advanced | 12 |
| `noArmour` | none | 5/5 | sword | combo, spacing, bot | 5 |
| `beginner` | sword | 1/5 | sword | beginner, aim, spacing, clutch | 9 |
| `advanced` | smp | 4/5 | shield | advanced, final, bot, hotbar | 18 |
| `custom` | custom | 3/5 | custom | bot | 0 |

Full contents (every slot, every enchantment, every potion variant) follow. `x N` is the stack
count; unbracketed items are single items unless marked.

### Netherite Mace — `netheriteMace` ★★★★★

Full netherite, mace with density and breach, shield, totems, pearls, wind charges and a crossbow.

| slot | item |
| --- | --- |
| armor.head | netherite_helmet [protection 4, unbreaking 3, mending 1] |
| armor.chest | netherite_chestplate [protection 4, unbreaking 3, mending 1] |
| armor.legs | netherite_leggings [protection 4, unbreaking 3, mending 1] |
| armor.feet | netherite_boots [protection 4, unbreaking 3, mending 1, feather_falling 4, depth_strider 3] |
| weapon.offhand | shield [unbreaking 3, mending 1] |
| hotbar.0 | mace [density 5, breach 4, unbreaking 3, mending 1] |
| hotbar.1 | wind_charge x16 |
| hotbar.2 | ender_pearl x16 |
| hotbar.3 | crossbow [quick_charge 3, multishot 1, unbreaking 3] |
| hotbar.4 | firework_rocket x64 |
| hotbar.5 | golden_apple x16 |
| hotbar.6 | splash_potion (strong_strength) |
| hotbar.7 | splash_potion (strong_swiftness) |
| hotbar.8 | splash_potion (strong_healing) |
| inventory.0 | totem_of_undying |
| inventory.1 | totem_of_undying |
| inventory.2 | obsidian x64 |
| inventory.3 | ender_chest |
| inventory.4 | arrow x64 |
| inventory.5 | enchanted_golden_apple x2 |
| inventory.6 | diamond_pickaxe [efficiency 5, unbreaking 3] |
| inventory.7 | diamond_axe [efficiency 4, unbreaking 3] |

* arenas: bot, advanced, final, combo · drills: combo, crits, reaction, movement
* limitation: Mace smash damage is modelled by the vanilla server from fall distance; the trainer measures the falling state and the hit, never a damage number it cannot see.

### Mace — `mace` ★★★★☆

Netherite armour with mace, wind charges and golden apples — pure vertical combat.

| slot | item |
| --- | --- |
| armor.head | netherite_helmet [protection 4, unbreaking 3, mending 1] |
| armor.chest | netherite_chestplate [protection 4, unbreaking 3, mending 1] |
| armor.legs | netherite_leggings [protection 4, unbreaking 3, mending 1] |
| armor.feet | netherite_boots [protection 4, unbreaking 3, mending 1, feather_falling 4, depth_strider 3] |
| hotbar.0 | mace [density 5, wind_burst 2, unbreaking 3, mending 1] |
| hotbar.1 | wind_charge x32 |
| hotbar.2 | ender_pearl x16 |
| hotbar.3 | golden_apple x16 |
| hotbar.4 | splash_potion (strong_strength) |
| inventory.0 | totem_of_undying |
| inventory.1 | totem_of_undying |
| inventory.2 | obsidian x32 |
| inventory.3 | diamond_pickaxe [efficiency 5, unbreaking 3] |
| inventory.4 | diamond_axe [efficiency 4, unbreaking 3] |

* arenas: crits, advanced, bot · drills: crits, combo, movement
* limitation: Mace smash damage is modelled by the vanilla server from fall distance; the trainer measures the falling state and the hit, never a damage number it cannot see.

### Diamond Sword — `diamondSword` ★★★☆☆

Full diamond, sharpness V sword, totems and a stack of splash potions for pot PvP.

| slot | item |
| --- | --- |
| armor.head | diamond_helmet [protection 4, unbreaking 3, mending 1] |
| armor.chest | diamond_chestplate [protection 4, unbreaking 3, mending 1] |
| armor.legs | diamond_leggings [protection 4, unbreaking 3, mending 1] |
| armor.feet | diamond_boots [protection 4, unbreaking 3, mending 1, feather_falling 4, depth_strider 3] |
| weapon.offhand | shield [unbreaking 3] |
| hotbar.0 | diamond_sword [sharpness 5, unbreaking 3, mending 1] |
| hotbar.1 | splash_potion (strong_strength) |
| hotbar.2 | splash_potion (strong_swiftness) |
| hotbar.3 | splash_potion (long_fire_resistance) |
| hotbar.4 | golden_apple x16 |
| hotbar.5 | ender_pearl x16 |
| hotbar.6 | totem_of_undying |
| hotbar.7 | splash_potion (strong_healing) |
| hotbar.8 | splash_potion (strong_healing) |
| inventory.0 | totem_of_undying |
| inventory.1 | totem_of_undying |
| inventory.2 | cobweb x16 |
| inventory.3 | splash_potion (strong_strength) |
| inventory.4 | splash_potion (strong_swiftness) |
| inventory.5 | splash_potion (strong_healing) |
| inventory.6 | obsidian x32 |
| inventory.7 | ender_chest |
| inventory.8 | enchanted_golden_apple x2 |
| inventory.9 | diamond_pickaxe [efficiency 5, unbreaking 3] |
| inventory.10 | diamond_axe [efficiency 4, unbreaking 3] |

* arenas: aim, combo, bot, shieldbreak, final · drills: aim, combo, spacing, crits

### Netherite Sword — `netheriteSword` ★★★☆☆

Netherite armour and sword, shield, totems and pearls — the all-round duelist kit.

| slot | item |
| --- | --- |
| armor.head | netherite_helmet [protection 4, unbreaking 3, mending 1] |
| armor.chest | netherite_chestplate [protection 4, unbreaking 3, mending 1] |
| armor.legs | netherite_leggings [protection 4, unbreaking 3, mending 1] |
| armor.feet | netherite_boots [protection 4, unbreaking 3, mending 1, feather_falling 4, depth_strider 3] |
| weapon.offhand | shield [unbreaking 3, mending 1] |
| hotbar.0 | netherite_sword [sharpness 5, unbreaking 3, mending 1] |
| hotbar.1 | golden_apple x16 |
| hotbar.2 | ender_pearl x16 |
| hotbar.3 | wind_charge x8 |
| hotbar.4 | totem_of_undying |
| hotbar.5 | splash_potion (strong_strength) |
| hotbar.6 | cobweb x8 |
| hotbar.7 | diamond_pickaxe [efficiency 5, unbreaking 3] |
| hotbar.8 | diamond_axe [efficiency 4, unbreaking 3] |
| inventory.0 | totem_of_undying |
| inventory.1 | totem_of_undying |
| inventory.2 | obsidian x32 |
| inventory.3 | ender_chest |

* arenas: aim, combo, spacing, bot, final · drills: aim, combo, spacing, movement

### Netherite Axe — `netheriteAxe` ★★★★☆

Axe pressure kit: netherite axe to disable shields, sword to punish the gap, shield to survive.

| slot | item |
| --- | --- |
| armor.head | netherite_helmet [protection 4, unbreaking 3, mending 1] |
| armor.chest | netherite_chestplate [protection 4, unbreaking 3, mending 1] |
| armor.legs | netherite_leggings [protection 4, unbreaking 3, mending 1] |
| armor.feet | netherite_boots [protection 4, unbreaking 3, mending 1, feather_falling 4, depth_strider 3] |
| weapon.offhand | shield [unbreaking 3, mending 1] |
| hotbar.0 | netherite_axe [sharpness 5, unbreaking 3, mending 1] |
| hotbar.1 | netherite_sword [sharpness 5, unbreaking 3] |
| hotbar.2 | golden_apple x16 |
| hotbar.3 | ender_pearl x8 |
| hotbar.4 | totem_of_undying |
| hotbar.5 | splash_potion (strong_strength) |
| inventory.0 | totem_of_undying |
| inventory.1 | obsidian x32 |
| inventory.2 | diamond_pickaxe [efficiency 5, unbreaking 3] |
| inventory.3 | diamond_axe [efficiency 4, unbreaking 3] |

* arenas: shieldbreak, combo, bot · drills: shieldBreak, combo, spacing, crits

### Crystal PvP — `crystal` ★★★★★

End crystals and obsidian, blast protection, totems and pearls for crystal PvP.

| slot | item |
| --- | --- |
| armor.head | netherite_helmet [blast_protection 4, unbreaking 3, mending 1] |
| armor.chest | netherite_chestplate [protection 3, unbreaking 3, mending 1] |
| armor.legs | netherite_leggings [protection 3, unbreaking 3, mending 1] |
| armor.feet | netherite_boots [blast_protection 4, feather_falling 4, unbreaking 3, mending 1] |
| weapon.offhand | totem_of_undying |
| hotbar.0 | end_crystal x64 |
| hotbar.1 | obsidian x64 |
| hotbar.2 | netherite_sword [sharpness 5, unbreaking 3] |
| hotbar.3 | ender_pearl x16 |
| hotbar.4 | golden_apple x16 |
| hotbar.5 | respawn_anchor x8 |
| hotbar.6 | glowstone x32 |
| hotbar.7 | totem_of_undying |
| inventory.0 | totem_of_undying |
| inventory.1 | end_crystal x64 |
| inventory.2 | obsidian x64 |
| inventory.3 | diamond_pickaxe [efficiency 5, unbreaking 3] |
| inventory.4 | diamond_axe [efficiency 4, unbreaking 3] |

* arenas: bot, advanced · drills: crits, decision
* limitation: Crystal and anchor damage depend on server-side explosion logic; the bot only places and detonates when the block underneath is legal, and calls are skipped when block placement is unavailable. Because the trainer never receives a reliable block-placement event from another player, there is no crystal-placement drill: practice is scored through the decision and crit drills instead.

### Anchor PvP — `anchor` ★★★★★

Respawn anchors charged with glowstone, blast protection and a sword for the follow-up.

| slot | item |
| --- | --- |
| armor.head | netherite_helmet [blast_protection 4, unbreaking 3, mending 1] |
| armor.chest | netherite_chestplate [protection 3, unbreaking 3, mending 1] |
| armor.legs | netherite_leggings [protection 3, unbreaking 3, mending 1] |
| armor.feet | netherite_boots [blast_protection 4, feather_falling 4, unbreaking 3, mending 1] |
| weapon.offhand | totem_of_undying |
| hotbar.0 | respawn_anchor x8 |
| hotbar.1 | glowstone x64 |
| hotbar.2 | netherite_sword [sharpness 5, unbreaking 3] |
| hotbar.3 | ender_pearl x16 |
| hotbar.4 | golden_apple x16 |
| hotbar.5 | obsidian x32 |
| hotbar.6 | totem_of_undying |
| inventory.0 | totem_of_undying |
| inventory.1 | respawn_anchor x8 |
| inventory.2 | glowstone x64 |
| inventory.3 | diamond_pickaxe [efficiency 5, unbreaking 3] |
| inventory.4 | diamond_axe [efficiency 4, unbreaking 3] |

* arenas: bot, advanced · drills: crits, decision
* limitation: Crystal and anchor damage depend on server-side explosion logic; the bot only places and detonates when the block underneath is legal, and calls are skipped when block placement is unavailable. Because the trainer never receives a reliable block-placement event from another player, there is no crystal-placement drill: practice is scored through the decision and crit drills instead.

### UHC PvP — `uhc` ★★★★☆

No regeneration: bow, sword, water bucket, blocks and a handful of golden apples.

| slot | item |
| --- | --- |
| armor.head | diamond_helmet [protection 2, unbreaking 3, mending 1] |
| armor.chest | diamond_chestplate [protection 2, unbreaking 3, mending 1] |
| armor.legs | diamond_leggings [protection 2, unbreaking 3, mending 1] |
| armor.feet | diamond_boots [protection 2, unbreaking 3, mending 1, feather_falling 4, depth_strider 3] |
| hotbar.0 | diamond_sword [sharpness 3, unbreaking 3] |
| hotbar.1 | bow [power 3, unbreaking 3] |
| hotbar.2 | arrow x64 |
| hotbar.3 | golden_apple x8 |
| hotbar.4 | water_bucket |
| hotbar.5 | cobblestone x64 |
| hotbar.6 | lava_bucket |
| hotbar.7 | fishing_rod |
| inventory.0 | arrow x64 |
| inventory.1 | cobblestone x64 |
| inventory.2 | golden_apple x4 |
| inventory.3 | golden_carrot x16 |

* arenas: projectile, bot, clutch · drills: projectile, hotbar, clutch, decision

### Pot PvP — `pot` ★★★★☆

Splash potion duel: strength, swiftness, healing, poison and pearls.

| slot | item |
| --- | --- |
| armor.head | diamond_helmet [protection 4, unbreaking 3, mending 1] |
| armor.chest | diamond_chestplate [protection 4, unbreaking 3, mending 1] |
| armor.legs | diamond_leggings [protection 4, unbreaking 3, mending 1] |
| armor.feet | diamond_boots [protection 4, unbreaking 3, mending 1, feather_falling 4, depth_strider 3] |
| weapon.offhand | shield |
| hotbar.0 | diamond_sword [sharpness 5, unbreaking 3] |
| hotbar.1 | splash_potion (strong_healing) |
| hotbar.2 | splash_potion (strong_healing) |
| hotbar.3 | splash_potion (strong_strength) |
| hotbar.4 | splash_potion (strong_swiftness) |
| hotbar.5 | splash_potion (long_fire_resistance) |
| hotbar.6 | ender_pearl x16 |
| hotbar.7 | golden_apple x16 |
| hotbar.8 | totem_of_undying |
| inventory.0 | totem_of_undying |
| inventory.1 | splash_potion (strong_healing) |
| inventory.2 | splash_potion (strong_healing) |
| inventory.3 | splash_potion (strong_strength) |
| inventory.4 | splash_potion (strong_strength) |
| inventory.5 | splash_potion (strong_swiftness) |
| inventory.6 | splash_potion (strong_swiftness) |
| inventory.7 | splash_potion (strong_poison) |
| inventory.8 | obsidian x32 |
| inventory.9 | cobweb x16 |

* arenas: aim, combo, bot · drills: hotbar, combo, aim

### SMP PvP — `smp` ★★★☆☆

Survival-server loadout: netherite, shield, totem, pearls, apples and utility blocks.

| slot | item |
| --- | --- |
| armor.head | netherite_helmet [protection 4, unbreaking 3, mending 1] |
| armor.chest | netherite_chestplate [protection 4, unbreaking 3, mending 1] |
| armor.legs | netherite_leggings [protection 4, unbreaking 3, mending 1] |
| armor.feet | netherite_boots [protection 4, unbreaking 3, mending 1, feather_falling 4, depth_strider 3] |
| weapon.offhand | shield [unbreaking 3, mending 1] |
| hotbar.0 | netherite_sword [sharpness 5, unbreaking 3, mending 1] |
| hotbar.1 | golden_apple x16 |
| hotbar.2 | ender_pearl x16 |
| hotbar.3 | totem_of_undying |
| hotbar.4 | water_bucket |
| hotbar.5 | cobblestone x64 |
| hotbar.6 | bow [power 4] |
| hotbar.7 | arrow x32 |
| hotbar.8 | lava_bucket |
| inventory.0 | totem_of_undying |
| inventory.1 | obsidian x32 |
| inventory.2 | ender_chest |
| inventory.3 | diamond_pickaxe [efficiency 5, unbreaking 3] |
| inventory.4 | diamond_axe [efficiency 4, unbreaking 3] |

* arenas: bot, advanced, clutch · drills: shield, combo, projectile, clutch

### Shield PvP — `shield` ★★☆☆☆

Shield-first kit for block timing, counterattacks and cooldown discipline.

| slot | item |
| --- | --- |
| armor.head | diamond_helmet [protection 3, unbreaking 3, mending 1] |
| armor.chest | diamond_chestplate [protection 3, unbreaking 3, mending 1] |
| armor.legs | diamond_leggings [protection 3, unbreaking 3, mending 1] |
| armor.feet | diamond_boots [protection 3, unbreaking 3, mending 1, feather_falling 4, depth_strider 3] |
| weapon.offhand | shield [unbreaking 3] |
| hotbar.0 | diamond_sword [sharpness 4, unbreaking 3] |
| hotbar.1 | golden_apple x8 |
| hotbar.2 | ender_pearl x8 |
| hotbar.3 | cobblestone x32 |
| inventory.0 | golden_carrot x16 |

* arenas: shield, shieldbreak, bot · drills: shield, shieldBreak, spacing

### Bow PvP — `bow` ★★★☆☆

Power V punch bow, arrows, a backup sword and enough apples to survive a rush.

| slot | item |
| --- | --- |
| armor.head | diamond_helmet [protection 3, unbreaking 3, mending 1] |
| armor.chest | diamond_chestplate [protection 3, unbreaking 3, mending 1] |
| armor.legs | diamond_leggings [protection 3, unbreaking 3, mending 1] |
| armor.feet | diamond_boots [protection 3, unbreaking 3, mending 1, feather_falling 4, depth_strider 3] |
| hotbar.0 | bow [power 5, punch 2, flame 1, unbreaking 3, infinity 1] |
| hotbar.1 | arrow |
| hotbar.2 | diamond_sword [sharpness 3] |
| hotbar.3 | golden_apple x8 |
| hotbar.4 | ender_pearl x8 |
| inventory.0 | arrow x64 |
| inventory.1 | cobblestone x32 |

* arenas: projectile, bot · drills: projectile, spacing, movement

### Crossbow PvP — `crossbow` ★★★★☆

Quick-charge multishot crossbow with fireworks for area pressure and a sword backup.

| slot | item |
| --- | --- |
| armor.head | diamond_helmet [protection 3, unbreaking 3, mending 1] |
| armor.chest | diamond_chestplate [protection 3, unbreaking 3, mending 1] |
| armor.legs | diamond_leggings [protection 3, unbreaking 3, mending 1] |
| armor.feet | diamond_boots [protection 3, unbreaking 3, mending 1, feather_falling 4, depth_strider 3] |
| hotbar.0 | crossbow [quick_charge 3, multishot 1, piercing 4, unbreaking 3] |
| hotbar.1 | arrow x64 |
| hotbar.2 | firework_rocket x32 |
| hotbar.3 | diamond_sword [sharpness 3] |
| hotbar.4 | golden_apple x8 |
| inventory.0 | arrow x64 |
| inventory.1 | cobblestone x32 |
| inventory.2 | ender_pearl x8 |

* arenas: projectile, bot · drills: projectile, hotbar, movement
* limitation: Multishot firework flight is client-visible only; the drill scores arrow hits it observes.

### Trident PvP — `trident` ★★★★☆

Impaling loyalty trident with a sword backup; riptide only works near water.

| slot | item |
| --- | --- |
| armor.head | diamond_helmet [protection 3, unbreaking 3, mending 1] |
| armor.chest | diamond_chestplate [protection 3, unbreaking 3, mending 1] |
| armor.legs | diamond_leggings [protection 3, unbreaking 3, mending 1] |
| armor.feet | diamond_boots [protection 3, unbreaking 3, mending 1, feather_falling 4, depth_strider 3] |
| weapon.offhand | shield |
| hotbar.0 | trident [impaling 5, loyalty 3, unbreaking 3] |
| hotbar.1 | diamond_sword [sharpness 4] |
| hotbar.2 | golden_apple x8 |
| hotbar.3 | ender_pearl x8 |
| inventory.0 | cobblestone x32 |

* arenas: projectile, bot · drills: projectile, spacing, combo
* limitation: Riptide needs rain or water and cannot be steered; the kit uses loyalty instead.

### Elytra PvP — `elytra` ★★★★★

Elytra flight with fireworks, helmet/legs/boots armour and a sword for dive attacks.

| slot | item |
| --- | --- |
| armor.head | netherite_helmet [protection 3, unbreaking 3, mending 1] |
| armor.chest | elytra [unbreaking 3, mending 1] |
| armor.legs | netherite_leggings [protection 3, unbreaking 3, mending 1] |
| armor.feet | netherite_boots [protection 3, unbreaking 3, mending 1, feather_falling 4] |
| hotbar.0 | netherite_sword [sharpness 5] |
| hotbar.1 | firework_rocket x64 |
| hotbar.2 | ender_pearl x16 |
| hotbar.3 | golden_apple x16 |
| hotbar.4 | wind_charge x16 |
| inventory.0 | totem_of_undying |
| inventory.1 | totem_of_undying |
| inventory.2 | firework_rocket x64 |

* arenas: bot, advanced · drills: movement, crits
* limitation: The chest slot is occupied by the elytra, so no chestplate is worn; flight physics are a server concern and mineflayer cannot steer a gliding player precisely, so the elytra capability is off everywhere and the strategy reports it instead of faking a glide.

### No Armour PvP — `noArmour` ★★★★★

Nothing but a sharpness V sword, pearls and apples — every hit counts.

| slot | item |
| --- | --- |
| hotbar.0 | diamond_sword [sharpness 5, unbreaking 3] |
| hotbar.1 | ender_pearl x16 |
| hotbar.2 | golden_apple x16 |
| hotbar.3 | cobblestone x32 |
| inventory.0 | golden_carrot x16 |

* arenas: combo, spacing, bot · drills: crits, spacing, movement, combo

### Beginner — `beginner` ★☆☆☆☆

Iron armour, a gentle sword, a shield and food. The learning kit.

| slot | item |
| --- | --- |
| armor.head | iron_helmet [protection 1] |
| armor.chest | iron_chestplate [protection 1] |
| armor.legs | iron_leggings [protection 1] |
| armor.feet | iron_boots [protection 1] |
| weapon.offhand | shield |
| hotbar.0 | iron_sword [sharpness 2] |
| hotbar.1 | bread x8 |
| hotbar.2 | golden_apple x2 |
| inventory.0 | stone_sword |

* arenas: beginner, aim, spacing, clutch · drills: aim, spacing, movement, shield

### Advanced — `advanced` ★★★★☆

Full netherite with sword, axe, shield, totem, pearls, potions and blocks.

| slot | item |
| --- | --- |
| armor.head | netherite_helmet [protection 4, unbreaking 3, mending 1] |
| armor.chest | netherite_chestplate [protection 4, unbreaking 3, mending 1] |
| armor.legs | netherite_leggings [protection 4, unbreaking 3, mending 1] |
| armor.feet | netherite_boots [protection 4, unbreaking 3, mending 1, feather_falling 4, depth_strider 3] |
| weapon.offhand | shield [unbreaking 3, mending 1] |
| hotbar.0 | netherite_sword [sharpness 5, unbreaking 3, mending 1] |
| hotbar.1 | netherite_axe [sharpness 5, unbreaking 3] |
| hotbar.2 | golden_apple x16 |
| hotbar.3 | ender_pearl x16 |
| hotbar.4 | totem_of_undying |
| hotbar.5 | splash_potion (strong_strength) |
| hotbar.6 | splash_potion (strong_swiftness) |
| hotbar.7 | obsidian x32 |
| hotbar.8 | cobblestone x64 |
| inventory.0 | totem_of_undying |
| inventory.1 | enchanted_golden_apple x2 |
| inventory.2 | diamond_pickaxe [efficiency 5, unbreaking 3] |
| inventory.3 | diamond_axe [efficiency 4, unbreaking 3] |

* arenas: advanced, final, bot, hotbar · drills: combo, shieldBreak, hotbar, decision, aim

### Custom — `custom` ★★★☆☆

Empty template: fill the slots from the kit configuration file, validated like any other kit.

| slot | item |
| --- | --- |

* arenas: bot · drills: none

## Legacy kit ids

The first world release shipped nine kits (`starter`, `sword`, `shield`, `axe`, `bow`, `cart`,
`clutch`, `full`, `exam`). Seven of those names are gone from the catalogue, so
`empire:kit/<old>` remains as a one-line alias function into the replacement:

| old id | now |
| --- | --- |
| `starter` | `beginner` |
| `sword` | `diamondSword` |
| `axe` | `netheriteAxe` |
| `full` | `advanced` |
| `exam` | `advanced` |
| `cart` | `smp` |
| `clutch` | `beginner` |

`shield` and `bow` are now real catalogue kits, so those ids point at the new kits directly.

## Configuring kits without touching code

### The config website (`/config`)

Start the dashboard and open **`http://localhost:8699/config`** (the dashboard links to it from the
*Kit selection* card). It edits one JSON file — `kits.json` in the working directory unless you pass
`--kits <file>` to `dashboard` or `live`:

```
npm start                                   # = dashboard --kits kits.json (copy kits.example.json first)
npm start -- --port 8700 --kits ./my-kits.json
node lib/training/cli.js dashboard --kits ./kits.json
node lib/training/cli.js live … --kit mace --kits ./kits.json --dashboard
```

The page has a kit list on the left (modified / disabled / invalid badges), the JSON editor in the
middle and three panels on the right:

* **Problems** — the registry's own verdict, not a second implementation: unknown kit ids, legacy ids
  that would be ignored, unknown items/enchantments/effects, stack-size violations, slot overflow,
  overrides of disabled kits. Errors are red, warnings amber.
* **Preview** — the exact `clear` + `item replace` + `effect give` commands the server would run for
  the selected kit, generated from the *edited* config (`kitCommandsFrom`), plus its limitations.
* **Schema** — the field reference, so you do not have to read the source to write a kit.

Buttons: **Validate** (re-run the checks), **Format** (pretty-print), **Insert template** (drop a
correct skeleton for the selected kit into the editor), **Download** (`kits.json`), **Reload from
disk**, **Reset** (empty config = built-in catalogue) and **Save & apply** (Ctrl/Cmd+S).

Saving is two-step and safe: the file is only written when every kit validates, it is written
atomically (temp file + rename), and then the running trainer swaps in the rebuilt registry —
hot-reloading the sandbox, the live bot's controller and the dashboard list. A selection whose kit no
longer exists is cleared with a visible reason instead of pointing at a ghost.

| endpoint | method | behaviour |
| --- | --- | --- |
| `/config` | GET | the editor page |
| `/api/config` | GET | `{ path, exists, text, report, catalogue }` |
| `/api/config/validate` | POST | `{ text }` → the same report the registry produces |
| `/api/config/preview` | POST | `{ text, kitId }` → commands + description + limitations (404 if the kit is disabled) |
| `/api/config/template` | POST | `{ text, kitId }` → text with a starter override added |
| `/api/config/save` | POST | `{ text, apply? }` → 400 with the report when invalid, else writes and (default) applies |
| `/api/config/reset` | POST | writes `{}` and applies the built-in catalogue |

### From code

Pass a JSON file (or inline config) to `KitRegistry`:

```json
{
  "disabled": ["crossbow"],
  "kits": {
    "netheriteMace": {
      "name": "Tournament Mace",
      "hotbar": [
        { "id": "mace", "count": 1, "enchants": [{ "id": "density", "level": 5 }, { "id": "breach", "level": 4 }] },
        { "id": "wind_charge", "count": 32 },
        { "id": "ender_pearl", "count": 16 },
        { "id": "golden_apple", "count": 16 }
      ],
      "armour": {
        "feet": { "id": "netherite_boots", "count": 1, "enchants": [{ "id": "feather_falling", "level": 4 }] }
      },
      "effects": [{ "id": "speed", "seconds": 60, "amplifier": 0 }]
    },
    "custom": {
      "armour": { "head": { "id": "iron_helmet", "count": 1 } },
      "hotbar": [{ "id": "iron_sword", "count": 1 }],
      "arenas": ["bot"],
      "strategy": "sword",
      "category": "custom"
    }
  }
}
```

Objects merge, arrays replace; `null` inside `armour` removes that piece
(`"armour": { "head": null }` = no helmet). A kit whose merged definition fails validation is **not loaded**: it
disappears from the catalogue and the reason is reported by `KitRegistry.problems()` and by
`node lib/training/cli.js kits`. Nothing half-formed ever reaches a player or a bot.

```ts
import { KitRegistry } from './kits/registry';
const kits = new KitRegistry({ file: './kits.json' });
kits.list();               // validated, enabled kits
kits.forArena('shieldbreak');
kits.plan('netheriteMace'); // slot-by-slot placement (throws instead of returning a partial kit)
kits.describe('pot');       // what the dashboard shows
```

The same file can be validated and written without the website:

```ts
import { buildRegistry, saveConfig } from './kits/config';
const { report } = buildRegistry(text);   // { ok, problems, overridden, disabled, enabled }
if (report.ok) saveConfig('./kits.json', text);
```

## Kit-aware bots

A `KitBot` layers three things over the existing opponent brain:

1. **difficulty** — reaction delay, aim error, whiff rate, attack cadence;
2. **personality** — how those numbers are spent;
3. **strategy** — what the kit makes possible.

Difficulty and personality change *decisions and timing only*. They never change weapon damage,
enchantment levels or the loadout: an Expert bot with a diamond sword hits exactly as hard as a
Beginner bot with the same kit. This is enforced by construction — the profile has no damage field —
and asserted in `test/kits.test.ts`.

### Difficulties

| difficulty | level | description |
| --- | --- | --- |
| Beginner | 1 | Slow reactions, heavy aim error, forgiving spacing. |
| Casual | 2 | Plays for fun: late attacks, loose tracking. |
| Intermediate | 3 | Solid fundamentals, punishes obvious mistakes. |
| Advanced | 4 | Tight spacing, crit timing, shield awareness. |
| Expert | 5 | Near-human optimum: fast reactions, few whiffs. |
| Master | 5 | Expert timing with perfect kit usage and no wasted consumables. |
| Adaptive | 3 | Starts at intermediate; after each session a score ≥ 70 raises the level and a failure or a score < 35 lowers it. Only the bot's timing changes — the loadout is fixed for the whole selection (`dashboard().bot.adaptive`). |

### Personalities

| personality | description |
| --- | --- |
| Aggressive | Walks forward constantly and trades even when behind. |
| Defensive | Holds the shield, keeps distance and only commits to safe hits. |
| Tactical | Plays the kit: cooldowns first, consumables only when they pay off. |
| Combo-focused | Chains sprint resets and crits, looking for the 3-hit string. |
| Movement-focused | Strafes and jumps constantly, hard to corner. |
| Counterattacker | Waits for the player's swing, then punishes the recovery. |
| Unpredictable | Randomises everything it can without breaking the rules. |
| Survival-focused | Treats health as the score: heals early, disengages, never dies for a trade. |

### Strategies

| strategy | what the bot does | what it refuses to fake |
| --- | --- | --- |
| `sword` | Crits while falling, sprint-resets after a hit, hits at the edge of range | never reports a crit it did not perform while falling |
| `axe` | Axe first against a shield, sword during the 100-tick disable | — |
| `mace` | Jumps, launches with a wind charge, attacks only while `fallDistance ≥ 1.5`, keeps the mace in hand while falling | the smash damage itself (server-side, not observable) |
| `crystal` | Obsidian → crystal → detonate, refuses to detonate inside the blast | placement when the environment has no block support (reports `unavailable`) |
| `anchor` | Places an anchor, charges it at most 3 times, detonates from ≥ 4 blocks | — |
| `pot` | Splash-heals below 6 hearts away from the opponent, refreshes strength/swiftness out of range | splash buffs are not measured as damage |
| `uhc` | Golden apples below 4 hearts, and a full draw → release of the bow while closing (never a held-but-unfired bow) | — |
| `shield` | Holds the guard while the opponent is open, counters with the sword | — |
| `bow` | Draws for the full 20 ticks, leads the target with the shared ballistic solver, releases at full charge | arrow hits it did not observe |
| `crossbow` | Fires, then waits out the 10-tick reload of quick charge III | — |
| `trident` | Throws with loyalty, switches to the sword while it returns | riptide (needs rain/water and cannot be steered) |
| `elytra` | Firework boosts while gliding | flight itself: the `elytra` capability is false everywhere, so the strategy reports `unavailable` |

How the layers are wired:

* **The kit owns the main hand.** While a kit is installed the generic sword/axe chooser is skipped
  entirely, so the bot never swaps out of the potion (or bow, or mace) the strategy just picked. The
  brain still decides *when* to swing and where to move; it does not get to pick the item.
* **Runtime swap.** `opponent.setKit(kitId | null, { personality, difficulty })` replaces the kit on a
  running session — that is what the dashboard's `Select kit` uses in live mode — and clearing it
  takes the kit's items back out (sandbox) or releases a held item (live) instead of leaving the last
  kit's weapon behind. An unknown id changes nothing.
* **The sandbox executes ranged kits.** A released bow, a fired crossbow and a thrown trident go
  through the same ballistic solver as the drill projectiles, so bow/crossbow/trident bots actually
  deal damage in simulation instead of only holding the item.
* **Empty kits are never chosen automatically.** `custom` is a template: `chooseKit` skips loadouts
  with no items unless you ask for that id explicitly.

Every action is an ordinary client call: `setQuickBarSlot`, `activateItem`, `deactivateItem`,
`attack`, `setControlState`, `look`. Block placement is *not* executed by the live controller — it
records a skip instead — because the bot cannot verify a legal reference block without guessing.

Choosing a kit for a bot:

```ts
import { chooseKit } from './kits/bots';
const choice = chooseKit(registry, { arena: 'shieldbreak', difficulty: 'expert', capabilities });
// → { kit: <netheriteAxe>, reason: 'closest difficulty in arena shieldbreak' }
```

## Arenas and stations

The hub is a plaza of radius 44. Two rings:

* **outer ring (r 34)** — the 17 arena teleport pads that already existed;
* **inner ring (r 20)** — one **kit station per catalogue kit** (19), colour-coded by category, with
  a pressure plate, a light and a text display showing the kit name, its difficulty stars, its
  primary arena and its category;
* **beside the monument** — `REFILL KIT` at `8 64 0` and `RETURN TO HUB` at `-8 64 0`.

Stepping on a station runs `empire:station/<kit>`, which does exactly this, in this order:

```
scoreboard players set @s empire_kit <n>
function empire:reset/<arena>     # clear the arena first
function empire:tp/<arena>        # then move the player in
function empire:kit/<kit>         # then hand out the loadout (clear → item replace → effects)
title/subtitle
```

Reset happens before the teleport because the other order would wipe the kit that was just given.
`empire:station/refill` re-applies the last selection from the `empire_kit` scoreboard, and
`empire:station/return` teleports to the hub spawn. All 92 command blocks in the world are
`impulse`, redstone-triggered, with a plate or button: nothing runs on its own tick.

Arena → kit view (from the catalogue's `arenas` list):

| arena | kits that list it |
| --- | --- |
| `beginner` | beginner |
| `aim` | diamondSword, netheriteSword, pot, beginner |
| `combo` | netheriteMace, diamondSword, netheriteSword, netheriteAxe, pot, noArmour |
| `spacing` | netheriteSword, noArmour, beginner |
| `shield` | shield |
| `shieldbreak` | diamondSword, netheriteAxe, shield |
| `crits` | mace |
| `projectile` | uhc, bow, crossbow, trident |
| `clutch` | uhc, smp, beginner |
| `hotbar` | advanced |
| `advanced` | netheriteMace, mace, crystal, anchor, smp, elytra, advanced |
| `final` | netheriteMace, diamondSword, netheriteSword, advanced |
| `bot` | every kit except beginner |

## Drills per kit

Kits reference real drill ids only — `validateKit` rejects an id that the drill registry does not
know, so a kit can never point at practice that does not exist.

| kit | drills |
| --- | --- |
| netheriteMace | combo, crits, reaction, movement |
| mace | crits, combo, movement |
| diamondSword | aim, combo, spacing, crits |
| netheriteSword | aim, combo, spacing, movement |
| netheriteAxe | shieldBreak, combo, spacing, crits |
| crystal | crits, decision |
| anchor | crits, decision |
| uhc | projectile, hotbar, clutch, decision |
| pot | hotbar, combo, aim |
| smp | shield, combo, projectile, clutch |
| shield | shield, shieldBreak, spacing |
| bow | projectile, spacing, movement |
| crossbow | projectile, hotbar, movement |
| trident | projectile, spacing, combo |
| elytra | movement, crits |
| noArmour | crits, spacing, movement, combo |
| beginner | aim, spacing, movement, shield |
| advanced | combo, shieldBreak, hotbar, decision, aim |

Each drill keeps its own instructions, measurable objective, difficulty, scoring, metrics and
completion condition; the kit only selects the loadout and the bot strategy.

## Dashboard

The **Bot** section of the dashboard (same app, no second server) now starts with **Kit selection**:
one card per kit with its description, armour, offhand, hotbar preview, arenas, drills and
limitations, a `Select kit` button, a `Stage in arena` button (disabled offline, with the reason) and
`Clear selection`. Personality and difficulty buttons sit above the cards.

| endpoint | method | behaviour |
| --- | --- | --- |
| `/api/kits` | GET | every kit, the selection, personalities, difficulties, registry problems |
| `/api/kit` | POST | `{ kitId, personality?, difficulty? }` → 200 selected, 200 `{ cleared: true }` for `kitId: null`, 409 with the reason for a refused kit |
| `/config` | GET | the kit config website (see above) |
| `/api/start` | POST | accepts `kitId` and `personality` for that session |

## In-game install

```
1. unzip artifacts/empire-pvp-academy.zip into %APPDATA%\.minecraft\saves   (or ~/.minecraft/saves)
2. open the world EMPIRE-PvP-Academy in Minecraft Java 26.1
3. /function empire:build/site     → builds the hub, 17 arenas and 19 kit stations
4. /function empire:build/verify   → reports whether the sample blocks are in place
5. stand on any kit station        → the kit is applied and you are teleported into its arena
```

## Testing

```
npm run typecheck
npm run lint
npm test                  # 309 tests, 39 suites
npm run world:validate    # 14/14 checks, 2018 commands, 92 command blocks
npm run world:build       # regenerates artifacts/empire-pvp-academy.zip
node lib/training/cli.js kits
```

`test/kits.test.ts` covers: the 19 kits and their ids, item/enchantment/effect validity, stack
sizes, armour-slot legality, potion variant validity, slot placement, generated commands (each run
through the 26.1 command validator), target selectors, registry overrides/disable/file loading,
apply/refuse/verify for a real player, kit switching never merging loadouts, capability refusal,
difficulty/personality composition without gear changes, kit choice, every strategy's core
behaviour (including the ones that must refuse), sandbox integration (including ranged kits landing
arrows), trainer selection, the live controller (kit hand ownership, a stable hand over time, runtime
kit swaps), the dashboard kit API (list/select/refuse/clear), and the generated world (kit functions,
aliases, station functions, station placement, plate wiring, function order).

## Known limitations

* **No Minecraft client or server is available in this environment.** Commands are validated against
  the 26.1 registries and the command parser, and the world package is validated structurally
  (14 checks), but nothing here has been executed inside a running 26.1 server. Treat "the server
  accepts this" as *syntax-verified*, not *in-game verified*.
* **Potion variants are a hand-maintained list** (`POTION_BASES` in `src/kits/validate.ts`) because
  26.1's minecraft-data has no potion registry. An unknown variant is an error, never a silent
  fallback.
* **Crystal and anchor placement need block support.** The live controller does not execute block
  placement (it records a skip), and the sandbox reports `blocks: false`, so on this build those
  strategies refuse rather than pretend. In a real world with build rights, the placement is the part
  that still needs in-game verification.
* **Elytra flight is gated off everywhere** (`elytra: false`): mineflayer cannot steer a gliding
  player with the precision a drill would need to score it honestly.
* **Mace smash damage is server-side.** The trainer measures the falling state and the swing it
  observed; the damage number belongs to the server.
* **`custom` starts empty.** It validates as an empty template and only becomes usable after you
  fill it in the config file; it is never picked automatically.

# Installing EMPIRE PvP Academy (Minecraft Java 26.1)

## Single player

1. Unzip `EMPIRE-PvP-Academy.zip`.
2. Copy the folder `EMPIRE-PvP-Academy` into your saves directory:
   * Windows: `%APPDATA%\.minecraft\saves\`
   * macOS: `~/Library/Application Support/minecraft/saves/`
   * Linux: `~/.minecraft/saves/`
3. Launch Minecraft Java **26.1**, open **Singleplayer**, select *EMPIRE-PvP-Academy*.
4. The world loads as a void superflat world. The data pack (`datapacks/empire-pvp-academy`) builds the hub and
   all 17 arenas the first time the world loads. This takes a moment; wait for the chat message
   `[EMPIRE] Academy ready`.
5. You spawn in the hub. Step on a coloured pad to enter an arena, or on a **kit station** to reset that
   kit's arena, teleport there and receive the loadout (19 stations on the inner ring; `REFILL KIT` at
   8 64 0 re-applies your last selection, `RETURN TO HUB` at -8 64 0 brings you back).

If you ever need to rebuild: `/function empire:build/site`.

## Server

1. Set `level-name=EMPIRE-PvP-Academy` in `server.properties` and drop the world folder into the server directory.
2. Or copy only `EMPIRE-PvP-Academy/datapacks/empire-pvp-academy` into an existing world's `datapacks/` folder —
   but note that the academy is built at fixed coordinates around 0,0, so only do this in a world where that area
   is free. The generator can be re-run with an offset (`node lib/world/cli.js build --offset-x 10000`).
3. `/reload` (or restart) to run `empire:load`.

## Verifying

```
/function empire:build/verify      # prints OK / MISSING lines in chat
/datapack list                     # should list empire-pvp-academy
/scoreboard objectives list        # 13 empire_* objectives
```

## Requirements and limits

* Built and validated for **26.1** (data pack format 101.1, declared with
  `min_format`/`max_format`). Newer pack formats will warn; older clients cannot read it.
* The level.dat declares a void superflat generator. That structure is generated from the documented schema and
  parsed back in the test suite, but it has **not** been launched in a real Minecraft client in this environment —
  see `MAP-COMMAND-VALIDATION.md` for exactly what is verified and what is not. If a client refuses the world,
  create a new **Superflat → Void** world yourself and drop the data pack into its `datapacks` folder: the academy
  builds itself there, with the same result.
* Cheats are enabled in the world so players can rebuild and teleport; gameplay is survival.

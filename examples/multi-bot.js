'use strict';

/**
 * Several combat bots in one process.
 *
 *   node examples/multi-bot.js <host> [port] [version] [count]
 *
 * Each bot gets its own plugin instance, its own listeners and its own config. The example prints
 * a small resource report so you can see that listeners are released when a bot disconnects.
 */

const mineflayer = require('mineflayer');
const customPVP = require('../lib');
const { pathfinder, Movements } = require('mineflayer-pathfinder');

const [host = 'localhost', portArg, versionArg, countArg] = process.argv.slice(2);
const port = Number(portArg) || 25565;
const version = versionArg || false;
const count = Math.max(1, Math.min(20, Number(countArg) || 3));

/** @type {Set<import('mineflayer').Bot>} */
const bots = new Set();

function spawnBot(index) {
  const bot = mineflayer.createBot({
    host,
    port,
    version,
    username: `${process.env.MC_USERNAME || 'pvp-squad'}${index}`,
    auth: process.env.MC_AUTH || 'offline',
  });

  bot.loadPlugin(pathfinder);
  bot.loadPlugin(customPVP);

  bot.once('spawn', () => {
  bot.pvp.updateConfig({
      combat: {
        aggression: 0.4 + (index % 3) * 0.2, // slightly different personalities
        targetSelection: index % 2 === 0 ? 'adaptive' : 'nearest',
        maxTargetDistance: 20,
      },
      performance: { updateInterval: 100, maxTrackedTargets: 6 }, // conservative on a shared CPU
      defense: { retreatHealth: 8 },
    });

    const moves = new Movements(bot);
    moves.allowFreeMotion = true;
    moves.allowSprinting = true;
    bot.pathfinder.setMovements(moves);
    console.log(`[squad] ${bot.username} ready on ${bot.version} (${bot.pvp.compatibility.supportLevel})`);
  });

  // Simple squad behaviour: everyone attacks the nearest non-squad player.
  bot.on('physicsTick', () => {
    if (bot.time.age % 20 !== 0) return;
    if (bot.pvp.swordpvp.target) return;
    const target = bot.pvp.selectTarget();
    if (!target) return;
    const name = target.username ?? '';
    if (name.startsWith(process.env.MC_USERNAME || 'pvp-squad')) return;
    if (name === bot.username) return;
    bot.pvp.attack(target).catch(() => {});
  });

  bot.on('end', () => {
    bots.delete(bot);
    // The plugin disposed itself on `end`; nothing is left listening.
    console.log(
      `[squad] ${bot.username} left (physicsTick listeners: ${bot.listenerCount('physicsTick')}, ` +
        `bots alive: ${bots.size})`
    );
  });
  bot.on('error', (error) => console.warn(`[squad] ${bot.username}: ${error.message}`));
  bot.on('kicked', (reason) => console.warn(`[squad] ${bot.username} kicked: ${reason}`));

  bots.add(bot);
  return bot;
}

for (let i = 0; i < count; i++) spawnBot(i);

const report = setInterval(() => {
  const listeners = [...bots].reduce((total, bot) => total + bot.listenerCount('physicsTick'), 0);
  const memory = Math.round(process.memoryUsage().heapUsed / 1024 / 1024);
  console.log(`[squad] bots=${bots.size} physicsTick listeners=${listeners} heap=${memory}MB`);
}, 30_000);

process.on('SIGINT', () => {
  clearInterval(report);
  for (const bot of bots) bot.quit('shutting down');
  setTimeout(() => process.exit(0), 500);
});

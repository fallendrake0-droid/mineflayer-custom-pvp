'use strict';

/**
 * Sword duelling: crits, strafing, sprint resets and shield handling.
 *
 *   node examples/sword.js <host> [port] [version] [opponent]
 *
 * The bot duels whoever attacks it (or the opponent named on the command line) and prints the
 * cadence of its own swings so you can see the cooldown discipline.
 */

const mineflayer = require('mineflayer');
const customPVP = require('../lib');
const { pathfinder, Movements } = require('mineflayer-pathfinder');

const [host = 'localhost', portArg, versionArg, opponent] = process.argv.slice(2);
const bot = mineflayer.createBot({
  host,
  port: Number(portArg) || 25565,
  version: versionArg || false,
  username: process.env.MC_USERNAME || 'sword-bot',
  auth: process.env.MC_AUTH || 'offline',
});

bot.loadPlugin(pathfinder);
bot.loadPlugin(customPVP);

bot.once('spawn', () => {
  bot.pvp.updateConfig({
    combat: {
      aggression: 0.75,
      targetSelection: 'adaptive',
      crits: true,
      strafe: true,
      maxTargetDistance: 16,
    },
    weapons: { autoSwitch: true, preferShieldBreaker: true },
    defense: { retreatHealth: 8, useShield: true },
  });

  const moves = new Movements(bot);
  moves.allowFreeMotion = true;
  moves.allowSprinting = true;
  bot.pathfinder.setMovements(moves);

  // Prefer a sword when nothing special is needed, but still let the manager upgrade it.
  bot.swordpvp.weaponOfChoice = 'sword';
  console.log('[sword] ready:', bot.pvp.compat.summary());
});

let lastSwing = 0;
bot.swordpvp.on('attackedTarget', (target, reason, ticksToNextAttack) => {
  const now = Date.now();
  const gap = lastSwing ? now - lastSwing : 0;
  lastSwing = now;
  console.log(
    `[sword] hit ${target.username ?? target.name} (${reason}) ` +
      `gap=${gap}ms next=${ticksToNextAttack} charge=${bot.swordpvp.getAttackCharge().toFixed(2)}`
  );
});

bot.on('entityHurt', async (entity) => {
  // Fight back against whoever hits us.
  if (entity !== bot.entity) return;
  const attacker = bot.pvp.selectTarget();
  if (!attacker || bot.swordpvp.target) return;
  console.log(`[sword] retaliating against ${attacker.username ?? attacker.name}`);
  await bot.pvp.attack(attacker);
});

bot.on('spawn', async () => {
  if (!opponent) return;
  const target = bot.players[opponent]?.entity;
  if (!target) return console.log(`[sword] ${opponent} is not visible`);
  await bot.pvp.attack(target);
});

bot.on('stoppedAttacking', () => console.log('[sword] combat over'));
bot.on('kicked', (reason) => console.warn('[sword] kicked:', reason));
bot.on('error', (error) => console.error('[sword] error:', error.message));

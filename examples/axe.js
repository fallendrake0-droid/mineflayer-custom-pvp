'use strict';

/**
 * Axe play: shield breaking, cooldown discipline and knockback control.
 *
 *   node examples/axe.js <host> [port] [version] [opponent]
 *
 * Axes hit hard but slowly (0.8–1.0 attack speed), so this example waits for the full charge and
 * only swaps away from the axe when the opponent stops shielding.
 */

const mineflayer = require('mineflayer');
const customPVP = require('../lib');
const { pathfinder, Movements } = require('mineflayer-pathfinder');

const [host = 'localhost', portArg, versionArg, opponent] = process.argv.slice(2);
const bot = mineflayer.createBot({
  host,
  port: Number(portArg) || 25565,
  version: versionArg || false,
  username: process.env.MC_USERNAME || 'axe-bot',
  auth: process.env.MC_AUTH || 'offline',
});

bot.loadPlugin(pathfinder);
bot.loadPlugin(customPVP);

bot.once('spawn', () => {
  bot.pvp.updateConfig({
    combat: { aggression: 0.85, crits: true, strafe: true, targetSelection: 'threat' },
    weapons: { autoSwitch: true, preferShieldBreaker: true, switchCooldownTicks: 6 },
    defense: { retreatHealth: 6, useShield: false }, // keep both hands busy swinging
  });

  const moves = new Movements(bot);
  moves.allowFreeMotion = true;
  bot.pathfinder.setMovements(moves);

  bot.swordpvp.setOptions({
    shieldDisableConfig: { enabled: true, mode: 'single' },
    swingConfig: { mode: 'fullswing' },
    critConfig: { enabled: true, mode: 'hop' },
  });

  bot.swordpvp.weaponOfChoice = 'axe';
  console.log('[axe] ready:', bot.pvp.compat.summary());
  console.log('[axe] best melee weapon:', bot.pvp.weapons.getBestMelee()?.item.name ?? 'fists only');
});

bot.on('targetBlockingUpdate', (target, blocking) => {
  const name = target.username ?? target.name;
  console.log(`[axe] ${name} ${blocking ? 'raised' : 'lowered'} the shield`);
  if (blocking) {
    bot.swordpvp.changeWeaponState('axe'); // disable the shield
  } else {
    bot.swordpvp.changeWeaponState('sword'); // highest damage per second again
  }
});

bot.on('attackedTarget', (target) => {
  const cooldown = bot.swordpvp.getAttackCooldownTicks();
  const charge = bot.swordpvp.getAttackCharge();
  console.log(
    `[axe] swing at ${target.username ?? target.name} cooldown=${cooldown}t charge=${charge.toFixed(2)}`
  );
});

bot.once('spawn', async () => {
  const target = opponent ? bot.players[opponent]?.entity : null;
  if (target) await bot.pvp.attack(target);
});

bot.on('kicked', (reason) => console.warn('[axe] kicked:', reason));
bot.on('error', (error) => console.error('[axe] error:', error.message));

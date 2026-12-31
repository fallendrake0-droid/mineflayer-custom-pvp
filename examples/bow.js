'use strict';

/**
 * Ranged combat with real ballistics.
 *
 *   node examples/bow.js <host> [port] [version] [opponent]
 *
 * The bot keeps its distance, fully draws the bow (20 ticks) or loads the crossbow (25 ticks,
 * reduced by Quick Charge) and lets the shot planner compute the arc. It also demonstrates the
 * projectile maths that powers it.
 */

const mineflayer = require('mineflayer');
const customPVP = require('../lib');
const { pathfinder, Movements } = require('mineflayer-pathfinder');
const { getProjectilePhysics, solveShot } = require('../lib');

const [host = 'localhost', portArg, versionArg, opponent] = process.argv.slice(2);
const version = versionArg || false;

const bot = mineflayer.createBot({
  host,
  port: Number(portArg) || 25565,
  version,
  username: process.env.MC_USERNAME || 'bow-bot',
  auth: process.env.MC_AUTH || 'offline',
});

bot.loadPlugin(pathfinder);
bot.loadPlugin(customPVP);

bot.once('spawn', () => {
  bot.pvp.updateConfig({
    combat: { targetSelection: 'nearest', maxTargetDistance: 48 },
    weapons: { autoSwitch: true, rangedDistance: 10, minDurabilityFraction: 0.15 },
    defense: { retreatHealth: 12, disengageDistance: 60 },
    performance: { projectilePlanningInterval: 2 },
  });

  const moves = new Movements(bot);
  moves.allowFreeMotion = true;
  moves.allowSprinting = true;
  bot.pathfinder.setMovements(moves);

  bot.bowpvp.useOffhand = true; // draw from the off hand when arrows are there
  console.log('[bow] ready:', bot.pvp.compat.summary());

  // Show what the solver would do for a target 20 blocks away, 1.6 blocks below the eye.
  const physics = getProjectilePhysics('bow');
  const shot = solveShot(
    { x: 0, y: 65, z: 0 },
    { position: { x: 0, y: 61.8, z: -20 }, height: 1.8, width: 0.6 },
    physics
  );
  if (shot) {
    console.log(
      `[bow] sample shot: pitch ${((shot.pitch * 180) / Math.PI).toFixed(2)}°, ` +
        `yaw ${((shot.yaw * 180) / Math.PI).toFixed(2)}°, flight ${shot.ticks} ticks`
    );
  } else {
    console.log('[bow] sample shot: out of range for this weapon');
  }
});

bot.once('spawn', async () => {
  const target = opponent ? bot.players[opponent]?.entity : null;
  if (!target) return;
  const weapon = bot.pvp.weapons.getBestRanged()?.name ?? 'bow';
  console.log(`[bow] shooting at ${opponent} with ${weapon}`);
  await bot.pvp.attackRanged(target, weapon);
});

bot.on('entityHurt', async (entity) => {
  if (entity !== bot.entity || bot.bowpvp.target) return;
  const target = bot.pvp.selectTarget();
  if (!target) return;
  const distance = bot.entity.position.distanceTo(target.position);
  // Too close to shoot: fall back to melee until there is room again.
  if (distance < 4) await bot.pvp.attack(target);
  else await bot.pvp.attackRanged(target);
});

bot.on('stoppedAttacking', () => console.log('[bow] combat over'));
bot.on('kicked', (reason) => console.warn('[bow] kicked:', reason));
bot.on('error', (error) => console.error('[bow] error:', error.message));

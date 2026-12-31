'use strict';

/**
 * Defensive behaviour: retreating at low health, eating, disengaging and holding a shield.
 *
 *   node examples/defensive.js <host> [port] [version]
 *
 * The bot only fights when it is healthy, runs away from players that out-gear it, heals when the
 * area is clear and gives up a chase that leads nowhere.
 */

const mineflayer = require('mineflayer');
const customPVP = require('../lib');
const { pathfinder, Movements, goals } = require('mineflayer-pathfinder');

const [host = 'localhost', portArg, versionArg] = process.argv.slice(2);
const bot = mineflayer.createBot({
  host,
  port: Number(portArg) || 25565,
  version: versionArg || false,
  username: process.env.MC_USERNAME || 'defensive-bot',
  auth: process.env.MC_AUTH || 'offline',
});

bot.loadPlugin(pathfinder);
bot.loadPlugin(customPVP);

bot.once('spawn', () => {
  bot.pvp.updateConfig({
    combat: {
      aggression: 0.25, // never chase far, keep the spacing comfortable
      targetSelection: 'threat',
      maxTargetDistance: 20,
      crits: false,
    },
    weapons: { autoSwitch: true, minDurabilityFraction: 0.25 },
    defense: {
      enabled: true,
      retreatHealth: 14, // high threshold: this bot is a survivor, not a duellist
      eatBelowFood: 18,
      useShield: true,
      disengageDistance: 12,
    },
    performance: { maxPathfinderCallsPerSecond: 2 },
  });

  const moves = new Movements(bot);
  moves.allowFreeMotion = true;
  moves.allowParkour = true;
  moves.allowSprinting = true;
  bot.pathfinder.setMovements(moves);
  console.log('[defense] ready:', bot.pvp.compat.summary());
});

// React to the same decisions the melee controller makes internally.
bot.on('physicsTick', () => {
  if (bot.tickCounter === undefined) bot.tickCounter = 0;
  if (bot.tickCounter++ % 10 !== 0) return; // sample, do not spam the CPU

  const target = bot.swordpvp.target ?? bot.pvp.selectTarget();
  if (!target) return;

  const health = bot.health;
  const armor = bot.pvp.defense.getArmorPoints(bot);
  const distance = bot.entity.position.distanceTo(target.position);

  const action = bot.pvp.defense.decide({
    health,
    food: bot.food,
    armor,
    targetDistance: distance,
    targetDps: 10, // unknown; use a pessimistic estimate
    hasFood: bot.pvp.defense.hasFood(bot),
    hasShield: bot.swordpvp.shieldEquipped(),
    shieldRaised: bot.pvp.compat.isOffHandActive(bot.entity),
    inDangerousTerrain: false,
    ticksSinceHurt: bot.swordpvp.ticksSinceLastHurt,
  });

  if (action === 'retreat' || action === 'escape_terrain') {
    console.log(`[defense] retreating at ${health.toFixed(1)} hp (armour ${armor})`);
    bot.pvp.stop();
    bot.pathfinder.setGoal(new goals.GoalInvert(new goals.GoalFollow(target, 8)), true);
  } else if (action === 'disengage') {
    console.log(`[defense] disengaging, target is ${distance.toFixed(1)} blocks away`);
    bot.pvp.stop();
    bot.pathfinder.setGoal(null);
  } else if (action === 'eat') {
    console.log(`[defense] eating, food is ${bot.food}`);
    const food = bot.pvp.defense.findFood(bot);
    if (food) bot.equip(food, 'hand').then(() => bot.consume()).catch(() => {});
  }
});

bot.on('health', () => {
  console.log(`[defense] health ${bot.health.toFixed(1)} / food ${bot.food} / armour ${bot.pvp.defense.getArmorPoints(bot)}`);
});

bot.on('entityHurt', async (entity) => {
  if (entity !== bot.entity) return;
  const attacker = bot.pvp.selectTarget();
  if (!attacker) return;
  if (bot.health > 16) await bot.pvp.attack(attacker);
  else console.log('[defense] hurt but too weak to fight back');
});

bot.on('kicked', (reason) => console.warn('[defense] kicked:', reason));
bot.on('error', (error) => console.error('[defense] error:', error.message));

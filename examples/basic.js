'use strict';

/**
 * Basic example: load the plugin and drive combat from chat commands.
 *
 *   node examples/basic.js <host> [port] [version]
 *
 * In game, say:
 *   sword <player>   -> melee combat
 *   bow <player>     -> ranged combat
 *   stop             -> stop everything
 *   status           -> print the compatibility report and current config
 *   config <json>    -> e.g. config {"combat":{"aggression":0.9}}
 */

const mineflayer = require('mineflayer');
const customPVP = require('../lib'); // `require()` returns the plugin function
const { pathfinder, Movements } = require('mineflayer-pathfinder');

const host = process.argv[2] || 'localhost';
const port = Number(process.argv[3]) || 25565;
const version = process.argv[4] || false;

const bot = mineflayer.createBot({
  host,
  port,
  version,
  username: process.env.MC_USERNAME || 'custom-pvp-bot',
  auth: process.env.MC_AUTH || 'offline',
});

bot.loadPlugin(pathfinder);
bot.loadPlugin(customPVP);

bot.once('spawn', () => {
  bot.pvp.updateConfig({ combat: { aggression: 0.7 } });

  const moves = new Movements(bot);
  moves.allowFreeMotion = true;
  moves.allowParkour = true;
  moves.allowSprinting = true;
  bot.pathfinder.setMovements(moves);

  console.log(`[pvp] connected to ${host}:${port} as ${bot.username} (Minecraft ${bot.version})`);
  console.log(`[pvp] ${bot.pvp.compat.summary()}`);
});

bot.on('pvpCompatibility', (report) => {
  if (report.warnings.length > 0) {
    for (const warning of report.warnings) console.warn(`[pvp] warning: ${warning}`);
  }
});

bot.on('chat', async (username, message) => {
  if (username === bot.username) return;
  const [command, ...rest] = message.trim().split(' ');
  const argument = rest.join(' ');

  try {
    switch (command) {
      case 'sword': {
        const target = findPlayer(argument);
        if (!target) return bot.chat('target not found');
        await bot.pvp.attack(target);
        bot.chat(`engaging ${target.username ?? target.name} in melee`);
        break;
      }
      case 'bow': {
        const target = findPlayer(argument);
        if (!target) return bot.chat('target not found');
        await bot.pvp.attackRanged(target, 'bow');
        bot.chat(`shooting at ${target.username ?? target.name}`);
        break;
      }
      case 'engage': {
        const target = findPlayer(argument);
        if (!target) return bot.chat('target not found');
        await bot.pvp.engage(target);
        bot.chat(`engaging ${target.username ?? target.name} (${bot.pvp.chooseStyle(target)})`);
        break;
      }
      case 'stop':
        bot.pvp.stop();
        bot.chat('stopped');
        break;
      case 'status':
        bot.chat(bot.pvp.compat.summary());
        console.log(JSON.stringify(bot.pvp.config, null, 2));
        break;
      case 'config':
        try {
          bot.pvp.updateConfig(JSON.parse(argument));
          bot.chat('config updated');
        } catch (error) {
          bot.chat(`config rejected: ${error.message}`);
        }
        break;
      default:
        break;
    }
  } catch (error) {
    console.error('[pvp] command failed:', error);
    bot.chat(`error: ${error.message}`);
  }
});

function findPlayer(name) {
  if (!name) {
    // No name given: let the controller pick the best target.
    return bot.pvp.selectTarget();
  }
  const player = bot.players[name];
  return player && player.entity ? player.entity : null;
}

bot.on('kicked', (reason) => console.warn('[pvp] kicked:', reason));
bot.on('error', (error) => console.error('[pvp] error:', error.message));
bot.on('end', (reason) => console.log('[pvp] disconnected:', reason));

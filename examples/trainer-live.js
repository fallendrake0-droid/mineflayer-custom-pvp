#!/usr/bin/env node
/**
 * Live training against a real server.
 *
 *   node examples/trainer-live.js <host> <botUsername> <yourIgn> [port] [version]
 *
 * The bot logs in offline-mode by default (LAN/dev servers). For online-mode servers pass
 * `--auth microsoft` after the positional arguments; mineflayer will prompt for the device code.
 */
const mineflayer = require('mineflayer');
const { PvpTrainer, createLiveTraining, listDrills } = require('..');

const [host = 'localhost', botName = 'TrainerBot', student = 'Player', port = '25565', version = '1.21.4'] =
  process.argv.slice(2);

if (!listDrills().length) {
  console.error('No drills available — did the build run?');
  process.exit(1);
}

const bot = mineflayer.createBot({
  host,
  port: Number(port),
  username: botName,
  version: version === 'auto' ? undefined : version,
  auth: process.argv.includes('--auth') ? 'microsoft' : 'offline',
});

const setup = createLiveTraining(bot, { student, profileId: 'intermediate' });
const trainer = new PvpTrainer({
  trainer: setup.trainer,
  student: setup.student,
  opponent: setup.opponent,
  onFinish: (result) => {
    console.log(`\n[${result.drillId}] ${result.status} score ${result.score.toFixed(1)}`);
    console.log(`  hits ${result.metrics.hits}/${result.metrics.attempts} · damage ${result.metrics.damageDealt} dealt / ${result.metrics.damageTaken} taken`);
    for (const note of result.notes) console.log(`  note: ${note}`);
  },
});

bot.once('spawn', () => {
  console.log(`[trainer] ${bot.username} online; sparring with ${student}`);
  const recommendation = trainer.dashboard().recommendations[0];
  console.log(`[trainer] starting ${recommendation.drillId}: ${recommendation.reason}`);
  trainer.start({ drillId: recommendation.drillId, difficulty: 2, durationTicks: 20 * 60 });
  bot.chat(`Training started: ${recommendation.drillId}. Type "!stop" in chat to end it.`);
});

bot.on('chat', (username, message) => {
  if (username !== student) return;
  if (message.trim() === '!stop') {
    trainer.stop('player requested');
    bot.chat('Session saved. Nice work.');
  }
});

bot.on('end', () => setup.detach());
bot.on('error', (error) => console.error('[trainer] error:', error.message));

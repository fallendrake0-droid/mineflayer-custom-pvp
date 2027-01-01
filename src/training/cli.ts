#!/usr/bin/env node
import { TrainingStore } from './storage';
import { PvpTrainer } from './trainer';
import { TrainingDashboard } from './server';
import { createLiveTraining } from './realbot';
import { listDrills } from './drills';
import { DIFFICULTY_LABELS, clampDifficulty } from './types';
import { connect } from 'node:net';
import { WorldControl, mineflayerWorldSink } from './world';
import { KitRegistry, defaultKits } from '../kits/registry';

interface ParsedArgs {
  command: string;
  flags: Record<string, string | boolean>;
}

function parseArgs(argv: string[]): ParsedArgs {
  const [command = 'dashboard', ...rest] = argv;
  const flags: Record<string, string | boolean> = {};
  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = rest[index + 1];
    if (next && !next.startsWith('--')) {
      flags[key] = next;
      index += 1;
    } else {
      flags[key] = true;
    }
  }
  return { command, flags };
}

function num(value: string | boolean | undefined, fallback: number): number {
  if (typeof value !== 'string') return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function str(value: string | boolean | undefined): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

async function runDashboard(flags: Record<string, string | boolean>): Promise<void> {
  const store = new TrainingStore({ file: str(flags.store) });
  const kitsPath = str(flags.kits);
  const kits = kitsPath ? new KitRegistry({ file: kitsPath }) : undefined;
  const trainer = new PvpTrainer({ store, kits });
  const dashboard = new TrainingDashboard({
    trainer,
    port: num(flags.port, 8699),
    host: str(flags.host) ?? '0.0.0.0',
    tickMs: num(flags.tick, 50),
    configPath: kitsPath,
  });
  const { url } = await dashboard.start();
  const overview = trainer.overview();
  console.log('Minecraft PvP Skills Trainer');
  console.log(`  dashboard : ${url}`);
  console.log(`  storage   : ${store.file}`);
  console.log(`  progress  : level ${overview.level.level}, ${overview.sessions} sessions, ${overview.totalMinutes} min trained`);
  console.log(`  mode      : sandbox (simulated learner). Use "live" for a real server.`);
  console.log(`  kit config: ${dashboard.configPath} (edit at ${url}/config)`);
  const shutdown = async (): Promise<void> => {
    await dashboard.stop();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

/**
 * Cheap TCP pre-flight. Singleplayer LAN ports change every time the world is opened, so a mistyped
 * port is the most common live-mode failure; probing first turns a raw ECONNREFUSED stack into a
 * message that says what to do.
 */
function probe(host: string, port: number, timeoutMs = 3000): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host, port });
    const done = (ok: boolean): void => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
}

function isLocalHost(host: string): boolean {
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
}

async function runLive(flags: Record<string, string | boolean>): Promise<void> {
  const host = str(flags.host) ?? 'localhost';
  const port = num(flags.port, 25565);
  const username = str(flags.username);
  const student = str(flags.student);
  const version = str(flags.version);
  if (!username || !student) {
    console.error('live mode needs --username <bot account> and --student <player to train>');
    process.exitCode = 1;
    return;
  }
  if (!(await probe(host, port))) {
    console.error(`[trainer] nothing is listening on ${host}:${port}`);
    if (isLocalHost(host)) {
      console.error('  singleplayer: press Esc → "Open to LAN" (tick Allow Cheats), then use the port');
      console.error('  printed in chat, e.g.  --host 127.0.0.1 --port 51234 --auth offline --version 26.1');
      console.error('  also turn off Options → "Pause on lost focus", or the world stops ticking');
      console.error('  while you look at the dashboard.');
    } else {
      console.error(`  check the server address/port and that it accepts connections from this machine.`);
    }
    process.exitCode = 1;
    return;
  }
  // Loaded lazily so the sandbox dashboard never needs a Minecraft connection.
  const mineflayer = await import('mineflayer');
  const bot = mineflayer.createBot({
    host,
    port,
    username,
    auth: (str(flags.auth) as 'offline' | 'microsoft' | undefined) ?? 'offline',
    version: version && version !== 'auto' ? version : undefined,
  });
  const liveKits = str(flags.kits) ? new KitRegistry({ file: str(flags.kits)! }) : undefined;
  const setup = createLiveTraining(bot, {
    student,
    profileId: str(flags.profile) ?? 'intermediate',
    kitId: str(flags.kit) ?? undefined,
    personality: str(flags.personality) ?? undefined,
    kitDifficulty: str(flags.kitDifficulty) ?? undefined,
    kits: liveKits,
  });
  // The bot doubles as the world-command sink: it must be operator for /function to be accepted.
  // `--no-world` detaches it (useful on servers where the bot has no permissions).
  const world =
    flags['no-world'] === true
      ? undefined
      : new WorldControl(mineflayerWorldSink(bot as unknown as { chat: (message: string) => void }, `mineflayer ${username} @ ${host}:${port}`));
  const store = new TrainingStore({ file: str(flags.store) });
  const trainer = new PvpTrainer({
    store,
    trainer: setup.trainer,
    student: setup.student,
    opponent: setup.opponent,
    capabilities: {
      melee: true,
      shields: true,
      attackCooldown: true,
      projectiles: true,
      arrows: true,
      minecart: flags.minecart === true,
      vehicle: flags.minecart === true,
      waterBucket: flags.terrain === true,
      blocks: true,
      food: true,
      // Potions and buffs work on a real server; elytra steering is gated off (see docs/KITS.md).
      potions: true,
      elytra: false,
      opponent: true,
    },
    world,
    kits: liveKits,
    stageArena: flags.stage === true,
    kitId: str(flags.kit) ?? undefined,
    personality: str(flags.personality) ?? undefined,
    kitDifficulty: str(flags.kitDifficulty) ?? undefined,
    onFinish: (result) => {
      console.log(
        `[${result.drillId}] ${result.status} score ${result.score.toFixed(1)} ` +
          `attempts=${result.metrics.attempts} hits=${result.metrics.hits} ` +
          `dmg=${result.metrics.damageDealt}/${result.metrics.damageTaken}`
      );
    },
  });

  bot.once('spawn', () => {
    console.log(`[trainer] spawned as ${bot.username}; training ${student}`);
    const recommendation = trainer.dashboard().recommendations[0];
    const difficulty = clampDifficulty(num(flags.difficulty, store.data.settings.difficulty));
    console.log(`[trainer] starting ${recommendation.drillId} at ${DIFFICULTY_LABELS[difficulty]}`);
    trainer.start({ drillId: recommendation.drillId, difficulty });
  });
  bot.on('end', () => {
    setup.detach();
    console.log('[trainer] disconnected');
  });
  bot.on('error', (error: Error) => console.error('[trainer] bot error:', error.message));
  bot.on('kicked', (reason: unknown) => console.error('[trainer] kicked:', JSON.stringify(reason)));

  if (flags.dashboard === true) {
    const dashboard = new TrainingDashboard({
      trainer,
      port: num(flags.dashPort, 8699),
      autoTick: false,
      configPath: str(flags.kits),
    });
    const { url } = await dashboard.start();
    console.log(`[trainer] dashboard: ${url}`);
  }
}

function printDrills(): void {
  for (const drill of listDrills()) {
    console.log(`${drill.id.padEnd(12)} ${drill.category.padEnd(10)} ${drill.modes?.join('/') ?? 'default'}`);
    console.log(`             ${drill.description}`);
  }
}

function printKits(): void {
  const registry = defaultKits();
  console.log(`Kit catalogue (${registry.list().length} kits, source: ${registry.source})`);
  for (const kit of registry.summary()) {
    const stars = '★★★★★'.slice(0, kit.difficulty) + '☆☆☆☆☆'.slice(0, 5 - kit.difficulty);
    console.log(`${kit.id.padEnd(16)} ${stars}  ${kit.category}`);
    console.log(`  ${kit.description}`);
    console.log(`  armour: ${kit.armour.join('; ') || 'none'}`);
    console.log(`  offhand: ${kit.offhand ?? '—'}`);
    console.log(`  hotbar: ${kit.hotbar.join(' | ') || '—'}`);
    console.log(`  arenas: ${kit.arenas.join(', ') || 'none'} · drills: ${kit.drills.join(', ') || 'none'}`);
    if (kit.limitations) console.log(`  limitation: ${kit.limitations}`);
  }
  const problems = registry.problems();
  if (problems.length) {
    console.log('');
    console.log(`${problems.length} kit problem(s):`);
    for (const issue of problems) console.log(`  [${issue.severity}] ${issue.kitId}: ${issue.message}`);
  }
}

function printSummary(flags: Record<string, string | boolean>): void {
  const store = new TrainingStore({ file: str(flags.store) });
  const trainer = new PvpTrainer({ store });
  const overview = trainer.overview();
  console.log(`Level ${overview.level.level} (${overview.level.xp}/${overview.level.xpForNext} xp, total ${overview.level.totalXp})`);
  console.log(`Sessions: ${overview.sessions} · minutes trained: ${overview.totalMinutes} · streak ${overview.streak.current}/${overview.streak.best}`);
  for (const skill of overview.skills) {
    console.log(`  ${skill.label.padEnd(16)} avg ${skill.average.toFixed(1).padStart(5)}  best ${skill.best.toFixed(0)}  ${skill.sessions} sessions`);
  }
  const recommendations = trainer.dashboard().recommendations;
  console.log('Next up:');
  for (const item of recommendations) console.log(`  - ${item.drillId} (${item.reason})`);
}

/** Entry point used by `npm run trainer` and `node lib/training/cli.js`. */
export async function main(argv: string[] = process.argv.slice(2)): Promise<void> {
  const { command, flags } = parseArgs(argv);
  switch (command) {
    case 'dashboard':
      await runDashboard(flags);
      break;
    case 'live':
      await runLive(flags);
      break;
    case 'drills':
      printDrills();
      break;
    case 'kits':
      printKits();
      break;
    case 'summary':
      printSummary(flags);
      break;
    case 'help':
    case '--help':
      console.log('Commands:');
      console.log('  dashboard [--port 8699] [--host 0.0.0.0] [--store file] [--tick 50] [--kits kits.json]');
      console.log('  live --username <bot> --student <player> [--host 127.0.0.1] [--port 25565]');
      console.log('       [--auth offline|microsoft] [--version 26.1] [--profile intermediate] [--difficulty 1-5]');
      console.log('       [--minecart] [--terrain] [--stage] [--no-world] [--dashboard] [--dashPort 8699]');
      console.log('       [--kit netheriteMace] [--personality aggressive] [--kitDifficulty expert] [--kits kits.json]');
      console.log('  kits                       list every kit, its loadout and its limitations');
      console.log('  drills | summary [--store file]');
      console.log('');
      console.log('--stage    before each live session: teleport the student into the matching arena,');
      console.log('           reset it and hand out its kit (needs an operator bot on the map server)');
      console.log('--no-world detach the world bridge entirely (no chat commands are sent)');
      console.log('--kit      kit the bot fights with (see: kits); --personality and --kitDifficulty pick');
      console.log('           the bot\'s style and timing; neither changes damage or gear');
      console.log('');
      console.log('Singleplayer world (Open to LAN, Allow Cheats):');
      console.log('  node lib/training/cli.js live --host 127.0.0.1 --port <LAN port> --username TrainerBot \\');
      console.log('       --student YourIGN --auth offline --version 26.1 --dashboard');
      break;
    default:
      console.error(`Unknown command "${command}"`);
      process.exitCode = 1;
  }
}

if (require.main === module) {
  main().catch((error: Error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

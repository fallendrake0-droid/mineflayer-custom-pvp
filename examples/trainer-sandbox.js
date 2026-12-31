#!/usr/bin/env node
/**
 * Offline PvP training session.
 *
 * Runs the sandbox arena (no Minecraft server) with a simulated learner, prints the live numbers and
 * saves the result to the training store. Useful to see how the drills behave before connecting.
 *
 *   node examples/trainer-sandbox.js [drillId] [difficulty]
 */
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { PvpTrainer, TrainingStore, listDrills } = require('..');

const drillId = process.argv[2] ?? 'combo';
const difficulty = Number(process.argv[3] ?? 3);

if (!listDrills().some((drill) => drill.id === drillId)) {
  console.error(`Unknown drill "${drillId}". Try: ${listDrills().map((drill) => drill.id).join(', ')}`);
  process.exit(1);
}

// Keep demo runs out of the real profile.
const store = new TrainingStore({ file: join(tmpdir(), 'pvp-trainer-example.json') });
const trainer = new PvpTrainer({ sandbox: { seed: 42 }, store });
const session = trainer.start({ drillId, difficulty, durationTicks: 600 });
console.log(`Started ${session.drillName} (${session.mode}) at difficulty ${session.difficulty}`);

const timer = setInterval(() => {
  trainer.tick();
  const active = trainer.current;
  if (active && active.elapsedTicks % 100 === 0) {
    const metrics = active.snapshot.metrics;
    console.log(
      `  t=${active.elapsedTicks} score=${active.snapshot.score.toFixed(1)} ` +
        `attempts=${metrics.attempts} hits=${metrics.hits} accuracy=${(metrics.accuracy * 100).toFixed(0)}%`
    );
  }
  if (!active) {
    clearInterval(timer);
    const result = trainer.last;
    if (!result) return;
    console.log(`\n${result.drillName}: ${result.status}, score ${result.score.toFixed(1)}`);
    console.log(`  hits/attempts: ${result.metrics.hits}/${result.metrics.attempts}`);
    console.log(`  damage dealt/taken: ${result.metrics.damageDealt}/${result.metrics.damageTaken}`);
    console.log(`  extras: ${JSON.stringify(result.metrics.extra)}`);
    for (const note of result.notes) console.log(`  note: ${note}`);
    const overview = trainer.overview();
    console.log(`\nLevel ${overview.level.level} · ${overview.sessions} sessions · ${overview.totalMinutes} min`);
    process.exit(0);
  }
}, 50);

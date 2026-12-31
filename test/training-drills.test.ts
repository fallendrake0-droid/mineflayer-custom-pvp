import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DrillRunner } from '../src/training/engine';
import { SandboxArena } from '../src/training/sandbox';
import { createDrill, listDrills, findDrillMetadata, drillsByCategory, coveredSkills } from '../src/training/drills';
import { SessionResult } from '../src/training/types';

const CAPABILITIES = {
  melee: true,
  shields: true,
  attackCooldown: true,
  projectiles: true,
  arrows: true,
  minecart: false,
  vehicle: false,
  waterBucket: false,
  blocks: false,
  food: true,
  opponent: true,
};

function run(drillId: string, ticks = 400, options: { mode?: string; capabilities?: typeof CAPABILITIES; seed?: number } = {}): SessionResult {
  const arena = new SandboxArena({ seed: options.seed ?? 7 });
  const drill = createDrill(drillId);
  const runner = new DrillRunner({
    trainer: arena,
    student: arena.student,
    opponent: arena.opponent,
    drill,
    config: { durationTicks: ticks, options: options.mode ? { mode: options.mode } : undefined },
    difficulty: 3,
    simulated: true,
    capabilities: options.capabilities ?? CAPABILITIES,
  });
  runner.start();
  for (let tick = 0; tick < ticks + 20; tick += 1) {
    arena.tickWorld();
    if (runner.finished) break;
  }
  return runner.stop('test');
}

describe('drill registry', () => {
  it('exposes every drill with unique ids and metadata', () => {
    const drills = listDrills();
    const ids = drills.map((drill) => drill.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.ok(drills.length >= 13);
    for (const drill of drills) {
      assert.ok(drill.name.length > 0);
      assert.ok(drill.description.length > 10);
      assert.ok(drill.focus.length > 0);
      assert.ok(drill.defaultDurationTicks >= 100);
      assert.ok(drill.referenceScore > 0 && drill.referenceScore <= 100);
      if (drill.modes) assert.ok(drill.defaultMode && drill.modes.includes(drill.defaultMode));
    }
    assert.ok(coveredSkills().length >= 10);
    assert.ok(drillsByCategory().defense.length >= 2);
    assert.equal(findDrillMetadata('aim')?.category, 'aim');
    assert.equal(findDrillMetadata('nope'), undefined);
    assert.throws(() => createDrill('nope'), /Unknown drill/);
  });
});

describe('drills in the sandbox', () => {
  const ticked = ['aim', 'shield', 'shieldBreak', 'combo', 'spacing', 'movement', 'reaction', 'hotbar', 'decision', 'crits'];

  for (const drillId of ticked) {
    it(`${drillId}: runs, scores in range and reports real observations`, () => {
      const result = run(drillId, 400);
      assert.equal(result.status, 'completed');
      assert.ok(result.score >= 0 && result.score <= 100);
      assert.equal(result.drillId, drillId);
      assert.equal(result.simulated, true);
      assert.ok(result.metrics.durationTicks > 300);
      assert.ok(result.notes.length > 0, 'every session explains what it measured');
    });
  }

  it('aim drill reports tracking statistics', () => {
    const result = run('aim', 300, { mode: 'tracking' });
    assert.ok(result.metrics.tracking.samples > 100);
    assert.ok(result.metrics.tracking.ratio >= 0 && result.metrics.tracking.ratio <= 1);
    assert.ok(result.metrics.tracking.meanErrorDeg >= 0);
  });

  it('shield drill counts blocks and failed blocks', () => {
    const result = run('shield', 500);
    const blocks = result.metrics.extra.blocks ?? 0;
    const failed = result.metrics.extra.failedBlocks ?? 0;
    assert.ok(blocks + failed > 3, 'the trainer must actually attack');
    assert.equal(result.metrics.extra.damageTaken !== undefined, true);
  });

  it('spacing drill classifies distance against reach', () => {
    const result = run('spacing', 300);
    const samples = result.metrics.extra.samples ?? 0;
    assert.ok(samples > 200);
    const within =
      (result.metrics.extra.optimalTicks ?? 0) + (result.metrics.extra.tooCloseTicks ?? 0) + (result.metrics.extra.tooFarTicks ?? 0);
    assert.equal(within, samples);
  });

  it('combo drill records chains and breaks from real hits', () => {
    const result = run('combo', 500);
    assert.ok(result.metrics.hits > 0, 'the student must land hits for a combo drill to mean anything');
    assert.ok((result.metrics.extra.bestChain ?? 0) >= 1);
  });

  it('hotbar drill measures swap latency from equipment changes', () => {
    const result = run('hotbar', 400);
    assert.ok((result.metrics.extra.prompts ?? 0) > 3);
    assert.ok((result.metrics.extra.answered ?? 0) > 0);
    assert.ok((result.metrics.extra.avgSwitchTicks ?? 0) > 0);
  });

  it('projectile drill tracks real arrows', () => {
    const result = run('projectile', 400, { mode: 'dodge' });
    assert.ok((result.metrics.extra.arrowsFired ?? 0) > 0, 'the trainer must actually shoot');
    assert.ok((result.metrics.extra.distanceMoved ?? 0) > 0);
  });

  it('skips cart and clutch with an explanation instead of faking numbers', () => {
    for (const drillId of ['cart', 'clutch']) {
      const result = run(drillId, 100);
      assert.equal(result.status, 'skipped');
      assert.equal(result.score, 0);
      assert.ok(result.notes.some((note) => /minecart|terrain/.test(note)));
    }
  });

  it('projectile aim mode refuses to run without a real server', () => {
    const result = run('projectile', 100, { mode: 'aim' });
    assert.equal(result.status, 'skipped');
    assert.ok(result.notes.some((note) => /real server/.test(note)));
  });

  it('decision drill evaluates timed scenarios', () => {
    const result = run('decision', 600);
    assert.ok((result.metrics.extra.decisions ?? 0) > 2);
    const decisions = result.metrics.extra.decisions ?? 0;
    const correct = result.metrics.extra.correctDecisions ?? 0;
    assert.ok(correct <= decisions);
  });

  it('crit drill states the remote-crit limitation in its notes', () => {
    const result = run('crits', 200);
    assert.ok(result.notes.some((note) => /crit/i.test(note)));
  });

  it('stops at the attempt limit when asked', () => {
    const arena = new SandboxArena({ seed: 5 });
    const runner = new DrillRunner({
      trainer: arena,
      student: arena.student,
      opponent: arena.opponent,
      drill: createDrill('combo'),
      config: { durationTicks: 4000, maxAttempts: 3 },
      capabilities: CAPABILITIES,
      simulated: true,
    });
    runner.start();
    for (let tick = 0; tick < 2000 && !runner.finished; tick += 1) arena.tickWorld();
    const result = runner.stop('test');
    assert.equal(result.status, 'completed');
    assert.ok(result.notes.some((note) => /attempt limit/.test(note)));
  });
});

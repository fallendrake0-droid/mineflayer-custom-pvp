import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DrillRunner } from '../src/training/engine';
import { SandboxArena } from '../src/training/sandbox';
import { createDrill, findDrillMetadata } from '../src/training/drills';
import { OpponentHandle } from '../src/training/drill';
import { SessionResult } from '../src/training/types';

/** Aim drill: modes, acquisition metric and the live-mode teleport guard. */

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

interface RunOptions {
  mode?: string;
  ticks?: number;
  simulated?: boolean;
  seed?: number;
}

function runAim(options: RunOptions = {}): { result: SessionResult; teleports: number; notes: string[] } {
  const ticks = options.ticks ?? 600;
  const arena = new SandboxArena({ seed: options.seed ?? 11 });
  const teleports: { count: number } = { count: 0 };
  const baseOpponent = arena.opponent;
  const opponent: OpponentHandle = {
    profileId: baseOpponent.profileId,
    get entity() {
      return baseOpponent.entity;
    },
    supportsTeleport: baseOpponent.supportsTeleport,
    setDirective: (directive) => baseOpponent.setDirective(directive),
    reset: () => baseOpponent.reset(),
    teleport: (position) => {
      teleports.count += 1;
      baseOpponent.teleport?.(position);
    },
    isBlocking: () => baseOpponent.isBlocking?.() ?? false,
  };
  const drill = createDrill('aim');
  const runner = new DrillRunner({
    trainer: arena,
    student: arena.student,
    opponent,
    drill,
    config: { durationTicks: ticks, options: options.mode ? { mode: options.mode } : undefined },
    difficulty: 3,
    simulated: options.simulated ?? true,
    capabilities: CAPABILITIES,
  });
  runner.start();
  for (let tick = 0; tick < ticks + 20; tick += 1) {
    arena.tickWorld();
    if (runner.finished) break;
  }
  const result = runner.stop('test');
  return { result, teleports: teleports.count, notes: result.notes };
}

describe('aim drill: target modes', () => {
  it('advertises every mode including vertical and sequence tracking', () => {
    const metadata = findDrillMetadata('aim')!;
    assert.ok(metadata.modes);
    for (const mode of ['flick', 'tracking', 'reactive', 'close', 'long', 'strafe', 'jump', 'sequence']) {
      assert.ok(metadata.modes!.includes(mode), `missing mode ${mode}`);
    }
    assert.ok(metadata.modes!.includes(metadata.defaultMode!));
  });

  for (const mode of ['tracking', 'flick', 'jump', 'sequence']) {
    it(`${mode}: runs and reports distance and acquisition numbers`, () => {
      const { result } = runAim({ mode, ticks: 700 });
      assert.ok(result.score >= 0 && result.score <= 100, `score ${result.score}`);
      assert.equal(result.drillId, 'aim');
      assert.ok(result.metrics.tracking.samples > 0, 'tracking samples come from real aim measurements');
      assert.ok((result.metrics.extra.avgDistance ?? 0) > 0, 'average distance is measured, not assumed');
      assert.ok(result.metrics.extra.avgDistance! < 12, 'the sparring partner stays in a sane range');
      // Acquisition only exists when the crosshair actually left the target.
      if ((result.metrics.extra.acquisitionSamples ?? 0) > 0) {
        assert.ok((result.metrics.extra.acquisitionMs ?? 0) > 0);
        assert.ok(result.metrics.extra.acquisitionMs! <= 2000, 'acquisition windows longer than 2 s are not recorded');
      }
      assert.ok(result.notes.some((note) => note.includes('mode=')), 'the drill records the mode it ran');
    });
  }

  it('sequence mode walks a deterministic anchor ring instead of random jumps', () => {
    const first = runAim({ mode: 'sequence', ticks: 400, seed: 3 });
    const second = runAim({ mode: 'sequence', ticks: 400, seed: 3 });
    assert.ok(first.teleports > 0, 'the sandbox moves the target between anchors');
    assert.equal(first.teleports, second.teleports, 'the anchor count does not depend on chance');
  });

  it('never teleports a live sparring partner', () => {
    const sandbox = runAim({ mode: 'flick', ticks: 400 });
    assert.ok(sandbox.teleports > 0, 'the sandbox repositions the target');
    const live = runAim({ mode: 'flick', ticks: 400, simulated: false });
    assert.equal(live.teleports, 0, 'live opponents must move with their own legs');
    assert.ok(
      live.notes.some((note) => note.includes('repositioning skipped')),
      'the drill explains why it did not reposition'
    );
  });
});

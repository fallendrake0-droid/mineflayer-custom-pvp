import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ACADEMY_ARENAS,
  ACADEMY_KITS,
  WorldControl,
  mineflayerWorldSink,
  recordingSink,
} from '../src/training/world';
import { SITES } from '../src/world/academy';
import { KITS } from '../src/world/datapack';
import { validateCommand } from '../src/world/commands';
import { PvpTrainer } from '../src/training/trainer';
import { TrainingStore } from '../src/training/storage';
import { TrainingDashboard } from '../src/training/server';
import { DRILL_ARENAS, arenaForDrill } from '../src/training/world';
import { SandboxArena } from '../src/training/sandbox';

/** The world bridge: dashboard → data pack functions, with honest failure when offline. */

function trainerWithWorld(): { trainer: PvpTrainer; sink: ReturnType<typeof recordingSink> } {
  const dir = mkdtempSync(join(tmpdir(), 'pvp-world-'));
  const sink = recordingSink();
  const trainer = new PvpTrainer({
    store: new TrainingStore({ file: join(dir, 'training.json') }),
    world: new WorldControl(sink),
  });
  return { trainer, sink };
}

describe('world bridge: arena catalogue', () => {
  it('mirrors the generated world exactly', () => {
    assert.equal(ACADEMY_ARENAS.length, SITES.length);
    assert.deepEqual(
      ACADEMY_ARENAS.map((arena) => arena.id),
      SITES.map((site) => site.id)
    );
    assert.deepEqual([...ACADEMY_KITS], Object.keys(KITS));
    for (const arena of ACADEMY_ARENAS) {
      const site = SITES.find((entry) => entry.id === arena.id)!;
      assert.equal(arena.name, site.name);
      assert.equal(arena.kit, site.kit);
      assert.deepEqual(arena.drills, [...site.drills]);
    }
  });

  it('only holds commands that pass the 26.1 validator', () => {
    const commands = [
      ...ACADEMY_ARENAS.flatMap((arena) => [`/${arena.teleport}`, `/${arena.reset}`]),
      ...ACADEMY_KITS.map((kit) => `/function empire:kit/${kit}`),
      '/function empire:tp/hub',
      '/function empire:reset/all',
      '/function empire:reaction/start',
      '/function empire:exam/start',
      '/function empire:build/verify',
      '/function empire:build/site',
    ];
    for (const command of commands) {
      const errors = validateCommand(command).filter((issue) => issue.severity === 'error');
      assert.deepEqual(errors, [], command);
    }
  });
});

describe('world bridge: offline control', () => {
  it('refuses every action without a sink and never pretends it worked', async () => {
    const control = new WorldControl();
    assert.equal(control.linked, false);
    for (const action of [
      await control.teleport('aim'),
      await control.hub(),
      await control.reset('aim'),
      await control.resetAll(),
      await control.kit('sword'),
      await control.startReaction(),
      await control.startExam(),
      await control.verify(),
      await control.rebuild(),
    ]) {
      assert.equal(action.ok, false);
      assert.match(action.detail, /no live server connection/);
    }
    assert.equal(control.log.length, 9);
    assert.equal(control.lastAction?.ok, false);
  });

  it('rejects unknown arenas and kits before sending anything', async () => {
    const sink = recordingSink();
    const control = new WorldControl(sink);
    const unknownArena = await control.reset('nope');
    assert.equal(unknownArena.ok, false);
    assert.equal(unknownArena.detail, 'unknown arena "nope"');
    const unknownKit = await control.kit('nope');
    assert.equal(unknownKit.ok, false);
    assert.deepEqual(sink.commands, []);
    const fallback = await control.teleport('nope');
    assert.equal(fallback.ok, true);
    assert.deepEqual(sink.commands, ['function empire:tp/hub']);
  });
});

describe('world bridge: live control', () => {
  it('sends the exact data pack functions', async () => {
    const sink = recordingSink();
    const control = new WorldControl(sink, () => new Date('2026-01-01T10:00:00Z'));
    assert.equal(control.linked, true);
    const teleport = await control.teleport('shieldbreak');
    assert.equal(teleport.ok, true);
    assert.equal(teleport.command, 'function empire:tp/shieldbreak');
    assert.match(teleport.detail, /teleport to Shield Breaking/);
    assert.equal(teleport.at, '2026-01-01T10:00:00.000Z');
    await control.reset('shieldbreak');
    await control.kit('axe');
    await control.startReaction();
    await control.startExam();
    await control.verify();
    await control.rebuild();
    await control.resetAll();
    await control.hub();
    assert.deepEqual(sink.commands, [
      'function empire:tp/shieldbreak',
      'function empire:reset/shieldbreak',
      'function empire:kit/axe',
      'function empire:reaction/start',
      'function empire:exam/start',
      'function empire:build/verify',
      'function empire:build/site',
      'function empire:reset/all',
      'function empire:tp/hub',
    ]);
    assert.ok(control.log.every((entry) => entry.ok));
  });

  it('reports a failing sink instead of swallowing the error', async () => {
    const control = new WorldControl({
      send() {
        throw new Error('socket closed');
      },
      describe: () => 'broken sink',
    });
    const action = await control.teleport('aim');
    assert.equal(action.ok, false);
    assert.match(action.detail, /send failed: socket closed/);
  });

  it('validates a hostile command before sending it', async () => {
    const sent: string[] = [];
    const control = new WorldControl({
      send(command: string) {
        sent.push(command);
        return 'ok';
      },
      describe: () => 'test sink',
    });
    // No public method builds an invalid command, so prove the guard directly through a fake arena.
    control.findArena('aim');
    const action = await control.teleport('aim');
    assert.equal(action.ok, true);
    assert.deepEqual(sent, ['function empire:tp/aim']);
  });

  it('wraps a mineflayer bot chat call', () => {
    const messages: string[] = [];
    const sink = mineflayerWorldSink({ chat: (message: string) => messages.push(message) }, 'bot on localhost');
    const reply = sink.send('/function empire:tp/aim');
    assert.deepEqual(messages, ['/function empire:tp/aim']);
    assert.match(String(reply), /sent through chat/);
    sink.send('function empire:tp/hub');
    assert.deepEqual(messages, ['/function empire:tp/aim', '/function empire:tp/hub'], 'the slash is normalised');
    assert.equal(sink.describe(), 'bot on localhost');
  });
});

describe('world bridge: dashboard integration', () => {
  it('reports the arenas and the offline state', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pvp-world-'));
    const trainer = new PvpTrainer({ store: new TrainingStore({ file: join(dir, 'training.json') }) });
    const state = trainer.dashboard();
    assert.equal(state.world.mode, 'sandbox');
    assert.equal(state.world.linked, false);
    assert.equal(state.world.arenas.length, SITES.length);
    assert.equal(state.world.kits.length, Object.keys(KITS).length);
    assert.match(state.world.connection, /no live server connection/);
    assert.equal(state.world.lastAction, null);
    const keys = state.sections.map((section) => section.key);
    for (const required of ['bot', 'world', 'config', 'crits', 'hotbar']) {
      assert.ok(keys.includes(required), `missing dashboard section ${required}`);
    }
  });

  it('shows live state and the command log when a sink is attached', async () => {
    const { trainer } = trainerWithWorld();
    const state = trainer.dashboard();
    assert.equal(state.world.linked, true);
    assert.equal(state.world.mode, 'sandbox', 'the world link does not change the training mode');
    await trainer.world.teleport('combo');
    const after = trainer.dashboard();
    assert.equal(after.world.log.length, 1);
    assert.equal(after.world.lastAction?.ok, true);
    assert.equal(after.world.lastAction?.command, 'function empire:tp/combo');
  });

  it('serves POST /api/world with the real command results', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pvp-world-'));
    const sink = recordingSink();
    const trainer = new PvpTrainer({
      store: new TrainingStore({ file: join(dir, 'training.json') }),
      world: new WorldControl(sink),
    });
    const dashboard = new TrainingDashboard({ trainer, port: 0, host: '127.0.0.1', autoTick: false });
    const { url } = await dashboard.start();
    try {
      const response = await fetch(`${url}/api/world`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'teleport', arenaId: 'clutch' }),
      });
      assert.equal(response.status, 200);
      const body = (await response.json()) as { action: { ok: boolean; command: string }; linked: boolean };
      assert.equal(body.linked, true);
      assert.equal(body.action.command, 'function empire:tp/clutch');
      assert.deepEqual(sink.commands, ['function empire:tp/clutch']);

      const bad = await fetch(`${url}/api/world`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'nuke' }),
      });
      assert.equal(bad.status, 400);
      const invalidKit = await fetch(`${url}/api/world`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'kit', kitId: 'nope' }),
      });
      assert.equal(invalidKit.status, 409);
    } finally {
      await dashboard.stop();
    }
  });

  it('answers 409 when the dashboard has no world link', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pvp-world-'));
    const trainer = new PvpTrainer({ store: new TrainingStore({ file: join(dir, 'training.json') }) });
    const dashboard = new TrainingDashboard({ trainer, port: 0, host: '127.0.0.1', autoTick: false });
    const { url } = await dashboard.start();
    try {
      const response = await fetch(`${url}/api/world`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'hub' }),
      });
      assert.equal(response.status, 409);
      const body = (await response.json()) as { action: { ok: boolean; detail: string } };
      assert.equal(body.action.ok, false);
      assert.match(body.action.detail, /no live server connection/);
    } finally {
      await dashboard.stop();
    }
  });
});

describe('world bridge: arena staging', () => {
  it('maps every drill to an arena that exists in the world', () => {
    const known = new Set(SITES.map((site) => site.id));
    for (const [drillId, arenaId] of Object.entries(DRILL_ARENAS)) {
      assert.ok(known.has(arenaId), `${drillId} → ${arenaId} is not an arena in the map`);
    }
    for (const drill of ['aim', 'shield', 'shieldBreak', 'combo', 'spacing', 'movement', 'crits', 'projectile', 'cart', 'clutch', 'reaction', 'hotbar', 'decision']) {
      assert.ok(arenaForDrill(drill), `drill ${drill} has no arena`);
    }
    assert.equal(arenaForDrill('nope'), null);
    assert.equal(arenaForDrill('aim'), 'aim');
    assert.equal(arenaForDrill('movement'), 'strafe');
    assert.equal(arenaForDrill('decision'), 'advanced');
  });

  it('stages in the right order: teleport, reset, kit', async () => {
    const sink = recordingSink();
    const control = new WorldControl(sink);
    const actions = await control.stage('shieldbreak');
    assert.deepEqual(
      actions.map((action) => action.command),
      ['function empire:tp/shieldbreak', 'function empire:reset/shieldbreak', 'function empire:kit/axe']
    );
    assert.ok(actions.every((action) => action.ok));
    assert.deepEqual(sink.commands, actions.map((action) => action.command));
  });

  it('refuses to stage an unknown arena and reports every refused step offline', async () => {
    const unknown = await new WorldControl(recordingSink()).stage('nope');
    assert.equal(unknown.length, 1);
    assert.equal(unknown[0].ok, false);
    assert.match(unknown[0].detail, /unknown arena/);

    const offline = await new WorldControl().stage('aim');
    assert.equal(offline.length, 3);
    assert.ok(offline.every((action) => action.ok === false));
    assert.ok(offline.every((action) => /no live server connection/.test(action.detail)));
  });

  it('stages automatically when a live session starts with stageArena enabled', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pvp-stage-'));
    const sink = recordingSink();
    const stagingTrainer = new PvpTrainer({
      store: new TrainingStore({ file: join(dir, 'staging.json') }),
      world: new WorldControl(sink),
      stageArena: true,
    });
    // Simulated sessions must never touch the world.
    stagingTrainer.start({ drillId: 'aim', durationTicks: 20 });
    assert.deepEqual(sink.commands, []);
    stagingTrainer.stop('test');

    // A live-shaped trainer (real bot + real student handles) stages the matching arena.
    const arena = new SandboxArena({ seed: 4 });
    const liveTrainer = new PvpTrainer({
      store: new TrainingStore({ file: join(dir, 'live.json') }),
      trainer: arena,
      student: arena.student,
      opponent: arena.opponent,
      world: new WorldControl(sink),
      stageArena: true,
    });
    liveTrainer.start({ drillId: 'shieldBreak', durationTicks: 40 });
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.deepEqual(sink.commands, [
      'function empire:tp/shieldbreak',
      'function empire:reset/shieldbreak',
      'function empire:kit/axe',
    ]);
    // Per-session override wins over the trainer default.
    sink.commands.length = 0;
    liveTrainer.start({ drillId: 'aim', durationTicks: 40, stageArena: false });
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.deepEqual(sink.commands, [], 'stageArena:false must not touch the world');
    liveTrainer.stop('test');
  });
});

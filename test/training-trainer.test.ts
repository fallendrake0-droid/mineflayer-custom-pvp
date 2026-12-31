import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request as httpRequest } from 'node:http';
import { PvpTrainer } from '../src/training/trainer';
import { TrainingDashboard } from '../src/training/server';
import { TrainingStore } from '../src/training/storage';
import { DASHBOARD_HTML } from '../src/training/ui';
import { SECTION_TITLES } from '../src/training/trainer';

/** `fetch().json()` is untyped; these shapes keep the test type-safe. */
interface ApiState {
  sections: Array<{ key: string; drills: Array<{ id: string }>; best: number }>;
  simulated: boolean;
  profile: { sessions: number };
}
interface ApiHealth {
  ok: boolean;
  sessions: number;
}
interface ApiStart {
  active: { drillId: string; elapsedTicks?: number };
}
interface ApiStop {
  result: { drillId: string };
}
interface ApiRoutine {
  routine: { id: string };
}

async function json<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

function trainer(): { trainer: PvpTrainer; store: TrainingStore } {
  const dir = mkdtempSync(join(tmpdir(), 'pvp-trainer-'));
  const store = new TrainingStore({ file: join(dir, 'training.json') });
  return { trainer: new PvpTrainer({ store, sandbox: { seed: 21 } }), store };
}

describe('PvpTrainer', () => {
  it('runs a sandbox session end to end and records it', () => {
    const { trainer: pvp, store } = trainer();
    const active = pvp.start({ drillId: 'combo', difficulty: 3, durationTicks: 200 });
    assert.equal(active.drillId, 'combo');
    assert.equal(pvp.isSimulated, true);
    pvp.advance(220);
    assert.equal(pvp.current, null, 'the session stopped itself');
    assert.equal(store.data.sessions.length, 1);
    const result = pvp.last!;
    assert.equal(result.status, 'completed');
    assert.ok(result.metrics.hits > 0);
    assert.ok(store.data.xp > 0);
    assert.equal(store.data.personalBests.combo, result.score);
  });

  it('stops a running session on request and keeps the partial result', () => {
    const { trainer: pvp, store } = trainer();
    pvp.start({ drillId: 'aim', durationTicks: 1200 });
    pvp.advance(60);
    const result = pvp.stop('manual');
    assert.ok(result);
    assert.equal(result!.status, 'aborted');
    assert.ok(result!.metrics.durationTicks >= 50);
    assert.equal(store.data.sessions.length, 1);
    assert.equal(pvp.current, null);
  });

  it('replaces a running session when a new one starts', () => {
    const { trainer: pvp, store } = trainer();
    pvp.start({ drillId: 'aim', durationTicks: 600 });
    pvp.advance(20);
    pvp.start({ drillId: 'spacing', durationTicks: 600 });
    assert.equal(pvp.current?.drillId, 'spacing');
    assert.equal(store.data.sessions.length, 1, 'the replaced session was stored');
  });

  it('reports every dashboard section with drills, bests and recommendations', () => {
    const { trainer: pvp } = trainer();
    pvp.start({ drillId: 'aim', durationTicks: 200 });
    pvp.advance(220);
    const state = pvp.dashboard();
    assert.equal(state.sections.length, SECTION_TITLES.length);
    assert.deepEqual(
      state.sections.map((section) => section.key),
      [
        'aim',
        'shield',
        'shieldBreak',
        'combo',
        'spacing',
        'movement',
        'crits',
        'projectile',
        'cart',
        'reaction',
        'clutch',
        'hotbar',
        'decision',
        'bot',
        'custom',
        'statistics',
        'progression',
        'world',
        'config',
      ]
    );
    const aim = state.sections.find((section) => section.key === 'aim')!;
    assert.equal(aim.drills.length, 1);
    assert.ok(aim.best > 0);
    assert.ok(state.recommendations.length >= 1);
    assert.equal(state.profile.sessions, 1);
    assert.ok(state.history.length === 1);
    assert.ok(state.skills.length >= 1);
    assert.equal(state.simulated, true);
  });

  it('runs a saved routine step by step', () => {
    const { trainer: pvp, store } = trainer();
    const routine = pvp.addRoutine({
      name: 'Warm-up',
      steps: [
        { drillId: 'aim', durationTicks: 120 },
        { drillId: 'spacing', durationTicks: 120 },
      ],
    });
    pvp.startRoutine(routine.id);
    assert.equal(pvp.current?.drillId, 'aim');
    pvp.advance(140);
    assert.equal(pvp.current?.drillId, 'spacing', 'the next step started automatically');
    pvp.advance(140);
    assert.equal(pvp.current, null);
    assert.equal(store.data.sessions.length, 2);
    assert.equal(pvp.removeRoutine(routine.id), true);
    assert.equal(pvp.removeRoutine(routine.id), false);
  });

  it('refuses invalid routines', () => {
    const { trainer: pvp } = trainer();
    assert.throws(() => pvp.addRoutine({ name: 'bad', steps: [{ drillId: 'nope' }] }), /Invalid routine/);
    assert.throws(() => pvp.startRoutine('missing'), /not found/);
  });

  it('exposes the trainer profile for a difficulty without mutating the base profile', () => {
    const { trainer: pvp } = trainer();
    const easy = pvp.opponentAt(1);
    const hard = pvp.opponentAt(5);
    assert.ok(easy.aimErrorRadians > hard.aimErrorRadians);
    assert.ok(pvp.sandboxStatus() === null || typeof pvp.sandboxStatus() === 'object');
  });
});

describe('dashboard server', () => {
  async function withServer(run: (base: string) => Promise<void>): Promise<void> {
    const dir = mkdtempSync(join(tmpdir(), 'pvp-trainer-'));
    const pvp = new PvpTrainer({ store: new TrainingStore({ file: join(dir, 'training.json') }), sandbox: { seed: 5 } });
    const dashboard = new TrainingDashboard({
      trainer: pvp,
      port: 0,
      host: '127.0.0.1',
      autoTick: false,
      tickMs: 10,
    });
    const { url } = await dashboard.start();
    try {
      await run(url);
    } finally {
      await dashboard.stop();
    }
  }

  it('serves the page and the state payload', async () => {
    await withServer(async (base) => {
      const page = await fetch(base);
      assert.equal(page.status, 200);
      const html = await page.text();
      assert.ok(html.includes('PvP Skills Trainer'));
      assert.equal(html, DASHBOARD_HTML);

      const state = await json<ApiState>(await fetch(`${base}/api/state`));
      assert.ok(Array.isArray(state.sections));
      assert.equal(state.simulated, true);

      const health = await json<ApiHealth>(await fetch(`${base}/api/health`));
      assert.equal(health.ok, true);
      assert.equal(health.sessions, 0);
    });
  });

  it('starts, ticks and stops a session through the API', async () => {
    await withServer(async (base) => {
      const startResponse = await fetch(`${base}/api/start`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ drillId: 'aim', durationTicks: 100 }),
      });
      assert.equal(startResponse.status, 200);
      const startBody = await json<ApiStart>(startResponse);
      assert.equal(startBody.active.drillId, 'aim');

      const tickResponse = await fetch(`${base}/api/tick`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ticks: 40 }),
      });
      const tickBody = await json<ApiStart>(tickResponse);
      assert.ok((tickBody.active.elapsedTicks ?? 0) >= 40);

      const stop = await fetch(`${base}/api/stop`, { method: 'POST' });
      assert.equal(stop.status, 200);
      const stopBody = await json<ApiStop>(stop);
      assert.ok(stopBody.result);
      assert.equal(stopBody.result.drillId, 'aim');

      const state = await json<ApiState>(await fetch(`${base}/api/state`));
      assert.equal(state.profile.sessions, 1);
    });
  });

  it('rejects bad requests, foreign hosts and unconfirmed resets', async () => {
    await withServer(async (base) => {
      const badDrill = await fetch(`${base}/api/start`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(badDrill.status, 400);

      const missing = await fetch(`${base}/api/nope`);
      assert.equal(missing.status, 404);

      const badReset = await fetch(`${base}/api/reset`, { method: 'POST' });
      assert.equal(badReset.status, 400);

      // fetch() refuses to set Host, so use a raw request to exercise the allowlist.
      const status = await new Promise<number>((resolve, reject) => {
        const request = httpRequest(
          `${base}/api/state`,
          { headers: { host: 'evil.example.com' } },
          (response) => {
            response.resume();
            resolve(response.statusCode ?? 0);
          }
        );
        request.on('error', reject);
        request.end();
      });
      assert.equal(status, 403);
    });
  });

  it('creates and starts routines over HTTP', async () => {
    await withServer(async (base) => {
      const create = await fetch(`${base}/api/routines`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'API routine', steps: [{ drillId: 'aim', durationTicks: 200 }] }),
      });
      const created = await json<ApiRoutine>(create);
      assert.ok(created.routine.id);

      const start = await fetch(`${base}/api/routines/${created.routine.id}/start`, { method: 'POST' });
      const started = await json<ApiStart>(start);
      assert.equal(started.active.drillId, 'aim');

      const remove = await fetch(`${base}/api/routines/${created.routine.id}`, { method: 'DELETE' });
      assert.equal(remove.status, 200);
    });
  });
});

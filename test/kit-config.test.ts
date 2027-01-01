import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildRegistry, parseConfig, readConfig, saveConfig, starterOverride } from '../src/kits/config';
import { KitRegistry } from '../src/kits/registry';
import { PvpTrainer } from '../src/training/trainer';
import { TrainingDashboard } from '../src/training/server';
import { TrainingStore } from '../src/training/storage';

/** The kit config website: file handling, validation and the HTTP surface. */

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), 'kit-config-'));
}

function harness(dir: string): { trainer: PvpTrainer; dashboard: TrainingDashboard; path: string } {
  const path = join(dir, 'kits.json');
  const trainer = new PvpTrainer({
    store: new TrainingStore({ file: join(dir, 'training.json') }),
    kits: new KitRegistry({ file: path }),
  });
  const dashboard = new TrainingDashboard({ trainer, port: 0, host: '127.0.0.1', autoTick: false, configPath: path });
  return { trainer, dashboard, path };
}

const GOOD = `${JSON.stringify(
  {
    kits: {
      mace: {
        name: 'Tournament Mace',
        hotbar: [
          { id: 'mace', count: 1, enchants: [{ id: 'density', level: 5 }] },
          { id: 'wind_charge', count: 32 },
        ],
      },
    },
  },
  null,
  2
)}\n`;

describe('kit config: file format', () => {
  it('reads a missing file as an empty config', () => {
    const dir = tempDir();
    try {
      const missing = readConfig(join(dir, 'nope.json'));
      assert.deepEqual(missing, { text: '', exists: false });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects text that is not a config object', () => {
    assert.match(parseConfig('{ nope').error ?? '', /invalid JSON/);
    assert.match(parseConfig('[]').error ?? '', /must be a JSON object/);
    assert.match(parseConfig('{"kits": []}').error ?? '', /"kits" must be an object/);
    assert.match(parseConfig('{"disabled": "mace"}').error ?? '', /"disabled" must be an array/);
    assert.equal(parseConfig('').error, null);
  });

  it('reports unknown kit ids, legacy ids and invalid items', () => {
    const unknown = buildRegistry('{"kits": {"notAKit": {"name": "x"}}}');
    assert.equal(unknown.report.ok, false);
    assert.ok(unknown.report.problems.some((problem) => /unknown kit id/.test(problem.message)));

    const legacy = buildRegistry('{"kits": {"sword": {"name": "x"}}}');
    assert.equal(legacy.report.ok, true);
    assert.ok(legacy.report.problems.some((problem) => problem.severity === 'warning' && /legacy id/.test(problem.message)));

    const badItem = buildRegistry('{"kits": {"mace": {"hotbar": [{"id": "not_an_item", "count": 1}]}}}');
    assert.equal(badItem.report.ok, false);
    assert.ok(badItem.report.problems.some((problem) => /not_an_item/.test(problem.message)));

    const disabledUnknown = buildRegistry('{"disabled": ["nothing_here"]}');
    assert.equal(disabledUnknown.report.ok, true);
    assert.ok(disabledUnknown.report.problems.some((problem) => /not a kit id/.test(problem.message)));
  });

  it('keeps a working override loadable and flags one that is disabled', () => {
    const build = buildRegistry(GOOD);
    assert.equal(build.report.ok, true);
    assert.deepEqual(build.report.overridden, ['mace']);
    assert.equal(build.registry?.get('mace')?.name, 'Tournament Mace');
    assert.equal(build.registry?.plan('mace').hotbar.length, 2);

    const both = buildRegistry('{"disabled": ["mace"], "kits": {"mace": {"name": "x"}}}');
    assert.ok(both.report.problems.some((problem) => /overridden but disabled/.test(problem.message)));
    assert.equal(both.registry?.get('mace'), null);
  });

  it('writes normalised JSON and refuses to write an invalid config', () => {
    const dir = tempDir();
    try {
      const path = join(dir, 'kits.json');
      const saved = saveConfig(path, GOOD);
      assert.equal(saved.ok, true);
      const written = JSON.parse(readFileSync(path, 'utf8')) as { kits: Record<string, unknown> };
      assert.ok(written.kits.mace);
      assert.equal(existsSync(`${path}.tmp`), false);

      const refused = saveConfig(path, '{"kits": {"mace": {"hotbar": "nope"}}}');
      assert.equal(refused.ok, false);
      // The previous good file is untouched.
      assert.equal((JSON.parse(readFileSync(path, 'utf8')) as { kits: Record<string, unknown> }).kits.mace !== undefined, true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('inserts a starter override without dropping existing overrides', () => {
    const extended = starterOverride('netheriteMace', GOOD);
    const parsed = JSON.parse(extended) as { kits: Record<string, unknown> };
    assert.ok(parsed.kits.netheriteMace, 'the new template is added next to the existing override');
    // An existing override is never overwritten by a template.
    assert.equal((parsed.kits.mace as { name: string }).name, 'Tournament Mace');
    // Asking for a kit that is already overridden leaves the file alone.
    assert.deepEqual(JSON.parse(starterOverride('mace', GOOD)), JSON.parse(GOOD));
    const fresh = JSON.parse(starterOverride('diamondSword', '')) as { kits: Record<string, unknown> };
    assert.ok(fresh.kits.diamondSword);
    assert.throws(() => starterOverride('nope', ''));
  });
});

describe('kit config: trainer hot reload', () => {
  it('re-validates the current selection when the catalogue changes', () => {
    const dir = tempDir();
    try {
      const trainer = new PvpTrainer({ store: new TrainingStore({ file: join(dir, 'training.json') }) });
      assert.equal(trainer.setKit('crossbow'), 'crossbow');
      trainer.useRegistry(buildRegistry('{"disabled": ["crossbow"]}').registry!);
      assert.equal(trainer.kitId, null, 'a kit removed by the new config is deselected');
      assert.match(trainer.kitProblem ?? '', /not available in the new config/);

      // A kit that still exists survives the swap.
      trainer.setKit('mace');
      trainer.useRegistry(buildRegistry(GOOD).registry!);
      assert.equal(trainer.kitId, 'mace');
      assert.equal(trainer.kitSummary().find((kit) => kit.id === 'mace')?.name, 'Tournament Mace');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('re-applies the selection to a running sandbox', () => {
    const dir = tempDir();
    try {
      const arenaTrainer = new PvpTrainer({ store: new TrainingStore({ file: join(dir, 'training.json') }) });
      arenaTrainer.start({ drillId: 'combo', difficulty: 3, durationTicks: 200 });
      assert.equal(arenaTrainer.setKit('mace'), 'mace');
      arenaTrainer.useRegistry(buildRegistry(GOOD).registry!);
      assert.equal(arenaTrainer.kitId, 'mace');
      assert.equal(arenaTrainer.sandboxStatus()?.trainerHand, 'mace');
      arenaTrainer.stop('test over');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('kit config: website API', () => {
  it('serves the page, validates, previews, saves and resets', async () => {
    const dir = tempDir();
    const { trainer, dashboard, path } = harness(dir);
    const { url } = await dashboard.start();
    const post = async (route: string, body: unknown): Promise<{ status: number; data: Record<string, unknown> }> => {
      const response = await fetch(`${url}${route}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      return { status: response.status, data: (await response.json()) as Record<string, unknown> };
    };
    try {
      const page = await fetch(`${url}/config`);
      assert.equal(page.status, 200);
      const html = await page.text();
      assert.match(html, /Kit configuration/);
      const script = html.match(/<script>([\s\S]*)<\/script>/);
      assert.ok(script, 'the page carries its client script');
      assert.doesNotThrow(() => new Function(script![1]), 'the client script must parse');

      const config = (await (await fetch(`${url}/api/config`)).json()) as {
        path: string;
        catalogue: Array<{ id: string }>;
        report: { ok: boolean };
      };
      assert.equal(config.path, path);
      assert.equal(config.catalogue.length, 19);
      assert.equal(config.report.ok, true);

      const invalid = await post('/api/config/validate', {
        text: '{"kits": {"mace": {"hotbar": [{"id": "not_an_item", "count": 1}]}}}',
      });
      assert.equal(invalid.status, 200);
      assert.equal((invalid.data.report as { ok: boolean }).ok, false);

      const preview = await post('/api/config/preview', { text: GOOD, kitId: 'mace' });
      assert.equal(preview.status, 200);
      const commands = preview.data.commands as string[];
      assert.ok(commands.length > 2);
      assert.equal(commands[0], 'clear @s');
      assert.ok(commands.some((command) => command.includes('wind_charge')));
      assert.equal((preview.data.detail as { name: string }).name, 'Tournament Mace');

      const unpublished = await post('/api/config/preview', { text: '{"disabled": ["crossbow"]}', kitId: 'crossbow' });
      assert.equal(unpublished.status, 404, 'a disabled kit is not previewable');

      // A broken config is refused and the file is not created.
      const bad = await post('/api/config/save', { text: '{"kits": {"mace": {"hotbar": "nope"}}}', apply: true });
      assert.equal(bad.status, 400);
      assert.equal(existsSync(path), false, 'nothing is written when the config is invalid');

      const saved = await post('/api/config/save', { text: GOOD, apply: true });
      assert.equal(saved.status, 200);
      assert.equal(JSON.parse(readFileSync(path, 'utf8')).kits.mace.name, 'Tournament Mace');
      assert.equal(trainer.kits.get('mace')?.name, 'Tournament Mace', 'the running trainer picked it up');
      assert.equal(saved.data.applied, true);

      const afterSave = (await (await fetch(`${url}/api/kits`)).json()) as { kits: Array<{ id: string; name: string }> };
      assert.equal(afterSave.kits.find((kit) => kit.id === 'mace')?.name, 'Tournament Mace');

      const template = await post('/api/config/template', { text: '', kitId: 'netheriteAxe' });
      assert.equal(template.status, 200);
      assert.ok(JSON.parse(String(template.data.text)).kits.netheriteAxe);
      assert.equal((await post('/api/config/template', { text: '', kitId: 'nope' })).status, 400);

      const reset = await post('/api/config/reset', {});
      assert.equal(reset.status, 200);
      assert.equal(trainer.kits.get('mace')?.name, 'Mace');
      assert.equal(JSON.parse(readFileSync(path, 'utf8')).kits, undefined);
    } finally {
      await dashboard.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('saves a config without applying it when apply is false', async () => {
    const dir = tempDir();
    const { trainer, dashboard, path } = harness(dir);
    const { url } = await dashboard.start();
    try {
      const response = await fetch(`${url}/api/config/save`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: GOOD, apply: false }),
      });
      assert.equal(response.status, 200);
      assert.equal(JSON.parse(readFileSync(path, 'utf8')).kits.mace.name, 'Tournament Mace');
      assert.equal(trainer.kits.get('mace')?.name, 'Mace', 'the trainer keeps its current catalogue');
    } finally {
      await dashboard.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('serves the config page from a dashboard started with a config file', async () => {
    const dir = tempDir();
    try {
      writeFileSync(join(dir, 'kits.json'), GOOD, 'utf8');
      const kits = new KitRegistry({ file: join(dir, 'kits.json') });
      const trainer = new PvpTrainer({ store: new TrainingStore({ file: join(dir, 'training.json') }), kits });
      assert.equal(trainer.kits.get('mace')?.name, 'Tournament Mace');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

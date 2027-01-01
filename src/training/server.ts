import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { networkInterfaces } from 'node:os';
import { listDrills } from './drills';
import { PvpTrainer } from './trainer';
import { CONFIG_HTML } from './config-ui';
import { DASHBOARD_HTML } from './ui';
import { clampDifficulty } from './types';
import { buildRegistry, readConfig, saveConfig, starterOverride } from '../kits/config';
import { KitRegistry } from '../kits/registry';
import { listKits } from '../kits/catalog';
import type { KitDefinition } from '../kits/types';
import { describeKit, kitCommandsFrom } from '../kits/validate';

export interface DashboardServerOptions {
  trainer?: PvpTrainer;
  port?: number;
  /** Bind address. Defaults to 0.0.0.0 so previews and LAN devices can reach it. */
  host?: string;
  /** Sandbox tick interval in milliseconds (50 = 20 ticks per second). */
  tickMs?: number;
  /** Start ticking the sandbox automatically while a drill runs. Default true. */
  autoTick?: boolean;
  /** kit JSON file edited by the config website. Defaults to `kits.json` in the working directory. */
  configPath?: string;
}

interface JsonBody {
  [key: string]: unknown;
}

const MAX_BODY_BYTES = 1024 * 1024;

/**
 * Local dashboard server.
 *
 * Deliberately dependency-free: one HTTP server, a handful of JSON endpoints and a single HTML page.
 * It only listens on the loopback-by-default port you configure, never phones home, and refuses
 * requests with an unexpected `Host` header so a random web page cannot drive your trainer through
 * DNS rebinding.
 */
export class TrainingDashboard {
  readonly trainer: PvpTrainer;
  private readonly options: DashboardServerOptions;
  private server: Server | null = null;
  private timer: NodeJS.Timeout | null = null;
  private tickMs: number;

  constructor(options: DashboardServerOptions = {}) {
    this.options = options;
    this.trainer = options.trainer ?? new PvpTrainer();
    this.tickMs = Math.max(10, options.tickMs ?? 50);
  }

  /** Absolute path of the kit config file the website edits. */
  get configPath(): string {
    return this.options.configPath ?? 'kits.json';
  }

  get url(): string | null {
    const address = this.server?.address();
    if (!address || typeof address === 'string') return null;
    return `http://localhost:${address.port}`;
  }

  async start(): Promise<{ url: string; port: number }> {
    if (this.server) return { url: this.url ?? '', port: (this.server.address() as { port: number }).port };
    this.server = createServer((request, response) => {
      this.handle(request, response).catch((error: Error) => {
        this.sendJson(response, 500, { error: error.message });
      });
    });
    const port = this.options.port ?? 8699;
    const host = this.options.host ?? '0.0.0.0';
    await new Promise<void>((resolve, reject) => {
      this.server!.once('error', reject);
      this.server!.listen(port, host, () => resolve());
    });
    if (this.options.autoTick !== false && this.trainer.isSimulated) {
      this.timer = setInterval(() => {
        try {
          if (this.trainer.current) this.trainer.tick();
        } catch {
          /* a bad tick must not kill the server */
        }
      }, this.tickMs);
      this.timer.unref?.();
    }
    const address = this.server.address() as { port: number } | null;
    return { url: this.url ?? '', port: address?.port ?? port };
  }

  async stop(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    const server = this.server;
    this.server = null;
    if (!server) return;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const method = request.method ?? 'GET';
    const url = new URL(request.url ?? '/', 'http://localhost');
    const path = url.pathname;

    // Reject foreign Host headers: the API mutates local state, so only local names are allowed.
    const host = (request.headers.host ?? '').split(':')[0];
    if (!this.isAllowedHost(host)) {
      this.sendJson(response, 403, { error: `host ${host} is not allowed` });
      return;
    }

    if (method === 'GET' && (path === '/' || path === '/index.html')) {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      response.end(DASHBOARD_HTML);
      return;
    }

    if (method === 'GET' && (path === '/config' || path === '/config.html')) {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      response.end(CONFIG_HTML);
      return;
    }

    if (method === 'GET' && path === '/api/config') {
      const { text, exists } = readConfig(this.configPath);
      const build = buildRegistry(text);
      this.sendJson(response, 200, {
        path: this.configPath,
        exists,
        text,
        report: build.report,
        error: build.error,
        catalogue: listKits().map((kit) => ({
          id: kit.id,
          name: kit.name,
          category: kit.category,
          difficulty: kit.difficulty,
        })),
        applied: { source: this.trainer.kits.source, kits: this.trainer.kits.ids() },
      });
      return;
    }

    if (method === 'POST' && path === '/api/config/validate') {
      const body = await this.readJson(request);
      const build = buildRegistry(String(body.text ?? ''));
      this.sendJson(response, 200, { report: build.report, error: build.error });
      return;
    }

    if (method === 'POST' && path === '/api/config/preview') {
      const body = await this.readJson(request);
      const build = buildRegistry(String(body.text ?? ''));
      const kitId = String(body.kitId ?? '');
      if (!build.registry) {
        this.sendJson(response, 400, { error: build.error ?? 'invalid config', report: build.report });
        return;
      }
      const kit: KitDefinition | null = build.registry.get(kitId);
      if (!kit) {
        this.sendJson(response, 404, { error: `kit "${kitId}" is unknown or disabled in this config`, report: build.report });
        return;
      }
      let commands: string[] = [];
      let detail: ReturnType<typeof describeKit> | null = null;
      try {
        commands = kitCommandsFrom(kit, '@s');
        detail = describeKit(kit);
      } catch (error) {
        this.sendJson(response, 400, { error: (error as Error).message, report: build.report });
        return;
      }
      this.sendJson(response, 200, { commands, detail, limitations: kit.limitations ?? null, report: build.report });
      return;
    }

    if (method === 'POST' && path === '/api/config/template') {
      const body = await this.readJson(request);
      try {
        const text = starterOverride(String(body.kitId ?? ''), String(body.text ?? ''));
        this.sendJson(response, 200, { text });
      } catch (error) {
        this.sendJson(response, 400, { error: (error as Error).message });
      }
      return;
    }

    if (method === 'POST' && path === '/api/config/save') {
      const body = await this.readJson(request);
      const text = String(body.text ?? '');
      const build = buildRegistry(text);
      if (!build.report.ok || build.error) {
        // Nothing is written while any kit in the file is invalid: a bad save must not replace a
        // working config.
        this.sendJson(response, 400, {
          error: build.error ?? 'the config has errors and was not saved',
          report: build.report,
        });
        return;
      }
      const written = saveConfig(this.configPath, text);
      if (!written.ok) {
        this.sendJson(response, 500, { error: written.error ?? 'cannot write the config', report: build.report });
        return;
      }
      const applied = body.apply !== false;
      if (applied && build.registry) this.trainer.useRegistry(build.registry);
      this.sendJson(response, 200, {
        saved: true,
        path: this.configPath,
        applied,
        report: build.report,
        kits: this.trainer.kits.ids(),
      });
      return;
    }

    if (method === 'POST' && path === '/api/config/reset') {
      const text = '{}\n';
      const written = saveConfig(this.configPath, text);
      if (!written.ok) {
        this.sendJson(response, 500, { error: written.error ?? 'cannot write the config' });
        return;
      }
      this.trainer.useRegistry(new KitRegistry());
      this.sendJson(response, 200, { text, path: this.configPath, report: buildRegistry(text).report });
      return;
    }

    if (method === 'GET' && path === '/api/state') {
      this.sendJson(response, 200, {
        ...this.trainer.dashboard(),
        sandbox: this.trainer.sandboxStatus(),
        drills: listDrills(),
      });
      return;
    }

    if (method === 'GET' && path === '/api/drills') {
      this.sendJson(response, 200, { drills: listDrills() });
      return;
    }

    if (method === 'GET' && path === '/api/kits') {
      // One dashboard snapshot for both lists: building it twice re-planned every kit for nothing.
      const snapshot = this.trainer.dashboard();
      this.sendJson(response, 200, {
        kits: snapshot.bot.kits,
        selected: this.trainer.kitId,
        personality: this.trainer.personality,
        problem: this.trainer.kitProblem,
        personalities: snapshot.bot.personalities,
        difficulties: snapshot.bot.difficulties,
        adaptive: snapshot.bot.adaptive,
        problems: this.trainer.kits.problems(),
        source: this.trainer.kits.source,
      });
      return;
    }

    if (method === 'POST' && path === '/api/kit') {
      const body = await this.readJson(request);
      const kitId = body.kitId === null ? null : String(body.kitId ?? '');
      if (kitId === '') {
        this.sendJson(response, 400, { error: 'kitId is required (or null to clear the selection)' });
        return;
      }
      // Clearing is a successful action, not a refused one.
      if (kitId === null) {
        this.trainer.setKit(null);
        this.sendJson(response, 200, { selected: null, cleared: true, problem: null, detail: null });
        return;
      }
      const selected = this.trainer.setKit(
        kitId,
        body.personality ? String(body.personality) : undefined,
        body.difficulty ? String(body.difficulty) : undefined
      );
      const problem = this.trainer.kitProblem;
      // 409: the kit exists in the catalogue but this environment cannot run it (or it is unknown).
      this.sendJson(response, selected ? 200 : 409, {
        selected,
        problem,
        // On a refusal the body carries nothing but the reason — no stale loadout preview.
        detail: selected
          ? this.trainer.kitSummary().find((kit) => kit.id === this.trainer.kitId) ?? null
          : null,
      });
      return;
    }

    if (method === 'GET' && path === '/api/history') {
      this.sendJson(response, 200, { history: this.trainer.history(url.searchParams.get('drill') ?? undefined, 200) });
      return;
    }

    if (method === 'GET' && path === '/api/health') {
      this.sendJson(response, 200, { ok: true, simulated: this.trainer.isSimulated, sessions: this.trainer.profile.sessions.length });
      return;
    }

    if (method === 'POST' && path === '/api/start') {
      const body = await this.readJson(request);
      const drillId = String(body.drillId ?? '');
      if (!drillId) {
        this.sendJson(response, 400, { error: 'drillId is required' });
        return;
      }
      const session = this.trainer.start({
        drillId,
        mode: body.mode ? String(body.mode) : undefined,
        difficulty: body.difficulty === undefined ? undefined : clampDifficulty(Number(body.difficulty)),
        durationTicks: body.durationTicks === undefined ? undefined : Number(body.durationTicks),
        maxAttempts: body.maxAttempts === undefined ? undefined : Number(body.maxAttempts),
        targetScore: body.targetScore === undefined ? undefined : Number(body.targetScore),
        opponentProfile: body.opponentProfile ? String(body.opponentProfile) : undefined,
        stageArena: body.stage === undefined ? undefined : body.stage === true,
        studentProfile: body.studentProfile ? String(body.studentProfile) : undefined,
        kitId: body.kitId === undefined ? undefined : body.kitId === null ? null : String(body.kitId),
        personality: body.personality ? String(body.personality) : undefined,
        options: (body.options as Record<string, number | string | boolean>) ?? undefined,
      });
      this.sendJson(response, 200, { active: { ...session, metrics: undefined, snapshot: session.snapshot } });
      return;
    }

    if (method === 'POST' && path === '/api/stop') {
      this.sendJson(response, 200, { result: this.trainer.stop('stopped from the dashboard') });
      return;
    }

    if (method === 'POST' && path === '/api/tick') {
      const body = await this.readJson(request);
      const ticks = Math.max(1, Math.min(20 * 60 * 5, Number(body.ticks ?? 1)));
      this.trainer.advance(ticks);
      this.sendJson(response, 200, { active: this.trainer.current ? { elapsedTicks: this.trainer.current.elapsedTicks } : null });
      return;
    }

    if (method === 'POST' && path === '/api/settings') {
      const body = await this.readJson(request);
      if (body.difficulty !== undefined) {
        this.trainer.store.data.settings.difficulty = clampDifficulty(Number(body.difficulty));
      }
      if (body.opponentProfile !== undefined) {
        this.trainer.store.data.settings.opponentProfile = String(body.opponentProfile);
      }
      this.trainer.store.save();
      this.sendJson(response, 200, { settings: this.trainer.store.data.settings });
      return;
    }

    if (method === 'POST' && path === '/api/routines') {
      const body = await this.readJson(request);
      try {
        const routine = this.trainer.addRoutine({
          name: String(body.name ?? 'Routine'),
          description: body.description ? String(body.description) : undefined,
          steps: Array.isArray(body.steps) ? (body.steps as []) : [],
        });
        this.sendJson(response, 200, { routine });
      } catch (error) {
        this.sendJson(response, 400, { error: (error as Error).message });
      }
      return;
    }

    const routineStart = path.match(/^\/api\/routines\/([^/]+)\/start$/);
    if (method === 'POST' && routineStart) {
      try {
        const session = this.trainer.startRoutine(decodeURIComponent(routineStart[1]));
        this.sendJson(response, 200, { active: { ...session, metrics: undefined, snapshot: session.snapshot } });
      } catch (error) {
        this.sendJson(response, 404, { error: (error as Error).message });
      }
      return;
    }

    const routineDelete = path.match(/^\/api\/routines\/([^/]+)$/);
    if (method === 'DELETE' && routineDelete) {
      const removed = this.trainer.removeRoutine(decodeURIComponent(routineDelete[1]));
      this.sendJson(response, removed ? 200 : 404, { removed });
      return;
    }

    if (method === 'POST' && path === '/api/world') {
      const body = await this.readJson(request);
      const action = String(body.action ?? '');
      const arenaId = body.arenaId ? String(body.arenaId) : '';
      const kitId = body.kitId ? String(body.kitId) : '';
      const world = this.trainer.world;
      let result;
      switch (action) {
        case 'teleport':
          result = await world.teleport(arenaId);
          break;
        case 'hub':
          result = await world.hub();
          break;
        case 'reset':
          result = await world.reset(arenaId);
          break;
        case 'stage': {
          const actions = await world.stage(arenaId);
          this.sendJson(response, actions.every((entry) => entry.ok) ? 200 : 409, {
            actions,
            linked: world.linked,
          });
          return;
        }
        case 'resetAll':
          result = await world.resetAll();
          break;
        case 'kit':
          result = await world.kit(kitId);
          break;
        case 'reaction':
          result = await world.startReaction();
          break;
        case 'exam':
          result = await world.startExam();
          break;
        case 'verify':
          result = await world.verify();
          break;
        case 'rebuild':
          result = await world.rebuild();
          break;
        default:
          this.sendJson(response, 400, {
            error: `unknown world action "${action}" — use teleport, hub, reset, stage, resetAll, kit, reaction, exam, verify or rebuild`,
          });
          return;
      }
      this.sendJson(response, result.ok ? 200 : 409, { action: result, linked: world.linked });
      return;
    }

    if (method === 'POST' && path === '/api/reset') {
      const body = await this.readJson(request);
      if (body.confirm !== true) {
        this.sendJson(response, 400, { error: 'send {"confirm": true} to wipe progress' });
        return;
      }
      this.trainer.store.reset();
      this.sendJson(response, 200, { ok: true });
      return;
    }

    this.sendJson(response, 404, { error: 'not found' });
  }

  private isAllowedHost(host: string): boolean {
    if (!host) return false;
    if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1') return true;
    // Sandbox/preview hosts, LAN addresses and anything explicitly configured.
    if (host.endsWith('.e2b.app') || host.endsWith('.arena.ai') || host.endsWith('.local')) return true;
    const interfaces = networkInterfaces();
    for (const list of Object.values(interfaces)) {
      for (const entry of list ?? []) {
        if (entry.address === host) return true;
      }
    }
    return this.options.host === host;
  }

  private readJson(request: IncomingMessage): Promise<JsonBody> {
    return new Promise((resolve, reject) => {
      let size = 0;
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_BODY_BYTES) {
          reject(new Error('request body too large'));
          request.destroy();
          return;
        }
        chunks.push(chunk);
      });
      request.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        if (!raw) {
          resolve({});
          return;
        }
        try {
          resolve(JSON.parse(raw) as JsonBody);
        } catch {
          reject(new Error('invalid JSON body'));
        }
      });
      request.on('error', reject);
    });
  }

  private sendJson(response: ServerResponse, status: number, body: unknown): void {
    const payload = JSON.stringify(body);
    response.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    });
    response.end(payload);
  }
}

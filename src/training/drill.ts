import { SessionMetrics } from './metrics';
import {
  Capability,
  DrillConfig,
  DrillMetadata,
  DifficultyLevel,
  MetricSnapshot,
  StudentHandle,
  TrainableBot,
  TrainableEntity,
  Vec3Like,
} from './types';

/** How a drill wants the trainer (the sparring bot) to behave. */
export interface OpponentDirective {
  moveStyle?: 'auto' | 'stationary' | 'strafe' | 'circle' | 'jump' | 'random';
  preferredDistance?: number;
  aggression?: number;
  shield?: 'auto' | 'always' | 'never';
  attack?: boolean;
  weapon?: 'sword' | 'axe' | 'auto';
  /** Shoot arrows instead of swinging (projectile drills). */
  ranged?: boolean;
}

/** The trainer as seen by a drill. */
export interface OpponentHandle {
  readonly profileId: string;
  readonly entity?: TrainableEntity;
  readonly supportsTeleport: boolean;
  setDirective(directive: OpponentDirective): void;
  reset(): void;
  teleport?(position: Vec3Like): void;
  /** Raise or lower the trainer's shield (real bots use `activateItem`). */
  setShield?(state: boolean): void;
  /** Whether the trainer's shield is currently up (false while disabled by an axe). */
  isBlocking?(): boolean;
  /**
   * Swap the kit the opponent fights with (live bot controller and sandbox both implement it).
   * A handle that cannot do it simply omits the method and the trainer reports the kit as
   * selection-only.
   */
  setKit?(kitId: string | null, options?: { personality?: string; difficulty?: string }): void;
}

export type DrillEvent =
  | { type: 'hit'; target?: TrainableEntity }
  | { type: 'miss'; target?: TrainableEntity }
  | { type: 'hurt'; amount: number; source?: TrainableEntity }
  | { type: 'blocked'; source?: TrainableEntity }
  | { type: 'studentBlocked'; source?: TrainableEntity }
  | { type: 'message'; text: string };

export interface DrillContext {
  /** The trainer bot controlled by this library. */
  readonly trainer: TrainableBot;
  /** The person being trained (real player entity, or the sandbox learner). */
  readonly student: StudentHandle;
  /** The trainer's sparring handle. */
  readonly opponent?: OpponentHandle;
  readonly metrics: SessionMetrics;
  readonly config: DrillConfig;
  readonly mode: string;
  readonly difficulty: DifficultyLevel;
  /** True when the session runs against the offline sandbox instead of a real server. */
  readonly simulated: boolean;
  /** Drill-relative tick, starts at 0. */
  readonly tick: number;
  /** Milliseconds since the drill started. */
  readonly elapsedMs: number;
  /** Make the trainer swing at the student (used by shield/reaction drills). */
  attackTrainer(target?: TrainableEntity): void;
  /** Raise/lower the trainer's shield. */
  holdShield(state: boolean): void;
  has(capability: Capability): boolean;
  complete(reason: string): void;
  skip(reason: string): void;
  note(text: string): void;
  setScore(fn: (snapshot: MetricSnapshot) => number): void;
  emit(event: DrillEvent): void;
}

type Listener = (...args: unknown[]) => void;

/**
 * Base class for a training drill.
 *
 * Drills are plain state machines: they subscribe to trainer-bot events in {@link start}, update
 * state in {@link onTick} and clean up in {@link stop}. Every number they report goes through the
 * shared {@link SessionMetrics}, which the runner fills from real observations
 * (student swings, damage on the trainer, damage on the student).
 */
export abstract class Drill {
  abstract readonly metadata: DrillMetadata;

  protected ctx!: DrillContext;
  protected readonly subscriptions: Array<{ event: string; listener: Listener }> = [];
  private everyCallbacks: Array<{ ticks: number; callback: () => void; next: number }> = [];
  private stopped = false;

  bind(ctx: DrillContext): void {
    this.ctx = ctx;
  }

  /** Subscribe to a trainer-bot event; the runner removes it on stop. */
  protected listen(event: string, listener: Listener): void {
    this.ctx.trainer.on(event, listener);
    this.subscriptions.push({ event, listener });
  }

  /** Run `callback` every `ticks` ticks. */
  protected every(ticks: number, callback: () => void): void {
    if (ticks <= 0) return;
    this.everyCallbacks.push({ ticks, callback, next: this.ctx.tick + ticks });
  }

  runScheduled(): void {
    for (const entry of this.everyCallbacks) {
      if (this.ctx.tick >= entry.next) {
        entry.next = this.ctx.tick + entry.ticks;
        entry.callback();
      }
    }
  }

  /** Drill-defined scoring rule (0-100). Defaults to 0 (no score). */
  score(_snapshot: MetricSnapshot): number {
    return 0;
  }

  abstract start(): void;

  onTick(): void {
    /* nothing by default */
  }

  onEvent(_event: DrillEvent): void {
    /* nothing by default */
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    const bot = this.ctx.trainer;
    const off = bot.removeListener?.bind(bot) ?? bot.off?.bind(bot);
    for (const { event, listener } of this.subscriptions) off?.(event, listener);
    this.subscriptions.length = 0;
    this.everyCallbacks = [];
  }
}

export type { DrillMetadata };

export function drillMode(metadata: DrillMetadata, config: DrillConfig): string {
  const requested = typeof config.options?.mode === 'string' ? config.options.mode : undefined;
  if (requested && (!metadata.modes || metadata.modes.includes(requested))) return requested;
  return metadata.defaultMode ?? metadata.modes?.[0] ?? 'default';
}

export function optionNumber(config: DrillConfig, key: string, fallback: number): number {
  const value = config.options?.[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function optionBoolean(config: DrillConfig, key: string, fallback: boolean): boolean {
  const value = config.options?.[key];
  return typeof value === 'boolean' ? value : fallback;
}

export function optionString(config: DrillConfig, key: string, fallback: string): string {
  const value = config.options?.[key];
  return typeof value === 'string' ? value : fallback;
}

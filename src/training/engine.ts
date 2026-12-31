import { Drill, DrillContext, DrillEvent, OpponentHandle, drillMode } from './drill';
import { SessionMetrics, clampScore } from './metrics';
import {
  Capability,
  DifficultyLevel,
  DrillConfig,
  MetricSnapshot,
  SessionResult,
  SessionStatus,
  StudentHandle,
  TrainableBot,
  TrainableEntity,
  clampDifficulty,
} from './types';

export interface DrillRunnerOptions {
  /** The trainer bot — the account this library controls. */
  trainer: TrainableBot;
  /** The trainee: a real player entity, or the sandbox learner. */
  student: StudentHandle;
  drill: Drill;
  /** Sparring-partner handle (the trainer's own body). */
  opponent?: OpponentHandle;
  config?: DrillConfig;
  difficulty?: DifficultyLevel;
  profileId?: string;
  /** True when the run uses the offline sandbox arena instead of a real Minecraft bot. */
  simulated?: boolean;
  capabilities?: Partial<Record<Capability, boolean>>;
  now?: () => number;
  onEvent?: (event: DrillEvent) => void;
  onFinish?: (result: SessionResult) => void;
  /** Ticks after which a student swing without damage counts as a miss. */
  attemptTimeoutTicks?: number;
  /** Ticks without a hit after which a running combo is considered broken. */
  comboWindowTicks?: number;
}

interface PendingSwing {
  tick: number;
}

interface TrainerAttack {
  tick: number;
}

/**
 * Runs one drill and produces a {@link SessionResult}.
 *
 * Responsibilities:
 *  - tick loop and session limits (duration, attempts, target score),
 *  - turning raw server observations into honest student metrics
 *    (swings → attempts, damage on the trainer → hits, damage on the student → damage taken),
 *  - combo bookkeeping with a real timeout,
 *  - trainer side bookkeeping (when the trainer swung, so blocks can be attributed).
 *
 * Drills only contain the skill-specific logic.
 */
export class DrillRunner {
  private readonly metrics: SessionMetrics;
  private readonly context: DrillContext;
  private readonly startedAt: Date;
  private readonly nowFn: () => number;
  private tickCount = 0;
  private pendingSwings: PendingSwing[] = [];
  private trainerAttacks: TrainerAttack[] = [];
  private lastHitTick = -1;
  private lastTrainerHealth: number | null = null;
  private lastStudentHealth: number | null = null;
  private readonly notes: string[] = [];
  private running = false;
  private finishing = false;
  private status: SessionStatus | null = null;
  private finishReason = '';
  private customScore?: (snapshot: MetricSnapshot) => number;
  private result: SessionResult | null = null;
  private readonly attemptTimeout: number;
  private readonly comboWindow: number;
  private readonly durationTicks: number;
  private readonly boundTick: () => void;
  private readonly boundSwing: (...args: unknown[]) => void;
  private readonly boundHurt: (...args: unknown[]) => void;
  private readonly boundBlocked: (...args: unknown[]) => void;

  constructor(private readonly options: DrillRunnerOptions) {
    this.nowFn = options.now ?? (() => Date.now());
    this.startedAt = new Date(this.nowFn());
    this.attemptTimeout = options.attemptTimeoutTicks ?? 4;
    this.comboWindow = options.comboWindowTicks ?? 40;
    const config = options.config ?? {};
    this.durationTicks = config.durationTicks ?? options.drill.metadata.defaultDurationTicks;
    // The metrics object scores through the drill's rule (or a drill-provided override).
    this.metrics = new SessionMetrics({ score: (snapshot) => this.scoreOf(snapshot) });
    this.lastTrainerHealth = options.trainer.health ?? null;
    this.lastStudentHealth = options.student.entity?.health ?? null;

    this.context = {
      trainer: options.trainer,
      student: options.student,
      opponent: options.opponent,
      metrics: this.metrics,
      config,
      mode: drillMode(options.drill.metadata, config),
      difficulty: clampDifficulty(options.difficulty ?? 3),
      simulated: options.simulated ?? false,
      tick: 0,
      elapsedMs: 0,
      attackTrainer: (target) => this.trainerAttack(target),
      holdShield: (state) => this.holdShield(state),
      has: (capability) => options.capabilities?.[capability] ?? true,
      complete: (reason) => this.finish('completed', reason),
      skip: (reason) => this.finish('skipped', reason),
      note: (text) => {
        if (text && !this.notes.includes(text)) this.notes.push(text);
      },
      setScore: (fn) => {
        this.customScore = fn;
      },
      emit: (event) => this.handleEvent(event),
    };
    Object.defineProperty(this.context, 'tick', { get: () => this.tickCount, enumerable: true });
    Object.defineProperty(this.context, 'elapsedMs', {
      get: () => this.nowFn() - this.startedAt.getTime(),
      enumerable: true,
    });

    this.boundTick = () => this.handleTick();
    this.boundSwing = (...args) => this.handleSwing(args[0] as TrainableEntity | undefined);
    this.boundHurt = (...args) => this.handleHurt(args[0] as TrainableEntity | undefined, args[1]);
    this.boundBlocked = (...args) => this.handleBlocked(args[0] as TrainableEntity | undefined);
  }

  get isRunning(): boolean {
    return this.running;
  }

  get tick(): number {
    return this.tickCount;
  }

  get sessionMetrics(): SessionMetrics {
    return this.metrics;
  }

  snapshot(): MetricSnapshot {
    return this.metrics.snapshot();
  }

  currentScore(): number {
    return this.scoreOf(this.metrics.snapshot());
  }

  /** Trainer swings that have not landed yet (used by shield drills). */
  get openTrainerAttacks(): number {
    return this.trainerAttacks.length;
  }

  start(): this {
    if (this.running) return this;
    this.options.drill.bind(this.context);
    this.running = true;
    const trainer = this.options.trainer;
    trainer.on('physicsTick', this.boundTick);
    trainer.on('entitySwingArm', this.boundSwing);
    trainer.on('entityHurt', this.boundHurt);
    trainer.on('entityHurtBlocked', this.boundBlocked);
    this.options.drill.start();
    return this;
  }

  /** True once the session has ended (duration, attempts, target or a manual stop). */
  get finished(): boolean {
    return this.result !== null || this.finishing;
  }

  /** The finished session, or `null` while it is still running. */
  get outcome(): SessionResult | null {
    return this.result;
  }

  /** Stop the session and produce the result (idempotent). */
  stop(reason = 'stopped by user'): SessionResult {
    if (!this.result) this.finish('aborted', reason);
    return this.result!;
  }

  private finish(status: SessionStatus, reason: string): void {
    if (this.finishing) return;
    this.finishing = true;
    this.status = status;
    this.finishReason = reason;
    if (status === 'skipped' && reason) this.notes.push(reason);
    this.teardown();
  }

  private teardown(): void {
    if (this.running) {
      this.running = false;
      const trainer = this.options.trainer;
      const off = trainer.removeListener?.bind(trainer) ?? trainer.off?.bind(trainer);
      off?.('physicsTick', this.boundTick);
      off?.('entitySwingArm', this.boundSwing);
      off?.('entityHurt', this.boundHurt);
      off?.('entityHurtBlocked', this.boundBlocked);
      try {
        this.options.drill.stop();
      } catch {
        /* a broken drill must never block cleanup */
      }
    }
    if (!this.result) {
      this.result = this.buildResult();
      this.options.onFinish?.(this.result);
    }
  }

  private buildResult(): SessionResult {
    const status = this.status ?? 'aborted';
    // Score first: a drill's scoring rule may record derived numbers (stage timings, best chain …)
    // as extras, and those must appear in the stored snapshot.
    const score = status === 'skipped' ? 0 : this.scoreOf(this.metrics.snapshot());
    const snapshot = this.metrics.snapshot();
    return {
      id: `${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`,
      drillId: this.options.drill.metadata.id,
      drillName: this.options.drill.metadata.name,
      category: this.options.drill.metadata.category,
      profileId: this.options.profileId ?? 'sandbox',
      difficulty: clampDifficulty(this.options.difficulty ?? 3),
      startedAt: this.startedAt.toISOString(),
      finishedAt: new Date(this.nowFn()).toISOString(),
      durationTicks: this.tickCount,
      status,
      score,
      metrics: snapshot,
      notes: [...this.notes, ...(this.finishReason ? [this.finishReason] : [])],
      simulated: this.options.simulated ?? false,
    };
  }

  private scoreOf(snapshot: MetricSnapshot): number {
    const fn = this.customScore ?? ((value: MetricSnapshot) => this.options.drill.score(value));
    return clampScore(fn(snapshot));
  }

  private handleTick(): void {
    if (!this.running || this.finishing) return;
    this.tickCount += 1;
    this.metrics.noteTick(this.tickCount);

    // A swing that produced no damage within the window is a miss. Otherwise clicking into the
    // air would look like perfect accuracy.
    const cutoff = this.tickCount - this.attemptTimeout;
    while (this.pendingSwings.length > 0 && this.pendingSwings[0].tick <= cutoff) {
      this.pendingSwings.shift();
      this.metrics.miss();
      this.handleEvent({ type: 'miss' });
    }
    // Trainer swings that never connected are not student stats, just drop them.
    while (this.trainerAttacks.length > 0 && this.trainerAttacks[0].tick <= cutoff) {
      this.trainerAttacks.shift();
    }

    // Track health deltas so damage numbers are real deltas, not "20 minus health".
    const trainerHealth = this.options.trainer.health;
    const studentHealth = this.options.trainer.entities?.[String(this.options.student.id)]?.health ?? this.options.student.entity?.health;
    if (typeof trainerHealth === 'number') this.lastTrainerHealth = trainerHealth;
    if (typeof studentHealth === 'number') this.lastStudentHealth = studentHealth;

    if (this.metrics.comboCurrent > 0 && this.tickCount - this.lastHitTick > this.comboWindow) {
      this.metrics.comboBreak(this.tickCount);
      this.handleEvent({ type: 'message', text: 'combo window elapsed' });
    }

    try {
      this.options.drill.onTick();
      this.options.drill.runScheduled();
    } catch (error) {
      this.finish('failed', `drill threw: ${(error as Error).message}`);
      return;
    }

    const config = this.options.config ?? {};
    if (this.durationTicks > 0 && this.tickCount >= this.durationTicks) {
      this.finish('completed', `duration reached (${this.durationTicks} ticks)`);
      return;
    }
    if (config.maxAttempts && this.metrics.attempts >= config.maxAttempts) {
      this.finish('completed', `attempt limit reached (${config.maxAttempts})`);
      return;
    }
    if (config.targetScore && this.scoreOf(this.metrics.snapshot()) >= config.targetScore) {
      this.finish('completed', `target score reached (${config.targetScore})`);
    }
  }

  /** The trainer (this bot) swings at the student. */
  private trainerAttack(target?: TrainableEntity): void {
    const resolved = target ?? this.options.student.entity;
    if (!resolved || !this.options.trainer.attack) return;
    this.trainerAttacks.push({ tick: this.tickCount });
    try {
      this.options.trainer.attack(resolved);
    } catch (error) {
      this.context.note(`trainer attack failed: ${(error as Error).message}`);
    }
  }

  private holdShield(state: boolean): void {
    const trainer = this.options.trainer;
    if (!trainer.activateItem || !trainer.deactivateItem) return;
    if (state) trainer.activateItem();
    else trainer.deactivateItem();
  }

  private handleSwing(entity: TrainableEntity | undefined): void {
    if (!this.running || !entity) return;
    if (entity.id !== this.options.student.id) return;
    // A new swing while an earlier one is still unresolved means the earlier one missed.
    while (this.pendingSwings.length > 0) {
      this.pendingSwings.shift();
      this.metrics.miss();
      this.handleEvent({ type: 'miss' });
    }
    this.metrics.attempt();
    this.pendingSwings.push({ tick: this.tickCount });
    this.handleEvent({ type: 'message', text: 'student swing' });
  }

  private handleHurt(entity: TrainableEntity | undefined, source?: unknown): void {
    if (!this.running || !entity) return;
    const trainerEntity = this.options.trainer.entity;
    const student = this.options.student;

    // Compare by id, not identity: the sandbox and mineflayer both hand out several wrappers for
    // the same entity, so object identity is not a reliable test.
    if (trainerEntity && entity.id === trainerEntity.id) {
      // The student landed a hit on the trainer.
      const previous = this.lastTrainerHealth ?? this.options.trainer.health ?? 20;
      const current = this.options.trainer.health ?? previous;
      const dealt = Math.max(0, round2(previous - current));
      this.lastTrainerHealth = current;
      this.metrics.damage(dealt, 0);
      this.takePendingHit(entity);
      return;
    }

    if (entity.id === student.id) {
      // The trainer landed a hit on the student.
      const previous = this.lastStudentHealth ?? 20;
      const current = typeof entity.health === 'number' ? entity.health : previous;
      const taken = Math.max(0, round2(previous - current));
      this.lastStudentHealth = current;
      this.metrics.damage(0, taken);
      // Damage on the student consumes a pending trainer swing (it connected).
      if (this.trainerAttacks.length > 0) this.trainerAttacks.shift();
      this.handleEvent({ type: 'hurt', amount: taken, source: source as TrainableEntity | undefined });
    }
  }

  private takePendingHit(entity: TrainableEntity): void {
    if (this.pendingSwings.length === 0) return;
    this.pendingSwings.shift();
    this.metrics.hit();
    this.metrics.comboHit(this.tickCount);
    this.lastHitTick = this.tickCount;
    this.handleEvent({ type: 'hit', target: entity });
  }

  /**
   * A shield blocked a hit. `blockedEntity` is whoever owned the shield:
   *  - the student → the student blocked the trainer's attack (a successful defence),
   *  - the trainer → the student's swing was absorbed (not a hit).
   */
  private handleBlocked(blockedEntity?: TrainableEntity): void {
    if (!this.running) return;
    const student = this.options.student;
    if (!blockedEntity) return;
    if (blockedEntity.id === student.id) {
      this.trainerAttacks.shift();
      this.metrics.addExtra('studentBlocks', 1);
      this.handleEvent({ type: 'studentBlocked' });
      return;
    }
    if (this.pendingSwings.length > 0) {
      this.pendingSwings.shift();
      this.metrics.miss();
      this.metrics.addExtra('blockedByTrainer', 1);
      this.handleEvent({ type: 'blocked' });
    }
  }

  private handleEvent(event: DrillEvent): void {
    this.options.onEvent?.(event);
    if (!this.running) return;
    try {
      this.options.drill.onEvent(event);
    } catch {
      /* drill handlers must not break the tick loop */
    }
  }
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

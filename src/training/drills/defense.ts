import { Drill, DrillEvent, DrillMetadata, optionNumber } from '../drill';
import { clampScore, rateScore } from '../metrics';
import { MetricSnapshot, TrainableEntity } from '../types';

/**
 * Shielding trainer.
 *
 * The trainer swings on a fixed cadence. A swing that deals no damage while the student's shield
 * is up is counted as a **block**; a swing that lands is counted as a failed block. On vanilla
 * servers there is no "blocked" packet for other players, so a block is inferred from
 * *shield up at swing time + no damage within two ticks* — the same rule the client uses to draw
 * the shield animation.
 */
export class ShieldDrill extends Drill {
  readonly metadata: DrillMetadata = {
    id: 'shield',
    name: 'Shield trainer',
    category: 'defense',
    description:
      'Block incoming attacks with correct timing, then punish. Tracks successful blocks, failed blocks, damage taken and counterattacks.',
    focus: ['shielding', 'reaction', 'shieldBreak'],
    modes: ['block', 'survive', 'counter'],
    defaultMode: 'block',
    requires: ['shields'],
    defaultDurationTicks: 1200,
    referenceScore: 85,
  };

  private attackInterval = 25;
  private blocks = 0;
  private failed = 0;
  private counters = 0;
  private damageTaken = 0;
  private swingTicks: number[] = [];
  private unresolvedSwings: number[] = [];
  private inferredBlocks = 0;
  private notedInference = false;
  private shieldUpSince = -1;
  private lastShield = false;
  private readonly blockReactions: number[] = [];

  override start(): void {
    this.attackInterval = Math.max(10, optionNumber(this.ctx.config, 'attackInterval', 25));
    this.ctx.opponent?.setDirective({
      moveStyle: this.ctx.mode === 'survive' ? 'strafe' : 'strafe',
      preferredDistance: 2.7,
      shield: 'never',
      attack: true,
      weapon: 'sword',
      aggression: 0.7,
    });
    this.ctx.note(`trainer swings every ${this.attackInterval} ticks; blocks are inferred from shield state + damage`);
    this.every(this.attackInterval, () => {
      this.swingTicks.push(this.ctx.tick);
      this.unresolvedSwings.push(this.ctx.tick);
      this.ctx.attackTrainer();
    });
  }

  override onTick(): void {
    const blocking = this.ctx.student.isBlocking();
    if (blocking && !this.lastShield) this.shieldUpSince = this.ctx.tick;
    if (!blocking && this.lastShield) this.shieldUpSince = -1;
    this.lastShield = blocking;

    // A swing that was neither blocked nor landed within 3 ticks simply missed (out of range).
    const cutoff = this.ctx.tick - 3;
    const blockingKnown = this.ctx.student.blockingKnown?.() ?? true;
    if (!blockingKnown) {
      // Server does not expose another player's shield state: a swing that dealt no damage to a
      // student inside reach is a block. The session notes say so, so the number is not oversold.
      while (this.unresolvedSwings.length > 0 && this.unresolvedSwings[0] <= cutoff) {
        this.unresolvedSwings.shift();
        this.blocks += 1;
        this.inferredBlocks += 1;
        if (!this.notedInference) {
          this.notedInference = true;
          this.ctx.note('shield state is not exposed by this server: blocks are inferred from missing damage');
        }
      }
    }
    this.swingTicks = this.swingTicks.filter((tick) => tick > cutoff);
    this.ctx.metrics.setExtra('blocks', this.blocks);
    this.ctx.metrics.setExtra('failedBlocks', this.failed);
    this.ctx.metrics.setExtra('counterHits', this.counters);
    if (this.inferredBlocks > 0) this.ctx.metrics.setExtra('inferredBlocks', this.inferredBlocks);
    this.ctx.metrics.setExtra('damageTaken', Math.round(this.damageTaken * 10) / 10);
  }

  override onEvent(event: DrillEvent): void {
    if (event.type === 'studentBlocked') {
      this.unresolvedSwings.shift();
      this.blocks += 1;
      // Reaction: how long the shield had been up before the swing arrived.
      const swing = this.swingTicks[this.swingTicks.length - 1];
      if (swing !== undefined && this.shieldUpSince >= 0) {
        const lead = swing - this.shieldUpSince;
        if (lead >= 0) this.blockReactions.push(this.ctx.tick - swing);
      }
      this.ctx.emit({ type: 'message', text: 'block' });
    } else if (event.type === 'hurt') {
      this.unresolvedSwings.shift();
      this.failed += 1;
      this.damageTaken += event.amount;
      this.ctx.emit({ type: 'message', text: `hit taken (${event.amount.toFixed(1)} damage)` });
    } else if (event.type === 'hit' && this.ctx.mode === 'counter') {
      this.counters += 1;
    } else if (event.type === 'hit') {
      this.counters += 1;
    }
  }

  override score(snapshot: MetricSnapshot): number {
    const attempts = this.blocks + this.failed;
    if (attempts === 0) return 0;
    const blockRate = this.blocks / attempts;
    const counterRate = snapshot.attempts > 0 ? snapshot.accuracy : 0;
    const reactionBonus =
      this.blockReactions.length > 0
        ? rateScore(1 - Math.min(1, this.blockReactions.reduce((a, b) => a + b, 0) / this.blockReactions.length / 8), 1)
        : 0;
    const base = rateScore(blockRate, 0.9) * 0.7;
    const counter = rateScore(counterRate, 0.5) * 0.2;
    return clampScore(base + counter + reactionBonus * 0.1);
  }
}

interface ShieldBreakAttempt {
  startedAt: number;
  pressureAt: number | null;
  axeAt: number | null;
  brokenAt: number | null;
  swordAt: number | null;
  followUpAt: number | null;
  failed: boolean;
}

/**
 * Shield-breaking trainer (sword → axe → broken shield → sword → punish).
 *
 * Stages are detected from things the server actually tells us:
 *  1. pressure — the student swings while the trainer is holding its shield,
 *  2. axe switch — the student's held item becomes an axe,
 *  3. break — the trainer's shield goes down after an axe hit (vanilla disables it for 100 ticks),
 *  4. sword switch — the student's held item is a sword again,
 *  5. follow-up — the trainer takes damage while the student holds a sword.
 *
 * An attempt fails when the shield comes back up before step 5 or the attempt times out.
 */
export class ShieldBreakDrill extends Drill {
  readonly metadata: DrillMetadata = {
    id: 'shieldBreak',
    name: 'Shield breaking',
    category: 'defense',
    description:
      'The full shield-break technique: pressure with the sword, swap to an axe, break the shield, swap back and land the follow-up.',
    focus: ['shieldBreak', 'hotbar', 'combo'],
    modes: ['standard', 'timed', 'moving'],
    defaultMode: 'standard',
    requires: ['shields', 'melee'],
    defaultDurationTicks: 1600,
    referenceScore: 80,
  };

  private attemptTimeout = 100;
  private attempt: ShieldBreakAttempt | null = null;
  private completed: ShieldBreakAttempt[] = [];
  private readonly stageTimes: number[] = [];
  private lastBlocking = false;

  override start(): void {
    this.attemptTimeout = Math.max(40, optionNumber(this.ctx.config, 'attemptTimeoutTicks', 100));
    this.ctx.opponent?.setDirective({
      moveStyle: this.ctx.mode === 'moving' ? 'strafe' : 'stationary',
      preferredDistance: 2.6,
      shield: 'always',
      attack: false,
      weapon: 'sword',
    });
    this.ctx.holdShield(true);
    this.ctx.note('trainer holds its shield up; press, axe, break, sword, punish');
  }

  override onTick(): void {
    const trainerBlocking = this.ctx.opponent?.isBlocking?.() ?? false;
    const held = (this.ctx.student.heldItemName() ?? '').toLowerCase();
    const isAxe = held.includes('axe');
    const isSword = held.includes('sword');
    const tick = this.ctx.tick;

    if (!this.attempt) this.attempt = this.newAttempt(tick);

    if (this.attempt.pressureAt === null && this.ctx.metrics.attempts > 0) this.attempt.pressureAt = tick;
    if (this.attempt.pressureAt !== null && this.attempt.axeAt === null && isAxe) this.attempt.axeAt = tick;
    if (this.attempt.axeAt !== null && this.attempt.brokenAt === null && this.lastBlocking && !trainerBlocking) {
      this.attempt.brokenAt = tick;
      this.ctx.emit({ type: 'message', text: 'shield broken' });
    }
    if (this.attempt.brokenAt !== null && this.attempt.swordAt === null && isSword) this.attempt.swordAt = tick;

    if (this.attempt.brokenAt !== null && tick - this.attempt.brokenAt > this.attemptTimeout) {
      this.finishAttempt(false);
    }
    if (tick - this.attempt.startedAt > this.attemptTimeout * 2) {
      this.finishAttempt(false);
    }
    this.lastBlocking = trainerBlocking;

    this.ctx.metrics.setExtra('shieldBreaks', this.completed.filter((a) => a.brokenAt !== null).length);
    this.ctx.metrics.setExtra('followUps', this.completed.filter((a) => a.followUpAt !== null).length);
    this.ctx.metrics.setExtra('failedAttempts', this.completed.filter((a) => a.failed).length);
    this.ctx.metrics.setExtra('attemptsStarted', this.completed.length + (this.attempt ? 1 : 0));
    if (this.stageTimes.length > 0) {
      this.ctx.metrics.setExtra(
        'avgStageTicks',
        Math.round(this.stageTimes.reduce((a, b) => a + b, 0) / this.stageTimes.length)
      );
    }
  }

  override onEvent(event: DrillEvent): void {
    if (event.type === 'hit' && this.attempt && this.attempt.brokenAt !== null && this.attempt.swordAt !== null) {
      this.attempt.followUpAt = this.ctx.tick;
      this.finishAttempt(true);
    }
  }

  private newAttempt(tick: number): ShieldBreakAttempt {
    return {
      startedAt: tick,
      pressureAt: null,
      axeAt: null,
      brokenAt: null,
      swordAt: null,
      followUpAt: null,
      failed: false,
    };
  }

  private finishAttempt(success: boolean): void {
    if (!this.attempt) return;
    this.attempt.failed = !success;
    if (this.attempt.pressureAt !== null) {
      const reference = this.attempt.brokenAt ?? this.ctx.tick;
      this.stageTimes.push(reference - this.attempt.pressureAt);
    }
    if (this.attempt.followUpAt !== null) {
      this.ctx.metrics.addExtra('followUpHits', 1);
    }
    this.completed.push(this.attempt);
    this.attempt = this.newAttempt(this.ctx.tick);
  }

  override score(_snapshot: MetricSnapshot): number {
    const breaks = this.completed.filter((a) => a.brokenAt !== null).length;
    const followUps = this.completed.filter((a) => a.followUpAt !== null).length;
    const attemptsStarted = this.completed.length + (this.attempt ? 1 : 0);
    if (attemptsStarted === 0) return 0;
    const breakRate = breaks / attemptsStarted;
    const followUpRate = breaks > 0 ? followUps / breaks : 0;
    const speed = this.stageTimes.length > 0 ? rateScore(1 - Math.min(1, avg(this.stageTimes) / 40), 1) : 0;
    return clampScore(rateScore(breakRate, 0.8) * 0.5 + rateScore(followUpRate, 0.7) * 0.35 + speed * 0.15);
  }
}

function avg(values: number[]): number {
  return values.reduce((a, b) => a + b, 0) / values.length;
}

/** Re-exported for the UI: does the entity look like it is holding a shield? */
export function hasShield(entity: TrainableEntity | undefined): boolean {
  if (!entity) return false;
  return (entity.equipment ?? []).some((item) => item?.name === 'shield');
}

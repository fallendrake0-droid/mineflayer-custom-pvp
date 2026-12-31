import { ATTACK_REACH, measureAim } from '../geometry';
import { Drill, DrillEvent, DrillMetadata, optionNumber } from '../drill';
import { clampScore, rateScore } from '../metrics';
import { MetricSnapshot, TrainableEntity } from '../types';

/**
 * Movement trainer.
 *
 * Modes:
 *  - `strafe` — keep lateral movement while inside the danger zone. The trainer holds its distance
 *    and swings; the drill samples the student's horizontal velocity every tick.
 *  - `knockback` — after being hit, get back into reach as fast as possible. Every hit starts a
 *    recovery measurement that ends when the student is within reach again.
 *  - `burst` — move in, hit, move out. A burst is a hit thrown while the student was inside reach
 *    and left within 8 ticks.
 *
 * Only server-visible signals are used: the student's velocity and position from entity updates.
 * Key presses of another player are never visible, so the drill never claims to know which keys
 * were pressed — W-tap timing shows up as *distance changes*, not as a key log.
 */
export class MovementDrill extends Drill {
  readonly metadata: DrillMetadata = {
    id: 'movement',
    name: 'Movement & strafing',
    category: 'movement',
    description:
      'Strafe while in the danger zone, recover from knockback and burst in and out. Measures lateral speed, distance control and knockback recovery time.',
    focus: ['movement', 'spacing'],
    modes: ['strafe', 'knockback', 'burst'],
    defaultMode: 'strafe',
    requires: ['melee'],
    defaultDurationTicks: 1000,
    referenceScore: 80,
  };

  private dangerZone = 3.6;
  private movingTicks = 0;
  private lateralTicks = 0;
  private samples = 0;
  private readonly recoveries: number[] = [];
  private recoveryStart: number | null = null;
  private burstStart: number | null = null;
  private bursts = 0;
  private burstHits = 0;

  override start(): void {
    this.dangerZone = optionNumber(this.ctx.config, 'dangerZone', ATTACK_REACH + 0.6);
    this.ctx.opponent?.setDirective({
      moveStyle: this.ctx.mode === 'knockback' ? 'circle' : 'strafe',
      preferredDistance: 2.8,
      shield: 'auto',
      attack: true,
      weapon: 'sword',
      aggression: 0.65,
    });
    this.ctx.note(`danger zone < ${this.dangerZone.toFixed(2)} blocks; mode ${this.ctx.mode}`);
  }

  override onTick(): void {
    const student = this.ctx.student.entity;
    const trainer = this.ctx.trainer.entity;
    if (!student || !trainer) return;
    const aim = measureAim({ entity: trainer as TrainableEntity }, student);
    if (!aim) return;
    this.samples += 1;
    const velocity = student.velocity ?? { x: 0, y: 0, z: 0 };
    const speed = Math.hypot(velocity.x, velocity.z);
    const inDanger = aim.distance <= this.dangerZone;
    if (speed > 0.08) this.movingTicks += 1;
    // Lateral = movement roughly perpendicular to the line to the trainer.
    if (inDanger && speed > 0.08) {
      const dx = trainer.position.x - student.position.x;
      const dz = trainer.position.z - student.position.z;
      const norm = Math.hypot(dx, dz) || 1;
      const approach = (velocity.x * dx + velocity.z * dz) / norm;
      const lateral = Math.abs(speed - Math.abs(approach));
      if (lateral > 0.03) this.lateralTicks += 1;
    }
    // A recovery only starts on a knockback (see onEvent); it ends when the student is back in reach.
    if (aim.distance <= ATTACK_REACH && this.recoveryStart !== null) {
      this.recoveries.push(this.ctx.tick - this.recoveryStart);
      this.recoveryStart = null;
    }

    if (this.ctx.mode === 'burst') {
      if (aim.distance <= ATTACK_REACH && this.burstStart === null) this.burstStart = this.ctx.tick;
      else if (aim.distance > this.dangerZone && this.burstStart !== null) {
        const held = this.ctx.tick - this.burstStart;
        if (held <= 8) this.bursts += 1;
        this.burstStart = null;
      }
    }

    this.ctx.metrics.setExtra('speed', Math.round(speed * 100) / 100);
    this.ctx.metrics.setExtra('distance', Math.round(aim.distance * 100) / 100);
    this.ctx.metrics.setExtra(
      'lateralRatio',
      this.samples > 0 ? Math.round((this.lateralTicks / this.samples) * 1000) / 1000 : 0
    );
    if (this.recoveries.length > 0) {
      this.ctx.metrics.setExtra('avgRecoveryTicks', Math.round(avg(this.recoveries)));
    }
    this.ctx.metrics.setExtra('bursts', this.bursts);
  }

  override onEvent(event: DrillEvent): void {
    if (event.type === 'hurt' && this.ctx.mode === 'knockback') {
      this.recoveryStart = this.ctx.tick;
    }
    if (event.type === 'hit' && this.ctx.mode === 'burst') this.burstHits += 1;
  }

  override score(snapshot: MetricSnapshot): number {
    if (this.samples === 0) return 0;
    const mobility = this.movingTicks / this.samples;
    const lateral = this.lateralTicks / this.samples;
    const recovery =
      this.recoveries.length > 0 ? rateScore(1 - Math.min(1, avg(this.recoveries) / 20), 1) : 0;
    const burstScore = this.bursts > 0 ? rateScore(this.bursts / Math.max(1, this.burstHits), 0.6) : 0;
    const damageRatio =
      snapshot.damageTaken + snapshot.damageDealt > 0
        ? snapshot.damageDealt / (snapshot.damageDealt + snapshot.damageTaken)
        : 0;
    const weights =
      this.ctx.mode === 'knockback'
        ? { mobility: 0.2, lateral: 0.15, recovery: 0.4, burst: 0, damage: 0.25 }
        : this.ctx.mode === 'burst'
          ? { mobility: 0.15, lateral: 0.15, recovery: 0.1, burst: 0.4, damage: 0.2 }
          : { mobility: 0.2, lateral: 0.4, recovery: 0.1, burst: 0, damage: 0.3 };
    return clampScore(
      rateScore(mobility, 0.7) * weights.mobility +
        rateScore(lateral, 0.5) * weights.lateral +
        recovery * weights.recovery +
        burstScore * weights.burst +
        rateScore(damageRatio, 0.6) * weights.damage
    );
  }
}

/**
 * Reaction trainer.
 *
 * The trainer attacks at randomised intervals (a real stimulus, not a countdown). The drill measures
 * how long the student takes to answer with **any** valid defence — shield up, or stepping out of
 * reach — and how often the answer arrived before the hit landed.
 */
export class ReactionDrill extends Drill {
  readonly metadata: DrillMetadata = {
    id: 'reaction',
    name: 'Reaction trainer',
    category: 'reaction',
    description:
      'React to unpredictable attacks: block or step out of reach in time. Reports median, mean and best reaction time from real stimuli.',
    focus: ['reaction', 'shielding', 'movement'],
    modes: ['defend', 'punish'],
    defaultMode: 'defend',
    requires: ['melee'],
    defaultDurationTicks: 900,
    referenceScore: 80,
  };

  private minInterval = 20;
  private maxInterval = 55;
  private stimulusTick: number | null = null;
  private stimulusDistance = 0;
  private lastBlocking = false;
  private responded = 0;
  private missed = 0;
  private punishHits = 0;
  private nextStimulusAt = 0;

  override start(): void {
    this.minInterval = Math.max(8, optionNumber(this.ctx.config, 'minIntervalTicks', 20));
    this.maxInterval = Math.max(this.minInterval + 5, optionNumber(this.ctx.config, 'maxIntervalTicks', 55));
    this.ctx.opponent?.setDirective({
      moveStyle: 'strafe',
      preferredDistance: 2.7,
      shield: 'never',
      attack: true,
      weapon: 'sword',
      aggression: 0.8,
    });
    this.nextStimulusAt = this.ctx.tick + this.rollInterval();
  }

  /** Randomised stimulus interval, re-rolled after every swing so it cannot be anticipated. */
  private rollInterval(): number {
    return this.minInterval + Math.floor(Math.random() * (this.maxInterval - this.minInterval));
  }

  override onTick(): void {
    if (this.ctx.tick >= this.nextStimulusAt) {
      if (this.stimulusTick !== null) this.missed += 1; // previous stimulus unanswered
      this.stimulusTick = this.ctx.tick;
      this.stimulusDistance = this.distance() ?? 0;
      this.ctx.attackTrainer();
      this.nextStimulusAt = this.ctx.tick + this.rollInterval();
    }
    const student = this.ctx.student;
    const blocking = student.isBlocking();
    const distance = this.distance();
    // A defence only counts when it *changed*: raising the shield or stepping out of reach.
    const raisedShield = blocking && !this.lastBlocking;
    const steppedOut = distance !== null && distance > ATTACK_REACH && this.stimulusDistance <= ATTACK_REACH;
    this.lastBlocking = blocking;
    const stimulus = this.stimulusTick;
    if (stimulus !== null) {
      const elapsed = this.ctx.tick - stimulus;
      if (elapsed > 0 && (raisedShield || steppedOut)) {
        const ms = this.ctx.metrics.reaction(elapsed);
        this.responded += 1;
        this.ctx.metrics.setExtra('lastReactionMs', ms);
        this.stimulusTick = null;

      }
    }
    this.ctx.metrics.setExtra('responses', this.responded);
    this.ctx.metrics.setExtra('punishHits', this.punishHits);
    this.ctx.metrics.setExtra('missedStimuli', this.missed);
    this.ctx.metrics.setExtra('blocking', blocking ? 1 : 0);
  }

  override onEvent(event: DrillEvent): void {
    if (event.type === 'hurt') {
      this.missed += 1;
      this.stimulusTick = null;
    }
    if (event.type === 'hit') this.punishHits += 1;
  }

  private distance(): number | null {
    const student = this.ctx.student.entity;
    const trainer = this.ctx.trainer.entity;
    if (!student || !trainer) return null;
    return Math.hypot(student.position.x - trainer.position.x, student.position.z - trainer.position.z);
  }

  override score(snapshot: MetricSnapshot): number {
    const total = this.responded + this.missed;
    if (total === 0) return 0;
    const rate = this.responded / total;
    const median = snapshot.reaction.medianMs;
    const speed = median === null ? 0 : rateScore(1 - Math.min(1, median / 600), 1);
    const punish = this.ctx.mode === 'punish' ? rateScore(this.punishHits / Math.max(1, total), 0.5) * 0.15 : 0;
    return clampScore(rateScore(rate, 0.9) * 0.6 + speed * 0.3 + rateScore(snapshot.accuracy, 0.6) * 0.1 + punish);
  }
}

function avg(values: number[]): number {
  return values.reduce((a, b) => a + b, 0) / values.length;
}

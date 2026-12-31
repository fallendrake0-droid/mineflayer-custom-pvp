import { ATTACK_REACH, measureAim } from '../geometry';
import { Drill, DrillMetadata, optionNumber } from '../drill';
import { clampScore, rateScore } from '../metrics';
import { MetricSnapshot, TrainableEntity } from '../types';

/**
 * Spacing trainer.
 *
 * The student's distance to the trainer is sampled every tick and classified against the real
 * attack reach used by the combat engine (eye-to-hitbox, 3 blocks):
 *
 *  - **optimal** — inside their own reach, near the edge (default 2.4–3.0 blocks),
 *  - **too close** — inside the trainer's reach with no margin (trainer can hit first),
 *  - **too far** — outside reach, cannot punish.
 *
 * The score is the share of ticks spent in the optimal band, so it cannot be farmed by standing
 * still: the trainer keeps moving and attacking.
 */
export class SpacingDrill extends Drill {
  readonly metadata: DrillMetadata = {
    id: 'spacing',
    name: 'Spacing trainer',
    category: 'spacing',
    description:
      'Hold the optimal fighting distance: inside your reach, outside theirs. Warns on too close / too far and scores time in the optimal band.',
    focus: ['spacing', 'movement'],
    modes: ['hold', 'punish'],
    defaultMode: 'hold',
    requires: ['melee'],
    defaultDurationTicks: 1200,
    referenceScore: 85,
  };

  private optimalMin = 2.4;
  private optimalMax = 3;
  private tooClose = 0;
  private tooFar = 0;
  private optimal = 0;
  private samples = 0;
  private punishHits = 0;
  private lastWarningTick = -100;

  override start(): void {
    this.optimalMin = optionNumber(this.ctx.config, 'optimalMin', 2.4);
    this.optimalMax = optionNumber(this.ctx.config, 'optimalMax', ATTACK_REACH);
    this.ctx.opponent?.setDirective({
      moveStyle: this.ctx.mode === 'punish' ? 'strafe' : 'auto',
      preferredDistance: 2.9,
      shield: 'auto',
      attack: true,
      weapon: 'sword',
      aggression: 0.6,
    });
    this.ctx.note(
      `optimal band ${this.optimalMin.toFixed(2)}–${this.optimalMax.toFixed(2)} blocks (reach ${ATTACK_REACH})`
    );
    this.listen('entityHurt', ((entity: TrainableEntity) => {
      const student = this.ctx.student.entity;
      if (student && entity.id === student.id) {
        this.ctx.note('hit taken in the optimal-spacing drill');
      }
    }) as (...args: unknown[]) => void);
  }

  override onTick(): void {
    const student = this.ctx.student.entity;
    const trainer = this.ctx.trainer.entity;
    if (!student || !trainer) return;
    const aim = measureAim({ entity: trainer as TrainableEntity }, student as TrainableEntity);
    if (!aim) return;

    this.samples += 1;
    const distance = aim.distance;
    if (distance < this.optimalMin) {
      this.tooClose += 1;
      this.warn('too close — the trainer can hit you first');
    } else if (distance > this.optimalMax) {
      this.tooFar += 1;
      this.warn('too far — out of your reach');
    } else {
      this.optimal += 1;
    }

    this.ctx.metrics.setExtra('optimalTicks', this.optimal);
    this.ctx.metrics.setExtra('tooCloseTicks', this.tooClose);
    this.ctx.metrics.setExtra('tooFarTicks', this.tooFar);
    this.ctx.metrics.setExtra('samples', this.samples);
    this.ctx.metrics.setExtra('distance', Math.round(distance * 100) / 100);
  }

  override onEvent(event: { type: string }): void {
    if (event.type === 'hit') this.punishHits += 1;
  }

  private warn(text: string): void {
    if (this.ctx.tick - this.lastWarningTick < 40) return;
    this.lastWarningTick = this.ctx.tick;
    this.ctx.emit({ type: 'message', text });
  }

  override score(snapshot: MetricSnapshot): number {
    if (this.samples === 0) return 0;
    const optimality = this.optimal / this.samples;
    const tooCloseShare = this.tooClose / this.samples;
    const punish = snapshot.attempts > 0 ? rateScore(snapshot.accuracy, 0.6) : 0;
    // Getting hit while too close is the mistake spacing training exists to fix.
    const penalties = clampScore(tooCloseShare * 60);
    const base = rateScore(optimality, 0.8) - penalties * 0.4;
    const blended = base * 0.75 + punish * 0.25;
    this.ctx.metrics.setExtra('punishHits', this.punishHits);
    return clampScore(blended);
  }
}

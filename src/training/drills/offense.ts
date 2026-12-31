import { Drill, DrillEvent, DrillMetadata, optionNumber } from '../drill';
import { clampScore, rateScore } from '../metrics';
import { MetricSnapshot, TrainableEntity } from '../types';

/**
 * Combo / "torture chamber" trainer.
 *
 * The trainer fights back hard: it shields between hits, strafes out of reach and punishes every
 * dropped combo. The student's job is to keep pressure — consecutive hits without a break.
 *
 * Everything reported here comes from the runner's hit/miss bookkeeping (a hit is a swing that
 * damaged the trainer; a break is {@link COMBO_WINDOW} ticks without one) plus the measured
 * knockback distance after each hit.
 */
export class ComboDrill extends Drill {
  readonly metadata: DrillMetadata = {
    id: 'combo',
    name: 'Combo chamber',
    category: 'offense',
    description:
      'Keep the pressure on a defensive trainer: consecutive hits, combo duration, knockback control and breaks. Difficulty scales the trainer aggression.',
    focus: ['combo', 'spacing'],
    modes: ['pressure', 'punish'],
    defaultMode: 'pressure',
    requires: ['melee'],
    defaultDurationTicks: 1400,
    referenceScore: 85,
  };

  private lastHitDistance: number | null = null;
  private knockbackSamples: number[] = [];
  private bestChain = 0;
  private breaks = 0;
  private lastComboValue = 0;
  private landed = 0;

  override start(): void {
    const aggression = this.ctx.mode === 'punish' ? 0.9 : 0.75;
    this.ctx.opponent?.setDirective({
      moveStyle: 'strafe',
      preferredDistance: optionNumber(this.ctx.config, 'preferredDistance', 2.8),
      shield: 'auto',
      attack: true,
      weapon: 'sword',
      aggression,
    });
    this.ctx.note(`trainer aggression ${aggression.toFixed(2)}; combo window ${this.ctx.config.options?.comboWindowTicks ?? 40} ticks`);
  }

  override onTick(): void {
    const student = this.ctx.student.entity;
    const trainer = this.ctx.trainer.entity;
    if (student && trainer) {
      const dx = trainer.position.x - student.position.x;
      const dz = trainer.position.z - student.position.z;
      const distance = Math.hypot(dx, dz);
      if (this.lastHitDistance !== null) {
        // Knockback pushes the trainer away from the student; measure it while it is still fresh.
        const pushed = distance - this.lastHitDistance;
        if (pushed > 0.05) {
          this.knockbackSamples.push(pushed);
          this.lastHitDistance = distance;
        } else if (pushed < -0.05) {
          this.lastHitDistance = distance;
        }
      } else {
        this.lastHitDistance = distance;
      }
      this.ctx.metrics.setExtra('distance', Math.round(distance * 100) / 100);
    }

    const current = this.ctx.metrics.comboCurrent;
    if (current === 0 && this.lastComboValue > 0) this.breaks += 1;
    this.lastComboValue = current;
    this.ctx.metrics.setExtra('comboChain', current);
    this.ctx.metrics.setExtra('comboBreaks', this.breaks);
    if (current > this.bestChain) this.bestChain = current;
  }

  override onEvent(event: DrillEvent): void {
    if (event.type === 'hit') {
      this.landed += 1;
      this.lastHitDistance = null;
      this.ctx.metrics.addExtra('knockbackSamples', 1);
    } else if (event.type === 'miss' && this.lastHitDistance !== null) {
      this.ctx.metrics.addExtra('whiffs', 1);
    }
  }

  override score(snapshot: MetricSnapshot): number {
    const accuracy = snapshot.attempts > 0 ? snapshot.accuracy : 0;
    const bestChain = Math.max(this.bestChain, snapshot.combo.best);
    const chainScore = rateScore(bestChain, 6);
    const durationScore = rateScore(snapshot.combo.longestTicks, 160);
    const pressure = rateScore(snapshot.hitsPerMinute, 90);
    const damage = rateScore(snapshot.damageDealt, 18);
    const accuracyScore = rateScore(accuracy, 0.75);
    this.ctx.metrics.setExtra('bestChain', bestChain);
    this.ctx.metrics.setExtra(
      'avgKnockback',
      this.knockbackSamples.length > 0
        ? Math.round((this.knockbackSamples.reduce((a, b) => a + b, 0) / this.knockbackSamples.length) * 100) / 100
        : 0
    );
    this.ctx.metrics.setExtra('hitsLanded', this.landed);
    return clampScore(chainScore * 0.3 + durationScore * 0.2 + pressure * 0.2 + damage * 0.15 + accuracyScore * 0.15);
  }
}

/**
 * Critical-hit trainer.
 *
 * A critical hit needs the attacker to be *falling* (not on the ground, vertical velocity below 0)
 * and not sprinting at the moment of the hit. A remote server never tells us whether somebody
 * else's hit was critical — damage packets are not exposed — so this drill measures the part that
 * *is* observable: whether each landed hit happened while the crit conditions were met. The
 * limitation is surfaced in the session notes instead of inventing a crit counter.
 */
export class CritDrill extends Drill {
  readonly metadata: DrillMetadata = {
    id: 'crits',
    name: 'Critical hits',
    category: 'offense',
    description:
      'Land hits while falling for criticals. Scores the share of hits thrown with crit conditions met (airborne, falling) — the server does not report other players’ actual crits.',
    focus: ['crits', 'aim', 'combo'],
    modes: ['static', 'moving'],
    defaultMode: 'static',
    requires: ['melee'],
    defaultDurationTicks: 1000,
    referenceScore: 80,
  };

  private eligible = 0;
  private ineligible = 0;

  override start(): void {
    this.ctx.opponent?.setDirective({
      moveStyle: this.ctx.mode === 'moving' ? 'strafe' : 'stationary',
      preferredDistance: 2.6,
      shield: 'never',
      attack: true,
      weapon: 'sword',
      aggression: 0.4,
    });
    this.ctx.note(
      'server limitation: remote crits are not observable, so this drill scores crit *conditions* (airborne + falling) on each landed hit'
    );
  }

  override onEvent(event: DrillEvent): void {
    if (event.type !== 'hit') return;
    const student = this.ctx.student.entity;
    if (!student) return;
    const falling = (student.velocity?.y ?? 0) < -0.01;
    const airborne = student.onGround === false;
    if (falling && airborne) {
      this.eligible += 1;
      this.ctx.emit({ type: 'message', text: 'crit conditions met' });
    } else {
      this.ineligible += 1;
    }
    this.ctx.metrics.setExtra('critConditionHits', this.eligible);
    this.ctx.metrics.setExtra('flatHits', this.ineligible);
  }

  override score(snapshot: MetricSnapshot): number {
    const total = this.eligible + this.ineligible;
    if (total === 0) return 0;
    const share = this.eligible / total;
    const accuracy = snapshot.attempts > 0 ? snapshot.accuracy : 0;
    const speed = rateScore(snapshot.hitsPerMinute, 60);
    return clampScore(rateScore(share, 0.8) * 0.6 + rateScore(accuracy, 0.7) * 0.25 + speed * 0.15);
  }
}

/** Helper shared by drills that need the horizontal distance between two entities. */
export function horizontalDistance(a: TrainableEntity, b: TrainableEntity): number {
  return Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z);
}

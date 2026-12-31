import { Drill, DrillMetadata } from '../drill';
import { measureAim } from '../geometry';
import { clampScore, rateScore } from '../metrics';
import { MetricSnapshot, TrainableEntity } from '../types';

interface AimMode {
  /** Where the trainer should stand relative to the student. */
  distance: number;
  /** How the trainer moves. */
  moveStyle: 'stationary' | 'strafe' | 'circle' | 'random' | 'jump';
  /** Ticks between forced repositions (sandbox only; a real bot just walks). */
  repositionTicks: number;
  /** Aim error (degrees) that counts as "on target". */
  toleranceDeg: number;
}

const MODES: Readonly<Record<string, AimMode>> = Object.freeze({
  flick: { distance: 2.6, moveStyle: 'random', repositionTicks: 30, toleranceDeg: 3 },
  tracking: { distance: 3.2, moveStyle: 'circle', repositionTicks: 0, toleranceDeg: 4 },
  reactive: { distance: 3, moveStyle: 'random', repositionTicks: 50, toleranceDeg: 3.5 },
  close: { distance: 2.2, moveStyle: 'strafe', repositionTicks: 0, toleranceDeg: 4.5 },
  long: { distance: 5.5, moveStyle: 'circle', repositionTicks: 0, toleranceDeg: 2.5 },
  strafe: { distance: 2.8, moveStyle: 'strafe', repositionTicks: 0, toleranceDeg: 3.5 },
  /** Vertical tracking: the sparring partner jumps, so the crosshair has to move in two axes. */
  jump: { distance: 3, moveStyle: 'jump', repositionTicks: 0, toleranceDeg: 4 },
  /** Deterministic four-anchor sequence: the target jumps between fixed points around the student. */
  sequence: { distance: 3.4, moveStyle: 'stationary', repositionTicks: 16, toleranceDeg: 3.5 },
});

/**
 * Anchor ring used by `sequence`. Four fixed angles per revolution, so the same session can be
 * replayed and compared instead of relying on random jumps.
 */
const SEQUENCE_ANCHORS = [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2];

/**
 * Aim and tracking trainer.
 *
 * Measurements come from the student's own crosshair and swings:
 *  - every sample compares the student's view direction with the vector to the trainer's hitbox,
 *  - a swing that deals damage is a hit, one that does not is a miss (see the runner),
 *  - "reaction" is the number of ticks between the target leaving the crosshair and the student
 *    bringing it back (flick / reactive modes).
 */
export class AimDrill extends Drill {
  readonly metadata: DrillMetadata = {
    id: 'aim',
    name: 'Aim trainer',
    category: 'aim',
    description:
      'Track and flick onto a moving sparring partner. Measures accuracy, aim error, crosshair consistency and re-acquisition time.',
    focus: ['aim', 'tracking', 'reaction'],
    modes: Object.keys(MODES),
    defaultMode: 'tracking',
    requires: ['melee'],
    defaultDurationTicks: 1200,
    referenceScore: 90,
  };

  private mode: AimMode = MODES.tracking;
  private wasOnTarget = false;
  private lostTargetTick = -1;
  private lastRepositionTick = 0;
  private readonly reacquireTicks: number[] = [];
  private readonly acquisitionTicks: number[] = [];
  private readonly distances: number[] = [];
  private anchorIndex = 0;

  override start(): void {
    this.mode = MODES[this.ctx.mode] ?? MODES.tracking;
    this.anchorIndex = 0;
    this.ctx.opponent?.setDirective({
      moveStyle: this.mode.moveStyle,
      preferredDistance: this.mode.distance,
      shield: 'never',
      attack: false,
      weapon: 'sword',
      aggression: this.ctx.mode === 'long' ? 0.2 : 0.5,
    });
    this.ctx.note(
      `mode=${this.ctx.mode}; target held at ~${this.mode.distance} blocks, tolerance ${this.mode.toleranceDeg}°`
    );
  }

  override onTick(): void {
    const student = this.ctx.student.entity;
    const trainerEntity = this.ctx.trainer.entity;
    if (!student || !trainerEntity) return;

    const aim = measureAim({ entity: student as TrainableEntity }, trainerEntity as TrainableEntity);
    if (!aim) return;
    this.ctx.metrics.trackAim(aim.aimErrorDeg, this.mode.toleranceDeg);
    this.distances.push(aim.distance);
    if (this.distances.length > 600) this.distances.shift();
    this.ctx.metrics.setExtra('avgDistance', this.average(this.distances));

    const onTarget = aim.aimErrorDeg <= this.mode.toleranceDeg;
    if (onTarget && !this.wasOnTarget) {
      if (this.lostTargetTick >= 0) {
        const latency = this.ctx.tick - this.lostTargetTick;
        if (latency > 0 && latency <= 40) {
          this.ctx.metrics.reaction(latency);
          this.reacquireTicks.push(latency);
          // Acquisition = the full window from losing the crosshair to having it back on target.
          this.acquisitionTicks.push(latency);
          if (this.acquisitionTicks.length > 200) this.acquisitionTicks.shift();
          this.ctx.metrics.setExtra('acquisitionMs', Math.round(this.average(this.acquisitionTicks) * 50));
          this.ctx.metrics.setExtra('acquisitionSamples', this.acquisitionTicks.length);
        }
        this.lostTargetTick = -1;
      }
    } else if (!onTarget && this.wasOnTarget) {
      this.lostTargetTick = this.ctx.tick;
    }
    this.wasOnTarget = onTarget;

    // Flick practice: move the target so the student has to re-acquire it.
    if (this.mode.repositionTicks > 0 && this.ctx.tick - this.lastRepositionTick >= this.mode.repositionTicks) {
      this.lastRepositionTick = this.ctx.tick;
      this.repositionTarget();
    }
  }

  /**
   * Move the target so the student has to re-acquire it.
   *
   * Only the offline sandbox may teleport the target: on a live server a teleport would be a cheat the
   * opponent cannot legally perform, and it could also drop the target inside terrain. In live mode the
   * sparring partner keeps walking instead, which the opponent engine already handles.
   */
  private repositionTarget(): void {
    const opponent = this.ctx.opponent;
    const student = this.ctx.student.entity;
    const trainerEntity = this.ctx.trainer.entity;
    if (!opponent?.supportsTeleport || !opponent.teleport || !student || !trainerEntity) return;
    if (!this.ctx.simulated) {
      this.ctx.note('repositioning skipped: live sparring partners walk, they are never teleported');
      return;
    }
    const radius = this.mode.distance;
    const base = student.position;
    // `sequence` walks a fixed ring of anchors; the other modes jump to a random angle.
    const angle =
      this.ctx.mode === 'sequence'
        ? SEQUENCE_ANCHORS[this.anchorIndex++ % SEQUENCE_ANCHORS.length]
        : Math.random() * Math.PI * 2;
    opponent.teleport({
      x: base.x + Math.cos(angle) * radius,
      y: base.y,
      z: base.z + Math.sin(angle) * radius,
    });
  }

  private average(values: number[]): number {
    if (values.length === 0) return 0;
    return values.reduce((sum, value) => sum + value, 0) / values.length;
  }

  override score(snapshot: MetricSnapshot): number {
    const trackingScore = rateScore(snapshot.tracking.ratio, 0.85);
    const consistencyScore = clampScore(snapshot.tracking.consistency * 100);
    const accuracyScore = rateScore(snapshot.accuracy, 0.75);
    const means = [trackingScore, consistencyScore, accuracyScore].filter((value) => value > 0);
    if (means.length === 0) return 0;
    // Acquisition: 150 ms is elite, 750 ms is slow. Only counted when the drill actually saw a loss.
    const acquisitionSamples = snapshot.extra.acquisitionSamples ?? 0;
    const acquisitionMs = snapshot.extra.acquisitionMs ?? 0;
    const acquisitionScore = acquisitionSamples > 0 ? clampScore(100 - (acquisitionMs - 150) / 6) : 0;
    // Tracking dominates; accuracy only matters when the student actually swings.
    const weights = [0.45, 0.25, 0.2, 0.1];
    const used = weights[0] + weights[1] + (snapshot.attempts > 0 ? weights[2] : 0) + (acquisitionSamples > 0 ? weights[3] : 0);
    const weighted =
      trackingScore * weights[0] +
      consistencyScore * weights[1] +
      (snapshot.attempts > 0 ? accuracyScore * weights[2] : 0) +
      (acquisitionSamples > 0 ? acquisitionScore * weights[3] : 0);
    return clampScore(weighted / used);
  }
}

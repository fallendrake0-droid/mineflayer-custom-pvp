import { Drill, DrillEvent, DrillMetadata } from '../drill';
import { clampScore, rateScore } from '../metrics';
import { MetricSnapshot } from '../types';
import type { OpponentDirective } from '../drill';

type ExpectedAction = 'attack' | 'axe' | 'retreat' | 'chase';

interface Scenario {
  id: string;
  prompt: string;
  expected: ExpectedAction;
  directive: OpponentDirective;
  /** Window length in ticks in which the correct action has to happen. */
  windowTicks: number;
}

interface ScenarioOutcome {
  scenario: Scenario;
  correct: boolean;
  observed: string;
  ticks: number;
}

/**
 * PvP decision trainer.
 *
 * A scenario is a real, observable situation the trainer creates: shield up, shield down, trainer
 * retreating, trainer low on health. The student has a fixed window to answer with the action that
 * the situation calls for, and the answer is read from the same signals a server gives everyone:
 * the swing/attack stream, the held item (equipment) and the distance between the two players.
 *
 * There is no hidden scoring: every scenario stores what was observed and when.
 */
export class DecisionDrill extends Drill {
  readonly metadata: DrillMetadata = {
    id: 'decision',
    name: 'PvP decisions',
    category: 'decision',
    description:
      'Read the situation and pick the right answer: pressure a low-health target, axe a shield, disengage when hurt, chase a runner. Each decision is timed.',
    focus: ['decision', 'shieldBreak', 'spacing'],
    modes: ['standard', 'fast'],
    defaultMode: 'standard',
    requires: ['melee'],
    defaultDurationTicks: 1200,
    referenceScore: 80,
  };

  private scenarios: Scenario[] = [];
  private index = 0;
  private scenarioStartedAt = 0;
  private current: Scenario | null = null;
  private swingThisWindow = false;
  private axeThisWindow = false;
  private readonly outcomes: ScenarioOutcome[] = [];

  override start(): void {
    const fast = this.ctx.mode === 'fast';
    this.scenarios = [
      {
        id: 'shielded',
        prompt: 'trainer shield up — break it',
        expected: 'axe',
        directive: { moveStyle: 'stationary', preferredDistance: 2.6, shield: 'always', attack: false, weapon: 'sword', ranged: false },
        windowTicks: fast ? 25 : 40,
      },
      {
        id: 'open',
        prompt: 'trainer shield down — attack',
        expected: 'attack',
        directive: { moveStyle: 'strafe', preferredDistance: 2.6, shield: 'never', attack: true, weapon: 'sword', ranged: false },
        windowTicks: fast ? 20 : 35,
      },
      {
        id: 'reset',
        prompt: 'trainer is pressuring you — reset the distance',
        expected: 'retreat',
        directive: { moveStyle: 'strafe', preferredDistance: 2.4, shield: 'never', attack: true, weapon: 'sword', ranged: false },
        windowTicks: fast ? 25 : 40,
      },
      {
        id: 'runner',
        prompt: 'trainer is running — chase',
        expected: 'chase',
        directive: { moveStyle: 'strafe', preferredDistance: 6, shield: 'never', attack: false, weapon: 'sword', ranged: false },
        windowTicks: fast ? 25 : 45,
      },
    ];
    this.beginScenario(0);
  }

  private beginScenario(index: number): void {
    this.index = index;
    this.current = this.scenarios[index % this.scenarios.length];
    this.scenarioStartedAt = this.ctx.tick;
    this.swingThisWindow = false;
    this.axeThisWindow = false;
    this.ctx.opponent?.setDirective(this.current.directive);
    this.ctx.trainer.chat?.(this.current.prompt);
    this.ctx.emit({ type: 'message', text: this.current.prompt });
  }

  override onTick(): void {
    if (!this.current) return;
    const held = (this.ctx.student.heldItemName() ?? '').toLowerCase();
    if (held.includes('axe')) this.axeThisWindow = true;
    const elapsed = this.ctx.tick - this.scenarioStartedAt;
    return this.evaluate(elapsed, held);
  }

  private evaluate(elapsed: number, held: string): void {
    const scenario = this.current;
    if (!scenario) return;
    const distance = this.distance();
    const expected = scenario.expected;
    let done = false;
    let observed = '';

    if (expected === 'axe') {
      if (this.axeThisWindow) {
        done = true;
        observed = `axe after ${elapsed} ticks`;
      }
    } else if (expected === 'attack') {
      if (this.swingThisWindow) {
        done = true;
        observed = `attack after ${elapsed} ticks`;
      }
    } else if (expected === 'retreat') {
      if (distance !== null && distance > 4) {
        done = true;
        observed = `disengaged to ${distance.toFixed(2)} blocks`;
      }
    } else if (expected === 'chase') {
      if (distance !== null && distance < 3) {
        done = true;
        observed = `closed to ${distance.toFixed(2)} blocks`;
      }
    }

    const timedOut = elapsed >= scenario.windowTicks;
    if (!done && !timedOut) return;

    this.outcomes.push({
      scenario,
      correct: done,
      observed: done ? observed : `no ${expected} (held ${held || 'nothing'})`,
      ticks: elapsed,
    });
    this.ctx.metrics.setExtra('decisions', this.outcomes.length);
    this.ctx.metrics.setExtra('correctDecisions', this.outcomes.filter((o) => o.correct).length);
    this.ctx.metrics.setExtra(
      'avgDecisionTicks',
      Math.round(this.outcomes.reduce((a, b) => a + b.ticks, 0) / this.outcomes.length)
    );
    this.beginScenario(this.index + 1);
  }

  override onEvent(event: DrillEvent): void {
    if (event.type === 'hit' || event.type === 'miss') this.swingThisWindow = true;
  }

  private distance(): number | null {
    const student = this.ctx.student.entity;
    const trainer = this.ctx.trainer.entity;
    if (!student || !trainer) return null;
    return Math.hypot(student.position.x - trainer.position.x, student.position.z - trainer.position.z);
  }

  override score(_snapshot: MetricSnapshot): number {
    if (this.outcomes.length === 0) return 0;
    const rate = this.outcomes.filter((outcome) => outcome.correct).length / this.outcomes.length;
    const avgTicks = this.outcomes.reduce((a, b) => a + b.ticks, 0) / this.outcomes.length;
    const speed = rateScore(1 - Math.min(1, avgTicks / 45), 1);
    this.ctx.metrics.setExtra('decisionRate', Math.round(rate * 1000) / 1000);
    return clampScore(rateScore(rate, 0.85) * 0.75 + speed * 0.25);
  }
}

import { Drill, DrillMetadata, optionNumber } from '../drill';
import { clampScore, rateScore } from '../metrics';
import { MetricSnapshot } from '../types';

/**
 * Hotbar management trainer.
 *
 * The trainer announces an item on chat ("equip axe"). The student's main-hand item is part of the
 * equipment data every client receives, so the drill can time the swap exactly — no key logging,
 * just the item the server reports.
 *
 * The sequence defaults to the most common PvP cycle: axe → sword → axe → sword. Prompts only
 * advance when the previous one has been answered (or timed out), so latency is never hidden.
 */
export class HotbarDrill extends Drill {
  readonly metadata: DrillMetadata = {
    id: 'hotbar',
    name: 'Hotbar switching',
    category: 'movement',
    description:
      'Swap to the announced item as fast as possible (axe ↔ sword ↔ shield). Measures switch latency and mistakes from the equipment the server reports.',
    focus: ['hotbar', 'shieldBreak'],
    modes: ['sequence', 'reactive'],
    defaultMode: 'sequence',
    requires: [],
    defaultDurationTicks: 800,
    referenceScore: 85,
  };

  private sequence: string[] = ['iron_axe', 'iron_sword', 'iron_axe', 'iron_sword'];
  private timeout = 40;
  private promptedAt: number | null = null;
  private promptedItem = '';
  private index = 0;
  private promptCount = 0;
  private answered = 0;
  private timeouts = 0;
  private readonly latencies: number[] = [];
  private lastHeld = '';

  override start(): void {
    const raw = this.ctx.config.options?.items;
    if (typeof raw === 'string' && raw.trim().length > 0) {
      this.sequence = raw
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
    }
    this.timeout = Math.max(10, optionNumber(this.ctx.config, 'timeoutTicks', 40));
    this.ctx.opponent?.setDirective({ moveStyle: 'strafe', preferredDistance: 3, shield: 'auto', attack: false });
    this.ctx.note(`sequence: ${this.sequence.join(' → ')} (timeout ${this.timeout} ticks)`);
    this.prompt();
  }

  private prompt(): void {
    if (this.sequence.length === 0) return;
    // Skip prompts the student already satisfies: a free pass would fake the latency.
    for (let guard = 0; guard < this.sequence.length; guard += 1) {
      const candidate = this.sequence[this.index % this.sequence.length];
      if (!this.matches(candidate, this.ctx.student.heldItemName())) break;
      this.index += 1;
    }
    const item = this.sequence[this.index % this.sequence.length];
    this.promptedItem = item;
    this.promptedAt = this.ctx.tick;
    this.promptCount += 1;
    this.ctx.trainer.chat?.(`equip ${item.replace(/_/g, ' ')}`);
    this.ctx.emit({ type: 'message', text: `prompt: ${item}` });
    // Sandbox learner: it answers after a profile-dependent delay; real players answer themselves.
    this.ctx.student.simulateItemSwap?.(item, 6 + Math.floor(Math.random() * 14));
  }

  override onTick(): void {
    const held = (this.ctx.student.heldItemName() ?? '').toLowerCase();
    this.lastHeld = held;
    if (this.promptedAt === null) return;
    const elapsed = this.ctx.tick - this.promptedAt;
    if (this.matches(this.promptedItem, held)) {
      this.latencies.push(elapsed);
      this.answered += 1;
      this.promptedAt = null;
      this.index += 1;
      this.ctx.metrics.setExtra('lastSwitchTicks', elapsed);
      this.prompt();
    } else if (elapsed >= this.timeout) {
      this.timeouts += 1;
      this.promptedAt = null;
      this.index += 1;
      this.prompt();
    }
    this.ctx.metrics.setExtra('prompts', this.promptCount);
    this.ctx.metrics.setExtra('answered', this.answered);
    this.ctx.metrics.setExtra('timeouts', this.timeouts);
    this.ctx.metrics.setExtra(
      'avgSwitchTicks',
      this.latencies.length > 0 ? Math.round(avg(this.latencies)) : 0
    );
  }

  /** Equipment names are matched on the base word so `iron_axe` matches `netherite_axe`. */
  private matches(item: string, held: string | undefined): boolean {
    const base = item.toLowerCase().replace(/^(netherite|diamond|iron|stone|wooden|golden)_/, '');
    return !!held && held.toLowerCase().includes(base);
  }

  override score(_snapshot: MetricSnapshot): number {
    if (this.promptCount === 0) return 0;
    const rate = this.answered / this.promptCount;
    const latency = this.latencies.length > 0 ? rateScore(1 - Math.min(1, avg(this.latencies) / this.timeout), 1) : 0;
    const best = this.latencies.length > 0 ? rateScore(1 - Math.min(1, Math.min(...this.latencies) / this.timeout), 1) : 0;
    this.ctx.metrics.setExtra('bestSwitchTicks', this.latencies.length > 0 ? Math.min(...this.latencies) : 0);
    this.ctx.metrics.setExtra('heldItem', this.lastHeld ? 1 : 0);
    return clampScore(rateScore(rate, 0.95) * 0.6 + latency * 0.3 + best * 0.1);
  }
}

function avg(values: number[]): number {
  return values.reduce((a, b) => a + b, 0) / values.length;
}

import { Drill, DrillEvent, DrillMetadata, optionNumber } from '../drill';
import { clampScore, rateScore } from '../metrics';
import { MetricSnapshot, TrainableEntity } from '../types';

/**
 * Projectile trainer.
 *
 * `dodge` mode — the trainer shoots arrows at the student (real arrows, real ballistics) and the
 * drill measures how many of them missed. Arrow entities are public on every client, so this works
 * the same in the sandbox and on a server.
 *
 * `aim` mode — the student shoots; hits count when the trainer takes damage while the student holds
 * a bow/crossbow. Ownership of *other* players' arrows is not exposed by the protocol, so the drill
 * reports hits and accuracy only, never a per-arrow hit rate it cannot see.
 */
export class ProjectileDrill extends Drill {
  readonly metadata: DrillMetadata = {
    id: 'projectile',
    name: 'Projectile trainer',
    category: 'projectile',
    description:
      'Dodge incoming arrows (or land your own): measures arrows fired, dodged, hits taken, distance moved and approach distance.',
    focus: ['projectile', 'movement', 'reaction'],
    modes: ['dodge', 'aim'],
    defaultMode: 'dodge',
    requires: ['projectiles'],
    defaultDurationTicks: 900,
    referenceScore: 80,
  };

  private seen = new Set<number>();
  private fired = 0;
  private dodged = 0;
  private taken = 0;
  private lastHurtTick = -10;
  private closest = Number.POSITIVE_INFINITY;
  private travelled = 0;
  private lastPosition: { x: number; z: number } | null = null;

  override start(): void {
    const mode = this.ctx.mode;
    if (mode === 'aim' && this.ctx.simulated) {
      this.ctx.skip(
        'aim mode needs a real server: the sandbox learner never fires projectiles, so no arrows would be observed'
      );
      return;
    }
    if (mode === 'dodge') {
      this.ctx.opponent?.setDirective({
        moveStyle: 'strafe',
        preferredDistance: optionNumber(this.ctx.config, 'preferredDistance', 7),
        shield: 'never',
        attack: false,
        ranged: true,
      });
      this.ctx.note('trainer shoots arrows; dodge them. Arrows are tracked as real entities.');
    } else {
      this.ctx.opponent?.setDirective({
        moveStyle: 'strafe',
        preferredDistance: 6,
        shield: 'auto',
        attack: false,
        weapon: 'auto',
      });
      this.ctx.note('aim mode: land arrows on the trainer. Arrow ownership is not exposed, so only landing hits are measured.');
    }
  }

  override onTick(): void {
    const student = this.ctx.student.entity;
    if (!student) return;
    const arrows = Object.values(this.ctx.trainer.entities ?? {}).filter(
      (entity): entity is TrainableEntity => !!entity && (entity.type === 'arrow' || entity.name === 'arrow')
    );

    for (const arrow of arrows) {
      if (!this.seen.has(arrow.id)) {
        this.seen.add(arrow.id);
        this.fired += 1;
        this.closest = Number.POSITIVE_INFINITY;
      }
      const dx = arrow.position.x - student.position.x;
      const dz = arrow.position.z - student.position.z;
      const dy = arrow.position.y - (student.position.y + 1);
      this.closest = Math.min(this.closest, Math.hypot(dx, dz, dy));
    }

    // Arrows that vanished without hurting the student were dodged.
    const present = new Set(arrows.map((arrow) => arrow.id));
    for (const id of this.seen) {
      if (!present.has(id) && this.ctx.tick - this.lastHurtTick > 3) {
        this.dodged += 1;
        this.seen.delete(id);
      }
    }

    if (this.lastPosition) {
      this.travelled += Math.hypot(student.position.x - this.lastPosition.x, student.position.z - this.lastPosition.z);
    }
    this.lastPosition = { x: student.position.x, z: student.position.z };

    this.ctx.metrics.setExtra('arrowsFired', this.fired);
    this.ctx.metrics.setExtra('arrowsDodged', this.dodged);
    this.ctx.metrics.setExtra('arrowsHit', this.taken);
    this.ctx.metrics.setExtra('closestApproach', Number.isFinite(this.closest) ? Math.round(this.closest * 100) / 100 : 0);
    this.ctx.metrics.setExtra('distanceMoved', Math.round(this.travelled * 10) / 10);
  }

  override onEvent(event: DrillEvent): void {
    if (event.type === 'hurt') {
      this.taken += 1;
      this.lastHurtTick = this.ctx.tick;
      // The arrow that hit is consumed; do not also count it as dodged.
      for (const id of this.seen) {
        if (this.ctx.trainer.entities?.[String(id)] === undefined) this.seen.delete(id);
      }
    }
  }

  override score(snapshot: MetricSnapshot): number {
    if (this.ctx.mode === 'aim') {
      const accuracy = snapshot.attempts > 0 ? snapshot.accuracy : 0;
      return clampScore(rateScore(accuracy, 0.6) * 0.6 + rateScore(snapshot.hitsPerMinute, 12) * 0.4);
    }
    if (this.fired === 0) return 0;
    const dodgeRate = this.dodged / this.fired;
    const movement = rateScore(this.travelled, 12);
    return clampScore(rateScore(dodgeRate, 0.8) * 0.7 + movement * 0.3);
  }
}

/**
 * Minecart (cart) trainer.
 *
 * Everything is read from the world: a minecart entity that follows the student is the student's
 * vehicle, its position delta is the real speed, and a sudden velocity collapse is a collision.
 * If no cart is present the drill skips instead of inventing a speed.
 */
export class CartDrill extends Drill {
  readonly metadata: DrillMetadata = {
    id: 'cart',
    name: 'Minecart trainer',
    category: 'environment',
    description:
      'Fight from a moving minecart: measured speed, distance, collisions and hit rate at speed. Requires rails, a cart and a real server.',
    focus: ['cart', 'aim', 'decision'],
    modes: ['race', 'combat', 'pursuit'],
    defaultMode: 'combat',
    requires: ['minecart', 'vehicle'],
    defaultDurationTicks: 1200,
    referenceScore: 80,
  };

  private cart: TrainableEntity | null = null;
  private lastPosition: { x: number; y: number; z: number } | null = null;
  private lastSpeed = 0;
  private distance = 0;
  private topSpeed = 0;
  private collisions = 0;
  private speedSamples: number[] = [];
  private hitsAtSpeed = 0;

  override start(): void {
    if (!this.ctx.has('minecart')) {
      this.ctx.skip('no minecart entity in this world — cart training needs rails, a cart and a real server');
      return;
    }
    this.ctx.opponent?.setDirective({
      moveStyle: this.ctx.mode === 'pursuit' ? 'strafe' : 'stationary',
      preferredDistance: 3.2,
      shield: 'auto',
      attack: true,
      weapon: 'sword',
    });
    this.ctx.note('speed and distance are measured from the minecart entity position every tick');
  }

  override onTick(): void {
    if (!this.cart) this.cart = this.findCart();
    if (!this.cart) {
      this.ctx.metrics.setExtra('speed', 0);
      return;
    }
    const position = this.cart.position;
    if (this.lastPosition) {
      const step = Math.hypot(position.x - this.lastPosition.x, position.z - this.lastPosition.z);
      this.distance += step;
      const speed = step * 20; // blocks per second
      this.speedSamples.push(speed);
      this.topSpeed = Math.max(this.topSpeed, speed);
      if (this.lastSpeed > 5 && speed < this.lastSpeed * 0.5) this.collisions += 1;
      this.lastSpeed = speed;
      this.ctx.metrics.setExtra('speed', Math.round(speed * 100) / 100);
    }
    this.lastPosition = { ...position };
    this.ctx.metrics.setExtra('distance', Math.round(this.distance * 10) / 10);
    this.ctx.metrics.setExtra('topSpeed', Math.round(this.topSpeed * 100) / 100);
    this.ctx.metrics.setExtra('collisions', this.collisions);
    if (this.speedSamples.length > 1) {
      const mean = this.speedSamples.reduce((a, b) => a + b, 0) / this.speedSamples.length;
      const variance = this.speedSamples.reduce((a, b) => a + (b - mean) ** 2, 0) / this.speedSamples.length;
      this.ctx.metrics.setExtra('avgSpeed', Math.round(mean * 100) / 100);
      this.ctx.metrics.setExtra('speedStability', Math.round((1 - Math.min(1, Math.sqrt(variance) / Math.max(1, mean))) * 1000) / 1000);
    }
  }

  override onEvent(event: DrillEvent): void {
    if (event.type === 'hit' && this.lastSpeed > 4) this.hitsAtSpeed += 1;
  }

  private findCart(): TrainableEntity | null {
    const student = this.ctx.student.entity;
    if (!student) return null;
    const carts = Object.values(this.ctx.trainer.entities ?? {}).filter(
      (entity): entity is TrainableEntity =>
        !!entity && (entity.type === 'minecart' || (entity.name ?? '').includes('minecart'))
    );
    let best: TrainableEntity | null = null;
    let bestDistance = 1.6;
    for (const cart of carts) {
      const d = Math.hypot(cart.position.x - student.position.x, cart.position.z - student.position.z);
      if (d < bestDistance) {
        best = cart;
        bestDistance = d;
      }
    }
    return best;
  }

  override score(snapshot: MetricSnapshot): number {
    if (!this.cart) return 0;
    const speed = rateScore(this.ctx.metrics.getExtra('avgSpeed') ?? 0, 8);
    const stability = this.ctx.metrics.getExtra('speedStability') ?? 0;
    const accuracy = snapshot.attempts > 0 ? snapshot.accuracy : 0;
    const collisions = rateScore(1 - Math.min(1, this.collisions / 8), 1);
    return clampScore(speed * 0.3 + stability * 0.2 + rateScore(accuracy, 0.6) * 0.3 + collisions * 0.2);
  }
}

/**
 * Clutch trainer (water bucket / block placement).
 *
 * The trainer cannot build a tower for you, so this drill is a **monitor**: it watches every fall of
 * more than 3.5 blocks and checks whether fall damage was actually taken. Water saving, boat saving
 * and block clutches all end with "no damage", which is exactly what is measurable. It requires a
 * world with height (a ledge, a tower, a bridge) and is skipped when the world has none.
 */
export class ClutchDrill extends Drill {
  readonly metadata: DrillMetadata = {
    id: 'clutch',
    name: 'Clutch saving',
    category: 'environment',
    description:
      'Survive falls and dangerous moments: every fall over 3.5 blocks is scored by whether fall damage was avoided. Needs terrain with height.',
    focus: ['clutch', 'reaction'],
    modes: ['monitor'],
    defaultMode: 'monitor',
    requires: ['waterBucket'],
    defaultDurationTicks: 1200,
    referenceScore: 80,
  };

  private peakY = Number.NEGATIVE_INFINITY;
  private falling = false;
  private fallDistance = 0;
  private falls = 0;
  private saved = 0;
  private damageTakenFromFalls = 0;
  private lastHurt = 0;
  private lastFallDamage = 0;

  override start(): void {
    if (!this.ctx.has('waterBucket')) {
      this.ctx.skip('clutch training needs terrain with height (ledge/tower) and water; not available here');
      return;
    }
    this.ctx.opponent?.setDirective({ moveStyle: 'stationary', preferredDistance: 6, shield: 'auto', attack: false });
    this.ctx.note('monitor mode: falls > 3.5 blocks are scored by the fall damage actually taken');
  }

  override onTick(): void {
    const student = this.ctx.student.entity;
    if (!student) return;
    const y = student.position.y;
    const vy = student.velocity?.y ?? 0;
    if (!this.falling && vy < -0.6) {
      this.falling = true;
      this.peakY = y;
      this.fallDistance = 0;
    }
    if (this.falling) {
      this.peakY = Math.max(this.peakY, y);
      this.fallDistance = this.peakY - y;
      if (student.onGround) {
        this.falling = false;
        if (this.fallDistance > 3.5) {
          this.falls += 1;
          const damage = this.ctx.tick - this.lastHurt <= 3 ? this.lastFallDamage : 0;
          if (damage === 0) this.saved += 1;
        }
        this.fallDistance = 0;
      }
    }
    this.ctx.metrics.setExtra('falls', this.falls);
    this.ctx.metrics.setExtra('fallsSaved', this.saved);
  }

  override onEvent(event: DrillEvent): void {
    if (event.type === 'hurt') {
      this.lastHurt = this.ctx.tick;
      this.lastFallDamage = event.amount;
      this.damageTakenFromFalls += event.amount;
      this.ctx.metrics.setExtra('fallDamageTaken', Math.round(this.damageTakenFromFalls * 10) / 10);
    }
  }

  override score(_snapshot: MetricSnapshot): number {
    if (this.falls === 0) return 0;
    return clampScore(rateScore(this.saved / this.falls, 0.9) * 100);
  }
}

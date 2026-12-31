/**
 * Movement planning.
 *
 * Plans are plain data (`MovementPlan`) so they can be unit tested without a bot, and are
 * applied through {@link applyPlan}, which only writes control states that actually change
 * (each redundant `setControlState` call costs work in mineflayer's physics loop).
 */

export interface MovementPlan {
  forward: boolean;
  back: boolean;
  left: boolean;
  right: boolean;
  jump: boolean;
  sprint: boolean;
  sneak: boolean;
}

export interface MovementState {
  strafeDir: 'left' | 'right' | undefined;
  strafeTicksRemaining: number;
  lastStrafeSwitchTick: number;
}

export interface Vec2Like {
  x: number;
  z: number;
}

export interface MovementTarget {
  position: { x: number; y: number; z: number };
  velocity?: { x: number; y: number; z: number };
  yaw?: number;
  blocking?: boolean;
}

export interface MovementInput {
  botPosition: { x: number; y: number; z: number };
  botYaw: number;
  onGround: boolean;
  /** Current reach to the target in blocks (eye to hitbox). */
  reach: number;
  /** Preferred maximum engagement distance. */
  attackRange: number;
  /** Distance below which the bot should back off slightly. */
  tooCloseRange: number;
  /** Opponent, used for behaviour-aware strafing. */
  target?: MovementTarget | null;
  /** Use target behaviour to pick strafe directions. */
  adaptive: boolean;
  strafeEnabled: boolean;
  /** 0 = passive, 1 = aggressive. */
  aggression: number;
  /** `true` when there is headroom to jump (no block directly above). */
  hasHeadroom: boolean;
  /** `false` when stepping forward would walk off a ledge. */
  safeToAdvance: boolean;
  /** The attack cooldown is about to reset, so a critical hit is possible this tick. */
  critWindowReady: boolean;
  tick: number;
  seed?: number;
}

export const EMPTY_PLAN: Readonly<MovementPlan> = Object.freeze({
  forward: false,
  back: false,
  left: false,
  right: false,
  jump: false,
  sprint: false,
  sneak: false,
});

export const INITIAL_MOVEMENT_STATE: Readonly<MovementState> = Object.freeze({
  strafeDir: undefined,
  strafeTicksRemaining: 0,
  lastStrafeSwitchTick: 0,
});

/** Deterministic PRNG so movement decisions are reproducible in tests. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Shortest signed angle from `from` to `to`. */
export function angleDelta(from: number, to: number): number {
  let delta = to - from;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}

/**
 * Which side the bot is on relative to where the target is looking.
 *
 * Strafing toward the returned side moves the bot further into the target's blind spot;
 * strafing the other way crosses the target's aim.
 */
export function blindSide(botPosition: Vec2Like, target: MovementTarget | null | undefined): 'left' | 'right' | undefined {
  if (!target || target.yaw === undefined || target.yaw === null) return undefined;
  const wanted = Math.atan2(-(botPosition.x - target.position.x), -(botPosition.z - target.position.z));
  const delta = angleDelta(target.yaw, wanted);
  if (Math.abs(delta) < 1e-4) return undefined;
  // Positive delta: the bot sits clockwise (to the target's right); keep circling that way.
  return delta > 0 ? 'right' : 'left';
}

/** Tick distance after which a strafe direction is re-evaluated. */
function nextStrafeDuration(random: () => number): number {
  return 6 + Math.floor(random() * 10);
}

/**
 * Plan movement for one tick.
 *
 * The bot keeps a distance band (`tooCloseRange` .. `attackRange`), strafes with
 * behaviour-aware direction changes, refuses to walk off ledges and only jumps when it has
 * headroom (a jump into a ceiling is a wasted crit window and a movement stall).
 */
export function planMovement(input: MovementInput, state: MovementState): { plan: MovementPlan; state: MovementState } {
  const plan: MovementPlan = { ...EMPTY_PLAN };
  const nextState: MovementState = { ...state };

  const inRange = input.reach <= input.attackRange;
  const tooClose = input.reach < input.tooCloseRange;
  const aggression = Math.max(0, Math.min(1, input.aggression));

  // --- distance management -------------------------------------------------
  const bandTop = input.attackRange * (0.9 + 0.08 * aggression);
  if (!inRange) {
    // Close the gap. Ledge protection wins over aggression.
    plan.forward = input.safeToAdvance;
    plan.sprint = plan.forward;
  } else if (tooClose && aggression < 0.85) {
    plan.back = true;
  } else if (input.reach < bandTop) {
    // Inside the band but not touching: gentle forward pressure keeps the target in reach.
    plan.forward = input.safeToAdvance;
  }

  // --- strafing ------------------------------------------------------------
  if (input.strafeEnabled) {
    const random = mulberry32(((input.seed ?? 1) ^ Math.imul(input.tick, 2654435761)) >>> 0);
    if (nextState.strafeTicksRemaining <= 0 || !nextState.strafeDir) {
      let dir: 'left' | 'right';
      if (input.adaptive) {
        const previous = nextState.strafeDir;
        if (previous) {
          // Mostly alternate directions, sometimes hold to break the pattern.
          dir = random() < 0.7 ? (previous === 'left' ? 'right' : 'left') : previous;
        } else {
          dir = blindSide(input.botPosition, input.target) ?? (random() < 0.5 ? 'left' : 'right');
        }
      } else {
        dir = random() < 0.5 ? 'left' : 'right';
      }
      nextState.strafeDir = dir;
      nextState.strafeTicksRemaining = nextStrafeDuration(random);
      nextState.lastStrafeSwitchTick = input.tick;
    }

    const strafeRelevant = inRange || input.reach <= input.attackRange + 3;
    if (strafeRelevant && nextState.strafeDir) {
      if (nextState.strafeDir === 'left') plan.left = true;
      else plan.right = true;
    }
    nextState.strafeTicksRemaining -= 1;
  } else {
    nextState.strafeDir = undefined;
    nextState.strafeTicksRemaining = 0;
  }

  // --- jumping (critical hits) --------------------------------------------
  if (input.critWindowReady && input.onGround && input.hasHeadroom && inRange && !plan.back) {
    plan.jump = true;
  }

  // Safety: never advance and retreat simultaneously.
  if (plan.forward && plan.back) plan.back = false;

  return { plan, state: nextState };
}

/** The control states that differ between two plans. */
export function planDiff(previous: MovementPlan | undefined, next: MovementPlan): Partial<MovementPlan> {
  if (!previous) return { ...next };
  const diff: Partial<MovementPlan> = {};
  for (const key of Object.keys(next) as Array<keyof MovementPlan>) {
    if (previous[key] !== next[key]) diff[key] = next[key];
  }
  return diff;
}

/** The movement controls this module writes. */
export type ControlName = 'forward' | 'back' | 'left' | 'right' | 'jump' | 'sprint' | 'sneak';

/**
 * Structural bot surface. Method syntax is deliberate: it keeps mineflayer's
 * `bot.setControlState(control: ControlState, ...)` assignable (methods are bivariant).
 */
export interface ControlStateBot {
  setControlState?(control: ControlName, state: boolean): void;
  getControlState?(control: ControlName): boolean;
  clearControlStates?(): void;
}

/**
 * Apply a plan, touching only control states that changed.
 * Returns the diff that was written (useful for tests and debugging).
 */
export function applyPlan(bot: ControlStateBot, plan: MovementPlan, previous?: MovementPlan): Partial<MovementPlan> {
  const diff = planDiff(previous, plan);
  for (const key of Object.keys(diff) as Array<keyof MovementPlan>) {
    try {
      bot.setControlState?.(key as ControlName, Boolean(diff[key]));
    } catch {
      /* a disconnected bot throws on control state writes */
    }
  }
  return diff;
}

/** Release every movement control. */
export function resetControls(bot: ControlStateBot): void {
  for (const control of ['forward', 'back', 'left', 'right', 'jump', 'sprint', 'sneak'] as const) {
    try {
      bot.setControlState?.(control, false);
    } catch {
      /* ignore */
    }
  }
}

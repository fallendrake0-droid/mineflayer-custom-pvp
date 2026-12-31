import { mulberry32 } from '../combat/movement';
import { applyAimError, normalizeAngle, pitchTo, yawTo } from './geometry';
import { DifficultyLevel, TrainableEntity, Vec3Like, clampDifficulty } from './types';

/**
 * A training opponent personality.
 *
 * Every field is expressed in terms a real player has: reaction delay, aim error, tolerance for
 * whiffing, how often they strafe or shield. Nothing here grants abilities a normal client does
 * not have — the controller only ever calls `setControlState`, `look`, `attack`, `equip` and
 * `activateItem`, exactly like a human playing with a mouse and keyboard.
 */
export interface OpponentProfile {
  id: string;
  name: string;
  description: string;
  difficulty: DifficultyLevel;
  /** Ticks before the opponent reacts to a new situation (0 = instant). */
  reactionTicks: number;
  /** Maximum aim jitter in radians (0.02 ≈ 1.1°). */
  aimErrorRadians: number;
  /** Ticks the opponent waits between attacks on top of the weapon cooldown. */
  attackIntervalTicks: number;
  /** Chance to swing slightly out of range on purpose (a realistic whiff). */
  missChance: number;
  /** Chance per second to switch strafe direction. */
  strafeFrequency: number;
  /** Chance per second to jump. */
  jumpChance: number;
  /** Chance to raise the shield when the opponent swings at us. */
  shieldChance: number;
  /** Chance to switch to an axe when the player is shielding. */
  shieldBreakChance: number;
  /** 0 = keeps distance, 1 = walks into the player. */
  aggression: number;
  /** Preferred fighting distance in blocks. */
  preferredRange: number;
  /** 0 = unpredictable, 1 = always the same pattern. */
  predictability: number;
  /**
   * Prefers keeping bow range and shooting instead of closing to melee. The controller still uses a
   * normal bow (`activateItem` + the vanilla draw time) — no aim assist, no packet tricks.
   */
  ranged?: boolean;
}

export const OPPONENT_PROFILES: Readonly<Record<string, OpponentProfile>> = Object.freeze({
  beginner: {
    id: 'beginner',
    name: 'Beginner',
    description: 'Slow reactions, poor aim and frequent whiffs. Good for learning the rhythm.',
    difficulty: 1,
    reactionTicks: 10,
    aimErrorRadians: 0.22,
    attackIntervalTicks: 14,
    missChance: 0.35,
    strafeFrequency: 0.15,
    jumpChance: 0.02,
    shieldChance: 0.1,
    shieldBreakChance: 0.05,
    aggression: 0.35,
    preferredRange: 3.4,
    predictability: 0.8,
  },
  intermediate: {
    id: 'intermediate',
    name: 'Intermediate',
    description: 'Average reactions and spacing. Punishes obvious mistakes.',
    difficulty: 2,
    reactionTicks: 6,
    aimErrorRadians: 0.12,
    attackIntervalTicks: 6,
    missChance: 0.18,
    strafeFrequency: 0.35,
    jumpChance: 0.06,
    shieldChance: 0.3,
    shieldBreakChance: 0.25,
    aggression: 0.55,
    preferredRange: 3,
    predictability: 0.5,
  },
  advanced: {
    id: 'advanced',
    name: 'Advanced',
    description: 'Fast reactions, tight spacing, shields and punishes with an axe.',
    difficulty: 3,
    reactionTicks: 4,
    aimErrorRadians: 0.07,
    attackIntervalTicks: 3,
    missChance: 0.08,
    strafeFrequency: 0.55,
    jumpChance: 0.1,
    shieldChance: 0.5,
    shieldBreakChance: 0.5,
    aggression: 0.65,
    preferredRange: 2.9,
    predictability: 0.35,
  },
  expert: {
    id: 'expert',
    name: 'Expert',
    description: 'Near-perfect spacing and crit timing, rarely whiffs.',
    difficulty: 4,
    reactionTicks: 2,
    aimErrorRadians: 0.035,
    attackIntervalTicks: 1,
    missChance: 0.03,
    strafeFrequency: 0.75,
    jumpChance: 0.14,
    shieldChance: 0.7,
    shieldBreakChance: 0.7,
    aggression: 0.7,
    preferredRange: 2.8,
    predictability: 0.25,
  },
  insane: {
    id: 'insane',
    name: 'Insane',
    description: 'Maximum pressure within human limits (no packet tricks, just tight play).',
    difficulty: 5,
    reactionTicks: 1,
    aimErrorRadians: 0.02,
    attackIntervalTicks: 0,
    missChance: 0.01,
    strafeFrequency: 0.9,
    jumpChance: 0.18,
    shieldChance: 0.8,
    shieldBreakChance: 0.85,
    aggression: 0.75,
    preferredRange: 2.8,
    predictability: 0.15,
  },
  aggressive: {
    id: 'aggressive',
    name: 'Aggressive',
    description: 'Rushes in, trades constantly, rarely shields.',
    difficulty: 3,
    reactionTicks: 3,
    aimErrorRadians: 0.08,
    attackIntervalTicks: 2,
    missChance: 0.1,
    strafeFrequency: 0.4,
    jumpChance: 0.2,
    shieldChance: 0.1,
    shieldBreakChance: 0.3,
    aggression: 0.95,
    preferredRange: 2.4,
    predictability: 0.4,
  },
  defensive: {
    id: 'defensive',
    name: 'Defensive',
    description: 'Shields early, retreats when low and waits for a mistake.',
    difficulty: 3,
    reactionTicks: 4,
    aimErrorRadians: 0.09,
    attackIntervalTicks: 5,
    missChance: 0.12,
    strafeFrequency: 0.5,
    jumpChance: 0.05,
    shieldChance: 0.85,
    shieldBreakChance: 0.4,
    aggression: 0.3,
    preferredRange: 3.6,
    predictability: 0.5,
  },
  strafing: {
    id: 'strafing',
    name: 'Strafing',
    description: 'Constantly circles and changes direction — trains tracking.',
    difficulty: 3,
    reactionTicks: 4,
    aimErrorRadians: 0.08,
    attackIntervalTicks: 4,
    missChance: 0.1,
    strafeFrequency: 1.6,
    jumpChance: 0.12,
    shieldChance: 0.35,
    shieldBreakChance: 0.35,
    aggression: 0.5,
    preferredRange: 3,
    predictability: 0.3,
  },
  combo: {
    id: 'combo',
    name: 'Combo bot',
    description: 'Sprint-resets and keeps pressure, tries to chain hits.',
    difficulty: 4,
    reactionTicks: 3,
    aimErrorRadians: 0.06,
    attackIntervalTicks: 1,
    missChance: 0.05,
    strafeFrequency: 0.6,
    jumpChance: 0.08,
    shieldChance: 0.25,
    shieldBreakChance: 0.45,
    aggression: 0.85,
    preferredRange: 2.7,
    predictability: 0.3,
  },
  shield: {
    id: 'shield',
    name: 'Shield bot',
    description: 'Holds the shield up almost permanently; trains shield breaking.',
    difficulty: 3,
    reactionTicks: 3,
    aimErrorRadians: 0.08,
    attackIntervalTicks: 6,
    missChance: 0.1,
    strafeFrequency: 0.35,
    jumpChance: 0.05,
    shieldChance: 0.95,
    shieldBreakChance: 0.6,
    aggression: 0.4,
    preferredRange: 3,
    predictability: 0.6,
  },
  axe: {
    id: 'axe',
    name: 'Axe bot',
    description: 'Breaks your shield with an axe and punishes the recovery.',
    difficulty: 4,
    reactionTicks: 3,
    aimErrorRadians: 0.06,
    attackIntervalTicks: 2,
    missChance: 0.06,
    strafeFrequency: 0.5,
    jumpChance: 0.1,
    shieldChance: 0.4,
    shieldBreakChance: 1,
    aggression: 0.8,
    preferredRange: 2.8,
    predictability: 0.4,
  },
  projectile: {
    id: 'projectile',
    name: 'Projectile-focused',
    description: 'Keeps bow range, leads the target and punishes straight approaches; weak in melee.',
    difficulty: 4,
    reactionTicks: 5,
    aimErrorRadians: 0.06,
    attackIntervalTicks: 8,
    missChance: 0.12,
    strafeFrequency: 0.5,
    jumpChance: 0.05,
    shieldChance: 0.3,
    shieldBreakChance: 0.1,
    aggression: 0.2,
    preferredRange: 9,
    predictability: 0.55,
    ranged: true,
  },
  unpredictable: {
    id: 'unpredictable',
    name: 'Unpredictable',
    description: 'Randomised movement and timing, never settles into a pattern.',
    difficulty: 4,
    reactionTicks: 3,
    aimErrorRadians: 0.07,
    attackIntervalTicks: 2,
    missChance: 0.09,
    strafeFrequency: 2.4,
    jumpChance: 0.25,
    shieldChance: 0.45,
    shieldBreakChance: 0.5,
    aggression: 0.6,
    preferredRange: 3,
    predictability: 0.05,
  },
});

export function getOpponentProfile(id: string | undefined): OpponentProfile {
  if (id && OPPONENT_PROFILES[id]) return OPPONENT_PROFILES[id];
  return OPPONENT_PROFILES.intermediate;
}

/** Scale a profile's numbers to a difficulty level (used by adaptive difficulty). */
export function profileAtDifficulty(base: OpponentProfile, level: DifficultyLevel): OpponentProfile {
  const clamped = clampDifficulty(level);
  const delta = clamped - base.difficulty;
  if (delta === 0) return base;
  const factor = Math.max(0.2, 1 - delta * 0.22);
  return {
    ...base,
    difficulty: clamped,
    reactionTicks: Math.max(0, Math.round(base.reactionTicks * factor)),
    aimErrorRadians: Math.max(0.005, base.aimErrorRadians * factor),
    attackIntervalTicks: Math.max(0, Math.round(base.attackIntervalTicks * factor)),
    missChance: Math.min(0.8, Math.max(0, base.missChance * factor)),
    strafeFrequency: base.strafeFrequency * (delta > 0 ? 1.25 : 0.8),
    jumpChance: Math.min(0.5, base.jumpChance * (delta > 0 ? 1.2 : 0.8)),
    shieldChance: Math.min(0.98, Math.max(0, base.shieldChance + delta * 0.1)),
    shieldBreakChance: Math.min(1, Math.max(0, base.shieldBreakChance + delta * 0.1)),
    aggression: Math.min(1, Math.max(0, base.aggression + delta * 0.08)),
  };
}

export interface BrainInput {
  /** Where the opponent stands and looks. */
  self: { position: Vec3Like; yaw: number; pitch: number; health: number; blocking: boolean };
  /** The player. */
  target: { position: Vec3Like; velocity: Vec3Like; blocking: boolean; health: number };
  /** Distance from the opponent's eye to the player's hitbox. */
  distance: number;
  inReach: boolean;
  /** True when the player is currently swinging / just swung. */
  targetAttacking: boolean;
  /** True when the opponent's weapon cooldown is ready. */
  attackReady: boolean;
  tick: number;
}

export interface OpponentIntent {
  forward: boolean;
  back: boolean;
  left: boolean;
  right: boolean;
  jump: boolean;
  sprint: boolean;
  attack: boolean;
  shield: boolean;
  weapon: 'sword' | 'axe' | null;
  aimYaw: number;
  aimPitch: number;
}

/** Drill-imposed behaviour for the opponent (overrides parts of its profile). */
export interface OpponentBehaviour {
  moveStyle?: 'auto' | 'stationary' | 'strafe' | 'circle' | 'jump' | 'random';
  preferredDistance?: number;
  aggression?: number;
  shield?: 'auto' | 'always' | 'never';
  attack?: boolean;
  weapon?: 'sword' | 'axe' | 'auto';
  ranged?: boolean;
}

interface BrainState {
  strafeDir: -1 | 0 | 1;
  lastStrafeSwitch: number;
  lastJump: number;
  pendingAttackAt: number | null;
  shieldUntil: number;
  weapon: 'sword' | 'axe';
  lastIdealRange: number;
}

/**
 * Turn a profile + the current situation into an intent.
 *
 * The brain is shared by the real opponent controller (drives a mineflayer bot) and by the
 * sandbox arena (drives a virtual entity), so both behave identically.
 */
export class OpponentBrain {
  private state: BrainState;
  private readonly random: () => number;
  private behaviour: OpponentBehaviour = {};

  constructor(
    public profile: OpponentProfile,
    seed: number = Math.floor(Math.random() * 1e9)
  ) {
    this.random = mulberry32(seed);
    this.state = {
      strafeDir: 1,
      lastStrafeSwitch: 0,
      lastJump: -100,
      pendingAttackAt: null,
      shieldUntil: -100,
      weapon: 'sword',
      lastIdealRange: profile.preferredRange,
    };
  }

  setProfile(profile: OpponentProfile): void {
    this.profile = profile;
  }

  /** Apply drill-specific behaviour (movement style, forced shield, …). */
  setBehaviour(behaviour: OpponentBehaviour): void {
    this.behaviour = { ...this.behaviour, ...behaviour };
  }

  getBehaviour(): OpponentBehaviour {
    return { ...this.behaviour };
  }

  reset(): void {
    this.state = {
      strafeDir: 1,
      lastStrafeSwitch: 0,
      lastJump: -100,
      pendingAttackAt: null,
      shieldUntil: -100,
      weapon: 'sword',
      lastIdealRange: this.profile.preferredRange,
    };
  }

  get currentWeapon(): 'sword' | 'axe' {
    return this.state.weapon;
  }

  think(input: BrainInput): OpponentIntent {
    const { profile, random } = this;
    const { self, target, distance, tick } = input;
    const intent: OpponentIntent = {
      forward: false,
      back: false,
      left: false,
      right: false,
      jump: false,
      sprint: false,
      attack: false,
      shield: false,
      weapon: null,
      aimYaw: self.yaw,
      aimPitch: 0,
    };

    // --- aim: predict slightly, then apply a human-sized error
    const predictionTicks = (1 - profile.predictability) * 2;
    const aimPoint: Vec3Like = {
      x: target.position.x + target.velocity.x * predictionTicks,
      y: target.position.y + 1.2 + target.velocity.y * predictionTicks * 0.5,
      z: target.position.z + target.velocity.z * predictionTicks,
    };
    const desiredYaw = yawTo(self.position, aimPoint);
    const desiredPitch = pitchTo(self.position, aimPoint);
    const jitter = applyAimError(desiredYaw, desiredPitch, profile.aimErrorRadians, random);
    intent.aimYaw = normalizeAngle(self.yaw + normalizeAngle(jitter.yaw - self.yaw) * 0.6);
    intent.aimPitch = jitter.pitch;

    // --- spacing: hold the preferred range, strafing around it
    const style = this.behaviour.moveStyle ?? 'auto';
    const ranged = this.behaviour.ranged ?? profile.ranged === true;
    // Melee spacing must stay *inside* the 3-block reach: holding 3.3 blocks looks like good
    // spacing but can never land a hit, which is exactly the beginner mistake the drills expose.
    const requested = this.behaviour.preferredDistance ?? profile.preferredRange;
    const idealRange = ranged ? requested : Math.min(requested, 2.65);
    const aggression = this.behaviour.aggression ?? profile.aggression;
    this.state.lastIdealRange = idealRange;
    const tolerance = ranged ? 0.8 : 0.35;
    const mayMove = style !== 'stationary';
    if (mayMove && distance > idealRange + tolerance) {
      intent.forward = true;
      if (distance > idealRange + 2.5) intent.sprint = true;
    } else if (mayMove && distance < idealRange - tolerance) {
      // Defensive personalities back off, aggressive ones keep walking in.
      if (aggression < 0.7) intent.back = true;
      else intent.forward = true;
    }

    // strafing, with a change rate expressed per second
    if (style !== 'stationary' && style !== 'jump') {
      const changeChance = (style === 'random' ? 2.5 : profile.strafeFrequency) / 20;
      if (random() < changeChance) this.state.lastStrafeSwitch = tick;
      if (style === 'circle' || style === 'strafe') {
        if (tick - this.state.lastStrafeSwitch > 20) {
          this.state.lastStrafeSwitch = tick;
          this.state.strafeDir = this.state.strafeDir === 1 ? -1 : 1;
        }
      } else if (tick - this.state.lastStrafeSwitch > 4) {
        if (random() < 0.5) this.state.strafeDir = this.state.strafeDir === 1 ? -1 : 1;
      }
      if (this.state.strafeDir === 1) intent.right = true;
      else if (this.state.strafeDir === -1) intent.left = true;
    }

    // jumping
    const jumpRate = style === 'jump' ? 0.6 : profile.jumpChance / 20;
    if (mayMove && tick - this.state.lastJump > 10 && random() < jumpRate) {
      intent.jump = true;
      this.state.lastJump = tick;
    }

    // --- defence: raise the shield when the player swings
    const shieldMode = this.behaviour.shield ?? 'auto';
    if (shieldMode === 'always') {
      intent.shield = true;
    } else if (shieldMode === 'never') {
      intent.shield = false;
    } else {
      if (input.targetAttacking && random() < profile.shieldChance) {
        this.state.shieldUntil = tick + 8 + Math.floor(random() * 6);
      }
      if (tick < this.state.shieldUntil && input.attackReady === false) {
        // Keep the shield up while the weapon is on cooldown; drop it to attack.
        intent.shield = true;
      }
    }

    // --- weapon choice: axe against a shielding player
    if (target.blocking && random() < profile.shieldBreakChance / 20) {
      this.state.weapon = 'axe';
    } else if (!target.blocking && this.state.weapon === 'axe' && random() < 0.05) {
      this.state.weapon = 'sword';
    }
    if (this.behaviour.weapon === 'axe') intent.weapon = 'axe';
    else if (this.behaviour.weapon === 'sword') intent.weapon = 'sword';
    else {
      if (this.state.weapon === 'axe' && target.blocking) intent.weapon = 'axe';
      if (this.state.weapon === 'sword' && target.blocking === false) intent.weapon = 'sword';
    }

    // --- attacking: reaction delay, cadence, deliberate whiffs
    if (input.inReach && input.attackReady && !intent.shield) {
      if (this.state.pendingAttackAt === null) {
        this.state.pendingAttackAt = tick + profile.reactionTicks + Math.floor(random() * 2);
      }
      if (tick >= this.state.pendingAttackAt) {
        intent.attack = true;
        this.state.pendingAttackAt = null;
      }
    } else if (!input.inReach) {
      // Whiff on purpose sometimes: swing just before walking into range.
      if (random() < profile.missChance / 20 && distance < idealRange + 1.2) {
        intent.attack = true;
      }
      this.state.pendingAttackAt = null;
    }

    if (this.behaviour.attack === false) intent.attack = false;
    if (intent.shield && intent.attack) intent.attack = false;
    return intent;
  }
}

/** Convenience: does the entity look like a player we can train against? */
export function isPlayerEntity(entity: TrainableEntity | undefined): boolean {
  return !!entity && (entity.type === 'player' || !!entity.username);
}

/** Ticks a weapon needs between hits (mirrors the vanilla cooldown at 20 TPS). */
export function attackCooldownTicks(attackSpeed: number): number {
  if (!Number.isFinite(attackSpeed) || attackSpeed <= 0) return 12;
  const exact = 20 / attackSpeed;
  const fraction = exact - Math.floor(exact);
  return Math.max(1, fraction > 0.5 ? Math.ceil(exact) : Math.floor(exact));
}

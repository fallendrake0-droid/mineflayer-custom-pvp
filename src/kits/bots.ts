import { OpponentBrain, OpponentIntent, OpponentProfile, OPPONENT_PROFILES, profileAtDifficulty } from '../training/opponents';
import { Capability, DifficultyLevel } from '../training/types';
import { KitHotbarEntry, KitAction, KitContext, KitStrategy, createStrategy } from './strategies';
import { KitRegistry } from './registry';
import { KitDefinition, KitPlan, StrategyId } from './types';
import { planKit } from './validate';

/**
 * Kit-aware bots.
 *
 * A kit bot is three pieces glued together:
 *
 *  1. an {@link OpponentProfile} — reaction delay, aim error, whiff rate, shield tendency;
 *  2. a personality — how those numbers are spent (aggressive, defensive, …);
 *  3. a {@link KitStrategy} — what the kit makes possible (smash, crystal, potion, bow, glide).
 *
 * Difficulty and personality only ever change *decisions and timing*. They never change weapon
 * damage, enchantment levels or the loadout: a Master bot with a diamond sword hits exactly as hard
 * as a Beginner bot with a diamond sword.
 */

export interface KitDifficulty {
  id: string;
  name: string;
  /** Numeric level used by the engine (1-5). */
  level: DifficultyLevel;
  description: string;
  /** Adaptive bots move one step towards the player's level after each drill. */
  adaptive?: boolean;
}

export const KIT_DIFFICULTIES: readonly KitDifficulty[] = Object.freeze([
  { id: 'beginner', name: 'Beginner', level: 1, description: 'Slow reactions, heavy aim error, forgiving spacing.' },
  { id: 'casual', name: 'Casual', level: 2, description: 'Plays for fun: late attacks, loose tracking.' },
  { id: 'intermediate', name: 'Intermediate', level: 3, description: 'Solid fundamentals, punishes obvious mistakes.' },
  { id: 'advanced', name: 'Advanced', level: 4, description: 'Tight spacing, crit timing, shield awareness.' },
  { id: 'expert', name: 'Expert', level: 5, description: 'Near-human optimum: fast reactions, few whiffs.' },
  { id: 'master', name: 'Master', level: 5, description: 'Expert timing with perfect kit usage and no wasted consumables.' },
  { id: 'adaptive', name: 'Adaptive', level: 3, description: 'Starts at intermediate and tracks the player’s results.', adaptive: true },
]);

export function difficultyById(id: string | undefined): KitDifficulty {
  const found = KIT_DIFFICULTIES.find((entry) => entry.id === id);
  return found ?? KIT_DIFFICULTIES[2];
}

export interface KitPersonality {
  id: string;
  name: string;
  description: string;
  /** Multipliers/additions applied on top of the difficulty profile. */
  aggression: number;
  strafeMultiplier: number;
  jumpMultiplier: number;
  shieldBias: number;
  /** How strongly the bot trades instead of resetting the fight. */
  tradeBias: number;
  /** Chance per second to abandon a pattern and reset spacing. */
  resetBias: number;
}

export const KIT_PERSONALITIES: readonly KitPersonality[] = Object.freeze([
  {
    id: 'aggressive',
    name: 'Aggressive',
    description: 'Walks forward constantly and trades even when behind.',
    aggression: 0.98,
    strafeMultiplier: 0.8,
    jumpMultiplier: 1.1,
    shieldBias: -0.25,
    tradeBias: 0.9,
    resetBias: 0.15,
  },
  {
    id: 'defensive',
    name: 'Defensive',
    description: 'Holds the shield, keeps distance and only commits to safe hits.',
    aggression: 0.25,
    strafeMultiplier: 0.7,
    jumpMultiplier: 0.6,
    shieldBias: 0.3,
    tradeBias: 0.2,
    resetBias: 0.5,
  },
  {
    id: 'tactical',
    name: 'Tactical',
    description: 'Plays the kit: cooldowns first, consumables only when they pay off.',
    aggression: 0.55,
    strafeMultiplier: 1,
    jumpMultiplier: 1,
    shieldBias: 0.1,
    tradeBias: 0.5,
    resetBias: 0.35,
  },
  {
    id: 'combo',
    name: 'Combo-focused',
    description: 'Chains sprint resets and crits, looking for the 3-hit string.',
    aggression: 0.75,
    strafeMultiplier: 1.2,
    jumpMultiplier: 1.3,
    shieldBias: -0.1,
    tradeBias: 0.7,
    resetBias: 0.1,
  },
  {
    id: 'movement',
    name: 'Movement-focused',
    description: 'Strafes and jumps constantly, hard to corner.',
    aggression: 0.6,
    strafeMultiplier: 1.9,
    jumpMultiplier: 1.8,
    shieldBias: 0,
    tradeBias: 0.45,
    resetBias: 0.6,
  },
  {
    id: 'counter',
    name: 'Counterattacker',
    description: 'Waits for the player’s swing, then punishes the recovery.',
    aggression: 0.35,
    strafeMultiplier: 1.1,
    jumpMultiplier: 0.8,
    shieldBias: 0.2,
    tradeBias: 0.35,
    resetBias: 0.65,
  },
  {
    id: 'unpredictable',
    name: 'Unpredictable',
    description: 'Randomises everything it can without breaking the rules.',
    aggression: 0.65,
    strafeMultiplier: 2.2,
    jumpMultiplier: 2.2,
    shieldBias: 0.05,
    tradeBias: 0.55,
    resetBias: 0.8,
  },
  {
    id: 'survival',
    name: 'Survival-focused',
    description: 'Treats health as the score: heals early, disengages, never dies for a trade.',
    aggression: 0.3,
    strafeMultiplier: 1.3,
    jumpMultiplier: 0.9,
    shieldBias: 0.25,
    tradeBias: 0.15,
    resetBias: 0.9,
  },
]);

export function personalityById(id: string | undefined): KitPersonality {
  const found = KIT_PERSONALITIES.find((entry) => entry.id === id);
  return found ?? KIT_PERSONALITIES[2];
}

/** Compose difficulty + personality into the profile the opponent brain consumes. */
export function composeProfile(
  personalityId: string | undefined,
  difficultyId: string | undefined
): OpponentProfile {
  const personality = personalityById(personalityId);
  const difficulty = difficultyById(difficultyId);
  const base = OPPONENT_PROFILES.intermediate;
  const scaled = profileAtDifficulty(base, difficulty.level);
  return {
    ...scaled,
    id: `${personality.id}-${difficulty.id}`,
    name: `${difficulty.name} ${personality.name}`,
    description: `${difficulty.description} ${personality.description}`,
    aggression: Math.min(1, Math.max(0, scaled.aggression * personality.aggression + 0.15 * personality.tradeBias)),
    strafeFrequency: Math.max(0.05, scaled.strafeFrequency * personality.strafeMultiplier),
    jumpChance: Math.min(0.5, scaled.jumpChance * personality.jumpMultiplier + 0.01),
    shieldChance: Math.min(0.98, Math.max(0, scaled.shieldChance + personality.shieldBias)),
    // Master is the only level that removes reaction delay entirely; everything else keeps a human one.
    reactionTicks: difficulty.id === 'master' ? 1 : scaled.reactionTicks,
    attackIntervalTicks: difficulty.id === 'master' ? 0 : scaled.attackIntervalTicks,
  };
}

/** Hotbar view of a kit plan, for strategy decisions. */
export function hotbarFromPlan(plan: KitPlan): Array<KitHotbarEntry | null> {
  const hotbar: Array<KitHotbarEntry | null> = Array.from({ length: 9 }, () => null);
  for (const entry of plan.hotbar) {
    const index = Number.parseInt(entry.slot.split('.')[1] ?? '', 10);
    if (!Number.isInteger(index) || index < 0 || index > 8) continue;
    hotbar[index] = {
      slot: index,
      id: entry.item.id,
      ...(entry.item.potion ? { potion: entry.item.potion.base } : {}),
      count: entry.item.count ?? 1,
    };
  }
  return hotbar;
}

/** Every item id a kit puts on the player. */
export function kitItemIds(kit: KitDefinition): string[] {
  const plan = planKit(kit);
  return plan.items.map((entry) => entry.item.id);
}

export interface KitBotOptions {
  registry: KitRegistry;
  kitId: string;
  personality?: string;
  difficulty?: string;
  /** Overrides the kit's own strategy (used by drills that force a behaviour). */
  strategy?: StrategyId;
  seed?: number;
}

export interface KitBotDecision {
  /** What the generic brain wants (with the strategy's attack/jump/aim merged in). */
  intent: OpponentIntent;
  /** What the kit adds. */
  action: KitAction | null;
  tick: number;
}

/**
 * A kit-aware bot.
 *
 * `think()` is pure: it takes a snapshot and returns decisions. Executing them is the caller's job
 * (`src/kits/runtime.ts` for a live mineflayer bot, the sandbox for simulated practice).
 */
export class KitBot {
  readonly kit: KitDefinition;
  profile: OpponentProfile;
  readonly personality: KitPersonality;
  difficulty: KitDifficulty;
  readonly strategy: KitStrategy;
  readonly hotbar: Array<KitHotbarEntry | null>;
  /** Item ids of the loadout, computed once: `think()` runs every tick and must stay cheap. */
  private readonly loadoutIds: string[];
  private readonly brain: OpponentBrain;
  private tickCount = 0;
  private readonly seed: number;
  /** Hotbar slot the bot last selected, so strategies know what is in hand. */
  private handSlot: number | null = null;

  constructor(options: KitBotOptions) {
    const kit = options.registry.get(options.kitId);
    if (!kit) throw new Error(`kit "${options.kitId}" is not available`);
    this.kit = kit;
    this.personality = personalityById(options.personality);
    this.difficulty = difficultyById(options.difficulty);
    this.profile = composeProfile(this.personality.id, this.difficulty.id);
    this.strategy = createStrategy(options.strategy ?? kit.strategy);
    this.hotbar = hotbarFromPlan(options.registry.plan(kit.id));
    this.loadoutIds = kitItemIds(kit);
    this.seed = options.seed ?? 1;
    this.brain = new OpponentBrain(this.profile, this.seed);
  }

  /** Items this bot is allowed to use — everything else is a missing-item skip. */
  get loadout(): string[] {
    return this.loadoutIds;
  }

  get offhand(): string | null {
    return this.kit.offhand?.id ?? null;
  }

  reset(): void {
    this.brain.reset();
    this.strategy.reset();
    this.tickCount = 0;
    this.handSlot = null;
  }

  /**
   * Produce this tick's decisions.
   *
   * `input` is the same shape the sandbox and the real controller already build, so kit bots work in
   * both places without a second code path.
   */
  think(
    input: Parameters<OpponentBrain['think']>[0],
    environment: {
      self?: Partial<KitContext['self']>;
      capabilities?: Partial<Record<Capability, boolean>>;
    } = {}
  ): KitBotDecision {
    this.tickCount += 1;
    const intent = this.brain.think(input);
    const context: KitContext = {
      kitId: this.kit.id,
      kit: this.kit,
      tick: this.tickCount,
      self: {
        position: input.self.position,
        velocity: (environment.self?.velocity as KitContext['self']['velocity']) ?? { x: 0, y: 0, z: 0 },
        onGround: environment.self?.onGround ?? true,
        health: input.self.health,
        fallDistance: environment.self?.fallDistance ?? 0,
        blocking: input.self.blocking,
      },
      target: {
        position: input.target.position,
        velocity: input.target.velocity,
        health: input.target.health,
        blocking: input.target.blocking,
      },
      distance: input.distance,
      inReach: input.inReach,
      attackReady: input.attackReady,
      hotbar: this.hotbar,
      held: this.handSlot === null ? null : this.hotbar[this.handSlot]?.id ?? null,
      available: this.loadout,
      offhand: this.offhand,
      capabilities: environment.capabilities ?? {},
    };
    const action = this.strategy.plan(context);
    if (action && typeof action.useSlot === 'number') this.handSlot = action.useSlot;
    if (action?.attack) intent.attack = true;
    if (action?.jump) intent.jump = true;
    if (typeof action?.yaw === 'number') intent.aimYaw = action.yaw;
    if (typeof action?.pitch === 'number') intent.aimPitch = action.pitch;
    return { intent, action, tick: this.tickCount };
  }

  /**
   * Change the difficulty mid-run (used by the Adaptive preset).
   *
   * Only the profile is recomposed: the loadout, the strategy and the seed stay exactly as they are.
   */
  setDifficulty(difficultyId: string): void {
    this.difficulty = difficultyById(difficultyId);
    this.profile = composeProfile(this.personality.id, this.difficulty.id);
    this.brain.setProfile(this.profile);
  }

  /** One-line description for the dashboard. */
  describe(): string {
    return `${this.difficulty.name} ${this.personality.name} · ${this.kit.name} (${this.strategy.name})`;
  }
}

export interface KitChoice {
  kit: KitDefinition | null;
  reason: string;
}

/**
 * Pick a kit the bot can actually use.
 *
 * Preference order: an explicit request, then the arena's kits, then the drill's kits, then anything;
 * within a group the closest difficulty to the requested one wins. Kits whose capabilities are
 * missing in this environment are skipped with the reason recorded.
 */
export function chooseKit(
  registry: KitRegistry,
  options: {
    requested?: string;
    arena?: string;
    drill?: string;
    difficulty?: string;
    capabilities?: Record<string, boolean | undefined>;
  } = {}
): KitChoice {
  const difficulty = difficultyById(options.difficulty);
  // An empty kit (the `custom` template before it is filled in) is never chosen automatically: a bot
  // with no weapon would just stand there. An explicit request is still honoured.
  const usable = registry
    .list()
    .filter((kit) => {
      const caps = kit.requiredCapabilities ?? [];
      return caps.every((capability) => options.capabilities?.[capability] !== false);
    })
    .filter((kit) => kitItemIds(kit).length > 0);
  if (options.requested) {
    const kit = registry.get(options.requested);
    if (!kit) return { kit: null, reason: `kit "${options.requested}" is unknown or disabled` };
    const missing = (kit.requiredCapabilities ?? []).filter((cap) => options.capabilities?.[cap] === false);
    if (missing.length) return { kit: null, reason: `${kit.id} needs ${missing.join(', ')} which this environment lacks` };
    return { kit, reason: 'requested by the caller' };
  }
  const groups: Array<{ label: string; kits: KitDefinition[] }> = [];
  if (options.arena) groups.push({ label: `arena ${options.arena}`, kits: registry.forArena(options.arena) });
  if (options.drill) groups.push({ label: `drill ${options.drill}`, kits: registry.forDrill(options.drill) });
  groups.push({ label: 'any kit', kits: usable });
  for (const group of groups) {
    const candidates = group.kits.filter((kit) => usable.includes(kit));
    if (!candidates.length) continue;
    const sorted = [...candidates].sort(
      (a, b) => Math.abs(a.difficulty - difficulty.level) - Math.abs(b.difficulty - difficulty.level)
    );
    return { kit: sorted[0], reason: `closest difficulty in ${group.label}` };
  }
  return { kit: null, reason: 'no kit is compatible with this environment' };
}

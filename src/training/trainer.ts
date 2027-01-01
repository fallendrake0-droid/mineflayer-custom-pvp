import { DrillEvent, DrillMetadata, OpponentHandle } from './drill';
import { createDrill, listDrills } from './drills';
import { DrillRunner } from './engine';
import { SessionMetrics } from './metrics';
import { getOpponentProfile, profileAtDifficulty, OPPONENT_PROFILES } from './opponents';
import { SandboxArena } from './sandbox';
import { TrainingStore, TrainingProfile, RoutineDefinition } from './storage';
import {
  RecordOutcome,
  achievementList,
  historyPoints,
  levelInfo,
  personalBests,
  recordSession,
  skillSummary,
  totalTicks,
} from './progression';
import { Recommendation, progressOverview, recommendDrills, suggestedDifficulty } from './recommend';
import { buildDrillConfig, validateRoutine } from './custom';
import { ACADEMY_ARENAS, ACADEMY_KITS, WorldAction, WorldControl, arenaForDrill } from './world';
import { KIT_DIFFICULTIES, KIT_PERSONALITIES, chooseKit } from '../kits/bots';
import { KitRegistry, defaultKits } from '../kits/registry';
import {
  Capability,
  MetricSnapshot,
  DifficultyLevel,
  DrillCategory,
  DrillConfig,
  SessionResult,
  SkillTag,
  StudentHandle,
  TrainableBot,
  clampDifficulty,
} from './types';

export type TrainerMode = 'sandbox' | 'live';

export interface StartOptions {
  drillId: string;
  mode?: string;
  difficulty?: DifficultyLevel | number;
  durationTicks?: number;
  maxAttempts?: number;
  targetScore?: number;
  opponentProfile?: string;
  /** Sandbox: the skill of the simulated student. Ignored for a real player. */
  studentProfile?: string;
  /** Override {@link TrainerOptions.stageArena} for this session. */
  stageArena?: boolean;
  /** Kit for this session (id from the kit registry); `null` clears it. Overrides the default. */
  kitId?: string | null;
  /** Bot personality for this session. */
  personality?: string;
  /** Drill specific options (see each drill's docs). */
  options?: Record<string, number | string | boolean>;
}

export interface TrainerOptions {
  store?: TrainingStore;
  /** Real bot (live mode). When absent the sandbox arena is used. */
  trainer?: TrainableBot;
  student?: StudentHandle;
  opponent?: OpponentHandle;
  /** Sandbox arena configuration (sandbox mode only). */
  sandbox?: { seed?: number; studentProfile?: string; trainerProfile?: string; groundY?: number };
  capabilities?: Partial<Record<Capability, boolean>>;
  now?: () => number;
  /** Called after every finished session (dashboards, tests, integrations). */
  onFinish?: (result: SessionResult, outcome: RecordOutcome) => void;
  /** Bridge to the in-world command blocks (live servers only). */
  world?: WorldControl;
  /**
   * When true and a world link is attached, starting a live session stages the arena first:
   * teleport the student into the matching arena, reset it, hand out the kit.
   */
  stageArena?: boolean;
  onEvent?: (event: DrillEvent) => void;
  /** Default kit for every session (bots use its strategy, the world hands it out). */
  kitId?: string;
  /** Default bot personality (see `KIT_PERSONALITIES`). */
  personality?: string;
  /** Kit difficulty preset (see `KIT_DIFFICULTIES`). */
  kitDifficulty?: string;
  /** Kit registry override (tests, custom configurations). */
  kits?: KitRegistry;
}

export interface ActiveSession {
  drillId: string;
  drillName: string;
  category: DrillCategory;
  mode: string;
  difficulty: DifficultyLevel;
  elapsedTicks: number;
  durationTicks: number;
  score: number;
  metrics: SessionMetrics;
  /** `{ score, metrics }` snapshot for the dashboard (recomputed on demand, cheap at 1 Hz). */
  snapshot: { score: number; metrics: MetricSnapshot };
  simulated: boolean;
}

export interface SectionState {
  key: string;
  title: string;
  category: DrillCategory;
  drills: DrillMetadata[];
  /** False when this environment cannot run the drill (e.g. minecart without rails). */
  available: boolean;
  recommendedDifficulty: DifficultyLevel;
  lastSession: SessionResult | null;
  best: number;
}

export interface WorldState {
  /** 'live' when a server connection is attached, otherwise 'sandbox'. */
  mode: TrainerMode;
  linked: boolean;
  connection: string;
  arenas: Array<{ id: string; name: string; kit: string; drills: string[]; teleport: string; reset: string; summary: string }>;
  kits: string[];
  lastAction: WorldAction | null;
  log: WorldAction[];
}

export interface DashboardState {
  profile: {
    level: ReturnType<typeof levelInfo>;
    xp: number;
    sessions: number;
    minutes: number;
    streak: { current: number; best: number };
    achievements: ReturnType<typeof achievementList>;
    challenges: { daily: TrainingProfile['daily']; weekly: TrainingProfile['weekly'] };
    personalBests: Array<{ drillId: string; score: number }>;
  };
  skills: ReturnType<typeof skillSummary>;
  recommendations: Recommendation[];
  history: ReturnType<typeof historyPoints>;
  sections: SectionState[];
  active: ActiveSession | null;
  lastResult: SessionResult | null;
  routines: RoutineDefinition[];
  world: WorldState;
  bot: {
    profiles: Array<{ id: string; name: string; aggression: number; description: string }>;
    active: string | null;
    simulated: boolean;
    capabilities: Record<string, boolean>;
    /** Selected kit id, if any. */
    kit: string | null;
    kitDetail: ReturnType<KitRegistry['summary']>[number] | null;
    kitProblem: string | null;
    personality: string;
    personalities: Array<{ id: string; name: string; description: string }>;
    difficulties: Array<{ id: string; name: string; level: number; description: string; adaptive?: boolean }>;
    kits: ReturnType<KitRegistry['summary']>;
    /** Adaptive kit difficulty state. */
    adaptive: { enabled: boolean; level: number };
  };
  settings: TrainingProfile['settings'];
  simulated: boolean;
}

const OPPONENT_PROFILE_LIST = Object.values(OPPONENT_PROFILES);

/** Dashboard sections and the drills that live in them. */
export const SECTION_TITLES: Array<{ key: string; title: string; drillIds: string[] }> = [
  { key: 'aim', title: 'Aim', drillIds: ['aim'] },
  { key: 'shield', title: 'Shield', drillIds: ['shield'] },
  { key: 'shieldBreak', title: 'Shield break', drillIds: ['shieldBreak'] },
  { key: 'combo', title: 'Combo', drillIds: ['combo'] },
  { key: 'spacing', title: 'Spacing', drillIds: ['spacing'] },
  { key: 'movement', title: 'Movement', drillIds: ['movement'] },
  { key: 'crits', title: 'Critical hits', drillIds: ['crits'] },
  { key: 'projectile', title: 'Projectiles', drillIds: ['projectile'] },
  { key: 'cart', title: 'Minecart', drillIds: ['cart'] },
  { key: 'reaction', title: 'Reaction', drillIds: ['reaction'] },
  { key: 'clutch', title: 'Clutching', drillIds: ['clutch'] },
  { key: 'hotbar', title: 'Hotbar', drillIds: ['hotbar'] },
  { key: 'decision', title: 'Decisions', drillIds: ['decision'] },
  { key: 'bot', title: 'Bot arena', drillIds: [] },
  { key: 'custom', title: 'Custom drills', drillIds: [] },
  { key: 'statistics', title: 'Statistics', drillIds: [] },
  { key: 'progression', title: 'Progression', drillIds: [] },
  { key: 'world', title: 'World controls', drillIds: [] },
  { key: 'config', title: 'Configuration', drillIds: [] },
];

/**
 * The trainer: one entry point for sessions, progress and the dashboard.
 *
 * It works in two modes:
 *  - **sandbox** — no server needed; a simulated learner stands in for the human, so every drill can
 *    be exercised, tested and demoed offline. Results are flagged `simulated: true`.
 *  - **live** — a real mineflayer bot is the sparring partner and a real player is measured.
 *
 * Both modes go through the same {@link DrillRunner}, so scoring and metrics cannot diverge.
 */
export class PvpTrainer {
  readonly store: TrainingStore;
  private readonly options: TrainerOptions;
  private readonly simulated: boolean;
  private arena: SandboxArena | null = null;
  private runner: DrillRunner | null = null;
  private active: ActiveSession | null = null;
  private lastResult: SessionResult | null = null;
  private kitSelection: string | null = null;
  /** Adaptive kit difficulty: current numeric level (1-5) and whether adaptation is on. */
  private kitAdaptive = false;
  private kitLevel: DifficultyLevel = 3;
  private personalitySelection = 'tactical';
  private kitProblemText: string | null = null;
  private lastOutcome: RecordOutcome | null = null;
  private routineRun: { routine: RoutineDefinition; index: number } | null = null;
  private readonly worldControl: WorldControl;
  private readonly drillFocus: Record<string, SkillTag[]>;
  /** Registry swapped at runtime by the config website; wins over the constructor option. */
  private registry: KitRegistry | null = null;

  constructor(options: TrainerOptions = {}) {
    this.options = options;
    this.store = options.store ?? new TrainingStore();
    this.simulated = !options.trainer;
    this.drillFocus = Object.fromEntries(listDrills().map((drill) => [drill.id, drill.focus]));
    this.worldControl = options.world ?? new WorldControl();
    if (options.personality) this.personalitySelection = options.personality;
    if (options.kitId) this.setKit(options.kitId, options.personality, options.kitDifficulty);
  }

  /** Bridge to the in-world command blocks (teleports, resets, kits, timers). */
  get world(): WorldControl {
    return this.worldControl;
  }

  /** True when sessions run against the offline sandbox. */
  get isSimulated(): boolean {
    return this.simulated;
  }

  get current(): ActiveSession | null {
    return this.active;
  }

  get last(): SessionResult | null {
    return this.lastResult;
  }

  get profile(): TrainingProfile {
    return this.store.data;
  }

  /** Sandbox arena (created lazily); `null` in live mode. */
  get arenaRef(): SandboxArena | null {
    return this.arena;
  }

  /** Kit registry this trainer resolves kit ids against. */
  get kits(): KitRegistry {
    return this.registry ?? this.options.kits ?? defaultKits();
  }

  /**
   * Swap the whole catalogue (the config website saves a file, then hands the rebuilt registry here).
   * The current selection is re-validated against the new catalogue instead of silently pointing at
   * a kit that no longer exists.
   */
  useRegistry(registry: KitRegistry): void {
    this.registry = registry;
    const current = this.kitSelection;
    this.kitSelection = null;
    this.kitProblemText = null;
    this.arena?.useKit(null);
    this.options.opponent?.setKit?.(null);
    if (!current) return;
    const preset = this.kitAdaptive
      ? 'adaptive'
      : KIT_DIFFICULTIES.find((entry) => entry.level === this.kitLevel)?.id;
    const applied = this.setKit(current, this.personalitySelection, preset);
    if (!applied) {
      this.kitProblemText = `kit "${current}" is not available in the new config${this.kitProblemText ? `: ${this.kitProblemText}` : ''}`;
    }
  }

  /** Kit currently selected for the bot, or null. */
  get kitId(): string | null {
    return this.kitSelection;
  }

  /** Personality currently selected for the bot. */
  get personality(): string {
    return this.personalitySelection;
  }

  /**
   * Select a kit for the bot (and for the world when staging).
   *
   * Returns the resolved kit id, or `null` when the kit does not exist / cannot run here; the reason
   * is kept in {@link kitProblem} so the dashboard can show it instead of a silent no-op.
   */
  setKit(kitId: string | null, personality?: string, difficulty?: string): string | null {
    if (!kitId) {
      this.kitSelection = null;
      this.kitProblemText = null;
      this.arena?.useKit(null);
      this.options.opponent?.setKit?.(null);
      return null;
    }
    const choice = chooseKit(this.kits, {
      requested: kitId,
      difficulty: difficulty ?? this.options.kitDifficulty,
      capabilities: this.capabilities(),
    });
    if (!choice.kit) {
      this.kitProblemText = choice.reason;
      return null;
    }
    this.kitSelection = choice.kit.id;
    this.personalitySelection = personality ?? this.personalitySelection;
    this.kitProblemText = null;
    const preset = difficulty ?? this.options.kitDifficulty;
    this.kitAdaptive = preset === 'adaptive';
    if (preset && preset !== 'adaptive') {
      const level = KIT_DIFFICULTIES.find((entry) => entry.id === preset)?.level;
      if (level) this.kitLevel = level;
    }
    if (this.simulated) {
      this.ensureArena().useKit(choice.kit.id, {
        personality: this.personalitySelection,
        difficulty: this.kitAdaptive ? undefined : preset,
        registry: this.kits,
      });
    } else {
      // Live mode: hand the kit to the real bot's controller so the selection takes effect now,
      // not at the next createLiveTraining call.
      this.options.opponent?.setKit?.(choice.kit.id, {
        personality: this.personalitySelection,
        difficulty: this.kitAdaptive ? undefined : preset,
      });
    }
    return choice.kit.id;
  }

  /** Why the last kit selection failed, if it did. */
  get kitProblem(): string | null {
    return this.kitProblemText;
  }

  /** Kit details for the dashboard. */
  kitSummary(): ReturnType<KitRegistry['summary']> {
    return this.kits.summary();
  }

  private ensureArena(): SandboxArena {
    if (this.arena) return this.arena;
    this.arena = new SandboxArena({
      seed: this.options.sandbox?.seed,
      studentProfile: this.options.sandbox?.studentProfile,
      trainerProfile: this.options.sandbox?.trainerProfile,
      groundY: this.options.sandbox?.groundY,
    });
    return this.arena;
  }

  /** Start a drill. Returns the active session snapshot (or throws for unknown drills). */
  start(options: StartOptions): ActiveSession {
    if (this.active) this.stop('replaced by a new session');
    const drill = createDrill(options.drillId);
    const difficulty = clampDifficulty(options.difficulty ?? this.store.data.settings.difficulty);
    const mode = options.mode ?? drill.metadata.defaultMode ?? 'default';

    let trainer: TrainableBot;
    let student: StudentHandle;
    let opponent: OpponentHandle | undefined;

    if (this.simulated) {
      const arena = this.ensureArena();
      arena.resetFight();
      arena.setStudentProfile(options.studentProfile ?? this.store.data.settings.opponentProfile ?? 'intermediate');
      arena.setTrainerProfile(options.opponentProfile ?? this.profileForDifficulty(difficulty));
      let sessionKit = options.kitId === undefined ? this.kitSelection : options.kitId;
      // A kit requested for this session becomes the selection, so the dashboard shows what the bot
      // is actually carrying rather than the previous choice — but only if it really exists.
      if (sessionKit && !this.kits.has(sessionKit)) {
        this.kitProblemText = `kit "${sessionKit}" is unknown or disabled`;
        sessionKit = null;
      }
      if (sessionKit) this.kitSelection = sessionKit;
      else if (options.kitId === null) this.kitSelection = null;
      if (options.personality) this.personalitySelection = options.personality;
      if (sessionKit) {
        arena.useKit(sessionKit, {
          personality: options.personality ?? this.personalitySelection,
          difficulty: options.difficulty ? undefined : this.options.kitDifficulty,
          registry: this.kits,
        });
      } else {
        arena.useKit(null);
      }
      trainer = arena;
      student = arena.student;
      opponent = arena.opponent;
    } else {
      trainer = this.options.trainer!;
      student = this.options.student!;
      opponent = this.options.opponent;
    }

    const config: DrillConfig = {
      ...buildDrillConfig({
        name: drill.metadata.name,
        drillId: drill.metadata.id,
        difficulty,
        durationTicks: options.durationTicks ?? drill.metadata.defaultDurationTicks,
        opponentProfile: options.opponentProfile,
        mode,
        options: options.options,
        maxAttempts: options.maxAttempts,
        targetScore: options.targetScore,
      }),
    };
    if (config.options) config.options = { ...config.options, mode };

    this.runner = new DrillRunner({
      trainer,
      student,
      opponent,
      drill,
      config,
      difficulty,
      profileId: options.opponentProfile ?? this.profileForDifficulty(difficulty),
      simulated: this.simulated,
      capabilities: this.capabilities(),
      now: this.options.now,
      onEvent: (event) => this.options.onEvent?.(event),
      onFinish: (result) => this.finishSession(result),
    });
    this.runner.start();
    const stage = options.stageArena ?? this.options.stageArena ?? false;
    if (stage && !this.simulated && this.worldControl.linked) {
      const arenaId = arenaForDrill(drill.metadata.id);
      if (arenaId) {
        const arena = this.worldControl.findArena(arenaId);
        // Fire and forget: the session must not be blocked on a server round-trip, but every result
        // lands in the world log the dashboard shows, including refusals.
        void this.worldControl.stage(arenaId, this.kitSelection ?? arena?.kit);
      }
    }
    this.active = {
      drillId: drill.metadata.id,
      drillName: drill.metadata.name,
      category: drill.metadata.category,
      mode,
      difficulty,
      elapsedTicks: 0,
      durationTicks: config.durationTicks ?? drill.metadata.defaultDurationTicks,
      score: 0,
      metrics: (this.runner as unknown as { metrics: SessionMetrics }).metrics,
      snapshot: { score: 0, metrics: (this.runner as unknown as { metrics: SessionMetrics }).metrics.snapshot() },
      simulated: this.simulated,
    };
    return this.active;
  }

  /** Stop the running session and record it. */
  stop(reason = 'stopped by the user'): SessionResult | null {
    if (!this.runner) return this.lastResult;
    const result = this.runner.stop(reason);
    this.cleanup();
    return result;
  }

  /**
   * Advance the simulation by one tick (sandbox mode only).
   * Live mode is driven by the bot's own `physicsTick` event.
   */
  tick(): void {
    if (!this.arena || !this.active) return;
    this.arena.tickWorld();
    this.syncActive();
  }

  /** Run `ticks` sandbox ticks in one call (tests, batch training, demos). */
  advance(ticks: number): void {
    for (let index = 0; index < ticks && this.active; index += 1) this.tick();
  }

  private syncActive(): void {
    if (!this.active || !this.runner) return;
    const runner = this.runner as unknown as { tickCount: number };
    this.active.elapsedTicks = runner.tickCount;
    this.active.score = this.active.metrics.score();
    this.active.snapshot = { score: this.active.score, metrics: this.active.metrics.snapshot() };
  }

  /** True when every capability the drill requires is available in this environment. */
  isAvailable(drill: DrillMetadata): boolean {
    const caps = this.capabilities();
    return drill.requires.every((capability) => caps[capability] !== false);
  }

  private capabilities(): Partial<Record<Capability, boolean>> {
    if (this.options.capabilities) return this.options.capabilities;
    if (this.simulated) {
      return {
        melee: true,
        shields: true,
        attackCooldown: true,
        projectiles: true,
        arrows: true,
        minecart: false,
        vehicle: false,
        waterBucket: false,
        blocks: false,
        food: true,
        potions: true,
        // Elytra flight cannot be steered here, so it is reported as unavailable rather than faked.
        elytra: false,
        opponent: true,
      };
    }
    return {};
  }

  private profileForDifficulty(difficulty: DifficultyLevel): string {
    const ladder = ['beginner', 'cautious', 'intermediate', 'expert', 'insane'];
    return ladder[Math.min(ladder.length - 1, Math.max(0, difficulty - 1))];
  }

  private finishSession(result: SessionResult): void {
    this.lastResult = result;
    // Adaptive preset: pass raises the level, fail lowers it. Only the bot's timing changes — the
    // loadout is fixed for the lifetime of the selection.
    if (this.kitAdaptive && this.kitSelection) {
      if (result.status === 'completed' && result.score >= 70) this.kitLevel = Math.min(5, this.kitLevel + 1) as DifficultyLevel;
      else if (result.status === 'failed' || result.score < 35) this.kitLevel = Math.max(1, this.kitLevel - 1) as DifficultyLevel;
      this.arena?.adjustKitDifficulty(this.kitLevel);
    }
    this.lastOutcome = recordSession(
      this.store.data,
      result,
      listDrills().map((drill) => drill.id),
      this.drillFocus,
      this.options.now ? new Date(this.options.now!()) : new Date()
    );
    this.store.save();
    this.cleanup();
    this.options.onFinish?.(result, this.lastOutcome);
    const routine = this.routineRun;
    if (routine) {
      routine.index += 1;
      if (routine.index < routine.routine.steps.length) {
        const step = routine.routine.steps[routine.index];
        const next = this.start({
          drillId: step.drillId,
          mode: step.mode,
          difficulty: step.difficulty,
          durationTicks: step.durationTicks,
          opponentProfile: step.opponentProfile,
          options: step.options,
        });
        this.active = next;
      } else {
        this.routineRun = null;
      }
    }
  }

  private cleanup(): void {
    this.runner = null;
    this.active = null;
  }

  // ------------------------------------------------------------------ progress

  /** Full dashboard snapshot: everything the UI needs in one payload. */
  dashboard(): DashboardState {
    const profile = this.store.data;
    const all = listDrills();
    const sections: SectionState[] = SECTION_TITLES.map((section) => {
      const drills = section.drillIds
        .map((id) => all.find((drill) => drill.id === id))
        .filter((drill): drill is DrillMetadata => !!drill);
      const ids = drills.map((drill) => drill.id);
      const last = [...profile.sessions].reverse().find((entry) => ids.includes(entry.result.drillId));
      return {
        key: section.key,
        title: section.title,
        category: drills[0]?.category ?? 'custom',
        drills,
        available: drills.every((drill) => this.isAvailable(drill)),
        recommendedDifficulty: suggestedDifficulty(profile, ids[0] ?? 'aim'),
        lastSession: last?.result ?? null,
        best: ids.length > 0 ? Math.max(...ids.map((id) => profile.personalBests[id] ?? 0)) : 0,
      };
    });

    return {
      profile: {
        level: levelInfo(profile.xp),
        xp: profile.xp,
        sessions: profile.sessions.length,
        minutes: Math.round(totalTicks(profile) / 1200),
        streak: { ...profile.streak },
        achievements: achievementList(profile),
        challenges: { daily: profile.daily, weekly: profile.weekly },
        personalBests: personalBests(profile),
      },
      skills: skillSummary(profile, this.drillFocus),
      recommendations: recommendDrills(
        profile,
        all.filter((drill) => this.isAvailable(drill)),
        { drillFocus: this.drillFocus }
      ),
      history: historyPoints(profile, undefined, 60),
      sections,
      active: this.active,
      lastResult: this.lastResult,
      routines: profile.routines,
      world: {
        mode: this.simulated ? 'sandbox' : 'live',
        linked: this.worldControl.linked,
        connection: this.worldControl.connection,
        arenas: ACADEMY_ARENAS.map((arena) => ({
          id: arena.id,
          name: arena.name,
          kit: arena.kit,
          drills: [...arena.drills],
          teleport: arena.teleport,
          reset: arena.reset,
          summary: arena.summary,
        })),
        kits: [...ACADEMY_KITS],
        lastAction: this.worldControl.lastAction,
        log: this.worldControl.log.slice(-10),
      },
      bot: {
        profiles: OPPONENT_PROFILE_LIST.map((profile) => ({
          id: profile.id,
          name: profile.name,
          aggression: profile.aggression,
          description: profile.description,
        })),
        active: profile.settings.opponentProfile ?? null,
        simulated: this.simulated,
        capabilities: { ...this.capabilities },
        kit: this.kitSelection,
        kitDetail: this.kitSelection ? this.kitSummary().find((kit) => kit.id === this.kitSelection) ?? null : null,
        kitProblem: this.kitProblemText,
        personality: this.personalitySelection,
        personalities: KIT_PERSONALITIES.map((entry) => ({
          id: entry.id,
          name: entry.name,
          description: entry.description,
        })),
        difficulties: KIT_DIFFICULTIES.map((entry) => ({
          id: entry.id,
          name: entry.name,
          level: entry.level,
          description: entry.description,
          adaptive: entry.adaptive,
        })),
        kits: this.kitSummary(),
        adaptive: { enabled: this.kitAdaptive, level: this.kitLevel },
      },
      settings: { ...profile.settings },
      simulated: this.simulated,
    };
  }

  /** Score history for one drill (or everything) — used by the charts. */
  history(drillId?: string, limit = 100): ReturnType<typeof historyPoints> {
    return historyPoints(this.store.data, drillId, limit);
  }

  /** Overview numbers for a CLI summary. */
  overview(): ReturnType<typeof progressOverview> {
    return progressOverview(this.store.data, this.drillFocus);
  }

  /** Store a routine (validated) so it can be started later. */
  addRoutine(input: Partial<RoutineDefinition>): RoutineDefinition {
    const validation = validateRoutine(input);
    if (!validation.ok || !validation.routine) {
      throw new Error(`Invalid routine: ${validation.errors.join('; ')}`);
    }
    this.store.data.routines.push(validation.routine);
    this.store.save();
    return validation.routine;
  }

  removeRoutine(id: string): boolean {
    const before = this.store.data.routines.length;
    this.store.data.routines = this.store.data.routines.filter((routine) => routine.id !== id);
    this.store.save();
    return this.store.data.routines.length < before;
  }

  /** Start a saved routine; each step runs after the previous one finishes. */
  startRoutine(id: string): ActiveSession {
    const routine = this.store.data.routines.find((entry) => entry.id === id);
    if (!routine || routine.steps.length === 0) throw new Error(`Routine "${id}" not found or empty`);
    this.routineRun = { routine, index: 0 };
    const step = routine.steps[0];
    return this.start({
      drillId: step.drillId,
      mode: step.mode,
      difficulty: step.difficulty,
      durationTicks: step.durationTicks,
      opponentProfile: step.opponentProfile,
      options: step.options,
    });
  }

  /** Live telemetry of the sandbox arena (never part of a player's progression). */
  sandboxStatus(): Record<string, number | boolean | string> | null {
    return this.arena?.status() ?? null;
  }

  /** Trainer profile that would be used at a difficulty (for UI previews). */
  opponentAt(difficulty: DifficultyLevel, profileId?: string) {
    const base = getOpponentProfile(profileId ?? 'intermediate');
    return profileAtDifficulty(base, difficulty);
  }
}

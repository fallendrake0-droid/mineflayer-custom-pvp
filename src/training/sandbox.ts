import { EventEmitter } from 'node:events';
import { cooldownProgress, damageMultiplier, getWeaponStats } from '../combat/weaponStats';
import { mulberry32 } from '../combat/movement';
import { directionFromYawPitch, getProjectilePhysics, solveShot } from '../combat/projectile';
import { DEFAULT_EYE_HEIGHT, normalizeAngle, pitchTo, yawTo } from './geometry';
import { OpponentBrain, OpponentBehaviour, attackCooldownTicks, getOpponentProfile } from './opponents';
import { KitBot } from '../kits/bots';
import { defaultKits } from '../kits/registry';
import { KitAction } from '../kits/strategies';
import { Capability } from './types';
import { OpponentDirective, OpponentHandle } from './drill';
import { ItemLike, StudentHandle, TrainableBot, TrainableBotEntity, TrainableEntity, Vec3Like } from './types';

export interface SandboxOptions {
  /** Personality of the trainer bot (the sparring partner). */
  trainerProfile?: string;
  /** Skill of the simulated student (the "human" stand-in). */
  studentProfile?: string;
  seed?: number;
  groundY?: number;
}

/** A flying arrow: vanilla 0.05 gravity per tick and 0.99 drag, solved with the library solver. */
interface SandboxArrow {
  id: number;
  position: Vec3Like;
  velocity: Vec3Like;
  gravity: number;
  drag: number;
  ttl: number;
  owner: number;
  damage: number;
  entity: TrainableEntity;
}

interface SandboxItem extends ItemLike {
  name: string;
  slot: number;
}

const DEFAULT_INVENTORY: SandboxItem[] = [
  { name: 'netherite_sword', slot: 36 },
  { name: 'diamond_axe', slot: 37 },
  { name: 'shield', slot: 38 },
  { name: 'bow', slot: 39 },
  { name: 'arrow', slot: 40, count: 64 },
  { name: 'golden_apple', slot: 41, count: 8 },
];

interface Fighter {
  entity: TrainableEntity;
  health: number;
  brain: OpponentBrain;
  controls: Record<string, boolean>;
  hand: SandboxItem | null;
  offHand: SandboxItem | null;
  shieldRaised: boolean;
  shieldDisabledUntil?: number;
  cooldownUntil: number;
  swingUntil: number;
  lastSwingTick: number;
  /** Y the fighter left the ground from, for fall-distance (mace) bookkeeping. */
  fallFromY: number;
}

/**
 * What a thrown potion does to the fighter standing in it.
 *
 * Only healing, regeneration and harming have a modelled effect on a sandbox duel; buff potions are
 * NBT-level effects the sandbox does not simulate, so they resolve to `none` instead of pretending.
 */
export function potionOutcome(variant: string): 'heal' | 'harm' | 'none' {
  if (variant.includes('harming')) return 'harm';
  if (variant.includes('healing') || variant.includes('regeneration')) return 'heal';
  return 'none';
}

/**
 * Offline training arena.
 *
 * It simulates a 1.9+ melee duel on a flat plane using the library's real hit geometry, reach and
 * cooldown maths. Two virtual fighters are driven by the same {@link OpponentBrain} that powers a
 * real training bot:
 *
 *  - **the trainer** — the bot this library controls (`this` implements `TrainableBot`), and
 *  - **the student** — a stand-in for the human player, observed exactly like a real player.
 *
 * Drills measure the student, so the numbers reflect a *simulated learner*, never the person
 * sitting at the keyboard. Session results are flagged `simulated: true` and are never written to
 * a real player's progression.
 */
export class SandboxArena extends EventEmitter implements TrainableBot {
  public readonly username = 'Trainer';
  public readonly version = '1.21.4';
  public entity: TrainableBotEntity;
  public health = 20;
  public food = 20;
  public entities: Record<string, TrainableEntity> = {};
  public players: Record<string, { username: string; entity: TrainableEntity }> = {};
  public inventory: { slots: Array<ItemLike | null | undefined>; items: () => Array<ItemLike | null | undefined> };
  public quickBarSlot = 1;

  private readonly groundY: number;
  private readonly random: () => number;
  private trainer: Fighter;
  private studentFighter: Fighter;
  private tickCount = 0;
  private interval: NodeJS.Timeout | null = null;
  private directive: OpponentDirective = {};
  private readonly studentName: string;
  private arrows: SandboxArrow[] = [];
  private nextArrowId = 900;
  private rangedCooldownUntil = 0;
  private pendingSwaps: Array<{ at: number; name: string }> = [];
  private studentHandLockUntil = 0;
  /** Kit-driven trainer: when set, the trainer's intent comes from the kit strategy too. */
  private kitBot: KitBot | null = null;
  private lastKitAction: KitAction | null = null;
  private lastKitTick = -100;

  constructor(options: SandboxOptions = {}) {
    super();
    this.setMaxListeners(0);
    this.groundY = options.groundY ?? 64;
    this.random = mulberry32(options.seed ?? 1337);
    this.studentName = 'Student';

    const slots: Array<ItemLike | null | undefined> = new Array(46).fill(null);
    for (const item of DEFAULT_INVENTORY) {
      slots[item.slot] = { ...item, count: item.count ?? 1, maxDurability: item.maxDurability ?? 100 };
    }
    this.inventory = { slots, items: () => slots.filter((slot): slot is ItemLike => !!slot) };

    const trainerEntity: TrainableEntity = {
      id: 42,
      username: this.username,
      name: this.username,
      type: 'player',
      position: { x: 0, y: this.groundY, z: 0 },
      velocity: { x: 0, y: 0, z: 0 },
      yaw: 0,
      pitch: 0,
      height: 1.8,
      width: 0.6,
      health: 20,
      onGround: true,
      heldItem: { name: 'netherite_sword' },
    };
    const studentEntity: TrainableEntity = {
      id: 43,
      username: this.studentName,
      name: this.studentName,
      type: 'player',
      position: { x: 0, y: this.groundY, z: -3 },
      velocity: { x: 0, y: 0, z: 0 },
      yaw: 0,
      pitch: 0,
      height: 1.8,
      width: 0.6,
      health: 20,
      onGround: true,
      heldItem: { name: 'iron_sword' },
    };

    // The bot-facing entity is the trainer fighter's entity: one object, one source of truth.
    this.entity = trainerEntity as TrainableBotEntity;
    this.trainer = {
      entity: trainerEntity,
      health: 20,
      brain: new OpponentBrain(getOpponentProfile(options.trainerProfile), (options.seed ?? 1337) + 7),
      controls: {},
      hand: slots[36] as SandboxItem,
      offHand: slots[38] as SandboxItem,
      shieldRaised: false,
      cooldownUntil: 0,
      swingUntil: -1,
      lastSwingTick: -100,
      fallFromY: this.groundY,
    };
    this.studentFighter = {
      entity: studentEntity,
      health: 20,
      brain: new OpponentBrain(getOpponentProfile(options.studentProfile ?? 'intermediate'), (options.seed ?? 1337) + 11),
      controls: {},
      hand: { name: 'iron_sword', slot: 36 },
      offHand: { name: 'shield', slot: 45 },
      shieldRaised: false,
      cooldownUntil: 0,
      swingUntil: -1,
      lastSwingTick: -100,
      fallFromY: this.groundY,
    };

    this.entity.position = trainerEntity.position;
    this.entity.velocity = trainerEntity.velocity ?? { x: 0, y: 0, z: 0 };
    this.entities = { 42: trainerEntity, 43: studentEntity };
    this.players = {
      [this.username]: { username: this.username, entity: trainerEntity },
      [this.studentName]: { username: this.studentName, entity: studentEntity },
    };
  }

  // ------------------------------------------------------------------ accessors

  get tick(): number {
    return this.tickCount;
  }

  get heldItem(): ItemLike | null {
    return this.trainer.hand;
  }

  get offHandItem(): ItemLike | null {
    return this.trainer.offHand;
  }

  get blocking(): boolean {
    return this.trainer.shieldRaised;
  }

  get student(): StudentHandle {
    return {
      id: this.studentFighter.entity.id,
      name: this.studentName,
      entity: this.studentFighter.entity,
      isBlocking: () => this.studentFighter.shieldRaised,
      blockingKnown: () => true,
      heldItemName: () => this.studentFighter.hand?.name,
      simulateItemSwap: (itemName: string, withinTicks: number) => this.simulateStudentSwap(itemName, withinTicks),
      supportsTeleport: true,
      teleport: (position: Vec3Like) => {
        this.studentFighter.entity.position = { ...position };
      },
      reset: () => this.resetFight(),
    };
  }

  get opponent(): OpponentHandle {
    return {
      profileId: this.trainer.brain.profile.id,
      setKit: (kitId, kitOptions) => {
        this.useKit(kitId, {
          personality: kitOptions?.personality,
          difficulty: kitOptions?.difficulty,
        });
      },
      entity: this.trainer.entity,
      supportsTeleport: true,
      setDirective: (directive: OpponentDirective) => this.setTrainerDirective(directive),
      reset: () => this.resetFight(),
      teleport: (position: Vec3Like) => {
        this.trainer.entity.position = { ...position };
      },
      setShield: (state: boolean) => {
        this.trainer.shieldRaised = state && !!this.trainer.offHand;
      },
      isBlocking: () => this.trainer.shieldRaised,
    };
  }

  setTrainerDirective(directive: OpponentDirective): void {
    this.directive = { ...this.directive, ...directive };
    const behaviour: OpponentBehaviour = {
      moveStyle: directive.moveStyle,
      preferredDistance: directive.preferredDistance,
      aggression: directive.aggression,
      shield: directive.shield,
      attack: directive.attack,
      weapon: directive.weapon,
      ranged: directive.ranged,
    };
    this.trainer.brain.setBehaviour(behaviour);
  }

  setTrainerProfile(id: string): void {
    this.trainer.brain = new OpponentBrain(getOpponentProfile(id), this.tickCount + 7);
    this.setTrainerDirective(this.directive);
  }

  /**
   * Give the trainer a kit (and therefore a kit strategy).
   *
   * The sandbox loads the kit's hotbar and offhand into the virtual inventory so the strategy sees
   * exactly what the catalogue says, and it reports the capabilities it actually simulates: melee,
   * shields, arrows, projectiles, potions and food are modelled; block placement and elytra flight
   * are not, and the strategies say so instead of faking a crystal or a glide.
   */
  useKit(
    kitId: string | null,
    options: { personality?: string; difficulty?: string; strategy?: string; registry?: ReturnType<typeof defaultKits> } = {}
  ): string | null {
    if (!kitId) {
      this.kitBot = null;
      this.lastKitAction = null;
      // Clearing a kit must also take its items away: otherwise the trainer keeps fighting with the
      // last kit's weapon while the strategy layer is gone.
      for (let index = 36; index < 46; index += 1) this.inventory.slots[index] = null;
      for (const item of DEFAULT_INVENTORY) {
        this.inventory.slots[item.slot] = { ...item, count: item.count ?? 1, maxDurability: item.maxDurability ?? 100 };
      }
      const hand = (this.inventory.slots[36] ?? null) as SandboxItem | null;
      const offHand = (this.inventory.slots[38] ?? null) as SandboxItem | null;
      this.trainer.hand = hand;
      this.trainer.offHand = offHand;
      this.trainer.entity.heldItem = hand ? { name: hand.name } : null;
      return null;
    }
    const registry = options.registry ?? defaultKits();
    const kit = registry.get(kitId);
    if (!kit) return null;
    const bot = new KitBot({
      registry,
      kitId: kit.id,
      personality: options.personality,
      difficulty: options.difficulty,
      strategy: (options.strategy as never) ?? undefined,
      seed: 1337,
    });
    this.kitBot = bot;
    // Load the kit into the virtual inventory: hotbar 0-8, offhand 45.
    for (let index = 0; index < 9; index += 1) {
      const entry = bot.hotbar[index];
      this.inventory.slots[36 + index] = entry
        ? { name: entry.id, count: entry.count, slot: 36 + index, maxDurability: 100 }
        : null;
    }
    this.inventory.slots[45] = kit.offhand ? { name: kit.offhand.id, count: 1, slot: 45 } : null;
    const first = bot.hotbar.find((entry) => !!entry);
    this.trainer.hand = first
      ? ({ name: first.id, count: first.count, slot: 36 + first.slot, maxDurability: 100 } as SandboxItem)
      : null;
    this.trainer.offHand = kit.offhand ? ({ name: kit.offhand.id, slot: 45 } as SandboxItem) : null;
    this.trainer.entity.heldItem = this.trainer.hand ? { name: this.trainer.hand.name } : null;
    return kit.id;
  }

  /**
   * Re-tune the kit bot's difficulty (the Adaptive preset).
   *
   * Only the profile changes — the loadout and the strategy are untouched, so the adaptation can
   * never secretly upgrade the bot's gear.
   */
  adjustKitDifficulty(level: number): string | null {
    if (!this.kitBot) return null;
    const ladder = ['beginner', 'casual', 'intermediate', 'advanced', 'expert'];
    const index = Math.max(0, Math.min(ladder.length - 1, Math.round(level) - 1));
    this.kitBot.setDifficulty(ladder[index]);
    this.trainer.brain.setProfile(this.kitBot.profile);
    return ladder[index];
  }

  /** Kit currently driving the trainer. */
  get kitId(): string | null {
    return this.kitBot?.kit.id ?? null;
  }

  get kitDescription(): string | null {
    return this.kitBot?.describe() ?? null;
  }

  /** Capabilities the sandbox actually simulates (used for kit selection and skip messages). */
  get capabilities(): Partial<Record<Capability, boolean>> {
    return {
      melee: true,
      shields: true,
      attackCooldown: true,
      projectiles: true,
      arrows: true,
      potions: true,
      minecart: false,
      vehicle: false,
      waterBucket: false,
      blocks: false,
      elytra: false,
      food: true,
      opponent: true,
    };
  }

  /** Last kit decision, for the dashboard and tests (never used to claim a hit happened). */
  get lastAction(): KitAction | null {
    return this.lastKitAction;
  }

  setStudentProfile(id: string): void {
    this.studentFighter.brain = new OpponentBrain(getOpponentProfile(id), this.tickCount + 11);
  }

  get trainerProfileId(): string {
    return this.trainer.brain.profile.id;
  }

  get studentProfileId(): string {
    return this.studentFighter.brain.profile.id;
  }

  /** True while the trainer's shield is disabled by an axe hit. */
  get trainerShieldDisabled(): boolean {
    return (this.trainer.shieldDisabledUntil ?? 0) > this.tickCount;
  }

  /** Restore both fighters to full health and their starting positions. */
  resetFight(): void {
    this.health = 20;
    this.food = 20;
    this.entity.health = 20;
    this.trainer.health = 20;
    this.trainer.entity.health = 20;
    this.trainer.entity.position = { x: 0, y: this.groundY, z: 0 };
    this.trainer.entity.velocity = { x: 0, y: 0, z: 0 };
    this.trainer.shieldRaised = false;
    this.trainer.cooldownUntil = 0;
    this.trainer.brain.reset();
    this.studentFighter.health = 20;
    this.studentFighter.entity.health = 20;
    this.studentFighter.entity.position = { x: 0, y: this.groundY, z: -3 };
    this.studentFighter.entity.velocity = { x: 0, y: 0, z: 0 };
    this.studentFighter.shieldRaised = false;
    this.studentFighter.cooldownUntil = 0;
    this.studentFighter.brain.reset();
    this.kitBot?.reset();
  }

  start(tickMs = 50): void {
    if (this.interval) return;
    this.interval = setInterval(() => this.tickWorld(), tickMs);
    this.interval.unref?.();
  }

  stop(): void {
    if (!this.interval) return;
    clearInterval(this.interval);
    this.interval = null;
  }

  get running(): boolean {
    return this.interval !== null;
  }

  /** Advance the simulated world by one tick. */
  tickWorld(): void {
    this.tickCount += 1;
    this.stepFighter(this.trainer, this.studentFighter, true);
    this.stepFighter(this.studentFighter, this.trainer, false);
    this.stepProjectiles();
    this.stepPendingSwaps();
    this.emit('physicsTick');
  }

  // ------------------------------------------------------------------ bot API

  setControlState(control: string, state: boolean): void {
    if (control === 'activate') {
      this.trainer.shieldRaised = state && !!this.trainer.offHand && this.trainer.offHand.name === 'shield';
      return;
    }
    this.trainer.controls[control] = state;
  }

  getControlState(control: string): boolean {
    if (control === 'activate') return this.trainer.shieldRaised;
    return this.trainer.controls[control] ?? false;
  }

  clearControlStates(): void {
    this.trainer.controls = {};
    this.trainer.shieldRaised = false;
  }

  async look(yaw: number, pitch: number): Promise<void> {
    this.trainer.entity.yaw = normalizeAngle(yaw);
    this.trainer.entity.pitch = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, pitch));
  }

  async lookAt(point: Vec3Like): Promise<void> {
    const eye = {
      x: this.trainer.entity.position.x,
      y: this.trainer.entity.position.y + 1.62,
      z: this.trainer.entity.position.z,
    };
    await this.look(yawTo(eye, point), pitchTo(eye, point));
  }

  attack(entity: TrainableEntity): void {
    if (entity.id !== this.studentFighter.entity.id) return;
    if (this.tickCount < this.trainer.cooldownUntil) return;
    this.swing(this.trainer, this.studentFighter, true);
  }

  equip(item: unknown, destination: string): void {
    const name = (item as ItemLike | undefined)?.name;
    const found = this.inventory.items().find((slot) => slot?.name === name) as SandboxItem | undefined;
    if (!found) return;
    if (destination === 'off-hand') this.trainer.offHand = found;
    else {
      this.trainer.hand = found;
      this.trainer.entity.heldItem = { name: found.name };
    }
  }

  activateItem(): void {
    this.trainer.shieldRaised = !!this.trainer.offHand && this.trainer.offHand.name === 'shield';
  }

  deactivateItem(): void {
    this.trainer.shieldRaised = false;
  }

  async consume(): Promise<void> {
    this.food = Math.min(20, this.food + 4);
  }

  /** Chat is how the real trainer prompts the student; the sandbox mirrors it as an event. */
  chat(message: string): void {
    this.emit('chat', message);
  }

  /**
   * Shoot an arrow at the given entity using the same ballistic solver as the real bot.
   * Returns false when no solution exists (e.g. the target is out of range).
   */
  shootAt(target: TrainableEntity, weapon = 'bow'): boolean {
    const physics = getProjectilePhysics(weapon);
    const eye = {
      x: this.trainer.entity.position.x,
      y: this.trainer.entity.position.y + DEFAULT_EYE_HEIGHT,
      z: this.trainer.entity.position.z,
    };
    const solution = solveShot(
      eye,
      { position: target.position, height: target.height ?? 1.8, width: target.width ?? 0.6 },
      physics,
      { margin: 0.35, aimHeightRatio: 0.72, maxTicks: 100 }
    );
    if (!solution) return false;
    const direction = directionFromYawPitch(solution.yaw, solution.pitch);
    this.trainer.entity.yaw = normalizeAngle(solution.yaw);
    this.trainer.entity.pitch = solution.pitch;
    const id = this.nextArrowId++;
    const entity: TrainableEntity = {
      id,
      name: 'arrow',
      type: 'arrow',
      position: { ...eye },
      velocity: { x: 0, y: 0, z: 0 },
      height: 0.5,
      width: 0.5,
    };
    this.arrows.push({
      id,
      position: { ...eye },
      velocity: { x: direction.x * physics.speed, y: direction.y * physics.speed, z: direction.z * physics.speed },
      gravity: physics.gravity,
      drag: physics.drag,
      ttl: 120,
      owner: this.trainer.entity.id,
      damage: 6,
      entity,
    });
    this.entities[id] = entity;
    this.emit('entitySpawn', entity);
    return true;
  }

  /** Arrows currently in flight (also present in {@link entities} as `arrow` entities). */
  get projectiles(): ReadonlyArray<TrainableEntity> {
    return this.arrows.map((arrow) => arrow.entity);
  }

  /** Sandbox-only: raise or lower the simulated student's shield (tests and demos). */
  setStudentShield(state: boolean): void {
    this.studentFighter.shieldRaised = state && this.studentFighter.offHand?.name === 'shield';
  }

  /** Sandbox-only: make the simulated student react to a hotbar prompt after `withinTicks`. */
  simulateStudentSwap(itemName: string, withinTicks: number): void {
    this.pendingSwaps.push({ at: this.tickCount + Math.max(1, withinTicks), name: itemName });
  }

  /** Simulation telemetry for the dashboard (never part of a player's progression). */
  status(): Record<string, number | boolean | string> {
    return {
      tick: this.tickCount,
      trainerHealth: this.trainer.health,
      studentHealth: this.studentFighter.health,
      distance: Math.round(this.distance(this.trainer, this.studentFighter) * 100) / 100,
      trainerShielding: this.trainer.shieldRaised,
      studentShielding: this.studentFighter.shieldRaised,
      trainerHand: this.trainer.hand?.name ?? 'none',
      studentHand: this.studentFighter.hand?.name ?? 'none',
      trainerProfile: this.kitBot ? this.kitBot.profile.id : this.trainer.brain.profile.id,
      trainerKit: this.kitBot?.kit.id ?? 'none',
      studentProfile: this.studentFighter.brain.profile.id,
      running: this.running,
    };
  }

  // ------------------------------------------------------------------ internals

  private distance(a: Fighter, b: Fighter): number {
    const eye = { x: a.entity.position.x, y: a.entity.position.y + 1.62, z: a.entity.position.z };
    const box = {
      position: b.entity.position,
      height: b.entity.height ?? 1.8,
      width: b.entity.width ?? 0.6,
    };
    const half = box.width / 2;
    const cx = Math.min(box.position.x + half, Math.max(box.position.x - half, eye.x));
    const cy = Math.min(box.position.y + box.height, Math.max(box.position.y, eye.y));
    const cz = Math.min(box.position.z + half, Math.max(box.position.z - half, eye.z));
    return Math.sqrt((eye.x - cx) ** 2 + (eye.y - cy) ** 2 + (eye.z - cz) ** 2);
  }

  /** One fighter's tick: think, move, swing. */
  private stepFighter(self: Fighter, other: Fighter, isTrainer: boolean): void {
    const distance = this.distance(self, other);
    const input = {
      self: {
        position: self.entity.position,
        yaw: self.entity.yaw ?? 0,
        pitch: self.entity.pitch ?? 0,
        health: self.health,
        blocking: self.shieldRaised,
      },
      target: {
        position: other.entity.position,
        velocity: other.entity.velocity ?? { x: 0, y: 0, z: 0 },
        blocking: other.shieldRaised,
        health: other.health,
      },
      distance,
      inReach: distance <= 3,
      targetAttacking: this.tickCount <= other.swingUntil,
      attackReady: this.tickCount >= self.cooldownUntil,
      tick: this.tickCount,
    };
    let intent: ReturnType<OpponentBrain['think']>;
    if (isTrainer && this.kitBot) {
      const decision = this.kitBot.think(input, {
        self: {
          velocity: self.entity.velocity ?? { x: 0, y: 0, z: 0 },
          onGround: self.entity.onGround ?? true,
          fallDistance: (self.entity.onGround ?? true)
            ? 0
            : Math.max(0, self.fallFromY - self.entity.position.y),
        },
        capabilities: this.capabilities,
      });
      intent = decision.intent;
      this.applyKitAction(decision.action, self, distance);
    } else {
      intent = self.brain.think(input);
    }

    // movement
    const speed = intent.sprint ? 0.34 : 0.26;
    const yaw = intent.aimYaw;
    const moveForward = ((intent.forward ? 1 : 0) - (intent.back ? 1 : 0)) * speed;
    const moveSide = ((intent.right ? 1 : 0) - (intent.left ? 1 : 0)) * 0.18;
    const dx = -Math.sin(yaw) * moveForward + -Math.cos(yaw) * moveSide;
    const dz = -Math.cos(yaw) * moveForward + Math.sin(yaw) * moveSide;

    const velocity = self.entity.velocity ?? { x: 0, y: 0, z: 0 };
    if (intent.jump && self.entity.onGround) {
      velocity.y = 0.42;
      self.entity.onGround = false;
      self.fallFromY = self.entity.position.y;
    }
    velocity.y -= 0.08;
    velocity.x = dx;
    velocity.z = dz;
    self.entity.velocity = velocity;
    self.entity.position = {
      x: self.entity.position.x + dx,
      y: self.entity.position.y + velocity.y,
      z: self.entity.position.z + dz,
    };
    if (self.entity.position.y <= this.groundY) {
      self.entity.position.y = this.groundY;
      velocity.y = 0;
      self.entity.onGround = true;
      self.fallFromY = this.groundY;
    }
    self.entity.yaw = intent.aimYaw;
    self.entity.pitch = intent.aimPitch;

    // weapon choice (a simulated hotbar prompt locks the hand for a moment)
    const handLocked = !isTrainer && this.tickCount < this.studentHandLockUntil;
    const kitControlsHand = isTrainer && !!this.kitBot;
    if (!handLocked && !kitControlsHand) {
      if (intent.weapon === 'axe') self.hand = { name: 'iron_axe', slot: 37 };
      else if (intent.weapon === 'sword') self.hand = { name: 'iron_sword', slot: 36 };
    }
    self.entity.heldItem = self.hand ? { name: self.hand.name } : null;

    // shield
    if (intent.shield !== self.shieldRaised) {
      // A shield can only be raised with an off-hand shield and never while swinging this tick.
      self.shieldRaised = intent.shield && !!self.offHand && self.offHand.name === 'shield' && !intent.attack;
    }

    if (isTrainer && self.brain.getBehaviour().ranged) {
      // Ranged directive: keep distance and shoot instead of swinging.
      this.tryRangedShot(distance);
      return;
    }
    if (intent.attack && this.tickCount >= self.cooldownUntil) {
      this.swing(self, other, isTrainer);
    }
  }

  /**
   * Execute a kit action inside the simulation.
   *
   * Only what the sandbox genuinely models is applied: item selection, splash-healing potions (a
   * 4-heart heal, the vanilla amount) and wind-charge launches. Crystal/anchor placement and elytra
   * flight are not simulated, so those strategies return `unavailable` and nothing happens.
   */
  private applyKitAction(action: KitAction | null, self: Fighter, distance = 0): void {
    if (!action) return;
    this.lastKitAction = action;
    if (typeof action.useSlot === 'number') {
      const item = this.inventory.slots[36 + action.useSlot] as SandboxItem | null | undefined;
      if (item?.name) {
        self.hand = item;
        self.entity.heldItem = { name: item.name };
      }
    }
    if (!action.useItem) return;
    const hand = self.hand?.name ?? '';
    if (hand === 'splash_potion' || hand === 'potion' || hand === 'lingering_potion') {
      // The variant is what the potion actually does: splash healing heals, splash poison does not.
      const variant =
        typeof action.useSlot === 'number' ? this.kitBot?.hotbar[action.useSlot]?.potion ?? '' : '';
      if (this.tickCount - this.lastKitTick < 30) return;
      this.lastKitTick = this.tickCount;
      const outcome = potionOutcome(variant);
      if (outcome === 'heal') this.trainer.health = Math.min(20, this.trainer.health + 8);
      else if (outcome === 'harm') this.trainer.health = Math.max(0, this.trainer.health - 6);
      // Strength/swiftness/fire resistance have no effect on a sandbox duel; do not pretend.
      else return;
      this.trainer.entity.health = this.trainer.health;
      this.health = this.trainer.health;
      this.entity.health = this.trainer.health;
    } else if (hand === 'wind_charge') {
      const velocity = self.entity.velocity ?? { x: 0, y: 0, z: 0 };
      velocity.y = Math.max(velocity.y, 0.45);
      self.entity.velocity = velocity;
      self.entity.onGround = false;
      self.fallFromY = self.entity.position.y;
    } else if (hand === 'bow') {
      // A bow fires on release, a crossbow/trident on right-click. Without this the bow kit bots only
      // ever held their bow in the sandbox.
      if (action.releaseItem) this.tryRangedShot(distance);
    } else if (hand === 'crossbow' || hand === 'trident') {
      this.tryRangedShot(distance);
    } else if (hand === 'golden_apple' || hand === 'enchanted_golden_apple') {
      if (this.tickCount - this.lastKitTick < 40) return;
      this.lastKitTick = this.tickCount;
      this.trainer.health = Math.min(20, this.trainer.health + 4);
      this.trainer.entity.health = this.trainer.health;
      this.health = this.trainer.health;
      this.entity.health = this.trainer.health;
    }
  }

  /** Arrows in flight: gravity, drag, student hitbox collision and shield blocks. */
  private stepProjectiles(): void {
    if (this.arrows.length === 0) return;
    const student = this.studentFighter;
    const survivorList: SandboxArrow[] = [];
    for (const arrow of this.arrows) {
      arrow.velocity.y -= arrow.gravity;
      arrow.velocity.x *= arrow.drag;
      arrow.velocity.y *= arrow.drag;
      arrow.velocity.z *= arrow.drag;
      arrow.position = {
        x: arrow.position.x + arrow.velocity.x,
        y: arrow.position.y + arrow.velocity.y,
        z: arrow.position.z + arrow.velocity.z,
      };
      arrow.entity.position = arrow.position;
      arrow.entity.velocity = arrow.velocity;
      arrow.ttl -= 1;

      const half = (student.entity.width ?? 0.6) / 2 + 0.25;
      const height = student.entity.height ?? 1.8;
      const inside =
        Math.abs(arrow.position.x - student.entity.position.x) <= half &&
        Math.abs(arrow.position.z - student.entity.position.z) <= half &&
        arrow.position.y >= student.entity.position.y - 0.2 &&
        arrow.position.y <= student.entity.position.y + height + 0.2;

      if (inside) {
        delete this.entities[arrow.id];
        if (student.shieldRaised && student.offHand?.name === 'shield') {
          this.emit('entityHurtBlocked', student.entity, this.trainer.entity);
        } else {
          student.health = Math.max(0, student.health - arrow.damage);
          student.entity.health = student.health;
          this.emit('entityHurt', student.entity, this.trainer.entity);
          if (student.health <= 0) {
            this.emit('entityDead', student.entity);
            student.health = 20;
            student.entity.health = 20;
          }
        }
        continue;
      }
      if (arrow.ttl <= 0 || arrow.position.y <= this.groundY - 1) {
        delete this.entities[arrow.id];
        continue;
      }
      survivorList.push(arrow);
    }
    this.arrows = survivorList;
  }

  /** Sandbox-only simulated student: apply queued hotbar prompts. */
  private stepPendingSwaps(): void {
    if (this.pendingSwaps.length === 0) return;
    const due = this.pendingSwaps.filter((swap) => swap.at <= this.tickCount);
    if (due.length === 0) return;
    this.pendingSwaps = this.pendingSwaps.filter((swap) => swap.at > this.tickCount);
    const last = due[due.length - 1];
    const slot = (this.inventory.items() as SandboxItem[]).find((item) => item?.name === last.name);
    this.studentFighter.hand = slot ?? { name: last.name, slot: 36 };
    this.studentFighter.entity.heldItem = { name: last.name };
    if (last.name === 'shield') this.studentFighter.offHand = { name: 'shield', slot: 45 };
    // Keep the simulated hand stable so the learner's own weapon logic does not undo the swap
    // on the next tick — otherwise the drill would measure its own override, not the response.
    this.studentHandLockUntil = this.tickCount + 20;
  }

  /** Ranged trainer mode: shoot when the directive asks for it and the cooldown allows. */
  private tryRangedShot(distance: number): void {
    if (this.tickCount < this.rangedCooldownUntil) return;
    if (distance < 1.6) return;
    if (this.shootAt(this.studentFighter.entity)) {
      this.rangedCooldownUntil = this.tickCount + 20;
    }
  }

  private swing(self: Fighter, other: Fighter, isTrainer: boolean): void {
    self.lastSwingTick = this.tickCount;
    self.swingUntil = this.tickCount + 2;
    if (!isTrainer) {
      // mineflayer emits arm swings for other entities only, so mirror that.
      this.emit('entitySwingArm', self.entity);
    }
    const distance = this.distance(self, other);
    const weapon = getWeaponStats(self.hand?.name);
    self.cooldownUntil = this.tickCount + attackCooldownTicks(weapon.attackSpeed);
    if (distance > 3) return; // whiffed

    const charge = cooldownProgress(20, weapon.attackSpeed);
    const damage = Math.max(0.5, weapon.damage * damageMultiplier(1, weapon.attackSpeed) * (charge > 0 ? 1 : 1));

    if (other.shieldRaised && other.offHand?.name === 'shield') {
      if (getWeaponStats(self.hand?.name).shieldDisableTicks > 0) {
        // Vanilla: an axe hit disables the shield for 100 ticks and the hit goes through.
        other.shieldRaised = false;
        other.shieldDisabledUntil = this.tickCount + 100;
      } else {
        // Blocked: the attacker's swing produces no damage.
        this.emit('entityHurtBlocked', other.entity, self.entity);
        return;
      }
    }

    other.health = Math.max(0, other.health - damage);
    other.entity.health = other.health;
    if (!isTrainer) {
      // Keep the trainer's observable health in sync *before* the event fires: drills read
      // trainer.health inside the entityHurt handler to compute the damage delta.
      this.health = this.trainer.health;
      this.entity.health = this.trainer.health;
    }
    this.emit('entityHurt', other.entity, self.entity);
    if (other.health <= 0) {
      this.emit('entityDead', other.entity);
      other.health = 20;
      other.entity.health = 20;
      other.entity.position = {
        x: this.random() * 3 - 1.5,
        y: this.groundY,
        z: isTrainer ? -3 : 3,
      };
    }
  }

  /** Convenience for the ladder/UI: how far the student is from the trainer. */
  studentDistance(): number {
    return this.distance(this.trainer, this.studentFighter);
  }
}

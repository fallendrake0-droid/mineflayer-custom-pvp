import type { Bot } from 'mineflayer';
import { OpponentHandle, OpponentDirective } from './drill';
import { getWeaponStats } from '../combat/weaponStats';
import { OpponentBrain, OpponentBehaviour, attackCooldownTicks, getOpponentProfile } from './opponents';
import { EmitterLike, ItemLike, StudentHandle, TrainableBot, TrainableBotEntity, TrainableEntity, Vec3Like } from './types';
import { ATTACK_REACH, entityBox, measureAim, yawTo, pitchTo } from './geometry';
import { KitBot } from '../kits/bots';
import { KitRegistry, defaultKits } from '../kits/registry';
import { KitAction } from '../kits/strategies';

/**
 * Live-server adapter.
 *
 * The drills never touch mineflayer directly: they see a {@link TrainableBot} and a
 * {@link StudentHandle}. This module builds those two views around a real bot:
 *
 *  - the **trainer** is the bot this library controls (it is also the sparring partner),
 *  - the **student** is a real player (the human), observed exactly like anyone else in the world,
 *  - the **opponent controller** drives the bot's body from the shared {@link OpponentBrain}, so the
 *    sandbox and a real server behave the same at the same difficulty.
 *
 * Limitations that are inherent to the protocol are documented where they are handled:
 *  - another player's shield state is only visible through entity metadata (living-entity flags),
 *  - another player's critical hits are not transmitted at all,
 *  - another player's projectile ownership is not transmitted.
 */

export interface LiveSetupOptions {
  /** Player the drills should measure. */
  student: string;
  /** Opponent personality (see `src/training/opponents.ts`). */
  profileId?: string;
  /** Ticks between controller updates (20 = once per second would be far too slow; keep 1-2). */
  controlIntervalTicks?: number;
  /**
   * Kit the bot fights with. When set, the bot's decisions come from the kit strategy
   * (`src/kits/strategies.ts`) layered on the same brain, so a mace bot actually jumps and smashes
   * and a potion bot actually heals.
   */
  kitId?: string;
  /** Kit personality (see `KIT_PERSONALITIES`). */
  personality?: string;
  /** Kit difficulty preset (see `KIT_DIFFICULTIES`). */
  kitDifficulty?: string;
  /** Kit registry to use (config file overrides). Defaults to the built-in catalogue. */
  kits?: KitRegistry;
}

export interface LiveSetup {
  trainer: TrainableBot;
  student: StudentHandle;
  opponent: OpponentHandle;
  /** Stop the controller and detach listeners. */
  detach(): void;
  /** The brain driving the bot (so a UI can show its current behaviour). */
  brain: OpponentBrain;
  /** Kit in use by the bot, if any. */
  kit: KitBot | null;
}

/** mineflayer's `activateItem` takes an optional off-hand flag; expose it to drills. */
interface ActivatableBot extends TrainableBot {
  activateItem(offHand?: boolean): void;
}

function asEntity(value: unknown): TrainableEntity | undefined {
  return value as TrainableEntity | undefined;
}

/**
 * Read another player's "using item" flags out of entity metadata.
 *
 * Mineflayer exposes the raw metadata array. For 1.9+ the living-entity flags live at index 8 and
 * bit 1 marks the off-hand in use, bit 0 the main hand. If the server or protocol does not send that
 * index we report `unknown` instead of guessing — the shield drill then falls back to the
 * damage-based inference and says so in its notes.
 */
export function readBlocking(entity: TrainableEntity | undefined): { known: boolean; blocking: boolean } {
  const metadata = (entity as unknown as { metadata?: unknown })?.metadata;
  if (!Array.isArray(metadata)) return { known: false, blocking: false };
  const flags = metadata[8];
  if (typeof flags !== 'number') return { known: false, blocking: false };
  // bit 0 = main hand active, bit 1 = off hand active
  return { known: true, blocking: (flags & 0b11) !== 0 };
}

/** Wrap a mineflayer bot in the small surface the training engine uses. */
export function trainableBotFromMineflayer(bot: Bot): TrainableBot {
  const wrapper: ActivatableBot = {
    get username() {
      return bot.username;
    },
    get version() {
      return bot.version;
    },
    get entity() {
      return bot.entity as unknown as TrainableBotEntity | undefined;
    },
    get health() {
      return bot.health;
    },
    get food() {
      return bot.food;
    },
    get heldItem() {
      return bot.heldItem as ItemLike | null;
    },
    get entities() {
      return bot.entities as unknown as Record<string, TrainableEntity | undefined>;
    },
    get players() {
      return bot.players as unknown as Record<string, { username: string; entity?: TrainableEntity }>;
    },
    get inventory() {
      return bot.inventory as unknown as { slots?: Array<ItemLike | null | undefined>; items(): ItemLike[] };
    },
    get quickBarSlot() {
      return bot.quickBarSlot;
    },
    on(event: string, listener: (...args: unknown[]) => void) {
      (bot as unknown as EmitterLike).on(event, listener);
      return wrapper;
    },
    removeListener(event: string, listener: (...args: unknown[]) => void) {
      (bot as unknown as EmitterLike).removeListener?.(event, listener);
      return wrapper;
    },
    setControlState(control: string, state: boolean) {
      bot.setControlState(control as Parameters<Bot['setControlState']>[0], state);
    },
    getControlState(control: string) {
      return bot.getControlState(control as Parameters<Bot['getControlState']>[0]);
    },
    clearControlStates() {
      bot.clearControlStates();
    },
    look(yaw: number, pitch: number) {
      void bot.look(yaw, pitch, true);
    },
    lookAt(point: Vec3Like) {
      const eye = bot.entity.position;
      void bot.look(yawTo(eye, point), pitchTo(eye, point), true);
    },
    attack(entity: TrainableEntity) {
      bot.attack(entity as Parameters<Bot['attack']>[0]);
    },
    equip(item: unknown, destination: string) {
      return bot.equip(item as Parameters<Bot['equip']>[0], destination as Parameters<Bot['equip']>[1]);
    },
    activateItem(offHand = false) {
      // mineflayer 4.x: activateItem(offHand?)
      (bot.activateItem as unknown as (offHand?: boolean) => void)(offHand);
    },
    deactivateItem() {
      bot.deactivateItem();
    },
    chat(message: string) {
      bot.chat(message);
    },
    setQuickBarSlot(slot: number) {
      return bot.setQuickBarSlot(slot);
    },
  };
  return wrapper;
}

const FORBIDDEN_CONTROLS = new Set(['forward', 'back', 'left', 'right', 'jump', 'sprint', 'sneak']);

/**
 * Controller that moves/attacks with the bot according to the brain.
 * It only uses ordinary client actions: control states, look, attack and off-hand activation.
 */
export class LiveOpponentController {
  private behaviour: OpponentBehaviour = {};
  private shieldUp = false;
  /** Internal tick counter: `physicsTick` is 20 Hz, so we never depend on the wall clock. */
  private ticks = 0;
  private nextAttackAt = 0;

  /** Kit strategy layered on top of the brain (null = plain brain). */
  public kit: KitBot | null = null;
  /** Fall tracking for mace smashes: y the bot left the ground from. */
  private fallFromY = 0;
  private wasOnGround = true;
  /** Set when a kit action was refused (missing item, unsupported mechanic) — never spammed. */
  lastSkip: string | null = null;

  constructor(
    private readonly bot: Bot,
    public readonly brain: OpponentBrain,
    private readonly targetName: string
  ) {}

  /** Swap the kit at runtime (dashboard selection while a live session is running). */
  setKit(kit: KitBot | null): void {
    if (kit === this.kit) return;
    this.kit = kit;
    this.lastSkip = null;
    if (!kit) {
      try {
        this.bot.deactivateItem();
      } catch {
        /* nothing held */
      }
    }
  }

  setDirective(directive: OpponentDirective): void {
    this.behaviour = { ...this.behaviour, ...directive };
    this.brain.setBehaviour(this.behaviour);
  }

  /** One controller step; called from the bot's physicsTick. */
  step(): void {
    this.ticks += 1;
    const student = this.bot.players[this.targetName]?.entity;
    const self = this.bot.entity;
    if (!student || !self) return;
    const distance = Math.hypot(student.position.x - self.position.x, student.position.z - self.position.z);
    const input = {
      self: {
        position: self.position,
        yaw: self.yaw,
        pitch: this.bot.entity.pitch,
        health: this.bot.health ?? 20,
        blocking: this.shieldUp,
      },
      target: {
        position: student.position,
        velocity: student.velocity ?? { x: 0, y: 0, z: 0 },
        blocking: readBlocking(asEntity(student)).blocking,
        health: student.health ?? 20,
      },
      distance,
      inReach: distance <= ATTACK_REACH,
      targetAttacking: false,
      attackReady: this.ticks >= this.nextAttackAt,
      tick: this.ticks,
    };
    const onGround = self.onGround ?? true;
    if (onGround && !this.wasOnGround) this.fallFromY = self.position.y;
    this.wasOnGround = onGround;
    let intent: ReturnType<OpponentBrain['think']>;
    if (this.kit) {
      const decision = this.kit.think(input, {
        self: {
          velocity: self.velocity ?? { x: 0, y: 0, z: 0 },
          onGround,
          fallDistance: onGround ? 0 : Math.max(0, this.fallFromY - self.position.y),
        },
        capabilities: {
          melee: true,
          shields: true,
          projectiles: true,
          arrows: true,
          potions: true,
          // Block placement and elytra steering are not modelled for the live bot; the strategies
          // report `unavailable` instead of pretending the crystal went down.
          blocks: false,
          elytra: false,
        },
      });
      intent = decision.intent;
      this.applyKitAction(decision.action);
    } else {
      intent = this.brain.think(input);
    }

    const controls: Record<string, boolean> = {
      forward: intent.forward,
      back: intent.back,
      left: intent.left,
      right: intent.right,
      jump: intent.jump,
      sprint: intent.sprint,
    };
    for (const [control, state] of Object.entries(controls)) {
      if (!FORBIDDEN_CONTROLS.has(control)) continue;
      this.bot.setControlState(control as Parameters<Bot['setControlState']>[0], state);
    }
    void this.bot.look(intent.aimYaw, intent.aimPitch, true);

    // When a kit is driving the bot, *it* owns the main hand: the generic sword/axe chooser would
    // otherwise swap the mace or the potion back to a sword on the next tick.
    if (!this.kit && (intent.weapon === 'axe' || intent.weapon === 'sword')) this.selectWeapon(intent.weapon);
    if (intent.shield !== this.shieldUp) {
      if (intent.shield) this.shieldUp = this.activateShield();
      else {
        this.bot.deactivateItem();
        this.shieldUp = false;
      }
    }
    if (intent.attack && distance <= ATTACK_REACH && this.readyToAttack()) {
      this.bot.attack(student as Parameters<Bot['attack']>[0]);
    }
  }

  /**
   * Execute a kit action with ordinary client calls.
   *
   * Item selection, right-click (throw a potion, draw a bow, release a firework), bow release and
   * attacking a placed entity are supported. Block placement is not: the bot would need a verified
   * reference block, so the action is recorded as a skip and the fight continues.
   */
  private applyKitAction(action: KitAction | null): void {
    if (!action) return;
    if (action.unavailable) {
      this.lastSkip = `${action.reason} (${action.unavailable})`;
      return;
    }
    if (typeof action.useSlot === 'number' && action.useSlot >= 0 && action.useSlot < 9) {
      void this.bot.setQuickBarSlot(action.useSlot);
    }
    if (action.useItem) {
      try {
        this.bot.activateItem(false);
      } catch (error) {
        this.lastSkip = `activateItem failed: ${(error as Error).message}`;
      }
    }
    if (action.releaseItem) {
      try {
        this.bot.deactivateItem();
      } catch {
        /* releasing when nothing is held is harmless */
      }
    }
    if (action.placeBlock) {
      this.lastSkip = 'block placement is not executed by the live controller';
    }
    if (action.attackAt) {
      // A detonation is a normal left click, so it obeys the same cooldown as a swing.
      if (!this.readyToAttack()) return;
      const target = Object.values(this.bot.entities).find((entity) => {
        if (!entity?.position) return false;
        const dx = entity.position.x - action.attackAt!.x;
        const dy = entity.position.y - action.attackAt!.y;
        const dz = entity.position.z - action.attackAt!.z;
        return Math.sqrt(dx * dx + dy * dy + dz * dz) <= 1.6;
      });
      if (target) {
        try {
          this.bot.attack(target as Parameters<Bot['attack']>[0]);
        } catch (error) {
          this.lastSkip = `attack failed: ${(error as Error).message}`;
        }
      } else {
        this.lastSkip = 'no entity at the detonation position';
      }
    }
  }

  /** Respect the real weapon cooldown plus the profile's extra interval: never full-spam. */
  private readyToAttack(): boolean {
    if (this.ticks < this.nextAttackAt) return false;
    const weapon = getWeaponStats(this.bot.heldItem?.name);
    this.nextAttackAt = this.ticks + attackCooldownTicks(weapon.attackSpeed) + this.brain.profile.attackIntervalTicks;
    return true;
  }

  /** Select the hotbar slot holding the requested weapon (never a chest slot). */
  private selectWeapon(kind: 'axe' | 'sword'): void {
    const slots = this.bot.inventory.slots;
    for (let index = 0; index < 9; index += 1) {
      const item = slots[36 + index];
      if (!item?.name) continue;
      if (kind === 'axe' && item.name.endsWith('_axe')) {
        void this.bot.setQuickBarSlot(index);
        return;
      }
      if (kind === 'sword' && item.name.endsWith('_sword')) {
        void this.bot.setQuickBarSlot(index);
        return;
      }
    }
  }

  private activateShield(): boolean {
    const offHand = this.bot.inventory.slots[45];
    if (offHand?.name !== 'shield') return false;
    (this.bot.activateItem as unknown as (offHand?: boolean) => void)(true);
    return true;
  }

  /** Public so the opponent handle can keep its shield state in sync. */
  setShield(state: boolean): void {
    if (state) this.shieldUp = this.activateShield();
    else {
      this.bot.deactivateItem();
      this.shieldUp = false;
    }
  }

  get blocking(): boolean {
    return this.shieldUp;
  }
}

/** Build the live training triple around a real bot. */
export function createLiveTraining(bot: Bot, options: LiveSetupOptions): LiveSetup {
  const brain = new OpponentBrain(getOpponentProfile(options.profileId ?? 'intermediate'));
  const controller = new LiveOpponentController(bot, brain, options.student);
  const kitRegistry = options.kits ?? defaultKits();
  const kit =
    options.kitId && kitRegistry.get(options.kitId)
      ? new KitBot({
          registry: kitRegistry,
          kitId: options.kitId,
          personality: options.personality,
          difficulty: options.kitDifficulty,
        })
      : null;
  controller.kit = kit;
  const interval = Math.max(1, options.controlIntervalTicks ?? 1);
  let counter = 0;
  const onTick = (): void => {
    counter += 1;
    if (counter % interval !== 0) return;
    try {
      controller.step();
    } catch {
      /* the controller must never crash the bot */
    }
  };
  bot.on('physicsTick', onTick);

  const trainer = trainableBotFromMineflayer(bot);

  const student: StudentHandle = {
    get id() {
      return bot.players[options.student]?.entity?.id ?? -1;
    },
    get name() {
      return options.student;
    },
    get entity() {
      return asEntity(bot.players[options.student]?.entity);
    },
    isBlocking() {
      return readBlocking(asEntity(bot.players[options.student]?.entity)).blocking;
    },
    blockingKnown() {
      return readBlocking(asEntity(bot.players[options.student]?.entity)).known;
    },
    heldItemName() {
      const entity = asEntity(bot.players[options.student]?.entity);
      const held = entity?.heldItem ?? entity?.equipment?.[0];
      return held?.name;
    },
    supportsTeleport: false,
  };

  const opponent: OpponentHandle = {
    profileId: brain.profile.id,
    setKit: (kitId, kitOptions) => {
      if (!kitId) {
        controller.setKit(null);
        return;
      }
      if (!kitRegistry.get(kitId)) return;
      controller.setKit(new KitBot({
        registry: kitRegistry,
        kitId,
        personality: kitOptions?.personality,
        difficulty: kitOptions?.difficulty,
      }));
    },
    get entity() {
      return asEntity(bot.entity);
    },
    supportsTeleport: false,
    setDirective: (directive) => controller.setDirective(directive),
    reset: () => {
      bot.clearControlStates();
      bot.deactivateItem();
      controller.setShield(false);
      brain.reset();
    },
    setShield: (state) => controller.setShield(state),
    isBlocking: () => controller.blocking,
  };

  return {
    trainer,
    student,
    opponent,
    brain,
    // A live getter so a UI sees a kit swapped at runtime through `opponent.setKit`.
    get kit() {
      return controller.kit;
    },
    detach: () => {
      bot.removeListener('physicsTick', onTick);
      bot.clearControlStates();
    },
  };
}

/**
 * Aim quality of the bot itself (useful for debugging a profile):
 * how far its crosshair is from the student and whether it is inside reach.
 */
export function botAimAt(bot: Bot, target: TrainableEntity) {
  if (!bot.entity) return null;
  return measureAim({ entity: bot.entity as unknown as TrainableEntity }, target);
}

export { yawTo, pitchTo, entityBox };

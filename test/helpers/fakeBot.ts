import { EventEmitter } from 'node:events';
import { Vec3 } from 'vec3';
import { ItemLike } from '../../src/combat/weaponStats';
import type { CombatController } from '../../src/combat/controller';
import type { SwordPvp } from '../../src/sword/swordpvp';
import type { BowPVP } from '../../src/bow/bowpvp';

export interface FakeItem extends ItemLike {
  name: string;
  count: number;
  slot: number;
  maxDurability?: number;
  durabilityUsed?: number;
  enchants?: Array<{ name: string; lvl: number }>;
}

export function makeItem(
  name: string,
  options: Partial<{ slot: number; count: number; maxDurability: number; durabilityUsed: number; enchants: Array<{ name: string; lvl: number }> }> = {}
): FakeItem {
  return {
    name,
    count: options.count ?? 1,
    slot: options.slot ?? 36,
    maxDurability: options.maxDurability,
    durabilityUsed: options.durabilityUsed ?? 0,
    enchants: options.enchants ?? [],
  };
}

export interface FakeEntity {
  id: number;
  name?: string;
  username?: string;
  type?: string;
  position: Vec3;
  velocity: Vec3;
  height: number;
  width: number;
  yaw: number;
  pitch: number;
  onGround: boolean;
  metadata: number[];
  equipment: Array<ItemLike | null>;
  heldItem?: FakeItem | null;
  health?: number;
  isValid?: boolean;
}

export function makeEntity(id: number, position: Vec3, options: Partial<FakeEntity> = {}): FakeEntity {
  return {
    id,
    name: options.username ?? 'target',
    username: options.username ?? 'target',
    type: 'player',
    position,
    velocity: options.velocity ?? new Vec3(0, 0, 0),
    height: 1.8,
    width: 0.6,
    yaw: options.yaw ?? 0,
    pitch: 0,
    onGround: true,
    metadata: options.metadata ?? new Array(20).fill(0),
    equipment: options.equipment ?? [null, null],
    heldItem: options.heldItem ?? null,
    health: options.health ?? 20,
    isValid: true,
  };
}

/** Minimal mineflayer bot double implementing everything the library touches. */
export class FakeBot extends EventEmitter {
  public version: string;
  public protocolVersion: number;
  public registry: {
    version: { version: number; minecraftVersion: string };
    entitiesByName?: Record<string, { metadataKeys?: string[] }>;
    supportFeature: (feature: string) => boolean;
  };
  public entity: FakeEntity;
  public entities: Record<number, FakeEntity> = {};
  public health = 20;
  public food = 20;
  public heldItem: FakeItem | null = null;
  public inventory: { slots: Array<FakeItem | null>; items: () => FakeItem[] };
  public time = { age: 0 };
  public controlStates: Record<string, boolean> = {};
  public writtenPackets: Array<{ name: string; params: unknown }> = [];
  public attacks: Array<{ targetId: number; swing: boolean; tick: number }> = [];
  public lookCalls: Array<{ yaw: number; pitch: number }> = [];
  public consumed = 0;
  public pathfinder?: {
    setGoal: (goal: unknown, dynamic?: boolean) => void;
    stop: () => void;
    setMovements: (movements: unknown) => void;
    goals: unknown[];
  };
  public util: unknown;
  public tracker: unknown;
  public smoothLook?: { lookAt: (point: Vec3) => Promise<void> };
  public blockAtImpl: (position: Vec3) => {
    boundingBox: string;
    name: string;
    shapes?: number[][];
  } | null = () => ({
    boundingBox: 'empty',
    name: 'air',
    shapes: [],
  });
  public trackerSpeeds: Map<number, Vec3> = new Map();
  public equipped: string | null = null;
  public equips: string[] = [];
  /** Set by the plugin during tests. */
  public pvp?: CombatController;
  public swordpvp?: SwordPvp;
  public bowpvp?: BowPVP;

  constructor(version = '1.21.4', options: { registry?: FakeBot['registry'] } = {}) {
    super();
    this.version = version;
    this.protocolVersion = options.registry?.version.version ?? 769;
    this.registry =
      options.registry ??
      {
        version: { version: 769, minecraftVersion: version },
        entitiesByName: {},
        supportFeature: () => false,
      };
    this.entity = makeEntity(-1, new Vec3(0, 64, 0), { username: 'self', name: 'self', type: 'player' });
    this.entity.health = 20;
    this.inventory = {
      slots: new Array(46).fill(null),
      items: () => this.inventory.slots.filter((slot): slot is FakeItem => !!slot),
    };
    this.pathfinder = undefined;
    this.util = {
      inv: {
        getAllItems: () => this.inventory.items(),
        customEquip: async (item: ItemLike) => {
          this.equip(item);
          return true;
        },
      },
      raytrace: {
        entityRaytrace: (
          position: Vec3,
          direction: Vec3,
          maxDistance: number,
          matcher: (entity: FakeEntity) => boolean
        ) => {
          const candidates = Object.values(this.entities).filter((entity) => matcher(entity));
          for (const entity of candidates) {
            const toEntity = entity.position.offset(0, entity.height / 2, 0).minus(position);
            const distance = toEntity.distanceTo(new Vec3(0, 0, 0));
            if (distance > maxDistance) continue;
            const normalised = toEntity.normalize();
            if (normalised.dot(direction.normalize()) > 0.9) return entity;
          }
          return null;
        },
      },
      getViewDir: () => new Vec3(0, 0, -1),
      move: { forceLookAt: () => undefined },
    };
    this.tracker = {
      trackEntity: () => undefined,
      stopTrackingEntity: () => undefined,
      getEntitySpeed: (entity: { id: number }) => this.trackerSpeeds.get(entity.id) ?? new Vec3(0, 0, 0),
    };
    this._client = {
      write: (name: string, params: unknown) => {
        this.writtenPackets.push({ name, params });
      },
      on: () => this._client,
      removeListener: () => this._client,
      flush: () => undefined,
      state: 'play',
    } as unknown as FakeBot['_client'];
  }

  public _client: {
    write: (name: string, params: unknown) => void;
    on: (event: string, listener: (...args: never[]) => void) => unknown;
    removeListener: (event: string, listener: (...args: never[]) => void) => unknown;
    flush: () => void;
    state: string;
  };

  supportFeature(feature: string): boolean {
    return this.registry.supportFeature(feature);
  }

  getEquipmentDestSlot(destination: string): number {
    switch (destination) {
      case 'hand':
        return 36;
      case 'off-hand':
        return 45;
      case 'head':
        return 5;
      case 'torso':
        return 6;
      case 'legs':
        return 7;
      case 'feet':
        return 8;
      default:
        return 36;
    }
  }

  equip(item: ItemLike): void {
    const fake = item as FakeItem;
    this.heldItem = fake;
    this.inventory.slots[36] = fake;
    this.equipped = item.name;
    this.equips.push(item.name);
  }

  setControlState(control: string, state: boolean): void {
    this.controlStates[control] = state;
  }

  getControlState(control: string): boolean {
    return !!this.controlStates[control];
  }

  clearControlStates(): void {
    this.controlStates = {};
  }

  async lookAt(point: Vec3, force = false): Promise<void> {
    void force;
    const delta = point.minus(this.entity.position.offset(0, 1.62, 0));
    this.lookCalls.push({
      yaw: Math.atan2(-delta.x, -delta.z),
      pitch: Math.atan2(delta.y, Math.sqrt(delta.x * delta.x + delta.z * delta.z)),
    });
    this.entity.yaw = this.lookCalls[this.lookCalls.length - 1].yaw;
    this.entity.pitch = this.lookCalls[this.lookCalls.length - 1].pitch;
  }

  async look(yaw: number, pitch: number, force = false): Promise<void> {
    void force;
    this.lookCalls.push({ yaw, pitch });
    this.entity.yaw = yaw;
    this.entity.pitch = pitch;
  }

  blockAt(position: Vec3): { boundingBox: string; name: string; shapes?: number[][] } | null {
    const block = this.blockAtImpl(position);
    // mineflayer blocks always expose `shapes`; the util-plugin raycast dereferences it.
    return block ? { shapes: [], ...block } : null;
  }

  waitForChunksToLoad(): Promise<void> {
    return Promise.resolve();
  }

  attack(target: { id: number }, swing = true): void {
    this.attacks.push({ targetId: target.id, swing, tick: this.time.age });
  }

  async waitForTicks(_ticks: number): Promise<void> {
    // Immediate in tests: combat logic is exercised synchronously via tick().
    return Promise.resolve();
  }

  async consume(): Promise<void> {
    this.consumed++;
  }

  activateItem(): void {
    this.controlStates.activate = true;
  }

  deactivateItem(): void {
    this.controlStates.activate = false;
  }

  loadPlugin(): void {
    /* no-op */
  }

  /** Emit a physics tick synchronously. */
  tick(times = 1): void {
    for (let i = 0; i < times; i++) {
      this.time.age++;
      this.emit('physicsTick');
    }
  }

  end(): void {
    this.emit('end', 'test');
  }
}

/** Registry double based on real minecraft-data metadata keys. */
export function fakeRegistry(version: string, protocol: number, metadataKeys: string[] = []) {
  return {
    version: { version: protocol, minecraftVersion: version },
    entitiesByName: { player: { metadataKeys } },
    supportFeature: (feature: string) => feature === 'doesntHaveOffHandSlot' && version.startsWith('1.8'),
  };
}

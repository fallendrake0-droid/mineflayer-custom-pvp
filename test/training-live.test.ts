import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { describe, it } from 'node:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Bot } from 'mineflayer';
import { PvpTrainer } from '../src/training/trainer';
import { TrainingStore } from '../src/training/storage';
import { createDrill } from '../src/training/drills';
import { DrillRunner } from '../src/training/engine';
import { createLiveTraining, readBlocking, trainableBotFromMineflayer } from '../src/training/realbot';
import { StudentHandle, TrainableBot, TrainableEntity } from '../src/training/types';

/**
 * Live-mode tests without a Minecraft server.
 *
 * They exercise the adapter surface the drills depend on (entity views, metadata parsing, the
 * controller loop) and run a full session through the same runner the sandbox uses, driven by
 * `physicsTick` events. What they cannot prove is server behaviour — that is listed as a limitation
 * in docs/TRAINING.md.
 */

class FakeLiveBot extends EventEmitter {
  username = 'TrainerBot';
  version = '1.21.4';
  health = 20;
  food = 20;
  quickBarSlot = 0;
  controlStates: Record<string, boolean> = {};
  attacks = 0;
  chatMessages: string[] = [];
  activateCalls: boolean[] = [];
  entity = {
    id: 5,
    position: { x: 0, y: 64, z: 0 },
    velocity: { x: 0, y: 0, z: 0 },
    yaw: 0,
    pitch: 0,
    onGround: true,
    height: 1.8,
    width: 0.6,
    health: 20,
  };
  players: Record<string, { username: string; entity: TrainableEntity }> = {
    Student: {
      username: 'Student',
      entity: {
        id: 9,
        username: 'Student',
        name: 'Student',
        type: 'player',
        position: { x: 0, y: 64, z: -2.4 },
        velocity: { x: 0, y: 0, z: 0 },
        height: 1.8,
        width: 0.6,
        health: 20,
        onGround: true,
        heldItem: { name: 'iron_sword' },
        metadata: [],
      },
    },
  };
  entities: Record<string, TrainableEntity> = {};
  inventory = {
    slots: new Array(46).fill(null).map((_, index) => {
      if (index === 36) return { name: 'netherite_sword', slot: 36, count: 1 };
      if (index === 37) return { name: 'iron_axe', slot: 37, count: 1 };
      if (index === 45) return { name: 'shield', slot: 45, count: 1 };
      return null;
    }),
  };
  heldItem = { name: 'netherite_sword' };

  constructor() {
    super();
    this.entities[String(this.entity.id)] = this.entity as unknown as TrainableEntity;
    this.entities['9'] = this.players.Student.entity;
  }

  setControlState(control: string, state: boolean): void {
    this.controlStates[control] = state;
  }

  getControlState(control: string): boolean {
    return this.controlStates[control] ?? false;
  }

  clearControlStates(): void {
    this.controlStates = {};
  }

  look(): void {
    /* recorded implicitly by the controller's lack of throws */
  }

  attack(): void {
    this.attacks += 1;
  }

  activateItem(offHand = false): void {
    this.activateCalls.push(offHand);
  }

  deactivateItem(): void {
    this.activateCalls.push(false);
  }

  chat(message: string): void {
    this.chatMessages.push(message);
  }

  setQuickBarSlot(): Promise<void> {
    return Promise.resolve();
  }

  inventoryItems(): Array<{ name: string }> {
    return this.inventory.slots.filter(Boolean) as Array<{ name: string }>;
  }
}

function asBot(fake: FakeLiveBot): Bot {
  return fake as unknown as Bot;
}

describe('live adapter', () => {
  it('reads shield flags from living-entity metadata and reports unknown honestly', () => {
    const flags = (value: number) => ({ id: 1, position: { x: 0, y: 0, z: 0 }, metadata: Array(9).fill(0).map((_, index) => (index === 8 ? value : 0)) });
    assert.deepEqual(readBlocking(flags(0)), { known: true, blocking: false });
    assert.deepEqual(readBlocking(flags(2)), { known: true, blocking: true });
    assert.deepEqual(readBlocking(flags(1)), { known: true, blocking: true });
    assert.deepEqual(readBlocking({ id: 1, position: { x: 0, y: 0, z: 0 } }), { known: false, blocking: false });
    assert.deepEqual(readBlocking(undefined), { known: false, blocking: false });
  });

  it('wraps a mineflayer bot without losing the fields drills need', () => {
    const fake = new FakeLiveBot();
    const wrapped = trainableBotFromMineflayer(asBot(fake)) as TrainableBot;
    assert.equal(wrapped.username, 'TrainerBot');
    assert.equal(wrapped.health, 20);
    assert.equal(wrapped.entity?.onGround, true);
    assert.equal(wrapped.entities?.['9']?.name, 'Student');
    wrapped.attack!(fake.players.Student.entity);
    assert.equal(fake.attacks, 1);
    wrapped.chat!('hello');
    assert.deepEqual(fake.chatMessages, ['hello']);
    wrapped.activateItem!(true);
    assert.deepEqual(fake.activateCalls, [true]);
    wrapped.setControlState!('forward', true);
    assert.equal(fake.getControlState('forward'), true);
  });

  it('drives the bot body from the shared brain and respects the weapon cooldown', () => {
    const fake = new FakeLiveBot();
    const setup = createLiveTraining(asBot(fake), { student: 'Student', profileId: 'insane' });
    assert.equal(setup.student.id, 9);
    assert.equal(setup.student.heldItemName(), 'iron_sword');
    assert.equal(setup.student.supportsTeleport, false);
    setup.opponent.setDirective({ attack: true, moveStyle: 'strafe', preferredDistance: 2.4 });

    for (let tick = 0; tick < 200; tick += 1) fake.emit('physicsTick');
    assert.ok(fake.attacks > 0, 'the controller must actually attack in reach');
    assert.ok(fake.attacks <= 20, 'cooldown + interval must prevent spam');
    assert.ok(Object.values(fake.controlStates).some(Boolean), 'movement control states are used');

    setup.opponent.setShield!(true);
    assert.equal(setup.opponent.isBlocking?.(), true);
    assert.ok(fake.activateCalls.includes(true), 'off-hand activation raises the shield');
    setup.opponent.setShield!(false);
    assert.equal(setup.opponent.isBlocking?.(), false);

    setup.detach();
    const attacksAfterDetach = fake.attacks;
    for (let tick = 0; tick < 40; tick += 1) fake.emit('physicsTick');
    assert.equal(fake.attacks, attacksAfterDetach, 'detach stops the controller');
  });

  it('runs a full session against a fake live bot and records real hits', () => {
    const fake = new FakeLiveBot();
    const student = fake.players.Student.entity;
    const setup = createLiveTraining(asBot(fake), { student: 'Student' });
    const dir = mkdtempSync(join(tmpdir(), 'pvp-trainer-'));
    const store = new TrainingStore({ file: join(dir, 'training.json') });

    // The student swings every 20 ticks and damages the bot: the runner must credit real hits.
    let swings = 0;
    const trainer = new PvpTrainer({
      store,
      trainer: setup.trainer,
      student: setup.student,
      opponent: setup.opponent,
      capabilities: { melee: true, shields: true, attackCooldown: true, opponent: true },
    });
    trainer.start({ drillId: 'combo', difficulty: 3, durationTicks: 300 });
    for (let tick = 0; tick < 320; tick += 1) {
      fake.emit('physicsTick');
      if (tick % 20 === 0) {
        fake.emit('entitySwingArm', student);
        swings += 1;
        const before = fake.health;
        fake.health = Math.max(0, before - 5);
        fake.entity.health = fake.health;
        fake.emit('entityHurt', fake.entity, student);
      }
    }
    const result = trainer.last!;
    assert.ok(result, 'the session must finish');
    assert.equal(result.status, 'completed');
    assert.equal(result.simulated, false, 'live sessions are not marked simulated');
    // Swings thrown on the tick the session ends are not credited — that is intended.
    assert.ok(result.metrics.attempts >= swings - 1, `attempts ${result.metrics.attempts} vs ${swings} swings`);
    assert.ok(result.metrics.hits >= result.metrics.attempts - 1, `every credited swing must be a hit (${result.metrics.hits}/${result.metrics.attempts})`);
    assert.ok(result.metrics.damageDealt > 0);
    assert.equal(store.data.sessions.length, 1);
    setup.detach();
  });

  it('the same drill rules run unchanged outside the sandbox', () => {
    const fake = new FakeLiveBot();
    const setup = createLiveTraining(asBot(fake), { student: 'Student' });
    const runner = new DrillRunner({
      trainer: setup.trainer,
      student: setup.student,
      opponent: setup.opponent,
      drill: createDrill('spacing'),
      config: { durationTicks: 100 },
      capabilities: { melee: true },
      simulated: false,
    });
    runner.start();
    for (let tick = 0; tick < 120; tick += 1) fake.emit('physicsTick');
    const result = runner.stop('test');
    assert.equal(result.drillId, 'spacing');
    assert.ok((result.metrics.extra.samples ?? 0) > 50, 'distance was sampled from live entities');
    setup.detach();
  });
});

/** Keeps the unused-import check honest about the StudentHandle contract used above. */
export type _StudentContract = StudentHandle;

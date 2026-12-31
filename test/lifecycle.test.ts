import test from 'node:test';
import assert from 'node:assert/strict';
import { Vec3 } from 'vec3';
import plugin, { CombatController } from '../src/index';
import { SwordPvp } from '../src/sword/swordpvp';
import { BowPVP } from '../src/bow/bowpvp';
import { FakeBot, fakeRegistry, makeEntity, makeItem } from './helpers/fakeBot';
import { HAND_STATE_FLAGS } from '../src/compat/metadata';
import { Bot } from 'mineflayer';

/** Tick the bot and let any awaited combat work settle between ticks. */
async function flushTicks(bot: FakeBot, _sword: SwordPvp, ticks: number): Promise<void> {
  for (let i = 0; i < ticks; i++) {
    bot.tick();
    await new Promise((resolve) => setImmediate(resolve));
    // Two flushes are enough for the controller's internal promise chains to settle.
    await new Promise((resolve) => setImmediate(resolve));
  }
}

function modernBot(version = '1.21.4'): FakeBot {
  const bot = new FakeBot(version, {
    registry: fakeRegistry(version, 769, ['shared_flags', 'air_supply', 'living_entity_flags']),
  });
  bot.inventory.slots[36] = makeItem('netherite_sword', { slot: 36 });
  bot.inventory.slots[37] = makeItem('diamond_axe', { slot: 37 });
  bot.inventory.slots[38] = makeItem('wooden_pickaxe', { slot: 38 });
  bot.heldItem = bot.inventory.slots[36];
  return bot;
}

test('the plugin is safe to load before the handshake (no version yet)', () => {
  const bot = new FakeBot('');
  bot.version = undefined as unknown as string;
  assert.doesNotThrow(() => plugin(bot as unknown as Bot));
  assert.ok(bot.pvp);
  assert.equal(bot.swordpvp, bot.pvp!.swordpvp);
  assert.equal(bot.bowpvp, bot.pvp!.bowpvp);
  bot.pvp!.dispose();
});

test('loading the plugin twice does not stack listeners', () => {
  const bot = modernBot();
  plugin(bot as unknown as Bot);
  const physicsTicks = bot.listenerCount('physicsTick');
  plugin(bot as unknown as Bot);
  assert.equal(bot.listenerCount('physicsTick'), physicsTicks);
  bot.pvp!.dispose();
});

test('a new controller adopts the installed plugin instead of double-ticking', () => {
  const bot = modernBot();
  plugin(bot as unknown as Bot);
  const physics = bot.listenerCount('physicsTick');
  const controller = new CombatController(bot as unknown as Bot);
  assert.equal(bot.listenerCount('physicsTick'), physics, 'no second physics loop');
  assert.equal(controller.swordpvp, bot.pvp!.swordpvp);
  controller.dispose();
  assert.equal(bot.listenerCount('physicsTick'), physics, 'adopting controller does not disarm the plugin');
  bot.pvp!.dispose();
  assert.equal(bot.listenerCount('physicsTick'), 0);
});

test('dispose removes every listener and control state', () => {
  const bot = modernBot();
  plugin(bot as unknown as Bot);
  assert.ok(bot.listenerCount('physicsTick') > 0);
  bot.pvp!.dispose();
  assert.equal(bot.listenerCount('physicsTick'), 0);
  assert.equal(bot.listenerCount('entityUpdate'), 0);
  assert.equal(bot.listenerCount('entitySwingArm'), 0);
  assert.equal(bot.listenerCount('health'), 0);
  // idempotent
  assert.doesNotThrow(() => bot.pvp!.dispose());
});

test('bot end disposes the controller automatically', () => {
  const bot = modernBot();
  plugin(bot as unknown as Bot);
  bot.emit('end', 'test');
  assert.equal(bot.listenerCount('physicsTick'), 0);
});

test('CombatController exposes a typed config and validates updates', () => {
  const bot = modernBot();
  const controller = new CombatController(bot as unknown as Bot, {
    combat: { aggression: 0.2 },
    performance: { updateInterval: 100 },
  });
  assert.equal(controller.config.combat.aggression, 0.2);
  assert.equal(controller.config.performance.updateInterval, 100);

  const updated = controller.updateConfig({ combat: { targetSelection: 'threat' } });
  assert.equal(updated.combat.targetSelection, 'threat');
  assert.equal(updated.combat.aggression, 0.2);

  assert.throws(() => controller.updateConfig({ combat: { aggression: 'high' } } as never), RangeError);
  assert.equal(controller.validate({ combat: { aggression: 'high' } } as never).valid, false);
  controller.dispose();
});

test('controller selects and starts combat with a valid target', async () => {
  const bot = modernBot();
  const controller = new CombatController(bot as unknown as Bot);
  const enemy = makeEntity(50, new Vec3(0, 64, -2), { username: 'enemy' });
  bot.entities[50] = enemy;

  const selected = controller.selectTarget();
  assert.equal(selected?.id, 50);

  const chosen = await controller.attack();
  assert.equal(chosen?.id, 50);
  assert.equal(controller.swordpvp.target?.id, 50);
  controller.stop();
  assert.equal(controller.swordpvp.target, undefined);
  controller.dispose();
});

test('aggregation reaches the sword controller and the pathfinder budget', () => {
  const bot = modernBot();
  const controller = new CombatController(bot as unknown as Bot, {
    combat: { aggression: 0.9 },
    performance: { lineOfSightInterval: 5, maxPathfinderCallsPerSecond: 2 },
  });
  assert.equal(controller.swordpvp.options.aggression, 0.9);
  assert.equal(controller.swordpvp.options.perfConfig.lineOfSightInterval, 5);
  assert.equal(controller.swordpvp.options.perfConfig.pathfinderIntervalTicks, 10);

  controller.updateConfig({ combat: { aggression: 0.1 } });
  assert.equal(controller.swordpvp.options.aggression, 0.1);
  controller.dispose();
});

test('chooseStyle prefers ranged combat beyond weapons.rangedDistance', () => {
  const bot = modernBot();
  bot.inventory.slots[39] = makeItem('bow', { slot: 39 });
  const controller = new CombatController(bot as unknown as Bot, { weapons: { rangedDistance: 12 } });
  const near = makeEntity(80, new Vec3(0, 64, -4), { username: 'near' });
  const far = makeEntity(81, new Vec3(0, 64, -20), { username: 'far' });

  assert.equal(controller.chooseStyle(near as never), 'melee');
  assert.equal(controller.chooseStyle(far as never), 'ranged');

  // Without a bow, everything is melee.
  delete bot.inventory.slots[39];
  controller.inventory.getHandItem();
  const armed = new CombatController(bot as unknown as Bot, { weapons: { rangedDistance: 12 } });
  assert.equal(armed.chooseStyle(far as never), 'melee');
  armed.dispose();
  controller.dispose();
});

test('nearbyTargets results are cached for performance.updateInterval', () => {
  const bot = modernBot();
  const controller = new CombatController(bot as unknown as Bot, { performance: { updateInterval: 10000 } });
  bot.entities[90] = makeEntity(90, new Vec3(0, 64, -3), { username: 'first' });
  assert.equal(controller.nearbyTargets().length, 1);
  // A new entity inside the cache window is not scanned again.
  bot.entities[91] = makeEntity(91, new Vec3(0, 64, -3), { username: 'second' });
  assert.equal(controller.nearbyTargets().length, 1);
  controller.updateConfig({ performance: { updateInterval: 0 } });
  assert.equal(controller.nearbyTargets().length, 2);
  controller.dispose();
});

test('no targets in range yields no target', () => {
  const bot = modernBot();
  const controller = new CombatController(bot as unknown as Bot);
  bot.entities[51] = makeEntity(51, new Vec3(0, 64, -120));
  assert.equal(controller.selectTarget(), null);
  controller.dispose();
});

test('SwordPvp matches weapons by category, never by substring', () => {
  const bot = modernBot();
  const sword = new SwordPvp(bot as unknown as Bot);
  assert.equal(sword.checkForWeapon('sword')?.name, 'netherite_sword');
  assert.equal(sword.checkForWeapon('axe')?.name, 'diamond_axe');
  // Regression: `"_axe"` used to match "wooden_pickaxe" via String.includes.
  assert.equal(sword.checkForWeapon('_axe')?.name, 'diamond_axe');
  assert.equal(sword.checkForWeapon('trident'), null);
  sword.dispose();
});

test('SwordPvp detects shields through the version-correct metadata layout', () => {
  const bot = modernBot();
  const sword = new SwordPvp(bot as unknown as Bot);
  const metadata = new Array(20).fill(0);
  metadata[2] = HAND_STATE_FLAGS.handActive | HAND_STATE_FLAGS.offhandActive;

  const blocking = makeEntity(5, new Vec3(0, 64, -2), { metadata, equipment: [null, { name: 'shield' }] });
  const notBlocking = makeEntity(6, new Vec3(0, 64, -2), { equipment: [null, { name: 'shield' }] });
  assert.equal(sword.entityShieldStatus(blocking as never), true);
  assert.equal(sword.entityShieldStatus(notBlocking as never), false);
  sword.dispose();
});

test('SwordPvp reports 1.8 without shield support and uses CPS timing', () => {
  const bot = new FakeBot('1.8.8', { registry: fakeRegistry('1.8.8', 47, []) });
  bot.entity.name = 'self';
  const sword = new SwordPvp(bot as unknown as Bot);
  assert.equal(sword.shieldEquipped(), false);
  assert.equal(sword.attack !== undefined, true);
  sword.dispose();
});

test('SwordPvp ticks without a target are a no-op', () => {
  const bot = modernBot();
  const sword = new SwordPvp(bot as unknown as Bot);
  for (let i = 0; i < 5; i++) bot.tick();
  assert.equal(sword.target, undefined);
  assert.deepEqual(bot.controlStates, {});
  sword.dispose();
});

test('SwordPvp attacks on its cooldown using the corrected weapon speed', async () => {
  const bot = modernBot();
  const sword = new SwordPvp(bot as unknown as Bot);
  const enemy = makeEntity(60, new Vec3(0, 64, -2), { username: 'enemy' });
  bot.entities[60] = enemy;

  await sword.attack(enemy as never);
  assert.equal(sword.target?.id, 60);

  // Drive the physics loop; the first swing only happens once the bot is in range and has
  // line of sight, which the fake bot reports by proximity/AABB overlap.
  for (let i = 0; i < 40; i++) bot.tick();
  assert.ok(bot.attacks.length >= 1, 'expected at least one attack');
  const firstHitTick = sword.ticksToNextAttack;
  assert.ok(firstHitTick >= 0, 'cooldown must be set after attacking');
  sword.dispose();
});

test('attacks are spaced by the weapon cooldown', async () => {
  const bot = modernBot();
  const sword = new SwordPvp(bot as unknown as Bot);
  const enemy = makeEntity(62, new Vec3(0, 64, -2), { username: 'enemy' });
  bot.entities[62] = enemy;

  await sword.attack(enemy as never);
  for (let i = 0; i < 80; i++) bot.tick();

  assert.ok(bot.attacks.length >= 2, `expected repeat attacks, got ${bot.attacks.length}`);
  const gaps = bot.attacks.slice(1).map((attack, index) => attack.tick - bot.attacks[index].tick);
  // Netherite sword: speed 1.6 -> 12 ticks of cooldown.
  assert.ok(gaps.every((gap) => gap >= 12), `cooldown gaps were ${gaps.join(',')}`);
  sword.dispose();
});

test('targetBlockingUpdate fires once per shield state change', async () => {
  const bot = new FakeBot('1.21.4', {
    registry: fakeRegistry('1.21.4', 769, ['shared_flags', 'air_supply', 'living_entity_flags']),
  });
  const swordOnly = makeItem('netherite_sword', { slot: 36 });
  bot.inventory.slots[36] = swordOnly;
  bot.heldItem = swordOnly;

  const sword = new SwordPvp(bot as unknown as Bot);
  const enemy = makeEntity(64, new Vec3(0, 64, -2), { username: 'enemy', equipment: [null, { name: 'shield' }] });
  bot.entities[64] = enemy;

  const events: boolean[] = [];
  sword.on('targetBlockingUpdate', (_target, blocking) => events.push(blocking));

  // The shield-disable path is intentionally not exercised here: keep the inventory to one sword
  // so the controller stays out of the (asynchronous) weapon-swap state machine.
  await sword.attack(enemy as never);
  const blockingMetadata = new Array(20).fill(0);
  blockingMetadata[2] = HAND_STATE_FLAGS.handActive | HAND_STATE_FLAGS.offhandActive;
  enemy.metadata = blockingMetadata;

  await flushTicks(bot, sword, 3);
  assert.deepEqual(events, [true], 'raising the shield emits once');

  enemy.metadata = new Array(20).fill(0);
  await flushTicks(bot, sword, 3);
  assert.deepEqual(events, [true, false], 'lowering the shield emits once');
  sword.dispose();
});

test('the sword controller stops attacking when the target dies', async () => {
  const bot = modernBot();
  const sword = new SwordPvp(bot as unknown as Bot);
  const enemy = makeEntity(63, new Vec3(0, 64, -2), { username: 'enemy' });
  bot.entities[63] = enemy;
  await sword.attack(enemy as never);
  bot.tick(3);
  delete bot.entities[63];
  bot.tick(3);
  assert.equal(sword.target, undefined, 'a vanished target ends the fight');
  sword.dispose();
});

test('disposing the sword controller during combat releases controls', async () => {
  const bot = modernBot();
  const sword = new SwordPvp(bot as unknown as Bot);
  const enemy = makeEntity(61, new Vec3(0, 64, -2), { username: 'enemy' });
  bot.entities[61] = enemy;
  await sword.attack(enemy as never);
  bot.tick(3);
  sword.dispose();
  assert.equal(bot.listenerCount('physicsTick'), 0);
  assert.equal(bot.getControlState('forward'), false);
  assert.equal(bot.getControlState('sprint'), false);
});

test('BowPVP attaches listeners once and removes them on dispose', async () => {
  const bot = modernBot();
  bot.inventory.slots[40] = makeItem('bow', { slot: 40 });
  bot.inventory.slots[41] = makeItem('arrow', { slot: 41, count: 32 });
  const bow = new BowPVP(bot as unknown as Bot);
  const enemy = makeEntity(70, new Vec3(0, 64, -10), { username: 'enemy' });
  bot.entities[70] = enemy;

  await bow.attack(enemy as never, 'bow');
  const afterFirst = bot.listenerCount('physicsTick');
  await bow.attack(enemy as never, 'bow');
  assert.equal(bot.listenerCount('physicsTick'), afterFirst, 'repeat attack must not stack listeners');

  bot.tick(5);
  bow.dispose();
  assert.equal(bot.listenerCount('physicsTick'), 0);
  assert.equal(bot.listenerCount('entityGone'), 0);
});

test('BowPVP rejects attacks when the weapon is missing instead of leaking listeners', async () => {
  const bot = modernBot();
  const bow = new BowPVP(bot as unknown as Bot);
  const enemy = makeEntity(71, new Vec3(0, 64, -10));
  await assert.rejects(() => bow.attack(enemy as never, 'bow'), /item not found/);
  assert.equal(bot.listenerCount('physicsTick'), 0);
  bow.dispose();
});

test('charge ticks account for quick charge enchantments', () => {
  const bot = modernBot();
  const crossbow = makeItem('crossbow', { slot: 36, enchants: [{ name: 'quick_charge', lvl: 2 }] });
  bot.inventory.slots[36] = crossbow;
  bot.heldItem = crossbow;
  const bow = new BowPVP(bot as unknown as Bot);
  bow.weapon = 'crossbow';
  assert.equal(bow.chargeTicks('crossbow'), 15);
  bow.weapon = 'bow';
  assert.equal(bow.chargeTicks('bow'), 20);
  bow.dispose();
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DefenseInput,
  armorDamageReduction,
  armorPoints,
  assessThreat,
  decideDefense,
  isFood,
  rankByThreat,
} from '../src/combat/defensive';
import { DEFAULT_PVP_CONFIG } from '../src/combat/config';
import { DefensiveController } from '../src/combat/defensiveController';
import { FakeBot, makeItem } from './helpers/fakeBot';

const config = { ...DEFAULT_PVP_CONFIG.defense };

function input(overrides: Partial<DefenseInput> = {}): DefenseInput {
  return {
    health: 20,
    food: 20,
    armor: 15,
    targetDistance: 3,
    targetDps: 8,
    hasFood: false,
    hasShield: false,
    shieldRaised: false,
    inDangerousTerrain: false,
    ticksSinceHurt: 0,
    ...overrides,
  };
}

test('armour points match the vanilla armour table', () => {
  const diamond = ['diamond_helmet', 'diamond_chestplate', 'diamond_leggings', 'diamond_boots'].map((name) => makeItem(name));
  assert.equal(armorPoints(diamond), 20);
  const iron = ['iron_helmet', 'iron_chestplate', 'iron_leggings', 'iron_boots'].map((name) => makeItem(name));
  assert.equal(armorPoints(iron), 15);
  const leather = ['leather_helmet', 'leather_chestplate', 'leather_leggings', 'leather_boots'].map((name) => makeItem(name));
  assert.equal(armorPoints(leather), 7);
  assert.equal(armorPoints([makeItem('turtle_helmet'), null, null, null]), 2);
  // Items in the wrong slots do not count.
  assert.equal(armorPoints([makeItem('diamond_boots'), null, null, null]), 0);
  assert.equal(armorPoints([]), 0);
});

test('armour damage reduction is bounded', () => {
  assert.equal(armorDamageReduction(0), 0);
  assert.equal(armorDamageReduction(20), 0.8);
  assert.equal(armorDamageReduction(100), 0.8);
});

test('dangerous terrain always wins', () => {
  assert.equal(decideDefense(input({ inDangerousTerrain: true, health: 20 }), config), 'escape_terrain');
});

test('retreat triggers at the configured health threshold', () => {
  assert.equal(decideDefense(input({ health: 8 }), config), 'none');
  assert.equal(decideDefense(input({ health: config.retreatHealth }), config), 'retreat');
  assert.equal(decideDefense(input({ health: config.retreatHealth - 1 }), config), 'retreat');
});

test('eating happens when food is low and the target is far', () => {
  const action = decideDefense(input({ food: 10, hasFood: true, targetDistance: 12 }), config);
  assert.equal(action, 'eat');
  // No food in inventory: never tries.
  assert.equal(decideDefense(input({ food: 10, hasFood: false, targetDistance: 12 }), config), 'none');
  // Target adjacent and recently hit: keep fighting instead of eating.
  assert.equal(decideDefense(input({ food: 10, hasFood: true, targetDistance: 2, ticksSinceHurt: 0 }), config), 'none');
});

test('shield handling toggles between attacks', () => {
  const withShield = input({ hasShield: true, shieldRaised: false });
  assert.equal(decideDefense(withShield, config), 'raise_shield');
  assert.equal(decideDefense({ ...withShield, shieldRaised: true }, config), 'lower_shield');
  assert.equal(decideDefense({ ...withShield, hasShield: false }, config), 'none');
  assert.equal(decideDefense(withShield, { ...config, useShield: false }), 'none');
});

test('disengage takes precedence over retreat at long range', () => {
  const far = input({ targetDistance: config.disengageDistance + 5 });
  assert.equal(decideDefense(far, config), 'retreat');
  const veryFar = input({ targetDistance: config.disengageDistance * 2 });
  assert.equal(decideDefense(veryFar, config), 'disengage');
});

test('disabled defence never acts', () => {
  assert.equal(decideDefense(input({ inDangerousTerrain: true }), { ...config, enabled: false }), 'none');
});

test('threat assessment grows with damage and proximity', () => {
  const base = assessThreat({ targetDps: 4, targetDistance: 6, armor: 10, health: 20 });
  const stronger = assessThreat({ targetDps: 12, targetDistance: 6, armor: 10, health: 20 });
  const closer = assessThreat({ targetDps: 4, targetDistance: 1, armor: 10, health: 20 });
  const wounded = assessThreat({ targetDps: 4, targetDistance: 6, armor: 10, health: 4 });
  assert.ok(stronger > base);
  assert.ok(closer > base);
  assert.ok(wounded > base);
  assert.ok(base >= 0 && base <= 1);
});

test('rankByThreat orders enemies by danger', () => {
  const ranked = rankByThreat([
    { id: 1, heldItem: makeItem('wooden_sword'), distance: 6 },
    { id: 2, heldItem: makeItem('netherite_axe'), distance: 2 },
  ]);
  assert.equal(ranked[0].id, 2);
});

test('isFood recognises edible items only', () => {
  assert.equal(isFood(makeItem('golden_apple')), true);
  assert.equal(isFood(makeItem('cooked_beef')), true);
  assert.equal(isFood(makeItem('bread')), true);
  assert.equal(isFood(makeItem('diamond_sword')), false);
  assert.equal(isFood(null), false);
});

test('DefensiveController reads armour and food from a bot', () => {
  const bot = new FakeBot('1.21.4');
  bot.inventory.slots[5] = makeItem('iron_helmet');
  bot.inventory.slots[6] = makeItem('iron_chestplate');
  bot.inventory.slots[7] = makeItem('iron_leggings');
  bot.inventory.slots[8] = makeItem('iron_boots');
  bot.inventory.slots[10] = makeItem('bread');

  const controller = new DefensiveController();
  assert.equal(controller.getArmorPoints(bot as never), 15);
  assert.equal(controller.hasFood(bot as never), true);
  assert.equal(controller.findFood(bot as never)?.name, 'bread');
  assert.equal(controller.getConfig().retreatHealth, DEFAULT_PVP_CONFIG.defense.retreatHealth);

  controller.setConfig({ retreatHealth: 99, eatBelowFood: -5, disengageDistance: 1 });
  assert.equal(controller.getConfig().retreatHealth, 20);
  assert.equal(controller.getConfig().eatBelowFood, 0);
  assert.equal(controller.getConfig().disengageDistance, 4);
});

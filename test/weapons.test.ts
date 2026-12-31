import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WEAPON_STATS,
  attackCooldownTicks,
  cooldownProgress,
  damageMultiplier,
  damagePerSecond,
  damagePerSecondWithEnchants,
  durabilityFraction,
  enchantDamageBonus,
  estimateDamage,
  getWeaponKind,
  getWeaponStats,
  isMeleeWeapon,
} from '../src/combat/weaponStats';
import { WeaponManager } from '../src/combat/weaponManager';
import { CombatInventory } from '../src/combat/inventory';
import { CompatibilityManager } from '../src/compat/compatibility';
import { FakeBot, makeItem } from './helpers/fakeBot';
import { ItemLike } from '../src/combat/weaponStats';

function inventory(items: ItemLike[], hand: ItemLike | null = null): CombatInventory & { equippedNames: string[] } {
  let current = hand;
  const equippedNames: string[] = [];
  return {
    equippedNames,
    getHandItem: () => current,
    getOffHandItem: () => null,
    getAllItems: () => items,
    async equip(item: ItemLike) {
      current = item;
      equippedNames.push(item.name);
      return true;
    },
  };
}

function managerFor(botVersion: string, items: ItemLike[], hand: ItemLike | null = null, options = {}) {
  const bot = new FakeBot(botVersion);
  const compat = new CompatibilityManager(bot as never);
  const inv = inventory(items, hand);
  return { manager: new WeaponManager(compat, inv, options), inv, bot, compat };
}

test('weapon kind detection never confuses axes with pickaxes', () => {
  assert.equal(getWeaponKind('wooden_pickaxe'), 'pickaxe');
  assert.equal(getWeaponKind('netherite_axe'), 'axe');
  assert.equal(getWeaponKind('diamond_sword'), 'sword');
  assert.equal(getWeaponKind('copper_sword'), 'sword');
  assert.equal(getWeaponKind('wooden_spear'), 'spear');
  assert.equal(getWeaponKind('mace'), 'mace');
  assert.equal(getWeaponKind('trident'), 'trident');
  assert.equal(getWeaponKind('bow'), 'bow');
  assert.equal(getWeaponKind('crossbow'), 'crossbow');
  assert.equal(getWeaponKind('shield'), 'other');
  assert.equal(getWeaponKind(undefined), 'other');
});

test('verified weapon stats match the Minecraft Wiki values', () => {
  const expected: Array<[string, number, number]> = [
    ['wooden_sword', 4, 1.6],
    ['stone_sword', 5, 1.6],
    ['iron_sword', 6, 1.6],
    ['diamond_sword', 7, 1.6],
    ['netherite_sword', 8, 1.6],
    ['copper_sword', 5, 1.6],
    ['wooden_axe', 7, 0.8],
    ['stone_axe', 9, 0.8],
    ['iron_axe', 9, 0.9],
    ['diamond_axe', 9, 1.0],
    ['netherite_axe', 10, 1.0],
    ['trident', 9, 1.1],
    ['mace', 6, 0.6],
    ['wooden_pickaxe', 2, 1.2],
    ['diamond_pickaxe', 5, 1.2],
    ['diamond_hoe', 1, 4.0],
  ];
  for (const [name, damage, speed] of expected) {
    const stats = getWeaponStats(name);
    assert.equal(stats.damage, damage, `${name} damage`);
    assert.equal(stats.attackSpeed, speed, `${name} attack speed`);
  }
});

test('spear jabs use the verified spear table', () => {
  assert.deepEqual(
    [getWeaponStats('wooden_spear'), getWeaponStats('netherite_spear')].map((s) => [s.damage, s.attackSpeed]),
    [
      [1, 1.54],
      [5, 0.87],
    ]
  );
});

test('attack cooldown ticks follow the vanilla rounding rule', () => {
  assert.equal(attackCooldownTicks(1.6), 12); // swords: 20/1.6 = 12.5 -> 12
  assert.equal(attackCooldownTicks(0.6), 33); // mace
  assert.equal(attackCooldownTicks(0.8), 25); // wooden/stone axe
  assert.equal(attackCooldownTicks(0.9), 22); // iron axe
  // Pickaxe: T = 16.67, full damage needs (t + 0.5) / T >= 1 -> 17 ticks.
  assert.equal(attackCooldownTicks(1.2), 17);
  assert.equal(attackCooldownTicks(1.1), 18); // trident
  assert.equal(attackCooldownTicks(4.0), 5); // hoe / unarmed
  assert.equal(attackCooldownTicks(0), 20); // defensive fallback
});

test('cooldown progress and damage multiplier follow 0.2 + 0.8p^2', () => {
  assert.equal(cooldownProgress(0, 1.6), 0.04);
  assert.equal(cooldownProgress(12, 1.6), 1);
  assert.equal(cooldownProgress(100, 1.6), 1);
  assert.ok(Math.abs(damageMultiplier(12, 1.6) - 1) < 1e-9);
  assert.ok(Math.abs(damageMultiplier(0, 1.6) - (0.2 + 0.8 * 0.04 * 0.04)) < 1e-9);
  assert.ok(damageMultiplier(6, 1.6) > damageMultiplier(2, 1.6));
  assert.ok(Math.abs(damageMultiplier(0, 1.6) - (0.2 + 0.8 * 0.04 * 0.04)) < 1e-9, 'a rushed swing deals ~20%');
  assert.ok(Math.abs(damageMultiplier(0, 4) - 0.208) < 1e-9);
});

test('sharpness, smite and impaling bonuses are applied to the right targets', () => {
  const sharp = makeItem('diamond_sword', { enchants: [{ name: 'sharpness', lvl: 5 }] });
  assert.ok(Math.abs(enchantDamageBonus(sharp, 'player') - 3) < 1e-9);

  const smite = makeItem('iron_sword', { enchants: [{ name: 'smite', lvl: 3 }] });
  assert.equal(enchantDamageBonus(smite, 'undead'), 7.5);
  assert.equal(enchantDamageBonus(smite, 'player'), 0);

  const bane = makeItem('iron_sword', { enchants: [{ name: 'bane_of_arthropods', lvl: 2 }] });
  assert.equal(enchantDamageBonus(bane, 'arthropod'), 5);

  const impaling = makeItem('trident', { enchants: [{ name: 'impaling', lvl: 4 }] });
  assert.equal(enchantDamageBonus(impaling, 'aquatic'), 10);
  assert.equal(enchantDamageBonus(impaling, 'player'), 0);

  const density = makeItem('mace', { enchants: [{ name: 'density', lvl: 4 }] });
  assert.equal(enchantDamageBonus(density, 'player'), 2);
});

test('damage estimates scale with charge and criticals', () => {
  const sword = makeItem('netherite_sword');
  const full = estimateDamage(sword);
  const partial = estimateDamage(sword, { ticksSinceAttack: 0 });
  const crit = estimateDamage(sword, { critical: true });
  assert.equal(full, 8);
  assert.ok(partial < full, 'partial charge must deal less damage');
  assert.ok(Math.abs(partial - 8 * 0.2) < 1e-9 || partial >= 8 * 0.2, 'partial damage uses the cooldown curve');
  assert.equal(crit, 12);
});

test('dps ordering matches vanilla weapon behaviour', () => {
  const sword = makeItem('netherite_sword');
  const axe = makeItem('netherite_axe');
  assert.ok(damagePerSecond(sword) > damagePerSecond(axe), 'sword out-DPSes axe on paper');
  assert.equal(damagePerSecond(axe), 10);
  assert.ok(damagePerSecondWithEnchants(makeItem('netherite_sword', { enchants: [{ name: 'sharpness', lvl: 5 }] })) > damagePerSecond(sword));
});

test('durability fraction reflects remaining durability', () => {
  assert.equal(durabilityFraction(makeItem('diamond_sword')), 1);
  assert.equal(durabilityFraction(makeItem('diamond_sword', { maxDurability: 1561, durabilityUsed: 1561 })), 0);
  assert.ok(Math.abs(durabilityFraction(makeItem('diamond_sword', { maxDurability: 100, durabilityUsed: 90 })) - 0.1) < 1e-9);
});

test('isMeleeWeapon classifies combat items only', () => {
  assert.equal(isMeleeWeapon(makeItem('diamond_sword')), true);
  assert.equal(isMeleeWeapon(makeItem('netherite_axe')), true);
  assert.equal(isMeleeWeapon(makeItem('diamond_pickaxe')), true);
  assert.equal(isMeleeWeapon(makeItem('mace')), true);
  assert.equal(isMeleeWeapon(makeItem('bow')), false);
  assert.equal(isMeleeWeapon(makeItem('shield')), false);
  assert.equal(isMeleeWeapon(null), false);
});

test('unknown items fall back to safe stats instead of throwing', () => {
  const stats = getWeaponStats('modded_banhammer');
  assert.equal(stats.kind, 'other');
  assert.equal(stats.source, 'estimated');
  assert.ok(stats.attackSpeed > 0);
  assert.ok(WEAPON_STATS.netherite_sword);
});

test('WeaponManager picks the highest sustained damage weapon', () => {
  const items = [makeItem('diamond_sword'), makeItem('netherite_axe'), makeItem('iron_sword')];
  const { manager } = managerFor('1.21.4', items);
  const best = manager.getBestMelee();
  assert.equal(best?.item.name, 'diamond_sword');
  const ranked = manager.rankWeapons();
  assert.deepEqual(ranked.map((entry) => entry.item.name), ['diamond_sword', 'netherite_axe', 'iron_sword']);
});

test('WeaponManager prefers an axe when the opponent is shielding', () => {
  const items = [makeItem('netherite_sword'), makeItem('diamond_axe')];
  const { manager } = managerFor('1.21.4', items);
  assert.equal(manager.getBestMelee()?.item.name, 'netherite_sword');
  assert.equal(manager.getBestMelee({ targetBlocking: true })?.item.name, 'diamond_axe');
  assert.equal(manager.shouldBreakShield({ targetBlocking: true }), true);

  // Already holding an axe: no further shield break needed.
  const { manager: withAxe } = managerFor('1.21.4', items, makeItem('diamond_axe'));
  assert.equal(withAxe.shouldBreakShield({ targetBlocking: true }), false);
});

test('WeaponManager never equips an unsupported item for the version', () => {
  const items = [makeItem('netherite_sword'), makeItem('mace'), makeItem('wooden_spear')];
  const legacy = managerFor('1.16.5', items);
  assert.equal(legacy.manager.getBestMelee()?.item.name, 'netherite_sword');
  assert.equal(legacy.manager.isSupportedMelee(makeItem('mace')), false);
  assert.equal(legacy.manager.isSupportedMelee(makeItem('wooden_spear')), false);
  // Copper tools only exist from 1.21.9.
  assert.equal(managerFor('1.21.4', []).manager.isSupportedMelee(makeItem('copper_axe')), false);
  assert.equal(managerFor('1.21.11', []).manager.isSupportedMelee(makeItem('copper_axe')), true);

  const modern = managerFor('1.21.11', items);
  assert.equal(modern.manager.isSupportedMelee(makeItem('mace')), true);
  assert.equal(modern.manager.isSupportedMelee(makeItem('wooden_spear')), true);
});

test('WeaponManager discounts nearly broken weapons', () => {
  const broken = makeItem('netherite_sword', { maxDurability: 2031, durabilityUsed: 2029 });
  const healthy = makeItem('iron_sword');
  const { manager } = managerFor('1.21.4', [broken, healthy]);
  assert.equal(manager.getBestMelee()?.item.name, 'iron_sword');
});

test('WeaponManager applies switch hysteresis and cooldown', async () => {
  const current = makeItem('netherite_sword');
  const slightlyBetter = makeItem('diamond_sword', { enchants: [{ name: 'sharpness', lvl: 2 }] });
  const { manager, inv } = managerFor('1.21.4', [current, slightlyBetter], current, { minScoreGain: 0.2 });
  manager.noteTick(100);

  const equipped = await manager.ensureWeapon({});
  assert.equal(equipped?.name, current.name, 'no switch without a meaningful gain');
  assert.deepEqual(inv.equippedNames, []);

  const better = makeItem('netherite_sword', { enchants: [{ name: 'sharpness', lvl: 5 }] });
  const { manager: manager2, inv: inv2 } = managerFor('1.21.4', [current, better], current);
  manager2.noteTick(200);
  const equipped2 = await manager2.ensureWeapon({});
  assert.equal(equipped2?.name, 'netherite_sword');
  assert.deepEqual(inv2.equippedNames, ['netherite_sword']);
  assert.equal(equipped2?.enchants?.[0].lvl, 5);
});

test('WeaponManager does not switch while the switch cooldown is active', async () => {
  const current = makeItem('iron_sword');
  const better = makeItem('netherite_sword');
  const { manager, inv } = managerFor('1.21.4', [current, better], current);
  manager.noteTick(10);
  await manager.ensureWeapon({});
  manager.noteTick(12);
  await manager.ensureWeapon({});
  assert.ok(inv.equippedNames.length <= 1, 'second call inside the cooldown must not equip again');
});

test('WeaponManager selects ranged weapons that the version supports', () => {
  const items = [makeItem('bow'), makeItem('crossbow'), makeItem('netherite_sword')];
  const modern = managerFor('1.21.4', items);
  assert.equal(modern.manager.getBestRanged()?.name, 'crossbow');

  const legacy = managerFor('1.12.2', [makeItem('bow'), makeItem('crossbow')]);
  assert.equal(legacy.manager.getBestRanged()?.name, 'bow');
});

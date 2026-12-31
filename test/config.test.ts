import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PVP_CONFIG,
  mergeConfig,
  normalizeConfig,
  requiresRestart,
  validateConfig,
} from '../src/combat/config';

test('default config is valid', () => {
  const validation = validateConfig(DEFAULT_PVP_CONFIG);
  assert.equal(validation.valid, true);
  assert.deepEqual(validation.errors, []);
});

test('partial configs are deep merged over defaults', () => {
  const config = normalizeConfig({ combat: { aggression: 0.9 }, performance: { updateInterval: 100 } });
  assert.equal(config.combat.aggression, 0.9);
  assert.equal(config.performance.updateInterval, 100);
  // untouched values keep their defaults
  assert.equal(config.combat.targetSelection, DEFAULT_PVP_CONFIG.combat.targetSelection);
  assert.equal(config.weapons.preferShieldBreaker, DEFAULT_PVP_CONFIG.weapons.preferShieldBreaker);
});

test('merging never mutates the frozen defaults', () => {
  const config = normalizeConfig({ combat: { aggression: 5 } });
  assert.equal(config.combat.aggression, 1);
  assert.equal(DEFAULT_PVP_CONFIG.combat.aggression, 0.65);
  const clone = mergeConfig(DEFAULT_PVP_CONFIG as unknown as Record<string, unknown>);
  (clone.combat as { aggression: number }).aggression = 0.1;
  assert.equal(DEFAULT_PVP_CONFIG.combat.aggression, 0.65);
});

test('out-of-range numbers are clamped', () => {
  const config = normalizeConfig({
    combat: { maxTargetDistance: 1000 },
    performance: { updateInterval: 10, maxTrackedTargets: 0, lineOfSightInterval: 0 },
    defense: { retreatHealth: 50 },
    weapons: { minDurabilityFraction: 4 },
  });
  assert.equal(config.combat.maxTargetDistance, 128);
  assert.equal(config.performance.updateInterval, 50);
  assert.equal(config.performance.maxTrackedTargets, 1);
  assert.equal(config.performance.lineOfSightInterval, 1);
  assert.equal(config.defense.retreatHealth, 20);
  assert.equal(config.weapons.minDurabilityFraction, 0.9);
});

test('structural errors are reported and rejected', () => {
  const wrongType = validateConfig({ combat: { crits: 'yes' } } as never);
  assert.equal(wrongType.valid, false);
  assert.match(wrongType.errors[0].path, /crits/);

  const badStrategy = validateConfig({ combat: { targetSelection: 'strongest' } } as never);
  assert.equal(badStrategy.valid, false);

  const unknownSection = validateConfig({ combatt: {} } as never);
  assert.equal(unknownSection.valid, false);

  assert.throws(() => normalizeConfig({ combat: { crits: 'yes' } } as never), RangeError);
});

test('non-integer values for integer fields are rejected', () => {
  const result = validateConfig({ performance: { maxTrackedTargets: 2.5 } });
  assert.equal(result.valid, false);
  assert.match(result.errors[0].message, /integer/);
});

test('requiresRestart only flags capacity changes', () => {
  const base = normalizeConfig();
  const same = normalizeConfig({ combat: { aggression: 0.1 } });
  const capacity = normalizeConfig({ performance: { maxTrackedTargets: 20 } });
  assert.equal(requiresRestart(base, same), false);
  assert.equal(requiresRestart(base, capacity), true);
});

test('validateConfig tolerates an undefined config', () => {
  const result = validateConfig(undefined);
  assert.equal(result.valid, true);
});

test('normalizeConfig is idempotent', () => {
  const once = normalizeConfig({ combat: { aggression: 2 }, performance: { updateInterval: 70 } });
  const twice = normalizeConfig(once);
  assert.deepEqual(twice, once);
});

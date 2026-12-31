import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FEATURE_MINIMUM_VERSIONS,
  VERIFIED_MAX_PROTOCOL,
  VERIFIED_MAX_VERSION,
  compareVersions,
  describeSupportLevel,
  getVersionProfile,
  isVerifiedVersion,
  parseVersion,
} from '../src/compat/versions';
import {
  HAND_STATE_FLAGS,
  isOffHandActive,
  isUsingItem,
  resolveHandStateLayout,
} from '../src/compat/metadata';
import { CompatibilityManager } from '../src/compat/compatibility';
import { FakeBot, fakeRegistry, makeEntity } from './helpers/fakeBot';
import { Vec3 } from 'vec3';

test('parseVersion ignores pre-release suffixes', () => {
  assert.deepEqual(parseVersion('1.21.4-pre1'), [1, 21, 4]);
  assert.deepEqual(parseVersion('26.4'), [26, 4]);
  assert.deepEqual(parseVersion('26.4.1'), [26, 4, 1]);
  assert.deepEqual(parseVersion(''), []);
  assert.deepEqual(parseVersion(undefined), []);
});

test('compareVersions orders 1.x against the 2026 calendar scheme', () => {
  assert.equal(compareVersions('1.8.8', '1.9'), -1);
  assert.equal(compareVersions('1.20.4', '1.21'), -1);
  assert.equal(compareVersions('1.21.11', '26.1'), -1);
  assert.equal(compareVersions('26.1', '26.4'), -1);
  assert.equal(compareVersions('26.4', '26.4.1'), -1);
  assert.equal(compareVersions('26.4', '26.4'), 0);
  assert.equal(compareVersions('1.21.4', '1.21.4'), 0);
});

test('1.8 has no attack cooldown, no off-hand and no shields', () => {
  const profile = getVersionProfile('1.8.8', 47);
  assert.equal(profile.attackCooldown, false);
  assert.equal(profile.offhand, false);
  assert.equal(profile.features.shields, false);
  assert.equal(profile.features.sweepAttack, false);
  assert.equal(profile.supportLevel, 'full');
});

test('1.21.4 has maces but no spears', () => {
  const profile = getVersionProfile('1.21.4', 769);
  assert.equal(profile.features.mace, true);
  assert.equal(profile.features.copperTools, false);
  assert.equal(profile.features.spears, false);
  assert.equal(profile.features.tridents, true);
  assert.equal(profile.features.crossbows, true);
});

test('1.21.11 and 26.1 expose copper tools and spears', () => {
  for (const version of ['1.21.11', '26.1']) {
    const profile = getVersionProfile(version);
    assert.equal(profile.features.copperTools, true, `${version} copper tools`);
    assert.equal(profile.features.spears, true, `${version} spears`);
    assert.equal(profile.features.mace, true, `${version} mace`);
  }
});

test('feature minimum versions match the verified data', () => {
  assert.equal(FEATURE_MINIMUM_VERSIONS.shields, '1.9');
  assert.equal(FEATURE_MINIMUM_VERSIONS.tridents, '1.13');
  assert.equal(FEATURE_MINIMUM_VERSIONS.crossbows, '1.14');
  assert.equal(FEATURE_MINIMUM_VERSIONS.netherite, '1.16');
  assert.equal(FEATURE_MINIMUM_VERSIONS.mace, '1.20.5');
  assert.equal(FEATURE_MINIMUM_VERSIONS.copperTools, '1.21.9');
  assert.equal(FEATURE_MINIMUM_VERSIONS.spears, '1.21.11');
});

test('versions newer than the installed data are reported as unverified, not broken', () => {
  const profile = getVersionProfile('26.4', 778);
  assert.equal(profile.supportLevel, 'unverified');
  assert.equal(profile.calendarVersioned, true);
  // Capabilities of the 26.x family are still known:
  assert.equal(profile.features.mace, true);
  assert.equal(profile.features.spears, true);
  const message = describeSupportLevel(profile);
  assert.match(message, /26\.4/);
  assert.match(message, new RegExp(VERIFIED_MAX_VERSION.replace(/\./g, '\\.')));
});

test('unknown versions disable version-gated features', () => {
  const profile = getVersionProfile('not-a-version');
  assert.equal(profile.supportLevel, 'unknown');
  assert.equal(profile.features.shields, false);
  assert.equal(isVerifiedVersion('not-a-version'), false);
  assert.equal(VERIFIED_MAX_PROTOCOL, 775);
});

test('hand-state layout prefers the registry metadata keys', () => {
  const keys = ['shared_flags', 'air_supply', 'living_entity_flags'];
  const layout = resolveHandStateLayout({ entitiesByName: { player: { metadataKeys: keys } } }, '1.21.4');
  assert.equal(layout.index, 2);
  assert.equal(layout.kind, 'bitflags');
  assert.equal(layout.source, 'registry');
});

test('hand-state layout falls back to version ranges without metadata keys', () => {
  assert.deepEqual(resolveHandStateLayout(undefined, '1.8.8'), { index: 0, kind: 'legacy-flags', source: 'version-table' });
  assert.equal(resolveHandStateLayout(undefined, '1.12.2').index, 6);
  assert.equal(resolveHandStateLayout(undefined, '1.16.5').index, 7);
  assert.equal(resolveHandStateLayout(undefined, '1.20.4').index, 8);
  assert.equal(resolveHandStateLayout(undefined, '26.1').index, 8);
  assert.equal(resolveHandStateLayout(undefined, '').kind, 'unknown');
});

test('hand-state flags decode hand/off-hand usage', () => {
  const layout = { index: 8, kind: 'bitflags' as const, source: 'registry' as const };
  const both = { metadata: Object.assign(new Array(20).fill(0), { 8: HAND_STATE_FLAGS.handActive | HAND_STATE_FLAGS.offhandActive }) };
  const mainOnly = { metadata: Object.assign(new Array(20).fill(0), { 8: HAND_STATE_FLAGS.handActive }) };
  const idle = { metadata: new Array(20).fill(0) };

  assert.equal(isUsingItem(both, layout), true);
  assert.equal(isOffHandActive(both, layout), true);
  assert.equal(isOffHandActive(mainOnly, layout), false);
  assert.equal(isUsingItem(idle, layout), false);
  assert.equal(isOffHandActive(undefined, layout), false);
});

test('1.8 legacy flags do not report off-hand usage', () => {
  const layout = { index: 0, kind: 'legacy-flags' as const, source: 'registry' as const };
  const entity = { metadata: [0x10] };
  assert.equal(isUsingItem(entity, layout), true);
  assert.equal(isOffHandActive(entity, layout), false);
});

test('CompatibilityManager resolves features and shield blocking for a modern bot', () => {
  const bot = new FakeBot('1.21.4', {
    registry: fakeRegistry('1.21.4', 769, ['shared_flags', 'air_supply', 'living_entity_flags']),
  });
  const compat = new CompatibilityManager(bot as never);
  assert.equal(compat.version, '1.21.4');
  assert.equal(compat.protocol, 769);
  assert.equal(compat.isVerified, true);
  assert.equal(compat.supports('mace'), true);
  assert.equal(compat.supports('spears'), false);
  assert.equal(compat.supports('offhand'), true);

  const metadata = new Array(20).fill(0);
  metadata[2] = HAND_STATE_FLAGS.handActive | HAND_STATE_FLAGS.offhandActive;
  const shieldTarget = makeEntity(7, new Vec3(2, 64, 0), {
    metadata,
    equipment: [null, { name: 'shield' }],
  });
  assert.equal(compat.isBlockingWithShield(shieldTarget as never), true);

  const noShield = makeEntity(8, new Vec3(2, 64, 0), { metadata, equipment: [null, { name: 'sword' }] });
  assert.equal(compat.isBlockingWithShield(noShield as never), false);
});

test('CompatibilityManager reports unverified versions with actionable warnings', () => {
  const bot = new FakeBot('26.4', { registry: fakeRegistry('26.4', 778, ['shared_flags', 'living_entity_flags']) });
  const compat = new CompatibilityManager(bot as never);
  const report = compat.report();
  assert.equal(report.supportLevel, 'unverified');
  assert.equal(report.protocol, 778);
  assert.ok(report.warnings.length >= 2);
  assert.match(report.warnings.join(' '), /26\.1/);

  const logged: string[] = [];
  assert.equal(compat.warnIfUnverified((message) => logged.push(message)), true);
  assert.ok(logged.length >= 2);
  // Only warns once per manager.
  assert.equal(compat.warnIfUnverified((message) => logged.push(message)), false);
});

test('CompatibilityManager handles a bot whose version is not known yet', () => {
  const bot = new FakeBot('', { registry: fakeRegistry('', 0, []) });
  bot.version = '';
  const compat = new CompatibilityManager(bot as never);
  assert.equal(compat.version, '');
  assert.equal(compat.supportLevel, 'unknown');
  assert.equal(compat.supports('shields'), false);
  assert.doesNotThrow(() => compat.report());
  // No crash even when the bot has no supportFeature function at all (pre-handshake).
  const bare = { version: undefined } as never;
  const bareCompat = new CompatibilityManager(bare);
  assert.equal(bareCompat.supportFeature('doesntHaveOffHandSlot'), false);
  assert.equal(bareCompat.isVerified, false);
});

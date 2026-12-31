import test from 'node:test';
import assert from 'node:assert/strict';
import { Vec3 } from 'vec3';
import {
  TargetEntityLike,
  TargetTracker,
  isFacingBot,
  scoreTarget,
  selectTarget,
} from '../src/combat/targetTracker';
import { classifyTarget } from '../src/combat/weaponManager';
import { makeItem } from './helpers/fakeBot';

function entity(id: number, x: number, z: number, options: Partial<TargetEntityLike> = {}): TargetEntityLike {
  return {
    id,
    username: `bot${id}`,
    type: 'player',
    position: { x, y: 64, z },
    health: 20,
    yaw: 0,
    height: 1.8,
    width: 0.6,
    ...options,
  };
}

test('velocity is estimated from position history', () => {
  const tracker = new TargetTracker({ velocitySmoothing: 1 });
  const target = entity(1, 0, 0);
  for (let tick = 0; tick < 6; tick++) {
    target.position = { x: tick * 0.2, y: 64, z: 0 };
    tracker.observe(target, tick);
  }
  const velocity = tracker.getVelocity(1);
  assert.ok(Math.abs(velocity.x - 0.2) < 1e-6, `expected 0.2 blocks/tick, got ${velocity.x}`);
  assert.ok(Math.abs(velocity.z) < 1e-9);
});

test('prediction extrapolates and is damped', () => {
  const tracker = new TargetTracker({ velocitySmoothing: 1 });
  const target = entity(1, 0, 0);
  for (let tick = 0; tick < 6; tick++) {
    target.position = { x: tick * 0.25, y: 64, z: 0 };
    tracker.observe(target, tick);
  }
  const predicted = tracker.predict(1, 4);
  assert.ok(predicted);
  assert.ok(predicted!.x > 1.25, 'prediction moves past the last position');
  assert.ok(predicted!.x < 1.25 + 0.25 * 4, 'damping keeps the prediction below the raw extrapolation');
  assert.equal(tracker.predict(99, 4), null);
});

test('tracked entities are bounded by maxTrackedTargets', () => {
  const tracker = new TargetTracker({ maxTrackedTargets: 3 });
  for (let id = 1; id <= 10; id++) {
    tracker.observe(entity(id, id, 0), id);
  }
  assert.equal(tracker.size, 3);
  // the most recently seen entities survive
  assert.equal(tracker.get(10) !== undefined, true);
  assert.equal(tracker.get(1), undefined);
});

test('stale entities are pruned', () => {
  const tracker = new TargetTracker({ staleTicks: 20 });
  tracker.observe(entity(1, 1, 0), 0);
  tracker.observe(entity(2, 2, 0), 40);
  tracker.prune(45);
  assert.equal(tracker.size, 1);
  assert.equal(tracker.get(1), undefined);
  assert.ok(tracker.get(2));
});

test('visibility is cached per target', () => {
  const tracker = new TargetTracker();
  tracker.observe(entity(1, 1, 0), 0);
  assert.equal(tracker.isVisible(1), false);
  tracker.setVisible(1, true, 0);
  assert.equal(tracker.isVisible(1), true);
  tracker.forget(1);
  assert.equal(tracker.get(1), undefined);
});

test('nearest strategy picks the closest player', () => {
  const candidates = [entity(1, 10, 0), entity(2, 2, 0), entity(3, 20, 0)];
  const best = selectTarget(candidates, {
    botPosition: { x: 0, y: 64, z: 0 },
    botHealth: 20,
    strategy: 'nearest',
    maxDistance: 24,
    aggression: 0.6,
  });
  assert.equal(best?.entity.id, 2);
});

test('lowest_health strategy finishes weak targets', () => {
  const candidates = [entity(1, 3, 0, { health: 20 }), entity(2, 6, 0, { health: 3 })];
  const best = selectTarget(candidates, {
    botPosition: { x: 0, y: 64, z: 0 },
    botHealth: 20,
    strategy: 'lowest_health',
    maxDistance: 24,
    aggression: 0.6,
  });
  assert.equal(best?.entity.id, 2);
});

test('threat strategy prioritises dangerous armed opponents', () => {
  const dangerous = entity(1, 8, 0, { heldItem: makeItem('netherite_axe'), name: 'dangerous' });
  const harmless = entity(2, 2, 0, { heldItem: null });
  const best = selectTarget([harmless, dangerous], {
    botPosition: { x: 0, y: 64, z: 0 },
    botHealth: 20,
    strategy: 'threat',
    maxDistance: 24,
    aggression: 0.6,
  });
  assert.equal(best?.entity.id, 1);
});

test('adaptive strategy weighs finishability and danger', () => {
  const weakNearby = entity(1, 3, 0, { health: 2 });
  const strongFar = entity(2, 12, 0, { health: 20, heldItem: makeItem('netherite_sword') });
  const aggressive = selectTarget([weakNearby, strongFar], {
    botPosition: { x: 0, y: 64, z: 0 },
    botHealth: 20,
    strategy: 'adaptive',
    maxDistance: 24,
    aggression: 0.9,
  });
  assert.equal(aggressive?.entity.id, 1, 'aggressive bots finish weak targets');

  const defensive = selectTarget([weakNearby, strongFar], {
    botPosition: { x: 0, y: 64, z: 0 },
    botHealth: 4,
    strategy: 'adaptive',
    maxDistance: 24,
    aggression: 0,
  });
  assert.ok(defensive);
});

test('targets outside maxDistance are ignored', () => {
  const far = entity(1, 100, 0);
  const score = scoreTarget(far, {
    botPosition: { x: 0, y: 64, z: 0 },
    botHealth: 20,
    strategy: 'nearest',
    maxDistance: 24,
    aggression: 0.5,
  });
  assert.equal(score, -Infinity);
  assert.equal(
    selectTarget([far], {
      botPosition: { x: 0, y: 64, z: 0 },
      botHealth: 20,
      strategy: 'nearest',
      maxDistance: 24,
      aggression: 0.5,
    }),
    null
  );
});

test('mobs are ignored unless playersOnly is false', () => {
  const zombie = { ...entity(1, 2, 0), type: 'mob', username: undefined, name: 'zombie' } as TargetEntityLike;
  const options = {
    botPosition: { x: 0, y: 64, z: 0 },
    botHealth: 20,
    strategy: 'nearest' as const,
    maxDistance: 24,
    aggression: 0.5,
  };
  assert.equal(selectTarget([zombie], options), null);
  assert.equal(selectTarget([zombie], { ...options, playersOnly: false })?.entity.id, 1);
});

test('isFacingBot detects whether an opponent is looking at the bot', () => {
  const botPosition = { x: 0, y: 64, z: 0 };
  const looking = entity(1, 2, 0, { yaw: Math.atan2(-(0 - 2), -(0 - 0)) });
  assert.equal(isFacingBot(looking, botPosition), true);
  const lookingAway = entity(1, 2, 0, { yaw: Math.atan2(-(0 - 2), -(0 - 0)) + Math.PI });
  assert.equal(isFacingBot(lookingAway, botPosition), false);
  assert.equal(isFacingBot(entity(1, 2, 0, { yaw: undefined }), botPosition), false);
});

test('classifyTarget maps mobs for enchant valuation', () => {
  assert.equal(classifyTarget('zombie'), 'undead');
  assert.equal(classifyTarget('skeleton'), 'undead');
  assert.equal(classifyTarget('spider'), 'arthropod');
  assert.equal(classifyTarget('guardian'), 'aquatic');
  assert.equal(classifyTarget('player'), 'player');
  assert.equal(classifyTarget('cow'), 'other');
  assert.equal(classifyTarget(undefined), 'other');
});

test('tracker handles entities with Vec3 positions', () => {
  const tracker = new TargetTracker();
  const target = entity(1, 0, 0);
  target.position = new Vec3(1, 64, 1);
  const tracked = tracker.observe(target, 0);
  assert.equal(tracked.id, 1);
  assert.deepEqual(tracker.ids(), [1]);
  tracker.clear();
  assert.equal(tracker.size, 0);
});

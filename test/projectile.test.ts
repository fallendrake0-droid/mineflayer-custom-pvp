import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ballisticPitch,
  bowLaunchSpeed,
  bowPower,
  directionFromYawPitch,
  getProjectilePhysics,
  hasProjectilePhysics,
  predictEntityPosition,
  simulateShot,
  solveIntercept,
  solveShot,
  yawTo,
  TargetBox,
  Vec3Like,
} from '../src/combat/projectile';

const eye: Vec3Like = { x: 0, y: 65, z: 0 };
const target = (x: number, z: number, y = 64): TargetBox => ({ position: { x, y, z }, height: 1.8, width: 0.6 });

test('projectile physics come from the shared trajectories table', () => {
  const bow = getProjectilePhysics('bow');
  assert.equal(bow.speed, 3);
  assert.equal(bow.gravity, 0.05);
  assert.ok(Math.abs(bow.drag - 0.99) < 1e-9);
  assert.equal(getProjectilePhysics('crossbow').speed, 3.15);
  assert.equal(getProjectilePhysics('trident').speed, 2.5);
  assert.equal(getProjectilePhysics('crossbow_firework').gravity, 0);
  assert.equal(hasProjectilePhysics('bow'), true);
  assert.equal(hasProjectilePhysics('netherite_sword'), false);
  // Unknown keys degrade to bow physics rather than throwing.
  assert.deepEqual(getProjectilePhysics('unknown_launcher'), getProjectilePhysics('bow'));
});

test('bow draw power follows the vanilla curve', () => {
  assert.equal(bowPower(0), 0);
  assert.ok(Math.abs(bowPower(10) - (0.25 + 1) / 3) < 1e-9);
  assert.equal(bowPower(20), 1);
  assert.equal(bowPower(40), 1);
  assert.equal(bowLaunchSpeed(20), 3);
  assert.ok(Math.abs(bowLaunchSpeed(10) - 3 * ((0.25 + 1) / 3)) < 1e-9);
});

test('yaw and direction helpers agree with mineflayer conventions', () => {
  const direction = directionFromYawPitch(0, 0);
  assert.ok(Math.abs(direction.z + 1) < 1e-9, 'yaw 0 looks toward -z');
  assert.ok(Math.abs(direction.y) < 1e-9);
  const up = directionFromYawPitch(0, Math.PI / 4);
  assert.ok(up.y > 0, 'positive pitch looks up');

  const east: Vec3Like = { x: 5, y: 65, z: 0 };
  const yaw = yawTo(eye, east);
  const dir = directionFromYawPitch(yaw, 0);
  assert.ok(dir.x > 0.99, `expected +x direction, got ${JSON.stringify(dir)}`);
});

test('simulation applies gravity and drag per tick', () => {
  const physics = { speed: 3, gravity: 0.05, drag: 0.99, eyeHeight: 1.62 };
  const flat = simulateShot(eye, { x: 0, y: 0, z: -3 }, physics, null, 20, 0.3);
  assert.equal(flat.hitTick, null);
  // Gravity accumulates: after 20 ticks the drop is ~0.05 * (20^2 / 2) minus drag.
  const drop = eye.y - flat.position.y;
  assert.ok(drop > 8 && drop < 11, `drop was ${drop}`);
  assert.ok(flat.position.z < -20, 'travelled forward');
});

test('simulateShot detects entering the target box', () => {
  const physics = { speed: 3, gravity: 0, drag: 1, eyeHeight: 1.62 };
  const straight = simulateShot(eye, { x: 0, y: 0, z: -3 }, physics, target(0, -12, 65 - 1.62), 60);
  assert.ok(straight.hitTick !== null && straight.hitTick > 0);
  assert.ok(straight.hitPosition);
});

test('solveShot finds a ballistic arc that lands in the hitbox', () => {
  const physics = getProjectilePhysics('bow');
  const box = target(18, 0);
  const solution = solveShot(eye, box, physics);
  assert.ok(solution, 'expected a solution for a target 18 blocks away');
  assert.ok(solution!.pitch > 0, 'must aim upward to compensate for gravity');
  assert.ok(solution!.ticks > 0 && solution!.ticks < 120);

  // Re-simulate the returned angles and confirm the projectile really enters the box.
  const dir = directionFromYawPitch(solution!.yaw, solution!.pitch);
  const sim = simulateShot(
    eye,
    { x: dir.x * physics.speed, y: dir.y * physics.speed, z: dir.z * physics.speed },
    physics,
    box,
    120
  );
  assert.equal(sim.hitTick, solution!.ticks);
});

test('solveShot returns null when the target is out of range', () => {
  const physics = getProjectilePhysics('bow');
  const far = target(200, 0);
  assert.equal(solveShot(eye, far, physics), null);
});

test('solveShot hits targets at different heights', () => {
  const physics = getProjectilePhysics('crossbow');
  for (const dy of [-6, -2, 0, 3, 8]) {
    const box = { position: { x: 0, y: eye.y - 1.62 + dy, z: -14 }, height: 1.8, width: 0.6 };
    const solution = solveShot(eye, box, physics);
    assert.ok(solution, `expected a solution for dy=${dy}`);
  }
});

test('solveIntercept leads a moving target', () => {
  const physics = getProjectilePhysics('bow');
  const box = target(20, 0);
  const velocity: Vec3Like = { x: 0, y: 0, z: -0.25 }; // strafing across the line of fire
  const lead = solveIntercept(eye, box, velocity, physics);
  const straight = solveShot(eye, box, physics);
  assert.ok(lead && straight);
  assert.ok(lead!.ticks >= straight!.ticks, 'leading a moving target takes at least as long');

  const predicted = predictEntityPosition(box.position, velocity, lead!.ticks);
  const dir = directionFromYawPitch(lead!.yaw, lead!.pitch);
  const sim = simulateShot(
    eye,
    { x: dir.x * physics.speed, y: dir.y * physics.speed, z: dir.z * physics.speed },
    { ...physics },
    { ...box, position: predicted },
    lead!.ticks + 20,
    0.9
  );
  assert.equal(sim.hitTick !== null, true, 'the lead shot should land where the target will be');
});

test('prediction decays velocity like an entity', () => {
  const start = { x: 0, y: 64, z: 0 };
  const velocity = { x: 0.3, y: 0, z: 0 };
  const near = predictEntityPosition(start, velocity, 4);
  const far = predictEntityPosition(start, velocity, 8);
  assert.ok(near.x > 0 && far.x > near.x);
  assert.ok(far.x < 0.3 * 8, 'damping must reduce total travel');
  assert.deepEqual(predictEntityPosition(start, velocity, 0), start);
});

test('ballistic pitch is null for unreachable targets', () => {
  assert.equal(ballisticPitch(eye, { x: 200, y: 65, z: 0 }, 3, 0.05), null);
  assert.ok(ballisticPitch(eye, { x: 10, y: 65, z: 0 }, 3, 0.05) !== null);
});

test('solving never mutates its inputs', () => {
  const box = target(12, 0);
  const speed: Vec3Like = { x: 0.1, y: 0, z: 0.1 };
  const boxSnapshot = JSON.parse(JSON.stringify(box));
  const velocitySnapshot = { ...speed };
  solveIntercept(eye, box, speed, getProjectilePhysics('bow'));
  assert.deepEqual(box, boxSnapshot);
  assert.deepEqual(speed, velocitySnapshot);
});

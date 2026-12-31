import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_PLAN,
  INITIAL_MOVEMENT_STATE,
  MovementInput,
  MovementState,
  applyPlan,
  blindSide,
  mulberry32,
  planDiff,
  planMovement,
  resetControls,
} from '../src/combat/movement';

function input(overrides: Partial<MovementInput> = {}): MovementInput {
  return {
    botPosition: { x: 0, y: 64, z: 0 },
    botYaw: 0,
    onGround: true,
    reach: 2.5,
    attackRange: 3,
    tooCloseRange: 2.2,
    target: { position: { x: 0, y: 64, z: -2.5 }, yaw: 0 },
    adaptive: true,
    strafeEnabled: true,
    aggression: 0.6,
    hasHeadroom: true,
    safeToAdvance: true,
    critWindowReady: false,
    tick: 1,
    seed: 42,
    ...overrides,
  };
}

const state = (): MovementState => ({ ...INITIAL_MOVEMENT_STATE });

test('out of range the bot closes the gap and sprints', () => {
  const { plan } = planMovement(input({ reach: 6 }), state());
  assert.equal(plan.forward, true);
  assert.equal(plan.sprint, true);
});

test('inside the ring the bot holds range without sprinting', () => {
  const { plan } = planMovement(input({ reach: 2.9 }), state());
  assert.equal(plan.back, false);
});

test('too close the bot backs off unless hyper-aggressive', () => {
  const passive = planMovement(input({ reach: 1.2, aggression: 0.5 }), state());
  assert.equal(passive.plan.back, true);
  const aggressive = planMovement(input({ reach: 1.2, aggression: 0.95 }), state());
  assert.equal(aggressive.plan.back, false);
});

test('strafe directions change over time and are deterministic per seed', () => {
  let current = state();
  const directions: Array<'left' | 'right' | undefined> = [];
  for (let tick = 1; tick <= 40; tick++) {
    const result = planMovement(input({ tick, seed: 7 }), current);
    current = result.state;
    directions.push(result.state.strafeDir);
    assert.ok(result.plan.left || result.plan.right, 'should strafe every tick in range');
  }
  const unique = new Set(directions);
  assert.equal(unique.size, 2, 'the bot must not strafe in a single direction forever');

  // Same seed + same sequence reproduces exactly.
  let replay = state();
  const replayDirections: Array<'left' | 'right' | undefined> = [];
  for (let tick = 1; tick <= 40; tick++) {
    replay = planMovement(input({ tick, seed: 7 }), replay).state;
    replayDirections.push(replay.strafeDir);
  }
  assert.deepEqual(replayDirections, directions);
});

test('strafing is disabled by config', () => {
  const { plan } = planMovement(input({ strafeEnabled: false }), state());
  assert.equal(plan.left, false);
  assert.equal(plan.right, false);
});

test('ledge protection blocks advancing', () => {
  const { plan } = planMovement(input({ reach: 8, safeToAdvance: false }), state());
  assert.equal(plan.forward, false);
});

test('jumping requires headroom and a ready crit window', () => {
  const noWindow = planMovement(input({ critWindowReady: false }), state());
  assert.equal(noWindow.plan.jump, false);

  const noRoom = planMovement(input({ critWindowReady: true, hasHeadroom: false }), state());
  assert.equal(noRoom.plan.jump, false);

  const ready = planMovement(input({ critWindowReady: true }), state());
  assert.equal(ready.plan.jump, true);

  const airborne = planMovement(input({ critWindowReady: true, onGround: false }), state());
  assert.equal(airborne.plan.jump, false);
});

test('blind side follows the target yaw', () => {
  const target = { position: { x: 0, y: 64, z: 0 }, yaw: 0 };
  // Target looks toward -z; a bot standing at +x keeps circling with its own "left" strafe
  // key, which swings it further around the target's off-hand flank.
  assert.equal(blindSide({ x: 1, z: 0 }, target), 'left');
  assert.equal(blindSide({ x: -1, z: 0 }, target), 'right');
  assert.equal(blindSide({ x: 1, z: 0 }, { position: { x: 0, y: 64, z: 0 } }), undefined);
  assert.equal(blindSide({ x: 1, z: 0 }, null), undefined);
});

test('planDiff reports only changes and applyPlan writes only those', () => {
  const previous = { ...EMPTY_PLAN, forward: true };
  const next = { ...EMPTY_PLAN, forward: true, left: true };
  const diff = planDiff(previous, next);
  assert.deepEqual(diff, { left: true });

  const calls: Array<[string, boolean]> = [];
  const bot = { setControlState: (control: string, value: boolean) => calls.push([control, value]) };
  const written = applyPlan(bot, next, previous);
  assert.deepEqual(written, { left: true });
  assert.deepEqual(calls, [['left', true]]);
});

test('resetControls releases every movement key', () => {
  const calls: Array<[string, boolean]> = [];
  resetControls({ setControlState: (control: string, value: boolean) => calls.push([control, value]) });
  assert.deepEqual(
    calls.map(([control]) => control).sort(),
    ['back', 'forward', 'jump', 'left', 'right', 'sneak', 'sprint']
  );
  assert.ok(calls.every(([, value]) => value === false));
});

test('mulberry32 is deterministic and bounded', () => {
  const a = mulberry32(1);
  const b = mulberry32(1);
  for (let i = 0; i < 5; i++) {
    const value = a();
    assert.equal(value, b());
    assert.ok(value >= 0 && value < 1);
  }
});

test('forward and back are never requested together', () => {
  for (const reach of [0.5, 1, 2, 3, 5, 10]) {
    const { plan } = planMovement(input({ reach }), state());
    assert.equal(plan.forward && plan.back, false, `reach=${reach}`);
  }
});

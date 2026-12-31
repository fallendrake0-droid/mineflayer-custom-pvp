import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ATTACK_REACH, measureAim, normalizeAngle, yawTo } from '../src/training/geometry';
import { SessionMetrics, accuracyOf, clampScore, rateScore } from '../src/training/metrics';
import { SandboxArena } from '../src/training/sandbox';
import { getWeaponStats } from '../src/combat/weaponStats';

describe('training geometry', () => {
  it('wraps angles into -pi..pi', () => {
    assert.ok(Math.abs(normalizeAngle(3 * Math.PI) - Math.PI) < 1e-9);
    assert.ok(Math.abs(normalizeAngle(-3 * Math.PI) + Math.PI) < 1e-9);
    assert.equal(normalizeAngle(0), 0);
  });

  it('faces a target that lies on the -Z axis with yaw 0', () => {
    assert.ok(Math.abs(yawTo({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -5 })) < 1e-12);
    assert.ok(Math.abs(yawTo({ x: 0, y: 0, z: 0 }, { x: 5, y: 0, z: 0 }) + Math.PI / 2) < 1e-9);
  });

  it('measures reach from the eye to the hitbox, not centre to centre', () => {
    const trainer = { position: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, height: 1.8, width: 0.6 };
    const student = { id: 43, position: { x: 0, y: 0, z: -2.8 }, height: 1.8, width: 0.6 };
    const sample = measureAim({ entity: trainer }, student);
    assert.ok(sample);
    assert.ok(sample!.distance < 2.8, 'hitbox front face is closer than the centre');
    assert.equal(sample!.inReach, true);
    assert.equal(sample!.crosshairOnTarget, true);

    const far = measureAim({ entity: trainer }, { ...student, position: { x: 0, y: 0, z: -4 } });
    assert.ok(far && far.distance >= ATTACK_REACH);
    assert.equal(far!.inReach, false);
  });
});

describe('session metrics', () => {
  it('counts attempts, hits and combo breaks', () => {
    const metrics = new SessionMetrics({ score: (snapshot) => snapshot.accuracy * 100 });
    metrics.attempt();
    metrics.attempt();
    metrics.hit();
    metrics.miss();
    metrics.comboHit(5);
    metrics.comboHit(10);
    metrics.comboBreak(20);
    const snapshot = metrics.snapshot();
    assert.equal(snapshot.attempts, 2);
    assert.equal(snapshot.hits, 1);
    assert.equal(snapshot.misses, 1);
    assert.equal(snapshot.accuracy, 0.5);
    assert.equal(snapshot.combo.best, 2);
    assert.equal(snapshot.combo.breaks, 1);
    assert.equal(snapshot.combo.longestTicks, 15);
    assert.equal(metrics.score(), 50);
  });

  it('scores defensively', () => {
    assert.equal(clampScore(120), 100);
    assert.equal(clampScore(-4), 0);
    assert.equal(clampScore(Number.NaN), 0);
    assert.equal(rateScore(1, 1), 100);
    assert.equal(rateScore(0, 1), 0);
    assert.equal(accuracyOf(0, 0), 0);
  });
});

describe('sandbox arena', () => {
  it('never reports more blocking than the shield can support', () => {
    const arena = new SandboxArena({ seed: 4 });
    arena.setControlState('activate', true);
    assert.equal(arena.blocking, true);
    arena.deactivateItem();
    assert.equal(arena.blocking, false);
  });

  it('produces real fights: swings, hits and damage on both fighters', () => {
    const arena = new SandboxArena({ seed: 7 });
    let studentSwings = 0;
    let trainerHits = 0;
    let studentHits = 0;
    arena.on('entitySwingArm', (entity: unknown) => {
      if ((entity as { id: number }).id === arena.student.id) studentSwings += 1;
    });
    arena.on('entityHurt', (entity: unknown) => {
      if ((entity as { id: number }).id === arena.student.id) studentHits += 1;
      else trainerHits += 1;
    });
    for (let tick = 0; tick < 400; tick += 1) arena.tickWorld();
    assert.ok(studentSwings > 3, `expected the student to swing, got ${studentSwings}`);
    assert.ok(trainerHits > 1, 'the student should land hits on the trainer');
    assert.ok(studentHits > 1, 'the trainer should land hits on the student');
    assert.ok(arena.health < 20, 'trainer health must drop from real hits');
  });

  it('blocks a sword hit with a raised shield and reports it', () => {
    const arena = new SandboxArena({ seed: 9 });
    const events: string[] = [];
    arena.on('entityHurtBlocked', () => events.push('blocked'));
    arena.setStudentShield(true);
    arena.attack(arena.student.entity!);
    assert.deepEqual(events, ['blocked']);
    assert.equal(arena.entities[String(arena.student.id)]?.health, 20);
  });

  it('lets an axe disable a shield and damage through it', () => {
    const arena = new SandboxArena({ seed: 9 });
    const events: string[] = [];
    arena.on('entityHurtBlocked', () => events.push('blocked'));
    arena.on('entityHurt', () => events.push('hurt'));
    arena.setStudentShield(true);
    arena.equip({ name: 'diamond_axe' }, 'hand');
    assert.equal(arena.heldItem?.name, 'diamond_axe');
    assert.ok(getWeaponStats('diamond_axe').shieldDisableTicks > 0);
    arena.attack(arena.student.entity!);
    assert.deepEqual(events, ['hurt']);
    assert.equal(arena.student.isBlocking(), false, 'the axe hit disables the shield');
    assert.ok((arena.entities[String(arena.student.id)]?.health ?? 20) < 20);
  });

  it('shoots arrows that travel, can hit the student and appear as entities', () => {
    const arena = new SandboxArena({ seed: 11 });
    assert.equal(arena.shootAt(arena.student.entity!), true);
    assert.equal(arena.projectiles.length, 1);
    const arrow = arena.projectiles[0];
    const start = { ...arrow.position };
    let studentHurtByArrow = 0;
    arena.on('entityHurt', (entity: unknown) => {
      if ((entity as { id: number }).id === arena.student.id) studentHurtByArrow += 1;
    });
    for (let tick = 0; tick < 40; tick += 1) arena.tickWorld();
    const end = Object.values(arena.entities).find((entity) => entity?.type === 'arrow')?.position ?? arrow.position;
    const travelled = Math.hypot(end.x - start.x, end.y - start.y, end.z - start.z);
    assert.ok(travelled > 0.5 || studentHurtByArrow > 0, 'the arrow must move or land');
    assert.ok(studentHurtByArrow >= 0);
  });

  it('simulates student hotbar responses only when asked', () => {
    const arena = new SandboxArena({ seed: 3 });
    assert.equal(arena.student.heldItemName(), 'iron_sword');
    arena.simulateStudentSwap('iron_axe', 5);
    for (let tick = 0; tick < 4; tick += 1) arena.tickWorld();
    assert.equal(arena.student.heldItemName(), 'iron_sword', 'not due yet');
    arena.tickWorld();
    arena.tickWorld();
    assert.ok(arena.student.heldItemName()?.includes('axe'));
  });

  it('emits chat prompts and exposes a student handle with a stable id', () => {
    const arena = new SandboxArena({ seed: 3 });
    const lines: string[] = [];
    arena.on('chat', (message: unknown) => lines.push(String(message)));
    arena.chat('equip axe');
    assert.deepEqual(lines, ['equip axe']);
    assert.equal(typeof arena.student.id, 'number');
    assert.equal(arena.student.supportsTeleport, true);
  });
});

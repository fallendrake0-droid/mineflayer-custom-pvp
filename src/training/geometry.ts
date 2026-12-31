import { segmentBoxIntersection } from '../combat/projectile';
import { TrainableBot, TrainableEntity, Vec3Like } from './types';

/** Vanilla survival attack reach, measured from the eye to the target hitbox. */
export const ATTACK_REACH = 3;

/** Eye height used when an entity does not expose one (players are 1.62 tall at the eyes). */
export const DEFAULT_EYE_HEIGHT = 1.62;

export function vec(x: number, y: number, z: number): Vec3Like {
  return { x, y, z };
}

export function add(a: Vec3Like, b: Vec3Like): Vec3Like {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function sub(a: Vec3Like, b: Vec3Like): Vec3Like {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function scale(a: Vec3Like, factor: number): Vec3Like {
  return { x: a.x * factor, y: a.y * factor, z: a.z * factor };
}

export function dot(a: Vec3Like, b: Vec3Like): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function length(a: Vec3Like): number {
  return Math.sqrt(dot(a, a));
}

export function distance(a: Vec3Like, b: Vec3Like): number {
  return length(sub(a, b));
}

export function normalize(a: Vec3Like): Vec3Like {
  const len = length(a);
  if (len < 1e-9) return { x: 0, y: 0, z: 0 };
  return { x: a.x / len, y: a.y / len, z: a.z / len };
}

/**
 * Minecraft view direction for a yaw/pitch pair (mineflayer convention).
 * `pitch > 0` looks up; yaw 0 looks towards -z.
 */
export function lookDirection(yaw: number, pitch: number): Vec3Like {
  const cosPitch = Math.cos(pitch);
  return {
    x: -Math.sin(yaw) * cosPitch,
    y: Math.sin(pitch),
    z: -Math.cos(yaw) * cosPitch,
  };
}

/** Yaw that points from `from` to `to` (mineflayer convention). */
export function yawTo(from: Vec3Like, to: Vec3Like): number {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  return Math.atan2(-dx, -dz);
}

/** Pitch that points from `from` to `to` (positive = up). */
export function pitchTo(from: Vec3Like, to: Vec3Like): number {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const horizontal = Math.sqrt(dx * dx + dz * dz);
  return Math.atan2(dy, horizontal);
}

export function angleBetweenDeg(a: Vec3Like, b: Vec3Like): number {
  const na = normalize(a);
  const nb = normalize(b);
  const cos = Math.min(1, Math.max(-1, dot(na, nb)));
  return (Math.acos(cos) * 180) / Math.PI;
}

export function eyePosition(entity: {
  position: Vec3Like;
  height?: number;
  eyeHeight?: number;
}): Vec3Like {
  const eye = entity.eyeHeight ?? (entity.height ? entity.height * 0.9 : DEFAULT_EYE_HEIGHT);
  return { x: entity.position.x, y: entity.position.y + eye, z: entity.position.z };
}

export function entityEye(entity: TrainableEntity): Vec3Like {
  return eyePosition(entity as { position: Vec3Like; height?: number; eyeHeight?: number });
}

export interface BoxLike {
  position: Vec3Like;
  height: number;
  width: number;
}

export function entityBox(entity: TrainableEntity): BoxLike {
  return {
    position: entity.position,
    height: entity.height ?? 1.8,
    width: entity.width ?? 0.6,
  };
}

/** Distance from a point to the closest point of an entity's hitbox (0 when inside). */
export function distanceToEntity(point: Vec3Like, box: BoxLike): number {
  const half = box.width / 2;
  const clampedX = Math.min(box.position.x + half, Math.max(box.position.x - half, point.x));
  const clampedY = Math.min(box.position.y + box.height, Math.max(box.position.y, point.y));
  const clampedZ = Math.min(box.position.z + half, Math.max(box.position.z - half, point.z));
  return Math.sqrt(
    (point.x - clampedX) ** 2 + (point.y - clampedY) ** 2 + (point.z - clampedZ) ** 2
  );
}

export function boxCenter(box: BoxLike): Vec3Like {
  return {
    x: box.position.x,
    y: box.position.y + box.height / 2,
    z: box.position.z,
  };
}

/** Intersection of a ray with an entity hitbox, in blocks from the origin (Infinity if missed). */
export function rayBoxDistance(origin: Vec3Like, direction: Vec3Like, box: BoxLike, maxDistance = 64): number {
  const end = add(origin, scale(normalize(direction), maxDistance));
  const hit = segmentBoxIntersection(origin, end, box, 0);
  if (!hit) return Number.POSITIVE_INFINITY;
  return distance(origin, hit);
}

export interface AimSample {
  distance: number;
  inReach: boolean;
  inTheirReach: boolean;
  crosshairOnTarget: boolean;
  aimErrorDeg: number;
  /** Angle from the bot's view to the target centre, signed yaw difference (radians). */
  yawDelta: number;
}

/**
 * Measure how well the bot is aiming at a target.
 *
 * Reach is computed from the eye to the closest point of the target hitbox, which is what
 * vanilla uses for attacks (not foot-to-foot distance).
 */
export interface AimSource {
  position: Vec3Like;
  yaw?: number;
  pitch?: number;
  height?: number;
}

export function measureAim(
  bot: { entity?: AimSource | TrainableBot['entity'] },
  target: TrainableEntity,
  options: { reach?: number; toleranceDeg?: number } = {}
): AimSample | null {
  const self = bot.entity as AimSource | undefined;
  if (!self) return null;
  const eye = eyePosition(self as { position: Vec3Like; height?: number });
  const box = entityBox(target);
  const distanceToBox = distanceToEntity(eye, box);
  const centre = boxCenter(box);
  const view = lookDirection(self.yaw ?? 0, self.pitch ?? 0);
  const toCentre = sub(centre, eye);
  const aimErrorDeg = angleBetweenDeg(view, toCentre);
  const rayLength = rayBoxDistance(eye, view, box, 64);
  const tolerance = options.toleranceDeg ?? 0;
  const crosshairOnTarget = Number.isFinite(rayLength) || aimErrorDeg <= tolerance;
  const reach = options.reach ?? ATTACK_REACH;
  const targetReach = (target as { reach?: number }).reach ?? reach;
  return {
    distance: distanceToBox,
    inReach: distanceToBox <= reach,
    inTheirReach: distanceToBox <= targetReach,
    crosshairOnTarget,
    aimErrorDeg,
    yawDelta: normalizeAngle(yawTo(eye, centre) - (self.yaw ?? 0)),
  };
}

/** Wrap an angle into [-π, π]. */
export function normalizeAngle(angle: number): number {
  let value = angle;
  while (value > Math.PI) value -= Math.PI * 2;
  while (value < -Math.PI) value += Math.PI * 2;
  return value;
}

/**
 * Apply an aim error of `errorRadians` to a yaw/pitch pair.
 *
 * Training opponents use this so they miss like a human instead of snapping perfectly:
 * the error is applied to yaw and pitch independently.
 */
export function applyAimError(yaw: number, pitch: number, errorRadians: number, random: () => number): { yaw: number; pitch: number } {
  const yawOffset = (random() * 2 - 1) * errorRadians;
  const pitchOffset = (random() * 2 - 1) * errorRadians * 0.6;
  return {
    yaw: normalizeAngle(yaw + yawOffset),
    pitch: Math.max(-Math.PI / 2, Math.min(Math.PI / 2, pitch + pitchOffset)),
  };
}

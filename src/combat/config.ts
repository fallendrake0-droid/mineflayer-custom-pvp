/**
 * Strongly typed, validated configuration for the PvP facade.
 *
 * The legacy `bot.swordpvp.options` object is still supported; this config drives the
 * newer controller layer (weapon selection, targeting, movement, defence, performance).
 */

export type TargetSelectionStrategy = 'nearest' | 'threat' | 'lowest_health' | 'adaptive';

export interface CombatConfig {
  /** Master switch: when false the controller does not drive the bot. */
  enabled: boolean;
  /** Adapt strafing/approach using target behaviour instead of a fixed pattern. */
  adaptiveMovement: boolean;
  /** Lead moving targets when aiming projectiles and following. */
  predictiveTargeting: boolean;
  /** Automatically pick and equip the best weapon. */
  weaponSwitching: boolean;
  /** Allow retreating, eating and shield usage. */
  defensiveBehavior: boolean;
  /** How the primary target is chosen. */
  targetSelection: TargetSelectionStrategy;
  /** Ignore entities farther than this (blocks). */
  maxTargetDistance: number;
  /** 0 = passive (hold range), 1 = relentlessly aggressive. */
  aggression: number;
  /** Attempt critical hits. */
  crits: boolean;
  /** Strafe while in melee range. */
  strafe: boolean;
}

export interface PerformanceConfig {
  /** Combat decision interval in milliseconds (rounded to whole ticks). 50 = every tick. */
  updateInterval: number;
  /** Hard cap on simultaneously tracked entities. */
  maxTrackedTargets: number;
  /** Ticks between line-of-sight raycasts per target. */
  lineOfSightInterval: number;
  /** Ticks between projectile aim recalculations. */
  projectilePlanningInterval: number;
  /** Upper bound on pathfinder goal updates per second. */
  maxPathfinderCallsPerSecond: number;
}

export interface WeaponsConfig {
  /** Allow the weapon manager to switch items. */
  autoSwitch: boolean;
  /** Prefer axes when the opponent blocks with a shield. */
  preferShieldBreaker: boolean;
  /** Weapons below this remaining durability fraction are treated as nearly broken. */
  minDurabilityFraction: number;
  /** Switch to ranged combat beyond this distance when a bow/crossbow is available. */
  rangedDistance: number;
  /** Minimum ticks between weapon switches. */
  switchCooldownTicks: number;
}

export interface DefensiveConfig {
  enabled: boolean;
  /** Retreat when health (half-hearts, 0-20) drops below this value. */
  retreatHealth: number;
  /** Eat when food level drops below this value. */
  eatBelowFood: number;
  /** Raise the off-hand shield between attacks when available. */
  useShield: boolean;
  /** Stop chasing targets farther than this distance (blocks). */
  disengageDistance: number;
}

export interface PvPConfig {
  combat: CombatConfig;
  performance: PerformanceConfig;
  weapons: WeaponsConfig;
  defense: DefensiveConfig;
}

export const DEFAULT_PVP_CONFIG: Readonly<PvPConfig> = Object.freeze({
  combat: Object.freeze({
    enabled: true,
    adaptiveMovement: true,
    predictiveTargeting: true,
    weaponSwitching: true,
    defensiveBehavior: true,
    targetSelection: 'adaptive' as TargetSelectionStrategy,
    maxTargetDistance: 24,
    aggression: 0.65,
    crits: true,
    strafe: true,
  }),
  performance: Object.freeze({
    updateInterval: 50,
    maxTrackedTargets: 10,
    lineOfSightInterval: 3,
    projectilePlanningInterval: 2,
    maxPathfinderCallsPerSecond: 4,
  }),
  weapons: Object.freeze({
    autoSwitch: true,
    preferShieldBreaker: true,
    minDurabilityFraction: 0.1,
    rangedDistance: 12,
    switchCooldownTicks: 10,
  }),
  defense: Object.freeze({
    enabled: true,
    retreatHealth: 6,
    eatBelowFood: 16,
    useShield: true,
    disengageDistance: 40,
  }),
});

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };

export interface ConfigValidationIssue {
  path: string;
  message: string;
  value?: unknown;
}

export interface ConfigValidationResult {
  valid: boolean;
  errors: ConfigValidationIssue[];
  warnings: ConfigValidationIssue[];
}

type NumberBounds = { min: number; max: number; integer?: boolean };

const NUMBER_RULES: Record<string, NumberBounds> = {
  'combat.maxTargetDistance': { min: 1, max: 128 },
  'combat.aggression': { min: 0, max: 1 },
  'performance.updateInterval': { min: 50, max: 1000, integer: true },
  'performance.maxTrackedTargets': { min: 1, max: 64, integer: true },
  'performance.lineOfSightInterval': { min: 1, max: 40, integer: true },
  'performance.projectilePlanningInterval': { min: 1, max: 40, integer: true },
  'performance.maxPathfinderCallsPerSecond': { min: 1, max: 20, integer: true },
  'weapons.minDurabilityFraction': { min: 0, max: 0.9 },
  'weapons.rangedDistance': { min: 2, max: 128 },
  'weapons.switchCooldownTicks': { min: 0, max: 100, integer: true },
  'defense.retreatHealth': { min: 0, max: 20 },
  'defense.eatBelowFood': { min: 0, max: 20, integer: true },
  'defense.disengageDistance': { min: 4, max: 256 },
};

const BOOLEAN_PATHS = [
  'combat.enabled',
  'combat.adaptiveMovement',
  'combat.predictiveTargeting',
  'combat.weaponSwitching',
  'combat.defensiveBehavior',
  'combat.crits',
  'combat.strafe',
  'weapons.autoSwitch',
  'weapons.preferShieldBreaker',
  'defense.enabled',
  'defense.useShield',
] as const;

const TARGET_STRATEGIES: ReadonlyArray<TargetSelectionStrategy> = ['nearest', 'threat', 'lowest_health', 'adaptive'];

function getPath(object: unknown, path: string): unknown {
  let current: unknown = object;
  for (const key of path.split('.')) {
    if (current === null || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

function setPath(object: Record<string, unknown>, path: string, value: unknown): void {
  const keys = path.split('.');
  let current: Record<string, unknown> = object;
  for (let i = 0; i < keys.length - 1; i++) {
    const key = keys[i];
    const next = current[key];
    if (next === null || typeof next !== 'object') current[key] = {};
    current = current[key] as Record<string, unknown>;
  }
  current[keys[keys.length - 1]] = value;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Deep merge `partial` into a deep copy of `base`. Arrays are replaced, not merged.
 * The copy matters: `DEFAULT_PVP_CONFIG` is frozen, so a shallow spread would make the
 * clamping step in {@link normalizeConfig} throw on a read-only property.
 */
export function mergeConfig<T extends Record<string, unknown>>(base: T, partial?: DeepPartial<T>): T {
  const result: Record<string, unknown> = {};
  for (const key of Object.keys(base)) {
    const value = base[key];
    result[key] = isPlainObject(value) ? mergeConfig(value) : value;
  }
  if (!partial) return result as T;
  for (const key of Object.keys(partial)) {
    const incoming = (partial as Record<string, unknown>)[key];
    if (incoming === undefined) continue;
    const existing = result[key];
    if (
      incoming !== null &&
      typeof incoming === 'object' &&
      !Array.isArray(incoming) &&
      existing !== null &&
      typeof existing === 'object' &&
      !Array.isArray(existing)
    ) {
      result[key] = mergeConfig(existing as Record<string, unknown>, incoming as Record<string, unknown>);
    } else {
      result[key] = incoming;
    }
  }
  return result as T;
}

/**
 * Validate a (possibly partial) config.
 * Errors mean the value cannot be used; warnings mean it will be clamped by
 * {@link normalizeConfig}.
 */
export function validateConfig(config: DeepPartial<PvPConfig> | undefined): ConfigValidationResult {
  const errors: ConfigValidationIssue[] = [];
  const warnings: ConfigValidationIssue[] = [];
  if (!config) return { valid: true, errors, warnings };
  if (typeof config !== 'object') {
    errors.push({ path: 'config', message: 'config must be an object', value: config });
    return { valid: false, errors, warnings };
  }

  const knownSections = ['combat', 'performance', 'weapons', 'defense'];
  for (const key of Object.keys(config)) {
    if (!knownSections.includes(key)) {
      errors.push({ path: key, message: `unknown config section "${key}"`, value: key });
    }
  }

  for (const path of BOOLEAN_PATHS) {
    const value = getPath(config, path);
    if (value === undefined) continue;
    if (typeof value !== 'boolean') errors.push({ path, message: 'expected a boolean', value });
  }

  for (const [path, bounds] of Object.entries(NUMBER_RULES)) {
    const value = getPath(config, path);
    if (value === undefined) continue;
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      errors.push({ path, message: 'expected a finite number', value });
      continue;
    }
    if (bounds.integer && !Number.isInteger(value)) {
      errors.push({ path, message: 'expected an integer', value });
      continue;
    }
    if (value < bounds.min || value > bounds.max) {
      warnings.push({
        path,
        message: `value will be clamped to [${bounds.min}, ${bounds.max}]`,
        value,
      });
    }
  }

  const strategy = getPath(config, 'combat.targetSelection');
  if (strategy !== undefined && !TARGET_STRATEGIES.includes(strategy as TargetSelectionStrategy)) {
    errors.push({
      path: 'combat.targetSelection',
      message: `expected one of ${TARGET_STRATEGIES.join(', ')}`,
      value: strategy,
    });
  }

  return { valid: errors.length === 0, errors, warnings };
}

function clampNumber(value: number, bounds: NumberBounds): number {
  const clamped = Math.min(bounds.max, Math.max(bounds.min, value));
  return bounds.integer ? Math.round(clamped) : clamped;
}

/**
 * Merge user config over the defaults, clamp out-of-range numbers and drop unknown keys.
 *
 * @throws RangeError when the config contains structural errors (wrong types/enums)
 */
export function normalizeConfig(partial?: DeepPartial<PvPConfig>): PvPConfig {
  const validation = validateConfig(partial);
  if (!validation.valid) {
    const details = validation.errors.map((issue) => `${issue.path}: ${issue.message}`).join('; ');
    throw new RangeError(`Invalid PvP config: ${details}`);
  }
  const merged = mergeConfig(DEFAULT_PVP_CONFIG as unknown as Record<string, unknown>, partial as never) as unknown as PvPConfig;
  for (const [path, bounds] of Object.entries(NUMBER_RULES)) {
    const value = getPath(merged, path);
    if (typeof value === 'number') setPath(merged as unknown as Record<string, unknown>, path, clampNumber(value, bounds));
  }
  return merged;
}

/** `true` when the two configs differ in a way that requires a controller restart. */
export function requiresRestart(previous: PvPConfig, next: PvPConfig): boolean {
  return previous.performance.maxTrackedTargets !== next.performance.maxTrackedTargets;
}

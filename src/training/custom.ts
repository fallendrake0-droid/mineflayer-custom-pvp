import { RoutineDefinition, RoutineStep } from './storage';
import { clampDifficulty, DifficultyLevel, DrillConfig, DrillMetadata } from './types';
import { findDrillMetadata, listDrills } from './drills';

export interface CustomDrillSpec {
  id?: string;
  name: string;
  description?: string;
  /** Base drill the custom drill is built on. */
  drillId: string;
  mode?: string;
  difficulty: DifficultyLevel | number;
  durationTicks?: number;
  opponentProfile?: string;
  skillFocus?: string[];
  maxAttempts?: number;
  targetScore?: number;
  options?: Record<string, number | string | boolean>;
}

export interface ValidationResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  spec: CustomDrillSpec | null;
}

const OPPONENT_PROFILES = new Set([
  'beginner',
  'intermediate',
  'cautious',
  'aggressive',
  'butterfly',
  'circle',
  'jump',
  'shield',
  'axe',
  'combo',
  'expert',
  'insane',
]);

/** Validate a user-authored drill before it ever touches a bot. */
export function validateCustomDrill(input: Partial<CustomDrillSpec>, drills = listDrills()): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!input.name || typeof input.name !== 'string' || input.name.trim().length === 0) {
    errors.push('name is required');
  }
  const drillId = input.drillId ?? '';
  const metadata = drills.find((entry) => entry.id === drillId);
  if (!metadata) {
    errors.push(`unknown drill "${drillId}". Use one of: ${drills.map((entry) => entry.id).join(', ')}`);
  }
  if (input.mode && metadata?.modes && !metadata.modes.includes(input.mode)) {
    errors.push(`mode "${input.mode}" is not available for ${drillId} (${metadata.modes.join(', ')})`);
  }
  const duration = input.durationTicks ?? metadata?.defaultDurationTicks ?? 1200;
  if (!Number.isFinite(duration) || duration < 100) errors.push('durationTicks must be at least 100 (5 seconds)');
  if (duration > 20 * 60 * 30) warnings.push('duration above 30 minutes; consider splitting the drill');
  if (input.opponentProfile && !OPPONENT_PROFILES.has(input.opponentProfile)) {
    warnings.push(`unknown opponent profile "${input.opponentProfile}" — falling back to the default`);
  }
  if (input.targetScore && (input.targetScore < 1 || input.targetScore > 100)) {
    errors.push('targetScore must be between 1 and 100');
  }
  if (errors.length > 0) return { ok: false, errors, warnings, spec: null };

  const spec: CustomDrillSpec = {
    id: input.id ?? `custom-${Date.now().toString(36)}`,
    name: (input.name as string).trim(),
    description: input.description,
    drillId,
    mode: input.mode ?? metadata?.defaultMode,
    difficulty: clampDifficulty(Number(input.difficulty ?? 3)),
    durationTicks: Math.round(duration),
    opponentProfile: input.opponentProfile,
    skillFocus: input.skillFocus ?? metadata?.focus,
    maxAttempts: input.maxAttempts,
    targetScore: input.targetScore,
    options: input.options,
  };
  return { ok: true, errors, warnings, spec };
}

/** Turn a spec into the {@link DrillConfig} the runner understands. */
export function buildDrillConfig(spec: CustomDrillSpec): DrillConfig {
  return {
    durationTicks: spec.durationTicks,
    maxAttempts: spec.maxAttempts,
    targetScore: spec.targetScore,
    opponentProfile: spec.opponentProfile,
    options: {
      ...(spec.options ?? {}),
      ...(spec.mode ? { mode: spec.mode } : {}),
    },
  };
}

/** Convenience: metadata of the base drill for a spec. */
export function baseDrillMetadata(spec: CustomDrillSpec): DrillMetadata {
  const metadata = findDrillMetadata(spec.drillId);
  if (!metadata) throw new Error(`Unknown base drill "${spec.drillId}"`);
  return metadata;
}

export interface RoutineValidation {
  ok: boolean;
  errors: string[];
  routine: RoutineDefinition | null;
}

/** Validate a multi-drill routine ("daily warm-up", "shield day", …). */
export function validateRoutine(input: Partial<RoutineDefinition>, drills = listDrills()): RoutineValidation {
  const errors: string[] = [];
  if (!input.name || input.name.trim().length === 0) errors.push('name is required');
  if (!Array.isArray(input.steps) || input.steps.length === 0) errors.push('a routine needs at least one step');
  const steps: RoutineStep[] = [];
  for (const [index, raw] of (input.steps ?? []).entries()) {
    if (!raw?.drillId) {
      errors.push(`step ${index + 1}: drillId is required`);
      continue;
    }
    const metadata = drills.find((entry) => entry.id === raw.drillId);
    if (!metadata) {
      errors.push(`step ${index + 1}: unknown drill "${raw.drillId}"`);
      continue;
    }
    if (raw.mode && metadata.modes && !metadata.modes.includes(raw.mode)) {
      errors.push(`step ${index + 1}: mode "${raw.mode}" not available for ${raw.drillId}`);
    }
    if (raw.durationTicks !== undefined && (!Number.isFinite(raw.durationTicks) || raw.durationTicks < 100)) {
      errors.push(`step ${index + 1}: durationTicks must be at least 100`);
    }
    steps.push({
      drillId: raw.drillId,
      mode: raw.mode,
      durationTicks: raw.durationTicks,
      difficulty: raw.difficulty === undefined ? undefined : clampDifficulty(raw.difficulty),
      opponentProfile: raw.opponentProfile,
      options: raw.options,
    });
  }
  if (errors.length > 0) return { ok: false, errors, routine: null };
  return {
    ok: true,
    errors,
    routine: {
      id: input.id ?? `routine-${Date.now().toString(36)}`,
      name: input.name!.trim(),
      description: input.description,
      skillFocus: input.skillFocus ?? [...new Set(steps.flatMap((step) => findDrillMetadata(step.drillId)?.focus ?? []))],
      steps,
      createdAt: input.createdAt ?? new Date().toISOString(),
    },
  };
}

/** Total planned duration of a routine in ticks. */
export function routineDurationTicks(routine: RoutineDefinition): number {
  return routine.steps.reduce((sum, step) => {
    const metadata = findDrillMetadata(step.drillId);
    return sum + (step.durationTicks ?? metadata?.defaultDurationTicks ?? 1200);
  }, 0);
}

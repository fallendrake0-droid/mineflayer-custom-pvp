import { existsSync, readFileSync } from 'node:fs';
import { KITS, getKit, listKits, resolveKitId } from './catalog';
import { describeKit, planKit, validateKit } from './validate';
import { KitDefinition, KitIssue, KitPlan } from './types';

/**
 * Kit registry.
 *
 * The built-in catalogue is the default; a JSON file can override any kit without touching the
 * combat engine. Overrides are merged (objects deep-merged, arrays replaced), validated, and a kit
 * that fails validation is never handed to the bot or to the world — the registry raises instead of
 * silently applying a half-built loadout.
 */

export interface KitConfig {
  /** Kit ids to hide from the dashboard, hub and bots. */
  disabled?: string[];
  /** Per-kit overrides; `id` is taken from the key. */
  kits?: Record<string, DeepPartial<KitDefinition>>;
}

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends Array<unknown> ? T[K] : T[K] extends object ? DeepPartial<T[K]> : T[K];
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** Merge `override` into `base`: objects merge, arrays and primitives replace. */
export function mergeKit<T>(base: T, override: unknown): T {
  if (!isPlainObject(override)) return base;
  if (!isPlainObject(base)) return override as T;
  const result: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(override)) {
    const current = (base as Record<string, unknown>)[key];
    if (isPlainObject(value) && isPlainObject(current)) result[key] = mergeKit(current, value);
    else if (value !== undefined) result[key] = value;
  }
  return result as T;
}

export interface KitRegistryOptions {
  /** Inline overrides. */
  config?: KitConfig;
  /** Path to a JSON config file; read when it exists. */
  file?: string;
}

export class KitRegistry {
  private readonly kits = new Map<string, KitDefinition>();
  private readonly disabled = new Set<string>();
  private readonly issues: KitIssue[] = [];
  readonly source: string;

  constructor(options: KitRegistryOptions = {}) {
    let config: KitConfig = {};
    const sources: string[] = ['built-in catalogue'];
    if (options.file && existsSync(options.file)) {
      config = JSON.parse(readFileSync(options.file, 'utf8')) as KitConfig;
      sources.push(options.file);
    }
    if (options.config) {
      config = this.mergeConfig(config, options.config);
      sources.push('inline config');
    }
    this.source = sources.join(' + ');

    for (const kit of listKits()) {
      const override = config.kits?.[kit.id];
      // Always a fresh object: the registry must never hand out (or mutate) the shared catalogue entry.
      const merged = override ? mergeKit({ ...kit }, override) : { ...kit };
      // The key wins so a config typo cannot rename a kit into another kit's id.
      merged.id = kit.id;
      const kitIssues = validateKit(merged);
      this.issues.push(...kitIssues);
      const hasError = kitIssues.some((issue) => issue.severity === 'error');
      if (hasError) continue;
      this.kits.set(kit.id, merged);
    }
    for (const id of config.disabled ?? []) {
      const resolved = resolveKitId(id);
      if (resolved) this.disabled.add(resolved);
    }
  }

  private mergeConfig(base: KitConfig, extra: KitConfig): KitConfig {
    const kits: Record<string, DeepPartial<KitDefinition>> = { ...(base.kits ?? {}) };
    for (const [id, override] of Object.entries(extra.kits ?? {})) {
      kits[id] = (kits[id] ? mergeKit(kits[id], override) : override) as DeepPartial<KitDefinition>;
    }
    return {
      disabled: Array.from(new Set([...(base.disabled ?? []), ...(extra.disabled ?? [])])),
      kits,
    };
  }

  /** Kits that passed validation and are enabled. */
  list(): KitDefinition[] {
    return Array.from(this.kits.values()).filter((kit) => !this.disabled.has(kit.id));
  }

  ids(): string[] {
    return this.list().map((kit) => kit.id);
  }

  get(id: string): KitDefinition | null {
    const resolved = resolveKitId(id) ?? id;
    if (this.disabled.has(resolved)) return null;
    return this.kits.get(resolved) ?? null;
  }

  has(id: string): boolean {
    return this.get(id) !== null;
  }

  /** Kits the registry refused to load, with the reason. */
  problems(): KitIssue[] {
    return [...this.issues];
  }

  /** Kits written for a specific arena, best difficulty match first. */
  forArena(arenaId: string): KitDefinition[] {
    return this.list()
      .filter((kit) => kit.arenas.includes(arenaId))
      .sort((a, b) => b.difficulty - a.difficulty);
  }

  /** Kits that advertise a given drill. */
  forDrill(drillId: string): KitDefinition[] {
    return this.list().filter((kit) => kit.drills.includes(drillId));
  }

  byCategory(category: string): KitDefinition[] {
    return this.list().filter((kit) => kit.category === category);
  }

  /** Slot-by-slot placement, throwing rather than returning a partial loadout. */
  plan(id: string): KitPlan {
    const kit = this.get(id);
    if (!kit) throw new Error(`unknown or disabled kit "${id}"`);
    const errors = validateKit(kit).filter((issue) => issue.severity === 'error');
    if (errors.length) throw new Error(`kit "${kit.id}" is invalid: ${errors.map((e) => e.message).join('; ')}`);
    return planKit(kit);
  }

  describe(id: string): ReturnType<typeof describeKit> {
    const kit = this.get(id);
    if (!kit) throw new Error(`unknown or disabled kit "${id}"`);
    return describeKit(kit);
  }

  /** Summary for the dashboard: one entry per enabled kit. */
  summary(): Array<ReturnType<typeof describeKit>> {
    return this.list().map((kit) => describeKit(kit));
  }
}

/** Default registry from the built-in catalogue. */
let defaultRegistry: KitRegistry | null = null;

export function defaultKits(): KitRegistry {
  if (!defaultRegistry) defaultRegistry = new KitRegistry();
  return defaultRegistry;
}

export function resetDefaultKits(): void {
  defaultRegistry = null;
}

/** Convenience: the built-in definition for an id, ignoring overrides. */
export function builtInKit(id: string): KitDefinition | null {
  return getKit(id) ?? KITS[resolveKitId(id) ?? ''] ?? null;
}

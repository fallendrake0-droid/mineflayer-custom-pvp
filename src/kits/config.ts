import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { KITS, listKits, resolveKitId } from './catalog';
import { KitConfig, KitRegistry } from './registry';

/**
 * Kit configuration files, as edited by the config website (`/config` on the dashboard).
 *
 * The website never invents its own idea of a valid kit: it hands the text to
 * {@link buildRegistry}, which runs the same merge + validation the trainer uses, and reports exactly
 * the problems the registry found. Saving is refused while any error is present, so a broken file
 * cannot replace a working one.
 */

export type ConfigSeverity = 'error' | 'warning';

export interface ConfigProblem {
  severity: ConfigSeverity;
  /** Kit id the problem belongs to, or `'config'` for file-level problems. */
  kit: string;
  message: string;
}

export interface ConfigReport {
  ok: boolean;
  problems: ConfigProblem[];
  /** Kits that the config modifies (canonical ids). */
  overridden: string[];
  /** Kits hidden by the config (canonical ids). */
  disabled: string[];
  /** Kits that passed validation and are enabled. */
  enabled: string[];
}

export interface ConfigBuild {
  report: ConfigReport;
  registry: KitRegistry | null;
  /** File-level failure (bad JSON, wrong shape); per-kit problems live in `report`. */
  error: string | null;
}

const KNOWN_IDS = new Set(listKits().map((kit) => kit.id));

/** Parse config text, rejecting shapes the registry would silently ignore. */
export function parseConfig(text: string): { config: KitConfig | null; error: string | null } {
  const trimmed = text.trim();
  if (!trimmed) return { config: {}, error: null };
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (bad) {
    return { config: null, error: `invalid JSON: ${(bad as Error).message}` };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { config: null, error: 'the config must be a JSON object' };
  }
  const config = parsed as KitConfig;
  if (config.kits !== undefined && (!config.kits || typeof config.kits !== 'object' || Array.isArray(config.kits))) {
    return { config: null, error: '"kits" must be an object of kit-id → override' };
  }
  if (config.disabled !== undefined && !Array.isArray(config.disabled)) {
    return { config: null, error: '"disabled" must be an array of kit ids' };
  }
  return { config, error: null };
}

/**
 * Merge the config into the catalogue and validate every kit it touches.
 * Returns `registry: null` when the file itself cannot be read as JSON.
 */
export function buildRegistry(text: string): ConfigBuild {
  const empty: ConfigReport = { ok: false, problems: [], overridden: [], disabled: [], enabled: [] };
  const parsed = parseConfig(text);
  if (!parsed.config) {
    return {
      registry: null,
      error: parsed.error,
      report: { ...empty, problems: [{ severity: 'error', kit: 'config', message: parsed.error ?? 'invalid config' }] },
    };
  }

  const problems: ConfigProblem[] = [];
  for (const id of Object.keys(parsed.config.kits ?? {})) {
    const canonical = resolveKitId(id) ?? id;
    if (!KNOWN_IDS.has(canonical)) {
      problems.push({ severity: 'error', kit: id, message: `unknown kit id "${id}" — no such kit in the catalogue` });
    } else if (canonical !== id) {
      problems.push({
        severity: 'warning',
        kit: id,
        message: `"${id}" is a legacy id — overrides must use "${canonical}" or they are ignored`,
      });
    }
  }
  const disabled: string[] = [];
  for (const id of parsed.config.disabled ?? []) {
    const canonical = resolveKitId(String(id)) ?? String(id);
    if (!KNOWN_IDS.has(canonical)) {
      problems.push({ severity: 'warning', kit: String(id), message: `"${id}" is not a kit id — nothing to disable` });
    } else if (!disabled.includes(canonical)) {
      disabled.push(canonical);
    }
  }

  let registry: KitRegistry;
  try {
    registry = new KitRegistry({ config: parsed.config });
  } catch (bad) {
    return {
      registry: null,
      error: (bad as Error).message,
      report: { ...empty, problems: [...problems, { severity: 'error', kit: 'config', message: (bad as Error).message }] },
    };
  }

  // The registry drops a kit whose merged definition is invalid; that is exactly what we report.
  for (const issue of registry.problems()) {
    if (issue.severity !== 'error') continue;
    problems.push({ severity: 'error', kit: issue.kitId ?? 'config', message: issue.message });
  }
  // A kit that is disabled but also overridden is legal, but worth saying out loud.
  for (const id of disabled) {
    if (parsed.config.kits?.[id]) {
      problems.push({ severity: 'warning', kit: id, message: `"${id}" is overridden but disabled — the override never runs` });
    }
  }

  const overridden = Object.keys(parsed.config.kits ?? {})
    .map((id) => resolveKitId(id) ?? id)
    .filter((id) => KNOWN_IDS.has(id));
  const enabled = registry.ids();
  return {
    registry,
    error: null,
    report: {
      ok: !problems.some((problem) => problem.severity === 'error'),
      problems,
      overridden: Array.from(new Set(overridden)),
      disabled,
      enabled,
    },
  };
}

/** Current config text; empty string when the file does not exist yet. */
export function readConfig(path: string): { text: string; exists: boolean } {
  if (!existsSync(path)) return { text: '', exists: false };
  return { text: readFileSync(path, 'utf8'), exists: true };
}

/**
 * Write the config atomically (temp file + rename) so a crash mid-write cannot truncate a working
 * config to half a JSON document.
 */
export function saveConfig(path: string, text: string): { ok: boolean; error?: string } {
  const parsed = parseConfig(text);
  if (!parsed.config) return { ok: false, error: parsed.error ?? 'invalid config' };
  // A config that would drop a kit must not reach the disk: the next start would silently lose it.
  const build = buildRegistry(text);
  if (!build.report.ok) {
    const first = build.report.problems.find((problem) => problem.severity === 'error');
    return { ok: false, error: first ? `${first.kit}: ${first.message}` : 'the config has errors' };
  }
  const body = `${JSON.stringify(parsed.config, null, 2)}\n`;
  try {
    mkdirSync(dirname(path), { recursive: true });
    const temp = `${path}.${process.pid}.tmp`;
    writeFileSync(temp, body, 'utf8');
    renameSync(temp, path);
    return { ok: true };
  } catch (bad) {
    return { ok: false, error: `cannot write ${path}: ${(bad as Error).message}` };
  }
}

/** Starter override for a kit, so the website can drop a correct skeleton into the editor. */
export function starterOverride(kitId: string, text = ''): string {
  const canonical = resolveKitId(kitId) ?? kitId;
  const kit = KITS[canonical];
  if (!kit) throw new Error(`unknown kit "${kitId}"`);
  const parsed = parseConfig(text);
  const config: KitConfig = parsed.config ?? {};
  const kits = config.kits ?? {};
  if (!kits[canonical]) {
    kits[canonical] = {
      name: `${kit.name} (custom)`,
      description: kit.description,
      hotbar: kit.hotbar.filter((entry) => entry !== null).map((entry) => ({ ...entry })),
    };
  }
  config.kits = kits;
  return `${JSON.stringify(config, null, 2)}\n`;
}

/** Human label for a kit id, used by the website's sidebar. */
export function kitLabel(kitId: string): string {
  const canonical = resolveKitId(kitId) ?? kitId;
  return KITS[canonical]?.name ?? canonical;
}

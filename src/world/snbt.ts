/**
 * Tiny SNBT (stringified NBT) writer.
 *
 * Only what the map needs: compounds, lists, strings, byte/short/int/long/float/double suffixes and
 * JSON text components. Everything is emitted deterministically so the same layout always produces
 * the same commands (which makes validation and diffing meaningful).
 */

export type SnbtValue =
  | string
  | number
  | boolean
  | SnbtValue[]
  | { [key: string]: SnbtValue }
  | TypedNumber;

/** A number with an explicit NBT suffix (`1b`, `1L`, `1.0f`, …). */
export class TypedNumber {
  constructor(
    readonly value: number,
    readonly suffix: 'b' | 's' | 'i' | 'l' | 'f' | 'd'
  ) {}
}

export function b(value: number): TypedNumber {
  return new TypedNumber(value, 'b');
}
export function s(value: number): TypedNumber {
  return new TypedNumber(value, 's');
}
export function i(value: number): TypedNumber {
  return new TypedNumber(value, 'i');
}
export function l(value: number): TypedNumber {
  return new TypedNumber(value, 'l');
}
export function f(value: number): TypedNumber {
  return new TypedNumber(value, 'f');
}
export function d(value: number): TypedNumber {
  return new TypedNumber(value, 'd');
}

/** A JSON text component encoded as a *string* (the form 1.21.5+ expects inside NBT). */
export function textComponent(text: string, color?: string, extra: Record<string, unknown> = {}): string {
  const component: Record<string, unknown> = { text, ...extra };
  if (color) component.color = color;
  return JSON.stringify(component);
}

/**
 * Quote a string for SNBT. Values that contain `"` (JSON text components, tellraw payloads) are
 * wrapped in single quotes, which Minecraft's NBT reader accepts, so the JSON keeps its own quotes
 * and no double escaping is needed.
 */
function escapeString(value: string): string {
  if (value.includes('"') && !value.includes("'")) return `'${value}'`;
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function number(value: number): string {
  return Number.isInteger(value) ? String(value) : String(value);
}

export function snbt(value: SnbtValue): string {
  if (value instanceof TypedNumber) return `${number(value.value)}${value.suffix}`;
  if (typeof value === 'string') {
    // Strings that already look like a JSON component keep their quotes escaped as a string.
    return escapeString(value);
  }
  if (typeof value === 'boolean') return `${value ? 1 : 0}b`;
  if (typeof value === 'number') return number(value);
  if (Array.isArray(value)) return `[${value.map((entry) => snbt(entry)).join(',')}]`;
  const entries = Object.entries(value).map(([key, entry]) => `${key}:${snbt(entry)}`);
  return `{${entries.join(',')}}`;
}

/** Build a compound literal (`{...}`) from a plain object. */
export function compound(value: { [key: string]: SnbtValue }): string {
  return snbt(value);
}

/** A list literal (`[...]`) from values. */
export function list(values: SnbtValue[]): string {
  return snbt(values);
}

/**
 * Validate that a SNBT literal is structurally sound: balanced braces/brackets, balanced quotes and
 * no obviously broken key/value pairs. This is a syntax smell test, not a full parser, and it is
 * applied to every literal the builder emits.
 */
export function validateSnbt(literal: string): string[] {
  const issues: string[] = [];
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = 0; index < literal.length; index += 1) {
    const char = literal[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === '{' || char === '[') depth += 1;
    else if (char === '}' || char === ']') {
      depth -= 1;
      if (depth < 0) issues.push(`unbalanced ${char} at ${index}`);
    }
  }
  if (inString) issues.push('unterminated string');
  if (depth !== 0) issues.push(`unbalanced brackets (depth ${depth})`);
  if (/:\s*[,}]/.test(literal)) issues.push('empty value after a key');
  return issues;
}

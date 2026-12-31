import {
  GAMERULES,
  Issue,
  commandRoots,
  hasBiome,
  hasBlock,
  hasEffect,
  hasEnchantment,
  hasEntity,
  hasItem,
  isKnownCriteria,
  isKnownGamerule,
  plainId,
} from './version';
import { validateSnbt } from './snbt';

/** A single command plus where it came from (used by the validation report). */
export interface CommandEntry {
  command: string;
  origin: string;
}

const SELECTOR_KEYS = new Set([
  'type',
  'name',
  'tag',
  'scores',
  'distance',
  'x',
  'y',
  'z',
  'dx',
  'dy',
  'dz',
  'limit',
  'sort',
  'gamemode',
  'level',
  'nbt',
  'predicate',
  'team',
  'advancements',
  'x_rotation',
  'y_rotation',
  'anchor',
  'vehicle',
  'scores',
]);

const EFFECT_KEYS = new Set(['give', 'clear']);

/** Split a command into tokens, keeping quoted strings and `{…}`/`[…]` groups intact. */
export function tokenize(command: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let depth = 0;
  let inString = false;
  for (const char of command.trim()) {
    if (inString) {
      current += char;
      if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      current += char;
      continue;
    }
    if (char === '{' || char === '[') depth += 1;
    if (char === '}' || char === ']') depth -= 1;
    if (char === ' ' && depth === 0) {
      if (current) tokens.push(current);
      current = '';
      continue;
    }
    current += char;
  }
  if (current) tokens.push(current);
  return tokens;
}

function isCoordinate(token: string): boolean {
  return /^~?-?\d+(\.\d+)?$/.test(token) || /^\^-?\d+(\.\d+)?$/.test(token);
}

/**
 * Brace/bracket/quote balance for a whole command, so NBT glued to a block id
 * (`minecraft:gold_block{NBT:…`) is caught as well as a standalone NBT token.
 */
export function balanceIssues(command: string): string[] {
  const issues: string[] = [];
  let depth = 0;
  let inString = false;
  let quote = '';
  for (const char of command) {
    if (inString) {
      if (char === quote) inString = false;
      continue;
    }
    if (char === '"' || char === "'") {
      inString = true;
      quote = char;
      continue;
    }
    if (char === '{' || char === '[') depth += 1;
    else if (char === '}' || char === ']') {
      depth -= 1;
      if (depth < 0) {
        issues.push(`unexpected closing bracket in "${command}"`);
        return issues;
      }
    }
  }
  if (inString) issues.push(`unterminated quote in "${command}"`);
  if (depth !== 0) issues.push(`unbalanced brackets in "${command}"`);
  return issues;
}

/** `minecraft:oak_planks[axis=y]` → `minecraft:oak_planks` */
export function blockIdOf(token: string): string {
  return token.split('[')[0].split('{')[0];
}

function isId(token: string): boolean {
  return /^[a-z0-9_.-]+(:[a-z0-9_/.-]+)?$/.test(token);
}

function validateSelector(token: string, issues: Issue[]): void {
  if (!/^@[aeprsn](\[.*\])?$/.test(token)) {
    issues.push({ severity: 'error', message: `invalid selector "${token}"` });
    return;
  }
  const bracket = token.indexOf('[');
  if (bracket === -1) return;
  const inner = token.slice(bracket + 1, -1);
  if (validateSnbt(`{${inner}}`).length > 0) {
    issues.push({ severity: 'error', message: `unbalanced selector arguments in "${token}"` });
  }
  for (const part of inner.split(',')) {
    const key = part.split('=')[0]?.trim();
    if (!key) continue;
    if (!SELECTOR_KEYS.has(key)) {
      issues.push({ severity: 'error', message: `unknown selector argument "${key}" in "${token}"` });
    }
  }
}

/**
 * Text components are accepted in both vanilla forms: a raw JSON object/array, or a quoted JSON string
 * (`{"text":"hi"}` and `"{\"text\":\"hi\"}"` are both valid).
 */
function validateTextComponent(token: string, issues: Issue[], origin: string): void {
  if (!token) {
    issues.push({ severity: 'error', message: `${origin}: missing text component` });
    return;
  }
  let json = token;
  if (token.startsWith('"') && token.endsWith('"')) json = token.slice(1, -1).replace(/\\"/g, '"');
  if (!json.startsWith('{') && !json.startsWith('[') && !json.startsWith('"')) {
    issues.push({ severity: 'error', message: `${origin}: invalid text component ${token.slice(0, 60)}…` });
    return;
  }
  try {
    JSON.parse(json);
  } catch {
    issues.push({ severity: 'error', message: `${origin}: invalid JSON text component ${token.slice(0, 60)}…` });
  }
}

/**
 * Validate one command.
 *
 * Checks the root, selectors, coordinates, registry ids (blocks/items/entities/effects/enchantments),
 * gamerule names, scoreboard criteria, NBT balance and text components. It does not simulate the
 * command — only a real server can do that, which the report states explicitly.
 */
export function validateCommand(command: string, knownFunctions: Set<string> = new Set()): Issue[] {
  const issues: Issue[] = [];
  if (!command.startsWith('/')) {
    issues.push({ severity: 'error', message: 'commands must start with "/"' });
    return issues;
  }
  const body = command.slice(1).trim();
  const tokens = tokenize(body);
  if (tokens.length === 0) {
    issues.push({ severity: 'error', message: 'empty command' });
    return issues;
  }
  const root = tokens[0];
  if (!commandRoots().includes(root)) {
    issues.push({ severity: 'error', message: `unknown command "/${root}"` });
    return issues;
  }

  for (const problem of balanceIssues(body)) issues.push({ severity: 'error', message: problem });
  for (const token of tokens) {
    if (token.startsWith('@')) validateSelector(token, issues);
    if (token.startsWith('{') && validateSnbt(token).length > 0) {
      issues.push({ severity: 'error', message: `invalid NBT ${token.slice(0, 40)}…: ${validateSnbt(token).join(', ')}` });
    }
  }


  switch (root) {
    case 'setblock':
    case 'fill': {
      const candidate = root === 'setblock' ? tokens[4] : tokens[7];
      const resolved = candidate ? blockIdOf(candidate) : '';
      if (!resolved || !hasBlock(resolved)) {
        issues.push({ severity: 'error', message: candidate ? `unknown block "${blockIdOf(candidate)}"` : 'missing block id' });
      }
      if (candidate && blockIdOf(candidate).endsWith('_button') && !candidate.includes('[')) {
        issues.push({ severity: 'error', message: 'buttons need [face=…,facing=…] or they lose their orientation' });
      }
      if (root === 'fill' && tokens.length < 8) {
        issues.push({ severity: 'error', message: 'fill needs from, to and a block' });
      }
      for (let index = 1; index <= (root === 'setblock' ? 3 : 6); index += 1) {
        if (!isCoordinate(tokens[index] ?? '')) issues.push({ severity: 'error', message: `coordinate ${index} is invalid: ${tokens[index]}` });
      }
      break;
    }
    case 'summon': {
      const entity = tokens[1] ?? '';
      if (!hasEntity(entity)) issues.push({ severity: 'error', message: `unknown entity "${entity}"` });
      for (let index = 2; index <= 4; index += 1) {
        if (!isCoordinate(tokens[index] ?? '')) issues.push({ severity: 'error', message: `summon coordinate ${index} is invalid` });
      }
      break;
    }
    case 'give':
    case 'clear': {
      const item = tokens[root === 'give' ? 2 : 1] ?? '';
      if (item && isId(item) && !hasItem(item) && !item.startsWith('@')) {
        issues.push({ severity: 'error', message: `unknown item "${item}"` });
      }
      break;
    }
    case 'enchant': {
      const enchantment = tokens[2] ?? '';
      if (enchantment && !hasEnchantment(enchantment)) {
        issues.push({ severity: 'error', message: `unknown enchantment "${enchantment}"` });
      }
      break;
    }
    case 'effect': {
      // effect give <targets> <effect> [seconds] [amplifier] [hideParticles]
      // effect clear <targets> [effect]
      const mode = tokens[1] ?? '';
      if (!EFFECT_KEYS.has(mode)) issues.push({ severity: 'error', message: `unknown effect mode "${mode}"` });
      const effect = tokens[3] ?? '';
      if (effect && !effect.startsWith('@') && !hasEffect(effect)) {
        issues.push({ severity: 'error', message: `unknown effect "${effect}"` });
      }
      break;
    }
    case 'gamerule': {
      const rule = tokens[1] ?? '';
      if (!isKnownGamerule(rule)) issues.push({ severity: 'error', message: `unknown gamerule "${rule}"` });
      else if (GAMERULES[rule as keyof typeof GAMERULES] === undefined) {
        issues.push({ severity: 'warning', message: `gamerule "${rule}" is not in the map's preset list` });
      }
      break;
    }
    case 'scoreboard': {
      const sub = tokens[1] ?? '';
      if (!['objectives', 'players', 'teams'].includes(sub)) {
        issues.push({ severity: 'error', message: `unknown scoreboard subcommand "${sub}"` });
      }
      if (sub === 'objectives' && tokens[2] === 'add') {
        const criteria = tokens[4] ?? '';
        if (!isKnownCriteria(criteria)) {
          issues.push({ severity: 'error', message: `unknown scoreboard criteria "${criteria}"` });
        }
      }
      break;
    }
    case 'function': {
      const name = (tokens[1] ?? '').replace(/^minecraft:/, '');
      if (!name.startsWith('empire:') && !name.startsWith('minecraft:')) {
        issues.push({ severity: 'warning', message: `function "${name}" is outside the empire namespace` });
      } else if (knownFunctions.size > 0) {
        const key = name.startsWith('empire:') ? name : name;
        if (!knownFunctions.has(key)) issues.push({ severity: 'error', message: `unknown function "${key}"` });
      }
      break;
    }
    case 'tellraw':
    case 'title': {
      const componentIndex = root === 'tellraw' ? 2 : tokens.length - 1;
      validateTextComponent(tokens[componentIndex] ?? '', issues, root);
      break;
    }
    case 'tp':
    case 'teleport': {
      // tp <targets> <location>
      const destination = tokens.slice(2);
      if (destination.length < 3) {
        issues.push({ severity: 'error', message: 'tp needs a destination' });
      }
      for (const coordinate of destination.slice(0, 3)) {
        if (!isCoordinate(coordinate)) issues.push({ severity: 'error', message: `tp coordinate invalid: ${coordinate}` });
      }
      break;
    }
    case 'fillbiome': {
      const biome = tokens[tokens.length - 1] ?? '';
      if (!hasBiome(biome)) issues.push({ severity: 'error', message: `unknown biome "${biome}"` });
      break;
    }
    case 'execute': {
      if (!tokens.includes('run')) issues.push({ severity: 'error', message: 'execute without "run"' });
      if (tokens[tokens.length - 1] === 'run') issues.push({ severity: 'error', message: 'execute run has no command' });
      break;
    }
    default:
      break;
  }

  return issues;
}

/** Collects commands in order, deduplicated, with their origin for the report. */
export class CommandSet {
  private readonly seen = new Set<string>();
  private readonly entries: CommandEntry[] = [];

  add(command: string, origin: string): void {
    const normalized = command.startsWith('/') ? command : `/${command}`;
    const key = normalized.trim();
    if (this.seen.has(key)) return;
    this.seen.add(key);
    this.entries.push({ command: key, origin: key.includes('/function ') ? origin : origin });
  }

  /** Add the same command for several origins (keeps the first origin label). */
  addAll(commands: string[], origin: string): void {
    for (const command of commands) this.add(command, origin);
  }

  get all(): readonly CommandEntry[] {
    return this.entries;
  }

  get size(): number {
    return this.entries.length;
  }

  validate(knownFunctions: Set<string> = new Set()): Issue[] {
    const issues: Issue[] = [];
    for (const entry of this.entries) {
      for (const issue of validateCommand(entry.command, knownFunctions)) {
        issues.push({ ...issue, command: entry.command });
      }
    }
    return issues;
  }
}

export { plainId };

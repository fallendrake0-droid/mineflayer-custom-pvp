import { validateCommand } from '../world/commands';
import { WorldAction, WorldSink, WorldControl } from '../training/world';
import { Capability } from '../training/types';
import { KitRegistry, defaultKits } from './registry';
import { KitDefinition, KitIssue } from './types';
import { kitCommands } from './validate';

/**
 * Applying kits to a real player.
 *
 * The world and the dashboard hand out kits through the same path: validate → clear → `item replace`
 * per slot → effects. Nothing is applied until the kit validated, and every command's result is
 * reported, so an unprivileged bot shows up as a list of refused actions rather than a silent
 * "kit applied".
 */

export interface KitApplyResult {
  ok: boolean;
  kitId: string;
  /** Commands that were attempted, in order. */
  commands: string[];
  /** Per-command results (same order). */
  actions: WorldAction[];
  /** Problems with the kit definition itself, if any. */
  issues: KitIssue[];
  /** Capabilities the environment is missing for this kit. */
  missingCapabilities: Capability[];
  detail: string;
}

export interface KitSessionOptions {
  registry?: KitRegistry;
  sink?: WorldSink | null;
  world?: WorldControl;
  /** Capabilities of the environment, e.g. `{ blocks: false }` on a plot without build rights. */
  capabilities?: Partial<Record<Capability, boolean>>;
  now?: () => Date;
}

/** What a player currently carries, as reported by mineflayer's inventory. */
export interface InventorySnapshot {
  items: Array<{ name: string; count: number; slot: number; potion?: { base: string } }>;
  armour: Array<{ name: string; slot: string; potion?: { base: string } } | null>;
  offhand: { name: string; potion?: { base: string } } | null;
}

export class KitSession {
  readonly registry: KitRegistry;
  private readonly sink: WorldSink | null;
  private readonly capabilities: Partial<Record<Capability, boolean>>;
  private readonly now: () => Date;
  /** Kit currently applied to the player, if any. */
  private current: string | null = null;
  private readonly history: KitApplyResult[] = [];

  constructor(options: KitSessionOptions = {}) {
    this.registry = options.registry ?? defaultKits();
    this.sink = options.sink ?? null;
    this.capabilities = options.capabilities ?? {};
    this.now = options.now ?? (() => new Date());
  }

  get linked(): boolean {
    return this.sink !== null;
  }

  get currentKit(): string | null {
    return this.current;
  }

  get log(): readonly KitApplyResult[] {
    return this.history;
  }

  /** Capabilities this kit needs that the environment does not provide. */
  missingCapabilities(kit: KitDefinition): Capability[] {
    return (kit.requiredCapabilities ?? []).filter((capability) => this.capabilities[capability] === false);
  }

  /**
   * Apply a kit to a player.
   *
   * The `clear` that `kitCommands` starts with is what keeps repeated selections from leaving old
   * items behind; the selection is therefore idempotent and never merges two kits.
   */
  async apply(kitId: string, target = '@s'): Promise<KitApplyResult> {
    const kit = this.registry.get(kitId);
    const at = this.now().toISOString();
    if (!kit) {
      return {
        ok: false,
        kitId,
        commands: [],
        actions: [{ ok: false, command: '', detail: `unknown or disabled kit "${kitId}"`, at }],
        issues: [],
        missingCapabilities: [],
        detail: `unknown or disabled kit "${kitId}"`,
      };
    }
    const issues = this.registryProblems(kit);
    const missing = this.missingCapabilities(kit);
    if (issues.some((issue) => issue.severity === 'error')) {
      return {
        ok: false,
        kitId: kit.id,
        commands: [],
        actions: [{ ok: false, command: '', detail: 'kit failed validation', at }],
        issues,
        missingCapabilities: missing,
        detail: `kit "${kit.id}" failed validation and was not applied`,
      };
    }
    let commands: string[];
    try {
      commands = kitCommands(kit.id, target);
    } catch (error) {
      return {
        ok: false,
        kitId: kit.id,
        commands: [],
        actions: [{ ok: false, command: '', detail: (error as Error).message, at }],
        issues,
        missingCapabilities: missing,
        detail: (error as Error).message,
      };
    }

    if (!this.sink) {
      const result: KitApplyResult = {
        ok: false,
        kitId: kit.id,
        commands,
        actions: [
          {
            ok: false,
            command: commands[0] ?? '',
            detail: 'refused: no live server connection (sandbox only)',
            at,
          },
        ],
        issues,
        missingCapabilities: missing,
        detail: 'no live server connection — the kit was validated but not applied',
      };
      this.remember(result);
      return result;
    }

    const actions: WorldAction[] = [];
    for (const command of commands) {
      actions.push(await this.send(command, `apply ${kit.id}`));
    }
    const ok = actions.every((action) => action.ok);
    const result: KitApplyResult = {
      ok,
      kitId: kit.id,
      commands,
      actions,
      issues,
      missingCapabilities: missing,
      detail: ok
        ? `applied ${kit.name} (${commands.length} commands)`
        : `applied ${kit.name} with ${actions.filter((action) => !action.ok).length} failed command(s)`,
    };
    if (ok) this.current = kit.id;
    this.remember(result);
    return result;
  }

  /**
   * Switch kits: teleport out, reset the arena, then apply the new kit.
   *
   * Used by the hub selection so a player never ends up with a mix of two loadouts.
   */
  async switchTo(
    kitId: string,
    options: { arena?: string; world?: WorldControl; target?: string } = {}
  ): Promise<{ steps: WorldAction[]; result: KitApplyResult }> {
    const steps: WorldAction[] = [];
    if (options.world) {
      if (options.arena) steps.push(await options.world.reset(options.arena));
      steps.push(await options.world.hub());
    } else {
      steps.push({
        ok: false,
        command: '',
        detail: 'no world control attached — arena reset and teleport skipped',
        at: this.now().toISOString(),
      });
    }
    const result = await this.apply(kitId, options.target ?? '@s');
    return { steps, result };
  }

  /**
   * Compare what the player is actually carrying with what the kit says.
   *
   * This is the only honest way to claim a kit was applied: it reads the inventory the server sent
   * back. Missing entries are listed; surprises are listed separately.
   */
  verify(kitId: string, snapshot: InventorySnapshot): {
    ok: boolean;
    missing: string[];
    unexpected: string[];
    detail: string;
  } {
    const kit = this.registry.get(kitId);
    if (!kit) return { ok: false, missing: [], unexpected: [], detail: `unknown kit "${kitId}"` };
    const plan = this.registry.plan(kit.id);
    // Two splash potions of different variants share an item id, so the identity that matters is
    // id + variant; comparing ids alone would report a pot of poison as "the healing potion is here".
    const key = (id: string, potion?: { base: string } | null): string => (potion ? `${id}[${potion.base}]` : id);
    const expected = new Map<string, number>();
    for (const entry of plan.items) {
      const id = key(entry.item.id, entry.item.potion);
      expected.set(id, (expected.get(id) ?? 0) + (entry.item.count ?? 1));
    }
    const actual = new Map<string, number>();
    const bump = (id: string, count: number): void => {
      actual.set(id, (actual.get(id) ?? 0) + count);
    };
    for (const item of snapshot.items) bump(key(item.name, item.potion), item.count);
    for (const armour of snapshot.armour) {
      if (armour) bump(key(armour.name, armour.potion), 1);
    }
    if (snapshot.offhand) bump(key(snapshot.offhand.name, snapshot.offhand.potion), 1);

    const missing: string[] = [];
    for (const [id, count] of expected) {
      const have = actual.get(id) ?? 0;
      if (have < count) missing.push(`${id} x${count - have}`);
    }
    const unexpected = [...actual.keys()].filter((id) => !expected.has(id));
    return {
      ok: missing.length === 0 && unexpected.length === 0,
      missing,
      unexpected,
      detail:
        missing.length === 0 && unexpected.length === 0
          ? `inventory matches ${kit.name}`
          : `inventory differs from ${kit.name}: missing ${missing.join(', ') || 'nothing'}; unexpected ${unexpected.join(', ') || 'nothing'}`,
    };
  }

  private registryProblems(kit: KitDefinition): KitIssue[] {
    return this.registry.problems().filter((issue) => issue.kitId === kit.id);
  }

  private async send(command: string, detail: string): Promise<WorldAction> {
    const at = this.now().toISOString();
    const errors = validateCommand(`/${command}`).filter((issue) => issue.severity === 'error');
    if (errors.length > 0) {
      return { ok: false, command, detail: `not sent, invalid command (${errors[0].message})`, at };
    }
    try {
      const reply = await this.sink!.send(command);
      return { ok: true, command, detail: `${detail}${reply ? ` — ${reply}` : ''}`, at };
    } catch (error) {
      return { ok: false, command, detail: `${detail} — send failed: ${(error as Error).message}`, at };
    }
  }

  private remember(result: KitApplyResult): void {
    this.history.push(result);
    if (this.history.length > 40) this.history.shift();
  }
}

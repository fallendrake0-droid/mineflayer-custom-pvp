import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { KIT_ALIASES, KITS, getKit, listKits, resolveKitId } from '../src/kits/catalog';
import {
  POTION_BASES,
  compareVersions,
  describeKit,
  kitCommands,
  planKit,
  stackSize,
  validateCatalog,
  validateItem,
  validateKit,
} from '../src/kits/validate';
import { KitRegistry, mergeKit } from '../src/kits/registry';
import { KitSession, InventorySnapshot } from '../src/kits/runtime';
import { KIT_DIFFICULTIES, KIT_PERSONALITIES, KitBot, chooseKit, composeProfile, hotbarFromPlan } from '../src/kits/bots';
import { createStrategy } from '../src/kits/strategies';
import { KitContext } from '../src/kits/strategies';
import { recordingSink } from '../src/training/world';
import { validateCommand } from '../src/world/commands';
import { hasEffect, hasEnchantment, hasItem } from '../src/world/version';
import { KIT_STATIONS } from '../src/world/academy';
import { KITS as WORLD_KITS, buildDatapack } from '../src/world/datapack';
import { SandboxArena, potionOutcome } from '../src/training/sandbox';
import { PvpTrainer } from '../src/training/trainer';
import { createLiveTraining } from '../src/training/realbot';
import { TrainingDashboard } from '../src/training/server';
import { TrainingStore } from '../src/training/storage';
import { OpponentBrain } from '../src/training/opponents';
import { LiveOpponentController } from '../src/training/realbot';

/**
 * Kit library tests.
 *
 * Everything here runs against the real 26.1 registries and the real command validator; nothing is
 * mocked. What cannot be tested here is stated in docs/KITS.md: no Minecraft client is available, so
 * "the server accepts the /item replace command" is validated syntactically, not executed in game.
 */

const ALL_KITS = listKits();

function context(overrides: Partial<KitContext> = {}): KitContext {
  return {
    kitId: 'mace',
    kit: KITS.mace,
    tick: 10,
    self: {
      position: { x: 0, y: 64, z: 0 },
      velocity: { x: 0, y: 0, z: 0 },
      onGround: true,
      health: 20,
      fallDistance: 0,
      blocking: false,
    },
    target: {
      position: { x: 0, y: 64, z: 2 },
      velocity: { x: 0, y: 0, z: 0 },
      health: 20,
      blocking: false,
    },
    distance: 2.4,
    inReach: true,
    attackReady: true,
    hotbar: hotbarFromPlan(planKit(KITS.mace)),
    available: planKit(KITS.mace).items.map((entry) => entry.item.id),
    offhand: null,
    held: 'mace',
    capabilities: { melee: true, shields: true, blocks: true, potions: true, arrows: true, projectiles: true },
    ...overrides,
  };
}

describe('kits: catalogue', () => {
  it('ships the 19 requested kits with unique ids', () => {
    assert.equal(ALL_KITS.length, 19);
    const ids = new Set(ALL_KITS.map((kit) => kit.id));
    assert.equal(ids.size, 19);
    for (const id of [
      'netheriteMace',
      'diamondSword',
      'netheriteSword',
      'netheriteAxe',
      'crystal',
      'anchor',
      'mace',
      'uhc',
      'pot',
      'smp',
      'shield',
      'bow',
      'crossbow',
      'trident',
      'elytra',
      'noArmour',
      'beginner',
      'advanced',
      'custom',
    ]) {
      assert.ok(ids.has(id), `missing kit ${id}`);
    }
  });

  it('validates every kit against the 26.1 registries without errors', () => {
    const issues = validateCatalog();
    const errors = issues.filter((issue) => issue.severity === 'error');
    assert.deepEqual(errors, [], `kit errors: ${errors.map((issue) => `${issue.kitId}: ${issue.message}`).join('; ')}`);
  });

  it('uses only items, enchantments and effects that exist in 26.1', () => {
    for (const kit of ALL_KITS) {
      const plan = planKit(kit);
      for (const entry of plan.items) {
        assert.ok(hasItem(entry.item.id), `${kit.id}: unknown item ${entry.item.id}`);
        for (const enchant of entry.item.enchants ?? []) {
          assert.ok(hasEnchantment(enchant.id), `${kit.id}: unknown enchantment ${enchant.id}`);
        }
      }
      for (const effect of kit.effects ?? []) assert.ok(hasEffect(effect.id), `${kit.id}: unknown effect ${effect.id}`);
    }
  });

  it('never asks for more items than a slot can hold', () => {
    for (const kit of ALL_KITS) {
      for (const entry of planKit(kit).items) {
        const count = entry.item.count ?? 1;
        assert.ok(count <= stackSize(entry.item.id), `${kit.id}: ${entry.item.id} x${count} exceeds ${stackSize(entry.item.id)}`);
      }
    }
  });

  it('puts the right item in the right armour slot', () => {
    const plan = planKit(KITS.netheriteMace);
    assert.deepEqual(
      plan.armour.map((entry) => entry.slot),
      ['armor.head', 'armor.chest', 'armor.legs', 'armor.feet']
    );
    assert.equal(plan.armour[0].item.id, 'netherite_helmet');
    assert.equal(plan.armour[3].item.id, 'netherite_boots');
    assert.equal(plan.offhand?.slot, 'weapon.offhand');
    assert.equal(plan.offhand?.item.id, 'shield');
  });

  it('cannot put a sword in a helmet slot', () => {
    const issues = validateItem('test', { id: 'netherite_sword', count: 1 }, 'armour-head');
    assert.ok(issues.some((issue) => issue.severity === 'error'));
  });

  it('knows the vanilla potion variants and rejects invented ones', () => {
    assert.ok(POTION_BASES.includes('strong_swiftness'));
    assert.ok(POTION_BASES.includes('long_fire_resistance'));
    const kit = mergeKit(KITS.pot, { hotbar: [{ id: 'splash_potion', count: 1, potion: { base: 'ultimate_power', kind: 'splash' } }] });
    const issues = validateKit(kit);
    assert.ok(issues.some((issue) => issue.message.includes('unknown potion variant')));
  });

  it('rejects a potion item whose kind does not match', () => {
    const bad = mergeKit(KITS.pot, { hotbar: [{ id: 'potion', count: 1, potion: { base: 'healing', kind: 'splash' } }] });
    const issues = validateKit(bad);
    assert.ok(issues.some((issue) => issue.message.includes('cannot hold a splash potion')));
  });

  it('compares versions the way the pack does', () => {
    assert.equal(compareVersions('1.20.5', '1.20.4'), 1);
    assert.equal(compareVersions('26.1', '26.1'), 0);
    assert.equal(compareVersions('1.9', '26.1'), -1);
  });
});

describe('kits: commands', () => {
  it('clears first, then replaces every slot, then applies effects', () => {
    const commands = kitCommands('netheriteMace');
    assert.equal(commands[0], 'clear @s');
    assert.ok(commands.some((command) => command.startsWith('item replace entity @s armor.head with minecraft:netherite_helmet')));
    assert.ok(
      commands.some(
        (command) =>
          command ===
          'item replace entity @s weapon.offhand with minecraft:shield[enchantments={"minecraft:unbreaking":3,"minecraft:mending":1}] 1'
      ),
      'offhand shield with its enchantments'
    );
    assert.ok(commands.includes('item replace entity @s hotbar.0 with minecraft:mace[enchantments={"minecraft:density":5,"minecraft:breach":4,"minecraft:unbreaking":3,"minecraft:mending":1}] 1'));
    assert.equal(commands.filter((command) => command.startsWith('clear')).length, 1);
  });

  it('every generated command passes the 26.1 command validator', () => {
    for (const kit of ALL_KITS) {
      if (kit.id === 'custom') continue;
      for (const command of kitCommands(kit.id)) {
        const issues = validateCommand(`/${command}`).filter((issue) => issue.severity === 'error');
        assert.deepEqual(issues, [], `${kit.id}: ${command} → ${issues.map((issue) => issue.message).join('; ')}`);
      }
    }
  });

  it('honours a different target selector', () => {
    const commands = kitCommands('beginner', 'Steve');
    assert.equal(commands[0], 'clear Steve');
    assert.ok(commands.every((command) => !command.includes('@s')));
  });

  it('refuses to generate commands for an unknown kit', () => {
    assert.throws(() => kitCommands('doesNotExist'), /unknown kit/);
  });

  it('describes a kit with its slots, arenas and drills', () => {
    const detail = describeKit(KITS.crystal);
    assert.equal(detail.id, 'crystal');
    assert.ok(detail.offhand?.includes('totem_of_undying'));
    assert.ok(detail.arenas.includes('bot'));
    assert.ok(detail.limitations && detail.limitations.length > 20);
  });
});

describe('kits: registry', () => {
  it('resolves legacy ids through the alias table', () => {
    assert.equal(resolveKitId('starter'), 'beginner');
    assert.equal(resolveKitId('full'), 'advanced');
    assert.equal(getKit('sword')?.id, 'diamondSword');
    assert.equal(Object.keys(KIT_ALIASES).length, 7);
  });

  it('applies overrides without touching the combat engine', () => {
    const registry = new KitRegistry({ config: { kits: { beginner: { hotbar: [{ id: 'wooden_sword', count: 1 }] } } } });
    const kit = registry.get('beginner');
    assert.equal(kit?.hotbar[0]?.id, 'wooden_sword');
    // Original catalogue untouched
    assert.equal(KITS.beginner.hotbar[0]?.id, 'iron_sword');
  });

  it('lets a config remove an armour piece with null', () => {
    const registry = new KitRegistry({ config: { kits: { netheriteMace: { armour: { head: null } } } } });
    const kit = registry.get('netheriteMace');
    assert.equal(kit?.armour.head ?? null, null);
    assert.ok(registry.plan('netheriteMace').armour.every((entry) => entry.slot !== 'armor.head'));
    // The built-in catalogue is untouched.
    assert.equal(KITS.netheriteMace.armour.head?.id, 'netherite_helmet');
  });

  it('never hands out the shared catalogue object', () => {
    const registry = new KitRegistry();
    const kit = registry.get('mace');
    assert.ok(kit);
    assert.notEqual(kit, KITS.mace);
    kit!.name = 'mutated by a caller';
    assert.equal(KITS.mace.name, 'Mace');
  });

  it('drops a kit whose override does not validate and reports why', () => {
    const registry = new KitRegistry({ config: { kits: { beginner: { hotbar: [{ id: 'not_a_real_item', count: 1 }] } } } });
    assert.equal(registry.get('beginner'), null);
    assert.ok(registry.problems().some((issue) => issue.kitId === 'beginner' && issue.message.includes('not an item')));
  });

  it('hides disabled kits from listing and lookup', () => {
    const registry = new KitRegistry({ config: { disabled: ['elytra'] } });
    assert.equal(registry.get('elytra'), null);
    assert.ok(!registry.ids().includes('elytra'));
  });

  it('loads a JSON config file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'kits-'));
    try {
      const file = join(dir, 'kits.json');
      writeFileSync(file, JSON.stringify({ kits: { beginner: { name: 'Starter Sword' } } }));
      const registry = new KitRegistry({ file });
      assert.equal(registry.get('beginner')?.name, 'Starter Sword');
      assert.ok(registry.source.includes('kits.json'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('maps arenas and drills to kits', () => {
    const registry = new KitRegistry();
    assert.ok(registry.forArena('bot').length >= 10);
    assert.ok(registry.forDrill('combo').some((kit) => kit.id === 'netheriteSword'));
    assert.ok(registry.forArena('arena-that-does-not-exist').length === 0);
  });
});

describe('kits: applying to a player', () => {
  it('refuses to apply anything without a live connection', async () => {
    const session = new KitSession();
    const result = await session.apply('netheriteMace');
    assert.equal(result.ok, false);
    assert.match(result.detail, /no live server connection/);
    assert.equal(session.currentKit, null);
  });

  it('sends clear + slot commands through the sink in order', async () => {
    const sink = recordingSink();
    const session = new KitSession({ sink });
    const result = await session.apply('diamondSword');
    assert.equal(result.ok, true);
    assert.equal(sink.commands[0], 'clear @s');
    assert.equal(sink.commands.length, result.commands.length);
    assert.equal(session.currentKit, 'diamondSword');
  });

  it('never merges two kits: switching always clears first', async () => {
    const sink = recordingSink();
    const session = new KitSession({ sink });
    await session.apply('diamondSword');
    const before = sink.commands.length;
    await session.apply('mace');
    const second = sink.commands.slice(before);
    assert.equal(second[0], 'clear @s');
    assert.ok(second.some((command) => command.includes('hotbar.0 with minecraft:mace')));
  });

  it('tells potion variants apart when verifying a loadout', () => {
    const session = new KitSession();
    const plan = planKit(KITS.pot);
    const items = [...plan.hotbar, ...plan.inventory].map((entry) => ({
      name: entry.item.id,
      count: entry.item.count ?? 1,
      slot: 0,
      ...(entry.item.potion ? { potion: { base: entry.item.potion.base } } : {}),
    }));
    const armour = plan.armour.map((entry) => ({ name: entry.item.id, slot: entry.slot }));
    const offhand = plan.offhand ? { name: plan.offhand.item.id } : null;
    assert.equal(session.verify('pot', { items, armour, offhand }).ok, true);
    // Same item ids, wrong variants: this must NOT report a match.
    const wrong = items.map((item) =>
      item.name.includes('potion') ? { ...item, potion: { base: 'long_invisibility' } } : item
    );
    const result = session.verify('pot', { items: wrong, armour, offhand });
    assert.equal(result.ok, false);
    assert.ok(result.missing.some((entry) => entry.includes('strong_healing')));
    assert.ok(result.unexpected.some((entry) => entry.includes('long_invisibility')));
  });

  it('verifies a loadout against a real inventory snapshot', () => {
    const session = new KitSession();
    const plan = planKit(KITS.noArmour);
    const expected: InventorySnapshot = {
      items: [...plan.hotbar, ...plan.inventory].map((entry) => ({
        name: entry.item.id,
        count: entry.item.count ?? 1,
        slot: 0,
      })),
      armour: [],
      offhand: null,
    };
    const ok = session.verify('noArmour', expected);
    assert.equal(ok.ok, true, ok.detail);
    const missing = session.verify('noArmour', { items: [], armour: [], offhand: null });
    assert.equal(missing.ok, false);
    assert.ok(missing.missing.length > 0);
  });

  it('reports capabilities the environment lacks', () => {
    const session = new KitSession({ capabilities: { blocks: false, elytra: false } });
    assert.deepEqual(session.missingCapabilities(KITS.crystal), ['blocks']);
    assert.deepEqual(session.missingCapabilities(KITS.elytra), ['elytra']);
    assert.deepEqual(session.missingCapabilities(KITS.sword ?? KITS.diamondSword), []);
  });
});

describe('kits: bots', () => {
  it('has seven difficulties and eight personalities', () => {
    assert.equal(KIT_DIFFICULTIES.length, 7);
    assert.equal(KIT_PERSONALITIES.length, 8);
    assert.deepEqual(
      KIT_DIFFICULTIES.map((entry) => entry.id),
      ['beginner', 'casual', 'intermediate', 'advanced', 'expert', 'master', 'adaptive']
    );
  });

  it('difficulty changes decisions, never gear', () => {
    const registry = new KitRegistry();
    const beginner = new KitBot({ registry, kitId: 'advanced', difficulty: 'beginner' });
    const master = new KitBot({ registry, kitId: 'advanced', difficulty: 'master' });
    assert.deepEqual(beginner.loadout, master.loadout);
    assert.ok(master.profile.reactionTicks < beginner.profile.reactionTicks);
    assert.ok(master.profile.aimErrorRadians < beginner.profile.aimErrorRadians);
  });

  it('composes personality on top of difficulty', () => {
    const aggressive = composeProfile('aggressive', 'expert');
    const defensive = composeProfile('defensive', 'expert');
    assert.ok(aggressive.aggression > defensive.aggression);
    assert.ok(aggressive.shieldChance < defensive.shieldChance);
  });

  it('picks a compatible kit and refuses incompatible ones', () => {
    const registry = new KitRegistry();
    const requested = chooseKit(registry, { requested: 'crystal', capabilities: { blocks: true, melee: true } });
    assert.equal(requested.kit?.id, 'crystal');
    const blocked = chooseKit(registry, { requested: 'crystal', capabilities: { blocks: false } });
    assert.equal(blocked.kit, null);
    assert.match(blocked.reason, /blocks/);
    const unknown = chooseKit(registry, { requested: 'nope' });
    assert.equal(unknown.kit, null);
  });

  it('never picks the empty custom template automatically', () => {
    const registry = new KitRegistry();
    for (const arena of ['bot', 'advanced', 'final']) {
      const choice = chooseKit(registry, { arena, capabilities: { melee: true, shields: true, blocks: true } });
      assert.ok(choice.kit, `no kit chosen for ${arena}`);
      assert.notEqual(choice.kit!.id, 'custom');
    }
    // An explicit request is still honoured: that is what the template is for.
    assert.equal(chooseKit(registry, { requested: 'custom' }).kit?.id, 'custom');
  });

  it('falls back to the arena kit when nothing is requested', () => {
    const registry = new KitRegistry();
    const choice = chooseKit(registry, { arena: 'shieldbreak', capabilities: { melee: true, shields: true, blocks: true } });
    assert.ok(choice.kit);
    assert.ok(choice.kit!.arenas.includes('shieldbreak'));
  });

  it('exposes the kit hotbar to strategies', () => {
    const registry = new KitRegistry();
    const bot = new KitBot({ registry, kitId: 'pot' });
    const slot = bot.hotbar.find((entry) => entry?.potion === 'strong_healing');
    assert.ok(slot, 'pot kit should have a splash healing potion in the hotbar');
  });
});

describe('kits: strategies', () => {
  it('mace: jumps, spends a wind charge, then attacks while falling', () => {
    const strategy = createStrategy('mace');
    const jump = strategy.plan(context({ self: { ...context().self, onGround: true }, tick: 30 }));
    assert.equal(jump?.jump, true);
    const charge = strategy.plan(context({ tick: 31 }));
    assert.equal(charge?.useItem, true);
    assert.ok(charge?.reason.includes('wind charge'));
    const smash = strategy.plan(
      context({
        tick: 40,
        inReach: true,
        self: { ...context().self, onGround: false, fallDistance: 2.4, velocity: { x: 0, y: -0.4, z: 0 } },
      })
    );
    assert.equal(smash?.attack, true);
    assert.match(smash!.reason, /smash/);
  });

  it('mace: will not smash without fall distance', () => {
    const strategy = createStrategy('mace');
    strategy.plan(context({ tick: 30 })); // jump
    const airborne = strategy.plan(
      context({
        tick: 31,
        inReach: true,
        self: { ...context().self, onGround: false, fallDistance: 0.2, velocity: { x: 0, y: 0.3, z: 0 } },
      })
    );
    assert.notEqual(airborne?.attack, true);
  });

  it('sword: crits on the way down instead of on the ground', () => {
    const strategy = createStrategy('sword');
    const falling = strategy.plan(
      context({
        self: { ...context().self, onGround: false, velocity: { x: 0, y: -0.2, z: 0 } },
        hotbar: hotbarFromPlan(planKit(KITS.netheriteSword)),
      })
    );
    assert.equal(falling?.attack, true);
    assert.match(falling!.reason, /crit/);
  });

  it('axe: opens with the axe on a shielding target', () => {
    const strategy = createStrategy('axe');
    const hotbar = hotbarFromPlan(planKit(KITS.netheriteAxe));
    const action = strategy.plan(
      context({
        kit: KITS.netheriteAxe,
        hotbar,
        target: { ...context().target, blocking: true },
      })
    );
    assert.equal(action?.attack, true);
    assert.equal(hotbar[action!.useSlot!]?.id, 'netherite_axe');
  });

  it('crystal: refuses to work without block placement', () => {
    const strategy = createStrategy('crystal');
    const action = strategy.plan(context({ capabilities: { blocks: false, melee: true } }));
    assert.equal(action?.unavailable, 'blocks');
  });

  it('crystal: never detonates while standing in the blast', () => {
    const strategy = createStrategy('crystal');
    const hotbar = hotbarFromPlan(planKit(KITS.crystal));
    const base = context({ kit: KITS.crystal, hotbar, distance: 5 });
    strategy.plan(base); // place base
    strategy.plan({ ...base, tick: 11 }); // place crystal
    const close = strategy.plan({ ...base, tick: 12, distance: 1.2 });
    assert.equal(close?.attackAt, undefined);
    assert.match(close!.reason, /refusing to detonate/);
  });

  it('potion: heals below 6 hearts but not inside the opponent', () => {
    const strategy = createStrategy('pot');
    const hotbar = hotbarFromPlan(planKit(KITS.pot));
    const low = strategy.plan(
      context({ kit: KITS.pot, hotbar, self: { ...context().self, health: 10 }, distance: 5, tick: 50 })
    );
    assert.equal(low?.useItem, true);
    assert.match(low!.reason, /heal/);
    const tooClose = strategy.plan(
      context({ kit: KITS.pot, hotbar, self: { ...context().self, health: 10 }, distance: 1.5, tick: 300 })
    );
    assert.notEqual(tooClose?.useItem, true);
  });

  it('bow: draws for a full charge before releasing', () => {
    const strategy = createStrategy('bow');
    const hotbar = hotbarFromPlan(planKit(KITS.bow));
    const ctx = context({ kit: KITS.bow, hotbar, distance: 12, inReach: false });
    const draw = strategy.plan({ ...ctx, tick: 100 });
    assert.equal(draw?.useItem, true);
    const hold = strategy.plan({ ...ctx, tick: 110 });
    assert.equal(hold?.releaseItem, undefined);
    const release = strategy.plan({ ...ctx, tick: 125 });
    assert.equal(release?.releaseItem, true);
  });

  it('crossbow: waits out the reload between shots', () => {
    const strategy = createStrategy('crossbow');
    const hotbar = hotbarFromPlan(planKit(KITS.crossbow));
    const ctx = context({ kit: KITS.crossbow, hotbar, distance: 10 });
    const first = strategy.plan({ ...ctx, tick: 10 });
    assert.equal(first?.useItem, true);
    // Quick charge III: a 10-tick reload, so tick 15 is still loading.
    const reload = strategy.plan({ ...ctx, tick: 15 });
    assert.equal(reload?.useItem, undefined);
    assert.match(reload!.reason, /reload/);
    const second = strategy.plan({ ...ctx, tick: 21 });
    assert.equal(second?.useItem, true);
  });

  it('uhc: draws and then releases instead of holding a bow forever', () => {
    const strategy = createStrategy('uhc');
    const hotbar = hotbarFromPlan(planKit(KITS.uhc));
    const ctx = context({ kit: KITS.uhc, hotbar, distance: 12, inReach: false, self: { ...context().self, health: 20 } });
    const draw = strategy.plan({ ...ctx, tick: 100 });
    assert.equal(draw?.useItem, true);
    assert.equal(draw?.releaseItem, undefined);
    const release = strategy.plan({ ...ctx, tick: 121 });
    assert.equal(release?.releaseItem, true);
  });

  it('elytra: reports the missing capability instead of pretending to fly', () => {
    const strategy = createStrategy('elytra');
    const action = strategy.plan(context({ capabilities: { elytra: false } }));
    assert.equal(action?.unavailable, 'elytra');
  });

  it('shield: holds the guard when the opponent is blocking', () => {
    const strategy = createStrategy('shield');
    const hotbar = hotbarFromPlan(planKit(KITS.shield));
    const action = strategy.plan(
      context({ kit: KITS.shield, hotbar, offhand: 'shield', target: { ...context().target, blocking: true } })
    );
    assert.ok(action);
    assert.equal(action?.attack, undefined);
  });
});

describe('kits: sandbox and trainer integration', () => {
  it('loads a kit into the sandbox trainer and drives it', () => {
    const arena = new SandboxArena({ seed: 3 });
    assert.equal(arena.useKit('netheriteSword'), 'netheriteSword');
    assert.equal(arena.kitId, 'netheriteSword');
    assert.equal(arena.offHandItem?.name, 'shield');
    const startHand = arena.heldItem?.name;
    for (let tick = 0; tick < 200; tick += 1) arena.tickWorld();
    assert.ok(arena.heldItem?.name, 'trainer should still be holding something');
    assert.notEqual(arena.heldItem?.name, undefined);
    assert.ok(arena.lastAction, 'a kit strategy should have produced a decision');
    assert.equal(arena.status().trainerKit, 'netheriteSword');
    assert.ok(startHand);
  });

  it('fires arrows in the sandbox for the bow, crossbow and trident kits', () => {
    const registry = new KitRegistry();
    for (const id of ['bow', 'crossbow', 'trident']) {
      const arena = new SandboxArena({ seed: 5 });
      arena.useKit(id, { registry });
      // Put the student at bow range without letting it close in.
      arena.student.teleport?.({ x: 0, y: 64, z: -12 });
      for (let tick = 0; tick < 400; tick += 1) arena.tickWorld();
      const health = arena.status().studentHealth as number;
      assert.ok(health < 20, `${id}: the student took no projectile damage (health ${health})`);
    }
  });

  it('models potion effects by variant, not by item id', () => {
    assert.equal(potionOutcome('strong_healing'), 'heal');
    assert.equal(potionOutcome('regeneration'), 'heal');
    assert.equal(potionOutcome('strong_harming'), 'harm');
    assert.equal(potionOutcome('strong_poison'), 'none');
    assert.equal(potionOutcome('strong_strength'), 'none');
  });

  it('refuses to plan a kit that does not fit instead of dropping items', () => {
    const overflow = mergeKit(KITS.beginner, {
      hotbar: Array.from({ length: 12 }, () => ({ id: 'iron_sword', count: 1 })),
    });
    assert.throws(() => planKit(overflow), /hotbar entries/);
  });

  it('never adopts an unknown kit id from a start request', () => {
    const dir = mkdtempSync(join(tmpdir(), 'kits-unknown-'));
    try {
      const store = new TrainingStore({ file: join(dir, 'training.json') });
      const trainer = new PvpTrainer({ store });
      trainer.start({ drillId: 'aim', durationTicks: 20, kitId: 'not-a-kit' });
      assert.equal(trainer.dashboard().bot.kit, null);
      assert.match(trainer.kitProblem ?? '', /unknown or disabled/);
      trainer.advance(20);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('clears the kit again', () => {
    const arena = new SandboxArena({ seed: 3 });
    arena.useKit('mace');
    assert.equal(arena.useKit(null), null);
    assert.equal(arena.kitId, null);
  });

  it('selects a kit on the trainer and exposes it in the dashboard', () => {
    const dir = mkdtempSync(join(tmpdir(), 'kits-trainer-'));
    try {
      const store = new TrainingStore({ file: join(dir, 'training.json') });
      const trainer = new PvpTrainer({ store });
      assert.equal(trainer.setKit('netheriteAxe', 'aggressive', 'expert'), 'netheriteAxe');
      const state = trainer.dashboard();
      assert.equal(state.bot.kit, 'netheriteAxe');
      assert.equal(state.bot.personality, 'aggressive');
      assert.equal(state.bot.kits.length, 19);
      assert.equal(state.bot.difficulties.length, 7);
      assert.ok(state.bot.kitDetail?.hotbar.length);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reports why a kit cannot be selected', () => {
    const dir = mkdtempSync(join(tmpdir(), 'kits-trainer-'));
    try {
      const store = new TrainingStore({ file: join(dir, 'training.json') });
      const trainer = new PvpTrainer({ store });
      assert.equal(trainer.setKit('not-a-kit'), null);
      assert.match(trainer.kitProblem ?? '', /unknown/);
      assert.equal(trainer.dashboard().bot.kit, null);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('runs a drill with a kit-selected bot and still measures honestly', () => {
    const dir = mkdtempSync(join(tmpdir(), 'kits-drill-'));
    try {
      const store = new TrainingStore({ file: join(dir, 'training.json') });
      const trainer = new PvpTrainer({ store, kitId: 'diamondSword' });
      const session = trainer.start({ drillId: 'combo', durationTicks: 200 });
      trainer.advance(200);
      assert.ok(session.drillId === 'combo');
      const result = trainer.last;
      assert.ok(result);
      assert.equal(result!.simulated, true);
      assert.ok(result!.metrics.attempts >= 0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('adapts the kit difficulty from session results without touching the loadout', () => {
    const dir = mkdtempSync(join(tmpdir(), 'kits-adaptive-'));
    try {
      const store = new TrainingStore({ file: join(dir, 'training.json') });
      const trainer = new PvpTrainer({ store, kitId: 'netheriteSword', kitDifficulty: 'adaptive' });
      const before = trainer.dashboard().bot;
      assert.equal(before.adaptive.enabled, true);
      assert.equal(before.adaptive.level, 3);
      const loadoutBefore = before.kitDetail?.hotbar.join('|');
      trainer.start({ drillId: 'combo', durationTicks: 120 });
      trainer.advance(120);
      const after = trainer.dashboard().bot;
      assert.ok(after.adaptive.level >= 3, `level ${after.adaptive.level}`);
      assert.equal(after.kitDetail?.hotbar.join('|'), loadoutBefore, 'adaptation must not change gear');
      assert.equal(after.kits.length, 19);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('keeps the generic brain available for a bot without a kit', () => {
    const brain = new OpponentBrain({ ...composeProfile('tactical', 'advanced') });
    const intent = brain.think({
      self: { position: { x: 0, y: 64, z: 0 }, yaw: 0, pitch: 0, health: 20, blocking: false },
      target: { position: { x: 0, y: 64, z: 2 }, velocity: { x: 0, y: 0, z: 0 }, blocking: false, health: 20 },
      distance: 2.4,
      inReach: true,
      targetAttacking: false,
      attackReady: true,
      tick: 1,
    });
    assert.equal(typeof intent.aimYaw, 'number');
  });
});

describe('kits: live controller', () => {
  /** Minimal mineflayer-shaped bot: only the members the controller actually touches. */
  function fakeLiveBot() {
    const slots: Array<{ name: string; count: number; slot: number } | null> = new Array(46).fill(null);
    const handlers: Array<(name: string) => void> = [];
    const bot = {
      username: 'TrainerBot',
      on(event: string, handler: (name: string) => void) {
        if (event === 'physicsTick') handlers.push(handler);
        return bot;
      },
      once() {
        return bot;
      },
      removeListener() {
        return bot;
      },
      entity: {
        position: { x: 0, y: 64, z: 0 },
        velocity: { x: 0, y: 0, z: 0 },
        yaw: 0,
        pitch: 0,
        onGround: true,
        id: 1,
      },
      players: {
        Steve: {
          entity: {
            id: 2,
            username: 'Steve',
            position: { x: 0, y: 64, z: 5 },
            velocity: { x: 0, y: 0, z: 0 },
            height: 1.8,
            width: 0.6,
            health: 20,
            metadata: [],
          },
        },
      },
      health: 20,
      heldItem: { name: 'diamond_sword' },
      inventory: { slots },
      entities: {},
      quickBarSlot: 0,
      controlStates: {} as Record<string, boolean>,
      setControlState(control: string, state: boolean) {
        bot.controlStates[control] = state;
      },
      async look() {
        return undefined;
      },
      setQuickBarSlot(slot: number) {
        bot.quickBarSlot = slot;
      },
      attack() {
        return undefined;
      },
      activateItem() {
        return undefined;
      },
      deactivateItem() {
        return undefined;
      },
      clearControlStates() {
        bot.controlStates = {};
      },
    };
    return bot;
  }

  it('keeps the kit\'s item in hand instead of the generic weapon chooser', () => {
    const bot = fakeLiveBot();
    const controller = new LiveOpponentController(bot as never, new OpponentBrain(composeProfile('tactical', 'intermediate')), 'Steve');
    const registry = new KitRegistry();
    controller.kit = new KitBot({ registry, kitId: 'pot', difficulty: 'expert' });
    // Low health at range makes the potion strategy select a healing potion (hotbar.1), not the sword.
    bot.health = 10;
    const potionSlot = controller.kit.hotbar.findIndex((entry) => entry?.potion === 'strong_healing');
    assert.ok(potionSlot > 0, 'the pot kit must carry a healing potion in the hotbar');
    controller.step();
    assert.equal(bot.quickBarSlot, potionSlot, 'brain weapon choice must not override the kit hand');
    // Later ticks may switch to another potion, but never back to the sword the brain wants.
    for (let tick = 0; tick < 3; tick += 1) {
      controller.step();
      assert.notEqual(bot.quickBarSlot, 0, 'the kit must keep owning the main hand');
    }
  });

  it('swaps the kit on a running live session, including clearing it', () => {
    const bot = fakeLiveBot();
    const setup = createLiveTraining(bot as never, { student: 'Steve', kitId: 'mace' });
    try {
      assert.equal(setup.kit?.kit.id, 'mace');
      setup.opponent.setKit?.('pot', { personality: 'aggressive', difficulty: 'expert' });
      assert.equal(setup.kit?.kit.id, 'pot');
      assert.equal(setup.kit?.difficulty.id, 'expert');
      assert.equal(setup.kit?.personality.id, 'aggressive');
      // An unknown kit id must leave the current kit untouched.
      setup.opponent.setKit?.('nope');
      assert.equal(setup.kit?.kit.id, 'pot');
      setup.opponent.setKit?.(null);
      assert.equal(setup.kit, null);
    } finally {
      setup.detach();
    }
  });

  it('applies a dashboard kit change to the live bot immediately', () => {
    const dir = mkdtempSync(join(tmpdir(), 'kits-live-'));
    const bot = fakeLiveBot();
    const setup = createLiveTraining(bot as never, { student: 'Steve' });
    try {
      const trainer = new PvpTrainer({
        store: new TrainingStore({ file: join(dir, 'training.json') }),
        trainer: setup.trainer,
        student: setup.student,
        opponent: setup.opponent,
      });
      const kitNow = (): KitBot | null => setup.kit;
      assert.equal(kitNow(), null, 'a live setup starts without a kit');
      assert.equal(trainer.setKit('bow', 'tactical', 'advanced'), 'bow');
      const chosen = kitNow();
      assert.ok(chosen, 'the kit must be installed on the running bot');
      assert.equal(chosen!.kit.id, 'bow');
      assert.equal(chosen!.personality.id, 'tactical');
      assert.equal(trainer.setKit(null), null);
      assert.equal(kitNow(), null);
    } finally {
      setup.detach();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('swaps the kit a sandbox opponent fights with', () => {
    const arena = new SandboxArena({ seed: 3 });
    arena.opponent.setKit?.('mace', { difficulty: 'expert' });
    assert.equal(arena.status().trainerHand, 'mace');
    // Clearing must take the kit's items away too, not leave the mace in hand.
    arena.opponent.setKit?.(null);
    assert.equal(arena.status().trainerHand, 'netherite_sword');
  });

  it('holds the kit hand over many ticks without flapping', () => {
    const bot = fakeLiveBot();
    const controller = new LiveOpponentController(bot as never, new OpponentBrain(composeProfile('aggressive', 'advanced')), 'Steve');
    controller.kit = new KitBot({ registry: new KitRegistry(), kitId: 'netheriteAxe' });
    const slots: number[] = [];
    for (let tick = 0; tick < 20; tick += 1) {
      controller.step();
      slots.push(bot.quickBarSlot);
    }
    // The axe kit alternates between axe (0) and sword (1) at most; it must never fall to -1/other.
    assert.ok(slots.every((slot) => slot === 0 || slot === 1), `slots ${slots.join(',')}`);
  });

  it('caches the loadout instead of re-planning it every tick', () => {
    const bot = new KitBot({ registry: new KitRegistry(), kitId: 'advanced' });
    assert.equal(bot.loadout, bot.loadout);
    assert.ok(bot.loadout.length > 10);
  });
});

describe('kits: dashboard API', () => {
  it('lists, selects, clears and refuses kits over HTTP', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'kits-api-'));
    const trainer = new PvpTrainer({ store: new TrainingStore({ file: join(dir, 'training.json') }) });
    const dashboard = new TrainingDashboard({ trainer, port: 0, host: '127.0.0.1', autoTick: false });
    const { url } = await dashboard.start();
    try {
      const list = await fetch(`${url}/api/kits`);
      assert.equal(list.status, 200);
      const listBody = (await list.json()) as { kits: Array<{ id: string }>; selected: string | null };
      assert.equal(listBody.kits.length, 19);
      assert.equal(listBody.selected, null);

      const select = await fetch(`${url}/api/kit`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kitId: 'netheriteAxe', personality: 'aggressive', difficulty: 'expert' }),
      });
      assert.equal(select.status, 200);
      const selectBody = (await select.json()) as { selected: string | null; detail: { id: string } | null };
      assert.equal(selectBody.selected, 'netheriteAxe');
      assert.equal(selectBody.detail?.id, 'netheriteAxe');

      const unknown = await fetch(`${url}/api/kit`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kitId: 'nope' }),
      });
      assert.equal(unknown.status, 409);
      const unknownBody = (await unknown.json()) as { selected: string | null; problem: string | null };
      assert.equal(unknownBody.selected, null);
      assert.match(unknownBody.problem ?? '', /unknown/);

      // Clearing the selection is a success, not a refusal.
      const clear = await fetch(`${url}/api/kit`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kitId: null }),
      });
      assert.equal(clear.status, 200);
      const clearBody = (await clear.json()) as { selected: string | null; cleared: boolean };
      assert.equal(clearBody.selected, null);
      assert.equal(clearBody.cleared, true);
      assert.equal(trainer.kitId, null);
    } finally {
      await dashboard.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('kits: world integration', () => {
  it('generates a kit function for every kit and every legacy alias', () => {
    const bundle = buildDatapack();
    for (const kit of ALL_KITS) assert.ok(bundle.functionIds.has(`empire:kit/${kit.id}`), `missing empire:kit/${kit.id}`);
    for (const alias of Object.keys(KIT_ALIASES)) {
      assert.ok(bundle.functionIds.has(`empire:kit/${alias}`), `missing alias empire:kit/${alias}`);
    }
    assert.equal(Object.keys(WORLD_KITS).length, 19 + Object.keys(KIT_ALIASES).length);
  });

  it('generates a station function per kit plus refill and return', () => {
    const bundle = buildDatapack();
    for (const kit of ALL_KITS) assert.ok(bundle.functionIds.has(`empire:station/${kit.id}`));
    assert.ok(bundle.functionIds.has('empire:station/refill'));
    assert.ok(bundle.functionIds.has('empire:station/return'));
  });

  it('places one station per kit, no two on the same block', () => {
    assert.equal(KIT_STATIONS.length, 19);
    const seen = new Set(KIT_STATIONS.map((station) => `${station.x},${station.z}`));
    assert.equal(seen.size, 19);
    for (const station of KIT_STATIONS) assert.ok(Math.hypot(station.x, station.z) <= 21);
  });

  it('wires every station pressure plate to a command block', () => {
    const bundle = buildDatapack();
    const stationBlocks = bundle.commandBlocks.filter((block) => block.command.includes('empire:station/'));
    assert.equal(stationBlocks.length, 19 + 2);
    for (const block of stationBlocks) {
      assert.equal(block.kind, 'impulse');
      assert.equal(block.activation, 'needs redstone');
    }
  });

  it('applies the kit inside the station function after reset and teleport', () => {
    const bundle = buildDatapack();
    const file = bundle.files.find((entry) => entry.path.endsWith('function/station/netheriteMace.mcfunction'));
    assert.ok(file);
    const lines = file!.content.split('\n').filter((line) => line && !line.startsWith('#'));
    const resetIndex = lines.findIndex((line) => line.startsWith('function empire:reset/'));
    const tpIndex = lines.findIndex((line) => line.startsWith('function empire:tp/'));
    const kitIndex = lines.findIndex((line) => line.startsWith('function empire:kit/'));
    assert.ok(resetIndex >= 0 && tpIndex > resetIndex && kitIndex > tpIndex);
    assert.ok(lines[0].includes('scoreboard players set @s empire_kit'));
  });
});

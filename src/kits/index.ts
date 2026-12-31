/**
 * Kit library.
 *
 * Public entry point for the kit catalogue, the registry, validation, the bot strategies and the
 * runtime that applies a kit to a real player.
 */

export * from './types';
export { KITS, KIT_ALIASES, getKit, listKits, kitForDrill, resolveKitId } from './catalog';
export {
  POTION_BASES,
  compareVersions,
  componentString,
  describeKit,
  itemStackCommandPart,
  kitCommands,
  knownEffectIds,
  planKit,
  stackSize,
  validateCatalog,
  validateItem,
  validateKit,
} from './validate';
export { KitRegistry, defaultKits, mergeKit, resetDefaultKits, builtInKit } from './registry';
export type { KitConfig, KitRegistryOptions, DeepPartial } from './registry';
export {
  KIT_DIFFICULTIES,
  KIT_PERSONALITIES,
  KitBot,
  chooseKit,
  composeProfile,
  difficultyById,
  hotbarFromPlan,
  kitItemIds,
  personalityById,
} from './bots';
export type { KitBotDecision, KitBotOptions, KitChoice, KitDifficulty, KitPersonality } from './bots';
export { createStrategy, findSlot, strategyIds } from './strategies';
export type { KitAction, KitContext, KitHotbarEntry, KitStrategy } from './strategies';
export { KitSession } from './runtime';
export type { InventorySnapshot, KitApplyResult, KitSessionOptions } from './runtime';

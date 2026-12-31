/**
 * Version-safe access to entity metadata.
 *
 * The `metadata` array on a prismarine entity is indexed by a version-specific data
 * value layout, which is why hard-coded indices are a recurring source of bugs
 * (`bot.util.entity.isOffHandActive()` in mineflayer-util-plugin reads index 6, which is
 * `pose` since 1.20, so shield detection silently fails on modern versions).
 *
 * The resolver below prefers the authoritative layout that ships with
 * `minecraft-data`/`prismarine-registry` (`entitiesByName.player.metadataKeys`) and only
 * falls back to a version-range table when the data does not describe metadata keys.
 */

/** Hand-state bit flags used by 1.9+ living entities. */
export const HAND_STATE_FLAGS = Object.freeze({
  /** The entity is using (holding right click) an item. */
  handActive: 0x01,
  /** The used item is in the off-hand. */
  offhandActive: 0x02,
  /** Riptide spin attack in progress. */
  riptide: 0x04,
});

/** 1.8 entity flags bit that means "using an item". */
const LEGACY_USING_ITEM_FLAG = 0x10;

/** Minimal shape of the parts of `prismarine-registry` we depend on. */
export interface RegistryLike {
  version?: { version?: number; minecraftVersion?: string };
  entitiesByName?: Record<string, { metadataKeys?: string[] | null } | undefined>;
}

export interface HandStateLayout {
  /** Index into `entity.metadata`, or `-1` when unknown. */
  readonly index: number;
  /** `'bitflags'` for 1.9+ hand-state flags, `'legacy-flags'` for 1.8 entity flags. */
  readonly kind: 'bitflags' | 'legacy-flags' | 'unknown';
  /** Where the index came from, for diagnostics. */
  readonly source: 'registry' | 'version-table' | 'none';
}

const UNKNOWN_LAYOUT: HandStateLayout = Object.freeze({ index: -1, kind: 'unknown', source: 'none' });

/**
 * Fallback layout table. Indices describe where the hand-state / entity-flags value lives.
 *
 * - 1.8: entity flags live at index 0 (bit 0x10 = using item), there is no off-hand.
 * - 1.9 - 1.13: living entity hand state is index 6.
 * - 1.14 - 1.19: index 7 (pose was inserted at index 6 in 1.14).
 * - 1.20+: `living_entity_flags` moved to index 8 (verified for 1.20.4, 1.21.x, 26.1 in
 *   minecraft-data's `metadataKeys`).
 */
function layoutFromVersion(parts: readonly number[]): HandStateLayout {
  if (parts.length === 0) return UNKNOWN_LAYOUT;
  const [major, minor, patch] = parts;
  if (major === 1 && minor === 8) return { index: 0, kind: 'legacy-flags', source: 'version-table' };
  if (major === 1 && (minor < 9)) return UNKNOWN_LAYOUT;
  if (major === 1 && minor < 14) return { index: 6, kind: 'bitflags', source: 'version-table' };
  if (major === 1 && minor < 20) return { index: 7, kind: 'bitflags', source: 'version-table' };
  // 1.20.x, 1.21.x and every 26.x release keep the layout that was verified in 1.20.4+.
  // `patch` is unused for the >= 1.20 range but kept for readability of the ranges above.
  void patch;
  return { index: 8, kind: 'bitflags', source: 'version-table' };
}

/**
 * Resolve the metadata layout for hand state / item usage.
 *
 * @param registry prismarine registry (`bot.registry`)
 * @param version minecraft version string (`bot.version`)
 */
export function resolveHandStateLayout(registry: RegistryLike | undefined, version: string | undefined): HandStateLayout {
  const keys = registry?.entitiesByName?.player?.metadataKeys;
  if (Array.isArray(keys) && keys.length > 0) {
    const index = keys.indexOf('living_entity_flags');
    if (index >= 0) return { index, kind: 'bitflags', source: 'registry' };
    const legacy = keys.indexOf('entity_flags');
    if (legacy >= 0) return { index: legacy, kind: 'legacy-flags', source: 'registry' };
  }
  const parts = version ? version.replace(/[^\d.]/g, '').split('.').filter(Boolean).map(Number) : [];
  return layoutFromVersion(parts);
}

/** Read a raw metadata value, tolerating entities without metadata. */
export function readMetadataValue(entity: { metadata?: unknown } | undefined, index: number): number | undefined {
  if (!entity || index < 0) return undefined;
  const metadata = entity.metadata as ArrayLike<unknown> | undefined;
  if (!metadata) return undefined;
  const value = metadata[index];
  if (typeof value === 'number') return value;
  if (typeof value === 'bigint') return Number(value);
  if (Array.isArray(value) && typeof value[0] === 'number') return value[0];
  return undefined;
}

/** `true` when the entity is using (right clicking) an item in either hand. */
export function isUsingItem(entity: { metadata?: unknown } | undefined, layout: HandStateLayout): boolean {
  const value = readMetadataValue(entity, layout.index);
  if (value === undefined) return false;
  if (layout.kind === 'bitflags') return (value & HAND_STATE_FLAGS.handActive) !== 0;
  if (layout.kind === 'legacy-flags') return (value & LEGACY_USING_ITEM_FLAG) !== 0;
  return false;
}

/** `true` when the entity is actively holding right click with its off-hand item. */
export function isOffHandActive(entity: { metadata?: unknown } | undefined, layout: HandStateLayout): boolean {
  const value = readMetadataValue(entity, layout.index);
  if (value === undefined) return false;
  if (layout.kind === 'bitflags') {
    return (value & HAND_STATE_FLAGS.handActive) !== 0 && (value & HAND_STATE_FLAGS.offhandActive) !== 0;
  }
  // 1.8 has no off-hand slot at all.
  return false;
}

/** `true` when the entity is performing a riptide spin attack. */
export function isRiptiding(entity: { metadata?: unknown } | undefined, layout: HandStateLayout): boolean {
  const value = readMetadataValue(entity, layout.index);
  if (value === undefined || layout.kind !== 'bitflags') return false;
  return (value & HAND_STATE_FLAGS.riptide) !== 0;
}

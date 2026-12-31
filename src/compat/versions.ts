/**
 * Version + capability model for Minecraft: Java Edition.
 *
 * Everything in this file is derived from two verifiable sources:
 *
 *  1. Protocol numbers and the existence of items in each version are read from
 *     `minecraft-data` (the same data mineflayer uses at runtime). The numbers below
 *     were generated from minecraft-data 3.120.0.
 *  2. Feature introduction versions are checked against that item data (see
 *     `FEATURE_MINIMUM_VERSIONS`) and, for combat mechanics, the Minecraft Wiki.
 *
 * Minecraft switched from `1.x` to calendar versioning (`year.drop[.hotfix]`) in 2026.
 * `26.4` therefore means "year 26, drop 4", not "version 26.4 of the 1.x line", and the
 * ordering rules below treat versions as numeric component tuples so that
 * `1.21.11 < 26.1` and `26.1 < 26.4` both hold.
 */

/** A combat-relevant capability that is not available in every Minecraft version. */
export type CombatFeature =
  | 'attackCooldown'
  | 'offhand'
  | 'shields'
  | 'shieldDisabling'
  | 'sweepAttack'
  | 'tridents'
  | 'crossbows'
  | 'netherite'
  | 'mace'
  | 'windCharge'
  | 'copperTools'
  | 'spears';

/**
 * Minimum version in which each capability exists.
 * Verified against minecraft-data item availability for the item-backed features
 * (shield 1.9, trident 1.13, crossbow 1.14, netherite 1.16, mace 1.20.5,
 * copper tools 1.21.9, spears 1.21.11) and against the Minecraft Wiki for mechanics.
 */
export const FEATURE_MINIMUM_VERSIONS: Readonly<Record<CombatFeature, string>> = Object.freeze({
  attackCooldown: '1.9',
  offhand: '1.9',
  shields: '1.9',
  shieldDisabling: '1.9',
  sweepAttack: '1.9',
  tridents: '1.13',
  crossbows: '1.14',
  netherite: '1.16',
  mace: '1.20.5',
  windCharge: '1.20.5',
  copperTools: '1.21.9',
  spears: '1.21.11',
});

/**
 * Highest Minecraft version whose data this release has been verified against.
 *
 * minecraft-data 3.120.0 (shipped with mineflayer 4.39.1) tops out at 26.1 /
 * protocol 775. Anything newer cannot be spoken by minecraft-protocol 1.68.0, so the
 * library reports it as unverified instead of pretending to support it.
 */
export const VERIFIED_MAX_VERSION = '26.1';
/** Protocol number of {@link VERIFIED_MAX_VERSION}. */
export const VERIFIED_MAX_PROTOCOL = 775;

/** Protocol numbers for released versions, generated from minecraft-data 3.120.0. */
export const KNOWN_PROTOCOLS: Readonly<Record<number, string>> = Object.freeze({
  47: '1.8.8',
  107: '1.9',
  340: '1.12.2',
  404: '1.13.2',
  498: '1.14.4',
  754: '1.16.5',
  758: '1.18.2',
  762: '1.19.4',
  763: '1.20.1',
  765: '1.20.4',
  767: '1.21.1',
  769: '1.21.4',
  770: '1.21.5',
  772: '1.21.8',
  773: '1.21.9',
  774: '1.21.11',
  775: '26.1',
  // Protocol numbers for 26.2 (776/777) and 26.4 (778) are published by Mojang /
  // community trackers but no minecraft-data release exists for them yet, so they are
  // intentionally absent here rather than guessed.
});

/** How much confidence the library has in a given version. */
export type SupportLevel = 'full' | 'unverified' | 'unknown';

/** Resolved capability profile for one Minecraft version. */
export interface VersionProfile {
  /** Raw version string as reported by mineflayer, e.g. `1.21.4` or `26.4`. */
  readonly version: string;
  /** Numeric components used for ordering, e.g. `[1, 21, 4]` or `[26, 4]`. */
  readonly parts: readonly number[];
  /** Protocol number when known. */
  readonly protocol: number | null;
  /** `true` when the version uses the 2026+ calendar scheme (26.x and later). */
  readonly calendarVersioned: boolean;
  /** `true` when melee attacks have an attack cooldown (1.9+). */
  readonly attackCooldown: boolean;
  /** `true` when shields / off-hand slot exist (1.9+). */
  readonly offhand: boolean;
  readonly features: Readonly<Record<CombatFeature, boolean>>;
  /** Version whose data this was verified against. */
  readonly verifiedAgainst: string;
  readonly supportLevel: SupportLevel;
}

const VERSION_PATTERN = /^(\d+(?:\.\d+)*)/;

/**
 * Parse a version string into numeric components.
 * Pre-release / build suffixes are ignored: `1.21.4-pre1` -> `[1, 21, 4]`.
 * Returns an empty array when the string cannot be parsed.
 */
export function parseVersion(version: string | undefined | null): number[] {
  if (!version) return [];
  const match = VERSION_PATTERN.exec(String(version).trim());
  if (!match) return [];
  return match[1].split('.').map((part) => Number.parseInt(part, 10)).filter((n) => Number.isFinite(n));
}

/** Compare two Minecraft version strings. Returns -1, 0 or 1. */
export function compareVersions(a: string, b: string): number {
  const left = parseVersion(a);
  const right = parseVersion(b);
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i++) {
    const l = left[i] ?? 0;
    const r = right[i] ?? 0;
    if (l !== r) return l < r ? -1 : 1;
  }
  return 0;
}

/** `true` when `version` is at least `minimum`. */
export function isAtLeast(version: string, minimum: string): boolean {
  return compareVersions(version, minimum) >= 0;
}

/** `true` when the version string uses the 2026+ calendar scheme. */
export function isCalendarVersion(version: string): boolean {
  const parts = parseVersion(version);
  return parts.length > 0 && parts[0] >= 26;
}

function featureAvailable(version: string, feature: CombatFeature): boolean {
  if (parseVersion(version).length === 0) return false;
  return isAtLeast(version, FEATURE_MINIMUM_VERSIONS[feature]);
}

/**
 * Build a capability profile for a version string.
 *
 * Unknown / unparseable versions get every capability disabled and
 * `supportLevel: 'unknown'` so callers can refuse to guess.
 */
export function getVersionProfile(version: string | undefined | null, protocol?: number | null): VersionProfile {
  const raw = version ? String(version) : '';
  const parts = parseVersion(raw);
  const known = parts.length > 0;
  const resolvedProtocol = typeof protocol === 'number' && Number.isFinite(protocol) ? protocol : null;

  const features = {} as Record<CombatFeature, boolean>;
  for (const feature of Object.keys(FEATURE_MINIMUM_VERSIONS) as CombatFeature[]) {
    features[feature] = known ? featureAvailable(raw, feature) : false;
  }

  let supportLevel: SupportLevel = 'unknown';
  if (known) {
    supportLevel = compareVersions(raw, VERIFIED_MAX_VERSION) <= 0 ? 'full' : 'unverified';
  }

  return {
    version: raw,
    parts,
    protocol: resolvedProtocol,
    calendarVersioned: known && isCalendarVersion(raw),
    attackCooldown: features.attackCooldown,
    offhand: features.offhand,
    features: Object.freeze(features),
    verifiedAgainst: VERIFIED_MAX_VERSION,
    supportLevel,
  };
}

/** `true` when the profile's version is covered by verified dependency data. */
export function isVerifiedVersion(version: string | undefined | null): boolean {
  return getVersionProfile(version).supportLevel === 'full';
}

/** Human readable reason why a version is only partially supported. */
export function describeSupportLevel(profile: VersionProfile): string {
  switch (profile.supportLevel) {
    case 'full':
      return `${profile.version} is fully supported (verified against minecraft-data for ${VERIFIED_MAX_VERSION}).`;
    case 'unverified':
      return (
        `${profile.version} is newer than the newest version covered by the installed ` +
        `minecraft-data/minecraft-protocol release (${VERIFIED_MAX_VERSION}). Combat features ` +
        `that are known for this version family are enabled, but the protocol layer itself must ` +
        `be upgraded before a bot can join a server running it.`
      );
    default:
      return 'The Minecraft version could not be determined, so version-specific combat features are disabled.';
  }
}

import {
  CombatFeature,
  SupportLevel,
  VERIFIED_MAX_PROTOCOL,
  VERIFIED_MAX_VERSION,
  VersionProfile,
  describeSupportLevel,
  getVersionProfile,
} from './versions';
import { HandStateLayout, RegistryLike, isOffHandActive, isUsingItem, resolveHandStateLayout } from './metadata';

/** Minimal bot surface used by the compatibility manager, so it can be unit tested. */
export interface BotLike {
  version?: string;
  protocolVersion?: number;
  registry?: RegistryLike;
  supportFeature?: (feature: string) => boolean;
  emit?: (event: string, ...args: unknown[]) => boolean;
}

export interface EntityLike {
  metadata?: unknown;
  equipment?: Array<{ name?: string } | null | undefined>;
  name?: string;
}

export interface DependencyReport {
  mineflayer: string | null;
  minecraftProtocol: string | null;
  minecraftData: string | null;
}

export interface CompatibilityReport {
  version: string;
  protocol: number | null;
  supportLevel: SupportLevel;
  verifiedAgainst: string;
  verifiedMaxProtocol: number;
  calendarVersioned: boolean;
  features: Record<CombatFeature, boolean>;
  handStateLayout: HandStateLayout;
  dependencies: DependencyReport;
  warnings: string[];
}

const dependencyCache: DependencyReport = { mineflayer: null, minecraftProtocol: null, minecraftData: null };
let dependenciesResolved = false;

function readPackageVersion(name: string): string | null {
  try {
    // Prefer the copy that mineflayer itself resolved, because that is the copy whose
    // data actually drives packet parsing (a duplicate old minecraft-data may be hoisted
    // to the host project's node_modules).
    const anchor = require.resolve('mineflayer/package.json');
    const path = require('path') as typeof import('path');
    const resolved = require.resolve(`${name}/package.json`, { paths: [path.dirname(anchor)] });
    const pkg = require(resolved) as { version?: string };
    return pkg.version ?? null;
  } catch {
    try {
        const pkg = require(`${name}/package.json`) as { version?: string };
      return pkg.version ?? null;
    } catch {
      return null;
    }
  }
}

/** Versions of the protocol/data stack that is actually loaded. Cached per process. */
export function getDependencyVersions(): DependencyReport {
  if (!dependenciesResolved) {
    dependenciesResolved = true;
    dependencyCache.mineflayer = readPackageVersion('mineflayer');
    dependencyCache.minecraftProtocol = readPackageVersion('minecraft-protocol');
    dependencyCache.minecraftData = readPackageVersion('minecraft-data');
  }
  return { ...dependencyCache };
}

/**
 * Resolves Minecraft-version dependent behaviour for one bot.
 *
 * The manager is intentionally lazy: mineflayer only knows the server version *after*
 * the handshake, so constructing a plugin before `bot.version` exists is normal. All
 * reads below are evaluated on demand (and cached), which removes the
 * `bot.supportFeature is not a function` crash that the previous implementation hit
 * when a plugin was loaded before the connection was established.
 */
export class CompatibilityManager {
  private cachedVersion?: string;
  private cachedProfile?: VersionProfile;
  private cachedLayout?: HandStateLayout;
  private warned = false;

  constructor(private readonly bot: BotLike) {}

  /** Re-resolve on reconnect or when the bot's version becomes known. */
  refresh(): void {
    this.cachedVersion = undefined;
    this.cachedProfile = undefined;
    this.cachedLayout = undefined;
  }

  /** Minecraft version reported by mineflayer, or the registry fallback. */
  get version(): string {
    const raw = this.bot.version ?? this.bot.registry?.version?.minecraftVersion ?? '';
    return raw ? String(raw) : '';
  }

  get protocol(): number | null {
    const fromBot = typeof this.bot.protocolVersion === 'number' ? this.bot.protocolVersion : undefined;
    const fromRegistry = this.bot.registry?.version?.version;
    if (typeof fromBot === 'number') return fromBot;
    if (typeof fromRegistry === 'number') return fromRegistry;
    return null;
  }

  /** Resolved capability profile for the current version. */
  get profile(): VersionProfile {
    const version = this.version;
    if (!this.cachedProfile || this.cachedVersion !== version) {
      this.cachedVersion = version;
      this.cachedProfile = getVersionProfile(version, this.protocol);
      this.cachedLayout = undefined;
    }
    return this.cachedProfile;
  }

  get supportLevel(): SupportLevel {
    return this.profile.supportLevel;
  }

  /** `true` when the loaded data/protocol stack covers this version. */
  get isVerified(): boolean {
    return this.supportLevel === 'full';
  }

  /** `true` when the version uses the 2026+ calendar numbering scheme. */
  get calendarVersioned(): boolean {
    return this.profile.calendarVersioned;
  }

  /** Metadata layout for hand state / item usage on this version. */
  get handStateLayout(): HandStateLayout {
    if (!this.cachedLayout) this.cachedLayout = resolveHandStateLayout(this.bot.registry, this.version);
    return this.cachedLayout;
  }

  /**
   * Whether a combat capability is available on this version.
   * mineflayer's own feature table is consulted when present because it is derived from
   * the running version's data.
   */
  supports(feature: CombatFeature): boolean {
    const byVersion = this.profile.features[feature];
    if (!byVersion) return false;
    if (feature === 'offhand' && this.supportFeature('doesntHaveOffHandSlot')) return false;
    return true;
  }

  /** `true` when the bot is using an item (bow draw, eating, blocking, ...). */
  isUsingItem(entity?: EntityLike): boolean {
    return isUsingItem(entity, this.handStateLayout);
  }

  /** `true` when the entity's off-hand (usually a shield) is active. */
  isOffHandActive(entity?: EntityLike): boolean {
    return isOffHandActive(entity, this.handStateLayout);
  }

  /** `true` when the entity is actively blocking with a shield. */
  isBlockingWithShield(entity?: EntityLike): boolean {
    if (!entity || !this.supports('shields')) return false;
    const offHand = entity.equipment?.[1];
    if (offHand?.name !== 'shield') return false;
    return this.isOffHandActive(entity);
  }

  /** Safe access to mineflayer's feature flags (which do not exist before the handshake). */
  supportFeature(feature: string): boolean {
    try {
      return this.bot.supportFeature ? !!this.bot.supportFeature(feature) : false;
    } catch {
      return false;
    }
  }

  /** Structured compatibility report; safe to call at any time. */
  report(): CompatibilityReport {
    const profile = this.profile;
    const warnings: string[] = [];
    if (profile.supportLevel === 'unverified') {
      warnings.push(
        `Minecraft ${profile.version} is not covered by the installed minecraft-data release ` +
          `(verified through ${VERIFIED_MAX_VERSION} / protocol ${VERIFIED_MAX_PROTOCOL}).`
      );
      warnings.push(
        'mineflayer/minecraft-protocol reject unsupported versions during the handshake, so the ' +
          'bot cannot join such a server until those dependencies ship data for it.'
      );
    } else if (profile.supportLevel === 'unknown') {
      warnings.push('Minecraft version could not be determined; version-dependent features are disabled.');
    }
    if (this.handStateLayout.source === 'version-table' && this.handStateLayout.kind !== 'unknown') {
      warnings.push(
        `Hand-state metadata index ${this.handStateLayout.index} was derived from the version table ` +
          `(the loaded minecraft-data does not expose metadataKeys for this version).`
      );
    } else if (this.handStateLayout.kind === 'unknown') {
      warnings.push('Hand-state metadata layout is unknown for this version; shield detection is disabled.');
    }

    return {
      version: profile.version,
      protocol: profile.protocol,
      supportLevel: profile.supportLevel,
      verifiedAgainst: profile.verifiedAgainst,
      verifiedMaxProtocol: VERIFIED_MAX_PROTOCOL,
      calendarVersioned: profile.calendarVersioned,
      features: { ...profile.features },
      handStateLayout: this.handStateLayout,
      dependencies: getDependencyVersions(),
      warnings,
    };
  }

  /** One-line summary, useful for logs. */
  summary(): string {
    const report = this.report();
    const protocol = report.protocol === null ? 'unknown protocol' : `protocol ${report.protocol}`;
    return `minecraft ${report.version || 'unknown'} (${protocol}) - ${describeSupportLevel(this.profile)}`;
  }

  /**
   * Emit a single warning when the bot runs on a version the installed stack cannot
   * handle. Called by the plugin once the version is known.
   */
  warnIfUnverified(log: (message: string) => void = console.warn): boolean {
    if (this.warned) return false;
    if (this.supportLevel === 'full') return false;
    this.warned = true;
    const report = this.report();
    for (const warning of report.warnings) log(`[mineflayer-custom-pvp] ${warning}`);
    return true;
  }
}

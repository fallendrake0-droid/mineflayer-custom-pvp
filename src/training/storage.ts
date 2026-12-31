import { existsSync, mkdirSync, readFileSync, renameSync, copyFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';
import { DifficultyLevel, SessionResult } from './types';

/** Bumped whenever the on-disk shape changes; old files are migrated or backed up. */
export const STORAGE_VERSION = 1;

export interface StreakRecord {
  /** Local calendar day (`YYYY-MM-DD`) of the last completed session. */
  lastDay: string | null;
  current: number;
  best: number;
}

export interface ChallengeState {
  /** `daily` or `weekly` period key. */
  period: string;
  drillId: string;
  target: number;
  progress: number;
  completed: boolean;
  label: string;
}

export interface RoutineStep {
  drillId: string;
  durationTicks?: number;
  difficulty?: DifficultyLevel;
  opponentProfile?: string;
  mode?: string;
  options?: Record<string, number | string | boolean>;
}

export interface RoutineDefinition {
  id: string;
  name: string;
  description?: string;
  skillFocus: string[];
  steps: RoutineStep[];
  createdAt: string;
}

export interface StoredSession {
  result: SessionResult;
  xp: number;
}

export interface TrainingProfile {
  version: number;
  createdAt: string;
  updatedAt: string;
  xp: number;
  sessions: StoredSession[];
  personalBests: Record<string, number>;
  achievements: Record<string, string>;
  streak: StreakRecord;
  daily: ChallengeState[];
  weekly: ChallengeState[];
  routines: RoutineDefinition[];
  settings: {
    difficulty: DifficultyLevel;
    opponentProfile: string;
  };
}

export interface StorageOptions {
  /** Full path of the JSON file. Defaults to `~/.mineflayer-custom-pvp/training.json`. */
  file?: string;
  /** Maximum sessions kept on disk (oldest dropped first). Default 2000. */
  maxSessions?: number;
  /** Inject a clock for tests. */
  now?: () => Date;
}

export function defaultStoragePath(): string {
  return join(homedir(), '.mineflayer-custom-pvp', 'training.json');
}

export function emptyProfile(now: Date = new Date()): TrainingProfile {
  return {
    version: STORAGE_VERSION,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    xp: 0,
    sessions: [],
    personalBests: {},
    achievements: {},
    streak: { lastDay: null, current: 0, best: 0 },
    daily: [],
    weekly: [],
    routines: [],
    settings: { difficulty: 3, opponentProfile: 'intermediate' },
  };
}

/**
 * JSON file storage for training progress.
 *
 * The project has no database dependency, so progress lives in a single small JSON file:
 * writes go to a temporary file and are renamed into place (so a crash never truncates the save),
 * unreadable files are backed up instead of silently discarded, and unknown fields survive a
 * round-trip because the file is merged into a fresh profile.
 */
export class TrainingStore {
  readonly file: string;
  private readonly maxSessions: number;
  private readonly now: () => Date;
  private profile: TrainingProfile;
  private dirty = false;

  constructor(options: StorageOptions = {}) {
    this.file = options.file ?? defaultStoragePath();
    this.maxSessions = Math.max(20, options.maxSessions ?? 2000);
    this.now = options.now ?? (() => new Date());
    this.profile = this.load();
  }

  get data(): TrainingProfile {
    return this.profile;
  }

  /** Re-read the file (used when another process may have written to it). */
  reload(): TrainingProfile {
    this.profile = this.load();
    return this.profile;
  }

  private load(): TrainingProfile {
    const fallback = emptyProfile(this.now());
    if (!existsSync(this.file)) return fallback;
    try {
      const raw = readFileSync(this.file, 'utf8');
      const parsed = JSON.parse(raw) as Partial<TrainingProfile>;
      if (typeof parsed !== 'object' || parsed === null) throw new Error('not an object');
      return {
        ...fallback,
        ...parsed,
        settings: { ...fallback.settings, ...(parsed.settings ?? {}) },
        streak: { ...fallback.streak, ...(parsed.streak ?? {}) },
        sessions: Array.isArray(parsed.sessions) ? parsed.sessions.filter((entry) => !!entry?.result) : [],
        personalBests: parsed.personalBests ?? {},
        achievements: parsed.achievements ?? {},
        daily: Array.isArray(parsed.daily) ? parsed.daily : [],
        weekly: Array.isArray(parsed.weekly) ? parsed.weekly : [],
        routines: Array.isArray(parsed.routines) ? parsed.routines : [],
        version: STORAGE_VERSION,
      };
    } catch {
      // Corrupt file: keep it for inspection, never lose the user's data silently.
      try {
        copyFileSync(this.file, `${this.file}.corrupt-${Date.now()}`);
      } catch {
        /* best effort */
      }
      return fallback;
    }
  }

  /** Persist immediately (writes are cheap: one small file). */
  save(): void {
    this.profile.updatedAt = this.now().toISOString();
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.profile, null, 2), 'utf8');
    renameSync(tmp, this.file);
    this.dirty = false;
  }

  /** Mark dirty; call {@link flush} at the end of a session. */
  touch(): void {
    this.dirty = true;
  }

  flush(): void {
    if (this.dirty) this.save();
  }

  /** Append a finished session (trimmed to `maxSessions`). */
  record(entry: StoredSession): void {
    this.profile.sessions.push(entry);
    if (this.profile.sessions.length > this.maxSessions) {
      this.profile.sessions.splice(0, this.profile.sessions.length - this.maxSessions);
    }
    this.touch();
  }

  /** Replace the profile wholesale (migrations, imports, tests). */
  replace(profile: TrainingProfile): void {
    this.profile = profile;
    this.touch();
  }

  /** Export a portable snapshot. */
  export(): TrainingProfile {
    return JSON.parse(JSON.stringify(this.profile)) as TrainingProfile;
  }

  /** Wipe progress but keep the file. */
  reset(): void {
    this.profile = emptyProfile(this.now());
    this.save();
  }
}

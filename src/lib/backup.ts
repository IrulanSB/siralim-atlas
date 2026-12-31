/**
 * Full local backup / restore / reset for Siralim Atlas.
 *
 * Schema v1 (JSON):
 *   {
 *     format: 'siralim-atlas-backup',
 *     version: 1,
 *     exportedAt: ISO string,
 *     appVersion?: string,
 *     builds: Build[],
 *     prefs: Record<string, string>   // raw localStorage values for app keys
 *   }
 *
 * Scope (v4.6 slim backup): saved builds plus essential local preferences only. Heavy or
 * sensitive per-device/transient data is excluded from export AND filtered out when importing
 * older backups (optimizer results/jobs, API caches/ballots/cloud sync, corrupt-backup,
 * receipts and snapshots, submission drafts/edits, owner token, picker memory).
 *
 * The helpers are pure with respect to the passed storage object so they can be unit-tested
 * with a small in-memory Storage mock.
 */
import type { Build } from './types';
import { migrateStoredBuilds } from './buildMigration';
import { canonicalItemNoteKey, ITEM_NOTE_KEY_MAX, ITEM_NOTES_MAX_ENTRIES, ITEM_NOTE_MAX } from './itemNotes';
import { macroShapeErrors } from './macros';
import { acquisitionDoneShapeErrors } from './acquisition';
import {
  BUILDS_JOURNAL_KEY, BUILDS_STATE_MARKER_KEY, CORRUPT_BUILDS_BACKUP_KEY, IRU_NAMESPACE_PREFIX,
  isBuildsProtectedStorageKey, isIruPersistentStorageKey, LEGACY_OPTIMIZE_RESULT_PREFIX,
} from './storageKeys';

export const APP_VERSION = '4.12.0';

export const BACKUP_FORMAT = 'siralim-atlas-backup' as const;
export const BACKUP_VERSION = 1 as const;

/** localStorage key holding the saved-builds library (owned by src/lib/store.tsx). */
export const BUILDS_STORAGE_KEY = 'siralim-atlas.builds.v1';

/** Known app localStorage namespaces. Anything under these prefixes is app data. */
export const APP_KEY_PREFIXES = ['siralim-atlas.', 'siralim.atlas.', 'atlas.'] as const;

/** Temporary API response cache keys under the siralim-atlas namespace (never exported). */
export const APP_CACHE_PREFIXES = ['siralim-atlas.iru.'] as const;

/**
 * Known localStorage preference keys (documentation / coverage reference; matching is prefix-based).
 * Session-only keys live in APP_SESSION_ONLY_KEYS / APP_SESSION_ONLY_PREFIXES and are not backed up.
 */
export const APP_STORAGE_KEYS = {
  builds: BUILDS_STORAGE_KEY,
  codexFavorites: 'siralim-atlas.codex.favorites.v1',
  codexRecents: 'siralim-atlas.codex.recents.v1',
  submissions: 'siralim-atlas.submissions.v1',
  submitDraft: 'siralim-atlas.submit-draft.v1',
  submitDrafts: 'siralim-atlas.submit-drafts.v2',
  simOptions: 'atlas.sim.options.v3',
  legacySimOptionsV2: 'atlas.sim.options.v2',
  legacySimOptions: 'atlas.sim.options.v1',
  replaySpeed: 'siralim-atlas.replay.speed.v1',
  atlasPlanTargets: 'atlas.guides.plan.v1',
  optimizeConfigGlobal: 'atlas.optimize.config.global.v1',
  optimizePresets: 'atlas.optimize.presets.v1',
  optimizeResultGlobal: 'atlas.optimize.result.global.v1',
  advisorPrefs: 'atlas.advisor.prefs.v1',
  playbookDefaults: 'atlas.playbook.defaults.v1',
  playbookConfigGlobal: 'atlas.playbook.config.global.v2',
  compareDefaults: 'atlas.compare.defaults.v1',
  compareDefaultPicks: 'atlas.compare.default.picks.v1',
  compareDefaultSet: 'atlas.compare.default.set.v1',
  homeView: 'siralim.atlas.home.view',
} as const;

/** Dynamic per-build / per-scope localStorage preference key prefixes. */
export const APP_STORAGE_PREFIXES = [
  'atlas.optimize.config.build.',
  'atlas.optimize.result.build.',
  'atlas.advisor.dismissed.v1.',
  'atlas.playbook.build.',
  'atlas.playbook.config.build.',
  'atlas.playbook.progress.',
  'atlas.numbers.ticks.',
  'siralim.atlas.picker.recents.',
] as const;

/** sessionStorage-only keys (documentation / data-tools reference; never exported in backups). */
export const APP_SESSION_ONLY_KEYS = {
  slotClipboard: 'siralim.atlas.wb.slotClipboard',
} as const;

/** sessionStorage-only key prefixes (Compare picks/sets, Playbook snapshots, Numbers scenario, spec skip). */
export const APP_SESSION_ONLY_PREFIXES = [
  'atlas.compare.picks.v1.',
  'atlas.compare.set.v1.',
  'atlas.playbook.snapshot.v1.',
  'siralim-atlas.numbers.scenario.v1:',
  'siralim.atlas.wb.specSkipped.',
] as const;

/** Keys inside the app namespaces that are never exported as preferences. */
export const APP_STORAGE_EXCLUDED_KEYS: readonly string[] = [BUILDS_STORAGE_KEY];

/**
 * Heavy / sensitive / transient app keys excluded from slim backups (and skipped on import
 * of older backups so they can never refill localStorage or import an admin token).
 */
export const APP_BACKUP_EXCLUDED_KEYS: readonly string[] = [
  CORRUPT_BUILDS_BACKUP_KEY,
  BUILDS_JOURNAL_KEY,
  BUILDS_STATE_MARKER_KEY,
  'siralim-atlas.submissions.v1',
  'siralim-atlas.submit-draft.v1',
  'siralim-atlas.submit-drafts.v2',
  'siralim-atlas.submissions.edits.v1',
  'siralim-atlas.owner.token.v1',
  'siralim-atlas.owner.token.session.v1',
  'atlas.optimize.jobs.v1',
];

/** Prefix-based slim-backup exclusions (optimizer results, community API data, picker memory, local-only Numbers ticks). */
export const APP_BACKUP_EXCLUDED_PREFIXES: readonly string[] = [
  LEGACY_OPTIMIZE_RESULT_PREFIX,
  IRU_NAMESPACE_PREFIX,
  'siralim.atlas.picker.memory.',
  'atlas.numbers.ticks.',
];

/** True when a key is excluded from slim backups (and filtered out when importing old backups). */
export function isBackupExcludedKey(key: string): boolean {
  if (!key) return false;
  if (APP_BACKUP_EXCLUDED_KEYS.includes(key)) return true;
  return APP_BACKUP_EXCLUDED_PREFIXES.some((prefix) => key.startsWith(prefix));
}

/** True when a key is an essential app preference included in v4.6 slim backups. */
export function isSlimBackupPrefKey(key: string): boolean {
  if (!key || key === BUILDS_STORAGE_KEY) return false;
  if (isBackupExcludedKey(key)) return false;
  if (APP_STORAGE_EXCLUDED_KEYS.includes(key) || isAppCacheKey(key)) return false;
  return APP_KEY_PREFIXES.some((prefix) => key.startsWith(prefix));
}

export interface BackupStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  key?(index: number): string | null;
  readonly length?: number;
}

export interface BackupV1 {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  exportedAt: string;
  appVersion?: string;
  builds?: Build[];
  prefs: Record<string, string>;
}

export interface BackupSummary {
  format: string;
  version: number;
  exportedAt: string;
  appVersion?: string;
  builds: number;
  prefCount: number;
  prefKeys: string[];
  buildNames: string[];
}

export type BackupValidationResult =
  | {
    ok: true;
    backup: BackupV1;
    summary: BackupSummary;
    /** Count of legacy/excluded preference keys silently ignored from an older backup. */
    ignoredPrefCount: number;
    error?: undefined;
  }
  | { ok: false; error: string; backup?: undefined; summary?: undefined };

export interface ExportBackupOptions {
  appVersion?: string;
  now?: Date;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** True when `key` is a temporary API response cache entry (never backed up). */
export function isAppCacheKey(key: string): boolean {
  if (!key) return false;
  return APP_CACHE_PREFIXES.some((prefix) => key.startsWith(prefix));
}

/**
 * True when `key` belongs to one of the app's preference namespaces (excludes saved builds,
 * the preserved corrupt-builds backup, pending-edit journal, prior-library marker and API caches).
 */
export function isAppPrefKey(key: string): boolean {
  if (!key || key === BUILDS_STORAGE_KEY || isBuildsProtectedStorageKey(key)) return false;
  if (APP_STORAGE_EXCLUDED_KEYS.includes(key) || isAppCacheKey(key)) return false;
  return APP_KEY_PREFIXES.some((prefix) => key.startsWith(prefix));
}

/** True when `key` is an app-owned sessionStorage-only key (Compare picks/sets, snapshots, clipboard, etc.). */
export function isAppSessionKey(key: string): boolean {
  if (!key) return false;
  if ((Object.values(APP_SESSION_ONLY_KEYS) as readonly string[]).includes(key)) return true;
  return APP_SESSION_ONLY_PREFIXES.some((prefix) => key.startsWith(prefix));
}

/** True when `key` is any app-owned localStorage entry (saved builds, protected build state, preferences or API cache). */
export function isAppStorageKey(key: string): boolean {
  return key === BUILDS_STORAGE_KEY || isBuildsProtectedStorageKey(key) || isAppPrefKey(key) || isAppCacheKey(key);
}

/** Snapshot every key in a Storage-like object (safe while removing keys). */
export function listStorageKeys(storage: BackupStorage): string[] {
  const keys: string[] = [];
  if (typeof storage.key !== 'function') return keys;
  const length = typeof storage.length === 'number' && Number.isFinite(storage.length) ? storage.length : 0;
  for (let i = 0; i < length; i += 1) {
    try {
      const key = storage.key(i);
      if (typeof key === 'string' && key) keys.push(key);
    } catch {
      // Ignore hostile storage implementations.
    }
  }
  return keys;
}

/** Sorted app preference keys currently present in storage. */
export function listAppPrefKeys(storage: BackupStorage): string[] {
  return listStorageKeys(storage).filter(isAppPrefKey).sort();
}

/** Sorted essential preference keys included in a slim backup. */
export function listBackupPrefKeys(storage: BackupStorage): string[] {
  return listStorageKeys(storage).filter(isSlimBackupPrefKey).sort();
}

/** Approximate bytes used by app data (UTF-16 code units × 2). */
export function estimateAppDataBytes(storage: BackupStorage): number {
  let bytes = 0;
  for (const key of listStorageKeys(storage)) {
    if (key !== BUILDS_STORAGE_KEY && !isAppPrefKey(key)) continue;
    let value: string | null = null;
    try {
      value = storage.getItem(key);
    } catch {
      value = null;
    }
    bytes += (key.length + (value?.length ?? 0)) * 2;
  }
  return bytes;
}

function parseStoredBuilds(raw: string | null): Build[] {
  if (!raw) return [];
  try {
    return migrateStoredBuilds(JSON.parse(raw) as unknown);
  } catch {
    return [];
  }
}

/**
 * Build a schema-v1 backup from local storage and (optionally) the live saved-builds array.
 * Passing the live store's builds ensures unsaved-for-400ms edits are included.
 */
export function exportBackup(
  storage: BackupStorage,
  builds?: unknown,
  options: ExportBackupOptions = {},
): BackupV1 {
  const now = options.now ?? new Date();
  let buildList: Build[];
  if (Array.isArray(builds)) {
    buildList = migrateStoredBuilds(builds);
  } else {
    buildList = parseStoredBuilds(storage.getItem(BUILDS_STORAGE_KEY));
  }
  const prefs: Record<string, string> = {};
  for (const key of listBackupPrefKeys(storage)) {
    try {
      const value = storage.getItem(key);
      if (typeof value === 'string') prefs[key] = value;
    } catch {
      // Skip unreadable entries.
    }
  }
  const appVersion = options.appVersion ?? APP_VERSION;
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    appVersion,
    builds: buildList,
    prefs,
  };
}

export function summarizeBackup(backup: BackupV1): BackupSummary {
  const builds = Array.isArray(backup.builds) ? backup.builds : [];
  const prefKeys = Object.keys(backup.prefs ?? {}).sort();
  return {
    format: backup.format,
    version: backup.version,
    exportedAt: backup.exportedAt,
    ...(backup.appVersion ? { appVersion: backup.appVersion } : {}),
    builds: builds.length,
    prefCount: prefKeys.length,
    prefKeys,
    buildNames: builds.map((build) => (typeof build?.name === 'string' ? build.name : 'Untitled build')),
  };
}

/** Lightweight structural check for one stored build entry. Returns an error message or null. */
function buildShapeIssue(raw: unknown, index: number): string | null {
  const label = `Build #${index + 1}`;
  if (!isPlainObject(raw)) return `${label} is not a saved build.`;
  if (raw.isSample === true) return `${label} is marked as a sample build.`;
  if (typeof raw.id !== 'string' || !raw.id.trim()) return `${label} is missing its id.`;
  if (typeof raw.name !== 'string') return `${label} is missing its name.`;
  if (!Array.isArray(raw.party)) return `${label} is missing its party list.`;
  for (const slot of raw.party) {
    if (!isPlainObject(slot)) return `${label} has an invalid party slot.`;
    if (slot.gemSlotBonus !== undefined && slot.gemSlotBonus !== null) {
      const bonus = slot.gemSlotBonus;
      if (typeof bonus !== 'number' || !Number.isInteger(bonus) || bonus < 0 || bonus > 8) {
        return `${label} has an invalid manual Spell Gem slot bonus.`;
      }
    }
    if (slot.personality !== undefined && slot.personality !== null) {
      if (typeof slot.personality !== 'string' || !slot.personality.trim() || slot.personality.length > 80) {
        return `${label} has an invalid slot personality.`;
      }
    }
  }
  if (raw.specializationId !== undefined && raw.specializationId !== null && typeof raw.specializationId !== 'string') {
    return `${label} has an invalid specialization.`;
  }
  if (raw.notes !== undefined && typeof raw.notes !== 'string') return `${label} has invalid notes.`;
  if (raw.itemNotes !== undefined && raw.itemNotes !== null) {
    if (!isPlainObject(raw.itemNotes)) return `${label} has invalid item notes.`;
    const entries = Object.entries(raw.itemNotes);
    if (entries.length > ITEM_NOTES_MAX_ENTRIES) return `${label} has too many item notes.`;
    for (const [key, value] of entries) {
      if (key.trim().length > ITEM_NOTE_KEY_MAX || canonicalItemNoteKey(key) !== key) {
        return `${label} has an invalid item note key.`;
      }
      if (typeof value !== 'string' || value.length > ITEM_NOTE_MAX) {
        return `${label} has an invalid item note value.`;
      }
    }
  }
  if (raw.macros !== undefined && raw.macros !== null) {
    const macroErrors = macroShapeErrors(raw.macros);
    if (macroErrors.length > 0) return `${label} has invalid macros: ${macroErrors[0]}`;
  }
  if (raw.acquisitionDone !== undefined && raw.acquisitionDone !== null) {
    const doneErrors = acquisitionDoneShapeErrors(raw.acquisitionDone);
    if (doneErrors.length > 0) return `${label} has invalid acquisition progress: ${doneErrors[0]}`;
  }
  return null;
}

/** Validate raw backup JSON text. Rejects malformed / non-backup files with a clear message. */
export function validateBackup(jsonText: string): BackupValidationResult {
  if (typeof jsonText !== 'string' || !jsonText.trim()) {
    return { ok: false, error: 'The backup file is empty.' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText) as unknown;
  } catch {
    return { ok: false, error: 'That file is not valid JSON.' };
  }
  if (!isPlainObject(parsed) || parsed.format !== BACKUP_FORMAT) {
    return { ok: false, error: 'That file is not a Siralim Atlas backup.' };
  }
  if (parsed.version !== BACKUP_VERSION) {
    if (typeof parsed.version === 'number' && parsed.version > BACKUP_VERSION) {
      return { ok: false, error: `This backup needs a newer app version (format v${parsed.version}).` };
    }
    return { ok: false, error: 'This backup version is not supported.' };
  }
  if (typeof parsed.exportedAt !== 'string' || !parsed.exportedAt.trim()) {
    return { ok: false, error: 'The backup is missing its export date.' };
  }
  if (parsed.appVersion !== undefined && typeof parsed.appVersion !== 'string') {
    return { ok: false, error: 'The backup app version is invalid.' };
  }
  if (!isPlainObject(parsed.prefs)) {
    return { ok: false, error: 'The backup is missing its preferences.' };
  }
  const rawPrefs = parsed.prefs;
  const prefs: Record<string, string> = {};
  let ignoredPrefCount = 0;
  for (const key of Object.keys(rawPrefs).sort()) {
    // Older backups may include API caches, optimizer results, receipts, drafts, owner token,
    // corrupt-backup or picker memory: silently skip everything excluded from slim backups.
    if (isAppCacheKey(key) || isBackupExcludedKey(key)) {
      ignoredPrefCount += 1;
      continue;
    }
    if (!isAppPrefKey(key)) {
      return { ok: false, error: 'The backup contains an unsupported preference key.' };
    }
    const value = rawPrefs[key];
    if (typeof value !== 'string') {
      return { ok: false, error: 'A backup preference is not stored as text.' };
    }
    prefs[key] = value;
  }
  if (parsed.builds !== undefined && !Array.isArray(parsed.builds)) {
    return { ok: false, error: 'The backup saved builds list is invalid.' };
  }
  const rawBuilds: unknown[] = parsed.builds === undefined ? [] : (parsed.builds as unknown[]);
  for (let i = 0; i < rawBuilds.length; i += 1) {
    const issue = buildShapeIssue(rawBuilds[i], i);
    if (issue) return { ok: false, error: issue };
  }
  const builds = migrateStoredBuilds(rawBuilds);
  const seenIds = new Set<string>();
  for (const build of builds) {
    if (seenIds.has(build.id)) {
      return { ok: false, error: `The backup lists the same build id more than once (${build.id}).` };
    }
    seenIds.add(build.id);
  }
  const backup: BackupV1 = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: parsed.exportedAt,
    ...(typeof parsed.appVersion === 'string' && parsed.appVersion ? { appVersion: parsed.appVersion } : {}),
    builds,
    prefs,
  };
  return { ok: true, backup, summary: summarizeBackup(backup), ignoredPrefCount };
}

export interface ApplyBackupOptions {
  /**
   * When provided, builds are written through the active store/storage adapter (IndexedDB in
   * normal mode, or the store's localStorage fallback) instead of the legacy localStorage key.
   */
  persistBuilds?: (builds: Build[]) => Promise<void> | void;
}

/**
 * Keys a backup import replaces: app preferences + regenerable legacy API cache. Account,
 * auth, cloud-sync, ballots, corrupt-builds backup, journal and marker are preserved.
 */
function isBackupReplaceablePrefKey(key: string): boolean {
  if (!key || key === BUILDS_STORAGE_KEY || isBuildsProtectedStorageKey(key)) return false;
  if (isIruPersistentStorageKey(key)) return false;
  return isAppPrefKey(key) || isAppCacheKey(key);
}

/**
 * Replace local app data with the backup: write builds first (via the IDB adapter or the
 * legacy key), then replace app preferences/cache. Account/auth/cloudSync/ballots and
 * corrupt-backup/journal/marker keys are always preserved. If the builds write fails, no
 * preference is removed or rewritten. Throws if storage rejects a write (e.g. quota).
 */
export async function applyBackup(
  storage: BackupStorage,
  backup: BackupV1,
  options: ApplyBackupOptions = {},
): Promise<void> {
  const builds = migrateStoredBuilds(backup.builds ?? []);
  const existing = listStorageKeys(storage);
  const replaceKeys = existing.filter(isBackupReplaceablePrefKey);

  // 1) Write builds BEFORE touching preferences so an IDB/storage failure rolls back cleanly.
  if (options.persistBuilds) {
    await options.persistBuilds(builds);
  } else {
    storage.setItem(BUILDS_STORAGE_KEY, JSON.stringify(builds));
  }

  // 2) Clear replaced preferences/legacy API cache; when builds went to IDB, drop legacy key.
  for (const key of replaceKeys) {
    try {
      storage.removeItem(key);
    } catch {
      // Best-effort cleanup.
    }
  }
  if (options.persistBuilds) {
    try { storage.removeItem(BUILDS_STORAGE_KEY); } catch { /* ignore */ }
  }

  // 3) Write the backup's slim preferences last.
  for (const [key, value] of Object.entries(backup.prefs ?? {})) {
    // Skip keys excluded by the slim backup rules even if an old/constructed backup includes them.
    if (!isSlimBackupPrefKey(key)) continue;
    storage.setItem(key, value);
  }
}

export interface ClearLocalKeysFilter {
  /** Exact keys to remove. */
  keys?: readonly string[];
  /** Remove any key that starts with one of these prefixes. */
  prefixes?: readonly string[];
}

/**
 * Remove storage entries matching exact keys and/or prefixes (works with localStorage or
 * sessionStorage mocks). Returns the sorted list of keys actually removed. Missing keys are
 * ignored; a throwing removeItem leaves that key untouched and does not abort the rest.
 */
export function clearLocalKeys(storage: BackupStorage, filter: ClearLocalKeysFilter): string[] {
  const exact = new Set(filter.keys ?? []);
  const prefixes = filter.prefixes ?? [];
  if (exact.size === 0 && prefixes.length === 0) return [];
  const removed: string[] = [];
  for (const key of listStorageKeys(storage)) {
    const match = exact.has(key) || prefixes.some((prefix) => prefix.length > 0 && key.startsWith(prefix));
    if (!match) continue;
    try {
      storage.removeItem(key);
      removed.push(key);
    } catch {
      // Ignore entries the storage refuses to remove.
    }
  }
  return removed.sort();
}

/** Remove all app local keys (saved builds, preferences and API cache). Returns the removed keys. */
export function resetLocalData(storage: BackupStorage): string[] {
  const removed: string[] = [];
  for (const key of listStorageKeys(storage)) {
    if (isAppStorageKey(key)) {
      try {
        storage.removeItem(key);
        removed.push(key);
      } catch {
        // Ignore entries the storage refuses to remove.
      }
    }
  }
  return removed.sort();
}

/** `siralim-atlas-backup-YYYY-MM-DD.json` (local date). */
export function backupFilename(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `siralim-atlas-backup-${year}-${month}-${day}.json`;
}

export function backupToJson(backup: BackupV1): string {
  return JSON.stringify(backup, null, 2);
}

/** Browser-only download helper shared by the Settings sheet and the command palette. */
export function downloadBackup(backup: BackupV1, now: Date = new Date()): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const blob = new Blob([backupToJson(backup)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = backupFilename(now);
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

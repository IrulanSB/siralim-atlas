/**
 * Storage breakdown, grouped clearing, undo snapshots and cache helpers for
 * Settings → Storage & backup. Pure relative to the passed localStorage/sessionStorage objects.
 */
import {
  APP_SESSION_ONLY_KEYS,
  APP_SESSION_ONLY_PREFIXES,
  APP_STORAGE_KEYS,
  BUILDS_STORAGE_KEY,
  clearLocalKeys,
  isAppCacheKey,
  isAppPrefKey,
  isAppSessionKey,
  listStorageKeys,
  type BackupStorage,
} from '../../lib/backup';
import {
  ADVISOR_DISMISSED_PREFIX, ADVISOR_PREFS_KEY, COMPARE_DEFAULT_PICKS_KEY, COMPARE_DEFAULT_SET_KEY,
  COMPARE_DEFAULTS_KEY, FAVORITES_KEY, LEGACY_SIM_OPTIONS_KEY, LEGACY_SIM_OPTIONS_V2_KEY, OPTIMIZE_CONFIG_GLOBAL_KEY,
  OPTIMIZE_PRESETS_KEY, PLAYBOOK_BUILD_PREFIX, PLAYBOOK_CONFIG_BUILD_PREFIX, PLAYBOOK_CONFIG_GLOBAL_KEY,
  PLAYBOOK_DEFAULTS_KEY, PLAYBOOK_PROGRESS_PREFIX, RECENTS_KEY, REPLAY_SPEED_STORAGE_KEY, SIM_OPTIONS_KEY,
} from './settingsDefaults';
import { OPTIMIZE_CONFIG_BUILD_PREFIX, OPTIMIZE_RESULT_BUILD_PREFIX, OPTIMIZE_RESULT_GLOBAL_KEY } from '../../lib/optimizeStore';
import { OPTIMIZE_JOBS_KEY } from '../../lib/optimizeJobsCore';
import { idbEntries } from '../../lib/idbStore';
import { readBuildsDbStats } from '../../lib/buildsIdb';
import {
  CORRUPT_BUILDS_BACKUP_KEY, IDB_RECEIPT_SNAPSHOT_PREFIX, IRU_AUTH_STORAGE_KEY, IRU_BALLOT_STORAGE_PREFIX,
  IRU_CLOUD_SYNC_STORAGE_KEY, isIruCacheStorageKey, isIruPersistentStorageKey,
} from '../../lib/storageKeys';

export const PICKER_RECENTS_PREFIX = 'siralim.atlas.picker.recents.';
export const LAST_EXPORT_KEY = 'siralim.atlas.settings.lastExport';
export const SPRITE_CACHE_PREFIX = 'atlas-sprites';
export const APP_SHELL_CACHE_PREFIX = 'workbox-precache';

/* --------------------------------------------------------------------------
   Storage breakdown
   -------------------------------------------------------------------------- */

export type StorageBreakdownGroupId =
  | 'builds' | 'sim' | 'optimizer' | 'playbook' | 'advisor' | 'compare'
  | 'codex' | 'picker' | 'submissions' | 'corruptBackup' | 'account' | 'other' | 'apiCache';

export type StorageTableGroupId = StorageBreakdownGroupId | 'session';

export interface StorageBreakdownRow {
  id: StorageBreakdownGroupId;
  label: string;
  description: string;
  keys: string[];
  /** Number of stored entries for this group (preference keys; saved builds use `buildCount`). */
  count: number;
  bytes: number;
}

export interface StorageBreakdown {
  rows: StorageBreakdownRow[];
  totalKeys: number;
  totalBytes: number;
  prefCount: number;
  buildCount: number;
}

interface GroupDef {
  id: StorageBreakdownGroupId;
  label: string;
  description: string;
}

export const STORAGE_BREAKDOWN_DEFS: readonly GroupDef[] = [
  { id: 'builds', label: 'Saved builds', description: 'Local build library included in backups.' },
  { id: 'sim', label: 'Sim & replay defaults', description: 'Simulator defaults and replay speed.' },
  { id: 'optimizer', label: 'Optimizer defaults & job metadata', description: 'Configs, presets, legacy optimizer results and job records.' },
  { id: 'playbook', label: 'Playbook defaults & progress', description: 'Global and per-build configs, check-offs and progress.' },
  { id: 'advisor', label: 'Advisor prefs & dismissals', description: 'Filter prefs and per-build dismissals.' },
  { id: 'compare', label: 'Compare defaults & saved picks', description: 'Default base settings, saved picks and scenario set.' },
  { id: 'codex', label: 'Codex favorites & recents', description: 'Starred entries and recently viewed pages.' },
  { id: 'picker', label: 'Picker recents', description: 'Recently picked items per picker.' },
  { id: 'submissions', label: 'Submission drafts & receipts', description: 'Local Submit drafts, receipts metadata and detail snapshots.' },
  { id: 'corruptBackup', label: 'Corrupt builds backup', description: 'Preserved unreadable builds payload for recovery; never auto-deleted or backed up.' },
  { id: 'account', label: 'Account, sync & ballots', description: 'Local sign-in session, cloud sync state and anonymous vote ballots; never backed up.' },
  { id: 'other', label: 'Other app preferences', description: 'Home view, upgrade targets and other local prefs.' },
  { id: 'apiCache', label: 'API cache', description: 'Cached Shared responses (IndexedDB) and legacy cache keys; never backed up.' },
];

/** Map any local app storage key to its storage group (null for unrelated keys). */
export function classifyLocalStorageKey(key: string): StorageBreakdownGroupId | null {
  if (key === BUILDS_STORAGE_KEY) return 'builds';
  if (key === CORRUPT_BUILDS_BACKUP_KEY) return 'corruptBackup';
  if (key === SIM_OPTIONS_KEY || key === LEGACY_SIM_OPTIONS_V2_KEY || key === LEGACY_SIM_OPTIONS_KEY || key === REPLAY_SPEED_STORAGE_KEY) return 'sim';
  if (
    key === OPTIMIZE_CONFIG_GLOBAL_KEY || key === OPTIMIZE_PRESETS_KEY || key === OPTIMIZE_RESULT_GLOBAL_KEY
    || key === OPTIMIZE_JOBS_KEY
    || key.startsWith(OPTIMIZE_CONFIG_BUILD_PREFIX) || key.startsWith(OPTIMIZE_RESULT_BUILD_PREFIX)
  ) return 'optimizer';
  if (
    key === PLAYBOOK_DEFAULTS_KEY || key === PLAYBOOK_CONFIG_GLOBAL_KEY
    || key.startsWith(PLAYBOOK_BUILD_PREFIX) || key.startsWith(PLAYBOOK_CONFIG_BUILD_PREFIX)
    || key.startsWith(PLAYBOOK_PROGRESS_PREFIX)
  ) return 'playbook';
  if (key === ADVISOR_PREFS_KEY || key.startsWith(ADVISOR_DISMISSED_PREFIX)) return 'advisor';
  if (key === COMPARE_DEFAULTS_KEY || key === COMPARE_DEFAULT_PICKS_KEY || key === COMPARE_DEFAULT_SET_KEY) return 'compare';
  if (key === FAVORITES_KEY || key === RECENTS_KEY) return 'codex';
  if (key.startsWith(PICKER_RECENTS_PREFIX)) return 'picker';
  if (
    key === IRU_AUTH_STORAGE_KEY || key === IRU_CLOUD_SYNC_STORAGE_KEY
    || key.startsWith(IRU_BALLOT_STORAGE_PREFIX) || isIruPersistentStorageKey(key)
  ) return 'account';
  if (key === APP_STORAGE_KEYS.submissions || key === APP_STORAGE_KEYS.submitDraft
    || key === APP_STORAGE_KEYS.submitDrafts
  ) return 'submissions';
  if (isAppCacheKey(key) || isIruCacheStorageKey(key)) return 'apiCache';
  if (isAppPrefKey(key)) return 'other';
  return null;
}

function safeGet(storage: BackupStorage, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function parseBuildCount(raw: string | null): number {
  if (!raw) return 0;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.length : 0;
  } catch {
    return 0;
  }
}

/** Count keys + estimated bytes for every local app-data group (including API cache). */
export function readStorageBreakdown(storage: BackupStorage | null | undefined): StorageBreakdown {
  const buckets = new Map<StorageBreakdownGroupId, { keys: string[]; bytes: number }>();
  for (const def of STORAGE_BREAKDOWN_DEFS) buckets.set(def.id, { keys: [], bytes: 0 });
  let buildCount = 0;
  let prefCount = 0;
  if (storage) {
    let keys: string[] = [];
    try { keys = listStorageKeys(storage); } catch { keys = []; }
    for (const key of keys) {
      const group = classifyLocalStorageKey(key);
      if (!group) continue;
      const value = safeGet(storage, key);
      const bytes = (key.length + (value?.length ?? 0)) * 2;
      const bucket = buckets.get(group)!;
      bucket.keys.push(key);
      bucket.bytes += bytes;
      if (key === BUILDS_STORAGE_KEY) buildCount = parseBuildCount(value);
      else if (isAppPrefKey(key) && group !== 'corruptBackup') prefCount += 1;
    }
  }
  const rows: StorageBreakdownRow[] = STORAGE_BREAKDOWN_DEFS.map((def) => {
    const bucket = buckets.get(def.id)!;
    return {
      id: def.id,
      label: def.label,
      description: def.description,
      keys: bucket.keys.sort(),
      count: bucket.keys.length,
      bytes: bucket.bytes,
    };
  });
  const totalKeys = rows.reduce((n, r) => n + r.count, 0);
  const totalBytes = rows.reduce((n, r) => n + r.bytes, 0);
  return { rows, totalKeys, totalBytes, prefCount, buildCount };
}

export interface LocalStorageUsage {
  usedChars: number;
  usedBytes: number;
  quotaChars: number;
  quotaBytes: number;
  /** 0..100, rounded to one decimal. Estimated — browsers enforce different quotas. */
  percent: number;
  estimated: true;
}

/** Estimated browser localStorage quota (~5 MB UTF-16 chars / ~10.0 MB display; browser-dependent). */
export const ESTIMATED_LOCAL_STORAGE_QUOTA_CHARS = 5_242_880;
export const ESTIMATED_LOCAL_STORAGE_QUOTA_BYTES = ESTIMATED_LOCAL_STORAGE_QUOTA_CHARS * 2;

/** Estimated localStorage usage across every origin key (app + unrelated), in UTF-16 bytes ×2. */
export function readLocalStorageUsage(storage: BackupStorage | null | undefined): LocalStorageUsage {
  let chars = 0;
  if (storage) {
    let keys: string[] = [];
    try { keys = listStorageKeys(storage); } catch { keys = []; }
    for (const key of keys) {
      const value = safeGet(storage, key);
      chars += key.length + (value?.length ?? 0);
    }
  }
  const usedBytes = chars * 2;
  const quotaBytes = ESTIMATED_LOCAL_STORAGE_QUOTA_BYTES;
  const rawPct = quotaBytes > 0 ? (usedBytes / quotaBytes) * 100 : 0;
  const percent = Math.min(100, Math.max(0, Math.round(rawPct * 10) / 10));
  return {
    usedChars: chars,
    usedBytes,
    quotaChars: ESTIMATED_LOCAL_STORAGE_QUOTA_CHARS,
    quotaBytes,
    percent,
    estimated: true,
  };
}

export interface IdbStorageStats {
  builds: StorageGroupStats;
  optimizer: StorageGroupStats;
  submissions: StorageGroupStats;
  apiCache: StorageGroupStats;
  totalCount: number;
  totalBytes: number;
}

/** Classify an IndexedDB cache key into a Settings storage row (null = not app cache data). */
export function classifyIdbStorageKey(key: string): 'optimizer' | 'submissions' | 'apiCache' | null {
  if (key.startsWith(IDB_RECEIPT_SNAPSHOT_PREFIX)) return 'submissions';
  if (key === OPTIMIZE_JOBS_KEY) return 'optimizer';
  if (isIruCacheStorageKey(key)) return 'apiCache';
  return null;
}

/** Aggregate IndexedDB cache + builds-database entries for Settings breakdown rows. */
export function buildIdbStorageStats(
  entries: readonly (readonly [string, string])[],
  buildsStats?: StorageGroupStats | null,
): IdbStorageStats {
  const buckets: Record<'optimizer' | 'submissions' | 'apiCache', { keys: string[]; bytes: number }> = {
    optimizer: { keys: [], bytes: 0 },
    submissions: { keys: [], bytes: 0 },
    apiCache: { keys: [], bytes: 0 },
  };
  for (const [key, value] of entries) {
    const group = classifyIdbStorageKey(key);
    if (!group) continue;
    buckets[group].keys.push(key);
    buckets[group].bytes += (key.length + value.length) * 2;
  }
  const toStats = (bucket: { keys: string[]; bytes: number }): StorageGroupStats => ({
    count: bucket.keys.length,
    bytes: bucket.bytes,
    keys: bucket.keys.sort(),
  });
  const optimizer = toStats(buckets.optimizer);
  const submissions = toStats(buckets.submissions);
  const apiCache = toStats(buckets.apiCache);
  const builds: StorageGroupStats = buildsStats
    ? { count: buildsStats.count, bytes: buildsStats.bytes, keys: [...buildsStats.keys].sort() }
    : { count: 0, bytes: 0, keys: [] };
  return {
    builds,
    optimizer,
    submissions,
    apiCache,
    totalCount: builds.count + optimizer.count + submissions.count + apiCache.count,
    totalBytes: builds.bytes + optimizer.bytes + submissions.bytes + apiCache.bytes,
  };
}

export async function readIdbStorageStats(): Promise<IdbStorageStats> {
  let entries: Array<[string, string]> = [];
  try {
    entries = await idbEntries();
  } catch {
    entries = [];
  }
  let buildsStats: StorageGroupStats | null = null;
  try {
    const stats = await readBuildsDbStats();
    buildsStats = { count: stats.count, bytes: stats.bytes, keys: stats.ids };
  } catch {
    buildsStats = null;
  }
  return buildIdbStorageStats(entries, buildsStats);
}

/** Merge IndexedDB count/bytes into the sync localStorage breakdown (localStorage keys kept). */
export function mergeStorageBreakdownWithIdb(breakdown: StorageBreakdown, idb: IdbStorageStats | null): StorageBreakdown {
  if (!idb) return breakdown;
  const rows = breakdown.rows.map((row) => {
    if (row.id === 'builds') {
      // In IndexedDB mode the legacy localStorage builds key is absent; if it is still present
      // (localStorage fallback session), the local row is authoritative and must not double-count.
      const extra = idb.builds;
      if (row.count > 0 || !extra || extra.count === 0) return row;
      return { ...row, count: extra.count, bytes: extra.bytes };
    }
    const extra = row.id === 'optimizer' || row.id === 'submissions' || row.id === 'apiCache' ? idb[row.id] : null;
    if (!extra || extra.count === 0) return row;
    return { ...row, count: row.count + extra.count, bytes: row.bytes + extra.bytes };
  });
  return {
    ...breakdown,
    rows,
    totalKeys: rows.reduce((n, row) => n + row.count, 0),
    totalBytes: rows.reduce((n, row) => n + row.bytes, 0),
    buildCount: breakdown.buildCount > 0 ? breakdown.buildCount : idb.builds.count,
  };
}

/* --------------------------------------------------------------------------
   Group stats + clearing (local groups + session group)
   -------------------------------------------------------------------------- */

export interface StorageGroupStats {
  count: number;
  bytes: number;
  keys: string[];
}

function collectStats(storage: BackupStorage | null | undefined, match: (key: string) => boolean): StorageGroupStats {
  if (!storage) return { count: 0, bytes: 0, keys: [] };
  let keys: string[] = [];
  try { keys = listStorageKeys(storage); } catch { return { count: 0, bytes: 0, keys: [] }; }
  const matched: string[] = [];
  let bytes = 0;
  for (const key of keys) {
    if (!match(key)) continue;
    const value = safeGet(storage, key);
    matched.push(key);
    bytes += (key.length + (value?.length ?? 0)) * 2;
  }
  matched.sort();
  return { count: matched.length, bytes, keys: matched };
}

/** Stats for any sessionStorage-only app key (Compare picks/sets, Playbook snapshots, scenarios, clipboard). */
export function readSessionStorageStats(session: BackupStorage | null | undefined): StorageGroupStats {
  return collectStats(session, isAppSessionKey);
}

/** Stats for one local storage row (saved builds row counts storage keys; UI shows live build count). */
export function readStorageGroupStats(
  id: StorageBreakdownGroupId,
  local: BackupStorage | null | undefined,
  session?: BackupStorage | null | undefined,
): StorageGroupStats {
  if (id === 'apiCache') return collectStats(local, isAppCacheKey);
  if (id === 'builds') return collectStats(local, (key) => key === BUILDS_STORAGE_KEY);
  return collectStats(local, (key) => classifyLocalStorageKey(key) === id);
}

/** Unified stats reader for table rows, including the sessionStorage row. */
export function readTableGroupStats(
  id: StorageTableGroupId,
  local: BackupStorage | null | undefined,
  session: BackupStorage | null | undefined,
): StorageGroupStats {
  if (id === 'session') return readSessionStorageStats(session);
  return readStorageGroupStats(id, local, session);
}

/** Clear every sessionStorage-only app key. Returns removed keys sorted. */
export function clearSessionStorage(session: BackupStorage | null | undefined): string[] {
  if (!session) return [];
  const keys = readSessionStorageStats(session).keys;
  return clearLocalKeys(session, { keys });
}

/** Clear one local storage group (including API cache). Returns removed keys sorted. */
export function clearLocalStorageGroup(
  id: StorageBreakdownGroupId,
  local: BackupStorage | null | undefined,
): string[] {
  if (!local) return [];
  const keys = readStorageGroupStats(id, local).keys;
  return clearLocalKeys(local, { keys });
}

/** Clear one table data group (local or session). Returns removed keys sorted. */
export function clearTableGroup(
  id: StorageTableGroupId,
  local: BackupStorage | null | undefined,
  session: BackupStorage | null | undefined,
): string[] {
  if (id === 'session') return clearSessionStorage(session);
  return clearLocalStorageGroup(id, local);
}

/**
 * Reset settings only (keep saved builds): clears every local preference key. API cache is kept
 * (it is a cache, not a setting) and saved builds stay untouched. Returns removed keys sorted.
 */
export function resetSettingsKeepBuilds(local: BackupStorage | null | undefined): string[] {
  if (!local) return [];
  const keys = listStorageKeys(local).filter(isAppPrefKey);
  return clearLocalKeys(local, { keys });
}

/* --------------------------------------------------------------------------
   Undo snapshots
   -------------------------------------------------------------------------- */

export interface StorageSnapshot {
  local: Record<string, string | null>;
  session: Record<string, string | null>;
}

function captureKeys(
  storage: BackupStorage | null | undefined,
  keys: readonly string[],
  prefixes: readonly string[],
): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  if (!storage) return out;
  const matched = new Set<string>();
  for (const key of keys) {
    if (key) matched.add(key);
  }
  if (prefixes.length > 0) {
    for (const key of listStorageKeys(storage)) {
      if (prefixes.some((prefix) => prefix.length > 0 && key.startsWith(prefix))) matched.add(key);
    }
  }
  for (const key of Array.from(matched).sort()) out[key] = safeGet(storage, key);
  return out;
}

export function snapshotLocalKeys(
  local: BackupStorage | null | undefined,
  keys: readonly string[] = [],
  prefixes: readonly string[] = [],
): StorageSnapshot {
  return { local: captureKeys(local, keys, prefixes), session: {} };
}

export function snapshotSessionKeys(
  session: BackupStorage | null | undefined,
  keys: readonly string[] = [],
  prefixes: readonly string[] = [],
): StorageSnapshot {
  return { local: {}, session: captureKeys(session, keys, prefixes) };
}

export function snapshotAllSessionKeys(session: BackupStorage | null | undefined): StorageSnapshot {
  if (!session) return { local: {}, session: {} };
  const keys = listStorageKeys(session).filter(isAppSessionKey);
  return snapshotSessionKeys(session, keys);
}

/** Snapshot every local app preference key (used before Reset settings only). */
export function snapshotAllLocalPrefKeys(local: BackupStorage | null | undefined): StorageSnapshot {
  if (!local) return { local: {}, session: {} };
  const keys = listStorageKeys(local).filter(isAppPrefKey);
  return snapshotLocalKeys(local, keys);
}

/** Snapshot every local app storage key except saved builds (used for Delete everything / settings reset undo). */
export function snapshotAllLocalPrefsAndCache(local: BackupStorage | null | undefined): StorageSnapshot {
  if (!local) return { local: {}, session: {} };
  const keys = listStorageKeys(local).filter((key) => isAppPrefKey(key) || isAppCacheKey(key));
  return snapshotLocalKeys(local, keys);
}

export function mergeStorageSnapshots(...snapshots: StorageSnapshot[]): StorageSnapshot {
  const merged: StorageSnapshot = { local: {}, session: {} };
  for (const snapshot of snapshots) {
    Object.assign(merged.local, snapshot.local);
    Object.assign(merged.session, snapshot.session);
  }
  return merged;
}

function applySnapshotEntries(storage: BackupStorage | null | undefined, entries: Record<string, string | null>): string[] {
  if (!storage) return [];
  const restored: string[] = [];
  for (const [key, value] of Object.entries(entries)) {
    try {
      if (value === null || value === undefined) storage.removeItem(key);
      else storage.setItem(key, value);
      restored.push(key);
    } catch {
      // ignore hostile/full storage
    }
  }
  return restored.sort();
}

/** Restore a snapshot captured earlier. Null values remove keys created after the snapshot. */
export function restoreStorageSnapshot(
  local: BackupStorage | null | undefined,
  session: BackupStorage | null | undefined,
  snapshot: StorageSnapshot,
): { local: string[]; session: string[] } {
  return {
    local: applySnapshotEntries(local, snapshot.local),
    session: applySnapshotEntries(session, snapshot.session),
  };
}

/* --------------------------------------------------------------------------
   Last export timestamp
   -------------------------------------------------------------------------- */

export function readLastExport(storage: BackupStorage | null | undefined): string | null {
  if (!storage) return null;
  const raw = safeGet(storage, LAST_EXPORT_KEY);
  if (!raw) return null;
  return Number.isFinite(Date.parse(raw)) ? raw : null;
}

export function writeLastExport(
  storage: BackupStorage | null | undefined,
  when: Date | string = new Date(),
): string | null {
  const iso = typeof when === 'string' ? when : when.toISOString();
  if (!Number.isFinite(Date.parse(iso))) return null;
  if (storage) {
    try { storage.setItem(LAST_EXPORT_KEY, iso); } catch { /* ignore */ }
  }
  return iso;
}

/** Days without an export before Settings marks the backup as overdue. */
export const EXPORT_REMINDER_DAYS = 14;
export const EXPORT_REMINDER_MS = EXPORT_REMINDER_DAYS * 24 * 60 * 60 * 1000;

export interface ExportReminder {
  lastExport: string | null;
  overdue: boolean;
  /** Whole days since the last export (0 for today/future); null when never exported. */
  ageDays: number | null;
  /** Warning line for the summary cell; null when a recent backup exists. */
  warning: string | null;
}

/**
 * Export reminder: never exported or older than 14 days is overdue.
 * Keeps the existing last-export key/timestamp behavior.
 */
export function readExportReminder(
  storage: BackupStorage | null | undefined,
  now: number = Date.now(),
): ExportReminder {
  const lastExport = readLastExport(storage);
  if (!lastExport) {
    return { lastExport: null, overdue: true, ageDays: null, warning: 'Never — export a backup' };
  }
  const time = Date.parse(lastExport);
  const effectiveNow = Number.isFinite(now) ? now : Date.now();
  const ageMs = effectiveNow - time;
  const ageDays = Math.max(0, Math.floor(ageMs / (24 * 60 * 60 * 1000)));
  const overdue = ageMs > EXPORT_REMINDER_MS;
  return {
    lastExport,
    overdue,
    ageDays,
    warning: overdue ? 'Overdue — export a backup' : null,
  };
}

/* --------------------------------------------------------------------------
   Browser storage (Storage API: estimate / persisted / persist)
   -------------------------------------------------------------------------- */

export interface StorageManagerLike {
  estimate?: () => Promise<{ usage?: number; quota?: number } | undefined>;
  persisted?: () => Promise<boolean>;
  persist?: () => Promise<boolean>;
}

export interface BrowserStorageEstimate {
  supported: boolean;
  usageBytes: number | null;
  quotaBytes: number | null;
  /** 0..100 rounded to one decimal; null when unavailable. */
  percent: number | null;
}

export type BrowserPersistState = 'protected' | 'unprotected' | 'unsupported';
export type BrowserPersistRequestResult = 'granted' | 'denied' | 'unsupported';

function resolveStorageManager(input: StorageManagerLike | null | undefined): StorageManagerLike | null {
  if (input !== undefined) return input;
  try {
    if (typeof navigator === 'undefined') return null;
    const storage = (navigator as Navigator & { storage?: StorageManagerLike }).storage;
    return storage ?? null;
  } catch {
    return null;
  }
}

/** Browser Storage API manager from navigator.storage (null when unavailable/blocked). */
export function getBrowserStorageManager(): StorageManagerLike | null {
  return resolveStorageManager(undefined);
}

/**
 * Browser-reported usage/quota estimate via navigator.storage.estimate().
 * Coverage varies: typically IndexedDB, Cache Storage and service worker data, and it may
 * exclude localStorage. Unsupported/error returns `{ supported: false }` without throwing.
 */
export async function readBrowserStorageEstimate(
  managerInput?: StorageManagerLike | null,
): Promise<BrowserStorageEstimate> {
  const manager = resolveStorageManager(managerInput);
  if (!manager || typeof manager.estimate !== 'function') {
    return { supported: false, usageBytes: null, quotaBytes: null, percent: null };
  }
  try {
    const raw = await manager.estimate();
    const usage = typeof raw?.usage === 'number' && Number.isFinite(raw.usage) && raw.usage >= 0 ? raw.usage : null;
    const quota = typeof raw?.quota === 'number' && Number.isFinite(raw.quota) && raw.quota >= 0 ? raw.quota : null;
    if (usage === null || quota === null) {
      return { supported: false, usageBytes: null, quotaBytes: null, percent: null };
    }
    const rawPct = quota > 0 ? (usage / quota) * 100 : 0;
    const percent = Math.min(100, Math.max(0, Math.round(rawPct * 10) / 10));
    return { supported: true, usageBytes: usage, quotaBytes: quota, percent };
  } catch {
    return { supported: false, usageBytes: null, quotaBytes: null, percent: null };
  }
}

/** Persistent-storage status via navigator.storage.persisted(). */
export async function readBrowserPersistStatus(
  managerInput?: StorageManagerLike | null,
): Promise<BrowserPersistState> {
  const manager = resolveStorageManager(managerInput);
  if (!manager || typeof manager.persisted !== 'function') return 'unsupported';
  try {
    return (await manager.persisted()) ? 'protected' : 'unprotected';
  } catch {
    return 'unsupported';
  }
}

/** True when the browser exposes navigator.storage.persist() for the Protect storage button. */
export function canRequestPersistentStorage(managerInput?: StorageManagerLike | null): boolean {
  const manager = resolveStorageManager(managerInput);
  return !!manager && typeof manager.persist === 'function';
}

/** Request persistent storage on explicit user action; never throws. */
export async function requestPersistentStorage(
  managerInput?: StorageManagerLike | null,
): Promise<BrowserPersistRequestResult> {
  const manager = resolveStorageManager(managerInput);
  if (!manager || typeof manager.persist !== 'function') return 'unsupported';
  try {
    return (await manager.persist()) ? 'granted' : 'denied';
  } catch {
    return 'denied';
  }
}

export function browserPersistStatusLabel(status: BrowserPersistState | null): string {
  if (status === 'protected') return 'Protected: Yes';
  if (status === 'unprotected') return 'Protected: No';
  if (status === 'unsupported') return 'Protected: Unsupported';
  return 'Protected: …';
}

/* --------------------------------------------------------------------------
   Runtime CacheStorage: sprite cache + app-shell precache info
   -------------------------------------------------------------------------- */

export interface CacheStorageLike {
  keys(): Promise<readonly string[]>;
  delete(name: string): Promise<boolean>;
}

function defaultCacheStorage(): CacheStorageLike | null {
  try {
    if (typeof globalThis !== 'undefined' && 'caches' in globalThis) {
      return (globalThis as unknown as { caches?: CacheStorageLike }).caches ?? null;
    }
  } catch {
    // CacheStorage unavailable
  }
  return null;
}

async function listCacheNames(
  prefix: string,
  cacheStorage?: CacheStorageLike | null,
): Promise<string[] | null> {
  const store = cacheStorage === undefined ? defaultCacheStorage() : cacheStorage;
  if (!store) return null;
  let names: readonly string[] = [];
  try {
    names = await store.keys();
  } catch {
    return [];
  }
  return names.filter((name) => name.startsWith(prefix)).sort();
}

/** List runtime sprite caches (null when CacheStorage is unavailable). */
export function readSpriteCacheNames(cacheStorage?: CacheStorageLike | null): Promise<string[] | null> {
  return listCacheNames(SPRITE_CACHE_PREFIX, cacheStorage);
}

/** List service-worker app-shell precache stores (null when CacheStorage is unavailable). */
export function readAppShellCacheNames(cacheStorage?: CacheStorageLike | null): Promise<string[] | null> {
  return listCacheNames(APP_SHELL_CACHE_PREFIX, cacheStorage);
}

/**
 * Delete the runtime workbox sprite cache(s) (keeps the app-shell precache intact).
 * Returns the deleted cache names, or null when CacheStorage is not available.
 */
export async function clearSpriteCaches(cacheStorage?: CacheStorageLike | null): Promise<string[] | null> {
  const store = cacheStorage === undefined ? defaultCacheStorage() : cacheStorage;
  if (!store) return null;
  let names: readonly string[] = [];
  try {
    names = await store.keys();
  } catch {
    return [];
  }
  const removed: string[] = [];
  for (const name of names) {
    if (!name.startsWith(SPRITE_CACHE_PREFIX)) continue;
    try {
      if (await store.delete(name)) removed.push(name);
    } catch {
      // ignore individual delete failures
    }
  }
  return removed.sort();
}

/** Keep the session-key registry exported for tests that assert data coverage. */
export const SESSION_STORAGE_KEYS = APP_SESSION_ONLY_KEYS;
export const SESSION_STORAGE_PREFIXES = APP_SESSION_ONLY_PREFIXES;

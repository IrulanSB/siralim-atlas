/**
 * Safe local-storage cleanup shared by boot cleanup, quota auto-recovery and Settings.
 *
 * Only regenerable/transient data is ever removed:
 * - legacy optimizer results (`atlas.optimize.result.*`) and legacy localStorage jobs
 * - legacy localStorage API caches (ballots/auth/cloudSync are preserved)
 * - orphaned per-build keys for builds that no longer exist (plus their per-build submit drafts)
 * - optional picker memory keys (transient UI convenience)
 * - expired IndexedDB API cache entries and terminal IndexedDB optimizer jobs
 *
 * Builds, corrupt-backup, the pending-edit journal, the prior-library marker, receipts
 * metadata/snapshots, drafts for existing builds, notes, ballots, auth and cloud sync state
 * are never removed here.
 */
import { idbDelete, idbEntries, idbGet, idbSet } from './idbStore';
import {
  BUILDS_JOURNAL_KEY, BUILDS_STATE_MARKER_KEY, CORRUPT_BUILDS_BACKUP_KEY, IDB_OPTIMIZE_JOBS_KEY,
  IRU_NAMESPACE_PREFIX, isIruCacheStorageKey, isLegacyOptimizeResultKey, isPickerMemoryKey,
  LEGACY_OPTIMIZE_JOBS_KEY, PICKER_MEMORY_PREFIX,
} from './storageKeys';

const BUILDS_KEY = 'siralim-atlas.builds.v1';
const SUBMIT_DRAFTS_KEY = 'siralim-atlas.submit-drafts.v2';
const DEFAULT_API_CACHE_TTL_MS = 60 * 60 * 1000;

export interface CleanupStorage {
  getItem(key: string): string | null;
  setItem?(key: string, value: string): void;
  removeItem?(key: string): void;
  key?(index: number): string | null;
  readonly length?: number;
}

export interface CleanupResult {
  freedBytes: number;
  freedChars: number;
  freedKeys: string[];
  freedItems: number;
}

export interface SyncCleanupOptions {
  /** Current saved build ids (when provided, per-build keys for other ids are orphaned). */
  knownBuildIds?: Iterable<string> | null;
  /** Remove every per-build key for this specific build id (used by build delete). */
  orphanBuildId?: string | null;
  /** Remove transient picker memory keys (safe, regenerable). */
  removePickerMemory?: boolean;
  /** Remove legacy optimizer result/jobs/API cache keys (default true). */
  removeLegacy?: boolean;
}

export interface FreeSpaceOptions extends SyncCleanupOptions {
  now?: number;
  /** Prune only expired API cache entries (default true). */
  expiredCacheOnly?: boolean;
}

function safeKeys(storage: CleanupStorage | null | undefined): string[] {
  if (!storage || typeof storage.key !== 'function') return [];
  const keys: string[] = [];
  try {
    const length = typeof storage.length === 'number' && Number.isFinite(storage.length) ? storage.length : 0;
    for (let i = 0; i < length; i += 1) {
      const key = storage.key(i);
      if (typeof key === 'string' && key) keys.push(key);
    }
  } catch {
    return [];
  }
  return keys;
}

function safeGet(storage: CleanupStorage, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function removeKey(storage: CleanupStorage, key: string): { chars: number } {
  if (typeof storage.removeItem !== 'function') return { chars: 0 };
  const value = safeGet(storage, key);
  try {
    storage.removeItem(key);
    return { chars: key.length + (value?.length ?? 0) };
  } catch {
    return { chars: 0 };
  }
}

/** Returns the owning build id for a per-build preference key, or null. */
export function perBuildKeyOwner(key: string): string | null {
  const stripSuffix = (prefix: string, suffix: string): string | null => {
    if (!key.startsWith(prefix) || !key.endsWith(suffix)) return null;
    const id = key.slice(prefix.length, key.length - suffix.length);
    return id || null;
  };
  const simple =
    stripSuffix('atlas.optimize.config.build.', '.v1')
    ?? stripSuffix('atlas.optimize.result.build.', '.v1')
    ?? stripSuffix('atlas.playbook.build.', '.v1')
    ?? stripSuffix('atlas.playbook.config.build.', '.v2')
    ?? stripSuffix('atlas.playbook.progress.', '.v1')
    ?? stripSuffix('atlas.numbers.ticks.', '.v1');
  if (simple) return simple;
  if (key.startsWith('atlas.advisor.dismissed.v1.')) {
    const id = key.slice('atlas.advisor.dismissed.v1.'.length);
    return id || null;
  }
  if (key.startsWith(PICKER_MEMORY_PREFIX)) {
    const rest = key.slice(PICKER_MEMORY_PREFIX.length);
    const cut = rest.indexOf('.');
    const id = cut >= 0 ? rest.slice(0, cut) : rest;
    return id || null;
  }
  for (const prefix of ['atlas.acquisition.ui.', 'atlas.acquisition.progress.']) {
    const encoded = stripSuffix(prefix, '.v1');
    if (encoded) {
      try {
        return decodeURIComponent(encoded) || encoded;
      } catch {
        return encoded;
      }
    }
  }
  return null;
}

function addFreed(result: CleanupResult, key: string, chars: number, items = 1): void {
  if (chars <= 0) return;
  result.freedChars += chars;
  result.freedBytes += chars * 2;
  result.freedKeys.push(key);
  result.freedItems += items;
}

function pruneDraftEntries(
  storage: CleanupStorage,
  knownIds: Set<string> | null,
  orphanId: string | null,
  result: CleanupResult,
): void {
  if (!knownIds && !orphanId) return;
  const raw = safeGet(storage, SUBMIT_DRAFTS_KEY);
  if (!raw || typeof storage.setItem !== 'function') return;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
  const map = parsed as Record<string, unknown>;
  const next: Record<string, unknown> = {};
  let removed = 0;
  for (const [id, value] of Object.entries(map)) {
    const drop = (orphanId && id === orphanId) || (knownIds && !knownIds.has(id));
    if (drop) {
      removed += 1;
      continue;
    }
    next[id] = value;
  }
  if (removed === 0) return;
  const serialized = JSON.stringify(next);
  try {
    storage.setItem(SUBMIT_DRAFTS_KEY, serialized);
    addFreed(result, SUBMIT_DRAFTS_KEY, Math.max(0, raw.length - serialized.length), removed);
  } catch {
    // Ignore quota/blocked rewrites; nothing was lost.
  }
}

/**
 * Synchronous localStorage cleanup. Never touches saved builds, corrupt backup, receipts
 * metadata, drafts for existing builds, notes, ballots, auth or cloud sync state.
 */
export function cleanupLegacyStorage(
  storage: CleanupStorage | null | undefined,
  options: SyncCleanupOptions = {},
): CleanupResult {
  const result: CleanupResult = { freedBytes: 0, freedChars: 0, freedKeys: [], freedItems: 0 };
  if (!storage || typeof storage.removeItem !== 'function') return result;
  const knownIds = options.knownBuildIds ? new Set(options.knownBuildIds) : null;
  const orphanId = options.orphanBuildId ?? null;
  const removeLegacy = options.removeLegacy !== false;
  const removePickerMemory = options.removePickerMemory === true;

  const keys = safeKeys(storage);
  const seen = new Set<string>();
  const consider = (key: string) => {
    if (!key || seen.has(key)) return;
    seen.add(key);
    if (
      key === BUILDS_KEY || key === CORRUPT_BUILDS_BACKUP_KEY
      || key === BUILDS_JOURNAL_KEY || key === BUILDS_STATE_MARKER_KEY
    ) return;
    if (key === SUBMIT_DRAFTS_KEY) return; // handled as a map below
    let drop = false;
    if (removeLegacy && (isLegacyOptimizeResultKey(key) || isIruCacheStorageKey(key) || key === LEGACY_OPTIMIZE_JOBS_KEY)) {
      drop = true;
    }
    if (!drop && removePickerMemory && isPickerMemoryKey(key)) drop = true;
    if (!drop) {
      const owner = perBuildKeyOwner(key);
      if (owner && ((knownIds && !knownIds.has(owner)) || (orphanId && owner === orphanId))) drop = true;
    }
    if (!drop) return;
    const removed = removeKey(storage, key);
    if (removed.chars > 0) addFreed(result, key, removed.chars);
  };
  for (const key of keys) consider(key);
  // Fallback for storage mocks that can iterate but not expose key/length (not expected).
  if (keys.length === 0) {
    const candidates = [LEGACY_OPTIMIZE_JOBS_KEY, 'atlas.optimize.result.global.v1'];
    for (const key of candidates) {
      if (removeLegacy && safeGet(storage, key) != null) {
        const removed = removeKey(storage, key);
        if (removed.chars > 0) addFreed(result, key, removed.chars);
      }
    }
  }
  pruneDraftEntries(storage, knownIds, orphanId, result);
  return result;
}

/** Remove all per-build keys (and that build's submit draft) after a build is deleted. */
export function removeBuildScopedStorageKeys(
  storage: CleanupStorage | null | undefined,
  buildId: string,
): CleanupResult {
  if (!buildId) return { freedBytes: 0, freedChars: 0, freedKeys: [], freedItems: 0 };
  return cleanupLegacyStorage(storage, { orphanBuildId: buildId, removeLegacy: false });
}

function parseBuildIdsFromStorage(storage: CleanupStorage): string[] | null {
  const raw = safeGet(storage, BUILDS_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return null;
    const ids: string[] = [];
    for (const item of parsed) {
      if (item && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string') {
        ids.push((item as { id: string }).id);
      }
    }
    return ids;
  } catch {
    return null;
  }
}

/** Synchronous boot cleanup: frees legacy optimizer results/caches before the first save. */
export function runStartupStorageCleanup(
  storage: CleanupStorage | null | undefined,
  knownBuildIds?: Iterable<string> | null,
): CleanupResult {
  if (!storage) return { freedBytes: 0, freedChars: 0, freedKeys: [], freedItems: 0 };
  let ids: Iterable<string> | null | undefined = knownBuildIds;
  if (ids === undefined || ids === null) {
    // Only prune orphan per-build keys when the saved builds payload is readable/valid.
    const parsed = parseBuildIdsFromStorage(storage);
    if (parsed) ids = parsed;
  }
  return cleanupLegacyStorage(storage, { knownBuildIds: ids ?? null, removePickerMemory: false, removeLegacy: true });
}

export interface IdbCleanupResult extends CleanupResult {
  removedCacheEntries: number;
  removedJobRecords: number;
}

function parseCacheEnvelopeAge(raw: string, now: number): number | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const savedAt = (parsed as { savedAt?: unknown }).savedAt;
    if (typeof savedAt !== 'number' || !Number.isFinite(savedAt)) return null;
    return now - savedAt;
  } catch {
    return null;
  }
}

/** Prune expired/regenerable IndexedDB cache entries + terminal optimizer jobs. */
export async function freeIndexedDbSpaceSafely(options: { now?: number; expiredCacheOnly?: boolean } = {}): Promise<IdbCleanupResult> {
  const result: IdbCleanupResult = {
    freedBytes: 0, freedChars: 0, freedKeys: [], freedItems: 0,
    removedCacheEntries: 0, removedJobRecords: 0,
  };
  let entries: Array<[string, string]> = [];
  try {
    entries = await idbEntries();
  } catch {
    return result;
  }
  const now = options.now ?? Date.now();
  const expiredOnly = options.expiredCacheOnly !== false;
  for (const [key, value] of entries) {
    if (key.startsWith(IRU_NAMESPACE_PREFIX) && !isIruCacheStorageKey(key)) continue; // never prune persistent keys
    if (key.startsWith(IRU_NAMESPACE_PREFIX)) {
      const age = parseCacheEnvelopeAge(value, now);
      const expired = age === null || age < 0 || age > DEFAULT_API_CACHE_TTL_MS;
      if (expiredOnly && !expired) continue;
      await idbDelete(key);
      addFreed(result, key, key.length + value.length);
      result.removedCacheEntries += 1;
      continue;
    }
    if (key === IDB_OPTIMIZE_JOBS_KEY) {
      let parsed: unknown;
      try { parsed = JSON.parse(value); } catch { parsed = null; }
      const jobsRaw = Array.isArray(parsed)
        ? parsed
        : (parsed && typeof parsed === 'object' && Array.isArray((parsed as { jobs?: unknown }).jobs) ? (parsed as { jobs: unknown[] }).jobs : null);
      if (!jobsRaw) {
        await idbDelete(key);
        addFreed(result, key, key.length + value.length);
        result.removedJobRecords += 1;
        continue;
      }
      const isTerminal = (job: unknown): boolean => {
        if (!job || typeof job !== 'object') return true;
        const status = (job as { status?: unknown }).status;
        return status === 'done' || status === 'error' || status === 'cancelled';
      };
      const kept = jobsRaw.filter((job) => !isTerminal(job));
      if (kept.length === jobsRaw.length) continue;
      result.removedJobRecords += jobsRaw.length - kept.length;
      if (kept.length === 0) {
        await idbDelete(key);
        addFreed(result, key, key.length + value.length, jobsRaw.length - kept.length);
      } else {
        const payload = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
          ? { ...(parsed as Record<string, unknown>), jobs: kept }
          : { version: 1, savedAt: Date.now(), jobs: kept };
        const next = JSON.stringify(payload);
        await idbSet(key, next);
        addFreed(result, key, Math.max(0, value.length - next.length), jobsRaw.length - kept.length);
      }
    }
  }
  return result;
}

/**
 * Free regenerable local space: synchronous localStorage cleanup + IndexedDB cache/jobs
 * cleanup. Used by Settings → Storage ("Free space safely").
 */
export async function freeSpaceSafely(
  storage: CleanupStorage | null | undefined,
  options: FreeSpaceOptions = {},
): Promise<CleanupResult & { removedCacheEntries: number; removedJobRecords: number }> {
  const sync = cleanupLegacyStorage(storage, {
    knownBuildIds: options.knownBuildIds ?? null,
    orphanBuildId: options.orphanBuildId ?? null,
    removePickerMemory: options.removePickerMemory !== false,
    removeLegacy: options.removeLegacy !== false,
  });
  const idb = await freeIndexedDbSpaceSafely({
    now: options.now,
    expiredCacheOnly: options.expiredCacheOnly,
  });
  return {
    freedBytes: sync.freedBytes + idb.freedBytes,
    freedChars: sync.freedChars + idb.freedChars,
    freedKeys: [...sync.freedKeys, ...idb.freedKeys],
    freedItems: sync.freedItems + idb.freedItems,
    removedCacheEntries: idb.removedCacheEntries,
    removedJobRecords: idb.removedJobRecords,
  };
}

/** Format freed bytes like the rest of Settings (binary units). */
export function formatFreedBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) {
    const kb = bytes / 1024;
    return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Read IDB entries (re-export used by cleanup/tests). */
export async function readIndexedDbEntries(): Promise<Array<[string, string]>> {
  try {
    return await idbEntries();
  } catch {
    return [];
  }
}

export async function readIndexedDbValue(key: string): Promise<string | null> {
  try {
    return await idbGet(key);
  } catch {
    return null;
  }
}

export const IDB_HELPERS = { idbDelete, idbEntries, idbGet, idbSet };

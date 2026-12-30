/**
 * Shared storage key vocabulary for cache cleanup, IndexedDB migration and slim backups.
 * Keep literal values in sync with the modules that own each feature key.
 */

/** Optional community API namespace. Only auth, cloud sync state and ballots stay in localStorage. */
export const IRU_NAMESPACE_PREFIX = 'siralim-atlas.iru.';
export const IRU_AUTH_STORAGE_KEY = 'siralim-atlas.iru.auth.v1';
export const IRU_CLOUD_SYNC_STORAGE_KEY = 'siralim-atlas.iru.cloudSync.v1';
export const IRU_BALLOT_STORAGE_PREFIX = 'siralim-atlas.iru.ballots.v1:';

/** True for the small persistent community keys that must never be pruned as API cache. */
export function isIruPersistentStorageKey(key: string): boolean {
  if (key === IRU_AUTH_STORAGE_KEY || key === IRU_CLOUD_SYNC_STORAGE_KEY) return true;
  return key.startsWith(IRU_BALLOT_STORAGE_PREFIX);
}

/** True for regenerable API response cache keys (pending feed, votes, submission detail/votes). */
export function isIruCacheStorageKey(key: string): boolean {
  return key.startsWith(IRU_NAMESPACE_PREFIX) && !isIruPersistentStorageKey(key);
}

/** Legacy optimizer result keys (results are session-only since v4.6). */
export const LEGACY_OPTIMIZE_RESULT_GLOBAL_KEY = 'atlas.optimize.result.global.v1';
export const LEGACY_OPTIMIZE_RESULT_BUILD_PREFIX = 'atlas.optimize.result.build.';
export const LEGACY_OPTIMIZE_RESULT_PREFIX = 'atlas.optimize.result.';

/** Legacy localStorage optimizer jobs key (jobs now live in IndexedDB). */
export const LEGACY_OPTIMIZE_JOBS_KEY = 'atlas.optimize.jobs.v1';

/** Corrupt saved-builds payload preserved for recovery (never auto-deleted or backed up). */
export const CORRUPT_BUILDS_BACKUP_KEY = 'siralim-atlas.builds.v1.corrupt-backup';

/** Write-ahead journal for pending saved-build edits (never auto-deleted, reset or backed up). */
export const BUILDS_JOURNAL_KEY = 'siralim-atlas.builds.journal.v1';

/** Prior-library marker used to detect unexpected builds DB eviction/corruption on boot. */
export const BUILDS_STATE_MARKER_KEY = 'siralim-atlas.builds.state.v1';

/** Critical pending/recovery build state protected from cleanup, reset and slim backups. */
export function isBuildsProtectedStorageKey(key: string): boolean {
  return key === CORRUPT_BUILDS_BACKUP_KEY || key === BUILDS_JOURNAL_KEY || key === BUILDS_STATE_MARKER_KEY;
}

/** Per-build picker memory keys (transient UI convenience). */
export const PICKER_MEMORY_PREFIX = 'siralim.atlas.picker.memory.v1.';

/** IndexedDB keys (siralim-atlas-cache / kv). */
export const IDB_RECEIPT_SNAPSHOT_PREFIX = 'receipt:';
export const IDB_OPTIMIZE_JOBS_KEY = LEGACY_OPTIMIZE_JOBS_KEY;

export function isLegacyOptimizeResultKey(key: string): boolean {
  return key.startsWith(LEGACY_OPTIMIZE_RESULT_PREFIX);
}

export function isPickerMemoryKey(key: string): boolean {
  return key.startsWith(PICKER_MEMORY_PREFIX);
}

export function receiptSnapshotIdbKey(submissionId: string): string {
  return `${IDB_RECEIPT_SNAPSHOT_PREFIX}${submissionId}`;
}

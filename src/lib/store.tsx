import React, { createContext, useCallback, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import type { AppData, Build, DataIndexes } from './types';
import { useAppData } from './data';
import { createEmptyBuild, normalizeBuildGems } from './build';
import { migrateLegacyBuild, migrateStoredBuilds } from './buildMigration';
import { clearAcquisitionDone } from './acquisition';
import {
  BUILD_HISTORY_LIMIT, canRedoBuildHistory, canUndoBuildHistory, recordBuildEdit, redoBuildHistory, undoBuildHistory,
} from './buildHistory';
import type { BuildHistoryState } from './buildHistory';
import {
  cleanupLegacyStorage, formatFreedBytes, freeIndexedDbSpaceSafely, removeBuildScopedStorageKeys,
  runStartupStorageCleanup, type CleanupStorage,
} from './storageCleanup';
import { showGlobalToast } from './toast';
import { clearOptimizeResultState } from './optimizeStore';
import { IRU_CLOUD_SYNC_STORAGE_KEY } from './storageKeys';
import {
  ackBuildsJournalTab, applyBuildsJournal, buildJournalTabInput, clearBuildsJournal,
  clearBuildsJournalTabs, readBuildsJournal, readBuildsPriorStateMarker, writeBuildsJournalTab,
  writeBuildsPriorStateMarker,
  type BuildsJournalOp, type BuildsJournalState,
} from './buildsJournal';
import {
  createBuildsChannel, emitBuildsDataEvent, makeSyncSourceId, withBuildsLock,
  type BroadcastChannelLike, type BuildsBroadcastFactory, type BuildsChannelHandle, type BuildsSyncMessage,
  type BuildsSyncMessageType, type LockManagerLike,
} from './buildsSync';
import {
  createBuildsSnapshot, createIndexedDbBuildsBackend, isBuildsDbMarker, listBuildsSnapshots,
  makeBuildsDbMarker, maybeCreateAutoSnapshot, parseBuildsDbRaw, restoreBuildsSnapshot,
  serializeBuildsDbRawForBackup, verifyBuildsDbContent,
  type BuildsDbMarkerSource, type BuildsDbRawSnapshot, type BuildsDbWriteBatch, type BuildsIdbBackend,
  type BuildsSnapshot, type BuildsSnapshotReason, type ParsedBuildsDb,
} from './buildsIdb';

export const BUILDS_STORAGE_KEY = 'siralim-atlas.builds.v1';
export const BUILDS_CORRUPT_BACKUP_KEY = `${BUILDS_STORAGE_KEY}.corrupt-backup`;
const STORAGE_KEY = BUILDS_STORAGE_KEY;
/** Debounce (idle) for IDB/localStorage writes; batching only, never a data-loss window. */
export const SAVE_DEBOUNCE_MS = 300;
/** Maximum wait from the first pending edit to an IDB commit even while edits keep arriving. */
export const SAVE_MAX_WAIT_MS = 1000;

export type BuildSaveState = 'saving' | 'saved' | 'error';

export interface BuildSaveStatus {
  state: BuildSaveState;
  /** Epoch ms of the last successful write. */
  at?: number;
  /** Human-readable storage failure for tooltips/status. */
  error?: string;
}

export interface UpdateBuildOptions {
  /** Optional history grouping key for edits that should undo together. */
  coalesceKey?: string;
}

export interface DuplicateBuildOptions {
  /** Start the copy with no acquisition ticks instead of carrying the source ticks. */
  resetAcquisitionProgress?: boolean;
}

interface BuildsContextValue {
  builds: Build[];
  createBuild: (name?: string) => Build;
  importBuild: (build: Build) => Build;
  updateBuild: (id: string, updater: (b: Build) => Build, options?: UpdateBuildOptions) => void;
  patchBuild: (id: string, patch: Partial<Build>, options?: UpdateBuildOptions) => void;
  deleteBuild: (id: string) => void;
  duplicateBuild: (id: string, options?: DuplicateBuildOptions) => Build | null;
  undoBuild: (id: string) => void;
  redoBuild: (id: string) => void;
  canUndo: (id: string) => boolean;
  canRedo: (id: string) => boolean;
  saveStatuses: Record<string, BuildSaveStatus>;
  /**
   * Applies cloud-sync local changes (pulled builds / conflict resolutions) and writes the
   * changed builds/order immediately so sync state never runs ahead of local data.
   * Resolves with the resulting builds array and whether the write persisted.
   */
  applySyncedBuilds: (updater: (builds: Build[]) => Build[]) => Promise<{ builds: Build[]; persisted: boolean }>;
  /**
   * Delete one build safely: saves a "Before delete" snapshot first and shows an Undo toast.
   * Undo restores memory + IDB (+ marker/order) and broadcasts to other tabs.
   */
  deleteBuildWithUndo: (id: string) => Promise<boolean>;
  /** Replace the whole saved-build library (backup restore / delete-builds undo). */
  replaceAllBuilds: (builds: Build[]) => Promise<SaveBuildsResult>;
  /** Wait for any pending/in-flight build persistence write to finish. */
  flushPendingBuilds: () => Promise<boolean>;
  /** Capture a rolling local snapshot of the current library (last 3 kept; non-fatal). */
  createSnapshot: (reason: BuildsSnapshotReason, label?: string) => Promise<BuildsSnapshot | null>;
  /** List local build snapshots newest first (empty when IndexedDB is unavailable). */
  listSnapshots: () => Promise<BuildsSnapshot[]>;
}

type BuildActions = Pick<
  BuildsContextValue,
  'createBuild' | 'importBuild' | 'updateBuild' | 'patchBuild' | 'deleteBuild' | 'duplicateBuild'
  | 'undoBuild' | 'redoBuild' | 'canUndo' | 'canRedo' | 'applySyncedBuilds'
  | 'deleteBuildWithUndo'
  | 'replaceAllBuilds' | 'flushPendingBuilds' | 'createSnapshot' | 'listSnapshots'
>;

const DEFAULT_SAVED_STATUS: BuildSaveStatus = Object.freeze({ state: 'saved' });
const EMPTY_BUILDS: Build[] = Object.freeze([]) as unknown as Build[];

export interface BuildsRawStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
  key?(index: number): string | null;
  readonly length?: number;
}

export interface StoredBuildsRaw {
  value: unknown;
  raw: string;
  /** True when the stored payload was not a parseable array and had to be set aside. */
  corrupt: boolean;
  /** True when the corrupt raw payload is safely preserved under BUILDS_CORRUPT_BACKUP_KEY. */
  backedUp: boolean;
}

function defaultBuildsStorage(): BuildsRawStorage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    // hardened/blocked storage
  }
  return null;
}

/** Copies the unreadable payload to the backup key; returns false when storage refuses the write. */
export function backupCorruptBuildsPayload(storage: BuildsRawStorage, raw: string): boolean {
  try {
    storage.setItem(BUILDS_CORRUPT_BACKUP_KEY, raw);
    return true;
  } catch {
    return false;
  }
}

/**
 * Reads the persisted library without destroying an unreadable payload. Corrupt JSON or a
 * non-array value is copied to BUILDS_CORRUPT_BACKUP_KEY; callers must not overwrite the
 * primary key when `backedUp` is false.
 */
export function readStoredBuildsRaw(storage: BuildsRawStorage | null): StoredBuildsRaw | null {
  if (!storage) return null;
  let raw: string | null;
  try {
    raw = storage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return { value: null, raw, corrupt: true, backedUp: backupCorruptBuildsPayload(storage, raw) };
  }
  if (!Array.isArray(value)) {
    return { value, raw, corrupt: true, backedUp: backupCorruptBuildsPayload(storage, raw) };
  }
  return { value, raw, corrupt: false, backedUp: false };
}

export function isQuotaExceededError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  if (typeof DOMException !== 'undefined' && err instanceof DOMException) {
    if (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED' || err.code === 22 || err.code === 1014) return true;
  }
  const rec = err as { name?: unknown; code?: unknown; message?: unknown };
  const name = String(rec.name ?? '');
  if (name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED' || rec.code === 22 || rec.code === 1014) return true;
  const message = String(rec.message ?? '');
  return /quotaexceedederror|quota exceeded|ns_error_dom_quota_reached/i.test(message);
}

function describeStorageError(err: unknown): string {
  if (isQuotaExceededError(err)) return 'Local storage is full.';
  if (typeof DOMException !== 'undefined' && err instanceof DOMException && err.name === 'SecurityError') {
    return 'Local storage is blocked in this browser.';
  }
  if (err && typeof err === 'object' && 'name' in err) {
    const name = String((err as { name?: unknown }).name ?? '');
    if (name === 'SecurityError') return 'Local storage is blocked in this browser.';
  }
  if (err instanceof Error && err.message) return err.message;
  return 'Local storage is unavailable.';
}

export interface SaveBuildsResult {
  ok: boolean;
  error?: string;
  /** True when a quota failure was recovered by freeing regenerable data and retrying. */
  recovered?: boolean;
  /** Estimated bytes freed by auto-cleanup before the retry. */
  freedBytes?: number;
  freedKeys?: string[];
}

export function saveRecoveryMessage(freedBytes: number): string {
  return freedBytes > 0
    ? `Storage was full — freed ${formatFreedBytes(freedBytes)} and saved.`
    : 'Storage was full — saved.';
}

export function saveFailureMessage(error?: string): string {
  const detail = String(error ?? '').trim().replace(/\.+$/, '');
  return detail
    ? `Save failed. Changes aren't saved (${detail}).`
    : "Save failed. Changes aren't saved.";
}

/**
 * Serializes the library in the same single-array JSON format as before, but caches each
 * build's string by object identity so unchanged builds are never re-stringified on save.
 */
function serializeBuilds(builds: readonly Build[], cache: WeakMap<Build, string>): string {
  const parts = new Array<string>(builds.length);
  for (let i = 0; i < builds.length; i += 1) {
    const build = builds[i];
    let json = cache.get(build);
    if (json === undefined) {
      json = JSON.stringify(build);
      cache.set(build, json);
    }
    parts[i] = json;
  }
  return `[${parts.join(',')}]`;
}

/**
 * Save the library, auto-freeing ONLY regenerable data (legacy optimizer results, legacy API
 * caches, legacy jobs, orphaned per-build keys, picker memory) and retrying once on quota
 * errors. Never touches builds, corrupt-backup, receipts, drafts, notes, ballots, auth or sync.
 */
export function saveBuildsWithRecovery(
  storage: BuildsRawStorage | null,
  builds: readonly Build[],
  cache?: WeakMap<Build, string>,
): SaveBuildsResult {
  if (!storage) return { ok: false, error: 'Local storage is unavailable.' };
  let json: string;
  try {
    json = cache ? serializeBuilds(builds, cache) : JSON.stringify(builds);
  } catch (err) {
    return { ok: false, error: describeStorageError(err) };
  }
  try {
    storage.setItem(STORAGE_KEY, json);
    return { ok: true };
  } catch (err) {
    if (!isQuotaExceededError(err)) return { ok: false, error: describeStorageError(err) };
    const cleanup = cleanupLegacyStorage(storage as unknown as CleanupStorage, {
      knownBuildIds: builds.map((b) => b.id),
      removePickerMemory: true,
      removeLegacy: true,
    });
    try {
      storage.setItem(STORAGE_KEY, json);
      return { ok: true, recovered: true, freedBytes: cleanup.freedBytes, freedKeys: cleanup.freedKeys };
    } catch (err2) {
      return {
        ok: false,
        error: describeStorageError(err2),
        freedBytes: cleanup.freedBytes,
        freedKeys: cleanup.freedKeys,
      };
    }
  }
}

function describeBuildsDbError(err: unknown): string {
  if (isQuotaExceededError(err)) return 'Browser storage is full.';
  if (err instanceof Error && err.message) return err.message;
  if (err && typeof err === 'object' && 'message' in err) {
    const message = String((err as { message?: unknown }).message ?? '').trim();
    if (message) return message;
  }
  return 'Saved builds database is unavailable.';
}

/**
 * Write one atomic batch to the builds IndexedDB. On quota failure, free only regenerable data
 * (localStorage legacy/cache/orphan/picker keys + IndexedDB API cache/job metadata) and retry
 * once; never touches builds, snapshots, corrupt backup, receipts, drafts, notes or auth.
 */
/** Read back a committed batch and verify changed records + order (+ marker) before acking. */
async function verifyBuildsDbBatchWrite(
  backend: BuildsIdbBackend,
  batch: BuildsDbWriteBatch,
): Promise<void> {
  const raw = await backend.readRaw();
  if (batch.order) {
    if (!Array.isArray(raw.order)) throw new Error('Saved builds database verification failed: order missing.');
    if (raw.order.length !== batch.order.length) throw new Error('Saved builds database verification failed: order length mismatch.');
    for (let i = 0; i < batch.order.length; i += 1) {
      if (raw.order[i] !== batch.order[i]) throw new Error('Saved builds database verification failed: order mismatch.');
    }
  }
  const records = new Map(raw.records.map((record) => [record.id, record.value]));
  if (batch.clearBuilds) {
    const expectedCount = new Set((batch.puts ?? []).map((put) => put.id)).size;
    if (records.size !== expectedCount) {
      throw new Error('Saved builds database verification failed: unexpected records after clear.');
    }
  }
  for (const put of batch.puts ?? []) {
    if (!records.has(put.id)) throw new Error(`Saved builds database verification failed: missing ${put.id}.`);
    if (safeJson(records.get(put.id)) !== safeJson(put.build)) {
      throw new Error(`Saved builds database verification failed: content mismatch for ${put.id}.`);
    }
  }
  for (const id of batch.deletes ?? []) {
    if (records.has(id)) throw new Error(`Saved builds database verification failed: delete kept ${id}.`);
  }
  if (batch.marker) {
    const marker = raw.marker;
    if (!isBuildsDbMarker(marker)
      || marker.state !== batch.marker.state
      || marker.source !== batch.marker.source
      || (batch.marker.count !== undefined && marker.count !== batch.marker.count)) {
      throw new Error('Saved builds database verification failed: marker mismatch.');
    }
  }
}

async function writeBuildsDbBatchWithRecovery(
  backend: BuildsIdbBackend,
  storage: BuildsRawStorage | null,
  batch: BuildsDbWriteBatch,
  knownBuildIds: readonly string[],
): Promise<SaveBuildsResult> {
  const writeAndVerify = async (): Promise<void> => {
    await backend.writeBatch(batch);
    await verifyBuildsDbBatchWrite(backend, batch);
  };
  try {
    await writeAndVerify();
    return { ok: true };
  } catch (err) {
    if (isQuotaExceededError(err)) {
      const cleanup = cleanupLegacyStorage(storage as unknown as CleanupStorage | null, {
        knownBuildIds,
        removePickerMemory: true,
        removeLegacy: true,
      });
      let idbFreedBytes = 0;
      let idbFreedKeys: string[] = [];
      try {
        const idbCleanup = await freeIndexedDbSpaceSafely({ expiredCacheOnly: false });
        idbFreedBytes = idbCleanup.freedBytes;
        idbFreedKeys = idbCleanup.freedKeys;
      } catch {
        // Best-effort asynchronous cache cleanup.
      }
      const freedBytes = cleanup.freedBytes + idbFreedBytes;
      const freedKeys = [...cleanup.freedKeys, ...idbFreedKeys];
      try {
        await writeAndVerify();
        return { ok: true, recovered: true, freedBytes, freedKeys };
      } catch (err2) {
        return { ok: false, error: describeBuildsDbError(err2), freedBytes, freedKeys };
      }
    }
    // Non-quota failure (e.g. connection dropped/closed/verification mismatch): retry once.
    try {
      await writeAndVerify();
      return { ok: true };
    } catch (err2) {
      return { ok: false, error: describeBuildsDbError(err2) };
    }
  }
}

function compareBuildUpdatedAt(a: string | undefined, b: string | undefined): number {
  const left = typeof a === 'string' ? a : '';
  const right = typeof b === 'string' ? b : '';
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

/**
 * Resolve a delete-undo restore: keep the original id unless the id already exists locally or
 * cloud-sync state holds a tombstone/remote-deleted conflict for it, in which case restore under
 * a fresh local id (cloud sync then uploads it as a new build; no tombstone loop).
 */
export function resolveRestoredBuildAfterDelete(
  build: Build,
  existingIds: ReadonlySet<string>,
  storage: BuildsRawStorage | null,
  now: number = Date.now(),
): Build {
  let cloudUnsafe = existingIds.has(build.id);
  if (storage && !cloudUnsafe) {
    try {
      const raw = storage.getItem(IRU_CLOUD_SYNC_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (parsed && typeof parsed === 'object') {
          const state = parsed as {
            builds?: Record<string, { deleted?: unknown } | undefined>;
            conflicts?: Record<string, { reason?: unknown; server?: { deletedAt?: unknown } | undefined } | undefined>;
          };
          const entry = state.builds?.[build.id];
          if (entry && entry.deleted === true) cloudUnsafe = true;
          const conflict = state.conflicts?.[build.id];
          if (conflict && (conflict.reason === 'remote_deleted' || conflict.reason === 'delete_conflict'
            || (conflict.server && conflict.server.deletedAt))) {
            cloudUnsafe = true;
          }
        }
      }
    } catch {
      // Unreadable sync state: restoring the same id still follows normal cloud conflict rules.
    }
  }
  if (!cloudUnsafe) return build;
  let newId = '';
  do {
    newId = `build_${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-3)}`;
  } while (!newId || existingIds.has(newId) || newId === build.id);
  const iso = new Date(now).toISOString();
  return { ...build, id: newId, createdAt: iso, updatedAt: iso };
}

export interface InitialStore {
  builds: Build[];
  loadedAt: number;
  needsInitialSave: boolean;
}

export function loadInitialStore(
  data: AppData,
  index: DataIndexes,
  storage: BuildsRawStorage | null = defaultBuildsStorage(),
): InitialStore {
  const loadedAt = Date.now();
  // Boot cleanup runs before the initial save so an already-full browser frees legacy
  // optimizer results / API caches / orphan keys immediately.
  try {
    runStartupStorageCleanup(storage as CleanupStorage | null);
  } catch {
    // Startup cleanup is best-effort; never block loading the build library.
  }
  const stored = readStoredBuildsRaw(storage);
  if (stored === null) return { builds: [], loadedAt, needsInitialSave: true };
  if (stored.corrupt) {
    // Preserve the unreadable payload before replacing it. If the backup write failed,
    // leave the primary key untouched (no initial save) so nothing is lost.
    return { builds: [], loadedAt, needsInitialSave: stored.backedUp };
  }

  // One-time migration of the persisted library: drop retired sample builds, strip dead
  // community origins/generated notes (keeping user notes) and normalize gem arrays.
  let migrated: Build[];
  try {
    migrated = migrateStoredBuilds(stored.value);
  } catch {
    const backedUp = storage ? backupCorruptBuildsPayload(storage, stored.raw) : false;
    return { builds: [], loadedAt, needsInitialSave: backedUp };
  }
  let changed = false;
  try {
    const serialized = serializeBuilds(migrated, new WeakMap());
    changed = serialized !== stored.raw;
  } catch {
    changed = true;
  }
  let normalizedChanged = false;
  const builds = migrated.map((b) => {
    const normalized = normalizeBuildGems(b, data, index);
    if (normalized !== b) normalizedChanged = true;
    return normalized;
  });
  return { builds, loadedAt, needsInitialSave: changed || normalizedChanged };
}

/* --------------------------------------------------------------------------
   Saved-builds IndexedDB hydration + legacy migration
   -------------------------------------------------------------------------- */

export type BuildsPersistenceMode = 'indexeddb' | 'localStorage';

export interface InitialBuildsPending {
  upsertIds: string[];
  deleteIds: string[];
}

export interface BuildsRecoveryInfo {
  source: 'snapshot';
  snapshotId: string;
  count: number;
  reason: BuildsSnapshotReason;
  recoveredAt: number;
}

export interface HydratedBuildStore {
  initial: InitialStore;
  mode: BuildsPersistenceMode;
  idb: BuildsIdbBackend | null;
  storage: BuildsRawStorage | null;
  /** Normalized/migrated builds from a ready DB that still need to be written back. */
  pendingInitial?: InitialBuildsPending | null;
  warning?: string | null;
  /** Set when the builds DB was missing/empty/corrupt and the newest snapshot was restored. */
  recovery?: BuildsRecoveryInfo | null;
  /** Journal tabs whose ops were applied in memory and still await a successful retry write. */
  pendingJournalTabs?: string[] | null;
}

export interface HydrateBuildStoreOptions {
  storage?: BuildsRawStorage | null;
  /** Injected backend for tests; `null` disables IndexedDB (localStorage fallback). */
  idbBackend?: BuildsIdbBackend | null;
  /** Injected IDBFactory for tests (defaults to global indexedDB). */
  idbFactory?: IDBFactory | null;
  /** Injected Web Locks manager for tests; `null` disables locking. */
  locks?: LockManagerLike | null;
  now?: () => number;
}

function safeJson(value: unknown): string | null {
  try {
    return JSON.stringify(value);
  } catch {
    return null;
  }
}

function fallbackHydration(
  data: AppData,
  index: DataIndexes,
  storage: BuildsRawStorage | null,
  loadedAt: number,
  preserveLegacyRaw = false,
): HydratedBuildStore {
  const loaded = loadInitialStore(data, index, storage);
  const initial = preserveLegacyRaw ? { ...loaded, needsInitialSave: false } : loaded;
  return { initial, mode: 'localStorage', idb: null, storage };
}

function withWarning(result: HydratedBuildStore, message: string, tone: 'info' | 'error' = 'error'): HydratedBuildStore {
  showGlobalToast(message, { tone });
  return { ...result, warning: message };
}

function backupCorruptIdbRaw(storage: BuildsRawStorage | null, rawJson: string): boolean {
  if (!storage) return false;
  try {
    return backupCorruptBuildsPayload(storage, rawJson);
  } catch {
    return false;
  }
}

function normalizeHydratedBuilds(
  rawBuilds: readonly Build[],
  data: AppData,
  index: DataIndexes,
): Build[] | null {
  try {
    const migrated = migrateStoredBuilds(rawBuilds as Build[]);
    const normalized: Build[] = [];
    const seen = new Set<string>();
    for (const build of migrated) {
      if (seen.has(build.id)) continue;
      seen.add(build.id);
      normalized.push(normalizeBuildGems(build, data, index));
    }
    return normalized;
  } catch {
    return null;
  }
}

function computePendingInitial(
  raw: BuildsDbRawSnapshot,
  builds: readonly Build[],
  order: readonly string[],
): InitialBuildsPending | null {
  const rawById = new Map(raw.records.map((record) => [record.id, record.value]));
  const upsertIds: string[] = [];
  const kept = new Set<string>();
  for (const build of builds) {
    if (kept.has(build.id)) continue;
    kept.add(build.id);
    const stored = rawById.get(build.id);
    if (stored === undefined || safeJson(stored) !== safeJson(build)) upsertIds.push(build.id);
  }
  const deleteIds = raw.records.filter((record) => !kept.has(record.id)).map((record) => record.id);
  const orderChanged = !Array.isArray(raw.order)
    || raw.order.length !== order.length
    || raw.order.some((id, i) => id !== order[i]);
  if (orderChanged) {
    for (const id of order) {
      if (!upsertIds.includes(id)) upsertIds.push(id);
    }
  }
  if (upsertIds.length === 0 && deleteIds.length === 0) return null;
  return { upsertIds, deleteIds };
}

function hydrateReadyDb(
  backend: BuildsIdbBackend,
  parsed: Extract<ParsedBuildsDb, { status: 'ready' }>,
  raw: BuildsDbRawSnapshot,
  data: AppData,
  index: DataIndexes,
  storage: BuildsRawStorage | null,
  loadedAt: number,
): HydratedBuildStore {
  const normalized = normalizeHydratedBuilds(parsed.builds, data, index);
  if (!normalized) {
    backupCorruptIdbRaw(storage, serializeBuildsDbRawForBackup(raw));
    return withWarning(
      fallbackHydration(data, index, storage, loadedAt),
      'Saved builds database could not be migrated; local storage is used for this session.',
      'error',
    );
  }
  const order = normalized.map((build) => build.id);
  const pendingInitial = computePendingInitial(raw, normalized, order);
  try {
    runStartupStorageCleanup(storage as CleanupStorage | null, order);
  } catch {
    // Best-effort orphan cleanup; never block loading the library.
  }
  return {
    initial: { builds: normalized, loadedAt, needsInitialSave: false },
    mode: 'indexeddb',
    idb: backend,
    storage,
    pendingInitial,
  };
}

async function initializeEmptyBuildsDb(
  backend: BuildsIdbBackend,
  data: AppData,
  index: DataIndexes,
  storage: BuildsRawStorage | null,
  loadedAt: number,
  now: () => number,
): Promise<HydratedBuildStore> {
  try {
    // Never clear an existing library here: fresh init only runs after the caller verified
    // (under the Web Lock) that the DB is truly untouched/empty.
    await backend.writeBatch({
      order: [],
      marker: makeBuildsDbMarker('migrating', 'fresh', 0, now()),
    });
    const readBack = await backend.readRaw();
    const verified = verifyBuildsDbContent(readBack, [], [], { state: 'migrating', source: 'fresh' });
    if (!verified.ok) throw new Error(verified.issue);
    await backend.writeBatch({ marker: makeBuildsDbMarker('ready', 'fresh', 0, now()) });
    const readyCheck = await backend.readRaw();
    const verifiedReady = verifyBuildsDbContent(readyCheck, [], [], { state: 'ready', source: 'fresh' });
    if (!verifiedReady.ok) throw new Error(verifiedReady.issue);
    try { runStartupStorageCleanup(storage as CleanupStorage | null, []); } catch { /* best-effort */ }
    return {
      initial: { builds: [], loadedAt, needsInitialSave: false },
      mode: 'indexeddb',
      idb: backend,
      storage,
    };
  } catch {
    try { await backend.clearBuildsAndMeta(); } catch { /* ignore rollback failure */ }
    return fallbackHydration(data, index, storage, loadedAt);
  }
}

async function migrateLegacyToBuildsDb(
  backend: BuildsIdbBackend,
  legacy: StoredBuildsRaw,
  data: AppData,
  index: DataIndexes,
  storage: BuildsRawStorage | null,
  loadedAt: number,
  now: () => number,
): Promise<HydratedBuildStore> {
  if (legacy.corrupt && !legacy.backedUp) {
    // Unreadable legacy payload could not be backed up: leave the primary key untouched.
    return fallbackHydration(data, index, storage, loadedAt);
  }
  let builds: Build[];
  try {
    const migrated = legacy.corrupt ? [] : migrateStoredBuilds(legacy.value);
    const normalized = migrated.map((build) => normalizeBuildGems(build, data, index));
    builds = [];
    const seen = new Set<string>();
    for (const build of normalized) {
      if (seen.has(build.id)) continue;
      seen.add(build.id);
      builds.push(build);
    }
  } catch {
    return fallbackHydration(data, index, storage, loadedAt);
  }
  const ids = builds.map((build) => build.id);
  const source: BuildsDbMarkerSource = 'legacy';
  try {
    await backend.writeBatch({
      clearBuilds: true,
      puts: builds.map((build) => ({ id: build.id, build })),
      order: ids,
      marker: makeBuildsDbMarker('migrating', source, builds.length, now()),
    });
    const readBack = await backend.readRaw();
    const verified = verifyBuildsDbContent(readBack, builds, ids, { state: 'migrating', source });
    if (!verified.ok) throw new Error(verified.issue);
    await backend.writeBatch({ marker: makeBuildsDbMarker('ready', source, builds.length, now()) });
    const readyCheck = await backend.readRaw();
    const verifiedReady = verifyBuildsDbContent(readyCheck, builds, ids, { state: 'ready', source });
    if (!verifiedReady.ok) throw new Error(verifiedReady.issue);
    if (!storage || typeof storage.removeItem !== 'function') {
      throw new Error('Legacy builds storage cannot be cleared.');
    }
    storage.removeItem(BUILDS_STORAGE_KEY);
  } catch {
    try { await backend.clearBuildsAndMeta(); } catch { /* ignore rollback failure */ }
    // Leave the legacy localStorage key untouched so the next boot can retry the migration.
    return fallbackHydration(data, index, storage, loadedAt, true);
  }
  try { runStartupStorageCleanup(storage as CleanupStorage | null, ids); } catch { /* best-effort */ }
  return {
    initial: { builds, loadedAt, needsInitialSave: false },
    mode: 'indexeddb',
    idb: backend,
    storage,
  };
}

function migratingSnapshotAsReady(raw: BuildsDbRawSnapshot): Extract<ParsedBuildsDb, { status: 'ready' }> | null {
  if (!isBuildsDbMarker(raw.marker) || raw.marker.state !== 'migrating') return null;
  const synthetic: ParsedBuildsDb = parseBuildsDbRaw({
    ...raw,
    marker: { ...raw.marker, state: 'ready' },
  });
  return synthetic.status === 'ready' ? synthetic : null;
}

async function hydrateFromBuildsDb(
  backend: BuildsIdbBackend,
  data: AppData,
  index: DataIndexes,
  storage: BuildsRawStorage | null,
  loadedAt: number,
  now: () => number,
): Promise<HydratedBuildStore> {
  let raw: BuildsDbRawSnapshot;
  try {
    raw = await backend.readRaw();
  } catch {
    return withWarning(
      fallbackHydration(data, index, storage, loadedAt),
      'Saved builds database could not be read; local storage is used for this session.',
      'error',
    );
  }
  const parsed = parseBuildsDbRaw(raw);
  const priorMarker = readBuildsPriorStateMarker(storage);
  const hadPriorBuilds = !!priorMarker && (priorMarker.hadBuilds || priorMarker.count > 0);
  const journal = readBuildsJournal(storage);
  const hasJournal = !!journal && Object.keys(journal.tabs).length > 0;
  const rawReady = parsed.status === 'ready';

  const finishReady = async (
    baseBuilds: Build[],
    baseOrder: string[],
    options: {
      markerSource: BuildsDbMarkerSource;
      existingHydrated?: HydratedBuildStore;
      forceReplace?: boolean;
      recovery?: BuildsRecoveryInfo | null;
      preservePriorMarker?: boolean;
    },
  ): Promise<HydratedBuildStore> => {
    let builds = baseBuilds.slice();
    let order = baseOrder.slice();
    let appliedJournal = false;
    if (journal && hasJournal) {
      const applied = applyBuildsJournal(builds, order, journal);
      if (applied.applied) {
        const normalized = normalizeHydratedBuilds(applied.builds, data, index);
        if (normalized) {
          builds = normalized;
          const normalizedIds = new Set(builds.map((build) => build.id));
          order = applied.order.filter((id) => normalizedIds.has(id));
          for (const build of builds) {
            if (!order.includes(build.id)) order.push(build.id);
          }
          appliedJournal = true;
        }
      }
    }
    const desiredById = new Map(builds.map((build) => [build.id, build]));
    const persistImmediately = appliedJournal || !!options.recovery || options.forceReplace === true;

    const markPrior = (count: number) => {
      if (!options.preservePriorMarker) writeBuildsPriorStateMarker(storage, count, now());
    };
    const makeResult = (
      extra: Partial<HydratedBuildStore> = {},
    ): HydratedBuildStore => ({
      initial: { builds, loadedAt, needsInitialSave: false },
      mode: 'indexeddb',
      idb: backend,
      storage,
      ...(options.recovery ? { recovery: options.recovery } : {}),
      ...extra,
    });

    if (!persistImmediately) {
      markPrior(builds.length);
      return options.existingHydrated ?? makeResult();
    }

    if (!options.forceReplace && rawReady) {
      const pending = computePendingInitial(raw, builds, order);
      if (!pending) {
        if (appliedJournal) clearBuildsJournal(storage);
        markPrior(builds.length);
        return makeResult();
      }
      const marker = makeBuildsDbMarker('ready', options.markerSource, builds.length, now());
      const puts = pending.upsertIds
        .map((id) => ({ id, build: desiredById.get(id)! }))
        .filter((put) => !!put.build);
      try {
        await backend.writeBatch({ puts, deletes: pending.deleteIds, order, marker });
        const check = await backend.readRaw();
        const verified = verifyBuildsDbContent(check, builds, order, {
          state: 'ready', source: marker.source,
        });
        if (!verified.ok) throw new Error(verified.issue);
        if (appliedJournal) clearBuildsJournal(storage);
        markPrior(builds.length);
        return makeResult();
      } catch {
        // Keep the journal (trim only after a verified write) and let the store retry the diff.
        return makeResult({
          pendingInitial: pending,
          ...(appliedJournal ? { pendingJournalTabs: Object.keys(journal!.tabs) } : {}),
        });
      }
    }

    // Full write (snapshot recovery, journal reconstruction, or non-ready raw DB).
    const marker = makeBuildsDbMarker('ready', options.markerSource, builds.length, now());
    try {
      await backend.writeBatch({
        ...(options.forceReplace ? { clearBuilds: true } : {}),
        puts: builds.map((build) => ({ id: build.id, build })),
        order,
        marker,
      });
      const check = await backend.readRaw();
      const verified = verifyBuildsDbContent(check, builds, order, {
        state: 'ready', source: marker.source,
      });
      if (!verified.ok) throw new Error(verified.issue);
      if (appliedJournal) clearBuildsJournal(storage);
      markPrior(builds.length);
      return makeResult();
    } catch {
      const pending: InitialBuildsPending = {
        upsertIds: builds.map((build) => build.id),
        deleteIds: raw.records.filter((record) => !desiredById.has(record.id)).map((record) => record.id),
      };
      return makeResult({
        pendingInitial: pending,
        ...(appliedJournal ? { pendingJournalTabs: Object.keys(journal!.tabs) } : {}),
      });
    }
  };

  const tryRecoverSnapshot = async (): Promise<HydratedBuildStore | null> => {
    const snapshots = await listBuildsSnapshots(backend);
    const newest = snapshots[0];
    if (!newest) return null;
    const restored = restoreBuildsSnapshot(newest);
    const normalized = normalizeHydratedBuilds(restored, data, index) ?? restored;
    const recovery: BuildsRecoveryInfo = {
      source: 'snapshot',
      snapshotId: newest.id,
      count: normalized.length,
      reason: newest.reason,
      recoveredAt: now(),
    };
    showGlobalToast('Recovered saved builds from the newest snapshot.', { tone: 'info' });
    return finishReady(
      normalized,
      normalized.map((build) => build.id),
      { markerSource: 'restore', forceReplace: true, recovery },
    );
  };

  if (parsed.status === 'corrupt') {
    const backedUp = backupCorruptIdbRaw(storage, parsed.rawJson);
    if (hadPriorBuilds && backedUp) {
      const recovered = await tryRecoverSnapshot();
      if (recovered) return recovered;
    }
    return withWarning(
      fallbackHydration(data, index, storage, loadedAt),
      'Saved builds database is unreadable; local storage is used for this session.',
      'error',
    );
  }
  if (parsed.status === 'ready') {
    if (parsed.builds.length === 0 && hadPriorBuilds) {
      const recovered = await tryRecoverSnapshot();
      if (recovered) return recovered;
      // No valid snapshot: stay empty but preserve the prior marker for later recovery.
      const base = hydrateReadyDb(backend, parsed, raw, data, index, storage, loadedAt);
      if (base.mode !== 'indexeddb') return base;
      return finishReady(
        base.initial.builds,
        base.initial.builds.map((build) => build.id),
        { markerSource: parsed.marker.source, existingHydrated: base, preservePriorMarker: true },
      );
    }
    const base = hydrateReadyDb(backend, parsed, raw, data, index, storage, loadedAt);
    if (base.mode !== 'indexeddb') return base;
    return finishReady(
      base.initial.builds,
      base.initial.builds.map((build) => build.id),
      { markerSource: parsed.marker.source, existingHydrated: base },
    );
  }
  if (parsed.status === 'migrating') {
    const legacy = readStoredBuildsRaw(storage);
    if (legacy !== null) {
      const migrated = await migrateLegacyToBuildsDb(backend, legacy, data, index, storage, loadedAt, now);
      if (migrated.mode === 'indexeddb') {
        writeBuildsPriorStateMarker(storage, migrated.initial.builds.length, now());
      }
      return migrated;
    }
    const ready = migratingSnapshotAsReady(raw);
    if (ready) {
      try {
        await backend.writeBatch({
          marker: makeBuildsDbMarker('ready', ready.marker.source, ready.builds.length, now()),
        });
        const base = hydrateReadyDb(backend, ready, raw, data, index, storage, loadedAt);
        if (base.mode !== 'indexeddb') return base;
        return finishReady(
          base.initial.builds,
          base.initial.builds.map((build) => build.id),
          { markerSource: ready.marker.source, existingHydrated: base },
        );
      } catch {
        return withWarning(
          fallbackHydration(data, index, storage, loadedAt),
          'Saved builds database migration could not be completed; local storage is used for this session.',
          'error',
        );
      }
    }
    backupCorruptIdbRaw(storage, serializeBuildsDbRawForBackup(raw));
    return withWarning(
      fallbackHydration(data, index, storage, loadedAt),
      'Saved builds database migration is incomplete; local storage is used for this session.',
      'error',
    );
  }

  // Empty database (no marker, no records).
  if (hadPriorBuilds) {
    const recovered = await tryRecoverSnapshot();
    if (recovered) return recovered;
    // No valid snapshot: keep empty but preserve the prior marker; do not fresh-init away data.
  } else {
    const legacy = readStoredBuildsRaw(storage);
    if (legacy !== null) {
      const migrated = await migrateLegacyToBuildsDb(backend, legacy, data, index, storage, loadedAt, now);
      if (migrated.mode === 'indexeddb') {
        writeBuildsPriorStateMarker(storage, migrated.initial.builds.length, now());
      }
      return migrated;
    }
  }
  if (hasJournal) {
    const applied = applyBuildsJournal([], [], journal);
    const normalized = normalizeHydratedBuilds(applied.builds, data, index);
    if (normalized && normalized.length > 0) {
      return finishReady(
        normalized,
        normalized.map((build) => build.id),
        { markerSource: 'restore' },
      );
    }
  }
  const fresh = await initializeEmptyBuildsDb(backend, data, index, storage, loadedAt, now);
  if (fresh.mode === 'indexeddb' && !hadPriorBuilds) {
    writeBuildsPriorStateMarker(storage, 0, now());
  }
  return fresh;
}

/**
 * Open/read/migrate the saved-builds IndexedDB database before the app renders, under the
 * builds Web Lock. Recovers the newest snapshot when the DB was evicted/corrupted after a
 * prior library existed, and replays pending journal ops only after a verified write.
 * Falls back to the existing localStorage backend (never memory-only) as before.
 */
export async function hydrateBuildStore(
  data: AppData,
  index: DataIndexes,
  options: HydrateBuildStoreOptions = {},
): Promise<HydratedBuildStore> {
  const now = options.now ?? (() => Date.now());
  const loadedAt = now();
  const storage = options.storage !== undefined ? options.storage : defaultBuildsStorage();
  let backend: BuildsIdbBackend | null = null;
  if (options.idbBackend === null) {
    backend = null;
  } else if (options.idbBackend) {
    backend = options.idbBackend;
  } else {
    try {
      const factory = options.idbFactory !== undefined
        ? options.idbFactory
        : (typeof indexedDB !== 'undefined' ? indexedDB : null);
      if (factory) backend = createIndexedDbBuildsBackend(factory);
    } catch {
      backend = null;
    }
  }
  if (backend) {
    let opened = false;
    try {
      return await withBuildsLock(async () => {
        await backend!.open();
        opened = true;
        return hydrateFromBuildsDb(backend!, data, index, storage, loadedAt, now);
      }, { locks: options.locks });
    } catch {
      try { backend.close?.(); } catch { /* ignore */ }
      if (!opened) return fallbackHydration(data, index, storage, loadedAt);
      return withWarning(
        fallbackHydration(data, index, storage, loadedAt),
        'Saved builds database is unavailable; local storage is used for this session.',
        'error',
      );
    }
  }
  return fallbackHydration(data, index, storage, loadedAt);
}

interface LibraryState {
  builds: Build[];
  history: Record<string, BuildHistoryState>;
}

interface StoreState extends LibraryState {
  saveStatuses: Record<string, BuildSaveStatus>;
}

function markStatusesSaving(
  prev: Record<string, BuildSaveStatus>,
  ids: readonly string[],
): Record<string, BuildSaveStatus> {
  let next: Record<string, BuildSaveStatus> | null = null;
  for (const id of ids) {
    const existing = prev[id];
    if (existing?.state === 'saving') continue;
    if (!next) next = { ...prev };
    next[id] = { state: 'saving', at: existing?.at };
  }
  return next ?? prev;
}

export interface BuildStoreOptions {
  /** When provided, the store persists incrementally to this IndexedDB backend. */
  idbBackend?: BuildsIdbBackend | null;
  /** Normalized/migrated builds from a ready DB that still need to be written back. */
  initialPending?: InitialBuildsPending | null;
  /** Journal tabs applied in memory whose trim awaits the first verified retry write. */
  pendingJournalTabs?: string[] | null;
  /** Recovery info from hydration (broadcast/notified to other tabs). */
  recovery?: BuildsRecoveryInfo | null;
  /** Injected Web Locks manager for tests; `null` disables locking. */
  locks?: LockManagerLike | null;
  /** Injected BroadcastChannel factory for tests; `null` disables cross-tab broadcasts. */
  broadcastFactory?: BuildsBroadcastFactory | null;
  /** Deterministic tab/source id (defaults to a random id). */
  tabId?: string;
  /** Deterministic clock for tests (journal/timers/markers). */
  now?: () => number;
}

export class BuildStore {
  private data: AppData;
  private index: DataIndexes;
  private storage: BuildsRawStorage | null;
  private idb: BuildsIdbBackend | null;
  private state: StoreState;
  private full: BuildsContextValue;
  private readonly actions: BuildActions;
  private listeners = new Set<() => void>();
  private pendingUpserts = new Map<string, number>();
  private pendingDeletes = new Map<string, number>();
  private pendingSave = false;
  private saveTimer: number | null = null;
  private firstPendingEditAt: number | null = null;
  private buildJsonCache = new WeakMap<Build, string>();
  private failureNotified = false;
  private changeSeq = 0;
  private idbWriteQueue: Promise<void> = Promise.resolve();
  private idbDrain: Promise<boolean> | null = null;
  private idbDrainRequested = false;
  private readonly locks: LockManagerLike | null | undefined;
  private readonly now: () => number;
  private readonly tabId: string;
  private readonly channel: BuildsChannelHandle | null = null;
  private journalOps = new Map<string, BuildsJournalOp>();
  private pendingJournalTabsToClear: string[] = [];
  private refreshPromise: Promise<void> | null = null;
  private refreshRequested = false;
  private disposed = false;

  constructor(
    initial: InitialStore,
    data: AppData,
    index: DataIndexes,
    storage: BuildsRawStorage | null = defaultBuildsStorage(),
    options: BuildStoreOptions = {},
  ) {
    this.data = data;
    this.index = index;
    this.storage = storage;
    this.idb = options.idbBackend ?? null;
    this.locks = options.locks;
    this.now = options.now ?? (() => Date.now());
    this.tabId = options.tabId ?? makeSyncSourceId('tab');
    this.pendingJournalTabsToClear = [...(options.pendingJournalTabs ?? [])];
    this.state = {
      builds: initial.builds,
      history: {},
      saveStatuses: Object.fromEntries(initial.builds.map((b) => [b.id, { state: 'saved' as const, at: initial.loadedAt }])),
    };
    if (this.idb && options.broadcastFactory !== null) {
      this.channel = createBuildsChannel(
        this.tabId,
        (message) => { this.handleBroadcastMessage(message); },
        options.broadcastFactory,
      );
    }
    this.actions = {
      createBuild: this.createBuild,
      importBuild: this.importBuild,
      updateBuild: this.updateBuild,
      patchBuild: this.patchBuild,
      deleteBuild: this.deleteBuild,
      deleteBuildWithUndo: this.deleteBuildWithUndo,
      duplicateBuild: this.duplicateBuild,
      undoBuild: this.undoBuild,
      redoBuild: this.redoBuild,
      canUndo: this.canUndo,
      canRedo: this.canRedo,
      applySyncedBuilds: this.applySyncedBuilds,
      replaceAllBuilds: this.replaceAllBuilds,
      flushPendingBuilds: this.flushPendingBuilds,
      createSnapshot: this.createSnapshot,
      listSnapshots: this.listSnapshots,
    };
    this.full = { ...this.actions, builds: this.state.builds, saveStatuses: this.state.saveStatuses };
    if (this.idb && options.recovery) {
      this.announce('builds-recovered');
    }
    if (initial.needsInitialSave && !this.idb) {
      // Only write on boot when the stored library was missing or migrated; mark it saved.
      const result = saveBuildsWithRecovery(this.storage, this.state.builds, this.buildJsonCache);
      const now = Date.now();
      const nextStatuses: Record<string, BuildSaveStatus> = {};
      for (const b of this.state.builds) {
        nextStatuses[b.id] = result.ok
          ? { state: 'saved', at: now }
          : { state: 'error', at: initial.loadedAt, error: result.error ?? 'Local storage is unavailable.' };
      }
      if (result.ok && result.recovered) {
        showGlobalToast(saveRecoveryMessage(result.freedBytes ?? 0));
      } else if (!result.ok) {
        this.failureNotified = true;
        showGlobalToast(saveFailureMessage(result.error), { tone: 'error' });
      }
      this.state = { ...this.state, saveStatuses: nextStatuses };
      this.full = { ...this.actions, builds: this.state.builds, saveStatuses: nextStatuses };
    } else if (this.idb) {
      const pending = options.initialPending ?? null;
      if (pending) {
        for (const id of pending.deleteIds) this.markPendingDelete(id);
        for (const id of pending.upsertIds) this.markPendingUpsert(id);
      } else if (initial.needsInitialSave) {
        for (const b of this.state.builds) this.markPendingUpsert(b.id);
      }
      if (this.pendingUpserts.size > 0 || this.pendingDeletes.size > 0 || this.pendingSave) {
        this.pendingSave = this.pendingUpserts.size > 0 || this.pendingDeletes.size > 0;
        const statuses = { ...this.state.saveStatuses };
        for (const id of this.pendingUpserts.keys()) {
          if (statuses[id]) statuses[id] = { state: 'saving', at: initial.loadedAt };
        }
        this.state = { ...this.state, saveStatuses: statuses };
        this.full = { ...this.actions, builds: this.state.builds, saveStatuses: statuses };
        void this.flushSave();
      }
    }
    if (this.idb) {
      // Boot auto snapshot (throttled/deduped by maybeCreateAutoSnapshot; failures are non-fatal).
      void this.runAutoSnapshot();
    }
  }

  getPersistenceMode(): BuildsPersistenceMode {
    return this.idb ? 'indexeddb' : 'localStorage';
  }

  setSources(data: AppData, index: DataIndexes): void {
    this.data = data;
    this.index = index;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  subscribeNoop = (): (() => void) => () => {};

  getFullSnapshot = (): BuildsContextValue => this.full;

  getBuilds = (): Build[] => this.state.builds;

  getEmptyBuilds = (): Build[] => EMPTY_BUILDS;

  getSaveStatuses = (): Record<string, BuildSaveStatus> => this.state.saveStatuses;

  getBuild = (id: string | undefined | null): Build | null => {
    if (!id) return null;
    for (const build of this.state.builds) {
      if (build.id === id) return build;
    }
    return null;
  };

  hasBuild = (id: string | undefined | null): boolean => {
    if (!id) return false;
    for (const build of this.state.builds) {
      if (build.id === id) return true;
    }
    return false;
  };

  getStatus = (id: string | undefined | null): BuildSaveStatus => {
    if (!id) return DEFAULT_SAVED_STATUS;
    return this.state.saveStatuses[id] ?? DEFAULT_SAVED_STATUS;
  };

  get actionsSnapshot(): BuildActions {
    return this.actions;
  }

  private emit(nextState: StoreState): void {
    const prev = this.state;
    if (nextState === prev) return;
    this.state = nextState;
    if (nextState.builds !== prev.builds || nextState.saveStatuses !== prev.saveStatuses) {
      this.full = {
        ...this.actions,
        builds: nextState.builds,
        saveStatuses: nextState.saveStatuses,
      };
    }
    for (const listener of [...this.listeners]) listener();
  }

  private nextSeq(): number {
    this.changeSeq += 1;
    return this.changeSeq;
  }

  private markPendingUpsert(id: string): number {
    if (!id) return this.changeSeq;
    const seq = this.nextSeq();
    this.pendingUpserts.set(id, seq);
    this.pendingDeletes.delete(id);
    return seq;
  }

  private markPendingDelete(id: string): number {
    if (!id) return this.changeSeq;
    const seq = this.nextSeq();
    this.pendingDeletes.set(id, seq);
    this.pendingUpserts.delete(id);
    return seq;
  }

  private announce(type: BuildsSyncMessageType, ids?: readonly string[]): void {
    if (!this.channel) return;
    try { this.channel.post(type, ids); } catch { /* non-fatal */ }
  }

  private handleBroadcastMessage(message: BuildsSyncMessage): void {
    if (message.source === this.tabId) return;
    emitBuildsDataEvent(message);
    if (message.type === 'snapshots-changed') return;
    this.requestRemoteRefresh();
  }

  private requestRemoteRefresh(): void {
    if (!this.idb || this.disposed) return;
    if (this.refreshPromise) {
      this.refreshRequested = true;
      return;
    }
    const run = this.enqueueIdbWrite(() => withBuildsLock(
      () => this.refreshFromDbUnderLock(),
      { locks: this.locks },
    ));
    const tracked = run.then(() => undefined, () => undefined).finally(() => {
      if (this.refreshPromise === tracked) this.refreshPromise = null;
      if (this.refreshRequested && !this.disposed) {
        this.refreshRequested = false;
        this.requestRemoteRefresh();
      }
    });
    this.refreshPromise = tracked;
  }

  /** Rebase the live state onto a DB snapshot while keeping still-pending local edits. */
  private rebaseStateFromDb(dbById: Map<string, Build>, dbOrder: readonly string[], _at: number): void {
    const currentById = new Map(this.state.builds.map((build) => [build.id, build]));
    const nextById = new Map(dbById);
    for (const id of this.pendingDeletes.keys()) nextById.delete(id);
    for (const id of this.pendingUpserts.keys()) {
      const local = currentById.get(id);
      if (local) nextById.set(id, local);
      else nextById.delete(id);
    }
    const order: string[] = [];
    const seen = new Set<string>();
    const push = (id: string) => {
      if (nextById.has(id) && !seen.has(id)) {
        seen.add(id);
        order.push(id);
      }
    };
    // New pending local builds keep their local (prepend) ordering.
    for (const build of this.state.builds) {
      if (this.pendingUpserts.has(build.id) && !dbById.has(build.id)) push(build.id);
    }
    for (const id of dbOrder) {
      if (this.pendingDeletes.has(id)) continue;
      push(id);
    }
    for (const id of nextById.keys()) push(id);
    const builds = order.map((id) => nextById.get(id)!);
    const same = builds.length === this.state.builds.length
      && builds.every((build, i) => build === this.state.builds[i]);
    if (same) return;
    const ids = new Set(builds.map((build) => build.id));
    let history = this.state.history;
    let historyChanged = false;
    for (const id of Object.keys(history)) {
      if (ids.has(id)) continue;
      if (!historyChanged) {
        history = { ...history };
        historyChanged = true;
      }
      delete history[id];
    }
    this.emit({ builds, history, saveStatuses: this.state.saveStatuses });
  }

  private async refreshFromDbUnderLock(): Promise<void> {
    const backend = this.idb;
    if (!backend || this.disposed) return;
    let raw: BuildsDbRawSnapshot;
    try { raw = await backend.readRaw(); } catch { return; }
    const parsed = parseBuildsDbRaw(raw);
    if (parsed.status !== 'ready') return;
    const dbById = new Map(parsed.builds.map((build) => [build.id, build]));
    const at = this.now();
    const dropped: Array<{ id: string; seq: number }> = [];
    for (const [id, seq] of [...this.pendingUpserts.entries()]) {
      const local = this.state.builds.find((build) => build.id === id);
      const remote = dbById.get(id);
      if (local && remote && safeJson(local) !== safeJson(remote)
        && compareBuildUpdatedAt(remote.updatedAt, local.updatedAt) > 0) {
        this.pendingUpserts.delete(id);
        if (this.pendingDeletes.get(id) === seq) this.pendingDeletes.delete(id);
        dropped.push({ id, seq });
      }
    }
    if (dropped.length > 0 && this.storage) {
      for (const { id, seq } of dropped) {
        const op = this.journalOps.get(id);
        if (op && op.kind !== 'replace' && op.seq === seq) this.journalOps.delete(id);
      }
      ackBuildsJournalTab(this.storage, this.tabId, dropped, at);
      this.pendingSave = this.pendingUpserts.size > 0 || this.pendingDeletes.size > 0;
      if (!this.pendingSave) this.firstPendingEditAt = null;
    }
    this.rebaseStateFromDb(dbById, parsed.ids, at);
    const statuses = { ...this.state.saveStatuses };
    let changed = false;
    for (const build of parsed.builds) {
      if (this.pendingUpserts.has(build.id) || this.pendingDeletes.has(build.id)) continue;
      const existing = statuses[build.id];
      if (!existing || existing.state !== 'saved') {
        statuses[build.id] = { state: 'saved', at };
        changed = true;
      }
    }
    const present = new Set(this.state.builds.map((build) => build.id));
    for (const id of Object.keys(statuses)) {
      if (!present.has(id)) {
        delete statuses[id];
        changed = true;
      }
    }
    if (changed) this.emit({ ...this.state, saveStatuses: statuses });
  }

  /** Close cross-tab resources (tests / unmount). */
  dispose(): void {
    this.disposed = true;
    try { this.channel?.close(); } catch { /* ignore */ }
  }

  /** Ask in-flight IDB write transactions to commit early where supported (visibility hidden). */
  commitActiveTransactions = (): void => {
    try { this.idb?.commitActiveTransactions?.(); } catch { /* ignore */ }
  };

  private writeJournalTab(builds: readonly Build[], at: number, forceReplace = false): void {
    if (!this.idb || !this.storage) return;
    const input = buildJournalTabInput({
      seq: this.changeSeq,
      updatedAt: at,
      order: builds.map((build) => build.id),
      ops: [...this.journalOps.values()],
      allBuilds: builds,
      forceReplace,
    });
    if (input.ops.length === 0) {
      clearBuildsJournalTabs(this.storage, [this.tabId], at);
      return;
    }
    const written = writeBuildsJournalTab(this.storage, this.tabId, input);
    if (!written) {
      // LocalStorage quota/blocked: journal failure is non-fatal; editing + IDB commit continue.
      return;
    }
    if (input.ops.length === 1 && input.ops[0].kind === 'replace') {
      this.journalOps.clear();
      this.journalOps.set('__replace__', input.ops[0]);
    }
  }

  private ackJournalAfterFlush(
    capturedUpserts: ReadonlyMap<string, number>,
    capturedDeletes: ReadonlyMap<string, number>,
  ): void {
    if (!this.storage) return;
    if (this.pendingJournalTabsToClear.length > 0) {
      clearBuildsJournalTabs(this.storage, this.pendingJournalTabsToClear, this.now());
      this.pendingJournalTabsToClear = [];
    }
    const acked: Array<{ id: string; seq: number }> = [];
    for (const [id, seq] of capturedUpserts) acked.push({ id, seq });
    for (const [id, seq] of capturedDeletes) acked.push({ id, seq });
    if (acked.length === 0) return;
    for (const { id, seq } of acked) {
      const op = this.journalOps.get(id);
      if (op && op.kind !== 'replace' && op.seq === seq) this.journalOps.delete(id);
    }
    if (this.journalOps.has('__replace__')) {
      if (this.pendingUpserts.size === 0 && this.pendingDeletes.size === 0) {
        this.journalOps.clear();
        clearBuildsJournalTabs(this.storage, [this.tabId], this.now());
        return;
      }
      this.journalOps.clear();
      this.writeJournalTab(this.state.builds, this.now(), true);
      return;
    }
    ackBuildsJournalTab(this.storage, this.tabId, acked, this.now());
  }

  private armSaveTimer(): void {
    if (typeof window === 'undefined') return;
    if (this.saveTimer != null) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    const current = this.now();
    if (this.firstPendingEditAt == null) this.firstPendingEditAt = current;
    const deadline = this.firstPendingEditAt + SAVE_MAX_WAIT_MS;
    const idle = current + SAVE_DEBOUNCE_MS;
    const delay = Math.max(0, Math.min(idle, deadline) - current);
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      void this.flushSave();
    }, delay);
  }

  private scheduleSave(...changedIds: string[]): void {
    const at = this.now();
    for (const id of changedIds) {
      const seq = this.markPendingUpsert(id);
      if (this.idb) {
        const build = this.state.builds.find((candidate) => candidate.id === id);
        if (build) this.journalOps.set(id, { kind: 'upsert', id, seq, at, build });
      }
    }
    this.pendingSave = true;
    if (this.idb && changedIds.length > 0) {
      this.writeJournalTab(this.state.builds, at);
    }
    this.armSaveTimer();
  }

  private commitLocal(
    nextLibrary: LibraryState,
    changedIds: readonly string[],
    removedIds: readonly string[] = [],
  ): void {
    let saveStatuses = markStatusesSaving(this.state.saveStatuses, changedIds);
    const at = this.now();
    if (removedIds.length > 0) {
      let changed = false;
      let next: Record<string, BuildSaveStatus> | null = null;
      for (const id of removedIds) {
        if (id in saveStatuses) {
          if (!next) next = { ...saveStatuses };
          delete next[id];
          changed = true;
        }
        const seq = this.markPendingDelete(id);
        if (this.idb) this.journalOps.set(id, { kind: 'delete', id, seq, at });
      }
      if (changed && next) saveStatuses = next;
    }
    this.emit({
      builds: nextLibrary.builds,
      history: nextLibrary.history,
      saveStatuses,
    });
    if (changedIds.length > 0) {
      this.scheduleSave(...changedIds);
    }
    if (removedIds.length > 0) {
      // Deletions must reach storage immediately: a debounced timer could be cancelled
      // by a reload, resurrecting the deleted build on next launch.
      if (this.idb && changedIds.length === 0) {
        this.writeJournalTab(nextLibrary.builds, at);
      }
      this.pendingSave = true;
      void this.flushSave();
    }
  }

  private updateStatusesAfterResult(
    result: SaveBuildsResult,
    now: number,
    changedIds: ReadonlySet<string>,
    fallbackError: string,
    stillPending?: ReadonlySet<string>,
  ): void {
    const snapshot = this.state.builds;
    const prevStatuses = this.state.saveStatuses;
    const nextStatuses: Record<string, BuildSaveStatus> = {};
    let statusesChanged = false;
    for (const b of snapshot) {
      const existing = prevStatuses[b.id];
      if (result.ok) {
        if (stillPending?.has(b.id)) {
          const keep: BuildSaveStatus = existing ?? { state: 'saving' };
          if (keep !== existing) statusesChanged = true;
          nextStatuses[b.id] = keep;
        } else if (changedIds.has(b.id) || !existing || existing.state !== 'saved') {
          nextStatuses[b.id] = { state: 'saved', at: now };
          statusesChanged = true;
        } else {
          nextStatuses[b.id] = existing;
        }
      } else {
        const nextError: BuildSaveStatus = {
          state: 'error',
          ...(existing?.at !== undefined ? { at: existing.at } : {}),
          error: result.error ?? fallbackError,
        };
        if (!existing || existing.state !== 'error' || existing.error !== nextError.error) statusesChanged = true;
        nextStatuses[b.id] = nextError;
      }
    }
    if (Object.keys(prevStatuses).length !== snapshot.length) statusesChanged = true;
    if (!statusesChanged) return;
    this.emit({ ...this.state, saveStatuses: nextStatuses });
  }

  private flushLocalSave(): boolean {
    if (!this.pendingSave) return true;
    const snapshot = this.state.builds;
    const upsertIds = new Set(this.pendingUpserts.keys());
    const result = saveBuildsWithRecovery(this.storage, snapshot, this.buildJsonCache);
    const now = Date.now();
    if (result.ok) {
      // Only drop pending/dirty flags after a successful write; on failure they stay set so
      // a later edit/visibility flush retries saving the full library.
      this.pendingSave = false;
      this.pendingUpserts.clear();
      this.pendingDeletes.clear();
      if (result.recovered) showGlobalToast(saveRecoveryMessage(result.freedBytes ?? 0));
      this.failureNotified = false;
    } else {
      this.pendingSave = true;
      if (!this.failureNotified) {
        this.failureNotified = true;
        showGlobalToast(saveFailureMessage(result.error), { tone: 'error' });
      }
    }
    this.updateStatusesAfterResult(result, now, upsertIds, 'Local storage is unavailable.');
    return result.ok;
  }

  private enqueueIdbWrite<T>(task: () => Promise<T>): Promise<T> {
    const run = this.idbWriteQueue.then(task, task);
    this.idbWriteQueue = run.then(() => undefined, () => undefined);
    return run;
  }

  private async flushIdbOnce(): Promise<boolean> {
    const backend = this.idb;
    if (!backend || !this.pendingSave) return true;
    return withBuildsLock(() => this.flushIdbUnderLock(backend), { locks: this.locks });
  }

  private ackPendingAfterSuccess(
    capturedUpserts: ReadonlyMap<string, number>,
    capturedDeletes: ReadonlyMap<string, number>,
  ): Set<string> {
    for (const [id, seq] of capturedUpserts) {
      if (this.pendingUpserts.get(id) === seq) this.pendingUpserts.delete(id);
    }
    for (const [id, seq] of capturedDeletes) {
      if (this.pendingDeletes.get(id) === seq) this.pendingDeletes.delete(id);
    }
    this.pendingSave = this.pendingUpserts.size > 0 || this.pendingDeletes.size > 0;
    if (!this.pendingSave) this.firstPendingEditAt = null;
    this.ackJournalAfterFlush(capturedUpserts, capturedDeletes);
    return new Set<string>([...this.pendingUpserts.keys(), ...this.pendingDeletes.keys()]);
  }

  private async flushIdbUnderLock(backend: BuildsIdbBackend): Promise<boolean> {
    if (!this.pendingSave) return true;
    const snapshot = this.state.builds;
    const snapshotById = new Map(snapshot.map((build) => [build.id, build]));
    const capturedUpserts = new Map(this.pendingUpserts);
    const capturedDeletes = new Map(this.pendingDeletes);
    const nowMs = this.now();

    let raw: BuildsDbRawSnapshot | null = null;
    try { raw = await backend.readRaw(); } catch { raw = null; }
    const parsed = raw ? parseBuildsDbRaw(raw) : null;

    // DB missing/empty/corrupt/migrating while memory has builds: restore memory library.
    if (!raw || parsed?.status !== 'ready') {
      if (raw && parsed?.status === 'corrupt') {
        backupCorruptIdbRaw(this.storage, parsed.rawJson);
      }
      const builds = snapshot;
      const order = builds.map((build) => build.id);
      const source: BuildsDbMarkerSource = parsed?.status === 'migrating' ? parsed.marker.source : 'restore';
      const marker = makeBuildsDbMarker('ready', source, builds.length, nowMs);
      const result = await writeBuildsDbBatchWithRecovery(
        backend,
        this.storage,
        {
          clearBuilds: true,
          puts: builds.map((build) => ({ id: build.id, build })),
          order,
          marker,
        },
        order,
      );
      if (result.ok) {
        const stillPending = this.ackPendingAfterSuccess(capturedUpserts, capturedDeletes);
        writeBuildsPriorStateMarker(this.storage, builds.length, this.now());
        if (result.recovered) showGlobalToast(saveRecoveryMessage(result.freedBytes ?? 0));
        this.failureNotified = false;
        const changedIds = new Set(builds.map((build) => build.id));
        this.updateStatusesAfterResult(result, nowMs, changedIds, 'Browser storage is unavailable.', stillPending);
        this.announce('builds-changed', order);
      } else {
        this.pendingSave = true;
        if (!this.failureNotified) {
          this.failureNotified = true;
          showGlobalToast(saveFailureMessage(result.error), { tone: 'error' });
        }
        const stillPending = new Set<string>([...this.pendingUpserts.keys(), ...this.pendingDeletes.keys()]);
        this.updateStatusesAfterResult(
          result,
          nowMs,
          new Set(capturedUpserts.keys()),
          'Browser storage is unavailable.',
          stillPending,
        );
      }
      return result.ok;
    }

    const parsedReady = parsed;
    const dbById = new Map(parsedReady.builds.map((build) => [build.id, build]));
    const dbOrder = [...parsedReady.ids];
    const markerSource = parsedReady.marker.source;
    const nextById = new Map(dbById);
    const order = [...dbOrder];
    const puts: Array<{ id: string; build: Build }> = [];
    const deletes: string[] = [];
    const remoteWon = new Set<string>();

    const ownDeleteIds = new Set<string>();
    for (const id of capturedDeletes.keys()) ownDeleteIds.add(id);
    for (const id of capturedUpserts.keys()) {
      if (!snapshotById.has(id)) ownDeleteIds.add(id);
    }
    for (const id of ownDeleteIds) {
      if (nextById.has(id)) {
        nextById.delete(id);
        deletes.push(id);
      }
      const idx = order.indexOf(id);
      if (idx >= 0) order.splice(idx, 1);
    }

    const newLocalIds: string[] = [];
    for (const build of snapshot) {
      if (!capturedUpserts.has(build.id)) continue;
      const existing = nextById.get(build.id);
      if (existing && safeJson(existing) !== safeJson(build)
        && compareBuildUpdatedAt(existing.updatedAt, build.updatedAt) > 0) {
        // Concurrent same-build edit: newer updatedAt wins deterministically; rebase below.
        remoteWon.add(build.id);
        continue;
      }
      nextById.set(build.id, build);
      puts.push({ id: build.id, build });
      if (!dbById.has(build.id)) newLocalIds.push(build.id);
    }

    // Start from the current DB order (own deletes already removed) so a stale tab can never
    // overwrite concurrent additions from another tab; place only own new local builds using
    // their local neighbors (prepend on create, append on synced add, etc.).
    const mergedOrder: string[] = [];
    const seen = new Set<string>();
    const pushId = (id: string) => {
      if (nextById.has(id) && !seen.has(id)) {
        seen.add(id);
        mergedOrder.push(id);
      }
    };
    const newLocalSet = new Set(newLocalIds);
    for (const id of order) pushId(id);
    for (const id of nextById.keys()) {
      if (!newLocalSet.has(id)) pushId(id);
    }
    const snapshotIndex = new Map(snapshot.map((build, index) => [build.id, index]));
    for (const newId of newLocalIds) {
      if (seen.has(newId)) continue;
      const localIdx = snapshotIndex.get(newId) ?? -1;
      let insertAt = -1;
      // Prefer inserting before the next local neighbor that already exists in mergedOrder.
      for (let i = localIdx + 1; i >= 0 && i < snapshot.length; i += 1) {
        const neighbor = snapshot[i].id;
        const pos = mergedOrder.indexOf(neighbor);
        if (pos >= 0) { insertAt = pos; break; }
      }
      if (insertAt < 0) {
        for (let i = localIdx - 1; i >= 0; i -= 1) {
          const neighbor = snapshot[i].id;
          const pos = mergedOrder.indexOf(neighbor);
          if (pos >= 0) { insertAt = pos + 1; break; }
        }
      }
      if (insertAt < 0) insertAt = mergedOrder.length;
      mergedOrder.splice(insertAt, 0, newId);
      seen.add(newId);
    }

    const orderChanged = mergedOrder.length !== dbOrder.length
      || mergedOrder.some((id, i) => id !== dbOrder[i]);
    const wrote = puts.length > 0 || deletes.length > 0 || orderChanged;
    let result: SaveBuildsResult;
    if (!wrote) {
      result = { ok: true };
    } else {
      const marker = makeBuildsDbMarker('ready', markerSource, nextById.size, nowMs);
      result = await writeBuildsDbBatchWithRecovery(
        backend,
        this.storage,
        { puts, deletes, order: mergedOrder, marker },
        mergedOrder,
      );
    }

    if (result.ok) {
      const stillPending = this.ackPendingAfterSuccess(capturedUpserts, capturedDeletes);
      writeBuildsPriorStateMarker(this.storage, nextById.size, this.now());
      this.rebaseStateFromDb(nextById, mergedOrder, nowMs);
      if (result.recovered) showGlobalToast(saveRecoveryMessage(result.freedBytes ?? 0));
      this.failureNotified = false;
      const changedIds = new Set<string>([...capturedUpserts.keys(), ...remoteWon]);
      this.updateStatusesAfterResult(result, nowMs, changedIds, 'Browser storage is unavailable.', stillPending);
      if (wrote) {
        this.announce('builds-changed', [...puts.map((put) => put.id), ...deletes]);
      }
    } else {
      this.pendingSave = true;
      if (!this.failureNotified) {
        this.failureNotified = true;
        showGlobalToast(saveFailureMessage(result.error), { tone: 'error' });
      }
      const stillPending = new Set<string>([...this.pendingUpserts.keys(), ...this.pendingDeletes.keys()]);
      this.updateStatusesAfterResult(
        result,
        nowMs,
        new Set([...capturedUpserts.keys(), ...remoteWon]),
        'Browser storage is unavailable.',
        stillPending,
      );
    }
    return result.ok;
  }

  flushSave = (): Promise<boolean> => {
    if (this.saveTimer != null && typeof window !== 'undefined') {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.firstPendingEditAt = null;
    if (!this.idb) {
      if (!this.pendingSave) return Promise.resolve(true);
      return Promise.resolve(this.flushLocalSave());
    }
    if (!this.pendingSave && !this.idbDrain) return Promise.resolve(true);
    if (!this.pendingSave && this.idbDrain) return this.idbDrain;
    this.idbDrainRequested = true;
    if (this.idbDrain) return this.idbDrain;
    const drain = (async (): Promise<boolean> => {
      let ok = true;
      while (this.idbDrainRequested) {
        this.idbDrainRequested = false;
        if (!this.pendingSave) break;
        ok = await this.enqueueIdbWrite(() => this.flushIdbOnce());
      }
      return ok;
    })();
    this.idbDrain = drain;
    void drain.finally(() => {
      if (this.idbDrain === drain) this.idbDrain = null;
    });
    return drain;
  };

  flushPendingBuilds = (): Promise<boolean> => this.flushSave();

  createSnapshot = async (reason: BuildsSnapshotReason, label?: string): Promise<BuildsSnapshot | null> => {
    if (!this.idb) return null;
    try {
      const created = await withBuildsLock(() => createBuildsSnapshot(this.idb!, {
        builds: this.state.builds,
        reason,
        ...(label ? { label } : {}),
      }), { locks: this.locks });
      if (created) this.announce('snapshots-changed');
      return created;
    } catch {
      return null;
    }
  };

  listSnapshots = async (): Promise<BuildsSnapshot[]> => {
    if (!this.idb) return [];
    try {
      return await withBuildsLock(() => listBuildsSnapshots(this.idb!), { locks: this.locks });
    } catch {
      return [];
    }
  };

  /** Boot auto-snapshot hook (also callable in tests with a deterministic clock). */
  runAutoSnapshot = async (now: number = Date.now()): Promise<BuildsSnapshot | null> => {
    if (!this.idb) return null;
    try {
      const created = await withBuildsLock(
        () => maybeCreateAutoSnapshot(this.idb!, this.state.builds, now),
        { locks: this.locks },
      );
      if (created) this.announce('snapshots-changed');
      return created;
    } catch {
      return null;
    }
  };

  // --- Actions (arrow fields keep stable identities and correct `this`) ---

  createBuild = (name?: string): Build => {
    const existingNames = new Set(this.state.builds.map((b) => b.name.toLowerCase()));
    let finalName = (name || 'Untitled build').trim() || 'Untitled build';
    if (!name && existingNames.has(finalName.toLowerCase())) {
      let n = 2;
      while (existingNames.has(`untitled build ${n}`)) n += 1;
      finalName = `Untitled build ${n}`;
    }
    const b = normalizeBuildGems(createEmptyBuild(this.data.meta.snapshot, finalName), this.data, this.index);
    this.commitLocal({ builds: [b, ...this.state.builds], history: this.state.history }, [b.id]);
    return b;
  };

  importBuild = (build: Build): Build => {
    const now = new Date().toISOString();
    const source = migrateLegacyBuild(build) ?? build;
    const copy: Build = {
      ...source,
      id: `build_${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-3)}`,
      createdAt: source.createdAt || now,
      updatedAt: now,
      isSample: undefined,
      party: source.party.map((s) => ({ ...s, id: `slot_${Math.random().toString(36).slice(2, 9)}` })),
    };
    const normalized = normalizeBuildGems(copy, this.data, this.index);
    this.commitLocal({ builds: [normalized, ...this.state.builds], history: this.state.history }, [normalized.id]);
    return normalized;
  };

  updateBuild = (id: string, updater: (b: Build) => Build, options?: UpdateBuildOptions): void => {
    const now = Date.now();
    const prev = this.state;
    const idx = prev.builds.findIndex((b) => b.id === id);
    if (idx < 0) return;
    const previous = prev.builds[idx];
    const updated = updater(previous);
    const next: Build = { ...updated, updatedAt: new Date(now).toISOString() };
    const priorHistory = prev.history[id];
    const nextHistory = recordBuildEdit(priorHistory, previous, next, { now, coalesceKey: options?.coalesceKey });
    const buildsNext = prev.builds.slice();
    buildsNext[idx] = next;
    const history = nextHistory === priorHistory ? prev.history : { ...prev.history, [id]: nextHistory };
    this.commitLocal({ builds: buildsNext, history }, [id]);
  };

  patchBuild = (id: string, patch: Partial<Build>, options?: UpdateBuildOptions): void => {
    this.updateBuild(id, (b) => ({ ...b, ...patch }), options);
  };

  deleteBuild = (id: string): void => {
    const prev = this.state;
    if (!prev.builds.some((b) => b.id === id)) return;
    // Prune per-build preference keys and session optimizer results for the deleted build.
    try {
      removeBuildScopedStorageKeys(this.storage as CleanupStorage | null, id);
    } catch {
      // Best-effort cleanup; deletion of the build itself must still proceed.
    }
    clearOptimizeResultState(id, null);
    const history = { ...prev.history };
    delete history[id];
    this.commitLocal(
      { builds: prev.builds.filter((b) => b.id !== id), history },
      [],
      [id],
    );
  };

  /**
   * Safe single-build delete used by Home and Workbench: snapshots "Before delete" first,
   * deletes + flushes, then shows an Undo toast. Snapshot failure never blocks the delete.
   */
  deleteBuildWithUndo = async (id: string): Promise<boolean> => {
    if (!this.getBuild(id)) return false;
    try { await this.createSnapshot('before-delete'); } catch { /* non-fatal */ }
    const target = this.getBuild(id);
    if (!target) return false;
    const originalIndex = this.state.builds.findIndex((build) => build.id === id);
    const snapshotBuild = JSON.parse(JSON.stringify(target)) as Build;
    this.deleteBuild(id);
    await this.flushSave();
    const name = snapshotBuild.name || 'Build';
    showGlobalToast(`Deleted “${name}”.`, {
      tone: 'info',
      durationMs: 8000,
      action: {
        label: 'Undo',
        ariaLabel: `Undo deleting ${name}`,
        onClick: () => { void this.restoreDeletedBuild(snapshotBuild, originalIndex); },
      },
    });
    return true;
  };

  private restoreDeletedBuild = async (build: Build, originalIndex: number): Promise<void> => {
    if (this.disposed) return;
    const existingIds = new Set(this.state.builds.map((candidate) => candidate.id));
    const resolved = resolveRestoredBuildAfterDelete(build, existingIds, this.storage, this.now());
    if (this.state.builds.some((candidate) => candidate.id === resolved.id)) return;
    let restored = resolved;
    try {
      restored = normalizeBuildGems(resolved, this.data, this.index);
    } catch {
      restored = resolved;
    }
    const builds = this.state.builds.slice();
    const at = Math.max(0, Math.min(originalIndex >= 0 ? originalIndex : 0, builds.length));
    builds.splice(at, 0, restored);
    const seq = this.markPendingUpsert(restored.id);
    if (this.idb) {
      const nowMs = this.now();
      this.journalOps.set(restored.id, { kind: 'upsert', id: restored.id, seq, at: nowMs, build: restored });
      this.writeJournalTab(builds, nowMs);
    }
    const saveStatuses = { ...this.state.saveStatuses, [restored.id]: { state: 'saving' as const } };
    this.pendingSave = true;
    this.emit({ builds, history: this.state.history, saveStatuses });
    await this.flushSave();
  };

  duplicateBuild = (id: string, options: DuplicateBuildOptions = {}): Build | null => {
    const found = this.getBuild(id);
    if (!found) return null;
    const source = migrateLegacyBuild(found) ?? found;
    const now = new Date().toISOString();
    const baseCopy: Build = {
      ...source,
      id: `build_${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-3)}`,
      name: `${source.name} (copy)`,
      createdAt: now,
      updatedAt: now,
      isSample: undefined,
      party: source.party.map((s) => ({ ...s, id: `slot_${Math.random().toString(36).slice(2, 9)}` })),
      relics: source.relics.map((r) => ({ ...r, id: `relic_${Math.random().toString(36).slice(2, 9)}` })),
    };
    const copy = options.resetAcquisitionProgress ? clearAcquisitionDone(baseCopy) : baseCopy;
    const normalized = normalizeBuildGems(copy, this.data, this.index);
    this.commitLocal({ builds: [normalized, ...this.state.builds], history: this.state.history }, [normalized.id]);
    return normalized;
  };

  undoBuild = (id: string): void => {
    const now = Date.now();
    const prev = this.state;
    const idx = prev.builds.findIndex((b) => b.id === id);
    if (idx < 0) return;
    const current = prev.builds[idx];
    const result = undoBuildHistory(prev.history[id], current, BUILD_HISTORY_LIMIT);
    if (!result.build) return;
    const restored: Build = { ...result.build, updatedAt: new Date(now).toISOString() };
    const buildsNext = prev.builds.slice();
    buildsNext[idx] = restored;
    this.commitLocal(
      { builds: buildsNext, history: { ...prev.history, [id]: result.history } },
      [id],
    );
  };

  redoBuild = (id: string): void => {
    const now = Date.now();
    const prev = this.state;
    const idx = prev.builds.findIndex((b) => b.id === id);
    if (idx < 0) return;
    const current = prev.builds[idx];
    const result = redoBuildHistory(prev.history[id], current, BUILD_HISTORY_LIMIT);
    if (!result.build) return;
    const restored: Build = { ...result.build, updatedAt: new Date(now).toISOString() };
    const buildsNext = prev.builds.slice();
    buildsNext[idx] = restored;
    this.commitLocal(
      { builds: buildsNext, history: { ...prev.history, [id]: result.history } },
      [id],
    );
  };

  canUndo = (id: string): boolean => canUndoBuildHistory(this.state.history[id]);

  canRedo = (id: string): boolean => canRedoBuildHistory(this.state.history[id]);

  applySyncedBuilds = async (updater: (builds: Build[]) => Build[]): Promise<{ builds: Build[]; persisted: boolean }> => {
    const prev = this.state.builds;
    const next = updater(prev);
    if (next === prev) return { builds: prev, persisted: true };
    const nextIds = new Set(next.map((b) => b.id));
    const prevHistory = this.state.history;
    let history = prevHistory;
    for (const id of Object.keys(prevHistory)) {
      if (!nextIds.has(id)) {
        if (history === prevHistory) history = { ...prevHistory };
        delete history[id];
      }
    }
    // A synced snapshot is persisted immediately; cancel any pending debounce for included edits.
    if (this.saveTimer != null && typeof window !== 'undefined') {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (!this.idb) {
      const result = saveBuildsWithRecovery(this.storage, next, this.buildJsonCache);
      const now = Date.now();
      if (result.ok) {
        this.pendingSave = false;
        this.pendingUpserts.clear();
        this.pendingDeletes.clear();
        if (result.recovered) showGlobalToast(saveRecoveryMessage(result.freedBytes ?? 0));
        this.failureNotified = false;
      } else {
        // Keep the synced library pending so a later successful write retries it.
        this.pendingSave = true;
        this.pendingUpserts.clear();
        this.pendingDeletes.clear();
        for (const b of next) this.markPendingUpsert(b.id);
        if (!this.failureNotified) {
          this.failureNotified = true;
          showGlobalToast(saveFailureMessage(result.error), { tone: 'error' });
        }
      }
      const prevStatuses = this.state.saveStatuses;
      const updatedStatuses: Record<string, BuildSaveStatus> = {};
      for (const b of next) {
        if (result.ok) {
          updatedStatuses[b.id] = { state: 'saved', at: now };
        } else {
          const existing = prevStatuses[b.id];
          updatedStatuses[b.id] = {
            state: 'error',
            ...(existing?.at !== undefined ? { at: existing.at } : {}),
            error: result.error ?? 'Local storage is unavailable.',
          };
        }
      }
      this.emit({ builds: next, history, saveStatuses: updatedStatuses });
      return { builds: next, persisted: result.ok };
    }

    // IndexedDB: persist only builds whose identity changed/added/removed plus the new order,
    // keeping any earlier pending local edits included in the same atomic batch.
    const prevById = new Map(prev.map((b) => [b.id, b]));
    const changedIds = new Set<string>();
    for (const build of next) {
      if (prevById.get(build.id) !== build) {
        this.markPendingUpsert(build.id);
        changedIds.add(build.id);
      }
    }
    for (const build of prev) {
      if (!nextIds.has(build.id)) this.markPendingDelete(build.id);
    }
    for (const id of [...this.pendingUpserts.keys()]) {
      if (!nextIds.has(id)) {
        this.pendingUpserts.delete(id);
        this.markPendingDelete(id);
      }
    }
    for (const id of [...this.pendingDeletes.keys()]) {
      if (nextIds.has(id) && !this.pendingUpserts.has(id)) this.markPendingUpsert(id);
    }
    for (const id of this.pendingUpserts.keys()) changedIds.add(id);

    let saveStatuses = this.state.saveStatuses;
    if (changedIds.size > 0) saveStatuses = markStatusesSaving(saveStatuses, [...changedIds]);
    let statusesRemoved = false;
    let nextStatuses = saveStatuses;
    for (const id of Object.keys(saveStatuses)) {
      if (!nextIds.has(id)) {
        if (!statusesRemoved) {
          nextStatuses = { ...saveStatuses };
          statusesRemoved = true;
        }
        delete nextStatuses[id];
      }
    }
    this.pendingSave = true;
    this.emit({ builds: next, history, saveStatuses: nextStatuses });
    const persisted = await this.flushSave();
    return { builds: next, persisted };
  };

  replaceAllBuilds = async (builds: Build[]): Promise<SaveBuildsResult> => {
    const next = builds.slice();
    if (this.saveTimer != null && typeof window !== 'undefined') {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.firstPendingEditAt = null;
    if (!this.idb) {
      const result = saveBuildsWithRecovery(this.storage, next, this.buildJsonCache);
      if (result.ok) {
        this.pendingSave = false;
        this.pendingUpserts.clear();
        this.pendingDeletes.clear();
        this.failureNotified = false;
        if (result.recovered) showGlobalToast(saveRecoveryMessage(result.freedBytes ?? 0));
        const now = Date.now();
        const statuses = Object.fromEntries(next.map((b) => [b.id, { state: 'saved' as const, at: now }]));
        this.emit({ builds: next, history: {}, saveStatuses: statuses });
      } else if (!this.failureNotified) {
        this.failureNotified = true;
        showGlobalToast(saveFailureMessage(result.error), { tone: 'error' });
      }
      return result;
    }
    this.idbDrainRequested = false;
    const order = next.map((b) => b.id);
    const result = await this.enqueueIdbWrite(() => withBuildsLock(async () => {
      const nowMs = this.now();
      const res = await writeBuildsDbBatchWithRecovery(
        this.idb!,
        this.storage,
        {
          clearBuilds: true,
          puts: next.map((b) => ({ id: b.id, build: b })),
          order,
          marker: makeBuildsDbMarker('ready', 'restore', next.length, nowMs),
        },
        order,
      );
      if (res.ok) {
        // A full replace supersedes every pending journal op from all tabs.
        clearBuildsJournal(this.storage);
        writeBuildsPriorStateMarker(this.storage, next.length, this.now());
      }
      return res;
    }, { locks: this.locks }));
    if (result.ok) {
      this.pendingSave = false;
      this.pendingUpserts.clear();
      this.pendingDeletes.clear();
      this.journalOps.clear();
      this.pendingJournalTabsToClear = [];
      this.idbDrainRequested = false;
      this.failureNotified = false;
      if (result.recovered) showGlobalToast(saveRecoveryMessage(result.freedBytes ?? 0));
      const now = Date.now();
      const statuses = Object.fromEntries(next.map((b) => [b.id, { state: 'saved' as const, at: now }]));
      this.emit({ builds: next, history: {}, saveStatuses: statuses });
      this.announce('builds-replaced', order);
    } else if (!this.failureNotified) {
      this.failureNotified = true;
      showGlobalToast(saveFailureMessage(result.error), { tone: 'error' });
    }
    return result;
  };
}

export function createHydratedBuildStore(
  hydrated: HydratedBuildStore,
  data: AppData,
  index: DataIndexes,
  options: Pick<BuildStoreOptions, 'locks' | 'broadcastFactory' | 'tabId' | 'now'> = {},
): BuildStore {
  return new BuildStore(hydrated.initial, data, index, hydrated.storage, {
    ...options,
    idbBackend: hydrated.idb,
    initialPending: hydrated.pendingInitial ?? null,
    pendingJournalTabs: hydrated.pendingJournalTabs ?? null,
    recovery: hydrated.recovery ?? null,
  });
}

let bootStorePromise: Promise<BuildStore> | null = null;

function loadBootStore(data: AppData, index: DataIndexes): Promise<BuildStore> {
  if (!bootStorePromise) {
    bootStorePromise = hydrateBuildStore(data, index)
      .then((hydrated) => createHydratedBuildStore(hydrated, data, index))
      .catch(() => new BuildStore(loadInitialStore(data, index), data, index));
  }
  return bootStorePromise;
}

/** Test hook: clear the cached boot hydration promise. */
export function resetBuildStoreBootForTests(): void {
  bootStorePromise = null;
}

const BuildsStoreContext = createContext<BuildStore | null>(null);

export function BuildsProvider({ children }: { children: React.ReactNode }) {
  const { data, index } = useAppData();
  const [store, setStore] = useState<BuildStore | null>(null);

  useEffect(() => {
    let alive = true;
    void loadBootStore(data, index).then((ready) => {
      if (alive) setStore(ready);
    });
    return () => { alive = false; };
  }, [data, index]);

  useEffect(() => {
    if (!store) return undefined;
    const onFlush = () => {
      store.commitActiveTransactions();
      void store.flushSave();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        // Ask in-flight readwrite transactions to commit early where supported, then flush.
        store.commitActiveTransactions();
        void store.flushSave();
      }
    };
    window.addEventListener('pagehide', onFlush);
    window.addEventListener('beforeunload', onFlush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', onFlush);
      window.removeEventListener('beforeunload', onFlush);
      document.removeEventListener('visibilitychange', onVisibility);
      store.commitActiveTransactions();
      void store.flushSave();
    };
  }, [store]);

  if (!store) {
    return (
      <div className="boot-screen" role="status" aria-live="polite" aria-label="Loading saved builds">
        <div className="boot-card boot-loading">
          <div>
            <div className="eyebrow">Siralim Atlas</div>
            <h1>Opening saved builds...</h1>
            <p className="muted">Loading your local build library.</p>
          </div>
        </div>
      </div>
    );
  }
  store.setSources(data, index);
  return <BuildsStoreContext.Provider value={store}>{children}</BuildsStoreContext.Provider>;
}

function useBuildStore(): BuildStore {
  const store = useContext(BuildsStoreContext);
  if (!store) throw new Error('useBuilds must be used inside BuildsProvider');
  return store;
}

export function useBuilds(): BuildsContextValue {
  const store = useBuildStore();
  return useSyncExternalStore(store.subscribe, store.getFullSnapshot, store.getFullSnapshot);
}

/** Stable action functions; never triggers re-renders when build content/status changes. */
export function useBuildActions(): BuildActions {
  const store = useBuildStore();
  return store.actionsSnapshot;
}

/**
 * Reactive build library list (changes on any build edit/add/remove).
 * Pass `enabled = false` to pause subscriptions while a consumer is closed/hidden.
 */
export function useBuildsList(enabled = true): Build[] {
  const store = useBuildStore();
  const subscribe = enabled ? store.subscribe : store.subscribeNoop;
  const getSnapshot = enabled ? store.getBuilds : store.getEmptyBuilds;
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/** Reactive save-status map. */
export function useSaveStatuses(): Record<string, BuildSaveStatus> {
  const store = useBuildStore();
  return useSyncExternalStore(store.subscribe, store.getSaveStatuses, store.getSaveStatuses);
}

/** Active persistence backend for saved builds (`indexeddb`, or `localStorage` fallback). */
export function useBuildsPersistenceMode(): BuildsPersistenceMode {
  const store = useBuildStore();
  return store.getPersistenceMode();
}

/** True only when a build with this id exists; stable across content-only edits. */
export function useHasBuild(id: string | undefined | null): boolean {
  const store = useBuildStore();
  const getSnapshot = useCallback(() => store.hasBuild(id), [store, id]);
  return useSyncExternalStore(store.subscribe, getSnapshot, getSnapshot);
}

export function useBuild(id: string | undefined): Build | null {
  const store = useBuildStore();
  const getSnapshot = useCallback(() => store.getBuild(id), [store, id]);
  return useSyncExternalStore(store.subscribe, getSnapshot, getSnapshot);
}

export function useBuildSaveStatus(id: string | undefined): BuildSaveStatus {
  const store = useBuildStore();
  const getSnapshot = useCallback(() => store.getStatus(id), [store, id]);
  return useSyncExternalStore(store.subscribe, getSnapshot, getSnapshot);
}

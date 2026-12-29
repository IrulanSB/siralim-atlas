import React, { createContext, useCallback, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import type { AppData, Build, DataIndexes } from './types';
import { useAppData } from './data';
import { createEmptyBuild, normalizeBuildGems } from './build';
import { migrateLegacyBuild, migrateStoredBuilds } from './buildMigration';
import {
  BUILD_HISTORY_LIMIT, canRedoBuildHistory, canUndoBuildHistory, recordBuildEdit, redoBuildHistory, undoBuildHistory,
} from './buildHistory';
import type { BuildHistoryState } from './buildHistory';
import {
  cleanupLegacyStorage, formatFreedBytes, removeBuildScopedStorageKeys, runStartupStorageCleanup,
  type CleanupStorage,
} from './storageCleanup';
import { showGlobalToast } from './toast';
import { clearOptimizeResultState } from './optimizeStore';

export const BUILDS_STORAGE_KEY = 'siralim-atlas.builds.v1';
export const BUILDS_CORRUPT_BACKUP_KEY = `${BUILDS_STORAGE_KEY}.corrupt-backup`;
const STORAGE_KEY = BUILDS_STORAGE_KEY;
/** Debounce for localStorage writes; short enough to survive a tab close, long enough to batch edits. */
export const SAVE_DEBOUNCE_MS = 400;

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

interface BuildsContextValue {
  builds: Build[];
  createBuild: (name?: string) => Build;
  importBuild: (build: Build) => Build;
  updateBuild: (id: string, updater: (b: Build) => Build, options?: UpdateBuildOptions) => void;
  patchBuild: (id: string, patch: Partial<Build>, options?: UpdateBuildOptions) => void;
  deleteBuild: (id: string) => void;
  duplicateBuild: (id: string) => Build | null;
  undoBuild: (id: string) => void;
  redoBuild: (id: string) => void;
  canUndo: (id: string) => boolean;
  canRedo: (id: string) => boolean;
  saveStatuses: Record<string, BuildSaveStatus>;
  /**
   * Applies cloud-sync local changes (pulled builds / conflict resolutions) and writes the
   * build library to localStorage immediately so sync state never runs ahead of local data.
   * Returns the resulting builds array (same reference when unchanged).
   */
  applySyncedBuilds: (updater: (builds: Build[]) => Build[]) => { builds: Build[]; persisted: boolean };
}

type BuildActions = Pick<
  BuildsContextValue,
  'createBuild' | 'importBuild' | 'updateBuild' | 'patchBuild' | 'deleteBuild' | 'duplicateBuild'
  | 'undoBuild' | 'redoBuild' | 'canUndo' | 'canRedo' | 'applySyncedBuilds'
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

export class BuildStore {
  private data: AppData;
  private index: DataIndexes;
  private storage: BuildsRawStorage | null;
  private state: StoreState;
  private full: BuildsContextValue;
  private readonly actions: BuildActions;
  private listeners = new Set<() => void>();
  private pendingIds = new Set<string>();
  private pendingSave = false;
  private saveTimer: number | null = null;
  private buildJsonCache = new WeakMap<Build, string>();
  private failureNotified = false;

  constructor(
    initial: InitialStore,
    data: AppData,
    index: DataIndexes,
    storage: BuildsRawStorage | null = defaultBuildsStorage(),
  ) {
    this.data = data;
    this.index = index;
    this.storage = storage;
    this.state = {
      builds: initial.builds,
      history: {},
      saveStatuses: Object.fromEntries(initial.builds.map((b) => [b.id, { state: 'saved' as const, at: initial.loadedAt }])),
    };
    this.actions = {
      createBuild: this.createBuild,
      importBuild: this.importBuild,
      updateBuild: this.updateBuild,
      patchBuild: this.patchBuild,
      deleteBuild: this.deleteBuild,
      duplicateBuild: this.duplicateBuild,
      undoBuild: this.undoBuild,
      redoBuild: this.redoBuild,
      canUndo: this.canUndo,
      canRedo: this.canRedo,
      applySyncedBuilds: this.applySyncedBuilds,
    };
    this.full = { ...this.actions, builds: this.state.builds, saveStatuses: this.state.saveStatuses };
    if (initial.needsInitialSave) {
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
    }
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

  private scheduleSave(...changedIds: string[]): void {
    for (const id of changedIds) this.pendingIds.add(id);
    this.pendingSave = true;
    if (typeof window === 'undefined') return;
    if (this.saveTimer != null) window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      this.flushSave();
    }, SAVE_DEBOUNCE_MS);
  }

  private commitLocal(
    nextLibrary: LibraryState,
    changedIds: readonly string[],
    removedIds: readonly string[] = [],
  ): void {
    let saveStatuses = markStatusesSaving(this.state.saveStatuses, changedIds);
    if (removedIds.length > 0) {
      let changed = false;
      let next: Record<string, BuildSaveStatus> | null = null;
      for (const id of removedIds) {
        if (id in saveStatuses) {
          if (!next) next = { ...saveStatuses };
          delete next[id];
          changed = true;
        }
        this.pendingIds.delete(id);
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
      this.pendingSave = true;
      this.flushSave();
    }
  }

  flushSave = (): void => {
    if (this.saveTimer != null && typeof window !== 'undefined') {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (!this.pendingSave) return;
    const snapshot = this.state.builds;
    const pendingIds = new Set(this.pendingIds);
    const result = saveBuildsWithRecovery(this.storage, snapshot, this.buildJsonCache);
    const now = Date.now();
    if (result.ok) {
      // Only drop pending/dirty flags after a successful write; on failure they stay set so
      // a later edit/visibility flush retries saving the full library.
      this.pendingSave = false;
      this.pendingIds.clear();
      if (result.recovered) {
        showGlobalToast(saveRecoveryMessage(result.freedBytes ?? 0));
      }
      this.failureNotified = false;
    } else {
      this.pendingSave = true;
      if (!this.failureNotified) {
        this.failureNotified = true;
        showGlobalToast(saveFailureMessage(result.error), { tone: 'error' });
      }
    }
    const prevStatuses = this.state.saveStatuses;
    const nextStatuses: Record<string, BuildSaveStatus> = {};
    let statusesChanged = false;
    for (const b of snapshot) {
      const existing = prevStatuses[b.id];
      if (result.ok) {
        if (pendingIds.has(b.id) || !existing || existing.state !== 'saved') {
          nextStatuses[b.id] = { state: 'saved', at: now };
          statusesChanged = true;
        } else {
          nextStatuses[b.id] = existing;
        }
      } else {
        const nextError: BuildSaveStatus = {
          state: 'error',
          ...(existing?.at !== undefined ? { at: existing.at } : {}),
          error: result.error ?? 'Local storage is unavailable.',
        };
        if (!existing || existing.state !== 'error' || existing.error !== nextError.error) statusesChanged = true;
        nextStatuses[b.id] = nextError;
      }
    }
    if (Object.keys(prevStatuses).length !== snapshot.length) statusesChanged = true;
    if (!statusesChanged) return;
    this.emit({ ...this.state, saveStatuses: nextStatuses });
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

  duplicateBuild = (id: string): Build | null => {
    const found = this.getBuild(id);
    if (!found) return null;
    const source = migrateLegacyBuild(found) ?? found;
    const now = new Date().toISOString();
    const copy: Build = {
      ...source,
      id: `build_${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-3)}`,
      name: `${source.name} (copy)`,
      createdAt: now,
      updatedAt: now,
      isSample: undefined,
      party: source.party.map((s) => ({ ...s, id: `slot_${Math.random().toString(36).slice(2, 9)}` })),
      relics: source.relics.map((r) => ({ ...r, id: `relic_${Math.random().toString(36).slice(2, 9)}` })),
    };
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

  applySyncedBuilds = (updater: (builds: Build[]) => Build[]): { builds: Build[]; persisted: boolean } => {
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
    const result = saveBuildsWithRecovery(this.storage, next, this.buildJsonCache);
    const now = Date.now();
    if (result.ok) {
      this.pendingSave = false;
      this.pendingIds.clear();
      if (result.recovered) showGlobalToast(saveRecoveryMessage(result.freedBytes ?? 0));
      this.failureNotified = false;
    } else {
      // Keep the synced library pending so a later successful write retries it.
      this.pendingSave = true;
      this.pendingIds = new Set(next.map((b) => b.id));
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
  };
}

const BuildsStoreContext = createContext<BuildStore | null>(null);

export function BuildsProvider({ children }: { children: React.ReactNode }) {
  const { data, index } = useAppData();
  const [store] = useState(() => new BuildStore(loadInitialStore(data, index), data, index));
  store.setSources(data, index);

  useEffect(() => {
    const onFlush = () => store.flushSave();
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') store.flushSave();
    };
    window.addEventListener('pagehide', onFlush);
    window.addEventListener('beforeunload', onFlush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', onFlush);
      window.removeEventListener('beforeunload', onFlush);
      document.removeEventListener('visibilitychange', onVisibility);
      store.flushSave();
    };
  }, [store]);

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

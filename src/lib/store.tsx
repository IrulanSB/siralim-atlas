import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { AppData, Build, DataIndexes } from './types';
import { useAppData } from './data';
import { createEmptyBuild, normalizeBuildGems } from './build';
import { migrateLegacyBuild, migrateStoredBuilds } from './buildMigration';
import {
  BUILD_HISTORY_LIMIT, canRedoBuildHistory, canUndoBuildHistory, recordBuildEdit, redoBuildHistory, undoBuildHistory,
} from './buildHistory';
import type { BuildHistoryState } from './buildHistory';

const STORAGE_KEY = 'siralim-atlas.builds.v1';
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

const BuildsContext = createContext<BuildsContextValue | null>(null);

function loadStoredRaw(): unknown {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function describeStorageError(err: unknown): string {
  if (typeof DOMException !== 'undefined' && err instanceof DOMException) {
    if (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED' || err.code === 22 || err.code === 1014) {
      return 'Local storage is full.';
    }
    if (err.name === 'SecurityError') return 'Local storage is blocked in this browser.';
  }
  if (err && typeof err === 'object' && 'name' in err) {
    const name = String((err as { name?: unknown }).name ?? '');
    if (name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED') return 'Local storage is full.';
    if (name === 'SecurityError') return 'Local storage is blocked in this browser.';
  }
  if (err instanceof Error && err.message) return err.message;
  return 'Local storage is unavailable.';
}

type SaveResult = { ok: true } | { ok: false; error: string };

function saveStored(builds: Build[]): SaveResult {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(builds));
    return { ok: true };
  } catch (err) {
    return { ok: false, error: describeStorageError(err) };
  }
}

interface InitialStore {
  builds: Build[];
  loadedAt: number;
  needsInitialSave: boolean;
}

function loadInitialStore(data: AppData, index: DataIndexes): InitialStore {
  const loadedAt = Date.now();
  const stored = loadStoredRaw();
  if (stored === null) return { builds: [], loadedAt, needsInitialSave: true };

  // One-time migration of the persisted library: drop retired sample builds, strip dead
  // community origins/generated notes (keeping user notes) and normalize gem arrays.
  let migrated: Build[];
  try {
    migrated = migrateStoredBuilds(stored);
  } catch {
    migrated = [];
  }
  let changed = false;
  try {
    changed = JSON.stringify(migrated) !== JSON.stringify(stored);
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

export function BuildsProvider({ children }: { children: React.ReactNode }) {
  const { data, index } = useAppData();
  const [initial] = useState<InitialStore>(() => loadInitialStore(data, index));
  const [library, setLibrary] = useState<LibraryState>(() => ({ builds: initial.builds, history: {} }));
  const [saveStatuses, setSaveStatuses] = useState<Record<string, BuildSaveStatus>>(() => (
    Object.fromEntries(initial.builds.map((b) => [b.id, { state: 'saved' as const, at: initial.loadedAt }]))
  ));
  const { builds } = library;

  const buildsRef = useRef(builds);
  buildsRef.current = builds;
  const mountedRef = useRef(true);
  const initialSaveRef = useRef(initial.needsInitialSave);
  const prevBuildsRef = useRef<Build[] | null>(null);
  const pendingSaveRef = useRef(false);
  const pendingIdsRef = useRef<Set<string>>(new Set());
  const saveTimerRef = useRef<number | null>(null);

  const flushSave = useCallback(() => {
    if (saveTimerRef.current != null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (!pendingSaveRef.current) return;
    pendingSaveRef.current = false;
    const snapshot = buildsRef.current;
    const pendingIds = pendingIdsRef.current;
    pendingIdsRef.current = new Set();
    const result = saveStored(snapshot);
    if (!mountedRef.current) return;
    const now = Date.now();
    setSaveStatuses((prev) => {
      const next: Record<string, BuildSaveStatus> = {};
      for (const b of snapshot) {
        const existing = prev[b.id];
        if (result.ok) {
          next[b.id] = { state: 'saved', at: now };
        } else if (pendingIds.has(b.id) || existing?.state === 'error' || existing?.state === 'saving' || !existing) {
          next[b.id] = { state: 'error', at: existing?.at, error: result.error };
        } else if (existing) {
          next[b.id] = existing;
        }
      }
      return next;
    });
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    const prevBuilds = prevBuildsRef.current;
    prevBuildsRef.current = builds;
    buildsRef.current = builds;

    if (prevBuilds === null) {
      // Only write on mount when the stored library was missing or migrated; mark it saved.
      if (!initialSaveRef.current) return;
      initialSaveRef.current = false;
      pendingSaveRef.current = true;
      pendingIdsRef.current = new Set(builds.map((b) => b.id));
      flushSave();
      return;
    }

    const prevById = new Map(prevBuilds.map((b) => [b.id, b]));
    const nextIds = new Set(builds.map((b) => b.id));
    const changedIds: string[] = [];
    for (const b of builds) {
      if (prevById.get(b.id) !== b) changedIds.push(b.id);
    }
    const removedIds = prevBuilds.filter((b) => !nextIds.has(b.id)).map((b) => b.id);
    if (removedIds.length > 0) {
      for (const id of removedIds) pendingIdsRef.current.delete(id);
      setSaveStatuses((prev) => {
        if (!removedIds.some((id) => id in prev)) return prev;
        const next = { ...prev };
        for (const id of removedIds) delete next[id];
        return next;
      });
      // Deletions must reach storage immediately: a debounced timer could be cancelled
      // by a reload, resurrecting the deleted build on next launch.
      pendingSaveRef.current = true;
      flushSave();
    }
    if (changedIds.length === 0) return;

    for (const id of changedIds) pendingIdsRef.current.add(id);
    pendingSaveRef.current = true;
    setSaveStatuses((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const id of changedIds) {
        const existing = prev[id];
        if (existing?.state !== 'saving') {
          next[id] = { state: 'saving', at: existing?.at };
          changed = true;
        }
      }
      return changed ? next : prev;
    });
    if (saveTimerRef.current != null) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      flushSave();
    }, SAVE_DEBOUNCE_MS);
  }, [builds, flushSave]);

  useEffect(() => {
    const onPageHide = () => flushSave();
    const onBeforeUnload = () => flushSave();
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushSave();
    };
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [flushSave]);

  const applySyncedBuilds = useCallback((updater: (builds: Build[]) => Build[]) => {
    const prev = buildsRef.current;
    const next = updater(prev);
    if (next === prev) return { builds: prev, persisted: true };
    const nextIds = new Set(next.map((b) => b.id));
    // Keep the store's change detector aligned with the synced snapshot so cloud applies are
    // not mistaken for new local edits (and never trigger a redundant debounced save).
    buildsRef.current = next;
    prevBuildsRef.current = next;
    setLibrary((cur) => {
      let historyChanged = false;
      const history = { ...cur.history };
      for (const id of Object.keys(history)) {
        if (!nextIds.has(id)) {
          delete history[id];
          historyChanged = true;
        }
      }
      return { builds: next, history: historyChanged ? history : cur.history };
    });
    const result = saveStored(next);
    const now = Date.now();
    setSaveStatuses((prevStatuses) => {
      const updated: Record<string, BuildSaveStatus> = {};
      for (const b of next) {
        if (result.ok) updated[b.id] = { state: 'saved', at: now };
        else {
          const existing = prevStatuses[b.id];
          updated[b.id] = { state: 'error', ...(existing?.at !== undefined ? { at: existing.at } : {}), error: result.error };
        }
      }
      return updated;
    });
    return { builds: next, persisted: result.ok };
  }, []);

  const createBuild = useCallback((name?: string) => {
    const existingNames = new Set(builds.map((b) => b.name.toLowerCase()));
    let finalName = (name || 'Untitled build').trim() || 'Untitled build';
    if (!name && existingNames.has(finalName.toLowerCase())) {
      let n = 2;
      while (existingNames.has(`untitled build ${n}`)) n += 1;
      finalName = `Untitled build ${n}`;
    }
    const b = normalizeBuildGems(createEmptyBuild(data.meta.snapshot, finalName), data, index);
    setLibrary((prev) => ({ builds: [b, ...prev.builds], history: prev.history }));
    return b;
  }, [builds, data, index]);

  const importBuild = useCallback((build: Build) => {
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
    const normalized = normalizeBuildGems(copy, data, index);
    setLibrary((prev) => ({ builds: [normalized, ...prev.builds], history: prev.history }));
    return normalized;
  }, [data, index]);

  const updateBuild = useCallback((id: string, updater: (b: Build) => Build, options?: UpdateBuildOptions) => {
    const now = Date.now();
    setLibrary((prev) => {
      const idx = prev.builds.findIndex((b) => b.id === id);
      if (idx < 0) return prev;
      const previous = prev.builds[idx];
      const updated = updater(previous);
      const next: Build = { ...updated, updatedAt: new Date(now).toISOString() };
      const priorHistory = prev.history[id];
      const nextHistory = recordBuildEdit(priorHistory, previous, next, { now, coalesceKey: options?.coalesceKey });
      const buildsNext = prev.builds.slice();
      buildsNext[idx] = next;
      return {
        builds: buildsNext,
        history: nextHistory === priorHistory ? prev.history : { ...prev.history, [id]: nextHistory },
      };
    });
  }, []);

  const patchBuild = useCallback((id: string, patch: Partial<Build>, options?: UpdateBuildOptions) => {
    updateBuild(id, (b) => ({ ...b, ...patch }), options);
  }, [updateBuild]);

  const deleteBuild = useCallback((id: string) => {
    setLibrary((prev) => {
      if (!prev.builds.some((b) => b.id === id)) return prev;
      const history = { ...prev.history };
      delete history[id];
      return { builds: prev.builds.filter((b) => b.id !== id), history };
    });
  }, []);

  const duplicateBuild = useCallback((id: string) => {
    const found = builds.find((b) => b.id === id);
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
    const normalized = normalizeBuildGems(copy, data, index);
    setLibrary((prev) => ({ builds: [normalized, ...prev.builds], history: prev.history }));
    return normalized;
  }, [builds, data, index]);

  const undoBuild = useCallback((id: string) => {
    const now = Date.now();
    setLibrary((prev) => {
      const idx = prev.builds.findIndex((b) => b.id === id);
      if (idx < 0) return prev;
      const current = prev.builds[idx];
      const result = undoBuildHistory(prev.history[id], current, BUILD_HISTORY_LIMIT);
      if (!result.build) return prev;
      const restored: Build = { ...result.build, updatedAt: new Date(now).toISOString() };
      const buildsNext = prev.builds.slice();
      buildsNext[idx] = restored;
      return { builds: buildsNext, history: { ...prev.history, [id]: result.history } };
    });
  }, []);

  const redoBuild = useCallback((id: string) => {
    const now = Date.now();
    setLibrary((prev) => {
      const idx = prev.builds.findIndex((b) => b.id === id);
      if (idx < 0) return prev;
      const current = prev.builds[idx];
      const result = redoBuildHistory(prev.history[id], current, BUILD_HISTORY_LIMIT);
      if (!result.build) return prev;
      const restored: Build = { ...result.build, updatedAt: new Date(now).toISOString() };
      const buildsNext = prev.builds.slice();
      buildsNext[idx] = restored;
      return { builds: buildsNext, history: { ...prev.history, [id]: result.history } };
    });
  }, []);

  const canUndo = useCallback((id: string) => canUndoBuildHistory(library.history[id]), [library.history]);
  const canRedo = useCallback((id: string) => canRedoBuildHistory(library.history[id]), [library.history]);

  const value = useMemo<BuildsContextValue>(() => ({
    builds, createBuild, importBuild, updateBuild, patchBuild, deleteBuild, duplicateBuild,
    undoBuild, redoBuild, canUndo, canRedo, saveStatuses, applySyncedBuilds,
  }), [
    builds, createBuild, importBuild, updateBuild, patchBuild, deleteBuild, duplicateBuild,
    undoBuild, redoBuild, canUndo, canRedo, saveStatuses, applySyncedBuilds,
  ]);

  return <BuildsContext.Provider value={value}>{children}</BuildsContext.Provider>;
}

export function useBuilds(): BuildsContextValue {
  const ctx = useContext(BuildsContext);
  if (!ctx) throw new Error('useBuilds must be used inside BuildsProvider');
  return ctx;
}

export function useBuild(id: string | undefined): Build | null {
  const { builds } = useBuilds();
  return builds.find((b) => b.id === id) ?? null;
}

export function useBuildSaveStatus(id: string | undefined): BuildSaveStatus {
  const { saveStatuses } = useBuilds();
  if (!id) return { state: 'saved' };
  return saveStatuses[id] ?? { state: 'saved' };
}

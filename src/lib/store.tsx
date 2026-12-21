import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Build } from './types';
import { useAppData } from './data';
import { createEmptyBuild, normalizeBuildGems } from './build';
import { migrateLegacyBuild, migrateStoredBuilds } from './buildMigration';

const STORAGE_KEY = 'siralim-atlas.builds.v1';

interface BuildsContextValue {
  builds: Build[];
  createBuild: (name?: string) => Build;
  importBuild: (build: Build) => Build;
  updateBuild: (id: string, updater: (b: Build) => Build) => void;
  patchBuild: (id: string, patch: Partial<Build>) => void;
  deleteBuild: (id: string) => void;
  duplicateBuild: (id: string) => Build | null;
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

function saveStored(builds: Build[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(builds));
  } catch {
    // Local storage can be unavailable or full (private mode). The UI keeps working in memory.
  }
}

export function BuildsProvider({ children }: { children: React.ReactNode }) {
  const { data, index } = useAppData();
  const initialMigration = useRef(false);
  const [builds, setBuilds] = useState<Build[]>(() => {
    const stored = loadStoredRaw();
    if (stored === null) return [];
    // One-time migration of the persisted library: drop retired sample builds, strip dead
    // community origins/generated notes (keeping user notes) and normalize gem arrays.
    const migrated = migrateStoredBuilds(stored);
    try {
      initialMigration.current = JSON.stringify(migrated) !== JSON.stringify(stored);
    } catch {
      initialMigration.current = true;
    }
    return migrated.map((b) => normalizeBuildGems(b, data, index));
  });
  const firstPersist = useRef(true);
  useEffect(() => {
    // Only write after mount; persist the one-time migration result right away.
    if (firstPersist.current) {
      firstPersist.current = false;
      const stored = loadStoredRaw();
      if (stored === null || initialMigration.current) saveStored(builds);
      return;
    }
    saveStored(builds);
  }, [builds]);

  const createBuild = useCallback((name?: string) => {
    const existingNames = new Set(builds.map((b) => b.name.toLowerCase()));
    let finalName = (name || 'Untitled build').trim() || 'Untitled build';
    if (!name && existingNames.has(finalName.toLowerCase())) {
      let n = 2;
      while (existingNames.has(`untitled build ${n}`)) n += 1;
      finalName = `Untitled build ${n}`;
    }
    const b = normalizeBuildGems(createEmptyBuild(data.meta.snapshot, finalName), data, index);
    setBuilds((prev) => [b, ...prev]);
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
    setBuilds((prev) => [normalized, ...prev]);
    return normalized;
  }, [data, index]);

  const updateBuild = useCallback((id: string, updater: (b: Build) => Build) => {
    setBuilds((prev) => prev.map((b) => {
      if (b.id !== id) return b;
      const next = updater(b);
      return { ...next, updatedAt: new Date().toISOString() };
    }));
  }, []);

  const patchBuild = useCallback((id: string, patch: Partial<Build>) => {
    updateBuild(id, (b) => ({ ...b, ...patch }));
  }, [updateBuild]);

  const deleteBuild = useCallback((id: string) => {
    setBuilds((prev) => prev.filter((b) => b.id !== id));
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
    setBuilds((prev) => [normalized, ...prev]);
    return normalized;
  }, [builds, data, index]);

  const value = useMemo<BuildsContextValue>(() => ({
    builds, createBuild, importBuild, updateBuild, patchBuild, deleteBuild, duplicateBuild,
  }), [builds, createBuild, importBuild, updateBuild, patchBuild, deleteBuild, duplicateBuild]);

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

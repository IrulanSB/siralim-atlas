/* Persisted Codex preferences: favorites per category and recently opened entries.
   Codex uses one fixed compact density (no density toggle or stored setting). */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DetailTab } from './codexUtils';
import { isDetailTab } from './codexUtils';

export const FAVORITES_KEY = 'siralim-atlas.codex.favorites.v1';
export const RECENTS_KEY = 'siralim-atlas.codex.recents.v1';
export const RAIL_COLLAPSED_KEY = 'siralim.atlas.codex.railCollapsed';

export interface RecentEntry {
  tab: DetailTab;
  id: string;
  at: number;
}

export type FavoritesMap = Record<string, string[]>;

const MAX_RECENTS = 24;

function storage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Legacy prefs stored artifact-property favorites/recents under the old `materials` tab key. */
function normalizePrefTab(tab: string): string {
  return tab === 'materials' ? 'artifacts' : tab;
}

function normalizeRecentTab(tab: string): DetailTab | null {
  const mapped = normalizePrefTab(tab);
  return isDetailTab(mapped) ? mapped : null;
}

export function parseFavorites(raw: string | null): FavoritesMap {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: FavoritesMap = {};
    for (const [rawTab, ids] of Object.entries(parsed as Record<string, unknown>)) {
      if (!Array.isArray(ids)) continue;
      const tab = normalizePrefTab(rawTab);
      const clean = Array.from(new Set([
        ...(out[tab] ?? []),
        ...ids.filter((id): id is string => typeof id === 'string' && id.length > 0),
      ]));
      if (clean.length > 0) out[tab] = clean;
    }
    return out;
  } catch {
    return {};
  }
}

export function toggleFavoriteIn(favorites: FavoritesMap, tab: string, id: string): FavoritesMap {
  const existing = favorites[tab] ?? [];
  const next = existing.includes(id) ? existing.filter((entry) => entry !== id) : [...existing, id];
  const out: FavoritesMap = { ...favorites };
  if (next.length > 0) out[tab] = next;
  else delete out[tab];
  return out;
}

export function isFavoriteIn(favorites: FavoritesMap, tab: string, id: string): boolean {
  return !!favorites[tab]?.includes(id);
}

export function parseRecents(raw: string | null): RecentEntry[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const out: RecentEntry[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const { tab: rawTab, id, at } = item as { tab?: unknown; id?: unknown; at?: unknown };
      if (typeof rawTab !== 'string' || typeof id !== 'string' || !id) continue;
      const tab = normalizeRecentTab(rawTab);
      if (!tab) continue;
      const key = `${tab}\u0000${id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ tab, id, at: typeof at === 'number' && Number.isFinite(at) ? at : 0 });
      if (out.length >= MAX_RECENTS) break;
    }
    return out;
  } catch {
    return [];
  }
}

export function recordRecentIn(
  recents: readonly RecentEntry[],
  tab: DetailTab,
  id: string,
  at: number,
): RecentEntry[] {
  const rest = recents.filter((entry) => !(entry.tab === tab && entry.id === id));
  return [{ tab, id, at }, ...rest].slice(0, MAX_RECENTS);
}

function readRaw(key: string): string | null {
  try {
    return storage()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function writeRaw(key: string, value: string): void {
  try {
    storage()?.setItem(key, value);
  } catch {
    /* storage can be full or blocked; preferences stay in memory for this session */
  }
}

/** Persisted Codex details rail state ('1' = collapsed, default expanded). */
export function parseRailCollapsed(raw: string | null): boolean {
  return raw === '1';
}

export function readRailCollapsed(): boolean {
  return parseRailCollapsed(readRaw(RAIL_COLLAPSED_KEY));
}

export function writeRailCollapsed(collapsed: boolean): void {
  writeRaw(RAIL_COLLAPSED_KEY, collapsed ? '1' : '0');
}

export interface CodexPrefs {
  favorites: FavoritesMap;
  recents: RecentEntry[];
  isFavorite: (tab: string, id: string) => boolean;
  toggleFavorite: (tab: string, id: string) => void;
  recordRecent: (tab: DetailTab, id: string, at?: number) => void;
}

export function useCodexPrefs(): CodexPrefs {
  const [favorites, setFavorites] = useState<FavoritesMap>(() => parseFavorites(readRaw(FAVORITES_KEY)));
  const [recents, setRecents] = useState<RecentEntry[]>(() => parseRecents(readRaw(RECENTS_KEY)));

  useEffect(() => { writeRaw(FAVORITES_KEY, JSON.stringify(favorites)); }, [favorites]);
  useEffect(() => { writeRaw(RECENTS_KEY, JSON.stringify(recents)); }, [recents]);

  const isFavorite = useCallback((tab: string, id: string) => isFavoriteIn(favorites, tab, id), [favorites]);
  const toggleFavorite = useCallback((tab: string, id: string) => {
    setFavorites((prev) => toggleFavoriteIn(prev, tab, id));
  }, []);
  const recordRecent = useCallback((tab: DetailTab, id: string, at: number = Date.now()) => {
    setRecents((prev) => {
      if (prev[0]?.tab === tab && prev[0]?.id === id) return prev;
      return recordRecentIn(prev, tab, id, at);
    });
  }, []);

  return useMemo(() => ({
    favorites, recents, isFavorite, toggleFavorite, recordRecent,
  }), [favorites, recents, isFavorite, toggleFavorite, recordRecent]);
}

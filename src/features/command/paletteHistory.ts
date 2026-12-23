/**
 * Recent-use history for the command palette.
 *
 * Stores an ordered list of palette item ids (newest first) under the app preference
 * namespace so backups include it. Pure with respect to the passed storage object.
 */

export const PALETTE_RECENTS_KEY = 'siralim-atlas.command.recents.v1';
export const PALETTE_RECENTS_LIMIT = 8;

export interface PaletteHistoryStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStorage(): PaletteHistoryStorage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Parse a persisted recents value into a clean, de-duplicated, capped id list. */
export function parseRecentIds(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: string[] = [];
    for (const value of parsed) {
      if (typeof value !== 'string') continue;
      const id = value.trim();
      if (!id || out.includes(id)) continue;
      out.push(id);
      if (out.length >= PALETTE_RECENTS_LIMIT) break;
    }
    return out;
  } catch {
    return [];
  }
}

/** Move `id` to the front of the history and cap the list length. */
export function pushRecentId(
  ids: readonly string[],
  id: string,
  limit: number = PALETTE_RECENTS_LIMIT,
): string[] {
  const cleanLimit = Math.max(1, Math.trunc(limit));
  if (!id || !id.trim()) return ids.slice(0, cleanLimit);
  const trimmed = id.trim();
  return [trimmed, ...ids.filter((existing) => existing !== trimmed)].slice(0, cleanLimit);
}

export function loadRecentIds(storage?: PaletteHistoryStorage | null): string[] {
  const store = storage === undefined ? defaultStorage() : storage;
  if (!store) return [];
  try {
    return parseRecentIds(store.getItem(PALETTE_RECENTS_KEY));
  } catch {
    return [];
  }
}

export function saveRecentIds(ids: readonly string[], storage?: PaletteHistoryStorage | null): void {
  const store = storage === undefined ? defaultStorage() : storage;
  if (!store) return;
  try {
    store.setItem(PALETTE_RECENTS_KEY, JSON.stringify(ids.slice(0, PALETTE_RECENTS_LIMIT)));
  } catch {
    // Storage blocked/full: history is best-effort.
  }
}

/** Read, update, persist and return the new recents list. */
export function rememberRecentId(
  id: string,
  storage?: PaletteHistoryStorage | null,
  limit: number = PALETTE_RECENTS_LIMIT,
): string[] {
  const next = pushRecentId(loadRecentIds(storage), id, limit);
  saveRecentIds(next, storage);
  return next;
}

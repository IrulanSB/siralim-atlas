/* Persisted Builds/Shared preview rail state (default expanded, matching Codex/Compare rails). */

export const BUILDS_RAIL_COLLAPSED_KEY = 'siralim.atlas.builds.railCollapsed';

export function parseBuildsRailCollapsed(raw: string | null): boolean {
  return raw === '1';
}

function storage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readBuildsRailCollapsed(): boolean {
  try {
    return parseBuildsRailCollapsed(storage()?.getItem(BUILDS_RAIL_COLLAPSED_KEY) ?? null);
  } catch {
    return false;
  }
}

export function writeBuildsRailCollapsed(collapsed: boolean): void {
  try {
    storage()?.setItem(BUILDS_RAIL_COLLAPSED_KEY, collapsed ? '1' : '0');
  } catch {
    // Storage may be unavailable; collapse state still works in memory.
  }
}

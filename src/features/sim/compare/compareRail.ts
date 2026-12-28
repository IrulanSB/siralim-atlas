/* Persisted Compare details rail state (default expanded, like the Builds Inspector). */

export const COMPARE_RAIL_COLLAPSED_KEY = 'siralim.atlas.compare.railCollapsed';

export function parseCompareRailCollapsed(raw: string | null): boolean {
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

export function readCompareRailCollapsed(): boolean {
  try {
    return parseCompareRailCollapsed(storage()?.getItem(COMPARE_RAIL_COLLAPSED_KEY) ?? null);
  } catch {
    return false;
  }
}

export function writeCompareRailCollapsed(collapsed: boolean): void {
  try {
    storage()?.setItem(COMPARE_RAIL_COLLAPSED_KEY, collapsed ? '1' : '0');
  } catch {
    // Storage may be unavailable; collapse state still works in memory.
  }
}

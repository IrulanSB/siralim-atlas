/**
 * Pure keyboard-navigation helpers for listbox pickers (DockPicker + Upgrade target list).
 * Keeps the key semantics testable without a DOM.
 */

export type PickerNavKey = 'ArrowDown' | 'ArrowUp' | 'Home' | 'End' | 'PageDown' | 'PageUp';

export interface PickerNavOptions {
  /** Rows moved by PageDown / PageUp (default 10). */
  page?: number;
  /** Disabled rows are skipped (never landed on). */
  isDisabled?: (index: number) => boolean;
  /** Return the current index when the move cannot go further (default true); false returns null. */
  keepOnEdge?: boolean;
}

function enabledAt(index: number, count: number, isDisabled?: (index: number) => boolean): boolean {
  if (index < 0 || index >= count) return false;
  return !isDisabled?.(index);
}

/** Nearest enabled row scanning from `start` in `dir`, or -1 when none exists in that direction. */
export function findEnabledRow(
  start: number,
  dir: 1 | -1,
  count: number,
  isDisabled?: (index: number) => boolean,
): number {
  for (let i = start; i >= 0 && i < count; i += dir) {
    if (enabledAt(i, count, isDisabled)) return i;
  }
  return -1;
}

/**
 * Resolve a navigation key to the next cursor index.
 * Returns null when the key is not a navigation key, the list is empty, or the cursor
 * would not move (edge reached or only disabled rows ahead).
 */
export function pickerNavTarget(
  key: string,
  current: number,
  count: number,
  opts: PickerNavOptions = {},
): number | null {
  if (count <= 0) return null;
  const isDisabled = opts.isDisabled;
  const keep = opts.keepOnEdge !== false;
  const clampCurrent = Math.max(0, Math.min(count - 1, Number.isFinite(current) ? Math.trunc(current) : 0));
  const page = Math.max(1, Math.trunc(opts.page ?? 10));

  const stepEnabled = (from: number, dir: 1 | -1, steps: number): number => {
    let idx = from;
    let moved = 0;
    while (moved < steps) {
      const next = findEnabledRow(idx + dir, dir, count, isDisabled);
      if (next < 0) break;
      idx = next;
      moved += 1;
    }
    return idx;
  };

  let target: number | null = null;
  switch (key) {
    case 'ArrowDown': target = stepEnabled(clampCurrent, 1, 1); break;
    case 'ArrowUp': target = stepEnabled(clampCurrent, -1, 1); break;
    case 'PageDown': target = stepEnabled(clampCurrent, 1, page); break;
    case 'PageUp': target = stepEnabled(clampCurrent, -1, page); break;
    case 'Home': target = findEnabledRow(0, 1, count, isDisabled); break;
    case 'End': target = findEnabledRow(count - 1, -1, count, isDisabled); break;
    default: return null;
  }
  if (target < 0) return null;
  if (target === clampCurrent) return keep ? clampCurrent : null;
  return target;
}

/** Keys that belong to listbox cursor navigation (used by keydown handlers). */
export function isPickerNavKey(key: string): key is PickerNavKey {
  return key === 'ArrowDown' || key === 'ArrowUp' || key === 'Home' || key === 'End' || key === 'PageDown' || key === 'PageUp';
}

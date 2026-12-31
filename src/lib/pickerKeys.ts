/**
 * Pure keyboard-navigation helpers for listbox pickers (DockPicker + Upgrade target list).
 * Keeps the key semantics testable without a DOM.
 */
import { isContextMenuKey } from './hotkeys';

export type PickerNavKey = 'ArrowDown' | 'ArrowUp' | 'Home' | 'End' | 'PageDown' | 'PageUp';

/** Keycap labels shared by the `?` overlay and Settings ▸ Shortcuts. */
export const PICKER_NAV_KEYCAPS: Readonly<Record<PickerNavKey, string>> = {
  ArrowUp: '↑',
  ArrowDown: '↓',
  Home: 'Home',
  End: 'End',
  PageUp: 'PgUp',
  PageDown: 'PgDn',
};

/** Action keycap tokens shared with the shortcuts reference. */
export const PICKER_ACTION_KEYCAPS = {
  choose: 'Enter',
  useNext: 'Alt+Enter',
  escape: 'Esc',
  menu: ['Shift+F10', 'ContextMenu'],
} as const;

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

export interface PickerKeyInput {
  key: string;
  code?: string;
  shiftKey?: boolean;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  repeat?: boolean;
  defaultPrevented?: boolean;
  isComposing?: boolean;
  /** Event target is the picker search input. */
  onSearch: boolean;
  /** Event target is a picker row option button (.dp-row). */
  onRow: boolean;
  /** Event target is a native control that owns its own keys (select/textarea/non-search input/contenteditable). */
  nativeControl: boolean;
  /** Event target is inside any button/link/input/select/textarea. */
  interactive: boolean;
}

export type PickerKeyIntent =
  | { type: 'menu' }
  | { type: 'nav'; key: PickerNavKey; fromSearch: boolean }
  | { type: 'choose'; useNext: boolean }
  | { type: 'escape' }
  | null;

/**
 * Pure picker keydown resolver shared by the creature and generic docked picker bodies.
 * - ContextMenu / Shift+F10 opens the active row menu (from search, a row, or non-control chrome).
 * - Nav keys move the highlighted row unless a native control owns arrows; Home/End keep their
 *   caret behaviour while the search input is focused.
 * - Enter chooses the highlighted row (Alt+Enter = Use & next), including when a row button has
 *   focus; buttons/links/footer controls keep native activation and repeat never re-applies.
 * - Esc is reported for the body (peek/filters/query first); the shell closes the picker next.
 */
export function matchPickerKey(input: PickerKeyInput): PickerKeyIntent {
  if (input.defaultPrevented || input.isComposing || input.ctrlKey || input.metaKey) return null;
  if (isContextMenuKey(input)) {
    if (input.onSearch || input.onRow || !input.nativeControl) return { type: 'menu' };
    return null;
  }
  if (input.altKey && input.key !== 'Enter') return null;
  if (isPickerNavKey(input.key)) {
    if (input.nativeControl) return null;
    if ((input.key === 'Home' || input.key === 'End') && input.onSearch) return null;
    return { type: 'nav', key: input.key, fromSearch: input.onSearch };
  }
  if (input.key === 'Enter') {
    if (input.repeat) return null;
    if (input.nativeControl) return null;
    if (input.interactive && !input.onSearch && !input.onRow) return null;
    return { type: 'choose', useNext: !!input.altKey };
  }
  if (input.key === 'Escape') {
    if (input.repeat) return null;
    return { type: 'escape' };
  }
  return null;
}

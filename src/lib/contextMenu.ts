/**
 * Pure data types + keyboard navigation helpers for the shared ContextMenu component,
 * plus the geometric 2D box-grid navigation helper (tested without a DOM).
 */

export interface ContextMenuItem {
  kind: 'item';
  id: string;
  label: string;
  onSelect: () => void;
  disabled?: boolean;
  danger?: boolean;
  /** Optional rendered glyph/icon (supplied by the component caller). */
  icon?: unknown;
  /** Optional short hint shown right-aligned (e.g. a key chord). */
  shortcut?: string;
}

export interface ContextMenuSeparator {
  kind: 'separator';
  id?: string;
}

export interface ContextMenuSubmenu {
  kind: 'submenu';
  id: string;
  label: string;
  items: ContextMenuEntry[];
  disabled?: boolean;
  icon?: unknown;
}

export type ContextMenuEntry = ContextMenuItem | ContextMenuSeparator | ContextMenuSubmenu;

/** Convenience constructors keep integration call sites terse and type-safe. */
export function menuItem(
  id: string,
  label: string,
  onSelect: () => void,
  opts: Omit<ContextMenuItem, 'kind' | 'id' | 'label' | 'onSelect'> = {},
): ContextMenuItem {
  return { kind: 'item', id, label, onSelect, ...opts };
}

export function menuSubmenu(
  id: string,
  label: string,
  items: ContextMenuEntry[],
  opts: Omit<ContextMenuSubmenu, 'kind' | 'id' | 'label' | 'items'> = {},
): ContextMenuSubmenu {
  return { kind: 'submenu', id, label, items, ...opts };
}

export const menuSeparator = (id?: string): ContextMenuSeparator => ({ kind: 'separator', id });

function isSelectable(entry: ContextMenuEntry): boolean {
  return entry.kind !== 'separator' && !entry.disabled;
}

/** Indexes of entries that can receive focus (skips separators and disabled items). */
export function contextMenuEnabledIndexes(entries: readonly ContextMenuEntry[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < entries.length; i += 1) {
    if (isSelectable(entries[i])) out.push(i);
  }
  return out;
}

/** First enabled index (or -1 when every entry is disabled/separator). */
export function contextMenuFirstIndex(entries: readonly ContextMenuEntry[]): number {
  return entries.findIndex(isSelectable);
}

/** Last enabled index (or -1). */
export function contextMenuLastIndex(entries: readonly ContextMenuEntry[]): number {
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    if (isSelectable(entries[i])) return i;
  }
  return -1;
}

/**
 * Next enabled index for ArrowDown (+1) / ArrowUp (-1), skipping separators and disabled
 * items and wrapping around the ends. Returns -1 when nothing is selectable.
 */
export function contextMenuNextIndex(
  entries: readonly ContextMenuEntry[],
  current: number,
  delta: 1 | -1,
  opts: { wrap?: boolean } = {},
): number {
  const wrap = opts.wrap !== false;
  const n = entries.length;
  if (n === 0) return -1;
  const enabled = contextMenuEnabledIndexes(entries);
  if (enabled.length === 0) return -1;
  const cur = current >= 0 && current < n ? current : (delta > 0 ? -1 : n);
  if (wrap) {
    const pos = enabled.indexOf(current);
    if (pos >= 0) return enabled[(pos + delta + enabled.length) % enabled.length];
    // Not on an enabled item: find the next enabled in the direction, wrapping.
    for (let step = 1; step <= n; step += 1) {
      const idx = (((cur + delta * step) % n) + n) % n;
      if (isSelectable(entries[idx])) return idx;
    }
    return enabled[0];
  }
  for (let idx = cur + delta; idx >= 0 && idx < n; idx += delta) {
    if (isSelectable(entries[idx])) return idx;
  }
  // No wrap: stay on the current enabled entry (or nearest enabled toward the edge).
  if (current >= 0 && current < n && isSelectable(entries[current])) return current;
  return delta > 0 ? enabled[enabled.length - 1] : enabled[0];
}

/** First or last enabled index (Home / End). */
export function contextMenuEdgeIndex(entries: readonly ContextMenuEntry[], edge: 'first' | 'last'): number {
  return edge === 'first' ? contextMenuFirstIndex(entries) : contextMenuLastIndex(entries);
}

// ---------------------------------------------------------------------------
// Box-grid spatial navigation (2D arrows with sensible wrapping)
// ---------------------------------------------------------------------------

export interface BoxRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type SpatialDirection = 'left' | 'right' | 'up' | 'down';

const EPS = 2;

/**
 * Choose the neighbor box in a 2D direction from viewport-space rectangles.
 *
 * Ideal: the nearest box strictly in that direction, preferring alignment on the
 * perpendicular axis (score = primary distance + 3 × perpendicular distance).
 * When nothing lies in that direction, wrap to the opposite side (e.g. Right on the
 * rightmost box lands on the leftmost box of the same visual row; Down on the last
 * row wraps to the top row nearest in x). Returns null when no other box exists.
 */
export function spatialNeighbor(
  rects: readonly BoxRect[],
  current: number,
  dir: SpatialDirection,
): number | null {
  const n = rects.length;
  if (n <= 1 || current < 0 || current >= n) return null;
  const cur = rects[current];
  const ccx = cur.x + cur.width / 2;
  const ccy = cur.y + cur.height / 2;
  const centers = rects.map((r) => ({ cx: r.x + r.width / 2, cy: r.y + r.height / 2 }));
  const horizontal = dir === 'left' || dir === 'right';
  const sign = dir === 'right' || dir === 'down' ? 1 : -1;

  if (horizontal) {
    // Horizontal moves stay within the same visual row (vertical overlap); wrap to the
    // opposite edge of that row when the cursor is already at the row's end.
    const sameRow: number[] = [];
    for (let i = 0; i < n; i += 1) {
      if (i === current) continue;
      const a = rects[i];
      const overlap = Math.min(cur.y + cur.height, a.y + a.height) - Math.max(cur.y, a.y);
      const minHeight = Math.min(cur.height, a.height);
      if (minHeight > 0 && overlap / minHeight >= 0.4) sameRow.push(i);
    }
    if (sameRow.length === 0) return null;
    const forward = sameRow.filter((i) => (centers[i].cx - ccx) * sign > EPS);
    if (forward.length > 0) {
      // Nearest box in that direction (leftmost for Right, rightmost for Left).
      let best = forward[0];
      for (const i of forward) {
        const d = Math.abs(centers[i].cx - ccx);
        const bd = Math.abs(centers[best].cx - ccx);
        if (d < bd - 1e-9) best = i;
      }
      return best;
    }
    // Wrap: Right → leftmost box of the row; Left → rightmost box of the row.
    let best = sameRow[0];
    for (const i of sameRow) {
      const v = centers[i].cx;
      const bv = centers[best].cx;
      if (sign > 0 ? v < bv - 1e-9 : v > bv + 1e-9) best = i;
    }
    return best;
  }

  // Vertical moves: nearest box in the direction, preferring x alignment; wrap to the
  // opposite vertical side (top row for Down, bottom row for Up).
  const forward: number[] = [];
  const opposite: number[] = [];
  for (let i = 0; i < n; i += 1) {
    if (i === current) continue;
    const delta = centers[i].cy - ccy;
    if (delta * sign > EPS) forward.push(i);
    else if (delta * sign < -EPS) opposite.push(i);
  }
  const pickVertical = (candidates: number[], wrap: boolean): number | null => {
    if (candidates.length === 0) return null;
    let pool = candidates;
    if (wrap) {
      // Wrap only to the far opposite row (top row for Down, bottom row for Up).
      const extreme = sign > 0
        ? Math.min(...candidates.map((i) => centers[i].cy))
        : Math.max(...candidates.map((i) => centers[i].cy));
      pool = candidates.filter((i) => Math.abs(centers[i].cy - extreme) <= 1);
    }
    let best: number | null = null;
    let bestScore = Infinity;
    for (const i of pool) {
      const primary = (centers[i].cy - ccy) * sign;
      const perp = Math.abs(centers[i].cx - ccx);
      const score = wrap ? perp * 3 : primary + perp * 3;
      if (score < bestScore - 1e-9) {
        bestScore = score;
        best = i;
      }
    }
    return best;
  };
  const hit = pickVertical(forward, false);
  if (hit != null) return hit;
  return pickVertical(opposite, true);
}

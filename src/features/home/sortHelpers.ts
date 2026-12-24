/**
 * Pure sort helpers for the Builds / Shared library (HomePage).
 *
 * Shared-record sorting lives in communityHelpers alongside the status buckets.
 * Every sortable column has an ascending and a descending state; clicking a column
 * header toggles between the two, and the select offers both directions explicitly.
 */
import type { Build } from '../../lib/types';

export type SortDir = 'asc' | 'desc';

export function toggleSortDir(dir: SortDir): SortDir {
  return dir === 'asc' ? 'desc' : 'asc';
}

export type SavedSortColumn = 'name' | 'spec' | 'party' | 'updated';

export type SavedSort =
  | 'updated'
  | 'updated-asc'
  | 'name-asc'
  | 'name-desc'
  | 'spec-asc'
  | 'spec-desc'
  | 'party-desc'
  | 'party-asc';

export interface SavedSortOption {
  id: SavedSort;
  label: string;
  column: SavedSortColumn;
  dir: SortDir;
}

export const SAVED_SORT_OPTIONS: readonly SavedSortOption[] = [
  { id: 'updated', label: 'Updated ↓ (newest)', column: 'updated', dir: 'desc' },
  { id: 'updated-asc', label: 'Updated ↑ (oldest)', column: 'updated', dir: 'asc' },
  { id: 'name-asc', label: 'Name ↑ (A–Z)', column: 'name', dir: 'asc' },
  { id: 'name-desc', label: 'Name ↓ (Z–A)', column: 'name', dir: 'desc' },
  { id: 'spec-asc', label: 'Spec ↑ (A–Z)', column: 'spec', dir: 'asc' },
  { id: 'spec-desc', label: 'Spec ↓ (Z–A)', column: 'spec', dir: 'desc' },
  { id: 'party-desc', label: 'Party ↓ (most creatures)', column: 'party', dir: 'desc' },
  { id: 'party-asc', label: 'Party ↑ (fewest creatures)', column: 'party', dir: 'asc' },
];

const SAVED_SORT_STATE: Record<SavedSort, { column: SavedSortColumn; dir: SortDir }> = {
  updated: { column: 'updated', dir: 'desc' },
  'updated-asc': { column: 'updated', dir: 'asc' },
  'name-asc': { column: 'name', dir: 'asc' },
  'name-desc': { column: 'name', dir: 'desc' },
  'spec-asc': { column: 'spec', dir: 'asc' },
  'spec-desc': { column: 'spec', dir: 'desc' },
  'party-desc': { column: 'party', dir: 'desc' },
  'party-asc': { column: 'party', dir: 'asc' },
};

export function savedSortState(sort: SavedSort): { column: SavedSortColumn; dir: SortDir } {
  return SAVED_SORT_STATE[sort] ?? SAVED_SORT_STATE.updated;
}

/** First-click default: text columns A–Z; party/updated newest or biggest first. */
const SAVED_DEFAULT_DIR: Record<SavedSortColumn, SortDir> = {
  name: 'asc',
  spec: 'asc',
  party: 'desc',
  updated: 'desc',
};

const SAVED_SORT_BY_COLUMN: Record<SavedSortColumn, [SavedSort, SavedSort]> = {
  name: ['name-asc', 'name-desc'],
  spec: ['spec-asc', 'spec-desc'],
  party: ['party-desc', 'party-asc'],
  updated: ['updated', 'updated-asc'],
};

export function nextSavedSort(column: SavedSortColumn, current: SavedSort): SavedSort {
  const state = savedSortState(current);
  const [defaultId, altId] = SAVED_SORT_BY_COLUMN[column];
  if (state.column === column) {
    const nextDir = toggleSortDir(state.dir);
    return nextDir === SAVED_DEFAULT_DIR[column] ? defaultId : altId;
  }
  return defaultId;
}

export function savedSortLabel(sort: SavedSort): string {
  return SAVED_SORT_OPTIONS.find((option) => option.id === sort)?.label ?? 'Updated ↓ (newest)';
}

export interface SavedSortContext {
  specNameOf: (build: Build) => string;
  partyCountOf: (build: Build) => number;
}

function compareText(a: string, b: string): number {
  return a.localeCompare(b, 'en', { sensitivity: 'base', numeric: true });
}

/** Stable bidirectional sort for saved builds. Ties keep the previous newest-first order, then name. */
export function sortSavedBuilds(
  builds: readonly Build[],
  sort: SavedSort,
  ctx: SavedSortContext,
): Build[] {
  const { column, dir } = savedSortState(sort);
  const indexed = builds.map((build, index) => ({ build, index }));
  indexed.sort((a, b) => {
    let primary = 0;
    if (column === 'name') primary = compareText(a.build.name, b.build.name);
    else if (column === 'spec') primary = compareText(ctx.specNameOf(a.build), ctx.specNameOf(b.build));
    else if (column === 'party') primary = ctx.partyCountOf(a.build) - ctx.partyCountOf(b.build);
    else primary = (a.build.updatedAt || '').localeCompare(b.build.updatedAt || '');
    if (primary !== 0) return dir === 'desc' ? -primary : primary;
    const tie = compareText(a.build.name, b.build.name)
      || (b.build.updatedAt || '').localeCompare(a.build.updatedAt || '')
      || (a.index - b.index);
    return tie;
  });
  return indexed.map((entry) => entry.build);
}

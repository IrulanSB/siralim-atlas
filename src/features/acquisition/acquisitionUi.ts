/**
 * Per-build local UI state for the unified Acquisition page (never ticks — ticks live
 * on the build in `Build.acquisitionDone`). Remembers state/category/source filters per
 * build; legacy `hideDone` normalizes to the Missing state filter.
 */
import { ACQUISITION_CATEGORIES, acquisitionTaskSource, type AcquisitionTask } from '../../lib/acquisition';

export interface AcquisitionUiStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export type AcquisitionStateFilter = 'all' | 'missing' | 'done' | 'unknown';
export type AcquisitionSourceFilter = 'all' | 'game' | 'wiki' | 'both' | 'unknown';

export interface AcquisitionUiState {
  state: AcquisitionStateFilter;
  category: 'all' | (typeof ACQUISITION_CATEGORIES)[number];
  source: AcquisitionSourceFilter;
}

export const ACQUISITION_UI_VERSION = 1;

export const ACQUISITION_STATE_FILTERS: readonly { id: AcquisitionStateFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'missing', label: 'Missing' },
  { id: 'done', label: 'Done' },
  { id: 'unknown', label: 'Unknown' },
];

export const ACQUISITION_SOURCE_FILTERS: readonly { id: AcquisitionSourceFilter; label: string }[] = [
  { id: 'all', label: 'Any source' },
  { id: 'game', label: 'Game' },
  { id: 'wiki', label: 'Wiki' },
  { id: 'both', label: 'Game + Wiki' },
  { id: 'unknown', label: 'Unknown' },
];

export function acquisitionSourceFilterKey(label: ReturnType<typeof acquisitionTaskSource>['label']): Exclude<AcquisitionSourceFilter, 'all'> {
  if (label === 'Game') return 'game';
  if (label === 'Wiki') return 'wiki';
  if (label === 'Game + Wiki') return 'both';
  return 'unknown';
}

/** State/category/source/search filtering over the phase-first task list. */
export function filterAcquisitionTasks<T extends AcquisitionTask>(
  tasks: readonly T[],
  done: readonly string[] | null | undefined,
  ui: AcquisitionUiState,
  search = '',
): T[] {
  const doneSet = new Set(Array.isArray(done) ? done : []);
  const tokens = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return tasks.filter((task) => {
    const checked = doneSet.has(task.id);
    const info = acquisitionTaskSource(task);
    if (ui.state === 'missing' && checked) return false;
    if (ui.state === 'done' && !checked) return false;
    if (ui.state === 'unknown' && info.label !== 'Unknown') return false;
    if (ui.category !== 'all' && task.category !== ui.category) return false;
    if (ui.source !== 'all' && acquisitionSourceFilterKey(info.label) !== ui.source) return false;
    if (tokens.length > 0 && !tokens.every((token) => task.searchText.includes(token))) return false;
    return true;
  });
}

export function acquisitionUiKey(buildId: string): string {
  return `atlas.acquisition.ui.${encodeURIComponent(buildId)}.v1`;
}

export function defaultAcquisitionUiState(): AcquisitionUiState {
  return { state: 'all', category: 'all', source: 'all' };
}

export function defaultAcquisitionUiStorage(): AcquisitionUiStorage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    // Storage can be blocked (private mode / sandboxed iframe); keep UI state in memory.
  }
  return null;
}

function isCategory(value: unknown): value is AcquisitionUiState['category'] {
  return typeof value === 'string'
    && (value === 'all' || (ACQUISITION_CATEGORIES as readonly string[]).includes(value));
}

function isStateFilter(value: unknown): value is AcquisitionStateFilter {
  return typeof value === 'string'
    && ACQUISITION_STATE_FILTERS.some((filter) => filter.id === value);
}

function isSourceFilter(value: unknown): value is AcquisitionSourceFilter {
  return typeof value === 'string'
    && ACQUISITION_SOURCE_FILTERS.some((filter) => filter.id === value);
}

export function normalizeAcquisitionUiState(raw: unknown): AcquisitionUiState {
  const base = defaultAcquisitionUiState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const src = raw as Record<string, unknown>;
  const state = isStateFilter(src.state)
    ? src.state
    : src.hideDone === true ? 'missing' : base.state;
  return {
    state,
    category: isCategory(src.category) ? src.category : base.category,
    source: isSourceFilter(src.source) ? src.source : base.source,
  };
}

export function readAcquisitionUiState(
  buildId: string,
  storage: AcquisitionUiStorage | null = defaultAcquisitionUiStorage(),
): AcquisitionUiState {
  if (!storage) return defaultAcquisitionUiState();
  try {
    const raw = storage.getItem(acquisitionUiKey(buildId));
    if (!raw) return defaultAcquisitionUiState();
    return normalizeAcquisitionUiState(JSON.parse(raw));
  } catch {
    return defaultAcquisitionUiState();
  }
}

export function writeAcquisitionUiState(
  buildId: string,
  state: AcquisitionUiState,
  storage: AcquisitionUiStorage | null = defaultAcquisitionUiStorage(),
): void {
  if (!storage) return;
  try {
    const clean = normalizeAcquisitionUiState(state);
    storage.setItem(acquisitionUiKey(buildId), JSON.stringify({ version: ACQUISITION_UI_VERSION, ...clean }));
  } catch {
    // Ignore quota / disabled storage so filters keep working in memory.
  }
}

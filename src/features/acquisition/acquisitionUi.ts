/**
 * Per-build local UI state for the unified Acquisition page (never ticks — ticks live
 * on the build in `Build.acquisitionDone`). Remembers state/category/source filters,
 * view (Farm board default / Route command), stage + farm-route filters, sort and
 * explicit phase collapse choices per build; legacy `hideDone` normalizes to Missing.
 */
import { ACQUISITION_CATEGORIES, acquisitionTaskSource, type AcquisitionTask } from '../../lib/acquisition';
import { GUIDE_PHASES, type GuidePhaseId } from '../../lib/guide';
import {
  ACQUISITION_ROUTE_IDS,
  acquisitionRouteIdForTask,
  isAcquisitionPhaseId,
  type AcquisitionRouteId,
  type AcquisitionSort,
} from '../../lib/acquisitionRoutes';

export interface AcquisitionUiStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export type AcquisitionStateFilter = 'all' | 'missing' | 'done' | 'unknown';
export type AcquisitionSourceFilter = 'all' | 'game' | 'wiki' | 'both' | 'unknown';
export type AcquisitionView = 'farm' | 'route';

export type AcquisitionPhaseCollapsed = Partial<Record<GuidePhaseId, boolean>>;

export interface AcquisitionUiState {
  state: AcquisitionStateFilter;
  category: 'all' | (typeof ACQUISITION_CATEGORIES)[number];
  source: AcquisitionSourceFilter;
  /** Farm board (default, source-first) or Route command (phase-first checklist). */
  view: AcquisitionView;
  /** Farm board / Route stage filter (`all` or one route phase). */
  stage: 'all' | GuidePhaseId;
  /** Where-to-find farm-route filter (`all` or one source-first bucket). */
  route: 'all' | AcquisitionRouteId;
  /** Within-phase display sort; route order stays canonical for Next up + bulk. */
  sort: AcquisitionSort;
  /** Explicit collapse toggles; missing phases use the default (complete/non-active collapsed). */
  phaseCollapsed: AcquisitionPhaseCollapsed;
}

export const ACQUISITION_UI_VERSION = 1;

export const ACQUISITION_STATE_FILTERS: readonly { id: AcquisitionStateFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'missing', label: 'Missing' },
  { id: 'done', label: 'Done' },
  { id: 'unknown', label: 'No source' },
];

export const ACQUISITION_SOURCE_FILTERS: readonly { id: AcquisitionSourceFilter; label: string }[] = [
  { id: 'all', label: 'Any source' },
  { id: 'game', label: 'Game' },
  { id: 'wiki', label: 'Wiki' },
  { id: 'both', label: 'Game + Wiki' },
  { id: 'unknown', label: 'No source' },
];

export const ACQUISITION_VIEWS: readonly { id: AcquisitionView; label: string }[] = [
  { id: 'farm', label: 'Farm board' },
  { id: 'route', label: 'Route command' },
];

export const ACQUISITION_SORT_VALUES: readonly AcquisitionSort[] = ['route', 'gate', 'source'];

export function acquisitionSourceFilterKey(label: ReturnType<typeof acquisitionTaskSource>['label']): Exclude<AcquisitionSourceFilter, 'all'> {
  if (label === 'Game') return 'game';
  if (label === 'Wiki') return 'wiki';
  if (label === 'Game + Wiki') return 'both';
  return 'unknown';
}

/** State/category/source/stage/farm-route/search filtering shared by both views. */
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
    if (ui.stage !== 'all' && task.phase !== ui.stage) return false;
    if (ui.route !== 'all' && acquisitionRouteIdForTask(task) !== ui.route) return false;
    if (tokens.length > 0 && !tokens.every((token) => task.searchText.includes(token))) return false;
    return true;
  });
}

export function acquisitionUiKey(buildId: string): string {
  return `atlas.acquisition.ui.${encodeURIComponent(buildId)}.v1`;
}

export function defaultAcquisitionUiState(): AcquisitionUiState {
  return {
    state: 'all',
    category: 'all',
    source: 'all',
    view: 'farm',
    stage: 'all',
    route: 'all',
    sort: 'route',
    phaseCollapsed: {},
  };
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

function isView(value: unknown): value is AcquisitionView {
  return value === 'farm' || value === 'route';
}

function isStage(value: unknown): value is 'all' | GuidePhaseId {
  return value === 'all' || isAcquisitionPhaseId(value);
}

function isRouteFilter(value: unknown): value is 'all' | AcquisitionRouteId {
  return value === 'all' || (typeof value === 'string' && (ACQUISITION_ROUTE_IDS as readonly string[]).includes(value));
}

function isSort(value: unknown): value is AcquisitionSort {
  return value === 'route' || value === 'gate' || value === 'source';
}

function normalizePhaseCollapsed(raw: unknown): AcquisitionPhaseCollapsed {
  const out: AcquisitionPhaseCollapsed = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const phase of GUIDE_PHASES) {
    const value = (raw as Record<string, unknown>)[phase.id];
    if (typeof value === 'boolean') out[phase.id] = value;
  }
  return out;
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
    view: isView(src.view) ? src.view : base.view,
    stage: isStage(src.stage) ? src.stage : base.stage,
    route: isRouteFilter(src.route) ? src.route : base.route,
    sort: isSort(src.sort) ? src.sort : base.sort,
    phaseCollapsed: normalizePhaseCollapsed(src.phaseCollapsed),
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

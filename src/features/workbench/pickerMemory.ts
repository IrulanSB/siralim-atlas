import { DEFAULT_CREATURE_FILTERS } from '../../lib/pickerUtils';
import type { CreatureFilterState, CreatureSortId } from '../../lib/pickerUtils';

/**
 * Per-build picker memory: the last creature query, filters and sort are restored in the
 * same session and after reloads. Because the key includes the build id, a new build starts clean.
 */
export interface CreaturePickerMemory {
  query: string;
  filters: CreatureFilterState;
  sortId: CreatureSortId;
  recentQueries: string[];
}

const PREFIX = 'siralim.atlas.picker.memory.v1';
export const RECENT_QUERY_LIMIT = 4;

function storageAvailable(kind: 'local' | 'session'): Storage | null {
  try {
    if (typeof window === 'undefined') return null;
    const store = kind === 'local' ? window.localStorage : window.sessionStorage;
    return store ?? null;
  } catch {
    return null;
  }
}

export function pickerMemoryKey(buildId: string, kind: string): string {
  return `${PREFIX}.${buildId}.${kind}`;
}

export function emptyCreaturePickerMemory(): CreaturePickerMemory {
  return {
    query: '',
    filters: { ...DEFAULT_CREATURE_FILTERS },
    sortId: 'auto',
    recentQueries: [],
  };
}

const SORT_IDS: readonly CreatureSortId[] = [
  'auto', 'name-asc', 'total-desc', 'hp-desc', 'attack-desc', 'intelligence-desc',
  'defense-desc', 'speed-desc', 'realm-asc', 'realm-desc', 'trait-asc',
];

const USAGE_FILTERS: readonly string[] = [
  'all', 'in-party', 'not-in-party', 'unused-in-party', 'unused-as-partner', 'not-in-roster',
];

/** Keep only known filter keys with string values, falling back to defaults. */
export function sanitizeCreatureFilters(raw: unknown): CreatureFilterState {
  const out: CreatureFilterState = { ...DEFAULT_CREATURE_FILTERS };
  if (!raw || typeof raw !== 'object') return out;
  const record = raw as Record<string, unknown>;
  for (const key of Object.keys(DEFAULT_CREATURE_FILTERS) as (keyof CreatureFilterState)[]) {
    const value = record[key];
    if (typeof value === 'string') {
      // Only the usage filter has a closed enum; invalid values fall back to 'all'.
      if (key === 'usage' && !USAGE_FILTERS.includes(value)) {
        out.usage = 'all';
      } else {
        (out as unknown as Record<string, string>)[key] = value;
      }
    }
  }
  return out;
}

export function sanitizeRecentQueries(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'string') continue;
    const q = entry.trim();
    if (!q) continue;
    const key = q.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(q);
    if (out.length >= RECENT_QUERY_LIMIT) break;
  }
  return out;
}

export function sanitizeCreaturePickerMemory(raw: unknown): CreaturePickerMemory {
  const base = emptyCreaturePickerMemory();
  if (!raw || typeof raw !== 'object') return base;
  const record = raw as Record<string, unknown>;
  return {
    query: typeof record.query === 'string' ? record.query : '',
    filters: sanitizeCreatureFilters(record.filters),
    sortId: SORT_IDS.includes(record.sortId as CreatureSortId) ? record.sortId as CreatureSortId : 'auto',
    recentQueries: sanitizeRecentQueries(record.recentQueries),
  };
}

export function loadCreaturePickerMemory(buildId: string | null | undefined, kind: string): CreaturePickerMemory {
  if (!buildId) return emptyCreaturePickerMemory();
  const key = pickerMemoryKey(buildId, kind);
  for (const kindOfStore of ['local', 'session'] as const) {
    const store = storageAvailable(kindOfStore);
    if (!store) continue;
    try {
      const raw = store.getItem(key);
      if (!raw) continue;
      return sanitizeCreaturePickerMemory(JSON.parse(raw));
    } catch {
      // Ignore malformed or blocked storage and fall back to clean defaults.
    }
  }
  return emptyCreaturePickerMemory();
}

export function saveCreaturePickerMemory(
  buildId: string | null | undefined,
  kind: string,
  memory: CreaturePickerMemory,
): void {
  if (!buildId) return;
  const key = pickerMemoryKey(buildId, kind);
  const clean = sanitizeCreaturePickerMemory(memory);
  let serialized: string;
  try {
    serialized = JSON.stringify(clean);
  } catch {
    return;
  }
  for (const kindOfStore of ['local', 'session'] as const) {
    const store = storageAvailable(kindOfStore);
    if (!store) continue;
    try {
      store.setItem(key, serialized);
    } catch {
      // Storage may be full or blocked; memory is a convenience only.
    }
  }
}

/** Push a query into the recent-search list (most recent first, deduped, max 4). */
export function rememberSearchQuery(query: string, existing: readonly string[]): string[] {
  const q = query.trim();
  if (!q) return sanitizeRecentQueries(existing);
  const key = q.toLowerCase();
  const rest = sanitizeRecentQueries(existing).filter((entry) => entry.toLowerCase() !== key);
  return [q, ...rest].slice(0, RECENT_QUERY_LIMIT);
}

export function clearCreaturePickerMemory(buildId: string | null | undefined, kind: string): void {
  if (!buildId) return;
  const key = pickerMemoryKey(buildId, kind);
  for (const kindOfStore of ['local', 'session'] as const) {
    const store = storageAvailable(kindOfStore);
    if (!store) continue;
    try {
      store.removeItem(key);
    } catch {
      // ignore
    }
  }
}

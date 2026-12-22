/**
 * Storage breakdown and per-group data clearing for Settings → Data tools.
 * Pure relative to the passed localStorage/sessionStorage objects.
 */
import {
  APP_STORAGE_KEYS, BUILDS_STORAGE_KEY, clearLocalKeys, isAppPrefKey, listStorageKeys,
  type BackupStorage,
} from '../../lib/backup';
import {
  ADVISOR_DISMISSED_PREFIX, ADVISOR_PREFS_KEY, COMPARE_DEFAULT_PICKS_KEY, COMPARE_DEFAULT_SET_KEY,
  COMPARE_DEFAULTS_KEY, COMPARE_PICKS_PREFIX, COMPARE_SET_PREFIX, FAVORITES_KEY, LEGACY_SIM_OPTIONS_KEY,
  OPTIMIZE_CONFIG_GLOBAL_KEY, OPTIMIZE_PRESETS_KEY, PLAYBOOK_BUILD_PREFIX, PLAYBOOK_CONFIG_BUILD_PREFIX,
  PLAYBOOK_CONFIG_GLOBAL_KEY, PLAYBOOK_DEFAULTS_KEY, PLAYBOOK_PROGRESS_PREFIX, PLAYBOOK_SNAPSHOT_PREFIX,
  RECENTS_KEY, REPLAY_SPEED_STORAGE_KEY, SIM_OPTIONS_KEY, clearCompareSavedPicksAndSets,
} from './settingsDefaults';
import { OPTIMIZE_CONFIG_BUILD_PREFIX, OPTIMIZE_RESULT_BUILD_PREFIX, OPTIMIZE_RESULT_GLOBAL_KEY } from '../../lib/optimizeStore';

const PICKER_RECENTS_PREFIX = 'siralim.atlas.picker.recents.';

/* --------------------------------------------------------------------------
   Storage breakdown
   -------------------------------------------------------------------------- */

export type StorageBreakdownGroupId =
  | 'builds' | 'sim' | 'optimizer' | 'playbook' | 'advisor' | 'compare'
  | 'codex' | 'picker' | 'submissions' | 'other';

export interface StorageBreakdownRow {
  id: StorageBreakdownGroupId;
  label: string;
  description: string;
  keys: string[];
  count: number;
  bytes: number;
}

export interface StorageBreakdown {
  rows: StorageBreakdownRow[];
  totalKeys: number;
  totalBytes: number;
  prefCount: number;
  buildCount: number;
}

const BREAKDOWN_DEFS: readonly { id: StorageBreakdownGroupId; label: string; description: string }[] = [
  { id: 'builds', label: 'Saved builds', description: 'Local build library exported in backups.' },
  { id: 'sim', label: 'Sim & replay', description: 'Simulator defaults + replay speed.' },
  { id: 'optimizer', label: 'Optimizer', description: 'Global/per-build configs, results, pins and presets.' },
  { id: 'playbook', label: 'Playbook', description: 'Global/per-build configs, check-offs and overrides.' },
  { id: 'advisor', label: 'Advisor', description: 'Filter prefs and per-build dismissals.' },
  { id: 'compare', label: 'Compare defaults', description: 'Default base settings, saved picks and scenario set.' },
  { id: 'codex', label: 'Codex favorites & recents', description: 'Starred entries and recently viewed pages.' },
  { id: 'picker', label: 'Picker recents', description: 'Recently picked items per picker.' },
  { id: 'submissions', label: 'Submissions', description: 'Local submission drafts and receipts.' },
  { id: 'other', label: 'Other preferences', description: 'Home view, upgrade targets and other app prefs.' },
];

function classifyStorageKey(key: string): StorageBreakdownGroupId | null {
  if (key === BUILDS_STORAGE_KEY) return 'builds';
  if (key === SIM_OPTIONS_KEY || key === LEGACY_SIM_OPTIONS_KEY || key === REPLAY_SPEED_STORAGE_KEY) return 'sim';
  if (
    key === OPTIMIZE_CONFIG_GLOBAL_KEY || key === OPTIMIZE_PRESETS_KEY || key === OPTIMIZE_RESULT_GLOBAL_KEY
    || key.startsWith(OPTIMIZE_CONFIG_BUILD_PREFIX) || key.startsWith(OPTIMIZE_RESULT_BUILD_PREFIX)
  ) return 'optimizer';
  if (
    key === PLAYBOOK_DEFAULTS_KEY || key === PLAYBOOK_CONFIG_GLOBAL_KEY
    || key.startsWith(PLAYBOOK_BUILD_PREFIX) || key.startsWith(PLAYBOOK_CONFIG_BUILD_PREFIX) || key.startsWith(PLAYBOOK_PROGRESS_PREFIX)
  ) return 'playbook';
  if (key === ADVISOR_PREFS_KEY || key.startsWith(ADVISOR_DISMISSED_PREFIX)) return 'advisor';
  if (key === COMPARE_DEFAULTS_KEY || key === COMPARE_DEFAULT_PICKS_KEY || key === COMPARE_DEFAULT_SET_KEY) return 'compare';
  if (key === FAVORITES_KEY || key === RECENTS_KEY) return 'codex';
  if (key.startsWith(PICKER_RECENTS_PREFIX)) return 'picker';
  if (key === APP_STORAGE_KEYS.submissions || key === APP_STORAGE_KEYS.submitDraft) return 'submissions';
  if (isAppPrefKey(key)) return 'other';
  return null;
}

function safeGet(storage: BackupStorage, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function parseBuildCount(raw: string | null): number {
  if (!raw) return 0;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.length : 0;
  } catch {
    return 0;
  }
}

/** Count keys + estimated bytes for every local app-data group. */
export function readStorageBreakdown(storage: BackupStorage | null | undefined): StorageBreakdown {
  const buckets = new Map<StorageBreakdownGroupId, { keys: string[]; bytes: number }>();
  for (const def of BREAKDOWN_DEFS) buckets.set(def.id, { keys: [], bytes: 0 });
  let buildCount = 0;
  let prefCount = 0;
  if (storage) {
    let keys: string[] = [];
    try { keys = listStorageKeys(storage); } catch { keys = []; }
    for (const key of keys) {
      const group = classifyStorageKey(key);
      if (!group) continue;
      const value = safeGet(storage, key);
      const bytes = (key.length + (value?.length ?? 0)) * 2;
      const bucket = buckets.get(group)!;
      bucket.keys.push(key);
      bucket.bytes += bytes;
      if (key === BUILDS_STORAGE_KEY) buildCount = parseBuildCount(value);
      else if (isAppPrefKey(key)) prefCount += 1;
    }
  }
  const rows: StorageBreakdownRow[] = BREAKDOWN_DEFS.map((def) => {
    const bucket = buckets.get(def.id)!;
    return {
      id: def.id,
      label: def.label,
      description: def.description,
      keys: bucket.keys.sort(),
      count: bucket.keys.length,
      bytes: bucket.bytes,
    };
  });
  const totalKeys = rows.reduce((n, r) => n + r.count, 0);
  const totalBytes = rows.reduce((n, r) => n + r.bytes, 0);
  return { rows, totalKeys, totalBytes, prefCount, buildCount };
}

/* --------------------------------------------------------------------------
   Clearable data groups
   -------------------------------------------------------------------------- */

export type DataToolGroupId = 'codex' | 'picker' | 'optimizer' | 'playbook' | 'advisor' | 'compare' | 'submissions';

export interface DataToolGroupDef {
  id: DataToolGroupId;
  label: string;
  description: string;
  localKeys: readonly string[];
  localPrefixes: readonly string[];
  sessionPrefixes: readonly string[];
}

export const DATA_TOOL_GROUPS: readonly DataToolGroupDef[] = [
  {
    id: 'codex',
    label: 'Codex favorites & recents',
    description: 'Starred Codex entries and recently viewed pages.',
    localKeys: [FAVORITES_KEY, RECENTS_KEY],
    localPrefixes: [],
    sessionPrefixes: [],
  },
  {
    id: 'picker',
    label: 'Picker recents',
    description: 'Recently picked creatures, spells, traits and other picker items.',
    localKeys: [],
    localPrefixes: [PICKER_RECENTS_PREFIX],
    sessionPrefixes: [],
  },
  {
    id: 'optimizer',
    label: 'Optimizer presets, config & results',
    description: 'Named presets, global and per-build configs, saved results and pins.',
    localKeys: [OPTIMIZE_PRESETS_KEY, OPTIMIZE_CONFIG_GLOBAL_KEY, OPTIMIZE_RESULT_GLOBAL_KEY],
    localPrefixes: [OPTIMIZE_CONFIG_BUILD_PREFIX, OPTIMIZE_RESULT_BUILD_PREFIX],
    sessionPrefixes: [],
  },
  {
    id: 'playbook',
    label: 'Playbook progress, defaults & overrides',
    description: 'Check-offs, global defaults and per-build sheet config overrides.',
    localKeys: [PLAYBOOK_DEFAULTS_KEY, PLAYBOOK_CONFIG_GLOBAL_KEY],
    localPrefixes: [PLAYBOOK_BUILD_PREFIX, PLAYBOOK_CONFIG_BUILD_PREFIX, PLAYBOOK_PROGRESS_PREFIX],
    sessionPrefixes: [PLAYBOOK_SNAPSHOT_PREFIX],
  },
  {
    id: 'advisor',
    label: 'Advisor dismissals & prefs',
    description: 'Global Advisor filter prefs and dismissed advice per build.',
    localKeys: [ADVISOR_PREFS_KEY],
    localPrefixes: [ADVISOR_DISMISSED_PREFIX],
    sessionPrefixes: [],
  },
  {
    id: 'compare',
    label: 'Compare saved picks & sets',
    description: 'Session picks/scenario sets plus saved default picks/scenario set (base settings stay).',
    localKeys: [COMPARE_DEFAULT_PICKS_KEY, COMPARE_DEFAULT_SET_KEY],
    localPrefixes: [],
    sessionPrefixes: [COMPARE_PICKS_PREFIX, COMPARE_SET_PREFIX],
  },
  {
    id: 'submissions',
    label: 'Submission drafts & receipts',
    description: 'Locally stored Submit drafts and accepted submission receipts.',
    localKeys: [APP_STORAGE_KEYS.submissions, APP_STORAGE_KEYS.submitDraft],
    localPrefixes: [],
    sessionPrefixes: [],
  },
];

export interface DataToolGroupStats {
  count: number;
  bytes: number;
  keys: string[];
}

function matchesFilter(key: string, keys: readonly string[], prefixes: readonly string[]): boolean {
  return keys.includes(key) || prefixes.some((prefix) => prefix.length > 0 && key.startsWith(prefix));
}

function collectStorageMatches(
  storage: BackupStorage | null,
  keys: readonly string[],
  prefixes: readonly string[],
): { keys: string[]; bytes: number } {
  if (!storage) return { keys: [], bytes: 0 };
  const matched: string[] = [];
  let bytes = 0;
  for (const key of listStorageKeys(storage)) {
    if (!matchesFilter(key, keys, prefixes)) continue;
    const value = safeGet(storage, key);
    matched.push(key);
    bytes += (key.length + (value?.length ?? 0)) * 2;
  }
  return { keys: matched.sort(), bytes };
}

/** Count keys + estimated bytes currently stored for one clearable group (local + session). */
export function readDataToolGroupStats(
  id: DataToolGroupId,
  local: BackupStorage | null | undefined,
  session: BackupStorage | null | undefined,
): DataToolGroupStats {
  const def = DATA_TOOL_GROUPS.find((g) => g.id === id);
  if (!def) return { count: 0, bytes: 0, keys: [] };
  const localMatches = collectStorageMatches(local ?? null, def.localKeys, def.localPrefixes);
  const sessionMatches = collectStorageMatches(session ?? null, [], def.sessionPrefixes);
  const keys = [...localMatches.keys, ...sessionMatches.keys.map((k) => `session:${k}`)].sort();
  return { count: keys.length, bytes: localMatches.bytes + sessionMatches.bytes, keys };
}

/** Clear one data group. Returns the removed storage keys (sorted). */
export function clearDataToolGroup(
  id: DataToolGroupId,
  local: BackupStorage | null | undefined,
  session: BackupStorage | null | undefined,
): string[] {
  if (id === 'compare') {
    // Compare's base settings stay; only picks/sets (and the session scenario mode) are cleared.
    return clearCompareSavedPicksAndSets(local ?? null, session ?? null);
  }
  const def = DATA_TOOL_GROUPS.find((g) => g.id === id);
  if (!def) return [];
  const removed: string[] = [];
  if (local) {
    removed.push(...clearLocalKeys(local, { keys: def.localKeys, prefixes: def.localPrefixes }));
  }
  if (session && def.sessionPrefixes.length > 0) {
    removed.push(...clearLocalKeys(session, { prefixes: def.sessionPrefixes }));
  }
  return removed.sort();
}

/* --------------------------------------------------------------------------
   Runtime sprite/icon image cache (CacheStorage)
   -------------------------------------------------------------------------- */

export const SPRITE_CACHE_PREFIX = 'atlas-sprites';

export interface CacheStorageLike {
  keys(): Promise<readonly string[]>;
  delete(name: string): Promise<boolean>;
}

function defaultCacheStorage(): CacheStorageLike | null {
  try {
    if (typeof globalThis !== 'undefined' && 'caches' in globalThis) {
      return (globalThis as unknown as { caches?: CacheStorageLike }).caches ?? null;
    }
  } catch {
    // CacheStorage unavailable
  }
  return null;
}

/**
 * Delete the runtime workbox sprite cache(s) (keeps the app-shell precache intact).
 * Returns the deleted cache names, or null when CacheStorage is not available.
 */
export async function clearSpriteCaches(cacheStorage?: CacheStorageLike | null): Promise<string[] | null> {
  const store = cacheStorage === undefined ? defaultCacheStorage() : cacheStorage;
  if (!store) return null;
  let names: readonly string[] = [];
  try {
    names = await store.keys();
  } catch {
    return [];
  }
  const removed: string[] = [];
  for (const name of names) {
    if (!name.startsWith(SPRITE_CACHE_PREFIX)) continue;
    try {
      if (await store.delete(name)) removed.push(name);
    } catch {
      // ignore individual delete failures
    }
  }
  return removed.sort();
}

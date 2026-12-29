import type { StorageLike } from './playbookStore';
import type { FusionPolicy } from './sim/types';
import type { OptimizeConfig, OptimizerRequestInput, OptimizerResultV2 } from './sim/optimizerTypes';

export const OPTIMIZE_CONFIG_GLOBAL_KEY = 'atlas.optimize.config.global.v1';
export const OPTIMIZE_CONFIG_BUILD_PREFIX = 'atlas.optimize.config.build.';
export const OPTIMIZE_PRESETS_KEY = 'atlas.optimize.presets.v1';
export const OPTIMIZE_RESULT_BUILD_PREFIX = 'atlas.optimize.result.build.';
export const OPTIMIZE_RESULT_GLOBAL_KEY = 'atlas.optimize.result.global.v1';

export const MAX_OPTIMIZE_PRESETS = 40;

function defaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    // storage blocked
  }
  return null;
}

function readJson(storage: StorageLike, key: string): unknown {
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function writeJson(storage: StorageLike, key: string, value: unknown): boolean {
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function configBuildKey(buildId: string): string {
  return `${OPTIMIZE_CONFIG_BUILD_PREFIX}${buildId || 'unknown'}.v1`;
}

function resultBuildKey(buildId: string): string {
  return `${OPTIMIZE_RESULT_BUILD_PREFIX}${buildId || 'unknown'}.v1`;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function looksLikeConfig(v: unknown): v is OptimizeConfig {
  return isObject(v) && typeof v.version === 'number' && isObject(v.goals) && isObject(v.moves) && isObject(v.constraints);
}

/**
 * Load the last optimizer config for a build, falling back to the global defaults config
 * managed in Settings (`atlas.optimize.config.global.v1`). Returns null when nothing usable is stored.
 */
export function loadOptimizeConfig(buildId: string, storage: StorageLike | null = defaultStorage()): OptimizeConfig | null {
  if (!storage) return null;
  const perBuild = readJson(storage, configBuildKey(buildId));
  if (looksLikeConfig(perBuild)) return perBuild;
  const global = readJson(storage, OPTIMIZE_CONFIG_GLOBAL_KEY);
  if (looksLikeConfig(global)) return global;
  return null;
}

export interface SaveOptimizeConfigOptions {
  /** Also write the global defaults key (Settings owns this; page saves must leave it false). */
  writeGlobal?: boolean;
}

function isSaveOptimizeConfigOptions(value: unknown): value is SaveOptimizeConfigOptions {
  return !!value && typeof value === 'object' && !Array.isArray(value)
    && typeof (value as StorageLike).getItem !== 'function';
}

/**
 * Save a per-build optimizer override. Leaves the global Settings defaults untouched unless
 * `writeGlobal` is explicitly requested (kept for callers/tests that intentionally update it).
 */
export function saveOptimizeConfig(
  buildId: string,
  config: OptimizeConfig,
  storageOrOptions: StorageLike | null | SaveOptimizeConfigOptions = defaultStorage(),
  maybeOptions: SaveOptimizeConfigOptions = {},
): boolean {
  const options = isSaveOptimizeConfigOptions(storageOrOptions) ? storageOrOptions : maybeOptions;
  const storage = isSaveOptimizeConfigOptions(storageOrOptions) ? defaultStorage() : storageOrOptions;
  if (!storage) return false;
  const okBuild = writeJson(storage, configBuildKey(buildId), config);
  if (options.writeGlobal === true) {
    const okGlobal = writeJson(storage, OPTIMIZE_CONFIG_GLOBAL_KEY, config);
    return okBuild || okGlobal;
  }
  return okBuild;
}

/** Write only the global optimizer defaults key (used by Settings/callers that own global defaults). */
export function saveGlobalOptimizeConfig(config: OptimizeConfig, storage: StorageLike | null = defaultStorage()): boolean {
  if (!storage) return false;
  return writeJson(storage, OPTIMIZE_CONFIG_GLOBAL_KEY, config);
}

/** Clear a build's per-build override so it falls back to global defaults (named presets/results kept). */
export function resetOptimizeConfig(buildId: string, storage: StorageLike | null = defaultStorage()): void {
  if (!storage) return;
  try { storage.removeItem(configBuildKey(buildId)); } catch { /* ignore */ }
}

export interface OptimizePreset {
  name: string;
  config: OptimizeConfig;
  savedAt: string;
}

export function listOptimizePresets(storage: StorageLike | null = defaultStorage()): OptimizePreset[] {
  if (!storage) return [];
  const raw = readJson(storage, OPTIMIZE_PRESETS_KEY);
  if (!Array.isArray(raw)) return [];
  const out: OptimizePreset[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!isObject(item) || typeof item.name !== 'string' || !item.name.trim()) continue;
    if (!looksLikeConfig(item.config)) continue;
    const key = item.name.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      name: item.name.trim(),
      config: item.config,
      savedAt: typeof item.savedAt === 'string' ? item.savedAt : '',
    });
  }
  return out;
}

/** Save/replace a named config preset (case-insensitive name match) and return the updated list. */
export function saveOptimizePreset(
  name: string,
  config: OptimizeConfig,
  storage: StorageLike | null = defaultStorage(),
  now: string = new Date().toISOString(),
): OptimizePreset[] {
  const clean = name.trim().slice(0, 80);
  if (!clean || !storage) return listOptimizePresets(storage);
  const existing = listOptimizePresets(storage).filter((p) => p.name.toLowerCase() !== clean.toLowerCase());
  const next = [{ name: clean, config, savedAt: now }, ...existing].slice(0, MAX_OPTIMIZE_PRESETS);
  writeJson(storage, OPTIMIZE_PRESETS_KEY, next);
  return next;
}

export function deleteOptimizePreset(name: string, storage: StorageLike | null = defaultStorage()): OptimizePreset[] {
  if (!storage) return [];
  const key = name.trim().toLowerCase();
  const next = listOptimizePresets(storage).filter((p) => p.name.toLowerCase() !== key);
  writeJson(storage, OPTIMIZE_PRESETS_KEY, next);
  return next;
}

export interface PersistedOptimizeSnapshot {
  result: OptimizerResultV2;
  request: OptimizerRequestInput;
  requestKey: string;
  fusionPolicy: FusionPolicy;
  presetLabel: string;
  movesSummary: string;
  poolLabel: string;
  selectedSignature?: string | null;
}

export interface OptimizePersistedState {
  snapshot: PersistedOptimizeSnapshot | null;
  /** Candidate build signatures starred/pinned by the user. */
  pins: string[];
  savedAt?: string;
}

function normalizePersistedState(raw: unknown): OptimizePersistedState | null {
  if (!isObject(raw)) return null;
  const snapshotRaw = raw.snapshot;
  let snapshot: PersistedOptimizeSnapshot | null = null;
  if (isObject(snapshotRaw) && isObject(snapshotRaw.result) && isObject(snapshotRaw.request) && typeof snapshotRaw.requestKey === 'string') {
    snapshot = snapshotRaw as unknown as PersistedOptimizeSnapshot;
  }
  const pins = Array.isArray(raw.pins)
    ? raw.pins.filter((x): x is string => typeof x === 'string' && x.length > 0)
    : [];
  return {
    snapshot,
    pins,
    savedAt: typeof raw.savedAt === 'string' ? raw.savedAt : undefined,
  };
}

/**
 * Optimizer results/pins are SESSION-ONLY since v4.6: they live in this module-level map so
 * navigating within the SPA session still shows the result, but nothing is ever written to
 * localStorage or IndexedDB. After a reload Optimize starts with no saved result (rerun).
 * Legacy `atlas.optimize.result.*` keys are removed by startup/cleanup/clear helpers.
 */
const sessionResultStates = new Map<string, OptimizePersistedState>();

/** Test helper: clear the in-memory session result map. */
export function resetOptimizeResultSessionForTests(): void {
  sessionResultStates.clear();
}

function cloneSessionState(state: OptimizePersistedState): OptimizePersistedState {
  return {
    snapshot: state.snapshot ? { ...state.snapshot } : null,
    pins: [...state.pins],
    ...(state.savedAt ? { savedAt: state.savedAt } : {}),
  };
}

/** Load session results/pins for a build (never reads or writes browser storage). */
export function loadOptimizeResultState(buildId: string, _storage: StorageLike | null = null): OptimizePersistedState {
  const state = sessionResultStates.get(buildId);
  return state ? cloneSessionState(state) : { snapshot: null, pins: [] };
}

/** Keep results/pins for this tab session only (never persists to localStorage or IndexedDB). */
export function saveOptimizeResultState(
  buildId: string,
  state: OptimizePersistedState,
  _storage: StorageLike | null = null,
): boolean {
  const normalized = normalizePersistedState({ ...state, savedAt: new Date().toISOString() });
  if (!normalized) return false;
  sessionResultStates.set(buildId, normalized);
  return true;
}

export function clearOptimizeResultState(buildId: string, storage: StorageLike | null = defaultStorage()): void {
  sessionResultStates.delete(buildId);
  if (!storage) return;
  try { storage.removeItem(resultBuildKey(buildId)); } catch { /* ignore */ }
  try { storage.removeItem(OPTIMIZE_RESULT_GLOBAL_KEY); } catch { /* ignore */ }
}

/**
 * Clear every optimizer result/pin snapshot: the in-memory session map plus any legacy
 * global/per-build localStorage keys. Returns the number of legacy storage keys removed.
 */
export function clearAllOptimizeResultState(storage: StorageLike | null = defaultStorage()): number {
  sessionResultStates.clear();
  if (!storage) return 0;
  const keys: string[] = [];
  const maybeStorage = storage as Partial<Storage>;
  if (typeof maybeStorage.length === 'number' && typeof maybeStorage.key === 'function') {
    try {
      for (let i = 0; i < maybeStorage.length; i += 1) {
        const key = maybeStorage.key(i);
        if (key && isOptimizeResultStorageKey(key)) keys.push(key);
      }
    } catch {
      // ignore iteration failures
    }
  }
  const all = new Set<string>([OPTIMIZE_RESULT_GLOBAL_KEY, ...keys]);
  let removed = 0;
  for (const key of all) {
    try {
      if (storage.getItem(key) != null) removed += 1;
      storage.removeItem(key);
    } catch { /* ignore */ }
  }
  return removed;
}

/** True for optimizer result/pin keys (used by data-clear helpers/tests). */
export function isOptimizeResultStorageKey(key: string): boolean {
  return key === OPTIMIZE_RESULT_GLOBAL_KEY || key.startsWith(OPTIMIZE_RESULT_BUILD_PREFIX);
}

/** In-memory storage used by tests/callers without localStorage. */
export function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => (map.has(key) ? map.get(key) as string : null),
    setItem: (key: string, value: string) => { map.set(key, value); },
    removeItem: (key: string) => { map.delete(key); },
  };
}

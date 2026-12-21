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
 * Load the last optimizer config for a build, falling back to the global last config.
 * Returns null when nothing usable is stored.
 */
export function loadOptimizeConfig(buildId: string, storage: StorageLike | null = defaultStorage()): OptimizeConfig | null {
  if (!storage) return null;
  const perBuild = readJson(storage, configBuildKey(buildId));
  if (looksLikeConfig(perBuild)) return perBuild;
  const global = readJson(storage, OPTIMIZE_CONFIG_GLOBAL_KEY);
  if (looksLikeConfig(global)) return global;
  return null;
}

/** Save the last optimizer config per build AND as the global fallback. */
export function saveOptimizeConfig(buildId: string, config: OptimizeConfig, storage: StorageLike | null = defaultStorage()): boolean {
  if (!storage) return false;
  const okBuild = writeJson(storage, configBuildKey(buildId), config);
  const okGlobal = writeJson(storage, OPTIMIZE_CONFIG_GLOBAL_KEY, config);
  return okBuild || okGlobal;
}

/** Reset config persistence for a build and the global fallback (named presets/results are kept). */
export function resetOptimizeConfig(buildId: string, storage: StorageLike | null = defaultStorage()): void {
  if (!storage) return;
  try { storage.removeItem(configBuildKey(buildId)); } catch { /* ignore */ }
  try { storage.removeItem(OPTIMIZE_CONFIG_GLOBAL_KEY); } catch { /* ignore */ }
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

/** Load persisted results/pins for a build (falls back to the global last result only when it belongs to this build). */
export function loadOptimizeResultState(buildId: string, storage: StorageLike | null = defaultStorage()): OptimizePersistedState {
  if (!storage) return { snapshot: null, pins: [] };
  const perBuild = normalizePersistedState(readJson(storage, resultBuildKey(buildId)));
  if (perBuild && (perBuild.snapshot || perBuild.pins.length > 0)) return perBuild;
  const global = normalizePersistedState(readJson(storage, OPTIMIZE_RESULT_GLOBAL_KEY));
  if (global?.snapshot && global.snapshot.request?.buildId === buildId) return global;
  return perBuild ?? { snapshot: null, pins: [] };
}

/** Persist results/pins per build and update the global last-result slot. */
export function saveOptimizeResultState(
  buildId: string,
  state: OptimizePersistedState,
  storage: StorageLike | null = defaultStorage(),
): boolean {
  if (!storage) return false;
  const payload = { ...state, savedAt: new Date().toISOString() };
  const okBuild = writeJson(storage, resultBuildKey(buildId), payload);
  const okGlobal = writeJson(storage, OPTIMIZE_RESULT_GLOBAL_KEY, payload);
  return okBuild || okGlobal;
}

export function clearOptimizeResultState(buildId: string, storage: StorageLike | null = defaultStorage()): void {
  if (!storage) return;
  try { storage.removeItem(resultBuildKey(buildId)); } catch { /* ignore */ }
  try { storage.removeItem(OPTIMIZE_RESULT_GLOBAL_KEY); } catch { /* ignore */ }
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

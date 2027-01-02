import type { StorageLike } from '../../lib/playbookStore';
import type { StagePresetId } from '../../lib/types';
import { STAGE_PRESET_IDS } from '../../lib/stagePresets';
import type { OptimizerGoalWeights } from '../../lib/sim/optimizerTypes';
import { OPTIMIZER_MOVES } from '../../lib/sim/types';
import type { ReplayImportancePreset } from './numbersOnePage';

/* ==========================================================================
 * Remembered Numbers ticks — local-only per device, per build.
 *
 * Stored under `atlas.numbers.ticks.<buildId>.v1` (never in Build JSON, never
 * uploaded to cloud backup and excluded from slim backups). Holds the tick
 * state the user set on the Numbers page: Optimize goal weights (0–10),
 * "what may change" move ticks, the planning-cap stage envelope, and the
 * Upgrade action selection (scoped to its target key). Sanitized + bounded.
 * ========================================================================== */

export const NUMBERS_TICKS_PREFIX = 'atlas.numbers.ticks.';
export const NUMBERS_TICKS_VERSION = 1 as const;
export const NUMBERS_TICKS_EVENT = 'atlas:numbers-ticks';
export const NUMBERS_TICKS_MAX_SELECTION = 400;
export const NUMBERS_TICKS_MAX_ID_LENGTH = 120;

export const NUMBERS_WEIGHT_KEYS = [
  'damage', 'ttk', 'speed', 'survivability', 'worstSurvival', 'control', 'consistency', 'acquisition',
] as const satisfies readonly (keyof OptimizerGoalWeights)[];

export type NumbersWeightKey = typeof NUMBERS_WEIGHT_KEYS[number];

export interface NumbersTicksState {
  v: typeof NUMBERS_TICKS_VERSION;
  /** Optimize goal weights 0–10 (only explicitly stored keys; missing keys fall back to defaults). */
  goals?: Partial<Record<NumbersWeightKey, number>>;
  /** Optimize "What may change" move ticks (only known move ids). */
  moves?: Record<string, boolean>;
  /** Optimize planning cap (stage envelope); null = None — uncapped planning; undefined = not stored. */
  stageId?: StagePresetId | null;
  /** Upgrade explicit raw action selection (null = all actions, [] = none, list = explicit ticks). */
  upgradeSelected?: string[] | null;
  /** Upgrade target key the stored selection belongs to (stale selections for other targets are ignored). */
  upgradeTargetKey?: string | null;
  /** Remembered replay event-detail preset (`important` default; `all` shows every beat). */
  replayPreset?: ReplayImportancePreset;
  savedAt?: number;
}

function defaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    // storage blocked
  }
  return null;
}

function cleanBuildId(buildId: string): string {
  return String(buildId ?? '').trim().replace(/\s+/g, '_').slice(0, 160) || 'unknown';
}

export function numbersTicksKey(buildId: string): string {
  return `${NUMBERS_TICKS_PREFIX}${cleanBuildId(buildId)}.v1`;
}

export function isNumbersTicksStorageKey(key: string): boolean {
  return typeof key === 'string' && key.startsWith(NUMBERS_TICKS_PREFIX) && key.endsWith('.v1');
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function sanitizeWeight(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  const rounded = Math.round(value);
  return Math.max(0, Math.min(10, rounded));
}

function sanitizeStageId(value: unknown): StagePresetId | null | undefined {
  if (value === null || value === undefined) return value === null ? null : undefined;
  return typeof value === 'string' && (STAGE_PRESET_IDS as readonly string[]).includes(value)
    ? (value as StagePresetId)
    : undefined;
}

function sanitizeSelection(value: unknown): string[] | null | undefined {
  if (value === null) return null;
  if (!Array.isArray(value)) return undefined;
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const id = item.trim().slice(0, NUMBERS_TICKS_MAX_ID_LENGTH);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= NUMBERS_TICKS_MAX_SELECTION) break;
  }
  return out;
}

/** Sanitize/bound an arbitrary stored payload; returns null when nothing usable is present. */
export function sanitizeNumbersTicks(raw: unknown): NumbersTicksState | null {
  if (!isObject(raw)) return null;
  const out: NumbersTicksState = { v: NUMBERS_TICKS_VERSION };
  if (isObject(raw.goals)) {
    const goals: Partial<Record<NumbersWeightKey, number>> = {};
    for (const key of NUMBERS_WEIGHT_KEYS) {
      const value = sanitizeWeight(raw.goals[key]);
      if (value !== undefined) goals[key] = value;
    }
    if (Object.keys(goals).length > 0) out.goals = goals;
  }
  if (isObject(raw.moves)) {
    const moves: Record<string, boolean> = {};
    for (const move of OPTIMIZER_MOVES) {
      const value = raw.moves[move.id];
      if (typeof value === 'boolean') moves[move.id] = value;
    }
    if (Object.keys(moves).length > 0) out.moves = moves;
  }
  if ('stageId' in raw) {
    const stageId = sanitizeStageId(raw.stageId);
    if (stageId !== undefined) out.stageId = stageId;
  }
  if ('upgradeSelected' in raw) {
    const selected = sanitizeSelection(raw.upgradeSelected);
    if (selected !== undefined) out.upgradeSelected = selected;
  }
  if ('upgradeTargetKey' in raw) {
    if (raw.upgradeTargetKey === null) out.upgradeTargetKey = null;
    else if (typeof raw.upgradeTargetKey === 'string') out.upgradeTargetKey = raw.upgradeTargetKey.trim().slice(0, 160) || null;
  }
  if (raw.replayPreset === 'important' || raw.replayPreset === 'all') out.replayPreset = raw.replayPreset;
  if (typeof raw.savedAt === 'number' && Number.isFinite(raw.savedAt)) out.savedAt = Math.round(raw.savedAt);
  const hasData = out.goals !== undefined || out.moves !== undefined || out.stageId !== undefined
    || out.upgradeSelected !== undefined || out.replayPreset !== undefined;
  return hasData ? out : null;
}

export function loadNumbersTicks(buildId: string, storage: StorageLike | null = defaultStorage()): NumbersTicksState | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(numbersTicksKey(buildId));
    if (!raw) return null;
    return sanitizeNumbersTicks(JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
}

function dispatchTicksEvent(buildId: string, reset = false): void {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  try {
    window.dispatchEvent(new CustomEvent(NUMBERS_TICKS_EVENT, { detail: { buildId: cleanBuildId(buildId), reset } }));
  } catch {
    // CustomEvent unavailable (older test shims) — listeners just won't fire.
  }
}

/** Merge a patch onto the stored per-build ticks, sanitize/bound, and persist (local-only). */
export function saveNumbersTicks(
  buildId: string,
  patch: Partial<Omit<NumbersTicksState, 'v' | 'savedAt'>>,
  storage: StorageLike | null = defaultStorage(),
): NumbersTicksState | null {
  const existing = loadNumbersTicks(buildId, storage) ?? { v: NUMBERS_TICKS_VERSION };
  const merged: Record<string, unknown> = { ...existing, ...patch, savedAt: Date.now() };
  const clean = sanitizeNumbersTicks(merged);
  if (!clean) return null;
  clean.savedAt = Date.now();
  if (storage) {
    try {
      storage.setItem(numbersTicksKey(buildId), JSON.stringify(clean));
    } catch {
      return null;
    }
  }
  dispatchTicksEvent(buildId);
  return clean;
}

export type NumbersTicksClearableField = 'goals' | 'moves' | 'stageId' | 'upgradeSelected' | 'upgradeTargetKey' | 'replayPreset';

/** Remove specific remembered fields for one build (e.g. Optimize Reset config clears weights/moves/cap). */
export function clearNumbersTicksFields(
  buildId: string,
  fields: readonly NumbersTicksClearableField[],
  storage: StorageLike | null = defaultStorage(),
): NumbersTicksState | null {
  const existing = loadNumbersTicks(buildId, storage);
  if (!existing) return null;
  const next: Record<string, unknown> = { ...existing };
  for (const field of fields) delete next[field];
  const clean = sanitizeNumbersTicks(next);
  if (clean) clean.savedAt = Date.now();
  if (storage) {
    try {
      if (clean) storage.setItem(numbersTicksKey(buildId), JSON.stringify(clean));
      else storage.removeItem(numbersTicksKey(buildId));
    } catch {
      return null;
    }
  }
  dispatchTicksEvent(buildId);
  return clean;
}

/** Clear the remembered ticks for one build (local-only; does not touch the build or cloud). */
export function resetNumbersTicks(buildId: string, storage: StorageLike | null = defaultStorage()): void {
  if (storage) {
    try {
      storage.removeItem(numbersTicksKey(buildId));
    } catch {
      // ignore blocked storage
    }
  }
  dispatchTicksEvent(buildId, true);
}

/** True when anything is remembered for this build. */
export function hasNumbersTicks(buildId: string, storage: StorageLike | null = defaultStorage()): boolean {
  return loadNumbersTicks(buildId, storage) != null;
}

/** Count of user-set tick items currently remembered (for the subtle rail chip summary). */
export function countRememberedTicks(state: NumbersTicksState | null | undefined): number {
  if (!state) return 0;
  let count = 0;
  if (state.goals) count += Object.keys(state.goals).length;
  if (state.moves) count += Object.values(state.moves).filter(Boolean).length;
  if (state.stageId) count += 1;
  if (Array.isArray(state.upgradeSelected)) count += state.upgradeSelected.length;
  if (state.replayPreset) count += 1;
  return count;
}

export interface NumbersTicksChange {
  /** True when the stored ticks were cleared by a Reset ticks action. */
  reset: boolean;
}

/** Subscribe to remembered-tick changes for one build (same-tab saves/resets + other tabs' storage events). */
export function subscribeNumbersTicks(buildId: string, listener: (change: NumbersTicksChange) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const target = cleanBuildId(buildId);
  const onEvent = (ev: Event) => {
    const detail = (ev as CustomEvent<{ buildId?: string; reset?: boolean }>).detail;
    if (!detail || detail.buildId === target) listener({ reset: detail?.reset === true });
  };
  const onStorage = (ev: StorageEvent) => {
    if (ev.key && ev.key === numbersTicksKey(target)) listener({ reset: false });
  };
  window.addEventListener(NUMBERS_TICKS_EVENT, onEvent as EventListener);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(NUMBERS_TICKS_EVENT, onEvent as EventListener);
    window.removeEventListener('storage', onStorage);
  };
}

export function memoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => (map.has(key) ? map.get(key) as string : null),
    setItem: (key: string, value: string) => { map.set(key, value); },
    removeItem: (key: string) => { map.delete(key); },
  };
}

import type { BaselineOptions, GearMode, SimOptions, SimScenario } from './types';
import { DEFAULT_SIM_OPTIONS } from './types';
import type { StorageLike } from '../playbookStore';

export const SIM_OPTIONS_KEY = 'atlas.sim.options.v1';

function defaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    // ignore
  }
  return null;
}

function asFiniteNumber(v: unknown, fallback: number, min: number, max: number): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function normalizeSimOptions(input: unknown): SimOptions {
  const obj = (input && typeof input === 'object' ? input : {}) as Partial<SimOptions>;
  const baselineIn = (obj.baseline && typeof obj.baseline === 'object' ? obj.baseline : {}) as Partial<BaselineOptions>;
  const dummyIn = (obj.dummy && typeof obj.dummy === 'object' ? obj.dummy : {}) as Partial<SimOptions['dummy']>;
  const scenario: SimScenario = obj.scenario === 'realm' || obj.scenario === 'boss' ? obj.scenario : 'dummy';
  const gearMode: GearMode = obj.gearMode === 'max' ? 'max' : 'benchmark';
  return {
    level: Math.round(asFiniteNumber(obj.level, DEFAULT_SIM_OPTIONS.level, 1, 100000)),
    horizon: Math.round(asFiniteNumber(obj.horizon, DEFAULT_SIM_OPTIONS.horizon, 1, 20)),
    scenario,
    gearMode,
    baseline: {
      guildBonuses: !!baselineIn.guildBonuses,
      mastery: !!baselineIn.mastery,
      knowledge: !!baselineIn.knowledge,
      personality: !!baselineIn.personality,
    },
    dummy: {
      hp: dummyIn.hp == null ? null : Math.round(asFiniteNumber(dummyIn.hp, 1000, 1, 1_000_000_000)),
      defense: dummyIn.defense == null ? null : Math.round(asFiniteNumber(dummyIn.defense, 0, 0, 1_000_000_000)),
    },
  };
}

export function loadSimOptions(storage: StorageLike | null = defaultStorage()): SimOptions {
  if (!storage) return normalizeSimOptions(DEFAULT_SIM_OPTIONS);
  try {
    const raw = storage.getItem(SIM_OPTIONS_KEY);
    if (!raw) return normalizeSimOptions(DEFAULT_SIM_OPTIONS);
    return normalizeSimOptions(JSON.parse(raw));
  } catch {
    return normalizeSimOptions(DEFAULT_SIM_OPTIONS);
  }
}

export function saveSimOptions(options: SimOptions, storage: StorageLike | null = defaultStorage()): void {
  if (!storage) return;
  try { storage.setItem(SIM_OPTIONS_KEY, JSON.stringify(normalizeSimOptions(options))); } catch { /* ignore quota */ }
}

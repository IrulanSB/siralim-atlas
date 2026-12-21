import { describe, expect, it } from 'vitest';
import { loadSimOptions, normalizeSimOptions, saveSimOptions, SIM_OPTIONS_KEY } from './settings';
import { DEFAULT_SIM_OPTIONS } from './types';
import type { StorageLike } from '../playbookStore';

function fakeStorage(): StorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); },
  };
}

describe('simulator settings persistence', () => {
  it('normalizes invalid and partial options safely', () => {
    expect(normalizeSimOptions(null)).toEqual(DEFAULT_SIM_OPTIONS);
    expect(normalizeSimOptions({ level: 0, horizon: 100 })).toMatchObject({ level: 1, horizon: 20 });
    expect(normalizeSimOptions({ level: -50, horizon: -1 })).toMatchObject({ level: 1, horizon: 1 });
    expect(normalizeSimOptions({ scenario: 'nope', gearMode: 'wat' })).toMatchObject({ scenario: 'dummy', gearMode: 'benchmark' });
    const opts = normalizeSimOptions({
      level: 500, horizon: 8, scenario: 'boss', gearMode: 'max',
      baseline: { guildBonuses: true, mastery: 1, knowledge: false, personality: true },
      dummy: { hp: 50000, defense: 0 },
    });
    expect(opts).toEqual({
      level: 500, horizon: 8, scenario: 'boss', gearMode: 'max',
      baseline: { guildBonuses: true, mastery: true, knowledge: false, personality: true },
      dummy: { hp: 50000, defense: 0 },
    });
  });

  it('saves and loads options from local storage', () => {
    const storage = fakeStorage();
    expect(loadSimOptions(storage)).toEqual(DEFAULT_SIM_OPTIONS);
    const next = normalizeSimOptions({ ...DEFAULT_SIM_OPTIONS, level: 250, horizon: 7, scenario: 'realm', baseline: { ...DEFAULT_SIM_OPTIONS.baseline, personality: true } });
    saveSimOptions(next, storage);
    expect(storage.map.has(SIM_OPTIONS_KEY)).toBe(true);
    expect(loadSimOptions(storage)).toEqual(next);
  });

  it('falls back to defaults when stored JSON is corrupt or storage is missing', () => {
    const storage = fakeStorage();
    storage.map.set(SIM_OPTIONS_KEY, '{broken');
    expect(loadSimOptions(storage)).toEqual(DEFAULT_SIM_OPTIONS);
    expect(loadSimOptions(null)).toEqual(DEFAULT_SIM_OPTIONS);
    saveSimOptions(DEFAULT_SIM_OPTIONS, null);
  });
});

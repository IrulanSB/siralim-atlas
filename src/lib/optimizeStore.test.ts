import { describe, expect, it, vi } from 'vitest';
import {
  clearAllOptimizeResultState, clearOptimizeResultState, createMemoryStorage,
  deleteOptimizePreset, isOptimizeResultStorageKey, listOptimizePresets, loadOptimizeConfig,
  loadOptimizeResultState, resetOptimizeConfig, saveGlobalOptimizeConfig, saveOptimizeConfig,
  saveOptimizePreset, saveOptimizeResultState, OPTIMIZE_CONFIG_BUILD_PREFIX, OPTIMIZE_CONFIG_GLOBAL_KEY,
  OPTIMIZE_RESULT_BUILD_PREFIX, OPTIMIZE_RESULT_GLOBAL_KEY,
} from './optimizeStore';
import type { OptimizeConfig, OptimizerResultV2 } from './sim/optimizerTypes';

function cfg(tag: string): OptimizeConfig {
  return {
    version: 1,
    sim: { level: 100 + tag.length, horizon: 5, scenario: 'dummy', gearMode: 'max', baseline: { guildBonuses: false, mastery: false, knowledge: false, personality: false }, dummy: { hp: null, defense: null }, scenarioId: null, realmDepth: 1, enemyLevel: null, encounter: null },
    goals: { damage: 8, ttk: 5, survivability: 4, consistency: 3, speed: 2, acquisition: 0, control: 3 },
    preset: 'balanced',
    moves: { roster: true },
    fusionPolicy: 'prefer',
    gearPolicy: 'free',
    partnerPoolScope: 'same',
    candidateMode: 'all',
    customPoolIds: [],
    specMode: 'lock',
    allowedSpecIds: null,
    softCost: false,
    hardRdEnabled: false,
    hardRd: 240,
    maxCostEnabled: false,
    maxCost: 100000,
    constraints: {
      requiredCreatures: [tag], bannedCreatures: [], requiredTraits: [], bannedTraits: [], requiredSpells: [], bannedSpells: [],
      requiredArtifactTypes: [], bannedArtifactTypes: [], requiredRelics: [], bannedRelics: [], requiredCards: [], bannedCards: [],
      requiredGuilds: [], bannedGuilds: [], requiredPerks: [], bannedPerks: [], requiredArchetypes: [], bannedArchetypes: [], maxAcquisitionCost: null,
    },
    locks: { creature: [true, false, false, false, false, false] },
  };
}

function fakeSnapshot(buildId: string): { result: OptimizerResultV2; request: any; requestKey: string } {
  const result = {
    best: { benchmarks: { dummy: {}, enemy: {} } },
    judged: 1,
  } as unknown as OptimizerResultV2;
  return {
    result,
    request: { buildId } as any,
    requestKey: 'k',
  };
}

describe('optimizeStore', () => {
  it('saves per-build overrides without touching global defaults, and falls back to the global config', () => {
    const storage = createMemoryStorage();
    const a = cfg('buildA');
    const b = cfg('buildB');
    expect(loadOptimizeConfig('buildA', storage)).toBeNull();
    saveOptimizeConfig('buildA', a, storage);
    saveOptimizeConfig('buildB', b, storage);
    expect(loadOptimizeConfig('buildA', storage)?.constraints.requiredCreatures).toEqual(['buildA']);
    expect(loadOptimizeConfig('buildB', storage)?.constraints.requiredCreatures).toEqual(['buildB']);
    expect(storage.getItem(OPTIMIZE_CONFIG_BUILD_PREFIX + 'buildB.v1')).toBeTruthy();
    // Per-build saves never write the Settings global defaults key.
    expect(storage.getItem(OPTIMIZE_CONFIG_GLOBAL_KEY)).toBeNull();
    expect(loadOptimizeConfig('other', storage)).toBeNull();

    // Global fallback (written by Settings) is used only when no per-build override exists.
    saveGlobalOptimizeConfig(cfg('global'), storage);
    expect(loadOptimizeConfig('other', storage)?.constraints.requiredCreatures).toEqual(['global']);
    expect(loadOptimizeConfig('buildA', storage)?.constraints.requiredCreatures).toEqual(['buildA']);

    resetOptimizeConfig('buildA', storage);
    expect(loadOptimizeConfig('buildA', storage)?.constraints.requiredCreatures).toEqual(['global']);
    expect(storage.getItem(OPTIMIZE_CONFIG_GLOBAL_KEY)).toBeTruthy();
    resetOptimizeConfig('buildB', storage);
    expect(storage.getItem(OPTIMIZE_CONFIG_BUILD_PREFIX + 'buildB.v1')).toBeNull();
    // Explicit writeGlobal option remains available for intentional global writes.
    saveOptimizeConfig('buildC', cfg('buildC'), storage, { writeGlobal: true });
    expect(loadOptimizeConfig('fresh', storage)?.constraints.requiredCreatures).toEqual(['buildC']);
    vi.stubGlobal('window', { localStorage: storage });
    saveOptimizeConfig('buildD', cfg('buildD'), { writeGlobal: true });
    expect(loadOptimizeConfig('fresh2', storage)?.constraints.requiredCreatures).toEqual(['buildD']);
    vi.unstubAllGlobals();
  });

  it('saves, replaces, lists and deletes named config presets', () => {
    const storage = createMemoryStorage();
    expect(listOptimizePresets(storage)).toEqual([]);
    saveOptimizePreset('Farm', cfg('one'), storage, '2026-01-01T00:00:00Z');
    saveOptimizePreset('Boss', cfg('two'), storage, '2026-01-02T00:00:00Z');
    let list = listOptimizePresets(storage);
    expect(list.map((p) => p.name)).toEqual(['Boss', 'Farm']);
    // Case-insensitive replace; newest first.
    list = saveOptimizePreset('farm', cfg('three'), storage, '2026-01-03T00:00:00Z');
    expect(list).toHaveLength(2);
    expect(list[0].name).toBe('farm');
    expect(list[0].config.constraints.requiredCreatures).toEqual(['three']);
    expect(list.find((p) => p.name.toLowerCase() === 'farm')?.savedAt).toBe('2026-01-03T00:00:00Z');
    list = deleteOptimizePreset('Boss', storage);
    expect(list.map((p) => p.name)).toEqual(['farm']);
    expect(saveOptimizePreset('   ', cfg('x'), storage)).toHaveLength(1);
  });

  it('persists and restores results + pins per build (and global fallback only for the same build)', () => {
    const storage = createMemoryStorage();
    const snapA = { ...fakeSnapshot('buildA') };
    saveOptimizeResultState('buildA', { snapshot: snapA as any, pins: ['sig1', 'sig2', 'sig1'] }, storage);
    const loadedA = loadOptimizeResultState('buildA', storage);
    expect(loadedA.snapshot?.requestKey).toBe('k');
    expect(loadedA.pins).toEqual(['sig1', 'sig2', 'sig1']);
    expect(loadedA.savedAt).toBeTruthy();

    // Another build does not inherit buildA's result (global fallback only when build id matches).
    expect(loadOptimizeResultState('buildB', storage).snapshot).toBeNull();

    const snapB = fakeSnapshot('buildB');
    saveOptimizeResultState('buildB', { snapshot: snapB as any, pins: ['b'] }, storage);
    expect(loadOptimizeResultState('buildB', storage).pins).toEqual(['b']);
    const loadedA2 = loadOptimizeResultState('buildA', storage);
    expect(loadedA2.snapshot?.request.buildId).toBe('buildA');
    expect(loadedA2.pins).toEqual(['sig1', 'sig2', 'sig1']);

    clearOptimizeResultState('buildA', storage);
    const clearedA = loadOptimizeResultState('buildA', storage);
    expect(clearedA.snapshot).toBeNull();
    expect(clearedA.pins).toEqual([]);
  });

  it('tolerates corrupt/blocked storage without throwing', () => {
    const storage = createMemoryStorage();
    storage.setItem(OPTIMIZE_CONFIG_GLOBAL_KEY, '{not-json');
    expect(loadOptimizeConfig('x', storage)).toBeNull();
    storage.setItem('atlas.optimize.presets.v1', '{"bad":true}');
    expect(listOptimizePresets(storage)).toEqual([]);
    const throwing = {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('quota'); },
      removeItem: () => { throw new Error('blocked'); },
    };
    expect(loadOptimizeConfig('x', throwing)).toBeNull();
    expect(saveOptimizeConfig('x', cfg('a'), throwing)).toBe(false);
    expect(saveGlobalOptimizeConfig(cfg('a'), throwing)).toBe(false);
    expect(loadOptimizeResultState('x', throwing)).toEqual({ snapshot: null, pins: [] });
  });

  it('clears all optimizer result/pin keys while leaving other optimizer data intact', () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => { map.set(key, value); },
      removeItem: (key: string) => { map.delete(key); },
      get length() { return map.size; },
      key: (index: number) => Array.from(map.keys())[index] ?? null,
    };
    map.set(OPTIMIZE_RESULT_GLOBAL_KEY, '{"snapshot":null,"pins":[]}');
    map.set(`${OPTIMIZE_RESULT_BUILD_PREFIX}b1.v1`, '{"snapshot":null,"pins":[]}');
    map.set(`${OPTIMIZE_RESULT_BUILD_PREFIX}b2.v1`, '{"snapshot":null,"pins":[]}');
    map.set(`${OPTIMIZE_CONFIG_BUILD_PREFIX}b1.v1`, '{"version":1}');
    map.set(OPTIMIZE_CONFIG_GLOBAL_KEY, '{"version":1}');
    expect(isOptimizeResultStorageKey(OPTIMIZE_RESULT_GLOBAL_KEY)).toBe(true);
    expect(isOptimizeResultStorageKey(`${OPTIMIZE_RESULT_BUILD_PREFIX}b1.v1`)).toBe(true);
    expect(isOptimizeResultStorageKey(`${OPTIMIZE_CONFIG_BUILD_PREFIX}b1.v1`)).toBe(false);
    expect(clearAllOptimizeResultState(storage)).toBe(3);
    expect(map.has(OPTIMIZE_RESULT_GLOBAL_KEY)).toBe(false);
    expect(map.has(`${OPTIMIZE_RESULT_BUILD_PREFIX}b1.v1`)).toBe(false);
    expect(map.has(`${OPTIMIZE_RESULT_BUILD_PREFIX}b2.v1`)).toBe(false);
    expect(map.get(`${OPTIMIZE_CONFIG_BUILD_PREFIX}b1.v1`)).toBe('{"version":1}');
    expect(map.get(OPTIMIZE_CONFIG_GLOBAL_KEY)).toBe('{"version":1}');
    // Global key removal still works for storages without iteration.
    const memory = createMemoryStorage();
    memory.setItem(OPTIMIZE_RESULT_GLOBAL_KEY, '{}');
    expect(clearAllOptimizeResultState(memory)).toBe(1);
    expect(memory.getItem(OPTIMIZE_RESULT_GLOBAL_KEY)).toBeNull();
  });
});

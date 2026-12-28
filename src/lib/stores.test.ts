import { describe, expect, it, vi } from 'vitest';
import { createEmptyBuild } from './build';
import { buildSemanticFingerprint, sameBuildForWorkbench, sameBuildIgnoringDisplay } from './buildFingerprint';
import {
  BUILD_HISTORY_COALESCE_MS, BUILD_HISTORY_LIMIT, canRedoBuildHistory, canUndoBuildHistory, changedBuildFields,
  emptyBuildHistory, recordBuildEdit, redoBuildHistory, sameBuildContent, undoBuildHistory,
} from './buildHistory';
import {
  clearAllOptimizeResultState, clearOptimizeResultState, createMemoryStorage, deleteOptimizePreset,
  isOptimizeResultStorageKey, listOptimizePresets, loadOptimizeConfig, loadOptimizeResultState, resetOptimizeConfig,
  saveGlobalOptimizeConfig, saveOptimizeConfig, saveOptimizePreset, saveOptimizeResultState,
  OPTIMIZE_CONFIG_BUILD_PREFIX, OPTIMIZE_CONFIG_GLOBAL_KEY, OPTIMIZE_RESULT_BUILD_PREFIX, OPTIMIZE_RESULT_GLOBAL_KEY,
} from './optimizeStore';
import {
  DEFAULT_PLAYBOOK_SECTIONS, PLAYBOOK_SECTIONS, normalizeSections, readBuildSections, readGlobalSections,
  readPlaybookProgress, resetPlaybookProgress, saveBuildSections, saveGlobalSections, togglePlaybookProgress,
  writePlaybookProgress,
} from './playbookStore';
import type { PlaybookProgress, StorageLike } from './playbookStore';
import type { OptimizeConfig, OptimizerResultV2 } from './sim/optimizerTypes';
import type { AppData, Build, DataIndexes } from './types';
import {
  BUILDS_CORRUPT_BACKUP_KEY, BUILDS_STORAGE_KEY, loadInitialStore, readStoredBuildsRaw,
  type BuildsRawStorage,
} from './store';

function baseBuild(): Build {
  const b = createEmptyBuild('snap-1', 'Base Build');
  b.id = 'build_test';
  b.party[0].creatureId = 'creature:aegis-angel';
  b.party[1].creatureId = 'creature:diamond-paragon';
  b.party[0].artifactTraitId = 'trait:flesh-rot';
  b.party[0].artifact.tier = 5;
  b.specializationId = 'spec:evoker';
  b.perkRanks = { 'perk:evoker:echo': 1 };
  b.anointments = ['perk:evoker:burst'];
  b.relics = [{ id: 'rp1', relicId: 'relic:5740-ng', bearer: 0, rank: 5 }];
  b.cardTargets = { 'cardset:abomination': 2 };
  b.guildTargets = { chaos: 3 };
  b.macros = [{ id: 'm1', name: 'Opening', lines: [] }];
  return b;
}
const clone = (b: Build): Build => JSON.parse(JSON.stringify(b)) as Build;

describe('buildSemanticFingerprint and workbench equality', () => {
  it('ignores display/notes/ticks/timestamps but tracks data version and every semantic field', () => {
    const a = baseBuild();
    const fp = buildSemanticFingerprint(a, { meta: { snapshot: 's', version: '1' } as never });
    const b = clone(a);
    b.name = 'Renamed';
    b.notes = 'New strategy notes';
    b.createdAt = '2099-01-01T00:00:00.000Z';
    b.updatedAt = '2099-01-02T00:00:00.000Z';
    b.itemNotes = { 'slot:1': 'Remember this' };
    b.acquisitionDone = ['trait:flesh-rot'];
    b.party[0].notes = 'Slot note only';
    b.party[0].nether.note = 'Nether note only';
    expect(buildSemanticFingerprint(b, { meta: { snapshot: 's', version: '1' } as never })).toBe(fp);
    expect(buildSemanticFingerprint(a, { meta: { snapshot: 's2', version: '1' } as never })).not.toBe(fp);
    expect(buildSemanticFingerprint(a, { meta: { snapshot: 's', version: '2' } as never })).not.toBe(fp);

    const base = baseBuild();
    const initial = buildSemanticFingerprint(base);
    const mutations: Array<(x: Build) => void> = [
      (x) => { x.party[0].personality = 'personality:lazy'; },
      (x) => { x.macros = [{ id: 'm1', name: 'Changed', lines: [] }]; },
      (x) => { x.party[0].gemSlotBonus = 2; },
      (x) => { x.party[0].creatureId = 'creature:abomination-brute'; },
      (x) => { x.party[0].fusionId = 'creature:abomination-brute'; },
      (x) => { x.party[0].artifact.typeId = 'sword'; },
      (x) => { x.party[0].artifact.tier = 6; },
      (x) => { x.party[0].artifact.extraUpgrade = true; },
      (x) => { x.party[0].artifact.statSlots[0] = 'artmod:attackdamage'; },
      (x) => { x.party[0].artifact.trickSlots[0] = 'artmod:criticalchance'; },
      (x) => { x.party[0].artifact.spellSlotId = 'spell:absolute-corruption'; },
      (x) => { x.party[0].artifactTraitId = 'trait:quell'; },
      (x) => { x.party[0].nether.enabled = true; },
      (x) => { x.party[0].nether.traitIds[0] = 'trait:quell'; },
      (x) => { x.party[0].nether.spellIds[0] = 'spell:absolute-corruption'; },
      (x) => { x.party[0].nether.extraGemSlots = 1; },
      (x) => { x.party[0].gems[0].spellId = 'spell:absolute-corruption'; },
      (x) => { x.party[0].gems[0].tier = 5; },
      (x) => { x.party[0].gems[0].propertyIds[0] = 'gemprop:cascading'; },
      (x) => { x.specializationId = 'spec:cleric'; },
      (x) => { x.perkRanks = { 'perk:evoker:echo': 2 }; },
      (x) => { x.anointments = []; },
      (x) => { x.ascensionAllSpecs = true; },
      (x) => { x.relics[0].rank = 6; },
      (x) => { x.cardTargets = { 'cardset:abomination': 3 }; },
      (x) => { x.guildTargets = { chaos: 4 }; },
    ];
    for (const mutate of mutations) {
      const next = clone(base);
      mutate(next);
      expect(buildSemanticFingerprint(next)).not.toBe(initial);
    }
  });

  it('ignores name/timestamps for workbench equality but detects notes, ticks, personality, macros and bonus', () => {
    const a = baseBuild();
    const renamed: Build = { ...a, name: 'Renamed', updatedAt: '2099-01-01T00:00:00.000Z', createdAt: '2099-01-01T00:00:00.000Z' };
    expect(sameBuildForWorkbench(a, renamed)).toBe(true);
    expect(sameBuildIgnoringDisplay(a, renamed)).toBe(true);
    const patchSlot = (b: Build, patch: Partial<Build['party'][number]>): Build => ({ ...b, party: b.party.map((s, i) => (i === 0 ? { ...s, ...patch } : s)) });
    const mutations: Array<(b: Build) => Build> = [
      (b) => ({ ...b, notes: 'changed' }),
      (b) => ({ ...b, itemNotes: { 'slot:1': 'note' } }),
      (b) => ({ ...b, acquisitionDone: ['trait:quell'] }),
      (b) => patchSlot(b, { notes: 'slot note' }),
      (b) => patchSlot(b, { personality: 'personality:lazy' }),
      (b) => ({ ...b, macros: [{ id: 'm1', name: 'Changed', lines: [] }] }),
      (b) => patchSlot(b, { gemSlotBonus: 1 }),
    ];
    for (const mutate of mutations) expect(sameBuildForWorkbench(a, mutate(a))).toBe(false);
  });
});

describe('buildHistory', () => {
  function makeBuild(name = 'Test build'): Build {
    return {
      id: 'build_1', name, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
      dataVersion: 'test', notes: '', specializationId: null, party: [], perkRanks: {}, anointments: [],
      ascensionAllSpecs: false, relics: [], cardTargets: {}, guildTargets: {},
    };
  }
  const edited = (base: Build, patch: Partial<Build>, updatedAt = '2026-01-01T00:00:01.000Z'): Build => ({ ...base, ...patch, updatedAt });

  it('reports leaf field changes and records undo/redo snapshots', () => {
    const a = makeBuild();
    const b = edited(a, { name: 'Renamed', notes: 'hello' });
    expect(changedBuildFields(a, b)).toEqual(['name', 'notes']);
    expect(changedBuildFields(a, edited(a, {}))).toEqual([]);
    expect(sameBuildContent(a, edited(a, {}))).toBe(true);
    expect(sameBuildContent(a, b)).toBe(false);
    const nested = structuredClone({ ...a, anointments: ['perk:a'], perkRanks: { 'perk:a': 1 } });
    nested.anointments = ['perk:a', 'perk:b'];
    nested.perkRanks['perk:a'] = 2;
    expect(changedBuildFields({ ...a, anointments: ['perk:a'], perkRanks: { 'perk:a': 1 } }, nested).sort())
      .toEqual(['anointments[1]', 'perkRanks.perk:a']);

    const bc = edited(a, { name: 'B' });
    const c = edited(bc, { name: 'C' });
    let history = recordBuildEdit(emptyBuildHistory(), a, bc, { now: 1000 });
    history = recordBuildEdit(history, bc, c, { now: 3000 });
    expect(history.past).toEqual([a, bc]);
    expect(canUndoBuildHistory(history)).toBe(true);
    const undo1 = undoBuildHistory(history, c);
    expect(undo1.build).toEqual(bc);
    expect(undo1.history).toMatchObject({ past: [a], future: [c] });
    expect(canRedoBuildHistory(undo1.history)).toBe(true);
    const redo1 = redoBuildHistory(undo1.history, undo1.build!);
    expect(redo1.build).toEqual(c);
    expect(redo1.history).toMatchObject({ past: [a, bc], future: [] });
    const undo2 = undoBuildHistory(undo1.history, undo1.build!);
    expect(undo2.build).toEqual(a);
    expect(undo2.history).toMatchObject({ past: [], future: [bc, c] });
    expect(canUndoBuildHistory(undo2.history)).toBe(false);
    expect(undoBuildHistory(undo2.history, undo2.build!)).toEqual({ history: undo2.history, build: null });
    expect(redoBuildHistory(redo1.history, redo1.build!)).toEqual({ history: redo1.history, build: null });
  });

  it('coalesces same-field edits, honors explicit coalesce keys, clears redo, caps history and ignores no-ops', () => {
    const a = makeBuild('A');
    const b = edited(a, { name: 'AB' });
    const c = edited(b, { name: 'ABC' });
    let history = recordBuildEdit(emptyBuildHistory(), a, b, { now: 1000 });
    history = recordBuildEdit(history, b, c, { now: 1000 + BUILD_HISTORY_COALESCE_MS });
    expect(history.past).toEqual([a]);
    history = recordBuildEdit(history, c, edited(c, { name: 'ABCD' }), { now: 1000 + BUILD_HISTORY_COALESCE_MS + 2000 });
    expect(history.past).toEqual([a, c]);
    let fieldHistory = recordBuildEdit(emptyBuildHistory(), a, b, { now: 1000 });
    fieldHistory = recordBuildEdit(fieldHistory, b, edited(b, { notes: 'note' }), { now: 1100 });
    expect(fieldHistory.past).toEqual([a, b]);
    let keyHistory = recordBuildEdit(emptyBuildHistory(), a, b, { now: 1000, coalesceKey: 'typing' });
    keyHistory = recordBuildEdit(keyHistory, b, edited(b, { notes: 'note' }), { now: 1100, coalesceKey: 'typing' });
    expect(keyHistory.past).toEqual([a]);
    const asc = edited(a, { ascensionAllSpecs: true });
    let returnHistory = recordBuildEdit(emptyBuildHistory(), a, asc, { now: 1000 });
    returnHistory = recordBuildEdit(returnHistory, asc, edited(asc, { ascensionAllSpecs: false }), { now: 1200 });
    expect(returnHistory.past).toEqual([]);
    expect(canUndoBuildHistory(returnHistory)).toBe(false);

    const d = edited(a, { name: 'D' });
    const undone = undoBuildHistory(recordBuildEdit(emptyBuildHistory(), a, b, { now: 1000 }), b);
    expect(undone.build).toEqual(a);
    const afterUndo = recordBuildEdit(undone.history, a, d, { now: 1050 });
    expect(afterUndo).toMatchObject({ future: [], past: [a] });
    expect(canRedoBuildHistory(afterUndo)).toBe(false);

    let current = makeBuild('0');
    let capped = emptyBuildHistory();
    for (let i = 1; i <= BUILD_HISTORY_LIMIT + 10; i += 1) {
      const next = edited(current, { name: String(i) });
      capped = recordBuildEdit(capped, current, next, { now: i * 10_000 });
      current = next;
    }
    expect(capped.past).toHaveLength(BUILD_HISTORY_LIMIT);
    expect(capped.past[0].name).toBe(String(10));
    expect(capped.past[capped.past.length - 1].name).toBe(String(BUILD_HISTORY_LIMIT + 9));
    expect(recordBuildEdit(emptyBuildHistory(), makeBuild('x'), edited(makeBuild('x'), { name: 'y' }), { now: 1000, limit: 2 }).past).toHaveLength(1);
    const unchanged = recordBuildEdit(emptyBuildHistory(), a, a, { now: 1000 });
    expect(unchanged).toEqual(emptyBuildHistory());
    expect(recordBuildEdit(unchanged, a, edited(a, {}), { now: 1000 })).toBe(unchanged);
  });
});

function cfg(tag: string): OptimizeConfig {
  return {
    version: 1,
    sim: { level: 100 + tag.length, horizon: 5, scenario: 'dummy', gearMode: 'max', baseline: { guildBonuses: false, mastery: false, knowledge: false, personality: false }, dummy: { hp: null, defense: null }, scenarioId: null, realmDepth: 1, enemyLevel: null, encounter: null },
    goals: { damage: 8, ttk: 5, survivability: 4, consistency: 3, speed: 2, acquisition: 0, control: 3 },
    preset: 'balanced', moves: { roster: true }, fusionPolicy: 'prefer', gearPolicy: 'free', partnerPoolScope: 'same', candidateMode: 'all',
    customPoolIds: [], specMode: 'lock', allowedSpecIds: null, softCost: false, hardRdEnabled: false, hardRd: 240,
    maxCostEnabled: false, maxCost: 100000,
    constraints: {
      requiredCreatures: [tag], bannedCreatures: [], requiredTraits: [], bannedTraits: [], requiredSpells: [], bannedSpells: [],
      requiredArtifactTypes: [], bannedArtifactTypes: [], requiredRelics: [], bannedRelics: [], requiredCards: [], bannedCards: [],
      requiredGuilds: [], bannedGuilds: [], requiredPerks: [], bannedPerks: [], requiredArchetypes: [], bannedArchetypes: [], maxAcquisitionCost: null,
    },
    locks: { creature: [true, false, false, false, false, false] },
  };
}
function fakeSnapshot(buildId: string): { result: OptimizerResultV2; request: any; requestKey: string } {
  return {
    result: { best: { benchmarks: { dummy: {}, enemy: {} } }, judged: 1 } as unknown as OptimizerResultV2,
    request: { buildId } as any, requestKey: 'k',
  };
}

describe('optimizeStore', () => {
  it('stores per-build configs, presets, results and clears results without touching configs', () => {
    const storage = createMemoryStorage();
    expect(loadOptimizeConfig('buildA', storage)).toBeNull();
    saveOptimizeConfig('buildA', cfg('buildA'), storage);
    saveOptimizeConfig('buildB', cfg('buildB'), storage);
    expect(loadOptimizeConfig('buildA', storage)?.constraints.requiredCreatures).toEqual(['buildA']);
    expect(loadOptimizeConfig('buildB', storage)?.constraints.requiredCreatures).toEqual(['buildB']);
    expect(storage.getItem(OPTIMIZE_CONFIG_BUILD_PREFIX + 'buildB.v1')).toBeTruthy();
    expect(storage.getItem(OPTIMIZE_CONFIG_GLOBAL_KEY)).toBeNull();
    saveGlobalOptimizeConfig(cfg('global'), storage);
    expect(loadOptimizeConfig('other', storage)?.constraints.requiredCreatures).toEqual(['global']);
    expect(loadOptimizeConfig('buildA', storage)?.constraints.requiredCreatures).toEqual(['buildA']);
    resetOptimizeConfig('buildA', storage);
    expect(loadOptimizeConfig('buildA', storage)?.constraints.requiredCreatures).toEqual(['global']);
    resetOptimizeConfig('buildB', storage);
    expect(storage.getItem(OPTIMIZE_CONFIG_BUILD_PREFIX + 'buildB.v1')).toBeNull();
    saveOptimizeConfig('buildC', cfg('buildC'), storage, { writeGlobal: true });
    expect(loadOptimizeConfig('fresh', storage)?.constraints.requiredCreatures).toEqual(['buildC']);
    vi.stubGlobal('window', { localStorage: storage });
    saveOptimizeConfig('buildD', cfg('buildD'), { writeGlobal: true });
    expect(loadOptimizeConfig('fresh2', storage)?.constraints.requiredCreatures).toEqual(['buildD']);
    vi.unstubAllGlobals();

    expect(listOptimizePresets(storage)).toEqual([]);
    saveOptimizePreset('Farm', cfg('one'), storage, '2026-01-01T00:00:00Z');
    saveOptimizePreset('Boss', cfg('two'), storage, '2026-01-02T00:00:00Z');
    expect(listOptimizePresets(storage).map((p) => p.name)).toEqual(['Boss', 'Farm']);
    let list = saveOptimizePreset('farm', cfg('three'), storage, '2026-01-03T00:00:00Z');
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ name: 'farm', savedAt: '2026-01-03T00:00:00Z', config: { constraints: { requiredCreatures: ['three'] } } });
    list = deleteOptimizePreset('Boss', storage);
    expect(list.map((p) => p.name)).toEqual(['farm']);
    expect(saveOptimizePreset('   ', cfg('x'), storage)).toHaveLength(1);

    const snapA = fakeSnapshot('buildA');
    saveOptimizeResultState('buildA', { snapshot: snapA as any, pins: ['sig1', 'sig2', 'sig1'] }, storage);
    const loadedA = loadOptimizeResultState('buildA', storage);
    expect(loadedA).toMatchObject({ snapshot: { requestKey: 'k' }, pins: ['sig1', 'sig2', 'sig1'] });
    expect(loadedA.savedAt).toBeTruthy();
    expect(loadOptimizeResultState('buildB', storage).snapshot).toBeNull();
    const snapB = fakeSnapshot('buildB');
    saveOptimizeResultState('buildB', { snapshot: snapB as any, pins: ['b'] }, storage);
    expect(loadOptimizeResultState('buildA', storage)).toMatchObject({ snapshot: { request: { buildId: 'buildA' } }, pins: ['sig1', 'sig2', 'sig1'] });
    clearOptimizeResultState('buildA', storage);
    expect(loadOptimizeResultState('buildA', storage)).toMatchObject({ snapshot: null, pins: [] });

    const map = new Map<string, string>([
      [OPTIMIZE_RESULT_GLOBAL_KEY, '{"snapshot":null,"pins":[]}'],
      [`${OPTIMIZE_RESULT_BUILD_PREFIX}b1.v1`, '{"snapshot":null,"pins":[]}'],
      [`${OPTIMIZE_RESULT_BUILD_PREFIX}b2.v1`, '{"snapshot":null,"pins":[]}'],
      [`${OPTIMIZE_CONFIG_BUILD_PREFIX}b1.v1`, '{"version":1}'],
      [OPTIMIZE_CONFIG_GLOBAL_KEY, '{"version":1}'],
    ]);
    const iterable = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => { map.set(k, v); },
      removeItem: (k: string) => { map.delete(k); },
      get length() { return map.size; },
      key: (i: number) => Array.from(map.keys())[i] ?? null,
    };
    expect(isOptimizeResultStorageKey(OPTIMIZE_RESULT_GLOBAL_KEY)).toBe(true);
    expect(isOptimizeResultStorageKey(`${OPTIMIZE_RESULT_BUILD_PREFIX}b1.v1`)).toBe(true);
    expect(isOptimizeResultStorageKey(`${OPTIMIZE_CONFIG_BUILD_PREFIX}b1.v1`)).toBe(false);
    expect(clearAllOptimizeResultState(iterable)).toBe(3);
    expect(map.get(`${OPTIMIZE_CONFIG_BUILD_PREFIX}b1.v1`)).toBe('{"version":1}');
    expect(map.get(OPTIMIZE_CONFIG_GLOBAL_KEY)).toBe('{"version":1}');
    const memory = createMemoryStorage();
    memory.setItem(OPTIMIZE_RESULT_GLOBAL_KEY, '{}');
    expect(clearAllOptimizeResultState(memory)).toBe(1);
  });

  it('tolerates corrupt and blocked storage without throwing', () => {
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
});

describe('playbookStore', () => {
  function fakeStorage(): StorageLike & { map: Map<string, string> } {
    const map = new Map<string, string>();
    return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => { map.set(k, v); }, removeItem: (k) => { map.delete(k); } };
  }

  it('defines default sections, normalizes lists and manages global/build overrides', () => {
    expect(DEFAULT_PLAYBOOK_SECTIONS).toEqual(['summary', 'overview', 'slots', 'team', 'route', 'shopping', 'sources', 'commentary']);
    expect(PLAYBOOK_SECTIONS).toHaveLength(11);
    expect(PLAYBOOK_SECTIONS.find((s) => s.id === 'commentary')).toMatchObject({ label: 'Author commentary & macros', defaultOn: true });
    expect(PLAYBOOK_SECTIONS.map((s) => s.id).indexOf('commentary')).toBeGreaterThan(PLAYBOOK_SECTIONS.map((s) => s.id).indexOf('sources'));
    expect(PLAYBOOK_SECTIONS.map((s) => s.id).indexOf('commentary')).toBeLessThan(PLAYBOOK_SECTIONS.map((s) => s.id).indexOf('notes'));
    expect(PLAYBOOK_SECTIONS.find((s) => s.id === 'notes')?.defaultOn).toBe(false);
    expect(normalizeSections(['sources', 'bogus', 'summary', 'summary', 'numbers'])).toEqual(['summary', 'sources', 'numbers']);
    expect(normalizeSections(['commentary', 'summary'])).toEqual(['summary', 'commentary']);
    for (const bad of [null, 'not-an-array']) expect(normalizeSections(bad)).toEqual(DEFAULT_PLAYBOOK_SECTIONS);
    expect(normalizeSections([])).toEqual([]);

    const storage = fakeStorage();
    expect(readGlobalSections(storage)).toEqual(DEFAULT_PLAYBOOK_SECTIONS);
    expect(readBuildSections('b1', storage)).toEqual({ sections: DEFAULT_PLAYBOOK_SECTIONS, isOverride: false });
    saveGlobalSections(['summary', 'route'], storage);
    expect(readGlobalSections(storage)).toEqual(['summary', 'route']);
    expect(readBuildSections('b1', storage)).toEqual({ sections: ['summary', 'route'], isOverride: false });
    saveBuildSections('b1', ['numbers', 'summary'], storage);
    expect(readBuildSections('b1', storage)).toEqual({ sections: ['summary', 'numbers'], isOverride: true });
    expect(readBuildSections('b2', storage)).toEqual({ sections: ['summary', 'route'], isOverride: false });
    saveBuildSections('b1', null, storage);
    expect(readBuildSections('b1', storage)).toEqual({ sections: ['summary', 'route'], isOverride: false });
    storage.map.set('atlas.playbook.defaults.v1', JSON.stringify(['summary', 'route', 'sources']));
    expect(readGlobalSections(storage)).toEqual(['summary', 'route', 'sources']);
    storage.map.set('atlas.playbook.build.b1.v1', JSON.stringify(['summary', 'team']));
    expect(readBuildSections('b1', storage)).toEqual({ sections: ['summary', 'team'], isOverride: true });
  });

  it('persists progress per build and survives malformed or missing storage', () => {
    const storage = fakeStorage();
    expect(readPlaybookProgress('b1', storage)).toEqual({ steps: [], shop: [] });
    togglePlaybookProgress('b1', 'steps', 'story:step-1', storage);
    const p: PlaybookProgress = togglePlaybookProgress('b1', 'shop', 'Creatures:creature-x', storage);
    expect(p).toEqual({ steps: ['story:step-1'], shop: ['Creatures:creature-x'] });
    expect(readPlaybookProgress('b1', storage)).toEqual(p);
    expect(readPlaybookProgress('b2', storage)).toEqual({ steps: [], shop: [] });
    expect(togglePlaybookProgress('b1', 'steps', 'story:step-1', storage).steps).toEqual([]);
    writePlaybookProgress('b2', { steps: ['a'], shop: ['b'] }, storage);
    resetPlaybookProgress('b2', storage);
    expect(readPlaybookProgress('b2', storage)).toEqual({ steps: [], shop: [] });

    storage.map.set('atlas.playbook.defaults.v1', '{broken');
    expect(readGlobalSections(storage)).toEqual(DEFAULT_PLAYBOOK_SECTIONS);
    storage.map.set('atlas.playbook.build.b1.v1', '["unknown", 5, "slots"]');
    expect(readBuildSections('b1', storage)).toEqual({ sections: ['slots'], isOverride: true });
    storage.map.set('atlas.playbook.progress.b1.v1', '{"steps":["x", 3], "shop":"no"}');
    expect(readPlaybookProgress('b1', storage)).toEqual({ steps: ['x'], shop: [] });
    expect(readGlobalSections(null)).toEqual(DEFAULT_PLAYBOOK_SECTIONS);
    expect(readBuildSections('b1', null).isOverride).toBe(false);
  });
});

describe('build store corrupt storage recovery', () => {
  function rawStorage(initial: Record<string, string>, failingKeys: string[] = []) {
    const map = new Map<string, string>(Object.entries(initial));
    const storage: BuildsRawStorage = {
      getItem: (key) => map.get(key) ?? null,
      setItem: (key, value) => {
        if (failingKeys.includes(key)) throw new Error('QuotaExceededError');
        map.set(key, value);
      },
    };
    return { map, storage };
  }

  it('backs up corrupt/unparseable raw payloads before resetting to an empty library', () => {
    const corrupt = '[{"id":"build_broken","party":[';
    const { map, storage } = rawStorage({ [BUILDS_STORAGE_KEY]: corrupt });
    expect(readStoredBuildsRaw(storage)).toEqual({ value: null, raw: corrupt, corrupt: true, backedUp: true });
    expect(map.get(BUILDS_CORRUPT_BACKUP_KEY)).toBe(corrupt);

    const loaded = loadInitialStore({} as AppData, {} as DataIndexes, storage);
    expect(loaded.builds).toEqual([]);
    expect(loaded.needsInitialSave).toBe(true);
    expect(map.get(BUILDS_CORRUPT_BACKUP_KEY)).toBe(corrupt);

    // A parseable but non-array value is treated as corrupt too (backed up, not silently dropped).
    const nonArray = '{"builds":[]}';
    const second = rawStorage({ [BUILDS_STORAGE_KEY]: nonArray });
    expect(readStoredBuildsRaw(second.storage)).toMatchObject({ corrupt: true, backedUp: true, raw: nonArray });
    expect(second.map.get(BUILDS_CORRUPT_BACKUP_KEY)).toBe(nonArray);
  });

  it('leaves the primary key untouched when the corrupt backup cannot be written', () => {
    const corrupt = 'not-json';
    const { map, storage } = rawStorage({ [BUILDS_STORAGE_KEY]: corrupt }, [BUILDS_CORRUPT_BACKUP_KEY]);
    expect(readStoredBuildsRaw(storage)).toEqual({ value: null, raw: corrupt, corrupt: true, backedUp: false });
    const loaded = loadInitialStore({} as AppData, {} as DataIndexes, storage);
    expect(loaded.builds).toEqual([]);
    expect(loaded.needsInitialSave).toBe(false);
    expect(map.get(BUILDS_STORAGE_KEY)).toBe(corrupt);
    expect(map.has(BUILDS_CORRUPT_BACKUP_KEY)).toBe(false);
  });

  it('keeps normal empty/valid stored arrays working without creating a backup', () => {
    const valid = rawStorage({ [BUILDS_STORAGE_KEY]: '[]' });
    expect(readStoredBuildsRaw(valid.storage)).toEqual({ value: [], raw: '[]', corrupt: false, backedUp: false });
    const loaded = loadInitialStore({} as AppData, {} as DataIndexes, valid.storage);
    expect(loaded.builds).toEqual([]);
    expect(loaded.needsInitialSave).toBe(false);
    expect(valid.map.has(BUILDS_CORRUPT_BACKUP_KEY)).toBe(false);
    expect(readStoredBuildsRaw(rawStorage({}).storage)).toBeNull();
    expect(loadInitialStore({} as AppData, {} as DataIndexes, rawStorage({}).storage).needsInitialSave).toBe(true);
  });
});

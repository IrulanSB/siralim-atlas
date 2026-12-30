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
  resetOptimizeResultSessionForTests, saveGlobalOptimizeConfig, saveOptimizeConfig, saveOptimizePreset,
  saveOptimizeResultState, OPTIMIZE_CONFIG_BUILD_PREFIX, OPTIMIZE_CONFIG_GLOBAL_KEY,
  OPTIMIZE_RESULT_BUILD_PREFIX, OPTIMIZE_RESULT_GLOBAL_KEY,
} from './optimizeStore';
import { cleanupLegacyStorage, runStartupStorageCleanup } from './storageCleanup';
import {
  dismissGlobalToast, getGlobalToastSnapshot, globalToastDurationMs, resetGlobalToastForTests,
  showGlobalToast, subscribeGlobalToast,
} from './toast';
import { BUILDS_JOURNAL_KEY, BUILDS_STATE_MARKER_KEY, IRU_CLOUD_SYNC_STORAGE_KEY } from './storageKeys';
import {
  ackBuildsJournalTab, applyBuildsJournal, buildJournalTabInput, clearBuildsJournal,
  clearBuildsPriorStateMarker, compactJournalOps, crc32Hex, encodeBuildsJournal, parseBuildsJournal,
  readBuildsJournal, readBuildsPriorStateMarker, writeBuildsJournalTab, writeBuildsPriorStateMarker,
  type BuildsJournalOp, type BuildsJournalTabState,
} from './buildsJournal';
import {
  BUILDS_LOCK_NAME, createBuildsChannel, withBuildsLock,
  type BroadcastChannelLike, type LockManagerLike,
} from './buildsSync';
import { resetLocalData, type BackupStorage } from './backup';
import {
  DEFAULT_PLAYBOOK_SECTIONS, PLAYBOOK_SECTIONS, normalizeSections, readBuildSections, readGlobalSections,
  readPlaybookProgress, resetPlaybookProgress, saveBuildSections, saveGlobalSections, togglePlaybookProgress,
  writePlaybookProgress,
} from './playbookStore';
import type { PlaybookProgress, StorageLike } from './playbookStore';
import type { OptimizeConfig, OptimizerResultV2 } from './sim/optimizerTypes';
import type { AppData, Build, DataIndexes } from './types';
import {
  BUILDS_CORRUPT_BACKUP_KEY, BUILDS_STORAGE_KEY, BuildStore, SAVE_DEBOUNCE_MS, SAVE_MAX_WAIT_MS,
  createHydratedBuildStore, hydrateBuildStore, isQuotaExceededError, loadInitialStore,
  readStoredBuildsRaw, resolveRestoredBuildAfterDelete, saveBuildsWithRecovery, type BuildsRawStorage,
} from './store';
import {
  BUILDS_DB_MIGRATION_KEY, BUILDS_DB_ORDER_KEY, SNAPSHOT_AUTO_INTERVAL_MS, clearBuildsDatabase,
  createBuildsSnapshot, createMemoryBuildsBackend,
  listBuildsSnapshots, makeBuildsDbMarker, parseBuildsDbRaw, replaceAllBuildsInDb, restoreBuildsSnapshot,
  type BuildsDbWriteBatch, type BuildsIdbBackend, type BuildsSnapshot, type MemoryBuildsBackend,
} from './buildsIdb';
import { idbEntries, idbSet, resetIdbStoreForTests, setIdbKvBackendForTests } from './idbStore';
import { testEnv } from './advisor/testFixtures';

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
  it('keeps optimizer results session-only, never writes result keys, and clears legacy keys', () => {
    resetOptimizeResultSessionForTests();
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
    expect(saveOptimizeResultState('buildA', { snapshot: snapA as any, pins: ['sig1', 'sig2', 'sig1'] }, storage)).toBe(true);
    // Results/pins stay in memory for the session only — no result keys are ever written.
    expect(storage.getItem(`atlas.optimize.result.build.buildA.v1`)).toBeNull();
    expect(storage.getItem(OPTIMIZE_RESULT_GLOBAL_KEY)).toBeNull();
    const loadedA = loadOptimizeResultState('buildA', storage);
    expect(loadedA).toMatchObject({ snapshot: { requestKey: 'k' }, pins: ['sig1', 'sig2', 'sig1'] });
    expect(loadedA.savedAt).toBeTruthy();
    expect(loadOptimizeResultState('buildB', storage).snapshot).toBeNull();
    const snapB = fakeSnapshot('buildB');
    saveOptimizeResultState('buildB', { snapshot: snapB as any, pins: ['b'] }, storage);
    expect(loadOptimizeResultState('buildA', storage)).toMatchObject({ snapshot: { request: { buildId: 'buildA' } }, pins: ['sig1', 'sig2', 'sig1'] });
    expect(loadOptimizeResultState('buildB', storage)).toMatchObject({ snapshot: { request: { buildId: 'buildB' } }, pins: ['b'] });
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
    expect(loadOptimizeResultState('buildB', storage)).toMatchObject({ snapshot: null, pins: [] });
    const memory = createMemoryStorage();
    memory.setItem(OPTIMIZE_RESULT_GLOBAL_KEY, '{}');
    expect(clearAllOptimizeResultState(memory)).toBe(1);
  });

  it('tolerates corrupt and blocked storage without throwing', () => {
    resetOptimizeResultSessionForTests();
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
    // Session results never touch a throwing storage.
    expect(saveOptimizeResultState('x', { snapshot: fakeSnapshot('x') as any, pins: [] }, throwing)).toBe(true);
    expect(loadOptimizeResultState('x', throwing).snapshot).not.toBeNull();
    resetOptimizeResultSessionForTests();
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

describe('storage cleanup, quota auto-recovery and save failure handling', () => {
  class QuotaStorage implements BuildsRawStorage {
    map = new Map<string, string>();
    capacityChars = Number.POSITIVE_INFINITY;
    setCalls = 0;
    constructor(initial: Record<string, string> = {}) {
      for (const [k, v] of Object.entries(initial)) this.map.set(k, v);
    }
    get length() { return this.map.size; }
    key(i: number) { return Array.from(this.map.keys())[i] ?? null; }
    getItem(k: string) { return this.map.has(k) ? this.map.get(k)! : null; }
    removeItem(k: string) { this.map.delete(k); }
    chars() {
      let total = 0;
      for (const [k, v] of this.map) total += k.length + v.length;
      return total;
    }
    setItem(k: string, v: string) {
      this.setCalls += 1;
      const old = this.map.get(k);
      const others = this.chars() - (old !== undefined ? k.length + old.length : 0);
      if (others + k.length + v.length > this.capacityChars) {
        const err = new Error('QuotaExceededError');
        err.name = 'QuotaExceededError';
        throw err;
      }
      this.map.set(k, v);
    }
  }

  function legacySeeds(): Record<string, string> {
    return {
      'atlas.optimize.result.global.v1': 'r'.repeat(4000),
      'atlas.optimize.result.build.build_test.v1': 'q'.repeat(2000),
      'siralim-atlas.iru.pending.v1': 'p'.repeat(1500),
      'siralim-atlas.iru.votes.v1:12': 'v'.repeat(800),
      'siralim-atlas.iru.ballots.v1:sub_1': '{"token":"ballot"}',
      'siralim-atlas.iru.auth.v1': '{"token":"auth"}',
      'siralim-atlas.iru.cloudSync.v1': '{"account":"sync"}',
      [BUILDS_CORRUPT_BACKUP_KEY]: 'corrupt-backup-payload',
      'siralim-atlas.submissions.v1': JSON.stringify([{ id: 'sub_1', title: 'Receipt', slugHint: 'receipt', createdAt: '2026-01-01T00:00:00.000Z' }]),
      'siralim-atlas.submit-drafts.v2': JSON.stringify({ build_test: { title: 'keep draft' }, deleted_build: { title: 'orphan draft' } }),
      'siralim-atlas.owner.token.v1': 'owner-secret',
      'siralim.atlas.picker.recents.creature': '["creature:1"]',
      'siralim.atlas.picker.memory.v1.build_test.creature': '{"query":"a"}',
      'siralim.atlas.picker.memory.v1.deleted_build.creature': '{"query":"b"}',
      'atlas.optimize.config.global.v1': '{"version":1}',
      'atlas.optimize.config.build.build_test.v1': '{"version":1}',
      'atlas.optimize.config.build.deleted_build.v1': '{"version":1}',
      'atlas.playbook.progress.deleted_build.v1': '{"steps":[]}',
      'atlas.advisor.dismissed.v1.deleted_build': '["x"]',
      'atlas.acquisition.ui.deleted_build.v1': '{"hideDone":true}',
      'atlas.optimize.jobs.v1': '{"version":1,"jobs":[]}',
      [BUILDS_JOURNAL_KEY]: '{"version":1,"journal":"keep"}',
      [BUILDS_STATE_MARKER_KEY]: '{"version":1,"hadBuilds":true,"count":1,"updatedAt":1}',
    };
  }

  it('cleanupLegacyStorage removes only regenerable/orphan keys and protects real data', () => {
    const seeds = { ...legacySeeds(), [BUILDS_STORAGE_KEY]: '[]' };
    const storage = new QuotaStorage(seeds);
    const result = cleanupLegacyStorage(storage, { knownBuildIds: ['build_test'], removePickerMemory: true });
    expect(result.freedBytes).toBeGreaterThan(0);
    expect(result.freedKeys).toEqual(expect.arrayContaining([
      'atlas.optimize.result.global.v1',
      'atlas.optimize.result.build.build_test.v1',
      'siralim-atlas.iru.pending.v1',
      'siralim-atlas.iru.votes.v1:12',
      'atlas.optimize.jobs.v1',
      'siralim.atlas.picker.memory.v1.build_test.creature',
      'siralim.atlas.picker.memory.v1.deleted_build.creature',
      'atlas.optimize.config.build.deleted_build.v1',
      'atlas.playbook.progress.deleted_build.v1',
      'atlas.advisor.dismissed.v1.deleted_build',
      'atlas.acquisition.ui.deleted_build.v1',
    ]));
    for (const key of [
      BUILDS_STORAGE_KEY, BUILDS_CORRUPT_BACKUP_KEY, 'siralim-atlas.iru.ballots.v1:sub_1',
      'siralim-atlas.iru.auth.v1', 'siralim-atlas.iru.cloudSync.v1', 'siralim-atlas.submissions.v1',
      'siralim-atlas.owner.token.v1', 'siralim.atlas.picker.recents.creature',
      'atlas.optimize.config.global.v1', 'atlas.optimize.config.build.build_test.v1',
      BUILDS_JOURNAL_KEY, BUILDS_STATE_MARKER_KEY,
    ]) {
      expect(storage.getItem(key), key).toBe(seeds[key as keyof typeof seeds] ?? '[]');
    }
    const drafts = JSON.parse(storage.getItem('siralim-atlas.submit-drafts.v2')!) as Record<string, unknown>;
    expect(drafts.build_test).toBeDefined();
    expect(drafts.deleted_build).toBeUndefined();
    expect(storage.getItem('siralim.atlas.picker.memory.v1.build_test.creature')).toBeNull();
  });

  it('auto-frees regenerable keys on quota, retries once, emits a recovery toast, and keeps corrupt backup', () => {
    resetGlobalToastForTests();
    const base = baseBuild();
    const seedBuilds = JSON.stringify([base]);
    const seeds: Record<string, string> = {
      ...legacySeeds(),
      [BUILDS_STORAGE_KEY]: seedBuilds,
    };
    const storage = new QuotaStorage(seeds);
    const store = new BuildStore(
      { builds: [base], loadedAt: 1, needsInitialSave: false },
      { meta: { snapshot: 's1' } } as unknown as AppData,
      {} as DataIndexes,
      storage,
    );
    store.updateBuild('build_test', (b) => ({ ...b, name: 'Edited Build With A Much Longer Name' }));
    const newJson = JSON.stringify(store.getBuilds());
    const removable = new Set([
      'atlas.optimize.result.global.v1', 'atlas.optimize.result.build.build_test.v1',
      'siralim-atlas.iru.pending.v1', 'siralim-atlas.iru.votes.v1:12', 'atlas.optimize.jobs.v1',
      'siralim.atlas.picker.memory.v1.build_test.creature', 'siralim.atlas.picker.memory.v1.deleted_build.creature',
      'atlas.optimize.config.build.deleted_build.v1', 'atlas.playbook.progress.deleted_build.v1',
      'atlas.advisor.dismissed.v1.deleted_build', 'atlas.acquisition.ui.deleted_build.v1',
    ]);
    let keptChars = 0;
    for (const [k, v] of storage.map) {
      if (k === BUILDS_STORAGE_KEY || removable.has(k)) continue;
      keptChars += k.length + v.length;
    }
    const drafts = JSON.parse(storage.getItem('siralim-atlas.submit-drafts.v2')!) as Record<string, unknown>;
    delete drafts.deleted_build;
    const nextDrafts = JSON.stringify(drafts);
    keptChars += 'siralim-atlas.submit-drafts.v2'.length + nextDrafts.length - ('siralim-atlas.submit-drafts.v2'.length + storage.getItem('siralim-atlas.submit-drafts.v2')!.length);
    storage.capacityChars = BUILDS_STORAGE_KEY.length + newJson.length + keptChars + 5;

    const toasts: string[] = [];
    const unsubscribe = subscribeGlobalToast(() => {
      const current = getGlobalToastSnapshot();
      if (current) toasts.push(current.message);
    });
    try {
      store.flushSave();
    } finally {
      unsubscribe();
    }
    const status = store.getSaveStatuses().build_test;
    expect(status.state).toBe('saved');
    expect(toasts).toEqual([expect.stringMatching(/^Storage was full — freed .+ and saved\.$/)]);
    expect(storage.getItem(BUILDS_STORAGE_KEY)).toBe(newJson);
    expect(storage.getItem(BUILDS_CORRUPT_BACKUP_KEY)).toBe(seeds[BUILDS_CORRUPT_BACKUP_KEY]);
    expect(storage.getItem('siralim-atlas.iru.ballots.v1:sub_1')).toBe(seeds['siralim-atlas.iru.ballots.v1:sub_1']);
    expect(storage.getItem('siralim-atlas.iru.auth.v1')).toBe(seeds['siralim-atlas.iru.auth.v1']);
    expect(storage.getItem('siralim-atlas.iru.cloudSync.v1')).toBe(seeds['siralim-atlas.iru.cloudSync.v1']);
    expect(storage.getItem('siralim-atlas.submissions.v1')).toBe(seeds['siralim-atlas.submissions.v1']);
    expect(storage.getItem('siralim-atlas.owner.token.v1')).toBe(seeds['siralim-atlas.owner.token.v1']);
    expect(storage.getItem('atlas.optimize.result.global.v1')).toBeNull();
    expect(storage.getItem('siralim-atlas.iru.pending.v1')).toBeNull();
    expect(storage.getItem('siralim.atlas.picker.memory.v1.build_test.creature')).toBeNull();
  });

  it('keeps pending save and old copy on failure, toasts once, then clears on later success', () => {
    resetGlobalToastForTests();
    const base = baseBuild();
    const oldJson = JSON.stringify([base]);
    const storage = new QuotaStorage({
      [BUILDS_STORAGE_KEY]: oldJson,
      [BUILDS_CORRUPT_BACKUP_KEY]: 'corrupt-keep-me',
      'inert.filler': 'f'.repeat(2000),
    });
    storage.capacityChars = storage.chars();
    const store = new BuildStore(
      { builds: [base], loadedAt: 1, needsInitialSave: false },
      { meta: { snapshot: 's1' } } as unknown as AppData,
      {} as DataIndexes,
      storage,
    );
    const toasts: string[] = [];
    const unsubscribe = subscribeGlobalToast(() => {
      const current = getGlobalToastSnapshot();
      if (current) toasts.push(current.message);
    });
    try {
      store.updateBuild('build_test', (b) => ({ ...b, name: 'Much Longer Edited Build Name That Exceeds Capacity' }));
      store.flushSave();
      expect(store.getSaveStatuses().build_test).toMatchObject({ state: 'error', error: 'Local storage is full.' });
      expect(storage.getItem(BUILDS_STORAGE_KEY)).toBe(oldJson);
      expect(storage.getItem(BUILDS_CORRUPT_BACKUP_KEY)).toBe('corrupt-keep-me');
      expect(toasts).toEqual(["Save failed. Changes aren't saved (Local storage is full)."]);
      expect(toasts[0]).not.toContain('..');
      // A second failed flush does not spam duplicate failure toasts.
      store.flushSave();
      expect(toasts).toHaveLength(1);
      // Freeing space externally + flushing (without another edit) retries because pending was kept.
      storage.removeItem('inert.filler');
      store.flushSave();
      expect(store.getSaveStatuses().build_test.state).toBe('saved');
      expect(JSON.parse(storage.getItem(BUILDS_STORAGE_KEY)!)[0].name).toBe('Much Longer Edited Build Name That Exceeds Capacity');
      expect(storage.getItem(BUILDS_CORRUPT_BACKUP_KEY)).toBe('corrupt-keep-me');
    } finally {
      unsubscribe();
    }
  });

  it('boot cleanup frees legacy keys before the initial boot save and preserves corrupt backup', () => {
    const storage = new QuotaStorage({
      'atlas.optimize.result.global.v1': 'x'.repeat(3000),
      'siralim-atlas.iru.pending.v1': 'y'.repeat(1000),
      'siralim-atlas.iru.ballots.v1:sub_1': '{"token":"keep"}',
      [BUILDS_CORRUPT_BACKUP_KEY]: 'corrupt',
    });
    storage.capacityChars = storage.chars() - 3500;
    const initial = loadInitialStore({} as AppData, {} as DataIndexes, storage);
    expect(initial.needsInitialSave).toBe(true);
    expect(storage.getItem('atlas.optimize.result.global.v1')).toBeNull();
    expect(storage.getItem('siralim-atlas.iru.pending.v1')).toBeNull();
    expect(storage.getItem('siralim-atlas.iru.ballots.v1:sub_1')).toBe('{"token":"keep"}');
    expect(storage.getItem(BUILDS_CORRUPT_BACKUP_KEY)).toBe('corrupt');
    const store = new BuildStore(initial, {} as AppData, {} as DataIndexes, storage);
    expect(store.getBuilds()).toEqual([]);
    expect(storage.getItem(BUILDS_STORAGE_KEY)).toBe('[]');
    expect(storage.getItem(BUILDS_CORRUPT_BACKUP_KEY)).toBe('corrupt');
  });

  it('saveBuildsWithRecovery handles non-quota errors and quota detection', () => {
    expect(isQuotaExceededError({ name: 'QuotaExceededError' })).toBe(true);
    expect(isQuotaExceededError({ name: 'NS_ERROR_DOM_QUOTA_REACHED' })).toBe(true);
    expect(isQuotaExceededError({ code: 22 })).toBe(true);
    expect(isQuotaExceededError({ code: 1014 })).toBe(true);
    expect(isQuotaExceededError(new Error('QuotaExceededError'))).toBe(true);
    expect(isQuotaExceededError(new Error('other'))).toBe(false);
    const blocked: BuildsRawStorage = {
      getItem: () => null,
      setItem: () => { const e = new Error('SecurityError'); e.name = 'SecurityError'; throw e; },
    };
    const result = saveBuildsWithRecovery(blocked, [baseBuild()]);
    expect(result).toMatchObject({ ok: false, error: 'Local storage is blocked in this browser.' });
    expect(runStartupStorageCleanup(null).freedItems).toBe(0);
  });
});

describe('IndexedDB saved-builds storage (hydration, incremental saves, fallback)', () => {
  const env = testEnv();
  const dbBuild = (id: string, name = id): Build => {
    const b = createEmptyBuild(env.data.meta.snapshot, name);
    b.id = id;
    b.createdAt = '2026-01-01T00:00:00.000Z';
    b.updatedAt = '2026-01-01T00:00:00.000Z';
    return b;
  };
  function memStorage(initial: Record<string, string> = {}) {
    const map = new Map<string, string>(Object.entries(initial));
    const storage: BuildsRawStorage = {
      get length() { return map.size; },
      key: (i) => Array.from(map.keys())[i] ?? null,
      getItem: (k) => (map.has(k) ? map.get(k)! : null),
      setItem: (k, v) => { map.set(k, v); },
      removeItem: (k) => { map.delete(k); },
    };
    return { map, storage };
  }
  function wrapBackend(base: MemoryBuildsBackend) {
    const calls: BuildsDbWriteBatch[] = [];
    let failures: unknown[] = [];
    const backend: BuildsIdbBackend = {
      kind: 'memory',
      open: () => base.open(),
      readRaw: () => base.readRaw(),
      writeBatch: async (batch) => {
        calls.push(batch);
        if (failures.length > 0) {
          const err = failures.shift();
          if (err) throw err;
        }
        await base.writeBatch(batch);
      },
      readSnapshots: () => base.readSnapshots(),
      writeSnapshots: (records) => base.writeSnapshots(records),
      clearBuildsAndMeta: () => base.clearBuildsAndMeta(),
      clearAll: () => base.clearAll(),
      close: () => base.close?.(),
    };
    return {
      backend, base, calls,
      fail: (...errs: unknown[]) => { failures = errs; },
    };
  }
  function quotaError(): Error {
    const err = new Error('QuotaExceededError');
    err.name = 'QuotaExceededError';
    return err;
  }

  it('migrates legacy localStorage builds to IDB atomically, verifies, and removes the legacy key', async () => {
    const a = dbBuild('build_a', 'Alpha');
    const b = dbBuild('build_b', 'Beta');
    const { map, storage } = memStorage({ [BUILDS_STORAGE_KEY]: JSON.stringify([a, b]) });
    const base = createMemoryBuildsBackend();
    const spy = wrapBackend(base);
    const hydrated = await hydrateBuildStore(env.data, env.index, { storage, idbBackend: spy.backend, now: () => 1000 });
    expect(hydrated.mode).toBe('indexeddb');
    expect(hydrated.initial.builds.map((x) => x.id)).toEqual(['build_a', 'build_b']);
    expect(hydrated.initial.needsInitialSave).toBe(false);
    expect(map.has(BUILDS_STORAGE_KEY)).toBe(false);
    expect(map.has(BUILDS_CORRUPT_BACKUP_KEY)).toBe(false);
    expect(base.raw.builds.size).toBe(2);
    expect(base.raw.builds.get('build_a')).toEqual(a);
    expect(base.raw.meta.get(BUILDS_DB_ORDER_KEY)).toEqual(['build_a', 'build_b']);
    expect(base.raw.meta.get(BUILDS_DB_MIGRATION_KEY)).toMatchObject({
      version: 1, state: 'ready', source: 'legacy', count: 2,
    });
    expect(base.raw.snapshots.size).toBe(0);
    // One atomic write per phase (migrating write + ready marker), each with builds/order/marker.
    expect(spy.calls).toHaveLength(2);
    expect(spy.calls[0]).toMatchObject({ order: ['build_a', 'build_b'] });
    expect(spy.calls[0].puts?.map((p) => p.id)).toEqual(['build_a', 'build_b']);

    const store = createHydratedBuildStore(hydrated, env.data, env.index);
    expect(store.getPersistenceMode()).toBe('indexeddb');
    expect(store.getBuilds().map((x) => x.id)).toEqual(['build_a', 'build_b']);
    expect(store.getStatus('build_a')).toMatchObject({ state: 'saved' });
    expect(map.has(BUILDS_STORAGE_KEY)).toBe(false);
  });

  it('initializes a fresh empty IDB library and preserves corrupt legacy payloads in .corrupt-backup', async () => {
    const freshStorage = memStorage();
    const freshBase = createMemoryBuildsBackend();
    const fresh = await hydrateBuildStore(env.data, env.index, { storage: freshStorage.storage, idbBackend: freshBase, now: () => 2000 });
    expect(fresh.mode).toBe('indexeddb');
    expect(fresh.initial.builds).toEqual([]);
    expect(freshBase.raw.builds.size).toBe(0);
    expect(freshBase.raw.meta.get(BUILDS_DB_ORDER_KEY)).toEqual([]);
    expect(freshBase.raw.meta.get(BUILDS_DB_MIGRATION_KEY)).toMatchObject({ state: 'ready', source: 'fresh', count: 0 });
    expect(freshStorage.map.has(BUILDS_STORAGE_KEY)).toBe(false);

    const corrupt = '[{"id":"build_broken","party":[';
    const corruptStorage = memStorage({ [BUILDS_STORAGE_KEY]: corrupt });
    const corruptBase = createMemoryBuildsBackend();
    const migrated = await hydrateBuildStore(env.data, env.index, { storage: corruptStorage.storage, idbBackend: corruptBase });
    expect(migrated.mode).toBe('indexeddb');
    expect(migrated.initial.builds).toEqual([]);
    expect(migrated.initial.needsInitialSave).toBe(false);
    expect(corruptStorage.map.get(BUILDS_CORRUPT_BACKUP_KEY)).toBe(corrupt);
    expect(corruptStorage.map.has(BUILDS_STORAGE_KEY)).toBe(false);
    expect(corruptBase.raw.builds.size).toBe(0);
    expect(corruptBase.raw.meta.get(BUILDS_DB_MIGRATION_KEY)).toMatchObject({ state: 'ready', source: 'legacy', count: 0 });
  });

  it('keeps localStorage untouched and falls back to localStorage when IDB migration fails', async () => {
    const a = dbBuild('build_a', 'Alpha');
    const legacyRaw = JSON.stringify([a]);
    const { map, storage } = memStorage({ [BUILDS_STORAGE_KEY]: legacyRaw });
    const base = createMemoryBuildsBackend();
    const spy = wrapBackend(base);
    spy.fail(new Error('blocked write'));
    const hydrated = await hydrateBuildStore(env.data, env.index, { storage, idbBackend: spy.backend });
    expect(hydrated.mode).toBe('localStorage');
    expect(hydrated.idb).toBeNull();
    expect(hydrated.initial.builds.map((x) => x.id)).toEqual(['build_a']);
    expect(hydrated.initial.needsInitialSave).toBe(false);
    expect(map.get(BUILDS_STORAGE_KEY)).toBe(legacyRaw);
    expect(base.raw.builds.size).toBe(0);
    // Creating the fallback store must not overwrite the legacy key either.
    const store = createHydratedBuildStore(hydrated, env.data, env.index);
    expect(store.getPersistenceMode()).toBe('localStorage');
    store.updateBuild('build_a', (b) => ({ ...b, name: 'Edited locally' }));
    await store.flushSave();
    expect(store.getStatus('build_a')).toMatchObject({ state: 'saved' });
    expect(JSON.parse(map.get(BUILDS_STORAGE_KEY)!)[0].name).toBe('Edited locally');
    expect(base.raw.builds.size).toBe(0);
  });

  it('handles corrupt or unreadable IDB without silently overwriting and surfaces a warning', async () => {
    resetGlobalToastForTests();
    const a = dbBuild('build_a');
    const base = createMemoryBuildsBackend({
      builds: [['build_a', a]],
      meta: [
        [BUILDS_DB_MIGRATION_KEY, makeBuildsDbMarker('ready', 'fresh', 1, 1)],
        [BUILDS_DB_ORDER_KEY, ['build_a', 'build_missing']],
      ],
    });
    const { map, storage } = memStorage();
    const hydrated = await hydrateBuildStore(env.data, env.index, { storage, idbBackend: base });
    expect(hydrated.mode).toBe('localStorage');
    expect(hydrated.warning).toMatch(/unreadable/i);
    expect(getGlobalToastSnapshot()?.tone).toBe('error');
    // Raw DB was backed up best-effort and NOT overwritten/cleared.
    expect(base.raw.builds.size).toBe(1);
    expect(base.raw.meta.get(BUILDS_DB_ORDER_KEY)).toEqual(['build_a', 'build_missing']);
    const backup = map.get(BUILDS_CORRUPT_BACKUP_KEY)!;
    expect(backup).toContain('siralim-atlas-data-corrupt-backup');
    expect(JSON.parse(backup)).toMatchObject({ format: 'siralim-atlas-data-corrupt-backup', order: ['build_a', 'build_missing'] });

    const failingRead: BuildsIdbBackend = {
      ...base,
      kind: 'memory',
      async readRaw() { throw new Error('read failed'); },
    };
    resetGlobalToastForTests();
    const unreadable = await hydrateBuildStore(env.data, env.index, { storage: storage, idbBackend: failingRead });
    expect(unreadable.mode).toBe('localStorage');
    expect(unreadable.warning).toMatch(/could not be read/i);
    expect(getGlobalToastSnapshot()?.tone).toBe('error');
  });

  it('persists incremental edits/creates/deletes to IDB only (not localStorage) and flushes deletes immediately', async () => {
    const a = dbBuild('build_a', 'Alpha');
    const b = dbBuild('build_b', 'Beta');
    const base = createMemoryBuildsBackend();
    await replaceAllBuildsInDb(base, [a, b], 'fresh');
    const spy = wrapBackend(base);
    const { map, storage } = memStorage();
    const hydrated = await hydrateBuildStore(env.data, env.index, { storage, idbBackend: spy.backend });
    expect(hydrated.pendingInitial).toBeNull();
    const store = createHydratedBuildStore(hydrated, env.data, env.index);
    spy.calls.length = 0;

    store.updateBuild('build_a', (x) => ({ ...x, name: 'Alpha edited' }));
    await store.flushSave();
    expect(spy.calls).toHaveLength(1);
    expect(spy.calls[0].puts?.map((p) => p.id)).toEqual(['build_a']);
    expect(spy.calls[0].deletes).toEqual([]);
    expect(spy.calls[0].order).toEqual(['build_a', 'build_b']);
    expect((base.raw.builds.get('build_a') as Build).name).toBe('Alpha edited');
    expect(map.has(BUILDS_STORAGE_KEY)).toBe(false);
    expect(store.getStatus('build_a')).toMatchObject({ state: 'saved' });

    const created = store.createBuild('Created build');
    await store.flushSave();
    expect(spy.calls).toHaveLength(2);
    expect(spy.calls[1].puts?.map((p) => p.id)).toEqual([created.id]);
    expect(spy.calls[1].order?.[0]).toBe(created.id);
    expect(base.raw.builds.has(created.id)).toBe(true);

    spy.calls.length = 0;
    store.deleteBuild('build_b');
    await store.flushSave();
    expect(spy.calls).toHaveLength(1);
    expect(spy.calls[0]).toMatchObject({ deletes: ['build_b'], order: [created.id, 'build_a'] });
    expect(base.raw.builds.has('build_b')).toBe(false);
    expect(store.getStatus('build_b')).toEqual({ state: 'saved' });
    expect(map.has(BUILDS_STORAGE_KEY)).toBe(false);
  });

  it('persists ready-DB normalization changes through the initial pending save', async () => {
    const raw = { ...dbBuild('build_a', 'Alpha'), originCommunityId: 'legacy', notes: 'Community build by Old Author.' };
    const base = createMemoryBuildsBackend();
    await replaceAllBuildsInDb(base, [raw as unknown as Build], 'legacy');
    const { storage } = memStorage();
    const hydrated = await hydrateBuildStore(env.data, env.index, { storage, idbBackend: base });
    expect(hydrated.pendingInitial?.upsertIds).toEqual(['build_a']);
    const store = createHydratedBuildStore(hydrated, env.data, env.index);
    expect(store.getStatus('build_a')).toMatchObject({ state: 'saving' });
    await store.flushPendingBuilds();
    expect(store.getStatus('build_a')).toMatchObject({ state: 'saved' });
    const saved = base.raw.builds.get('build_a') as Record<string, unknown>;
    expect(saved.originCommunityId).toBeUndefined();
    expect(typeof saved.notes).toBe('string');
  });

  it('quota failure auto-frees sync localStorage + IDB caches, retries once and toasts recovery', async () => {
    resetGlobalToastForTests();
    resetIdbStoreForTests();
    const a = dbBuild('build_a', 'Alpha');
    const base = createMemoryBuildsBackend();
    await replaceAllBuildsInDb(base, [a], 'fresh');
    const spy = wrapBackend(base);
    const { map, storage } = memStorage({
      'siralim.atlas.picker.memory.v1.build_a.creature': '{"query":"angel"}',
      'atlas.optimize.result.global.v1': '{"snapshot":{}}',
      [BUILDS_CORRUPT_BACKUP_KEY]: 'corrupt-keep-me',
      'siralim-atlas.iru.auth.v1': '{"token":"keep"}',
    });
    await idbSet('siralim-atlas.iru.pending.v1', JSON.stringify({ savedAt: 1, data: {} }));
    await idbSet('receipt:sub_keep', '{"ok":true}');
    spy.fail(quotaError(), null);
    const hydrated = await hydrateBuildStore(env.data, env.index, { storage, idbBackend: spy.backend });
    const store = createHydratedBuildStore(hydrated, env.data, env.index);
    const toasts: string[] = [];
    let cache = new Map<string, string>();
    const unsubscribe = subscribeGlobalToast(() => {
      const current = getGlobalToastSnapshot();
      if (current) toasts.push(current.message);
    });
    try {
      store.updateBuild('build_a', (x) => ({ ...x, name: 'Edited after quota' }));
      await store.flushSave();
      cache = new Map(await idbEntries());
    } finally {
      unsubscribe();
      setIdbKvBackendForTests(null);
    }
    expect(store.getStatus('build_a')).toMatchObject({ state: 'saved' });
    expect(toasts).toEqual([expect.stringMatching(/^Storage was full — freed .+ and saved\.$/)]);
    expect((base.raw.builds.get('build_a') as Build).name).toBe('Edited after quota');
    expect(map.has('siralim.atlas.picker.memory.v1.build_a.creature')).toBe(false);
    expect(map.has('atlas.optimize.result.global.v1')).toBe(false);
    expect(map.get(BUILDS_CORRUPT_BACKUP_KEY)).toBe('corrupt-keep-me');
    expect(map.get('siralim-atlas.iru.auth.v1')).toBe('{"token":"keep"}');
    expect(map.has(BUILDS_STORAGE_KEY)).toBe(false);
    expect(cache.has('siralim-atlas.iru.pending.v1')).toBe(false);
    expect(cache.has('receipt:sub_keep')).toBe(true);
  });

  it('keeps pending dirty state on unrecoverable IDB failure, toasts once, and retries on later flush', async () => {
    resetGlobalToastForTests();
    const a = dbBuild('build_a', 'Alpha');
    const base = createMemoryBuildsBackend();
    await replaceAllBuildsInDb(base, [a], 'fresh');
    const spy = wrapBackend(base);
    const { map, storage } = memStorage({
      'siralim.atlas.picker.memory.v1.build_a.creature': '{"query":"angel"}',
      [BUILDS_CORRUPT_BACKUP_KEY]: 'corrupt-keep',
    });
    spy.fail(quotaError(), quotaError());
    const hydrated = await hydrateBuildStore(env.data, env.index, { storage, idbBackend: spy.backend });
    const store = createHydratedBuildStore(hydrated, env.data, env.index);
    const toasts: string[] = [];
    const unsubscribe = subscribeGlobalToast(() => {
      const current = getGlobalToastSnapshot();
      if (current) toasts.push(current.message);
    });
    try {
      store.updateBuild('build_a', (x) => ({ ...x, name: 'Blocked edit' }));
      const first = await store.flushSave();
      expect(first).toBe(false);
      expect(store.getStatus('build_a')).toMatchObject({ state: 'error', error: 'Browser storage is full.' });
      expect((base.raw.builds.get('build_a') as Build).name).toBe('Alpha');
      expect(toasts).toEqual(["Save failed. Changes aren't saved (Browser storage is full)."]);
      expect(map.has('siralim.atlas.picker.memory.v1.build_a.creature')).toBe(false);
      expect(map.get(BUILDS_CORRUPT_BACKUP_KEY)).toBe('corrupt-keep');
      // A second failed flush does not spam duplicate failure toasts.
      spy.fail(quotaError(), quotaError());
      await store.flushSave();
      expect(toasts).toHaveLength(1);
      // Pending dirty state is kept; a later flush retries and saves without a new edit.
      const second = await store.flushPendingBuilds();
      expect(second).toBe(true);
      expect(store.getStatus('build_a')).toMatchObject({ state: 'saved' });
      expect((base.raw.builds.get('build_a') as Build).name).toBe('Blocked edit');
      expect(toasts).toHaveLength(1);
    } finally {
      unsubscribe();
    }
  });

  it('awaits applySyncedBuilds persistence and reports failures with pending kept', async () => {
    const a = dbBuild('build_a', 'Alpha');
    const base = createMemoryBuildsBackend();
    await replaceAllBuildsInDb(base, [a], 'fresh');
    const spy = wrapBackend(base);
    const { map, storage } = memStorage();
    const hydrated = await hydrateBuildStore(env.data, env.index, { storage, idbBackend: spy.backend });
    const store = createHydratedBuildStore(hydrated, env.data, env.index);
    spy.calls.length = 0;

    const pulled = dbBuild('build_b', 'Pulled');
    const outcome = await store.applySyncedBuilds((list) => [list[0], pulled]);
    expect(outcome.persisted).toBe(true);
    expect(outcome.builds.map((x) => x.id)).toEqual(['build_a', 'build_b']);
    expect(spy.calls).toHaveLength(1);
    expect(spy.calls[0].puts?.map((p) => p.id)).toEqual(['build_b']);
    expect(spy.calls[0].order).toEqual(['build_a', 'build_b']);
    expect(base.raw.builds.has('build_b')).toBe(true);
    expect(map.has(BUILDS_STORAGE_KEY)).toBe(false);

    // Non-quota failure retries once; when both attempts fail persisted is false and pending stays.
    spy.fail(new Error('tx failed'), new Error('tx failed again'));
    const edited = await store.applySyncedBuilds((list) => list.map((x) => (x.id === 'build_a' ? { ...x, name: 'Synced A' } : x)));
    expect(edited.persisted).toBe(false);
    expect(edited.builds.find((x) => x.id === 'build_a')?.name).toBe('Synced A');
    expect(store.getStatus('build_a')).toMatchObject({ state: 'error', error: 'tx failed again' });
    expect((base.raw.builds.get('build_a') as Build).name).toBe('Alpha');
    expect(await store.flushPendingBuilds()).toBe(true);
    expect((base.raw.builds.get('build_a') as Build).name).toBe('Synced A');
    expect(store.getStatus('build_a')).toMatchObject({ state: 'saved' });
  });

  it('replaceAllBuilds atomically replaces IDB (backup import / delete undo) and localStorage fallback', async () => {
    const a = dbBuild('build_a', 'Alpha');
    const b = dbBuild('build_b', 'Beta');
    const base = createMemoryBuildsBackend();
    await replaceAllBuildsInDb(base, [a, b], 'fresh');
    const spy = wrapBackend(base);
    const { map, storage } = memStorage();
    const hydrated = await hydrateBuildStore(env.data, env.index, { storage, idbBackend: spy.backend });
    const store = createHydratedBuildStore(hydrated, env.data, env.index);
    spy.calls.length = 0;
    store.deleteBuild('build_a');
    store.deleteBuild('build_b');
    await store.flushSave();
    expect(store.getBuilds()).toEqual([]);
    expect(base.raw.builds.size).toBe(0);
    // Undo restores the snapshot through replaceAllBuilds.
    const restored = await store.replaceAllBuilds([a, b]);
    expect(restored.ok).toBe(true);
    expect(spy.calls.at(-1)).toMatchObject({ clearBuilds: true, order: ['build_a', 'build_b'] });
    expect(spy.calls.at(-1)?.puts?.map((p) => p.id)).toEqual(['build_a', 'build_b']);
    expect(base.raw.builds.size).toBe(2);
    expect(base.raw.meta.get(BUILDS_DB_MIGRATION_KEY)).toMatchObject({ state: 'ready', source: 'restore', count: 2 });
    expect(store.getBuilds().map((x) => x.id)).toEqual(['build_a', 'build_b']);
    expect(map.has(BUILDS_STORAGE_KEY)).toBe(false);

    const local = memStorage();
    const fallbackStore = new BuildStore(
      { builds: [a], loadedAt: 1, needsInitialSave: false },
      env.data, env.index, local.storage,
    );
    const localResult = await fallbackStore.replaceAllBuilds([b]);
    expect(localResult.ok).toBe(true);
    expect((JSON.parse(local.map.get(BUILDS_STORAGE_KEY)!) as Build[]).map((x) => x.id)).toEqual(['build_b']);
    expect(fallbackStore.getBuilds().map((x) => x.id)).toEqual(['build_b']);
  });

  it('auto-snapshots at boot, throttles dedupe, prunes to the newest 3 and restores snapshots', async () => {
    const a = dbBuild('build_a', 'Alpha');
    const b = dbBuild('build_b', 'Beta');
    const base = createMemoryBuildsBackend();
    await replaceAllBuildsInDb(base, [a, b], 'fresh');
    const { storage } = memStorage();
    const hydrated = await hydrateBuildStore(env.data, env.index, { storage, idbBackend: base });
    const store = createHydratedBuildStore(hydrated, env.data, env.index);
    let snaps: BuildsSnapshot[] = [];
    await vi.waitFor(async () => {
      snaps = await store.listSnapshots();
      expect(snaps).toHaveLength(1);
    });
    expect(snaps[0]).toMatchObject({ reason: 'auto', label: 'Automatic', version: 1 });
    expect(snaps[0].builds.map((x) => x.id)).toEqual(['build_a', 'build_b']);
    expect(await store.runAutoSnapshot(snaps[0].createdAt + 1000)).toBeNull();
    store.updateBuild('build_a', (x) => ({ ...x, name: 'Alpha edited' }));
    await store.flushSave();
    // Changed content within the interval still skips (churn guard).
    expect(await store.runAutoSnapshot(snaps[0].createdAt + 1000)).toBeNull();
    expect(await store.listSnapshots()).toHaveLength(1);
    const auto2 = await store.runAutoSnapshot(snaps[0].createdAt + SNAPSHOT_AUTO_INTERVAL_MS + 1);
    expect(auto2).toMatchObject({ reason: 'auto' });
    expect(auto2?.builds.find((x) => x.id === 'build_a')?.name).toBe('Alpha edited');
    expect(await store.listSnapshots()).toHaveLength(2);

    const preDelete = await store.createSnapshot('before-delete-builds');
    expect(preDelete).toMatchObject({ reason: 'before-delete-builds', label: 'Before delete builds' });
    store.deleteBuild('build_a');
    store.deleteBuild('build_b');
    await store.flushSave();
    expect(store.getBuilds()).toEqual([]);
    expect(base.raw.builds.size).toBe(0);
    const afterDelete = await store.listSnapshots();
    expect(afterDelete).toHaveLength(3);
    expect(afterDelete.some((snap) => snap.id === preDelete!.id)).toBe(true);

    const restored = await store.replaceAllBuilds(restoreBuildsSnapshot(preDelete!));
    expect(restored.ok).toBe(true);
    expect(store.getBuilds().map((x) => x.id)).toEqual(['build_a', 'build_b']);
    expect((base.raw.builds.get('build_a') as Build).name).toBe('Alpha edited');
    expect(store.getStatus('build_a')).toMatchObject({ state: 'saved' });

    expect(await store.createSnapshot('before-restore')).not.toBeNull();
    const finalList = await store.listSnapshots();
    expect(finalList).toHaveLength(3);
    const times = finalList.map((snap) => snap.createdAt);
    expect([...times].sort((x, y) => y - x)).toEqual(times);
    expect(finalList.some((snap) => snap.id === preDelete!.id)).toBe(true);
    // LocalStorage fallback store reports no snapshots and never throws.
    const localStore = new BuildStore({ builds: [a], loadedAt: 1, needsInitialSave: false }, env.data, env.index, memStorage().storage);
    expect(await localStore.createSnapshot('before-import')).toBeNull();
    expect(await localStore.listSnapshots()).toEqual([]);
    expect(await localStore.runAutoSnapshot()).toBeNull();
  });
});

describe('v4.8 local durability core (journal, timers, recovery, delete undo, multi-tab)', () => {
  const env = testEnv();
  const dbBuild = (id: string, name = id): Build => {
    const b = createEmptyBuild(env.data.meta.snapshot, name);
    b.id = id;
    b.createdAt = '2026-01-01T00:00:00.000Z';
    b.updatedAt = '2026-01-01T00:00:00.000Z';
    return b;
  };
  function memStorage(initial: Record<string, string> = {}, failSetKeys: string[] = []) {
    const map = new Map<string, string>(Object.entries(initial));
    const storage: BuildsRawStorage = {
      get length() { return map.size; },
      key: (i) => Array.from(map.keys())[i] ?? null,
      getItem: (k) => (map.has(k) ? map.get(k)! : null),
      setItem: (k, v) => {
        if (failSetKeys.includes(k)) {
          const err = new Error('QuotaExceededError');
          err.name = 'QuotaExceededError';
          throw err;
        }
        map.set(k, v);
      },
      removeItem: (k) => { map.delete(k); },
    };
    return { map, storage };
  }
  function wrapBackend(base: MemoryBuildsBackend) {
    const calls: BuildsDbWriteBatch[] = [];
    let failures: unknown[] = [];
    let dropWrites = false;
    let commitCalls = 0;
    const backend: BuildsIdbBackend = {
      kind: 'memory',
      open: () => base.open(),
      readRaw: () => base.readRaw(),
      writeBatch: async (batch) => {
        calls.push(batch);
        if (failures.length > 0) {
          const err = failures.shift();
          if (err) throw err;
        }
        if (dropWrites) return;
        await base.writeBatch(batch);
      },
      readSnapshots: () => base.readSnapshots(),
      writeSnapshots: (records) => base.writeSnapshots(records),
      putSnapshots: (records) => base.putSnapshots!(records),
      deleteSnapshots: (ids) => base.deleteSnapshots!(ids),
      commitActiveTransactions: () => { commitCalls += 1; },
      clearBuildsAndMeta: () => base.clearBuildsAndMeta(),
      clearAll: () => base.clearAll(),
      close: () => base.close?.(),
    };
    return {
      backend, base, calls,
      fail: (...errs: unknown[]) => { failures = errs; },
      setDropWrites: (value: boolean) => { dropWrites = value; },
      commitCalls: () => commitCalls,
    };
  }
  function createFakeLocks() {
    const calls: Array<{ name: string; mode?: string }> = [];
    const tails = new Map<string, Promise<void>>();
    let active = 0;
    let maxActive = 0;
    const locks: LockManagerLike = {
      request<T>(
        name: string,
        options: { mode?: 'exclusive' | 'shared'; ifAvailable?: boolean },
        callback: () => T | Promise<T>,
      ): Promise<T> {
        calls.push({ name, ...(options.mode ? { mode: options.mode } : {}) });
        const prev = tails.get(name) ?? Promise.resolve();
        let release!: () => void;
        const gate = new Promise<void>((resolve) => { release = resolve; });
        const tail = prev.then(() => gate);
        tails.set(name, tail);
        return prev.then(async () => {
          active += 1;
          maxActive = Math.max(maxActive, active);
          try {
            return await callback();
          } finally {
            active -= 1;
            release();
            if (tails.get(name) === tail) tails.delete(name);
          }
        });
      },
    };
    return { locks, calls, maxActive: () => maxActive };
  }
  function createBroadcastHub() {
    interface Chan {
      listeners: Set<(event: { data: unknown }) => void>;
      addEventListener(type: string, listener: (event: { data: unknown }) => void): void;
      removeEventListener(type: string, listener: (event: { data: unknown }) => void): void;
      postMessage(message: unknown): void;
      close(): void;
    }
    const chans = new Set<Chan>();
    const factory = (_name: string): BroadcastChannelLike => {
      const listeners = new Set<(event: { data: unknown }) => void>();
      const ch: Chan = {
        listeners,
        addEventListener(type, listener) {
          if (type === 'message') listeners.add(listener);
        },
        removeEventListener(type, listener) {
          if (type === 'message') listeners.delete(listener);
        },
        postMessage(message) {
          for (const other of chans) {
            if (other === ch) continue;
            for (const listener of [...other.listeners]) {
              queueMicrotask(() => {
                try { listener({ data: message }); } catch { /* ignore */ }
              });
            }
          }
        },
        close() { chans.delete(ch); },
      };
      chans.add(ch);
      return ch;
    };
    return { factory, count: () => chans.size };
  }

  it('journal: crc/checksum validation, compaction, multi-tab preservation, ack trimming, bounds and quota safety', () => {
    const a = dbBuild('a', 'A');
    const b = dbBuild('b', 'B');
    expect(crc32Hex('hello')).toHaveLength(8);
    expect(crc32Hex('hello')).toBe(crc32Hex('hello'));
    expect(crc32Hex('hello')).not.toBe(crc32Hex('hello!'));
    const storage = memStorage();
    const state1 = writeBuildsJournalTab(storage.storage, 'tab1', {
      seq: 2,
      updatedAt: 100,
      order: ['a', 'b'],
      ops: [
        { kind: 'upsert', id: 'a', seq: 1, at: 90, build: { ...a, name: 'A1' } },
        { kind: 'upsert', id: 'a', seq: 2, at: 100, build: { ...a, name: 'A2' } },
        { kind: 'upsert', id: 'b', seq: 2, at: 100, build: b },
      ],
    });
    expect(state1?.tabs.tab1.ops).toHaveLength(2);
    expect(state1?.tabs.tab1.ops.find((op) => op.kind === 'upsert' && op.id === 'a')).toMatchObject({
      seq: 2, build: { name: 'A2' },
    });
    writeBuildsJournalTab(storage.storage, 'tab2', {
      seq: 1, updatedAt: 50, order: ['b'], ops: [{ kind: 'delete', id: 'b', seq: 1, at: 50 }],
    });
    const journal = readBuildsJournal(storage.storage)!;
    expect(Object.keys(journal.tabs).sort()).toEqual(['tab1', 'tab2']);
    expect(parseBuildsJournal(storage.storage.getItem(BUILDS_JOURNAL_KEY))?.checksum).toBe(journal.checksum);
    const tampered = JSON.parse(storage.storage.getItem(BUILDS_JOURNAL_KEY)!) as {
      tabs: { tab1: { ops: Array<{ build?: { name: string } }> } };
    };
    tampered.tabs.tab1.ops[0].build!.name = 'Tampered';
    expect(parseBuildsJournal(JSON.stringify(tampered))).toBeNull();
    expect(parseBuildsJournal('{bad json')).toBeNull();
    expect(parseBuildsJournal(JSON.stringify({ ...journal, checksum: '00000000' }))).toBeNull();
    expect(parseBuildsJournal(encodeBuildsJournal(journal.tabs, journal.updatedAt))).not.toBeNull();

    ackBuildsJournalTab(storage.storage, 'tab1', [{ id: 'a', seq: 2 }], 200);
    const afterAck = readBuildsJournal(storage.storage)!;
    expect(afterAck.tabs.tab1.ops.map((op) => (op.kind === 'replace' ? 'replace' : op.id))).toEqual(['b']);
    expect(afterAck.tabs.tab2.ops).toHaveLength(1);
    ackBuildsJournalTab(storage.storage, 'tab1', [{ id: 'b', seq: 2 }], 201);
    expect(readBuildsJournal(storage.storage)?.tabs.tab1).toBeUndefined();
    expect(readBuildsJournal(storage.storage)?.tabs.tab2).toBeDefined();
    clearBuildsJournal(storage.storage);
    expect(storage.map.has(BUILDS_JOURNAL_KEY)).toBe(false);

    const manyBuilds = Array.from({ length: 70 }, (_, i) => dbBuild(`m${i}`, `M${i}`));
    const manyOps: BuildsJournalOp[] = manyBuilds.map((build, i) => ({
      kind: 'upsert' as const, id: build.id, seq: i + 1, at: i,
      build: { ...build, name: `n${i}` },
    }));
    const bounded = buildJournalTabInput({
      seq: 80, updatedAt: 500, order: manyBuilds.map((build) => build.id), ops: manyOps, allBuilds: manyBuilds,
    });
    expect(bounded.ops).toHaveLength(1);
    expect(bounded.ops[0].kind).toBe('replace');
    const forced = buildJournalTabInput({
      seq: 90, updatedAt: 600, order: ['m0', 'm1', 'm2'],
      ops: compactJournalOps(manyOps.slice(0, 2)), allBuilds: manyBuilds, forceReplace: true,
    });
    expect(forced.ops).toHaveLength(1);
    expect(forced.ops[0].kind).toBe('replace');

    const later = { ...a, name: 'Newer base', updatedAt: '2026-01-02T00:00:00.000Z' };
    const stale = { ...a, name: 'Stale journal', updatedAt: '2026-01-01T00:00:00.000Z' };
    const applied = applyBuildsJournal([later, b], ['a', 'b'], {
      version: 1, updatedAt: 1, checksum: 'x',
      tabs: {
        t: {
          tab: 't', seq: 3, updatedAt: 1, order: ['a', 'c'],
          ops: [
            { kind: 'upsert', id: 'a', seq: 1, at: 1, build: stale },
            { kind: 'delete', id: 'b', seq: 2, at: 2 },
            { kind: 'upsert', id: 'c', seq: 3, at: 3, build: dbBuild('c', 'C') },
          ],
        },
      },
    });
    expect(applied.applied).toBe(true);
    expect(applied.builds.map((x) => x.id)).toEqual(['a', 'c']);
    expect(applied.builds[0].name).toBe('Newer base');
    const replaced = applyBuildsJournal([later, b], ['a', 'b'], {
      version: 1, updatedAt: 2, checksum: 'y',
      tabs: {
        t: {
          tab: 't', seq: 1, updatedAt: 1, order: ['c'],
          ops: [{ kind: 'replace', seq: 1, at: 1, builds: [dbBuild('c', 'C')] }],
        },
      },
    });
    expect(replaced.builds.map((x) => x.id)).toEqual(['c']);

    const blocked = memStorage({}, [BUILDS_JOURNAL_KEY]);
    expect(writeBuildsJournalTab(blocked.storage, 't', {
      seq: 1, updatedAt: 1, order: ['a'],
      ops: [{ kind: 'upsert', id: 'a', seq: 1, at: 1, build: a }],
    })).toBeNull();

    const markerStorage = memStorage();
    expect(readBuildsPriorStateMarker(markerStorage.storage)).toBeNull();
    expect(writeBuildsPriorStateMarker(markerStorage.storage, 2, 123)).toBe(true);
    expect(readBuildsPriorStateMarker(markerStorage.storage)).toEqual({
      version: 1, hadBuilds: true, count: 2, updatedAt: 123,
    });
    markerStorage.storage.setItem(BUILDS_STATE_MARKER_KEY, '{"version":1,"hadBuilds":"yes"}');
    expect(readBuildsPriorStateMarker(markerStorage.storage)).toBeNull();
    clearBuildsPriorStateMarker(markerStorage.storage);
    expect(markerStorage.map.has(BUILDS_STATE_MARKER_KEY)).toBe(false);
  });

  it('journal is written synchronously before debounce, trimmed only after IDB ack, and replayed at hydration', async () => {
    const a = dbBuild('a', 'Alpha');
    const base = createMemoryBuildsBackend();
    await replaceAllBuildsInDb(base, [a], 'fresh');
    const storage = memStorage();
    const hydrated = await hydrateBuildStore(env.data, env.index, {
      storage: storage.storage, idbBackend: base, now: () => 1000,
    });
    const store = createHydratedBuildStore(hydrated, env.data, env.index, { broadcastFactory: null });
    store.updateBuild('a', (x) => ({ ...x, name: 'Edited immediately' }));
    const pendingJournal = readBuildsJournal(storage.storage);
    expect(pendingJournal?.tabs[Object.keys(pendingJournal.tabs)[0]].ops).toHaveLength(1);
    expect((base.raw.builds.get('a') as Build).name).toBe('Alpha');
    expect(store.getStatus('a')).toMatchObject({ state: 'saving' });
    await store.flushSave();
    expect((base.raw.builds.get('a') as Build).name).toBe('Edited immediately');
    expect(readBuildsJournal(storage.storage)).toBeNull();
    expect(readBuildsPriorStateMarker(storage.storage)).toMatchObject({ hadBuilds: true, count: 1 });

    const reloaded = await hydrateBuildStore(env.data, env.index, {
      storage: storage.storage, idbBackend: base, now: () => 2000,
    });
    expect(reloaded.initial.builds[0].name).toBe('Edited immediately');

    // Corrupt journal checksum is ignored (does not throw or apply).
    storage.storage.setItem(BUILDS_JOURNAL_KEY, '{"version":1,"tabs":{"x":{"tab":"x"}},"checksum":"deadbeef"}');
    const ignored = await hydrateBuildStore(env.data, env.index, {
      storage: storage.storage, idbBackend: base, now: () => 3000,
    });
    expect(ignored.initial.builds[0].name).toBe('Edited immediately');
    store.dispose();
  });

  it('hydrate replays valid journal ops over IDB; interrupted write keeps journal until a verified retry', async () => {
    const a = dbBuild('a', 'Alpha');
    const b = dbBuild('b', 'Beta');
    const base = createMemoryBuildsBackend();
    await replaceAllBuildsInDb(base, [a], 'fresh');
    const storage = memStorage();
    writeBuildsJournalTab(storage.storage, 't1', {
      seq: 2, updatedAt: 2000, order: ['a', 'b'],
      ops: [
        { kind: 'upsert', id: 'a', seq: 1, at: 1900, build: { ...a, name: 'Edited', updatedAt: '2026-01-01T00:00:02.000Z' } },
        { kind: 'upsert', id: 'b', seq: 2, at: 2000, build: b },
      ],
    });
    const hydrated = await hydrateBuildStore(env.data, env.index, {
      storage: storage.storage, idbBackend: base, now: () => 5000,
    });
    expect(hydrated.mode).toBe('indexeddb');
    expect(hydrated.initial.builds.map((x) => x.id)).toEqual(['a', 'b']);
    expect(hydrated.initial.builds[0].name).toBe('Edited');
    expect(readBuildsJournal(storage.storage)).toBeNull();
    expect((base.raw.builds.get('a') as Build).name).toBe('Edited');
    expect(base.raw.meta.get(BUILDS_DB_ORDER_KEY)).toEqual(['a', 'b']);
    expect(readBuildsPriorStateMarker(storage.storage)).toMatchObject({ hadBuilds: true, count: 2 });

    const base2 = createMemoryBuildsBackend();
    await replaceAllBuildsInDb(base2, [a], 'fresh');
    const spy2 = wrapBackend(base2);
    spy2.fail(new Error('interrupted transaction'));
    const storage2 = memStorage();
    writeBuildsJournalTab(storage2.storage, 't1', {
      seq: 1, updatedAt: 2000, order: ['a'],
      ops: [{ kind: 'upsert', id: 'a', seq: 1, at: 1900, build: { ...a, name: 'Interrupted Edit', updatedAt: '2026-01-01T00:00:02.000Z' } }],
    });
    const hyd2 = await hydrateBuildStore(env.data, env.index, {
      storage: storage2.storage, idbBackend: spy2.backend, now: () => 6000,
    });
    expect(hyd2.initial.builds[0].name).toBe('Interrupted Edit');
    expect(hyd2.pendingInitial).not.toBeNull();
    expect(readBuildsJournal(storage2.storage)).not.toBeNull();
    expect((base2.raw.builds.get('a') as Build).name).toBe('Alpha');
    const store2 = createHydratedBuildStore(hyd2, env.data, env.index, { broadcastFactory: null });
    await store2.flushPendingBuilds();
    expect((base2.raw.builds.get('a') as Build).name).toBe('Interrupted Edit');
    expect(readBuildsJournal(storage2.storage)).toBeNull();
    store2.dispose();
  });

  it('debounces idle saves at 300ms and commits within the 1s max wait during continuous typing', async () => {
    expect(SAVE_DEBOUNCE_MS).toBe(300);
    expect(SAVE_MAX_WAIT_MS).toBe(1000);
    const a = dbBuild('a', 'Alpha');
    const base = createMemoryBuildsBackend();
    await replaceAllBuildsInDb(base, [a], 'fresh');
    const spy = wrapBackend(base);
    const storage = memStorage();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-29T00:00:00.000Z'));
    vi.stubGlobal('window', {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    });
    const store = createHydratedBuildStore(
      await hydrateBuildStore(env.data, env.index, { storage: storage.storage, idbBackend: spy.backend }),
      env.data, env.index, { broadcastFactory: null },
    );
    try {
      // Idle debounce resets on a second edit right before 300ms.
      store.updateBuild('a', (x) => ({ ...x, name: 'v0' }));
      await vi.advanceTimersByTimeAsync(299);
      store.updateBuild('a', (x) => ({ ...x, name: 'v1' }));
      await vi.advanceTimersByTimeAsync(299);
      expect(spy.calls).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(1);
      await store.flushPendingBuilds();
      expect(spy.calls).toHaveLength(1);
      expect((base.raw.builds.get('a') as Build).name).toBe('v1');
      expect(readBuildsJournal(storage.storage)).toBeNull();

      // Continuous edits every 200ms still commit at the 1s max-wait deadline.
      spy.calls.length = 0;
      vi.setSystemTime(new Date('2026-12-29T00:01:00.000Z'));
      store.updateBuild('a', (x) => ({ ...x, name: 'c0' }));
      for (let i = 1; i <= 4; i += 1) {
        await vi.advanceTimersByTimeAsync(200);
        store.updateBuild('a', (x) => ({ ...x, name: `c${i}` }));
      }
      // t = 800ms since first edit; idle deadline 1100ms, max deadline 1000ms.
      await vi.advanceTimersByTimeAsync(199);
      expect(spy.calls).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(1);
      await store.flushPendingBuilds();
      expect(spy.calls).toHaveLength(1);
      expect((base.raw.builds.get('a') as Build).name).toBe('c4');
      expect(readBuildsJournal(storage.storage)).toBeNull();
    } finally {
      store.dispose();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it('journal quota failure is non-fatal and readback verification keeps pending until a verified write', async () => {
    const a = dbBuild('a', 'Alpha');
    const base = createMemoryBuildsBackend();
    await replaceAllBuildsInDb(base, [a], 'fresh');
    const blockedStorage = memStorage({}, [BUILDS_JOURNAL_KEY]);
    const hydrated = await hydrateBuildStore(env.data, env.index, {
      storage: blockedStorage.storage, idbBackend: base,
    });
    const store = createHydratedBuildStore(hydrated, env.data, env.index, { broadcastFactory: null });
    expect(() => store.updateBuild('a', (x) => ({ ...x, name: 'No journal' }))).not.toThrow();
    expect(blockedStorage.map.has(BUILDS_JOURNAL_KEY)).toBe(false);
    expect(await store.flushSave()).toBe(true);
    expect((base.raw.builds.get('a') as Build).name).toBe('No journal');
    expect(store.getStatus('a')).toMatchObject({ state: 'saved' });
    store.dispose();

    const base2 = createMemoryBuildsBackend();
    await replaceAllBuildsInDb(base2, [a], 'fresh');
    const spy = wrapBackend(base2);
    const storage2 = memStorage();
    const store2 = createHydratedBuildStore(
      await hydrateBuildStore(env.data, env.index, { storage: storage2.storage, idbBackend: spy.backend }),
      env.data, env.index, { broadcastFactory: null },
    );
    spy.setDropWrites(true);
    store2.updateBuild('a', (x) => ({ ...x, name: 'Unverified' }));
    expect(readBuildsJournal(storage2.storage)).not.toBeNull();
    expect(await store2.flushSave()).toBe(false);
    expect(store2.getStatus('a')).toMatchObject({ state: 'error' });
    expect(readBuildsJournal(storage2.storage)).not.toBeNull();
    expect((base2.raw.builds.get('a') as Build).name).toBe('Alpha');
    spy.setDropWrites(false);
    expect(await store2.flushPendingBuilds()).toBe(true);
    expect((base2.raw.builds.get('a') as Build).name).toBe('Unverified');
    expect(readBuildsJournal(storage2.storage)).toBeNull();
    store2.dispose();
  });

  it('recovers the newest snapshot when DB is missing/empty or corrupt + prior marker (and preserves marker when none exists)', async () => {
    resetGlobalToastForTests();
    const a = dbBuild('a', 'Alpha');
    const b = dbBuild('b', 'Beta');
    // Fresh install: no marker, no snapshots -> normal empty init + marker count 0.
    {
      const freshBase = createMemoryBuildsBackend();
      const freshStorage = memStorage();
      const fresh = await hydrateBuildStore(env.data, env.index, {
        storage: freshStorage.storage, idbBackend: freshBase, now: () => 10,
      });
      expect(fresh.mode).toBe('indexeddb');
      expect(fresh.initial.builds).toEqual([]);
      expect(fresh.recovery ?? null).toBeNull();
      expect(readBuildsPriorStateMarker(freshStorage.storage)).toMatchObject({ hadBuilds: false, count: 0 });
      expect(getGlobalToastSnapshot()).toBeNull();
    }

    // Evicted builds DB (empty) + prior marker + valid snapshot -> automatic recovery (+ journal replay).
    {
      resetGlobalToastForTests();
      const base = createMemoryBuildsBackend();
      const snapshot = await createBuildsSnapshot(base, {
        builds: [a, b], reason: 'auto', now: 100, id: 'snap_recover',
      });
      await base.clearBuildsAndMeta(); // snapshots store preserved (separate DB semantics)
      const storage = memStorage();
      writeBuildsPriorStateMarker(storage.storage, 2, 50);
      writeBuildsJournalTab(storage.storage, 't1', {
        seq: 1, updatedAt: 200, order: ['a', 'b'],
        ops: [{ kind: 'upsert', id: 'a', seq: 1, at: 200, build: { ...a, name: 'Pending after snapshot', updatedAt: '2026-01-02T00:00:00.000Z' } }],
      });
      const hydrated = await hydrateBuildStore(env.data, env.index, {
        storage: storage.storage, idbBackend: base, now: () => 500,
      });
      expect(hydrated.mode).toBe('indexeddb');
      expect(hydrated.recovery).toMatchObject({ source: 'snapshot', snapshotId: snapshot!.id, count: 2 });
      expect(hydrated.initial.builds.map((x) => x.id)).toEqual(['a', 'b']);
      expect(hydrated.initial.builds[0].name).toBe('Pending after snapshot');
      expect(parseBuildsDbRaw(await base.readRaw()).status).toBe('ready');
      expect((base.raw.builds.get('a') as Build).name).toBe('Pending after snapshot');
      expect((base.raw.builds.get('b') as Build).name).toBe('Beta');
      expect(readBuildsJournal(storage.storage)).toBeNull();
      expect(readBuildsPriorStateMarker(storage.storage)).toMatchObject({ hadBuilds: true, count: 2 });
      expect(getGlobalToastSnapshot()).toMatchObject({ tone: 'info' });
      expect(getGlobalToastSnapshot()?.message).toMatch(/Recovered saved builds/);
    }

    // Corrupt builds DB + prior marker + valid snapshot -> corrupt raw backed up, snapshot recovered.
    {
      resetGlobalToastForTests();
      const corruptBase = createMemoryBuildsBackend();
      await createBuildsSnapshot(corruptBase, { builds: [a, b], reason: 'before-delete', now: 200, id: 'snap_corrupt' });
      corruptBase.raw.builds.set('a', a);
      corruptBase.raw.meta.set(BUILDS_DB_MIGRATION_KEY, makeBuildsDbMarker('ready', 'fresh', 1, 1));
      corruptBase.raw.meta.set(BUILDS_DB_ORDER_KEY, ['a', 'missing']);
      const storage = memStorage();
      writeBuildsPriorStateMarker(storage.storage, 1, 50);
      const hydrated = await hydrateBuildStore(env.data, env.index, {
        storage: storage.storage, idbBackend: corruptBase, now: () => 600,
      });
      expect(hydrated.mode).toBe('indexeddb');
      expect(hydrated.recovery).toMatchObject({ source: 'snapshot', snapshotId: 'snap_corrupt', count: 2 });
      expect(hydrated.initial.builds.map((x) => x.id)).toEqual(['a', 'b']);
      const backup = storage.map.get(BUILDS_CORRUPT_BACKUP_KEY);
      expect(backup).toContain('siralim-atlas-data-corrupt-backup');
      expect(parseBuildsDbRaw(await corruptBase.readRaw()).status).toBe('ready');
      expect(corruptBase.raw.builds.size).toBe(2);
      expect(getGlobalToastSnapshot()?.tone).toBe('info');
    }

    // Prior marker + empty/corrupt DB + no valid snapshot: stay empty, preserve marker;
    // corrupt raw is still never silently overwritten (falls back to localStorage with warning).
    {
      resetGlobalToastForTests();
      const emptyBase = createMemoryBuildsBackend();
      const storage = memStorage();
      writeBuildsPriorStateMarker(storage.storage, 2, 50);
      const hydrated = await hydrateBuildStore(env.data, env.index, {
        storage: storage.storage, idbBackend: emptyBase, now: () => 700,
      });
      expect(hydrated.mode).toBe('indexeddb');
      expect(hydrated.initial.builds).toEqual([]);
      expect(hydrated.recovery ?? null).toBeNull();
      expect(readBuildsPriorStateMarker(storage.storage)).toMatchObject({ hadBuilds: true, count: 2 });

      const corruptBase = createMemoryBuildsBackend({
        builds: [['a', a]],
        meta: [
          [BUILDS_DB_MIGRATION_KEY, makeBuildsDbMarker('ready', 'fresh', 1, 1)],
          [BUILDS_DB_ORDER_KEY, ['missing']],
        ],
      });
      const corruptStorage = memStorage();
      writeBuildsPriorStateMarker(corruptStorage.storage, 1, 50);
      const fallback = await hydrateBuildStore(env.data, env.index, {
        storage: corruptStorage.storage, idbBackend: corruptBase, now: () => 800,
      });
      expect(fallback.mode).toBe('localStorage');
      expect(fallback.warning).toMatch(/unreadable/i);
      expect(corruptBase.raw.builds.size).toBe(1);
      expect(readBuildsPriorStateMarker(corruptStorage.storage)).toMatchObject({ hadBuilds: true, count: 1 });
    }
  });

  it('intentional Delete builds updates marker so snapshots are not auto-restored; Delete everything clears marker/journal/snapshots', async () => {
    const a = dbBuild('a', 'Alpha');
    const base = createMemoryBuildsBackend();
    await replaceAllBuildsInDb(base, [a], 'fresh');
    const storage = memStorage();
    const hydrated = await hydrateBuildStore(env.data, env.index, {
      storage: storage.storage, idbBackend: base, now: () => 10,
    });
    const store = createHydratedBuildStore(hydrated, env.data, env.index, { broadcastFactory: null });
    await vi.waitFor(async () => expect(await store.listSnapshots()).toHaveLength(1));
    await store.createSnapshot('before-restore');
    store.deleteBuild('a');
    await store.flushSave();
    expect(readBuildsPriorStateMarker(storage.storage)).toMatchObject({ hadBuilds: false, count: 0 });
    expect(await listBuildsSnapshots(base)).toHaveLength(2);
    const reboot = await hydrateBuildStore(env.data, env.index, {
      storage: storage.storage, idbBackend: base, now: () => 20,
    });
    expect(reboot.initial.builds).toEqual([]);
    expect(reboot.recovery ?? null).toBeNull();
    expect(await listBuildsSnapshots(base)).toHaveLength(2);
    store.dispose();

    // Delete everything: marker/journal cleared by resetLocalData + builds/snapshots by clearBuildsDatabase.
    storage.storage.setItem(BUILDS_JOURNAL_KEY, '{}');
    resetLocalData(storage.storage as unknown as BackupStorage);
    expect(storage.map.has(BUILDS_STATE_MARKER_KEY)).toBe(false);
    expect(storage.map.has(BUILDS_JOURNAL_KEY)).toBe(false);
    expect(await clearBuildsDatabase(base)).toBe(true);
    expect(await listBuildsSnapshots(base)).toEqual([]);
    const afterDeleteAll = await hydrateBuildStore(env.data, env.index, {
      storage: storage.storage, idbBackend: base, now: () => 30,
    });
    expect(afterDeleteAll.initial.builds).toEqual([]);
    expect(afterDeleteAll.recovery ?? null).toBeNull();
  });

  it('deleteBuildWithUndo saves a Before delete snapshot, shows Undo action, and restores memory + IDB + marker', async () => {
    resetGlobalToastForTests();
    const a = dbBuild('a', 'Alpha');
    const b = dbBuild('b', 'Beta');
    const base = createMemoryBuildsBackend();
    await replaceAllBuildsInDb(base, [a, b], 'fresh');
    const storage = memStorage();
    const store = createHydratedBuildStore(
      await hydrateBuildStore(env.data, env.index, { storage: storage.storage, idbBackend: base }),
      env.data, env.index, { broadcastFactory: null },
    );
    try {
      expect(await store.deleteBuildWithUndo('a')).toBe(true);
      const snaps = await store.listSnapshots();
      const beforeDelete = snaps.find((snap) => snap.reason === 'before-delete');
      expect(beforeDelete).toMatchObject({ reason: 'before-delete', label: 'Before delete' });
      expect(beforeDelete?.builds.map((x) => x.id).sort()).toEqual(['a', 'b']);
      expect(store.getBuild('a')).toBeNull();
      expect(base.raw.builds.has('a')).toBe(false);
      expect(readBuildsPriorStateMarker(storage.storage)).toMatchObject({ hadBuilds: true, count: 1 });
      const toast = getGlobalToastSnapshot()!;
      expect(toast.message).toContain('Deleted');
      expect(toast.action).toMatchObject({ label: 'Undo', ariaLabel: 'Undo deleting Alpha' });
      expect(globalToastDurationMs(toast)).toBe(8000);
      toast.action!.onClick();
      await vi.waitFor(() => expect(store.getBuild('a')).not.toBeNull());
      await store.flushPendingBuilds();
      expect((base.raw.builds.get('a') as Build).name).toBe('Alpha');
      expect(base.raw.meta.get(BUILDS_DB_ORDER_KEY)).toEqual(['a', 'b']);
      expect(readBuildsPriorStateMarker(storage.storage)).toMatchObject({ hadBuilds: true, count: 2 });
      expect(readBuildsJournal(storage.storage)).toBeNull();
    } finally {
      store.dispose();
    }
  });

  it('delete Undo restores a cloud-tombstoned build under a fresh local id (no broken sync loop)', async () => {
    resetGlobalToastForTests();
    const a = dbBuild('a', 'Alpha');
    const base = createMemoryBuildsBackend();
    await replaceAllBuildsInDb(base, [a], 'fresh');
    const storage = memStorage({
      [IRU_CLOUD_SYNC_STORAGE_KEY]: JSON.stringify({
        version: 1,
        accountId: 'acc',
        builds: { a: { version: 2, hash: '', serverUpdatedAt: '2026-01-01T00:00:00.000Z', deleted: true } },
        conflicts: {},
      }),
    });
    const store = createHydratedBuildStore(
      await hydrateBuildStore(env.data, env.index, { storage: storage.storage, idbBackend: base }),
      env.data, env.index, { broadcastFactory: null },
    );
    try {
      await store.deleteBuildWithUndo('a');
      const toast = getGlobalToastSnapshot()!;
      toast.action!.onClick();
      await vi.waitFor(() => {
        const restored = store.getBuilds()[0];
        expect(restored?.name).toBe('Alpha');
        expect(restored?.id).not.toBe('a');
      });
      await store.flushPendingBuilds();
      const restored = store.getBuilds()[0];
      expect(restored.id).toMatch(/^build_/);
      expect(base.raw.builds.has('a')).toBe(false);
      expect(base.raw.builds.has(restored.id)).toBe(true);
      expect(readBuildsPriorStateMarker(storage.storage)).toMatchObject({ hadBuilds: true, count: 1 });
    } finally {
      store.dispose();
    }
    // Direct helper: original id kept without a tombstone / collision; new id on collision.
    expect(resolveRestoredBuildAfterDelete(a, new Set(), memStorage().storage)).toBe(a);
    const colliding = resolveRestoredBuildAfterDelete(a, new Set(['a']), memStorage().storage, 1234);
    expect(colliding.id).not.toBe('a');
    expect(colliding.updatedAt).toBe(new Date(1234).toISOString());
  });

  it('multi-tab: stale tab merges against live DB, preserves concurrent additions, broadcasts refresh, same-build uses newer updatedAt', async () => {
    const a = dbBuild('a', 'Alpha');
    const base = createMemoryBuildsBackend();
    await replaceAllBuildsInDb(base, [a], 'fresh');
    const storage = memStorage();
    const fakeLocks = createFakeLocks();
    const hub = createBroadcastHub();
    const hydratedA = await hydrateBuildStore(env.data, env.index, {
      storage: storage.storage, idbBackend: base, locks: fakeLocks.locks,
    });
    const hydratedB = await hydrateBuildStore(env.data, env.index, {
      storage: storage.storage, idbBackend: base, locks: fakeLocks.locks,
    });
    const storeA = createHydratedBuildStore(hydratedA, env.data, env.index, {
      locks: fakeLocks.locks, broadcastFactory: hub.factory, tabId: 'tabA',
    });
    const storeB = createHydratedBuildStore(hydratedB, env.data, env.index, {
      locks: fakeLocks.locks, broadcastFactory: hub.factory, tabId: 'tabB',
    });
    try {
      const fromB = storeB.createBuild('From B');
      await storeB.flushSave();
      await vi.waitFor(() => expect(storeA.getBuild(fromB.id)?.name).toBe('From B'));

      storeA.updateBuild('a', (x) => ({ ...x, name: 'Alpha edited A' }));
      const fromB2 = storeB.createBuild('Second B');
      await storeB.flushSave();
      await storeA.flushSave();
      const raw = await base.readRaw();
      const rawOrder = raw.order as string[];
      expect(rawOrder).toHaveLength(3);
      expect(new Set(rawOrder)).toEqual(new Set(['a', fromB.id, fromB2.id]));
      expect(raw.records).toHaveLength(3);
      expect(parseBuildsDbRaw(raw).status).toBe('ready');
      expect((raw.records.find((r) => r.id === 'a')?.value as Build).name).toBe('Alpha edited A');
      expect(raw.records.find((r) => r.id === fromB.id)).toBeDefined();
      expect(raw.records.find((r) => r.id === fromB2.id)).toBeDefined();
      expect([...rawOrder].sort()).toEqual(raw.records.map((r) => r.id).sort());
      expect(fakeLocks.calls.some((c) => c.name === BUILDS_LOCK_NAME && c.mode === 'exclusive')).toBe(true);
      expect(fakeLocks.maxActive()).toBe(1);

      // Dirty edits in a receiving tab survive a remote refresh (rebased on top of DB).
      storeA.updateBuild('a', (x) => ({ ...x, name: 'Dirty A pending' }));
      const fromB3 = storeB.createBuild('Third B');
      await storeB.flushSave();
      await vi.waitFor(() => expect(storeA.getBuild(fromB3.id)?.name).toBe('Third B'));
      expect(storeA.getBuild('a')?.name).toBe('Dirty A pending');
      await storeA.flushSave();
      const raw2 = await base.readRaw();
      expect((raw2.records.find((r) => r.id === 'a')?.value as Build).name).toBe('Dirty A pending');
      expect(raw2.records.find((r) => r.id === fromB3.id)).toBeDefined();
      expect(parseBuildsDbRaw(raw2).status).toBe('ready');
    } finally {
      storeA.dispose();
      storeB.dispose();
    }
    expect(hub.count()).toBe(0);

    // Same-build conflict: newer updatedAt wins deterministically, stale pending is dropped/acked.
    const base2 = createMemoryBuildsBackend();
    await replaceAllBuildsInDb(base2, [a], 'fresh');
    const storage2 = memStorage();
    const hA = await hydrateBuildStore(env.data, env.index, { storage: storage2.storage, idbBackend: base2 });
    const hB = await hydrateBuildStore(env.data, env.index, { storage: storage2.storage, idbBackend: base2 });
    const sA = createHydratedBuildStore(hA, env.data, env.index, { broadcastFactory: null });
    const sB = createHydratedBuildStore(hB, env.data, env.index, { broadcastFactory: null });
    const nowSpy = vi.spyOn(Date, 'now');
    try {
      nowSpy.mockReturnValue(Date.parse('2026-12-29T00:00:01.000Z'));
      sA.updateBuild('a', (x) => ({ ...x, name: 'A older' }));
      nowSpy.mockReturnValue(Date.parse('2026-12-29T00:00:02.000Z'));
      sB.updateBuild('a', (x) => ({ ...x, name: 'B newer' }));
      await sB.flushSave();
      expect((base2.raw.builds.get('a') as Build).name).toBe('B newer');
      await sA.flushSave();
      const raw = await base2.readRaw();
      expect((raw.records.find((r) => r.id === 'a')?.value as Build).name).toBe('B newer');
      expect(sA.getBuild('a')?.name).toBe('B newer');
      expect(sA.getStatus('a')).toMatchObject({ state: 'saved' });
      expect(readBuildsJournal(storage2.storage)).toBeNull();
    } finally {
      nowSpy.mockRestore();
      sA.dispose();
      sB.dispose();
    }
  });

  it('multi-tab: hydration/fresh-init runs under Web Lock, never clears a non-empty DB, and store ops use locks + commitActive', async () => {
    const base = createMemoryBuildsBackend();
    const storage = memStorage();
    const locks = createFakeLocks();
    const hub = createBroadcastHub();
    const spy = wrapBackend(base);
    let sync = false;
    const asyncBackend: BuildsIdbBackend = {
      ...spy.backend,
      writeBatch: async (batch) => {
        if (sync) await Promise.resolve();
        await spy.backend.writeBatch(batch);
      },
    };
    const [h1, h2] = await Promise.all([
      hydrateBuildStore(env.data, env.index, {
        storage: storage.storage, idbBackend: asyncBackend, locks: locks.locks, now: () => 1,
      }),
      hydrateBuildStore(env.data, env.index, {
        storage: storage.storage, idbBackend: asyncBackend, locks: locks.locks, now: () => 2,
      }),
    ]);
    expect(h1.mode).toBe('indexeddb');
    expect(h2.mode).toBe('indexeddb');
    expect(h1.initial.builds).toEqual([]);
    expect(h2.initial.builds).toEqual([]);
    expect(spy.calls.filter((c) => c.clearBuilds)).toHaveLength(0);
    expect(locks.maxActive()).toBe(1);

    const store = createHydratedBuildStore(h1, env.data, env.index, {
      locks: locks.locks, broadcastFactory: hub.factory, tabId: 'tab1',
    });
    try {
      const b = store.createBuild('First tab build');
      await store.flushSave();
      const h3 = await hydrateBuildStore(env.data, env.index, {
        storage: storage.storage, idbBackend: asyncBackend, locks: locks.locks, now: () => 3,
      });
      expect(h3.initial.builds.map((x) => x.id)).toEqual([b.id]);
      expect(spy.calls.filter((c) => c.clearBuilds)).toHaveLength(0);

      const lockCallsBefore = locks.calls.length;
      store.updateBuild(b.id, (x) => ({ ...x, name: 'Locked edit' }));
      await store.flushSave();
      await store.createSnapshot('before-restore');
      store.deleteBuild(b.id);
      await store.flushSave();
      await store.replaceAllBuilds([b]);
      const newLockCalls = locks.calls.slice(lockCallsBefore);
      expect(newLockCalls.length).toBeGreaterThanOrEqual(4);
      for (const call of newLockCalls) {
        expect(call.name).toBe(BUILDS_LOCK_NAME);
        expect(call.mode).toBe('exclusive');
      }
      expect(spy.commitCalls()).toBe(0);
      store.commitActiveTransactions();
      expect(spy.commitCalls()).toBe(1);
    } finally {
      store.dispose();
    }
  });

  it('localStorage fallback mode persists without writing or double-applying a journal', async () => {
    const a = dbBuild('a', 'Alpha');
    const storage = memStorage();
    const store = new BuildStore(
      { builds: [a], loadedAt: 1, needsInitialSave: false },
      env.data, env.index, storage.storage, { broadcastFactory: null },
    );
    store.updateBuild('a', (x) => ({ ...x, name: 'Fallback edit' }));
    expect(storage.map.has(BUILDS_JOURNAL_KEY)).toBe(false);
    expect(await store.flushSave()).toBe(true);
    expect(storage.map.has(BUILDS_JOURNAL_KEY)).toBe(false);
    expect((JSON.parse(storage.storage.getItem(BUILDS_STORAGE_KEY)!) as Build[])[0].name).toBe('Fallback edit');
    store.dispose();
  });

  it('toast supports optional action + accessible label and auto-dismiss durations', () => {
    resetGlobalToastForTests();
    let clicks = 0;
    const withAction = showGlobalToast('Deleted one.', {
      action: { label: 'Undo', ariaLabel: 'Undo deleting one', onClick: () => { clicks += 1; } },
      durationMs: 7000,
    });
    expect(getGlobalToastSnapshot()).toMatchObject({
      message: 'Deleted one.',
      action: { label: 'Undo', ariaLabel: 'Undo deleting one' },
      durationMs: 7000,
    });
    expect(globalToastDurationMs(withAction)).toBe(7000);
    expect(globalToastDurationMs(showGlobalToast('Info'))).toBe(6000);
    expect(globalToastDurationMs(showGlobalToast('Err', { tone: 'error' }))).toBe(8000);
    expect(globalToastDurationMs(showGlobalToast('Action', { action: { label: 'Undo', onClick: () => {} } }))).toBe(8000);
    const replacement = showGlobalToast('Replaced');
    dismissGlobalToast(withAction.id);
    expect(getGlobalToastSnapshot()?.id).toBe(replacement.id);
    dismissGlobalToast(replacement.id);
    expect(getGlobalToastSnapshot()).toBeNull();
    expect(clicks).toBe(0);
    resetGlobalToastForTests();
  });
});

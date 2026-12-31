import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppData, Build, SharedBuildRecord } from '../../../lib/types';
import { createEmptyBuild } from '../../../lib/build';
import { buildIndexes } from '../../../lib/sim/dataCore';
import { DEFAULT_SIM_OPTIONS, type SimOptions } from '../../../lib/sim/types';
import { ENEMY_BENCHMARK_LABEL } from '../../../lib/sim/optimizerBenchmarks';
import { evaluateBuild } from '../../../lib/sim/evaluate';
import { clearCompareEvaluationCache, evaluateCompareBuild } from '../../../lib/sim/compareEvaluate';
import { numbersHandoffForPick } from '../compare/arenaModel';
import { testData, testIndex } from '../../playbook/playbookTestFixtures';
import {
  clearStoredNumbersScenario, extractScenarioPatch, numbersScenarioStorageKey, readNumbersRouteSelection,
  readStoredNumbersScenario, resolveInitialNumbersScenario, resolveNumbersPick, suggestNumbersAutoPick,
  writeStoredNumbersScenario,
} from './numbersScenario';
import { evaluateBenchmarkLadder, suggestBenchmarkLadder } from './runContext';

const data = testData;
const index = testIndex;

function makeBuild(id = 'test-numbers-build'): Build {
  const build = createEmptyBuild(data.meta.snapshot, 'Auto-pick test build');
  build.id = id;
  const creatures = data.creatures.filter((c) => c.hasStats && c.baseStats && c.sprite && !c.id.startsWith('creature:test')).slice(0, 6);
  expect(creatures.length).toBeGreaterThanOrEqual(6);
  build.party = build.party.map((slot, i) => ({ ...slot, creatureId: creatures[i]?.id ?? null }));
  return build;
}

function baseOptions(patch: Partial<SimOptions> = {}): SimOptions {
  return { ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 5, ...patch };
}

function fakeRecord(patch: Partial<SharedBuildRecord> = {}): SharedBuildRecord {
  return {
    id: 'shared:test-record', slug: 'test-record', name: 'Test record', buildName: 'Test record',
    specId: null, specName: 'Any specialization', anySpec: true, stage: 'unknown', stageLabel: '', rd: null,
    experimental: false, tags: [], author: 'Tester', credit: 'Tester', description: '', ...patch,
  } as SharedBuildRecord;
}

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    clear() { map.clear(); },
    getItem(key: string) { return map.has(key) ? map.get(key)! : null; },
    key(i: number) { return [...map.keys()][i] ?? null; },
    removeItem(key: string) { map.delete(key); },
    setItem(key: string, value: string) { map.set(key, String(value)); },
  };
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('Numbers scenario auto-pick and route selection', () => {
  it('picks one deterministic context-relevant library scenario with fit/why/hints and stage/rd hints', () => {
    const build = makeBuild();
    const auto = suggestNumbersAutoPick({ baseOptions: baseOptions(), build, data, index });
    const again = suggestNumbersAutoPick({ baseOptions: baseOptions(), build, data, index });
    expect(auto.spec).toEqual(again.spec);
    expect(auto.options).toEqual(again.options);
    expect(auto.reasons).toEqual(again.reasons);
    expect(auto.spec.kind).toBe('library');
    expect(auto.pick.effectiveKind).toBe('library');
    expect(auto.options.scenario).toBe('library');
    expect(typeof auto.options.scenarioId).toBe('string');
    expect(auto.options.scenarioId).toBeTruthy();
    expect(auto.pick.libraryDef?.id).toBe(auto.options.scenarioId);
    expect(auto.fitScore).toBeGreaterThanOrEqual(0);
    expect(auto.fitScore!).toBeLessThanOrEqual(100);
    expect(auto.fit?.total).toBe(auto.fitScore);
    expect(auto.matchWhy?.length ?? 0).toBeGreaterThan(0);
    expect(auto.changeHints?.length ?? 0).toBeGreaterThan(0);
    expect(auto.options).toMatchObject({ encounter: null, enemyLevel: null, horizon: 5, gearMode: 'benchmark' });
    expect(auto.reasons.join(' ')).toMatch(/Fit \d+|party mix|Goal/i);
    expect(auto.label.length).toBeGreaterThan(0);
    expect(auto.detail.length).toBeGreaterThan(0);

    const gate = suggestNumbersAutoPick({
      baseOptions: baseOptions(), build, data, index, record: fakeRecord({ stage: 'gotg', stageLabel: 'Gate of the Gods', rd: 240 }),
    });
    expect(gate.spec.kind).toBe('library');
    expect(String(gate.options.scenarioId)).toMatch(/^gate:/);
    expect(gate.options.scenario).toBe('library');
    expect(gate.reasons.join(' ')).toMatch(/Gate/i);
    expect(gate.pick.isProxy).toBe(true);
    expect(gate.pick.caveats.join(' ')).toMatch(/approximat/i);
    expect(gate.fitScore).toBeGreaterThanOrEqual(0);

    const rd = suggestNumbersAutoPick({
      baseOptions: baseOptions(), build, data, index, record: fakeRecord({ rd: 180, tags: [], stage: 'unknown' }),
    });
    expect(rd.spec.kind).toBe('library');
    expect(rd.options.scenarioId).toMatch(/^realm:/);
    const def = rd.pick.libraryDef!;
    expect(def.category).toBe('realm');
    expect(def.realmDepth).toBeGreaterThanOrEqual(100);
    expect(def.realmDepth).toBeLessThanOrEqual(240);
    expect(rd.options.realmDepth).toBe(def.realmDepth);
    expect(rd.reasons.join(' ')).toMatch(/RD 180/i);
    const highRd = suggestNumbersAutoPick({
      baseOptions: baseOptions(), build, data, index, record: fakeRecord({ rd: 300, tags: [], stage: 'unknown' }),
    });
    expect(highRd.spec.kind).toBe('library');
    expect(highRd.pick.libraryDef).toBeTruthy();
    expect(highRd.fitScore).toBeGreaterThanOrEqual(0);
    expect(highRd.reasons.join(' ')).toMatch(/RD 300|Fit/i);
  });

  it('builds/evaluates the 3-check benchmark ladder and falls back to enemy attack when library is empty', () => {
    const build = makeBuild();
    const opts = baseOptions({ scenario: 'library', scenarioId: 'realm:pack:amalgam-gardens:rd64', realmDepth: 64 });
    const suggestions = suggestBenchmarkLadder({ data, index, baseOptions: opts, currentLabel: 'Target', targetRd: 64, targetLevel: 100 });
    expect(suggestions.map((s) => s.id)).toEqual(['target', 'boss', 'anchor']);
    expect(suggestions.every((s) => s.label.length > 0)).toBe(true);
    expect(suggestions[0].spec?.kind).toBe('library');
    expect(suggestions[2].label).toMatch(/Anchor depth/i);
    const checks = evaluateBenchmarkLadder({
      build, data, index, baseOptions: opts, suggestions, currentScenarioId: 'realm:pack:amalgam-gardens:rd64',
    });
    expect(checks).toHaveLength(3);
    for (const check of checks) {
      expect(['PASS', 'FAIL', 'N/A']).toContain(check.status);
      if (check.evaluated) expect(typeof check.pass).toBe('boolean');
    }
    expect(checks.some((c) => c.evaluated)).toBe(true);

    // Fallback ladder (no index) still labels gate/proxy scenarios as proxy templates.
    const fallback = suggestBenchmarkLadder({ data, baseOptions: opts });
    expect(fallback.map((s) => s.id)).toEqual(['target', 'boss', 'anchor']);
    const boss = fallback.find((s) => s.id === 'boss')!;
    expect(boss.def?.category).toBe('gate');
    expect(boss.readiness).toBe('proxy');
    expect(boss.isProxy).toBe(true);

    const noLibData: AppData = { ...data, scenarios: { ...data.scenarios, scenarios: [] } };
    const auto = suggestNumbersAutoPick({ baseOptions: baseOptions(), build, data: noLibData, index: buildIndexes(noLibData) });
    expect(auto.spec.kind).toBe('enemy-attack');
    expect(auto.pick.effectiveKind).toBe('enemy-attack');
    expect(auto.options.scenario).toBe('custom');
    expect(auto.options.encounter?.label).toBe(ENEMY_BENCHMARK_LABEL);
    expect(auto.options.encounter?.waves?.[0]?.length).toBeGreaterThan(0);
    expect(auto.reasons.join(' ')).toMatch(/Enemy attack|enemy/i);
  });

  it('resolves explicit dummy/enemy/library/current picks and rejects unknown/profile-only ids', () => {
    const base = baseOptions({ horizon: 7, scenario: 'library', scenarioId: 'realm:family:luckmantria' });
    const dummy = resolveNumbersPick({ kind: 'dummy' }, base, data, index)!;
    expect(dummy.options).toMatchObject({ scenario: 'dummy', scenarioId: null, encounter: null, horizon: 7 });
    expect(dummy.pick?.effectiveKind).toBe('dummy');
    const enemy = resolveNumbersPick({ kind: 'enemy-attack' }, base, data, index)!;
    expect(enemy.options.scenario).toBe('custom');
    expect(enemy.options.encounter?.label).toBe(ENEMY_BENCHMARK_LABEL);
    const lib = resolveNumbersPick({ kind: 'library', id: 'realm:family:luckmantria' }, base, data, index)!;
    expect(lib.options).toMatchObject({ scenario: 'library', scenarioId: 'realm:family:luckmantria' });
    expect(lib.pick?.label).toMatch(/Luckmantria/i);
    const current = resolveNumbersPick({ kind: 'current' }, base, data, index)!;
    expect(current.pick).toBeNull();
    expect(current.options).toMatchObject({ scenarioId: 'realm:family:luckmantria', horizon: 7 });
    expect(resolveNumbersPick({ kind: 'library', id: 'library:does-not-exist' }, base, data, index)).toBeNull();
    expect(resolveNumbersPick({ kind: 'library', id: 'falsegod:loid-prime' }, base, data, index)).toBeNull();
  });

  it('reads pick keys/objects/patch/query route selections and honors route > stored manual > auto', () => {
    expect(readNumbersRouteSelection(null, '')).toBeNull();
    expect(readNumbersRouteSelection({ notice: 'Saved from Optimize' }, '')).toBeNull();
    expect(readNumbersRouteSelection({ scenarioPick: { kind: 'library', id: 'realm:family:luckmantria' } }, '')).toEqual({
      kind: 'pick', spec: { kind: 'library', id: 'realm:family:luckmantria' }, reasons: ['Applied scenario from the Compare link.'],
    });
    expect(readNumbersRouteSelection({ scenarioSpec: 'enemy-attack' }, '')?.kind).toBe('pick');
    expect(readNumbersRouteSelection({ pick: 'dummy' }, '')).toMatchObject({ kind: 'pick', spec: { kind: 'dummy' } });
    expect(readNumbersRouteSelection({ scenario: 'library:realm:family:luckmantria' }, '')).toMatchObject({
      kind: 'pick', spec: { kind: 'library', id: 'realm:family:luckmantria' },
    });
    expect(readNumbersRouteSelection({ scenario: { kind: 'library', id: 'realm:pack:amalgam-gardens:rd64' } }, '')).toMatchObject({
      kind: 'pick', spec: { kind: 'library', id: 'realm:pack:amalgam-gardens:rd64' },
    });
    expect(readNumbersRouteSelection({ scenario: { scenario: 'library', scenarioId: 'realm:family:luckmantria', horizon: 3, gearMode: 'max' } }, ''))
      .toMatchObject({ kind: 'options', patch: { scenario: 'library', scenarioId: 'realm:family:luckmantria', horizon: 3, gearMode: 'max' } });
    expect(readNumbersRouteSelection({ simOptions: { ...DEFAULT_SIM_OPTIONS, scenario: 'dummy', horizon: 4 } }, ''))
      .toMatchObject({ kind: 'options', patch: { scenario: 'dummy', horizon: 4 } });
    expect(readNumbersRouteSelection({ scenarioSet: { picks: [{ kind: 'library', id: 'realm:family:luckmantria' }] } }, '')).toMatchObject({ kind: 'pick' });
    expect(readNumbersRouteSelection({}, '?scenario=library&scenarioId=realm:family:luckmantria')).toMatchObject({
      kind: 'pick', spec: { kind: 'library', id: 'realm:family:luckmantria' },
    });
    expect(readNumbersRouteSelection({}, '?pick=enemy-attack')).toMatchObject({ kind: 'pick', spec: { kind: 'enemy-attack' } });
    expect(readNumbersRouteSelection({}, '?scenario=dummy')).toMatchObject({ kind: 'pick', spec: { kind: 'dummy' } });
    expect(readNumbersRouteSelection({ scenario: 'not-a-scenario' }, '?scenario=nonsense')).toBeNull();
    expect(readNumbersRouteSelection({ scenario: 42 }, '')).toBeNull();
    expect(readNumbersRouteSelection({ scenario: { scenario: 'library', scenarioId: '' } }, '')).toBeNull();

    const build = makeBuild('build-order');
    const base = baseOptions();
    const viaRoute = resolveInitialNumbersScenario({
      baseOptions: base, build, buildId: build.id, data, index,
      routeState: { scenarioPick: { kind: 'library', id: 'realm:family:luckmantria' }, notice: 'Opened from Compare' },
    });
    expect(viaRoute).toMatchObject({ source: 'link', routeApplied: true });
    expect(viaRoute.options).toMatchObject({ scenario: 'library', scenarioId: 'realm:family:luckmantria' });
    expect(viaRoute.reasons.join(' ')).toMatch(/Compare link/i);
    const viaOptions = resolveInitialNumbersScenario({
      baseOptions: base, build, buildId: build.id, data, index,
      routeState: { scenario: { scenario: 'dummy', horizon: 3, gearMode: 'max' } },
    });
    expect(viaOptions.source).toBe('link');
    expect(viaOptions.options).toMatchObject({ scenario: 'dummy', horizon: 3, gearMode: 'max' });
    const badRoute = resolveInitialNumbersScenario({
      baseOptions: base, build, buildId: build.id, data, index,
      routeState: { scenario: { scenario: 'library', scenarioId: '' } },
    });
    expect(badRoute).toMatchObject({ source: 'auto' });
    expect(badRoute.options.scenario).toBe('library');
  });

  it('restores full Compare scenario options from the Numbers handoff and matches Compare evaluation', () => {
    const build = makeBuild('build-handoff');
    const wanted: SimOptions = {
      ...DEFAULT_SIM_OPTIONS,
      scenario: 'library',
      scenarioId: 'realm:family:luckmantria',
      horizon: 7,
      level: 120,
      gearMode: 'max',
      baseline: { guildBonuses: true, mastery: false, knowledge: true, personality: false },
      objective: 'no-loss',
      difficulty: 3,
      instability: 2,
    };
    const handoff = numbersHandoffForPick(
      { key: 'library:realm:family:luckmantria', spec: { kind: 'library', id: 'realm:family:luckmantria' } },
      wanted,
    );
    const resolved = resolveInitialNumbersScenario({
      baseOptions: baseOptions(), build, buildId: build.id, data, index,
      routeState: handoff.state, search: handoff.search,
    });
    expect(resolved.source).toBe('link');
    expect(resolved.options).toMatchObject({
      scenario: 'library', scenarioId: 'realm:family:luckmantria', horizon: 7, level: 120, gearMode: 'max',
      baseline: wanted.baseline, objective: 'no-loss', difficulty: 3, instability: 2,
    });
    clearCompareEvaluationCache(index);
    const numbers = evaluateBuild(build, data, index, resolved.options, 'numbers');
    const compare = evaluateCompareBuild(build, data, index, resolved.options, 'compare');
    expect(compare.result).not.toBeNull();
    expect(compare.result!.expected.totalDamage).toBe(numbers.expected.totalDamage);
    expect(compare.result!.expected.teamHpRemainingPct).toBe(numbers.expected.teamHpRemainingPct);
    expect(compare.result!.expected.ttkTurns).toBe(numbers.expected.ttkTurns);
    expect(compare.result!.worst.totalDamage).toBe(numbers.worst.totalDamage);
    const urlOnly = resolveInitialNumbersScenario({
      baseOptions: baseOptions(), build, buildId: build.id, data, index, search: handoff.search,
    });
    expect(urlOnly.options).toMatchObject({ scenario: 'library', scenarioId: 'realm:family:luckmantria', horizon: 7, gearMode: 'max', objective: 'no-loss' });
  });

  it('remembers manual picks per build in sessionStorage and ignores corrupt payloads or missing window', () => {
    const storage = memoryStorage();
    vi.stubGlobal('window', { sessionStorage: storage });
    const build = makeBuild('build-session');
    const manualOptions = baseOptions({ scenario: 'library', scenarioId: 'realm:family:luckmantria', horizon: 6, level: 100, realmDepth: 75 });
    writeStoredNumbersScenario(build.id, { source: 'manual', options: manualOptions, label: 'Luckmantria' });
    expect(storage.getItem(numbersScenarioStorageKey(build.id))).toBeTruthy();
    expect(readStoredNumbersScenario(build.id)).toMatchObject({
      source: 'manual', patch: { scenarioId: 'realm:family:luckmantria' },
    });
    expect(extractScenarioPatch(manualOptions)).toEqual({
      scenario: 'library', scenarioId: 'realm:family:luckmantria', encounter: null, enemyLevel: null, realmDepth: 75, level: 100,
    });
    const kept = resolveInitialNumbersScenario({ baseOptions: baseOptions(), build, buildId: build.id, data, index });
    expect(kept.source).toBe('manual');
    expect(kept.options).toMatchObject({ scenario: 'library', scenarioId: 'realm:family:luckmantria', horizon: 5 });
    const link = resolveInitialNumbersScenario({
      baseOptions: baseOptions(), build, buildId: build.id, data, index, routeState: { scenarioPick: 'dummy' },
    });
    expect(link).toMatchObject({ source: 'link', options: { scenario: 'dummy' } });
    writeStoredNumbersScenario(build.id, { source: 'manual', options: { ...manualOptions, horizon: 8 } });
    expect(readStoredNumbersScenario(build.id)?.patch.scenarioId).toBe('realm:family:luckmantria');
    clearStoredNumbersScenario(build.id);
    expect(readStoredNumbersScenario(build.id)).toBeNull();
    const auto = resolveInitialNumbersScenario({ baseOptions: baseOptions(), build, buildId: build.id, data, index });
    expect(auto.source).toBe('auto');
    expect(auto.options.scenario).toBe('library');
    expect(auto.options.scenarioId).toBeTruthy();
    expect(auto.fitScore).toBeGreaterThanOrEqual(0);

    const badKey = numbersScenarioStorageKey('bad-build');
    storage.setItem(badKey, '{not json');
    expect(readStoredNumbersScenario('bad-build')).toBeNull();
    storage.setItem(badKey, JSON.stringify({ source: 'manual', patch: { scenario: 'library', scenarioId: '' } }));
    expect(readStoredNumbersScenario('bad-build')).toBeNull();
    storage.setItem(badKey, JSON.stringify({ source: 'manual', patch: { scenario: 'custom', encounter: { waves: [] } } }));
    expect(readStoredNumbersScenario('bad-build')).toBeNull();
    storage.setItem(badKey, JSON.stringify({ source: 'other', patch: { scenario: 'dummy' } }));
    expect(readStoredNumbersScenario('bad-build')).toBeNull();
    storage.setItem(badKey, JSON.stringify({ source: 'link', patch: { scenario: 'custom', encounter: { label: ENEMY_BENCHMARK_LABEL, waves: [[{ creatureId: 'creature:x' }]] } } }));
    expect(readStoredNumbersScenario('bad-build')).toMatchObject({
      source: 'link', patch: { scenario: 'custom', encounter: { label: ENEMY_BENCHMARK_LABEL } },
    });
    vi.unstubAllGlobals();

    const ssrBuild = makeBuild('build-ssr');
    const resolved = resolveInitialNumbersScenario({ baseOptions: baseOptions(), build: ssrBuild, buildId: ssrBuild.id, data, index });
    expect(resolved.options.scenario).toBe('library');
    expect(resolved.pick?.effectiveKind).toBe('library');
    expect(resolved.reasons.length).toBeGreaterThan(0);
    expect(() => writeStoredNumbersScenario(ssrBuild.id, { source: 'manual', options: resolved.options })).not.toThrow();
    expect(() => clearStoredNumbersScenario(ssrBuild.id)).not.toThrow();
  });
});

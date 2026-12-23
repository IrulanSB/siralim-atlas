// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppData, Build, SharedBuildRecord } from '../../../lib/types';
import { createEmptyBuild } from '../../../lib/build';
import { buildIndexes } from '../../../lib/sim/dataCore';
import { DEFAULT_SIM_OPTIONS, type SimOptions } from '../../../lib/sim/types';
import { ENEMY_BENCHMARK_LABEL } from '../../../lib/sim/optimizerBenchmarks';
import {
  clearStoredNumbersScenario,
  extractScenarioPatch,
  numbersScenarioStorageKey,
  readNumbersRouteSelection,
  readStoredNumbersScenario,
  resolveInitialNumbersScenario,
  resolveNumbersPick,
  suggestNumbersAutoPick,
  writeStoredNumbersScenario,
} from './numbersScenario';
import { evaluateBenchmarkLadder, suggestBenchmarkLadder } from './runContext';

function readShard<T>(name: string): T {
  const url = new URL(`../../../../public/data/${name}.json`, import.meta.url);
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T;
}

const data: AppData = {
  meta: readShard('meta'), creatures: readShard('creatures'), traits: readShard('traits'), materials: readShard('materials'),
  spells: readShard('spells'), specs: readShard('specs'), perks: readShard('perks'), relics: readShard('relics'),
  cards: readShard('cards'), artifactMods: readShard('artifactMods'), gemProps: readShard('gemProps'),
  reference: readShard('reference'), rules: readShard('rules'), sharedBuilds: readShard('sharedBuilds'),
  scenarios: readShard('scenarios'),
};
const index = buildIndexes(data);

function makeBuild(id = 'test-numbers-build'): Build {
  const build = createEmptyBuild(data.meta.snapshot, 'Auto-pick test build');
  build.id = id;
  const creatures = data.creatures.filter((c) => c.hasStats && c.baseStats && c.sprite && !c.id.startsWith('creature:test')).slice(0, 6);
  expect(creatures.length).toBeGreaterThanOrEqual(6);
  build.party = build.party.map((slot, i) => ({
    ...slot,
    creatureId: creatures[i]?.id ?? null,
  }));
  return build;
}

function baseOptions(patch: Partial<SimOptions> = {}): SimOptions {
  return { ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 5, ...patch };
}

function fakeRecord(patch: Partial<SharedBuildRecord> = {}): SharedBuildRecord {
  return {
    id: 'shared:test-record',
    slug: 'test-record',
    name: 'Test record',
    buildName: 'Test record',
    specId: null,
    specName: 'Any specialization',
    anySpec: true,
    stage: 'unknown',
    stageLabel: '',
    rd: null,
    experimental: false,
    tags: [],
    author: 'Tester',
    credit: 'Tester',
    description: '',
    ...patch,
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

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Numbers scenario auto-pick', () => {
  it('picks one context-relevant library scenario with engine fit score / why / change hints', () => {
    const build = makeBuild();
    const auto = suggestNumbersAutoPick({ baseOptions: baseOptions(), build, data, index });
    expect(auto.spec.kind).toBe('library');
    expect(auto.pick.effectiveKind).toBe('library');
    expect(auto.options.scenario).toBe('library');
    const id = auto.options.scenarioId;
    expect(typeof id).toBe('string');
    expect(id).toBeTruthy();
    expect(auto.pick.libraryDef?.id).toBe(id);
    // Build-context picker returns a 0–100 fit score, Why lines and Change hints.
    expect(typeof auto.fitScore).toBe('number');
    expect(auto.fitScore!).toBeGreaterThanOrEqual(0);
    expect(auto.fitScore!).toBeLessThanOrEqual(100);
    expect(auto.fit?.total).toBe(auto.fitScore);
    expect(auto.matchWhy?.length ?? 0).toBeGreaterThan(0);
    expect(auto.changeHints?.length ?? 0).toBeGreaterThan(0);
    expect(auto.options.encounter).toBeNull();
    expect(auto.options.enemyLevel).toBeNull();
    expect(auto.reasons.join(' ')).toMatch(/Fit \d+|party mix|Goal/i);
    expect(auto.label.length).toBeGreaterThan(0);
    expect(auto.detail.length).toBeGreaterThan(0);
    // Picked options keep caller simulation settings.
    expect(auto.options.horizon).toBe(5);
    expect(auto.options.gearMode).toBe('benchmark');
  });

  it('is deterministic for identical inputs', () => {
    const build = makeBuild();
    const a = suggestNumbersAutoPick({ baseOptions: baseOptions(), build, data, index });
    const b = suggestNumbersAutoPick({ baseOptions: baseOptions(), build, data, index });
    expect(a.spec).toEqual(b.spec);
    expect(a.options).toEqual(b.options);
    expect(a.reasons).toEqual(b.reasons);
  });

  it('uses shared-origin stage hints for Gate proxy and tested RD for the nearest realm pack', () => {
    const build = makeBuild();
    const gate = suggestNumbersAutoPick({
      baseOptions: baseOptions(),
      build,
      data,
      index,
      record: fakeRecord({ stage: 'gotg', stageLabel: 'Gate of the Gods', rd: 240 }),
    });
    expect(gate.spec.kind).toBe('library');
    expect(String(gate.options.scenarioId)).toMatch(/^gate:/);
    expect(gate.options.scenario).toBe('library');
    expect(gate.reasons.join(' ')).toMatch(/Gate/i);
    expect(gate.pick.isProxy).toBe(true);
    expect(gate.pick.caveats.length).toBeGreaterThan(0);
    expect(gate.pick.caveats.join(' ')).toMatch(/approximat/i);
    expect(gate.fitScore).toBeGreaterThanOrEqual(0);

    const rd = suggestNumbersAutoPick({
      baseOptions: baseOptions(),
      build,
      data,
      index,
      record: fakeRecord({ rd: 180, tags: [], stage: 'unknown' }),
    });
    expect(rd.spec.kind).toBe('library');
    const libId = rd.options.scenarioId ?? '';
    expect(libId).toMatch(/^realm:/);
    const def = rd.pick.libraryDef!;
    expect(def.category).toBe('realm');
    // Engine target RD 180 picks the nearest realm pack / labeled proxy depth pack (no fixed RD 64 default).
    expect(def.realmDepth).toBeGreaterThanOrEqual(100);
    expect(def.realmDepth).toBeLessThanOrEqual(240);
    expect(rd.options.realmDepth).toBe(def.realmDepth);
    expect(rd.reasons.join(' ')).toMatch(/RD 180/i);
    expect(rd.fitScore).toBeGreaterThanOrEqual(0);

    // Tested RD 300 with no explicit Gate goal picks a library scenario via the engine context fit
    // (never the fixed legacy RD 64 default) and reports the Target RD 300 reasoning / fit score.
    const highRd = suggestNumbersAutoPick({
      baseOptions: baseOptions(),
      build,
      data,
      index,
      record: fakeRecord({ rd: 300, tags: [], stage: 'unknown' }),
    });
    expect(highRd.spec.kind).toBe('library');
    expect(highRd.pick.libraryDef).toBeTruthy();
    expect(highRd.fitScore).toBeGreaterThanOrEqual(0);
    expect(highRd.reasons.join(' ')).toMatch(/RD 300|Fit/i);
  });

  it('builds the 3-check engine benchmark ladder (target · boss/Nether · anchor) and evaluates pass/fail', () => {
    const build = makeBuild();
    const opts = baseOptions({ scenario: 'library', scenarioId: 'realm:pack:amalgam-gardens:rd64', realmDepth: 64 });
    const suggestions = suggestBenchmarkLadder({
      data, index, baseOptions: opts, currentLabel: 'Target', targetRd: 64, targetLevel: 100,
    });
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
  });

  it('falls back to the Enemy attack benchmark when the scenario library is empty', () => {
    const build = makeBuild();
    const noLibData: AppData = {
      ...data,
      scenarios: { ...data.scenarios, scenarios: [] },
    };
    const noLibIndex = buildIndexes(noLibData);
    const auto = suggestNumbersAutoPick({ baseOptions: baseOptions(), build, data: noLibData, index: noLibIndex });
    expect(auto.spec.kind).toBe('enemy-attack');
    expect(auto.pick.effectiveKind).toBe('enemy-attack');
    expect(auto.options.scenario).toBe('custom');
    expect(auto.options.encounter?.label).toBe(ENEMY_BENCHMARK_LABEL);
    expect(auto.options.encounter?.waves?.[0]?.length).toBeGreaterThan(0);
    expect(auto.reasons.join(' ')).toMatch(/Enemy attack|enemy/i);
  });

  it('resolves explicit pick specs (dummy, enemy attack, library, current)', () => {
    const build = makeBuild();
    const base = baseOptions({ horizon: 7, scenario: 'library', scenarioId: 'realm:family:luckmantria' });

    const dummy = resolveNumbersPick({ kind: 'dummy' }, base, data, index)!;
    expect(dummy.options.scenario).toBe('dummy');
    expect(dummy.options.scenarioId).toBeNull();
    expect(dummy.options.encounter).toBeNull();
    expect(dummy.options.horizon).toBe(7);
    expect(dummy.pick?.effectiveKind).toBe('dummy');

    const enemy = resolveNumbersPick({ kind: 'enemy-attack' }, base, data, index)!;
    expect(enemy.options.scenario).toBe('custom');
    expect(enemy.options.encounter?.label).toBe(ENEMY_BENCHMARK_LABEL);

    const lib = resolveNumbersPick({ kind: 'library', id: 'realm:family:luckmantria' }, base, data, index)!;
    expect(lib.options.scenario).toBe('library');
    expect(lib.options.scenarioId).toBe('realm:family:luckmantria');
    expect(lib.pick?.label).toMatch(/Luckmantria/i);

    const current = resolveNumbersPick({ kind: 'current' }, base, data, index)!;
    expect(current.pick).toBeNull();
    expect(current.options.scenarioId).toBe('realm:family:luckmantria');
    expect(current.options.horizon).toBe(7);

    // Unknown/profile-only picks resolve to null instead of silently applying.
    expect(resolveNumbersPick({ kind: 'library', id: 'library:does-not-exist' }, base, data, index)).toBeNull();
    expect(resolveNumbersPick({ kind: 'library', id: 'falsegod:loid-prime' }, base, data, index)).toBeNull();
    void build;
  });
});

describe('Numbers route selection ("Compare in this scenario" handoff)', () => {
  it('reads pick keys, pick objects, option patches and query parameters', () => {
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
    const opts = readNumbersRouteSelection({ scenario: { scenario: 'library', scenarioId: 'realm:family:luckmantria', horizon: 3, gearMode: 'max' } }, '');
    expect(opts).toMatchObject({ kind: 'options', patch: { scenario: 'library', scenarioId: 'realm:family:luckmantria', horizon: 3, gearMode: 'max' } });
    const full = readNumbersRouteSelection({ simOptions: { ...DEFAULT_SIM_OPTIONS, scenario: 'dummy', horizon: 4 } }, '');
    expect(full).toMatchObject({ kind: 'options', patch: { scenario: 'dummy', horizon: 4 } });
    expect(readNumbersRouteSelection({ scenarioSet: { picks: [{ kind: 'library', id: 'realm:family:luckmantria' }] } }, '')).toMatchObject({ kind: 'pick' });
    expect(readNumbersRouteSelection({}, '?scenario=library&scenarioId=realm:family:luckmantria')).toMatchObject({
      kind: 'pick', spec: { kind: 'library', id: 'realm:family:luckmantria' },
    });
    expect(readNumbersRouteSelection({}, '?pick=enemy-attack')).toMatchObject({ kind: 'pick', spec: { kind: 'enemy-attack' } });
    expect(readNumbersRouteSelection({}, '?scenario=dummy')).toMatchObject({ kind: 'pick', spec: { kind: 'dummy' } });
    expect(readNumbersRouteSelection({ scenario: 'not-a-scenario' }, '?scenario=nonsense')).toBeNull();
    expect(readNumbersRouteSelection({ scenario: 42 }, '')).toBeNull();
    expect(readNumbersRouteSelection({ scenario: { scenario: 'library', scenarioId: '' } }, '')).toBeNull();
  });

  it('honors route scenario first, then stored manual choice, then auto-pick', () => {
    const build = makeBuild('build-order');
    const base = baseOptions();

    // 1) Explicit route (Compare handoff) wins on first load.
    const viaRoute = resolveInitialNumbersScenario({
      baseOptions: base,
      build,
      buildId: build.id,
      data,
      index,
      routeState: { scenarioPick: { kind: 'library', id: 'realm:family:luckmantria' }, notice: 'Opened from Compare' },
    });
    expect(viaRoute.source).toBe('link');
    expect(viaRoute.routeApplied).toBe(true);
    expect(viaRoute.options.scenario).toBe('library');
    expect(viaRoute.options.scenarioId).toBe('realm:family:luckmantria');
    expect(viaRoute.reasons.join(' ')).toMatch(/Compare link/i);

    // Option-patch route applies all provided settings safely.
    const viaOptions = resolveInitialNumbersScenario({
      baseOptions: base,
      build,
      buildId: build.id,
      data,
      index,
      routeState: { scenario: { scenario: 'dummy', horizon: 3, gearMode: 'max' } },
    });
    expect(viaOptions.source).toBe('link');
    expect(viaOptions.options.scenario).toBe('dummy');
    expect(viaOptions.options.horizon).toBe(3);
    expect(viaOptions.options.gearMode).toBe('max');

    // A malformed route falls back to auto-pick.
    const badRoute = resolveInitialNumbersScenario({
      baseOptions: base,
      build,
      buildId: build.id,
      data,
      index,
      routeState: { scenario: { scenario: 'library', scenarioId: '' } },
    });
    expect(badRoute.source).toBe('auto');
    expect(badRoute.options.scenario).toBe('library');
  });

  it('remembers a manual picker choice per build in sessionStorage and never lets auto-pick override it', () => {
    const storage = memoryStorage();
    vi.stubGlobal('window', { sessionStorage: storage });
    const build = makeBuild('build-session');
    const manualOptions = baseOptions({ scenario: 'library', scenarioId: 'realm:family:luckmantria', horizon: 6, level: 100, realmDepth: 75 });
    writeStoredNumbersScenario(build.id, { source: 'manual', options: manualOptions, label: 'Luckmantria' });
    expect(storage.getItem(numbersScenarioStorageKey(build.id))).toBeTruthy();
    const stored = readStoredNumbersScenario(build.id);
    expect(stored?.source).toBe('manual');
    expect(stored?.patch.scenarioId).toBe('realm:family:luckmantria');
    expect(extractScenarioPatch(manualOptions)).toEqual({
      scenario: 'library',
      scenarioId: 'realm:family:luckmantria',
      encounter: null,
      enemyLevel: null,
      realmDepth: 75,
      level: 100,
    });

    // Fresh Numbers load in the same session keeps the manual choice (not default auto-pick).
    const kept = resolveInitialNumbersScenario({ baseOptions: baseOptions(), build, buildId: build.id, data, index });
    expect(kept.source).toBe('manual');
    expect(kept.options.scenario).toBe('library');
    expect(kept.options.scenarioId).toBe('realm:family:luckmantria');
    // Latest global settings still win for non-scenario settings.
    expect(kept.options.horizon).toBe(5);

    // Compare link still overrides the stored manual choice.
    const link = resolveInitialNumbersScenario({
      baseOptions: baseOptions(),
      build,
      buildId: build.id,
      data,
      index,
      routeState: { scenarioPick: 'dummy' },
    });
    expect(link.source).toBe('link');
    expect(link.options.scenario).toBe('dummy');

    // Changing settings while manual keeps the stored scenario patch fresh.
    writeStoredNumbersScenario(build.id, { source: 'manual', options: { ...manualOptions, horizon: 8 } });
    expect(readStoredNumbersScenario(build.id)?.patch.scenarioId).toBe('realm:family:luckmantria');

    clearStoredNumbersScenario(build.id);
    expect(readStoredNumbersScenario(build.id)).toBeNull();
    const auto = resolveInitialNumbersScenario({ baseOptions: baseOptions(), build, buildId: build.id, data, index });
    expect(auto.source).toBe('auto');
    expect(auto.options.scenario).toBe('library');
    expect(typeof auto.options.scenarioId).toBe('string');
    expect(auto.options.scenarioId).toBeTruthy();
    expect(auto.fitScore).toBeGreaterThanOrEqual(0);
  });

  it('ignores corrupt or invalid stored session payloads', () => {
    const storage = memoryStorage();
    vi.stubGlobal('window', { sessionStorage: storage });
    const key = numbersScenarioStorageKey('bad-build');
    storage.setItem(key, '{not json');
    expect(readStoredNumbersScenario('bad-build')).toBeNull();
    storage.setItem(key, JSON.stringify({ source: 'manual', patch: { scenario: 'library', scenarioId: '' } }));
    expect(readStoredNumbersScenario('bad-build')).toBeNull();
    storage.setItem(key, JSON.stringify({ source: 'manual', patch: { scenario: 'custom', encounter: { waves: [] } } }));
    expect(readStoredNumbersScenario('bad-build')).toBeNull();
    storage.setItem(key, JSON.stringify({ source: 'other', patch: { scenario: 'dummy' } }));
    expect(readStoredNumbersScenario('bad-build')).toBeNull();
    storage.setItem(key, JSON.stringify({ source: 'link', patch: { scenario: 'custom', encounter: { label: ENEMY_BENCHMARK_LABEL, waves: [[{ creatureId: 'creature:x' }]] } } }));
    const ok = readStoredNumbersScenario('bad-build');
    expect(ok?.source).toBe('link');
    expect(ok?.patch.scenario).toBe('custom');
    expect(ok?.patch.encounter?.label).toBe(ENEMY_BENCHMARK_LABEL);
  });

  it('without window/sessionStorage still resolves the auto-pick safely', () => {
    const build = makeBuild('build-ssr');
    const resolved = resolveInitialNumbersScenario({ baseOptions: baseOptions(), build, buildId: build.id, data, index });
    expect(resolved.options.scenario).toBe('library');
    expect(resolved.pick?.effectiveKind).toBe('library');
    expect(resolved.reasons.length).toBeGreaterThan(0);
    expect(() => writeStoredNumbersScenario(build.id, { source: 'manual', options: resolved.options })).not.toThrow();
    expect(() => clearStoredNumbersScenario(build.id)).not.toThrow();
  });
});

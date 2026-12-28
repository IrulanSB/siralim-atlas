// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createEmptyBuild } from '../build';
import { coverageOptionsSignature, myBuildEntry, sharedBuildEntry } from '../compare';
import type { CompareColumn } from '../compareReport';
import type { AppData, Build, Creature, SharedBuildRecord, Trait } from '../types';
import {
  ARCHETYPE_BY_ID, ARCHETYPE_DEFS, ARCHETYPE_IDS, BUILTIN_POOLS, FAMILY_NAMES, ORIGIN_IDS, THEME_IDS,
  archetypeReadiness, archetypeTraitMatches, creatureMatchesArchetype, creatureMatchesPool, creatureUnlockRd,
  customPoolFromNames, poolTraitAllowed, resolveCandidatePool, themeForMode, themeTraitMatches, traitOwnerIds,
} from './candidatePools';
import type { ArchetypeId, CandidateMode, ThemeId } from './candidatePools';
import {
  COMPARE_PROFILE_PRIMARY_KEYS, buildCompareOverview, clearCompareEvaluationCache, compareEvalCacheKey,
  compareEvaluationCacheSize, compareOptionsSignature, computeScenarioOutcome, evaluateCompareBuild,
  evaluateScenarioOutcome, getCachedCompareEvaluation, keyNumberRowsForProfile, losingMetricsForIndex,
  mechanismsFromMetrics,
} from './compareEvaluate';
import {
  COMPARE_MAX_SCENARIO_PICKS, DEFAULT_GATE_DIFFICULTY, DEFAULT_MIDGAME_PACK_ID, DEFAULT_MIDGAME_PACK_LABEL,
  buildOptionsForLibraryPick, classifyCurrentScenario, createAutoScenarioPlan, encodeScenarioPlanWire,
  extractCompareBuildSignal, gatePickId, parsePickKey, parseScenarioPlanWire, pickKeyOf, pickNearestRealmPack,
  resolveCompareScenarioPlan, scenarioDefIsSimulatable, suggestCompareScenarios,
} from './compareScenarios';
import type { CompareBuildSignal, CompareScenarioPickSpec, CompareScenarioPlan } from './compareScenarios';
import { buildIndexes } from './dataCore';
import { evaluateBuild } from './evaluate';
import { ENEMY_BENCHMARK_LABEL, buildEnemyBenchmarkOptions, selectEnemyAttackBenchmark } from './optimizerBenchmarks';
import { normalizeSimOptions } from './settings';
import { DEBUFF_STATUS_IDS } from './statusRegistry';
import { DEFAULT_SIM_OPTIONS } from './types';
import type { RngMode, SimMetrics, SimOptions, SimResult } from './types';

const shardCache = new Map<string, unknown>();
function readShard<T>(name: string): T {
  if (!shardCache.has(name)) {
    const url = new URL(`../../../public/data/${name}.json`, import.meta.url);
    shardCache.set(name, JSON.parse(fs.readFileSync(url, 'utf8')));
  }
  return shardCache.get(name) as T;
}

const data: AppData = {
  meta: readShard('meta'), creatures: readShard('creatures'), traits: readShard('traits'), materials: readShard('materials'),
  spells: readShard('spells'), specs: readShard('specs'), perks: readShard('perks'), relics: readShard('relics'),
  cards: readShard('cards'), artifactMods: readShard('artifactMods'), gemProps: readShard('gemProps'),
  reference: readShard('reference'), rules: readShard('rules'), sharedBuilds: readShard('sharedBuilds'),
  scenarios: readShard('scenarios'),
};
const index = buildIndexes(data);

let buildSeq = 0;
function makeBuild(name: string, creatures: string[], extra: Partial<Build> = {}): Build {
  const b = createEmptyBuild(data.meta.snapshot, name);
  b.id = extra.id ?? `build_${buildSeq++}`;
  b.specializationId = 'spec:evoker';
  creatures.forEach((cid, i) => { if (b.party[i]) b.party[i].creatureId = cid; });
  return { ...b, ...extra, id: b.id, name };
}

function evalOpts(overrides: Partial<SimOptions> = {}): SimOptions {
  return normalizeSimOptions({ ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 3, ...overrides });
}
function baseOpts(overrides: Partial<SimOptions> = {}): SimOptions {
  return normalizeSimOptions({ ...DEFAULT_SIM_OPTIONS, level: 77, horizon: 6, ...overrides });
}
function opts(overrides: Partial<SimOptions> = {}): SimOptions { return evalOpts(overrides); }

function numericMetrics(m: SimMetrics): Omit<SimMetrics, 'log' | 'trace'> {
  const { log: _log, trace: _trace, ...rest } = m;
  return rest;
}

function statBlock(value: number) {
  return { health: 100, attack: 10, intelligence: 10, defense: 10, speed: value };
}

interface FakeOpts {
  rng?: RngMode;
  dmg: number;
  best?: number;
  worst?: number;
  ttk?: number | null;
  surv?: number;
  taken?: number;
  deaths?: number;
  heal?: number;
  enemyHp?: number;
  speed?: number;
  clear?: boolean;
  waves?: number;
  wavesCleared?: number;
  raw?: number;
  overkill?: number;
  extra?: Partial<SimMetrics>;
}

function fakeMetric(o: FakeOpts): SimMetrics {
  const dmg = o.dmg;
  return {
    rng: o.rng ?? 'expected',
    totalDamage: dmg,
    rawDamage: o.raw ?? dmg,
    overkillDamage: o.overkill ?? 0,
    damagePerTurn: [dmg],
    perTurn: [],
    ttkTurns: o.ttk === undefined ? 3 : o.ttk,
    ...(o.clear ? { clearTurns: o.ttk === undefined ? 3 : o.ttk } : {}),
    targetHp: 5000,
    enemyHpRemainingPct: o.enemyHp ?? 0,
    damageTaken: o.taken ?? 100,
    healingDone: o.heal ?? 0,
    teamHpRemainingPct: o.surv ?? 100,
    deaths: o.deaths ?? 0,
    firstActor: 'Hero',
    allyOrder: ['Hero'],
    breakdown: [{ source: 'Attack', kind: 'attack', amount: dmg, pct: 100 }],
    log: [],
    combatants: [{
      side: 'ally', name: 'Hero', klass: 'Chaos', slot: 0,
      base: statBlock(o.speed ?? 100), final: statBlock(o.speed ?? 100),
      maxHp: 100, hpRemaining: 100, spellGems: [], artifact: null, traits: [],
    }],
    ...(o.clear && o.waves != null ? { waves: o.waves, wavesCleared: o.wavesCleared ?? o.waves } : {}),
    ...(o.extra ?? {}),
  };
}

function fakeResult(o: FakeOpts): SimResult {
  const expected = fakeMetric({ ...o, rng: 'expected' });
  const best = fakeMetric({ ...o, rng: 'best', dmg: o.best ?? o.dmg });
  const worst = fakeMetric({ ...o, rng: 'worst', dmg: o.worst ?? o.dmg });
  const coverage = {
    total: 10, modeled: 8, pct: 80, entries: [], ignored: [],
    exact: 8, approx: 0, unmodeled: 2,
    clauses: { exact: 8, approx: 0, unmodeled: 2 },
    tierCounts: { exact: 8, approx: 0, unmodeled: 2 },
    exactPct: 80, modeledPct: 80, approxPct: 0,
  };
  return {
    expected, best, worst,
    bounds: { low: worst.totalDamage, high: best.totalDamage },
    coverage,
    enemyCoverage: o.clear ? { ...coverage, total: 4, modeled: 3, pct: 75, ignored: ['Unmodeled enemy thing'] } : { ...coverage, total: 0, modeled: 0, pct: 0, ignored: [] },
    assumptions: [],
    options: opts({ scenario: o.clear ? 'library' : 'dummy' }),
  };
}

function columnsOf(entries: { key: string; name: string; result: SimResult | null; error?: string | null; empty?: boolean }[]): CompareColumn[] {
  return entries.map((e) => ({
    key: e.key, name: e.name, result: e.result,
    error: e.error ?? null, empty: e.empty ?? false,
  }));
}

const EMPTY_EXTRAS = {
  fusionCount: 0, anointmentCount: 0, relicCount: 0, netherTraitCount: 0, artifactTraitCount: 0, creatureCount: 0, missing: [],
};

function makeRecord(id: string, slug: string, build: Build, overrides: Partial<SharedBuildRecord> = {}): SharedBuildRecord {
  return {
    id, slug, submissionId: null,
    name: overrides.name ?? slug,
    buildName: overrides.buildName ?? build.name,
    specId: overrides.specId ?? build.specializationId,
    specName: overrides.specName ?? 'Evoker',
    anySpec: overrides.anySpec ?? false,
    stage: overrides.stage ?? 'unknown',
    stageLabel: overrides.stageLabel ?? 'Stage not stated',
    rd: overrides.rd ?? null,
    experimental: overrides.experimental ?? false,
    tags: overrides.tags ?? [],
    author: overrides.author ?? 'Author',
    credit: overrides.credit ?? 'Author',
    description: '',
    reviewer: 'Reviewer',
    reviewedAt: '2026-01-01T00:00:00.000Z',
    approvedAt: '2026-01-01T00:00:00.000Z',
    publishedRevision: overrides.publishedRevision ?? 1,
    provenanceNote: '',
    build,
    extras: EMPTY_EXTRAS,
    ...overrides,
  };
}

function withLibrary(records: SharedBuildRecord[]): AppData {
  return { ...data, sharedBuilds: { ...data.sharedBuilds, meta: { ...data.sharedBuilds.meta, count: records.length }, builds: records } };
}

function signalOf(record: SharedBuildRecord, overrideData: AppData = data): CompareBuildSignal {
  const idx = buildIndexes(overrideData);
  return extractCompareBuildSignal(sharedBuildEntry(record), overrideData, idx);
}

function emptySignal(overrides: Partial<CompareBuildSignal> = {}): CompareBuildSignal {
  const baseBuild = makeBuild('Empty', []);
  const entry = myBuildEntry(baseBuild);
  return {
    entryKey: entry.key, buildId: entry.build.id, source: 'mine', name: 'Saved',
    hasCreatures: false, partySize: 0, missingPlanItems: ['Party creatures'], errors: [], warnings: [],
    fingerprint: 'fp', specId: 'spec:evoker', specName: 'Evoker', originRecord: null, hasSharedOrigin: false,
    testedRd: null, stage: null, stageLabel: null, tags: [], experimental: false, author: null, revision: null,
    ascensionAllSpecs: false, families: [], races: [], creatureNames: [],
    ...overrides,
  };
}

const angelBuild = () => makeBuild('Angels', ['creature:aegis-angel', 'creature:angel-soulslayer']);
const abomBuild = () => makeBuild('Aboms', ['creature:abomination-brute', 'creature:abomination-volatile']);
const unicornBuild = () => makeBuild('Unicorns', ['creature:pegasus', 'creature:unicorn-consecrator']);
const makeMakeUnicorn = () => makeBuild('Unicorn 2', ['creature:unicorn-firewalker', 'creature:unicorn-consecrator']);

function pickKeys(picks: CompareScenarioPickSpec[]): string[] {
  return picks.map(pickKeyOf);
}

const creature = (name: string): Creature => {
  const c = data.creatures.find((x) => x.name === name);
  if (!c) throw new Error(`Missing creature ${name}`);
  return c;
};
const statted = data.creatures.filter((c) => !!c.baseStats);
function emptyBuild(): Build { return createEmptyBuild(data.meta.snapshot, 'Candidate pool test'); }
function efreetBuild(): Build {
  const names = ['Wildfire Efreet', 'Volcanic Efreet', 'Frostfire Efreet', 'Ashbone Efreet', 'Dreadful Efreet', 'Obsidian Efreet'];
  const b = createEmptyBuild(data.meta.snapshot, 'Efreet golden');
  b.party = b.party.map((slot, i) => ({ ...slot, creatureId: creature(names[i]!).id }));
  return b;
}
function buildWith(slot0: { creatureId: string | null; fusionId?: string | null }): Build {
  const b = createEmptyBuild(data.meta.snapshot, 'Pool test build');
  b.party = b.party.map((slot, i) => (i === 0
    ? { ...slot, creatureId: slot0.creatureId, fusionId: slot0.fusionId ?? null }
    : slot));
  return b;
}

describe('compare evaluation cache and coverage', () => {
  it('matches evaluateBuild numerically for dummy, enemy-attack and library scenarios', () => {
    const build = makeBuild('Eval Build', ['creature:aegis-angel', 'creature:asura-blooddrinker']);
    const enemyOpts = buildEnemyBenchmarkOptions(opts({ horizon: 3 }), selectEnemyAttackBenchmark(data, index));
    const dummyOpts = opts({ scenario: 'dummy', horizon: 3 });
    const gateOpts = opts({ scenario: 'library', scenarioId: 'gate:4080:d1', horizon: 3 });

    for (const options of [dummyOpts, enemyOpts, gateOpts]) {
      const quick = evaluateCompareBuild(build, data, index, options);
      expect(quick.error).toBeNull();
      expect(quick.result).not.toBeNull();
      const full = evaluateBuild(build, data, index, options, 'compare');
      expect(numericMetrics(quick.result!.expected)).toEqual(numericMetrics(full.expected));
      expect(numericMetrics(quick.result!.best)).toEqual(numericMetrics(full.best));
      expect(numericMetrics(quick.result!.worst)).toEqual(numericMetrics(full.worst));
      expect(quick.result!.coverage).toMatchObject({
        pct: full.coverage.pct, modeled: full.coverage.modeled, total: full.coverage.total,
      });
      expect(quick.result!.enemyCoverage?.pct).toBe(full.enemyCoverage?.pct);
      expect(quick.result!.bounds).toEqual(full.bounds);
      expect(quick.result!.assumptions).toEqual(full.assumptions);
    }
  });

  it('is deterministic across runs and caches by build fingerprint + options', () => {
    const build = makeBuild('Repeat Build', ['creature:aegis-angel', 'creature:asura-blooddrinker']);
    const options = opts({ scenario: 'library', scenarioId: 'gate:4080:d1', horizon: 3 });
    const first = evaluateCompareBuild(build, data, index, options);
    const second = evaluateCompareBuild(build, data, index, options);
    expect(second.result).toBe(first.result);
    expect(numericMetrics(second.result!.expected)).toEqual(numericMetrics(first.result!.expected));
    expect(numericMetrics(second.result!.best)).toEqual(numericMetrics(first.result!.best));
    expect(compareEvaluationCacheSize(index)).toBeGreaterThan(0);
    expect(getCachedCompareEvaluation(build, data, index, options)?.result).toBe(first.result);

    const key1 = compareEvalCacheKey(build, options, 'compare');
    expect(compareEvalCacheKey(build, options, 'compare')).toBe(key1);
    expect(compareEvalCacheKey(build, { ...options, horizon: 4 }, 'compare')).not.toBe(key1);
    const edited = { ...build, party: build.party.map((s, i) => (i === 0 ? { ...s, notes: 'ignored cosmetic' } : s)) };
    expect(compareEvalCacheKey(edited, options, 'compare')).toBe(key1);
    expect(compareEvalCacheKey({ ...build, ascensionAllSpecs: true }, options, 'compare')).not.toBe(key1);

    const reordered = { ...options, baseline: { ...options.baseline } } as SimOptions;
    expect(compareOptionsSignature(reordered)).toBe(compareOptionsSignature(options));
    expect(getCachedCompareEvaluation(build, data, index, reordered)?.result).toBe(first.result);

    clearCompareEvaluationCache(index);
    expect(getCachedCompareEvaluation(build, data, index, options)).toBeNull();
  });

  it('isolates empty builds and thrown evaluation errors per build/scenario', () => {
    const empty = makeBuild('Empty', []);
    const emptyOutcome = evaluateCompareBuild(empty, data, index, opts());
    expect(emptyOutcome).toEqual({ result: null, error: null, empty: true });
    expect(getCachedCompareEvaluation(empty, data, index, opts())?.empty).toBe(true);

    const broken = makeBuild('Broken', ['creature:aegis-angel']);
    Object.defineProperty(broken, 'party', { get() { throw new Error('broken party getter'); } });
    const brokenOutcome = evaluateCompareBuild(broken, data, index, opts());
    expect(brokenOutcome.result).toBeNull();
    expect(brokenOutcome.empty).toBe(false);
    expect(brokenOutcome.error).toMatch(/broken party getter/);

    const goodOutcome = evaluateCompareBuild(makeBuild('Good', ['creature:aegis-angel']), data, index, opts());
    expect(goodOutcome.error).toBeNull();
    expect(goodOutcome.result).not.toBeNull();
  });

  it('keeps player coverage invariant across scenario picks while enemy coverage varies', () => {
    const build = makeBuild('Coverage Build', ['creature:aegis-angel', 'creature:asura-blooddrinker', 'creature:abomination-brute']);
    const dummyOpts = opts({ scenario: 'dummy', horizon: 2 });
    const enemyOpts = buildEnemyBenchmarkOptions(opts({ horizon: 2 }), selectEnemyAttackBenchmark(data, index));
    const gateOpts = opts({ scenario: 'library', scenarioId: 'gate:4080:d1', horizon: 2 });
    const a = evaluateCompareBuild(build, data, index, dummyOpts).result!;
    const b = evaluateCompareBuild(build, data, index, enemyOpts).result!;
    const c = evaluateCompareBuild(build, data, index, gateOpts).result!;
    for (const other of [b, c]) {
      expect(other.coverage).toMatchObject({ pct: a.coverage.pct, modeled: a.coverage.modeled, total: a.coverage.total });
      expect(other.coverage.entries.length).toBe(a.coverage.entries.length);
      expect(other.coverage.ignored).toEqual(a.coverage.ignored);
    }
    expect(a.enemyCoverage?.total ?? 0).toBe(0);
    expect(b.enemyCoverage?.total ?? 0).toBeGreaterThan(0);
    expect(c.enemyCoverage?.total ?? 0).toBeGreaterThan(0);

    expect(new Set([dummyOpts, enemyOpts, gateOpts].map(coverageOptionsSignature)).size).toBe(1);
    expect(new Set([dummyOpts, enemyOpts, gateOpts].map(compareOptionsSignature)).size).toBe(3);
  });
});

describe('compare outcome profiles and verdicts', () => {
  it('filters metric rows per profile and computes key numbers and caveats', () => {
    const a = fakeResult({ dmg: 1000, ttk: 3, best: 1200, worst: 600, speed: 110, surv: 90, taken: 50, deaths: 0, heal: 20 });
    const b = fakeResult({ dmg: 800, ttk: 4, best: 900, worst: 700, speed: 100, surv: 100, taken: 10, deaths: 0, heal: 10 });
    const cols = columnsOf([{ key: 'a', name: 'Alpha', result: a }, { key: 'b', name: 'Beta', result: b }]);
    const dummy = evaluateScenarioOutcome({ pickKey: 'dummy', title: 'Dummy', profile: 'dummy', columns: cols, horizon: 5, isClear: false });
    expect(dummy.outcome.metricView.primary.map((r) => r.key)).toEqual(['exp', 'ttk', 'cons', 'speed']);
    expect(dummy.outcome.metricView.scored.map((r) => r.key)).toEqual(COMPARE_PROFILE_PRIMARY_KEYS.dummy);
    expect(dummy.outcome.metricView.hidden.map((r) => r.key).sort()).toEqual(['deaths', 'surv', 'taken']);
    expect(dummy.outcome.metricView.secondary.map((r) => r.key)).toEqual(expect.arrayContaining(['best', 'worst', 'heal', 'cov', 'first']));
    expect(dummy.outcome.metricView.notes.join(' ')).toMatch(/Survival metrics .* hidden/);
    expect(dummy.outcome.leadSummary.totalOutcome).toBe(COMPARE_PROFILE_PRIMARY_KEYS.dummy.length);
    expect(dummy.outcome.comparableEntries).toBe(2);

    const clearA = fakeResult({ dmg: 4200, ttk: 2, best: 4500, worst: 3000, speed: 100, surv: 85, taken: 150, deaths: 0, enemyHp: 5, heal: 200, clear: true, waves: 2, wavesCleared: 2, raw: 4600, overkill: 400 });
    const clearB = fakeResult({ dmg: 3000, ttk: null, best: 3200, worst: 2500, speed: 120, surv: 40, taken: 400, deaths: 2, enemyHp: 40, heal: 50, clear: true, waves: 2, wavesCleared: 1, raw: 3000, overkill: 0 });
    const clearCols = columnsOf([{ key: 'a', name: 'Gamma', result: clearA }, { key: 'b', name: 'Delta', result: clearB }]);
    const enemyOutcome = evaluateScenarioOutcome({ pickKey: 'enemy', title: 'Enemy attack', profile: 'enemy-attack', columns: clearCols, horizon: 5, isClear: true });
    expect(enemyOutcome.outcome.metricView.primary.map((r) => r.key)).toEqual([
      'surv', 'deaths', 'cons', 'ttk', 'enemyHp', 'exp', 'raw', 'overkill', 'taken', 'heal', 'waves',
    ]);
    expect(enemyOutcome.outcome.metricView.hidden).toHaveLength(0);
    expect(enemyOutcome.outcome.metricView.secondary.map((r) => r.key)).toEqual(expect.arrayContaining(['best', 'worst', 'speed', 'cov', 'first']));
    expect(keyNumberRowsForProfile(enemyOutcome.rows, 'enemy-attack').map((r) => r.key)).toEqual(['surv', 'deaths']);
    expect(enemyOutcome.outcome.keyNumbers[0].map((k) => k.key)).toEqual(['surv', 'deaths']);
    expect(enemyOutcome.outcome.keyNumbers[0][0].text).toBe('85%');

    const clearOutcome = evaluateScenarioOutcome({ pickKey: 'clear', title: 'Gate', profile: 'clear', columns: clearCols, horizon: 5, isClear: true });
    expect(clearOutcome.outcome.metricView.primary.map((r) => r.key)).toEqual([
      'ttk', 'waves', 'enemyHp', 'surv', 'deaths', 'cons', 'exp', 'raw', 'overkill', 'taken', 'heal', 'speed',
    ]);
    expect(keyNumberRowsForProfile(clearOutcome.rows, 'clear').map((r) => r.key)).toEqual(['ttk', 'enemyHp']);
    expect(clearOutcome.outcome.caveats.join(' ')).toMatch(/Enemy coverage on Gamma: 75% modeled \(3\/4\); unmodeled enemy effects: Unmodeled enemy thing/);
    expect(clearOutcome.outcome.enemyCoverage[0].pct).toBe(75);
  });

  it('classifies Best / Pareto / Dominated, honors ties and isolates pending cells', () => {
    const alpha = fakeResult({ dmg: 1000, ttk: 3, best: 1000, worst: 500, speed: 100 });
    const beta = fakeResult({ dmg: 800, ttk: 4, best: 800, worst: 800, speed: 100 });
    const gamma = fakeResult({ dmg: 500, ttk: 5, best: 500, worst: 100, speed: 50 });
    const cols = columnsOf([
      { key: 'a', name: 'Alpha', result: alpha },
      { key: 'b', name: 'Beta', result: beta },
      { key: 'c', name: 'Gamma', result: gamma },
      { key: 'e', name: 'Empty', result: null, empty: true },
    ]);
    const { rows, outcome } = evaluateScenarioOutcome({ pickKey: 'dummy', title: 'Dummy', profile: 'dummy', columns: cols, horizon: 5, isClear: false });
    expect(outcome.cells[0]).toMatchObject({ status: 'best', label: 'Best', leads: 2 });
    expect(outcome.cells[1]).toMatchObject({ status: 'pareto', pareto: true, leads: 1 });
    expect(outcome.cells[2].status).toBe('dominated');
    expect(outcome.cells[2].dominatedBy).toEqual(expect.arrayContaining([0, 1]));
    expect(outcome.cells[3].status).toBe('empty');
    expect(outcome.comparableEntries).toBe(3);
    expect(outcome.verdictText).toContain('Alpha leads');
    expect(outcome.verdictText).toMatch(/Pareto \(not dominated\): Alpha, Beta/);
    expect(outcome.verdictText).toMatch(/Dominated on focus metrics: Gamma/);
    expect(outcome.rationale.join(' ')).toContain('Alpha leads Expected damage: 1.00k');
    expect(outcome.rationale.join(' ')).toContain('Alpha leads Turns to kill');
    expect(outcome.rationale.join(' ')).toMatch(/Tradeoff: .*Alpha.* while .*Beta.*floor/);
    expect(outcome.cells[0].keyNumbers.map((k) => k.key)).toEqual(['exp', 'ttk']);
    expect(outcome.cells[0].keyNumbers[0].text).toBe('1.00k');
    expect(rows.find((r) => r.key === 'exp')!.bestIndices).toEqual([0]);

    const same1 = fakeResult({ dmg: 700, ttk: 4, best: 700, worst: 700, speed: 100 });
    const same2 = fakeResult({ dmg: 700, ttk: 4, best: 700, worst: 700, speed: 100 });
    const tieCols = columnsOf([{ key: '1', name: 'Twin A', result: same1 }, { key: '2', name: 'Twin B', result: same2 }]);
    const tied = evaluateScenarioOutcome({ pickKey: 'dummy', title: 'Dummy', profile: 'dummy', columns: tieCols, horizon: 5, isClear: false });
    expect(tied.outcome.cells.map((c) => c.status)).toEqual(['best-tied', 'best-tied']);
    expect(tied.outcome.cells.map((c) => c.label)).toEqual(['Best · tied', 'Best · tied']);
    expect(tied.outcome.verdictText).toMatch(/No unique leads|tie/i);
    expect(tied.outcome.rationale.join(' ')).toMatch(/Twin A & Twin B tie for best Expected damage/);
    const tieOverview = buildCompareOverview([tied.outcome], ['Twin A', 'Twin B']);
    expect(tieOverview.leaderLeads).toBe(0);
    expect(tieOverview.verdictText).toMatch(/No build leads a scenario outright/);

    const pending = computeScenarioOutcome({
      pickKey: 'p', title: 'Pending', profile: 'dummy', rows,
      columns: cols, pendingIndices: [0],
    });
    expect(pending.pending).toBe(true);
    expect(pending.cells.every((c) => c.status === 'pending')).toBe(true);
    expect(pending.verdictText).toBe('');
  });

  it('handles single evaluated builds, empty columns and evaluation errors', () => {
    const only = fakeResult({ dmg: 600, ttk: 4, best: 600, worst: 600 });
    const cols = columnsOf([
      { key: 'a', name: 'Solo', result: only },
      { key: 'b', name: 'Broken', result: null, error: 'boom' },
      { key: 'c', name: 'Empty', result: null, empty: true },
    ]);
    const outcome = evaluateScenarioOutcome({ pickKey: 'd', title: 'Dummy', profile: 'dummy', columns: cols, horizon: 5, isClear: false });
    expect(outcome.outcome.comparableEntries).toBe(1);
    expect(outcome.outcome.cells[0]).toMatchObject({ status: 'only', label: 'Only build' });
    expect(outcome.outcome.cells[1].status).toBe('error');
    expect(outcome.outcome.cells[2].status).toBe('empty');
    expect(outcome.outcome.verdictText).toContain('only evaluated build');
    expect(outcome.outcome.rationale.join(' ')).toMatch(/Only one build evaluated/);
    const overview = buildCompareOverview([outcome.outcome], ['Solo', 'Broken', 'Empty']);
    expect(overview.scenarioCount).toBe(0);
    expect(overview.entries[0]).toMatchObject({ leadsIn: 0, onlyIn: 1 });
  });

  it('computes overall scenario leads and losing metrics', () => {
    const mk = (name: string, o: FakeOpts) => ({ key: name, name, result: fakeResult(o) });
    const cols = columnsOf([
      mk('Alpha', { dmg: 1000, ttk: 3, best: 1000, worst: 500, speed: 100, clear: true, surv: 60, deaths: 1, enemyHp: 20, waves: 2, wavesCleared: 1, raw: 1000, overkill: 0 }),
      mk('Beta', { dmg: 800, ttk: 4, best: 800, worst: 800, speed: 100, clear: true, surv: 100, deaths: 0, enemyHp: 0, waves: 2, wavesCleared: 2, raw: 850, overkill: 50 }),
    ]);
    const dummyCols = columnsOf([
      mk('Alpha', { dmg: 1000, ttk: 3, best: 1000, worst: 500, speed: 100 }),
      mk('Beta', { dmg: 800, ttk: 4, best: 800, worst: 800, speed: 100 }),
    ]);
    const dummyOutcome = evaluateScenarioOutcome({ pickKey: 'dummy', title: 'Dummy', profile: 'dummy', columns: dummyCols, horizon: 5, isClear: false });
    const clearOutcome = evaluateScenarioOutcome({ pickKey: 'gate', title: 'Gate proxy', profile: 'clear', columns: cols, horizon: 5, isClear: true });
    const overview = buildCompareOverview([dummyOutcome.outcome, clearOutcome.outcome], ['Alpha', 'Beta']);
    expect(overview).toMatchObject({ scenarioCount: 2, totalScenarios: 2 });
    expect(overview.entries[0].leadsIn).toBe(1);
    expect(overview.entries[1].leadsIn).toBe(1);
    expect(overview.verdictText).toContain('Tied on scenario leads at 1 of 2 scenarios: Alpha, Beta.');
    expect(overview.leaderIndices.length).toBeGreaterThanOrEqual(1);

    const losingBeta = losingMetricsForIndex([dummyOutcome.outcome, clearOutcome.outcome], { dummy: 'Dummy', gate: 'Gate proxy' }, 1, 3);
    expect(losingBeta.length).toBeGreaterThan(0);
    expect(losingBeta[0]).toMatchObject({ scenarioKey: 'dummy', metricKey: 'exp', bestNames: ['Alpha'], valueText: '800' });
    const losingAlpha = losingMetricsForIndex([dummyOutcome.outcome, clearOutcome.outcome], { dummy: 'Dummy', gate: 'Gate proxy' }, 0, 12);
    expect(losingAlpha.some((l) => l.scenarioKey === 'gate' && l.metricKey === 'surv' && l.bestNames.includes('Beta'))).toBe(true);
    expect(losingBeta.every((l) => l.metricKey !== 'cons')).toBe(true);
  });

  it('extracts info-only mechanism counters from SimMetrics', () => {
    const debuffId = String(DEBUFF_STATUS_IDS[0] ?? 'burning');
    const metrics = fakeMetric({
      dmg: 100,
      extra: {
        statusApplications: 7, triggersFired: 12, dodges: 2, crits: 4, resurrections: 1, minionsSummoned: 3,
        engineStats: {
          actionTypes: {},
          statusesApplied: { [debuffId]: 3, [debuffId.toUpperCase()]: 2 },
          triggers: {},
          damageByKind: { attack: 100, spell: 0, indirect: 0 },
        },
      },
    });
    const counts = mechanismsFromMetrics(metrics);
    expect(counts).toMatchObject({ statusApplications: 7, triggers: 12, dodges: 2, crits: 4, resurrections: 1, minions: 3 });
    expect(counts.debuffs).toBeGreaterThanOrEqual(3);
    expect(mechanismsFromMetrics(null)).toEqual({ debuffs: 0, statusApplications: 0, triggers: 0, dodges: 0, crits: 0, resurrections: 0, minions: 0 });
  });
});

describe('compare scenario pick keys, signals and auto-pick rules', () => {
  it('round-trips pick keys and rejects malformed keys', () => {
    const specs: CompareScenarioPickSpec[] = [
      { kind: 'dummy' }, { kind: 'enemy-attack' }, { kind: 'current' }, { kind: 'library', id: 'gate:4080:d1' },
    ];
    for (const spec of specs) expect(parsePickKey(pickKeyOf(spec))).toEqual(spec);
    expect(parsePickKey('realm')).toBeNull();
    expect(parsePickKey('library:')).toBeNull();
    expect(pickKeyOf({ kind: 'library', id: 'realm:pack:x:rd64' })).toBe('library:realm:pack:x:rd64');
  });

  it('extracts build signals from saved copies via sharedOriginOf metadata', () => {
    const rec = makeRecord('shared:angel-guilds', 'angel-guilds', angelBuild(), {
      stage: 'guilds', stageLabel: 'Guilds · RD 415+', rd: 430, tags: ['Boss-Killer', 'endgame', 'boss-killer'],
      author: 'Smoke Author', publishedRevision: 3, experimental: true,
    });
    const lib = withLibrary([rec]);
    const idx = buildIndexes(lib);
    const savedCopy = makeBuild('Copy of Angels', ['creature:aegis-angel', 'creature:angel-soulslayer'], { originSharedId: rec.id });
    const signal = extractCompareBuildSignal(myBuildEntry(savedCopy), lib, idx);
    expect(signal).toMatchObject({
      source: 'mine', hasSharedOrigin: true, testedRd: 430, stage: 'guilds',
      tags: ['boss-killer', 'endgame'], author: 'Smoke Author', revision: 3, experimental: true, partySize: 2,
    });
    expect(signal.originRecord?.id).toBe(rec.id);
    expect(signal.races).toContain('Angel');
    expect(signal.missingPlanItems.length).toBeGreaterThan(0);
    expect(signal.fingerprint).toBeTruthy();
    expect(Array.isArray(signal.errors)).toBe(true);
    expect(Array.isArray(signal.warnings)).toBe(true);
  });

  it('defaults to Dummy + Enemy attack + RD64 mid-game pack when builds have no metadata', () => {
    const signals = [emptySignal({ hasCreatures: true, partySize: 2, races: ['Whatever'], families: ['Whatever'] })];
    const suggestion = suggestCompareScenarios({ signals, baseOptions: baseOpts(), data, index });
    expect(pickKeys(suggestion.picks.map((p) => p.spec))).toEqual(['dummy', 'enemy-attack', `library:${DEFAULT_MIDGAME_PACK_ID}`]);
    const pack = suggestion.picks[2]!;
    expect(pack.reasons.join(' ')).toContain(DEFAULT_MIDGAME_PACK_LABEL);
    expect(pack.reasons.join(' ')).toContain('RD 64');
    expect(suggestion.picks[0]!.reasons.join(' ')).toMatch(/No enemy turns/i);
    expect(suggestion.picks[1]!.reasons.join(' ')).toMatch(/real-creature/i);
  });

  it('degrades gracefully to Dummy + Enemy attack when the scenario library is limited or missing', () => {
    const profileOnlyData: AppData = {
      ...data,
      scenarios: { ...data.scenarios, scenarios: data.scenarios.scenarios.filter((d) => d.statsPolicy === 'profile-only') },
    };
    const suggestion = suggestCompareScenarios({
      signals: [emptySignal()], baseOptions: baseOpts(), data: profileOnlyData, index: buildIndexes(profileOnlyData),
    });
    expect(pickKeys(suggestion.picks.map((p) => p.spec))).toEqual(['dummy', 'enemy-attack']);
    expect(suggestion.notes.join(' ')).toMatch(/No suitable library benchmark|missing/i);

    const noScenarios = { ...data, scenarios: undefined } as unknown as AppData;
    const idx = { ...index, scenarioById: new Map() };
    const missing = suggestCompareScenarios({ signals: [emptySignal()], baseOptions: baseOpts(), data: noScenarios, index: idx });
    expect(pickKeys(missing.picks.map((p) => p.spec))).toEqual(['dummy', 'enemy-attack']);
    expect(missing.notes.join(' ')).toMatch(/scenario library data is missing/i);
    expect(() => resolveCompareScenarioPlan({
      plan: { version: 1, mode: 'auto', picks: [], gateDifficulty: 1 },
      baseOptions: baseOpts(), data: noScenarios, index: idx, signals: [emptySignal()],
    })).not.toThrow();
  });

  it('chooses Gate proxy for tested RD >= 240 with trigger, DR and fixed-level reasons', () => {
    const rec = makeRecord('shared:gate-rd', 'gate-rd', abomBuild(), {
      stage: 'gotg', stageLabel: 'Gate of the Gods · RD 240+', rd: 260, tags: ['boss-killer'],
    });
    const suggestion = suggestCompareScenarios({ signals: [signalOf(rec)], baseOptions: baseOpts(), data, index });
    expect(pickKeys(suggestion.picks.map((p) => p.spec))).toEqual(['dummy', 'enemy-attack', 'library:gate:4080:d1']);
    const reason = suggestion.picks[2]!.reasons.join(' ');
    for (const part of ['stage hint Gate of the Gods', 'tested RD 260', 'boss-killer', 'Gate of the Gods proxy', '65% indirect DR', 'fixed Ally Lv 100']) {
      expect(reason, part).toContain(part);
    }
    expect(reason).toMatch(/Enemy Lv 100/);
  });

  it('chooses Gate for guilds stage, ascension hint (caveat D10) and endgame tag', () => {
    const guildSignal = signalOf(makeRecord('shared:g', 'g', abomBuild(), { stage: 'guilds', stageLabel: 'Guilds', rd: 420 }));
    const s1 = suggestCompareScenarios({ signals: [guildSignal], baseOptions: baseOpts(), data, index });
    expect(pickKeyOf(s1.picks[2]!.spec)).toBe('library:gate:4080:d1');
    expect(s1.picks[2]!.reasons.join(' ')).toContain('stage hint Guilds');

    const ascSignal = signalOf(makeRecord('shared:a', 'a', abomBuild(), { rd: 100 }));
    ascSignal.ascensionAllSpecs = true;
    const s2 = suggestCompareScenarios({ signals: [ascSignal], baseOptions: baseOpts(), data, index });
    expect(pickKeyOf(s2.picks[2]!.spec)).toBe('library:gate:4080:d1');
    expect(s2.picks[2]!.reasons.join(' ')).toMatch(/ascension/i);
    expect(s2.picks[2]!.reasons.join(' ')).toContain('Gate D10');

    const endgameSignal = signalOf(makeRecord('shared:e', 'e', abomBuild(), { tags: ['endgame'] }));
    const s3 = suggestCompareScenarios({ signals: [endgameSignal], baseOptions: baseOpts(), data, index });
    expect(pickKeyOf(s3.picks[2]!.spec)).toBe('library:gate:4080:d1');
    expect(s3.picks[2]!.reasons.join(' ')).toContain('endgame');
  });

  it('respects gateDifficulty preference and falls back to the highest gate', () => {
    const signal = emptySignal({ testedRd: 300, races: ['Asura'], families: ['Asura'], hasCreatures: true });
    const s = suggestCompareScenarios({ signals: [signal], baseOptions: baseOpts(), data, index, gateDifficulty: 5 });
    expect(pickKeyOf(s.picks[2]!.spec)).toBe(`library:${gatePickId(5)}`);
    const s11 = suggestCompareScenarios({ signals: [signal], baseOptions: baseOpts(), data, index, gateDifficulty: 99 });
    expect(pickKeyOf(s11.picks[2]!.spec)).toBe('library:gate:4080:d10');
    expect(gatePickId(0)).toBe('gate:4080:d1');
    expect(gatePickId('3')).toBe('gate:4080:d3');
  });

  it('chooses a Rodian Master when a shared race appears in at least half of non-empty builds', () => {
    const angelRecs = [
      makeRecord('shared:a1', 'a1', angelBuild(), { rd: 80 }),
      makeRecord('shared:a2', 'a2', makeBuild('Angel 2', ['creature:doomblight-angel', 'creature:firewound-angel']), { rd: 90 }),
      makeRecord('shared:a3', 'a3', abomBuild(), { rd: 100 }),
    ];
    const suggestion = suggestCompareScenarios({ signals: angelRecs.map((r) => signalOf(r)), baseOptions: baseOpts(), data, index });
    expect(pickKeyOf(suggestion.picks[2]!.spec)).toBe('library:master:angel');
    expect(suggestion.picks[2]!.reasons.join(' ')).toMatch(/Shared race “Angel” appears in 2 of 3 non-empty builds/);
  });

  it('falls back to a family six-stack scenario when no Master exists for the shared race', () => {
    const unicornRecs = [
      makeRecord('shared:u1', 'u1', unicornBuild()),
      makeRecord('shared:u2', 'u2', makeMakeUnicorn(), {}),
    ];
    const noUnicornMaster: AppData = {
      ...data,
      scenarios: {
        ...data.scenarios,
        scenarios: data.scenarios.scenarios.filter((d) => !(d.category === 'master' && ((d.tags ?? []).includes('race:unicorn') || d.id === 'master:unicorn'))),
      },
    };
    const suggestion = suggestCompareScenarios({
      signals: unicornRecs.map((r) => signalOf(r)), baseOptions: baseOpts(), data: noUnicornMaster, index: buildIndexes(noUnicornMaster),
    });
    expect(pickKeyOf(suggestion.picks[2]!.spec)).toBe('library:realm:family:unicorn');
    expect(suggestion.picks[2]!.reasons.join(' ')).toMatch(/Unicorn/);
    expect(suggestion.picks[2]!.reasons.join(' ')).toMatch(/family six-stack/i);
  });

  it('chooses the nearest realm pack to median tested RD, preferring packs at or below the target', () => {
    const packs = data.scenarios.scenarios.filter((d) => d.id.startsWith('realm:pack:'));
    expect(pickNearestRealmPack(packs, 60)?.id).toBe('realm:pack:kingdom-of-heretics:rd58');
    expect(pickNearestRealmPack(packs, 100)?.id.startsWith('realm:pack:')).toBe(true);
    expect(pickNearestRealmPack(packs, 100)?.realmDepth ?? 0).toBeLessThanOrEqual(100);
    expect(pickNearestRealmPack(packs, 250)?.realmDepth).toBe(240);
    expect(pickNearestRealmPack(packs, 100, ['realm:pack:amalgam-gardens:rd64'])?.id).not.toBe('realm:pack:amalgam-gardens:rd64');

    const signals = [emptySignal({ testedRd: 50, hasCreatures: true }), emptySignal({ testedRd: 70, hasCreatures: true })];
    const suggestion = suggestCompareScenarios({ signals, baseOptions: baseOpts(), data, index });
    const lib = suggestion.picks[2]!.spec;
    expect(lib.kind).toBe('library');
    if (lib.kind === 'library') {
      const def = data.scenarios.scenarios.find((d) => d.id === lib.id)!;
      expect(def.realmDepth).toBeLessThanOrEqual(60);
      expect(def.realmDepth).toBeGreaterThanOrEqual(58);
    }
    expect(suggestion.picks[2]!.reasons.join(' ')).toContain('median tested RD 60');
  });

  it('adds a mixed RD-band second pack as the optional 4th pick when spread > 100', () => {
    const signals = [emptySignal({ testedRd: 20, hasCreatures: true }), emptySignal({ testedRd: 200, hasCreatures: true })];
    const suggestion = suggestCompareScenarios({ signals, baseOptions: baseOpts(), data, index });
    expect(suggestion.picks.length).toBe(4);
    expect(pickKeyOf(suggestion.picks[2]!.spec)).toMatch(/^library:realm:(pack|proxy):/);
    expect(pickKeyOf(suggestion.picks[3]!.spec)).toMatch(/^library:realm:(pack|proxy):/);
    expect(pickKeyOf(suggestion.picks[3]!.spec)).not.toBe(pickKeyOf(suggestion.picks[2]!.spec));
    expect(suggestion.picks[3]!.reasons.join(' ')).toMatch(/Mixed tested RD band 20–200/);
    expect(suggestion.picks.length).toBeLessThanOrEqual(COMPARE_MAX_SCENARIO_PICKS);
  });

  it('caps picks at maxPicks and deterministically produces identical output', () => {
    const signals = [
      makeRecord('shared:m1', 'm1', angelBuild()),
      makeRecord('shared:m2', 'm2', angelBuild()),
    ].map((r) => signalOf(r));
    const a = suggestCompareScenarios({ signals, baseOptions: baseOpts(), data, index });
    const b = suggestCompareScenarios({ signals, baseOptions: baseOpts(), data, index });
    expect(a).toEqual(b);
    const capped = suggestCompareScenarios({ signals, baseOptions: baseOpts(), data, index, maxPicks: 2 });
    expect(capped.picks).toHaveLength(2);
    expect(pickKeys(capped.picks.map((p) => p.spec))).toEqual(['dummy', 'enemy-attack']);
  });

  it('includes current scenario as optional 4th when simulatable and FIRST from a link', () => {
    const signals = [signalOf(makeRecord('shared:cur', 'cur', abomBuild(), { rd: 80 }))];
    const linkOptions = baseOpts({ scenario: 'library', scenarioId: 'realm:pack:amalgam-gardens:rd240', enemyLevel: 333 });

    const normal = suggestCompareScenarios({ signals, baseOptions: linkOptions, data, index });
    expect(pickKeys(normal.picks.map((p) => p.spec))).toEqual([
      'dummy', 'enemy-attack', 'library:realm:pack:amalgam-gardens:rd64', 'current',
    ]);

    const first = suggestCompareScenarios({ signals, baseOptions: linkOptions, data, index, currentFirst: true });
    expect(pickKeys(first.picks.map((p) => p.spec))[0]).toBe('current');
    expect(pickKeys(first.picks.map((p) => p.spec))).toEqual(expect.arrayContaining(['dummy', 'enemy-attack']));
    expect(first.picks).toHaveLength(4);
    expect(first.picks[0]!.reasons.join(' ')).toMatch(/Included first from this link/i);
  });

  it('maps the ENEMY_BENCHMARK_LABEL custom encounter to Enemy attack without duplicating it', () => {
    const definition = selectEnemyAttackBenchmark(data, index);
    const enemyOpts = buildEnemyBenchmarkOptions(baseOpts(), definition);
    const signals = [signalOf(makeRecord('shared:eb', 'eb', abomBuild(), { rd: 80 }))];

    const normal = suggestCompareScenarios({ signals, baseOptions: enemyOpts, data, index });
    expect(pickKeys(normal.picks.map((p) => p.spec))).toEqual([
      'dummy', 'enemy-attack', 'library:realm:pack:amalgam-gardens:rd64',
    ]);

    const first = suggestCompareScenarios({ signals, baseOptions: enemyOpts, data, index, currentFirst: true });
    expect(pickKeys(first.picks.map((p) => p.spec))).toEqual([
      'current', 'dummy', 'library:realm:pack:amalgam-gardens:rd64',
    ]);
    expect(first.picks[0]!.reasons.join(' ')).toContain('Enemy attack benchmark');
    expect(classifyCurrentScenario(enemyOpts, data, index)).toMatchObject({
      simulatable: true, effectiveKind: 'enemy-attack', identity: 'enemy-attack',
    });
  });

  it('omits current when duplicated, dummy, legacy or profile-only', () => {
    const signals = [signalOf(makeRecord('shared:dup', 'dup', abomBuild(), { rd: 80 }))];
    const samePack = baseOpts({ scenario: 'library', scenarioId: DEFAULT_MIDGAME_PACK_ID });
    const sSame = suggestCompareScenarios({ signals, baseOptions: samePack, data, index, currentFirst: true });
    expect(pickKeys(sSame.picks.map((p) => p.spec))).toEqual(['current', 'dummy', 'enemy-attack']);
    const sSameNormal = suggestCompareScenarios({ signals, baseOptions: samePack, data, index });
    expect(pickKeys(sSameNormal.picks.map((p) => p.spec))).toEqual(['dummy', 'enemy-attack', `library:${DEFAULT_MIDGAME_PACK_ID}`]);

    for (const scenarioOpts of [
      baseOpts({ scenario: 'dummy' }),
      baseOpts({ scenario: 'realm' }),
      baseOpts({ scenario: 'library', scenarioId: data.scenarios.scenarios.find((d) => d.statsPolicy === 'profile-only')!.id }),
    ]) {
      const picks = suggestCompareScenarios({ signals, baseOptions: scenarioOpts, data, index, currentFirst: true }).picks.map((p) => pickKeyOf(p.spec));
      expect(picks, JSON.stringify(scenarioOpts.scenario)).not.toContain('current');
    }
    expect(classifyCurrentScenario(baseOpts({ scenario: 'realm' }), data, index).simulatable).toBe(false);
    const profileOnlyId = data.scenarios.scenarios.find((d) => d.statsPolicy === 'profile-only')!.id;
    expect(classifyCurrentScenario(baseOpts({ scenario: 'library', scenarioId: profileOnlyId }), data, index).simulatable).toBe(false);
  });

  it('adds shared family as optional 4th when pick 3 is a Master for a family-stack race', () => {
    const signals = [
      emptySignal({ hasCreatures: true, partySize: 2, races: ['Unicorn'], families: ['Unicorn'] }),
      emptySignal({ hasCreatures: true, partySize: 2, races: ['Unicorn'], families: ['Unicorn'] }),
    ];
    const suggestion = suggestCompareScenarios({ signals, baseOptions: baseOpts(), data, index });
    expect(pickKeyOf(suggestion.picks[2]!.spec)).toBe('library:master:unicorn');
    expect(pickKeyOf(suggestion.picks[3]!.spec)).toBe('library:realm:family:unicorn');
    expect(suggestion.picks[3]!.reasons.join(' ')).toMatch(/family six-stack/i);
  });
});

describe('resolveCompareScenarioPlan and option levels', () => {
  it('auto mode resolves Dummy, Enemy attack and default pack with documented levels', () => {
    const resolved = resolveCompareScenarioPlan({
      plan: { version: 1, mode: 'auto', picks: [], gateDifficulty: 1 },
      baseOptions: baseOpts({ level: 77, enemyLevel: 999 }),
      data, index, signals: [emptySignal({ testedRd: null, hasCreatures: true })],
    });
    expect(resolved.mode).toBe('auto');
    expect(resolved.picks.map((p) => p.key)).toEqual(['dummy', 'enemy-attack', `library:${DEFAULT_MIDGAME_PACK_ID}`]);
    expect(resolved.diagnostics).toEqual([]);
    const [dummy, enemy, pack] = resolved.picks;
    expect(dummy).toMatchObject({ profile: 'dummy', typeLabel: 'Dummy' });
    expect(enemy).toMatchObject({ profile: 'enemy-attack', effectiveKind: 'enemy-attack' });
    expect(enemy!.resolved.name).toBe(ENEMY_BENCHMARK_LABEL);
    expect(pack).toMatchObject({ profile: 'clear', typeLabel: 'Realm pack' });
    expect(pack!.options.enemyLevel).toBe(null);
    expect(pack!.resolved.allyLevel).toBe(77);
    expect(pack!.resolved.enemyLevel).toBe(77);
    expect(pack!.options.realmDepth).toBe(64);
    expect(pack!.reasons.length).toBeGreaterThan(0);
    expect(pack!.caveats.join(' ')).toMatch(/Representative realm pack/i);
  });

  it('Gate proxy uses fixed Ally Lv 100 and difficulty enemy level table, ignoring base overrides', () => {
    const signal = emptySignal({ testedRd: 300, hasCreatures: true });
    const resolved = resolveCompareScenarioPlan({
      plan: { version: 1, mode: 'auto', picks: [], gateDifficulty: 1 },
      baseOptions: baseOpts({ level: 42, enemyLevel: 888 }),
      data, index, signals: [signal],
    });
    const gate = resolved.picks[2]!;
    expect(gate.key).toBe('library:gate:4080:d1');
    expect(gate.resolved.allyLevel).toBe(100);
    expect(gate.resolved.enemyLevel).toBe(100);
    expect(gate.options.enemyLevel).toBe(null);
    expect(gate.typeLabel).toBe('Gate proxy');
    expect(gate.isProxy).toBe(true);
    expect(gate.reasons.join(' ')).toContain('65% indirect DR');
    expect(gate.caveats.join(' ')).toMatch(/Gate D1 proxy/);
    expect(gate.caveats.join(' ')).toContain('65% indirect DR');
    expect(gate.caveats.join(' ')).toMatch(/fixed Ally Lv 100 vs Enemy Lv 100/);

    const d3 = resolveCompareScenarioPlan({
      plan: { version: 1, mode: 'auto', picks: [], gateDifficulty: 3 },
      baseOptions: baseOpts(), data, index, signals: [signal],
    });
    expect(d3.picks[2]!.resolved.allyLevel).toBe(100);
    expect(d3.picks[2]!.resolved.enemyLevel).toBeGreaterThan(100);
    expect(d3.picks[2]!.options.enemyLevel).toBe(null);
  });

  it('Master pick uses base hero level and ignores base enemy level override', () => {
    const angelRecs = [
      makeRecord('shared:m1', 'm1', angelBuild()),
      makeRecord('shared:m2', 'm2', makeBuild('Angel 2', ['creature:doomblight-angel', 'creature:firewound-angel'])),
    ];
    const resolved = resolveCompareScenarioPlan({
      plan: { version: 1, mode: 'auto', picks: [], gateDifficulty: 1 },
      baseOptions: baseOpts({ level: 77, enemyLevel: 999 }),
      data, index, signals: angelRecs.map((r) => signalOf(r)),
    });
    const master = resolved.picks[2]!;
    expect(master).toMatchObject({ key: 'library:master:angel', typeLabel: 'Master', profile: 'clear' });
    expect(master.options.enemyLevel).toBe(null);
    expect(master.options.realmDepth).toBe(49);
    expect(master.resolved.allyLevel).toBe(77);
    expect(master.resolved.enemyLevel).toBe(77);
    expect(resolved.diagnostics).toEqual([]);
  });

  it('library pick option builder sets scenarioId, clears overrides and copies snapshot', () => {
    const def = data.scenarios.scenarios.find((d) => d.id === DEFAULT_MIDGAME_PACK_ID)!;
    const base = baseOpts({ scenario: 'custom', scenarioId: 'x', enemyLevel: 500, gearMode: 'max', horizon: 9 });
    const result = buildOptionsForLibraryPick(base, def);
    expect(result).toMatchObject({
      scenario: 'library', scenarioId: DEFAULT_MIDGAME_PACK_ID, enemyLevel: null, encounter: null,
      realmDepth: 64, horizon: 9, gearMode: 'max',
    });
    expect(base.scenario).toBe('custom');
    expect(base.enemyLevel).toBe(500);
  });

  it('custom plan resolves in order, uses current options, dedupes and reports diagnostics', () => {
    const enemyOpts = buildEnemyBenchmarkOptions(baseOpts({ level: 60, horizon: 4 }), selectEnemyAttackBenchmark(data, index));
    const plan: CompareScenarioPlan = {
      version: 1, mode: 'custom', gateDifficulty: 1,
      picks: [
        { kind: 'current' }, { kind: 'dummy' }, { kind: 'enemy-attack' },
        { kind: 'library', id: 'realm:pack:amalgam-gardens:rd64' },
        { kind: 'library', id: 'realm:pack:amalgam-gardens:rd64' },
      ],
    };
    const resolved = resolveCompareScenarioPlan({ plan, baseOptions: enemyOpts, data, index });
    expect(resolved.mode).toBe('custom');
    expect(resolved.picks.map((p) => p.key)).toEqual(['current', 'dummy', 'library:realm:pack:amalgam-gardens:rd64']);
    expect(resolved.picks[0]).toMatchObject({ isCurrent: true, effectiveKind: 'enemy-attack', label: ENEMY_BENCHMARK_LABEL });
    expect(resolved.picks[0]!.options).toEqual(enemyOpts);
    expect(resolved.diagnostics.map((d) => d.reason)).toContain('duplicate');
  });

  it('current scenario uses base options as-is including enemy level override', () => {
    const base = baseOpts({ scenario: 'library', scenarioId: 'gate:4080:d2', enemyLevel: 777 });
    const resolved = resolveCompareScenarioPlan({
      plan: { version: 1, mode: 'custom', picks: [{ kind: 'current' }], gateDifficulty: 1 },
      baseOptions: base, data, index,
    });
    expect(resolved.picks).toHaveLength(1);
    expect(resolved.picks[0]).toMatchObject({ profile: 'clear', typeLabel: 'Gate proxy' });
    expect(resolved.picks[0]!.options.enemyLevel).toBe(777);
    expect(resolved.picks[0]!.resolved.enemyLevel).toBe(777);
  });

  it('drops unavailable/profile-only/legacy-profile picks with diagnostics and caps at 4', () => {
    const profileOnlyId = data.scenarios.scenarios.find((d) => d.statsPolicy === 'profile-only')!.id;
    const plan: CompareScenarioPlan = {
      version: 1, mode: 'custom', gateDifficulty: 1,
      picks: [
        { kind: 'library', id: profileOnlyId }, { kind: 'library', id: 'missing:nope' },
        { kind: 'dummy' }, { kind: 'enemy-attack' }, { kind: 'library', id: DEFAULT_MIDGAME_PACK_ID },
        { kind: 'current' }, { kind: 'library', id: 'master:angel' },
      ],
    };
    const resolved = resolveCompareScenarioPlan({
      plan, baseOptions: baseOpts({ scenario: 'library', scenarioId: 'gate:4080:d1' }), data, index,
    });
    expect(resolved.picks.map((p) => p.key)).toEqual(['dummy', 'enemy-attack', `library:${DEFAULT_MIDGAME_PACK_ID}`, 'current']);
    const reasons = resolved.diagnostics.map((d) => d.reason);
    for (const reason of ['profileOnly', 'unavailable', 'limit']) expect(reasons).toContain(reason);
    expect(resolved.diagnostics.find((d) => d.reason === 'profileOnly')?.message).toMatch(/profile-only/i);
  });

  it('skips non-simulatable current with diagnostic', () => {
    const resolved = resolveCompareScenarioPlan({
      plan: { version: 1, mode: 'custom', picks: [{ kind: 'current' }, { kind: 'dummy' }], gateDifficulty: 1 },
      baseOptions: baseOpts({ scenario: 'dummy' }), data, index,
    });
    expect(resolved.picks.map((p) => p.key)).toEqual(['dummy']);
    expect(resolved.diagnostics[0]?.reason).toBe('currentUnavailable');
  });
});

describe('scenario set wire format + parsing', () => {
  it('encodes and parses round-trip', () => {
    const plan: CompareScenarioPlan = {
      version: 1, mode: 'custom', gateDifficulty: 4,
      picks: [{ kind: 'dummy' }, { kind: 'current' }, { kind: 'library', id: 'gate:4080:d4' }, { kind: 'enemy-attack' }],
    };
    const wire = encodeScenarioPlanWire(plan);
    expect(wire).toEqual({
      v: 1, mode: 'custom', gateDifficulty: 4,
      picks: ['dummy', 'current', 'library:gate:4080:d4', 'enemy-attack'],
    });
    const parsed = parseScenarioPlanWire(wire, data, index);
    expect(parsed.plan).toEqual(plan);
    expect(parsed.diagnostics).toEqual([]);
  });

  it('tolerates invalid, legacy, profile-only, duplicate and over-limit picks with diagnostics', () => {
    const profileOnlyId = data.scenarios.scenarios.find((d) => d.statsPolicy === 'profile-only')!.id;
    const parsed = parseScenarioPlanWire({
      v: 1, mode: 'custom', gateDifficulty: 50,
      picks: [
        'realm', 'bogus', { kind: 'unknown' }, `library:${profileOnlyId}`, 'library:missing:nope',
        'dummy', 'dummy', 'enemy-attack', 'current', `library:${DEFAULT_MIDGAME_PACK_ID}`, 'library:gate:4080:d1',
      ],
    }, data, index);
    expect(parsed.plan).not.toBeNull();
    expect(pickKeys(parsed.plan!.picks)).toEqual(['dummy', 'enemy-attack', 'current', `library:${DEFAULT_MIDGAME_PACK_ID}`]);
    expect(parsed.plan!.gateDifficulty).toBe(10);
    const reasons = parsed.diagnostics.map((d) => d.reason);
    for (const reason of ['legacy', 'invalid', 'profileOnly', 'unavailable', 'duplicate', 'limit']) {
      expect(reasons, reason).toContain(reason);
    }
  });

  it('returns null plan + invalid diagnostic for malformed sets; parses without data', () => {
    for (const bad of [null, 42, 'x', [], { v: 2, mode: 'custom', picks: [] }, { v: 1, mode: 'custom', picks: 'nope' }]) {
      const parsed = parseScenarioPlanWire(bad);
      expect(parsed.plan).toBeNull();
      expect(parsed.diagnostics[0]?.reason).toBe('invalid');
    }
    const noData = parseScenarioPlanWire({ v: 1, mode: 'custom', picks: ['dummy', 'library:whatever'] });
    expect(noData.plan?.picks.map(pickKeyOf)).toEqual(['dummy', 'library:whatever']);
  });

  it('creates an auto plan and exposes defensive scenario library helpers', () => {
    const plan = createAutoScenarioPlan({ signals: [emptySignal()], baseOptions: baseOpts(), data, index });
    expect(plan.mode).toBe('auto');
    expect(pickKeys(plan.picks)).toEqual(['dummy', 'enemy-attack', `library:${DEFAULT_MIDGAME_PACK_ID}`]);
    expect(DEFAULT_GATE_DIFFICULTY).toBe(1);
    const def = data.scenarios.scenarios.find((d) => d.id === DEFAULT_MIDGAME_PACK_ID)!;
    expect(scenarioDefIsSimulatable(def)).toBe(true);
    expect(scenarioDefIsSimulatable(data.scenarios.scenarios.find((d) => d.statsPolicy === 'profile-only')!)).toBe(false);
  });
});

describe('candidatePools', () => {
  it('exposes built-in pools in display group order with unique ids and complete family coverage', () => {
    const groups = BUILTIN_POOLS.map((p) => p.group);
    const order = ['general', 'archetypes', 'themes', 'classes', 'families', 'origins', 'custom'];
    for (let i = 1; i < groups.length; i++) expect(order.indexOf(groups[i]!)).toBeGreaterThanOrEqual(order.indexOf(groups[i - 1]!));
    expect(groups).not.toContain('custom');
    expect(BUILTIN_POOLS.some((p) => p.id === 'custom')).toBe(false);
    expect(new Set(BUILTIN_POOLS.map((p) => p.id)).size).toBe(BUILTIN_POOLS.length);
    expect(BUILTIN_POOLS.every((p) => p.label.trim().length > 0 && p.description.trim().length > 0)).toBe(true);

    const stattedFamilies = [...new Set(statted.map((c) => c.family))].sort((a, b) => a.localeCompare(b));
    expect(FAMILY_NAMES).toEqual(stattedFamilies);
    expect(BUILTIN_POOLS.filter((p) => p.group === 'families').map((p) => p.id)).toEqual(stattedFamilies.map((f) => `family:${f}`));
    expect(BUILTIN_POOLS.find((p) => p.id === 'family:Dragon')?.label).toBe('Dragon family');
    for (const family of ['Avatar', 'Exotic', 'Godspawn']) {
      expect(BUILTIN_POOLS.some((p) => p.id === `family:${family}`)).toBe(true);
    }
    for (const theme of THEME_IDS) expect(BUILTIN_POOLS.some((p) => p.id === `theme:${theme}`), theme).toBe(true);
    for (const archetype of ARCHETYPE_IDS) {
      expect(BUILTIN_POOLS.some((p) => p.id === `theme:${archetype}`)).toBe(true);
      expect(ARCHETYPE_BY_ID[archetype].label.trim().length).toBeGreaterThan(0);
    }
    expect(ARCHETYPE_IDS).toHaveLength(ARCHETYPE_DEFS.length);
    expect(ARCHETYPE_DEFS.map((d) => d.id)).toEqual([...ARCHETYPE_IDS]);
    expect(BUILTIN_POOLS.filter((p) => p.group === 'archetypes')).toHaveLength(ARCHETYPE_IDS.length);
    const archetypeIdSet = new Set<string>(ARCHETYPE_IDS);
    expect(BUILTIN_POOLS.filter((p) => p.group === 'themes')).toHaveLength(THEME_IDS.filter((id) => !archetypeIdSet.has(id)).length);
    for (const klass of ['Chaos', 'Death', 'Life', 'Nature', 'Sorcery']) {
      expect(BUILTIN_POOLS.some((p) => p.id === `class:${klass}`)).toBe(true);
    }
    for (const origin of ORIGIN_IDS) expect(BUILTIN_POOLS.some((p) => p.id === `origin:${origin}`)).toBe(true);
    expect(BUILTIN_POOLS.some((p) => p.id === 'efreet-burning')).toBe(false);
  });

  it('resolves every built-in pool to at least one candidate with consistent totals', () => {
    const build = efreetBuild();
    for (const pool of BUILTIN_POOLS) {
      const res = resolveCandidatePool({ data, index, build, mode: pool.id, hardMaxRd: null });
      expect(res.creatures.length, `${pool.id} creatures`).toBeGreaterThan(0);
      expect(res.eligibleCount, `${pool.id} eligible`).toBeGreaterThan(0);
      expect(res.totalCount, pool.id).toBe(statted.length);
      expect(res.skippedNoStats, pool.id).toBe(data.creatures.length - statted.length);
      expect(res.poolLabel, pool.id).toBe(pool.label);
      expect(res.theme, pool.id).toBe(themeForMode(pool.id));
    }
    const all = resolveCandidatePool({ data, index, build: emptyBuild(), mode: 'all', hardMaxRd: null });
    expect(all).toMatchObject({ totalCount: statted.length, eligibleCount: statted.length, skippedNoStats: 0, theme: null, poolLabel: 'All creatures' });
    expect(all.creatures.length).toBe(statted.length);
    expect(all.creatures.every((c) => !!c.baseStats && c.hasStats)).toBe(true);
  });

  it('matches theme traits and returns expected per-theme counts', () => {
    const cases: [{ name: string; text: string } | undefined, ThemeId, boolean][] = [
      [undefined, 'burning', false],
      [{ name: 'Burning Aura', text: 'No keyword in text' }, 'burning', true],
      [{ name: 'X', text: 'Afflicts the target with Burning.' }, 'burning', true],
      [{ name: 'X', text: 'Afflicts the target with Poisoned.' }, 'poison', true],
      [{ name: 'X', text: 'Afflicts the target with Bleeding.' }, 'bleed', true],
      [{ name: 'X', text: 'Afflicts the target with Frozen.' }, 'frozen', true],
      [{ name: 'X', text: 'Casts Deep Freeze.' }, 'frozen', true],
      [{ name: 'X', text: 'Has an independent chance to dodge attacks.' }, 'dodge', true],
      [{ name: 'X', text: 'Your creatures gain Barrier.' }, 'barrier', true],
      [{ name: 'X', text: 'Gains a random minion.' }, 'minions', true],
      [{ name: 'X', text: 'Casts spells that summon minions.' }, 'minions', true],
      [{ name: 'X', text: 'After an enemy is afflicted with a debuff.' }, 'debuffs', true],
      [{ name: 'X', text: 'Enemies take 10% more damage for each debuff they have.' }, 'debuffs', false],
      [{ name: 'X', text: 'Frozen debuff expires, this creature afflicts it with Snared.' }, 'debuffs', true],
      [{ name: 'X', text: 'Afflicts enemies with Burning.' }, 'poison', false],
    ];
    for (const [trait, theme, expected] of cases) {
      expect(themeTraitMatches(trait, theme), `${theme}: ${trait?.text ?? 'undefined'}`).toBe(expected);
    }

    const legacyPatternIds = new Set<string>(['burning', 'poison', 'bleed', 'frozen', 'debuffs']);
    for (const theme of THEME_IDS) {
      const mode = `theme:${theme}` as CandidateMode;
      const res = resolveCandidatePool({ data, index, build: emptyBuild(), mode, hardMaxRd: null });
      const expected = legacyPatternIds.has(theme)
        ? statted.filter((c) => themeTraitMatches(index.traitById.get(c.traitId), theme)
          || (theme === 'burning' && (/efreet/i.test(c.family) || /efreet/i.test(c.name)))).length
        : statted.filter((c) => creatureMatchesArchetype(c, theme as ArchetypeId, index)).length;
      expect(expected, theme).toBeGreaterThan(0);
      expect(res.theme, theme).toBe(theme);
      expect(res.eligibleCount, theme).toBe(expected);
      expect(res.creatures.length, theme).toBe(expected);
      expect(new Set(res.creatures.map((c) => c.id)).size, theme).toBe(res.creatures.length);
      expect(res.creatures.every((c) => creatureMatchesPool(c, mode, emptyBuild(), index)), theme).toBe(true);
      if (!legacyPatternIds.has(theme)) {
        expect(res.creatures.every((c) => creatureMatchesArchetype(c, theme as ArchetypeId, index)), theme).toBe(true);
      }
    }
  });

  it('exposes tag-driven readiness for every archetype pool with exact/approx/unmodeled counts', () => {
    const readiness = archetypeReadiness(data, index);
    expect(readiness.map((r) => r.id)).toEqual([...ARCHETYPE_IDS]);
    for (const ready of readiness) {
      expect(ready.candidates, ready.id).toBeGreaterThan(0);
      expect(ready.exactCandidates + ready.approxCandidates + ready.unmodeledCandidates, ready.id).toBe(ready.candidates);
      expect(ready.clauseExact + ready.clauseApprox + ready.clauseUnmodeled, ready.id).toBeGreaterThan(0);
      expect(ready.exactCandidates + ready.approxCandidates, ready.id).toBeGreaterThan(0);
      expect(ready.readinessPct, ready.id).toBeGreaterThan(0);
      const mode = `theme:${ready.id}` as CandidateMode;
      expect(themeForMode(mode)).toBe(ready.id);
      const res = resolveCandidatePool({ data, index, build: emptyBuild(), mode, hardMaxRd: null });
      expect(res.eligibleCount, ready.id).toBe(ready.candidates);
      expect(res.creatures.every((c) => creatureMatchesArchetype(c, ready.id, index)), ready.id).toBe(true);
      expect(res.poolLabel, ready.id).toBe(ready.label);
    }
    for (const id of ['on-dodge', 'resurrect', 'stat-steal'] as const) {
      expect(readiness.find((r) => r.id === id)?.candidates, id).toBeGreaterThan(0);
    }
  });

  it('normalizes theme modes and the legacy efreet-burning alias', () => {
    for (const [mode, expected] of [
      ['theme:burning', 'burning'], ['theme:minions', 'minions'], ['theme:control', 'control'],
      ['theme:on-dodge', 'on-dodge'], ['theme:extra-actions', 'extra-actions'], ['efreet-burning', 'burning'],
    ] as const) {
      expect(themeForMode(mode), mode).toBe(expected);
    }
    for (const mode of [
      'all', 'build', 'party-family', 'party-class', 'class:Chaos', 'family:Dragon', 'origin:guild', 'custom',
    ] as CandidateMode[]) {
      expect(themeForMode(mode), mode).toBeNull();
    }
    expect(themeForMode('theme:not-a-theme' as CandidateMode)).toBeNull();

    const modern = resolveCandidatePool({ data, index, build: emptyBuild(), mode: 'theme:burning', hardMaxRd: null });
    const legacy = resolveCandidatePool({ data, index, build: emptyBuild(), mode: 'efreet-burning', hardMaxRd: null });
    expect(legacy.theme).toBe('burning');
    expect(legacy.creatures.map((c) => c.id)).toEqual(modern.creatures.map((c) => c.id));
    expect(legacy.eligibleCount).toBe(modern.eligibleCount);
    expect(legacy.poolLabel).toBe(modern.poolLabel);
    expect(creatureMatchesPool(creature('Wildfire Efreet'), 'efreet-burning', emptyBuild(), index)).toBe(true);
  });

  it('matches class, family and origin pools by their data rules', () => {
    const dragon = resolveCandidatePool({ data, index, build: emptyBuild(), mode: 'family:Dragon', hardMaxRd: null });
    const dragonExpected = statted.filter((c) => c.family === 'Dragon');
    expect(dragon.creatures.length).toBe(dragonExpected.length);
    expect(dragon.creatures.every((c) => c.family === 'Dragon')).toBe(true);
    expect(dragon.creatures.some((c) => c.name === 'Dragon Scout')).toBe(true);
    expect(creatureMatchesPool(creature('Dragon Scout'), 'family:Dragon', emptyBuild(), index)).toBe(true);
    expect(creatureMatchesPool(creature('Elf Monk'), 'family:Dragon', emptyBuild(), index)).toBe(false);

    const nature = resolveCandidatePool({ data, index, build: emptyBuild(), mode: 'class:Nature', hardMaxRd: null });
    expect(nature.creatures.length).toBe(statted.filter((c) => c.klass === 'Nature').length);
    expect(nature.creatures.every((c) => c.klass === 'Nature')).toBe(true);
    expect(creatureMatchesPool(creature('Elf Monk'), 'class:Nature', emptyBuild(), index)).toBe(true);

    const originChecks: [CandidateMode, (c: Creature) => boolean][] = [
      ['origin:godspawn', (c) => c.family === 'Godspawn'],
      ['origin:exotic', (c) => c.family === 'Exotic'],
      ['origin:guild', (c) => (c.acquisition || []).some((cl) => cl.kind === 'guild')],
      ['origin:special', (c) => (c.acquisition || []).some((cl) => cl.kind === 'special')],
    ];
    for (const [mode, predicate] of originChecks) {
      const res = resolveCandidatePool({ data, index, build: emptyBuild(), mode, hardMaxRd: null });
      const expected = statted.filter(predicate);
      expect(res.creatures.length, mode).toBe(expected.length);
      expect(res.eligibleCount, mode).toBe(expected.length);
      expect(res.creatures.length, mode).toBeGreaterThan(0);
      expect(res.creatures.every(predicate), mode).toBe(true);
    }
  });

  it('handles build, party-family and party-class pools using primaries and fusions', () => {
    const dragon = creature('Dragon Scout');
    const elf = creature('Elf Monk');
    const build = buildWith({ creatureId: dragon.id, fusionId: elf.id });

    const buildPool = resolveCandidatePool({ data, index, build, mode: 'build', hardMaxRd: null });
    expect(buildPool.creatures.map((c) => c.id).sort()).toEqual([dragon.id, elf.id].sort());
    expect(buildPool.eligibleCount).toBe(2);

    const familyPool = resolveCandidatePool({ data, index, build, mode: 'party-family', hardMaxRd: null });
    expect(familyPool.creatures.length).toBe(statted.filter((c) => c.family === dragon.family || c.family === elf.family).length);
    expect(familyPool.creatures.every((c) => c.family === 'Dragon' || c.family === 'Elf')).toBe(true);
    expect(creatureMatchesPool(creature('Dragon Queen'), 'party-family', build, index)).toBe(true);
    expect(creatureMatchesPool(creature('Angel Bat'), 'party-family', build, index)).toBe(false);

    const classPool = resolveCandidatePool({ data, index, build, mode: 'party-class', hardMaxRd: null });
    expect(classPool.creatures.length).toBe(statted.filter((c) => c.klass === dragon.klass || c.klass === elf.klass).length);
    expect(classPool.creatures.every((c) => c.klass === 'Sorcery' || c.klass === 'Nature')).toBe(true);
    expect(creatureMatchesPool(creature('Elf Barbarian'), 'party-class', build, index)).toBe(true);
    expect(creatureMatchesPool(creature('Angel Bat'), 'party-class', build, index)).toBe(false);

    const efreetFamily = resolveCandidatePool({ data, index, build: efreetBuild(), mode: 'party-family', hardMaxRd: null });
    expect(efreetFamily.creatures.length).toBe(statted.filter((c) => c.family === 'Efreet').length);
    expect(efreetFamily.creatures.every((c) => c.family === 'Efreet')).toBe(true);
  });

  it('computes creature unlock realm depth like the optimizer', () => {
    const base = data.creatures[0]!;
    const synth = (kinds: string[], realmDepth: number | null = null): Creature => ({
      ...base,
      acquisition: kinds.map((kind) => ({ ...(base.acquisition[0] ?? { label: '', evidence: '', confidence: 'unknown' }), kind })),
      realmDepth,
    });
    const cases: [Creature, number, string][] = [
      [synth(['starter']), 0, 'starter'],
      [synth(['starter', 'guild']), 0, 'starter+guild'],
      [synth(['realm'], 12), 12, 'realm explicit'],
      [synth(['realm'], null), 1, 'realm default'],
      [synth(['exotic']), 30, 'exotic'],
      [synth(['stardust']), 30, 'stardust'],
      [synth(['gotg']), 240, 'gotg'],
      [synth(['guild']), 415, 'guild'],
      [synth(['special']), 415, 'special'],
      [synth(['unknown']), 999, 'unknown'],
      [synth([]), 999, 'empty'],
      [synth(['guild', 'exotic']), 30, 'guild+exotic'],
      [synth(['guild'], 20), 20, 'guild depth override'],
      [synth(['gotg'], 591), 240, 'gotg cap'],
      [creature('Animatus'), 0, 'Animatus'],
      [creature('Wildfire Efreet'), 22, 'Wildfire Efreet'],
      [creature('Ashbone Efreet'), 75, 'Ashbone Efreet'],
    ];
    for (const [c, expected, label] of cases) expect(creatureUnlockRd(c), label).toBe(expected);
  });

  it('applies hard max realm depth and rejects illegal required creatures', () => {
    const wildfire = creature('Wildfire Efreet');
    const ashbone = creature('Ashbone Efreet');
    for (const [maxRd, expectWildfire, expectAshbone] of [[0, false, false], [30, true, false]] as const) {
      const res = resolveCandidatePool({ data, index, build: emptyBuild(), mode: 'all', hardMaxRd: maxRd });
      const expected = statted.filter((c) => creatureUnlockRd(c) <= maxRd);
      expect(res.creatures.length, `rd ${maxRd}`).toBe(expected.length);
      expect(res.creatures.every((c) => creatureUnlockRd(c) <= maxRd), `rd ${maxRd}`).toBe(true);
      expect(res.creatures.some((c) => c.id === wildfire.id), `rd ${maxRd} wildfire`).toBe(expectWildfire);
      expect(res.creatures.some((c) => c.id === ashbone.id), `rd ${maxRd} ashbone`).toBe(expectAshbone);
    }
    const zero = resolveCandidatePool({ data, index, build: emptyBuild(), mode: 'all', hardMaxRd: 0 });
    expect(zero.creatures.map((c) => c.name).sort()).toEqual(statted.filter((c) => creatureUnlockRd(c) <= 0).map((c) => c.name).sort());

    const illegalRequired = resolveCandidatePool({
      data, index, build: emptyBuild(), mode: 'custom', customIds: [], hardMaxRd: 0, requiredCreatureIds: [wildfire.id],
    });
    expect(illegalRequired).toMatchObject({ eligibleCount: 0 });
    expect(illegalRequired.creatures).toHaveLength(0);

    const legalRequired = resolveCandidatePool({
      data, index, build: emptyBuild(), mode: 'custom', customIds: [], hardMaxRd: 30, requiredCreatureIds: [wildfire.id],
    });
    expect(legalRequired.eligibleCount).toBe(0);
    expect(legalRequired.creatures.map((c) => c.id)).toEqual([wildfire.id]);
  });

  it('excludes banned creatures and force-adds legal required creatures outside the pool', () => {
    const wildfire = creature('Wildfire Efreet');
    const volcanic = creature('Volcanic Efreet');
    const dragon = creature('Dragon Scout');
    const statless: Creature = {
      ...creature('Dragon Scout'), id: 'creature:synthetic-statless', name: 'Synthetic Statless', baseStats: null, hasStats: false,
    };
    const dataWithStatless: AppData = { ...data, creatures: [...data.creatures, statless] };
    const indexWithStatless = buildIndexes(dataWithStatless);

    const allBanned = resolveCandidatePool({
      data: dataWithStatless, index: indexWithStatless, build: emptyBuild(), mode: 'all', hardMaxRd: null,
      bannedCreatureIds: new Set([wildfire.id]),
    });
    expect(allBanned).toMatchObject({ totalCount: statted.length, eligibleCount: statted.length - 1, skippedNoStats: 1 });
    expect(allBanned.creatures.length).toBe(statted.length - 1);
    expect(allBanned.creatures.some((c) => c.id === wildfire.id)).toBe(false);

    const dragonBase = resolveCandidatePool({ data, index, build: emptyBuild(), mode: 'family:Dragon', hardMaxRd: null });
    expect(dragonBase.creatures.some((c) => c.id === wildfire.id)).toBe(false);
    const dragonWithRequired = resolveCandidatePool({
      data: dataWithStatless, index: indexWithStatless, build: emptyBuild(), mode: 'family:Dragon', hardMaxRd: null,
      requiredCreatureIds: [wildfire.id, dragon.id, wildfire.id, 'creature:does-not-exist', statless.id],
    });
    expect(dragonWithRequired.totalCount).toBe(statted.length);
    expect(dragonWithRequired.eligibleCount).toBe(dragonBase.eligibleCount);
    expect(dragonWithRequired.creatures.length).toBe(dragonBase.creatures.length + 1);
    expect(dragonWithRequired.creatures.filter((c) => c.id === wildfire.id).length).toBe(1);
    expect(dragonWithRequired.creatures.filter((c) => c.id === dragon.id).length).toBe(1);
    expect(dragonWithRequired.creatures.some((c) => c.id === statless.id)).toBe(false);
    expect(dragonWithRequired.creatures.find((c) => c.id === wildfire.id)?.baseStats).toBeTruthy();

    const bannedAndRequired = resolveCandidatePool({
      data, index, build: emptyBuild(), mode: 'family:Dragon', hardMaxRd: null,
      bannedCreatureIds: new Set([wildfire.id, volcanic.id]), requiredCreatureIds: [wildfire.id, volcanic.id],
    });
    expect(bannedAndRequired.creatures.some((c) => c.id === wildfire.id)).toBe(false);
    expect(bannedAndRequired.creatures.some((c) => c.id === volcanic.id)).toBe(false);
    expect(bannedAndRequired.creatures.length).toBe(dragonBase.creatures.length);
  });

  it('resolves custom pools from names and ids', () => {
    const wildfire = creature('Wildfire Efreet');
    const volcanic = creature('Volcanic Efreet');
    const statless: Creature = {
      ...creature('Dragon Scout'), id: 'creature:synthetic-statless', name: 'Synthetic Statless', baseStats: null, hasStats: false,
    };
    const dataWithStatless: AppData = { ...data, creatures: [...data.creatures, statless] };
    const indexWithStatless = buildIndexes(dataWithStatless);
    const ids = customPoolFromNames(
      ['  wildfire   efreet ', 'WILDFIRE EFREET', 'Volcanic Efreet', 'Not A Real Creature', statless.name],
      dataWithStatless, indexWithStatless,
    );
    expect(ids).toEqual([wildfire.id, volcanic.id]);

    const res = resolveCandidatePool({ data, index, build: emptyBuild(), mode: 'custom', customIds: ids, hardMaxRd: null });
    expect(res).toMatchObject({ theme: null, poolLabel: 'Custom pool', eligibleCount: 2 });
    expect(res.creatures.map((c) => c.id).sort()).toEqual([wildfire.id, volcanic.id].sort());
    expect(creatureMatchesPool(wildfire, 'custom', emptyBuild(), index, new Set(ids))).toBe(true);
    expect(creatureMatchesPool(creature('Dragon Scout'), 'custom', emptyBuild(), index, new Set(ids))).toBe(false);

    const empty = resolveCandidatePool({ data, index, build: emptyBuild(), mode: 'custom', customIds: [], hardMaxRd: null });
    expect(empty).toMatchObject({ eligibleCount: 0, totalCount: statted.length, poolLabel: 'Custom pool' });
    expect(empty.creatures).toHaveLength(0);
  });

  it('maps trait owners and filters theme traits correctly', () => {
    const owners = traitOwnerIds(data);
    const wildfire = creature('Wildfire Efreet');
    expect(owners.get(wildfire.traitId)).toContain(wildfire.id);
    for (const c of data.creatures) {
      if (c.traitId) expect(owners.get(c.traitId), c.name).toContain(c.id);
    }

    const ashes = index.traitById.get(wildfire.traitId)!;
    const bland: Trait = { ...ashes, name: 'Bland Trait', text: 'Nothing thematic here.' };
    const poolWithOwner = new Set([wildfire.id]);
    const emptyPool = new Set<string>();

    expect(poolTraitAllowed(bland, { mode: 'theme:poison', poolCreatureIds: poolWithOwner })).toBe(true);
    expect(poolTraitAllowed(bland, { mode: 'theme:poison', poolCreatureIds: emptyPool })).toBe(false);
    for (const mode of ['all', 'class:Chaos', 'custom'] as CandidateMode[]) {
      expect(poolTraitAllowed(bland, { mode, poolCreatureIds: emptyPool }), mode).toBe(true);
    }
    expect(poolTraitAllowed({ ...bland, text: 'Afflicts the target with Poisoned.' }, { mode: 'theme:poison', poolCreatureIds: emptyPool })).toBe(true);

    const master = data.traits.find((t) => t.name === 'Master of Efreets')!;
    const masterNoKeyword: Trait = { ...master, name: 'Master of Efreets', text: 'No keyword in this text.' };
    expect(poolTraitAllowed(masterNoKeyword, { mode: 'theme:burning', poolCreatureIds: emptyPool })).toBe(true);
    expect(poolTraitAllowed(masterNoKeyword, { mode: 'efreet-burning', poolCreatureIds: emptyPool })).toBe(true);
    expect(poolTraitAllowed(masterNoKeyword, { mode: 'theme:poison', poolCreatureIds: emptyPool })).toBe(false);
    expect(poolTraitAllowed(bland, { mode: 'theme:poison', poolCreatureIds: emptyPool, requiredTraitIds: [bland.id] })).toBe(true);

    const burningTrait: Trait = { ...bland, text: 'Afflicts enemies with Burning.' };
    expect(poolTraitAllowed(burningTrait, { mode: 'theme:burning', poolCreatureIds: emptyPool })).toBe(true);
    expect(poolTraitAllowed(burningTrait, { mode: 'efreet-burning', poolCreatureIds: emptyPool })).toBe(true);

    const dodgeTrait: Trait = { ...bland, name: 'Dodge Test', text: 'Has an independent 25% chance to dodge attacks.' };
    expect(archetypeTraitMatches(dodgeTrait, 'dodge')).toBe(true);
    expect(poolTraitAllowed(dodgeTrait, { mode: 'theme:dodge', poolCreatureIds: emptyPool })).toBe(true);
    expect(poolTraitAllowed(burningTrait, { mode: 'theme:resurrect', poolCreatureIds: emptyPool })).toBe(false);
    const resurrectTrait: Trait = { ...bland, name: 'Revive Test', text: 'When this creature dies, resurrect it with 50% Health.' };
    expect(archetypeTraitMatches(resurrectTrait, 'resurrect')).toBe(true);
  });
});

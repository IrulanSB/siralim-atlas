// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData, Build } from '../types';
import { buildIndexes } from './dataCore';
import { createEmptyBuild } from '../build';
import { coverageOptionsSignature } from '../compare';
import type { CompareColumn, MetricRow } from '../compareReport';
import { evaluateBuild } from './evaluate';
import { normalizeSimOptions } from './settings';
import { DEFAULT_SIM_OPTIONS, type SimMetrics, type SimOptions, type SimResult, type RngMode } from './types';
import {
  buildEnemyBenchmarkOptions,
  selectEnemyAttackBenchmark,
} from './optimizerBenchmarks';
import { DEBUFF_STATUS_IDS } from './statusRegistry';
import {
  COMPARE_PROFILE_PRIMARY_KEYS,
  buildCompareOverview,
  clearCompareEvaluationCache,
  compareEvalCacheKey,
  compareEvaluationCacheSize,
  compareOptionsSignature,
  computeScenarioOutcome,
  evaluateCompareBuild,
  evaluateScenarioOutcome,
  getCachedCompareEvaluation,
  keyNumberRowsForProfile,
  losingMetricsForIndex,
  mechanismsFromMetrics,
  profileMetricView,
} from './compareEvaluate';

function readShard<T>(name: string): T {
  const url = new URL(`../../../public/data/${name}.json`, import.meta.url);
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T;
}

const data: AppData = {
  meta: readShard<AppData['meta']>('meta'),
  creatures: readShard<AppData['creatures']>('creatures'),
  traits: readShard<AppData['traits']>('traits'),
  materials: readShard<AppData['materials']>('materials'),
  spells: readShard<AppData['spells']>('spells'),
  specs: readShard<AppData['specs']>('specs'),
  perks: readShard<AppData['perks']>('perks'),
  relics: readShard<AppData['relics']>('relics'),
  cards: readShard<AppData['cards']>('cards'),
  artifactMods: readShard<AppData['artifactMods']>('artifactMods'),
  gemProps: readShard<AppData['gemProps']>('gemProps'),
  reference: readShard<AppData['reference']>('reference'),
  rules: readShard<AppData['rules']>('rules'),
  sharedBuilds: readShard<AppData['sharedBuilds']>('sharedBuilds'),
  scenarios: readShard<AppData['scenarios']>('scenarios'),
};
const index = buildIndexes(data);

function makeBuild(name: string, creatures: string[], id = `build_${name.toLowerCase().replace(/\W+/g, '_')}`): Build {
  const b = createEmptyBuild(data.meta.snapshot, name);
  b.id = id;
  b.specializationId = 'spec:evoker';
  creatures.forEach((cid, i) => { if (b.party[i]) b.party[i].creatureId = cid; });
  return b;
}

function opts(overrides: Partial<SimOptions> = {}): SimOptions {
  return normalizeSimOptions({ ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 3, ...overrides });
}

function numericMetrics(m: SimMetrics): Omit<SimMetrics, 'log' | 'trace'> {
  const { log: _log, trace: _trace, ...rest } = m;
  return rest;
}

// ---------------------------------------------------------------------------
// Synthetic SimResult factory for outcome/metric-profile tests
// ---------------------------------------------------------------------------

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
  const rng = o.rng ?? 'expected';
  const dmg = o.dmg;
  return {
    rng,
    totalDamage: dmg,
    rawDamage: o.raw ?? dmg,
    overkillDamage: o.overkill ?? 0,
    damagePerTurn: [dmg],
    perTurn: [],
    ttkTurns: o.ttk === undefined ? 3 : o.ttk,
    ...(o.clear ? { clearTurns: o.ttk === undefined ? 3 : o.ttk } : {}),
    targetHp: 5000,
    enemyHpRemainingPct: o.enemyHp ?? (o.clear ? 0 : 0),
    damageTaken: o.taken ?? 100,
    healingDone: o.heal ?? 0,
    teamHpRemainingPct: o.surv ?? 100,
    deaths: o.deaths ?? 0,
    firstActor: 'Hero',
    allyOrder: ['Hero'],
    breakdown: [{ source: 'Attack', kind: 'attack', amount: dmg, pct: 100 }],
    log: [],
    combatants: [
      {
        side: 'ally', name: 'Hero', klass: 'Chaos', slot: 0,
        base: statBlock(o.speed ?? 100), final: statBlock(o.speed ?? 100),
        maxHp: 100, hpRemaining: 100, spellGems: [], artifact: null, traits: [],
      },
    ],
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
    key: e.key,
    name: e.name,
    result: e.result,
    error: e.error ?? null,
    empty: e.empty ?? false,
  }));
}

describe('compare evaluation cache + equality', () => {
  it('matches evaluateBuild numerically for dummy, enemy-attack and library scenarios (and is cached)', () => {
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
      expect(quick.result!.coverage.pct).toBe(full.coverage.pct);
      expect(quick.result!.coverage.modeled).toBe(full.coverage.modeled);
      expect(quick.result!.coverage.total).toBe(full.coverage.total);
      expect(quick.result!.enemyCoverage?.pct).toBe(full.enemyCoverage?.pct);
      expect(quick.result!.bounds).toEqual(full.bounds);
      expect(quick.result!.assumptions).toEqual(full.assumptions);
    }
  });

  it('is deterministic across repeated runs (grant-trait mutation guard) and caches by fingerprint+options', () => {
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
    const key2 = compareEvalCacheKey(build, options, 'compare');
    expect(key1).toBe(key2);
    expect(compareEvalCacheKey(build, { ...options, horizon: 4 }, 'compare')).not.toBe(key1);
    const edited = { ...build, party: build.party.map((s, i) => (i === 0 ? { ...s, notes: 'ignored cosmetic' } : s)) };
    expect(compareEvalCacheKey(edited, options, 'compare')).toBe(key1);
    const changed = { ...build, ascensionAllSpecs: true };
    expect(compareEvalCacheKey(changed, options, 'compare')).not.toBe(key1);

    // New equivalent options object with different key insertion order hits the same cache key.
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

    const good = makeBuild('Good', ['creature:aegis-angel']);
    const goodOutcome = evaluateCompareBuild(good, data, index, opts());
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
      expect(other.coverage.pct).toBe(a.coverage.pct);
      expect(other.coverage.modeled).toBe(a.coverage.modeled);
      expect(other.coverage.total).toBe(a.coverage.total);
      expect(other.coverage.entries.length).toBe(a.coverage.entries.length);
      expect(other.coverage.ignored).toEqual(a.coverage.ignored);
    }
    expect((a.enemyCoverage?.total ?? 0)).toBe(0);
    expect((b.enemyCoverage?.total ?? 0)).toBeGreaterThan(0);
    expect((c.enemyCoverage?.total ?? 0)).toBeGreaterThan(0);

    // Scenario-independent coverage signature; scenario-sensitive evaluation signature.
    const sigs = [dummyOpts, enemyOpts, gateOpts].map((o) => coverageOptionsSignature(o));
    expect(new Set(sigs).size).toBe(1);
    const evalSigs = [dummyOpts, enemyOpts, gateOpts].map((o) => compareOptionsSignature(o));
    expect(new Set(evalSigs).size).toBe(3);
  });
});

describe('metric profiles, Pareto outcomes, rationale and overall verdict', () => {
  it('filters metric rows per profile (dummy hides survival; enemy-attack and clear reorder focus keys)', () => {
    const a = fakeResult({ dmg: 1000, ttk: 3, best: 1200, worst: 600, speed: 110, surv: 90, taken: 50, deaths: 0, heal: 20 });
    const b = fakeResult({ dmg: 800, ttk: 4, best: 900, worst: 700, speed: 100, surv: 100, taken: 10, deaths: 0, heal: 10 });
    const cols = columnsOf([{ key: 'a', name: 'Alpha', result: a }, { key: 'b', name: 'Beta', result: b }]);
    const dummy = evaluateScenarioOutcome({ pickKey: 'dummy', title: 'Dummy', profile: 'dummy', columns: cols, horizon: 5, isClear: false });
    expect(dummy.outcome.metricView.primary.map((r) => r.key)).toEqual(['exp', 'ttk', 'cons', 'speed']);
    expect(dummy.outcome.metricView.scored.map((r) => r.key)).toEqual(COMPARE_PROFILE_PRIMARY_KEYS.dummy);
    expect(dummy.outcome.metricView.hidden.map((r) => r.key).sort()).toEqual(['deaths', 'surv', 'taken']);
    expect(dummy.outcome.metricView.secondary.map((r) => r.key)).toEqual(expect.arrayContaining(['best', 'worst', 'heal', 'cov', 'first']));
    expect(dummy.outcome.metricView.notes.join(' ')).toMatch(/Survival metrics .* hidden/);
    // Survival metrics never count toward dummy leads.
    const dummySummary = dummy.outcome.leadSummary;
    expect(dummySummary.totalOutcome).toBe(COMPARE_PROFILE_PRIMARY_KEYS.dummy.length);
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

  it('classifies Best / Pareto / Dominated and honors ties without an opaque score', () => {
    // Alpha: best damage + TTK; Beta: best consistency (100%) and speed tie; Gamma dominated by both.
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
    expect(outcome.cells[0].status).toBe('best');
    expect(outcome.cells[0].label).toBe('Best');
    expect(outcome.cells[0].leads).toBe(2); // exp + ttk
    expect(outcome.cells[1].status).toBe('pareto');
    expect(outcome.cells[1].pareto).toBe(true);
    expect(outcome.cells[1].leads).toBe(1); // cons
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
    // Key numbers: expected damage + turns to kill
    expect(outcome.cells[0].keyNumbers.map((k) => k.key)).toEqual(['exp', 'ttk']);
    expect(outcome.cells[0].keyNumbers[0].text).toBe('1.00k');

    // Row sanity: best badges match.
    const expRow = rows.find((r) => r.key === 'exp')!;
    expect(expRow.bestIndices).toEqual([0]);

    // Identical builds tie everywhere => Best · tied on both, no unique leader.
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

    // Pending cells are isolated and never declare winners.
    const pending = computeScenarioOutcome({
      pickKey: 'p', title: 'Pending', profile: 'dummy', rows,
      columns: cols, pendingIndices: [0],
    });
    expect(pending.pending).toBe(true);
    expect(pending.cells.every((c) => c.status === 'pending')).toBe(true);
    expect(pending.verdictText).toBe('');
  });

  it('handles a single evaluated build, empty columns and evaluation errors', () => {
    const only = fakeResult({ dmg: 600, ttk: 4, best: 600, worst: 600 });
    const cols = columnsOf([
      { key: 'a', name: 'Solo', result: only },
      { key: 'b', name: 'Broken', result: null, error: 'boom' },
      { key: 'c', name: 'Empty', result: null, empty: true },
    ]);
    const outcome = evaluateScenarioOutcome({ pickKey: 'd', title: 'Dummy', profile: 'dummy', columns: cols, horizon: 5, isClear: false });
    expect(outcome.outcome.comparableEntries).toBe(1);
    expect(outcome.outcome.cells[0].status).toBe('only');
    expect(outcome.outcome.cells[0].label).toBe('Only build');
    expect(outcome.outcome.cells[1].status).toBe('error');
    expect(outcome.outcome.cells[2].status).toBe('empty');
    expect(outcome.outcome.verdictText).toContain('only evaluated build');
    expect(outcome.outcome.rationale.join(' ')).toMatch(/Only one build evaluated/);
    // Empty builds are excluded winners.
    const overview = buildCompareOverview([outcome.outcome], ['Solo', 'Broken', 'Empty']);
    expect(overview.scenarioCount).toBe(0);
    expect(overview.entries[0].leadsIn).toBe(0);
    expect(overview.entries[0].onlyIn).toBe(1);
  });

  it('computes overall verdict "leads in N of M scenarios" and losing metrics', () => {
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
    expect(overview.scenarioCount).toBe(2);
    expect(overview.totalScenarios).toBe(2);
    expect(overview.entries[0].leadsIn).toBe(1); // dummy (+ maybe clear)
    expect(overview.entries[1].leadsIn).toBeGreaterThanOrEqual(1);
    expect(overview.verdictText).toMatch(/leads in \d of 2 scenarios|Tied on scenario leads at/);
    expect(overview.leaderIndices.length).toBeGreaterThanOrEqual(1);
    // Alpha leads dummy but loses clear to Beta (Beta better survival/deaths/enemyHp/waves/cons), so overall tied 1-1.
    expect(overview.entries[0].leadsIn).toBe(1);
    expect(overview.entries[1].leadsIn).toBe(1);
    expect(overview.verdictText).toContain('Tied on scenario leads at 1 of 2 scenarios: Alpha, Beta.');

    const losingBeta = losingMetricsForIndex([dummyOutcome.outcome, clearOutcome.outcome], { dummy: 'Dummy', gate: 'Gate proxy' }, 1, 3);
    expect(losingBeta.length).toBeGreaterThan(0);
    expect(losingBeta[0].scenarioKey).toBe('dummy');
    expect(losingBeta[0].metricKey).toBe('exp');
    expect(losingBeta[0].bestNames).toEqual(['Alpha']);
    expect(losingBeta[0].valueText).toBe('800');
    const losingAlpha = losingMetricsForIndex([dummyOutcome.outcome, clearOutcome.outcome], { dummy: 'Dummy', gate: 'Gate proxy' }, 0, 12);
    expect(losingAlpha.some((l) => l.scenarioKey === 'gate' && l.metricKey === 'surv')).toBe(true);
    expect(losingAlpha.some((l) => l.scenarioKey === 'gate' && l.metricKey === 'surv' && l.bestNames.includes('Beta'))).toBe(true);
    // Beta is best in every dummy metric except exp/ttk? Beta leads cons; Alpha best exp+ttk.
    // No losing metric for the dominant focus metrics is reported when the build is best.
    expect(losingBeta.every((l) => l.metricKey !== 'cons')).toBe(true);
  });

  it('extracts info-only mechanism counters from SimMetrics', () => {
    const debuffId = String(DEBUFF_STATUS_IDS[0] ?? 'burning');
    const metrics = fakeMetric({
      dmg: 100,
      extra: {
        statusApplications: 7,
        triggersFired: 12,
        dodges: 2,
        crits: 4,
        resurrections: 1,
        minionsSummoned: 3,
        engineStats: {
          actionTypes: {},
          statusesApplied: { [debuffId]: 3, [debuffId.toUpperCase()]: 2 },
          triggers: {},
          damageByKind: { attack: 100, spell: 0, indirect: 0 },
        },
      },
    });
    const counts = mechanismsFromMetrics(metrics);
    expect(counts.debuffs).toBeGreaterThanOrEqual(3);
    expect(counts.statusApplications).toBe(7);
    expect(counts.triggers).toBe(12);
    expect(counts.dodges).toBe(2);
    expect(counts.crits).toBe(4);
    expect(counts.resurrections).toBe(1);
    expect(counts.minions).toBe(3);
    expect(mechanismsFromMetrics(null)).toEqual({ debuffs: 0, statusApplications: 0, triggers: 0, dodges: 0, crits: 0, resurrections: 0, minions: 0 });
  });
});

describe('profile view helpers', () => {
  it('profileMetricView falls back gracefully when optional rows are absent', () => {
    const rows: MetricRow[] = [];
    const view = profileMetricView(rows, 'clear');
    expect(view.primary).toEqual([]);
    expect(view.scored).toEqual([]);
    expect(view.notes.length).toBeGreaterThan(0);
  });
});

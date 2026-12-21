// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData, Build } from './types';
import { buildIndexes } from './sim/dataCore';
import { createEmptyBuild, specPerks } from './build';
import type { CoverageSummary, SimMetrics, SimResult } from './sim/types';
import {
  bestIndicesFor,
  buildCompareCsv,
  buildCompareMarkdown,
  buildMetricRows,
  buildSourceComparison,
  columnLeadLabel,
  coverageCaution,
  coverageInfoFromSummary,
  coverageSummaryText,
  diffBuilds,
  diffChangedLines,
  formatDelta,
  formatGemsText,
  groupMetricRows,
  leadSummaryText,
  missingPlanItems,
  sourceKindLabel,
  summarizeLeads,
  teamRowsForBuild,
  type CompareColumn,
  type CompareReportInput,
} from './compareReport';

function readShard<T>(name: string): T {
  const url = new URL(`../../public/data/${name}.json`, import.meta.url);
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

function metrics(over: Partial<SimMetrics> = {}): SimMetrics {
  return {
    rng: 'expected',
    totalDamage: 1000,
    rawDamage: 1000,
    overkillDamage: 0,
    damagePerTurn: [500, 500],
    perTurn: [],
    ttkTurns: 2,
    targetHp: 1000,
    enemyHpRemainingPct: 0,
    damageTaken: 100,
    healingDone: 0,
    teamHpRemainingPct: 100,
    deaths: 0,
    firstActor: 'Alpha',
    allyOrder: ['Alpha'],
    breakdown: [],
    log: [],
    combatants: [
      { side: 'ally', name: 'Alpha', klass: 'Chaos', slot: 0, base: { health: 100, attack: 50, intelligence: 50, defense: 50, speed: 40 }, final: { health: 100, attack: 50, intelligence: 50, defense: 50, speed: 40 }, maxHp: 100, hpRemaining: 100, spellGems: [], artifact: null, traits: [] },
    ],
    ...over,
  };
}

function coverage(over: Partial<CoverageSummary> = {}): CoverageSummary {
  return { total: 10, modeled: 8, pct: 80, entries: [], ignored: [], ...over };
}

interface ResultOpts {
  expected?: Partial<SimMetrics>;
  best?: Partial<SimMetrics>;
  worst?: Partial<SimMetrics>;
  coverage?: Partial<CoverageSummary>;
  assumptions?: string[];
}

function simResult(opts: ResultOpts = {}): SimResult {
  const expected = metrics(opts.expected);
  const best = metrics({ ...opts.expected, ...opts.best, totalDamage: opts.best?.totalDamage ?? expected.totalDamage });
  const worst = metrics({ ...opts.expected, ...opts.worst, totalDamage: opts.worst?.totalDamage ?? expected.totalDamage });
  return {
    expected,
    best,
    worst,
    bounds: { low: worst.totalDamage, high: best.totalDamage },
    coverage: coverage(opts.coverage),
    assumptions: opts.assumptions ?? ['Assumption A'],
    options: {} as SimResult['options'],
  };
}

function column(name: string, result: SimResult | null, extra: Partial<CompareColumn> = {}): CompareColumn {
  return { key: `k:${name}`, name, result, error: null, empty: false, ...extra };
}

const CLEAR = { isClear: true, horizon: 5 };
const DUMMY = { isClear: false, horizon: 5 };

describe('metric rows: groups, clear rows, collapsing bounds', () => {
  it('groups rows in order, collapses identical bounds and adds clear rows', () => {
    const cols = [
      column('A', simResult({ expected: { rawDamage: 1400, overkillDamage: 400, waves: 3, wavesCleared: 3, clearTurns: 2 }, best: { totalDamage: 1000 }, worst: { totalDamage: 1000 } })),
      column('B', simResult({ expected: { rawDamage: 1300, overkillDamage: 100, waves: 3, wavesCleared: 2, clearTurns: null, ttkTurns: null, totalDamage: 1000, enemyHpRemainingPct: 20 }, best: { totalDamage: 1000 }, worst: { totalDamage: 1000 } })),
    ];
    const rows = buildMetricRows(cols, CLEAR);
    const keys = rows.map((r) => r.key);
    expect(keys).toEqual(['exp', 'raw', 'overkill', 'heal', 'surv', 'taken', 'deaths', 'enemyHp', 'cons', 'cov', 'ttk', 'waves', 'speed', 'first']);
    expect(keys).not.toContain('best');
    expect(keys).not.toContain('worst');
    expect(rows.find((r) => r.key === 'exp')!.definition).toMatch(/collapsed/i);
    expect(rows.find((r) => r.key === 'exp')!.label).toBe('Damage to clear');

    const raw = rows.find((r) => r.key === 'raw')!;
    expect(raw.cells.map((c) => c.raw)).toEqual([1400, 1300]);
    const over = rows.find((r) => r.key === 'overkill')!;
    expect(over.dir).toBe('min');
    expect(over.cells.map((c) => c.raw)).toEqual([400, 100]);
    const enemyHp = rows.find((r) => r.key === 'enemyHp')!;
    expect(enemyHp.cells[0].raw).toBe(0);
    expect(enemyHp.cells[1].raw).toBe(20);
    expect(enemyHp.bestIndices).toEqual([0]);
    const waves = rows.find((r) => r.key === 'waves')!;
    expect(waves.cells.map((c) => c.text)).toEqual(['3/3', '2/3']);
    expect(waves.bestIndices).toEqual([0]);
    // ttk: A cleared in 2, B did not clear → A best; raw rank uses horizon+1 for B.
    const ttk = rows.find((r) => r.key === 'ttk')!;
    expect(ttk.cells.map((c) => c.raw)).toEqual([2, 6]);
    expect(ttk.cells[1].text).toBe('>5');

    const groups = groupMetricRows(rows);
    expect(groups.map((g) => g.key)).toEqual(['offense', 'defense', 'reliability', 'ordering']);
    expect(groups.map((g) => g.label)).toEqual(['Offense', 'Defense & survival', 'Reliability & plan', 'Ordering & turns']);
    expect(groups[0].rows.map((r) => r.key)).toEqual(['exp', 'raw', 'overkill', 'heal']);
    expect(groups[1].rows.map((r) => r.key)).toEqual(['surv', 'taken', 'deaths', 'enemyHp']);
    expect(groups[2].rows.map((r) => r.key)).toEqual(['cons', 'cov']);
    expect(groups[3].rows.map((r) => r.key)).toEqual(['ttk', 'waves', 'speed', 'first']);
  });

  it('keeps Best-case and Worst-case damage rows when bounds differ and omits clear rows in dummy mode', () => {
    const cols = [
      column('A', simResult({ expected: { totalDamage: 1000 }, best: { totalDamage: 1300 }, worst: { totalDamage: 700 } })),
      column('B', simResult({ expected: { totalDamage: 900 }, best: { totalDamage: 1200 }, worst: { totalDamage: 600 } })),
    ];
    const dummyRows = buildMetricRows(cols, DUMMY);
    expect(dummyRows.map((r) => r.key)).toEqual(['exp', 'best', 'worst', 'heal', 'surv', 'taken', 'deaths', 'cons', 'cov', 'ttk', 'speed', 'first']);
    expect(dummyRows.find((r) => r.key === 'exp')!.label).toBe('Expected damage');
    expect(dummyRows.find((r) => r.key === 'best')!.cells.map((c) => c.raw)).toEqual([1300, 1200]);
    // Clear scenario with no waves data still emits raw/overkill/enemyHp but not waves.
    const clearRows = buildMetricRows(cols, CLEAR);
    expect(clearRows.map((r) => r.key)).toContain('raw');
    expect(clearRows.map((r) => r.key)).not.toContain('waves');
  });

  it('handles empty/error columns gracefully', () => {
    const cols = [
      column('A', simResult({ expected: { totalDamage: 500 } })),
      column('B', null, { error: 'boom' }),
      column('C', null, { empty: true }),
    ];
    const rows = buildMetricRows(cols, DUMMY);
    const exp = rows.find((r) => r.key === 'exp')!;
    expect(exp.cells.map((c) => c.text)).toEqual(['500', 'Error', '—']);
    expect(exp.cells[1].raw).toBeNull();
    expect(exp.bestIndices).toEqual([]);
    expect(exp.comparable).toBe(false);
    expect(exp.cells[1].delta).toBeNull();
    expect(rows.find((r) => r.key === 'first')!.cells.map((c) => c.text)).toEqual(['Alpha', 'Error', '—']);
  });
});

describe('tied-best detection', () => {
  it('returns all tied-best indices and handles single/empty values', () => {
    expect(bestIndicesFor([100, 100, 50], 'max')).toEqual([0, 1]);
    expect(bestIndicesFor([100, 100, 100], 'max')).toEqual([0, 1, 2]);
    expect(bestIndicesFor([100, 80, 90], 'max')).toEqual([0]);
    expect(bestIndicesFor([4, 2, 2], 'min')).toEqual([1, 2]);
    expect(bestIndicesFor([100, null, null], 'max')).toEqual([]);
    expect(bestIndicesFor([100, 50], 'none')).toEqual([]);
    expect(bestIndicesFor([Number.NaN, 5], 'max')).toEqual([]);
  });

  it('marks tied best cells on metric rows (Best · tied)', () => {
    const cols = [
      column('A', simResult({ expected: { totalDamage: 1000, teamHpRemainingPct: 80 } })),
      column('B', simResult({ expected: { totalDamage: 1000, teamHpRemainingPct: 60 } })),
      column('C', simResult({ expected: { totalDamage: 500, teamHpRemainingPct: 60 } })),
    ];
    const rows = buildMetricRows(cols, DUMMY);
    const exp = rows.find((r) => r.key === 'exp')!;
    expect(exp.bestIndices).toEqual([0, 1]);
    expect(exp.isTie).toBe(true);
    const surv = rows.find((r) => r.key === 'surv')!;
    expect(surv.bestIndices).toEqual([0]);
    expect(surv.isTie).toBe(false);
    // All equal → every column is tied best.
    const equalCols = [
      column('A', simResult({ expected: { totalDamage: 1000 } })),
      column('B', simResult({ expected: { totalDamage: 1000 } })),
    ];
    expect(buildMetricRows(equalCols, DUMMY).find((r) => r.key === 'exp')!.bestIndices).toEqual([0, 1]);
  });
});

describe('deltas vs starting build', () => {
  it('formats percent, pp, turns saved and absolute deltas including zero/error baselines', () => {
    expect(formatDelta('pct', 'max', 100, 150, 'damage')).toEqual({ text: '+50%', tone: 'better' });
    expect(formatDelta('pct', 'max', 100, 50, 'damage')).toEqual({ text: '−50%', tone: 'worse' });
    expect(formatDelta('pct', 'min', 100, 90, 'damage')).toEqual({ text: '−10%', tone: 'better' });
    expect(formatDelta('pct', 'max', 0, 50, 'damage')).toEqual({ text: '+50', tone: 'better' });
    expect(formatDelta('pct', 'max', 0, 0, 'damage')).toEqual({ text: '±0%', tone: 'same' });
    expect(formatDelta('pp', 'max', 80, 75, 'percent')).toEqual({ text: '−5 pp', tone: 'worse' });
    expect(formatDelta('pp', 'max', 80, 80, 'percent')).toEqual({ text: '±0 pp', tone: 'same' });
    expect(formatDelta('turnsSaved', 'min', 4, 2, 'turns')).toEqual({ text: 'saves 2 turns', tone: 'better' });
    expect(formatDelta('turnsSaved', 'min', 2, 4, 'turns')).toEqual({ text: '+2 turns', tone: 'worse' });
    expect(formatDelta('turnsSaved', 'min', 2, 2, 'turns')).toEqual({ text: '±0 turns', tone: 'same' });
    expect(formatDelta('abs', 'min', 2, 0, 'deaths')).toEqual({ text: '−2 deaths', tone: 'better' });
    expect(formatDelta('abs', 'min', 0, 1, 'deaths')).toEqual({ text: '+1 death', tone: 'worse' });
    expect(formatDelta('abs', 'max', 2, 3, 'waves')).toEqual({ text: '+1 wave', tone: 'better' });
    // Missing / non-finite baselines or values produce no delta.
    expect(formatDelta('pct', 'max', null, 100, 'damage')).toBeNull();
    expect(formatDelta('pct', 'max', 100, null, 'damage')).toBeNull();
    expect(formatDelta('pct', 'max', Number.NaN, 100, 'damage')).toBeNull();
    expect(formatDelta('none', 'max', 100, 120)).toBeNull();
    expect(formatDelta('pct', 'none', 100, 120)).toBeNull();
  });

  it('attaches deltas to every non-starting column and handles errors / ttk non-clears', () => {
    const cols = [
      column('Start', simResult({ expected: { totalDamage: 1000, healingDone: 200, teamHpRemainingPct: 80, deaths: 1, clearTurns: null, ttkTurns: null, waves: 2, wavesCleared: 1 } })),
      column('Better', simResult({ expected: { totalDamage: 1500, healingDone: 100, teamHpRemainingPct: 90, deaths: 0, clearTurns: 3, ttkTurns: 3, waves: 2, wavesCleared: 2 } })),
      column('Broken', null, { error: 'engine error' }),
    ];
    const rows = buildMetricRows(cols, CLEAR);
    const exp = rows.find((r) => r.key === 'exp')!;
    expect(exp.cells[0].delta).toBeNull();
    expect(exp.cells[1].delta).toEqual({ text: '+50%', tone: 'better' });
    expect(exp.cells[2].delta).toBeNull();
    expect(rows.find((r) => r.key === 'heal')!.cells[1].delta).toEqual({ text: '−50%', tone: 'worse' });
    expect(rows.find((r) => r.key === 'surv')!.cells[1].delta).toEqual({ text: '+10 pp', tone: 'better' });
    expect(rows.find((r) => r.key === 'deaths')!.cells[1].delta).toEqual({ text: '−1 death', tone: 'better' });
    const ttk = rows.find((r) => r.key === 'ttk')!;
    expect(ttk.cells[1].delta).toEqual({ text: 'clears in 3 turns', tone: 'better' });
    expect(ttk.cells[2].delta).toBeNull();
    // Baseline error → no deltas even though later columns evaluated.
    const errorBase = buildMetricRows([
      column('Start', null, { error: 'bad' }),
      column('B', simResult({ expected: { totalDamage: 2000 } })),
    ], DUMMY);
    expect(errorBase.find((r) => r.key === 'exp')!.cells[1].delta).toBeNull();
    expect(errorBase.find((r) => r.key === 'exp')!.cells[1].text).toBe('2.00k');
  });
});

describe('leads, ties, N/A summary', () => {
  it('excludes coverage and info rows from outcome leads', () => {
    const cols = [
      // A: best damage, healing; tied speed; coverage high (must not count)
      column('A', simResult({ expected: { totalDamage: 2000, healingDone: 500, deaths: 2, damageTaken: 100, teamHpRemainingPct: 90, firstActor: 'A' }, coverage: { pct: 99, total: 10, modeled: 10 } })),
      // B: same damage (tie), more healing, fewer deaths, better team HP; coverage low (must not count against)
      column('B', simResult({ expected: { totalDamage: 2000, healingDone: 600, deaths: 0, damageTaken: 100, teamHpRemainingPct: 90, firstActor: 'B' }, coverage: { pct: 20, total: 10, modeled: 2 } })),
      // C: error column → many N/A
      column('C', null, { error: 'nope' }),
    ];
    const rows = buildMetricRows(cols, DUMMY);
    const summary = summarizeLeads(rows, cols.length);
    expect(summary.ties[0]).toBeGreaterThan(0);
    expect(summary.ties[1]).toBeGreaterThan(0);
    expect(summary.leads[2]).toBe(0);
    expect(summary.ties[2]).toBe(0);
    // Coverage row has much higher value for A but must never create a lead.
    const withCoverageOnly = buildMetricRows([
      column('A', simResult({ expected: { totalDamage: 1000 }, coverage: { pct: 100, total: 10, modeled: 10 } })),
      column('B', simResult({ expected: { totalDamage: 1000 }, coverage: { pct: 10, total: 10, modeled: 1 } })),
    ], DUMMY);
    const onlyCov = withCoverageOnly.filter((r) => r.key === 'cov');
    expect(onlyCov[0].grade).toBe('quality');
    expect(onlyCov[0].countsTowardLeads).toBe(false);
    // Plan quality never receives a Best marker (no plan-quality win for coverage).
    expect(onlyCov[0].bestIndices).toEqual([]);
    expect(onlyCov[0].isTie).toBe(false);
    const summaryCov = summarizeLeads(withCoverageOnly.filter((r) => r.key === 'cov'), 2);
    expect(summaryCov.totalOutcome).toBe(0);
    expect(summaryCov.leads).toEqual([0, 0]);
    // Info row excluded too.
    const firstRow = rows.find((r) => r.key === 'first')!;
    expect(firstRow.countsTowardLeads).toBe(false);
    expect(firstRow.bestIndices).toEqual([]);
    // Metric-level accounting: unique leads + tied metrics + N/A = total outcome metrics.
    const totalOutcome = summary.totalOutcome;
    expect(summary.leads.reduce((sum, n) => sum + n, 0) + summary.tiedMetrics + summary.na).toBe(totalOutcome);
    expect(summary.comparable).toBe(summary.tiedMetrics + summary.leads.reduce((sum, n) => sum + n, 0));
    expect(summary.leads[2]).toBe(0);
    expect(summary.ties[2]).toBe(0);
  });

  it('builds leader sentences and per-column labels without saying wins', () => {
    const cols = [
      column('A', simResult({ expected: { totalDamage: 2000, deaths: 0, healingDone: 500 } })),
      column('B', simResult({ expected: { totalDamage: 1500, deaths: 0, healingDone: 500 } })),
      column('C', null, { error: 'nope' }),
    ];
    const rows = buildMetricRows(cols, DUMMY);
    const summary = summarizeLeads(rows, 3);
    const text = leadSummaryText(summary, ['A', 'B', 'C']);
    expect(text).toContain('A leads');
    expect(text).not.toMatch(/wins?/i);
    expect(text).toMatch(/N\/A/);
    expect(columnLeadLabel(summary, 0)).toMatch(/^\d+ leads? · \d+ tie(?:s)? · \d+ N\/A$/);
    // Complete tie on every comparable outcome metric (except deaths/heal ties).
    const tieCols = [
      column('A', simResult({ expected: { totalDamage: 1000, deaths: 1, healingDone: 100, damageTaken: 10, teamHpRemainingPct: 90, firstActor: 'A' } })),
      column('B', simResult({ expected: { totalDamage: 1000, deaths: 1, healingDone: 100, damageTaken: 10, teamHpRemainingPct: 90, firstActor: 'B' } })),
    ];
    const tieSummary = summarizeLeads(buildMetricRows(tieCols, DUMMY), 2);
    expect(leadSummaryText(tieSummary, ['A', 'B'])).toMatch(/No unique leads/);
    // Col A strictly leads all outcome metrics when B is weaker.
    const leadCols = [
      column('A', simResult({ expected: { totalDamage: 2000, deaths: 0, healingDone: 500, damageTaken: 50, teamHpRemainingPct: 95 } })),
      column('B', simResult({ expected: { totalDamage: 1000, deaths: 2, healingDone: 100, damageTaken: 200, teamHpRemainingPct: 60 } })),
    ];
    const leadSummary = summarizeLeads(buildMetricRows(leadCols, DUMMY), 2);
    expect(leadSummaryText(leadSummary, ['A', 'B'])).toMatch(/^A leads \d+ of \d+ outcome metrics/);
    expect(leadSummaryText(summarizeLeads([], 2), ['A', 'B'])).toMatch(/No outcome metrics/);
    expect(leadSummaryText(summary, ['A'])).toBe('');
  });
});

describe('coverage caution and summaries', () => {
  it('warns when coverage differs or is uniformly low, with modeled/total and unmodeled names', () => {
    const high = coverage({ pct: 90, modeled: 9, total: 10, ignored: ['Foo', 'Bar'] });
    const low = coverage({ pct: 40, modeled: 4, total: 10, ignored: ['Baz'] });
    const differs = coverageCaution([{ name: 'A', coverage: high }, { name: 'B', coverage: low }]);
    expect(differs.show).toBe(true);
    expect(differs.differs).toBe(true);
    expect(differs.low).toBe(false);
    expect(differs.text).toMatch(/Coverage differs between these builds/i);
    expect(differs.values[0]).toMatchObject({ name: 'A', pct: 90, modeled: 9, total: 10, unmodeledCount: 2 });
    expect(differs.values[0].unmodeled).toEqual(['Foo', 'Bar']);

    // Uniformly low (even when equal) → caution, low only.
    const lowSame = coverageCaution([
      { name: 'A', coverage: coverage({ pct: 55, modeled: 6, total: 11 }) },
      { name: 'B', coverage: coverage({ pct: 55, modeled: 6, total: 11 }) },
    ]);
    expect(lowSame.show).toBe(true);
    expect(lowSame.differs).toBe(false);
    expect(lowSame.low).toBe(true);
    expect(lowSame.text).toMatch(/low/i);
    expect(lowSame.text).toMatch(/70%/);

    // High and equal → no caution.
    const fine = coverageCaution([
      { name: 'A', coverage: coverage({ pct: 85 }) },
      { name: 'B', coverage: coverage({ pct: 85 }) },
    ]);
    expect(fine.show).toBe(false);
    expect(fine.text).toBe('');
    // At threshold (70) not low.
    const atThreshold = coverageCaution([{ name: 'A', coverage: coverage({ pct: 70 }) }]);
    expect(atThreshold.show).toBe(false);
    // Errors/missing coverage don't trigger caution by themselves.
    expect(coverageCaution([{ name: 'A', coverage: null }, { name: 'B', coverage: null }]).show).toBe(false);
  });

  it('formats coverage summaries with fraction and unmodeled names', () => {
    const info = coverageInfoFromSummary(coverage({ pct: 60, modeled: 6, total: 10, ignored: ['A', 'B', 'C', 'D'] }));
    expect(info).toMatchObject({ pct: 60, modeled: 6, total: 10, unmodeledCount: 4 });
    expect(coverageSummaryText(info)).toBe('60% modeled (6/10) · 4 unmodeled: A, B, C +1 more');
    expect(coverageSummaryText(coverageInfoFromSummary(coverage({ pct: 100, total: 5, modeled: 5, ignored: [] })))).toBe('100% modeled (5/5) · 0 unmodeled');
    expect(coverageSummaryText(coverageInfoFromSummary(coverage({ pct: 100, total: 0, modeled: 0, ignored: [] })))).toBe('No active effects (0/0 modeled)');
    expect(coverageInfoFromSummary(null)).toBeNull();
  });
});

describe('loadout / team diff helpers', () => {
  function buildWith(over: Partial<Build> = {}): Build {
    const b = createEmptyBuild(data.meta.snapshot, 'Test build');
    b.id = 'build_diff';
    b.specializationId = 'spec:evoker';
    const slot = b.party[0];
    slot.creatureId = 'creature:aegis-angel';
    slot.fusionId = 'creature:diamond-paragon';
    slot.notes = 'Lead slot';
    slot.artifact.typeId = index.artifactTypeById.keys().next().value ?? null;
    const spellId = index.spellById.keys().next().value ?? null;
    slot.gems[0].spellId = spellId;
    slot.gems[0].tier = 5;
    slot.gems[0].propertyIds[0] = index.gemPropById.keys().next().value ?? null;
    slot.nether.enabled = true;
    slot.nether.rarity = 1;
    slot.nether.traitIds[0] = index.traitById.keys().next().value ?? null;
    const relicId = index.relicById.keys().next().value ?? null;
    b.relics = [{ id: 'relic_1', relicId, bearer: 0, rank: 2 }];
    const perkId = index.perkById.keys().next().value ?? null;
    b.perkRanks = perkId ? { [perkId]: 2 } : {};
    b.anointments = perkId ? [perkId] : [];
    const cardId = index.cardById.keys().next().value ?? null;
    b.cardTargets = cardId ? { [cardId]: 1 } : {};
    const guildId = data.reference.guilds[0]?.id ?? 'guild_1';
    b.guildTargets = { [guildId]: 4 };
    b.notes = 'Base notes';
    return b;
  }

  it('includes slots, artifacts, gems properties, nether, relics and team plan rows', () => {
    const base = buildWith();
    const target = buildWith();
    target.party[0].notes = 'Changed slot note';
    target.party[1].creatureId = 'creature:asura-blooddrinker';
    target.relics = [{ id: 'relic_1', relicId: index.relicById.keys().next().value ?? null, bearer: 0, rank: 5 }];
    const perkIds = [...index.perkById.keys()];
    target.anointments = perkIds.slice(0, 2);
    target.perkRanks = { [perkIds[0]]: 5 };
    target.cardTargets = { [[...index.cardById.keys()][0]]: 3 };
    target.guildTargets = { [data.reference.guilds[0]?.id ?? 'guild_1']: 10 };
    target.notes = 'Target notes';
    target.ascensionAllSpecs = true;

    const diff = diffBuilds(base, target, { data, index });
    expect(diff.sections.map((s) => s.key)).toEqual(['team', 'slot-0', 'slot-1', 'slot-2', 'slot-3', 'slot-4', 'slot-5']);
    const team = diff.sections[0];
    expect(team.label).toBe('Team & plan');
    const labels = team.rows.map((r) => r.label);
    expect(labels).toEqual(['Specialization', 'Ascension mode', 'Anointments', 'Perk ranks', 'Card targets', 'Guild targets', 'Build notes']);
    expect(team.rows.find((r) => r.label === 'Anointments')!.changed).toBe(true);
    expect(team.rows.find((r) => r.label === 'Perk ranks')!.changed).toBe(true);
    expect(team.rows.find((r) => r.label === 'Card targets')!.changed).toBe(true);
    expect(team.rows.find((r) => r.label === 'Guild targets')!.changed).toBe(true);
    expect(team.rows.find((r) => r.label === 'Build notes')!.changed).toBe(true);
    expect(team.rows.find((r) => r.label === 'Ascension mode')!.changed).toBe(true);
    expect(team.rows.find((r) => r.label === 'Specialization')!.changed).toBe(false);

    const slot0 = diff.sections.find((s) => s.key === 'slot-0')!;
    expect(slot0.label).toContain('Slot 1');
    expect(slot0.rows.find((r) => r.label === 'Slot commentary')!.changed).toBe(true);
    expect(slot0.rows.some((r) => r.label === 'Slot notes')).toBe(false);
    expect(slot0.rows.find((r) => r.label === 'Relic')!.changed).toBe(true);
    // Gem text exposes property names inline (not just a title tooltip).
    const gemText = formatGemsText(base.party[0], index);
    const gemPropName = index.gemPropById.get(base.party[0].gems[0].propertyIds[0] as string)?.name;
    expect(gemText).toContain('T5');
    if (gemPropName) expect(gemText).toContain(gemPropName);
    const artifactText = slot0.rows.find((r) => r.label === 'Artifact')!.target;
    expect(artifactText.length).toBeGreaterThan(2);
    expect(slot0.rows.find((r) => r.label === 'Nether stone')!.target).toContain('rarity 1');

    const slot1 = diff.sections.find((s) => s.key === 'slot-1')!;
    expect(slot1.changedCount).toBeGreaterThan(0);
    expect(slot1.rows.find((r) => r.label === 'Creature')!.changed).toBe(true);
    expect(slot1.label).toContain('Slot 2');

    expect(diff.changedCount).toBe(diff.sections.reduce((sum, s) => sum + s.changedCount, 0));
    expect(diff.changedCount).toBeGreaterThanOrEqual(8);
    const lines = diffChangedLines(diff);
    expect(lines.some((line) => line.includes('Anointments'))).toBe(true);
    expect(lines.some((line) => line.includes('→'))).toBe(true);

    // Identical build → no differences; null base → no changed flags.
    const sameDiff = diffBuilds(base, buildWith(), { data, index });
    expect(sameDiff.changedCount).toBe(0);
    const noBase = diffBuilds(null, target, { data, index });
    expect(noBase.changedCount).toBe(0);
    expect(noBase.sections[0].rows.every((r) => r.base === '—' && !r.changed)).toBe(true);
    expect(diffChangedLines(null)).toEqual([]);
  });

  it('orders team perk rows by author pick order and labels slot commentary', () => {
    const b = buildWith();
    b.specializationId = 'spec:evoker';
    const perks = specPerks(b, data).filter((p) => !p.ascension).slice(0, 2);
    expect(perks).toHaveLength(2);
    b.perkRanks = { [perks[0].id]: 2, [perks[1].id]: 1 };
    b.perkOrder = [perks[1].id, perks[0].id];
    const rows = teamRowsForBuild(b, index, data);
    expect(rows.find((r) => r.key === 'perkRanks')!.value).toBe(`1. ${perks[1].name} +1; 2. ${perks[0].name} +2`);
    const diff = diffBuilds(null, b, { data, index });
    const slot0 = diff.sections.find((s) => s.key === 'slot-0')!;
    expect(slot0.rows.some((r) => r.label === 'Slot commentary')).toBe(true);
    expect(slot0.rows.some((r) => r.label === 'Slot notes')).toBe(false);
  });

  it('exposes team rows and missing-plan items for picker rows', () => {
    const b = buildWith();
    const rows = teamRowsForBuild(b, index, data);
    expect(rows.find((r) => r.key === 'anointments')!.value).not.toBe('—');
    expect(rows.find((r) => r.key === 'guildTargets')!.value).toContain('rank 4');
    expect(missingPlanItems(b, index)).toEqual([]);
    const empty = createEmptyBuild(data.meta.snapshot, 'Empty');
    expect(missingPlanItems(empty, index)).toContain('Party creatures');
    empty.party[0].creatureId = 'creature:aegis-angel';
    const missing = missingPlanItems(empty, index);
    expect(missing).toEqual(['Artifact type', 'Spell Gems', 'Relics', 'Anointments', 'Perk ranks', 'Card targets', 'Guild targets']);
  });
});

describe('damage by source union', () => {
  it('unions sources across builds with kind labels, cells and totals', () => {
    const comp = buildSourceComparison([
      [
        { source: 'Attack', kind: 'attack', amount: 100, pct: 60 },
        { source: 'Spell: Fireball', kind: 'spell', amount: 50, pct: 40 },
      ],
      [
        { source: 'Attack', kind: 'attack', amount: 120, pct: 50 },
        { source: 'Trait: Smolder', kind: 'trait', amount: 100, pct: 50 },
      ],
      null,
    ]);
    expect(comp.totals).toEqual([150, 220, 0]);
    expect(comp.rows.map((r) => r.source)).toEqual(['Attack', 'Trait: Smolder', 'Spell: Fireball']);
    const attack = comp.rows[0];
    expect(attack.kind).toBe('attack');
    expect(attack.cells).toEqual([{ amount: 100, pct: 60 }, { amount: 120, pct: 50 }, null]);
    expect(attack.total).toBe(220);
    expect(attack.max).toBe(120);
    expect(comp.rows[1].cells).toEqual([null, { amount: 100, pct: 50 }, null]);
    expect(comp.rows[2].total).toBe(50);
    expect(sourceKindLabel('attack')).toBe('Attack');
    expect(sourceKindLabel('attack + spell')).toBe('Attack + Spell');
    expect(sourceKindLabel('')).toBe('Other');
    // Same source listed twice within one column merges amounts.
    const merged = buildSourceComparison([[{ source: 'Attack', kind: 'attack', amount: 10, pct: 25 }, { source: 'Attack', kind: 'attack', amount: 30, pct: 75 }]]);
    expect(merged.rows[0].cells[0]).toEqual({ amount: 40, pct: 100 });
    expect(merged.totals).toEqual([40]);
    expect(buildSourceComparison([]).rows).toEqual([]);
  });
});

describe('Markdown and CSV reports', () => {
  it('renders complete Markdown and CSV including best markers, deltas, sources, coverage, team plan', () => {
    const cols = [
      column('Evoker Start', simResult({ expected: { totalDamage: 1000, rawDamage: 1200, overkillDamage: 200, waves: 1, wavesCleared: 1, clearTurns: 2, teamHpRemainingPct: 80, healingDone: 100, deaths: 1, breakdown: [{ source: 'Attack', kind: 'attack', amount: 1000, pct: 100 }] }, coverage: { pct: 80, modeled: 8, total: 10, ignored: ['Foo'] } })),
      column('Evoker Better', simResult({ expected: { totalDamage: 1500, rawDamage: 2000, overkillDamage: 500, waves: 1, wavesCleared: 1, clearTurns: 1, teamHpRemainingPct: 90, healingDone: 200, deaths: 0, breakdown: [{ source: 'Attack', kind: 'attack', amount: 1000, pct: 66.7 }, { source: 'Spell: Fireball', kind: 'spell', amount: 500, pct: 33.3 }] }, coverage: { pct: 60, modeled: 6, total: 10, ignored: ['Foo', 'Bar'] } })),
    ];
    const rows = buildMetricRows(cols, CLEAR);
    const leadSummary = summarizeLeads(rows, 2);
    const leadText = leadSummaryText(leadSummary, cols.map((c) => c.name));
    const sources = buildSourceComparison(cols.map((c) => c.result!.expected.breakdown));
    const caution = coverageCaution(cols.map((c) => ({ name: c.name, coverage: c.result!.coverage })));
    const team = [
      { label: 'Anointments', values: ['—', 'Perk A, Perk B'] },
      { label: 'Build notes', values: ['Keep it simple', 'First line\nSecond "quoted", clause'] },
    ];
    const report: CompareReportInput = {
      title: 'Compare builds',
      generatedAt: 'Dec 21, 2026',
      snapshot: data.meta.snapshot,
      scenario: 'Clear · Custom encounter',
      scenarioDetail: '1 wave / 1 enemy · Lv 100',
      settingsSummary: 'Ally Lv 100 · Enemy Lv 100 · 5 turns · Benchmark gear',
      columns: cols.map((c) => ({ name: c.name, kind: 'Saved build' })),
      metricRows: rows,
      leadSummary,
      leadText,
      coverage: cols.map((c) => {
        const info = coverageInfoFromSummary(c.result!.coverage)!;
        return { name: c.name, pct: info.pct, modeled: info.modeled, total: info.total, unmodeled: info.unmodeled };
      }),
      coverageCaution: caution.text,
      sources,
      teamRows: team,
      diffLines: ['Evoker Better · Team & plan · Anointments: — → Perk A, Perk B'],
      notes: ['Coverage (plan quality) is excluded from outcome leads.'],
      includeDeltas: true,
    };
    const md = buildCompareMarkdown(report);
    expect(md).toContain('# Siralim Atlas — Compare builds');
    expect(md).toContain('**Scenario:** Clear · Custom encounter — 1 wave / 1 enemy · Lv 100');
    expect(md).toContain('**Settings:** Ally Lv 100');
    expect(md).toContain('## Leader summary');
    expect(md).toContain('## Metrics');
    expect(md).toContain('**Offense**');
    expect(md).toContain('**Defense & survival**');
    expect(md).toContain('**Reliability & plan**');
    expect(md).toContain('**Ordering & turns**');
    expect(md).toContain('[best]');
    expect(md).toContain('(+50%)');
    expect(md).toContain('Coverage caution');
    expect(md).toContain('## Damage by source');
    expect(md).toContain('| Attack | Attack |');
    expect(md).toContain('| Total |');
    expect(md).toContain('## Coverage');
    expect(md).toContain('Evoker Start**: 80% modeled (8/10) — unmodeled: Foo');
    expect(md).toContain('## Team & plan');
    expect(md).toContain('Perk A, Perk B');
    expect(md).toContain('## Differences vs starting build');
    expect(md).toContain('## Notes');
    expect(md).not.toMatch(/ wins? /i);

    const csv = buildCompareCsv(report);
    const lines = csv.split('\r\n').filter(Boolean);
    expect(lines[0]).toBe('Section,Metric,Evoker Start,Evoker Better');
    expect(lines.some((l) => l.startsWith('Offense,Damage to clear,1.00k,1.50k [best] (+50%)'))).toBe(true);
    const covMetricLine = lines.find((l) => l.startsWith('Reliability & plan,Modeled coverage,'));
    expect(covMetricLine).toBe('Reliability & plan,Modeled coverage,80%,60% (−20 pp)');
    expect(lines.some((l) => l.startsWith('Reliability & plan,Modeled coverage,80% [best]'))).toBe(false);
    expect(md).toContain('| Modeled coverage | 80% | 60% (−20 pp) |');
    expect(lines.some((l) => l.startsWith('Damage by source,Attack (Attack),1.00k (100%),1.00k (66.7%)'))).toBe(true);
    expect(lines.some((l) => l.startsWith('Damage by source,Total,1.00k,1.50k'))).toBe(true);
    expect(lines.some((l) => l.startsWith('Coverage,Modeled coverage %,80%,60%'))).toBe(true);
    expect(lines.some((l) => l.startsWith('Coverage,Unmodeled effects,Foo,Foo; Bar'))).toBe(true);
    // Commas, quotes and newlines are RFC-4180 escaped.
    const notesLine = lines.find((l) => l.startsWith('Team & plan,Build notes,'));
    expect(notesLine).toBe('Team & plan,Build notes,Keep it simple,"First line\nSecond ""quoted"", clause"');
    expect(lines.some((l) => l.startsWith('Differences vs starting build,'))).toBe(true);
  });

  it('omits deltas when includeDeltas is false and handles empty reports', () => {
    const cols = [
      column('A', simResult({ expected: { totalDamage: 1000 } })),
      column('B', simResult({ expected: { totalDamage: 1500 } })),
    ];
    const rows = buildMetricRows(cols, DUMMY);
    const input: CompareReportInput = { scenario: 'Training dummy', columns: cols.map((c) => ({ name: c.name })), metricRows: rows, includeDeltas: false };
    const md = buildCompareMarkdown(input);
    expect(md).toContain('| Expected damage | 1.00k | 1.50k [best] |');
    expect(md).not.toContain('(+50%)');
    const csv = buildCompareCsv(input);
    expect(csv).toContain('Offense,Expected damage,1.00k,1.50k [best]');
    expect(csv).not.toContain('+50%');
    const empty = buildCompareMarkdown({ scenario: 'Training dummy', columns: [], metricRows: [] });
    expect(empty).toContain('No metrics available.');
  });
});

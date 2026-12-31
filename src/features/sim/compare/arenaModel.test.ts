import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Build } from '../../../lib/types';
import type { SimOptions } from '../../../lib/sim/types';
import type { CompareOverview, CompareScenarioOutcome } from '../../../lib/sim/compareEvaluate';
import type { MetricRow } from '../../../lib/compareReport';
import type { CompareMetricProfile, ResolvedCompareScenarioPick } from '../../../lib/sim/compareScenarios';
import { DEFAULT_SIM_OPTIONS } from '../../../lib/sim/types';
import {
  activeScenarioLeader, buildArenaInsights, buildSoloScorecard, formatMetricRawText, leaderRawForRow, metricBarForCell,
  numbersHandoffForPick, replayCacheKey, scenarioPolicyLabel, scenarioReplayOptions, selectHeadlineMetricRows,
} from './arenaModel';
import { SoloScorecard } from './SoloScorecard';
import type { ScenarioPanelData } from './types';
import {
  COMPARE_RAIL_COLLAPSED_KEY, parseCompareRailCollapsed, readCompareRailCollapsed, writeCompareRailCollapsed,
} from './compareRail';

function cell(raw: number | null, text: string, delta: MetricRow['cells'][number]['delta'] = null) {
  return { raw, text, delta };
}

function makeRow(over: Partial<MetricRow> & { key: string; label: string }): MetricRow {
  const cells = over.cells ?? [cell(100, '100'), cell(80, '80')];
  return {
    group: 'offense', groupLabel: 'Offense', definition: `${over.label} definition`, dir: 'max', grade: 'outcome',
    deltaKind: 'pct', format: 'damage', cells, bestIndices: [], isTie: false, comparable: true, countsTowardLeads: true,
    ...over,
  };
}

function makeOutcome(over: Partial<CompareScenarioOutcome>): CompareScenarioOutcome {
  const cells = over.cells ?? [];
  return {
    pickKey: 'dummy', title: 'Training Dummy', profile: 'dummy', names: ['A', 'B', 'C'],
    metricView: { profile: 'dummy', primary: [], secondary: [], hidden: [], scored: [], notes: [] },
    leadSummary: { leads: [0, 0, 0], ties: [0, 0, 0], na: 0, comparable: 0, tiedMetrics: 0, totalOutcome: 0 },
    leadText: '', verdictText: 'Verdict text.', rationale: [], cells, comparableEntries: 0, validIndices: [],
    pending: false, caveats: [], enemyCoverage: [], mechanisms: [], keyNumbers: [[], [], []], ...over,
  };
}

function makeCell(index: number, status: CompareScenarioOutcome['cells'][number]['status'], leads = 0, ties = 0): CompareScenarioOutcome['cells'][number] {
  return {
    index, status,
    label: status === 'best' ? 'Best' : status === 'best-tied' ? 'Best · tied' : status === 'pareto' ? 'Pareto' : status === 'dominated' ? 'Dominated' : status === 'only' ? 'Only build' : status === 'pending' ? 'Evaluating…' : status === 'empty' ? 'No creatures' : 'Error',
    pareto: status === 'best' || status === 'best-tied' || status === 'pareto',
    leads, ties, na: 0, comparable: 1, dominatedBy: [],
    keyNumbers: [{ key: 'exp', label: 'Expected damage', text: '1.2M' }],
  };
}

function makePick(over: Partial<ResolvedCompareScenarioPick> & { key: string; label: string }): ResolvedCompareScenarioPick {
  const profile: CompareMetricProfile = over.profile ?? 'dummy';
  return {
    spec: { kind: 'dummy' }, effectiveKind: 'dummy', isCurrent: false, isAuto: true,
    options: { ...DEFAULT_SIM_OPTIONS }, resolved: {} as ResolvedCompareScenarioPick['resolved'],
    summary: {} as ResolvedCompareScenarioPick['summary'], detail: '', profile, typeLabel: 'Dummy', badges: [],
    reasons: [], warnings: [], caveats: [], isProxy: false, libraryDef: null, actorSummary: 'Lv 100', ...over,
  };
}

describe('arena board headline metrics, bars and leader summary', () => {
  const rows = [
    makeRow({ key: 'exp', label: 'Expected damage' }),
    makeRow({ key: 'ttk', label: 'Turns to kill', dir: 'min' }),
    makeRow({ key: 'cons', label: 'Consistency' }),
    makeRow({ key: 'speed', label: 'Speed' }),
    makeRow({ key: 'heal', label: 'Healing done' }),
    makeRow({ key: 'waves', label: 'Waves cleared' }),
    makeRow({ key: 'enemyHp', label: 'Enemy HP left', dir: 'min' }),
  ];

  it('selects curated headline rows per objective with primary fallback, row cap and no duplicates', () => {
    expect(selectHeadlineMetricRows({ primary: rows }, 'dummy').map((r) => r.key)).toEqual(['exp', 'ttk', 'cons', 'speed']);
    expect(selectHeadlineMetricRows({ primary: rows }, 'clear').map((r) => r.key)).toEqual(['ttk', 'waves', 'enemyHp', 'cons']);
    expect(selectHeadlineMetricRows({ primary: rows }, 'enemy-attack').map((r) => r.key)).toEqual(['cons', 'ttk', 'enemyHp']);
    const sparse = selectHeadlineMetricRows({ primary: [makeRow({ key: 'exp', label: 'Damage' }), makeRow({ key: 'raw', label: 'Raw damage' })] }, 'clear');
    expect(sparse.map((r) => r.key)).toEqual(['exp', 'raw']);
    expect(selectHeadlineMetricRows({ primary: rows }, 'dummy', 2).map((r) => r.key)).toEqual(['exp', 'ttk']);
  });

  it('normalizes max/min bars, ties, N/A cells and raw values with leader deltas', () => {
    const row = makeRow({
      key: 'exp', label: 'Expected damage', cells: [cell(1000, '1k'), cell(800, '800'), cell(1200, '1.2k')], bestIndices: [2],
    });
    expect(leaderRawForRow(row)).toBe(1200);
    const a = metricBarForCell(row, 0);
    expect(a).toMatchObject({ isBest: false, widthPct: 83, valueText: '1k', rawText: '1,000', deltaTone: 'worse' });
    expect(a.deltaText).toContain('%');
    expect(metricBarForCell(row, 2)).toMatchObject({ widthPct: 100, isBest: true, deltaText: 'Leader', deltaTone: 'leader' });

    const minRow = makeRow({
      key: 'deaths', label: 'Deaths', dir: 'min', deltaKind: 'abs', format: 'deaths',
      cells: [cell(0, '0'), cell(1, '1'), cell(2, '2')], bestIndices: [0],
    });
    expect(leaderRawForRow(minRow)).toBe(0);
    expect(metricBarForCell(minRow, 0)).toMatchObject({ widthPct: 100, deltaTone: 'leader' });
    expect(metricBarForCell(minRow, 1)).toMatchObject({ isBest: false, widthPct: 4, deltaText: '+1 death', deltaTone: 'worse' });

    const tiedRow = makeRow({
      key: 'cons', label: 'Consistency', format: 'percent', cells: [cell(90, '90%'), cell(70, '70%'), cell(90, '90%')],
      bestIndices: [0, 2], isTie: true,
    });
    expect(metricBarForCell(tiedRow, 0)).toMatchObject({ deltaText: 'Tied best', deltaTone: 'tied', isTiedBest: true });
    const naRow = makeRow({
      key: 'first', label: 'Acts first', dir: 'none', deltaKind: 'none', format: 'text',
      cells: [cell(null, 'A'), cell(null, '—')], bestIndices: [], comparable: false, countsTowardLeads: false,
    });
    expect(metricBarForCell(naRow, 1)).toMatchObject({ available: false, widthPct: 0, deltaText: null, deltaTone: 'na' });

    expect(formatMetricRawText(makeRow({ key: 'exp', label: 'Damage', cells: [cell(1234567.4, '1.2M')] }), 0)).toBe('1,234,567');
    expect(formatMetricRawText(makeRow({ key: 'surv', label: 'Team HP left', format: 'percent', cells: [cell(66.666, '67%')] }), 0)).toBe('66.67%');
    expect(formatMetricRawText(makeRow({ key: 'ttk', label: 'Turns', format: 'turns', cells: [cell(1, '1 turn')] }), 0)).toBe('1 turn');
  });

  it('reports pending, unique leader + margin, ties, no-leader and single-build leader states', () => {
    const pickLabel = 'Training Dummy';
    const pending = activeScenarioLeader({ pickLabel, outcome: makeOutcome({ pending: true }), names: ['A', 'B'] });
    expect(pending.pending).toBe(true);
    expect(pending.title).toContain('Evaluating');

    const scored = makeRow({
      key: 'exp', label: 'Expected damage', cells: [cell(1200, '1.2k'), cell(1000, '1k'), cell(900, '900')], bestIndices: [0],
    });
    const unique = activeScenarioLeader({
      pickLabel,
      outcome: makeOutcome({
        cells: [makeCell(0, 'best', 1), makeCell(1, 'pareto'), makeCell(2, 'dominated')],
        metricView: { profile: 'dummy', primary: [scored], secondary: [], hidden: [], scored: [scored], notes: [] },
        comparableEntries: 3, validIndices: [0, 1, 2],
      }),
      names: ['A', 'B', 'C'],
    });
    expect(unique).toMatchObject({ unique: true, leaders: [0], title: 'A leads Training Dummy', marginLabel: 'Expected damage' });
    expect(unique.marginText).toContain('20%');
    expect(unique.detail).toContain('Expected damage');

    const tieRow = makeRow({
      key: 'exp', label: 'Expected damage', cells: [cell(100, '100'), cell(80, '80'), cell(100, '100')], bestIndices: [0, 2], isTie: true,
    });
    const tied = activeScenarioLeader({
      pickLabel,
      outcome: makeOutcome({
        cells: [makeCell(0, 'best-tied'), makeCell(1, 'pareto'), makeCell(2, 'best-tied')],
        metricView: { profile: 'dummy', primary: [tieRow], secondary: [], hidden: [], scored: [tieRow], notes: [] },
        comparableEntries: 3, validIndices: [0, 1, 2], verdictText: 'A and C share top leads.',
      }),
      names: ['A', 'B', 'C'],
    });
    expect(tied).toMatchObject({ tied: true, leaders: [0, 2], title: 'A & C share the lead in Training Dummy', marginText: 'Tied' });

    const noLeader = activeScenarioLeader({
      pickLabel,
      outcome: makeOutcome({
        cells: [makeCell(0, 'pareto'), makeCell(1, 'pareto')], comparableEntries: 2, validIndices: [0, 1], verdictText: 'No build leads.',
      }),
      names: ['A', 'B'],
    });
    expect(noLeader).toMatchObject({ leaders: [], detail: 'No build leads.' });
    expect(noLeader.title).toContain('No outright leader');
    const only = activeScenarioLeader({
      pickLabel,
      outcome: makeOutcome({ cells: [makeCell(0, 'only')], comparableEntries: 1, validIndices: [0], verdictText: 'A is the only evaluated build.' }),
      names: ['A'],
    });
    expect(only.title).toContain('only evaluated build');
  });
});

describe('arena insights and replay/Numbers handoff', () => {
  it('derives overview, profile, tradeoff, pareto, mechanisms and caveat cards and handles pending', () => {
    const expRow = makeRow({
      key: 'exp', label: 'Expected damage', cells: [cell(1200, '1.2k'), cell(1000, '1k'), cell(900, '900')], bestIndices: [0],
    });
    const outcome = makeOutcome({
      cells: [makeCell(0, 'best', 1), makeCell(1, 'pareto'), makeCell(2, 'dominated')],
      metricView: { profile: 'dummy', primary: [expRow], secondary: [], hidden: [], scored: [expRow], notes: [] },
      comparableEntries: 3, validIndices: [0, 1, 2], verdictText: 'A leads on expected damage.',
      rationale: ['A leads Expected damage: 1.2k (next: B 1k).', 'Tradeoff: A leads damage while B keeps more team HP (80% vs 50%).'],
      mechanisms: [
        { index: 0, counts: { debuffs: 1, statusApplications: 2, triggers: 12, dodges: 0, crits: 3, resurrections: 0, minions: 1 } },
        { index: 1, counts: { debuffs: 0, statusApplications: 1, triggers: 4, dodges: 2, crits: 0, resurrections: 0, minions: 0 } },
        { index: 2, counts: { debuffs: 0, statusApplications: 0, triggers: 0, dodges: 0, crits: 0, resurrections: 0, minions: 0 } },
      ],
    });
    const pick = makePick({ key: 'dummy', label: 'Training Dummy' });
    const overview: CompareOverview = {
      scenarioCount: 1, totalScenarios: 1,
      entries: [
        { index: 0, name: 'A', leadsIn: 1, tiedIn: 0, paretoIn: 0, dominatedIn: 0, onlyIn: 0, notEvaluatedIn: 0 },
        { index: 1, name: 'B', leadsIn: 0, tiedIn: 0, paretoIn: 1, dominatedIn: 0, onlyIn: 0, notEvaluatedIn: 0 },
        { index: 2, name: 'C', leadsIn: 0, tiedIn: 0, paretoIn: 0, dominatedIn: 1, onlyIn: 0, notEvaluatedIn: 0 },
      ],
      leaderIndices: [0], leaderLeads: 1, leaderTied: false, verdictText: 'A leads in 1 of 1 scenario.',
    };
    const insights = buildArenaInsights({
      overview, panels: [{ pick, outcome }], names: ['A', 'B', 'C'], activeKey: 'dummy',
      caveats: ['Partial party: B has 5/6 creatures.', 'Same plan: A and C match.', 'Proxy scenario caveat.', 'Third extra caveat.'],
    });
    const ids = insights.map((i) => i.id);
    for (const id of ['overall', 'profile-dummy', 'scenario-shape', 'tradeoff', 'pareto', 'mechanisms', 'caveats']) {
      expect(ids).toContain(id);
    }
    expect(insights.find((i) => i.id === 'overall')!.chips!.some((c) => c.label.includes('A: 1 lead'))).toBe(true);
    expect(insights.find((i) => i.id === 'tradeoff')!.body).not.toMatch(/^tradeoff:/i);
    expect(insights.find((i) => i.id === 'tradeoff')!.body).toContain('A leads damage');
    expect(insights.find((i) => i.id === 'pareto')!.body).toContain('A: 1/1 front');
    expect(insights.find((i) => i.id === 'mechanisms')!.body).toContain('Info only — not scored');
    expect(insights.find((i) => i.id === 'caveats')!.body).toContain('+2 more');

    const pendingInsights = buildArenaInsights({
      overview: { scenarioCount: 0, totalScenarios: 1, entries: [], leaderIndices: [], leaderLeads: 0, leaderTied: false, verdictText: 'Evaluating scenarios…' },
      panels: [{ pick, outcome: makeOutcome({ pending: true }) }], names: ['A', 'B'], caveats: [],
    });
    expect(pendingInsights.some((i) => i.kind === 'pending')).toBe(true);
    expect(pendingInsights.some((i) => i.kind === 'mechanisms')).toBe(false);
  });

  it('clones full replay options, isolates cache keys, hands off picks to Numbers and labels policies honestly', () => {
    const build = { id: 'b1', name: 'Build 1', party: [] } as unknown as Build;
    const base: SimOptions = {
      ...DEFAULT_SIM_OPTIONS, horizon: 7, gearMode: 'max', lightweight: true,
      baseline: { guildBonuses: true, mastery: false, knowledge: true, personality: true },
    };
    const replay = scenarioReplayOptions(base);
    expect(replay.lightweight).toBeUndefined();
    expect(replay).toMatchObject({ horizon: 7, gearMode: 'max', baseline: base.baseline });
    expect(replay.baseline).not.toBe(base.baseline);
    expect('lightweight' in base).toBe(true);

    const opts = { ...DEFAULT_SIM_OPTIONS };
    const k1 = replayCacheKey('mine:b1', 'dummy', build, opts);
    expect(k1).not.toBe(replayCacheKey('mine:b1', 'enemy-attack', build, opts));
    expect(k1).not.toBe(replayCacheKey('mine:b1', 'dummy', build, { ...opts, horizon: 8 }));
    expect(k1).toBe(replayCacheKey('mine:b1', 'dummy', build, { ...opts, lightweight: true }));

    const library = numbersHandoffForPick({
      key: 'library:realm:pack:amalgam-gardens:rd64', spec: { kind: 'library', id: 'realm:pack:amalgam-gardens:rd64' },
    });
    expect(library.search).toBe('?pick=library%3Arealm%3Apack%3Aamalgam-gardens%3Ard64');
    expect(library.state).toEqual({ scenarioPick: { kind: 'library', id: 'realm:pack:amalgam-gardens:rd64' } });
    expect(numbersHandoffForPick({ key: 'dummy', spec: { kind: 'dummy' } })).toEqual({
      search: '?pick=dummy', state: { scenarioPick: { kind: 'dummy' } },
    });
    expect(numbersHandoffForPick({ key: 'current', spec: { kind: 'current' } })).toEqual({
      search: '?pick=current', state: { scenarioPick: { kind: 'current' } },
    });
    const resolvedOptions: SimOptions = { ...DEFAULT_SIM_OPTIONS, horizon: 7, gearMode: 'max', objective: 'no-loss' };
    const full = numbersHandoffForPick({ key: 'dummy', spec: { kind: 'dummy' } }, resolvedOptions);
    expect(full.search).toMatch(/^\?run=/);
    expect(full.state).toEqual({ simOptions: resolvedOptions });
    expect(full.state.scenarioPick).toBeUndefined();

    expect(scenarioPolicyLabel(makePick({ key: 'dummy', label: 'D', libraryDef: { statsPolicy: 'data-backed' } as ResolvedCompareScenarioPick['libraryDef'] }))).toBe('Game data-backed');
    expect(scenarioPolicyLabel(makePick({ key: 'dummy', label: 'D', libraryDef: { statsPolicy: 'proxy' } as ResolvedCompareScenarioPick['libraryDef'] }))).toBe('Proxy stats');
    expect(scenarioPolicyLabel(makePick({ key: 'dummy', label: 'D' }))).toBeNull();
    expect(scenarioPolicyLabel(makePick({ key: 'dummy', label: 'D', isProxy: true }))).toBe('Proxy template');
  });
});

describe('single-build scorecard (solo Compare state)', () => {
  function makeSoloPanel(): ScenarioPanelData {
    const pick = makePick({
      key: 'dummy', label: 'Training Dummy', profile: 'dummy', typeLabel: 'Dummy', actorSummary: 'Lv 100 dummy',
      reasons: ['Matches this build’s acquisition depth.'],
    });
    const exp = makeRow({
      key: 'exp', label: 'Expected damage', cells: [cell(1234, '1.23k')],
    });
    const ttk = makeRow({
      key: 'ttk', label: 'Turns to kill', dir: 'min', format: 'turns', cells: [cell(4, '4 turns')],
    });
    const outcome = makeOutcome({
      pickKey: 'dummy', title: 'Training Dummy', profile: 'dummy', names: ['Solo'],
      metricView: {
        profile: 'dummy', primary: [exp, ttk], secondary: [], hidden: [], scored: [exp, ttk],
        notes: ['Scenario focus metrics: Expected damage, Turns to kill.'],
      },
      cells: [{ ...makeCell(0, 'only'), keyNumbers: [{ key: 'exp', label: 'Expected damage', text: '1.23k' }] }],
      comparableEntries: 1, validIndices: [0],
      caveats: ['Enemy coverage on Solo: 80% modeled (8/10).'],
      mechanisms: [{
        index: 0,
        counts: { debuffs: 1, statusApplications: 2, triggers: 12, dodges: 0, crits: 3, resurrections: 0, minions: 0 },
      }],
      verdictText: 'Solo is the only evaluated build in this scenario.',
      rationale: ['Only one build evaluated — add another build to compare.'],
    });
    return {
      pick,
      columns: [{
        key: 'mine:solo', name: 'Solo',
        result: {
          coverage: { total: 10, modeled: 8, pct: 80, entries: [], ignored: ['Unmodeled X'] },
        } as unknown as NonNullable<ScenarioPanelData['columns'][number]['result']>,
        error: null,
        empty: false,
      }],
      rows: [exp, ttk],
      outcome,
      isClear: false,
      pendingIndices: [],
      sourceComparison: {} as ScenarioPanelData['sourceComparison'],
      targetHp: null,
    };
  }

  it('builds a simulated scorecard from real metrics, notes, mechanisms and coverage without leader wording', () => {
    const panel = makeSoloPanel();
    const scorecard = buildSoloScorecard({ pick: panel.pick, panel });
    expect(scorecard.noScenario).toBe(false);
    expect(scorecard.scenarioLabel).toBe('Training Dummy');
    expect(scorecard.pending).toBe(false);
    expect(scorecard.metrics.map((m) => [m.key, m.valueText])).toEqual([['exp', '1.23k'], ['ttk', '4 turns']]);
    expect(scorecard.metrics[0]!.definition).toBe('Expected damage definition');
    expect(scorecard.keyNumbers).toEqual([{ key: 'exp', label: 'Expected damage', text: '1.23k' }]);
    expect(scorecard.reasons).toEqual(['Matches this build’s acquisition depth.']);
    expect(scorecard.notes.map((n) => n.text)).toEqual(['Enemy coverage on Solo: 80% modeled (8/10).']);
    expect(scorecard.profileNotes).toContain('Scenario focus metrics: Expected damage, Turns to kill.');
    expect(scorecard.mechanisms[0]).toMatchObject({ key: 'triggers', label: 'Triggers', value: 12 });
    expect(scorecard.coverage).toMatchObject({ text: '80% modeled (8/10)', pct: 80, unmodeled: ['Unmodeled X'] });
    // Never reuse the versus/leaderboard self-compare wording in the solo scorecard.
    const serialized = JSON.stringify(scorecard);
    expect(serialized).not.toMatch(/only evaluated build|only build|leads|leader/i);

    const noScenario = buildSoloScorecard({ pick: null, panel: null });
    expect(noScenario.noScenario).toBe(true);
    expect(noScenario.metrics).toEqual([]);
    expect(noScenario.scenarioLabel).toBe('No benchmark scenario selected');

    const pending = buildSoloScorecard({ pick: panel.pick, panel: { ...panel, outcome: { ...panel.outcome, pending: true } } });
    expect(pending.pending).toBe(true);
    expect(pending.metrics).toEqual([]);
  });

  it('renders the Simulated label, scorecard values and one big Add opponent action', () => {
    const panel = makeSoloPanel();
    const scorecard = buildSoloScorecard({ pick: panel.pick, panel });
    const html = renderToStaticMarkup(createElement(SoloScorecard, {
      scorecard,
      onAddOpponent: () => undefined,
      onAutoPick: () => undefined,
    }));
    expect(html).toContain('data-solo-scorecard');
    expect(html).toContain('Single-build scorecard');
    expect(html).toContain('Simulated');
    expect(html).toContain('Training Dummy');
    expect(html).toContain('1.23k');
    expect(html).toContain('4 turns');
    expect(html).toContain('Enemy coverage on Solo');
    expect(html).toContain('data-solo-add-opponent');
    expect(html).toContain('Add opponent');
    expect(html).toContain('aria-label="Add opponent build to compare"');
    expect(html).not.toMatch(/only evaluated build|Only build/i);
    expect(html).not.toMatch(/\stitle=/);
  });
});

describe('compare details rail persistence', () => {
  it('defaults expanded, persists collapse across reloads and tolerates bad storage', () => {
    expect(parseCompareRailCollapsed(null)).toBe(false);
    expect(parseCompareRailCollapsed('0')).toBe(false);
    expect(parseCompareRailCollapsed('1')).toBe(true);
    const store = new Map<string, string>();
    const fakeStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value); },
      removeItem: (key: string) => { store.delete(key); },
      clear: () => store.clear(),
      key: (index: number) => Array.from(store.keys())[index] ?? null,
      get length() { return store.size; },
    } as Storage;
    const scope = globalThis as unknown as { window?: { localStorage: Storage } };
    const previous = scope.window;
    scope.window = { localStorage: fakeStorage };
    try {
      expect(readCompareRailCollapsed()).toBe(false);
      writeCompareRailCollapsed(true);
      expect(store.get(COMPARE_RAIL_COLLAPSED_KEY)).toBe('1');
      expect(readCompareRailCollapsed()).toBe(true);
      writeCompareRailCollapsed(false);
      expect(readCompareRailCollapsed()).toBe(false);
    } finally {
      if (previous === undefined) delete scope.window;
      else scope.window = previous;
    }
  });
});

import { describe, expect, it } from 'vitest';
import type { Build } from '../../../lib/types';
import type { SimOptions } from '../../../lib/sim/types';
import type { CompareOverview, CompareScenarioOutcome } from '../../../lib/sim/compareEvaluate';
import type { MetricRow } from '../../../lib/compareReport';
import type { CompareMetricProfile, ResolvedCompareScenarioPick } from '../../../lib/sim/compareScenarios';
import { DEFAULT_SIM_OPTIONS } from '../../../lib/sim/types';
import {
  activeScenarioLeader,
  buildArenaInsights,
  formatMetricRawText,
  leaderRawForRow,
  metricBarForCell,
  numbersHandoffForPick,
  replayCacheKey,
  scenarioPolicyLabel,
  scenarioReplayOptions,
  selectHeadlineMetricRows,
} from './arenaModel';

function cell(raw: number | null, text: string, delta: MetricRow['cells'][number]['delta'] = null) {
  return { raw, text, delta };
}

function makeRow(over: Partial<MetricRow> & { key: string; label: string }): MetricRow {
  const cells = over.cells ?? [cell(100, '100'), cell(80, '80')];
  return {
    group: 'offense',
    groupLabel: 'Offense',
    definition: `${over.label} definition`,
    dir: 'max',
    grade: 'outcome',
    deltaKind: 'pct',
    format: 'damage',
    cells,
    bestIndices: [],
    isTie: false,
    comparable: true,
    countsTowardLeads: true,
    ...over,
  };
}

function makeOutcome(over: Partial<CompareScenarioOutcome>): CompareScenarioOutcome {
  const cells = over.cells ?? [];
  return {
    pickKey: 'dummy',
    title: 'Training Dummy',
    profile: 'dummy',
    names: ['A', 'B', 'C'],
    metricView: { profile: 'dummy', primary: [], secondary: [], hidden: [], scored: [], notes: [] },
    leadSummary: { leads: [0, 0, 0], ties: [0, 0, 0], na: 0, comparable: 0, tiedMetrics: 0, totalOutcome: 0 },
    leadText: '',
    verdictText: 'Verdict text.',
    rationale: [],
    cells,
    comparableEntries: 0,
    validIndices: [],
    pending: false,
    caveats: [],
    enemyCoverage: [],
    mechanisms: [],
    keyNumbers: [[], [], []],
    ...over,
  };
}

function makeCell(index: number, status: CompareScenarioOutcome['cells'][number]['status'], leads = 0, ties = 0): CompareScenarioOutcome['cells'][number] {
  return {
    index,
    status,
    label: status === 'best' ? 'Best' : status === 'best-tied' ? 'Best · tied' : status === 'pareto' ? 'Pareto' : status === 'dominated' ? 'Dominated' : status === 'only' ? 'Only build' : status === 'pending' ? 'Evaluating…' : status === 'empty' ? 'No creatures' : 'Error',
    pareto: status === 'best' || status === 'best-tied' || status === 'pareto',
    leads,
    ties,
    na: 0,
    comparable: 1,
    dominatedBy: [],
    keyNumbers: [{ key: 'exp', label: 'Expected damage', text: '1.2M' }],
  };
}

function makePick(over: Partial<ResolvedCompareScenarioPick> & { key: string; label: string }): ResolvedCompareScenarioPick {
  const profile: CompareMetricProfile = over.profile ?? 'dummy';
  return {
    spec: { kind: 'dummy' },
    effectiveKind: 'dummy',
    isCurrent: false,
    isAuto: true,
    options: { ...DEFAULT_SIM_OPTIONS },
    resolved: {} as ResolvedCompareScenarioPick['resolved'],
    summary: {} as ResolvedCompareScenarioPick['summary'],
    detail: '',
    profile,
    typeLabel: 'Dummy',
    badges: [],
    reasons: [],
    warnings: [],
    caveats: [],
    isProxy: false,
    libraryDef: null,
    actorSummary: 'Lv 100',
    ...over,
  };
}

describe('arena board headline metric selection', () => {
  const rows = [
    makeRow({ key: 'exp', label: 'Expected damage' }),
    makeRow({ key: 'ttk', label: 'Turns to kill', dir: 'min' }),
    makeRow({ key: 'cons', label: 'Consistency' }),
    makeRow({ key: 'speed', label: 'Speed' }),
    makeRow({ key: 'heal', label: 'Healing done' }),
    makeRow({ key: 'waves', label: 'Waves cleared' }),
    makeRow({ key: 'enemyHp', label: 'Enemy HP left', dir: 'min' }),
  ];

  it('selects curated headline rows per objective and fills from primary rows when curated keys are missing', () => {
    const dummy = selectHeadlineMetricRows({ primary: rows }, 'dummy');
    expect(dummy.map((r) => r.key)).toEqual(['exp', 'ttk', 'cons', 'speed']);

    const clear = selectHeadlineMetricRows({ primary: rows }, 'clear');
    expect(clear.map((r) => r.key)).toEqual(['ttk', 'waves', 'enemyHp', 'cons']);

    const enemy = selectHeadlineMetricRows({ primary: rows }, 'enemy-attack');
    expect(enemy.map((r) => r.key)).toEqual(['cons', 'ttk', 'enemyHp']);

    const sparse = selectHeadlineMetricRows({ primary: [makeRow({ key: 'exp', label: 'Damage' }), makeRow({ key: 'raw', label: 'Raw damage' })] }, 'clear');
    expect(sparse.map((r) => r.key)).toEqual(['exp', 'raw']);
  });

  it('respects the row cap and never returns duplicates', () => {
    const out = selectHeadlineMetricRows({ primary: rows }, 'dummy', 2);
    expect(out.map((r) => r.key)).toEqual(['exp', 'ttk']);
  });
});

describe('arena metric bars and deltas vs leader', () => {
  it('normalizes max-direction bars to the row leader and marks best/leader', () => {
    const row = makeRow({
      key: 'exp',
      label: 'Expected damage',
      cells: [cell(1000, '1k'), cell(800, '800'), cell(1200, '1.2k')],
      bestIndices: [2],
    });
    expect(leaderRawForRow(row)).toBe(1200);
    const a = metricBarForCell(row, 0);
    expect(a.isBest).toBe(false);
    expect(a.widthPct).toBe(83);
    expect(a.valueText).toBe('1k');
    expect(a.rawText).toBe('1,000');
    expect(a.deltaTone).toBe('worse');
    expect(a.deltaText).toContain('%');
    const leader = metricBarForCell(row, 2);
    expect(leader.widthPct).toBe(100);
    expect(leader.isBest).toBe(true);
    expect(leader.deltaText).toBe('Leader');
    expect(leader.deltaTone).toBe('leader');
  });

  it('inverts min-direction bars (lower is better) and formats raw values', () => {
    const row = makeRow({
      key: 'deaths',
      label: 'Deaths',
      dir: 'min',
      deltaKind: 'abs',
      format: 'deaths',
      cells: [cell(0, '0'), cell(1, '1'), cell(2, '2')],
      bestIndices: [0],
    });
    expect(leaderRawForRow(row)).toBe(0);
    const best = metricBarForCell(row, 0);
    expect(best.widthPct).toBe(100);
    expect(best.deltaTone).toBe('leader');
    const mid = metricBarForCell(row, 1);
    expect(mid.isBest).toBe(false);
    expect(mid.widthPct).toBe(4);
    expect(mid.deltaText).toBe('+1 death');
    expect(mid.deltaTone).toBe('worse');
  });

  it('handles tied best rows and N/A cells honestly', () => {
    const tiedRow = makeRow({
      key: 'cons',
      label: 'Consistency',
      format: 'percent',
      cells: [cell(90, '90%'), cell(70, '70%'), cell(90, '90%')],
      bestIndices: [0, 2],
      isTie: true,
    });
    expect(metricBarForCell(tiedRow, 0).deltaText).toBe('Tied best');
    expect(metricBarForCell(tiedRow, 0).deltaTone).toBe('tied');
    expect(metricBarForCell(tiedRow, 0).isTiedBest).toBe(true);

    const naRow = makeRow({
      key: 'first',
      label: 'Acts first',
      dir: 'none',
      deltaKind: 'none',
      format: 'text',
      cells: [cell(null, 'A'), cell(null, '—')],
      bestIndices: [],
      comparable: false,
      countsTowardLeads: false,
    });
    const na = metricBarForCell(naRow, 1);
    expect(na.available).toBe(false);
    expect(na.widthPct).toBe(0);
    expect(na.deltaText).toBeNull();
    expect(na.deltaTone).toBe('na');
  });

  it('formats exact raw values by metric format', () => {
    const dmg = makeRow({ key: 'exp', label: 'Damage', cells: [cell(1234567.4, '1.2M')] });
    expect(formatMetricRawText(dmg, 0)).toBe('1,234,567');
    const pct = makeRow({ key: 'surv', label: 'Team HP left', format: 'percent', cells: [cell(66.666, '67%')] });
    expect(formatMetricRawText(pct, 0)).toBe('66.67%');
    const turns = makeRow({ key: 'ttk', label: 'Turns', format: 'turns', cells: [cell(1, '1 turn')] });
    expect(formatMetricRawText(turns, 0)).toBe('1 turn');
  });
});

describe('active scenario leader summary', () => {
  const pickLabel = 'Training Dummy';

  it('reports pending, unique leader + margin, ties, no-leader and single-build states', () => {
    const pending = activeScenarioLeader({
      pickLabel,
      outcome: makeOutcome({ pending: true }),
      names: ['A', 'B'],
    });
    expect(pending.pending).toBe(true);
    expect(pending.title).toContain('Evaluating');

    const scored = makeRow({
      key: 'exp',
      label: 'Expected damage',
      cells: [cell(1200, '1.2k'), cell(1000, '1k'), cell(900, '900')],
      bestIndices: [0],
      comparable: true,
    });
    const uniqueOutcome = makeOutcome({
      cells: [makeCell(0, 'best', 1), makeCell(1, 'pareto'), makeCell(2, 'dominated')],
      metricView: { profile: 'dummy', primary: [scored], secondary: [], hidden: [], scored: [scored], notes: [] },
      comparableEntries: 3,
      validIndices: [0, 1, 2],
    });
    const unique = activeScenarioLeader({ pickLabel, outcome: uniqueOutcome, names: ['A', 'B', 'C'] });
    expect(unique.unique).toBe(true);
    expect(unique.leaders).toEqual([0]);
    expect(unique.title).toBe('A leads Training Dummy');
    expect(unique.marginLabel).toBe('Expected damage');
    expect(unique.marginText).toContain('20%');
    expect(unique.detail).toContain('Expected damage');

    const tiedOutcome = makeOutcome({
      cells: [makeCell(0, 'best-tied'), makeCell(1, 'pareto'), makeCell(2, 'best-tied')],
      metricView: {
        profile: 'dummy',
        primary: [makeRow({ key: 'exp', label: 'Expected damage', cells: [cell(100, '100'), cell(80, '80'), cell(100, '100')], bestIndices: [0, 2], isTie: true })],
        secondary: [],
        hidden: [],
        scored: [makeRow({ key: 'exp', label: 'Expected damage', cells: [cell(100, '100'), cell(80, '80'), cell(100, '100')], bestIndices: [0, 2], isTie: true })],
        notes: [],
      },
      comparableEntries: 3,
      validIndices: [0, 1, 2],
      verdictText: 'A and C share top leads.',
    });
    const tied = activeScenarioLeader({ pickLabel, outcome: tiedOutcome, names: ['A', 'B', 'C'] });
    expect(tied.tied).toBe(true);
    expect(tied.leaders).toEqual([0, 2]);
    expect(tied.title).toBe('A & C share the lead in Training Dummy');
    expect(tied.marginText).toBe('Tied');

    const noLeader = activeScenarioLeader({
      pickLabel,
      outcome: makeOutcome({
        cells: [makeCell(0, 'pareto'), makeCell(1, 'pareto')],
        comparableEntries: 2,
        validIndices: [0, 1],
        verdictText: 'No build leads.',
      }),
      names: ['A', 'B'],
    });
    expect(noLeader.leaders).toEqual([]);
    expect(noLeader.title).toContain('No outright leader');
    expect(noLeader.detail).toBe('No build leads.');

    const only = activeScenarioLeader({
      pickLabel,
      outcome: makeOutcome({
        cells: [makeCell(0, 'only')],
        comparableEntries: 1,
        validIndices: [0],
        verdictText: 'A is the only evaluated build.',
      }),
      names: ['A'],
    });
    expect(only.title).toContain('only evaluated build');
  });
});

describe('arena insights ("Why" cards)', () => {
  it('derives overall, profile, active scenario, tradeoff, pareto, mechanisms and caveat cards', () => {
    const expRow = makeRow({
      key: 'exp',
      label: 'Expected damage',
      cells: [cell(1200, '1.2k'), cell(1000, '1k'), cell(900, '900')],
      bestIndices: [0],
    });
    const outcome = makeOutcome({
      pickKey: 'dummy',
      title: 'Training Dummy',
      profile: 'dummy',
      cells: [makeCell(0, 'best', 1), makeCell(1, 'pareto'), makeCell(2, 'dominated')],
      metricView: { profile: 'dummy', primary: [expRow], secondary: [], hidden: [], scored: [expRow], notes: [] },
      comparableEntries: 3,
      validIndices: [0, 1, 2],
      verdictText: 'A leads on expected damage.',
      rationale: ['A leads Expected damage: 1.2k (next: B 1k).', 'Tradeoff: A leads damage while B keeps more team HP (80% vs 50%).'],
      mechanisms: [
        { index: 0, counts: { debuffs: 1, statusApplications: 2, triggers: 12, dodges: 0, crits: 3, resurrections: 0, minions: 1 } },
        { index: 1, counts: { debuffs: 0, statusApplications: 1, triggers: 4, dodges: 2, crits: 0, resurrections: 0, minions: 0 } },
        { index: 2, counts: { debuffs: 0, statusApplications: 0, triggers: 0, dodges: 0, crits: 0, resurrections: 0, minions: 0 } },
      ],
    });
    const pick = makePick({ key: 'dummy', label: 'Training Dummy' });
    const overview: CompareOverview = {
      scenarioCount: 1,
      totalScenarios: 1,
      entries: [
        { index: 0, name: 'A', leadsIn: 1, tiedIn: 0, paretoIn: 0, dominatedIn: 0, onlyIn: 0, notEvaluatedIn: 0 },
        { index: 1, name: 'B', leadsIn: 0, tiedIn: 0, paretoIn: 1, dominatedIn: 0, onlyIn: 0, notEvaluatedIn: 0 },
        { index: 2, name: 'C', leadsIn: 0, tiedIn: 0, paretoIn: 0, dominatedIn: 1, onlyIn: 0, notEvaluatedIn: 0 },
      ],
      leaderIndices: [0],
      leaderLeads: 1,
      leaderTied: false,
      verdictText: 'A leads in 1 of 1 scenario.',
    };
    const insights = buildArenaInsights({
      overview,
      panels: [{ pick, outcome }],
      names: ['A', 'B', 'C'],
      caveats: ['Partial party: B has 5/6 creatures.', 'Same plan: A and C match.', 'Proxy scenario caveat.', 'Third extra caveat.'],
      activeKey: 'dummy',
    });
    const ids = insights.map((i) => i.id);
    expect(ids).toContain('overall');
    expect(ids).toContain('profile-dummy');
    expect(ids).toContain('scenario-shape');
    expect(ids).toContain('tradeoff');
    expect(ids).toContain('pareto');
    expect(ids).toContain('mechanisms');
    expect(ids).toContain('caveats');
    expect(insights.find((i) => i.id === 'overall')!.chips!.some((c) => c.label.includes('A: 1 lead'))).toBe(true);
    expect(insights.find((i) => i.id === 'tradeoff')!.body).not.toMatch(/^tradeoff:/i);
    expect(insights.find((i) => i.id === 'tradeoff')!.body).toContain('A leads damage');
    expect(insights.find((i) => i.id === 'pareto')!.body).toContain('A: 1/1 front');
    expect(insights.find((i) => i.id === 'mechanisms')!.body).toContain('Info only — not scored');
    const caveat = insights.find((i) => i.id === 'caveats')!;
    expect(caveat.body).toContain('+2 more');
  });

  it('handles pending scenarios with a pending card', () => {
    const pendingOutcome = makeOutcome({ pending: true });
    const overview: CompareOverview = {
      scenarioCount: 0, totalScenarios: 1, entries: [],
      leaderIndices: [], leaderLeads: 0, leaderTied: false, verdictText: 'Evaluating scenarios…',
    };
    const insights = buildArenaInsights({
      overview,
      panels: [{ pick: makePick({ key: 'dummy', label: 'Training Dummy' }), outcome: pendingOutcome }],
      names: ['A', 'B'],
      caveats: [],
    });
    expect(insights.some((i) => i.kind === 'pending')).toBe(true);
    expect(insights.some((i) => i.kind === 'mechanisms')).toBe(false);
  });
});

describe('replay options + Numbers handoff', () => {
  const build = { id: 'b1', name: 'Build 1', party: [] } as unknown as Build;

  it('clones scenario options for full replay without lightweight and deep-clones baseline/encounter', () => {
    const base: SimOptions = {
      ...DEFAULT_SIM_OPTIONS,
      horizon: 7,
      gearMode: 'max',
      lightweight: true,
      baseline: { guildBonuses: true, mastery: false, knowledge: true, personality: true },
    };
    const replay = scenarioReplayOptions(base);
    expect(replay.lightweight).toBeUndefined();
    expect(replay.horizon).toBe(7);
    expect(replay.gearMode).toBe('max');
    expect(replay.baseline).not.toBe(base.baseline);
    expect(replay.baseline).toEqual(base.baseline);
    expect('lightweight' in base).toBe(true);
  });

  it('keys replay cache by entry, scenario, build content and options', () => {
    const opts = { ...DEFAULT_SIM_OPTIONS };
    const k1 = replayCacheKey('mine:b1', 'dummy', build, opts);
    const k2 = replayCacheKey('mine:b1', 'enemy-attack', build, opts);
    const k3 = replayCacheKey('mine:b1', 'dummy', build, { ...opts, horizon: 8 });
    const k4 = replayCacheKey('mine:b1', 'dummy', build, { ...opts, lightweight: true });
    expect(k1).not.toBe(k2);
    expect(k1).not.toBe(k3);
    expect(k1).toBe(k4);
  });

  it('hands off scenario pick + query key accepted by Numbers', () => {
    const library = numbersHandoffForPick({
      key: 'library:realm:pack:amalgam-gardens:rd64',
      spec: { kind: 'library', id: 'realm:pack:amalgam-gardens:rd64' },
    });
    expect(library.search).toBe('?pick=library%3Arealm%3Apack%3Aamalgam-gardens%3Ard64');
    expect(library.state).toEqual({ scenarioPick: { kind: 'library', id: 'realm:pack:amalgam-gardens:rd64' } });
    const dummy = numbersHandoffForPick({ key: 'dummy', spec: { kind: 'dummy' } });
    expect(dummy.search).toBe('?pick=dummy');
    expect(dummy.state).toEqual({ scenarioPick: { kind: 'dummy' } });
    const current = numbersHandoffForPick({ key: 'current', spec: { kind: 'current' } });
    expect(current.search).toBe('?pick=current');
    expect(current.state).toEqual({ scenarioPick: { kind: 'current' } });
  });

  it('labels scenario data policy without overclaiming', () => {
    expect(scenarioPolicyLabel(makePick({ key: 'dummy', label: 'D', libraryDef: { statsPolicy: 'data-backed' } as ResolvedCompareScenarioPick['libraryDef'] }))).toBe('Game data-backed');
    expect(scenarioPolicyLabel(makePick({ key: 'dummy', label: 'D', libraryDef: { statsPolicy: 'proxy' } as ResolvedCompareScenarioPick['libraryDef'] }))).toBe('Proxy stats');
    expect(scenarioPolicyLabel(makePick({ key: 'dummy', label: 'D' }))).toBeNull();
    expect(scenarioPolicyLabel(makePick({ key: 'dummy', label: 'D', isProxy: true }))).toBe('Proxy template');
  });
});

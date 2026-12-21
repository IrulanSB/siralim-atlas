import { describe, expect, it } from 'vitest';
import type { CompareColumn, CompareReportInput, MetricRow, SourceComparison } from './compareReport';
import {
  buildCompareCsv,
  buildCompareMarkdown,
  buildSourceComparison,
} from './compareReport';
import {
  buildCompareScenarioCsv,
  buildCompareScenarioMarkdown,
  COMPARE_STATUS_DEFINITIONS,
  type CompareScenarioReportInput,
  type CompareScenarioReportScenario,
} from './compareScenarioReport';
import { evaluateScenarioOutcome } from './sim/compareEvaluate';
import type { CompareMetricProfile } from './sim/compareScenarios';
import type { RngMode, SimMetrics, SimOptions, SimResult } from './sim/types';

function statBlock(speed: number) {
  return { health: 100, attack: 10, intelligence: 10, defense: 10, speed };
}

function fakeMetric(o: {
  rng?: RngMode; dmg: number; best?: number; worst?: number; ttk?: number | null; surv?: number;
  taken?: number; deaths?: number; heal?: number; enemyHp?: number; speed?: number; clear?: boolean;
  waves?: number; wavesCleared?: number; raw?: number; overkill?: number;
}): SimMetrics {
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
  };
}

function fakeResult(o: Parameters<typeof fakeMetric>[0]): SimResult {
  const expected = fakeMetric({ ...o, rng: 'expected' });
  const best = fakeMetric({ ...o, rng: 'best', dmg: o.best ?? o.dmg });
  const worst = fakeMetric({ ...o, rng: 'worst', dmg: o.worst ?? o.dmg });
  const coverage = {
    total: 10, modeled: 8, pct: 80, entries: [], ignored: [],
    exact: 8, approx: 0, unmodeled: 2, clauses: { exact: 8, approx: 0, unmodeled: 2 },
    tierCounts: { exact: 8, approx: 0, unmodeled: 2 }, exactPct: 80, modeledPct: 80, approxPct: 0,
  };
  return {
    expected, best, worst,
    bounds: { low: worst.totalDamage, high: best.totalDamage },
    coverage,
    enemyCoverage: o.clear
      ? { ...coverage, total: 4, modeled: 3, pct: 75, ignored: ['Enemy thing'] }
      : { ...coverage, total: 0, modeled: 0, pct: 0, ignored: [] },
    assumptions: [],
    options: { scenario: o.clear ? 'library' : 'dummy' } as SimOptions,
  };
}

function cols(entries: [string, SimResult | null][]): CompareColumn[] {
  return entries.map(([name, result], i) => ({
    key: `k${i}`, name, result, error: result ? null : 'boom', empty: false,
  }));
}

function makeScenario(args: {
  pickKey: string; title: string; detail: string; typeLabel: string; profile: CompareMetricProfile;
  isCurrent?: boolean; columns: CompareColumn[]; isClear: boolean; horizon?: number;
  reasons?: string[]; caveats?: string[]; warnings?: string[]; sources?: SourceComparison;
  targetHp?: number | null;
}): CompareScenarioReportScenario {
  const { rows, outcome } = evaluateScenarioOutcome({
    pickKey: args.pickKey,
    title: args.title,
    profile: args.profile,
    columns: args.columns,
    horizon: args.horizon ?? 5,
    isClear: args.isClear,
  });
  return {
    pickKey: args.pickKey,
    title: args.title,
    detail: args.detail,
    typeLabel: args.typeLabel,
    profile: args.profile,
    isCurrent: args.isCurrent ?? false,
    actorSummary: 'Ally Lv 100 vs Enemy Lv 100',
    reasons: args.reasons ?? ['Why reason'],
    caveats: args.caveats ?? ['Caveat line'],
    warnings: args.warnings ?? [],
    notes: outcome.metricView.notes,
    horizon: args.horizon ?? 5,
    isClear: args.isClear,
    targetHp: args.targetHp,
    metricRows: rows,
    outcome,
    sources: args.sources,
  };
}

function makeInput(): CompareScenarioReportInput {
  const dummyCols = cols([
    ['Alpha', fakeResult({ dmg: 1000, ttk: 3, best: 1000, worst: 500, speed: 100 })],
    ['Beta', fakeResult({ dmg: 800, ttk: 4, best: 800, worst: 800, speed: 100 })],
  ]);
  const clearCols = cols([
    ['Alpha', fakeResult({ dmg: 4200, ttk: 2, best: 4500, worst: 3000, speed: 100, surv: 60, taken: 150, deaths: 1, enemyHp: 20, heal: 200, clear: true, waves: 2, wavesCleared: 1, raw: 4600, overkill: 400 })],
    ['Beta', fakeResult({ dmg: 3000, ttk: null, best: 3200, worst: 2500, speed: 120, surv: 100, taken: 400, deaths: 0, enemyHp: 0, heal: 50, clear: true, waves: 2, wavesCleared: 2, raw: 3000, overkill: 0 })],
  ]);
  const dummy = makeScenario({
    pickKey: 'dummy', title: 'Training Dummy', detail: 'Training dummy · no enemy turns · Lv 100', typeLabel: 'Dummy',
    profile: 'dummy', columns: dummyCols, isClear: false,
    reasons: ['Always included baseline'], caveats: ['No enemy turns'],
    sources: buildSourceComparison(dummyCols.map((c) => c.result?.expected.breakdown ?? null)),
  });
  const enemy = makeScenario({
    pickKey: 'enemy-attack', title: 'Enemy attack benchmark', detail: 'Custom · clear · Ally Lv 100 vs Enemy Lv 100', typeLabel: 'Enemy attack',
    profile: 'enemy-attack', columns: clearCols, isClear: true,
    reasons: ['Always included benchmark'], caveats: ['Deterministic benchmark encounter'], warnings: ['Enemy warning'], targetHp: 6000,
    sources: buildSourceComparison(clearCols.map((c) => c.result?.expected.breakdown ?? null)),
  });
  const clear = makeScenario({
    pickKey: 'library:gate:4080:d1', title: '4080 — Gate of the Gods (Difficulty 1)', detail: 'Gate of the Gods · clear · Ally Lv 100 vs Enemy Lv 100', typeLabel: 'Gate proxy',
    profile: 'clear', columns: clearCols, isClear: true,
    reasons: ['Triggered by tested RD 420 → Gate of the Gods proxy (65% indirect DR; fixed Ally Lv 100 vs Enemy Lv 100).'],
    caveats: ['Gate D1 proxy · 65% indirect DR applied to all enemies · fixed Ally Lv 100 vs Enemy Lv 100 — enemy numbers are approximations.'],
    targetHp: 6000,
  });
  return {
    title: 'Compare builds',
    generatedAt: '2026-12-21 12:00',
    snapshot: '2026-12-19',
    settingsSummary: 'Lv 100 · 5 turns · benchmark gear',
    columns: [
      { name: 'Alpha', kind: 'Shared build', subtitle: 'Evoker · 6/6 creatures' },
      { name: 'Beta', kind: 'Saved build', subtitle: 'Necromancer · 4/6 creatures' },
    ],
    scenarios: [dummy, enemy, clear],
    overview: {
      verdictText: 'Alpha leads in 1 of 2 scenarios. Beta leads in 1 of 2 scenarios.',
      scenarioCount: 2,
      totalScenarios: 3,
      entries: [
        { index: 0, name: 'Alpha', leadsIn: 1, tiedIn: 0, paretoIn: 1, dominatedIn: 0, onlyIn: 0, notEvaluatedIn: 0 },
        { index: 1, name: 'Beta', leadsIn: 1, tiedIn: 0, paretoIn: 1, dominatedIn: 0, onlyIn: 0, notEvaluatedIn: 0 },
      ],
      caveats: ['Partial party: Beta has 4/6 creatures.', 'Different specializations compared: Evoker, Necromancer.'],
    },
    coverage: [
      { name: 'Alpha', pct: 80, modeled: 8, total: 10, unmodeled: ['Foo'] },
      { name: 'Beta', pct: 70, modeled: 7, total: 10, unmodeled: [] },
    ],
    coverageCaution: 'Coverage differs between these builds.',
    teamRows: [{ label: 'Specialization', values: ['Evoker', 'Necromancer'] }],
    diffLines: ['Beta · Team & plan · Specialization: Evoker → Necromancer'],
    notes: ['Same simulator settings and assumptions are used for every compared build.'],
    includeDeltas: true,
  };
}

describe('multi-scenario Compare report (Markdown)', () => {
  it('breaks down benchmark list, overview matrix/verdict, per-scenario rationale/metrics/mechanisms/enemy coverage and once-only sections', () => {
    const input = makeInput();
    const md = buildCompareScenarioMarkdown(input);
    expect(md).toContain('# Siralim Atlas — Compare builds');
    expect(md).toContain('**Settings:** Lv 100 · 5 turns · benchmark gear');
    expect(md).toContain('**Builds:** Alpha (Shared build) — Evoker · 6/6 creatures');
    expect(md).toContain('**Coverage caution:** Coverage differs between these builds.');
    // Benchmark list
    expect(md).toContain('## Benchmark scenarios');
    expect(md).toContain('**Training Dummy** — Dummy');
    expect(md).toContain('Why chosen: Always included baseline');
    expect(md).toContain('Caveats: Deterministic benchmark encounter');
    expect(md).toContain('4080 — Gate of the Gods (Difficulty 1)');
    expect(md).toContain('Triggered by tested RD 420');
    // At a glance
    expect(md).toContain('## At a glance');
    expect(md).toContain('**Verdict:** Alpha leads in 1 of 2 scenarios.');
    expect(md).toContain('| Build | Training Dummy | Enemy attack benchmark | 4080 — Gate of the Gods (Difficulty 1) |');
    expect(md).toMatch(/\| Alpha \| .*Expected damage: 1\.00k/);
    expect(md).toContain(COMPARE_STATUS_DEFINITIONS);
    expect(md).toContain('**Comparison caveats:**');
    expect(md).toContain('- Partial party: Beta has 4/6 creatures.');
    // Per-scenario sections
    expect(md).toContain('## Scenario 1 — Training Dummy');
    expect(md).toContain('## Scenario 2 — Enemy attack benchmark');
    expect(md).toContain('## Scenario 3 — 4080 — Gate of the Gods (Difficulty 1)');
    expect(md).toContain('**Target HP:** 6.00k');
    expect(md).toContain('**Verdict:** Alpha leads');
    expect(md).toContain('**Rationale:**');
    expect(md).toContain('- Alpha leads Expected damage: 1.00k');
    expect(md).toContain('**Focus metrics:**');
    expect(md).toMatch(/\| Expected damage \| 1\.00k \[best\] \| 800 \(\+?/);
    expect(md).toContain('Hidden on this profile (not scored):');
    expect(md).toContain('**Mechanisms (informational only — not scored):**');
    expect(md).toContain('| Build | Debuffs | Statuses | Triggers | Dodges | Crits | Resurrections | Minions |');
    expect(md).toContain('**Enemy coverage:**');
    expect(md).toContain('Enemy coverage on Alpha: 75% modeled (3/4); unmodeled enemy effects: Enemy thing');
    expect(md).toContain('**Additional metrics (not scored in this scenario’s verdict):**');
    expect(md).toContain('**Damage by source:**');
    // Once-only sections
    expect((md.match(/## Coverage\n/g) ?? []).length).toBe(1);
    expect((md.match(/## Team & plan\n/g) ?? []).length).toBe(1);
    expect((md.match(/## Differences vs starting build\n/g) ?? []).length).toBe(1);
    expect((md.match(/## Notes\n/g) ?? []).length).toBe(1);
    expect(md).toContain('- **Alpha**: 80% modeled (8/10) — unmodeled: Foo');
    expect(md).toContain('Beta · Team & plan · Specialization: Evoker → Necromancer');
    expect(md).not.toContain('## Metrics\n');
  });

  it('marks the current link scenario and lists empty/error columns as excluded', () => {
    const input = makeInput();
    input.scenarios[0] = { ...input.scenarios[0], isCurrent: true };
    input.columns = [...input.columns, { name: 'Broken', kind: 'Saved build', error: 'boom' }];
    const md = buildCompareScenarioMarkdown(input);
    expect(md).toContain('**Training Dummy** (current settings scenario) — Dummy');
    expect(md).toContain('**Broken** evaluation error: boom');
  });
});

describe('multi-scenario Compare report (CSV)', () => {
  it('adds Scenario column/sections and keeps one row per metric per scenario', () => {
    const csv = buildCompareScenarioCsv(makeInput());
    const lines = csv.split('\r\n').filter(Boolean);
    expect(lines[0]).toBe('Section,Scenario,Metric,Detail,Alpha,Beta');
    expect(csv).toContain('Overview,,Overall verdict,Alpha leads in 1 of 2 scenarios.');
    expect(csv).toContain('Benchmark scenarios,Training Dummy,Type,Dummy');
    expect(csv).toContain('Benchmark scenarios,4080 — Gate of the Gods (Difficulty 1),Why chosen,Triggered by tested RD 420');
    expect(csv).toContain('Overview matrix,Training Dummy,Status,,Best,Pareto');
    expect(csv).toContain('Focus metrics,Training Dummy,Expected damage,Offense,1.00k [best],800');
    expect(csv).toContain('Scenario verdict,Enemy attack benchmark,Verdict,');
    expect(csv).toContain('Rationale,Training Dummy,Rationale,Alpha leads Expected damage: 1.00k');
    expect(csv).toContain('Mechanisms,Training Dummy,Debuffs,informational only — not scored,0,0');
    expect(csv).toContain('Enemy coverage,Training Dummy,Enemy coverage %,,—,—');
    expect(csv).toContain('Damage by source,Training Dummy,Attack (Attack),,1.00k (100%),800 (100%)');
    expect(csv).toContain('Coverage,,Modeled coverage %,,80%,70%');
    expect(csv).toContain('Team & plan,,Specialization,,Evoker,Necromancer');
    expect(csv).toContain('Differences vs starting build,,Beta · Team & plan · Specialization: Evoker → Necromancer');
    // Scenario-scoped metric rows appear once per scenario section.
    expect(lines.filter((l) => l.startsWith('Focus metrics,Training Dummy,Expected damage,')).length).toBe(1);
    expect(lines.filter((l) => l.startsWith('Focus metrics,Enemy attack benchmark,Team HP left,')).length).toBe(1);
  });
});

describe('compareReport multi-scenario delegation + legacy path', () => {
  it('delegates to the scenario report when scenarios are present on CompareReportInput', () => {
    const input = makeInput();
    const legacyShape: CompareReportInput = {
      title: input.title,
      generatedAt: input.generatedAt,
      snapshot: input.snapshot,
      settingsSummary: input.settingsSummary,
      scenario: 'legacy placeholder',
      metricRows: [],
      columns: input.columns.map((c) => ({ name: c.name, kind: c.kind, subtitle: c.subtitle })),
      scenarios: input.scenarios,
      overview: input.overview,
      coverage: input.coverage,
      coverageCaution: input.coverageCaution,
      teamRows: input.teamRows,
      diffLines: input.diffLines,
      notes: input.notes,
      includeDeltas: true,
    };
    expect(buildCompareMarkdown(legacyShape)).toBe(buildCompareScenarioMarkdown(input));
    expect(buildCompareCsv(legacyShape)).toBe(buildCompareScenarioCsv(input));
  });

  it('keeps legacy single-scenario Markdown/CSV behavior unchanged when scenarios are absent', () => {
    const rows: MetricRow[] = [
      {
        key: 'exp', label: 'Expected damage', group: 'offense', groupLabel: 'Offense',
        definition: 'Expected damage.', dir: 'max', grade: 'outcome', deltaKind: 'pct', format: 'damage',
        cells: [
          { raw: 100, text: '100', delta: null },
          { raw: 120, text: '120', delta: { text: '+20%', tone: 'better' } },
        ],
        bestIndices: [1], isTie: false, comparable: true, countsTowardLeads: true,
      },
    ];
    const legacy: CompareReportInput = {
      title: 'Legacy Compare',
      scenario: 'Training Dummy',
      scenarioDetail: 'No enemy turns',
      settingsSummary: 'Lv 100',
      columns: [{ name: 'A', kind: 'Saved build' }, { name: 'B', kind: 'Shared build' }],
      metricRows: rows,
      coverage: [{ name: 'A', pct: 50, modeled: 1, total: 2, unmodeled: ['X'] }],
      notes: ['Legacy note'],
      includeDeltas: true,
    };
    const md = buildCompareMarkdown(legacy);
    expect(md).toContain('**Scenario:** Training Dummy — No enemy turns');
    expect(md).toContain('## Metrics');
    expect(md).toContain('| Expected damage | 100 | 120 [best] (+20%) |');
    expect(md).not.toContain('## Benchmark scenarios');
    expect(md).not.toContain('## At a glance');
    const csv = buildCompareCsv(legacy);
    expect(csv.split('\r\n')[0]).toBe('Section,Metric,A,B');
    expect(csv).toContain('Offense,Expected damage,100,120 [best] (+20%)');
    expect(csv).not.toContain('Overview matrix');
  });
});

// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData } from '../types';
import { buildIndexes } from './dataCore';
import { evaluateBuild, consistencyPct } from './evaluate';
import {
  applyObjectiveOverride,
  evaluateObjective,
  objectiveLabel,
  objectiveOptimizeCompatibility,
  objectiveOptions,
  prepareOptionsForObjective,
} from './objectives';
import {
  bestIndicesFor as metricsBestIndicesFor,
  computeSharedMetrics,
  consistencyOf,
  damageCreditOf,
  eventCountsOf,
  resolveLeaders,
  sharedMetricsFromResult,
} from './metrics';
import { buildMetricRows, bestIndicesFor as reportBestIndicesFor } from '../compareReport';
import { DEFAULT_SIM_OPTIONS, type CoverageSummary, type SimMetrics, type SimOptions, type SimResult } from './types';
// @ts-ignore -- plain Node ESM fixture module (tutorial seed builds).
import { seedBuilds } from '../../../scripts/tutorial/seed.mjs';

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

function metrics(over: Partial<SimMetrics> = {}): SimMetrics {
  return {
    rng: 'expected',
    totalDamage: 1000,
    rawDamage: 1000,
    overkillDamage: 0,
    damagePerTurn: [500, 500],
    perTurn: [
      { turn: 1, damage: 500, damageTaken: 100, enemyHpRemainingPct: 50, teamHpRemainingPct: 80 },
      { turn: 2, damage: 500, damageTaken: 100, enemyHpRemainingPct: 0, teamHpRemainingPct: 60 },
    ],
    ttkTurns: 2,
    clearTurns: 2,
    targetHp: 1000,
    enemyHpRemainingPct: 0,
    damageTaken: 200,
    healingDone: 0,
    teamHpRemainingPct: 60,
    deaths: 0,
    firstActor: 'Alpha',
    allyOrder: ['Alpha'],
    breakdown: [],
    log: [],
    combatants: [],
    waves: 1,
    wavesCleared: 1,
    ...over,
  };
}

function coverage(): CoverageSummary {
  return { total: 1, modeled: 1, pct: 100, entries: [], ignored: [] };
}

function simResult(expectedOver: Partial<SimMetrics> = {}, worstOver: Partial<SimMetrics> = {}): SimResult {
  const expected = metrics(expectedOver);
  const best = metrics({ ...expectedOver, totalDamage: expectedOver.totalDamage ?? expected.totalDamage });
  const worst = metrics({ ...expectedOver, ...worstOver, totalDamage: worstOver.totalDamage ?? expected.totalDamage });
  return {
    expected, best, worst, bounds: { low: worst.totalDamage, high: best.totalDamage },
    coverage: coverage(), assumptions: [], options: { ...DEFAULT_SIM_OPTIONS },
  };
}

describe('objective modes Clear / No-loss / Survival N + PASS/FAIL', () => {
  it('exposes Clear / No-loss / Survival N labels and options', () => {
    expect(objectiveLabel('clear', 5)).toBe('Clear');
    expect(objectiveLabel('no-loss', 5)).toBe('No-loss');
    expect(objectiveLabel('survival', 7)).toBe('Survival 7');
    expect(objectiveOptions().map((o) => o.mode)).toEqual(['clear', 'no-loss', 'survival']);
  });

  it('evaluates Clear pass/fail honestly', () => {
    const passed = evaluateObjective({ mode: 'clear', metrics: metrics(), resolved: { kind: 'library', objective: 'clear', name: 'Pack', id: 'x' } });
    expect(passed).toMatchObject({ mode: 'clear', passed: true, status: 'pass' });
    expect(passed.summary).toContain('PASS · Clear');
    const failed = evaluateObjective({
      mode: 'clear',
      metrics: metrics({ clearTurns: null, ttkTurns: null, enemyHpRemainingPct: 42, waves: 1, wavesCleared: 0, totalDamage: 500 }),
      resolved: { kind: 'library', objective: 'clear', name: 'Pack', id: 'x' },
    });
    expect(failed).toMatchObject({ passed: false, status: 'fail', cleared: false });
    expect(failed.summary).toContain('FAIL · Clear');
    const dummy = evaluateObjective({ mode: 'clear', metrics: metrics(), resolved: { kind: 'dummy', objective: 'dummy', name: 'Dummy', id: 'dummy' } });
    expect(dummy.status).toBe('not-applicable');
    expect(dummy.passed).toBe(false);
  });

  it('No-loss requires clear with zero deaths', () => {
    const pass = evaluateObjective({ mode: 'no-loss', metrics: metrics({ deaths: 0 }), resolved: { kind: 'library', objective: 'clear', name: 'Pack', id: 'x' } });
    expect(pass).toMatchObject({ passed: true, status: 'pass', deaths: 0 });
    expect(pass.summary).toContain('0 deaths');
    const deaths = evaluateObjective({ mode: 'no-loss', metrics: metrics({ deaths: 2 }), resolved: { kind: 'library', objective: 'clear', name: 'Pack', id: 'x' } });
    expect(deaths).toMatchObject({ passed: false, status: 'fail', deaths: 2 });
    expect(deaths.checks.find((c) => c.id === 'no-loss')?.passed).toBe(false);
    const unclearZeroDeaths = evaluateObjective({
      mode: 'no-loss',
      metrics: metrics({ clearTurns: null, enemyHpRemainingPct: 30, wavesCleared: 0 }),
      resolved: { kind: 'library', objective: 'clear', name: 'Pack', id: 'x' },
    });
    expect(unclearZeroDeaths.passed).toBe(false);
  });

  it('Survival N passes only when party survives through turn N (or clears earlier)', () => {
    const perTurn5 = Array.from({ length: 5 }, (_, i) => ({
      turn: i + 1, damage: 100, damageTaken: 100, enemyHpRemainingPct: 80 - i * 10, teamHpRemainingPct: 80 - i * 10,
    }));
    const pass = evaluateObjective({
      mode: 'survival', survivalTurns: 5,
      metrics: metrics({ clearTurns: null, ttkTurns: null, wavesCleared: 0, enemyHpRemainingPct: 40, teamHpRemainingPct: 40, deaths: 2, perTurn: perTurn5 }),
      resolved: { kind: 'library', objective: 'clear', name: 'Pack', id: 'x' },
    });
    expect(pass).toMatchObject({ passed: true, status: 'pass', survivalTurns: 5 });
    expect(pass.summary).toContain('PASS · Survival 5');
    const wiped = evaluateObjective({
      mode: 'survival', survivalTurns: 5,
      metrics: metrics({ clearTurns: null, ttkTurns: null, wavesCleared: 0, enemyHpRemainingPct: 60, teamHpRemainingPct: 0, deaths: 6, perTurn: perTurn5.slice(0, 3) }),
      resolved: { kind: 'library', objective: 'clear', name: 'Pack', id: 'x' },
    });
    expect(wiped).toMatchObject({ passed: false, status: 'fail' });
    expect(wiped.checks[0]?.detail).toContain('shorter than Survival 5');
    const clearedEarly = evaluateObjective({
      mode: 'survival', survivalTurns: 5,
      metrics: metrics({ outcome: 'clear', clearTurns: 2, wavesCleared: 1, enemyHpRemainingPct: 0, teamHpRemainingPct: 55, perTurn: perTurn5.slice(0, 2) }),
      resolved: { kind: 'library', objective: 'clear', name: 'Pack', id: 'x' },
    });
    expect(clearedEarly.passed).toBe(true);
    expect(clearedEarly.status).toBe('pass');
    expect(clearedEarly.checks[0]?.detail).toContain('Cleared on turn 2');
    expect(clearedEarly.checks[0]?.detail).toContain('encounter cleared early');
    const clearedOnN = evaluateObjective({
      mode: 'survival', survivalTurns: 5,
      metrics: metrics({ clearTurns: 5, ttkTurns: 5, wavesCleared: 1, enemyHpRemainingPct: 0, teamHpRemainingPct: 55, perTurn: perTurn5 }),
      resolved: { kind: 'library', objective: 'clear', name: 'Pack', id: 'x' },
    });
    expect(clearedOnN.passed).toBe(true);
  });

  it('prepareOptionsForObjective bumps horizon for Survival N and keeps Clear/No-loss unchanged', () => {
    const base: SimOptions = { ...DEFAULT_SIM_OPTIONS, horizon: 3 };
    expect(prepareOptionsForObjective({ ...base, objective: 'survival', survivalTurns: 7 }).horizon).toBe(7);
    expect(prepareOptionsForObjective({ ...base, objective: 'survival', survivalTurns: 2 }).horizon).toBe(3);
    expect(prepareOptionsForObjective({ ...base, objective: 'no-loss', survivalTurns: 7 }).horizon).toBe(3);
    const changed = applyObjectiveOverride(base, 'survival', 9);
    expect(changed.objective).toBe('survival');
    expect(changed.survivalTurns).toBe(9);
    expect(base.objective).toBe('clear');
  });

  it('Optimize scoring compatibility helper documents hard gate without changing existing score', () => {
    expect(objectiveOptimizeCompatibility('clear')).toMatchObject({ optimizeGate: 'none', affectsExistingScore: false, supported: true });
    expect(objectiveOptimizeCompatibility('no-loss')).toMatchObject({ optimizeGate: 'hard-gate', affectsExistingScore: false });
    expect(objectiveOptimizeCompatibility('survival', 8).note).toContain('Survival 8');
  });

  it('evaluateBuild attaches objectiveEvaluation and enforces Survival horizon on a real build', () => {
    const builds = seedBuilds() as Array<{ id: string }>;
    const build = builds.find((b) => b.id === 'demo_hk_mid')!;
    const options: SimOptions = {
      ...DEFAULT_SIM_OPTIONS,
      scenario: 'library',
      scenarioId: 'realm:pack:blood-grove:rd1',
      level: 100,
      horizon: 2,
      objective: 'survival',
      survivalTurns: 4,
    };
    const result = evaluateBuild(build as never, data, index, options, 'objective-integration');
    expect(result.options.horizon).toBe(4);
    expect(result.objectiveEvaluation).toBeDefined();
    expect(result.objectiveEvaluation!.mode).toBe('survival');
    expect(result.objectiveEvaluation!.survivalTurns).toBe(4);
    expect(['pass', 'fail']).toContain(result.objectiveEvaluation!.status);
    const clearResult = evaluateBuild(build as never, data, index, { ...options, objective: 'clear', survivalTurns: 4 }, 'objective-integration-clear');
    expect(clearResult.options.horizon).toBe(2);
    expect(clearResult.objectiveEvaluation?.mode).toBe('clear');
  }, 120000);
});

describe('shared metric module: consistency, damage credit, triggers/approx, tied leaders', () => {
  it('caps consistency 0-100 and keeps the raw ratio (10% vs 1,260,296% contradiction)', () => {
    const low = consistencyOf(6450, 662);
    expect(low.pct).toBe(10);
    expect(low.rawPct).toBeCloseTo(10.26, 1);
    expect(low.capped).toBe(false);

    const huge = consistencyOf(500, 6_301_480); // 12,602.96x = 1,260,296% uncapped
    expect(huge.pct).toBe(100);
    expect(Math.round(huge.rawPct)).toBe(1_260_296);
    expect(huge.capped).toBe(true);
    expect(huge.rawRatio).toBeCloseTo(12602.96, 2);
    expect(huge.rawPct).toBeGreaterThan(100);

    // Both Numbers consistencyPct and Compare rows use the capped value from the same module.
    const expectedResult = simResult({ totalDamage: 6450 }, { totalDamage: 662 });
    expect(consistencyPct(expectedResult)).toBe(10);
    const hugeResult = simResult({ totalDamage: 500 }, { totalDamage: 6_301_480 });
    expect(consistencyPct(hugeResult)).toBe(100);
    const rows = buildMetricRows([
      { key: 'a', name: 'Low', result: expectedResult, error: null, empty: false },
      { key: 'b', name: 'Huge', result: hugeResult, error: null, empty: false },
    ], { isClear: false, horizon: 5 });
    const cons = rows.find((r) => r.key === 'cons')!;
    expect(cons.cells.map((c) => c.raw)).toEqual([10, 100]);
    expect(cons.cells.map((c) => c.text)).toEqual(['10%', '100%']);
    // shared Metrics summary also exposes raw uncapped values
    expect(sharedMetricsFromResult(hugeResult).consistency.pct).toBe(100);
    expect(Math.round(sharedMetricsFromResult(hugeResult).consistency.rawPct)).toBe(1_260_296);
    // tied-leader handling: capped 100 values tie both columns
    expect(cons.bestIndices).toEqual([1]);
    const tiedResults = simResult({ totalDamage: 500 }, { totalDamage: 6_301_480 });
    const tieRows = buildMetricRows([
      { key: 'a', name: 'A', result: tiedResults, error: null, empty: false },
      { key: 'b', name: 'B', result: tiedResults, error: null, empty: false },
    ], { isClear: false, horizon: 5 });
    const tieCons = tieRows.find((r) => r.key === 'cons')!;
    expect(tieCons.bestIndices).toEqual([0, 1]);
    expect(tieCons.isTie).toBe(true);
  });

  it('separates credited vs raw damage and overkill', () => {
    const d = damageCreditOf({ totalDamage: 1000, rawDamage: 2500, overkillDamage: 1500 });
    expect(d).toEqual({ credited: 1000, raw: 2500, overkill: 1500, creditedSharePct: 40 });
    const derived = damageCreditOf({ totalDamage: 800, rawDamage: 1000 });
    expect(derived.overkill).toBe(200);
    const dummy = damageCreditOf({ totalDamage: 5000 });
    expect(dummy).toMatchObject({ credited: 5000, raw: 5000, overkill: 0, creditedSharePct: 100 });
    const summary = sharedMetricsFromResult(simResult({ totalDamage: 1000, rawDamage: 2500, overkillDamage: 1500 }));
    expect(summary.damage).toMatchObject({ credited: 1000, raw: 2500, overkill: 1500 });
  });

  it('uses ONE triggers/approx source from the replay plan when supplied', () => {
    const m = metrics({ statusApplications: 61, triggersFired: 33, crits: 0, dodges: 0, minionsSummoned: 1 });
    const plan = {
      hasTrace: true,
      approxCount: 5,
      stats: { statusApplications: 61, statusTicks: 0, triggers: 57, crits: 0, dodges: 0, summons: 1, approxEvents: 0 },
      beats: [{ kind: 'proc', approx: true }, { kind: 'proc' }],
    };
    const events = eventCountsOf(m, plan);
    expect(events.source).toBe('replay-plan');
    expect(events.triggers).toBe(57);
    expect(events.approxEvents).toBe(5);
    const summary = computeSharedMetrics({ expected: m, worst: m, replayPlan: plan });
    expect(summary.events.triggers).toBe(57);
    expect(summary.events.source).toBe('replay-plan');
    // Without a replay plan, metrics counters are used (Compare path).
    const fallback = eventCountsOf(m, null);
    expect(fallback.source).toBe('metrics');
    expect(fallback.triggers).toBe(33);
  });

  it('returns all tied leaders and never only the first', () => {
    expect(metricsBestIndicesFor([100, 100, 50], 'max')).toEqual([0, 1]);
    expect(reportBestIndicesFor([100, 100, 50], 'max')).toEqual([0, 1]);
    expect(resolveLeaders([4, 2, 2], 'min')).toMatchObject({ bestIndices: [1, 2], tiedLeaders: [1, 2], isTie: true, uniqueLeaderIndex: null, comparable: true, bestValue: 2 });
    expect(resolveLeaders([5, 1, 2], 'min')).toMatchObject({ bestIndices: [1], isTie: false, uniqueLeaderIndex: 1 });
  });
});

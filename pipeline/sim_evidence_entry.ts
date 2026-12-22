/**
 * Deterministic Simulated evidence summary for Shared builds.
 *
 * Bundled on demand by pipeline/sim_evidence.mjs (esbuild) and executed in Node
 * against the current public/data snapshot. Runs the same lightweight expected/
 * best/worst evaluations as the optimizer: Training Dummy + Enemy attack benchmark.
 * Coverage is reported separately and never mixed into the benchmark metrics.
 */
import type { AppData, Build } from '../src/lib/types';
import { ASSUMPTION_LINES } from '../src/lib/sim/assumptions';
import { buildIndexes } from '../src/lib/sim/dataCore';
import { evaluateQuick } from '../src/lib/sim/evaluate';
import {
  benchmarkMetricsFromRuns,
  buildDummyBenchmarkOptions,
  buildEnemyBenchmarkOptions,
  coverageTierCountsOf,
  selectEnemyAttackBenchmark,
} from '../src/lib/sim/optimizerBenchmarks';
import { computeObjectiveScore } from '../src/lib/sim/optimizerScoring';
import { DEFAULT_GOALS, DEFAULT_SIM_OPTIONS } from '../src/lib/sim/types';

export interface SimEvidenceCoverage {
  exact: number;
  approx: number;
  unmodeled: number;
  exactPct: number;
  approxPct: number;
  modeledPct: number;
  unmodeledPct: number;
}

export interface SimEvidenceDummy {
  expectedDamage: number;
  ttkTurns: number | null;
  speed: number;
  consistencyPct: number;
}

export interface SimEvidenceEnemy {
  survivabilityPct: number;
  control: number;
  reliabilityPct: number;
  ttkTurns: number | null;
  enemyHpRemainingPct?: number;
}

export interface SimEvidence {
  kind: 'simulated';
  generatedAt: string;
  dataVersion: string;
  coverage: SimEvidenceCoverage;
  dummy: SimEvidenceDummy;
  enemy: SimEvidenceEnemy;
  score: number;
  assumptionsCount: number;
}

/** Banker's rounding (half-to-even) to match Python's round() used by the pipeline validator. */
function pyRound(value: number): number {
  const floor = Math.floor(value);
  const diff = value - floor;
  if (diff > 0.5) return floor + 1;
  if (diff < 0.5) return floor;
  return floor % 2 === 0 ? floor : floor + 1;
}

function pctOf(n: number, total: number): number {
  return total > 0 ? pyRound((n / total) * 1000) / 10 : 0;
}

function clampRange(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

function roundTurns(value: number | null | undefined): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  return Math.max(0, Math.round(value * 100) / 100);
}

export function computeSimEvidence(
  data: AppData,
  build: Build,
  options: { generatedAt?: string } = {},
): SimEvidence {
  const index = buildIndexes(data);
  const sim = DEFAULT_SIM_OPTIONS;
  const dummyOptions = buildDummyBenchmarkOptions(sim);
  const enemyDefinition = selectEnemyAttackBenchmark(data, index);
  const enemyOptions = buildEnemyBenchmarkOptions(sim, enemyDefinition);

  const dummyRun = evaluateQuick(build, data, index, dummyOptions, 'shared-evidence');
  const enemyRun = evaluateQuick(build, data, index, enemyOptions, 'shared-evidence');

  const fusedCount = (build.party ?? []).slice(0, 6).filter((slot) => !!slot?.fusionId).length;
  const tierCounts = coverageTierCountsOf(dummyRun.coverage);
  const totalTiers = tierCounts.exact + tierCounts.approx + tierCounts.unmodeled;
  const coverage: SimEvidenceCoverage = {
    exact: tierCounts.exact,
    approx: tierCounts.approx,
    unmodeled: tierCounts.unmodeled,
    exactPct: pctOf(tierCounts.exact, totalTiers),
    approxPct: pctOf(tierCounts.approx, totalTiers),
    modeledPct: pctOf(tierCounts.exact + tierCounts.approx, totalTiers),
    unmodeledPct: pctOf(tierCounts.unmodeled, totalTiers),
  };

  const dummyMetrics = benchmarkMetricsFromRuns({
    id: 'dummy',
    expected: dummyRun.expected,
    best: dummyRun.best,
    worst: dummyRun.worst,
    coveragePct: dummyRun.coverage.pct,
    fusedCount,
  });
  const enemyMetrics = benchmarkMetricsFromRuns({
    id: 'enemy',
    expected: enemyRun.expected,
    best: enemyRun.best,
    worst: enemyRun.worst,
    coveragePct: enemyRun.enemyCoverage.pct,
    fusedCount,
  });

  const dummy: SimEvidenceDummy = {
    expectedDamage: Math.max(0, Math.round(finiteOr(dummyMetrics.expectedDamage, 0))),
    ttkTurns: roundTurns(dummyMetrics.ttkTurns),
    speed: Math.max(0, round1(finiteOr(dummyMetrics.speedScore, 0))),
    consistencyPct: clampRange(Math.round(finiteOr(dummyMetrics.consistencyPct, 0)), 0, 100),
  };

  const enemyTurns = enemyMetrics.clearTurns ?? enemyMetrics.ttkTurns;
  const enemy: SimEvidenceEnemy = {
    survivabilityPct: round1(clampRange(finiteOr(enemyMetrics.survivabilityPct, 0), 0, 100)),
    control: round2(Math.max(0, finiteOr(enemyMetrics.controlQuality, 0))),
    reliabilityPct: clampRange(Math.round(finiteOr(enemyMetrics.consistencyPct, 0)), 0, 100),
    ttkTurns: roundTurns(enemyTurns),
  };
  if (Number.isFinite(enemyMetrics.enemyHpRemainingPct)) {
    enemy.enemyHpRemainingPct = round1(clampRange(enemyMetrics.enemyHpRemainingPct, 0, 100));
  }

  // Transparent 0–100 normalized benchmark score using the optimizer weights (damage ratio = 1
  // against the unchanged source build; coverage is never scored). Max weighted objective = 35.
  const weights = { ...DEFAULT_GOALS, control: 3 };
  const { objectiveScore } = computeObjectiveScore({
    weights,
    dummy: dummyMetrics,
    enemy: enemyMetrics,
    baselineDummy: dummyMetrics,
    cost: null,
    baselineCost: null,
    softCost: false,
    level: sim.level,
    horizon: sim.horizon,
  });
  const score = round1(clampRange((objectiveScore / 35) * 100, 0, 100));

  const assumptionLines = new Set<string>(ASSUMPTION_LINES);
  for (const run of [dummyRun, enemyRun]) {
    for (const warning of run.derived.resolvedScenario?.warnings ?? []) assumptionLines.add(`Warning: ${warning}`);
    for (const warning of run.derived.warnings) assumptionLines.add(`Warning: ${warning}`);
    for (const unmodeled of run.derived.resolvedScenario?.unmodeled ?? []) assumptionLines.add(`Unmodeled: ${unmodeled}`);
  }

  return {
    kind: 'simulated',
    generatedAt: options.generatedAt ?? new Date().toISOString(),
    dataVersion: String(data.meta.snapshot),
    coverage,
    dummy,
    enemy,
    score,
    assumptionsCount: assumptionLines.size,
  };
}

/**
 * Browser-side deterministic Simulated evidence for Shared builds.
 *
 * Mirrors pipeline/sim_evidence_entry.ts so the Submit preview and Shared build page can
 * show live evidence cards/charts using the same lightweight simulator and benchmark
 * options as the owner pipeline. Every surface labels the output "Simulated".
 */
import type { AppData, Build, DataIndexes, SharedBuildEvidence } from './types';
import { buildSemanticFingerprint } from './buildFingerprint';
import { ASSUMPTION_LINES } from './sim/assumptions';
import { buildIndexes } from './sim/dataCore';
import { evaluateQuick } from './sim/evaluate';
import {
  benchmarkMetricsFromRuns,
  buildDummyBenchmarkOptions,
  buildEnemyBenchmarkOptions,
  coverageTierCountsOf,
  selectEnemyAttackBenchmark,
} from './sim/optimizerBenchmarks';
import { computeObjectiveScore } from './sim/optimizerScoring';
import { DEFAULT_GOALS, DEFAULT_SIM_OPTIONS } from './sim/types';

export type { SharedBuildEvidence } from './types';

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

export interface SimEvidenceOptions {
  generatedAt?: string;
  index?: DataIndexes;
  /** Set false to bypass the bounded semantic-loadout evidence cache. Defaults to true. */
  cache?: boolean;
}

/**
 * Bounded in-memory evidence cache keyed by the build's semantic loadout fingerprint
 * (identity/name/notes/timestamps excluded). Reused across the Upgrade impact snapshots,
 * bounded next-best action candidates and repeated Shared/Submit previews so identical
 * loadouts are never simulated twice. Evicts oldest entries past the cap.
 */
export const SIMULATED_EVIDENCE_CACHE_MAX = 64;
const evidenceCache = new Map<string, SharedBuildEvidence>();
const dataObjectIds = new WeakMap<object, number>();
let nextDataObjectId = 1;

function dataObjectId(data: object): number {
  const existing = dataObjectIds.get(data);
  if (existing != null) return existing;
  const id = nextDataObjectId;
  nextDataObjectId += 1;
  dataObjectIds.set(data, id);
  return id;
}

function evidenceCacheKey(data: AppData, build: Build, options: SimEvidenceOptions): string | null {
  try {
    // Strip identity-only id so equal loadouts across builds/candidates share cache entries.
    const fingerprint = buildSemanticFingerprint({ ...build, id: '' }, data);
    return `${dataObjectId(data)}:${fingerprint}:${options.generatedAt ?? ''}`;
  } catch {
    return null;
  }
}

/** Clear the bounded Simulated evidence cache (tests / diagnostics). */
export function clearSimulatedEvidenceCache(): void {
  evidenceCache.clear();
}

/** Current number of cached evidence snapshots (tests / diagnostics). */
export function simulatedEvidenceCacheSize(): number {
  return evidenceCache.size;
}

function rememberEvidence(key: string, evidence: SharedBuildEvidence): SharedBuildEvidence {
  if (evidenceCache.has(key)) evidenceCache.delete(key);
  evidenceCache.set(key, evidence);
  while (evidenceCache.size > SIMULATED_EVIDENCE_CACHE_MAX) {
    const oldest = evidenceCache.keys().next().value;
    if (oldest == null) break;
    evidenceCache.delete(oldest);
  }
  return evidence;
}

/**
 * Computes deterministic Simulated evidence for a build. Returns null (never throws)
 * when the build or data cannot be simulated so callers can show an honest fallback.
 */
export function computeSimulatedEvidence(
  data: AppData,
  build: Build | null | undefined,
  options: SimEvidenceOptions = {},
): SharedBuildEvidence | null {
  if (!data || !build || !Array.isArray(build.party)) return null;
  const useCache = options.cache !== false;
  const cacheKey = useCache ? evidenceCacheKey(data, build, options) : null;
  if (cacheKey != null) {
    const cached = evidenceCache.get(cacheKey);
    if (cached) {
      // Refresh recency so active snapshots stay cached while old plan candidates evict.
      evidenceCache.delete(cacheKey);
      evidenceCache.set(cacheKey, cached);
      return cached;
    }
  }
  try {
    const index = options.index ?? buildIndexes(data);
    const sim = DEFAULT_SIM_OPTIONS;
    const dummyOptions = buildDummyBenchmarkOptions(sim);
    const enemyDefinition = selectEnemyAttackBenchmark(data, index);
    const enemyOptions = buildEnemyBenchmarkOptions(sim, enemyDefinition);

    const dummyRun = evaluateQuick(build, data, index, dummyOptions, 'shared-evidence');
    const enemyRun = evaluateQuick(build, data, index, enemyOptions, 'shared-evidence');

    const fusedCount = (build.party ?? []).slice(0, 6).filter((slot) => !!slot?.fusionId).length;
    const tierCounts = coverageTierCountsOf(dummyRun.coverage);
    const totalTiers = tierCounts.exact + tierCounts.approx + tierCounts.unmodeled;
    const coverage = {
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

    const dummy = {
      expectedDamage: Math.max(0, Math.round(finiteOr(dummyMetrics.expectedDamage, 0))),
      ttkTurns: roundTurns(dummyMetrics.ttkTurns),
      speed: Math.max(0, round1(finiteOr(dummyMetrics.speedScore, 0))),
      consistencyPct: clampRange(Math.round(finiteOr(dummyMetrics.consistencyPct, 0)), 0, 100),
    };

    const enemyTurns = enemyMetrics.clearTurns ?? enemyMetrics.ttkTurns;
    const enemy: SharedBuildEvidence['enemy'] = {
      survivabilityPct: round1(clampRange(finiteOr(enemyMetrics.survivabilityPct, 0), 0, 100)),
      control: round2(Math.max(0, finiteOr(enemyMetrics.controlQuality, 0))),
      reliabilityPct: clampRange(Math.round(finiteOr(enemyMetrics.consistencyPct, 0)), 0, 100),
      ttkTurns: roundTurns(enemyTurns),
    };
    if (Number.isFinite(enemyMetrics.enemyHpRemainingPct)) {
      enemy.enemyHpRemainingPct = round1(clampRange(enemyMetrics.enemyHpRemainingPct, 0, 100));
    }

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
      objective: sim.objective,
    });
    const score = round1(clampRange((objectiveScore / 35) * 100, 0, 100));

    const assumptionLines = new Set<string>(ASSUMPTION_LINES);
    for (const run of [dummyRun, enemyRun]) {
      for (const warning of run.derived.resolvedScenario?.warnings ?? []) assumptionLines.add(`Warning: ${warning}`);
      for (const warning of run.derived.warnings) assumptionLines.add(`Warning: ${warning}`);
      for (const unmodeled of run.derived.resolvedScenario?.unmodeled ?? []) assumptionLines.add(`Unmodeled: ${unmodeled}`);
    }

    const evidence: SharedBuildEvidence = {
      kind: 'simulated',
      generatedAt: options.generatedAt ?? new Date().toISOString(),
      dataVersion: String(data.meta?.snapshot ?? ''),
      coverage,
      dummy,
      enemy,
      score,
      assumptionsCount: assumptionLines.size,
    };
    if (cacheKey != null) return rememberEvidence(cacheKey, evidence);
    return evidence;
  } catch {
    return null;
  }
}

/** True when a record carries a usable Simulated evidence summary. */
export function hasUsableEvidence(evidence: SharedBuildEvidence | null | undefined): evidence is SharedBuildEvidence {
  return !!evidence && typeof evidence === 'object' && !!evidence.dummy && !!evidence.enemy && !!evidence.coverage;
}

/** 0–100 normalized value for bar charts (clamped, NaN safe). */
export function evidenceBarPct(value: number | null | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value * 10) / 10));
}

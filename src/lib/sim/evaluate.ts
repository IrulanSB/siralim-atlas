import type { AppData, Build, DataIndexes } from '../types';
import { ASSUMPTION_LINES } from './assumptions';
import { deriveParty, summarizeCoverage } from './derive';
import { simulate } from './engine';
import type { CoverageSummary, RngMode, SimMetrics, SimOptions, SimResult } from './types';
import { DEFAULT_SIM_OPTIONS } from './types';

export function evaluateBuild(
  build: Build,
  data: AppData,
  index: DataIndexes,
  options: SimOptions = DEFAULT_SIM_OPTIONS,
  seedKey = 'atlas',
  rngs: RngMode[] = ['expected', 'best', 'worst'],
): SimResult {
  const derived = deriveParty(build, data, index, options);
  const run = (rng: RngMode): SimMetrics => {
    if (!rngs.includes(rng)) {
      // Optimizer only needs expected; recompute cheap bounds if a caller explicitly asks for others.
      return simulate(derived, data, index, rng, `${seedKey}|${build.id}`).metrics;
    }
    return simulate(derived, data, index, rng, `${seedKey}|${build.id}`).metrics;
  };
  const expected = run('expected');
  const best = rngs.includes('best') ? run('best') : expected;
  const worst = rngs.includes('worst') ? run('worst') : expected;
  const assumptions = [...ASSUMPTION_LINES, ...derived.warnings.map((w) => `Warning: ${w}`)];
  return {
    expected,
    best,
    worst,
    bounds: { low: worst.totalDamage, high: best.totalDamage },
    coverage: derived.coverage,
    assumptions,
    options,
  };
}

export function evaluateExpected(build: Build, data: AppData, index: DataIndexes, options: SimOptions, seedKey = 'atlas'): {
  metrics: SimMetrics; coverage: CoverageSummary; derived: ReturnType<typeof deriveParty>;
} {
  const derived = deriveParty(build, data, index, options);
  const metrics = simulate(derived, data, index, 'expected', `${seedKey}|${build.id}`).metrics;
  return { metrics, coverage: derived.coverage, derived };
}

export interface QuickEvaluation {
  expected: SimMetrics;
  best: SimMetrics;
  worst: SimMetrics;
  coverage: CoverageSummary;
  derived: ReturnType<typeof deriveParty>;
}

/** One derive pass + expected/best/worst runs; used by the optimizer and Compare. */
export function evaluateQuick(build: Build, data: AppData, index: DataIndexes, options: SimOptions, seedKey = 'atlas'): QuickEvaluation {
  const derived = deriveParty(build, data, index, options);
  const seed = `${seedKey}|${build.id}`;
  const expected = simulate(derived, data, index, 'expected', seed).metrics;
  const best = simulate(derived, data, index, 'best', seed).metrics;
  const worst = simulate(derived, data, index, 'worst', seed).metrics;
  return { expected, best, worst, coverage: derived.coverage, derived };
}

export function consistencyPct(result: Pick<SimResult, 'expected' | 'best' | 'worst'>): number {
  const e = result.expected.totalDamage;
  if (e <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((result.worst.totalDamage / e) * 100)));
}

export function evaluationSummary(result: SimResult): {
  expectedDamage: number; bestDamage: number; worstDamage: number; ttkTurns: number | null;
  survivabilityPct: number; consistencyPct: number; coveragePct: number;
} {
  return {
    expectedDamage: result.expected.totalDamage,
    bestDamage: result.best.totalDamage,
    worstDamage: result.worst.totalDamage,
    ttkTurns: result.expected.ttkTurns,
    survivabilityPct: result.expected.teamHpRemainingPct,
    consistencyPct: consistencyPct(result),
    coveragePct: result.coverage.pct,
  };
}

export function formatDamage(n: number): string {
  if (!Number.isFinite(n)) return '—';
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1e21) return `${sign}${(abs / 1e21).toFixed(2)}e21`;
  const units: [number, string][] = [[1e18, 'Qi'], [1e15, 'Qa'], [1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'k']];
  for (const [size, label] of units) {
    if (abs >= size) {
      const v = abs / size;
      return `${sign}${v.toFixed(v >= 100 ? 0 : v >= 10 ? 1 : 2)}${label}`;
    }
  }
  return `${sign}${Math.round(abs).toLocaleString('en-US')}`;
}

export { summarizeCoverage, DEFAULT_SIM_OPTIONS };

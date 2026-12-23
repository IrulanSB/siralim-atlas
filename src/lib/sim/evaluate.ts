import type { AppData, Build, DataIndexes } from '../types';
import { ASSUMPTION_LINES } from './assumptions';
import { deriveParty, summarizeCoverage } from './derive';
import { simulate } from './engine';
import { consistencyOf } from './metrics';
import { evaluateObjective, prepareOptionsForObjective } from './objectives';
import type { CoverageSummary, RngMode, SimMetrics, SimOptions, SimResult } from './types';
import { DEFAULT_SIM_OPTIONS } from './types';

function buildAssumptions(derived: ReturnType<typeof deriveParty>): string[] {
  const out: string[] = [...ASSUMPTION_LINES];
  const seen = new Set<string>(out);
  const add = (line: string) => {
    if (!line || seen.has(line)) return;
    seen.add(line);
    out.push(line);
  };
  for (const w of derived.resolvedScenario?.warnings ?? []) add(`Warning: ${w}`);
  for (const w of derived.warnings) add(`Warning: ${w}`);
  for (const u of derived.resolvedScenario?.unmodeled ?? []) add(`Unmodeled: ${u}`);
  return out;
}

/**
 * Full evaluation of expected/best/worst metrics. Full (non-lightweight) runs
 * carry a structured `trace` on each metrics object (see `./trace`); pass
 * `options.lightweight = true` (or use `evaluateQuick`) for trace-free fast runs.
 * On-demand traces for optimizer/Compare benchmark options work by calling this
 * function with the full options (dummy/enemy benchmark or library/custom
 * scenario options — scenario resolution happens inside `deriveParty`).
 */
export function evaluateBuild(
  build: Build,
  data: AppData,
  index: DataIndexes,
  options: SimOptions = DEFAULT_SIM_OPTIONS,
  seedKey = 'atlas',
  rngs: RngMode[] = ['expected', 'best', 'worst'],
): SimResult {
  const prepared = prepareOptionsForObjective(options);
  const derived = deriveParty(build, data, index, prepared);
  const run = (rng: RngMode): SimMetrics => simulate(derived, data, index, rng, `${seedKey}|${build.id}`).metrics;
  const expected = run('expected');
  const best = rngs.includes('best') ? run('best') : expected;
  const worst = rngs.includes('worst') ? run('worst') : expected;
  const assumptions = buildAssumptions(derived);
  const objectiveEvaluation = evaluateObjective({
    options: prepared,
    resolved: derived.resolvedScenario,
    metrics: expected,
  });
  return {
    expected,
    best,
    worst,
    bounds: { low: worst.totalDamage, high: best.totalDamage },
    coverage: derived.coverage,
    enemyCoverage: derived.enemyCoverage,
    assumptions,
    options: prepared,
    outcome: expected.outcome,
    objectiveEvaluation,
  };
}

export function evaluateExpected(build: Build, data: AppData, index: DataIndexes, options: SimOptions, seedKey = 'atlas'): {
  metrics: SimMetrics; coverage: CoverageSummary; enemyCoverage: CoverageSummary; derived: ReturnType<typeof deriveParty>;
} {
  const prepared = prepareOptionsForObjective(options);
  const derived = deriveParty(build, data, index, prepared);
  const metrics = simulate(derived, data, index, 'expected', `${seedKey}|${build.id}`).metrics;
  return { metrics, coverage: derived.coverage, enemyCoverage: derived.enemyCoverage, derived };
}

export interface QuickEvaluation {
  expected: SimMetrics;
  best: SimMetrics;
  worst: SimMetrics;
  coverage: CoverageSummary;
  /** Enemy-only coverage (never mixed into player coverage/optimizer coverage scoring). */
  enemyCoverage: CoverageSummary;
  derived: ReturnType<typeof deriveParty>;
}

/** One derive pass + expected/best/worst runs; used by the optimizer and Compare. Never captures a structured trace. */
export function evaluateQuick(build: Build, data: AppData, index: DataIndexes, options: SimOptions, seedKey = 'atlas'): QuickEvaluation {
  const prepared = prepareOptionsForObjective(options);
  const derived = deriveParty(build, data, index, prepared);
  const seed = `${seedKey}|${build.id}`;
  // Lightweight mode skips log string formatting while keeping metrics numerically identical.
  const quickOptions: SimOptions = derived.options.lightweight ? derived.options : { ...derived.options, lightweight: true };
  const quickDerived: typeof derived = derived.options.lightweight ? derived : { ...derived, options: quickOptions };
  const expected = simulate(quickDerived, data, index, 'expected', seed, true).metrics;
  const best = simulate(quickDerived, data, index, 'best', seed, true).metrics;
  const worst = simulate(quickDerived, data, index, 'worst', seed, true).metrics;
  return { expected, best, worst, coverage: derived.coverage, enemyCoverage: derived.enemyCoverage, derived };
}

export function consistencyPct(result: Pick<SimResult, 'expected' | 'best' | 'worst'>): number {
  return consistencyOf(result.expected.totalDamage, result.worst.totalDamage).pct;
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
export { hasTrace, traceEventsOf } from './trace';

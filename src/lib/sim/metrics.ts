import type { SimMetrics, SimOutcome, SimResult } from './types';

export type { SimOutcome } from './types';

/**
 * Single shared metric calculation for Numbers / Replay / Compare / Optimize.
 *
 * Locked rules:
 *  - Consistency is capped 0-100 everywhere; the uncapped raw ratio/percentage is
 *    still returned as `rawRatio` / `rawPct` for diagnostics.
 *  - Damage credit is always separated into credited (capped) vs raw/overkill.
 *  - Triggers + approximate event counts come from ONE source when a Replay plan
 *    exists (plan.stats / plan.approxCount), falling back to metrics/trace only
 *    when no plan is available. Compare/Numbers/Replay must use this module.
 *  - Tied leaders are returned as every best finite index (never only the first).
 */
export interface ConsistencyMetric {
  /** Capped 0-100 integer used everywhere in UI/scoring. */
  pct: number;
  /** Uncapped percentage (worst/expected * 100), rounded to 2 decimals. */
  rawPct: number;
  /** Uncapped ratio worst/expected (0 when expected <= 0). */
  rawRatio: number;
  /** True when rawPct > 100 (i.e. capped). */
  capped: boolean;
  expectedDamage: number;
  worstDamage: number;
  formula: string;
}

export interface DamageCreditMetric {
  /** Damage credited toward clearing (capped at remaining enemy HP in clear scenarios). */
  credited: number;
  /** Uncapped damage before the clear-scoring cap. */
  raw: number;
  overkill: number;
  /** credited / raw as a 0-100 percentage; null when raw <= 0. */
  creditedSharePct: number | null;
}

export interface ReplayStatsLike {
  statusApplications?: number;
  statusTicks?: number;
  triggers?: number;
  crits?: number;
  dodges?: number;
  summons?: number;
  approxEvents?: number;
  [key: string]: unknown;
}

export interface ReplayBeatLike {
  approx?: boolean;
  kind?: string;
}

/** Structural subset of the Replay plan (features/sim/replay/plan.ts) — avoids a UI dependency. */
export interface ReplayPlanLike {
  hasTrace?: boolean;
  approxCount?: number | null;
  stats?: ReplayStatsLike | null;
  beats?: ReplayBeatLike[] | null;
}

export type EventCountSource = 'replay-plan' | 'metrics-trace' | 'metrics';

export interface TriggerApproxMetric {
  statusApplications: number;
  statusTicks: number;
  triggers: number;
  crits: number;
  dodges: number;
  summons: number;
  approxEvents: number;
  /** Single authoritative source used for triggers/approx. */
  source: EventCountSource;
  sourceLabel: string;
}

export interface SharedMetricsSummary {
  consistency: ConsistencyMetric;
  damage: DamageCreditMetric;
  events: TriggerApproxMetric;
  expectedDamage: number;
  bestDamage: number;
  worstDamage: number;
}

export interface SharedMetricsInput {
  expected: SimMetrics;
  best?: SimMetrics | null;
  worst?: SimMetrics | null;
  replayPlan?: ReplayPlanLike | null;
}

function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(0, v) : 0;
}

const SIM_OUTCOMES: readonly SimOutcome[] = ['clear', 'wipe', 'timeout'];

/** Runtime guard for the explicit engine outcome enum. */
export function isSimOutcome(value: unknown): value is SimOutcome {
  return value === 'clear' || value === 'wipe' || value === 'timeout';
}

/** Minimal metrics fields needed to decide whether an encounter was cleared (legacy fallback when `outcome` is absent). */
export interface ClearStateMetrics {
  outcome?: SimOutcome;
  waves?: number;
  wavesCleared?: number;
  clearTurns?: number | null;
  ttkTurns?: number | null;
  enemyHpRemainingPct?: number;
  targetHp?: number;
  totalDamage?: number;
  teamHpRemainingPct?: number;
}

/**
 * Single shared clear-state rule used by objectives and UI helpers.
 * - Engine metrics always carry explicit `outcome`; when present it is authoritative
 *   (pre-battle setup clears, multi-wave clears, wipes and timeouts all come from engine state).
 * - Legacy/synthetic metrics without `outcome` fall back to the historical field inference.
 */
export function clearedFromMetrics(metrics: ClearStateMetrics | null | undefined): boolean {
  if (!metrics) return false;
  if (isSimOutcome(metrics.outcome)) return metrics.outcome === 'clear';
  const clearTurns = typeof metrics.clearTurns === 'number' && Number.isFinite(metrics.clearTurns)
    ? metrics.clearTurns
    : (typeof metrics.ttkTurns === 'number' && Number.isFinite(metrics.ttkTurns) ? metrics.ttkTurns : null);
  const enemyHp = typeof metrics.enemyHpRemainingPct === 'number' && Number.isFinite(metrics.enemyHpRemainingPct)
    ? Math.max(0, metrics.enemyHpRemainingPct)
    : 0;
  const waves = metrics.waves ?? null;
  if (waves != null) return (metrics.wavesCleared ?? 0) >= waves;
  const targetHp = typeof metrics.targetHp === 'number' && Number.isFinite(metrics.targetHp) ? metrics.targetHp : 0;
  const totalDamage = typeof metrics.totalDamage === 'number' && Number.isFinite(metrics.totalDamage) ? metrics.totalDamage : 0;
  return clearTurns != null || enemyHp <= 0 || (targetHp > 0 && totalDamage >= targetHp);
}

/**
 * Explicit outcome of a metrics object: the engine `outcome` when present, otherwise a
 * conservative legacy inference for older/synthetic metrics (clear / wipe on 0 team HP / timeout).
 */
export function outcomeOf(metrics: ClearStateMetrics | null | undefined): SimOutcome | null {
  if (!metrics) return null;
  if (isSimOutcome(metrics.outcome)) return metrics.outcome;
  if (clearedFromMetrics(metrics)) return 'clear';
  const teamHp = typeof metrics.teamHpRemainingPct === 'number' && Number.isFinite(metrics.teamHpRemainingPct)
    ? metrics.teamHpRemainingPct
    : null;
  if (teamHp != null && teamHp <= 0) return 'wipe';
  return 'timeout';
}

export const SIM_OUTCOME_VALUES: readonly SimOutcome[] = SIM_OUTCOMES;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Capped Consistency 0-100 + uncapped raw ratio (single formula everywhere). */
export function consistencyOf(expectedDamage: unknown, worstDamage: unknown): ConsistencyMetric {
  const e = num(expectedDamage);
  const w = num(worstDamage);
  const rawRatio = e > 0 ? w / e : 0;
  const rawPct = round2(rawRatio * 100);
  const pct = e > 0 ? Math.max(0, Math.min(100, Math.round(rawRatio * 100))) : 0;
  return {
    pct,
    rawPct,
    rawRatio,
    capped: rawPct > 100,
    expectedDamage: e,
    worstDamage: w,
    formula: 'consistencyPct = clamp(round(worst.totalDamage / expected.totalDamage * 100), 0, 100); rawRatio = worst / expected (uncapped)',
  };
}

/** Credited vs raw damage + overkill. */
export function damageCreditOf(metrics: Pick<SimMetrics, 'totalDamage' | 'rawDamage' | 'overkillDamage'>): DamageCreditMetric {
  const credited = num(metrics.totalDamage);
  const raw = metrics.rawDamage != null && Number.isFinite(metrics.rawDamage) ? Math.max(0, metrics.rawDamage) : credited;
  const overkillRaw = metrics.overkillDamage != null && Number.isFinite(metrics.overkillDamage)
    ? Math.max(0, metrics.overkillDamage)
    : Math.max(0, raw - credited);
  return {
    credited,
    raw,
    overkill: overkillRaw,
    creditedSharePct: raw > 0 ? round2((credited / raw) * 100) : null,
  };
}

function countBeats(beats: ReplayBeatLike[] | null | undefined, kind: string): number {
  if (!Array.isArray(beats)) return 0;
  let n = 0;
  for (const b of beats) if (b && b.kind === kind) n += 1;
  return n;
}

/**
 * One triggers/approx event source:
 *  - If a Replay plan is supplied it is authoritative for triggers, approx events and
 *    status action counts (plan.stats + plan.approxCount).
 *  - Otherwise fall back to metrics.trace (when present), then to SimMetrics counters.
 */
export function eventCountsOf(
  metrics: Pick<SimMetrics, 'statusApplications' | 'statusTicks' | 'triggersFired' | 'crits' | 'dodges' | 'minionsSummoned' | 'trace'> | null | undefined,
  replayPlan?: ReplayPlanLike | null,
): TriggerApproxMetric {
  if (replayPlan && replayPlan.hasTrace !== false) {
    const stats = replayPlan.stats ?? null;
    const beats = Array.isArray(replayPlan.beats) ? replayPlan.beats : null;
    const triggers = stats && typeof stats.triggers === 'number' && Number.isFinite(stats.triggers)
      ? Math.max(0, Math.round(stats.triggers))
      : countBeats(beats, 'proc');
    const approxEvents = typeof replayPlan.approxCount === 'number' && Number.isFinite(replayPlan.approxCount)
      ? Math.max(0, Math.round(replayPlan.approxCount))
      : stats && typeof stats.approxEvents === 'number' && Number.isFinite(stats.approxEvents)
        ? Math.max(0, Math.round(stats.approxEvents))
        : Array.isArray(beats)
          ? beats.reduce((n, b) => n + (b && b.approx === true ? 1 : 0), 0)
          : 0;
    return {
      statusApplications: stats && typeof stats.statusApplications === 'number' ? Math.max(0, Math.round(stats.statusApplications)) : countBeats(beats, 'statusApply'),
      statusTicks: stats && typeof stats.statusTicks === 'number' ? Math.max(0, Math.round(stats.statusTicks)) : countBeats(beats, 'statusTick'),
      triggers,
      crits: stats && typeof stats.crits === 'number' ? Math.max(0, Math.round(stats.crits)) : countBeats(beats, 'crit'),
      dodges: stats && typeof stats.dodges === 'number' ? Math.max(0, Math.round(stats.dodges)) : countBeats(beats, 'dodge'),
      summons: stats && typeof stats.summons === 'number' ? Math.max(0, Math.round(stats.summons)) : countBeats(beats, 'summon'),
      approxEvents,
      source: 'replay-plan',
      sourceLabel: 'Replay plan stats (single triggers/approx source)',
    };
  }
  const trace = metrics?.trace;
  if (trace && Array.isArray(trace.events)) {
    const events = trace.events;
    let approxEvents = 0;
    let triggers = 0;
    let statusApplications = 0;
    let statusTicks = 0;
    let crits = 0;
    let dodges = 0;
    let summons = 0;
    for (const ev of events) {
      if (ev.approx === true) approxEvents += 1;
      if (ev.kind === 'proc') triggers += 1;
      else if (ev.kind === 'statusApply') statusApplications += 1;
      else if (ev.kind === 'statusTick') statusTicks += 1;
      else if (ev.kind === 'summon') summons += 1;
      if (ev.kind === 'crit' || ev.crit === true) crits += 1;
      if (ev.kind === 'dodge' || ev.dodge === true) dodges += 1;
    }
    return {
      statusApplications,
      statusTicks,
      triggers,
      crits: metrics?.crits != null && metrics.crits > 0 ? metrics.crits : crits,
      dodges: metrics?.dodges != null && metrics.dodges > 0 ? metrics.dodges : dodges,
      summons: metrics?.minionsSummoned != null && metrics.minionsSummoned > 0 ? metrics.minionsSummoned : summons,
      approxEvents,
      source: 'metrics-trace',
      sourceLabel: 'Simulation trace (no Replay plan supplied)',
    };
  }
  return {
    statusApplications: num(metrics?.statusApplications),
    statusTicks: num(metrics?.statusTicks),
    triggers: num(metrics?.triggersFired),
    crits: num(metrics?.crits),
    dodges: num(metrics?.dodges),
    summons: num(metrics?.minionsSummoned),
    approxEvents: 0,
    source: 'metrics',
    sourceLabel: 'Expected metrics counters (no Replay plan/trace supplied)',
  };
}

export function computeSharedMetrics(input: SharedMetricsInput): SharedMetricsSummary {
  const { expected, best, worst, replayPlan } = input;
  const worstMetrics = worst ?? null;
  const consistency = consistencyOf(expected.totalDamage, worstMetrics ? worstMetrics.totalDamage : expected.totalDamage);
  return {
    consistency,
    damage: damageCreditOf(expected),
    events: eventCountsOf(expected, replayPlan ?? null),
    expectedDamage: num(expected.totalDamage),
    bestDamage: best ? num(best.totalDamage) : num(expected.totalDamage),
    worstDamage: worstMetrics ? num(worstMetrics.totalDamage) : num(expected.totalDamage),
  };
}

export function sharedMetricsFromResult(
  result: Pick<SimResult, 'expected' | 'best' | 'worst'>,
  replayPlan?: ReplayPlanLike | null,
): SharedMetricsSummary {
  return computeSharedMetrics({
    expected: result.expected,
    best: result.best,
    worst: result.worst,
    replayPlan,
  });
}

// ---------------------------------------------------------------------------
// Tied-leader handling (used by Compare rows/verdicts and other views)
// ---------------------------------------------------------------------------

export type LeaderDirection = 'max' | 'min' | 'none';

export interface LeaderResolution {
  bestValue: number | null;
  /** Every finite index tied for best value; [] when fewer than 2 finite values or dir none. */
  bestIndices: number[];
  /** Alias of bestIndices for callers that want tied-leader terminology. */
  tiedLeaders: number[];
  isTie: boolean;
  uniqueLeaderIndex: number | null;
  comparable: boolean;
}

export function bestIndicesFor(values: (number | null | undefined)[], dir: LeaderDirection): number[] {
  if (dir === 'none' || !Array.isArray(values) || values.length < 2) return [];
  let finiteCount = 0;
  let bestVal: number | null = null;
  for (const v of values) {
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    finiteCount += 1;
    if (bestVal == null || (dir === 'max' ? v > bestVal : v < bestVal)) bestVal = v;
  }
  if (finiteCount < 2 || bestVal == null) return [];
  const out: number[] = [];
  values.forEach((v, i) => {
    if (typeof v === 'number' && Number.isFinite(v) && v === bestVal) out.push(i);
  });
  return out;
}

export function resolveLeaders(values: (number | null | undefined)[], dir: LeaderDirection): LeaderResolution {
  const finite = (values ?? []).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const comparable = dir !== 'none' && finite.length >= 2;
  const indices = bestIndicesFor(values, dir);
  const bestValue = indices.length > 0 ? (values[indices[0]] as number) : null;
  return {
    bestValue,
    bestIndices: indices,
    tiedLeaders: indices,
    isTie: indices.length > 1,
    uniqueLeaderIndex: indices.length === 1 ? indices[0] : null,
    comparable,
  };
}

/** Ties keep every tied index; no hidden first-only winner. */
export function tiedLeaderIndices(values: (number | null | undefined)[], dir: LeaderDirection): number[] {
  return resolveLeaders(values, dir).bestIndices;
}

export function consistencyToneOf(consistency: Pick<ConsistencyMetric, 'pct'>): 'success' | 'danger' | undefined {
  if (consistency.pct >= 90) return 'success';
  if (consistency.pct > 0 && consistency.pct < 70) return 'danger';
  return undefined;
}

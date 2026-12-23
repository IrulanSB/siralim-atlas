import {
  bestIndicesFor,
  formatDelta,
  type MetricCell,
  type MetricRow,
} from '../../../lib/compareReport';
import {
  consistencyOf,
  damageCreditOf as engineDamageCreditOf,
  eventCountsOf,
} from '../../../lib/sim/metrics';
import type { SimMetrics, SimResult } from '../../../lib/sim/types';

/* ==========================================================================
 * Shared Numbers / Replay / Compare metric semantics (UI adapter).
 *
 * One source of truth for values that used to diverge across surfaces:
 * - Consistency is always capped 0–100 (worst-case floor / expected damage).
 * - Damage to clear is credited damage; raw damage + overkill are disclosed.
 * - Turns to clear uses clearTurns ?? ttkTurns.
 * - Approximate counts come from the replay plan for the same trace.
 *
 * NOTE: src/lib/sim is owned by the sim engine agent. If a shared metrics
 * module is exported there later, re-export it from here (single adapter).
 * ========================================================================== */

export function clampConsistencyPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

/** Capped worst/expected floor percentage (0–100) from a full evaluation (engine shared module). */
export function consistencyValue(result: Pick<SimResult, 'expected' | 'worst'>): number {
  const expected = result.expected?.totalDamage ?? 0;
  const worst = Math.max(0, result.worst?.totalDamage ?? 0);
  return consistencyOf(expected, worst).pct;
}

export interface DamageCredit {
  /** Damage credited toward clearing (capped at remaining enemy HP in clear scenarios). */
  credited: number;
  /** Uncapped damage dealt before the clear-scoring cap. */
  raw: number;
  /** Raw minus credited damage. */
  overkill: number;
  hasOverkill: boolean;
}

export function damageCreditOf(
  metrics: Pick<SimMetrics, 'totalDamage' | 'rawDamage' | 'overkillDamage'> | null | undefined,
): DamageCredit {
  const credit = engineDamageCreditOf({ totalDamage: metrics?.totalDamage ?? 0, rawDamage: metrics?.rawDamage, overkillDamage: metrics?.overkillDamage });
  return {
    credited: credit.credited,
    raw: credit.raw,
    overkill: credit.overkill,
    hasOverkill: credit.raw - credit.credited > 0.5 || credit.overkill > 0.5,
  };
}

/** Turns to clear: clear-wave turns when present, otherwise time-to-kill. */
export function turnsToClearOf(metrics: Pick<SimMetrics, 'clearTurns' | 'ttkTurns'> | null | undefined): number | null {
  if (!metrics) return null;
  const v = metrics.clearTurns ?? metrics.ttkTurns;
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** Active statuses / triggers source via the engine's single event count source. */
export function statusTriggerCounts(
  metrics: Pick<SimMetrics, 'statusApplications' | 'triggersFired' | 'statusTicks' | 'crits' | 'dodges'> | null | undefined,
  planStats?: { statusApplications: number; triggers: number; statusTicks: number; crits: number; dodges: number } | null,
): { statuses: number; triggers: number; ticks: number; crits: number; dodges: number } {
  const counts = eventCountsOf(
    metrics as never,
    planStats ? ({ stats: planStats, beats: [] } as never) : null,
  );
  return {
    statuses: counts.statusApplications,
    triggers: counts.triggers,
    ticks: counts.statusTicks,
    crits: counts.crits,
    dodges: counts.dodges,
  };
}

/**
 * Cap Compare's Consistency row at 0–100% so Numbers and Compare agree.
 * Keeps the row shape, recomputes best indices, ties and delta cells.
 */
export function normalizeCompareMetricRows(rows: MetricRow[]): MetricRow[] {
  let changed = false;
  const next = rows.map((row) => {
    if (row.key !== 'cons') return row;
    changed = true;
    const values = row.cells.map((cell) => (
      typeof cell.raw === 'number' && Number.isFinite(cell.raw) ? clampConsistencyPct(cell.raw) : null
    ));
    const finiteCount = values.filter((v) => v != null).length;
    const bestIndices = row.grade === 'outcome' ? bestIndicesFor(values, row.dir) : [];
    const cells: MetricCell[] = row.cells.map((cell, i) => {
      const value = values[i] ?? null;
      const baseline = values[0] ?? null;
      let delta: MetricCell['delta'] = null;
      if (i > 0 && row.deltaKind !== 'none' && row.dir !== 'none' && baseline != null && value != null) {
        delta = formatDelta(row.deltaKind, row.dir, baseline, value, row.format);
      }
      return {
        raw: value,
        text: value == null ? '—' : `${value}%`,
        delta,
      };
    });
    return {
      ...row,
      cells,
      bestIndices,
      isTie: bestIndices.length > 1,
      comparable: row.dir !== 'none' && finiteCount >= 2,
    };
  });
  return changed ? next : rows;
}

/** Short approximate-event label shared by Numbers strip and Replay footer. */
export function approxSummary(approxCount: number, truncated = false): string {
  const bits: string[] = [];
  if (approxCount > 0) bits.push(`${approxCount} approx`);
  if (truncated) bits.push('truncated');
  return bits.join(' · ');
}

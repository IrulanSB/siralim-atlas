import { describe, expect, it } from 'vitest';
import type { MetricRow } from '../../../lib/compareReport';
import {
  approxSummary,
  clampConsistencyPct,
  consistencyValue,
  damageCreditOf,
  normalizeCompareMetricRows,
  statusTriggerCounts,
  turnsToClearOf,
} from './metrics';

function consistencyRow(raws: (number | null)[]): MetricRow {
  return {
    key: 'cons',
    label: 'Consistency (floor / expected)',
    group: 'reliability',
    groupLabel: 'Reliability & plan',
    definition: 'Worst-case floor / expected',
    dir: 'max',
    grade: 'outcome',
    deltaKind: 'pp',
    format: 'percent',
    cells: raws.map((raw) => ({
      raw,
      text: raw == null ? '—' : `${Math.round(raw)}%`,
      delta: null,
    })),
    bestIndices: [0],
    isTie: false,
    comparable: true,
    countsTowardLeads: true,
  };
}

describe('shared metrics module', () => {
  it('caps consistency at 0–100 everywhere', () => {
    expect(clampConsistencyPct(1260296)).toBe(100);
    expect(clampConsistencyPct(-5)).toBe(0);
    expect(clampConsistencyPct(Number.NaN)).toBe(0);
    expect(clampConsistencyPct(10.4)).toBe(10);
    expect(consistencyValue({
      expected: { totalDamage: 6450 } as never,
      worst: { totalDamage: 662 } as never,
    })).toBe(10);
    expect(consistencyValue({
      expected: { totalDamage: 100 } as never,
      worst: { totalDamage: 500 } as never,
    })).toBe(100);
    expect(consistencyValue({
      expected: { totalDamage: 0 } as never,
      worst: { totalDamage: 500 } as never,
    })).toBe(0);
  });

  it('credits damage at remaining HP while disclosing raw/overkill', () => {
    expect(damageCreditOf({ totalDamage: 6450, rawDamage: 31181, overkillDamage: 24731 })).toEqual({
      credited: 6450, raw: 31181, overkill: 24731, hasOverkill: true,
    });
    // Falls back to credited for legacy metrics without raw fields.
    expect(damageCreditOf({ totalDamage: 500 })).toEqual({
      credited: 500, raw: 500, overkill: 0, hasOverkill: false,
    });
  });

  it('uses one turns/status source with plan fallbacks', () => {
    expect(turnsToClearOf({ clearTurns: 2, ttkTurns: 1 })).toBe(2);
    expect(turnsToClearOf({ clearTurns: null, ttkTurns: 1 })).toBe(1);
    expect(turnsToClearOf({ clearTurns: null, ttkTurns: null })).toBeNull();
    // When a replay plan is supplied it is the single authoritative source (engine shared metrics).
    expect(statusTriggerCounts({ statusApplications: 61, triggersFired: 33, statusTicks: 0, crits: 0, dodges: 0 }, {
      statusApplications: 10, triggers: 57, statusTicks: 2, crits: 1, dodges: 1,
    })).toEqual({ statuses: 10, triggers: 57, ticks: 2, crits: 1, dodges: 1 });
    expect(statusTriggerCounts({ statusApplications: 61, triggersFired: 33, statusTicks: 4, crits: 2, dodges: 1 }, null))
      .toEqual({ statuses: 61, triggers: 33, ticks: 4, crits: 2, dodges: 1 });
    expect(approxSummary(6)).toBe('6 approx');
    expect(approxSummary(0, true)).toBe('truncated');
  });

  it('normalizes Compare consistency rows: caps values, ties leaders at 100, recomputes deltas', () => {
    const row = consistencyRow([1260296, 76, 0]);
    const [out] = normalizeCompareMetricRows([row]);
    expect(out!.cells.map((c) => c.raw)).toEqual([100, 76, 0]);
    expect(out!.cells.map((c) => c.text)).toEqual(['100%', '76%', '0%']);
    expect(out!.bestIndices).toEqual([0]);
    expect(out!.isTie).toBe(false);
    expect(out!.cells[1]!.delta?.text).toBe('−24 pp');
    expect(out!.cells[2]!.delta?.text).toBe('−100 pp');

    const tied = normalizeCompareMetricRows([consistencyRow([100, 100, 100])])[0]!;
    expect(tied.bestIndices).toEqual([0, 1, 2]);
    expect(tied.isTie).toBe(true);
    expect(tied.cells.map((c) => c.delta?.text ?? null)).toEqual([null, '±0 pp', '±0 pp']);
  });

  it('leaves non-consistency rows untouched', () => {
    const exp: MetricRow = { ...consistencyRow([10, 20]), key: 'exp', label: 'Expected damage' };
    const rows = [exp];
    expect(normalizeCompareMetricRows(rows)).toBe(rows);
  });
});

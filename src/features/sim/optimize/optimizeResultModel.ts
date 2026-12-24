/**
 * Pure Optimize result dashboard/section model helpers (no React/DOM access).
 */
import { formatDamage } from '../../../lib/sim/evaluate';
import type { OptimizerCandidateResultV2, OptimizerResultV2 } from '../../../lib/sim/optimizerTypes';
import { fmtInt, fmtPct, fmtScore, pctDelta } from './optimizeUi';

export const RESULT_SECTION_ORDER = ['header', 'outcome', 'party', 'changes', 'alternatives', 'details'] as const;
export type ResultSectionId = typeof RESULT_SECTION_ORDER[number];

export const RESULT_TRUST_SECTIONS = [
  'why', 'next-steps', 'made-compare', 'coverage', 'score-math', 'assumptions', 'loadout', 'notes', 'turn-logs',
] as const;
export type ResultTrustSectionId = typeof RESULT_TRUST_SECTIONS[number];

export const RESULT_TOP_CHANGES_PREVIEW = 5;
export const RESULT_ALTERNATIVES_PREVIEW = 3;

export function previewChangeRows<T>(rows: readonly T[], expanded: boolean): T[] {
  return expanded ? [...rows] : rows.slice(0, RESULT_TOP_CHANGES_PREVIEW);
}

export function previewAlternativeRows<T>(rows: readonly T[], expanded: boolean): T[] {
  return expanded ? [...rows] : rows.slice(0, RESULT_ALTERNATIVES_PREVIEW);
}

/** Placeholder is only for a truly idle page (never while queued/running/paused or when results exist). */
export function shouldShowEmptyPlaceholder(hasSnapshot: boolean, hasActiveOrQueuedJob: boolean): boolean {
  return !hasSnapshot && !hasActiveOrQueuedJob;
}

export type OutcomeTone = 'better' | 'worse' | 'same';

export interface OutcomeTile {
  id: 'dummy-damage' | 'enemy-survival' | 'dummy-ttk' | 'score';
  label: string;
  before: string;
  after: string;
  delta: string;
  tone: OutcomeTone;
  hint: string;
}

function turnsText(turns: number | null | undefined, horizon?: number): string {
  if (turns == null) return horizon != null ? `No kill in ${horizon}t` : 'No kill';
  return `${turns} turn${turns === 1 ? '' : 's'}`;
}

function toneForDelta(diff: number): OutcomeTone {
  if (Math.abs(diff) < 1e-9) return 'same';
  return diff > 0 ? 'better' : 'worse';
}

/** Four before→after dashboard tiles: Dummy damage, Enemy survival, TTK, Score. */
export function buildOutcomeTiles(
  result: OptimizerResultV2,
  view: OptimizerCandidateResultV2,
  totalCandidates: number,
): OutcomeTile[] {
  const baseline = result.baseline;
  const bd = baseline.benchmarks.dummy.metrics;
  const be = baseline.benchmarks.enemy.metrics;
  const d = view.benchmarks.dummy.metrics;
  const e = view.benchmarks.enemy.metrics;
  const horizon = result.benchmarks?.dummy?.options?.horizon;

  const damagePct = pctDelta(d.expectedDamage, bd.expectedDamage);
  const damageDiff = d.expectedDamage - bd.expectedDamage;
  const damageDelta = damagePct || (Math.abs(damageDiff) < 0.5
    ? 'No change'
    : `${damageDiff > 0 ? '+' : ''}${fmtInt(damageDiff)} dmg`);
  const damageTone = toneForDelta(damageDiff);

  const survivalDiff = Number((e.survivabilityPct - be.survivabilityPct).toFixed(1));
  const survivalDelta = Math.abs(survivalDiff) < 0.05
    ? 'No change'
    : `${survivalDiff > 0 ? '+' : ''}${survivalDiff} pts`;
  const survivalTone = toneForDelta(survivalDiff);

  const beforeTurns = bd.ttkTurns ?? null;
  const afterTurns = d.ttkTurns ?? null;
  let ttkDelta = 'No change';
  let ttkTone: OutcomeTone = 'same';
  if (beforeTurns != null && afterTurns != null) {
    const diff = beforeTurns - afterTurns;
    if (diff > 0) { ttkDelta = `${diff} turn${diff === 1 ? '' : 's'} faster`; ttkTone = 'better'; }
    else if (diff < 0) { ttkDelta = `${-diff} turn${-diff === 1 ? '' : 's'} slower`; ttkTone = 'worse'; }
  } else if (beforeTurns == null && afterTurns != null) {
    ttkDelta = `Kills in ${turnsText(afterTurns)}`;
    ttkTone = 'better';
  } else if (beforeTurns != null && afterTurns == null) {
    ttkDelta = 'No longer kills in horizon';
    ttkTone = 'worse';
  }

  const rankTotal = Math.max(totalCandidates, view.rank);
  return [
    {
      id: 'dummy-damage',
      label: 'Dummy damage',
      before: formatDamage(bd.expectedDamage),
      after: formatDamage(d.expectedDamage),
      delta: damageDelta,
      tone: damageTone,
      hint: `Training Dummy expected damage over ${horizon ?? 'the snapshot'} turns`,
    },
    {
      id: 'enemy-survival',
      label: 'Enemy survival',
      before: `${fmtPct(be.survivabilityPct)}%`,
      after: `${fmtPct(e.survivabilityPct)}%`,
      delta: survivalDelta,
      tone: survivalTone,
      hint: 'Team HP left after real enemy attacks',
    },
    {
      id: 'dummy-ttk',
      label: 'Dummy TTK',
      before: turnsText(beforeTurns, horizon),
      after: turnsText(afterTurns, horizon),
      delta: ttkDelta,
      tone: ttkTone,
      hint: 'Training Dummy time-to-kill',
    },
    {
      id: 'score',
      label: 'Weighted score',
      before: baseline.label || 'Starting build',
      after: fmtScore(view.score),
      delta: `#${view.rank} of ${rankTotal}`,
      tone: view.rank === 1 ? 'better' : 'same',
      hint: 'Objective score plus fusion policy adjustment',
    },
  ];
}

export interface OutcomeChartRow {
  id: 'dummy-damage' | 'enemy-survival' | 'enemy-worst-survival' | 'dummy-speed' | 'enemy-control';
  label: string;
  beforeText: string;
  afterText: string;
  /** Bar widths 0..100 relative to the larger of before/after (or fixed scales). */
  beforePct: number;
  afterPct: number;
}

function sharePct(value: number, max: number): number {
  if (!(max > 0) || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, (value / max) * 100));
}

/** Before/after bars for the outcome dashboard chart. */
export function buildOutcomeChart(result: OptimizerResultV2, view: OptimizerCandidateResultV2): OutcomeChartRow[] {
  const bd = result.baseline.benchmarks.dummy.metrics;
  const be = result.baseline.benchmarks.enemy.metrics;
  const d = view.benchmarks.dummy.metrics;
  const e = view.benchmarks.enemy.metrics;

  const damageMax = Math.max(Math.abs(bd.expectedDamage), Math.abs(d.expectedDamage));
  const speedMax = Math.max(Math.abs(bd.speedScore), Math.abs(d.speedScore));
  const controlMax = Math.max(Math.abs(be.controlQuality), Math.abs(e.controlQuality));
  const rows: OutcomeChartRow[] = [
    {
      id: 'dummy-damage',
      label: 'Dummy damage',
      beforeText: formatDamage(bd.expectedDamage),
      afterText: formatDamage(d.expectedDamage),
      beforePct: sharePct(bd.expectedDamage, damageMax),
      afterPct: sharePct(d.expectedDamage, damageMax),
    },
    {
      id: 'enemy-survival',
      label: 'Enemy HP left',
      beforeText: `${fmtPct(be.survivabilityPct)}%`,
      afterText: `${fmtPct(e.survivabilityPct)}%`,
      beforePct: Math.max(0, Math.min(100, be.survivabilityPct)),
      afterPct: Math.max(0, Math.min(100, e.survivabilityPct)),
    },
  ];
  // v4.2 real worst-case enemy run metrics (only rendered when present in the snapshot).
  if (be.worstSurvivabilityPct != null || e.worstSurvivabilityPct != null) {
    const beforeWorst = be.worstSurvivabilityPct ?? 0;
    const afterWorst = e.worstSurvivabilityPct ?? 0;
    rows.push({
      id: 'enemy-worst-survival',
      label: 'Worst-case HP',
      beforeText: be.worstSurvivabilityPct != null ? `${fmtPct(beforeWorst)}%` : '—',
      afterText: e.worstSurvivabilityPct != null ? `${fmtPct(afterWorst)}%` : '—',
      beforePct: Math.max(0, Math.min(100, beforeWorst)),
      afterPct: Math.max(0, Math.min(100, afterWorst)),
    });
  }
  rows.push(
    {
      id: 'dummy-speed',
      label: 'Dummy speed',
      beforeText: bd.speedScore.toFixed(1),
      afterText: d.speedScore.toFixed(1),
      beforePct: sharePct(bd.speedScore, speedMax),
      afterPct: sharePct(d.speedScore, speedMax),
    },
    {
      id: 'enemy-control',
      label: 'Enemy control',
      beforeText: be.controlQuality.toFixed(2),
      afterText: e.controlQuality.toFixed(2),
      beforePct: sharePct(be.controlQuality, controlMax),
      afterPct: sharePct(e.controlQuality, controlMax),
    },
  );
  return rows;
}

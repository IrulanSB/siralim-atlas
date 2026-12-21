import type { AppData, Build, DataIndexes, PartySlot } from './types';
import { selectedPerksInOrder } from './perkOrder';
import type {
  ContributionRow,
  CoverageSummary,
  SimMetrics,
  SimResult,
} from './sim/types';
import {
  buildCompareScenarioCsv,
  buildCompareScenarioMarkdown,
  type CompareScenarioReportInput,
  type CompareScenarioReportOverview,
  type CompareScenarioReportScenario,
} from './compareScenarioReport';

// ---------------------------------------------------------------------------
// Formatting (self-contained so pure report helpers don't pull in the engine)
// ---------------------------------------------------------------------------

export function fmtDamage(n: number): string {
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

function fmtNum(n: number): string {
  return n.toLocaleString('en-US');
}

function fmtSignedPct(n: number): string {
  if (!Number.isFinite(n)) return '±0%';
  const rounded = Math.round(n * 10) / 10;
  if (rounded === 0) return '±0%';
  return `${rounded > 0 ? '+' : '−'}${Math.abs(rounded)}%`;
}

function fmtSignedNumber(n: number): string {
  if (!Number.isFinite(n)) return '±0';
  const rounded = Math.round(n * 10) / 10;
  if (rounded === 0) return '±0';
  return `${rounded > 0 ? '+' : '−'}${Math.abs(rounded).toLocaleString('en-US')}`;
}

// ---------------------------------------------------------------------------
// Metric model
// ---------------------------------------------------------------------------

export type MetricDir = 'max' | 'min' | 'none';
export type MetricGroupKey = 'offense' | 'defense' | 'reliability' | 'ordering';
export type MetricGrade = 'outcome' | 'quality' | 'info';
export type MetricDeltaKind = 'pct' | 'turnsSaved' | 'pp' | 'abs' | 'none';
export type MetricFormat = 'damage' | 'percent' | 'number' | 'deaths' | 'turns' | 'text' | 'waves';

export const METRIC_GROUP_ORDER: MetricGroupKey[] = ['offense', 'defense', 'reliability', 'ordering'];
export const METRIC_GROUP_LABELS: Record<MetricGroupKey, string> = {
  offense: 'Offense',
  defense: 'Defense & survival',
  reliability: 'Reliability & plan',
  ordering: 'Ordering & turns',
};

export interface CompareColumn {
  key: string;
  name: string;
  result: SimResult | null;
  error: string | null;
  empty: boolean;
}

export interface MetricDelta {
  text: string;
  tone: 'better' | 'worse' | 'same';
}

export interface MetricCell {
  raw: number | null;
  text: string;
  /** Delta relative to column 0 (starting build); null when not applicable/missing baseline. */
  delta: MetricDelta | null;
}

export interface MetricRow {
  key: string;
  label: string;
  group: MetricGroupKey;
  groupLabel: string;
  definition: string;
  dir: MetricDir;
  grade: MetricGrade;
  deltaKind: MetricDeltaKind;
  format: MetricFormat;
  cells: MetricCell[];
  /** Every column index tied for the best finite value (empty when not comparable). */
  bestIndices: number[];
  /** True when two or more columns share the best value. */
  isTie: boolean;
  /** True when at least two columns have a finite value and the row has a direction. */
  comparable: boolean;
  /** True when this row counts toward Leads / Ties / N/A (outcome metrics only). */
  countsTowardLeads: boolean;
}

export interface LeadSummary {
  /** Unique-best count per column. */
  leads: number[];
  /** Shared-best count per column (counted for every tied column). */
  ties: number[];
  /** Number of outcome metrics without two finite values (metric-level, same for every column). */
  na: number;
  /** Outcome metrics with at least two finite values. */
  comparable: number;
  /** Outcome metrics where the best value is shared. */
  tiedMetrics: number;
  /** All outcome metrics (dir !== 'none'), i.e. leads + ties + na totals. */
  totalOutcome: number;
}

/** All indices whose finite value equals the best value; [] unless >= 2 finite values exist. */
export function bestIndicesFor(values: (number | null | undefined)[], dir: MetricDir): number[] {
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

function toneForDelta(dir: MetricDir, diff: number): 'better' | 'worse' | 'same' {
  if (docmpZero(diff)) return 'same';
  if (dir === 'max') return diff > 0 ? 'better' : 'worse';
  if (dir === 'min') return diff < 0 ? 'better' : 'worse';
  return 'same';
}

function docmpZero(n: number): boolean {
  return !Number.isFinite(n) || Math.abs(n) < 1e-9;
}

/**
 * Format the change from the starting build (baseline) to another column.
 * - `pct`: relative % for damage/speed/healing (zero baseline falls back to an absolute number)
 * - `pp`: percentage points for HP / coverage / consistency / enemy HP left
 * - `turnsSaved`: turns saved (positive = fewer turns needed)
 * - `abs`: absolute difference (deaths, waves, overkill)
 * Returns null for missing/error values or when no baseline exists.
 */
export function formatDelta(
  kind: MetricDeltaKind,
  dir: MetricDir,
  baseline: number | null | undefined,
  value: number | null | undefined,
  format: MetricFormat = 'number',
): MetricDelta | null {
  if (kind === 'none' || dir === 'none') return null;
  if (typeof baseline !== 'number' || typeof value !== 'number') return null;
  if (!Number.isFinite(baseline) || !Number.isFinite(value)) return null;
  const diff = value - baseline;
  if (kind === 'pct') {
    if (baseline === 0) {
      if (docmpZero(value)) return { text: '±0%', tone: 'same' };
      const absText = format === 'damage' ? fmtDamage(value) : fmtNum(value);
      return { text: `${value > 0 ? '+' : '−'}${absText}`, tone: toneForDelta(dir, diff) };
    }
    const pct = (diff / Math.abs(baseline)) * 100;
    return { text: fmtSignedPct(pct), tone: toneForDelta(dir, diff) };
  }
  if (kind === 'pp') {
    if (docmpZero(diff)) return { text: '±0 pp', tone: 'same' };
    return { text: `${fmtSignedNumber(diff)} pp`, tone: toneForDelta(dir, diff) };
  }
  if (kind === 'turnsSaved') {
    const saved = baseline - value;
    if (docmpZero(saved)) return { text: '±0 turns', tone: 'same' };
    if (saved > 0) return { text: `saves ${fmtNum(saved)} turn${saved === 1 ? '' : 's'}`, tone: 'better' };
    return { text: `+${fmtNum(-saved)} turn${-saved === 1 ? '' : 's'}`, tone: 'worse' };
  }
  // abs
  if (docmpZero(diff)) {
    if (format === 'deaths') return { text: '±0 deaths', tone: 'same' };
    if (format === 'waves') return { text: '±0 waves', tone: 'same' };
    return { text: '±0', tone: 'same' };
  }
  const abs = Math.abs(diff);
  const sign = diff > 0 ? '+' : '−';
  if (format === 'deaths') return { text: `${sign}${fmtNum(abs)} death${abs === 1 ? '' : 's'}`, tone: toneForDelta(dir, diff) };
  if (format === 'waves') return { text: `${sign}${fmtNum(abs)} wave${abs === 1 ? '' : 's'}`, tone: toneForDelta(dir, diff) };
  return { text: `${sign}${fmtNum(abs)}`, tone: toneForDelta(dir, diff) };
}

function ttkOf(result: SimResult): number | null {
  const v = result.expected.clearTurns ?? result.expected.ttkTurns;
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

export interface BuildMetricRowsOptions {
  isClear: boolean;
  horizon: number;
}

interface RowDraft {
  key: string;
  label: string;
  group: MetricGroupKey;
  definition: string;
  dir: MetricDir;
  grade: MetricGrade;
  deltaKind: MetricDeltaKind;
  format: MetricFormat;
  raw: (number | null)[];
  text: string[];
  deltaFor?: (index: number, baselineRaw: number | null, valueRaw: number | null) => MetricDelta | null;
}

/**
 * Build all metric rows for the Compare table.
 *
 * Semantics:
 * - Groups: Offense / Defense & survival / Reliability & plan / Ordering & turns.
 * - Bounds rows (Best-case / Worst-case damage) collapse into the expected damage row when every
 *   evaluated build has identical expected/best/worst damage.
 * - Clear-focused scenarios add Raw damage, Overkill, Enemy HP left and Waves cleared.
 * - Coverage is plan quality (`grade: 'quality'`) and never counts toward outcome leads.
 * - Every tied-best index is returned (`bestIndices`), not just the first.
 * - Deltas are computed against column 0 (starting build) for columns i > 0.
 */
export function buildMetricRows(columns: CompareColumn[], opts: BuildMetricRowsOptions): MetricRow[] {
  const cols = Array.isArray(columns) ? columns : [];
  const isClear = !!opts.isClear;
  const horizon = Number.isFinite(opts.horizon) ? Math.max(1, Math.floor(opts.horizon)) : 5;
  const nonClearTurns = horizon + 1;

  const evalCols = cols.filter((c) => !!c.result);
  const boundsCollapsed = evalCols.length > 0 && evalCols.every((c) => {
    const r = c.result!;
    return r.best.totalDamage === r.expected.totalDamage && r.worst.totalDamage === r.expected.totalDamage;
  });
  const anyWaves = evalCols.some((c) => c.result!.expected.waves != null);

  const rawOf = (get: (r: SimResult) => number | null | undefined): (number | null)[] => cols.map((c) => {
    if (!c.result) return null;
    try {
      const v = get(c.result);
      return typeof v === 'number' && Number.isFinite(v) ? v : null;
    } catch {
      return null;
    }
  });
  const textOf = (get: (r: SimResult) => string): string[] => cols.map((c) => {
    if (!c.result) return c.error ? 'Error' : '—';
    try {
      return get(c.result);
    } catch {
      return c.error ? 'Error' : '—';
    }
  });
  const damageRow = (get: (r: SimResult) => number): { raw: (number | null)[]; text: string[] } => ({
    raw: rawOf((r) => get(r)),
    text: textOf((r) => fmtDamage(get(r))),
  });

  const drafts: RowDraft[] = [];
  const push = (d: Omit<RowDraft, 'groupLabel'> & { group: MetricGroupKey }) => drafts.push(d);

  // --- Offense -------------------------------------------------------------
  const expDef = isClear
    ? 'Damage credited toward clearing the encounter in the expected outcome; capped at remaining enemy HP.'
    : 'Expected damage dealt to the training dummy over the full horizon.';
  const expDamage = damageRow((r) => r.expected.totalDamage);
  push({
    key: 'exp',
    label: isClear ? 'Damage to clear' : 'Expected damage',
    group: 'offense',
    definition: boundsCollapsed
      ? `${expDef} Best-case and worst-case damage are identical to expected for every build, so those bounds are collapsed into this row.`
      : expDef,
    dir: 'max',
    grade: 'outcome',
    deltaKind: 'pct',
    format: 'damage',
    ...expDamage,
  });
  if (!boundsCollapsed) {
    push({
      key: 'best',
      label: 'Best-case damage',
      group: 'offense',
      definition: 'Highest-roll outcome (random procs favor the build); capped at remaining enemy HP.',
      dir: 'max',
      grade: 'outcome',
      deltaKind: 'pct',
      format: 'damage',
      ...damageRow((r) => r.best.totalDamage),
    });
    push({
      key: 'worst',
      label: 'Worst-case damage',
      group: 'offense',
      definition: 'Lowest-roll outcome (random procs go against the build); capped at remaining enemy HP.',
      dir: 'max',
      grade: 'outcome',
      deltaKind: 'pct',
      format: 'damage',
      ...damageRow((r) => r.worst.totalDamage),
    });
  }
  if (isClear) {
    push({
      key: 'raw',
      label: 'Raw damage',
      group: 'offense',
      definition: 'Uncapped damage before the clear-scoring remaining-HP cap (raw damage minus overkill equals credited damage).',
      dir: 'max',
      grade: 'outcome',
      deltaKind: 'pct',
      format: 'damage',
      raw: rawOf((r) => r.expected.rawDamage ?? r.expected.totalDamage),
      text: textOf((r) => fmtDamage(r.expected.rawDamage ?? r.expected.totalDamage)),
    });
    push({
      key: 'overkill',
      label: 'Overkill',
      group: 'offense',
      definition: 'Damage beyond the enemy’s remaining HP that did not count toward clear credit (lower is better).',
      dir: 'min',
      grade: 'outcome',
      deltaKind: 'abs',
      format: 'number',
      raw: rawOf((r) => r.expected.overkillDamage ?? 0),
      text: textOf((r) => fmtDamage(r.expected.overkillDamage ?? 0)),
    });
  }
  push({
    key: 'heal',
    label: 'Healing done',
    group: 'offense',
    definition: 'Total effective healing done by the party over the horizon.',
    dir: 'max',
    grade: 'outcome',
    deltaKind: 'pct',
    format: 'damage',
    ...damageRow((r) => r.expected.healingDone),
  });

  // --- Defense & survival ---------------------------------------------------
  push({
    key: 'surv',
    label: 'Team HP left',
    group: 'defense',
    definition: 'Share of the party’s total max HP remaining at the end of the horizon.',
    dir: 'max',
    grade: 'outcome',
    deltaKind: 'pp',
    format: 'percent',
    raw: rawOf((r) => r.expected.teamHpRemainingPct),
    text: textOf((r) => `${fmtNum(r.expected.teamHpRemainingPct)}%`),
  });
  push({
    key: 'taken',
    label: 'Damage taken',
    group: 'defense',
    definition: 'Total damage the party received over the horizon (lower is better).',
    dir: 'min',
    grade: 'outcome',
    deltaKind: 'pct',
    format: 'damage',
    ...damageRow((r) => r.expected.damageTaken),
  });
  push({
    key: 'deaths',
    label: 'Deaths',
    group: 'defense',
    definition: 'Number of allies who died during the horizon (lower is better).',
    dir: 'min',
    grade: 'outcome',
    deltaKind: 'abs',
    format: 'deaths',
    raw: rawOf((r) => r.expected.deaths),
    text: textOf((r) => String(r.expected.deaths)),
  });
  if (isClear) {
    push({
      key: 'enemyHp',
      label: 'Enemy HP left',
      group: 'defense',
      definition: 'Share of the encounter’s total enemy HP still remaining at the end of the horizon (lower is better).',
      dir: 'min',
      grade: 'outcome',
      deltaKind: 'pp',
      format: 'percent',
      raw: rawOf((r) => r.expected.enemyHpRemainingPct),
      text: textOf((r) => `${fmtNum(r.expected.enemyHpRemainingPct)}%`),
    });
  }

  // --- Reliability & plan ---------------------------------------------------
  push({
    key: 'cons',
    label: 'Consistency (floor / expected)',
    group: 'reliability',
    definition: 'Worst-case damage as a percentage of expected damage; higher means less variance.',
    dir: 'max',
    grade: 'outcome',
    deltaKind: 'pp',
    format: 'percent',
    raw: rawOf((r) => Math.round((r.worst.totalDamage / Math.max(1, r.expected.totalDamage)) * 100)),
    text: textOf((r) => `${Math.round((r.worst.totalDamage / Math.max(1, r.expected.totalDamage)) * 100)}%`),
  });
  push({
    key: 'cov',
    label: 'Modeled coverage',
    group: 'reliability',
    definition: 'Share of active build effects with at least one modeled rule. This is plan quality, not an outcome — it never counts toward leads.',
    dir: 'max',
    grade: 'quality',
    deltaKind: 'pp',
    format: 'percent',
    raw: rawOf((r) => r.coverage.pct),
    text: textOf((r) => `${r.coverage.pct}%`),
  });

  // --- Ordering & turns -----------------------------------------------------
  const ttkValues: (number | null)[] = cols.map((c) => (c.result ? ttkOf(c.result) : null));
  const ttkRaw = cols.map((c, i) => (c.result ? (ttkValues[i] != null ? ttkValues[i] : nonClearTurns) : null));
  push({
    key: 'ttk',
    label: isClear ? 'Turns to clear' : 'Turns to kill',
    group: 'ordering',
    definition: isClear
      ? 'Turns until every wave is cleared. Builds that do not clear within the horizon rank below any clear.'
      : 'First turn the dummy’s HP reaches zero (lower is better). Builds that do not kill within the horizon rank below any kill.',
    dir: 'min',
    grade: 'outcome',
    deltaKind: 'turnsSaved',
    format: 'turns',
    raw: ttkRaw,
    text: cols.map((c, i) => {
      if (!c.result) return c.error ? 'Error' : '—';
      return ttkValues[i] != null ? `${ttkValues[i]} turn${ttkValues[i] === 1 ? '' : 's'}` : `>${horizon}`;
    }),
    deltaFor: (i, _baselineRaw, _valueRaw) => {
      const base = ttkValues[0];
      const cur = ttkValues[i];
      if (!cols[0]?.result || !cols[i]?.result) return null;
      if (base == null && cur == null) return { text: '±0 turns', tone: 'same' };
      if (base == null && cur != null) return { text: `clears in ${cur} turn${cur === 1 ? '' : 's'}`, tone: 'better' };
      if (base != null && cur == null) return { text: `not cleared in ${horizon}`, tone: 'worse' };
      return formatDelta('turnsSaved', 'min', base, cur, 'turns');
    },
  });
  if (isClear && anyWaves) {
    push({
      key: 'waves',
      label: 'Waves cleared',
      group: 'ordering',
      definition: 'Waves cleared out of the total waves in the encounter.',
      dir: 'max',
      grade: 'outcome',
      deltaKind: 'abs',
      format: 'waves',
      raw: rawOf((r) => (r.expected.waves != null ? r.expected.wavesCleared ?? 0 : null)),
      text: textOf((r) => (r.expected.waves != null ? `${r.expected.wavesCleared ?? 0}/${r.expected.waves}` : '—')),
    });
  }
  push({
    key: 'speed',
    label: 'Average party Speed',
    group: 'ordering',
    definition: 'Mean final Speed across all party combatants (drives turn order).',
    dir: 'max',
    grade: 'outcome',
    deltaKind: 'pct',
    format: 'number',
    raw: rawOf((r) => Math.round(avgSpeed(r))),
    text: textOf((r) => fmtNum(Math.round(avgSpeed(r)))),
  });
  push({
    key: 'first',
    label: 'Acts first',
    group: 'ordering',
    definition: 'Ally acting first in the expected turn order (information only — not scored).',
    dir: 'none',
    grade: 'info',
    deltaKind: 'none',
    format: 'text',
    raw: cols.map(() => null),
    text: textOf((r) => r.expected.firstActor ?? '—'),
  });

  return drafts.map((draft) => {
    const raw = draft.raw;
    // Only outcome metrics can be "best": coverage is plan quality and info rows are neutral.
    const bestIndices = draft.grade !== 'outcome' || draft.dir === 'none' ? [] : bestIndicesFor(raw, draft.dir);
    const finiteCount = raw.filter((v) => typeof v === 'number' && Number.isFinite(v)).length;
    const cells: MetricCell[] = cols.map((_, i) => {
      const value = raw[i] ?? null;
      let delta: MetricDelta | null = null;
      if (i > 0 && draft.deltaKind !== 'none' && draft.dir !== 'none') {
        delta = draft.deltaFor
          ? draft.deltaFor(i, raw[0] ?? null, value)
          : formatDelta(draft.deltaKind, draft.dir, raw[0] ?? null, value, draft.format);
      }
      return { raw: value, text: draft.text[i] ?? '—', delta };
    });
    return {
      key: draft.key,
      label: draft.label,
      group: draft.group,
      groupLabel: METRIC_GROUP_LABELS[draft.group],
      definition: draft.definition,
      dir: draft.dir,
      grade: draft.grade,
      deltaKind: draft.deltaKind,
      format: draft.format,
      cells,
      bestIndices,
      isTie: bestIndices.length > 1,
      comparable: draft.dir !== 'none' && finiteCount >= 2,
      countsTowardLeads: draft.grade === 'outcome' && draft.dir !== 'none',
    };
  });
}

function avgSpeed(result: SimResult): number {
  const allies = result.expected.combatants.filter((c) => c.side === 'ally');
  if (allies.length === 0) return 0;
  return allies.reduce((sum, c) => sum + c.final.speed, 0) / allies.length;
}

export interface MetricGroup {
  key: MetricGroupKey;
  label: string;
  rows: MetricRow[];
}

/** Group rows in canonical group order, omitting empty groups. */
export function groupMetricRows(rows: MetricRow[]): MetricGroup[] {
  const out: MetricGroup[] = [];
  for (const key of METRIC_GROUP_ORDER) {
    const groupRows = rows.filter((row) => row.group === key);
    if (groupRows.length === 0) continue;
    out.push({ key, label: METRIC_GROUP_LABELS[key], rows: groupRows });
  }
  return out;
}

/**
 * Count Leads / Ties / N/A across outcome metrics only (coverage and info rows excluded).
 * A metric with a shared best value counts as a tie for every tied column and no lead.
 */
export function summarizeLeads(rows: MetricRow[], columnCount: number): LeadSummary {
  const count = Math.max(0, Math.floor(columnCount) || 0);
  const leads = Array.from({ length: count }, () => 0);
  const ties = Array.from({ length: count }, () => 0);
  let na = 0;
  let comparable = 0;
  let tiedMetrics = 0;
  let totalOutcome = 0;
  for (const row of rows) {
    if (!row.countsTowardLeads) continue;
    totalOutcome += 1;
    if (!row.comparable || row.bestIndices.length === 0) {
      na += 1;
      continue;
    }
    comparable += 1;
    if (row.bestIndices.length > 1) {
      tiedMetrics += 1;
      for (const i of row.bestIndices) if (i >= 0 && i < count) ties[i] += 1;
    } else {
      const i = row.bestIndices[0];
      if (i >= 0 && i < count) leads[i] += 1;
    }
  }
  return { leads, ties, na, comparable, tiedMetrics, totalOutcome };
}

/** Header sub-label per column: e.g. `2 leads · 1 tie · 1 N/A`. */
export function columnLeadLabel(summary: LeadSummary, index: number): string {
  const lead = summary.leads[index] ?? 0;
  const tie = summary.ties[index] ?? 0;
  return `${lead} lead${lead === 1 ? '' : 's'} · ${tie} tie${tie === 1 ? '' : 's'} · ${summary.na} N/A`;
}

/** Overall leader sentence. Never uses the ambiguous word "wins". */
export function leadSummaryText(summary: LeadSummary, names: string[]): string {
  const count = summary.leads.length;
  if (count < 2 || names.length < 2) return '';
  const tieNote = `${summary.tiedMetrics} tied, ${summary.na} N/A`;
  if (summary.totalOutcome === 0) return 'No outcome metrics with two evaluated builds yet.';
  if (summary.comparable === 0) return `No comparable outcome metrics (${summary.na} N/A).`;
  const maxLeads = Math.max(...summary.leads);
  if (maxLeads <= 0) return `No unique leads across ${summary.totalOutcome} outcome metrics (${tieNote}).`;
  const leaders = summary.leads.map((n, i) => (n === maxLeads ? i : -1)).filter((i) => i >= 0);
  const leaderNames = leaders.map((i) => names[i] ?? `Build ${i + 1}`);
  if (leaders.length === 1) {
    return `${leaderNames[0]} leads ${maxLeads} of ${summary.totalOutcome} outcome metrics (${tieNote}).`;
  }
  return `Tied on leads at ${maxLeads} of ${summary.totalOutcome} outcome metrics: ${leaderNames.join(', ')} (${tieNote}).`;
}

// ---------------------------------------------------------------------------
// Coverage helpers
// ---------------------------------------------------------------------------

export interface CoverageInfo {
  pct: number;
  modeled: number;
  total: number;
  unmodeled: string[];
  unmodeledCount: number;
}

export function coverageInfoFromSummary(coverage: CoverageSummary | null | undefined): CoverageInfo | null {
  if (!coverage) return null;
  const pct = typeof coverage.pct === 'number' && Number.isFinite(coverage.pct) ? coverage.pct : 0;
  const modeled = typeof coverage.modeled === 'number' && Number.isFinite(coverage.modeled) ? coverage.modeled : 0;
  const total = typeof coverage.total === 'number' && Number.isFinite(coverage.total) ? coverage.total : 0;
  const fromEntries = Array.isArray(coverage.entries)
    ? coverage.entries.filter((e) => e && !e.modeled).map((e) => e.name).filter((n): n is string => typeof n === 'string' && !!n)
    : [];
  const ignored = Array.isArray(coverage.ignored) ? coverage.ignored.filter((n): n is string => typeof n === 'string' && !!n) : [];
  const unmodeled = ignored.length > 0 ? ignored : fromEntries;
  const unmodeledCount = unmodeled.length;
  return { pct, modeled, total, unmodeled, unmodeledCount };
}

/** e.g. `64% modeled (12/18) · 6 unmodeled: Foo, Bar, Baz +3 more`. */
export function coverageSummaryText(info: CoverageInfo | null): string {
  if (!info) return 'Not available';
  if (info.total === 0) return 'No active effects (0/0 modeled)';
  const base = `${info.pct}% modeled (${info.modeled}/${info.total})`;
  if (info.unmodeledCount === 0) return `${base} · 0 unmodeled`;
  const names = info.unmodeled.slice(0, 3).join(', ');
  const more = info.unmodeledCount > 3 ? ` +${info.unmodeledCount - 3} more` : '';
  return `${base} · ${info.unmodeledCount} unmodeled${names ? `: ${names}${more}` : ''}`;
}

export interface CoverageCautionValue {
  name: string;
  pct: number | null;
  modeled: number | null;
  total: number | null;
  unmodeledCount: number;
  unmodeled: string[];
  unmodeledSample: string;
}

export interface CoverageCautionResult {
  show: boolean;
  differs: boolean;
  low: boolean;
  text: string;
  values: CoverageCautionValue[];
}

export const COVERAGE_LOW_THRESHOLD = 70;

/**
 * Coverage caution conditions:
 * - `differs`: two known coverage values differ by at least 1 percentage point
 * - `low`: every known coverage value is below 70% (uniformly low plan coverage)
 * Either condition shows the caution. Values always list modeled/total + unmodeled names.
 */
export function coverageCaution(
  items: { name: string; coverage: CoverageSummary | null | undefined }[],
): CoverageCautionResult {
  const values: CoverageCautionValue[] = (items ?? []).map((item) => {
    const info = coverageInfoFromSummary(item.coverage);
    return {
      name: item.name,
      pct: info ? info.pct : null,
      modeled: info ? info.modeled : null,
      total: info ? info.total : null,
      unmodeledCount: info ? info.unmodeledCount : 0,
      unmodeled: info ? info.unmodeled : [],
      unmodeledSample: info ? info.unmodeled.slice(0, 3).join(', ') : '',
    };
  });
  const known = values.filter((v) => v.pct != null) as (CoverageCautionValue & { pct: number })[];
  const differs = known.length >= 2 && Math.max(...known.map((v) => v.pct)) - Math.min(...known.map((v) => v.pct)) >= 1;
  const low = known.length > 0 && known.every((v) => v.pct < COVERAGE_LOW_THRESHOLD);
  let text = '';
  if (differs && low) {
    text = `Coverage differs between these builds and is low overall (every build is under ${COVERAGE_LOW_THRESHOLD}% modeled). Raw damage and healing totals may not be like-for-like when modeled coverage differs.`;
  } else if (differs) {
    text = 'Coverage differs between these builds. Raw damage and healing totals may not be like-for-like when modeled coverage differs.';
  } else if (low) {
    text = `Modeled coverage is low for every compared build (under ${COVERAGE_LOW_THRESHOLD}%). Damage, healing and survival comparisons are partial — unmodeled effects are not simulated.`;
  }
  return { show: differs || low, differs, low, text, values };
}

// ---------------------------------------------------------------------------
// Loadout / team diff helpers
// ---------------------------------------------------------------------------

export interface LoadoutDiffRow {
  key: string;
  label: string;
  base: string;
  target: string;
  changed: boolean;
}

export interface LoadoutDiffSection {
  key: string;
  label: string;
  rows: LoadoutDiffRow[];
  changedCount: number;
}

export interface LoadoutDiff {
  sections: LoadoutDiffSection[];
  changedCount: number;
}

export interface LoadoutDiffContext {
  data: AppData;
  index: DataIndexes;
}

const NONE = '—';

function cleanText(value: string | null | undefined): string {
  const text = typeof value === 'string' ? value.trim() : '';
  return text || NONE;
}

function lookupName(map: Map<string, { name?: string; family?: string }> | undefined, id: string | null | undefined, fallback = NONE): string {
  if (!id) return fallback;
  const hit = map?.get(id);
  return hit?.name || hit?.family || id;
}

function slotCreatureName(slot: PartySlot | undefined, index: DataIndexes): string {
  if (!slot?.creatureId) return NONE;
  const primary = lookupName(index.creatureById, slot.creatureId, slot.creatureId);
  if (!slot.fusionId) return primary;
  return `${primary} + ${lookupName(index.creatureById, slot.fusionId, slot.fusionId)}`;
}

export function formatArtifactText(slot: PartySlot | undefined, index: DataIndexes): string {
  const art = slot?.artifact;
  if (!art) return NONE;
  const hasMods = [...(art.statSlots ?? []), ...(art.trickSlots ?? [])].some(Boolean);
  const hasAnything = !!art.typeId || hasMods || !!art.spellSlotId || art.extraUpgrade || (art.tier ?? 1) > 1;
  if (!hasAnything) return NONE;
  const bits: string[] = [art.typeId ? lookupName(index.artifactTypeById, art.typeId, art.typeId) : 'No artifact type'];
  bits.push(`T${art.tier ?? 1}${art.extraUpgrade ? ' + extra upgrade' : ''}`);
  const mods: string[] = [];
  for (const id of [...(art.statSlots ?? []), ...(art.trickSlots ?? [])]) {
    if (id) mods.push(lookupName(index.artModById, id, id));
  }
  if (mods.length > 0) bits.push(`mods: ${mods.join(', ')}`);
  if (art.spellSlotId) bits.push(`artifact spell: ${lookupName(index.spellById, art.spellSlotId, art.spellSlotId)}`);
  return bits.join(' · ');
}

export function formatGemsText(slot: PartySlot | undefined, index: DataIndexes): string {
  const gems = (slot?.gems ?? []).filter((gem) => gem && gem.spellId);
  if (gems.length === 0) return NONE;
  return gems.map((gem) => {
    const name = lookupName(index.spellById, gem.spellId, gem.spellId ?? '');
    const props = (gem.propertyIds ?? [])
      .map((pid) => (pid ? lookupName(index.gemPropById, pid, pid) : ''))
      .filter(Boolean);
    return `${name} T${gem.tier ?? 1}${props.length > 0 ? ` [${props.join(', ')}]` : ''}`;
  }).join('; ');
}

export function formatNetherText(slot: PartySlot | undefined, index: DataIndexes): string {
  const nether = slot?.nether;
  if (!nether?.enabled) return NONE;
  const bits: string[] = [`rarity ${nether.rarity ?? 0}`];
  const traits = (nether.traitIds ?? []).filter((id): id is string => !!id).map((id) => lookupName(index.traitById, id, id));
  if (traits.length > 0) bits.push(`traits: ${traits.join(', ')}`);
  const spells = (nether.spellIds ?? []).filter((id): id is string => !!id).map((id) => lookupName(index.spellById, id, id));
  if (spells.length > 0) bits.push(`spells: ${spells.join(', ')}`);
  if (nether.extraGemSlots) bits.push(`extra gem slots ${nether.extraGemSlots}`);
  if (nether.note?.trim()) bits.push(`note: ${nether.note.trim()}`);
  return bits.join(' · ');
}

export function formatRelicTextForSlot(build: Build | null | undefined, slotIndex: number, index: DataIndexes): string {
  const relics = (build?.relics ?? []).filter((r) => r && r.relicId && (r.bearer === slotIndex || r.bearer == null));
  if (relics.length === 0) return NONE;
  return relics.map((r) => `${lookupName(index.relicById, r.relicId, r.relicId ?? '')} · rank ${r.rank ?? 1}`).join('; ');
}

function slotRowValues(build: Build, slotIndex: number, index: DataIndexes): { key: string; label: string; value: string }[] {
  const slot = (build.party ?? [])[slotIndex];
  return [
    { key: 'creature', label: 'Creature', value: slotCreatureName(slot, index) },
    { key: 'fusion', label: 'Fusion', value: slot?.fusionId ? lookupName(index.creatureById, slot.fusionId, slot.fusionId) : NONE },
    { key: 'artifactTrait', label: 'Artifact trait', value: slot?.artifactTraitId ? lookupName(index.traitById, slot.artifactTraitId, slot.artifactTraitId) : NONE },
    { key: 'artifact', label: 'Artifact', value: formatArtifactText(slot, index) },
    { key: 'gems', label: 'Spell Gems', value: formatGemsText(slot, index) },
    { key: 'nether', label: 'Nether stone', value: formatNetherText(slot, index) },
    { key: 'relic', label: 'Relic', value: formatRelicTextForSlot(build, slotIndex, index) },
    { key: 'notes', label: 'Slot commentary', value: cleanText(slot?.notes) },
  ];
}

/**
 * Ranked perks for a build in author pick order (`1. Name +rank; 2. …`).
 * Active-spec perks follow normalized per-application order; any other ranked entries
 * (e.g. saves with a missing specialization or legacy ranks) append in stored pick order,
 * then by perk name so report diffs stay deterministic.
 */
export function orderedPerkLines(build: Build, data: AppData, index: DataIndexes): string[] {
  const selected = selectedPerksInOrder(build, data);
  const seen = new Set(selected.map((entry) => entry.perk.id));
  const lines = selected.map((entry) => `${entry.perk.name} +${entry.rank}`);
  const storedOrder = new Map((Array.isArray(build.perkOrder) ? build.perkOrder : []).map((id, i) => [id, i]));
  const extras = Object.entries(build.perkRanks ?? {})
    .filter(([id, rank]) => typeof rank === 'number' && rank > 0 && !seen.has(id))
    .sort((a, b) => {
      const ai = storedOrder.get(a[0]);
      const bi = storedOrder.get(b[0]);
      if (ai != null || bi != null) return (ai ?? Number.POSITIVE_INFINITY) - (bi ?? Number.POSITIVE_INFINITY);
      return lookupName(index.perkById, a[0], a[0]).localeCompare(lookupName(index.perkById, b[0], b[0]));
    });
  for (const [id, rank] of extras) {
    lines.push(`${lookupName(index.perkById, id, id)} +${rank}`);
  }
  return lines.map((line, i) => `${i + 1}. ${line}`);
}

/** Team & plan rows for a single build (spec, ascension, anointments, perks, cards, guilds, notes). */
export function teamRowsForBuild(build: Build, index: DataIndexes, data: AppData): { key: string; label: string; value: string }[] {
  const anointments = (build.anointments ?? [])
    .filter((id): id is string => typeof id === 'string' && !!id)
    .map((id) => lookupName(index.perkById, id, id))
    .sort((a, b) => a.localeCompare(b));
  const perks = orderedPerkLines(build, data, index);
  const cards = Object.entries(build.cardTargets ?? {})
    .filter(([, tier]) => typeof tier === 'number' && tier > 0)
    .map(([id, tier]) => `${lookupName(index.cardById, id, id)} tier ${tier}`)
    .sort((a, b) => a.localeCompare(b));
  const guildName = (id: string) => data?.reference?.guilds?.find((guild) => guild.id === id)?.name || id;
  const guilds = Object.entries(build.guildTargets ?? {})
    .filter(([, rank]) => typeof rank === 'number' && rank > 0)
    .map(([id, rank]) => `${guildName(id)} rank ${rank}`)
    .sort((a, b) => a.localeCompare(b));
  return [
    { key: 'specialization', label: 'Specialization', value: build.specializationId ? lookupName(index.specById, build.specializationId, build.specializationId) : 'Any specialization' },
    { key: 'ascension', label: 'Ascension mode', value: build.ascensionAllSpecs ? 'All specs ascended' : 'Standard' },
    { key: 'anointments', label: 'Anointments', value: anointments.length ? anointments.join(', ') : NONE },
    { key: 'perkRanks', label: 'Perk ranks', value: perks.length ? perks.join('; ') : NONE },
    { key: 'cardTargets', label: 'Card targets', value: cards.length ? cards.join('; ') : NONE },
    { key: 'guildTargets', label: 'Guild targets', value: guilds.length ? guilds.join('; ') : NONE },
    { key: 'notes', label: 'Build notes', value: cleanText(build.notes) },
  ];
}

function makeDiffRows(
  baseRows: { key: string; label: string; value: string }[] | null,
  targetRows: { key: string; label: string; value: string }[],
): LoadoutDiffRow[] {
  return targetRows.map((row) => {
    const baseRow = baseRows?.find((item) => item.key === row.key);
    const baseValue = baseRow ? baseRow.value : NONE;
    return {
      key: row.key,
      label: row.label,
      base: baseValue,
      target: row.value,
      changed: !!baseRows && baseValue !== row.value,
    };
  });
}

/**
 * Section-by-section loadout/team diff between the starting build (`base`) and a target build.
 * Includes specialization/ascension, all six slots (artifact, gems, nether, relic, notes) and
 * Team & plan rows (Anointments, Perk ranks, Card targets, Guild targets, Build notes).
 * With `base === null` every row is unchanged (`changed: false`) and base values are `—`.
 */
export function diffBuilds(base: Build | null | undefined, target: Build, ctx: LoadoutDiffContext): LoadoutDiff {
  const { index, data } = ctx;
  const sections: LoadoutDiffSection[] = [];
  const targetTeam = teamRowsForBuild(target, index, data);
  const baseTeam = base ? teamRowsForBuild(base, index, data) : null;
  const teamRows = makeDiffRows(baseTeam, targetTeam);
  sections.push({
    key: 'team',
    label: 'Team & plan',
    rows: teamRows,
    changedCount: teamRows.filter((r) => r.changed).length,
  });
  for (let si = 0; si < 6; si += 1) {
    const targetRows = slotRowValues(target, si, index);
    const baseRows = base ? slotRowValues(base, si, index) : null;
    const rows = makeDiffRows(baseRows, targetRows);
    const targetSlot = (target.party ?? [])[si];
    sections.push({
      key: `slot-${si}`,
      label: `Slot ${si + 1}${targetSlot?.creatureId ? ` · ${lookupName(index.creatureById, targetSlot.creatureId, targetSlot.creatureId)}` : ''}`,
      rows,
      changedCount: rows.filter((r) => r.changed).length,
    });
  }
  return { sections, changedCount: sections.reduce((sum, section) => sum + section.changedCount, 0) };
}

/** Human-readable changed lines for reports, e.g. `Team & plan · Anointments: — → Perk`. */
export function diffChangedLines(diff: LoadoutDiff | null | undefined): string[] {
  if (!diff) return [];
  const lines: string[] = [];
  for (const section of diff.sections) {
    for (const row of section.rows) {
      if (!row.changed) continue;
      lines.push(`${section.key === 'team' ? section.label : section.label} · ${row.label}: ${row.base === NONE ? '—' : row.base} → ${row.target === NONE ? '—' : row.target}`);
    }
  }
  return lines;
}

export function missingPlanItems(build: Build | null | undefined, _index?: DataIndexes): string[] {
  if (!build) return [];
  const out: string[] = [];
  const filledSlots = (build.party ?? []).filter((slot) => slot && slot.creatureId);
  if (filledSlots.length === 0) return ['Party creatures'];
  if (filledSlots.some((slot) => !slot.artifact?.typeId)) out.push('Artifact type');
  if (filledSlots.some((slot) => !(slot.gems ?? []).some((gem) => gem && gem.spellId))) out.push('Spell Gems');
  if (!(build.relics ?? []).some((relic) => relic && relic.relicId)) out.push('Relics');
  if (!(build.anointments ?? []).some(Boolean)) out.push('Anointments');
  if (!Object.values(build.perkRanks ?? {}).some((rank) => typeof rank === 'number' && rank > 0)) out.push('Perk ranks');
  if (!Object.values(build.cardTargets ?? {}).some((tier) => typeof tier === 'number' && tier > 0)) out.push('Card targets');
  if (!Object.values(build.guildTargets ?? {}).some((rank) => typeof rank === 'number' && rank > 0)) out.push('Guild targets');
  return out;
}

// ---------------------------------------------------------------------------
// Damage by source union
// ---------------------------------------------------------------------------

export interface SourceCell {
  amount: number;
  pct: number;
}

export interface SourceComparisonRow {
  source: string;
  /** Contribution kind(s), e.g. `attack`, `spell`, `trait` (joined with ` + ` if mixed). */
  kind: string;
  cells: (SourceCell | null)[];
  /** Total amount across all columns. */
  total: number;
  max: number;
}

export interface SourceComparison {
  rows: SourceComparisonRow[];
  /** Sum of credited breakdown damage per column. */
  totals: number[];
}

/**
 * Union of all per-build damage sources with cells aligned to columns, kind labels and totals.
 * Rows sort by total amount (desc), then max (desc), then source name. Missing sources are `null`.
 */
export function buildSourceComparison(breakdowns: (ContributionRow[] | null | undefined)[]): SourceComparison {
  const lists = Array.isArray(breakdowns) ? breakdowns : [];
  const columnCount = lists.length;
  const totals = lists.map((rows) => (Array.isArray(rows) ? rows.reduce((sum, row) => sum + (typeof row?.amount === 'number' && Number.isFinite(row.amount) ? row.amount : 0), 0) : 0));
  const bySource = new Map<string, { source: string; kinds: string[]; cells: (SourceCell | null)[] }>();
  lists.forEach((rows, ci) => {
    if (!Array.isArray(rows)) return;
    for (const row of rows) {
      if (!row || typeof row.source !== 'string' || !row.source) continue;
      const amount = typeof row.amount === 'number' && Number.isFinite(row.amount) ? row.amount : 0;
      const pct = typeof row.pct === 'number' && Number.isFinite(row.pct) ? row.pct : 0;
      let entry = bySource.get(row.source);
      if (!entry) {
        entry = { source: row.source, kinds: [], cells: Array.from({ length: columnCount }, () => null) };
        bySource.set(row.source, entry);
      }
      const kind = typeof row.kind === 'string' ? row.kind : '';
      if (kind && !entry.kinds.includes(kind)) entry.kinds.push(kind);
      const prev = entry.cells[ci];
      entry.cells[ci] = prev ? { amount: prev.amount + amount, pct: prev.pct + pct } : { amount, pct };
    }
  });
  const rows: SourceComparisonRow[] = [...bySource.values()].map((entry) => {
    const cells = entry.cells;
    const amounts = cells.map((cell) => (cell ? cell.amount : 0));
    return {
      source: entry.source,
      kind: entry.kinds.length > 0 ? entry.kinds.join(' + ') : 'other',
      cells,
      total: amounts.reduce((sum, n) => sum + n, 0),
      max: amounts.length > 0 ? Math.max(...amounts) : 0,
    };
  });
  rows.sort((a, b) => b.total - a.total || b.max - a.max || a.source.localeCompare(b.source));
  return { rows, totals };
}

/** Human kind label for a ContributionRow kind token. */
export function sourceKindLabel(kind: string): string {
  if (!kind) return 'Other';
  return kind
    .split(' + ')
    .map((part) => part ? part.charAt(0).toUpperCase() + part.slice(1) : part)
    .join(' + ');
}

export { NONE as EMPTY_DIFF_VALUE };

// ---------------------------------------------------------------------------
// Reports (Markdown + CSV)
// ---------------------------------------------------------------------------

export interface CompareReportColumn {
  name: string;
  kind?: string;
  subtitle?: string;
  error?: string | null;
  empty?: boolean;
}

export interface CompareReportCoverageRow {
  name: string;
  pct: number | null;
  modeled: number | null;
  total: number | null;
  unmodeled: string[];
}

export interface CompareReportInput {
  title?: string;
  generatedAt?: string;
  snapshot?: string;
  scenario: string;
  scenarioDetail?: string;
  settingsSummary?: string;
  columns: CompareReportColumn[];
  metricRows: MetricRow[];
  leadSummary?: LeadSummary;
  leadText?: string;
  coverage?: CompareReportCoverageRow[];
  coverageCaution?: string;
  sources?: SourceComparison;
  /** Team & plan rows for each column (label + one value per column). */
  teamRows?: { label: string; values: string[] }[];
  /** Changed lines vs starting build (already prefixed with build name) for the report. */
  diffLines?: string[];
  notes?: string[];
  includeDeltas?: boolean;
  /** Multi-scenario Compare report fields; when present, builders emit the scenario report. */
  scenarios?: CompareScenarioReportScenario[];
  overview?: CompareScenarioReportOverview;
}

function reportCellText(row: MetricRow, index: number, includeDeltas: boolean): string {
  const cell = row.cells[index];
  let text = cell?.text ?? '—';
  if (row.bestIndices.includes(index)) text += row.isTie ? ' [tied best]' : ' [best]';
  if (includeDeltas && index > 0 && cell?.delta) text += ` (${cell.delta.text})`;
  return text;
}

function mdCell(value: string): string {
  return String(value ?? '').replace(/\r?\n/g, ' ').replace(/\|/g, '\\|');
}

function mdRow(cells: string[]): string {
  return `| ${cells.map(mdCell).join(' | ')} |`;
}

function csvCell(value: string): string {
  const text = String(value ?? '');
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function csvLine(cells: string[]): string {
  return cells.map(csvCell).join(',');
}

/** Build the plain-text / Markdown compare report (complete on-screen content). */
export function buildCompareMarkdown(report: CompareReportInput): string {
  if (Array.isArray(report.scenarios) && report.scenarios.length > 0) {
    return buildCompareScenarioMarkdown(report as unknown as CompareScenarioReportInput);
  }
  const lines: string[] = [];
  const title = report.title || 'Compare report';
  lines.push(`# Siralim Atlas — ${title}`);
  const metaBits: string[] = [];
  if (report.generatedAt) metaBits.push(`Generated ${report.generatedAt}`);
  if (report.snapshot) metaBits.push(`Data snapshot ${report.snapshot}`);
  if (metaBits.length > 0) lines.push(`_${metaBits.join(' · ')}_`);
  lines.push('');
  lines.push(`**Scenario:** ${report.scenario}${report.scenarioDetail ? ` — ${report.scenarioDetail}` : ''}`);
  if (report.settingsSummary) lines.push(`**Settings:** ${report.settingsSummary}`);
  if (report.columns.length > 0) {
    lines.push(`**Builds:** ${report.columns.map((c) => `${c.name}${c.kind ? ` (${c.kind})` : ''}`).join(' · ')}`);
  }
  if (report.coverageCaution) lines.push(`**Coverage caution:** ${report.coverageCaution}`);
  lines.push('');

  if (report.leadSummary && report.columns.length >= 2) {
    lines.push('## Leader summary');
    const summary = report.leadSummary;
    if (report.leadText) lines.push(report.leadText);
    lines.push('');
    lines.push(mdRow(['Build', 'Leads', 'Ties', 'N/A']));
    lines.push(mdRow(['---', '---:', '---:', '---:']));
    report.columns.forEach((col, i) => {
      lines.push(mdRow([col.name, String(summary.leads[i] ?? 0), String(summary.ties[i] ?? 0), String(summary.na)]));
    });
    lines.push('');
    lines.push('Leads count only outcome metrics with at least two evaluated builds; coverage (plan quality) and neutral info rows never count toward leads. Tied best values count as ties.');
    lines.push('');
  }

  lines.push('## Metrics');
  if (report.metricRows.length === 0) {
    lines.push('No metrics available.');
  } else {
    lines.push(mdRow(['Metric', ...report.columns.map((c) => c.name)]));
    lines.push(mdRow(['---', ...report.columns.map(() => '---')]));
    let lastGroup = '';
    for (const row of report.metricRows) {
      if (row.groupLabel !== lastGroup) {
        lastGroup = row.groupLabel;
        lines.push(mdRow([`**${lastGroup}**`, ...report.columns.map(() => '')]));
      }
      lines.push(mdRow([row.label, ...report.columns.map((_, i) => reportCellText(row, i, report.includeDeltas !== false))]));
    }
  }
  lines.push('');

  if (report.sources && report.sources.rows.length > 0) {
    lines.push('## Damage by source');
    lines.push(mdRow(['Source', 'Kind', ...report.columns.map((c) => c.name)]));
    lines.push(mdRow(['---', '---', ...report.columns.map(() => '---')]));
    for (const row of report.sources.rows) {
      lines.push(mdRow([
        row.source,
        sourceKindLabel(row.kind),
        ...report.columns.map((_, i) => {
          const cell = row.cells[i];
          return cell ? `${fmtDamage(cell.amount)} · ${cell.pct}%` : '—';
        }),
      ]));
    }
    lines.push(mdRow(['Total', '', ...report.columns.map((_, i) => fmtDamage(report.sources?.totals[i] ?? 0))]));
    lines.push('');
  }

  if (report.coverage && report.coverage.length > 0) {
    lines.push('## Coverage');
    for (const row of report.coverage) {
      const base = row.pct != null
        ? `${row.pct}% modeled (${row.modeled ?? 0}/${row.total ?? 0})`
        : 'Not available';
      const gaps = row.unmodeled.length > 0 ? ` — unmodeled: ${row.unmodeled.join(', ')}` : '';
      lines.push(`- **${row.name}**: ${base}${gaps}`);
    }
    lines.push('');
  }

  if (report.teamRows && report.teamRows.length > 0) {
    lines.push('## Team & plan');
    lines.push(mdRow(['Field', ...report.columns.map((c) => c.name)]));
    lines.push(mdRow(['---', ...report.columns.map(() => '---')]));
    for (const row of report.teamRows) {
      lines.push(mdRow([row.label, ...report.columns.map((_, i) => row.values[i] ?? '—')]));
    }
    lines.push('');
  }

  if (report.diffLines && report.diffLines.length > 0) {
    lines.push('## Differences vs starting build');
    for (const line of report.diffLines) lines.push(`- ${line}`);
    lines.push('');
  }

  if (report.notes && report.notes.length > 0) {
    lines.push('## Notes');
    for (const note of report.notes) lines.push(`- ${note}`);
    lines.push('');
  }
  return `${lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`;
}

/** Build an RFC-4180 CSV report (sections/metrics as rows; one column per build). */
export function buildCompareCsv(report: CompareReportInput): string {
  if (Array.isArray(report.scenarios) && report.scenarios.length > 0) {
    return buildCompareScenarioCsv(report as unknown as CompareScenarioReportInput);
  }
  const lines: string[] = [];
  const names = report.columns.map((c) => c.name);
  lines.push(csvLine(['Section', 'Metric', ...names]));
  for (const row of report.metricRows) {
    lines.push(csvLine([
      row.groupLabel,
      row.label,
      ...report.columns.map((_, i) => reportCellText(row, i, report.includeDeltas !== false)),
    ]));
  }
  if (report.sources && report.sources.rows.length > 0) {
    for (const row of report.sources.rows) {
      lines.push(csvLine([
        'Damage by source',
        `${row.source} (${sourceKindLabel(row.kind)})`,
        ...report.columns.map((_, i) => {
          const cell = row.cells[i];
          return cell ? `${fmtDamage(cell.amount)} (${cell.pct}%)` : '—';
        }),
      ]));
    }
    lines.push(csvLine(['Damage by source', 'Total', ...report.columns.map((_, i) => fmtDamage(report.sources?.totals[i] ?? 0))]));
  }
  if (report.coverage && report.coverage.length > 0) {
    lines.push(csvLine(['Coverage', 'Modeled coverage %', ...report.coverage.map((c) => (c.pct != null ? `${c.pct}%` : '—'))]));
    lines.push(csvLine(['Coverage', 'Modeled / total effects', ...report.coverage.map((c) => (c.total != null ? `${c.modeled ?? 0}/${c.total}` : '—'))]));
    lines.push(csvLine(['Coverage', 'Unmodeled effects', ...report.coverage.map((c) => (c.unmodeled.length ? c.unmodeled.join('; ') : '—'))]));
  }
  if (report.teamRows && report.teamRows.length > 0) {
    for (const row of report.teamRows) {
      lines.push(csvLine(['Team & plan', row.label, ...report.columns.map((_, i) => row.values[i] ?? '—')]));
    }
  }
  if (report.diffLines && report.diffLines.length > 0) {
    for (const line of report.diffLines) lines.push(csvLine(['Differences vs starting build', line, ...report.columns.map(() => '')]));
  }
  return `${lines.join('\r\n')}\r\n`;
}

import type { Build } from '../../../lib/types';
import type { SimOptions } from '../../../lib/sim/types';
import type {
  CompareMetricView,
  CompareOutcomeCell,
  CompareOverview,
  CompareScenarioOutcome,
} from '../../../lib/sim/compareEvaluate';
import { MECHANISM_FIELDS, compareEvalCacheKey } from '../../../lib/sim/compareEvaluate';
import type {
  CompareMetricProfile,
  CompareScenarioPickSpec,
  ResolvedCompareScenarioPick,
} from '../../../lib/sim/compareScenarios';
import {
  formatDelta,
  type MetricDeltaKind,
  type MetricDir,
  type MetricFormat,
  type MetricRow,
} from '../../../lib/compareReport';
import { encodeRunOptionsParam } from '../replay/numbersScenario';
import type { ScenarioPanelData } from './types';

/* ==========================================================================
   Pure arena presentation model for Compare.
   No React / DOM / data access: everything here is deterministic and testable.
   ========================================================================== */

export type ArenaInsightTone = 'gold' | 'violet' | 'ember' | 'info' | 'success' | 'danger' | 'neutral';
export type ArenaInsightIcon = 'trophy' | 'layers' | 'scale' | 'activity' | 'alert' | 'info';

export interface ArenaInsightChip {
  label: string;
  tone?: ArenaInsightTone;
}

export interface ArenaInsight {
  id: string;
  kind: 'overall' | 'profile' | 'scenario' | 'tradeoff' | 'pareto' | 'mechanisms' | 'caveats' | 'pending';
  tone: ArenaInsightTone;
  icon: ArenaInsightIcon;
  title: string;
  body: string;
  chips?: ArenaInsightChip[];
}

export const ARENA_PROFILE_LABELS: Record<CompareMetricProfile, string> = {
  dummy: 'Training dummy',
  'enemy-attack': 'Enemy attack',
  clear: 'Clear objective',
};

/** Curated headline rows per scenario objective (only rows present in the metric view are used). */
export const ARENA_HEADLINE_METRIC_KEYS: Record<CompareMetricProfile, string[]> = {
  dummy: ['exp', 'ttk', 'cons', 'speed'],
  'enemy-attack': ['surv', 'deaths', 'cons', 'ttk', 'enemyHp'],
  clear: ['ttk', 'waves', 'enemyHp', 'surv', 'cons'],
};

export const MAX_ARENA_HEADLINE_ROWS = 5;

/**
 * Pick the compact arena board rows for a profile: the curated headline rows first
 * (when present), then fall back to the remaining primary outcome rows up to the cap.
 */
export function selectHeadlineMetricRows(
  view: Pick<CompareMetricView, 'primary'>,
  profile: CompareMetricProfile,
  max = MAX_ARENA_HEADLINE_ROWS,
): MetricRow[] {
  const limit = Math.max(1, Math.floor(max));
  const out: MetricRow[] = [];
  const byKey = new Map(view.primary.map((row) => [row.key, row]));
  for (const key of ARENA_HEADLINE_METRIC_KEYS[profile] ?? []) {
    if (out.length >= limit) break;
    const row = byKey.get(key);
    if (row && !out.includes(row)) out.push(row);
  }
  if (out.length === 0) {
    for (const row of view.primary) {
      if (out.length >= limit) break;
      if (row.grade === 'outcome' && !out.includes(row)) out.push(row);
    }
  }
  return out;
}

export type ArenaDeltaTone = 'leader' | 'tied' | 'worse' | 'better' | 'same' | 'na';

export interface ArenaMetricBar {
  index: number;
  /** Formatted compact value shown at rest (row.cells[index].text). */
  valueText: string;
  /** Exact / expanded value shown when raw numbers are toggled on. */
  rawText: string;
  /** Bar width 0–100 normalized against the best value in the row. */
  widthPct: number;
  /** True when this build owns (or shares) the best value in the row. */
  isBest: boolean;
  isTiedBest: boolean;
  available: boolean;
  /** Delta text vs the row leader (or Leader / Tied best). */
  deltaText: string | null;
  deltaTone: ArenaDeltaTone;
  /** Full accessible label / tooltip. */
  tooltip: string;
}

function finiteRaw(row: MetricRow, index: number): number | null {
  const raw = row.cells[index]?.raw;
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
}

/** Best raw value in a row following the row direction (max/min). */
export function leaderRawForRow(row: MetricRow): number | null {
  if (row.dir === 'none') return null;
  let best: number | null = null;
  for (const cell of row.cells) {
    const v = cell?.raw;
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    if (best == null || (row.dir === 'max' ? v > best : v < best)) best = v;
  }
  return best;
}

/** Exact / expanded text for a metric cell when "Raw numbers" is enabled. */
export function formatMetricRawText(row: MetricRow, index: number): string {
  const cell = row.cells[index];
  const raw = cell?.raw;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return cell?.text ?? '—';
  switch (row.format) {
    case 'damage':
      return `${raw < 0 ? '−' : ''}${Math.round(Math.abs(raw)).toLocaleString('en-US')}`;
    case 'percent': {
      const rounded = Math.round(raw * 100) / 100;
      return `${rounded.toLocaleString('en-US', { maximumFractionDigits: 2 })}%`;
    }
    case 'deaths':
      return `${Math.round(raw).toLocaleString('en-US')}`;
    case 'turns':
      return `${Math.round(raw).toLocaleString('en-US')} turn${Math.round(raw) === 1 ? '' : 's'}`;
    case 'number':
      return raw.toLocaleString('en-US', { maximumFractionDigits: 2 });
    case 'waves':
    case 'text':
    default:
      return cell?.text ?? '—';
  }
}

function clampPct(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(100, Math.round(v)));
}

function barWidthFor(dir: MetricDir, raw: number | null, leaderRaw: number | null): number {
  if (raw == null || leaderRaw == null || dir === 'none') return 0;
  if (raw === leaderRaw) return 100;
  if (dir === 'max') {
    if (leaderRaw <= 0) return raw <= 0 ? 100 : 0;
    if (raw <= 0) return 0;
    return clampPct((raw / leaderRaw) * 100);
  }
  // min: lower is better, so a larger value gets a shorter bar
  if (leaderRaw === 0) return raw === 0 ? 100 : 0;
  if (raw <= 0) return 100;
  return clampPct((leaderRaw / raw) * 100);
}

/** Visual bar + delta vs the row leader for one build's cell. */
export function metricBarForCell(row: MetricRow, index: number): ArenaMetricBar {
  const cell = row.cells[index];
  const raw = finiteRaw(row, index);
  const leaderRaw = leaderRawForRow(row);
  const available = raw != null && cell != null;
  const isBest = available && row.bestIndices.includes(index);
  const isTiedBest = isBest && row.isTie;
  const widthPct = barWidthFor(dirOrNone(row), raw, leaderRaw);
  const valueText = cell?.text ?? '—';
  const rawText = formatMetricRawText(row, index);

  let deltaText: string | null = null;
  let deltaTone: ArenaDeltaTone = 'na';
  if (available && row.dir !== 'none' && leaderRaw != null) {
    if (isBest) {
      deltaText = isTiedBest ? 'Tied best' : 'Leader';
      deltaTone = isTiedBest ? 'tied' : 'leader';
    } else {
      const delta = deltaVsLeader(row, leaderRaw, raw);
      if (delta) {
        deltaText = delta.text;
        deltaTone = delta.tone === 'same' ? 'same' : delta.tone === 'better' ? 'better' : 'worse';
      }
    }
  }

  const tooltipBits = [row.label, valueText];
  if (deltaText) tooltipBits.push(deltaText);
  tooltipBits.push(`Exact: ${rawText}`);
  tooltipBits.push(row.definition);

  return {
    index,
    valueText,
    rawText,
    widthPct: available ? Math.max(4, widthPct) : 0,
    isBest,
    isTiedBest,
    available,
    deltaText,
    deltaTone,
    tooltip: tooltipBits.join(' · '),
  };
}

function dirOrNone(row: MetricRow): MetricDir {
  return row.dir === 'max' || row.dir === 'min' ? row.dir : 'none';
}

function deltaVsLeader(
  row: MetricRow,
  leaderRaw: number,
  raw: number,
): { text: string; tone: 'better' | 'worse' | 'same' } | null {
  const kind: MetricDeltaKind = row.deltaKind === 'none' ? 'abs' : row.deltaKind;
  const dir = dirOrNone(row);
  if (dir === 'none') return null;
  const format: MetricFormat = row.format ?? 'number';
  const primary = formatDelta(kind, dir, leaderRaw, raw, format);
  if (primary) return { text: primary.text, tone: primary.tone };
  const fallback = formatDelta('abs', dir, leaderRaw, raw, format);
  return fallback ? { text: fallback.text, tone: fallback.tone } : null;
}

/* --------------------------------------------------------------------------
 * Active scenario leader / margin summary
 * -------------------------------------------------------------------------- */

export interface ScenarioLeaderSummary {
  pending: boolean;
  leaders: number[];
  unique: boolean;
  tied: boolean;
  title: string;
  detail: string;
  marginLabel: string | null;
  marginText: string | null;
  statusLabel: string;
}

function joinNames(names: string[], indices: number[]): string {
  const picked = indices.map((i) => names[i] ?? `Build ${i + 1}`);
  if (picked.length <= 1) return picked[0] ?? 'No build';
  if (picked.length === 2) return `${picked[0]} & ${picked[1]}`;
  return `${picked.slice(0, -1).join(', ')} & ${picked[picked.length - 1]}`;
}

function isBetterForDir(dir: MetricDir, a: number, b: number): boolean {
  return dir === 'max' ? a > b : dir === 'min' ? a < b : false;
}

export function activeScenarioLeader(args: {
  pickLabel: string;
  outcome: CompareScenarioOutcome;
  names: string[];
}): ScenarioLeaderSummary {
  const { pickLabel, outcome } = args;
  const names = args.names.length ? args.names : outcome.names;

  if (outcome.pending) {
    return {
      pending: true,
      leaders: [],
      unique: false,
      tied: false,
      title: `Evaluating ${pickLabel}…`,
      detail: 'Results appear as each build finishes evaluating.',
      marginLabel: null,
      marginText: null,
      statusLabel: 'Evaluating',
    };
  }

  const best = outcome.cells.filter((c) => c?.status === 'best').map((c) => c.index);
  const tiedBest = outcome.cells.filter((c) => c?.status === 'best-tied').map((c) => c.index);
  const leaders = best.length > 0 ? best : tiedBest;
  const tied = best.length === 0 && tiedBest.length > 0;

  if (leaders.length === 0) {
    const only = outcome.cells.find((c) => c?.status === 'only');
    if (only) {
      return {
        pending: false,
        leaders: [only.index],
        unique: false,
        tied: false,
        title: `${names[only.index] ?? 'This build'} is the only evaluated build in ${pickLabel}`,
        detail: outcome.verdictText || 'Add another evaluated build to compare leaders.',
        marginLabel: null,
        marginText: null,
        statusLabel: 'Only build',
      };
    }
    const title = outcome.comparableEntries >= 2
      ? `No outright leader in ${pickLabel}`
      : `Not enough evaluated builds for ${pickLabel}`;
    return {
      pending: false,
      leaders: [],
      unique: false,
      tied: false,
      title,
      detail: outcome.verdictText || 'Add at least two evaluated builds to compare focus metrics.',
      marginLabel: null,
      marginText: null,
      statusLabel: outcome.comparableEntries >= 2 ? 'Shared top' : 'No leader',
    };
  }

  const unique = leaders.length === 1;
  const title = unique
    ? `${names[leaders[0]] ?? 'Build'} leads ${pickLabel}`
    : `${joinNames(names, leaders)} share the lead in ${pickLabel}`;

  // Find the most meaningful margin row: first focus outcome row where the leader is uniquely best.
  let marginLabel: string | null = null;
  let marginText: string | null = null;
  let detail = outcome.verdictText;
  const scored = outcome.metricView.scored;

  if (unique) {
    const li = leaders[0];
    for (const row of scored) {
      if (!row.comparable || row.bestIndices.length !== 1 || row.bestIndices[0] !== li) continue;
      const leaderRaw = finiteRaw(row, li);
      if (leaderRaw == null) continue;
      const others = outcome.validIndices
        .filter((i) => i !== li)
        .map((i) => ({ i, raw: finiteRaw(row, i) }))
        .filter((x): x is { i: number; raw: number } => x.raw != null);
      let runner: { i: number; raw: number } | null = null;
      for (const other of others) {
        if (!runner || isBetterForDir(row.dir, other.raw, runner.raw)) runner = other;
      }
      const leaderCell = row.cells[li];
      const leaderText = leaderCell?.text ?? '—';
      const kind: MetricDeltaKind = row.deltaKind === 'none' ? 'abs' : row.deltaKind;
      let margin = null as ReturnType<typeof formatDelta> | null;
      if (runner && row.dir !== 'none') {
        margin = formatDelta(kind, row.dir, runner.raw, leaderRaw, row.format);
        if (!margin) margin = formatDelta('abs', row.dir, runner.raw, leaderRaw, row.format);
      }
      marginLabel = row.label;
      marginText = margin?.text ?? null;
      detail = `${row.label}: ${leaderText}${margin ? ` · ${margin.text} vs next` : ''}`;
      break;
    }
    if (!marginLabel) {
      const cell = outcome.cells[li];
      if (cell && (cell.leads > 0 || cell.ties > 0)) {
        const bits: string[] = [];
        if (cell.leads > 0) bits.push(`${cell.leads} lead${cell.leads === 1 ? '' : 's'}`);
        if (cell.ties > 0) bits.push(`${cell.ties} tie${cell.ties === 1 ? '' : 's'}`);
        detail = `Top focus result with ${bits.join(' · ')}.`;
      }
    }
  } else {
    const li = leaders[0];
    for (const row of scored) {
      if (!row.isTie || !row.bestIndices.includes(li)) continue;
      const cell = row.cells[li];
      marginLabel = row.label;
      marginText = 'Tied';
      detail = `${row.label} tied at ${cell?.text ?? '—'}.`;
      break;
    }
    if (!marginLabel) detail = `${leaders.length} builds share the top focus result.`;
  }

  const firstCell = outcome.cells[leaders[0]];
  return {
    pending: false,
    leaders,
    unique,
    tied,
    title,
    detail,
    marginLabel,
    marginText,
    statusLabel: unique ? 'Best' : 'Best · tied',
  };
}

/* --------------------------------------------------------------------------
 * Insight / "Why" cards
 * -------------------------------------------------------------------------- */

export interface ArenaInsightPanel {
  pick: Pick<ResolvedCompareScenarioPick, 'key' | 'label' | 'profile'>;
  outcome: CompareScenarioOutcome;
}

function insightCellTone(cell: CompareOutcomeCell | undefined): ArenaInsightTone {
  if (!cell) return 'neutral';
  if (cell.status === 'best') return 'gold';
  if (cell.status === 'best-tied') return 'info';
  if (cell.status === 'pareto') return 'violet';
  if (cell.status === 'dominated') return 'neutral';
  return 'neutral';
}

const PROFILE_ORDER: CompareMetricProfile[] = ['dummy', 'enemy-attack', 'clear'];

export function buildArenaInsights(args: {
  overview: CompareOverview;
  panels: ArenaInsightPanel[];
  names: string[];
  caveats: string[];
  activeKey?: string | null;
}): ArenaInsight[] {
  const { overview, panels, names, caveats } = args;
  const out: ArenaInsight[] = [];
  const activeKey = args.activeKey ?? null;
  const active = activeKey ? panels.find((p) => p.pick.key === activeKey) ?? null : null;

  // 1. Overall verdict.
  const leaderChips: ArenaInsightChip[] = overview.entries.map((entry) => {
    const bits: string[] = [];
    if (entry.leadsIn > 0) bits.push(`${entry.leadsIn} lead${entry.leadsIn === 1 ? '' : 's'}`);
    if (entry.tiedIn > 0) bits.push(`${entry.tiedIn} tie${entry.tiedIn === 1 ? '' : 's'}`);
    return {
      label: `${entry.name}: ${bits.length > 0 ? bits.join(' · ') : 'no scenario leads'}`,
      tone: entry.leadsIn > 0 ? 'gold' : 'neutral',
    };
  });
  out.push({
    id: 'overall',
    kind: 'overall',
    tone: 'gold',
    icon: 'trophy',
    title: 'Overall verdict',
    body: overview.verdictText || 'Add at least two evaluated builds to compare scenario leaders.',
    chips: leaderChips,
  });

  // 2. Pending note.
  const pendingCount = panels.filter((p) => p.outcome.pending).length;
  if (pendingCount > 0) {
    out.push({
      id: 'pending',
      kind: 'pending',
      tone: 'info',
      icon: 'info',
      title: 'Evaluating',
      body: `${pendingCount} scenario${pendingCount === 1 ? '' : 's'} still evaluating — cards update as each build finishes.`,
    });
  }

  // 3. Per-profile leaders.
  for (const profile of PROFILE_ORDER) {
    const profilePanels = panels.filter((p) => p.pick.profile === profile);
    if (profilePanels.length === 0) continue;
    const completed = profilePanels.filter((p) => !p.outcome.pending && p.outcome.comparableEntries >= 2);
    if (completed.length === 0) continue;
    const leads = names.map(() => 0);
    const ties = names.map(() => 0);
    for (const panel of completed) {
      panel.outcome.cells.forEach((cell, i) => {
        if (!cell) return;
        if (cell.status === 'best') leads[i] += 1;
        else if (cell.status === 'best-tied') ties[i] += 1;
      });
    }
    const maxLeads = Math.max(...leads, 0);
    let body: string;
    let tone: ArenaInsightTone = 'neutral';
    if (maxLeads > 0) {
      const winners = leads.map((n, i) => ({ n, i })).filter((x) => x.n === maxLeads).map((x) => x.i);
      body = `${joinNames(names, winners)} lead${winners.length === 1 ? 's' : ''} in ${maxLeads} of ${completed.length} ${ARENA_PROFILE_LABELS[profile].toLowerCase()} scenario${completed.length === 1 ? '' : 's'}.`;
      tone = profile === 'clear' ? 'gold' : profile === 'enemy-attack' ? 'violet' : 'info';
    } else {
      const maxTies = Math.max(...ties, 0);
      if (maxTies > 0) {
        const tiedWinners = ties.map((n, i) => ({ n, i })).filter((x) => x.n === maxTies).map((x) => x.i);
        body = `${joinNames(names, tiedWinners)} share top results across ${completed.length} ${ARENA_PROFILE_LABELS[profile].toLowerCase()} scenario${completed.length === 1 ? '' : 's'}.`;
        tone = 'info';
      } else {
        body = `No outright leader across ${completed.length} ${ARENA_PROFILE_LABELS[profile].toLowerCase()} scenario${completed.length === 1 ? '' : 's'}.`;
      }
    }
    const statuses = completed.flatMap((p) => p.outcome.cells.map((c, i) => (c ? `${names[i] ?? `Build ${i + 1}`}: ${c.label}` : ''))).filter(Boolean);
    out.push({
      id: `profile-${profile}`,
      kind: 'profile',
      tone,
      icon: 'layers',
      title: `${ARENA_PROFILE_LABELS[profile]} profile`,
      body,
      chips: statuses.slice(0, 6).map((label) => ({ label, tone: 'neutral' as ArenaInsightTone })),
    });
  }

  // 4. Active scenario shape + tradeoff from rationale.
  if (active && !active.outcome.pending) {
    const chips: ArenaInsightChip[] = [];
    for (let i = 0; i < active.outcome.cells.length; i += 1) {
      const cell = active.outcome.cells[i];
      if (!cell || cell.status === 'pending') continue;
      chips.push({ label: `${names[i] ?? `Build ${i + 1}`}: ${cell.label}`, tone: insightCellTone(cell) });
    }
    out.push({
      id: 'scenario-shape',
      kind: 'scenario',
      tone: active.outcome.cells.some((c) => c?.status === 'best' || c?.status === 'best-tied') ? 'gold' : 'neutral',
      icon: 'scale',
      title: active.pick.label,
      body: active.outcome.verdictText || 'No focus-metric comparison available yet.',
      chips,
    });

    const tradeoff = active.outcome.rationale.find((line) => /^tradeoff:/i.test(line));
    if (tradeoff) {
      out.push({
        id: 'tradeoff',
        kind: 'tradeoff',
        tone: 'ember',
        icon: 'scale',
        title: 'Tradeoff',
        body: tradeoff.replace(/^tradeoff:\s*/i, ''),
      });
    }
  }

  // 5. Pareto front / dominance across completed comparable scenarios.
  const comparable = panels.filter((p) => !p.outcome.pending && p.outcome.comparableEntries >= 2);
  if (comparable.length > 0) {
    const front = names.map(() => 0);
    const dominated = names.map(() => 0);
    for (const panel of comparable) {
      panel.outcome.cells.forEach((cell, i) => {
        if (!cell) return;
        if (cell.status === 'dominated') dominated[i] += 1;
        else if (cell.status === 'best' || cell.status === 'best-tied' || cell.status === 'pareto') front[i] += 1;
      });
    }
    const parts = names.map((name, i) => `${name}: ${front[i]}/${comparable.length} front · ${dominated[i]} dominated`);
    out.push({
      id: 'pareto',
      kind: 'pareto',
      tone: 'violet',
      icon: 'scale',
      title: 'Pareto front & dominance',
      body: parts.join(' | '),
      chips: names.map((name, i) => ({
        label: `${name} front ${front[i]}/${comparable.length}`,
        tone: dominated[i] === 0 ? 'violet' : 'neutral',
      })),
    });
  }

  // 6. Notable mechanism counters for the active scenario (info only, never scored).
  if (active && !active.outcome.pending) {
    const mech = active.outcome.mechanisms;
    if (mech.length > 0) {
      const ranked = MECHANISM_FIELDS.map((field) => {
        const values = names.map((_, i) => mech.find((m) => m.index === i)?.counts[field.key] ?? 0);
        return { field, values, total: values.reduce((a, b) => a + b, 0), max: Math.max(...values, 0) };
      })
        .filter((row) => row.max > 0)
        .sort((a, b) => b.total - a.total)
        .slice(0, 2);
      if (ranked.length > 0) {
        const lines = ranked.map(({ field, values }) => {
          const max = Math.max(...values, 0);
          const top = values.map((v, i) => ({ v, i })).filter((x) => x.v > 0);
          const summary = top.map((x) => `${names[x.i] ?? `Build ${x.i + 1}`} ${x.v}${x.v === max ? ' (high)' : ''}`).join(', ');
          return `${field.label}: ${summary}`;
        });
        out.push({
          id: 'mechanisms',
          kind: 'mechanisms',
          tone: 'neutral',
          icon: 'activity',
          title: 'Notable mechanisms',
          body: `Info only — not scored. ${lines.join(' · ')}.`,
        });
      }
    }
  }

  // 7. Caveats (concise here, full list in Fairness & mechanisms).
  if (caveats.length > 0) {
    const shown = caveats.slice(0, 2).join(' ');
    const more = caveats.length > 2 ? ` +${caveats.length - 2} more in Fairness & mechanisms.` : '';
    out.push({
      id: 'caveats',
      kind: 'caveats',
      tone: 'ember',
      icon: 'alert',
      title: 'Fairness & caveats',
      body: `${shown}${more}`,
      chips: [{ label: `${caveats.length} note${caveats.length === 1 ? '' : 's'}`, tone: 'ember' }],
    });
  }

  return out;
}

/* --------------------------------------------------------------------------
 * Single-build scorecard (solo Compare state: no versus board / self-compare)
 * -------------------------------------------------------------------------- */

export interface SoloScorecardMetric {
  key: string;
  label: string;
  valueText: string;
  rawText: string;
  definition: string;
  notScored: boolean;
}

export interface SoloScorecardNote {
  tone: 'info' | 'warn';
  text: string;
}

export interface SoloScorecardMechanism {
  key: string;
  label: string;
  value: number;
  title: string;
}

export interface SoloScorecardCoverage {
  text: string;
  pct: number | null;
  unmodeled: string[];
}

export interface SoloScorecard {
  noScenario: boolean;
  scenarioKey: string;
  scenarioLabel: string;
  typeLabel: string;
  profileLabel: string;
  policyLabel: string | null;
  actorSummary: string;
  detail: string;
  horizon: number;
  gearLabel: string;
  isClear: boolean;
  pending: boolean;
  error: string | null;
  empty: boolean;
  metrics: SoloScorecardMetric[];
  keyNumbers: CompareOutcomeCell['keyNumbers'];
  reasons: string[];
  notes: SoloScorecardNote[];
  profileNotes: string[];
  mechanisms: SoloScorecardMechanism[];
  coverage: SoloScorecardCoverage | null;
}

/**
 * Build the solo (one selected build) scorecard from the existing scenario evaluation.
 * Never returns leaderboard/self-compare wording ("only evaluated build", leads, deltas):
 * it only reports this build's own simulated metrics, notes and coverage.
 */
export function buildSoloScorecard(args: {
  pick: ResolvedCompareScenarioPick | null;
  panel: ScenarioPanelData | null;
}): SoloScorecard {
  const pick = args.panel?.pick ?? args.pick ?? null;
  const panel = args.panel;
  const outcome = panel?.outcome ?? null;
  const column = panel?.columns[0] ?? null;
  const result = column?.result ?? null;
  const pending = !!panel && !!outcome?.pending;
  const error = column?.error ?? null;
  const empty = !!(column?.empty || outcome?.cells[0]?.status === 'empty');
  const profile = pick?.profile ?? 'dummy';
  const profileLabel = profile === 'dummy' ? 'Training dummy' : profile === 'enemy-attack' ? 'Enemy attack' : 'Clear objective';
  const view = outcome?.metricView ?? null;

  const metrics: SoloScorecardMetric[] = (!pending && !error && !empty && view)
    ? selectHeadlineMetricRows(view, profile, 6).map((row) => ({
      key: row.key,
      label: row.label,
      valueText: row.cells[0]?.text ?? '—',
      rawText: formatMetricRawText(row, 0),
      definition: row.definition,
      notScored: row.grade !== 'outcome',
    }))
    : [];

  const notes: SoloScorecardNote[] = [];
  const seenNotes = new Set<string>();
  const addNote = (tone: SoloScorecardNote['tone'], text: string) => {
    const clean = (text ?? '').trim();
    if (!clean || seenNotes.has(clean)) return;
    seenNotes.add(clean);
    notes.push({ tone, text: clean });
  };
  for (const warning of pick?.warnings ?? []) addNote('warn', warning);
  for (const caveat of pick?.caveats ?? []) addNote('info', caveat);
  for (const caveat of outcome?.caveats ?? []) addNote('warn', caveat);

  const mechanismCounts = outcome?.mechanisms.find((m) => m.index === 0)?.counts ?? null;
  const mechanisms: SoloScorecardMechanism[] = mechanismCounts
    ? MECHANISM_FIELDS
      .map((field) => ({ key: field.key, label: field.label, value: mechanismCounts[field.key], title: field.title }))
      .filter((row) => row.value > 0)
      .sort((a, b) => b.value - a.value)
    : [];

  const cov = result?.coverage;
  const coverage: SoloScorecardCoverage | null = cov && Number.isFinite(cov.pct)
    ? {
      text: `${Math.round(cov.pct)}% modeled (${cov.modeled}/${cov.total})`,
      pct: cov.pct,
      unmodeled: Array.isArray(cov.ignored) ? cov.ignored.slice(0, 4) : [],
    }
    : null;

  return {
    noScenario: !pick || !panel,
    scenarioKey: pick?.key ?? '',
    scenarioLabel: pick?.label ?? 'No benchmark scenario selected',
    typeLabel: pick?.typeLabel ?? '',
    profileLabel,
    policyLabel: pick ? scenarioPolicyLabel(pick) : null,
    actorSummary: pick?.actorSummary ?? '',
    detail: pick?.detail ?? '',
    horizon: pick?.options.horizon ?? 0,
    gearLabel: pick ? (pick.options.gearMode === 'max' ? 'Max gear' : 'Benchmark gear') : '',
    isClear: !!panel?.isClear,
    pending,
    error,
    empty,
    metrics,
    keyNumbers: outcome?.cells[0]?.keyNumbers ?? [],
    reasons: pick?.reasons ?? [],
    notes,
    profileNotes: view?.notes ?? [],
    mechanisms,
    coverage,
  };
}

/* --------------------------------------------------------------------------
 * Replay options, cache keys and Numbers handoff
 * -------------------------------------------------------------------------- */

/** Clone scenario options for a full trace-bearing evaluateBuild run (never lightweight). */
export function scenarioReplayOptions(options: SimOptions): SimOptions {
  const next: SimOptions = {
    ...options,
    baseline: { ...options.baseline },
    dummy: { ...options.dummy },
    encounter: options.encounter
      ? (JSON.parse(JSON.stringify(options.encounter)) as SimOptions['encounter'])
      : null,
  };
  delete next.lightweight;
  return next;
}

/** Stable cache key for full replay results: entry + scenario + build content + normalized options. */
export function replayCacheKey(
  entryKey: string,
  pickKey: string,
  build: Build,
  options: SimOptions,
): string {
  const replayOptions = scenarioReplayOptions(options);
  return `${entryKey}|${pickKey}|${compareEvalCacheKey(build, replayOptions, 'compare')}`;
}

export interface NumbersHandoff {
  /** Query suffix for `/build/:id/numbers` (`?pick=...` or full `?run=...`), honoring Numbers' route selection. */
  search: string;
  /** Router state with the accepted `scenarioPick` payload (or full resolved options when supplied). */
  state: { scenarioPick?: CompareScenarioPickSpec; simOptions?: SimOptions };
}

/**
 * Handoff accepted by Numbers (`scenarioPick` state + `?pick=` query fallback, or a full
 * `run=` context + `simOptions` state when the resolved Compare scenario options are supplied).
 * Passing the resolved options keeps Numbers' level/horizon/baseline/difficulty/objective identical
 * to Compare's current scenario evaluation instead of re-resolving them on defaults.
 */
export function numbersHandoffForPick(
  pick: Pick<ResolvedCompareScenarioPick, 'key' | 'spec'>,
  options?: SimOptions | null,
): NumbersHandoff {
  if (options) {
    const token = encodeRunOptionsParam(options);
    if (token) {
      return {
        search: `?run=${encodeURIComponent(token)}`,
        state: { simOptions: JSON.parse(JSON.stringify(options)) as SimOptions },
      };
    }
  }
  return {
    search: `?pick=${encodeURIComponent(pick.key)}`,
    state: { scenarioPick: pick.spec },
  };
}

/** Concise source label helper for scenario pick metadata (Game-backed vs proxy). */
export function scenarioPolicyLabel(pick: Pick<ResolvedCompareScenarioPick, 'libraryDef' | 'isProxy'>): string | null {
  const policy = pick.libraryDef?.statsPolicy;
  if (policy === 'data-backed') return 'Game data-backed';
  if (policy === 'mixed') return 'Game + derived stats';
  if (policy === 'proxy') return 'Proxy stats';
  if (policy === 'profile-only') return 'Profile only';
  if (pick.isProxy) return 'Proxy template';
  if (pick.libraryDef?.category === 'gate') return 'Gate proxy';
  return null;
}

export { type MetricRow, type CompareOutcomeCell };

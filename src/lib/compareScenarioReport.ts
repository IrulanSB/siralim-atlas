import type {
  CompareMetricView,
  CompareOutcomeCell,
  CompareOverviewEntry,
  CompareScenarioOutcome,
} from './sim/compareEvaluate';
import type { CompareMetricProfile } from './sim/compareScenarios';
import {
  fmtDamage,
  sourceKindLabel,
  type CompareReportColumn,
  type CompareReportCoverageRow,
  type MetricRow,
  type SourceComparison,
} from './compareReport';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface CompareScenarioReportScenario {
  pickKey: string;
  title: string;
  detail: string;
  typeLabel: string;
  profile: CompareMetricProfile;
  isCurrent: boolean;
  actorSummary: string;
  reasons: string[];
  caveats: string[];
  warnings: string[];
  /** Scenario/metric profile notes (e.g. hidden dummy survival metrics). */
  notes?: string[];
  horizon: number;
  isClear: boolean;
  targetHp?: number | null;
  metricRows: MetricRow[];
  outcome: CompareScenarioOutcome;
  sources?: SourceComparison;
  /** Optional precomputed metric view; defaults to outcome.metricView. */
  metricView?: CompareMetricView;
}

export interface CompareScenarioReportOverview {
  verdictText: string;
  scenarioCount: number;
  totalScenarios: number;
  entries?: CompareOverviewEntry[];
  /** Caveats that apply to the overall comparison (partial/illegal/same plan/etc.). */
  caveats?: string[];
  /** Optional explicit status legend override. */
  statusDefinitions?: string;
}

export interface CompareScenarioReportInput {
  title?: string;
  generatedAt?: string;
  snapshot?: string;
  settingsSummary?: string;
  columns: CompareReportColumn[];
  scenarios: CompareScenarioReportScenario[];
  overview: CompareScenarioReportOverview;
  coverage?: CompareReportCoverageRow[];
  coverageCaution?: string;
  teamRows?: { label: string; values: string[] }[];
  diffLines?: string[];
  notes?: string[];
  includeDeltas?: boolean;
}

export const COMPARE_STATUS_DEFINITIONS = 'Best = most unique leads across the scenario focus outcome metrics; Best · tied = shares the top lead count (or identical best values); Pareto = never worse on a focus outcome metric and better on at least one; Dominated = another build is at least as good on every focus metric and better on at least one. No opaque single score is used.';

const MECHANISM_LABELS: { key: keyof CompareScenarioOutcome['mechanisms'][number]['counts']; label: string }[] = [
  { key: 'debuffs', label: 'Debuffs' },
  { key: 'statusApplications', label: 'Statuses' },
  { key: 'triggers', label: 'Triggers' },
  { key: 'dodges', label: 'Dodges' },
  { key: 'crits', label: 'Crits' },
  { key: 'resurrections', label: 'Resurrections' },
  { key: 'minions', label: 'Minions' },
];

// ---------------------------------------------------------------------------
// Cell helpers
// ---------------------------------------------------------------------------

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

function cellKeyNumbers(cell: CompareOutcomeCell | undefined): string {
  if (!cell) return '—';
  return cell.keyNumbers.map((k) => `${k.label}: ${k.text}`).join(' · ');
}

function scenarioNames(input: CompareScenarioReportInput): string[] {
  return input.columns.map((c) => c.name);
}

function statusText(cell: CompareOutcomeCell | undefined): string {
  if (!cell) return '—';
  const key = cell.keyNumbers.map((k) => `${k.label}: ${k.text}`).join(' · ');
  return `${cell.label}${key ? ` — ${key}` : ''}`;
}

// ---------------------------------------------------------------------------
// Markdown
// ---------------------------------------------------------------------------

/** Multi-scenario Compare report (benchmark list, overview matrix, per-scenario sections, once-only plan diffs). */
export function buildCompareScenarioMarkdown(input: CompareScenarioReportInput): string {
  const lines: string[] = [];
  const names = scenarioNames(input);
  const includeDeltas = input.includeDeltas !== false;
  const title = input.title || 'Compare report';
  lines.push(`# Siralim Atlas — ${title}`);
  const metaBits: string[] = [];
  if (input.generatedAt) metaBits.push(`Generated ${input.generatedAt}`);
  if (input.snapshot) metaBits.push(`Data snapshot ${input.snapshot}`);
  if (metaBits.length > 0) lines.push(`_${metaBits.join(' · ')}_`);
  lines.push('');
  if (input.settingsSummary) lines.push(`**Settings:** ${input.settingsSummary}`);
  if (input.columns.length > 0) {
    lines.push(`**Builds:** ${input.columns.map((c) => `${c.name}${c.kind ? ` (${c.kind})` : ''}${c.subtitle ? ` — ${c.subtitle}` : ''}`).join(' · ')}`);
  }
  if (input.coverageCaution) lines.push(`**Coverage caution:** ${input.coverageCaution}`);
  lines.push('');

  // --- Benchmark scenarios -------------------------------------------------
  lines.push('## Benchmark scenarios');
  if (input.scenarios.length === 0) {
    lines.push('No benchmark scenarios selected.');
  } else {
    input.scenarios.forEach((s, idx) => {
      lines.push(`${idx + 1}. **${s.title}**${s.isCurrent ? ' (current settings scenario)' : ''} — ${s.typeLabel} · ${s.detail}${s.actorSummary ? ` · ${s.actorSummary}` : ''}`);
      if (s.targetHp != null) lines.push(`   - Target HP: ${fmtDamage(s.targetHp)}`);
      if (s.reasons.length > 0) lines.push(`   - Why chosen: ${s.reasons.join(' ')}`);
      if (s.warnings.length > 0) lines.push(`   - Warnings: ${s.warnings.join(' ')}`);
      if (s.caveats.length > 0) lines.push(`   - Caveats: ${s.caveats.join(' ')}`);
      if (s.notes && s.notes.length > 0) lines.push(`   - Profile notes: ${s.notes.join(' ')}`);
    });
  }
  lines.push('');

  // --- At-a-glance matrix ------------------------------------------------
  lines.push('## At a glance');
  lines.push(`**Verdict:** ${input.overview.verdictText}`);
  lines.push('');
  if (input.overview.entries && input.overview.entries.length > 0) {
    lines.push(mdRow(['Build', 'Scenarios led', 'Best · tied', 'Pareto', 'Dominated']));
    lines.push(mdRow(['---', '---:', '---:', '---:', '---:']));
    for (const entry of input.overview.entries) {
      lines.push(mdRow([
        entry.name,
        `${entry.leadsIn} of ${input.overview.scenarioCount}`,
        String(entry.tiedIn),
        String(entry.paretoIn),
        String(entry.dominatedIn),
      ]));
    }
    lines.push('');
  }
  if (input.scenarios.length > 0 && input.columns.length > 0) {
    lines.push(mdRow(['Build', ...input.scenarios.map((s) => s.title)]));
    lines.push(mdRow(['---', ...input.scenarios.map(() => '---')]));
    input.columns.forEach((col, ci) => {
      lines.push(mdRow([
        col.name,
        ...input.scenarios.map((s) => statusText(s.outcome.cells[ci])),
      ]));
    });
    lines.push('');
  }
  lines.push(`Status meanings: ${COMPARE_STATUS_DEFINITIONS}`);
  if (input.overview.caveats && input.overview.caveats.length > 0) {
    lines.push('');
    lines.push('**Comparison caveats:**');
    for (const caveat of input.overview.caveats) lines.push(`- ${caveat}`);
  }
  for (const col of input.columns) {
    if (col.error) lines.push(`- **${col.name}** evaluation error: ${col.error}`);
    else if (col.empty) lines.push(`- **${col.name}**: no creatures — excluded from winners.`);
  }
  lines.push('');

  // --- Per-scenario sections ---------------------------------------------
  input.scenarios.forEach((s, idx) => {
    const view = s.metricView ?? s.outcome.metricView;
    lines.push(`## Scenario ${idx + 1} — ${s.title}`);
    lines.push(`*${s.typeLabel}${s.isCurrent ? ' · current settings scenario' : ''} · ${s.detail}*`);
    if (s.targetHp != null) lines.push(`**Target HP:** ${fmtDamage(s.targetHp)}`);
    if (s.reasons.length > 0) lines.push(`**Why chosen:** ${s.reasons.join(' ')}`);
    if (s.warnings.length > 0) lines.push(`**Warnings:** ${s.warnings.join(' ')}`);
    if (s.caveats.length > 0) lines.push(`**Caveats:** ${s.caveats.join(' ')}`);
    lines.push('');
    if (s.outcome.pending) {
      lines.push('_Evaluation still in progress._');
      lines.push('');
      return;
    }
    lines.push(`**Verdict:** ${s.outcome.verdictText || '—'}`);
    lines.push('');
    if (s.outcome.rationale.length > 0) {
      lines.push('**Rationale:**');
      for (const bullet of s.outcome.rationale) lines.push(`- ${bullet}`);
      lines.push('');
    }
    if (view.notes.length > 0) {
      for (const note of view.notes) lines.push(`_${note}_`);
      lines.push('');
    }

    // Focus metrics
    lines.push('**Focus metrics:**');
    if (view.primary.length === 0) {
      lines.push('No focus metrics available.');
    } else {
      lines.push(mdRow(['Metric', ...names]));
      lines.push(mdRow(['---', ...names.map(() => '---')]));
      for (const row of view.primary) {
        lines.push(mdRow([row.label, ...names.map((_, i) => reportCellText(row, i, includeDeltas))]));
      }
    }
    lines.push('');
    if (view.hidden.length > 0) {
      lines.push(`**Hidden on this profile (not scored):** ${view.hidden.map((r) => r.label).join(', ')}.`);
      lines.push('');
    }

    // Mechanisms (info only)
    lines.push('**Mechanisms (informational only — not scored):**');
    lines.push(mdRow(['Build', ...MECHANISM_LABELS.map((m) => m.label)]));
    lines.push(mdRow(['---', ...MECHANISM_LABELS.map(() => '---:')]));
    input.columns.forEach((col, ci) => {
      const mech = s.outcome.mechanisms.find((m) => m.index === ci)?.counts;
      const cell = s.outcome.cells[ci];
      if (!mech || !cell || cell.status === 'error' || cell.status === 'empty' || cell.status === 'pending') {
        lines.push(mdRow([col.name, ...MECHANISM_LABELS.map(() => '—')]));
      } else {
        lines.push(mdRow([col.name, ...MECHANISM_LABELS.map((m) => String(mech[m.key]))]));
      }
    });
    lines.push('');

    // Enemy coverage
    lines.push('**Enemy coverage:**');
    const enemyRows = s.outcome.enemyCoverage;
    if (enemyRows.every((r) => r.total == null || r.total === 0)) {
      lines.push('- No enemy effects in this scenario.');
    } else {
      for (const row of enemyRows) {
        if (row.total == null || row.total === 0) continue;
        const unmodeled = row.unmodeled.length > 0 ? ` — unmodeled: ${row.unmodeled.join(', ')}` : ' — all active enemy effects modeled';
        lines.push(`- **${row.name}**: ${row.pct ?? 0}% modeled (${row.modeled ?? 0}/${row.total})${unmodeled}`);
      }
      for (const caveat of s.outcome.caveats) lines.push(`- ${caveat}`);
    }
    lines.push('');

    // More metrics
    if (view.secondary.length > 0) {
      lines.push('**Additional metrics (not scored in this scenario’s verdict):**');
      lines.push(mdRow(['Metric', ...names]));
      lines.push(mdRow(['---', ...names.map(() => '---')]));
      for (const row of view.secondary) {
        lines.push(mdRow([row.label, ...names.map((_, i) => reportCellText(row, i, includeDeltas))]));
      }
      lines.push('');
    }

    // Damage by source
    if (s.sources && s.sources.rows.length > 0) {
      lines.push('**Damage by source:**');
      lines.push(mdRow(['Source', 'Kind', ...names]));
      lines.push(mdRow(['---', '---', ...names.map(() => '---')]));
      for (const row of s.sources.rows) {
        lines.push(mdRow([
          row.source,
          sourceKindLabel(row.kind),
          ...names.map((_, i) => {
            const cell = row.cells[i];
            return cell ? `${fmtDamage(cell.amount)} · ${cell.pct}%` : '—';
          }),
        ]));
      }
      lines.push(mdRow(['Total', '', ...names.map((_, i) => fmtDamage(s.sources?.totals[i] ?? 0))]));
      lines.push('');
    }
  });

  // --- Once-only sections -------------------------------------------------
  if (input.coverage && input.coverage.length > 0) {
    lines.push('## Coverage');
    for (const row of input.coverage) {
      const base = row.pct != null
        ? `${row.pct}% modeled (${row.modeled ?? 0}/${row.total ?? 0})`
        : 'Not available';
      const gaps = row.unmodeled.length > 0 ? ` — unmodeled: ${row.unmodeled.join(', ')}` : '';
      lines.push(`- **${row.name}**: ${base}${gaps}`);
    }
    lines.push('');
  }
  if (input.teamRows && input.teamRows.length > 0) {
    lines.push('## Team & plan');
    lines.push(mdRow(['Field', ...names]));
    lines.push(mdRow(['---', ...names.map(() => '---')]));
    for (const row of input.teamRows) {
      lines.push(mdRow([row.label, ...names.map((_, i) => row.values[i] ?? '—')]));
    }
    lines.push('');
  }
  if (input.diffLines && input.diffLines.length > 0) {
    lines.push('## Differences vs starting build');
    for (const line of input.diffLines) lines.push(`- ${line}`);
    lines.push('');
  }
  if (input.notes && input.notes.length > 0) {
    lines.push('## Notes');
    for (const note of input.notes) lines.push(`- ${note}`);
    lines.push('');
  }
  return `${lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`;
}

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

/** Multi-scenario CSV with `Section,Scenario,Metric,Detail,<builds...>` columns. */
export function buildCompareScenarioCsv(input: CompareScenarioReportInput): string {
  const lines: string[] = [];
  const names = scenarioNames(input);
  const includeDeltas = input.includeDeltas !== false;
  const pad = (n: number) => Array.from({ length: Math.max(0, n) }, () => '');
  lines.push(csvLine(['Section', 'Scenario', 'Metric', 'Detail', ...names]));

  // Overview rows
  lines.push(csvLine(['Overview', '', 'Overall verdict', input.overview.verdictText, ...pad(names.length)]));
  lines.push(csvLine(['Overview', '', 'Scenarios with 2+ builds', String(input.overview.scenarioCount), ...pad(names.length)]));
  if (input.overview.entries && input.overview.entries.length > 0) {
    lines.push(csvLine(['Overview', '', 'Scenarios led', '', ...input.overview.entries.map((e) => String(e.leadsIn))]));
    lines.push(csvLine(['Overview', '', 'Best · tied', '', ...input.overview.entries.map((e) => String(e.tiedIn))]));
    lines.push(csvLine(['Overview', '', 'Pareto', '', ...input.overview.entries.map((e) => String(e.paretoIn))]));
    lines.push(csvLine(['Overview', '', 'Dominated', '', ...input.overview.entries.map((e) => String(e.dominatedIn))]));
  }
  if (input.overview.caveats && input.overview.caveats.length > 0) {
    for (const caveat of input.overview.caveats) {
      lines.push(csvLine(['Overview', '', 'Caveat', caveat, ...pad(names.length)]));
    }
  }
  for (const col of input.columns) {
    if (col.error) lines.push(csvLine(['Overview', '', 'Evaluation error', `${col.name}: ${col.error}`, ...pad(names.length)]));
    else if (col.empty) lines.push(csvLine(['Overview', '', 'Excluded (no creatures)', col.name, ...pad(names.length)]));
  }
  if (input.coverageCaution) lines.push(csvLine(['Overview', '', 'Coverage caution', input.coverageCaution, ...pad(names.length)]));

  // Overview matrix rows (builds × scenarios)
  for (const s of input.scenarios) {
    if (s.outcome.pending) continue;
    lines.push(csvLine(['Overview matrix', s.title, 'Status', '', ...input.columns.map((_, i) => s.outcome.cells[i]?.label ?? '—')]));
    lines.push(csvLine(['Overview matrix', s.title, 'Key numbers', '', ...input.columns.map((_, i) => cellKeyNumbers(s.outcome.cells[i]))]));
  }

  // Benchmark scenario list
  for (const s of input.scenarios) {
    lines.push(csvLine(['Benchmark scenarios', s.title, 'Type', `${s.typeLabel}${s.isCurrent ? ' (current settings scenario)' : ''}`, ...pad(names.length)]));
    lines.push(csvLine(['Benchmark scenarios', s.title, 'Details', `${s.detail}${s.actorSummary ? ` · ${s.actorSummary}` : ''}`, ...pad(names.length)]));
    if (s.targetHp != null) lines.push(csvLine(['Benchmark scenarios', s.title, 'Target HP', fmtDamage(s.targetHp), ...pad(names.length)]));
    if (s.reasons.length > 0) lines.push(csvLine(['Benchmark scenarios', s.title, 'Why chosen', s.reasons.join(' '), ...pad(names.length)]));
    if (s.warnings.length > 0) lines.push(csvLine(['Benchmark scenarios', s.title, 'Warnings', s.warnings.join(' '), ...pad(names.length)]));
    if (s.caveats.length > 0) lines.push(csvLine(['Benchmark scenarios', s.title, 'Caveats', s.caveats.join(' '), ...pad(names.length)]));
    if (s.notes && s.notes.length > 0) lines.push(csvLine(['Benchmark scenarios', s.title, 'Profile notes', s.notes.join(' '), ...pad(names.length)]));
  }

  // Per-scenario rows
  for (const s of input.scenarios) {
    if (s.outcome.pending) continue;
    const view = s.metricView ?? s.outcome.metricView;
    lines.push(csvLine(['Scenario verdict', s.title, 'Verdict', s.outcome.verdictText, ...pad(names.length)]));
    for (const bullet of s.outcome.rationale) {
      lines.push(csvLine(['Rationale', s.title, 'Rationale', bullet, ...pad(names.length)]));
    }
    for (const row of view.primary) {
      lines.push(csvLine(['Focus metrics', s.title, row.label, row.groupLabel, ...names.map((_, i) => reportCellText(row, i, includeDeltas))]));
    }
    for (const row of view.hidden) {
      lines.push(csvLine(['Hidden metrics', s.title, row.label, 'hidden on this profile (not scored)', ...names.map((_, i) => row.cells[i]?.text ?? '—')]));
    }
    for (const m of MECHANISM_LABELS) {
      lines.push(csvLine([
        'Mechanisms', s.title, m.label, 'informational only — not scored',
        ...input.columns.map((col, ci) => {
          const mech = s.outcome.mechanisms.find((x) => x.index === ci)?.counts;
          const cell = s.outcome.cells[ci];
          return mech && cell && cell.status !== 'error' && cell.status !== 'empty' && cell.status !== 'pending'
            ? String(mech[m.key])
            : '—';
        }),
      ]));
    }
    lines.push(csvLine([
      'Enemy coverage', s.title, 'Enemy coverage %', s.outcome.caveats.join(' '),
      ...s.outcome.enemyCoverage.map((r) => (r.total != null && r.total > 0 ? `${r.pct ?? 0}% (${r.modeled ?? 0}/${r.total})` : '—')),
    ]));
    for (const row of view.secondary) {
      lines.push(csvLine(['Additional metrics', s.title, row.label, row.groupLabel, ...names.map((_, i) => reportCellText(row, i, includeDeltas))]));
    }
    if (s.sources && s.sources.rows.length > 0) {
      for (const row of s.sources.rows) {
        lines.push(csvLine([
          'Damage by source', s.title, `${row.source} (${sourceKindLabel(row.kind)})`, '',
          ...names.map((_, i) => {
            const cell = row.cells[i];
            return cell ? `${fmtDamage(cell.amount)} (${cell.pct}%)` : '—';
          }),
        ]));
      }
      lines.push(csvLine(['Damage by source', s.title, 'Total', '', ...names.map((_, i) => fmtDamage(s.sources?.totals[i] ?? 0))]));
    }
  }

  // Once-only sections
  if (input.coverage && input.coverage.length > 0) {
    lines.push(csvLine(['Coverage', '', 'Modeled coverage %', '', ...input.coverage.map((c) => (c.pct != null ? `${c.pct}%` : '—'))]));
    lines.push(csvLine(['Coverage', '', 'Modeled / total effects', '', ...input.coverage.map((c) => (c.total != null ? `${c.modeled ?? 0}/${c.total}` : '—'))]));
    lines.push(csvLine(['Coverage', '', 'Unmodeled effects', '', ...input.coverage.map((c) => (c.unmodeled.length ? c.unmodeled.join('; ') : '—'))]));
  }
  if (input.teamRows && input.teamRows.length > 0) {
    for (const row of input.teamRows) {
      lines.push(csvLine(['Team & plan', '', row.label, '', ...names.map((_, i) => row.values[i] ?? '—')]));
    }
  }
  if (input.diffLines && input.diffLines.length > 0) {
    for (const line of input.diffLines) lines.push(csvLine(['Differences vs starting build', '', line, '', ...pad(names.length)]));
  }
  if (input.notes && input.notes.length > 0) {
    for (const note of input.notes) lines.push(csvLine(['Notes', '', note, '', ...pad(names.length)]));
  }
  return `${lines.join('\r\n')}\r\n`;
}

import type { AppData, Build, DataIndexes } from '../types';
import { evaluateBuild } from './evaluate';
import {
  buildMetricRows,
  fmtDamage,
  leadSummaryText,
  summarizeLeads,
  type LeadSummary,
  type MetricDelta,
  type MetricDir,
  type MetricRow,
} from '../compareReport';
import type { SimOptions, SimResult } from './types';
import { sharedBuildsOf } from '../sharedBuilds';

export interface MadeBuildOption {
  key: string;
  label: string;
  group: 'original' | 'saved' | 'shared';
  build: Build;
  /** Shared library record id for approved shared builds (not needed when embedded). */
  sharedRecordId?: string;
  subtitle: string;
}

function cloneBuild(build: Build): Build {
  return JSON.parse(JSON.stringify(build)) as Build;
}

/** All made-build comparison choices: Original (source snapshot), Saved builds, approved Shared builds. */
export function madeBuildOptions(sourceBuild: Build, savedBuilds: Build[], data: AppData): MadeBuildOption[] {
  const out: MadeBuildOption[] = [];
  const sourceId = sourceBuild?.id ?? null;
  out.push({
    key: `original:${sourceId ?? 'build'}`,
    label: sourceBuild.name?.trim() || 'Original build',
    group: 'original',
    build: cloneBuild(sourceBuild),
    subtitle: 'Source build (snapshot)',
  });
  const seenSaved = new Set<string>();
  for (const b of savedBuilds ?? []) {
    if (!b || !b.id || seenSaved.has(b.id)) continue;
    seenSaved.add(b.id);
    out.push({
      key: `saved:${b.id}`,
      label: b.name?.trim() || 'Untitled build',
      group: 'saved',
      build: cloneBuild(b),
      subtitle: b.id === sourceId ? 'Saved build · same as source' : 'Saved build',
    });
  }
  for (const rec of sharedBuildsOf(data)) {
    const build = cloneBuild({
      ...rec.build,
      name: rec.buildName || rec.build?.name || rec.name,
      originSharedId: rec.id,
    });
    out.push({
      key: `shared:${rec.id}`,
      label: rec.name?.trim() || build.name || 'Shared build',
      group: 'shared',
      build,
      sharedRecordId: rec.id,
      subtitle: `Approved shared build${rec.author ? ` · ${rec.author}` : ''}${rec.experimental ? ' · experimental' : ''}`,
    });
  }
  return out;
}

export interface MadeBuildComparisonRow {
  key: string;
  label: string;
  group: string;
  groupLabel: string;
  dir: MetricDir;
  grade: string;
  candidateRaw: number | null;
  madeRaw: number | null;
  candidateText: string;
  madeText: string;
  delta: MetricDelta | null;
}

export interface MadeBenchmarkComparison {
  id: 'dummy' | 'enemy';
  label: string;
  isClear: boolean;
  candidate: SimResult;
  made: SimResult;
  rows: MadeBuildComparisonRow[];
  compactRows: MadeBuildComparisonRow[];
  leads: LeadSummary;
  leadText: string;
  candidateLeads: number;
  madeLeads: number;
  ties: number;
  na: number;
}

export interface MadeBuildComparison {
  dummy: MadeBenchmarkComparison;
  enemy: MadeBenchmarkComparison;
  verdict: {
    winner: 'candidate' | 'made' | 'tie';
    candidateLeads: number;
    madeLeads: number;
    ties: number;
    text: string;
  };
}

const COMPACT_KEYS = new Set([
  'exp', 'ttk', 'clear', 'raw', 'overkill', 'surv', 'hpLeft', 'deaths', 'consist', 'speed', 'heal', 'taken', 'enemyHp',
]);

function toComparisonRow(row: MetricRow): MadeBuildComparisonRow {
  const cand = row.cells[0];
  const made = row.cells[1];
  return {
    key: row.key,
    label: row.label,
    group: row.group,
    groupLabel: row.groupLabel,
    dir: row.dir,
    grade: row.grade,
    candidateRaw: cand?.raw ?? null,
    madeRaw: made?.raw ?? null,
    candidateText: cand?.text ?? '—',
    madeText: made?.text ?? '—',
    delta: made?.delta ?? null,
  };
}

function compareBenchmark(args: {
  id: 'dummy' | 'enemy';
  label: string;
  isClear: boolean;
  horizon: number;
  candidate: SimResult;
  made: SimResult;
  candidateName: string;
  madeName: string;
}): MadeBenchmarkComparison {
  const { id, label, isClear, horizon, candidate, made } = args;
  const columns: { key: string; name: string; result: SimResult | null; error: string | null; empty: boolean }[] = [
    { key: 'candidate', name: args.candidateName, result: candidate, error: null, empty: false },
    { key: 'made', name: args.madeName, result: made, error: null, empty: false },
  ];
  const rawRows = buildMetricRows(columns, { isClear, horizon });
  const rows = rawRows.map(toComparisonRow);
  const leads = summarizeLeads(rawRows, 2);
  const leadText = leadSummaryText(leads, [args.candidateName, args.madeName]);
  const compactRows = rows.filter((r) => COMPACT_KEYS.has(r.key)).slice(0, 12);
  return {
    id,
    label,
    isClear,
    candidate,
    made,
    rows,
    compactRows: compactRows.length > 0 ? compactRows : rows.slice(0, 8),
    leads,
    leadText,
    candidateLeads: leads.leads[0] ?? 0,
    madeLeads: leads.leads[1] ?? 0,
    ties: leads.ties[0] ?? 0,
    na: leads.na,
  };
}

/**
 * Compare two already-evaluated SimResults under the dummy and enemy-attack benchmarks using raw
 * Compare metrics (optimizer weights are never applied to either build). Deltas are relative to
 * the optimized candidate column.
 */
export function compareMadeBuildResults(args: {
  candidateName: string;
  madeName: string;
  dummyOptions: SimOptions;
  enemyOptions: SimOptions;
  dummyCandidate: SimResult;
  dummyMade: SimResult;
  enemyCandidate: SimResult;
  enemyMade: SimResult;
}): MadeBuildComparison {
  const dummy = compareBenchmark({
    id: 'dummy',
    label: 'Training Dummy benchmark',
    isClear: false,
    horizon: args.dummyOptions.horizon,
    candidate: args.dummyCandidate,
    made: args.dummyMade,
    candidateName: args.candidateName,
    madeName: args.madeName,
  });
  const enemy = compareBenchmark({
    id: 'enemy',
    label: 'Enemy attack benchmark',
    isClear: true,
    horizon: args.enemyOptions.horizon,
    candidate: args.enemyCandidate,
    made: args.enemyMade,
    candidateName: args.candidateName,
    madeName: args.madeName,
  });
  const candidateLeads = dummy.candidateLeads + enemy.candidateLeads;
  const madeLeads = dummy.madeLeads + enemy.madeLeads;
  const ties = dummy.ties + enemy.ties;
  const total = candidateLeads + madeLeads + ties;
  let winner: 'candidate' | 'made' | 'tie' = 'tie';
  if (candidateLeads > madeLeads) winner = 'candidate';
  else if (madeLeads > candidateLeads) winner = 'made';
  else {
    const cSurv = args.enemyCandidate.expected.teamHpRemainingPct;
    const mSurv = args.enemyMade.expected.teamHpRemainingPct;
    if (Math.abs(cSurv - mSurv) > 0.05) winner = cSurv > mSurv ? 'candidate' : 'made';
    else {
      const cDmg = args.dummyCandidate.expected.totalDamage;
      const mDmg = args.dummyMade.expected.totalDamage;
      if (Math.abs(cDmg - mDmg) > 1e-6) winner = cDmg > mDmg ? 'candidate' : 'made';
    }
  }
  const verdictText = winner === 'candidate'
    ? `Optimized copy leads ${candidateLeads} of ${total} outcome metrics across both benchmarks (made build leads ${madeLeads}, ${ties} tied).`
    : winner === 'made'
      ? `Made build leads ${madeLeads} of ${total} outcome metrics across both benchmarks (optimized copy leads ${candidateLeads}, ${ties} tied).`
      : `Even on outcome leads (${candidateLeads}–${madeLeads}, ${ties} tied); see metric deltas per benchmark.`;
  return {
    dummy,
    enemy,
    verdict: { winner, candidateLeads, madeLeads, ties, text: verdictText },
  };
}

/** Evaluate both builds with the exact same snapshot-derived dummy + enemy benchmark options. */
export function evaluateMadeBuildComparison(args: {
  candidateBuild: Build;
  madeBuild: Build;
  candidateName: string;
  madeName: string;
  dummyOptions: SimOptions;
  enemyOptions: SimOptions;
  data: AppData;
  index: DataIndexes;
}): MadeBuildComparison {
  const { candidateBuild, madeBuild, dummyOptions, enemyOptions, data, index } = args;
  const evalOne = (build: Build, options: SimOptions) => evaluateBuild(build, data, index, options, 'optimizer');
  return compareMadeBuildResults({
    candidateName: args.candidateName,
    madeName: args.madeName,
    dummyOptions,
    enemyOptions,
    dummyCandidate: evalOne(candidateBuild, dummyOptions),
    dummyMade: evalOne(madeBuild, dummyOptions),
    enemyCandidate: evalOne(candidateBuild, enemyOptions),
    enemyMade: evalOne(madeBuild, enemyOptions),
  });
}

export { fmtDamage };

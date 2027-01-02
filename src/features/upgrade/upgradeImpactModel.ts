/**
 * Pure helpers for the Upgrade page impact visualisations.
 *
 * Everything is derived from real data: the shared deterministic evidence
 * calculation (default Training Dummy + Enemy attack benchmarks), party base
 * stats from effectiveBaseStats, and the before/after diff. Missing values stay
 * honest (null / em dash) instead of being invented.
 */
import type { AppData, Build, DataIndexes, SharedBuildEvidence } from '../../lib/types';
import { effectiveBaseStats } from '../../lib/build';
import { computeSimulatedEvidence } from '../../lib/communityEvidence';
import type { UpgradeDiff, UpgradeDiffKindKey } from './upgradeDiff';
import { diffFieldKind } from './upgradeDiff';

export interface UpgradeStatTotals {
  health: number;
  attack: number;
  intelligence: number;
  defense: number;
  speed: number;
  total: number;
  slots: number;
}

export type ImpactMetricKey =
  | 'score'
  | 'damage'
  | 'speed'
  | 'consistency'
  | 'survivability'
  | 'reliability'
  | 'control'
  | 'ttk'
  | 'enemyTtk';

export interface ImpactMetricDef {
  key: ImpactMetricKey;
  label: string;
  short: string;
  unit: '%' | 'turns' | 'number' | 'score' | 'control';
  higherIsBetter: boolean;
  /** True when the metric is naturally bounded 0–100 and can use direct bar widths. */
  boundedPct?: boolean;
}

export const IMPACT_METRICS: readonly ImpactMetricDef[] = [
  { key: 'score', label: 'Benchmark score', short: 'Score', unit: 'score', higherIsBetter: true, boundedPct: true },
  { key: 'damage', label: 'Dummy damage', short: 'Damage', unit: 'number', higherIsBetter: true },
  { key: 'ttk', label: 'Dummy TTK', short: 'TTK', unit: 'turns', higherIsBetter: false },
  { key: 'enemyTtk', label: 'Enemy clear turns', short: 'Clear', unit: 'turns', higherIsBetter: false },
  { key: 'speed', label: 'Speed', short: 'Speed', unit: 'number', higherIsBetter: true },
  { key: 'consistency', label: 'Consistency', short: 'Consistency', unit: '%', higherIsBetter: true, boundedPct: true },
  { key: 'survivability', label: 'Survivability', short: 'Survival', unit: '%', higherIsBetter: true, boundedPct: true },
  { key: 'reliability', label: 'Reliability', short: 'Reliability', unit: '%', higherIsBetter: true, boundedPct: true },
  { key: 'control', label: 'Control quality', short: 'Control', unit: 'control', higherIsBetter: true },
];

/** Metric rows shown as before/after comparison bars (score gauge and TTK live in scenario proof). */
export const IMPACT_BAR_METRICS: readonly ImpactMetricKey[] = [
  'damage',
  'speed',
  'consistency',
  'survivability',
  'reliability',
  'control',
];

export function emptyStatTotals(): UpgradeStatTotals {
  return { health: 0, attack: 0, intelligence: 0, defense: 0, speed: 0, total: 0, slots: 0 };
}

/** Sum effective base stats across filled party slots (same fusion averaging the simulator uses). */
export function partyBaseStats(build: Build, index: DataIndexes): UpgradeStatTotals {
  const totals = emptyStatTotals();
  for (const slot of build.party ?? []) {
    if (!slot?.creatureId) continue;
    const stats = effectiveBaseStats(slot, index);
    if (!stats) continue;
    totals.health += stats.health;
    totals.attack += stats.attack;
    totals.intelligence += stats.intelligence;
    totals.defense += stats.defense;
    totals.speed += stats.speed;
    totals.total += stats.total;
    totals.slots += 1;
  }
  return totals;
}

/** Deterministic default-scenario evidence (Training Dummy + Enemy attack benchmark). */
export function computeUpgradeEvidence(
  data: AppData,
  build: Build,
  index: DataIndexes,
  options: { cache?: boolean; generatedAt?: string } = {},
): SharedBuildEvidence | null {
  return computeSimulatedEvidence(data, build, { index, ...options });
}

/** Read one metric from a SharedBuildEvidence snapshot; null when unavailable. */
export function evidenceMetricValue(evidence: SharedBuildEvidence | null | undefined, key: ImpactMetricKey): number | null {
  if (!evidence) return null;
  switch (key) {
    case 'score':
      return typeof evidence.score === 'number' && Number.isFinite(evidence.score) ? evidence.score : null;
    case 'damage': {
      const v = evidence.dummy?.expectedDamage;
      return typeof v === 'number' && Number.isFinite(v) ? v : null;
    }
    case 'speed': {
      const v = evidence.dummy?.speed;
      return typeof v === 'number' && Number.isFinite(v) ? v : null;
    }
    case 'consistency': {
      const v = evidence.dummy?.consistencyPct;
      return typeof v === 'number' && Number.isFinite(v) ? v : null;
    }
    case 'survivability': {
      const v = evidence.enemy?.survivabilityPct;
      return typeof v === 'number' && Number.isFinite(v) ? v : null;
    }
    case 'reliability': {
      const v = evidence.enemy?.reliabilityPct;
      return typeof v === 'number' && Number.isFinite(v) ? v : null;
    }
    case 'control': {
      const v = evidence.enemy?.control;
      return typeof v === 'number' && Number.isFinite(v) ? v : null;
    }
    case 'ttk': {
      const v = evidence.dummy?.ttkTurns;
      return typeof v === 'number' && Number.isFinite(v) ? v : null;
    }
    case 'enemyTtk': {
      const v = evidence.enemy?.ttkTurns;
      return typeof v === 'number' && Number.isFinite(v) ? v : null;
    }
    default:
      return null;
  }
}

/** Compact human number for impact values (e.g. "1,240", "12.4k", "28.6M", "69.8T"). */
export function formatImpactNumber(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  const sign = value < 0 ? '−' : '';
  const units: [number, string][] = [
    [1e18, 'Qi'], [1e15, 'Qa'], [1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'k'],
  ];
  for (const [size, label] of units) {
    if (abs >= size) return `${sign}${trimNum(abs / size)}${label}`;
  }
  return `${sign}${Math.round(abs).toLocaleString('en-US')}`;
}

function trimNum(value: number): string {
  const abs = Math.abs(value);
  const digits = abs >= 100 ? 0 : abs >= 10 ? 1 : 2;
  return abs.toFixed(digits).replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1');
}

export function formatMetricValue(key: ImpactMetricKey, value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  switch (key) {
    case 'score':
      return value.toLocaleString('en-US', { maximumFractionDigits: 1 });
    case 'consistency':
    case 'survivability':
    case 'reliability':
      return `${value.toLocaleString('en-US', { maximumFractionDigits: 1 })}%`;
    case 'ttk':
    case 'enemyTtk':
      return `${value.toLocaleString('en-US', { maximumFractionDigits: 1 })}t`;
    case 'control':
      return value.toLocaleString('en-US', { maximumFractionDigits: 2 });
    default:
      return formatImpactNumber(value);
  }
}

export type ImpactDirection = 'up' | 'down' | 'flat';

export function deltaDirection(before: number | null, after: number | null, higherIsBetter: boolean): ImpactDirection {
  if (before == null || after == null) return 'flat';
  const diff = after - before;
  if (Math.abs(diff) < 1e-9) return 'flat';
  const good = higherIsBetter ? diff > 0 : diff < 0;
  return good ? 'up' : 'down';
}

/** Signed delta label for a metric. Units are suffix-based so changes read honestly. */
export function formatMetricDelta(key: ImpactMetricKey, before: number | null, after: number | null): string {
  if (before == null || after == null) return '—';
  const diff = after - before;
  if (Math.abs(diff) < 1e-9) return '±0';
  const sign = diff > 0 ? '+' : '−';
  const abs = Math.abs(diff);
  switch (key) {
    case 'score':
      return `${sign}${trimNum(abs)}`;
    case 'consistency':
    case 'survivability':
    case 'reliability':
      return `${sign}${trimNum(abs)}pt`;
    case 'ttk':
    case 'enemyTtk':
      return `${sign}${trimNum(abs)}t`;
    case 'control':
      return `${sign}${trimNum(abs)}`;
    default: {
      if (Math.abs(before) >= 1e-9) {
        const pct = (diff / Math.abs(before)) * 100;
        return `${sign}${Math.abs(pct).toLocaleString('en-US', { maximumFractionDigits: pct >= 10 || pct <= -10 ? 0 : 1 })}%`;
      }
      return `${sign}${formatImpactNumber(abs)}`;
    }
  }
}

/**
 * Bar width percentages for a before/after comparison. Bounded 0–100 metrics use direct
 * percentages; relative metrics normalise against the largest of before/after/target.
 */
export function impactBarWidths(
  key: ImpactMetricKey,
  before: number | null,
  after: number | null,
  target: number | null = null,
): { before: number; after: number; target: number | null } {
  const def = IMPACT_METRICS.find((m) => m.key === key);
  const bounded = def?.boundedPct === true;
  const clamp = (v: number) => Math.max(0, Math.min(100, Math.round(v * 10) / 10));
  if (bounded) {
    return {
      before: before == null ? 0 : clamp(before),
      after: after == null ? 0 : clamp(after),
      target: target == null ? null : clamp(target),
    };
  }
  const values = [before, after, target].filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0);
  const max = values.length > 0 ? Math.max(...values) : 0;
  if (max <= 0) return { before: 0, after: 0, target: null };
  return {
    before: before != null && before > 0 ? clamp((before / max) * 100) : 0,
    after: after != null && after > 0 ? clamp((after / max) * 100) : 0,
    target: target != null && target > 0 ? clamp((target / max) * 100) : null,
  };
}

/** Changed/total field counts per diff kind (all slots; respects current diff state). */
export interface DiffKindCount {
  key: UpgradeDiffKindKey;
  label: string;
  changed: number;
  total: number;
}

const KIND_LABELS: Record<UpgradeDiffKindKey, string> = {
  creature: 'Creatures',
  fusion: 'Fusion',
  traits: 'Traits',
  artifact: 'Artifacts',
  gems: 'Spell Gems',
  nether: 'Nether Stones',
  team: 'Team & rules',
  other: 'Other',
};

const KIND_ORDER: UpgradeDiffKindKey[] = ['creature', 'fusion', 'traits', 'artifact', 'gems', 'nether', 'team', 'other'];

export function diffKindCounts(diff: UpgradeDiff | null | undefined): DiffKindCount[] {
  if (!diff) return [];
  const buckets = new Map<UpgradeDiffKindKey, { changed: number; total: number }>();
  for (const slot of diff.slots) {
    for (const field of slot.fields) {
      const kind = diffFieldKind(field.key);
      const entry = buckets.get(kind) ?? { changed: 0, total: 0 };
      entry.total += 1;
      if (field.status !== 'unchanged') entry.changed += 1;
      buckets.set(kind, entry);
    }
  }
  return KIND_ORDER
    .map((key) => ({ key, label: KIND_LABELS[key], ...(buckets.get(key) ?? { changed: 0, total: 0 }) }))
    .filter((row) => row.total > 0);
}

export interface DiffSlotCount {
  key: string;
  label: string;
  changed: number;
  total: number;
}

/** Changed/total field counts per diff section (Slot I–VI + Team) for the heat strip. */
export function diffSlotCounts(diff: UpgradeDiff | null | undefined): DiffSlotCount[] {
  if (!diff) return [];
  return diff.slots.map((slot) => ({
    key: slot.key,
    label: slot.label,
    changed: slot.changed,
    total: slot.fields.length,
  }));
}

export interface StatDeltaRow {
  key: 'health' | 'attack' | 'intelligence' | 'defense' | 'speed';
  label: string;
  before: number;
  after: number;
  delta: number;
}

const STAT_ROWS: { key: StatDeltaRow['key']; label: string }[] = [
  { key: 'health', label: 'HP' },
  { key: 'attack', label: 'ATK' },
  { key: 'intelligence', label: 'INT' },
  { key: 'defense', label: 'DEF' },
  { key: 'speed', label: 'SPD' },
];

export function statDeltaRows(before: UpgradeStatTotals, after: UpgradeStatTotals): StatDeltaRow[] {
  return STAT_ROWS.map(({ key, label }) => ({
    key,
    label,
    before: before[key],
    after: after[key],
    delta: after[key] - before[key],
  }));
}

export function hasStatDeltas(rows: readonly StatDeltaRow[]): boolean {
  return rows.some((row) => row.delta !== 0);
}

export function formatStatNumber(value: number): string {
  return Number.isFinite(value) ? Math.round(value).toLocaleString('en-US') : '—';
}

/** True when the two evidence snapshots differ in at least one displayed value. */
export function evidenceDiffers(
  a: SharedBuildEvidence | null | undefined,
  b: SharedBuildEvidence | null | undefined,
): boolean {
  if (!a || !b) return false;
  if (a.score !== b.score) return true;
  return IMPACT_METRICS.some((m) => evidenceMetricValue(a, m.key) !== evidenceMetricValue(b, m.key));
}

// ---------------------------------------------------------------------------
// Plausibility / consistency sanity guards
// ---------------------------------------------------------------------------

/**
 * Broad plausibility bounds for the shared default-benchmark evidence (Lv 100,
 * 20-turn horizon, benchmark gear). They do not model a hard game cap; they only
 * catch simulation blow-ups (e.g. extreme stat-stacking anomalies) so the Upgrade
 * impact panel can hide misleading values instead of rendering impossible deltas.
 */
export const IMPACT_PLAUSIBILITY = {
  maxExpectedDamage: 1e12,
  maxSpeed: 1e6,
  maxTurns: 100,
  maxControl: 3,
  maxPercent: 100,
  maxScore: 100,
  /** Cross-snapshot ratio beyond which one run is treated as an extreme outlier. */
  maxSnapshotRatio: 1e5,
} as const;

function finiteOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Per-snapshot sanity issues for one SharedBuildEvidence result (empty when plausible). */
export function assessEvidenceSanity(
  evidence: SharedBuildEvidence | null | undefined,
  label = 'build',
): string[] {
  if (!evidence) return [`${label}: benchmark evidence unavailable`];
  const issues: string[] = [];
  const damage = finiteOrNull(evidence.dummy?.expectedDamage);
  if (damage == null) issues.push(`${label}: dummy damage is missing or not finite`);
  else if (damage < 0 || damage > IMPACT_PLAUSIBILITY.maxExpectedDamage) {
    issues.push(`${label}: dummy damage is outside the default-benchmark plausibility range`);
  }
  const speed = finiteOrNull(evidence.dummy?.speed);
  if (speed == null) issues.push(`${label}: speed is missing or not finite`);
  else if (speed < 0 || speed > IMPACT_PLAUSIBILITY.maxSpeed) {
    issues.push(`${label}: speed is outside the default-benchmark plausibility range`);
  }
  const pctFields: [string, number | undefined][] = [
    ['consistency', evidence.dummy?.consistencyPct],
    ['survivability', evidence.enemy?.survivabilityPct],
    ['reliability', evidence.enemy?.reliabilityPct],
  ];
  for (const [name, raw] of pctFields) {
    const value = finiteOrNull(raw);
    if (value == null || value < 0 || value > IMPACT_PLAUSIBILITY.maxPercent + 0.5) {
      issues.push(`${label}: ${name} is outside the 0–100% range`);
    }
  }
  const control = finiteOrNull(evidence.enemy?.control);
  if (control == null || control < 0 || control > IMPACT_PLAUSIBILITY.maxControl + 0.01) {
    issues.push(`${label}: control quality is outside the 0–3 range`);
  }
  if (evidence.score != null) {
    const score = finiteOrNull(evidence.score);
    if (score == null || score < 0 || score > IMPACT_PLAUSIBILITY.maxScore + 0.5) {
      issues.push(`${label}: benchmark score is outside the 0–100 range`);
    }
  }
  for (const raw of [evidence.dummy?.ttkTurns, evidence.enemy?.ttkTurns]) {
    if (raw == null) continue;
    const turns = finiteOrNull(raw);
    if (turns == null || turns < 0 || turns > IMPACT_PLAUSIBILITY.maxTurns) {
      issues.push(`${label}: turns-to-clear is outside the expected horizon range`);
      break;
    }
  }
  return issues;
}

export interface ImpactComparisonSanity {
  ok: boolean;
  issues: string[];
}

/**
 * Validate all snapshots used in one impact comparison. All of them are evaluated with the
 * same shared default-benchmark scope; this guard rejects non-finite values, out-of-range
 * metrics and extreme cross-snapshot outliers before they reach the UI.
 */
export function assessImpactComparison(
  snapshots: readonly { label: string; evidence: SharedBuildEvidence | null | undefined }[],
): ImpactComparisonSanity {
  const issues: string[] = [];
  for (const snapshot of snapshots) {
    issues.push(...assessEvidenceSanity(snapshot.evidence, snapshot.label));
  }
  if (issues.length > 0) return { ok: false, issues: [...new Set(issues)] };

  const ratioFields: { key: ImpactMetricKey; label: string; field: string }[] = [
    { key: 'damage', label: 'Dummy damage', field: 'expected damage' },
    { key: 'speed', label: 'Speed', field: 'speed' },
  ];
  for (const { key, label } of ratioFields) {
    const values = snapshots
      .map((s) => evidenceMetricValue(s.evidence, key))
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0);
    if (values.length < 2) continue;
    const max = Math.max(...values);
    const min = Math.min(...values);
    if (min > 0 && max / min > IMPACT_PLAUSIBILITY.maxSnapshotRatio) {
      issues.push(`${label} differs by an implausible ratio between compared snapshots`);
    }
  }
  return { ok: issues.length === 0, issues: [...new Set(issues)] };
}

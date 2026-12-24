import type { AppData, Build, DataIndexes } from '../types';
import { buildContentFingerprint } from '../compare';
import {
  buildMetricRows,
  leadSummaryText,
  summarizeLeads,
  type CompareColumn,
  type LeadSummary,
  type MetricRow,
} from '../compareReport';
import { ASSUMPTION_LINES } from './assumptions';
import { deriveParty } from './derive';
import { simulate } from './engine';
import { debuffsAppliedFrom } from './optimizerBenchmarks';
import { eventCountsOf } from './metrics';
import { evaluateObjective, normalizeObjectiveMode, normalizeSurvivalTurns, prepareOptionsForObjective } from './objectives';
import type { CompareMetricProfile } from './compareScenarios';
import type { CoverageSummary, RngMode, SimMetrics, SimOptions, SimResult } from './types';

// ---------------------------------------------------------------------------
// Evaluation (lightweight, cached, deterministic, error-isolated)
// ---------------------------------------------------------------------------

export const COMPARE_EVAL_SEED_KEY = 'compare';

export interface CompareEvalOutcome {
  result: SimResult | null;
  error: string | null;
  empty: boolean;
}

export function compareBuildHasCreatures(build: Build | null | undefined): boolean {
  return (build?.party ?? []).some((slot) => !!slot?.creatureId);
}

/** Canonical options signature used by the compare evaluation cache (normalized, stable key order). */
export function compareOptionsSignature(options: SimOptions): string {
  const baseline = options.baseline ?? { guildBonuses: false, mastery: false, knowledge: false, personality: false };
  const dummy = options.dummy ?? { hp: null, defense: null };
  const encounter = options.encounter ?? null;
  return JSON.stringify([
    options.level,
    options.horizon,
    options.scenario,
    options.scenarioId ?? null,
    options.gearMode,
    [!!baseline.guildBonuses, !!baseline.mastery, !!baseline.knowledge, !!baseline.personality],
    [dummy.hp ?? null, dummy.defense ?? null],
    options.realmDepth,
    options.enemyLevel ?? null,
    options.difficulty ?? 0,
    options.instability ?? 0,
    normalizeObjectiveMode(options.objective),
    normalizeSurvivalTurns(options.survivalTurns),
    encounter
      ? {
        label: encounter.label ?? null,
        waves: (encounter.waves ?? []).map((wave) => (wave ?? []).map((enemy) => ({
          c: enemy.creatureId ?? null,
          f: enemy.fusionId ?? null,
          t: enemy.traitIds ?? [],
          g: (enemy.gems ?? []).map((gem) => ({ s: gem.spellId, t: gem.tier, p: gem.propertyIds ?? [] })),
          l: enemy.level ?? null,
          sc: enemy.statScale ?? 1,
          b: enemy.isBoss === true,
          lb: enemy.label ?? null,
          ps: enemy.proxyStats ?? null,
          pc: enemy.proxyClass ?? null,
          at: enemy.artifactTier ?? null,
        }))),
      }
      : null,
  ]);
}

/** Cache key for a compare evaluation (fingerprint + build id + normalized options + seed key). */
export function compareEvalCacheKey(
  build: Build | null | undefined,
  options: SimOptions,
  seedKey: string = COMPARE_EVAL_SEED_KEY,
): string {
  return `${seedKey}|${build?.id ?? 'unknown'}|${buildContentFingerprint(build)}|${compareOptionsSignature(options)}`;
}

let compareEvalCaches = new WeakMap<object, Map<string, CompareEvalOutcome>>();

function evalCacheFor(index: DataIndexes): Map<string, CompareEvalOutcome> {
  let cache = compareEvalCaches.get(index as object);
  if (!cache) {
    cache = new Map<string, CompareEvalOutcome>();
    compareEvalCaches.set(index as object, cache);
  }
  if (cache.size > 6000) cache.clear();
  return cache;
}

/** Return a cached compare evaluation if present (does not compute). */
export function getCachedCompareEvaluation(
  build: Build | null | undefined,
  data: AppData,
  index: DataIndexes,
  options: SimOptions,
  seedKey: string = COMPARE_EVAL_SEED_KEY,
): CompareEvalOutcome | null {
  if (!build) return null;
  const cache = compareEvalCaches.get(index as object);
  if (!cache) return null;
  return cache.get(compareEvalCacheKey(build, options, seedKey)) ?? null;
}

/** Clear cached evaluations (all indexes, or just one index). Mainly for tests. */
export function clearCompareEvaluationCache(index?: DataIndexes): void {
  if (index) compareEvalCaches.delete(index as object);
  else compareEvalCaches = new WeakMap<object, Map<string, CompareEvalOutcome>>();
}

/** Expose cache size for tests/diagnostics. */
export function compareEvaluationCacheSize(index: DataIndexes): number {
  return compareEvalCaches.get(index as object)?.size ?? 0;
}

/**
 * The engine clones ally FighterState by reference to `ref.traitModels`; a grant-trait action can
 * push a temporary stub into that array and poison later runs on the same DerivedParty. Clone the
 * derived party with fresh trait-model arrays per simulation run (same fix as optimizerBenchmarks).
 */
function cloneDerivedForSimulation(derived: ReturnType<typeof deriveParty>): ReturnType<typeof deriveParty> {
  const cloneFighter = <T extends { traitModels?: unknown[] }>(f: T): T => ({
    ...f,
    ...(Array.isArray(f.traitModels) ? { traitModels: [...f.traitModels] } : {}),
  });
  return {
    ...derived,
    allies: derived.allies.map(cloneFighter),
    enemyTemplates: derived.enemyTemplates.map(cloneFighter),
    enemyWaves: derived.enemyWaves.map((w) => ({
      ...w,
      enemies: (w.enemies ?? []).map(cloneFighter),
    })),
  };
}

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

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err || 'Unknown evaluation error');
}

/**
 * Evaluate a build for one compare scenario. Lightweight mode skips log formatting only; all
 * numeric metrics, coverage, bounds and assumptions match `evaluateBuild` with the same seed.
 * Results are cached per data index keyed by build content fingerprint + build id + normalized
 * options + seed key. Errors and empty builds are isolated per build/scenario.
 */
export function evaluateCompareBuild(
  build: Build,
  data: AppData,
  index: DataIndexes,
  options: SimOptions,
  seedKey: string = COMPARE_EVAL_SEED_KEY,
): CompareEvalOutcome {
  const cache = evalCacheFor(index);
  const key = compareEvalCacheKey(build, options, seedKey);
  const cached = cache.get(key);
  if (cached) return cached;

  try {
    if (!compareBuildHasCreatures(build)) {
      const empty: CompareEvalOutcome = { result: null, error: null, empty: true };
      cache.set(key, empty);
      return empty;
    }
    const prepared = prepareOptionsForObjective(options);
    const derived = deriveParty(build, data, index, prepared);
    const quickOptions: SimOptions = derived.options.lightweight
      ? derived.options
      : { ...derived.options, lightweight: true };
    const quickDerived: typeof derived = derived.options.lightweight ? derived : { ...derived, options: quickOptions };
    const seed = `${seedKey}|${build.id}`;
    const run = (rng: RngMode): SimMetrics => simulate(
      cloneDerivedForSimulation(quickDerived),
      data,
      index,
      rng,
      seed,
      true,
    ).metrics;
    const expected = run('expected');
    const best = run('best');
    const worst = run('worst');
    // Same objective evaluation path as evaluateBuild/Numbers for identical options.
    const objectiveEvaluation = evaluateObjective({
      options: prepared,
      resolved: derived.resolvedScenario,
      metrics: expected,
    });
    const result: SimResult = {
      expected,
      best,
      worst,
      bounds: { low: worst.totalDamage, high: best.totalDamage },
      coverage: derived.coverage,
      enemyCoverage: derived.enemyCoverage,
      assumptions: buildAssumptions(derived),
      options: prepared,
      outcome: expected.outcome,
      objectiveEvaluation,
    };
    const outcome: CompareEvalOutcome = { result, error: null, empty: false };
    cache.set(key, outcome);
    return outcome;
  } catch (err) {
    const outcome: CompareEvalOutcome = { result: null, error: errorMessage(err), empty: false };
    cache.set(key, outcome);
    return outcome;
  }
}

// ---------------------------------------------------------------------------
// Metric profiles
// ---------------------------------------------------------------------------

/** Primary (scenario-focus) outcome metrics in priority order per profile. */
export const COMPARE_PROFILE_PRIMARY_KEYS: Record<CompareMetricProfile, string[]> = {
  dummy: ['exp', 'ttk', 'cons', 'speed'],
  'enemy-attack': ['surv', 'deaths', 'cons', 'ttk', 'enemyHp', 'exp', 'raw', 'overkill', 'taken', 'heal', 'waves'],
  clear: ['ttk', 'waves', 'enemyHp', 'surv', 'deaths', 'cons', 'exp', 'raw', 'overkill', 'taken', 'heal', 'speed'],
};

/** Two headline numbers shown per profile in the overview matrix. */
export const COMPARE_PROFILE_KEY_NUMBERS: Record<CompareMetricProfile, string[]> = {
  dummy: ['exp', 'ttk'],
  'enemy-attack': ['surv', 'deaths'],
  clear: ['ttk', 'enemyHp'],
};

/** Dummy-profile metrics hidden from the focus table (no enemy turns make them trivial). */
export const DUMMY_HIDDEN_METRIC_KEYS: readonly string[] = ['surv', 'taken', 'deaths'];

export const COMPARE_PROFILE_NOTES: Record<CompareMetricProfile, string[]> = {
  dummy: [
    'Survival metrics (Team HP left, Damage taken, Deaths) are hidden and excluded from this scenario’s verdict: the training dummy takes no turns.',
    'Scenario focus metrics: Expected damage, Turns to kill, Consistency and Average party Speed.',
  ],
  'enemy-attack': [
    'Scenario focus metrics: Team HP left, Deaths, Consistency, Turns to clear, Enemy HP left, Damage to clear, Raw damage, Overkill, Damage taken, Healing done and Waves cleared (when present).',
  ],
  clear: [
    'Scenario focus metrics: Turns to clear, Waves cleared (when present), Enemy HP left, Team HP left, Deaths, Consistency, Damage to clear, Raw damage, Overkill, Damage taken, Healing done and Average party Speed.',
  ],
};

export interface CompareMetricView {
  profile: CompareMetricProfile;
  /** Profile-focus rows in priority order (also the rows that count toward the scenario verdict). */
  primary: MetricRow[];
  /** Remaining visible rows in canonical order ("More metrics"). */
  secondary: MetricRow[];
  /** Rows hidden for this profile (dummy survival metrics). */
  hidden: MetricRow[];
  /** Primary outcome rows that actually count toward leads/ties/Pareto. */
  scored: MetricRow[];
  notes: string[];
}

function outcomeRows(rows: MetricRow[]): MetricRow[] {
  return rows.filter((row) => row.grade === 'outcome' && row.dir !== 'none');
}

export function profileMetricView(rows: MetricRow[], profile: CompareMetricProfile): CompareMetricView {
  const byKey = new Map(rows.map((row) => [row.key, row]));
  const hiddenKeys = profile === 'dummy' ? new Set(DUMMY_HIDDEN_METRIC_KEYS) : new Set<string>();
  const hidden = rows.filter((row) => hiddenKeys.has(row.key));
  const hiddenSet = new Set(hidden.map((row) => row.key));
  const primary: MetricRow[] = [];
  const primaryKeys = new Set<string>();
  for (const key of COMPARE_PROFILE_PRIMARY_KEYS[profile]) {
    if (hiddenKeys.has(key) || primaryKeys.has(key)) continue;
    const row = byKey.get(key);
    if (!row) continue;
    primaryKeys.add(key);
    primary.push(row);
  }
  const secondary = rows.filter((row) => !primaryKeys.has(row.key) && !hiddenSet.has(row.key));
  const scored = outcomeRows(primary);
  return {
    profile,
    primary,
    secondary,
    hidden,
    scored,
    notes: [...(COMPARE_PROFILE_NOTES[profile] ?? [])],
  };
}

export function keyNumberRowsForProfile(rows: MetricRow[], profile: CompareMetricProfile): MetricRow[] {
  const byKey = new Map(rows.map((row) => [row.key, row]));
  const out: MetricRow[] = [];
  for (const key of COMPARE_PROFILE_KEY_NUMBERS[profile]) {
    const row = byKey.get(key);
    if (row) out.push(row);
  }
  if (out.length < 2) {
    for (const key of COMPARE_PROFILE_PRIMARY_KEYS[profile]) {
      if (out.length >= 2) break;
      const row = byKey.get(key);
      if (row && !out.includes(row)) out.push(row);
    }
  }
  return out.slice(0, 2);
}

// ---------------------------------------------------------------------------
// Scenario outcomes (Best / Best · tied / Pareto / Dominated)
// ---------------------------------------------------------------------------

export type CompareOutcomeStatus =
  | 'best'
  | 'best-tied'
  | 'pareto'
  | 'dominated'
  | 'only'
  | 'empty'
  | 'error'
  | 'pending';

export const COMPARE_OUTCOME_LABELS: Record<CompareOutcomeStatus, string> = {
  best: 'Best',
  'best-tied': 'Best · tied',
  pareto: 'Pareto',
  dominated: 'Dominated',
  only: 'Only build',
  empty: 'No creatures',
  error: 'Error',
  pending: 'Evaluating…',
};

export interface CompareOutcomeKeyNumber {
  key: string;
  label: string;
  text: string;
}

export interface CompareOutcomeCell {
  index: number;
  status: CompareOutcomeStatus;
  label: string;
  pareto: boolean;
  leads: number;
  ties: number;
  na: number;
  comparable: number;
  dominatedBy: number[];
  keyNumbers: CompareOutcomeKeyNumber[];
}

export interface CompareEnemyCoverageRow {
  index: number;
  name: string;
  pct: number | null;
  modeled: number | null;
  total: number | null;
  unmodeled: string[];
}

export interface CompareScenarioOutcome {
  pickKey: string;
  title: string;
  profile: CompareMetricProfile;
  /** Column display names aligned with cell indexes. */
  names: string[];
  metricView: CompareMetricView;
  leadSummary: LeadSummary;
  leadText: string;
  verdictText: string;
  rationale: string[];
  cells: CompareOutcomeCell[];
  comparableEntries: number;
  validIndices: number[];
  pending: boolean;
  caveats: string[];
  enemyCoverage: CompareEnemyCoverageRow[];
  mechanisms: { index: number; counts: CompareMechanismCounts }[];
  keyNumbers: CompareOutcomeKeyNumber[][];
}

function finiteRaw(row: MetricRow, index: number): number | null {
  const v = row.cells[index]?.raw;
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function isBetterThan(dir: MetricRow['dir'], a: number, b: number): boolean {
  if (dir === 'max') return a > b;
  if (dir === 'min') return a < b;
  return false;
}

function computeDominatedBy(scored: MetricRow[], validIndices: number[]): Map<number, number[]> {
  const out = new Map<number, number[]>();
  for (const i of validIndices) out.set(i, []);
  for (const i of validIndices) {
    for (const j of validIndices) {
      if (i === j) continue;
      let compared = 0;
      let strict = false;
      let noWorse = true;
      for (const row of scored) {
        const ri = finiteRaw(row, i);
        const rj = finiteRaw(row, j);
        if (ri == null || rj == null) continue;
        compared += 1;
        if (isBetterThan(row.dir, ri, rj)) strict = true;
        else if (isBetterThan(row.dir, rj, ri)) { noWorse = false; break; }
      }
      if (compared > 0 && strict && noWorse) {
        out.get(j)!.push(i);
      }
    }
  }
  return out;
}

function keyNumbersForColumns(
  rows: MetricRow[],
  profile: CompareMetricProfile,
  columns: CompareColumn[],
): CompareOutcomeKeyNumber[][] {
  const keyRows = keyNumberRowsForProfile(rows, profile);
  return columns.map((col, ci) => keyRows.map((row) => ({
    key: row.key,
    label: row.label,
    text: col.result ? (row.cells[ci]?.text ?? '—') : (col.error ? 'Error' : '—'),
  })));
}

function buildRationale(args: {
  profile: CompareMetricProfile;
  view: CompareMetricView;
  columns: CompareColumn[];
  names: string[];
  validIndices: number[];
}): string[] {
  const { view, columns, names, validIndices, profile } = args;
  const out: string[] = [];
  const push = (text: string) => { if (text && !out.includes(text)) out.push(text); };
  const textOf = (row: MetricRow, i: number) => row.cells[i]?.text ?? '—';
  const runnerUpFor = (row: MetricRow, bestIndex: number): { index: number; text: string } | null => {
    let runner: { index: number; text: string } | null = null;
    const bestRaw = finiteRaw(row, bestIndex);
    if (bestRaw == null) return null;
    for (const i of validIndices) {
      if (i === bestIndex) continue;
      const raw = finiteRaw(row, i);
      if (raw == null) continue;
      if (!runner) { runner = { index: i, text: textOf(row, i) }; continue; }
      const runnerRaw = finiteRaw(row, runner.index);
      if (runnerRaw == null) { runner = { index: i, text: textOf(row, i) }; continue; }
      if (row.dir === 'max' ? raw > runnerRaw : row.dir === 'min' ? raw < runnerRaw : false) {
        runner = { index: i, text: textOf(row, i) };
      }
    }
    return runner;
  };

  if (validIndices.length >= 2) {
    let leadBullets = 0;
    for (const row of view.scored) {
      if (!row.comparable || row.bestIndices.length === 0) continue;
      if (leadBullets >= 4) break;
      if (row.bestIndices.length > 1) {
        const tiedNames = row.bestIndices.map((i) => names[i] ?? `Build ${i + 1}`);
        push(`${tiedNames.join(' & ')} tie for best ${row.label} at ${textOf(row, row.bestIndices[0])}.`);
        leadBullets += 1;
      } else {
        const best = row.bestIndices[0];
        const runner = runnerUpFor(row, best);
        push(`${names[best] ?? `Build ${best + 1}`} leads ${row.label}: ${textOf(row, best)}${runner ? ` (next: ${names[runner.index] ?? `Build ${runner.index + 1}`} ${runner.text})` : ''}.`);
        leadBullets += 1;
      }
    }

    // Tradeoff bullets comparing a damage leader against a survival/consistency leader.
    const uniqueBestOf = (key: string): number | null => {
      const row = view.scored.find((r) => r.key === key) ?? null;
      if (!row || !row.comparable || row.bestIndices.length !== 1) return null;
      return row.bestIndices[0];
    };
    if (profile === 'dummy') {
      const dmgIdx = uniqueBestOf('exp');
      const consIdx = uniqueBestOf('cons');
      const consRow = view.scored.find((r) => r.key === 'cons');
      if (dmgIdx != null && consIdx != null && dmgIdx !== consIdx && consRow) {
        push(`Tradeoff: ${names[dmgIdx] ?? `Build ${dmgIdx + 1}`} leads damage while ${names[consIdx] ?? `Build ${consIdx + 1}`} has the higher floor (${textOf(consRow, consIdx)} consistency).`);
      }
    } else {
      const dmgIdx = uniqueBestOf('exp') ?? uniqueBestOf('raw');
      const survIdx = uniqueBestOf('surv');
      const survRow = view.scored.find((r) => r.key === 'surv');
      if (dmgIdx != null && survIdx != null && dmgIdx !== survIdx && survRow) {
        push(`Tradeoff: ${names[dmgIdx] ?? `Build ${dmgIdx + 1}`} leads damage while ${names[survIdx] ?? `Build ${survIdx + 1}`} keeps more team HP (${textOf(survRow, survIdx)} vs ${textOf(survRow, dmgIdx)}).`);
      }
    }
  }

  if (out.length === 0) {
    if (validIndices.length === 0) push('No build in this comparison could be evaluated for this scenario.');
    else if (validIndices.length === 1) push('Only one build evaluated — add another build to compare.');
    else push('No comparable focus outcome metrics across the evaluated builds.');
  }
  return out;
}

export function enemyCoverageRowsFrom(columns: CompareColumn[]): CompareEnemyCoverageRow[] {
  return columns.map((col, index) => {
    const cov = col.result?.enemyCoverage;
    if (!cov) return { index, name: col.name, pct: null, modeled: null, total: null, unmodeled: [] };
    const unmodeled = Array.isArray(cov.ignored) ? [...cov.ignored] : [];
    return {
      index,
      name: col.name,
      pct: finiteNumber(cov.pct),
      modeled: finiteNumber(cov.modeled),
      total: finiteNumber(cov.total),
      unmodeled,
    };
  });
}

function finiteNumber(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

export interface CompareMechanismCounts {
  debuffs: number;
  statusApplications: number;
  triggers: number;
  dodges: number;
  crits: number;
  resurrections: number;
  minions: number;
}

export const EMPTY_MECHANISM_COUNTS: CompareMechanismCounts = {
  debuffs: 0, statusApplications: 0, triggers: 0, dodges: 0, crits: 0, resurrections: 0, minions: 0,
};

/** Info-only mechanism counters from expected metrics (never scored). */
export function mechanismsFromMetrics(metrics: SimMetrics | null | undefined): CompareMechanismCounts {
  if (!metrics) return { ...EMPTY_MECHANISM_COUNTS };
  let debuffs = 0;
  try {
    debuffs = debuffsAppliedFrom(metrics);
  } catch {
    debuffs = 0;
  }
  const events = eventCountsOf(metrics);
  const nonNeg = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
  return {
    debuffs,
    statusApplications: events.statusApplications,
    triggers: events.triggers,
    dodges: events.dodges,
    crits: events.crits,
    resurrections: nonNeg(metrics.resurrections),
    minions: events.summons,
  };
}

export const MECHANISM_FIELDS: { key: keyof CompareMechanismCounts; label: string; title: string }[] = [
  { key: 'debuffs', label: 'Debuffs', title: 'Debuffs applied (info only — not scored)' },
  { key: 'statusApplications', label: 'Statuses', title: 'Status applications (info only — not scored)' },
  { key: 'triggers', label: 'Triggers', title: 'Triggers fired (info only — not scored)' },
  { key: 'dodges', label: 'Dodges', title: 'Dodges (info only — not scored)' },
  { key: 'crits', label: 'Crits', title: 'Critical hits (info only — not scored)' },
  { key: 'resurrections', label: 'Resurrections', title: 'Resurrections (info only — not scored)' },
  { key: 'minions', label: 'Minions', title: 'Minions summoned (info only — not scored)' },
];

export interface ComputeScenarioOutcomeArgs {
  pickKey: string;
  title: string;
  profile: CompareMetricProfile;
  rows: MetricRow[];
  columns: CompareColumn[];
  pendingIndices?: number[];
}

export function computeScenarioOutcome(args: ComputeScenarioOutcomeArgs): CompareScenarioOutcome {
  const { pickKey, title, profile, rows, columns } = args;
  const pendingIndices = (args.pendingIndices ?? []).filter((i) => i >= 0 && i < columns.length);
  const pendingSet = new Set(pendingIndices);
  const pending = pendingIndices.length > 0;
  const names = columns.map((c) => c.name);
  const view = profileMetricView(rows, profile);
  const keyNumbers = keyNumbersForColumns(rows, profile, columns);
  const enemyCoverage = enemyCoverageRowsFrom(columns);
  const mechanisms = columns.map((col, index) => ({ index, counts: mechanismsFromMetrics(col.result?.expected) }));

  const baseCells: CompareOutcomeCell[] = columns.map((col, index) => ({
    index,
    status: col.error ? 'error' : col.empty || !col.result ? 'empty' : 'pareto',
    label: col.error ? COMPARE_OUTCOME_LABELS.error : col.empty || !col.result ? COMPARE_OUTCOME_LABELS.empty : COMPARE_OUTCOME_LABELS.pareto,
    pareto: false,
    leads: 0,
    ties: 0,
    na: 0,
    comparable: 0,
    dominatedBy: [],
    keyNumbers: keyNumbers[index] ?? [],
  }));

  const caveats: string[] = [];
  for (const row of enemyCoverage) {
    if (row.total != null && row.total > 0) {
      const pct = row.pct ?? 0;
      if (pct < 100 || row.unmodeled.length > 0) {
        const unmodeled = row.unmodeled.length > 0 ? `; unmodeled enemy effects: ${row.unmodeled.slice(0, 4).join(', ')}${row.unmodeled.length > 4 ? ` +${row.unmodeled.length - 4} more` : ''}` : '';
        caveats.push(`Enemy coverage on ${row.name}: ${pct}% modeled (${row.modeled ?? 0}/${row.total})${unmodeled}.`);
      }
    }
  }

  if (pending) {
    for (const cell of baseCells) {
      cell.status = 'pending';
      cell.label = COMPARE_OUTCOME_LABELS.pending;
      cell.pareto = false;
    }
    return {
      pickKey, title, profile, names, metricView: view,
      leadSummary: { leads: columns.map(() => 0), ties: columns.map(() => 0), na: 0, comparable: 0, tiedMetrics: 0, totalOutcome: view.scored.length },
      leadText: '', verdictText: '', rationale: [], cells: baseCells,
      comparableEntries: 0, validIndices: [], pending: true, caveats, enemyCoverage, mechanisms, keyNumbers,
    };
  }

  const validIndices = columns
    .map((col, i) => (!pendingSet.has(i) && col.result && !col.error && !col.empty ? i : -1))
    .filter((i) => i >= 0);
  const summary = summarizeLeads(view.scored, columns.length);
  const dominatedBy = computeDominatedBy(view.scored, validIndices);

  if (validIndices.length === 0) {
    const cells = baseCells;
    return {
      pickKey, title, profile, names, metricView: view, leadSummary: summary, leadText: '',
      verdictText: 'No evaluated builds for this scenario.',
      rationale: buildRationale({ profile, view, columns, names, validIndices }),
      cells, comparableEntries: 0, validIndices, pending: false, caveats, enemyCoverage, mechanisms, keyNumbers,
    };
  }

  if (validIndices.length === 1) {
    const onlyIndex = validIndices[0];
    const cells = baseCells.map((cell) => {
      if (cell.index === onlyIndex) {
        return { ...cell, status: 'only' as const, label: COMPARE_OUTCOME_LABELS.only, pareto: true, leads: 0, ties: 0, na: summary.na, comparable: 0 };
      }
      return { ...cell, status: cell.status, pareto: false };
    });
    return {
      pickKey, title, profile, names, metricView: view, leadSummary: summary, leadText: '',
      verdictText: `${names[onlyIndex] ?? 'The only build'} is the only evaluated build in this scenario.`,
      rationale: buildRationale({ profile, view, columns, names, validIndices }),
      cells, comparableEntries: 1, validIndices, pending: false, caveats, enemyCoverage, mechanisms, keyNumbers,
    };
  }

  // Which entries are "Best" / "Best · tied": highest unique leads first, then shared best counts.
  const leadCounts = summary.leads;
  const tieCounts = summary.ties;
  const maxLeads = Math.max(...validIndices.map((i) => leadCounts[i] ?? 0));
  let bestStatus = new Map<number, 'best' | 'best-tied'>();
  if (maxLeads > 0) {
    const leaders = validIndices.filter((i) => (leadCounts[i] ?? 0) === maxLeads);
    for (const i of leaders) bestStatus.set(i, leaders.length === 1 ? 'best' : 'best-tied');
  } else if (summary.tiedMetrics > 0) {
    const maxTies = Math.max(...validIndices.map((i) => tieCounts[i] ?? 0));
    if (maxTies > 0) {
      const tiedLeaders = validIndices.filter((i) => (tieCounts[i] ?? 0) === maxTies);
      for (const i of tiedLeaders) bestStatus.set(i, 'best-tied');
    }
  }

  const cells = baseCells.map((cell) => {
    const i = cell.index;
    if (!validIndices.includes(i)) return cell;
    const dom = dominatedBy.get(i) ?? [];
    const pareto = dom.length === 0;
    const status: CompareOutcomeStatus = bestStatus.get(i) ?? (pareto ? 'pareto' : 'dominated');
    return {
      ...cell,
      status,
      label: COMPARE_OUTCOME_LABELS[status],
      pareto,
      leads: leadCounts[i] ?? 0,
      ties: tieCounts[i] ?? 0,
      na: summary.na,
      comparable: summary.comparable,
      dominatedBy: dom,
    };
  });

  const leadText = leadSummaryText(summary, names);
  const paretoNames = validIndices.filter((i) => cells[i]?.pareto).map((i) => names[i] ?? `Build ${i + 1}`);
  const dominatedNames = validIndices.filter((i) => cells[i]?.status === 'dominated').map((i) => names[i] ?? `Build ${i + 1}`);
  const bits: string[] = [];
  if (leadText) bits.push(leadText);
  if (paretoNames.length > 0) bits.push(`Pareto (not dominated): ${paretoNames.join(', ')}.`);
  if (dominatedNames.length > 0) bits.push(`Dominated on focus metrics: ${dominatedNames.join(', ')}.`);
  const verdictText = bits.join(' ');

  return {
    pickKey, title, profile, names, metricView: view, leadSummary: summary, leadText, verdictText,
    rationale: buildRationale({ profile, view, columns, names, validIndices }),
    cells, comparableEntries: validIndices.length, validIndices, pending: false, caveats, enemyCoverage, mechanisms, keyNumbers,
  };
}

/** Compare convenience: build metric rows + compute the scenario outcome. */
export function evaluateScenarioOutcome(args: {
  pickKey: string;
  title: string;
  profile: CompareMetricProfile;
  columns: CompareColumn[];
  horizon: number;
  isClear: boolean;
  pendingIndices?: number[];
}): { rows: MetricRow[]; outcome: CompareScenarioOutcome } {
  const rows = buildMetricRows(args.columns, { isClear: args.isClear, horizon: args.horizon });
  const outcome = computeScenarioOutcome({
    pickKey: args.pickKey,
    title: args.title,
    profile: args.profile,
    rows,
    columns: args.columns,
    pendingIndices: args.pendingIndices,
  });
  return { rows, outcome };
}

// ---------------------------------------------------------------------------
// Losing metrics + overall verdict
// ---------------------------------------------------------------------------

export interface CompareLosingMetric {
  scenarioKey: string;
  scenarioLabel: string;
  metricKey: string;
  metricLabel: string;
  valueText: string;
  bestText: string;
  bestNames: string[];
  isWorst: boolean;
}

/** Up to `limit` focus metrics where this build is not best, in scenario/focus priority order. */
export function losingMetricsForIndex(
  outcomes: CompareScenarioOutcome[],
  scenarioLabels: Record<string, string>,
  index: number,
  limit = 3,
): CompareLosingMetric[] {
  const out: CompareLosingMetric[] = [];
  for (const outcome of outcomes) {
    if (outcome.pending || outcome.comparableEntries < 2) continue;
    const cell = outcome.cells[index];
    if (!cell || cell.status === 'empty' || cell.status === 'error' || cell.status === 'pending' || cell.status === 'only') continue;
    for (const row of outcome.metricView.scored) {
      if (out.length >= limit) return out;
      if (!row.comparable || row.bestIndices.length === 0) continue;
      if (row.bestIndices.includes(index)) continue;
      const raw = finiteRaw(row, index);
      if (raw == null) continue;
      const validRaws = outcome.validIndices
        .map((i) => ({ i, raw: finiteRaw(row, i) }))
        .filter((x): x is { i: number; raw: number } => x.raw != null);
      if (validRaws.length < 2) continue;
      const worstVal = row.dir === 'max' ? Math.min(...validRaws.map((x) => x.raw)) : Math.max(...validRaws.map((x) => x.raw));
      const isWorst = raw === worstVal;
      out.push({
        scenarioKey: outcome.pickKey,
        scenarioLabel: scenarioLabels[outcome.pickKey] ?? outcome.title,
        metricKey: row.key,
        metricLabel: row.label,
        valueText: row.cells[index]?.text ?? '—',
        bestText: row.cells[row.bestIndices[0]]?.text ?? '—',
        bestNames: row.bestIndices.map((i) => outcome.names[i] ?? `Build ${i + 1}`),
        isWorst,
      });
    }
  }
  return out;
}

export interface CompareOverviewEntry {
  index: number;
  name: string;
  leadsIn: number;
  tiedIn: number;
  paretoIn: number;
  dominatedIn: number;
  onlyIn: number;
  notEvaluatedIn: number;
}

export interface CompareOverview {
  /** Scenarios with at least two evaluated builds (denominator for "leads in N of M scenarios"). */
  scenarioCount: number;
  totalScenarios: number;
  entries: CompareOverviewEntry[];
  leaderIndices: number[];
  leaderLeads: number;
  leaderTied: boolean;
  verdictText: string;
}

/** Overall verdict across scenarios: "leads in N of M scenarios" with ties wording (no opaque score). */
export function buildCompareOverview(outcomes: CompareScenarioOutcome[], names: string[]): CompareOverview {
  const scenarioCount = outcomes.filter((o) => !o.pending && o.comparableEntries >= 2).length;
  const entries: CompareOverviewEntry[] = names.map((name, index) => {
    const entry: CompareOverviewEntry = {
      index, name, leadsIn: 0, tiedIn: 0, paretoIn: 0, dominatedIn: 0, onlyIn: 0, notEvaluatedIn: 0,
    };
    for (const outcome of outcomes) {
      if (outcome.pending) { entry.notEvaluatedIn += 1; continue; }
      const cell = outcome.cells[index];
      if (!cell) { entry.notEvaluatedIn += 1; continue; }
      if (outcome.comparableEntries < 2) {
        if (cell.status === 'only') entry.onlyIn += 1;
        else if (cell.status === 'empty' || cell.status === 'error') entry.notEvaluatedIn += 1;
        continue;
      }
      if (cell.status === 'best') entry.leadsIn += 1;
      else if (cell.status === 'best-tied') entry.tiedIn += 1;
      else if (cell.status === 'pareto') entry.paretoIn += 1;
      else if (cell.status === 'dominated') entry.dominatedIn += 1;
      else if (cell.status === 'empty' || cell.status === 'error') entry.notEvaluatedIn += 1;
    }
    return entry;
  });

  const maxLeads = entries.reduce((m, e) => Math.max(m, e.leadsIn), 0);
  const leaderIndices = maxLeads > 0 ? entries.filter((e) => e.leadsIn === maxLeads).map((e) => e.index) : [];
  const leaderTied = leaderIndices.length > 1;
  let verdictText = '';
  if (outcomes.some((o) => o.pending)) {
    verdictText = 'Evaluating scenarios…';
  } else if (scenarioCount === 0) {
    verdictText = outcomes.length === 0
      ? 'No benchmark scenarios selected.'
      : 'Add at least two evaluated builds to compare scenario leaders.';
  } else if (maxLeads === 0) {
    const anyTies = entries.some((e) => e.tiedIn > 0);
    verdictText = anyTies
      ? `No build leads a scenario outright — top results are shared (Best · tied) across ${scenarioCount} scenario${scenarioCount === 1 ? '' : 's'}.`
      : `No build leads a scenario outright across ${scenarioCount} scenario${scenarioCount === 1 ? '' : 's'}.`;
  } else if (leaderIndices.length === 1) {
    const leader = entries[leaderIndices[0]];
    const tieNote = leader.tiedIn > 0 ? ` Also shares the top in ${leader.tiedIn} scenario${leader.tiedIn === 1 ? '' : 's'}.` : '';
    verdictText = `${leader.name} leads in ${leader.leadsIn} of ${scenarioCount} scenario${scenarioCount === 1 ? '' : 's'}.${tieNote}`;
  } else {
    const leaderNames = leaderIndices.map((i) => names[i] ?? `Build ${i + 1}`);
    verdictText = `Tied on scenario leads at ${maxLeads} of ${scenarioCount} scenario${scenarioCount === 1 ? '' : 's'}: ${leaderNames.join(', ')}.`;
  }

  return {
    scenarioCount,
    totalScenarios: outcomes.length,
    entries,
    leaderIndices,
    leaderLeads: maxLeads,
    leaderTied,
    verdictText,
  };
}

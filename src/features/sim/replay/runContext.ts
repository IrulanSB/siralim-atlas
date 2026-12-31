import type { AppData, Build, DataIndexes } from '../../../lib/types';
import { evaluateExpected } from '../../../lib/sim/evaluate';
import { scenarioDefIsSimulatable, type CompareScenarioPickSpec } from '../../../lib/sim/compareScenarios';
import type { SimMetrics, SimOptions } from '../../../lib/sim/types';
import {
  DIFFICULTY_DEFAULT,
  applyDifficultyOverride,
  describeDifficultySetting,
  difficultyOptions,
  normalizeDifficultySetting,
  resolveDifficultyApplication,
} from '../../../lib/sim/difficulty';
import {
  INSTABILITY_STATUS_LABEL,
  applyInstabilityOverride,
  describeInstability,
  instabilityOptions,
  normalizeInstabilityLevel,
  resolveInstabilityMetadata,
} from '../../../lib/sim/instability';
import {
  applyObjectiveOverride,
  evaluateObjective,
  normalizeObjectiveMode,
  normalizeSurvivalTurns,
  objectiveDescription,
  objectiveLabel,
  objectiveOptions,
  prepareOptionsForObjective,
} from '../../../lib/sim/objectives';
import {
  buildBenchmarkLadder,
  type BenchmarkLadder,
  type BenchmarkLadderCheck,
} from '../../../lib/sim/benchmarkLadder';
import { getCompareScenarioLibrary } from '../../../lib/sim/compareScenarios';

/* ==========================================================================
 * Run context / overrides / objective / benchmark ladder adapter.
 * Thin UI wrapper over the shared sim engine modules (difficulty, instability,
 * objectives, benchmarkLadder, metrics, buildContext).
 * ========================================================================== */

export type RunObjectiveMode = 'clear' | 'no-loss' | 'survival';

export interface RunEngineCapabilities {
  difficulty: boolean;
  objective: boolean;
  /** Instability 0–5 control exists; enemy fusion is a labeled approximation, Realm Property effects are not simulated. */
  instability: boolean;
  benchmarkLadder: boolean;
  buildContext: boolean;
}

export const RUN_ENGINE_CAPABILITIES: RunEngineCapabilities = {
  difficulty: true,
  objective: true,
  instability: true,
  benchmarkLadder: true,
  buildContext: true,
};

export const INSTABILITY_HONEST_STATE = `${INSTABILITY_STATUS_LABEL} — no flat enemy stat/level multiplier`;

export interface RunControlPatch {
  difficulty?: number;
  objective?: RunObjectiveMode;
  survivalTurns?: number;
  instability?: number;
}

export { difficultyOptions, describeDifficultySetting, instabilityOptions, objectiveOptions, objectiveDescription, objectiveLabel, describeInstability };

export function readRunControls(options: SimOptions): {
  difficulty: number;
  objective: RunObjectiveMode;
  survivalTurns: number;
  instability: number;
} {
  return {
    difficulty: normalizeDifficultySetting(options.difficulty ?? DIFFICULTY_DEFAULT),
    objective: normalizeObjectiveMode(options.objective),
    survivalTurns: normalizeSurvivalTurns(options.survivalTurns ?? options.horizon ?? 5),
    instability: normalizeInstabilityLevel(options.instability),
  };
}

/** Apply a run-control patch via the engine's pure option helpers. */
export function applyRunControlPatch(options: SimOptions, patch: RunControlPatch): SimOptions {
  let next = options;
  if (patch.difficulty != null) next = applyDifficultyOverride(next, patch.difficulty);
  if (patch.instability != null) next = applyInstabilityOverride(next, patch.instability);
  if (patch.objective != null || patch.survivalTurns != null) {
    const mode = patch.objective ?? normalizeObjectiveMode(next.objective);
    const turns = patch.survivalTurns ?? next.survivalTurns ?? normalizeSurvivalTurns(options.horizon);
    next = applyObjectiveOverride(next, mode, turns);
    if (mode === 'survival') next = prepareOptionsForObjective(next);
  }
  return next;
}

export function describeRunDifficulty(options: SimOptions, resolved?: { category?: string | null; scenarioDef?: { difficulty?: number | null } | null; id?: string | null } | null): string {
  const setting = normalizeDifficultySetting(options.difficulty ?? 0);
  if (setting > 0) return describeDifficultySetting(setting);
  if (resolved) {
    const app = resolveDifficultyApplication({
      setting,
      category: resolved.category as never,
      scenarioId: resolved.id ?? null,
      scenarioDifficulty: resolved.scenarioDef?.difficulty ?? null,
    });
    return app.label;
  }
  return 'None';
}

export function readInstabilityMeta(level: unknown) {
  return resolveInstabilityMetadata(level);
}

/* --------------------------------------------------------------------------
 * Run overrides (compared against Settings → Sim & replay defaults)
 * -------------------------------------------------------------------------- */

export interface RunOverrideSummary {
  count: number;
  items: string[];
}

/** Fields edited by the Run overrides drawer (scenario choice lives in the scenario chip). */
export function runOverrideSummary(options: SimOptions, defaults: SimOptions): RunOverrideSummary {
  const items: string[] = [];
  if (options.level !== defaults.level) items.push(`Lv ${options.level}`);
  if (options.horizon !== defaults.horizon) items.push(`${options.horizon} turn${options.horizon === 1 ? '' : 's'}`);
  if (options.gearMode !== defaults.gearMode) items.push(options.gearMode === 'max' ? 'Max gear' : 'Benchmark gear');
  if (options.realmDepth !== defaults.realmDepth) items.push(`RD ${options.realmDepth}`);
  if ((options.enemyLevel ?? null) !== (defaults.enemyLevel ?? null)) {
    items.push(options.enemyLevel != null ? `Enemy Lv ${options.enemyLevel}` : 'Enemy Lv auto');
  }
  if ((options.dummy.hp ?? null) !== (defaults.dummy.hp ?? null)) {
    items.push(options.dummy.hp != null ? `Dummy HP ${options.dummy.hp}` : 'Dummy HP auto');
  }
  if ((options.dummy.defense ?? null) !== (defaults.dummy.defense ?? null)) {
    items.push(options.dummy.defense != null ? `Dummy DEF ${options.dummy.defense}` : 'Dummy DEF auto');
  }
  const baseKeys: (keyof SimOptions['baseline'])[] = ['guildBonuses', 'mastery', 'knowledge', 'personality'];
  const baseLabels: Record<keyof SimOptions['baseline'], string> = {
    guildBonuses: 'Guild bonuses',
    mastery: 'Mastery',
    knowledge: 'Knowledge C',
    personality: 'Optimal personality',
  };
  const changedBaselines = baseKeys.filter((k) => !!options.baseline[k] !== !!defaults.baseline[k]);
  if (changedBaselines.length > 0) items.push(`Baselines: ${changedBaselines.map((k) => baseLabels[k]).join(', ')}`);
  if (normalizeDifficultySetting(options.difficulty ?? 0) !== normalizeDifficultySetting(defaults.difficulty ?? 0)) {
    items.push(`Difficulty ${normalizeDifficultySetting(options.difficulty ?? 0)}`);
  }
  if (normalizeObjectiveMode(options.objective) !== normalizeObjectiveMode(defaults.objective)) {
    const mode = normalizeObjectiveMode(options.objective);
    items.push(`Objective ${objectiveLabel(mode, options.survivalTurns)}`);
  } else if (normalizeObjectiveMode(options.objective) === 'survival'
    && normalizeSurvivalTurns(options.survivalTurns) !== normalizeSurvivalTurns(defaults.survivalTurns)) {
    items.push(`Survival ${normalizeSurvivalTurns(options.survivalTurns)} turns`);
  }
  if (normalizeInstabilityLevel(options.instability ?? 0) !== normalizeInstabilityLevel(defaults.instability ?? 0)) {
    items.push(`Instability ${normalizeInstabilityLevel(options.instability ?? 0)} (fusion approx; properties not simulated)`);
  }
  return { count: items.length, items };
}

/* --------------------------------------------------------------------------
 * Objective pass/fail (engine evaluateObjective wrapper)
 * -------------------------------------------------------------------------- */

export interface ObjectiveOutcome {
  pass: boolean;
  label: 'PASS' | 'FAIL' | 'N/A';
  detail: string;
}

export function clearSucceeded(metrics: Pick<SimMetrics, 'clearTurns' | 'ttkTurns' | 'waves' | 'wavesCleared'>): boolean {
  if (metrics.clearTurns != null) return true;
  if (metrics.waves != null) return (metrics.wavesCleared ?? 0) >= metrics.waves;
  return metrics.ttkTurns != null;
}

export function evaluateObjectiveOutcome(
  metrics: Pick<SimMetrics,
    'totalDamage' | 'targetHp' | 'enemyHpRemainingPct' | 'teamHpRemainingPct' | 'deaths' |
    'clearTurns' | 'ttkTurns' | 'waves' | 'wavesCleared' | 'perTurn'
  >,
  objective: RunObjectiveMode,
  survivalTurns: number,
  resolved?: { kind?: string; objective?: string; name?: string; id?: string } | null,
): ObjectiveOutcome {
  const ev = evaluateObjective({
    mode: objective,
    survivalTurns,
    metrics,
    resolved: resolved as never,
  });
  const pass = ev.status === 'pass';
  return {
    pass,
    label: ev.status === 'pass' ? 'PASS' : ev.status === 'fail' ? 'FAIL' : 'N/A',
    detail: ev.reasons[0] ?? ev.summary,
  };
}

/* --------------------------------------------------------------------------
 * Suggested benchmark ladder (engine buildBenchmarkLadder: target · boss/Nether · anchor)
 * -------------------------------------------------------------------------- */

export type LadderCheckId = 'target' | 'boss' | 'anchor';

export interface LadderSuggestion {
  id: LadderCheckId;
  label: string;
  detail: string;
  spec: CompareScenarioPickSpec | null;
  scenarioLabel: string;
  def: BenchmarkLadderCheck['def'];
  options: SimOptions | null;
  why: string[];
  readiness: BenchmarkLadderCheck['readiness'];
  isProxy: boolean;
}

export interface LadderCheck extends LadderSuggestion {
  pass: boolean | null;
  status: 'PASS' | 'FAIL' | 'N/A';
  evaluated: boolean;
}

export interface BenchmarkLadderSuggestion {
  ladder: BenchmarkLadder | null;
  suggestions: LadderSuggestion[];
}

/** Deterministic 3-check ladder from the engine helper (with a safe fallback). */
export function suggestBenchmarkLadder(args: {
  data: AppData;
  index?: DataIndexes | null;
  currentLabel?: string;
  currentSpec?: CompareScenarioPickSpec | null;
  baseOptions?: SimOptions | null;
  targetRd?: number | null;
  targetLevel?: number | null;
  targetPackId?: string | null;
  anchorDepth?: 240 | 415 | null;
  build?: Build | null;
}): LadderSuggestion[] {
  return suggestBenchmarkLadderDetailed(args).suggestions;
}

export function suggestBenchmarkLadderDetailed(args: {
  data: AppData;
  index?: DataIndexes | null;
  currentLabel?: string;
  currentSpec?: CompareScenarioPickSpec | null;
  baseOptions?: SimOptions | null;
  targetRd?: number | null;
  targetLevel?: number | null;
  targetPackId?: string | null;
  anchorDepth?: 240 | 415 | null;
  build?: Build | null;
}): BenchmarkLadderSuggestion {
  if (args.index) {
    try {
      const base = args.baseOptions ?? undefined;
      const ladder = buildBenchmarkLadder({
        data: args.data,
        index: args.index,
        targetRd: args.targetRd ?? base?.realmDepth ?? null,
        targetLevel: args.targetLevel ?? base?.level ?? null,
        targetPackId: args.targetPackId ?? (args.currentSpec?.kind === 'library' ? args.currentSpec.id : null),
        anchorDepth: args.anchorDepth ?? null,
        baseOptions: base ?? null,
      });
      const suggestions: LadderSuggestion[] = ladder.checks.map((check) => ({
        id: check.id,
        label: check.label,
        detail: check.purpose,
        spec: check.scenarioId ? { kind: 'library', id: check.scenarioId } : null,
        scenarioLabel: check.def?.name ?? 'Unavailable',
        def: check.def,
        options: check.options,
        why: check.why,
        readiness: check.readiness,
        isProxy: check.isProxy,
      }));
      return { ladder, suggestions };
    } catch {
      // fall through to defensive fallback below
    }
  }
  const defs = getCompareScenarioLibrary(args.data).filter(scenarioDefIsSimulatable);
  const out: LadderSuggestion[] = [];
  const targetDef = defs.find((d) => (d.category === 'realm') && (d.id.startsWith('realm:pack:') || d.id.startsWith('realm:proxy:'))) ?? null;
  out.push({
    id: 'target', label: 'Target pack', detail: 'Nearest realm pack to Target RD',
    spec: targetDef ? { kind: 'library', id: targetDef.id } : null,
    scenarioLabel: targetDef?.name ?? args.currentLabel ?? 'Unavailable',
    def: targetDef ?? null, options: null, why: [], readiness: targetDef?.statsPolicy ?? null,
    isProxy: targetDef?.proxy === true || targetDef?.statsPolicy === 'proxy',
  });
  const gateDef = defs.find((d) => d.id === 'gate:4080:d1') ?? defs.find((d) => d.category === 'gate') ?? null;
  out.push({
    id: 'boss', label: 'Boss / Nether check', detail: 'Nearest boss / Nether proxy check',
    spec: gateDef ? { kind: 'library', id: gateDef.id } : null,
    scenarioLabel: gateDef?.name ?? 'Unavailable',
    def: gateDef ?? null, options: null, why: [], readiness: gateDef?.statsPolicy ?? null,
    isProxy: gateDef?.proxy === true || gateDef?.statsPolicy === 'proxy',
  });
  const anchor = defs.find((d) => d.category === 'realm' && d.realmDepth === 240)
    ?? defs.find((d) => d.category === 'realm' && d.realmDepth === 415)
    ?? null;
  out.push({
    id: 'anchor', label: 'Anchor depth 240/415', detail: 'Milestone realm pack',
    spec: anchor ? { kind: 'library', id: anchor.id } : null,
    scenarioLabel: anchor?.name ?? 'Unavailable',
    def: anchor ?? null, options: null, why: [], readiness: anchor?.statsPolicy ?? null,
    isProxy: anchor?.proxy === true || anchor?.statsPolicy === 'proxy',
  });
  return { ladder: null, suggestions: out };
}

/**
 * Evaluate the suggested ladder with quick expected-only runs (no traces).
 * Uses the current result when the ladder target matches the active scenario.
 */
export function evaluateBenchmarkLadder(args: {
  build: Build | null | undefined;
  data: AppData;
  index: DataIndexes;
  baseOptions: SimOptions;
  suggestions: LadderSuggestion[];
  currentMetrics?: SimMetrics | null;
  currentScenarioId?: string | null;
}): LadderCheck[] {
  const { build, data, index, baseOptions, suggestions, currentMetrics, currentScenarioId } = args;
  return suggestions.map((s) => {
    if (!build || !s.spec || s.spec.kind !== 'library' || !s.def) {
      return { ...s, pass: null, status: 'N/A', evaluated: false };
    }
    try {
      const isCurrent = s.id === 'target' && currentScenarioId != null && s.spec.id === currentScenarioId && !!currentMetrics;
      let metrics: SimMetrics;
      if (isCurrent) {
        metrics = currentMetrics!;
      } else {
        const options: SimOptions = s.options
          ? { ...s.options }
          : { ...baseOptions, scenario: 'library', scenarioId: s.spec.id, enemyLevel: null, encounter: null };
        delete options.lightweight;
        const run = evaluateExpected(build, data, index, options, 'ladder');
        metrics = run.metrics;
      }
      const ok = evaluateObjectPassed(metrics);
      return { ...s, pass: ok, status: ok ? 'PASS' : 'FAIL', evaluated: true };
    } catch {
      return { ...s, pass: null, status: 'N/A', evaluated: false };
    }
  });
}

function evaluateObjectPassed(metrics: SimMetrics): boolean {
  return clearSucceeded(metrics);
}

/* --------------------------------------------------------------------------
 * Fit score adapter (engine buildContext fit score)
 * -------------------------------------------------------------------------- */

export interface FitScoreInfo {
  score: number | null;
  label: string;
  breakdown?: { depth: number; readiness: number; affinity: number; goal: number };
  why?: string[];
  change?: string[];
}

/** Read an engine-provided fit score (0–100) if present; otherwise stay honest. */
export function readFitScore(candidates: unknown[]): FitScoreInfo {
  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== 'object') continue;
    const rec = candidate as Record<string, unknown>;
    for (const key of ['fitScore', 'matchScore', 'score']) {
      const raw = rec[key];
      if (typeof raw === 'number' && Number.isFinite(raw)) {
        const normalized = raw <= 1 ? Math.round(raw * 100) : Math.round(raw);
        if (normalized >= 0 && normalized <= 100) {
          return { score: normalized, label: `Fit ${normalized}%` };
        }
      }
    }
    const fit = rec.fit;
    if (fit && typeof fit === 'object') {
      const total = (fit as Record<string, unknown>).total;
      if (typeof total === 'number' && Number.isFinite(total)) {
        const normalized = total <= 1 ? Math.round(total * 100) : Math.round(total);
        if (normalized >= 0 && normalized <= 100) {
          const f = fit as Record<string, unknown>;
          const num = (v: unknown) => (typeof v === 'number' ? v : 0);
          const why = Array.isArray(rec.why) ? rec.why.filter((x): x is string => typeof x === 'string') : undefined;
          const change = Array.isArray(rec.change) ? rec.change.filter((x): x is string => typeof x === 'string') : undefined;
          return {
            score: normalized,
            label: `Fit ${normalized}%`,
            breakdown: { depth: num(f.depth), readiness: num(f.readiness), affinity: num(f.affinity), goal: num(f.goal) },
            why,
            change,
          };
        }
      }
    }
  }
  return { score: null, label: 'Rule-based pick' };
}

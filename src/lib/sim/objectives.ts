import type { ResolvedScenario, SimMetrics, SimOptions, SimOutcome, SimResult } from './types';
import { clearedFromMetrics, isSimOutcome } from './metrics';

/** Objective modes: Clear (default), No-loss clear, Survival N turns. */
export type SimObjectiveMode = 'clear' | 'no-loss' | 'survival';

export const OBJECTIVE_MODES: readonly SimObjectiveMode[] = ['clear', 'no-loss', 'survival'];
export const DEFAULT_SURVIVAL_TURNS = 5;
export const MIN_SURVIVAL_TURNS = 1;
export const MAX_SURVIVAL_TURNS = 20;

export interface ObjectiveOption {
  mode: SimObjectiveMode;
  label: string;
  survivalTurns: number | null;
  description: string;
}

export function normalizeObjectiveMode(value: unknown): SimObjectiveMode {
  return value === 'no-loss' || value === 'survival' || value === 'clear' ? value : 'clear';
}

export function normalizeSurvivalTurns(value: unknown): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  if (!Number.isFinite(n)) return DEFAULT_SURVIVAL_TURNS;
  return Math.max(MIN_SURVIVAL_TURNS, Math.min(MAX_SURVIVAL_TURNS, Math.round(n)));
}

export function objectiveLabel(mode: SimObjectiveMode, survivalTurns?: number | null): string {
  switch (normalizeObjectiveMode(mode)) {
    case 'no-loss': return 'No-loss';
    case 'survival': return `Survival ${normalizeSurvivalTurns(survivalTurns ?? DEFAULT_SURVIVAL_TURNS)}`;
    default: return 'Clear';
  }
}

export function objectiveDescription(mode: SimObjectiveMode, survivalTurns?: number | null): string {
  switch (normalizeObjectiveMode(mode)) {
    case 'no-loss': return 'Clear the encounter without any ally deaths.';
    case 'survival': return `Keep at least one ally alive through ${normalizeSurvivalTurns(survivalTurns ?? DEFAULT_SURVIVAL_TURNS)} turns (or clear the encounter earlier).`;
    default: return 'Clear every wave within the turn horizon.';
  }
}

export function objectiveOptions(): ObjectiveOption[] {
  return OBJECTIVE_MODES.map((mode) => ({
    mode,
    label: mode === 'survival' ? 'Survival N' : objectiveLabel(mode),
    survivalTurns: mode === 'survival' ? DEFAULT_SURVIVAL_TURNS : null,
    description: objectiveDescription(mode, DEFAULT_SURVIVAL_TURNS),
  }));
}

/** Pure Settings/Run helper: set objective mode (and Survival N turns) without mutating input. */
export function applyObjectiveOverride(
  options: SimOptions,
  mode: SimObjectiveMode | string,
  survivalTurns?: number | null,
): SimOptions {
  const nextMode = normalizeObjectiveMode(mode);
  return {
    ...options,
    objective: nextMode,
    survivalTurns: normalizeSurvivalTurns(survivalTurns ?? options.survivalTurns ?? DEFAULT_SURVIVAL_TURNS),
  };
}

/**
 * Survival N needs at least N turns of simulation. Bump horizon up to N (capped at 20)
 * while leaving every other option untouched. Clear / No-loss are unchanged.
 */
export function prepareOptionsForObjective(options: SimOptions): SimOptions {
  const mode = normalizeObjectiveMode(options.objective);
  const turns = normalizeSurvivalTurns(options.survivalTurns);
  if (mode !== 'survival') return options;
  if (options.horizon >= turns) return options;
  return { ...options, horizon: Math.min(MAX_SURVIVAL_TURNS, turns) };
}

export interface ObjectiveCheck {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface ObjectiveEvaluation {
  mode: SimObjectiveMode;
  label: string;
  passed: boolean;
  status: 'pass' | 'fail' | 'not-applicable';
  reasons: string[];
  checks: ObjectiveCheck[];
  summary: string;
  survivalTurns: number | null;
  cleared: boolean;
  /** Explicit engine outcome when available (clear / wipe / timeout). */
  outcome?: SimOutcome | null;
  clearTurns: number | null;
  deaths: number;
  teamHpRemainingPct: number;
  enemyHpRemainingPct: number;
  waves: number | null;
  wavesCleared: number | null;
}

export interface EvaluateObjectiveArgs {
  mode?: SimObjectiveMode | string | null;
  survivalTurns?: number | null;
  options?: Pick<SimOptions, 'objective' | 'survivalTurns' | 'horizon'> | null;
  resolved?: Pick<ResolvedScenario, 'kind' | 'objective' | 'name' | 'id'> | null;
  metrics: Pick<SimMetrics,
    'totalDamage' | 'targetHp' | 'enemyHpRemainingPct' | 'teamHpRemainingPct' | 'deaths' |
    'clearTurns' | 'ttkTurns' | 'waves' | 'wavesCleared' | 'perTurn' | 'outcome'
  >;
  /** Party size used for survival-at-least-one-alive checks (defaults to 6). */
  partySize?: number;
}

function isDummyResolved(resolved: EvaluateObjectiveArgs['resolved']): boolean {
  if (!resolved) return false;
  return resolved.objective === 'dummy' || resolved.kind === 'dummy' || resolved.kind === 'fallback-dummy';
}

/** PASS/FAIL evaluation for Clear / No-loss / Survival N on the expected metrics. */
export function evaluateObjective(args: EvaluateObjectiveArgs): ObjectiveEvaluation {
  const mode = normalizeObjectiveMode(args.mode ?? args.options?.objective ?? 'clear');
  const turns = normalizeSurvivalTurns(args.survivalTurns ?? args.options?.survivalTurns ?? DEFAULT_SURVIVAL_TURNS);
  const m = args.metrics;
  const label = objectiveLabel(mode, turns);
  const deaths = Number.isFinite(m.deaths) ? Math.max(0, m.deaths) : 0;
  const teamHp = Number.isFinite(m.teamHpRemainingPct) ? Math.max(0, m.teamHpRemainingPct) : 0;
  const enemyHp = Number.isFinite(m.enemyHpRemainingPct) ? Math.max(0, m.enemyHpRemainingPct) : 0;
  const clearTurns = typeof m.clearTurns === 'number' && Number.isFinite(m.clearTurns)
    ? m.clearTurns
    : (typeof m.ttkTurns === 'number' && Number.isFinite(m.ttkTurns) ? m.ttkTurns : null);
  const waves = m.waves ?? null;
  const wavesCleared = m.wavesCleared ?? null;
  const outcome: SimOutcome | null = isSimOutcome(m.outcome) ? m.outcome : null;
  // Engine `outcome` is authoritative when present (pre-battle clears, multi-wave clears,
  // wipes/timeouts); legacy synthetic metrics fall back to the shared clear-state inference.
  const cleared = clearedFromMetrics(m);

  const base = {
    mode,
    label,
    survivalTurns: mode === 'survival' ? turns : null,
    cleared,
    outcome,
    clearTurns,
    deaths,
    teamHpRemainingPct: teamHp,
    enemyHpRemainingPct: enemyHp,
    waves,
    wavesCleared,
  };

  if (isDummyResolved(args.resolved)) {
    return {
      ...base,
      passed: false,
      status: 'not-applicable',
      reasons: ['Training Dummy has no enemies; objective checks apply to enemy scenarios.'],
      checks: [],
      summary: `${label} · N/A (Training Dummy)`,
    };
  }

  if (mode === 'clear') {
    const checks: ObjectiveCheck[] = [{
      id: 'clear',
      label: 'Clear encounter',
      passed: cleared,
      detail: cleared
        ? (clearTurns != null ? `Cleared in ${clearTurns} turn${clearTurns === 1 ? '' : 's'}.` : 'All enemies defeated.')
        : `${outcome === 'wipe' ? 'Party wiped before clearing' : 'Not cleared within horizon'} (enemy HP left ${enemyHp}%${waves != null ? `, waves ${wavesCleared ?? 0}/${waves}` : ''}).`,
    }];
    const passed = cleared;
    return {
      ...base,
      passed,
      status: passed ? 'pass' : 'fail',
      reasons: checks.map((c) => c.detail),
      checks,
      summary: passed ? `PASS · ${label} — ${checks[0].detail}` : `FAIL · ${label} — ${checks[0].detail}`,
    };
  }

  if (mode === 'no-loss') {
    const zeroDeaths = deaths === 0;
    const checks: ObjectiveCheck[] = [
      {
        id: 'clear',
        label: 'Clear encounter',
        passed: cleared,
        detail: cleared ? 'Encounter cleared.' : `Not cleared (enemy HP left ${enemyHp}%).`,
      },
      {
        id: 'no-loss',
        label: 'No ally deaths',
        passed: zeroDeaths,
        detail: zeroDeaths ? '0 deaths.' : `${deaths} allied death${deaths === 1 ? '' : 's'}.`,
      },
    ];
    const passed = cleared && zeroDeaths;
    return {
      ...base,
      passed,
      status: passed ? 'pass' : 'fail',
      reasons: checks.map((c) => c.detail),
      checks,
      summary: passed
        ? `PASS · ${label} — cleared${clearTurns != null ? ` in ${clearTurns} turn${clearTurns === 1 ? '' : 's'}` : ''} with 0 deaths.`
        : `FAIL · ${label} — ${cleared ? `${deaths} allied death${deaths === 1 ? '' : 's'}` : 'encounter not cleared'}.`,
    };
  }

  // Survival N turns: "Keep at least one ally alive through N turns (or clear the encounter earlier)."
  // - Any clear passes (clearing early satisfies the OR clause; clearing on/after N also passes).
  // - If not cleared, require per-turn evidence through N with at least one ally alive after turn N.
  const perTurn = Array.isArray(m.perTurn) ? m.perTurn : [];
  const horizonCovered = perTurn.length >= turns;
  const teamHpAtN: number | null = horizonCovered ? (perTurn[turns - 1]?.teamHpRemainingPct ?? null) : null;
  const aliveAtN = teamHpAtN != null && teamHpAtN > 0;
  const clearedEarly = cleared && clearTurns != null && clearTurns < turns;
  const clearedOnOrAfterN = cleared && !clearedEarly;
  const survivedThroughN = horizonCovered && aliveAtN;
  const survivalPassed = cleared || survivedThroughN;
  const checks: ObjectiveCheck[] = [{
    id: 'survival',
    label: `Survive ${turns} turn${turns === 1 ? '' : 's'}`,
    passed: survivalPassed,
    detail: clearedEarly
      ? `Cleared on turn ${clearTurns}, before the Survival ${turns} target (encounter cleared early; team HP ${teamHp}%).`
      : clearedOnOrAfterN
        ? (clearTurns != null
          ? `Survived ${turns} turn${turns === 1 ? '' : 's'} and cleared at turn ${clearTurns} (team HP ${teamHp}%).`
          : `Encounter cleared (team HP ${teamHp}%).`)
        : survivedThroughN
          ? `Party alive after turn ${turns} (team HP ${teamHpAtN}%).`
          : outcome === 'wipe'
            ? `Party wiped before/at turn ${turns} (team HP ${teamHpAtN ?? 0}%).`
            : !horizonCovered
              ? `Simulation horizon (${perTurn.length} turn${perTurn.length === 1 ? '' : 's'}) is shorter than Survival ${turns}; increase horizon to evaluate.`
              : `Party wiped before/at turn ${turns} (team HP ${teamHpAtN ?? 0}%).`,
  }];
  return {
    ...base,
    passed: survivalPassed,
    status: survivalPassed ? 'pass' : 'fail',
    reasons: checks.map((c) => c.detail),
    checks,
    summary: survivalPassed ? `PASS · ${label} — ${checks[0].detail}` : `FAIL · ${label} — ${checks[0].detail}`,
  };
}

export function evaluateObjectiveFromResult(
  result: Pick<SimResult, 'expected'> | Pick<SimResult, 'expected' | 'options'>,
  args: Omit<EvaluateObjectiveArgs, 'metrics'> = {},
): ObjectiveEvaluation {
  const options = args.options ?? ('options' in result ? result.options : null);
  return evaluateObjective({ ...args, options, metrics: result.expected });
}

export interface ObjectiveOptimizerCompatibility {
  mode: SimObjectiveMode;
  survivalTurns: number | null;
  supported: true;
  affectsExistingScore: false;
  optimizeGate: 'none' | 'hard-gate';
  note: string;
}

/**
 * Optimize scoring compatibility: the existing dual-benchmark objective score stays
 * unchanged (Clear default). No-loss / Survival N are evaluated as PASS/FAIL on the
 * expected run and should be treated as a hard gate/filter, never folded into the score.
 */
export function objectiveOptimizeCompatibility(mode: SimObjectiveMode | string, survivalTurns?: number | null): ObjectiveOptimizerCompatibility {
  const m = normalizeObjectiveMode(mode);
  const turns = normalizeSurvivalTurns(survivalTurns);
  return {
    mode: m,
    survivalTurns: m === 'survival' ? turns : null,
    supported: true,
    affectsExistingScore: false,
    optimizeGate: m === 'clear' ? 'none' : 'hard-gate',
    note: m === 'clear'
      ? 'Optimize dual-benchmark scoring is unchanged (Clear default).'
      : `${objectiveLabel(m, turns)} is a hard PASS/FAIL gate on the expected result; existing Optimize scoring stays unchanged for compatibility.`,
  };
}

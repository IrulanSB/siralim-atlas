import { outcomeOf } from '../../../lib/sim/metrics';
import {
  evaluateObjective,
  normalizeObjectiveMode,
  normalizeSurvivalTurns,
  objectiveLabel,
  prepareOptionsForObjective,
} from '../../../lib/sim/objectives';
import {
  SIM_TRACE_MAX_EVENTS,
  type ResolvedScenario,
  type SimMetrics,
  type SimObjectiveMode,
  type SimOptions,
  type SimOutcome,
  type SimResult,
  type SimTrace,
} from '../../../lib/sim/types';
import { replayModeLabel, type ReplayRngMode } from './plan';

/* ==========================================================================
 * Mode-aware Replay outcome + objective truth.
 *
 * The Replay banner and objective tag always describe the ACTIVE run (the
 * selected Expected / Best / Worst trace), never the Expected-only Numbers
 * chip. Everything here is derived from the engine's own `outcome`, metrics
 * and objective evaluator — no UI-side clear/win assumptions.
 * ========================================================================== */

export type ReplayOutcomeStatus = 'cleared' | 'failed' | 'wiped';
export type ReplayOutcomeTone = 'win' | 'fail' | 'wipe';

export interface ReplayOutcomeObjective {
  mode: SimObjectiveMode;
  status: 'pass' | 'fail' | 'not-applicable';
  label: string;
  /** e.g. "Clear PASS", "No-loss FAIL", "Survival 5 PASS". */
  text: string;
  detail: string;
}

export interface ReplayOutcomeInfo {
  mode: ReplayRngMode;
  modeLabel: string;
  /** e.g. "Expected run" / "Best case run" / "Worst case run". */
  modeTag: string;
  status: ReplayOutcomeStatus;
  tone: ReplayOutcomeTone;
  /** Engine outcome (clear / wipe / timeout) when known. */
  outcome: SimOutcome | null;
  cleared: boolean;
  title: 'CLEARED' | 'FAILED' | 'WIPED';
  /** Details after the title, e.g. "3 turns · 0 deaths · Enemy HP 0%". */
  detail: string;
  /** Short reason: cleared / not cleared within N turns / all allies defeated. */
  reason: string;
  turnsUsed: number;
  /** Denominator for stage "Turn X of N" (true run length, not truncated trace length). */
  totalTurns: number;
  horizon: number;
  deaths: number;
  enemyHpRemainingPct: number;
  teamHpRemainingPct: number;
  objective: ReplayOutcomeObjective | null;
  /** Trace truncation (selected run trace). */
  truncated: boolean;
  traceLimit: number;
  /** Engine-truth summary used in the truncation banner, e.g. "CLEARED in 3 turns · 0 deaths · Enemy HP 0%". */
  traceSummary: string;
  /** Convenience for tests/UI: "CLEARED · 3 turns · 0 deaths · Enemy HP 0%". */
  headline: string;
  /** Dummy scenario (no clear objective). */
  isDummy: boolean;
}

export interface ReplayOutcomeArgs {
  metrics: SimMetrics | null | undefined;
  /** Full evaluation result (supplies prepared options); optional for trace-only sources. */
  result?: Pick<SimResult, 'options'> | null;
  mode: ReplayRngMode;
  trace?: SimTrace | null;
  /** Optional resolved scenario (distinguishes fallback-dummy from real clears). */
  resolved?: Pick<ResolvedScenario, 'kind' | 'objective'> | null;
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

function fmtPct(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)}%`;
}


function isDummyRun(
  options: SimOptions | null,
  trace: SimTrace | null,
  resolved: ReplayOutcomeArgs['resolved'],
): boolean {
  if (resolved) {
    return resolved.kind === 'dummy' || resolved.kind === 'fallback-dummy' || resolved.objective === 'dummy';
  }
  if (options?.scenario === 'dummy') return true;
  const combatants = trace?.combatants ?? null;
  if (combatants && combatants.some((c) => c.side === 'enemy' && c.isDummy === true)) return true;
  return false;
}

function fallbackOptions(metrics: SimMetrics): SimOptions {
  const horizon = Math.max(1, Array.isArray(metrics.perTurn) && metrics.perTurn.length > 0 ? metrics.perTurn.length : 1);
  return {
    level: 1,
    horizon,
    scenario: 'dummy',
    gearMode: 'benchmark',
    baseline: { guildBonuses: false, mastery: false, knowledge: false, personality: false },
    dummy: { hp: null, defense: null },
    scenarioId: null,
    realmDepth: 1,
    enemyLevel: null,
    encounter: null,
    difficulty: 0,
    instability: 0,
    objective: 'clear',
    survivalTurns: horizon,
  };
}

/**
 * Build the truthful Replay outcome banner for a selected RNG mode.
 * Returns null only when there are no metrics to describe.
 */
export function buildReplayOutcome(args: ReplayOutcomeArgs): ReplayOutcomeInfo | null {
  const { metrics, mode } = args;
  if (!metrics) return null;
  const trace = args.trace ?? metrics.trace ?? null;
  const baseOptions = args.result?.options ?? fallbackOptions(metrics);
  const options = prepareOptionsForObjective(baseOptions);
  const horizon = Math.max(1, Math.round(finiteNumber(options.horizon) ?? 1));
  const objectiveMode = normalizeObjectiveMode(options.objective);
  const survivalTurns = normalizeSurvivalTurns(options.survivalTurns ?? horizon);
  const dummy = isDummyRun(baseOptions, trace, args.resolved);

  const outcome = outcomeOf(metrics) ?? 'timeout';
  const cleared = outcome === 'clear';
  const deaths = Math.max(0, Math.round(finiteNumber(metrics.deaths) ?? 0));
  const enemyHp = Math.max(0, Math.min(100, finiteNumber(metrics.enemyHpRemainingPct) ?? 0));
  const teamHp = Math.max(0, Math.min(100, finiteNumber(metrics.teamHpRemainingPct) ?? 0));
  const perTurnLen = Array.isArray(metrics.perTurn) ? metrics.perTurn.length : 0;
  const clearTurns = finiteNumber(metrics.clearTurns);
  const ttkTurns = finiteNumber(metrics.ttkTurns);
  const traceLastTurn = trace?.events?.reduce((max, ev) => (typeof ev.turn === 'number' && ev.turn > max ? ev.turn : max), 0) ?? 0;
  const turnsToClear = clearTurns ?? ttkTurns;

  let turnsUsed: number;
  if (cleared) {
    turnsUsed = Math.max(1, Math.round(turnsToClear ?? perTurnLen ?? traceLastTurn ?? 1));
  } else if (outcome === 'wipe') {
    turnsUsed = Math.max(1, Math.round(perTurnLen || traceLastTurn || 1));
  } else {
    turnsUsed = horizon;
  }
  const totalTurns = cleared || outcome === 'wipe' ? Math.max(turnsUsed, traceLastTurn > 0 && !trace?.truncated ? traceLastTurn : 0) : horizon;

  const status: ReplayOutcomeStatus = cleared ? 'cleared' : outcome === 'wipe' ? 'wiped' : 'failed';
  const tone: ReplayOutcomeTone = cleared ? 'win' : outcome === 'wipe' ? 'wipe' : 'fail';
  const title = cleared ? 'CLEARED' : outcome === 'wipe' ? 'WIPED' : 'FAILED';

  let reason: string;
  let detail: string;
  if (cleared) {
    reason = 'cleared';
    detail = `${plural(turnsUsed, 'turn')} · ${plural(deaths, 'death')} · Enemy HP ${fmtPct(enemyHp)}`;
    if (dummy) reason = `${plural(turnsUsed, 'turn')} to defeat the Training Dummy`;
  } else if (outcome === 'wipe') {
    reason = 'all allies defeated';
    detail = `all allies defeated on turn ${turnsUsed} · ${plural(deaths, 'death')} · Enemy HP ${fmtPct(enemyHp)}`;
  } else {
    reason = dummy ? `not defeated within ${plural(horizon, 'turn')}` : `not cleared within ${plural(horizon, 'turn')}`;
    detail = `${reason} · ${plural(deaths, 'death')} · Enemy HP ${fmtPct(enemyHp)}`;
  }

  let objective: ReplayOutcomeObjective;
  if (dummy) {
    objective = {
      mode: objectiveMode,
      status: 'not-applicable',
      label: objectiveLabel(objectiveMode, survivalTurns),
      text: 'Objective N/A',
      detail: 'Training Dummy has no clear objective.',
    };
  } else {
    const ev = evaluateObjective({
      options: { ...options, horizon, objective: objectiveMode, survivalTurns },
      metrics,
      resolved: null,
      partySize: Math.max(1, metrics.combatants?.filter((c) => c.side === 'ally').length || 6),
    });
    const label = objectiveLabel(objectiveMode, survivalTurns);
    objective = {
      mode: objectiveMode,
      status: ev.status,
      label,
      text: `${label} ${ev.status === 'pass' ? 'PASS' : ev.status === 'fail' ? 'FAIL' : 'N/A'}`,
      detail: ev.reasons[0] ?? ev.summary,
    };
  }

  const limitValue = finiteNumber(trace?.limit);
  const traceLimit = limitValue != null && limitValue > 0 ? Math.floor(limitValue) : SIM_TRACE_MAX_EVENTS;
  const truncated = trace?.truncated === true;
  const traceSummary = cleared
    ? `CLEARED in ${plural(turnsUsed, 'turn')} · ${plural(deaths, 'death')} · Enemy HP ${fmtPct(enemyHp)}`
    : outcome === 'wipe'
      ? `WIPED on turn ${turnsUsed} · ${plural(deaths, 'death')} · Enemy HP ${fmtPct(enemyHp)}`
      : `FAILED · ${reason} · ${plural(deaths, 'death')} · Enemy HP ${fmtPct(enemyHp)}`;

  const modeLabel = replayModeLabel(mode);
  const modeTag = mode === 'expected' ? 'Expected run' : mode === 'best' ? 'Best case run' : 'Worst case run';

  return {
    mode,
    modeLabel,
    modeTag,
    status,
    tone,
    outcome,
    cleared,
    title,
    detail,
    reason,
    turnsUsed,
    totalTurns: Math.max(1, totalTurns),
    horizon,
    deaths,
    enemyHpRemainingPct: enemyHp,
    teamHpRemainingPct: teamHp,
    objective,
    truncated,
    traceLimit,
    traceSummary,
    headline: `${title} · ${detail}`,
    isDummy: dummy,
  };
}

/** Truncation banner copy: engine-truth outcome summary, never a win assumption. */
export function replayTruncationMessage(info: ReplayOutcomeInfo | null): string | null {
  if (!info?.truncated) return null;
  const limit = info.traceLimit.toLocaleString('en-US');
  return `Trace truncated at ${limit} events — simulation outcome: ${info.traceSummary}`;
}

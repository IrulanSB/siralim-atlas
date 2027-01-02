import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  Activity, AlertTriangle, ArrowLeft, ArrowRight, ArrowUpRight, BarChart3, CheckCircle2, ChevronDown, FileText,
  FlaskConical, Gauge, HeartPulse, Play, RotateCcw, Scale, Search, Settings, ShieldAlert, SlidersHorizontal,
  Sparkles, Swords, Timer, X, Zap,
} from 'lucide-react';
import type { ReplaySpeed } from './replay';
import { useAppData } from '../../lib/data';
import {
  getTopmostModalDialog, hasOpenMenu, isEscapeKeyEvent, isTopmostModalDialog,
} from '../../lib/hotkeys';
import { useBuild } from '../../lib/store';
import { validateBuild } from '../../lib/build';
import { evaluateBuild, formatDamage } from '../../lib/sim/evaluate';
import { consistencyToneOf, eventCountsOf, sharedMetricsFromResult, type ReplayPlanLike } from '../../lib/sim/metrics';
import { buildTeamProfile } from '../../lib/advisor/profile';
import { measuredAdvice } from '../../lib/advisor/measured';
import { ADVISOR_LOW_COVERAGE_PCT } from '../../lib/advisor/rules';
import { gateEnemyLevel } from '../../lib/sim/assumptions';
import { loadSimOptions } from '../../lib/sim/settings';
import { resolveDefaultSimOptions } from '../../lib/sim/defaults';
import { prepareOptionsForObjective } from '../../lib/sim/objectives';
import { describeScenario, resolveSimScenario } from '../../lib/sim/scenarios';
import { buildComparePath } from '../../lib/compareShare';
import { formulaCodexHref } from '../../lib/formulaCodex';
import {
  COMPARE_SCENARIO_SET_VERSION, classifyCurrentScenario, pickKeyOf, type CompareScenarioPickSpec,
} from '../../lib/sim/compareScenarios';
import type {
  CombatantSummary, CoverageSummary, PerTurnMetrics, ResolvedScenario, SimMetrics, SimOptions, SimResult,
} from '../../lib/sim/types';
import { SIM_TRACE_FULL_MAX_EVENTS } from '../../lib/sim/types';
import type { ScenarioDef } from '../../lib/types';
import { BuildWorkspaceNav } from '../build/BuildWorkspaceNav';
import { SimSettingsPanel } from '../sim/SimSettingsPanel';
import { ScenarioNotices, ScenarioPickerModal, ScenarioBadges, resolvedScenarioDef, scenarioGateTag } from './ScenarioPicker';
import { EmptyState, CreatureSprite } from '../../components/ui';
import { InfoTip } from '../../components/InfoTip';
import { GameIcon } from '../../components/GameIcon';
import { StatTile } from '../../components/obsidian';
import {
  useContextMenu, useContextMenuTrigger, menuItem, type UseContextMenuApi,
} from '../../components/ContextMenu';
import { copyTextToClipboard } from '../../lib/submissions';
import {
  NumbersObservatoryRail, buildIdentityClass, buildIdentityGoal, numbersModeLabel, numbersStickyStats,
  type ObservatoryMetric, type ObservatoryScenarioTag,
} from './numbersSticky';
import {
  DEFAULT_REPLAY_FILTERS, ENEMIES_PREVIEW_LIMIT, EVENTS_PREVIEW_LIMIT, LOG_PREVIEW_LIMIT,
  NUMBERS_SECTION_TARGETS, REPLAY_IMPORTANCE_PRESETS, SOURCES_PREVIEW_LIMIT,
  computeReplayImportance, countHiddenReplayBeats, countHiddenRoutineBeats, filterReplayBeats,
  isKeyReplayBeat, isLogLineActiveTurn, nearestVisibleReplayIndex, nextVisibleKeyReplayIndex,
  nextVisibleReplayIndex, numbersSectionAnchor, numbersSectionScrollTarget, parseReplayJumpEvent,
  previewList, readNumbersSectionRequest, replayClampBeatIndex, replayStepVisibleTurnIndex,
  visibleTurnStartIndex,
  type BeatImportance, type FilteredReplayBeat, type NumbersSection, type ReplayEventFilters,
  type ReplayImportancePreset,
} from './numbersOnePage';
import {
  loadNumbersTicks, resetNumbersTicks, saveNumbersTicks, subscribeNumbersTicks,
} from './numbersTicks';
import { renderStatusText } from '../../lib/statusText';
import { CLASS_SLUG, classColor, formatNumber } from '../../lib/format';
import {
  ContributionBars, MiniStackedBar, OutcomeRangeBars, TurnBarsChart,
  type ContributionRow, type OutcomeRangeRow, type StackSegment,
} from './replay/CombatCharts';
import { buildReplayInsights } from './replay/insights';
import {
  applyRunOptionsPatch,
  encodeRunOptionsParam,
  readRunOptionsPatchFromSearch,
  writeStoredNumbersRun,
  BattleTimeline, ReplayControls, ReplayStage,
  buildReplayOutcome, buildReplayPlan, clearStoredNumbersScenario, findBeatIndexBySeq, numbersScenarioSourceLabel,
  readNumbersRouteSelection, resolveInitialNumbersScenario, resolveNumbersPick, suggestNumbersAutoPick,
  writeStoredNumbersScenario,
  type NumbersScenarioSource, type ReplayBeat, type ReplayPlan, type ReplayRngMode,
  type LadderCheck, type NumbersTab, type FitScoreInfo,
  RUN_ENGINE_CAPABILITIES, INSTABILITY_HONEST_STATE, applyRunControlPatch, readRunControls,
  evaluateBenchmarkLadder, evaluateObjectiveOutcome, readFitScore, runOverrideSummary,
  suggestBenchmarkLadder, describeDifficultySetting, difficultyOptions, instabilityOptions,
  objectiveOptions, describeInstability,
  loadReplaySpeed, normalizeReplaySpeed, replayTraceForMode, saveReplaySpeed,
  readNumbersUrlState, shortScenarioLabel, writeNumbersUrlState,
} from './replay';
import '../sim/sim.css';
import './numbers.css';

// Lazy-mount the embedded Optimize / Upgrade sub-tabs so their chunks/CSS only load when visited.
const OptimizeWorkspace = lazy(() => import('./OptimizePage').then((m) => ({ default: m.OptimizeWorkspace })));
const UpgradeWorkspace = lazy(() => import('../upgrade/UpgradePage').then((m) => ({ default: m.UpgradeWorkspace })));

const NOTICE_VISIBLE_MS = 6000;

type EnemyCombatantRuntime = CombatantSummary & {
  wave?: number;
  uid?: string;
  level?: number;
  isBoss?: boolean;
  isProxy?: boolean;
  isDummy?: boolean;
  creatureId?: string | null;
};

interface EnemyRow {
  key: string;
  wave: number | null;
  slot: number | null;
  name: string;
  klass: string;
  level: number | null;
  traits: string[];
  gems: string[];
  hpRemaining: number;
  maxHp: number;
  hpPct: number;
  tags: string[];
  sprite: string | null;
  isDummy: boolean;
  isProxy: boolean;
}

function readRouteNotice(state: unknown): string | null {
  if (!state || typeof state !== 'object') return null;
  const notice = (state as { notice?: unknown }).notice;
  return typeof notice === 'string' && notice.trim() ? notice.trim() : null;
}

/** Detect Compare/Upgrade optimizer handoff route state that must survive URL canonicalization. */
function looksLikeOptimizeHandoff(state: unknown): boolean {
  if (!state || typeof state !== 'object') return false;
  const s = state as { preselectGearPolicy?: unknown; gearPolicy?: unknown; stageId?: unknown; gearCaps?: unknown };
  const gear = s.preselectGearPolicy ?? s.gearPolicy;
  if (gear === 'free' || gear === 'upgrade' || gear === 'keep') return true;
  return typeof s.stageId === 'string' && !!s.gearCaps && typeof s.gearCaps === 'object';
}

type BreakdownTone = 'gold' | 'violet' | 'enemy' | 'info' | 'ally' | 'status' | 'muted';

function breakdownTone(kind: string): BreakdownTone {
  switch (kind) {
    case 'attack': return 'gold';
    case 'spell': return 'violet';
    case 'burning':
    case 'bleeding': return 'enemy';
    case 'poisoned': return 'ally';
    case 'trait': return 'info';
    case 'perk': return 'status';
    case 'relic': return 'info';
    default: return 'muted';
  }
}

function parseEnemyPos(c: EnemyCombatantRuntime): { wave: number | null; slot: number | null } {
  let wave = typeof c.wave === 'number' && Number.isFinite(c.wave) ? c.wave : null;
  let slot = typeof c.slot === 'number' && Number.isFinite(c.slot) ? c.slot : null;
  if (c.uid) {
    const m = /^enemy:w(\d+):s(\d+):/.exec(c.uid);
    if (m) {
      if (wave == null) wave = Number(m[1]);
      if (slot == null) slot = Number(m[2]);
    } else if (/^enemy:legacy:/.test(c.uid) && wave == null) {
      wave = 0;
    }
  }
  return { wave, slot };
}

function mergeScenarioWarnings(resolved: ResolvedScenario, assumptions: string[]): ResolvedScenario {
  const extra = assumptions
    .filter((line) => line.startsWith('Warning: '))
    .map((line) => line.slice('Warning: '.length).trim())
    .filter(Boolean);
  if (extra.length === 0) return resolved;
  const warnings = [...resolved.warnings];
  const seen = new Set(warnings.map((w) => w.toLowerCase()));
  for (const warning of extra) {
    const key = warning.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      warnings.push(warning);
    }
  }
  return { ...resolved, warnings };
}

function waveNumbersForTurns(
  perTurn: PerTurnMetrics[],
  combatants: CombatantSummary[],
  wavesTotal: number,
): (number | null)[] {
  if (perTurn.length === 0) return [];
  if (wavesTotal <= 1) return perTurn.map(() => (wavesTotal === 1 ? 1 : null));
  const waveHp: number[] = Array.from({ length: wavesTotal }, () => 0);
  for (const c of combatants) {
    if (c.side !== 'enemy') continue;
    const pos = parseEnemyPos(c as EnemyCombatantRuntime);
    const w = pos.wave ?? 0;
    if (w >= 0 && w < waveHp.length) waveHp[w] += Math.max(0, c.maxHp);
  }
  const total = waveHp.reduce((sum, hp) => sum + hp, 0);
  if (total <= 0 || waveHp.some((hp) => hp <= 0)) return perTurn.map(() => null);
  const cumulative: number[] = [];
  let acc = 0;
  for (const hp of waveHp) {
    acc += hp;
    cumulative.push(acc);
  }
  const eps = total * 0.0015;
  let prevSpent = 0;
  return perTurn.map((pt, i) => {
    const frac = Math.max(0, Math.min(100, pt.enemyHpRemainingPct)) / 100;
    const spent = (1 - frac) * total;
    let wave = 1;
    while (wave < wavesTotal && spent > cumulative[wave - 1] + eps) wave += 1;
    if (wave < wavesTotal && spent <= cumulative[wave - 1] + eps && prevSpent >= cumulative[wave - 1] - eps && i > 0) {
      wave += 1;
    }
    prevSpent = spent;
    return wave;
  });
}

function enemyTagTone(tag: string): 'neutral' | 'warn' | 'bad' | 'info' {
  if (/proxy|synthetic/i.test(tag)) return 'warn';
  if (/boss/i.test(tag)) return 'bad';
  if (/dummy/i.test(tag)) return 'neutral';
  return 'info';
}

interface CoverageTierInfo {
  exact: number;
  approx: number;
  unmodeled: number;
  total: number;
  exactPct: number;
  approxPct: number;
  unmodeledPct: number;
  modeledPct: number;
}

function coverageTierInfo(coverage: CoverageSummary): CoverageTierInfo {
  const exact = coverage.clauses?.exact ?? coverage.exact ?? coverage.tierCounts?.exact ?? 0;
  const approx = coverage.clauses?.approx ?? coverage.approx ?? coverage.tierCounts?.approx ?? 0;
  const unmodeled = coverage.clauses?.unmodeled ?? coverage.unmodeled ?? coverage.tierCounts?.unmodeled
    ?? Math.max(0, coverage.total - coverage.modeled);
  const total = exact + approx + unmodeled;
  const pct = (n: number) => (total > 0 ? Math.round((n / total) * 1000) / 10 : 0);
  return {
    exact, approx, unmodeled, total,
    exactPct: pct(exact), approxPct: pct(approx), unmodeledPct: pct(unmodeled), modeledPct: pct(exact + approx),
  };
}

interface CoverageUnmodeledRow {
  name: string;
  slotLabel?: string;
  parts: string[];
  assumptions: string[];
}
interface CoverageApproxRow {
  name: string;
  slotLabel?: string;
  clauses: string[];
  assumptions: string[];
}
interface CoverageDetails {
  unmodeled: CoverageUnmodeledRow[];
  approx: CoverageApproxRow[];
  assumptions: string[];
}

function coverageEntryDetails(coverage: CoverageSummary): CoverageDetails {
  const unmodeled: CoverageUnmodeledRow[] = [];
  const approx: CoverageApproxRow[] = [];
  const allAssumptions = new Set<string>();
  for (const entry of coverage.entries) {
    const assumptions = new Set<string>();
    for (const id of entry.assumptionIds ?? []) { assumptions.add(id); allAssumptions.add(id); }
    const parts: string[] = [];
    const approxClauses: string[] = [];
    for (const clause of entry.clauses ?? []) {
      for (const id of clause.assumptionIds ?? []) { assumptions.add(id); allAssumptions.add(id); }
      if (clause.tier === 'unmodeled') {
        const reason = clause.unmodeledReason ?? 'unmodeled';
        parts.push(clause.text ? `${reason}: ${clause.text}` : reason);
      } else if (clause.tier === 'approx') {
        const text = clause.text?.trim() || clause.actionTypes.join('/') || 'approx clause';
        const ids = clause.assumptionIds?.length ? ` [${clause.assumptionIds.join(', ')}]` : '';
        approxClauses.push(`${text}${ids}`);
      }
    }
    for (const part of entry.unmodeledParts ?? []) if (!parts.includes(part)) parts.push(part);
    if (!entry.modeled && parts.length === 0) {
      const reason = entry.ignored?.trim();
      parts.push(reason || 'Not modeled by the engine.');
    }
    if (parts.length > 0) {
      unmodeled.push({ name: entry.name, ...(entry.slotLabel ? { slotLabel: entry.slotLabel } : {}), parts: [...new Set(parts)], assumptions: [...assumptions] });
    }
    if (approxClauses.length > 0) {
      approx.push({ name: entry.name, ...(entry.slotLabel ? { slotLabel: entry.slotLabel } : {}), clauses: [...new Set(approxClauses)], assumptions: [...assumptions] });
    }
  }
  return { unmodeled, approx, assumptions: [...allAssumptions].sort() };
}

function CoverageStackedBar({ tiers, label }: { tiers: CoverageTierInfo; label: string }) {
  return (
    <div className="numbers-cov-bar" role="img" aria-label={`${label}: ${tiers.exactPct}% exact, ${tiers.approxPct}% approx, ${tiers.unmodeledPct}% unmodeled`}>
      <span className="is-exact" style={{ width: `${tiers.exactPct}%` }} />
      <span className="is-approx" style={{ width: `${tiers.approxPct}%` }} />
      <span className="is-unmodeled" style={{ width: `${tiers.unmodeledPct}%` }} />
    </div>
  );
}

function CoverageTierStats({ coverage }: { coverage: CoverageSummary }) {
  const tiers = coverageTierInfo(coverage);
  return (
    <div className="numbers-cov-tiers" role="list" aria-label="Coverage tiers">
      <div className="numbers-cov-tier is-exact" role="listitem">
        <span className="numbers-cov-tier-label">Exact</span>
        <strong>{formatNumber(tiers.exact)}</strong>
        <span className="numbers-cov-tier-sub">{tiers.exactPct}%</span>
      </div>
      <div className="numbers-cov-tier is-approx" role="listitem">
        <span className="numbers-cov-tier-label">Approx</span>
        <strong>{formatNumber(tiers.approx)}</strong>
        <span className="numbers-cov-tier-sub">{tiers.approxPct}%</span>
      </div>
      <div className="numbers-cov-tier is-unmodeled" role="listitem">
        <span className="numbers-cov-tier-label">Unmodeled</span>
        <strong>{formatNumber(tiers.unmodeled)}</strong>
        <span className="numbers-cov-tier-sub">{tiers.unmodeledPct}%</span>
      </div>
    </div>
  );
}

function CoverageDetailLists({ coverage, scope }: { coverage: CoverageSummary; scope?: 'enemy' }) {
  const details = coverageEntryDetails(coverage);
  const modeledEntries = coverage.entries.filter((entry) => entry.modeled);
  const enemy = scope === 'enemy';
  return (
    <div className="numbers-cov-block">
      <div className="sim-coverage-grid numbers-cov-grid">
        <div>
          <h3>{enemy ? 'Unmodeled enemy parts' : 'Unmodeled parts'} ({details.unmodeled.length})</h3>
          {details.unmodeled.length === 0 ? (
            <p className="sim-muted"><CheckCircle2 size={12} aria-hidden="true" /> None recorded.</p>
          ) : (
            <ul className="sim-cov-list">
              {details.unmodeled.map((entry, i) => (
                <li key={`${entry.name}-${i}`}>
                  <strong>{entry.slotLabel ? `${entry.slotLabel} · ` : ''}{entry.name}</strong>
                  {entry.parts.length > 0 && <> — {entry.parts.join(' · ')}</>}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <h3>{enemy ? 'Modeled enemy rules' : 'Modeled rules'} ({modeledEntries.length})</h3>
          {modeledEntries.length === 0 ? (
            <p className="sim-muted">No modeled {enemy ? 'enemy effects' : 'effects'} recorded.</p>
          ) : (
            <ul className="sim-cov-list">
              {modeledEntries.map((entry, i) => (
                <li key={`${entry.slotLabel ?? ''}-${entry.name}-${i}`}>
                  <strong>{entry.slotLabel ? `${entry.slotLabel} · ` : ''}{entry.name}</strong>
                  {entry.rules.length > 0 ? ` — ${entry.rules.join('; ')}` : ''}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <h3>Approx clauses ({details.approx.length})</h3>
          {details.approx.length === 0 ? (
            <p className="sim-muted">No approx clauses.</p>
          ) : (
            <ul className="sim-cov-list">
              {details.approx.map((entry, i) => (
                <li key={`${entry.name}-${i}`}>
                  <strong>{entry.slotLabel ? `${entry.slotLabel} · ` : ''}{entry.name}</strong>
                  {entry.clauses.map((clause, ci) => <span className="numbers-cov-approx" key={ci}>{clause}</span>)}
                </li>
              ))}
            </ul>
          )}
          <details className="numbers-cov-ids">
            <summary>Parser &amp; assumption IDs ({details.assumptions.length})</summary>
            {details.assumptions.length === 0 ? (
              <p className="sim-muted">None recorded.</p>
            ) : (
              <p className="numbers-cov-assumption-ids">
                {details.assumptions.map((id) => <code key={id}>{id}</code>)}
              </p>
            )}
          </details>
        </div>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------------
 * Count-up value for hero tiles (respects reduced motion)
 * -------------------------------------------------------------------------- */
function CountUp({ value, format }: { value: number; format: (n: number) => string }) {
  const [display, setDisplay] = useState(value);
  useEffect(() => {
    if (!Number.isFinite(value)) { setDisplay(value); return undefined; }
    let reduce = false;
    try { reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { reduce = false; }
    if (reduce) { setDisplay(value); return undefined; }
    let raf = 0;
    let start: number | null = null;
    const duration = 620;
    const tick = (t: number) => {
      if (start == null) start = t;
      const p = Math.min(1, (t - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplay(value * eased);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    setDisplay(0);
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{format(display)}</>;
}

const fmtInt = (n: number) => formatNumber(Math.max(0, Math.round(n)));
const fmtPct = (n: number) => `${formatNumber(Math.round(n * 10) / 10)}%`;
const fmtDmg = (n: number) => formatDamage(Math.max(0, Math.round(n)));

function formatDurationMs(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0s';
  const sec = ms / 1000;
  if (sec >= 60) {
    const m = Math.floor(sec / 60);
    const s = Math.round(sec - m * 60);
    return `${m}m ${s}s`;
  }
  return `${sec.toFixed(1)}s`;
}

function prefersReducedMotionNow(): boolean {
  try {
    return typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

function scenarioKeyFromOptions(options: SimOptions, data: ReturnType<typeof useAppData>['data'], index: ReturnType<typeof useAppData>['index']): string | null {
  if (options.scenario === 'library' && options.scenarioId) return `library:${options.scenarioId}`;
  const cls = classifyCurrentScenario(options, data, index);
  if (cls.identity === 'dummy' || cls.identity === 'enemy-attack' || (cls.identity ?? '').startsWith('library:')) return cls.identity;
  return null;
}

function ClassChip({ klass }: { klass?: string | null }) {
  if (!klass) return <span className="numbers-class-chip is-unknown">—</span>;
  const slug = CLASS_SLUG[klass] ?? 'unknown';
  return (
    <span className={`numbers-class-chip class-${slug}`} style={{ '--chip-color': classColor(klass) } as React.CSSProperties}>
      <i aria-hidden="true" />
      {klass}
    </span>
  );
}

function TickChoiceGroup({
  ariaLabel, value, options, onChange, disabled = false, testPrefix = '',
}: {
  ariaLabel: string;
  value: number | string;
  options: readonly { value: number | string; label: string }[];
  onChange: (value: string) => void;
  disabled?: boolean;
  testPrefix?: string;
}) {
  return (
    <div className="numbers-tick-choice" role="group" aria-label={ariaLabel}>
      {options.map((opt) => {
        const active = String(opt.value) === String(value);
        return (
          <label key={String(opt.value)} className={`numbers-tick-opt${active ? ' is-on' : ''}`}>
            <input
              type="checkbox"
              checked={active}
              disabled={disabled}
              data-override-tick={testPrefix ? `${testPrefix}:${opt.value}` : undefined}
              onChange={() => onChange(String(opt.value))}
            />
            <span>{opt.label}</span>
          </label>
        );
      })}
    </div>
  );
}

function MiniEnemyArt({ row }: { row: EnemyRow }) {
  if (row.sprite) {
    return <CreatureSprite name={row.name} sprite={row.sprite} klass={row.klass} size="xs" className="numbers-mini-sprite" />;
  }
  if (row.isDummy) return <span className="numbers-mini-dummy" aria-hidden="true"><i /></span>;
  return (
    <span className="numbers-mini-sigil">
      <GameIcon kind="class" id={row.klass || 'chaos'} size={20} animate="none" title={`${row.klass || 'Enemy'} class sigil`} />
    </span>
  );
}

/* --------------------------------------------------------------------------
 * Replay row primitives with shared ContextMenu triggers
 * -------------------------------------------------------------------------- */

function TurnChipButton({
  turn, count, active, menuApi, onSeek, onCopyTurn,
}: {
  turn: number;
  count: number;
  active: boolean;
  menuApi: UseContextMenuApi;
  onSeek: () => void;
  onCopyTurn: () => void;
}) {
  const trigger = useContextMenuTrigger(menuApi, () => [
    menuItem('seek-turn', `Seek to T${turn}`, onSeek),
    menuItem('copy-turn', 'Copy turn summary', onCopyTurn),
  ]);
  return (
    <button
      type="button"
      className={`numbers-turn-chip${active ? ' is-active' : ''}`}
      aria-pressed={active}
      aria-label={`Turn ${turn} — ${count} event${count === 1 ? '' : 's'}`}
      onClick={onSeek}
      {...trigger}
    >
      T{turn}<em>{count}</em>
    </button>
  );
}

function ReplayEventRow({
  beat, index, active, isKeyBeat, menuApi, onSeek, onCopy,
}: {
  beat: ReplayBeat;
  index: number;
  active: boolean;
  isKeyBeat: boolean;
  menuApi: UseContextMenuApi;
  onSeek: () => void;
  onCopy: () => void;
}) {
  const trigger = useContextMenuTrigger(menuApi, () => [
    menuItem('seek-event', `Seek to event (T${beat.turn})`, onSeek),
    menuItem('copy-event', 'Copy event summary', onCopy),
  ]);
  return (
    <button
      type="button"
      className={`numbers-events-row${active ? ' is-active' : ''}${isKeyBeat ? ' is-key' : ''}`}
      aria-current={active ? 'true' : undefined}
      data-event-index={index}
      onClick={onSeek}
      {...trigger}
    >
      <span className="numbers-events-turn">T{beat.turn}</span>
      <span className={`numbers-events-kind is-${beat.tone}`}>{beat.kind}</span>
      {isKeyBeat && <span className="numbers-key-badge">Key</span>}
      <span className="numbers-events-label">{beat.label}</span>
    </button>
  );
}

/* --------------------------------------------------------------------------
 * Landing charts
 * -------------------------------------------------------------------------- */
function TurnChart({
  perTurn, wavesTotal, waveTurnNumbers, activeTurn = null, compact = false,
}: {
  perTurn: PerTurnMetrics[];
  wavesTotal: number;
  waveTurnNumbers: (number | null)[];
  activeTurn?: number | null;
  compact?: boolean;
}) {
  const n = Math.max(1, perTurn.length);
  const maxDamage = Math.max(1, ...perTurn.flatMap((pt) => [pt.damage, pt.damageTaken]));
  const pts = (key: 'enemyHpRemainingPct' | 'teamHpRemainingPct') => perTurn.map((pt, i) => {
    const x = ((i + 0.5) / n) * 100;
    const y = 100 - Math.max(0, Math.min(100, pt[key]));
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  }).join(' ');
  if (perTurn.length === 0) return <p className="sim-muted">No turns recorded.</p>;
  return (
    <div className={`numbers-chart${compact ? ' is-compact' : ''}`} role="img" aria-label={`Damage and HP by turn across ${perTurn.length} turn${perTurn.length === 1 ? '' : 's'}`}>
      <div className="numbers-chart-legend" aria-hidden="true">
        <span><i className="is-dmg" /> Damage</span>
        <span><i className="is-taken" /> Taken</span>
        <span><i className="is-enemy" /> Enemy HP</span>
        <span><i className="is-team" /> Team HP</span>
      </div>
      <div className="numbers-chart-grid">
        <div className="numbers-chart-yaxis" aria-hidden="true">
          <span>{fmtDmg(maxDamage)}</span><span>0</span>
        </div>
        <div className="numbers-chart-plot" style={{ minHeight: compact ? 84 : 132 }}>
          <svg className="numbers-chart-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <line x1="0" y1="50" x2="100" y2="50" className="is-grid" />
            <polyline points={pts('enemyHpRemainingPct')} className="is-enemy" vectorEffect="non-scaling-stroke" />
            <polyline points={pts('teamHpRemainingPct')} className="is-team" vectorEffect="non-scaling-stroke" />
            {perTurn.map((pt, i) => {
              const x = ((i + 0.5) / n) * 100;
              return (
                <g key={pt.turn}>
                  <circle cx={x} cy={100 - Math.max(0, Math.min(100, pt.enemyHpRemainingPct))} r="2.2" className="is-enemy" />
                  <circle cx={x} cy={100 - Math.max(0, Math.min(100, pt.teamHpRemainingPct))} r="2.2" className="is-team" />
                </g>
              );
            })}
          </svg>
          <div className="numbers-chart-cols" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
            {perTurn.map((pt, idx) => {
              const wave = wavesTotal > 1 ? waveTurnNumbers[idx] : null;
              return (
                <div className={`numbers-chart-col${pt.turn === activeTurn ? ' is-active' : ''}`} key={pt.turn} data-wave={wave ?? undefined}>
                  <span className="numbers-chart-bar is-dmg" style={{ height: `${Math.max(2, (pt.damage / maxDamage) * 100)}%` }} />
                  <span className="numbers-chart-bar is-taken" style={{ height: `${Math.max(2, (pt.damageTaken / maxDamage) * 100)}%` }} />
                </div>
              );
            })}
          </div>
        </div>
        <div className="numbers-chart-yaxis is-right" aria-hidden="true"><span>100%</span><span>0%</span></div>
      </div>
      <div className="numbers-chart-xaxis" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }} aria-hidden="true">
        {perTurn.map((pt, idx) => (
          <span key={pt.turn} className={pt.turn === activeTurn ? 'is-active' : undefined}>T{pt.turn}{wavesTotal > 1 && waveTurnNumbers[idx] != null ? `·W${waveTurnNumbers[idx]}` : ''}</span>
        ))}
      </div>
    </div>
  );
}

function OutcomeBars({
  enemyHpRemainingPct, teamHpRemainingPct, isClear, targetHp, encounterHp, metrics,
}: {
  enemyHpRemainingPct: number;
  teamHpRemainingPct: number;
  isClear: boolean;
  targetHp: number;
  encounterHp: number;
  metrics: SimMetrics;
}) {
  const enemyRemoved = isClear ? Math.max(0, 100 - enemyHpRemainingPct) : Math.max(0, 100 - enemyHpRemainingPct);
  return (
    <div className="numbers-outcome-bars">
      <div className="numbers-outcome-row">
        <span className="numbers-outcome-label">{isClear ? 'Enemy HP removed' : 'Target HP removed'}</span>
        <span className="numbers-outcome-track"><span className="is-enemy" style={{ width: `${enemyRemoved}%` }} /></span>
        <strong>{Math.round(enemyRemoved)}%</strong>
      </div>
      <div className="numbers-outcome-row">
        <span className="numbers-outcome-label">Team HP left</span>
        <span className="numbers-outcome-track"><span className={`is-team${teamHpRemainingPct < 50 ? ' is-low' : ''}`} style={{ width: `${Math.max(0, Math.min(100, teamHpRemainingPct))}%` }} /></span>
        <strong>{formatNumber(teamHpRemainingPct)}%</strong>
      </div>
      <div className="numbers-outcome-facts">
        <span><span className="sr-only">Credited / raw damage: </span>DMG {fmtDmg(metrics.totalDamage)}{metrics.rawDamage != null && metrics.rawDamage > metrics.totalDamage ? ` / raw ${fmtDmg(metrics.rawDamage)}` : ''}</span>
        <span>Took {fmtDmg(metrics.damageTaken)}</span>
        <span>{metrics.deaths} death{metrics.deaths === 1 ? '' : 's'}</span>
        {isClear && <span>HP {fmtDmg(targetHp)}{encounterHp > targetHp ? ` / ${fmtDmg(encounterHp)}` : ''}</span>}
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------------
 * Run overrides drawer
 * -------------------------------------------------------------------------- */
function RunOverridesDrawer({
  open, onClose, options, onChange, defaults, overrideCount, overrideItems,
  ladderChecks, ladderPending, onResetOverrides, returnFocusRef,
}: {
  open: boolean;
  onClose: () => void;
  options: SimOptions;
  onChange: (next: SimOptions) => void;
  defaults: SimOptions;
  overrideCount: number;
  overrideItems: string[];
  ladderChecks: LadderCheck[];
  ladderPending: boolean;
  onResetOverrides: () => void;
  returnFocusRef: React.RefObject<HTMLButtonElement | null>;
}) {
  const drawerRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const controls = readRunControls(options);

  useEffect(() => {
    if (!open) return undefined;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const timer = window.setTimeout(() => closeRef.current?.focus({ preventScroll: true }), 0);
    const onKey = (e: KeyboardEvent) => {
      const root = drawerRef.current;
      if (!root || !isTopmostModalDialog(root) || hasOpenMenu()) return;
      if (isEscapeKeyEvent(e)) { e.preventDefault(); onClose(); return; }
      if (e.key !== 'Tab' || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      const focusables = Array.from(root.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )).filter((el) => el.getClientRects().length > 0);
      if (focusables.length === 0) { e.preventDefault(); root.focus({ preventScroll: true }); return; }
      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      const active = document.activeElement as HTMLElement | null;
      const inside = !!active && root.contains(active);
      if (e.shiftKey) {
        if (!inside || active === first || active === root) { e.preventDefault(); last.focus(); }
      } else if (!inside || active === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      const target = previous ?? returnFocusRef.current;
      if (target && document.contains(target)) window.setTimeout(() => target.focus({ preventScroll: true }), 0);
    };
  }, [open, onClose, returnFocusRef]);

  if (!open) return null;
  const setControl = (patch: Parameters<typeof applyRunControlPatch>[1]) => {
    const next = applyRunControlPatch(options, patch);
    if (next !== options) onChange(next);
  };
  const objective = controls.objective;

  return (
    <div className="numbers-drawer-layer" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <aside ref={drawerRef} id="numbers-overrides-drawer" className="numbers-drawer numbers-overrides-drawer" role="dialog" aria-modal="true" aria-labelledby="numbers-overrides-title" tabIndex={-1}>
        <header className="numbers-drawer-head">
          <div className="numbers-drawer-title-wrap">
            <div className="obs-kicker">This run only</div>
            <h2 id="numbers-overrides-title" className="numbers-drawer-title">Run overrides</h2>
          </div>
          <button ref={closeRef} type="button" className="icon-btn numbers-drawer-close" onClick={onClose} aria-label="Close run overrides (Esc)">
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        <div className="numbers-drawer-body">
          <div className="numbers-overrides-top">
            <span className="numbers-overrides-count">
              {overrideCount} override{overrideCount === 1 ? '' : 's'}
            </span>
            <Link to="/settings?section=sim" className="numbers-settings-link" onClick={onClose}>
              Settings › Sim &amp; replay
            </Link>
          </div>
          {overrideItems.length > 0 && (
            <p className="numbers-overrides-list">{overrideItems.join(' · ')}</p>
          )}

          <section className="numbers-overrides-section" aria-label="Difficulty, objective and instability">
            <div className="numbers-override-grid">
              <div className="numbers-override-field">
                <span className="numbers-override-field-label">
                  Difficulty 0–10 · Gate only
                  <InfoTip content={describeDifficultySetting(controls.difficulty)} label="Difficulty details" />
                </span>
                <TickChoiceGroup
                  ariaLabel="Difficulty 0 to 10"
                  value={controls.difficulty}
                  options={difficultyOptions().map((o) => ({ value: o.value, label: o.label }))}
                  onChange={(v) => setControl({ difficulty: Number(v) })}
                  disabled={!RUN_ENGINE_CAPABILITIES.difficulty}
                  testPrefix="difficulty"
                />
              </div>
              <div className="numbers-override-field">
                <span className="numbers-override-field-label">
                  Objective
                  <InfoTip content="Objective PASS/FAIL is evaluated on the Expected run." label="Objective details" />
                </span>
                <TickChoiceGroup
                  ariaLabel="Objective"
                  value={objective}
                  options={objectiveOptions().map((o) => ({ value: o.mode, label: o.label }))}
                  onChange={(v) => setControl({ objective: v as 'clear' | 'no-loss' | 'survival' })}
                  disabled={!RUN_ENGINE_CAPABILITIES.objective}
                  testPrefix="objective"
                />
              </div>
              {objective === 'survival' && (
                <label className="numbers-override-field">
                  <span>Survive turns</span>
                  <input
                    type="number"
                    className="input sim-num"
                    min={1}
                    max={20}
                    value={controls.survivalTurns}
                    onChange={(e) => setControl({ survivalTurns: Math.max(1, Math.min(20, Number(e.target.value) || 1)) })}
                    aria-label="Survival turns"
                  />
                </label>
              )}
              <div className="numbers-override-field numbers-instability-field">
                <span className="numbers-override-field-label">
                  Instability 0–5
                  <InfoTip content={INSTABILITY_HONEST_STATE} label="Instability details" />
                </span>
                <TickChoiceGroup
                  ariaLabel="Realm Instability 0 to 5"
                  value={controls.instability}
                  options={instabilityOptions().map((o) => ({ value: o.value, label: o.label }))}
                  onChange={(v) => setControl({ instability: Number(v) })}
                  disabled={!RUN_ENGINE_CAPABILITIES.instability}
                  testPrefix="instability"
                />
                <em>{describeInstability(controls.instability)}</em>
              </div>
            </div>
          </section>

          <SimSettingsPanel options={options} onChange={onChange} showScenario={false} showScenarioResolved={false} />

          <section className="numbers-overrides-section numbers-ladder-section" aria-label="Suggested benchmark ladder">
            <div className="numbers-ladder-head">
              <h3>Suggested ladder</h3>
              <span>Target · Boss/Nether · Anchor depth</span>
            </div>
            {ladderPending ? (
              <p className="sim-muted">Checking ladder…</p>
            ) : ladderChecks.length === 0 ? (
              <p className="sim-muted">Ladder checks appear when this drawer opens.</p>
            ) : (
              <ul className="numbers-ladder-list">
                {ladderChecks.map((check) => (
                  <li key={check.id} className={`numbers-ladder-item is-${check.pass === true ? 'pass' : check.pass === false ? 'fail' : 'na'}`}>
                    <span className="numbers-ladder-dot" aria-hidden="true">{check.pass === true ? '✓' : check.pass === false ? '✕' : '–'}</span>
                    <span className="numbers-ladder-main">
                      <strong>{check.label}</strong>
                      <em>{check.scenarioLabel}</em>
                    </span>
                    <span className={`numbers-ladder-status is-${check.pass === true ? 'pass' : check.pass === false ? 'fail' : 'na'}`}>{check.status}</span>
                    <span className="sr-only">{check.detail} {check.why.join(' ')}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <div className="numbers-drawer-foot">
            <button type="button" className="btn btn-sm btn-ghost" onClick={onResetOverrides} disabled={overrideCount === 0}>
              <RotateCcw size={12} aria-hidden="true" /> Reset overrides
            </button>
            <Link to="/settings?section=sim" className="btn btn-sm" onClick={onClose}>
              <Settings size={12} aria-hidden="true" /> Edit defaults
            </Link>
            <button type="button" className="btn btn-sm btn-primary" onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
}

/* --------------------------------------------------------------------------
 * Numbers cockpit
 * -------------------------------------------------------------------------- */
export function NumbersPage() {
  const { id } = useParams<{ id: string }>();
  return <NumbersCockpit key={id ?? 'missing-build'} id={id} />;
}

function NumbersCockpit({ id }: { id?: string }) {
  const { data, index } = useAppData();
  const build = useBuild(id);
  const location = useLocation();
  const navigate = useNavigate();
  const storageBuildId = build?.id ?? id ?? '';

  const [initialUrl] = useState(() => readNumbersUrlState(location.search));
  const [defaults] = useState<SimOptions>(() => loadSimOptions());
  const [initial] = useState(() => resolveInitialNumbersScenario({
    // Party-aware defaults: real library scenario + RD at least the party's highest acquisition depth.
    baseOptions: resolveDefaultSimOptions(defaults, build, data),
    build,
    buildId: build?.id ?? id ?? '',
    data,
    index,
    routeState: location.state,
    search: location.search,
  }));
  const [options, setOptions] = useState<SimOptions>(initial.options);
  const [scenarioSource, setScenarioSource] = useState<NumbersScenarioSource>(initial.source);
  const [scenarioReasons, setScenarioReasons] = useState<string[]>(initial.reasons);
  const [scenarioNotes] = useState<string[]>(initial.notes);
  const [fit, setFit] = useState<FitScoreInfo>(() => (
    initial.fitScore != null
      ? {
        score: initial.fitScore,
        label: `Fit ${initial.fitScore}%`,
        ...(initial.fit ? { breakdown: initial.fit } : {}),
        ...(initial.matchWhy ? { why: initial.matchWhy } : {}),
        ...(initial.changeHints ? { change: initial.changeHints } : {}),
      }
      : readFitScore([initial.pick, ...(initial.pick ? [initial.pick.summary] : [])])
  ));
  const [contextLabel, setContextLabel] = useState<string | null>(initial.contextLabel ?? null);
  const [changeHints, setChangeHints] = useState<string[]>(initial.changeHints ?? []);
  const [notice, setNotice] = useState<string | null>(() => readRouteNotice(location.state));
  const [initialRequest] = useState(() => readNumbersSectionRequest(location.search, location.hash));
  const [upgradeTargetKey, setUpgradeTargetKey] = useState<string | null>(initialUrl.target);
  const [optimizeHandoff, setOptimizeHandoff] = useState<unknown>(() => (
    looksLikeOptimizeHandoff(location.state) ? location.state : null
  ));
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsBtnRef = useRef<HTMLButtonElement>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [scenarioPopoverOpen, setScenarioPopoverOpen] = useState(false);
  const scenarioChipRef = useRef<HTMLDivElement>(null);
  const [replayRng, setReplayRng] = useState<ReplayRngMode>(initialUrl.rng);
  const [replaySpeed, setReplaySpeed] = useState<ReplaySpeed>(() => normalizeReplaySpeed(loadReplaySpeed()));
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [replayBeatSeq, setReplayBeatSeq] = useState<number | null>(initialUrl.beat);
  const [replayFilters, setReplayFilters] = useState<ReplayEventFilters>(() => {
    const stored = storageBuildId ? loadNumbersTicks(storageBuildId)?.replayPreset : undefined;
    return { ...DEFAULT_REPLAY_FILTERS, preset: stored === 'all' ? 'all' : 'important' };
  });
  const [replayOptionsOpen, setReplayOptionsOpen] = useState(false);
  const replayOptionsRef = useRef<HTMLDivElement>(null);
  const [jumpValue, setJumpValue] = useState('');
  const [fullResult, setFullResult] = useState<{ source: SimResult; result: SimResult } | null>(null);
  const [fullLoading, setFullLoading] = useState(false);
  const [fullError, setFullError] = useState<string | null>(null);
  const [logQuery, setLogQuery] = useState('');
  const [logExpanded, setLogExpanded] = useState(false);
  const [eventsExpanded, setEventsExpanded] = useState(false);
  const [sourcesExpanded, setSourcesExpanded] = useState(false);
  const [enemiesExpanded, setEnemiesExpanded] = useState(false);
  const [scenarioParam, setScenarioParam] = useState<string | null>(() => {
    if (initial.spec) return pickKeyOf(initial.spec);
    return scenarioKeyFromOptions(initial.options, data, index);
  });

  const numbersMenu = useContextMenu();
  const replayFiltersRef = useRef(replayFilters);
  replayFiltersRef.current = replayFilters;
  const tabRef = useRef<NumbersTab>(initialUrl.tab);
  const rngRef = useRef<ReplayRngMode>(initialUrl.rng);
  const replayBeatSeqRef = useRef<number | null>(initialUrl.beat);
  const replayPlayingRef = useRef(false);
  const replaySpeedRef = useRef<ReplaySpeed>(replaySpeed);
  replaySpeedRef.current = replaySpeed;
  const scenarioRef = useRef<string | null>(scenarioParam);
  const upgradeTargetRef = useRef<string | null>(initialUrl.target);
  const lastWrittenRef = useRef<string | null>(null);
  const initialResolvedRef = useRef(initial);
  initialResolvedRef.current = initial;
  const dataIndexRef = useRef({ data, index });
  dataIndexRef.current = { data, index };
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const pageRef = useRef<HTMLDivElement>(null);
  const lastPlanValueRef = useRef<unknown>(null);
  const loadReqRef = useRef(0);
  const hasCreatures = !!build && build.party.some((s) => s.creatureId);
  const initialScrollDoneRef = useRef(false);
  const scrollCancelRef = useRef<(() => void) | null>(null);

  // Clear one-shot route state (notice + scenario handoff already applied at init).
  useEffect(() => {
    const routeNotice = readRouteNotice(location.state);
    if (routeNotice) setNotice(routeNotice);
    if (location.state != null) {
      navigate(`${location.pathname}${location.search}${location.hash}`, { replace: true, state: null });
    }
  }, [location.state, location.pathname, location.search, location.hash, navigate]);

  useEffect(() => {
    if (!notice) return undefined;
    const t = window.setTimeout(() => setNotice(null), NOTICE_VISIBLE_MS);
    return () => window.clearTimeout(t);
  }, [notice]);

  const syncUrl = useCallback((patch?: {
    tab?: NumbersTab; beat?: number | null; rng?: ReplayRngMode; scenario?: string | null; target?: string | null;
  }) => {
    // Never rewrite the URL once another route/navigation has taken over the hash (e.g. a lazy
    // A stale URL-sync update must not hijack another route transition while a lazy route is loading.
    if (typeof window !== 'undefined') {
      const livePath = window.location.hash.replace(/^#/, '').split('?')[0].split('#')[0];
      if (livePath !== location.pathname) return;
    }
    const nextTab = patch?.tab ?? tabRef.current;
    const nextBeat = patch && 'beat' in patch ? patch.beat ?? null : replayBeatSeqRef.current;
    const nextRng = patch?.rng ?? rngRef.current;
    const nextScenario = patch && 'scenario' in patch ? patch.scenario ?? null : scenarioRef.current;
    const nextTarget = patch && 'target' in patch ? patch.target ?? null : upgradeTargetRef.current;
    const search = writeNumbersUrlState({
      tab: nextTab,
      target: nextTarget,
      beat: nextBeat,
      rng: nextRng,
      scenario: nextScenario ?? undefined,
      run: encodeRunOptionsParam(optionsRef.current),
    });
    if (search === location.search) {
      lastWrittenRef.current = null;
      return;
    }
    lastWrittenRef.current = search;
    navigate({ pathname: location.pathname, search, hash: location.hash }, { replace: true });
  }, [navigate, location.pathname, location.hash, location.search]);
  const syncUrlRef = useRef(syncUrl);
  syncUrlRef.current = syncUrl;

  /* ------------------------------------------------------------------------
   * One-page section landing (legacy ?tab= / #anchor deep links only — no nav UI)
   * ---------------------------------------------------------------------- */
  const cancelSectionScroll = useCallback(() => {
    const cancel = scrollCancelRef.current;
    scrollCancelRef.current = null;
    cancel?.();
  }, []);
  useEffect(() => () => cancelSectionScroll(), [cancelSectionScroll]);

  const workspaceTopPx = useCallback(() => {
    const raw = window.getComputedStyle(document.documentElement).getPropertyValue('--workspace-h');
    return Number.parseFloat(raw) || 34;
  }, []);

  const scrollToNumbersSection = useCallback((section: NumbersSection, behavior: ScrollBehavior = 'smooth') => {
    if (typeof window === 'undefined') return;
    cancelSectionScroll();
    const reduce = prefersReducedMotionNow();
    if (section === 'overview') {
      window.scrollTo({ top: 0, behavior: reduce ? 'auto' : behavior });
      return;
    }
    const el = document.getElementById(numbersSectionAnchor(section));
    if (!el) return;
    const top = numbersSectionScrollTarget(el.getBoundingClientRect().top + window.scrollY, workspaceTopPx(), 10);
    window.scrollTo({ top, behavior: reduce ? 'auto' : behavior });
  }, [cancelSectionScroll, workspaceTopPx]);

  const scrollToSectionStable = useCallback((section: NumbersSection) => {
    if (typeof window === 'undefined') return;
    cancelSectionScroll();
    let cancelled = false;
    let raf = 0;
    let stable = 0;
    let lastY = -1;
    let ro: ResizeObserver | null = null;
    let timer = 0;
    const start = typeof performance !== 'undefined' ? performance.now() : 0;
    const cleanup = () => {
      cancelled = true;
      if (raf) cancelAnimationFrame(raf);
      ro?.disconnect();
      window.clearTimeout(timer);
      window.removeEventListener('wheel', onUser);
      window.removeEventListener('touchstart', onUser);
      window.removeEventListener('pointerdown', onUser);
      window.removeEventListener('keydown', onUser);
      if (scrollCancelRef.current === cleanup) scrollCancelRef.current = null;
    };
    const onUser = () => cleanup();
    const apply = () => {
      if (cancelled) return;
      if (section === 'overview') {
        window.scrollTo(0, 0);
        stable = 3;
      } else {
        const el = document.getElementById(numbersSectionAnchor(section));
        if (el) {
          const top = numbersSectionScrollTarget(el.getBoundingClientRect().top + window.scrollY, workspaceTopPx(), 10);
          if (Math.abs(window.scrollY - top) > 1) window.scrollTo(0, top);
          const loading = document.querySelector('.numbers-optimize-loading') != null;
          const y = Math.round(window.scrollY);
          if (!loading && Math.abs(y - Math.round(top)) <= 1 && y === lastY) stable += 1;
          else stable = 0;
          lastY = y;
        }
      }
      const now = typeof performance !== 'undefined' ? performance.now() : 0;
      if (stable >= 3 || now - start > 2800) { cleanup(); return; }
      raf = requestAnimationFrame(apply);
    };
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        if (cancelled) return;
        if (raf) cancelAnimationFrame(raf);
        raf = requestAnimationFrame(apply);
      });
      ro.observe(document.documentElement);
      if (document.body) ro.observe(document.body);
    }
    timer = window.setTimeout(() => cleanup(), 3400);
    window.addEventListener('wheel', onUser, { passive: true });
    window.addEventListener('touchstart', onUser, { passive: true });
    window.addEventListener('pointerdown', onUser);
    window.addEventListener('keydown', onUser);
    scrollCancelRef.current = cleanup;
    raf = requestAnimationFrame(apply);
  }, [cancelSectionScroll, workspaceTopPx]);

  // Canonicalize the URL once after applying any handoff (`pick=` → `scenario=` + `run=`).
  useEffect(() => {
    syncUrl();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist the full run context for direct replay / session restore + keep the URL in sync.
  useEffect(() => {
    if (build) writeStoredNumbersRun(build.id, options);
    syncUrl();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options, build]);

  // External URL changes (back/forward, pasted links).
  useEffect(() => {
    if (location.search === lastWrittenRef.current) {
      // Consume our own replace() write once so a later back/forward to the same URL is still processed.
      lastWrittenRef.current = null;
      return;
    }
    const url = readNumbersUrlState(location.search);
    tabRef.current = url.tab;
    rngRef.current = url.rng;
    if (url.target !== upgradeTargetRef.current) {
      upgradeTargetRef.current = url.target;
      setUpgradeTargetKey(url.target);
    }
    setReplayRng(url.rng);
    if (url.beat !== replayBeatSeqRef.current) {
      replayBeatSeqRef.current = url.beat;
      setReplayBeatSeq(url.beat);
      replayPlayingRef.current = false;
      setReplayPlaying(false);
    }
    const request = readNumbersSectionRequest(location.search, location.hash);
    if (request.explicit) scrollToSectionStable(request.section);
    const runPatch = readRunOptionsPatchFromSearch(location.search);
    if (runPatch) {
      const token = encodeRunOptionsParam(optionsRef.current);
      const runRaw = new URLSearchParams(location.search ?? '').get('run');
      if (runRaw && token && runRaw === token) return;
      const merged = applyRunOptionsPatch(optionsRef.current, runPatch);
      optionsRef.current = merged;
      setOptions(merged);
      const key = scenarioKeyFromOptions(merged, dataIndexRef.current.data, dataIndexRef.current.index);
      if (key) {
        scenarioRef.current = key;
        setScenarioParam(key);
      }
      setScenarioSource('link');
      setScenarioReasons(['Restored run context from the link.']);
      return;
    }
    if (url.scenario !== scenarioRef.current) {
      const selection = readNumbersRouteSelection(null, location.search);
      if (selection?.kind === 'pick') {
        const resolved = resolveNumbersPick(selection.spec, optionsRef.current, dataIndexRef.current.data, dataIndexRef.current.index);
        if (resolved) {
          scenarioRef.current = pickKeyOf(selection.spec);
          setScenarioParam(scenarioRef.current);
          setOptions(resolved.options);
          setScenarioSource('link');
          setScenarioReasons(resolved.reasons.length ? resolved.reasons : ['Applied scenario from the link.']);
        }
      } else if (selection?.kind === 'options') {
        const merged = applyRunOptionsPatch(optionsRef.current, selection.patch);
        optionsRef.current = merged;
        setOptions(merged);
        setScenarioSource('link');
        setScenarioReasons(selection.reasons);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.search, location.hash]);

  const result = useMemo(() => {
    if (!build) return null;
    return evaluateBuild(build, data, index, options, 'numbers');
  }, [build, data, index, options]);

  const resolvedRaw = useMemo(() => resolveSimScenario(options, data, index), [options, data, index]);
  const e: SimMetrics | undefined = result?.expected;
  const actualClear = !!e && (e.waves != null || e.clearTurns != null);
  const resolved = useMemo<ResolvedScenario>(() => {
    if (resolvedRaw.objective === 'clear' && e && !actualClear) {
      return { ...resolvedRaw, kind: 'fallback-dummy', objective: 'dummy' };
    }
    return resolvedRaw;
  }, [resolvedRaw, e, actualClear]);
  const displayResolved = useMemo(() => {
    const merged = mergeScenarioWarnings(resolved, result?.assumptions ?? []);
    if (resolved.kind === 'fallback-dummy' && merged.warnings.length === 0) {
      return { ...merged, warnings: ['No simulatable enemies could be derived; using the training dummy instead.'] };
    }
    return merged;
  }, [resolved, result]);
  const summary = useMemo(() => describeScenario(displayResolved), [displayResolved]);
  const planIssues = useMemo(() => (build ? validateBuild(build, data, index) : []), [build, data, index]);
  const advisorProfile = useMemo(() => (build ? buildTeamProfile(build, data, index) : null), [build, data, index]);
  const advisorMeasured = useMemo(() => {
    if (!build || !result) return [];
    return measuredAdvice(result, options, build, advisorProfile, {
      limit: 3,
      benchmarkName: summary.label,
      settingsLabel: `${summary.detail} · Ally Lv ${formatNumber(displayResolved.allyLevel)} · ${options.horizon} turn${options.horizon === 1 ? '' : 's'} · ${options.gearMode === 'max' ? 'max gear' : 'benchmark gear'}`,
      ...(advisorProfile ? { buildFingerprint: advisorProfile.fingerprint } : {}),
    });
  }, [build, result, options, advisorProfile, summary.label, summary.detail, displayResolved.allyLevel]);

  const enemyRows = useMemo<EnemyRow[]>(() => {
    if (!e) return [];
    const enemies = e.combatants.filter((c) => c.side === 'enemy') as EnemyCombatantRuntime[];
    const isDummyLike = displayResolved.kind === 'dummy' || displayResolved.kind === 'fallback-dummy';
    const isLegacy = !!displayResolved.legacyPreset;
    const traceEnemies = e.trace?.combatants?.filter((c) => c.side === 'enemy') ?? [];
    return enemies.map((c, idx) => {
      const pos = parseEnemyPos(c);
      const spec = !isDummyLike && !isLegacy && pos.wave != null && pos.slot != null
        ? displayResolved.waves?.[pos.wave]?.[pos.slot]
        : undefined;
      const tc = traceEnemies.find((t) => (
        (c.uid && t.uid === c.uid)
        || (t.name === c.name && (t.slot ?? 0) === (pos.slot ?? 0) && (pos.wave == null || t.wave === pos.wave))
      ));
      const dummy = isDummyLike || tc?.isDummy === true;
      const proxy = !dummy && (c.isProxy === true || tc?.isProxy === true || !!spec?.proxyStats);
      const boss = !dummy && (c.isBoss === true || tc?.isBoss === true || spec?.isBoss === true);
      const tags: string[] = [];
      if (dummy) tags.push('Training dummy');
      else if (proxy) tags.push('Proxy stats');
      if (boss) tags.push('Boss');
      if (isLegacy) tags.push(displayResolved.legacyPreset === 'boss' ? 'Synthetic boss' : 'Synthetic enemy');
      const runtimeLevel = typeof c.level === 'number' && Number.isFinite(c.level) ? c.level : null;
      const specLevel = spec?.level != null && Number.isFinite(Number(spec.level)) ? Number(spec.level) : null;
      const level = runtimeLevel ?? specLevel ?? displayResolved.enemyLevel;
      const fallbackTraits = (spec?.traitIds ?? []).map((tid) => index.traitById.get(tid)?.name ?? tid).filter(Boolean);
      const traits = c.traits?.length ? c.traits : fallbackTraits;
      const specGems = (spec?.gems ?? []).map((g) => ({ name: index.spellById.get(g.spellId)?.name ?? g.spellId, tier: g.tier }));
      const gemNames = c.spellGems?.length ? c.spellGems : specGems.map((g) => g.name);
      const gems = gemNames.map((name) => {
        const hit = specGems.find((g) => g.name === name);
        return hit ? `${name} (T${hit.tier})` : name;
      });
      const maxHp = Math.max(0, c.maxHp ?? 0);
      const hpRemaining = Math.max(0, c.hpRemaining ?? 0);
      const hpPct = maxHp > 0 ? Math.round((hpRemaining / maxHp) * 1000) / 10 : 0;
      const creatureId = tc?.creatureId ?? null;
      const sprite = creatureId ? index.creatureById.get(creatureId)?.sprite ?? null : null;
      return {
        key: c.uid ?? `enemy-${idx}-${c.name}`, wave: isDummyLike ? null : pos.wave, slot: pos.slot,
        name: c.name || 'Enemy', klass: c.klass || '—', level, traits, gems,
        hpRemaining, maxHp, hpPct, tags, sprite, isDummy: dummy, isProxy: proxy,
      };
    });
  }, [e, displayResolved, index]);

  const isClear = actualClear;
  const wavesTotal = isClear && e ? (e.waves ?? (resolved.legacyPreset ? 1 : Math.max(1, resolved.waves.length || 1))) : 0;
  const wavesCleared = isClear && e ? (e.wavesCleared ?? (e.clearTurns != null ? wavesTotal : 0)) : 0;
  const clearTurns = e ? (e.clearTurns ?? e.ttkTurns) : null;
  const encounterHp = e ? (e.encounterHp ?? e.targetHp) : 0;
  const turnsUsed = e ? (isClear ? (clearTurns ?? Math.max(1, e.perTurn.length || options.horizon)) : options.horizon) : options.horizon;
  const waveTurnNumbers = useMemo(
    () => (e && isClear && wavesTotal > 1 ? waveNumbersForTurns(e.perTurn, e.combatants, wavesTotal) : []),
    [e, isClear, wavesTotal],
  );

  // Full trace (loaded on demand when the default trace hits its event cap).
  useEffect(() => {
    loadReqRef.current += 1;
    setFullResult(null);
    setFullLoading(false);
    setFullError(null);
  }, [result]);
  const activeResult = result && fullResult && fullResult.source === result ? fullResult.result : result;
  const expectedTrace = activeResult?.expected.trace ?? null;
  const timelinePlan: ReplayPlan = useMemo(
    () => buildReplayPlan(expectedTrace, { rngMode: 'expected', speed: 1 }),
    [expectedTrace],
  );

  // Unified Battle Ring stage: follows the selected RNG trace + shared playback state.
  const replaySelection = useMemo(
    () => (activeResult ? replayTraceForMode(activeResult, replayRng) : { trace: null, metrics: null }),
    [activeResult, replayRng],
  );
  const stageTrace = replaySelection.trace ?? expectedTrace;
  const stagePlan: ReplayPlan = useMemo(
    () => buildReplayPlan(stageTrace, { rngMode: replayRng, speed: replaySpeed }),
    [stageTrace, replayRng, replaySpeed],
  );
  const stagePlanRef = useRef(stagePlan);
  stagePlanRef.current = stagePlan;
  const stageBeatIndex = findBeatIndexBySeq(stagePlan, replayBeatSeq);
  const stageBeat = stagePlan.beats.length > 0 ? stagePlan.beats[stageBeatIndex] ?? null : null;
  const activeBeatTurn = stageBeat?.turn ?? null;
  const stageDurationMs = useMemo(
    () => stagePlan.beats.reduce((sum, beat) => sum + beat.durationMs, 0),
    [stagePlan],
  );
  const stageOutcome = useMemo(() => buildReplayOutcome({
    metrics: replaySelection.metrics,
    result: activeResult ?? null,
    mode: replayRng,
    trace: stageTrace,
    resolved: displayResolved,
  }), [replaySelection.metrics, activeResult, replayRng, stageTrace, displayResolved]);

  const stageMaxHp = useMemo(() => {
    const map: Record<string, number> = {};
    for (const lane of stagePlan.lanes) map[lane.key] = lane.combatant.maxHp;
    return map;
  }, [stagePlan]);
  const beatImportances = useMemo<BeatImportance[]>(
    () => computeReplayImportance(stagePlan.beats, stageMaxHp),
    [stagePlan, stageMaxHp],
  );
  const beatImportancesRef = useRef(beatImportances);
  beatImportancesRef.current = beatImportances;
  const visibleReplayEvents = useMemo<FilteredReplayBeat[]>(
    () => filterReplayBeats(stagePlan.beats, replayFilters, beatImportances),
    [stagePlan, replayFilters, beatImportances],
  );
  const visibleRef = useRef(visibleReplayEvents);
  visibleRef.current = visibleReplayEvents;
  const visibleIndices = useMemo(() => visibleReplayEvents.map((entry) => entry.index), [visibleReplayEvents]);
  const visibleIndicesRef = useRef(visibleIndices);
  visibleIndicesRef.current = visibleIndices;
  const visibleIndexSet = useMemo(() => new Set(visibleIndices), [visibleIndices]);
  const hiddenReplayCount = countHiddenReplayBeats(stagePlan.beats.length, visibleReplayEvents.length);
  const hiddenRoutineCount = useMemo(
    () => countHiddenRoutineBeats(stagePlan.beats, beatImportances, replayFilters),
    [stagePlan, beatImportances, replayFilters],
  );
  const keyBeatSeqs = useMemo(
    () => new Set(visibleReplayEvents.filter((entry) => entry.key).map((entry) => entry.beat.seq)),
    [visibleReplayEvents],
  );
  const visibleReplayTurns = useMemo(() => {
    const groups: { turn: number; firstIndex: number; beatIndices: number[] }[] = [];
    for (const entry of visibleReplayEvents) {
      const last = groups[groups.length - 1];
      if (last && last.turn === entry.beat.turn) last.beatIndices.push(entry.index);
      else groups.push({ turn: entry.beat.turn, firstIndex: entry.index, beatIndices: [entry.index] });
    }
    return groups;
  }, [visibleReplayEvents]);
  const isBeatVisible = useCallback((beat: ReplayBeat, index?: number) => {
    const i = typeof index === 'number' ? index : beat.index;
    return visibleIndexSet.has(i);
  }, [visibleIndexSet]);

  const applyStageBeatSeq = useCallback((seq: number | null) => {
    replayBeatSeqRef.current = seq;
    setReplayBeatSeq(seq);
  }, []);
  const applyStagePlaying = useCallback((next: boolean) => {
    replayPlayingRef.current = next;
    setReplayPlaying(next);
  }, []);
  const seekStageBeatIndex = useCallback((index: number) => {
    const p = stagePlanRef.current;
    if (p.beats.length === 0) return;
    const safe = replayClampBeatIndex(p, index);
    applyStagePlaying(false);
    const seq = p.beats[safe]!.seq;
    if (replayBeatSeqRef.current !== seq) applyStageBeatSeq(seq);
    syncUrlRef.current?.({ beat: seq });
  }, [applyStageBeatSeq, applyStagePlaying]);
  const seekStageVisibleIndex = useCallback((index: number) => {
    const indices = visibleIndicesRef.current;
    if (indices.length === 0) { seekStageBeatIndex(index); return; }
    const snapped = nearestVisibleReplayIndex(indices, index);
    seekStageBeatIndex(snapped ?? index);
  }, [seekStageBeatIndex]);
  const handleStageTogglePlay = useCallback(() => {
    const p = stagePlanRef.current;
    if (p.beats.length === 0) return;
    if (replayPlayingRef.current) {
      applyStagePlaying(false);
      return;
    }
    const indices = visibleIndicesRef.current;
    if (indices.length === 0) return;
    const cur = findBeatIndexBySeq(p, replayBeatSeqRef.current);
    let target = cur;
    if (!indices.includes(cur)) {
      target = nextVisibleReplayIndex(indices, cur, 1) ?? indices[0]!;
    } else if (nextVisibleReplayIndex(indices, cur, 1) == null) {
      target = indices[0]!;
    }
    if (target !== cur) applyStageBeatSeq(p.beats[target]!.seq);
    applyStagePlaying(true);
  }, [applyStageBeatSeq, applyStagePlaying]);
  const handleStageStepEvent = useCallback((delta: -1 | 1) => {
    const p = stagePlanRef.current;
    const cur = findBeatIndexBySeq(p, replayBeatSeqRef.current);
    const next = nextVisibleReplayIndex(visibleIndicesRef.current, cur, delta);
    if (next != null) seekStageBeatIndex(next);
  }, [seekStageBeatIndex]);
  const handleStageStepTurn = useCallback((delta: -1 | 1) => {
    const p = stagePlanRef.current;
    const cur = findBeatIndexBySeq(p, replayBeatSeqRef.current);
    const next = replayStepVisibleTurnIndex(visibleRef.current, cur, delta);
    if (next !== cur) seekStageBeatIndex(next);
  }, [seekStageBeatIndex]);
  const handleStageSeekTurn = useCallback((turn: number) => {
    const idx = visibleTurnStartIndex(visibleRef.current, turn);
    if (idx != null) seekStageBeatIndex(idx);
  }, [seekStageBeatIndex]);
  const handleStageRestart = useCallback(() => {
    const first = visibleIndicesRef.current[0];
    seekStageBeatIndex(first != null ? first : 0);
  }, [seekStageBeatIndex]);
  const handleSpeedChange = useCallback((next: ReplaySpeed) => {
    const normalized = normalizeReplaySpeed(next);
    replaySpeedRef.current = normalized;
    setReplaySpeed(normalized);
    saveReplaySpeed(normalized);
  }, []);

  const applyReplayFilters = useCallback((next: ReplayEventFilters) => {
    setReplayFilters(next);
    setEventsExpanded(false);
    const p = stagePlanRef.current;
    const visible = filterReplayBeats(p.beats, next, beatImportancesRef.current);
    const indices = visible.map((entry) => entry.index);
    if (indices.length === 0) return;
    const cur = findBeatIndexBySeq(p, replayBeatSeqRef.current);
    if (indices.includes(cur)) return;
    const snapped = nearestVisibleReplayIndex(indices, cur);
    if (snapped != null && snapped !== cur) seekStageBeatIndex(snapped);
  }, [seekStageBeatIndex]);
  const changeReplayPreset = useCallback((preset: ReplayImportancePreset) => {
    if (replayFiltersRef.current.preset === preset) return;
    applyReplayFilters({ ...replayFiltersRef.current, preset });
    if (storageBuildId) saveNumbersTicks(storageBuildId, { replayPreset: preset });
  }, [applyReplayFilters, storageBuildId]);
  const toggleReplayOption = useCallback((key: 'approx' | 'enemy', checked: boolean) => {
    applyReplayFilters({ ...replayFiltersRef.current, [key]: checked });
  }, [applyReplayFilters]);
  const resetReplayOptions = useCallback(() => {
    applyReplayFilters({ ...replayFiltersRef.current, approx: true, enemy: true });
  }, [applyReplayFilters]);
  const copyEventSummary = useCallback((beat: ReplayBeat) => {
    void copyTextToClipboard(`T${beat.turn} · ${beat.kind} · ${beat.label}`).then((ok) => {
      if (ok) setNotice('Event copied.');
    });
  }, []);
  const copyTurnSummary = useCallback((turn: number, beatIndices: readonly number[]) => {
    const lines = beatIndices
      .map((i) => stagePlanRef.current.beats[i])
      .filter((b): b is ReplayBeat => !!b)
      .map((b) => `T${b.turn} · ${b.kind} · ${b.label}`);
    const text = [`Turn ${turn} — ${lines.length} event${lines.length === 1 ? '' : 's'}`, ...lines].join('\n');
    void copyTextToClipboard(text).then((ok) => {
      if (ok) setNotice(`Turn ${turn} copied.`);
    });
  }, []);

  // Playback timer — one visible beat per its deterministic duration (already scaled by speed).
  useEffect(() => {
    if (!replayPlaying) return undefined;
    const beats = stagePlan.beats;
    if (beats.length <= 1 || visibleIndices.length === 0) {
      applyStagePlaying(false);
      return undefined;
    }
    const cur = findBeatIndexBySeq(stagePlan, replayBeatSeq);
    const ms = Math.max(40, beats[Math.max(0, Math.min(beats.length - 1, cur))]?.durationMs ?? 400);
    const timer = window.setTimeout(() => {
      const p = stagePlanRef.current;
      const curIdx = findBeatIndexBySeq(p, replayBeatSeqRef.current);
      const nextIdx = nextVisibleReplayIndex(visibleIndicesRef.current, curIdx, 1);
      if (nextIdx == null) { applyStagePlaying(false); return; }
      applyStageBeatSeq(p.beats[nextIdx]!.seq);
    }, ms);
    return () => window.clearTimeout(timer);
  }, [replayPlaying, stageBeatIndex, replayBeatSeq, stagePlan, visibleIndices, applyStageBeatSeq, applyStagePlaying]);

  // Jump-to-event (visible ordinal) + visible key-event stepping.
  const submitJumpToEvent = () => {
    const visible = visibleRef.current;
    const pos = parseReplayJumpEvent(jumpValue, visible.length);
    if (pos == null) return;
    const target = visible[pos];
    if (!target) return;
    seekStageBeatIndex(target.index);
    setReplayOptionsOpen(false);
  };
  const stepKeyEvent = (delta: -1 | 1) => {
    const idx = nextVisibleKeyReplayIndex(visibleRef.current, stageBeatIndex, delta);
    if (idx != null) seekStageBeatIndex(idx);
  };
  const replayPlanLike = useMemo<ReplayPlanLike>(() => ({
    hasTrace: timelinePlan.hasTrace,
    approxCount: timelinePlan.approxCount,
    stats: timelinePlan.stats,
    beats: timelinePlan.beats,
  }) as unknown as ReplayPlanLike, [timelinePlan]);
  const sharedMetrics = useMemo(
    () => (result ? sharedMetricsFromResult(result, replayPlanLike) : null),
    [result, replayPlanLike],
  );
  const traceInsights = useMemo(() => buildReplayInsights(timelinePlan), [timelinePlan]);
  const allyDamageBySlot = useMemo(() => {
    const map = new Map<number, { amount: number; pct: number }>();
    const allyTotal = traceInsights.damageByActor
      .filter((row) => row.side === 'ally')
      .reduce((sum, row) => sum + row.amount, 0);
    for (const row of traceInsights.damageByActor) {
      if (row.side !== 'ally' || row.slot == null) continue;
      const pct = allyTotal > 0 ? Math.round((row.amount / allyTotal) * 1000) / 10 : 0;
      const prev = map.get(row.slot);
      map.set(row.slot, { amount: (prev?.amount ?? 0) + row.amount, pct: (prev?.pct ?? 0) + pct });
    }
    return map;
  }, [traceInsights]);

  const enemyCoverage = result?.enemyCoverage;
  const showEnemyCoverage = !!enemyCoverage && (isClear || enemyCoverage.total > 0);

  const overlaySummary = useMemo(() => runOverrideSummary(options, defaults), [options, defaults]);
  const runControls = readRunControls(options);
  const activeObjective = runControls.objective;
  const objectiveEvaluation = result?.objectiveEvaluation ?? null;
  const objectiveOutcome = objectiveEvaluation
    ? {
      pass: objectiveEvaluation.status === 'pass',
      label: objectiveEvaluation.status === 'pass' ? 'PASS' : objectiveEvaluation.status === 'fail' ? 'FAIL' : 'N/A',
      detail: objectiveEvaluation.reasons[0] ?? objectiveEvaluation.summary,
    }
    : (e ? evaluateObjectiveOutcome(e, activeObjective, runControls.survivalTurns, displayResolved) : null);
  const objectiveLabel = objectiveEvaluation?.label ?? (activeObjective === 'no-loss' ? 'No-loss' : activeObjective === 'survival' ? `Survival ${runControls.survivalTurns}` : 'Clear');

  const enemyStatsNote = useMemo(() => {
    if (!e || enemyRows.length === 0) return null;
    const def: ScenarioDef | null = resolvedScenarioDef(displayResolved);
    if (displayResolved.kind === 'dummy') return 'Training dummy has no enemy turns, traits or spell gems.';
    if (displayResolved.kind === 'fallback-dummy') {
      if (def?.category === 'falsegod' && (def.parts?.length || def.bodyPartCount != null)) {
        const count = def.bodyPartCount ?? def.parts?.length ?? 0;
        return `Profile only (${count} documented parts): reference notes, not simulated waves.`;
      }
      if (def?.category === 'nether') {
        return `Profile only${def.traitName ? ` (${def.traitName})` : ''}: reference notes, not simulated waves.`;
      }
      if (def?.category === 'story') return 'Profile only: documented story mechanics are reference notes.';
      const prefix = displayResolved.profileOnly ? 'Profile-only scenario — no documented enemy stats. ' : '';
      return `${prefix}${displayResolved.warnings[0] ?? 'Scenario fell back to the training dummy.'}`;
    }
    if (displayResolved.category === 'gate') {
      const bits: string[] = ['Gate of the Gods: Ally Lv 100 and Difficulty 1–10 enemy levels'];
      if (def?.avatarBacked) {
        const avatar = def.avatarName ? ` (${def.avatarName}${def.avatarClass ? ` · ${def.avatarClass}` : ''})` : '';
        bits.push(`Avatar-backed god template${avatar}`);
      }
      if (def?.companionPoolSize != null) bits.push(`companions sampled from a ${def.companionPoolSize}-creature pool`);
      if (def?.gateModifiers?.indirectDamageReductionPct != null) bits.push(`${def.gateModifiers.indirectDamageReductionPct}% indirect DR on enemies`);
      if (def?.traitName) bits.push(`challenge trait ${def.traitName}`);
      return `${bits.join(' · ')} · enemy numbers are approximations.`;
    }
    if (displayResolved.statsPolicy === 'proxy') return 'Proxy enemy stats — approximations, not documented wiki creature stats.';
    if (displayResolved.statsPolicy === 'mixed') return 'Mixed stats — enemies tagged Proxy stats are approximations.';
    if (displayResolved.legacyPreset === 'realm') return 'Averaged realm preset: six synthetic enemies at averaged benchmark stats.';
    if (displayResolved.legacyPreset === 'boss') return 'Averaged benchmark boss preset: one synthetic benchmark boss.';
    return null;
  }, [displayResolved, enemyRows.length, e]);

  // Suggested ladder (evaluated lazily when a surface that shows it is open).
  const [ladderChecks, setLadderChecks] = useState<LadderCheck[]>([]);
  const [ladderPending, setLadderPending] = useState(false);
  const ladderOpen = settingsOpen || scenarioPopoverOpen;
  useEffect(() => {
    if (!ladderOpen || !build || !e) { setLadderPending(false); return undefined; }
    let cancelled = false;
    setLadderPending(true);
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      try {
        const suggestions = suggestBenchmarkLadder({
          data,
          index,
          baseOptions: options,
          currentLabel: summary.label,
          targetRd: initial.targetRd ?? (displayResolved.kind === 'library' ? displayResolved.realmDepth : options.realmDepth),
          targetLevel: options.level,
        });
        const checks = evaluateBenchmarkLadder({
          build, data, index, baseOptions: options, suggestions, currentMetrics: e,
          currentScenarioId: displayResolved.kind === 'library' ? displayResolved.id : null,
        });
        if (!cancelled) { setLadderChecks(checks); setLadderPending(false); }
      } catch {
        if (!cancelled) { setLadderChecks([]); setLadderPending(false); }
      }
    }, 25);
    return () => { cancelled = true; window.clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ladderOpen, build, data, index, options, e, summary.label, displayResolved, initial.targetRd]);

  // Close scenario popover on outside click / Escape.
  useEffect(() => {
    if (!scenarioPopoverOpen) return undefined;
    const onDown = (ev: MouseEvent) => {
      if (scenarioChipRef.current && !scenarioChipRef.current.contains(ev.target as Node)) setScenarioPopoverOpen(false);
    };
    const onKey = (ev: KeyboardEvent) => {
      if (isEscapeKeyEvent(ev) && !getTopmostModalDialog() && !hasOpenMenu()) setScenarioPopoverOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [scenarioPopoverOpen]);

  // Keep the remembered replay preset in sync with the local-only ticks store (reset clears it).
  useEffect(() => {
    if (!storageBuildId) return undefined;
    const sync = () => {
      const stored = loadNumbersTicks(storageBuildId)?.replayPreset;
      const preset: ReplayImportancePreset = stored === 'all' ? 'all' : 'important';
      setReplayFilters((prev) => (prev.preset === preset ? prev : { ...prev, preset }));
    };
    sync();
    return subscribeNumbersTicks(storageBuildId, sync);
  }, [storageBuildId]);

  // Close replay options popover on outside click / Escape (topmost modal/menu guards).
  useEffect(() => {
    if (!replayOptionsOpen) return undefined;
    const onDown = (ev: MouseEvent) => {
      if (replayOptionsRef.current && !replayOptionsRef.current.contains(ev.target as Node)) setReplayOptionsOpen(false);
    };
    const onKey = (ev: KeyboardEvent) => {
      if (isEscapeKeyEvent(ev) && !getTopmostModalDialog() && !hasOpenMenu()) setReplayOptionsOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [replayOptionsOpen]);

  const handleScenarioChange = useCallback((next: SimOptions) => {
    setOptions(next);
    setScenarioSource('manual');
    setScenarioReasons(['Picked for this session; auto-pick will not override it.']);
    setFit({ score: null, label: 'Manual pick' });
    setContextLabel(null);
    setChangeHints([]);
    const key = scenarioKeyFromOptions(next, data, index);
    scenarioRef.current = key;
    setScenarioParam(key);
    applyStageBeatSeq(null);
    applyStagePlaying(false);
    syncUrl({ scenario: key, beat: null });
    if (build) {
      writeStoredNumbersScenario(build.id, { source: 'manual', options: next, label: next.scenarioId ?? next.scenario });
    }
  }, [applyStageBeatSeq, applyStagePlaying, build, data, index, syncUrl]);

  const handleSettingsChange = useCallback((next: SimOptions) => {
    setOptions(next);
    if (build && scenarioSource !== 'auto') {
      writeStoredNumbersScenario(build.id, {
        source: scenarioSource === 'link' ? 'link' : 'manual',
        options: next,
      });
    }
  }, [build, scenarioSource]);

  const handleResetOverrides = useCallback(() => {
    const partyDefaults = resolveDefaultSimOptions(defaults, build, data);
    const next: SimOptions = {
      ...options,
      level: defaults.level,
      horizon: defaults.horizon,
      gearMode: defaults.gearMode,
      realmDepth: partyDefaults.realmDepth,
      enemyLevel: defaults.enemyLevel,
      dummy: { ...defaults.dummy },
      baseline: { ...defaults.baseline },
      difficulty: defaults.difficulty ?? 0,
      instability: defaults.instability ?? 0,
      objective: defaults.objective ?? 'clear',
      survivalTurns: defaults.survivalTurns ?? defaults.horizon,
    };
    handleSettingsChange(prepareOptionsForObjective(next));
  }, [options, defaults, build, data, handleSettingsChange]);

  const handleResetAuto = useCallback(() => {
    if (!build) return;
    clearStoredNumbersScenario(build.id);
    const auto = suggestNumbersAutoPick({ baseOptions: options, build, data, index });
    setOptions(auto.options);
    setScenarioSource('auto');
    setScenarioReasons(auto.reasons);
    setFit(auto.fitScore != null
      ? { score: auto.fitScore, label: `Fit ${auto.fitScore}%`, ...(auto.fit ? { breakdown: auto.fit } : {}), ...(auto.matchWhy ? { why: auto.matchWhy } : {}), ...(auto.changeHints ? { change: auto.changeHints } : {}) }
      : readFitScore([auto.pick]));
    setContextLabel(auto.contextLabel ?? null);
    setChangeHints(auto.changeHints ?? []);
    const key = auto.spec ? pickKeyOf(auto.spec) : scenarioKeyFromOptions(auto.options, data, index);
    scenarioRef.current = key;
    setScenarioParam(key);
    setScenarioPopoverOpen(false);
    applyStageBeatSeq(null);
    applyStagePlaying(false);
    syncUrl({ scenario: key, beat: null });
  }, [applyStageBeatSeq, applyStagePlaying, build, options, data, index, syncUrl]);

  const handleUpgradeTargetChange = useCallback((key: string | null) => {
    upgradeTargetRef.current = key;
    setUpgradeTargetKey(key);
    syncUrl({ target: key });
  }, [syncUrl]);

  const clearOptimizeHandoff = useCallback(() => setOptimizeHandoff(null), []);

  const closeSettings = useCallback(() => setSettingsOpen(false), []);

  const handleRngChange = useCallback((mode: ReplayRngMode) => {
    rngRef.current = mode;
    setReplayRng(mode);
    applyStagePlaying(false);
    syncUrl({ rng: mode });
  }, [applyStagePlaying, syncUrl]);

  const loadFullReplayTrace = useCallback((): Promise<SimResult | null> => new Promise((resolve) => {
    if (!build) { resolve(null); return; }
    window.setTimeout(() => {
      try {
        resolve(evaluateBuild(build, data, index, { ...options, traceLimit: SIM_TRACE_FULL_MAX_EVENTS }, 'numbers'));
      } catch {
        resolve(null);
      }
    }, 30);
  }), [build, data, index, options]);

  const triggerLoadFullTrace = useCallback(() => {
    if (fullLoading || !result) return;
    const req = loadReqRef.current + 1;
    loadReqRef.current = req;
    setFullLoading(true);
    setFullError(null);
    Promise.resolve()
      .then(() => loadFullReplayTrace())
      .then((loaded) => {
        if (req !== loadReqRef.current) return;
        if (loaded && loaded.expected) setFullResult({ source: result, result: loaded });
        else setFullError('Full trace is unavailable for this run — showing the capped trace.');
      })
      .catch((err) => {
        if (req !== loadReqRef.current) return;
        const message = err instanceof Error ? err.message : String(err || 'Unknown error');
        setFullError(`Could not load the full trace (${message}) — showing the capped trace.`);
      })
      .finally(() => {
        if (req === loadReqRef.current) setFullLoading(false);
      });
  }, [fullLoading, result, loadFullReplayTrace]);

  const credit = sharedMetrics
    ? { ...sharedMetrics.damage, hasOverkill: sharedMetrics.damage.raw - sharedMetrics.damage.credited > 0.5 || sharedMetrics.damage.overkill > 0.5 }
    : null;
  const heroReady = hasCreatures && !!result && !!e && !!credit;

  // Deep-link landing (`?tab=replay|log|optimize|upgrade…` or `#numbers-…`) once on load — no nav UI.
  useEffect(() => {
    if (initialScrollDoneRef.current || !build) return;
    if (hasCreatures && !heroReady) return;
    initialScrollDoneRef.current = true;
    if (!initialRequest.explicit) return;
    if (initialRequest.section === 'overview') {
      window.scrollTo(0, 0);
      return;
    }
    scrollToSectionStable(initialRequest.section);
  }, [build, hasCreatures, heroReady, initialRequest, scrollToSectionStable]);

  // Replay keyboard shortcuts (same as ReplayPanel): ←/→ events, ↑/↓ turns, Home restart, Space play/pause.
  const onReplayKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.defaultPrevented || e.nativeEvent.isComposing || e.altKey || e.ctrlKey || e.metaKey) return;
    const target = e.target as HTMLElement | null;
    const tag = target?.tagName?.toLowerCase() ?? '';
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) return;
    const buttonLike = tag === 'button' || tag === 'a' || tag === 'summary';
    switch (e.key) {
      case 'ArrowLeft':
        e.preventDefault();
        handleStageStepEvent(-1);
        break;
      case 'ArrowRight':
        e.preventDefault();
        handleStageStepEvent(1);
        break;
      case 'ArrowUp':
        e.preventDefault();
        handleStageStepTurn(-1);
        break;
      case 'ArrowDown':
        e.preventDefault();
        handleStageStepTurn(1);
        break;
      case 'Home':
        e.preventDefault();
        handleStageRestart();
        break;
      case ' ':
      case 'Spacebar':
        if (buttonLike || e.repeat) return;
        e.preventDefault();
        handleStageTogglePlay();
        break;
      default:
        break;
    }
  };

  if (!build) {
    return (
      <div className="sim-page">
        <EmptyState icon={<BarChart3 size={20} />} title="Build not found" action={<Link to="/builds" className="btn btn-primary"><ArrowLeft size={15} aria-hidden="true" /> Back to Saved builds</Link>}>
          Build not in Saved builds.
        </EmptyState>
      </div>
    );
  }

  const maxTurnDamage = e ? Math.max(1, ...e.damagePerTurn) : 1;
  const planErrors = planIssues.filter((issue) => issue.severity === 'error');
  const planWarnings = planIssues.filter((issue) => issue.severity === 'warning');
  const scenarioWarnings = displayResolved.warnings ?? [];
  const scenarioUnmodeled = displayResolved.unmodeled ?? [];
  const coverageTiers = result ? coverageTierInfo(result.coverage) : null;
  const enemyCoverageTiers = enemyCoverage ? coverageTierInfo(enemyCoverage) : null;
  const formulaAssumptions = result ? result.assumptions.filter((line) => !/^Warning: |^Unmodeled: /.test(line)) : [];
  const measuredStrip = advisorMeasured.slice(0, 3);
  const lowCoverage = !!coverageTiers && (coverageTiers.modeledPct < ADVISOR_LOW_COVERAGE_PCT || coverageTiers.unmodeled > 0);

  const currentCompareClass = classifyCurrentScenario(options, data, index);
  const compareScenarioPicks: CompareScenarioPickSpec[] = [];
  const compareScenarioIdentities = new Set<string>();
  if (currentCompareClass.simulatable) {
    compareScenarioPicks.push({ kind: 'current' });
    if (currentCompareClass.identity) compareScenarioIdentities.add(currentCompareClass.identity);
  }
  if (!compareScenarioIdentities.has('dummy')) {
    compareScenarioPicks.push({ kind: 'dummy' });
    compareScenarioIdentities.add('dummy');
  }
  if (!compareScenarioIdentities.has('enemy-attack')) {
    compareScenarioPicks.push({ kind: 'enemy-attack' });
    compareScenarioIdentities.add('enemy-attack');
  }
  const compareInScenarioPath = buildComparePath([], {
    route: `/build/${build.id}/compare`,
    settings: options,
    scenarioSet: {
      version: COMPARE_SCENARIO_SET_VERSION, mode: 'custom', picks: compareScenarioPicks, gateDifficulty: 1,
    },
  });

  const stripWarnings: string[] = [];
  const addWarning = (line: string | null | undefined) => {
    const clean = (line ?? '').trim();
    if (clean && !stripWarnings.includes(clean)) stripWarnings.push(clean);
  };
  if (displayResolved.kind === 'fallback-dummy') {
    addWarning(scenarioWarnings[0] ?? 'Scenario fell back to the training dummy.');
  } else if (displayResolved.category === 'gate') {
    addWarning(scenarioWarnings[0] ?? null);
  } else if (displayResolved.statsPolicy === 'proxy') {
    addWarning('Proxy enemy stats — approximations.');
  } else if (displayResolved.statsPolicy === 'mixed') {
    addWarning('Mixed stats — proxy enemies are approximations.');
  }
  if ((options.difficulty ?? 0) > 0 && displayResolved.category !== 'gate') {
    addWarning('Difficulty is Gate D1–D10 only; ignored for this non-Gate scenario.');
  }
  if ((options.instability ?? 0) > 0) {
    addWarning(`${describeInstability(options.instability)} — Realm Properties are not simulated.`);
  }

  const eventCounts = e ? eventCountsOf(e, replayPlanLike) : null;
  const statusApps = eventCounts?.statusApplications ?? 0;
  const triggers = eventCounts?.triggers ?? 0;
  const statusTicks = eventCounts?.statusTicks ?? 0;
  const critCount = eventCounts?.crits ?? 0;
  const dodgeCount = eventCounts?.dodges ?? 0;
  const approxEvents = eventCounts?.approxEvents ?? timelinePlan.approxCount;

  const filteredLog = e
    ? (logQuery.trim() ? e.log.filter((line) => line.toLowerCase().includes(logQuery.trim().toLowerCase())) : e.log)
    : [];
  const logPreview = previewList(filteredLog, LOG_PREVIEW_LIMIT, logExpanded);
  const eventPreview = previewList(visibleReplayEvents, EVENTS_PREVIEW_LIMIT, eventsExpanded);
  const activeReplayFilterCount = (replayFilters.approx ? 0 : 1) + (replayFilters.enemy ? 0 : 1);
  const sourcePreview = e ? previewList(e.breakdown, SOURCES_PREVIEW_LIMIT, sourcesExpanded) : null;
  const enemyPreview = previewList(enemyRows, ENEMIES_PREVIEW_LIMIT, enemiesExpanded);

  const heroAnimKey = e && result
    ? `${displayResolved.id}|${options.horizon}|${options.gearMode}|${options.scenario}|${options.scenarioId ?? ''}|${e.totalDamage}|${e.teamHpRemainingPct}`
    : 'empty';

  // Hero identity (full hero top row + compact toolbar metadata), from real build data.
  const heroSpec = build.specializationId ? index.specById.get(build.specializationId) ?? null : null;
  const heroGoalLabel = buildIdentityGoal(build);
  const heroClass = buildIdentityClass(build, index);
  const stickyStats = e ? numbersStickyStats({
    totalDamage: e.totalDamage,
    isClear,
    clearTurns,
    ttkTurns: e.ttkTurns ?? null,
    teamHpRemainingPct: e.teamHpRemainingPct,
  }) : null;

  // Optimize + Upgrade are embedded one-page sections (lazy chunks, mounted once in place,
  // never unmounted on jump/scroll so config, jobs, results, target and wizard state survive).
  const optimizePanel = (
    <section
      id="numbers-panel-optimize"
      data-numbers-section="optimize"
      className="numbers-section numbers-optimize-section"
      aria-labelledby="numbers-section-optimize"
      tabIndex={-1}
    >
      <header className="numbers-section-head">
        <h2 id="numbers-section-optimize"><FlaskConical size={13} aria-hidden="true" /> Optimize</h2>
        <span className="numbers-section-meta">Run in place · no auto-apply</span>
      </header>
      <Suspense fallback={<div className="numbers-optimize-loading" role="status">Loading optimizer…</div>}>
        <OptimizeWorkspace
          key={build.id}
          build={build}
          routeState={optimizeHandoff}
          onRouteStateConsumed={clearOptimizeHandoff}
        />
      </Suspense>
    </section>
  );

  const upgradePanel = (
    <section
      id="numbers-panel-upgrade"
      data-numbers-section="upgrade"
      className="numbers-section numbers-upgrade-section"
      aria-labelledby="numbers-section-upgrade"
      tabIndex={-1}
    >
      <header className="numbers-section-head">
        <h2 id="numbers-section-upgrade"><ArrowUpRight size={13} aria-hidden="true" /> Upgrade</h2>
        <span className="numbers-section-meta">Target → Plan &amp; Apply</span>
      </header>
      <Suspense fallback={<div className="numbers-optimize-loading" role="status">Loading upgrade planner…</div>}>
        <UpgradeWorkspace
          key={build.id}
          build={build}
          targetKey={upgradeTargetKey}
          onTargetKeyChange={handleUpgradeTargetChange}
        />
      </Suspense>
    </section>
  );

  // Scenario chip label: "Amalgam Gardens · RD 64 · Auto-picked ▾"
  const instabilityLevel = options.instability ?? 0;
  const chipLabelBits: string[] = [shortScenarioLabel(summary.label, 26)];
  if (displayResolved.kind === 'library' && displayResolved.realmDepth != null) {
    chipLabelBits.push(`RD ${displayResolved.realmDepth}`);
  } else if (scenarioGateTag(resolved)) {
    chipLabelBits.push(scenarioGateTag(resolved)!);
  }
  if (instabilityLevel > 0) chipLabelBits.push(`Instability ${instabilityLevel}`);
  chipLabelBits.push(numbersScenarioSourceLabel(scenarioSource));

  const allies = e ? e.combatants.filter((c) => c.side === 'ally') : [];
  const maxAllyStat = e
    ? Math.max(1, ...allies.flatMap((c) => [c.final.attack, c.final.intelligence, c.final.defense, c.final.speed]))
    : 1;

  // --- Breakdown charts: worst/expected/best range, damage types, statuses, event mix ---
  const turnsOf = (m: SimMetrics): number | null => {
    const v = m.clearTurns ?? m.ttkTurns;
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  };
  const rngTurns = result ? [turnsOf(result.worst), turnsOf(result.expected), turnsOf(result.best)] : [];
  const outcomeRangeRows: OutcomeRangeRow[] = result ? [
    {
      key: 'dmg',
      label: isClear ? 'Damage credited' : 'Damage',
      worst: result.worst.totalDamage,
      expected: result.expected.totalDamage,
      best: result.best.totalDamage,
      format: formatDamage,
    },
    {
      key: 'hp',
      label: 'Team HP left',
      worst: result.worst.teamHpRemainingPct,
      expected: result.expected.teamHpRemainingPct,
      best: result.best.teamHpRemainingPct,
      format: (n: number) => `${formatNumber(Math.round(n * 10) / 10)}%`,
      max: 100,
    },
    ...(result.worst.deaths > 0 || result.expected.deaths > 0 || result.best.deaths > 0 ? [{
      key: 'deaths',
      label: 'Deaths',
      worst: result.worst.deaths,
      expected: result.expected.deaths,
      best: result.best.deaths,
      format: (n: number) => `${Math.round(n)} death${Math.round(n) === 1 ? '' : 's'}`,
      max: Math.max(1, result.worst.deaths, result.expected.deaths, result.best.deaths),
    }] : []),
    ...(isClear && rngTurns.some((v) => v != null) ? [{
      key: 'turns',
      label: 'Turns to clear',
      worst: rngTurns[0] ?? null,
      expected: rngTurns[1] ?? null,
      best: rngTurns[2] ?? null,
      format: (n: number) => `${Math.round(n)} turn${Math.round(n) === 1 ? '' : 's'}`,
    }] : []),
  ] : [];

  const engineKinds = e?.engineStats?.damageByKind;
  const engineKindTotal = engineKinds ? (engineKinds.attack ?? 0) + (engineKinds.spell ?? 0) + (engineKinds.indirect ?? 0) : 0;
  const damageTypeSegments: StackSegment[] = engineKinds && engineKindTotal > 0
    ? [
      { key: 'attack', label: 'Attack', value: engineKinds.attack ?? 0, tone: 'gold' },
      { key: 'spell', label: 'Spell', value: engineKinds.spell ?? 0, tone: 'violet' },
      { key: 'indirect', label: 'Indirect', value: engineKinds.indirect ?? 0, tone: 'info' },
    ]
    : traceInsights.damageByKind.map((row) => ({
      key: row.kind,
      label: row.label,
      value: row.amount,
      tone: (row.kind === 'attack' ? 'gold' : row.kind === 'spell' ? 'violet' : row.kind === 'dot' ? 'status' : row.kind === 'indirect' ? 'info' : 'muted') as StackSegment['tone'],
    }));
  const damageTypeSourceLabel = engineKinds && engineKindTotal > 0 ? 'Simulated damage dealt' : 'trace damage events';

  const statusSeries = [
    { key: 'ally', label: 'Allies', tone: 'ally' as const, values: traceInsights.statusesByTurn.map((p) => p.ally) },
    { key: 'enemy', label: 'Enemies', tone: 'enemy' as const, values: traceInsights.statusesByTurn.map((p) => p.enemy) },
  ];
  const hasStatusUptime = traceInsights.statusesByTurn.some((p) => p.ally + p.enemy > 0);
  const eventRows: ContributionRow[] = [
    { key: 'statuses', label: 'Statuses applied', value: statusApps, tone: 'status' },
    { key: 'triggers', label: 'Triggers fired', value: triggers, tone: 'gold' },
    { key: 'ticks', label: 'Status ticks', value: statusTicks, tone: 'violet' },
    { key: 'crits', label: 'Crits', value: critCount, tone: 'info' },
    { key: 'dodges', label: 'Dodges', value: dodgeCount, tone: 'ally' },
  ];

  // Observatory rail + replay filter derivations (real engine values only).
  const firstPartySlot = build.party.find((slot) => slot?.creatureId);
  const firstPartyCreature = firstPartySlot?.creatureId ? index.creatureById.get(firstPartySlot.creatureId) ?? null : null;
  const scenarioTags: ObservatoryScenarioTag[] = summary.badges.map((b) => ({ label: b, tone: 'neutral' as const }));
  const railTurnsLabel = stickyStats?.turns ?? (stageOutcome ? `${fmtInt(stageOutcome.totalTurns)} turn${stageOutcome.totalTurns === 1 ? '' : 's'}` : '—');
  const consistencySlug = sharedMetrics ? consistencyToneOf(sharedMetrics.consistency) : null;
  const rangeMin = result ? Math.min(result.worst.totalDamage, result.expected.totalDamage, result.best.totalDamage) : 0;
  const rangeMax = result ? Math.max(result.worst.totalDamage, result.expected.totalDamage, result.best.totalDamage) : 0;
  const railMetrics: ObservatoryMetric[] = e && credit && sharedMetrics && stickyStats && result ? [
    {
      key: 'damage',
      label: 'Damage',
      value: stickyStats.damage,
      tone: 'gold',
      delta: credit.hasOverkill
        ? `raw ${fmtDmg(credit.raw)} · ${fmtDmg(credit.overkill)} overkill`
        : `${turnsUsed} turn${turnsUsed === 1 ? '' : 's'} · raw ${fmtDmg(credit.raw)}`,
      tip: `Credited ${formatDamage(credit.credited)} of raw ${formatDamage(credit.raw)}${credit.hasOverkill ? ` (${formatDamage(credit.overkill)} overkill)` : ''}.`,
    },
    {
      key: 'survivability',
      label: 'Survivability',
      value: stickyStats.survivability,
      tone: e.teamHpRemainingPct >= 99 ? 'success' : e.teamHpRemainingPct < 50 ? 'danger' : undefined,
      delta: `took ${formatDamage(e.damageTaken)} · ${e.deaths} death${e.deaths === 1 ? '' : 's'}`,
      tip: `Team HP remaining ${formatNumber(e.teamHpRemainingPct)}% · damage taken ${formatDamage(e.damageTaken)} · healing ${formatDamage(e.healingDone)} · ${e.deaths} death${e.deaths === 1 ? '' : 's'}. Worst-case survival ${formatNumber(result.worst.teamHpRemainingPct)}% · ${result.worst.deaths} worst-case death${result.worst.deaths === 1 ? '' : 's'}.`,
    },
    {
      key: 'consistency',
      label: 'Consistency',
      value: `${fmtInt(sharedMetrics.consistency.pct)}%`,
      tone: consistencySlug ?? undefined,
      delta: `floor · worst ${formatDamage(result.worst.totalDamage)}`,
    },
    {
      key: 'range',
      label: 'Best / worst',
      value: `${formatDamage(result.worst.totalDamage)} – ${formatDamage(result.best.totalDamage)}`,
      tone: 'info',
      delta: `expected ${formatDamage(result.expected.totalDamage)}`,
      range: {
        min: rangeMin,
        max: rangeMax,
        low: result.worst.totalDamage,
        high: result.best.totalDamage,
        mid: result.expected.totalDamage,
        format: formatDamage,
      },
      tip: 'Simulated damage range from worst to best runs; the tick marks the expected run.',
    },
  ] : [];

  return (
    <div ref={pageRef} className="numbers-page numbers-v4 numbers-obs-page">
      <BuildWorkspaceNav build={build} />
      <div className="sim-page numbers-shell numbers-obs-shell">
        <div className={`numbers-obs-layout${!hasCreatures ? ' is-empty' : ''}`}>
          <NumbersObservatoryRail
            buildId={build.id}
            buildName={build.name}
            specId={heroSpec?.id ?? null}
            goalLabel={heroGoalLabel}
            classLabel={heroClass}
            levelLabel={`Lv ${formatNumber(displayResolved.allyLevel)}`}
            rdLabel={`RD ${formatNumber(displayResolved.realmDepth)}`}
            sprite={firstPartyCreature ? { name: firstPartyCreature.name, sprite: firstPartyCreature.sprite ?? null, klass: firstPartyCreature.klass ?? null } : null}
            empty={!heroReady}
            cleared={isClear}
            turnsLabel={railTurnsLabel}
            enemyHpRemainingPct={e?.enemyHpRemainingPct ?? 0}
            teamHpRemainingPct={e?.teamHpRemainingPct ?? 0}
            coveragePct={coverageTiers?.modeledPct ?? 0}
            coverageTiers={coverageTiers ? {
              exactPct: coverageTiers.exactPct,
              approxPct: coverageTiers.approxPct,
              unmodeledPct: coverageTiers.unmodeledPct,
              modeledPct: coverageTiers.modeledPct,
            } : null}
            metrics={railMetrics}
            scenarioLabel={summary.label}
            scenarioDetail={summary.detail}
            scenarioTags={scenarioTags}
            objectiveLabel={objectiveOutcome ? `${objectiveLabel} ${objectiveOutcome.label}` : null}
            objectiveTone={objectiveOutcome ? (objectiveOutcome.label === 'PASS' ? 'pass' : objectiveOutcome.label === 'FAIL' ? 'fail' : 'na') : undefined}
            warnings={stripWarnings}
            modeLabel={numbersModeLabel(replayRng)}
            onResetTicks={() => resetNumbersTicks(build.id)}
          />

          <main className="numbers-obs-main">
            <section id="numbers-overview" data-numbers-section="overview" className="numbers-overview-slot" aria-label="Overview" tabIndex={-1}>
          <header className="numbers-context numbers-context-v4" aria-label="Scenario and run context">
            <div className="numbers-strip-main">
              <div className="numbers-scenario-chip-wrap" ref={scenarioChipRef}>
                <button
                  type="button"
                  className={`numbers-scenario-chip is-${scenarioSource}`}
                  aria-haspopup="dialog"
                  aria-expanded={scenarioPopoverOpen}
                  aria-label={`${summary.label} — ${summary.detail} (scenario details)`}
                  onClick={() => setScenarioPopoverOpen((v) => !v)}
                >
                  <span className="numbers-scenario-chip-text">{chipLabelBits.join(' · ')}</span>
                  <ChevronDown size={13} aria-hidden="true" />
                </button>
                {scenarioPopoverOpen && (
                  <div className="numbers-scenario-pop" role="dialog" aria-label="Scenario details">
                    <div className="numbers-pop-head">
                      <strong>{summary.label}</strong>
                      <span className={`numbers-fit-badge${fit.score != null ? ' has-score' : ''}`}>{fit.label}</span>
                    </div>
                    <p className="numbers-pop-detail">{summary.detail}</p>
                    {contextLabel && <p className="numbers-pop-context">{contextLabel}</p>}
                    {fit.breakdown && (
                      <div className="numbers-pop-fit-bars" aria-label="Fit breakdown">
                        {([
                          ['Depth', fit.breakdown.depth],
                          ['Readiness', fit.breakdown.readiness],
                          ['Affinity', fit.breakdown.affinity],
                          ['Goal', fit.breakdown.goal],
                        ] as [string, number][]).map(([label, value]) => (
                          <span key={label}>
                            <em>{label}</em>
                            <span><i style={{ width: `${Math.max(4, Math.round(value * 100))}%` }} /></span>
                            <span className="sr-only">{Math.round(value * 100)}%</span>
                          </span>
                        ))}
                      </div>
                    )}
                    <ScenarioBadges badges={summary.badges} />
                    <div className="numbers-pop-why">
                      <span className="numbers-pop-kicker">Why this scenario</span>
                      <ul>
                        {scenarioReasons.slice(0, 4).map((reason, i) => <li key={i}>{reason}</li>)}
                      </ul>
                      {changeHints.length > 0 && <p className="numbers-pop-change"><strong>Change:</strong> {changeHints[0]}</p>}
                      {scenarioNotes.length > 0 && <p className="numbers-pop-note">{scenarioNotes[0]}</p>}
                    </div>
                    {stripWarnings.length > 0 && (
                      <div className="numbers-pop-warn">
                        <AlertTriangle size={12} aria-hidden="true" /> {stripWarnings.join(' · ')}
                      </div>
                    )}
                    {(displayResolved.kind === 'fallback-dummy' || resolved.kind === 'fallback-dummy' || scenarioUnmodeled.length > 0) && (
                      <details className="numbers-pop-more">
                        <summary>Scenario notes ({scenarioUnmodeled.length})</summary>
                        <ScenarioNotices resolved={displayResolved} options={options} />
                      </details>
                    )}
                    {ladderChecks.length > 0 && (
                      <div className="numbers-pop-ladder" aria-label="Suggested ladder">
                        {ladderChecks.map((check) => (
                          <span key={check.id} className={`numbers-pop-ladder-chip is-${check.pass === true ? 'pass' : check.pass === false ? 'fail' : 'na'}`}>
                            {check.label} {check.status}
                            <span className="sr-only"> — {check.detail} · {check.scenarioLabel}</span>
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="numbers-pop-actions">
                      <button type="button" className="btn btn-sm btn-gold" onClick={() => { setScenarioPopoverOpen(false); setPickerOpen(true); }}>
                        Change scenario
                      </button>
                      <button type="button" className="btn btn-sm" onClick={handleResetAuto} aria-label="Re-pick scenarios automatically from build context">
                        <RotateCcw size={12} aria-hidden="true" /> Re-pick
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
            <div className="numbers-strip-actions">
              <span className="numbers-context-meta">
                <span>{options.horizon} turn{options.horizon === 1 ? '' : 's'} horizon</span>
                <span>{options.gearMode === 'max' ? 'Max gear' : 'Benchmark'}</span>
              </span>
              <Link
                to={compareInScenarioPath}
                className="btn btn-sm btn-ghost numbers-context-compare"
                aria-label="Compare this scenario (keeps this scenario and run options)"
              >
                <Scale size={12} aria-hidden="true" />
                <span className="numbers-context-compare-label">Compare scenario</span>
              </Link>
              <button
                ref={settingsBtnRef}
                type="button"
                className="btn btn-sm numbers-settings-trigger"
                aria-expanded={settingsOpen}
                aria-controls="numbers-overrides-drawer"
                aria-label={`Run overrides${overlaySummary.count > 0 ? ` (${overlaySummary.count}: ${overlaySummary.items.join(' · ')})` : ' (defaults from Settings)'}`}
                onClick={() => setSettingsOpen(true)}
              >
                <Settings size={13} aria-hidden="true" />
                <span className="numbers-settings-trigger-label">Run overrides</span>
                {overlaySummary.count > 0 && <span className="numbers-override-count">{overlaySummary.count}</span>}
              </button>
            </div>
            {stripWarnings.length > 0 && (
              <div className="numbers-strip-warn">
                <AlertTriangle size={12} aria-hidden="true" />
                <span>{stripWarnings[0]}</span>
                {result && <button type="button" className="link-btn" onClick={() => scrollToNumbersSection('coverage')}>Coverage</button>}
              </div>
            )}
          </header>
          {hasCreatures && planIssues.length > 0 && (
            <section className={`numbers-checks${planErrors.length > 0 ? ' is-error' : ''}`} aria-label="Plan checks">
              <div className="numbers-checks-head">
                <AlertTriangle size={13} aria-hidden="true" />
                <strong>Plan checks</strong>
                <span>{planErrors.length} error{planErrors.length === 1 ? '' : 's'} · {planWarnings.length} warning{planWarnings.length === 1 ? '' : 's'}</span>
              </div>
              {planErrors.length > 0 && (
                <ul className="numbers-checks-list">
                  {planErrors.map((issue, i) => (
                    <li key={`err-${issue.id}-${i}`}>
                      <strong>{issue.scope}{issue.slotIndex != null ? ` ${issue.slotIndex + 1}` : ''}</strong> — {issue.message}
                    </li>
                  ))}
                </ul>
              )}
              {planWarnings.length > 0 && (
                <details className="numbers-checks-details" open={planWarnings.length <= 3}>
                  <summary>Warnings ({planWarnings.length})</summary>
                  <ul className="numbers-checks-list">
                    {planWarnings.map((issue, i) => (
                      <li key={`warn-${issue.id}-${i}`}>
                        <strong>{issue.scope}{issue.slotIndex != null ? ` ${issue.slotIndex + 1}` : ''}</strong> — {issue.message}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </section>
          )}
              {!hasCreatures && (
                <div className="sim-empty">
                  <EmptyState icon={<Sparkles size={20} />} title="No creatures in this build yet" action={<Link to={`/build/${build.id}`} className="btn btn-primary">Open the workbench <ArrowRight size={14} /></Link>}>
                    Add at least one creature in Edit.
                  </EmptyState>
                </div>
              )}
              {hasCreatures && !(result && e && credit) && (
                <p className="sim-muted numbers-sim-unavailable">Simulation unavailable for this build.</p>
              )}
            </section>

            {heroReady && result && e && credit && (
              <>
                <section
                  id="numbers-panel-replay"
                  data-numbers-section="timeline"
                  className="sim-panel numbers-replay-panel numbers-obs-replay"
                  aria-labelledby="numbers-section-timeline"
                  tabIndex={0}
                  onKeyDown={onReplayKeyDown}
                  data-rng={replayRng}
                  data-beats={stagePlan.beats.length}
                >
                  <div className="numbers-replay-head">
                    <div className="numbers-replay-title-wrap">
                      <h2 id="numbers-section-timeline" className="numbers-replay-title">Battle replay</h2>
                      <span className="sim-badge is-gold"><FlaskConical size={11} aria-hidden="true" /> Simulated</span>
                    </div>
                    <div className="numbers-replay-actions">
                      <div className="replay-rng-switch" role="group" aria-label="RNG mode">
                        {(['expected', 'best', 'worst'] as const).map((mode) => (
                          <button
                            key={mode}
                            type="button"
                            className={`replay-rng-btn${replayRng === mode ? ' is-active' : ''}`}
                            aria-pressed={replayRng === mode}
                            data-rng-mode={mode}
                            onClick={() => handleRngChange(mode)}
                          >
                            {mode === 'expected' ? 'Expected' : mode === 'best' ? 'Best' : 'Worst'}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="numbers-replay-meta">
                    <span className="numbers-tl-strip-meta">
                      {stagePlan.truncated
                        ? `${stagePlan.beats.length} events captured (truncated at ${stagePlan.traceLimit.toLocaleString('en-US')})`
                        : `${stagePlan.beats.length} event${stagePlan.beats.length === 1 ? '' : 's'}`}
                      {' · '}{stagePlan.turns.length || 1} turn{(stagePlan.turns.length || 1) === 1 ? '' : 's'}
                      {stagePlan.approxCount > 0 ? ` · ${stagePlan.approxCount} approx` : ''} · {formatDurationMs(stageDurationMs)}
                    </span>
                  </div>
                  {stageOutcome && (
                    <div
                      className={`replay-outcome is-${stageOutcome.tone}`}
                      role="status"
                      aria-live="polite"
                      aria-label={`${stageOutcome.modeTag}: ${stageOutcome.title}, ${stageOutcome.detail}${stageOutcome.objective ? `, ${stageOutcome.objective.text}` : ''}`}
                    >
                      <span className="replay-outcome-main">
                        <strong>{stageOutcome.title}</strong>
                        <span className="replay-outcome-detail"> · {stageOutcome.detail}</span>
                      </span>
                      <span className="replay-outcome-mode">{stageOutcome.modeTag}</span>
                    </div>
                  )}
                  {stagePlan.truncated && (
                    <div className="replay-trunc" role="alert" data-trace-limit={stagePlan.traceLimit}>
                      <span className="replay-trunc-icon" aria-hidden="true"><AlertTriangle size={15} /></span>
                      <span className="replay-trunc-text">
                        <strong>Trace truncated at {stagePlan.traceLimit.toLocaleString('en-US')} events — the stage shows the partial snapshot.</strong>
                        {fullError && <em className="replay-trunc-error">{fullError}</em>}
                      </span>
                      <button
                        type="button"
                        className="btn btn-sm btn-gold replay-trunc-btn"
                        onClick={triggerLoadFullTrace}
                        disabled={fullLoading || stagePlan.traceLimit >= SIM_TRACE_FULL_MAX_EVENTS}
                        aria-busy={fullLoading}
                      >
                        {fullLoading ? 'Loading full log…' : 'Load full log'}
                      </button>
                    </div>
                  )}
                  {stagePlan.beats.length > 0 ? (
                    <>
                      <ReplayControls
                        plan={stagePlan}
                        beatIndex={stageBeatIndex}
                        playing={replayPlaying}
                        speed={replaySpeed}
                        totalTurns={turnsUsed}
                        truncated={stagePlan.truncated}
                        onTogglePlay={handleStageTogglePlay}
                        onSeek={seekStageVisibleIndex}
                        onScrubStart={() => applyStagePlaying(false)}
                        onStepEvent={handleStageStepEvent}
                        onStepTurn={handleStageStepTurn}
                        onRestart={handleStageRestart}
                        onSpeedChange={handleSpeedChange}
                        isBeatVisible={isBeatVisible}
                        keyBeatSeqs={keyBeatSeqs}
                      />
                      <div className="numbers-turn-chips" role="group" aria-label="Jump to turn">
                        {visibleReplayTurns.map((group) => (
                          <TurnChipButton
                            key={`turn-${group.turn}-${group.firstIndex}`}
                            turn={group.turn}
                            count={group.beatIndices.length}
                            active={activeBeatTurn === group.turn}
                            menuApi={numbersMenu}
                            onSeek={() => handleStageSeekTurn(group.turn)}
                            onCopyTurn={() => copyTurnSummary(group.turn, group.beatIndices)}
                          />
                        ))}
                      </div>
                      <ReplayStage
                        plan={stagePlan}
                        beatIndex={stageBeatIndex}
                        playing={replayPlaying}
                        totalTurns={turnsUsed}
                        truncated={stagePlan.truncated}
                      />
                      <div className="numbers-replay-toolbar">
                        <div className="numbers-preset-toggle" role="group" aria-label="Event detail">
                          {REPLAY_IMPORTANCE_PRESETS.map((preset) => (
                            <button
                              key={preset.id}
                              type="button"
                              className={`numbers-preset-btn${replayFilters.preset === preset.id ? ' is-active' : ''}`}
                              aria-pressed={replayFilters.preset === preset.id}
                              data-replay-preset={preset.id}
                              onClick={() => changeReplayPreset(preset.id)}
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>
                        <div className="numbers-replay-options-wrap" ref={replayOptionsRef}>
                          <button
                            type="button"
                            className={`numbers-replay-options-btn${replayOptionsOpen ? ' is-open' : ''}`}
                            aria-haspopup="dialog"
                            aria-expanded={replayOptionsOpen}
                            aria-label="Replay options — filters, jump to event, key events"
                            data-replay-options
                            onClick={() => setReplayOptionsOpen((v) => !v)}
                          >
                            <SlidersHorizontal size={12} aria-hidden="true" />
                            <span>Options</span>
                            {activeReplayFilterCount > 0 && <em>{activeReplayFilterCount}</em>}
                          </button>
                          {replayOptionsOpen && (
                            <div className="numbers-replay-pop" role="dialog" aria-label="Replay options">
                              <div className="numbers-replay-pop-row">
                                <label className="numbers-filter-check">
                                  <input
                                    type="checkbox"
                                    checked={replayFilters.approx}
                                    data-event-filter="approx"
                                    aria-label="Show approx events"
                                    onChange={(e) => toggleReplayOption('approx', e.target.checked)}
                                  />
                                  <span>Approx events</span>
                                </label>
                                <label className="numbers-filter-check">
                                  <input
                                    type="checkbox"
                                    checked={replayFilters.enemy}
                                    data-event-filter="enemy"
                                    aria-label="Show enemy turns"
                                    onChange={(e) => toggleReplayOption('enemy', e.target.checked)}
                                  />
                                  <span>Enemy turns</span>
                                </label>
                              </div>
                              <div className="numbers-replay-pop-row">
                                <span className="numbers-filter-label">Jump</span>
                                <input
                                  className="input numbers-event-jump-input"
                                  type="number"
                                  min={1}
                                  max={Math.max(1, visibleReplayEvents.length)}
                                  value={jumpValue}
                                  placeholder="Event #"
                                  aria-label="Jump to visible event number"
                                  data-jump-input
                                  onChange={(e) => setJumpValue(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.repeat) {
                                      e.preventDefault();
                                      submitJumpToEvent();
                                    }
                                  }}
                                />
                                <button type="button" className="btn btn-sm btn-ghost" data-jump-go onClick={submitJumpToEvent}>Go</button>
                              </div>
                              <div className="numbers-replay-pop-row">
                                <button type="button" className="btn btn-sm btn-ghost" data-key-prev onClick={() => stepKeyEvent(-1)}>‹ Key</button>
                                <button type="button" className="btn btn-sm btn-ghost" data-key-next onClick={() => stepKeyEvent(1)}>Key ›</button>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="numbers-replay-lanes" aria-label="Battle timeline lanes">
                        <BattleTimeline
                          plan={stagePlan}
                          currentBeatIndex={stageBeatIndex}
                          onSelectBeat={(_idx) => seekStageVisibleIndex(_idx)}
                          compact
                          isBeatVisible={isBeatVisible}
                          keyBeatSeqs={keyBeatSeqs}
                        />
                      </div>
                      <div className="numbers-events-panel" aria-label="Replay events list">
                        <div className="numbers-panel-head">
                          <h3 className="numbers-events-title">Events</h3>
                          <span className="numbers-panel-meta" data-filter-count>
                            Showing {visibleReplayEvents.length} of {stagePlan.beats.length} events
                            {hiddenReplayCount > 0 ? ` · ${hiddenReplayCount} hidden${hiddenRoutineCount > 0 ? ` (${hiddenRoutineCount} routine)` : ''}` : ''} · click to seek
                          </span>
                        </div>
                        {visibleReplayEvents.length === 0 ? (
                          <div className="numbers-events-empty">
                            <p className="sim-muted">No events match the current filters.</p>
                            <button
                              type="button"
                              className="link-btn"
                              onClick={() => {
                                applyReplayFilters({ preset: 'all', approx: true, enemy: true });
                                if (storageBuildId) saveNumbersTicks(storageBuildId, { replayPreset: 'all' });
                              }}
                            >
                              Show all events
                            </button>
                          </div>
                        ) : (
                          <>
                            <ol className="numbers-events-list">
                              {eventPreview.items.map(({ index, beat, key: isKey }) => (
                                <li key={`ev-${beat.seq}`}>
                                  <ReplayEventRow
                                    beat={beat}
                                    index={index}
                                    active={index === stageBeatIndex}
                                    isKeyBeat={isKey}
                                    menuApi={numbersMenu}
                                    onSeek={() => seekStageBeatIndex(index)}
                                    onCopy={() => copyEventSummary(beat)}
                                  />
                                </li>
                              ))}
                            </ol>
                            {eventPreview.canExpand && (
                              <button
                                type="button"
                                className="btn btn-sm btn-ghost numbers-show-more"
                                aria-expanded={eventsExpanded}
                                onClick={() => setEventsExpanded((v) => !v)}
                              >
                                {eventsExpanded ? 'Show fewer' : `Show all ${visibleReplayEvents.length} events`}
                                <ChevronDown size={12} aria-hidden="true" className={eventsExpanded ? 'is-open' : undefined} />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </>
                  ) : (
                    <p className="sim-muted">No replay events captured for this run.</p>
                  )}
                </section>

                    <section
                      id="numbers-panel-breakdown"
                      data-numbers-section="breakdown"
                      className="numbers-section numbers-breakdown-section"
                      aria-labelledby="numbers-section-breakdown"
                      tabIndex={-1}
                    >
                      <header className="numbers-section-head">
                        <h2 id="numbers-section-breakdown"><BarChart3 size={13} aria-hidden="true" /> Breakdown</h2>
                        <span className="numbers-section-meta">
                          {isClear ? `${wavesCleared}/${wavesTotal} wave${wavesTotal === 1 ? '' : 's'}` : 'Dummy'} · {e.breakdown.length} source{e.breakdown.length === 1 ? '' : 's'}
                        </span>
                      </header>
                      <div className="numbers-breakdown-v4">
                          <section className="sim-panel numbers-chart-panel" aria-label="Damage and HP by turn">
                            <div className="numbers-panel-head">
                              <h2>Turn chart</h2>
                              <span className="numbers-panel-meta">peak {formatDamage(maxTurnDamage)} / turn</span>
                            </div>
                            <TurnChart perTurn={e.perTurn} wavesTotal={wavesTotal} waveTurnNumbers={waveTurnNumbers} activeTurn={activeBeatTurn} />
                            <details className="numbers-details numbers-turn-details">
                              <summary>Turn table</summary>
                              <div className="sim-table-wrap">
                                <table className="sim-table numbers-turn-table">
                                  <thead>
                                    <tr>
                                      <th>Turn</th>
                                      {wavesTotal > 1 && <th>Wave</th>}
                                      <th className="num">Damage</th><th className="num">Damage taken</th>
                                      <th className="num">Enemy HP</th><th className="num">Team HP</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {e.perTurn.map((pt, idx) => {
                                      const turnWave = wavesTotal > 1 ? waveTurnNumbers[idx] : null;
                                      return (
                                        <tr key={pt.turn} className={pt.turn === activeBeatTurn ? 'is-active' : undefined}>
                                          <td>{pt.turn}</td>
                                          {wavesTotal > 1 && <td>{turnWave != null ? `Wave ${turnWave}` : '—'}</td>}
                                          <td className="num">{formatNumber(pt.damage)}</td>
                                          <td className="num">{formatNumber(pt.damageTaken)}</td>
                                          <td className="num">{pt.enemyHpRemainingPct}%</td>
                                          <td className="num">{pt.teamHpRemainingPct}%</td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                              {isClear && (
                                <p className="numbers-detail-note">
                                  Enemy HP: {formatDamage(e.targetHp)} target / {formatDamage(encounterHp)} total
                                </p>
                              )}
                            </details>
                          </section>
        
                          <div className="numbers-viz-grid">
                            <section className="sim-panel numbers-viz-card" aria-label="Worst, expected and best outcomes">
                              <div className="numbers-panel-head">
                                <h2>Worst · Expected · Best</h2>
                                <span className="numbers-panel-meta">simulation range</span>
                              </div>
                              {outcomeRangeRows.length > 0 ? (
                                <OutcomeRangeBars rows={outcomeRangeRows} />
                              ) : (
                                <p className="sim-muted">No outcome range available.</p>
                              )}
                            </section>
        
                            <section className="sim-panel numbers-viz-card" aria-label="Damage types">
                              <div className="numbers-panel-head">
                                <h2>Damage types</h2>
                                <span className="numbers-panel-meta">{damageTypeSourceLabel}</span>
                              </div>
                              {damageTypeSegments.some((seg) => seg.value > 0) ? (
                                <>
                                  <MiniStackedBar segments={damageTypeSegments} format={formatDamage} ariaLabel="Damage dealt to enemies by type" />
                                  <ContributionBars
                                    rows={damageTypeSegments.map((seg) => ({ key: seg.key, label: seg.label, value: seg.value, tone: seg.tone }))}
                                    format={formatDamage}
                                    ariaLabel="Damage dealt to enemies by type"
                                  />
                                </>
                              ) : (
                                <p className="sim-muted">No typed damage recorded for this run.</p>
                              )}
                            </section>
        
                            <section className="sim-panel numbers-viz-card" aria-label="Status uptime by turn">
                              <div className="numbers-panel-head">
                                <h2>Statuses by turn</h2>
                                <span className="numbers-panel-meta">active at end of turn · trace</span>
                              </div>
                              {traceInsights.hasTrace && hasStatusUptime ? (
                                <TurnBarsChart
                                  series={statusSeries}
                                  turns={traceInsights.turns}
                                  stacked
                                  height={58}
                                  minColPx={16}
                                  formatValue={(n) => `${Math.round(n)}`}
                                  ariaLabel="Active statuses per side at the end of each turn from the expected trace"
                                />
                              ) : (
                                <p className="sim-muted">
                                  {traceInsights.hasTrace ? 'No statuses were active at turn boundaries.' : 'Trace events are not available for this run.'}
                                </p>
                              )}
                            </section>
        
                            <section className="sim-panel numbers-viz-card" aria-label="Event mix">
                              <div className="numbers-panel-head">
                                <h2>Event mix</h2>
                                <span className="numbers-panel-meta">expected run</span>
                              </div>
                              <ContributionBars
                                rows={eventRows}
                                ariaLabel="Statuses applied, triggers fired, status ticks, crits and dodges"
                              />
                            </section>
                          </div>
        
                          <div className="numbers-breakdown-row">
                            <section className="sim-panel numbers-outcome-panel" aria-label="Outcome">
                              <div className="numbers-panel-head">
                                <h2>Outcome</h2>
                                <span className="numbers-panel-meta">{isClear ? `${wavesCleared}/${wavesTotal} wave${wavesTotal === 1 ? '' : 's'}` : 'Dummy'}</span>
                              </div>
                              <OutcomeBars
                                enemyHpRemainingPct={e.enemyHpRemainingPct}
                                teamHpRemainingPct={e.teamHpRemainingPct}
                                isClear={isClear}
                                targetHp={e.targetHp}
                                encounterHp={encounterHp}
                                metrics={e}
                              />
                            </section>
        
                            <section className="sim-panel numbers-source-panel" aria-label="Damage by source">
                              <div className="numbers-panel-head">
                                <h2>By source</h2>
                                <span className="numbers-panel-meta">{e.breakdown.length} source{e.breakdown.length === 1 ? '' : 's'}</span>
                              </div>
                              {e.breakdown.length === 0 ? (
                                <p className="sim-muted">No modeled damage dealt.</p>
                              ) : (
                                <>
                                  <MiniStackedBar
                                    segments={e.breakdown.slice(0, 7).map((b, bi) => ({
                                      key: `${b.source}-${bi}`,
                                      label: b.source,
                                      value: b.amount,
                                      tone: breakdownTone(b.kind),
                                    }))}
                                    format={formatDamage}
                                    ariaLabel="Damage composition by top sources"
                                  />
                                  <div className="numbers-breakdown">
                                    {(sourcePreview?.items ?? e.breakdown.slice(0, SOURCES_PREVIEW_LIMIT)).map((b) => (
                                      <div className="sim-bar-row" key={b.source}>
                                        <span className="sim-bar-label">
                                          {b.source}
                                          <span className="sr-only"> ({b.kind})</span>
                                        </span>
                                        <span className="sim-bar-track"><span className={`sim-bar-fill is-${breakdownTone(b.kind)}`} style={{ width: `${Math.max(1, b.pct)}%` }} /></span>
                                        <span className="sim-bar-val">{formatDamage(b.amount)} · {b.pct}%</span>
                                      </div>
                                    ))}
                                  </div>
                                  {sourcePreview?.canExpand && (
                                    <button
                                      type="button"
                                      className="btn btn-sm btn-ghost numbers-show-more"
                                      aria-expanded={sourcesExpanded}
                                      onClick={() => setSourcesExpanded((v) => !v)}
                                    >
                                      {sourcesExpanded ? 'Show fewer' : `Show all ${sourcePreview.total} sources`}
                                      <ChevronDown size={12} aria-hidden="true" className={sourcesExpanded ? 'is-open' : undefined} />
                                    </button>
                                  )}
                                </>
                              )}
                            </section>
                          </div>
        
                          <section className="sim-panel numbers-party-panel" aria-label="Party">
                            <div className="numbers-panel-head">
                              <h2>Party</h2>
                              <span className="numbers-panel-meta">{allies.length} allies · trace damage</span>
                            </div>
                            <div className="numbers-party-visual" role="list">
                              {allies.map((c) => {
                                const buildSlot = c.slot != null ? build.party[c.slot] : undefined;
                                const creature = buildSlot?.creatureId ? index.creatureById.get(buildSlot.creatureId) : undefined;
                                const hpPct = c.maxHp > 0 ? Math.max(0, Math.min(100, (c.hpRemaining / c.maxHp) * 100)) : 0;
                                const dmg = c.slot != null ? allyDamageBySlot.get(c.slot) : undefined;
                                return (
                                  <div className="numbers-party-row" role="listitem" key={`${c.slot}-${c.name}`}>
                                    <span className="numbers-slot-no">{c.slot != null ? c.slot + 1 : '—'}</span>
                                    <CreatureSprite name={c.name} sprite={creature?.sprite ?? null} klass={c.klass} size="xs" className="numbers-mini-sprite" />
                                    <span className="numbers-party-name">
                                      <strong>{c.name}</strong>
                                      <ClassChip klass={c.klass} />
                                    </span>
                                    <span
                                      className="numbers-party-hp"
                                      role="progressbar"
                                      aria-label={`${c.name} health`}
                                      aria-valuemin={0}
                                      aria-valuemax={Math.round(c.maxHp)}
                                      aria-valuenow={Math.round(c.hpRemaining)}
                                    >
                                      <span style={{ width: `${hpPct}%` }} />
                                    </span>
                                    {dmg && dmg.amount > 0 ? (
                                      <span
                                        className="numbers-party-dmg"
                                        role="img"
                                        aria-label={`${c.name} dealt ${formatDamage(dmg.amount)} · ${Math.round(dmg.pct)}% of ally trace damage`}
                                      >
                                        <span className="numbers-party-dmg-track" aria-hidden="true">
                                          <span style={{ width: `${Math.max(4, Math.min(100, dmg.pct))}%` }} />
                                        </span>
                                        <em>{formatDamage(dmg.amount)} · {Math.round(dmg.pct)}%</em>
                                      </span>
                                    ) : null}
                                  </div>
                                );
                              })}
                            </div>
                            <details className="numbers-details">
                              <summary>Party stats &amp; kits</summary>
                              <div className="sim-table-wrap">
                                <table className="sim-table numbers-party-table">
                                  <thead>
                                    <tr><th>Creature</th><th>Class</th><th className="num">HP</th><th className="num">Atk</th><th className="num">Int</th><th className="num">Def</th><th className="num">Spd</th><th>Kit</th></tr>
                                  </thead>
                                  <tbody>
                                    {allies.map((c) => (
                                      <tr key={`${c.slot}-${c.name}-row`}>
                                        <td>
                                          <div className="numbers-creature-main">
                                            <strong>{c.name}</strong>
                                            {c.traits.length > 0 && <div className="sim-muted">{renderStatusText(c.traits.join(' · '), { iconSize: 12 })}</div>}
                                          </div>
                                        </td>
                                        <td><ClassChip klass={c.klass} /></td>
                                        <td className="num">{formatNumber(c.final.health)}</td>
                                        <td className="num">{formatNumber(c.final.attack)}</td>
                                        <td className="num">{formatNumber(c.final.intelligence)}</td>
                                        <td className="num">{formatNumber(c.final.defense)}</td>
                                        <td className="num">{formatNumber(c.final.speed)}</td>
                                        <td>{c.artifact ? `Artifact: ${c.artifact}` : 'No Artifact'} · {c.spellGems.length ? `Gems: ${c.spellGems.join(', ')}` : 'No Gems'}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </details>
                          </section>
        
                          {enemyRows.length > 0 && (
                            <section className="sim-panel numbers-enemies-panel" aria-label="Enemies">
                              <div className="numbers-panel-head">
                                <h2>Enemies{isClear ? ` · ${wavesTotal} wave${wavesTotal === 1 ? '' : 's'}` : ''}</h2>
                                <span className="numbers-panel-meta">{enemyRows.length} · HP {formatDamage(encounterHp)}</span>
                              </div>
                              <div className="numbers-enemy-visual" role="list">
                                {enemyPreview.items.map((row) => (
                                  <div className="numbers-enemy-row" role="listitem" key={row.key}>
                                    <MiniEnemyArt row={row} />
                                    <span className="numbers-enemy-name">
                                      <strong>{row.name}</strong>
                                      <span className="numbers-enemy-sub">
                                        <ClassChip klass={row.klass} />
                                        {row.level != null && <em>Lv {formatNumber(row.level)}</em>}
                                        {row.tags.map((tag) => <span key={tag} className={`sim-badge is-${enemyTagTone(tag)}`}>{tag}</span>)}
                                      </span>
                                    </span>
                                    <span className="numbers-enemy-hp">
                                      <span className="numbers-stat-track"><span style={{ width: `${Math.max(0, row.hpPct)}%` }} /></span>
                                      <strong>{row.hpPct}%</strong>
                                    </span>
                                  </div>
                                ))}
                              </div>
                              {enemyPreview.canExpand && (
                                <button
                                  type="button"
                                  className="btn btn-sm btn-ghost numbers-show-more"
                                  aria-expanded={enemiesExpanded}
                                  onClick={() => setEnemiesExpanded((v) => !v)}
                                >
                                  {enemiesExpanded ? 'Show fewer' : `Show all ${enemyPreview.total} enemies`}
                                  <ChevronDown size={12} aria-hidden="true" className={enemiesExpanded ? 'is-open' : undefined} />
                                </button>
                              )}
                              <details className="numbers-details">
                                <summary>Enemy table &amp; scenario notes</summary>
                                {enemyStatsNote && <p className="numbers-detail-note">{renderStatusText(enemyStatsNote, { iconSize: 13 })}</p>}
                                <div className="sim-table-wrap">
                                  <table className="sim-table numbers-enemy-table">
                                    <thead>
                                      <tr><th>Wave</th><th className="num">Slot</th><th>Enemy</th><th>Class</th><th className="num">Lv</th><th>Traits</th><th>Spell gems</th><th className="num">HP left / max</th></tr>
                                    </thead>
                                    <tbody>
                                      {enemyRows.map((row) => (
                                        <tr key={`${row.key}-row`}>
                                          <td>{row.wave != null ? `Wave ${row.wave + 1}` : '—'}</td>
                                          <td className="num">{row.slot != null ? row.slot + 1 : '—'}</td>
                                          <td>{row.name}</td>
                                          <td><ClassChip klass={row.klass} /></td>
                                          <td className="num">{row.level != null ? formatNumber(row.level) : '—'}</td>
                                          <td>{row.traits.length ? renderStatusText(row.traits.join(' · '), { iconSize: 13 }) : '—'}</td>
                                          <td>{row.gems.length ? row.gems.join(' · ') : '—'}</td>
                                          <td className="num">{formatDamage(row.hpRemaining)} / {formatDamage(row.maxHp)}</td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              </details>
                            </section>
                          )}
                        </div>
                    </section>

                    <section
                      id="numbers-panel-advisor"
                      data-numbers-section="advisor"
                      className="numbers-section numbers-advisor-section"
                      aria-label="Advisor"
                      tabIndex={-1}
                    >
                      <div className="numbers-advisor-strip" data-measured-count={measuredStrip.length}>
                        <div className="numbers-advisor-head">
                          <div className="numbers-advisor-title">
                            <h2>Advisor</h2>
                            <span className="numbers-advisor-sub">Measured from this run.</span>
                          </div>
                          <div className="numbers-advisor-head-links">
                            {lowCoverage && (
                              <button type="button" className="link-btn numbers-advisor-shortcut" onClick={() => scrollToNumbersSection('coverage')}>
                                Coverage {coverageTiers?.modeledPct ?? 0}% · {coverageTiers?.unmodeled ?? 0} unmodeled →
                              </button>
                            )}
                            <Link to={`/build/${build.id}`} state={{ openAdvisor: true }} className="link-btn numbers-advisor-open">
                              Open Advisor in Edit
                            </Link>
                          </div>
                        </div>
                        {measuredStrip.length === 0 ? (
                          <p className="numbers-advisor-none"><CheckCircle2 size={12} aria-hidden="true" /> No measured red flags in this run.</p>
                        ) : (
                          <ul className="numbers-advisor-list">
                            {measuredStrip.map((item) => (
                              <li key={item.id} className={`numbers-advisor-item is-${item.priority}`} data-advisor-item-id={item.id}>
                                <div className="numbers-advisor-item-top">
                                  <strong>{item.title}</strong>
                                  <span className={`sim-badge ${item.priority === 'high' ? 'is-bad' : item.priority === 'medium' ? 'is-warn' : 'is-info'}`}>
                                    {item.priority === 'high' ? 'High' : item.priority === 'medium' ? 'Medium' : 'Low'}
                                  </span>
                                </div>
                                <p className="numbers-advisor-reason">{renderStatusText(item.reason, { iconSize: 13 })}</p>
                                {item.evidence.benchmark && (
                                  <InfoTip
                                    plain
                                    content={item.evidence.benchmark.settings}
                                    label="Benchmark settings"
                                    triggerClassName="numbers-advisor-bench"
                                  >
                                    {item.evidence.benchmark.name}{item.evidence.benchmark.summary ? ` · ${item.evidence.benchmark.summary}` : ''}
                                  </InfoTip>
                                )}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </section>

                    <section
                      id="numbers-panel-coverage"
                      data-numbers-section="coverage"
                      className="numbers-section numbers-coverage-tab"
                      aria-labelledby="numbers-section-coverage"
                      tabIndex={-1}
                    >
                      <header className="numbers-section-head">
                        <h2 id="numbers-section-coverage"><ShieldAlert size={13} aria-hidden="true" /> Coverage</h2>
                        <span className="numbers-section-meta">
                          player {coverageTiers?.modeledPct ?? 0}% modeled{enemyCoverageTiers ? ` · enemy ${enemyCoverageTiers.modeledPct}%` : ''}
                        </span>
                      </header>
                      {(scenarioWarnings.length > 0 || scenarioUnmodeled.length > 0) && (
                        <details className="numbers-details numbers-scenario-notes">
                          <summary>Scenario warnings &amp; notes ({scenarioWarnings.length + scenarioUnmodeled.length})</summary>
                          <ul className="sim-cov-list">
                            {scenarioWarnings.map((warning, i) => <li key={`sw-${i}`}><strong>Warning</strong> — {warning}</li>)}
                            {scenarioUnmodeled.map((note, i) => <li key={`su-${i}`}><strong>Note</strong> — {note}</li>)}
                          </ul>
                        </details>
                      )}
                      <div className="sim-panel numbers-cov-panel" aria-label="Player modeled coverage">
                        <div className="numbers-panel-head">
                          <h2>Player coverage</h2>
                          <span className="numbers-panel-meta">{coverageTiers?.modeledPct ?? 0}% modeled</span>
                        </div>
                        {coverageTiers && <CoverageStackedBar tiers={coverageTiers} label="Player coverage" />}
                        <CoverageTierStats coverage={result.coverage} />
                        <details className="numbers-details">
                          <summary>Entries, gaps &amp; assumption IDs</summary>
                          <CoverageDetailLists coverage={result.coverage} />
                        </details>
                      </div>
                      {showEnemyCoverage && enemyCoverage && enemyCoverageTiers && (
                        <div className="sim-panel numbers-cov-panel numbers-enemy-coverage" aria-label="Enemy modeled coverage">
                          <div className="numbers-panel-head">
                            <h2>Enemy coverage</h2>
                            <span className="numbers-panel-meta">{enemyCoverageTiers.modeledPct}% modeled</span>
                          </div>
                          <CoverageStackedBar tiers={enemyCoverageTiers} label="Enemy coverage" />
                          <CoverageTierStats coverage={enemyCoverage} />
                          <details className="numbers-details">
                            <summary>Enemy entries &amp; assumptions</summary>
                            <CoverageDetailLists coverage={enemyCoverage} scope="enemy" />
                          </details>
                        </div>
                      )}
                      <details className="numbers-details numbers-formula-panel">
                        <summary>Modeled formulas &amp; assumptions ({formulaAssumptions.length})</summary>
                        <div className="numbers-formula-how" aria-label="Formula reference in Codex">
                          <span className="numbers-formula-how-label">How?</span>
                          <a href={formulaCodexHref('attack-damage')}>Attack damage</a>
                          <a href={formulaCodexHref('crit-chance')}>Critical hit chance</a>
                          <a href={formulaCodexHref('crit-bonus')}>Critical damage bonus</a>
                          <a href={formulaCodexHref('crit-expected-multiplier')}>Expected crit multiplier</a>
                          <a href={formulaCodexHref('dodge-chance')}>Dodge chance</a>
                          <a href="#/codex?tab=formulas">All formulas</a>
                        </div>
                        {formulaAssumptions.length === 0 ? (
                          <p className="sim-muted">No extra formula assumptions recorded.</p>
                        ) : (
                          <ul className="numbers-formula-list">
                            {formulaAssumptions.map((line, i) => <li key={i}>{line}</li>)}
                          </ul>
                        )}
                      </details>
                    </section>

                    <section
                      id="numbers-panel-log"
                      data-numbers-section="log"
                      className="numbers-section numbers-log-section"
                      aria-labelledby="numbers-section-log"
                      tabIndex={-1}
                    >
                      <header className="numbers-section-head">
                        <h2 id="numbers-section-log"><FileText size={13} aria-hidden="true" /> Log</h2>
                        <span className="numbers-section-meta">{e.log.length} lines · Expected</span>
                      </header>
                      <div className="sim-panel numbers-log-panel" aria-label="Simulated turn log">
                        <div className="numbers-log-head">
                          <div>
                            <h2>Turn log</h2>
                            <p className="numbers-log-meta">Expected · {filteredLog.length} of {e.log.length} lines</p>
                          </div>
                          <div className="search-field numbers-log-search">
                            <Search size={14} aria-hidden="true" />
                            <input
                              type="search"
                              value={logQuery}
                              onChange={(ev) => setLogQuery(ev.target.value)}
                              placeholder="Filter log…"
                              aria-label="Filter simulated turn log"
                              autoComplete="off"
                              spellCheck={false}
                            />
                            {logQuery && (
                              <button type="button" className="search-clear" onClick={() => setLogQuery('')} aria-label="Clear log filter">
                                <X size={13} aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </div>
                        {filteredLog.length === 0 ? (
                          <p className="sim-muted numbers-log-empty">
                            {e.log.length === 0 ? 'No log lines recorded.' : 'No log lines match.'}
                          </p>
                        ) : (
                          <>
                            <div className="sim-log numbers-log-view" role="log" aria-label="Simulated turn log lines">
                              {logPreview.items.map((line, i) => {
                                const m = /^(T\d+)\s+([\s\S]*)$/.exec(line);
                                const active = isLogLineActiveTurn(line, activeBeatTurn);
                                return (
                                  <div className={`numbers-log-line${active ? ' is-active-turn' : ''}`} key={`${i}-${line.slice(0, 24)}`}>
                                    {m ? (
                                      <>
                                        <span className="numbers-log-turn">{m[1]}</span>
                                        <span className="numbers-log-text">{renderStatusText(m[2], { iconSize: 14 })}</span>
                                      </>
                                    ) : (
                                      <span className="numbers-log-text">{renderStatusText(line, { iconSize: 14 })}</span>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                            {logPreview.canExpand && (
                              <button
                                type="button"
                                className="btn btn-sm btn-ghost numbers-show-more"
                                aria-expanded={logExpanded}
                                onClick={() => setLogExpanded((v) => !v)}
                              >
                                {logExpanded ? 'Show fewer' : `Show all ${logPreview.total} lines`}
                                <ChevronDown size={12} aria-hidden="true" className={logExpanded ? 'is-open' : undefined} />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </section>
              </>
            )}

            {!hasCreatures && (
              <>
                {(['timeline', 'breakdown', 'advisor', 'coverage', 'log'] as const).map((section) => (
                  <section
                    key={section}
                    id={numbersSectionAnchor(section)}
                    data-numbers-section={section}
                    className="numbers-section numbers-empty-section"
                    aria-label={NUMBERS_SECTION_TARGETS.find((s) => s.id === section)?.label ?? section}
                    tabIndex={-1}
                  >
                    <header className="numbers-section-head">
                      <h2>{NUMBERS_SECTION_TARGETS.find((s) => s.id === section)?.label ?? section}</h2>
                    </header>
                    <p className="sim-muted">No simulation yet — add creatures in Edit.</p>
                  </section>
                ))}
              </>
            )}
          </main>
        </div>

        <div className="numbers-obs-benches">
          {optimizePanel}
          {upgradePanel}
        </div>

        <div className="row-wrap numbers-foot-links">
          <Link to={`/build/${build.id}/playbook`} className="btn btn-sm"><FileText size={13} aria-hidden="true" /> Playbook</Link>
        </div>
      </div>

      <ScenarioPickerModal
        open={pickerOpen}
        options={options}
        onApply={(next) => { setPickerOpen(false); handleScenarioChange(next); }}
        onClose={() => setPickerOpen(false)}
      />
      {settingsOpen && (
        <RunOverridesDrawer
          open={settingsOpen}
          onClose={closeSettings}
          options={options}
          onChange={handleSettingsChange}
          defaults={defaults}
          overrideCount={overlaySummary.count}
          overrideItems={overlaySummary.items}
          ladderChecks={ladderChecks}
          ladderPending={ladderPending}
          onResetOverrides={handleResetOverrides}
          returnFocusRef={settingsBtnRef}
        />
      )}
      {notice && <div className="toast" role="status"><CheckCircle2 size={14} aria-hidden="true" /> {notice}</div>}
      {numbersMenu.menu}
    </div>
  );
}

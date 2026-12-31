import {
  useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode,
} from 'react';
import {
  AlertTriangle, CheckCircle2, FlaskConical, Info, Loader2, Skull,
} from 'lucide-react';
import {
  SIM_TRACE_FULL_MAX_EVENTS,
  type ResolvedScenario, type SimResult, type SimTrace,
} from '../../../lib/sim/types';
import {
  buildReplayPlan,
  findBeatIndexBySeq,
  loadReplaySpeed,
  normalizeReplaySpeed,
  replayModeDescription,
  replayModeLabel,
  replayTraceForMode,
  saveReplaySpeed,
  type ReplayPlan,
  type ReplayRngMode,
  type ReplaySpeed,
} from './plan';
import { buildReplayOutcome, replayTruncationMessage } from './outcome';
import { InfoTip } from '../../../components/InfoTip';
import { GlossaryText } from '../../../components/GlossaryText';
import { describeInstability, resolveInstabilityMetadata } from '../../../lib/sim/instability';
import { isTypingTarget } from '../../../lib/hotkeys';
import { ReplayStage } from './ReplayStage';
import { ReplayControls } from './ReplayControls';
import { ReplayInsights } from './ReplayInsights';
import { replayStepTurnIndex } from '../numbersOnePage';
import './replay.css';

/** Shared inputs for replay surfaces: trace-only or a full SimResult for RNG modes. */
export interface ReplaySource {
  /** Explicit trace (used when no `result` is supplied, or as fallback). */
  trace?: SimTrace | null;
  /** Full `evaluateBuild` result: supplies Expected/Best/Worst traces + assumptions/coverage. */
  result?: SimResult | null;
  /** Optional resolved scenario (dummy detection / instability label for the outcome banner). */
  resolved?: (Pick<ResolvedScenario, 'kind' | 'objective'> & Partial<Pick<ResolvedScenario, 'instability'>>) | null;
  /**
   * Load a higher-cap full trace on demand ("Load full log"). The host
   * re-evaluates the same run with `traceLimit: SIM_TRACE_FULL_MAX_EVENTS`;
   * numeric results are identical to the capped run.
   */
  onLoadFullTrace?: () => Promise<SimResult | null> | SimResult | null;
  /** Controlled RNG mode; omit for an internal switch. */
  rngMode?: ReplayRngMode;
}

export interface ReplayPanelProps extends ReplaySource {
  onRngModeChange?: (mode: ReplayRngMode) => void;
  /** Render the Expected / Best / Worst selector (default: true when `result` is provided). */
  showRngSwitch?: boolean;
  /** Heading node; `undefined` = "Battle replay", `null` = no heading (e.g. inside ReplayModal). */
  title?: ReactNode;
  subtitle?: ReactNode;
  scenarioLabel?: string;
  buildName?: string;
  /** Beat seq to open on (paused). Also re-seeks when the prop changes. */
  initialEventSeq?: number | null;
  /** Show the expandable assumptions list (default true when `result` is provided). */
  showAssumptions?: boolean;
  /** Optional action that opens a full coverage view (e.g. Numbers switches to the Coverage tab). */
  onAssumptions?: () => void;
  /** Optional href to a coverage page (modal hosts may pass a link instead). */
  assumptionsHref?: string;
  autoPlay?: boolean;
  initialSpeed?: ReplaySpeed;
  className?: string;
  compact?: boolean;
  /** Render the Instability chip in the panel header (hide when the host already shows it). */
  showInstability?: boolean;
  /** Fired whenever the visible beat changes (for a host timeline cursor). */
  onEventChange?: (beatIndex: number, seq: number) => void;
  /** Controlled playback (Numbers unified one-page stage): beat index, play state and speed. */
  beatIndex?: number;
  playing?: boolean;
  speed?: ReplaySpeed;
  onBeatIndexChange?: (index: number, seq: number) => void;
  onPlayingChange?: (playing: boolean) => void;
  onSpeedChange?: (speed: ReplaySpeed) => void;
}

interface CoverageCounts {
  exact: number;
  approx: number;
  unmodeled: number;
  total: number;
}

function coverageCounts(result: SimResult | null | undefined): CoverageCounts | null {
  if (!result?.coverage) return null;
  const c = result.coverage;
  const exact = c.clauses?.exact ?? c.exact ?? 0;
  const approx = c.clauses?.approx ?? c.approx ?? 0;
  const unmodeled = c.clauses?.unmodeled ?? c.unmodeled ?? Math.max(0, c.total - c.modeled);
  return { exact, approx, unmodeled, total: exact + approx + unmodeled };
}

function pct(part: number, total: number): string {
  if (total <= 0) return '0%';
  const value = Math.round((part / total) * 1000) / 10;
  return `${value}%`;
}

const RNG_MODES: { id: ReplayRngMode; label: string }[] = [
  { id: 'expected', label: 'Expected' },
  { id: 'best', label: 'Best' },
  { id: 'worst', label: 'Worst' },
];

export function ReplayPanel({
  trace,
  result,
  resolved,
  onLoadFullTrace,
  rngMode,
  onRngModeChange,
  showRngSwitch,
  title,
  subtitle,
  scenarioLabel,
  buildName,
  initialEventSeq = null,
  showAssumptions,
  onAssumptions,
  assumptionsHref,
  autoPlay = false,
  initialSpeed,
  className = '',
  compact = false,
  showInstability = true,
  onEventChange,
  beatIndex: controlledBeatIndex,
  playing: controlledPlaying,
  speed: controlledSpeed,
  onBeatIndexChange,
  onPlayingChange,
  onSpeedChange,
}: ReplayPanelProps) {
  const hintId = useId();
  const rootRef = useRef<HTMLElement>(null);
  const [internalRng, setInternalRng] = useState<ReplayRngMode>('expected');
  const activeRng: ReplayRngMode = rngMode ?? internalRng;

  // On-demand full trace ("Load full log"): held locally so hosts stay simple.
  const [fullResult, setFullResult] = useState<{ source: SimResult | null | undefined; result: SimResult } | null>(null);
  const [fullLoading, setFullLoading] = useState(false);
  const [fullError, setFullError] = useState<string | null>(null);
  const loadReqRef = useRef(0);

  useEffect(() => {
    loadReqRef.current += 1;
    setFullLoading(false);
    setFullError(null);
  }, [result]);

  const effectiveResult = result && fullResult && fullResult.source === result ? fullResult.result : result;

  const triggerLoadFullTrace = useCallback(() => {
    if (!onLoadFullTrace || fullLoading) return;
    const req = loadReqRef.current + 1;
    loadReqRef.current = req;
    setFullLoading(true);
    setFullError(null);
    Promise.resolve()
      .then(() => onLoadFullTrace())
      .then((loaded) => {
        if (req !== loadReqRef.current) return;
        if (loaded && loaded.expected) {
          setFullResult({ source: result, result: loaded });
        } else {
          setFullError('Full log is unavailable for this run — showing the capped trace.');
        }
      })
      .catch((err) => {
        if (req !== loadReqRef.current) return;
        const message = err instanceof Error ? err.message : String(err || 'Unknown error');
        setFullError(`Could not load the full log (${message}) — showing the capped trace.`);
      })
      .finally(() => {
        if (req === loadReqRef.current) setFullLoading(false);
      });
  }, [onLoadFullTrace, fullLoading, result]);

  const selected = useMemo(() => {
    if (effectiveResult) {
      const picked = replayTraceForMode(effectiveResult, activeRng);
      return { trace: picked.trace ?? trace ?? null, metrics: picked.metrics };
    }
    return { trace: trace ?? null, metrics: null };
  }, [effectiveResult, trace, activeRng]);

  const outcomeInfo = useMemo(() => buildReplayOutcome({
    metrics: selected.metrics,
    result: effectiveResult ?? null,
    mode: activeRng,
    trace: selected.trace,
    resolved: resolved ?? null,
  }), [selected.metrics, selected.trace, effectiveResult, activeRng, resolved]);

  const selectedTraceRef = useRef<SimTrace | null | undefined>(undefined);
  const initialSeqRef = useRef<number | null>(initialEventSeq);
  initialSeqRef.current = initialEventSeq;

  const [internalSpeed, setInternalSpeed] = useState<ReplaySpeed>(() => normalizeReplaySpeed(initialSpeed ?? loadReplaySpeed()));
  const speed: ReplaySpeed = controlledSpeed !== undefined ? normalizeReplaySpeed(controlledSpeed) : internalSpeed;
  const plan: ReplayPlan = useMemo(
    () => buildReplayPlan(selected.trace, { rngMode: activeRng, speed }),
    [selected.trace, activeRng, speed],
  );
  const total = plan.beats.length;
  const planRef = useRef(plan);
  planRef.current = plan;

  const isBeatControlled = controlledBeatIndex !== undefined;
  const isPlayingControlled = controlledPlaying !== undefined;
  const [internalBeatIndex, setInternalBeatIndex] = useState(() => findBeatIndexBySeq(plan, initialEventSeq));
  const [internalPlaying, setInternalPlaying] = useState(() => Boolean(autoPlay && plan.beats.length > 0));
  const rawBeatIndex = isBeatControlled ? controlledBeatIndex : internalBeatIndex;
  const boundedBeatIndex = total > 0 ? Math.max(0, Math.min(total - 1, rawBeatIndex)) : 0;
  const safeIndex = boundedBeatIndex;
  const playing = isPlayingControlled ? Boolean(controlledPlaying) : internalPlaying;
  const beatIndexRef = useRef(boundedBeatIndex);
  beatIndexRef.current = boundedBeatIndex;
  const lastInitialRef = useRef<number | null>(initialEventSeq);

  const commitBeatIndex = useCallback((next: number) => {
    const p = planRef.current;
    const size = p.beats.length;
    const clamped = size > 0 ? Math.max(0, Math.min(size - 1, next)) : 0;
    if (isBeatControlled) onBeatIndexChange?.(clamped, p.beats[clamped]?.seq ?? -1);
    else setInternalBeatIndex(clamped);
  }, [isBeatControlled, onBeatIndexChange]);
  const setBeatIndex = useCallback((updater: number | ((cur: number) => number)) => {
    const cur = beatIndexRef.current;
    const next = typeof updater === 'function' ? updater(cur) : updater;
    commitBeatIndex(next);
  }, [commitBeatIndex]);
  const setPlaying = useCallback((next: boolean) => {
    if (isPlayingControlled) onPlayingChange?.(next);
    else setInternalPlaying(next);
  }, [isPlayingControlled, onPlayingChange]);

  // New trace (RNG switch / different run / full log): pause and re-seek to the requested beat.
  // In controlled mode the host owns playback state for its unified stage.
  useEffect(() => {
    if (selectedTraceRef.current === selected.trace) return;
    selectedTraceRef.current = selected.trace;
    if (isBeatControlled || isPlayingControlled) return;
    setPlaying(false);
    setBeatIndex(findBeatIndexBySeq(planRef.current, initialSeqRef.current));
  }, [selected.trace, isBeatControlled, isPlayingControlled, setBeatIndex, setPlaying]);

  // Plan size changed (speed changes keep the current beat; trace changes handled above).
  useEffect(() => {
    if (isBeatControlled) return;
    setBeatIndex((cur) => Math.max(0, Math.min(Math.max(0, total - 1), cur)));
  }, [total, isBeatControlled, setBeatIndex]);

  // Host-driven seek request (e.g. clicking an event on the Numbers timeline).
  useEffect(() => {
    if (isBeatControlled) return;
    if (initialEventSeq == null) return;
    if (lastInitialRef.current === initialEventSeq) return;
    lastInitialRef.current = initialEventSeq;
    const nextTrace = selectedTraceRef.current;
    if (nextTrace === undefined) selectedTraceRef.current = selected.trace;
    setPlaying(false);
    setBeatIndex(findBeatIndexBySeq(planRef.current, initialEventSeq));
  }, [initialEventSeq, selected.trace, isBeatControlled, setBeatIndex, setPlaying]);

  // Playback timer — one beat per its deterministic duration (already scaled by speed).
  useEffect(() => {
    if (!playing) return undefined;
    const beats = plan.beats;
    if (beats.length <= 1 || boundedBeatIndex >= beats.length - 1) {
      setPlaying(false);
      return undefined;
    }
    const ms = Math.max(40, beats[boundedBeatIndex]?.durationMs ?? 400);
    const timer = window.setTimeout(() => {
      setBeatIndex((cur) => (cur < beats.length - 1 ? cur + 1 : cur));
    }, ms);
    return () => window.clearTimeout(timer);
  }, [playing, boundedBeatIndex, plan, setBeatIndex, setPlaying]);

  const onEventChangeRef = useRef(onEventChange);
  onEventChangeRef.current = onEventChange;
  useEffect(() => {
    const beat = plan.beats[Math.max(0, Math.min(total - 1, boundedBeatIndex))];
    if (beat) onEventChangeRef.current?.(boundedBeatIndex, beat.seq);
  }, [boundedBeatIndex, plan, total]);

  // Focus the panel when opened at a requested event so keyboard shortcuts work immediately.
  useEffect(() => {
    if (initialSeqRef.current != null) rootRef.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const currentBeat = plan.beats[safeIndex] ?? null;

  const seekTo = useCallback((index: number) => {
    setPlaying(false);
    commitBeatIndex(index);
  }, [commitBeatIndex, setPlaying]);

  const stepEvent = useCallback((delta: -1 | 1) => {
    setPlaying(false);
    setBeatIndex((cur) => cur + delta);
  }, [setBeatIndex, setPlaying]);

  const stepTurn = useCallback((delta: -1 | 1) => {
    setPlaying(false);
    setBeatIndex((cur) => replayStepTurnIndex(planRef.current, cur, delta));
  }, [setBeatIndex, setPlaying]);

  const restart = useCallback(() => {
    setPlaying(false);
    commitBeatIndex(0);
  }, [commitBeatIndex, setPlaying]);

  const togglePlay = () => {
    if (total <= 0) return;
    if (playing) {
      setPlaying(false);
      return;
    }
    if (boundedBeatIndex >= total - 1) commitBeatIndex(0);
    setPlaying(true);
  };

  const changeRng = (mode: ReplayRngMode) => {
    if (mode === activeRng) return;
    if (rngMode == null) setInternalRng(mode);
    onRngModeChange?.(mode);
  };

  const changeSpeed = (next: ReplaySpeed) => {
    const normalized = normalizeReplaySpeed(next);
    if (controlledSpeed === undefined) setInternalSpeed(normalized);
    onSpeedChange?.(normalized);
    saveReplaySpeed(normalized);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.defaultPrevented || e.nativeEvent.isComposing || e.altKey || e.ctrlKey || e.metaKey) return;
    const target = e.target as HTMLElement | null;
    if (isTypingTarget(e.target)) return;
    const tag = target?.tagName?.toLowerCase() ?? '';
    const buttonLike = tag === 'button' || tag === 'a' || tag === 'summary';
    switch (e.key) {
      case 'ArrowLeft':
        e.preventDefault();
        stepEvent(-1);
        break;
      case 'ArrowRight':
        e.preventDefault();
        stepEvent(1);
        break;
      case 'ArrowUp':
        e.preventDefault();
        stepTurn(-1);
        break;
      case 'ArrowDown':
        e.preventDefault();
        stepTurn(1);
        break;
      case 'Home':
        e.preventDefault();
        restart();
        break;
      case ' ':
      case 'Spacebar':
        if (buttonLike || e.repeat) return;
        e.preventDefault();
        togglePlay();
        break;
      default:
        break;
    }
  };

  const showRng = showRngSwitch ?? Boolean(result);
  const showAssumptionBlock = showAssumptions ?? false;
  const instabilityLevel = effectiveResult?.options.instability ?? resolved?.instability?.level ?? 0;
  const cov = coverageCounts(effectiveResult);
  const heading = title === undefined ? 'Battle replay' : title;
  const regionLabel = typeof heading === 'string' && heading ? `${heading} — simulated sequence` : 'Simulated battle replay';
  const hasBeats = total > 0;
  const assumptions = effectiveResult?.assumptions ?? [];
  const truncated = plan.truncated || outcomeInfo?.truncated === true;
  const traceLimit = outcomeInfo?.traceLimit ?? plan.traceLimit;
  const truncationMessage = outcomeInfo
    ? replayTruncationMessage(outcomeInfo)
    : (truncated ? `Trace truncated at ${traceLimit.toLocaleString('en-US')} events — simulation outcome unavailable for this trace.` : null);
  const canLoadFullTrace = !!onLoadFullTrace && !fullLoading && traceLimit < SIM_TRACE_FULL_MAX_EVENTS;
  const currentBeatIsCausal = currentBeat?.causalKind != null;

  return (
    <section
      ref={rootRef}
      className={`replay-panel obs-panel${compact ? ' is-compact' : ''} ${className}`.trim()}
      tabIndex={0}
      data-autofocus="true"
      onKeyDown={onKeyDown}
      aria-label={regionLabel}
      data-rng={activeRng}
      data-beats={total}
      data-outcome={outcomeInfo?.status ?? undefined}
      data-truncated={truncated ? 'true' : 'false'}
    >
      <header className="replay-head">
        <div className="replay-head-main">
          {heading != null && (
            <div className="replay-heading-row">
              <h3 className="replay-title">{heading}</h3>
              {(scenarioLabel || buildName) && (
                <span className="replay-head-context">
                  {scenarioLabel && <span>{scenarioLabel}</span>}
                  {buildName && <span>{buildName}</span>}
                </span>
              )}
            </div>
          )}
          <div className="replay-head-sub">
            <span className="replay-sim-badge">
              <FlaskConical size={11} aria-hidden="true" />
              Simulated
              <span className="sr-only"> — deterministic output from the combat simulator.</span>
            </span>
            {showInstability && instabilityLevel > 0 && (() => {
              const meta = resolveInstabilityMetadata(instabilityLevel);
              return (
                <InfoTip
                  plain
                  content={`${describeInstability(instabilityLevel)}. ${meta.summary}`}
                  label="Realm Instability details"
                  triggerClassName="replay-instability-chip"
                >
                  Instability {instabilityLevel} · ~{meta.fusionChancePct}% fusion (approx) · {meta.extraRealmProperties} props not simulated
                </InfoTip>
              );
            })()}
            {subtitle && <span className="replay-subtitle">{subtitle}</span>}
          </div>
        </div>
        <div className="replay-head-actions">
          {effectiveResult && showRng && (
            <div className="replay-rng-switch" role="group" aria-label="RNG mode">
              {RNG_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className={`replay-rng-btn${activeRng === m.id ? ' is-active' : ''}`}
                  aria-pressed={activeRng === m.id}
                  aria-label={`${m.label} mode — ${replayModeDescription(m.id)}`}
                  onClick={() => changeRng(m.id)}
                >
                  {m.label}
                </button>
              ))}
            </div>
          )}
          {effectiveResult && showRng && (
            <InfoTip
              content="Expected weights random effects by chance; Best forces random procs on; Worst forces them off."
              label="RNG mode help"
            />
          )}
          {onAssumptions && (
            <button type="button" className="link-btn replay-assumptions-link" onClick={onAssumptions}>
              Coverage &amp; assumptions
            </button>
          )}
          {!onAssumptions && assumptionsHref && (
            <a href={assumptionsHref} className="link-btn replay-assumptions-link">Coverage &amp; assumptions</a>
          )}
        </div>
      </header>

      {outcomeInfo && (
        <div
          className={`replay-outcome is-${outcomeInfo.tone}`}
          role="status"
          aria-live="polite"
          aria-label={`${outcomeInfo.modeTag}: ${outcomeInfo.title}, ${outcomeInfo.detail}${outcomeInfo.objective ? `, ${outcomeInfo.objective.text}` : ''}`}
        >
          <span className="replay-outcome-icon" aria-hidden="true">
            {outcomeInfo.status === 'cleared'
              ? <CheckCircle2 size={15} />
              : outcomeInfo.status === 'wiped' ? <Skull size={15} /> : <AlertTriangle size={15} />}
          </span>
          <span className="replay-outcome-main">
            <strong>{outcomeInfo.title}</strong>
            <span className="replay-outcome-detail"> · {outcomeInfo.detail}</span>
          </span>
          {outcomeInfo.objective && (
            <InfoTip
              plain
              content={outcomeInfo.objective.detail}
              label={`${outcomeInfo.objective.text} details`}
              triggerClassName={`replay-outcome-obj is-${outcomeInfo.objective.status}`}
            >
              {outcomeInfo.objective.text}
            </InfoTip>
          )}
          <span className="replay-outcome-mode">{outcomeInfo.modeTag}</span>
        </div>
      )}

      {truncated && (
        <div className="replay-trunc" role="alert" data-trace-limit={traceLimit}>
          <span className="replay-trunc-icon" aria-hidden="true"><AlertTriangle size={15} /></span>
          <span className="replay-trunc-text">
            <strong>{truncationMessage}</strong>
            <span>
              The stage only shows the partial snapshot captured before the cap; the outcome above reflects the full simulation.
            </span>
            {fullError && <em className="replay-trunc-error">{fullError}</em>}
          </span>
          {onLoadFullTrace && (
            <button
              type="button"
              className="btn btn-sm btn-gold replay-trunc-btn"
              onClick={triggerLoadFullTrace}
              disabled={fullLoading || !canLoadFullTrace}
              aria-busy={fullLoading}
            >
              {fullLoading ? <Loader2 size={13} className="replay-spin" aria-hidden="true" /> : null}
              {fullLoading ? 'Loading full log…' : canLoadFullTrace ? 'Load full log' : `Capped at ${SIM_TRACE_FULL_MAX_EVENTS.toLocaleString('en-US')}`}
            </button>
          )}
        </div>
      )}

      {!hasBeats ? (
        <div className="replay-empty" role="status">
          <span className="obs-well obs-well-lg" aria-hidden="true"><Info size={20} /></span>
          <div className="replay-empty-copy">
            <strong>{selected.trace ? 'No replay events recorded' : 'No replay trace in this run'}</strong>
            <p>
              {selected.trace
                ? 'The simulation finished without recording any events for this scenario.'
                : 'Replays need a full evaluation trace. Lightweight runs skip event capture.'}
            </p>
            {effectiveResult && (
              <p className="replay-empty-meta" id={hintId}>{replayModeLabel(activeRng)} mode · {effectiveResult.expected.totalDamage.toLocaleString('en-US')} expected damage</p>
            )}
          </div>
        </div>
      ) : (
        <>
          <ReplayStage
            plan={plan}
            beatIndex={safeIndex}
            playing={playing}
            totalTurns={outcomeInfo?.totalTurns}
            truncated={truncated}
          />
          <ReplayControls
            plan={plan}
            beatIndex={safeIndex}
            playing={playing}
            speed={speed}
            totalTurns={outcomeInfo?.totalTurns}
            truncated={truncated}
            onTogglePlay={togglePlay}
            onSeek={seekTo}
            onScrubStart={() => setPlaying(false)}
            onStepEvent={stepEvent}
            onStepTurn={stepTurn}
            onRestart={restart}
            onSpeedChange={changeSpeed}
          />
          <ReplayInsights plan={plan} />
          <footer className="replay-foot">
            <div className="replay-foot-now">
              <span className={`replay-kind-chip is-${currentBeat?.tone ?? 'neutral'}`}>{currentBeat?.kind ?? 'event'}</span>
              {currentBeat?.source && <span className="replay-source">Source: {currentBeat.source}</span>}
              {currentBeat?.note && !currentBeatIsCausal && <span className="replay-source">Note: <GlossaryText text={currentBeat.note} /></span>}
              {plan.approxCount > 0 && (
                <span className="replay-approx-summary">
                  <i aria-hidden="true" /> {plan.approxCount} approx
                  <span className="sr-only"> approximate modeling events</span>
                </span>
              )}
            </div>
            {showAssumptionBlock && effectiveResult && (
              <details className="replay-assumptions">
                <summary>
                  <Info size={13} aria-hidden="true" />
                  Assumptions &amp; coverage ({assumptions.length})
                </summary>
                <div className="replay-assumptions-body">
                  {cov && (
                    <div className="replay-cov-chips" aria-label="Modeled coverage clauses">
                      <span className="replay-cov-chip is-exact">Exact {cov.exact} · {pct(cov.exact, cov.total)}</span>
                      <span className="replay-cov-chip is-approx">Approx {cov.approx} · {pct(cov.approx, cov.total)}</span>
                      <span className="replay-cov-chip is-unmodeled">Unmodeled {cov.unmodeled} · {pct(cov.unmodeled, cov.total)}</span>
                    </div>
                  )}
                  {assumptions.length === 0 ? (
                    <p className="replay-assumptions-empty">No extra modeling assumptions were recorded for this run.</p>
                  ) : (
                    <ul className="replay-assumptions-list">
                      {assumptions.map((line, i) => <li key={i}>{line}</li>)}
                    </ul>
                  )}
                </div>
              </details>
            )}
          </footer>
        </>
      )}
    </section>
  );
}

export default ReplayPanel;

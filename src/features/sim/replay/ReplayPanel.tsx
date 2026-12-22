import {
  useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode,
} from 'react';
import { FlaskConical, Info } from 'lucide-react';
import type { SimResult, SimTrace } from '../../../lib/sim/types';
import {
  buildReplayPlan,
  findBeatIndexBySeq,
  loadReplaySpeed,
  normalizeReplaySpeed,
  replayModeDescription,
  replayModeLabel,
  replayTraceForMode,
  saveReplaySpeed,
  turnAtBeat,
  type ReplayPlan,
  type ReplayRngMode,
  type ReplaySpeed,
} from './plan';
import { ReplayStage } from './ReplayStage';
import { ReplayControls } from './ReplayControls';
import './replay.css';

/** Shared inputs for replay surfaces: trace-only or a full SimResult for RNG modes. */
export interface ReplaySource {
  /** Explicit trace (used when no `result` is supplied, or as fallback). */
  trace?: SimTrace | null;
  /** Full `evaluateBuild` result: supplies Expected/Best/Worst traces + assumptions/coverage. */
  result?: SimResult | null;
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
  /** Fired whenever the visible beat changes (for a host timeline cursor). */
  onEventChange?: (beatIndex: number, seq: number) => void;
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
  onEventChange,
}: ReplayPanelProps) {
  const hintId = useId();
  const rootRef = useRef<HTMLElement>(null);
  const [internalRng, setInternalRng] = useState<ReplayRngMode>('expected');
  const activeRng: ReplayRngMode = rngMode ?? internalRng;

  const selected = useMemo(() => {
    if (result) {
      const picked = replayTraceForMode(result, activeRng);
      return { trace: picked.trace ?? trace ?? null, metrics: picked.metrics };
    }
    return { trace: trace ?? null, metrics: null };
  }, [result, trace, activeRng]);

  const selectedTraceRef = useRef<SimTrace | null | undefined>(undefined);
  const initialSeqRef = useRef<number | null>(initialEventSeq);
  initialSeqRef.current = initialEventSeq;

  const [speed, setSpeed] = useState<ReplaySpeed>(() => normalizeReplaySpeed(initialSpeed ?? loadReplaySpeed()));
  const plan: ReplayPlan = useMemo(
    () => buildReplayPlan(selected.trace, { rngMode: activeRng, speed }),
    [selected.trace, activeRng, speed],
  );
  const total = plan.beats.length;
  const planRef = useRef(plan);
  planRef.current = plan;

  const [beatIndex, setBeatIndex] = useState(() => findBeatIndexBySeq(plan, initialEventSeq));
  const [playing, setPlaying] = useState(() => Boolean(autoPlay && plan.beats.length > 0));
  const lastInitialRef = useRef<number | null>(initialEventSeq);

  // New trace (RNG switch / different run): pause and re-seek to the requested beat.
  useEffect(() => {
    if (selectedTraceRef.current === selected.trace) return;
    selectedTraceRef.current = selected.trace;
    setPlaying(false);
    setBeatIndex(findBeatIndexBySeq(planRef.current, initialSeqRef.current));
  }, [selected.trace]);

  // Plan size changed (speed changes keep the current beat; trace changes handled above).
  useEffect(() => {
    setBeatIndex((cur) => Math.max(0, Math.min(Math.max(0, total - 1), cur)));
  }, [total]);

  // Host-driven seek request (e.g. clicking an event on the Numbers timeline).
  useEffect(() => {
    if (initialEventSeq == null) return;
    if (lastInitialRef.current === initialEventSeq) return;
    lastInitialRef.current = initialEventSeq;
    const nextTrace = selectedTraceRef.current;
    if (nextTrace === undefined) selectedTraceRef.current = selected.trace;
    setPlaying(false);
    setBeatIndex(findBeatIndexBySeq(planRef.current, initialEventSeq));
  }, [initialEventSeq, selected.trace]);

  // Playback timer — one beat per its deterministic duration (already scaled by speed).
  useEffect(() => {
    if (!playing) return undefined;
    const beats = plan.beats;
    if (beats.length <= 1 || beatIndex >= beats.length - 1) {
      setPlaying(false);
      return undefined;
    }
    const ms = Math.max(40, beats[beatIndex]?.durationMs ?? 400);
    const timer = window.setTimeout(() => {
      setBeatIndex((cur) => (cur < beats.length - 1 ? cur + 1 : cur));
    }, ms);
    return () => window.clearTimeout(timer);
  }, [playing, beatIndex, plan]);

  const onEventChangeRef = useRef(onEventChange);
  onEventChangeRef.current = onEventChange;
  useEffect(() => {
    const beat = plan.beats[Math.max(0, Math.min(total - 1, beatIndex))];
    if (beat) onEventChangeRef.current?.(beatIndex, beat.seq);
  }, [beatIndex, plan, total]);

  // Focus the panel when opened at a requested event so keyboard shortcuts work immediately.
  useEffect(() => {
    if (initialSeqRef.current != null) rootRef.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const safeIndex = total > 0 ? Math.max(0, Math.min(total - 1, beatIndex)) : 0;
  const currentBeat = plan.beats[safeIndex] ?? null;

  const seekTo = useCallback((index: number) => {
    setPlaying(false);
    setBeatIndex(() => {
      const size = planRef.current.beats.length;
      if (size <= 0) return 0;
      return Math.max(0, Math.min(size - 1, index));
    });
  }, []);

  const stepEvent = useCallback((delta: -1 | 1) => {
    setPlaying(false);
    setBeatIndex((cur) => {
      const size = planRef.current.beats.length;
      if (size <= 0) return 0;
      return Math.max(0, Math.min(size - 1, cur + delta));
    });
  }, []);

  const stepTurn = useCallback((delta: -1 | 1) => {
    setPlaying(false);
    setBeatIndex((cur) => {
      const p = planRef.current;
      const size = p.beats.length;
      if (size <= 0) return 0;
      const idx = Math.max(0, Math.min(size - 1, cur));
      const currentTurn = turnAtBeat(p, idx);
      const turnIdx = p.turns.findIndex((t) => t.turn === currentTurn);
      if (turnIdx < 0) return idx;
      if (delta < 0) {
        const group = p.turns[turnIdx]!;
        if (idx > group.firstBeatIndex) return group.firstBeatIndex;
        const prevGroup = p.turns[turnIdx - 1];
        return prevGroup ? prevGroup.firstBeatIndex : group.firstBeatIndex;
      }
      const nextGroup = p.turns[turnIdx + 1];
      return nextGroup ? nextGroup.firstBeatIndex : idx;
    });
  }, []);

  const restart = useCallback(() => {
    setPlaying(false);
    setBeatIndex(0);
  }, []);

  const togglePlay = () => {
    if (total <= 0) return;
    if (playing) {
      setPlaying(false);
      return;
    }
    if (safeIndex >= total - 1) setBeatIndex(0);
    setPlaying(true);
  };

  const changeRng = (mode: ReplayRngMode) => {
    if (mode === activeRng) return;
    if (rngMode == null) setInternalRng(mode);
    onRngModeChange?.(mode);
  };

  const changeSpeed = (next: ReplaySpeed) => {
    setSpeed(next);
    saveReplaySpeed(next);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    const target = e.target as HTMLElement | null;
    const tag = target?.tagName?.toLowerCase() ?? '';
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) return;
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
        if (buttonLike) return;
        e.preventDefault();
        togglePlay();
        break;
      default:
        break;
    }
  };

  const showRng = showRngSwitch ?? Boolean(result);
  const showAssumptionBlock = showAssumptions ?? Boolean(result);
  const cov = coverageCounts(result);
  const heading = title === undefined ? 'Battle replay' : title;
  const regionLabel = typeof heading === 'string' && heading ? `${heading} — simulated sequence` : 'Simulated battle replay';
  const hasBeats = total > 0;
  const assumptions = result?.assumptions ?? [];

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
            <span className="replay-sim-badge" title="Deterministic output from the combat simulator.">
              <FlaskConical size={11} aria-hidden="true" />
              Simulated
            </span>
            {result && (
              <span className="replay-mode-line">{replayModeDescription(activeRng)}</span>
            )}
            {subtitle && <span className="replay-subtitle">{subtitle}</span>}
          </div>
        </div>
        <div className="replay-head-actions">
          {result && showRng && (
            <div className="replay-rng-switch" role="group" aria-label="RNG mode">
              {RNG_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className={`replay-rng-btn${activeRng === m.id ? ' is-active' : ''}`}
                  aria-pressed={activeRng === m.id}
                  onClick={() => changeRng(m.id)}
                  title={replayModeDescription(m.id)}
                >
                  {m.label}
                </button>
              ))}
            </div>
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

      {!hasBeats ? (
        <div className="replay-empty" role="status">
          <span className="obs-well obs-well-lg" aria-hidden="true"><Info size={20} /></span>
          <div className="replay-empty-copy">
            <strong>{selected.trace ? 'No replay events recorded' : 'No replay trace in this run'}</strong>
            <p>
              {selected.trace
                ? 'The simulation finished without recording any events for this scenario.'
                : 'Replays need a full evaluation trace. Lightweight optimizer/Compare runs skip event capture; the events appear here once a full trace or result is supplied.'}
            </p>
            {result && (
              <p className="replay-empty-meta" id={hintId}>{replayModeLabel(activeRng)} mode · {result.expected.totalDamage.toLocaleString('en-US')} expected damage</p>
            )}
          </div>
        </div>
      ) : (
        <>
          <ReplayStage
            plan={plan}
            beatIndex={safeIndex}
            playing={playing}
            onPlayToggle={togglePlay}
          />
          <ReplayControls
            plan={plan}
            beatIndex={safeIndex}
            playing={playing}
            speed={speed}
            onTogglePlay={togglePlay}
            onSeek={seekTo}
            onScrubStart={() => setPlaying(false)}
            onStepEvent={stepEvent}
            onStepTurn={stepTurn}
            onRestart={restart}
            onSpeedChange={changeSpeed}
          />
          <footer className="replay-foot">
            <div className="replay-foot-now">
              <span className={`replay-kind-chip is-${currentBeat?.tone ?? 'neutral'}`}>{currentBeat?.kind ?? 'event'}</span>
              {currentBeat?.source && <span className="replay-source">Source: {currentBeat.source}</span>}
              {currentBeat?.note && <span className="replay-source">Note: {currentBeat.note}</span>}
              {plan.approxCount > 0 && (
                <span className="replay-approx-summary" title="Approximate modeling">
                  <i aria-hidden="true" /> {plan.approxCount} approximate event{plan.approxCount === 1 ? '' : 's'}
                </span>
              )}
              {plan.truncated && <span className="replay-approx-summary">Trace truncated at the event cap.</span>}
            </div>
            {showAssumptionBlock && result && (
              <details className="replay-assumptions">
                <summary>
                  <Info size={13} aria-hidden="true" />
                  Assumptions &amp; modeled coverage ({assumptions.length})
                </summary>
                <div className="replay-assumptions-body">
                  {cov && (
                    <div className="replay-cov-chips" aria-label="Modeled coverage clauses">
                      <span className="replay-cov-chip is-exact">Exact {cov.exact} · {pct(cov.exact, cov.total)}</span>
                      <span className="replay-cov-chip is-approx">Approx {cov.approx} · {pct(cov.approx, cov.total)}</span>
                      <span className="replay-cov-chip is-unmodeled">Unmodeled {cov.unmodeled} · {pct(cov.unmodeled, cov.total)}</span>
                      <span className="replay-cov-note">Coverage is diagnostic only; it does not change damage or outcomes.</span>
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

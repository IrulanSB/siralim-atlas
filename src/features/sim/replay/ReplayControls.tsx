import { useEffect, useRef } from 'react';
import {
  ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Pause, Play, RotateCcw,
} from 'lucide-react';
import {
  REPLAY_SPEEDS, type ReplayBeat, type ReplayPlan, type ReplaySpeed,
} from './plan';
import './replay.css';

export interface ReplayControlsProps {
  plan: ReplayPlan;
  beatIndex: number;
  playing: boolean;
  speed: ReplaySpeed;
  /** True run length in turns (engine outcome); defaults to the trace's last turn. */
  totalTurns?: number;
  /** True when the trace hit its event cap. */
  truncated?: boolean;
  onTogglePlay: () => void;
  onSeek: (index: number) => void;
  onStepEvent: (delta: -1 | 1) => void;
  onStepTurn: (delta: -1 | 1) => void;
  onRestart: () => void;
  onSpeedChange: (speed: ReplaySpeed) => void;
  /** Called once when a pointer scrub starts (host may pause playback). */
  onScrubStart?: () => void;
  /** Optional event-kind filter: hidden beats keep their slot but fade out in the scrub strip. */
  isBeatVisible?: (beat: ReplayBeat, index: number) => boolean;
  /** Optional key-event seqs highlighted in the scrub strip. */
  keyBeatSeqs?: ReadonlySet<number>;
}

function speedLabel(speed: ReplaySpeed): string {
  return `${speed}×`;
}

function toneClass(tone: string): string {
  switch (tone) {
    case 'damage': return 'is-damage';
    case 'heal': return 'is-heal';
    case 'barrier': return 'is-barrier';
    case 'status': return 'is-status';
    case 'crit': return 'is-crit';
    case 'dodge': return 'is-dodge';
    case 'death': return 'is-death';
    case 'revive': return 'is-revive';
    case 'summon': return 'is-summon';
    case 'turn': return 'is-turn';
    default: return 'is-neutral';
  }
}

export function ReplayControls({
  plan, beatIndex, playing, speed, totalTurns, truncated = false,
  onTogglePlay, onSeek, onStepEvent, onStepTurn, onRestart, onSpeedChange, onScrubStart,
  isBeatVisible, keyBeatSeqs,
}: ReplayControlsProps) {
  const n = plan.beats.length;
  const safeIndex = Math.max(0, Math.min(Math.max(0, n - 1), beatIndex));
  const beat = plan.beats[safeIndex] ?? null;
  const turnsTotal = Math.max(beat?.turn ?? 1, totalTurns ?? plan.maxTurn ?? 1);
  const scrollRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);

  const dense = n > 400;
  const cellPx = n <= 48 ? 16 : n <= 160 ? 10 : n <= 400 ? 7 : 6;
  const minTrackPx = Math.round(n * cellPx);
  const turnIdx = plan.turns.findIndex((t) => safeIndex >= t.firstBeatIndex && safeIndex <= t.lastBeatIndex);
  const atStart = safeIndex <= 0;
  const atEnd = n === 0 || safeIndex >= n - 1;
  const singleTurn = plan.turns.length <= 1;
  const prevTurnDisabled = singleTurn || turnIdx <= 0;
  const nextTurnDisabled = singleTurn || turnIdx < 0 || turnIdx >= plan.turns.length - 1;
  const smallTurnLabel = 'Single-turn run — step events with left/right arrows';
  const prevTurnAria = singleTurn ? smallTurnLabel : 'Previous turn';
  const nextTurnAria = singleTurn ? smallTurnLabel : 'Next turn';

  // Keep the active beat inside the horizontally scrolled strip while playing.
  useEffect(() => {
    const scroller = scrollRef.current;
    const track = trackRef.current;
    if (!scroller || !track || !n) return;
    const rowWidth = track.clientWidth;
    if (rowWidth <= 0) return;
    const x = ((safeIndex + 0.5) / n) * rowWidth;
    const pad = Math.min(120, scroller.clientWidth * 0.25);
    if (x < scroller.scrollLeft + pad) {
      scroller.scrollLeft = Math.max(0, x - pad);
    } else if (x > scroller.scrollLeft + scroller.clientWidth - pad) {
      scroller.scrollLeft = Math.min(scroller.scrollWidth - scroller.clientWidth, x - scroller.clientWidth + pad);
    }
  }, [safeIndex, n]);

  const seekFromPointer = (clientX: number) => {
    const track = trackRef.current;
    if (!track || !n) return;
    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(0.999999, (clientX - rect.left) / rect.width));
    onSeek(Math.floor(ratio * n));
  };

  return (
    <div className="replay-controls">
      <div className="replay-transport" role="group" aria-label="Replay controls">
        <div className="replay-transport-main">
          <button type="button" className="replay-ctl-btn" onClick={onRestart} disabled={atStart && !playing} aria-label="Restart replay (Home)">
            <RotateCcw size={15} aria-hidden="true" />
          </button>
          <button type="button" className="replay-ctl-btn" onClick={() => onStepTurn(-1)} disabled={prevTurnDisabled} aria-label={prevTurnAria}>
            <ChevronsLeft size={16} aria-hidden="true" />
          </button>
          <button type="button" className="replay-ctl-btn" onClick={() => onStepEvent(-1)} disabled={atStart} aria-label="Previous event (Left arrow)">
            <ChevronLeft size={17} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={`replay-ctl-play${playing ? ' is-playing' : ''}`}
            onClick={onTogglePlay}
            disabled={n === 0}
            aria-label={playing ? 'Pause replay (Space)' : 'Play replay (Space)'}
          >
            {playing ? <Pause size={17} aria-hidden="true" fill="currentColor" /> : <Play size={17} aria-hidden="true" fill="currentColor" />}
            <span>{playing ? 'Pause' : 'Play'}</span>
          </button>
          <button type="button" className="replay-ctl-btn" onClick={() => onStepEvent(1)} disabled={atEnd} aria-label="Next event (Right arrow)">
            <ChevronRight size={17} aria-hidden="true" />
          </button>
          <button type="button" className="replay-ctl-btn" onClick={() => onStepTurn(1)} disabled={nextTurnDisabled} aria-label={nextTurnAria}>
            <ChevronsRight size={16} aria-hidden="true" />
          </button>
        </div>
        <div className="replay-speed" role="group" aria-label="Replay speed">
          {REPLAY_SPEEDS.map((s) => (
            <button
              key={s}
              type="button"
              className={`replay-speed-btn${speed === s ? ' is-active' : ''}`}
              aria-pressed={speed === s}
              aria-label={`Replay speed ${speedLabel(s)}`}
              onClick={() => onSpeedChange(s)}
            >
              {speedLabel(s)}
            </button>
          ))}
        </div>
      </div>

      <div className={`replay-timeline${dense ? ' is-dense' : ''}${singleTurn ? ' is-single-turn' : ''}${truncated ? ' is-truncated' : ''}`}>
        <div className="replay-tl-head">
          <span className="replay-tl-pos">
            {beat ? (
              <>
                Turn <strong>{beat.turn}</strong> of {turnsTotal} · Event <strong>{safeIndex + 1}</strong> / {n}
                {beat.enemyPhase && <span className="replay-tl-enemy-tag">Enemy turn</span>}
                {truncated && <span className="replay-tl-partial">Partial trace</span>}
              </>
            ) : 'No events'}
          </span>
          {singleTurn && (
            <span className="replay-tl-hint replay-tl-single-turn">
              All {n} event{n === 1 ? '' : 's'} occurred in Turn 1 · ← / → steps events.
            </span>
          )}
          <span className={`replay-tl-hint${singleTurn ? ' is-secondary' : ''}`}>
            Drag to scrub · ←/→ events · ↑/↓ turns
          </span>
        </div>
        <div className="replay-tl-scroll" ref={scrollRef}>
          <div className="replay-tl-inner" style={{ minWidth: minTrackPx > 0 ? `${minTrackPx}px` : undefined }}>
            <div className="replay-tl-bands" aria-hidden="true">
              {plan.turns.map((t) => {
                const count = t.beatIndices.length;
                return (
                  <span
                    key={`band-${t.turn}-${t.firstBeatIndex}`}
                    className="replay-tl-band"
                    style={{
                      left: `${(t.firstBeatIndex / Math.max(1, n)) * 100}%`,
                      width: `${(count / Math.max(1, n)) * 100}%`,
                    }}
                    onClick={() => onSeek(t.firstBeatIndex)}
                    aria-label={`Turn ${t.turn} — ${count} event${count === 1 ? '' : 's'}`}
                  >
                    <span>T{t.turn}</span>
                  </span>
                );
              })}
            </div>
            <div
              className="replay-tl-dots"
              ref={trackRef}
              role="slider"
              tabIndex={0}
              aria-label="Replay timeline"
              aria-valuemin={1}
              aria-valuemax={Math.max(1, n)}
              aria-valuenow={n ? safeIndex + 1 : 1}
              aria-valuetext={beat ? `Turn ${beat.turn}, event ${safeIndex + 1} of ${n}: ${beat.label}` : 'No events'}
              onPointerDown={(e) => {
                if (e.button !== 0 || e.pointerType === 'touch') return;
                draggingRef.current = true;
                onScrubStart?.();
                try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
                seekFromPointer(e.clientX);
              }}
              onPointerMove={(e) => {
                if (!draggingRef.current) return;
                seekFromPointer(e.clientX);
              }}
              onPointerUp={(e) => {
                if (!draggingRef.current) return;
                draggingRef.current = false;
                try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
              }}
              onPointerCancel={() => { draggingRef.current = false; }}
              onClick={(e) => seekFromPointer(e.clientX)}
            >
              {plan.beats.map((b, i) => (
                <span
                  key={`dot-${b.seq}`}
                  className={`replay-dot ${toneClass(b.tone)}${i === safeIndex ? ' is-current' : ''}${b.approx ? ' is-approx' : ''}${b.enemyPhase ? ' is-enemy' : ''}${b.enemyTurnStart ? ' is-enemy-start' : ''}${isBeatVisible && !isBeatVisible(b, i) ? ' is-filtered' : ''}${keyBeatSeqs?.has(b.seq) ? ' is-key' : ''}`.trim()}
                  style={{ left: `${((i + 0.5) / Math.max(1, n)) * 100}%` }}
                  aria-hidden="true"
                />
              ))}
              {plan.beats.map((b, i) => (b.enemyTurnStart ? (
                <span
                  key={`enemy-mark-${b.seq}`}
                  className="replay-tl-enemy-mark"
                  style={{ left: `${((i + 0.5) / Math.max(1, n)) * 100}%` }}
                  aria-hidden="true"
                />
              ) : null))}
            </div>
          </div>
        </div>
        <div className="replay-tl-legend" aria-label="Timeline legend">
          <span><i className="replay-dot is-damage" aria-hidden="true" /> Damage</span>
          <span><i className="replay-dot is-heal" aria-hidden="true" /> Heal</span>
          <span><i className="replay-dot is-status" aria-hidden="true" /> Status</span>
          <span><i className="replay-dot is-neutral is-approx" aria-hidden="true" /> Approx</span>
          <span><i className="replay-tl-enemy-mark is-legend" aria-hidden="true" /> Enemy turn</span>
          <span><i className="replay-dot is-key-legend" aria-hidden="true" /> Key event</span>
        </div>
      </div>
    </div>
  );
}

export default ReplayControls;

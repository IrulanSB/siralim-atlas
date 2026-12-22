import { useEffect, useRef } from 'react';
import {
  ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Pause, Play, RotateCcw,
} from 'lucide-react';
import {
  REPLAY_SPEEDS, type ReplayPlan, type ReplaySpeed,
} from './plan';
import './replay.css';

export interface ReplayControlsProps {
  plan: ReplayPlan;
  beatIndex: number;
  playing: boolean;
  speed: ReplaySpeed;
  onTogglePlay: () => void;
  onSeek: (index: number) => void;
  onStepEvent: (delta: -1 | 1) => void;
  onStepTurn: (delta: -1 | 1) => void;
  onRestart: () => void;
  onSpeedChange: (speed: ReplaySpeed) => void;
  /** Called once when a pointer scrub starts (host may pause playback). */
  onScrubStart?: () => void;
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
  plan, beatIndex, playing, speed,
  onTogglePlay, onSeek, onStepEvent, onStepTurn, onRestart, onSpeedChange, onScrubStart,
}: ReplayControlsProps) {
  const n = plan.beats.length;
  const safeIndex = Math.max(0, Math.min(Math.max(0, n - 1), beatIndex));
  const beat = plan.beats[safeIndex] ?? null;
  const scrollRef = useRef<HTMLDivElement>(null);
  const dotsRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);

  const dense = n > 400;
  const cellPx = n <= 48 ? 16 : n <= 160 ? 10 : n <= 400 ? 7 : 6;
  const minTrackPx = Math.round(n * cellPx);
  const turnIdx = plan.turns.findIndex((t) => safeIndex >= t.firstBeatIndex && safeIndex <= t.lastBeatIndex);
  const atStart = safeIndex <= 0;
  const atEnd = n === 0 || safeIndex >= n - 1;
  const prevTurnDisabled = turnIdx <= 0;
  const nextTurnDisabled = turnIdx < 0 || turnIdx >= plan.turns.length - 1;

  // Keep the active dot inside the horizontally scrolled strip while playing.
  useEffect(() => {
    const scroller = scrollRef.current;
    const dots = dotsRef.current;
    if (!scroller || !dots || !n) return;
    const rowWidth = dots.clientWidth;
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
    const dots = dotsRef.current;
    if (!dots || !n) return;
    const rect = dots.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(0.999999, (clientX - rect.left) / rect.width));
    onSeek(Math.floor(ratio * n));
  };

  return (
    <div className="replay-controls">
      <div className="replay-transport" role="group" aria-label="Replay controls">
        <div className="replay-transport-main">
          <button type="button" className="replay-ctl-btn" onClick={onRestart} disabled={atStart && !playing} aria-label="Restart replay" title="Restart (Home)">
            <RotateCcw size={15} aria-hidden="true" />
          </button>
          <button type="button" className="replay-ctl-btn" onClick={() => onStepTurn(-1)} disabled={prevTurnDisabled} aria-label="Previous turn" title="Previous turn (↑)">
            <ChevronsLeft size={16} aria-hidden="true" />
          </button>
          <button type="button" className="replay-ctl-btn" onClick={() => onStepEvent(-1)} disabled={atStart} aria-label="Previous event" title="Previous event (←)">
            <ChevronLeft size={17} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={`replay-ctl-play${playing ? ' is-playing' : ''}`}
            onClick={onTogglePlay}
            disabled={n === 0}
            aria-label={playing ? 'Pause replay' : 'Play replay'}
            title={playing ? 'Pause (Space)' : 'Play (Space)'}
          >
            {playing ? <Pause size={17} aria-hidden="true" fill="currentColor" /> : <Play size={17} aria-hidden="true" fill="currentColor" />}
            <span>{playing ? 'Pause' : 'Play'}</span>
          </button>
          <button type="button" className="replay-ctl-btn" onClick={() => onStepEvent(1)} disabled={atEnd} aria-label="Next event" title="Next event (→)">
            <ChevronRight size={17} aria-hidden="true" />
          </button>
          <button type="button" className="replay-ctl-btn" onClick={() => onStepTurn(1)} disabled={nextTurnDisabled} aria-label="Next turn" title="Next turn (↓)">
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
              onClick={() => onSpeedChange(s)}
              title={`Replay speed ${speedLabel(s)}`}
            >
              {speedLabel(s)}
            </button>
          ))}
        </div>
      </div>

      <div className={`replay-timeline${dense ? ' is-dense' : ''}`}>
        <div className="replay-tl-head">
          <span className="replay-tl-pos">
            {beat ? <>Turn <strong>{beat.turn}</strong> · Event <strong>{safeIndex + 1}</strong> / {n}</> : 'No events'}
          </span>
          <span className="replay-tl-hint">Drag or click to scrub · Arrow keys step events (←/→) and turns (↑/↓) · Home restarts</span>
        </div>
        <div className="replay-tl-scroll" ref={scrollRef}>
          <div className="replay-tl-inner" style={{ minWidth: minTrackPx > 0 ? `${minTrackPx}px` : undefined }}>
            <div className="replay-tl-bands" aria-label="Turns">
              {plan.turns.map((t) => {
                const count = t.beatIndices.length;
                return (
                  <button
                    key={`band-${t.turn}-${t.firstBeatIndex}`}
                    type="button"
                    className="replay-tl-band"
                    style={{
                      left: `${(t.firstBeatIndex / Math.max(1, n)) * 100}%`,
                      width: `${(count / Math.max(1, n)) * 100}%`,
                    }}
                    onClick={() => onSeek(t.firstBeatIndex)}
                    title={`Turn ${t.turn} — ${count} event${count === 1 ? '' : 's'}`}
                    aria-label={`Jump to turn ${t.turn}, ${count} event${count === 1 ? '' : 's'}`}
                  >
                    <span>T{t.turn}</span>
                  </button>
                );
              })}
            </div>
            <div
              className="replay-tl-dots"
              ref={dotsRef}
              role="group"
              aria-label="Replay timeline events"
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
            >
              {plan.beats.map((b, i) => (
                <button
                  key={`dot-${b.seq}`}
                  type="button"
                  className={`replay-dot ${toneClass(b.tone)}${i === safeIndex ? ' is-current' : ''}${b.approx ? ' is-approx' : ''}`}
                  style={{ left: `${((i + 0.5) / Math.max(1, n)) * 100}%` }}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSeek(i);
                  }}
                  aria-label={`Event ${i + 1}, turn ${b.turn}: ${b.label}${b.approx ? ' (approximate modeling)' : ''}`}
                  aria-current={i === safeIndex ? 'step' : undefined}
                  title={`Turn ${b.turn} · Event ${i + 1}: ${b.label}${b.approx ? ' · Approximate modeling' : ''}`}
                />
              ))}
            </div>
          </div>
        </div>
        <div className="replay-tl-legend" aria-label="Timeline legend">
          <span><i className="replay-dot is-damage" aria-hidden="true" /> Damage</span>
          <span><i className="replay-dot is-heal" aria-hidden="true" /> Heal</span>
          <span><i className="replay-dot is-barrier" aria-hidden="true" /> Barrier</span>
          <span><i className="replay-dot is-status" aria-hidden="true" /> Status</span>
          <span><i className="replay-dot is-neutral is-approx" aria-hidden="true" /> Approx modeling</span>
        </div>
      </div>
    </div>
  );
}

export default ReplayControls;

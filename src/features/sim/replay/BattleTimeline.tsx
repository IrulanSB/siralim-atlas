import { useMemo } from 'react';
import { HeartPulse, Skull } from 'lucide-react';
import { GameIcon } from '../../../components/GameIcon';
import { klassClass } from '../../../components/obsidian';
import type { ReplayBeat, ReplayBeatTone, ReplayLane, ReplayLaneMarker, ReplayPlan } from './plan';
import './replay.css';

export interface BattleTimelineProps {
  plan: ReplayPlan;
  /** Highlighted beat (e.g. the beat currently shown in the Replay tab). */
  currentBeatIndex?: number | null;
  onSelectBeat?: (beatIndex: number, beat: ReplayBeat) => void;
  onSelectTurn?: (turn: number, firstBeatIndex: number) => void;
  showLegend?: boolean;
  compact?: boolean;
  className?: string;
  /** Optional event-kind filter: hidden beats fade in the event row and hide their lane markers. */
  isBeatVisible?: (beat: ReplayBeat, index: number) => boolean;
  /** Optional key-event seqs highlighted in the event row. */
  keyBeatSeqs?: ReadonlySet<number>;
}

const STATUS_ICON_LIMIT = 220;

function toneSlug(tone: ReplayBeatTone): string {
  switch (tone) {
    case 'damage': return 'damage';
    case 'heal': return 'heal';
    case 'barrier': return 'barrier';
    case 'status': return 'status';
    case 'crit': return 'crit';
    case 'dodge': return 'dodge';
    case 'death': return 'death';
    case 'revive': return 'revive';
    case 'summon': return 'summon';
    case 'turn': return 'turn';
    default: return 'neutral';
  }
}

function markerSlug(marker: ReplayLaneMarker): string {
  switch (marker.kind) {
    case 'status': return 'status';
    case 'tick': return marker.tone === 'heal' ? 'heal' : 'damage';
    case 'expire': return 'neutral';
    case 'damage': return 'damage';
    case 'heal': return 'heal';
    case 'barrier': return 'barrier';
    case 'death': return 'death';
    case 'revive': return 'revive';
    case 'dodge': return 'dodge';
    case 'crit': return 'crit';
    case 'summon': return 'summon';
    case 'turn': return 'turn';
    case 'proc': return 'neutral';
    case 'action': return marker.tone === 'neutral' ? 'action' : toneSlug(marker.tone);
    default: return toneSlug(marker.tone);
  }
}

function hpPath(lane: ReplayLane, beatCount: number): { line: string; area: string } {
  const n = Math.max(1, beatCount);
  const pts = lane.hpPoints.length > 0
    ? lane.hpPoints
    : [{ beatIndex: -1, seq: -1, turn: 0, hp: lane.combatant.startHp, pct: 0 }];
  const yOf = (pct: number) => 92 - (Math.max(0, Math.min(100, pct)) / 100) * 84;
  const coords: [number, number][] = [];
  for (const p of pts) {
    const x = ((p.beatIndex + 1) / n) * 1000;
    coords.push([Math.max(0, Math.min(1000, x)), yOf(p.pct)]);
  }
  const last = coords[coords.length - 1]!;
  if (last[0] < 1000) coords.push([1000, last[1]]);
  const line = coords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const area = `0,100 ${line} 1000,100`;
  return { line, area };
}

function laneTitle(lane: ReplayLane): string {
  const c = lane.combatant;
  const bits = [c.name];
  if (c.klass) bits.push(c.klass);
  bits.push(`HP ${Math.round(lane.finalPct)}%`);
  if (lane.damaged > 0) bits.push(`${Math.round(lane.damaged).toLocaleString('en-US')} damage taken`);
  if (lane.healed > 0) bits.push(`${Math.round(lane.healed).toLocaleString('en-US')} healed`);
  return bits.join(' · ');
}

/**
 * Visual battle timeline shared by Numbers: combatant lanes (allies + enemies) with
 * HP curves, action pips, damage/heal markers, status icons, death/revive markers,
 * turn bands 1..N and clickable event dots that seek the replay.
 */
export function BattleTimeline({
  plan, currentBeatIndex = null, onSelectBeat, onSelectTurn, showLegend = true, compact = false, className = '',
  isBeatVisible, keyBeatSeqs,
}: BattleTimelineProps) {
  const n = plan.beats.length;
  const beatCount = Math.max(1, n);
  const allyLanes = useMemo(() => plan.lanes.filter((l) => l.combatant.side === 'ally'), [plan.lanes]);
  const enemyLanes = useMemo(() => plan.lanes.filter((l) => l.combatant.side === 'enemy'), [plan.lanes]);
  const iconStatuses = n <= STATUS_ICON_LIMIT;
  const dense = n > 400;
  const cellPx = n <= 48 ? 16 : n <= 160 ? 10 : n <= 400 ? 7 : 6;
  const minTrackPx = Math.round(n * cellPx);
  const cursorPct = currentBeatIndex != null && currentBeatIndex >= 0 && currentBeatIndex < n
    ? ((currentBeatIndex + 0.5) / beatCount) * 100
    : null;

  if (n === 0 || plan.lanes.length === 0) {
    return (
      <div className={`numbers-tl is-empty ${compact ? 'is-compact' : ''} ${className}`.trim()}>
        <p className="numbers-tl-empty">
          {plan.hasTrace
            ? 'No trace events were recorded for this run — the encounter ended before any actions resolved.'
            : 'No replay trace is available for this run. Full Numbers evaluations capture events; lightweight runs do not.'}
        </p>
      </div>
    );
  }

  const renderLane = (lane: ReplayLane) => {
    const path = hpPath(lane, n);
    return (
      <div
        key={lane.key}
        className={`numbers-tl-lane is-${lane.combatant.side} ${klassClass(lane.combatant.klass)}`.trim()}
        data-lane={lane.combatant.name}
      >
        <div className="numbers-tl-label">
          <span className="numbers-tl-side-dot" aria-hidden="true" />
          <span className="numbers-tl-name">{lane.combatant.name}</span>
          <span className="sr-only">{laneTitle(lane)}</span>
        </div>
        <div
          className="numbers-tl-track"
          style={{ minWidth: minTrackPx > 0 ? `${minTrackPx}px` : undefined }}
          onClick={onSelectBeat ? (e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            if (rect.width <= 0) return;
            const ratio = (e.clientX - rect.left) / rect.width;
            const idx = Math.max(0, Math.min(n - 1, Math.floor(ratio * n)));
            onSelectBeat(idx, plan.beats[idx]!);
          } : undefined}
        >
          <svg className="numbers-tl-hp" viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
            <polygon className="numbers-tl-hp-area" points={path.area} />
            <polyline className="numbers-tl-hp-line" points={path.line} />
          </svg>
          {lane.markers.map((m, mi) => {
            if (isBeatVisible && m.beatIndex >= 0 && plan.beats[m.beatIndex] && !isBeatVisible(plan.beats[m.beatIndex]!, m.beatIndex)) return null;
            const left = `${((m.beatIndex + 0.5) / beatCount) * 100}%`;
            const slug = markerSlug(m);
            if (m.kind === 'status' && m.statusId && iconStatuses) {
              return (
                <span
                  key={`${m.beatIndex}-${mi}`}
                  className="numbers-tl-mark is-status is-icon"
                  style={{ left }}
                  aria-hidden="true"
                >
                  <GameIcon kind="status" id={m.statusId} size={11} animate="idle" />
                </span>
              );
            }
            if (m.kind === 'death') {
              return (
                <span key={`${m.beatIndex}-${mi}`} className="numbers-tl-mark is-death is-icon" style={{ left }} aria-hidden="true">
                  <Skull size={10} />
                </span>
              );
            }
            if (m.kind === 'revive') {
              return (
                <span key={`${m.beatIndex}-${mi}`} className="numbers-tl-mark is-revive is-icon" style={{ left }} aria-hidden="true">
                  <HeartPulse size={10} />
                </span>
              );
            }
            return (
              <span
                key={`${m.beatIndex}-${mi}`}
                className={`numbers-tl-mark is-${slug}${m.kind === 'action' ? ' is-action' : ''}${m.approx ? ' is-approx' : ''}`}
                style={{ left }}
                aria-hidden="true"
              />
            );
          })}
          {cursorPct != null && <span className="numbers-tl-cursor" style={{ left: `${cursorPct}%` }} aria-hidden="true" />}
        </div>
      </div>
    );
  };

  return (
    <div className={`numbers-tl${compact ? ' is-compact' : ''}${dense ? ' is-dense' : ''} ${className}`.trim()} data-events={n} data-turns={plan.maxTurn}>
      {showLegend && (
        <div className="numbers-tl-legend" aria-label="Timeline legend">
          <span className="numbers-tl-leg"><i className="numbers-tl-dot is-damage" aria-hidden="true" /> Damage</span>
          <span className="numbers-tl-leg"><i className="numbers-tl-dot is-heal" aria-hidden="true" /> Heal</span>
          <span className="numbers-tl-leg"><i className="numbers-tl-dot is-barrier" aria-hidden="true" /> Barrier</span>
          <span className="numbers-tl-leg"><i className="numbers-tl-dot is-status" aria-hidden="true" /> Status</span>
          <span className="numbers-tl-leg"><i className="numbers-tl-dot is-crit" aria-hidden="true" /> Crit</span>
          <span className="numbers-tl-leg"><i className="numbers-tl-dot is-turn" aria-hidden="true" /> Turn</span>
          <span className="numbers-tl-leg"><i className="numbers-tl-dot is-neutral is-approx" aria-hidden="true" /> Approx modeling</span>
        </div>
      )}
      <div className="numbers-tl-scroll">
        <div className="numbers-tl-inner">
          <div className="numbers-tl-row numbers-tl-turnsrow" aria-hidden="false">
            <div className="numbers-tl-label numbers-tl-label-head">Turn</div>
            <div className="numbers-tl-track numbers-tl-turn-track" style={{ minWidth: minTrackPx > 0 ? `${minTrackPx}px` : undefined }}>
              {plan.turns.map((t) => {
                const left = (t.firstBeatIndex / beatCount) * 100;
                const width = (t.beatIndices.length / beatCount) * 100;
                const count = t.beatIndices.length;
                return (
                  <span
                    key={`turn-${t.turn}-${t.firstBeatIndex}`}
                    className={`numbers-tl-turnband${count <= 1 ? ' is-narrow' : ''}${onSelectTurn ? ' is-clickable' : ''}`}
                    style={{ left: `${left}%`, width: `${width}%` }}
                    onClick={onSelectTurn ? () => onSelectTurn(t.turn, t.firstBeatIndex) : undefined}
                  >
                    <span aria-hidden="true">T{t.turn}</span>
                    <span className="sr-only">Turn {t.turn} — {count} event{count === 1 ? '' : 's'}</span>
                  </span>
                );
              })}
            </div>
          </div>

          <div className="numbers-tl-row numbers-tl-beatsrow">
            <div className="numbers-tl-label numbers-tl-label-head">Events</div>
            <div className="numbers-tl-track numbers-tl-beat-track" style={{ minWidth: minTrackPx > 0 ? `${minTrackPx}px` : undefined }}>
              {plan.beats.map((beat, i) => (
                <span
                  key={`dot-${beat.seq}`}
                  className={`numbers-tl-dot is-${toneSlug(beat.tone)}${i === currentBeatIndex ? ' is-current' : ''}${beat.approx ? ' is-approx' : ''}${onSelectBeat ? ' is-clickable' : ''}${isBeatVisible && !isBeatVisible(beat, i) ? ' is-filtered' : ''}${keyBeatSeqs?.has(beat.seq) ? ' is-key' : ''}`}
                  style={{ left: `${((i + 0.5) / beatCount) * 100}%` }}
                  aria-hidden="true"
                  onClick={onSelectBeat ? () => onSelectBeat(i, beat) : undefined}
                />
              ))}
            </div>
          </div>

          <div className="numbers-tl-lanes">
            <div className="numbers-tl-group-label">Allies</div>
            {allyLanes.map(renderLane)}
            <div className="numbers-tl-group-label is-enemy">Enemies</div>
            {enemyLanes.map(renderLane)}
          </div>
        </div>
      </div>
      {plan.truncated && (
        <p className="numbers-tl-truncated">Trace hit the event cap — later events were not captured.</p>
      )}
    </div>
  );
}

export default BattleTimeline;

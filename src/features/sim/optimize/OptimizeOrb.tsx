import type { CSSProperties } from 'react';
import { ScryingRing } from '../../../components/Motion';

export interface ScryingOrbProps {
  /** Progress 0..100 (clamped by ScryingRing). */
  pct: number;
  /** Optimizer phase label used by ScryingRing notches. */
  phase: string;
  /** True only while an optimizer run is in flight. */
  running?: boolean;
  /** Terminal state after a run finishes. */
  done?: boolean;
  /** CSS color used to tint the orbit rune ring and rift glimpses (e.g. leading creature class). */
  tint?: string | null;
  className?: string;
}

const OUTER_RUNES = Array.from({ length: 12 }, (_, i) => i);
const INNER_RUNES = Array.from({ length: 6 }, (_, i) => i);

/**
 * Scrying orb visual for an active optimizer run: the shared ScryingRing
 * (arc + notches + eye) wrapped in a swirling rune orbit, aura and animated
 * arcane rift glimpses. Pure CSS animation in optimize.css, reduced-motion safe.
 */
export function ScryingOrb({
  pct, phase, running = false, done = false, tint, className = '',
}: ScryingOrbProps) {
  const style = { '--orb-tint': tint || 'var(--gold-bright)' } as CSSProperties;
  const stateClass = running ? ' is-running' : done ? ' is-done' : '';
  return (
    <div className={`opt-orb${stateClass}${className ? ` ${className}` : ''}`} style={style}>
      <span className="opt-orb-aura" aria-hidden="true" />
      <span className="opt-orb-rifts" aria-hidden="true">
        <i className="opt-rift opt-rift-1"><b /></i>
        <i className="opt-rift opt-rift-2"><b /></i>
        <i className="opt-rift opt-rift-3"><b /></i>
        <i className="opt-rift opt-rift-4"><b /></i>
      </span>
      <span className="opt-orb-orbit opt-orb-orbit-a" aria-hidden="true">
        {OUTER_RUNES.map((i) => (
          <i key={i} style={{ '--a': `${(i / OUTER_RUNES.length) * 360}deg` } as CSSProperties} />
        ))}
      </span>
      <span className="opt-orb-orbit opt-orb-orbit-b" aria-hidden="true">
        {INNER_RUNES.map((i) => (
          <i key={i} style={{ '--a': `${(i / INNER_RUNES.length) * 360}deg` } as CSSProperties} />
        ))}
      </span>
      <span className="opt-orb-core">
        <ScryingRing pct={pct} phase={phase} running={running} size={132} aria-hidden className="opt-orb-scry" />
      </span>
    </div>
  );
}

export default ScryingOrb;

import type { CSSProperties } from 'react';
import { ScryingRing } from '../../../components/Motion';

export interface ScryingOrbProps {
  /** Progress 0..100 (clamped by ScryingRing). */
  pct: number;
  /** Optimizer phase label used by ScryingRing notches. */
  phase: string;
  /** Kept for API compatibility; the legacy orb is static (the live stage owns motion). */
  running?: boolean;
  /** Terminal state after a run finishes. */
  done?: boolean;
  /** CSS color used to tint the static ring (e.g. leading creature class). */
  tint?: string | null;
  className?: string;
}

/**
 * Legacy static scrying ring. The animated Optimize stage now lives in OptimizeLiveStage;
 * this component renders a single non-looping ring for idle/static contexts.
 */
export function ScryingOrb({
  pct, phase, done = false, tint, className = '',
}: ScryingOrbProps) {
  const style = { '--orb-tint': tint || 'var(--gold-bright)' } as CSSProperties;
  return (
    <div className={`opt-orb${done ? ' is-done' : ''}${className ? ` ${className}` : ''}`} style={style}>
      <span className="opt-orb-core">
        <ScryingRing pct={pct} phase={phase} running={false} size={132} aria-hidden className="opt-orb-scry" />
      </span>
    </div>
  );
}

export default ScryingOrb;

/**
 * Presentation pacing for the live Optimize theatre.
 *
 * The optimizer itself is never slowed down: workers finish at full speed and results
 * become available immediately. This hook only paces what the theatre *shows*:
 * distinct real progress phases are held briefly so fast machines do not flash through
 * the whole run, while slow runs stay real-time (no artificial delay once the last shown
 * phase is older than the dwell). The sequence shown is always the real observed
 * optimizer progress (plus a Done frame when the job actually completes).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { OptimizerProgress } from '../../../lib/sim/types';

export const THEATRE_DWELL_MS = 520;
export const THEATRE_SPEEDS = [0.5, 1, 2, 4] as const;
export type TheatreSpeed = typeof THEATRE_SPEEDS[number];
export const THEATRE_SPEED_STORAGE_KEY = 'atlas.optimize.stageSpeed';

export function normalizeTheatreSpeed(value: unknown): TheatreSpeed {
  const n = typeof value === 'number' ? value : Number(value);
  return (THEATRE_SPEEDS as readonly number[]).includes(n) ? (n as TheatreSpeed) : 1;
}

export function loadTheatreSpeed(): TheatreSpeed {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return normalizeTheatreSpeed(window.localStorage.getItem(THEATRE_SPEED_STORAGE_KEY));
    }
  } catch {
    /* storage blocked */
  }
  return 1;
}

export function saveTheatreSpeed(speed: TheatreSpeed): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(THEATRE_SPEED_STORAGE_KEY, String(speed));
    }
  } catch {
    /* storage blocked */
  }
}

export interface TheatreFrame {
  phase: string;
  pct: number;
  detail?: string;
}

export type PacingJobStatus = 'queued' | 'running' | 'paused' | 'done' | 'error' | 'cancelled' | string | null;

export interface UseTheatrePacingArgs {
  jobId: string | null;
  status: PacingJobStatus;
  /** True while the job is still active (queued/running/paused) on the Optimize page. */
  live: boolean;
  progress: OptimizerProgress | null;
  speed: number;
  /** False for prefers-reduced-motion: show the latest real frame with no extra holds. */
  enabled: boolean;
  /** User paused the theatre: hold the current frame and never release the panel. */
  paused?: boolean;
}

export interface TheatrePacing {
  frame: TheatreFrame | null;
  /** True while the theatre is replaying observed frames after the job already finished. */
  finishing: boolean;
  /** True when more observed frames wait to be shown. */
  buffered: boolean;
  index: number;
  total: number;
  skipped: boolean;
  /** Jump the display to the latest frame / release any post-run hold. */
  skip: () => void;
}

interface PacingState {
  jobId: string | null;
  frames: TheatreFrame[];
  index: number;
  finishing: boolean;
  skipped: boolean;
}

const EMPTY_STATE: PacingState = { jobId: null, frames: [], index: 0, finishing: false, skipped: false };

function clampPct(value: unknown): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

function frameFromProgress(progress: OptimizerProgress): TheatreFrame {
  return {
    phase: String(progress.phase ?? '').trim() || 'Starting worker',
    pct: clampPct(progress.pct),
    ...(progress.detail ? { detail: progress.detail } : {}),
  };
}

export function sameFrame(a: TheatreFrame | undefined, b: TheatreFrame): boolean {
  return !!a && a.phase === b.phase && a.pct === b.pct && (a.detail ?? '') === (b.detail ?? '');
}

/** True when a still-active job reports 'Done' (e.g. one variant worker finished before merge). */
export function isPrematureDoneProgress(progress: OptimizerProgress | null | undefined, live: boolean): boolean {
  return !!live && String(progress?.phase ?? '').trim() === 'Done';
}

export function useTheatrePacing(args: UseTheatrePacingArgs): TheatrePacing {
  const { jobId, status, live, progress, speed, enabled, paused = false } = args;
  const [state, setState] = useState<PacingState>(EMPTY_STATE);
  const stateRef = useRef<PacingState>(EMPTY_STATE);
  const lastAdvanceRef = useRef<number>(Date.now());
  const commit = useCallback((next: PacingState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  const dwell = Math.max(120, Math.round(THEATRE_DWELL_MS / Math.max(0.25, Number.isFinite(speed) ? speed : 1)));

  // Reset when the observed job changes (new run, cleared result, or navigation away).
  useEffect(() => {
    if (stateRef.current.jobId === jobId) return;
    const next: PacingState = jobId ? { jobId, frames: [], index: 0, finishing: false, skipped: false } : EMPTY_STATE;
    lastAdvanceRef.current = Date.now();
    commit(next);
  }, [jobId, commit]);

  // Capture real progress frames. Same-phase updates replace the latest frame; new phases append.
  useEffect(() => {
    if (!jobId) return;
    const cur = stateRef.current.jobId === jobId
      ? stateRef.current
      : { jobId, frames: [], index: 0, finishing: false, skipped: false };
    if (!progress) {
      if (cur !== stateRef.current) commit(cur);
      return;
    }
    const frame = frameFromProgress(progress);
    // Individual variant workers can emit their own terminal 'Done' progress before the
    // job itself finishes merging. Never show a premature Done (or let the following
    // variant phases look like a regression): hold the last real phase at ≤99% instead.
    if (isPrematureDoneProgress(progress, live)) {
      if (cur.frames.length === 0) {
        const fallback: TheatreFrame = {
          phase: 'Merging variant results',
          pct: 99,
          ...(frame.detail ? { detail: frame.detail } : {}),
        };
        lastAdvanceRef.current = Date.now();
        commit({ ...cur, frames: [fallback], index: 0 });
        return;
      }
      const lastIdx = cur.frames.length - 1;
      const lastFrame = cur.frames[lastIdx];
      if (lastFrame.phase !== 'Done') {
        const cappedPct = Math.min(99, Math.max(lastFrame.pct, frame.pct));
        if (cappedPct !== lastFrame.pct) {
          const frames = [...cur.frames.slice(0, lastIdx), { ...lastFrame, pct: cappedPct }];
          commit({ ...cur, frames });
        }
      }
      return;
    }
    if (cur.frames.length === 0) {
      lastAdvanceRef.current = Date.now();
      commit({ ...cur, frames: [frame], index: 0 });
      return;
    }
    const last = cur.frames[cur.frames.length - 1];
    if (sameFrame(last, frame)) {
      if (cur !== stateRef.current) commit(cur);
      return;
    }
    if (last.phase === frame.phase) {
      // Same phase: refresh displayed values without consuming a pacing slot.
      const frames = [...cur.frames.slice(0, -1), frame];
      commit({ ...cur, frames });
      return;
    }
    // New real phase: append and pace.
    const frames = [...cur.frames, frame];
    const caughtUp = cur.index === cur.frames.length - 1;
    const immediate = cur.skipped || !enabled;
    const elapsed = Date.now() - lastAdvanceRef.current;
    if (immediate || (caughtUp && elapsed >= dwell)) {
      lastAdvanceRef.current = Date.now();
      commit({ ...cur, frames, index: frames.length - 1 });
    } else {
      commit({ ...cur, frames });
    }
  }, [jobId, progress, live, enabled, dwell, commit]);

  // Terminal handling: on success append a real Done frame, keep replaying buffered
  // observed frames, then release. Errors/cancellations release immediately.
  useEffect(() => {
    if (!jobId) return;
    const cur = stateRef.current;
    if (cur.jobId !== jobId) return;
    if (live) {
      if (cur.finishing) commit({ ...cur, finishing: false });
      return;
    }
    if (status === 'error' || status === 'cancelled') {
      if (cur.finishing) commit({ ...cur, finishing: false });
      return;
    }
    if (status !== 'done') return;

    let frames = cur.frames;
    let index = cur.index;
    let next = cur;
    const last = frames[frames.length - 1];
    if (!last || last.phase !== 'Done') {
      const doneFrame: TheatreFrame = {
        phase: 'Done',
        pct: 100,
        detail: progress?.detail || 'Results merged and saved.',
      };
      frames = [...frames, doneFrame];
      next = { ...next, frames };
    }
    if (!enabled || next.skipped) {
      if (next.finishing || index !== frames.length - 1) {
        lastAdvanceRef.current = Date.now();
        commit({ ...next, index: frames.length - 1, finishing: false });
      }
      return;
    }
    if (paused || index < frames.length - 1) {
      // Buffered phases remain (or the new Done frame needs its hold, or the user
      // paused the theatre): keep the live panel mounted and play them out.
      if (!next.finishing) commit({ ...next, finishing: true });
      return;
    }
    return;
  }, [jobId, status, live, progress, enabled, paused, commit]);

  // Dwell timer: advance through buffered frames at the selected speed, then hold the
  // final frame briefly before releasing the finished run back to the results strip.
  useEffect(() => {
    if (!jobId || !enabled || paused) return undefined;
    const hasNext = state.index < state.frames.length - 1;
    const shouldWait = hasNext || state.finishing;
    if (!shouldWait || state.skipped) return undefined;
    const wait = Math.max(0, dwell - (Date.now() - lastAdvanceRef.current));
    const timer = window.setTimeout(() => {
      const cur = stateRef.current;
      if (cur.jobId !== jobId) return;
      if (cur.index < cur.frames.length - 1) {
        lastAdvanceRef.current = Date.now();
        commit({ ...cur, index: cur.index + 1 });
      } else if (cur.finishing) {
        lastAdvanceRef.current = Date.now();
        commit({ ...cur, finishing: false });
      }
    }, wait);
    return () => window.clearTimeout(timer);
  }, [jobId, enabled, paused, dwell, state.index, state.frames.length, state.finishing, state.skipped, commit]);

  // If pacing gets disabled mid-run (reduced motion toggled), snap to latest immediately.
  useEffect(() => {
    if (enabled) return;
    const cur = stateRef.current;
    if (!cur.jobId) return;
    if (cur.index !== cur.frames.length - 1 || cur.finishing) {
      lastAdvanceRef.current = Date.now();
      commit({ ...cur, index: Math.max(0, cur.frames.length - 1), finishing: false, skipped: true });
    }
  }, [enabled, commit]);

  const skip = useCallback(() => {
    const cur = stateRef.current;
    if (!cur.jobId) return;
    const lastIndex = Math.max(0, cur.frames.length - 1);
    lastAdvanceRef.current = Date.now();
    commit({ ...cur, index: lastIndex, finishing: false, skipped: true });
  }, [commit]);

  const activeJob = state.jobId === jobId;
  const frames = activeJob ? state.frames : [];
  const index = activeJob ? state.index : 0;
  const frame = frames.length > 0 ? frames[Math.min(index, frames.length - 1)] : null;
  const finishing = activeJob ? state.finishing : false;
  const buffered = frames.length - 1 > index;
  return {
    frame,
    finishing,
    buffered,
    index,
    total: frames.length,
    skipped: activeJob ? state.skipped : false,
    skip,
  };
}

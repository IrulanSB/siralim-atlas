import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { classColor } from '../../lib/format';
import { prefersReducedMotionNow } from './animManifest';

/* ==========================================================================
   Workbench motion pack — functional state-change motion only.
   Micro 100–150ms · state 180–280ms · showpiece 300–450ms one-shot.
   Every hook checks prefers-reduced-motion at change time so the end state
   lands instantly (CSS reduced-motion rules also disable the animations).
   ========================================================================== */

export const CHUTE_EXIT_MS = 140;
export const CHUTE_ENTER_DELAY_MS = 100;
export const CHUTE_ENTER_MS = 200;
/** Exit ends at 140ms; the entering sprite lands at 100 + 200 = 300ms. */
export const CHUTE_TOTAL_MS = Math.max(CHUTE_EXIT_MS, CHUTE_ENTER_DELAY_MS + CHUTE_ENTER_MS);
export const RAIL_GLIDE_MS = 220;
export const STAT_COUNT_MS = 220;
export const STAT_FLASH_MS = 420;
export const TRAIT_COLLAPSE_MS = 180;
export const TRAIT_STAMP_MS = 120;
export const CHECK_ROLL_MS = 150;
export const CHECK_PULSE_MS = 360;

export const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export function easeOutCubic(progress: number): number {
  const p = Math.min(1, Math.max(0, progress));
  return 1 - Math.pow(1 - p, 3);
}

/** Integer count-up value for a 0..1 progress (exact target at 1). */
export function countUpValue(from: number, to: number, progress: number): number {
  if (from === to) return to;
  const p = Math.min(1, Math.max(0, progress));
  if (p >= 1) return to;
  if (p <= 0) return from;
  return Math.round(from + (to - from) * easeOutCubic(p));
}

export function shouldAnimateSwap(
  prevId: string | null | undefined,
  nextId: string | null | undefined,
  mounted: boolean,
  reduced: boolean,
): boolean {
  return mounted && !reduced && prevId !== nextId;
}

export function shouldCountUp(prev: number, next: number, mounted: boolean, reduced: boolean): boolean {
  return mounted && !reduced && prev !== next;
}

/** Transform/height for the brass active-slot rail (top/height measured in px). */
export function railStyle(top: number, height: number): { transform: string; height: string } {
  const safeTop = Number.isFinite(top) ? Math.max(0, top) : 0;
  const safeHeight = Number.isFinite(height) ? Math.max(0, height) : 0;
  return {
    transform: `translateY(${Math.round(safeTop * 100) / 100}px)`,
    height: `${Math.round(safeHeight * 100) / 100}px`,
  };
}

/** Primary + fusion class rail colors using the existing --class-* tokens. */
export function classRailColors(
  primaryKlass: string | null | undefined,
  fusionKlass: string | null | undefined,
  hasFusion: boolean,
): { primary: string; fusion: string | null } {
  return {
    primary: classColor(primaryKlass),
    fusion: hasFusion && fusionKlass ? classColor(fusionKlass) : null,
  };
}

export interface SpriteSnapshot {
  id: string;
  name: string;
  sprite?: string | null;
  klass?: string | null;
}

export interface ChuteSwapState<T> {
  leaving: T | null;
  seq: number;
  active: boolean;
}

/**
 * One-shot sprite chute: when the current identity changes after mount (and motion
 * is allowed), keep the previous snapshot as the leaving sprite and restart the
 * enter/exit animation via `seq`. Rapid changes restart cleanly; unmount cancels.
 */
export function useChuteSwap<T extends { id: string }>(
  current: T | null,
  enabled = true,
): ChuteSwapState<T> {
  const prevRef = useRef<{ id: string | null; value: T | null } | null>(null);
  const timerRef = useRef<number | null>(null);
  const seqRef = useRef(0);
  const [state, setState] = useState<ChuteSwapState<T>>({ leaving: null, seq: 0, active: false });
  const currentRef = useRef(current);
  currentRef.current = current;
  const nextId = current?.id ?? null;

  useIsoLayoutEffect(() => {
    const prev = prevRef.current;
    const cur = currentRef.current;
    prevRef.current = { id: nextId, value: cur };
    if (!prev) return; // initial mount: never animate
    if (!shouldAnimateSwap(prev.id, nextId, true, prefersReducedMotionNow()) || !enabled) {
      if (timerRef.current != null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      setState((s) => (s.active || s.leaving ? { leaving: null, seq: s.seq, active: false } : s));
      return;
    }
    if (timerRef.current != null) window.clearTimeout(timerRef.current);
    seqRef.current += 1;
    const seq = seqRef.current;
    setState({ leaving: prev.value, seq, active: true });
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setState((s) => (s.seq === seq ? { leaving: null, seq: s.seq, active: false } : s));
    }, CHUTE_TOTAL_MS + 40);
  }, [nextId, enabled]);

  useEffect(() => () => {
    if (timerRef.current != null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  return state;
}

export interface CountUpState {
  value: number;
  flashSeq: number;
  flashing: boolean;
}

/**
 * rAF stat count-up old → new (~220ms ease-out) with a one-shot brass flash key.
 * Skips initial mount and unchanged values unless `initialFrom` is supplied (used
 * when the Inspector remounts after a picker apply, carrying the pre-pick value).
 * Rapid changes start from the currently displayed number; unmount cancels the
 * frame; reduced motion lands instantly with no flash.
 */
export function useCountUp(
  value: number,
  initialFrom: number | null = null,
  durationMs = STAT_COUNT_MS,
): CountUpState {
  const mountStartRef = useRef<{ computed: boolean; from: number | null }>({ computed: false, from: null });
  if (!mountStartRef.current.computed) {
    mountStartRef.current = {
      computed: true,
      from: initialFrom != null && initialFrom !== value && !prefersReducedMotionNow() ? initialFrom : null,
    };
  }
  const startFrom = mountStartRef.current.from;
  const [display, setDisplay] = useState(startFrom ?? value);
  const [flashSeq, setFlashSeq] = useState(0);
  const [flashing, setFlashing] = useState(false);
  const prevRef = useRef(value);
  const shownRef = useRef(startFrom ?? value);
  const mountedRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const flashTimerRef = useRef<number | null>(null);

  useIsoLayoutEffect(() => {
    const run = (from: number) => {
      if (rafRef.current != null) window.cancelAnimationFrame(rafRef.current);
      if (flashTimerRef.current != null) window.clearTimeout(flashTimerRef.current);
      const start = typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : Date.now();
      const tick = (now: number) => {
        const p = Math.min(1, Math.max(0, (now - start) / durationMs));
        const next = p >= 1 ? value : countUpValue(from, value, p);
        shownRef.current = next;
        setDisplay(next);
        if (p >= 1) {
          rafRef.current = null;
          return;
        }
        rafRef.current = window.requestAnimationFrame(tick);
      };
      rafRef.current = window.requestAnimationFrame(tick);
      setFlashSeq((n) => n + 1);
      setFlashing(true);
      flashTimerRef.current = window.setTimeout(() => {
        flashTimerRef.current = null;
        setFlashing(false);
      }, STAT_FLASH_MS);
    };

    const prev = prevRef.current;
    prevRef.current = value;
    const mounted = mountedRef.current;
    mountedRef.current = true;
    if (!mounted) {
      if (startFrom != null) run(startFrom);
      return;
    }
    if (!shouldCountUp(prev, value, true, prefersReducedMotionNow())) {
      if (prev !== value) {
        if (rafRef.current != null) {
          window.cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
        shownRef.current = value;
        setDisplay(value);
      }
      return;
    }
    run(shownRef.current);
  }, [value, durationMs]);

  useEffect(() => () => {
    if (rafRef.current != null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (flashTimerRef.current != null) {
      window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = null;
    }
  }, []);

  return { value: display, flashSeq, flashing };
}

export interface StampCollapseState<T> {
  leaving: T | null;
  leavingSeq: number;
  stamping: boolean;
  seq: number;
}

/**
 * Diff keyed chip/trait content: when the identity changes after mount, the old
 * snapshot collapses (180ms) before the new content stamps in (120ms). The old
 * snapshot is rendered alone while leaving so no duplicate info appears. Rapid
 * changes restart cleanly; reduced motion switches instantly with no phase.
 */
export function useStampCollapse<T>(
  identity: string,
  snapshot: T,
  options: { enabled?: boolean; collapseMs?: number; initialPrevious?: { identity: string; value: T } | null } = {},
): StampCollapseState<T> {
  const enabled = options.enabled !== false;
  const collapseMs = options.collapseMs ?? TRAIT_COLLAPSE_MS;
  const initialPreviousRef = useRef(options.initialPrevious ?? null);
  const prevIdRef = useRef<string | null>(null);
  const restingRef = useRef(snapshot);
  const latestRef = useRef(snapshot);
  latestRef.current = snapshot;
  if (prevIdRef.current === identity) restingRef.current = snapshot;
  const seqRef = useRef(0);
  const collapseTimerRef = useRef<number | null>(null);
  const stampTimerRef = useRef<number | null>(null);
  const [state, setState] = useState<{ phase: 'idle' | 'leaving' | 'stamp'; seq: number; leaving: T | null }>({
    phase: 'idle',
    seq: 0,
    leaving: null,
  });

  useIsoLayoutEffect(() => {
    const prevId = prevIdRef.current;
    if (prevId === null) {
      const initial = initialPreviousRef.current;
      prevIdRef.current = identity;
      restingRef.current = latestRef.current;
      if (initial && initial.identity !== identity && enabled && !prefersReducedMotionNow()) {
        seqRef.current += 1;
        const seq = seqRef.current;
        setState({ phase: 'leaving', seq, leaving: initial.value });
        collapseTimerRef.current = window.setTimeout(() => {
          collapseTimerRef.current = null;
          setState({ phase: 'stamp', seq, leaving: null });
          stampTimerRef.current = window.setTimeout(() => {
            stampTimerRef.current = null;
            setState((s) => (s.seq === seq && s.phase === 'stamp' ? { phase: 'idle', seq: s.seq, leaving: null } : s));
          }, TRAIT_STAMP_MS);
        }, Math.max(0, collapseMs));
      }
      return;
    }
    if (prevId === identity) {
      restingRef.current = latestRef.current;
      return;
    }
    const previous = restingRef.current;
    prevIdRef.current = identity;
    restingRef.current = latestRef.current;
    if (collapseTimerRef.current != null) {
      window.clearTimeout(collapseTimerRef.current);
      collapseTimerRef.current = null;
    }
    if (stampTimerRef.current != null) {
      window.clearTimeout(stampTimerRef.current);
      stampTimerRef.current = null;
    }
    if (!enabled || prefersReducedMotionNow()) {
      setState((s) => (s.phase === 'idle' && s.leaving === null ? s : { phase: 'idle', seq: s.seq, leaving: null }));
      return;
    }
    seqRef.current += 1;
    const seq = seqRef.current;
    setState({ phase: 'leaving', seq, leaving: previous });
    collapseTimerRef.current = window.setTimeout(() => {
      collapseTimerRef.current = null;
      setState({ phase: 'stamp', seq, leaving: null });
      stampTimerRef.current = window.setTimeout(() => {
        stampTimerRef.current = null;
        setState((s) => (s.seq === seq && s.phase === 'stamp' ? { phase: 'idle', seq: s.seq, leaving: null } : s));
      }, TRAIT_STAMP_MS);
    }, Math.max(0, collapseMs));
  }, [identity, enabled, collapseMs]);

  useEffect(() => () => {
    if (collapseTimerRef.current != null) window.clearTimeout(collapseTimerRef.current);
    if (stampTimerRef.current != null) window.clearTimeout(stampTimerRef.current);
    collapseTimerRef.current = null;
    stampTimerRef.current = null;
  }, []);

  return {
    leaving: state.phase === 'leaving' ? state.leaving : null,
    leavingSeq: state.seq,
    stamping: state.phase === 'stamp',
    seq: state.seq,
  };
}

/**
 * One-shot roll/pulse key when a numeric count changes after mount. `initialFrom`
 * replays the roll when the panel remounts after a picker apply changed the count.
 */
export function useCountRoll(
  value: number,
  options: { enabled?: boolean; initialFrom?: number | null } = {},
): { seq: number; roll: boolean } {
  const enabled = options.enabled !== false;
  const initialFromRef = useRef(options.initialFrom ?? null);
  const prevRef = useRef(value);
  const mountedRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const [state, setState] = useState({ seq: 0, roll: false });
  useIsoLayoutEffect(() => {
    const mounted = mountedRef.current;
    mountedRef.current = true;
    let changed = false;
    if (!mounted) {
      const init = initialFromRef.current;
      changed = init != null && init !== value;
    } else {
      changed = prevRef.current !== value;
      prevRef.current = value;
    }
    if (!changed || !enabled || prefersReducedMotionNow()) return;
    if (timerRef.current != null) window.clearTimeout(timerRef.current);
    setState((s) => ({ seq: s.seq + 1, roll: true }));
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setState((s) => (s.roll ? { seq: s.seq, roll: false } : s));
    }, CHECK_PULSE_MS);
  }, [value, enabled]);
  useEffect(() => () => {
    if (timerRef.current != null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);
  return state;
}

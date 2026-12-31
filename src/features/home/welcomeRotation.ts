import { useCallback, useEffect, useRef, useState } from 'react';
import type { FocusEvent as ReactFocusEvent, PointerEvent as ReactPointerEvent } from 'react';

/** Auto-advance interval for the hero carousel (mirrored by welcomeShowcase + CSS fills). */
export const SHOWCASE_INTERVAL_MS = 6600;

/** Wrap-around step for the showcase index. */
export function nextIndex(index: number, count: number, dir: 1 | -1): number {
  if (!Number.isFinite(count) || count <= 0) return 0;
  const current = Number.isFinite(index) ? Math.trunc(index) : 0;
  return ((current + dir) % count + count) % count;
}

/** Clamp an arbitrary index into [0, count - 1]. */
export function clampIndex(index: number, count: number): number {
  if (!Number.isFinite(count) || count <= 0) return 0;
  const current = Number.isFinite(index) ? Math.trunc(index) : 0;
  return Math.min(Math.max(current, 0), count - 1);
}

/**
 * Keyboard focus pauses autoplay; pointer clicks do not keep it paused.
 * Uses `:focus-visible` where supported (keyboard Tab sets it; mouse clicks do not).
 */
export function isKeyboardFocus(target: EventTarget | null): boolean {
  if (!target || typeof (target as Element).matches !== 'function') return true;
  try {
    return (target as Element).matches(':focus-visible');
  } catch {
    return true;
  }
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function pageHidden(): boolean {
  return typeof document !== 'undefined' && document.visibilityState === 'hidden';
}

export interface ShowcaseHeroHandlers {
  onPointerEnter: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerLeave: (event: ReactPointerEvent<HTMLElement>) => void;
  onFocusCapture: (event: ReactFocusEvent<HTMLElement>) => void;
  onBlurCapture: (event: ReactFocusEvent<HTMLElement>) => void;
}

export interface ShowcaseRotation {
  index: number;
  /** Increments on every slide change, manual jump and pause-resume so the fill restarts. */
  cycle: number;
  paused: boolean;
  reducedMotion: boolean;
  goTo: (next: number) => void;
  goPrev: () => void;
  goNext: () => void;
  heroHandlers: ShowcaseHeroHandlers;
}

/**
 * Eternal Carousel rotation hook:
 * - auto-advances every 6s through `count` slides;
 * - pauses while the pointer hovers the hero, while a keyboard focus is inside it, while the
 *   document is hidden, and whenever `prefers-reduced-motion: reduce` is active;
 * - resumes with a fresh 6s window (the CSS rail fill restarts via `cycle`);
 * - cleans up timers and listeners on unmount / resetKey change.
 */
export function useShowcaseRotation(count: number, resetKey: string): ShowcaseRotation {
  const [index, setIndex] = useState(0);
  const [cycle, setCycle] = useState(0);
  const [hoverPaused, setHoverPaused] = useState(false);
  const [focusPaused, setFocusPaused] = useState(false);
  const [hiddenPaused, setHiddenPaused] = useState(() => pageHidden());
  const [reducedMotion, setReducedMotion] = useState(() => prefersReducedMotion());
  const safeIndex = clampIndex(index, count);
  const paused = hoverPaused || focusPaused || hiddenPaused || reducedMotion;

  // Reset to the first slide whenever the showcase source changes.
  useEffect(() => {
    setIndex(0);
    setCycle((value) => value + 1);
  }, [resetKey]);

  // Keep the index valid when the number of slides shrinks.
  useEffect(() => {
    if (count > 0 && index >= count) {
      setIndex(0);
      setCycle((value) => value + 1);
    }
  }, [count, index]);

  // Reduced motion: watch the media query live; when active, autoplay is disabled.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReducedMotion(query.matches);
    sync();
    if (typeof query.addEventListener === 'function') {
      query.addEventListener('change', sync);
      return () => query.removeEventListener('change', sync);
    }
    query.addListener(sync);
    return () => query.removeListener(sync);
  }, []);

  // Hidden-tab pause.
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const sync = () => setHiddenPaused(pageHidden());
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => document.removeEventListener('visibilitychange', sync);
  }, []);

  // Resuming after any pause restarts this slide's 6s window and progress fill together.
  const wasPausedRef = useRef(paused);
  useEffect(() => {
    if (wasPausedRef.current && !paused) setCycle((value) => value + 1);
    wasPausedRef.current = paused;
  }, [paused]);

  // Autoplay timer.
  useEffect(() => {
    if (paused || reducedMotion || count <= 1) return undefined;
    const timer = window.setTimeout(() => {
      setIndex((current) => nextIndex(current, count, 1));
      setCycle((value) => value + 1);
    }, SHOWCASE_INTERVAL_MS);
    return () => window.clearTimeout(timer);
  }, [paused, reducedMotion, count, safeIndex, cycle]);

  const goTo = useCallback((next: number) => {
    setIndex(clampIndex(next, count));
    setCycle((value) => value + 1);
  }, [count]);
  const goPrev = useCallback(() => {
    setIndex((current) => nextIndex(current, count, -1));
    setCycle((value) => value + 1);
  }, [count]);
  const goNext = useCallback(() => {
    setIndex((current) => nextIndex(current, count, 1));
    setCycle((value) => value + 1);
  }, [count]);

  const onPointerEnter = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    if (event.pointerType !== 'touch') setHoverPaused(true);
  }, []);
  const onPointerLeave = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    if (event.pointerType !== 'touch') setHoverPaused(false);
  }, []);
  const onFocusCapture = useCallback((event: ReactFocusEvent<HTMLElement>) => {
    if (isKeyboardFocus(event.target)) setFocusPaused(true);
  }, []);
  const onBlurCapture = useCallback((event: ReactFocusEvent<HTMLElement>) => {
    const next = event.relatedTarget as Node | null;
    if (!next || !event.currentTarget.contains(next)) setFocusPaused(false);
  }, []);

  return {
    index: safeIndex,
    cycle,
    paused,
    reducedMotion,
    goTo,
    goPrev,
    goNext,
    heroHandlers: { onPointerEnter, onPointerLeave, onFocusCapture, onBlurCapture },
  };
}

import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import {
  HERO_FX_HOLDS, SMALL_FX_HOLD_MS, STATIC_FX_MS, drawFxFrame, ensureFxImage,
  staticFrameTimestamp, type FxKey, type HeroFxSet,
} from './showcaseFx';

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Live `prefers-reduced-motion: reduce` flag (SSR-safe; defaults to false on the server). */
export function useReducedMotionPref(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => prefersReducedMotion());
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReduced(query.matches);
    sync();
    if (typeof query.addEventListener === 'function') {
      query.addEventListener('change', sync);
      return () => query.removeEventListener('change', sync);
    }
    query.addListener(sync);
    return () => query.removeListener(sync);
  }, []);
  return reduced;
}

/* --------------------------------------------------------------------------
   Small FX canvases (codex spells / relics, Continue card, Daily featured)
   One shared requestAnimationFrame loop draws only canvases currently in view.
   -------------------------------------------------------------------------- */

interface SmallFxTask {
  canvas: HTMLCanvasElement;
  key: FxKey;
  offset: number;
  hold: number;
}

const smallTasks = new Map<HTMLCanvasElement, SmallFxTask>();
let smallRaf = 0;
let smallVisible = true;

function smallTick(now: number): void {
  smallRaf = 0;
  if (!smallVisible || typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
  smallTasks.forEach((task) => {
    drawFxFrame(task.canvas, task.key, now + task.offset, task.hold);
  });
  if (smallTasks.size > 0) smallRaf = window.requestAnimationFrame(smallTick);
}

function startSmallLoop(): void {
  if (smallRaf || smallTasks.size === 0) return;
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
  smallRaf = window.requestAnimationFrame(smallTick);
}

function stopSmallLoop(): void {
  if (smallRaf) {
    window.cancelAnimationFrame(smallRaf);
    smallRaf = 0;
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    smallVisible = document.visibilityState !== 'hidden';
    if (smallVisible) startSmallLoop();
    else stopSmallLoop();
  });
}

function paintStaticFx(canvas: HTMLCanvasElement, key: FxKey, offset: number, isAlive: () => boolean): () => void {
  const paint = () => {
    if (isAlive()) drawFxFrame(canvas, key, staticFrameTimestamp(offset), 0);
  };
  paint();
  return ensureFxImage(key, paint);
}

export interface FxCanvasProps {
  fx: FxKey;
  /** Phase offset in ms so neighbouring sparks / spells do not animate in lockstep. */
  offset?: number;
  hold?: number;
  reduced?: boolean;
  className?: string;
}

/**
 * 64×64 pixel-art FX canvas for below-the-fold modules. Draws a single static frame
 * under reduced motion and otherwise joins the shared RAF loop only while on screen.
 */
export function FxCanvas({ fx, offset = 0, hold = SMALL_FX_HOLD_MS, reduced = false, className }: FxCanvasProps) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return undefined;
    let alive = true;
    const isAlive = () => alive;
    if (reduced) {
      const cancel = paintStaticFx(canvas, fx, offset, isAlive);
      return () => { alive = false; cancel(); };
    }
    let inView = false;
    const enable = () => {
      if (inView && !smallTasks.has(canvas)) {
        smallTasks.set(canvas, { canvas, key: fx, offset, hold });
        startSmallLoop();
      }
    };
    const disable = () => {
      smallTasks.delete(canvas);
      if (smallTasks.size === 0) stopSmallLoop();
    };
    let observer: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver((entries) => {
        inView = entries.some((entry) => entry.isIntersecting);
        if (inView) enable();
        else disable();
      }, { rootMargin: '140px' });
      observer.observe(canvas);
    } else {
      inView = true;
      enable();
    }
    return () => {
      alive = false;
      if (observer) observer.disconnect();
      disable();
    };
  }, [fx, offset, hold, reduced]);

  return <canvas ref={ref} className={className} width={64} height={64} aria-hidden="true" />;
}

/* --------------------------------------------------------------------------
   Hero FX trio (spell + relic + creature/family one-shots on the portal)
   -------------------------------------------------------------------------- */

export interface HeroFxRefs {
  spellRef: RefObject<HTMLCanvasElement | null>;
  relicRef: RefObject<HTMLCanvasElement | null>;
  creatureRef: RefObject<HTMLCanvasElement | null>;
}

/**
 * Drives the three hero FX canvases from one RAF loop. The loop restarts at t=0
 * whenever `resetKey` changes (slide change) so every slide opens with all three
 * one-shots mid-flight. Pauses when the hero is off screen or the tab is hidden.
 * Under reduced motion it paints one static mid-frame per atlas and never loops.
 */
export function useHeroFx(
  fx: HeroFxSet,
  resetKey: string,
  reduced: boolean,
  stageRef: RefObject<HTMLElement | null>,
): HeroFxRefs {
  const spellRef = useRef<HTMLCanvasElement>(null);
  const relicRef = useRef<HTMLCanvasElement>(null);
  const creatureRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const spell = spellRef.current;
    const relic = relicRef.current;
    const creature = creatureRef.current;
    if (!spell || !relic || !creature) return undefined;
    const paint = (t: number) => {
      drawFxFrame(spell, fx.spell, t, HERO_FX_HOLDS.spell);
      drawFxFrame(relic, fx.relic, t + 180, HERO_FX_HOLDS.relic);
      drawFxFrame(creature, fx.creature, t + 60, HERO_FX_HOLDS.creature);
    };
    let alive = true;

    if (reduced) {
      paint(STATIC_FX_MS);
      const cancels = [fx.spell, fx.relic, fx.creature].map((key) => ensureFxImage(key, () => {
        if (alive) paint(STATIC_FX_MS);
      }));
      return () => { alive = false; cancels.forEach((cancel) => cancel()); };
    }

    let raf = 0;
    let running = false;
    let visible = true;
    let elapsed = 0;
    let last = 0;
    const step = (now: number) => {
      raf = 0;
      if (!alive || !running) return;
      elapsed += Math.max(0, now - last);
      last = now;
      paint(elapsed);
      raf = window.requestAnimationFrame(step);
    };
    const start = () => {
      if (running || !alive || !visible) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      running = true;
      last = performance.now();
      raf = window.requestAnimationFrame(step);
    };
    const stop = () => {
      running = false;
      if (raf) { window.cancelAnimationFrame(raf); raf = 0; }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') stop();
      else start();
    };
    let observer: IntersectionObserver | null = null;
    const target = stageRef.current;
    if (typeof IntersectionObserver !== 'undefined' && target) {
      observer = new IntersectionObserver((entries) => {
        visible = entries.some((entry) => entry.isIntersecting);
        if (visible) start();
        else stop();
      }, { rootMargin: '40px' });
      observer.observe(target);
    } else {
      visible = true;
    }
    document.addEventListener('visibilitychange', onVisibility);
    start();
    return () => {
      alive = false;
      stop();
      if (observer) observer.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [fx.spell, fx.relic, fx.creature, resetKey, reduced, stageRef]);

  return { spellRef, relicRef, creatureRef };
}

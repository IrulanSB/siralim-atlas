import { useEffect, useRef, useState } from 'react';
import {
  acquireFxSlot, animAtlasUrl, buildOneShotSchedule, findAnimSprite, isPhoneViewportNow,
  loadAnimManifest, prefersReducedMotionNow, waitForAnimAtlas,
} from './animManifest';
import type { AnimAtlas, AnimQuery, OneShotSchedule } from './animManifest';

type PlayState =
  | { phase: 'idle' }
  | { phase: 'off' }
  | { phase: 'playing'; atlas: AnimAtlas; url: string; frames: number[][]; schedule: OneShotSchedule };

/** Live prefers-reduced-motion flag (SSR-safe; updates if the OS setting flips). */
function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => prefersReducedMotionNow());
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReduced(mq.matches);
    sync();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', sync);
      return () => mq.removeEventListener('change', sync);
    }
    if (typeof mq.addListener === 'function') {
      mq.addListener(sync);
      return () => mq.removeListener(sync);
    }
    return undefined;
  }, []);
  return reduced;
}

/**
 * One-shot summon / sigil preview animation drawn from the lazy lossless WebP atlas.
 * - Fetches the manifest + atlas on demand (never precached)
 * - At most 2 FX run at once (shared queue)
 * - Waits for the atlas image before starting so frame 0 is the first visible frame
 * - Phones (<=720px): slower playback + a hold on the clearest frame so the 56px
 *   preview effect reads clearly; desktop keeps source fps and straight playback
 * - Reduced motion renders nothing (static art stays)
 */
export function OneShotAnim({
  query, playKey, className = '', size = 64, fallbackRing = false,
}: {
  query: AnimQuery;
  playKey: string | number;
  className?: string;
  size?: number;
  fallbackRing?: boolean;
}) {
  const [state, setState] = useState<PlayState>({ phase: 'idle' });
  const layerRef = useRef<HTMLSpanElement>(null);
  const releaseRef = useRef<(() => void) | null>(null);
  const rafRef = useRef<number | null>(null);
  const reduced = useReducedMotion();

  useEffect(() => {
    if (reduced || typeof window === 'undefined') {
      setState({ phase: 'idle' });
      return;
    }
    let cancelled = false;
    let started = false;
    // A new preview target must never keep the previous creature's FX on screen:
    // drop back to the CSS ring fallback while the new atlas warms up.
    setState((prev) => (prev.phase === 'idle' ? prev : { phase: 'idle' }));
    const run = async () => {
      const manifest = await loadAnimManifest();
      if (cancelled) return;
      const found = findAnimSprite(manifest, query);
      // No mapped sprite: let the CSS fallback ring finish its own one-shot fade.
      if (!found) return;
      const url = animAtlasUrl(found.atlas);
      const ready = await waitForAnimAtlas(url);
      if (cancelled) return;
      if (!ready) {
        setState({ phase: 'off' });
        return;
      }
      const release = await acquireFxSlot();
      if (cancelled) { release(); return; }
      releaseRef.current = release;
      started = true;
      const schedule = buildOneShotSchedule(
        found.sprite.frames.length,
        found.sprite.fps || manifest?.defaults?.fps || 12,
        isPhoneViewportNow(),
      );
      setState({
        phase: 'playing',
        atlas: found.atlas,
        url,
        frames: found.sprite.frames,
        schedule,
      });
    };
    void run();
    return () => {
      cancelled = true;
      if (rafRef.current != null) window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      if (started && releaseRef.current) {
        releaseRef.current();
        releaseRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playKey, query.category, query.id, (query as { family?: string }).family, reduced]);

  useEffect(() => {
    if (state.phase !== 'playing') return;
    const layer = layerRef.current;
    if (!layer) return;
    const { atlas, url, frames, schedule } = state;
    const scale = size / 64;
    layer.style.backgroundImage = `url("${url}")`;
    layer.style.backgroundSize = `${atlas.width * scale}px ${atlas.height * scale}px`;
    layer.style.backgroundRepeat = 'no-repeat';
    const applyFrame = (frameIndex: number) => {
      const f = frames[frameIndex];
      if (!f) return;
      layer.style.backgroundPosition = `-${f[0] * scale}px -${f[1] * scale}px`;
    };
    const steps = schedule.steps;
    let stepIdx = 0;
    applyFrame(steps[0]?.frame ?? 0);
    let last = 0;
    let stopped = false;
    const finish = () => {
      // 'off' (not 'idle') so the CSS fallback ring never replays after a completed FX.
      setState((prev) => (prev === state ? { phase: 'off' } : prev));
      if (releaseRef.current) {
        releaseRef.current();
        releaseRef.current = null;
      }
    };
    const tick = (t: number) => {
      if (stopped) return;
      if (last === 0) last = t;
      let elapsed = t - last;
      while (stepIdx < steps.length && elapsed >= (steps[stepIdx]?.durationMs ?? 0)) {
        const step = steps[stepIdx];
        if (!step) break;
        elapsed -= step.durationMs;
        last += step.durationMs;
        stepIdx += 1;
        if (stepIdx >= steps.length) {
          finish();
          return;
        }
        applyFrame(steps[stepIdx]?.frame ?? 0);
      }
      rafRef.current = window.requestAnimationFrame(tick);
    };
    rafRef.current = window.requestAnimationFrame(tick);
    return () => {
      stopped = true;
      if (rafRef.current != null) window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    };
  }, [state, size]);

  if (reduced) return null;
  const scale = size / 64;
  const playing = state.phase === 'playing';
  return (
    <>
      {fallbackRing && state.phase === 'idle' ? <span key={playKey} className="dp-summon-sigil" aria-hidden="true" /> : null}
      {playing ? (
        <span
          ref={layerRef}
          className={`wb-oneshot-anim ${className}`.trim()}
          aria-hidden="true"
          style={{ width: 64 * scale, height: 64 * scale }}
        />
      ) : null}
    </>
  );
}

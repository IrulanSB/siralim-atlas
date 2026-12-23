import { useEffect, useRef, useState } from 'react';
import {
  acquireFxSlot, animAtlasUrl, findAnimSprite, loadAnimManifest, prefersReducedMotionNow,
} from './animManifest';
import type { AnimAtlas, AnimQuery } from './animManifest';

type PlayState =
  | { phase: 'idle' }
  | { phase: 'playing'; atlas: AnimAtlas; url: string; frames: number[][]; fps: number };

/**
 * One-shot summon / sigil preview animation drawn from the lazy lossless WebP atlas.
 * - Fetches the manifest + atlas on demand (never precached)
 * - At most 2 FX run at once (shared queue)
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
  const reduced = prefersReducedMotionNow();

  useEffect(() => {
    if (reduced || typeof window === 'undefined') {
      setState({ phase: 'idle' });
      return;
    }
    let cancelled = false;
    let started = false;
    const run = async () => {
      const manifest = await loadAnimManifest();
      if (cancelled) return;
      const found = findAnimSprite(manifest, query);
      if (!found) return;
      if (typeof Image !== 'undefined') {
        const img = new Image();
        img.src = animAtlasUrl(found.atlas);
      }
      if (cancelled) return;
      const release = await acquireFxSlot();
      if (cancelled) { release(); return; }
      releaseRef.current = release;
      started = true;
      setState({
        phase: 'playing',
        atlas: found.atlas,
        url: animAtlasUrl(found.atlas),
        frames: found.sprite.frames,
        fps: found.sprite.fps || manifest?.defaults?.fps || 12,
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
    let frameIdx = 0;
    const frameMs = 1000 / Math.max(1, state.fps);
    let last = 0;
    let stopped = false;
    const scale = size / 64;
    layer.style.backgroundImage = `url("${state.url}")`;
    layer.style.backgroundSize = `${state.atlas.width * scale}px ${state.atlas.height * scale}px`;
    layer.style.backgroundRepeat = 'no-repeat';
    const applyFrame = (i: number) => {
      const f = state.frames[i];
      if (!f) return;
      layer.style.backgroundPosition = `-${f[0] * scale}px -${f[1] * scale}px`;
    };
    applyFrame(0);
    const tick = (t: number) => {
      if (stopped) return;
      if (last === 0) last = t;
      if (t - last >= frameMs) {
        last = t;
        frameIdx += 1;
        if (frameIdx >= state.frames.length) {
          setState({ phase: 'idle' });
          if (releaseRef.current) {
            releaseRef.current();
            releaseRef.current = null;
          }
          return;
        }
        applyFrame(frameIdx);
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
      {fallbackRing && !playing ? <span key={playKey} className="dp-summon-sigil" aria-hidden="true" /> : null}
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

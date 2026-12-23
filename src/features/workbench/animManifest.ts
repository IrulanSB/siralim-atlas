/**
 * Lazy, on-demand access to the extracted animation atlas manifest (public/anim).
 * Never imported statically: the JSON is fetched only when a one-shot FX actually plays,
 * at most two FX run concurrently, and reduced-motion users skip loading entirely.
 */
export interface AnimFrame { 0: number; 1: number; 2: number; 3: number }

export interface AnimSprite {
  category: 'creature' | 'relic' | 'spell';
  atlas: string;
  frames: number[][];
  fps: number;
  loop: boolean;
  mapping: { kind: string; id?: string; name?: string } | null;
}

export interface AnimAtlas {
  url: string;
  width: number;
  height: number;
  frames: number;
}

export interface AnimManifest {
  defaults?: { fps?: number; loop?: boolean };
  atlases: Record<string, AnimAtlas>;
  sprites: Record<string, AnimSprite>;
}

let manifestPromise: Promise<AnimManifest | null> | null = null;

function baseUrl(): string {
  const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  return base.endsWith('/') ? base : `${base}/`;
}

export function loadAnimManifest(): Promise<AnimManifest | null> {
  if (manifestPromise) return manifestPromise;
  if (typeof fetch !== 'function') {
    manifestPromise = Promise.resolve(null);
    return manifestPromise;
  }
  manifestPromise = fetch(`${baseUrl()}anim/manifest.json`)
    .then((res) => (res.ok ? res.json() as Promise<AnimManifest> : null))
    .catch(() => null);
  return manifestPromise;
}

export type AnimQuery =
  | { category: 'creature'; id?: string | null; family?: string | null }
  | { category: 'relic'; id?: string | null; name?: string | null }
  | { category: 'spell'; id?: string | null; name?: string | null };

export function findAnimSprite(manifest: AnimManifest | null, query: AnimQuery): { key: string; sprite: AnimSprite; atlas: AnimAtlas } | null {
  if (!manifest || !manifest.sprites || !manifest.atlases) return null;
  const entries = Object.entries(manifest.sprites);
  let exact: { key: string; sprite: AnimSprite } | null = null;
  let family: { key: string; sprite: AnimSprite } | null = null;
  for (const [key, sprite] of entries) {
    if (sprite.category !== query.category) continue;
    const map = sprite.mapping;
    if (!map) continue;
    if (query.category === 'creature') {
      if (map.kind === 'creature' && query.id && map.id === query.id) { exact = { key, sprite }; break; }
      if (map.kind === 'family' && query.family && map.name && map.name.toLowerCase() === query.family.toLowerCase()) {
        if (!family) family = { key, sprite };
      }
    } else if (map.kind === query.category && query.id && map.id === query.id) {
      exact = { key, sprite };
      break;
    }
  }
  const picked = exact ?? family;
  if (!picked) return null;
  const atlas = manifest.atlases[picked.sprite.atlas];
  if (!atlas) return null;
  return { key: picked.key, sprite: picked.sprite, atlas };
}

export function animAtlasUrl(atlas: AnimAtlas): string {
  return `${baseUrl()}${atlas.url.replace(/^\//, '')}`;
}

// ---------------------------------------------------------------------------
// Concurrency budget (≤2 concurrent FX) — shared across all workbench FX.
// ---------------------------------------------------------------------------
const MAX_CONCURRENT_FX = 2;
let activeFx = 0;
const fxQueue: (() => void)[] = [];

export function acquireFxSlot(): Promise<() => void> {
  return new Promise((resolve) => {
    const grant = () => {
      activeFx += 1;
      let released = false;
      resolve(() => {
        if (released) return;
        released = true;
        activeFx = Math.max(0, activeFx - 1);
        const next = fxQueue.shift();
        if (next) next();
      });
    };
    if (activeFx < MAX_CONCURRENT_FX) grant();
    else fxQueue.push(grant);
  });
}

export function prefersReducedMotionNow(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// ---------------------------------------------------------------------------
// One-shot FX readability tuning
// ---------------------------------------------------------------------------

/** CSS-pixel breakpoint treated as a phone for one-shot FX playback tuning. */
export const PHONE_FX_MAX_WIDTH = 720;
/** Phone playback caps fast 12fps summon FX so silhouettes stay legible at 56px. */
export const PHONE_FX_MAX_FPS = 8;
/** Extra time the clearest frame is held on phones before the dissolve resumes. */
export const PHONE_FX_HOLD_MS = 650;

export function isPhoneViewportNow(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia(`(max-width: ${PHONE_FX_MAX_WIDTH}px)`).matches;
}

export interface OneShotStep {
  /** Source frame index into sprite.frames. */
  frame: number;
  /** Time this frame stays on screen, including any readability hold. */
  durationMs: number;
  /** True for the held hero frame on phones. */
  hold: boolean;
}

export interface OneShotSchedule {
  steps: OneShotStep[];
  /** Base frame interval before any hold. */
  frameMs: number;
  /** Extra hold time on the hero frame (0 on desktop). */
  holdMs: number;
  /** Index of the held frame, or -1 when nothing is held. */
  holdFrame: number;
  /** Total playback duration in milliseconds. */
  totalMs: number;
  /** Effective frame rate after phone slowdown. */
  fps: number;
  phone: boolean;
}

/**
 * Best frame to pause on: silhouette coverage peaks in the mid-late half of
 * every extracted summon one-shot (median ~56% of frames), so hold there.
 */
export function oneShotHoldFrame(frameCount: number): number {
  const count = Math.max(1, Math.floor(frameCount));
  if (count < 4) return count - 1;
  return Math.min(count - 1, Math.max(0, Math.round((count - 1) * 0.55)));
}

/**
 * Build one-shot frame timing. Desktop keeps the source fps and plays straight
 * through (unchanged). Phones slow playback to <= 8fps and add a longer pause on
 * the clearest frame so the effect reads inside the small preview well.
 */
export function buildOneShotSchedule(frameCount: number, fps: number, phone: boolean): OneShotSchedule {
  const count = Math.max(1, Math.floor(frameCount));
  const sourceFps = Number.isFinite(fps) && fps > 0 ? fps : 12;
  const effectiveFps = phone ? Math.min(sourceFps, PHONE_FX_MAX_FPS) : sourceFps;
  const frameMs = 1000 / Math.max(1, effectiveFps);
  const holdMs = phone && count >= 4 ? PHONE_FX_HOLD_MS : 0;
  const holdFrame = holdMs > 0 ? oneShotHoldFrame(count) : -1;
  const steps: OneShotStep[] = [];
  let totalMs = 0;
  for (let i = 0; i < count; i += 1) {
    const hold = i === holdFrame;
    const durationMs = frameMs + (hold ? holdMs : 0);
    steps.push({ frame: i, durationMs, hold });
    totalMs += durationMs;
  }
  return { steps, frameMs, holdMs, holdFrame, totalMs, fps: effectiveFps, phone };
}

/**
 * Warm the atlas image before its frames play so the first painted frame is
 * actually frame 0 (never a blank layer while the WebP is still fetching).
 * Resolves false only on a hard image error; a timeout resolves true so
 * playback still attempts to paint once bytes arrive.
 */
export function waitForAnimAtlas(url: string, timeoutMs = 1800): Promise<boolean> {
  if (typeof Image === 'undefined') return Promise.resolve(true);
  return new Promise((resolve) => {
    let settled = false;
    let timer: number | null = null;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      if (timer != null && typeof window !== 'undefined') window.clearTimeout(timer);
      resolve(ok);
    };
    const img = new Image();
    img.onload = () => {
      if (typeof img.decode === 'function') {
        img.decode().then(() => finish(true)).catch(() => finish(true));
      } else {
        finish(true);
      }
    };
    img.onerror = () => finish(false);
    if (typeof window !== 'undefined' && typeof window.setTimeout === 'function') {
      timer = window.setTimeout(() => finish(true), Math.max(0, timeoutMs));
    }
    img.src = url;
  });
}

export function resetFxStateForTests(): void {
  activeFx = 0;
  fxQueue.length = 0;
  manifestPromise = null;
}

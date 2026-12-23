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

export function resetFxStateForTests(): void {
  activeFx = 0;
  fxQueue.length = 0;
  manifestPromise = null;
}

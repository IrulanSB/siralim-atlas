/**
 * Director's Cut hero / codex FX atlases for the Living Portal homepage.
 *
 * Frame rectangles, atlas files and fps are copied from `public/anim/manifest.json`
 * (real game animation captures, 64×64 frames, drawn without smoothing). Only the
 * atlases referenced here are ever requested; each atlas image is loaded lazily and
 * cached per URL so the hero and the small codex canvases share one decode.
 */

export interface FxDef {
  /** Atlas path relative to `public/` (via assetUrl()). */
  url: string;
  fps: number;
  /** Top-left pixel of each 64×64 frame in the atlas sheet. */
  frames: readonly (readonly [number, number])[];
}

export const FX_DEFS = {
  firestorm: {
    url: 'anim/spell-04-b7d1bfff.webp', fps: 12,
    frames: [[192, 128], [256, 128], [320, 128], [384, 128], [448, 128], [512, 128], [576, 128], [640, 128]],
  },
  darksummoning: {
    url: 'anim/spell-02-84f62962.webp', fps: 12,
    frames: [[704, 448], [768, 448], [832, 448], [896, 448], [960, 448], [0, 512], [64, 512], [128, 512], [192, 512], [256, 512], [320, 512], [384, 512]],
  },
  holyexplosion: {
    url: 'anim/spell-05-6d94c915.webp', fps: 12,
    frames: [[64, 640], [128, 640], [192, 640], [256, 640], [320, 640], [384, 640], [448, 640], [512, 640]],
  },
  lightningstorm: {
    url: 'anim/spell-06-84213930.webp', fps: 12,
    frames: [[768, 640], [832, 640], [896, 640], [960, 640], [0, 704], [64, 704], [128, 704], [192, 704]],
  },
  meteorshower: {
    url: 'anim/spell-07-793fa72d.webp', fps: 12,
    frames: [[960, 512], [0, 576], [64, 576], [128, 576], [192, 576], [256, 576], [320, 576], [384, 576]],
  },
  volcano: {
    url: 'anim/spell-11-c039ec2c.webp', fps: 12,
    frames: [[640, 1600], [704, 1600], [768, 1600], [832, 1600], [896, 1600], [960, 1600], [0, 1664], [64, 1664]],
  },
  relicblazefury: {
    url: 'anim/relic-00-5d8650d1.webp', fps: 12,
    frames: [[448, 256], [512, 256], [576, 256], [640, 256], [704, 256], [768, 256], [832, 256], [896, 256], [960, 256], [0, 320], [64, 320], [128, 320], [192, 320], [256, 320], [320, 320], [384, 320]],
  },
  relicarbiter: {
    url: 'anim/relic-00-5d8650d1.webp', fps: 12,
    frames: [[768, 128], [832, 128], [896, 128], [960, 128], [0, 192], [64, 192], [128, 192], [192, 192], [256, 192], [320, 192], [384, 192], [448, 192], [512, 192], [576, 192], [640, 192], [704, 192], [768, 192]],
  },
  relic5740ng: {
    url: 'anim/relic-00-5d8650d1.webp', fps: 12,
    frames: [[768, 0], [832, 0], [896, 0], [960, 0], [0, 64], [64, 64], [128, 64], [192, 64], [256, 64], [320, 64], [384, 64], [448, 64], [512, 64]],
  },
  asura: {
    url: 'anim/creature-00-c117e458.webp', fps: 12,
    frames: [[512, 1216], [576, 1216], [640, 1216], [704, 1216], [768, 1216], [832, 1216], [896, 1216], [960, 1216], [0, 1280]],
  },
  animatus: {
    url: 'anim/creature-00-c117e458.webp', fps: 12,
    frames: [[512, 768], [576, 768], [640, 768], [704, 768], [768, 768], [832, 768], [896, 768], [960, 768], [0, 832], [64, 832], [128, 832], [192, 832]],
  },
  herbling: {
    url: 'anim/creature-03-22dc8cd0.webp', fps: 12,
    frames: [[384, 1216], [448, 1216], [512, 1216], [576, 1216], [640, 1216], [704, 1216], [768, 1216], [832, 1216], [896, 1216]],
  },
  efreet: {
    url: 'anim/creature-02-2c86354c.webp', fps: 12,
    frames: [[960, 960], [0, 1024], [64, 1024], [128, 1024], [192, 1024], [256, 1024], [320, 1024], [384, 1024], [448, 1024]],
  },
  seraph: {
    url: 'anim/creature-06-41046214.webp', fps: 12,
    frames: [[640, 1472], [704, 1472], [768, 1472], [832, 1472], [896, 1472], [960, 1472], [0, 1536], [64, 1536], [128, 1536]],
  },
} as const satisfies Record<string, FxDef>;

export type FxKey = keyof typeof FX_DEFS;

export interface HeroFxSet {
  spell: FxKey;
  relic: FxKey;
  creature: FxKey;
}

/** Curated showcase key → spell / relic / creature-family FX (the 5 Living Portal dioramas). */
export const HERO_FX_BY_CURATED_KEY: Readonly<Record<string, HeroFxSet>> = {
  'curated:hk': { spell: 'firestorm', relic: 'relicblazefury', creature: 'asura' },
  'curated:animator': { spell: 'darksummoning', relic: 'relicarbiter', creature: 'animatus' },
  'curated:cleric': { spell: 'holyexplosion', relic: 'relic5740ng', creature: 'seraph' },
  'curated:grovetender': { spell: 'lightningstorm', relic: 'relicblazefury', creature: 'herbling' },
  'curated:pyro': { spell: 'volcano', relic: 'relicarbiter', creature: 'efreet' },
};

const HERO_FX_BY_SPEC: Readonly<Record<string, HeroFxSet>> = {
  'spec:hell-knight': HERO_FX_BY_CURATED_KEY['curated:hk'],
  'spec:animator': HERO_FX_BY_CURATED_KEY['curated:animator'],
  'spec:cleric': HERO_FX_BY_CURATED_KEY['curated:cleric'],
  'spec:grovetender': HERO_FX_BY_CURATED_KEY['curated:grovetender'],
  'spec:pyromancer': HERO_FX_BY_CURATED_KEY['curated:pyro'],
};

const FALLBACK_HERO_FX: HeroFxSet = HERO_FX_BY_CURATED_KEY['curated:hk'];

export function heroFxSetFor(slideKey: string | null | undefined, specId?: string | null): HeroFxSet {
  if (slideKey && HERO_FX_BY_CURATED_KEY[slideKey]) return HERO_FX_BY_CURATED_KEY[slideKey];
  if (specId && HERO_FX_BY_SPEC[specId]) return HERO_FX_BY_SPEC[specId];
  return FALLBACK_HERO_FX;
}

/** Hold gaps (ms after the last frame) for each layer: one-shots repeat with a short rest. */
export const HERO_FX_HOLDS = { spell: 1300, relic: 900, creature: 1500 } as const;
export const SMALL_FX_HOLD_MS = 160;
/** Mid-animation timestamp used for static (reduced-motion / SSR-safe) frames. */
export const STATIC_FX_MS = 300;

/** Real battle sprites for the scrolling film band (same ids used across the app's showcase art). */
export const FILM_BAND_SPRITE_IDS: readonly number[] = [
  2126, 1868, 2708, 3601, 2298, 2128, 1853, 2080, 3582, 2294,
  2127, 1454, 2705, 2716, 2297, 1744, 2983, 1220, 2406, 1269,
];

const resolvedBase = (): string => {
  const base = import.meta.env?.BASE_URL ?? './';
  return base.endsWith('/') ? base : `${base}/`;
};

/** BASE_URL-aware URL for any public/ path (works in Node tests too). */
export function publicAssetUrl(rel: string): string {
  if (/^(?:https?:)?\/\//.test(rel) || rel.startsWith('data:')) return rel;
  return `${resolvedBase()}${rel.replace(/^\/+/, '')}`;
}

const images = new Map<string, HTMLImageElement>();

function atlasImage(url: string): HTMLImageElement | null {
  if (typeof Image === 'undefined') return null;
  let img = images.get(url);
  if (!img) {
    img = new Image();
    img.decoding = 'async';
    img.src = publicAssetUrl(url);
    images.set(url, img);
  }
  return img;
}

/**
 * Request an atlas image and run `onLoad` once it is decoded (immediately when already
 * loaded). Returns a cancel function that removes the pending listener.
 */
export function ensureFxImage(key: FxKey, onLoad?: () => void): () => void {
  const def = FX_DEFS[key];
  const img = atlasImage(def.url);
  if (!img) return () => {};
  if (img.complete && img.naturalWidth > 0) {
    onLoad?.();
    return () => {};
  }
  const listener = () => onLoad?.();
  img.addEventListener('load', listener, { once: true });
  return () => img.removeEventListener('load', listener);
}

/** Test seam: the cached Image for an atlas URL (undefined until requested). */
export function peekFxImage(url: string): HTMLImageElement | undefined {
  return images.get(url);
}

/** True when the atlas for `key` is decoded and ready to sample. */
export function isFxImageReady(key: FxKey): boolean {
  const img = images.get(FX_DEFS[key].url);
  return !!img && img.complete && img.naturalWidth > 0;
}

/**
 * Draw frame `floor(local / frameMs)` of `key` into a 64×64 canvas at time `t` (ms).
 * Clears the canvas during the hold gap so one-shots read as bursts.
 */
export function drawFxFrame(
  canvas: HTMLCanvasElement,
  key: FxKey,
  t: number,
  holdMs: number,
): void {
  const def = FX_DEFS[key];
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const frameMs = 1000 / def.fps;
  const cycle = def.frames.length * frameMs + holdMs;
  const local = ((t % cycle) + cycle) % cycle;
  const index = Math.floor(local / frameMs);
  if (index >= def.frames.length) {
    ctx.clearRect(0, 0, 64, 64);
    return;
  }
  const img = atlasImage(def.url);
  if (!img || !img.complete || img.naturalWidth === 0) return;
  const frame = def.frames[index];
  ctx.clearRect(0, 0, 64, 64);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, frame[0], frame[1], 64, 64, 0, 0, 64, 64);
}

/** Frame index that a static (reduced-motion) canvas draws, for tests. */
export function staticFrameTimestamp(offset = 0): number {
  return STATIC_FX_MS + (offset % 240);
}

/* ==========================================================================
 * Extracted in-game animation atlas adapter (Replay FX, on demand only).
 *
 * Assets live under public/anim/ (produced by the art agent). Nothing here is
 * imported eagerly: ReplayStage requests the manifest only when a beat has a
 * matching spell/relic/creature candidate, and silently falls back to the CSS
 * FX when the manifest or atlas image is unavailable.
 * ========================================================================== */

export type FxAtlasKind = 'spell' | 'relic' | 'creature';

export interface FxAtlasFrame {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface FxAtlasSheet {
  kind: FxAtlasKind;
  id: string;
  name: string;
  /** Normalized lowercase match tokens (id, name, sprite without prefix). */
  tokens: string[];
  /** Image URL resolved against the manifest location. */
  src: string;
  frameWidth: number;
  frameHeight: number;
  frames: FxAtlasFrame[];
  fps: number;
}

export interface AnimAtlasManifest {
  sheets: FxAtlasSheet[];
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function asNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

export function normalizeFxToken(value: string): string {
  return value
    .toLowerCase()
    .replace(/^artifact:\s*/, '')
    .replace(/^(relic|spell|creature|family):\s*/, '')
    .replace(/^(anim|spe)_/, '')
    .replace(/[^a-z0-9]+/g, '');
}

function resolveAssetUrl(path: string, baseUrl: string): string {
  const clean = path.replace(/\\/g, '/');
  if (/^(https?:|data:|blob:)/i.test(clean)) return clean;
  if (clean.startsWith('/')) {
    // App is built with base './'; resolve public-root paths against the document base.
    if (typeof document !== 'undefined') {
      try {
        return new URL(clean.replace(/^\/+/, ''), document.baseURI).toString();
      } catch { /* fall through */ }
    }
    return clean.replace(/^\/+/, '');
  }
  if (/^\.?\//.test(clean)) return clean;
  try {
    return new URL(clean, baseUrl).toString();
  } catch {
    return clean;
  }
}

function kindFromString(raw: string): FxAtlasKind | null {
  const v = raw.toLowerCase();
  if (v.includes('spell') || v.includes('cast')) return 'spell';
  if (v.includes('relic')) return 'relic';
  if (v.includes('creature') || v.includes('summon') || v.includes('unit')) return 'creature';
  return null;
}

function framesFromRecord(raw: unknown, frameWidth: number, frameHeight: number): FxAtlasFrame[] {
  if (Array.isArray(raw)) {
    const out: FxAtlasFrame[] = [];
    for (const item of raw) {
      if (typeof item === 'number' && Number.isFinite(item)) {
        // numeric cell indexes are resolved by the caller once columns exist
        out.push({ x: item, y: 0, w: 0, h: 0 });
      } else if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>;
        const x = asNumber(rec.x) ?? 0;
        const y = asNumber(rec.y) ?? 0;
        const w = asNumber(rec.w) ?? asNumber(rec.width) ?? frameWidth;
        const h = asNumber(rec.h) ?? asNumber(rec.height) ?? frameHeight;
        out.push({ x, y, w, h });
      }
    }
    return out.map((f) => (
      f.w > 0 && f.h > 0 && !(f.y === 0 && f.x >= (frameWidth || Infinity) && (asNumber(raw) != null))
        ? f
        : f
    ));
  }
  return [];
}

function parseSheet(
  raw: unknown,
  baseUrl: string,
  fallbackKind?: FxAtlasKind,
): FxAtlasSheet | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  const kind = kindFromString(asString(rec.kind) || asString(rec.type) || asString(rec.key) || '') ?? fallbackKind ?? null;
  if (!kind) return null;
  const id = asString(rec.id) || asString(rec.sprite) || asString(rec.slug) || asString(rec.name);
  const name = asString(rec.name) || asString(rec.subject) || asString(rec.label) || asString(rec.sprite) || id;
  const srcPath = asString(rec.src) || asString(rec.url) || asString(rec.file) || asString(rec.image)
    || asString(rec.atlas) || asString(rec.path) || asString(rec.webp);
  if (!srcPath) return null;
  if (!/\.(png|webp|gif|avif|jpg|jpeg)(\?|$)/i.test(srcPath)) return null;
  const frameWidth = asNumber(rec.frameWidth) ?? asNumber(rec.frameW) ?? asNumber(rec.fw)
    ?? asNumber(rec.cellWidth) ?? asNumber(rec.cellPx) ?? 64;
  const frameHeight = asNumber(rec.frameHeight) ?? asNumber(rec.frameH) ?? asNumber(rec.fh)
    ?? asNumber(rec.cellHeight) ?? asNumber(rec.cellPx) ?? frameWidth;
  const fps = Math.max(1, Math.min(60, asNumber(rec.fps) ?? 14));
  if (!(frameWidth > 0) || !(frameHeight > 0)) return null;

  let frames: FxAtlasFrame[] = [];
  const framesRaw = rec.frames ?? rec.rects;
  if (Array.isArray(framesRaw) && framesRaw.length > 0) {
    if (typeof framesRaw[0] === 'number') {
      const colsRaw = asNumber(rec.columns) ?? asNumber(rec.cols) ?? asNumber(rec.framesPerRow);
      const imageW = asNumber(rec.imageWidth) ?? asNumber(rec.width) ?? null;
      const cols = colsRaw && colsRaw > 0 ? colsRaw : (imageW ? Math.floor(imageW / frameWidth) : framesRaw.length);
      const indices = framesRaw.filter((n): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0);
      frames = indices.map((idx) => ({
        x: (idx % Math.max(1, cols)) * frameWidth,
        y: Math.floor(idx / Math.max(1, cols)) * frameHeight,
        w: frameWidth,
        h: frameHeight,
      }));
    } else {
      frames = framesFromRecord(framesRaw, frameWidth, frameHeight);
    }
  }
  if (frames.length === 0) {
    const count = Math.max(1, Math.round(asNumber(rec.frameCount) ?? asNumber(rec.count) ?? asNumber(rec.framesCount) ?? 1));
    const cols = Math.max(1, Math.round(asNumber(rec.columns) ?? asNumber(rec.cols) ?? count));
    frames = Array.from({ length: count }, (_, i) => ({
      x: (i % cols) * frameWidth,
      y: Math.floor(i / cols) * frameHeight,
      w: frameWidth,
      h: frameHeight,
    }));
  }
  frames = frames.filter((f) => f.w > 0 && f.h > 0);
  if (frames.length === 0) return null;

  const extraTokens: string[] = [];
  for (const key of ['sprite', 'spellName', 'spell', 'relicName', 'relic', 'creatureName', 'creature', 'aliases', 'match']) {
    const v = rec[key];
    if (typeof v === 'string') extraTokens.push(v);
    else if (Array.isArray(v)) for (const item of v) if (typeof item === 'string') extraTokens.push(item);
  }
  const tokens = [...new Set([id, name, ...extraTokens].map(normalizeFxToken).filter(Boolean))];

  return {
    kind,
    id: id || name,
    name: name || id,
    tokens,
    src: resolveAssetUrl(srcPath, baseUrl),
    frameWidth,
    frameHeight,
    frames,
    fps,
  };
}

/** Normalize any manifest shape (public/anim/manifest.json or artifact manifest) to sheets. */
export function parseAnimAtlasManifest(raw: unknown, baseUrl: string): AnimAtlasManifest | null {
  if (!raw || typeof raw !== 'object') return null;
  const root = raw as Record<string, unknown>;
  const sheets: FxAtlasSheet[] = [];

  // Current public/anim/manifest.json: { atlases: { key: { url } }, sprites: { key: { category, atlas, frames:[[x,y,w,h]], fps, mapping } } }
  if (root.atlases && typeof root.atlases === 'object' && !Array.isArray(root.atlases)
    && root.sprites && typeof root.sprites === 'object' && !Array.isArray(root.sprites)) {
    const atlasMap = root.atlases as Record<string, unknown>;
    const spriteMap = root.sprites as Record<string, unknown>;
    const defaults = root.defaults && typeof root.defaults === 'object' ? root.defaults as Record<string, unknown> : {};
    const defaultFps = asNumber(defaults.fps) ?? 12;
    for (const [spriteKey, spriteVal] of Object.entries(spriteMap)) {
      if (!spriteVal || typeof spriteVal !== 'object') continue;
      const sprite = spriteVal as Record<string, unknown>;
      const kind = kindFromString(asString(sprite.category)) ?? kindFromString(asString(spriteKey));
      if (!kind) continue;
      const mapping = sprite.mapping && typeof sprite.mapping === 'object' ? sprite.mapping as Record<string, unknown> : null;
      if (!mapping) continue; // mapping null = documented graceful miss
      const atlasKey = asString(sprite.atlas);
      const atlas = atlasKey && atlasMap[atlasKey] && typeof atlasMap[atlasKey] === 'object'
        ? atlasMap[atlasKey] as Record<string, unknown>
        : null;
      const srcPath = atlas ? (asString(atlas.url) || asString(atlas.src) || asString(atlas.file)) : '';
      if (!srcPath) continue;
      const rawFrames = Array.isArray(sprite.frames) ? sprite.frames : [];
      const frames: FxAtlasFrame[] = [];
      for (const item of rawFrames) {
        if (Array.isArray(item) && item.length >= 4) {
          const [x, y, w, h] = item.map((v) => asNumber(v) ?? 0);
          if (w > 0 && h > 0) frames.push({ x, y, w, h });
        } else if (item && typeof item === 'object') {
          const rec = item as Record<string, unknown>;
          const x = asNumber(rec.x) ?? 0;
          const y = asNumber(rec.y) ?? 0;
          const w = asNumber(rec.w) ?? asNumber(rec.width) ?? 64;
          const h = asNumber(rec.h) ?? asNumber(rec.height) ?? 64;
          if (w > 0 && h > 0) frames.push({ x, y, w, h });
        }
      }
      if (frames.length === 0) continue;
      const mappingName = asString(mapping.name);
      const mappingId = asString(mapping.id);
      const rawTokens = [spriteKey, mappingName, mappingId];
      const tokens = [...new Set(rawTokens.map(normalizeFxToken).filter((t) => t.length >= 3))];
      if (tokens.length === 0) continue;
      const first = frames[0]!;
      sheets.push({
        kind,
        id: mappingId || spriteKey,
        name: mappingName || spriteKey,
        tokens,
        src: resolveAssetUrl(srcPath, baseUrl),
        frameWidth: first.w,
        frameHeight: first.h,
        frames,
        fps: Math.max(1, Math.min(60, asNumber(sprite.fps) ?? defaultFps)),
      });
    }
    if (sheets.length > 0) return { sheets };
  }

  const pushSheet = (item: unknown, rowKind?: FxAtlasKind) => {
    const sheet = parseSheet(item, baseUrl, rowKind);
    if (sheet) sheets.push(sheet);
  };

  const listKeys = ['sheets', 'atlases', 'entries', 'items', 'animations', 'sprites'];
  for (const key of listKeys) {
    const list = root[key];
    if (Array.isArray(list)) {
      for (const item of list) pushSheet(item);
    } else if (list && typeof list === 'object') {
      for (const [mapKey, item] of Object.entries(list as Record<string, unknown>)) {
        if (item && typeof item === 'object' && !('src' in (item as object)) && !('file' in (item as object)) && !('url' in (item as object)) && !('path' in (item as object))) {
          const rowKind = kindFromString(mapKey) ?? undefined;
          const nested = (item as Record<string, unknown>);
          for (const [nestedKey, nestedItem] of Object.entries(nested)) {
            if (nestedItem && typeof nestedItem === 'object') {
              pushSheet({ id: nestedKey, kind: rowKind, ...(nestedItem as object) }, rowKind);
            }
          }
        } else {
          const rowKind = kindFromString(mapKey) ?? undefined;
          pushSheet({ id: mapKey, ...(item && typeof item === 'object' ? item as object : { name: mapKey }) }, rowKind);
        }
      }
    }
  }

  // Artifact contact-sheet manifest shape: contactSheets.sheets[] with spread path.
  const contact = root.contactSheets as Record<string, unknown> | undefined;
  if (contact && Array.isArray(contact.sheets)) {
    for (const item of contact.sheets) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const sheetPath = asString(rec.sheetPath) || asString(rec.sheetWebp) || asString(rec.path) || asString(rec.sheet);
      const key = asString(rec.key);
      if (sheetPath) {
        pushSheet({
          ...rec,
          kind: key,
          src: sheetPath,
          frameWidth: asNumber(rec.frameWidth) ?? 96,
          frameHeight: asNumber(rec.frameHeight) ?? 96,
          frames: Array.isArray(rec.frames) ? rec.frames.map((_, i) => i) : undefined,
          columns: Array.isArray(rec.frames) ? rec.frames.length : undefined,
        });
      }
    }
  }

  if (sheets.length === 0) return null;
  return { sheets };
}

const MANIFEST_CANDIDATES = ['anim/manifest.json', './anim/manifest.json'];

let cachedManifest: Promise<AnimAtlasManifest | null> | null = null;

function defaultBaseUrl(): string {
  if (typeof document !== 'undefined' && document.baseURI) return document.baseURI;
  return typeof location !== 'undefined' ? location.href : 'http://localhost/';
}

/** Fetch the on-demand animation manifest. Returns null (graceful) when absent/unreadable. */
export function loadAnimAtlasManifest(fetchImpl: typeof fetch | null = typeof fetch !== 'undefined' ? fetch : null): Promise<AnimAtlasManifest | null> {
  if (cachedManifest) return cachedManifest;
  if (!fetchImpl) return Promise.resolve(null);
  cachedManifest = (async () => {
    const base = defaultBaseUrl();
    for (const candidate of MANIFEST_CANDIDATES) {
      const url = resolveAssetUrl(candidate, base);
      try {
        const res = await fetchImpl(url, { cache: 'force-cache' });
        if (!res.ok) continue;
        const json: unknown = await res.json();
        const parsed = parseAnimAtlasManifest(json, base);
        if (parsed) return parsed;
      } catch {
        // try next candidate / fall back to CSS FX
      }
    }
    return null;
  })();
  return cachedManifest;
}

/** Test-only: reset manifest cache. */
export function resetAnimAtlasManifestCache(): void {
  cachedManifest = null;
}

export interface FxSelectionContext {
  kind: string;
  spellName?: string | null;
  source?: string | null;
  actorName?: string | null;
  action?: string | null;
  actorCreatureId?: string | null;
}

export interface FxSelection {
  sheet: FxAtlasSheet;
  /** Extra match tokens used to target only matching events. */
  matchedToken: string;
}

/**
 * Pick the atlas sheet for a replay beat. Only real matching events qualify:
 * cast spell names for spell sheets, relic sources/procs for relic sheets,
 * summon/death/revive actor names for creature sheets.
 */
export function selectFxAtlasForBeat(
  manifest: AnimAtlasManifest | null | undefined,
  ctx: FxSelectionContext,
): FxSelection | null {
  if (!manifest || manifest.sheets.length === 0) return null;
  const kind = String(ctx.kind || '').toLowerCase();
  const wantKind: FxAtlasKind | null = kind === 'cast'
    ? 'spell'
    : kind === 'summon' || kind === 'death' || kind === 'revive'
      ? 'creature'
      : kind === 'proc'
        ? 'relic'
        : null;

  const haystackRaw = [ctx.spellName, ctx.source, ctx.action, ctx.actorName].filter(Boolean).join(' ');
  const haystack = normalizeFxToken(haystackRaw);
  if (!haystack) return null;

  const isRelicBeat = /relic/i.test(ctx.source ?? '') || /relic/i.test(ctx.action ?? '') || /relic/i.test(ctx.spellName ?? '');

  // Relic procs can arrive as proc/other/cast beats with a Relic source: allow relic sheets.
  const tryKinds: FxAtlasKind[] = [];
  if (wantKind) tryKinds.push(wantKind);
  if (isRelicBeat && !tryKinds.includes('relic')) tryKinds.push('relic');

  let best: { sheet: FxAtlasSheet; matchedToken: string; rank: number } | null = null;
  for (const tryKind of tryKinds) {
    const kindSheets = manifest.sheets.filter((s) => s.kind === tryKind);
    for (const sheet of kindSheets) {
      for (const token of sheet.tokens) {
        if (token.length < 3 || !haystack.includes(token)) continue;
        const exact = haystack === token ? 1000 : 0;
        const rank = exact + token.length;
        if (!best || rank > best.rank) best = { sheet, matchedToken: token, rank };
      }
    }
  }
  return best ? { sheet: best.sheet, matchedToken: best.matchedToken } : null;
}

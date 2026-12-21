import LZString from 'lz-string';
import type { AppData, Build, DataIndexes } from './types';
import type { SimOptions } from './sim/types';
import { normalizeSimOptions } from './sim/settings';
import { decodeBuild, encodeBuild } from './codec';
import {
  formatCompareKey,
  normalizeCompareKeys,
  parseCompareSearch,
  serializeCompareSearch,
  type CompareEntry,
} from './compare';

export const COMPARE_SHARE_VERSION = 1;
export const COMPARE_PICK_PARAM = 'b';
export const COMPARE_SETTINGS_PARAM = 's';
export const COMPARE_EMBEDDED_PARAM = 'sc';
/** Prefix for synthetic saved-build ids carried inside a compare share link payload. */
export const EMBEDDED_BUILD_PREFIX = 'embed_';

// ---------------------------------------------------------------------------
// Query extraction (full URL, hash-router URL or bare query — without touching `+`)
// ---------------------------------------------------------------------------

function rawQueryOf(input: string): string {
  const s = typeof input === 'string' ? input.trim() : '';
  if (!s) return '';
  const hashIdx = s.indexOf('#');
  if (hashIdx >= 0) {
    const hash = s.slice(hashIdx + 1);
    const hashQuestion = hash.indexOf('?');
    if (hashQuestion >= 0) return hash.slice(hashQuestion + 1);
    const beforeHash = s.slice(0, hashIdx);
    const beforeQuestion = beforeHash.indexOf('?');
    if (beforeQuestion >= 0) return beforeHash.slice(beforeQuestion + 1);
    // Bare hash query such as `#b=...`
    const m = hash.match(/^([?&])?(b|s|sc)=/);
    return m ? hash.replace(/^\?/, '') : '';
  }
  const question = s.indexOf('?');
  return question >= 0 ? s.slice(question + 1) : s;
}

interface RawParam {
  present: boolean;
  /** Raw (still URI-encoded) value without decoding `+` as space (LZString URI alphabet uses `+`). */
  value: string;
}

function readRawParam(search: string, name: string): RawParam {
  const query = rawQueryOf(search);
  if (!query) return { present: false, value: '' };
  for (const part of query.split('&')) {
    if (!part) continue;
    const eq = part.indexOf('=');
    const rawKey = eq >= 0 ? part.slice(0, eq) : part;
    let key = rawKey;
    try {
      key = decodeURIComponent(rawKey.replace(/\+/g, '%20'));
    } catch {
      // keep raw key
    }
    if (key.trim() !== name) continue;
    return { present: true, value: eq >= 0 ? part.slice(eq + 1) : '' };
  }
  return { present: false, value: '' };
}

// ---------------------------------------------------------------------------
// Settings snapshot
// ---------------------------------------------------------------------------

/** Compact URL-safe settings snapshot (normalized SimOptions, LZString compressed). */
export function encodeCompareSettings(options: SimOptions | null | undefined): string {
  if (!options) return '';
  try {
    return LZString.compressToEncodedURIComponent(JSON.stringify(normalizeSimOptions(options)));
  } catch {
    return '';
  }
}

/** Decode a settings snapshot. Returns null when missing/corrupt/not a settings object. */
export function decodeCompareSettings(raw: unknown): SimOptions | null {
  if (typeof raw !== 'string') return null;
  let text = raw.trim();
  if (!text) return null;
  const candidates: string[] = [text];
  if (text.includes('%')) {
    try {
      const decoded = decodeURIComponent(text);
      if (decoded && decoded !== text) candidates.unshift(decoded);
    } catch {
      // keep raw candidate
    }
  }
  for (const candidate of candidates) {
    let json: string | null = null;
    try {
      json = LZString.decompressFromEncodedURIComponent(candidate);
    } catch {
      json = null;
    }
    if (!json) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(json);
    } catch {
      continue;
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
    return normalizeSimOptions(parsed);
  }
  return null;
}

// ---------------------------------------------------------------------------
// Embedded saved builds (share codes)
// ---------------------------------------------------------------------------

export function embeddedBuildId(index: number): string {
  return `${EMBEDDED_BUILD_PREFIX}${index}`;
}

interface EmbeddedPayloadItem {
  ref?: unknown;
  code?: unknown;
  name?: unknown;
}

/**
 * Encode saved builds as compact share codes so a compare link can include local builds.
 * Returns '' for an empty/invalid list.
 */
export function encodeCompareEmbeddedBuilds(builds: Build[] | null | undefined): string {
  if (!Array.isArray(builds) || builds.length === 0) return '';
  try {
    const items: { ref: string; code: string; name: string }[] = [];
    for (let i = 0; i < builds.length && items.length < 6; i += 1) {
      const build = builds[i];
      if (!build || typeof build !== 'object') continue;
      const code = encodeBuild(build);
      if (!code) continue;
      items.push({ ref: embeddedBuildId(items.length), code, name: String(build.name || 'Saved build').slice(0, 120) });
    }
    if (items.length === 0) return '';
    return LZString.compressToEncodedURIComponent(JSON.stringify({ v: COMPARE_SHARE_VERSION, builds: items }));
  } catch {
    return '';
  }
}

export interface DecodedEmbeddedBuilds {
  builds: Build[];
  failed: number;
}

/**
 * Decode embedded saved builds. Each decoded build gets a deterministic id (`embed_0`, `embed_1`, …)
 * matching its `mine:embed_N` pick key; `originSharedId` is preserved by the build codec.
 */
export function decodeCompareEmbeddedBuilds(
  raw: unknown,
  data?: AppData,
  index?: DataIndexes,
): DecodedEmbeddedBuilds {
  if (typeof raw !== 'string') return { builds: [], failed: 0 };
  let text = raw.trim();
  if (!text) return { builds: [], failed: 0 };
  if (text.includes('%')) {
    try {
      const decoded = decodeURIComponent(text);
      if (decoded) text = decoded;
    } catch {
      // keep raw
    }
  }
  let json: string | null = null;
  try {
    json = LZString.decompressFromEncodedURIComponent(text);
  } catch {
    json = null;
  }
  if (!json) return { builds: [], failed: 1 };
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return { builds: [], failed: 1 };
  }
  if (!parsed || typeof parsed !== 'object') return { builds: [], failed: 1 };
  const rawItems: unknown[] = Array.isArray(parsed)
    ? parsed
    : Array.isArray((parsed as { builds?: unknown }).builds)
      ? (parsed as { builds: unknown[] }).builds
      : [];
  if (rawItems.length === 0) return { builds: [], failed: 0 };

  const builds: Build[] = [];
  const seenIds = new Set<string>();
  let failed = 0;
  for (let i = 0; i < rawItems.length && builds.length < 6; i += 1) {
    const item = rawItems[i];
    let code = '';
    let name = '';
    let ref = '';
    if (typeof item === 'string') {
      code = item;
    } else if (item && typeof item === 'object') {
      const obj = item as EmbeddedPayloadItem;
      if (typeof obj.code === 'string') code = obj.code;
      if (typeof obj.name === 'string') name = obj.name;
      if (typeof obj.ref === 'string') ref = obj.ref.trim();
    }
    if (!code) {
      failed += 1;
      continue;
    }
    try {
      const decoded = decodeBuild(code, data, index);
      if (!decoded.build) {
        failed += 1;
        continue;
      }
      // Preserve the payload ref (`embed_N`) so a corrupt sibling doesn't shift surviving pick keys.
      let id = /^embed_\d{1,2}$/.test(ref) && !seenIds.has(ref) ? ref : embeddedBuildId(builds.length);
      while (seenIds.has(id)) id = embeddedBuildId(seenIds.size);
      seenIds.add(id);
      builds.push({
        ...decoded.build,
        id,
        name: name.trim() || decoded.build.name || 'Saved build',
      });
    } catch {
      failed += 1;
    }
  }
  return { builds, failed };
}

// ---------------------------------------------------------------------------
// Compose / parse compare URLs
// ---------------------------------------------------------------------------

export interface CompareLinkOptions {
  /** Simulator settings snapshot to embed in the link (omitted when null/undefined). */
  settings?: SimOptions | null;
  /** Saved builds to embed as share codes (referenced via `mine:embed_N` picks). */
  embedded?: Build[] | null;
}

/**
 * Compose a canonical compare query string from picks + optional settings/embedded builds.
 * Always emits `b=` (even when picks is empty, so an intentionally empty tray round-trips).
 */
export function buildCompareSearch(picks: string[], opts: CompareLinkOptions = {}): string {
  const base = serializeCompareSearch(picks);
  const parts: string[] = [base ? base.slice(1) : `${COMPARE_PICK_PARAM}=`];
  const settings = opts.settings ? encodeCompareSettings(opts.settings) : '';
  if (settings) parts.push(`${COMPARE_SETTINGS_PARAM}=${settings}`);
  const embedded = opts.embedded && opts.embedded.length > 0 ? encodeCompareEmbeddedBuilds(opts.embedded) : '';
  if (embedded) parts.push(`${COMPARE_EMBEDDED_PARAM}=${embedded}`);
  return `?${parts.join('&')}`;
}

/**
 * Build a hash-router navigation target for Compare with picks + optional settings snapshot.
 * Example: `/compare?b=mine:build_1,lib:shared:foo&s=...`
 * (For a build-scoped workspace pass `{ route: '/build/<id>/compare' }`.)
 */
export function buildComparePath(
  picks: string[],
  opts: CompareLinkOptions & { route?: string } = {},
): string {
  const route = typeof opts.route === 'string' && opts.route.startsWith('/') ? opts.route : '/compare';
  return `${route}${buildCompareSearch(picks, opts)}`;
}

export interface BuildCompareUrlOptions extends CompareLinkOptions {
  picks: string[];
  /** Hash-router route path. Defaults to `/compare`. */
  route?: string;
  /** Explicit base (for tests / non-window callers). Defaults to `window.location`. */
  origin?: string;
  pathname?: string;
}

/**
 * Build a full shareable Compare URL (`<origin><pathname>#/compare?b=...&s=...`).
 * Without explicit origin/pathname it uses `window.location` when available; in non-browser
 * environments it falls back to a hash-only target (`#/compare?...`).
 */
export function buildCompareUrl(opts: BuildCompareUrlOptions): string {
  const path = buildComparePath(opts.picks, opts);
  let origin = opts.origin;
  let pathname = opts.pathname;
  if (origin == null && typeof window !== 'undefined' && window.location) {
    origin = window.location.origin;
    pathname = pathname ?? window.location.pathname;
  }
  if (origin == null) return `#${path}`;
  return `${origin}${pathname ?? '/'}#${path}`;
}

// ---------------------------------------------------------------------------
// Share link analysis (shared-only by default)
// ---------------------------------------------------------------------------

export interface CompareShareEntryStatus {
  key: string;
  name: string;
  source: 'mine' | 'library';
  /** Whether this entry is part of the generated link. */
  included: boolean;
  /** 'shared' = linked to library record; 'embedded' = embedded share code; 'omitted' = local-only and left out. */
  status: 'shared' | 'embedded' | 'omitted';
  /** Pick key used in the link (differs from `key` for embedded saved builds). */
  linkKey: string | null;
}

export interface CompareShareLinkResult {
  url: string;
  search: string;
  picks: string[];
  included: CompareShareEntryStatus[];
  omittedLocal: CompareShareEntryStatus[];
  embedded: Build[];
  warnings: string[];
  linkedEntries: number;
}

export interface CompareShareLinkOptions {
  entries: CompareEntry[];
  /** Embed local saved builds as share codes. Defaults to false (shared-only links). */
  includeSaved?: boolean;
  /** Optional set of keys that are already embedded share-code copies (kept embedded automatically). */
  embeddedKeys?: Iterable<string>;
  settings?: SimOptions | null;
  route?: string;
  origin?: string;
  pathname?: string;
}

/**
 * Build a shareable Compare link v1.
 * - Shared (`lib:`) entries are always included as `lib:<id>`.
 * - Saved (`mine:`) entries are OMITTED by default and reported in `omittedLocal` + `warnings`;
 *   they are only included (as embedded share codes `mine:embed_N` + `sc=...`) when `includeSaved`
 *   is true or their key is listed in `embeddedKeys`.
 * - Settings snapshot is embedded as `s=...` when supplied.
 */
export function buildCompareShareLink(opts: CompareShareLinkOptions): CompareShareLinkResult {
  const includeSaved = opts.includeSaved === true;
  const preEmbedded = new Set<string>();
  for (const key of opts.embeddedKeys ?? []) {
    if (typeof key === 'string' && key.trim()) preEmbedded.add(key.trim());
  }
  const entries = Array.isArray(opts.entries) ? opts.entries : [];
  const picks: string[] = [];
  const included: CompareShareEntryStatus[] = [];
  const omittedLocal: CompareShareEntryStatus[] = [];
  const embedded: Build[] = [];
  const usedSharedIds = new Set<string>();

  for (const entry of entries) {
    if (!entry) continue;
    if (entry.source === 'library' && entry.record?.id) {
      const key = formatCompareKey('library', entry.record.id);
      if (!key || usedSharedIds.has(key)) continue;
      usedSharedIds.add(key);
      picks.push(key);
      included.push({ key: entry.key, name: entry.name, source: 'library', included: true, status: 'shared', linkKey: key });
      continue;
    }
    if (entry.source === 'mine' && entry.build) {
      const keepEmbedded = includeSaved || preEmbedded.has(entry.key);
      if (!keepEmbedded) {
        omittedLocal.push({ key: entry.key, name: entry.name, source: 'mine', included: false, status: 'omitted', linkKey: null });
        continue;
      }
      const ref = embeddedBuildId(embedded.length);
      const linkKey = formatCompareKey('mine', ref);
      embedded.push(entry.build);
      picks.push(linkKey);
      included.push({ key: entry.key, name: entry.name, source: 'mine', included: true, status: 'embedded', linkKey });
    }
  }

  const warnings: string[] = [];
  if (omittedLocal.length > 0) {
    const names = omittedLocal.map((item) => item.name).join(', ');
    warnings.push(
      `${omittedLocal.length} saved build${omittedLocal.length === 1 ? ' is' : 's are'} local-only and ${omittedLocal.length === 1 ? 'was' : 'were'} left out of this link: ${names}. Enable “Include saved builds” to embed them as share codes.`,
    );
  }
  if (entries.length === 0) warnings.push('No builds are selected to share.');
  else if (picks.length === 0) warnings.push('This link would not include any builds. Enable “Include saved builds” or add a shared build.');

  const search = buildCompareSearch(picks, { settings: opts.settings ?? null, embedded });
  const url = buildCompareUrl({
    picks,
    settings: opts.settings ?? null,
    embedded,
    route: opts.route ?? '/compare',
    origin: opts.origin,
    pathname: opts.pathname,
  });
  return { url, search, picks, included, omittedLocal, embedded, warnings, linkedEntries: picks.length };
}

// ---------------------------------------------------------------------------
// Parse compare location (picks + settings + embedded builds)
// ---------------------------------------------------------------------------

export interface ParsedCompareShare {
  /** Normalized picks from `b=` (may include `mine:embed_N` references). */
  picks: string[];
  /** True when a `b=` parameter is present in the URL (even if empty or malformed). */
  hasPicksParam: boolean;
  /** Raw `b=` value (still encoded) when present, for diagnostics. */
  rawPicks: string;
  hasSettingsParam: boolean;
  /** Decoded, normalized settings snapshot or null. */
  settings: SimOptions | null;
  /** True when `s=` is present but could not be decoded. */
  settingsInvalid: boolean;
  embeddedBuilds: Build[];
  embeddedFailed: number;
  hasEmbeddedParam: boolean;
}

/**
 * Parse picks, settings snapshot and embedded saved builds from a query string, hash-router URL
 * or full URL. `b=` accepts `mine:<id>` and `lib:<id>` (including `mine:embed_N` embedded builds).
 */
export function parseCompareShareLocation(
  search: string,
  data?: AppData,
  index?: DataIndexes,
): ParsedCompareShare {
  const bParam = readRawParam(search, COMPARE_PICK_PARAM);
  const picks = bParam.present ? parseCompareSearch(search) : [];
  const sParam = readRawParam(search, COMPARE_SETTINGS_PARAM);
  let settings: SimOptions | null = null;
  let settingsInvalid = false;
  if (sParam.present) {
    settings = decodeCompareSettings(sParam.value);
    settingsInvalid = settings === null;
  }
  const scParam = readRawParam(search, COMPARE_EMBEDDED_PARAM);
  let embeddedBuilds: Build[] = [];
  let embeddedFailed = 0;
  if (scParam.present && scParam.value) {
    const decoded = decodeCompareEmbeddedBuilds(scParam.value, data, index);
    embeddedBuilds = decoded.builds;
    embeddedFailed = decoded.failed;
  }
  return {
    picks: normalizeCompareKeys(picks),
    hasPicksParam: bParam.present,
    rawPicks: bParam.value,
    hasSettingsParam: sParam.present,
    settings,
    settingsInvalid,
    embeddedBuilds,
    embeddedFailed,
    hasEmbeddedParam: scParam.present,
  };
}

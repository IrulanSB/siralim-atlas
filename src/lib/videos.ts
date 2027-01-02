/**
 * Community videos: owner-curated Siralim Ultimate YouTube videos.
 *
 * - Public catalog: GET /v1/videos (live) with static fallback `data/videos.json`.
 * - Signed-in flagging: POST /v1/videos/:id/flag with the account bearer session.
 * - All network helpers never throw; failures resolve to null / [] / `{ ok: false }`.
 */
import {
  fetchWithTimeout, getIruApiBaseUrl, normalizeApiBaseUrl, type CacheStorage,
} from './iruApi';
import { loadAuthSession } from './accountApi';

export type VideoCategory = 'guides' | 'builds' | 'runs' | 'news' | 'community';

export interface CommunityVideo {
  id: string;
  title: string;
  creator: string;
  creatorUrl: string | null;
  description: string;
  category: VideoCategory;
  durationSeconds: number | null;
  recordedOn: string | null;
  tags: string[];
  addedAt: number;
  updatedAt: number;
}

export interface CommunityVideoSeries {
  /** YouTube playlist id (owner-curated series). */
  id: string;
  title: string;
  creator: string;
  creatorUrl: string | null;
  category: VideoCategory;
  description: string;
  /** Known playlist video count, or null when unknown. */
  videoCount: number | null;
  /** 11-character YouTube video id used for the real playlist thumbnail, or null. */
  thumbnailVideoId: string | null;
  /** ISO timestamp strings. */
  createdAt: string;
  updatedAt: string;
}

export interface VideoFlag {
  id: string;
  videoId?: string;
  accountId: string;
  accountName?: string | null;
  reason: string;
  note?: string | null;
  createdAt: number;
}

export interface AdminVideo extends CommunityVideo {
  flags: VideoFlag[];
}

export const VIDEO_CATEGORIES: { id: VideoCategory; label: string }[] = [
  { id: 'guides', label: 'Guides' },
  { id: 'builds', label: 'Builds & Combos' },
  { id: 'runs', label: 'Runs & Boss Fights' },
  { id: 'news', label: 'News & Trailers' },
  { id: 'community', label: 'Community' },
];

export const VIDEO_CATEGORY_LABEL: Record<VideoCategory, string> = {
  guides: 'Guides',
  builds: 'Builds & Combos',
  runs: 'Runs & Boss Fights',
  news: 'News & Trailers',
  community: 'Community',
};

export const VIDEO_FLAG_REASONS: { id: string; label: string }[] = [
  { id: 'outdated', label: 'Outdated' },
  { id: 'wrong-metadata', label: 'Wrong metadata' },
  { id: 'broken-link', label: 'Broken link' },
  { id: 'other', label: 'Other' },
];

export function isVideoCategory(v: unknown): v is VideoCategory {
  return typeof v === 'string' && VIDEO_CATEGORIES.some((category) => category.id === v);
}

// ---------------------------------------------------------------------------
// YouTube helpers
// ---------------------------------------------------------------------------

const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;

/** Strict 11-character YouTube video id validation. */
function isYouTubeId(value: unknown): value is string {
  return typeof value === 'string' && YOUTUBE_ID_RE.test(value);
}

/**
 * Extracts a strict 11-character YouTube video id from watch/shorts/embed/live/youtu.be
 * URLs or a bare id. Returns null for anything else.
 */
export function parseYouTubeId(input: string): string | null {
  if (typeof input !== 'string') return null;
  const text = input.trim();
  if (!text) return null;
  if (YOUTUBE_ID_RE.test(text)) return text;
  let candidate = text;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(candidate)) {
    if (!/^(?:www\.|m\.|music\.)?(?:youtube\.com|youtube-nocookie\.com|youtu\.be)\//i.test(candidate)) {
      return null;
    }
    candidate = `https://${candidate}`;
  }
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.hostname.toLowerCase().replace(/^(?:www|m|music)\./, '');
  const segments = url.pathname.split('/').filter(Boolean);
  let id: string | null = null;
  if (host === 'youtu.be') {
    id = segments[0] ?? null;
  } else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const first = (segments[0] ?? '').toLowerCase();
    if (first === 'watch') id = url.searchParams.get('v');
    else if (first === 'shorts' || first === 'embed' || first === 'live' || first === 'v') {
      id = segments[1] ?? null;
    }
  }
  return isYouTubeId(id) ? id : null;
}

export function youtubeWatchUrl(id: string): string {
  return `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`;
}

export function youtubeThumbnailUrl(id: string): string {
  return `https://i.ytimg.com/vi/${encodeURIComponent(id)}/hqdefault.jpg`;
}

/** Higher-resolution thumbnail (may not exist for every video; fall back to hqdefault). */
export function youtubeMaxThumbnailUrl(id: string): string {
  return `https://i.ytimg.com/vi/${encodeURIComponent(id)}/maxresdefault.jpg`;
}

export function youtubeEmbedUrl(id: string): string {
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0`;
}

// ---------------------------------------------------------------------------
// YouTube playlist helpers (owner-curated Series)
// ---------------------------------------------------------------------------

/** Playlist ids are longer than 11-character video ids (PL…, UU…, RD…, etc.). */
const YOUTUBE_PLAYLIST_ID_RE = /^[A-Za-z0-9_-]{12,80}$/;

export function isYouTubePlaylistId(value: unknown): value is string {
  return typeof value === 'string' && YOUTUBE_PLAYLIST_ID_RE.test(value);
}

/**
 * Extracts a YouTube playlist id from youtube.com/playlist?list=…, watch/embed/live links
 * carrying ?list=…, youtu.be links with ?list=…, or a bare playlist id. Null otherwise.
 */
export function parseYouTubePlaylistId(input: string): string | null {
  if (typeof input !== 'string') return null;
  const text = input.trim();
  if (!text) return null;
  if (YOUTUBE_PLAYLIST_ID_RE.test(text)) return text;
  let candidate = text;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(candidate)) {
    if (!/^(?:www\.|m\.|music\.)?(?:youtube\.com|youtube-nocookie\.com|youtu\.be)\//i.test(candidate)) {
      return null;
    }
    candidate = `https://${candidate}`;
  }
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.hostname.toLowerCase().replace(/^(?:www|m|music)\./, '');
  if (host !== 'youtube.com' && host !== 'youtube-nocookie.com' && host !== 'youtu.be') return null;
  const list = url.searchParams.get('list');
  return isYouTubePlaylistId(list) ? list : null;
}

export function youtubePlaylistUrl(id: string): string {
  return `https://www.youtube.com/playlist?list=${encodeURIComponent(id)}`;
}

export function youtubePlaylistEmbedUrl(id: string): string {
  return `https://www.youtube-nocookie.com/embed/videoseries?list=${encodeURIComponent(id)}&autoplay=1&rel=0`;
}

export function formatVideoDuration(seconds: number | null | undefined): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) return '';
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${minutes}:${String(secs).padStart(2, '0')}`;
}

const VIDEO_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatVideoDate(value: string | null | undefined): string {
  if (typeof value !== 'string') return '';
  const text = value.trim();
  if (!text) return '';
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/.exec(text);
  if (iso) {
    const year = Number(iso[1]);
    const month = Number(iso[2]);
    const day = Number(iso[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) return '';
    const date = new Date(Date.UTC(year, month - 1, day));
    if (
      date.getUTCFullYear() !== year
      || date.getUTCMonth() !== month - 1
      || date.getUTCDate() !== day
    ) {
      return '';
    }
    return `${VIDEO_MONTHS[month - 1]} ${day}, ${year}`;
  }
  const parsed = new Date(text);
  if (!Number.isFinite(parsed.getTime())) return '';
  return `${VIDEO_MONTHS[parsed.getUTCMonth()]} ${parsed.getUTCDate()}, ${parsed.getUTCFullYear()}`;
}

// ---------------------------------------------------------------------------
// Normalization
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function normalizeTags(raw: unknown, max = 12): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const tag = item.trim();
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    out.push(tag);
    if (out.length >= max) break;
  }
  return out;
}

function toTimestamp(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return Math.floor(value);
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value.trim());
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return fallback;
}

function normalizeVideoRecord(raw: unknown): CommunityVideo | null {
  if (!isRecord(raw)) return null;
  const id = parseYouTubeId(typeof raw.id === 'string' ? raw.id : '');
  if (!id) return null;
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  const creator = typeof raw.creator === 'string' ? raw.creator.trim() : '';
  if (!title || !creator) return null;
  if (!isVideoCategory(raw.category)) return null;
  const creatorUrlRaw = typeof raw.creatorUrl === 'string' ? raw.creatorUrl.trim() : '';
  const creatorUrl = creatorUrlRaw && /^https?:\/\//i.test(creatorUrlRaw) ? creatorUrlRaw : null;
  const durationRaw = raw.durationSeconds;
  const durationSeconds = typeof durationRaw === 'number' && Number.isFinite(durationRaw) && durationRaw >= 0
    ? Math.min(Math.floor(durationRaw), 24 * 60 * 60)
    : null;
  const recordedOn = typeof raw.recordedOn === 'string' && raw.recordedOn.trim()
    ? raw.recordedOn.trim()
    : null;
  const addedAt = toTimestamp(raw.addedAt);
  const updatedAt = toTimestamp(raw.updatedAt, addedAt);
  return {
    id,
    title,
    creator,
    creatorUrl,
    description: typeof raw.description === 'string' ? raw.description.trim() : '',
    category: raw.category,
    durationSeconds,
    recordedOn,
    tags: normalizeTags(raw.tags),
    addedAt,
    updatedAt,
  };
}

/** Parses a raw list or `{ videos: [...] }` payload into valid, de-duplicated videos; null when invalid. */
function parseVideosList(raw: unknown): CommunityVideo[] | null {
  const list = Array.isArray(raw)
    ? raw
    : isRecord(raw) && Array.isArray(raw.videos)
      ? raw.videos
      : null;
  if (!list) return null;
  const out: CommunityVideo[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    const video = normalizeVideoRecord(item);
    if (!video || seen.has(video.id)) continue;
    seen.add(video.id);
    out.push(video);
  }
  return out;
}

/** Parses a raw payload into valid, de-duplicated videos; [] on invalid input. */
function parseVideosPayload(raw: unknown): CommunityVideo[] {
  return parseVideosList(raw) ?? [];
}

function normalizeSeriesTimestamp(value: unknown): string {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date.toISOString() : '';
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value.trim());
    return Number.isFinite(parsed) ? new Date(parsed).toISOString() : '';
  }
  return '';
}

/** Strictly normalizes one series row; returns null for invalid entries (never throws). */
export function normalizeVideoSeries(raw: unknown): CommunityVideoSeries | null {
  if (!isRecord(raw)) return null;
  const idRaw = typeof raw.id === 'string'
    ? raw.id.trim()
    : typeof raw.playlistId === 'string' ? raw.playlistId.trim() : '';
  if (!isYouTubePlaylistId(idRaw)) return null;
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  const creator = typeof raw.creator === 'string' ? raw.creator.trim() : '';
  if (!title || !creator) return null;
  if (!isVideoCategory(raw.category)) return null;
  const creatorUrlRaw = typeof raw.creatorUrl === 'string' ? raw.creatorUrl.trim() : '';
  let creatorUrl: string | null = null;
  if (creatorUrlRaw && /^https?:\/\//i.test(creatorUrlRaw)) {
    try {
      const parsed = new URL(creatorUrlRaw);
      creatorUrl = parsed.protocol === 'https:' || parsed.protocol === 'http:' ? creatorUrlRaw : null;
    } catch {
      creatorUrl = null;
    }
  }
  const countRaw = raw.videoCount;
  const videoCount = typeof countRaw === 'number' && Number.isFinite(countRaw) && countRaw >= 0
    ? Math.min(Math.floor(countRaw), 100000)
    : null;
  const thumbRaw = typeof raw.thumbnailVideoId === 'string' ? raw.thumbnailVideoId.trim() : '';
  const thumbnailVideoId = thumbRaw && isYouTubeId(thumbRaw) ? thumbRaw : null;
  return {
    id: idRaw,
    title,
    creator,
    creatorUrl,
    category: raw.category,
    description: typeof raw.description === 'string' ? raw.description.trim() : '',
    videoCount,
    thumbnailVideoId,
    createdAt: normalizeSeriesTimestamp(raw.createdAt),
    updatedAt: normalizeSeriesTimestamp(raw.updatedAt),
  };
}

/** Parses a series array or `{ series: [...] }` payload; invalid/missing input → []. */
export function parseVideoSeriesList(raw: unknown): CommunityVideoSeries[] {
  const list = Array.isArray(raw)
    ? raw
    : isRecord(raw) && Array.isArray(raw.series)
      ? raw.series
      : null;
  if (!list) return [];
  const out: CommunityVideoSeries[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    const series = normalizeVideoSeries(item);
    if (!series || seen.has(series.id)) continue;
    seen.add(series.id);
    out.push(series);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Fetchers
// ---------------------------------------------------------------------------

export const DEFAULT_VIDEOS_TIMEOUT_MS = 4500;
export const VIDEO_FLAG_TIMEOUT_MS = 8000;

export interface VideoRequestOptions {
  apiBaseUrl?: string | null;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  /** App base for static fallback files (defaults to import.meta.env.BASE_URL). */
  baseUrl?: string;
}

export interface VideoFlagOptions {
  apiBaseUrl?: string | null;
  fetchImpl?: typeof fetch;
  storage?: CacheStorage | null;
  now?: () => number;
  timeoutMs?: number;
}

async function resolveVideoApiBase(options: Pick<VideoRequestOptions, 'apiBaseUrl' | 'fetchImpl' | 'timeoutMs'>): Promise<string> {
  if (options.apiBaseUrl !== undefined) return normalizeApiBaseUrl(options.apiBaseUrl ?? '');
  try {
    if (options.fetchImpl) {
      return await getIruApiBaseUrl({
        fetchImpl: options.fetchImpl,
        timeoutMs: options.timeoutMs ?? DEFAULT_VIDEOS_TIMEOUT_MS,
        force: true,
      });
    }
    return await getIruApiBaseUrl();
  } catch {
    return '';
  }
}

export interface VideoCatalog {
  videos: CommunityVideo[];
  series: CommunityVideoSeries[];
}

export interface VideoCatalogResult extends VideoCatalog {
  source: 'live' | 'fallback' | 'none';
}

/**
 * GET /v1/videos — live catalog. Returns `{videos, series}` for a valid response
 * (including valid empty ones, and old Workers without `series`); returns null only
 * when disabled, unreachable, non-OK or the videos payload is invalid.
 */
export async function fetchLiveVideos(options: VideoRequestOptions = {}): Promise<VideoCatalog | null> {
  const base = await resolveVideoApiBase(options);
  if (!base) return null;
  let response: Response;
  try {
    response = await fetchWithTimeout(
      `${base}/v1/videos`,
      { method: 'GET', cache: 'no-store', headers: { Accept: 'application/json' } },
      options.timeoutMs ?? DEFAULT_VIDEOS_TIMEOUT_MS,
      options.fetchImpl,
    );
  } catch {
    return null;
  }
  if (!response.ok) return null;
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    return null;
  }
  if (Array.isArray(body)) {
    const videos = parseVideosList(body);
    return videos ? { videos, series: [] } : null;
  }
  if (!isRecord(body) || body.ok === false) return null;
  const videos = parseVideosList(body.videos);
  if (!videos) return null;
  return { videos, series: parseVideoSeriesList(body.series) };
}

function normalizeAppBase(raw: string | undefined): string {
  let base = raw;
  if (base === undefined) {
    try {
      base = import.meta.env?.BASE_URL;
    } catch {
      base = undefined;
    }
  }
  const trimmed = typeof base === 'string' && base.trim() ? base.trim() : './';
  return trimmed.endsWith('/') ? trimmed : `${trimmed}/`;
}

/** Loads the committed static fallback `data/videos.json`; `{videos: [], series: []}` on any error. */
export async function fetchFallbackVideos(options: VideoRequestOptions = {}): Promise<VideoCatalog> {
  const url = `${normalizeAppBase(options.baseUrl)}data/videos.json`;
  try {
    const response = await fetchWithTimeout(
      url,
      { method: 'GET', cache: 'no-store', headers: { Accept: 'application/json' } },
      options.timeoutMs ?? DEFAULT_VIDEOS_TIMEOUT_MS,
      options.fetchImpl,
    );
    if (!response.ok) return { videos: [], series: [] };
    const body: unknown = await response.json();
    return {
      videos: parseVideosPayload(body),
      series: parseVideoSeriesList(isRecord(body) ? body.series : null),
    };
  } catch {
    return { videos: [], series: [] };
  }
}

/**
 * Live catalog whenever the request succeeded (including a valid empty catalog),
 * otherwise the static fallback, otherwise none. A successful live response is used
 * as-is — an empty live list never resurrects fallback videos or fallback series.
 */
export async function fetchVideosWithFallback(
  options: VideoRequestOptions = {},
): Promise<VideoCatalogResult> {
  const live = await fetchLiveVideos(options);
  if (live !== null) return { videos: live.videos, series: live.series, source: 'live' };
  const fallback = await fetchFallbackVideos(options);
  if (fallback.videos.length > 0 || fallback.series.length > 0) {
    return { videos: fallback.videos, series: fallback.series, source: 'fallback' };
  }
  return { videos: [], series: [], source: 'none' };
}

// ---------------------------------------------------------------------------
// Signed-in flagging
// ---------------------------------------------------------------------------

function redact(text: string, token: string): string {
  if (!text || !token) return text;
  return text.split(token).join('[redacted]');
}

/**
 * Flags a video for owner review. Requires a signed-in account session; returns
 * `{ ok:false, error:'Sign in to flag a video', status:401 }` without a network call when signed out.
 */
export async function flagVideo(
  videoId: string,
  reason: string,
  note?: string,
  options: VideoFlagOptions = {},
): Promise<{ ok: boolean; error?: string; status?: number }> {
  const id = parseYouTubeId(typeof videoId === 'string' ? videoId : '');
  if (!id) return { ok: false, error: 'Invalid video.', status: 400 };
  const cleanReason = typeof reason === 'string' ? reason.trim() : '';
  if (!VIDEO_FLAG_REASONS.some((entry) => entry.id === cleanReason)) {
    return { ok: false, error: 'Choose a reason for the flag.', status: 400 };
  }
  const cleanNote = typeof note === 'string'
    ? note.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300)
    : '';
  let session: ReturnType<typeof loadAuthSession> = null;
  try {
    const storage = options.storage === undefined ? undefined : options.storage;
    session = loadAuthSession(storage, (options.now ?? Date.now)());
  } catch {
    session = null;
  }
  if (!session || !session.token) {
    return { ok: false, error: 'Sign in to flag a video', status: 401 };
  }
  const base = await resolveVideoApiBase(options);
  if (!base) {
    return { ok: false, error: 'Video flagging is unavailable right now.', status: 0 };
  }
  const payload: Record<string, unknown> = { reason: cleanReason };
  if (cleanNote) payload.note = cleanNote;
  let response: Response;
  try {
    response = await fetchWithTimeout(
      `${base}/v1/videos/${encodeURIComponent(id)}/flag`,
      {
        method: 'POST',
        cache: 'no-store',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.token}`,
        },
        body: JSON.stringify(payload),
      },
      options.timeoutMs ?? VIDEO_FLAG_TIMEOUT_MS,
      options.fetchImpl,
    );
  } catch (err) {
    const timedOut = /timed out|abort/i.test(err instanceof Error ? err.message : '');
    return {
      ok: false,
      error: timedOut
        ? 'The request timed out. Try again.'
        : 'Could not reach the server. Check your connection and try again.',
      status: 0,
    };
  }
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  const bodyFailed = isRecord(body) && body.ok === false;
  if (response.ok && !bodyFailed) {
    return { ok: true, status: response.status };
  }
  const record = isRecord(body) ? body : {};
  const serverMessage = typeof record.message === 'string' && record.message.trim()
    ? redact(record.message.trim(), session.token).slice(0, 300)
    : '';
  const serverError = typeof record.error === 'string' && record.error.trim()
    ? redact(record.error.trim(), session.token).slice(0, 120)
    : '';
  let error = serverMessage;
  if (!error) {
    if (response.status === 401) error = 'Sign in again to flag a video.';
    else if (response.status === 404) error = 'Video not found.';
    else if (response.status === 429) error = 'Too many flag requests. Try again later.';
    else if (response.status >= 500) error = 'Service unavailable. Try again shortly.';
    else error = serverError || `Request failed (HTTP ${response.status}).`;
  }
  return { ok: false, error, status: response.status };
}

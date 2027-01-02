/**
 * Pure selection helpers for the Videos hub, watch page and homepage section.
 * Every function is deterministic so SSR tests and the async UI share one model.
 */
import {
  VIDEO_CATEGORIES, formatVideoDate, formatVideoDuration, isVideoCategory, parseYouTubeId,
  type CommunityVideo, type CommunityVideoSeries, type VideoCategory,
} from '../../lib/videos';

export type VideoSource = 'live' | 'fallback' | 'none';
export type VideosFeedStatus = 'loading' | 'ready' | 'error';
export type VideoWatchState = 'loading' | 'error' | 'not-found' | 'ready';

export const HOME_VIDEO_SHELF_LIMIT = 5;
export const VIDEO_SHELF_CARD_LIMIT = 4;
export const RELATED_VIDEO_LIMIT = 6;

export interface VideoShelf {
  category: VideoCategory;
  label: string;
  total: number;
  videos: CommunityVideo[];
}

function parseTimeMs(raw: string | null | undefined): number {
  if (!raw) return 0;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : 0;
}

function addedAtMs(video: CommunityVideo): number {
  return typeof video.addedAt === 'number' && Number.isFinite(video.addedAt) ? video.addedAt : 0;
}

/** Newest-added key: added timestamp (used for Featured and shelf order). */
export function videoSortTime(video: CommunityVideo): number {
  return addedAtMs(video);
}

/** Newest-added first: `addedAt` desc, tie-break `recordedOn` desc, then title/id. */
export function compareVideosNewest(a: CommunityVideo, b: CommunityVideo): number {
  const byAdded = addedAtMs(b) - addedAtMs(a);
  if (byAdded !== 0) return byAdded;
  const byRecorded = parseTimeMs(b.recordedOn) - parseTimeMs(a.recordedOn);
  if (byRecorded !== 0) return byRecorded;
  const byTitle = a.title.localeCompare(b.title);
  if (byTitle !== 0) return byTitle;
  return a.id.localeCompare(b.id);
}

export function sortVideosNewest(videos: readonly CommunityVideo[]): CommunityVideo[] {
  return [...videos].sort(compareVideosNewest);
}

/** 32-bit FNV-1a hash (stable across platforms, used for deterministic date-keyed picks). */
export function fnv1aHash(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** UTC day key (YYYY-MM-DD) used to rotate the Featured pick daily. */
export function featuredDateKey(now: number = Date.now()): string {
  const ms = Number.isFinite(now) ? now : Date.now();
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * Deterministic rotating Featured pick: the pool is sorted by id (order-independent),
 * hashed from the UTC date key so the choice is stable all day and rotates daily.
 * Series are not eligible. Empty list → null.
 */
export function featuredVideo(
  videos: readonly CommunityVideo[],
  now: number = Date.now(),
): CommunityVideo | null {
  if (videos.length === 0) return null;
  const pool = [...videos].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const index = fnv1aHash(featuredDateKey(now)) % pool.length;
  return pool[index] ?? null;
}

export function parseVideoCategory(raw: string | null | undefined): VideoCategory | null {
  const value = (raw ?? '').trim().toLowerCase();
  return isVideoCategory(value) ? value : null;
}

export function videoCategoryCounts(videos: readonly CommunityVideo[]): Record<VideoCategory, number> {
  const counts = {
    guides: 0, builds: 0, runs: 0, news: 0, community: 0,
  } as Record<VideoCategory, number>;
  for (const video of videos) {
    if (isVideoCategory(video.category)) counts[video.category] += 1;
  }
  return counts;
}

export interface CategoryShelfOptions {
  maxShelves?: number;
  maxCards?: number;
  /** Keep categories even when they have no cards (homepage shows an honest empty line). */
  includeEmpty?: boolean;
  /** Video id excluded from every shelf (Featured stays out of its category shelf). */
  excludeId?: string | null;
}

export function categoryShelves(
  videos: readonly CommunityVideo[],
  options: CategoryShelfOptions = {},
): VideoShelf[] {
  const maxShelves = options.maxShelves ?? VIDEO_CATEGORIES.length;
  const maxCards = options.maxCards ?? VIDEO_SHELF_CARD_LIMIT;
  const excludeId = options.excludeId ?? null;
  const sorted = sortVideosNewest(videos);
  const shelves: VideoShelf[] = [];
  for (const category of VIDEO_CATEGORIES) {
    if (shelves.length >= maxShelves) break;
    const all = sorted.filter((video) => video.category === category.id);
    const items = excludeId ? all.filter((video) => video.id !== excludeId) : all;
    if (items.length === 0 && !options.includeEmpty) continue;
    shelves.push({
      category: category.id,
      label: category.label,
      total: all.length,
      videos: items.slice(0, Math.max(0, maxCards)),
    });
  }
  return shelves;
}

/**
 * All five categories in canonical order, up to four cards each, with Featured excluded
 * (no duplicate card). Empty categories stay present with an empty `videos` list.
 */
export function homeVideoShelves(
  videos: readonly CommunityVideo[],
  featuredId?: string | null,
): VideoShelf[] {
  const exclude = featuredId === undefined ? featuredVideo(videos)?.id ?? null : featuredId;
  return categoryShelves(videos, {
    maxShelves: HOME_VIDEO_SHELF_LIMIT,
    maxCards: VIDEO_SHELF_CARD_LIMIT,
    includeEmpty: true,
    excludeId: exclude,
  });
}

/** Every non-empty category in canonical order, up to four cards each, Featured excluded. */
export function hubVideoShelves(
  videos: readonly CommunityVideo[],
  featuredId?: string | null,
): VideoShelf[] {
  const exclude = featuredId === undefined ? featuredVideo(videos)?.id ?? null : featuredId;
  return categoryShelves(videos, {
    maxShelves: VIDEO_CATEGORIES.length,
    maxCards: VIDEO_SHELF_CARD_LIMIT,
    includeEmpty: false,
    excludeId: exclude,
  });
}

export function filterVideosByCategory(
  videos: readonly CommunityVideo[], category: VideoCategory | null,
): CommunityVideo[] {
  const sorted = sortVideosNewest(videos);
  return category ? sorted.filter((video) => video.category === category) : sorted;
}

export function relatedVideos(
  videos: readonly CommunityVideo[], current: Pick<CommunityVideo, 'id' | 'category'>, limit = RELATED_VIDEO_LIMIT,
): CommunityVideo[] {
  const cap = Math.max(0, Math.floor(limit));
  if (cap === 0) return [];
  return sortVideosNewest(videos)
    .filter((video) => video.id !== current.id && video.category === current.category)
    .slice(0, cap);
}

/** True when the video carries an "Official" tag (case-insensitive, trimmed). */
export function isOfficialVideo(video: Pick<CommunityVideo, 'tags'>): boolean {
  return (video.tags ?? []).some(
    (tag) => typeof tag === 'string' && tag.trim().toLowerCase() === 'official',
  );
}

export function videoTags(video: Pick<CommunityVideo, 'tags'>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of video.tags ?? []) {
    const tag = String(raw ?? '').trim();
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    out.push(tag);
  }
  return out;
}

/** Recorded date when known; otherwise the added date (cards only). */
export function videoDateLabel(video: CommunityVideo): string {
  const recorded = formatVideoDate(video.recordedOn);
  if (recorded) return recorded;
  const added = addedAtMs(video);
  return added > 0 ? formatVideoDate(new Date(added).toISOString()) : '';
}

/** Recorded date only (watch page metadata stays honest when unrecorded). */
export function videoRecordedDateLabel(video: CommunityVideo): string {
  return formatVideoDate(video.recordedOn);
}

export function videoDurationLabel(video: Pick<CommunityVideo, 'durationSeconds'>): string {
  return formatVideoDuration(video.durationSeconds);
}

export function videoWatchPath(id: string): string {
  return `/videos/watch/${encodeURIComponent(id)}`;
}

export function videoCategoryPath(category: VideoCategory): string {
  return `/videos?category=${category}`;
}

export function normalizeVideoId(raw: string | null | undefined): string {
  const text = (raw ?? '').trim();
  if (!text) return '';
  let decoded = text;
  try {
    decoded = decodeURIComponent(text);
  } catch {
    decoded = text;
  }
  return parseYouTubeId(decoded) ?? decoded;
}

export function resolveWatchVideo(
  videos: readonly CommunityVideo[], videoId: string | null | undefined,
): CommunityVideo | null {
  const id = normalizeVideoId(videoId);
  if (!id) return null;
  return videos.find((video) => video.id === id) ?? null;
}

export function watchPageState(status: VideosFeedStatus, video: CommunityVideo | null): VideoWatchState {
  if (status === 'loading') return 'loading';
  if (status === 'error') return 'error';
  return video ? 'ready' : 'not-found';
}

// ---------------------------------------------------------------------------
// Series helpers (owner-curated YouTube playlists)
// ---------------------------------------------------------------------------

function seriesTimestamp(series: CommunityVideoSeries): number {
  const a = Date.parse(series.createdAt || '');
  const b = Date.parse(series.updatedAt || '');
  return Math.max(Number.isFinite(a) ? a : 0, Number.isFinite(b) ? b : 0);
}

/** Newest series first (`createdAt`/`updatedAt` desc, then title/id asc); never mutates input. */
export function sortSeriesNewest(series: readonly CommunityVideoSeries[]): CommunityVideoSeries[] {
  return [...series].sort((a, b) => {
    const byTime = seriesTimestamp(b) - seriesTimestamp(a);
    if (byTime !== 0) return byTime;
    const byTitle = a.title.localeCompare(b.title);
    if (byTitle !== 0) return byTitle;
    if (a.id === b.id) return 0;
    return a.id < b.id ? -1 : 1;
  });
}

export function seriesPath(id: string): string {
  return `/videos/series/${encodeURIComponent(id)}`;
}

export function normalizeSeriesId(raw: string | null | undefined): string {
  const text = (raw ?? '').trim();
  if (!text) return '';
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

export function resolveVideoSeries(
  series: readonly CommunityVideoSeries[], seriesId: string | null | undefined,
): CommunityVideoSeries | null {
  const id = normalizeSeriesId(seriesId);
  if (!id) return null;
  return series.find((entry) => entry.id === id) ?? null;
}

export function seriesPageState(
  status: VideosFeedStatus, series: CommunityVideoSeries | null,
): VideoWatchState {
  if (status === 'loading') return 'loading';
  if (status === 'error') return 'error';
  return series ? 'ready' : 'not-found';
}

/** `N videos` only when the count is known (null/unknown → ''). */
export function seriesVideoCountLabel(series: Pick<CommunityVideoSeries, 'videoCount'>): string {
  const count = series.videoCount;
  if (typeof count !== 'number' || !Number.isFinite(count) || count < 0) return '';
  const n = Math.floor(count);
  return `${n.toLocaleString('en-US')} video${n === 1 ? '' : 's'}`;
}

/** Same-category videos for a series page (series itself is not a video). */
export function relatedVideosForSeries(
  videos: readonly CommunityVideo[], series: Pick<CommunityVideoSeries, 'id' | 'category'>, limit = RELATED_VIDEO_LIMIT,
): CommunityVideo[] {
  const cap = Math.max(0, Math.floor(limit));
  if (cap === 0) return [];
  return sortVideosNewest(videos)
    .filter((video) => video.category === series.category)
    .slice(0, cap);
}

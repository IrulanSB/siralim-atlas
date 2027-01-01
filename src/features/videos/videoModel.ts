/**
 * Pure selection helpers for the Videos hub, watch page and homepage section.
 * Every function is deterministic so SSR tests and the async UI share one model.
 */
import {
  VIDEO_CATEGORIES, formatVideoDate, formatVideoDuration, isVideoCategory, parseYouTubeId,
  type CommunityVideo, type VideoCategory,
} from '../../lib/videos';

export type VideoSource = 'live' | 'fallback' | 'none';
export type VideosFeedStatus = 'loading' | 'ready' | 'error';
export type VideoWatchState = 'loading' | 'error' | 'not-found' | 'ready';

export const HOME_VIDEO_SHELF_LIMIT = 3;
export const VIDEO_SHELF_CARD_LIMIT = 4;
export const RELATED_VIDEO_LIMIT = 6;

export interface VideoShelf {
  category: VideoCategory;
  label: string;
  description: string;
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

/** Newest-first key: recorded date when known, otherwise the added timestamp. */
export function videoSortTime(video: CommunityVideo): number {
  const recorded = parseTimeMs(video.recordedOn);
  return recorded > 0 ? recorded : addedAtMs(video);
}

export function compareVideosNewest(a: CommunityVideo, b: CommunityVideo): number {
  const byDate = videoSortTime(b) - videoSortTime(a);
  if (byDate !== 0) return byDate;
  const byAdded = addedAtMs(b) - addedAtMs(a);
  if (byAdded !== 0) return byAdded;
  const byTitle = a.title.localeCompare(b.title);
  if (byTitle !== 0) return byTitle;
  return a.id.localeCompare(b.id);
}

export function sortVideosNewest(videos: readonly CommunityVideo[]): CommunityVideo[] {
  return [...videos].sort(compareVideosNewest);
}

export function featuredVideo(videos: readonly CommunityVideo[]): CommunityVideo | null {
  return sortVideosNewest(videos)[0] ?? null;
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

export function categoryShelves(
  videos: readonly CommunityVideo[],
  options: { maxShelves?: number; maxCards?: number } = {},
): VideoShelf[] {
  const maxShelves = options.maxShelves ?? VIDEO_CATEGORIES.length;
  const maxCards = options.maxCards ?? VIDEO_SHELF_CARD_LIMIT;
  const sorted = sortVideosNewest(videos);
  const shelves: VideoShelf[] = [];
  for (const category of VIDEO_CATEGORIES) {
    if (shelves.length >= maxShelves) break;
    const items = sorted.filter((video) => video.category === category.id);
    if (items.length === 0) continue;
    shelves.push({
      category: category.id,
      label: category.label,
      description: category.description,
      total: items.length,
      videos: items.slice(0, Math.max(0, maxCards)),
    });
  }
  return shelves;
}

/** First three non-empty categories in canonical order, up to four cards each. */
export function homeVideoShelves(videos: readonly CommunityVideo[]): VideoShelf[] {
  return categoryShelves(videos, { maxShelves: HOME_VIDEO_SHELF_LIMIT, maxCards: VIDEO_SHELF_CARD_LIMIT });
}

/** Every non-empty category in canonical order, up to four cards each (hub shelves). */
export function hubVideoShelves(videos: readonly CommunityVideo[]): VideoShelf[] {
  return categoryShelves(videos, { maxShelves: VIDEO_CATEGORIES.length, maxCards: VIDEO_SHELF_CARD_LIMIT });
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

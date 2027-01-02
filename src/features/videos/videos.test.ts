// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import path from 'node:path';
// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import {
  VIDEO_CATEGORIES, VIDEO_FLAG_REASONS, fetchFallbackVideos, fetchLiveVideos, fetchVideosWithFallback,
  formatVideoDate, formatVideoDuration, parseVideoSeriesList, parseYouTubePlaylistId,
  youtubeEmbedUrl, youtubePlaylistEmbedUrl, youtubePlaylistUrl, youtubeThumbnailUrl, youtubeWatchUrl,
  type CommunityVideo, type CommunityVideoSeries,
} from '../../lib/videos';
import { SeriesCard } from './SeriesCard';
import { VideoCard, VideoPlayFrame, VideoPlayer, VideoPoster } from './VideoCard';
import { VideoFlagControl, VideoFlagForm, submitVideoFlag, videoFlagErrorMessage } from './VideoFlag';
import { VideosHubPage, VideosHubView } from './VideosHubPage';
import { SeriesPlayFrame, VideoSeriesPage, VideoSeriesView } from './VideoSeriesPage';
import { VideoWatchPage, VideoWatchView } from './VideoWatchPage';
import {
  RELATED_VIDEO_LIMIT, categoryShelves, featuredDateKey, featuredVideo, filterVideosByCategory,
  fnv1aHash, homeVideoShelves, hubVideoShelves, isOfficialVideo, parseVideoCategory,
  relatedVideos, relatedVideosForSeries, resolveVideoSeries, resolveWatchVideo, seriesPageState,
  seriesPath, seriesVideoCountLabel, sortSeriesNewest, sortVideosNewest, videoCategoryCounts,
  videoDateLabel, videoDurationLabel, videoRecordedDateLabel, videoTags, watchPageState,
} from './videoModel';
import { feedStateFromError, feedStateFromResult, loadVideosFeed } from './videoFeed';
import { isEditableContextTarget, seriesMenuItems, videoMenuItems } from './videoMenu';

// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const featureSource = (name: string) => fs.readFileSync(path.join(ROOT, 'src/features/videos', name), 'utf8');

const T = (year: number, month: number, day: number) => Date.UTC(year, month - 1, day, 12, 0, 0);

function vid(overrides: Partial<CommunityVideo> & { id: string; title: string }): CommunityVideo {
  return {
    creator: 'Atlas Tester',
    creatorUrl: 'https://www.youtube.com/@atlas-tester',
    description: 'A practical Siralim Ultimate walkthrough for testing.',
    category: 'guides',
    durationSeconds: 754,
    recordedOn: '2025-03-14',
    tags: ['beginner', 'mechanics'],
    addedAt: T(2025, 3, 15),
    updatedAt: T(2025, 3, 15),
    ...overrides,
  };
}

const VIDEOS: CommunityVideo[] = [
  vid({ id: 'guideAA0001', title: 'Guides April', category: 'guides', recordedOn: '2025-04-01', addedAt: T(2025, 4, 2) }),
  vid({ id: 'guideBB0002', title: 'Guides May', category: 'guides', recordedOn: '2025-05-15', addedAt: T(2025, 5, 16) }),
  vid({ id: 'guideCC0003', title: 'Guides Added Only', category: 'guides', recordedOn: null, addedAt: T(2025, 6, 1) }),
  vid({
    id: 'buildAA0004', title: 'Builds Newest', category: 'builds', recordedOn: '2025-06-20', addedAt: T(2025, 6, 21),
    durationSeconds: 754, tags: ['beginner', 'mechanics', 'burn'], description: 'Full build showcase with combo lines.',
  }),
  vid({ id: 'buildBB0005', title: 'Builds Older', category: 'builds', recordedOn: '2025-03-10', addedAt: T(2025, 3, 11) }),
  vid({ id: 'runsAA00006', title: 'Runs Clip', category: 'runs', recordedOn: '2025-02-01', addedAt: T(2025, 2, 2) }),
  vid({ id: 'newsAA00007', title: 'News Clip', category: 'news', recordedOn: '2025-01-15', addedAt: T(2025, 1, 16) }),
  vid({ id: 'commAA00008', title: 'Community Clip', category: 'community', recordedOn: '2025-01-05', addedAt: T(2025, 1, 6) }),
];

const FIXED_DAY = Date.UTC(2025, 5, 2, 12, 0, 0);
const OTHER_DAY = Date.UTC(2025, 5, 1, 12, 0, 0);
const SERIES_ID = 'PL08liXPDp6Hmrt5gCIc0C16uXVkdVf8NJ';

function ser(overrides: Partial<CommunityVideoSeries> = {}): CommunityVideoSeries {
  return {
    id: SERIES_ID,
    title: 'Siralim Ultimate (from Realm Depth 415 onwards)',
    creator: 'Sisyphus Reborn',
    creatorUrl: 'https://www.youtube.com/@aiqtidar',
    category: 'runs',
    description: 'Long-running realm depth playthrough.',
    videoCount: 663,
    thumbnailVideoId: 'zp7FOENlm0g',
    createdAt: '2027-01-02T00:00:00.000Z',
    updatedAt: '2027-01-02T00:00:00.000Z',
    ...overrides,
  };
}

const SERIES: CommunityVideoSeries[] = [ser()];

const render = (node: ReturnType<typeof createElement>, entries: string[] = ['/']) =>
  renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: entries }, node));

const hubProps = (overrides: Partial<Parameters<typeof VideosHubView>[0]> = {}) => ({
  status: 'ready' as const,
  videos: VIDEOS,
  series: [] as CommunityVideoSeries[],
  source: 'live' as const,
  error: null,
  activeCategory: null,
  now: FIXED_DAY,
  ...overrides,
});

const watchProps = (overrides: Partial<Parameters<typeof VideoWatchView>[0]> = {}) => ({
  state: 'ready' as const,
  video: VIDEOS[3],
  videos: VIDEOS,
  source: 'live' as const,
  error: null,
  signedIn: false,
  ...overrides,
});

const seriesProps = (overrides: Partial<Parameters<typeof VideoSeriesView>[0]> = {}) => ({
  state: 'ready' as const,
  series: SERIES[0],
  videos: VIDEOS,
  source: 'live' as const,
  error: null,
  ...overrides,
});

/* ==========================================================================
   Pure model: newest sort, category shelves, featured, related, deep-link parsing
   ========================================================================== */

describe('video model (newest sort, rotating featured, shelves, deep links, related)', () => {
  it('rotates Featured deterministically by UTC day (id-sorted pool, order-independent, newest sort kept separate)', () => {
    expect(featuredVideo(VIDEOS, FIXED_DAY)?.id).toBe('buildAA0004');
    // Stable across the whole UTC day (same date key).
    expect(featuredVideo(VIDEOS, Date.UTC(2025, 5, 2, 0, 0, 1))?.id).toBe('buildAA0004');
    expect(featuredVideo(VIDEOS, Date.UTC(2025, 5, 2, 23, 59, 59))?.id).toBe('buildAA0004');
    // Another day rotates to a different video from the pool.
    expect(featuredVideo(VIDEOS, OTHER_DAY)?.id).toBe('buildBB0005');
    expect(featuredVideo(VIDEOS, OTHER_DAY)?.id).not.toBe(featuredVideo(VIDEOS, FIXED_DAY)?.id);
    // Order-independent (pool sorted by id asc before hashing).
    expect(featuredVideo([...VIDEOS].reverse(), FIXED_DAY)?.id).toBe('buildAA0004');
    expect(featuredVideo([...VIDEOS].reverse(), OTHER_DAY)?.id).toBe('buildBB0005');
    // Hash/date-key helpers.
    expect(featuredDateKey(FIXED_DAY)).toBe('2025-06-02');
    expect(fnv1aHash('2025-06-02')).toBe(1254236672);
    expect(fnv1aHash('2025-06-02') % VIDEOS.length).toBe(0);
    // Single video always wins; empty list → null.
    expect(featuredVideo([VIDEOS[3]], FIXED_DAY)?.id).toBe('buildAA0004');
    expect(featuredVideo([], FIXED_DAY)).toBeNull();
    // Every pick comes from the video pool and rotates over a month.
    const picks = new Set<string>();
    for (let day = 1; day <= 30; day += 1) {
      const id = featuredVideo(VIDEOS, Date.UTC(2025, 5, day, 12))?.id;
      expect(VIDEOS.some((video) => video.id === id)).toBe(true);
      if (id) picks.add(id);
    }
    expect(picks.size).toBeGreaterThan(1);

    // Newest sort order stays independent from Featured rotation.
    const addedLater = [
      vid({ id: 'addedAA0001', title: 'Added Newer', recordedOn: '2023-01-01', addedAt: T(2025, 7, 1) }),
      vid({ id: 'recorded001', title: 'Recorded Newer', recordedOn: '2025-06-30', addedAt: T(2025, 1, 1) }),
    ];
    expect(sortVideosNewest(addedLater)[0].id).toBe('addedAA0001');
    const recordedTie = [
      vid({ id: 'recordedA01', title: 'Old Recording', recordedOn: '2024-01-01', addedAt: T(2025, 5, 5) }),
      vid({ id: 'recordedB01', title: 'New Recording', recordedOn: '2025-09-09', addedAt: T(2025, 5, 5) }),
    ];
    expect(sortVideosNewest(recordedTie)[0].id).toBe('recordedB01');
    const tie = [
      vid({ id: 'tieBB000002', title: 'Beta', recordedOn: '2025-05-05', addedAt: T(2025, 5, 5) }),
      vid({ id: 'tieAA000001', title: 'Alpha', recordedOn: '2025-05-05', addedAt: T(2025, 5, 5) }),
    ];
    expect(sortVideosNewest(tie).map((video) => video.id)).toEqual(['tieAA000001', 'tieBB000002']);
    expect(sortVideosNewest(VIDEOS)[0].id).toBe('buildAA0004');
    // Does not mutate the input list.
    expect(VIDEOS[0].id).toBe('guideAA0001');
  });

  it('keeps a newly added video in the rotating pool and shows it in shelves unless it is the Featured pick', () => {
    const newer = vid({ id: 'newestAA001', title: 'Brand New Run', category: 'runs', recordedOn: '2024-01-01', addedAt: T(2026, 1, 1) });
    const withNew = [...VIDEOS, newer];
    const pick = featuredVideo(withNew, FIXED_DAY)!;
    // A later addedAt no longer auto-features; the pick comes from the whole pool.
    expect(pick.id).not.toBe('newestAA001');
    expect(pick.id).toBe('commAA00008');
    const home = homeVideoShelves(withNew, pick.id);
    const runsShelf = home.find((shelf) => shelf.category === 'runs')!;
    expect(runsShelf.total).toBe(2);
    expect(runsShelf.videos.map((video) => video.id)).toEqual(['newestAA001', 'runsAA00006']);
    expect(home.flatMap((shelf) => shelf.videos.map((video) => video.id))).not.toContain(pick.id);
    // The newest added video is still eligible to be Featured on another day.
    const found = Array.from({ length: 30 }, (_, i) => featuredVideo(withNew, Date.UTC(2025, 5, i + 1, 12))?.id);
    expect(found).toContain('newestAA001');
    // Category-filtered results include the newest added video too.
    expect(filterVideosByCategory(withNew, 'runs')[0].id).toBe('newestAA001');
  });

  it('parses ?category= deep links strictly and falls back to All', () => {
    expect(VIDEO_CATEGORIES.map((category) => category.id)).toEqual(['guides', 'builds', 'runs', 'news', 'community']);
    expect(parseVideoCategory('builds')).toBe('builds');
    expect(parseVideoCategory('  Builds  ')).toBe('builds');
    expect(parseVideoCategory('all')).toBeNull();
    expect(parseVideoCategory('bogus')).toBeNull();
    expect(parseVideoCategory('')).toBeNull();
    expect(parseVideoCategory(null)).toBeNull();
    expect(parseVideoCategory(undefined)).toBeNull();
  });

  it('builds all 5 homepage shelves (featured excluded, empty kept) and hub shelves (featured excluded, no descriptions)', () => {
    const counts = videoCategoryCounts(VIDEOS);
    expect(counts).toEqual({ guides: 3, builds: 2, runs: 1, news: 1, community: 1 });

    // Explicit Featured id keeps shelf expectations independent of the rotating date pick.
    const home = homeVideoShelves(VIDEOS, 'buildAA0004');
    expect(home.map((shelf) => shelf.category)).toEqual(['guides', 'builds', 'runs', 'news', 'community']);
    expect(home.map((shelf) => shelf.total)).toEqual([3, 2, 1, 1, 1]);
    expect(home[0].videos.map((video) => video.id)).toEqual(['guideCC0003', 'guideBB0002', 'guideAA0001']);
    expect(home[0].label).toBe('Guides');
    expect(home.every((shelf) => !('description' in shelf))).toBe(true);
    // Featured (buildAA0004) is excluded from its builds shelf; total still reports the category count.
    const homeBuilds = home.find((shelf) => shelf.category === 'builds')!;
    expect(homeBuilds.total).toBe(2);
    expect(homeBuilds.videos.map((video) => video.id)).toEqual(['buildBB0005']);
    const homeCardIds = [
      featuredVideo(VIDEOS, FIXED_DAY)!.id,
      ...home.flatMap((shelf) => shelf.videos.map((video) => video.id)),
    ];
    expect(new Set(homeCardIds).size).toBe(VIDEOS.length);
    // Passing the rotating pick excludes it from its category shelf.
    expect(homeVideoShelves(VIDEOS, featuredVideo(VIDEOS, FIXED_DAY)!.id)
      .flatMap((shelf) => shelf.videos).some((video) => video.id === 'buildAA0004')).toBe(false);

    // Empty categories stay present on the homepage with an empty list.
    const onlyGuides = VIDEOS.filter((video) => video.category === 'guides');
    const emptyShelves = homeVideoShelves(onlyGuides, 'guideCC0003');
    expect(emptyShelves).toHaveLength(5);
    expect(emptyShelves.map((shelf) => shelf.category)).toEqual(['guides', 'builds', 'runs', 'news', 'community']);
    expect(featuredVideo(onlyGuides, FIXED_DAY)).not.toBeNull();
    expect(emptyShelves[0].videos.map((video) => video.id)).toEqual(['guideBB0002', 'guideAA0001']);
    expect(emptyShelves.slice(1).every((shelf) => shelf.videos.length === 0 && shelf.total === 0)).toBe(true);

    const manyGuides = Array.from({ length: 6 }, (_, i) => vid({
      id: `guideZZ000${i}`, title: `Guide ${i}`, category: 'guides', recordedOn: `2025-01-0${i + 1}`,
    }));
    const capped = homeVideoShelves(manyGuides, 'guideZZ0005');
    expect(capped).toHaveLength(5);
    expect(capped[0].total).toBe(6);
    // One of the six is Featured (explicit id), leaving four shelf cards + one featured.
    expect(capped[0].videos).toHaveLength(4);
    expect(capped[0].videos.map((video) => video.id)).toEqual([
      'guideZZ0004', 'guideZZ0003', 'guideZZ0002', 'guideZZ0001',
    ]);

    const hub = hubVideoShelves(VIDEOS, 'buildAA0004');
    expect(hub.map((shelf) => shelf.category)).toEqual(['guides', 'builds', 'runs', 'news', 'community']);
    expect(hub.every((shelf) => !('description' in shelf))).toBe(true);
    const hubBuilds = hub.find((shelf) => shelf.category === 'builds')!;
    expect(hubBuilds.videos.map((video) => video.id)).toEqual(['buildBB0005']);
    expect(categoryShelves([], {})).toEqual([]);
    // Hub skips categories that only contained the Featured video.
    expect(hubVideoShelves(onlyGuides, 'guideCC0003').map((shelf) => shelf.category)).toEqual(['guides']);
    expect(hubVideoShelves(onlyGuides, 'guideCC0003')[0].videos.map((video) => video.id)).toEqual(['guideBB0002', 'guideAA0001']);
  });

  it('filters by category and keeps related same-category videos excluding the current one', () => {
    expect(filterVideosByCategory(VIDEOS, null).map((video) => video.id)[0]).toBe('buildAA0004');
    expect(filterVideosByCategory(VIDEOS, 'builds').map((video) => video.id)).toEqual(['buildAA0004', 'buildBB0005']);
    const current = VIDEOS[3];
    const related = relatedVideos(VIDEOS, current);
    expect(related.map((video) => video.id)).toEqual(['buildBB0005']);
    expect(related.some((video) => video.id === current.id)).toBe(false);
    expect(related.every((video) => video.category === current.category)).toBe(true);

    const runs = Array.from({ length: 9 }, (_, i) => vid({
      id: `runsZZ0000${i}`, title: `Run ${i}`, category: 'runs', recordedOn: `2025-02-0${i + 1}`,
    }));
    const capped = relatedVideos(runs, runs[0]);
    expect(capped).toHaveLength(RELATED_VIDEO_LIMIT);
    expect(capped).toHaveLength(6);
    expect(capped.some((video) => video.id === runs[0].id)).toBe(false);
    expect(capped.map((video) => video.id)).toEqual(['runsZZ00008', 'runsZZ00007', 'runsZZ00006', 'runsZZ00005', 'runsZZ00004', 'runsZZ00003']);
    expect(relatedVideos(runs, runs[0], 0)).toEqual([]);
  });

  it('formats dates/durations honestly and resolves watch ids (including YouTube URLs)', () => {
    const addedOnly = VIDEOS[2];
    expect(videoDateLabel(addedOnly)).toBe('Jun 1, 2025');
    expect(videoRecordedDateLabel(addedOnly)).toBe('');
    expect(videoDateLabel(VIDEOS[3])).toBe('Jun 20, 2025');
    expect(videoDurationLabel(VIDEOS[3])).toBe('12:34');
    expect(videoDurationLabel(vid({ id: 'nodurAA0001', title: 'No duration', durationSeconds: null }))).toBe('');
    expect(formatVideoDuration(3661)).toBe('1:01:01');
    expect(formatVideoDate('2025-06-20')).toBe('Jun 20, 2025');
    expect(videoTags(vid({ id: 'dupetag0001', title: 'Tags', tags: [' burn ', 'burn', '', 'aoe'] }))).toEqual(['burn', 'aoe']);

    expect(resolveWatchVideo(VIDEOS, 'buildAA0004')?.title).toBe('Builds Newest');
    expect(resolveWatchVideo(VIDEOS, 'https://www.youtube.com/watch?v=buildAA0004')?.id).toBe('buildAA0004');
    expect(resolveWatchVideo(VIDEOS, encodeURIComponent('https://youtu.be/buildAA0004'))?.id).toBe('buildAA0004');
    expect(resolveWatchVideo(VIDEOS, 'missingvid1')).toBeNull();
    expect(resolveWatchVideo(VIDEOS, '')).toBeNull();
    expect(watchPageState('loading', null)).toBe('loading');
    expect(watchPageState('error', null)).toBe('error');
    expect(watchPageState('ready', null)).toBe('not-found');
    expect(watchPageState('ready', VIDEOS[3])).toBe('ready');
  });
});

/* ==========================================================================
   Inline player: real YouTube thumbnail, click-to-play only, no iframe before click
   ========================================================================== */

describe('inline video player (thumbnail → youtube-nocookie iframe after click)', () => {
  it('renders the real YouTube thumbnail and play button with no iframe before click', () => {
    const html = render(createElement(VideoCard, { video: VIDEOS[3], variant: 'featured' }));
    expect(html).toContain('data-video-card="buildAA0004"');
    expect(html).toContain('data-video-playing="false"');
    expect(html).toContain(`src="${youtubeThumbnailUrl('buildAA0004')}"`);
    expect(html).toContain('https://i.ytimg.com/vi/buildAA0004/hqdefault.jpg');
    expect(html).toContain('aria-label="Play Builds Newest"');
    expect(html).toContain('data-video-play');
    expect(html).toContain('data-video-duration');
    expect(html).toContain('>12:34<');
    expect(html).toContain('Builds &amp; Combos');
    expect(html).toContain('href="/videos/watch/buildAA0004"');
    expect(html).toContain('data-video-title-link');
    expect(html).toContain('data-video-featured-chip');
    expect(html).toContain('Featured');
    expect(html).not.toContain('data-video-details');
    expect(html).not.toContain('Watch page');
    expect(html).not.toContain('data-video-desc');
    expect(html).not.toContain('A practical Siralim Ultimate walkthrough for testing.');
    expect(html).toContain('data-video-creator');
    expect(html).toContain('Atlas Tester');
    expect(html).toContain('data-video-date');
    expect(html).toContain('Jun 20, 2025');
    expect(html).not.toContain('<iframe');
    expect(html).not.toContain('youtube-nocookie.com');
    expect(html).not.toMatch(/\stitle=/);
    expect(html).not.toMatch(/\bautoPlay\b/i);
  });

  it('renders the youtube-nocookie iframe only when the frame is playing', () => {
    const posterState = render(createElement(VideoPlayFrame, { videoId: 'buildAA0004', title: 'Builds Newest', playing: false }));
    expect(posterState).toContain('data-playing="false"');
    expect(posterState).toContain(youtubeThumbnailUrl('buildAA0004'));
    expect(posterState).not.toContain('<iframe');
    expect(posterState).not.toContain('youtube-nocookie');

    const playingState = render(createElement(VideoPlayFrame, { videoId: 'buildAA0004', title: 'Builds Newest', playing: true }));
    expect(playingState).toContain('data-playing="true"');
    expect(playingState).toContain('<iframe');
    expect(playingState).toContain(`src="${youtubeEmbedUrl('buildAA0004').replace(/&/g, '&amp;')}"`);
    expect(playingState).toContain('https://www.youtube-nocookie.com/embed/buildAA0004');
    expect(playingState).toMatch(/allowFullScreen=""/i);
    expect(playingState).toContain('aria-label="Builds Newest — YouTube player"');
    expect(playingState).not.toContain('<img');
    expect(playingState).not.toContain('video-play-btn');
    expect(playingState).not.toMatch(/\stitle=/);
  });

  it('wires play clicks to state (no autoplay/iframe on mount) in cards and the watch player', () => {
    const cardSource = featureSource('VideoCard.tsx');
    expect(cardSource).toContain('const [playing, setPlaying] = useState(false);');
    expect(cardSource).toContain('onPlay={() => setPlaying(true)}');
    expect(cardSource).toContain('if (playing)');
    expect(cardSource).toContain('youtubeEmbedUrl(videoId)');
    expect(cardSource).toContain('youtubeThumbnailUrl(videoId)');
    expect(cardSource).not.toMatch(/\bautoPlay\b/);
    expect(cardSource).not.toMatch(/<iframe[^>]*src=["']https:/);
    // VideoPlayer is also a click-to-play state wrapper.
    const playerHtml = render(createElement(VideoPlayer, { videoId: 'buildAA0004', title: 'Builds Newest' }));
    expect(playerHtml).toContain('data-playing="false"');
    expect(playerHtml).toContain('aria-label="Play Builds Newest"');
    expect(playerHtml).not.toContain('<iframe');
  });

  it('shows an Official badge on cards and watch pages when tags include Official (case-insensitive)', () => {
    const official = vid({ id: 'official001', title: 'Official Trailer', tags: [' official ', 'Trailer'] });
    expect(isOfficialVideo(official)).toBe(true);
    expect(isOfficialVideo(vid({ id: 'official002', title: 'X', tags: ['OFFICIAL'] }))).toBe(true);
    expect(isOfficialVideo(vid({ id: 'notcert001', title: 'X', tags: ['Trailer'] }))).toBe(false);
    expect(isOfficialVideo(vid({ id: 'emptytag001', title: 'X', tags: [] }))).toBe(false);

    const cardHtml = render(createElement(VideoCard, { video: official }));
    expect(cardHtml).toContain('data-video-official');
    expect(cardHtml).toMatch(/data-video-official[^>]*>Official</);

    const plainCard = render(createElement(VideoCard, { video: VIDEOS[3] }));
    expect(plainCard).not.toContain('data-video-official');

    const watchHtml = render(createElement(VideoWatchView, watchProps({ video: official, videos: [official] })));
    expect(watchHtml).toContain('data-video-official');
    expect(watchHtml).toMatch(/data-video-official[^>]*>Official</);
    expect(watchHtml).not.toMatch(/\stitle=/);

    const plainWatch = render(createElement(VideoWatchView, watchProps()));
    expect(plainWatch).not.toContain('data-video-official');
  });

  it('falls back to a clean obsidian play placeholder when the thumbnail fails', () => {
    const okHtml = renderToStaticMarkup(createElement(VideoPoster, { src: youtubeThumbnailUrl('buildAA0004'), failed: false }));
    expect(okHtml).toContain('<img');
    expect(okHtml).toContain(youtubeThumbnailUrl('buildAA0004'));
    expect(okHtml).toContain('alt=""');

    const failedHtml = renderToStaticMarkup(createElement(VideoPoster, { src: youtubeThumbnailUrl('buildAA0004'), failed: true }));
    expect(failedHtml).toContain('video-thumb-fallback');
    expect(failedHtml).toContain('data-video-thumb-fallback');
    expect(failedHtml).not.toContain('<img');
    expect(failedHtml).toContain('<svg');
    expect(failedHtml).not.toMatch(/\stitle=/);

    const source = featureSource('VideoCard.tsx');
    expect(source).toContain('onError={() => setThumbFailed(true)}');
    expect(source).toContain('failed={thumbFailed}');
  });
});

/* ==========================================================================
   Hub: hero, filter chips with counts, deep link, featured, shelves, states
   ========================================================================== */

describe('Videos hub (filters, deep link, featured newest, shelves, honest states)', () => {
  it('renders a quiet hero, counted filter chips, featured newest (excluded from shelves) and all category shelves without descriptions', () => {
    const html = render(createElement(VideosHubView, hubProps()));
    expect(html).toContain('data-videos-hub');
    expect(html).toContain('data-videos-status="ready"');
    expect(html).toContain('data-videos-source="live"');
    expect(html).toContain('data-videos-filter="all"');
    expect(html).toContain('<h1 class="videos-hero-title">Videos</h1>');
    // Editorial kicker/description/curator note are removed.
    expect(html).not.toContain('data-videos-curator-note');
    expect(html).not.toContain('Curated from the Siralim Ultimate community on YouTube.');
    expect(html).not.toContain('Guides, build showcases, runs, news and community picks for Siralim Ultimate.');
    expect(html).not.toContain('videos-hero-desc');
    expect(html).not.toContain('Community videos');
    expect(html).not.toContain('obs-kicker');
    expect(html).not.toContain('Curated fallback');
    // Filter chips: All + canonical category order with honest counts + deep links.
    expect(html).toContain('data-video-filter="all"');
    for (const category of VIDEO_CATEGORIES) {
      expect(html).toContain(`data-video-filter="${category.id}"`);
      expect(html).toContain(`href="/videos?category=${category.id}"`);
    }
    const allChip = /<a[^>]*data-video-filter="all"[^>]*>[\s\S]*?<\/a>/.exec(html)?.[0] ?? '';
    expect(allChip).toContain('All');
    expect(allChip).toContain('>8<');
    expect(allChip).toContain('is-active');
    expect(allChip).toContain('aria-current="true"');
    const guidesChip = /<a[^>]*data-video-filter="guides"[^>]*>[\s\S]*?<\/a>/.exec(html)?.[0] ?? '';
    expect(guidesChip).toContain('Guides');
    expect(guidesChip).toContain('>3<');
    const buildsChip = /<a[^>]*data-video-filter="builds"[^>]*>[\s\S]*?<\/a>/.exec(html)?.[0] ?? '';
    expect(buildsChip).toContain('Builds &amp; Combos');
    expect(buildsChip).toContain('>2<');

    // Featured newest-added card (Builds Newest) before shelves, never duplicated in its shelf.
    expect(html).toContain('data-videos-featured');
    const featuredStart = html.indexOf('data-videos-featured');
    const firstShelf = html.indexOf('data-video-shelf="guides"');
    expect(featuredStart).toBeGreaterThan(0);
    expect(firstShelf).toBeGreaterThan(featuredStart);
    const featuredHtml = html.slice(featuredStart, firstShelf);
    expect(featuredHtml).toContain('data-video-card="buildAA0004"');
    expect(featuredHtml).toContain('Builds Newest');
    expect(featuredHtml).toContain('<h2 class="videos-block-title" id="videos-featured-title">Featured</h2>');
    expect(featuredHtml).toContain('data-video-featured-chip');
    expect(featuredHtml).not.toContain('Featured · Newest');
    expect(featuredHtml).not.toContain('<iframe');
    expect(featuredHtml).not.toContain('data-video-desc');
    expect(featuredHtml).not.toContain('Watch page');

    // All five shelves in canonical order with All N links; cards capped at 4; no descriptions.
    const shelfOrder = [...html.matchAll(/data-video-shelf="([a-z]+)"/g)].map((m) => m[1]);
    expect(shelfOrder).toEqual(['guides', 'builds', 'runs', 'news', 'community']);
    for (const category of VIDEO_CATEGORIES) {
      expect(html).toContain(`data-video-shelf-all="${category.id}"`);
    }
    expect(html).not.toContain('videos-shelf-desc');
    expect(html).not.toContain('Build showcases, team compositions and combos.');
    expect(html).not.toContain('Challenge runs, boss fights and deep realm dives.');
    expect(html).not.toContain('Walkthroughs, mechanics explainers and practical tips.');
    expect(html).toContain('All 3');
    expect(html).toContain('All 2');
    const guidesShelf = html.slice(html.indexOf('data-video-shelf="guides"'), html.indexOf('data-video-shelf="builds"'));
    expect((guidesShelf.match(/data-video-card="/g) ?? []).length).toBe(3);
    expect(guidesShelf).toContain('data-video-card="guideCC0003"');
    const buildsShelf = html.slice(html.indexOf('data-video-shelf="builds"'), html.indexOf('data-video-shelf="runs"'));
    expect((buildsShelf.match(/data-video-card="/g) ?? []).length).toBe(1);
    expect(buildsShelf).toContain('data-video-card="buildBB0005"');
    expect(buildsShelf).not.toContain('data-video-card="buildAA0004"');
    // Every video appears once: featured + one shelf card each for the other seven videos.
    const cardIds = [...html.matchAll(/data-video-card="([^"]+)"/g)].map((m) => m[1]);
    expect(cardIds).toHaveLength(8);
    expect(new Set(cardIds).size).toBe(8);
    expect(html).not.toContain('Watch page');
    expect(html).not.toContain('data-video-details');
    expect(html).not.toMatch(/\stitle=/);
    expect(html).not.toContain('<form');
    expect(html).not.toContain('<iframe');
    expect(html).not.toContain('youtube-nocookie');
  });

  it('renders a category-filtered view for ?category= deep links and an honest per-category empty state', () => {
    const builds = render(createElement(VideosHubView, hubProps({ activeCategory: 'builds' })));
    expect(builds).toContain('data-videos-filter="builds"');
    expect(builds).not.toContain('data-videos-featured');
    expect(builds).toContain('data-videos-results');
    expect(builds).toContain('data-video-shelf="builds"');
    expect(builds).toContain('Builds &amp; Combos');
    expect(builds).not.toContain('Build showcases, team compositions and combos.');
    expect(builds).not.toContain('videos-shelf-desc');
    expect(builds).not.toContain('obs-kicker');
    const activeChip = /<a[^>]*data-video-filter="builds"[^>]*>[\s\S]*?<\/a>/.exec(builds)?.[0] ?? '';
    expect(activeChip).toContain('is-active');
    expect(activeChip).toContain('aria-current="true"');
    expect(builds).toContain('data-videos-show-all');
    expect(builds).toContain('href="/videos"');
    const results = builds.slice(builds.indexOf('data-videos-results'));
    expect((results.match(/data-video-card="/g) ?? []).length).toBe(2);
    expect(results).toContain('buildAA0004');
    expect(results).toContain('buildBB0005');
    expect(results).not.toContain('guideCC0003');
    expect(results).not.toContain('runsAA00006');

    const emptyCategory = render(createElement(VideosHubView, hubProps({
      videos: VIDEOS.filter((video) => video.category === 'guides'),
      activeCategory: 'runs',
    })));
    expect(emptyCategory).toContain('data-videos-category-empty');
    expect(emptyCategory).toContain('No Runs &amp; Boss Fights videos yet');
    expect(emptyCategory).toContain('Show all videos');
    expect(emptyCategory).not.toContain('data-videos-featured');
  });

  it('shows the honest Curated fallback badge/note when source is fallback', () => {
    const fallback = render(createElement(VideosHubView, hubProps({ source: 'fallback' })));
    expect(fallback).toContain('data-videos-source="fallback"');
    expect(fallback).toContain('data-videos-fallback-badge');
    expect(fallback).toContain('>Curated fallback<');
    expect(fallback).toContain('data-videos-fallback-note');
    expect(fallback).toContain('Curated fallback — live video feed unavailable, showing curated videos bundled with Atlas.');
    expect(fallback).toContain('data-video-card="buildAA0004"');
    const live = render(createElement(VideosHubView, hubProps()));
    expect(live).not.toContain('data-videos-fallback-badge');
    expect(live).not.toContain('Curated fallback');
  });

  it('renders loading, error (with retry) and empty states honestly', () => {
    const loading = render(createElement(VideosHubView, hubProps({ status: 'loading', videos: [], source: 'none' })));
    expect(loading).toContain('data-videos-loading');
    expect(loading).toContain('role="status"');
    expect(loading).toContain('aria-busy="true"');
    expect(loading).toContain('Loading videos…');
    expect(loading).not.toContain('data-video-card=');
    expect(loading).not.toContain('data-video-filters');

    const error = render(createElement(VideosHubView, hubProps({
      status: 'error', videos: [], source: 'none', error: 'Videos could not be loaded.',
      onRetry: () => undefined,
    })));
    expect(error).toContain('data-videos-error');
    expect(error).toContain('role="alert"');
    expect(error).toContain('Videos could not load');
    expect(error).toContain('Videos could not be loaded.');
    expect(error).toContain('data-videos-retry');
    expect(error).toContain('Retry');
    expect(error).not.toContain('data-video-card=');

    const empty = render(createElement(VideosHubView, hubProps({ videos: [], source: 'none' })));
    expect(empty).toContain('data-videos-empty');
    expect(empty).toContain('No videos yet');
    expect(empty).toContain('Videos will appear here soon.');
    expect(empty).toContain('data-video-filter="all"');
    expect(empty).toContain('href="/"');
    expect(empty).not.toContain('data-videos-featured');
    expect(empty).not.toContain('data-video-shelf=');

    // A successful empty live feed stays live/empty (no fallback resurrection, no fallback badge).
    const liveEmpty = render(createElement(VideosHubView, hubProps({ videos: [], source: 'live' })));
    expect(liveEmpty).toContain('data-videos-source="live"');
    expect(liveEmpty).toContain('data-videos-empty');
    expect(liveEmpty).toContain('No videos yet');
    expect(liveEmpty).not.toContain('data-videos-fallback-badge');
    expect(liveEmpty).not.toContain('data-videos-fallback-note');
    expect(liveEmpty).not.toContain('Curated fallback');
    expect(liveEmpty).not.toContain('data-video-card=');
  });

  it('reads ?category= deep links through useSearchParams with invalid values falling back to All', () => {
    const guides = render(createElement(VideosHubPage), ['/videos?category=guides']);
    expect(guides).toContain('data-videos-filter="guides"');
    expect(guides).toContain('data-videos-status="loading"');
    const invalid = render(createElement(VideosHubPage), ['/videos?category=bogus']);
    expect(invalid).toContain('data-videos-filter="all"');
    const plain = render(createElement(VideosHubPage), ['/videos']);
    expect(plain).toContain('data-videos-filter="all"');

    const source = featureSource('VideosHubPage.tsx');
    expect(source).toContain('useSearchParams()');
    expect(source).toContain("searchParams.get('category')");
    expect(source).toContain('parseVideoCategory(');
    expect(source).toContain('useVideosFeed()');
  });
});

/* ==========================================================================
   Watch page: player, metadata, creator link, tags, related, not-found
   ========================================================================== */

describe('Video watch page (metadata, external links, related, not-found)', () => {
  it('renders the inline hero player, metadata, creator link, tags, YouTube link and related videos', () => {
    const html = render(createElement(VideoWatchView, watchProps()));
    expect(html).toContain('data-video-watch');
    expect(html).toContain('data-video-watch-state="ready"');
    expect(html).toContain('data-video-watch-id="buildAA0004"');
    expect(html).toContain('data-video-back');
    expect(html).toContain('href="/videos"');
    expect(html).toContain('All videos');

    // Hero inline player: thumbnail + play button, no iframe until clicked.
    expect(html).toContain('data-video-player');
    expect(html).toContain('data-playing="false"');
    expect(html).toContain('src="https://i.ytimg.com/vi/buildAA0004/hqdefault.jpg"');
    expect(html).toContain('aria-label="Play Builds Newest"');
    expect(html).toContain('>Play video<');
    expect(html).not.toContain('<iframe');
    expect(html).not.toContain('youtube-nocookie');

    // Metadata.
    expect(html).toContain('<h1 class="video-watch-title">Builds Newest</h1>');
    expect(html).toContain('data-video-category');
    expect(html).toContain('href="/videos?category=builds"');
    expect(html).toContain('Builds &amp; Combos');
    expect(html).toContain('data-video-creator');
    expect(html).toContain('href="https://www.youtube.com/@atlas-tester"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('Atlas Tester');
    expect(html).toContain('data-video-date');
    expect(html).toContain('Jun 20, 2025');
    expect(html).toContain('data-video-duration');
    expect(html).toContain('12:34');
    expect(html).toContain('data-video-description');
    expect(html).toContain('Full build showcase with combo lines.');
    expect((html.match(/data-video-tag=/g) ?? []).length).toBe(3);
    expect(html).toContain('>beginner<');
    expect(html).toContain('>mechanics<');
    expect(html).toContain('>burn<');

    // Open on YouTube external link.
    expect(html).toContain('data-video-youtube-link');
    expect(html).toContain(`href="${youtubeWatchUrl('buildAA0004')}"`);
    expect(html).toContain('https://www.youtube.com/watch?v=buildAA0004');
    expect(html).toContain('Open on YouTube');

    // Related: same category only, excluding current.
    expect(html).toContain('data-video-related');
    const relatedHtml = html.slice(html.indexOf('data-video-related'));
    expect(relatedHtml).toContain('Related videos');
    expect(relatedHtml).toContain('data-video-card="buildBB0005"');
    expect(relatedHtml).toContain('More in Builds &amp; Combos');
    expect(relatedHtml).not.toContain('data-video-card="buildAA0004"');
    expect(relatedHtml).not.toContain('guideCC0003');
    expect(relatedHtml).not.toContain('runsAA00006');
    expect(relatedHtml).not.toContain('<iframe');
    expect(html).not.toMatch(/\stitle=/);
  });

  it('hides the related shelf when there are no other videos in the category and handles missing creator URL', () => {
    const lone = { ...VIDEOS[3], creatorUrl: null };
    const html = render(createElement(VideoWatchView, watchProps({ video: lone, videos: [lone] })));
    expect(html).not.toContain('data-video-related');
    expect(html).toContain('<span data-video-creator="true">Atlas Tester</span>');
    expect(html).not.toContain('href="https://www.youtube.com/@atlas-tester"');

    const dated = { ...VIDEOS[3], recordedOn: null, durationSeconds: null, description: '', tags: [] };
    const sparse = render(createElement(VideoWatchView, watchProps({ video: dated, videos: [dated] })));
    expect(sparse).not.toContain('data-video-date');
    expect(sparse).not.toContain('data-video-duration');
    expect(sparse).not.toContain('data-video-description');
    expect(sparse).not.toContain('data-video-tag=');
    expect(sparse).toContain('Open on YouTube');
  });

  it('caps related videos at six through the component', () => {
    const current = vid({ id: 'runsCurrent', title: 'Current Run', category: 'runs', recordedOn: '2025-02-01' });
    const runs = Array.from({ length: 8 }, (_, i) => vid({
      id: `runsZZ0000${i}`, title: `Related Run ${i}`, category: 'runs', recordedOn: `2025-02-1${i}`,
    }));
    const html = render(createElement(VideoWatchView, watchProps({ video: current, videos: [current, ...runs] })));
    const relatedHtml = html.slice(html.indexOf('data-video-related'));
    expect((relatedHtml.match(/data-video-card="/g) ?? []).length).toBe(6);
    expect(relatedHtml).not.toContain('data-video-card="runsCurrent"');
  });

  it('renders the not-found, loading and error states with a link back to the hub', () => {
    const notFound = render(createElement(VideoWatchView, watchProps({ state: 'not-found', video: null })));
    expect(notFound).toContain('data-video-watch-state="not-found"');
    expect(notFound).toContain('data-video-not-found');
    expect(notFound).toContain('Video not found');
    expect(notFound).toContain('data-video-notfound-back');
    expect(notFound).toContain('href="/videos"');
    expect(notFound).toContain('Back to all videos');
    expect(notFound).not.toContain('data-video-player');
    expect(notFound).not.toContain('<iframe');

    const loading = render(createElement(VideoWatchView, watchProps({ state: 'loading', video: null })));
    expect(loading).toContain('data-video-watch-state="loading"');
    expect(loading).toContain('data-video-loading');
    expect(loading).toContain('aria-busy="true"');
    expect(loading).toContain('Loading video…');
    expect(loading).toContain('href="/videos"');
    expect(loading).not.toContain('<iframe');

    const error = render(createElement(VideoWatchView, watchProps({
      state: 'error', video: null, error: 'Videos could not be loaded.', onRetry: () => undefined,
    })));
    expect(error).toContain('data-video-watch-state="error"');
    expect(error).toContain('data-video-error');
    expect(error).toContain('role="alert"');
    expect(error).toContain('Video could not load');
    expect(error).toContain('Videos could not be loaded.');
    expect(error).toContain('data-videos-retry');
    expect(error).toContain('href="/videos"');
  });

  it('shows the Curated fallback badge on a fallback watch page and wires the route + auth container', () => {
    const html = render(createElement(VideoWatchView, watchProps({ source: 'fallback' })));
    expect(html).toContain('data-videos-source="fallback"');
    expect(html).toContain('data-videos-fallback-badge');
    expect(html).toContain('>Curated fallback<');
    const live = render(createElement(VideoWatchView, watchProps()));
    expect(live).not.toContain('Curated fallback');

    // Route container: reads :videoId, feeds from useVideosFeed, auth via existing session hook.
    const source = featureSource('VideoWatchPage.tsx');
    expect(source).toContain('useParams<{ videoId: string }>()');
    expect(source).toContain('useVideosFeed()');
    expect(source).toContain("import { useAuthSession } from '../account/CloudSyncProvider';");
    expect(source).toContain('useAuthSession()');
    expect(source).toContain('signedIn={!!session}');
    expect(source).toContain('resolveWatchVideo(');
    expect(source).toContain('watchPageState(');

    // Deep-linked !videoId in the router lands on the loading state; SSR has no effects.
    const routed = render(createElement(VideoWatchPage), ['/videos/watch/buildAA0004']);
    expect(routed).toContain('data-video-watch');
    expect(routed).toContain('data-video-watch-state="loading"');
    expect(routed).toContain('href="/videos"');
  });
});

/* ==========================================================================
   Flagging: signed-out disabled button + InfoTip, signed-in form, success/error
   ========================================================================== */

describe('video flagging (signed out vs signed in, validation, inline errors, success)', () => {
  it('disables the button and explains sign-in with InfoTip when signed out', () => {
    const html = render(createElement(VideoWatchView, watchProps({ signedIn: false })));
    expect(html).toContain('data-video-flag="signed-out"');
    const flagStart = html.indexOf('data-video-flag="signed-out"');
    const flagHtml = html.slice(flagStart, flagStart + 900);
    expect(flagHtml).toContain('data-video-flag-btn');
    expect(flagHtml).toMatch(/<button[^>]*disabled/);
    expect(flagHtml).toContain('Flag this video');
    // Adjacent InfoTip trigger (real button with accessible label) explains sign-in.
    expect(html).toContain('aria-label="Why can&#x27;t I flag this video?"');
    expect(html).not.toContain('data-video-flag-form');
    const source = featureSource('VideoFlag.tsx');
    expect(source).toContain('Sign in to flag a video for review.');
    expect(source).toContain('InfoTip');
    expect(source).toContain("from '../../components/InfoTip'");
  });

  it('shows an enabled Flag this video button when signed in and opens an inline form only after click', () => {
    const closed = render(createElement(VideoWatchView, watchProps({ signedIn: true })));
    expect(closed).toContain('data-video-flag="signed-in"');
    expect(closed).not.toContain('data-video-flag-form');
    const flagStart = closed.indexOf('data-video-flag="signed-in"');
    const flagBtn = /<button[^>]*data-video-flag-btn[\s\S]*?<\/button>/.exec(closed.slice(flagStart))?.[0] ?? '';
    const flagOpenTag = flagBtn.slice(0, flagBtn.indexOf('>') + 1);
    expect(flagBtn).toContain('Flag this video');
    expect(flagOpenTag).not.toMatch(/\bdisabled\b/);

    const source = featureSource('VideoFlag.tsx');
    expect(source).toContain('const [open, setOpen] = useState(defaultOpen);');
    expect(source).toContain('onClick={() => setOpen(true)}');
    expect(source).toContain('data-video-flag-form');
    expect(source).toContain('submitVideoFlag(videoId, reason, note, run)');
  });

  it('renders the inline flag form with VIDEO_FLAG_REASONS, optional note, errors and done state', () => {
    const open = renderToStaticMarkup(createElement(VideoFlagControl, {
      videoId: 'buildAA0004', signedIn: true, defaultOpen: true,
    }));
    expect(open).toContain('data-video-flag="form"');
    expect(open).toContain('data-video-flag-form');
    expect(open).toContain('<select');
    expect(open).toContain('data-video-flag-reason');
    for (const reason of VIDEO_FLAG_REASONS) {
      expect(open).toContain(`value="${reason.id}"`);
      expect(open).toContain(`>${reason.label}</option>`);
    }
    expect(open).toContain('data-video-flag-note');
    expect(open).toContain('<textarea');
    expect(open).toContain('Note (optional)');
    expect(open).toContain('Submit flag');
    expect(open).toContain('Cancel');
    expect(open).toContain('data-video-flag-cancel');
    expect(open).not.toContain('data-video-flag-error');
    expect(open).not.toMatch(/\stitle=/);

    const formProps = {
      reason: 'outdated', note: 'old patch', submitting: false, done: false, error: null,
      onReasonChange: () => undefined, onNoteChange: () => undefined,
      onSubmit: () => undefined, onCancel: () => undefined,
    };
    const errored = renderToStaticMarkup(createElement(VideoFlagForm, {
      ...formProps, error: 'Too many flag requests. Try again later.',
    }));
    expect(errored).toContain('data-video-flag-error');
    expect(errored).toContain('role="alert"');
    expect(errored).toContain('Too many flag requests. Try again later.');

    const submitting = renderToStaticMarkup(createElement(VideoFlagForm, { ...formProps, submitting: true }));
    expect(submitting).toContain('Sending…');
    expect(submitting).toMatch(/data-video-flag-submit[^>]*disabled|<button[^>]*disabled[^>]*data-video-flag-submit/);

    const done = renderToStaticMarkup(createElement(VideoFlagForm, { ...formProps, done: true }));
    expect(done).toContain('data-video-flag-done');
    expect(done).toContain('role="status"');
    expect(done).toContain('Flagged for review');
    expect(done).not.toContain('<form');
    expect(done).not.toContain('data-video-flag-error');
  });

  it('submits via the injected fetcher, trims inputs and maps success/error/throws inline', async () => {
    const calls: Array<{ id: string; reason: string; note?: string }> = [];
    const ok = await submitVideoFlag('buildAA0004', 'outdated', '  old patch  ', async (id, reason, note) => {
      calls.push({ id, reason, note });
      return { ok: true, status: 200 };
    });
    expect(ok).toEqual({ ok: true });
    expect(calls).toEqual([{ id: 'buildAA0004', reason: 'outdated', note: 'old patch' }]);

    const emptyNote = await submitVideoFlag('buildAA0004', 'other', '   ', async (id, reason, note) => {
      calls.push({ id, reason, note });
      return { ok: true };
    });
    expect(emptyNote).toEqual({ ok: true });
    expect(calls[1].note).toBeUndefined();

    const noReasonCalls: string[] = [];
    const noReason = await submitVideoFlag('buildAA0004', '   ', 'note', async () => {
      noReasonCalls.push('called');
      return { ok: true };
    });
    expect(noReason).toEqual({ ok: false, error: 'Choose a reason for the flag.' });
    expect(noReasonCalls).toEqual([]);

    const serverError = await submitVideoFlag('buildAA0004', 'broken-link', '', async () => ({
      ok: false, error: 'Too many flag requests. Try again later.', status: 429,
    }));
    expect(serverError).toEqual({ ok: false, error: 'Too many flag requests. Try again later.' });

    const thrown = await submitVideoFlag('buildAA0004', 'outdated', '', async () => {
      throw new Error('network down');
    });
    expect(thrown).toEqual({ ok: false, error: 'Could not reach the server. Check your connection and try again.' });

    expect(videoFlagErrorMessage({ ok: false, status: 401 })).toBe('Sign in again to flag a video.');
    expect(videoFlagErrorMessage({ ok: false, status: 404 })).toBe('Video not found.');
    expect(videoFlagErrorMessage({ ok: false, status: 429 })).toBe('Too many flag requests. Try again later.');
    expect(videoFlagErrorMessage({ ok: false, status: 503 })).toBe('Service unavailable. Try again shortly.');
    expect(videoFlagErrorMessage({ ok: false, status: 0 })).toBe('Could not reach the server. Check your connection and try again.');
    expect(videoFlagErrorMessage({ ok: false, status: 400 })).toBe('Could not flag this video — retry in a moment.');
    expect(videoFlagErrorMessage({ ok: false, error: '  Custom server message  ', status: 400 })).toBe('Custom server message');
  });
});

/* ==========================================================================
   Feed helper: mocked fetchers, fallback/live/error mapping, no throw
   ========================================================================== */

describe('series model + playlist helpers', () => {
  it('parses playlist ids/URLs and builds playlist/embed URLs', () => {
    expect(parseYouTubePlaylistId(SERIES_ID)).toBe(SERIES_ID);
    expect(parseYouTubePlaylistId(`  ${SERIES_ID}  `)).toBe(SERIES_ID);
    expect(parseYouTubePlaylistId(`https://www.youtube.com/playlist?list=${SERIES_ID}`)).toBe(SERIES_ID);
    expect(parseYouTubePlaylistId(`https://youtube.com/playlist?list=${SERIES_ID}&si=abc`)).toBe(SERIES_ID);
    expect(parseYouTubePlaylistId(`https://www.youtube.com/watch?v=zp7FOENlm0g&list=${SERIES_ID}`)).toBe(SERIES_ID);
    expect(parseYouTubePlaylistId(`https://www.youtube.com/embed/videoseries?list=${SERIES_ID}`)).toBe(SERIES_ID);
    expect(parseYouTubePlaylistId(`https://youtu.be/zp7FOENlm0g?list=${SERIES_ID}`)).toBe(SERIES_ID);
    expect(parseYouTubePlaylistId(`www.youtube.com/playlist?list=${SERIES_ID}`)).toBe(SERIES_ID);
    expect(parseYouTubePlaylistId('zp7FOENlm0g')).toBeNull(); // 11-char video id is not a playlist id
    expect(parseYouTubePlaylistId('https://www.youtube.com/watch?v=zp7FOENlm0g')).toBeNull();
    expect(parseYouTubePlaylistId('https://vimeo.com/playlist?list=abcdefghijkl')).toBeNull();
    expect(parseYouTubePlaylistId('')).toBeNull();
    expect(parseYouTubePlaylistId('not a playlist')).toBeNull();
    expect(youtubePlaylistUrl(SERIES_ID)).toBe(`https://www.youtube.com/playlist?list=${SERIES_ID}`);
    expect(youtubePlaylistEmbedUrl(SERIES_ID))
      .toBe(`https://www.youtube-nocookie.com/embed/videoseries?list=${SERIES_ID}&autoplay=1&rel=0`);
  });

  it('normalizes series lists strictly and tolerantly (drops invalid entries, never throws)', () => {
    const valid = parseVideoSeriesList(SERIES);
    expect(valid).toEqual(SERIES);
    expect(parseVideoSeriesList({ series: [SERIES[0], SERIES[0]] })).toHaveLength(1);
    expect(parseVideoSeriesList(null)).toEqual([]);
    expect(parseVideoSeriesList('nope')).toEqual([]);
    expect(parseVideoSeriesList([null, 42, [], 'x'])).toEqual([]);

    const loose = parseVideoSeriesList([
      { ...SERIES[0], creatorUrl: 'ftp://bad', videoCount: 12.9, thumbnailVideoId: 'bad' },
      { ...SERIES[0], id: 'short', title: 'Bad id' },
      { ...SERIES[0], id: 'PLbadbadbadbadbad', category: 'bogus' },
      { ...SERIES[0], id: 'PLmissingTitle', title: '   ' },
      { ...SERIES[0], id: 'PLmissingCreator', creator: '' },
      { ...SERIES[0], id: 'PLnegativeCount', videoCount: -3, description: 7, createdAt: 'nope' },
      { ...SERIES[0], id: 'PLstringCount', videoCount: '100' },
      { ...SERIES[0], id: 'PLtimestampNum', createdAt: 1767225600000, updatedAt: 1767225600000 },
    ]);
    expect(loose.map((entry) => entry.id)).toEqual([
      SERIES_ID, 'PLnegativeCount', 'PLstringCount', 'PLtimestampNum',
    ]);
    expect(loose[0]).toMatchObject({
      creatorUrl: null, videoCount: 12, thumbnailVideoId: null,
    });
    expect(loose[1]).toMatchObject({
      creatorUrl: 'https://www.youtube.com/@aiqtidar',
      videoCount: null, description: '', createdAt: '',
      updatedAt: '2027-01-02T00:00:00.000Z',
    });
    expect(loose[2].videoCount).toBeNull();
    expect(loose[3].createdAt).toBe('2026-01-01T00:00:00.000Z');
  });

  it('resolves series ids, sorts series newest, formats counts and picks related videos', () => {
    const second = ser({
      id: 'PLsecond000000000000000000000001',
      title: 'Second Series', category: 'guides', videoCount: 1,
      createdAt: '2027-02-01T00:00:00.000Z', updatedAt: '2027-02-01T00:00:00.000Z',
    });
    expect(sortSeriesNewest([SERIES[0], second]).map((entry) => entry.id)).toEqual([second.id, SERIES_ID]);
    expect(sortSeriesNewest([SERIES[0], second]).map((entry) => entry.id)).toEqual([second.id, SERIES_ID]);
    expect(seriesPath(SERIES_ID)).toBe(`/videos/series/${SERIES_ID}`);
    expect(resolveVideoSeries(SERIES, SERIES_ID)?.title).toBe(SERIES[0].title);
    expect(resolveVideoSeries(SERIES, encodeURIComponent(SERIES_ID))?.id).toBe(SERIES_ID);
    expect(resolveVideoSeries(SERIES, 'PLmissing')).toBeNull();
    expect(resolveVideoSeries(SERIES, '')).toBeNull();
    expect(seriesPageState('loading', null)).toBe('loading');
    expect(seriesPageState('error', null)).toBe('error');
    expect(seriesPageState('ready', null)).toBe('not-found');
    expect(seriesPageState('ready', SERIES[0])).toBe('ready');
    expect(seriesVideoCountLabel(SERIES[0])).toBe('663 videos');
    expect(seriesVideoCountLabel(ser({ videoCount: 1 }))).toBe('1 video');
    expect(seriesVideoCountLabel(ser({ videoCount: 0 }))).toBe('0 videos');
    expect(seriesVideoCountLabel(ser({ videoCount: null }))).toBe('');
    const guides = relatedVideosForSeries(VIDEOS, { id: 'PLx', category: 'guides' });
    expect(guides.map((video) => video.id)).toEqual(['guideCC0003', 'guideBB0002', 'guideAA0001']);
    expect(relatedVideosForSeries(VIDEOS, { id: 'PLx', category: 'guides' }, 0)).toEqual([]);
  });
});

describe('video feed loader (mocked fetchers)', () => {
  it('loads public/data/videos.json through fetchFallbackVideos with all 18 videos, the Official trailer and the seed series', async () => {
    const raw = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/videos.json'), 'utf8')) as {
      version: number; videos: unknown[]; series: unknown[];
    };
    expect(raw.version).toBe(1);
    expect(raw.videos).toHaveLength(18);
    expect(raw.series).toHaveLength(1);
    const fetchImpl = (async (input: RequestInfo | URL) => {
      expect(String(input)).toContain('data/videos.json');
      return { ok: true, status: 200, json: async () => raw };
    }) as unknown as typeof fetch;
    const catalog = await fetchFallbackVideos({ baseUrl: 'https://site.test/', fetchImpl });
    const { videos, series } = catalog;
    expect(videos).toHaveLength(18);
    expect(new Set(videos.map((video) => video.id)).size).toBe(18);
    for (const video of videos) {
      expect(video.id).toMatch(/^[A-Za-z0-9_-]{11}$/);
      expect(video.title.trim()).not.toBe('');
      expect(video.creator.trim()).not.toBe('');
      expect(VIDEO_CATEGORIES.some((category) => category.id === video.category)).toBe(true);
      expect(video.durationSeconds).toBeGreaterThan(0);
      expect(video.recordedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(video.addedAt).toBe(1798812397409);
      expect(video.updatedAt).toBe(1798812397409);
    }
    const trailer = videos.find((video) => video.id === '-z_JTU3t0Ws');
    expect(trailer?.creator).toBe('Thylacine Studios');
    expect(trailer?.category).toBe('news');
    expect(trailer?.durationSeconds).toBe(206);
    expect(trailer?.tags).toContain('Official');
    expect(isOfficialVideo(trailer!)).toBe(true);
    expect(videos.filter((video) => isOfficialVideo(video))).toHaveLength(1);
    expect(series).toHaveLength(1);
    expect(series[0]).toEqual({
      id: SERIES_ID,
      title: 'Siralim Ultimate (from Realm Depth 415 onwards)',
      creator: 'Sisyphus Reborn',
      creatorUrl: 'https://www.youtube.com/@aiqtidar',
      category: 'runs',
      description: '',
      videoCount: 663,
      thumbnailVideoId: 'zp7FOENlm0g',
      createdAt: '2027-01-02T00:00:00.000Z',
      updatedAt: '2027-01-02T00:00:00.000Z',
    });
  });

  it('extends live/fallback fetchers with series, tolerant of old Workers and invalid series entries', async () => {
    const jsonResponse = (body: unknown, status = 200) => ({
      ok: status >= 200 && status < 300,
      status,
      headers: new Headers(),
      json: async () => body,
    }) as unknown as Response;
    const jsonFetch = (body: unknown, status = 200) =>
      (async () => jsonResponse(body, status)) as unknown as typeof fetch;

    // Live payload with valid + invalid + duplicate series entries.
    const live = await fetchLiveVideos({
      apiBaseUrl: 'https://api.example',
      fetchImpl: jsonFetch({
        ok: true,
        videos: [VIDEOS[0]],
        series: [
          SERIES[0],
          SERIES[0],
          { ...SERIES[0], id: 'PLbadbadbadbadbad', category: 'nope' },
          { ...SERIES[0], id: 'PLsecond000000000000000000000001', title: 'Second', category: 'builds' },
        ],
      }),
    });
    expect(live?.videos.map((video) => video.id)).toEqual([VIDEOS[0].id]);
    expect(live?.series.map((entry) => entry.id)).toEqual([SERIES_ID, 'PLsecond000000000000000000000001']);

    // Old Worker: no series field → series [].
    const oldWorker = await fetchLiveVideos({
      apiBaseUrl: 'https://api.example',
      fetchImpl: jsonFetch({ ok: true, videos: [VIDEOS[0]] }),
    });
    expect(oldWorker?.videos).toHaveLength(1);
    expect(oldWorker?.series).toEqual([]);

    // Invalid series shape never throws; videos still load.
    for (const badSeries of ['nope', { id: SERIES_ID }, [null, 5]]) {
      const tolerant = await fetchLiveVideos({
        apiBaseUrl: 'https://api.example',
        fetchImpl: jsonFetch({ ok: true, videos: [VIDEOS[0]], series: badSeries }),
      });
      expect(tolerant?.series).toEqual([]);
      expect(tolerant?.videos).toHaveLength(1);
    }

    // Legacy bare-array body still works (no series).
    const legacyArray = await fetchLiveVideos({
      apiBaseUrl: 'https://api.example',
      fetchImpl: jsonFetch([VIDEOS[0]]),
    });
    expect(legacyArray?.videos).toHaveLength(1);
    expect(legacyArray?.series).toEqual([]);

    // Live-empty: valid empty videos + empty series stays live; fallback is never fetched.
    const liveEmptyCatalog = await fetchLiveVideos({
      apiBaseUrl: 'https://api.example',
      fetchImpl: jsonFetch({ ok: true, videos: [] }),
    });
    expect(liveEmptyCatalog).toEqual({ videos: [], series: [] });
    const emptyFeed = await fetchVideosWithFallback({
      apiBaseUrl: 'https://api.example',
      baseUrl: 'https://site.test/',
      fetchImpl: (async (input: RequestInfo | URL) => {
        if (String(input).endsWith('/v1/videos')) return jsonResponse({ ok: true, videos: [], series: [] });
        throw new Error('fallback should not be fetched for live-empty');
      }) as unknown as typeof fetch,
    });
    expect(emptyFeed).toEqual({ videos: [], series: [], source: 'live' });

    // Live success with empty videos but non-empty series preserves live series (no resurrection).
    const seriesOnlyLive = await fetchVideosWithFallback({
      apiBaseUrl: 'https://api.example',
      baseUrl: 'https://site.test/',
      fetchImpl: (async (input: RequestInfo | URL) => {
        if (String(input).endsWith('/v1/videos')) return jsonResponse({ ok: true, videos: [], series: [SERIES[0]] });
        throw new Error('fallback should not be fetched for live response');
      }) as unknown as typeof fetch,
    });
    expect(seriesOnlyLive.source).toBe('live');
    expect(seriesOnlyLive.videos).toEqual([]);
    expect(seriesOnlyLive.series).toEqual(SERIES);

    // Invalid live payloads → null.
    expect(await fetchLiveVideos({ apiBaseUrl: 'https://api.example', fetchImpl: jsonFetch({ ok: true }) })).toBeNull();
    expect(await fetchLiveVideos({ apiBaseUrl: 'https://api.example', fetchImpl: jsonFetch({ ok: true, videos: 'nope' }) })).toBeNull();
    expect(await fetchLiveVideos({ apiBaseUrl: 'https://api.example', fetchImpl: jsonFetch({ ok: false }, 503) })).toBeNull();

    // Live failure → static fallback videos + series.
    const fallbackFeed = await fetchVideosWithFallback({
      apiBaseUrl: 'https://api.example',
      baseUrl: 'https://site.test/',
      fetchImpl: (async (input: RequestInfo | URL) => {
        if (String(input).endsWith('/v1/videos')) return jsonResponse({ ok: false }, 500);
        return jsonResponse({ version: 1, videos: [VIDEOS[0]], series: [SERIES[0]] });
      }) as unknown as typeof fetch,
    });
    expect(fallbackFeed.source).toBe('fallback');
    expect(fallbackFeed.videos.map((video) => video.id)).toEqual([VIDEOS[0].id]);
    expect(fallbackFeed.series).toEqual(SERIES);

    // Fallback missing series → series []; errors → empty catalog.
    const oldFallback = await fetchFallbackVideos({
      baseUrl: 'https://site.test/',
      fetchImpl: jsonFetch({ version: 1, videos: [VIDEOS[0]] }),
    });
    expect(oldFallback).toEqual({ videos: [oldFallback.videos[0]], series: [] });
    expect(await fetchFallbackVideos({
      baseUrl: 'https://site.test/',
      fetchImpl: jsonFetch({}, 404),
    })).toEqual({ videos: [], series: [] });
    expect(await fetchFallbackVideos({
      baseUrl: 'https://site.test/',
      fetchImpl: (async () => { throw new Error('offline'); }) as unknown as typeof fetch,
    })).toEqual({ videos: [], series: [] });

    // Both live and fallback empty → none.
    const none = await fetchVideosWithFallback({
      apiBaseUrl: 'https://api.example',
      baseUrl: 'https://site.test/',
      fetchImpl: (async (input: RequestInfo | URL) => {
        if (String(input).endsWith('/v1/videos')) return jsonResponse({ ok: false }, 500);
        return jsonResponse({ version: 1, videos: [] });
      }) as unknown as typeof fetch,
    });
    expect(none).toEqual({ videos: [], series: [], source: 'none' });
  });

  it('maps live, fallback, none and thrown feeds honestly (including series)', async () => {
    const live = await loadVideosFeed(async () => ({ videos: VIDEOS, series: SERIES, source: 'live' }));
    expect(live).toEqual({ status: 'ready', videos: VIDEOS, series: SERIES, source: 'live', error: null });

    const fallback = await loadVideosFeed(async () => ({ videos: VIDEOS.slice(0, 2), source: 'fallback' }));
    expect(fallback.status).toBe('ready');
    expect(fallback.source).toBe('fallback');
    expect(fallback.videos).toHaveLength(2);
    expect(fallback.series).toEqual([]);

    const none = await loadVideosFeed(async () => ({ videos: [], source: 'none' }));
    expect(none).toEqual({ status: 'ready', videos: [], series: [], source: 'none', error: null });

    const unknown = feedStateFromResult({ videos: [], source: 'mystery' as never });
    expect(unknown.source).toBe('none');
    expect(unknown.series).toEqual([]);

    const failed = await loadVideosFeed(async () => {
      throw new Error('offline');
    });
    expect(failed).toEqual({ status: 'error', videos: [], series: [], source: 'none', error: 'offline' });
    expect(feedStateFromError(null)).toEqual({
      status: 'error', videos: [], series: [], source: 'none', error: 'Videos could not be loaded.',
    });
    expect(feedStateFromError('nope').error).toBe('nope');
  });
});

/* ==========================================================================
   Series: SeriesCard, hub Series shelf, series page
   ========================================================================== */

describe('Video series (SeriesCard, hub shelf, series page)', () => {
  it('renders SeriesCard with real thumbnail, Playlist/count/category chips and series link (no iframe)', () => {
    const html = render(createElement(SeriesCard, { series: SERIES[0] }));
    expect(html).toContain(`data-series-card="${SERIES_ID}"`);
    expect(html).toContain('data-series-category="runs"');
    expect(html).toContain('data-series-thumbnail-link');
    expect(html).toContain(`href="/videos/series/${SERIES_ID}"`);
    expect(html).toContain('src="https://i.ytimg.com/vi/zp7FOENlm0g/hqdefault.jpg"');
    expect(html).toContain('data-series-playlist-chip');
    expect(html).toContain('>Playlist<');
    expect(html).toContain('data-series-count-chip');
    expect(html).toContain('>663 videos<');
    expect(html).toContain('data-series-category-chip');
    expect(html).toContain('Runs &amp; Boss Fights');
    expect(html).toContain('data-series-title-link');
    expect(html).toContain('Siralim Ultimate (from Realm Depth 415 onwards)');
    expect(html).toContain('data-series-creator');
    expect(html).toContain('Sisyphus Reborn');
    expect(html).not.toContain('data-video-card=');
    expect(html).not.toContain('<iframe');
    expect(html).not.toContain('youtube-nocookie');
    expect(html).not.toMatch(/\stitle=/);
    expect(html).not.toMatch(/\bautoPlay\b/i);

    const unknownCount = render(createElement(SeriesCard, {
      series: ser({ videoCount: null, thumbnailVideoId: null }),
    }));
    expect(unknownCount).not.toContain('data-series-count-chip');
    expect(unknownCount).toContain('data-video-thumb-fallback');
    expect(unknownCount).not.toContain('<img');
  });

  it('adds a quiet Series shelf above category shelves without touching chips/featured/counts', () => {
    const html = render(createElement(VideosHubView, hubProps({ series: SERIES })));
    expect(html).toContain('data-video-series-shelf');
    const seriesStart = html.indexOf('data-video-series-shelf');
    const guidesStart = html.indexOf('data-video-shelf="guides"');
    const featuredStart = html.indexOf('data-videos-featured');
    expect(featuredStart).toBeGreaterThan(0);
    expect(seriesStart).toBeGreaterThan(featuredStart);
    expect(guidesStart).toBeGreaterThan(seriesStart);
    const seriesHtml = html.slice(seriesStart, guidesStart);
    expect(seriesHtml).toContain('>Series</h2>');
    expect(seriesHtml).toContain(`data-series-card="${SERIES_ID}"`);
    expect(seriesHtml).not.toContain('videos-shelf-desc');
    expect(seriesHtml).not.toContain('data-video-card=');
    // Chips still count videos only; series cards are not video cards and carry no Featured chip.
    const allChip = /<a[^>]*data-video-filter="all"[^>]*>[\s\S]*?<\/a>/.exec(html)?.[0] ?? '';
    expect(allChip).toContain('>8<');
    expect((html.match(/data-video-card="/g) ?? []).length).toBe(8);
    const seriesCardsWithFeatured = [...html.matchAll(/data-series-card[\s\S]*?<\/article>/g)]
      .filter((match) => match[0].includes('data-video-featured-chip'));
    expect(seriesCardsWithFeatured).toHaveLength(0);

    // Hidden when empty; hidden on category-filtered views.
    expect(render(createElement(VideosHubView, hubProps()))).not.toContain('data-video-series-shelf');
    const filtered = render(createElement(VideosHubView, hubProps({ series: SERIES, activeCategory: 'guides' })));
    expect(filtered).not.toContain('data-video-series-shelf');
    expect(filtered).not.toContain('data-series-card');
    // Series still show when videos are empty (live videos [] + live series).
    const seriesOnly = render(createElement(VideosHubView, hubProps({ videos: [], series: SERIES, source: 'live' })));
    expect(seriesOnly).toContain('data-videos-empty');
    expect(seriesOnly).toContain('data-video-series-shelf');
    // Live-empty with no series and no videos shows the empty state, never resurrecting fallback series.
    const liveEmpty = render(createElement(VideosHubView, hubProps({ videos: [], series: [], source: 'live' })));
    expect(liveEmpty).not.toContain('data-video-series-shelf');
  });

  it('rotates the hub Featured video daily without featuring series', () => {
    const day2 = render(createElement(VideosHubView, hubProps({ now: OTHER_DAY, series: SERIES })));
    const featuredStart = day2.indexOf('data-videos-featured');
    const seriesStart = day2.indexOf('data-video-series-shelf');
    const featuredHtml = day2.slice(featuredStart, seriesStart);
    expect(featuredHtml).toContain('data-video-card="buildBB0005"');
    expect(featuredHtml).toContain('data-video-featured-chip');
    expect(featuredHtml).not.toContain('data-series-card');
    const buildsShelf = day2.slice(day2.indexOf('data-video-shelf="builds"'), day2.indexOf('data-video-shelf="runs"'));
    expect(buildsShelf).not.toContain('data-video-card="buildBB0005"');
    expect(buildsShelf).toContain('data-video-card="buildAA0004"');
    // The other day's pick (buildAA0004) is back in its shelf.
    const day1 = render(createElement(VideosHubView, hubProps({ now: FIXED_DAY, series: SERIES })));
    const day1Featured = day1.slice(day1.indexOf('data-videos-featured'), day1.indexOf('data-video-series-shelf'));
    expect(day1Featured).toContain('data-video-card="buildAA0004"');
  });

  it('renders the series page with click-to-play playlist player, metadata, creator and related videos', () => {
    const html = render(createElement(VideoSeriesView, seriesProps()));
    expect(html).toContain('data-video-series');
    expect(html).toContain('data-video-series-state="ready"');
    expect(html).toContain(`data-video-series-id="${SERIES_ID}"`);
    expect(html).toContain('data-video-back');
    expect(html).toContain('href="/videos"');
    expect(html).toContain('All videos');
    expect(html).toContain('data-series-player');
    expect(html).toContain('data-playing="false"');
    expect(html).toContain('src="https://i.ytimg.com/vi/zp7FOENlm0g/hqdefault.jpg"');
    expect(html).toContain('aria-label="Play Siralim Ultimate (from Realm Depth 415 onwards) playlist"');
    expect(html).toContain('Play playlist');
    expect(html).not.toContain('<iframe');
    expect(html).not.toContain('youtube-nocookie');
    expect(html).toContain('<h1 class="video-watch-title" data-series-title="true">Siralim Ultimate (from Realm Depth 415 onwards)</h1>');
    expect(html).toContain('data-series-playlist-chip');
    expect(html).toContain('data-series-category');
    expect(html).toContain('href="/videos?category=runs"');
    expect(html).toContain('Runs &amp; Boss Fights');
    expect(html).toContain('data-series-creator');
    expect(html).toContain('href="https://www.youtube.com/@aiqtidar"');
    expect(html).toContain('Sisyphus Reborn');
    expect(html).toContain('data-series-count');
    expect(html).toContain('663 videos');
    expect(html).toContain('data-series-description');
    expect(html).toContain('Long-running realm depth playthrough.');
    expect(html).toContain('data-series-youtube-link');
    expect(html).toContain(`href="${youtubePlaylistUrl(SERIES_ID)}"`);
    expect(html).toContain('Open on YouTube');
    expect(html).toContain('data-series-related');
    const related = html.slice(html.indexOf('data-series-related'));
    expect(related).toContain('Related videos');
    expect(related).toContain('data-video-card="runsAA00006"');
    expect(related).not.toContain('data-video-card="buildAA0004"');
    expect(related).not.toContain('data-video-card="guideAA0001"');
    expect(html).not.toContain('data-video-featured-chip');
  });

  it('swaps in the youtube-nocookie playlist iframe only after play and hides unknown metadata', () => {
    const idle = renderToStaticMarkup(createElement(SeriesPlayFrame, { series: SERIES[0], playing: false }));
    expect(idle).toContain('data-playing="false"');
    expect(idle).not.toContain('<iframe');
    const playing = renderToStaticMarkup(createElement(SeriesPlayFrame, { series: SERIES[0], playing: true }));
    expect(playing).toContain('data-playing="true"');
    expect(playing).toContain('<iframe');
    expect(playing).toContain(`src="${youtubePlaylistEmbedUrl(SERIES_ID).replace(/&/g, '&amp;')}"`);
    expect(playing).toContain('https://www.youtube-nocookie.com/embed/videoseries?list=');
    expect(playing).toMatch(/allowFullScreen=""/i);
    expect(playing).toContain('aria-label="Siralim Ultimate (from Realm Depth 415 onwards) — YouTube playlist player"');
    expect(playing).not.toContain('<img');
    expect(playing).not.toMatch(/\stitle=/);

    const sparse = render(createElement(VideoSeriesView, seriesProps({
      series: ser({ creatorUrl: null, videoCount: null, thumbnailVideoId: null, description: '' }),
      videos: VIDEOS.filter((video) => video.category !== 'runs'),
    })));
    expect(sparse).not.toContain('data-series-count');
    expect(sparse).not.toContain('663 videos');
    expect(sparse).not.toContain('data-series-description');
    expect(sparse).not.toContain('data-series-related');
    expect(sparse).not.toContain('href="https://www.youtube.com/@aiqtidar"');
    expect(sparse).toContain('<span data-series-creator="true">Sisyphus Reborn</span>');
    expect(sparse).toContain('data-video-thumb-fallback');
    expect(sparse).toContain('Open on YouTube');
  });

  it('renders loading/error/not-found series states, fallback badge and lazy route wiring', () => {
    const loading = render(createElement(VideoSeriesView, seriesProps({ state: 'loading', series: null })));
    expect(loading).toContain('data-video-series-state="loading"');
    expect(loading).toContain('data-video-loading');
    expect(loading).toContain('aria-busy="true"');
    expect(loading).toContain('Loading series…');
    expect(loading).toContain('href="/videos"');
    expect(loading).not.toContain('<iframe');

    const error = render(createElement(VideoSeriesView, seriesProps({
      state: 'error', series: null, error: 'Videos could not be loaded.', onRetry: () => undefined,
    })));
    expect(error).toContain('data-video-series-state="error"');
    expect(error).toContain('data-video-error');
    expect(error).toContain('role="alert"');
    expect(error).toContain('Series could not load');
    expect(error).toContain('Videos could not be loaded.');
    expect(error).toContain('data-videos-retry');

    const notFound = render(createElement(VideoSeriesView, seriesProps({ state: 'not-found', series: null })));
    expect(notFound).toContain('data-video-series-state="not-found"');
    expect(notFound).toContain('data-series-not-found');
    expect(notFound).toContain('Series not found');
    expect(notFound).toContain('data-series-notfound-back');
    expect(notFound).toContain('href="/videos"');
    expect(notFound).toContain('Back to all videos');
    expect(notFound).not.toContain('data-series-player');
    expect(notFound).not.toContain('<iframe');

    const fallback = render(createElement(VideoSeriesView, seriesProps({ source: 'fallback' })));
    expect(fallback).toContain('data-videos-source="fallback"');
    expect(fallback).toContain('data-videos-fallback-badge');
    expect(fallback).toContain('>Curated fallback<');
    const live = render(createElement(VideoSeriesView, seriesProps()));
    expect(live).not.toContain('Curated fallback');

    const source = featureSource('VideoSeriesPage.tsx');
    expect(source).toContain('useParams<{ playlistId: string }>()');
    expect(source).toContain('useVideosFeed()');
    expect(source).toContain('resolveVideoSeries(');
    expect(source).toContain('seriesPageState(');
    expect(source).toContain('youtubePlaylistEmbedUrl(series.id)');
    expect(source).toMatch(/const \[playing, setPlaying\] = useState\(false\);/);
    expect(source).not.toMatch(/\bautoPlay\b/);
    expect(source).toContain('export function VideoSeriesPage');
    const appSource = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');
    expect(appSource).toContain("const VideoSeriesPage = lazy(() => import('./features/videos/VideoSeriesPage').then((m) => ({ default: m.VideoSeriesPage })));");
    expect(appSource).toContain('<Route path="/videos/series/:playlistId" element={<VideoSeriesPage />} />');

    // Deep-linked route lands on the loading state in SSR (no effects).
    const routed = render(createElement(VideoSeriesPage), [`/videos/series/${SERIES_ID}`]);
    expect(routed).toContain('data-video-series');
    expect(routed).toContain('data-video-series-state="loading"');
    expect(routed).toContain('href="/videos"');
  });
});

describe('context menus (video card, series card, watch page, series page)', () => {
  it('builds shared menu entries for videos and series with open/copy/YouTube actions', () => {
    const opened: string[] = [];
    const navigate = (to: string) => { opened.push(to); };
    const videoItems = videoMenuItems(VIDEOS[3], navigate);
    const labels = (items: ReturnType<typeof videoMenuItems>) =>
      items.map((entry) => (entry.kind === 'separator' ? '---' : entry.label));
    expect(labels(videoItems)).toEqual([
      'Open watch page', 'Copy link', 'Open on YouTube', '---', 'Copy title', 'Copy creator',
    ]);
    const seriesItems = seriesMenuItems(SERIES[0], navigate);
    expect(labels(seriesItems)).toEqual([
      'Open series page', 'Copy link', 'Open on YouTube', '---', 'Copy title', 'Copy creator',
    ]);
    for (const entry of videoItems) {
      if (entry.kind === 'item' && entry.id === 'open-watch') entry.onSelect();
    }
    for (const entry of seriesItems) {
      if (entry.kind === 'item' && entry.id !== 'open-youtube') entry.onSelect();
    }
    expect(opened).toEqual([`/videos/watch/${VIDEOS[3].id}`, `/videos/series/${SERIES_ID}`]);
    expect(isEditableContextTarget(null)).toBe(false);
  });

  it('wires ContextMenu triggers on cards and detail pages without native titles or iframe attachment', () => {
    const cardSource = featureSource('VideoCard.tsx');
    expect(cardSource).toContain('useVideoContextMenu(getMenuItems)');
    expect(cardSource).toContain('videoMenuItems(video');
    expect(cardSource).toContain('{...triggerProps}');
    expect(cardSource).toContain('{menu}');
    const seriesCardSource = featureSource('SeriesCard.tsx');
    expect(seriesCardSource).toContain('useVideoContextMenu(getMenuItems)');
    expect(seriesCardSource).toContain('seriesMenuItems(series');
    expect(seriesCardSource).toContain('{...triggerProps}');
    const watchSource = featureSource('VideoWatchPage.tsx');
    expect(watchSource).toContain('useVideoContextMenu(getMenuItems)');
    expect(watchSource).toContain('videoMenuItems(video');
    expect(watchSource).toContain('<article className="video-watch" {...triggerProps}>');
    const seriesSource = featureSource('VideoSeriesPage.tsx');
    expect(seriesSource).toContain('useVideoContextMenu(getMenuItems)');
    expect(seriesSource).toContain('seriesMenuItems(series');
    expect(seriesSource).toContain('{...triggerProps}');
    const menuSource = featureSource('videoMenu.ts');
    expect(menuSource).toContain("from '../../components/ContextMenu'");
    expect(menuSource).toContain('copyTextToClipboard');
    expect(menuSource).toContain('isEditableContextTarget');
    expect(menuSource).toContain("input, textarea, select, option, [contenteditable=\"\"], [contenteditable=\"true\"]");
    expect(menuSource).not.toMatch(/<[a-z][a-z0-9-]*\b[^>]*\stitle=/);
  });
});

/* ==========================================================================
   Accessibility + source guards (no native title, no fake/generated art)
   ========================================================================== */

describe('videos accessibility + source guards', () => {
  it('renders no native title attribute across hub/watch/series/card/player/flag markup', () => {
    const htmls = [
      render(createElement(VideosHubView, hubProps())),
      render(createElement(VideosHubView, hubProps({ series: SERIES }))),
      render(createElement(VideosHubView, hubProps({ activeCategory: 'builds' }))),
      render(createElement(VideosHubView, hubProps({ status: 'loading', videos: [], source: 'none' }))),
      render(createElement(VideosHubView, hubProps({ status: 'error', videos: [], source: 'none', error: 'x' }))),
      render(createElement(VideoWatchView, watchProps())),
      render(createElement(VideoWatchView, watchProps({ signedIn: true }))),
      render(createElement(VideoWatchView, watchProps({ state: 'not-found', video: null }))),
      render(createElement(VideoCard, { video: VIDEOS[3], variant: 'featured' })),
      render(createElement(SeriesCard, { series: SERIES[0] })),
      render(createElement(VideoSeriesView, seriesProps())),
      render(createElement(VideoSeriesView, seriesProps({ state: 'not-found', series: null }))),
      render(createElement(VideoPlayFrame, { videoId: 'buildAA0004', title: 'Builds Newest', playing: true })),
      renderToStaticMarkup(createElement(SeriesPlayFrame, { series: SERIES[0], playing: true })),
      renderToStaticMarkup(createElement(VideoFlagControl, { videoId: 'buildAA0004', signedIn: true, defaultOpen: true })),
    ];
    for (const html of htmls) {
      expect(html).not.toMatch(/\stitle=/);
    }
  });

  it('keeps feature sources free of native titles, autoplay attributes and generated art', () => {
    const files = ['VideoCard.tsx', 'SeriesCard.tsx', 'VideoSeriesPage.tsx', 'VideosHubPage.tsx', 'VideoWatchPage.tsx', 'VideoFlag.tsx', 'videoMenu.ts'];
    for (const file of files) {
      const source = featureSource(file);
      expect(source, `${file} native title`).not.toMatch(/<[a-z][a-z0-9-]*\b[^>]*\stitle=/);
      expect(source, `${file} autoplay attr`).not.toMatch(/\bautoPlay\b/);
      expect(source, `${file} fake art`).not.toMatch(/generate_image|placeholder\.com|picsum|data:image\//);
      if (file !== 'VideoFlag.tsx') {
        expect(source, `${file} external yt urls`).not.toMatch(/https:\/\/(?:www\.)?youtube(?:-nocookie)?\.com\/(?:embed|watch|thumbnail)/);
      }
    }
    const css = fs.readFileSync(path.join(ROOT, 'src/features/videos/videos.css'), 'utf8');
    // 11px UI floor, 12px body: no sub-11px font sizes.
    const sizes = [...css.matchAll(/font-size\s*:\s*([0-9.]+)px/g)].map((m) => Number(m[1]));
    expect(sizes.length).toBeGreaterThan(0);
    expect(sizes.filter((size) => size < 11)).toEqual([]);
    expect(css).toContain('prefers-reduced-motion: reduce');
    expect(css).toContain('overflow-x: clip');
    expect(css).not.toMatch(/border-radius\s*:\s*(?:[4-9]|\d{2,})px/);
  });
});

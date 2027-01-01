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
  VIDEO_CATEGORIES, VIDEO_FLAG_REASONS, fetchFallbackVideos, formatVideoDate, formatVideoDuration,
  youtubeEmbedUrl, youtubeThumbnailUrl, youtubeWatchUrl, type CommunityVideo,
} from '../../lib/videos';
import { VideoCard, VideoPlayFrame, VideoPlayer, VideoPoster } from './VideoCard';
import { VideoFlagControl, VideoFlagForm, submitVideoFlag, videoFlagErrorMessage } from './VideoFlag';
import { VideosHubPage, VideosHubView } from './VideosHubPage';
import { VideoWatchPage, VideoWatchView } from './VideoWatchPage';
import {
  RELATED_VIDEO_LIMIT, categoryShelves, featuredVideo, filterVideosByCategory, homeVideoShelves,
  hubVideoShelves, isOfficialVideo, parseVideoCategory, relatedVideos, resolveWatchVideo,
  sortVideosNewest, videoCategoryCounts, videoDateLabel, videoDurationLabel,
  videoRecordedDateLabel, videoTags, watchPageState,
} from './videoModel';
import { feedStateFromError, feedStateFromResult, loadVideosFeed } from './videoFeed';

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

const render = (node: ReturnType<typeof createElement>, entries: string[] = ['/']) =>
  renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: entries }, node));

const hubProps = (overrides: Partial<Parameters<typeof VideosHubView>[0]> = {}) => ({
  status: 'ready' as const,
  videos: VIDEOS,
  source: 'live' as const,
  error: null,
  activeCategory: null,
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

/* ==========================================================================
   Pure model: newest sort, category shelves, featured, related, deep-link parsing
   ========================================================================== */

describe('video model (newest sort, shelves, deep links, related)', () => {
  it('features the most recently added video (addedAt desc, recordedOn tie-break) with stable tie-breaks', () => {
    expect(featuredVideo(VIDEOS)?.id).toBe('buildAA0004');
    // A later addedAt wins even when its recorded date is older.
    const addedLater = [
      vid({ id: 'addedAA0001', title: 'Added Newer', recordedOn: '2023-01-01', addedAt: T(2025, 7, 1) }),
      vid({ id: 'recorded001', title: 'Recorded Newer', recordedOn: '2025-06-30', addedAt: T(2025, 1, 1) }),
    ];
    expect(featuredVideo(addedLater)?.id).toBe('addedAA0001');
    // Same addedAt falls back to recordedOn desc.
    const recordedTie = [
      vid({ id: 'recordedA01', title: 'Old Recording', recordedOn: '2024-01-01', addedAt: T(2025, 5, 5) }),
      vid({ id: 'recordedB01', title: 'New Recording', recordedOn: '2025-09-09', addedAt: T(2025, 5, 5) }),
    ];
    expect(featuredVideo(recordedTie)?.id).toBe('recordedB01');
    const addedOnly = [
      vid({ id: 'addedAA0001', title: 'Added Newer', recordedOn: null, addedAt: T(2025, 7, 1) }),
      vid({ id: 'recorded001', title: 'Recorded Older', recordedOn: '2025-06-30', addedAt: T(2025, 1, 1) }),
    ];
    expect(featuredVideo(addedOnly)?.id).toBe('addedAA0001');
    expect(featuredVideo([])).toBeNull();
    const tie = [
      vid({ id: 'tieBB000002', title: 'Beta', recordedOn: '2025-05-05', addedAt: T(2025, 5, 5) }),
      vid({ id: 'tieAA000001', title: 'Alpha', recordedOn: '2025-05-05', addedAt: T(2025, 5, 5) }),
    ];
    expect(sortVideosNewest(tie).map((video) => video.id)).toEqual(['tieAA000001', 'tieBB000002']);
    expect(sortVideosNewest(VIDEOS)[0].id).toBe('buildAA0004');
    // Does not mutate the input list.
    expect(VIDEOS[0].id).toBe('guideAA0001');
  });

  it('promotes a newly added video (later addedAt) to Featured and keeps it in shelves once it is not Featured', () => {
    const newer = vid({ id: 'newestAA001', title: 'Brand New Run', category: 'runs', recordedOn: '2024-01-01', addedAt: T(2026, 1, 1) });
    const withNew = [...VIDEOS, newer];
    expect(featuredVideo(withNew)?.id).toBe('newestAA001');
    const home = homeVideoShelves(withNew);
    expect(home.find((shelf) => shelf.category === 'runs')?.total).toBe(2);
    expect(home.find((shelf) => shelf.category === 'runs')?.videos.some((video) => video.id === 'newestAA001')).toBe(false);
    // Once an even newer video is Featured, the previous addition shows in its category shelf first.
    const evenNewer = vid({ id: 'newestBB002', title: 'Even Newer Guide', category: 'guides', recordedOn: '2024-02-01', addedAt: T(2026, 2, 1) });
    const withTwo = [...withNew, evenNewer];
    expect(featuredVideo(withTwo)?.id).toBe('newestBB002');
    const runsShelf = homeVideoShelves(withTwo).find((shelf) => shelf.category === 'runs');
    expect(runsShelf?.videos[0]?.id).toBe('newestAA001');
    // Category-filtered results include the newest added video too.
    expect(filterVideosByCategory(withTwo, 'runs')[0].id).toBe('newestAA001');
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

    const home = homeVideoShelves(VIDEOS);
    expect(home.map((shelf) => shelf.category)).toEqual(['guides', 'builds', 'runs', 'news', 'community']);
    expect(home.map((shelf) => shelf.total)).toEqual([3, 2, 1, 1, 1]);
    expect(home[0].videos.map((video) => video.id)).toEqual(['guideCC0003', 'guideBB0002', 'guideAA0001']);
    expect(home[0].label).toBe('Guides');
    expect(home.every((shelf) => !('description' in shelf))).toBe(true);
    // Featured (buildAA0004) is excluded from its builds shelf; total still reports the category count.
    const homeBuilds = home.find((shelf) => shelf.category === 'builds')!;
    expect(homeBuilds.total).toBe(2);
    expect(homeBuilds.videos.map((video) => video.id)).toEqual(['buildBB0005']);
    const homeCardIds = [featuredVideo(VIDEOS)!.id, ...home.flatMap((shelf) => shelf.videos.map((video) => video.id))];
    expect(new Set(homeCardIds).size).toBe(VIDEOS.length);

    // Empty categories stay present on the homepage with an empty list.
    const onlyGuides = VIDEOS.filter((video) => video.category === 'guides');
    const emptyShelves = homeVideoShelves(onlyGuides);
    expect(emptyShelves).toHaveLength(5);
    expect(emptyShelves.map((shelf) => shelf.category)).toEqual(['guides', 'builds', 'runs', 'news', 'community']);
    expect(featuredVideo(onlyGuides)?.id).toBe('guideCC0003');
    expect(emptyShelves[0].videos.map((video) => video.id)).toEqual(['guideBB0002', 'guideAA0001']);
    expect(emptyShelves.slice(1).every((shelf) => shelf.videos.length === 0 && shelf.total === 0)).toBe(true);

    const manyGuides = Array.from({ length: 6 }, (_, i) => vid({
      id: `guideZZ000${i}`, title: `Guide ${i}`, category: 'guides', recordedOn: `2025-01-0${i + 1}`,
    }));
    const capped = homeVideoShelves(manyGuides);
    expect(capped).toHaveLength(5);
    expect(capped[0].total).toBe(6);
    // One of the six is Featured (guideZZ0005 by recordedOn tie-break), leaving four shelf cards + one featured.
    expect(capped[0].videos).toHaveLength(4);
    expect(capped[0].videos.map((video) => video.id)).toEqual([
      'guideZZ0004', 'guideZZ0003', 'guideZZ0002', 'guideZZ0001',
    ]);
    expect(featuredVideo(manyGuides)?.id).toBe('guideZZ0005');

    const hub = hubVideoShelves(VIDEOS);
    expect(hub.map((shelf) => shelf.category)).toEqual(['guides', 'builds', 'runs', 'news', 'community']);
    expect(hub.every((shelf) => !('description' in shelf))).toBe(true);
    const hubBuilds = hub.find((shelf) => shelf.category === 'builds')!;
    expect(hubBuilds.videos.map((video) => video.id)).toEqual(['buildBB0005']);
    expect(categoryShelves([], {})).toEqual([]);
    // Hub skips categories that only contained the Featured video.
    expect(hubVideoShelves(onlyGuides).map((shelf) => shelf.category)).toEqual(['guides']);
    expect(hubVideoShelves(onlyGuides)[0].videos.map((video) => video.id)).toEqual(['guideBB0002', 'guideAA0001']);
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

describe('video feed loader (mocked fetchers)', () => {
  it('loads public/data/videos.json through fetchFallbackVideos with all 18 videos and the Official trailer', async () => {
    const raw = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/videos.json'), 'utf8')) as {
      version: number; videos: unknown[];
    };
    expect(raw.version).toBe(1);
    expect(raw.videos).toHaveLength(18);
    const fetchImpl = (async (input: RequestInfo | URL) => {
      expect(String(input)).toContain('data/videos.json');
      return { ok: true, status: 200, json: async () => raw };
    }) as unknown as typeof fetch;
    const videos = await fetchFallbackVideos({ baseUrl: 'https://site.test/', fetchImpl });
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
  });

  it('maps live, fallback, none and thrown feeds honestly', async () => {
    const live = await loadVideosFeed(async () => ({ videos: VIDEOS, source: 'live' }));
    expect(live).toEqual({ status: 'ready', videos: VIDEOS, source: 'live', error: null });

    const fallback = await loadVideosFeed(async () => ({ videos: VIDEOS.slice(0, 2), source: 'fallback' }));
    expect(fallback.status).toBe('ready');
    expect(fallback.source).toBe('fallback');
    expect(fallback.videos).toHaveLength(2);

    const none = await loadVideosFeed(async () => ({ videos: [], source: 'none' }));
    expect(none).toEqual({ status: 'ready', videos: [], source: 'none', error: null });

    const unknown = feedStateFromResult({ videos: [], source: 'mystery' as never });
    expect(unknown.source).toBe('none');

    const failed = await loadVideosFeed(async () => {
      throw new Error('offline');
    });
    expect(failed).toEqual({ status: 'error', videos: [], source: 'none', error: 'offline' });
    expect(feedStateFromError(null)).toEqual({
      status: 'error', videos: [], source: 'none', error: 'Videos could not be loaded.',
    });
    expect(feedStateFromError('nope').error).toBe('nope');
  });
});

/* ==========================================================================
   Accessibility + source guards (no native title, no fake/generated art)
   ========================================================================== */

describe('videos accessibility + source guards', () => {
  it('renders no native title attribute across hub/watch/card/player/flag markup', () => {
    const htmls = [
      render(createElement(VideosHubView, hubProps())),
      render(createElement(VideosHubView, hubProps({ activeCategory: 'builds' }))),
      render(createElement(VideosHubView, hubProps({ status: 'loading', videos: [], source: 'none' }))),
      render(createElement(VideosHubView, hubProps({ status: 'error', videos: [], source: 'none', error: 'x' }))),
      render(createElement(VideoWatchView, watchProps())),
      render(createElement(VideoWatchView, watchProps({ signedIn: true }))),
      render(createElement(VideoWatchView, watchProps({ state: 'not-found', video: null }))),
      render(createElement(VideoCard, { video: VIDEOS[3], variant: 'featured' })),
      render(createElement(VideoPlayFrame, { videoId: 'buildAA0004', title: 'Builds Newest', playing: true })),
      renderToStaticMarkup(createElement(VideoFlagControl, { videoId: 'buildAA0004', signedIn: true, defaultOpen: true })),
    ];
    for (const html of htmls) {
      expect(html).not.toMatch(/\stitle=/);
    }
  });

  it('keeps feature sources free of native titles, autoplay attributes and generated art', () => {
    const files = ['VideoCard.tsx', 'VideosHubPage.tsx', 'VideoWatchPage.tsx', 'VideoFlag.tsx'];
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

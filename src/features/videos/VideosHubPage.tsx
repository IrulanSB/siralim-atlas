import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, RefreshCw } from 'lucide-react';
import {
  VIDEO_CATEGORIES, VIDEO_CATEGORY_LABEL, type CommunityVideo, type CommunityVideoSeries,
  type VideoCategory,
} from '../../lib/videos';
import { SeriesCard } from './SeriesCard';
import { VideoCard } from './VideoCard';
import { useVideosFeed } from './videoFeed';
import {
  featuredVideo, filterVideosByCategory, hubVideoShelves, parseVideoCategory, sortSeriesNewest,
  sortVideosNewest, videoCategoryCounts,
  type VideoSource, type VideosFeedStatus,
} from './videoModel';
import './videos.css';

export interface VideosHubViewProps {
  status: VideosFeedStatus;
  videos: CommunityVideo[];
  series?: CommunityVideoSeries[];
  source: VideoSource;
  error?: string | null;
  activeCategory: VideoCategory | null;
  /** Injectable clock for deterministic Featured rotation in tests. */
  now?: number;
  onRetry?: () => void;
}

export function VideosHubView({
  status, videos, series = [], source, error, activeCategory, now, onRetry,
}: VideosHubViewProps) {
  const sorted = useMemo(() => sortVideosNewest(videos), [videos]);
  const sortedSeries = useMemo(() => sortSeriesNewest(series), [series]);
  const counts = useMemo(() => videoCategoryCounts(sorted), [sorted]);
  const featured = useMemo(() => featuredVideo(sorted, now), [sorted, now]);
  const shelves = useMemo(() => hubVideoShelves(sorted, featured?.id ?? null), [sorted, featured]);
  const activeMeta = activeCategory ? VIDEO_CATEGORIES.find((cat) => cat.id === activeCategory) ?? null : null;
  const filtered = useMemo(() => filterVideosByCategory(sorted, activeCategory), [sorted, activeCategory]);
  const ready = status === 'ready';
  const activeLabel = activeMeta?.label ?? (activeCategory ? VIDEO_CATEGORY_LABEL[activeCategory] : '');

  return (
    <main
      className="videos-page"
      data-videos-hub
      data-videos-status={status}
      data-videos-source={source}
      data-videos-filter={activeCategory ?? 'all'}
    >
      <div className="videos-wrap">
        <header className="videos-hero">
          <h1 className="videos-hero-title">Videos</h1>
          {source === 'fallback' ? (
            <span className="videos-fallback-badge" data-videos-fallback-badge>Curated fallback</span>
          ) : null}
        </header>

        {ready ? (
          <nav className="videos-filters" aria-label="Video categories" data-video-filters>
            <Link
              className={`videos-chip${activeCategory === null ? ' is-active' : ''}`}
              to="/videos"
              aria-current={activeCategory === null ? 'true' : undefined}
              data-video-filter="all"
            >
              All <span className="videos-chip-count">{sorted.length}</span>
            </Link>
            {VIDEO_CATEGORIES.map((category) => (
              <Link
                key={category.id}
                className={`videos-chip${activeCategory === category.id ? ' is-active' : ''}`}
                to={`/videos?category=${category.id}`}
                aria-current={activeCategory === category.id ? 'true' : undefined}
                data-video-filter={category.id}
              >
                {category.label} <span className="videos-chip-count">{counts[category.id] ?? 0}</span>
              </Link>
            ))}
          </nav>
        ) : null}

        {ready && source === 'fallback' ? (
          <p className="videos-fallback-note" data-videos-fallback-note>
            Curated fallback — live video feed unavailable, showing curated videos bundled with Atlas.
          </p>
        ) : null}

        {status === 'loading' ? (
          <section className="videos-state" role="status" aria-busy="true" data-videos-loading>
            <div className="videos-skeleton-grid" aria-hidden="true">
              <span className="videos-skeleton-card" />
              <span className="videos-skeleton-card" />
              <span className="videos-skeleton-card" />
            </div>
            <p className="videos-state-text">Loading videos…</p>
          </section>
        ) : null}

        {status === 'error' ? (
          <section className="videos-state" role="alert" data-videos-error>
            <h2 className="videos-state-title">Videos could not load</h2>
            <p className="videos-state-text">{error || 'Check your connection and retry.'}</p>
            {onRetry ? (
              <button type="button" className="btn btn-sm btn-primary" onClick={onRetry} data-videos-retry>
                <RefreshCw size={13} aria-hidden="true" /> Retry
              </button>
            ) : null}
          </section>
        ) : null}

        {ready && sorted.length === 0 ? (
          <section className="videos-state" data-videos-empty>
            <h2 className="videos-state-title">No videos yet</h2>
            <p className="videos-state-text">Videos will appear here soon.</p>
            <Link className="videos-state-link" to="/">Back to home</Link>
          </section>
        ) : null}

        {ready && sorted.length > 0 && activeCategory ? (
          <section className="videos-shelf" data-video-shelf={activeCategory}>
            <div className="videos-shelf-head">
              <h2 className="videos-shelf-title" id="videos-category-title">{activeLabel}</h2>
              <Link className="videos-shelf-all" to="/videos" data-videos-show-all>
                All videos <ArrowRight size={12} aria-hidden="true" />
              </Link>
            </div>
            {filtered.length > 0 ? (
              <div className="videos-grid" data-videos-results>
                {filtered.map((video) => <VideoCard key={video.id} video={video} />)}
              </div>
            ) : (
              <div className="videos-state" data-videos-category-empty>
                <h3 className="videos-state-title">No {activeLabel} videos yet</h3>
                <p className="videos-state-text">Videos in this category will appear here soon.</p>
                <Link className="videos-state-link" to="/videos">Show all videos</Link>
              </div>
            )}
          </section>
        ) : null}

        {ready && activeCategory === null && (sorted.length > 0 || sortedSeries.length > 0) ? (
          <>
            {featured ? (
              <section className="videos-featured" data-videos-featured aria-labelledby="videos-featured-title">
                <div className="videos-block-head">
                  <h2 className="videos-block-title" id="videos-featured-title">Featured</h2>
                </div>
                <VideoCard video={featured} variant="featured" headingLevel={3} />
              </section>
            ) : null}
            {sortedSeries.length > 0 ? (
              <section
                className="videos-shelf videos-series-shelf"
                data-video-series-shelf
                aria-labelledby="videos-series-title"
              >
                <div className="videos-shelf-head">
                  <h2 className="videos-shelf-title" id="videos-series-title">Series</h2>
                </div>
                <div className={`videos-grid${sortedSeries.length <= 3 ? ' videos-grid--few' : ''}`}>
                  {sortedSeries.map((item) => <SeriesCard key={item.id} series={item} />)}
                </div>
              </section>
            ) : null}
            {shelves.map((shelf) => (
              <section
                key={shelf.category}
                className="videos-shelf"
                data-video-shelf={shelf.category}
                aria-labelledby={`videos-shelf-${shelf.category}`}
              >
                <div className="videos-shelf-head">
                  <h2 className="videos-shelf-title" id={`videos-shelf-${shelf.category}`}>{shelf.label}</h2>
                  <Link
                    className="videos-shelf-all"
                    to={`/videos?category=${shelf.category}`}
                    data-video-shelf-all={shelf.category}
                  >
                    All {shelf.total} <ArrowRight size={12} aria-hidden="true" />
                  </Link>
                </div>
                <div className={`videos-grid${shelf.videos.length <= 3 ? ' videos-grid--few' : ''}`}>
                  {shelf.videos.map((video) => <VideoCard key={video.id} video={video} />)}
                </div>
              </section>
            ))}
          </>
        ) : null}
      </div>
    </main>
  );
}

export function VideosHubPage() {
  const [searchParams] = useSearchParams();
  const activeCategory = parseVideoCategory(searchParams.get('category'));
  const feed = useVideosFeed();
  return (
    <VideosHubView
      status={feed.status}
      videos={feed.videos}
      series={feed.series ?? []}
      source={feed.source}
      error={feed.error}
      activeCategory={activeCategory}
      onRetry={feed.reload}
    />
  );
}

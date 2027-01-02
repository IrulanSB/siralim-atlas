import { useCallback, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, ExternalLink, Play, RefreshCw } from 'lucide-react';
import {
  VIDEO_CATEGORY_LABEL, youtubePlaylistEmbedUrl, youtubePlaylistUrl, youtubeThumbnailUrl,
  type CommunityVideo, type CommunityVideoSeries,
} from '../../lib/videos';
import { VideoCard, VideoPoster } from './VideoCard';
import { useVideosFeed } from './videoFeed';
import {
  RELATED_VIDEO_LIMIT, relatedVideosForSeries, resolveVideoSeries, seriesPageState,
  seriesVideoCountLabel, sortSeriesNewest, sortVideosNewest, videoCategoryPath,
  type VideoSource, type VideoWatchState,
} from './videoModel';
import { seriesMenuItems, useVideoContextMenu } from './videoMenu';
import './videos.css';

/* --------------------------------------------------------------------------
   Playlist frame — click-to-play real thumbnail → youtube-nocookie playlist
   iframe. No iframe renders (and nothing autoplays) until the user clicks play.
   -------------------------------------------------------------------------- */

export interface SeriesPlayFrameProps {
  series: Pick<CommunityVideoSeries, 'id' | 'title' | 'thumbnailVideoId'>;
  playing?: boolean;
  onPlay?: () => void;
}

export function SeriesPlayFrame({ series, playing = false, onPlay }: SeriesPlayFrameProps) {
  const [thumbFailed, setThumbFailed] = useState(false);
  const thumbnailId = series.thumbnailVideoId;

  if (playing) {
    return (
      <div
        className="video-frame video-frame--hero is-playing"
        data-series-player
        data-playing="true"
        data-series-id={series.id}
      >
        <iframe
          className="video-iframe"
          src={youtubePlaylistEmbedUrl(series.id)}
          aria-label={`${series.title} — YouTube playlist player`}
          allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          loading="lazy"
          data-series-iframe
        />
      </div>
    );
  }

  return (
    <div
      className="video-frame video-frame--hero"
      data-series-player
      data-playing="false"
      data-series-id={series.id}
    >
      <VideoPoster
        src={thumbnailId ? youtubeThumbnailUrl(thumbnailId) : ''}
        failed={!thumbnailId || thumbFailed}
        onError={() => setThumbFailed(true)}
      />
      <span className="video-scrim" aria-hidden="true" />
      <button
        type="button"
        className="video-play-btn"
        onClick={onPlay}
        aria-label={`Play ${series.title} playlist`}
        data-series-play
      >
        <span className="video-play-pill">
          <Play size={22} fill="currentColor" aria-hidden="true" />
          <span>Play playlist</span>
        </span>
      </button>
    </div>
  );
}

function SeriesPlayer({
  series,
}: {
  series: Pick<CommunityVideoSeries, 'id' | 'title' | 'thumbnailVideoId'>;
}) {
  const [playing, setPlaying] = useState(false);
  return (
    <SeriesPlayFrame
      series={series}
      playing={playing}
      onPlay={() => setPlaying(true)}
    />
  );
}

/* --------------------------------------------------------------------------
   Series page view + route container
   -------------------------------------------------------------------------- */

export interface VideoSeriesViewProps {
  state: VideoWatchState;
  series: CommunityVideoSeries | null;
  videos: CommunityVideo[];
  source: VideoSource;
  error?: string | null;
  onRetry?: () => void;
}

function SeriesBackLink() {
  return (
    <nav className="video-watch-nav" aria-label="Series navigation">
      <Link to="/videos" className="video-back" data-video-back>
        <ArrowLeft size={13} aria-hidden="true" /> All videos
      </Link>
    </nav>
  );
}

export function VideoSeriesView({
  state, series, videos, source, error, onRetry,
}: VideoSeriesViewProps) {
  const navigate = useNavigate();
  const getMenuItems = useCallback(
    () => (series ? seriesMenuItems(series, (to) => navigate(to)) : []),
    [series, navigate],
  );
  const { menu, triggerProps } = useVideoContextMenu(getMenuItems);
  const related = useMemo(
    () => (series ? relatedVideosForSeries(videos, series, RELATED_VIDEO_LIMIT) : []),
    [videos, series],
  );

  if (state === 'loading') {
    return (
      <main
        className="videos-page video-watch-page video-series-page"
        data-video-series
        data-video-series-state="loading"
        aria-busy="true"
      >
        <div className="videos-wrap">
          <SeriesBackLink />
          <section className="videos-state" role="status" data-video-loading>
            <span className="videos-skeleton-hero" aria-hidden="true" />
            <p className="videos-state-text">Loading series…</p>
          </section>
        </div>
      </main>
    );
  }

  if (state === 'error') {
    return (
      <main
        className="videos-page video-watch-page video-series-page"
        data-video-series
        data-video-series-state="error"
      >
        <div className="videos-wrap">
          <SeriesBackLink />
          <section className="videos-state" role="alert" data-video-error>
            <h1 className="videos-state-title">Series could not load</h1>
            <p className="videos-state-text">{error || 'Check your connection and retry.'}</p>
            {onRetry ? (
              <button type="button" className="btn btn-sm btn-primary" onClick={onRetry} data-videos-retry>
                <RefreshCw size={13} aria-hidden="true" /> Retry
              </button>
            ) : null}
          </section>
        </div>
      </main>
    );
  }

  if (state !== 'ready' || !series) {
    return (
      <main
        className="videos-page video-watch-page video-series-page"
        data-video-series
        data-video-series-state="not-found"
        data-series-not-found
      >
        <div className="videos-wrap">
          <SeriesBackLink />
          <section className="videos-state" role="alert">
            <h1 className="videos-state-title">Series not found</h1>
            <p className="videos-state-text">
              This series isn&apos;t in the curated Atlas collection. The link may be wrong or the series may
              have been removed by its curator.
            </p>
            <Link className="btn btn-sm btn-primary" to="/videos" data-series-notfound-back>
              Back to all videos
            </Link>
          </section>
        </div>
      </main>
    );
  }

  const categoryLabel = VIDEO_CATEGORY_LABEL[series.category];
  const countLabel = seriesVideoCountLabel(series);
  const seriesUrl = youtubePlaylistUrl(series.id);

  return (
    <main
      className="videos-page video-watch-page video-series-page"
      data-video-series
      data-video-series-state="ready"
      data-video-series-id={series.id}
      data-videos-source={source}
    >
      <div className="videos-wrap">
        <div className="video-watch-top">
          <SeriesBackLink />
          {source === 'fallback' ? (
            <span className="videos-fallback-badge" data-videos-fallback-badge>Curated fallback</span>
          ) : null}
        </div>
        <article className="video-watch video-series" {...triggerProps}>
          <div className="video-watch-player">
            <SeriesPlayer
              key={series.id}
              series={{
                id: series.id,
                title: series.title,
                thumbnailVideoId: series.thumbnailVideoId,
              }}
            />
          </div>
          <div className="video-watch-main">
            <header className="video-watch-head">
              <div className="video-watch-badges">
                <span className="video-playlist-chip" data-series-playlist-chip>Playlist</span>
                <Link
                  className="video-cat-chip"
                  to={videoCategoryPath(series.category)}
                  data-series-category
                >
                  {categoryLabel}
                </Link>
              </div>
              <h1 className="video-watch-title" data-series-title>{series.title}</h1>
              <p className="video-watch-meta">
                {series.creatorUrl ? (
                  <a
                    className="video-creator-link"
                    href={series.creatorUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-series-creator
                  >
                    {series.creator}
                  </a>
                ) : (
                  <span data-series-creator>{series.creator}</span>
                )}
                {countLabel ? (
                  <>
                    <span className="video-card-dot" aria-hidden="true">·</span>
                    <span data-series-count>{countLabel}</span>
                  </>
                ) : null}
              </p>
            </header>
            {series.description ? (
              <p className="video-watch-desc" data-series-description>{series.description}</p>
            ) : null}
            <div className="video-watch-actions">
              <a
                className="btn btn-sm btn-primary"
                href={seriesUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-series-youtube-link
              >
                <ExternalLink size={13} aria-hidden="true" /> Open on YouTube
              </a>
            </div>
          </div>
          {menu}
        </article>

        {related.length > 0 ? (
          <section
            className="videos-shelf video-related video-series-related"
            data-series-related
            aria-labelledby="series-related-title"
          >
            <div className="videos-shelf-head">
              <div>
                <p className="obs-kicker">More in {categoryLabel}</p>
                <h2 className="videos-shelf-title" id="series-related-title">Related videos</h2>
              </div>
              <Link
                className="videos-shelf-all"
                to={videoCategoryPath(series.category)}
                data-series-related-all
              >
                All {categoryLabel} <ArrowRight size={12} aria-hidden="true" />
              </Link>
            </div>
            <div className="videos-grid">
              {related.map((item) => (
                <VideoCard key={item.id} video={item} headingLevel={3} />
              ))}
            </div>
          </section>
        ) : null}
      </div>
    </main>
  );
}

export function VideoSeriesPage() {
  const params = useParams<{ playlistId: string }>();
  const playlistId = params.playlistId ?? '';
  const feed = useVideosFeed();
  const videos = useMemo(() => sortVideosNewest(feed.videos), [feed.videos]);
  const seriesList = useMemo(() => sortSeriesNewest(feed.series ?? []), [feed.series]);
  const series = useMemo(() => resolveVideoSeries(seriesList, playlistId), [seriesList, playlistId]);
  const state = seriesPageState(feed.status, series);
  return (
    <VideoSeriesView
      state={state}
      series={series}
      videos={videos}
      source={feed.source}
      error={feed.error}
      onRetry={feed.reload}
    />
  );
}

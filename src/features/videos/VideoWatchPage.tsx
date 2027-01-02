import { useCallback, useMemo } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, ExternalLink, RefreshCw } from 'lucide-react';
import {
  VIDEO_CATEGORY_LABEL, youtubeWatchUrl, type CommunityVideo,
} from '../../lib/videos';
import { useAuthSession } from '../account/CloudSyncProvider';
import { VideoCard, VideoPlayer } from './VideoCard';
import { VideoFlagControl, type VideoFlagFetcher } from './VideoFlag';
import { useVideosFeed } from './videoFeed';
import {
  RELATED_VIDEO_LIMIT, isOfficialVideo, relatedVideos, resolveWatchVideo, sortVideosNewest,
  videoCategoryPath, videoDurationLabel, videoRecordedDateLabel, videoTags, watchPageState,
  type VideoSource, type VideoWatchState,
} from './videoModel';
import { useVideoContextMenu, videoMenuItems } from './videoMenu';
import './videos.css';

export interface VideoWatchViewProps {
  state: VideoWatchState;
  video: CommunityVideo | null;
  videos: CommunityVideo[];
  source: VideoSource;
  error?: string | null;
  signedIn: boolean;
  onRetry?: () => void;
  flagFetcher?: VideoFlagFetcher;
}

function WatchBackLink() {
  return (
    <nav className="video-watch-nav" aria-label="Video navigation">
      <Link to="/videos" className="video-back" data-video-back>
        <ArrowLeft size={13} aria-hidden="true" /> All videos
      </Link>
    </nav>
  );
}

export function VideoWatchView({
  state, video, videos, source, error, signedIn, onRetry, flagFetcher,
}: VideoWatchViewProps) {
  const navigate = useNavigate();
  const getMenuItems = useCallback(
    () => (video ? videoMenuItems(video, (to) => navigate(to)) : []),
    [video, navigate],
  );
  const { menu, triggerProps } = useVideoContextMenu(getMenuItems);
  const related = useMemo(
    () => (video ? relatedVideos(videos, video, RELATED_VIDEO_LIMIT) : []),
    [videos, video],
  );

  if (state === 'loading') {
    return (
      <main
        className="videos-page video-watch-page"
        data-video-watch
        data-video-watch-state="loading"
        aria-busy="true"
      >
        <div className="videos-wrap">
          <WatchBackLink />
          <section className="videos-state" role="status" data-video-loading>
            <span className="videos-skeleton-hero" aria-hidden="true" />
            <p className="videos-state-text">Loading video…</p>
          </section>
        </div>
      </main>
    );
  }

  if (state === 'error') {
    return (
      <main
        className="videos-page video-watch-page"
        data-video-watch
        data-video-watch-state="error"
      >
        <div className="videos-wrap">
          <WatchBackLink />
          <section className="videos-state" role="alert" data-video-error>
            <h1 className="videos-state-title">Video could not load</h1>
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

  if (state !== 'ready' || !video) {
    return (
      <main
        className="videos-page video-watch-page"
        data-video-watch
        data-video-watch-state="not-found"
        data-video-not-found
      >
        <div className="videos-wrap">
          <WatchBackLink />
          <section className="videos-state" role="alert">
            <h1 className="videos-state-title">Video not found</h1>
            <p className="videos-state-text">
              This video isn&apos;t in the curated Atlas collection. The link may be wrong or the video may
              have been removed by its curator.
            </p>
            <Link className="btn btn-sm btn-primary" to="/videos" data-video-notfound-back>
              Back to all videos
            </Link>
          </section>
        </div>
      </main>
    );
  }

  const categoryLabel = VIDEO_CATEGORY_LABEL[video.category];
  const official = isOfficialVideo(video);
  const duration = videoDurationLabel(video);
  const recorded = videoRecordedDateLabel(video);
  const tags = videoTags(video);

  return (
    <main
      className="videos-page video-watch-page"
      data-video-watch
      data-video-watch-state="ready"
      data-video-watch-id={video.id}
      data-videos-source={source}
    >
      <div className="videos-wrap">
        <div className="video-watch-top">
          <WatchBackLink />
          {source === 'fallback' ? (
            <span className="videos-fallback-badge" data-videos-fallback-badge>Curated fallback</span>
          ) : null}
        </div>
        <article className="video-watch" {...triggerProps}>
          <div className="video-watch-player">
            <VideoPlayer videoId={video.id} title={video.title} variant="hero" duration={duration} />
          </div>
          <div className="video-watch-main">
            <header className="video-watch-head">
              <div className="video-watch-badges">
                <Link className="video-cat-chip" to={videoCategoryPath(video.category)} data-video-category>
                  {categoryLabel}
                </Link>
                {official ? (
                  <span className="video-official-chip" data-video-official>Official</span>
                ) : null}
              </div>
              <h1 className="video-watch-title">{video.title}</h1>
              <p className="video-watch-meta">
                {video.creatorUrl ? (
                  <a
                    className="video-creator-link"
                    href={video.creatorUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-video-creator
                  >
                    {video.creator}
                  </a>
                ) : (
                  <span data-video-creator>{video.creator}</span>
                )}
                {recorded ? (
                  <>
                    <span className="video-card-dot" aria-hidden="true">·</span>
                    <span data-video-date>{recorded}</span>
                  </>
                ) : null}
                {duration ? (
                  <>
                    <span className="video-card-dot" aria-hidden="true">·</span>
                    <span data-video-duration>{duration}</span>
                  </>
                ) : null}
              </p>
            </header>
            {video.description ? (
              <p className="video-watch-desc" data-video-description>{video.description}</p>
            ) : null}
            {tags.length > 0 ? (
              <ul className="video-tags" aria-label="Tags">
                {tags.map((tag) => (
                  <li key={tag} className="video-tag" data-video-tag>{tag}</li>
                ))}
              </ul>
            ) : null}
            <div className="video-watch-actions">
              <a
                className="btn btn-sm btn-primary"
                href={youtubeWatchUrl(video.id)}
                target="_blank"
                rel="noopener noreferrer"
                data-video-youtube-link
              >
                <ExternalLink size={13} aria-hidden="true" /> Open on YouTube
              </a>
              <VideoFlagControl
                key={video.id}
                videoId={video.id}
                signedIn={signedIn}
                fetcher={flagFetcher}
              />
            </div>
          </div>
          {menu}
        </article>

        {related.length > 0 ? (
          <section
            className="videos-shelf video-related"
            data-video-related
            aria-labelledby="video-related-title"
          >
            <div className="videos-shelf-head">
              <div>
                <p className="obs-kicker">More in {categoryLabel}</p>
                <h2 className="videos-shelf-title" id="video-related-title">Related videos</h2>
              </div>
              <Link
                className="videos-shelf-all"
                to={videoCategoryPath(video.category)}
                data-video-related-all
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

export function VideoWatchPage() {
  const params = useParams<{ videoId: string }>();
  const videoId = params.videoId ?? '';
  const feed = useVideosFeed();
  const session = useAuthSession();
  const videos = useMemo(() => sortVideosNewest(feed.videos), [feed.videos]);
  const video = useMemo(() => resolveWatchVideo(videos, videoId), [videos, videoId]);
  const state = watchPageState(feed.status, video);
  return (
    <VideoWatchView
      state={state}
      video={video}
      videos={videos}
      source={feed.source}
      error={feed.error}
      signedIn={!!session}
      onRetry={feed.reload}
    />
  );
}

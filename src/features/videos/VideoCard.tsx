import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Play } from 'lucide-react';
import {
  VIDEO_CATEGORY_LABEL, youtubeEmbedUrl, youtubeThumbnailUrl, type CommunityVideo,
} from '../../lib/videos';
import { isOfficialVideo, videoDateLabel, videoDurationLabel, videoWatchPath } from './videoModel';

/* --------------------------------------------------------------------------
   Poster — real YouTube thumbnail with an honest obsidian placeholder on error
   -------------------------------------------------------------------------- */

export interface VideoPosterProps {
  src: string;
  failed: boolean;
  onError?: () => void;
}

export function VideoPoster({ src, failed, onError }: VideoPosterProps) {
  if (failed) {
    return (
      <span className="video-thumb-fallback" data-video-thumb-fallback aria-hidden="true">
        <Play size={22} aria-hidden="true" />
      </span>
    );
  }
  return (
    <img
      className="video-thumb"
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={onError}
      data-video-thumb
    />
  );
}

/* --------------------------------------------------------------------------
   Play frame — click-to-play thumbnail → inline youtube-nocookie iframe.
   No iframe (and no autoplay) renders until the user clicks play.
   -------------------------------------------------------------------------- */

export type VideoPlayVariant = 'card' | 'featured' | 'hero';

export interface VideoPlayFrameProps {
  videoId: string;
  title: string;
  playing?: boolean;
  onPlay?: () => void;
  variant?: VideoPlayVariant;
  duration?: string;
}

export function VideoPlayFrame({
  videoId, title, playing = false, onPlay, variant = 'card', duration = '',
}: VideoPlayFrameProps) {
  const [thumbFailed, setThumbFailed] = useState(false);

  if (playing) {
    return (
      <div
        className={`video-frame video-frame--${variant} is-playing`}
        data-video-player
        data-playing="true"
        data-video-id={videoId}
      >
        <iframe
          className="video-iframe"
          src={youtubeEmbedUrl(videoId)}
          aria-label={`${title} — YouTube player`}
          allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          loading="lazy"
          data-video-iframe
        />
      </div>
    );
  }

  return (
    <div
      className={`video-frame video-frame--${variant}`}
      data-video-player
      data-playing="false"
      data-video-id={videoId}
    >
      <VideoPoster
        src={youtubeThumbnailUrl(videoId)}
        failed={thumbFailed}
        onError={() => setThumbFailed(true)}
      />
      <span className="video-scrim" aria-hidden="true" />
      <button
        type="button"
        className="video-play-btn"
        onClick={onPlay}
        aria-label={`Play ${title}`}
        data-video-play
      >
        <span className="video-play-pill">
          <Play size={variant === 'hero' ? 22 : 16} fill="currentColor" aria-hidden="true" />
          {variant === 'hero' ? <span>Play video</span> : null}
        </span>
      </button>
      {duration ? <span className="video-duration" data-video-duration>{duration}</span> : null}
    </div>
  );
}

/** Stateful click-to-play player used on the watch page. */
export function VideoPlayer({
  videoId, title, variant = 'hero', duration,
}: {
  videoId: string;
  title: string;
  variant?: VideoPlayVariant;
  duration?: string;
}) {
  const [playing, setPlaying] = useState(false);
  return (
    <VideoPlayFrame
      videoId={videoId}
      title={title}
      playing={playing}
      onPlay={() => setPlaying(true)}
      variant={variant}
      duration={duration}
    />
  );
}

/* --------------------------------------------------------------------------
   VideoCard — inline click-to-play card with title/details links to the watch page
   -------------------------------------------------------------------------- */

export interface VideoCardProps {
  video: CommunityVideo;
  variant?: 'default' | 'featured';
  headingLevel?: 2 | 3 | 4;
  /** Render the description line (also shown on featured cards). */
  showDescription?: boolean;
}

export function VideoCard({
  video, variant = 'default', headingLevel = 3, showDescription,
}: VideoCardProps) {
  const [playing, setPlaying] = useState(false);
  const duration = videoDurationLabel(video);
  const date = videoDateLabel(video);
  const categoryLabel = VIDEO_CATEGORY_LABEL[video.category];
  const official = isOfficialVideo(video);
  const watchPath = videoWatchPath(video.id);
  const withDescription = showDescription ?? variant === 'featured';
  const TitleTag = headingLevel === 2 ? 'h2' : headingLevel === 4 ? 'h4' : 'h3';
  const playVariant: VideoPlayVariant = variant === 'featured' ? 'featured' : 'card';

  return (
    <article
      className={`video-card video-card--${variant}`}
      data-video-card={video.id}
      data-video-category={video.category}
      data-video-playing={playing ? 'true' : 'false'}
    >
      <div className="video-card-media">
        <VideoPlayFrame
          videoId={video.id}
          title={video.title}
          playing={playing}
          onPlay={() => setPlaying(true)}
          variant={playVariant}
          duration={duration}
        />
      </div>
      <div className="video-card-body">
        <div className="video-card-badges">
          <span className="video-cat-chip" data-video-category-chip>{categoryLabel}</span>
          {official ? (
            <span className="video-official-chip" data-video-official>Official</span>
          ) : null}
        </div>
        <TitleTag className="video-card-title">
          <Link to={watchPath} data-video-title-link>{video.title}</Link>
        </TitleTag>
        <p className="video-card-meta">
          <span className="video-card-creator" data-video-creator>{video.creator}</span>
          {date ? (
            <>
              <span className="video-card-dot" aria-hidden="true">·</span>
              <span data-video-date>{date}</span>
            </>
          ) : null}
        </p>
        {withDescription && video.description ? (
          <p className="video-card-desc" data-video-desc>{video.description}</p>
        ) : null}
        <div className="video-card-foot">
          <Link className="video-card-details" to={watchPath} data-video-details>
            Watch page <ArrowRight size={12} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </article>
  );
}

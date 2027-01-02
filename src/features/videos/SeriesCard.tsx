import { useCallback, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ListVideo } from 'lucide-react';
import {
  VIDEO_CATEGORY_LABEL, youtubeThumbnailUrl, type CommunityVideoSeries,
} from '../../lib/videos';
import { VideoPoster } from './VideoCard';
import { seriesPath, seriesVideoCountLabel } from './videoModel';
import { seriesMenuItems, useVideoContextMenu } from './videoMenu';

/* --------------------------------------------------------------------------
   SeriesCard — owner-curated YouTube playlist card; links to the series page.
   Uses the real playlist thumbnail (or an honest obsidian placeholder on error).
   -------------------------------------------------------------------------- */

export interface SeriesCardProps {
  series: CommunityVideoSeries;
  headingLevel?: 2 | 3 | 4;
}

export function SeriesCard({ series, headingLevel = 3 }: SeriesCardProps) {
  const [thumbFailed, setThumbFailed] = useState(false);
  const navigate = useNavigate();
  const getMenuItems = useCallback(
    () => seriesMenuItems(series, (to) => navigate(to)),
    [series, navigate],
  );
  const { menu, triggerProps } = useVideoContextMenu(getMenuItems);

  const path = seriesPath(series.id);
  const categoryLabel = VIDEO_CATEGORY_LABEL[series.category];
  const countLabel = seriesVideoCountLabel(series);
  const thumbnailId = series.thumbnailVideoId;
  const TitleTag = headingLevel === 2 ? 'h2' : headingLevel === 4 ? 'h4' : 'h3';

  return (
    <article
      className="video-card series-card"
      data-series-card={series.id}
      data-series-category={series.category}
      {...triggerProps}
    >
      <div className="video-card-media series-card-media">
        <Link
          to={path}
          className="series-card-media-link"
          aria-label={`Open series ${series.title}`}
          data-series-thumbnail-link
        >
          <VideoPoster
            src={thumbnailId ? youtubeThumbnailUrl(thumbnailId) : ''}
            failed={!thumbnailId || thumbFailed}
            onError={() => setThumbFailed(true)}
          />
          <span className="video-scrim" aria-hidden="true" />
          <span className="series-card-play" aria-hidden="true">
            <ListVideo size={22} />
          </span>
        </Link>
        <div className="video-card-badges">
          <span className="video-playlist-chip" data-series-playlist-chip>Playlist</span>
          {countLabel ? (
            <span className="video-series-count-chip" data-series-count-chip>{countLabel}</span>
          ) : null}
          <span className="video-cat-chip" data-series-category-chip>{categoryLabel}</span>
        </div>
      </div>
      <div className="video-card-body">
        <TitleTag className="video-card-title">
          <Link to={path} data-series-title-link>{series.title}</Link>
        </TitleTag>
        <p className="video-card-meta">
          <span className="video-card-creator" data-series-creator>{series.creator}</span>
        </p>
      </div>
      {menu}
    </article>
  );
}

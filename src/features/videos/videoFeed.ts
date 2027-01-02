/**
 * Shared async feed for the curated video catalog. Mirrors the homepage Community
 * pattern: never blocks first paint, defers on the homepage, and keeps an honest
 * loading / ready / error state. Source ('live' | 'fallback' | 'none') comes from
 * `fetchVideosWithFallback`, which also returns owner-curated `series` playlists.
 */
import { useCallback, useEffect, useState } from 'react';
import {
  fetchVideosWithFallback, type CommunityVideo, type CommunityVideoSeries,
} from '../../lib/videos';
import type { VideoSource, VideosFeedStatus } from './videoModel';

export interface VideosFeedState {
  status: VideosFeedStatus;
  videos: CommunityVideo[];
  /** Owner-curated series playlists (optional for older state literals). */
  series?: CommunityVideoSeries[];
  source: VideoSource;
  error: string | null;
}

export const INITIAL_VIDEOS_FEED: VideosFeedState = {
  status: 'loading',
  videos: [],
  series: [],
  source: 'none',
  error: null,
};

export interface VideosFeedResult {
  videos: CommunityVideo[];
  series?: CommunityVideoSeries[];
  source: VideoSource;
}

export function feedStateFromResult(result: VideosFeedResult): VideosFeedState {
  const videos = Array.isArray(result.videos) ? result.videos : [];
  const series = Array.isArray(result.series) ? result.series : [];
  const source: VideoSource = result.source === 'live' || result.source === 'fallback' ? result.source : 'none';
  return { status: 'ready', videos, series, source, error: null };
}

export function feedStateFromError(error: unknown): VideosFeedState {
  const message = error instanceof Error && error.message.trim()
    ? error.message.trim()
    : typeof error === 'string' && error.trim()
      ? error.trim()
      : 'Videos could not be loaded.';
  return { status: 'error', videos: [], series: [], source: 'none', error: message };
}

/** Resolves to a ready/error feed state; never rejects. */
export async function loadVideosFeed(
  fetcher: () => Promise<VideosFeedResult> = () => fetchVideosWithFallback(),
): Promise<VideosFeedState> {
  try {
    return feedStateFromResult(await fetcher());
  } catch (error) {
    return feedStateFromError(error);
  }
}

export interface UseVideosFeedResult extends VideosFeedState {
  reload: () => void;
}

export function useVideosFeed({ defer = false }: { defer?: boolean } = {}): UseVideosFeedResult {
  const [feed, setFeed] = useState<VideosFeedState>(INITIAL_VIDEOS_FEED);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let started = false;
    let idleId: number | null = null;
    let timer = 0;
    const run = () => {
      if (started || cancelled) return;
      started = true;
      void loadVideosFeed().then((next) => {
        if (!cancelled) setFeed(next);
      });
    };
    setFeed((prev) => (prev === INITIAL_VIDEOS_FEED ? prev : INITIAL_VIDEOS_FEED));
    if (!defer) {
      run();
      return () => { cancelled = true; };
    }
    const idleHost = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof idleHost.requestIdleCallback === 'function') {
      idleId = idleHost.requestIdleCallback(run, { timeout: 1500 });
    } else {
      timer = window.setTimeout(run, 400);
    }
    return () => {
      cancelled = true;
      if (idleId != null && typeof idleHost.cancelIdleCallback === 'function') idleHost.cancelIdleCallback(idleId);
      if (timer) window.clearTimeout(timer);
    };
  }, [defer, nonce]);

  const reload = useCallback(() => setNonce((value) => value + 1), []);
  return { ...feed, reload };
}

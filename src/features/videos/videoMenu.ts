/**
 * Shared ContextMenu wiring for video/series cards and detail pages.
 * Right-click, Shift+F10 / ContextMenu key and touch long-press open the shared
 * ContextMenu; editing form fields keep their native context menu.
 */
import { useMemo } from 'react';
import type { ReactNode } from 'react';
import {
  useContextMenu, useContextMenuTrigger, type ContextMenuTriggerHandlers,
} from '../../components/ContextMenu';
import { menuItem, menuSeparator, type ContextMenuEntry } from '../../lib/contextMenu';
import { copyTextToClipboard } from '../../lib/submissions';
import {
  youtubePlaylistUrl, youtubeWatchUrl, type CommunityVideo, type CommunityVideoSeries,
} from '../../lib/videos';
import { seriesPath, videoWatchPath } from './videoModel';

const EDITABLE_SELECTOR = 'input, textarea, select, option, [contenteditable=""], [contenteditable="true"]';

/** True when a context-menu trigger lands on an editable form control (keep native menu). */
export function isEditableContextTarget(target: EventTarget | null): boolean {
  if (typeof Element === 'undefined' || !(target instanceof Element)) return false;
  return Boolean(target.closest(EDITABLE_SELECTOR));
}

/** Absolute hash-route URL for share/copy links (falls back to the hash path outside a document). */
export function hashRouteUrl(path: string): string {
  if (typeof window === 'undefined' || !window.location) return `#${path}`;
  const { origin, pathname } = window.location;
  return `${origin}${pathname}#${path}`;
}

export function openExternalUrl(url: string): void {
  if (typeof window === 'undefined') return;
  window.open(url, '_blank', 'noopener,noreferrer');
}

export function videoMenuItems(
  video: Pick<CommunityVideo, 'id' | 'title' | 'creator'>,
  navigate: (to: string) => void,
): ContextMenuEntry[] {
  const path = videoWatchPath(video.id);
  return [
    menuItem('open-watch', 'Open watch page', () => navigate(path)),
    menuItem('copy-link', 'Copy link', () => { void copyTextToClipboard(hashRouteUrl(path)); }),
    menuItem('open-youtube', 'Open on YouTube', () => openExternalUrl(youtubeWatchUrl(video.id))),
    menuSeparator('sep-copy'),
    menuItem('copy-title', 'Copy title', () => { void copyTextToClipboard(video.title); }),
    menuItem('copy-creator', 'Copy creator', () => { void copyTextToClipboard(video.creator); }),
  ];
}

export function seriesMenuItems(
  series: Pick<CommunityVideoSeries, 'id' | 'title' | 'creator'>,
  navigate: (to: string) => void,
): ContextMenuEntry[] {
  const path = seriesPath(series.id);
  return [
    menuItem('open-series', 'Open series page', () => navigate(path)),
    menuItem('copy-link', 'Copy link', () => { void copyTextToClipboard(hashRouteUrl(path)); }),
    menuItem('open-youtube', 'Open on YouTube', () => openExternalUrl(youtubePlaylistUrl(series.id))),
    menuSeparator('sep-copy'),
    menuItem('copy-title', 'Copy title', () => { void copyTextToClipboard(series.title); }),
    menuItem('copy-creator', 'Copy creator', () => { void copyTextToClipboard(series.creator); }),
  ];
}

export interface VideoContextMenuBinding {
  menu: ReactNode;
  triggerProps: ContextMenuTriggerHandlers;
}

/** ContextMenu state + trigger props (right-click, Shift+F10/ContextMenu key, long-press). */
export function useVideoContextMenu(getItems: () => ContextMenuEntry[]): VideoContextMenuBinding {
  const api = useContextMenu();
  const trigger = useContextMenuTrigger(api, getItems);
  const triggerProps = useMemo<ContextMenuTriggerHandlers>(() => ({
    onContextMenu: (e) => {
      if (!isEditableContextTarget(e.target)) trigger.onContextMenu(e);
    },
    onKeyDown: (e) => {
      if (!isEditableContextTarget(e.target)) trigger.onKeyDown(e);
    },
    onPointerDown: (e) => {
      if (!isEditableContextTarget(e.target)) trigger.onPointerDown(e);
    },
    onClickCapture: (e) => trigger.onClickCapture(e),
    // trigger is recreated per render by the shared hook; keep both dependencies explicit.
  }), [trigger.onContextMenu, trigger.onKeyDown, trigger.onPointerDown, trigger.onClickCapture]);
  return { menu: api.menu, triggerProps };
}

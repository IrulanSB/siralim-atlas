import React, { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { gameIconUrl, resolveGameIconKey, type IconKind } from '../lib/gameIcons';
import '../styles/icons.css';

export interface GameIconProps {
  kind: IconKind;
  /** Canonical id, bare slug, display name or alias accepted by the manifest lookup. */
  id: string;
  /** Tile size in CSS pixels (defaults: 20 status/class/stat/resource, 24 spec, 28 relic/minion/emblem/material). */
  size?: number;
  /**
   * Legacy animation mode kept for API compatibility. Icons are intentionally
   * static in v4.2: no idle loops, hover scales or spark pre-rolls play; the
   * class hooks remain so existing callers/tests stay valid.
   */
  animate?: 'idle' | 'hover' | 'none';
  className?: string;
  /** Accessible name override (no native title tooltip is emitted). */
  title?: string;
  /** Fallback label and accessible-name hint (monogram derives from it). */
  label?: string;
  /**
   * @deprecated Accepted for backwards compatibility only. Native `title`
   * browser tooltips are never emitted; use InfoTip around the icon/label when
   * a hover explanation is needed, or `decorative` when a visible label already
   * names the icon.
   */
  nativeTitle?: boolean;
  /** Mark the icon decorative (aria-hidden, no role/alt name) when adjacent text/controls already label it. */
  decorative?: boolean;
}

export const DEFAULT_GAME_ICON_SIZE: Readonly<Record<IconKind, number>> = Object.freeze({
  status: 20,
  class: 20,
  stat: 20,
  resource: 20,
  spec: 24,
  relic: 28,
  minion: 28,
  emblem: 28,
  material: 28,
});

/** Human-readable fallback name inferred from a canonical id (e.g. "spec:hell-knight" -> "Hell Knight"). */
export function prettifyIconId(id: string): string {
  const trimmed = String(id ?? '').trim();
  if (!trimmed) return '?';
  const bare = trimmed.includes(':') ? trimmed.slice(trimmed.lastIndexOf(':') + 1) : trimmed;
  const words = bare
    .replace(/['’]/g, '')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
  if (!words.length) return trimmed;
  return words
    .map((word) => (word.length ? word.charAt(0).toUpperCase() + word.slice(1) : word))
    .join(' ');
}

/** Two-character monogram for the inline-SVG fallback (e.g. "Hell Knight" -> "HK", "Burning" -> "BU"). */
export function iconMonogram(value: string): string {
  const words = String(value ?? '')
    .replace(/['’]/g, '')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
  if (!words.length) return '?';
  if (words.length >= 2) return (words[0].charAt(0) + words[1].charAt(0)).toUpperCase();
  const word = words[0];
  return (word.length >= 2 ? word.slice(0, 2) : word).toUpperCase();
}

export function GameIcon({
  kind,
  id,
  size,
  animate,
  className = '',
  title,
  label,
  nativeTitle: _nativeTitle = false,
  decorative = false,
}: GameIconProps) {
  const key = resolveGameIconKey(kind, id);
  const url = gameIconUrl(kind, id);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [url]);

  const px = Number.isFinite(size) && (size as number) > 0 ? (size as number) : DEFAULT_GAME_ICON_SIZE[kind] ?? 20;
  const animateMode = animate ?? (kind === 'status' ? 'idle' : 'none');
  const accessibleName = (title && title.trim()) || (label && label.trim()) || prettifyIconId(key ?? id);
  const monogram = iconMonogram(label || accessibleName || key || id);
  const classes = ['gi', `gi-${kind}`];
  if (animateMode !== 'none') classes.push('is-anim');
  if (animateMode === 'hover') classes.push('is-hover-anim');
  if (className) classes.push(className);

  const style = { '--gi-size': `${px}px` } as CSSProperties;
  const showImg = Boolean(url) && !failed;

  return (
    <span
      className={classes.join(' ')}
      style={style}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : accessibleName}
      aria-hidden={decorative ? true : undefined}
      data-icon-kind={kind}
      data-icon-id={key ?? id}
      data-animate={animateMode}
    >
      <span className="gi-well" aria-hidden="true">
        {showImg ? (
          <img
            className="gi-img"
            src={url as string}
            alt={decorative ? '' : accessibleName}
            loading="lazy"
            decoding="async"
            draggable={false}
            onError={() => setFailed(true)}
          />
        ) : (
          <svg className="gi-fallback" viewBox="0 0 24 24" focusable="false" aria-hidden="true">
            <path
              d="M12 2.6 20.1 7.3v9.4L12 21.4 3.9 16.7V7.3Z"
              fill="none"
              stroke="currentColor"
              strokeOpacity="0.4"
              strokeWidth="1.1"
            />
            <text
              x="12"
              y="15.4"
              textAnchor="middle"
              fontSize={monogram.length > 1 ? 8.2 : 10}
              fontWeight="700"
              fill="currentColor"
            >
              {monogram}
            </text>
          </svg>
        )}
      </span>
    </span>
  );
}

export default GameIcon;

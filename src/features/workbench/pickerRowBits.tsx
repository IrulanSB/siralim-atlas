import React from 'react';
import type { ReactNode } from 'react';
import type { PickerItem } from '../../lib/types';
import { gameIconUrl, hasGameIcon, resolveGameIconKey, type IconKind } from '../../lib/gameIcons';
import { pickerItemExtra, pickerSearchFields } from '../../lib/pickerUtils';
import { highlightText, tokenizeQuery } from '../../lib/searchText';
import { renderStatusText } from '../../lib/statusText';
import { GameIcon } from '../../components/GameIcon';
import { IconWell, klassSlug } from '../../components/obsidian';

function resolveIconSrc(url: string): string {
  if (/^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(url) || url.startsWith('data:') || url.startsWith('blob:')) return url;
  const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  return `${base}${url.replace(/^\//, '')}`;
}

/**
 * Decorative inline game icon for picker surfaces (rows, chips, previews).
 * Deliberately renders no native `title` tooltip: callers always pair it with visible
 * text (or mark it aria-hidden), so the browser never pops a redundant tooltip.
 */
export function PickerGameIcon({
  kind, id, size = 11, className = '',
}: {
  kind: IconKind;
  id: string;
  size?: number;
  className?: string;
}) {
  const url = gameIconUrl(kind, id);
  if (!url) return null;
  return (
    <span
      className={`picker-inline-gi${className ? ` ${className}` : ''}`}
      aria-hidden="true"
      style={{ width: size, height: size }}
    >
      <img src={resolveIconSrc(url)} alt="" width={size} height={size} loading="lazy" draggable={false} />
    </span>
  );
}

/** Swap GameIcon leaves (which emit native title tooltips) for title-less picker icons. */
function stripGameIconTitles(node: ReactNode): ReactNode {
  if (Array.isArray(node)) {
    return node.map((child, i) => <React.Fragment key={i}>{stripGameIconTitles(child)}</React.Fragment>);
  }
  if (!React.isValidElement<{ children?: ReactNode; kind?: IconKind; id?: string; size?: number; label?: string }>(node)) {
    return node;
  }
  if (node.type === GameIcon) {
    const { kind, id, size } = node.props;
    return kind && id ? <PickerGameIcon kind={kind} id={id} size={size ?? 16} /> : null;
  }
  if (node.props.children == null) return node;
  const children = React.Children.map(node.props.children, (child) => stripGameIconTitles(child));
  return React.cloneElement(node, undefined, children);
}

/** Status-highlighted text with title-less inline icons for docked picker surfaces. */
export function renderPickerStatusText(text: string, iconSize = 12): ReactNode {
  return stripGameIconTitles(renderStatusText(text, { iconSize }));
}

const CLASS_NAMES = ['Chaos', 'Life', 'Death', 'Nature', 'Sorcery'] as const;
const CLASS_PATTERNS: ReadonlyArray<{ name: string; re: RegExp }> = CLASS_NAMES.map((name) => ({
  name,
  re: new RegExp(`\\b${name}\\b`, 'i'),
}));
const badgeIconCache = new Map<string, { kind: 'class' | 'status'; id: string } | null>();

export function highlightNode(node: ReactNode, query: string): ReactNode {
  if (typeof node === 'string') return highlightText(node, query);
  if (Array.isArray(node)) return node.map((child) => highlightNode(child, query));
  if (React.isValidElement<{ children?: ReactNode }>(node)) {
    if (node.props.children == null) return node;
    const children = React.Children.map(node.props.children, (child) => highlightNode(child, query));
    return React.cloneElement(node, undefined, children);
  }
  return node;
}

/** Render full trait/spell/effect text with inline status icons and search term highlights. */
export function renderRichText(text: string, query: string): ReactNode {
  const statusNodes = renderPickerStatusText(text, 14);
  if (!query.trim()) return statusNodes;
  return highlightNode(statusNodes, query);
}

export function badgeIconFor(label: string): ReactNode {
  let entry = badgeIconCache.get(label);
  if (entry === undefined) {
    entry = null;
    const klass = CLASS_PATTERNS.find((p) => p.re.test(label));
    if (klass) entry = { kind: 'class', id: klass.name };
    else if (hasGameIcon('status', label)) entry = { kind: 'status', id: label };
    else {
      for (const word of label.split(/[^A-Za-z]+/).filter(Boolean)) {
        if (hasGameIcon('status', word)) {
          entry = { kind: 'status', id: word };
          break;
        }
      }
    }
    badgeIconCache.set(label, entry);
  }
  if (!entry) return null;
  return (
    <span className="picker-badge-ico" aria-hidden="true">
      <PickerGameIcon kind={entry.kind} id={entry.id} size={10} />
    </span>
  );
}

/** Dense row icon: creature sprite, game icon, class glyph, spec/relic icon or letter fallback. */
export function PickerRowIcon({ item, compact = true }: { item: PickerItem; compact?: boolean }) {
  const extras = pickerItemExtra(item);
  const klass = item.accent ?? null;
  const wellSize = compact ? 'sm' : 'md';
  if (item.sprite) {
    return (
      <span className="picker-row-icon" aria-hidden="true">
        <IconWell className="picker-row-well picker-row-well-sprite" src={item.sprite} alt="" klass={klass} size={wellSize} />
      </span>
    );
  }
  let content: ReactNode;
  let wellClass = 'picker-row-well';
  if (extras.icon && hasGameIcon(extras.icon.kind, extras.icon.id)) {
    wellClass += ` picker-row-well-${extras.icon.kind}`;
    content = <PickerGameIcon kind={extras.icon.kind} id={extras.icon.id} size={compact ? 15 : 22} />;
  } else if (klassSlug(klass)) {
    wellClass += ' picker-row-well-class';
    content = <PickerGameIcon kind="class" id={klass as string} size={compact ? 15 : 22} />;
  } else {
    const specKey = resolveGameIconKey('spec', item.id);
    const relicKey = specKey ? null : resolveGameIconKey('relic', item.id);
    if (specKey) {
      wellClass += ' picker-row-well-spec';
      content = <PickerGameIcon kind="spec" id={specKey} size={compact ? 15 : 22} />;
    } else if (relicKey) {
      wellClass += ' picker-row-well-relic';
      content = <PickerGameIcon kind="relic" id={relicKey} size={compact ? 15 : 22} />;
    } else {
      wellClass += ' picker-row-well-plain';
      content = <span className="picker-row-glyph">{(item.title.trim().charAt(0) || '?').toUpperCase()}</span>;
    }
  }
  return (
    <span className="picker-row-icon" aria-hidden="true">
      <IconWell className={wellClass} size={wellSize} klass={klass}>
        {content}
      </IconWell>
    </span>
  );
}

// Module-level cache: normalized haystack per PickerItem object (items are stable between renders).
const haystackCache = new WeakMap<PickerItem, string>();

/** Lowercased full searchable text for a generic picker item (cached per item object). */
export function pickerItemHaystack(item: PickerItem): string {
  let hay = haystackCache.get(item);
  if (hay === undefined) {
    hay = pickerSearchFields(item).primary.concat(pickerSearchFields(item).secondary, pickerSearchFields(item).keywords)
      .join(' ').toLowerCase();
    haystackCache.set(item, hay);
  }
  return hay;
}

/** True when every query token appears in the haystack (single pass). */
export function itemMatchesTerms(hay: string, terms: readonly string[]): boolean {
  for (const term of terms) if (!hay.includes(term)) return false;
  return true;
}

export { tokenizeQuery };

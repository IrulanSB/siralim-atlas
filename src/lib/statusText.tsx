import type { ReactNode } from 'react';
import { GameIcon } from '../components/GameIcon';
import { STATUS_ALIASES, STATUS_REGISTRY, type StatusId } from './sim/statusRegistry';

export interface RenderStatusTextOptions {
  /** Tile size for the inline status icon in px (default 16). */
  iconSize?: number;
  /** Optional wrapper class applied to the returned output. */
  className?: string;
  /** @deprecated Native `title` tooltips are never emitted; accepted for compatibility. */
  nativeTitle?: boolean;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Terms are built from STATUS_REGISTRY via STATUS_ALIASES: every display name, id and
 * common synonym. Keys with separators (reference ids, normalized slugs) are skipped,
 * as are one-character terms that would match inside ordinary words.
 */
const STATUS_TERM_TO_ID: ReadonlyMap<string, StatusId> = (() => {
  const entries = new Map<string, StatusId>();
  for (const [alias, id] of Object.entries(STATUS_ALIASES)) {
    const term = alias.trim().toLowerCase();
    if (term.length < 2) continue;
    if (!/^[a-z][a-z' -]*$/.test(term)) continue;
    if (!entries.has(term)) entries.set(term, id);
  }
  // Fallback: ensure every canonical display name is present even if aliases change.
  for (const def of Object.values(STATUS_REGISTRY)) {
    const term = def.name.trim().toLowerCase();
    if (!entries.has(term)) entries.set(term, def.id);
  }
  return entries;
})();

const STATUS_TERMS_SORTED: readonly string[] = Array.from(STATUS_TERM_TO_ID.keys()).sort(
  (a, b) => b.length - a.length || a.localeCompare(b),
);

const STATUS_PATTERN_SOURCE = `(?<![A-Za-z0-9_])(${STATUS_TERMS_SORTED.map(escapeRegExp).join('|')})(?![A-Za-z0-9_])`;
const STATUS_SCAN_RE = new RegExp(STATUS_PATTERN_SOURCE, 'gi');
const STATUS_TEST_RE = new RegExp(STATUS_PATTERN_SOURCE, 'i');

/** True when the text contains any known status name or alias as a whole word. */
export function containsStatusName(text: string): boolean {
  if (!text) return false;
  return STATUS_TEST_RE.test(text);
}

/**
 * Render text with detected status names replaced by colored inline status terms with a
 * tiny in-game icon. All unmatched text (including punctuation, whitespace and newlines) is
 * preserved verbatim.
 */
export function renderStatusText(text: string, opts: RenderStatusTextOptions = {}): ReactNode {
  if (!text) return text;
  const iconSize = opts.iconSize ?? 16;
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let matchCount = 0;
  let key = 0;

  STATUS_SCAN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = STATUS_SCAN_RE.exec(text)) !== null) {
    const matched = match[0];
    const start = match.index;
    if (!matched) {
      STATUS_SCAN_RE.lastIndex += 1;
      continue;
    }
    const id = STATUS_TERM_TO_ID.get(matched.toLowerCase());
    if (!id) continue;
    if (start > lastIndex) nodes.push(text.slice(lastIndex, start));
    const def = STATUS_REGISTRY[id];
    nodes.push(
      <span key={`status-term-${key}`} className="status-term" data-kind={def.kind} data-status={id}>
        {/* The matched word right beside the icon already names the status — keep the icon decorative. */}
        <GameIcon kind="status" id={id} size={iconSize} animate="hover" label={def.name} decorative />
        {matched}
      </span>,
    );
    key += 1;
    matchCount += 1;
    lastIndex = start + matched.length;
  }

  if (matchCount === 0) {
    if (opts.className) return <span className={opts.className}>{text}</span>;
    return text;
  }
  if (lastIndex < text.length) nodes.push(text.slice(lastIndex));
  if (opts.className) return <span className={opts.className}>{nodes}</span>;
  return nodes;
}

export default renderStatusText;

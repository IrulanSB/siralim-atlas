/* Auto-detection of glossary terms in game text for <GlossaryText>.
   Case-insensitive, whole-word (no matches inside words), longest match wins.
   The original text is preserved verbatim: segments always join back to the input. */
import { GLOSSARY_ENTRIES, normalizeGlossaryText, resolveGlossaryEntry } from './catalog';
import type { GlossaryEntry } from './types';

export interface GlossaryTextSegment {
  text: string;
  /** Resolved glossary entry when this segment is a keyword; null for plain text. */
  entry: GlossaryEntry | null;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

interface AutoLinkTerm {
  normalized: string;
  entry: GlossaryEntry;
}

const AUTO_LINK_TERMS: readonly AutoLinkTerm[] = (() => {
  const seen = new Set<string>();
  const out: AutoLinkTerm[] = [];
  for (const entry of GLOSSARY_ENTRIES) {
    for (const raw of entry.autoLink ?? []) {
      const normalized = normalizeGlossaryText(raw);
      if (!normalized || seen.has(normalized)) continue;
      if (!/^[a-z0-9][a-z0-9 ' -]*$/i.test(normalized)) continue;
      seen.add(normalized);
      out.push({ normalized, entry });
    }
  }
  /* Longest first so "Ethereal Spell Gems" beats "Spell Gems" and "Trait Slot" beats "Trait". */
  return out.sort((a, b) => b.normalized.length - a.normalized.length || a.normalized.localeCompare(b.normalized));
})();

const AUTO_LINK_LOOKUP: ReadonlyMap<string, GlossaryEntry> = new Map(
  AUTO_LINK_TERMS.map((term) => [term.normalized, term.entry]),
);

function termPattern(term: string): string {
  return term.split(' ').map(escapeRegExp).join('\\s+');
}

const AUTO_LINK_SOURCE = AUTO_LINK_TERMS.length
  ? `(?<![A-Za-z0-9_])(?:${AUTO_LINK_TERMS.map((term) => termPattern(term.normalized)).join('|')})(?![A-Za-z0-9_])`
  : '';

function scan(text: string): Array<{ start: number; end: number; entry: GlossaryEntry }> {
  if (!text || !AUTO_LINK_SOURCE) return [];
  const pattern = new RegExp(AUTO_LINK_SOURCE, 'gi');
  const hits: Array<{ start: number; end: number; entry: GlossaryEntry }> = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    const matched = match[0];
    if (!matched) {
      pattern.lastIndex += 1;
      continue;
    }
    const entry = AUTO_LINK_LOOKUP.get(normalizeGlossaryText(matched));
    if (entry) hits.push({ start: match.index, end: match.index + matched.length, entry });
  }
  return hits;
}

/**
 * Split arbitrary text into plain and glossary-keyword segments. Joining the
 * segment texts always reproduces the input exactly (safe for any text; no
 * HTML injection). `limit > 0` wraps only the first N keyword matches and
 * leaves the rest plain so dense text cannot explode into dozens of tips.
 */
export function segmentGlossaryText(text: string, limit = 0): GlossaryTextSegment[] {
  if (!text) return [];
  const hits = scan(text);
  if (hits.length === 0) return [{ text, entry: null }];
  const max = limit > 0 ? limit : hits.length;
  const segments: GlossaryTextSegment[] = [];
  let cursor = 0;
  let wrapped = 0;
  for (const hit of hits) {
    if (hit.start < cursor) continue;
    if (wrapped >= max) break;
    if (hit.start > cursor) segments.push({ text: text.slice(cursor, hit.start), entry: null });
    segments.push({ text: text.slice(hit.start, hit.end), entry: hit.entry });
    cursor = hit.end;
    wrapped += 1;
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), entry: null });
  return segments;
}

/** Glossary entries referenced by auto-detectable keywords in the text (unique, in first-seen order). */
export function matchGlossaryEntries(text: string, limit = 0): GlossaryEntry[] {
  const out: GlossaryEntry[] = [];
  const seen = new Set<string>();
  const max = limit > 0 ? limit : Number.MAX_SAFE_INTEGER;
  for (const hit of scan(text)) {
    if (out.length >= max) break;
    if (seen.has(hit.entry.id)) continue;
    seen.add(hit.entry.id);
    out.push(hit.entry);
  }
  return out;
}

/** Canonical glossary ids referenced by auto-detectable keywords in the text. */
export function matchGlossaryIds(text: string, limit = 0): string[] {
  return matchGlossaryEntries(text, limit).map((entry) => entry.id);
}

/** Resolve an explicit term (id, slug, title or alias) or null. */
export function lookupGlossaryTerm(term: string | null | undefined): GlossaryEntry | null {
  return resolveGlossaryEntry(term);
}

/** Number of distinct auto-link surface forms currently registered. */
export const GLOSSARY_AUTO_LINK_TERM_COUNT = AUTO_LINK_TERMS.length;

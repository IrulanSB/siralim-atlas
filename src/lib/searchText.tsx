import type { ReactNode } from 'react';
import '../styles/icons.css';

export interface SearchMatch {
  score: number;
  matched: boolean;
}

export interface SearchFields {
  /** Names, ids, titles — highest-weight fields. */
  primary?: Array<string | null | undefined>;
  /** Descriptions, trait/spell text — lower-weight fields. */
  secondary?: Array<string | null | undefined>;
  /** Tags and synonyms. */
  keywords?: Array<string | null | undefined>;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Split a query into lowercase alphanumeric tokens (apostrophes join, other punctuation splits). */
export function tokenizeQuery(query: string): string[] {
  if (!query) return [];
  const cleaned = normalizeText(String(query));
  if (!cleaned) return [];
  const tokens: string[] = [];
  const seen = new Set<string>();
  for (const token of cleaned.split(' ')) {
    if (token && !seen.has(token)) {
      seen.add(token);
      tokens.push(token);
    }
  }
  return tokens;
}

/**
 * Score one field against query tokens.
 * Tiers: exact field match > field prefix > all tokens as whole words > token word-prefix matches > partial.
 * `matched` is true only when every token is found (as a word prefix, or via compact no-space match).
 */
export function scoreFieldMatch(text: string | null | undefined, tokens: readonly string[]): SearchMatch {
  const queryTokens = tokens.map((t) => String(t).toLowerCase()).filter(Boolean);
  if (!queryTokens.length) return { score: 0, matched: false };
  const normalized = normalizeText(String(text ?? ''));
  if (!normalized) return { score: 0, matched: false };

  const words = normalized.split(' ');
  const query = queryTokens.join(' ');
  const compactQuery = queryTokens.join('');
  const compactField = normalized.replace(/ /g, '');

  let exactWords = 0;
  let prefixWords = 0;
  for (const token of queryTokens) {
    if (words.includes(token)) {
      exactWords += 1;
      prefixWords += 1;
    } else if (words.some((word) => word.startsWith(token))) {
      prefixWords += 1;
    }
  }
  const allWords = prefixWords === queryTokens.length;
  const compactAll = compactQuery.length > 0 && compactField.includes(compactQuery);
  if (!allWords && !compactAll) {
    const ratio = prefixWords / queryTokens.length;
    return { score: Math.round(ratio * 140), matched: false };
  }

  let score: number;
  if (normalized === query) {
    score = 1000;
  } else if (normalized.startsWith(query)) {
    score = 800;
  } else if (compactField === compactQuery) {
    score = 950; // e.g. "Hellknight" query vs "Hell Knight" field
  } else if (compactField.startsWith(compactQuery)) {
    score = 750;
  } else if (allWords) {
    score = exactWords === queryTokens.length ? 600 : 520;
  } else {
    score = 300; // compact match only, not at the start
  }
  return { score: score + exactWords * 2, matched: true };
}

function bestFieldMatch(fields: Array<string | null | undefined>, tokens: readonly string[]): SearchMatch {
  let score = 0;
  let matched = false;
  for (const field of fields) {
    if (!field) continue;
    const result = scoreFieldMatch(field, tokens);
    if (result.matched) matched = true;
    if (result.score > score) score = result.score;
  }
  return { score, matched };
}

/**
 * Rank an entry against a query.
 * Exact primary match (1000+) > primary prefix (800+) > all query terms in primary (600-ish)
 * > token-prefix matches in primary (520-ish) > secondary/keyword matches (<= ~230).
 * An empty/whitespace query matches everything with score 0.
 */
export function rankSearch(query: string, fields: SearchFields = {}): SearchMatch {
  const tokens = tokenizeQuery(query);
  if (!tokens.length) return { score: 0, matched: true };

  const primaryFields = fields.primary ?? [];
  const secondaryFields = fields.secondary ?? [];
  const keywordFields = fields.keywords ?? [];
  const primary = bestFieldMatch(primaryFields, tokens);
  const secondary = bestFieldMatch(secondaryFields, tokens);
  const keyword = bestFieldMatch(keywordFields, tokens);

  const allFields = [...primaryFields, ...secondaryFields, ...keywordFields].filter(
    (field): field is string => Boolean(field),
  );
  const combined = scoreFieldMatch(allFields.join(' '), tokens);
  if (!combined.matched) return { score: 0, matched: false };

  const secondaryBonus = secondary.score * 0.05 + keyword.score * 0.05;

  if (primary.matched) {
    return { score: primary.score + secondaryBonus, matched: true };
  }

  // Tokens may be split across separate primary fields (e.g. name + subtitle).
  const primaryJoined = scoreFieldMatch(primaryFields.filter(Boolean).join(' '), tokens);
  if (primaryJoined.matched) {
    return { score: primaryJoined.score + secondaryBonus, matched: true };
  }

  // Primary did not contain every term: rank by secondary/keyword matches (below primary tiers).
  const secondaryJoined = scoreFieldMatch(secondaryFields.filter(Boolean).join(' '), tokens);
  const secondaryScore = secondary.matched ? secondary.score : secondaryJoined.score;
  const score = secondaryScore * 0.25 + keyword.score * 0.15 + Math.min(primary.score, 300) * 0.1;
  return { score, matched: true };
}

/** True when every query term is present in the haystack (empty query matches). */
export function matchAllTerms(haystack: string | null | undefined, query: string): boolean {
  const tokens = tokenizeQuery(query);
  if (!tokens.length) return true;
  return scoreFieldMatch(haystack, tokens).matched;
}

/**
 * Wrap case-insensitive query term matches in <mark className="obs-hl">.
 * Regex-special characters are escaped, all term occurrences are collected and overlapping
 * ranges merged, and unmatched text (including whitespace/newlines) is preserved verbatim.
 */
export function highlightText(text: string, query: string): ReactNode {
  if (!text) return text;
  const tokens = tokenizeQuery(query);
  if (!tokens.length) return text;

  const ranges: Array<[number, number]> = [];
  for (const token of tokens) {
    const re = new RegExp(escapeRegExp(token), 'gi');
    let match: RegExpExecArray | null;
    while ((match = re.exec(text)) !== null) {
      if (!match[0]) {
        re.lastIndex += 1;
        continue;
      }
      ranges.push([match.index, match.index + match[0].length]);
    }
  }
  if (!ranges.length) return text;

  ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const merged: Array<[number, number]> = [];
  for (const [start, end] of ranges) {
    const previous = merged[merged.length - 1];
    if (previous && start <= previous[1]) {
      if (end > previous[1]) previous[1] = end;
    } else {
      merged.push([start, end]);
    }
  }

  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  merged.forEach(([start, end], index) => {
    if (start > lastIndex) nodes.push(text.slice(lastIndex, start));
    nodes.push(
      <mark key={`highlight-${index}-${start}`} className="obs-hl">
        {text.slice(start, end)}
      </mark>,
    );
    lastIndex = end;
  });
  if (lastIndex < text.length) nodes.push(text.slice(lastIndex));
  return nodes;
}

/** Alias for highlightText() for callers that prefer the shorter name. */
export const highlightTerms = highlightText;

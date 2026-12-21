/* Pure search helpers for the Codex: normalisation, relevance tiers and match highlighting.
   Ranking order (best first): exact title, title prefix, token prefix of a title word,
   word-boundary text match (whole word plus simple inflections), substring, metadata. */
import type { Creature } from '../../lib/types';

/** Common English inflections that still count as the same word for "heal" vs "health" ranking. */
const INFLECTIONS = ['ing', 'ers', 'est', 'es', 'ed', 'er', 'ly', 's', 'd'] as const;

export function normalizeSearchText(value: string): string {
  return value.toLowerCase().replace(/\s+/g, ' ').trim();
}

export function tokenizeQuery(query: string): string[] {
  const normalized = normalizeSearchText(query);
  return normalized ? normalized.split(' ') : [];
}

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function wordsOf(normalized: string): string[] {
  return normalized.split(/[^a-z0-9]+/).filter(Boolean);
}

export interface SearchDocInput {
  title: string;
  /** Main readable text: effect text, trait text, descriptions. Ranked above metadata. */
  body?: ReadonlyArray<string | null | undefined>;
  /** Tags, slot keys, source labels and other secondary searchable fields. */
  meta?: ReadonlyArray<string | null | undefined>;
}

export interface PreparedDoc {
  title: string;
  titleNorm: string;
  titleWords: string[];
  bodyNorm: string;
  metaNorm: string;
}

function joinParts(parts: ReadonlyArray<string | null | undefined> | undefined): string {
  let out = '';
  if (!parts) return out;
  for (const part of parts) {
    if (typeof part !== 'string' || !part) continue;
    const normalized = normalizeSearchText(part);
    if (!normalized) continue;
    out = out ? `${out} ${normalized}` : normalized;
  }
  return out;
}

export function prepareDoc(input: SearchDocInput): PreparedDoc {
  const titleNorm = normalizeSearchText(input.title);
  return {
    title: input.title,
    titleNorm,
    titleWords: wordsOf(titleNorm),
    bodyNorm: joinParts(input.body),
    metaNorm: joinParts(input.meta),
  };
}

export interface QueryMatcher {
  query: string;
  queryNorm: string;
  tokens: string[];
  active: boolean;
  /** 0 = exact title, 1 = title prefix, 2 = title word prefix, 3 = word-boundary text,
      4 = title substring, 5 = body substring, 6 = metadata substring, Infinity = no match. */
  score(doc: PreparedDoc): number;
  matches(doc: PreparedDoc): boolean;
}

/** A token matches a word at a word boundary when the word is the token or a simple inflection of it.
    "heal" matches "heal", "heals", "healing"; it does not word-boundary match "health". */
function boundaryPattern(token: string): RegExp {
  const escaped = escapeRegExp(token);
  return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:${INFLECTIONS.join('|')})?(?=$|[^a-z0-9])`);
}

export function createQueryMatcher(query: string): QueryMatcher {
  const queryNorm = normalizeSearchText(query);
  const tokens = queryNorm ? queryNorm.split(' ') : [];
  const checks = tokens.map((token) => ({ token, boundary: boundaryPattern(token) }));

  const score = (doc: PreparedDoc): number => {
    if (!tokens.length) return 0;
    if (doc.titleNorm === queryNorm) return 0;
    if (doc.titleNorm.startsWith(queryNorm)) return 1;
    let worst = 2;
    for (const check of checks) {
      let tier: number;
      if (doc.titleWords.some((word) => word.startsWith(check.token))) {
        tier = 2;
      } else if (check.boundary.test(doc.titleNorm) || check.boundary.test(doc.bodyNorm)) {
        tier = 3;
      } else if (doc.titleNorm.includes(check.token)) {
        tier = 4;
      } else if (doc.bodyNorm.includes(check.token)) {
        tier = 5;
      } else if (doc.metaNorm.includes(check.token)) {
        tier = 6;
      } else {
        return Number.POSITIVE_INFINITY;
      }
      if (tier > worst) worst = tier;
    }
    return worst;
  };

  return {
    query,
    queryNorm,
    tokens,
    active: tokens.length > 0,
    score,
    matches: (doc) => Number.isFinite(score(doc)),
  };
}

/** Relevance label used by tests and debugging; returns null when the query is empty. */
export function relevanceTierLabel(score: number, active: boolean): string | null {
  if (!active) return null;
  if (!Number.isFinite(score)) return 'none';
  switch (score) {
    case 0: return 'exact-title';
    case 1: return 'title-prefix';
    case 2: return 'title-word-prefix';
    case 3: return 'word-boundary';
    case 4: return 'title-substring';
    case 5: return 'body-substring';
    default: return 'metadata';
  }
}

export interface HighlightSegment {
  text: string;
  match: boolean;
}

/** Split text into highlighted and plain segments for every query token (case-insensitive substring). */
export function highlightSegments(text: string, tokens: readonly string[]): HighlightSegment[] {
  if (!text) return [];
  const cleaned = Array.from(new Set(tokens.filter((token) => token.length > 0)))
    .sort((a, b) => b.length - a.length);
  if (!cleaned.length) return [{ text, match: false }];
  const pattern = new RegExp(cleaned.map(escapeRegExp).join('|'), 'gi');
  const out: HighlightSegment[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    if (match[0].length === 0) {
      pattern.lastIndex += 1;
      continue;
    }
    if (match.index > last) out.push({ text: text.slice(last, match.index), match: false });
    out.push({ text: match[0], match: true });
    last = match.index + match[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), match: false });
  return out.length ? out : [{ text, match: false }];
}

/* ------------------------------------------------------------------ */
/* Creature helpers shared by search, sorting and facets               */
/* ------------------------------------------------------------------ */

export function creatureHasStats(creature: Pick<Creature, 'hasStats' | 'baseStats'>): boolean {
  return !!creature.hasStats && !!creature.baseStats;
}

export function firstLetter(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '#';
  const char = trimmed[0].toUpperCase();
  return /[A-Z]/.test(char) ? char : '#';
}

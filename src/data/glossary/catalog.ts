/* Glossary catalog: lookup, alias resolution, category counts, search and Codex links. */
import { STATUS_GLOSSARY_ENTRIES } from './statuses';
import { CURATED_GLOSSARY_ENTRIES } from './entries';
import {
  GLOSSARY_CATEGORIES, GLOSSARY_CATEGORY_ORDER, glossaryCategoryDef, isGlossaryCategory,
  type GlossaryCategory, type GlossaryCategoryDef, type GlossaryEntry,
} from './types';

export const GLOSSARY_ENTRIES: readonly GlossaryEntry[] = [
  ...CURATED_GLOSSARY_ENTRIES,
  ...STATUS_GLOSSARY_ENTRIES,
].slice().sort((a, b) => {
  const ca = GLOSSARY_CATEGORY_ORDER.indexOf(a.category) - GLOSSARY_CATEGORY_ORDER.indexOf(b.category);
  if (ca !== 0) return ca;
  const oa = a.order ?? 999;
  const ob = b.order ?? 999;
  if (oa !== ob) return oa - ob;
  return a.title.localeCompare(b.title, 'en', { sensitivity: 'base' });
});

export const GLOSSARY_BY_ID: ReadonlyMap<string, GlossaryEntry> = new Map(
  GLOSSARY_ENTRIES.map((entry) => [entry.id, entry]),
);

export function normalizeGlossaryText(value: string): string {
  return value.toLowerCase().replace(/\s+/g, ' ').trim();
}

function buildLookup(): ReadonlyMap<string, GlossaryEntry> {
  const map = new Map<string, GlossaryEntry>();
  const add = (key: string, entry: GlossaryEntry) => {
    const normalized = normalizeGlossaryText(key);
    if (normalized && !map.has(normalized)) map.set(normalized, entry);
  };
  /* Exact ids and slugs win over aliases. */
  for (const entry of GLOSSARY_ENTRIES) {
    add(entry.id, entry);
    if (entry.id.startsWith('term:')) add(entry.id.slice(5), entry);
  }
  for (const entry of GLOSSARY_ENTRIES) {
    add(entry.title, entry);
  }
  for (const entry of GLOSSARY_ENTRIES) {
    for (const alias of entry.aliases) add(alias, entry);
  }
  return map;
}

const GLOSSARY_LOOKUP = buildLookup();

/**
 * Resolve a glossary entry by id ('term:confused'), slug ('confused'), title
 * ('Confused') or alias ('Blinded' → Blind). Returns null when unknown.
 */
export function resolveGlossaryEntry(idOrAlias: string | null | undefined): GlossaryEntry | null {
  if (!idOrAlias) return null;
  const raw = String(idOrAlias).trim();
  if (!raw) return null;
  const direct = GLOSSARY_BY_ID.get(raw);
  if (direct) return direct;
  const normalized = normalizeGlossaryText(raw);
  const hit = GLOSSARY_LOOKUP.get(normalized);
  if (hit) return hit;
  if (normalized.startsWith('term:')) {
    return GLOSSARY_LOOKUP.get(normalized.slice(5)) ?? null;
  }
  return null;
}

/** Resolve related ids on an entry to entries, dropping any unknown id. */
export function glossaryRelated(entry: GlossaryEntry | null | undefined): GlossaryEntry[] {
  if (!entry?.related?.length) return [];
  const out: GlossaryEntry[] = [];
  const seen = new Set<string>();
  for (const id of entry.related) {
    if (seen.has(id)) continue;
    const related = GLOSSARY_BY_ID.get(id);
    if (!related) continue;
    seen.add(id);
    out.push(related);
  }
  return out;
}

/** Category metadata as a function so eager module consumers only see term objects from the barrel. */
export function glossaryCategories(): readonly GlossaryCategoryDef[] {
  return GLOSSARY_CATEGORIES;
}

export type GlossaryCategoryFilter = GlossaryCategory | 'all';
export type GlossaryCategoryCounts = Record<GlossaryCategoryFilter, number>;

function emptyCategoryCounts(): GlossaryCategoryCounts {
  return { all: 0, status: 0, stat: 0, combat: 0, mechanic: 0, currency: 0 };
}

/** Total entries per category (ignores search). */
export function glossaryCategoryCounts(): GlossaryCategoryCounts {
  const counts = emptyCategoryCounts();
  for (const entry of GLOSSARY_ENTRIES) {
    counts.all += 1;
    counts[entry.category] += 1;
  }
  return counts;
}

/** Entries per category that match the current search (all matches when query is blank). */
export function glossaryQueryCounts(query: string): GlossaryCategoryCounts {
  const counts = emptyCategoryCounts();
  for (const entry of GLOSSARY_ENTRIES) {
    if (glossaryScore(entry, query) === Number.POSITIVE_INFINITY) continue;
    counts.all += 1;
    counts[entry.category] += 1;
  }
  return counts;
}

/* ------------------------------------------------------------------ */
/* Search                                                              */
/* ------------------------------------------------------------------ */

const CATEGORY_SEARCH_TEXT: Record<GlossaryCategory, string> = {
  status: 'status statuses status-effect effect effects',
  stat: 'stat stats attribute attributes health attack intelligence defense speed total',
  combat: 'combat term terms battle keyword keywords rule rules',
  mechanic: 'mechanic mechanics system systems rule rules mechanic',
  currency: 'currency currencies resource resources money cost costs material materials',
};

const CATEGORY_INDEX: Record<GlossaryCategory, number> = {
  status: 0, stat: 1, combat: 2, mechanic: 3, currency: 4,
};

function wordsOf(value: string): string[] {
  return value.split(/[^a-z0-9]+/).filter(Boolean);
}

interface SearchFields {
  titleNorm: string;
  aliasNorms: string[];
  words: string[];
  titleAlias: string;
  kindCategory: string;
  summaryDefinition: string;
  extra: string;
}

function searchFields(entry: GlossaryEntry): SearchFields {
  const titleNorm = normalizeGlossaryText(entry.title);
  const aliasNorms = entry.aliases.map(normalizeGlossaryText);
  const category = glossaryCategoryDef(entry.category);
  const kindCategory = normalizeGlossaryText(
    `${entry.kind} ${category.label} ${CATEGORY_SEARCH_TEXT[entry.category]}`,
  );
  const detailsText = (entry.details ?? []).map((fact) => `${fact.label} ${fact.value}`).join(' ');
  return {
    titleNorm,
    aliasNorms,
    words: [...wordsOf(titleNorm), ...aliasNorms.flatMap(wordsOf)],
    titleAlias: normalizeGlossaryText([entry.title, ...entry.aliases].join(' ')),
    kindCategory,
    summaryDefinition: normalizeGlossaryText(`${entry.summary} ${entry.definition ?? ''}`),
    extra: normalizeGlossaryText(`${entry.howToGet ?? ''} ${detailsText} ${(entry.related ?? []).join(' ')}`),
  };
}

const SEARCH_FIELDS: ReadonlyMap<string, SearchFields> = new Map(
  GLOSSARY_ENTRIES.map((entry) => [entry.id, searchFields(entry)]),
);

function fieldsFor(entry: GlossaryEntry): SearchFields {
  const cached = SEARCH_FIELDS.get(entry.id);
  if (cached) return cached;
  return searchFields(entry);
}

function tokenTier(fields: SearchFields, token: string): number {
  if (fields.words.some((word) => word.startsWith(token))) return 2;
  if (fields.titleAlias.includes(token)) return 3;
  if (fields.kindCategory.includes(token)) return 4;
  if (fields.summaryDefinition.includes(token)) return 5;
  if (fields.extra.includes(token)) return 6;
  return Number.POSITIVE_INFINITY;
}

/**
 * Relevance score for a glossary entry against a free-text query.
 * 0 exact title/alias · 1 prefix of title/alias · 2 word prefix in title/alias ·
 * 3 title/alias substring · 4 category/kind match · 5 definition match ·
 * 6 how-to-get/details match · Infinity = no match.
 */
export function glossaryScore(entry: GlossaryEntry, query: string): number {
  const norm = normalizeGlossaryText(query);
  if (!norm) return 0;
  const fields = fieldsFor(entry);
  if (fields.titleNorm === norm || fields.aliasNorms.includes(norm)) return 0;
  if (fields.titleNorm.startsWith(norm) || fields.aliasNorms.some((alias) => alias.startsWith(norm))) return 1;
  let worst = 0;
  for (const token of norm.split(' ')) {
    const tier = tokenTier(fields, token);
    if (!Number.isFinite(tier)) return Number.POSITIVE_INFINITY;
    if (tier > worst) worst = tier;
  }
  return worst;
}

export function glossaryTokens(query: string): string[] {
  const norm = normalizeGlossaryText(query);
  return norm ? Array.from(new Set(norm.split(' ').filter(Boolean))) : [];
}

/**
 * Search glossary entries with alias and category support. Every token must
 * match (AND). With a blank query, entries are listed in catalog order within
 * the selected category.
 */
export function searchGlossary(query: string, category: GlossaryCategoryFilter = 'all'): GlossaryEntry[] {
  const activeCategory = isGlossaryCategory(category) ? category : 'all';
  const norm = normalizeGlossaryText(query);
  const scored: Array<{ entry: GlossaryEntry; score: number }> = [];
  for (const entry of GLOSSARY_ENTRIES) {
    const score = glossaryScore(entry, norm);
    if (!Number.isFinite(score)) continue;
    const categoryIndex = CATEGORY_INDEX[entry.category];
    if (activeCategory === 'all' || entry.category === activeCategory) {
      scored.push({ entry, score });
    }
  }
  scored.sort((a, b) => {
    if (a.score !== b.score) return a.score - b.score;
    const ca = CATEGORY_INDEX[a.entry.category] - CATEGORY_INDEX[b.entry.category];
    if (ca !== 0) return ca;
    const oa = a.entry.order ?? 999;
    const ob = b.entry.order ?? 999;
    if (oa !== ob) return oa - ob;
    return a.entry.title.localeCompare(b.entry.title, 'en', { sensitivity: 'base' });
  });
  return scored.map((item) => item.entry);
}

/* ------------------------------------------------------------------ */
/* Codex links + actions                                               */
/* ------------------------------------------------------------------ */

/**
 * Hash-router deep link that opens one Codex entry directly.
 * Glossary ids/aliases/slugs resolve to `#/codex?entry=term%3A<slug>`; raw
 * Codex entity ids (e.g. `creature:4080`, `spell:fireball`, `material:...`)
 * pass straight through. Unknown plain text opens a Glossary search instead.
 */
export function codexHref(idOrTerm: string): string {
  const raw = String(idOrTerm ?? '').trim();
  const entry = resolveGlossaryEntry(raw);
  if (entry) return `#/codex?entry=${encodeURIComponent(entry.id)}`;
  if (raw.includes(':')) return `#/codex?entry=${encodeURIComponent(raw)}`;
  return `#/codex?tab=terms&q=${encodeURIComponent(raw)}`;
}

export function codexCategoryHref(category: GlossaryCategoryFilter = 'all'): string {
  if (isGlossaryCategory(category)) return `#/codex?tab=terms&termCat=${category}`;
  return '#/codex?tab=terms';
}

function navigateHash(href: string): void {
  if (typeof window === 'undefined') return;
  const next = href.startsWith('#') ? href.slice(1) : href;
  if (window.location.hash === `#${next}`) return;
  window.location.hash = next;
}

/** Navigate to a Codex entry (glossary id/alias or entity id). Returns the href used. */
export function openCodexEntry(idOrTerm: string): string {
  const href = codexHref(idOrTerm);
  navigateHash(href);
  return href;
}

/** Navigate to the Codex Terms tab, optionally filtered to one category. */
export function openCodexCategory(category: GlossaryCategoryFilter = 'all'): string {
  const href = codexCategoryHref(category);
  navigateHash(href);
  return href;
}

export { GLOSSARY_CATEGORY_ORDER, glossaryCategoryDef, isGlossaryCategory };
export type { GlossaryCategory, GlossaryCategoryDef, GlossaryEntry };

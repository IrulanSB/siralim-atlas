/**
 * In-context keyword search (Workstream L).
 *
 * Searches the committed Atlas catalogs without network access: traits, spells, perks,
 * glossary terms (including statuses), and artifact / Spell Gem / realm properties.
 * Results carry verbatim wording, highlight ranges, the existing honesty source chip and
 * a Codex deep link. Ranking reuses the shared `rankSearch` tiers from `searchText`.
 */
import type { AppData } from './types';
import { rankSearch, tokenizeQuery, type SearchFields } from './searchText';
import {
  GLOSSARY_ENTRIES,
  codexHref,
  glossaryCategoryLabel,
  type GlossaryEntry,
} from '../data/glossary';
import { gemPropertyDescription } from '../data/propertyDescriptions';
import { sourceLabel, sourceTone, type SourceLabel, type SourceTone } from './sourceLabels';
import { referenceIdBuilders } from './referenceEntries';

export type KeywordResultType = 'trait' | 'spell' | 'perk' | 'term' | 'status' | 'property';
export type KeywordPropertySubtype = 'artifact' | 'gem' | 'realm';

export interface KeywordHighlightRange {
  start: number;
  end: number;
}

export interface KeywordCorpusDoc {
  type: KeywordResultType;
  typeLabel: string;
  subtype?: KeywordPropertySubtype;
  id: string;
  name: string;
  /** Verbatim effect/status/property description (dates/placeholders humanized where noted). */
  description: string;
  /** Short context line, e.g. class, specialization, property category. */
  subtitle: string;
  source: SourceLabel;
  sourceTone: SourceTone;
  /** Shareable Codex hash link (`#/codex?entry=…`). */
  codexHref: string;
  /** Lower-priority searchable metadata (ids, tags, classes, categories). */
  meta: string[];
  /** Alternate names (glossary aliases) used for matching only. */
  aliases?: string[];
}

export interface KeywordSearchResult extends KeywordCorpusDoc {
  score: number;
  nameHighlights: KeywordHighlightRange[];
  descriptionHighlights: KeywordHighlightRange[];
  /** Excerpt of `description` around the first match (verbatim slices plus ellipses). */
  excerpt: string;
  /** Highlight ranges relative to `excerpt`. */
  excerptHighlights: KeywordHighlightRange[];
}

export interface KeywordSearchOptions {
  /** Maximum results returned (default 50). */
  limit?: number;
  /** Optional type filter. */
  types?: readonly KeywordResultType[];
}

function flattenTags(tags: Record<string, string[]> | null | undefined): string[] {
  if (!tags) return [];
  return Object.values(tags).flat().filter((value): value is string => typeof value === 'string' && value.length > 0);
}

function glossaryDoc(entry: GlossaryEntry): KeywordCorpusDoc {
  const isStatus = entry.category === 'status';
  const source = sourceLabel(entry.source);
  const description = (entry.definition || entry.summary || '').trim();
  const subtitle = isStatus
    ? [entry.kind, entry.duration].filter(Boolean).join(' · ')
    : `${entry.kind} · ${glossaryCategoryLabel(entry.category)}`;
  return {
    type: isStatus ? 'status' : 'term',
    typeLabel: isStatus ? 'Status effect' : 'Glossary term',
    id: entry.id,
    name: entry.title,
    description,
    subtitle,
    source,
    sourceTone: sourceTone(entry.source),
    codexHref: codexHref(entry.id),
    aliases: entry.aliases,
    meta: [
      entry.id,
      entry.kind,
      entry.category,
      glossaryCategoryLabel(entry.category),
      ...entry.aliases,
      ...(entry.related ?? []),
      ...(entry.details ?? []).flatMap((fact) => [fact.label, fact.value]),
      entry.howToGet ?? '',
    ].filter(Boolean),
  };
}

function buildCorpus(data: AppData): KeywordCorpusDoc[] {
  const docs: KeywordCorpusDoc[] = [];

  for (const trait of data.traits) {
    const source = sourceLabel(trait.acquisition);
    docs.push({
      type: 'trait',
      typeLabel: 'Trait',
      id: trait.id,
      name: trait.name,
      description: trait.text,
      subtitle: `${trait.family} · ${trait.creature}`,
      source,
      sourceTone: sourceTone(trait.acquisition),
      codexHref: codexHref(trait.id),
      meta: [
        trait.id,
        trait.class,
        trait.family,
        trait.creature,
        trait.materialName,
        ...(trait.doesNotStack ? ['does not stack'] : []),
        ...flattenTags(trait.tags),
      ].filter(Boolean),
    });
  }

  for (const spell of data.spells) {
    const source = sourceLabel(spell.acquisition);
    docs.push({
      type: 'spell',
      typeLabel: 'Spell',
      id: spell.id,
      name: spell.name,
      description: spell.text,
      subtitle: spell.klass,
      source,
      sourceTone: sourceTone(spell.acquisition),
      codexHref: codexHref(spell.id),
      meta: [
        spell.id,
        spell.klass,
        ...(spell.isNew2_0 ? ['2.0 new'] : []),
        ...flattenTags(spell.tags),
      ].filter(Boolean),
    });
  }

  for (const perk of data.perks) {
    const source = sourceLabel(perk.acquisition);
    docs.push({
      type: 'perk',
      typeLabel: 'Perk',
      id: perk.id,
      name: perk.name,
      description: perk.text,
      subtitle: `${perk.specName}${perk.ascension ? ' · Ascension' : ''}`,
      source,
      sourceTone: sourceTone(perk.acquisition),
      codexHref: codexHref(perk.id),
      meta: [
        perk.id,
        perk.specName,
        perk.specId,
        ...(perk.ascension ? ['ascension'] : []),
        ...(perk.anointmentEligible ? ['anointment'] : []),
        ...flattenTags(perk.tags),
      ].filter(Boolean),
    });
  }

  for (const entry of GLOSSARY_ENTRIES) docs.push(glossaryDoc(entry));

  for (const mod of data.artifactMods) {
    const source = sourceLabel(mod.acquisition);
    docs.push({
      type: 'property',
      subtype: 'artifact',
      typeLabel: 'Artifact property',
      id: mod.id,
      name: mod.name,
      description: mod.text,
      subtitle: `${mod.category} · ${mod.materialName}`,
      source,
      sourceTone: sourceTone(mod.acquisition),
      codexHref: codexHref(mod.id),
      meta: [mod.id, mod.key, mod.category, mod.slotType, mod.materialName, ...(mod.stats ?? [])].filter(Boolean),
    });
  }

  for (const prop of data.gemProps) {
    const resolved = gemPropertyDescription(prop);
    const combinedSource = resolved.known
      ? sourceLabel([resolved.source, prop.acquisition])
      : sourceLabel(prop.acquisition);
    docs.push({
      type: 'property',
      subtype: 'gem',
      typeLabel: 'Spell Gem property',
      id: prop.id,
      name: prop.name,
      description: resolved.text,
      subtitle: prop.materialName ? `${prop.materialName}${prop.god ? ` · ${prop.god}` : ''}` : (prop.god ?? 'Spell Gem property'),
      source: combinedSource,
      sourceTone: sourceTone(combinedSource),
      codexHref: codexHref(prop.id),
      meta: [prop.id, prop.key, prop.materialName, prop.god ?? '', prop.text].filter(Boolean),
    });
  }

  for (const rp of data.reference.realmProperties ?? []) {
    const id = referenceIdBuilders.realmProperty(rp.name);
    docs.push({
      type: 'property',
      subtype: 'realm',
      typeLabel: 'Realm property',
      id,
      name: rp.name,
      description: rp.text ?? '',
      subtitle: `${rp.target} realm property`,
      source: 'Game + Wiki',
      sourceTone: 'both',
      codexHref: codexHref(id),
      meta: [id, rp.target, rp.hidden ? 'hidden' : 'visible', rp.tag ?? ''].filter(Boolean),
    });
  }

  return docs;
}

const corpusCache = new WeakMap<AppData, KeywordCorpusDoc[]>();

/** Every searchable document in the keyword corpus (cached per AppData object). */
export function collectKeywordDocs(data: AppData): KeywordCorpusDoc[] {
  const cached = corpusCache.get(data);
  if (cached) return cached;
  const built = buildCorpus(data);
  corpusCache.set(data, built);
  return built;
}

interface KeywordSearchIndexEntry {
  doc: KeywordCorpusDoc;
  /** Normalized, whitespace-free haystack for a fast necessary-condition match prefilter. */
  compact: string;
}

const indexCache = new WeakMap<AppData, KeywordSearchIndexEntry[]>();

function compactSearchText(parts: readonly string[]): string {
  return parts.join(' ').toLowerCase().replace(/['\u2019]/g, '').replace(/[^a-z0-9]+/g, '');
}

function searchIndex(data: AppData): KeywordSearchIndexEntry[] {
  const cached = indexCache.get(data);
  if (cached) return cached;
  const built = collectKeywordDocs(data).map((doc) => ({
    doc,
    compact: compactSearchText([doc.name, ...(doc.aliases ?? []), doc.description, doc.typeLabel, doc.subtitle, ...doc.meta]),
  }));
  indexCache.set(data, built);
  return built;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** All case-insensitive query-token occurrences in `text`, merged into non-overlapping ranges. */
export function keywordHighlightRanges(text: string, tokens: readonly string[]): KeywordHighlightRange[] {
  if (!text || tokens.length === 0) return [];
  const cleaned = Array.from(new Set(tokens.filter((token) => token.length > 0))).sort((a, b) => b.length - a.length);
  if (cleaned.length === 0) return [];
  const pattern = new RegExp(cleaned.map(escapeRegExp).join('|'), 'gi');
  const ranges: KeywordHighlightRange[] = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    if (match[0].length === 0) {
      pattern.lastIndex += 1;
      continue;
    }
    ranges.push({ start: match.index, end: match.index + match[0].length });
  }
  if (ranges.length === 0) return [];
  ranges.sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: KeywordHighlightRange[] = [];
  for (const range of ranges) {
    const last = merged[merged.length - 1];
    if (last && range.start <= last.end) {
      if (range.end > last.end) last.end = range.end;
    } else {
      merged.push({ ...range });
    }
  }
  return merged;
}

function buildExcerpt(
  text: string,
  ranges: readonly KeywordHighlightRange[],
  maxLength = 220,
): { excerpt: string; highlights: KeywordHighlightRange[] } {
  if (text.length <= maxLength) {
    return { excerpt: text, highlights: ranges.slice() };
  }
  const first = ranges[0];
  let start = first ? Math.max(0, first.start - 60) : 0;
  if (start > 0) {
    const nextSpace = text.indexOf(' ', start);
    if (nextSpace >= 0 && (!first || nextSpace < first.start)) start = nextSpace + 1;
  }
  let end = Math.min(text.length, start + maxLength);
  if (end < text.length) {
    const lastSpace = text.lastIndexOf(' ', end);
    if (lastSpace > start + 20) end = lastSpace;
  }
  const prefix = start > 0 ? '…' : '';
  const suffix = end < text.length ? '…' : '';
  const excerpt = `${prefix}${text.slice(start, end)}${suffix}`;
  const highlights = ranges
    .filter((range) => range.end > start && range.start < end)
    .map((range) => ({
      start: Math.max(range.start, start) - start + prefix.length,
      end: Math.min(range.end, end) - start + prefix.length,
    }));
  return { excerpt, highlights };
}

const TYPE_ORDER: Record<KeywordResultType, number> = {
  status: 0,
  term: 1,
  trait: 2,
  spell: 3,
  perk: 4,
  property: 5,
};

function searchFieldsFor(doc: KeywordCorpusDoc): SearchFields {
  return {
    primary: [doc.name, ...(doc.aliases ?? [])],
    secondary: [doc.description],
    keywords: [doc.typeLabel, doc.subtitle, ...doc.meta],
  };
}

/**
 * Search the committed Atlas catalogs for a keyword/phrase. Every query token must match
 * (AND, same tiers as `rankSearch`); ranking prefers exact/near name matches over mentions
 * in descriptions. Returns an empty list for a blank query.
 */
export function searchKeywords(
  query: string,
  data: AppData,
  options: KeywordSearchOptions = {},
): KeywordSearchResult[] {
  const tokens = tokenizeQuery(query);
  if (tokens.length === 0) return [];
  const allowed = options.types && options.types.length > 0 ? new Set(options.types) : null;
  const rawLimit = options.limit ?? 50;
  const limit = Number.isFinite(rawLimit) ? Math.max(0, Math.floor(rawLimit)) : 50;
  if (limit === 0) return [];

  const scored: KeywordSearchResult[] = [];
  for (const { doc, compact } of searchIndex(data)) {
    if (allowed && !allowed.has(doc.type)) continue;
    // Necessary prefilter: a rankSearch match needs every token to appear in the normalized
    // text (as a word prefix or compact match), so tokens missing from the compact haystack
    // cannot match. Candidates then go through the shared rankSearch tiers.
    if (!tokens.every((token) => compact.includes(token))) continue;
    const match = rankSearch(query, searchFieldsFor(doc));
    if (!match.matched) continue;
    const nameHighlights = keywordHighlightRanges(doc.name, tokens);
    const descriptionHighlights = keywordHighlightRanges(doc.description, tokens);
    const { excerpt, highlights: excerptHighlights } = buildExcerpt(doc.description, descriptionHighlights);
    scored.push({
      ...doc,
      score: match.score,
      nameHighlights,
      descriptionHighlights,
      excerpt,
      excerptHighlights,
    });
  }
  scored.sort((a, b) => (
    b.score - a.score
    || TYPE_ORDER[a.type] - TYPE_ORDER[b.type]
    || a.name.localeCompare(b.name, 'en', { sensitivity: 'base' })
    || a.id.localeCompare(b.id)
  ));
  return scored.slice(0, limit);
}

/** Convenience: results grouped by type (in first-ranked order within each group). */
export function groupKeywordResults(results: readonly KeywordSearchResult[]): Array<{ type: KeywordResultType; label: string; items: KeywordSearchResult[] }> {
  const groups = new Map<KeywordResultType, KeywordSearchResult[]>();
  for (const result of results) {
    const list = groups.get(result.type);
    if (list) list.push(result);
    else groups.set(result.type, [result]);
  }
  return Array.from(groups.entries()).map(([type, items]) => ({
    type,
    label: items[0]?.typeLabel ?? type,
    items,
  }));
}

/* Pure helpers for the Codex: tabs, classes, wording, sorting, sources, paging and reference data. */
import { formatNumber } from '../../lib/format';
import { evidenceKind } from '../../lib/sourceLabels';
import type { ArtifactMod, Creature, DataIndexes, Perk, ReferenceData, SourceClaim, Spec, Trait } from '../../lib/types';

export const CODEX_TABS = [
  'creatures', 'traits', 'spells', 'artifacts', 'gems', 'relics', 'specs', 'perks', 'cards',
  'materials', 'scenarios', 'reference', 'terms', 'formulas', 'data',
] as const;
export type CodexTab = (typeof CODEX_TABS)[number];

export function isCodexTab(value: string | null | undefined): value is CodexTab {
  return value != null && (CODEX_TABS as readonly string[]).includes(value);
}

/** Locked v4 navigation: category switcher with Data folded in as the final section. */
export const CODEX_CATEGORIES = [
  {
    id: 'creatures',
    label: 'Creatures',
    tabs: ['creatures', 'traits', 'spells', 'relics', 'specs', 'perks'],
  },
  {
    id: 'equipment',
    label: 'Equipment',
    tabs: ['artifacts', 'gems', 'cards', 'materials'],
  },
  {
    id: 'world',
    label: 'World',
    tabs: ['scenarios', 'reference', 'terms'],
  },
  {
    id: 'formulas',
    label: 'Formulas',
    tabs: ['formulas'],
  },
  {
    id: 'data',
    label: 'Data',
    tabs: [],
  },
] as const satisfies ReadonlyArray<{ id: string; label: string; tabs: readonly CodexTab[] }>;

export type CodexCategory = (typeof CODEX_CATEGORIES)[number]['id'];

const CODEX_CATEGORY_IDS: readonly string[] = CODEX_CATEGORIES.map((category) => category.id);

export function isCodexCategory(value: string | null | undefined): value is CodexCategory {
  return value != null && CODEX_CATEGORY_IDS.includes(value);
}

export function codexCategoryDef(category: CodexCategory): (typeof CODEX_CATEGORIES)[number] {
  return CODEX_CATEGORIES.find((item) => item.id === category) ?? CODEX_CATEGORIES[0];
}

export function categoryTabs(category: CodexCategory): readonly CodexTab[] {
  return codexCategoryDef(category).tabs;
}

export function firstTabForCategory(category: CodexCategory): CodexTab {
  const tabs = codexCategoryDef(category).tabs;
  if (tabs.length > 0) return tabs[0] as CodexTab;
  return 'data';
}

/** Category that owns a tab ('data' owns the folded Data section). */
export function categoryForCodexTab(tab: CodexTab): CodexCategory | null {
  if (tab === 'data') return 'data';
  for (const category of CODEX_CATEGORIES) {
    if ((category.tabs as readonly string[]).includes(tab)) return category.id;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Realm depth bands (creature + scenario filters)                     */
/* ------------------------------------------------------------------ */

export const REALM_BANDS = ['all', '1-29', '30-74', '75-99', '100-239', '240+', 'unknown'] as const;
export type RealmBandFilter = (typeof REALM_BANDS)[number];

export function isRealmBandFilter(value: string | null | undefined): value is RealmBandFilter {
  return value != null && (REALM_BANDS as readonly string[]).includes(value);
}

export const REALM_BAND_LABELS: Readonly<Record<RealmBandFilter, string>> = {
  all: 'All realm depths',
  '1-29': 'RD 1\u201329',
  '30-74': 'RD 30\u201374',
  '75-99': 'RD 75\u201399',
  '100-239': 'RD 100\u2013239',
  '240+': 'RD 240+',
  unknown: 'Not documented',
};

export function realmBandLabel(band: RealmBandFilter): string {
  return REALM_BAND_LABELS[band] ?? String(band);
}

export function realmBandForDepth(depth: number | null | undefined): RealmBandFilter {
  if (depth == null || !Number.isFinite(depth)) return 'unknown';
  if (depth <= 29) return '1-29';
  if (depth <= 74) return '30-74';
  if (depth <= 99) return '75-99';
  if (depth <= 239) return '100-239';
  return '240+';
}

export function matchesRealmBand(depth: number | null | undefined, band: RealmBandFilter): boolean {
  if (band === 'all') return true;
  if (depth == null || !Number.isFinite(depth)) return band === 'unknown';
  if (band === 'unknown') return false;
  if (band === '240+') return depth >= 240;
  const [low, high] = band.split('-').map(Number);
  if (!Number.isFinite(low) || !Number.isFinite(high)) return true;
  return depth >= low && depth <= high;
}

/** Tabs that hold Codex entries other than the trait-material Materials tab (opened via `ingredients`). */
export type CodexEntryTab = Exclude<CodexTab, 'data' | 'materials'>;
/** Trait materials keep the legacy `ingredients` detail sheet; artifact properties use `artifacts`. */
export type DetailTab = CodexEntryTab | 'ingredients';
export const DETAIL_TABS: readonly DetailTab[] = [
  'creatures', 'traits', 'spells', 'artifacts', 'gems', 'relics', 'specs', 'perks', 'cards',
  'ingredients', 'scenarios', 'reference', 'terms', 'formulas',
];

export function isDetailTab(value: string | null | undefined): value is DetailTab {
  return value != null && (DETAIL_TABS as readonly string[]).includes(value);
}

/** Legacy deep links used `entryTab=materials` for artifact properties (and `ingredients` for materials). */
export function normalizeDetailTab(value: string | null | undefined, id?: string | null): DetailTab | null {
  if (!value) return null;
  if (isDetailTab(value)) return value;
  if (value === 'materials') return id && id.startsWith('material:') ? 'ingredients' : 'artifacts';
  return null;
}

/** The detail category (and prefs key) used by a Codex tab. */
export function detailTabForCodexTab(tab: CodexTab): DetailTab | null {
  if (tab === 'data') return null;
  return tab === 'materials' ? 'ingredients' : tab;
}

/** Which Codex tab hosts a detail sheet. Materials open the trait-material Materials tab. */
export function codexTabForDetailTab(tab: DetailTab): CodexTab {
  return tab === 'ingredients' ? 'materials' : tab;
}

export interface DetailRef {
  tab: DetailTab;
  id: string;
}

export const PAGE_SIZE = 30;

export function tagText(tags: Record<string, string[]> | null | undefined): string {
  if (!tags) return '';
  return Object.values(tags).flat().join(' ');
}

export function claimsText(claims: readonly { label?: string | null; kind?: string | null }[] | null | undefined): string {
  if (!claims?.length) return '';
  return claims.filter((claim) => claim != null).map((claim) => `${claim.label ?? ''} ${claim.kind ?? ''}`.trim()).join(' ');
}

/** Lower-cased field blob used by the reference tables (which filter row-by-row). */
export function makeHaystack(parts: ReadonlyArray<string | null | undefined>): string {
  return parts
    .filter((part): part is string => typeof part === 'string' && part.length > 0)
    .join('\n')
    .toLowerCase();
}

export function allTokensMatch(haystack: string, tokens: readonly string[]): boolean {
  for (const token of tokens) {
    if (!haystack.includes(token)) return false;
  }
  return true;
}

/* ------------------------------------------------------------------ */
/* Classes                                                             */
/* ------------------------------------------------------------------ */

export const CLASS_FILTERS = ['All', 'Chaos', 'Death', 'Life', 'Nature', 'Sorcery', 'Other'] as const;
export type ClassFilter = (typeof CLASS_FILTERS)[number];

const CLASS_NAMES = new Set(['Chaos', 'Death', 'Life', 'Nature', 'Sorcery']);

export function matchesClass(klass: string | null | undefined, filter: ClassFilter): boolean {
  const value = klass ?? '';
  if (filter === 'All') return true;
  if (filter === 'Other') return !CLASS_NAMES.has(value);
  return value === filter;
}

export function classCounts(values: ReadonlyArray<string | null | undefined>): Record<ClassFilter, number> {
  const counts: Record<ClassFilter, number> = { All: values.length, Chaos: 0, Death: 0, Life: 0, Nature: 0, Sorcery: 0, Other: 0 };
  for (const raw of values) {
    const value = raw ?? '';
    if (value === 'Chaos' || value === 'Death' || value === 'Life' || value === 'Nature' || value === 'Sorcery') {
      counts[value] += 1;
    } else {
      counts.Other += 1;
    }
  }
  return counts;
}

/** Traits without one of the five classes are "Any class"; other tabs simply omit a zero "Other". */
export function isAnyClassFilter(tab: CodexTab): boolean {
  return tab === 'traits' || tab === 'perks';
}

export function classFilterLabel(tab: CodexTab, filter: ClassFilter): string {
  return filter === 'Other' && isAnyClassFilter(tab) ? 'Any class' : filter;
}

export function visibleClassFilters(
  counts: Record<ClassFilter, number>,
  active: ClassFilter,
  tab: CodexTab,
): ClassFilter[] {
  return CLASS_FILTERS.filter((filter) => (
    filter === 'All'
    || filter === active
    || counts[filter] > 0
    || (filter === 'Other' && isAnyClassFilter(tab))
  ));
}

/* ------------------------------------------------------------------ */
/* Wording helpers                                                     */
/* ------------------------------------------------------------------ */

function titleWords(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

/** "start_of_battle" -> "Start Of Battle"; "Vulnerable|triggers_off" -> "Vulnerable · Triggers Off". */
export function humanizeTag(value: string): string {
  if (value.includes('|')) {
    const [status, action] = value.split('|');
    const statusLabel = status === '*' ? 'Any status' : titleWords(status ?? '');
    return `${statusLabel} · ${titleWords(action ?? '')}`;
  }
  return titleWords(value);
}

export function tierLabel(tier: number): string {
  const roman = ['I', 'II', 'III', 'IV', 'V'][tier - 1];
  return roman ? `Tier ${roman}` : `Tier ${tier}`;
}

/** Deterministic hue so each jewel material keeps the same tint everywhere. */
export function hashHue(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i += 1) hash = (hash * 31 + input.charCodeAt(i)) % 360;
  return hash;
}

export function formatTraitOwnerCell(owner: TraitOwnerInfo, family: string | null | undefined): string {
  const familyText = family ? ` · ${family} family` : '';
  return `${owner.label}${familyText}`;
}

export interface TraitOwnerInfo {
  kind: 'creature' | 'mastery' | 'backer' | 'material' | 'special' | 'missing';
  label: string;
}

/** Trait `creature` values include non-creature owners such as "Mastery Trait" and boss names. */
export function traitOwnerInfo(
  owner: string | null | undefined,
  isCreature: (name: string) => boolean,
): TraitOwnerInfo {
  const value = (owner ?? '').trim();
  if (!value) return { kind: 'missing', label: 'Owner not documented' };
  if (value === 'Mastery Trait') return { kind: 'mastery', label: 'Mastery trait' };
  if (value === 'Backer Trait') return { kind: 'backer', label: 'Backer trait' };
  if (/ material$/i.test(value)) {
    return { kind: 'material', label: `${value.replace(/\s+material$/i, '')} material` };
  }
  if (isCreature(value)) return { kind: 'creature', label: `Innate trait of ${value}` };
  return { kind: 'special', label: `Special trait · ${value}` };
}

/* ------------------------------------------------------------------ */
/* Trait slots                                                         */
/* ------------------------------------------------------------------ */

export const SLOT_ORDER = ['innate', 'fusion', 'artifact', 'nether'] as const;
export type SlotKey = (typeof SLOT_ORDER)[number];

export const SLOT_LABELS: Record<string, string> = {
  innate: 'Innate', fusion: 'Fusion', artifact: 'Artifact', nether: 'Nether',
};

export const SLOT_LONG: Record<string, string> = {
  innate: 'Innate trait',
  fusion: 'Fusion trait',
  artifact: 'Artifact Trait Slot',
  nether: 'Nether Stone roll',
};

export function orderedSlots(slots: readonly string[] | null | undefined): string[] {
  if (!slots?.length) return [];
  const known = SLOT_ORDER.filter((slot) => slots.includes(slot));
  const extra = slots.filter((slot) => !(SLOT_ORDER as readonly string[]).includes(slot));
  return [...known, ...extra];
}

export function hasArtifactSlot(slots: readonly string[] | null | undefined): boolean {
  return !!slots?.includes('artifact');
}

/* ------------------------------------------------------------------ */
/* Perks, specs, cards                                                 */
/* ------------------------------------------------------------------ */

/** "1 rank · 100 cost" / "3 ranks · 100 cost each". */
export function perkRankLabel(perk: Pick<Perk, 'ranks' | 'costPerRank'>): string {
  const ranks = formatNumber(perk.ranks);
  const cost = formatNumber(perk.costPerRank);
  return `${ranks} ${perk.ranks === 1 ? 'rank' : 'ranks'} · ${cost} cost${perk.ranks > 1 ? ' each' : ''}`;
}

export function perkFullCost(perk: Pick<Perk, 'ranks' | 'costPerRank'>): number {
  return perk.ranks * perk.costPerRank;
}

/** Two-letter archive stamp for a specialization. New 2.0 specs have no printed abbreviation. */
export function specStamp(spec: Pick<Spec, 'abbreviation' | 'name' | 'isNew2_0'>): string {
  if (spec.abbreviation) return spec.abbreviation;
  if (spec.isNew2_0) return '2.0';
  const parts = spec.name.trim().split(/\s+/).filter(Boolean);
  if (parts.length > 1) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  return (parts[0] ?? '?').slice(0, 2).toUpperCase();
}

export function orderedSpecPerks(spec: Pick<Spec, 'perkIds'>, index: DataIndexes): Perk[] {
  const out: Perk[] = [];
  for (const id of spec.perkIds ?? []) {
    const perk = index.perkById.get(id);
    if (perk) out.push(perk);
  }
  return out;
}

export function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/* ------------------------------------------------------------------ */
/* Sorting                                                             */
/* ------------------------------------------------------------------ */

/* Each column sorts in both directions. The historical ids (family, name, total,
   health, …, depth) keep their original default direction for old deep links;
   the reverse ids add the opposite direction. */
export const CREATURE_SORTS = [
  'family', 'family-desc',
  'name', 'name-desc',
  'total', 'total-asc',
  'health', 'health-asc',
  'attack', 'attack-asc',
  'intelligence', 'intelligence-asc',
  'defense', 'defense-asc',
  'speed', 'speed-asc',
  'depth', 'depth-desc',
] as const;
export type CreatureSort = (typeof CREATURE_SORTS)[number];

export const CREATURE_SORT_LABELS: Record<CreatureSort, string> = {
  family: 'Family A–Z',
  'family-desc': 'Family Z–A',
  name: 'Name A–Z',
  'name-desc': 'Name Z–A',
  total: 'Total stats high → low',
  'total-asc': 'Total stats low → high',
  health: 'Health high → low',
  'health-asc': 'Health low → high',
  attack: 'Attack high → low',
  'attack-asc': 'Attack low → high',
  intelligence: 'Intelligence high → low',
  'intelligence-asc': 'Intelligence low → high',
  defense: 'Defense high → low',
  'defense-asc': 'Defense low → high',
  speed: 'Speed high → low',
  'speed-asc': 'Speed low → high',
  depth: 'Realm depth low → high',
  'depth-desc': 'Realm depth high → low',
};

export function isCreatureSort(value: string | null | undefined): value is CreatureSort {
  return value != null && (CREATURE_SORTS as readonly string[]).includes(value);
}

export function compareText(a: string | null | undefined, b: string | null | undefined): number {
  return (a ?? '').localeCompare(b ?? '', 'en', { sensitivity: 'base', numeric: true });
}

export interface Scored<T> {
  item: T;
  score: number;
}

function hasCreatureStats(creature: Creature): boolean {
  return !!creature.hasStats && !!creature.baseStats;
}

type CreatureStatSortColumn = 'total' | 'health' | 'attack' | 'intelligence' | 'defense' | 'speed';

function creatureStatSort(value: CreatureSort): { column: CreatureStatSortColumn; dir: 'asc' | 'desc' } | null {
  if (value === 'total' || value === 'total-asc') return { column: 'total', dir: value === 'total' ? 'desc' : 'asc' };
  for (const column of ['health', 'attack', 'intelligence', 'defense', 'speed'] as const) {
    if (value === column) return { column, dir: 'desc' };
    if (value === `${column}-asc`) return { column, dir: 'asc' };
  }
  return null;
}

export function compareCreatureSort(a: Creature, b: Creature, sort: CreatureSort): number {
  const sa = a.hasStats && a.baseStats ? a.baseStats : null;
  const sb = b.hasStats && b.baseStats ? b.baseStats : null;
  const statSort = creatureStatSort(sort);
  if (statSort) {
    if (!sa && !sb) return compareText(a.name, b.name);
    if (!sa) return 1; /* statless entries always sort last in both directions */
    if (!sb) return -1;
    const av = sa[statSort.column];
    const bv = sb[statSort.column];
    const delta = statSort.dir === 'desc' ? bv - av : av - bv;
    return delta || compareText(a.name, b.name);
  }
  switch (sort) {
    case 'family':
    case 'family-desc': {
      const fam = sort === 'family-desc' ? compareText(b.family, a.family) : compareText(a.family, b.family);
      return fam !== 0 ? fam : compareText(a.name, b.name);
    }
    case 'name':
      return compareText(a.name, b.name);
    case 'name-desc':
      return compareText(b.name, a.name);
    case 'depth':
    case 'depth-desc': {
      const aMissing = a.realmDepth == null || !Number.isFinite(a.realmDepth);
      const bMissing = b.realmDepth == null || !Number.isFinite(b.realmDepth);
      if (aMissing || bMissing) {
        if (aMissing && bMissing) return compareText(a.name, b.name);
        return aMissing ? 1 : -1; /* missing depth always sorts last */
      }
      const da = a.realmDepth as number;
      const db = b.realmDepth as number;
      if (da !== db) return sort === 'depth-desc' ? db - da : da - db;
      return compareText(a.name, b.name);
    }
    default:
      return compareText(a.name, b.name);
  }
}

export type CreatureStatKey = 'health' | 'attack' | 'intelligence' | 'defense' | 'speed' | 'total';
export type CreatureStatMax = Record<CreatureStatKey, number>;

/** Largest documented base stat per column, used for consistent visual stat bars. */
export function creatureStatMax(creatures: readonly Creature[]): CreatureStatMax {
  const max: CreatureStatMax = { health: 1, attack: 1, intelligence: 1, defense: 1, speed: 1, total: 1 };
  for (const creature of creatures) {
    if (!creature.hasStats || !creature.baseStats) continue;
    for (const key of Object.keys(max) as CreatureStatKey[]) {
      const value = Number(creature.baseStats[key]) || 0;
      if (value > max[key]) max[key] = value;
    }
  }
  return max;
}

/** Bar width percentage against a column max; 4% minimum so small values stay visible. */
export function statBarPct(value: number, max: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(max) || max <= 0) return 0;
  return Math.max(4, Math.min(100, Math.round((value / max) * 100)));
}

/** Creatures always list documented stats first; statless entries are grouped at the end. */
export function orderCreatures(entries: readonly Scored<Creature>[], sort: CreatureSort, searching: boolean): Creature[] {
  const statted: Scored<Creature>[] = [];
  const statless: Scored<Creature>[] = [];
  for (const entry of entries) {
    if (hasCreatureStats(entry.item)) statted.push(entry);
    else statless.push(entry);
  }
  statted.sort((a, b) => {
    if (searching && a.score !== b.score) return a.score - b.score;
    return compareCreatureSort(a.item, b.item, sort);
  });
  statless.sort((a, b) => {
    if (searching && a.score !== b.score) return a.score - b.score;
    const fam = compareText(a.item.family, b.item.family);
    return fam !== 0 ? fam : compareText(a.item.name, b.item.name);
  });
  return [...statted.map((entry) => entry.item), ...statless.map((entry) => entry.item)];
}

/** Traits default to Family A–Z; searching flattens into relevance order. */
export function orderTraits(entries: readonly Scored<Trait>[], searching: boolean): Trait[] {
  const list = [...entries];
  list.sort((a, b) => {
    if (searching && a.score !== b.score) return a.score - b.score;
    const fam = compareText(a.item.family, b.item.family);
    if (fam !== 0) return fam;
    return compareText(a.item.name, b.item.name);
  });
  return list.map((entry) => entry.item);
}

export function orderByRelevance<T>(
  entries: readonly Scored<T>[],
  searching: boolean,
  compare: (a: T, b: T) => number,
): T[] {
  const list = [...entries];
  list.sort((a, b) => {
    if (searching && a.score !== b.score) return a.score - b.score;
    return compare(a.item, b.item);
  });
  return list.map((entry) => entry.item);
}

/* ------------------------------------------------------------------ */
/* Artifact properties                                                 */
/* ------------------------------------------------------------------ */

export type ArtifactGroup = 'stat' | 'trick' | 'slot';
export type MaterialCat = 'all' | ArtifactGroup;

export const MATERIAL_FILTERS: ReadonlyArray<{ key: MaterialCat; label: string }> = [
  { key: 'all', label: 'All properties' },
  { key: 'stat', label: 'Stat' },
  { key: 'trick', label: 'Trick' },
  { key: 'slot', label: 'Slot' },
];

export function artifactModGroup(mod: Pick<ArtifactMod, 'category'>): ArtifactGroup {
  if (mod.category === 'stat') return 'stat';
  if (mod.category === 'trick') return 'trick';
  return 'slot';
}

export function artifactGroupLabel(group: ArtifactGroup): string {
  return group === 'stat' ? 'Stat property' : group === 'trick' ? 'Trick property' : 'Slot property';
}

export function artifactSlotLabel(mod: Pick<ArtifactMod, 'slotType'>): string {
  switch (mod.slotType) {
    case 'trait': return 'Trait slot';
    case 'spell': return 'Spell slot';
    case 'stat': return 'Stat slot';
    case 'trick': return 'Trick slot';
    default: return `${titleWords(mod.slotType)} slot`;
  }
}

export const MATERIAL_GROUP_ORDER: Record<ArtifactGroup, number> = { stat: 0, trick: 1, slot: 2 };

/* ------------------------------------------------------------------ */
/* Source grouping                                                     */
/* ------------------------------------------------------------------ */

/** Generic acquisition mechanics that apply to every entry of a kind, not a specific place to get it. */
const MECHANIC_KINDS = new Set(['fusion', 'nether', 'traitSlot', 'anointment', 'slot']);

export function isMechanicClaim(claim: SourceClaim): boolean {
  return MECHANIC_KINDS.has(claim.kind);
}

/** True when a claim carries real Game/Wiki evidence (undocumented placeholder claims are excluded publicly). */
export function isDocumentedClaim(claim: SourceClaim | null | undefined): claim is SourceClaim {
  if (!claim) return false;
  const probe = claim.evidence && claim.evidence !== 'none' ? claim.evidence : claim.confidence;
  return evidenceKind(probe) !== 'unknown';
}

export function splitSources(claims: readonly SourceClaim[] | null | undefined): {
  primary: SourceClaim[];
  mechanics: SourceClaim[];
} {
  const primary: SourceClaim[] = [];
  const mechanics: SourceClaim[] = [];
  for (const claim of claims ?? []) {
    if (!isDocumentedClaim(claim)) continue;
    if (isMechanicClaim(claim)) mechanics.push(claim);
    else primary.push(claim);
  }
  return { primary, mechanics };
}

const PERK_BUILD_SENTENCE = /\s*Perk text is \w+ from the installed 2\.0 game build[^.]*\./gi;
const BUILD_MENTION = /\s*\(?\s*(?:Steam\s+)?build\s+\d{4,}\s*\)?\.?/gi;
const MATERIAL_SOURCES_SENTENCE = /\s*Material sources are listed below\.?/gi;

/** Remove per-claim build stamps and the false "Material sources are listed below." pointer. */
export function stripClaimBuildText(text: string | null | undefined): string {
  if (!text) return text ?? '';
  return String(text)
    .replace(PERK_BUILD_SENTENCE, '')
    .replace(BUILD_MENTION, '')
    .replace(MATERIAL_SOURCES_SENTENCE, '')
    .replace(/\s+([.,;:])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Normalise claim copies for Codex detail rendering: game-file evidence drops the registry's
 * per-card build label (the drawer states the build once instead), and build/material pointer
 * noise is stripped from claim details.
 */
export function normalizeCodexClaims(claims: readonly SourceClaim[] | null | undefined): {
  claims: SourceClaim[];
  hasGameEvidence: boolean;
} {
  let hasGameEvidence = false;
  const out: SourceClaim[] = [];
  for (const claim of claims ?? []) {
    if (!claim) continue;
    if (!isDocumentedClaim(claim)) continue;
    const gameOnly = evidenceKind(claim.evidence) === 'game';
    if (gameOnly) hasGameEvidence = true;
    const detail = typeof claim.detail === 'string' ? stripClaimBuildText(claim.detail) : claim.detail;
    out.push({
      ...claim,
      ...(gameOnly ? { evidence: 'game' } : {}),
      ...(detail !== undefined ? { detail } : {}),
    });
  }
  return { claims: out, hasGameEvidence };
}

/** Some gem properties have effect text identical to their name; showing it twice is noise. */
export function isDuplicateEffectText(name: string, text: string | null | undefined): boolean {
  const normalizedText = (text ?? '').trim().toLowerCase();
  return normalizedText.length > 0 && normalizedText === name.trim().toLowerCase();
}

/** Short source sentence for list rows: generic mechanics are not counted as specific sources. */
export function sourceSummary(claims: readonly SourceClaim[] | null | undefined): string {
  const { primary, mechanics } = splitSources(claims);
  if (primary.length > 0) {
    const base = `${primary.length} source${primary.length === 1 ? '' : 's'}`;
    return mechanics.length > 0 ? `${base} · +${mechanics.length} method${mechanics.length === 1 ? '' : 's'}` : base;
  }
  if (mechanics.length > 0) {
    return `${mechanics.length} method${mechanics.length === 1 ? '' : 's'} · no direct source`;
  }
  return 'Not documented';
}

/* ------------------------------------------------------------------ */
/* Creature stat averages                                              */
/* ------------------------------------------------------------------ */

export interface StatAverages {
  health: number;
  attack: number;
  intelligence: number;
  defense: number;
  speed: number;
  total: number;
  count: number;
}

const STAT_KEYS = ['health', 'attack', 'intelligence', 'defense', 'speed', 'total'] as const;

function emptyAverages(): StatAverages {
  return { health: 0, attack: 0, intelligence: 0, defense: 0, speed: 0, total: 0, count: 0 };
}

/** Average base stats by class (plus overall) across creatures with documented stats. */
export function classStatAverages(creatures: readonly Creature[]): {
  byClass: Record<string, StatAverages>;
  overall: StatAverages | null;
} {
  const sums = new Map<string, StatAverages>();
  const overall = emptyAverages();
  for (const creature of creatures) {
    if (!creature.hasStats || !creature.baseStats) continue;
    const klass = creature.klass || 'Other';
    let bucket = sums.get(klass);
    if (!bucket) {
      bucket = emptyAverages();
      sums.set(klass, bucket);
    }
    for (const key of STAT_KEYS) {
      const value = creature.baseStats[key];
      bucket[key] += value;
      overall[key] += value;
    }
    bucket.count += 1;
    overall.count += 1;
  }
  const finish = (bucket: StatAverages): StatAverages => {
    if (bucket.count === 0) return bucket;
    for (const key of STAT_KEYS) bucket[key] = bucket[key] / bucket.count;
    return bucket;
  };
  const byClass: Record<string, StatAverages> = {};
  for (const [klass, bucket] of sums) byClass[klass] = finish(bucket);
  return { byClass, overall: overall.count > 0 ? finish(overall) : null };
}

/* ------------------------------------------------------------------ */
/* Pagination                                                          */
/* ------------------------------------------------------------------ */

export function clampPage(page: number, totalPages: number): number {
  if (!Number.isFinite(page) || page < 1) return 1;
  return Math.min(Math.floor(page), Math.max(1, totalPages));
}

/** 1 … 4 5 6 … 12 style page list with single gaps collapsed. */
export function paginationRange(current: number, totalPages: number, siblings = 1): Array<number | 'gap'> {
  const total = Math.max(1, Math.floor(totalPages));
  const active = clampPage(current, total);
  const pages = new Set<number>([1, total]);
  for (let page = active - siblings; page <= active + siblings; page += 1) {
    if (page >= 1 && page <= total) pages.add(page);
  }
  if (active <= 2) {
    for (let page = 2; page <= Math.min(total, 3); page += 1) pages.add(page);
  }
  if (active >= total - 1) {
    for (let page = Math.max(1, total - 2); page < total; page += 1) pages.add(page);
  }
  const sorted = Array.from(pages).sort((a, b) => a - b);
  const out: Array<number | 'gap'> = [];
  let previous = 0;
  for (const page of sorted) {
    if (previous > 0 && page - previous === 2) out.push(previous + 1);
    else if (previous > 0 && page - previous > 2) out.push('gap');
    out.push(page);
    previous = page;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Reference data                                                      */
/* ------------------------------------------------------------------ */

export function refDuration(meta: Record<string, unknown> | null | undefined): string | null {
  const value = meta?.defaultDuration;
  if (typeof value === 'string' && value.length > 0) return value;
  if (typeof value === 'number') return String(value);
  return null;
}

export function refChance(meta: Record<string, unknown> | null | undefined): string | null {
  const value = meta?.chanceToLeave;
  if (typeof value === 'string' && value.length > 0) return value;
  if (typeof value === 'number') return `${value}%`;
  return null;
}

export interface FilteredReference {
  gods: ReferenceData['godsAndRealms'];
  avatars: ReferenceData['avatars'];
  guilds: ReferenceData['guilds'];
  falseGods: ReferenceData['falseGods'];
  statuses: ReferenceData['statuses'];
  minions: ReferenceData['minions'];
  realmProperties: ReferenceData['realmProperties'];
  nemesis: ReferenceData['nemesisModifiers'];
  favor: ReferenceData['favorRanks'];
}

export const REF_SECTIONS = [
  { key: 'gods', label: 'Gods & realms', roman: 'I' },
  { key: 'avatars', label: 'Avatars', roman: 'II' },
  { key: 'guilds', label: 'Guilds', roman: 'III' },
  { key: 'falseGods', label: 'False Gods', roman: 'IV' },
  { key: 'statuses', label: 'Status effects', roman: 'V' },
  { key: 'minions', label: 'Minions', roman: 'VI' },
  { key: 'realmProperties', label: 'Realm properties', roman: 'VII' },
  { key: 'nemesis', label: 'Nemesis modifiers', roman: 'VIII' },
  { key: 'favor', label: 'Favor ranks', roman: 'IX' },
] as const satisfies ReadonlyArray<{ key: keyof FilteredReference; label: string; roman: string }>;

export type RefSectionKey = (typeof REF_SECTIONS)[number]['key'];

export function filterReference(reference: ReferenceData, tokens: readonly string[]): FilteredReference {
  const hit = (...parts: Array<string | null | undefined>) => allTokensMatch(makeHaystack(parts), tokens);
  return {
    gods: reference.godsAndRealms.filter((row) => hit(row.god, row.realm)),
    avatars: reference.avatars.filter((row) => hit(row.avatar, row.godspawn, row.realm, row.ultimateSpell, row.dumplingSkin)),
    guilds: reference.guilds.filter((row) => hit(row.name, row.currency, row.receptionist, ...row.bonuses, row.unlock)),
    falseGods: reference.falseGods.filter((row) => hit(row.name, row.bountyCost, ...row.specs, ...row.inscriptions)),
    statuses: reference.statuses.filter((row) => hit(row.name, row.kind, row.text, refDuration(row.meta))),
    minions: reference.minions.filter((row) => hit(row.name, row.text, refChance(row.meta))),
    realmProperties: reference.realmProperties.filter((row) => hit(row.target, row.name, row.text, row.hidden ? 'hidden' : 'visible')),
    nemesis: reference.nemesisModifiers.filter((row) => hit(row.name, row.text)),
    favor: reference.favorRanks.filter((row) => hit(
      row.rank != null ? `rank ${row.rank}` : '',
      row.favorNeeded != null ? `${row.favorNeeded} ${formatNumber(row.favorNeeded)} favor needed` : '',
      row.totalFavor != null ? `${row.totalFavor} ${formatNumber(row.totalFavor)} total favor` : '',
    )),
  };
}

export function referenceRowTotal(reference: ReferenceData): number {
  return (
    reference.godsAndRealms.length + reference.avatars.length + reference.guilds.length
    + reference.falseGods.length + reference.statuses.length + reference.minions.length
    + reference.realmProperties.length + reference.nemesisModifiers.length + reference.favorRanks.length
  );
}

export function referenceSectionCounts(reference: ReferenceData): Record<RefSectionKey, number> {
  return {
    gods: reference.godsAndRealms.length,
    avatars: reference.avatars.length,
    guilds: reference.guilds.length,
    falseGods: reference.falseGods.length,
    statuses: reference.statuses.length,
    minions: reference.minions.length,
    realmProperties: reference.realmProperties.length,
    nemesis: reference.nemesisModifiers.length,
    favor: reference.favorRanks.length,
  };
}

export function referenceMatchTotal(filtered: FilteredReference): number {
  return (
    filtered.gods.length + filtered.avatars.length + filtered.guilds.length
    + filtered.falseGods.length + filtered.statuses.length + filtered.minions.length
    + filtered.realmProperties.length + filtered.nemesis.length + filtered.favor.length
  );
}

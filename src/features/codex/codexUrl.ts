/* URL/deep-link state for the Codex.
   Hash-router friendly: all state lives in the `#/codex?...` query string so reloads, shared
   links and browser Back/Forward restore tab, search, filters, sort, page and the open entry. */
import {
  CLASS_FILTERS, codexTabForDetailTab, isCodexTab, isCreatureSort, isRealmBandFilter,
  normalizeDetailTab,
  type ClassFilter, type CodexTab, type CreatureSort, type DetailRef, type DetailTab, type MaterialCat,
  type RealmBandFilter,
} from './codexUtils';
import {
  isMaterialAcquisitionFilter, isMaterialSourceFilter, isScenarioCategoryFilter,
  isScenarioPolicyFilter, isScenarioSort, type MaterialAcquisitionFilter, type MaterialSourceFilter,
  type ScenarioCategoryFilter, type ScenarioPolicyFilter, type ScenarioSort,
} from './codexCollections';
import {
  SPELL_FACET_GROUPS, SPELL_SORT_OPTIONS, normalizeSpellSortId,
  type SpellFacetGroupId, type SpellFacetSelection, type SpellSortId,
} from '../../lib/spellFilters';
import { isGlossaryCategory, type GlossaryCategory } from '../../data/glossary';
import {
  defaultDataSection, isDataSectionId, parseDataSection,
  type DataSectionId,
} from '../data/dataSections';

export type TermCategoryFilter = GlossaryCategory | 'all';
export const TERM_CATEGORIES: readonly TermCategoryFilter[] = ['all', 'status', 'stat', 'combat', 'mechanic', 'currency'];

export function isTermCategoryFilter(value: string | null | undefined): value is TermCategoryFilter {
  return value === 'all' || isGlossaryCategory(value);
}

export const CODEX_VIEWS = ['all', 'favorites', 'recents'] as const;
export type CodexView = (typeof CODEX_VIEWS)[number];

export const SPEC_FILTERS = ['all', 'new', 'challenge', 'starter'] as const;
export type SpecFilter = (typeof SPEC_FILTERS)[number];

export const MATERIAL_CATS: readonly MaterialCat[] = ['all', 'stat', 'trick', 'slot'];

export const DEFAULT_PERK_SPEC = 'all';

export const CODEX_DATA_VIEWS = ['explorer'] as const;
export type DataView = (typeof CODEX_DATA_VIEWS)[number];

export function isDataView(value: string | null | undefined): value is DataView {
  return value != null && (CODEX_DATA_VIEWS as readonly string[]).includes(value);
}

export const SPELL_FILTER_URL_PARAMS: Record<SpellFacetGroupId, string> = {
  role: 'spRole',
  targeting: 'spTgt',
  coverage: 'spCov',
  source: 'spSrc',
  charges: 'spChg',
  other: 'spOther',
};

const SPELL_FILTER_URL_KEYS = ['spSort', ...Object.values(SPELL_FILTER_URL_PARAMS)] as const;

export function isSpellSortId(value: string | null | undefined): value is SpellSortId {
  return value != null && SPELL_SORT_OPTIONS.some((option) => option.id === value);
}

/** Default Codex spell sort: 'name-asc' when published, otherwise the first shared option. */
export function defaultSpellSortId(): SpellSortId {
  const preferred = SPELL_SORT_OPTIONS.find((option) => option.id === 'name-asc');
  return preferred ? preferred.id : (SPELL_SORT_OPTIONS[0]?.id ?? ('name-asc' as SpellSortId));
}

export function parseSpellFacetParams(params: URLSearchParams): SpellFacetSelection {
  const out: SpellFacetSelection = {};
  for (const group of SPELL_FACET_GROUPS) {
    const raw = params.get(SPELL_FILTER_URL_PARAMS[group.id]);
    if (!raw) continue;
    const ids = raw.split(',').map((s) => s.trim()).filter((id) => group.options.some((o) => o.id === id));
    if (ids.length > 0) out[group.id] = Array.from(new Set(ids));
  }
  return out;
}

export function serializeSpellFacets(selection: SpellFacetSelection | undefined): Array<[SpellFacetGroupId, string]> {
  if (!selection) return [];
  const out: Array<[SpellFacetGroupId, string]> = [];
  for (const group of SPELL_FACET_GROUPS) {
    const selected = selection[group.id]?.filter((id) => group.options.some((o) => o.id === id)) ?? [];
    if (selected.length > 0) out.push([group.id, Array.from(new Set(selected)).join(',')]);
  }
  return out;
}

export interface CodexUrlState {
  tab: CodexTab;
  query: string;
  creatureClass: ClassFilter;
  creatureNewOnly: boolean;
  traitClass: ClassFilter;
  traitNoStack: boolean;
  traitArtifactOnly: boolean;
  spellClass: ClassFilter;
  spellNewOnly: boolean;
  spellFacets: SpellFacetSelection;
  spellSort: SpellSortId;
  materialCat: MaterialCat;
  materialSource: MaterialSourceFilter;
  materialAcquisition: MaterialAcquisitionFilter;
  creatureFamily: string;
  creatureRace: string;
  realmBand: RealmBandFilter;
  creatureSource: MaterialSourceFilter;
  scenarioCategory: ScenarioCategoryFilter;
  scenarioPolicy: ScenarioPolicyFilter;
  scenarioSort: ScenarioSort;
  specFilter: SpecFilter;
  perkSpec: string;
  perkAnointOnly: boolean;
  sort: CreatureSort;
  view: CodexView;
  dataView: DataView;
  /** Selected section inside the folded Data section (overview table or explorer category). */
  dataSection: DataSectionId;
  /** Glossary category filter on the Terms tab. */
  termCat: TermCategoryFilter;
  page: number;
  entry: DetailRef | null;
}

export function isSpecFilter(value: string | null | undefined): value is SpecFilter {
  return value != null && (SPEC_FILTERS as readonly string[]).includes(value);
}

export function isCodexView(value: string | null | undefined): value is CodexView {
  return value != null && (CODEX_VIEWS as readonly string[]).includes(value);
}

export function isClassFilter(value: string | null | undefined): value is ClassFilter {
  return value != null && (CLASS_FILTERS as readonly string[]).includes(value);
}

export function isMaterialCat(value: string | null | undefined): value is MaterialCat {
  return value != null && (MATERIAL_CATS as readonly string[]).includes(value);
}

function flag(params: URLSearchParams, key: string): boolean {
  const value = params.get(key);
  return value === '1' || value === 'true';
}

function positiveInt(value: string | null): number {
  if (!value || !/^\d+$/.test(value)) return 1;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
}

/**
 * Infer which Codex tab hosts an entry id from its stable prefix, so short
 * deep links like `#/codex?entry=term:confused` or `#/codex?entry=creature:4080`
 * work without repeating `tab` / `entryTab`. Explicit entryTab still wins.
 */
export function inferDetailTabFromId(id: string | null | undefined): DetailTab | null {
  if (!id) return null;
  const prefix = id.includes(':') ? id.slice(0, id.indexOf(':')) : '';
  switch (prefix) {
    case 'term': return 'terms';
    case 'creature': return 'creatures';
    case 'trait': return 'traits';
    case 'spell': return 'spells';
    case 'artmod': return 'artifacts';
    case 'gemprop': return 'gems';
    case 'relic': return 'relics';
    case 'spec': return 'specs';
    case 'perk': return 'perks';
    case 'cardset': return 'cards';
    case 'formula': return 'formulas';
    case 'material': return 'ingredients';
    case 'scenario':
    case 'realm':
    case 'story':
    case 'nether':
    case 'gate':
    case 'master':
    case 'falsegod':
      return 'scenarios';
    case 'god':
    case 'realmref':
    case 'avatar':
    case 'guild':
    case 'falsegodref':
    case 'status':
    case 'minion':
    case 'realmprop':
    case 'nemesis':
    case 'favorrank':
      return 'reference';
    default: return null;
  }
}

export function parseEntryParams(params: URLSearchParams): DetailRef | null {
  const entryTab = params.get('entryTab');
  const entryId = params.get('entry');
  if (!entryId) return null;
  const explicit = entryTab ? normalizeDetailTab(entryTab, entryId) : null;
  const tab: DetailTab | null = explicit ?? inferDetailTabFromId(entryId);
  return tab ? { tab, id: entryId } : null;
}

export function parseCodexUrl(params: URLSearchParams): CodexUrlState {
  const rawTab = params.get('tab');
  const entry = parseEntryParams(params);
  let tab: CodexTab = isCodexTab(rawTab) ? rawTab : (entry ? codexTabForDetailTab(entry.tab) : 'creatures');
  /* Legacy artifact-property deep links used tab=materials&entryTab=materials&entry=artmod:… */
  if (rawTab === 'materials' && entry?.tab === 'artifacts') tab = 'artifacts';
  const cClass = params.get('cClass');
  const tClass = params.get('tClass');
  const sClass = params.get('sClass');
  const mCat = params.get('mCat');
  const mSrc = params.get('mSrc');
  const mAcq = params.get('mAcq');
  const cSrc = params.get('cSrc');
  const rdBand = params.get('rdBand');
  const scCat = params.get('scCat');
  const scPolicy = params.get('scPolicy');
  const scSort = params.get('scSort');
  const spec = params.get('spec');
  const sort = params.get('sort');
  const view = params.get('view');
  /* Public Data tab is explorer-only: legacy dataView=overview / overview dataSection URLs alias to explorer:all. */
  const dataState = parseDataSection(params.get('dataSection'), params.get('dataView'));
  return {
    tab,
    query: params.get('q') ?? '',
    creatureClass: isClassFilter(cClass) ? cClass : 'All',
    creatureNewOnly: flag(params, 'cNew'),
    traitClass: isClassFilter(tClass) ? tClass : 'All',
    traitNoStack: flag(params, 'tNoStack'),
    traitArtifactOnly: flag(params, 'tArtifact'),
    spellClass: isClassFilter(sClass) ? sClass : 'All',
    spellNewOnly: flag(params, 'sNew'),
    spellFacets: parseSpellFacetParams(params),
    spellSort: normalizeSpellSortId(params.get('spSort'), defaultSpellSortId()),
    materialCat: isMaterialCat(mCat) ? mCat : 'all',
    materialSource: isMaterialSourceFilter(mSrc) && mSrc !== 'unknown' ? mSrc : 'all',
    materialAcquisition: isMaterialAcquisitionFilter(mAcq) ? mAcq : 'all',
    creatureFamily: (params.get('family') ?? '').trim(),
    creatureRace: (params.get('race') ?? '').trim(),
    realmBand: isRealmBandFilter(rdBand) ? rdBand : 'all',
    creatureSource: isMaterialSourceFilter(cSrc) && cSrc !== 'unknown' ? cSrc : 'all',
    scenarioCategory: isScenarioCategoryFilter(scCat) ? scCat : 'all',
    scenarioPolicy: isScenarioPolicyFilter(scPolicy) ? scPolicy : 'all',
    scenarioSort: isScenarioSort(scSort) ? scSort : 'name',
    specFilter: isSpecFilter(spec) ? spec : 'all',
    perkSpec: params.get('pSpec') || DEFAULT_PERK_SPEC,
    perkAnointOnly: flag(params, 'pAnoint'),
    sort: isCreatureSort(sort) ? sort : 'family',
    view: isCodexView(view) ? view : 'all',
    dataView: dataState.dataView,
    dataSection: dataState.dataSection,
    termCat: isTermCategoryFilter(params.get('termCat')) ? params.get('termCat') as TermCategoryFilter : 'all',
    page: positiveInt(params.get('page')),
    entry,
  };
}

const FILTER_KEYS = [
  'q', 'cClass', 'cNew', 'family', 'race', 'rdBand', 'cSrc', 'tClass', 'tNoStack', 'tArtifact', 'sClass', 'sNew',
  ...SPELL_FILTER_URL_KEYS,
  'mCat', 'mSrc', 'mAcq', 'scCat', 'scPolicy', 'scSort', 'spec', 'pSpec', 'pAnoint', 'termCat',
  'sort', 'view', 'dataView', 'dataSection', 'page',
] as const;

function setOrDelete(params: URLSearchParams, key: string, value: string | null): void {
  if (value == null || value === '') params.delete(key);
  else params.set(key, value);
}

/** Write every filter/sort/view/page/search key, leaving unrelated params (and tab/entry) alone. */
export function writeCodexFilters(params: URLSearchParams, state: CodexUrlState): void {
  const keepExplorerParam = params.get('dataView') === 'explorer';
  for (const key of FILTER_KEYS) params.delete(key);
  if (state.query !== '') params.set('q', state.query);
  if (state.creatureClass !== 'All') params.set('cClass', state.creatureClass);
  if (state.creatureNewOnly) params.set('cNew', '1');
  if (state.creatureFamily.trim() !== '') params.set('family', state.creatureFamily.trim());
  if (state.creatureRace.trim() !== '') params.set('race', state.creatureRace.trim());
  if (state.realmBand !== 'all') params.set('rdBand', state.realmBand);
  if (state.creatureSource !== 'all') params.set('cSrc', state.creatureSource);
  if (state.traitClass !== 'All') params.set('tClass', state.traitClass);
  if (state.traitNoStack) params.set('tNoStack', '1');
  if (state.traitArtifactOnly) params.set('tArtifact', '1');
  if (state.spellClass !== 'All') params.set('sClass', state.spellClass);
  if (state.spellNewOnly) params.set('sNew', '1');
  for (const [groupId, value] of serializeSpellFacets(state.spellFacets)) {
    params.set(SPELL_FILTER_URL_PARAMS[groupId], value);
  }
  if (state.spellSort !== defaultSpellSortId()) params.set('spSort', state.spellSort);
  if (state.materialCat !== 'all') params.set('mCat', state.materialCat);
  if (state.materialSource !== 'all') params.set('mSrc', state.materialSource);
  if (state.materialAcquisition !== 'all') params.set('mAcq', state.materialAcquisition);
  if (state.scenarioCategory !== 'all') params.set('scCat', state.scenarioCategory);
  if (state.scenarioPolicy !== 'all') params.set('scPolicy', state.scenarioPolicy);
  if (state.scenarioSort !== 'name') params.set('scSort', state.scenarioSort);
  if (state.specFilter !== 'all') params.set('spec', state.specFilter);
  if (state.perkSpec !== DEFAULT_PERK_SPEC) params.set('pSpec', state.perkSpec);
  if (state.perkAnointOnly) params.set('pAnoint', '1');
  if (state.termCat !== 'all') params.set('termCat', state.termCat);
  if (state.sort !== 'family') params.set('sort', state.sort);
  if (state.view !== 'all') params.set('view', state.view);
  /* Legacy overview URLs alias to explorer:all — never write dataView=overview or an overview dataSection. */
  if (keepExplorerParam) params.set('dataView', 'explorer');
  const section = isDataSectionId(state.dataSection) ? state.dataSection : defaultDataSection('explorer');
  if (section !== defaultDataSection('explorer')) params.set('dataSection', section);
  if (state.page > 1) params.set('page', String(state.page));
}

/** Set or clear the open detail entry parameters. */
export function applyEntryParams(params: URLSearchParams, ref: DetailRef | null): void {
  if (!ref) {
    params.delete('entryTab');
    params.delete('entry');
    return;
  }
  params.set('entryTab', ref.tab);
  params.set('entry', ref.id);
}

/** Parse "creatures:creature:4080" style spec → DetailRef. */
export function entryFromString(value: string | null | undefined): DetailRef | null {
  if (!value) return null;
  const index = value.indexOf(':');
  if (index <= 0) return null;
  const tab = normalizeDetailTab(value.slice(0, index), value.slice(index + 1));
  const id = value.slice(index + 1);
  return tab && id ? { tab, id } : null;
}

/** Shareable absolute URL for a deep-linked entry (keeps the current tab/search/filters). */
export function entryShareUrl(href: string, ref: DetailRef): string {
  const url = new URL(href);
  const hash = url.hash.startsWith('#') ? url.hash.slice(1) : url.hash;
  const queryIndex = hash.indexOf('?');
  const rawPath = queryIndex >= 0 ? hash.slice(0, queryIndex) : hash;
  const path = rawPath.startsWith('/') && rawPath.length > 0 ? rawPath : '/codex';
  const params = new URLSearchParams(queryIndex >= 0 ? hash.slice(queryIndex + 1) : '');
  params.set('tab', codexTabForDetailTab(ref.tab));
  params.set('entryTab', ref.tab);
  params.set('entry', ref.id);
  url.hash = `#${path}?${params.toString()}`;
  return url.href;
}

/** Which URL tab a detail entry should highlight when opened directly by link. */
export function tabForDetailTab(tab: DetailTab): CodexTab {
  return codexTabForDetailTab(tab);
}

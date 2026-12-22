/* Siralim Atlas — CodexPage
   A searchable archive of the 2.0 snapshot: ten categories sharing one persistent query,
   URL/deep-link state, per-tab filters and sort, pagination, favorites and a detail sheet. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Anvil, Check, ChevronDown, ChevronLeft, ChevronRight, Compass, Crown, Database, Dna, FlaskConical,
  Gem, Landmark, Layers, Map as MapIcon, Medal, RotateCcw, Search, SearchX, SlidersHorizontal, Sparkles,
  Star, Swords, X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useAppData } from '../../lib/data';
import { formatNumber } from '../../lib/format';
import { Button } from '../../components/ui';
import { EmptyDiorama, Kbd } from '../../components/obsidian';
import { GameIcon } from '../../components/GameIcon';
import type {
  ArtifactMod, CardSet, Creature, GemProp, Material, Perk, Relic, ScenarioDef, Spec, Spell, Trait,
} from '../../lib/types';
import { CodexDetail } from './CodexDetail';
import { CodexReference } from './CodexReference';
import {
  ArtifactResults, CardResults, CreatureResults, GemResults, PerkResults, RelicResults, SpellResults,
  SpecResults, TraitResults, type ResultRow,
} from './CodexResults';
import { IngredientResults, ScenarioResults } from './CodexCollectionResults';
import { CodexDataTab } from './CodexDataTab';
import {
  CREATURE_SORTS, CREATURE_SORT_LABELS, MATERIAL_FILTERS, PAGE_SIZE,
  artifactModGroup, clampPage, classFilterLabel, codexTabForDetailTab, compareText,
  detailTabForCodexTab, filterReference, hasArtifactSlot, isCodexTab, matchesClass, orderByRelevance,
  orderCreatures, orderTraits, paginationRange, referenceMatchTotal, referenceRowTotal,
  visibleClassFilters, MATERIAL_GROUP_ORDER,
  type ClassFilter, type CodexTab, type CreatureSort, type DetailRef, type FilteredReference,
  type MaterialCat, type Scored,
} from './codexUtils';
import {
  MATERIAL_ACQUISITION_FILTERS, MATERIAL_ACQUISITION_LABELS, MATERIAL_SOURCE_FILTERS,
  SCENARIO_CATEGORIES, SCENARIO_CATEGORY_LABELS, SCENARIO_POLICY_FILTERS, SCENARIO_POLICY_LABELS,
  SCENARIO_POLICY_NOTES, SCENARIO_SORT_LABELS, SCENARIO_SORTS,
  SOURCE_FILTER_LABELS, compareScenarioSort, materialAcquisition as materialAcquisitionBucket,
  materialSourceTone, scenarioCategoryShortLabel, type MaterialAcquisitionFilter,
  type MaterialSourceFilter, type ScenarioCategoryFilter, type ScenarioPolicyFilter, type ScenarioSort,
} from './codexCollections';
import {
  DEFAULT_PERK_SPEC, applyEntryParams, parseCodexUrl, writeCodexFilters,
  type CodexUrlState, type CodexView, type DataView, type SpecFilter,
} from './codexUrl';
import { buildCodexDocs, type CodexDocs } from './codexDocs';
import {
  createQueryMatcher, creatureHasStats, firstLetter, type PreparedDoc, type QueryMatcher,
} from './codexSearch';
import { useCodexPrefs, type RecentEntry } from './codexPrefs';
import { spellFacts, type SpellFacts } from '../../lib/sim/effectTaxonomy';
import {
  compareSpellFacts, spellFacetCountsForFacts, spellMatchesFacetSelection,
  type SpellFacetGroupId, type SpellFacetSelection, type SpellSortId,
} from '../../lib/spellFilters';
import { SpellFacetChips, countSpellFacetSelection } from '../../components/SpellFilterBar';
import './codex.css';

/* ------------------------------------------------------------------ */
/* Static tab metadata                                                  */
/* ------------------------------------------------------------------ */

interface TabMeta {
  label: string;
  icon: LucideIcon;
  placeholder: string;
}

const TAB_META: Record<CodexTab, TabMeta> = {
  creatures: {
    label: 'Creatures', icon: Swords,
    placeholder: 'Search creatures by name, family, trait text, material or source…',
  },
  traits: {
    label: 'Traits', icon: Dna,
    placeholder: 'Search traits by name, effect text, owner, family or tag…',
  },
  spells: {
    label: 'Spells', icon: Sparkles,
    placeholder: 'Search spells by name, effect text, class or tag…',
  },
  artifacts: {
    label: 'Artifacts', icon: Anvil,
    placeholder: 'Search artifact properties by name, slot, material or effect…',
  },
  gems: {
    label: 'Gem properties', icon: Gem,
    placeholder: 'Search gem properties by name, jewel, god or effect…',
  },
  relics: {
    label: 'Relics', icon: Crown,
    placeholder: 'Search relics by name, god, stat bonus or rank effect…',
  },
  specs: {
    label: 'Specializations', icon: Compass,
    placeholder: 'Search specializations by name, description or unlock text…',
  },
  perks: {
    label: 'Perks', icon: Medal,
    placeholder: 'Search perks by name, effect text, specialization or tag…',
  },
  cards: {
    label: 'Cards', icon: Layers,
    placeholder: 'Search card sets by family or tier effect…',
  },
  materials: {
    label: 'Materials', icon: FlaskConical,
    placeholder: 'Search trait materials by name, owner, trait or source…',
  },
  scenarios: {
    label: 'Scenarios', icon: MapIcon,
    placeholder: 'Search scenarios by name, realm, notes, tags or source…',
  },
  reference: {
    label: 'Reference', icon: Landmark,
    placeholder: 'Search reference tables: gods, realms, guilds, statuses, ranks…',
  },
  data: {
    label: 'Data', icon: Database,
    placeholder: 'Data ledger',
  },
};

const TAB_ORDER: readonly CodexTab[] = [
  'creatures', 'traits', 'spells', 'artifacts', 'gems', 'relics', 'specs', 'perks', 'cards',
  'materials', 'scenarios', 'reference', 'data',
];

const CLASS_ICON_FILTERS: ReadonlySet<ClassFilter> = new Set<ClassFilter>([
  'Chaos', 'Death', 'Life', 'Nature', 'Sorcery',
]);

const NOUNS: Record<Exclude<CodexTab, 'reference' | 'data'>, readonly [string, string]> = {
  creatures: ['creature', 'creatures'],
  traits: ['trait', 'traits'],
  spells: ['spell', 'spells'],
  artifacts: ['artifact property', 'artifact properties'],
  gems: ['gem property', 'gem properties'],
  relics: ['relic', 'relics'],
  specs: ['specialization', 'specializations'],
  perks: ['perk', 'perks'],
  cards: ['card set', 'card sets'],
  materials: ['trait material', 'trait materials'],
  scenarios: ['scenario', 'scenarios'],
};

/* ------------------------------------------------------------------ */
/* Pure-ish local helpers                                               */
/* ------------------------------------------------------------------ */

type ScoredTab<T> = Scored<T>[];

interface Facets {
  creatureClass: Record<ClassFilter, number>;
  creatureNew: number;
  traitClass: Record<ClassFilter, number>;
  traitNoStack: number;
  traitArtifact: number;
  spellClass: Record<ClassFilter, number>;
  spellNew: number;
  spellFacets: Record<SpellFacetGroupId, Record<string, number>>;
  artifact: Record<MaterialCat, number>;
  materialSource: Record<MaterialSourceFilter, number>;
  materialAcquisition: Record<MaterialAcquisitionFilter, number>;
  scenarioCategory: Record<ScenarioCategoryFilter, number>;
  scenarioPolicy: Record<ScenarioPolicyFilter, number>;
  spec: Record<SpecFilter, number>;
  perkSpecCounts: Record<string, number>;
  perkAnoint: number;
}

interface TabData {
  creatures: ScoredTab<Creature>;
  traits: ScoredTab<Trait>;
  spells: ScoredTab<Spell>;
  artifacts: ScoredTab<ArtifactMod>;
  gems: ScoredTab<GemProp>;
  relics: ScoredTab<Relic>;
  specs: ScoredTab<Spec>;
  perks: ScoredTab<Perk>;
  cards: ScoredTab<CardSet>;
  materials: ScoredTab<Material>;
  scenarios: ScoredTab<ScenarioDef>;
  reference: FilteredReference;
  facets: Facets;
}

interface RecentTabIndex {
  ids: string[];
  rank: Map<string, number>;
}
type RecentsIndex = Record<string, RecentTabIndex | undefined>;

function emptyClassCounts(): Record<ClassFilter, number> {
  return { All: 0, Chaos: 0, Death: 0, Life: 0, Nature: 0, Sorcery: 0, Other: 0 };
}

function bumpClass(counts: Record<ClassFilter, number>, klass: string | null | undefined): void {
  counts.All += 1;
  const value = klass ?? '';
  if (value === 'Chaos' || value === 'Death' || value === 'Life' || value === 'Nature' || value === 'Sorcery') {
    counts[value] += 1;
  } else {
    counts.Other += 1;
  }
}

function sortByRecency<T extends { id: string }>(
  items: readonly T[],
  index: RecentTabIndex | undefined,
  fallback: (a: T, b: T) => number,
): T[] {
  if (!index) return [...items].sort(fallback);
  return [...items].sort((a, b) => {
    const ra = index.rank.get(a.id) ?? Number.MAX_SAFE_INTEGER;
    const rb = index.rank.get(b.id) ?? Number.MAX_SAFE_INTEGER;
    return ra !== rb ? ra - rb : fallback(a, b);
  });
}

function compareSpecOrder(a: Spec, b: Spec): number {
  const ka = a.isNew2_0 || a.isChallenge ? 0 : 1;
  const kb = b.isNew2_0 || b.isChallenge ? 0 : 1;
  if (ka !== kb) return ka - kb;
  return compareText(a.name, b.name);
}

function compareArtifacts(a: ArtifactMod, b: ArtifactMod): number {
  const ga = MATERIAL_GROUP_ORDER[artifactModGroup(a)];
  const gb = MATERIAL_GROUP_ORDER[artifactModGroup(b)];
  if (ga !== gb) return ga - gb;
  return compareText(a.name, b.name);
}

function compareMaterialName(a: Material, b: Material): number {
  return compareText(a.name, b.name);
}

function compareScenarioName(a: ScenarioDef, b: ScenarioDef, sort: ScenarioSort): number {
  return compareScenarioSort(a, b, sort);
}

const CODEX_SPELL_SORT_OPTIONS: ReadonlyArray<{ id: SpellSortId; label: string }> = [
  { id: 'name-asc', label: 'Name A-Z' },
  { id: 'charges-desc', label: 'Charges high → low' },
  { id: 'charges-asc', label: 'Charges low → high' },
  { id: 'damage-desc', label: 'Damage tier high → low' },
  { id: 'new-desc', label: 'New in 2.0 first' },
];

function orderedItemsForTab(
  tabKey: CodexTab,
  tabData: TabData,
  sort: CreatureSort,
  searching: boolean,
  view: CodexView,
  recentsByTab: RecentsIndex,
  spellSort: SpellSortId = 'name-asc',
  scenarioSort: ScenarioSort = 'name',
): unknown[] {
  switch (tabKey) {
    case 'creatures':
      if (view === 'recents') {
        return sortByRecency(tabData.creatures.map((e) => e.item), recentsByTab.creatures, (a, b) => compareText(a.name, b.name));
      }
      return orderCreatures(tabData.creatures, sort, searching);
    case 'traits':
      if (view === 'recents') {
        return sortByRecency(tabData.traits.map((e) => e.item), recentsByTab.traits, (a, b) => compareText(a.name, b.name));
      }
      return orderTraits(tabData.traits, searching);
    case 'spells':
      if (view === 'recents') {
        return sortByRecency(tabData.spells.map((e) => e.item), recentsByTab.spells, (a, b) => compareText(a.name, b.name));
      }
      return orderByRelevance(
        tabData.spells,
        searching,
        (a, b) => (spellSort === 'name-asc' ? compareText(a.name, b.name) : compareSpellFacts(spellFacts(a), spellFacts(b), spellSort)),
      );
    case 'artifacts':
      if (view === 'recents') {
        return sortByRecency(tabData.artifacts.map((e) => e.item), recentsByTab.artifacts, compareArtifacts);
      }
      return orderByRelevance(tabData.artifacts, searching, compareArtifacts);
    case 'gems':
      if (view === 'recents') {
        return sortByRecency(tabData.gems.map((e) => e.item), recentsByTab.gems, (a, b) => compareText(a.name, b.name));
      }
      return orderByRelevance(tabData.gems, searching, (a, b) => compareText(a.name, b.name));
    case 'relics':
      if (view === 'recents') {
        return sortByRecency(tabData.relics.map((e) => e.item), recentsByTab.relics, (a, b) => compareText(a.name, b.name));
      }
      return orderByRelevance(tabData.relics, searching, (a, b) => compareText(a.name, b.name));
    case 'specs':
      if (view === 'recents') {
        return sortByRecency(tabData.specs.map((e) => e.item), recentsByTab.specs, compareSpecOrder);
      }
      return orderByRelevance(tabData.specs, searching, compareSpecOrder);
    case 'perks':
      if (view === 'recents') {
        return sortByRecency(
          tabData.perks.map((e) => e.item), recentsByTab.perks,
          (a, b) => compareText(a.specName, b.specName) || compareText(a.name, b.name),
        );
      }
      return orderByRelevance(
        tabData.perks, searching,
        (a, b) => compareText(a.specName, b.specName) || compareText(a.name, b.name),
      );
    case 'cards':
      if (view === 'recents') {
        return sortByRecency(tabData.cards.map((e) => e.item), recentsByTab.cards, (a, b) => compareText(a.family, b.family));
      }
      return orderByRelevance(tabData.cards, searching, (a, b) => compareText(a.family, b.family));
    case 'materials':
      if (view === 'recents') {
        return sortByRecency(tabData.materials.map((e) => e.item), recentsByTab.ingredients, compareMaterialName);
      }
      return orderByRelevance(tabData.materials, searching, compareMaterialName);
    case 'scenarios':
      if (view === 'recents') {
        return sortByRecency(
          tabData.scenarios.map((e) => e.item), recentsByTab.scenarios,
          (a, b) => compareScenarioName(a, b, scenarioSort),
        );
      }
      return orderByRelevance(tabData.scenarios, searching, (a, b) => compareScenarioName(a, b, scenarioSort));
    case 'reference':
    case 'data':
      return [];
  }
}

function buildRecentsIndex(recents: readonly RecentEntry[]): RecentsIndex {
  const out: RecentsIndex = {};
  for (const entry of recents) {
    let bucket = out[entry.tab];
    if (!bucket) {
      bucket = { ids: [], rank: new Map() };
      out[entry.tab] = bucket;
    }
    if (!bucket.rank.has(entry.id)) {
      bucket.rank.set(entry.id, bucket.ids.length);
      bucket.ids.push(entry.id);
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Page                                                                 */
/* ------------------------------------------------------------------ */

export function CodexPage() {
  const { data, index } = useAppData();
  const [searchParams, setSearchParams] = useSearchParams();
  const state = useMemo(() => parseCodexUrl(searchParams), [searchParams]);
  const {
    tab, query, creatureClass, creatureNewOnly, traitClass, traitNoStack, traitArtifactOnly,
    spellClass, spellNewOnly, spellFacets, spellSort, materialCat,
    materialSource, materialAcquisition, scenarioCategory, scenarioPolicy, scenarioSort, dataView,
    specFilter, perkSpec, perkAnointOnly, sort, view,
    page: rawPage, entry: detail,
  } = state;

  const prefs = useCodexPrefs();
  const {
    favorites, recents, isFavorite, toggleFavorite, recordRecent,
  } = prefs;

  const [statlessOpen, setStatlessOpen] = useState(true);
  const [moreOpen, setMoreOpen] = useState(false);
  const [history, setHistory] = useState<DetailRef[]>([]);

  const searchRef = useRef<HTMLInputElement>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const tabsRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const indexbarRef = useRef<HTMLDivElement>(null);
  const pendingScrollRef = useRef<string | null>(null);
  const prevNavKeyRef = useRef<string | null>(null);
  /* Optimistic URL params so two quick updates (tab click then typing) never read a stale location. */
  const paramsRef = useRef<URLSearchParams>(new URLSearchParams(searchParams));
  const syncedParamsRef = useRef(searchParams);
  if (syncedParamsRef.current !== searchParams) {
    syncedParamsRef.current = searchParams;
    paramsRef.current = new URLSearchParams(searchParams);
  }
  const setSearchParamsRef = useRef(setSearchParams);
  setSearchParamsRef.current = setSearchParams;

  /* ---------------- derived docs & matcher ---------------- */

  const docs = useMemo<CodexDocs>(() => buildCodexDocs(data, index), [data, index]);
  const matcher = useMemo<QueryMatcher>(() => createQueryMatcher(query), [query]);
  const searching = matcher.active;
  const tokens = matcher.tokens;

  const perkSpecNames = useMemo(
    () => Array.from(new Set(data.perks.map((perk) => perk.specName).filter(Boolean)))
      .sort((a, b) => compareText(a, b)),
    [data.perks],
  );
  const effectivePerkSpec = perkSpec === DEFAULT_PERK_SPEC || perkSpecNames.includes(perkSpec)
    ? perkSpec
    : DEFAULT_PERK_SPEC;

  const indexedTotal = useMemo(() => (
    Object.values((data.meta.coverage ?? {}) as Record<string, { total?: number }>)
      .reduce((sum, entry) => sum + (Number(entry?.total) || 0), 0)
  ), [data.meta.coverage]);

  const archiveCounts = useMemo<Record<CodexTab, number>>(() => ({
    creatures: data.creatures.length,
    traits: data.traits.length,
    spells: data.spells.length,
    artifacts: data.artifactMods.length,
    gems: data.gemProps.length,
    relics: data.relics.length,
    specs: data.specs.length,
    perks: data.perks.length,
    cards: data.cards.length,
    materials: data.materials.length,
    scenarios: data.scenarios.scenarios.length,
    reference: referenceRowTotal(data.reference),
    data: indexedTotal,
  }), [data, indexedTotal]);

  /* ---------------- favorites / recents indexes ---------------- */

  const favoriteSets = useMemo(() => {
    const out: Record<string, Set<string>> = {};
    for (const [key, ids] of Object.entries(favorites)) out[key] = new Set(ids);
    return out;
  }, [favorites]);
  const emptySet = useMemo(() => new Set<string>(), []);
  const favoriteSetFor = useCallback(
    (tabKey: string): ReadonlySet<string> => favoriteSets[tabKey] ?? emptySet,
    [favoriteSets, emptySet],
  );
  const recentsByTab = useMemo<RecentsIndex>(() => buildRecentsIndex(recents), [recents]);

  const favoriteCounts = useMemo<Record<CodexTab, number>>(() => {
    const count = (prefKey: string, map: Map<string, PreparedDoc>) => (
      favoriteSets[prefKey] ? Array.from(favoriteSets[prefKey]).filter((id) => map.has(id)).length : 0
    );
    return {
      creatures: count('creatures', docs.creatures),
      traits: count('traits', docs.traits),
      spells: count('spells', docs.spells),
      artifacts: count('artifacts', docs.artifacts),
      gems: count('gems', docs.gems),
      relics: count('relics', docs.relics),
      specs: count('specs', docs.specs),
      perks: count('perks', docs.perks),
      cards: count('cards', docs.cards),
      materials: count('ingredients', docs.materials),
      scenarios: count('scenarios', docs.scenarios),
      reference: 0,
      data: 0,
    };
  }, [favoriteSets, docs]);

  /* ---------------- URL state helpers ---------------- */

  /* setSearchParams changes identity with location.search; route through a ref so callbacks stay
     stable and memoized result lists do not re-render when only the open detail entry changes. */
  const commitParams = useCallback((mutate: (next: URLSearchParams) => void, replace = true) => {
    const next = new URLSearchParams(paramsRef.current);
    mutate(next);
    paramsRef.current = next;
    setSearchParamsRef.current(next, { replace });
  }, []);

  const patchState = useCallback((
    patch: Partial<CodexUrlState>,
    opts?: { replace?: boolean; resetPage?: boolean },
  ) => {
    commitParams((next) => {
      const current = parseCodexUrl(next);
      const merged: CodexUrlState = { ...current, ...patch };
      if (opts?.resetPage) merged.page = 1;
      if (patch.tab !== undefined) next.set('tab', merged.tab);
      writeCodexFilters(next, merged);
      if ('entry' in patch) applyEntryParams(next, merged.entry);
    }, opts?.replace ?? true);
  }, [commitParams]);

  const setFilter = useCallback((patch: Partial<CodexUrlState>) => {
    patchState(patch, { resetPage: true });
  }, [patchState]);

  const resetFilters = useCallback(() => {
    patchState({
      creatureClass: 'All',
      creatureNewOnly: false,
      traitClass: 'All',
      traitNoStack: false,
      traitArtifactOnly: false,
      spellClass: 'All',
      spellNewOnly: false,
      spellFacets: {},
      spellSort: 'name-asc',
      materialCat: 'all',
      materialSource: 'all',
      materialAcquisition: 'all',
      scenarioCategory: 'all',
      scenarioPolicy: 'all',
      scenarioSort: 'name',
      specFilter: 'all',
      perkSpec: DEFAULT_PERK_SPEC,
      perkAnointOnly: false,
    }, { resetPage: true });
  }, [patchState]);

  const clearQuery = useCallback(() => {
    patchState({ query: '' }, { resetPage: true });
    searchRef.current?.focus();
  }, [patchState]);

  const clearSearchAndFilters = useCallback(() => {
    patchState({
      query: '',
      creatureClass: 'All',
      creatureNewOnly: false,
      traitClass: 'All',
      traitNoStack: false,
      traitArtifactOnly: false,
      spellClass: 'All',
      spellNewOnly: false,
      spellFacets: {},
      spellSort: 'name-asc',
      materialCat: 'all',
      materialSource: 'all',
      materialAcquisition: 'all',
      scenarioCategory: 'all',
      scenarioPolicy: 'all',
      scenarioSort: 'name',
      specFilter: 'all',
      perkSpec: DEFAULT_PERK_SPEC,
      perkAnointOnly: false,
      view: 'all',
    }, { resetPage: true });
  }, [patchState]);

  const selectTab = useCallback((nextTab: CodexTab) => {
    setHistory([]);
    patchState({ tab: nextTab, page: 1, entry: null }, { resetPage: true });
  }, [patchState]);

  /* ---------------- detail navigation ---------------- */

  const openDetail = useCallback((ref: DetailRef) => {
    setHistory([]);
    commitParams((next) => applyEntryParams(next, ref), false);
  }, [commitParams]);

  const replaceDetail = useCallback((ref: DetailRef) => {
    commitParams((next) => applyEntryParams(next, ref), true);
  }, [commitParams]);

  const closeDetail = useCallback(() => {
    setHistory([]);
    commitParams((next) => applyEntryParams(next, null), true);
  }, [commitParams]);

  const followDetail = useCallback((ref: DetailRef) => {
    if (detail && detail.tab === ref.tab && detail.id === ref.id) return;
    if (detail) setHistory((prev) => [...prev, detail]);
    replaceDetail(ref);
  }, [detail, replaceDetail]);

  const backDetail = useCallback(() => {
    if (!history.length) return;
    const previous = history[history.length - 1];
    replaceDetail(previous);
    setHistory(history.slice(0, -1));
  }, [history, replaceDetail]);

  /* Clear follow history whenever the sheet is closed (including browser Back). */
  useEffect(() => {
    if (!detail && history.length > 0) setHistory([]);
  }, [detail, history.length]);

  useEffect(() => {
    if (!detail) return;
    recordRecent(detail.tab, detail.id);
  }, [detail, recordRecent]);

  /* Keep the active tab visible in the scrolling tab strip (deep links like ?tab=perks on phones). */
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const el = tabRefs.current[TAB_ORDER.indexOf(tab)];
      const strip = el?.parentElement;
      if (!el || !strip) return;
      const stripRect = strip.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      const delta = (elRect.left + elRect.width / 2) - (stripRect.left + stripRect.width / 2);
      if (Math.abs(delta) > 2) strip.scrollLeft += delta;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [tab]);

  /* Normalise an unknown ?tab= value to the default category. */
  useEffect(() => {
    const rawTab = searchParams.get('tab');
    if (rawTab != null && !isCodexTab(rawTab)) {
      commitParams((next) => { next.set('tab', 'creatures'); }, true);
    }
  }, [searchParams, commitParams]);

  useEffect(() => { setMoreOpen(false); }, [tab]);

  /* Expose the index bar height so the sticky Reference jump nav sits directly under it. */
  useEffect(() => {
    const bar = indexbarRef.current;
    const root = rootRef.current;
    if (!bar || !root) return undefined;
    const apply = () => root.style.setProperty('--codex-index-h', `${Math.round(bar.getBoundingClientRect().height)}px`);
    apply();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', apply);
      return () => window.removeEventListener('resize', apply);
    }
    const observer = new ResizeObserver(apply);
    observer.observe(bar);
    return () => observer.disconnect();
  }, []);

  /* ---------------- tab data: filtering, facets, counts ---------------- */

  const spellFacetsKey = JSON.stringify(spellFacets);

  const tabData = useMemo<TabData>(() => {
    const scoreFor = (doc: PreparedDoc | undefined): number => {
      if (!matcher.active) return 0;
      return doc ? matcher.score(doc) : Number.POSITIVE_INFINITY;
    };
    const passesView = (tabKey: string, id: string): boolean => {
      const prefKey = tabKey === 'materials' ? 'ingredients' : tabKey;
      if (view === 'favorites') return favoriteSets[prefKey]?.has(id) ?? false;
      if (view === 'recents') return recentsByTab[prefKey]?.rank.has(id) ?? false;
      return true;
    };

    /* Creatures */
    const baseCreatures: ScoredTab<Creature> = [];
    for (const creature of data.creatures) {
      if (!passesView('creatures', creature.id)) continue;
      const score = scoreFor(docs.creatures.get(creature.id));
      if (!Number.isFinite(score)) continue;
      baseCreatures.push({ item: creature, score });
    }
    const creatureClassFacet = emptyClassCounts();
    const creatureNew = baseCreatures.filter((entry) => (
      (!creatureNewOnly || entry.item.isNew2_0) && entry.item.isNew2_0 && matchesClass(entry.item.klass, creatureClass)
    )).length;
    const creatures: ScoredTab<Creature> = [];
    for (const entry of baseCreatures) {
      if (creatureNewOnly && !entry.item.isNew2_0) continue;
      bumpClass(creatureClassFacet, entry.item.klass);
      if (!matchesClass(entry.item.klass, creatureClass)) continue;
      creatures.push(entry);
    }

    /* Traits */
    const baseTraits: ScoredTab<Trait> = [];
    for (const trait of data.traits) {
      if (!passesView('traits', trait.id)) continue;
      const score = scoreFor(docs.traits.get(trait.id));
      if (!Number.isFinite(score)) continue;
      baseTraits.push({ item: trait, score });
    }
    const traitClassFacet = emptyClassCounts();
    let traitNoStackFacet = 0;
    let traitArtifact = 0;
    const traits: ScoredTab<Trait> = [];
    for (const entry of baseTraits) {
      const trait = entry.item;
      const classOk = matchesClass(trait.class, traitClass);
      const artifactOk = !traitArtifactOnly || hasArtifactSlot(trait.slots);
      // Facets apply every other active filter except the one they count.
      if ((!traitNoStack || trait.doesNotStack) && artifactOk) bumpClass(traitClassFacet, trait.class);
      if (classOk && artifactOk && trait.doesNotStack) traitNoStackFacet += 1;
      if (classOk && (!traitNoStack || trait.doesNotStack) && hasArtifactSlot(trait.slots)) traitArtifact += 1;
      if (!classOk || (traitNoStack && !trait.doesNotStack) || (traitArtifactOnly && !hasArtifactSlot(trait.slots))) continue;
      traits.push(entry);
    }

    /* Spells */
    const baseSpells: ScoredTab<Spell> = [];
    for (const spell of data.spells) {
      if (!passesView('spells', spell.id)) continue;
      const score = scoreFor(docs.spells.get(spell.id));
      if (!Number.isFinite(score)) continue;
      baseSpells.push({ item: spell, score });
    }
    const spellClassFacet = emptyClassCounts();
    let spellNew = 0;
    const spells: ScoredTab<Spell> = [];
    const spellFacetBaseFacts: SpellFacts[] = [];
    for (const entry of baseSpells) {
      const spell = entry.item;
      const classOk = matchesClass(spell.klass, spellClass);
      if (!spellNewOnly || spell.isNew2_0) bumpClass(spellClassFacet, spell.klass);
      if (classOk && spell.isNew2_0) spellNew += 1;
      if (spellNewOnly && !spell.isNew2_0) continue;
      if (!classOk) continue;
      const spellFact = spellFacts(spell);
      spellFacetBaseFacts.push(spellFact);
      if (!spellMatchesFacetSelection(spellFact, spellFacets)) continue;
      spells.push(entry);
    }
    const spellFacetCounts = spellFacetCountsForFacts(spellFacetBaseFacts, spellFacets);

    /* Artifact properties (Artifacts tab) */
    const baseArtifacts: ScoredTab<ArtifactMod> = [];
    for (const mod of data.artifactMods) {
      if (!passesView('artifacts', mod.id)) continue;
      const score = scoreFor(docs.artifacts.get(mod.id));
      if (!Number.isFinite(score)) continue;
      baseArtifacts.push({ item: mod, score });
    }
    const artifactFacet: Record<MaterialCat, number> = { all: baseArtifacts.length, stat: 0, trick: 0, slot: 0 };
    const artifacts: ScoredTab<ArtifactMod> = [];
    for (const entry of baseArtifacts) {
      const group = artifactModGroup(entry.item);
      artifactFacet[group] += 1;
      if (materialCat !== 'all' && group !== materialCat) continue;
      artifacts.push(entry);
    }

    /* Trait materials (Materials tab) */
    const baseMaterials: ScoredTab<Material> = [];
    for (const material of data.materials) {
      if (!passesView('materials', material.id)) continue;
      const score = scoreFor(docs.materials.get(material.id));
      if (!Number.isFinite(score)) continue;
      baseMaterials.push({ item: material, score });
    }
    const materialSourceFacet: Record<MaterialSourceFilter, number> = {
      all: 0, game: 0, wiki: 0, both: 0, unknown: 0,
    };
    const materialAcquisitionFacet: Record<MaterialAcquisitionFilter, number> = {
      all: 0, mission: 0, godShop: 0, mastery: 0, treasure: 0, nether: 0, boss: 0, unknown: 0,
    };
    const materials: ScoredTab<Material> = [];
    for (const entry of baseMaterials) {
      const material = entry.item;
      const tone = materialSourceTone(material);
      const acquisition = materialAcquisitionBucket(material);
      const sourceOk = materialSource === 'all' || materialSource === tone;
      const acquisitionOk = materialAcquisition === 'all' || materialAcquisition === acquisition;
      if (acquisitionOk) {
        materialSourceFacet.all += 1;
        materialSourceFacet[tone] += 1;
      }
      if (sourceOk) {
        materialAcquisitionFacet.all += 1;
        materialAcquisitionFacet[acquisition] += 1;
      }
      if (!sourceOk || !acquisitionOk) continue;
      materials.push(entry);
    }

    /* Scenarios */
    const baseScenarios: ScoredTab<ScenarioDef> = [];
    for (const scenario of data.scenarios.scenarios) {
      if (!passesView('scenarios', scenario.id)) continue;
      const score = scoreFor(docs.scenarios.get(scenario.id));
      if (!Number.isFinite(score)) continue;
      baseScenarios.push({ item: scenario, score });
    }
    const scenarioCategoryFacet: Record<ScenarioCategoryFilter, number> = {
      all: 0, realm: 0, story: 0, nether: 0, gate: 0, master: 0, falsegod: 0,
    };
    const scenarioPolicyFacet: Record<ScenarioPolicyFilter, number> = {
      all: 0, 'data-backed': 0, proxy: 0, 'profile-only': 0, mixed: 0,
    };
    const scenarios: ScoredTab<ScenarioDef> = [];
    for (const entry of baseScenarios) {
      const scenario = entry.item;
      const categoryOk = scenarioCategory === 'all' || scenarioCategory === scenario.category;
      const policyOk = scenarioPolicy === 'all' || scenarioPolicy === scenario.statsPolicy;
      if (policyOk) {
        scenarioCategoryFacet.all += 1;
        scenarioCategoryFacet[scenario.category] += 1;
      }
      if (categoryOk) {
        scenarioPolicyFacet.all += 1;
        scenarioPolicyFacet[scenario.statsPolicy] += 1;
      }
      if (!categoryOk || !policyOk) continue;
      scenarios.push(entry);
    }

    /* Gem properties */
    const gems: ScoredTab<GemProp> = [];
    for (const gem of data.gemProps) {
      if (!passesView('gems', gem.id)) continue;
      const score = scoreFor(docs.gems.get(gem.id));
      if (!Number.isFinite(score)) continue;
      gems.push({ item: gem, score });
    }

    /* Relics */
    const relics: ScoredTab<Relic> = [];
    for (const relic of data.relics) {
      if (!passesView('relics', relic.id)) continue;
      const score = scoreFor(docs.relics.get(relic.id));
      if (!Number.isFinite(score)) continue;
      relics.push({ item: relic, score });
    }

    /* Specializations */
    const baseSpecs: ScoredTab<Spec> = [];
    for (const spec of data.specs) {
      if (!passesView('specs', spec.id)) continue;
      const score = scoreFor(docs.specs.get(spec.id));
      if (!Number.isFinite(score)) continue;
      baseSpecs.push({ item: spec, score });
    }
    const specFacet: Record<SpecFilter, number> = { all: baseSpecs.length, new: 0, challenge: 0, starter: 0 };
    const specs: ScoredTab<Spec> = [];
    for (const entry of baseSpecs) {
      const spec = entry.item;
      if (spec.isNew2_0) specFacet.new += 1;
      if (spec.isChallenge) specFacet.challenge += 1;
      if (spec.starterAllowed) specFacet.starter += 1;
      if (specFilter === 'new' && !spec.isNew2_0) continue;
      if (specFilter === 'challenge' && !spec.isChallenge) continue;
      if (specFilter === 'starter' && !spec.starterAllowed) continue;
      specs.push(entry);
    }

    /* Perks */
    const basePerks: ScoredTab<Perk> = [];
    for (const perk of data.perks) {
      if (!passesView('perks', perk.id)) continue;
      const score = scoreFor(docs.perks.get(perk.id));
      if (!Number.isFinite(score)) continue;
      basePerks.push({ item: perk, score });
    }
    const perkSpecCounts: Record<string, number> = {};
    let perkAnoint = 0;
    const perks: ScoredTab<Perk> = [];
    for (const entry of basePerks) {
      const perk = entry.item;
      if (!perkAnointOnly || perk.anointmentEligible) {
        perkSpecCounts[perk.specName] = (perkSpecCounts[perk.specName] ?? 0) + 1;
      }
      const specOk = effectivePerkSpec === DEFAULT_PERK_SPEC || perk.specName === effectivePerkSpec;
      if (specOk && perk.anointmentEligible) perkAnoint += 1;
      if (!specOk) continue;
      if (perkAnointOnly && !perk.anointmentEligible) continue;
      perks.push(entry);
    }

    /* Card sets */
    const cards: ScoredTab<CardSet> = [];
    for (const set of data.cards) {
      if (!passesView('cards', set.id)) continue;
      const score = scoreFor(docs.cards.get(set.id));
      if (!Number.isFinite(score)) continue;
      cards.push({ item: set, score });
    }

    return {
      creatures,
      traits,
      spells,
      artifacts,
      materials,
      gems,
      relics,
      specs,
      perks,
      cards,
      scenarios,
      reference: filterReference(data.reference, tokens),
      facets: {
        creatureClass: creatureClassFacet,
        creatureNew,
        traitClass: traitClassFacet,
        traitNoStack: traitNoStackFacet,
        traitArtifact,
        spellClass: spellClassFacet,
        spellNew,
        spellFacets: spellFacetCounts,
        artifact: artifactFacet,
        materialSource: materialSourceFacet,
        materialAcquisition: materialAcquisitionFacet,
        scenarioCategory: scenarioCategoryFacet,
        scenarioPolicy: scenarioPolicyFacet,
        spec: specFacet,
        perkSpecCounts,
        perkAnoint,
      },
    };
  }, [
    data, docs, matcher, tokens, view, favoriteSets, recentsByTab,
    creatureClass, creatureNewOnly, traitClass, traitNoStack, traitArtifactOnly,
    spellClass, spellNewOnly, spellFacetsKey, materialCat,
    materialSource, materialAcquisition, scenarioCategory, scenarioPolicy,
    specFilter, effectivePerkSpec, perkAnointOnly,
  ]);

  const tabCounts: Record<CodexTab, number> = useMemo(() => ({
    creatures: tabData.creatures.length,
    traits: tabData.traits.length,
    spells: tabData.spells.length,
    artifacts: tabData.artifacts.length,
    gems: tabData.gems.length,
    relics: tabData.relics.length,
    specs: tabData.specs.length,
    perks: tabData.perks.length,
    cards: tabData.cards.length,
    materials: tabData.materials.length,
    scenarios: tabData.scenarios.length,
    reference: referenceMatchTotal(tabData.reference),
    data: indexedTotal,
  }), [tabData, indexedTotal]);

  /* ---------------- animated tab glider ---------------- */

  const [tabGlider, setTabGlider] = useState({ x: 0, w: 0, ready: false });

  useEffect(() => {
    const strip = tabsRef.current;
    if (!strip) return undefined;
    const measure = () => {
      const active = tabRefs.current[TAB_ORDER.indexOf(tab)];
      if (!active) return;
      const stripRect = strip.getBoundingClientRect();
      const btnRect = active.getBoundingClientRect();
      if (btnRect.width === 0 && btnRect.height === 0) return;
      const next = {
        x: btnRect.left - stripRect.left - strip.clientLeft + strip.scrollLeft,
        w: btnRect.width,
        ready: true,
      };
      setTabGlider((prev) => (
        prev.ready && Math.abs(prev.x - next.x) < 0.5 && Math.abs(prev.w - next.w) < 0.5 ? prev : next
      ));
    };
    measure();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    observer?.observe(strip);
    const active = tabRefs.current[TAB_ORDER.indexOf(tab)];
    if (active) observer?.observe(active);
    strip.addEventListener('scroll', measure, { passive: true });
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      strip.removeEventListener('scroll', measure);
      window.removeEventListener('resize', measure);
    };
  }, [tab, tabCounts]);

  /* ---------------- trait preview lookups ---------------- */

  const traitForCreature = useCallback((creature: Creature): Trait | undefined => {
    const byId = creature.traitId ? index.traitById.get(creature.traitId) : undefined;
    if (byId) return byId;
    return creature.traitName ? data.traits.find((trait) => trait.name === creature.traitName) : undefined;
  }, [data.traits, index]);

  const ownerCreatureByName = useCallback((name: string) => {
    const creature = index.creatureByName.get(name.trim().toLowerCase().replace(/\s+/g, ' '));
    return creature ? { id: creature.id, name: creature.name } : undefined;
  }, [index]);

  /* ---------------- ordering, statless group, pagination ---------------- */

  const isReference = tab === 'reference';
  const isData = tab === 'data';
  const includeStatless = searching || view === 'recents' || statlessOpen;

  const orderedRaw = useMemo(
    () => orderedItemsForTab(tab, tabData, sort, searching, view, recentsByTab, spellSort, scenarioSort),
    [tab, tabData, sort, searching, view, recentsByTab, spellSort, scenarioSort],
  );

  const statlessCount = useMemo(() => {
    if (tab !== 'creatures') return 0;
    return (orderedRaw as Creature[]).filter((creature) => !creatureHasStats(creature)).length;
  }, [tab, orderedRaw]);

  const activeItemsView = useMemo(() => {
    if (tab === 'creatures' && !includeStatless) {
      return (orderedRaw as Creature[]).filter(creatureHasStats) as unknown[];
    }
    return orderedRaw;
  }, [tab, orderedRaw, includeStatless]);

  const totalCount = activeItemsView.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const safePage = clampPage(rawPage, totalPages);
  const pageStart = (safePage - 1) * PAGE_SIZE;
  const pageItems = useMemo(
    () => activeItemsView.slice(pageStart, pageStart + PAGE_SIZE),
    [activeItemsView, pageStart],
  );

  /* Keep the URL page valid when data/filters shrink the list or a link has page=999. */
  useEffect(() => {
    if (rawPage !== safePage) patchState({ page: safePage });
  }, [rawPage, safePage, patchState]);

  const statlessHidden = tab === 'creatures' && !includeStatless ? statlessCount : 0;

  const showStatlessGroup = useCallback(() => {
    const stattedCount = (orderedRaw as Creature[]).filter(creatureHasStats).length;
    setStatlessOpen(true);
    const targetPage = Math.floor(stattedCount / PAGE_SIZE) + 1;
    if (targetPage !== safePage) patchState({ page: targetPage });
  }, [orderedRaw, safePage, patchState]);

  /* ---------------- group rows ---------------- */

  const creatureRows = useMemo<ResultRow<Creature>[]>(() => {
    if (tab !== 'creatures') return [];
    const items = pageItems as Creature[];
    const rows: ResultRow<Creature>[] = [];
    const canToggle = !searching && view !== 'recents';
    let statlessHeaderAdded = false;
    if (sort === 'family' && !searching && view !== 'recents') {
      const familyCounts = new Map<string, number>();
      for (const creature of orderedRaw as Creature[]) {
        if (!creatureHasStats(creature)) continue;
        const fam = creature.family || 'Family not documented';
        familyCounts.set(fam, (familyCounts.get(fam) ?? 0) + 1);
      }
      let previousFamily: string | null = null;
      for (let i = 0; i < items.length; i += 1) {
        const creature = items[i];
        const globalIndex = pageStart + i;
        if (!creatureHasStats(creature)) {
          if (!statlessHeaderAdded && includeStatless) {
            rows.push({
              type: 'statless',
              key: `statless-head-${safePage}`,
              label: 'No documented stats',
              count: statlessCount,
              note: 'Listed after creatures with documented stats',
              onToggle: canToggle ? () => setStatlessOpen(false) : undefined,
              toggleLabel: 'Hide no-stats',
            });
            statlessHeaderAdded = true;
          }
          rows.push({ type: 'item', key: creature.id, item: creature });
          continue;
        }
        const fam = creature.family || 'Family not documented';
        if (fam !== previousFamily) {
          rows.push({
            type: 'group',
            key: `family-${fam}-${globalIndex}`,
            label: `${fam} family`,
            meta: `${formatNumber(familyCounts.get(fam) ?? 0)} ${(familyCounts.get(fam) ?? 0) === 1 ? 'creature' : 'creatures'}`,
          });
          previousFamily = fam;
        }
        rows.push({ type: 'item', key: creature.id, item: creature });
      }
      return rows;
    }
    if (items.length === 0) return rows;
    for (let i = 0; i < items.length; i += 1) {
      const creature = items[i];
      const statless = !creatureHasStats(creature);
      if (statless && !statlessHeaderAdded && includeStatless) {
        rows.push({
          type: 'statless',
          key: `statless-head-${safePage}`,
          label: 'No documented stats',
          count: statlessCount,
          note: 'Listed after creatures with documented stats',
          onToggle: canToggle ? () => setStatlessOpen(false) : undefined,
          toggleLabel: 'Hide no-stats',
        });
        statlessHeaderAdded = true;
      }
      rows.push({ type: 'item', key: creature.id, item: creature });
    }
    return rows;
  }, [tab, pageItems, pageStart, safePage, sort, searching, view, orderedRaw, includeStatless, statlessCount]);

  const traitRows = useMemo<ResultRow<Trait>[]>(() => {
    if (tab !== 'traits') return [];
    const items = pageItems as Trait[];
    if (searching || view === 'recents') {
      return items.map((item) => ({ type: 'item', key: item.id, item }));
    }
    const counts = new Map<string, number>();
    for (const trait of orderedRaw as Trait[]) {
      const fam = trait.family || 'Family not documented';
      counts.set(fam, (counts.get(fam) ?? 0) + 1);
    }
    const rows: ResultRow<Trait>[] = [];
    let previousFamily: string | null = null;
    for (let i = 0; i < items.length; i += 1) {
      const trait = items[i];
      const fam = trait.family || 'Family not documented';
      if (fam !== previousFamily) {
        rows.push({
          type: 'group',
          key: `trait-family-${fam}-${pageStart + i}`,
          label: `${fam} family`,
          meta: `${formatNumber(counts.get(fam) ?? 0)} ${(counts.get(fam) ?? 0) === 1 ? 'trait' : 'traits'}`,
        });
        previousFamily = fam;
      }
      rows.push({ type: 'item', key: trait.id, item: trait });
    }
    return rows;
  }, [tab, pageItems, pageStart, searching, view, orderedRaw]);

  /* ---------------- A–Z name rail (creatures, name sort) ---------------- */

  const azLetters = useMemo(() => {
    if (tab !== 'creatures' || sort !== 'name' || searching || view === 'recents') return [];
    const present = new Set((activeItemsView as Creature[]).map((creature) => firstLetter(creature.name)));
    return [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ#'.split('')].filter((letter) => present.has(letter));
  }, [tab, sort, searching, view, activeItemsView]);

  const scrollToLetterRow = useCallback((letter: string) => {
    const el = document.querySelector<HTMLElement>(`.codex-creature-list .codex-creature-row[data-letter="${letter}"]`);
    if (!el) return false;
    const headerH = document.querySelector<HTMLElement>('.topbar')?.getBoundingClientRect().height ?? 40;
    const barH = indexbarRef.current?.getBoundingClientRect().height ?? 64;
    const top = el.getBoundingClientRect().top + window.scrollY - headerH - barH - 12;
    window.scrollTo({ top: Math.max(0, top), behavior: 'instant' });
    return true;
  }, []);

  const jumpToLetter = (letter: string) => {
    const list = activeItemsView as Creature[];
    const index = list.findIndex((creature) => firstLetter(creature.name) === letter);
    if (index < 0) return;
    const targetPage = Math.floor(index / PAGE_SIZE) + 1;
    if (targetPage === safePage) {
      window.requestAnimationFrame(() => scrollToLetterRow(letter));
    } else {
      pendingScrollRef.current = letter;
      patchState({ page: targetPage });
    }
  };

  /* ---------------- scroll reset on query/filter/sort/page change ---------------- */

  const navKey = [
    tab, query, creatureClass, creatureNewOnly ? '1' : '0', traitClass, traitNoStack ? '1' : '0',
    traitArtifactOnly ? '1' : '0', spellClass, spellNewOnly ? '1' : '0', spellSort,
    JSON.stringify(spellFacets), materialCat, materialSource, materialAcquisition,
    scenarioCategory, scenarioPolicy, scenarioSort, dataView, specFilter,
    effectivePerkSpec, perkAnointOnly ? '1' : '0', sort, view, safePage,
  ].join('\u0000');

  useEffect(() => {
    const previous = prevNavKeyRef.current;
    prevNavKeyRef.current = navKey;
    if (previous === null || previous === navKey) return;
    const pending = pendingScrollRef.current;
    if (pending) {
      pendingScrollRef.current = null;
      window.requestAnimationFrame(() => {
        if (!scrollToLetterRow(pending)) window.scrollTo({ top: 0, behavior: 'instant' });
      });
      return;
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [navKey, scrollToLetterRow]);

  /* ---------------- detail sibling navigation ---------------- */

  const detailOrderedIds = useMemo<string[] | null>(() => {
    if (!detail) return null;
    const detailCodexTab = codexTabForDetailTab(detail.tab);
    let list: unknown[];
    if (detailCodexTab === tab) {
      list = activeItemsView;
    } else {
      list = orderedItemsForTab(detailCodexTab, tabData, sort, searching, view, recentsByTab, spellSort, scenarioSort);
      if (detailCodexTab === 'creatures' && !(searching || view === 'recents' || statlessOpen)) {
        list = (list as Creature[]).filter(creatureHasStats);
      }
    }
    return (list as Array<{ id: string }>).map((item) => item.id);
  }, [detail, tab, activeItemsView, tabData, sort, searching, view, recentsByTab, spellSort, scenarioSort, statlessOpen]);

  const detailIndex = detail && detailOrderedIds ? detailOrderedIds.indexOf(detail.id) : -1;
  const canPrev = detailIndex > 0;
  const canNext = detailIndex >= 0 && !!detailOrderedIds && detailIndex < detailOrderedIds.length - 1;
  const positionLabel = detail && detailIndex >= 0 && detailOrderedIds
    ? `${formatNumber(detailIndex + 1)} / ${formatNumber(detailOrderedIds.length)}`
    : null;

  const goSibling = useCallback((delta: number) => {
    if (!detail || !detailOrderedIds || detailIndex < 0) return;
    const nextId = detailOrderedIds[detailIndex + delta];
    if (!nextId) return;
    setHistory([]);
    replaceDetail({ tab: detail.tab, id: nextId });
  }, [detail, detailOrderedIds, detailIndex, replaceDetail]);

  /* ---------------- keyboard shortcuts ---------------- */

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const typing = !!target && (
        target.tagName === 'INPUT' || target.tagName === 'TEXTAREA'
        || target.tagName === 'SELECT' || target.isContentEditable
      );
      if (event.key === '/' && !detail && !typing) {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      }
      if (detail && !typing) {
        if (event.key === '[' && canPrev) {
          event.preventDefault();
          goSibling(-1);
        } else if (event.key === ']' && canNext) {
          event.preventDefault();
          goSibling(1);
        }
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [detail, canPrev, canNext, goSibling]);

  /* ---------------- tab keyboard navigation ---------------- */

  const handleTabKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const currentIndex = TAB_ORDER.indexOf(tab);
    let nextIndex = -1;
    switch (event.key) {
      case 'ArrowRight': nextIndex = (currentIndex + 1) % TAB_ORDER.length; break;
      case 'ArrowLeft': nextIndex = (currentIndex - 1 + TAB_ORDER.length) % TAB_ORDER.length; break;
      case 'Home': nextIndex = 0; break;
      case 'End': nextIndex = TAB_ORDER.length - 1; break;
      default: return;
    }
    event.preventDefault();
    const nextTab = TAB_ORDER[nextIndex];
    if (nextTab !== tab) selectTab(nextTab);
    const el = tabRefs.current[nextIndex];
    el?.focus();
    el?.scrollIntoView({ block: 'nearest', inline: 'center' });
  };

  /* ---------------- shelf filter rendering ---------------- */

  const chipClass = (active: boolean) => `chip codex-chip${active ? ' is-active' : ''}`;

  const renderClassChips = (
    tabKey: CodexTab,
    counts: Record<ClassFilter, number>,
    value: ClassFilter,
    onChange: (next: ClassFilter) => void,
    label: string,
  ) => (
    <div className="codex-chipgroup" role="group" aria-label={label}>
      {visibleClassFilters(counts, value, tabKey).map((filter) => (
        <button
          key={filter}
          type="button"
          className={chipClass(value === filter)}
          aria-pressed={value === filter}
          title={filter === 'Other'
            ? (tabKey === 'traits' ? 'Traits usable by any class' : 'Entries without one of the five classes')
            : undefined}
          onClick={() => onChange(filter)}
        >
          {CLASS_ICON_FILTERS.has(filter) && (
            <GameIcon kind="class" id={filter} size={13} label={filter} />
          )}
          {classFilterLabel(tabKey, filter)}
          <span className="chip-count">{formatNumber(counts[filter])}</span>
        </button>
      ))}
    </div>
  );

  const hasMoreFilters = tab === 'traits' || tab === 'specs' || tab === 'perks' || tab === 'spells';
  const moreActiveCount = (tab === 'traits' && traitArtifactOnly ? 1 : 0)
    + (tab === 'specs' && specFilter === 'starter' ? 1 : 0)
    + (tab === 'perks' && perkAnointOnly ? 1 : 0)
    + (tab === 'spells' ? countSpellFacetSelection(spellFacets) : 0);

  const renderMorePanel = (): ReactNode => {
    if (!hasMoreFilters) return null;
    return (
      <div id="codex-more-panel" className="codex-more-panel" role="group" aria-label="Additional filters">
        {tab === 'traits' && (
          <button
            type="button"
            className={chipClass(traitArtifactOnly)}
            aria-pressed={traitArtifactOnly}
            onClick={() => setFilter({ traitArtifactOnly: !traitArtifactOnly })}
          >
            {traitArtifactOnly && <Check size={12} aria-hidden="true" />}
            Can be Artifact trait
            <span className="chip-count">{formatNumber(tabData.facets.traitArtifact)}</span>
          </button>
        )}
        {tab === 'specs' && (
          <button
            type="button"
            className={chipClass(specFilter === 'starter')}
            aria-pressed={specFilter === 'starter'}
            onClick={() => setFilter({ specFilter: specFilter === 'starter' ? 'all' : 'starter' })}
          >
            {specFilter === 'starter' && <Check size={12} aria-hidden="true" />}
            Starter-eligible
            <span className="chip-count">{formatNumber(tabData.facets.spec.starter)}</span>
          </button>
        )}
        {tab === 'perks' && (
          <button
            type="button"
            className={chipClass(perkAnointOnly)}
            aria-pressed={perkAnointOnly}
            onClick={() => setFilter({ perkAnointOnly: !perkAnointOnly })}
          >
            {perkAnointOnly && <Check size={12} aria-hidden="true" />}
            Anointment-eligible only
            <span className="chip-count">{formatNumber(tabData.facets.perkAnoint)}</span>
          </button>
        )}
        {tab === 'spells' && (
          <SpellFacetChips
            selection={spellFacets}
            onSelectionChange={(next) => setFilter({ spellFacets: next })}
            counts={tabData.facets.spellFacets}
          />
        )}
      </div>
    );
  };

  const renderFilters = (): ReactNode => {
    const facets = tabData.facets;
    switch (tab) {
      case 'creatures':
        return (
          <>
            {renderClassChips('creatures', facets.creatureClass, creatureClass, (next) => setFilter({ creatureClass: next }), 'Filter creatures by class')}
            <button
              type="button"
              className={chipClass(creatureNewOnly)}
              aria-pressed={creatureNewOnly}
              onClick={() => setFilter({ creatureNewOnly: !creatureNewOnly })}
            >
              {creatureNewOnly && <Check size={12} aria-hidden="true" />}
              New in 2.0
              <span className="chip-count">{formatNumber(facets.creatureNew)}</span>
            </button>
            <label className="codex-select-wrap">
              <span className="codex-select-label">Sort</span>
              <select
                className="select codex-select"
                value={sort}
                aria-label="Sort creatures"
                onChange={(event) => setFilter({ sort: event.target.value as CreatureSort })}
              >
                {CREATURE_SORTS.map((option) => (
                  <option key={option} value={option}>{CREATURE_SORT_LABELS[option]}</option>
                ))}
              </select>
            </label>
          </>
        );

      case 'traits':
        return (
          <>
            {renderClassChips('traits', facets.traitClass, traitClass, (next) => setFilter({ traitClass: next }), 'Filter traits by class')}
            <button
              type="button"
              className={chipClass(traitNoStack)}
              aria-pressed={traitNoStack}
              onClick={() => setFilter({ traitNoStack: !traitNoStack })}
            >
              {traitNoStack && <Check size={12} aria-hidden="true" />}
              No-stack
              <span className="chip-count">{formatNumber(facets.traitNoStack)}</span>
            </button>
          </>
        );

      case 'spells':
        return (
          <>
            {renderClassChips('spells', facets.spellClass, spellClass, (next) => setFilter({ spellClass: next }), 'Filter spells by class')}
            <button
              type="button"
              className={chipClass(spellNewOnly)}
              aria-pressed={spellNewOnly}
              onClick={() => setFilter({ spellNewOnly: !spellNewOnly })}
            >
              {spellNewOnly && <Check size={12} aria-hidden="true" />}
              New in 2.0
              <span className="chip-count">{formatNumber(facets.spellNew)}</span>
            </button>
            <label className="codex-select-wrap">
              <span className="codex-select-label">Sort</span>
              <select
                className="select codex-select"
                value={spellSort}
                aria-label="Sort spells"
                onChange={(event) => setFilter({ spellSort: event.target.value as SpellSortId })}
              >
                {CODEX_SPELL_SORT_OPTIONS.map((option) => (
                  <option key={option.id} value={option.id}>{option.label}</option>
                ))}
              </select>
            </label>
          </>
        );

      case 'artifacts':
        return (
          <>
            <div className="codex-chipgroup" role="group" aria-label="Filter artifact properties by category">
              {MATERIAL_FILTERS.map((option) => (
                <button
                  key={option.key}
                  type="button"
                  className={chipClass(materialCat === option.key)}
                  aria-pressed={materialCat === option.key}
                  onClick={() => setFilter({ materialCat: option.key })}
                >
                  {option.label}
                  <span className="chip-count">{formatNumber(facets.artifact[option.key])}</span>
                </button>
              ))}
            </div>
            <span className="codex-shelf-hint">
              Stat {formatNumber(facets.artifact.stat)} · Trick {formatNumber(facets.artifact.trick)} · Slot {formatNumber(facets.artifact.slot)}
            </span>
            <Link to="/codex?tab=data" className="codex-shelf-link">Artifact rules</Link>
          </>
        );

      case 'materials':
        return (
          <>
            <div className="codex-chipgroup" role="group" aria-label="Filter trait materials by source label">
              {MATERIAL_SOURCE_FILTERS.map((key) => {
                const count = facets.materialSource[key];
                if (key !== 'all' && count === 0 && materialSource !== key) return null;
                return (
                  <button
                    key={key}
                    type="button"
                    className={chipClass(materialSource === key)}
                    aria-pressed={materialSource === key}
                    onClick={() => setFilter({ materialSource: key })}
                  >
                    {SOURCE_FILTER_LABELS[key]}
                    <span className="chip-count">{formatNumber(count)}</span>
                  </button>
                );
              })}
            </div>
            <label className="codex-select-wrap">
              <span className="codex-select-label">Acquisition</span>
              <select
                className="select codex-select"
                value={materialAcquisition}
                aria-label="Filter trait materials by acquisition"
                onChange={(event) => setFilter({ materialAcquisition: event.target.value as MaterialAcquisitionFilter })}
              >
                {MATERIAL_ACQUISITION_FILTERS.map((key) => {
                  const count = facets.materialAcquisition[key];
                  if (key !== 'all' && count === 0 && materialAcquisition !== key) return null;
                  return (
                    <option key={key} value={key}>
                      {MATERIAL_ACQUISITION_LABELS[key]} ({formatNumber(count)})
                    </option>
                  );
                })}
              </select>
            </label>
            <span className="codex-shelf-hint">Name A–Z · {formatNumber(archiveCounts.materials)} trait materials</span>
          </>
        );

      case 'scenarios':
        return (
          <>
            <div className="codex-chipgroup" role="group" aria-label="Filter scenarios by category">
              <button
                type="button"
                className={chipClass(scenarioCategory === 'all')}
                aria-pressed={scenarioCategory === 'all'}
                onClick={() => setFilter({ scenarioCategory: 'all' })}
              >
                All
                <span className="chip-count">{formatNumber(facets.scenarioCategory.all)}</span>
              </button>
              {SCENARIO_CATEGORIES.map((category) => {
                const count = facets.scenarioCategory[category];
                const active = scenarioCategory === category;
                if (count === 0 && !active) return null;
                return (
                  <button
                    key={category}
                    type="button"
                    className={chipClass(active)}
                    aria-pressed={active}
                    title={SCENARIO_CATEGORY_LABELS[category]}
                    onClick={() => setFilter({ scenarioCategory: category as ScenarioCategoryFilter })}
                  >
                    {scenarioCategoryShortLabel(category)}
                    <span className="chip-count">{formatNumber(count)}</span>
                  </button>
                );
              })}
            </div>
            <div className="codex-chipgroup" role="group" aria-label="Filter scenarios by data backing">
              {SCENARIO_POLICY_FILTERS.map((key) => {
                const count = facets.scenarioPolicy[key];
                if (key !== 'all' && count === 0 && scenarioPolicy !== key) return null;
                return (
                  <button
                    key={key}
                    type="button"
                    className={chipClass(scenarioPolicy === key)}
                    aria-pressed={scenarioPolicy === key}
                    title={key === 'all' ? undefined : SCENARIO_POLICY_NOTES[key]}
                    onClick={() => setFilter({ scenarioPolicy: key as ScenarioPolicyFilter })}
                  >
                    {key === 'all' ? 'All backing' : SCENARIO_POLICY_LABELS[key]}
                    <span className="chip-count">{formatNumber(count)}</span>
                  </button>
                );
              })}
            </div>
            <label className="codex-select-wrap">
              <span className="codex-select-label">Sort</span>
              <select
                className="select codex-select"
                value={scenarioSort}
                aria-label="Sort scenarios"
                onChange={(event) => setFilter({ scenarioSort: event.target.value as ScenarioSort })}
              >
                {SCENARIO_SORTS.map((option) => (
                  <option key={option} value={option}>{SCENARIO_SORT_LABELS[option]}</option>
                ))}
              </select>
            </label>
          </>
        );

      case 'specs': {
        const options: ReadonlyArray<{ key: SpecFilter; label: string }> = [
          { key: 'all', label: 'All specs' },
          { key: 'new', label: 'New in 2.0' },
          { key: 'challenge', label: 'Challenge' },
        ];
        return (
          <div className="codex-chipgroup" role="group" aria-label="Filter specializations">
            {options.map((option) => (
              <button
                key={option.key}
                type="button"
                className={chipClass(specFilter === option.key)}
                aria-pressed={specFilter === option.key}
                onClick={() => setFilter({ specFilter: option.key })}
              >
                {option.label}
                <span className="chip-count">{formatNumber(facets.spec[option.key])}</span>
              </button>
            ))}
          </div>
        );
      }

      case 'perks':
        return (
          <>
            <label className="codex-select-wrap">
              <span className="codex-select-label">Specialization</span>
              <select
                className="select codex-select"
                value={effectivePerkSpec}
                aria-label="Filter perks by specialization"
                onChange={(event) => setFilter({ perkSpec: event.target.value })}
              >
                <option value={DEFAULT_PERK_SPEC}>All specs ({formatNumber(tabData.facets.perkSpecCounts ? Object.values(tabData.facets.perkSpecCounts).reduce((a, b) => a + b, 0) : 0)})</option>
                {perkSpecNames.map((name) => (
                  <option key={name} value={name}>{name} ({formatNumber(tabData.facets.perkSpecCounts[name] ?? 0)})</option>
                ))}
              </select>
            </label>
          </>
        );

      case 'gems':
        return (
          <span className="codex-shelf-hint">
            {formatNumber(archiveCounts.gems)} gem properties · jewel material and god
          </span>
        );

      case 'relics':
        return (
          <span className="codex-shelf-hint">
            {data.rules.relicRules.perkRanks.length} rank effects · ranks {data.rules.relicRules.perkRanks[0]}–{data.rules.relicRules.perkRanks[data.rules.relicRules.perkRanks.length - 1]}
          </span>
        );

      case 'cards':
        return (
          <span className="codex-shelf-hint">
            3 tiers per set
          </span>
        );

      default:
        return null;
    }
  };

  /* ---------------- result rendering ---------------- */

  const isKnownCreature = useCallback(
    (name: string) => index.creatureByName.has(name.trim().toLowerCase().replace(/\s+/g, ' ')),
    [index],
  );

  const renderResults = (): ReactNode => {
    switch (tab) {
      case 'creatures':
        return (
          <CreatureResults
            key={resultsKey}
            rows={creatureRows}
            tokens={tokens}
            favorites={favoriteSetFor('creatures')}
            onOpen={openDetail}
            traitForCreature={traitForCreature}
          />
        );
      case 'traits':
        return (
          <TraitResults
            key={resultsKey}
            rows={traitRows}
            tokens={tokens}
            favorites={favoriteSetFor('traits')}
            onOpen={openDetail}
            isKnownCreature={isKnownCreature}
            ownerCreatureByName={ownerCreatureByName}
          />
        );
      case 'spells':
        return <SpellResults key={resultsKey} items={pageItems as Spell[]} tokens={tokens} favorites={favoriteSetFor('spells')} onOpen={openDetail} />;
      case 'artifacts':
        return <ArtifactResults key={resultsKey} items={pageItems as ArtifactMod[]} tokens={tokens} favorites={favoriteSetFor('artifacts')} onOpen={openDetail} />;
      case 'gems':
        return <GemResults key={resultsKey} items={pageItems as GemProp[]} tokens={tokens} favorites={favoriteSetFor('gems')} onOpen={openDetail} />;
      case 'relics':
        return <RelicResults key={resultsKey} items={pageItems as Relic[]} tokens={tokens} favorites={favoriteSetFor('relics')} onOpen={openDetail} />;
      case 'specs':
        return <SpecResults key={resultsKey} items={pageItems as Spec[]} tokens={tokens} favorites={favoriteSetFor('specs')} onOpen={openDetail} />;
      case 'perks':
        return <PerkResults key={resultsKey} items={pageItems as Perk[]} tokens={tokens} favorites={favoriteSetFor('perks')} onOpen={openDetail} />;
      case 'cards':
        return <CardResults key={resultsKey} items={pageItems as CardSet[]} tokens={tokens} favorites={favoriteSetFor('cards')} onOpen={openDetail} />;
      case 'materials':
        return <IngredientResults key={resultsKey} items={pageItems as Material[]} tokens={tokens} favorites={favoriteSetFor('ingredients')} onOpen={openDetail} />;
      case 'scenarios':
        return <ScenarioResults key={resultsKey} items={pageItems as ScenarioDef[]} tokens={tokens} favorites={favoriteSetFor('scenarios')} onOpen={openDetail} />;
      case 'reference':
      case 'data':
        return null;
    }
  };

  const goToPage = (page: number) => {
    if (page === safePage) return;
    patchState({ page });
  };

  const renderPagination = (): ReactNode => {
    if (isReference || isData || totalCount === 0) return null;
    const noun = NOUNS[tab];
    if (totalPages <= 1) {
      return (
        <p className="codex-end">
          End of list · all {formatNumber(totalCount)} {totalCount === 1 ? noun[0] : noun[1]}
        </p>
      );
    }
    const pages = paginationRange(safePage, totalPages);
    return (
      <nav className="codex-pagination" aria-label={`${TAB_META[tab].label} pages`}>
        <button
          type="button"
          className="codex-page-btn codex-page-step"
          onClick={() => goToPage(safePage - 1)}
          disabled={safePage <= 1}
          aria-label="Previous page"
        >
          <ChevronLeft size={15} aria-hidden="true" /><span>Prev</span>
        </button>
        <div className="codex-page-numbers">
          {pages.map((page, position) => (
            page === 'gap' ? (
              <span className="codex-page-gap" key={`gap-${position}`} aria-hidden="true">…</span>
            ) : (
              <button
                key={page}
                type="button"
                className={`codex-page-btn${page === safePage ? ' is-active' : ''}`}
                aria-current={page === safePage ? 'page' : undefined}
                aria-label={`Page ${page}`}
                onClick={() => goToPage(page)}
              >
                {formatNumber(page)}
              </button>
            )
          ))}
        </div>
        <button
          type="button"
          className="codex-page-btn codex-page-step"
          onClick={() => goToPage(safePage + 1)}
          disabled={safePage >= totalPages}
          aria-label="Next page"
        >
          <span>Next</span><ChevronRight size={15} aria-hidden="true" />
        </button>
      </nav>
    );
  };

  /* ---------------- empty state ---------------- */

  const renderEmptyState = (): ReactNode => {
    const trimmed = query.trim();
    if (view === 'favorites') {
      return (
        <EmptyDiorama
          compact
          icon={<Star size={18} />}
          title="No favorites in this category yet"
          line={trimmed || activeFilterCount > 0
            ? 'No favorites match the current search and filters.'
            : 'Open an entry and choose Favorite to keep it here.'}
          slots={3}
          actions={(
            <Button variant="gold" size="sm" onClick={() => setFilter({ view: 'all' })}>
              Show all entries
            </Button>
          )}
        />
      );
    }
    if (view === 'recents') {
      return (
        <EmptyDiorama
          compact
          icon={<Star size={18} />}
          title="Nothing opened recently in this category"
          line={trimmed || activeFilterCount > 0
            ? 'No recently opened entries match the current search and filters.'
            : 'Opened entries are listed here, newest first.'}
          slots={3}
          actions={(
            <Button variant="gold" size="sm" onClick={() => setFilter({ view: 'all' })}>
              Show all entries
            </Button>
          )}
        />
      );
    }
    const noun = tab === 'reference' || tab === 'data' ? ['entry', 'entries'] as const : NOUNS[tab];
    return (
      <EmptyDiorama
        compact
        icon={<SearchX size={19} />}
        title="Nothing in the archive matches"
        line={trimmed
          ? `No ${noun[1]} match “${trimmed}” with the current filters. Try a shorter phrase or another tab.`
          : `No ${noun[1]} match the current filters. Clear them to see the full archive again.`}
        slots={3}
        actions={(
          <Button variant="gold" size="sm" onClick={clearSearchAndFilters}>
            <RotateCcw size={14} aria-hidden="true" /> Clear search &amp; filters
          </Button>
        )}
      />
    );
  };

  /* ---------------- derived render values ---------------- */

  const meta = TAB_META[tab];
  const activeFilterCount = [
    tab === 'creatures' && creatureClass !== 'All',
    tab === 'creatures' && creatureNewOnly,
    tab === 'traits' && traitClass !== 'All',
    tab === 'traits' && traitNoStack,
    tab === 'traits' && traitArtifactOnly,
    tab === 'spells' && spellClass !== 'All',
    tab === 'spells' && spellNewOnly,
    tab === 'artifacts' && materialCat !== 'all',
    tab === 'materials' && materialSource !== 'all',
    tab === 'materials' && materialAcquisition !== 'all',
    tab === 'scenarios' && scenarioCategory !== 'all',
    tab === 'scenarios' && scenarioPolicy !== 'all',
    tab === 'specs' && specFilter !== 'all',
    tab === 'perks' && effectivePerkSpec !== DEFAULT_PERK_SPEC,
    tab === 'perks' && perkAnointOnly,
  ].filter(Boolean).length + (tab === 'spells' ? countSpellFacetSelection(spellFacets) : 0);

  const referenceMatched = referenceMatchTotal(tabData.reference);
  const searchCount = isReference ? referenceMatched : totalCount;
  const searchCountWord = isReference ? 'rows' : (searchCount === 1 ? 'result' : 'results');
  const archiveTotal = archiveCounts[tab];
  const noun = isReference || isData ? ['entry', 'entries'] as const : NOUNS[tab];
  const prefKey = detailTabForCodexTab(tab);
  const favoriteCount = tab === 'reference' || tab === 'data' ? 0 : favoriteCounts[tab];
  const recentCount = prefKey ? (recentsByTab[prefKey]?.ids.length ?? 0) : 0;
  const showAzRail = tab === 'creatures' && sort === 'name' && !searching && view !== 'recents' && azLetters.length > 1;
  const compactFamily = tab === 'creatures' && sort === 'family' && !searching && view !== 'recents';
  const resultsKey = isReference || isData ? tab : [
    tab, safePage, sort, spellSort, view, creatureClass, creatureNewOnly ? '1' : '0',
    traitClass, traitNoStack ? '1' : '0', traitArtifactOnly ? '1' : '0',
    spellClass, spellNewOnly ? '1' : '0', JSON.stringify(spellFacets),
    materialCat, materialSource, materialAcquisition, scenarioCategory, scenarioPolicy, scenarioSort,
    specFilter, effectivePerkSpec, perkAnointOnly ? '1' : '0',
  ].join('|');

  return (
    <div
      ref={rootRef}
      /* One fixed compact density across the Codex; no density toggle. */
      className="codex-page codex-root is-compact"
      data-compact-family={compactFamily ? 'true' : undefined}
    >
      <div className={`codex-indexbar${isData ? ' is-data' : ''}`} ref={indexbarRef}>
        <div className="page-wrap codex-indexbar-inner">
          {isData ? (
            <div className="codex-searchrow codex-searchrow-title">
              <h1 className="codex-title">Codex</h1>
            </div>
          ) : (
            <div className="codex-searchrow">
              <h1 className="codex-title">Codex</h1>
              <div className="search-field codex-search-field">
                <Search size={18} className="codex-search-icon" aria-hidden="true" />
                <input
                  ref={searchRef}
                  id="codex-search"
                  type="search"
                  value={query}
                  onChange={(event) => patchState({ query: event.target.value }, { resetPage: true })}
                  placeholder={meta.placeholder}
                  aria-label={`Search ${meta.label}`}
                  autoComplete="off"
                  spellCheck={false}
                  enterKeyHint="search"
                />
                {query.length > 0 ? (
                  <button
                    type="button"
                    className="search-clear codex-search-clear"
                    onClick={clearQuery}
                    aria-label="Clear search"
                  >
                    <X size={13} aria-hidden="true" />
                  </button>
                ) : (
                  <Kbd className="codex-search-kbd">/</Kbd>
                )}
                <span className="codex-search-count" aria-live="polite">
                  <b>{formatNumber(searchCount)}</b>
                  <span className="codex-search-count-word"> {searchCountWord}</span>
                </span>
              </div>
            </div>
          )}

          <div ref={tabsRef} className="codex-tabs" role="tablist" aria-label="Codex categories" onKeyDown={handleTabKeyDown}>
            {TAB_ORDER.map((key, tabIndex) => {
              const tabMeta = TAB_META[key];
              const TabIconForTab = tabMeta.icon;
              const active = key === tab;
              return (
                <button
                  key={key}
                  id={`codex-tab-${key}`}
                  ref={(el) => { tabRefs.current[tabIndex] = el; }}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-controls="codex-panel"
                  tabIndex={active ? 0 : -1}
                  className={`codex-tab${active ? ' is-active' : ''}`}
                  aria-label={`${tabMeta.label}, ${formatNumber(tabCounts[key])} ${key === 'data' ? 'indexed records' : searching ? 'matches' : 'entries'}`}
                  onClick={() => { if (!active) selectTab(key); }}
                >
                  <span className="codex-tab-label">
                    <TabIconForTab size={14} aria-hidden="true" />
                    {tabMeta.label}
                  </span>
                  <span className="codex-tab-count">{formatNumber(tabCounts[key])}</span>
                </button>
              );
            })}
            <span
              className="codex-tab-glider"
              aria-hidden="true"
              style={{
                transform: `translateX(${tabGlider.x}px)`,
                width: `${tabGlider.w}px`,
                opacity: tabGlider.ready ? 1 : 0,
              }}
            />
          </div>
        </div>
      </div>

      <div className="page-wrap">
        <div id="codex-panel" className="codex-panel" role="tabpanel" aria-labelledby={`codex-tab-${tab}`}>
          {!isReference && !isData && (
            <section className="codex-shelf" aria-label={`${meta.label} filters and result summary`}>
              <div className="codex-shelf-row">
                <div className="codex-viewtoggle" role="group" aria-label="Saved entry views">
                  <button
                    type="button"
                    className={chipClass(view === 'all')}
                    aria-pressed={view === 'all'}
                    onClick={() => setFilter({ view: 'all' })}
                  >
                    All
                  </button>
                  <button
                    type="button"
                    className={chipClass(view === 'favorites')}
                    aria-pressed={view === 'favorites'}
                    onClick={() => setFilter({ view: 'favorites' })}
                  >
                    <Star size={11} aria-hidden="true" /> Favorites
                    <span className="chip-count">{formatNumber(favoriteCount)}</span>
                  </button>
                  <button
                    type="button"
                    className={chipClass(view === 'recents')}
                    aria-pressed={view === 'recents'}
                    onClick={() => setFilter({ view: 'recents' })}
                  >
                    Recent
                    <span className="chip-count">{formatNumber(recentCount)}</span>
                  </button>
                </div>

                <div className="codex-shelf-filters">
                  {renderFilters()}
                  {hasMoreFilters && (
                    <button
                      type="button"
                      className={chipClass(moreOpen || moreActiveCount > 0)}
                      aria-expanded={moreOpen}
                      aria-controls="codex-more-panel"
                      onClick={() => setMoreOpen((value) => !value)}
                    >
                      <SlidersHorizontal size={12} aria-hidden="true" />
                      More filters
                      {moreActiveCount > 0 && <span className="chip-count">{moreActiveCount}</span>}
                      <ChevronDown size={12} aria-hidden="true" className={moreOpen ? 'is-open' : undefined} />
                    </button>
                  )}
                  {activeFilterCount > 0 && (
                    <button
                      type="button"
                      className="chip codex-chip codex-chip-reset"
                      onClick={resetFilters}
                      aria-label={`Reset ${activeFilterCount} active ${activeFilterCount === 1 ? 'filter' : 'filters'}`}
                    >
                      <RotateCcw size={11} aria-hidden="true" />
                      Reset filters
                      <span className="chip-count">{activeFilterCount}</span>
                    </button>
                  )}
                </div>

                <div className="codex-shelf-summary">
                  {totalCount === 0 ? (
                    <>No {noun[1]} match</>
                  ) : totalCount === 1 ? (
                    <>Showing <b>1</b> {noun[0]}</>
                  ) : (
                    <>
                      Showing <b>{formatNumber(pageStart + 1)}–{formatNumber(pageStart + pageItems.length)}</b>
                      {' '}of <b>{formatNumber(totalCount)}</b> {noun[1]}
                    </>
                  )}
                  {totalCount !== archiveTotal && <span> · {formatNumber(archiveTotal)} in archive</span>}
                  {totalPages > 1 && <span> · Page {safePage} of {totalPages}</span>}
                  {statlessHidden > 0 && (
                    <span className="codex-shelf-hidden">
                      {' '}· {formatNumber(statlessHidden)} no-stats hidden{' '}
                      <button type="button" className="codex-inline-link" onClick={showStatlessGroup}>
                        Show no-stats
                      </button>
                    </span>
                  )}
                </div>
              </div>

              {moreOpen && hasMoreFilters && renderMorePanel()}
            </section>
          )}

          <div className={`codex-stage${isData ? ' codex-stage-data' : ''}`}>
            {isData ? (
              <CodexDataTab
                data={data}
                dataView={dataView}
                onDataViewChange={(nextView: DataView) => patchState({ dataView: nextView })}
              />
            ) : isReference ? (
              <CodexReference
                data={data}
                filtered={tabData.reference}
                query={query}
                onClearSearch={clearQuery}
              />
            ) : totalCount === 0 ? (
              renderEmptyState()
            ) : (
              <>
                {showAzRail && (
                  <nav className="codex-azrail" aria-label="Jump to creatures by name">
                    {azLetters.map((letter) => (
                      <button
                        key={letter}
                        type="button"
                        className="codex-azrail-btn"
                        onClick={() => jumpToLetter(letter)}
                        aria-label={`Jump to creatures starting with ${letter}`}
                      >
                        {letter}
                      </button>
                    ))}
                  </nav>
                )}
                {renderResults()}
                {renderPagination()}
              </>
            )}
          </div>
        </div>
      </div>

      <CodexDetail
        detail={detail}
        historyLength={history.length}
        favorited={!!detail && isFavorite(detail.tab, detail.id)}
        canPrev={canPrev}
        canNext={canNext}
        positionLabel={positionLabel}
        onClose={closeDetail}
        onBack={backDetail}
        onPrev={() => goSibling(-1)}
        onNext={() => goSibling(1)}
        onFollow={followDetail}
        onToggleFavorite={(ref) => toggleFavorite(ref.tab, ref.id)}
      />
    </div>
  );
}

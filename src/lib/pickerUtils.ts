import type { AppData, DataIndexes, GemPlan, GemProp, PickerItem } from './types';
import type { IconKind } from './gameIcons';
import { rankSearch, tokenizeQuery } from './searchText';

// ---------------------------------------------------------------------------
// Picker config / helper types (shared by Picker.tsx and feature configs)
// ---------------------------------------------------------------------------

/** Optional row metadata used for sorting, pinned recommendations and inline reasons. */
export interface PickerItemExtras {
  /** Numeric sort metric (recommended score, damage tier, charges, …). Higher sorts first for descending orders. */
  sortValue?: number;
  /** Optional display/sort text override (defaults to title). */
  sortText?: string;
  /** Marks an item as recommended (alternative to the `recommended` picker prop). */
  recommended?: boolean;
  /** Optional one-line reason shown under the row description. */
  why?: string;
  /** Structured description heading (e.g. the innate trait name shown as "INNATE <name>"). */
  descriptionTitle?: string;
  /** Full description/effect/trait text. Rendered unclamped with inline status icons. */
  descriptionText?: string;
  /** Optional explicit in-game icon for the row's icon well. */
  icon?: { kind: IconKind; id: string };
  /** Optional short cost/tier chip (e.g. "12 charges"). */
  costLabel?: string;
}

/** PickerItem extended with optional sorting/recommendation metadata. */
export type PickerRowItem = PickerItem & PickerItemExtras;

export interface PickerQuickFilter {
  id: string;
  label: string;
  match: (item: PickerItem) => boolean;
  title?: string;
}

export interface PickerSelectOption {
  value: string;
  label: string;
  match: (item: PickerItem) => boolean;
}

export interface PickerSelectFilter {
  id: string;
  label: string;
  options: PickerSelectOption[];
}

export interface PickerFacetOption {
  id: string;
  label: string;
  match: (item: PickerItem) => boolean;
  /** Optional precomputed count; when omitted the Picker counts matches over base items. */
  count?: number;
  title?: string;
}

export interface PickerFacetGroup {
  id: string;
  label: string;
  options: PickerFacetOption[];
  /** Initial selected option ids (OR within group, AND across groups). */
  selected?: string[];
  title?: string;
}

export interface PickerSortOption {
  id: string;
  label: string;
  /** Optional custom comparator; otherwise built-in ids (name-asc/default, name-desc, recommended, …) are used. */
  compare?: (a: PickerItem, b: PickerItem) => number;
}

export interface PickerRecommendedConfig {
  title?: string;
  items: PickerItem[];
  reasons?: Record<string, string>;
  /** Marks the recommendation set as heuristic (shown as a small label). */
  heuristic?: boolean;
  /** Maximum pinned rows (clamped to 3–5, default 4). */
  max?: number;
}

export const PICKER_ALL = '__all__';
export const PICKER_RECENT = '__recent__';
export const PICKER_RECOMMENDED = '__recommended__';
export const PICKER_RELEVANCE_SORT = '__relevance__';
export const PICKER_RELEVANCE_LABEL = 'Relevance (auto)';
export const PICKER_DEFAULT_SORT = 'name-asc';

// ---------------------------------------------------------------------------
// Search matching + ranking (unified with src/lib/searchText rankSearch)
// ---------------------------------------------------------------------------

/** Split a search query into lower-cased whitespace terms. */
export function pickerQueryTerms(query: string): string[] {
  return query.trim().toLowerCase().split(/\s+/).filter(Boolean);
}

/** Structured search fields for an item: title first, full text next, source/meta tokens last. */
export function pickerSearchFields(item: PickerItem): {
  primary: string[];
  secondary: string[];
  keywords: string[];
} {
  const extras = pickerItemExtra(item);
  const badgeLabels = (item.badges ?? []).map((b) => b.label).join(' ');
  const secondary: string[] = [];
  if (extras.descriptionTitle) secondary.push(extras.descriptionTitle);
  if (extras.descriptionText) secondary.push(extras.descriptionText);
  if (item.description) secondary.push(item.description);
  if (item.subtitle) secondary.push(item.subtitle);
  const keywords: string[] = [];
  if (item.meta) keywords.push(item.meta);
  if (item.group) keywords.push(item.group);
  if (item.accent) keywords.push(item.accent);
  if (extras.why) keywords.push(extras.why);
  if (extras.costLabel) keywords.push(extras.costLabel);
  if (badgeLabels) keywords.push(badgeLabels);
  if (item.searchText) keywords.push(item.searchText);
  return {
    primary: [item.title].filter(Boolean),
    secondary: secondary.filter(Boolean),
    keywords: keywords.filter(Boolean),
  };
}

/** Searchable haystack used by the Picker (includes structured text, badges, why and extra search text). */
export function pickerHaystack(item: PickerItem): string {
  const fields = pickerSearchFields(item);
  return [...fields.primary, ...fields.secondary, ...fields.keywords].join(' ').toLowerCase();
}

/**
 * Unified search score for an item, or -1 when it does not match.
 * Uses rankSearch so every query term must match (AND), with ranking:
 * exact title > title prefix > all terms in title > title contains > secondary/trait text > keywords.
 */
function queryString(query: string | readonly string[]): string {
  return typeof query === 'string' ? query : query.join(' ');
}

export function pickerItemSearchScore(item: PickerItem, query: string | readonly string[] = ''): number {
  const q = queryString(query);
  if (!tokenizeQuery(q).length) return 0;
  const result = rankSearch(q, pickerSearchFields(item));
  return result.matched ? result.score : -1;
}

/** True when every query term appears somewhere in the item's searchable text. */
export function pickerItemMatches(item: PickerItem, terms: string | readonly string[]): boolean {
  const q = queryString(terms);
  if (!tokenizeQuery(q).length) return true;
  return rankSearch(q, pickerSearchFields(item)).matched;
}

/**
 * Match rank for a query, lower is better; -1 means the item does not match.
 * 0 exact title · 1 title prefix · 2 token prefix (every term prefixes a title word)
 * 3 title contains the full query · 4 every term appears in the title · 5 match elsewhere in the haystack.
 */
export function rankPickerItem(item: PickerItem, terms: string | readonly string[]): number {
  const list = typeof terms === 'string' ? pickerQueryTerms(terms) : [...terms];
  if (list.length === 0) return 0;
  const query = list.join(' ');
  if (!tokenizeQuery(query).length) return 0;
  if (!pickerItemMatches(item, query)) return -1;
  const title = item.title.toLowerCase().trim();
  const q = query.trim().toLowerCase();
  if (title === q) return 0;
  if (title.startsWith(q)) return 1;
  const tokens = title.split(/[^a-z0-9]+/).filter(Boolean);
  const queryTokens = tokenizeQuery(query);
  if (tokens.length > 0 && queryTokens.every((t) => tokens.some((tok) => tok.startsWith(t)))) return 2;
  if (title.includes(q)) return 3;
  if (queryTokens.every((t) => title.includes(t))) return 4;
  return 5;
}

/** Filter + rank: items matching every query term, best matches first, stable within a rank. */
export function rankPickerItems(items: PickerItem[], query: string): PickerItem[] {
  if (!tokenizeQuery(query).length) return items.slice();
  const ranked: { item: PickerItem; score: number; index: number }[] = [];
  for (let i = 0; i < items.length; i += 1) {
    const score = pickerItemSearchScore(items[i], query);
    if (score >= 0) ranked.push({ item: items[i], score, index: i });
  }
  ranked.sort((a, b) => b.score - a.score || a.index - b.index);
  return ranked.map((r) => r.item);
}

/** Statless creatures (missing wiki stats) are flagged with the "No stats" badge in pickerItems. */
export function isStatlessPickerItem(item: PickerItem): boolean {
  return !!item.badges?.some((b) => b.label === 'No stats');
}

// ---------------------------------------------------------------------------
// Creature themes (archetype quick filter for the creature/fusion pickers)
// ---------------------------------------------------------------------------

export type CreatureThemeId = 'burning' | 'poison' | 'bleed' | 'frozen' | 'debuffs' | 'dodge' | 'barrier' | 'minions';

export interface CreatureThemeDef {
  id: CreatureThemeId;
  label: string;
  /** `innate` combines the innate trait name and text. */
  test: (innate: string, creature: { name: string; family: string; race: string }) => boolean;
}

/** Mirrors the optimizer's theme pool heuristics so the picker filter matches Optimize. */
export const CREATURE_THEMES: readonly CreatureThemeDef[] = [
  {
    id: 'burning',
    label: 'Burning',
    test: (innate, creature) => /burn|efreet/i.test(innate) || /efreet/i.test(`${creature.name} ${creature.family} ${creature.race}`),
  },
  { id: 'poison', label: 'Poison', test: (innate) => /poison/i.test(innate) },
  { id: 'bleed', label: 'Bleed', test: (innate) => /bleed/i.test(innate) },
  { id: 'frozen', label: 'Frozen', test: (innate) => /frozen|freez/i.test(innate) },
  { id: 'debuffs', label: 'Debuffs', test: (innate) => /^(?=[\s\S]*debuff)(?=[\s\S]*afflict)/i.test(innate) },
  { id: 'dodge', label: 'Dodge', test: (innate) => /dodge/i.test(innate) },
  { id: 'barrier', label: 'Barrier', test: (innate) => /barrier/i.test(innate) },
  { id: 'minions', label: 'Minions', test: (innate) => /minion|summon/i.test(innate) },
];

export function creatureThemeIds(
  innate: string,
  creature: { name: string; family: string; race: string },
): CreatureThemeId[] {
  const ids: CreatureThemeId[] = [];
  for (const theme of CREATURE_THEMES) {
    if (theme.test(innate, creature)) ids.push(theme.id);
  }
  return ids;
}

/** Search tokens appended to creature PickerItems so the theme filter is a cheap substring test. */
export function creatureThemeTokens(ids: readonly string[]): string {
  return ids.map((id) => `wbtheme:${id}`).join(' ');
}

export function pickerItemHasTheme(item: PickerItem, themeId: string): boolean {
  return (item.searchText ?? '').toLowerCase().includes(`wbtheme:${themeId}`);
}

// ---------------------------------------------------------------------------
// Gem property families + swap-class helpers
// ---------------------------------------------------------------------------

/** Family order used by the gem property picker groups. */
export const GEM_PROPERTY_FAMILIES: readonly string[] = [
  'Extra casts & targets',
  'Cast after actions',
  'Follow-up actions',
  'Class Swap',
  'Potency scaling',
  'Spell power & charges',
  'Targeting & utility',
  'Other properties',
];

const GEM_PROP_FAMILY_BY_KEY: Record<string, string> = {
  CASCADING: 'Extra casts & targets',
  CASTSONEXTRAENEMY: 'Extra casts & targets',
  CASTSTWICE: 'Extra casts & targets',
  CASTONATTACK: 'Cast after actions',
  CASTONDEFEND: 'Cast after actions',
  CASTONHEAL: 'Cast after actions',
  CASTONPROVOKE: 'Cast after actions',
  ATTACKAFTER: 'Follow-up actions',
  DEFENDAFTER: 'Follow-up actions',
  PROVOKEAFTER: 'Follow-up actions',
  SWAPCHAOS: 'Class Swap',
  SWAPDEATH: 'Class Swap',
  SWAPLIFE: 'Class Swap',
  SWAPNATURE: 'Class Swap',
  SWAPSORCERY: 'Class Swap',
  SWAPSWAPSORCERY: 'Class Swap',
  POTENCYATTACK: 'Potency scaling',
  POTENCYHEALTH: 'Potency scaling',
  POTENCYDEFENSE: 'Potency scaling',
  POTENCYSPEED: 'Potency scaling',
  DEFENSEPENETRATION: 'Spell power & charges',
  INCREASEDDAMAGE: 'Spell power & charges',
  DURATION: 'Spell power & charges',
  INCREASEDHEALING: 'Spell power & charges',
  STATPOTENCY: 'Spell power & charges',
  MORECHARGES: 'Spell power & charges',
  SHARED: 'Targeting & utility',
  MAGNETIC: 'Targeting & utility',
  SINGULAR: 'Targeting & utility',
};

/** Family label for a gem property (used for picker groups). */
export function gemPropFamily(prop: Pick<GemProp, 'key' | 'name'>): string {
  const byKey = GEM_PROP_FAMILY_BY_KEY[String(prop.key ?? '').toUpperCase()];
  if (byKey) return byKey;
  const key = String(prop.key ?? '').toUpperCase();
  if (key.startsWith('CAST')) return 'Extra casts & targets';
  if (key.startsWith('SWAP')) return 'Class Swap';
  if (key.startsWith('POTENCY')) return 'Potency scaling';
  return 'Other properties';
}

export function gemPropFamilyRank(family: string): number {
  const idx = GEM_PROPERTY_FAMILIES.indexOf(family);
  return idx < 0 ? GEM_PROPERTY_FAMILIES.length : idx;
}

/** Class granted by Class Swap properties (mirrors the validator's swap table). */
export const SWAP_CLASS_PROP_KEYS: Record<string, string> = {
  SWAPCHAOS: 'Chaos',
  SWAPDEATH: 'Death',
  SWAPLIFE: 'Life',
  SWAPSWAPSORCERY: 'Sorcery',
  SWAPSORCERY: 'Sorcery',
  SWAPNATURE: 'Nature',
};

/** Effective class of a gem's spell after its selected Class Swap properties. */
export function gemSwappedClass(gem: Pick<GemPlan, 'propertyIds'>, propById: Map<string, GemProp>): string | null {
  let swapped: string | null = null;
  for (const id of gem.propertyIds.filter(Boolean) as string[]) {
    const prop = propById.get(id);
    if (!prop) continue;
    const klass = SWAP_CLASS_PROP_KEYS[String(prop.key ?? '').toUpperCase()];
    if (klass) swapped = klass;
  }
  return swapped;
}

// ---------------------------------------------------------------------------
// Per-picker recent picks (localStorage)
// ---------------------------------------------------------------------------

const RECENTS_PREFIX = 'siralim.atlas.picker.recents.';
const RECENTS_LIMIT = 12;

function storage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Most-recent-first item ids previously chosen in the picker identified by `key`. */
export function readPickerRecents(key: string | null | undefined): string[] {
  if (!key) return [];
  const store = storage();
  if (!store) return [];
  try {
    const raw = store.getItem(`${RECENTS_PREFIX}${key}`);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((v): v is string => typeof v === 'string' && v.length > 0).slice(0, RECENTS_LIMIT);
  } catch {
    return [];
  }
}

/** Record a pick for `key` and return the updated recent list (most recent first). */
export function rememberPickerRecent(key: string | null | undefined, id: string): string[] {
  if (!key) return [];
  const previous = readPickerRecents(key);
  const next = [id, ...previous.filter((v) => v !== id)].slice(0, RECENTS_LIMIT);
  const store = storage();
  if (store) {
    try {
      store.setItem(`${RECENTS_PREFIX}${key}`, JSON.stringify(next));
    } catch {
      // Storage may be unavailable or full; recents are a convenience only.
    }
  }
  return next;
}

// ---------------------------------------------------------------------------
// Pure picker filter / facet / sort helpers (unit-tested)
// ---------------------------------------------------------------------------

export function pickerItemExtra(item: PickerItem): PickerItemExtras {
  return item as PickerRowItem;
}

export function pickerSortTitle(item: PickerItem): string {
  return pickerItemExtra(item).sortText ?? item.title;
}

export function pickerSortValue(item: PickerItem): number | null {
  const value = pickerItemExtra(item).sortValue;
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function comparePickerNameAsc(a: PickerItem, b: PickerItem): number {
  const at = pickerSortTitle(a);
  const bt = pickerSortTitle(b);
  return at.localeCompare(bt, undefined, { sensitivity: 'base' })
    || at.localeCompare(bt)
    || a.id.localeCompare(b.id);
}

export function comparePickerNameDesc(a: PickerItem, b: PickerItem): number {
  const at = pickerSortTitle(a);
  const bt = pickerSortTitle(b);
  return bt.localeCompare(at, undefined, { sensitivity: 'base' })
    || bt.localeCompare(at)
    || b.id.localeCompare(a.id);
}

function compareNumberMetric(a: PickerItem, b: PickerItem, direction: 'asc' | 'desc'): number {
  const av = pickerSortValue(a);
  const bv = pickerSortValue(b);
  if (av == null && bv == null) return comparePickerNameAsc(a, b);
  if (av == null) return 1;
  if (bv == null) return -1;
  if (av !== bv) return direction === 'desc' ? bv - av : av - bv;
  return comparePickerNameAsc(a, b);
}

export interface PickerSortContext {
  /** Explicit order for recommended items (best first); overrides sortValue. */
  recommendedOrder?: readonly string[] | Map<string, number>;
  /** Scores used by the recommended sort when no order is provided. */
  recommendedScores?: Record<string, number> | Map<string, number>;
  /** When non-empty, relevance ranks first and the selected sort breaks ties. */
  query?: string;
}

function pickerOrderOf(order: PickerSortContext['recommendedOrder'], id: string): number | null {
  if (!order) return null;
  if (order instanceof Map) return order.has(id) ? order.get(id)! : null;
  const idx = order.indexOf(id);
  return idx >= 0 ? idx : null;
}

function pickerScoreOf(scores: PickerSortContext['recommendedScores'], id: string): number | null {
  if (!scores) return null;
  if (scores instanceof Map) return scores.has(id) ? scores.get(id)! : null;
  return Object.prototype.hasOwnProperty.call(scores, id) ? scores[id] ?? null : null;
}

/**
 * Comparator for a picker sort id.
 * Built-in ids: default/name-asc (A–Z), name-desc/name-za, recommended/score,
 * damage/damage-desc/damage-tier, charges-desc/charges-high,
 * charges-asc/charges-low, new-desc.
 * A caller-provided `sortOptions[].compare` always wins.
 */
export function pickerSortComparator(
  sortId: string | undefined,
  sortOptions?: readonly PickerSortOption[],
  ctx: PickerSortContext = {},
): (a: PickerItem, b: PickerItem) => number {
  const custom = sortId ? sortOptions?.find((o) => o.id === sortId)?.compare : undefined;
  if (custom) return (a, b) => custom(a, b) || comparePickerNameAsc(a, b);
  switch (sortId) {
    case 'name-desc':
    case 'name-za':
    case 'title-desc':
      return comparePickerNameDesc;
    case 'damage':
    case 'damage-desc':
    case 'damage-tier':
    case 'damage-tier-desc':
    case 'charges-desc':
    case 'charges-high':
    case 'charges-high-low':
    case 'new-desc':
      return (a, b) => compareNumberMetric(a, b, 'desc');
    case 'charges-asc':
    case 'charges-low':
    case 'charges-low-high':
      return (a, b) => compareNumberMetric(a, b, 'asc');
    case 'recommended':
    case 'score':
    case 'score-desc':
    case PICKER_RECOMMENDED:
      return (a, b) => {
        const oa = pickerOrderOf(ctx.recommendedOrder, a.id);
        const ob = pickerOrderOf(ctx.recommendedOrder, b.id);
        if (oa != null || ob != null) {
          if (oa == null) return 1;
          if (ob == null) return -1;
          if (oa !== ob) return oa - ob;
        }
        const sa = pickerScoreOf(ctx.recommendedScores, a.id);
        const sb = pickerScoreOf(ctx.recommendedScores, b.id);
        if (sa != null || sb != null) {
          if (sa == null) return 1;
          if (sb == null) return -1;
          if (sa !== sb) return sb - sa;
        }
        const av = pickerSortValue(a);
        const bv = pickerSortValue(b);
        if (av != null || bv != null) {
          if (av == null) return 1;
          if (bv == null) return -1;
          if (av !== bv) return bv - av;
        }
        return comparePickerNameAsc(a, b);
      };
    case PICKER_RELEVANCE_SORT:
    case 'name-asc':
    case 'default':
    case 'title-asc':
    default:
      return comparePickerNameAsc;
  }
}

export function sortPickerItems<T extends PickerItem>(
  items: readonly T[],
  sortId: string | undefined,
  sortOptions?: readonly PickerSortOption[],
  ctx: PickerSortContext = {},
): T[] {
  const query = ctx.query?.trim();
  if (query && tokenizeQuery(query).length > 0) {
    const scores = new Map<T, number>();
    for (const item of items) scores.set(item, pickerItemSearchScore(item, query));
    const tieSortId = sortId === PICKER_RELEVANCE_SORT ? PICKER_DEFAULT_SORT : sortId;
    const tieCompare = pickerSortComparator(tieSortId, sortOptions, ctx);
    return [...items].sort((a, b) => {
      const sa = scores.get(a) ?? -1;
      const sb = scores.get(b) ?? -1;
      if (sa !== sb) return sb - sa;
      return tieCompare(a, b);
    });
  }
  const compare = pickerSortComparator(
    sortId === PICKER_RELEVANCE_SORT ? PICKER_DEFAULT_SORT : sortId,
    sortOptions,
    ctx,
  );
  return [...items].sort(compare);
}

export function pickerFacetSelectionOf(facets: readonly PickerFacetGroup[] | undefined): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const group of facets ?? []) out[group.id] = [...(group.selected ?? [])];
  return out;
}

/** OR within each facet group, AND across groups. Empty groups do not filter. */
export function pickerFacetMatches(
  item: PickerItem,
  facets: readonly PickerFacetGroup[] | undefined,
  selection: Record<string, string[] | undefined>,
): boolean {
  for (const group of facets ?? []) {
    const selected = selection[group.id] ?? [];
    if (selected.length === 0) continue;
    const active = group.options.filter((o) => selected.includes(o.id));
    if (active.length === 0) continue;
    if (!active.some((o) => o.match(item))) return false;
  }
  return true;
}

/** Counts for every facet option over the supplied base items (or caller-provided counts). */
export function pickerFacetCounts(
  baseItems: readonly PickerItem[],
  facets: readonly PickerFacetGroup[] | undefined,
): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  for (const group of facets ?? []) {
    const counts: Record<string, number> = {};
    for (const option of group.options) {
      if (typeof option.count === 'number') {
        counts[option.id] = option.count;
      } else {
        let n = 0;
        for (const item of baseItems) if (option.match(item)) n += 1;
        counts[option.id] = n;
      }
    }
    out[group.id] = counts;
  }
  return out;
}

export function countSelectedFacetOptions(facets: readonly PickerFacetGroup[] | undefined): number {
  let n = 0;
  for (const group of facets ?? []) n += (group.selected ?? []).filter(Boolean).length;
  return n;
}

export interface PickerActiveFilterInput {
  query: string;
  group: string;
  quick: readonly string[];
  selectFilters?: readonly PickerSelectFilter[];
  selectValues: Record<string, string>;
  selectDefaults: Record<string, string>;
  facets?: readonly PickerFacetGroup[];
  facetSelection: Record<string, string[] | undefined>;
  showHidden?: boolean;
}

/**
 * Count active filters (query, group, quick chips, non-default selects, facet
 * options, hidden toggle) for the "Reset filters (N)" label.
 */
export function countActivePickerFilters(state: PickerActiveFilterInput): number {
  let n = 0;
  if (state.query.trim() !== '') n += 1;
  if (state.group !== PICKER_ALL) n += 1;
  for (const id of state.quick) if (id && id !== PICKER_ALL) n += 1;
  for (const sf of state.selectFilters ?? []) {
    const value = state.selectValues[sf.id] ?? state.selectDefaults[sf.id] ?? PICKER_ALL;
    const def = state.selectDefaults[sf.id] ?? PICKER_ALL;
    if (value !== def) n += 1;
  }
  for (const group of state.facets ?? []) {
    const selected = state.facetSelection[group.id] ?? [];
    n += selected.filter((id) => group.options.some((o) => o.id === id)).length;
  }
  if (state.showHidden) n += 1;
  return n;
}

/** Apply quick chips, recents/recommended views and query ranking in one pure pass. */
export interface PickerQuickFilterInput {
  items: readonly PickerItem[];
  quick: readonly string[];
  quickFilters?: readonly PickerQuickFilter[];
  recents?: readonly string[];
  recentSet?: ReadonlySet<string>;
  recommendedIds?: ReadonlySet<string>;
  recommendedOrder?: ReadonlyMap<string, number>;
  query?: string;
  /** When true the built-in Recommended view is not applied as a quick chip (e.g. pinned section only). */
  allowRecommended?: boolean;
}

export function applyPickerQuickFilters(input: PickerQuickFilterInput): PickerItem[] {
  let list = input.items.slice();
  const recents = input.recents ?? [];
  const recentSet = input.recentSet ?? new Set(recents);
  const quick = input.quick.filter((id) => id && id !== PICKER_ALL);
  const recentView = quick.includes(PICKER_RECENT);
  const recommendedView = input.allowRecommended !== false && quick.includes(PICKER_RECOMMENDED);
  const otherQuick = quick.filter((id) => id !== PICKER_RECENT && id !== PICKER_RECOMMENDED);

  if (recentView) {
    list = list.filter((it) => recentSet.has(it.id));
  }
  if (recommendedView) {
    const recIds = input.recommendedIds;
    list = list.filter((it) => recIds?.has(it.id));
  }
  for (const qid of otherQuick) {
    const qf = input.quickFilters?.find((f) => f.id === qid);
    if (qf) list = list.filter(qf.match);
  }
  if (recentView) {
    const order = new Map(recents.map((id, i) => [id, i]));
    list.sort((a, b) => (order.get(a.id) ?? 999) - (order.get(b.id) ?? 999));
  } else if (recommendedView && input.recommendedOrder) {
    const order = input.recommendedOrder;
    list.sort((a, b) => (order.get(a.id) ?? 9999) - (order.get(b.id) ?? 9999));
  }
  if (input.query && input.query.trim() !== '') return rankPickerItems(list, input.query);
  return list;
}

// ---------------------------------------------------------------------------
// Creature picker search index, filters and sorts (single-pass, 1,362 rows)
// ---------------------------------------------------------------------------

export interface CreatureSourceOption {
  id: string;
  label: string;
}

/** Human labels for the acquisition kinds found on creatures (Source facet). */
export const CREATURE_SOURCE_OPTIONS: readonly CreatureSourceOption[] = [
  { id: 'starter', label: 'Starter' },
  { id: 'realm', label: 'Wild encounter' },
  { id: 'gotg', label: 'Gate of the Gods' },
  { id: 'godShop', label: 'God Shop' },
  { id: 'exotic', label: 'Otherworld Portal' },
  { id: 'guild', label: 'Guild' },
  { id: 'arena', label: 'Arena Shop' },
  { id: 'special', label: 'Special' },
  { id: 'stardust', label: 'Stardust' },
];

const CREATURE_SOURCE_LABEL: Record<string, string> = Object.fromEntries(
  CREATURE_SOURCE_OPTIONS.map((o) => [o.id, o.label]),
);

/** Precomputed normalized search entry for one creature. Built once per data snapshot. */
export interface CreatureSearchEntry {
  id: string;
  /** Original data order (stable tie-breaker). */
  order: number;
  name: string;
  nameLower: string;
  nameTokens: string[];
  klass: string;
  family: string;
  race: string;
  traitId: string;
  traitName: string;
  traitNameLower: string;
  traitText: string;
  traitTextLower: string;
  material: string;
  materialLower: string;
  themeIds: string[];
  sourceKinds: string[];
  sourceLabels: string[];
  realmDepth: number | null;
  total: number | null;
  hp: number | null;
  attack: number | null;
  intelligence: number | null;
  defense: number | null;
  speed: number | null;
  sprite: string | null;
  isNew2_0: boolean;
  traitDoesNotStack: boolean;
  /** Lowercased catch-all text: name, class, family, race, trait, material, sources, themes. */
  haystack: string;
  /** Lowercased meta-only text (class/family/race/source/theme). */
  metaLower: string;
}

export interface CreatureSearchIndex {
  entries: CreatureSearchEntry[];
  byId: Map<string, CreatureSearchEntry>;
  classes: string[];
  families: string[];
  races: string[];
  sources: CreatureSourceOption[];
}

function finiteOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function splitNameTokens(lower: string): string[] {
  return lower.split(/[^a-z0-9]+/).filter(Boolean);
}

/**
 * Build the normalized search index for every creature in the snapshot.
 * Pure and deterministic; components memoize the result (see `getCreatureSearchIndex`).
 */
export function buildCreatureSearchIndex(data: Pick<AppData, 'creatures'>, index: DataIndexes): CreatureSearchIndex {
  const entries: CreatureSearchEntry[] = [];
  const familySet = new Set<string>();
  const raceSet = new Set<string>();
  const classSet = new Set<string>();
  const sourceSet = new Set<string>();

  data.creatures.forEach((c, order) => {
    const trait = index.traitById.get(c.traitId);
    const traitName = c.traitName || trait?.name || '';
    const traitText = trait?.text ?? '';
    const material = trait?.materialName || c.materialName || '';
    const innate = `${traitName} ${traitText}`;
    const themeIds = creatureThemeIds(innate, c);
    const sourceKinds: string[] = [];
    for (const claim of c.acquisition ?? []) {
      if (claim?.kind && !sourceKinds.includes(claim.kind)) {
        sourceKinds.push(claim.kind);
        sourceSet.add(claim.kind);
      }
    }
    const sourceLabels = sourceKinds.map((k) => CREATURE_SOURCE_LABEL[k] ?? k);
    const themeLabels = themeIds.map((id) => CREATURE_THEMES.find((t) => t.id === id)?.label ?? id);
    const metaLower = [c.klass, c.family, c.race, ...sourceKinds, ...sourceLabels, ...themeIds, ...themeLabels, 'wbtheme', c.isNew2_0 ? '2.0 new' : '']
      .filter(Boolean).join(' ').toLowerCase();
    const nameLower = c.name.toLowerCase();
    const traitNameLower = traitName.toLowerCase();
    const traitTextLower = traitText.toLowerCase();
    const materialLower = material.toLowerCase();
    const haystack = [
      nameLower, metaLower, traitNameLower, traitTextLower, materialLower,
    ].filter(Boolean).join(' ');
    if (c.family) familySet.add(c.family);
    if (c.race) raceSet.add(c.race);
    if (c.klass) classSet.add(c.klass);
    const stats = c.hasStats && c.baseStats ? c.baseStats : null;
    entries.push({
      id: c.id,
      order,
      name: c.name,
      nameLower,
      nameTokens: splitNameTokens(nameLower),
      klass: c.klass || '',
      family: c.family || '',
      race: c.race || '',
      traitId: c.traitId || '',
      traitName,
      traitNameLower,
      traitText,
      traitTextLower,
      material,
      materialLower,
      themeIds,
      sourceKinds,
      sourceLabels,
      realmDepth: finiteOrNull(c.realmDepth),
      total: finiteOrNull(stats?.total),
      hp: finiteOrNull(stats?.health),
      attack: finiteOrNull(stats?.attack),
      intelligence: finiteOrNull(stats?.intelligence),
      defense: finiteOrNull(stats?.defense),
      speed: finiteOrNull(stats?.speed),
      sprite: c.sprite ?? null,
      isNew2_0: !!c.isNew2_0,
      traitDoesNotStack: !!trait?.doesNotStack,
      haystack,
      metaLower,
    });
  });

  const collator = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' }) || a.localeCompare(b);
  const classes = [...classSet].sort((a, b) => {
    const orderList = ['Chaos', 'Death', 'Life', 'Nature', 'Sorcery'];
    const ai = orderList.indexOf(a);
    const bi = orderList.indexOf(b);
    if (ai >= 0 || bi >= 0) return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi);
    return collator(a, b);
  });
  return {
    entries,
    byId: new Map(entries.map((e) => [e.id, e])),
    classes,
    families: [...familySet].sort(collator),
    races: [...raceSet].sort(collator),
    sources: CREATURE_SOURCE_OPTIONS.filter((o) => sourceSet.has(o.id)),
  };
}

/** Lowercased whitespace query terms (empty array for a blank query). */
export function creatureQueryTerms(query: string): string[] {
  return query.trim().toLowerCase().split(/\s+/).filter(Boolean);
}

/**
 * Score one creature entry against query terms. Returns -1 when any term is missing.
 * Single pass: exact/prefix name hits outrank trait-name, trait-text, material and meta hits.
 */
export function scoreCreatureEntry(entry: CreatureSearchEntry, terms: readonly string[], joined = ''): number {
  if (terms.length === 0) return 0;
  const full = joined || terms.join(' ');
  let score = 0;
  for (const term of terms) {
    let hit = 0;
    if (entry.nameLower === term) hit = 1400;
    else if (entry.nameLower.startsWith(term)) hit = 900;
    else if (entry.nameLower.includes(term)) hit = 640;
    else if (entry.nameTokens.some((t) => t.startsWith(term))) hit = 520;
    else if (entry.traitNameLower.includes(term)) hit = 220;
    else if (entry.traitTextLower.includes(term)) hit = 110;
    else if (entry.materialLower.includes(term)) hit = 70;
    else if (entry.metaLower.includes(term)) hit = 45;
    else if (entry.haystack.includes(term)) hit = 20;
    else return -1;
    score += hit;
  }
  if (entry.nameLower === full) score += 400;
  else if (entry.nameLower.startsWith(full)) score += 220;
  else if (entry.nameLower.includes(full)) score += 120;
  else if (terms.length > 1 && terms.every((t) => entry.nameLower.includes(t))) score += 80;
  // Later data index is a tiny deterministic tie-breaker only (never dominates real hits).
  return score - entry.order * 0.0001;
}

export type CreatureUsageFilter =
  | 'all'
  | 'in-party'
  | 'not-in-party'
  | 'unused-in-party'
  | 'unused-as-partner'
  | 'not-in-roster';

export interface CreatureUsageOption {
  value: CreatureUsageFilter;
  label: string;
}

/** Usage choices appropriate for the picker context (primary creature vs fusion partner). */
export function creatureUsageOptions(kind: 'creature' | 'fusion'): CreatureUsageOption[] {
  if (kind === 'fusion') {
    return [
      { value: 'all', label: 'All creatures' },
      { value: 'unused-as-partner', label: 'Unused as partner' },
      { value: 'in-party', label: 'In party' },
      { value: 'not-in-party', label: 'Not in party' },
    ];
  }
  return [
    { value: 'all', label: 'All creatures' },
    { value: 'unused-in-party', label: 'Unused in party' },
    { value: 'in-party', label: 'In party' },
    { value: 'not-in-party', label: 'Not in party' },
    { value: 'not-in-roster', label: 'Not in roster' },
  ];
}

export interface CreatureFilterState {
  query: string;
  klass: string;
  family: string;
  race: string;
  theme: string;
  source: string;
  usage: CreatureUsageFilter;
  minTotal: string;
  minHp: string;
  minAttack: string;
  minSpeed: string;
}

export const DEFAULT_CREATURE_FILTERS: CreatureFilterState = {
  query: '',
  klass: 'all',
  family: 'all',
  race: 'all',
  theme: 'all',
  source: 'all',
  usage: 'all',
  minTotal: '',
  minHp: '',
  minAttack: '',
  minSpeed: '',
};

/** Parse a stat-minimum input into a non-negative integer, or null when blank/invalid. */
export function parseMinStat(raw: string | number | null | undefined): number | null {
  if (raw == null) return null;
  const trimmed = String(raw).trim();
  if (trimmed === '') return null;
  const n = Number(trimmed);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.floor(n));
}

export interface CreatureUsageContext {
  /** Creature id -> slot indices where it is the primary creature. */
  primarySlots: ReadonlyMap<string, number[]>;
  /** Creature id -> slot indices where it is the fusion partner. */
  fusionSlots: ReadonlyMap<string, number[]>;
  /** Creature ids already used as a fusion partner in another slot (excludes the current slot). */
  usedAsPartnerOther: ReadonlySet<string>;
  /** Any creature used as primary or partner anywhere in the party. */
  inPartyIds: ReadonlySet<string>;
  /** Creatures used as a primary creature anywhere in the party. */
  rosterIds: ReadonlySet<string>;
}

export function creatureUsageMatches(entry: CreatureSearchEntry, usage: CreatureUsageFilter, ctx: CreatureUsageContext): boolean {
  switch (usage) {
    case 'in-party': return ctx.inPartyIds.has(entry.id);
    case 'not-in-party': return !ctx.inPartyIds.has(entry.id);
    case 'unused-in-party': return !ctx.inPartyIds.has(entry.id);
    case 'unused-as-partner': return !ctx.usedAsPartnerOther.has(entry.id);
    case 'not-in-roster': return !ctx.rosterIds.has(entry.id);
    case 'all':
    default: return true;
  }
}

export type CreatureSortField =
  | 'name'
  | 'total'
  | 'hp'
  | 'attack'
  | 'intelligence'
  | 'defense'
  | 'speed'
  | 'realm'
  | 'trait';

/** Every sort column is bidirectional (asc & desc); `auto` = relevance while searching, else name A–Z. */
export type CreatureSortId =
  | 'auto'
  | `${CreatureSortField}-asc`
  | `${CreatureSortField}-desc`;

export interface CreatureSortOption {
  id: CreatureSortId;
  label: string;
}

export const CREATURE_SORT_OPTIONS: readonly CreatureSortOption[] = [
  { id: 'auto', label: 'Relevance (auto)' },
  { id: 'name-asc', label: 'Name (A → Z)' },
  { id: 'name-desc', label: 'Name (Z → A)' },
  { id: 'total-desc', label: 'Total stats (high → low)' },
  { id: 'total-asc', label: 'Total stats (low → high)' },
  { id: 'hp-desc', label: 'HP (high → low)' },
  { id: 'hp-asc', label: 'HP (low → high)' },
  { id: 'attack-desc', label: 'Attack (high → low)' },
  { id: 'attack-asc', label: 'Attack (low → high)' },
  { id: 'intelligence-desc', label: 'Intelligence (high → low)' },
  { id: 'intelligence-asc', label: 'Intelligence (low → high)' },
  { id: 'defense-desc', label: 'Defense (high → low)' },
  { id: 'defense-asc', label: 'Defense (low → high)' },
  { id: 'speed-desc', label: 'Speed (high → low)' },
  { id: 'speed-asc', label: 'Speed (low → high)' },
  { id: 'realm-asc', label: 'Realm Depth (early → deep)' },
  { id: 'realm-desc', label: 'Realm Depth (deep → early)' },
  { id: 'trait-asc', label: 'Trait (A → Z)' },
  { id: 'trait-desc', label: 'Trait (Z → A)' },
];

/** True for every sort id offered by the creature picker (unknown/stale ids fall back to `auto`). */
export function isCreatureSortId(value: unknown): value is CreatureSortId {
  return typeof value === 'string' && CREATURE_SORT_OPTIONS.some((o) => o.id === value);
}

/** Normalize stored/legacy sort ids (e.g. bare `name`, `total`, `realm`) to a current bidirectional id. */
export function normalizeCreatureSortId(value: unknown): CreatureSortId {
  if (typeof value !== 'string' || !value) return 'auto';
  if (isCreatureSortId(value)) return value;
  const bare = value.toLowerCase();
  if (bare === 'relevance') return 'auto';
  if ((CREATURE_SORT_OPTIONS as readonly { id: string }[]).some((o) => o.id === `${bare}-asc`)) {
    return `${bare}-asc` as CreatureSortId;
  }
  return 'auto';
}

export function compareCreatureName(a: CreatureSearchEntry, b: CreatureSearchEntry): number {
  return a.nameLower.localeCompare(b.nameLower) || a.name.localeCompare(b.name) || a.order - b.order;
}

function compareCreatureMetric(
  a: CreatureSearchEntry,
  b: CreatureSearchEntry,
  pick: (e: CreatureSearchEntry) => number | null,
  direction: 'asc' | 'desc',
): number {
  const av = pick(a);
  const bv = pick(b);
  if (av == null && bv == null) return compareCreatureName(a, b);
  if (av == null) return 1;
  if (bv == null) return -1;
  if (av !== bv) return direction === 'desc' ? bv - av : av - bv;
  return compareCreatureName(a, b);
}

/** First pass: apply every active filter and score query matches in one loop over the index. */
export function filterCreatureEntries(
  index: CreatureSearchIndex,
  filters: CreatureFilterState,
  usage: CreatureUsageContext,
  recentIds?: ReadonlySet<string>,
): { entry: CreatureSearchEntry; score: number }[] {
  const terms = creatureQueryTerms(filters.query);
  const joined = terms.join(' ');
  const hasQuery = terms.length > 0;
  const minTotal = parseMinStat(filters.minTotal);
  const minHp = parseMinStat(filters.minHp);
  const minAttack = parseMinStat(filters.minAttack);
  const minSpeed = parseMinStat(filters.minSpeed);
  const hasStatMin = minTotal != null || minHp != null || minAttack != null || minSpeed != null;
  const { klass, family, race, theme, source, usage: usageFilter } = filters;
  const out: { entry: CreatureSearchEntry; score: number }[] = [];

  for (const entry of index.entries) {
    if (klass !== 'all' && entry.klass !== klass) continue;
    if (family !== 'all' && entry.family !== family) continue;
    if (race !== 'all' && entry.race !== race) continue;
    if (theme !== 'all' && !entry.themeIds.includes(theme as CreatureThemeId)) continue;
    if (source !== 'all' && !entry.sourceKinds.includes(source)) continue;
    if (usageFilter !== 'all' && !creatureUsageMatches(entry, usageFilter, usage)) continue;
    if (recentIds && !recentIds.has(entry.id)) continue;
    if (hasStatMin) {
      if (minTotal != null && (entry.total == null || entry.total < minTotal)) continue;
      if (minHp != null && (entry.hp == null || entry.hp < minHp)) continue;
      if (minAttack != null && (entry.attack == null || entry.attack < minAttack)) continue;
      if (minSpeed != null && (entry.speed == null || entry.speed < minSpeed)) continue;
    }
    if (hasQuery) {
      // Every query term must appear somewhere in the precomputed haystack before scoring.
      let all = true;
      for (const term of terms) {
        if (!entry.haystack.includes(term)) { all = false; break; }
      }
      if (!all) continue;
      const score = scoreCreatureEntry(entry, terms, joined);
      if (score < 0) continue;
      out.push({ entry, score });
    } else {
      out.push({ entry, score: 0 });
    }
  }
  return out;
}

/**
 * Second pass: sort filtered rows. Relevance applies when searching with the
 * `auto` sort. Every named sort column supports both directions (`-asc` / `-desc`);
 * unknown or legacy ids degrade gracefully (bare `name` → name-asc, else name A–Z).
 */
export function sortCreatureRows(
  rows: { entry: CreatureSearchEntry; score: number }[],
  sortId: CreatureSortId,
  searching: boolean,
): { entry: CreatureSearchEntry; score: number }[] {
  const list = rows.slice();
  const byName = (a: { entry: CreatureSearchEntry }, b: { entry: CreatureSearchEntry }) => compareCreatureName(a.entry, b.entry);
  const normalized = normalizeCreatureSortId(sortId);
  if (searching && (normalized === 'auto' || (sortId as string) === 'relevance')) {
    return list.sort((a, b) => b.score - a.score || byName(a, b));
  }
  const match = /^([a-z]+)-(asc|desc)$/.exec(normalized);
  const field = match?.[1] ?? '';
  const direction: 'asc' | 'desc' = match?.[2] === 'desc' ? 'desc' : 'asc';
  const metric = (pick: (e: CreatureSearchEntry) => number | null) => list.sort(
    (a, b) => compareCreatureMetric(a.entry, b.entry, pick, direction),
  );
  switch (field) {
    case 'name':
      return list.sort((a, b) => (direction === 'desc' ? -byName(a, b) : byName(a, b)));
    case 'total':
      return metric((e) => e.total);
    case 'hp':
      return metric((e) => e.hp);
    case 'attack':
      return metric((e) => e.attack);
    case 'intelligence':
      return metric((e) => e.intelligence);
    case 'defense':
      return metric((e) => e.defense);
    case 'speed':
      return metric((e) => e.speed);
    case 'realm':
      return metric((e) => e.realmDepth);
    case 'trait':
      return list.sort((a, b) => {
        const cmp = a.entry.traitNameLower.localeCompare(b.entry.traitNameLower)
          || a.entry.traitName.localeCompare(b.entry.traitName);
        return (direction === 'desc' ? -cmp : cmp) || byName(a, b);
      });
    case 'auto':
    default:
      return list.sort(byName);
  }
}

/** Filter + sort in two tight passes; returns the ordered entries. */
export function queryCreatureEntries(
  index: CreatureSearchIndex,
  filters: CreatureFilterState,
  usage: CreatureUsageContext,
  sortId: CreatureSortId = 'auto',
  recentIds?: ReadonlySet<string>,
): CreatureSearchEntry[] {
  const searching = creatureQueryTerms(filters.query).length > 0;
  const rows = filterCreatureEntries(index, filters, usage, recentIds);
  return sortCreatureRows(rows, sortId, searching).map((r) => r.entry);
}

/** Number of active creature filters (for the Reset filters label). Query counts as one. */
export function countActiveCreatureFilters(filters: CreatureFilterState, recentOnly: boolean): number {
  let n = 0;
  if (filters.query.trim() !== '') n += 1;
  if (filters.klass !== 'all') n += 1;
  if (filters.family !== 'all') n += 1;
  if (filters.race !== 'all') n += 1;
  if (filters.theme !== 'all') n += 1;
  if (filters.source !== 'all') n += 1;
  if (filters.usage !== 'all') n += 1;
  if (parseMinStat(filters.minTotal) != null) n += 1;
  if (parseMinStat(filters.minHp) != null) n += 1;
  if (parseMinStat(filters.minAttack) != null) n += 1;
  if (parseMinStat(filters.minSpeed) != null) n += 1;
  if (recentOnly) n += 1;
  return n;
}

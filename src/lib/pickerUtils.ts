import type { GemPlan, GemProp, PickerItem } from './types';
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

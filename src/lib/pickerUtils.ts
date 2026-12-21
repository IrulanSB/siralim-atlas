import type { GemPlan, GemProp, PickerItem } from './types';

// ---------------------------------------------------------------------------
// Search matching + ranking
// ---------------------------------------------------------------------------

/** Split a search query into lower-cased terms. */
export function pickerQueryTerms(query: string): string[] {
  return query.trim().toLowerCase().split(/\s+/).filter(Boolean);
}

function pickerTokens(text: string): string[] {
  return text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

/** Searchable haystack used by the Picker (includes badges and extra search text). */
export function pickerHaystack(item: PickerItem): string {
  return `${item.title} ${item.subtitle ?? ''} ${item.description ?? ''} ${item.meta ?? ''} ${item.group ?? ''} ${(item.badges ?? []).map((b) => b.label).join(' ')} ${item.searchText ?? ''}`.toLowerCase();
}

/** True when every query term appears somewhere in the item's searchable text. */
export function pickerItemMatches(item: PickerItem, terms: string[]): boolean {
  if (terms.length === 0) return true;
  const hay = pickerHaystack(item);
  return terms.every((t) => hay.includes(t));
}

/**
 * Match rank for a query, lower is better; -1 means the item does not match.
 * 0 exact title · 1 title prefix · 2 token prefix (every term prefixes a title word)
 * 3 title contains the full query · 4 every term appears in the title · 5 match elsewhere in the haystack.
 */
export function rankPickerItem(item: PickerItem, terms: string[]): number {
  if (terms.length === 0) return 0;
  if (!pickerItemMatches(item, terms)) return -1;
  const title = item.title.toLowerCase().trim();
  const q = terms.join(' ');
  if (title === q) return 0;
  if (title.startsWith(q)) return 1;
  const tokens = pickerTokens(title);
  if (tokens.length > 0 && terms.every((t) => tokens.some((tok) => tok.startsWith(t)))) return 2;
  if (title.includes(q)) return 3;
  if (terms.every((t) => title.includes(t))) return 4;
  return 5;
}

/** Filter + rank: items matching every query term, best matches first, stable within a rank. */
export function rankPickerItems(items: PickerItem[], query: string): PickerItem[] {
  const terms = pickerQueryTerms(query);
  if (terms.length === 0) return items.slice();
  const ranked: { item: PickerItem; rank: number; index: number }[] = [];
  for (let i = 0; i < items.length; i += 1) {
    const rank = rankPickerItem(items[i], terms);
    if (rank >= 0) ranked.push({ item: items[i], rank, index: i });
  }
  ranked.sort((a, b) => a.rank - b.rank || a.index - b.index);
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

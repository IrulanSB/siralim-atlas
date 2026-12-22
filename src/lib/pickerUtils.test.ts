import { describe, expect, it } from 'vitest';
import type { PickerItem } from './types';
import {
  PICKER_ALL,
  PICKER_RELEVANCE_SORT,
  PICKER_RECOMMENDED,
  PICKER_RECENT,
  applyPickerQuickFilters,
  comparePickerNameAsc,
  comparePickerNameDesc,
  countActivePickerFilters,
  countSelectedFacetOptions,
  pickerFacetCounts,
  pickerFacetMatches,
  pickerItemMatches,
  pickerItemSearchScore,
  pickerSortComparator,
  rankPickerItem,
  rankPickerItems,
  sortPickerItems,
  type PickerFacetGroup,
  type PickerQuickFilter,
  type PickerRowItem,
  type PickerSelectFilter,
  type PickerSortOption,
} from './pickerUtils';

function item(id: string, title: string, extra: Partial<PickerRowItem> = {}): PickerRowItem {
  return { id, title, ...extra };
}

describe('picker facets', () => {
  const items = [
    item('a', 'Alpha', { group: 'Life', sortValue: 2 }),
    item('b', 'Beta', { group: 'Death', sortValue: 8 }),
    item('c', 'Gamma', { group: 'Life', sortValue: 5 }),
    item('d', 'Delta', { group: 'Nature' }),
  ];
  const facets: PickerFacetGroup[] = [
    {
      id: 'role',
      label: 'Role',
      options: [
        { id: 'damage', label: 'Damage', match: (it) => it.id === 'a' || it.id === 'b' },
        { id: 'heal', label: 'Heal', match: (it) => it.id === 'c' },
      ],
    },
    {
      id: 'coverage',
      label: 'Coverage',
      options: [
        { id: 'exact', label: 'Exact', match: (it) => it.id === 'a' || it.id === 'c', count: 99 },
        { id: 'approx', label: 'Approx', match: (it) => it.id === 'b' },
      ],
    },
  ];

  it('ORs within a group and ANDs across groups', () => {
    // damage OR heal matches a,b,c
    expect(items.filter((it) => pickerFacetMatches(it, facets, { role: ['damage', 'heal'] })).map((it) => it.id))
      .toEqual(['a', 'b', 'c']);
    // role damage AND coverage exact matches only a
    expect(items.filter((it) => pickerFacetMatches(it, facets, { role: ['damage'], coverage: ['exact'] })).map((it) => it.id))
      .toEqual(['a']);
    // unknown / empty selections are ignored
    expect(items.filter((it) => pickerFacetMatches(it, facets, { role: [], coverage: ['nope'] }))).toHaveLength(4);
  });

  it('counts options over base items and respects caller-provided counts', () => {
    const counts = pickerFacetCounts(items, facets);
    expect(counts.role).toEqual({ damage: 2, heal: 1 });
    expect(counts.coverage).toEqual({ exact: 99, approx: 1 });
  });

  it('counts selected facet options', () => {
    expect(countSelectedFacetOptions(facets)).toBe(0);
    const withDefaults: PickerFacetGroup[] = facets.map((g, i) => (i === 0 ? { ...g, selected: ['damage'] } : g));
    expect(countSelectedFacetOptions(withDefaults)).toBe(1);
  });
});

describe('picker sorting', () => {
  it('defaults to A–Z and supports sortText overrides', () => {
    const items = [item('z', 'Zeta'), item('a', 'alpha'), item('b', 'Beta', { sortText: 'Aardvark' })];
    const sorted = sortPickerItems(items, undefined);
    expect(sorted.map((it) => it.id)).toEqual(['b', 'a', 'z']);
    expect(comparePickerNameAsc(items[0], items[1])).toBeGreaterThan(0);
    expect(comparePickerNameDesc(items[0], items[1])).toBeLessThan(0);
    expect(sortPickerItems(items, 'name-desc').map((it) => it.id)).toEqual(['z', 'a', 'b']);
  });

  it('sorts numeric metrics via sortValue and puts missing values last', () => {
    const items = [
      item('a', 'A', { sortValue: 1 }),
      item('b', 'B', { sortValue: 5 }),
      item('c', 'C'),
      item('d', 'D', { sortValue: 3 }),
    ];
    expect(sortPickerItems(items, 'damage-desc').map((it) => it.id)).toEqual(['b', 'd', 'a', 'c']);
    expect(sortPickerItems(items, 'charges-desc').map((it) => it.id)).toEqual(['b', 'd', 'a', 'c']);
    expect(sortPickerItems(items, 'charges-asc').map((it) => it.id)).toEqual(['a', 'd', 'b', 'c']);
  });

  it('uses recommended order/scores and lets a custom comparator win', () => {
    const items = [item('a', 'Alpha'), item('b', 'Beta'), item('c', 'Gamma')];
    expect(sortPickerItems(items, 'recommended', undefined, { recommendedOrder: ['c', 'a', 'b'] }).map((it) => it.id))
      .toEqual(['c', 'a', 'b']);
    expect(sortPickerItems(items, 'recommended', undefined, { recommendedScores: { b: 10, c: 4, a: 7 } }).map((it) => it.id))
      .toEqual(['b', 'a', 'c']);
    const sortOptions: PickerSortOption[] = [
      { id: 'damage-desc', label: 'Damage', compare: (a, b) => b.id.localeCompare(a.id) },
    ];
    expect(sortPickerItems(items, 'damage-desc', sortOptions).map((it) => it.id)).toEqual(['c', 'b', 'a']);
    expect(pickerSortComparator('name-asc', sortOptions)(items[0], items[1])).toBeLessThan(0);
  });
});

describe('picker quick filters + query + multi/mode semantics', () => {
  const items = [
    item('a', 'Alpha damage', { description: 'fire spell' }),
    item('b', 'Beta', { description: 'fire support' }),
    item('c', 'Gamma damage', { description: 'ice spell' }),
  ];
  const quickFilters: PickerQuickFilter[] = [
    { id: 'fire', label: 'Fire', match: (it) => (it.description ?? '').includes('fire') },
    { id: 'damage', label: 'Damage', match: (it) => it.title.includes('damage') },
  ];

  it('combines multiple quick chips with AND semantics', () => {
    const result = applyPickerQuickFilters({
      items,
      quick: ['fire', 'damage'],
      quickFilters,
    });
    expect(result.map((it) => it.id)).toEqual(['a']);
  });

  it('applies query terms and recent/recommended views', () => {
    const searched = applyPickerQuickFilters({
      items,
      quick: [],
      quickFilters,
      query: 'ice',
    });
    expect(searched.map((it) => it.id)).toEqual(['c']);

    const recent = applyPickerQuickFilters({
      items,
      quick: [PICKER_RECENT],
      quickFilters,
      recents: ['c', 'a'],
    });
    expect(recent.map((it) => it.id)).toEqual(['c', 'a']);

    const recommended = applyPickerQuickFilters({
      items,
      quick: [PICKER_RECOMMENDED],
      quickFilters,
      recommendedIds: new Set(['b', 'c']),
      recommendedOrder: new Map([['c', 0], ['b', 1]]),
    });
    expect(recommended.map((it) => it.id)).toEqual(['c', 'b']);

    const combined = applyPickerQuickFilters({
      items,
      quick: [PICKER_RECOMMENDED, 'damage'],
      quickFilters,
      recommendedIds: new Set(['b', 'c']),
    });
    expect(combined.map((it) => it.id)).toEqual(['c']);
  });

  it('counts active filters including facets, selects, quick and query', () => {
    const selectFilters: PickerSelectFilter[] = [{
      id: 'klass',
      label: 'Class',
      options: [
        { value: PICKER_ALL, label: 'All', match: () => true },
        { value: 'Life', label: 'Life', match: (it) => it.group === 'Life' },
      ],
    }];
    const base = {
      query: 'fire',
      group: 'Life',
      quick: ['damage'],
      selectFilters,
      selectValues: { klass: 'Life' },
      selectDefaults: { klass: PICKER_ALL },
      facets: [{ id: 'role', label: 'Role', options: [{ id: 'd', label: 'D', match: () => true }] }],
      facetSelection: { role: ['d'] },
      showHidden: false,
    };
    expect(countActivePickerFilters(base)).toBe(5);
    expect(countActivePickerFilters({ ...base, query: '', group: PICKER_ALL, selectValues: { klass: PICKER_ALL }, facetSelection: {} })).toBe(1);
    expect(countActivePickerFilters({ ...base, showHidden: true })).toBe(6);
  });
});

describe('unified picker search', () => {
  const burningTrait = item('pyre', 'Ember Whelp', {
    subtitle: 'Chaos · Dragon',
    description: 'Innate: Cinder Scales — Deals bonus damage to Burning enemies.',
    descriptionTitle: 'Cinder Scales',
    descriptionText: 'Deals bonus damage to Burning enemies.',
    searchText: 'Cinder Scales Curio of Burning wbtheme:burning',
    badges: [{ label: '2.0', tone: 'gold' }],
  });
  const other = item('rock', 'Stone Golem', {
    subtitle: 'Nature · Golem',
    description: 'Innate: Stone Skin — Reduces incoming damage.',
    descriptionText: 'Reduces incoming damage.',
    searchText: 'Stone Skin Granite',
  });

  it('matches full trait/description text and source keywords with AND semantics', () => {
    expect(pickerItemMatches(burningTrait, ['burning'])).toBe(true);
    expect(pickerItemMatches(burningTrait, ['burning', 'scales'])).toBe(true);
    expect(pickerItemMatches(burningTrait, ['burning', 'granite'])).toBe(false);
    expect(pickerItemMatches(other, ['burning'])).toBe(false);
    // Title, subtitle, badges, meta, why and extra search text all participate.
    expect(pickerItemMatches(burningTrait, ['dragon'])).toBe(true);
    expect(pickerItemMatches(burningTrait, ['cinder', 'burning'])).toBe(true);
    expect(pickerItemMatches(burningTrait, ['wbtheme'])).toBe(true);
    const withWhy: PickerRowItem = { ...burningTrait, why: 'Great for burning teams' };
    expect(pickerItemMatches(withWhy, ['great'])).toBe(true);
    expect(pickerItemMatches(burningTrait, ['2.0'])).toBe(true);
  });

  it('scores title exact > title prefix > title words > title substring > secondary trait text', () => {
    const exact = item('exact', 'Burn');
    const prefix = item('prefix', 'Burning');
    const words = item('words', 'World Burn');
    const tokenPrefix = item('token', 'World Burning');
    const secondary = item('secondary', 'Fireball', { descriptionText: 'Deals burning damage.' });
    const scores = [exact, prefix, words, tokenPrefix, secondary].map((it) => pickerItemSearchScore(it, 'burn'));
    for (let i = 0; i < scores.length; i += 1) expect(scores[i]).toBeGreaterThan(0);
    expect(scores[0]).toBeGreaterThan(scores[1]);
    expect(scores[1]).toBeGreaterThan(scores[2]);
    expect(scores[2]).toBeGreaterThan(scores[3]);
    expect(scores[3]).toBeGreaterThan(scores[4]);
    expect(pickerItemSearchScore(other, 'burning')).toBe(-1);
    expect(rankPickerItem(exact, ['burn'])).toBe(0);
    expect(rankPickerItem(prefix, ['burn'])).toBe(1);
    expect(rankPickerItem(secondary, ['burn'])).toBe(5);
    expect(rankPickerItem(other, ['burn'])).toBe(-1);
  });

  it('ranks matching items by relevance and preserves tie order', () => {
    const items = [
      other,
      item('trait', 'Ember Whelp', { descriptionText: 'Deals damage to Burning enemies.' }),
      item('spell', 'Fireball', { descriptionText: 'Deals burning damage.' }),
      item('title', 'Burning Blast'),
    ];
    expect(rankPickerItems(items, 'burning').map((it) => it.id)).toEqual(['title', 'trait', 'spell']);
    // Both match only in secondary text with equal scores, so original order is the stable tie-break.
    const secondaryItems = [
      item('a', 'Alpha', { descriptionText: 'Applies burning.' }),
      item('b', 'Beta', { descriptionText: 'Also applies burning.' }),
    ];
    expect(rankPickerItems(secondaryItems, 'burning').map((it) => it.id)).toEqual(['a', 'b']);
  });

  it('auto-sorts by relevance while searching and uses the selected sort only for ties', () => {
    const items = [
      item('low', 'Zeta', { sortValue: 100, descriptionText: 'Mentions burning.' }),
      item('exact', 'Burn', { sortValue: 1 }),
      item('prefix', 'Burning', { sortValue: 50 }),
      item('tieA', 'Alpha Strike', { sortValue: 5, descriptionText: 'Applies burning.' }),
      item('tieB', 'Beta Strike', { sortValue: 90, descriptionText: 'Applies burning.' }),
    ];
    const sortOptions: PickerSortOption[] = [
      { id: 'power', label: 'Power', compare: (a, b) => ((b as PickerRowItem).sortValue ?? 0) - ((a as PickerRowItem).sortValue ?? 0) },
      { id: 'name-asc', label: 'Name' },
    ];
    const searchSorted = sortPickerItems(items, 'power', sortOptions, { query: 'burn' });
    expect(searchSorted.map((it) => it.id).slice(0, 2)).toEqual(['exact', 'prefix']);
    // Ties among secondary matches honor the explicit power sort (higher sortValue first).
    expect(searchSorted.map((it) => it.id).slice(2)).toEqual(['low', 'tieB', 'tieA']);
    // Explicit Relevance sort falls back to name ties when no query is present.
    expect(sortPickerItems([item('b', 'Beta'), item('a', 'Alpha')], PICKER_RELEVANCE_SORT).map((it) => it.id))
      .toEqual(['a', 'b']);
    // Without a query, the explicit sort wins outright.
    expect(sortPickerItems(items, 'power', sortOptions).map((it) => it.id)[0]).toBe('low');
  });
});

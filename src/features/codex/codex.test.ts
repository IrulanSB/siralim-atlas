import { describe, expect, it } from 'vitest';
import {
  createQueryMatcher, creatureHasStats, firstLetter, highlightSegments, prepareDoc, relevanceTierLabel,
} from './codexSearch';
import {
  CODEX_CATEGORIES, CODEX_TABS, CREATURE_SORTS, CREATURE_SORT_LABELS, artifactModGroup, categoryForCodexTab, categoryTabs, classFilterLabel,
  clampPage, codexTabForDetailTab, compareCreatureSort, creatureStatMax, detailTabForCodexTab,
  firstTabForCategory, isCodexCategory, isCodexTab, isCreatureSort, isDetailTab, isDuplicateEffectText, matchesRealmBand,
  normalizeDetailTab, orderCreatures, orderTraits, paginationRange, perkRankLabel, realmBandForDepth,
  realmBandLabel, splitSources, sourceSummary, specStamp, statBarPct, tierLabel, traitOwnerInfo,
  visibleClassFilters, type ClassFilter,
} from './codexUtils';
import { SPELL_SORT_OPTIONS } from '../../lib/spellFilters';
import {
  applyEntryParams, entryShareUrl, parseCodexUrl, writeCodexFilters,
} from './codexUrl';
import {
  entryFromString, tabForDetailTab,
} from './codexUrl';
import {
  isFavoriteIn, parseFavorites, parseRecents, recordRecentIn, toggleFavoriteIn,
} from './codexPrefs';
import type { Creature, Perk, SourceClaim, Trait } from '../../lib/types';

function creature(partial: Partial<Creature> & { id: string; name: string }): Creature {
  return {
    family: 'Abomination',
    race: 'Abomination',
    klass: 'Death',
    baseStats: null,
    traitName: '',
    traitId: '',
    materialName: '',
    materialId: '',
    sprite: null,
    isNew2_0: false,
    masteryTrait: '',
    acquisition: [],
    hasStats: false,
    ...partial,
  };
}

function stats(overrides: Partial<NonNullable<Creature['baseStats']>> = {}): NonNullable<Creature['baseStats']> {
  return { health: 100, attack: 50, intelligence: 40, defense: 60, speed: 45, total: 295, ...overrides };
}

function trait(partial: Partial<Trait> & { id: string; name: string }): Trait {
  return {
    text: '',
    textConfidence: 'verified',
    class: 'Death',
    family: 'Abomination',
    creature: 'Abomination Brute',
    materialName: 'Brute Stitches',
    materialId: 'material:brute-stitches',
    slots: ['innate', 'fusion'],
    doesNotStack: false,
    tags: {},
    acquisition: [],
    ...partial,
  };
}

function claim(kind: string, label: string): SourceClaim {
  return { kind, label, evidence: 'game-files', confidence: 'verified' };
}

describe('codex search ranking', () => {
  const docs = {
    heal: prepareDoc({ title: 'Heal', body: ['Restore health to a target.'] }),
    healer: prepareDoc({ title: 'Healer', body: ['Support passive.'] }),
    ritual: prepareDoc({ title: 'Ritual of Mending', body: ['Heal the lowest-health ally.'] }),
    healthBody: prepareDoc({ title: 'Vitality', body: ['Increases health by 20%.'] }),
    healthTitle: prepareDoc({ title: 'Health Surge', body: ['Gain maximum health.'] }),
    substring: prepareDoc({ title: 'Warded', body: ['A theatrical display of healing.'] }),
    metaOnly: prepareDoc({ title: 'Glimmer', body: ['Sparkles.'], meta: ['healing tag'] }),
    other: prepareDoc({ title: 'Fireball', body: ['Deals damage.'] }),
  };

  it('orders exact title, title prefix, title word prefix, word-boundary text, substring, metadata', () => {
    const m = createQueryMatcher('heal');
    const scores = Object.fromEntries(Object.entries(docs).map(([key, doc]) => [key, m.score(doc)]));
    expect(scores.heal).toBe(0);
    expect(scores.healer).toBe(1);
    expect(scores.healthTitle).toBe(1);
    expect(scores.ritual).toBe(3);
    expect(scores.healthBody).toBe(5);
    expect(scores.metaOnly).toBe(6);
    expect(scores.other).toBe(Number.POSITIVE_INFINITY);
    // "heal" word-boundary matches "Heal the lowest-health ally" but not "health" in the body.
    expect(m.score(docs.ritual)).toBeLessThan(m.score(docs.healthBody));
    expect(relevanceTierLabel(m.score(docs.heal), true)).toBe('exact-title');
    expect(relevanceTierLabel(m.score(docs.ritual), true)).toBe('word-boundary');
    expect(relevanceTierLabel(m.score(docs.healthBody), true)).toBe('body-substring');
  });

  it('matches inflections like heals/healing at word boundary but not health', () => {
    const m = createQueryMatcher('heal');
    expect(m.score(prepareDoc({ title: 'Spark', body: ['Heals the target.'] }))).toBe(3);
    expect(m.score(prepareDoc({ title: 'Spark', body: ['Cleansing healing winds.'] }))).toBe(3);
    expect(m.score(prepareDoc({ title: 'Spark', body: ['Mass health boost.'] }))).toBe(5);
  });

  it('requires every token (AND) across title, body and metadata', () => {
    const doc = prepareDoc({ title: 'Brute Stitches', body: ['Grants Flesh Rot.'], meta: ['mission'] });
    expect(createQueryMatcher('flesh rot').score(doc)).toBe(3);
    expect(createQueryMatcher('brute mission').score(doc)).toBe(6);
    expect(createQueryMatcher('brute fire').score(doc)).toBe(Number.POSITIVE_INFINITY);
  });

  it('is inactive for whitespace-only queries', () => {
    const m = createQueryMatcher('   ');
    expect(m.active).toBe(false);
    expect(m.tokens).toEqual([]);
    expect(m.score(docs.other)).toBe(0);
  });

  it('highlights every token case-insensitively', () => {
    const segments = highlightSegments('Heal the Health of allies', ['heal', 'allies']);
    expect(segments.filter((s) => s.match).map((s) => s.text)).toEqual(['Heal', 'Heal', 'allies']);
    expect(highlightSegments('plain text', ['zzz'])).toEqual([{ text: 'plain text', match: false }]);
  });
});

describe('creature sorting and statless handling', () => {
  const entries = [
    { item: creature({ id: 's1', name: '4080', family: 'Avatar' }), score: 0 },
    { item: creature({ id: 'c1', name: 'Zombie', family: 'Zombie', hasStats: true, baseStats: stats({ total: 300 }) }), score: 0 },
    { item: creature({ id: 'c2', name: 'Abomination Brute', family: 'Abomination', hasStats: true, baseStats: stats({ total: 500 }) }), score: 0 },
    { item: creature({ id: 'c3', name: 'Alpha', family: 'Angel', hasStats: true, baseStats: stats({ total: 400 }) }), score: 0 },
    { item: creature({ id: 's2', name: 'Aeolian', family: 'Avatar', realmDepth: null }), score: 0 },
  ];

  it('default family order puts statted creatures first by family, then statless grouped at end', () => {
    const ordered = orderCreatures(entries, 'family', false);
    expect(ordered.map((c) => c.name)).toEqual(['Abomination Brute', 'Alpha', 'Zombie', '4080', 'Aeolian']);
  });

  it('sorts by total stats descending and puts statless entries at the end', () => {
    const ordered = orderCreatures(entries, 'total', false);
    expect(ordered.map((c) => c.name)).toEqual(['Abomination Brute', 'Alpha', 'Zombie', '4080', 'Aeolian']);
  });

  it('sorts by name and depth ascending with missing depth last', () => {
    const byName = orderCreatures(entries, 'name', false);
    expect(byName.map((c) => c.name)).toEqual(['Abomination Brute', 'Alpha', 'Zombie', '4080', 'Aeolian']);
    const withDepth = entries.map((entry, index) => ({
      ...entry,
      item: { ...entry.item, realmDepth: [null, 5, 2, 9, null][index] as number | null },
    }));
    const byDepth = orderCreatures(withDepth, 'depth', false);
    expect(byDepth.filter(creatureHasStats).map((c) => c.name)).toEqual(['Abomination Brute', 'Zombie', 'Alpha']);
  });

  it('uses relevance before sort when searching, and never hides statless matches', () => {
    const scored = [
      { item: creature({ id: 'c1', name: 'Zombie', hasStats: true, baseStats: stats() }), score: 5 },
      { item: creature({ id: 'c2', name: 'Aegis Angel', family: 'Angel', hasStats: true, baseStats: stats() }), score: 0 },
      { item: creature({ id: 's1', name: '4080', family: 'Avatar' }), score: 1 },
    ];
    const ordered = orderCreatures(scored, 'family', true);
    // Statless matches are ranked within their group but stay grouped at the end.
    expect(ordered.map((c) => c.name)).toEqual(['Aegis Angel', 'Zombie', '4080']);
  });

  it('compares stats with a stable name tie-break in both directions', () => {
    const a = creature({ id: 'a', name: 'Alpha', family: 'Beta', realmDepth: 20, hasStats: true, baseStats: stats({ health: 100, total: 300 }) });
    const b = creature({ id: 'b', name: 'Beta', family: 'Alpha', realmDepth: 10, hasStats: true, baseStats: stats({ health: 120, total: 320 }) });
    const statless = creature({ id: 'c', name: 'Gamma', family: 'Gamma' });
    expect(compareCreatureSort(a, b, 'health')).toBeGreaterThan(0);
    expect(compareCreatureSort(a, b, 'health-asc')).toBeLessThan(0);
    expect(compareCreatureSort(a, b, 'total')).toBeGreaterThan(0);
    expect(compareCreatureSort(a, b, 'total-asc')).toBeLessThan(0);
    expect(compareCreatureSort(a, b, 'name')).toBeLessThan(0);
    expect(compareCreatureSort(a, b, 'name-desc')).toBeGreaterThan(0);
    expect(compareCreatureSort(a, b, 'family')).toBeGreaterThan(0);
    expect(compareCreatureSort(a, b, 'family-desc')).toBeLessThan(0);
    expect(compareCreatureSort(a, b, 'depth')).toBeGreaterThan(0);
    expect(compareCreatureSort(a, b, 'depth-desc')).toBeLessThan(0);
    // Statless / depth-less entries sort last in both directions.
    expect(compareCreatureSort(a, statless, 'health')).toBeLessThan(0);
    expect(compareCreatureSort(a, statless, 'health-asc')).toBeLessThan(0);
    expect(compareCreatureSort(statless, b, 'health-asc')).toBeGreaterThan(0);
    // Every column has both directions with distinct labels.
    for (const column of ['family', 'name', 'total', 'health', 'attack', 'intelligence', 'defense', 'speed', 'depth']) {
      expect(isCreatureSort(column), column).toBe(true);
      const pair = CREATURE_SORTS.filter((id) => id === column || id.startsWith(`${column}-`));
      expect(pair.length, column).toBe(2);
      expect(new Set(pair.map((id) => CREATURE_SORT_LABELS[id])).size, column).toBe(2);
    }
  });

  it('orders traits by family by default and by relevance while searching', () => {
    const traits = [
      { item: trait({ id: 't1', name: 'Zeta', family: 'Zombie' }), score: 5 },
      { item: trait({ id: 't2', name: 'Flesh Rot', family: 'Abomination' }), score: 0 },
    ];
    expect(orderTraits(traits, false).map((t) => t.name)).toEqual(['Flesh Rot', 'Zeta']);
    expect(orderTraits(traits, true).map((t) => t.name)).toEqual(['Flesh Rot', 'Zeta']);
  });

  it('firstLetter buckets names sensibly', () => {
    expect(firstLetter('Aegis Angel')).toBe('A');
    expect(firstLetter('4080')).toBe('#');
    expect(firstLetter('')).toBe('#');
  });
});

describe('wording and sources', () => {
  it('describes creature, mastery and unique trait owners', () => {
    const isCreature = (name: string) => name === 'Abomination Brute';
    expect(traitOwnerInfo('Abomination Brute', isCreature).label).toBe('Innate trait of Abomination Brute');
    expect(traitOwnerInfo('Mastery Trait', isCreature).label).toBe('Mastery trait');
    expect(traitOwnerInfo('Backer Trait', isCreature).label).toBe('Backer trait');
    expect(traitOwnerInfo('Zantai Material', isCreature).label).toBe('Zantai material');
    expect(traitOwnerInfo('Vlora', isCreature).label).toBe('Special trait · Vlora');
    expect(traitOwnerInfo('', isCreature).label).toBe('Owner not documented');
  });

  it('separates specific sources from generic mechanics', () => {
    const claims = [
      claim('fusion', 'Fused trait'),
      claim('traitSlot', 'Artifact Trait Slot — material: Brute Stitches'),
      claim('mission', 'Assassination Mission — target Abomination Brute'),
      claim('nether', 'Random Nether Stone trait roll'),
    ];
    const { primary, mechanics } = splitSources(claims);
    expect(primary.map((c) => c.kind)).toEqual(['mission']);
    expect(mechanics.map((c) => c.kind)).toEqual(['fusion', 'traitSlot', 'nether']);
    expect(sourceSummary(claims)).toBe('1 source · +3 methods');
    expect(sourceSummary(mechanics)).toBe('3 methods · no direct source');
    expect(sourceSummary([])).toBe('Not documented');
  });

  it('labels perk costs and spec stamps clearly', () => {
    const perk = (ranks: number, costPerRank: number) => ({ ranks, costPerRank } as Pick<Perk, 'ranks' | 'costPerRank'>);
    expect(perkRankLabel(perk(1, 100))).toBe('1 rank · 100 cost');
    expect(perkRankLabel(perk(3, 50))).toBe('3 ranks · 50 cost each');
    expect(specStamp({ abbreviation: '', name: 'Antiquarian', isNew2_0: true })).toBe('2.0');
    expect(specStamp({ abbreviation: 'AN', name: 'Animator', isNew2_0: false })).toBe('AN');
    expect(tierLabel(3)).toBe('Tier III');
  });

  it('labels the Other class filter as Any class for traits only', () => {
    expect(classFilterLabel('traits', 'Other')).toBe('Any class');
    expect(classFilterLabel('perks', 'Other')).toBe('Any class');
    expect(classFilterLabel('creatures', 'Other')).toBe('Other');
    const counts: Record<ClassFilter, number> = { All: 10, Chaos: 2, Death: 0, Life: 1, Nature: 0, Sorcery: 0, Other: 7 };
    expect(visibleClassFilters(counts, 'All', 'creatures')).toEqual(['All', 'Chaos', 'Life', 'Other']);
    expect(visibleClassFilters(counts, 'All', 'traits')).toContain('Other');
  });

  it('groups artifact properties into stat, trick and slot', () => {
    expect(artifactModGroup({ category: 'stat' })).toBe('stat');
    expect(artifactModGroup({ category: 'trick' })).toBe('trick');
    expect(artifactModGroup({ category: 'trait' })).toBe('slot');
    expect(artifactModGroup({ category: 'spell' })).toBe('slot');
  });

  it('detects gem effect text that only repeats the property name', () => {
    expect(isDuplicateEffectText('Cascading', 'Cascading')).toBe(true);
    expect(isDuplicateEffectText('Cascading', ' cascading ')).toBe(true);
    expect(isDuplicateEffectText('Cascading', '1% Chance to Attack')).toBe(false);
    expect(isDuplicateEffectText('Cascading', '')).toBe(false);
  });
});

describe('pagination helpers', () => {
  it('clamps pages safely', () => {
    expect(clampPage(0, 5)).toBe(1);
    expect(clampPage(99, 5)).toBe(5);
    expect(clampPage(Number.NaN, 5)).toBe(1);
    expect(clampPage(3, 0)).toBe(1);
  });

  it('builds a compact page list with ellipses', () => {
    expect(paginationRange(1, 1)).toEqual([1]);
    expect(paginationRange(1, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(paginationRange(1, 10)).toEqual([1, 2, 3, 'gap', 10]);
    expect(paginationRange(5, 10)).toEqual([1, 'gap', 4, 5, 6, 'gap', 10]);
    expect(paginationRange(10, 10)).toEqual([1, 'gap', 8, 9, 10]);
  });
});

describe('URL state helpers', () => {
  it('parses defaults and deep-link params', () => {
    const defaults = parseCodexUrl(new URLSearchParams('tab=perks'));
    expect(defaults.tab).toBe('perks');
    expect(defaults.query).toBe('');
    expect(defaults.sort).toBe('family');
    expect(defaults.page).toBe(1);
    expect(defaults.entry).toBeNull();

    const full = parseCodexUrl(new URLSearchParams(
      'tab=traits&q=flesh+rot&tClass=Death&tNoStack=1&tArtifact=1&sort=total&view=favorites&page=3&entryTab=creatures&entry=creature%3A4080',
    ));
    expect(full.query).toBe('flesh rot');
    expect(full.traitClass).toBe('Death');
    expect(full.traitNoStack).toBe(true);
    expect(full.traitArtifactOnly).toBe(true);
    expect(full.sort).toBe('total');
    expect(full.view).toBe('favorites');
    expect(full.page).toBe(3);
    expect(full.entry).toEqual({ tab: 'creatures', id: 'creature:4080' });
  });

  it('falls back on invalid values', () => {
    const parsed = parseCodexUrl(new URLSearchParams('tab=nope&cClass=Fire&sort=fast&page=-2&view=weird&entryTab=nope&entry=x'));
    expect(parsed.tab).toBe('creatures');
    expect(parsed.creatureClass).toBe('All');
    expect(parsed.sort).toBe('family');
    expect(parsed.page).toBe(1);
    expect(parsed.view).toBe('all');
    expect(parsed.entry).toBeNull();
  });

  it('writes compact params and preserves unrelated keys', () => {
    const params = new URLSearchParams('tab=traits&utm=keep&page=4&cClass=Chaos');
    const state = parseCodexUrl(params);
    state.query = 'heal';
    state.traitClass = 'Life';
    state.creatureClass = 'All';
    state.page = 1;
    state.sort = 'name';
    writeCodexFilters(params, state);
    expect(params.get('utm')).toBe('keep');
    expect(params.get('tab')).toBe('traits');
    expect(params.get('q')).toBe('heal');
    expect(params.get('tClass')).toBe('Life');
    expect(params.get('cClass')).toBeNull();
    expect(params.get('page')).toBeNull();
    expect(params.get('sort')).toBe('name');
  });

  it('sets and clears entry params', () => {
    const params = new URLSearchParams('tab=traits&q=heal');
    applyEntryParams(params, { tab: 'traits', id: 'trait:flesh-rot' });
    expect(params.get('entryTab')).toBe('traits');
    expect(params.get('entry')).toBe('trait:flesh-rot');
    applyEntryParams(params, null);
    expect(params.get('entryTab')).toBeNull();
    expect(params.get('entry')).toBeNull();
    expect(params.get('q')).toBe('heal');
  });

  it('builds a shareable hash URL for an entry', () => {
    const url = new URL(entryShareUrl('https://example.test/atlas/#/codex?tab=creatures&q=heal&entryTab=creatures&entry=old', {
      tab: 'ingredients',
      id: 'material:brute-stitches',
    }));
    expect(url.hash.startsWith('#/codex?')).toBe(true);
    const params = new URLSearchParams(url.hash.split('?')[1]);
    expect(params.get('tab')).toBe('materials');
    expect(params.get('entryTab')).toBe('ingredients');
    expect(params.get('entry')).toBe('material:brute-stitches');
    expect(params.get('q')).toBe('heal');
  });
});

describe('preference helpers', () => {
  it('toggles favorites per category and tolerates bad storage', () => {
    let favorites = toggleFavoriteIn({}, 'creatures', 'creature:4080');
    expect(isFavoriteIn(favorites, 'creatures', 'creature:4080')).toBe(true);
    expect(isFavoriteIn(favorites, 'traits', 'creature:4080')).toBe(false);
    favorites = toggleFavoriteIn(favorites, 'creatures', 'creature:4080');
    expect(favorites).toEqual({});
    expect(parseFavorites('not json')).toEqual({});
    expect(parseFavorites(JSON.stringify({ creatures: ['a', 'a', 3], traits: 'bad' }))).toEqual({ creatures: ['a'] });
    expect(parseFavorites(null)).toEqual({});
  });

  it('keeps recent entries unique, newest first and capped', () => {
    let recents = recordRecentIn([], 'creatures', 'a', 1);
    recents = recordRecentIn(recents, 'traits', 'b', 2);
    recents = recordRecentIn(recents, 'creatures', 'a', 3);
    expect(recents.map((r) => `${r.tab}:${r.id}`)).toEqual(['creatures:a', 'traits:b']);
    for (let i = 0; i < 40; i += 1) recents = recordRecentIn(recents, 'spells', `s${i}`, i);
    expect(recents.length).toBe(24);
    expect(parseRecents('nope')).toEqual([]);
    expect(parseRecents(JSON.stringify([{ tab: 'traits', id: 't1', at: 5 }, { tab: 'traits', id: 't1', at: 4 }])))
      .toEqual([{ tab: 'traits', id: 't1', at: 5 }]);
  });

  it('keeps favorites and recents independent of any fixed-density setting', () => {
    const favorites = toggleFavoriteIn({}, 'spells', 'spell:fireball');
    expect(isFavoriteIn(favorites, 'spells', 'spell:fireball')).toBe(true);
    expect(parseFavorites(null)).toEqual({});
    expect(parseRecents(JSON.stringify([{ tab: 'spells', id: 'spell:fireball', at: 2 }])))
      .toEqual([{ tab: 'spells', id: 'spell:fireball', at: 2 }]);
  });
});

describe('Stage 3B Codex tabs and URL state', () => {
  it('groups the 14 content tabs into 4 categories and folds Data in as the final section', () => {
    expect(CODEX_CATEGORIES.map((c) => [c.id, c.label])).toEqual([
      ['creatures', 'Creatures'],
      ['equipment', 'Equipment'],
      ['world', 'World'],
      ['formulas', 'Formulas'],
      ['data', 'Data'],
    ]);
    expect(CODEX_CATEGORIES.map((c) => [...c.tabs])).toEqual([
      ['creatures', 'traits', 'spells', 'relics', 'specs', 'perks'],
      ['artifacts', 'gems', 'cards', 'materials'],
      ['scenarios', 'reference', 'terms'],
      ['formulas'],
      [],
    ]);
    const covered = CODEX_CATEGORIES.flatMap((c) => [...c.tabs]);
    expect(new Set(covered).size).toBe(covered.length);
    expect([...covered].sort()).toEqual(CODEX_TABS.filter((tab) => tab !== 'data').sort());
    expect(isCodexCategory('equipment')).toBe(true);
    expect(isCodexCategory('formulas')).toBe(true);
    expect(isCodexCategory('data')).toBe(true);
    expect(categoryForCodexTab('creatures')).toBe('creatures');
    expect(categoryForCodexTab('materials')).toBe('equipment');
    expect(categoryForCodexTab('reference')).toBe('world');
    expect(categoryForCodexTab('terms')).toBe('world');
    expect(categoryForCodexTab('formulas')).toBe('formulas');
    expect(categoryForCodexTab('data')).toBe('data');
    expect(categoryTabs('equipment')).toEqual(['artifacts', 'gems', 'cards', 'materials']);
    expect(categoryTabs('formulas')).toEqual(['formulas']);
    expect(categoryTabs('data')).toEqual([]);
    expect(firstTabForCategory('creatures')).toBe('creatures');
    expect(firstTabForCategory('equipment')).toBe('artifacts');
    expect(firstTabForCategory('world')).toBe('scenarios');
    expect(firstTabForCategory('formulas')).toBe('formulas');
    expect(firstTabForCategory('data')).toBe('data');
  });

  it('has 15 tabs including Materials, Scenarios, Terms, Formulas and Data with artifacts under its own id', () => {
    expect(CODEX_TABS).toHaveLength(15);
    expect(CODEX_TABS).toEqual([
      'creatures', 'traits', 'spells', 'artifacts', 'gems', 'relics', 'specs', 'perks', 'cards',
      'materials', 'scenarios', 'reference', 'terms', 'formulas', 'data',
    ]);
    expect(isCodexTab('materials')).toBe(true);
    expect(isCodexTab('scenarios')).toBe(true);
    expect(isCodexTab('terms')).toBe(true);
    expect(isCodexTab('formulas')).toBe(true);
    expect(isCodexTab('data')).toBe(true);
    expect(isCodexTab('artifacts')).toBe(true);
    expect(isCodexTab('nope')).toBe(false);
    expect(isDetailTab('artifacts')).toBe(true);
    expect(isDetailTab('scenarios')).toBe(true);
    expect(isDetailTab('terms')).toBe(true);
    expect(isDetailTab('formulas')).toBe(true);
    expect(isDetailTab('reference')).toBe(true);
    expect(isDetailTab('ingredients')).toBe(true);
    expect(isDetailTab('materials')).toBe(false);
    expect(isDetailTab('data')).toBe(false);
  });

  it('maps tabs to detail keys and back, including legacy materials aliases', () => {
    expect(detailTabForCodexTab('artifacts')).toBe('artifacts');
    expect(detailTabForCodexTab('materials')).toBe('ingredients');
    expect(detailTabForCodexTab('scenarios')).toBe('scenarios');
    expect(detailTabForCodexTab('terms')).toBe('terms');
    expect(detailTabForCodexTab('formulas')).toBe('formulas');
    expect(detailTabForCodexTab('reference')).toBe('reference');
    expect(detailTabForCodexTab('data')).toBeNull();
    expect(codexTabForDetailTab('ingredients')).toBe('materials');
    expect(codexTabForDetailTab('artifacts')).toBe('artifacts');
    expect(codexTabForDetailTab('scenarios')).toBe('scenarios');
    expect(codexTabForDetailTab('terms')).toBe('terms');
    expect(codexTabForDetailTab('formulas')).toBe('formulas');
    expect(codexTabForDetailTab('reference')).toBe('reference');
    expect(tabForDetailTab('ingredients')).toBe('materials');
    expect(normalizeDetailTab('materials', 'artmod:attackdamage')).toBe('artifacts');
    expect(normalizeDetailTab('materials', 'material:brute-stitches')).toBe('ingredients');
    expect(normalizeDetailTab('ingredients', 'material:brute-stitches')).toBe('ingredients');
    expect(normalizeDetailTab('nope', 'x')).toBeNull();
    expect(entryFromString('materials:artmod:attackdamage')).toEqual({ tab: 'artifacts', id: 'artmod:attackdamage' });
  });

  it('parses the new tab values and filters from the URL', () => {
    const materials = parseCodexUrl(new URLSearchParams('tab=materials'));
    expect(materials.tab).toBe('materials');
    expect(materials.materialSource).toBe('all');
    expect(materials.materialAcquisition).toBe('all');
    expect(materials.dataView).toBe('explorer');

    const scenarios = parseCodexUrl(new URLSearchParams('tab=scenarios&scCat=gate&scPolicy=proxy&scSort=depth'));
    expect(scenarios.tab).toBe('scenarios');
    expect(scenarios.scenarioCategory).toBe('gate');
    expect(scenarios.scenarioPolicy).toBe('proxy');
    expect(scenarios.scenarioSort).toBe('depth');

    const data = parseCodexUrl(new URLSearchParams('tab=data&dataView=explorer'));
    expect(data.tab).toBe('data');
    expect(data.dataView).toBe('explorer');
    expect(data.dataSection).toBe('explorer:all');

    const dataOverview = parseCodexUrl(new URLSearchParams('tab=data&dataView=overview'));
    expect(dataOverview.dataView).toBe('overview');
    expect(dataOverview.dataSection).toBe('overview');

    const coverage = parseCodexUrl(new URLSearchParams('tab=data&dataSection=coverage'));
    expect(coverage.tab).toBe('data');
    expect(coverage.dataView).toBe('overview');
    expect(coverage.dataSection).toBe('coverage');

    const reference = parseCodexUrl(new URLSearchParams('entry=god%3Aaeolian'));
    expect(reference.tab).toBe('reference');
    expect(reference.entry).toEqual({ tab: 'reference', id: 'god:aeolian' });

    const formula = parseCodexUrl(new URLSearchParams('tab=formulas&entry=formula%3Aspell-gem-capacity'));
    expect(formula.tab).toBe('formulas');
    expect(formula.entry).toEqual({ tab: 'formulas', id: 'formula:spell-gem-capacity' });
    const formulaShort = parseCodexUrl(new URLSearchParams('entry=formula%3Aattack-damage'));
    expect(formulaShort.tab).toBe('formulas');
    expect(formulaShort.entry).toEqual({ tab: 'formulas', id: 'formula:attack-damage' });

    const filters = parseCodexUrl(new URLSearchParams('tab=materials&mSrc=both&mAcq=godShop'));
    expect(filters.materialSource).toBe('both');
    expect(filters.materialAcquisition).toBe('godShop');

    const bad = parseCodexUrl(new URLSearchParams('tab=materials&mSrc=game+wiki&mAcq=x&scCat=x&scPolicy=x&scSort=x&dataView=x&dataSection=x&rdBand=x&cSrc=x'));
    expect(bad.dataSection).toBe('explorer:all');
    expect(bad.materialSource).toBe('all');
    expect(bad.materialAcquisition).toBe('all');
    expect(bad.scenarioCategory).toBe('all');
    expect(bad.scenarioPolicy).toBe('all');
    expect(bad.scenarioSort).toBe('name');
    expect(bad.dataView).toBe('explorer');
    expect(bad.realmBand).toBe('all');
    expect(bad.creatureSource).toBe('all');
  });

  it('parses and writes creature family/race/realm-band/source filters + preserves dataView=explorer', () => {
    const params = new URLSearchParams('tab=creatures&dataView=explorer&family=Abomination&race=Abomination&rdBand=30-74&cSrc=wiki&cClass=Death&cNew=1');
    const state = parseCodexUrl(params);
    expect(state.creatureFamily).toBe('Abomination');
    expect(state.creatureRace).toBe('Abomination');
    expect(state.realmBand).toBe('30-74');
    expect(state.creatureSource).toBe('wiki');
    expect(state.dataView).toBe('explorer');
    writeCodexFilters(params, state);
    expect(params.get('family')).toBe('Abomination');
    expect(params.get('race')).toBe('Abomination');
    expect(params.get('rdBand')).toBe('30-74');
    expect(params.get('cSrc')).toBe('wiki');
    expect(params.get('dataView')).toBe('explorer');

    // Overview writes dataView=overview; clearing new filters removes them.
    params.set('dataView', 'overview');
    writeCodexFilters(params, { ...state, creatureFamily: '', creatureRace: '', realmBand: 'all', creatureSource: 'all', dataView: 'overview' });
    expect(params.get('family')).toBeNull();
    expect(params.get('race')).toBeNull();
    expect(params.get('rdBand')).toBeNull();
    expect(params.get('cSrc')).toBeNull();
    expect(params.get('dataView')).toBe('overview');
  });

  it('normalizes legacy artifact deep links but keeps plain ?tab=materials on the Materials tab', () => {
    const legacy = parseCodexUrl(new URLSearchParams('tab=materials&entryTab=materials&entry=artmod%3Aattackdamage'));
    expect(legacy.tab).toBe('artifacts');
    expect(legacy.entry).toEqual({ tab: 'artifacts', id: 'artmod:attackdamage' });

    const material = parseCodexUrl(new URLSearchParams('tab=materials&entryTab=ingredients&entry=material%3Abrute-stitches'));
    expect(material.tab).toBe('materials');
    expect(material.entry).toEqual({ tab: 'ingredients', id: 'material:brute-stitches' });

    const scenario = parseCodexUrl(new URLSearchParams('tab=scenarios&entryTab=scenarios&entry=scenario%3Agate%3A4080%3Ad1'));
    expect(scenario.tab).toBe('scenarios');
    expect(scenario.entry).toEqual({ tab: 'scenarios', id: 'scenario:gate:4080:d1' });
  });

  it('writes and clears the new filter params while preserving unrelated keys', () => {
    const params = new URLSearchParams('tab=data&dataView=overview&mSrc=both&mAcq=godShop&scCat=gate&scPolicy=proxy&scSort=depth&utm=keep');
    const state = parseCodexUrl(params);
    expect(state.materialSource).toBe('both');
    writeCodexFilters(params, {
      ...state,
      materialSource: 'all',
      materialAcquisition: 'all',
      scenarioCategory: 'all',
      scenarioPolicy: 'all',
      scenarioSort: 'name',
      dataView: 'overview',
    });
    expect(params.get('utm')).toBe('keep');
    expect(params.get('tab')).toBe('data');
    expect(params.get('mSrc')).toBeNull();
    expect(params.get('mAcq')).toBeNull();
    expect(params.get('scCat')).toBeNull();
    expect(params.get('scPolicy')).toBeNull();
    expect(params.get('scSort')).toBeNull();
    expect(params.get('dataView')).toBe('overview');
  });

  it('accepts bidirectional sort ids for creatures, spells and scenarios', () => {
    expect(parseCodexUrl(new URLSearchParams('tab=creatures&sort=health-asc')).sort).toBe('health-asc');
    expect(parseCodexUrl(new URLSearchParams('tab=creatures&sort=name-desc')).sort).toBe('name-desc');
    expect(parseCodexUrl(new URLSearchParams('tab=creatures&sort=bogus')).sort).toBe('family');
    expect(parseCodexUrl(new URLSearchParams('tab=scenarios&scSort=depth-desc')).scenarioSort).toBe('depth-desc');
    expect(parseCodexUrl(new URLSearchParams('tab=scenarios&scSort=category-desc')).scenarioSort).toBe('category-desc');
    expect(parseCodexUrl(new URLSearchParams('tab=scenarios&scSort=bogus')).scenarioSort).toBe('name');
    // Spell sort ids come from the shared spellFilters list, so any published direction round-trips.
    const ids = SPELL_SORT_OPTIONS.map((option) => option.id);
    expect(ids).toContain('name-asc');
    expect(ids).toContain('name-desc');
    const last = ids[ids.length - 1];
    expect(parseCodexUrl(new URLSearchParams(`tab=spells&spSort=${last}`)).spellSort).toBe(last);
    expect(parseCodexUrl(new URLSearchParams('tab=spells&spSort=bogus')).spellSort).toBe('name-asc');
  });

  it('infers tab and entryTab from short deep links like #/codex?entry=term:confused', () => {
    const term = parseCodexUrl(new URLSearchParams('entry=term%3Aconfused'));
    expect(term.tab).toBe('terms');
    expect(term.entry).toEqual({ tab: 'terms', id: 'term:confused' });
    expect(term.termCat).toBe('all');

    const creature = parseCodexUrl(new URLSearchParams('entry=creature%3A4080'));
    expect(creature.tab).toBe('creatures');
    expect(creature.entry).toEqual({ tab: 'creatures', id: 'creature:4080' });

    const material = parseCodexUrl(new URLSearchParams('entry=material%3Abrute-stitches'));
    expect(material.tab).toBe('materials');
    expect(material.entry).toEqual({ tab: 'ingredients', id: 'material:brute-stitches' });

    const scenario = parseCodexUrl(new URLSearchParams('entry=falsegod%3Amindwurm'));
    expect(scenario.tab).toBe('scenarios');
    expect(scenario.entry).toEqual({ tab: 'scenarios', id: 'falsegod:mindwurm' });

    // Explicit params still win over inference; unrelated/garbage ids stay unresolved.
    const explicitOther = parseCodexUrl(new URLSearchParams('tab=creatures&entryTab=terms&entry=term%3Ablind'));
    expect(explicitOther.tab).toBe('creatures');
    expect(explicitOther.entry).toEqual({ tab: 'terms', id: 'term:blind' });
    expect(parseCodexUrl(new URLSearchParams('entry=not-an-entity')).entry).toBeNull();
  });

  it('parses, writes and clears the glossary category filter on the Terms tab', () => {
    const params = new URLSearchParams('tab=terms&termCat=status&entryTab=terms&entry=term%3Aconfused&utm=keep');
    const state = parseCodexUrl(params);
    expect(state.tab).toBe('terms');
    expect(state.termCat).toBe('status');
    expect(state.entry).toEqual({ tab: 'terms', id: 'term:confused' });
    writeCodexFilters(params, state);
    expect(params.get('termCat')).toBe('status');
    expect(params.get('entry')).toBe('term:confused');
    expect(params.get('utm')).toBe('keep');
    writeCodexFilters(params, { ...state, termCat: 'all' });
    expect(params.get('termCat')).toBeNull();
    expect(parseCodexUrl(new URLSearchParams('tab=terms&termCat=bogus')).termCat).toBe('all');
  });

  it('shares glossary term entries under the Terms tab', () => {
    const url = new URL(entryShareUrl('https://example.test/atlas/#/codex?tab=terms&termCat=status', {
      tab: 'terms', id: 'term:confused',
    }));
    const params = new URLSearchParams(url.hash.split('?')[1]);
    expect(params.get('tab')).toBe('terms');
    expect(params.get('entryTab')).toBe('terms');
    expect(params.get('entry')).toBe('term:confused');
    expect(params.get('termCat')).toBe('status');
  });

  it('shares entries under their hosting tabs', () => {
    const artifact = new URL(entryShareUrl('https://example.test/atlas/#/codex?tab=artifacts', {
      tab: 'artifacts', id: 'artmod:attackdamage',
    }));
    expect(new URLSearchParams(artifact.hash.split('?')[1]).get('entryTab')).toBe('artifacts');

    const scenario = new URL(entryShareUrl('https://example.test/atlas/#/codex?tab=scenarios&q=gate', {
      tab: 'scenarios', id: 'scenario:gate:4080:d1',
    }));
    const params = new URLSearchParams(scenario.hash.split('?')[1]);
    expect(params.get('tab')).toBe('scenarios');
    expect(params.get('entryTab')).toBe('scenarios');
    expect(params.get('entry')).toBe('scenario:gate:4080:d1');
    expect(params.get('q')).toBe('gate');
  });

  it('migrates legacy materials favorites and recents to artifact keys', () => {
    expect(parseFavorites(JSON.stringify({ materials: ['artmod:attackdamage'], ingredients: ['material:x'] })))
      .toEqual({ artifacts: ['artmod:attackdamage'], ingredients: ['material:x'] });
    expect(parseRecents(JSON.stringify([
      { tab: 'materials', id: 'artmod:attackdamage', at: 3 },
      { tab: 'ingredients', id: 'material:x', at: 2 },
      { tab: 'scenarios', id: 'scenario:gate:4080:d1', at: 1 },
    ]))).toEqual([
      { tab: 'artifacts', id: 'artmod:attackdamage', at: 3 },
      { tab: 'ingredients', id: 'material:x', at: 2 },
      { tab: 'scenarios', id: 'scenario:gate:4080:d1', at: 1 },
    ]);
  });
});

describe('realm depth bands and creature stat bars', () => {
  it('classifies and filters realm depth bands', () => {
    expect(realmBandForDepth(null)).toBe('unknown');
    expect(realmBandForDepth(undefined)).toBe('unknown');
    expect(realmBandForDepth(1)).toBe('1-29');
    expect(realmBandForDepth(29)).toBe('1-29');
    expect(realmBandForDepth(30)).toBe('30-74');
    expect(realmBandForDepth(74)).toBe('30-74');
    expect(realmBandForDepth(75)).toBe('75-99');
    expect(realmBandForDepth(99)).toBe('75-99');
    expect(realmBandForDepth(100)).toBe('100-239');
    expect(realmBandForDepth(239)).toBe('100-239');
    expect(realmBandForDepth(240)).toBe('240+');
    expect(realmBandForDepth(415)).toBe('240+');
    expect(matchesRealmBand(64, 'all')).toBe(true);
    expect(matchesRealmBand(null, 'all')).toBe(true);
    expect(matchesRealmBand(null, 'unknown')).toBe(true);
    expect(matchesRealmBand(64, 'unknown')).toBe(false);
    expect(matchesRealmBand(64, '30-74')).toBe(true);
    expect(matchesRealmBand(75, '30-74')).toBe(false);
    expect(matchesRealmBand(240, '240+')).toBe(true);
    expect(realmBandLabel('100-239')).toBe('RD 100\u2013239');
  });

  it('computes column maxes and bar percentages with a visible floor', () => {
    const max = creatureStatMax([
      creature({ id: 'a', name: 'A', hasStats: true, baseStats: stats({ health: 40, attack: 20, intelligence: 18, defense: 22, speed: 24, total: 124 }) }),
      creature({ id: 'b', name: 'B', hasStats: true, baseStats: stats({ health: 30, attack: 30, intelligence: 16, defense: 20, speed: 21, total: 117 }) }),
      creature({ id: 'c', name: 'C' }),
    ]);
    expect(max).toEqual({ health: 40, attack: 30, intelligence: 18, defense: 22, speed: 24, total: 124 });
    expect(statBarPct(20, 40)).toBe(50);
    expect(statBarPct(40, 40)).toBe(100);
    expect(statBarPct(1, 120)).toBe(4);
    expect(statBarPct(0, 0)).toBe(0);
  });
});

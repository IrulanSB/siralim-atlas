import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { CardSet, Material, Relic, ScenarioDef, ScenarioEnemySpec, SourceClaim, Creature, Perk, ReferenceData, Trait } from '../../lib/types';
import { GLOSSARY_ENTRIES, resolveGlossaryEntry } from '../../data/glossary';
import { ALL_FORMULAS, FORMULA_GROUPS } from '../../data/formulas';
import { formulaCodexHref } from '../../lib/formulaCodex';
import { REFERENCE_SECTIONS, referenceEntries, referenceEntryById, referenceEntrySectionCounts, referenceIdBuilders } from '../../lib/referenceEntries';
import { SPELL_SORT_OPTIONS } from '../../lib/spellFilters';
import { testData, testIndex } from '../playbook/playbookTestFixtures';
import { createQueryMatcher, creatureHasStats, firstLetter, highlightSegments, prepareDoc, relevanceTierLabel } from './codexSearch';
import {
  CODEX_CATEGORIES, CODEX_TABS, CREATURE_SORTS, CREATURE_SORT_LABELS, artifactModGroup, categoryForCodexTab, categoryTabs,
  classFilterLabel, clampPage, codexTabForDetailTab, compareCreatureSort, creatureStatMax, detailTabForCodexTab,
  firstTabForCategory, isCodexCategory, isCodexTab, isCreatureSort, isDetailTab, isDuplicateEffectText, matchesRealmBand,
  normalizeDetailTab, orderCreatures, orderTraits, paginationRange, perkRankLabel, realmBandForDepth, realmBandLabel,
  splitSources, sourceSummary, specStamp, statBarPct, tierLabel, traitOwnerInfo, visibleClassFilters, type ClassFilter,
  type DetailRef,
} from './codexUtils';
import {
  applyEntryParams, entryFromString, entryShareUrl, parseCodexUrl, tabForDetailTab, writeCodexFilters,
} from './codexUrl';
import {
  RAIL_COLLAPSED_KEY, isFavoriteIn, parseFavorites, parseRailCollapsed, parseRecents, readRailCollapsed,
  recordRecentIn, toggleFavoriteIn, writeRailCollapsed,
} from './codexPrefs';
import {
  MATERIAL_ACQUISITION_FILTERS, MATERIAL_ACQUISITION_LABELS, SCENARIO_CATEGORIES, SCENARIO_CATEGORY_LABELS,
  SCENARIO_POLICY_LABELS, compareScenarioSort, isScenarioSimulatable, matchesSourceToneFilter, materialAcquisition,
  materialSourceTone, pickSimulateBuildId, scenarioCategoryLabel, scenarioSourceTone, simulateScenarioHref,
  sourceLabelForTone, summarizeScenarioEnemies, summarizeScenarioEnemy, type MaterialAcquisition, type MaterialSourceFilter,
} from './codexCollections';
import { codexEntryRoute, resolveCodexEntrySummary } from './codexEntries';
import { buildCodexDocs } from './codexDocs';
import { CodexFormulas, formulaHonestyChipClass, formulaHonestyTone } from './CodexFormulas';
import {
  TRAIT_PREVIEW_CLOSE_DELAY_MS, TRAIT_PREVIEW_GAP, TRAIT_PREVIEW_HOVER_MARGIN, computeTraitPreviewPosition,
  isPointNearTraitPreviewCluster, previewTriggerKindForFocus, previewTriggerKindForPointer, traitPreviewHasName,
  traitPreviewOpenDelay, traitPreviewRectsOverlap, traitPreviewSource, traitPreviewText, type TraitPreviewAnchor,
} from './codexTraitPreview';
import { Highlight, TextConfidence, Disclosure, CodexSourceChip, PrimarySourceSection } from './CodexBits';
import { CreatureResults } from './CodexResults';
import { TraitPreviewCard } from './CodexTraitPreviewView';
import { normalizeCodexClaims } from './codexUtils';

function creature(partial: Partial<Creature> & { id: string; name: string }): Creature {
  return {
    family: 'Abomination', race: 'Abomination', klass: 'Death', baseStats: null, traitName: '', traitId: '',
    materialName: '', materialId: '', sprite: null, isNew2_0: false, masteryTrait: '', acquisition: [], hasStats: false,
    ...partial,
  };
}

function stats(overrides: Partial<NonNullable<Creature['baseStats']>> = {}): NonNullable<Creature['baseStats']> {
  return { health: 100, attack: 50, intelligence: 40, defense: 60, speed: 45, total: 295, ...overrides };
}

function trait(partial: Partial<Trait> & { id: string; name: string }): Trait {
  return {
    text: '', textConfidence: 'verified', class: 'Death', family: 'Abomination', creature: 'Abomination Brute',
    materialName: 'Brute Stitches', materialId: 'material:brute-stitches', slots: ['innate', 'fusion'],
    doesNotStack: false, tags: {}, acquisition: [], ...partial,
  };
}

function claim(kind: string, label: string, evidence = 'game-files'): SourceClaim {
  return { kind, label, evidence, confidence: 'verified' };
}

const scenario = (overrides: Partial<ScenarioDef> & Pick<ScenarioDef, 'id' | 'name'>): ScenarioDef => ({
  category: 'realm', description: '', confidence: 'derived', statsPolicy: 'data-backed', objective: 'clear', waves: [], ...overrides,
});

describe('codex search, sorting and pagination', () => {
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

  it('ranks exact, prefix, word-boundary, substring and metadata matches with inflections and AND tokens', () => {
    const m = createQueryMatcher('heal');
    const scores = Object.fromEntries(Object.entries(docs).map(([key, doc]) => [key, m.score(doc)]));
    expect(scores.heal).toBe(0);
    expect(scores.healer).toBe(1);
    expect(scores.healthTitle).toBe(1);
    expect(scores.ritual).toBe(3);
    expect(scores.healthBody).toBe(5);
    expect(scores.metaOnly).toBe(6);
    expect(scores.other).toBe(Number.POSITIVE_INFINITY);
    expect(m.score(docs.ritual)).toBeLessThan(m.score(docs.healthBody));
    expect(relevanceTierLabel(m.score(docs.heal), true)).toBe('exact-title');
    expect(relevanceTierLabel(m.score(docs.ritual), true)).toBe('word-boundary');
    expect(relevanceTierLabel(m.score(docs.healthBody), true)).toBe('body-substring');
    expect(m.score(prepareDoc({ title: 'Spark', body: ['Heals the target.'] }))).toBe(3);
    expect(m.score(prepareDoc({ title: 'Spark', body: ['Cleansing healing winds.'] }))).toBe(3);
    expect(m.score(prepareDoc({ title: 'Spark', body: ['Mass health boost.'] }))).toBe(5);

    const doc = prepareDoc({ title: 'Brute Stitches', body: ['Grants Flesh Rot.'], meta: ['mission'] });
    expect(createQueryMatcher('flesh rot').score(doc)).toBe(3);
    expect(createQueryMatcher('brute mission').score(doc)).toBe(6);
    expect(createQueryMatcher('brute fire').score(doc)).toBe(Number.POSITIVE_INFINITY);

    const inactive = createQueryMatcher('   ');
    expect(inactive.active).toBe(false);
    expect(inactive.tokens).toEqual([]);
    expect(inactive.score(docs.other)).toBe(0);
  });

  it('highlights every token case-insensitively', () => {
    const segments = highlightSegments('Heal the Health of allies', ['heal', 'allies']);
    expect(segments.filter((s) => s.match).map((s) => s.text)).toEqual(['Heal', 'Heal', 'allies']);
    expect(highlightSegments('plain text', ['zzz'])).toEqual([{ text: 'plain text', match: false }]);
  });

  it('sorts creatures with statless entries last, relevance first while searching and bidirectional tie-breaks', () => {
    const entries = [
      { item: creature({ id: 's1', name: '4080', family: 'Avatar' }), score: 0 },
      { item: creature({ id: 'c1', name: 'Zombie', family: 'Zombie', hasStats: true, baseStats: stats({ total: 300 }) }), score: 0 },
      { item: creature({ id: 'c2', name: 'Abomination Brute', family: 'Abomination', hasStats: true, baseStats: stats({ total: 500 }) }), score: 0 },
      { item: creature({ id: 'c3', name: 'Alpha', family: 'Angel', hasStats: true, baseStats: stats({ total: 400 }) }), score: 0 },
      { item: creature({ id: 's2', name: 'Aeolian', family: 'Avatar', realmDepth: null }), score: 0 },
    ];
    expect(orderCreatures(entries, 'family', false).map((c) => c.name)).toEqual(['Abomination Brute', 'Alpha', 'Zombie', '4080', 'Aeolian']);
    expect(orderCreatures(entries, 'total', false).map((c) => c.name)).toEqual(['Abomination Brute', 'Alpha', 'Zombie', '4080', 'Aeolian']);
    expect(orderCreatures(entries, 'name', false).map((c) => c.name)).toEqual(['Abomination Brute', 'Alpha', 'Zombie', '4080', 'Aeolian']);
    const withDepth = entries.map((entry, index) => ({
      ...entry, item: { ...entry.item, realmDepth: [null, 5, 2, 9, null][index] as number | null },
    }));
    expect(orderCreatures(withDepth, 'depth', false).filter(creatureHasStats).map((c) => c.name)).toEqual(['Abomination Brute', 'Zombie', 'Alpha']);
    const scored = [
      { item: creature({ id: 'c1', name: 'Zombie', hasStats: true, baseStats: stats() }), score: 5 },
      { item: creature({ id: 'c2', name: 'Aegis Angel', family: 'Angel', hasStats: true, baseStats: stats() }), score: 0 },
      { item: creature({ id: 's1', name: '4080', family: 'Avatar' }), score: 1 },
    ];
    expect(orderCreatures(scored, 'family', true).map((c) => c.name)).toEqual(['Aegis Angel', 'Zombie', '4080']);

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
    expect(compareCreatureSort(a, statless, 'health')).toBeLessThan(0);
    expect(compareCreatureSort(a, statless, 'health-asc')).toBeLessThan(0);
    expect(compareCreatureSort(statless, b, 'health-asc')).toBeGreaterThan(0);
    for (const column of ['family', 'name', 'total', 'health', 'attack', 'intelligence', 'defense', 'speed', 'depth']) {
      expect(isCreatureSort(column), column).toBe(true);
      const pair = CREATURE_SORTS.filter((id) => id === column || id.startsWith(`${column}-`));
      expect(pair.length, column).toBe(2);
      expect(new Set(pair.map((id) => CREATURE_SORT_LABELS[id])).size, column).toBe(2);
    }

    const traits = [
      { item: trait({ id: 't1', name: 'Zeta', family: 'Zombie' }), score: 5 },
      { item: trait({ id: 't2', name: 'Flesh Rot', family: 'Abomination' }), score: 0 },
    ];
    expect(orderTraits(traits, false).map((t) => t.name)).toEqual(['Flesh Rot', 'Zeta']);
    expect(orderTraits(traits, true).map((t) => t.name)).toEqual(['Flesh Rot', 'Zeta']);
    expect(firstLetter('Aegis Angel')).toBe('A');
    expect(firstLetter('4080')).toBe('#');
    expect(firstLetter('')).toBe('#');
  });

  it('clamps pages and builds compact ranges; classifies realm bands and stat bars', () => {
    expect(clampPage(0, 5)).toBe(1);
    expect(clampPage(99, 5)).toBe(5);
    expect(clampPage(Number.NaN, 5)).toBe(1);
    expect(clampPage(3, 0)).toBe(1);
    expect(paginationRange(1, 1)).toEqual([1]);
    expect(paginationRange(1, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(paginationRange(1, 10)).toEqual([1, 2, 3, 'gap', 10]);
    expect(paginationRange(5, 10)).toEqual([1, 'gap', 4, 5, 6, 'gap', 10]);
    expect(paginationRange(10, 10)).toEqual([1, 'gap', 8, 9, 10]);

    expect(realmBandForDepth(null)).toBe('unknown');
    expect(realmBandForDepth(1)).toBe('1-29');
    expect(realmBandForDepth(29)).toBe('1-29');
    expect(realmBandForDepth(30)).toBe('30-74');
    expect(realmBandForDepth(74)).toBe('30-74');
    expect(realmBandForDepth(75)).toBe('75-99');
    expect(realmBandForDepth(99)).toBe('75-99');
    expect(realmBandForDepth(100)).toBe('100-239');
    expect(realmBandForDepth(239)).toBe('100-239');
    expect(realmBandForDepth(240)).toBe('240+');
    expect(matchesRealmBand(64, 'all')).toBe(true);
    expect(matchesRealmBand(null, 'all')).toBe(true);
    expect(matchesRealmBand(null, 'unknown')).toBe(true);
    expect(matchesRealmBand(64, 'unknown')).toBe(false);
    expect(matchesRealmBand(64, '30-74')).toBe(true);
    expect(matchesRealmBand(75, '30-74')).toBe(false);
    expect(matchesRealmBand(240, '240+')).toBe(true);
    expect(realmBandLabel('100-239')).toBe('RD 100\u2013239');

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

  it('labels trait owners, splits specific sources from mechanics and formats perks, specs and gems', () => {
    const isCreature = (name: string) => name === 'Abomination Brute';
    expect(traitOwnerInfo('Abomination Brute', isCreature).label).toBe('Innate trait of Abomination Brute');
    expect(traitOwnerInfo('Mastery Trait', isCreature).label).toBe('Mastery trait');
    expect(traitOwnerInfo('Backer Trait', isCreature).label).toBe('Backer trait');
    expect(traitOwnerInfo('Zantai Material', isCreature).label).toBe('Zantai material');
    expect(traitOwnerInfo('Vlora', isCreature).label).toBe('Special trait · Vlora');
    expect(traitOwnerInfo('', isCreature).label).toBe('Owner not documented');

    const claims = [
      claim('fusion', 'Fused trait'), claim('traitSlot', 'Artifact Trait Slot — material: Brute Stitches'),
      claim('mission', 'Assassination Mission — target Abomination Brute'), claim('nether', 'Random Nether Stone trait roll'),
    ];
    const { primary, mechanics } = splitSources(claims);
    expect(primary.map((c) => c.kind)).toEqual(['mission']);
    expect(mechanics.map((c) => c.kind)).toEqual(['fusion', 'traitSlot', 'nether']);
    expect(sourceSummary(claims)).toBe('1 source · +3 methods');
    expect(sourceSummary(mechanics)).toBe('3 methods · no direct source');
    expect(sourceSummary([])).toBe('Not documented');

    const perk = (ranks: number, costPerRank: number) => ({ ranks, costPerRank } as Pick<Perk, 'ranks' | 'costPerRank'>);
    expect(perkRankLabel(perk(1, 100))).toBe('1 rank · 100 cost');
    expect(perkRankLabel(perk(3, 50))).toBe('3 ranks · 50 cost each');
    expect(specStamp({ abbreviation: '', name: 'Antiquarian', isNew2_0: true })).toBe('2.0');
    expect(specStamp({ abbreviation: 'AN', name: 'Animator', isNew2_0: false })).toBe('AN');
    expect(tierLabel(3)).toBe('Tier III');
    expect(classFilterLabel('traits', 'Other')).toBe('Any class');
    expect(classFilterLabel('perks', 'Other')).toBe('Any class');
    expect(classFilterLabel('creatures', 'Other')).toBe('Other');
    const counts: Record<ClassFilter, number> = { All: 10, Chaos: 2, Death: 0, Life: 1, Nature: 0, Sorcery: 0, Other: 7 };
    expect(visibleClassFilters(counts, 'All', 'creatures')).toEqual(['All', 'Chaos', 'Life', 'Other']);
    expect(visibleClassFilters(counts, 'All', 'traits')).toContain('Other');
    const fullCounts: Record<ClassFilter, number> = { All: 1362, Chaos: 260, Death: 259, Life: 226, Nature: 301, Sorcery: 316, Other: 0 };
    expect(visibleClassFilters(fullCounts, 'All', 'creatures')).toEqual(['All', 'Chaos', 'Death', 'Life', 'Nature', 'Sorcery']);
    expect(artifactModGroup({ category: 'stat' })).toBe('stat');
    expect(artifactModGroup({ category: 'trick' })).toBe('trick');
    expect(artifactModGroup({ category: 'trait' })).toBe('slot');
    expect(artifactModGroup({ category: 'spell' })).toBe('slot');
    expect(isDuplicateEffectText('Cascading', 'Cascading')).toBe(true);
    expect(isDuplicateEffectText('Cascading', ' cascading ')).toBe(true);
    expect(isDuplicateEffectText('Cascading', '1% Chance to Attack')).toBe(false);
    expect(isDuplicateEffectText('Cascading', '')).toBe(false);
  });
});

describe('codex tabs, URL state and preferences', () => {
  it('groups tabs into categories and maps tabs/detail keys including legacy aliases', () => {
    expect(CODEX_CATEGORIES.map((c) => [c.id, c.label])).toEqual([
      ['creatures', 'Creatures'], ['equipment', 'Equipment'], ['world', 'World'], ['formulas', 'Formulas'], ['data', 'Data'],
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
    for (const cat of ['equipment', 'formulas', 'data']) expect(isCodexCategory(cat)).toBe(true);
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

    expect(CODEX_TABS).toEqual([
      'creatures', 'traits', 'spells', 'artifacts', 'gems', 'relics', 'specs', 'perks', 'cards',
      'materials', 'scenarios', 'reference', 'terms', 'formulas', 'data',
    ]);
    expect(isCodexTab('materials')).toBe(true);
    expect(isCodexTab('nope')).toBe(false);
    for (const tab of ['artifacts', 'scenarios', 'terms', 'formulas', 'reference', 'ingredients']) expect(isDetailTab(tab)).toBe(true);
    expect(isDetailTab('materials')).toBe(false);
    expect(isDetailTab('data')).toBe(false);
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

  it('parses, writes and falls back URL params for tabs, entries, filters and sorts', () => {
    const defaults = parseCodexUrl(new URLSearchParams('tab=perks'));
    expect(defaults).toMatchObject({ tab: 'perks', query: '', sort: 'family', page: 1, entry: null });
    const full = parseCodexUrl(new URLSearchParams(
      'tab=traits&q=flesh+rot&tClass=Death&tNoStack=1&tArtifact=1&sort=total&view=favorites&page=3&entryTab=creatures&entry=creature%3A4080',
    ));
    expect(full).toMatchObject({
      query: 'flesh rot', traitClass: 'Death', traitNoStack: true, traitArtifactOnly: true, sort: 'total',
      view: 'favorites', page: 3, entry: { tab: 'creatures', id: 'creature:4080' },
    });
    const bad = parseCodexUrl(new URLSearchParams('tab=nope&cClass=Fire&sort=fast&page=-2&view=weird&entryTab=nope&entry=x'));
    expect(bad).toMatchObject({ tab: 'creatures', creatureClass: 'All', sort: 'family', page: 1, view: 'all', entry: null });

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

    const entryParams = new URLSearchParams('tab=traits&q=heal');
    applyEntryParams(entryParams, { tab: 'traits', id: 'trait:flesh-rot' });
    expect(entryParams.get('entryTab')).toBe('traits');
    expect(entryParams.get('entry')).toBe('trait:flesh-rot');
    applyEntryParams(entryParams, null);
    expect(entryParams.get('entryTab')).toBeNull();
    expect(entryParams.get('entry')).toBeNull();
    expect(entryParams.get('q')).toBe('heal');

    const url = new URL(entryShareUrl('https://example.test/atlas/#/codex?tab=creatures&q=heal&entryTab=creatures&entry=old', {
      tab: 'ingredients', id: 'material:brute-stitches',
    }));
    expect(url.hash.startsWith('#/codex?')).toBe(true);
    const shared = new URLSearchParams(url.hash.split('?')[1]);
    expect(shared.get('tab')).toBe('materials');
    expect(shared.get('entryTab')).toBe('ingredients');
    expect(shared.get('entry')).toBe('material:brute-stitches');
    expect(shared.get('q')).toBe('heal');
  });

  it('round-trips Materials, Scenarios, Terms, Formulas, Data and legacy deep links with filter writes', () => {
    const materials = parseCodexUrl(new URLSearchParams('tab=materials'));
    expect(materials).toMatchObject({ tab: 'materials', materialSource: 'all', materialAcquisition: 'all', dataView: 'explorer' });
    const scenarios = parseCodexUrl(new URLSearchParams('tab=scenarios&scCat=gate&scPolicy=proxy&scSort=depth'));
    expect(scenarios).toMatchObject({ tab: 'scenarios', scenarioCategory: 'gate', scenarioPolicy: 'proxy', scenarioSort: 'depth' });
    expect(parseCodexUrl(new URLSearchParams('tab=data&dataView=explorer'))).toMatchObject({ tab: 'data', dataView: 'explorer', dataSection: 'explorer:all' });
    expect(parseCodexUrl(new URLSearchParams('tab=data&dataView=overview'))).toMatchObject({ dataView: 'explorer', dataSection: 'explorer:all' });
    expect(parseCodexUrl(new URLSearchParams('tab=data&dataSection=coverage'))).toMatchObject({ tab: 'data', dataView: 'explorer', dataSection: 'explorer:all' });
    expect(parseCodexUrl(new URLSearchParams('tab=data&dataSection=registry&dataView=overview'))).toMatchObject({ tab: 'data', dataView: 'explorer', dataSection: 'explorer:all' });
    expect(parseCodexUrl(new URLSearchParams('tab=materials&mSrc=unknown'))).toMatchObject({ materialSource: 'all' });
    expect(parseCodexUrl(new URLSearchParams('tab=creatures&cSrc=unknown'))).toMatchObject({ creatureSource: 'all' });
    expect(parseCodexUrl(new URLSearchParams('entry=god%3Aaeolian'))).toMatchObject({ tab: 'reference', entry: { tab: 'reference', id: 'god:aeolian' } });
    expect(parseCodexUrl(new URLSearchParams('tab=formulas&entry=formula%3Aspell-gem-capacity'))).toMatchObject({
      tab: 'formulas', entry: { tab: 'formulas', id: 'formula:spell-gem-capacity' },
    });
    expect(parseCodexUrl(new URLSearchParams('entry=formula%3Aattack-damage'))).toMatchObject({
      tab: 'formulas', entry: { tab: 'formulas', id: 'formula:attack-damage' },
    });
    expect(parseCodexUrl(new URLSearchParams('tab=materials&mSrc=both&mAcq=godShop'))).toMatchObject({ materialSource: 'both', materialAcquisition: 'godShop' });
    const bad = parseCodexUrl(new URLSearchParams(
      'tab=materials&mSrc=game+wiki&mAcq=x&scCat=x&scPolicy=x&scSort=x&dataView=x&dataSection=x&rdBand=x&cSrc=x',
    ));
    expect(bad).toMatchObject({
      dataSection: 'explorer:all', materialSource: 'all', materialAcquisition: 'all', scenarioCategory: 'all',
      scenarioPolicy: 'all', scenarioSort: 'name', dataView: 'explorer', realmBand: 'all', creatureSource: 'all',
    });

    const filterParams = new URLSearchParams('tab=creatures&dataView=explorer&family=Abomination&race=Abomination&rdBand=30-74&cSrc=wiki&cClass=Death&cNew=1');
    const filterState = parseCodexUrl(filterParams);
    expect(filterState).toMatchObject({
      creatureFamily: 'Abomination', creatureRace: 'Abomination', realmBand: '30-74', creatureSource: 'wiki', dataView: 'explorer',
    });
    writeCodexFilters(filterParams, filterState);
    expect(filterParams.get('family')).toBe('Abomination');
    expect(filterParams.get('race')).toBe('Abomination');
    expect(filterParams.get('rdBand')).toBe('30-74');
    expect(filterParams.get('cSrc')).toBe('wiki');
    expect(filterParams.get('dataView')).toBe('explorer');
    filterParams.set('dataView', 'overview');
    writeCodexFilters(filterParams, {
      ...filterState, creatureFamily: '', creatureRace: '', realmBand: 'all', creatureSource: 'all',
    });
    for (const key of ['family', 'race', 'rdBand', 'cSrc']) expect(filterParams.get(key)).toBeNull();
    expect(filterParams.get('dataView')).toBeNull();

    expect(parseCodexUrl(new URLSearchParams('tab=materials&entryTab=materials&entry=artmod%3Aattackdamage'))).toMatchObject({
      tab: 'artifacts', entry: { tab: 'artifacts', id: 'artmod:attackdamage' },
    });
    expect(parseCodexUrl(new URLSearchParams('tab=materials&entryTab=ingredients&entry=material%3Abrute-stitches'))).toMatchObject({
      tab: 'materials', entry: { tab: 'ingredients', id: 'material:brute-stitches' },
    });
    expect(parseCodexUrl(new URLSearchParams('tab=scenarios&entryTab=scenarios&entry=scenario%3Agate%3A4080%3Ad1'))).toMatchObject({
      tab: 'scenarios', entry: { tab: 'scenarios', id: 'scenario:gate:4080:d1' },
    });

    const writeParams = new URLSearchParams('tab=data&dataView=overview&mSrc=both&mAcq=godShop&scCat=gate&scPolicy=proxy&scSort=depth&utm=keep');
    const writeState = parseCodexUrl(writeParams);
    expect(writeState.materialSource).toBe('both');
    writeCodexFilters(writeParams, {
      ...writeState, materialSource: 'all', materialAcquisition: 'all', scenarioCategory: 'all',
      scenarioPolicy: 'all', scenarioSort: 'name',
    });
    expect(writeParams.get('utm')).toBe('keep');
    expect(writeParams.get('tab')).toBe('data');
    for (const key of ['mSrc', 'mAcq', 'scCat', 'scPolicy', 'scSort']) expect(writeParams.get(key)).toBeNull();
    expect(writeParams.get('dataView')).toBeNull();

    expect(parseCodexUrl(new URLSearchParams('tab=creatures&sort=health-asc')).sort).toBe('health-asc');
    expect(parseCodexUrl(new URLSearchParams('tab=creatures&sort=name-desc')).sort).toBe('name-desc');
    expect(parseCodexUrl(new URLSearchParams('tab=creatures&sort=bogus')).sort).toBe('family');
    expect(parseCodexUrl(new URLSearchParams('tab=scenarios&scSort=depth-desc')).scenarioSort).toBe('depth-desc');
    expect(parseCodexUrl(new URLSearchParams('tab=scenarios&scSort=category-desc')).scenarioSort).toBe('category-desc');
    expect(parseCodexUrl(new URLSearchParams('tab=scenarios&scSort=bogus')).scenarioSort).toBe('name');
    const spellSortIds = SPELL_SORT_OPTIONS.map((option) => option.id);
    expect(spellSortIds).toEqual(expect.arrayContaining(['name-asc', 'name-desc']));
    const lastSort = spellSortIds[spellSortIds.length - 1];
    expect(parseCodexUrl(new URLSearchParams(`tab=spells&spSort=${lastSort}`)).spellSort).toBe(lastSort);
    expect(parseCodexUrl(new URLSearchParams('tab=spells&spSort=bogus')).spellSort).toBe('name-asc');

    expect(parseCodexUrl(new URLSearchParams('entry=term%3Aconfused'))).toMatchObject({
      tab: 'terms', entry: { tab: 'terms', id: 'term:confused' }, termCat: 'all',
    });
    expect(parseCodexUrl(new URLSearchParams('entry=creature%3A4080'))).toMatchObject({ tab: 'creatures', entry: { tab: 'creatures', id: 'creature:4080' } });
    expect(parseCodexUrl(new URLSearchParams('entry=material%3Abrute-stitches'))).toMatchObject({ tab: 'materials', entry: { tab: 'ingredients', id: 'material:brute-stitches' } });
    expect(parseCodexUrl(new URLSearchParams('entry=falsegod%3Amindwurm'))).toMatchObject({ tab: 'scenarios', entry: { tab: 'scenarios', id: 'falsegod:mindwurm' } });
    expect(parseCodexUrl(new URLSearchParams('tab=creatures&entryTab=terms&entry=term%3Ablind'))).toMatchObject({
      tab: 'creatures', entry: { tab: 'terms', id: 'term:blind' },
    });
    expect(parseCodexUrl(new URLSearchParams('entry=not-an-entity')).entry).toBeNull();

    const termParams = new URLSearchParams('tab=terms&termCat=status&entryTab=terms&entry=term%3Aconfused&utm=keep');
    const termState = parseCodexUrl(termParams);
    expect(termState).toMatchObject({ tab: 'terms', termCat: 'status', entry: { tab: 'terms', id: 'term:confused' } });
    writeCodexFilters(termParams, termState);
    expect(termParams.get('termCat')).toBe('status');
    expect(termParams.get('entry')).toBe('term:confused');
    expect(termParams.get('utm')).toBe('keep');
    writeCodexFilters(termParams, { ...termState, termCat: 'all' });
    expect(termParams.get('termCat')).toBeNull();
    expect(parseCodexUrl(new URLSearchParams('tab=terms&termCat=bogus')).termCat).toBe('all');

    const termShare = new URL(entryShareUrl('https://example.test/atlas/#/codex?tab=terms&termCat=status', { tab: 'terms', id: 'term:confused' }));
    const termShareParams = new URLSearchParams(termShare.hash.split('?')[1]);
    expect(termShareParams.get('tab')).toBe('terms');
    expect(termShareParams.get('entryTab')).toBe('terms');
    expect(termShareParams.get('entry')).toBe('term:confused');
    expect(termShareParams.get('termCat')).toBe('status');
    const artifactShare = new URL(entryShareUrl('https://example.test/atlas/#/codex?tab=artifacts', { tab: 'artifacts', id: 'artmod:attackdamage' }));
    expect(new URLSearchParams(artifactShare.hash.split('?')[1]).get('entryTab')).toBe('artifacts');
    const scenarioShare = new URL(entryShareUrl('https://example.test/atlas/#/codex?tab=scenarios&q=gate', { tab: 'scenarios', id: 'scenario:gate:4080:d1' }));
    const scenarioShareParams = new URLSearchParams(scenarioShare.hash.split('?')[1]);
    expect(scenarioShareParams.get('tab')).toBe('scenarios');
    expect(scenarioShareParams.get('entryTab')).toBe('scenarios');
    expect(scenarioShareParams.get('entry')).toBe('scenario:gate:4080:d1');
    expect(scenarioShareParams.get('q')).toBe('gate');
  });

  it('toggles favorites, keeps capped recents and migrates legacy materials keys', () => {
    let favorites = toggleFavoriteIn({}, 'creatures', 'creature:4080');
    expect(isFavoriteIn(favorites, 'creatures', 'creature:4080')).toBe(true);
    expect(isFavoriteIn(favorites, 'traits', 'creature:4080')).toBe(false);
    favorites = toggleFavoriteIn(favorites, 'creatures', 'creature:4080');
    expect(favorites).toEqual({});
    expect(parseFavorites('not json')).toEqual({});
    expect(parseFavorites(JSON.stringify({ creatures: ['a', 'a', 3], traits: 'bad' }))).toEqual({ creatures: ['a'] });
    expect(parseFavorites(null)).toEqual({});
    expect(parseFavorites(JSON.stringify({ materials: ['artmod:attackdamage'], ingredients: ['material:x'] })))
      .toEqual({ artifacts: ['artmod:attackdamage'], ingredients: ['material:x'] });

    let recents = recordRecentIn([], 'creatures', 'a', 1);
    recents = recordRecentIn(recents, 'traits', 'b', 2);
    recents = recordRecentIn(recents, 'creatures', 'a', 3);
    expect(recents.map((r) => `${r.tab}:${r.id}`)).toEqual(['creatures:a', 'traits:b']);
    for (let i = 0; i < 40; i += 1) recents = recordRecentIn(recents, 'spells', `s${i}`, i);
    expect(recents.length).toBe(24);
    expect(parseRecents('nope')).toEqual([]);
    expect(parseRecents(JSON.stringify([{ tab: 'traits', id: 't1', at: 5 }, { tab: 'traits', id: 't1', at: 4 }])))
      .toEqual([{ tab: 'traits', id: 't1', at: 5 }]);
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

  it('persists the Codex details rail collapse state (default expanded)', () => {
    expect(parseRailCollapsed(null)).toBe(false);
    expect(parseRailCollapsed('0')).toBe(false);
    expect(parseRailCollapsed('1')).toBe(true);
    const store = new Map<string, string>();
    const fakeStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value); },
      removeItem: (key: string) => { store.delete(key); },
      clear: () => store.clear(),
      key: (index: number) => Array.from(store.keys())[index] ?? null,
      get length() { return store.size; },
    } as Storage;
    const scope = globalThis as unknown as { window?: { localStorage: Storage } };
    const previous = scope.window;
    scope.window = { localStorage: fakeStorage };
    try {
      expect(readRailCollapsed()).toBe(false);
      writeRailCollapsed(true);
      expect(store.get(RAIL_COLLAPSED_KEY)).toBe('1');
      expect(readRailCollapsed()).toBe(true);
      writeRailCollapsed(false);
      expect(store.get(RAIL_COLLAPSED_KEY)).toBe('0');
      expect(readRailCollapsed()).toBe(false);
    } finally {
      if (previous === undefined) delete scope.window;
      else scope.window = previous;
    }
  });
});

describe('codex collections (materials, scenarios, spells)', () => {
  const materials = testData.materials;
  const scenarios = testData.scenarios.scenarios;

  it('derives materials acquisition buckets and source tones matching coverage metadata', () => {
    const counts: Record<MaterialAcquisition, number> = {
      mission: 0, godShop: 0, mastery: 0, treasure: 0, nether: 0, boss: 0, unknown: 0,
    };
    for (const material of materials) counts[materialAcquisition(material)] += 1;
    for (const [bucket, count] of Object.entries(counts)) expect(count, bucket).toBeGreaterThanOrEqual(0);
    const metaCoverage = testData.meta.coverage as unknown as { materials: { unknownOnly: number; total: number; bySource: Record<string, number> } };
    expect(counts.unknown).toBe(metaCoverage.materials.unknownOnly);
    expect(Object.values(counts).reduce((a, b) => a + b, 0)).toBe(materials.length);
    expect(materials.length).toBe(testData.meta.counts.materials);
    expect(MATERIAL_ACQUISITION_FILTERS).toHaveLength(8);
    for (const key of MATERIAL_ACQUISITION_FILTERS) expect(MATERIAL_ACQUISITION_LABELS[key].length).toBeGreaterThan(0);

    const toneCounts: Record<MaterialSourceFilter, number> = { all: 0, game: 0, wiki: 0, both: 0, unknown: 0 };
    for (const material of materials) { const tone = materialSourceTone(material); toneCounts[tone] += 1; toneCounts.all += 1; }
    const coverage = metaCoverage.materials;
    expect(toneCounts).toEqual({
      all: coverage.total,
      game: coverage.bySource.gameOnly,
      wiki: coverage.bySource.wikiOnly,
      both: coverage.bySource.gameAndWiki,
      unknown: coverage.bySource.unknownOnly,
    });
    expect(sourceLabelForTone('both')).toBe('Game + Wiki');
    expect(sourceLabelForTone('unknown')).toBe('Unknown');
    const synthetic = (acquisition: Material['acquisition']): Material => ({ id: 'material:x', name: 'X', owners: [], traits: [], acquisition });
    expect(materialSourceTone(synthetic([
      { kind: 'traitSlot', label: 'socket', evidence: 'game-files', confidence: 'verified' },
      { kind: 'unknown', label: 'none', evidence: 'none', confidence: 'unknown' },
    ]))).toBe('unknown');
    expect(materialAcquisition(synthetic([
      { kind: 'mission', label: 'mission', evidence: 'wiki', confidence: 'community' },
      { kind: 'treasure', label: 'chest', evidence: 'wiki', confidence: 'community' },
    ]))).toBe('mission');
    expect(materialAcquisition(synthetic([
      { kind: 'boss', label: 'boss', evidence: 'wiki', confidence: 'community' },
      { kind: 'special', label: 'special', evidence: 'wiki', confidence: 'community' },
    ]))).toBe('boss');
    expect(matchesSourceToneFilter('wiki', 'all')).toBe(true);
    expect(matchesSourceToneFilter('wiki', 'wiki')).toBe(true);
    expect(matchesSourceToneFilter('wiki', 'game')).toBe(false);
  });

  it('derives scenario library counts, source tones, sorting, enemy/wave summaries and simulate links', () => {
    const metaCoverage = testData.meta.coverage as unknown as { scenarios: { total: number; readiness?: Record<string, number>; bySource: Record<string, number> } };
    const categories: Record<string, number> = {};
    const policies: Record<string, number> = {};
    for (const entry of scenarios) {
      categories[entry.category] = (categories[entry.category] ?? 0) + 1;
      policies[entry.statsPolicy] = (policies[entry.statsPolicy] ?? 0) + 1;
    }
    expect(scenarios).toHaveLength(metaCoverage.scenarios.total);
    expect(testData.meta.counts.scenarios).toBe(metaCoverage.scenarios.total);
    expect(SCENARIO_CATEGORIES).toEqual(['realm', 'story', 'nether', 'gate', 'master', 'falsegod']);
    expect(Object.keys(categories).sort()).toEqual([...SCENARIO_CATEGORIES].sort());
    expect(Object.values(categories).reduce((a, b) => a + b, 0)).toBe(metaCoverage.scenarios.total);
    expect(Object.values(policies).reduce((a, b) => a + b, 0)).toBe(metaCoverage.scenarios.total);
    expect(categories.gate).toBeGreaterThan(0);
    expect(categories.falsegod).toBeGreaterThan(0);
    if (metaCoverage.scenarios.readiness?.profileOnly != null) {
      expect(policies['profile-only'] ?? 0).toBe(metaCoverage.scenarios.readiness.profileOnly);
    }
    for (const key of SCENARIO_CATEGORIES) {
      expect(SCENARIO_CATEGORY_LABELS[key].length).toBeGreaterThan(0);
      expect(scenarioCategoryLabel(key)).toBe(SCENARIO_CATEGORY_LABELS[key]);
    }
    expect(SCENARIO_POLICY_LABELS['profile-only']).toBe('Profile-only');

    const toneCounts = { game: 0, wiki: 0, both: 0, unknown: 0 };
    for (const entry of scenarios) toneCounts[scenarioSourceTone(entry)] += 1;
    expect(toneCounts).toEqual({
      game: metaCoverage.scenarios.bySource.gameOnly,
      wiki: metaCoverage.scenarios.bySource.wikiOnly,
      both: metaCoverage.scenarios.bySource.gameAndWiki,
      unknown: metaCoverage.scenarios.bySource.unknownOnly,
    });
    expect(toneCounts.unknown).toBe(0);

    const a = scenario({ id: 'scenario:a', name: 'Alpha', realmDepth: 30, category: 'story' });
    const b = scenario({ id: 'scenario:b', name: 'Beta', realmDepth: 10, category: 'realm' });
    const c = scenario({ id: 'scenario:c', name: 'Gamma', realmDepth: null, category: 'gate' });
    const sortNames = (sort: Parameters<typeof compareScenarioSort>[2]) => [a, b, c].sort((x, y) => compareScenarioSort(x, y, sort)).map((x) => x.name);
    expect(sortNames('name')).toEqual(['Alpha', 'Beta', 'Gamma']);
    expect(sortNames('name-desc')).toEqual(['Gamma', 'Beta', 'Alpha']);
    expect(sortNames('depth')).toEqual(['Beta', 'Alpha', 'Gamma']);
    expect(sortNames('depth-desc')).toEqual(['Alpha', 'Beta', 'Gamma']);
    expect(sortNames('category')).toEqual(['Beta', 'Alpha', 'Gamma']);
    expect(sortNames('category-desc')).toEqual(['Gamma', 'Alpha', 'Beta']);

    const enemy: ScenarioEnemySpec = {
      creatureId: 'creature:ace-luckmantria', fusionId: 'creature:club-luckmantria',
      label: 'Boss', level: 75, isBoss: true,
    };
    const info = summarizeScenarioEnemy(enemy, 0, (id) => (
      id === 'creature:ace-luckmantria' ? 'Ace Luckmantria' : id === 'creature:club-luckmantria' ? 'Club Luckmantria' : undefined
    ));
    expect(info).toMatchObject({ creatureName: 'Ace Luckmantria', fusionName: 'Club Luckmantria', label: 'Boss', level: 75, isBoss: true });
    expect(summarizeScenarioEnemy({ creatureId: 'creature:missing' }, 1, () => undefined).creatureName).toBeNull();

    const names: Record<string, string> = { 'creature:ace': 'Ace Luckmantria', 'creature:club': 'Club Luckmantria' };
    const entry = scenario({
      id: 'scenario:test', name: 'Test scenario',
      waves: [
        { enemies: [{ creatureId: 'creature:ace', label: 'Boss', isBoss: true }, { creatureId: 'creature:club' }] },
        { enemies: [{ creatureId: 'creature:ace', fusionId: 'creature:club', proxyStats: { health: 10, attack: 10, intelligence: 10, defense: 10, speed: 10 } }] },
      ],
    });
    const summary = summarizeScenarioEnemies(entry, (id) => names[id], 2);
    expect(summary).toMatchObject({
      enemyCount: 3, waveCount: 2, firstWaveCount: 2, hasBoss: true, hasProxy: true, names: ['Ace Luckmantria', 'Club Luckmantria'],
    });
    expect(summarizeScenarioEnemies(scenario({ id: 'scenario:empty', name: 'Empty', waves: [] }), () => undefined)).toEqual({
      enemyCount: 0, waveCount: 0, firstWaveCount: 0, names: [], hasBoss: false, hasProxy: false,
    });
    expect(isScenarioSimulatable({ statsPolicy: 'data-backed', waves: entry.waves })).toBe(true);
    expect(isScenarioSimulatable({ statsPolicy: 'proxy', waves: entry.waves })).toBe(true);
    expect(isScenarioSimulatable({ statsPolicy: 'profile-only', waves: entry.waves })).toBe(false);
    expect(isScenarioSimulatable({ statsPolicy: 'data-backed', waves: [] })).toBe(false);

    expect(simulateScenarioHref(null, 'scenario:x')).toBeNull();
    expect(simulateScenarioHref('', 'scenario:x')).toBeNull();
    expect(simulateScenarioHref('build-1', 'scenario:gate:4080:d1')).toBe(
      '/build/build-1/numbers?scenario=library&scenarioId=scenario%3Agate%3A4080%3Ad1',
    );
    expect(pickSimulateBuildId([])).toBeNull();
    expect(pickSimulateBuildId([
      { id: 'older', updatedAt: '2026-01-01T00:00:00.000Z' },
      { id: 'newer', updatedAt: '2026-06-01T00:00:00.000Z' },
      { id: 'bad-date', updatedAt: 'not a date' },
    ])).toBe('newer');
    expect(pickSimulateBuildId([
      { id: 'first', updatedAt: '2026-01-01T00:00:00.000Z' },
      { id: 'tie', updatedAt: '2026-01-01T00:00:00.000Z' },
    ])).toBe('tie');
  });

  it('parses and round-trips spell filter facets and sort while dropping unknown ids', () => {
    const state = parseCodexUrl(new URLSearchParams('tab=spells&sClass=Life&sNew=1&q=fire'));
    expect(state).toMatchObject({ tab: 'spells', spellClass: 'Life', spellNewOnly: true, spellSort: 'name-asc', spellFacets: {} });

    const params = new URLSearchParams(
      'tab=spells&spRole=damage,heal&spCov=exact&spSrc=godShop&spTgt=all-enemies&spChg=high&spOther=new2_0,ultimate&spSort=charges-desc&utm=keep',
    );
    const full = parseCodexUrl(params);
    expect(full.spellSort).toBe('charges-desc');
    expect(full.spellFacets).toEqual({
      role: ['damage', 'heal'], coverage: ['exact'], source: ['godShop'], targeting: ['all-enemies'],
      charges: ['high'], other: ['new2_0', 'ultimate'],
    });
    writeCodexFilters(params, full);
    expect(params.get('utm')).toBe('keep');
    expect(params.get('spSort')).toBe('charges-desc');
    expect(params.get('spRole')).toBe('damage,heal');
    expect(params.get('spCov')).toBe('exact');
    expect(params.get('spOther')).toBe('new2_0,ultimate');
    full.spellSort = 'name-asc';
    full.spellFacets = {};
    writeCodexFilters(params, full);
    for (const key of ['spSort', 'spRole', 'spCov']) expect(params.get(key)).toBeNull();
    expect(params.get('utm')).toBe('keep');

    const dropped = parseCodexUrl(new URLSearchParams('tab=spells&spSort=nope&spRole=damage,bogus&spCov=bogus&spChg=low,bad'));
    expect(dropped.spellSort).toBe('name-asc');
    expect(dropped.spellFacets).toEqual({ role: ['damage'], charges: ['low'] });
  });
});

describe('codex entry coverage and formulas', () => {
  const data = testData;
  const index = testIndex;

  function expectDeepLinkResolves(ref: DetailRef, label: string): void {
    const summary = resolveCodexEntrySummary(ref, data, index);
    expect(summary, `${label}: resolver`).not.toBeNull();
    const route = codexEntryRoute(ref);
    const query = route.slice(route.indexOf('?') + 1);
    const parsed = parseCodexUrl(new URLSearchParams(query));
    expect(parsed.entry, `${label}: parsed entry`).toEqual(ref);
    expect(parsed.tab, `${label}: hosting tab`).toBe(codexTabForDetailTab(ref.tab));
  }

  it('resolves every committed shard record and reference row with a working deep link', () => {
    const shardRefs: Array<{ label: string; tab: DetailRef['tab']; items: Array<{ id: string }> }> = [
      { label: 'creatures', tab: 'creatures', items: data.creatures },
      { label: 'traits', tab: 'traits', items: data.traits },
      { label: 'spells', tab: 'spells', items: data.spells },
      { label: 'artifacts', tab: 'artifacts', items: data.artifactMods },
      { label: 'gems', tab: 'gems', items: data.gemProps },
      { label: 'relics', tab: 'relics', items: data.relics as unknown as Relic[] },
      { label: 'specs', tab: 'specs', items: data.specs },
      { label: 'perks', tab: 'perks', items: data.perks },
      { label: 'cards', tab: 'cards', items: data.cards as unknown as CardSet[] },
      { label: 'materials', tab: 'ingredients', items: data.materials },
      { label: 'scenarios', tab: 'scenarios', items: data.scenarios.scenarios as ScenarioDef[] },
    ];
    let checked = 0;
    for (const { label, tab, items } of shardRefs) {
      expect(items.length, label).toBeGreaterThan(0);
      for (const item of items) {
        expectDeepLinkResolves({ tab, id: item.id }, `${label}:${item.id}`);
        checked += 1;
      }
    }
    expect(checked).toBe(
      data.creatures.length + data.traits.length + data.spells.length + data.artifactMods.length
      + data.gemProps.length + data.relics.length + data.specs.length + data.perks.length
      + data.cards.length + data.materials.length + data.scenarios.scenarios.length,
    );

    const entries = referenceEntries(data.reference);
    expect(entries).toHaveLength(354);
    expect(new Set(entries.map((entry) => entry.id)).size).toBe(entries.length);
    const counts = referenceEntrySectionCounts(entries);
    expect(counts).toMatchObject({
      gods: 30, avatars: 31, guilds: 5, falseGods: 10, statuses: 38, minions: 27,
      realmProperties: 67, nemesis: 16, favor: 100, realms: 30,
    });
    expect(REFERENCE_SECTIONS).toHaveLength(10);
    for (const entry of entries) {
      expect(entry.name.trim(), entry.id).not.toBe('');
      expectDeepLinkResolves({ tab: 'reference', id: entry.id }, `reference:${entry.id}`);
      expect(referenceEntryById(data.reference, entry.id)).toBe(entry);
    }
    const aeolian = referenceEntryById(data.reference, referenceIdBuilders.godRealm('Aeolian'))!;
    expect(aeolian.wikiUrls.map((link) => link.url)).toEqual([
      'https://siralimultimate.wiki.gg/wiki/Aeolian',
      'https://siralimultimate.wiki.gg/wiki/Unsullied_Meadows',
    ]);
    const hydranox = referenceEntryById(data.reference, referenceIdBuilders.falseGod('Hydranox'))!;
    expect(hydranox.wikiUrls).toEqual([{
      label: 'Hydranox False God page', url: 'https://siralimultimate.wiki.gg/wiki/Hydranox',
    }]);
    expect(hydranox.related.some((rel) => rel.kind === 'spec')).toBe(true);
    expect(hydranox.related.some((rel) => rel.kind === 'spell')).toBe(true);
    for (const status of entries.filter((entry) => entry.section === 'statuses')) {
      expect(resolveGlossaryEntry(status.name), status.name).not.toBeNull();
    }
    const ref = data.reference as unknown as ReferenceData;
    const refRows = referenceEntries(ref);
    expect(refRows.filter((entry) => entry.section === 'gods').every((entry) => entry.id.startsWith('god:'))).toBe(true);
    expect(refRows.filter((entry) => entry.section === 'realms').every((entry) => entry.id.startsWith('realmref:'))).toBe(true);
    expect(refRows.filter((entry) => entry.section === 'falseGods').every((entry) => entry.id.startsWith('falsegodref:'))).toBe(true);
    expect(refRows.every((entry) => entry.search.includes(entry.name.toLowerCase()))).toBe(true);
  });

  it('covers every glossary entry, shared reference links, unknown ids and searchable docs', () => {
    expect(GLOSSARY_ENTRIES.length).toBeGreaterThan(100);
    for (const entry of GLOSSARY_ENTRIES) {
      expectDeepLinkResolves({ tab: 'terms', id: entry.id }, `term:${entry.id}`);
      expect(resolveCodexEntrySummary({ tab: 'terms', id: entry.id }, data, index)?.title).toBe(entry.title);
    }
    expectDeepLinkResolves({ tab: 'terms', id: 'confused' }, 'term alias slug');
    expect(resolveCodexEntrySummary({ tab: 'creatures', id: 'creature:does-not-exist' }, data, index)).toBeNull();
    expect(resolveCodexEntrySummary({ tab: 'reference', id: 'god:not-a-god' }, data, index)).toBeNull();
    expect(resolveCodexEntrySummary({ tab: 'terms', id: 'term:not-a-term' }, data, index)).toBeNull();
    expect(resolveCodexEntrySummary(null, data, index)).toBeNull();
    expect(parseCodexUrl(new URLSearchParams('entry=creature%3Adoes-not-exist'))).toMatchObject({
      tab: 'creatures', entry: { tab: 'creatures', id: 'creature:does-not-exist' },
    });

    const samples: DetailRef[] = [
      { tab: 'reference', id: referenceIdBuilders.godRealm('Aeolian') },
      { tab: 'reference', id: referenceIdBuilders.realm('Forgotten Lab') },
      { tab: 'reference', id: referenceIdBuilders.avatar('4080') },
      { tab: 'reference', id: referenceIdBuilders.guild('chaos') },
      { tab: 'reference', id: referenceIdBuilders.falseGod('Hydranox') },
      { tab: 'reference', id: referenceIdBuilders.status('Agile') },
      { tab: 'reference', id: referenceIdBuilders.minion('Amalgamation') },
      { tab: 'reference', id: referenceIdBuilders.realmProperty('Always Critical Damage') },
      { tab: 'reference', id: referenceIdBuilders.nemesis('Agile') },
      { tab: 'reference', id: referenceIdBuilders.favorRank(10) },
    ];
    for (const ref of samples) {
      const short = parseCodexUrl(new URLSearchParams(`entry=${encodeURIComponent(ref.id)}`));
      expect(short.tab, ref.id).toBe('reference');
      expect(short.entry, ref.id).toEqual(ref);
      const shared = new URL(entryShareUrl('https://example.test/atlas/#/codex?tab=reference', ref));
      const params = new URLSearchParams(shared.hash.split('?')[1]);
      expect(params.get('tab')).toBe('reference');
      expect(params.get('entryTab')).toBe('reference');
      expect(params.get('entry')).toBe(ref.id);
      const routeHref = codexEntryRoute(ref);
      const hash = routeHref.startsWith('#') ? routeHref.slice(1) : routeHref;
      expect(parseCodexUrl(new URLSearchParams(hash.slice(hash.indexOf('?') + 1))).entry).not.toBeNull();
    }

    const docs = buildCodexDocs(data, index);
    expect(docs.creatures.size).toBe(data.creatures.length);
    expect(docs.traits.size).toBe(data.traits.length);
    expect(docs.spells.size).toBe(data.spells.length);
    expect(docs.artifacts.size).toBe(data.artifactMods.length);
    expect(docs.gems.size).toBe(data.gemProps.length);
    expect(docs.relics.size).toBe(data.relics.length);
    expect(docs.specs.size).toBe(data.specs.length);
    expect(docs.perks.size).toBe(data.perks.length);
    expect(docs.cards.size).toBe(data.cards.length);
    expect(docs.materials.size).toBe(data.materials.length);
    expect(docs.scenarios.size).toBe(data.scenarios.scenarios.length);
    expect(Number.isFinite(createQueryMatcher('potency party').score(docs.gems.get('gemprop:magnetic')!))).toBe(true);
    expect(Number.isFinite(createQueryMatcher('ethereal copy').score(docs.gems.get('gemprop:shared')!))).toBe(true);
  });

  it('resolves formula entries/routes/docs and renders formula groups with honesty chips', () => {
    const summary = resolveCodexEntrySummary({ tab: 'formulas', id: 'formula:spell-gem-capacity' }, data, index);
    expect(summary).toMatchObject({ tab: 'formulas', id: 'formula:spell-gem-capacity', title: 'Spell Gem slots' });
    expect(summary?.subtitle).toContain('Spell Gem capacity');
    expect(resolveCodexEntrySummary({ tab: 'formulas', id: 'formula:missing' }, data, index)).toBeNull();
    const route = codexEntryRoute({ tab: 'formulas', id: 'formula:attack-damage' });
    expect(parseCodexUrl(new URLSearchParams(route.split('?')[1]))).toMatchObject({
      tab: 'formulas', entry: { tab: 'formulas', id: 'formula:attack-damage' },
    });
    const href = formulaCodexHref('attack-damage');
    expect(parseCodexUrl(new URLSearchParams(href.slice(href.indexOf('?') + 1)))).toMatchObject({
      tab: 'formulas', entry: { tab: 'formulas', id: 'formula:attack-damage' },
    });
    const docs = buildCodexDocs(data, index);
    expect(docs.formulas.size).toBe(ALL_FORMULAS.length);
    expect(docs.formulas.get('formula:spell-gem-capacity')?.titleNorm).toBe('spell gem slots');
    for (const entry of ALL_FORMULAS) expect(docs.formulas.has(`formula:${entry.id}`)).toBe(true);

    const html = renderToStaticMarkup(createElement(CodexFormulas, {
      entries: ALL_FORMULAS, tokens: [], favorites: new Set<string>(), onOpen: () => {}, selectedId: null,
    }));
    expect(html).toContain('data-codex-formulas');
    const unescaped = html.replace(/&amp;/g, '&');
    for (const group of FORMULA_GROUPS) {
      expect(unescaped).toContain(`data-formula-group="${group.id}"`);
      expect(unescaped).toContain(group.title);
    }
    for (const entry of ALL_FORMULAS) {
      expect(html).toContain(`data-formula-id="${entry.id}"`);
      expect(html).toContain(entry.title);
      expect(html).toContain(entry.label);
    }
    expect(html).toContain('Health 100 × 42 × 0.40 = 1,680');
    expect(formulaHonestyChipClass('Game+Wiki')).toBe('codex-honesty-chip is-both');
    expect(formulaHonestyTone('Modeled')).toBe('modeled');
    expect(formulaHonestyTone('Simulated')).toBe('simulated');
    expect(formulaHonestyTone('Proxy')).toBe('proxy');

    const plainParams = new URLSearchParams('tab=data&dataSection=coverage');
    const state = parseCodexUrl(plainParams);
    expect(state).toMatchObject({ tab: 'data', dataView: 'explorer', dataSection: 'explorer:all' });
    state.dataSection = 'explorer:all';
    writeCodexFilters(plainParams, state);
    expect(plainParams.get('dataSection')).toBeNull();
    const explorerParams = new URLSearchParams('tab=data');
    const explorerState = parseCodexUrl(explorerParams);
    explorerState.dataSection = 'explorer:gemProps';
    writeCodexFilters(explorerParams, explorerState);
    expect(explorerParams.get('dataSection')).toBe('explorer:gemProps');
    expect(explorerParams.get('dataView')).toBeNull();
    const defaultParams = new URLSearchParams('tab=data');
    writeCodexFilters(defaultParams, parseCodexUrl(defaultParams));
    expect(defaultParams.get('dataSection')).toBeNull();
  });
});

describe('codex trait preview and drawer helpers', () => {
  it('maps pointer/focus triggers, delays and real trait names', () => {
    expect(traitPreviewOpenDelay('mouse')).toBe(120);
    expect(traitPreviewOpenDelay('pen')).toBe(120);
    expect(traitPreviewOpenDelay('keyboard')).toBe(0);
    expect(traitPreviewOpenDelay('touch')).toBeNull();
    expect(previewTriggerKindForPointer('mouse')).toBe('mouse');
    expect(previewTriggerKindForPointer('pen')).toBe('pen');
    expect(previewTriggerKindForPointer('touch')).toBe('touch');
    expect(previewTriggerKindForPointer(undefined)).toBe('mouse');
    expect(previewTriggerKindForFocus('mouse', true)).toBe('keyboard');
    expect(previewTriggerKindForFocus('mouse', false)).toBeNull();
    expect(previewTriggerKindForFocus('touch', true)).toBeNull();
    expect(previewTriggerKindForFocus('pen', true)).toBeNull();
    expect(traitPreviewHasName('Flesh Rot')).toBe(true);
    expect(traitPreviewHasName('   ')).toBe(false);
    expect(traitPreviewHasName(null)).toBe(false);
  });

  it('places the card without overlapping the row, flips/clamps at edges and keeps a hover bridge', () => {
    const viewport = { width: 1200, height: 800 };
    const cardRect = (pos: { left: number; top: number; maxHeight?: number }, naturalHeight: number): TraitPreviewAnchor => {
      const height = pos.maxHeight != null ? Math.min(naturalHeight, pos.maxHeight) : naturalHeight;
      return { left: pos.left, top: pos.top, right: pos.left + 388, bottom: pos.top + height };
    };
    const row: TraitPreviewAnchor = { left: 200, top: 300, right: 420, bottom: 356 };
    const pos = computeTraitPreviewPosition({ anchor: row, card: { width: 388, height: 180 }, viewport });
    expect(pos).toEqual({ left: 200, top: 356 + TRAIT_PREVIEW_GAP, placement: 'bottom' });
    expect(traitPreviewRectsOverlap(row, cardRect(pos, 180))).toBe(false);
    const lowRow: TraitPreviewAnchor = { left: 200, top: 760, right: 420, bottom: 816 };
    const flipped = computeTraitPreviewPosition({ anchor: lowRow, card: { width: 388, height: 180 }, viewport: { width: 1200, height: 900 } });
    expect(flipped).toEqual({ left: 200, top: 760 - TRAIT_PREVIEW_GAP - 180, placement: 'top' });
    expect(traitPreviewRectsOverlap(lowRow, cardRect(flipped, 180))).toBe(false);
    expect(computeTraitPreviewPosition({ anchor: { left: 2, top: 100, right: 120, bottom: 156 }, card: { width: 388, height: 200 }, viewport }).left).toBe(12);
    expect(computeTraitPreviewPosition({ anchor: { left: 1100, top: 100, right: 1190, bottom: 156 }, card: { width: 388, height: 200 }, viewport }).left)
      .toBe(viewport.width - 388 - 12);

    const tightRow: TraitPreviewAnchor = { left: 100, top: 30, right: 200, bottom: 86 };
    const tight = computeTraitPreviewPosition({
      anchor: tightRow, card: { width: 300, height: 760 }, viewport: { width: 360, height: 800 }, margin: 10, gap: 6,
    });
    expect(tight).toEqual({ left: 50, top: 92, placement: 'bottom', maxHeight: 698 });
    expect(traitPreviewRectsOverlap(tightRow, cardRect(tight, 760))).toBe(false);
    const nearBottomRow: TraitPreviewAnchor = { left: 100, top: 600, right: 200, bottom: 656 };
    const nearBottom = computeTraitPreviewPosition({ anchor: nearBottomRow, card: { width: 300, height: 500 }, viewport: { width: 800, height: 800 } });
    expect(nearBottom).toEqual({ left: 100, top: 600 - 8 - 500, placement: 'top' });
    expect(traitPreviewRectsOverlap(nearBottomRow, cardRect(nearBottom, 500))).toBe(false);
    const tinyRow: TraitPreviewAnchor = { left: 100, top: 700, right: 200, bottom: 756 };
    const tinyAbove = computeTraitPreviewPosition({ anchor: tinyRow, card: { width: 300, height: 900 }, viewport: { width: 800, height: 800 } });
    expect(tinyAbove).toMatchObject({ placement: 'top', maxHeight: 680 });
    expect(traitPreviewRectsOverlap(tinyRow, cardRect(tinyAbove, 900))).toBe(false);

    const bridgeRow: TraitPreviewAnchor = { left: 200, top: 300, right: 1450, bottom: 356 };
    const card: TraitPreviewAnchor = { left: 200, top: 364, right: 588, bottom: 520 };
    expect(isPointNearTraitPreviewCluster({ x: 300, y: 320 }, bridgeRow, card)).toBe(true);
    expect(isPointNearTraitPreviewCluster({ x: 300, y: 360 }, bridgeRow, card)).toBe(true);
    expect(isPointNearTraitPreviewCluster({ x: 300, y: 400 }, bridgeRow, card)).toBe(true);
    expect(isPointNearTraitPreviewCluster({ x: 200 - TRAIT_PREVIEW_HOVER_MARGIN + 1, y: 364 }, bridgeRow, card)).toBe(true);
    expect(isPointNearTraitPreviewCluster({ x: 200 - TRAIT_PREVIEW_HOVER_MARGIN - 2, y: 400 }, bridgeRow, card)).toBe(false);
    expect(isPointNearTraitPreviewCluster({ x: 800, y: 560 }, bridgeRow, card)).toBe(false);
    expect(isPointNearTraitPreviewCluster({ x: 300, y: 560 }, bridgeRow, card)).toBe(false);
    expect(isPointNearTraitPreviewCluster(null, bridgeRow, card)).toBe(false);
    expect(isPointNearTraitPreviewCluster({ x: 300, y: 320 }, null, null)).toBe(false);
    expect(TRAIT_PREVIEW_CLOSE_DELAY_MS).toBeGreaterThanOrEqual(120);
  });

  it('renders compact creature grid rows with sprite, class/RD chips and key stat hooks', () => {
    const rowCreature = creature({
      id: 'creature:abomination-brute',
      name: 'Abomination Brute',
      family: 'Abomination',
      klass: 'Death',
      realmDepth: 15,
      hasStats: true,
      baseStats: stats({ total: 303 }),
      traitName: 'Flesh Rot',
      materialName: 'Gore Stitches',
      materialId: 'material:gore-stitches',
    });
    const html = renderToStaticMarkup(createElement(CreatureResults, {
      rows: [
        { type: 'group', key: 'group:abomination', label: 'Abomination family', meta: '1 creature' },
        { type: 'item', key: rowCreature.id, item: rowCreature },
      ],
      tokens: [],
      favorites: new Set<string>(),
      onOpen: () => undefined,
      statMax: { health: 100, attack: 50, intelligence: 40, defense: 60, speed: 45, total: 303 },
    }));
    expect(html).toContain('Abomination family');
    expect(html).toContain('codex-creature-row');
    expect(html).toContain('codex-cg-name');
    expect(html).toContain('codex-cg-meta');
    expect(html).toContain('codex-cg-stat is-total');
    expect(html).toContain('RD 15');
    expect(html).toContain('Death');
    expect(html).toContain('codex-creature-trait');
    expect(html).not.toMatch(/\stitle=/);
  });

  it('hides undocumented source chips and placeholder claims publicly while keeping real labels', () => {
    expect(renderToStaticMarkup(createElement(CodexSourceChip, { label: 'Unknown', tone: 'unknown' }))).toBe('');
    expect(renderToStaticMarkup(createElement(CodexSourceChip, { tone: 'unknown', value: 'none' }))).toBe('');
    expect(renderToStaticMarkup(createElement(CodexSourceChip, { label: 'Game', tone: 'game' }))).toContain('Game');
    expect(renderToStaticMarkup(createElement(TextConfidence, { value: 'unknown' as Trait['textConfidence'] }))).toBe('');
    const unknownClaim: SourceClaim = { kind: 'unknown', label: 'No verified source yet', evidence: 'none', confidence: 'unknown' };
    const primary = renderToStaticMarkup(createElement(PrimarySourceSection, { claims: [unknownClaim] }));
    expect(primary).toContain('Not documented');
    expect(primary).not.toMatch(/Unknown|No verified source yet|No direct source/);
  });

  it('selects honest trait preview source/text and renders passive card, bits and drawer helpers', () => {
    expect(traitPreviewSource({ textConfidence: 'verified' })).toEqual({ label: 'Game', tone: 'game' });
    expect(traitPreviewSource({ textConfidence: 'community' })).toEqual({ label: 'Wiki', tone: 'wiki' });
    const previewClaim = (evidence: string): SourceClaim => ({ kind: 'mission', label: 'A mission', evidence, confidence: 'verified' });
    expect(traitPreviewSource({ acquisition: [previewClaim('verified'), previewClaim('community')] })).toEqual({ label: 'Game + Wiki', tone: 'both' });
    expect(traitPreviewSource({ acquisition: [previewClaim(''), previewClaim('none')] })).toEqual({ label: 'Unknown', tone: 'unknown' });
    expect(traitPreviewSource(null)).toEqual({ label: 'Unknown', tone: 'unknown' });
    expect(traitPreviewText({ text: '  Deals damage to Burning enemies.  ' })).toBe('Deals damage to Burning enemies.');
    expect(traitPreviewText({ text: '   ' })).toBeNull();
    expect(traitPreviewText(undefined)).toBeNull();

    const card = renderToStaticMarkup(createElement(TraitPreviewCard, {
      traitName: 'Manipulate Fear',
      traitText: 'Enemy creatures with Weak have 50% less attack.',
      materialName: 'Gore Stitches',
      materialId: 'material:gore-stitches',
      source: { label: 'Game', tone: 'game' },
    }));
    expect(card).toContain('Manipulate Fear');
    expect(card).toContain('Gore Stitches');
    expect(card).toContain('codex-preview-text');
    expect(card).not.toContain('<button');
    expect(card).not.toContain('<a ');
    expect(card).not.toContain('codex-preview-close');
    expect(card).not.toContain('codex-preview-action');
    expect(card).not.toMatch(/\stitle=/);

    const confidence = renderToStaticMarkup(createElement(TextConfidence, { value: 'verified' }));
    expect(confidence).toContain('codex-source-chip');
    expect(confidence).toContain('>Game<');
    expect(confidence).not.toMatch(/files|transcript/i);
    expect(confidence).not.toMatch(/\stitle=/);
    const highlight = renderToStaticMarkup(createElement(Highlight, { text: 'Flesh Rot spreads', tokens: ['rot'] }));
    expect(highlight).toContain('codex-hl');
    expect(highlight).toContain('obs-hl');
    expect(highlight).toContain('>Rot</mark>');
    const disclosure = renderToStaticMarkup(createElement(Disclosure, {
      title: 'More details', meta: 'Mechanics tags', children: createElement('p', null, 'Hidden body'),
    }));
    expect(disclosure).toContain('<details');
    expect(disclosure).not.toMatch(/<details[^>]*\bopen\b/);
    expect(disclosure).toContain('More details');
    expect(disclosure).toContain('Mechanics tags');

    const claims: SourceClaim[] = [
      {
        kind: 'spec', label: 'Animator specialization perk', evidence: 'game-files', confidence: 'verified',
        detail: 'Available in the Animator perk tree. Perk text is verified from the installed 2.0 game build (Steam build 20548371).',
      },
      {
        kind: 'traitSlot', label: 'Artifact Trait Slot — material: Gore Stitches', evidence: 'game-files', confidence: 'verified',
        detail: 'Socket Gore Stitches into the Artifact Trait Slot to grant Manipulate Fear. Material sources are listed below.',
      },
      {
        kind: 'innate', label: 'Innate trait of Gore Abomination', evidence: 'wiki', confidence: 'community',
        detail: 'Obtain Gore Abomination; its innate trait is Manipulate Fear.',
      },
    ];
    const normalized = normalizeCodexClaims(claims);
    expect(normalized.hasGameEvidence).toBe(true);
    expect(normalized.claims[0].evidence).toBe('game');
    expect(normalized.claims[0].detail).toBe('Available in the Animator perk tree.');
    expect(normalized.claims[1].evidence).toBe('game');
    expect(normalized.claims[1].detail).toBe('Socket Gore Stitches into the Artifact Trait Slot to grant Manipulate Fear.');
    expect(normalized.claims[2]).toMatchObject({ evidence: 'wiki', detail: 'Obtain Gore Abomination; its innate trait is Manipulate Fear.' });
    for (const item of normalized.claims) expect(item.detail ?? '').not.toMatch(/build 20548371|Material sources are listed below/);
  });
});

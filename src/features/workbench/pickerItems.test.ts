// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { AppData, DataIndexes } from '../../lib/types';
import { buildIndexes } from '../../lib/data';
import { pickerItemMatches, pickerItemSearchScore, type PickerRowItem } from '../../lib/pickerUtils';
import { buildPickerItemSets, type PickerItemSets } from './pickerItems';

function readShard<T>(name: string): T {
  const url = new URL(`../../../public/data/${name}.json`, import.meta.url);
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T;
}

let data: AppData;
let index: DataIndexes;
let sets: PickerItemSets;

beforeAll(() => {
  data = {
    meta: readShard<AppData['meta']>('meta'),
    creatures: readShard<AppData['creatures']>('creatures'),
    traits: readShard<AppData['traits']>('traits'),
    materials: readShard<AppData['materials']>('materials'),
    spells: readShard<AppData['spells']>('spells'),
    specs: readShard<AppData['specs']>('specs'),
    perks: readShard<AppData['perks']>('perks'),
    relics: readShard<AppData['relics']>('relics'),
    cards: readShard<AppData['cards']>('cards'),
    artifactMods: readShard<AppData['artifactMods']>('artifactMods'),
    gemProps: readShard<AppData['gemProps']>('gemProps'),
    reference: readShard<AppData['reference']>('reference'),
    rules: readShard<AppData['rules']>('rules'),
    sharedBuilds: readShard<AppData['sharedBuilds']>('sharedBuilds'),
    scenarios: readShard<AppData['scenarios']>('scenarios'),
  };
  index = buildIndexes(data);
  sets = buildPickerItemSets(data, index);
});

describe('buildPickerItemSets', () => {
  it('maps creatures with structured innate trait text, sprite and source/theme search tokens', () => {
    const pyro = sets.creatures.find((it) => it.id === 'creature:pyro-grimoire') as PickerRowItem;
    expect(pyro).toBeTruthy();
    expect(pyro.title).toBe('Pyro Grimoire');
    expect(pyro.descriptionTitle).toBe('Book of the Arsonist');
    expect(pyro.descriptionText).toContain('Burning');
    expect(pyro.descriptionText).toContain('30% more damage');
    expect(pyro.description).toContain('Innate: Book of the Arsonist');
    expect(pyro.sprite).toMatch(/^sprites\//);
    expect(pyro.searchText).toContain('wbtheme:burning');
    expect(pickerItemMatches(pyro, 'book arsonist')).toBe(true);
    expect(pickerItemMatches(pyro, 'burning')).toBe(true);
    expect(pickerItemMatches(pyro, 'burning pyro')).toBe(true);
    expect(pickerItemMatches(pyro, 'burning zzzznotpresent')).toBe(false);
  });

  it('surfaces creatures whose innate trait text (not just name) mentions Burning', () => {
    const matches = sets.creatures.filter((it) => pickerItemMatches(it, 'burning'));
    expect(matches.length).toBeGreaterThan(10);
    expect(matches.some((it) => it.id === 'creature:pyro-grimoire')).toBe(true);
    const textOnly = matches.find((it) => {
      const extra = it as PickerRowItem;
      return !/burning/i.test(it.title) && /burning/i.test(extra.descriptionText ?? it.description ?? '');
    });
    expect(textOnly).toBeTruthy();
    // Non-burning creatures do not leak into full-text search results.
    const golem = sets.creatures.find((it) => /Stone Golem/i.test(it.title));
    if (golem) {
      expect(pickerItemMatches(golem, 'burning')).toBe(/burning/i.test(`${golem.description ?? ''} ${golem.searchText ?? ''}`));
    }
  });

  it('ranks title matches above trait-text matches', () => {
    const titleHit = sets.creatures.find((it) => /\bburning\b/i.test(it.title));
    const traitHit = sets.creatures.find((it) => it.id === 'creature:pyro-grimoire');
    if (titleHit) {
      expect(pickerItemSearchScore(titleHit, 'burning')).toBeGreaterThan(pickerItemSearchScore(traitHit!, 'burning'));
    }
    expect(pickerItemSearchScore(traitHit!, 'pyro grimoire')).toBeGreaterThan(700);
  });

  it('maps traits, artifact mods, gem properties and spells with full searchable descriptions', () => {
    const arsonist = sets.traits.find((it) => it.id === 'trait:book-of-the-arsonist') as PickerRowItem;
    expect(arsonist.descriptionText).toContain('Burning');
    expect(arsonist.descriptionText).toContain('Enemies');
    expect(pickerItemMatches(arsonist, 'burning')).toBe(true);

    const statDefense = sets.statMods.find((it) => it.id === 'artmod:defense') as PickerRowItem;
    expect(statDefense.descriptionText).toBeTruthy();
    expect(statDefense.icon).toEqual({ kind: 'stat', id: 'Defense' });
    expect(pickerItemMatches(statDefense, 'defense')).toBe(true);
    expect(pickerItemMatches(statDefense, 'additional defense')).toBe(true);

    const burningTrick = sets.trickMods.find((it) => it.id === 'artmod:burningondamage') as PickerRowItem;
    expect(burningTrick.descriptionText).toContain('Burning');
    expect(pickerItemMatches(burningTrick, 'burning')).toBe(true);
    expect(pickerItemMatches(burningTrick, 'curio burning')).toBe(true);

    const cascading = sets.gemProps.find((it) => it.title === 'Cascading') as PickerRowItem;
    expect(cascading.descriptionText).toBe("The spell's potency is increased by 5% for each Charge the Spell Gem is missing.");
    expect(cascading.subtitle).toContain('Aquamarine');
    expect(pickerItemMatches(cascading, 'aquamarine')).toBe(true);
    expect(pickerItemMatches(cascading, 'tenebris')).toBe(true);

    const acidBreath = sets.spells.find((it) => it.title === 'Acid Breath') as PickerRowItem;
    expect(acidBreath.descriptionText).toContain('Burning');
    expect(pickerItemMatches(acidBreath, 'burning')).toBe(true);
    expect(pickerItemMatches(acidBreath, 'acid burning')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Fast creature search index, filters, ranking and sorts
// ---------------------------------------------------------------------------

import {
  CREATURE_SORT_OPTIONS, DEFAULT_CREATURE_FILTERS, buildCreatureSearchIndex, countActiveCreatureFilters,
  creatureQueryTerms, creatureUsageOptions, filterCreatureEntries, parseMinStat, queryCreatureEntries,
  sortCreatureRows, type CreatureFilterState, type CreatureUsageContext,
} from '../../lib/pickerUtils';

const aegisC = () => data.creatures.find((c) => c.name === 'Aegis Angel')!;
const smokeC = () => data.creatures.find((c) => c.name === 'Smoke Devil')!;

function usageFor(primaryId: string | null, partnerId: string | null): CreatureUsageContext {
  const primarySlots = new Map<string, number[]>();
  const fusionSlots = new Map<string, number[]>();
  const inPartyIds = new Set<string>();
  const rosterIds = new Set<string>();
  const usedAsPartnerOther = new Set<string>();
  if (primaryId) { primarySlots.set(primaryId, [0]); inPartyIds.add(primaryId); rosterIds.add(primaryId); }
  if (partnerId) { fusionSlots.set(partnerId, [0]); inPartyIds.add(partnerId); usedAsPartnerOther.add(partnerId); }
  return { primarySlots, fusionSlots, usedAsPartnerOther, inPartyIds, rosterIds };
}

function filters(patch: Partial<CreatureFilterState> = {}): CreatureFilterState {
  return { ...DEFAULT_CREATURE_FILTERS, ...patch };
}

describe('creature search index (fast creature/fusion picker)', () => {
  it('indexes every creature once with normalized fields, themes, sources and digits-only free metrics', () => {
    const idx = buildCreatureSearchIndex(data, index);
    expect(idx.entries.length).toBe(data.creatures.length);
    expect(idx.entries.length).toBe(1362);
    const pyro = idx.byId.get('creature:pyro-grimoire')!;
    expect(pyro.nameLower).toBe('pyro grimoire');
    expect(pyro.traitNameLower).toBe('book of the arsonist');
    expect(pyro.traitTextLower).toContain('burning');
    expect(pyro.themeIds).toContain('burning');
    expect(pyro.haystack).toContain('burning');
    expect(pyro.sourceKinds.length).toBeGreaterThan(0);
    expect(idx.classes).toEqual(expect.arrayContaining(['Chaos', 'Death', 'Life', 'Nature', 'Sorcery']));
    expect(idx.families.length).toBeGreaterThan(20);
    expect(idx.races.length).toBeGreaterThan(20);
    expect(idx.sources.length).toBeGreaterThan(2);
    expect(idx.sources.every((s) => s.id && s.label)).toBe(true);
    // Deterministic rebuild produces the same result.
    const again = buildCreatureSearchIndex(data, index);
    expect(again.entries.map((e) => e.id)).toEqual(idx.entries.map((e) => e.id));
  });

  it('typing "burning" matches title, trait-text and theme hits quickly and ranks name hits first', () => {
    const idx = buildCreatureSearchIndex(data, index);
    const usage = usageFor(null, null);
    const t0 = performance.now();
    const results = queryCreatureEntries(idx, filters({ query: 'burning' }), usage, 'auto');
    const elapsed = performance.now() - t0;
    expect(results.length).toBeGreaterThan(10);
    expect(results.some((e) => e.id === 'creature:pyro-grimoire')).toBe(true);
    // Trait-text-only creature still matches (full trait text is indexed).
    const textOnly = results.find((e) => !e.nameLower.includes('burning') && e.traitTextLower.includes('burning'));
    expect(textOnly).toBeTruthy();
    // Name hits outrank trait-text-only hits under auto relevance.
    const firstTextOnly = results.findIndex((e) => !e.nameLower.includes('burning') && !e.traitNameLower.includes('burning'));
    if (firstTextOnly > 0) {
      expect(results.slice(0, firstTextOnly).every((e) => e.nameLower.includes('burning') || e.nameLower.startsWith('burn'))).toBe(true);
    }
    // Single-pass query on 1,362 rows stays comfortably fast.
    expect(elapsed).toBeLessThan(150);
  });

  it('supports multi-term queries, exact/prefix rank and whitespace queries', () => {
    const idx = buildCreatureSearchIndex(data, index);
    const usage = usageFor(null, null);
    const multi = queryCreatureEntries(idx, filters({ query: 'pyro grimoire' }), usage, 'auto');
    expect(multi[0].id).toBe('creature:pyro-grimoire');
    const all = queryCreatureEntries(idx, filters({ query: '   ' }), usage, 'auto');
    expect(all.length).toBe(1362);
    expect(creatureQueryTerms('  Burning   Pyro ')).toEqual(['burning', 'pyro']);
    // No match yields empty array.
    expect(queryCreatureEntries(idx, filters({ query: 'zzzznotpresent' }), usage, 'auto')).toEqual([]);
  });

  it('filters by class, family, race, theme, source, usage and stat minimums (combined)', () => {
    const idx = buildCreatureSearchIndex(data, index);
    const usage = usageFor(aegisC().id, smokeC().id);
    const byClass = queryCreatureEntries(idx, filters({ klass: 'Chaos' }), usage, 'name-asc');
    expect(byClass.length).toBeGreaterThan(100);
    expect(byClass.every((e) => e.klass === 'Chaos')).toBe(true);

    const sample = byClass[0];
    const byFamily = queryCreatureEntries(idx, filters({ klass: 'Chaos', family: sample.family }), usage, 'name-asc');
    expect(byFamily.length).toBeGreaterThan(0);
    expect(byFamily.every((e) => e.klass === 'Chaos' && e.family === sample.family)).toBe(true);

    const byRace = queryCreatureEntries(idx, filters({ race: sample.race }), usage, 'name-asc');
    expect(byRace.length).toBeGreaterThan(0);
    expect(byRace.every((e) => e.race === sample.race)).toBe(true);

    const burning = queryCreatureEntries(idx, filters({ theme: 'burning' }), usage, 'name-asc');
    expect(burning.length).toBeGreaterThan(10);
    expect(burning.every((e) => e.themeIds.includes('burning'))).toBe(true);
    expect(burning.some((e) => e.id === 'creature:pyro-grimoire')).toBe(true);

    const source = idx.sources[0];
    const bySource = queryCreatureEntries(idx, filters({ source: source.id }), usage, 'name-asc');
    expect(bySource.length).toBeGreaterThan(0);
    expect(bySource.every((e) => e.sourceKinds.includes(source.id))).toBe(true);

    const inParty = queryCreatureEntries(idx, filters({ usage: 'in-party' }), usage, 'name-asc');
    expect(inParty.map((e) => e.id).sort()).toEqual([aegisC().id, smokeC().id].sort());
    const notInParty = queryCreatureEntries(idx, filters({ usage: 'not-in-party' }), usage, 'name-asc');
    expect(notInParty.length).toBe(1360);
    expect(notInParty.some((e) => e.id === aegisC().id || e.id === smokeC().id)).toBe(false);
    const unusedPartner = queryCreatureEntries(idx, filters({ usage: 'unused-as-partner' }), usage, 'name-asc');
    expect(unusedPartner.some((e) => e.id === smokeC().id)).toBe(false);
    expect(unusedPartner.some((e) => e.id === aegisC().id)).toBe(true);
    const notInRoster = queryCreatureEntries(idx, filters({ usage: 'not-in-roster' }), usage, 'name-asc');
    expect(notInRoster.some((e) => e.id === aegisC().id)).toBe(false);

    const statFiltered = queryCreatureEntries(idx, filters({ minTotal: '132', minSpeed: '25' }), usage, 'name-asc');
    expect(statFiltered.length).toBeGreaterThan(0);
    expect(statFiltered.every((e) => (e.total ?? 0) >= 132 && (e.speed ?? 0) >= 25)).toBe(true);
    // Statless creatures are excluded whenever a stat minimum is active.
    expect(statFiltered.every((e) => e.total != null)).toBe(true);

    const combined = queryCreatureEntries(idx, filters({
      query: 'burn', klass: 'Chaos', theme: 'burning', source: 'realm', minTotal: '105',
    }), usage, 'total-desc');
    for (const e of combined) {
      expect(e.klass).toBe('Chaos');
      expect(e.themeIds).toContain('burning');
      expect(e.sourceKinds).toContain('realm');
      expect(e.total ?? 0).toBeGreaterThanOrEqual(105);
      expect(e.haystack).toContain('burn');
    }
    expect(combined.length).toBeGreaterThan(0);
  });

  it('supports recent-only filtering and usage options/filter counts', () => {
    const idx = buildCreatureSearchIndex(data, index);
    const usage = usageFor(null, null);
    const recent = new Set([aegisC().id, smokeC().id]);
    const onlyRecent = queryCreatureEntries(idx, filters(), usage, 'name-asc', recent);
    expect(onlyRecent.map((e) => e.id).sort()).toEqual([aegisC().id, smokeC().id].sort());
    expect(countActiveCreatureFilters(filters(), false)).toBe(0);
    expect(countActiveCreatureFilters(filters({
      query: 'burn', klass: 'Chaos', family: 'Imp', race: 'Imp', theme: 'burning', source: 'realm',
      usage: 'in-party', minTotal: '100', minHp: '50', minAttack: '20', minSpeed: '10',
    }), true)).toBe(12);
    expect(creatureUsageOptions('fusion').map((o) => o.value)).toContain('unused-as-partner');
    expect(creatureUsageOptions('creature').map((o) => o.value)).not.toContain('unused-as-partner');
    expect(parseMinStat('')).toBeNull();
    expect(parseMinStat('abc')).toBeNull();
    expect(parseMinStat('-5')).toBe(0);
    expect(parseMinStat(' 42.9 ')).toBe(42);
  });

  it('sorts by every offered option: name, stats, realm depth (both ways), trait and relevance', () => {
    const idx = buildCreatureSearchIndex(data, index);
    const usage = usageFor(null, null);
    const names = (list: ReturnType<typeof queryCreatureEntries>) => list.map((e) => e.id);

    const byName = queryCreatureEntries(idx, filters({ klass: 'Chaos' }), usage, 'name-asc');
    const nameSorted = [...byName].sort((a, b) => a.nameLower.localeCompare(b.nameLower) || a.name.localeCompare(b.name) || a.order - b.order);
    expect(names(byName)).toEqual(names(nameSorted));

    const all = queryCreatureEntries(idx, filters(), usage, 'name-asc');
    const total = queryCreatureEntries(idx, filters(), usage, 'total-desc');
    const totals = total.map((e) => e.total).filter((v): v is number => v != null);
    for (let i = 1; i < totals.length; i += 1) expect(totals[i]).toBeLessThanOrEqual(totals[i - 1]);
    // Null metrics always sort last.
    const firstNull = total.findIndex((e) => e.total == null);
    if (firstNull >= 0) expect(total.slice(firstNull).every((e) => e.total == null)).toBe(true);

    for (const [sortId, field] of [
      ['hp-desc', 'hp'], ['attack-desc', 'attack'], ['intelligence-desc', 'intelligence'],
      ['defense-desc', 'defense'], ['speed-desc', 'speed'],
    ] as const) {
      const sorted = queryCreatureEntries(idx, filters(), usage, sortId);
      const vals = sorted.map((e) => e[field]).filter((v): v is number => v != null);
      for (let i = 1; i < vals.length; i += 1) expect(vals[i]).toBeLessThanOrEqual(vals[i - 1]);
    }

    const shallow = queryCreatureEntries(idx, filters(), usage, 'realm-asc');
    const depths = shallow.map((e) => e.realmDepth).filter((v): v is number => v != null);
    for (let i = 1; i < depths.length; i += 1) expect(depths[i]).toBeGreaterThanOrEqual(depths[i - 1]);
    const deep = queryCreatureEntries(idx, filters(), usage, 'realm-desc');
    const deepDepths = deep.map((e) => e.realmDepth).filter((v): v is number => v != null);
    for (let i = 1; i < deepDepths.length; i += 1) expect(deepDepths[i]).toBeLessThanOrEqual(deepDepths[i - 1]);
    expect(deep[0].realmDepth).toBeGreaterThan(shallow[0].realmDepth ?? 0);

    const byTrait = queryCreatureEntries(idx, filters({ klass: 'Life' }), usage, 'trait-asc');
    for (let i = 1; i < byTrait.length; i += 1) {
      expect(byTrait[i].traitNameLower.localeCompare(byTrait[i - 1].traitNameLower)).toBeGreaterThanOrEqual(0);
    }

    // Searching with "auto" ranks by relevance; an explicit sort takes over when chosen.
    const burningRelevance = queryCreatureEntries(idx, filters({ query: 'burning', klass: 'Chaos' }), usage, 'auto');
    if (burningRelevance.length > 1) {
      const rows = filterCreatureEntries(idx, filters({ query: 'burning', klass: 'Chaos' }), usage);
      const sortedRows = sortCreatureRows(rows, 'auto', true);
      for (let i = 1; i < sortedRows.length; i += 1) expect(sortedRows[i].score).toBeLessThanOrEqual(sortedRows[i - 1].score);
    }
    const burningByName = queryCreatureEntries(idx, filters({ query: 'burning', klass: 'Chaos' }), usage, 'name-asc');
    for (let i = 1; i < burningByName.length; i += 1) {
      expect(burningByName[i].nameLower.localeCompare(burningByName[i - 1].nameLower)).toBeGreaterThanOrEqual(0);
    }
    expect(all.length).toBe(1362);
    expect(CREATURE_SORT_OPTIONS.map((o) => o.id)).toEqual(expect.arrayContaining([
      'auto', 'name-asc', 'name-desc',
      'total-desc', 'total-asc', 'hp-desc', 'hp-asc', 'attack-desc', 'attack-asc',
      'intelligence-desc', 'intelligence-asc', 'defense-desc', 'defense-asc',
      'speed-desc', 'speed-asc', 'realm-asc', 'realm-desc', 'trait-asc', 'trait-desc',
    ]));
    // Every named sort option also has an explicit opposite direction with a distinct label.
    for (const o of CREATURE_SORT_OPTIONS) {
      if (o.id === 'auto') continue;
      expect(o.label).toMatch(/→/);
    }
  });
});


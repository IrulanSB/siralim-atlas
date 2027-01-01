// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { createElement, Fragment } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppData, Build, DataIndexes, RelicPlan } from '../../lib/types';
import { buildIndexes } from '../../lib/data';
import {
  CREATURE_SORT_OPTIONS, DEFAULT_CREATURE_FILTERS, PICKER_RECOMMENDED, buildCreatureSearchIndex,
  comparePickerNameAsc, countActiveCreatureFilters, creatureQueryTerms, creatureUsageOptions, filterCreatureEntries, parseMinStat,
  pickerFacetMatches, pickerItemMatches, pickerItemSearchScore, queryCreatureEntries, sortCreatureRows, sortPickerItems,
  type CreatureFilterState, type CreatureUsageContext, type PickerRowItem,
} from '../../lib/pickerUtils';
import { buildPickerItemSets, type PickerItemSets } from './pickerItems';
import { buildSpellPickerConfig, spellPickerItem } from './spellPicker';
import {
  RELIC_DEFAULT_RANK, defaultRelicBearer, describePicker, planRelicAdd, relicRankEffectsOf,
} from './pickerConfig';
import { createEmptyBuild, relicCostTotal } from '../../lib/build';
import { formatNumber } from '../../lib/format';
import { DockPicker } from './DockPicker';
import { BoxInspector, type BoxInspectorProps } from './BoxInspector';
import type { SlotTools } from './SlotMore';
import type { BoxFocus } from './types';
import { RelicRankList } from './PickerPeek';
import {
  RECENT_QUERY_LIMIT, clearCreaturePickerMemory, emptyCreaturePickerMemory, loadCreaturePickerMemory,
  pickerMemoryKey, rememberSearchQuery, sanitizeCreatureFilters, saveCreaturePickerMemory,
} from './pickerMemory';
import {
  DEFAULT_TEAM_TAB, TEAM_TAB_IDS, TEAM_TAB_STORAGE_KEY, normalizeTeamTab, readRememberedBox, readTeamTab, writeTeamTab,
} from './teamTabMemory';
import { OneShotAnim } from './OneShotAnim';
import { PickerGameIcon, renderPickerStatusText } from './pickerRowBits';

function readShard<T>(name: string): T {
  const url = new URL(`../../../public/data/${name}.json`, import.meta.url);
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T;
}

const data: AppData = {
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
const index: DataIndexes = buildIndexes(data);
const sets: PickerItemSets = buildPickerItemSets(data, index);
const spells = data.spells;
const spellById = new Map(spells.map((s) => [s.id, s]));
const idOf = (name: string) => {
  const spell = spells.find((s) => s.name === name);
  if (!spell) throw new Error(`Missing spell ${name}`);
  return spell.id;
};
const aegis = data.creatures.find((c) => c.name === 'Aegis Angel')!;
const smoke = data.creatures.find((c) => c.name === 'Smoke Devil')!;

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

describe('picker item sets + creature search index', () => {
  it('maps creatures and library rows with structured trait text, sprites, icons and search tokens', () => {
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
    expect(pickerItemSearchScore(pyro, 'pyro grimoire')).toBeGreaterThan(700);
    const titleHit = sets.creatures.find((it) => /\bburning\b/i.test(it.title));
    if (titleHit) expect(pickerItemSearchScore(titleHit, 'burning')).toBeGreaterThan(pickerItemSearchScore(pyro, 'burning'));
    const matches = sets.creatures.filter((it) => pickerItemMatches(it, 'burning'));
    expect(matches.length).toBeGreaterThan(10);
    expect(matches.some((it) => {
      const extra = it as PickerRowItem;
      return !/burning/i.test(it.title) && /burning/i.test(extra.descriptionText ?? it.description ?? '');
    })).toBe(true);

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
    expect(pickerItemMatches(burningTrick, 'curio burning')).toBe(true);
    const cascading = sets.gemProps.find((it) => it.title === 'Cascading') as PickerRowItem;
    expect(cascading.descriptionText).toBe("The spell's potency is increased by 5% for each Charge the Spell Gem is missing.");
    expect(cascading.subtitle).toContain('Aquamarine');
    expect(pickerItemMatches(cascading, 'aquamarine')).toBe(true);
    expect(pickerItemMatches(cascading, 'tenebris')).toBe(true);
    const acidBreath = sets.spells.find((it) => it.title === 'Acid Breath') as PickerRowItem;
    expect(acidBreath.descriptionText).toContain('Burning');
    expect(pickerItemMatches(acidBreath, 'acid burning')).toBe(true);
  });

  it('populates source claims on every claim-bearing picker row without changing search', () => {
    const pyro = sets.creatures.find((it) => it.id === 'creature:pyro-grimoire')!;
    expect(Array.isArray(pyro.claims)).toBe(true);
    expect(sets.creatures.find((it) => it.id === aegis.id)!.claims).toEqual(aegis.acquisition);
    for (const list of [sets.creatures, sets.traits, sets.spells, sets.statMods, sets.trickMods, sets.gemProps]) {
      expect(list.length).toBeGreaterThan(0);
      for (const row of list) expect(Array.isArray(row.claims), row.id).toBe(true);
    }
    const trait = sets.traits.find((it) => it.title === 'Book of the Arsonist')!;
    expect(trait.claims).toEqual(data.traits.find((t) => t.name === 'Book of the Arsonist')!.acquisition);
    for (const m of data.artifactMods) {
      const row = [...sets.statMods, ...sets.trickMods].find((it) => it.id === m.id);
      if (row) expect(row.claims).toEqual(m.acquisition);
    }
    const prop = data.gemProps[0]!;
    expect(sets.gemProps.find((it) => it.id === prop.id)!.claims).toEqual(prop.acquisition);
    const fireball = spells.find((s) => s.name === 'Fireball')!;
    expect(spellPickerItem(fireball).claims).toEqual(fireball.acquisition);
    expect(buildSpellPickerConfig({ kind: 'gem', spells, spellById }).items.every((it) => Array.isArray(it.claims))).toBe(true);
    const build = createEmptyBuild(data.meta.snapshot, 'Picker Claims');
    const relicItems = describePicker({ kind: 'teamRelic', slotIndex: 0 }, build, data, index, sets)!.items;
    expect(relicItems.length).toBe(data.relics.length);
    for (const item of relicItems) {
      expect(item.claims).toEqual(data.relics.find((r) => r.id === item.id)!.acquisition);
    }
    const cardItems = describePicker({ kind: 'teamCard', slotIndex: 0 }, build, data, index, sets)!.items;
    expect(cardItems.length).toBe(data.cards.length);
    for (const item of cardItems) {
      expect(item.claims).toEqual(data.cards.find((c) => c.id === item.id)!.acquisition);
    }
  });

  it('indexes every creature once and searches burning/multi-term queries with ranked hits', () => {
    const idx = buildCreatureSearchIndex(data, index);
    expect(idx.entries.length).toBe(data.creatures.length);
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
    expect(buildCreatureSearchIndex(data, index).entries.map((e) => e.id)).toEqual(idx.entries.map((e) => e.id));

    const usage = usageFor(null, null);
    const started = performance.now();
    const results = queryCreatureEntries(idx, filters({ query: 'burning' }), usage, 'auto');
    expect(performance.now() - started).toBeLessThan(150);
    expect(results.length).toBeGreaterThan(10);
    expect(results.some((e) => e.id === 'creature:pyro-grimoire')).toBe(true);
    expect(results.some((e) => !e.nameLower.includes('burning') && e.traitTextLower.includes('burning'))).toBe(true);
    const firstTextOnly = results.findIndex((e) => !e.nameLower.includes('burning') && !e.traitNameLower.includes('burning'));
    if (firstTextOnly > 0) {
      expect(results.slice(0, firstTextOnly).every((e) => e.nameLower.includes('burning') || e.nameLower.startsWith('burn'))).toBe(true);
    }
    expect(queryCreatureEntries(idx, filters({ query: 'pyro grimoire' }), usage, 'auto')[0].id).toBe('creature:pyro-grimoire');
    expect(queryCreatureEntries(idx, filters({ query: '   ' }), usage, 'auto')).toHaveLength(data.creatures.length);
    expect(creatureQueryTerms('  Burning   Pyro ')).toEqual(['burning', 'pyro']);
    expect(queryCreatureEntries(idx, filters({ query: 'zzzznotpresent' }), usage, 'auto')).toEqual([]);
  });

  it('filters by facets, usage, stat minimums and recent-only with helper counts/options', () => {
    const idx = buildCreatureSearchIndex(data, index);
    const usage = usageFor(aegis.id, smoke.id);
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
    const source = idx.sources[0];
    const bySource = queryCreatureEntries(idx, filters({ source: source.id }), usage, 'name-asc');
    expect(bySource.length).toBeGreaterThan(0);
    expect(bySource.every((e) => e.sourceKinds.includes(source.id))).toBe(true);

    const inParty = queryCreatureEntries(idx, filters({ usage: 'in-party' }), usage, 'name-asc');
    expect(inParty.map((e) => e.id).sort()).toEqual([aegis.id, smoke.id].sort());
    const notInParty = queryCreatureEntries(idx, filters({ usage: 'not-in-party' }), usage, 'name-asc');
    expect(notInParty.length).toBe(1360);
    expect(notInParty.some((e) => e.id === aegis.id || e.id === smoke.id)).toBe(false);
    const unusedPartner = queryCreatureEntries(idx, filters({ usage: 'unused-as-partner' }), usage, 'name-asc');
    expect(unusedPartner.some((e) => e.id === smoke.id)).toBe(false);
    expect(unusedPartner.some((e) => e.id === aegis.id)).toBe(true);
    const notInRoster = queryCreatureEntries(idx, filters({ usage: 'not-in-roster' }), usage, 'name-asc');
    expect(notInRoster.some((e) => e.id === aegis.id)).toBe(false);

    const statFiltered = queryCreatureEntries(idx, filters({ minTotal: '132', minSpeed: '25' }), usage, 'name-asc');
    expect(statFiltered.length).toBeGreaterThan(0);
    expect(statFiltered.every((e) => (e.total ?? 0) >= 132 && (e.speed ?? 0) >= 25 && e.total != null)).toBe(true);
    const combined = queryCreatureEntries(idx, filters({
      query: 'burn', klass: 'Chaos', theme: 'burning', source: 'realm', minTotal: '105',
    }), usage, 'total-desc');
    expect(combined.length).toBeGreaterThan(0);
    for (const e of combined) {
      expect(e.klass).toBe('Chaos');
      expect(e.themeIds).toContain('burning');
      expect(e.sourceKinds).toContain('realm');
      expect(e.total ?? 0).toBeGreaterThanOrEqual(105);
      expect(e.haystack).toContain('burn');
    }
    const recent = new Set([aegis.id, smoke.id]);
    const onlyRecent = queryCreatureEntries(idx, filters(), usage, 'name-asc', recent);
    expect(onlyRecent.map((e) => e.id).sort()).toEqual([aegis.id, smoke.id].sort());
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

  it('sorts by every offered option with nulls last and relevance takeover', () => {
    const idx = buildCreatureSearchIndex(data, index);
    const usage = usageFor(null, null);
    const names = (list: ReturnType<typeof queryCreatureEntries>) => list.map((e) => e.id);
    const byName = queryCreatureEntries(idx, filters({ klass: 'Chaos' }), usage, 'name-asc');
    const nameSorted = [...byName].sort((a, b) => a.nameLower.localeCompare(b.nameLower) || a.name.localeCompare(b.name) || a.order - b.order);
    expect(names(byName)).toEqual(names(nameSorted));
    const all = queryCreatureEntries(idx, filters(), usage, 'name-asc');
    expect(all.length).toBe(data.creatures.length);
    const total = queryCreatureEntries(idx, filters(), usage, 'total-desc');
    const totals = total.map((e) => e.total).filter((v): v is number => v != null);
    for (let i = 1; i < totals.length; i += 1) expect(totals[i]).toBeLessThanOrEqual(totals[i - 1]);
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
    expect(CREATURE_SORT_OPTIONS.map((o) => o.id)).toEqual(expect.arrayContaining([
      'auto', 'name-asc', 'name-desc', 'total-desc', 'total-asc', 'hp-desc', 'hp-asc', 'attack-desc', 'attack-asc',
      'intelligence-desc', 'intelligence-asc', 'defense-desc', 'defense-asc', 'speed-desc', 'speed-asc',
      'realm-asc', 'realm-desc', 'trait-asc', 'trait-desc',
    ]));
    for (const o of CREATURE_SORT_OPTIONS) if (o.id !== 'auto') expect(o.label).toMatch(/→/);
  });
});

describe('spell picker config', () => {
  it('maps taxonomy badges, full text, cost metadata and unified search', () => {
    const fireball = spells.find((s) => s.name === 'Fireball')!;
    const row = spellPickerItem(fireball);
    expect(row.id).toBe(fireball.id);
    expect(row.group).toBe(fireball.klass);
    expect(row.subtitle).toContain('charges');
    expect(row.searchText).toContain('damage');
    expect(row.searchText).toContain('debuff');
    expect(row.badges?.some((b) => b.label === 'Damage')).toBe(true);
    expect(row.badges?.some((b) => b.label === 'Exact')).toBe(false);
    const barrierRow = spellPickerItem(spells.find((s) => s.name === 'Divine Aegis')!);
    expect(barrierRow.badges?.some((b) => b.label === 'Approx')).toBe(true);
    expect(barrierRow.badges?.some((b) => b.label === 'Barrier')).toBe(true);

    const acidBreath = spells.find((s) => s.name === 'Acid Breath')!;
    const acidRow = spellPickerItem(acidBreath);
    expect(acidRow.description).toBe(acidBreath.text);
    expect(acidRow.descriptionText).toBe(acidBreath.text);
    expect(acidRow.costLabel).toBe(`${acidBreath.charges} charges`);
    expect(pickerItemMatches(acidRow, 'burning')).toBe(true);
    expect(pickerItemMatches(acidRow, 'acid burning')).toBe(true);
    expect(pickerItemMatches(acidRow, 'burning zzzznotpresent')).toBe(false);
    expect(pickerItemMatches(acidRow, 'acid breath')).toBe(true);
    expect(pickerItemMatches(acidRow, 'chaos')).toBe(true);
    expect(pickerItemMatches(spellPickerItem(spells.find((s) => s.name === 'Saving Grace')!), 'burning')).toBe(false);
  });

  it('builds chips, facets, sort options and matchers', () => {
    const cfg = buildSpellPickerConfig({
      kind: 'gem', spells, spellById, effectiveClass: 'Chaos',
      duplicateBySpell: { [idOf('Fireball')]: [0], [idOf('Blastwave')]: [1] }, currentGemIndex: 0, recentKey: 'test:gem',
    });
    expect(cfg.quickMode).toBe('multi');
    expect(cfg.defaultSort).toBe('name-asc');
    expect(cfg.quickFilters.map((f) => f.label)).toEqual([
      'Matching class', 'Damage', 'All enemies', 'Heal/Support', 'Exact', 'Not in other gems',
    ]);
    expect(cfg.facets.map((g) => g.id)).toEqual(['role', 'targeting', 'coverage', 'source', 'other']);
    const role = cfg.facets.find((g) => g.id === 'role')!;
    expect(role.options.map((o) => o.id)).toEqual([
      'damage', 'aoe', 'heal', 'buff', 'debuff', 'control', 'barrier', 'cleanse', 'dispel',
      'resurrect', 'stats', 'minions', 'timeline', 'extra-action', 'charges', 'arcane', 'kill',
    ]);
    const other = cfg.facets.find((g) => g.id === 'other')!;
    expect(other.options.map((o) => o.label)).toEqual(['New in 2.0', 'Low charges (≤5)', 'Auto-cast only', 'Ultimate']);
    expect(cfg.sortOptions.map((o) => o.id)).toEqual([
      'recommended', 'name-asc', 'name-desc', 'damage-desc', 'damage-asc',
      'charges-desc', 'charges-asc', 'new-desc', 'new-asc',
    ]);
    expect(cfg.sortOptions.find((o) => o.id === 'damage-asc')!.label).toMatch(/low → high/);

    const byId = cfg.byId;
    const matching = cfg.quickFilters.find((f) => f.id === 'class-match')!;
    expect(matching.match(byId.get(idOf('Fireball'))!)).toBe(true);
    expect(matching.match(byId.get(idOf('Healing'))!)).toBe(false);
    const notInOther = cfg.quickFilters.find((f) => f.id === 'not-in-other-gems')!;
    expect(notInOther.match(byId.get(idOf('Fireball'))!)).toBe(true);
    expect(notInOther.match(byId.get(idOf('Blastwave'))!)).toBe(false);
    expect(cfg.quickFilters.find((f) => f.id === 'damage')!.match(byId.get(idOf('Fireball'))!)).toBe(true);
    expect(cfg.quickFilters.find((f) => f.id === 'damage')!.match(byId.get(idOf('Healing'))!)).toBe(false);
    expect(cfg.quickFilters.find((f) => f.id === 'all-enemies')!.match(byId.get(idOf('Blastwave'))!)).toBe(true);
    expect(cfg.quickFilters.find((f) => f.id === 'all-enemies')!.match(byId.get(idOf('Fireball'))!)).toBe(false);
    expect(cfg.quickFilters.find((f) => f.id === 'heal-support')!.match(byId.get(idOf('Healing'))!)).toBe(true);
    expect(cfg.quickFilters.find((f) => f.id === 'exact')!.match(byId.get(idOf('Fireball'))!)).toBe(true);
    expect(cfg.quickFilters.find((f) => f.id === 'exact')!.match(byId.get(idOf('Divine Aegis'))!)).toBe(false);
    expect(cfg.facets.find((g) => g.id === 'coverage')!.options.find((o) => o.id === 'exact')!.match(byId.get(idOf('Fireball'))!)).toBe(true);
    expect(role.options.find((o) => o.id === 'cleanse')!.match(byId.get(idOf('Saving Grace'))!)).toBe(true);
    expect(other.options.find((o) => o.id === 'low-charges')!.match(byId.get(idOf('Holy Armor'))!)).toBe(true);
    const damageSort = cfg.sortOptions.find((o) => o.id === 'damage-desc')!;
    expect(damageSort.compare!(byId.get(idOf('Blastwave'))!, byId.get(idOf('Fireball'))!)).toBeLessThan(0);

    const artifact = buildSpellPickerConfig({ kind: 'artifact', spells, spellById, gemSpellUsage: { [idOf('Fireball')]: [0] } });
    const notInGems = artifact.quickFilters.find((f) => f.id === 'not-in-other-gems')!;
    expect(notInGems.label).toBe('Not in Spell Gems');
    expect(notInGems.match(artifact.byId.get(idOf('Fireball'))!)).toBe(false);
    expect(notInGems.match(artifact.byId.get(idOf('Healing'))!)).toBe(true);
    const nether = buildSpellPickerConfig({
      kind: 'nether', spells, spellById, usedSpellIds: [idOf('Fireball')], currentSpellId: idOf('Fireball'),
    });
    const notUsed = nether.quickFilters.find((f) => f.id === 'not-in-other-gems')!;
    expect(notUsed.label).toBe('Not in other Nether slots');
    expect(notUsed.match(nether.byId.get(idOf('Fireball'))!)).toBe(true);
    expect(notUsed.match(nether.byId.get(idOf('Blastwave'))!)).toBe(true);
    expect(nether.quickFilters.some((f) => f.id === PICKER_RECOMMENDED)).toBe(false);
  });

  it('handles class-swap effective class and optional recommendations/scores', () => {
    const life = buildSpellPickerConfig({ kind: 'gem', spells, spellById, effectiveClass: 'Life' });
    const lifeMatch = life.quickFilters.find((f) => f.id === 'class-match')!;
    expect(lifeMatch.match(life.byId.get(idOf('Fireball'))!)).toBe(false);
    expect(lifeMatch.match(life.byId.get(idOf('Healing'))!)).toBe(true);
    const swapped = buildSpellPickerConfig({ kind: 'gem', spells, spellById, effectiveClass: 'Chaos', swappedClass: 'Chaos' });
    const truthy = swapped.quickFilters.find((f) => f.id === 'class-match')!;
    expect(truthy.label).toBe('Matching class');
    expect(truthy.match(swapped.byId.get(idOf('Fireball'))!)).toBe(true);
    expect(truthy.match(swapped.byId.get(idOf('Healing'))!)).toBe(true);
    const offSwap = buildSpellPickerConfig({ kind: 'gem', spells, spellById, effectiveClass: 'Life', swappedClass: 'Chaos' });
    const offMatch = offSwap.quickFilters.find((f) => f.id === 'class-match')!;
    expect(offMatch.match(offSwap.byId.get(idOf('Fireball'))!)).toBe(false);
    expect(offMatch.match(offSwap.byId.get(idOf('Healing'))!)).toBe(false);

    const without = buildSpellPickerConfig({ kind: 'gem', spells, spellById });
    expect(without.recommended).toBeUndefined();
    expect(without.quickFilters.some((f) => f.id === PICKER_RECOMMENDED)).toBe(false);
    const cfg = buildSpellPickerConfig({
      kind: 'gem', spells, spellById, effectiveClass: 'All' as unknown as string,
      recommendations: {
        orderedIds: [idOf('Fireball'), idOf('Divine Aegis')],
        reasons: { [idOf('Fireball')]: 'Clean damage pick' }, heuristic: true,
      },
    });
    expect(cfg.recommended).toBeDefined();
    expect(cfg.recommended!.title).toBe('Recommended for this slot');
    expect(cfg.recommended!.heuristic).toBe(true);
    expect(cfg.recommended!.items.map((it) => it.id)).toEqual([idOf('Fireball'), idOf('Divine Aegis')]);
    expect(cfg.recommended!.reasons![idOf('Fireball')]).toBe('Clean damage pick');
    expect(cfg.recommended!.reasons![idOf('Divine Aegis')]).toMatch(/Approx coverage/);
    const recChip = cfg.quickFilters.find((f) => f.id === PICKER_RECOMMENDED)!;
    expect(recChip.label).toContain('Recommended');
    expect(recChip.match(cfg.byId.get(idOf('Fireball'))!)).toBe(true);
    expect(recChip.match(cfg.byId.get(idOf('Blastwave'))!)).toBe(false);
    expect(cfg.byId.get(idOf('Fireball'))!.recommended).toBe(true);
    expect(cfg.byId.get(idOf('Fireball'))!.why).toBe('Clean damage pick');

    const unmodeledId = idOf('Lycanthropy');
    const scored = buildSpellPickerConfig({
      kind: 'gem', spells, spellById,
      recommendations: { scores: { [unmodeledId]: 100, [idOf('Fireball')]: 5, [idOf('Divine Aegis')]: 5 } },
    });
    expect(scored.recommended).toBeDefined();
    const ids = scored.recommended!.items.map((it) => it.id);
    expect(ids).not.toContain(unmodeledId);
    expect(ids.indexOf(idOf('Fireball'))).toBeLessThan(ids.indexOf(idOf('Divine Aegis')));
  });
});

describe('picker + remembered box memory', () => {
  class MemoryStorage implements Storage {
    private store = new Map<string, string>();
    get length(): number { return this.store.size; }
    clear(): void { this.store.clear(); }
    getItem(key: string): string | null { return this.store.has(key) ? this.store.get(key)! : null; }
    key(index: number): string | null { return Array.from(this.store.keys())[index] ?? null; }
    removeItem(key: string): void { this.store.delete(key); }
    setItem(key: string, value: string): void { this.store.set(key, String(value)); }
  }
  function installWindow() {
    const local = new MemoryStorage();
    const session = new MemoryStorage();
    const prev = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = { localStorage: local, sessionStorage: session };
    return { local, session, restore: () => { (globalThis as { window?: unknown }).window = prev; } };
  }
  let restore: (() => void) | null = null;
  afterEach(() => {
    restore?.();
    restore = null;
    vi.unstubAllGlobals();
  });

  it('persists, sanitizes, recalls and clears creature picker memory per build/kind', () => {
    const env = installWindow();
    restore = env.restore;
    expect(loadCreaturePickerMemory('build-new', 'creature')).toEqual(emptyCreaturePickerMemory());
    const memory = {
      query: 'burning',
      filters: { ...emptyCreaturePickerMemory().filters, query: 'burning', klass: 'Sorcery', usage: 'in-party' as const, minTotal: '100' },
      sortId: 'total-desc' as const,
      recentQueries: ['burning', 'efreet'],
    };
    saveCreaturePickerMemory('build-a', 'creature', memory);
    expect(env.local.getItem(pickerMemoryKey('build-a', 'creature'))).toBeTruthy();
    expect(env.session.getItem(pickerMemoryKey('build-a', 'creature'))).toBeTruthy();
    env.session.clear();
    const loaded = loadCreaturePickerMemory('build-a', 'creature');
    expect(loaded).toMatchObject({ query: 'burning', sortId: 'total-desc', recentQueries: ['burning', 'efreet'] });
    expect(loaded.filters).toMatchObject({ klass: 'Sorcery', usage: 'in-party' });
    expect(loadCreaturePickerMemory('build-b', 'creature')).toEqual(emptyCreaturePickerMemory());
    expect(loadCreaturePickerMemory('build-a', 'fusion')).toEqual(emptyCreaturePickerMemory());

    env.local.setItem(pickerMemoryKey('bad', 'creature'), '{not json');
    expect(loadCreaturePickerMemory('bad', 'creature')).toEqual(emptyCreaturePickerMemory());
    expect(sanitizeCreatureFilters({ query: 'x', klass: 'Life', usage: 'nonsense', minTotal: 50 })).toMatchObject({
      query: 'x', klass: 'Life', usage: 'all', minTotal: '',
    });
    env.local.setItem(pickerMemoryKey('weird', 'creature'), JSON.stringify({
      query: 42, filters: 'x', sortId: 'bogus', recentQueries: ['a', 3, 'a', ' b ', 'c', 'd', 'e'],
    }));
    const weird = loadCreaturePickerMemory('weird', 'creature');
    expect(weird.query).toBe('');
    expect(weird.sortId).toBe('auto');
    expect(weird.recentQueries).toEqual(['a', 'b', 'c', 'd']);

    saveCreaturePickerMemory('a', 'creature', { ...emptyCreaturePickerMemory(), query: 'one' });
    saveCreaturePickerMemory('b', 'creature', { ...emptyCreaturePickerMemory(), query: 'two' });
    clearCreaturePickerMemory('a', 'creature');
    expect(loadCreaturePickerMemory('a', 'creature').query).toBe('');
    expect(loadCreaturePickerMemory('b', 'creature').query).toBe('two');

    let recents: string[] = [];
    for (const q of ['burning', 'efreet', '', '  ', 'healing', 'Burning', 'death', 'life', 'chaos']) {
      recents = rememberSearchQuery(q, recents);
    }
    expect(recents.length).toBe(RECENT_QUERY_LIMIT);
    expect(recents[0]).toBe('chaos');
    expect(recents).toContain('Burning');
    expect(recents.filter((q) => q.toLowerCase() === 'burning').length).toBe(1);
  });

  it('normalizes remembered Sheet boxes, migrates legacy values and survives blocked storage', () => {
    expect(DEFAULT_TEAM_TAB).toBe('spec');
    expect(TEAM_TAB_IDS).toEqual(['spec', 'slot', 'artifact', 'nether', 'gems', 'relics', 'cards', 'guilds', 'macros', 'notes']);
    expect(TEAM_TAB_IDS).not.toContain('acquisition');
    for (const input of [null, '', 'nonsense', 'acquisition', 'ACQUISITION']) expect(normalizeTeamTab(input)).toBe('spec');
    for (const id of TEAM_TAB_IDS) expect(normalizeTeamTab(id)).toBe(id);
    expect(normalizeTeamTab('gear')).toBe('artifact');
    expect(normalizeTeamTab('staff')).toBe('artifact');
    expect(normalizeTeamTab('slotNotes')).toBe('slot');
    expect(normalizeTeamTab('slotnotes')).toBe('slot');

    const store = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => { store.set(k, v); },
      },
    });
    expect(readTeamTab()).toBe('spec');
    expect(readRememberedBox()).toBeNull();
    writeTeamTab('gems');
    expect(store.get(TEAM_TAB_STORAGE_KEY)).toBe('gems');
    expect(readTeamTab()).toBe('gems');
    expect(readRememberedBox()).toBe('gems');
    writeTeamTab('gear' as never);
    expect(store.get(TEAM_TAB_STORAGE_KEY)).toBe('artifact');
    expect(readTeamTab()).toBe('artifact');
    for (const broken of ['broken', 'acquisition']) {
      store.set(TEAM_TAB_STORAGE_KEY, broken);
      expect(readTeamTab()).toBe('spec');
      expect(readRememberedBox()).toBe('spec');
    }

    vi.stubGlobal('window', {
      localStorage: {
        getItem: () => { throw new Error('blocked'); },
        setItem: () => { throw new Error('blocked'); },
      },
    });
    expect(readTeamTab()).toBe('spec');
    expect(() => writeTeamTab('relics')).not.toThrow();
  });

  it('renders title-less decorative picker icons/status text and the fallback sigil only', () => {
    const fallback = renderToStaticMarkup(createElement(OneShotAnim, {
      query: { category: 'creature', id: 'creature:lich-bloodletter', family: 'Lich' },
      playKey: 'creature:lich-bloodletter:f', fallbackRing: true, size: 58,
    }));
    expect(fallback).toContain('dp-summon-sigil');
    expect(fallback).toContain('aria-hidden="true"');
    expect(fallback).not.toContain('wb-oneshot-anim');
    expect(fallback).not.toContain('tabindex');
    expect(fallback).not.toMatch(/\btitle=/);
    expect(renderToStaticMarkup(createElement(OneShotAnim, {
      query: { category: 'creature', id: 'creature:lich-bloodletter', family: 'Lich' }, playKey: 'idle', size: 56,
    }))).toBe('');

    const icon = renderToStaticMarkup(createElement(PickerGameIcon, { kind: 'class', id: 'Chaos', size: 11 }));
    expect(icon).toContain('picker-inline-gi');
    expect(icon).toContain('aria-hidden="true"');
    expect(icon).not.toMatch(/\btitle=/);
    const status = renderToStaticMarkup(createElement(Fragment, null, renderPickerStatusText('Gain Immune and Burning for 2 turns.', 12)));
    expect(status).toContain('status-term');
    expect(status).toContain('picker-inline-gi');
    expect(status).toContain('Immune');
    expect(status).toContain('Burning');
    expect(status).not.toMatch(/\btitle=/);
  });
});

describe('relic picker: smart add, filters, full rank previews and bearer conflicts', () => {
  const relicNamed = (name: string) => {
    const relic = data.relics.find((r) => r.name === name);
    if (!relic) throw new Error(`Missing relic ${name}`);
    return relic;
  };
  const relicPlan = (id: string, relicId: string, bearer: number | null, rank = 10): RelicPlan => ({
    id, relicId, bearer, rank,
  });
  const thirdCreature = data.creatures.find((c) => c.id !== aegis.id && c.id !== smoke.id)!;
  const fillParty = (build: Build) => {
    build.party[0].creatureId = aegis.id;
    build.party[1].creatureId = smoke.id;
    build.party[2].creatureId = thirdCreature.id;
    return build;
  };
  const bannerOf = (view: NonNullable<ReturnType<typeof describePicker>>) =>
    renderToStaticMarkup(createElement(Fragment, null, view.contextBanner));

  it('picks the active free slot, then first free slot, else Unattuned; shows bearer and rank-10 Piety preview', () => {
    const build = fillParty(createEmptyBuild(data.meta.snapshot, 'Relic Smart Add'));
    expect(RELIC_DEFAULT_RANK).toBe(10);
    const viewActive = describePicker({ kind: 'teamRelic', slotIndex: 0 }, build, data, index, sets, 2)!;
    expect(defaultRelicBearer(build, 2)).toBe(2);
    expect(planRelicAdd(build, 2)).toEqual({ bearer: 2, nextSlot: 3 });
    expect(viewActive.useNext).toBe(true);
    const bannerActive = bannerOf(viewActive);
    expect(bannerActive).toContain(`Slot 03 — ${thirdCreature.name}`);
    expect(bannerActive).toContain('default bearer');
    expect(bannerActive).toContain('Rank 10');
    const cost10 = relicCostTotal(10, data);
    expect(bannerActive).toContain(formatNumber(cost10.total));
    expect(bannerActive).toContain(formatNumber(cost10.unlock));
    expect(bannerActive).toContain(formatNumber(cost10.upgrades));
    expect(bannerActive).toContain('Piety');
    const activeItem = viewActive.items.find((it) => it.id === data.relics[0]!.id)!;
    expect((activeItem as { costLabel?: string }).costLabel).toBe(`R10 · ${formatNumber(cost10.total)} Piety`);

    const occupied = fillParty(createEmptyBuild(data.meta.snapshot, 'Relic Smart Add Occupied'));
    occupied.relics = [relicPlan('r1', data.relics[0]!.id, 2, 10)];
    expect(defaultRelicBearer(occupied, 2)).toBe(0);
    const viewFirst = describePicker({ kind: 'teamRelic', slotIndex: 0 }, occupied, data, index, sets, 2)!;
    expect(viewFirst.useNext).toBe(true);
    expect(bannerOf(viewFirst)).toContain(`Slot 01 — ${aegis.name}`);

    const full = fillParty(createEmptyBuild(data.meta.snapshot, 'Relic Smart Add Full'));
    full.relics = Array.from({ length: 6 }, (_, si) => relicPlan(`f${si}`, data.relics[si]!.id, si, 10));
    expect(defaultRelicBearer(full, 2)).toBeNull();
    expect(planRelicAdd(full, 2)).toEqual({ bearer: null, nextSlot: null });
    const viewFull = describePicker({ kind: 'teamRelic', slotIndex: 0 }, full, data, index, sets, 2)!;
    expect(viewFull.useNext).toBe(false);
    const bannerFull = bannerOf(viewFull);
    expect(bannerFull).toContain('Unattuned');
    expect(bannerFull).toContain('Rank 10');
    expect(bannerFull).toContain(formatNumber(cost10.total));
  });

  it('offers stat/availability facets, sorts, claim search and Use & next only when another free slot remains', () => {
    const build = fillParty(createEmptyBuild(data.meta.snapshot, 'Relic Picker Filters'));
    const amalgam = relicNamed('Amalgam');
    const arbiter = relicNamed('Arbiter');
    build.relics = [relicPlan('r1', amalgam.id, 0, 10)];
    const view = describePicker({ kind: 'teamRelic', slotIndex: 0 }, build, data, index, sets, 1)!;
    const facets = view.facets ?? [];
    expect(facets.map((f) => f.id)).toEqual(['stat', 'availability']);
    const statFacet = facets.find((f) => f.id === 'stat')!;
    expect(statFacet.label).toBe('Stat bonus');
    const distinctStats = [...new Set(data.relics.map((r) => r.statBonus))];
    expect(statFacet.options.map((o) => o.label).sort()).toEqual([...distinctStats].sort());
    for (const opt of statFacet.options) {
      const matched = view.items.filter((it) => opt.match(it));
      const expected = data.relics.filter((r) => r.statBonus === opt.label);
      expect(matched.length).toBe(expected.length);
      expect(matched.every((it) => data.relics.find((r) => r.id === it.id)!.statBonus === opt.label)).toBe(true);
    }
    const availability = facets.find((f) => f.id === 'availability')!;
    expect(availability.options.map((o) => o.label)).toEqual(['Available', 'Already attuned']);
    const available = availability.options.find((o) => o.id === 'available')!;
    const attuned = availability.options.find((o) => o.id === 'attuned')!;
    const amalgamItem = view.items.find((it) => it.id === amalgam.id)!;
    const arbiterItem = view.items.find((it) => it.id === arbiter.id)!;
    expect(attuned.match(amalgamItem)).toBe(true);
    expect(available.match(amalgamItem)).toBe(false);
    expect(available.match(arbiterItem)).toBe(true);
    expect(attuned.match(arbiterItem)).toBe(false);
    expect(view.items.filter((it) => pickerFacetMatches(it, facets, { availability: ['attuned'] })).map((it) => it.id))
      .toEqual([amalgam.id]);
    expect(view.items.filter((it) => pickerFacetMatches(it, facets, { availability: ['available'] })).length)
      .toBe(data.relics.length - 1);
    const changed = describePicker({ kind: 'teamRelic', slotIndex: 0, planId: 'r1' }, build, data, index, sets)!;
    const changedAvail = changed.facets!.find((f) => f.id === 'availability')!.options.find((o) => o.id === 'available')!;
    expect(changedAvail.match(changed.items.find((it) => it.id === amalgam.id)!)).toBe(true);

    expect(view.defaultSort).toBe('name-asc');
    expect(view.sortOptions!.map((o) => o.id)).toEqual(['name-asc', 'stat-asc', 'cost-asc']);
    expect(view.sortOptions!.map((o) => o.label)).toEqual(['Name A–Z', 'Stat bonus', 'Rank-100 cost']);
    const byName = sortPickerItems(view.items, 'name-asc', view.sortOptions);
    const expectedName = [...view.items].sort(comparePickerNameAsc).map((it) => it.id);
    expect(byName.map((it) => it.id)).toEqual(expectedName);
    const byStat = sortPickerItems(view.items, 'stat-asc', view.sortOptions);
    for (let i = 1; i < byStat.length; i += 1) {
      const prev = data.relics.find((r) => r.id === byStat[i - 1].id)!.statBonus;
      const cur = data.relics.find((r) => r.id === byStat[i].id)!.statBonus;
      expect(prev.localeCompare(cur)).toBeLessThanOrEqual(0);
    }
    const byCost = sortPickerItems(view.items, 'cost-asc', view.sortOptions);
    expect(relicCostTotal(100, data).total).toBe(529900);
    expect(byCost.map((it) => it.id)).toEqual(expectedName);

    expect(amalgamItem.searchText).toContain('Reliquary');
    expect(pickerItemMatches(amalgamItem, 'reliquary project')).toBe(true);
    expect(pickerItemMatches(amalgamItem, '25,000 piety')).toBe(true);
    expect(pickerItemMatches(arbiterItem, 'reliquary project')).toBe(true);
    expect(view.useNext).toBe(true);

    const htmlWithNext = renderToStaticMarkup(createElement(DockPicker, {
      request: { kind: 'teamRelic', slotIndex: 0 }, view, build, data, index,
      creatureIndex: buildCreatureSearchIndex(data, index), onSelect: () => {}, onClear: () => {}, onClose: () => {},
      onUseNext: () => {},
    }));
    expect(htmlWithNext).toContain('Use &amp; next');
    expect(htmlWithNext).toContain('Alt+Enter use &amp; next');
    const htmlPlain = renderToStaticMarkup(createElement(DockPicker, {
      request: { kind: 'teamRelic', slotIndex: 0 }, view, build, data, index,
      creatureIndex: buildCreatureSearchIndex(data, index), onSelect: () => {}, onClear: () => {}, onClose: () => {},
    }));
    expect(htmlPlain).not.toContain('Use &amp; next');

    const oneFree = createEmptyBuild(data.meta.snapshot, 'Relic One Free Slot');
    oneFree.relics = Array.from({ length: 5 }, (_, si) => relicPlan(`o${si}`, data.relics[si]!.id, si, 10));
    const viewOne = describePicker({ kind: 'teamRelic', slotIndex: 0 }, oneFree, data, index, sets, 0)!;
    expect(defaultRelicBearer(oneFree, 0)).toBe(5);
    expect(planRelicAdd(oneFree, 0)).toEqual({ bearer: 5, nextSlot: null });
    expect(viewOne.useNext).toBe(false);

    // Use & next chain: each add advances active slot to the next free slot.
    const fresh = createEmptyBuild(data.meta.snapshot, 'Relic Use Next Chain');
    const first = planRelicAdd(fresh, 2);
    expect(first).toEqual({ bearer: 2, nextSlot: 3 });
    const afterFirst = { ...fresh, relics: [relicPlan('n1', amalgam.id, first.bearer, RELIC_DEFAULT_RANK)] };
    const second = planRelicAdd(afterFirst, first.nextSlot);
    expect(second).toEqual({ bearer: 3, nextSlot: 4 });
    const changedView = describePicker({ kind: 'teamRelic', slotIndex: 0, planId: 'n1' }, afterFirst, data, index, sets, 3)!;
    expect(changedView.useNext).toBe(false);
  });

  it('keeps picker rows compact while previews and hover peeks carry all 10 rank effects', () => {
    const build = fillParty(createEmptyBuild(data.meta.snapshot, 'Relic Rank Effects'));
    const view = describePicker({ kind: 'teamRelic', slotIndex: 0 }, build, data, index, sets, 0)!;
    for (const item of view.items) {
      const relic = data.relics.find((r) => r.id === item.id)!;
      const ranks = relicRankEffectsOf(item);
      expect(ranks.length).toBe(10);
      expect(ranks.map((r) => r.rank)).toEqual([...relic.ranks].map((r) => r.rank).sort((a, b) => a - b));
      expect(ranks.map((r) => r.text)).toEqual(
        [...relic.ranks].sort((a, b) => a.rank - b.rank).map((r) => r.text),
      );
      expect(item.description).toContain(`Rank ${ranks[0].rank}: ${ranks[0].text}`);
      expect(item.description).not.toContain(ranks[9].text);
    }
    const item = view.items.find((it) => it.id === relicNamed('Amalgam').id)!;
    const ranks = relicRankEffectsOf(item);
    const decode = (html: string) => html
      .replace(/<[^>]+>/g, '')
      .replace(/&#x27;/g, "'")
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>');
    for (const variant of ['preview', 'peek'] as const) {
      const html = renderToStaticMarkup(createElement(RelicRankList, { ranks, variant }));
      expect((html.match(/role="listitem"/g) ?? []).length).toBe(10);
      for (const effect of ranks) {
        expect(html).toContain(`data-relic-rank="${effect.rank}"`);
        expect(html).toContain(`R${effect.rank}`);
        expect(decode(html)).toContain(effect.text);
      }
      expect(html).not.toMatch(/\btitle=/);
    }
    const previewHtml = renderToStaticMarkup(createElement(RelicRankList, { ranks, variant: 'preview' }));
    expect(previewHtml).toContain('tabindex="0"');
  });

  it('annotates and disables conflicting bearer options, flags conflicts and offers Attune to active slot', () => {
    const noop = () => {};
    const emptyTools = (): SlotTools => ({
      clipboard: { slot: false, gear: false }, clipboardLabel: null,
      copySlot: noop, pasteSlot: noop, duplicateSlot: noop, moveSlot: noop, swapSlots: noop, clearSlot: noop,
      copyGear: noop, pasteGear: noop, copyGearToSlot: noop, swapGear: noop, clearGear: noop,
      applyArtifactToEmpty: noop, resetGems: noop, duplicateGem: noop, resetGem: noop, removeGem: noop, removeExtraGems: noop,
    });
    const renderRelicInspector = (build: Build, activeSlot: number) => {
      const focus: BoxFocus = { box: 'relics', slotIndex: activeSlot };
      const props: BoxInspectorProps = {
        build, data, index, boxFocus: focus, activeSlot, issues: [], patchSlot: noop, openPicker: noop,
        onOpenChecks: noop, tools: emptyTools(), onUpdate: noop, onItemNoteChange: noop, onBuildNotesChange: noop,
        onRunMax: noop, maxPulse: null, onFocusBox: noop,
        onSetupConfirm: noop, onSetupSaveExit: noop, onSetupSkip: noop,
      };
      return renderToStaticMarkup(createElement(BoxInspector, props));
    };
    const cardOf = (html: string, planId: string) => {
      const start = html.indexOf(`data-relic-plan="${planId}"`);
      expect(start).toBeGreaterThanOrEqual(0);
      const next = html.indexOf('data-relic-plan="', start + 1);
      return html.slice(start, next > 0 ? next : undefined);
    };
    const hanti = relicNamed('Hanti & Jihi');
    const amalgam = relicNamed('Amalgam');
    const build = fillParty(createEmptyBuild(data.meta.snapshot, 'Relic Bearer Conflict'));
    build.relics = [relicPlan('r1', hanti.id, 0, 10), relicPlan('r2', amalgam.id, 1, 10)];
    const html = renderRelicInspector(build, 2);
    const cardR2 = cardOf(html, 'r2');
    const cardR1 = cardOf(html, 'r1');
    expect(cardR2).toContain(`Slot 01 — ${aegis.name} · has Hanti &amp; Jihi`);
    expect(cardR1).toContain(`Slot 02 — ${smoke.name} · has Amalgam`);
    const option0R2 = /<option value="0"[^>]*>[^<]*<\/option>/.exec(cardR2)?.[0] ?? '';
    expect(option0R2).toContain('Slot 01');
    expect(option0R2).toContain('has Hanti &amp; Jihi');
    expect(option0R2).toContain('disabled');
    const option1R1 = /<option value="1"[^>]*>[^<]*<\/option>/.exec(cardR1)?.[0] ?? '';
    expect(option1R1).toContain('has Amalgam');
    expect(option1R1).toContain('disabled');
    // Free active slot: both cards offer the quick action + bearer rules InfoTip.
    expect((html.match(/Attune to active slot/g) ?? []).length).toBe(2);
    expect(html).toContain(`Attune ${amalgam.name} to active Slot 03 — ${thirdCreature.name}`);
    expect(html).toContain('aria-label="Relic bearer rules"');
    expect(html).not.toMatch(/\stitle="/);

    // Active slot occupied by another Relic: no quick action.
    expect(renderRelicInspector(build, 0)).not.toContain('Attune to active slot');
    expect(renderRelicInspector(build, 1)).not.toContain('Attune to active slot');

    // Existing duplicate bearer (legacy build): current option stays selectable, conflict is flagged with InfoTip.
    const dup = fillParty(createEmptyBuild(data.meta.snapshot, 'Relic Bearer Duplicate'));
    dup.relics = [relicPlan('d1', hanti.id, 0, 10), relicPlan('d2', amalgam.id, 0, 10)];
    const dupHtml = renderRelicInspector(dup, 2);
    expect(dupHtml).toContain('already has');
    expect(dupHtml).toContain('one Relic per creature');
    expect(dupHtml).toContain('aria-label="Relic bearer conflict"');
    const dupCardR2 = cardOf(dupHtml, 'd2');
    const currentOpt = /<option value="0"[^>]*>[^<]*<\/option>/.exec(dupCardR2)?.[0] ?? '';
    expect(currentOpt).toContain('Slot 01 — Aegis Angel · has Hanti &amp; Jihi');
    expect(currentOpt).not.toContain('disabled');
  });
});

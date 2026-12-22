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
    expect(cascading.descriptionText).toBe('Cascading');
    expect(cascading.subtitle).toContain('Aquamarine');
    expect(pickerItemMatches(cascading, 'aquamarine')).toBe(true);
    expect(pickerItemMatches(cascading, 'tenebris')).toBe(true);

    const acidBreath = sets.spells.find((it) => it.title === 'Acid Breath') as PickerRowItem;
    expect(acidBreath.descriptionText).toContain('Burning');
    expect(pickerItemMatches(acidBreath, 'burning')).toBe(true);
    expect(pickerItemMatches(acidBreath, 'acid burning')).toBe(true);
  });
});

// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData } from './types';
import { searchKeywords } from './keywordSearch';
import {
  keywordInsertTypes, keywordInsertValue, keywordResultsForInsert, keywordStatusKind,
} from './keywordSearchUi';

function readShard<T>(name: string): T {
  const url = new URL(`../../public/data/${name}.json`, import.meta.url);
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T;
}

const data = {
  traits: readShard<AppData['traits']>('traits'),
  spells: readShard<AppData['spells']>('spells'),
  perks: readShard<AppData['perks']>('perks'),
  artifactMods: readShard<AppData['artifactMods']>('artifactMods'),
  gemProps: readShard<AppData['gemProps']>('gemProps'),
  reference: readShard<AppData['reference']>('reference'),
} as unknown as AppData;

describe('keyword overlay insert helpers', () => {
  it('maps macro parameter kinds to allowed keyword result types', () => {
    expect(keywordInsertTypes('trait')).toEqual(['trait']);
    expect(keywordInsertTypes('spell')).toEqual(['spell']);
    expect(keywordInsertTypes('buff')).toEqual(['status']);
    expect(keywordInsertTypes('debuff')).toEqual(['status']);
    expect(keywordInsertTypes('minion')).toBeNull();
    expect(keywordInsertTypes('percent')).toBeNull();
    expect(keywordInsertTypes(undefined)).toBeNull();
  });

  it('filters and maps the Silenced status into a debuff parameter', () => {
    const results = searchKeywords('silenced', data, { limit: 500 });
    const status = results.find((result) => result.type === 'status' && result.name === 'Silenced')!;
    expect(status).toBeTruthy();
    expect(keywordStatusKind(status)).toBe('debuff');
    const debuffs = keywordResultsForInsert(results, 'debuff');
    expect(debuffs.every((result) => result.type === 'status' && keywordStatusKind(result) === 'debuff')).toBe(true);
    expect(debuffs.some((result) => result.name === 'Silenced')).toBe(true);
    expect(keywordInsertValue(status, 'debuff', data)).toBe('debuff:silenced');
    expect(keywordInsertValue(status, 'buff', data)).toBeNull();
    expect(keywordInsertValue(status, 'trait', data)).toBeNull();
    expect(keywordResultsForInsert(results, 'buff').some((result) => result.name === 'Silenced')).toBe(false);
  });

  it('maps trait and spell results to their stored ids and rejects other kinds', () => {
    const traitHit = searchKeywords('squelch', data, { limit: 50 }).find((result) => result.type === 'trait')!;
    expect(keywordInsertValue(traitHit, 'trait', data)).toBe(traitHit.id);
    expect(keywordInsertValue(traitHit, 'spell', data)).toBeNull();
    expect(keywordResultsForInsert([traitHit], 'trait').map((result) => result.id)).toEqual([traitHit.id]);
    expect(keywordResultsForInsert([traitHit], 'spell')).toEqual([]);

    const spellHit = searchKeywords('fireball', data, { limit: 50 }).find((result) => result.type === 'spell')!;
    expect(keywordInsertValue(spellHit, 'spell', data)).toBe(spellHit.id);
    const agile = searchKeywords('agile', data, { limit: 50 }).find((result) => result.type === 'status' && result.name === 'Agile')!;
    expect(keywordInsertValue(agile, 'buff', data)).toBe('buff:agile');
  });
});

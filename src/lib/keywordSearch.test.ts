// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData } from './types';
import { GLOSSARY_ENTRIES } from '../data/glossary';
import { collectKeywordDocs, groupKeywordResults, keywordHighlightRanges, searchKeywords } from './keywordSearch';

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
const dataAgain = { ...data } as unknown as AppData;

const ALLOWED_SOURCES = ['Game', 'Wiki', 'Game + Wiki', 'Unknown'] as const;

function checkRanges(text: string, ranges: readonly { start: number; end: number }[], pattern: RegExp): void {
  let cursor = 0;
  for (const range of ranges) {
    expect(range.start).toBeGreaterThanOrEqual(cursor);
    expect(range.end).toBeGreaterThan(range.start);
    expect(range.end).toBeLessThanOrEqual(text.length);
    expect(pattern.test(text.slice(range.start, range.end))).toBe(true);
    cursor = range.end;
  }
}

describe('keyword search corpus', () => {
  it('auto-scales from committed catalogs and builds valid docs for every record', () => {
    const docs = collectKeywordDocs(data);
    const statusCount = GLOSSARY_ENTRIES.filter((entry) => entry.category === 'status').length;
    const termCount = GLOSSARY_ENTRIES.length - statusCount;
    const expected = {
      trait: data.traits.length,
      spell: data.spells.length,
      perk: data.perks.length,
      status: statusCount,
      term: termCount,
      property: data.artifactMods.length + data.gemProps.length + data.reference.realmProperties.length,
    };
    const counts: Record<string, number> = {};
    for (const doc of docs) counts[doc.type] = (counts[doc.type] ?? 0) + 1;
    expect(counts).toEqual(expected);
    expect(collectKeywordDocs(dataAgain)).not.toBe(docs); // separate AppData object builds its own cache
    const seen = new Set<string>();
    for (const doc of docs) {
      const key = `${doc.type}:${doc.id}`;
      expect(seen.has(key), key).toBe(false);
      seen.add(key);
      expect(doc.name.trim().length, doc.id).toBeGreaterThan(0);
      expect(doc.description.trim().length, doc.id).toBeGreaterThan(0);
      expect(doc.typeLabel.trim().length, doc.id).toBeGreaterThan(0);
      expect(doc.subtitle.trim().length, doc.id).toBeGreaterThan(0);
      expect(ALLOWED_SOURCES).toContain(doc.source);
      expect(doc.codexHref.startsWith('#/codex?entry='), doc.id).toBe(true);
      expect(decodeURIComponent(doc.codexHref.slice('#/codex?entry='.length)), doc.id).toBe(doc.id);
    }
  });

  it('finds every glossary/status/property doc by its exact name and a data-scaled sample of traits/spells/perks', () => {
    const docs = collectKeywordDocs(data);
    const sample = docs.filter((doc, index) => {
      if (doc.type === 'status' || doc.type === 'term' || doc.type === 'property') return true;
      return index % 25 === 0;
    });
    expect(sample.length).toBeGreaterThan(200);
    for (const doc of sample) {
      const results = searchKeywords(doc.name, data, { limit: 2000 });
      expect(results.some((result) => result.id === doc.id && result.type === doc.type), `${doc.type}:${doc.id} ${doc.name}`).toBe(true);
      const match = results.find((result) => result.id === doc.id && result.type === doc.type)!;
      checkRanges(match.name, match.nameHighlights, /./i);
      checkRanges(match.description, match.descriptionHighlights, /./i);
      checkRanges(match.excerpt, match.excerptHighlights, /./i);
      expect(match.excerpt.length).toBeGreaterThan(0);
      expect(match.excerpt.length).toBeLessThanOrEqual(222);
    }
  });
});

describe('keyword search results', () => {
  it('returns the Silenced status term plus traits and spells mentioning Silenced', () => {
    const results = searchKeywords('silenced', data, { limit: 500 });
    expect(results.length).toBeGreaterThan(20);
    expect(results[0]!.name).toBe('Silenced');
    expect(results[0]!.id).toBe('term:silenced');
    expect(results[0]!.type).toBe('status');
    expect(results[0]!.source).toBe('Game');
    expect(results[0]!.description).toBe('Creatures with Silenced cannot cast spells. Overwrites Scorned.');
    expect(results[0]!.excerptHighlights.length).toBeGreaterThan(0);
    const traits = results.filter((result) => result.type === 'trait');
    const spells = results.filter((result) => result.type === 'spell');
    const perks = results.filter((result) => result.type === 'perk');
    expect(traits.length).toBe(data.traits.filter((trait) => trait.text.includes('Silenced')).length);
    expect(spells.length).toBe(data.spells.filter((spell) => spell.text.includes('Silenced')).length);
    expect(perks.length).toBe(data.perks.filter((perk) => perk.text.includes('Silenced')).length);
    expect(traits.some((result) => result.id === 'trait:squelch')).toBe(true);
    expect(spells.some((result) => result.id === 'spell:spell-lock')).toBe(true);
    expect(results.some((result) => result.id === 'artmod:silencedondamage')).toBe(true);
    for (const result of results) {
      checkRanges(result.name, result.nameHighlights, /silenced/i);
      checkRanges(result.description, result.descriptionHighlights, /silenced/i);
      checkRanges(result.excerpt, result.excerptHighlights, /silenced/i);
    }
  });

  it('ranks name matches ahead of description mentions and supports type filters', () => {
    const results = searchKeywords('fireball', data);
    expect(results[0]).toMatchObject({ type: 'spell', name: 'Fireball', id: 'spell:fireball' });
    const filtered = searchKeywords('fireball', data, { types: ['spell'] });
    expect(filtered.every((result) => result.type === 'spell')).toBe(true);
    const noProperty = searchKeywords('spell', data, { types: ['term', 'status'] });
    expect(noProperty.every((result) => result.type === 'term' || result.type === 'status')).toBe(true);
    expect(searchKeywords('   ', data)).toEqual([]);
    expect(searchKeywords('fireball', data, { limit: 0 })).toEqual([]);
    expect(searchKeywords('fireball', data, { limit: 2 })).toHaveLength(2);
  });

  it('finds Spell Gem and Artifact properties with source chips and excerpts', () => {
    const magnetic = searchKeywords('magnetic', data);
    const magneticDoc = magnetic.find((result) => result.id === 'gemprop:magnetic')!;
    expect(magneticDoc).toBeTruthy();
    expect(magneticDoc.type).toBe('property');
    expect(magneticDoc.subtype).toBe('gem');
    expect(magneticDoc.source).toBe('Game + Wiki');
    expect(magneticDoc.description).toContain('15%');

    const slots = searchKeywords('spell gem slots', data);
    expect(slots.some((result) => result.id === 'artmod:spellgemslots')).toBe(true);
    const artifact = slots.find((result) => result.id === 'artmod:spellgemslots')!;
    expect(artifact.type).toBe('property');
    expect(artifact.subtype).toBe('artifact');
    expect(artifact.description).toBe('Creature has additional Spell Gem slots.');

    const longResult = searchKeywords('silenced', data, { limit: 500 }).find((result) => result.description.length > 220);
    expect(longResult).toBeTruthy();
    expect(longResult!.excerpt.length).toBeLessThan(longResult!.description.length);
    expect(longResult!.excerpt.startsWith('…') || longResult!.excerpt.endsWith('…')).toBe(true);
    checkRanges(longResult!.excerpt, longResult!.excerptHighlights, /silenced/i);
  });

  it('groups results by first-ranked type and merges highlight ranges', () => {
    const results = searchKeywords('silenced', data, { limit: 50 });
    const groups = groupKeywordResults(results);
    expect(groups.map((group) => group.type)).toEqual([...new Set(results.map((result) => result.type))]);
    expect(groups[0]!.type).toBe('status');
    expect(groups.flatMap((group) => group.items)).toHaveLength(results.length);
    const ranges = keywordHighlightRanges('Silenced and silenced again', ['silenced']);
    expect(ranges).toEqual([{ start: 0, end: 8 }, { start: 13, end: 21 }]);
    expect(keywordHighlightRanges('', ['x'])).toEqual([]);
    expect(keywordHighlightRanges('abc', [])).toEqual([]);
  });
});

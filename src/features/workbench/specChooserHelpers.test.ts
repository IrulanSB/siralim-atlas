// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Perk, Spec } from '../../lib/types';
import {
  DEFAULT_SPEC_FILTER, SPEC_FILTERS, filterSpecs, sortSpecsForChooser, specAbbr, specFilterCounts, specMatchesFilter,
  specMatchesQuery, specPerksFor, specSearchHaystack, specTags,
} from './specChooserHelpers';

function readShard<T>(name: string): T {
  const url = new URL(`../../../public/data/${name}.json`, import.meta.url);
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T;
}

const specs = readShard<Spec[]>('specs');
const perks = readShard<Perk[]>('perks');

function spec(partial: Partial<Spec> & { id: string; name: string }): Spec {
  return {
    abbreviation: '',
    description: '',
    unlockText: '',
    unlock: [],
    perkIds: [],
    isNew2_0: false,
    isChallenge: false,
    starterAllowed: true,
    ...partial,
  };
}

describe('specAbbr', () => {
  it('uses data abbreviations uppercased and derives initials when blank', () => {
    expect(specAbbr({ name: 'Evoker', abbreviation: 'EV' })).toBe('EV');
    expect(specAbbr({ name: 'Evoker', abbreviation: ' ev ' })).toBe('EV');
    expect(specAbbr({ name: 'Mermaid', abbreviation: '' })).toBe('ME');
    expect(specAbbr({ name: 'Antiquarian', abbreviation: null as unknown as string })).toBe('AN');
    expect(specAbbr({ name: 'Rune Knight', abbreviation: '   ' })).toBe('RK');
    expect(specAbbr({ name: 'Warden', abbreviation: '' })).toBe('WA');
  });

  it('produces a non-empty seal abbreviation for every real specialization', () => {
    for (const s of specs) {
      expect(specAbbr(s).length, s.name).toBeGreaterThan(0);
      expect(specAbbr(s).length, s.name).toBeLessThanOrEqual(4);
    }
  });
});

describe('search + filters on real spec data', () => {
  it('searches name, abbreviation, description, unlock text and unlock labels', () => {
    expect(specMatchesQuery(spec({ id: 's:1', name: 'Evoker', abbreviation: 'EV', description: 'Lightning caster' }), 'evok')).toBe(true);
    expect(specMatchesQuery(spec({ id: 's:1', name: 'Evoker', abbreviation: 'EV' }), 'ev')).toBe(true);
    expect(specMatchesQuery(spec({ id: 's:1', name: 'Evoker', description: 'Lightning caster' }), 'lightning caster')).toBe(true);
    expect(specMatchesQuery(spec({ id: 's:1', name: 'Evoker', unlock: [{ kind: 'project', label: 'Unlock project', detail: 'Complete the Spire', evidence: 'game-files', confidence: 'verified' }] }), 'spire')).toBe(true);
    expect(specMatchesQuery(spec({ id: 's:1', name: 'Evoker', unlockText: 'After completing this Project' }), 'project')).toBe(true);
    expect(specMatchesQuery(spec({ id: 's:1', name: 'Evoker' }), 'pyromancer')).toBe(false);
    expect(specSearchHaystack(spec({ id: 's:1', name: 'Evoker', abbreviation: 'EV' }))).toContain('ev');
  });

  it('matches starter / new / challenge filters and covers every filter in SPEC_FILTERS', () => {
    expect(SPEC_FILTERS.map((f) => f.label)).toEqual(['All', 'Starter-eligible', 'New in 2.0', 'Challenge']);
    expect(DEFAULT_SPEC_FILTER).toBe('all');
    const sample = spec({ id: 's:1', name: 'Test', starterAllowed: true, isNew2_0: true, isChallenge: true });
    expect(specMatchesFilter(sample, 'all')).toBe(true);
    expect(specMatchesFilter(sample, 'starter')).toBe(true);
    expect(specMatchesFilter(sample, 'new')).toBe(true);
    expect(specMatchesFilter(sample, 'challenge')).toBe(true);

    const counts = specFilterCounts(specs);
    expect(counts.all).toBe(specs.length);
    expect(counts.starter).toBe(specs.filter((s) => s.starterAllowed).length);
    expect(counts.new).toBe(specs.filter((s) => s.isNew2_0).length);
    expect(counts.challenge).toBe(specs.filter((s) => s.isChallenge).length);
    expect(filterSpecs(specs, '', 'new').every((s) => s.isNew2_0)).toBe(true);
    expect(filterSpecs(specs, '', 'challenge').every((s) => s.isChallenge)).toBe(true);
    expect(filterSpecs(specs, '', 'starter').every((s) => s.starterAllowed)).toBe(true);
    expect(filterSpecs(specs, '', 'new').length).toBeGreaterThan(0);
  });

  it('sorts starter-eligible first, then alphabetically, on real data', () => {
    const sorted = sortSpecsForChooser(specs);
    expect(sorted).toHaveLength(specs.length);
    const firstNonStarter = sorted.findIndex((s) => !s.starterAllowed);
    expect(firstNonStarter).toBeGreaterThan(0);
    expect(sorted.slice(0, firstNonStarter).every((s) => s.starterAllowed)).toBe(true);
    expect(sorted.slice(firstNonStarter).every((s) => !s.starterAllowed)).toBe(true);
    for (let i = 1; i < sorted.length; i += 1) {
      if (sorted[i - 1].starterAllowed === sorted[i].starterAllowed) {
        expect(sorted[i - 1].name.localeCompare(sorted[i].name, undefined, { sensitivity: 'base' })).toBeLessThanOrEqual(0);
      }
    }
    // Non-starter Antiquarian sorts after all starter-eligible specs.
    expect(sorted[sorted.length - 1].id).toBe('spec:antiquarian');
  });

  it('combines query and filter', () => {
    const list = filterSpecs(specs, 'challenge', 'all');
    expect(list.length).toBeGreaterThan(0);
    expect(filterSpecs(specs, 'no-such-specialization-xyz', 'all')).toEqual([]);
    const combined = filterSpecs(specs, 'deprived', 'challenge');
    expect(combined.map((s) => s.id)).toEqual(['spec:deprived']);
    expect(filterSpecs(specs, 'deprived', 'new')).toEqual([]);
  });
});

describe('specPerksFor + specTags', () => {
  it('lists real perks in the spec order and falls back to specId filtering', () => {
    const evoker = specs.find((s) => s.id === 'spec:evoker')!;
    const list = specPerksFor(evoker, perks);
    expect(list.length).toBe(evoker.perkIds.length);
    expect(list.map((p) => p.id)).toEqual(evoker.perkIds);
    expect(list.every((p) => p.specId === evoker.id)).toBe(true);

    const fakeId = 'spec:fake';
    const fake = spec({
      id: fakeId,
      name: 'Fake',
      perkIds: ['perk:missing', evoker.perkIds[0]],
    });
    const byId = new Map(perks.map((p) => [p.id, p]));
    const withId = specPerksFor(fake, perks, byId);
    expect(withId.map((p) => p.id)).toEqual([evoker.perkIds[0]]);

    // Unknown ids alone fall back to matching by specId.
    const missingOnly = spec({ id: evoker.id, name: 'Fake', perkIds: ['perk:missing'] });
    const fallbackMissing = specPerksFor(missingOnly, perks, byId);
    expect(fallbackMissing.length).toBe(evoker.perkIds.length);

    const fallback = specPerksFor({ id: evoker.id, perkIds: [] }, perks);
    expect(fallback.length).toBeGreaterThan(0);
    expect(fallback.every((p) => p.specId === evoker.id)).toBe(true);
  });

  it('tags only factual flags (New, Challenge, Starter) and never invents roles', () => {
    const tags = specTags(spec({ id: 's', name: 'X', isNew2_0: true, isChallenge: true, starterAllowed: false }));
    expect(tags.map((t) => t.label)).toEqual(['New in 2.0', 'Challenge']);
    expect(tags.map((t) => t.id)).not.toContain('starter');
    expect(specTags(spec({ id: 's', name: 'X' })).map((t) => t.id)).toEqual(['starter']);
  });
});

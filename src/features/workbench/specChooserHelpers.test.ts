// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Perk, Spec } from '../../lib/types';
import {
  DEFAULT_SPEC_FILTER, SPEC_FILTERS, filterSpecs, perkCostLabel, sortSpecsForChooser, specAbbr, specCategory,
  specFilterCounts, specIsAdvanced, specMatchesFilter, specMatchesQuery, specMeta, specMetaSlugs, specPerksFor,
  specPreviewPerks, specSearchHaystack, specTags,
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

  it('searches chooser copy (hook, tags, key mechanics) for real specs', () => {
    const pyro = specs.find((s) => s.id === 'spec:pyromancer')!;
    expect(specMatchesQuery(pyro, 'pyro')).toBe(true);
    expect(specMatchesQuery(pyro, 'flame')).toBe(true);
    const spellweaver = specs.find((s) => s.id === 'spec:spellweaver')!;
    expect(specMatchesQuery(spellweaver, 'colorwave')).toBe(true);
    expect(filterSpecs(specs, 'pyro', 'all').map((s) => s.id)).toContain('spec:pyromancer');
    expect(filterSpecs(specs, 'pyro', 'challenge')).toEqual([]);
  });

  it('matches All / Starter / Advanced / Challenge filters and covers every filter in SPEC_FILTERS', () => {
    expect(SPEC_FILTERS.map((f) => f.label)).toEqual(['All', 'Starter', 'Advanced', 'Challenge']);
    expect(DEFAULT_SPEC_FILTER).toBe('all');
    const sample = spec({ id: 's:1', name: 'Test', starterAllowed: true, isChallenge: true });
    expect(specMatchesFilter(sample, 'all')).toBe(true);
    expect(specMatchesFilter(sample, 'starter')).toBe(true);
    expect(specMatchesFilter(sample, 'challenge')).toBe(true);
    expect(specMatchesFilter(sample, 'advanced')).toBe(false);
    expect(specMatchesFilter(spec({ id: 's:2', name: 'Req', unlock: [{ kind: 'requirement', label: 'Needs X', evidence: 'wiki', confidence: 'community' }] }), 'advanced')).toBe(true);
    expect(specMatchesFilter(spec({ id: 's:3', name: 'Locked', starterAllowed: false }), 'advanced')).toBe(true);

    const counts = specFilterCounts(specs);
    expect(counts.all).toBe(43);
    expect(counts.all).toBe(specs.length);
    expect(counts.starter).toBe(specs.filter((s) => s.starterAllowed).length);
    expect(counts.advanced).toBe(specs.filter((s) => specIsAdvanced(s)).length);
    expect(counts.advanced).toBe(3);
    expect(counts.challenge).toBe(specs.filter((s) => s.isChallenge).length);
    expect(counts.challenge).toBe(2);
    expect(filterSpecs(specs, '', 'advanced').map((s) => s.id).sort()).toEqual([
      'spec:antiquarian', 'spec:fanatic', 'spec:royal',
    ]);
    expect(filterSpecs(specs, '', 'challenge').every((s) => s.isChallenge)).toBe(true);
    expect(filterSpecs(specs, '', 'starter').every((s) => s.starterAllowed)).toBe(true);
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
    expect(filterSpecs(specs, 'deprived', 'advanced')).toEqual([]);
  });
});

describe('spec metadata coverage', () => {
  it('has explicit hook/tags/keys/accent copy for all 43 real specializations', () => {
    expect(specs).toHaveLength(43);
    const slugs = new Set(specMetaSlugs());
    expect(slugs.size).toBe(43);
    const seenHooks = new Set<string>();
    for (const s of specs) {
      const slug = s.id.replace(/^spec:/, '');
      expect(slugs.has(slug), `${s.name} missing metadata`).toBe(true);
      const meta = specMeta(s.id);
      expect(meta.hook.length, `${s.name} hook length`).toBeGreaterThan(8);
      expect(meta.hook.length, `${s.name} hook too long (<= 60)`).toBeLessThanOrEqual(60);
      expect(seenHooks.has(meta.hook), `${s.name} duplicate hook`).toBe(false);
      seenHooks.add(meta.hook);
      expect(meta.tags, `${s.name} tags`).toHaveLength(2);
      expect(meta.tags.every((tag) => tag.trim().length > 0 && tag.length <= 14), `${s.name} tag lengths`).toBe(true);
      expect(meta.keys.length, `${s.name} mechanics`).toBeGreaterThan(0);
      expect(meta.keys.every((key) => key.trim().length > 0 && key.length <= 32), `${s.name} key lengths`).toBe(true);
      expect(meta.acc, `${s.name} accent`).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it('resolves curated preview picks to real perks of the same spec', () => {
    const hellKnight = specs.find((s) => s.id === 'spec:hell-knight')!;
    const preview = specPreviewPerks(hellKnight, perks);
    expect(preview.map((p) => p.name)).toEqual([
      'Enduring Rage', 'Reckless Abandon', 'Magma Diver', 'Death Sentence',
    ]);
    for (const s of specs) {
      const picks = specPreviewPerks(s, perks);
      expect(picks.length, s.name).toBeGreaterThan(0);
      expect(picks.length, s.name).toBeLessThanOrEqual(4);
      expect(picks.every((p) => p.specId === s.id), `${s.name} picks belong to spec`).toBe(true);
      const all = specPerksFor(s, perks);
      expect(picks.length, s.name).toBeLessThanOrEqual(all.length);
    }
  });

  it('sorts/categorizes specs from real data flags', () => {
    expect(specCategory(specs.find((s) => s.id === 'spec:deprived')!).id).toBe('challenge');
    expect(specCategory(specs.find((s) => s.id === 'spec:pariah')!).id).toBe('challenge');
    expect(specCategory(specs.find((s) => s.id === 'spec:antiquarian')!).id).toBe('advanced');
    expect(specCategory(specs.find((s) => s.id === 'spec:fanatic')!).id).toBe('advanced');
    expect(specCategory(specs.find((s) => s.id === 'spec:royal')!).id).toBe('advanced');
    expect(specCategory(specs.find((s) => s.id === 'spec:hell-knight')!).id).toBe('starter');
    expect(specCategory(spec({ id: 's', name: 'X' }))).toEqual({ id: 'starter', label: 'Starter' });
  });
});

describe('specPerksFor + specTags + perkCostLabel', () => {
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

  it('formats perk cost labels for single-rank, multi-rank and ascension perks', () => {
    expect(perkCostLabel({ ranks: 1, costPerRank: 100 })).toBe('100 pts');
    expect(perkCostLabel({ ranks: 30, costPerRank: 3 })).toBe('3 pts × 30 ranks');
    expect(perkCostLabel({ ranks: 1, costPerRank: 1 })).toBe('1 pt');
    expect(perkCostLabel({ ranks: 5, costPerRank: 1 })).toBe('1 pt × 5 ranks');
  });

  it('tags only factual flags (New, Challenge, Starter) and never invents roles', () => {
    const tags = specTags(spec({ id: 's', name: 'X', isNew2_0: true, isChallenge: true, starterAllowed: false }));
    expect(tags.map((t) => t.label)).toEqual(['New in 2.0', 'Challenge']);
    expect(tags.map((t) => t.id)).not.toContain('starter');
    expect(specTags(spec({ id: 's', name: 'X' })).map((t) => t.id)).toEqual(['starter']);
  });
});

// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { AppData, Spell } from './types';
import {
  SPELL_COVERAGE_OPTIONS,
  SPELL_FACET_GROUPS,
  SPELL_ROLE_OPTIONS,
  SPELL_SORT_OPTIONS,
  compareSpellFacts,
  filterSpells,
  rankSpellRecommendations,
  sortSpells,
  spellCoverageBadge,
  spellFacetCounts,
  spellMatchesFacetSelection,
  spellMatchesQuery,
  spellRoleBadges,
  type SpellFacetSelection,
  type SpellSortId,
} from './spellFilters';
import { spellFacts } from './sim/effectTaxonomy';

function readShard<T>(name: string): T {
  const url = new URL(`../../public/data/${name}.json`, import.meta.url);
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T;
}

let spells: Spell[];
const byName = (name: string): Spell => {
  const spell = spells.find((s) => s.name === name);
  if (!spell) throw new Error(`Missing spell ${name}`);
  return spell;
};

beforeAll(() => {
  spells = readShard<AppData['spells']>('spells');
});

describe('spell filter definitions', () => {
  it('exposes the canonical role/facet/group/sort order', () => {
    expect(SPELL_ROLE_OPTIONS.map((o) => o.id)).toEqual([
      'damage', 'aoe', 'heal', 'buff', 'debuff', 'control', 'barrier', 'cleanse', 'dispel',
      'resurrect', 'stats', 'minions', 'timeline', 'extra-action', 'charges', 'arcane', 'kill',
    ]);
    expect(SPELL_FACET_GROUPS.map((g) => g.id)).toEqual(['role', 'targeting', 'coverage', 'source', 'charges', 'other']);
    expect(SPELL_COVERAGE_OPTIONS.map((o) => o.id)).toEqual(['exact', 'approx', 'unmodeled']);
    expect(SPELL_SORT_OPTIONS.map((o) => o.id)).toEqual([
      'recommended', 'name-asc', 'name-desc', 'damage-desc', 'damage-asc',
      'charges-desc', 'charges-asc', 'new-desc', 'new-asc',
    ]);
  });

  it('ORs role options and ANDs across facet groups', () => {
    const fireballFacts = spellFacts(byName('Fireball'));
    expect(spellMatchesFacetSelection(fireballFacts, { role: ['damage', 'heal'] })).toBe(true);
    expect(spellMatchesFacetSelection(fireballFacts, { role: ['damage'], coverage: ['exact'] })).toBe(true);
    expect(spellMatchesFacetSelection(fireballFacts, { role: ['damage'], coverage: ['approx'] })).toBe(false);
    expect(spellMatchesFacetSelection(fireballFacts, { targeting: ['all-enemies'] })).toBe(false);
    expect(spellMatchesFacetSelection(spellFacts(byName('Blastwave')), { targeting: ['all-enemies'], coverage: ['exact'] })).toBe(true);
    // Unknown ids never hide results.
    expect(spellMatchesFacetSelection(fireballFacts, { role: ['nope'] })).toBe(true);
  });

  it('computes facet counts excluding their own group and supports a base predicate', () => {
    const sample = [byName('Fireball'), byName('Blastwave'), byName('Healing'), byName('Divine Aegis')];
    const selection: SpellFacetSelection = { role: ['damage'] };
    const counts = spellFacetCounts(sample, selection);
    // Coverage counts apply the role=damage filter (Fireball exact, Blastwave exact).
    expect(counts.coverage.exact).toBe(2);
    expect(counts.coverage.approx).toBe(0);
    // Role counts ignore the role group's own selection.
    expect(counts.role.damage).toBe(2);
    expect(counts.role.heal).toBe(1);
    expect(counts.role.barrier).toBe(1);
    const baseCounts = spellFacetCounts(sample, selection, { base: (f) => f.klass === 'Life' });
    expect(baseCounts.role.heal).toBe(1);
    expect(baseCounts.role.damage).toBe(0);
  });

  it('filters by query, class and facet selection', () => {
    const fire = filterSpells(spells, { query: 'fireball', selection: { role: ['damage'] } });
    expect(fire.some((s) => s.name === 'Fireball')).toBe(true);
    expect(filterSpells(spells, { query: 'fireball', selection: { role: ['cleanse'] } }).some((s) => s.name === 'Fireball')).toBe(false);
    const lifeFire = filterSpells(spells, { query: 'fire', klass: 'Life' });
    expect(lifeFire.length).toBeGreaterThan(0);
    expect(lifeFire.every((s) => s.klass === 'Life')).toBe(true);
    expect(spellMatchesQuery(spellFacts(byName('Fireball')), 'burning')).toBe(true);
    expect(spellMatchesQuery(spellFacts(byName('Fireball')), 'definitelynotaspell')).toBe(false);
  });
});

describe('spell sort metrics', () => {
  const sampleNames = ['Fireball', 'Blastwave', 'Healing', 'Divine Aegis', 'Holy Armor', 'Heat Beam', 'Mutilate'];
  const sample = (): Spell[] => sampleNames.map(byName);

  it('sorts by name ascending and descending', () => {
    const asc = sortSpells(sample(), 'name-asc').map((s) => s.name);
    expect(asc).toEqual([...asc].sort((a, b) => a.localeCompare(b)));
    const desc = sortSpells(sample(), 'name-desc').map((s) => s.name);
    expect(desc).toEqual([...desc].sort((a, b) => b.localeCompare(a)));
  });

  it('sorts damage tier high to low with special-scaling damage recognized', () => {
    const ordered = sortSpells(sample(), 'damage-desc');
    const tiers = ordered.map((s) => spellFacts(s).damageTier);
    expect(tiers).toEqual([...tiers].sort((a, b) => b - a));
    expect(ordered[0].name).toBe('Heat Beam'); // devastating
    expect(ordered.some((s) => s.name === 'Divine Aegis')).toBe(true); // non-damage stays last
  });

  it('sorts charges high→low and low→high with unknown values last', () => {
    const high = sortSpells(sample(), 'charges-desc');
    expect(spellFacts(high[0]).charges).toBeGreaterThanOrEqual(spellFacts(high[1]).charges ?? 0);
    expect(high[0].name).toBe('Divine Aegis'); // 15
    for (let i = 1; i < high.length; i += 1) {
      expect((spellFacts(high[i - 1]).charges ?? 0) >= (spellFacts(high[i]).charges ?? 0)).toBe(true);
    }
    const low = sortSpells(sample(), 'charges-asc');
    expect(low[0].name).toBe('Heat Beam'); // 1 charge
    for (let i = 1; i < low.length; i += 1) {
      expect((spellFacts(low[i - 1]).charges ?? 0) <= (spellFacts(low[i]).charges ?? 0)).toBe(true);
    }
    const withNull: Spell[] = [
      { ...byName('Fireball'), id: 'test:null', name: 'Null Charges', charges: null },
      byName('Fireball'),
    ];
    const sortedNull = sortSpells(withNull, 'charges-desc');
    expect(sortedNull[sortedNull.length - 1].id).toBe('test:null');
    const sortedNullAsc = sortSpells(withNull, 'charges-asc');
    expect(sortedNullAsc[sortedNullAsc.length - 1].id).toBe('test:null');
  });

  it('puts new 2.0 spells first when requested (and last in reverse)', () => {
    const newSpell = spells.find((s) => s.isNew2_0);
    expect(newSpell).toBeTruthy();
    const ordered = sortSpells([byName('Fireball'), newSpell!], 'new-desc');
    expect(ordered[0].id).toBe(newSpell!.id);
    const reversed = sortSpells([newSpell!, byName('Fireball')], 'new-asc');
    expect(reversed[reversed.length - 1].id).toBe(newSpell!.id);
  });

  it('sorts damage tier in both directions, maps legacy ids and handles unknown ids', () => {
    const descTiers = sortSpells(sample(), 'damage-desc').map((s) => spellFacts(s).damageTier);
    expect(descTiers).toEqual([...descTiers].sort((a, b) => b - a));
    const ascSpells = sortSpells(sample(), 'damage-asc');
    const ascTiers = ascSpells.map((s) => spellFacts(s).damageTier);
    expect(ascTiers).toEqual([...ascTiers].sort((a, b) => a - b));
    expect(ascTiers[0]).toBe(0); // non-damage spells lead ascending
    // Legacy ids map to the matching current id; unknown ids fall back to name asc.
    expect(sortSpells(sample(), 'name' as SpellSortId).map((s) => s.name))
      .toEqual(sortSpells(sample(), 'name-asc').map((s) => s.name));
    expect(sortSpells(sample(), 'damage' as SpellSortId).map((s) => s.id))
      .toEqual(sortSpells(sample(), 'damage-desc').map((s) => s.id));
    expect(sortSpells(sample(), 'totally-unknown' as SpellSortId).map((s) => s.name))
      .toEqual(sortSpells(sample(), 'name-asc').map((s) => s.name));
  });

  it('compares recommended order and exact-over-approx score ties', () => {
    const fireball = spellFacts(byName('Fireball')); // exact
    const divine = spellFacts(byName('Divine Aegis')); // approx
    expect(compareSpellFacts(fireball, divine, 'recommended', { recommendedScores: { [fireball.id]: 5, [divine.id]: 5 } }))
      .toBeLessThan(0);
    expect(compareSpellFacts(divine, fireball, 'recommended', { recommendedOrder: [divine.id, fireball.id] }))
      .toBeLessThan(0);
    const ctx = { recommendedScores: { [fireball.id]: 5, [divine.id]: 5 } };
    const ids = sortSpells([byName('Divine Aegis'), byName('Fireball')], 'recommended', ctx).map((s) => s.name);
    expect(ids).toEqual(['Fireball', 'Divine Aegis']);
  });
});

describe('spell recommendation helpers', () => {
  it('excludes unmodeled spells, allows approx with badge, and lets exact win ties', () => {
    const fireball = byName('Fireball'); // exact
    const divine = byName('Divine Aegis'); // approx
    const lycanthropy = byName('Lycanthropy'); // has unmodeled clause
    const ranked = rankSpellRecommendations([
      { spell: lycanthropy, score: 999, reason: 'should be excluded' },
      { spell: divine, score: 10, reason: 'approx pick' },
      { spell: fireball, score: 10, reason: 'exact pick' },
    ]);
    expect(ranked.map((r) => r.spell.name)).toEqual(['Fireball', 'Divine Aegis']);
    expect(ranked[0].exact).toBe(true);
    expect(ranked[1].approx).toBe(true);
    expect(ranked[1].reason).toBe('approx pick');
    expect(ranked.every((r) => !spellFacts(r.spell).coverage.hasUnmodeled)).toBe(true);

    const limited = rankSpellRecommendations([
      { spell: fireball, score: 1 },
      { spell: divine, score: 2 },
    ], { limit: 1 });
    expect(limited).toHaveLength(1);
    expect(limited[0].spell.name).toBe('Divine Aegis');

    const withUnmodeled = rankSpellRecommendations(
      [{ spell: lycanthropy, score: 1 }],
      { includeUnmodeled: true },
    );
    expect(withUnmodeled).toHaveLength(1);
    expect(withUnmodeled[0].spell.name).toBe('Lycanthropy');
  });

  it('produces compact coverage and role badges', () => {
    expect(spellCoverageBadge(spellFacts(byName('Fireball')))).toMatchObject({ label: 'Exact', tone: 'success' });
    expect(spellCoverageBadge(spellFacts(byName('Divine Aegis')))).toMatchObject({ label: 'Approx', tone: 'warning' });
    expect(spellCoverageBadge(spellFacts(byName('Lycanthropy')))).toMatchObject({ label: 'Unmodeled', tone: 'danger' });
    const roles = spellRoleBadges(spellFacts(byName('Fireball')));
    expect(roles.map((r) => r.label)).toEqual(expect.arrayContaining(['Damage', 'Debuff']));
  });
});

// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { AppData, Spell } from '../../lib/types';
import { PICKER_RECOMMENDED, pickerItemMatches } from '../../lib/pickerUtils';
import { buildSpellPickerConfig, spellPickerItem } from './spellPicker';
import { spellFacts } from '../../lib/sim/effectTaxonomy';

function readShard<T>(name: string): T {
  const url = new URL(`../../../public/data/${name}.json`, import.meta.url);
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T;
}

let spells: Spell[];
let spellById: Map<string, Spell>;
const idOf = (name: string) => {
  const spell = spells.find((s) => s.name === name);
  if (!spell) throw new Error(`Missing spell ${name}`);
  return spell.id;
};

beforeAll(() => {
  spells = readShard<AppData['spells']>('spells');
  spellById = new Map(spells.map((s) => [s.id, s]));
});

describe('spellPickerItem', () => {
  it('maps taxonomy badges, metadata and search text', () => {
    const fireball = spells.find((s) => s.name === 'Fireball')!;
    const row = spellPickerItem(fireball);
    expect(row.id).toBe(fireball.id);
    expect(row.group).toBe(fireball.klass);
    expect(row.subtitle).toContain('charges');
    expect(row.searchText).toContain('damage');
    expect(row.searchText).toContain('debuff');
    expect(row.badges?.some((b) => b.label === 'Damage')).toBe(true);
    expect(row.badges?.some((b) => b.label === 'Exact')).toBe(false);
    const barrier = spellPickerItem(spells.find((s) => s.name === 'Divine Aegis')!);
    expect(barrier.badges?.some((b) => b.label === 'Approx')).toBe(true);
    expect(barrier.badges?.some((b) => b.label === 'Barrier')).toBe(true);
  });

  it('exposes full spell text, cost metadata and unified trait-style search', () => {
    const acidBreath = spells.find((s) => s.name === 'Acid Breath')!;
    const row = spellPickerItem(acidBreath);
    expect(row.description).toBe(acidBreath.text);
    expect(row.descriptionText).toBe(acidBreath.text);
    expect(row.costLabel).toBe(`${acidBreath.charges} charges`);
    expect(pickerItemMatches(row, 'burning')).toBe(true);
    expect(pickerItemMatches(row, 'acid burning')).toBe(true);
    expect(pickerItemMatches(row, 'burning zzzznotpresent')).toBe(false);
    // Spell name and class still match as primary/meta terms.
    expect(pickerItemMatches(row, 'acid breath')).toBe(true);
    expect(pickerItemMatches(row, 'chaos')).toBe(true);
    const cleansing = spells.find((s) => s.name === 'Saving Grace')!;
    expect(pickerItemMatches(spellPickerItem(cleansing), 'burning')).toBe(false);
  });
});

describe('buildSpellPickerConfig', () => {
  it('builds multi-select quick chips, facets, sort options and defaults to A-Z', () => {
    const cfg = buildSpellPickerConfig({
      kind: 'gem',
      spells,
      spellById,
      effectiveClass: 'Chaos',
      duplicateBySpell: { [idOf('Fireball')]: [0], [idOf('Blastwave')]: [1] },
      currentGemIndex: 0,
      recentKey: 'test:gem',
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
    expect(other.options.map((o) => o.label)).toEqual([
      'New in 2.0', 'Low charges (≤5)', 'Auto-cast only', 'Ultimate',
    ]);
    expect(cfg.sortOptions.map((o) => o.id)).toEqual([
      'recommended', 'name-asc', 'name-desc', 'damage-desc', 'damage-asc',
      'charges-desc', 'charges-asc', 'new-desc', 'new-asc',
    ]);
    // Both directions are present and carry explicit direction labels.
    expect(cfg.sortOptions.find((o) => o.id === 'damage-asc')!.label).toMatch(/low → high/);

    const byId = cfg.byId;
    const matching = cfg.quickFilters.find((f) => f.id === 'class-match')!;
    expect(matching.match(byId.get(idOf('Fireball'))!)).toBe(true);
    expect(matching.match(byId.get(idOf('Healing'))!)).toBe(false);
    const notInOther = cfg.quickFilters.find((f) => f.id === 'not-in-other-gems')!;
    expect(notInOther.match(byId.get(idOf('Fireball'))!)).toBe(true); // only in current gem 0
    expect(notInOther.match(byId.get(idOf('Blastwave'))!)).toBe(false); // also in gem 1
    const damage = cfg.quickFilters.find((f) => f.id === 'damage')!;
    expect(damage.match(byId.get(idOf('Fireball'))!)).toBe(true);
    expect(damage.match(byId.get(idOf('Healing'))!)).toBe(false);
    const allEnemies = cfg.quickFilters.find((f) => f.id === 'all-enemies')!;
    expect(allEnemies.match(byId.get(idOf('Blastwave'))!)).toBe(true);
    expect(allEnemies.match(byId.get(idOf('Fireball'))!)).toBe(false);
    const support = cfg.quickFilters.find((f) => f.id === 'heal-support')!;
    expect(support.match(byId.get(idOf('Healing'))!)).toBe(true);
    const exact = cfg.quickFilters.find((f) => f.id === 'exact')!;
    expect(exact.match(byId.get(idOf('Fireball'))!)).toBe(true);
    expect(exact.match(byId.get(idOf('Divine Aegis'))!)).toBe(false);

    // Facet matchers
    const coverageExact = cfg.facets.find((g) => g.id === 'coverage')!.options.find((o) => o.id === 'exact')!;
    expect(coverageExact.match(byId.get(idOf('Fireball'))!)).toBe(true);
    const roleClean = role.options.find((o) => o.id === 'cleanse')!;
    expect(roleClean.match(byId.get(idOf('Saving Grace'))!)).toBe(true);
    const lowCharges = other.options.find((o) => o.id === 'low-charges')!;
    expect(lowCharges.match(byId.get(idOf('Holy Armor'))!)).toBe(true);

    // Sort comparator: damage high -> low.
    const damageSort = cfg.sortOptions.find((o) => o.id === 'damage-desc')!;
    const fireballRow = byId.get(idOf('Fireball'))!;
    const blastwaveRow = byId.get(idOf('Blastwave'))!;
    expect(damageSort.compare!(blastwaveRow, fireballRow)).toBeLessThan(0); // Blastwave massive > Fireball moderate
  });

  it('matches class swap-aware effective class', () => {
    const life = buildSpellPickerConfig({
      kind: 'gem',
      spells,
      spellById,
      effectiveClass: 'Life',
    });
    const lifeMatch = life.quickFilters.find((f) => f.id === 'class-match')!;
    expect(lifeMatch.match(life.byId.get(idOf('Fireball'))!)).toBe(false);
    expect(lifeMatch.match(life.byId.get(idOf('Healing'))!)).toBe(true);

    // Class Swap replaces every spell's effective class for the match check.
    const swapped = buildSpellPickerConfig({
      kind: 'gem',
      spells,
      spellById,
      effectiveClass: 'Chaos',
      swappedClass: 'Chaos',
    });
    const truthy = swapped.quickFilters.find((f) => f.id === 'class-match')!;
    expect(truthy.label).toBe('Matching class');
    expect(truthy.match(swapped.byId.get(idOf('Fireball'))!)).toBe(true);
    expect(truthy.match(swapped.byId.get(idOf('Healing'))!)).toBe(true);

    const offSwap = buildSpellPickerConfig({
      kind: 'gem',
      spells,
      spellById,
      effectiveClass: 'Life',
      swappedClass: 'Chaos',
    });
    const offMatch = offSwap.quickFilters.find((f) => f.id === 'class-match')!;
    expect(offMatch.match(offSwap.byId.get(idOf('Fireball'))!)).toBe(false);
    expect(offMatch.match(offSwap.byId.get(idOf('Healing'))!)).toBe(false);
  });

  it('supports artifact and nether quick chips', () => {
    const artifact = buildSpellPickerConfig({
      kind: 'artifact',
      spells,
      spellById,
      gemSpellUsage: { [idOf('Fireball')]: [0] },
    });
    const notInGems = artifact.quickFilters.find((f) => f.id === 'not-in-other-gems')!;
    expect(notInGems.label).toBe('Not in Spell Gems');
    expect(notInGems.match(artifact.byId.get(idOf('Fireball'))!)).toBe(false);
    expect(notInGems.match(artifact.byId.get(idOf('Healing'))!)).toBe(true);

    const nether = buildSpellPickerConfig({
      kind: 'nether',
      spells,
      spellById,
      usedSpellIds: [idOf('Fireball')],
      currentSpellId: idOf('Fireball'),
    });
    const notUsed = nether.quickFilters.find((f) => f.id === 'not-in-other-gems')!;
    expect(notUsed.label).toBe('Not in other Nether slots');
    expect(notUsed.match(nether.byId.get(idOf('Fireball'))!)).toBe(true); // current kept
    expect(notUsed.match(nether.byId.get(idOf('Blastwave'))!)).toBe(true);
    expect(notUsed.match(nether.byId.get(idOf('Fireball'))!)).toBe(true);
    expect(notUsed.match(nether.byId.get(idOf('Fireball'))!)).toBe(true);
    expect(nether.quickFilters.some((f) => f.id === PICKER_RECOMMENDED)).toBe(false);
  });

  it('only adds Recommended UI + pinned config when recommendations are supplied', () => {
    const without = buildSpellPickerConfig({ kind: 'gem', spells, spellById });
    expect(without.recommended).toBeUndefined();
    expect(without.quickFilters.some((f) => f.id === PICKER_RECOMMENDED)).toBe(false);

    const cfg = buildSpellPickerConfig({
      kind: 'gem',
      spells,
      spellById,
      effectiveClass: 'All' as unknown as string,
      recommendations: {
        orderedIds: [idOf('Fireball'), idOf('Divine Aegis')],
        reasons: { [idOf('Fireball')]: 'Clean damage pick' },
        heuristic: true,
      },
    });
    expect(cfg.recommended).toBeDefined();
    expect(cfg.recommended!.title).toBe('Recommended for this slot');
    expect(cfg.recommended!.heuristic).toBe(true);
    expect(cfg.recommended!.items.map((it) => it.id)).toEqual([idOf('Fireball'), idOf('Divine Aegis')]);
    expect(cfg.recommended!.reasons![idOf('Fireball')]).toBe('Clean damage pick');
    expect(cfg.recommended!.reasons![idOf('Divine Aegis')]).toMatch(/Approx coverage/);
    const recChip = cfg.quickFilters.find((f) => f.id === PICKER_RECOMMENDED)!;
    expect(recChip).toBeTruthy();
    expect(recChip.label).toContain('Recommended');
    expect(recChip.match(cfg.byId.get(idOf('Fireball'))!)).toBe(true);
    expect(recChip.match(cfg.byId.get(idOf('Blastwave'))!)).toBe(false);
    expect(cfg.byId.get(idOf('Fireball'))!.recommended).toBe(true);
    expect(cfg.byId.get(idOf('Fireball'))!.why).toBe('Clean damage pick');
  });

  it('excludes unmodeled spells from recommendations via scores', () => {
    const unmodeledId = idOf('Lycanthropy');
    const cfg = buildSpellPickerConfig({
      kind: 'gem',
      spells,
      spellById,
      recommendations: {
        scores: { [unmodeledId]: 100, [idOf('Fireball')]: 5, [idOf('Divine Aegis')]: 5 },
      },
    });
    expect(cfg.recommended).toBeDefined();
    const ids = cfg.recommended!.items.map((it) => it.id);
    expect(ids).not.toContain(unmodeledId);
    // Exact wins the score tie against approx.
    expect(ids.indexOf(idOf('Fireball'))).toBeLessThan(ids.indexOf(idOf('Divine Aegis')));
  });
});

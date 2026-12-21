// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  addPerkRank, clearPerkOrder, movePerkOrder, movePerkOrderAt, normalizePerkOrder, orderedSpecPerks,
  prunePerkOrderForSpec, removePerkRank, selectedPerksInOrder, setPerkRankWithOrder,
} from './perkOrder';
import { createEmptyBuild, specPerks } from './build';
import type { AppData, Build } from './types';

function readShard<T>(name: string): T {
  const url = new URL(`../../public/data/${name}.json`, import.meta.url);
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

const APOTHEOSIS = 'perk:cleric:apotheosis';
const CONSECRATED = 'perk:cleric:consecrated-ground';
const GREATER_HEALING = 'perk:cleric:greater-healing';
const GUARDIAN_ANGEL = 'perk:cleric:guardian-angel';
const HOLY_BURST = 'perk:cleric:holy-burst'; // ascension
const INNER_LIGHT = 'perk:cleric:inner-light';
const RADIANCE = 'perk:cleric:radiance';
const REVELATION = 'perk:cleric:revelation';
const BLAZING_SOUL = 'perk:hell-knight:blazing-soul';

function clericBuild(): Build {
  const b = createEmptyBuild(data.meta.snapshot, 'Order test');
  b.specializationId = 'spec:cleric';
  return b;
}

function specOrderOf(build: Build): string[] {
  return specPerks(build, data).map((p) => p.id);
}

describe('normalizePerkOrder', () => {
  it('drops duplicates, unknown, non-active-spec and zero-rank ids while appending ranked active perks in data order', () => {
    const b = clericBuild();
    b.perkRanks = {
      [GREATER_HEALING]: 5,
      [INNER_LIGHT]: 3,
      [RADIANCE]: 2,
      [GUARDIAN_ANGEL]: 1,
      [REVELATION]: 0,
      [BLAZING_SOUL]: 1,
      'perk:nope': 4,
    };
    b.perkOrder = [
      INNER_LIGHT,
      BLAZING_SOUL,
      INNER_LIGHT,
      REVELATION,
      GREATER_HEALING,
      'perk:cleric:not-real',
      42 as unknown as string,
    ];
    const dataOrder = specOrderOf(b);
    const missingOrdered = dataOrder.filter((id) => id === RADIANCE || id === GUARDIAN_ANGEL);
    expect(missingOrdered).toHaveLength(2);
    const expected = [INNER_LIGHT, GREATER_HEALING, ...missingOrdered];

    const normalized = normalizePerkOrder(b, data);
    expect(normalized).toEqual(expected);
    expect(normalized).toEqual(normalizePerkOrder({ ...b, perkOrder: normalized }, data));
    // Input untouched.
    expect(b.perkOrder).toEqual([INNER_LIGHT, BLAZING_SOUL, INNER_LIGHT, REVELATION, GREATER_HEALING, 'perk:cleric:not-real', 42]);
  });

  it('returns [] without a valid specialization or ranked perks', () => {
    const noSpec = createEmptyBuild(data.meta.snapshot);
    noSpec.perkOrder = [GREATER_HEALING];
    expect(normalizePerkOrder(noSpec, data)).toEqual([]);

    const badSpec = clericBuild();
    badSpec.specializationId = 'spec:nope';
    badSpec.perkRanks = { [GREATER_HEALING]: 2 };
    badSpec.perkOrder = [GREATER_HEALING];
    expect(normalizePerkOrder(badSpec, data)).toEqual([]);

    const unranked = clericBuild();
    unranked.perkOrder = [GREATER_HEALING, INNER_LIGHT];
    expect(normalizePerkOrder(unranked, data)).toEqual([]);
  });

  it('treats fractional ranks by the same rounded rank rule as activePerkPoints', () => {
    const b = clericBuild();
    b.perkRanks = { [GREATER_HEALING]: 0.4, [INNER_LIGHT]: 2.6 };
    expect(normalizePerkOrder({ ...b, perkOrder: [GREATER_HEALING, INNER_LIGHT] }, data)).toEqual([INNER_LIGHT]);
  });
});

describe('orderedSpecPerks and selectedPerksInOrder', () => {
  it('orders ranked perks first in pick order, then unranked perks in data order', () => {
    const b = clericBuild();
    b.perkRanks = { [INNER_LIGHT]: 3, [APOTHEOSIS]: 2, [RADIANCE]: 1 };
    b.perkOrder = [RADIANCE, INNER_LIGHT, APOTHEOSIS];

    const ordered = orderedSpecPerks(b, data);
    expect(ordered.slice(0, 3).map((p) => p.id)).toEqual([RADIANCE, INNER_LIGHT, APOTHEOSIS]);
    const remainingExpected = specOrderOf(b).filter((id) => ![RADIANCE, INNER_LIGHT, APOTHEOSIS].includes(id));
    expect(ordered.slice(3).map((p) => p.id)).toEqual(remainingExpected);
    expect(ordered).toHaveLength(specOrderOf(b).length);
    expect(orderedSpecPerks(createEmptyBuild(data.meta.snapshot), data)).toEqual([]);
  });

  it('selectedPerksInOrder reports perk, rank, cost and zero-based orderIndex', () => {
    const b = clericBuild();
    b.perkRanks = { [INNER_LIGHT]: 3, [GREATER_HEALING]: 5, [BLAZING_SOUL]: 1, [REVELATION]: 0 };
    b.perkOrder = [GREATER_HEALING, INNER_LIGHT];

    const selected = selectedPerksInOrder(b, data);
    expect(selected).toHaveLength(2);
    expect(selected[0]).toMatchObject({
      perk: expect.objectContaining({ id: GREATER_HEALING, costPerRank: 4 }),
      rank: 5,
      cost: 20,
      orderIndex: 0,
    });
    expect(selected[1]).toMatchObject({
      perk: expect.objectContaining({ id: INNER_LIGHT, costPerRank: 3 }),
      rank: 3,
      cost: 9,
      orderIndex: 1,
    });
    expect(selectedPerksInOrder(createEmptyBuild(data.meta.snapshot), data)).toEqual([]);
  });
});

describe('rank and order maintenance helpers', () => {
  it('appends newly ranked perks in pick order and preserves existing order', () => {
    let b = clericBuild();
    b = setPerkRankWithOrder(b, data, INNER_LIGHT, 2);
    b = setPerkRankWithOrder(b, data, INNER_LIGHT, 4);
    b = setPerkRankWithOrder(b, data, GREATER_HEALING, 3);
    b = setPerkRankWithOrder(b, data, RADIANCE, 1);
    expect(b.perkRanks).toEqual({ [INNER_LIGHT]: 4, [GREATER_HEALING]: 3, [RADIANCE]: 1 });
    expect(b.perkOrder).toEqual([INNER_LIGHT, GREATER_HEALING, RADIANCE]);

    // Idempotent for the same rank/order.
    expect(setPerkRankWithOrder(b, data, INNER_LIGHT, 4)).toBe(b);
  });

  it('clamps ranks and ignores unknown or non-active-spec perks without mutating', () => {
    const b = clericBuild();
    const maxed = setPerkRankWithOrder(b, data, GREATER_HEALING, 999);
    expect(maxed.perkRanks[GREATER_HEALING]).toBe(25);
    const neg = setPerkRankWithOrder(maxed, data, GREATER_HEALING, -10);
    expect(neg.perkRanks[GREATER_HEALING]).toBeUndefined();
    expect(neg.perkOrder).toEqual([]);

    expect(setPerkRankWithOrder(b, data, BLAZING_SOUL, 1)).toBe(b);
    expect(setPerkRankWithOrder(b, data, 'perk:nope', 1)).toBe(b);
    expect(setPerkRankWithOrder(b, data, GREATER_HEALING, Number.NaN)).toBe(b);
    expect(b.perkRanks).toEqual({});
  });

  it('addPerkRank and removePerkRank maintain ranks and order entries', () => {
    let b = clericBuild();
    b = addPerkRank(b, data, GREATER_HEALING, 2);
    expect(b.perkRanks[GREATER_HEALING]).toBe(2);
    expect(b.perkOrder).toEqual([GREATER_HEALING]);

    b = addPerkRank(b, data, GREATER_HEALING, -1);
    expect(b.perkRanks[GREATER_HEALING]).toBe(1);
    expect(addPerkRank(b, data, GREATER_HEALING, 0)).toBe(b);

    b = addPerkRank(b, data, RADIANCE, 1);
    expect(b.perkOrder).toEqual([GREATER_HEALING, RADIANCE]);
    b = removePerkRank(b, data, GREATER_HEALING);
    expect(b.perkRanks[GREATER_HEALING]).toBeUndefined();
    expect(b.perkOrder).toEqual([RADIANCE]);
    expect(removePerkRank(b, data, GREATER_HEALING)).toBe(b);
    expect(removePerkRank(b, data, BLAZING_SOUL)).toBe(b);

    const over = clericBuild();
    over.perkRanks[GREATER_HEALING] = 30;
    expect(addPerkRank(over, data, GREATER_HEALING, 1)).toBe(over);
  });

  it('movePerkOrder moves selected perks up/down and no-ops at edges or for unselected ids', () => {
    let b = clericBuild();
    b.perkRanks = { [INNER_LIGHT]: 1, [GREATER_HEALING]: 1, [RADIANCE]: 1 };
    b.perkOrder = [INNER_LIGHT, GREATER_HEALING, RADIANCE];

    b = movePerkOrder(b, data, GREATER_HEALING, 'up');
    expect(b.perkOrder).toEqual([GREATER_HEALING, INNER_LIGHT, RADIANCE]);
    b = movePerkOrder(b, data, GREATER_HEALING, 'up');
    expect(b.perkOrder).toEqual([GREATER_HEALING, INNER_LIGHT, RADIANCE]); // stays at edge
    b = movePerkOrder(b, data, GREATER_HEALING, 'down');
    expect(b.perkOrder).toEqual([INNER_LIGHT, GREATER_HEALING, RADIANCE]);
    b = movePerkOrder(b, data, RADIANCE, 'down');
    expect(b.perkOrder).toEqual([INNER_LIGHT, GREATER_HEALING, RADIANCE]);

    const same = movePerkOrder(b, data, 'perk:nope', 'up');
    expect(same).toBe(b);
    expect(movePerkOrder(b, data, GREATER_HEALING, 'up')).not.toBe(b);
  });

  it('movePerkOrderAt works by normalized index and ignores invalid indices', () => {
    const b = clericBuild();
    b.perkRanks = { [INNER_LIGHT]: 1, [GREATER_HEALING]: 1, [RADIANCE]: 1 };
    b.perkOrder = [INNER_LIGHT, GREATER_HEALING, RADIANCE];
    expect(movePerkOrderAt(b, data, 2, 'up').perkOrder).toEqual([INNER_LIGHT, RADIANCE, GREATER_HEALING]);
    expect(movePerkOrderAt(b, data, 0, 'down').perkOrder).toEqual([GREATER_HEALING, INNER_LIGHT, RADIANCE]);
    expect(movePerkOrderAt(b, data, 0, 'up')).toBe(b);
    expect(movePerkOrderAt(b, data, 2, 'down')).toBe(b);
    expect(movePerkOrderAt(b, data, -1, 'up')).toBe(b);
    expect(movePerkOrderAt(b, data, 1.5, 'up')).toBe(b);
  });

  it('clearPerkOrder removes the advisory field and is idempotent', () => {
    const b = clericBuild();
    b.perkRanks = { [GREATER_HEALING]: 1 };
    b.perkOrder = [GREATER_HEALING];
    const cleared = clearPerkOrder(b);
    expect(cleared).not.toBe(b);
    expect('perkOrder' in cleared).toBe(false);
    expect(cleared.perkRanks).toEqual({ [GREATER_HEALING]: 1 });
    expect(clearPerkOrder(cleared)).toBe(cleared);
    const empty = clericBuild();
    expect(clearPerkOrder(empty)).toBe(empty);
  });
});

describe('spec switch and prunePerkOrderForSpec', () => {
  it('drops old-spec ids and appends ranked new-spec perks in data order', () => {
    const b = clericBuild();
    b.perkRanks = { [GREATER_HEALING]: 5, [INNER_LIGHT]: 2 };
    b.perkOrder = [INNER_LIGHT, GREATER_HEALING];
    // Add a second Hell Knight perk to verify data-order append.
    const hkPerks = data.perks.filter((p) => p.specId === 'spec:hell-knight').map((p) => p.id);
    expect(hkPerks).toContain(BLAZING_SOUL);
    const anotherHk = hkPerks.find((id) => id !== BLAZING_SOUL)!;
    b.specializationId = 'spec:hell-knight';
    b.perkRanks = {
      ...b.perkRanks,
      [BLAZING_SOUL]: 1,
      [anotherHk]: 1,
    };

    const pruned = prunePerkOrderForSpec(b, data);
    const expectedNew = specOrderOf(b).filter((id) => id === BLAZING_SOUL || id === anotherHk);
    expect(pruned.perkOrder).toEqual(expectedNew);
    expect(pruned.perkOrder).not.toContain(GREATER_HEALING);
    expect(prunePerkOrderForSpec(pruned, data)).toBe(pruned);
    expect(pruned.perkRanks[GREATER_HEALING]).toBe(5); // inactive spec ranks preserved verbatim
  });

  it('leaves an absent order absent when nothing is ranked and turns an existing stale order into []', () => {
    const empty = clericBuild();
    expect(prunePerkOrderForSpec(empty, data)).toBe(empty);

    const stale = clericBuild();
    stale.perkOrder = [GREATER_HEALING];
    const pruned = prunePerkOrderForSpec(stale, data);
    expect(pruned.perkOrder).toEqual([]);

    const noSpec = createEmptyBuild(data.meta.snapshot);
    noSpec.perkOrder = [GREATER_HEALING];
    expect(prunePerkOrderForSpec(noSpec, data).perkOrder).toEqual([]);
  });
});

// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  MAX_NETHER_EXTRA_GEM_SLOTS, maxArtifactTier, maxCardTargets, maxGemTiers, maxGuildTargets, maxNetherExtraGemSlots,
  maxNonAscensionPerks, maxRelicRanks, maximizeOptions, netherRarityEstimate, setNetherEstimateRarity, trimAnointments,
} from './maximize';
import {
  MAX_GUILD_RANK, activePerkPoints, anointmentCap, artifactCost, createEmptyBuild, createEmptySlot, makeEmptyGem,
  relicCostTotal, specPerks,
} from './build';
import { buildIndexes } from './data';
import type { AppData, Build, GemPlan, PartySlot } from './types';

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
const index = buildIndexes(data);

const SPELL_GEM_SLOTS_MOD = data.artifactMods.find((m) => m.key === 'SPELLGEMSLOTS')!.id;
const HEALTH_MOD = data.artifactMods.find((m) => m.key === 'HEALTH')!.id;
const HEALING = data.spells.find((s) => s.name === 'Healing')!.id;
const MINOR_HEALING = data.spells.find((s) => s.name === 'Minor Healing')!.id;
const CHAOS_BOLT = data.spells.find((s) => s.name === 'Chaos Bolt')!.id;
const ARBITER = data.relics.find((r) => r.name === 'Arbiter')!.id;
const AMALGAM = data.relics.find((r) => r.name === 'Amalgam')!.id;
const ELIGIBLE_ANOINTMENTS = data.perks.filter((p) => p.anointmentEligible).map((p) => p.id);

function baseBuild(): Build {
  const b = createEmptyBuild(data.meta.snapshot, 'Maximize test');
  b.specializationId = 'spec:cleric';
  b.party[0].creatureId = 'creature:aegis-angel';
  return b;
}

function gem(overrides: Partial<GemPlan> = {}): GemPlan {
  return { ...makeEmptyGem(), ...overrides };
}

// ---------------------------------------------------------------------------
// Perks
// ---------------------------------------------------------------------------
describe('maxNonAscensionPerks', () => {
  it('maxes current-spec non-Ascension perks, preserves order, appends new picks in data order, and reports points', () => {
    const b = baseBuild();
    b.perkRanks = {
      'perk:cleric:inner-light': 2,
      'perk:cleric:greater-healing': 25, // already maxed
      'perk:hell-knight:blazing-soul': 2, // other spec preserved untouched
      'perk:cleric:consecrated-ground': -3, // invalid negative raised to max
    };
    b.perkOrder = ['perk:cleric:inner-light', 'perk:cleric:greater-healing', 'perk:hell-knight:blazing-soul'];
    const before = structuredClone(b);

    const res = maxNonAscensionPerks(b, data);
    expect(res.changed).toBe(true);
    expect(b).toEqual(before); // pure

    const spec = specPerks(b, data);
    const nonAsc = spec.filter((p) => !p.ascension);
    const asc = spec.filter((p) => p.ascension);
    expect(asc.length).toBeGreaterThan(0);
    for (const p of nonAsc) expect(res.build.perkRanks[p.id], p.id).toBe(p.ranks);
    for (const p of asc) {
      expect(p.id in res.build.perkRanks).toBe(false);
      expect(res.details.skippedAscension).toContain(p.id);
    }
    expect(res.build.perkRanks['perk:hell-knight:blazing-soul']).toBe(2);
    expect(res.build.perkOrder!.slice(0, 2)).toEqual(['perk:cleric:inner-light', 'perk:cleric:greater-healing']);

    const alreadyPresent = new Set(b.perkOrder!);
    const expectedChanged = nonAsc
      .filter((p) => p.id !== 'perk:cleric:greater-healing')
      .map((p) => p.id);
    const newlyRankedExpected = expectedChanged.filter((id) => !alreadyPresent.has(id));
    expect(res.build.perkOrder!.slice(2)).toEqual(newlyRankedExpected);
    expect(res.details.changedPerks).toEqual(expectedChanged);

    const expectedAdded = nonAsc.reduce((sum, p) => {
      if (p.id === 'perk:cleric:greater-healing') return sum;
      const current = Math.max(0, Math.min(p.ranks, Math.round(b.perkRanks[p.id] ?? 0) || 0));
      return sum + (p.ranks - current) * p.costPerRank;
    }, 0);
    expect(res.details.addedPoints).toBe(expectedAdded);
    expect(res.details.totalPoints).toBe(activePerkPoints(res.build, data).spent);
    expect(res.details.addedPoints).toBeGreaterThan(0);

    // Idempotent: a second call is a same-reference no-op.
    const again = maxNonAscensionPerks(res.build, data);
    expect(again.changed).toBe(false);
    expect(again.build).toBe(res.build);
    expect(again.details.addedPoints).toBe(0);
    expect(again.details.totalPoints).toBe(res.details.totalPoints);
  });

  it('includes the Ascension perk only when requested, with its cost', () => {
    const b = baseBuild();
    b.perkOrder = ['perk:cleric:inner-light'];
    b.perkRanks = { 'perk:cleric:inner-light': 1 };
    const defaultRes = maxNonAscensionPerks(b, data);
    const asc = specPerks(b, data).find((p) => p.ascension)!;
    expect(asc.id in defaultRes.build.perkRanks).toBe(false);
    expect(defaultRes.details.skippedAscension).toEqual([asc.id]);

    const withAsc = maxNonAscensionPerks(b, data, { includeAscension: true });
    expect(withAsc.build.perkRanks[asc.id]).toBe(asc.ranks);
    expect(withAsc.details.skippedAscension).toEqual([]);
    expect(withAsc.build.perkOrder![0]).toBe('perk:cleric:inner-light');

    // Starting from the default result, including Ascension only adds the Ascension perk.
    const onlyAsc = maxNonAscensionPerks(defaultRes.build, data, { includeAscension: true });
    expect(onlyAsc.changed).toBe(true);
    expect(onlyAsc.details.changedPerks).toEqual([asc.id]);
    expect(onlyAsc.details.addedPoints).toBe(asc.ranks * asc.costPerRank);
    expect(maxNonAscensionPerks(onlyAsc.build, data, { includeAscension: true }).changed).toBe(false);
  });

  it('never lowers an over-cap rank and handles negative/fractional ranks via active perk rules', () => {
    const b = baseBuild();
    const target = 'perk:cleric:radiance';
    const perk = index.perkById.get(target)!;
    b.perkRanks[target] = perk.ranks + 5;
    const res = maxNonAscensionPerks(b, data);
    expect(res.build.perkRanks[target]).toBe(perk.ranks + 5);

    const frac = baseBuild();
    frac.perkRanks = { 'perk:cleric:greater-healing': 2.6 };
    const fracRes = maxNonAscensionPerks(frac, data);
    const gh = index.perkById.get('perk:cleric:greater-healing')!;
    expect(fracRes.build.perkRanks[gh.id]).toBe(gh.ranks);
    const expected = (gh.ranks - 3) * gh.costPerRank;
    expect(fracRes.details.changedPerks.includes(gh.id)).toBe(true);
    expect(fracRes.details.addedPoints).toBeGreaterThanOrEqual(expected);
  });

  it('skips positional perks disabled by Animatus placement and keeps existing ranks', () => {
    const b = createEmptyBuild(data.meta.snapshot, 'Positional maximize');
    b.specializationId = 'spec:animator';
    b.party[0].creatureId = 'creature:aegis-angel';
    b.party[2].creatureId = 'creature:animatus';
    const molecular = 'perk:animator:molecular-betrayal';
    b.perkRanks[molecular] = 3;
    const res = maxNonAscensionPerks(b, data);
    expect(res.changed).toBe(true);
    expect(res.details.skippedInertPerks).toContain(molecular);
    expect(res.details.changedPerks).not.toContain(molecular);
    expect(res.build.perkRanks[molecular]).toBe(3); // already-ranked inert perk preserved, never raised
    expect(res.build.perkRanks['perk:animator:gray-matter']).toBe(5);

    // Moving Animatus out of the targeted slot re-enables maximizing Molecular Betrayal.
    const moved = structuredClone(b);
    moved.party[2].creatureId = 'creature:aegis-angel';
    moved.party[0].creatureId = 'creature:animatus';
    const movedRes = maxNonAscensionPerks(moved, data);
    expect(movedRes.details.skippedInertPerks).not.toContain(molecular);
    expect(movedRes.details.changedPerks).toContain(molecular);
    expect(movedRes.build.perkRanks[molecular]).toBe(50);

    // Even with rank 0, a disabled positional perk is never bought by maximize.
    const unranked = structuredClone(b);
    unranked.perkRanks[molecular] = 0;
    const unrankedRes = maxNonAscensionPerks(unranked, data);
    expect(unrankedRes.details.skippedInertPerks).toContain(molecular);
    expect(unrankedRes.build.perkRanks[molecular] ?? 0).toBe(0);
  });

  it('no-ops without a valid specialization or when already maxed', () => {
    for (const spec of [null, 'spec:nope']) {
      const b = baseBuild();
      b.specializationId = spec;
      b.perkRanks = { 'perk:cleric:greater-healing': 1 };
      const res = maxNonAscensionPerks(b, data);
      expect(res.changed).toBe(false);
      expect(res.build).toBe(b);
      expect(res.details.changedPerks).toEqual([]);
      expect(res.details.addedPoints).toBe(0);
    }
    const rich = maxNonAscensionPerks(baseBuild(), data).build;
    expect(maxNonAscensionPerks(rich, data).build).toBe(rich);
  });
});

// ---------------------------------------------------------------------------
// Relics
// ---------------------------------------------------------------------------
describe('maxRelicRanks', () => {
  it('maxes every valid relic plan to 100, skips missing/unknown relics, and computes added/total Piety', () => {
    const b = baseBuild();
    b.relics = [
      { id: 'r_a', relicId: ARBITER, bearer: 0, rank: 10 },
      { id: 'r_b', relicId: AMALGAM, bearer: 1, rank: 1 },
      { id: 'r_none', relicId: null, bearer: null, rank: 0 },
      { id: 'r_bad', relicId: 'relic:nope', bearer: 2, rank: 5 },
    ];
    const before = structuredClone(b);
    const res = maxRelicRanks(b, data);
    expect(res.changed).toBe(true);
    expect(b).toEqual(before);
    expect(res.build.relics.map((r) => r.rank)).toEqual([100, 100, 0, 5]);
    expect(res.build.relics.map((r) => r.id)).toEqual(['r_a', 'r_b', 'r_none', 'r_bad']);
    expect(res.build.relics[0]).toMatchObject({ relicId: ARBITER, bearer: 0 });
    expect(res.build.relics[1]).toMatchObject({ relicId: AMALGAM, bearer: 1 });
    expect(res.details.changedCount).toBe(2);
    const expectedAdded = (relicCostTotal(100, data).total - relicCostTotal(10, data).total)
      + (relicCostTotal(100, data).total - relicCostTotal(1, data).total);
    expect(res.details.addedPiety).toBe(expectedAdded);
    expect(res.details.totalPiety).toBe(relicCostTotal(100, data).total * 2);

    const again = maxRelicRanks(res.build, data);
    expect(again.changed).toBe(false);
    expect(again.build).toBe(res.build);
    expect(again.details.addedPiety).toBe(0);
    expect(again.details.totalPiety).toBe(res.details.totalPiety);
  });

  it('never lowers over-cap ranks and no-ops with no valid relic plans', () => {
    const over = baseBuild();
    over.relics = [{ id: 'r_hi', relicId: ARBITER, bearer: 0, rank: 150 }];
    const overRes = maxRelicRanks(over, data);
    expect(overRes.changed).toBe(false);
    expect(overRes.build).toBe(over);
    expect(overRes.build.relics[0].rank).toBe(150);

    for (const relics of [[], [{ id: 'x', relicId: null, bearer: null, rank: 50 }], [{ id: 'y', relicId: 'relic:nope', bearer: 0, rank: 5 }]]) {
      const empty = baseBuild();
      empty.relics = relics;
      const res = maxRelicRanks(empty, data);
      expect(res.changed).toBe(false);
      expect(res.build).toBe(empty);
      expect(res.details.addedPiety).toBe(0);
    }
  });
});

// ---------------------------------------------------------------------------
// Cards and Guilds
// ---------------------------------------------------------------------------
describe('maxCardTargets', () => {
  it('maxes only existing known card entries, preserves unknown ids, and never adds entries', () => {
    const [c1, c2, c3] = data.cards;
    const t1 = c1.tiers.length;
    const t2 = c2.tiers.length;
    const b = baseBuild();
    b.cardTargets = { [c1.id]: 1, [c2.id]: 0, [c3.id]: t1, 'cardset:nope': 99 };
    const before = structuredClone(b);
    const res = maxCardTargets(b, data);
    expect(res.changed).toBe(true);
    expect(b).toEqual(before);
    expect(res.build.cardTargets).toEqual({ [c1.id]: t1, [c2.id]: t2, [c3.id]: t1, 'cardset:nope': 99 });
    expect(Object.keys(res.build.cardTargets)).toHaveLength(4);
    expect(res.details.changedCount).toBe(2);
    expect(res.details.totalCount).toBe(3);
    expect(res.details.changes.map((c) => c.cardId).sort()).toEqual([c1.id, c2.id].sort());

    const again = maxCardTargets(res.build, data);
    expect(again.changed).toBe(false);
    expect(again.build).toBe(res.build);
    expect(again.details.changedCount).toBe(0);
  });

  it('no-ops for empty or unknown-only card targets', () => {
    const cases: Record<string, number>[] = [{}, { 'cardset:nope': 3 }];
    for (const cardTargets of cases) {
      const b = baseBuild();
      b.cardTargets = cardTargets;
      const res = maxCardTargets(b, data);
      expect(res.changed).toBe(false);
      expect(res.build).toBe(b);
    }
  });
});

describe('maxGuildTargets', () => {
  it('maxes only existing known guild entries to MAX_GUILD_RANK, preserving unknown ids and never adding', () => {
    expect(MAX_GUILD_RANK).toBe(50);
    expect(data.reference.guilds.map((g) => g.id)).toEqual(['chaos', 'death', 'life', 'nature', 'sorcery']);
    const b = baseBuild();
    b.guildTargets = { life: 10, chaos: 0, nature: MAX_GUILD_RANK, nope: 7 };
    const res = maxGuildTargets(b, data);
    expect(res.changed).toBe(true);
    expect(res.build.guildTargets).toEqual({ life: 50, chaos: 50, nature: 50, nope: 7 });
    expect(Object.keys(res.build.guildTargets)).toHaveLength(4);
    expect(res.details.changedCount).toBe(2);
    expect(res.details.totalCount).toBe(3);

    const again = maxGuildTargets(res.build, data);
    expect(again.changed).toBe(false);
    expect(again.build).toBe(res.build);

    const empty = baseBuild();
    empty.guildTargets = {};
    expect(maxGuildTargets(empty, data).changed).toBe(false);
    const unknown = baseBuild();
    unknown.guildTargets = { nope: 10 };
    expect(maxGuildTargets(unknown, data).changed).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Artifacts
// ---------------------------------------------------------------------------
describe('maxArtifactTier', () => {
  const maxTier = data.rules.artifactRules.maxTier;

  function artifactBuild(): Build {
    const b = baseBuild();
    // slot 0: planned type, tier 1, extra false
    b.party[0].artifact = {
      typeId: 'shield', tier: 1, extraUpgrade: false,
      statSlots: [HEALTH_MOD, null, null], trickSlots: [SPELL_GEM_SLOTS_MOD, null], spellSlotId: null,
    };
    b.party[0].notes = 'keep me';
    b.party[0].gems[0] = gem({ spellId: HEALING, tier: 5 });
    // slot 1: planned type tier 25
    b.party[1].artifact = {
      typeId: 'sword', tier: 25, extraUpgrade: false,
      statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: 'spell:healing',
    };
    // slot 2: empty (no plan)
    // slot 3: already maxed with extra upgrade
    b.party[3].artifact = {
      typeId: 'staff', tier: maxTier, extraUpgrade: true,
      statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: null,
    };
    // slot 4: tier max, no extra
    b.party[4].artifact = {
      typeId: 'boots', tier: maxTier, extraUpgrade: false,
      statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: null,
    };
    // slot 5: planned only via artifact trait (no type)
    b.party[5].artifactTraitId = 'trait:lord-of-the-castle';
    return b;
  }

  it('maxes all planned/typed slots to tier 50, preserves gear/notes, skips empty slots, and reports Brimstone costs', () => {
    const b = artifactBuild();
    const before = structuredClone(b);
    const res = maxArtifactTier(b, data);
    expect(res.changed).toBe(true);
    expect(b).toEqual(before);

    expect(res.build.party[0].artifact).toMatchObject({
      typeId: 'shield', tier: 50, extraUpgrade: false,
      statSlots: [HEALTH_MOD, null, null], trickSlots: [SPELL_GEM_SLOTS_MOD, null], spellSlotId: null,
    });
    expect(res.build.party[0].notes).toBe('keep me');
    expect(res.build.party[0].gems[0].spellId).toBe(HEALING);
    expect(res.build.party[1].artifact.tier).toBe(50);
    expect(res.build.party[1].artifact.spellSlotId).toBe('spell:healing');
    expect(res.build.party[2]).toBe(b.party[2]); // no plan -> untouched
    expect(res.build.party[3].artifact).toEqual(b.party[3].artifact); // already maxed + extra preserved
    expect(res.build.party[4].artifact).toEqual(b.party[4].artifact); // tier 50 unchanged without extra requested
    expect(res.build.party[5].artifact.tier).toBe(50); // planned via artifactTraitId/typeId slot content
    expect(res.build.party[5].artifactTraitId).toBe('trait:lord-of-the-castle');

    // Only slots 0, 1, 5 changed (slot index 5 has artifact content? it only has artifactTraitId -> considered)
    expect(res.details.changedCount).toBe(3);
    const expectedAdded = [
      artifactCost(50, false, data).total - artifactCost(1, false, data).total,
      artifactCost(50, false, data).total - artifactCost(25, false, data).total,
      artifactCost(50, false, data).total - artifactCost(1, false, data).total,
    ].reduce((a, c) => a + c, 0);
    expect(res.details.addedBrimstone).toBe(expectedAdded);
    const expectedTotal = [
      artifactCost(50, false, data).total,
      artifactCost(50, false, data).total,
      artifactCost(50, true, data).total,
      artifactCost(50, false, data).total,
      artifactCost(50, false, data).total,
    ].reduce((a, c) => a + c, 0);
    expect(res.details.totalBrimstone).toBe(expectedTotal);
    expect(res.details.slots.find((s) => s.slotIndex === 0)).toMatchObject({
      fromTier: 1, toTier: 50, fromExtraUpgrade: false, toExtraUpgrade: false,
      addedBrimstone: artifactCost(50, false, data).total - artifactCost(1, false, data).total,
      totalBrimstone: artifactCost(50, false, data).total,
    });

    const again = maxArtifactTier(res.build, data);
    expect(again.changed).toBe(false);
    expect(again.build).toBe(res.build);
    expect(again.details.addedBrimstone).toBe(0);
    expect(again.details.totalBrimstone).toBe(res.details.totalBrimstone);
  });

  it('adds the extra upgrade only when requested and only with tier 50', () => {
    const b = artifactBuild();
    const res = maxArtifactTier(b, data, { extraUpgrade: true });
    expect(res.changed).toBe(true);
    expect(res.build.party[0].artifact).toMatchObject({ tier: 50, extraUpgrade: true });
    expect(res.build.party[1].artifact).toMatchObject({ tier: 50, extraUpgrade: true });
    expect(res.build.party[3].artifact.extraUpgrade).toBe(true);
    expect(res.build.party[4].artifact).toMatchObject({ tier: 50, extraUpgrade: true });
    expect(res.build.party[5].artifact).toMatchObject({ tier: 50, extraUpgrade: true });

    const added = [
      artifactCost(50, true, data).total - artifactCost(1, false, data).total,
      artifactCost(50, true, data).total - artifactCost(25, false, data).total,
      artifactCost(50, true, data).total - artifactCost(50, false, data).total,
      artifactCost(50, true, data).total - artifactCost(1, false, data).total,
    ].reduce((a, c) => a + c, 0);
    expect(res.details.changedCount).toBe(4);
    expect(res.details.addedBrimstone).toBe(added);

    // Extra is applied to a low-tier artifact only after raising it to 50.
    const low = baseBuild();
    low.party[0].artifact.typeId = 'shield';
    low.party[0].artifact.tier = 1;
    const lowRes = maxArtifactTier(low, data, { extraUpgrade: true });
    expect(lowRes.build.party[0].artifact).toMatchObject({ tier: 50, extraUpgrade: true });

    // Plain max keeps an existing extra upgrade (never lowers).
    const withExtra = baseBuild();
    withExtra.party[0].artifact = { ...withExtra.party[0].artifact, typeId: 'shield', tier: 20, extraUpgrade: false };
    const withExtraRes = maxArtifactTier(withExtra, data);
    expect(withExtraRes.build.party[0].artifact).toMatchObject({ tier: 50, extraUpgrade: false });
  });

  it('supports a single slot option and no-ops for empty/invalid/already-maxed slots', () => {
    const b = artifactBuild();
    const single = maxArtifactTier(b, data, { slotIndex: 1 });
    expect(single.details.changes.map((c) => c.slotIndex)).toEqual([1]);
    expect(single.build.party[0].artifact.tier).toBe(1);
    expect(single.build.party[1].artifact.tier).toBe(50);
    expect(single.build.party[3]).toBe(b.party[3]);

    const empty = maxArtifactTier(b, data, { slotIndex: 2 });
    expect(empty.changed).toBe(false);
    expect(empty.build).toBe(b);

    const invalid = maxArtifactTier(b, data, { slotIndex: 99 });
    expect(invalid.changed).toBe(false);
    expect(invalid.build).toBe(b);

    const none = maxArtifactTier(baseBuild(), data);
    expect(none.changed).toBe(false);
    expect(none.build.party[0].artifact).toEqual(createEmptySlot().artifact);
    expect(none.details.addedBrimstone).toBe(0);
  });

  it('handles partial builds without adding party slots', () => {
    const partial: Build = { ...baseBuild(), party: [createEmptySlot()] };
    partial.party[0].artifact.typeId = 'helmet';
    partial.party[0].artifact.tier = 10;
    const res = maxArtifactTier(partial, data);
    expect(res.changed).toBe(true);
    expect(res.build.party).toHaveLength(1);
    expect(res.build.party[0].artifact.tier).toBe(50);
  });
});

// ---------------------------------------------------------------------------
// Spell Gems
// ---------------------------------------------------------------------------
describe('maxGemTiers', () => {
  it('maxes gems with a spellId to tier 15, skips empty gems, and preserves properties/other data', () => {
    const b = baseBuild();
    b.party[0].gems = [
      { spellId: HEALING, tier: 5, propertyIds: ['gemprop:increasedhealing', null, null] },
      makeEmptyGem(),
      { spellId: CHAOS_BOLT, tier: 15, propertyIds: ['gemprop:caststwice', 'gemprop:singular', null] },
    ];
    b.party[1].gems = [
      { spellId: MINOR_HEALING, tier: 1, propertyIds: [null, null, null] },
      makeEmptyGem(),
      makeEmptyGem(),
    ];
    const before = structuredClone(b);
    const res = maxGemTiers(b, data);
    expect(res.changed).toBe(true);
    expect(b).toEqual(before);
    expect(res.build.party[0].gems[0]).toEqual({ spellId: HEALING, tier: 15, propertyIds: ['gemprop:increasedhealing', null, null] });
    expect(res.build.party[0].gems[1]).toEqual(makeEmptyGem());
    expect(res.build.party[0].gems[2]).toEqual(b.party[0].gems[2]);
    expect(res.build.party[1].gems[0].tier).toBe(15);
    expect(res.details.changedCount).toBe(2);
    expect(res.details.totalCount).toBe(3);

    const again = maxGemTiers(res.build, data);
    expect(again.changed).toBe(false);
    expect(again.build).toBe(res.build);
    expect(again.details.changedCount).toBe(0);
    expect(again.details.totalCount).toBe(3);
  });

  it('no-ops for empty gems and handles partial builds', () => {
    const b = baseBuild();
    expect(maxGemTiers(b, data).changed).toBe(false);
    const partial: Build = { ...b, party: [createEmptySlot()] };
    partial.party[0].gems = [{ spellId: HEALING, tier: 15, propertyIds: [null, null, null] }];
    expect(maxGemTiers(partial, data).changed).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Nether Stone
// ---------------------------------------------------------------------------
describe('netherRarityEstimate and setNetherEstimateRarity', () => {
  it('estimates 150 per non-empty trait + 75 per non-empty spell, capped at 9999', () => {
    const b = baseBuild();
    b.party[0].nether.traitIds = ['trait:a', null, '   '];
    b.party[0].nether.spellIds = ['spell:a', 'spell:b', null];
    expect(netherRarityEstimate(b, 0)).toBe(150 + 150);

    b.party[1].nether.traitIds = ['trait:a', 'trait:b', 'trait:c'];
    b.party[1].nether.spellIds = ['spell:a', 'spell:b', 'spell:c'];
    expect(netherRarityEstimate(b, 1)).toBe(3 * 150 + 3 * 75);

    b.party[2].nether.traitIds = Array.from({ length: 100 }, () => 'trait:x');
    expect(netherRarityEstimate(b, 2)).toBe(9999);
    expect(netherRarityEstimate(b, 0)).toBe(300);
    expect(netherRarityEstimate(b, 90)).toBe(0);
    expect(netherRarityEstimate(createEmptyBuild('x'), 0)).toBe(0);
  });

  it('sets rarity only upward on selected/all slots, never lowers, and is idempotent', () => {
    const b = baseBuild();
    b.party[0].nether.enabled = true;
    b.party[0].nether.traitIds = ['trait:a', null, null];
    b.party[0].nether.spellIds = ['spell:a', null, null];
    b.party[0].nether.rarity = 0;
    b.party[1].nether.enabled = true;
    b.party[1].nether.traitIds = ['trait:a', null, null];
    b.party[1].nether.rarity = 500; // above estimate 150 -> never lower
    b.party[2].nether.enabled = false;
    b.party[2].nether.traitIds = ['trait:a', null, null];
    b.party[2].nether.rarity = 0;

    const res = setNetherEstimateRarity(b, 0);
    expect(res.changed).toBe(true);
    expect(res.build.party[0].nether.rarity).toBe(225);
    expect(res.build.party[1].nether.rarity).toBe(500);
    expect(res.build.party[2].nether.rarity).toBe(0);
    expect(res.details.changes).toEqual([{ slotIndex: 0, fromRarity: 0, toRarity: 225 }]);

    const all = setNetherEstimateRarity(b);
    expect(all.build.party[0].nether.rarity).toBe(225);
    expect(all.build.party[1].nether.rarity).toBe(500);
    expect(all.build.party[2].nether.rarity).toBe(150);
    expect(all.build.party[2].nether.enabled).toBe(false); // never enables Nether
    expect(all.details.changedCount).toBe(2);

    // Data-first overload also works.
    const withData = setNetherEstimateRarity(b, data, 0);
    expect(withData.build.party[0].nether.rarity).toBe(225);

    const again = setNetherEstimateRarity(all.build);
    expect(again.changed).toBe(false);
    expect(again.build).toBe(all.build);

    const none = setNetherEstimateRarity(baseBuild());
    expect(none.changed).toBe(false);
    expect(none.build).toBe(none.build);
    expect(setNetherEstimateRarity(b, 99).changed).toBe(false);
  });
});

describe('maxNetherExtraGemSlots', () => {
  it('sets 8 only on enabled Nether Stones, never enables Nether, and never lowers', () => {
    expect(MAX_NETHER_EXTRA_GEM_SLOTS).toBe(8);
    const b = baseBuild();
    b.party[0].nether.enabled = true;
    b.party[0].nether.extraGemSlots = 2;
    b.party[1].nether.enabled = false;
    b.party[1].nether.extraGemSlots = 0;
    b.party[1].nether.traitIds = ['trait:a', null, null];
    b.party[2].nether.enabled = true;
    b.party[2].nether.extraGemSlots = 9; // over cap -> untouched
    b.party[3].nether.enabled = true;
    b.party[3].nether.extraGemSlots = 0;
    const before = structuredClone(b);

    const res = maxNetherExtraGemSlots(b, data);
    expect(res.changed).toBe(true);
    expect(b).toEqual(before);
    expect(res.build.party[0].nether.extraGemSlots).toBe(8);
    expect(res.build.party[1].nether).toEqual(b.party[1].nether);
    expect(res.build.party[1].nether.enabled).toBe(false);
    expect(res.build.party[2].nether.extraGemSlots).toBe(9);
    expect(res.build.party[3].nether.extraGemSlots).toBe(8);
    expect(res.details.changedCount).toBe(2);
    expect(res.details.changes.map((c) => c.slotIndex)).toEqual([0, 3]);

    const again = maxNetherExtraGemSlots(res.build, data);
    expect(again.changed).toBe(false);
    expect(again.build).toBe(res.build);

    const base = baseBuild();
    const none = maxNetherExtraGemSlots(base, data);
    expect(none.changed).toBe(false);
    expect(none.build).toBe(base);
  });

  it('uses the data-driven estimatedMaxSpellSlots cap', () => {
    const custom: AppData = {
      ...data,
      rules: { ...data.rules, netherStoneRules: { ...data.rules.netherStoneRules, estimatedMaxSpellSlots: 5 } },
    };
    const b = baseBuild();
    b.party[0].nether.enabled = true;
    b.party[0].nether.extraGemSlots = 0;
    const res = maxNetherExtraGemSlots(b, custom);
    expect(res.build.party[0].nether.extraGemSlots).toBe(5);
  });
});

// ---------------------------------------------------------------------------
// Anointments
// ---------------------------------------------------------------------------
describe('trimAnointments', () => {
  it('keeps the first N valid unique eligible Anointments up to cap and reports removals', () => {
    const eligible = Array.from(new Set(ELIGIBLE_ANOINTMENTS));
    expect(eligible.length).toBeGreaterThanOrEqual(10);
    const ineligible = data.perks.find((p) => !p.anointmentEligible)!;
    const cap = data.rules.anointmentRules.baseCap;
    const b = baseBuild();
    b.anointments = [
      eligible[0], ineligible.id, eligible[0], eligible[1], eligible[2], eligible[3], eligible[4], eligible[5], eligible[6],
    ];
    const before = structuredClone(b);
    const res = trimAnointments(b, data);
    expect(res.changed).toBe(true);
    expect(b).toEqual(before);
    expect(res.build.anointments).toEqual(eligible.slice(0, cap));
    expect(res.details.kept).toEqual(eligible.slice(0, cap));
    expect(res.details.removedCount).toBe(4);
    expect(res.details.removedIneligibleCount).toBe(1);
    expect(res.details.removedDuplicateCount).toBe(1);
    expect(res.details.removedOverCapCount).toBe(2);

    const again = trimAnointments(res.build, data);
    expect(again.changed).toBe(false);
    expect(again.build).toBe(res.build);
    expect(again.details.removedCount).toBe(0);
  });

  it('honours the Royal anointment cap and no-ops on empty/valid lists', () => {
    const eligible = Array.from(new Set(ELIGIBLE_ANOINTMENTS));
    const royal = baseBuild();
    royal.specializationId = 'spec:royal';
    royal.perkRanks = { 'perk:royal:highborn': 1, 'perk:royal:master-of-all': 1 };
    royal.ascensionAllSpecs = true;
    expect(anointmentCap(royal, data)).toBe(20);
    royal.anointments = [...eligible.slice(0, 21), 'perk:nope'];
    const res = trimAnointments(royal, data);
    expect(res.changed).toBe(true);
    expect(res.build.anointments).toEqual(eligible.slice(0, 20));
    expect(res.details.removedOverCapCount).toBe(1);
    expect(res.details.removedIneligibleCount).toBe(1);
    expect(res.details.removedCount).toBe(2);

    const empty = baseBuild();
    const emptyRes = trimAnointments(empty, data);
    expect(emptyRes.changed).toBe(false);
    expect(emptyRes.build).toBe(empty);

    const valid = baseBuild();
    valid.anointments = eligible.slice(0, 2);
    const validRes = trimAnointments(valid, data);
    expect(validRes.changed).toBe(false);
    expect(validRes.build).toBe(valid);
  });
});

// ---------------------------------------------------------------------------
// Header menu summary
// ---------------------------------------------------------------------------
describe('maximizeOptions', () => {
  it('lists every action with availability, disabled reasons, change counts and costs', () => {
    const b = baseBuild();
    b.perkRanks = { 'perk:cleric:inner-light': 1 };
    b.relics = [{ id: 'r1', relicId: ARBITER, bearer: 0, rank: 10 }];
    const [card] = data.cards;
    b.cardTargets = { [card.id]: 1 };
    b.guildTargets = { life: 5 };
    b.party[0].artifact = { ...b.party[0].artifact, typeId: 'shield', tier: 10 };
    b.party[0].gems[0] = gem({ spellId: HEALING, tier: 1 });
    b.party[0].nether = { ...b.party[0].nether, enabled: true, rarity: 0, traitIds: ['trait:a', null, null], extraGemSlots: 0 };
    b.anointments = ['perk:nope'];

    const summary = maximizeOptions(b, data);
    expect(summary.options.length).toBeGreaterThanOrEqual(11);
    expect(summary.availableCount).toBe(summary.options.filter((o) => o.available).length);
    expect(summary.anyAvailable).toBe(true);
    expect(new Set(summary.options.map((o) => o.id)).size).toBe(summary.options.length);

    const perkOpt = summary.options.find((o) => o.id === 'max-perks')!;
    const perkAction = maxNonAscensionPerks(b, data);
    expect(perkOpt.available).toBe(true);
    expect(perkOpt.disabledReason).toBeUndefined();
    expect(perkOpt.changedCount).toBe(perkAction.details.changedPerks.length);
    expect(perkOpt.cost).toEqual({
      currency: 'perk points',
      added: perkAction.details.addedPoints,
      total: perkAction.details.totalPoints,
    });

    const relicOpt = summary.options.find((o) => o.id === 'max-relics')!;
    const relicAction = maxRelicRanks(b, data);
    expect(relicOpt.cost).toEqual({
      currency: 'Piety',
      added: relicAction.details.addedPiety,
      total: relicAction.details.totalPiety,
    });

    const artifactOpt = summary.options.find((o) => o.id === 'max-artifact-tiers')!;
    const artifactAction = maxArtifactTier(b, data);
    expect(artifactOpt.cost).toEqual({
      currency: 'Brimstone',
      added: artifactAction.details.addedBrimstone,
      total: artifactAction.details.totalBrimstone,
    });
    expect(summary.options.find((o) => o.id === 'max-artifact-complete')!.cost!.added).toBeGreaterThan(artifactOpt.cost!.added);

    for (const id of ['max-cards', 'max-guilds', 'max-gem-tiers', 'max-nether-extra-gems', 'estimate-nether-rarity', 'trim-anointments'] as const) {
      expect(summary.options.find((o) => o.id === id)!.available, id).toBe(true);
    }
  });

  it('reports disabled reasons on an empty build', () => {
    const b = createEmptyBuild(data.meta.snapshot);
    const summary = maximizeOptions(b, data);
    expect(summary.anyAvailable).toBe(false);
    expect(summary.availableCount).toBe(0);
    for (const opt of summary.options) {
      expect(opt.available, opt.id).toBe(false);
      expect(opt.disabledReason, opt.id).toBeTruthy();
    }
  });
});

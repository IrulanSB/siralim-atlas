import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createEmptyBuild, validateBuild, MAX_GUILD_RANK, activePerkPoints, anointmentCap, artifactCost, createEmptySlot,
  makeEmptyGem, relicCostTotal, specPerks, makeEmptyNether, normalizeBuildGems,
} from './build';
import {
  MAX_NETHER_EXTRA_GEM_SLOTS, maxArtifactTier, maxCardTargets, maxGemTiers, maxGuildTargets, maxNetherExtraGemSlots,
  maxNonAscensionPerks, maxRelicRanks, maximizeOptions, netherRarityEstimate, setNetherEstimateRarity, trimAnointments,
} from './maximize';
import {
  addPerkRank, clearPerkOrder, movePerkOrder, movePerkOrderAt, normalizePerkOrder, orderedSpecPerks,
  prunePerkOrderForSpec, removePerkRank, selectedPerksInOrder, setPerkRankWithOrder,
} from './perkOrder';
import { normalizePersonalityId, personalityEffectText, personalityMultipliers, personalityRuleOf, personalityRulesOf } from './personality';
import { applyUpgradeActions, buildUpgradePlan, expandPrerequisites, upgradePlanSummary, ATLAS_STAGE_META, STAGE_ENVELOPES, stageEnvelopeViolations } from './progression';
import type { UpgradeAction, UpgradePlan } from './progression';
import { buildIndexes, loadAppData } from './sim/dataCore';
import { deriveParty, partyPersonalityBenefitPct } from './sim/derive';
import { evaluateQuick } from './sim/evaluate';
import { DEFAULT_SIM_OPTIONS } from './sim/types';
import {
  ATLAS_GUIDE_STAGES, ATLAS_STAGE_RD_BANDS, STAGE_META, STAGE_PRESET_IDS, STAGE_RD_BANDS, buildsShareLoadout,
  isStagePresetId, loadoutFingerprint, stageEnvelopeSummary, stageIdsInCanonicalOrder, stageRdTargetInBand,
} from './stagePresets';
import type { AppData, Build, GemPlan } from './types';
import { testEnv } from './advisor/testFixtures';

const { data, index } = testEnv();

const creatureIds = data.creatures.filter((c) => !!c.baseStats).slice(0, 6).map((c) => c.id);
const specId = 'spec:cleric';
const ascPerkId = data.perks.find((p) => p.specId === specId && p.ascension)?.id ?? data.perks.find((p) => p.ascension)!.id;
const nonAscPerks = data.perks.filter((p) => p.specId === specId && !p.ascension && p.ranks >= 2).slice(0, 2);
const anointPerkId = data.perks.find((p) => p.anointmentEligible)!.id;
const relicId = data.relics[0].id;
const cardId = data.cards[0].id;
const guildId = data.reference.guilds[0].id;
const spellId = data.spells[0].id;
const gemPropId = data.gemProps[0].id;
function gem(overrides: Partial<GemPlan> = {}): GemPlan {
  return { ...makeEmptyGem(), ...overrides };
}
function makeBuild(count = 6, name = 'Fixture build'): Build {
  const b = createEmptyBuild(data.meta.snapshot, name);
  b.specializationId = specId;
  b.party = b.party.map((slot, i) => (i >= count ? slot : { ...slot, creatureId: creatureIds[i] }));
  return b;
}

describe('stage vocabulary, envelopes and loadout equality', () => {

  it('compares loadouts ignoring cosmetic fields and flags envelope violations', () => {
    const a = makeBuild(6, 'Alpha');
    a.party[0].artifact.tier = 5;
    a.party[0].gems[0] = { spellId, tier: 5, propertyIds: [gemPropId, null, null] };
    a.perkRanks = { [nonAscPerks[0].id]: 2, [nonAscPerks[1].id]: 1 };
    a.perkOrder = [nonAscPerks[1].id, nonAscPerks[0].id];
    a.relics = [{ id: 'plan_a', relicId, bearer: 0, rank: 10 }, { id: 'plan_b', relicId: data.relics[1].id, bearer: 1, rank: 5 }];
    a.anointments = [anointPerkId];
    a.cardTargets = { [cardId]: 1, [data.cards[1].id]: 0 };
    a.guildTargets = { [guildId]: 5 };
    const b: Build = JSON.parse(JSON.stringify(a)) as Build;
    b.id = 'different-build-id';
    b.name = 'Beta';
    b.createdAt = '2020-01-01T00:00:00Z';
    b.updatedAt = '2021-01-01T00:00:00Z';
    b.dataVersion = 'other';
    b.isSample = true;
    b.originSharedId = 'shared:whatever';
    b.notes = 'Different build notes.';
    b.party = b.party.map((slot, i) => ({
      ...slot, id: `different_slot_${i}`, notes: i === 0 ? 'Different slot note.' : '',
      nether: { ...slot.nether, note: 'Different nether note.' },
    }));
    b.relics = [{ id: 'different_plan_id_b', relicId: data.relics[1].id, bearer: 1, rank: 5 }, { id: 'different_plan_id_a', relicId, bearer: 0, rank: 10 }];
    b.perkRanks = { ...b.perkRanks, [nonAscPerks[0].id]: 2, 'perk:unknown:zero': 0 };
    expect(buildsShareLoadout(a, b, data)).toBe(true);
    expect(loadoutFingerprint(a, data)).toBe(loadoutFingerprint(b, data));
    const c: Build = JSON.parse(JSON.stringify(a)) as Build;
    c.perkOrder = [nonAscPerks[0].id, nonAscPerks[1].id];
    expect(buildsShareLoadout(a, c, data)).toBe(false);
    const explicitOrder: Build = JSON.parse(JSON.stringify(a)) as Build;
    explicitOrder.perkOrder = [nonAscPerks[0].id, nonAscPerks[1].id];
    const noOrder: Build = JSON.parse(JSON.stringify(a)) as Build;
    delete noOrder.perkOrder;
    expect(buildsShareLoadout(explicitOrder, noOrder, data)).toBe(true);
    for (const mutate of [
      (x: Build) => { x.party[0].artifact.tier = 6; },
      (x: Build) => { x.party[0].gems[0].propertyIds[0] = null; },
      (x: Build) => { x.party[1].creatureId = null; },
      (x: Build) => { x.perkRanks[nonAscPerks[0].id] = 1; },
      (x: Build) => { x.relics[0].rank = 11; },
      (x: Build) => { x.cardTargets[cardId] = 2; },
      (x: Build) => { x.guildTargets[guildId] = 6; },
      (x: Build) => { x.ascensionAllSpecs = true; },
      (x: Build) => { x.specializationId = 'spec:evoker'; },
      (x: Build) => { x.anointments = []; },
    ]) {
      const changed: Build = JSON.parse(JSON.stringify(a)) as Build;
      mutate(changed);
      expect(buildsShareLoadout(a, changed, data)).toBe(false);
    }

    const early = makeBuild(2);
    expect(stageEnvelopeViolations(early, 'early', data, index)).toEqual([]);
    expect(validateBuild(early, data, index).filter((i) => i.severity === 'error')).toEqual([]);
    const overloaded = structuredClone(early);
    overloaded.party[0].artifact.tier = 6;
    overloaded.party[0].gems[0].tier = 6;
    overloaded.party[0].nether.enabled = true;
    overloaded.relics = [{ id: 'r1', relicId, bearer: 0, rank: 1 }];
    overloaded.cardTargets = { [cardId]: 1 };
    overloaded.guildTargets = { [guildId]: 1 };
    overloaded.anointments = [anointPerkId];
    overloaded.ascensionAllSpecs = true;
    overloaded.perkRanks = { [ascPerkId]: 1 };
    const issues = stageEnvelopeViolations(overloaded, 'early', data, index);
    for (const re of [/Artifact tier T6/, /tier 6/, /Nether Stone content/, /Relic/, /Cards/, /Guild targets/, /Anointments/, /Ascension/]) {
      expect(issues.some((i) => re.test(i))).toBe(true);
    }
    const gate = makeBuild(6);
    gate.party[0].artifact.tier = 50;
    gate.party[0].artifact.extraUpgrade = true;
    gate.party[0].nether.enabled = true;
    gate.relics = [{ id: 'r', relicId, bearer: 0, rank: 100 }];
    gate.cardTargets = { [cardId]: 2 };
    expect(stageEnvelopeViolations(gate, 'gate', data, index)).toEqual([]);
    gate.guildTargets = { [guildId]: 1 };
    gate.anointments = [anointPerkId];
    gate.ascensionAllSpecs = true;
    expect(stageEnvelopeViolations(gate, 'gate', data, index).some((i) => /Guild targets/.test(i))).toBe(true);
    const endgame = makeBuild(6);
    endgame.party[0].artifact = { ...endgame.party[0].artifact, tier: 50, extraUpgrade: true };
    endgame.party[0].nether.enabled = true;
    endgame.relics = [{ id: 'r', relicId, bearer: 0, rank: 100 }];
    endgame.cardTargets = { [cardId]: 3 };
    endgame.guildTargets = { [guildId]: 50 };
    endgame.anointments = [anointPerkId];
    endgame.ascensionAllSpecs = true;
    expect(stageEnvelopeViolations(endgame, 'endgame', data, index)).toEqual([]);
    expect(ATLAS_STAGE_META.early.stageLabel).toBe('Early · RD 1–25');
  });
});

describe('maximize helpers', () => {
  function baseBuild(): Build {
    const b = createEmptyBuild(data.meta.snapshot, 'Maximize test');
    b.specializationId = 'spec:cleric';
    b.party[0].creatureId = 'creature:aegis-angel';
    return b;
  }
  const HEALING = data.spells.find((s) => s.name === 'Healing')!.id;
  const MINOR_HEALING = data.spells.find((s) => s.name === 'Minor Healing')!.id;
  const CHAOS_BOLT = data.spells.find((s) => s.name === 'Chaos Bolt')!.id;
  const ARBITER = data.relics.find((r) => r.name === 'Arbiter')!.id;
  const AMALGAM = data.relics.find((r) => r.name === 'Amalgam')!.id;
  const SPELL_GEM_SLOTS_MOD = data.artifactMods.find((m) => m.key === 'SPELLGEMSLOTS')!.id;
  const HEALTH_MOD = data.artifactMods.find((m) => m.key === 'HEALTH')!.id;
  const ELIGIBLE_ANOINTMENTS = data.perks.filter((p) => p.anointmentEligible).map((p) => p.id);

  it('maxes non-Ascension perks, reports costs, respects ascension/overcap/positional rules', () => {
    const b = baseBuild();
    b.perkRanks = {
      'perk:cleric:inner-light': 2, 'perk:cleric:greater-healing': 25,
      'perk:hell-knight:blazing-soul': 2, 'perk:cleric:consecrated-ground': -3,
    };
    b.perkOrder = ['perk:cleric:inner-light', 'perk:cleric:greater-healing', 'perk:hell-knight:blazing-soul'];
    const before = structuredClone(b);
    const res = maxNonAscensionPerks(b, data);
    expect(res.changed).toBe(true);
    expect(b).toEqual(before);
    const spec = specPerks(b, data);
    const nonAsc = spec.filter((p) => !p.ascension);
    const asc = spec.filter((p) => p.ascension);
    for (const p of nonAsc) expect(res.build.perkRanks[p.id], p.id).toBe(p.ranks);
    for (const p of asc) {
      expect(p.id in res.build.perkRanks).toBe(false);
      expect(res.details.skippedAscension).toContain(p.id);
    }
    expect(res.build.perkRanks['perk:hell-knight:blazing-soul']).toBe(2);
    expect(res.build.perkOrder!.slice(0, 2)).toEqual(['perk:cleric:inner-light', 'perk:cleric:greater-healing']);
    const expectedAdded = nonAsc.reduce((sum, p) => {
      if (p.id === 'perk:cleric:greater-healing') return sum;
      const current = Math.max(0, Math.min(p.ranks, Math.round(b.perkRanks[p.id] ?? 0) || 0));
      return sum + (p.ranks - current) * p.costPerRank;
    }, 0);
    expect(res.details.addedPoints).toBe(expectedAdded);
    expect(res.details.totalPoints).toBe(activePerkPoints(res.build, data).spent);
    const again = maxNonAscensionPerks(res.build, data);
    expect(again).toMatchObject({ changed: false });
    expect(again.build).toBe(res.build);

    const withAsc = maxNonAscensionPerks(b, data, { includeAscension: true });
    expect(withAsc.build.perkRanks[asc[0].id]).toBe(asc[0].ranks);
    expect(withAsc.details.skippedAscension).toEqual([]);
    const onlyAsc = maxNonAscensionPerks(res.build, data, { includeAscension: true });
    expect(onlyAsc.details.changedPerks).toEqual([asc[0].id]);
    expect(onlyAsc.details.addedPoints).toBe(asc[0].ranks * asc[0].costPerRank);
    const over = baseBuild();
    const target = 'perk:cleric:radiance';
    const rad = index.perkById.get(target)!;
    over.perkRanks[target] = rad.ranks + 5;
    expect(maxNonAscensionPerks(over, data).build.perkRanks[target]).toBe(rad.ranks + 5);

    const positional = createEmptyBuild(data.meta.snapshot, 'Positional maximize');
    positional.specializationId = 'spec:animator';
    positional.party[0].creatureId = 'creature:aegis-angel';
    positional.party[2].creatureId = 'creature:animatus';
    const molecular = 'perk:animator:molecular-betrayal';
    positional.perkRanks[molecular] = 3;
    const posRes = maxNonAscensionPerks(positional, data);
    expect(posRes.details.skippedInertPerks).toContain(molecular);
    expect(posRes.build.perkRanks[molecular]).toBe(3);
    expect(posRes.build.perkRanks['perk:animator:gray-matter']).toBe(5);
    const moved = structuredClone(positional);
    moved.party[2].creatureId = 'creature:aegis-angel';
    moved.party[0].creatureId = 'creature:animatus';
    expect(maxNonAscensionPerks(moved, data).build.perkRanks[molecular]).toBe(50);
    for (const specIdValue of [null, 'spec:nope']) {
      const invalid = baseBuild();
      invalid.specializationId = specIdValue;
      invalid.perkRanks = { 'perk:cleric:greater-healing': 1 };
      const r = maxNonAscensionPerks(invalid, data);
      expect(r).toMatchObject({ changed: false, details: { changedPerks: [], addedPoints: 0 } });
      expect(r.build).toBe(invalid);
    }
  });

  it('maxes relics, card targets and guild targets without adding entries', () => {
    const b = baseBuild();
    b.relics = [
      { id: 'r_a', relicId: ARBITER, bearer: 0, rank: 10 }, { id: 'r_b', relicId: AMALGAM, bearer: 1, rank: 1 },
      { id: 'r_none', relicId: null, bearer: null, rank: 0 }, { id: 'r_bad', relicId: 'relic:nope', bearer: 2, rank: 5 },
    ];
    const before = structuredClone(b);
    const res = maxRelicRanks(b, data);
    expect(res.changed).toBe(true);
    expect(b).toEqual(before);
    expect(res.build.relics.map((r) => [r.id, r.rank])).toEqual([['r_a', 100], ['r_b', 100], ['r_none', 0], ['r_bad', 5]]);
    expect(res.details.changedCount).toBe(2);
    const expectedAdded = (relicCostTotal(100, data).total - relicCostTotal(10, data).total) + (relicCostTotal(100, data).total - relicCostTotal(1, data).total);
    expect(res.details.addedPiety).toBe(expectedAdded);
    expect(res.details.totalPiety).toBe(relicCostTotal(100, data).total * 2);
    expect(maxRelicRanks(res.build, data)).toMatchObject({ changed: false });
    const over = baseBuild();
    over.relics = [{ id: 'r_hi', relicId: ARBITER, bearer: 0, rank: 150 }];
    expect(maxRelicRanks(over, data).changed).toBe(false);

    const [c1, c2, c3] = data.cards;
    const cards = baseBuild();
    cards.cardTargets = { [c1.id]: 1, [c2.id]: 0, [c3.id]: c3.tiers.length, 'cardset:nope': 99 };
    const cardRes = maxCardTargets(cards, data);
    expect(cardRes.changed).toBe(true);
    expect(cardRes.build.cardTargets).toEqual({ [c1.id]: 3, [c2.id]: 0, [c3.id]: c3.tiers.length, 'cardset:nope': 99 });
    expect(cardRes.details).toMatchObject({ changedCount: 1, totalCount: 2 });
    expect(maxCardTargets(cardRes.build, data).changed).toBe(false);
    const cardTargetCases: Record<string, number>[] = [{}, { 'cardset:nope': 3 }];
    for (const cardTargets of cardTargetCases) {
      const emptyCards = baseBuild();
      emptyCards.cardTargets = cardTargets;
      expect(maxCardTargets(emptyCards, data).changed).toBe(false);
    }

    expect(MAX_GUILD_RANK).toBe(50);
    const guilds = baseBuild();
    guilds.guildTargets = { life: 10, chaos: 0, nature: MAX_GUILD_RANK, nope: 7 };
    const guildRes = maxGuildTargets(guilds, data);
    expect(guildRes.build.guildTargets).toEqual({ life: 50, chaos: 50, nature: 50, nope: 7 });
    expect(guildRes.details).toMatchObject({ changedCount: 2, totalCount: 3 });
    expect(maxGuildTargets(guildRes.build, data).changed).toBe(false);
  });

  it('maxes artifact tiers, gem tiers, nether rarity/extra slots and trims anointments', () => {
    const maxTier = data.rules.artifactRules.maxTier;
    const artifactBuild = () => {
      const b = baseBuild();
      b.party[0].artifact = { typeId: 'shield', tier: 1, extraUpgrade: false, statSlots: [HEALTH_MOD, null, null], trickSlots: [SPELL_GEM_SLOTS_MOD, null], spellSlotId: null };
      b.party[0].notes = 'keep me';
      b.party[0].gems[0] = gem({ spellId: HEALING, tier: 5 });
      b.party[1].artifact = { typeId: 'sword', tier: 25, extraUpgrade: false, statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: 'spell:healing' };
      b.party[3].artifact = { typeId: 'staff', tier: maxTier, extraUpgrade: true, statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: null };
      b.party[4].artifact = { typeId: 'boots', tier: maxTier, extraUpgrade: false, statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: null };
      b.party[5].artifactTraitId = 'trait:lord-of-the-castle';
      return b;
    };
    const b = artifactBuild();
    const before = structuredClone(b);
    const res = maxArtifactTier(b, data);
    expect(res.changed).toBe(true);
    expect(b).toEqual(before);
    expect(res.build.party[0]).toMatchObject({ notes: 'keep me', artifact: { typeId: 'shield', tier: 50, extraUpgrade: false, statSlots: [HEALTH_MOD, null, null], trickSlots: [SPELL_GEM_SLOTS_MOD, null] } });
    expect(res.build.party[0].gems[0].spellId).toBe(HEALING);
    expect(res.build.party[1].artifact).toMatchObject({ tier: 50, spellSlotId: 'spell:healing' });
    expect(res.build.party[2]).toBe(b.party[2]);
    expect(res.build.party[3].artifact).toEqual(b.party[3].artifact);
    expect(res.build.party[4].artifact).toEqual(b.party[4].artifact);
    expect(res.build.party[5].artifact.tier).toBe(50);
    expect(res.details.changedCount).toBe(3);
    const expectedAdded = [
      artifactCost(50, false, data).total - artifactCost(1, false, data).total,
      artifactCost(50, false, data).total - artifactCost(25, false, data).total,
      artifactCost(50, false, data).total - artifactCost(1, false, data).total,
    ].reduce((a, c) => a + c, 0);
    expect(res.details.addedBrimstone).toBe(expectedAdded);
    expect(maxArtifactTier(res.build, data)).toMatchObject({ changed: false });
    const withExtra = maxArtifactTier(b, data, { extraUpgrade: true });
    expect(withExtra.build.party[4].artifact).toMatchObject({ tier: 50, extraUpgrade: true });
    expect(withExtra.details.changedCount).toBe(4);
    const single = maxArtifactTier(b, data, { slotIndex: 1 });
    expect(single.details.changes.map((c) => c.slotIndex)).toEqual([1]);
    expect(maxArtifactTier(b, data, { slotIndex: 2 }).changed).toBe(false);
    expect(maxArtifactTier(b, data, { slotIndex: 99 }).changed).toBe(false);
    const partial: Build = { ...baseBuild(), party: [createEmptySlot()] };
    partial.party[0].artifact = { ...partial.party[0].artifact, typeId: 'helmet', tier: 10 };
    const partialRes = maxArtifactTier(partial, data);
    expect(partialRes.build.party).toHaveLength(1);
    expect(partialRes.build.party[0].artifact.tier).toBe(50);

    const gemBuild = baseBuild();
    gemBuild.party[0].gems = [
      { spellId: HEALING, tier: 5, propertyIds: ['gemprop:increasedhealing', null, null] }, makeEmptyGem(),
      { spellId: CHAOS_BOLT, tier: 15, propertyIds: ['gemprop:caststwice', 'gemprop:singular', null] },
    ];
    gemBuild.party[1].gems = [{ spellId: MINOR_HEALING, tier: 1, propertyIds: [null, null, null] }, makeEmptyGem(), makeEmptyGem()];
    const gemBefore = structuredClone(gemBuild);
    const gemRes = maxGemTiers(gemBuild, data);
    expect(gemBuild).toEqual(gemBefore);
    expect(gemRes.build.party[0].gems[0]).toEqual({ spellId: HEALING, tier: 15, propertyIds: ['gemprop:increasedhealing', null, null] });
    expect(gemRes.build.party[0].gems[1]).toEqual(makeEmptyGem());
    expect(gemRes.build.party[1].gems[0].tier).toBe(15);
    expect(gemRes.details).toMatchObject({ changedCount: 2, totalCount: 3 });
    expect(maxGemTiers(gemRes.build, data).changed).toBe(false);
    expect(maxGemTiers(baseBuild(), data).changed).toBe(false);

    const rarity = baseBuild();
    rarity.party[0].nether.traitIds = ['trait:a', null, '   '];
    rarity.party[0].nether.spellIds = ['spell:a', 'spell:b', null];
    expect(netherRarityEstimate(rarity, 0)).toBe(300);
    rarity.party[0].nether.enabled = true;
    rarity.party[0].nether.spellIds = ['spell:a', null, null];
    rarity.party[0].nether.rarity = 0;
    rarity.party[1].nether = { ...rarity.party[1].nether, enabled: true, traitIds: ['trait:a', null, null], rarity: 500 };
    rarity.party[2].nether = { ...rarity.party[2].nether, enabled: false, traitIds: ['trait:a', null, null], rarity: 0 };
    const rarityRes = setNetherEstimateRarity(rarity, 0);
    expect(rarityRes.build.party[0].nether.rarity).toBe(225);
    expect(rarityRes.build.party[1].nether.rarity).toBe(500);
    expect(rarityRes.build.party[2].nether.rarity).toBe(0);
    const allRarity = setNetherEstimateRarity(rarity);
    expect(allRarity.build.party[2].nether).toMatchObject({ rarity: 150, enabled: false });
    expect(setNetherEstimateRarity(allRarity.build).changed).toBe(false);
    expect(setNetherEstimateRarity(rarity, data, 0).build.party[0].nether.rarity).toBe(225);

    expect(MAX_NETHER_EXTRA_GEM_SLOTS).toBe(8);
    const slots = baseBuild();
    slots.party[0].nether = { ...slots.party[0].nether, enabled: true, extraGemSlots: 2 };
    slots.party[1].nether = { ...slots.party[1].nether, enabled: false, extraGemSlots: 0, traitIds: ['trait:a', null, null] };
    slots.party[2].nether = { ...slots.party[2].nether, enabled: true, extraGemSlots: 9 };
    slots.party[3].nether = { ...slots.party[3].nether, enabled: true, extraGemSlots: 0 };
    const slotRes = maxNetherExtraGemSlots(slots, data);
    expect(slotRes.build.party.slice(0, 4).map((p) => p.nether.extraGemSlots)).toEqual([8, 0, 9, 8]);
    expect(slotRes.details).toMatchObject({ changedCount: 2 });
    expect(slotRes.build.party[1].nether.enabled).toBe(false);
    expect(maxNetherExtraGemSlots(slotRes.build, data).changed).toBe(false);
    const customCap = { ...data, rules: { ...data.rules, netherStoneRules: { ...data.rules.netherStoneRules, estimatedMaxSpellSlots: 5 } } };
    const capBuild = baseBuild();
    capBuild.party[0].nether = { ...capBuild.party[0].nether, enabled: true, extraGemSlots: 0 };
    expect(maxNetherExtraGemSlots(capBuild, customCap).build.party[0].nether.extraGemSlots).toBe(5);

    const eligible = Array.from(new Set(ELIGIBLE_ANOINTMENTS));
    const ineligible = data.perks.find((p) => !p.anointmentEligible)!;
    const anointed = baseBuild();
    anointed.anointments = [eligible[0], ineligible.id, eligible[0], eligible[1], eligible[2], eligible[3], eligible[4], eligible[5], eligible[6]];
    const trim = trimAnointments(anointed, data);
    expect(trim.changed).toBe(true);
    expect(trim.build.anointments).toEqual(eligible.slice(0, 5));
    expect(trim.details).toMatchObject({ kept: eligible.slice(0, 5), removedCount: 4, removedIneligibleCount: 1, removedDuplicateCount: 1, removedOverCapCount: 2 });
    expect(trimAnointments(trim.build, data).changed).toBe(false);
    const royal = baseBuild();
    royal.specializationId = 'spec:royal';
    royal.perkRanks = { 'perk:royal:highborn': 1, 'perk:royal:master-of-all': 1 };
    royal.ascensionAllSpecs = true;
    expect(anointmentCap(royal, data)).toBe(20);
    royal.anointments = [...eligible.slice(0, 21), 'perk:nope'];
    const royalTrim = trimAnointments(royal, data);
    expect(royalTrim.build.anointments).toEqual(eligible.slice(0, 20));
    expect(royalTrim.details).toMatchObject({ removedOverCapCount: 1, removedIneligibleCount: 1, removedCount: 2 });
    expect(trimAnointments(baseBuild(), data).changed).toBe(false);
  });

});

describe('progression upgrade plans', () => {
  const perks = data.perks.filter((p) => p.specId === specId && !p.ascension && p.ranks >= 2).slice(0, 2);
  const perk0 = perks[0];
  const perk1 = perks[1];
  const relic0 = data.relics[0].id;
  const relic1 = data.relics[1].id;
  const card = data.cards[0];
  const cardId2 = card.id;
  const guildId2 = data.reference.guilds[0].id;
  const spellA = data.spells[0].id;
  const spellB = data.spells[1].id;
  const propIds = data.gemProps.slice(0, 3).map((g) => g.id);
  const statModId = data.artifactMods.find((m) => m.category === 'stat')!.id;
  const trickGemModId = data.artifactMods.find((m) => m.key === 'SPELLGEMSLOTS')!.id;
  const traitId = data.traits[0].id;
  const artifactTypeId = data.rules.artifactTypes.find((t) => t.id === 'shield')?.id ?? data.rules.artifactTypes[0].id;
  function makeCurrent(): Build {
    const b = createEmptyBuild(data.meta.snapshot, 'My current build');
    b.id = 'build_mine';
    b.createdAt = '2026-01-01T00:00:00.000Z';
    b.updatedAt = '2026-01-02T00:00:00.000Z';
    b.notes = 'User build notes must survive.';
    b.specializationId = specId;
    b.party = b.party.map((slot, i) => ({ ...slot, id: `my_slot_${i}`, notes: i === 0 ? 'User slot note.' : '' }));
    b.party[0].creatureId = creatureIds[0];
    b.party[0].gems[0] = { spellId: spellA, tier: 5, propertyIds: [propIds[0], null, null] };
    b.party[0].nether = { ...makeEmptyNether(), note: 'User nether note.' };
    b.party[1].creatureId = creatureIds[5];
    b.relics = [{ id: 'my_relic_plan', relicId: relic0, bearer: 1, rank: 5 }];
    b.cardTargets = { [cardId2]: 1 };
    b.guildTargets = { [guildId2]: 3 };
    b.perkRanks = { [perk0.id]: 1 };
    b.perkOrder = [perk0.id];
    return b;
  }
  function makeTarget(): Build {
    const b = createEmptyBuild(data.meta.snapshot, 'Target guide build');
    b.id = 'guide_build';
    b.notes = 'Guide notes are ignored by progression.';
    b.specializationId = specId;
    for (let i = 0; i < 6; i += 1) b.party[i].creatureId = creatureIds[i];
    b.party[0].fusionId = creatureIds[4];
    b.party[0].artifact = { typeId: artifactTypeId, tier: 50, extraUpgrade: true, statSlots: [statModId, null, null], trickSlots: [trickGemModId, null], spellSlotId: spellA };
    b.party[0].artifactTraitId = traitId;
    b.party[0].nether = { enabled: true, rarity: 100, traitIds: [traitId, null, null], spellIds: [spellB, null, null], extraGemSlots: 1, note: 'Guide note ignored.' };
    b.party[0].gems = [
      { spellId: spellA, tier: 15, propertyIds: [propIds[0], propIds[1], propIds[2]] },
      { spellId: spellB, tier: 10, propertyIds: [propIds[1], propIds[2], null] }, makeEmptyGem(), makeEmptyGem(), makeEmptyGem(),
    ];
    b.party[1].fusionId = creatureIds[3];
    b.party[1].gems[0] = { spellId: spellB, tier: 5, propertyIds: [propIds[1], null, null] };
    b.relics = [{ id: 'guide_r1', relicId: relic0, bearer: 0, rank: 20 }, { id: 'guide_r2', relicId: relic1, bearer: 1, rank: 10 }];
    b.cardTargets = { [cardId2]: 2 };
    b.guildTargets = { [guildId2]: 10 };
    b.anointments = [anointPerkId];
    b.ascensionAllSpecs = true;
    b.perkRanks = { [perk0.id]: 2, [perk1.id]: 1 };
    b.perkOrder = [perk1.id, perk0.id];
    return b;
  }
  const findAction = (actions: UpgradeAction[], id: string): UpgradeAction => {
    const action = actions.find((a) => a.id === id);
    if (!action) throw new Error(`Missing action ${id}; have ${actions.map((a) => a.id).join(', ')}`);
    return action;
  };

  it('derives stable semantic diffs with costs, flags, reverse and reorder-only plans', () => {
    const current = makeCurrent();
    const target = makeTarget();
    expect(validateBuild(current, data, index).filter((i) => i.severity === 'error')).toEqual([]);
    expect(validateBuild(target, data, index).filter((i) => i.severity === 'error')).toEqual([]);
    const plan = buildUpgradePlan(current, target, data, index);
    expect(plan.actions.map((a) => a.id)).toEqual(buildUpgradePlan(current, target, data, index).actions.map((a) => a.id));
    expect(plan.fromFingerprint).not.toBe(plan.targetFingerprint);
    expect(plan.summary).toMatchObject({ totalActions: plan.actions.length, empty: false, requiresConfirmation: true, downgradeCount: 0 });
    expect(plan.summary.destructiveCount).toBeGreaterThan(0);
    const ids = new Set(plan.actions.map((a) => a.id));
    for (const expected of [
      'ascension-all-specs', `perk-rank:${perk0.id}`, `perk-rank:${perk1.id}`, 'perk-order', `anointment-add:${anointPerkId}`,
      'slot-0-fusion', 'slot-0-artifact-type', 'slot-0-artifact-tier', 'slot-0-artifact-extra', 'slot-0-artifact-stat-0',
      'slot-0-artifact-trick-0', 'slot-0-artifact-trait', 'slot-0-artifact-spell', 'slot-0-nether-enabled', 'slot-0-nether-rarity',
      'slot-0-nether-trait-0', 'slot-0-nether-spell-0', 'slot-0-nether-extra-gems', 'slot-0-gem-0-tier', 'slot-0-gem-0-prop-1',
      'slot-0-gem-1-spell', 'slot-0-gems-length', 'slot-1-creature', 'slot-1-fusion', 'slot-1-gem-0-spell', `relic-rank:${relic0}`,
      `relic-bearer:${relic0}`, `relic-add:${relic1}`, `card-tier:${cardId2}`, `guild:${guildId2}`,
    ]) {
      expect(ids.has(expected), expected).toBe(true);
    }
    for (let i = 2; i < 6; i += 1) expect(ids.has(`slot-${i}-creature`)).toBe(true);
    for (const a of plan.actions) {
      expect(a.title.length && a.detail.length && a.path.length, a.id).toBeGreaterThan(0);
      expect(Array.isArray(a.requires), a.id).toBe(true);
    }
    expect(findAction(plan.actions, 'slot-0-artifact-type').cost.brimstone).toBe(data.rules.artifactCosts.craft);
    expect(findAction(plan.actions, 'slot-0-artifact-extra').cost.brimstone).toBe(data.rules.artifactCosts.extraUpgrade);
    expect(plan.summary.cost.brimstone).toBe(artifactCost(50, true, data).total);
    const relicRankCost = relicCostTotal(20, data).total - relicCostTotal(5, data).total;
    expect(findAction(plan.actions, `relic-rank:${relic0}`).cost.piety).toBe(relicRankCost);
    expect(findAction(plan.actions, `relic-add:${relic1}`).cost.piety).toBe(relicCostTotal(10, data).total);
    expect(plan.summary.cost.piety).toBe(relicRankCost + relicCostTotal(10, data).total);
    expect(plan.summary.cost.perkPoints).toBe(perk0.costPerRank + perk1.costPerRank);
    const req1 = card.tiers.find((t) => t.tier === 1)!.required;
    const req2 = card.tiers.find((t) => t.tier === 2)!.required;
    expect(findAction(plan.actions, `card-tier:${cardId2}`).cost.cardCopies).toBe(req2 - req1);
    expect(plan.summary.cost.guildRanks).toBe(7);
    expect(plan.summary.cost.netherRarity).toBe(225);
    expect(findAction(plan.actions, 'slot-0-nether-trait-0').cost.netherRarity).toBe(150);
    expect(plan.summary.cost.unmodeled.join(' ')).toMatch(/Creature/i);
    expect(plan.summary.cost.unmodeled.join(' ')).toMatch(/Spell Gem/i);
    expect(findAction(plan.actions, 'slot-1-creature').destructive).toBe(true);
    expect(findAction(plan.actions, 'slot-2-creature').destructive).toBe(false);
    expect(plan.summary.byCategory.relic).toBe(3);

    const emptyPlan = buildUpgradePlan(current, current, data, index);
    expect(emptyPlan.actions).toEqual([]);
    expect(emptyPlan.summary).toMatchObject({ empty: true, requiresConfirmation: false });
    expect(emptyPlan.fromFingerprint).toBe(emptyPlan.targetFingerprint);
    const reordered: Build = JSON.parse(JSON.stringify(current)) as Build;
    reordered.perkRanks[perk1.id] = 1;
    reordered.perkOrder = [perk1.id, perk0.id];
    expect(buildUpgradePlan(current, reordered, data, index).actions.map((a) => a.id).sort())
      .toEqual([`perk-rank:${perk1.id}`, 'perk-order'].sort());
    const both: Build = JSON.parse(JSON.stringify(reordered)) as Build;
    both.perkOrder = [perk0.id, perk1.id];
    const reorderOnly = buildUpgradePlan(reordered, both, data, index);
    expect(reorderOnly.actions.map((a) => a.id)).toEqual(['perk-order']);
    expect(reorderOnly.summary.cost.perkPoints).toBe(0);

    const reverse = buildUpgradePlan(target, current, data, index);
    expect(reverse.summary).toMatchObject({ empty: false, requiresConfirmation: true });
    expect(reverse.summary.destructiveCount).toBeGreaterThan(0);
    expect(reverse.summary.downgradeCount).toBeGreaterThan(0);
    expect(reverse.summary.cost).toMatchObject({ brimstone: 0, piety: 0, perkPoints: 0, cardCopies: 0, guildRanks: 0, netherRarity: 0 });
    for (const id of ['slot-0-artifact-tier', 'slot-0-artifact-extra', 'slot-0-nether-trait-0', `perk-rank:${perk0.id}`]) {
      expect(findAction(reverse.actions, id).downgrade, id).toBe(true);
    }
    expect(findAction(reverse.actions, 'slot-1-creature').destructive).toBe(true);
    const reverseResult = applyUpgradeActions(target, current, reverse, reverse.actions.map((a) => a.id), data, index, { now: '2026-12-21T00:00:00Z' });
    expect(reverseResult).toMatchObject({ exact: true, errors: [] });
  });

  it('expands prerequisites transitively in plan order and tolerates unknown/cyclic ids', () => {
    const plan = buildUpgradePlan(makeCurrent(), makeTarget(), data, index);
    const stat = expandPrerequisites(plan, ['slot-0-artifact-stat-0']);
    for (const req of ['slot-0-artifact-stat-0', 'slot-0-artifact-tier', 'slot-0-artifact-type']) expect(stat).toContain(req);
    for (const id of ['slot-0-artifact-extra', 'slot-0-artifact-trait', 'slot-0-artifact-spell']) expect(expandPrerequisites(plan, [id])).toContain('slot-0-artifact-tier');
    for (const req of ['slot-0-nether-enabled', 'slot-0-artifact-extra', 'slot-0-artifact-tier', 'slot-0-artifact-type']) {
      expect(expandPrerequisites(plan, ['slot-0-nether-trait-0'])).toContain(req);
    }
    expect(expandPrerequisites(plan, ['slot-0-gem-0-prop-1'])).toContain('slot-0-gem-0-tier');
    const slot1Prop = expandPrerequisites(plan, ['slot-1-gem-0-prop-0']);
    for (const req of ['slot-1-gem-0-tier', 'slot-1-gem-0-spell', 'slot-1-creature']) expect(slot1Prop).toContain(req);
    expect(expandPrerequisites(plan, ['slot-1-gem-0-spell'])).toContain('slot-1-creature');
    expect(expandPrerequisites(plan, [`relic-add:${relic1}`])).toContain('slot-1-creature');
    const order = expandPrerequisites(plan, ['perk-order']);
    expect(order).toEqual(expect.arrayContaining([`perk-rank:${perk0.id}`, `perk-rank:${perk1.id}`]));
    expect(expandPrerequisites(plan, plan.actions.map((a) => a.id))).toEqual(plan.actions.map((a) => a.id));
    expect(expandPrerequisites(plan, ['unknown-action'])).toEqual([]);
    const cyclic: UpgradePlan = {
      fromFingerprint: '', targetFingerprint: '', summary: upgradePlanSummary([]),
      actions: [
        { ...plan.actions[0], id: 'a', requires: ['b'], effect: { kind: 'delete', segments: ['x'] } },
        { ...plan.actions[1], id: 'b', requires: ['a'], effect: { kind: 'delete', segments: ['y'] } },
      ],
    };
    expect(expandPrerequisites(cyclic, ['a'])).toEqual(['a', 'b']);
  });

  it('applies full/partial plans preserving identity/notes and reports illegal states', () => {
    const current = makeCurrent();
    const target = makeTarget();
    const plan = buildUpgradePlan(current, target, data, index);
    const result = applyUpgradeActions(current, target, plan, plan.actions.map((a) => a.id), data, index, { now: '2026-12-21T00:00:00Z' });
    expect(result).toMatchObject({ exact: true, errors: [], ok: true, appliedActionIds: plan.actions.map((a) => a.id) });
    expect(result.build).toMatchObject({
      id: 'build_mine', name: 'My current build', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-12-21T00:00:00Z',
      notes: 'User build notes must survive.',
    });
    expect(result.build.party.map((s) => s.id)).toEqual([0, 1, 2, 3, 4, 5].map((i) => `my_slot_${i}`));
    expect(result.build.party[0].notes).toBe('User slot note.');
    expect(result.build.party[0].nether.note).toBe('User nether note.');
    expect(current.party[0].artifact.typeId).toBeNull();
    expect(buildUpgradePlan(result.build, target, data, index).actions).toEqual([]);

    const partialCurrent = makeCurrent();
    partialCurrent.originSharedId = 'shared:old';
    const partial = applyUpgradeActions(partialCurrent, target, plan, ['slot-1-gem-0-prop-0'], data, index, { now: '2026-12-21T00:00:00Z' });
    expect(partial.exact).toBe(false);
    expect(partial.appliedActionIds).toEqual(expect.arrayContaining(['slot-1-gem-0-prop-0', 'slot-1-gem-0-tier', 'slot-1-gem-0-spell', 'slot-1-creature']));
    expect(partial.build.party[1].creatureId).toBe(creatureIds[1]);
    expect(partial.build.party[1].gems[0]).toEqual({ spellId: spellB, tier: 5, propertyIds: [propIds[1], null, null] });
    expect(partial.build.party[0].artifact.typeId).toBeNull();
    expect(partial.build).toMatchObject({ id: 'build_mine', notes: 'User build notes must survive.', originSharedId: 'shared:old' });

    const illegal = makeCurrent();
    illegal.anointments = [anointPerkId, anointPerkId];
    const illegalPlan = buildUpgradePlan(illegal, illegal, data, index);
    const illegalResult = applyUpgradeActions(illegal, illegal, illegalPlan, [], data, index, { now: '2026-12-21T00:00:00Z' });
    expect(illegalResult.ok).toBe(false);
    expect(illegalResult.errors.length).toBeGreaterThan(0);
    expect(illegalResult.build).not.toBe(illegal);
    const unknown = applyUpgradeActions(current, target, plan, ['no-such-action'], data, index, { now: '2026-12-21T00:00:00Z' });
    expect(unknown.appliedActionIds).toEqual([]);
    expect(unknown.build).toMatchObject({ id: 'build_mine', name: 'My current build' });
    expect(typeof upgradePlanSummary([]).empty).toBe('boolean');
  });
});

describe('perk order helpers', () => {
  const APOTHEOSIS = 'perk:cleric:apotheosis';
  const GREATER_HEALING = 'perk:cleric:greater-healing';
  const INNER_LIGHT = 'perk:cleric:inner-light';
  const RADIANCE = 'perk:cleric:radiance';
  const REVELATION = 'perk:cleric:revelation';
  const GUARDIAN_ANGEL = 'perk:cleric:guardian-angel';
  const BLAZING_SOUL = 'perk:hell-knight:blazing-soul';
  const clericBuild = (): Build => {
    const b = createEmptyBuild(data.meta.snapshot, 'Order test');
    b.specializationId = 'spec:cleric';
    return b;
  };
  const specOrderOf = (b: Build) => specPerks(b, data).map((p) => p.id);

  it('normalizes perk order, orders selected perks and reports pick costs', () => {
    const b = clericBuild();
    b.perkRanks = { [GREATER_HEALING]: 5, [INNER_LIGHT]: 3, [RADIANCE]: 2, [GUARDIAN_ANGEL]: 1, [REVELATION]: 0, [BLAZING_SOUL]: 1, 'perk:nope': 4 };
    b.perkOrder = [INNER_LIGHT, BLAZING_SOUL, INNER_LIGHT, REVELATION, GREATER_HEALING, 'perk:cleric:not-real', 42 as unknown as string];
    const missingOrdered = specOrderOf(b).filter((id) => id === RADIANCE || id === GUARDIAN_ANGEL);
    const normalized = normalizePerkOrder(b, data);
    expect(normalized).toEqual([INNER_LIGHT, GREATER_HEALING, ...missingOrdered]);
    expect(normalized).toEqual(normalizePerkOrder({ ...b, perkOrder: normalized }, data));
    expect(b.perkOrder).toContain('perk:cleric:not-real');
    const noSpec = createEmptyBuild(data.meta.snapshot);
    noSpec.perkOrder = [GREATER_HEALING];
    expect(normalizePerkOrder(noSpec, data)).toEqual([]);
    const badSpec = clericBuild();
    badSpec.specializationId = 'spec:nope';
    badSpec.perkRanks = { [GREATER_HEALING]: 2 };
    expect(normalizePerkOrder(badSpec, data)).toEqual([]);
    const fractional = clericBuild();
    fractional.perkRanks = { [GREATER_HEALING]: 0.4, [INNER_LIGHT]: 2.6 };
    expect(normalizePerkOrder({ ...fractional, perkOrder: [GREATER_HEALING, INNER_LIGHT] }, data)).toEqual([INNER_LIGHT]);

    const orderedBuild = clericBuild();
    orderedBuild.perkRanks = { [INNER_LIGHT]: 3, [APOTHEOSIS]: 2, [RADIANCE]: 1 };
    orderedBuild.perkOrder = [RADIANCE, INNER_LIGHT, APOTHEOSIS];
    const ordered = orderedSpecPerks(orderedBuild, data);
    expect(ordered.slice(0, 3).map((p) => p.id)).toEqual([RADIANCE, INNER_LIGHT, APOTHEOSIS]);
    expect(ordered).toHaveLength(specOrderOf(orderedBuild).length);
    expect(orderedSpecPerks(createEmptyBuild(data.meta.snapshot), data)).toEqual([]);
    const selectedBuild = clericBuild();
    selectedBuild.perkRanks = { [INNER_LIGHT]: 3, [GREATER_HEALING]: 5, [BLAZING_SOUL]: 1, [REVELATION]: 0 };
    selectedBuild.perkOrder = [GREATER_HEALING, INNER_LIGHT];
    expect(selectedPerksInOrder(selectedBuild, data)).toMatchObject([
      { perk: expect.objectContaining({ id: GREATER_HEALING, costPerRank: 4 }), rank: 5, cost: 20, orderIndex: 0 },
      { perk: expect.objectContaining({ id: INNER_LIGHT, costPerRank: 3 }), rank: 3, cost: 9, orderIndex: 1 },
    ]);
    expect(selectedPerksInOrder(createEmptyBuild(data.meta.snapshot), data)).toEqual([]);
  });

  it('maintains ranks/order and prunes order on spec switch', () => {
    let b = clericBuild();
    b = setPerkRankWithOrder(b, data, INNER_LIGHT, 2);
    b = setPerkRankWithOrder(b, data, INNER_LIGHT, 4);
    b = setPerkRankWithOrder(b, data, GREATER_HEALING, 3);
    b = setPerkRankWithOrder(b, data, RADIANCE, 1);
    expect(b.perkRanks).toEqual({ [INNER_LIGHT]: 4, [GREATER_HEALING]: 3, [RADIANCE]: 1 });
    expect(b.perkOrder).toEqual([INNER_LIGHT, GREATER_HEALING, RADIANCE]);
    expect(setPerkRankWithOrder(b, data, INNER_LIGHT, 4)).toBe(b);
    const maxed = setPerkRankWithOrder(clericBuild(), data, GREATER_HEALING, 999);
    expect(maxed.perkRanks[GREATER_HEALING]).toBe(25);
    const neg = setPerkRankWithOrder(maxed, data, GREATER_HEALING, -10);
    expect(neg.perkRanks[GREATER_HEALING]).toBeUndefined();
    expect(neg.perkOrder).toEqual([]);
    const fresh = clericBuild();
    expect(setPerkRankWithOrder(fresh, data, BLAZING_SOUL, 1)).toBe(fresh);
    expect(setPerkRankWithOrder(fresh, data, 'perk:nope', 1)).toBe(fresh);

    let r = clericBuild();
    r = addPerkRank(r, data, GREATER_HEALING, 2);
    expect(r.perkRanks[GREATER_HEALING]).toBe(2);
    expect(r.perkOrder).toEqual([GREATER_HEALING]);
    expect(addPerkRank(r, data, GREATER_HEALING, -1).perkRanks[GREATER_HEALING]).toBe(1);
    expect(addPerkRank(r, data, GREATER_HEALING, 0)).toBe(r);
    r = addPerkRank(r, data, RADIANCE, 1);
    expect(r.perkOrder).toEqual([GREATER_HEALING, RADIANCE]);
    r = removePerkRank(r, data, GREATER_HEALING);
    expect(r.perkRanks[GREATER_HEALING]).toBeUndefined();
    expect(r.perkOrder).toEqual([RADIANCE]);
    expect(removePerkRank(r, data, GREATER_HEALING)).toBe(r);

    let moved = clericBuild();
    moved.perkRanks = { [INNER_LIGHT]: 1, [GREATER_HEALING]: 1, [RADIANCE]: 1 };
    moved.perkOrder = [INNER_LIGHT, GREATER_HEALING, RADIANCE];
    moved = movePerkOrder(moved, data, GREATER_HEALING, 'up');
    expect(moved.perkOrder).toEqual([GREATER_HEALING, INNER_LIGHT, RADIANCE]);
    expect(movePerkOrder(moved, data, GREATER_HEALING, 'up')).toBe(moved);
    expect(movePerkOrder(moved, data, 'perk:nope', 'up')).toBe(moved);
    expect(movePerkOrder(moved, data, GREATER_HEALING, 'down').perkOrder).toEqual([INNER_LIGHT, GREATER_HEALING, RADIANCE]);
    expect(movePerkOrderAt(moved, data, 2, 'up').perkOrder).toEqual([GREATER_HEALING, RADIANCE, INNER_LIGHT]);
    for (const [idx, dir] of [[0, 'up'], [2, 'down'], [-1, 'up'], [1.5, 'up']] as const) expect(movePerkOrderAt(moved, data, idx, dir)).toBe(moved);
    const cleared = clearPerkOrder(moved);
    expect(cleared).not.toBe(moved);
    expect('perkOrder' in cleared).toBe(false);
    expect(clearPerkOrder(cleared)).toBe(cleared);
    const plain = clericBuild();
    expect(clearPerkOrder(plain)).toBe(plain);

    const switching = clericBuild();
    switching.perkRanks = { [GREATER_HEALING]: 5, [INNER_LIGHT]: 2 };
    switching.perkOrder = [INNER_LIGHT, GREATER_HEALING];
    switching.specializationId = 'spec:hell-knight';
    const hkPerks = data.perks.filter((p) => p.specId === 'spec:hell-knight').map((p) => p.id);
    const anotherHk = hkPerks.find((id) => id !== BLAZING_SOUL)!;
    switching.perkRanks = { ...switching.perkRanks, [BLAZING_SOUL]: 1, [anotherHk]: 1 };
    const pruned = prunePerkOrderForSpec(switching, data);
    expect(pruned.perkOrder).toEqual(specOrderOf(switching).filter((id) => id === BLAZING_SOUL || id === anotherHk));
    expect(pruned.perkOrder).not.toContain(GREATER_HEALING);
    expect(prunePerkOrderForSpec(pruned, data)).toBe(pruned);
    expect(pruned.perkRanks[GREATER_HEALING]).toBe(5);
    const empty = clericBuild();
    expect(prunePerkOrderForSpec(empty, data)).toBe(empty);
    const stale = clericBuild();
    stale.perkOrder = [GREATER_HEALING];
    expect(prunePerkOrderForSpec(stale, data).perkOrder).toEqual([]);
  });
});

describe('personality data and simulation scaling', () => {
  const creatureByName = (name: string) => data.creatures.find((x) => x.name === name)!;
  const dummyOpts = (overrides: Partial<typeof DEFAULT_SIM_OPTIONS> = {}) => ({
    ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 1, scenario: 'dummy' as const, dummy: { hp: 1_000_000_000, defense: 0 }, ...overrides,
  });
  function singleCreatureBuild(name: string): Build {
    const b = createEmptyBuild(data.meta.snapshot, 'Personality test');
    b.party[0] = { ...b.party[0], creatureId: creatureByName(name).id };
    return b;
  }

  it('loads curated personalities, normalizes ids and computes multipliers', () => {
    const rules = personalityRulesOf(data);
    expect(rules).toHaveLength(20);
    expect(new Set(rules.map((r) => r.id)).size).toBe(20);
    expect(new Set(rules.map((r) => r.name)).size).toBe(20);
    const stats = new Set(['health', 'attack', 'intelligence', 'defense', 'speed']);
    for (const r of rules) {
      expect(stats.has(r.boostStat) && stats.has(r.penaltyStat)).toBe(true);
      expect(r.boostStat).not.toBe(r.penaltyStat);
      expect(r.id.startsWith('personality:')).toBe(true);
    }
    expect(personalityRuleOf(data, 'personality:lazy')).toMatchObject({ name: 'Lazy', boostStat: 'health', penaltyStat: 'attack' });
    expect(personalityRuleOf(data, 'personality:timid')).toMatchObject({ name: 'Timid', boostStat: 'speed', penaltyStat: 'defense' });
    const text = personalityEffectText(personalityRuleOf(data, 'personality:lazy')!);
    expect(text).toContain('+40% Health growth');
    expect(text).toContain('20% Attack growth');
    expect(normalizePersonalityId(' personality:brave ', data)).toBe('personality:brave');
    for (const bad of ['personality:not-real', '', null, 7]) expect(normalizePersonalityId(bad, data)).toBeUndefined();

    const b = singleCreatureBuild('Aegis Angel');
    b.party[0].personality = 'personality:not-real';
    expect('personality' in normalizeBuildGems(b, data, index).party[0]).toBe(false);
    expect(validateBuild(b, data, index).some((i) => i.id === 'slot-1-personality-bad' && i.severity === 'error')).toBe(true);
    b.party[0].personality = ' personality:lazy ';
    expect(normalizeBuildGems(b, data, index).party[0].personality).toBe('personality:lazy');
    expect(validateBuild(b, data, index).some((i) => i.id === 'slot-1-personality-bad')).toBe(false);

    const base = { health: 50, attack: 20, intelligence: 20, defense: 20, speed: 20 };
    const lazy = { boostStat: 'health' as const, penaltyStat: 'attack' as const };
    const neutral = personalityMultipliers(base, 'Chaos', false, lazy);
    expect(neutral.health).toBeCloseTo(0.4, 6);
    expect(neutral.attack).toBeCloseTo(0.2, 6);
    expect(neutral.intelligence).toBeCloseTo(0.3, 6);
    const bravado = personalityMultipliers(base, 'Chaos', false, lazy, 100);
    expect(bravado.health).toBeCloseTo(0.5, 6);
    expect(bravado.attack).toBeCloseTo(0.1, 6);
    const calumnier = personalityMultipliers(base, 'Chaos', false, lazy, 3);
    expect(calumnier.health).toBeCloseTo(0.403, 6);
    expect(calumnier.attack).toBeCloseTo(0.197, 6);
  });

  it('scales explicit/fused slots, keeps enemies neutral and applies False Bravado/Calumnier', () => {
    const b = singleCreatureBuild('Aegis Angel');
    const raw = creatureByName('Aegis Angel').baseStats!;
    b.party[0].personality = 'personality:lazy';
    const optimalOn = deriveParty(b, data, index, dummyOpts({ baseline: { ...DEFAULT_SIM_OPTIONS.baseline, personality: true } })).allies[0];
    const optimalOff = deriveParty(b, data, index, dummyOpts({ baseline: { ...DEFAULT_SIM_OPTIONS.baseline, personality: false } })).allies[0];
    const expected = {
      health: Math.round(100 * raw.health * 0.4), attack: Math.round(100 * raw.attack * 0.2),
      intelligence: Math.round(100 * raw.intelligence * 0.3), defense: Math.round(100 * raw.defense * 0.3), speed: Math.round(100 * raw.speed * 0.3),
    };
    expect(optimalOn.stats).toEqual(expected);
    expect(optimalOff.stats).toEqual(expected);
    const unset = singleCreatureBuild('Aegis Angel');
    const unsetOn = deriveParty(unset, data, index, dummyOpts({ baseline: { ...DEFAULT_SIM_OPTIONS.baseline, personality: true } })).allies[0];
    const unsetOff = deriveParty(unset, data, index, dummyOpts({ baseline: { ...DEFAULT_SIM_OPTIONS.baseline, personality: false } })).allies[0];
    expect(unsetOn.stats.health).toBe(Math.round(100 * raw.health * 0.4));
    expect(unsetOff.stats.health).toBe(Math.round(100 * raw.health * 0.3));
    expect(optimalOn.stats).not.toEqual(unsetOn.stats);

    const fused = singleCreatureBuild('Aegis Angel');
    const partner = creatureByName('Smoke Devil').baseStats!;
    fused.party[0].fusionId = creatureByName('Smoke Devil').id;
    fused.party[0].personality = 'personality:brutal';
    const ally = deriveParty(fused, data, index, dummyOpts()).allies[0];
    const avg = (k: 'health' | 'attack' | 'intelligence' | 'defense' | 'speed') => Math.floor((raw[k] + partner[k]) / 2);
    expect(ally.stats.attack).toBe(Math.round(100 * avg('attack') * 0.4));
    expect(ally.stats.intelligence).toBe(Math.round(100 * avg('intelligence') * 0.2));
    expect(ally.stats.health).toBe(Math.round(100 * avg('health') * 0.3));

    const scenario = data.scenarios.scenarios.find((s) => s.category === 'realm') ?? data.scenarios.scenarios[0];
    const enemyOn = deriveParty(b, data, index, dummyOpts({ scenario: 'library', scenarioId: scenario.id, baseline: { ...DEFAULT_SIM_OPTIONS.baseline, personality: true } }));
    const enemyOff = deriveParty(b, data, index, dummyOpts({ scenario: 'library', scenarioId: scenario.id, baseline: { ...DEFAULT_SIM_OPTIONS.baseline, personality: false } }));
    expect(enemyOn.enemyTemplates.length).toBeGreaterThan(0);
    expect(enemyOn.enemyTemplates[0].stats).toEqual(enemyOff.enemyTemplates[0].stats);

    const bravadoBuild = singleCreatureBuild('Calumnier Fop');
    bravadoBuild.party[0].personality = 'personality:lazy';
    expect(partyPersonalityBenefitPct(bravadoBuild, index)).toBe(100);
    const calumnierRaw = creatureByName('Calumnier Fop').baseStats!;
    const bravadoAlly = deriveParty(bravadoBuild, data, index, dummyOpts()).allies[0];
    expect(bravadoAlly.stats.health).toBe(Math.round(100 * calumnierRaw.health * 0.5));
    expect(bravadoAlly.stats.attack).toBe(Math.round(100 * calumnierRaw.attack * 0.1));
    const cardsBuild = singleCreatureBuild('Aegis Angel');
    cardsBuild.party[0].personality = 'personality:lazy';
    cardsBuild.cardTargets = { 'cardset:calumnier': 3 };
    expect(partyPersonalityBenefitPct(cardsBuild, index)).toBe(9);
    const aegis = creatureByName('Aegis Angel').baseStats!;
    const cardAlly = deriveParty(cardsBuild, data, index, dummyOpts()).allies[0];
    expect(cardAlly.stats.health).toBe(Math.round(100 * aegis.health * 0.409));
    expect(cardAlly.stats.attack).toBe(Math.round(100 * aegis.attack * 0.191));
    const quickOn = evaluateQuick(bravadoBuild, data, index, dummyOpts({ baseline: { ...DEFAULT_SIM_OPTIONS.baseline, personality: false } }));
    expect(quickOn.derived.allies[0].stats.health).toBe(Math.round(100 * calumnierRaw.health * 0.5));
  });
});

describe('data shard loading without Atlas guides', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('requests only the 15 live shards and exposes no guide index', async () => {
    const requested: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: unknown) => {
      const url = String(input);
      requested.push(url);
      const match = /data\/([A-Za-z0-9]+)\.json$/.exec(url);
      if (!match) return { ok: false, status: 404, json: async () => ({}) };
      // @ts-ignore -- @types/node is not installed; Vitest runs tests in Node.
      const fs = await import('node:fs');
      const text = fs.readFileSync(new URL(`../../public/data/${match[1]}.json`, import.meta.url), 'utf8');
      return { ok: true, status: 200, json: async () => JSON.parse(text) };
    }));
    const loaded = await loadAppData('http://localhost/');
    expect(requested.some((u) => /atlasGuides\.json$/.test(u))).toBe(false);
    expect('atlasGuides' in (loaded as unknown as Record<string, unknown>)).toBe(false);
    expect('atlasGuideById' in buildIndexes(loaded)).toBe(false);
    expect(Object.keys(loaded).sort()).toEqual([
      'artifactMods', 'cards', 'creatures', 'gemProps', 'materials', 'meta', 'perks', 'reference', 'relics',
      'rules', 'scenarios', 'sharedBuilds', 'specs', 'spells', 'traits',
    ]);
  });
});

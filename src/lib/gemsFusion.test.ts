import { describe, expect, it } from 'vitest';
import { applyAdviceFix } from './advisor/fixes';
import { buildStaticAdvice } from './advisor/rules';
import { createEmptyBuild, makeEmptyGem, normalizeBuildGems, syncGemSlots, validateBuild, createEmptySlot, makeEmptyArtifact, makeEmptyNether } from './build';
import { encodeBuild, decodeBuild } from './codec';
import {
  FUSION_PAIR_COUNT, addRosterCreature, assignSeat, clearSeat, computeFusionApply, createFusionDraft,
  draftDiffSummary, fusionPreview, moveOrSwapSeat, pairInOrder, removeRosterCreature, seatCounts, swapPairRoles,
  validateFusionDraft,
} from './fusionPlan';
import type { FusionDraft } from './fusionPlan';
import { creatureGemCapacity, gemClassPermission, gemSlotLimit, isUnfusedRecommended, fusionAdviceForSlot } from './gems';
import { applyUpgradeActions, buildUpgradePlan, expandPrerequisites } from './progression';
import type { Build, GemPlan, PartySlot } from './types';
import { testEnv } from './advisor/testFixtures';

const { data, index } = testEnv();

const ANIMATUS = 'creature:animatus';
const AEGIS = 'creature:aegis-angel';
const CERBERUS = 'creature:ashmouth-cerberus';
const PRISMAGICIAN = 'creature:prismagician';
const STRIKER = 'creature:mireling-striker';
const GUARDIAN = 'creature:benthic-guardian';
const SHAPESHIFTER_A = 'creature:chaos-shapeshifter';
const SHAPESHIFTER_B = 'creature:life-shapeshifter';
const DUMPLING_A = 'creature:dumpling';
const DUMPLING_B = 'creature:king-dumpling';
const SMOKE = 'creature:smoke-devil';
const DIAMOND = 'creature:diamond-paragon';
const ASURA = 'creature:asura-blooddrinker';
const BESIEGED = 'creature:besieged-beast';
const HEALING = 'spell:healing';
const CHAOS_BOLT = 'spell:chaos-bolt';
const SWAP_LIFE = 'gemprop:swaplife';
const SWAP_CHAOS = 'gemprop:swapchaos';
const GEM_SLOT_MOD = 'artmod:spellgemslots';
const GRAY_MATTER = 'perk:animator:gray-matter';
const ENDOWMENT = 'perk:animator:endowment';
const EXPANDED_MIND = 'perk:evoker:expanded-mind';
const SOVEREIGNTY = 'perk:druid:sovereignty';
const TASTE = 'perk:unassigned:taste-for-treasure';
const ADEPT = 'trait:adept-wizarding';
const SPELL_TAP = 'trait:spell-tap';
const PRISMAGIC = 'trait:prismagic';
const CONDUIT = 'trait:conduit-strike';
const SHAPESHIFTER_MASTER = 'trait:master-of-shapeshifters';
const PUDDING = 'trait:proof-is-in-the-pudding';
const HAND_TRAIT = 'trait:hand-of-light';
const DIAMOND_TRAIT = 'trait:diamond-attunement';
const LORD_TRAIT = 'trait:lord-of-the-castle';
const HEALTH_MOD = data.artifactMods.find((m) => m.key === 'HEALTH')!.id;
const ARBITER = data.relics.find((r) => r.name === 'Arbiter')!.id;

function build(): Build {
  return createEmptyBuild(data.meta.snapshot, 'Gem capacity test');
}
function withCreatures(b: Build, ids: (string | null)[]): Build {
  ids.forEach((id, i) => { b.party[i]!.creatureId = id; });
  return b;
}
function gems(n: number, template = makeEmptyGem()) {
  return Array.from({ length: n }, () => ({ ...template, propertyIds: [...template.propertyIds] }));
}
const errors = (b: Build) => validateBuild(b, data, index).filter((i) => i.severity === 'error');
const warnings = (b: Build) => validateBuild(b, data, index).filter((i) => i.severity === 'warning');
function gem(overrides: Partial<GemPlan> = {}): GemPlan {
  return { ...makeEmptyGem(), ...overrides };
}
function buildWith(primary: string | null = AEGIS, partner: string | null = null): Build {
  const b = createEmptyBuild(data.meta.snapshot, 'Fusion test');
  b.specializationId = 'spec:cleric';
  b.party[0].creatureId = primary;
  b.party[0].fusionId = partner;
  return b;
}
function emptyDraft(): FusionDraft {
  return createFusionDraft(createEmptyBuild(data.meta.snapshot), data);
}
function draftWithPairs(pairs: Array<[string | null, string | null]>): FusionDraft {
  return {
    ...emptyDraft(),
    pairs: Array.from({ length: FUSION_PAIR_COUNT }, (_, i) => ({ primary: pairs[i]?.[0] ?? null, partner: pairs[i]?.[1] ?? null })),
  };
}
function baseBuildPartial(): Build {
  const b = createEmptyBuild(data.meta.snapshot);
  b.party = [{ ...createEmptySlot(), creatureId: AEGIS }];
  return b;
}

describe('creatureGemCapacity', () => {
  it('derives capacity from base, perk, trait, manual and Nether sources', () => {
    expect(creatureGemCapacity(withCreatures(build(), [AEGIS]), 0, data, index)).toMatchObject({ base: 3, bonus: 0, max: 3 });
    expect(creatureGemCapacity(withCreatures(build(), [AEGIS]), 0, data, index).sources[0]).toMatchObject({ id: 'base', active: true, value: 3 });

    const animator = withCreatures(build(), [ANIMATUS, AEGIS]);
    animator.specializationId = 'spec:animator';
    animator.perkRanks[GRAY_MATTER] = 2;
    const cap = creatureGemCapacity(animator, 0, data, index);
    expect(cap).toMatchObject({ base: 3, bonus: 2, max: 5 });
    expect(cap.sources.find((s) => s.id === GRAY_MATTER)).toMatchObject({ active: true, value: 2 });
    expect(creatureGemCapacity(animator, 1, data, index)).toMatchObject({ base: 3, bonus: 0, max: 3 });

    const evoker = withCreatures(build(), [AEGIS, SMOKE]);
    evoker.specializationId = 'spec:evoker';
    evoker.perkRanks[EXPANDED_MIND] = 3;
    expect(gemSlotLimit(evoker, 0, data, index)).toBe(6);
    expect(gemSlotLimit(evoker, 1, data, index)).toBe(6);
    const anointed = withCreatures(build(), [AEGIS]);
    anointed.anointments = [EXPANDED_MIND];
    expect(gemSlotLimit(anointed, 0, data, index)).toBe(4);
    const gmAnointed = withCreatures(build(), [ANIMATUS, AEGIS]);
    gmAnointed.anointments = [GRAY_MATTER];
    expect(gemSlotLimit(gmAnointed, 0, data, index)).toBe(4);
    expect(gemSlotLimit(gmAnointed, 1, data, index)).toBe(3);

    const druid = withCreatures(build(), [ANIMATUS, AEGIS, SMOKE, PRISMAGICIAN]);
    druid.specializationId = 'spec:druid';
    druid.perkRanks[SOVEREIGNTY] = 1;
    expect(gemSlotLimit(druid, 0, data, index)).toBe(5);
    const fullDruid = withCreatures(build(), [ANIMATUS, AEGIS, SMOKE, PRISMAGICIAN, CERBERUS, STRIKER]);
    fullDruid.specializationId = 'spec:druid';
    fullDruid.perkRanks[SOVEREIGNTY] = 1;
    expect(gemSlotLimit(fullDruid, 0, data, index)).toBe(3);
    const mermaid = withCreatures(build(), [GUARDIAN, AEGIS]);
    mermaid.specializationId = 'spec:mermaid';
    mermaid.perkRanks[TASTE] = 1;
    expect(gemSlotLimit(mermaid, 0, data, index)).toBe(8);
    expect(gemSlotLimit(mermaid, 1, data, index)).toBe(3);

    const traitHolder = withCreatures(build(), [CERBERUS, AEGIS]);
    expect(gemSlotLimit(traitHolder, 0, data, index)).toBe(6);
    expect(gemSlotLimit(traitHolder, 1, data, index)).toBe(3);
    const prism = withCreatures(build(), [PRISMAGICIAN, AEGIS]);
    expect(gemSlotLimit(prism, 0, data, index)).toBe(6);
    expect(gemSlotLimit(prism, 1, data, index)).toBe(3);
    const adept = withCreatures(build(), [AEGIS, SMOKE]);
    adept.party[1].artifactTraitId = ADEPT;
    expect(gemSlotLimit(adept, 0, data, index)).toBe(4);
    expect(gemSlotLimit(adept, 1, data, index)).toBe(4);
    adept.party[0].artifactTraitId = ADEPT;
    expect(gemSlotLimit(adept, 0, data, index)).toBe(4);
    expect(gemSlotLimit(withCreatures(build(), [STRIKER, AEGIS, SMOKE]), 0, data, index)).toBe(5);
    const shifters = withCreatures(build(), [SHAPESHIFTER_A, SHAPESHIFTER_B, AEGIS]);
    shifters.party[0].artifactTraitId = SHAPESHIFTER_MASTER;
    expect(gemSlotLimit(shifters, 0, data, index)).toBe(5);
    expect(gemSlotLimit(shifters, 2, data, index)).toBe(3);
    const dumplings = withCreatures(build(), [DUMPLING_A, DUMPLING_B, AEGIS]);
    dumplings.party[0].artifactTraitId = PUDDING;
    expect(gemSlotLimit(dumplings, 0, data, index)).toBe(5);
    expect(gemSlotLimit(dumplings, 2, data, index)).toBe(3);

    const manual = withCreatures(build(), [AEGIS]);
    manual.party[0].gemSlotBonus = 2;
    expect(creatureGemCapacity(manual, 0, data, index).sources.find((s) => s.id === 'manual:gem-slots'))
      .toMatchObject({ kind: 'manual', label: 'Manual slots', value: 2, active: true });
    manual.party[0].gemSlotBonus = 0;
    expect(creatureGemCapacity(manual, 0, data, index).sources.some((s) => s.kind === 'manual')).toBe(false);
    manual.party[0].gemSlotBonus = 99;
    expect(creatureGemCapacity(manual, 0, data, index)).toMatchObject({ base: 3, bonus: 8, max: 11 });
  });

});

describe('capacity validation and codec normalization', () => {
  it('validates overflow, trims illegal extra gems and preserves legal capacity across codec', () => {
    const b = withCreatures(build(), [ANIMATUS, AEGIS]);
    b.specializationId = 'spec:animator';
    b.perkRanks[GRAY_MATTER] = 1;
    b.party[0].gems = gems(4);
    b.party[1].gems = gems(4);
    const issues = validateBuild(b, data, index);
    expect(issues.some((i) => i.id === 'slot-1-gems-overflow')).toBe(false);
    expect(issues.find((i) => i.id === 'slot-2-gems-overflow')).toBeTruthy();
    const trim = applyAdviceFix(b, data, { type: 'trim-overflow-gems', slotIndex: 1 });
    expect(trim.changed).toBe(true);
    expect(trim.build.party[1].gems).toHaveLength(3);
    expect(trim.build.party[0].gems).toHaveLength(4);
    const noPerk = withCreatures(build(), [ANIMATUS]);
    noPerk.party[0].gems = gems(4);
    expect(errors(noPerk).some((i) => i.id === 'slot-1-gems-overflow')).toBe(true);

    const evoker = withCreatures(build(), [AEGIS]);
    evoker.specializationId = 'spec:evoker';
    evoker.perkRanks[EXPANDED_MIND] = 1;
    evoker.party[0].gems = gems(4);
    expect(errors(evoker)).toEqual([]);
    expect(creatureGemCapacity(evoker, 0, data, index).sources.find((s) => s.id === EXPANDED_MIND)).toMatchObject({ active: true, value: 1 });

    const normalized = withCreatures(build(), [ANIMATUS]);
    normalized.specializationId = 'spec:animator';
    normalized.perkRanks[GRAY_MATTER] = 2;
    normalized.party[0].gems = gems(5);
    expect(normalizeBuildGems(normalized, data, index).party[0].gems).toHaveLength(5);
    normalized.party[0].gems = gems(7);
    expect(normalizeBuildGems(normalized, data, index).party[0].gems).toHaveLength(5);

    const manual = withCreatures(build(), [AEGIS]);
    manual.party[0].gemSlotBonus = 1;
    manual.party[0].gems = gems(4);
    expect(errors(manual)).toEqual([]);
    expect(applyAdviceFix(manual, data, { type: 'trim-overflow-gems', slotIndex: 0 }).changed).toBe(false);
    manual.party[0].gemSlotBonus = 0;
    expect(errors(manual).find((i) => i.id === 'slot-1-gems-overflow')!.message).toContain('3 slots are available');
    const fix = applyAdviceFix(manual, data, { type: 'trim-overflow-gems', slotIndex: 0 });
    expect(fix.changed).toBe(true);
    expect(fix.build.party[0].gems).toHaveLength(3);
    for (const bad of [9, -1, 1.5, '2' as unknown as number]) {
      const invalid = withCreatures(build(), [AEGIS]);
      invalid.party[0].gemSlotBonus = bad;
      expect(errors(invalid).some((i) => i.id === 'slot-1-gem-slot-bonus'), String(bad)).toBe(true);
    }

    const editedBase = withCreatures(build(), [AEGIS]);
    editedBase.specializationId = 'spec:animator';
    editedBase.perkRanks[GRAY_MATTER] = 1;
    const synced = syncGemSlots({ ...editedBase.party[0], creatureId: ANIMATUS }, data, index, true, editedBase, 0);
    expect(synced.gems).toHaveLength(4);
    editedBase.party[0] = synced;
    expect(errors(editedBase)).toEqual([]);
    expect(syncGemSlots({ ...editedBase.party[0], creatureId: AEGIS }, data, index, true, editedBase, 0).gems).toHaveLength(4);

    const legal = withCreatures(build(), [ANIMATUS]);
    legal.specializationId = 'spec:animator';
    legal.perkRanks[GRAY_MATTER] = 2;
    legal.party[0].gems = gems(5);
    expect(decodeBuild(encodeBuild(legal), data, index).build!.party[0].gems).toHaveLength(5);
    const illegal = withCreatures(build(), [AEGIS]);
    illegal.party[0].gems = gems(5);
    expect(decodeBuild(encodeBuild(illegal), data, index).build!.party[0].gems).toHaveLength(3);
    const manualDecoded = withCreatures(build(), [AEGIS]);
    manualDecoded.party[0].gemSlotBonus = 2;
    manualDecoded.party[0].gems = gems(5);
    const decodedManual = decodeBuild(encodeBuild(manualDecoded), data, index).build!;
    expect(decodedManual.party[0]).toMatchObject({ gemSlotBonus: 2 });
    expect(decodedManual.party[0].gems).toHaveLength(5);
  });
});

describe('gem class permissions and fusion advice', () => {
  it('honors masteries, class swaps and advisor fixes consistently', () => {
    const make = () => {
      const b = withCreatures(build(), [AEGIS]);
      b.party[0].gems[0] = { spellId: CHAOS_BOLT, tier: 1, propertyIds: [null, null, null] };
      return b;
    };
    const plain = make();
    expect(warnings(plain).some((i) => i.id === 'slot-1-gem-class-0')).toBe(true);
    expect(gemClassPermission(plain, 0, index.spellById.get(CHAOS_BOLT)!, data, index, plain.party[0].gems[0]).allowed).toBe(false);
    const mastery = make();
    mastery.specializationId = 'spec:evoker';
    mastery.perkRanks['perk:evoker:chaos-mastery'] = 1;
    expect(warnings(mastery).some((i) => i.id === 'slot-1-gem-class-0')).toBe(false);
    expect(gemClassPermission(mastery, 0, index.spellById.get(CHAOS_BOLT)!, data, index, mastery.party[0].gems[0]).sources[0]).toContain('Chaos Mastery');
    const pandora = make();
    pandora.party[0].artifactTraitId = 'trait:pandora';
    expect(warnings(pandora).some((i) => i.id === 'slot-1-gem-class-0')).toBe(false);
    const prismagic = withCreatures(build(), [PRISMAGICIAN]);
    prismagic.party[0].gems[0] = { spellId: HEALING, tier: 1, propertyIds: [null, null, null] };
    expect(warnings(prismagic).some((i) => i.id === 'slot-1-gem-class-0')).toBe(false);
    const swapped = make();
    swapped.party[0].gems[0].propertyIds[0] = SWAP_LIFE;
    expect(warnings(swapped).some((i) => i.id === 'slot-1-gem-class-0')).toBe(false);

    const makeProps = (props: (string | null)[]) => {
      const b = withCreatures(build(), [AEGIS]);
      b.party[0].gems[0] = { spellId: CHAOS_BOLT, tier: 10, propertyIds: props };
      return b;
    };
    const lifeLast = makeProps([SWAP_CHAOS, SWAP_LIFE, null]);
    expect(gemClassPermission(lifeLast, 0, index.spellById.get(CHAOS_BOLT)!, data, index, lifeLast.party[0].gems[0]).allowed).toBe(true);
    expect(warnings(lifeLast).some((i) => i.id === 'slot-1-gem-class-0')).toBe(false);
    const chaosLast = makeProps([SWAP_LIFE, SWAP_CHAOS, null]);
    expect(gemClassPermission(chaosLast, 0, index.spellById.get(CHAOS_BOLT)!, data, index, chaosLast.party[0].gems[0]).allowed).toBe(false);
    expect(warnings(chaosLast).some((i) => i.id === 'slot-1-gem-class-0')).toBe(true);

    const advised = withCreatures(build(), [AEGIS]);
    advised.specializationId = 'spec:evoker';
    advised.perkRanks['perk:evoker:life-mastery'] = 1;
    advised.party[0].gems[0] = { spellId: CHAOS_BOLT, tier: 1, propertyIds: [null, null, null] };
    expect(buildStaticAdvice(advised, data, index).some((i) => i.id === 'fix:gem-class:0:0')).toBe(true);
    advised.perkRanks['perk:evoker:life-mastery'] = 0;
    advised.perkRanks['perk:evoker:chaos-mastery'] = 1;
    expect(buildStaticAdvice(advised, data, index).some((i) => i.id === 'fix:gem-class:0:0')).toBe(false);
  });

});

describe('no-stack advice and upgrade plan prerequisites', () => {
  it('distinguishes holder-only from party-wide no-stack traits', () => {
    const b = withCreatures(build(), [CERBERUS, AEGIS]);
    b.party[1].artifactTraitId = SPELL_TAP;
    expect(gemSlotLimit(b, 0, data, index)).toBe(6);
    expect(gemSlotLimit(b, 1, data, index)).toBe(6);
    const items = buildStaticAdvice(b, data, index);
    expect(items.some((i) => i.id === `fix:nostack:${SPELL_TAP}`)).toBe(false);
    const adept = withCreatures(build(), [AEGIS, SMOKE]);
    adept.party[0].artifactTraitId = ADEPT;
    adept.party[1].artifactTraitId = ADEPT;
    expect(buildStaticAdvice(adept, data, index).some((i) => i.id === `fix:nostack:${ADEPT}`)).toBe(true);

    const sameCreature = withCreatures(build(), [CERBERUS]);
    sameCreature.party[0].artifactTraitId = SPELL_TAP;
    expect(validateBuild(sameCreature, data, index).some((i) => i.id === `slot-1-trait-stack-${SPELL_TAP}`)).toBe(true);
    expect(buildStaticAdvice(sameCreature, data, index).some((i) => i.id === `fix:nostack-slot:${SPELL_TAP}:0`)).toBe(true);
  });

  it('requires spec/perk/trait/manual/anointment prerequisites before opening extra gem slots', () => {
    const current = build();
    const target = withCreatures(build(), [ANIMATUS]);
    target.specializationId = 'spec:animator';
    target.perkRanks[GRAY_MATTER] = 2;
    target.party[0].gems = gems(5);
    const plan = buildUpgradePlan(current, target, data, index);
    const lengthAction = plan.actions.find((a) => a.id === 'slot-0-gems-length')!;
    expect(lengthAction.requires).toEqual(expect.arrayContaining(['specialization', `perk-rank:${GRAY_MATTER}`]));
    expect(expandPrerequisites(plan, ['slot-0-gems-length'])).toEqual(expect.arrayContaining(['specialization', `perk-rank:${GRAY_MATTER}`, 'slot-0-creature']));
    const applied = applyUpgradeActions(current, target, plan, ['slot-0-gems-length'], data, index);
    expect(applied.ok).toBe(true);
    expect(applied.build.party[0].gems).toHaveLength(5);
    expect(validateBuild(applied.build, data, index).filter((i) => i.severity === 'error')).toEqual([]);

    const artCur = withCreatures(build(), [AEGIS]);
    artCur.party[0].artifact.tier = 15;
    artCur.party[0].gems = gems(3);
    const artTgt = withCreatures(build(), [AEGIS]);
    artTgt.party[0].artifact.tier = 15;
    artTgt.party[0].artifactTraitId = ADEPT;
    artTgt.party[0].gems = gems(4);
    artTgt.party[0].gems[3] = { spellId: HEALING, tier: 1, propertyIds: [null, null, null] };
    const artPlan = buildUpgradePlan(artCur, artTgt, data, index);
    expect(artPlan.actions.find((a) => a.id === 'slot-0-gems-length')!.requires).toContain('slot-0-artifact-trait');
    expect(artPlan.actions.find((a) => a.id === 'slot-0-gem-3-spell')!.requires).toContain('slot-0-artifact-trait');
    expect(expandPrerequisites(artPlan, ['slot-0-gems-length'])).toContain('slot-0-artifact-trait');

    const netherCur = withCreatures(build(), [AEGIS, CERBERUS]);
    netherCur.party[1].artifact.tier = 50;
    netherCur.party[1].artifact.extraUpgrade = true;
    netherCur.party[1].nether = { ...netherCur.party[1].nether, enabled: true };
    const netherTgt = withCreatures(build(), [AEGIS, CERBERUS]);
    netherTgt.party[1].artifact.tier = 50;
    netherTgt.party[1].artifact.extraUpgrade = true;
    netherTgt.party[1].nether = { ...netherTgt.party[1].nether, enabled: true, traitIds: [ADEPT, null, null] };
    netherTgt.party[0].gems = gems(4);
    const netherPlan = buildUpgradePlan(netherCur, netherTgt, data, index);
    expect(netherPlan.actions.find((a) => a.id === 'slot-0-gems-length')!.requires).toContain('slot-1-nether-trait-0');
    expect(expandPrerequisites(netherPlan, ['slot-0-gems-length'])).toContain('slot-1-nether-trait-0');
    expect(applyUpgradeActions(netherCur, netherTgt, netherPlan, ['slot-0-gems-length'], data, index).ok).toBe(true);

    const manualCurrent = withCreatures(build(), [AEGIS]);
    const manualTarget = withCreatures(build(), [AEGIS]);
    manualTarget.party[0].gemSlotBonus = 1;
    manualTarget.party[0].gems[3] = { spellId: HEALING, tier: 1, propertyIds: [null, null, null] };
    const manualPlan = buildUpgradePlan(manualCurrent, manualTarget, data, index);
    expect(manualPlan.actions.find((a) => a.id === 'slot-0-gem-manual-slots')).toMatchObject({ category: 'gem-slots' });
    expect(manualPlan.actions.find((a) => a.id === 'slot-0-gem-3-spell')!.requires).toContain('slot-0-gem-manual-slots');
    const manualApplied = applyUpgradeActions(manualCurrent, manualTarget, manualPlan, manualPlan.actions.map((a) => a.id), data, index);
    expect(manualApplied).toMatchObject({ ok: true, exact: true });
    expect(manualApplied.build.party[0].gems).toHaveLength(4);

    const anointCurrent = withCreatures(build(), [AEGIS]);
    const anointTarget = withCreatures(build(), [AEGIS]);
    anointTarget.specializationId = 'spec:evoker';
    anointTarget.anointments = [EXPANDED_MIND];
    anointTarget.party[0].gems = gems(4);
    const anointPlan = buildUpgradePlan(anointCurrent, anointTarget, data, index);
    const anointLength = anointPlan.actions.find((a) => a.id === 'slot-0-gems-length')!;
    expect(anointLength.requires).toContain(`anointment-add:${EXPANDED_MIND}`);
    expect(anointLength.requires).not.toContain('specialization');
  });
});

describe('fusion draft roster and seat assignment', () => {
  it('prefills six anchored pairs, keeps an empty roster and counts seats/roster duplicates', () => {
    const b = buildWith(AEGIS, SMOKE);
    b.party[2].creatureId = ASURA;
    b.party[4].fusionId = DIAMOND;
    const before = structuredClone(b);
    const draft = createFusionDraft(b, data);
    expect(draft.pairs).toHaveLength(FUSION_PAIR_COUNT);
    expect(draft.pairs[0]).toEqual({ primary: AEGIS, partner: SMOKE });
    expect(draft.pairs[2]).toEqual({ primary: ASURA, partner: null });
    expect(draft.pairs[4]).toEqual({ primary: null, partner: DIAMOND });
    expect(draft.roster).toEqual([]);
    expect(b).toEqual(before);
    const partialDraft = createFusionDraft(baseBuildPartial(), data);
    expect(partialDraft.pairs).toHaveLength(6);
    expect(partialDraft.pairs[0]).toEqual({ primary: AEGIS, partner: null });
    expect(partialDraft.pairs[5]).toEqual({ primary: null, partner: null });

    const d0 = emptyDraft();
    const d4 = addRosterCreature(addRosterCreature(addRosterCreature(addRosterCreature(d0, AEGIS), AEGIS), SMOKE), AEGIS);
    expect(d0.roster).toEqual([]);
    expect(d4.roster).toEqual([AEGIS, AEGIS, SMOKE, AEGIS]);
    expect(addRosterCreature(d4, '   ')).toBe(d4);
    expect(removeRosterCreature(d4, AEGIS).roster).toEqual([AEGIS, SMOKE, AEGIS]);
    expect(removeRosterCreature(d4, AEGIS, 1).roster).toEqual([AEGIS, SMOKE, AEGIS]);
    expect(removeRosterCreature(d4, AEGIS, 5)).toBe(d4);
    expect(removeRosterCreature(d4, ASURA)).toBe(d4);
    expect(removeRosterCreature(d4, 2).roster).toEqual([AEGIS, AEGIS, AEGIS]);
    expect(removeRosterCreature(d4, 99)).toBe(d4);
    const raw: FusionDraft = {
      ...draftWithPairs([[AEGIS, SMOKE], [AEGIS, DIAMOND], [ASURA, SMOKE], [AEGIS, AEGIS]]),
      roster: [AEGIS, ASURA],
    };
    expect(seatCounts(raw)).toEqual({ [AEGIS]: 4, [SMOKE]: 2, [DIAMOND]: 1, [ASURA]: 1 });
    expect(seatCounts(emptyDraft())).toEqual({});
  });

  it('assigns seats with swap notices, blocks collisions/orphans and clears safely', () => {
    const draft0 = emptyDraft();
    const r1 = assignSeat(draft0, 0, 'primary', AEGIS, data);
    expect(r1).toMatchObject({ changed: true, blocked: false });
    expect(r1.draft.pairs[0]).toEqual({ primary: AEGIS, partner: null });
    expect(draft0.pairs[0]).toEqual({ primary: null, partner: null });
    const r2 = assignSeat(r1.draft, 0, 'partner', SMOKE, data);
    expect(r2.draft.pairs[0]).toEqual({ primary: AEGIS, partner: SMOKE });
    expect(r1.draft.pairs[0].partner).toBeNull();
    expect(assignSeat(r2.draft, 0, 'primary', ASURA, data).draft.pairs[0]).toEqual({ primary: ASURA, partner: SMOKE });
    expect(assignSeat(r2.draft, 0, 'partner', DIAMOND, data).draft.pairs[0]).toEqual({ primary: AEGIS, partner: DIAMOND });
    expect(assignSeat(r2.draft, 0, 'primary', AEGIS, data)).toMatchObject({ changed: false, blocked: false });
    expect(assignSeat(r2.draft, 0, 'primary', AEGIS, data).draft).toBe(r2.draft);

    const draft = draftWithPairs([[AEGIS, SMOKE]]);
    const swapped = assignSeat(draft, 0, 'primary', SMOKE, data);
    expect(swapped).toMatchObject({ changed: true, blocked: false, autoSwapped: true });
    expect(swapped.notice).toContain('Smoke Devil');
    expect(swapped.notice).toContain('Aegis Angel');
    expect(swapped.draft.pairs[0]).toEqual({ primary: SMOKE, partner: AEGIS });
    expect(draft.pairs[0]).toEqual({ primary: AEGIS, partner: SMOKE });
    const orphan = draftWithPairs([[null, SMOKE]]);
    const fixed = assignSeat(orphan, 0, 'primary', SMOKE, data);
    expect(fixed).toMatchObject({ changed: true, autoSwapped: true });
    expect(fixed.draft.pairs[0]).toEqual({ primary: SMOKE, partner: null });

    const blocked = assignSeat(draft, 0, 'partner', AEGIS, data);
    expect(blocked).toMatchObject({ changed: false, blocked: true, code: 'partner-collision', canSwapRoles: true });
    expect(blocked.draft).toBe(draft);
    expect(blocked.notice).toContain('Swap roles');
    expect(swapPairRoles(blocked.draft, 0).pairs[0]).toEqual({ primary: SMOKE, partner: AEGIS });
    const single = draftWithPairs([[AEGIS, null]]);
    const self = assignSeat(single, 0, 'partner', AEGIS, data);
    expect(self).toMatchObject({ blocked: true, code: 'partner-collision', canSwapRoles: false });
    expect(self.notice).toContain('cannot be fused with itself');
    expect(swapPairRoles(single, 0)).toBe(single);
    const emptyPrimary = assignSeat(emptyDraft(), 0, 'partner', AEGIS, data);
    expect(emptyPrimary).toMatchObject({ blocked: true, code: 'empty-primary', draft: emptyDraft() });

    expect(assignSeat(draft, 0, 'partner', null, data).draft.pairs[0]).toEqual({ primary: AEGIS, partner: null });
    expect(assignSeat(draft, 0, 'primary', null, data).draft.pairs[0]).toEqual({ primary: null, partner: null });
    expect(assignSeat(draft, 9, 'primary', AEGIS, data)).toMatchObject({ blocked: true, code: 'invalid-pair', draft });
  });

});

describe('pairInOrder and draft validation', () => {
  it('pairs roster ids in both orders, handles duplicates and short/extra lists', () => {
    const ids = [AEGIS, SMOKE, DIAMOND, ASURA, BESIEGED, AEGIS, SMOKE, DIAMOND, ASURA, BESIEGED, AEGIS, SMOKE];
    const draft = { ...emptyDraft(), roster: [AEGIS, SMOKE] };
    const firstSix = pairInOrder(draft, ids, 'primaries-first');
    expect(firstSix.pairs[0]).toEqual({ primary: ids[0], partner: ids[6] });
    expect(firstSix.pairs[5]).toEqual({ primary: ids[5], partner: ids[11] });
    expect(firstSix.roster).toEqual([AEGIS, SMOKE]);
    const paired = pairInOrder(draftWithPairs([[AEGIS, SMOKE]]), ids, 'pair-by-pair');
    for (let i = 0; i < 6; i += 1) expect(paired.pairs[i]).toEqual({ primary: ids[i * 2], partner: ids[i * 2 + 1] });
    expect(pairInOrder(draft, [...ids, ASURA, SMOKE], 'pair-by-pair').pairs).toEqual(paired.pairs);
    const short = pairInOrder(draft, [AEGIS, SMOKE, DIAMOND, ASURA, BESIEGED], 'pair-by-pair');
    expect(short.pairs.slice(0, 4)).toEqual([
      { primary: AEGIS, partner: SMOKE }, { primary: DIAMOND, partner: ASURA },
      { primary: BESIEGED, partner: null }, { primary: null, partner: null },
    ]);
    const dupes = pairInOrder(emptyDraft(), Array.from({ length: 8 }, () => AEGIS), 'primaries-first');
    expect(dupes.pairs.every((p) => p.primary === AEGIS)).toBe(true);
    expect(dupes.pairs[0].partner).toBe(AEGIS);
    expect(dupes.pairs.slice(2).every((p) => p.partner === null)).toBe(true);
    const four = pairInOrder(emptyDraft(), [AEGIS, SMOKE, DIAMOND, ASURA], 'primaries-first');
    expect(four.pairs.every((p) => p.partner === null)).toBe(true);
    expect(four.pairs.slice(4).every((p) => p.primary === null && p.partner === null)).toBe(true);
  });

  it('validates self-fusion, orphan partners and unknown creatures without rejecting duplicates', () => {
    const draft = draftWithPairs([[AEGIS, SMOKE], [AEGIS, AEGIS], [null, SMOKE], [null, null], [AEGIS, SMOKE], [DIAMOND, null]]);
    const issues = validateFusionDraft(draft, data);
    expect(issues.map((i) => [i.code, i.pairIndex])).toEqual([['self-fusion', 1], ['orphan-partner', 2]]);
    expect(issues[0].message).toContain('Pair 2');
    expect(issues[0].message).toContain('cannot be fused with itself');
    expect(issues[1].message).toContain('Pair 3');
    expect(issues[1].seat).toBe('partner');
    expect(validateFusionDraft(emptyDraft(), data)).toEqual([]);
    expect(validateFusionDraft(draftWithPairs([[AEGIS, SMOKE], [AEGIS, SMOKE]]), data)).toEqual([]);
    const unknown = draftWithPairs([['creature:unknown-a', 'creature:unknown-b'], [AEGIS, null]]);
    expect(validateFusionDraft(unknown, data).map((i) => [i.code, i.pairIndex, i.seat]))
      .toEqual([['unknown-creature', 0, 'primary'], ['unknown-creature', 0, 'partner']]);
    expect(validateFusionDraft(unknown)).toEqual([]);
  });
});

describe('computeFusionApply', () => {
  function richBuild(): Build {
    const b = buildWith(AEGIS, null);
    const slot = b.party[0];
    slot.id = 'slot_fixed_0';
    slot.artifact = { typeId: 'shield', tier: 50, extraUpgrade: true, statSlots: [HEALTH_MOD, null, null], trickSlots: [GEM_SLOT_MOD, null], spellSlotId: HEALING };
    slot.artifactTraitId = LORD_TRAIT;
    slot.nether = { enabled: true, rarity: 300, traitIds: ['trait:a', null, null], spellIds: [HEALING, null, null], extraGemSlots: 2, note: 'keep nether' };
    slot.gems = [gem({ spellId: HEALING, tier: 15, propertyIds: ['gemprop:increasedhealing', null, null] }), ...gems(5)];
    slot.notes = 'keep slot notes';
    b.relics = [{ id: 'relic_plan', relicId: ARBITER, bearer: 0, rank: 40 }];
    return b;
  }

  it('updates only creature/fusion ids on anchored slots, preserves gear and warns about replaced primaries/relics', () => {
    const b = richBuild();
    b.party[1].creatureId = ASURA;
    const before = structuredClone(b);
    const draft = draftWithPairs([[ASURA, SMOKE], [ASURA, null]]);
    const res = computeFusionApply(draft, b, data);
    expect(res.changedCount).toBe(1);
    expect(res.changes).toEqual([expect.objectContaining({
      slotIndex: 0, fromCreatureId: AEGIS, toCreatureId: ASURA, fromFusionId: null, toFusionId: SMOKE,
      primaryChanged: true, fusionChanged: true, relicNames: ['Arbiter'],
    })]);
    expect(b).toEqual(before);
    expect(res.build).not.toBe(b);
    expect(res.build.relics).toBe(b.relics);
    expect(res.build.party[1]).toBe(b.party[1]);
    expect(res.build.party[0]).toMatchObject({
      id: 'slot_fixed_0', creatureId: ASURA, fusionId: SMOKE, artifactTraitId: LORD_TRAIT, notes: 'keep slot notes',
    });
    expect(res.build.party[0].artifact).toBe(b.party[0].artifact);
    expect(res.build.party[0].nether).toBe(b.party[0].nether);
    expect(res.build.party[0].gems).toBe(b.party[0].gems);
    const replaced = res.warnings.find((w) => w.code === 'primary-replaced' && w.slotIndex === 0)!;
    for (const part of ['Aegis Angel', 'Asura Blooddrinker', 'Arbiter', 'stay on this slot']) expect(replaced.message).toContain(part);
    expect(replaced.relicNames).toEqual(['Arbiter']);
    const again = computeFusionApply(draft, res.build, data);
    expect(again).toMatchObject({ changedCount: 0, changes: [] });
    expect(again.build).toBe(res.build);

    const cleared = buildWith(AEGIS, null);
    cleared.party[0].artifact = { ...cleared.party[0].artifact, typeId: 'shield', tier: 10 };
    cleared.party[0].notes = 'stays';
    const clearedRes = computeFusionApply(draftWithPairs([[null, null]]), cleared, data);
    expect(clearedRes.build.party[0]).toMatchObject({ creatureId: null, fusionId: null, notes: 'stays' });
    expect(clearedRes.build.party[0].artifact.typeId).toBe('shield');
    const removedWarning = clearedRes.warnings.find((w) => w.code === 'primary-replaced')!;
    expect(removedWarning.message).toContain('removed');
    expect(removedWarning.message).toContain('Any Relic bound to this slot loses its bearer.');
    expect(removedWarning.message).toContain('Artifact, Spell Gems, Nether Stone, and notes stay on this slot.');
  });

  it('reports post-apply gem-class and trait-stack warnings and rejects unsafe raw drafts', () => {
    const b = buildWith(AEGIS, SMOKE);
    b.party[0].gems = [gem({ spellId: CHAOS_BOLT, tier: 1 }), gem({ spellId: HEALING, tier: 1 }), makeEmptyGem()];
    const withChaos = computeFusionApply(draftWithPairs([[AEGIS, SMOKE]]), b, data);
    const fusedWarnings = withChaos.warnings.filter((w) => w.code === 'gem-class');
    expect(fusedWarnings).toHaveLength(1);
    expect(fusedWarnings[0]).toMatchObject({ slotIndex: 0, gemIndex: 1 });
    expect(fusedWarnings[0].message).toContain('Healing is Life');
    expect(fusedWarnings[0].message).toContain("Smoke Devil's class (Chaos)");
    const cleared = computeFusionApply(clearSeat(createFusionDraft(b, data), 0, 'partner'), b, data);
    expect(cleared.warnings.filter((w) => w.code === 'gem-class')).toMatchObject([{ slotIndex: 0, gemIndex: 0, field: 'gems' }]);
    const noFusion = buildWith(AEGIS, null);
    noFusion.party[0].gems = [gem({ spellId: HEALING, tier: 1 }), gem({ spellId: CHAOS_BOLT, tier: 1 }), makeEmptyGem()];
    const chaosRes = computeFusionApply(draftWithPairs([[AEGIS, SMOKE]]), noFusion, data);
    expect(chaosRes.warnings.filter((w) => w.code === 'gem-class')).toMatchObject([{ slotIndex: 0, gemIndex: 0 }]);
    const swappedBuild = buildWith(AEGIS, null);
    swappedBuild.party[0].gems = [gem({ spellId: CHAOS_BOLT, tier: 5, propertyIds: [SWAP_LIFE, null, null] }), makeEmptyGem(), makeEmptyGem()];
    expect(computeFusionApply(draftWithPairs([[AEGIS, null]]), swappedBuild, data).warnings.filter((w) => w.code === 'gem-class')).toEqual([]);

    const stackBuild = buildWith(AEGIS, null);
    stackBuild.party[0].artifact = { ...stackBuild.party[0].artifact, typeId: 'shield', tier: 15 };
    stackBuild.party[0].artifactTraitId = DIAMOND_TRAIT;
    const stackRes = computeFusionApply(draftWithPairs([[AEGIS, DIAMOND]]), stackBuild, data);
    const conflicts = stackRes.warnings.filter((w) => w.code === 'trait-stack');
    expect(conflicts).toMatchObject([{ slotIndex: 0, traitId: DIAMOND_TRAIT, field: 'traits' }]);
    for (const part of ['Diamond Attunement', 'does not stack', 'Fused', 'Artifact Trait']) expect(conflicts[0].message).toContain(part);

    const clean = buildWith(AEGIS, null);
    const cleanBefore = structuredClone(clean);
    const orphan = computeFusionApply(draftWithPairs([[null, AEGIS]]), clean, data);
    expect(orphan.build.party[0]).toMatchObject({ creatureId: null, fusionId: null });
    expect(orphan.warnings.find((w) => w.code === 'orphan-partner')).toMatchObject({ slotIndex: 0, field: 'fusion' });
    expect(validateBuild(orphan.build, data, index).some((i) => i.id === 'slot-1-fusion-orphan')).toBe(false);
    const self = computeFusionApply(draftWithPairs([[ASURA, ASURA]]), clean, data);
    expect(self.build.party[0]).toMatchObject({ creatureId: ASURA, fusionId: null });
    expect(self.warnings.find((w) => w.code === 'self-fusion')).toMatchObject({ slotIndex: 0, field: 'fusion' });
    expect(clean).toEqual(cleanBefore);
  });

});

describe('fusionPreview and draftDiffSummary', () => {
  const floorAvg = (a: number, b: number) => Math.floor((a + b) / 2);
  const aStats = index.creatureById.get(AEGIS)!.baseStats!;
  const sStats = index.creatureById.get(SMOKE)!.baseStats!;

  it('computes effective class, fused trait, floored averages, deltas and usage counts', () => {
    const slot = createEmptySlot();
    const noPartner = fusionPreview(AEGIS, null, slot, index, data);
    expect(noPartner).toMatchObject({
      primaryId: AEGIS, partnerId: null, primaryName: 'Aegis Angel', partnerName: null,
      primaryClass: 'Life', effectiveClass: 'Life', classChanged: false, totalDelta: 0,
    });
    expect(noPartner.fusedTrait).toEqual({ traitId: null, name: null, text: null, doesNotStack: false });
    expect(noPartner.baseStats).toEqual({
      health: aStats.health, attack: aStats.attack, intelligence: aStats.intelligence, defense: aStats.defense, speed: aStats.speed,
      total: aStats.health + aStats.attack + aStats.intelligence + aStats.defense + aStats.speed,
    });
    expect(noPartner.primaryBaseStats).toEqual(noPartner.baseStats);
    expect(noPartner.statDeltas).toEqual({ health: 0, attack: 0, intelligence: 0, defense: 0, speed: 0, total: 0 });
    expect(noPartner.gemClassWarnings).toEqual([]);
    expect(noPartner.traitConflicts).toEqual([]);

    const offClass = fusionPreview(AEGIS, SMOKE, slot, index, data);
    const smokeTrait = index.traitById.get(index.creatureById.get(SMOKE)!.traitId)!;
    expect(offClass).toMatchObject({ primaryClass: 'Life', effectiveClass: 'Chaos', classChanged: true });
    expect(offClass.fusedTrait).toEqual({ traitId: smokeTrait.id, name: smokeTrait.name, text: smokeTrait.text, doesNotStack: smokeTrait.doesNotStack });
    const expectedHealth = floorAvg(aStats.health, sStats.health);
    const expectedAttack = floorAvg(aStats.attack, sStats.attack);
    const expectedInt = floorAvg(aStats.intelligence, sStats.intelligence);
    const expectedDef = floorAvg(aStats.defense, sStats.defense);
    const expectedSpeed = floorAvg(aStats.speed, sStats.speed);
    expect(offClass.baseStats).toEqual({
      health: expectedHealth, attack: expectedAttack, intelligence: expectedInt, defense: expectedDef, speed: expectedSpeed,
      total: expectedHealth + expectedAttack + expectedInt + expectedDef + expectedSpeed,
    });
    expect(offClass.statDeltas).toEqual({
      health: expectedHealth - aStats.health, attack: expectedAttack - aStats.attack, intelligence: expectedInt - aStats.intelligence,
      defense: expectedDef - aStats.defense, speed: expectedSpeed - aStats.speed, total: expectedHealth + expectedAttack + expectedInt + expectedDef + expectedSpeed - (aStats.health + aStats.attack + aStats.intelligence + aStats.defense + aStats.speed),
    });
    expect(offClass.totalDelta).toBe(offClass.statDeltas!.total);

    const b = buildWith(AEGIS, DIAMOND);
    b.party[2].creatureId = AEGIS;
    let draft = createFusionDraft(b, data);
    draft = assignSeat(addRosterCreature(addRosterCreature(addRosterCreature(draft, AEGIS), AEGIS), SMOKE), 1, 'primary', AEGIS, data).draft;
    const preview = fusionPreview(AEGIS, SMOKE, b.party[0], index, data, { draft, build: b });
    expect(preview.usage.primary).toEqual({ draftSeats: 3, draftRoster: 2, buildSeats: 2 });
    expect(preview.usage.partner).toEqual({ draftSeats: 0, draftRoster: 1, buildSeats: 0 });
    expect(fusionPreview(AEGIS, SMOKE, b.party[0], index, data).usage.primary).toEqual({ draftSeats: 0, draftRoster: 0, buildSeats: 0 });
    const empty = fusionPreview(null, null, null, index, data);
    expect(empty).toMatchObject({
      primaryId: null, partnerId: null, primaryName: null, partnerName: null, primaryClass: null, effectiveClass: null,
      classChanged: false, baseStats: null, primaryBaseStats: null, statDeltas: null, totalDelta: 0,
    });
    expect(empty.fusedTrait).toEqual({ traitId: null, name: null, text: null, doesNotStack: false });
    expect(empty.gemClassWarnings).toEqual([]);
    expect(empty.traitConflicts).toEqual([]);
  });

  it('reports preview gem-class warnings, trait conflicts and draft diffs', () => {
    const slot = createEmptySlot();
    slot.gems = [
      gem({ spellId: CHAOS_BOLT, tier: 1 }), gem({ spellId: HEALING, tier: 1 }), makeEmptyGem(),
      gem({ spellId: CHAOS_BOLT, tier: 5, propertyIds: [SWAP_LIFE, null, null] }), gem({ spellId: 'spell:nope', tier: 1 }),
    ];
    const life = fusionPreview(AEGIS, null, slot, index, data);
    expect(life.gemClassWarnings).toMatchObject([{
      gemIndex: 0, spellId: CHAOS_BOLT, spellName: 'Chaos Bolt', gemClass: 'Chaos', creatureClass: 'Life',
    }]);
    expect(life.gemClassWarnings[0].message).toContain('Aegis Angel is Life');
    const chaos = fusionPreview(AEGIS, SMOKE, slot, index, data);
    expect(chaos.gemClassWarnings.map((w) => w.gemIndex)).toEqual([1, 3]);
    expect(chaos.gemClassWarnings[0].message).toContain("Smoke Devil's class (Chaos)");
    const slot2 = createEmptySlot();
    slot2.gems = [
      gem({ spellId: CHAOS_BOLT, tier: 5, propertyIds: [SWAP_CHAOS, null, null] }),
      gem({ spellId: CHAOS_BOLT, tier: 5, propertyIds: [SWAP_LIFE, null, null] }),
      makeEmptyGem(),
    ];
    expect(fusionPreview(AEGIS, null, slot2, index, data).gemClassWarnings.map((w) => w.gemIndex)).toEqual([0]);

    const conflictSlot = createEmptySlot();
    conflictSlot.artifactTraitId = DIAMOND_TRAIT;
    const conflict = fusionPreview(AEGIS, DIAMOND, conflictSlot, index, data);
    expect(conflict.traitConflicts).toMatchObject([{
      traitId: DIAMOND_TRAIT, traitName: 'Diamond Attunement', count: 2, sources: ['Fused', 'Artifact Trait'],
    }]);
    expect(conflict.traitConflicts[0].message).toContain('does not stack');
    const stackingSlot = createEmptySlot();
    stackingSlot.artifactTraitId = HAND_TRAIT;
    expect(fusionPreview(AEGIS, null, stackingSlot, index, data).traitConflicts).toEqual([]);
    const lordSlot = createEmptySlot();
    lordSlot.artifactTraitId = LORD_TRAIT;
    expect(fusionPreview(BESIEGED, null, lordSlot, index, data).traitConflicts).toMatchObject([{
      traitId: LORD_TRAIT, count: 2, sources: ['Innate', 'Artifact Trait'],
    }]);

    const b = buildWith(AEGIS, null);
    b.party[1].creatureId = ASURA;
    const draft = draftWithPairs([[AEGIS, DIAMOND], [ASURA, SMOKE], [AEGIS, null]]);
    const diff = draftDiffSummary(draft, b);
    expect(diff.changedCount).toBe(3);
    expect(diff.changes.map((c) => [c.pairIndex, c.primaryChanged, c.partnerChanged]))
      .toEqual([[0, false, true], [1, false, true], [2, true, false]]);
    expect(diff.changes[0].after).toEqual({ primary: AEGIS, partner: DIAMOND });
    expect(draftDiffSummary(createFusionDraft(b, data), b)).toEqual({ changedCount: 0, changes: [] });
  });
});

// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData, Build, DataIndexes } from './types';
import { createEmptyBuild, makeEmptyGem, normalizeBuildGems, syncGemSlots, validateBuild } from './build';
import { applyAdviceFix } from './advisor/fixes';
import { buildStaticAdvice } from './advisor/rules';
import { buildIndexes } from './sim/dataCore';
import {
  creatureGemCapacity, gemClassPermission, gemSlotLimit, isUnfusedRecommended, fusionAdviceForSlot,
} from './gems';
import { applyUpgradeActions, buildUpgradePlan, expandPrerequisites } from './progression';
import { encodeBuild, decodeBuild } from './codec';

function readShard<T>(name: string): T {
  const url = new URL(`../../public/data/${name}.json`, import.meta.url);
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T;
}

const data: AppData = {
  meta: readShard('meta'), creatures: readShard('creatures'), traits: readShard('traits'),
  materials: readShard('materials'), spells: readShard('spells'), specs: readShard('specs'),
  perks: readShard('perks'), relics: readShard('relics'), cards: readShard('cards'),
  artifactMods: readShard('artifactMods'), gemProps: readShard('gemProps'),
  reference: readShard('reference'), rules: readShard('rules'), sharedBuilds: readShard('sharedBuilds'),
  scenarios: readShard('scenarios'),
};
const index: DataIndexes = buildIndexes(data);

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

function errors(b: Build) {
  return validateBuild(b, data, index).filter((i) => i.severity === 'error');
}

function warnings(b: Build) {
  return validateBuild(b, data, index).filter((i) => i.severity === 'warning');
}

describe('creatureGemCapacity: data-backed Spell Gem slots', () => {
  it('base capacity is rules defaultSlots (3)', () => {
    const b = withCreatures(build(), [AEGIS]);
    const cap = creatureGemCapacity(b, 0, data, index);
    expect(cap).toMatchObject({ base: 3, bonus: 0, max: 3 });
    expect(cap.sources[0]).toMatchObject({ id: 'base', active: true, value: 3 });
  });

  it('Gray Matter grants Animatus +1 per rank (cap 5) and nothing to other creatures', () => {
    const b = withCreatures(build(), [ANIMATUS, AEGIS]);
    b.specializationId = 'spec:animator';
    b.perkRanks[GRAY_MATTER] = 2;
    const animatus = creatureGemCapacity(b, 0, data, index);
    expect(animatus).toMatchObject({ base: 3, bonus: 2, max: 5 });
    const gm = animatus.sources.find((s) => s.id === GRAY_MATTER)!;
    expect(gm).toMatchObject({ active: true, value: 2 });
    expect(gm.detail).toContain('Your Animatus gains 1 Spell Slot per rank. Maximum Bonus: 5 extra slots');

    const aegis = creatureGemCapacity(b, 1, data, index);
    expect(aegis).toMatchObject({ base: 3, bonus: 0, max: 3 });
    const inactive = aegis.sources.find((s) => s.id === GRAY_MATTER)!;
    expect(inactive).toMatchObject({ active: false, value: 0 });
  });

  it('Expanded Mind applies to all creatures per rank; anointment applies at rank 1', () => {
    const b = withCreatures(build(), [AEGIS, SMOKE]);
    b.specializationId = 'spec:evoker';
    b.perkRanks[EXPANDED_MIND] = 3;
    expect(gemSlotLimit(b, 0, data, index)).toBe(6);
    expect(gemSlotLimit(b, 1, data, index)).toBe(6);

    const anointed = withCreatures(build(), [AEGIS]);
    anointed.anointments = [EXPANDED_MIND];
    expect(gemSlotLimit(anointed, 0, data, index)).toBe(4);

    const gmAnointed = withCreatures(build(), [ANIMATUS, AEGIS]);
    gmAnointed.anointments = [GRAY_MATTER];
    expect(gemSlotLimit(gmAnointed, 0, data, index)).toBe(4);
    expect(gemSlotLimit(gmAnointed, 1, data, index)).toBe(3);
  });

  it('Sovereignty adds +1 per missing party slot and Taste For Treasure gives Guardian +5', () => {
    const b = withCreatures(build(), [ANIMATUS, AEGIS, SMOKE, PRISMAGICIAN]);
    b.specializationId = 'spec:druid';
    b.perkRanks[SOVEREIGNTY] = 1;
    expect(gemSlotLimit(b, 0, data, index)).toBe(5); // 3 + 2 missing
    const full = withCreatures(build(), [ANIMATUS, AEGIS, SMOKE, PRISMAGICIAN, CERBERUS, STRIKER]);
    full.specializationId = 'spec:druid';
    full.perkRanks[SOVEREIGNTY] = 1;
    expect(gemSlotLimit(full, 0, data, index)).toBe(3);
    const sovSource = creatureGemCapacity(full, 0, data, index).sources.find((s) => s.id === SOVEREIGNTY)!;
    expect(sovSource).toMatchObject({ active: false, value: 0 });

    const mermaid = withCreatures(build(), [GUARDIAN, AEGIS]);
    mermaid.specializationId = 'spec:mermaid';
    mermaid.perkRanks[TASTE] = 1;
    expect(gemSlotLimit(mermaid, 0, data, index)).toBe(8);
    expect(gemSlotLimit(mermaid, 1, data, index)).toBe(3);
  });

  it('counts holder traits, party traits and variable trait bonuses', () => {
    const b = withCreatures(build(), [CERBERUS, AEGIS]);
    expect(gemSlotLimit(b, 0, data, index)).toBe(6); // Spell Tap +3 holder
    expect(gemSlotLimit(b, 1, data, index)).toBe(3);
    expect(creatureGemCapacity(b, 0, data, index).sources.find((s) => s.id === SPELL_TAP)?.detail)
      .toContain("can equip 3 extra Spell Gems");

    const prism = withCreatures(build(), [PRISMAGICIAN, AEGIS]);
    expect(gemSlotLimit(prism, 0, data, index)).toBe(6);
    expect(gemSlotLimit(prism, 1, data, index)).toBe(3);

    const adept = withCreatures(build(), [AEGIS, SMOKE]);
    adept.party[1]!.artifactTraitId = ADEPT;
    expect(gemSlotLimit(adept, 0, data, index)).toBe(4);
    expect(gemSlotLimit(adept, 1, data, index)).toBe(4);
    adept.party[0]!.artifactTraitId = ADEPT; // party-wide, does not stack
    expect(gemSlotLimit(adept, 0, data, index)).toBe(4);

    const conduit = withCreatures(build(), [STRIKER, AEGIS, SMOKE]);
    // Mireling Striker (Chaos) + Aegis (Life) + Smoke Devil (Chaos) = 2 unique classes.
    expect(gemSlotLimit(conduit, 0, data, index)).toBe(5);
    expect(gemSlotLimit(conduit, 1, data, index)).toBe(3);

    const shifters = withCreatures(build(), [SHAPESHIFTER_A, SHAPESHIFTER_B, AEGIS]);
    shifters.party[0]!.artifactTraitId = SHAPESHIFTER_MASTER;
    expect(gemSlotLimit(shifters, 0, data, index)).toBe(5); // 2 Shapeshifters
    expect(gemSlotLimit(shifters, 1, data, index)).toBe(5);
    expect(gemSlotLimit(shifters, 2, data, index)).toBe(3);

    const dumplings = withCreatures(build(), [DUMPLING_A, DUMPLING_B, AEGIS]);
    dumplings.party[0]!.artifactTraitId = PUDDING;
    expect(gemSlotLimit(dumplings, 0, data, index)).toBe(5); // 2 Dumplings
    expect(gemSlotLimit(dumplings, 1, data, index)).toBe(5);
    expect(gemSlotLimit(dumplings, 2, data, index)).toBe(3);
  });

  it('clamps Gray Matter ranks, ignores other specs, and clamps/disables Nether extra slots', () => {
    const b = withCreatures(build(), [ANIMATUS, AEGIS]);
    b.specializationId = 'spec:animator';
    for (const [rank, expected] of [[0, 3], [1, 4], [5, 8], [9, 8], [-2, 3]] as const) {
      b.perkRanks[GRAY_MATTER] = rank;
      expect(gemSlotLimit(b, 0, data, index)).toBe(expected);
      expect(gemSlotLimit(b, 1, data, index)).toBe(3);
    }
    b.specializationId = 'spec:evoker';
    expect(gemSlotLimit(b, 0, data, index)).toBe(3);
    b.specializationId = null;
    b.perkRanks = {};
    b.anointments = [GRAY_MATTER];
    expect(gemSlotLimit(b, 0, data, index)).toBe(4);
    expect(gemSlotLimit(b, 1, data, index)).toBe(3);

    const n = withCreatures(build(), [AEGIS]);
    n.party[0]!.nether = { ...n.party[0]!.nether, enabled: false, extraGemSlots: 5 };
    expect(gemSlotLimit(n, 0, data, index)).toBe(3);
    n.party[0]!.nether.enabled = true;
    expect(gemSlotLimit(n, 0, data, index)).toBe(8);
    n.party[0]!.nether.extraGemSlots = 99;
    expect(gemSlotLimit(n, 0, data, index)).toBe(11);
    n.party[0]!.nether.extraGemSlots = -4;
    expect(gemSlotLimit(n, 0, data, index)).toBe(3);
  });

  it('stacks base + artifact Trick Slot + Nether blueprint + perk + trait', () => {
    const b = withCreatures(build(), [ANIMATUS, AEGIS]);
    b.specializationId = 'spec:animator';
    b.perkRanks[GRAY_MATTER] = 2;
    b.party[0]!.artifact.trickSlots[0] = GEM_SLOT_MOD;
    b.party[0]!.nether = { ...b.party[0]!.nether, enabled: true, extraGemSlots: 2 };
    b.party[1]!.artifactTraitId = ADEPT;
    const cap = creatureGemCapacity(b, 0, data, index);
    expect(cap).toMatchObject({ base: 3, bonus: 6, max: 9 });
    expect(cap.sources.filter((s) => s.active).map((s) => s.id)).toEqual(expect.arrayContaining([
      'base', 'artifact:trick:0', 'nether:extra-gem-slots', GRAY_MATTER, ADEPT,
    ]));
  });

  it('counts manual gemSlotBonus as a Manual slots source, clamps 0..8 and ignores 0', () => {
    const b = withCreatures(build(), [AEGIS]);
    b.party[0]!.gemSlotBonus = 2;
    const cap = creatureGemCapacity(b, 0, data, index);
    expect(cap).toMatchObject({ base: 3, bonus: 2, max: 5 });
    const manual = cap.sources.find((s) => s.id === 'manual:gem-slots')!;
    expect(manual).toMatchObject({ kind: 'manual', label: 'Manual slots', value: 2, active: true });
    expect(manual.detail).toContain('Ethereal');

    b.party[0]!.gemSlotBonus = 0;
    expect(creatureGemCapacity(b, 0, data, index).sources.some((s) => s.kind === 'manual')).toBe(false);
    expect(gemSlotLimit(b, 0, data, index)).toBe(3);

    b.party[0]!.gemSlotBonus = 99;
    expect(creatureGemCapacity(b, 0, data, index)).toMatchObject({ base: 3, bonus: 8, max: 11 });
    b.party[0]!.gemSlotBonus = -4;
    expect(gemSlotLimit(b, 0, data, index)).toBe(3);
  });

  it('stacks manual slots with trick, Nether, Gray Matter and trait bonuses', () => {
    const b = withCreatures(build(), [ANIMATUS, AEGIS]);
    b.specializationId = 'spec:animator';
    b.perkRanks[GRAY_MATTER] = 2;
    b.party[0]!.gemSlotBonus = 2;
    b.party[0]!.artifact.trickSlots[0] = GEM_SLOT_MOD;
    b.party[0]!.nether = { ...b.party[0]!.nether, enabled: true, extraGemSlots: 1 };
    b.party[1]!.artifactTraitId = ADEPT;
    const cap = creatureGemCapacity(b, 0, data, index);
    expect(cap).toMatchObject({ base: 3, bonus: 7, max: 10 });
    expect(cap.sources.filter((s) => s.active).map((s) => s.id)).toEqual(expect.arrayContaining([
      'base', 'manual:gem-slots', 'artifact:trick:0', 'nether:extra-gem-slots', GRAY_MATTER, ADEPT,
    ]));
    expect(creatureGemCapacity(b, 1, data, index)).toMatchObject({ base: 3, bonus: 1, max: 4 }); // manual + Gray Matter are not party-wide
  });
});

describe('capacity validation, quick trim and import normalization', () => {
  it('a 4th gem is legal for Animatus with Gray Matter and illegal elsewhere', () => {
    const b = withCreatures(build(), [ANIMATUS, AEGIS]);
    b.specializationId = 'spec:animator';
    b.perkRanks[GRAY_MATTER] = 1;
    b.party[0]!.gems = gems(4);
    b.party[1]!.gems = gems(4);
    const issues = validateBuild(b, data, index);
    expect(issues.some((i) => i.id === 'slot-1-gems-overflow')).toBe(false);
    const overflow = issues.find((i) => i.id === 'slot-2-gems-overflow');
    expect(overflow).toBeTruthy();
    expect(overflow!.message).not.toContain('Gray Matter'); // slot 2 has no bonus source
    const trim = applyAdviceFix(b, data, { type: 'trim-overflow-gems', slotIndex: 1 });
    expect(trim.changed).toBe(true);
    expect(trim.build.party[1]!.gems).toHaveLength(3);
    expect(trim.build.party[0]!.gems).toHaveLength(4);

    const animatusNoPerk = withCreatures(build(), [ANIMATUS]);
    animatusNoPerk.party[0]!.gems = gems(4);
    expect(errors(animatusNoPerk).some((i) => i.id === 'slot-1-gems-overflow')).toBe(true);
  });

  it('a 4th gem allowed by Expanded Mind is kept by trim/validation', () => {
    const b = withCreatures(build(), [AEGIS]);
    b.specializationId = 'spec:evoker';
    b.perkRanks[EXPANDED_MIND] = 1;
    b.party[0]!.gems = gems(4);
    expect(errors(b)).toEqual([]);
    const cap = creatureGemCapacity(b, 0, data, index);
    expect(cap.sources.find((s) => s.id === EXPANDED_MIND)).toMatchObject({ active: true, value: 1 });
  });

  it('syncGemSlots / normalizeBuildGems respect build-aware capacity', () => {
    const b = withCreatures(build(), [ANIMATUS]);
    b.specializationId = 'spec:animator';
    b.perkRanks[GRAY_MATTER] = 2;
    b.party[0]!.gems = gems(5);
    const same = normalizeBuildGems(b, data, index);
    expect(same.party[0]!.gems).toHaveLength(5);
    b.party[0]!.gems = gems(7);
    expect(normalizeBuildGems(b, data, index).party[0]!.gems).toHaveLength(5);
  });

  it('manual gemSlotBonus allows extra gems, flags overflow after clearing, and validates 0..8', () => {
    const b = withCreatures(build(), [AEGIS]);
    b.party[0]!.gemSlotBonus = 1;
    b.party[0]!.gems = gems(4);
    expect(errors(b)).toEqual([]);
    const trimmed = applyAdviceFix(b, data, { type: 'trim-overflow-gems', slotIndex: 0 });
    expect(trimmed.changed).toBe(false);
    expect(trimmed.build.party[0]!.gems).toHaveLength(4);

    b.party[0]!.gemSlotBonus = 0;
    const overflow = errors(b).find((i) => i.id === 'slot-1-gems-overflow');
    expect(overflow).toBeTruthy();
    expect(overflow!.message).toContain('3 slots are available');
    const fix = applyAdviceFix(b, data, { type: 'trim-overflow-gems', slotIndex: 0 });
    expect(fix.changed).toBe(true);
    expect(fix.build.party[0]!.gems).toHaveLength(3);

    for (const bad of [9, -1, 1.5, '2' as unknown as number]) {
      const invalid = withCreatures(build(), [AEGIS]);
      invalid.party[0]!.gemSlotBonus = bad;
      expect(errors(invalid).some((i) => i.id === 'slot-1-gem-slot-bonus'), String(bad)).toBe(true);
    }
  });

  it('syncGemSlots uses the edited slot with build context (new creature capacity pads immediately)', () => {
    const b = withCreatures(build(), [AEGIS]);
    b.specializationId = 'spec:animator';
    b.perkRanks[GRAY_MATTER] = 1;
    const edited = { ...b.party[0]!, creatureId: ANIMATUS };
    const synced = syncGemSlots(edited, data, index, true, b, 0);
    expect(synced.gems).toHaveLength(4);
    b.party[0] = synced;
    expect(errors(b)).toEqual([]);
    // Lowering back to a 3-slot creature preserves overflow for Checks instead of truncating.
    const lowered = syncGemSlots({ ...b.party[0]!, creatureId: AEGIS }, data, index, true, b, 0);
    expect(lowered.gems).toHaveLength(4);
  });

  it('codec export/import preserves legal extra gems and trims illegal overflow', () => {
    const legal = withCreatures(build(), [ANIMATUS]);
    legal.specializationId = 'spec:animator';
    legal.perkRanks[GRAY_MATTER] = 2;
    legal.party[0]!.gems = gems(5);
    const decoded = decodeBuild(encodeBuild(legal), data, index);
    expect(decoded.error).toBeFalsy();
    expect(decoded.build!.party[0]!.gems).toHaveLength(5);

    const illegal = withCreatures(build(), [AEGIS]);
    illegal.party[0]!.gems = gems(5);
    const trimmed = decodeBuild(encodeBuild(illegal), data, index);
    expect(trimmed.build!.party[0]!.gems).toHaveLength(3);

    const manual = withCreatures(build(), [AEGIS]);
    manual.party[0]!.gemSlotBonus = 2;
    manual.party[0]!.gems = gems(5);
    const decodedManual = decodeBuild(encodeBuild(manual), data, index);
    expect(decodedManual.build!.party[0]!.gemSlotBonus).toBe(2);
    expect(decodedManual.build!.party[0]!.gems).toHaveLength(5);
  });
});

describe('gem class permissions are perk/trait aware', () => {
  it('suppresses off-class warnings for Evoker masteries, Pandora, Prismagic and Class Swap', () => {
    const make = () => {
      const b = withCreatures(build(), [AEGIS]);
      b.party[0]!.gems[0] = { spellId: CHAOS_BOLT, tier: 1, propertyIds: [null, null, null] };
      return b;
    };
    const plain = make();
    expect(warnings(plain).some((i) => i.id === 'slot-1-gem-class-0')).toBe(true);
    expect(gemClassPermission(plain, 0, index.spellById.get(CHAOS_BOLT)!, data, index, plain.party[0]!.gems[0]!).allowed).toBe(false);

    const mastery = make();
    mastery.specializationId = 'spec:evoker';
    mastery.perkRanks['perk:evoker:chaos-mastery'] = 1;
    expect(warnings(mastery).some((i) => i.id === 'slot-1-gem-class-0')).toBe(false);
    expect(gemClassPermission(mastery, 0, index.spellById.get(CHAOS_BOLT)!, data, index, mastery.party[0]!.gems[0]!).sources[0])
      .toContain('Chaos Mastery');

    const pandora = make();
    pandora.party[0]!.artifactTraitId = 'trait:pandora';
    expect(warnings(pandora).some((i) => i.id === 'slot-1-gem-class-0')).toBe(false);

    const prismagic = withCreatures(build(), [PRISMAGICIAN]);
    prismagic.party[0]!.gems[0] = { spellId: HEALING, tier: 1, propertyIds: [null, null, null] };
    expect(warnings(prismagic).some((i) => i.id === 'slot-1-gem-class-0')).toBe(false);

    const swapped = make();
    swapped.party[0]!.gems[0].propertyIds[0] = SWAP_LIFE;
    expect(warnings(swapped).some((i) => i.id === 'slot-1-gem-class-0')).toBe(false);
  });

  it('uses the last Class Swap property consistently across validation and helpers', () => {
    const make = (props: (string | null)[]) => {
      const b = withCreatures(build(), [AEGIS]);
      b.party[0]!.gems[0] = { spellId: CHAOS_BOLT, tier: 10, propertyIds: props };
      return b;
    };
    // Aegis (Life) with a Chaos Bolt: the later Life swap makes it legal, later Chaos does not.
    const lifeLast = make([SWAP_CHAOS, SWAP_LIFE, null]);
    expect(gemClassPermission(lifeLast, 0, index.spellById.get(CHAOS_BOLT)!, data, index, lifeLast.party[0]!.gems[0]!).allowed).toBe(true);
    expect(warnings(lifeLast).some((i) => i.id === 'slot-1-gem-class-0')).toBe(false);
    const chaosLast = make([SWAP_LIFE, SWAP_CHAOS, null]);
    expect(gemClassPermission(chaosLast, 0, index.spellById.get(CHAOS_BOLT)!, data, index, chaosLast.party[0]!.gems[0]!).allowed).toBe(false);
    expect(warnings(chaosLast).some((i) => i.id === 'slot-1-gem-class-0')).toBe(true);
  });

  it('advisor static advice does not emit bogus off-class fixes when a mastery allows the gem', () => {
    const b = withCreatures(build(), [AEGIS]);
    b.specializationId = 'spec:evoker';
    b.perkRanks['perk:evoker:life-mastery'] = 1; // Life mastery does not cover a Chaos spell on a Life creature.
    b.party[0]!.gems[0] = { spellId: CHAOS_BOLT, tier: 1, propertyIds: [null, null, null] };
    expect(buildStaticAdvice(b, data, index).some((i) => i.id === 'fix:gem-class:0:0')).toBe(true);
    b.perkRanks['perk:evoker:life-mastery'] = 0;
    b.perkRanks['perk:evoker:chaos-mastery'] = 1; // Chaos mastery covers Chaos Bolt regardless of creature class.
    expect(buildStaticAdvice(b, data, index).some((i) => i.id === 'fix:gem-class:0:0')).toBe(false);
  });
});

describe('perk-aware fusion advice (Animatus / Endowment)', () => {
  it('marks Animatus unfused as intended when Endowment is active and not otherwise', () => {
    const b = withCreatures(build(), [ANIMATUS, AEGIS]);
    b.specializationId = 'spec:animator';
    expect(isUnfusedRecommended(b, 0, data, index)).toBe(false);
    b.perkRanks[ENDOWMENT] = 1;
    const advice = fusionAdviceForSlot(b, 0, data, index);
    expect(advice.unfusedRecommended).toBe(true);
    expect(advice.perkId).toBe(ENDOWMENT);
    expect(advice.perkText).toBe(data.perks.find((p) => p.id === ENDOWMENT)!.text);
    expect(advice.reason).toContain('Animatus');
    expect(advice.reason).toContain('Endowment');
    expect(isUnfusedRecommended(b, 1, data, index)).toBe(false);
    // Endowment as an Anointment also counts without Animator spec.
    const anointed = withCreatures(build(), [ANIMATUS]);
    anointed.anointments = [ENDOWMENT];
    expect(isUnfusedRecommended(anointed, 0, data, index)).toBe(true);
  });

  it('never emits choose-fusion advice or a fusion fix for an unfused Animatus with Endowment', () => {
    const b = withCreatures(build(), [ANIMATUS, AEGIS]);
    b.specializationId = 'spec:animator';
    b.perkRanks[ENDOWMENT] = 1;
    const issues = validateBuild(b, data, index);
    expect(issues.some((i) => /choose.*fusion partner/i.test(i.message))).toBe(false);
    expect(issues.some((i) => i.severity === 'warning' || i.severity === 'error')).toBe(false);
    const items = buildStaticAdvice(b, data, index);
    expect(items.some((i) => i.id === 'fix:fusion:0')).toBe(false);
    expect(items.flatMap((i) => i.actions).some((a) => /choose fusion partner/i.test(a.label))).toBe(false);
  });

  it('flags a self-fusion error but does not emit choose-fusion advice for unfused slots', () => {
    const b = withCreatures(build(), [AEGIS]);
    b.party[0]!.fusionId = AEGIS;
    const issues = validateBuild(b, data, index);
    expect(issues.some((i) => i.id === 'slot-1-fusion-self' && i.severity === 'error')).toBe(true);
  });

  it('scopes text-driven Endowment advice to Animatus (not Herbling, Benthic Guardian or other specs)', () => {
    const b = withCreatures(build(), [ANIMATUS, 'creature:herbling', GUARDIAN, AEGIS]);
    b.specializationId = 'spec:animator';
    b.perkRanks[ENDOWMENT] = 1;
    expect(isUnfusedRecommended(b, 0, data, index)).toBe(true);
    for (let i = 1; i < 4; i += 1) expect(isUnfusedRecommended(b, i, data, index)).toBe(false);
    const herblingAdvice = buildStaticAdvice(b, data, index);
    expect(herblingAdvice.some((i) => i.id === 'fix:fusion:0')).toBe(false);
    expect(validateBuild(b, data, index).some((i) => /choose.*fusion partner/i.test(i.message))).toBe(false);

    const otherSpec = withCreatures(build(), ['creature:herbling', GUARDIAN, AEGIS, SMOKE]);
    otherSpec.specializationId = 'spec:grovetender';
    otherSpec.anointments = [ENDOWMENT];
    for (let i = 0; i < 4; i += 1) expect(isUnfusedRecommended(otherSpec, i, data, index)).toBe(false);
    expect(validateBuild(otherSpec, data, index).some((i) => /choose.*fusion partner/i.test(i.message))).toBe(false);

    // Endowment does not suppress real fusion setup errors.
    b.party[0]!.fusionId = ANIMATUS;
    expect(errors(b).some((i) => i.id === 'slot-1-fusion-self')).toBe(true);
    expect(buildStaticAdvice(b, data, index).some((i) => i.id === 'fix:fusion:0')).toBe(true);
  });
});

describe('no-stack advice distinguishes holder-only from party-wide traits', () => {
  it('does not flag Spell Tap on two different creatures but flags party-wide Adept Wizarding', () => {
    const b = withCreatures(build(), [CERBERUS, AEGIS]);
    b.party[1]!.artifactTraitId = SPELL_TAP;
    expect(gemSlotLimit(b, 0, data, index)).toBe(6);
    expect(gemSlotLimit(b, 1, data, index)).toBe(6);
    const items = buildStaticAdvice(b, data, index);
    expect(items.some((i) => i.id === `fix:nostack:${SPELL_TAP}`)).toBe(false);
    expect(items.some((i) => i.id.startsWith(`fix:nostack-slot:${SPELL_TAP}:`))).toBe(false);

    const adept = withCreatures(build(), [AEGIS, SMOKE]);
    adept.party[0]!.artifactTraitId = ADEPT;
    adept.party[1]!.artifactTraitId = ADEPT;
    const adeptItems = buildStaticAdvice(adept, data, index);
    expect(adeptItems.some((i) => i.id === `fix:nostack:${ADEPT}`)).toBe(true);
  });

  it('still flags duplicate Spell Tap on the same creature', () => {
    const b = withCreatures(build(), [CERBERUS]);
    b.party[0]!.artifactTraitId = SPELL_TAP;
    const issues = validateBuild(b, data, index);
    expect(issues.some((i) => i.id === `slot-1-trait-stack-${SPELL_TAP}`)).toBe(true);
    const items = buildStaticAdvice(b, data, index);
    expect(items.some((i) => i.id === `fix:nostack-slot:${SPELL_TAP}:0`)).toBe(true);
  });
});

describe('upgrade plan prerequisites for perk-based gem capacity', () => {
  it('requires the Animator spec and Gray Matter rank when opening extra gem slots', () => {
    const current = build(); // empty build, no specialization/creature yet
    const target = withCreatures(build(), [ANIMATUS]);
    target.specializationId = 'spec:animator';
    target.perkRanks[GRAY_MATTER] = 2;
    target.party[0]!.gems = gems(5);
    const plan = buildUpgradePlan(current, target, data, index);
    const lengthAction = plan.actions.find((a) => a.id === 'slot-0-gems-length')!;
    expect(lengthAction).toBeTruthy();
    expect(lengthAction.requires).toEqual(expect.arrayContaining(['specialization', `perk-rank:${GRAY_MATTER}`]));
    const expanded = expandPrerequisites(plan, ['slot-0-gems-length']);
    expect(expanded).toEqual(expect.arrayContaining(['specialization', `perk-rank:${GRAY_MATTER}`, 'slot-0-creature']));
    const result = applyUpgradeActions(current, target, plan, ['slot-0-gems-length'], data, index);
    expect(result.ok).toBe(true);
    expect(result.build.party[0]!.gems).toHaveLength(5);
    expect(validateBuild(result.build, data, index).filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('requires Artifact-trait and Nether-trait capacity providers before opening extra gem slots', () => {
    const artCur = withCreatures(build(), [AEGIS]);
    artCur.party[0]!.artifact.tier = 15;
    artCur.party[0]!.gems = gems(3);
    const artTgt = withCreatures(build(), [AEGIS]);
    artTgt.party[0]!.artifact.tier = 15;
    artTgt.party[0]!.artifactTraitId = ADEPT;
    artTgt.party[0]!.gems = gems(4);
    artTgt.party[0]!.gems[3] = { spellId: HEALING, tier: 1, propertyIds: [null, null, null] };
    const artPlan = buildUpgradePlan(artCur, artTgt, data, index);
    const artLength = artPlan.actions.find((a) => a.id === 'slot-0-gems-length')!;
    expect(artLength.requires).toContain('slot-0-artifact-trait');
    expect(artPlan.actions.find((a) => a.id === 'slot-0-gem-3-spell')!.requires).toContain('slot-0-artifact-trait');
    expect(expandPrerequisites(artPlan, ['slot-0-gems-length'])).toContain('slot-0-artifact-trait');
    expect(applyUpgradeActions(artCur, artTgt, artPlan, ['slot-0-gems-length'], data, index).ok).toBe(true);

    const netherCur = withCreatures(build(), [AEGIS, CERBERUS]);
    netherCur.party[1]!.artifact.tier = 50;
    netherCur.party[1]!.artifact.extraUpgrade = true;
    netherCur.party[1]!.nether = { ...netherCur.party[1]!.nether, enabled: true };
    const netherTgt = withCreatures(build(), [AEGIS, CERBERUS]);
    netherTgt.party[1]!.artifact.tier = 50;
    netherTgt.party[1]!.artifact.extraUpgrade = true;
    netherTgt.party[1]!.nether = { ...netherTgt.party[1]!.nether, enabled: true, traitIds: [ADEPT, null, null] };
    netherTgt.party[0]!.gems = gems(4);
    netherTgt.party[0]!.gems[3] = { spellId: HEALING, tier: 1, propertyIds: [null, null, null] };
    const netherPlan = buildUpgradePlan(netherCur, netherTgt, data, index);
    const netherLength = netherPlan.actions.find((a) => a.id === 'slot-0-gems-length')!;
    expect(netherLength.requires).toContain('slot-1-nether-trait-0');
    expect(netherPlan.actions.find((a) => a.id === 'slot-0-gem-3-spell')!.requires).toContain('slot-1-nether-trait-0');
    expect(expandPrerequisites(netherPlan, ['slot-0-gems-length'])).toContain('slot-1-nether-trait-0');
    expect(applyUpgradeActions(netherCur, netherTgt, netherPlan, ['slot-0-gems-length'], data, index).ok).toBe(true);
  });

  it('requires the manual slot bonus action before opening extra gem slots', () => {
    const current = withCreatures(build(), [AEGIS]);
    const target = withCreatures(build(), [AEGIS]);
    target.party[0]!.gemSlotBonus = 1;
    target.party[0]!.gems[3] = { spellId: HEALING, tier: 1, propertyIds: [null, null, null] };
    const plan = buildUpgradePlan(current, target, data, index);
    const bonusAction = plan.actions.find((a) => a.id === 'slot-0-gem-manual-slots')!;
    expect(bonusAction).toBeTruthy();
    expect(bonusAction.category).toBe('gem-slots');
    expect(plan.actions.find((a) => a.id === 'slot-0-gem-3-spell')!.requires).toContain('slot-0-gem-manual-slots');
    const applied = applyUpgradeActions(current, target, plan, plan.actions.map((a) => a.id), data, index);
    expect(applied.ok).toBe(true);
    expect(applied.exact).toBe(true);
    expect(applied.build.party[0]!.gemSlotBonus).toBe(1);
    expect(applied.build.party[0]!.gems).toHaveLength(4);
  });

  it('does not require a spec switch when an Anointment alone provides the extra gem capacity', () => {
    const current = withCreatures(build(), [AEGIS]);
    const target = withCreatures(build(), [AEGIS]);
    target.specializationId = 'spec:evoker';
    target.anointments = [EXPANDED_MIND];
    target.party[0]!.gems = gems(4);
    const plan = buildUpgradePlan(current, target, data, index);
    const length = plan.actions.find((a) => a.id === 'slot-0-gems-length')!;
    expect(length.requires).toContain(`anointment-add:${EXPANDED_MIND}`);
    expect(length.requires).not.toContain('specialization');
  });
});

import { describe, expect, it } from 'vitest';
import {
  BASE_GEM_COUNT_FALLBACK, MAX_GUILD_RANK, activePerkPoints, anointmentCap, artifactCost, artifactSlotUnlocked,
  artifactTierRules, createEmptyBuild, createEmptySlot, defaultGemSlots, effectiveBaseStats,
  effectiveCreatureClass, extraGemSlots, fusedTraitId, gemSlotCount, isBuildLegal, isRoyalPerkActive,
  issuePriority, makeEmptyArtifact, makeEmptyGem, makeEmptyNether, netherSlotUnlocked, normalizeBuildGems,
  primaryTraitId, propSlotsForTier, relicCostTotal, specPerks, summarizeIssues, syncGemSlots, traitRefsForSlot,
  validateBuild,
} from './build';
import { testEnv } from './advisor/testFixtures';
import type { AppData, Build, DataIndexes, GemPlan, PartySlot, ValidationIssue } from './types';

const { data, index } = testEnv();

function perk(id: string) {
  const found = index.perkById.get(id);
  if (!found) throw new Error(`Missing fixture perk: ${id}`);
  return found;
}
function creatureId(name: string): string {
  const found = data.creatures.find((c) => c.name === name);
  if (!found) throw new Error(`Missing fixture creature: ${name}`);
  return found.id;
}
function traitId(name: string): string {
  const found = data.traits.find((t) => t.name === name);
  if (!found) throw new Error(`Missing fixture trait: ${name}`);
  return found.id;
}
function spellId(name: string): string {
  const found = data.spells.find((s) => s.name === name);
  if (!found) throw new Error(`Missing fixture spell: ${name}`);
  return found.id;
}
function modId(key: string): string {
  const found = data.artifactMods.find((m) => m.key === key);
  if (!found) throw new Error(`Missing fixture artifact mod: ${key}`);
  return found.id;
}
function propId(key: string): string {
  const found = data.gemProps.find((p) => p.key === key);
  if (!found) throw new Error(`Missing fixture gem property: ${key}`);
  return found.id;
}
function relicId(name: string): string {
  const found = data.relics.find((r) => r.name === name);
  if (!found) throw new Error(`Missing fixture relic: ${name}`);
  return found.id;
}
function cardId(family: string): string {
  const found = data.cards.find((c) => c.family === family);
  if (!found) throw new Error(`Missing fixture card set: ${family}`);
  return found.id;
}

const LIFE_CREATURE = creatureId('Aegis Angel');
const FUSION_CREATURE = creatureId('Diamond Paragon');
const CHAOS_CREATURE = creatureId('Asura Blooddrinker');
const LORD_TRAIT = traitId('Lord of the Castle');
const RAPID_TRAIT = traitId('Rapid Regeneration');
const BULWARK_TRAIT = traitId('Bulwark');
const VIGOR_TRAIT = traitId('Vigor');
const HEALING = spellId('Healing');
const CHAOS_BOLT = spellId('Chaos Bolt');
const SPELL_GEM_SLOTS_MOD = modId('SPELLGEMSLOTS');
const TRICK_MOD = modId('DAMAGEREDUCTION');
const STAT_MOD = modId('HEALTH');
const ELIGIBLE_ANOINTMENTS = data.perks.filter((p) => p.anointmentEligible).map((p) => p.id);

function legalBuild(): Build {
  const b = createEmptyBuild(data.meta.snapshot, 'Test build');
  b.specializationId = 'spec:cleric';
  b.party[0].creatureId = LIFE_CREATURE;
  return b;
}
function mutateSlot(build: Build, slotIndex: number, fn: (slot: PartySlot) => void): Build {
  const copy = structuredClone(build);
  fn(copy.party[slotIndex]);
  return copy;
}
function buildWithSlot(fn: (slot: PartySlot) => void, base: Build = legalBuild()): Build {
  return mutateSlot(base, 0, fn);
}
function withNether(fn: (slot: PartySlot) => void, artifact: { tier?: number; extraUpgrade?: boolean } = {}): Build {
  return buildWithSlot((s) => {
    s.artifact.typeId = 'shield';
    s.artifact.tier = artifact.tier ?? 50;
    s.artifact.extraUpgrade = artifact.extraUpgrade ?? true;
    s.nether.enabled = true;
    fn(s);
  });
}
function gem(overrides: Partial<GemPlan>): GemPlan {
  return { ...makeEmptyGem(), ...overrides };
}
function lifeSlotWithGems(gems: GemPlan[], mutate?: (slot: PartySlot) => void): Build {
  return buildWithSlot((s) => {
    s.creatureId = LIFE_CREATURE;
    s.artifact.typeId = 'shield';
    if (mutate) mutate(s);
    s.gems = gems;
  });
}
function run(b: Build, d: AppData = data): ValidationIssue[] {
  return validateBuild(b, d, index);
}
const errorsOf = (issues: ValidationIssue[]) => issues.filter((i) => i.severity === 'error');
const warningsOf = (issues: ValidationIssue[]) => issues.filter((i) => i.severity === 'warning');
const errorIds = (b: Build) => errorsOf(run(b)).map((i) => i.id);
const describeIssues = (issues: ValidationIssue[]) => issues.map((i) => `${i.severity}:${i.id}:${i.message}`).join(' | ');
function expectError(b: Build, id: string): ValidationIssue[] {
  const issues = run(b);
  expect(errorsOf(issues).find((i) => i.id === id), `expected error "${id}", got [${describeIssues(issues)}]`).toBeTruthy();
  return issues;
}
function expectWarning(b: Build, id: string): ValidationIssue[] {
  const issues = run(b);
  expect(warningsOf(issues).find((i) => i.id === id), `expected warning "${id}", got [${describeIssues(issues)}]`).toBeTruthy();
  return issues;
}

describe('artifact and relic cost rules', () => {
  it('computes cumulative artifact costs from data rules, extra upgrade, and clamps tiers', () => {
    const tiers: [number, number][] = [[1, 1000], [3, 1500], [10, 3250], [15, 5750], [25, 12000], [35, 20750], [50, 75750]];
    for (const [tier, tierCost] of tiers) {
      expect(artifactCost(tier, false, data)).toEqual({ tierCost, extraUpgrade: 0, total: tierCost });
      expect(artifactCost(tier, true, data)).toEqual({ tierCost, extraUpgrade: 25000, total: tierCost + 25000 });
    }
    expect(artifactCost(50, true, data)).toEqual({ tierCost: 75750, extraUpgrade: 25000, total: 100750 });
    expect(data.rules.artifactCosts).toMatchObject({ craft: 1000, cumulativeTo50: 75750, cumulativeAll: 100750 });
    expect(artifactCost(0, false, data)).toEqual(artifactCost(1, false, data));
    expect(artifactCost(-12, false, data)).toEqual(artifactCost(1, false, data));
    expect(artifactCost(999, false, data)).toEqual(artifactCost(50, false, data));
    expect(artifactCost(50.4, false, data).tierCost).toBe(75750);
    expect(artifactCost(10.6, false, data).tierCost).toBe(artifactCost(11, false, data).tierCost);
  });

  it('computes cumulative relic Piety costs and clamps ranks', () => {
    expect(relicCostTotal(1, data)).toEqual({ unlock: 25000, upgrades: 0, total: 25000 });
    expect(relicCostTotal(2, data)).toEqual({ unlock: 25000, upgrades: 200, total: 25200 });
    expect(relicCostTotal(3, data).upgrades).toBe(500);
    expect(relicCostTotal(10, data)).toEqual({ unlock: 25000, upgrades: 5400, total: 30400 });
    expect(relicCostTotal(50, data)).toEqual({ unlock: 25000, upgrades: 127400, total: 152400 });
    expect(relicCostTotal(100, data)).toEqual({ unlock: 25000, upgrades: 504900, total: 529900 });
    expect(relicCostTotal(0, data)).toEqual(relicCostTotal(1, data));
    expect(relicCostTotal(-4, data)).toEqual(relicCostTotal(1, data));
    expect(relicCostTotal(250, data)).toEqual(relicCostTotal(100, data));
    expect(relicCostTotal(100, data).total).toBe(relicCostTotal(99, data).total + 10000);
  });
});

describe('build factories and gem property slots', () => {
  it('creates fresh factory defaults, unique slot ids and a legal empty build', () => {
    expect(makeEmptyGem()).toEqual({ spellId: null, tier: 1, propertyIds: [null, null, null] });
    expect(makeEmptyArtifact()).toEqual({
      typeId: null, tier: 1, extraUpgrade: false, statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: null,
    });
    expect(makeEmptyNether()).toEqual({
      enabled: false, rarity: 0, traitIds: [null, null, null], spellIds: [null, null, null], extraGemSlots: 0, note: '',
    });
    expect(makeEmptyGem().propertyIds).not.toBe(makeEmptyGem().propertyIds);
    expect(makeEmptyArtifact().statSlots).not.toBe(makeEmptyArtifact().statSlots);
    expect(makeEmptyNether().traitIds).not.toBe(makeEmptyNether().traitIds);
    expect(createEmptySlot().gems).toHaveLength(3);
    expect(createEmptySlot(5).gems).toHaveLength(5);
    expect(createEmptySlot(0).gems).toHaveLength(0);
    expect(createEmptySlot().id).not.toBe(createEmptySlot().id);

    const b = createEmptyBuild(data.meta.snapshot, 'My Build');
    expect(b).toMatchObject({
      name: 'My Build', dataVersion: data.meta.snapshot, notes: '', specializationId: null,
      perkRanks: {}, anointments: [], ascensionAllSpecs: false, relics: [], cardTargets: {}, guildTargets: {},
    });
    expect(b.id.startsWith('build_')).toBe(true);
    expect(Number.isNaN(Date.parse(b.createdAt))).toBe(false);
    expect(b.updatedAt).toBe(b.createdAt);
    expect(b.party).toHaveLength(6);
    expect(new Set(b.party.map((s) => s.id)).size).toBe(6);
    for (const slot of b.party) {
      expect(slot).toMatchObject({
        creatureId: null, fusionId: null, artifact: makeEmptyArtifact(), artifactTraitId: null,
        nether: makeEmptyNether(), gems: [makeEmptyGem(), makeEmptyGem(), makeEmptyGem()], notes: '',
      });
    }
    expect(b).not.toHaveProperty('isSample');
    expect(createEmptyBuild('x').name).toBe('Untitled build');
  });

});

describe('gem slot capacity helpers', () => {
  it('reads default slots and counts trick + Nether bonuses', () => {
    expect(BASE_GEM_COUNT_FALLBACK).toBe(3);
    expect(defaultGemSlots(data)).toBe(3);
    expect(defaultGemSlots(null)).toBe(3);
    const custom = { ...data, rules: { ...data.rules, spellGemRules: { ...data.rules.spellGemRules, defaultSlots: 5 } } };
    expect(defaultGemSlots(custom)).toBe(5);

    const empty = createEmptySlot();
    expect(extraGemSlots(empty, index)).toBe(0);
    const oneTrick = structuredClone(empty);
    oneTrick.artifact.trickSlots[0] = SPELL_GEM_SLOTS_MOD;
    expect(extraGemSlots(oneTrick, index)).toBe(1);
    expect(extraGemSlots(oneTrick)).toBe(0);
    const both = structuredClone(empty);
    both.artifact.trickSlots = [SPELL_GEM_SLOTS_MOD, SPELL_GEM_SLOTS_MOD];
    expect(extraGemSlots(both, index)).toBe(2);
    const other = structuredClone(empty);
    other.artifact.trickSlots[0] = TRICK_MOD;
    expect(extraGemSlots(other, index)).toBe(0);

    const disabled = structuredClone(empty);
    disabled.nether.extraGemSlots = 4;
    expect(extraGemSlots(disabled, index)).toBe(0);
    const enabled = structuredClone(empty);
    enabled.nether = { ...enabled.nether, enabled: true, extraGemSlots: 3 };
    expect(extraGemSlots(enabled, index)).toBe(3);
    enabled.nether.extraGemSlots = 0;
    expect(extraGemSlots(enabled, index)).toBe(0);
    enabled.nether.extraGemSlots = 99;
    expect(extraGemSlots(enabled, index)).toBe(8);
    enabled.nether.extraGemSlots = -4;
    expect(extraGemSlots(enabled, index)).toBe(0);

    expect(gemSlotCount(empty, data, index)).toBe(3);
    expect(gemSlotCount(oneTrick, data, index)).toBe(4);
    expect(gemSlotCount(enabled, data, index)).toBe(3);
    const withNether2 = structuredClone(empty);
    withNether2.nether = { ...withNether2.nether, enabled: true, extraGemSlots: 2 };
    expect(gemSlotCount(withNether2, data, index)).toBe(5);
    const withBoth = structuredClone(withNether2);
    withBoth.artifact.trickSlots[0] = SPELL_GEM_SLOTS_MOD;
    expect(gemSlotCount(withBoth, data, index)).toBe(6);
  });

  it('syncs gem slots immutably while preserving planned overflow when requested', () => {
    const slot = createEmptySlot();
    expect(syncGemSlots(slot, data, index)).toBe(slot);

    const short = createEmptySlot(1);
    const first = gem({ spellId: HEALING, tier: 10, propertyIds: [propId('INCREASEDHEALING'), propId('DURATION'), null] });
    short.gems[0] = first;
    const synced = syncGemSlots(short, data, index);
    expect(synced).not.toBe(short);
    expect(synced).toMatchObject({ id: short.id, gems: [first, makeEmptyGem(), makeEmptyGem()] });
    expect(short.gems).toHaveLength(1);
    expect(syncGemSlots(createEmptySlot(0), data, index).gems).toEqual([makeEmptyGem(), makeEmptyGem(), makeEmptyGem()]);

    const big = createEmptySlot(7);
    big.gems = big.gems.map((_, i) => gem({ tier: Math.min(15, i + 1) }));
    const shrunk = syncGemSlots(big, data, index);
    expect(shrunk.gems.map((g) => g.tier)).toEqual([1, 2, 3]);
    expect(big.gems).toHaveLength(7);

    const planned = createEmptySlot(5);
    planned.nether = { ...planned.nether, enabled: true, extraGemSlots: 2 };
    planned.gems = planned.gems.map((_, i) => gem({ tier: Math.min(15, i + 1) }));
    const lowered = { ...planned, nether: { ...planned.nether, extraGemSlots: 0 } };
    expect(syncGemSlots(lowered, data, index).gems).toHaveLength(3);
    const kept = syncGemSlots(lowered, data, index, true);
    expect(kept.gems.map((g) => g.tier)).toEqual([1, 2, 3, 4, 5]);
    const b = createEmptyBuild(data.meta.snapshot);
    b.party[0] = kept;
    expect(validateBuild(b, data, index).filter((i) => i.id === 'slot-1-gems-overflow')).toMatchObject([{ severity: 'error' }]);
    b.party[0] = { ...kept, nether: { ...kept.nether, extraGemSlots: 2 } };
    expect(validateBuild(b, data, index).filter((i) => i.id === 'slot-1-gems-overflow')).toHaveLength(0);

    const tricky = createEmptySlot(3);
    tricky.artifact.trickSlots[0] = SPELL_GEM_SLOTS_MOD;
    expect(syncGemSlots(tricky, data, index).gems).toHaveLength(4);
    expect(tricky.gems).toHaveLength(3);
    const nether = createEmptySlot(3);
    nether.nether = { ...nether.nether, enabled: true, extraGemSlots: 2 };
    expect(syncGemSlots(nether, data, index).gems).toHaveLength(5);
    const netherOff = createEmptySlot(3);
    netherOff.nether = { ...netherOff.nether, enabled: false, extraGemSlots: 2 };
    expect(syncGemSlots(netherOff, data, index)).toBe(netherOff);
  });

});

describe('specialization perks and Royal anointment caps', () => {
  it('resolves perk trees and computes active perk points for every specialization', () => {
    expect(specPerks(legalBuild(), data)).toHaveLength(16);
    expect(specPerks(legalBuild(), data).every((p) => p.specId === 'spec:cleric')).toBe(true);
    expect(specPerks(legalBuild(), data).map((p) => p.id)).toContain('perk:cleric:consecrated-ground');
    const none = legalBuild();
    none.specializationId = null;
    expect(specPerks(none, data)).toEqual([]);
    none.specializationId = 'spec:nope';
    expect(specPerks(none, data)).toEqual([]);
    for (const spec of data.specs) {
      const b = legalBuild();
      b.specializationId = spec.id;
      const perks = specPerks(b, data);
      expect(perks.length, spec.id).toBeGreaterThan(0);
      expect(perks.map((p) => p.id).sort(), spec.id).toEqual([...spec.perkIds].sort());
    }

    const b = legalBuild();
    b.perkRanks = {
      'perk:cleric:consecrated-ground': 1, 'perk:cleric:greater-healing': 10, 'perk:cleric:guardian-angel': 5,
      'perk:cleric:inner-light': 5, 'perk:hell-knight:blazing-soul': 1, 'perk:astrologer:ascendant': 1, 'perk:cleric:not-a-real-perk': 3,
    };
    expect(activePerkPoints(b, data)).toEqual({
      spent: 180,
      ranks: { 'perk:cleric:consecrated-ground': 1, 'perk:cleric:greater-healing': 10, 'perk:cleric:guardian-angel': 5, 'perk:cleric:inner-light': 5 },
    });
    const messy = legalBuild();
    messy.perkRanks = {
      'perk:cleric:greater-healing': 999, 'perk:cleric:guardian-angel': -4, 'perk:cleric:inner-light': 2.6,
      'perk:cleric:radiance': Number.NaN, 'perk:cleric:revelation': 0,
    };
    expect(activePerkPoints(messy, data)).toEqual({ spent: 109, ranks: { 'perk:cleric:greater-healing': 25, 'perk:cleric:inner-light': 3 } });
    b.specializationId = null;
    expect(activePerkPoints(b, data)).toEqual({ spent: 0, ranks: {} });
    b.specializationId = 'spec:nope';
    expect(activePerkPoints(b, data)).toEqual({ spent: 0, ranks: {} });

    for (const spec of data.specs) {
      const s = legalBuild();
      s.specializationId = spec.id;
      const expected: Record<string, number> = {};
      let spent = 0;
      for (const p of data.perks.filter((x) => x.specId === spec.id && x.ranks >= 1)) {
        expected[p.id] = 1;
        spent += p.costPerRank;
      }
      s.perkRanks = expected;
      expect(activePerkPoints(s, data), spec.id).toEqual({ spent, ranks: expected });
    }
  });

  it('recognizes Royal perks only under Royal and stacks anointment caps', () => {
    expect(perk('perk:royal:highborn')).toMatchObject({ name: 'Highborn', specName: 'Royal', specId: 'spec:royal' });
    expect(data.rules.anointmentRules.royal).toEqual({ highbornExtra: 3, highbornAscensionExtra: 5, masterOfAllExtra: 10 });

    const cleric = legalBuild();
    expect(isRoyalPerkActive(cleric, data, 'Highborn')).toBe(false);
    cleric.perkRanks['perk:royal:highborn'] = 1;
    expect(isRoyalPerkActive(cleric, data, 'Highborn')).toBe(false);
    expect(anointmentCap(cleric, data)).toBe(5);

    const royal = legalBuild();
    royal.specializationId = 'spec:royal';
    expect(isRoyalPerkActive(royal, data, 'Highborn')).toBe(false);
    royal.perkRanks['perk:royal:highborn'] = 1;
    expect(isRoyalPerkActive(royal, data, 'Highborn')).toBe(true);
    expect(isRoyalPerkActive(royal, data, 'Master of All')).toBe(false);
    expect(anointmentCap(royal, data)).toBe(8);
    royal.ascensionAllSpecs = true;
    expect(anointmentCap(royal, data)).toBe(10);
    royal.ascensionAllSpecs = false;
    royal.perkRanks['perk:royal:master-of-all'] = 1;
    expect(anointmentCap(royal, data)).toBe(18);
    royal.ascensionAllSpecs = true;
    expect(anointmentCap(royal, data)).toBe(20);
    royal.perkRanks['perk:royal:highborn'] = 0;
    expect(isRoyalPerkActive(royal, data, 'Highborn')).toBe(false);
    royal.perkRanks['perk:royal:highborn'] = -1;
    expect(isRoyalPerkActive(royal, data, 'Highborn')).toBe(false);
    expect(anointmentCap(createEmptyBuild(data.meta.snapshot), data)).toBe(5);
    expect(isRoyalPerkActive(cleric, data, 'Not a perk')).toBe(false);
  });
});

describe('trait helpers', () => {
  it('lists slot trait references in order and resolves primary/fused traits', () => {
    const slot = createEmptySlot();
    slot.creatureId = LIFE_CREATURE;
    slot.fusionId = FUSION_CREATURE;
    slot.artifactTraitId = LORD_TRAIT;
    slot.nether.enabled = true;
    slot.nether.traitIds = [BULWARK_TRAIT, null, VIGOR_TRAIT];
    expect(traitRefsForSlot(slot, index)).toEqual([
      { traitId: 'trait:hand-of-light', source: 'Innate' },
      { traitId: 'trait:diamond-attunement', source: 'Fused' },
      { traitId: LORD_TRAIT, source: 'Artifact Trait' },
      { traitId: BULWARK_TRAIT, source: 'Nether Stone' },
      { traitId: VIGOR_TRAIT, source: 'Nether Stone' },
    ]);
    expect(primaryTraitId(slot, index)).toBe('trait:hand-of-light');
    expect(fusedTraitId(slot, index)).toBe('trait:diamond-attunement');
  });

  it('ignores disabled Nether traits and unknown creature ids while passing artifact ids through', () => {
    const disabled = createEmptySlot();
    disabled.nether.traitIds[0] = BULWARK_TRAIT;
    expect(traitRefsForSlot(disabled, index)).toEqual([]);
    disabled.creatureId = 'creature:nope';
    disabled.fusionId = 'creature:nope';
    disabled.nether.enabled = true;
    expect(primaryTraitId(disabled, index)).toBeNull();
    expect(fusedTraitId(disabled, index)).toBeNull();
    expect(traitRefsForSlot(disabled, index)).toEqual([{ traitId: BULWARK_TRAIT, source: 'Nether Stone' }]);
    disabled.artifactTraitId = 'trait:nope';
    expect(traitRefsForSlot(disabled, index)).toEqual([
      { traitId: 'trait:nope', source: 'Artifact Trait' },
      { traitId: BULWARK_TRAIT, source: 'Nether Stone' },
    ]);
  });
});

describe('validateBuild: baseline and Animatus positional perks', () => {
  it('validates empty, legal, unknown, fusion and signature party rules', () => {
    const empty = createEmptyBuild(data.meta.snapshot);
    const emptyIssues = run(empty);
    expect(errorsOf(emptyIssues)).toEqual([]);
    expect(emptyIssues).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'team-empty', severity: 'warning', message: 'No creatures chosen yet.' }),
      expect.objectContaining({ id: 'team-no-spec', severity: 'info' }),
    ]));
    expect(summarizeIssues(emptyIssues)).toEqual({ error: 0, warning: 1, info: 1 });
    expect(run(legalBuild())).toEqual([]);

    const partial = createEmptyBuild(data.meta.snapshot);
    partial.specializationId = 'spec:cleric';
    expect(warningsOf(run(partial)).map((i) => i.id)).toEqual(['team-empty']);
    partial.party[2].creatureId = LIFE_CREATURE;
    expect(run(partial)).toEqual([]);

    const badSpec = legalBuild();
    badSpec.specializationId = 'spec:nope';
    expect(errorIds(badSpec)).toEqual(['team-bad-spec']);
    expect(errorIds(buildWithSlot((s) => { s.creatureId = 'creature:nope'; s.fusionId = 'creature:also-nope'; })))
      .toEqual(['slot-1-creature-bad', 'slot-1-fusion-bad']);
    const self = buildWithSlot((s) => { s.creatureId = LIFE_CREATURE; s.fusionId = LIFE_CREATURE; });
    const selfIssue = run(self).find((i) => i.id === 'slot-1-fusion-self')!;
    expect(selfIssue).toMatchObject({ severity: 'error', scope: 'slot', slotIndex: 0, field: 'fusion' });
    expect(selfIssue.message).toContain('cannot be fused with itself');
    expect(errorIds(self)).toEqual(['slot-1-fusion-self']);

    const orphan = buildWithSlot((s) => { s.creatureId = null; s.fusionId = FUSION_CREATURE; });
    const orphanIssues = expectError(orphan, 'slot-1-fusion-orphan');
    expect(orphanIssues.find((i) => i.id === 'slot-1-fusion-orphan')).toMatchObject({ severity: 'error', field: 'fusion' });
    expect(orphanIssues.find((i) => i.id === 'slot-1-fusion-orphan')!.message).toContain('without a primary creature');
    expect(errorIds(buildWithSlot((s) => { s.creatureId = null; s.fusionId = 'creature:nope'; })).sort())
      .toEqual(['slot-1-fusion-bad', 'slot-1-fusion-orphan']);
    expect(errorIds(buildWithSlot((s) => { s.creatureId = null; s.fusionId = null; }))).not.toContain('slot-1-fusion-orphan');

    const shared = legalBuild();
    shared.party[0].fusionId = FUSION_CREATURE;
    shared.party[1].creatureId = CHAOS_CREATURE;
    shared.party[1].fusionId = FUSION_CREATURE;
    shared.party[2].creatureId = LIFE_CREATURE;
    shared.party[2].fusionId = FUSION_CREATURE;
    expect(run(shared)).toEqual([]);

    const animatus = creatureId('Animatus');
    const herbling = creatureId('Herbling');
    const dup = legalBuild();
    dup.party[0].creatureId = animatus;
    dup.party[1].creatureId = animatus;
    expect(errorIds(dup)).toEqual([`team-signature-duplicate-${animatus}`]);
    const msg = run(dup).find((i) => i.id === `team-signature-duplicate-${animatus}`)!.message;
    expect(msg).toContain('Animatus can only appear once in a party');
    expect(isBuildLegal(dup, data, index)).toBe(false);
    const primaryAndFusion = legalBuild();
    primaryAndFusion.party[0].fusionId = animatus;
    primaryAndFusion.party[1].creatureId = animatus;
    expect(errorIds(primaryAndFusion)).toEqual([`team-signature-duplicate-${animatus}`]);
    const distinct = legalBuild();
    distinct.party[0].creatureId = animatus;
    distinct.party[1].creatureId = herbling;
    expect(run(distinct)).toEqual([]);
    expect(isBuildLegal(distinct, data, index)).toBe(true);
  });

  it('warns for Animatus positional perk conflicts at their target slots only', () => {
    const ANIMATUS = creatureId('Animatus');
    const fillers = ['Aegis Angel', 'Diamond Paragon', 'Smoke Devil', 'Asura Blooddrinker', 'Unguided Psychic', 'Herbling'].map(creatureId);
    const positional = [
      ['perk:animator:endowment', 1], ['perk:animator:molecular-betrayal', 2], ['perk:animator:cogmind', 3],
      ['perk:animator:damnation-s-edge', 4], ['perk:animator:forged-by-pain', 5],
    ] as const;
    const animatorBuild = (animatusSlotIndex: number | null, perkId: string | null, rank = 1): Build => {
      const b = createEmptyBuild(data.meta.snapshot, 'Animatus positional');
      b.specializationId = 'spec:animator';
      b.party.forEach((slot, i) => { slot.creatureId = i === animatusSlotIndex ? ANIMATUS : fillers[i]!; });
      if (perkId) b.perkRanks[perkId] = rank;
      return b;
    };

    const b = animatorBuild(2, 'perk:animator:molecular-betrayal');
    const before = structuredClone(b);
    const hit = run(b).filter((i) => i.id === 'team-animator-slot-conflict-perk:animator:molecular-betrayal');
    expect(hit).toHaveLength(1);
    expect(hit[0]).toMatchObject({ severity: 'warning', scope: 'team', slotIndex: 2, field: 'party' });
    expect(hit[0].message).toContain('Molecular Betrayal');
    expect(hit[0].message).toContain('Slot 3');
    expect(errorIds(b)).toEqual([]);
    expect(isBuildLegal(b, data, index)).toBe(true);
    expect(b).toEqual(before);

    for (const [perkId, targetIndex] of positional) {
      for (let slot = 0; slot < 6; slot += 1) {
        const conflict = run(animatorBuild(slot, perkId)).filter((i) => i.id === `team-animator-slot-conflict-${perkId}`);
        expect(conflict, `${perkId} Animatus slot ${slot + 1}`).toHaveLength(slot === targetIndex ? 1 : 0);
      }
    }
    const anointed = animatorBuild(2, null);
    anointed.specializationId = 'spec:cleric';
    anointed.anointments = ['perk:animator:molecular-betrayal'];
    const anointHit = run(anointed).filter((i) => i.id === 'team-animator-slot-conflict-perk:animator:molecular-betrayal');
    expect(anointHit).toMatchObject([{ severity: 'warning' }]);
    expect(run(animatorBuild(null, 'perk:animator:molecular-betrayal', 5)).filter((i) => i.id.startsWith('team-animator-slot-conflict-'))).toEqual([]);
  });
});

describe('validateBuild: artifact slots', () => {
  it('enforces tier unlocks for artifact trait, tricks, stats and spell slot', () => {
    expect(errorIds(buildWithSlot((s) => { s.artifact.typeId = 'shield'; s.artifact.tier = 14; s.artifactTraitId = LORD_TRAIT; })))
      .toEqual(['slot-1-artifact-trait-locked']);
    expect(run(buildWithSlot((s) => { s.artifact.typeId = 'shield'; s.artifact.tier = 15; s.artifactTraitId = LORD_TRAIT; }))).toEqual([]);
    expect(errorIds(buildWithSlot((s) => { s.artifact.typeId = 'shield'; s.artifact.tier = 15; s.artifactTraitId = 'trait:nope'; })))
      .toEqual(['slot-1-artifact-trait-bad']);

    const trickCases: [number, number, string | null][] = [[0, 5, null], [1, 25, null]];
    for (const [idx, unlockTier] of trickCases) {
      const locked = buildWithSlot((s) => { s.artifact.typeId = 'sword'; s.artifact.tier = unlockTier - 1; s.artifact.trickSlots[idx] = TRICK_MOD; });
      expect(errorIds(locked)).toEqual([`slot-1-trick-locked-${idx}`]);
      const ok = buildWithSlot((s) => { s.artifact.typeId = 'sword'; s.artifact.tier = unlockTier; s.artifact.trickSlots[idx] = TRICK_MOD; });
      expect(run(ok)).toEqual([]);
    }
    const statMods = [modId('HEALTH'), modId('DEFENSE'), modId('ATTACK')];
    for (const [idx, unlockTier] of [[0, 3], [1, 10], [2, 35]] as [number, number][]) {
      const locked = buildWithSlot((s) => { s.artifact.typeId = 'shield'; s.artifact.tier = unlockTier - 1; s.artifact.statSlots[idx] = statMods[idx]; });
      expect(errorIds(locked), `stat slot ${idx + 1}`).toEqual([`slot-1-stat-locked-${idx}`]);
      const ok = buildWithSlot((s) => { s.artifact.typeId = 'shield'; s.artifact.tier = unlockTier; s.artifact.statSlots[idx] = statMods[idx]; });
      expect(run(ok)).toEqual([]);
    }
    expect(errorIds(buildWithSlot((s) => { s.artifact.typeId = 'shield'; s.artifact.tier = 49; s.artifact.spellSlotId = HEALING; })))
      .toEqual(['slot-1-artifact-spell-locked']);
    expect(run(buildWithSlot((s) => { s.artifact.typeId = 'shield'; s.artifact.tier = 50; s.artifact.spellSlotId = HEALING; }))).toEqual([]);
    expect(errorIds(buildWithSlot((s) => { s.artifact.typeId = 'shield'; s.artifact.tier = 50; s.artifact.spellSlotId = 'spell:nope'; })))
      .toEqual(['slot-1-artifact-spell-bad']);
    expect(errorIds(buildWithSlot((s) => { s.artifact.typeId = 'shield'; s.artifact.tier = 49; s.artifact.extraUpgrade = true; })))
      .toEqual(['slot-1-artifact-extra-early']);
    expect(run(buildWithSlot((s) => { s.artifact.typeId = 'shield'; s.artifact.tier = 50; s.artifact.extraUpgrade = true; }))).toEqual([]);
  });

  it('flags unknown artifact types, bad tiers, missing types and wrong material kinds', () => {
    expect(errorIds(buildWithSlot((s) => { s.artifact.typeId = 'staff-of-nope'; }))).toEqual(['slot-1-artifact-type-bad']);
    for (const tier of [0, 51]) {
      expect(errorIds(buildWithSlot((s) => { s.artifact.typeId = 'shield'; s.artifact.tier = tier; }))).toEqual(['slot-1-artifact-tier']);
    }
    const noType = run(buildWithSlot((s) => { s.artifact.tier = 2; }));
    expect(errorsOf(noType)).toEqual([]);
    expect(warningsOf(noType).map((i) => i.id)).toEqual(['slot-1-artifact-no-type']);
    expect(errorIds(buildWithSlot((s) => { s.artifact.typeId = 'shield'; s.artifact.tier = 25; s.artifact.statSlots[0] = TRICK_MOD; })))
      .toEqual(['slot-1-stat-type-0']);
    expect(errorIds(buildWithSlot((s) => { s.artifact.typeId = 'shield'; s.artifact.tier = 25; s.artifact.trickSlots[0] = STAT_MOD; })))
      .toEqual(['slot-1-trick-type-0']);
    expect(errorIds(buildWithSlot((s) => { s.artifact.typeId = 'shield'; s.artifact.tier = 3; s.artifact.statSlots[0] = 'artmod:nope'; })))
      .toEqual(['slot-1-stat-bad-0']);
    expect(errorIds(buildWithSlot((s) => { s.artifact.typeId = 'shield'; s.artifact.tier = 5; s.artifact.trickSlots[0] = 'artmod:nope'; })))
      .toEqual(['slot-1-trick-bad-0']);
  });
});

describe('validateBuild: Nether Stone', () => {
  it('enforces unlock, disabled-content warning, caps, references and bounds', () => {
    expect(run(withNether(() => {}))).toEqual([]);
    expect(errorIds(withNether(() => {}, { extraUpgrade: false }))).toEqual(['slot-1-nether-locked']);
    expect(errorIds(withNether(() => {}, { tier: 49, extraUpgrade: false }))).toEqual(['slot-1-nether-locked']);
    expect(errorIds(withNether(() => {}, { tier: 49, extraUpgrade: true })).sort()).toEqual(['slot-1-artifact-extra-early', 'slot-1-nether-locked']);

    const disabledWithContent = buildWithSlot((s) => {
      s.artifact.typeId = 'shield'; s.artifact.tier = 50; s.artifact.extraUpgrade = true;
      s.nether.enabled = false; s.nether.traitIds[0] = BULWARK_TRAIT;
    });
    expect(errorsOf(run(disabledWithContent))).toEqual([]);
    expect(warningsOf(run(disabledWithContent)).map((i) => i.id)).toEqual(['slot-1-nether-disabled']);
    const lockedAndDisabled = buildWithSlot((s) => {
      s.artifact.typeId = 'shield'; s.nether.enabled = false; s.nether.traitIds[0] = BULWARK_TRAIT;
    });
    expect(errorIds(lockedAndDisabled)).toEqual(['slot-1-nether-locked']);
    expect(warningsOf(run(lockedAndDisabled)).map((i) => i.id)).toEqual(['slot-1-nether-disabled']);

    const fourTraits = withNether((s) => { s.nether.traitIds = [BULWARK_TRAIT, VIGOR_TRAIT, LORD_TRAIT, RAPID_TRAIT]; });
    expect(expectError(fourTraits, 'slot-1-nether-traits-cap')[0].message).toContain('at most 3 traits');
    expect(run(withNether((s) => { s.nether.traitIds = [BULWARK_TRAIT, VIGOR_TRAIT, RAPID_TRAIT]; }))).toEqual([]);
    const spellIds = ['Healing', 'Minor Healing', 'Major Healing', 'Resurrection'].map(spellId);
    expect(expectError(withNether((s) => { s.nether.spellIds = spellIds; }), 'slot-1-nether-spells-cap')[0].message).toContain('at most 3 spells');
    expect(run(withNether((s) => { s.nether.spellIds = spellIds.slice(0, 3); }))).toEqual([]);
    expect(errorIds(withNether((s) => { s.nether.traitIds[0] = 'trait:nope'; }))).toEqual(['slot-1-nether-trait-bad']);
    expect(errorIds(withNether((s) => { s.nether.spellIds[0] = 'spell:nope'; }))).toEqual(['slot-1-nether-spell-bad']);
    expect(run(withNether((s) => { s.nether.extraGemSlots = 8; }))).toEqual([]);
    expect(errorIds(withNether((s) => { s.nether.extraGemSlots = 9; }))).toEqual(['slot-1-nether-slots']);
    expect(errorIds(withNether((s) => { s.nether.extraGemSlots = -1; }))).toEqual(['slot-1-nether-slots']);
    expect(run(withNether((s) => { s.nether.rarity = 450; }))).toEqual([]);
    expect(errorIds(withNether((s) => { s.nether.rarity = -1; }))).toEqual(['slot-1-nether-rarity']);
  });

});

describe('validateBuild: trait stacking', () => {
  it('warns when a non-stacking trait is repeated across Artifact and Nether sources', () => {
    expect(index.traitById.get(LORD_TRAIT)!.doesNotStack).toBe(true);
    const dup = withNether((s) => { s.artifactTraitId = LORD_TRAIT; s.nether.traitIds[0] = LORD_TRAIT; });
    const issues = run(dup);
    expect(errorsOf(issues)).toEqual([]);
    expect(warningsOf(issues)).toHaveLength(1);
    expect(warningsOf(issues)[0]).toMatchObject({ id: `slot-1-trait-stack-${LORD_TRAIT}`, severity: 'warning', scope: 'slot', slotIndex: 0 });
    const msg = warningsOf(issues)[0].message;
    for (const part of ['Lord of the Castle', 'does not stack', 'Artifact Trait', 'Nether Stone', '2 slots']) expect(msg).toContain(part);
  });

});

describe('validateBuild: spell gems', () => {
  it('enforces property counts, tiers, references, duplicates and empty-gem warnings', () => {
    const twoProps: GemPlan['propertyIds'] = [propId('INCREASEDHEALING'), propId('DURATION'), null];
    const threeProps: GemPlan['propertyIds'] = [propId('INCREASEDHEALING'), propId('DURATION'), propId('CASTSTWICE')];
    expect(expectError(lifeSlotWithGems([gem({ spellId: HEALING, tier: 5, propertyIds: twoProps })]), 'slot-1-gem-props-0')[0].message)
      .toContain('tier 5 allows 1 property, but 2 are selected');
    expect(run(lifeSlotWithGems([gem({ spellId: HEALING, tier: 10, propertyIds: twoProps })]))).toEqual([]);
    expect(errorIds(lifeSlotWithGems([gem({ spellId: HEALING, tier: 14, propertyIds: threeProps })]))).toEqual(['slot-1-gem-props-0']);
    expect(run(lifeSlotWithGems([gem({ spellId: HEALING, tier: 15, propertyIds: threeProps })]))).toEqual([]);
    expect(errorIds(lifeSlotWithGems([gem({ tier: 0 })]))).toEqual(['slot-1-gem-tier-0']);
    expect(errorIds(lifeSlotWithGems([gem({ spellId: HEALING, tier: 16 })]))).toEqual(['slot-1-gem-tier-0']);
    expect(errorIds(lifeSlotWithGems([gem({ spellId: 'spell:nope', tier: 1 })]))).toEqual(['slot-1-gem-spell-bad-0']);
    expect(errorIds(lifeSlotWithGems([gem({ spellId: HEALING, tier: 10, propertyIds: ['gemprop:nope', null, null] })])))
      .toEqual(['slot-1-gem-prop-bad-0']);
    const dupProp = lifeSlotWithGems([gem({ spellId: HEALING, tier: 10, propertyIds: [propId('INCREASEDHEALING'), propId('INCREASEDHEALING'), null] })]);
    const dupPropIssues = expectError(dupProp, 'slot-1-gem-prop-dup-0');
    expect(errorsOf(dupPropIssues)).toHaveLength(1);
    expect(dupPropIssues[0].message).toContain('Increased Healing');
    const noSpell = run(lifeSlotWithGems([gem({ spellId: null, tier: 5, propertyIds: [propId('INCREASEDHEALING'), null, null] })]));
    expect(errorsOf(noSpell)).toEqual([]);
    expect(warningsOf(noSpell).map((i) => i.id)).toEqual(['slot-1-gem-nospell-0']);
  });

  it('warns on duplicate spells and class mismatches, honoring class swaps', () => {
    const dupSpell = run(lifeSlotWithGems([gem({ spellId: HEALING, tier: 1 }), gem({ spellId: HEALING, tier: 1 }), makeEmptyGem()]));
    expect(errorsOf(dupSpell)).toEqual([]);
    expect(warningsOf(dupSpell)).toHaveLength(1);
    expect(warningsOf(dupSpell)[0]).toMatchObject({ id: 'slot-1-gem-duplicate-1', severity: 'warning' });
    for (const part of ['Healing', 'Gem 1', 'Gem 2']) expect(warningsOf(dupSpell)[0].message).toContain(part);
    expect(run(lifeSlotWithGems([gem({ spellId: HEALING, tier: 1 }), gem({ spellId: spellId('Minor Healing'), tier: 1 }), makeEmptyGem()]))).toEqual([]);

    const offClass = run(lifeSlotWithGems([gem({ spellId: CHAOS_BOLT, tier: 1 })]));
    expect(errorsOf(offClass)).toEqual([]);
    expect(warningsOf(offClass)).toHaveLength(1);
    expect(warningsOf(offClass)[0]).toMatchObject({ id: 'slot-1-gem-class-0', severity: 'warning' });
    expect(warningsOf(offClass)[0].message).toContain('Chaos Bolt is Chaos');
    expect(warningsOf(offClass)[0].message).toContain('Aegis Angel is Life');
    const noCreature = buildWithSlot((s) => {
      s.creatureId = null; s.artifact.typeId = 'shield'; s.gems = [gem({ spellId: CHAOS_BOLT, tier: 1 })];
    });
    expect(errorsOf(run(noCreature))).toEqual([]);
    expect(warningsOf(run(noCreature)).map((i) => i.id)).toEqual(['team-empty']);
    expect(run(lifeSlotWithGems([gem({ spellId: HEALING, tier: 1 })]))).toEqual([]);

    const chaosWithLife = buildWithSlot((s) => {
      s.creatureId = CHAOS_CREATURE; s.artifact.typeId = 'sword';
      s.gems = [gem({ spellId: HEALING, tier: 5, propertyIds: [propId('SWAPCHAOS'), null, null] })];
    });
    expect(run(chaosWithLife)).toEqual([]);
    const chaosWithLifeNoSwap = buildWithSlot((s) => {
      s.creatureId = CHAOS_CREATURE; s.artifact.typeId = 'sword'; s.gems = [gem({ spellId: HEALING, tier: 5 })];
    });
    expect(warningsOf(run(chaosWithLifeNoSwap)).map((i) => i.id)).toEqual(['slot-1-gem-class-0']);
    expect(warningsOf(run(lifeSlotWithGems([gem({ spellId: CHAOS_BOLT, tier: 10, propertyIds: [propId('SWAPCHAOS'), null, null] })]))).map((i) => i.id))
      .toEqual(['slot-1-gem-class-0']);
    expect(run(lifeSlotWithGems([gem({ spellId: CHAOS_BOLT, tier: 10, propertyIds: [propId('SWAPLIFE'), null, null] })]))).toEqual([]);
  });

  it('enforces gem capacity and counts Spell Gem Slots trick materials', () => {
    const fourGems = [
      gem({ spellId: HEALING, tier: 1 }), gem({ spellId: spellId('Minor Healing'), tier: 1 }),
      gem({ spellId: spellId('Major Healing'), tier: 1 }), gem({ spellId: spellId('Resurrection'), tier: 1 }),
    ];
    expect(expectError(lifeSlotWithGems(fourGems), 'slot-1-gems-overflow')[0].message)
      .toContain('4 Spell Gems listed, but only 3 slots are available');
    expect(run(lifeSlotWithGems(fourGems, (s) => { s.artifact.tier = 25; s.artifact.trickSlots[0] = SPELL_GEM_SLOTS_MOD; }))).toEqual([]);
    const trick2Locked = lifeSlotWithGems(fourGems, (s) => { s.artifact.tier = 24; s.artifact.trickSlots[1] = SPELL_GEM_SLOTS_MOD; });
    expect(errorIds(trick2Locked)).toContain('slot-1-trick-locked-1');
    expect(errorIds(trick2Locked)).not.toContain('slot-1-gems-overflow');
    expect(run(lifeSlotWithGems([gem({ spellId: HEALING, tier: 1 })]))).toEqual([]);
    const threeGems = [gem({ spellId: HEALING, tier: 1 }), makeEmptyGem(), makeEmptyGem()];
    expect(run(lifeSlotWithGems(threeGems, (s) => { s.artifact.tier = 25; }))).toEqual([]);
    expect(run(lifeSlotWithGems([...threeGems, gem({ spellId: spellId('Resurrection'), tier: 1 })], (s) => {
      s.artifact.tier = 5; s.artifact.trickSlots[0] = SPELL_GEM_SLOTS_MOD;
    }))).toEqual([]);
  });
});

describe('validateBuild: anointments, perks, relics, cards and guilds', () => {
  it('enforces anointment caps, Royal bonuses, duplicates, eligibility and excluded perks', () => {
    const uniqueEligible = Array.from(new Set(ELIGIBLE_ANOINTMENTS));
    expect(uniqueEligible.length).toBeGreaterThanOrEqual(25);
    expect(uniqueEligible).not.toContain('perk:royal:highborn');
    const withAnointments = (ids: string[], configure?: (b: Build) => void): Build => {
      const b = legalBuild();
      b.anointments = [...ids];
      if (configure) configure(b);
      return b;
    };
    expect(run(withAnointments(uniqueEligible.slice(0, 5)))).toEqual([]);
    const over = withAnointments(uniqueEligible.slice(0, 6));
    const overIssues = expectError(over, 'anointments-cap');
    expect(errorsOf(overIssues)).toHaveLength(1);
    expect(overIssues[0].message).toContain('6 Anointments equipped');
    expect(overIssues[0].message).toContain('cap for this setup is 5');

    const royalConfig = (perks: Record<string, number>, ascension: boolean) => (b: Build) => {
      b.specializationId = 'spec:royal';
      b.perkRanks = { ...perks };
      b.ascensionAllSpecs = ascension;
    };
    const capCases = [
      [{ 'perk:royal:highborn': 1 }, false, 8], [{ 'perk:royal:highborn': 1 }, true, 10],
      [{ 'perk:royal:master-of-all': 1 }, false, 15],
      [{ 'perk:royal:highborn': 1, 'perk:royal:master-of-all': 1 }, false, 18],
      [{ 'perk:royal:highborn': 1, 'perk:royal:master-of-all': 1 }, true, 20],
    ] as [Record<string, number>, boolean, number][];
    for (const [perks, ascension, cap] of capCases) {
      expect(run(withAnointments(uniqueEligible.slice(0, cap), royalConfig(perks, ascension))), `Royal cap ${cap}`).toEqual([]);
      const overCap = expectError(withAnointments(uniqueEligible.slice(0, cap + 1), royalConfig(perks, ascension)), 'anointments-cap');
      expect(overCap[0].message).toContain(`cap for this setup is ${cap}`);
    }
    const nonRoyal = withAnointments(uniqueEligible.slice(0, 6), (x) => {
      x.perkRanks = { 'perk:royal:highborn': 1, 'perk:royal:master-of-all': 1 };
      x.ascensionAllSpecs = true;
    });
    expect(expectError(nonRoyal, 'anointments-cap')[0].message).toContain('cap for this setup is 5');

    const first = uniqueEligible[0];
    const dup = expectError(withAnointments([first, first]), `anoint-dup-${first}`);
    expect(errorsOf(dup)).toHaveLength(1);
    expect(dup[0].message).toContain(index.perkById.get(first)!.name);
    expect(errorIds(withAnointments(['perk:nope']))).toEqual(['anoint-bad-perk:nope']);
    const ascension = expectError(withAnointments(['perk:cleric:holy-burst']), 'anoint-ineligible-perk:cleric:holy-burst');
    expect(ascension[0].message).not.toContain('explicitly excluded');
    const excluded = data.perks.filter((p) => p.anointmentExcludedBy2_0);
    expect(excluded.length).toBeGreaterThan(0);
    for (const p of excluded) {
      expect(p.anointmentEligible, p.id).toBe(false);
      expect(expectError(withAnointments([p.id]), `anoint-ineligible-${p.id}`)[0].message).toContain('explicitly excluded in 2.0');
    }
    const byName = new Map(data.perks.map((p) => [p.name, p]));
    for (const name of data.rules.anointmentRules.excludedPerks) {
      expect(byName.get(name), name).toBeTruthy();
      expect(byName.get(name)!.anointmentEligible, name).toBe(false);
    }
    expect(run(withAnointments(['perk:astrologer:ascendant', 'perk:astrologer:cusp']))).toEqual([]);
  });

  it('validates perk rank boundaries for every specialization and ignores inactive specs', () => {
    const over = legalBuild();
    over.perkRanks['perk:cleric:greater-healing'] = 26;
    const issues = expectError(over, 'perk-rank-perk:cleric:greater-healing');
    expect(issues[0].message).toContain('ranks must be between 0 and 25 (currently 26)');
    const atMax = legalBuild();
    atMax.perkRanks['perk:cleric:greater-healing'] = 25;
    expect(run(atMax)).toEqual([]);
    const negative = legalBuild();
    negative.perkRanks['perk:cleric:greater-healing'] = -1;
    expect(errorIds(negative)).toEqual(['perk-rank-perk:cleric:greater-healing']);
    const zero = legalBuild();
    zero.perkRanks['perk:cleric:greater-healing'] = 0;
    expect(run(zero)).toEqual([]);
    const inactive = legalBuild();
    inactive.perkRanks['perk:hell-knight:blazing-soul'] = 999;
    inactive.perkRanks['perk:unassigned:abandoned-altar'] = 500;
    expect(run(inactive)).toEqual([]);
    const hk = legalBuild();
    hk.specializationId = 'spec:hell-knight';
    hk.perkRanks['perk:hell-knight:blazing-soul'] = 2;
    expect(errorIds(hk)).toEqual(['perk-rank-perk:hell-knight:blazing-soul']);

    for (const spec of data.specs) {
      const perkIds = spec.perkIds.map((id) => [id, index.perkById.get(id)!] as const);
      const maxed = legalBuild();
      maxed.specializationId = spec.id;
      if (spec.signatureCreatureId) maxed.party[0].creatureId = spec.signatureCreatureId;
      for (const [id, p] of perkIds) maxed.perkRanks[id] = p.ranks;
      expect(run(maxed), `${spec.id} at max ranks`).toEqual([]);
      const [firstId, firstPerk] = perkIds[0];
      const pushed = structuredClone(maxed);
      pushed.perkRanks[firstId] = firstPerk.ranks + 1;
      expect(errorIds(pushed), `${spec.id} ${firstId} over max`).toEqual([`perk-rank-${firstId}`]);
    }
  });

  it('validates relic plans, card targets and guild targets', () => {
    const ARBITER = relicId('Arbiter');
    const AMALGAM = relicId('Amalgam');
    const relicBuild = (configure: (b: Build) => void): Build => {
      const b = legalBuild();
      b.party[0].creatureId = LIFE_CREATURE;
      b.party[1].creatureId = FUSION_CREATURE;
      configure(b);
      return b;
    };
    expect(run(relicBuild((x) => { x.relics = [{ id: 'r1', relicId: ARBITER, bearer: 0, rank: 40 }]; }))).toEqual([]);
    for (const rank of [1, 100]) {
      expect(run(relicBuild((x) => { x.relics = [{ id: 'r1', relicId: ARBITER, bearer: 0, rank }]; })), `rank ${rank}`).toEqual([]);
    }
    for (const rank of [0, 101, -5]) {
      const b = relicBuild((x) => { x.relics = [{ id: 'r1', relicId: ARBITER, bearer: 0, rank }]; });
      const issues = expectWarning(b, 'relic-rank-r1');
      expect(errorsOf(issues)).toEqual([]);
      expect(issues.find((i) => i.id === 'relic-rank-r1')!.message).toContain('Arbiter');
    }
    const dupRelic = expectError(relicBuild((x) => {
      x.relics = [{ id: 'r1', relicId: ARBITER, bearer: 0, rank: 10 }, { id: 'r2', relicId: ARBITER, bearer: 1, rank: 10 }];
    }), 'relic-dup-r2');
    expect(errorsOf(dupRelic)).toHaveLength(1);
    expect(dupRelic[0].message).toContain('Arbiter is attuned more than once');
    expect(dupRelic[0].message).toContain('cannot be attuned to two creatures');
    const dupBearer = expectError(relicBuild((x) => {
      x.relics = [{ id: 'r1', relicId: ARBITER, bearer: 0, rank: 10 }, { id: 'r2', relicId: AMALGAM, bearer: 0, rank: 10 }];
    }), 'relic-bearer-dup-r2');
    expect(errorsOf(dupBearer)).toHaveLength(1);
    for (const part of ['Slot 1', 'Arbiter', 'Amalgam']) expect(dupBearer[0].message).toContain(part);
    expect(errorIds(relicBuild((x) => { x.relics = [{ id: 'r1', relicId: 'relic:nope', bearer: 0, rank: 10 }]; }))).toEqual(['relic-bad-r1']);
    expect(errorIds(relicBuild((x) => { x.relics = [{ id: 'r1', relicId: ARBITER, bearer: 6, rank: 10 }]; }))).toEqual(['relic-bearer-bad-r1']);
    expect(errorIds(relicBuild((x) => { x.relics = [{ id: 'r1', relicId: ARBITER, bearer: -1, rank: 10 }]; }))).toEqual(['relic-bearer-bad-r1']);
    const noBearer = expectWarning(relicBuild((x) => { x.relics = [{ id: 'r1', relicId: ARBITER, bearer: null, rank: 10 }]; }), 'relic-bearer-r1');
    expect(errorsOf(noBearer)).toEqual([]);
    expect(noBearer.find((i) => i.id === 'relic-bearer-r1')!.message).toContain('no bearer selected');
    const emptyBearer = expectWarning(relicBuild((x) => { x.relics = [{ id: 'r1', relicId: ARBITER, bearer: 2, rank: 10 }]; }), 'relic-bearer-empty-r1');
    expect(errorsOf(emptyBearer)).toEqual([]);
    expect(emptyBearer.find((i) => i.id === 'relic-bearer-empty-r1')!.message).toContain('Slot 3');
    expect(run(relicBuild((x) => { x.relics = [{ id: 'r1', relicId: null, bearer: 99, rank: 0 }]; }))).toEqual([]);

    const ANGEL = cardId('Angel');
    const okCards = legalBuild();
    okCards.cardTargets = { [ANGEL]: 3 };
    expect(run(okCards)).toEqual([]);
    for (const tier of [4, -1]) {
      const bad = legalBuild();
      bad.cardTargets = { [ANGEL]: tier };
      expect(expectError(bad, `card-${ANGEL}`)[0].message).toContain('card target must be between 1 and 3');
    }
    const zeroCard = legalBuild();
    zeroCard.cardTargets = { [ANGEL]: 0 };
    expect(run(zeroCard)).toEqual([]);
    const unknownCard = legalBuild();
    unknownCard.cardTargets = { 'cardset:nope': 99 };
    expect(run(unknownCard)).toEqual([]);

    expect(MAX_GUILD_RANK).toBe(50);
    expect(data.reference.guilds.map((g) => g.id)).toContain('life');
    const okGuilds = legalBuild();
    okGuilds.guildTargets = { life: MAX_GUILD_RANK, chaos: 0 };
    expect(run(okGuilds)).toEqual([]);
    for (const rank of [MAX_GUILD_RANK + 1, 999, -1, -50]) {
      const bad = legalBuild();
      bad.guildTargets = { life: rank };
      expect(expectError(bad, 'guild-life')[0].message).toContain(`Guild target ranks must be between 0 and ${MAX_GUILD_RANK}`);
    }

    const synthetic: ValidationIssue[] = [
      { id: 'e1', severity: 'error', scope: 'team', message: 'e1' },
      { id: 'w1', severity: 'warning', scope: 'slot', message: 'w1' },
      { id: 'w2', severity: 'warning', scope: 'build', message: 'w2' },
      { id: 'i1', severity: 'info', scope: 'team', message: 'i1' },
    ];
    expect(summarizeIssues(synthetic)).toEqual({ error: 1, warning: 2, info: 1 });
    expect(summarizeIssues([])).toEqual({ error: 0, warning: 0, info: 0 });
    expect(issuePriority('error')).toBe(0);
    expect(issuePriority('warning')).toBe(1);
    expect(issuePriority('info')).toBe(2);
    const b = createEmptyBuild(data.meta.snapshot);
    b.relics = [{ id: 'r1', relicId: 'relic:arbiter', bearer: null, rank: 5 }];
    expect(summarizeIssues(run(b))).toEqual({ error: 0, warning: 2, info: 1 });
  });
});

describe('fusion class, effective base stats and data-driven artifact tiers', () => {
  it('uses the fusion partner class and validates gems against it', () => {
    const fusedSlot = (primary: string, fusion: string | null) => {
      const slot = createEmptySlot();
      slot.creatureId = creatureId(primary);
      slot.fusionId = fusion ? creatureId(fusion) : null;
      return slot;
    };
    expect(index.creatureById.get(LIFE_CREATURE)?.klass).toBe('Life');
    expect(index.creatureById.get(creatureId('Smoke Devil'))?.klass).toBe('Chaos');
    expect(effectiveCreatureClass(fusedSlot('Aegis Angel', 'Smoke Devil'), index)).toBe('Chaos');
    expect(effectiveCreatureClass(fusedSlot('Aegis Angel', null), index)).toBe('Life');
    expect(effectiveCreatureClass(createEmptySlot(), index)).toBeNull();

    const b = createEmptyBuild(data.meta.snapshot);
    const slot = fusedSlot('Aegis Angel', 'Smoke Devil');
    slot.gems[0] = { spellId: 'spell:chaos-bolt', tier: 1, propertyIds: [null, null, null] };
    b.party[0] = slot;
    const classIssues = (build: Build) => validateBuild(build, data, index).filter((i) => i.id.includes('-gem-class-'));
    expect(classIssues(b)).toHaveLength(0);
    slot.gems[0].spellId = 'spell:healing';
    const wrong = classIssues(b);
    expect(wrong).toHaveLength(1);
    expect(wrong[0].severity).toBe('warning');
    expect(wrong[0].message).toMatch(/takes Smoke Devil's class \(Chaos\)/);
    const plain = createEmptyBuild(data.meta.snapshot);
    const plainSlot = fusedSlot('Aegis Angel', null);
    plainSlot.gems[0] = { spellId: 'spell:chaos-bolt', tier: 1, propertyIds: [null, null, null] };
    plain.party[0] = plainSlot;
    expect(classIssues(plain)[0].message).toMatch(/Aegis Angel is Life/);
  });

  it('averages and floors base stats with asymmetric fallbacks', () => {
    type BaseStats = { health: number; attack: number; intelligence: number; defense: number; speed: number; total: number };
    const makeStats = (health: number, attack: number, intelligence: number, defense: number, speed: number): BaseStats => ({
      health, attack, intelligence, defense, speed, total: health + attack + intelligence + defense + speed,
    });
    const withCreatures = (entries: Record<string, BaseStats | null>): DataIndexes => {
      const cloned = new Map(index.creatureById);
      for (const [id, stats] of Object.entries(entries)) {
        cloned.set(id, { ...cloned.get(LIFE_CREATURE)!, id, name: id, baseStats: stats });
      }
      return { ...index, creatureById: cloned };
    };
    expect(effectiveBaseStats(createEmptySlot(), index)).toBeNull();
    const noStats = withCreatures({ 'creature:no-stats-a': null, 'creature:no-stats-b': null });
    const emptyStatsSlot = createEmptySlot();
    emptyStatsSlot.creatureId = 'creature:no-stats-a';
    expect(effectiveBaseStats(emptyStatsSlot, noStats)).toBeNull();
    emptyStatsSlot.fusionId = 'creature:no-stats-b';
    expect(effectiveBaseStats(emptyStatsSlot, noStats)).toBeNull();

    const primary = index.creatureById.get(LIFE_CREATURE)!.baseStats!;
    const primarySlot = createEmptySlot();
    primarySlot.creatureId = LIFE_CREATURE;
    expect(effectiveBaseStats(primarySlot, index)).toMatchObject({
      health: primary.health, attack: primary.attack, intelligence: primary.intelligence, defense: primary.defense, speed: primary.speed,
    });
    const odd = withCreatures({ 'creature:odd-a': makeStats(5, 9, 11, 13, 15), 'creature:odd-b': makeStats(4, 8, 12, 12, 16) });
    const oddSlot = createEmptySlot();
    oddSlot.creatureId = 'creature:odd-a';
    oddSlot.fusionId = 'creature:odd-b';
    expect(effectiveBaseStats(oddSlot, odd)).toEqual({ health: 4, attack: 8, intelligence: 11, defense: 12, speed: 15, total: 50 });

    const partner = index.creatureById.get(FUSION_CREATURE)!.baseStats!;
    const realSlot = createEmptySlot();
    realSlot.creatureId = LIFE_CREATURE;
    realSlot.fusionId = FUSION_CREATURE;
    const expected = {
      health: Math.floor((primary.health + partner.health) / 2), attack: Math.floor((primary.attack + partner.attack) / 2),
      intelligence: Math.floor((primary.intelligence + partner.intelligence) / 2), defense: Math.floor((primary.defense + partner.defense) / 2),
      speed: Math.floor((primary.speed + partner.speed) / 2),
    };
    expect(effectiveBaseStats(realSlot, index)).toEqual({ ...expected, total: expected.health + expected.attack + expected.intelligence + expected.defense + expected.speed });

    const statsA = makeStats(30, 20, 15, 10, 5);
    const statsB = makeStats(12, 8, 6, 4, 2);
    const custom = withCreatures({
      'creature:only-a': statsA, 'creature:missing-a': null, 'creature:only-b': statsB, 'creature:missing-b': null,
    });
    const cases: [string | null, string | null, BaseStats][] = [
      ['creature:only-a', 'creature:missing-b', statsA],
      ['creature:missing-a', 'creature:only-b', statsB],
      ['creature:only-a', 'creature:does-not-exist', statsA],
      [null, 'creature:only-b', statsB],
    ];
    for (const [creature, fusion, expectedStats] of cases) {
      const s = createEmptySlot();
      s.creatureId = creature;
      s.fusionId = fusion;
      expect(effectiveBaseStats(s, custom)).toEqual(expectedStats);
    }
  });

  it('derives documented artifact tiers and honours customized rules', () => {
    const rules = artifactTierRules(data);
    expect(rules).toMatchObject({
      statSlotTiers: [3, 10, 35], trickSlotTiers: [5, 25], artifactTraitTier: 15, artifactSpellTier: 50,
      netherTier: 50, netherRequiresExtraUpgrade: true, maxTier: data.rules.artifactRules.maxTier,
    });
    expect(artifactSlotUnlocked({ tier: 15, requiresExtraUpgrade: false }, 15, false)).toBe(true);
    expect(artifactSlotUnlocked({ tier: 15, requiresExtraUpgrade: false }, 14, false)).toBe(false);
    expect(artifactSlotUnlocked({ tier: 50, requiresExtraUpgrade: true }, 50, false)).toBe(false);
    expect(artifactSlotUnlocked({ tier: 50, requiresExtraUpgrade: true }, 50, true)).toBe(true);
    expect(netherSlotUnlocked(49, true, data)).toBe(false);
    expect(netherSlotUnlocked(50, false, data)).toBe(false);
    expect(netherSlotUnlocked(50, true, data)).toBe(true);

    const customSlots = [
      { id: 'stat1', type: 'stat' as const, label: 'Stat Slot I', tier: 2 },
      { id: 'trick1', type: 'trick' as const, label: 'Trick Slot I', tier: 4 },
      { id: 'stat2', type: 'stat' as const, label: 'Stat Slot II', tier: 8 },
      { id: 'trait', type: 'trait' as const, label: 'Trait Slot', tier: 9 },
      { id: 'trick2', type: 'trick' as const, label: 'Trick Slot II', tier: 12 },
      { id: 'stat3', type: 'stat' as const, label: 'Stat Slot III', tier: 20 },
      { id: 'spell', type: 'spell' as const, label: 'Spell Slot', tier: 30 },
      { id: 'nether', type: 'nether' as const, label: 'Nether Slot', tier: 40, requiresExtraUpgrade: true },
    ];
    const custom = { ...data, rules: { ...data.rules, artifactSlots: customSlots } };
    expect(artifactTierRules(custom)).toMatchObject({
      statSlotTiers: [2, 8, 20], trickSlotTiers: [4, 12], artifactTraitTier: 9, artifactSpellTier: 30, netherTier: 40, netherRequiresExtraUpgrade: true,
    });
    const traitLocked = buildWithSlot((s) => { s.artifact.typeId = 'shield'; s.artifact.tier = 8; s.artifactTraitId = LORD_TRAIT; });
    expect(validateBuild(traitLocked, custom, index).map((i) => i.id)).toEqual(['slot-1-artifact-trait-locked']);
    traitLocked.party[0].artifact.tier = 9;
    expect(validateBuild(traitLocked, custom, index)).toEqual([]);
    const spellLocked = buildWithSlot((s) => { s.artifact.typeId = 'shield'; s.artifact.tier = 29; s.artifact.spellSlotId = HEALING; });
    expect(validateBuild(spellLocked, custom, index).map((i) => i.id)).toEqual(['slot-1-artifact-spell-locked']);
    spellLocked.party[0].artifact.tier = 30;
    expect(validateBuild(spellLocked, custom, index)).toEqual([]);
    expect(validateBuild(buildWithSlot((s) => { s.artifact.typeId = 'shield'; s.artifact.tier = 19; s.artifact.statSlots[2] = STAT_MOD; }), custom, index).map((i) => i.id))
      .toEqual(['slot-1-stat-locked-2']);
    expect(validateBuild(buildWithSlot((s) => { s.artifact.typeId = 'shield'; s.artifact.tier = 11; s.artifact.trickSlots[1] = TRICK_MOD; }), custom, index).map((i) => i.id))
      .toEqual(['slot-1-trick-locked-1']);
    const netherAt39 = buildWithSlot((s) => { s.artifact.typeId = 'shield'; s.artifact.tier = 39; s.artifact.extraUpgrade = true; s.nether.enabled = true; });
    expect(validateBuild(netherAt39, custom, index).map((i) => i.id).sort()).toEqual(['slot-1-artifact-extra-early', 'slot-1-nether-locked']);
    const netherAt40 = buildWithSlot((s) => { s.artifact.typeId = 'shield'; s.artifact.tier = 40; s.artifact.extraUpgrade = true; s.nether.enabled = true; });
    expect(validateBuild(netherAt40, custom, index)).toEqual([]);

    const noExtraSlots = data.rules.artifactSlots.map((rule) => (rule.type === 'nether' ? { ...rule, tier: 40, requiresExtraUpgrade: false } : rule));
    const relaxed = { ...data, rules: { ...data.rules, artifactSlots: noExtraSlots } };
    expect(artifactTierRules(relaxed).netherRequiresExtraUpgrade).toBe(false);
    expect(netherSlotUnlocked(40, false, relaxed)).toBe(true);
    expect(validateBuild(buildWithSlot((s) => { s.artifact.typeId = 'shield'; s.artifact.tier = 40; s.nether.enabled = true; }), relaxed, index)).toEqual([]);
  });
});

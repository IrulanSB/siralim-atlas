// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BASE_GEM_COUNT_FALLBACK, MAX_GUILD_RANK, activePerkPoints, anointmentCap, artifactCost, artifactSlotUnlocked, artifactTierRules,
  createEmptyBuild, createEmptySlot, defaultGemSlots, effectiveBaseStats, effectiveCreatureClass, extraGemSlots,
  fusedTraitId, gemSlotCount, isBuildLegal, isRoyalPerkActive, issuePriority, makeEmptyArtifact, makeEmptyGem, makeEmptyNether,
  netherSlotUnlocked, normalizeBuildGems, primaryTraitId, propSlotsForTier, relicCostTotal, specPerks,
  summarizeIssues, syncGemSlots, traitRefsForSlot, validateBuild,
} from './build';
import { buildIndexes } from './data';
import type { AppData, Build, DataIndexes, GemPlan, PartySlot, ValidationIssue } from './types';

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
const index: DataIndexes = buildIndexes(data);

// ---------------------------------------------------------------------------
// Fixture lookup helpers (resolve real IDs from the generated data)
// ---------------------------------------------------------------------------
function perk(id: string) {
  const found = index.perkById.get(id);
  if (!found) throw new Error(`Missing test fixture perk: ${id}`);
  return found;
}
function creatureId(name: string): string {
  const found = data.creatures.find((c) => c.name === name);
  if (!found) throw new Error(`Missing test fixture creature: ${name}`);
  return found.id;
}
function traitId(name: string): string {
  const found = data.traits.find((t) => t.name === name);
  if (!found) throw new Error(`Missing test fixture trait: ${name}`);
  return found.id;
}
function spellId(name: string): string {
  const found = data.spells.find((s) => s.name === name);
  if (!found) throw new Error(`Missing test fixture spell: ${name}`);
  return found.id;
}
function modId(key: string): string {
  const found = data.artifactMods.find((m) => m.key === key);
  if (!found) throw new Error(`Missing test fixture artifact mod: ${key}`);
  return found.id;
}
function propId(key: string): string {
  const found = data.gemProps.find((p) => p.key === key);
  if (!found) throw new Error(`Missing test fixture gem property: ${key}`);
  return found.id;
}
function relicId(name: string): string {
  const found = data.relics.find((r) => r.name === name);
  if (!found) throw new Error(`Missing test fixture relic: ${name}`);
  return found.id;
}
function cardId(family: string): string {
  const found = data.cards.find((c) => c.family === family);
  if (!found) throw new Error(`Missing test fixture card set: ${family}`);
  return found.id;
}

const LIFE_CREATURE = creatureId('Aegis Angel');
const FUSION_CREATURE = creatureId('Diamond Paragon');
const CHAOS_CREATURE = creatureId('Asura Blooddrinker');
const LORD_TRAIT = traitId('Lord of the Castle'); // doesNotStack: true
const RAPID_TRAIT = traitId('Rapid Regeneration'); // doesNotStack: false
const BULWARK_TRAIT = traitId('Bulwark');
const VIGOR_TRAIT = traitId('Vigor');
const HEALING = spellId('Healing');
const CHAOS_BOLT = spellId('Chaos Bolt');
const SPELL_GEM_SLOTS_MOD = modId('SPELLGEMSLOTS');
const TRICK_MOD = modId('DAMAGEREDUCTION');
const STAT_MOD = modId('HEALTH');
const ELIGIBLE_ANNOINTMENTS = data.perks.filter((p) => p.anointmentEligible).map((p) => p.id);

// ---------------------------------------------------------------------------
// Build / validation helpers
// ---------------------------------------------------------------------------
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

function withNether(
  fn: (slot: PartySlot) => void,
  artifact: { tier?: number; extraUpgrade?: boolean } = {},
): Build {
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

/** A Life creature with a plain shield artifact and the given spell gems. */
function lifeSlotWithGems(gems: GemPlan[], mutate?: (slot: PartySlot) => void): Build {
  return buildWithSlot((s) => {
    s.creatureId = LIFE_CREATURE;
    s.artifact.typeId = 'shield';
    if (mutate) mutate(s);
    s.gems = gems;
  });
}

function run(b: Build): ValidationIssue[] {
  return validateBuild(b, data, index);
}
function errorsOf(issues: ValidationIssue[]): ValidationIssue[] {
  return issues.filter((i) => i.severity === 'error');
}
function warningsOf(issues: ValidationIssue[]): ValidationIssue[] {
  return issues.filter((i) => i.severity === 'warning');
}
function errorIds(b: Build): string[] {
  return errorsOf(run(b)).map((i) => i.id);
}
function describeIssues(issues: ValidationIssue[]): string {
  return issues.map((i) => `${i.severity}:${i.id}:${i.message}`).join(' | ');
}
function expectError(b: Build, id: string): ValidationIssue[] {
  const issues = run(b);
  const found = errorsOf(issues).find((i) => i.id === id);
  expect(found, `expected error "${id}", got [${describeIssues(issues)}]`).toBeTruthy();
  return issues;
}
function expectWarning(b: Build, id: string): ValidationIssue[] {
  const issues = run(b);
  const found = warningsOf(issues).find((i) => i.id === id);
  expect(found, `expected warning "${id}", got [${describeIssues(issues)}]`).toBeTruthy();
  return issues;
}

// ===========================================================================
// Cost math
// ===========================================================================
describe('artifactCost', () => {
  const TIER_COST: [number, number][] = [
    [1, 1000],
    [3, 1500],
    [10, 3250],
    [15, 5750],
    [25, 12000],
    [35, 20750],
    [50, 75750],
  ];

  it.each(TIER_COST)('tier %i without the extra upgrade costs %i', (tier, tierCost) => {
    expect(artifactCost(tier, false, data)).toEqual({ tierCost, extraUpgrade: 0, total: tierCost });
  });

  it('adds the 25,000 post-50 extra upgrade at every tier it is requested', () => {
    expect(artifactCost(50, true, data)).toEqual({ tierCost: 75750, extraUpgrade: 25000, total: 100750 });
    for (const [tier, tierCost] of TIER_COST) {
      expect(artifactCost(tier, true, data)).toEqual({ tierCost, extraUpgrade: 25000, total: tierCost + 25000 });
    }
  });

  it('agrees with the documented cumulative costs in rules.json', () => {
    const rules = data.rules.artifactCosts;
    expect(rules.craft).toBe(1000);
    expect(artifactCost(1, false, data).tierCost).toBe(rules.craft);
    expect(artifactCost(50, false, data).tierCost).toBe(rules.cumulativeTo50);
    expect(artifactCost(50, true, data).total).toBe(rules.cumulativeAll);
    expect(rules.cumulativeTo50).toBe(75750);
    expect(rules.cumulativeAll).toBe(100750);
  });

  it('clamps tiers below 1 and above the max tier', () => {
    expect(artifactCost(0, false, data)).toEqual(artifactCost(1, false, data));
    expect(artifactCost(-12, false, data)).toEqual(artifactCost(1, false, data));
    expect(artifactCost(999, false, data)).toEqual(artifactCost(50, false, data));
    expect(artifactCost(50.4, false, data).tierCost).toBe(75750);
    expect(artifactCost(10.6, false, data).tierCost).toBe(artifactCost(11, false, data).tierCost);
  });
});

describe('relicCostTotal', () => {
  it('rank 1 costs only the 25,000 Piety unlock', () => {
    expect(relicCostTotal(1, data)).toEqual({ unlock: 25000, upgrades: 0, total: 25000 });
  });

  it('rank 2 costs 200 Piety to upgrade', () => {
    expect(relicCostTotal(2, data)).toEqual({ unlock: 25000, upgrades: 200, total: 25200 });
    expect(relicCostTotal(3, data).upgrades).toBe(200 + 300);
  });

  it('rank 10 sums 2..10 * 100 = 5,400 Piety (30,400 total)', () => {
    expect(relicCostTotal(10, data)).toEqual({ unlock: 25000, upgrades: 5400, total: 30400 });
  });

  it('rank 100 sums 2..100 * 100 = 504,900 Piety (529,900 total)', () => {
    // Note: rules.relicRules.upgradeNote calls 529,900 "total upgrades", but by its own formula
    // (targetRank * 100 per step) the upgrades alone are 504,900 and 529,900 is unlock + upgrades.
    expect(relicCostTotal(100, data)).toEqual({ unlock: 25000, upgrades: 504900, total: 529900 });
    expect(relicCostTotal(50, data)).toEqual({ unlock: 25000, upgrades: 127400, total: 152400 });
  });

  it('clamps ranks below 1 and above 100', () => {
    expect(relicCostTotal(0, data)).toEqual(relicCostTotal(1, data));
    expect(relicCostTotal(-4, data)).toEqual(relicCostTotal(1, data));
    expect(relicCostTotal(250, data)).toEqual(relicCostTotal(100, data));
    expect(relicCostTotal(100, data).total).toBe(relicCostTotal(99, data).total + 10000);
  });
});

// ===========================================================================
// Factories
// ===========================================================================
describe('build factories', () => {
  it('makeEmptyGem / makeEmptyArtifact / makeEmptyNether return fresh default shapes', () => {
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
  });

  it('createEmptySlot uses the requested gem count (default 3) and generates unique slot ids', () => {
    expect(createEmptySlot().gems).toHaveLength(3);
    expect(createEmptySlot(5).gems).toHaveLength(5);
    expect(createEmptySlot(0).gems).toHaveLength(0);
    expect(createEmptySlot().id).not.toBe(createEmptySlot().id);
  });

  it('createEmptyBuild starts as a legal empty 6-slot build', () => {
    const b = createEmptyBuild(data.meta.snapshot, 'My Build');
    expect(b.name).toBe('My Build');
    expect(b.dataVersion).toBe(data.meta.snapshot);
    expect(b.id.startsWith('build_')).toBe(true);
    expect(Number.isNaN(Date.parse(b.createdAt))).toBe(false);
    expect(b.updatedAt).toBe(b.createdAt);
    expect(b.notes).toBe('');
    expect(b.specializationId).toBeNull();
    expect(b.party).toHaveLength(6);
    expect(new Set(b.party.map((s) => s.id)).size).toBe(6);
    for (const slot of b.party) {
      expect(slot.creatureId).toBeNull();
      expect(slot.fusionId).toBeNull();
      expect(slot.artifact).toEqual(makeEmptyArtifact());
      expect(slot.artifactTraitId).toBeNull();
      expect(slot.nether).toEqual(makeEmptyNether());
      expect(slot.gems).toEqual([makeEmptyGem(), makeEmptyGem(), makeEmptyGem()]);
      expect(slot.notes).toBe('');
    }
    expect(b.perkRanks).toEqual({});
    expect(b.anointments).toEqual([]);
    expect(b.ascensionAllSpecs).toBe(false);
    expect(b.relics).toEqual([]);
    expect(b.cardTargets).toEqual({});
    expect(b.guildTargets).toEqual({});
    expect(b.isSample).toBeUndefined();
    expect(createEmptyBuild('x').name).toBe('Untitled build');
  });
});

// ===========================================================================
// Gem slot helpers
// ===========================================================================
describe('propSlotsForTier', () => {
  it.each([
    [0, 0], [1, 0], [2, 0], [4, 0],
    [5, 1], [6, 1], [9, 1],
    [10, 2], [11, 2], [14, 2],
    [15, 3], [16, 3], [50, 3],
  ])('tier %i allows %i property slots', (tier, expected) => {
    expect(propSlotsForTier(tier)).toBe(expected);
  });
});

describe('defaultGemSlots', () => {
  it('reads defaultSlots from rules and falls back to 3', () => {
    expect(BASE_GEM_COUNT_FALLBACK).toBe(3);
    expect(defaultGemSlots(data)).toBe(3);
    expect(defaultGemSlots(data)).toBe(data.rules.spellGemRules.defaultSlots);
    expect(defaultGemSlots(null)).toBe(3);
    expect(defaultGemSlots(undefined)).toBe(3);
    const custom = { ...data, rules: { ...data.rules, spellGemRules: { ...data.rules.spellGemRules, defaultSlots: 5 } } };
    expect(defaultGemSlots(custom)).toBe(5);
  });
});

describe('extraGemSlots and gemSlotCount', () => {
  it('counts +1 per artmod:spellgemslots trick slot and ignores other trick materials', () => {
    const empty = createEmptySlot();
    expect(extraGemSlots(empty, index)).toBe(0);
    expect(data.artifactMods.find((m) => m.id === SPELL_GEM_SLOTS_MOD)?.key).toBe('SPELLGEMSLOTS');

    const oneTrick = structuredClone(empty);
    oneTrick.artifact.trickSlots[0] = SPELL_GEM_SLOTS_MOD;
    expect(extraGemSlots(oneTrick, index)).toBe(1);

    const bothTricks = structuredClone(empty);
    bothTricks.artifact.trickSlots = [SPELL_GEM_SLOTS_MOD, SPELL_GEM_SLOTS_MOD];
    expect(extraGemSlots(bothTricks, index)).toBe(2);

    const otherTrick = structuredClone(empty);
    otherTrick.artifact.trickSlots[0] = TRICK_MOD;
    expect(extraGemSlots(otherTrick, index)).toBe(0);

    // Without the index the material cannot be resolved, so no bonus is assumed.
    expect(extraGemSlots(oneTrick)).toBe(0);
  });

  it('counts Nether extraGemSlots only while the Nether Slot is enabled, clamped to 0..8', () => {
    const slot = createEmptySlot();

    const disabled = structuredClone(slot);
    disabled.nether.extraGemSlots = 4;
    expect(extraGemSlots(disabled, index)).toBe(0);

    const enabled = structuredClone(slot);
    enabled.nether.enabled = true;
    enabled.nether.extraGemSlots = 3;
    expect(extraGemSlots(enabled, index)).toBe(3);

    enabled.nether.extraGemSlots = 0;
    expect(extraGemSlots(enabled, index)).toBe(0);

    enabled.nether.extraGemSlots = 99;
    expect(extraGemSlots(enabled, index)).toBe(8);

    enabled.nether.extraGemSlots = -4;
    expect(extraGemSlots(enabled, index)).toBe(0);

    const combined = structuredClone(disabled);
    combined.nether.enabled = true;
    combined.nether.extraGemSlots = 3;
    combined.artifact.trickSlots[0] = SPELL_GEM_SLOTS_MOD;
    expect(extraGemSlots(combined, index)).toBe(4);
  });

  it('gemSlotCount is the default 3 plus trick and Nether bonuses', () => {
    const slot = createEmptySlot();
    expect(gemSlotCount(slot, data, index)).toBe(3);

    const withTrick = structuredClone(slot);
    withTrick.artifact.trickSlots[1] = SPELL_GEM_SLOTS_MOD;
    expect(gemSlotCount(withTrick, data, index)).toBe(4);

    const withNether = structuredClone(slot);
    withNether.nether = { ...withNether.nether, enabled: true, extraGemSlots: 2 };
    expect(gemSlotCount(withNether, data, index)).toBe(5);

    const withBoth = structuredClone(withTrick);
    withBoth.nether = { ...withBoth.nether, enabled: true, extraGemSlots: 2 };
    expect(gemSlotCount(withBoth, data, index)).toBe(6);
  });
});

describe('syncGemSlots', () => {
  it('returns the same slot object when the gem count already matches', () => {
    const slot = createEmptySlot();
    expect(syncGemSlots(slot, data, index)).toBe(slot);
  });

  it('grows a short gem array with empty gems and preserves existing entries without mutating the input', () => {
    const slot = createEmptySlot(1);
    const first = gem({ spellId: HEALING, tier: 10, propertyIds: [propId('INCREASEDHEALING'), propId('DURATION'), null] });
    slot.gems[0] = first;
    const synced = syncGemSlots(slot, data, index);
    expect(synced).not.toBe(slot);
    expect(synced.id).toBe(slot.id);
    expect(synced.gems).toHaveLength(3);
    expect(synced.gems[0]).toEqual(first);
    expect(synced.gems[1]).toEqual(makeEmptyGem());
    expect(synced.gems[2]).toEqual(makeEmptyGem());
    // original untouched
    expect(slot.gems).toHaveLength(1);
    expect(slot.gems[0]).toEqual(first);
  });

  it('fills a slot that has no gems at all', () => {
    const slot = createEmptySlot(0);
    const synced = syncGemSlots(slot, data, index);
    expect(synced.gems).toEqual([makeEmptyGem(), makeEmptyGem(), makeEmptyGem()]);
  });

  it('shrinks an oversized gem array by keeping the first entries', () => {
    const slot = createEmptySlot(7);
    slot.gems = slot.gems.map((_, i) => gem({ tier: Math.min(15, i + 1) }));
    const synced = syncGemSlots(slot, data, index);
    expect(synced.gems).toHaveLength(3);
    expect(synced.gems.map((g) => g.tier)).toEqual([1, 2, 3]);
    expect(slot.gems).toHaveLength(7);
  });

  it('keeps planned gems on slot shrink when preserveOverflow is set, so validation can flag the overflow', () => {
    // 3 base + 2 Nether extra slots = 5 gems planned.
    const slot = createEmptySlot(5);
    slot.nether = { ...slot.nether, enabled: true, extraGemSlots: 2 };
    slot.gems = slot.gems.map((_, i) => gem({ tier: Math.min(15, i + 1) }));
    // Lowering the Nether bonus to 0 would trim with the default behaviour...
    const lowered = { ...slot, nether: { ...slot.nether, extraGemSlots: 0 } };
    expect(syncGemSlots(lowered, data, index).gems).toHaveLength(3);
    // ...but editing keeps all 5 plans unchanged and validation reports the overflow error.
    const kept = syncGemSlots(lowered, data, index, true);
    expect(kept.gems).toHaveLength(5);
    expect(kept.gems.map((g) => g.tier)).toEqual([1, 2, 3, 4, 5]);
    const b = createEmptyBuild(data.meta.snapshot);
    b.party[0] = kept;
    const overflow = validateBuild(b, data, index).filter((i) => i.id === 'slot-1-gems-overflow');
    expect(overflow).toHaveLength(1);
    expect(overflow[0].severity).toBe('error');
    // Restoring the slot bonus clears the error without re-entering any gem.
    const restored = syncGemSlots(kept, data, index, true);
    restored.nether = { ...restored.nether, extraGemSlots: 2 };
    expect(restored.gems).toHaveLength(5);
    b.party[0] = restored;
    expect(validateBuild(b, data, index).filter((i) => i.id === 'slot-1-gems-overflow')).toHaveLength(0);
  });

  it('targets the trick-slot and Nether-extended gem count', () => {
    const tricky = createEmptySlot(3);
    tricky.artifact.trickSlots[0] = SPELL_GEM_SLOTS_MOD;
    expect(syncGemSlots(tricky, data, index).gems).toHaveLength(4);
    expect(tricky.gems).toHaveLength(3);

    const nether = createEmptySlot(3);
    nether.nether = { ...nether.nether, enabled: true, extraGemSlots: 2 };
    const syncedNether = syncGemSlots(nether, data, index);
    expect(syncedNether.gems).toHaveLength(5);
    expect(syncedNether.gems.slice(3)).toEqual([makeEmptyGem(), makeEmptyGem()]);

    const netherOff = createEmptySlot(3);
    netherOff.nether = { ...netherOff.nether, enabled: false, extraGemSlots: 2 };
    expect(syncGemSlots(netherOff, data, index)).toBe(netherOff);

    const overflow = createEmptySlot(8);
    overflow.artifact.trickSlots = [SPELL_GEM_SLOTS_MOD, null];
    overflow.nether = { ...overflow.nether, enabled: true, extraGemSlots: 2 };
    expect(syncGemSlots(overflow, data, index).gems).toHaveLength(6);
  });
});

describe('normalizeBuildGems', () => {
  it('returns the same build when every slot already has the right gem count', () => {
    const b = legalBuild();
    expect(normalizeBuildGems(b, data, index)).toBe(b);
  });

  it('resizes only mismatched slots and preserves build identity', () => {
    const b = legalBuild();
    b.party[0] = createEmptySlot(1);
    b.party[0].gems[0] = gem({ spellId: HEALING, tier: 5, propertyIds: [propId('INCREASEDHEALING'), null, null] });
    b.party[3] = createEmptySlot(6);
    b.party[4].artifact.trickSlots[0] = SPELL_GEM_SLOTS_MOD;
    const normalized = normalizeBuildGems(b, data, index);
    expect(normalized).not.toBe(b);
    expect(normalized.id).toBe(b.id);
    expect(normalized.name).toBe(b.name);
    expect(normalized.party[0].gems).toHaveLength(3);
    expect(normalized.party[0].gems[0].spellId).toBe(HEALING);
    expect(normalized.party[3].gems).toHaveLength(3);
    expect(normalized.party[4].gems).toHaveLength(4);
    expect(normalized.party[5]).toBe(b.party[5]);
    // input untouched
    expect(b.party[0].gems).toHaveLength(1);
    expect(b.party[3].gems).toHaveLength(6);
    expect(b.party[4].gems).toHaveLength(3);
  });
});

// ===========================================================================
// Perk helpers
// ===========================================================================
describe('specPerks', () => {
  it('returns exactly the perks owned by the chosen specialization', () => {
    const b = legalBuild();
    const perks = specPerks(b, data);
    expect(perks).toHaveLength(16);
    expect(perks.every((p) => p.specId === 'spec:cleric')).toBe(true);
    expect(new Set(perks.map((p) => p.id))).toEqual(new Set(index.specById.get('spec:cleric')!.perkIds));
    expect(perks.map((p) => p.id)).toContain('perk:cleric:consecrated-ground');
  });

  it('returns nothing without a valid specialization', () => {
    const b = legalBuild();
    b.specializationId = null;
    expect(specPerks(b, data)).toEqual([]);
    b.specializationId = 'spec:nope';
    expect(specPerks(b, data)).toEqual([]);
  });

  it('resolves a non-empty, internally consistent perk tree for every specialization', () => {
    for (const spec of data.specs) {
      const b = legalBuild();
      b.specializationId = spec.id;
      const perks = specPerks(b, data);
      expect(perks.length, spec.id).toBeGreaterThan(0);
      expect(perks.map((p) => p.id).sort(), spec.id).toEqual([...spec.perkIds].sort());
      expect(perks.every((p) => p.specId === spec.id), spec.id).toBe(true);
    }
  });
});

describe('activePerkPoints', () => {
  it('counts only the active specialization and weights ranks by costPerRank', () => {
    expect(perk('perk:cleric:consecrated-ground').costPerRank).toBe(100);
    expect(perk('perk:cleric:greater-healing').costPerRank).toBe(4);
    expect(perk('perk:cleric:guardian-angel').costPerRank).toBe(5);
    expect(perk('perk:cleric:inner-light').costPerRank).toBe(3);

    const b = legalBuild();
    b.perkRanks = {
      'perk:cleric:consecrated-ground': 1, // 100
      'perk:cleric:greater-healing': 10, // 40
      'perk:cleric:guardian-angel': 5, // 25
      'perk:cleric:inner-light': 5, // 15
      'perk:hell-knight:blazing-soul': 1, // other spec -> ignored
      'perk:astrologer:ascendant': 1, // other spec -> ignored
      'perk:cleric:not-a-real-perk': 3, // unknown -> ignored
    };
    const result = activePerkPoints(b, data);
    expect(result.spent).toBe(180);
    expect(result.ranks).toEqual({
      'perk:cleric:consecrated-ground': 1,
      'perk:cleric:greater-healing': 10,
      'perk:cleric:guardian-angel': 5,
      'perk:cleric:inner-light': 5,
    });
    expect(Object.keys(result.ranks).every((id) => id.startsWith('perk:cleric:'))).toBe(true);
  });

  it('clamps out-of-range ranks, rounds fractions, and omits zero, negative, and NaN values', () => {
    const b = legalBuild();
    b.perkRanks = {
      'perk:cleric:greater-healing': 999, // clamped to max 25 ranks * 4 = 100
      'perk:cleric:guardian-angel': -4, // omitted
      'perk:cleric:inner-light': 2.6, // rounded to 3 ranks * 3 = 9
      'perk:cleric:radiance': Number.NaN, // omitted
      'perk:cleric:revelation': 0, // omitted
    };
    const result = activePerkPoints(b, data);
    expect(result.ranks).toEqual({ 'perk:cleric:greater-healing': 25, 'perk:cleric:inner-light': 3 });
    expect(result.spent).toBe(109);
  });

  it('returns zero for builds without a valid specialization', () => {
    const b = legalBuild();
    b.perkRanks = { 'perk:cleric:greater-healing': 10 };
    b.specializationId = null;
    expect(activePerkPoints(b, data)).toEqual({ spent: 0, ranks: {} });
    b.specializationId = 'spec:nope';
    expect(activePerkPoints(b, data)).toEqual({ spent: 0, ranks: {} });
  });

  it('matches the raw cost sum for a full rank-1 purchase on every specialization', () => {
    for (const spec of data.specs) {
      const b = legalBuild();
      b.specializationId = spec.id;
      const expected: Record<string, number> = {};
      let spent = 0;
      for (const p of data.perks.filter((x) => x.specId === spec.id)) {
        if (p.ranks >= 1) {
          expected[p.id] = 1;
          spent += p.costPerRank;
        }
      }
      b.perkRanks = expected;
      const result = activePerkPoints(b, data);
      expect(result.spent, spec.id).toBe(spent);
      expect(result.ranks, spec.id).toEqual(expected);
    }
  });
});

describe('isRoyalPerkActive / anointmentCap', () => {
  it('Royal perk IDs exist as expected', () => {
    expect(perk('perk:royal:highborn')).toMatchObject({ name: 'Highborn', specName: 'Royal', specId: 'spec:royal' });
    expect(perk('perk:royal:master-of-all')).toMatchObject({ name: 'Master of All', specName: 'Royal', specId: 'spec:royal' });
    expect(data.rules.anointmentRules.royal).toEqual({ highbornExtra: 3, highbornAscensionExtra: 5, masterOfAllExtra: 10 });
  });

  it('isRoyalPerkActive only recognizes purchased Royal perks under the Royal specialization', () => {
    const b = legalBuild();
    expect(isRoyalPerkActive(b, data, 'Highborn')).toBe(false);
    b.perkRanks['perk:royal:highborn'] = 1;
    // Cleric is active, so a stray Royal rank does not count.
    expect(isRoyalPerkActive(b, data, 'Highborn')).toBe(false);

    const royal = legalBuild();
    royal.specializationId = 'spec:royal';
    expect(isRoyalPerkActive(royal, data, 'Highborn')).toBe(false);
    expect(isRoyalPerkActive(royal, data, 'Master of All')).toBe(false);
    royal.perkRanks['perk:royal:highborn'] = 1;
    expect(isRoyalPerkActive(royal, data, 'Highborn')).toBe(true);
    expect(isRoyalPerkActive(royal, data, 'Master of All')).toBe(false);
    royal.perkRanks['perk:royal:master-of-all'] = 1;
    expect(isRoyalPerkActive(royal, data, 'Master of All')).toBe(true);
    expect(isRoyalPerkActive(royal, data, 'Not a perk')).toBe(false);

    royal.perkRanks['perk:royal:highborn'] = 0;
    expect(isRoyalPerkActive(royal, data, 'Highborn')).toBe(false);
    royal.perkRanks['perk:royal:highborn'] = -1;
    expect(isRoyalPerkActive(royal, data, 'Highborn')).toBe(false);

    const noSpec = legalBuild();
    noSpec.specializationId = null;
    noSpec.perkRanks['perk:royal:highborn'] = 1;
    expect(isRoyalPerkActive(noSpec, data, 'Highborn')).toBe(false);
    noSpec.specializationId = 'spec:nope';
    expect(isRoyalPerkActive(noSpec, data, 'Highborn')).toBe(false);
  });

  it('starts at the base cap of 5', () => {
    expect(data.rules.anointmentRules.baseCap).toBe(5);
    expect(anointmentCap(createEmptyBuild(data.meta.snapshot), data)).toBe(5);
    expect(anointmentCap(legalBuild(), data)).toBe(5);
  });

  it('Royal Highborn adds +3, or +5 with ascensionAllSpecs', () => {
    const b = legalBuild();
    b.specializationId = 'spec:royal';
    b.perkRanks['perk:royal:highborn'] = 1;
    expect(anointmentCap(b, data)).toBe(8);
    b.ascensionAllSpecs = true;
    expect(anointmentCap(b, data)).toBe(10);
    b.ascensionAllSpecs = false;
    expect(anointmentCap(b, data)).toBe(8);
  });

  it('Royal Master of All adds +10, alone and stacked with Highborn', () => {
    const b = legalBuild();
    b.specializationId = 'spec:royal';
    b.perkRanks['perk:royal:master-of-all'] = 1;
    expect(anointmentCap(b, data)).toBe(15);
    b.perkRanks['perk:royal:highborn'] = 1;
    expect(anointmentCap(b, data)).toBe(18);
    b.ascensionAllSpecs = true;
    expect(anointmentCap(b, data)).toBe(20);
  });

  it('non-Royal builds stay at 5 even with Royal perk ranks set', () => {
    const b = legalBuild(); // Cleric
    b.perkRanks['perk:royal:highborn'] = 1;
    b.perkRanks['perk:royal:master-of-all'] = 1;
    b.ascensionAllSpecs = true;
    expect(anointmentCap(b, data)).toBe(5);
    b.specializationId = null;
    expect(anointmentCap(b, data)).toBe(5);
  });
});

describe('trait helpers', () => {
  it('traitRefsForSlot lists Innate, Fused, Artifact Trait, and enabled Nether Stone traits in order', () => {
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
  });

  it('traitRefsForSlot ignores disabled Nether traits and unknown ids', () => {
    const slot = createEmptySlot();
    slot.nether.traitIds[0] = BULWARK_TRAIT; // disabled
    expect(traitRefsForSlot(slot, index)).toEqual([]);

    slot.creatureId = 'creature:nope';
    slot.fusionId = 'creature:nope';
    slot.artifactTraitId = null;
    slot.nether.enabled = true;
    expect(traitRefsForSlot(slot, index)).toEqual([{ traitId: BULWARK_TRAIT, source: 'Nether Stone' }]);

    // Artifact Trait ids are passed through as-is; validateBuild reports unknown ones separately.
    slot.artifactTraitId = 'trait:nope';
    expect(traitRefsForSlot(slot, index)).toEqual([
      { traitId: 'trait:nope', source: 'Artifact Trait' },
      { traitId: BULWARK_TRAIT, source: 'Nether Stone' },
    ]);
  });

  it('primaryTraitId and fusedTraitId resolve creature traits', () => {
    const slot = createEmptySlot();
    expect(primaryTraitId(slot, index)).toBeNull();
    expect(fusedTraitId(slot, index)).toBeNull();
    slot.creatureId = LIFE_CREATURE;
    slot.fusionId = FUSION_CREATURE;
    expect(primaryTraitId(slot, index)).toBe('trait:hand-of-light');
    expect(fusedTraitId(slot, index)).toBe('trait:diamond-attunement');
    slot.creatureId = 'creature:nope';
    slot.fusionId = 'creature:nope';
    expect(primaryTraitId(slot, index)).toBeNull();
    expect(fusedTraitId(slot, index)).toBeNull();
  });
});

// ===========================================================================
// validateBuild - baseline + samples
// ===========================================================================
describe('validateBuild: baseline', () => {
  it('empty build warns that no creatures are chosen and notes the missing specialization', () => {
    const b = createEmptyBuild(data.meta.snapshot);
    const issues = run(b);
    expect(errorsOf(issues)).toEqual([]);
    expect(warningsOf(issues)).toHaveLength(1);
    expect(issues).toHaveLength(2);
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'team-empty', severity: 'warning', scope: 'team', field: 'party', message: 'No creatures chosen yet.' }),
      expect.objectContaining({ id: 'team-no-spec', severity: 'info', scope: 'team', field: 'specialization' }),
    ]));
    expect(summarizeIssues(issues)).toEqual({ error: 0, warning: 1, info: 1 });
  });

  it('a legal build with a specialization and a creature produces no issues at all', () => {
    expect(run(legalBuild())).toEqual([]);
  });

  it('clears the empty-party warning as soon as one creature is chosen', () => {
    const b = createEmptyBuild(data.meta.snapshot);
    b.specializationId = 'spec:cleric';
    expect(warningsOf(run(b)).map((i) => i.id)).toEqual(['team-empty']);
    b.party[2].creatureId = LIFE_CREATURE;
    expect(run(b)).toEqual([]);
  });

  it('flags unknown specialization ids', () => {
    const b = legalBuild();
    b.specializationId = 'spec:nope';
    expect(errorIds(b)).toEqual(['team-bad-spec']);
  });

  it('flags unknown creature and fusion ids', () => {
    const b = buildWithSlot((s) => {
      s.creatureId = 'creature:nope';
      s.fusionId = 'creature:also-nope';
    });
    expect(errorIds(b)).toEqual(['slot-1-creature-bad', 'slot-1-fusion-bad']);
  });

  it('flags self-fusion as an error on the fusion field', () => {
    const b = buildWithSlot((s) => {
      s.creatureId = LIFE_CREATURE;
      s.fusionId = LIFE_CREATURE;
    });
    const issues = run(b);
    const self = issues.find((i) => i.id === 'slot-1-fusion-self');
    expect(self).toBeTruthy();
    expect(self).toMatchObject({ severity: 'error', scope: 'slot', slotIndex: 0, field: 'fusion' });
    expect(self!.message).toContain('cannot be fused with itself');
    expect(errorsOf(issues).map((i) => i.id)).toEqual(['slot-1-fusion-self']);
  });

  it('flags a fusion partner without a primary creature as an orphan error', () => {
    const b = buildWithSlot((s) => {
      s.creatureId = null;
      s.fusionId = FUSION_CREATURE;
    });
    const issues = expectError(b, 'slot-1-fusion-orphan');
    const orphan = issues.find((i) => i.id === 'slot-1-fusion-orphan')!;
    expect(orphan).toMatchObject({ severity: 'error', scope: 'slot', slotIndex: 0, field: 'fusion' });
    expect(orphan.message).toContain('without a primary creature');
    expect(orphan.message).toContain('Slot 1');
    expect(errorsOf(issues).map((i) => i.id)).toEqual(['slot-1-fusion-orphan']);

    // Unknown orphan partner reports both the unknown reference and the orphan condition.
    const unknown = buildWithSlot((s) => {
      s.creatureId = null;
      s.fusionId = 'creature:nope';
    });
    expect(errorIds(unknown).sort()).toEqual(['slot-1-fusion-bad', 'slot-1-fusion-orphan']);
    // Clearing the partner removes the orphan error.
    const cleared = buildWithSlot((s) => {
      s.creatureId = null;
      s.fusionId = null;
    });
    expect(errorIds(cleared)).not.toContain('slot-1-fusion-orphan');
  });

  it('allows the same fusion partner species across different slots', () => {
    const b = legalBuild();
    b.party[0].creatureId = LIFE_CREATURE;
    b.party[0].fusionId = FUSION_CREATURE;
    b.party[1].creatureId = CHAOS_CREATURE;
    b.party[1].fusionId = FUSION_CREATURE;
    // Two identical species in separate slots (same primary and partner) is also allowed.
    b.party[2].creatureId = LIFE_CREATURE;
    b.party[2].fusionId = FUSION_CREATURE;
    expect(run(b)).toEqual([]);
  });

  it('errors when a specialization signature creature appears more than once across primary and fusion slots', () => {
    const animatus = creatureId('Animatus');
    const herbling = creatureId('Herbling');

    const duplicatePrimaries = legalBuild();
    duplicatePrimaries.party[0].creatureId = animatus;
    duplicatePrimaries.party[1].creatureId = animatus;
    expect(errorIds(duplicatePrimaries)).toEqual([`team-signature-duplicate-${animatus}`]);
    const message = run(duplicatePrimaries).find((i) => i.id === `team-signature-duplicate-${animatus}`)!.message;
    expect(message).toContain('Animatus can only appear once in a party');
    expect(message).toContain('found 2 times');
    expect(isBuildLegal(duplicatePrimaries, data, index)).toBe(false);

    const primaryAndFusion = legalBuild();
    primaryAndFusion.party[0].fusionId = animatus;
    primaryAndFusion.party[1].creatureId = animatus;
    expect(errorIds(primaryAndFusion)).toEqual([`team-signature-duplicate-${animatus}`]);

    // Distinct signature creatures may coexist, and ordinary duplicate species remain legal.
    const distinct = legalBuild();
    distinct.party[0].creatureId = animatus;
    distinct.party[1].creatureId = herbling;
    expect(run(distinct)).toEqual([]);
    expect(isBuildLegal(distinct, data, index)).toBe(true);
  });
});

describe('Animatus positional perk conflicts (warnings)', () => {
  const ANIMATUS = creatureId('Animatus');
  const POSITIONAL = [
    ['perk:animator:endowment', 1],
    ['perk:animator:molecular-betrayal', 2],
    ['perk:animator:cogmind', 3],
    ['perk:animator:damnation-s-edge', 4],
    ['perk:animator:forged-by-pain', 5],
  ] as const;
  function animatorBuild(animatusSlotIndex: number | null, perkId: string | null, rank = 1): Build {
    const b = createEmptyBuild(data.meta.snapshot, 'Animatus positional');
    b.specializationId = 'spec:animator';
    b.party.forEach((slot, i) => { slot.creatureId = i === animatusSlotIndex ? ANIMATUS : FILLER_CREATURES[i]!; });
    if (perkId) b.perkRanks[perkId] = rank;
    return b;
  }
  // Six distinct non-Animatus creatures keep the fixture free of unrelated duplicate warnings.
  const FILLER_CREATURES = ['Aegis Angel', 'Diamond Paragon', 'Smoke Devil', 'Asura Blooddrinker', 'Unguided Psychic', 'Herbling']
    .map((name) => creatureId(name));

  it('warns (not errors) when Animatus in Slot 3 disables Molecular Betrayal', () => {
    const b = animatorBuild(2, 'perk:animator:molecular-betrayal');
    const before = structuredClone(b);
    const issues = run(b);
    const hit = issues.filter((i) => i.id === 'team-animator-slot-conflict-perk:animator:molecular-betrayal');
    expect(hit).toHaveLength(1);
    expect(hit[0]).toMatchObject({ severity: 'warning', scope: 'team', slotIndex: 2, field: 'party' });
    expect(hit[0].message).toContain('Molecular Betrayal');
    expect(hit[0].message).toContain('Slot 3');
    expect(errorIds(b)).toEqual([]);
    expect(isBuildLegal(b, data, index)).toBe(true);
    expect(b).toEqual(before); // no auto-change / reorder
  });

  it('does not warn when Animatus is in any other slot', () => {
    for (const [perkId, targetIndex] of POSITIONAL) {
      for (let slot = 0; slot < 6; slot += 1) {
        const b = animatorBuild(slot, perkId, 1);
        const conflict = run(b).filter((i) => i.id === `team-animator-slot-conflict-${perkId}`);
        expect(conflict, `${perkId} Animatus slot ${slot + 1}`).toHaveLength(slot === targetIndex ? 1 : 0);
      }
    }
  });

  it('counts an Anointment at rank 1 as active for the conflict warning', () => {
    const b = animatorBuild(2, null);
    b.specializationId = 'spec:cleric';
    b.anointments = ['perk:animator:molecular-betrayal'];
    const hit = run(b).filter((i) => i.id === 'team-animator-slot-conflict-perk:animator:molecular-betrayal');
    expect(hit).toHaveLength(1);
    expect(hit[0].severity).toBe('warning');
    // The same warning reports the active Anointment rank from activePerkRank.
    expect(hit[0].message).toContain('Molecular Betrayal');
  });

  it('emits no positional conflict when Animatus is absent from the party', () => {
    const b = animatorBuild(null, 'perk:animator:molecular-betrayal', 5);
    expect(run(b).filter((i) => i.id.startsWith('team-animator-slot-conflict-'))).toEqual([]);
  });
});

describe('manual Spell Gem slot bonus', () => {
  it('expands capacity, counts gems and validates integer 0..8', () => {
    const b = legalBuild();
    b.party[0].gemSlotBonus = 2;
    b.party[0].gems = Array.from({ length: 5 }, makeEmptyGem);
    expect(extraGemSlots(b.party[0], index)).toBe(2);
    expect(gemSlotCount(b.party[0], data, index, b, 0)).toBe(5);
    expect(errorsOf(run(b))).toEqual([]);

    const clean = legalBuild();
    clean.party[0].gemSlotBonus = 0;
    expect(run(clean).filter((i) => i.severity === 'error')).toEqual([]);

    for (const bad of [9, -1, 1.5, Number.NaN, '2' as unknown as number]) {
      const invalid = legalBuild();
      invalid.party[0].gemSlotBonus = bad;
      const found = errorsOf(run(invalid)).find((i) => i.id === 'slot-1-gem-slot-bonus');
      expect(found, String(bad)).toBeTruthy();
    }
  });

  it('normalizeBuildGems clamps/clears the manual bonus and syncs capacity', () => {
    const cleared = legalBuild();
    cleared.party[0].gemSlotBonus = 0;
    const normalizedZero = normalizeBuildGems(cleared, data, index);
    expect('gemSlotBonus' in normalizedZero.party[0]).toBe(false);
    expect(normalizedZero.party[0].gems).toHaveLength(3);

    const clamped = legalBuild();
    clamped.party[0].gemSlotBonus = 99;
    const normalized = normalizeBuildGems(clamped, data, index);
    expect(normalized.party[0].gemSlotBonus).toBe(8);
    expect(normalized.party[0].gems).toHaveLength(11);

    const fractional = legalBuild();
    fractional.party[0].gemSlotBonus = 2.4;
    expect(normalizeBuildGems(fractional, data, index).party[0].gemSlotBonus).toBe(2);
  });
});

describe('shared build library shard', () => {
  it('loads a consistent sharedBuilds shard and every published build is legally valid', () => {
    expect(Array.isArray(data.sharedBuilds.builds)).toBe(true);
    expect(data.sharedBuilds.builds.length).toBe(data.sharedBuilds.meta.count);
    expect(data.sharedBuilds.builds.length).toBe(data.meta.counts.sharedBuilds);
    expect(new Set(data.sharedBuilds.builds.map((b) => b.id)).size).toBe(data.sharedBuilds.builds.length);
    for (const record of data.sharedBuilds.builds) {
      expect(record.id).toMatch(/^shared:/);
      expect(record.buildName.length).toBeGreaterThan(0);
      expect(record.extras.missing.length, record.id).toBeGreaterThanOrEqual(0);
      expect(run(record.build).filter((i) => i.severity === 'error'), record.name).toEqual([]);
    }
  });
});
// ===========================================================================
// validateBuild - artifact slots and materials
// ===========================================================================
describe('validateBuild: artifact slots', () => {
  it('Artifact Trait Slot unlocks at tier 15', () => {
    const at14 = buildWithSlot((s) => {
      s.artifact.typeId = 'shield';
      s.artifact.tier = 14;
      s.artifactTraitId = LORD_TRAIT;
    });
    expect(errorIds(at14)).toEqual(['slot-1-artifact-trait-locked']);

    const at15 = buildWithSlot((s) => {
      s.artifact.typeId = 'shield';
      s.artifact.tier = 15;
      s.artifactTraitId = LORD_TRAIT;
    });
    expect(run(at15)).toEqual([]);
  });

  it('flags unknown Artifact Trait ids even when the slot is unlocked', () => {
    const b = buildWithSlot((s) => {
      s.artifact.typeId = 'shield';
      s.artifact.tier = 15;
      s.artifactTraitId = 'trait:nope';
    });
    expect(errorIds(b)).toEqual(['slot-1-artifact-trait-bad']);
  });

  it('Trick Slots unlock at tiers 5 and 25', () => {
    const trick1At4 = buildWithSlot((s) => {
      s.artifact.typeId = 'sword';
      s.artifact.tier = 4;
      s.artifact.trickSlots[0] = TRICK_MOD;
    });
    expect(errorIds(trick1At4)).toEqual(['slot-1-trick-locked-0']);

    const trick1At5 = buildWithSlot((s) => {
      s.artifact.typeId = 'sword';
      s.artifact.tier = 5;
      s.artifact.trickSlots[0] = TRICK_MOD;
    });
    expect(run(trick1At5)).toEqual([]);

    const trick2At24 = buildWithSlot((s) => {
      s.artifact.typeId = 'sword';
      s.artifact.tier = 24;
      s.artifact.trickSlots[1] = TRICK_MOD;
    });
    expect(errorIds(trick2At24)).toEqual(['slot-1-trick-locked-1']);

    const trick2At25 = buildWithSlot((s) => {
      s.artifact.typeId = 'sword';
      s.artifact.tier = 25;
      s.artifact.trickSlots[1] = TRICK_MOD;
    });
    expect(run(trick2At25)).toEqual([]);
  });

  it('Stat Slots unlock at tiers 3, 10, and 35', () => {
    const mods = [modId('HEALTH'), modId('DEFENSE'), modId('ATTACK')];
    const cases: [number, number][] = [
      [0, 3], // Stat Slot I
      [1, 10], // Stat Slot II
      [2, 35], // Stat Slot III
    ];
    for (const [slotIdx, unlockTier] of cases) {
      const locked = buildWithSlot((s) => {
        s.artifact.typeId = 'shield';
        s.artifact.tier = unlockTier - 1;
        s.artifact.statSlots[slotIdx] = mods[slotIdx];
      });
      expect(errorIds(locked), `stat slot ${slotIdx + 1} at tier ${unlockTier - 1}`).toEqual([`slot-1-stat-locked-${slotIdx}`]);

      const unlocked = buildWithSlot((s) => {
        s.artifact.typeId = 'shield';
        s.artifact.tier = unlockTier;
        s.artifact.statSlots[slotIdx] = mods[slotIdx];
      });
      expect(run(unlocked), `stat slot ${slotIdx + 1} at tier ${unlockTier}`).toEqual([]);
    }
  });

  it('Artifact Spell Slot unlocks at tier 50', () => {
    const at49 = buildWithSlot((s) => {
      s.artifact.typeId = 'shield';
      s.artifact.tier = 49;
      s.artifact.spellSlotId = HEALING;
    });
    expect(errorIds(at49)).toEqual(['slot-1-artifact-spell-locked']);

    const at50 = buildWithSlot((s) => {
      s.artifact.typeId = 'shield';
      s.artifact.tier = 50;
      s.artifact.spellSlotId = HEALING;
    });
    expect(run(at50)).toEqual([]);

    const unknown = buildWithSlot((s) => {
      s.artifact.typeId = 'shield';
      s.artifact.tier = 50;
      s.artifact.spellSlotId = 'spell:nope';
    });
    expect(errorIds(unknown)).toEqual(['slot-1-artifact-spell-bad']);
  });

  it('the extra upgrade requires tier 50', () => {
    const early = buildWithSlot((s) => {
      s.artifact.typeId = 'shield';
      s.artifact.tier = 49;
      s.artifact.extraUpgrade = true;
    });
    expect(errorIds(early)).toEqual(['slot-1-artifact-extra-early']);

    const at50 = buildWithSlot((s) => {
      s.artifact.typeId = 'shield';
      s.artifact.tier = 50;
      s.artifact.extraUpgrade = true;
    });
    expect(run(at50)).toEqual([]);
  });

  it('flags unknown artifact types, out-of-range tiers, and content without a type', () => {
    const badType = buildWithSlot((s) => { s.artifact.typeId = 'staff-of-nope'; });
    expect(errorIds(badType)).toEqual(['slot-1-artifact-type-bad']);

    const tier0 = buildWithSlot((s) => { s.artifact.typeId = 'shield'; s.artifact.tier = 0; });
    expect(errorIds(tier0)).toEqual(['slot-1-artifact-tier']);

    const tier51 = buildWithSlot((s) => { s.artifact.typeId = 'shield'; s.artifact.tier = 51; });
    expect(errorIds(tier51)).toEqual(['slot-1-artifact-tier']);

    const noType = buildWithSlot((s) => { s.artifact.tier = 2; });
    const issues = run(noType);
    expect(errorsOf(issues)).toEqual([]);
    expect(warningsOf(issues).map((i) => i.id)).toEqual(['slot-1-artifact-no-type']);
  });

  it('rejects a trick material in a stat slot and a stat material in a trick slot', () => {
    const trickInStat = buildWithSlot((s) => {
      s.artifact.typeId = 'shield';
      s.artifact.tier = 25;
      s.artifact.statSlots[0] = TRICK_MOD;
    });
    expect(errorIds(trickInStat)).toEqual(['slot-1-stat-type-0']);

    const statInTrick = buildWithSlot((s) => {
      s.artifact.typeId = 'shield';
      s.artifact.tier = 25;
      s.artifact.trickSlots[0] = STAT_MOD;
    });
    expect(errorIds(statInTrick)).toEqual(['slot-1-trick-type-0']);
  });

  it('flags unknown materials in stat and trick slots', () => {
    const badStat = buildWithSlot((s) => {
      s.artifact.typeId = 'shield';
      s.artifact.tier = 3;
      s.artifact.statSlots[0] = 'artmod:nope';
    });
    expect(errorIds(badStat)).toEqual(['slot-1-stat-bad-0']);

    const badTrick = buildWithSlot((s) => {
      s.artifact.typeId = 'shield';
      s.artifact.tier = 5;
      s.artifact.trickSlots[0] = 'artmod:nope';
    });
    expect(errorIds(badTrick)).toEqual(['slot-1-trick-bad-0']);
  });
});

// ===========================================================================
// validateBuild - Nether Stone blueprint
// ===========================================================================
describe('validateBuild: Nether Stone', () => {
  it('a Nether Slot with no content is legal on a tier-50 Artifact with the extra upgrade', () => {
    expect(run(withNether(() => {}))).toEqual([]);
  });

  it('requires tier 50 plus the extra upgrade whenever the Nether Slot is enabled', () => {
    const noExtra = withNether(() => {}, { extraUpgrade: false });
    expect(errorIds(noExtra)).toEqual(['slot-1-nether-locked']);

    const tier49 = withNether(() => {}, { tier: 49, extraUpgrade: false });
    expect(errorIds(tier49)).toEqual(['slot-1-nether-locked']);

    const tier49Extra = withNether(() => {}, { tier: 49, extraUpgrade: true });
    expect(errorIds(tier49Extra).sort()).toEqual(['slot-1-artifact-extra-early', 'slot-1-nether-locked']);
  });

  it('warns when blueprint entries exist while the Nether Slot is turned off, and still requires a Nether Slot', () => {
    const disabledWithContent = buildWithSlot((s) => {
      s.artifact.typeId = 'shield';
      s.artifact.tier = 50;
      s.artifact.extraUpgrade = true;
      s.nether.enabled = false;
      s.nether.traitIds[0] = BULWARK_TRAIT;
    });
    const issues = run(disabledWithContent);
    expect(errorsOf(issues)).toEqual([]);
    expect(warningsOf(issues).map((i) => i.id)).toEqual(['slot-1-nether-disabled']);

    const lockedAndDisabled = buildWithSlot((s) => {
      s.artifact.typeId = 'shield';
      s.nether.enabled = false;
      s.nether.traitIds[0] = BULWARK_TRAIT;
    });
    const lockedIssues = run(lockedAndDisabled);
    expect(errorIds(lockedAndDisabled)).toEqual(['slot-1-nether-locked']);
    expect(warningsOf(lockedIssues).map((i) => i.id)).toEqual(['slot-1-nether-disabled']);
  });

  it('enforces the 3-trait and 3-spell Nether caps', () => {
    const fourTraits = withNether((s) => {
      s.nether.traitIds = [BULWARK_TRAIT, VIGOR_TRAIT, LORD_TRAIT, RAPID_TRAIT];
    });
    const traitIssues = expectError(fourTraits, 'slot-1-nether-traits-cap');
    expect(traitIssues.find((i) => i.id === 'slot-1-nether-traits-cap')!.message).toContain('at most 3 traits');
    expect(errorsOf(traitIssues)).toHaveLength(1);

    const threeTraits = withNether((s) => {
      s.nether.traitIds = [BULWARK_TRAIT, VIGOR_TRAIT, RAPID_TRAIT];
    });
    expect(run(threeTraits)).toEqual([]);

    const spellIds = ['Healing', 'Minor Healing', 'Major Healing', 'Resurrection'].map(spellId);
    const fourSpells = withNether((s) => {
      s.nether.spellIds = spellIds;
    });
    const spellIssues = expectError(fourSpells, 'slot-1-nether-spells-cap');
    expect(spellIssues.find((i) => i.id === 'slot-1-nether-spells-cap')!.message).toContain('at most 3 spells');
    expect(errorsOf(spellIssues)).toHaveLength(1);

    const threeSpells = withNether((s) => {
      s.nether.spellIds = spellIds.slice(0, 3);
    });
    expect(run(threeSpells)).toEqual([]);
  });

  it('flags unknown Nether traits and spells who are referenced while enabled', () => {
    const badTrait = withNether((s) => { s.nether.traitIds[0] = 'trait:nope'; });
    expect(errorIds(badTrait)).toEqual(['slot-1-nether-trait-bad']);

    const badSpell = withNether((s) => { s.nether.spellIds[0] = 'spell:nope'; });
    expect(errorIds(badSpell)).toEqual(['slot-1-nether-spell-bad']);
  });

  it('bounds extra Nether Spell Gem slots to 0..8 and rarity to non-negative', () => {
    expect(run(withNether((s) => { s.nether.extraGemSlots = 8; }))).toEqual([]);
    expect(run(withNether((s) => { s.nether.extraGemSlots = 0; }))).toEqual([]);
    expect(errorIds(withNether((s) => { s.nether.extraGemSlots = 9; }))).toEqual(['slot-1-nether-slots']);
    expect(errorIds(withNether((s) => { s.nether.extraGemSlots = -1; }))).toEqual(['slot-1-nether-slots']);

    expect(run(withNether((s) => { s.nether.rarity = 0; }))).toEqual([]);
    expect(run(withNether((s) => { s.nether.rarity = 450; }))).toEqual([]);
    expect(errorIds(withNether((s) => { s.nether.rarity = -1; }))).toEqual(['slot-1-nether-rarity']);
  });

  it('Nether extraGemSlots expand the allowed gem count for validation', () => {
    const fiveGems = withNether((s) => {
      s.nether.extraGemSlots = 2;
      s.gems = Array.from({ length: 5 }, () => makeEmptyGem());
    });
    expect(run(fiveGems)).toEqual([]);

    const sixGems = withNether((s) => {
      s.nether.extraGemSlots = 2;
      s.gems = Array.from({ length: 6 }, () => makeEmptyGem());
    });
    expect(errorIds(sixGems)).toEqual(['slot-1-gems-overflow']);
  });
});

// ===========================================================================
// validateBuild - trait stacking conflicts
// ===========================================================================
describe('validateBuild: trait stacking', () => {
  it('warns (not errors) when a doesNotStack trait is duplicated across Artifact Trait and Nether Stone', () => {
    expect(index.traitById.get(LORD_TRAIT)!.doesNotStack).toBe(true);

    const b = withNether((s) => {
      s.artifactTraitId = LORD_TRAIT;
      s.nether.traitIds[0] = LORD_TRAIT;
    });
    const issues = run(b);
    expect(errorsOf(issues)).toEqual([]);
    expect(warningsOf(issues)).toHaveLength(1);
    const warning = warningsOf(issues)[0];
    expect(warning.id).toBe(`slot-1-trait-stack-${LORD_TRAIT}`);
    expect(warning.severity).toBe('warning');
    expect(warning.scope).toBe('slot');
    expect(warning.slotIndex).toBe(0);
    expect(warning.message).toContain('Lord of the Castle');
    expect(warning.message).toContain('does not stack');
    expect(warning.message).toContain('Artifact Trait');
    expect(warning.message).toContain('Nether Stone');
    expect(warning.message).toContain('2 slots');
  });

  it('does not warn when a stacking trait is repeated across the same two sources', () => {
    expect(index.traitById.get(RAPID_TRAIT)!.doesNotStack).toBe(false);
    const b = withNether((s) => {
      s.artifactTraitId = RAPID_TRAIT;
      s.nether.traitIds[0] = RAPID_TRAIT;
    });
    expect(run(b)).toEqual([]);
  });

  it('detects a doesNotStack duplicate between the innate trait and an Artifact Trait', () => {
    // Find a real creature whose innate trait does not stack and is allowed in the Artifact slot.
    const candidate = data.creatures.find((c) => {
      const t = index.traitById.get(c.traitId);
      return t?.doesNotStack && t.slots.includes('artifact');
    });
    expect(candidate, 'expected at least one creature with a non-stacking artifact-usable trait').toBeTruthy();
    const b = buildWithSlot((s) => {
      s.creatureId = candidate!.id;
      s.artifact.typeId = 'shield';
      s.artifact.tier = 15;
      s.artifactTraitId = candidate!.traitId;
    });
    const issues = run(b);
    expect(errorsOf(issues)).toEqual([]);
    const warning = warningsOf(issues).find((i) => i.id === `slot-1-trait-stack-${candidate!.traitId}`);
    expect(warning, describeIssues(issues)).toBeTruthy();
    expect(warning!.message).toContain('Innate');
    expect(warning!.message).toContain('Artifact Trait');
  });

  it('does not warn for distinct traits in distinct sources', () => {
    const b = withNether((s) => {
      s.creatureId = LIFE_CREATURE;
      s.fusionId = FUSION_CREATURE;
      s.artifactTraitId = LORD_TRAIT;
      s.nether.traitIds = [BULWARK_TRAIT, VIGOR_TRAIT, null];
    });
    expect(run(b)).toEqual([]);
  });
});

// ===========================================================================
// validateBuild - spell gems
// ===========================================================================
describe('validateBuild: spell gems', () => {
  it('errors when a gem has more properties than its tier allows', () => {
    expect(propSlotsForTier(5)).toBe(1);
    expect(propSlotsForTier(10)).toBe(2);
    expect(propSlotsForTier(14)).toBe(2);
    expect(propSlotsForTier(15)).toBe(3);

    const twoProps: GemPlan['propertyIds'] = [propId('INCREASEDHEALING'), propId('DURATION'), null];
    const threeProps: GemPlan['propertyIds'] = [propId('INCREASEDHEALING'), propId('DURATION'), propId('CASTSTWICE')];

    const tier5 = lifeSlotWithGems([gem({ spellId: HEALING, tier: 5, propertyIds: twoProps })]);
    const issues5 = expectError(tier5, 'slot-1-gem-props-0');
    expect(issues5.find((i) => i.id === 'slot-1-gem-props-0')!.message).toContain('tier 5 allows 1 property, but 2 are selected');

    const tier10 = lifeSlotWithGems([gem({ spellId: HEALING, tier: 10, propertyIds: twoProps })]);
    expect(run(tier10)).toEqual([]);

    const tier14 = lifeSlotWithGems([gem({ spellId: HEALING, tier: 14, propertyIds: threeProps })]);
    expect(errorIds(tier14)).toEqual(['slot-1-gem-props-0']);

    const tier15 = lifeSlotWithGems([gem({ spellId: HEALING, tier: 15, propertyIds: threeProps })]);
    expect(run(tier15)).toEqual([]);
  });

  it('flags gem tiers outside 1..15', () => {
    const tier0 = lifeSlotWithGems([gem({ tier: 0 })]);
    expect(errorIds(tier0)).toEqual(['slot-1-gem-tier-0']);

    const tier16 = lifeSlotWithGems([gem({ spellId: HEALING, tier: 16 })]);
    expect(errorIds(tier16)).toEqual(['slot-1-gem-tier-0']);

    const tier15 = lifeSlotWithGems([gem({ spellId: HEALING, tier: 15 })]);
    expect(run(tier15)).toEqual([]);
  });

  it('flags unknown spells and unknown properties inside a gem', () => {
    const badSpell = lifeSlotWithGems([gem({ spellId: 'spell:nope', tier: 1 })]);
    expect(errorIds(badSpell)).toEqual(['slot-1-gem-spell-bad-0']);

    const badProp = lifeSlotWithGems([gem({ spellId: HEALING, tier: 10, propertyIds: ['gemprop:nope', null, null] })]);
    expect(errorIds(badProp)).toEqual(['slot-1-gem-prop-bad-0']);
  });

  it('flags the same property selected twice in one gem', () => {
    const props = [propId('INCREASEDHEALING'), propId('INCREASEDHEALING'), null];
    const b = lifeSlotWithGems([gem({ spellId: HEALING, tier: 10, propertyIds: props })]);
    const issues = expectError(b, 'slot-1-gem-prop-dup-0');
    expect(errorsOf(issues)).toHaveLength(1);
    expect(issues.find((i) => i.id === 'slot-1-gem-prop-dup-0')!.message).toContain('Increased Healing');
  });

  it('warns when properties are planned on an empty gem slot', () => {
    const b = lifeSlotWithGems([gem({ spellId: null, tier: 5, propertyIds: [propId('INCREASEDHEALING'), null, null] })]);
    const issues = run(b);
    expect(errorsOf(issues)).toEqual([]);
    expect(warningsOf(issues).map((i) => i.id)).toEqual(['slot-1-gem-nospell-0']);
  });

  it('warns when the same spell is equipped in two gems on one creature', () => {
    const b = lifeSlotWithGems([
      gem({ spellId: HEALING, tier: 1 }),
      gem({ spellId: HEALING, tier: 1 }),
      makeEmptyGem(),
    ]);
    const issues = run(b);
    expect(errorsOf(issues)).toEqual([]);
    expect(warningsOf(issues)).toHaveLength(1);
    const warning = warningsOf(issues)[0];
    expect(warning.id).toBe('slot-1-gem-duplicate-1');
    expect(warning.severity).toBe('warning');
    expect(warning.message).toContain('Healing');
    expect(warning.message).toContain('Gem 1');
    expect(warning.message).toContain('Gem 2');
  });

  it('does not warn about duplicates for distinct spells', () => {
    const b = lifeSlotWithGems([
      gem({ spellId: HEALING, tier: 1 }),
      gem({ spellId: spellId('Minor Healing'), tier: 1 }),
      makeEmptyGem(),
    ]);
    expect(run(b)).toEqual([]);
  });

  it('warns when a gem spell class differs from the creature class', () => {
    const b = lifeSlotWithGems([gem({ spellId: CHAOS_BOLT, tier: 1 })]);
    const issues = run(b);
    expect(errorsOf(issues)).toEqual([]);
    expect(warningsOf(issues)).toHaveLength(1);
    const warning = warningsOf(issues)[0];
    expect(warning.id).toBe('slot-1-gem-class-0');
    expect(warning.severity).toBe('warning');
    expect(warning.message).toContain('Chaos Bolt is Chaos');
    expect(warning.message).toContain('Aegis Angel is Life');
  });

  it('does not apply the class check when no creature is selected or when classes match', () => {
    const noCreature = buildWithSlot((s) => {
      s.creatureId = null;
      s.artifact.typeId = 'shield';
      s.gems = [gem({ spellId: CHAOS_BOLT, tier: 1 })];
    });
    expect(errorsOf(run(noCreature))).toEqual([]);
    expect(warningsOf(run(noCreature)).map((i) => i.id)).toEqual(['team-empty']);

    const matching = lifeSlotWithGems([gem({ spellId: HEALING, tier: 1 })]);
    expect(run(matching)).toEqual([]);
  });

  it('Class Swap properties suppress the class mismatch warning for the matching class only', () => {
    // A Chaos creature with a Life spell is legal once the gem has SWAPCHAOS.
    const chaosWithLife = buildWithSlot((s) => {
      s.creatureId = CHAOS_CREATURE;
      s.artifact.typeId = 'sword';
      s.gems = [gem({ spellId: HEALING, tier: 5, propertyIds: [propId('SWAPCHAOS'), null, null] })];
    });
    expect(run(chaosWithLife)).toEqual([]);

    // Without the property the same gem still warns.
    const chaosWithLifeNoSwap = buildWithSlot((s) => {
      s.creatureId = CHAOS_CREATURE;
      s.artifact.typeId = 'sword';
      s.gems = [gem({ spellId: HEALING, tier: 5 })];
    });
    expect(warningsOf(run(chaosWithLifeNoSwap)).map((i) => i.id)).toEqual(['slot-1-gem-class-0']);

    // SWAPCHAOS on a Chaos spell does NOT satisfy a Life creature...
    const lifeWithChaosSwapChaos = lifeSlotWithGems([
      gem({ spellId: CHAOS_BOLT, tier: 10, propertyIds: [propId('SWAPCHAOS'), null, null] }),
    ]);
    expect(warningsOf(run(lifeWithChaosSwapChaos)).map((i) => i.id)).toEqual(['slot-1-gem-class-0']);

    // ...but SWAPLIFE does.
    const lifeWithChaosSwapLife = lifeSlotWithGems([
      gem({ spellId: CHAOS_BOLT, tier: 10, propertyIds: [propId('SWAPLIFE'), null, null] }),
    ]);
    expect(run(lifeWithChaosSwapLife)).toEqual([]);
  });

  it('errors when more gems are listed than the slot allows, and allows more with Spell Gem Slots trick material', () => {
    const fourGems = [
      gem({ spellId: HEALING, tier: 1 }),
      gem({ spellId: spellId('Minor Healing'), tier: 1 }),
      gem({ spellId: spellId('Major Healing'), tier: 1 }),
      gem({ spellId: spellId('Resurrection'), tier: 1 }),
    ];
    const over = lifeSlotWithGems(fourGems);
    const issues = expectError(over, 'slot-1-gems-overflow');
    expect(issues.find((i) => i.id === 'slot-1-gems-overflow')!.message).toContain('4 Spell Gems listed, but only 3 slots are available');

    const withTrick = lifeSlotWithGems(fourGems, (s) => {
      s.artifact.tier = 25;
      s.artifact.trickSlots[0] = SPELL_GEM_SLOTS_MOD;
    });
    expect(run(withTrick)).toEqual([]);

    // Trick Slot II's Spell Gem Slots opens the fourth gem at tier 25.
    const trick2Locked = lifeSlotWithGems(fourGems, (s) => {
      s.artifact.tier = 24;
      s.artifact.trickSlots[1] = SPELL_GEM_SLOTS_MOD;
    });
    const lockedIds = errorIds(trick2Locked);
    expect(lockedIds).toContain('slot-1-trick-locked-1');
    // gemSlotCount still counts the socketed material, so only the slot lock error appears.
    expect(lockedIds).not.toContain('slot-1-gems-overflow');
  });

  it('does not error when fewer gems than available are listed', () => {
    const b = lifeSlotWithGems([gem({ spellId: HEALING, tier: 1 })]);
    expect(run(b)).toEqual([]);
  });

  it('treats the trick-slot Spell Gem Slots material as an allowance only where socketed', () => {
    const threeGems = [gem({ spellId: HEALING, tier: 1 }), makeEmptyGem(), makeEmptyGem()];
    const noTrickSlot = lifeSlotWithGems(threeGems, (s) => { s.artifact.tier = 25; });
    expect(run(noTrickSlot)).toEqual([]);

    const fourGems = [...threeGems, gem({ spellId: spellId('Resurrection'), tier: 1 })];
    const withTrick = lifeSlotWithGems(fourGems, (s) => {
      s.artifact.tier = 5;
      s.artifact.trickSlots[0] = SPELL_GEM_SLOTS_MOD;
    });
    expect(run(withTrick)).toEqual([]);
  });
});

// ===========================================================================
// validateBuild - anointments
// ===========================================================================
describe('validateBuild: anointments', () => {
  function withAnointments(ids: string[], configure?: (b: Build) => void): Build {
    const b = legalBuild();
    b.anointments = [...ids];
    if (configure) configure(b);
    return b;
  }
  const eligible = ELIGIBLE_ANNOINTMENTS;
  const uniqueEligible = Array.from(new Set(eligible));

  it('has enough distinct eligible anointments in the data to exercise the caps', () => {
    expect(uniqueEligible.length).toBeGreaterThanOrEqual(25);
    expect(uniqueEligible).not.toContain('perk:royal:highborn');
    expect(uniqueEligible).not.toContain('perk:royal:master-of-all');
  });

  it('allows the 5 base anointments and errors on the 6th', () => {
    const cap = data.rules.anointmentRules.baseCap;
    expect(cap).toBe(5);
    const ok = withAnointments(uniqueEligible.slice(0, cap));
    expect(run(ok)).toEqual([]);

    const over = withAnointments(uniqueEligible.slice(0, cap + 1));
    const issues = expectError(over, 'anointments-cap');
    expect(errorsOf(issues)).toHaveLength(1);
    const message = issues.find((i) => i.id === 'anointments-cap')!.message;
    expect(message).toContain('6 Anointments equipped');
    expect(message).toContain('cap for this setup is 5');
  });

  it('raises the cap with Royal Highborn (+3), Master of All (+10), and Highborn ascension (+5)', () => {
    const royalConfig = (perks: Record<string, number>, ascension: boolean) => (b: Build) => {
      b.specializationId = 'spec:royal';
      b.perkRanks = { ...perks };
      b.ascensionAllSpecs = ascension;
    };
    const cases: Array<{ perks: Record<string, number>; ascension: boolean; cap: number }> = [
      { perks: { 'perk:royal:highborn': 1 }, ascension: false, cap: 8 },
      { perks: { 'perk:royal:highborn': 1 }, ascension: true, cap: 10 },
      { perks: { 'perk:royal:master-of-all': 1 }, ascension: false, cap: 15 },
      { perks: { 'perk:royal:highborn': 1, 'perk:royal:master-of-all': 1 }, ascension: false, cap: 18 },
      { perks: { 'perk:royal:highborn': 1, 'perk:royal:master-of-all': 1 }, ascension: true, cap: 20 },
    ];
    for (const c of cases) {
      const atCap = withAnointments(uniqueEligible.slice(0, c.cap), royalConfig(c.perks, c.ascension));
      expect(run(atCap), `Royal cap ${c.cap} at cap`).toEqual([]);
      const overCap = withAnointments(uniqueEligible.slice(0, c.cap + 1), royalConfig(c.perks, c.ascension));
      const issues = expectError(overCap, 'anointments-cap');
      expect(issues.find((i) => i.id === 'anointments-cap')!.message).toContain(`cap for this setup is ${c.cap}`);
    }
  });

  it('does not raise the cap for non-Royal builds that carry Royal perk ranks', () => {
    const six = uniqueEligible.slice(0, 6);
    const b = withAnointments(six, (x) => {
      x.perkRanks = { 'perk:royal:highborn': 1, 'perk:royal:master-of-all': 1 };
      x.ascensionAllSpecs = true;
    });
    const issues = expectError(b, 'anointments-cap');
    expect(issues.find((i) => i.id === 'anointments-cap')!.message).toContain('cap for this setup is 5');
  });

  it('errors on duplicate and unknown anointments', () => {
    const first = uniqueEligible[0];
    const dup = withAnointments([first, first]);
    const dupIssues = expectError(dup, `anoint-dup-${first}`);
    expect(errorsOf(dupIssues)).toHaveLength(1);
    expect(dupIssues[0].message).toContain(index.perkById.get(first)!.name);

    const unknown = withAnointments(['perk:nope']);
    expect(errorIds(unknown)).toEqual(['anoint-bad-perk:nope']);
  });

  it('errors on ineligible ascension perks and on every 2.0-excluded perk', () => {
    const ascension = withAnointments(['perk:cleric:holy-burst']);
    expect(perk('perk:cleric:holy-burst')).toMatchObject({ ascension: true, anointmentEligible: false, anointmentExcludedBy2_0: false });
    const ascIssues = expectError(ascension, 'anoint-ineligible-perk:cleric:holy-burst');
    expect(ascIssues.find((i) => i.id === 'anoint-ineligible-perk:cleric:holy-burst')!.message).not.toContain('explicitly excluded');

    const excluded = data.perks.filter((p) => p.anointmentExcludedBy2_0);
    expect(excluded.length).toBeGreaterThan(0);
    for (const p of excluded) {
      expect(p.anointmentEligible, p.id).toBe(false);
      const b = withAnointments([p.id]);
      const issues = expectError(b, `anoint-ineligible-${p.id}`);
      expect(issues.find((i) => i.id === `anoint-ineligible-${p.id}`)!.message).toContain('explicitly excluded in 2.0');
    }

    // The excluded perks from the rules list are all ineligible too.
    const byName = new Map(data.perks.map((p) => [p.name, p]));
    for (const name of data.rules.anointmentRules.excludedPerks) {
      const p = byName.get(name);
      expect(p, name).toBeTruthy();
      expect(p!.anointmentEligible, name).toBe(false);
    }
  });

  it('allows eligible anointments from any specialization without owning that specialization', () => {
    const b = withAnointments(['perk:astrologer:ascendant', 'perk:astrologer:cusp']);
    expect(perk('perk:astrologer:ascendant')).toMatchObject({ anointmentEligible: true, specName: 'Astrologer' });
    expect(run(b)).toEqual([]);
  });
});

// ===========================================================================
// validateBuild - perks
// ===========================================================================
describe('validateBuild: perk ranks', () => {
  it('errors when a perk rank is above its maximum or negative, and accepts the boundaries', () => {
    const over = legalBuild();
    over.perkRanks['perk:cleric:greater-healing'] = 26; // max 25
    const issues = expectError(over, 'perk-rank-perk:cleric:greater-healing');
    expect(issues.find((i) => i.id === 'perk-rank-perk:cleric:greater-healing')!.message).toContain('ranks must be between 0 and 25 (currently 26)');

    const atMax = legalBuild();
    atMax.perkRanks['perk:cleric:greater-healing'] = 25;
    expect(run(atMax)).toEqual([]);

    const negative = legalBuild();
    negative.perkRanks['perk:cleric:greater-healing'] = -1;
    expect(errorIds(negative)).toEqual(['perk-rank-perk:cleric:greater-healing']);

    const zero = legalBuild();
    zero.perkRanks['perk:cleric:greater-healing'] = 0;
    expect(run(zero)).toEqual([]);
  });

  it('ignores ranks of perks outside the active specialization', () => {
    const b = legalBuild(); // Cleric
    b.perkRanks['perk:hell-knight:blazing-soul'] = 999; // rank-1 Hell Knight perk
    b.perkRanks['perk:unassigned:abandoned-altar'] = 500;
    expect(run(b)).toEqual([]);

    const hk = legalBuild();
    hk.specializationId = 'spec:hell-knight';
    hk.perkRanks['perk:hell-knight:blazing-soul'] = 2; // max 1
    expect(errorIds(hk)).toEqual(['perk-rank-perk:hell-knight:blazing-soul']);
  });

  it('validates rank 1 perks and every specialization boundary', () => {
    for (const spec of data.specs) {
      const perkIds = spec.perkIds.map((id) => [id, index.perkById.get(id)!] as const);
      // Every perk at exactly max rank is legal. Include the guaranteed party creature for
      // signature specs so this boundary fixture stays otherwise warning-free (Slot 1 is
      // outside every Animator positional perk target, Slots 2–6).
      const atMax = legalBuild();
      atMax.specializationId = spec.id;
      if (spec.signatureCreatureId) atMax.party[0].creatureId = spec.signatureCreatureId;
      for (const [id, p] of perkIds) atMax.perkRanks[id] = p.ranks;
      expect(run(atMax), `${spec.id} at max ranks`).toEqual([]);

      // Pick the first perk and push it one rank over the limit.
      const [firstId, firstPerk] = perkIds[0];
      const over = structuredClone(atMax);
      over.perkRanks[firstId] = firstPerk.ranks + 1;
      expect(errorIds(over), `${spec.id} ${firstId} over max`).toEqual([`perk-rank-${firstId}`]);
    }
  });
});

// ===========================================================================
// validateBuild - relics
// ===========================================================================
describe('validateBuild: relics', () => {
  function relicBuild(configure: (b: Build) => void): Build {
    const b = legalBuild();
    b.party[0].creatureId = LIFE_CREATURE;
    b.party[1].creatureId = FUSION_CREATURE;
    configure(b);
    return b;
  }
  const ARBITER = relicId('Arbiter');
  const AMALGAM = relicId('Amalgam');

  it('accepts a valid relic plan attached to a creature', () => {
    const b = relicBuild((x) => {
      x.relics = [{ id: 'r1', relicId: ARBITER, bearer: 0, rank: 40 }];
    });
    expect(run(b)).toEqual([]);
  });

  it('accepts ranks 1 and 100 and warns outside 1..100', () => {
    for (const rank of [1, 100]) {
      const ok = relicBuild((x) => { x.relics = [{ id: 'r1', relicId: ARBITER, bearer: 0, rank }]; });
      expect(run(ok), `rank ${rank}`).toEqual([]);
    }
    for (const rank of [0, 101, -5]) {
      const b = relicBuild((x) => { x.relics = [{ id: 'r1', relicId: ARBITER, bearer: 0, rank }]; });
      const issues = expectWarning(b, 'relic-rank-r1');
      expect(errorsOf(issues)).toEqual([]);
      expect(issues.find((i) => i.id === 'relic-rank-r1')!.message).toContain('Arbiter');
    }
  });

  it('errors when the same Relic is planned twice', () => {
    const b = relicBuild((x) => {
      x.relics = [
        { id: 'r1', relicId: ARBITER, bearer: 0, rank: 10 },
        { id: 'r2', relicId: ARBITER, bearer: 1, rank: 10 },
      ];
    });
    const issues = expectError(b, 'relic-dup-r2');
    expect(errorsOf(issues)).toHaveLength(1);
    expect(issues[0].message).toContain('Arbiter is attuned more than once');
    expect(issues[0].message).toContain('cannot be attuned to two creatures');
  });

  it('errors when two different Relics share the same bearer', () => {
    const b = relicBuild((x) => {
      x.relics = [
        { id: 'r1', relicId: ARBITER, bearer: 0, rank: 10 },
        { id: 'r2', relicId: AMALGAM, bearer: 0, rank: 10 },
      ];
    });
    const issues = expectError(b, 'relic-bearer-dup-r2');
    expect(errorsOf(issues)).toHaveLength(1);
    const message = issues[0].message;
    expect(message).toContain('Slot 1');
    expect(message).toContain('Arbiter');
    expect(message).toContain('Amalgam');
  });

  it('flags unknown relic ids and invalid bearer slots', () => {
    const unknown = relicBuild((x) => { x.relics = [{ id: 'r1', relicId: 'relic:nope', bearer: 0, rank: 10 }]; });
    expect(errorIds(unknown)).toEqual(['relic-bad-r1']);

    const highBearer = relicBuild((x) => { x.relics = [{ id: 'r1', relicId: ARBITER, bearer: 6, rank: 10 }]; });
    expect(errorIds(highBearer)).toEqual(['relic-bearer-bad-r1']);

    const negativeBearer = relicBuild((x) => { x.relics = [{ id: 'r1', relicId: ARBITER, bearer: -1, rank: 10 }]; });
    expect(errorIds(negativeBearer)).toEqual(['relic-bearer-bad-r1']);
  });

  it('warns when the bearer is missing, when the bearer slot is empty, and skips empty relic rows', () => {
    const noBearer = relicBuild((x) => { x.relics = [{ id: 'r1', relicId: ARBITER, bearer: null, rank: 10 }]; });
    const noBearerIssues = expectWarning(noBearer, 'relic-bearer-r1');
    expect(errorsOf(noBearerIssues)).toEqual([]);
    expect(noBearerIssues.find((i) => i.id === 'relic-bearer-r1')!.message).toContain('no bearer selected');

    const emptySlotBearer = relicBuild((x) => { x.relics = [{ id: 'r1', relicId: ARBITER, bearer: 2, rank: 10 }]; });
    const emptyIssues = expectWarning(emptySlotBearer, 'relic-bearer-empty-r1');
    expect(errorsOf(emptyIssues)).toEqual([]);
    expect(emptyIssues.find((i) => i.id === 'relic-bearer-empty-r1')!.message).toContain('Slot 3');

    // A plan row with no relic chosen yet is ignored completely.
    const none = relicBuild((x) => { x.relics = [{ id: 'r1', relicId: null, bearer: 99, rank: 0 }]; });
    expect(run(none)).toEqual([]);
  });

});

// ===========================================================================
// validateBuild - cards and guilds
// ===========================================================================
describe('validateBuild: cards and guilds', () => {
  const ANGEL = cardId('Angel');

  it('accepts card targets 1..3 and errors outside the range', () => {
    const ok = legalBuild();
    ok.cardTargets = { [ANGEL]: 3 };
    expect(run(ok)).toEqual([]);

    for (const tier of [4, -1]) {
      const bad = legalBuild();
      bad.cardTargets = { [ANGEL]: tier };
      const issues = expectError(bad, `card-${ANGEL}`);
      expect(errorsOf(issues)).toHaveLength(1);
      expect(issues[0].message).toContain('card target must be between 1 and 3');
    }

    const zero = legalBuild();
    zero.cardTargets = { [ANGEL]: 0 };
    expect(run(zero)).toEqual([]);

    // Unknown card set IDs are currently ignored rather than flagged.
    const unknown = legalBuild();
    unknown.cardTargets = { 'cardset:nope': 99 };
    expect(run(unknown)).toEqual([]);
  });

  it('accepts guild targets 0..MAX_GUILD_RANK and errors outside the range', () => {
    expect(MAX_GUILD_RANK).toBe(50);
    expect(data.reference.guilds.map((g) => g.id)).toContain('life');
    const ok = legalBuild();
    ok.guildTargets = { life: MAX_GUILD_RANK, chaos: 0 };
    expect(run(ok)).toEqual([]);

    for (const rank of [MAX_GUILD_RANK + 1, 999, -1, -50]) {
      const bad = legalBuild();
      bad.guildTargets = { life: rank };
      const issues = expectError(bad, 'guild-life');
      expect(errorsOf(issues)).toHaveLength(1);
      expect(issues[0].message).toContain(`Guild target ranks must be between 0 and ${MAX_GUILD_RANK}`);
    }
  });
});

// ===========================================================================
// Issue helpers
// ===========================================================================
describe('summarizeIssues / issuePriority', () => {
  it('summarizeIssues counts issues by severity', () => {
    const issues: ValidationIssue[] = [
      { id: 'e1', severity: 'error', scope: 'team', message: 'e1' },
      { id: 'w1', severity: 'warning', scope: 'slot', message: 'w1' },
      { id: 'w2', severity: 'warning', scope: 'build', message: 'w2' },
      { id: 'i1', severity: 'info', scope: 'team', message: 'i1' },
    ];
    expect(summarizeIssues(issues)).toEqual({ error: 1, warning: 2, info: 1 });
    expect(summarizeIssues([])).toEqual({ error: 0, warning: 0, info: 0 });
  });

  it('summarizeIssues works on real validation output', () => {
    const b = createEmptyBuild(data.meta.snapshot);
    b.relics = [{ id: 'r1', relicId: 'relic:arbiter', bearer: null, rank: 5 }];
    const summary = summarizeIssues(run(b));
    expect(summary).toEqual({ error: 0, warning: 2, info: 1 });
  });

  it('issuePriority orders errors before warnings before info', () => {
    expect(issuePriority('error')).toBe(0);
    expect(issuePriority('warning')).toBe(1);
    expect(issuePriority('info')).toBe(2);
    const severities: ValidationIssue['severity'][] = ['info', 'error', 'warning', 'error'];
    expect([...severities].sort((a, b) => issuePriority(a) - issuePriority(b))).toEqual(['error', 'error', 'warning', 'info']);
  });
});

describe('fusion class inheritance', () => {
  // In-game Codex: the offspring inherits the secondary parent's class.
  function fusedSlot(primary: string, fusion: string | null) {
    const slot = createEmptySlot();
    slot.creatureId = creatureId(primary);
    slot.fusionId = fusion ? creatureId(fusion) : null;
    return slot;
  }

  it('uses the secondary parent class when fused, otherwise the primary class', () => {
    const fused = fusedSlot('Aegis Angel', 'Smoke Devil');
    expect(index.creatureById.get(creatureId('Aegis Angel'))?.klass).toBe('Life');
    expect(index.creatureById.get(creatureId('Smoke Devil'))?.klass).toBe('Chaos');
    expect(effectiveCreatureClass(fused, index)).toBe('Chaos');
    expect(effectiveCreatureClass(fusedSlot('Aegis Angel', null), index)).toBe('Life');
    expect(effectiveCreatureClass(createEmptySlot(), index)).toBeNull();
  });

  it('validates gem class against the effective fusion class', () => {
    const b = createEmptyBuild(data.meta.snapshot);
    const slot = fusedSlot('Aegis Angel', 'Smoke Devil');
    slot.gems[0] = { spellId: 'spell:chaos-bolt', tier: 1, propertyIds: [null, null, null] };
    b.party[0] = slot;
    const classIssues = (build: Build) => validateBuild(build, data, index).filter((i) => i.id.includes('-gem-class-'));
    // Chaos gem is on-class for a Life creature fused with a Chaos secondary parent.
    expect(classIssues(b)).toHaveLength(0);

    // A Life gem is now off-class for the same fusion.
    slot.gems[0].spellId = 'spell:healing';
    const wrong = classIssues(b);
    expect(wrong).toHaveLength(1);
    expect(wrong[0].severity).toBe('warning');
    expect(wrong[0].message).toMatch(/takes Smoke Devil's class \(Chaos\)/);

    // Without fusion the primary's Life class applies.
    const plain = createEmptyBuild(data.meta.snapshot);
    const plainSlot = fusedSlot('Aegis Angel', null);
    plainSlot.gems[0] = { spellId: 'spell:chaos-bolt', tier: 1, propertyIds: [null, null, null] };
    plain.party[0] = plainSlot;
    const plainWrong = classIssues(plain);
    expect(plainWrong).toHaveLength(1);
    expect(plainWrong[0].message).toMatch(/Aegis Angel is Life/);
  });
});

describe('effectiveBaseStats', () => {
  type BaseStats = { health: number; attack: number; intelligence: number; defense: number; speed: number; total: number };
  const makeStats = (health: number, attack: number, intelligence: number, defense: number, speed: number): BaseStats => ({
    health, attack, intelligence, defense, speed, total: health + attack + intelligence + defense + speed,
  });

  function withCreatures(entries: Record<string, BaseStats | null>): DataIndexes {
    const cloned = new Map(index.creatureById);
    for (const [id, stats] of Object.entries(entries)) {
      const template = cloned.get(LIFE_CREATURE)!;
      cloned.set(id, { ...template, id, name: id, baseStats: stats });
    }
    return { ...index, creatureById: cloned };
  }

  it('returns null when no creature is chosen or no base stats exist', () => {
    expect(effectiveBaseStats(createEmptySlot(), index)).toBeNull();
    const noStatsIndex = withCreatures({
      'creature:no-stats-a': null,
      'creature:no-stats-b': null,
    });
    const slot = createEmptySlot();
    slot.creatureId = 'creature:no-stats-a';
    expect(effectiveBaseStats(slot, noStatsIndex)).toBeNull();
    slot.fusionId = 'creature:no-stats-b';
    expect(effectiveBaseStats(slot, noStatsIndex)).toBeNull();
  });

  it('uses the primary creature base stats without a fusion partner', () => {
    const primary = index.creatureById.get(LIFE_CREATURE)!.baseStats!;
    const slot = createEmptySlot();
    slot.creatureId = LIFE_CREATURE;
    const stats = effectiveBaseStats(slot, index);
    expect(stats).toEqual({
      health: primary.health,
      attack: primary.attack,
      intelligence: primary.intelligence,
      defense: primary.defense,
      speed: primary.speed,
      total: primary.health + primary.attack + primary.intelligence + primary.defense + primary.speed,
    });
  });

  it('floors each averaged stat when both parents have base stats', () => {
    const customIndex = withCreatures({
      'creature:odd-a': makeStats(5, 9, 11, 13, 15),
      'creature:odd-b': makeStats(4, 8, 12, 12, 16),
    });
    const slot = createEmptySlot();
    slot.creatureId = 'creature:odd-a';
    slot.fusionId = 'creature:odd-b';
    // 4.5 -> 4, 8.5 -> 8, 11.5 -> 11, 12.5 -> 12, 15.5 -> 15 (floor, not round).
    expect(effectiveBaseStats(slot, customIndex)).toEqual({
      health: 4, attack: 8, intelligence: 11, defense: 12, speed: 15, total: 50,
    });
  });

  it('matches the simulator average for real creature pairs', () => {
    const primary = index.creatureById.get(LIFE_CREATURE)!.baseStats!;
    const partner = index.creatureById.get(FUSION_CREATURE)!.baseStats!;
    const slot = createEmptySlot();
    slot.creatureId = LIFE_CREATURE;
    slot.fusionId = FUSION_CREATURE;
    const expectedHealth = Math.floor((primary.health + partner.health) / 2);
    const expectedAttack = Math.floor((primary.attack + partner.attack) / 2);
    const expectedInt = Math.floor((primary.intelligence + partner.intelligence) / 2);
    const expectedDef = Math.floor((primary.defense + partner.defense) / 2);
    const expectedSpeed = Math.floor((primary.speed + partner.speed) / 2);
    expect(effectiveBaseStats(slot, index)).toEqual({
      health: expectedHealth,
      attack: expectedAttack,
      intelligence: expectedInt,
      defense: expectedDef,
      speed: expectedSpeed,
      total: expectedHealth + expectedAttack + expectedInt + expectedDef + expectedSpeed,
    });
  });

  it('falls back to whichever parent has base stats (asymmetric missing stats)', () => {
    const statsA = makeStats(30, 20, 15, 10, 5);
    const statsB = makeStats(12, 8, 6, 4, 2);
    const customIndex = withCreatures({
      'creature:only-a': statsA,
      'creature:missing-a': null,
      'creature:only-b': statsB,
      'creature:missing-b': null,
    });

    const missingPartner = createEmptySlot();
    missingPartner.creatureId = 'creature:only-a';
    missingPartner.fusionId = 'creature:missing-b';
    expect(effectiveBaseStats(missingPartner, customIndex)).toEqual({ ...statsA });

    const missingPrimary = createEmptySlot();
    missingPrimary.creatureId = 'creature:missing-a';
    missingPrimary.fusionId = 'creature:only-b';
    expect(effectiveBaseStats(missingPrimary, customIndex)).toEqual({ ...statsB });

    const unknownPartner = createEmptySlot();
    unknownPartner.creatureId = 'creature:only-a';
    unknownPartner.fusionId = 'creature:does-not-exist';
    expect(effectiveBaseStats(unknownPartner, customIndex)).toEqual({ ...statsA });

    const partnerOnly = createEmptySlot();
    partnerOnly.fusionId = 'creature:only-b';
    expect(effectiveBaseStats(partnerOnly, customIndex)).toEqual({ ...statsB });
  });
});

describe('data-driven artifact tier rules', () => {
  it('derives the documented 2.0 tiers from rules.artifactSlots', () => {
    const rules = artifactTierRules(data);
    expect(rules.statSlotTiers).toEqual([3, 10, 35]);
    expect(rules.trickSlotTiers).toEqual([5, 25]);
    expect(rules.artifactTraitTier).toBe(15);
    expect(rules.artifactSpellTier).toBe(50);
    expect(rules.netherTier).toBe(50);
    expect(rules.netherRequiresExtraUpgrade).toBe(true);
    expect(rules.maxTier).toBe(data.rules.artifactRules.maxTier);
    expect(artifactSlotUnlocked({ tier: 15, requiresExtraUpgrade: false }, 15, false)).toBe(true);
    expect(artifactSlotUnlocked({ tier: 15, requiresExtraUpgrade: false }, 14, false)).toBe(false);
    expect(artifactSlotUnlocked({ tier: 50, requiresExtraUpgrade: true }, 50, false)).toBe(false);
    expect(artifactSlotUnlocked({ tier: 50, requiresExtraUpgrade: true }, 50, true)).toBe(true);
    expect(netherSlotUnlocked(49, true, data)).toBe(false);
    expect(netherSlotUnlocked(50, false, data)).toBe(false);
    expect(netherSlotUnlocked(50, true, data)).toBe(true);
  });

  it('uses customized artifactSlots tiers for validation instead of hardcoded numbers', () => {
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
    const custom: AppData = { ...data, rules: { ...data.rules, artifactSlots: customSlots } };
    expect(artifactTierRules(custom)).toMatchObject({
      statSlotTiers: [2, 8, 20],
      trickSlotTiers: [4, 12],
      artifactTraitTier: 9,
      artifactSpellTier: 30,
      netherTier: 40,
      netherRequiresExtraUpgrade: true,
    });

    const traitLocked = buildWithSlot((s) => {
      s.artifact.typeId = 'shield';
      s.artifact.tier = 8;
      s.artifactTraitId = LORD_TRAIT;
    });
    expect(validateBuild(traitLocked, custom, index).map((i) => i.id)).toEqual(['slot-1-artifact-trait-locked']);
    traitLocked.party[0].artifact.tier = 9;
    expect(validateBuild(traitLocked, custom, index)).toEqual([]);

    const spellLocked = buildWithSlot((s) => {
      s.artifact.typeId = 'shield';
      s.artifact.tier = 29;
      s.artifact.spellSlotId = HEALING;
    });
    expect(validateBuild(spellLocked, custom, index).map((i) => i.id)).toEqual(['slot-1-artifact-spell-locked']);
    spellLocked.party[0].artifact.tier = 30;
    expect(validateBuild(spellLocked, custom, index)).toEqual([]);

    const traitAndSpell = buildWithSlot((s) => {
      s.artifact.typeId = 'shield';
      s.artifact.tier = 30;
      s.artifactTraitId = LORD_TRAIT;
      s.artifact.spellSlotId = HEALING;
    });
    expect(validateBuild(traitAndSpell, custom, index)).toEqual([]);

    const stat3Locked = buildWithSlot((s) => {
      s.artifact.typeId = 'shield';
      s.artifact.tier = 19;
      s.artifact.statSlots[2] = STAT_MOD;
    });
    expect(validateBuild(stat3Locked, custom, index).map((i) => i.id)).toEqual(['slot-1-stat-locked-2']);

    const trick2Locked = buildWithSlot((s) => {
      s.artifact.typeId = 'shield';
      s.artifact.tier = 11;
      s.artifact.trickSlots[1] = TRICK_MOD;
    });
    expect(validateBuild(trick2Locked, custom, index).map((i) => i.id)).toEqual(['slot-1-trick-locked-1']);

    const netherAt39 = buildWithSlot((s) => {
      s.artifact.typeId = 'shield';
      s.artifact.tier = 39;
      s.artifact.extraUpgrade = true;
      s.nether.enabled = true;
    });
    expect(validateBuild(netherAt39, custom, index).map((i) => i.id).sort()).toEqual(['slot-1-artifact-extra-early', 'slot-1-nether-locked']);

    const netherAt40 = buildWithSlot((s) => {
      s.artifact.typeId = 'shield';
      s.artifact.tier = 40;
      s.artifact.extraUpgrade = true;
      s.nether.enabled = true;
    });
    expect(validateBuild(netherAt40, custom, index)).toEqual([]);
  });

  it('honours a nether rule that does not require the extra upgrade', () => {
    const noExtraSlots = data.rules.artifactSlots.map((rule) => (
      rule.type === 'nether' ? { ...rule, tier: 40, requiresExtraUpgrade: false } : rule
    ));
    const custom: AppData = { ...data, rules: { ...data.rules, artifactSlots: noExtraSlots } };
    expect(artifactTierRules(custom).netherRequiresExtraUpgrade).toBe(false);
    expect(netherSlotUnlocked(40, false, custom)).toBe(true);
    const unlocked = buildWithSlot((s) => {
      s.artifact.typeId = 'shield';
      s.artifact.tier = 40;
      s.nether.enabled = true;
    });
    expect(validateBuild(unlocked, custom, index)).toEqual([]);
  });
});

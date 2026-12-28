// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData, Build } from '../types';
import { createEmptyBuild, makeEmptyGem, validateBuild } from '../build';
import { creatureGemCapacity, gemClassPermission } from '../gems';
import { buildIndexes } from './dataCore';
import { resolveCandidatePool } from './candidatePools';
import { buildSignature, runOptimization } from './optimizer';
import { DEFAULT_GOALS, DEFAULT_SIM_OPTIONS, type OptimizerMove, type OptimizerRequest } from './types';
import type { OptimizerRequestInput } from './optimizerTypes';

function readShard<T>(name: string): T {
  const url = new URL(`../../../public/data/${name}.json`, import.meta.url);
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T;
}

const data: AppData = {
  meta: readShard('meta'), creatures: readShard('creatures'), traits: readShard('traits'), materials: readShard('materials'),
  spells: readShard('spells'), specs: readShard('specs'), perks: readShard('perks'), relics: readShard('relics'),
  cards: readShard('cards'), artifactMods: readShard('artifactMods'), gemProps: readShard('gemProps'),
  reference: readShard('reference'), rules: readShard('rules'), sharedBuilds: readShard('sharedBuilds'),
  scenarios: readShard('scenarios'),
};
const index = buildIndexes(data);
const statted = data.creatures.filter((c) => !!c.baseStats);

const EFREETS = ['Wildfire Efreet', 'Volcanic Efreet', 'Frostfire Efreet', 'Ashbone Efreet', 'Dreadful Efreet', 'Obsidian Efreet'];
const PSYCHIC = 'Unguided Psychic';
const ANIMATUS = 'creature:animatus';
const AEGIS = 'creature:aegis-angel';
const GRAY_MATTER = 'perk:animator:gray-matter';
const MOLECULAR = 'perk:animator:molecular-betrayal';

function creature(name: string) {
  const c = data.creatures.find((x) => x.name === name);
  if (!c) throw new Error(`Missing creature ${name}`);
  return c;
}
function creatureId(name: string): string { return creature(name).id; }
function traitId(name: string): string {
  const t = data.traits.find((x) => x.name === name);
  if (!t) throw new Error(`Missing trait ${name}`);
  return t.id;
}
function jsonClone<T>(value: T): T { return JSON.parse(JSON.stringify(value)) as T; }
function movesWith(...enabled: OptimizerMove[]): Record<OptimizerMove, boolean> {
  const out: Record<OptimizerMove, boolean> = {
    roster: false, fusions: false, order: false, traits: false, gems: false, artifacts: false, relics: false, perks: false, cards: false,
  };
  for (const id of enabled) out[id] = true;
  return out;
}
function efreetBuild(count = 6): Build {
  const b = createEmptyBuild(data.meta.snapshot, 'Efreet golden');
  b.party = b.party.map((slot, i) => ({ ...slot, creatureId: i < count ? creatureId(EFREETS[i]!) : null }));
  return b;
}
function fusedEfreetBuild(count = 6): Build {
  const b = efreetBuild(count);
  const partners = [PSYCHIC, ...EFREETS.slice(0, 5)];
  b.party = b.party.map((slot, i) => (slot.creatureId ? { ...slot, fusionId: creatureId(partners[i]!) } : slot));
  return b;
}
function duplicateBuild(count = 2): Build {
  const b = createEmptyBuild(data.meta.snapshot, 'Duplicate efreets');
  const primary = creatureId('Wildfire Efreet');
  const partner = creatureId(PSYCHIC);
  b.party = b.party.map((slot, i) => (i < count ? { ...slot, creatureId: primary, fusionId: partner } : slot));
  return b;
}
function lowTierLegalBuild(count = 6): Build {
  const sorcerySpells = data.spells.filter((s) => s.klass === 'Sorcery').slice(0, 3);
  if (sorcerySpells.length < 3) throw new Error('Missing Sorcery spell fixtures');
  const build = efreetBuild(count);
  build.party = build.party.map((slot) => (slot.creatureId ? {
    ...slot,
    artifact: {
      typeId: 'sword', tier: 1, extraUpgrade: false,
      statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: null,
    },
    gems: sorcerySpells.map((spell) => ({ spellId: spell.id, tier: 1, propertyIds: [null, null, null] })),
  } : slot));
  build.relics = data.relics.slice(0, count).map((relic, i) => ({
    id: `relic_low_${i}`, relicId: relic.id, bearer: i, rank: 1,
  }));
  build.cardTargets = { [data.cards[0]!.id]: 1 };
  build.guildTargets = { [data.reference.guilds[0]!.id]: 1 };
  return build;
}
function baseRequest(build: Build, overrides: Partial<OptimizerRequestInput> = {}): OptimizerRequestInput {
  return {
    buildId: build.id,
    build,
    sim: { ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 5, scenario: 'dummy', gearMode: 'max' },
    goals: { ...DEFAULT_GOALS },
    acquisition: { hardMaxRd: null, softCost: false },
    moves: movesWith(),
    specMode: 'lock',
    candidateMode: 'build',
    requiredCreatureNames: [],
    bannedCreatureNames: [],
    requiredTraitNames: [],
    bannedTraitNames: [],
    ...overrides,
  } as OptimizerRequestInput;
}
function filledSlots(build: Build) {
  return build.party.filter((s) => s.creatureId);
}
function validationErrors(build: Build) {
  return validateBuild(build, data, index).filter((issue) => issue.severity === 'error');
}
function expectLegalBuild(build: Build) {
  expect(filledSlots(build).length).toBeGreaterThan(0);
  for (const slot of build.party) {
    if (slot.creatureId) {
      const c = index.creatureById.get(slot.creatureId);
      expect(c).toBeTruthy();
      expect(c?.baseStats).toBeTruthy();
    }
    if (slot.fusionId) {
      const f = index.creatureById.get(slot.fusionId);
      expect(f).toBeTruthy();
      expect(f?.baseStats).toBeTruthy();
      expect(slot.fusionId).not.toBe(slot.creatureId);
    }
  }
  expect(validationErrors(build)).toEqual([]);
}
function expectAllCandidatesLegal(result: ReturnType<typeof runOptimization>) {
  expect(result.infeasible).toBe(false);
  for (const candidate of [result.best, ...result.alternatives]) {
    expectLegalBuild(candidate.build);
  }
}

describe('optimizer legality: fusions, constraints, preservation', () => {
  it('finds legal fusions across all creatures with dual benchmarks and pool metadata', () => {
    const result = runOptimization(baseRequest(efreetBuild(6), {
      candidateMode: 'all',
      moves: movesWith('fusions'),
    }), data, index);
    expect(result.poolSize).toBe(statted.length);
    expect(result.shortlistSize).toBe(56);
    expect(result.evaluatedCreatures).toBe(statted.length);
    expect(result.notes.some((n) => /Candidate pool: All creatures/.test(n))).toBe(true);
    expect(result.notes.some((n) => /Objectives: dual benchmark/.test(n))).toBe(true);
    expect(result.fusionPolicy).toBe('prefer');
    expectLegalBuild(result.best.build);
    const fused = filledSlots(result.best.build).filter((s) => s.fusionId);
    expect(fused.length).toBeGreaterThan(0);
    expect(result.best.metrics.fusedCount).toBe(fused.length);
    expect(result.best.benchmarks.dummy.metrics.expectedDamage).toBeLessThan(1e12);
    expect(result.best.metrics.objective).toBe('dummy');
    expect(result.best.benchmarks.enemy.metrics.survivabilityPct).toBeGreaterThanOrEqual(0);
    expect(result.notes.some((n) => /56 partner shortlist/.test(n))).toBe(true);
    expect(filledSlots(result.best.build).some((s) => s.fusionId === creatureId(PSYCHIC))).toBe(true);
  }, 30000);

  it('preserves, locks, removes and duplicates fusion partners according to moves and bans', () => {
    const customPoolIds = ['Wildfire Efreet', 'Volcanic Efreet', 'Frostfire Efreet', PSYCHIC].map(creatureId);
    const original = fusedEfreetBuild(6);
    const moved = runOptimization(baseRequest(jsonClone(original), {
      candidateMode: 'custom', customPoolIds, moves: movesWith('roster', 'fusions'),
    }), data, index);
    expectAllCandidatesLegal(moved);
    expect(filledSlots(moved.best.build).some((s) => s.fusionId)).toBe(true);
    moved.best.build.party.forEach((slot, i) => {
      const orig = original.party[i];
      if (orig?.creatureId && orig.fusionId && slot.creatureId === orig.creatureId) {
        expect(slot.fusionId).not.toBeNull();
      }
    });

    const preserved = runOptimization(baseRequest(jsonClone(original), {
      candidateMode: 'custom', customPoolIds, moves: movesWith('roster'),
    }), data, index);
    expectAllCandidatesLegal(preserved);
    expect(preserved.best.build.party.map((s) => s.fusionId)).toEqual(original.party.map((s) => s.fusionId));
    expect(preserved.best.build.party.map((s) => s.creatureId).filter(Boolean).length).toBe(6);

    const lockedPrimaries = runOptimization(baseRequest(efreetBuild(2), {
      candidateMode: 'custom', customPoolIds, moves: movesWith('fusions'),
    }), data, index);
    expectAllCandidatesLegal(lockedPrimaries);
    expect(lockedPrimaries.best.build.party.map((s) => s.creatureId)).toEqual(efreetBuild(2).party.map((s) => s.creatureId));
    expect(lockedPrimaries.best.build.party.some((s) => s.fusionId)).toBe(true);

    const duplicate = runOptimization(baseRequest(duplicateBuild(2), {
      moves: movesWith('fusions'), fusionPolicy: 'preserve-existing',
    }), data, index);
    expectAllCandidatesLegal(duplicate);
    const primaryId = creatureId('Wildfire Efreet');
    const partnerId = creatureId(PSYCHIC);
    expect(filledSlots(duplicate.best.build).every((s) => s.creatureId === primaryId)).toBe(true);
    expect(filledSlots(duplicate.best.build).every((s) => s.fusionId === partnerId)).toBe(true);

    const bannedPartner = creatureId('Ashbone Efreet');
    const repeating = createEmptyBuild(data.meta.snapshot, 'Banned partner duplicates');
    repeating.party = repeating.party.map((slot, i) => (i < 2 ? { ...slot, creatureId: primaryId, fusionId: bannedPartner } : slot));
    const removed = runOptimization(baseRequest(repeating, {
      moves: movesWith('fusions'), bannedCreatureNames: ['Ashbone Efreet'],
    }), data, index);
    expectAllCandidatesLegal(removed);
    expect(filledSlots(removed.best.build).every((s) => s.fusionId === null)).toBe(true);
    expect(filledSlots(removed.best.build).some((s) => s.fusionId === bannedPartner || s.creatureId === bannedPartner)).toBe(false);
    expect(removed.best.changes).toContain('Fusions: removed (all creatures unfused)');
    expect(removed.best.changes.some((c) => c.replace(/\s+/g, ' ').trim() === 'Fusions:')).toBe(false);
  }, 30000);

  it('applies fusion constraints, custom pools and prefer/require-all/preserve-existing/any policies', () => {
    const customIds = ['Wildfire Efreet', 'Volcanic Efreet', PSYCHIC].map(creatureId);
    const custom = runOptimization(baseRequest(efreetBuild(2), {
      candidateMode: 'custom', customPoolIds: customIds, moves: movesWith('roster', 'fusions'),
    }), data, index);
    expectAllCandidatesLegal(custom);
    expect(custom.poolSize).toBe(customIds.length);
    expect(custom.shortlistSize).toBe(customIds.length);
    expect(custom.notes.some((n) => /Custom pool/.test(n))).toBe(true);
    expect(custom.notes.some((n) => new RegExp(`${customIds.length} eligible, ${customIds.length} in pool`).test(n))).toBe(true);
    for (const slot of filledSlots(custom.best.build)) {
      if (slot.creatureId) expect(customIds).toContain(slot.creatureId);
      if (slot.fusionId) expect(customIds).toContain(slot.fusionId);
    }

    const psyId = creatureId(PSYCHIC);
    const themeSource = efreetBuild(1);
    const burningPool = resolveCandidatePool({ data, index, build: themeSource, mode: 'theme:burning', hardMaxRd: null });
    const expectedBurning = burningPool.creatures.length + (burningPool.creatures.some((c) => c.id === psyId) ? 0 : 1);
    const required = runOptimization(baseRequest(themeSource, {
      candidateMode: 'theme:burning', moves: movesWith('fusions'), requiredCreatureNames: [PSYCHIC],
    }), data, index);
    expectAllCandidatesLegal(required);
    expect(required.poolSize).toBe(expectedBurning);
    expect(required.notes.some((n) => /Burning theme/.test(n))).toBe(true);
    expect(required.best.build.party.some((s) => s.fusionId === psyId || s.creatureId === psyId)).toBe(true);

    const banned = runOptimization(baseRequest(fusedEfreetBuild(2), {
      moves: movesWith('fusions'), bannedCreatureNames: [PSYCHIC],
    }), data, index);
    expectAllCandidatesLegal(banned);
    expect(banned.best.build.party.some((s) => s.creatureId === psyId || s.fusionId === psyId)).toBe(false);

    const requireAll = runOptimization(baseRequest(efreetBuild(2), {
      candidateMode: 'custom', customPoolIds: customIds, moves: movesWith('fusions'), fusionPolicy: 'require-all',
    }), data, index);
    expectAllCandidatesLegal(requireAll);
    expect(filledSlots(requireAll.best.build).filter((s) => s.fusionId).length).toBe(filledSlots(requireAll.best.build).length);
    expect(requireAll.notes.some((n) => /Fusion policy:/.test(n))).toBe(true);

    const singleId = creatureId('Wildfire Efreet');
    const single = createEmptyBuild(data.meta.snapshot, 'Single species');
    single.party[0]!.creatureId = singleId;
    const singleReq = baseRequest(single, {
      candidateMode: 'custom', customPoolIds: [singleId], moves: movesWith('fusions'), fusionPolicy: 'require-all',
    });
    const singleAll = runOptimization(singleReq, data, index);
    expectAllCandidatesLegal(singleAll);
    expect(filledSlots(singleAll.best.build).filter((s) => s.fusionId).length).toBe(0);
    expect(singleAll.notes.some((n) => /require-all could not be satisfied/i.test(n))).toBe(true);

    const singleAny = runOptimization({ ...singleReq, fusionPolicy: 'any' }, data, index);
    expectAllCandidatesLegal(singleAny);
    expect(filledSlots(singleAny.best.build).filter((s) => s.fusionId).length).toBe(0);
    expect(singleAny.best.score).toBeCloseTo(singleAny.best.metrics.objectiveScore ?? 0, 6);

    const mixed = fusedEfreetBuild(3);
    mixed.party = mixed.party.map((slot, i) => ({ ...slot, fusionId: i >= 2 ? null : slot.fusionId }));
    const originalPairs = new Set(mixed.party.filter((s) => s.creatureId && s.fusionId).map((s) => `${s.creatureId}=>${s.fusionId}`));
    const preserve = runOptimization(baseRequest(mixed, {
      moves: movesWith('roster', 'fusions'), fusionPolicy: 'preserve-existing',
    }), data, index);
    expectAllCandidatesLegal(preserve);
    const preservedPairs = new Set(preserve.best.build.party.filter((s) => s.creatureId && s.fusionId).map((s) => `${s.creatureId}=>${s.fusionId}`));
    for (const pair of originalPairs) expect(preservedPairs.has(pair)).toBe(true);
    expect(filledSlots(preserve.best.build).filter((s) => s.fusionId).length).toBeGreaterThanOrEqual(originalPairs.size);

    const efreetPoolIds = EFREETS.slice(0, 2).map(creatureId);
    for (const policy of ['prefer', 'any'] as const) {
      const restricted = runOptimization(baseRequest(fusedEfreetBuild(2), {
        candidateMode: 'custom', customPoolIds: efreetPoolIds, moves: movesWith('fusions'), fusionPolicy: policy,
      }), data, index);
      expectAllCandidatesLegal(restricted);
      expect(restricted.poolSize).toBe(efreetPoolIds.length);
      expect(filledSlots(restricted.best.build).some((s) => s.fusionId === psyId)).toBe(true);
    }
  }, 30000);

  it('protects required traits and filters banned innate and fused traits from every candidate', () => {
    const required = runOptimization(baseRequest(efreetBuild(2), {
      moves: movesWith('traits', 'artifacts'), requiredTraitNames: ['Negative Noise'],
    }), data, index);
    expectAllCandidatesLegal(required);
    const requiredId = traitId('Negative Noise');
    const allCandidates = [required.best, ...required.alternatives];
    for (const candidate of allCandidates) {
      const traits = new Set<string>();
      for (const slot of candidate.build.party) {
        if (slot.artifactTraitId) traits.add(slot.artifactTraitId);
        if (slot.nether?.enabled) for (const tid of slot.nether.traitIds || []) if (tid) traits.add(tid);
        const p = slot.creatureId ? index.creatureById.get(slot.creatureId) : null;
        const f = slot.fusionId ? index.creatureById.get(slot.fusionId) : null;
        if (p?.traitId) traits.add(p.traitId);
        if (f?.traitId) traits.add(f.traitId);
      }
      expect(traits.has(requiredId)).toBe(true);
    }

    const bloodlineId = traitId('Bloodline');
    const psyId = creatureId(PSYCHIC);
    const pool = [creatureId('Wildfire Efreet'), creatureId('Volcanic Efreet'), psyId];
    const bannedInnate = runOptimization(baseRequest(efreetBuild(2), {
      candidateMode: 'custom', customPoolIds: pool, moves: movesWith('fusions'), bannedTraitNames: ['Bloodline'],
    }), data, index);
    expectAllCandidatesLegal(bannedInnate);
    for (const candidate of [bannedInnate.best, ...bannedInnate.alternatives]) {
      const traits = new Set<string>();
      for (const slot of candidate.build.party) {
        if (slot.artifactTraitId) traits.add(slot.artifactTraitId);
        if (slot.nether?.enabled) for (const tid of slot.nether.traitIds || []) if (tid) traits.add(tid);
        const p = slot.creatureId ? index.creatureById.get(slot.creatureId) : null;
        const f = slot.fusionId ? index.creatureById.get(slot.fusionId) : null;
        if (p?.traitId) traits.add(p.traitId);
        if (f?.traitId) traits.add(f.traitId);
      }
      expect(traits.has(bloodlineId)).toBe(false);
      expect(candidate.build.party.some((s) => s.creatureId === psyId || s.fusionId === psyId)).toBe(false);
    }

    const ashesId = traitId('Ashes to Ashes');
    const wildfireId = creatureId('Wildfire Efreet');
    const burningPoolIds = ['Wildfire Efreet', 'Volcanic Efreet', 'Frostfire Efreet'].map(creatureId);
    const bannedBurning = runOptimization(baseRequest(efreetBuild(2), {
      candidateMode: 'custom', customPoolIds: burningPoolIds,
      moves: movesWith('roster', 'fusions'), bannedTraitNames: ['Ashes to Ashes'],
    }), data, index);
    expectAllCandidatesLegal(bannedBurning);
    for (const candidate of [bannedBurning.best, ...bannedBurning.alternatives]) {
      const traits = new Set<string>();
      for (const slot of candidate.build.party) {
        if (slot.artifactTraitId) traits.add(slot.artifactTraitId);
        if (slot.nether?.enabled) for (const tid of slot.nether.traitIds || []) if (tid) traits.add(tid);
        const p = slot.creatureId ? index.creatureById.get(slot.creatureId) : null;
        const f = slot.fusionId ? index.creatureById.get(slot.fusionId) : null;
        if (p?.traitId) traits.add(p.traitId);
        if (f?.traitId) traits.add(f.traitId);
      }
      expect(traits.has(ashesId)).toBe(false);
      expect(candidate.build.party.some((s) => s.creatureId === wildfireId || s.fusionId === wildfireId)).toBe(false);
    }
  }, 30000);

  it('detects gem property-only changes and reports no-op accurately', () => {
    const runGems = (build: Build) => runOptimization(baseRequest(build, {
      moves: movesWith('gems'),
    }), data, index);
    const first = runGems(efreetBuild(1));
    expectAllCandidatesLegal(first);
    const firstFilled = filledSlots(first.best.build);
    expect(firstFilled.some((s) => s.gems.some((g) => g.propertyIds.some(Boolean)))).toBe(true);
    expect(firstFilled.every((s) => s.gems.every((g) => g.tier === 15))).toBe(true);

    const stripped = jsonClone(first.best.build);
    for (const slot of stripped.party) for (const gem of slot.gems) gem.propertyIds = [null, null, null];
    const second = runGems(stripped);
    expectAllCandidatesLegal(second);
    expect(filledSlots(second.best.build).map((s) => s.gems.map((g) => [g.spellId, g.tier])))
      .toEqual(firstFilled.map((s) => s.gems.map((g) => [g.spellId, g.tier])));
    expect(filledSlots(second.best.build).some((s) => s.gems.some((g) => g.propertyIds.some(Boolean)))).toBe(true);
    expect(second.best.changes.some((c) => c.startsWith('Spell Gems:'))).toBe(true);
    expect(second.best.changes.some((c) => /No changes/.test(c))).toBe(false);

    const third = runGems(jsonClone(second.best.build));
    expect(third.best.changes.some((c) => c.startsWith('Spell Gems:'))).toBe(false);
    expect(third.best.changes.some((c) => /No changes/.test(c))).toBe(true);
  }, 30000);

  it('preserves nether spellIds and includes nether and ascension fields in buildSignature', () => {
    const spellA = data.spells[0]!.id;
    const spellB = data.spells[1]!.id;
    const build = efreetBuild(2);
    build.party = build.party.map((slot, i) => (i < 2 ? {
      ...slot,
      artifact: { ...slot.artifact, tier: 50, extraUpgrade: true },
      nether: {
        enabled: i % 2 === 0,
        rarity: 30 + i,
        traitIds: [null, null, null],
        spellIds: [i % 2 === 0 ? spellA : spellB, null, null],
        extraGemSlots: 0,
        note: `keep-${i}`,
      },
    } : slot));
    const originalSpellIds = build.party.map((s) => [...s.nether.spellIds]);
    const result = runOptimization(baseRequest(build, {
      moves: movesWith('roster', 'fusions', 'traits'),
    }), data, index);
    expectAllCandidatesLegal(result);
    expect(result.best.build.party.map((s) => s.nether.spellIds)).toEqual(originalSpellIds);
    expect(result.best.changes.some((c) => c.startsWith('Nether spells:'))).toBe(false);
    for (const candidate of [result.best, ...result.alternatives]) {
      expect(candidate.build.party.map((s) => s.nether.spellIds)).toEqual(originalSpellIds);
    }

    const base = efreetBuild(2);
    const sigBase = buildSignature(base);
    expect(buildSignature(jsonClone(base))).toBe(sigBase);
    const asc = jsonClone(base);
    asc.ascensionAllSpecs = !asc.ascensionAllSpecs;
    expect(buildSignature(asc)).not.toBe(sigBase);
    const netherSpell = jsonClone(base);
    netherSpell.party[0]!.nether.spellIds = [spellA, null, null];
    expect(buildSignature(netherSpell)).not.toBe(sigBase);
    const netherExtra = jsonClone(base);
    netherExtra.party[0]!.nether.extraGemSlots = 2;
    expect(buildSignature(netherExtra)).not.toBe(sigBase);
    const netherRarity = jsonClone(base);
    netherRarity.party[0]!.nether.rarity = 42;
    expect(buildSignature(netherRarity)).not.toBe(sigBase);
  }, 30000);

  it('preserves low-tier artifacts, gems, relics, cards and guilds exactly when their moves are disabled', () => {
    const buildA = lowTierLegalBuild(2);
    const originalArtifacts = jsonClone(filledSlots(buildA).map((s) => s.artifact));
    const originalGems = jsonClone(filledSlots(buildA).map((s) => s.gems));
    const resA = runOptimization(baseRequest(buildA, {
      moves: movesWith('traits'),
    }), data, index);
    expectAllCandidatesLegal(resA);
    expect(validationErrors(resA.best.build)).toEqual([]);
    expect(filledSlots(resA.best.build).map((s) => s.artifact)).toEqual(originalArtifacts);
    expect(filledSlots(resA.best.build).map((s) => s.gems)).toEqual(originalGems);

    const buildB = lowTierLegalBuild(2);
    const originalRelics = jsonClone(buildB.relics);
    const originalCards = jsonClone(buildB.cardTargets);
    const originalGuilds = jsonClone(buildB.guildTargets);
    const resB = runOptimization(baseRequest(buildB, {
      candidateMode: 'custom', customPoolIds: [creatureId('Wildfire Efreet'), creatureId('Volcanic Efreet'), creatureId(PSYCHIC)],
      moves: movesWith('roster', 'fusions'),
    }), data, index);
    expectAllCandidatesLegal(resB);
    expect(validationErrors(resB.best.build)).toEqual([]);
    expect(resB.best.build.relics).toEqual(originalRelics);
    expect(resB.best.build.cardTargets).toEqual(originalCards);
    expect(resB.best.build.guildTargets).toEqual(originalGuilds);
  }, 30000);

  it('clears late systems under hard RD limits and repairs perk/anointment legality', () => {
    const eligible = data.perks.find((p) => p.anointmentEligible && !p.ascension && (p.ranks || 0) > 0);
    if (!eligible) throw new Error('Missing eligible anointment perk fixture');
    const guild = data.reference.guilds[0]!.id;
    const makeBuild = () => {
      const b = efreetBuild(2);
      b.anointments = [eligible.id];
      b.guildTargets = { [guild]: 50 };
      b.relics = [{ id: 'relic_hardrd', relicId: data.relics[0]!.id, bearer: 0, rank: 1 }];
      return b;
    };
    const preserved = runOptimization(baseRequest(makeBuild(), {
      moves: movesWith('perks', 'cards', 'relics'), acquisition: { hardMaxRd: 240, softCost: false },
    }), data, index);
    expectAllCandidatesLegal(preserved);
    expect(preserved.best.build.anointments).toEqual([]);
    expect(preserved.best.build.guildTargets).toEqual({});
    expect(preserved.best.build.relics.length).toBeGreaterThan(0);

    const off = runOptimization(baseRequest(makeBuild(), {
      moves: movesWith(), acquisition: { hardMaxRd: 30, softCost: false },
    }), data, index);
    expectAllCandidatesLegal(off);
    expect(validationErrors(off.best.build)).toEqual([]);
    expect(off.best.build.anointments).toEqual([]);
    expect(off.best.build.guildTargets).toEqual({});
    expect(off.best.build.relics).toEqual([]);

    const spec = data.specs[0]!;
    const specPerk = data.perks.find((p) => spec.perkIds.includes(p.id));
    const ineligible = data.perks.find((p) => !p.anointmentEligible && (p.ranks || 0) > 0);
    if (!specPerk || !ineligible) throw new Error('Missing perk fixtures');
    for (const moves of [movesWith(), movesWith('perks'), movesWith('roster', 'fusions', 'perks')]) {
      const b = efreetBuild(1);
      b.specializationId = spec.id;
      b.perkRanks = { [specPerk.id]: (specPerk.ranks || 1) + 1 };
      b.anointments = [ineligible.id];
      const result = runOptimization(baseRequest(b, {
        moves,
        locks: { creature: [false, true, true, true, true, true], fusion: [false, true, true, true, true, true] },
      }), data, index);
      expectAllCandidatesLegal(result);
      const out = result.best.build;
      expect(out.perkRanks[specPerk.id] ?? 0).toBeLessThanOrEqual(specPerk.ranks || 1);
      expect(out.anointments).not.toContain(ineligible.id);
      const issues = validateBuild(out, data, index);
      expect(issues.filter((i) => i.severity === 'error')).toEqual([]);
      expect(issues.some((i) => i.id.startsWith('perk-rank-'))).toBe(false);
      expect(issues.some((i) => i.id.startsWith('anoint-ineligible-'))).toBe(false);
    }
  }, 30000);

  it('keeps both fused and unfused alternatives from diverse fusion seeds', () => {
    const req: OptimizerRequest = {
      ...baseRequest(efreetBuild(3), { candidateMode: 'theme:burning', moves: movesWith('fusions') }),
      timeBudgetMs: 3000,
    };
    const result = runOptimization(req, data, index);
    expectAllCandidatesLegal(result);
    const fusedCount = (b: Build) => filledSlots(b).filter((s) => s.fusionId).length;
    expect(fusedCount(result.best.build)).toBeGreaterThan(0);
    const all = [result.best, ...result.alternatives];
    expect(all.some((c) => fusedCount(c.build) > 0)).toBe(true);
    expect(all.some((c) => fusedCount(c.build) === 0)).toBe(true);
  }, 30000);
});

function animatorBuild(grayRank: number, slots = 1): Build {
  const b = createEmptyBuild(data.meta.snapshot, 'Animator gem capacity');
  b.specializationId = 'spec:animator';
  b.party = b.party.map((slot, i) => {
    if (i >= slots) return slot;
    return {
      ...slot,
      creatureId: i === 0 ? ANIMATUS : AEGIS,
      gems: i === 0 ? Array.from({ length: 5 }, () => makeEmptyGem()) : slot.gems,
    };
  });
  if (grayRank > 0) b.perkRanks[GRAY_MATTER] = grayRank;
  return b;
}

function expectCapacityLegal(result: ReturnType<typeof runOptimization>) {
  expect(result.infeasible).toBe(false);
  for (const candidate of [result.best, ...result.alternatives]) {
    const b = candidate.build;
    expect(validationErrors(b), candidate.changes.join('; ')).toEqual([]);
    for (let i = 0; i < b.party.length; i += 1) {
      const slot = b.party[i]!;
      const cap = creatureGemCapacity(b, i, data, index).max;
      expect(slot.gems.length, `slot ${i + 1} gems ${slot.gems.length} > capacity ${cap}`).toBeLessThanOrEqual(cap);
      if (slot.gems.length > 3) {
        expect(creatureGemCapacity(b, i, data, index).bonus).toBeGreaterThan(0);
      }
      for (const gem of slot.gems) {
        if (!gem.spellId) continue;
        const spell = index.spellById.get(gem.spellId);
        if (!spell) continue;
        expect(gemClassPermission(b, i, spell, data, index, gem).allowed).toBe(true);
      }
    }
    const animatusCount = b.party.reduce((n, s) => n + (s.creatureId === ANIMATUS ? 1 : 0) + (s.fusionId === ANIMATUS ? 1 : 0), 0);
    expect(animatusCount).toBeLessThanOrEqual(1);
  }
}

describe('optimizer legality: gem capacity and positional perks', () => {
  it('keeps legal 5-gem Animatus candidates with Gray Matter and trims overflow or removed capacity', () => {
    const legalSource = animatorBuild(2);
    expect(validationErrors(legalSource)).toEqual([]);
    const legal = runOptimization(baseRequest(legalSource, { moves: movesWith('gems', 'traits', 'artifacts') }), data, index);
    expectCapacityLegal(legal);
    expect(legal.best.build.party.some((s) => s.creatureId === ANIMATUS)).toBe(true);

    const overflow = animatorBuild(0);
    expect(validateBuild(overflow, data, index).some((i) => i.id === 'slot-1-gems-overflow')).toBe(true);
    const trimmedOverflow = runOptimization(baseRequest(overflow, { moves: movesWith('gems', 'perks', 'artifacts') }), data, index);
    expectCapacityLegal(trimmedOverflow);

    const removedPerk = runOptimization(baseRequest(animatorBuild(2), { moves: movesWith('perks') }), data, index);
    expectCapacityLegal(removedPerk);
  }, 30000);

  it('preserves manual gem slots and sanitizes locked capacity traits before trimming', () => {
    const manual = createEmptyBuild(data.meta.snapshot, 'Manual gem slots');
    manual.party[0]!.creatureId = AEGIS;
    manual.party[0]!.gemSlotBonus = 1;
    manual.party[0]!.gems = Array.from({ length: 4 }, () => makeEmptyGem());
    expect(validationErrors(manual)).toEqual([]);
    const manualResult = runOptimization(baseRequest(manual, { gearPolicy: 'keep' }), data, index);
    expect(manualResult.infeasible).toBe(false);
    expect(manualResult.best.build.party[0]!.gemSlotBonus).toBe(1);
    expect(manualResult.best.build.party[0]!.gems).toHaveLength(4);
    expectCapacityLegal(manualResult);

    const locked = createEmptyBuild(data.meta.snapshot, 'Locked trait capacity');
    locked.party[0]!.creatureId = AEGIS;
    locked.party[0]!.gems = Array.from({ length: 4 }, () => makeEmptyGem());
    locked.party[1]!.creatureId = creatureId('Ashmouth Cerberus');
    locked.party[1]!.artifactTraitId = 'trait:adept-wizarding';
    expect(validateBuild(locked, data, index).some((i) => i.id === 'slot-2-artifact-trait-locked' && i.severity === 'error')).toBe(true);
    const lockedResult = runOptimization(baseRequest(locked, { gearPolicy: 'keep' }), data, index);
    expect(lockedResult.infeasible).toBe(false);
    expect(lockedResult.best.build.party[0]!.gems).toHaveLength(3);
    expect(lockedResult.best.build.party[1]!.artifactTraitId).toBeNull();
    expectCapacityLegal(lockedResult);
  }, 30000);

  it('treats disabled Animatus positional perks as inert and never buys them while conflicted', () => {
    const positionalBuild = (animatusSlot: number, rank: number): Build => {
      const b = createEmptyBuild(data.meta.snapshot, 'Animator positional optimizer');
      b.specializationId = 'spec:animator';
      b.party = b.party.map((slot, i) => ({ ...slot, creatureId: i === animatusSlot ? ANIMATUS : null }));
      b.perkRanks[MOLECULAR] = rank;
      return b;
    };
    const conflict = positionalBuild(2, 4);
    expect(validateBuild(conflict, data, index).some((i) => i.id === `team-animator-slot-conflict-${MOLECULAR}`)).toBe(true);
    const flagged = runOptimization(baseRequest(conflict, { moves: movesWith('perks'), gearPolicy: 'upgrade' }), data, index);
    expect(flagged.infeasible).toBe(false);
    expect(flagged.best.build.perkRanks[MOLECULAR] ?? 0).toBeLessThanOrEqual(4);
    expect(flagged.best.inertPicks.some((p) => /Molecular Betrayal/.test(p))).toBe(true);
    expect(flagged.warnings.some((w) => /Positional perk disabled: Molecular Betrayal/.test(w))).toBe(true);

    const noBuy = runOptimization(baseRequest(positionalBuild(2, 0), { moves: movesWith('perks'), gearPolicy: 'free' }), data, index);
    expect(noBuy.infeasible).toBe(false);
    expect(noBuy.best.build.perkRanks[MOLECULAR] ?? 0).toBe(0);

    const buy = runOptimization(baseRequest(positionalBuild(0, 0), { moves: movesWith('perks'), gearPolicy: 'free' }), data, index);
    expect(buy.infeasible).toBe(false);
    expect(buy.best.build.perkRanks[MOLECULAR] ?? 0).toBeGreaterThan(0);
  }, 30000);
});

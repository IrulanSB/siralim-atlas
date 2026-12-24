// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData, Build } from '../types';
import { createEmptyBuild, validateBuild } from '../build';
import { buildIndexes } from './dataCore';
import { buildSignature, runOptimization } from './optimizer';
import {
  DEFAULT_GOALS, DEFAULT_SIM_OPTIONS, type OptimizerMove, type OptimizerRequest,
} from './types';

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

function creature(name: string) {
  const c = data.creatures.find((x) => x.name === name);
  if (!c) throw new Error(`Missing creature ${name}`);
  return c;
}

function traitId(name: string): string {
  const t = data.traits.find((x) => x.name === name);
  if (!t) throw new Error(`Missing trait ${name}`);
  return t.id;
}

function jsonClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function buildTraitIds(build: Build): Set<string> {
  const out = new Set<string>();
  for (const slot of build.party) {
    if (slot.artifactTraitId) out.add(slot.artifactTraitId);
    if (slot.nether?.enabled) for (const tid of slot.nether.traitIds || []) if (tid) out.add(tid);
    const p = slot.creatureId ? index.creatureById.get(slot.creatureId) : null;
    const f = slot.fusionId ? index.creatureById.get(slot.fusionId) : null;
    if (p?.traitId) out.add(p.traitId);
    if (f?.traitId) out.add(f.traitId);
  }
  return out;
}

const ALL_MOVES: Record<OptimizerMove, boolean> = {
  roster: true, fusions: true, order: true, traits: true, gems: true, artifacts: true, relics: true, perks: true, cards: true,
};

function movesWith(...enabled: OptimizerMove[]): Record<OptimizerMove, boolean> {
  const out: Record<OptimizerMove, boolean> = {
    roster: false, fusions: false, order: false, traits: false, gems: false, artifacts: false, relics: false, perks: false, cards: false,
  };
  for (const id of enabled) out[id] = true;
  return out;
}

function efreetBuild(): Build {
  const names = ['Wildfire Efreet', 'Volcanic Efreet', 'Frostfire Efreet', 'Ashbone Efreet', 'Dreadful Efreet', 'Obsidian Efreet'];
  const b = createEmptyBuild(data.meta.snapshot, 'Efreet golden');
  b.party = b.party.map((slot, i) => ({ ...slot, creatureId: creature(names[i]).id }));
  return b;
}

function fusedEfreetBuild(): Build {
  const b = efreetBuild();
  const partners = ['Unguided Psychic', 'Wildfire Efreet', 'Volcanic Efreet', 'Frostfire Efreet', 'Ashbone Efreet', 'Dreadful Efreet'];
  b.party = b.party.map((slot, i) => ({ ...slot, fusionId: creature(partners[i]).id }));
  return b;
}

function duplicateBuild(): Build {
  const b = createEmptyBuild(data.meta.snapshot, 'Duplicate efreets');
  const primary = creature('Wildfire Efreet').id;
  const partner = creature('Unguided Psychic').id;
  b.party = b.party.map((slot) => ({ ...slot, creatureId: primary, fusionId: partner }));
  return b;
}

function baseRequest(build: Build): OptimizerRequest {
  return {
    buildId: build.id,
    build,
    sim: { ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 5, scenario: 'dummy', gearMode: 'max' },
    goals: { ...DEFAULT_GOALS },
    acquisition: { hardMaxRd: null, softCost: false },
    moves: { ...ALL_MOVES },
    specMode: 'lock',
    candidateMode: 'all',
    requiredCreatureNames: [],
    bannedCreatureNames: [],
    requiredTraitNames: [],
    bannedTraitNames: [],
    timeBudgetMs: 3000,
  };
}

function expectLegalBuild(build: Build) {
  expect(build.party.filter((s) => s.creatureId).length).toBe(6);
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
  expect(validateBuild(build, data, index).filter((i) => i.severity === 'error')).toEqual([]);
}

function fusedCount(build: Build): number {
  return build.party.filter((s) => s.creatureId && s.fusionId).length;
}

function pairSet(build: Build): Set<string> {
  return new Set(build.party.filter((s) => s.creatureId && s.fusionId).map((s) => `${s.creatureId}=>${s.fusionId}`));
}

function validationErrors(build: Build) {
  return validateBuild(build, data, index).filter((issue) => issue.severity === 'error');
}

function eligibleAnointmentPerk() {
  const perk = data.perks.find((p) => p.anointmentEligible && !p.ascension && (p.ranks || 0) > 0);
  if (!perk) throw new Error('Missing eligible anointment perk fixture');
  return perk;
}

function lowTierLegalBuild(): Build {
  const sorcerySpells = data.spells.filter((s) => s.klass === 'Sorcery').slice(0, 3);
  if (sorcerySpells.length < 3) throw new Error('Missing Sorcery spell fixtures');
  const build = efreetBuild();
  build.party = build.party.map((slot) => ({
    ...slot,
    artifact: {
      typeId: 'sword', tier: 1, extraUpgrade: false,
      statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: null,
    },
    gems: sorcerySpells.map((spell) => ({ spellId: spell.id, tier: 1, propertyIds: [null, null, null] })),
  }));
  build.relics = data.relics.slice(0, 6).map((relic, i) => ({
    id: `relic_low_${i}`, relicId: relic.id, bearer: i, rank: 1,
  }));
  build.cardTargets = { [data.cards[0].id]: 1 };
  build.guildTargets = { [data.reference.guilds[0].id]: 1 };
  build.specializationId = data.specs[0].id;
  const specPerk = data.perks.find((p) => data.specs[0].perkIds.includes(p.id));
  if (specPerk) build.perkRanks = { [specPerk.id]: 1 };
  return build;
}

describe('optimizer fusions, pools and preservation', () => {
  it('finds legal fusions in default all-creatures mode with dual benchmarks', () => {
    const req = baseRequest(efreetBuild());
    req.candidateMode = 'all';
    req.moves = movesWith('fusions');
    const result = runOptimization(req, data, index);
    expect(result.poolSize).toBe(1362);
    expect(result.shortlistSize).toBe(56);
    expect(result.evaluatedCreatures).toBe(1362);
    expect(result.notes.some((n) => /Candidate pool: All creatures/.test(n))).toBe(true);
    expect(result.notes.some((n) => /Objectives: dual benchmark/.test(n))).toBe(true);
    expect(result.fusionPolicy).toBe('prefer');
    expectLegalBuild(result.best.build);
    const fused = result.best.build.party.filter((s) => s.creatureId && s.fusionId);
    expect(fused.length).toBeGreaterThan(0);
    expect(result.best.metrics.fusedCount).toBe(fused.length);
    expect(result.best.benchmarks.dummy.metrics.expectedDamage).toBeLessThan(1e12);
    expect(result.best.metrics.objective).toBe('dummy');
    expect(result.best.benchmarks.enemy.metrics.survivabilityPct).toBeGreaterThanOrEqual(0);
    expect(result.notes.some((n) => /56 partner shortlist/.test(n))).toBe(true);
    const psyId = creature('Unguided Psychic').id;
    expect(result.best.build.party.some((s) => s.fusionId === psyId)).toBe(true);
  }, 40000);

  it('keeps or replaces existing fusions with non-null partners when fusions move', () => {
    const original = fusedEfreetBuild();
    const req = baseRequest(original);
    req.candidateMode = 'all';
    req.moves = movesWith('roster', 'fusions');
    const result = runOptimization(req, data, index);
    expectLegalBuild(result.best.build);
    const fused = result.best.build.party.filter((s) => s.creatureId && s.fusionId);
    expect(fused.length).toBeGreaterThan(0);
    result.best.build.party.forEach((slot, i) => {
      const orig = original.party[i];
      if (orig?.creatureId && orig.fusionId && slot.creatureId === orig.creatureId) {
        expect(slot.fusionId).not.toBeNull();
      }
    });
  }, 40000);

  it('preserves existing partners when moves.fusions is false even if primaries change', () => {
    const original = fusedEfreetBuild();
    const req = baseRequest(original);
    req.candidateMode = 'build';
    req.moves = movesWith('roster');
    const result = runOptimization(req, data, index);
    expectLegalBuild(result.best.build);
    expect(result.best.build.party.map((s) => s.fusionId)).toEqual(original.party.map((s) => s.fusionId));
    expect(result.best.build.party.map((s) => s.creatureId).filter(Boolean).length).toBe(6);
  }, 20000);

  it('locks current primaries when moves.roster is false but allows partner selection', () => {
    const original = efreetBuild();
    const req = baseRequest(original);
    req.candidateMode = 'all';
    req.moves = movesWith('fusions');
    const result = runOptimization(req, data, index);
    expectLegalBuild(result.best.build);
    expect(result.best.build.party.map((s) => s.creatureId)).toEqual(original.party.map((s) => s.creatureId));
    expect(result.best.build.party.some((s) => s.fusionId)).toBe(true);
  }, 30000);

  it('allows duplicate species as primaries and partners across slots', () => {
    const original = duplicateBuild();
    const req = baseRequest(original);
    req.candidateMode = 'build';
    req.moves = movesWith('fusions');
    req.fusionPolicy = 'preserve-existing';
    const result = runOptimization(req, data, index);
    expectLegalBuild(result.best.build);
    const primaryId = creature('Wildfire Efreet').id;
    const partnerId = creature('Unguided Psychic').id;
    expect(result.best.build.party.every((s) => s.creatureId === primaryId)).toBe(true);
    expect(result.best.build.party.every((s) => s.fusionId === partnerId)).toBe(true);
  }, 20000);

  it('applies required and banned constraints to fusion partners and force-includes required creatures', () => {
    const reqA = baseRequest(efreetBuild());
    reqA.candidateMode = 'theme:burning';
    reqA.moves = movesWith('fusions');
    reqA.requiredCreatureNames = ['Unguided Psychic'];
    const resultA = runOptimization(reqA, data, index);
    expectLegalBuild(resultA.best.build);
    expect(resultA.poolSize).toBe(28);
    expect(resultA.notes.some((n) => /Burning theme/.test(n))).toBe(true);
    const psyId = creature('Unguided Psychic').id;
    expect(resultA.best.build.party.some((s) => s.fusionId === psyId || s.creatureId === psyId)).toBe(true);

    const reqB = baseRequest(fusedEfreetBuild());
    reqB.candidateMode = 'build';
    reqB.moves = movesWith('fusions');
    reqB.bannedCreatureNames = ['Unguided Psychic'];
    const resultB = runOptimization(reqB, data, index);
    expectLegalBuild(resultB.best.build);
    expect(resultB.best.build.party.some((s) => s.creatureId === psyId || s.fusionId === psyId)).toBe(false);
  }, 30000);

  it('honours customPoolIds and reports pool/shortlist metadata', () => {
    const customIds = ['Wildfire Efreet', 'Volcanic Efreet', 'Unguided Psychic'].map((name) => creature(name).id);
    const req = baseRequest(efreetBuild());
    req.candidateMode = 'custom';
    req.customPoolIds = customIds;
    req.moves = movesWith('roster', 'fusions');
    const result = runOptimization(req, data, index);
    expectLegalBuild(result.best.build);
    expect(result.poolSize).toBe(customIds.length);
    expect(result.shortlistSize).toBe(customIds.length);
    expect(result.notes.some((n) => /Custom pool/.test(n))).toBe(true);
    expect(result.notes.some((n) => /3 eligible, 3 in pool/.test(n))).toBe(true);
    for (const slot of result.best.build.party) {
      if (slot.creatureId) expect(customIds).toContain(slot.creatureId);
      if (slot.fusionId) expect(customIds).toContain(slot.fusionId);
    }
  }, 20000);

  it('describes fusion removal cleanly without an empty Fusions line', () => {
    const b = createEmptyBuild(data.meta.snapshot, 'Banned partner duplicates');
    const primary = creature('Wildfire Efreet').id;
    const bannedPartner = creature('Ashbone Efreet').id;
    b.party = b.party.map((slot) => ({ ...slot, creatureId: primary, fusionId: bannedPartner }));
    const req = baseRequest(b);
    req.candidateMode = 'build';
    req.moves = movesWith('fusions');
    req.bannedCreatureNames = ['Ashbone Efreet'];
    const result = runOptimization(req, data, index);
    expectLegalBuild(result.best.build);
    expect(result.best.build.party.every((s) => s.fusionId === null)).toBe(true);
    expect(result.best.build.party.some((s) => s.fusionId === bannedPartner || s.creatureId === bannedPartner)).toBe(false);
    expect(result.best.changes).toContain('Fusions: removed (all creatures unfused)');
    expect(result.best.changes.some((c) => c.replace(/\s+/g, ' ').trim() === 'Fusions:')).toBe(false);
  }, 20000);

  it('enforces require-all, preserve-existing and pure-score any policies with fallback warnings', () => {
    const reqAll = baseRequest(efreetBuild());
    reqAll.candidateMode = 'theme:burning';
    reqAll.moves = movesWith('fusions');
    reqAll.fusionPolicy = 'require-all';
    const resAll = runOptimization(reqAll, data, index);
    expectLegalBuild(resAll.best.build);
    expect(fusedCount(resAll.best.build)).toBe(6);
    expect(resAll.notes.some((n) => /Fusion policy:/.test(n))).toBe(true);

    const singleId = creature('Wildfire Efreet').id;
    const single = createEmptyBuild(data.meta.snapshot, 'Single species');
    single.party = single.party.map((slot) => ({ ...slot, creatureId: singleId }));
    const singleReq = baseRequest(single);
    singleReq.candidateMode = 'custom';
    singleReq.customPoolIds = [singleId];
    singleReq.moves = movesWith('fusions');
    singleReq.fusionPolicy = 'require-all';
    const resSingle = runOptimization(singleReq, data, index);
    expectLegalBuild(resSingle.best.build);
    expect(fusedCount(resSingle.best.build)).toBe(0);
    expect(resSingle.notes.some((n) => /require-all could not be satisfied/i.test(n))).toBe(true);

    const singleAny = { ...singleReq, fusionPolicy: 'any' as const };
    const resAnySingle = runOptimization(singleAny, data, index);
    expectLegalBuild(resAnySingle.best.build);
    expect(fusedCount(resAnySingle.best.build)).toBe(0);
    expect(resAnySingle.best.score).toBeCloseTo(resAnySingle.best.metrics.objectiveScore ?? 0, 6);

    const mixed = fusedEfreetBuild();
    mixed.party = mixed.party.map((slot, i) => ({ ...slot, fusionId: i >= 3 ? null : slot.fusionId }));
    const originalPairs = pairSet(mixed);
    const reqPreserve = baseRequest(mixed);
    reqPreserve.candidateMode = 'build';
    reqPreserve.moves = movesWith('roster', 'fusions');
    reqPreserve.fusionPolicy = 'preserve-existing';
    const resPreserve = runOptimization(reqPreserve, data, index);
    expectLegalBuild(resPreserve.best.build);
    const preserved = pairSet(resPreserve.best.build);
    for (const pair of originalPairs) expect(preserved.has(pair)).toBe(true);
    expect(fusedCount(resPreserve.best.build)).toBeGreaterThanOrEqual(originalPairs.size);

    // Restricted pool: existing off-pool partners stay eligible.
    for (const policy of ['prefer', 'any'] as const) {
      const restricted = fusedEfreetBuild();
      const req = baseRequest(restricted);
      req.candidateMode = 'custom';
      req.customPoolIds = ['Wildfire Efreet', 'Volcanic Efreet', 'Frostfire Efreet', 'Ashbone Efreet', 'Dreadful Efreet', 'Obsidian Efreet'].map((n) => creature(n).id);
      req.moves = movesWith('fusions');
      req.fusionPolicy = policy;
      const result = runOptimization(req, data, index);
      expectLegalBuild(result.best.build);
      expect(result.poolSize).toBe(6);
      const psyId = creature('Unguided Psychic').id;
      expect(result.best.build.party.some((s) => s.fusionId === psyId)).toBe(true);
    }
  }, 40000);

  it('protects required traits and filters banned innate/fused traits', () => {
    const req = baseRequest(efreetBuild());
    req.candidateMode = 'build';
    req.moves = movesWith('traits', 'artifacts');
    req.requiredTraitNames = ['Negative Noise'];
    const result = runOptimization(req, data, index);
    expectLegalBuild(result.best.build);
    const requiredId = traitId('Negative Noise');
    for (const candidate of [result.best, ...result.alternatives]) {
      expectLegalBuild(candidate.build);
      expect(buildTraitIds(candidate.build).has(requiredId)).toBe(true);
    }

    const bloodlineId = traitId('Bloodline');
    const psychicId = creature('Unguided Psychic').id;
    const reqA = baseRequest(efreetBuild());
    reqA.candidateMode = 'all';
    reqA.moves = movesWith('fusions');
    reqA.bannedTraitNames = ['Bloodline'];
    const resultA = runOptimization(reqA, data, index);
    expectLegalBuild(resultA.best.build);
    for (const candidate of [resultA.best, ...resultA.alternatives]) {
      expect(buildTraitIds(candidate.build).has(bloodlineId)).toBe(false);
      expect(candidate.build.party.some((s) => s.creatureId === psychicId || s.fusionId === psychicId)).toBe(false);
    }

    const ashesId = traitId('Ashes to Ashes');
    const wildfireId = creature('Wildfire Efreet').id;
    const reqB = baseRequest(efreetBuild());
    reqB.candidateMode = 'efreet-burning';
    reqB.moves = movesWith('roster', 'fusions');
    reqB.bannedTraitNames = ['Ashes to Ashes'];
    const resultB = runOptimization(reqB, data, index);
    expectLegalBuild(resultB.best.build);
    for (const candidate of [resultB.best, ...resultB.alternatives]) {
      expect(buildTraitIds(candidate.build).has(ashesId)).toBe(false);
      expect(candidate.build.party.some((s) => s.creatureId === wildfireId || s.fusionId === wildfireId)).toBe(false);
    }
  }, 50000);

  it('detects gem property-only changes and reports no-op accurately', () => {
    const runGems = (build: Build) => {
      const req = baseRequest(build);
      req.candidateMode = 'build';
      req.moves = movesWith('gems');
      return runOptimization(req, data, index);
    };
    const first = runGems(efreetBuild());
    expectLegalBuild(first.best.build);
    expect(first.best.build.party.some((s) => s.gems.some((g) => g.propertyIds.some(Boolean)))).toBe(true);
    expect(first.best.build.party.every((s) => s.gems.every((g) => g.tier === 15))).toBe(true);

    const stripped = jsonClone(first.best.build);
    for (const slot of stripped.party) {
      for (const gem of slot.gems) gem.propertyIds = [null, null, null];
    }
    const second = runGems(stripped);
    expectLegalBuild(second.best.build);
    expect(second.best.build.party.map((s) => s.gems.map((g) => [g.spellId, g.tier])))
      .toEqual(first.best.build.party.map((s) => s.gems.map((g) => [g.spellId, g.tier])));
    expect(second.best.build.party.some((s) => s.gems.some((g) => g.propertyIds.some(Boolean)))).toBe(true);
    expect(second.best.changes.some((c) => c.startsWith('Spell Gems:'))).toBe(true);
    expect(second.best.changes.some((c) => /No changes/.test(c))).toBe(false);

    const third = runGems(jsonClone(second.best.build));
    expect(third.best.changes.some((c) => c.startsWith('Spell Gems:'))).toBe(false);
    expect(third.best.changes.some((c) => /No changes/.test(c))).toBe(true);
  }, 30000);

  it('preserves nether spellIds through trait/primary optimization and includes nether fields in signature', () => {
    const spellA = data.spells[0].id;
    const spellB = data.spells[1].id;
    const build = efreetBuild();
    build.party = build.party.map((slot, i) => ({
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
    }));
    const originalSpellIds = build.party.map((s) => [...s.nether.spellIds]);
    const req = baseRequest(build);
    req.candidateMode = 'build';
    req.moves = movesWith('roster', 'fusions', 'traits');
    const result = runOptimization(req, data, index);
    expectLegalBuild(result.best.build);
    expect(result.best.build.party.map((s) => s.nether.spellIds)).toEqual(originalSpellIds);
    expect(result.best.changes.some((c) => c.startsWith('Nether spells:'))).toBe(false);
    for (const candidate of [result.best, ...result.alternatives]) {
      expect(candidate.build.party.map((s) => s.nether.spellIds)).toEqual(originalSpellIds);
    }

    const base = efreetBuild();
    const sigBase = buildSignature(base);
    expect(buildSignature(jsonClone(base))).toBe(sigBase);
    const asc = jsonClone(base); asc.ascensionAllSpecs = !asc.ascensionAllSpecs;
    expect(buildSignature(asc)).not.toBe(sigBase);
    const netherSpell = jsonClone(base); netherSpell.party[0].nether.spellIds = [data.spells[0].id, null, null];
    expect(buildSignature(netherSpell)).not.toBe(sigBase);
    const netherExtra = jsonClone(base); netherExtra.party[0].nether.extraGemSlots = 2;
    expect(buildSignature(netherExtra)).not.toBe(sigBase);
    const netherRarity = jsonClone(base); netherRarity.party[0].nether.rarity = 42;
    expect(buildSignature(netherRarity)).not.toBe(sigBase);
  }, 30000);

  it('preserves low-tier artifacts, gems, relics and cards exactly when their gear moves are disabled', () => {
    const buildA = lowTierLegalBuild();
    const originalArtifacts = JSON.parse(JSON.stringify(buildA.party.map((s) => s.artifact)));
    const originalGems = JSON.parse(JSON.stringify(buildA.party.map((s) => s.gems)));
    const reqA = baseRequest(buildA);
    reqA.candidateMode = 'build';
    reqA.moves = movesWith('roster', 'traits', 'relics', 'perks', 'cards');
    const resA = runOptimization(reqA, data, index);
    expectLegalBuild(resA.best.build);
    expect(validationErrors(resA.best.build)).toEqual([]);
    expect(resA.best.build.party.map((s) => s.artifact)).toEqual(originalArtifacts);
    expect(resA.best.build.party.map((s) => s.gems)).toEqual(originalGems);

    const buildB = lowTierLegalBuild();
    const originalRelics = JSON.parse(JSON.stringify(buildB.relics));
    const originalCards = JSON.parse(JSON.stringify(buildB.cardTargets));
    const originalGuilds = JSON.parse(JSON.stringify(buildB.guildTargets));
    const reqB = baseRequest(buildB);
    reqB.candidateMode = 'efreet-burning';
    reqB.moves = movesWith('roster', 'fusions', 'traits', 'gems', 'artifacts', 'perks');
    const resB = runOptimization(reqB, data, index);
    expectLegalBuild(resB.best.build);
    expect(validationErrors(resB.best.build)).toEqual([]);
    expect(resB.best.build.relics).toEqual(originalRelics);
    expect(resB.best.build.cardTargets).toEqual(originalCards);
    expect(resB.best.build.guildTargets).toEqual(originalGuilds);
  }, 30000);

  it('clears anointments, guild targets and relics under hard RD limits and repairs perk/anointment legality', () => {
    const eligible = eligibleAnointmentPerk().id;
    const guild = data.reference.guilds[0].id;
    const makeBuild = () => {
      const b = efreetBuild();
      b.anointments = [eligible];
      b.guildTargets = { [guild]: 50 };
      b.relics = [{ id: 'relic_hardrd', relicId: data.relics[0].id, bearer: 0, rank: 1 }];
      return b;
    };
    const reqPreserve = baseRequest(makeBuild());
    reqPreserve.candidateMode = 'build';
    reqPreserve.moves = movesWith('perks', 'cards', 'relics');
    reqPreserve.acquisition = { hardMaxRd: 240, softCost: false };
    const resPreserve = runOptimization(reqPreserve, data, index);
    expectLegalBuild(resPreserve.best.build);
    expect(resPreserve.best.build.anointments).toEqual([]);
    expect(resPreserve.best.build.guildTargets).toEqual({});
    expect(resPreserve.best.build.relics.length).toBeGreaterThan(0);

    const reqOff = baseRequest(makeBuild());
    reqOff.candidateMode = 'build';
    reqOff.moves = movesWith();
    reqOff.acquisition = { hardMaxRd: 30, softCost: false };
    const resOff = runOptimization(reqOff, data, index);
    expectLegalBuild(resOff.best.build);
    expect(validationErrors(resOff.best.build)).toEqual([]);
    expect(resOff.best.build.anointments).toEqual([]);
    expect(resOff.best.build.guildTargets).toEqual({});
    expect(resOff.best.build.relics).toEqual([]);

    const spec = data.specs[0];
    const specPerk = data.perks.find((p) => spec.perkIds.includes(p.id));
    const ineligible = data.perks.find((p) => !p.anointmentEligible && (p.ranks || 0) > 0);
    if (!specPerk || !ineligible) throw new Error('Missing perk fixtures');
    const makeBad = () => {
      const b = efreetBuild();
      b.specializationId = spec.id;
      b.perkRanks = { [specPerk.id]: (specPerk.ranks || 1) + 1 };
      b.anointments = [ineligible.id];
      return b;
    };
    for (const moves of [movesWith(), movesWith('perks'), movesWith('roster', 'fusions', 'perks')]) {
      const req = baseRequest(makeBad());
      req.candidateMode = 'build';
      req.moves = moves;
      const result = runOptimization(req, data, index);
      expectLegalBuild(result.best.build);
      const out = result.best.build;
      expect(out.perkRanks[specPerk.id] ?? 0).toBeLessThanOrEqual(specPerk.ranks || 1);
      expect(out.anointments).not.toContain(ineligible.id);
      const issues = validateBuild(out, data, index);
      expect(issues.filter((i) => i.severity === 'error')).toEqual([]);
      expect(issues.some((i) => i.id.startsWith('perk-rank-'))).toBe(false);
      expect(issues.some((i) => i.id.startsWith('anoint-ineligible-'))).toBe(false);
    }
  }, 30000);

  it('uses diverse multi-start fusion seeds and keeps fused/unfused alternatives when both exist', () => {
    const req = baseRequest(efreetBuild());
    req.candidateMode = 'efreet-burning';
    req.moves = movesWith('fusions');
    const result = runOptimization(req, data, index);
    expectLegalBuild(result.best.build);
    expect(fusedCount(result.best.build)).toBeGreaterThanOrEqual(3);
    const all = [result.best, ...result.alternatives];
    expect(all.some((c) => fusedCount(c.build) > 0)).toBe(true);
    expect(all.some((c) => fusedCount(c.build) === 0)).toBe(true);
  }, 30000);
});

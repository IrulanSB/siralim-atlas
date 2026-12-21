// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { AppData, Build } from '../types';
import { createEmptyBuild, validateBuild } from '../build';
import { buildIndexes } from './dataCore';
import { evaluateBuild } from './evaluate';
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

describe('optimizer fusions, pools and clear scoring', () => {
  it('finds legal fusions in default all-creatures mode without exploding damage', () => {
    const req = baseRequest(efreetBuild());
    req.candidateMode = 'all';
    req.timeBudgetMs = 1500;
    const result = runOptimization(req, data, index);
    expect(result.poolSize).toBe(1329);
    expect(result.shortlistSize).toBe(56);
    expect(result.evaluatedCreatures).toBe(1329);
    expect(result.notes.some((n) => /Candidate pool: All creatures/.test(n))).toBe(true);
    expect(result.notes.some((n) => /Objective: dummy/.test(n))).toBe(true);
    expect(result.fusionPolicy).toBe('prefer');
    expectLegalBuild(result.best.build);
    const fused = result.best.build.party.filter((s) => s.creatureId && s.fusionId);
    expect(fused.length).toBeGreaterThan(0);
    expect(result.best.metrics.fusedCount).toBe(fused.length);
    expect(result.best.metrics.expectedDamage).toBeGreaterThan(result.baseline.expectedDamage);
    expect(result.best.metrics.expectedDamage).toBeLessThan(1e12);
    expect(result.best.metrics.bestDamage).toBeLessThan(1e12);
    expect(Number.isFinite(result.best.metrics.expectedDamage)).toBe(true);
    expect(result.best.metrics.objective).toBe('dummy');
    expect(result.best.metrics.targetHp).toBeGreaterThan(0);
    expect('clearTurns' in result.best.metrics).toBe(true);
  }, 20000);

  it('keeps or replaces existing fusions with non-null partners when fusions move', () => {
    const original = fusedEfreetBuild();
    const req = baseRequest(original);
    req.candidateMode = 'all';
    req.moves = movesWith('roster', 'fusions');
    req.timeBudgetMs = 800;
    const result = runOptimization(req, data, index);
    expectLegalBuild(result.best.build);
    const fused = result.best.build.party.filter((s) => s.creatureId && s.fusionId);
    expect(fused.length).toBeGreaterThan(0);
    // A primary that stayed in its starting slot must not have its fusion silently nulled.
    result.best.build.party.forEach((slot, i) => {
      const orig = original.party[i];
      if (orig?.creatureId && orig.fusionId && slot.creatureId === orig.creatureId) {
        expect(slot.fusionId).not.toBeNull();
      }
    });
  }, 15000);

  it('preserves existing partners when moves.fusions is false even if primaries change', () => {
    const original = fusedEfreetBuild();
    const req = baseRequest(original);
    req.candidateMode = 'build';
    req.moves = movesWith('roster');
    req.timeBudgetMs = 1200;
    const result = runOptimization(req, data, index);
    expectLegalBuild(result.best.build);
    expect(result.best.build.party.map((s) => s.fusionId)).toEqual(original.party.map((s) => s.fusionId));
    // Primaries were still allowed to change within the build pool.
    expect(result.best.build.party.map((s) => s.creatureId).filter(Boolean).length).toBe(6);
  }, 15000);

  it('locks current primaries when moves.roster is false but allows partner selection', () => {
    const original = efreetBuild();
    const req = baseRequest(original);
    req.candidateMode = 'all';
    req.moves = movesWith('fusions');
    req.timeBudgetMs = 1500;
    const result = runOptimization(req, data, index);
    expectLegalBuild(result.best.build);
    expect(result.best.build.party.map((s) => s.creatureId)).toEqual(original.party.map((s) => s.creatureId));
    expect(result.best.build.party.some((s) => s.fusionId)).toBe(true);
  }, 15000);

  it('allows duplicate species as primaries and partners across slots', () => {
    const original = duplicateBuild();
    const req = baseRequest(original);
    req.candidateMode = 'build';
    req.moves = movesWith('fusions');
    req.timeBudgetMs = 1000;
    const result = runOptimization(req, data, index);
    expectLegalBuild(result.best.build);
    const primaryId = creature('Wildfire Efreet').id;
    const partnerId = creature('Unguided Psychic').id;
    expect(result.best.build.party.every((s) => s.creatureId === primaryId)).toBe(true);
    expect(result.best.build.party.every((s) => s.fusionId === partnerId)).toBe(true);
  }, 15000);

  it('applies required and banned constraints to fusion partners and force-includes required creatures', () => {
    // Required creature outside the theme pool must be force-added and placed as a partner when primaries are locked.
    const reqA = baseRequest(efreetBuild());
    reqA.candidateMode = 'theme:burning';
    reqA.moves = movesWith('fusions');
    reqA.requiredCreatureNames = ['Unguided Psychic'];
    reqA.timeBudgetMs = 1800;
    const resultA = runOptimization(reqA, data, index);
    expectLegalBuild(resultA.best.build);
    expect(resultA.poolSize).toBe(28); // 27 burning creatures + required Unguided Psychic
    expect(resultA.notes.some((n) => /Burning theme/.test(n))).toBe(true);
    const psyId = creature('Unguided Psychic').id;
    expect(resultA.best.build.party.some((s) => s.fusionId === psyId || s.creatureId === psyId)).toBe(true);
    expect(resultA.best.build.party.some((s) => s.fusionId === psyId)).toBe(true);

    // Banned creature must be removed even if it started as a fusion partner.
    const reqB = baseRequest(fusedEfreetBuild());
    reqB.candidateMode = 'build';
    reqB.moves = movesWith('fusions');
    reqB.bannedCreatureNames = ['Unguided Psychic'];
    reqB.timeBudgetMs = 1000;
    const resultB = runOptimization(reqB, data, index);
    expectLegalBuild(resultB.best.build);
    expect(resultB.best.build.party.some((s) => s.creatureId === psyId || s.fusionId === psyId)).toBe(false);
  }, 15000);

  it('honours customPoolIds and reports pool/shortlist metadata', () => {
    const customNames = ['Wildfire Efreet', 'Volcanic Efreet', 'Unguided Psychic'];
    const customIds = customNames.map((name) => creature(name).id);
    const req = baseRequest(efreetBuild());
    req.candidateMode = 'custom';
    req.customPoolIds = customIds;
    req.timeBudgetMs = 1200;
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
  }, 15000);

  it('describes fusion removal cleanly without an empty Fusions line', () => {
    const b = createEmptyBuild(data.meta.snapshot, 'Banned partner duplicates');
    const primary = creature('Wildfire Efreet').id;
    const bannedPartner = creature('Ashbone Efreet').id;
    b.party = b.party.map((slot) => ({ ...slot, creatureId: primary, fusionId: bannedPartner }));
    const req = baseRequest(b);
    req.candidateMode = 'build';
    req.moves = movesWith('fusions');
    req.bannedCreatureNames = ['Ashbone Efreet'];
    req.timeBudgetMs = 1000;
    const result = runOptimization(req, data, index);
    expectLegalBuild(result.best.build);
    expect(result.best.build.party.every((s) => s.fusionId === null)).toBe(true);
    expect(result.best.build.party.some((s) => s.fusionId === bannedPartner || s.creatureId === bannedPartner)).toBe(false);
    expect(result.best.changes).toContain('Fusions: removed (all creatures unfused)');
    expect(result.best.changes.some((c) => c.replace(/\s+/g, ' ').trim() === 'Fusions:')).toBe(false);
  }, 15000);

  it('uses clear-focused metrics for non-dummy scenarios and matches direct evaluation', () => {
    const req = baseRequest(efreetBuild());
    req.candidateMode = 'efreet-burning';
    req.sim = { ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 5, scenario: 'realm', gearMode: 'max' };
    req.moves = movesWith('roster', 'fusions', 'traits', 'gems', 'artifacts');
    req.timeBudgetMs = 1600;
    const result = runOptimization(req, data, index);
    expectLegalBuild(result.best.build);
    expect(result.best.build.party.some((s) => s.creatureId && s.fusionId)).toBe(true);

    expect(result.best.metrics.objective).toBe('clear');
    expect(result.best.metrics.targetHp).toBeGreaterThan(0);
    expect(result.best.metrics.clearTurns).toBe(result.best.metrics.ttkTurns);
    expect(result.best.metrics.expectedDamage).toBeLessThanOrEqual(result.best.metrics.targetHp ?? 0);
    expect(result.baseline.objective).toBe('clear');
    expect(result.baseline.targetHp).toBeGreaterThan(0);
    expect(result.notes.some((n) => /Objective: clear/.test(n))).toBe(true);
    expect(result.best.label).toMatch(/clear/i);
    expect(result.best.summary).toMatch(/clear/i);

    // The reported winner metrics must match a direct simulator evaluation with the same seed and options.
    const direct = evaluateBuild(result.best.build, data, index, req.sim, 'optimizer');
    const targetHp = Math.max(1, direct.expected.targetHp || direct.expected.encounterHp || 1);
    const clearTurns = direct.expected.clearTurns ?? direct.expected.ttkTurns ?? null;
    expect(result.best.metrics.targetHp).toBe(targetHp);
    expect(result.best.metrics.expectedDamage).toBe(Math.min(direct.expected.totalDamage, targetHp));
    expect(result.best.metrics.clearTurns).toBe(clearTurns);
    expect(result.best.metrics.ttkTurns).toBe(clearTurns);
    expect(result.best.metrics.survivabilityPct).toBe(direct.expected.teamHpRemainingPct);

    // Legacy boss preset also resolves to the clear objective.
    const bossReq = baseRequest(efreetBuild());
    bossReq.candidateMode = 'build';
    bossReq.sim = { ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 5, scenario: 'boss', gearMode: 'benchmark' };
    bossReq.moves = movesWith();
    bossReq.timeBudgetMs = 800;
    const bossResult = runOptimization(bossReq, data, index);
    expect(bossResult.best.metrics.objective).toBe('clear');
    expect(bossResult.best.metrics.targetHp).toBeGreaterThan(0);
    expect(bossResult.best.metrics.clearTurns).toBe(bossResult.best.metrics.ttkTurns);
    expect(bossResult.baseline.objective).toBe('clear');
    expect(bossResult.best.metrics.expectedDamage).toBeLessThanOrEqual(bossResult.best.metrics.targetHp ?? 0);
  }, 20000);

  it('discovers high-impact alwaysStrong partners such as Unguided Psychic in all-creatures mode', () => {
    const req = baseRequest(efreetBuild());
    req.candidateMode = 'all';
    req.moves = movesWith('fusions');
    req.timeBudgetMs = 2200;
    const result = runOptimization(req, data, index);
    expectLegalBuild(result.best.build);
    expect(result.poolSize).toBe(1329);
    expect(result.notes.some((n) => /48 partner shortlist/.test(n))).toBe(true);
    const psyId = creature('Unguided Psychic').id;
    expect(result.best.build.party.some((s) => s.fusionId === psyId)).toBe(true);
  }, 20000);

  it('protects weak required traits from local trait swaps and keeps every returned candidate valid', () => {
    const req = baseRequest(efreetBuild());
    req.candidateMode = 'build';
    req.moves = movesWith('traits', 'artifacts');
    req.requiredTraitNames = ['Negative Noise'];
    req.timeBudgetMs = 1500;
    const result = runOptimization(req, data, index);
    expectLegalBuild(result.best.build);
    const requiredId = traitId('Negative Noise');
    for (const candidate of [result.best, ...result.alternatives]) {
      expectLegalBuild(candidate.build);
      expect(buildTraitIds(candidate.build).has(requiredId)).toBe(true);
    }
    expect(result.notes.some((n) => /No candidate satisfies all required\/banned constraints/.test(n))).toBe(false);
  }, 15000);

  it('filters candidates that introduce banned innate or fused traits in roster and fusion search', () => {
    const bloodlineId = traitId('Bloodline');
    const psychicId = creature('Unguided Psychic').id;

    // All-creatures fusion search would otherwise pick Unguided Psychic for Bloodline (alwaysStrong).
    const reqA = baseRequest(efreetBuild());
    reqA.candidateMode = 'all';
    reqA.moves = movesWith('fusions');
    reqA.bannedTraitNames = ['Bloodline'];
    reqA.timeBudgetMs = 1400;
    const resultA = runOptimization(reqA, data, index);
    expectLegalBuild(resultA.best.build);
    for (const candidate of [resultA.best, ...resultA.alternatives]) {
      expect(buildTraitIds(candidate.build).has(bloodlineId)).toBe(false);
      expect(candidate.build.party.some((s) => s.creatureId === psychicId || s.fusionId === psychicId)).toBe(false);
    }

    // Starting build has Wildfire Efreet (innate Ashes to Ashes); banning that trait must replace it everywhere.
    const ashesId = traitId('Ashes to Ashes');
    const wildfireId = creature('Wildfire Efreet').id;
    const reqB = baseRequest(efreetBuild());
    reqB.candidateMode = 'efreet-burning';
    reqB.moves = movesWith('roster', 'fusions');
    reqB.bannedTraitNames = ['Ashes to Ashes'];
    reqB.timeBudgetMs = 1400;
    const resultB = runOptimization(reqB, data, index);
    expectLegalBuild(resultB.best.build);
    for (const candidate of [resultB.best, ...resultB.alternatives]) {
      expect(buildTraitIds(candidate.build).has(ashesId)).toBe(false);
      expect(candidate.build.party.some((s) => s.creatureId === wildfireId || s.fusionId === wildfireId)).toBe(false);
    }
  }, 20000);

  it('detects gem property-only changes and reports no-op accurately', () => {
    const runGemsWithSearchSkipped = (build: Build) => {
      const req = baseRequest(build);
      req.candidateMode = 'build';
      req.moves = movesWith('gems');
      req.timeBudgetMs = 500;
      let clock = 0;
      const spy = vi.spyOn(Date, 'now').mockImplementation(() => {
        const v = clock;
        clock += 1000;
        return v;
      });
      try {
        return runOptimization(req, data, index);
      } finally {
        spy.mockRestore();
      }
    };
    const runGems = runGemsWithSearchSkipped;

    const first = runGems(efreetBuild());
    expectLegalBuild(first.best.build);
    expect(first.best.build.party.some((s) => s.gems.some((g) => g.propertyIds.some(Boolean)))).toBe(true);

    // Keep the exact same spells and tiers but strip all gem properties (a property-only difference).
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

    // Re-running on the already optimized gem build must be a no-op (no false property change).
    const third = runGems(jsonClone(second.best.build));
    expect(third.best.changes.some((c) => c.startsWith('Spell Gems:'))).toBe(false);
    expect(third.best.changes.some((c) => /No changes/.test(c))).toBe(true);
  }, 20000);

  it('preserves nether spellIds through trait and primary optimization', () => {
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
    req.timeBudgetMs = 1600;
    const result = runOptimization(req, data, index);
    expectLegalBuild(result.best.build);
    expect(result.best.build.party.map((s) => s.nether.spellIds)).toEqual(originalSpellIds);
    expect(result.best.changes.some((c) => c.startsWith('Nether spells:'))).toBe(false);
    for (const candidate of [result.best, ...result.alternatives]) {
      expect(candidate.build.party.map((s) => s.nether.spellIds)).toEqual(originalSpellIds);
    }
  }, 15000);

  it('includes nether fields and ascensionAllSpecs in the evaluation cache signature', () => {
    const base = efreetBuild();
    const sigBase = buildSignature(base);
    expect(buildSignature(jsonClone(base))).toBe(sigBase);

    const asc = jsonClone(base);
    asc.ascensionAllSpecs = !asc.ascensionAllSpecs;
    expect(buildSignature(asc)).not.toBe(sigBase);

    const netherSpell = jsonClone(base);
    netherSpell.party[0].nether.spellIds = [data.spells[0].id, null, null];
    expect(buildSignature(netherSpell)).not.toBe(sigBase);

    const netherExtra = jsonClone(base);
    netherExtra.party[0].nether.extraGemSlots = 2;
    expect(buildSignature(netherExtra)).not.toBe(sigBase);

    const netherRarity = jsonClone(base);
    netherRarity.party[0].nether.rarity = 42;
    expect(buildSignature(netherRarity)).not.toBe(sigBase);
  });

  it('stops inner local search loops when the time budget expires', () => {
    const cases: { moves: Record<OptimizerMove, boolean>; label: string }[] = [
      { moves: movesWith('traits'), label: 'traits' },
      { moves: movesWith('gems'), label: 'gems' },
      { moves: movesWith('artifacts'), label: 'artifacts' },
      { moves: movesWith('perks'), label: 'anointments' },
    ];
    for (const { moves, label } of cases) {
      const build = efreetBuild();
      // Ensure trait placement has artifact/nether slots available even when the artifacts move is off.
      build.party = build.party.map((slot) => ({
        ...slot,
        artifact: { ...slot.artifact, tier: 50, extraUpgrade: true },
      }));
      const req = baseRequest(build);
      req.candidateMode = 'build';
      req.moves = moves;
      req.timeBudgetMs = 500;
      let clock = 0;
      const spy = vi.spyOn(Date, 'now').mockImplementation(() => {
        const v = clock;
        clock += 100;
        return v;
      });
      try {
        const result = runOptimization(req, data, index);
        // Baseline + initial working + only a few inner candidates can run before the fake 500ms deadline.
        expect(result.judged, label).toBeLessThanOrEqual(12);
        expect(result.notes.some((n) => /Time budget/.test(n)), label).toBe(true);
      } finally {
        spy.mockRestore();
      }
    }
  }, 20000);
});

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

function ineligibleAnointmentPerk() {
  const perk = data.perks.find((p) => !p.anointmentEligible && (p.ranks || 0) > 0);
  if (!perk) throw new Error('Missing ineligible anointment perk fixture');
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
  return build;
}

const LUCK_OPTS = {
  ...DEFAULT_SIM_OPTIONS,
  level: 100,
  horizon: 5,
  scenario: 'library' as const,
  scenarioId: 'realm:family:luckmantria',
  gearMode: 'max' as const,
};

describe('optimizer fusion policy, clear scoring and structural preservation overhaul', () => {
  it('returns fused winner with default prefer policy on clear Luckmantria + Burning theme + all moves', () => {
    const req = baseRequest(efreetBuild());
    req.candidateMode = 'theme:burning';
    req.sim = { ...LUCK_OPTS };
    req.moves = { ...ALL_MOVES };
    req.timeBudgetMs = 500;
    // fusionPolicy intentionally omitted: default must be prefer.
    const result = runOptimization(req, data, index);
    expectLegalBuild(result.best.build);
    expect(result.fusionPolicy).toBe('prefer');
    expect(result.notes.some((n) => /Fusion policy:/.test(n))).toBe(true);
    expect(result.best.metrics.objective).toBe('clear');
    expect(result.best.metrics.clearTurns).toBe(1);
    expect(fusedCount(result.best.build)).toBeGreaterThanOrEqual(4);
    expect(result.best.build.party).toHaveLength(6);
    expect(result.best.build.party.every((s) => !!s.creatureId)).toBe(true);
    expect(result.best.metrics.rawDamage).toBeGreaterThan(result.best.metrics.targetHp ?? 0);
    // Archive keeps both fused and unfused alternatives meaningful while prefer favors fused near-ties.
    expect(result.alternatives.length).toBeGreaterThan(0);
    expect(result.best.score).toBeGreaterThan(result.best.metrics.objectiveScore ?? 0);
  }, 15000);

  it('clears the matrix flows with default prefer fusions (empty, Efreet, Evoker fused-start, Gate/Master/legacy)', () => {
    // Empty build: auto-fill must still produce a legal, fused, optimized team. (Efreet unfused default prefer is covered by the all-creatures test above.)
    const emptyReq = baseRequest(createEmptyBuild(data.meta.snapshot, 'Empty'));
    emptyReq.candidateMode = 'theme:burning';
    emptyReq.sim = { ...LUCK_OPTS };
    emptyReq.moves = { ...ALL_MOVES };
    emptyReq.timeBudgetMs = 500;
    const emptyResult = runOptimization(emptyReq, data, index);
    expectLegalBuild(emptyResult.best.build);
    expect(fusedCount(emptyResult.best.build)).toBeGreaterThanOrEqual(4);
    expect(emptyResult.best.build.party.every((s) => s.artifact.typeId && s.gems.every((g) => g.spellId))).toBe(true);
    expect(emptyResult.best.build.party.some((s) => s.artifactTraitId)).toBe(true);
    expect(emptyResult.best.build.relics.length).toBeGreaterThan(0);

    // Fused-start Evoker team keeps/finds fusions and improves without exploding.
    const evoker = createEmptyBuild(data.meta.snapshot, 'Evoker fused start');
    const evokerPrimary = creature('Djinn Evoker').id;
    const evokerPartners = ['Wildfire Efreet', 'Unguided Psychic', 'Ashbone Efreet', 'Dreadful Efreet', 'Frostfire Efreet', 'Volcanic Efreet'];
    evoker.party = evoker.party.map((slot, i) => ({ ...slot, creatureId: evokerPrimary, fusionId: creature(evokerPartners[i]).id }));
    const evokerReq = baseRequest(evoker);
    evokerReq.candidateMode = 'all';
    evokerReq.moves = { ...ALL_MOVES };
    evokerReq.timeBudgetMs = 500;
    const evokerResult = runOptimization(evokerReq, data, index);
    expectLegalBuild(evokerResult.best.build);
    expect(fusedCount(evokerResult.best.build)).toBeGreaterThanOrEqual(4);
    expect(evokerResult.best.metrics.expectedDamage).toBeGreaterThan(evokerResult.baseline.expectedDamage);

    // Gate / Master clear flows stay fused when feasible (legacy realm/boss clear flows are covered above).
    const flowCases: { label: string; sim: typeof DEFAULT_SIM_OPTIONS }[] = [
      { label: 'gate', sim: { ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 5, scenario: 'library', scenarioId: 'gate:reclusa:d2', gearMode: 'max' } },
      { label: 'master', sim: { ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 5, scenario: 'library', scenarioId: 'master:luckmantria', gearMode: 'max' } },
    ];
    for (const flow of flowCases) {
      const req = baseRequest(efreetBuild());
      req.candidateMode = 'efreet-burning';
      req.sim = flow.sim;
      req.moves = movesWith('roster', 'fusions', 'traits', 'gems', 'artifacts');
      req.timeBudgetMs = 400;
      const result = runOptimization(req, data, index);
      expectLegalBuild(result.best.build);
      expect(result.best.metrics.objective, flow.label).toBe('clear');
      expect(result.baseline.objective, flow.label).toBe('clear');
      expect(fusedCount(result.best.build), flow.label).toBeGreaterThanOrEqual(4);
    }
  }, 20000);

  it('enforces require-all, preserve-existing and pure-score any policies with fallback warnings', () => {
    // require-all: all filled slots gain legal partners when feasible.
    const reqAll = baseRequest(efreetBuild());
    reqAll.candidateMode = 'efreet-burning';
    reqAll.moves = movesWith('fusions');
    reqAll.fusionPolicy = 'require-all';
    reqAll.timeBudgetMs = 450;
    const resAll = runOptimization(reqAll, data, index);
    expectLegalBuild(resAll.best.build);
    expect(fusedCount(resAll.best.build)).toBe(6);
    expect(resAll.best.build.party.filter((s) => s.creatureId).every((s) => !!s.fusionId)).toBe(true);
    expect(resAll.notes.some((n) => /Fusion policy:/.test(n))).toBe(true);

    // require-all infeasible (single-species pool cannot self-fuse): best-effort unfused + warning note.
    const singleId = creature('Wildfire Efreet').id;
    const single = createEmptyBuild(data.meta.snapshot, 'Single species');
    single.party = single.party.map((slot) => ({ ...slot, creatureId: singleId }));
    const singleReq = baseRequest(single);
    singleReq.candidateMode = 'custom';
    singleReq.customPoolIds = [singleId];
    singleReq.moves = movesWith('fusions');
    singleReq.fusionPolicy = 'require-all';
    singleReq.timeBudgetMs = 300;
    const resSingle = runOptimization(singleReq, data, index);
    expectLegalBuild(resSingle.best.build);
    expect(fusedCount(resSingle.best.build)).toBe(0);
    expect(resSingle.notes.some((n) => /require-all could not be satisfied/i.test(n))).toBe(true);

    // any: pure score objective (no policy bonus), and can return unfused when only legal choice is unfused.
    const singleAny = { ...singleReq, fusionPolicy: 'any' as const };
    const resAnySingle = runOptimization(singleAny, data, index);
    expectLegalBuild(resAnySingle.best.build);
    expect(fusedCount(resAnySingle.best.build)).toBe(0);
    expect(resAnySingle.best.score).toBeCloseTo(resAnySingle.best.metrics.objectiveScore ?? 0, 6);

    const reqAny = baseRequest(efreetBuild());
    reqAny.candidateMode = 'efreet-burning';
    reqAny.moves = { ...ALL_MOVES };
    reqAny.fusionPolicy = 'any';
    reqAny.timeBudgetMs = 450;
    const resAny = runOptimization(reqAny, data, index);
    expect(resAny.best.score).toBeCloseTo(resAny.best.metrics.objectiveScore ?? 0, 6);

    // preserve-existing: existing pairs kept (even against a restricted pool), unfused slots may gain partners.
    const mixed = fusedEfreetBuild();
    mixed.party = mixed.party.map((slot, i) => ({ ...slot, fusionId: i >= 3 ? null : slot.fusionId }));
    const originalPairs = pairSet(mixed);
    const reqPreserve = baseRequest(mixed);
    reqPreserve.candidateMode = 'build';
    reqPreserve.moves = movesWith('roster', 'fusions');
    reqPreserve.fusionPolicy = 'preserve-existing';
    reqPreserve.timeBudgetMs = 400;
    const resPreserve = runOptimization(reqPreserve, data, index);
    expectLegalBuild(resPreserve.best.build);
    const preserved = pairSet(resPreserve.best.build);
    for (const pair of originalPairs) expect(preserved.has(pair)).toBe(true);
    expect(fusedCount(resPreserve.best.build)).toBeGreaterThanOrEqual(originalPairs.size);
    expect(resPreserve.best.build.party.every((s) => s.fusionId)).toBe(true);

    // Restricted pool: existing off-pool partners stay eligible and are not cleaned just for being outside the pool.
    for (const policy of ['prefer', 'any'] as const) {
      const restricted = fusedEfreetBuild();
      const req = baseRequest(restricted);
      req.candidateMode = 'custom';
      req.customPoolIds = ['Wildfire Efreet', 'Volcanic Efreet', 'Frostfire Efreet', 'Ashbone Efreet', 'Dreadful Efreet', 'Obsidian Efreet'].map((n) => creature(n).id);
      req.moves = movesWith('fusions');
      req.fusionPolicy = policy;
      req.timeBudgetMs = 400;
      const result = runOptimization(req, data, index);
      expectLegalBuild(result.best.build);
      expect(result.poolSize).toBe(6);
      const psyId = creature('Unguided Psychic').id;
      expect(result.best.build.party.some((s) => s.fusionId === psyId)).toBe(true);
    }
  }, 20000);

  it('scores uncapped overkill continuously so fused 1-turn clears beat unfused 1-turn clears under pure score', () => {
    const req = baseRequest(efreetBuild());
    req.candidateMode = 'theme:burning';
    req.sim = { ...LUCK_OPTS };
    req.moves = { ...ALL_MOVES };
    req.fusionPolicy = 'any';
    req.timeBudgetMs = 500;
    const result = runOptimization(req, data, index);
    expectLegalBuild(result.best.build);
    const best = result.best;
    expect(best.metrics.objective).toBe('clear');
    expect(best.metrics.clearTurns).toBe(1);
    // Reported damage stays capped to enemy HP while scoring uses raw/overkill beyond it.
    expect(best.metrics.expectedDamage).toBe(best.metrics.targetHp ?? 0);
    expect(best.metrics.rawDamage ?? 0).toBeGreaterThan(best.metrics.targetHp ?? 0);
    expect(best.metrics.overkillDamage ?? 0).toBeGreaterThan(0);
    const unfused = result.alternatives.find((c) => fusedCount(c.build) === 0 && c.metrics.clearTurns === 1);
    expect(unfused).toBeTruthy();
    expect(best.metrics.objectiveScore ?? 0).toBeGreaterThan(unfused!.metrics.objectiveScore ?? 0);
    expect(best.metrics.rawDamage ?? 0).toBeGreaterThan(unfused!.metrics.rawDamage ?? 0);
    expect(fusedCount(best.build)).toBeGreaterThan(0);
  }, 15000);

  it('uses absolute speed scoring so clear scores are stable when the starting baseline changes', () => {
    const targetId = creature('Volcanic Efreet').id;
    const speedGoals = { damage: 0, ttk: 0, survivability: 0, consistency: 0, speed: 2, acquisition: 0 };
    const runFromBaseline = (baseName: string) => {
      const b = createEmptyBuild(data.meta.snapshot, `Baseline ${baseName}`);
      b.party = b.party.map((slot) => ({ ...slot, creatureId: creature(baseName).id }));
      const req = baseRequest(b);
      req.candidateMode = 'custom';
      req.customPoolIds = [targetId];
      req.moves = movesWith('roster');
      req.goals = speedGoals;
      req.sim = { ...LUCK_OPTS, gearMode: 'benchmark' };
      req.timeBudgetMs = 350;
      return runOptimization(req, data, index);
    };
    const slowBaseline = runFromBaseline('Unguided Psychic');
    const fastBaseline = runFromBaseline('Ashbone Efreet');
    expectLegalBuild(slowBaseline.best.build);
    expectLegalBuild(fastBaseline.best.build);
    expect(slowBaseline.best.build.party.every((s) => s.creatureId === targetId)).toBe(true);
    expect(fastBaseline.best.build.party.every((s) => s.creatureId === targetId)).toBe(true);
    // Baselines have different speed, but the converged candidate scores identically (no baseline ratio).
    expect(slowBaseline.baseline.speedScore).not.toBe(fastBaseline.baseline.speedScore);
    expect(slowBaseline.best.metrics.speedScore).toBe(fastBaseline.best.metrics.speedScore);
    expect(slowBaseline.best.score).toBeCloseTo(fastBaseline.best.score, 6);
  }, 15000);

  it('upgrades legal low-tier gear to max targets on initial auto-fill while fusion search still works', () => {
    const req = baseRequest(lowTierLegalBuild());
    req.candidateMode = 'efreet-burning';
    req.moves = { ...ALL_MOVES };
    req.fusionPolicy = 'prefer';
    req.timeBudgetMs = 600;
    const result = runOptimization(req, data, index);
    expectLegalBuild(result.best.build);
    const out = result.best.build;
    expect(validationErrors(out)).toEqual([]);
    expect(fusedCount(out)).toBeGreaterThanOrEqual(1);
    expect(result.judged).toBeGreaterThan(5);
    for (const slot of out.party) {
      if (!slot.creatureId) continue;
      expect(slot.artifact.tier).toBe(50);
      expect(slot.artifact.extraUpgrade).toBe(true);
      expect(slot.artifact.statSlots.every(Boolean)).toBe(true);
      expect(slot.artifact.trickSlots.every(Boolean)).toBe(true);
      expect(slot.artifact.spellSlotId).toBeTruthy();
      expect(slot.gems.length).toBeGreaterThanOrEqual(3);
      for (const gem of slot.gems) {
        expect(gem.tier).toBe(15);
        expect(gem.propertyIds.filter(Boolean).length).toBe(3);
        expect(gem.spellId).toBeTruthy();
      }
    }
    expect(out.relics).toHaveLength(6);
    expect(out.relics.every((r) => r.rank === 100)).toBe(true);
    expect(Object.keys(out.cardTargets).length).toBeGreaterThan(0);
    expect(Object.values(out.cardTargets).every((tier) => tier === 3)).toBe(true);
    expect(Object.keys(out.guildTargets).length).toBeGreaterThan(0);
    expect(Object.values(out.guildTargets).every((rank) => rank === 50)).toBe(true);
  }, 15000);

  it('preserves low-tier artifacts, gems, relics and cards exactly when their gear moves are disabled', () => {
    // Artifacts and gems disabled: T1 artifact/gem data survives roster/structural search exactly.
    const buildA = lowTierLegalBuild();
    const originalArtifacts = JSON.parse(JSON.stringify(buildA.party.map((s) => s.artifact)));
    const originalGems = JSON.parse(JSON.stringify(buildA.party.map((s) => s.gems)));
    const reqA = baseRequest(buildA);
    reqA.candidateMode = 'build';
    reqA.moves = movesWith('roster', 'traits', 'relics', 'perks', 'cards');
    reqA.timeBudgetMs = 400;
    const resA = runOptimization(reqA, data, index);
    expectLegalBuild(resA.best.build);
    expect(validationErrors(resA.best.build)).toEqual([]);
    expect(resA.best.build.party.map((s) => s.artifact)).toEqual(originalArtifacts);
    expect(resA.best.build.party.map((s) => s.gems)).toEqual(originalGems);

    // Relics and cards disabled: rank-1 relic and tier-1 card/guild targets survive exactly.
    const buildB = lowTierLegalBuild();
    const originalRelics = JSON.parse(JSON.stringify(buildB.relics));
    const originalCards = JSON.parse(JSON.stringify(buildB.cardTargets));
    const originalGuilds = JSON.parse(JSON.stringify(buildB.guildTargets));
    const reqB = baseRequest(buildB);
    reqB.candidateMode = 'efreet-burning';
    reqB.moves = movesWith('roster', 'fusions', 'traits', 'gems', 'artifacts', 'perks');
    reqB.timeBudgetMs = 400;
    const resB = runOptimization(reqB, data, index);
    expectLegalBuild(resB.best.build);
    expect(validationErrors(resB.best.build)).toEqual([]);
    expect(resB.best.build.relics).toEqual(originalRelics);
    expect(resB.best.build.cardTargets).toEqual(originalCards);
    expect(resB.best.build.guildTargets).toEqual(originalGuilds);
  }, 15000);

  it('fills unique eligible anointments when the incumbent has fewer than the slot count', () => {
    const build = efreetBuild();
    const perk = eligibleAnointmentPerk();
    build.anointments = [perk.id];
    const req = baseRequest(build);
    req.candidateMode = 'build';
    req.moves = movesWith('perks');
    req.timeBudgetMs = 800;
    const result = runOptimization(req, data, index);
    expectLegalBuild(result.best.build);
    const out = result.best.build;
    expect(validationErrors(out)).toEqual([]);
    expect(validateBuild(out, data, index).some((i) => i.id.startsWith('anoint-dup'))).toBe(false);
    expect(new Set(out.anointments).size).toBe(out.anointments.length);
    expect(out.anointments.length).toBeGreaterThan(1);
    expect(out.anointments.length).toBeLessThanOrEqual(5);
    expect(out.anointments.every((pid) => data.perks.find((p) => p.id === pid)?.anointmentEligible)).toBe(true);
  }, 15000);

  it('clears anointments, guild targets and relics under hard RD limits in preserve and disabled-move paths', () => {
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
    reqPreserve.timeBudgetMs = 400;
    const resPreserve = runOptimization(reqPreserve, data, index);
    expectLegalBuild(resPreserve.best.build);
    expect(resPreserve.best.build.anointments).toEqual([]);
    expect(resPreserve.best.build.guildTargets).toEqual({});
    expect(resPreserve.best.build.relics.length).toBeGreaterThan(0);

    const reqOff = baseRequest(makeBuild());
    reqOff.candidateMode = 'build';
    reqOff.moves = movesWith();
    reqOff.acquisition = { hardMaxRd: 30, softCost: false };
    reqOff.timeBudgetMs = 350;
    const resOff = runOptimization(reqOff, data, index);
    expectLegalBuild(resOff.best.build);
    expect(validationErrors(resOff.best.build)).toEqual([]);
    expect(resOff.best.build.anointments).toEqual([]);
    expect(resOff.best.build.guildTargets).toEqual({});
    expect(resOff.best.build.relics).toEqual([]);
  }, 15000);

  it('repairs out-of-range perk ranks and ineligible anointments even when the perks move is disabled', () => {
    const spec = data.specs[0];
    const specPerk = data.perks.find((p) => spec.perkIds.includes(p.id));
    if (!specPerk) throw new Error('Missing specialization perk fixture');
    const ineligible = ineligibleAnointmentPerk();
    const makeBuild = () => {
      const b = efreetBuild();
      b.specializationId = spec.id;
      b.perkRanks = { [specPerk.id]: (specPerk.ranks || 1) + 1 };
      b.anointments = [ineligible.id];
      return b;
    };
    for (const moves of [movesWith(), movesWith('perks'), movesWith('roster', 'fusions', 'perks')]) {
      const req = baseRequest(makeBuild());
      req.candidateMode = 'build';
      req.moves = moves;
      req.timeBudgetMs = 400;
      const result = runOptimization(req, data, index);
      expectLegalBuild(result.best.build);
      const out = result.best.build;
      const rank = out.perkRanks[specPerk.id] ?? 0;
      expect(rank).toBeLessThanOrEqual(specPerk.ranks || 1);
      expect(out.anointments).not.toContain(ineligible.id);
      const issues = validateBuild(out, data, index);
      expect(issues.filter((i) => i.severity === 'error')).toEqual([]);
      expect(issues.some((i) => i.id.startsWith('perk-rank-'))).toBe(false);
      expect(issues.some((i) => i.id.startsWith('anoint-ineligible-'))).toBe(false);
    }
  }, 15000);

  it('uses diverse multi-start fusion seeds and keeps fused/unfused archive alternatives', () => {
    const req = baseRequest(efreetBuild());
    req.candidateMode = 'efreet-burning';
    req.moves = movesWith('fusions');
    req.timeBudgetMs = 450;
    const result = runOptimization(req, data, index);
    expectLegalBuild(result.best.build);
    expect(fusedCount(result.best.build)).toBeGreaterThanOrEqual(4);
    const partnersUsed = new Set(result.best.build.party.map((s) => s.fusionId).filter(Boolean));
    expect(partnersUsed.size).toBeGreaterThanOrEqual(2);
    expect(result.best.metrics.expectedDamage).toBeGreaterThan(result.baseline.expectedDamage);
    const all = [result.best, ...result.alternatives];
    expect(all.some((c) => fusedCount(c.build) > 0)).toBe(true);
    expect(all.some((c) => fusedCount(c.build) === 0)).toBe(true);
  }, 15000);

  it('skips roster candidates equal to a locked fusion partner when fusions are disabled', () => {
    const build = fusedEfreetBuild();
    // Include the locked partners in the roster pool; replacing a primary with its own partner would self-fuse.
    const req = baseRequest(build);
    req.candidateMode = 'build';
    req.moves = movesWith('roster');
    req.fusionPolicy = 'prefer';
    req.timeBudgetMs = 400;
    const result = runOptimization(req, data, index);
    expectLegalBuild(result.best.build);
    const originalPartners = build.party.map((s) => s.fusionId);
    expect(result.best.build.party.map((s) => s.fusionId)).toEqual(originalPartners);
    expect(result.best.build.party.every((s) => s.fusionId !== null)).toBe(true);
    for (const slot of result.best.build.party) expect(slot.creatureId).not.toBe(slot.fusionId);
  }, 15000);
});

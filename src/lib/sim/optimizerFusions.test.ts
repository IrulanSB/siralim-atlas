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
  reference: readShard('reference'), rules: readShard('rules'), communityBuilds: readShard('communityBuilds'),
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
    req.timeBudgetMs = 3000;
    const result = runOptimization(req, data, index);
    expect(result.poolSize).toBe(1329);
    expect(result.shortlistSize).toBe(56);
    expect(result.evaluatedCreatures).toBe(1329);
    expect(result.notes.some((n) => /Candidate pool: All creatures/.test(n))).toBe(true);
    expect(result.notes.some((n) => /Objective: dummy/.test(n))).toBe(true);
    expectLegalBuild(result.best.build);
    const fused = result.best.build.party.filter((s) => s.creatureId && s.fusionId);
    expect(fused.length).toBeGreaterThan(0);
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

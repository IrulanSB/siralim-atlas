// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData, Build } from '../types';
import { createEmptyBuild, makeEmptyGem, validateBuild } from '../build';
import { creatureGemCapacity, gemClassPermission } from '../gems';
import { buildIndexes } from './dataCore';
import { runOptimization } from './optimizer';
import { DEFAULT_GOALS, DEFAULT_SIM_OPTIONS, type OptimizerMove, type OptimizerRequest } from './types';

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

function creature(name: string): string {
  const c = data.creatures.find((x) => x.name === name);
  if (!c) throw new Error(`Missing creature ${name}`);
  return c.id;
}

const NO_MOVES: Record<OptimizerMove, boolean> = {
  roster: false, fusions: false, order: false, traits: false, gems: false, artifacts: false, relics: false, perks: false, cards: false,
};

const ANIMATUS = creature('Animatus');
const AEGIS = creature('Aegis Angel');
const GRAY_MATTER = 'perk:animator:gray-matter';

function animatorBuild(withGrayMatter: number): Build {
  const b = createEmptyBuild(data.meta.snapshot, 'Animator gem capacity');
  b.specializationId = 'spec:animator';
  b.party = b.party.map((slot, i) => ({
    ...slot,
    creatureId: i === 0 ? ANIMATUS : (i === 1 ? AEGIS : creature(['Smoke Devil', 'Diamond Paragon', 'Asura Blooddrinker', 'Unguided Psychic'][i - 2]!)),
    gems: i === 0
      ? Array.from({ length: 5 }, () => makeEmptyGem())
      : slot.gems,
  }));
  if (withGrayMatter > 0) b.perkRanks[GRAY_MATTER] = withGrayMatter;
  return b;
}

function request(build: Build, moves: Partial<Record<OptimizerMove, boolean>>): OptimizerRequest {
  return {
    buildId: build.id,
    build,
    sim: { ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 5, scenario: 'dummy', gearMode: 'max' },
    goals: { ...DEFAULT_GOALS },
    acquisition: { hardMaxRd: null, softCost: false },
    moves: { ...NO_MOVES, ...moves },
    specMode: 'lock',
    candidateMode: 'build',
    requiredCreatureNames: [],
    bannedCreatureNames: [],
    requiredTraitNames: [],
    bannedTraitNames: [],
    timeBudgetMs: 3000,
  };
}

function expectCandidatesLegal(build: Build, result: ReturnType<typeof runOptimization>) {
  expect(result.infeasible).toBe(false);
  for (const candidate of [result.best, ...result.alternatives]) {
    const b = candidate.build;
    const errors = validateBuild(b, data, index).filter((i) => i.severity === 'error');
    expect(errors, candidate.changes.join('; ')).toEqual([]);
    for (let i = 0; i < b.party.length; i += 1) {
      const slot = b.party[i]!;
      const cap = creatureGemCapacity(b, i, data, index).max;
      expect(slot.gems.length, `slot ${i + 1} gems ${slot.gems.length} > capacity ${cap}`).toBeLessThanOrEqual(cap);
      // Extra gems beyond base require an active capacity source (e.g. Gray Matter on Animatus).
      if (slot.gems.length > 3) {
        expect(creatureGemCapacity(b, i, data, index).bonus, `slot ${i + 1} has extra gems without capacity bonus`).toBeGreaterThan(0);
      }
      for (const gem of slot.gems) {
        if (!gem.spellId) continue;
        const spell = index.spellById.get(gem.spellId);
        if (!spell) continue;
        expect(
          gemClassPermission(b, i, spell, data, index, gem).allowed,
          `slot ${i + 1} gem ${gem.spellId} is class-illegal`,
        ).toBe(true);
      }
    }
    const animatusCount = b.party.reduce((n, s) => n + (s.creatureId === ANIMATUS ? 1 : 0) + (s.fusionId === ANIMATUS ? 1 : 0), 0);
    expect(animatusCount).toBeLessThanOrEqual(1);
  }
}

describe('optimizer legality with Animator / Animatus gem capacity', () => {
  it('keeps legal 5-gem Animatus candidates when Gray Matter rank 2 is active', () => {
    const source = animatorBuild(2);
    expect(validateBuild(source, data, index).filter((i) => i.severity === 'error')).toEqual([]);
    const result = runOptimization(request(source, { gems: true, traits: true, artifacts: true }), data, index);
    expectCandidatesLegal(source, result);
    expect(result.best.build.party.some((s) => s.creatureId === ANIMATUS)).toBe(true);
  }, 30000);

  it('never returns over-capacity gems when the source has illegal overflow or the perk is removed', () => {
    const overflow = animatorBuild(0);
    expect(validateBuild(overflow, data, index).some((i) => i.id === 'slot-1-gems-overflow')).toBe(true);
    const result = runOptimization(request(overflow, { gems: true, perks: true, artifacts: true }), data, index);
    expectCandidatesLegal(overflow, result);

    const legal = animatorBuild(2);
    const trimmed = runOptimization(request(legal, { perks: true }), data, index);
    expectCandidatesLegal(legal, trimmed);
  }, 30000);

  it('preserves manual gemSlotBonus and capacity in optimizer repair/output', () => {
    const source = createEmptyBuild(data.meta.snapshot, 'Manual gem slots');
    source.party[0]!.creatureId = AEGIS;
    source.party[0]!.gemSlotBonus = 1;
    source.party[0]!.gems = Array.from({ length: 4 }, () => makeEmptyGem());
    expect(validateBuild(source, data, index).filter((i) => i.severity === 'error')).toEqual([]);
    const result = runOptimization({ ...request(source, {}), gearPolicy: 'keep' }, data, index);
    expect(result.infeasible).toBe(false);
    expect(result.best.build.party[0]!.gemSlotBonus).toBe(1);
    expect(result.best.build.party[0]!.gems).toHaveLength(4);
    expectCandidatesLegal(source, result);
  }, 30000);

  it('sanitizes locked cross-slot capacity traits before trimming gems under keep policy', () => {
    const source = createEmptyBuild(data.meta.snapshot, 'Locked trait capacity');
    source.party[0]!.creatureId = AEGIS;
    source.party[0]!.gems = Array.from({ length: 4 }, () => makeEmptyGem());
    source.party[1]!.creatureId = creature('Ashmouth Cerberus');
    source.party[1]!.artifactTraitId = 'trait:adept-wizarding'; // applies party-wide while unlocked (tier 15)
    // Slot 2 Artifact tier 1 is below the trait slot unlock, so sanitization clears the trait;
    // slot 1's 4 gems then exceed base capacity 3 and must be trimmed before returning.
    expect(validateBuild(source, data, index).some((i) => i.id === 'slot-2-artifact-trait-locked' && i.severity === 'error')).toBe(true);
    const result = runOptimization({ ...request(source, {}), gearPolicy: 'keep' }, data, index);
    expect(result.infeasible).toBe(false);
    expect(result.best.build.party[0]!.gems).toHaveLength(3);
    expect(result.best.build.party[1]!.artifactTraitId).toBeNull();
    expectCandidatesLegal(source, result);
  }, 30000);
});

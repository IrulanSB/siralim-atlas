// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData, Build } from '../types';
import { createEmptyBuild, validateBuild } from '../build';
import { buildIndexes } from './dataCore';
import {
  FUSION_POLICY_COEFFICIENTS, OPTIMIZER_VARIANTS, runOptimization, runOptimizationVariant,
} from './optimizer';
import { DEFAULT_GOALS, DEFAULT_SIM_OPTIONS, type OptimizerMove } from './types';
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

function creature(name: string) {
  const c = data.creatures.find((x) => x.name === name);
  if (!c) throw new Error(`Missing creature ${name}`);
  return c;
}

const NO_MOVES: Record<OptimizerMove, boolean> = {
  roster: false, fusions: false, order: false, traits: false, gems: false, artifacts: false, relics: false, perks: false, cards: false,
};
const ALL_MOVES: Record<OptimizerMove, boolean> = {
  roster: true, fusions: true, order: true, traits: true, gems: true, artifacts: true, relics: true, perks: true, cards: true,
};

function efreetBuild(): Build {
  const names = ['Wildfire Efreet', 'Volcanic Efreet', 'Frostfire Efreet', 'Ashbone Efreet', 'Dreadful Efreet', 'Obsidian Efreet'];
  const b = createEmptyBuild(data.meta.snapshot, 'Efreet golden');
  b.party = b.party.map((slot, i) => ({ ...slot, creatureId: creature(names[i]).id }));
  return b;
}

function baseRequest(build: Build, over: Partial<OptimizerRequestInput> = {}): OptimizerRequestInput {
  return {
    buildId: build.id,
    build,
    sim: { ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 5, scenario: 'dummy', gearMode: 'max' },
    goals: { ...DEFAULT_GOALS },
    acquisition: { hardMaxRd: null, softCost: false },
    moves: { ...ALL_MOVES },
    specMode: 'lock',
    candidateMode: 'build',
    requiredCreatureNames: [],
    bannedCreatureNames: [],
    requiredTraitNames: [],
    bannedTraitNames: [],
    timeBudgetMs: 4000,
    ...over,
  } as OptimizerRequestInput;
}

describe('optimizer quality upgrades', () => {
  it('uses a small default fusion tie-break and keeps other policies pure', () => {
    expect(FUSION_POLICY_COEFFICIENTS.preferPerFusedSlot).toBeGreaterThan(0);
    expect(FUSION_POLICY_COEFFICIENTS.preferPerFusedSlot).toBeLessThanOrEqual(0.1);
    expect(FUSION_POLICY_COEFFICIENTS.preferPerPreservedExistingPair).toBeGreaterThan(0);
    expect(FUSION_POLICY_COEFFICIENTS.preferPerPreservedExistingPair).toBeLessThanOrEqual(0.05);

    const wildfire = creature('Wildfire Efreet').id;
    const psychic = creature('Unguided Psychic').id;
    const build = createEmptyBuild(data.meta.snapshot, 'Single slot fusion policy');
    build.party[0].creatureId = wildfire;
    const reqBase = baseRequest(build, {
      candidateMode: 'custom',
      customPoolIds: [wildfire, psychic],
      moves: { ...NO_MOVES, fusions: true },
      gearPolicy: 'keep',
    });

    const prefer = runOptimization({ ...reqBase, fusionPolicy: 'prefer' }, data, index);
    expect(prefer.infeasible).toBe(false);
    expect(prefer.best.build.party[0].creatureId).toBe(wildfire);
    expect(prefer.best.build.party[0].fusionId).toBe(psychic);
    expect(prefer.best.metrics.fusedCount).toBe(1);
    // No existing fusion pairs in the source build, so the bonus is exactly one fused-slot bonus.
    expect(prefer.best.score - (prefer.best.metrics.objectiveScore ?? 0))
      .toBeCloseTo(FUSION_POLICY_COEFFICIENTS.preferPerFusedSlot, 5);
    expect(prefer.notes.some((n) => n.includes(`${FUSION_POLICY_COEFFICIENTS.preferPerFusedSlot}`))).toBe(true);

    const any = runOptimization({ ...reqBase, fusionPolicy: 'any' }, data, index);
    expect(any.infeasible).toBe(false);
    expect(any.best.score).toBeCloseTo(any.best.metrics.objectiveScore ?? 0, 6);
  }, 20000);

  it('exposes the four parallel search variants and runs a single variant deterministically', () => {
    expect(OPTIMIZER_VARIANTS.map((v) => v.id)).toEqual(['balanced', 'fusion', 'roster', 'gear']);
    const labels = new Set(OPTIMIZER_VARIANTS.map((v) => v.label));
    expect(labels.size).toBe(4);

    const wildfire = creature('Wildfire Efreet').id;
    const build = createEmptyBuild(data.meta.snapshot, 'Variant fixture');
    build.party[0].creatureId = wildfire;
    const req = baseRequest(build, {
      candidateMode: 'custom',
      customPoolIds: [wildfire],
      moves: { ...NO_MOVES, fusions: true },
      gearPolicy: 'keep',
    });
    const gears = runOptimizationVariant(req, data, index, 'gear');
    expect(gears.infeasible).toBe(false);
    expect(gears.best.build.party[0].creatureId).toBe(wildfire);
    const fusion = runOptimizationVariant(req, data, index, 'fusion');
    expect(fusion.best.build.party[0].creatureId).toBe(wildfire);
  }, 20000);

  it('benchmark fixture: default search finds a legal fused build and improves over the source build', () => {
    // Absolute objective values shifted in v4.2 because the enemy benchmark now carries the modeled
    // fair enemy loadout and scoring adds an optional worst-case survival term. Assert quality
    // properties + improvement over the starting build instead of a stale absolute score.
    const names = ['Wildfire Efreet', 'Volcanic Efreet', 'Frostfire Efreet', 'Ashbone Efreet', 'Dreadful Efreet', 'Obsidian Efreet', 'Unguided Psychic', 'Crazed Leper'];
    const build = efreetBuild();
    const res = runOptimization(baseRequest(build, {
      candidateMode: 'custom',
      customPoolIds: names.map((n) => creature(n).id),
      moves: { ...ALL_MOVES, gems: false, relics: false, perks: false, cards: false },
    }), data, index);
    expect(res.infeasible).toBe(false);
    const objective = res.best.metrics.objectiveScore ?? 0;
    // Dummy damage quality is log-scaled and capped at 12, so objective scores stay bounded and transparent.
    expect(objective).toBeGreaterThan(0);
    expect(objective).toBeLessThan(150);
    expect(res.best.benchmarks.dummy.metrics.expectedDamage).toBeGreaterThan(res.baseline.expectedDamage);
    // A small fusion tie-break means the best build may fuse 5 or 6 slots based on objective score.
    expect(res.best.metrics.fusedCount).toBeGreaterThanOrEqual(4);
    // Small prefer tie-break: fused slots only add a tiny bonus, never a giant override.
    expect(res.best.score - objective).toBeGreaterThanOrEqual(0);
    expect(res.best.score - objective).toBeLessThanOrEqual(FUSION_POLICY_COEFFICIENTS.preferPerFusedSlot * 6 + 1e-6);
    expect(validateBuild(res.best.build, data, index).filter((i) => i.severity === 'error')).toEqual([]);
    expect(res.alternatives.length).toBeGreaterThanOrEqual(1);
  }, 30000);
});

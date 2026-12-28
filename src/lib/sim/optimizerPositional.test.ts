// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData, Build } from '../types';
import { createEmptyBuild, validateBuild } from '../build';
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

const NO_MOVES: Record<OptimizerMove, boolean> = {
  roster: false, fusions: false, order: false, traits: false, gems: false, artifacts: false, relics: false, perks: false, cards: false,
};
const ANIMATUS = 'creature:animatus';
const MOLECULAR = 'perk:animator:molecular-betrayal';

function animatorBuild(animatusSlot: number, molecularRank: number): Build {
  const b = createEmptyBuild(data.meta.snapshot, 'Animator positional optimizer');
  b.specializationId = 'spec:animator';
  b.party = b.party.map((slot, i) => ({
    ...slot,
    creatureId: i === animatusSlot ? ANIMATUS : ['creature:aegis-angel', 'creature:diamond-paragon', 'creature:smoke-devil', 'creature:asura-blooddrinker', 'creature:unguided-psychic'][i === 0 ? 0 : i - (i > animatusSlot ? 1 : 0)]!,
  }));
  b.perkRanks[MOLECULAR] = molecularRank;
  return b;
}

function request(build: Build, moves: Partial<Record<OptimizerMove, boolean>>, gearPolicy: 'free' | 'upgrade' | 'keep' = 'free'): OptimizerRequest & { gearPolicy?: 'free' | 'upgrade' | 'keep' } {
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
    gearPolicy,
  };
}

describe('optimizer treats disabled Animatus positional perks as inert', () => {
  it('flags existing ranks and never raises a conflicting positional perk', () => {
    const source = animatorBuild(2, 4); // Animatus in Slot 3 disables Molecular Betrayal
    expect(validateBuild(source, data, index).some((i) => i.id === `team-animator-slot-conflict-${MOLECULAR}`)).toBe(true);
    const result = runOptimization(request(source, { perks: true }, 'upgrade'), data, index);
    expect(result.infeasible).toBe(false);
    const best = result.best.build;
    expect(best.perkRanks[MOLECULAR] ?? 0).toBeLessThanOrEqual(4);
    expect(result.best.inertPicks.some((p) => /Molecular Betrayal/.test(p))).toBe(true);
    expect(result.warnings.some((w) => /Positional perk disabled: Molecular Betrayal/.test(w))).toBe(true);
  }, 30000);

  it('does not buy a conflicting positional perk in free perk search, but buys it when Animatus moves off the target slot', () => {
    const conflict = animatorBuild(2, 0); // rank 0: Molecular is active-spec but disabled
    const noBuy = runOptimization(request(conflict, { perks: true }, 'free'), data, index);
    expect(noBuy.infeasible).toBe(false);
    expect((noBuy.best.build.perkRanks[MOLECULAR] ?? 0)).toBe(0);

    const clear = animatorBuild(0, 0); // Animatus in Slot 1: no positional conflict
    const buy = runOptimization(request(clear, { perks: true }, 'free'), data, index);
    expect(buy.infeasible).toBe(false);
    expect((buy.best.build.perkRanks[MOLECULAR] ?? 0)).toBeGreaterThan(0);
  }, 30000);
});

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

function creature(name: string) {
  const c = data.creatures.find((x) => x.name === name);
  if (!c) throw new Error(`Missing creature ${name}`);
  return c;
}

const ANIMATUS = creature('Animatus').id;
const AEGIS = creature('Aegis Angel').id;
const SMOKE = creature('Smoke Devil').id;
const ASURA = creature('Asura Blooddrinker').id;
const PARAGON = creature('Diamond Paragon').id;
const PSYCHIC = creature('Unguided Psychic').id;

const NO_MOVES: Record<OptimizerMove, boolean> = {
  roster: false, fusions: false, order: false, traits: false, gems: false, artifacts: false, relics: false, perks: false, cards: false,
};

function baseRequest(build: Build, overrides: Partial<OptimizerRequest> = {}): OptimizerRequest {
  return {
    buildId: build.id,
    build,
    sim: { ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 5, scenario: 'dummy', gearMode: 'max' },
    goals: { ...DEFAULT_GOALS },
    acquisition: { hardMaxRd: null, softCost: false },
    moves: { ...NO_MOVES },
    specMode: 'lock',
    candidateMode: 'build',
    requiredCreatureNames: [],
    bannedCreatureNames: [],
    requiredTraitNames: [],
    bannedTraitNames: [],
    timeBudgetMs: 4000,
    ...overrides,
  };
}

function animatusCount(build: Build): number {
  return build.party.reduce((n, slot) => n
    + (slot.creatureId === ANIMATUS ? 1 : 0)
    + (slot.fusionId === ANIMATUS ? 1 : 0), 0);
}

function expectLegal(build: Build) {
  expect(validateBuild(build, data, index).filter((issue) => issue.severity === 'error')).toEqual([]);
}

function animatorBuild(slots: (string | null)[], fusions: (string | null)[] = []): Build {
  const build = createEmptyBuild(data.meta.snapshot, 'Animator signature fixture');
  build.specializationId = 'spec:animator';
  build.party = build.party.map((slot, i) => ({
    ...slot,
    creatureId: slots[i] ?? null,
    fusionId: fusions[i] ?? null,
  }));
  return build;
}

describe('optimizer signature creature uniqueness and legality', () => {
  it('repairs duplicate Animatus in the source party and returns only legal candidates with at most one', () => {
    const source = animatorBuild(
      [ANIMATUS, ANIMATUS, SMOKE, ASURA, PARAGON, PSYCHIC],
      [null, AEGIS, null, null, null, null],
    );
    const progress: unknown[] = [];
    const result = runOptimization(baseRequest(source), data, index, (frame) => progress.push(frame));

    expect(result.infeasible).toBe(false);
    const candidates = [result.best, ...result.alternatives];
    expect(candidates.length).toBeGreaterThan(0);
    for (const candidate of candidates) {
      expect(animatusCount(candidate.build)).toBeLessThanOrEqual(1);
      expectLegal(candidate.build);
    }
    expect(animatusCount(result.best.build)).toBe(1);
    // Duplicate primary was removed; the second slot's fusion partner is promoted instead of leaving the party.
    expect(result.best.build.party[1].creatureId).not.toBe(ANIMATUS);
    expect(result.best.build.party.filter((slot) => !!slot.creatureId)).toHaveLength(6);

    expect(progress.length).toBeGreaterThan(0);
    for (const frame of progress) {
      expect(Object.keys(frame as Record<string, unknown>).every((key) => ['phase', 'pct', 'detail'].includes(key))).toBe(true);
      expect(JSON.stringify(frame)).not.toMatch(/creature:animatus/);
    }
  }, 30000);

  it('auto-inserts the signature creature into the first empty slot when absent', () => {
    const source = animatorBuild([AEGIS, null, null, null, null, null]);
    const result = runOptimization(baseRequest(source), data, index);
    expect(result.infeasible).toBe(false);
    expect(animatusCount(result.best.build)).toBe(1);
    expect(result.best.build.party[1].creatureId).toBe(ANIMATUS);
    expectLegal(result.best.build);
  }, 30000);

  it('does not add a second signature creature when it is already a fusion partner', () => {
    const source = animatorBuild([AEGIS, null, null, null, null, null], [ANIMATUS, null, null, null, null, null]);
    const result = runOptimization(baseRequest(source), data, index);
    expect(result.infeasible).toBe(false);
    expect(animatusCount(result.best.build)).toBe(1);
    expect(result.best.build.party[0].fusionId).toBe(ANIMATUS);
    expect(result.best.build.party.every((slot, i) => i === 0 || slot.creatureId === null)).toBe(true);
    expectLegal(result.best.build);
  }, 30000);

  it('repairs illegal locked Nether blueprint content before returning a candidate', () => {
    const source = animatorBuild([ANIMATUS, AEGIS, SMOKE, ASURA, PARAGON, PSYCHIC]);
    source.party[0].artifact.tier = 1;
    source.party[0].nether = {
      enabled: true, rarity: 20,
      traitIds: [data.traits[0].id, null, null],
      spellIds: [data.spells[0].id, null, null],
      extraGemSlots: 2,
      note: 'locked blueprint',
    };
    const result = runOptimization(baseRequest(source), data, index);
    expect(result.infeasible).toBe(false);
    expectLegal(result.best.build);
    expect(result.best.build.party.every((slot) => !slot.nether.enabled
      && slot.nether.traitIds.every((id) => id == null)
      && slot.nether.spellIds.every((id) => id == null)
      && slot.nether.extraGemSlots === 0)).toBe(true);
  }, 30000);

  it('never duplicates Animatus through roster or fusion search on an Animator build', () => {
    const source = animatorBuild([ANIMATUS, AEGIS, SMOKE, ASURA, PARAGON, PSYCHIC]);
    const result = runOptimization(baseRequest(source, {
      moves: { ...NO_MOVES, roster: true, fusions: true },
      candidateMode: 'build',
    }), data, index);

    expect(result.infeasible).toBe(false);
    for (const candidate of [result.best, ...result.alternatives]) {
      expect(animatusCount(candidate.build)).toBeLessThanOrEqual(1);
      expectLegal(candidate.build);
    }
  }, 60000);
});

// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData, Build } from '../types';
import { createEmptyBuild, validateBuild } from '../build';
import { buildIndexes } from './dataCore';
import { runOptimization } from './optimizer';
import { DEFAULT_GOALS, DEFAULT_SIM_OPTIONS, type OptimizerRequest } from './types';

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
const creature = (name: string) => {
  const c = data.creatures.find((x) => x.name === name);
  if (!c) throw new Error(`Missing creature ${name}`);
  return c;
};

function efreetBuild(): Build {
  const names = ['Wildfire Efreet', 'Volcanic Efreet', 'Frostfire Efreet', 'Ashbone Efreet', 'Dreadful Efreet', 'Obsidian Efreet'];
  const b = createEmptyBuild(data.meta.snapshot, 'Efreet golden');
  b.party = b.party.map((slot, i) => ({ ...slot, creatureId: creature(names[i]).id }));
  return b;
}

function baseRequest(build: Build): OptimizerRequest {
  return {
    buildId: build.id,
    build,
    sim: { ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 5, scenario: 'dummy', gearMode: 'max' },
    goals: { ...DEFAULT_GOALS },
    acquisition: { hardMaxRd: null, softCost: false },
    moves: { roster: true, fusions: true, order: true, traits: true, gems: true, artifacts: true, relics: true, perks: true, cards: true },
    specMode: 'lock',
    candidateMode: 'efreet-burning',
    requiredCreatureNames: [],
    bannedCreatureNames: [],
    requiredTraitNames: [],
    bannedTraitNames: [],
    timeBudgetMs: 8000,
  };
}

describe('optimizer', () => {
  it('improves the Efreet/Burning golden build with legal fusions, gear and traits', () => {
    const build = efreetBuild();
    const req = baseRequest(build);
    req.specMode = 'choose';
    const phases: string[] = [];
    const result = runOptimization(req, data, index, (p) => { phases.push(`${p.phase}@${p.pct}`); });
    expect(result.evaluatedCreatures).toBe(1329);
    expect(result.judged).toBeGreaterThan(50);
    expect(result.best.metrics.expectedDamage).toBeGreaterThan(result.baseline.expectedDamage);
    expect(result.best.metrics.expectedDamage).toBeLessThan(1e12);
    expect(result.best.metrics.bestDamage).toBeLessThan(1e12);
    expect(result.best.metrics.coveragePct).toBeGreaterThanOrEqual(75);
    expect(result.best.changes.length).toBeGreaterThan(0);
    expect(result.best.build.party.filter((s) => s.creatureId).length).toBe(6);
    const efreetPrimaries = result.best.build.party.filter((s) => s.creatureId && /efreet/i.test(index.creatureById.get(s.creatureId)?.family ?? '')).length;
    expect(efreetPrimaries).toBeGreaterThanOrEqual(3);
    const errors = validateBuild(result.best.build, data, index).filter((i) => i.severity === 'error');
    expect(errors).toEqual([]);
    // At least one alternative and Pareto-labeled candidates come from real evaluated builds.
    expect(result.alternatives.length).toBeGreaterThanOrEqual(1);
    expect(phases.length).toBeGreaterThan(3);
    // Gear and traits were actually selected when the moves are on.
    expect(result.best.build.party.some((s) => s.artifact.typeId)).toBe(true);
    expect(result.best.build.party.some((s) => s.gems.some((g) => g.spellId))).toBe(true);
    expect(result.best.build.party.some((s) => s.artifactTraitId)).toBe(true);
    expect(result.best.build.relics.length).toBeGreaterThan(0);
  }, 20000);

  it('scores all 1,329 statted creatures in all-creatures mode and stops cleanly on the time budget', () => {
    const build = efreetBuild();
    const req = baseRequest(build);
    req.candidateMode = 'all';
    req.timeBudgetMs = 900;
    const result = runOptimization(req, data, index);
    expect(result.evaluatedCreatures).toBe(1329);
    expect(result.judged).toBeGreaterThan(0);
    expect(result.best.build.party.filter((s) => s.creatureId).length).toBe(6);
    expect(validateBuild(result.best.build, data, index).filter((i) => i.severity === 'error')).toEqual([]);
  }, 15000);

  it('honours banned creatures and required traits when placing traits', () => {
    const build = efreetBuild();
    const req = baseRequest(build);
    req.candidateMode = 'build';
    req.moves = { roster: true, fusions: false, order: false, traits: true, gems: false, artifacts: true, relics: false, perks: false, cards: false };
    req.requiredTraitNames = ['Smolder'];
    req.bannedCreatureNames = ['Volcanic Efreet'];
    req.timeBudgetMs = 2500;
    const result = runOptimization(req, data, index);
    const ids = result.best.build.party.map((s) => s.creatureId).filter(Boolean) as string[];
    expect(ids).not.toContain(creature('Volcanic Efreet').id);
    const traitNamesInParty = new Set<string>();
    for (const s of result.best.build.party) {
      if (s.artifactTraitId) traitNamesInParty.add(index.traitById.get(s.artifactTraitId)?.name ?? '');
      if (s.nether?.enabled) for (const t of s.nether.traitIds) if (t) traitNamesInParty.add(index.traitById.get(t)?.name ?? '');
    }
    expect(traitNamesInParty.has('Smolder')).toBe(true);
  }, 15000);
});

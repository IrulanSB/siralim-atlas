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
  reference: readShard('reference'), rules: readShard('rules'), sharedBuilds: readShard('sharedBuilds'),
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
    timeBudgetMs: 4000,
  };
}

describe('optimizer', () => {
  it('improves the Efreet/Burning golden build with legal fusions, gear, traits and dual benchmarks (coverage not scored)', () => {
    const build = efreetBuild();
    const req = baseRequest(build);
    const phases: string[] = [];
    const result = runOptimization(req, data, index, (p) => { phases.push(`${p.phase}@${p.pct}`); });
    expect(result.evaluatedCreatures).toBe(1362);
    expect(result.judged).toBeGreaterThan(100);
    expect(result.infeasible).toBe(false);
    // Dual benchmarks on best + baseline.
    expect(result.best.benchmarks.dummy.metrics.expectedDamage).toBeGreaterThan(result.baseline.benchmarks.dummy.metrics.expectedDamage);
    expect(result.best.benchmarks.dummy.metrics.expectedDamage).toBeLessThan(1e12);
    expect(Number.isFinite(result.best.benchmarks.enemy.metrics.survivabilityPct)).toBe(true);
    expect(result.best.benchmarks.enemy.options.encounter?.label).toBeTruthy();
    expect(result.baseline.benchmarks.enemy.metrics.survivabilityPct).toBeGreaterThanOrEqual(0);
    expect(result.enemyBenchmarkDefinition.creatures.length).toBe(6);
    for (const enemy of result.enemyBenchmarkDefinition.creatures) {
      expect(data.creatures.some((c) => c.id === enemy.creatureId && !!c.baseStats)).toBe(true);
      expect(enemy.spellId).toBeTruthy();
      expect(index.spellById.has(enemy.spellId!)).toBe(true);
    }
    expect(result.enemyBenchmarkOptions.level).toBe(req.sim.level);
    expect(result.enemyBenchmarkOptions.horizon).toBe(req.sim.horizon);
    expect(result.enemyBenchmarkOptions.gearMode).toBe(req.sim.gearMode);
    expect(result.dummyBenchmarkOptions.scenario).toBe('dummy');
    // Score breakdown has explicit dual-benchmark components and no coverage term.
    const keys = result.best.scoreBreakdown.map((c) => c.key);
    expect(keys).toEqual(['dummy.damage', 'dummy.ttk', 'dummy.speed', 'enemy.survival', 'enemy.control', 'enemy.reliability', 'enemy.worstSurvival', 'acquisition']);
    expect(keys.some((k) => /coverage/i.test(k))).toBe(false);
    const sum = result.best.scoreBreakdown.reduce((s, c) => s + c.contribution, 0);
    expect(Math.abs((result.best.metrics.objectiveScore ?? 0) - sum)).toBeLessThan(0.001);
    expect(result.best.metrics.coveragePct).toBeGreaterThanOrEqual(60);
    // Clause coverage counts are present separately.
    expect(result.best.coverageTiers.exact + result.best.coverageTiers.approx + result.best.coverageTiers.unmodeled).toBeGreaterThan(0);
    expect(result.best.changes.length).toBeGreaterThan(0);
    expect(result.best.build.party.filter((s) => s.creatureId).length).toBe(6);
    const efreetPrimaries = result.best.build.party.filter((s) => s.creatureId && /efreet/i.test(index.creatureById.get(s.creatureId)?.family ?? '')).length;
    expect(efreetPrimaries).toBeGreaterThanOrEqual(3);
    const errors = validateBuild(result.best.build, data, index).filter((i) => i.severity === 'error');
    expect(errors).toEqual([]);
    expect(result.alternatives.length).toBeGreaterThanOrEqual(1);
    for (const alt of result.alternatives) {
      expect(alt.benchmarks.dummy).toBeTruthy();
      expect(alt.benchmarks.enemy).toBeTruthy();
    }
    expect(phases.length).toBeGreaterThan(3);
    expect(result.best.build.party.some((s) => s.artifact.typeId)).toBe(true);
    expect(result.best.build.party.some((s) => s.gems.some((g) => g.spellId))).toBe(true);
    expect(result.best.build.party.some((s) => s.artifactTraitId)).toBe(true);
    expect(result.best.build.relics.length).toBeGreaterThan(0);
    expect(result.notes.some((n) => /Objectives: dual benchmark/.test(n))).toBe(true);
    expect(result.notes.some((n) => /coverage is never scored/i.test(n))).toBe(true);
    expect(result.notes.some((n) => /Time budget/i.test(n))).toBe(false);
    expect(result.searchedFields.length).toBeGreaterThan(5);
    expect(result.searchedFields.join(' ')).toMatch(/Artifact stat material slots/);
  }, 90000);

  it('scores every statted creature and ignores legacy timeBudgetMs (always full search, no time option)', () => {
    const build = efreetBuild();
    const req = baseRequest(build);
    req.candidateMode = 'all';
    req.moves = { roster: false, fusions: true, order: false, traits: false, gems: false, artifacts: false, relics: false, perks: false, cards: false };
    req.timeBudgetMs = 1;
    const result = runOptimization(req, data, index);
    expect(result.evaluatedCreatures).toBe(data.creatures.length);
    expect(result.poolSize).toBe(data.creatures.length);
    expect(result.judged).toBeGreaterThan(10);
    expect(result.infeasible).toBe(false);
    expect(result.notes.some((n) => /Time budget/i.test(n))).toBe(false);
    expect(result.best.build.party.filter((s) => s.creatureId).length).toBe(6);
    expect(result.best.benchmarks.enemy).toBeTruthy();
    expect(validateBuild(result.best.build, data, index).filter((i) => i.severity === 'error')).toEqual([]);
  }, 30000);

  it('honours banned creatures and required traits when placing traits', () => {
    const build = efreetBuild();
    const req = baseRequest(build);
    req.candidateMode = 'build';
    req.moves = { roster: true, fusions: false, order: false, traits: true, gems: false, artifacts: true, relics: false, perks: false, cards: false };
    req.requiredTraitNames = ['Smolder'];
    req.bannedCreatureNames = ['Volcanic Efreet'];
    const result = runOptimization(req, data, index);
    expect(result.infeasible).toBe(false);
    const ids = result.best.build.party.map((s) => s.creatureId).filter(Boolean) as string[];
    expect(ids).not.toContain(creature('Volcanic Efreet').id);
    const traitNamesInParty = new Set<string>();
    for (const s of result.best.build.party) {
      if (s.artifactTraitId) traitNamesInParty.add(index.traitById.get(s.artifactTraitId)?.name ?? '');
      if (s.nether?.enabled) for (const t of s.nether.traitIds) if (t) traitNamesInParty.add(index.traitById.get(t)?.name ?? '');
      const p = s.creatureId ? index.creatureById.get(s.creatureId) : null;
      const f = s.fusionId ? index.creatureById.get(s.fusionId) : null;
      if (p?.traitId) traitNamesInParty.add(index.traitById.get(p.traitId)?.name ?? '');
      if (f?.traitId) traitNamesInParty.add(index.traitById.get(f.traitId)?.name ?? '');
    }
    expect(traitNamesInParty.has('Smolder')).toBe(true);
  }, 30000);

  it('restricts specialization choice to the allowed scope', () => {
    const build = efreetBuild();
    const req = baseRequest(build);
    req.candidateMode = 'build';
    req.moves = { roster: false, fusions: false, order: false, traits: false, gems: false, artifacts: false, relics: false, perks: true, cards: false };
    const allowed = data.specs.slice(0, 4).map((s) => s.id);
    (req as OptimizerRequest & { allowedSpecIds?: string[] | null }).allowedSpecIds = allowed;
    req.specMode = 'choose';
    const result = runOptimization(req, data, index);
    expect(result.infeasible).toBe(false);
    expect(result.best.build.specializationId).toBeTruthy();
    expect(allowed).toContain(result.best.build.specializationId!);
    expect(result.chosenSpecName).toBe(index.specById.get(result.best.build.specializationId!)?.name);
  }, 30000);
});

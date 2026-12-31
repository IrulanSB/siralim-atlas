// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData, Build } from '../types';
import { createEmptyBuild, validateBuild } from '../build';
import { buildIndexes } from './dataCore';
import {
  FUSION_POLICY_COEFFICIENTS,
  OPTIMIZER_VARIANTS,
  defaultOptimizeConfig,
  runOptimization,
  runOptimizationVariant,
} from './optimizer';
import { computeObjectiveScore } from './optimizerScoring';
import { analyzeArtifactMod, analyzeGemProp, analyzeTrait } from './effects';
import { ARCHETYPE_IDS, archetypeReadiness, creatureMatchesArchetype } from './candidatePools';
import { evaluateMadeBuildComparison, madeBuildOptions } from './optimizerCompare';
import { buildSaveAndCompareNavigation, buildOptimizedCopy } from './optimizerOutput';
import { parseCompareShareLocation } from '../compareShare';
import { DEFAULT_GOALS, DEFAULT_SIM_OPTIONS, type OptimizerMove, type OptimizerRequest } from './types';
import type { OptimizerBenchmarkMetrics, OptimizerRequestInput } from './optimizerTypes';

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
const NO_MOVES: Record<OptimizerMove, boolean> = {
  roster: false, fusions: false, order: false, traits: false, gems: false, artifacts: false, relics: false, perks: false, cards: false,
};
const ALL_MOVES: Record<OptimizerMove, boolean> = {
  roster: true, fusions: true, order: true, traits: true, gems: true, artifacts: true, relics: true, perks: true, cards: true,
};

function creature(name: string) {
  const c = data.creatures.find((x) => x.name === name);
  if (!c) throw new Error(`Missing creature ${name}`);
  return c;
}
function creatureId(name: string): string { return creature(name).id; }
function jsonClone<T>(value: T): T { return JSON.parse(JSON.stringify(value)) as T; }
function movesWith(...enabled: OptimizerMove[]): Record<OptimizerMove, boolean> {
  const out = { ...NO_MOVES };
  for (const id of enabled) out[id] = true;
  return out;
}
function efreetBuild(count = 6): Build {
  const b = createEmptyBuild(data.meta.snapshot, 'Efreet golden');
  b.party = b.party.map((slot, i) => ({ ...slot, creatureId: i < count ? creatureId(EFREETS[i]!) : null }));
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
    moves: { ...ALL_MOVES },
    specMode: 'lock',
    candidateMode: 'build',
    requiredCreatureNames: [],
    bannedCreatureNames: [],
    requiredTraitNames: [],
    bannedTraitNames: [],
    timeBudgetMs: 3000,
    ...overrides,
  } as OptimizerRequestInput;
}
function filledSlots(build: Build) {
  return build.party.filter((s) => s.creatureId);
}
function legal(build: Build) {
  expect(validateBuild(build, data, index).filter((i) => i.severity === 'error')).toEqual([]);
}

describe('optimizer core: benchmarks, constraints and quality', () => {
  it('improves the Efreet/Burning golden build with legal fusions, gear, traits and dual benchmarks (coverage not scored)', () => {
    const source = efreetBuild(3);
    const req = baseRequest(source, {
      candidateMode: 'custom',
      customPoolIds: ['Wildfire Efreet', 'Volcanic Efreet', PSYCHIC].map(creatureId),
      moves: movesWith('fusions', 'traits', 'gems', 'artifacts', 'relics'),
      sim: { ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 5, scenario: 'dummy', gearMode: 'max' },
    });
    const phases: string[] = [];
    const result = runOptimization(req, data, index, (p) => { phases.push(`${p.phase}@${p.pct}`); });
    expect(result.evaluatedCreatures).toBe(statted.length);
    expect(result.judged).toBeGreaterThan(100);
    expect(result.infeasible).toBe(false);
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
    const keys = result.best.scoreBreakdown.map((c) => c.key);
    expect(keys).toEqual(['dummy.damage', 'dummy.ttk', 'dummy.speed', 'enemy.survival', 'enemy.control', 'enemy.reliability', 'enemy.worstSurvival', 'acquisition']);
    expect(keys.some((k) => /coverage/i.test(k))).toBe(false);
    const sum = result.best.scoreBreakdown.reduce((s, c) => s + c.contribution, 0);
    expect(Math.abs((result.best.metrics.objectiveScore ?? 0) - sum)).toBeLessThan(0.001);
    expect(result.best.metrics.coveragePct).toBeGreaterThanOrEqual(60);
    expect(result.best.coverageTiers.exact + result.best.coverageTiers.approx + result.best.coverageTiers.unmodeled).toBeGreaterThan(0);
    expect(result.best.changes.length).toBeGreaterThan(0);
    expect(filledSlots(result.best.build).length).toBe(filledSlots(source).length);
    const efreetPrimaries = filledSlots(result.best.build)
      .filter((s) => /efreet/i.test(index.creatureById.get(s.creatureId!)?.family ?? '')).length;
    expect(efreetPrimaries).toBeGreaterThanOrEqual(3);
    legal(result.best.build);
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
  }, 60000);

  it('scores every statted creature, ignores timeBudgetMs, and honors bans, required traits and spec scope', () => {
    const allReq = baseRequest(efreetBuild(2), {
      candidateMode: 'all',
      moves: movesWith('fusions'),
      timeBudgetMs: 1,
    });
    const allResult = runOptimization(allReq, data, index);
    expect(allResult.evaluatedCreatures).toBe(data.creatures.length);
    expect(allResult.poolSize).toBe(data.creatures.length);
    expect(allResult.judged).toBeGreaterThan(10);
    expect(allResult.infeasible).toBe(false);
    expect(allResult.notes.some((n) => /Time budget/i.test(n))).toBe(false);
    expect(filledSlots(allResult.best.build).length).toBe(2);
    expect(allResult.best.benchmarks.enemy).toBeTruthy();
    legal(allResult.best.build);

    const source = efreetBuild(3);
    const traitReq = baseRequest(source, {
      moves: movesWith('roster', 'traits', 'artifacts'),
      requiredTraitNames: ['Smolder'],
      bannedCreatureNames: ['Volcanic Efreet'],
    });
    const traitResult = runOptimization(traitReq, data, index);
    expect(traitResult.infeasible).toBe(false);
    const ids = traitResult.best.build.party.map((s) => s.creatureId).filter(Boolean) as string[];
    expect(ids).not.toContain(creatureId('Volcanic Efreet'));
    const traitNames = new Set<string>();
    for (const s of traitResult.best.build.party) {
      if (s.artifactTraitId) traitNames.add(index.traitById.get(s.artifactTraitId)?.name ?? '');
      if (s.nether?.enabled) for (const t of s.nether.traitIds) if (t) traitNames.add(index.traitById.get(t)?.name ?? '');
      const p = s.creatureId ? index.creatureById.get(s.creatureId) : null;
      const f = s.fusionId ? index.creatureById.get(s.fusionId) : null;
      if (p?.traitId) traitNames.add(index.traitById.get(p.traitId)?.name ?? '');
      if (f?.traitId) traitNames.add(index.traitById.get(f.traitId)?.name ?? '');
    }
    expect(traitNames.has('Smolder')).toBe(true);

    const allowed = data.specs.slice(0, 4).map((s) => s.id);
    const specResult = runOptimization(baseRequest(efreetBuild(2), {
      moves: movesWith('perks'),
      specMode: 'choose',
      allowedSpecIds: allowed,
    }), data, index);
    expect(specResult.infeasible).toBe(false);
    expect(specResult.best.build.specializationId).toBeTruthy();
    expect(allowed).toContain(specResult.best.build.specializationId!);
    expect(specResult.chosenSpecName).toBe(index.specById.get(specResult.best.build.specializationId!)?.name);
  }, 40000);

  it('returns dual benchmark metrics and a transparent score breakdown with a small fusion tie-break', () => {
    const b = efreetBuild(1);
    b.party[0]!.fusionId = creatureId(PSYCHIC);
    const res = runOptimization(baseRequest(b, { moves: movesWith(), candidateMode: 'build' }), data, index);
    expect(res.infeasible).toBe(false);
    expect(res.best.benchmarks.dummy.objective).toBe('dummy');
    expect(res.best.benchmarks.enemy.objective).toBe('clear');
    expect(res.baseline.benchmarks.dummy.metrics).toBeTruthy();
    expect(res.baseline.benchmarks.enemy.metrics).toBeTruthy();
    expect(res.best.benchmarks.dummy.options.level).toBe(100);
    expect(res.best.benchmarks.enemy.options.horizon).toBe(5);
    expect(res.best.benchmarks.enemy.options.scenario).toBe('custom');
    expect(res.enemyBenchmarkDefinition.creatures.length).toBe(6);
    for (const enemy of res.enemyBenchmarkDefinition.creatures) {
      expect(data.creatures.some((c) => c.id === enemy.creatureId && !!c.baseStats)).toBe(true);
      expect(enemy.spellId && index.spellById.has(enemy.spellId)).toBe(true);
    }
    const components = res.best.scoreBreakdown;
    expect(components.map((c) => c.key)).toEqual([
      'dummy.damage', 'dummy.ttk', 'dummy.speed', 'enemy.survival', 'enemy.control', 'enemy.reliability', 'enemy.worstSurvival', 'acquisition',
    ]);
    expect(components.some((c) => /coverage/i.test(`${c.key} ${c.label}`))).toBe(false);
    expect(components.every((c) => Number.isFinite(c.weight) && Number.isFinite(c.quality) && Number.isFinite(c.contribution))).toBe(true);
    const sum = components.reduce((s, c) => s + c.contribution, 0);
    expect(res.best.metrics.objectiveScore).toBeCloseTo(sum, 5);
    expect(res.best.score).toBeGreaterThan(res.best.metrics.objectiveScore ?? 0);
    const expectedBonus = FUSION_POLICY_COEFFICIENTS.preferPerFusedSlot
      + FUSION_POLICY_COEFFICIENTS.preferPerPreservedExistingPair;
    expect(res.best.score - (res.best.metrics.objectiveScore ?? 0)).toBeCloseTo(expectedBonus, 5);
    expect(expectedBonus).toBeGreaterThan(0);
    expect(expectedBonus).toBeLessThanOrEqual(0.15);
    const cov = res.best.coverageTiers;
    expect(cov.exact + cov.approx + cov.unmodeled).toBeGreaterThan(0);
    expect(res.best.coverage.entries.length).toBeGreaterThan(0);
    expect(res.assumptions.join(' ')).toMatch(/coverage is never scored/i);
    expect(res.best.metrics).toHaveProperty('enemySurvivalPct');
    // Legacy summary metrics mirror the enemy benchmark (never the dummy's trivial 100% survival).
    expect(res.best.metrics.survivabilityPct).toBe(res.best.benchmarks.enemy.metrics.survivabilityPct);
    expect(res.best.metrics.consistencyPct).toBe(res.best.benchmarks.enemy.metrics.consistencyPct);
    expect(res.baseline.survivabilityPct).toBe(res.baseline.benchmarks.enemy.metrics.survivabilityPct);
  }, 30000);

  it('keeps legacy candidate/baseline survival summaries equal to the enemy benchmark for weak builds', () => {
    const weak = createEmptyBuild(data.meta.snapshot, 'Weak summary fixture');
    const weakCreature = statted.slice().sort((a, b) => (a.baseStats!.health + a.baseStats!.defense) - (b.baseStats!.health + b.baseStats!.defense))[0]!;
    weak.party[0]!.creatureId = weakCreature.id;
    const res = runOptimization(baseRequest(weak, { moves: movesWith(), candidateMode: 'build' }), data, index);
    expect(res.infeasible).toBe(false);
    expect(res.best.metrics.survivabilityPct).toBe(res.best.benchmarks.enemy.metrics.survivabilityPct);
    expect(res.best.metrics.consistencyPct).toBe(res.best.benchmarks.enemy.metrics.consistencyPct);
    expect(res.baseline.survivabilityPct).toBe(res.baseline.benchmarks.enemy.metrics.survivabilityPct);
    expect(res.best.metrics.survivabilityPct).toBeLessThan(100);
  }, 30000);

  it('avoids unmodeled free picks, flags forced unmodeled traits and inert kept guild targets', () => {
    const unmodeledTrait = data.traits.find((t) => {
      const m = analyzeTrait(t);
      return !m.modeled || m.tier === 'unmodeled';
    });
    if (!unmodeledTrait) throw new Error('Missing unmodeled trait fixture');
    const b = efreetBuild(1);
    b.party[0]!.artifact = { ...b.party[0]!.artifact, tier: 50, extraUpgrade: true };
    b.party[0]!.artifactTraitId = unmodeledTrait.id;
    const free = runOptimization(baseRequest(b, { moves: movesWith('traits'), gearPolicy: 'free' }), data, index);
    expect(free.infeasible).toBe(false);
    expect(free.best.build.party[0]!.artifactTraitId).not.toBe(unmodeledTrait.id);
    expect(free.best.build.party[0]!.artifactTraitId).toBeTruthy();
    expect(free.best.unmodeledPicks).not.toContain(`Artifact Trait (${creature('Wildfire Efreet').name}): ${unmodeledTrait.name}`);

    const forced = runOptimization(baseRequest(b, {
      moves: movesWith('traits'),
      gearPolicy: 'free',
      requiredTraitNames: [unmodeledTrait.name],
    }), data, index);
    expect(forced.infeasible).toBe(false);
    expect(forced.best.build.party.some((s) => s.artifactTraitId === unmodeledTrait.id
      || (s.nether?.enabled && s.nether.traitIds.includes(unmodeledTrait.id)))).toBe(true);
    expect(forced.warnings.some((w) => /Unmodeled effect selected/i.test(w))).toBe(true);
    expect(forced.best.unmodeledPicks.length).toBeGreaterThan(0);

    const bGuild = efreetBuild(1);
    bGuild.guildTargets = { [data.reference.guilds[0]!.id]: 50 };
    const kept = runOptimization(baseRequest(bGuild, { moves: movesWith(), gearPolicy: 'keep' }), data, index);
    expect(kept.best.inertPicks.some((x) => /Guild targets/i.test(x))).toBe(true);
    expect(kept.warnings.some((w) => /Inert pick: Guild targets/i.test(w))).toBe(true);
    const freeGuild = runOptimization(baseRequest(bGuild, { moves: movesWith('cards'), gearPolicy: 'free' }), data, index);
    expect(freeGuild.best.build.guildTargets).toEqual({});
    expect(freeGuild.best.inertPicks.some((x) => /Guild targets/i.test(x))).toBe(false);
  }, 30000);

  it('supports tag-driven archetype pools with readiness metadata', () => {
    const readiness = archetypeReadiness(data, index);
    expect(readiness).toHaveLength(ARCHETYPE_IDS.length);
    for (const id of ['dodge', 'control', 'resurrect'] as const) {
      const res = runOptimization(baseRequest(efreetBuild(1), { candidateMode: `theme:${id}`, moves: movesWith() }), data, index);
      expect(res.infeasible).toBe(false);
      const ready = readiness.find((r) => r.id === id);
      expect(ready).toBeTruthy();
      expect(res.notes.some((n) => n.startsWith(`Candidate pool: ${ready!.label}`))).toBe(true);
      expect(res.best.benchmarks.enemy.metrics).toBeTruthy();
    }
  }, 30000);

  it('honors per-slot locks and returns explicit infeasible states for locked banned creatures', () => {
    const psyId = creatureId(PSYCHIC);
    const source = efreetBuild(3);
    const sorceryId = data.spells.find((sp) => sp.klass === 'Sorcery')!.id;
    source.party = source.party.map((slot, i) => ({
      ...slot,
      fusionId: i <= 1 ? psyId : null,
      artifact: { typeId: 'sword', tier: 1, extraUpgrade: false, statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: null },
      gems: slot.gems.map(() => ({ spellId: sorceryId, tier: 1, propertyIds: [null, null, null] })),
    }));
    const lockedSource = jsonClone(source);
    const res = runOptimization(baseRequest(source, {
      candidateMode: 'custom',
      customPoolIds: ['Wildfire Efreet', 'Volcanic Efreet', 'Frostfire Efreet', PSYCHIC].map(creatureId),
      moves: movesWith('roster', 'fusions', 'artifacts', 'gems'),
      gearPolicy: 'free',
      locks: {
        creature: [true, false, false, true, true, true],
        fusion: [false, true, false, true, true, true],
        gear: [false, false, true, true, true, true],
      },
    }), data, index);
    expect(res.infeasible).toBe(false);
    expect(res.notes.some((n) => /Slot locks:/.test(n))).toBe(true);
    expect(res.best.build.party[0]!.creatureId).toBe(lockedSource.party[0]!.creatureId);
    expect(res.best.build.party[1]!.fusionId).toBe(psyId);
    expect(res.best.build.party[2]!.artifact).toEqual(lockedSource.party[2]!.artifact);
    expect(res.best.build.party[2]!.gems).toEqual(lockedSource.party[2]!.gems);
    expect(res.best.build.party[0]!.artifact.tier).toBe(50);

    const orderSource = efreetBuild(3);
    orderSource.party[0]!.creatureId = psyId;
    const orderRes = runOptimization(baseRequest(orderSource, {
      moves: movesWith('order'),
      locks: { position: [false, false, true, true, true, true] },
    }), data, index);
    expect(orderRes.best.build.party[2]!.creatureId).toBe(orderSource.party[2]!.creatureId);

    const bannedRes = runOptimization(baseRequest(efreetBuild(1), {
      moves: movesWith('roster'),
      locks: { creature: [true, false, false, false, false, false] },
      bannedCreatureNames: ['Wildfire Efreet'],
    }), data, index);
    expect(bannedRes.infeasible).toBe(true);
    expect(bannedRes.infeasibleReason).toMatch(/No candidate satisfies requirements/i);
  }, 40000);

  it('implements free, upgrade and keep gear policies and reports searched fields', () => {
    const source = lowTierLegalBuild(1);
    const sourceFilled = filledSlots(source);
    const buildReq = (gearPolicy: 'free' | 'upgrade' | 'keep') => baseRequest(source, {
      moves: movesWith('artifacts', 'gems', 'relics', 'cards'),
      gearPolicy,
    });
    const free = runOptimization(buildReq('free'), data, index);
    const upgrade = runOptimization(buildReq('upgrade'), data, index);
    const keep = runOptimization(buildReq('keep'), data, index);
    for (const res of [free, upgrade, keep]) {
      expect(res.infeasible).toBe(false);
      legal(res.best.build);
    }
    const freeFilled = filledSlots(free.best.build);
    expect(freeFilled.every((s) => s.artifact.tier === 50 && s.artifact.extraUpgrade)).toBe(true);
    expect(freeFilled.every((s) => s.artifact.statSlots.every(Boolean) && s.artifact.trickSlots.every(Boolean))).toBe(true);
    expect(freeFilled.every((s) => s.artifact.spellSlotId)).toBe(true);
    expect(freeFilled.every((s) => s.gems.every((g) => g.tier === 15 && g.propertyIds.length === 3 && g.propertyIds.every(Boolean)))).toBe(true);
    expect(free.best.build.relics.every((r) => r.rank === 100)).toBe(true);
    expect(Object.values(free.best.build.cardTargets).every((t) => t === 3)).toBe(true);
    expect(Object.values(free.best.build.guildTargets).every((r) => r === 50)).toBe(true);
    const modeledMods = new Set(data.artifactMods.filter((m) => analyzeArtifactMod(m).modeled).map((m) => m.id));
    for (const slot of freeFilled) {
      for (const id of [...slot.artifact.statSlots, ...slot.artifact.trickSlots]) {
        if (id) expect(modeledMods.has(id)).toBe(true);
      }
    }
    const modeledProps = new Set(data.gemProps.filter((p) => analyzeGemProp(p).modeled && !analyzeGemProp(p).classSwap).map((p) => p.id));
    for (const slot of freeFilled) {
      for (const gem of slot.gems) for (const pid of gem.propertyIds) if (pid) expect(modeledProps.has(pid)).toBe(true);
    }
    expect(freeFilled.some((s) => s.artifact.typeId !== 'sword')).toBe(true);

    const upgradeFilled = filledSlots(upgrade.best.build);
    expect(upgradeFilled.every((s) => s.artifact.typeId === 'sword')).toBe(true);
    expect(upgradeFilled.every((s) => s.artifact.tier === 50 && s.artifact.extraUpgrade)).toBe(true);
    expect(upgradeFilled.every((s) => s.artifact.statSlots.every(Boolean) && s.artifact.trickSlots.every(Boolean))).toBe(true);
    expect(upgradeFilled.map((s) => s.gems.map((g) => g.spellId)))
      .toEqual(sourceFilled.map((s) => s.gems.map((g) => g.spellId)));
    expect(upgradeFilled.every((s) => s.gems.every((g) => g.tier === 15 && g.propertyIds.every(Boolean)))).toBe(true);
    expect(upgrade.best.build.relics.map((r) => [r.relicId, r.bearer]))
      .toEqual(source.relics.map((r) => [r.relicId, r.bearer]));
    expect(upgrade.best.build.relics.every((r) => r.rank === 100)).toBe(true);
    expect(upgrade.best.build.cardTargets).toEqual(Object.fromEntries(Object.keys(source.cardTargets).map((id) => [id, 3])));
    expect(Object.keys(upgrade.best.build.guildTargets)).toEqual(Object.keys(source.guildTargets));
    expect(Object.values(upgrade.best.build.guildTargets).every((r) => r === 50)).toBe(true);

    expect(filledSlots(keep.best.build).map((s) => s.artifact)).toEqual(sourceFilled.map((s) => s.artifact));
    expect(filledSlots(keep.best.build).map((s) => s.gems)).toEqual(sourceFilled.map((s) => s.gems));
    expect(keep.best.build.relics).toEqual(source.relics);
    expect(keep.best.build.cardTargets).toEqual(source.cardTargets);
    expect(keep.best.build.guildTargets).toEqual(source.guildTargets);

    expect(free.searchedFields).toEqual(expect.arrayContaining(['Artifact stat material slots', 'Artifact trick material slots', 'Artifact Spell Slot', 'Spell Gem properties', 'Relic identity', 'Card tiers', 'Guild targets']));
    expect(free.notSearchedFields.join(' ')).toMatch(/Nether spell targets/);
    expect(upgrade.searchedFields.join(' ')).toMatch(/Upgrade|upgrade/i);
    expect(upgrade.notSearchedFields.join(' ')).toMatch(/Upgrade existing/);
  }, 30000);

  it('scopes partner fusion pools to same, any or current creatures', () => {
    const wild = creatureId('Wildfire Efreet');
    const allWild = createEmptyBuild(data.meta.snapshot, 'All wildfire');
    allWild.party[0]!.creatureId = wild;
    const customId = [wild];
    const same = runOptimization(baseRequest(allWild, { candidateMode: 'custom', customPoolIds: customId, moves: movesWith('fusions'), partnerPoolScope: 'same' }), data, index);
    const any = runOptimization(baseRequest(allWild, { candidateMode: 'custom', customPoolIds: customId, moves: movesWith('fusions'), partnerPoolScope: 'any' }), data, index);
    const current = runOptimization(baseRequest(allWild, { candidateMode: 'custom', customPoolIds: customId, moves: movesWith('fusions'), partnerPoolScope: 'current' }), data, index);
    expect(same.best.build.party.every((s) => s.fusionId === null)).toBe(true);
    expect(current.best.build.party.every((s) => s.fusionId === null)).toBe(true);
    expect(any.best.build.party.some((s) => s.fusionId && s.fusionId !== wild)).toBe(true);
    expect(any.notes.some((n) => /Partner fusion pool scope: Any creature/.test(n))).toBe(true);
    expect(same.notes.some((n) => /Partner fusion pool scope: Same as pool/.test(n))).toBe(true);
    expect(current.notes.some((n) => /Partner fusion pool scope: Current only/.test(n))).toBe(true);

    const mixed = efreetBuild(2);
    const used = new Set(mixed.party.map((s) => s.creatureId).filter(Boolean) as string[]);
    const curMixed = runOptimization(baseRequest(mixed, {
      candidateMode: 'custom',
      customPoolIds: [creatureId('Wildfire Efreet'), creatureId('Volcanic Efreet'), creatureId(PSYCHIC)],
      moves: movesWith('fusions'),
      partnerPoolScope: 'current',
    }), data, index);
    expect(curMixed.best.build.party.every((s) => !s.fusionId || used.has(s.fusionId))).toBe(true);
  }, 30000);

  it('enforces expanded required/banned constraints and returns explicit infeasible states', () => {
    const banReq = runOptimization(baseRequest(efreetBuild(1), {
      moves: movesWith('roster'),
      requiredCreatureNames: ['Wildfire Efreet'],
      bannedCreatureNames: ['Wildfire Efreet'],
    }), data, index);
    expect(banReq.infeasible).toBe(true);
    expect(banReq.infeasibleReason).toMatch(/No candidate satisfies requirements/i);

    const relicRd = runOptimization(baseRequest(efreetBuild(1), {
      moves: movesWith('relics'),
      acquisition: { hardMaxRd: 30, softCost: false },
      constraints: { requiredRelics: [data.relics[0]!.name] },
    }), data, index);
    expect(relicRd.infeasible).toBe(true);
    expect(relicRd.infeasibleReason).toMatch(/RD 65|No candidate satisfies/i);

    const guildRd = runOptimization(baseRequest(efreetBuild(1), {
      moves: movesWith('cards'),
      acquisition: { hardMaxRd: 240, softCost: false },
      constraints: { requiredGuilds: [data.reference.guilds[0]!.name] },
    }), data, index);
    expect(guildRd.infeasible).toBe(true);

    const emptySpec = runOptimization(baseRequest(efreetBuild(1), {
      specMode: 'choose', allowedSpecIds: [], moves: movesWith(),
    }), data, index);
    expect(emptySpec.infeasible).toBe(true);

    const traitNotOnEfreets = data.traits.find((t) => !efreetBuild(6).party.some((s) => {
      const c = s.creatureId ? index.creatureById.get(s.creatureId) : null;
      return c?.traitId === t.id;
    }) && analyzeTrait(t).modeled);
    if (!traitNotOnEfreets) throw new Error('Missing trait fixture');
    const traitInfeasible = runOptimization(baseRequest(efreetBuild(1), {
      moves: movesWith(), gearPolicy: 'keep', requiredTraitNames: [traitNotOnEfreets.name],
    }), data, index);
    expect(traitInfeasible.infeasible).toBe(true);
    expect(traitInfeasible.infeasibleReason).toMatch(/No candidate satisfies requirements/i);

    const archetypeInfeasible = runOptimization(baseRequest(efreetBuild(2), {
      moves: movesWith(),
      constraints: { requiredArchetypes: ['dodge'] },
    }), data, index);
    expect(archetypeInfeasible.infeasible).toBe(true);

    const dodgeInserted = runOptimization(baseRequest(efreetBuild(1), {
      moves: movesWith('roster'),
      locks: { creature: [false, true, true, true, true, true] },
      constraints: { requiredArchetypes: ['dodge'] },
    }), data, index);
    expect(dodgeInserted.infeasible).toBe(false);
    expect(dodgeInserted.best.build.party.some((s) => {
      const c = s.creatureId ? index.creatureById.get(s.creatureId) : null;
      return !!c && creatureMatchesArchetype(c, 'dodge', index);
    })).toBe(true);

    const spell = data.spells.find((s) => s.klass === 'Sorcery' && s.charges)!;
    const anoint = data.perks.find((p) => p.anointmentEligible && !p.ascension && (p.ranks || 0) > 0)!;
    const dodgeCreature = data.creatures
      .filter((c) => c.baseStats && creatureMatchesArchetype(c, 'dodge', index))
      .sort((a, b) => a.name.localeCompare(b.name))[0]!;
    const richSource = efreetBuild(1);
    richSource.party[1]!.creatureId = dodgeCreature.id;
    const rich = runOptimization(baseRequest(richSource, {
      moves: movesWith('gems', 'artifacts', 'relics', 'cards', 'perks'),
      constraints: {
        requiredSpells: [spell.name],
        requiredArtifactTypes: ['helmet'],
        requiredRelics: [data.relics[1]!.name],
        requiredCards: [data.cards[0]!.family],
        requiredGuilds: [data.reference.guilds[0]!.name],
        requiredPerks: [anoint.name],
        requiredArchetypes: ['dodge'],
        bannedSpells: [data.spells.find((s) => s.id !== spell.id)?.name ?? ''],
        bannedRelics: [data.relics[0]!.name],
        bannedCards: [data.cards[1]!.family],
      },
    }), data, index);
    expect(rich.infeasible).toBe(false);
    legal(rich.best.build);
    expect(rich.best.build.party.some((s) => s.artifact.typeId === 'helmet')).toBe(true);
    expect(rich.best.build.party.some((s) => s.gems.some((g) => g.spellId === spell.id))
      || rich.best.build.party.some((s) => s.artifact.spellSlotId === spell.id)).toBe(true);
    expect(rich.best.build.relics.some((r) => r.relicId === data.relics[1]!.id)).toBe(true);
    expect(rich.best.build.relics.some((r) => r.relicId === data.relics[0]!.id)).toBe(false);
    expect((rich.best.build.cardTargets[data.cards[0]!.id] ?? 0) > 0).toBe(true);
    expect((rich.best.build.guildTargets[data.reference.guilds[0]!.id] ?? 0) > 0).toBe(true);
    expect(rich.best.build.anointments.includes(anoint.id) || (rich.best.build.perkRanks[anoint.id] ?? 0) > 0).toBe(true);
    expect(rich.best.build.party.some((s) => {
      const c = s.creatureId ? index.creatureById.get(s.creatureId) : null;
      const f = s.fusionId ? index.creatureById.get(s.fusionId) : null;
      return (!!c && creatureMatchesArchetype(c, 'dodge', index)) || (!!f && creatureMatchesArchetype(f, 'dodge', index));
    })).toBe(true);

    const cap = runOptimization(baseRequest(lowTierLegalBuild(1), {
      moves: movesWith(), gearPolicy: 'keep', acquisition: { hardMaxRd: null, softCost: false, maxCost: 0 },
    }), data, index);
    expect(cap.infeasible).toBe(true);
    expect(cap.infeasibleReason).toMatch(/No candidate satisfies requirements/i);

    const dedupe = runOptimization(baseRequest(lowTierLegalBuild(2), {
      moves: movesWith('artifacts'), gearPolicy: 'free',
    }), data, index);
    expect(dedupe.infeasible).toBe(false);
    const rows = [dedupe.best, ...dedupe.alternatives];
    expect(rows.length).toBeGreaterThan(1);
    const visible = rows.map((c) => JSON.stringify({
      changes: c.changes,
      score: Math.round(c.score * 1000) / 1000,
      dummy: Math.round(c.benchmarks.dummy.metrics.expectedDamage),
      enemyHp: Math.round(c.benchmarks.enemy.metrics.survivabilityPct),
      control: Math.round(c.benchmarks.enemy.metrics.controlQuality * 100),
    }));
    expect(new Set(visible).size).toBe(visible.length);
    expect(new Set(rows.map((c) => c.signature)).size).toBe(rows.length);
  }, 40000);

  it('exposes no time-budget config field (always max effort)', () => {
    const cfg = defaultOptimizeConfig({ ...DEFAULT_SIM_OPTIONS }, efreetBuild(1), data);
    expect('timeBudgetMs' in (cfg as unknown as Record<string, unknown>)).toBe(false);
    const keys = Object.keys(cfg);
    expect(keys.some((k) => /budget|time/i.test(k) && k !== 'maxCost')).toBe(false);
  });
});

function scoreMetrics(patch: Partial<OptimizerBenchmarkMetrics> = {}): OptimizerBenchmarkMetrics {
  return {
    expectedDamage: 1000, bestDamage: 1000, worstDamage: 800, rawDamage: 1000, overkillDamage: 0,
    ttkTurns: 2, clearTurns: 2, targetHp: 1000, survivabilityPct: 80, worstSurvivabilityPct: 80, worstDeaths: 0,
    consistencyPct: 80, speedScore: 100, damageTaken: 100, healingDone: 0, deaths: 0, enemyHpRemainingPct: 0,
    controlRaw: 4, controlQuality: 1, statusApplications: 2, debuffsApplied: 2, triggersFired: 0, dodges: 0,
    crits: 0, resurrections: 0, minionsSummoned: 0, coveragePct: 50, fusedCount: 0,
    ...patch,
  };
}

describe('optimizer scoring and quality', () => {
  it('scores worst-case survival, penalizes worst-case deaths and sanitizes non-finite damage', () => {
    const baseWeights = { damage: 8, ttk: 5, survivability: 4, consistency: 3, speed: 2, acquisition: 0, control: 3 };
    const common = { dummy: scoreMetrics(), baselineDummy: scoreMetrics(), cost: null, baselineCost: null, softCost: false, level: 100, horizon: 20 };
    const off = computeObjectiveScore({ ...common, weights: baseWeights, enemy: scoreMetrics() });
    const offComp = off.components.find((c) => c.key === 'enemy.worstSurvival')!;
    expect(offComp.weight).toBe(0);
    expect(offComp.contribution).toBe(0);
    const on = computeObjectiveScore({ ...common, weights: { ...baseWeights, worstSurvival: 10 }, enemy: scoreMetrics() });
    expect(on.components.find((c) => c.key === 'enemy.worstSurvival')!.contribution).toBeCloseTo(8, 5);
    expect(on.objectiveScore).toBeGreaterThan(off.objectiveScore);

    const penalty = (worstDeaths: number, worstHp: number) => computeObjectiveScore({
      ...common, weights: { ...baseWeights, worstSurvival: 10 },
      enemy: scoreMetrics({ worstSurvivabilityPct: worstHp, worstDeaths }),
    }).components.find((c) => c.key === 'enemy.worstSurvival')!.quality;
    expect(penalty(0, 100)).toBe(1);
    expect(penalty(1, 100)).toBe(0.5);
    expect(penalty(0, 50)).toBe(0.5);
    expect(penalty(2, 0)).toBe(0);

    const neverDie = { ...baseWeights, damage: 2, ttk: 1, survivability: 8, consistency: 4, speed: 1, control: 6, worstSurvival: 10 };
    const compute = (
      patch: { dummy?: Partial<OptimizerBenchmarkMetrics>; enemy?: Partial<OptimizerBenchmarkMetrics> },
      objective?: 'clear' | 'no-loss' | 'survival',
    ) => computeObjectiveScore({
      ...common,
      weights: neverDie,
      dummy: scoreMetrics(patch.dummy),
      enemy: scoreMetrics(patch.enemy),
      objective,
    });
    const safe = compute({
      dummy: { expectedDamage: 1000 },
      enemy: { survivabilityPct: 90, worstSurvivabilityPct: 80, worstDeaths: 0, deaths: 0, controlQuality: 1, consistencyPct: 80 },
    });
    const glass = compute({
      dummy: { expectedDamage: 1e30 },
      enemy: { survivabilityPct: 0, worstSurvivabilityPct: 0, worstDeaths: 6, deaths: 6, controlQuality: 0, consistencyPct: 0, ttkTurns: 1 },
    });
    expect(glass.components.find((c) => c.key === 'dummy.damage')!.quality).toBe(12);
    expect(Number.isFinite(glass.objectiveScore)).toBe(true);
    expect(safe.objectiveScore).toBeGreaterThan(glass.objectiveScore);

    const glassNoLoss = compute({
      dummy: { expectedDamage: 1e30 },
      enemy: { survivabilityPct: 0, worstSurvivabilityPct: 0, worstDeaths: 6, deaths: 6, controlQuality: 0, consistencyPct: 0, ttkTurns: 1 },
    }, 'no-loss');
    const safeNoLoss = compute({
      dummy: { expectedDamage: 1000 },
      enemy: { survivabilityPct: 90, worstSurvivabilityPct: 80, worstDeaths: 0, deaths: 0, controlQuality: 1, consistencyPct: 80 },
    }, 'no-loss');
    expect(glassNoLoss.components.find((c) => c.key === 'dummy.damage')!.quality).toBe(0);
    expect(safeNoLoss.objectiveScore).toBeGreaterThan(glassNoLoss.objectiveScore);
    const nonFinite = compute({ dummy: { expectedDamage: Number.POSITIVE_INFINITY } });
    expect(nonFinite.components.find((c) => c.key === 'dummy.damage')!.quality).toBe(0);
    expect(Number.isFinite(nonFinite.objectiveScore)).toBe(true);
  });

  it('uses a small default fusion tie-break and keeps other policies pure', () => {
    expect(FUSION_POLICY_COEFFICIENTS.preferPerFusedSlot).toBeGreaterThan(0);
    expect(FUSION_POLICY_COEFFICIENTS.preferPerFusedSlot).toBeLessThanOrEqual(0.1);
    expect(FUSION_POLICY_COEFFICIENTS.preferPerPreservedExistingPair).toBeGreaterThan(0);
    expect(FUSION_POLICY_COEFFICIENTS.preferPerPreservedExistingPair).toBeLessThanOrEqual(0.05);
    const wildfire = creatureId('Wildfire Efreet');
    const psychic = creatureId(PSYCHIC);
    const build = createEmptyBuild(data.meta.snapshot, 'Single slot fusion policy');
    build.party[0]!.creatureId = wildfire;
    const reqBase = baseRequest(build, {
      candidateMode: 'custom',
      customPoolIds: [wildfire, psychic],
      moves: movesWith('fusions'),
      gearPolicy: 'keep',
    });
    const prefer = runOptimization({ ...reqBase, fusionPolicy: 'prefer' }, data, index);
    expect(prefer.infeasible).toBe(false);
    expect(prefer.best.build.party[0]!.creatureId).toBe(wildfire);
    expect(prefer.best.build.party[0]!.fusionId).toBe(psychic);
    expect(prefer.best.metrics.fusedCount).toBe(1);
    expect(prefer.best.score - (prefer.best.metrics.objectiveScore ?? 0))
      .toBeCloseTo(FUSION_POLICY_COEFFICIENTS.preferPerFusedSlot, 5);
    expect(prefer.notes.some((n) => n.includes(`${FUSION_POLICY_COEFFICIENTS.preferPerFusedSlot}`))).toBe(true);
    const any = runOptimization({ ...reqBase, fusionPolicy: 'any' }, data, index);
    expect(any.infeasible).toBe(false);
    expect(any.best.score).toBeCloseTo(any.best.metrics.objectiveScore ?? 0, 6);
  }, 30000);

  it('exposes four parallel search variants and runs single variants deterministically', () => {
    expect(OPTIMIZER_VARIANTS.map((v) => v.id)).toEqual(['balanced', 'fusion', 'roster', 'gear']);
    expect(new Set(OPTIMIZER_VARIANTS.map((v) => v.label)).size).toBe(4);
    const wildfire = creatureId('Wildfire Efreet');
    const build = createEmptyBuild(data.meta.snapshot, 'Variant fixture');
    build.party[0]!.creatureId = wildfire;
    const req = baseRequest(build, {
      candidateMode: 'custom', customPoolIds: [wildfire], moves: movesWith('fusions'), gearPolicy: 'keep',
    });
    const gears = runOptimizationVariant(req, data, index, 'gear');
    expect(gears.infeasible).toBe(false);
    expect(gears.best.build.party[0]!.creatureId).toBe(wildfire);
    const fusion = runOptimizationVariant(req, data, index, 'fusion');
    expect(fusion.best.build.party[0]!.creatureId).toBe(wildfire);
  }, 30000);

  it('benchmark fixture: default search finds a legal fused build and improves over the source build', () => {
    const names = ['Wildfire Efreet', 'Volcanic Efreet', 'Frostfire Efreet', 'Ashbone Efreet', 'Dreadful Efreet', 'Obsidian Efreet', PSYCHIC, 'Crazed Leper'];
    const res = runOptimization(baseRequest(efreetBuild(6), {
      candidateMode: 'custom',
      customPoolIds: names.map((n) => creature(n).id),
      moves: movesWith('roster', 'fusions', 'order'),
    }), data, index);
    expect(res.infeasible).toBe(false);
    const objective = res.best.metrics.objectiveScore ?? 0;
    expect(objective).toBeGreaterThan(0);
    expect(objective).toBeLessThan(150);
    expect(res.best.benchmarks.dummy.metrics.expectedDamage).toBeGreaterThan(res.baseline.expectedDamage);
    expect(res.best.metrics.fusedCount).toBeGreaterThanOrEqual(4);
    expect(res.best.score - objective).toBeGreaterThanOrEqual(0);
    expect(res.best.score - objective).toBeLessThanOrEqual(FUSION_POLICY_COEFFICIENTS.preferPerFusedSlot * 6 + 1e-6);
    legal(res.best.build);
    expect(res.alternatives.length).toBeGreaterThanOrEqual(1);
  }, 30000);
});

describe('optimizer signature creatures', () => {
  const ANIMATUS = creatureId('Animatus');
  const AEGIS = creatureId('Aegis Angel');
  const SMOKE = creatureId('Smoke Devil');
  const ASURA = creatureId('Asura Blooddrinker');
  function animatorBuild(slots: (string | null)[], fusions: (string | null)[] = []): Build {
    const build = createEmptyBuild(data.meta.snapshot, 'Animator signature fixture');
    build.specializationId = 'spec:animator';
    build.party = build.party.map((slot, i) => ({
      ...slot, creatureId: slots[i] ?? null, fusionId: fusions[i] ?? null,
    }));
    return build;
  }
  function animatusCount(build: Build): number {
    return build.party.reduce((n, slot) => n + (slot.creatureId === ANIMATUS ? 1 : 0) + (slot.fusionId === ANIMATUS ? 1 : 0), 0);
  }

  it('repairs duplicate Animatus in the source party and illegal locked Nether blueprint content', () => {
    const source = animatorBuild([ANIMATUS, ANIMATUS], [null, AEGIS]);
    const progress: unknown[] = [];
    const result = runOptimization(baseRequest(source, { moves: movesWith() }), data, index, (frame) => progress.push(frame));
    expect(result.infeasible).toBe(false);
    const candidates = [result.best, ...result.alternatives];
    expect(candidates.length).toBeGreaterThan(0);
    for (const candidate of candidates) {
      expect(animatusCount(candidate.build)).toBeLessThanOrEqual(1);
      legal(candidate.build);
    }
    expect(animatusCount(result.best.build)).toBe(1);
    expect(result.best.build.party[1]!.creatureId).not.toBe(ANIMATUS);
    expect(filledSlots(result.best.build)).toHaveLength(2);
    expect(progress.length).toBeGreaterThan(0);
    for (const frame of progress) {
      expect(Object.keys(frame as Record<string, unknown>).every((key) => ['phase', 'pct', 'detail'].includes(key))).toBe(true);
      expect(JSON.stringify(frame)).not.toMatch(/creature:animatus/);
    }

    const blueprint = animatorBuild([ANIMATUS, AEGIS]);
    blueprint.party[0]!.artifact.tier = 1;
    blueprint.party[0]!.nether = {
      enabled: true, rarity: 20,
      traitIds: [data.traits[0]!.id, null, null],
      spellIds: [data.spells[0]!.id, null, null],
      extraGemSlots: 2,
      note: 'locked blueprint',
    };
    const repaired = runOptimization(baseRequest(blueprint, { moves: movesWith() }), data, index);
    expect(repaired.infeasible).toBe(false);
    legal(repaired.best.build);
    expect(repaired.best.build.party.every((slot) => !slot.nether.enabled
      && slot.nether.traitIds.every((id) => id == null)
      && slot.nether.spellIds.every((id) => id == null)
      && slot.nether.extraGemSlots === 0)).toBe(true);
  }, 30000);

  it('auto-inserts the signature creature, respects an existing fusion partner and never duplicates it in search', () => {
    const absent = animatorBuild([AEGIS]);
    const inserted = runOptimization(baseRequest(absent, { moves: movesWith() }), data, index);
    expect(inserted.infeasible).toBe(false);
    expect(animatusCount(inserted.best.build)).toBe(1);
    expect(inserted.best.build.party[1]!.creatureId).toBe(ANIMATUS);
    legal(inserted.best.build);

    const asPartner = animatorBuild([AEGIS], [ANIMATUS]);
    const already = runOptimization(baseRequest(asPartner, { moves: movesWith() }), data, index);
    expect(already.infeasible).toBe(false);
    expect(animatusCount(already.best.build)).toBe(1);
    expect(already.best.build.party[0]!.fusionId).toBe(ANIMATUS);
    expect(already.best.build.party.every((slot, i) => i === 0 || slot.creatureId === null)).toBe(true);
    legal(already.best.build);

    const source = animatorBuild([ANIMATUS, SMOKE, ASURA]);
    const searched = runOptimization(baseRequest(source, { moves: movesWith('roster', 'fusions') }), data, index);
    expect(searched.infeasible).toBe(false);
    for (const candidate of [searched.best, ...searched.alternatives]) {
      expect(animatusCount(candidate.build)).toBeLessThanOrEqual(1);
      legal(candidate.build);
    }
  }, 30000);
});

describe('optimizer made-build comparison and Save & Compare output', () => {
  it('lists made-build choices and compares candidate vs made build with raw snapshot metrics', () => {
    const source = efreetBuild(2);
    const saved = { ...efreetBuild(2), id: 'saved_1', name: 'Saved variant' };
    const opts = madeBuildOptions(source, [source, saved], data);
    expect(opts[0]!.group).toBe('original');
    expect(opts[0]!.build.name).toBe(source.name);
    expect(opts.some((o) => o.group === 'saved' && o.key === 'saved:saved_1')).toBe(true);
    for (const rec of data.sharedBuilds.builds) {
      expect(opts.some((o) => o.group === 'shared' && o.sharedRecordId === rec.id)).toBe(true);
    }

    const made = createEmptyBuild(data.meta.snapshot, 'Weak empty made build');
    const req = baseRequest(source, { moves: movesWith() });
    const result = runOptimization(req, data, index);
    const comparison = evaluateMadeBuildComparison({
      candidateBuild: result.best.build,
      madeBuild: made,
      candidateName: 'Optimized copy',
      madeName: 'Weak made build',
      dummyOptions: result.dummyBenchmarkOptions,
      enemyOptions: result.enemyBenchmarkOptions,
      data,
      index,
    });
    expect(comparison.dummy.label).toBe('Training Dummy benchmark');
    expect(comparison.enemy.label).toBe('Enemy attack benchmark');
    expect(comparison.dummy.compactRows.length).toBeGreaterThan(0);
    expect(comparison.dummy.compactRows.some((r) => r.candidateText.length > 0 && r.madeText.length > 0)).toBe(true);
    expect(comparison.dummy.rows.find((r) => r.key === 'exp')?.candidateRaw).toBe(comparison.dummy.candidate.expected.totalDamage);
    expect(comparison.dummy.rows.find((r) => r.key === 'exp')?.madeRaw).toBe(comparison.dummy.made.expected.totalDamage);
    expect(comparison.verdict.winner).toBe('candidate');
    expect(comparison.verdict.text).toMatch(/Optimized copy leads/);
    expect(comparison.verdict.candidateLeads).toBeGreaterThan(0);
  }, 30000);

  it('builds unique optimized copies with notes and Save & Compare URLs carrying exactly two builds', () => {
    const source = efreetBuild(2);
    const req = baseRequest(source, {
      sim: { ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 7, scenario: 'dummy', gearMode: 'max' },
      goals: { ...DEFAULT_GOALS, control: 4 },
      moves: movesWith('artifacts'),
    });
    const result = runOptimization(req, data, index);
    const existingNames = [`${source.name} · Optimized`];
    const copy = buildOptimizedCopy({
      candidate: result.best,
      request: req,
      result,
      fusionPolicy: 'prefer',
      presetLabel: 'Balanced',
      movesSummary: 'Artifacts',
      poolLabel: 'Current build',
      existingNames,
      data,
      index,
    });
    expect(copy.name).toBe(`${source.name} · Optimized (2)`);
    expect(copy.notes).toMatch(/Optimizer notes:/);
    expect(copy.notes).toMatch(/dual benchmark scoring/i);
    expect(copy.notes).toMatch(/7 turns/);
    expect(copy.notes).toMatch(/Coverage \(never scored\): clauses exact/i);
    expect(copy.notes).toMatch(/Optimizer notes:\n- Candidate pool:/);
    expect(copy.notes).not.toMatch(/dropped|archive/i);
    expect(copy.notes).toContain('control 4');
    expect(copy.id).toBe(source.id);

    const made = madeBuildOptions(source, [], data)[0]!;
    const nav = buildSaveAndCompareNavigation({ optimizedCopy: copy, made, result });
    expect(nav.embedded).toHaveLength(2);
    expect(nav.picks).toEqual(['mine:embed_0', 'mine:embed_1']);
    expect(nav.path.startsWith('/compare?')).toBe(true);
    const parsed = parseCompareShareLocation(nav.path, data, index);
    expect(parsed.picks).toEqual(['mine:embed_0', 'mine:embed_1']);
    expect(parsed.embeddedBuilds).toHaveLength(2);
    expect(parsed.embeddedBuilds[0]!.name).toBe(copy.name);
    expect(parsed.embeddedBuilds[1]!.name).toBe(source.name);
    expect(parsed.settings).toBeTruthy();
    expect(parsed.settings?.level).toBe(100);
    expect(parsed.settings?.horizon).toBe(7);
    expect(parsed.settings?.gearMode).toBe('max');
    expect(parsed.settings?.scenario).toBe('custom');
    expect(parsed.settings?.encounter?.label).toBe('Enemy attack benchmark');
    expect(parsed.scenarioSet?.mode).toBe('auto');
    expect(parsed.scenarioSet?.picks).toEqual([{ kind: 'dummy' }, { kind: 'enemy-attack' }]);

    const navWithSet = buildSaveAndCompareNavigation({ optimizedCopy: copy, made, result, data, index });
    expect(navWithSet.scenarioSet.mode).toBe('auto');
    expect(navWithSet.scenarioSet.picks[0]).toEqual({ kind: 'current' });
    expect(navWithSet.scenarioSet.picks.map((p) => (p.kind === 'library' ? `library:${p.id}` : p.kind))).toEqual([
      'current', 'dummy', 'library:master:efreet',
    ]);
    expect(navWithSet.path).toContain('set=');
    const parsedWithSet = parseCompareShareLocation(navWithSet.path, data, index);
    expect(parsedWithSet.scenarioSet).toEqual(navWithSet.scenarioSet);
    expect(parsedWithSet.hasScenarioSetParam).toBe(true);
  }, 30000);
});

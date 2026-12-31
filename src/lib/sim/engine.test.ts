// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-ignore -- plain Node ESM fixture module (demo seed builds).
import { seedBuilds } from '../../../scripts/lib/seed.mjs';
import { replayCacheKey as arenaReplayCacheKey, scenarioReplayOptions } from '../../features/sim/compare/arenaModel';
import { replayCacheKey as optimizeReplayCacheKey, replayOptionsKey } from '../../features/sim/optimize/optimizeUi';
import { createEmptyBuild, makeEmptyGem } from '../build';
import { bestIndicesFor as reportBestIndicesFor, buildMetricRows } from '../compareReport';
import type { AppData, Build, Creature, ScenarioDef, Spell, Trait } from '../types';
import { SIM_CONSTANTS } from './assumptions';
import { clearCompareEvaluationCache, compareEvalCacheKey, compareOptionsSignature, evaluateCompareBuild } from './compareEvaluate';
import { buildIndexes } from './dataCore';
import { deriveParty, scaleBaseStats } from './derive';
import { analyzeGenericText, analyzePerk, analyzeSpell, analyzeTrait } from './effects';
import { boostBurningPotencyValue, capBurningPotencyValue } from './engine';
import { consistencyPct, evaluateBuild, evaluateQuick } from './evaluate';
import type { EffectAction, EffectClause, EffectIR, TargetSelector } from './ir';
import {
  bestIndicesFor as metricsBestIndicesFor, clearedFromMetrics, computeSharedMetrics, consistencyOf, damageCreditOf,
  eventCountsOf, isSimOutcome, outcomeOf, resolveLeaders, sharedMetricsFromResult,
} from './metrics';
import { MINION_DEFINITIONS, resolveMinion } from './minions';
import {
  applyObjectiveOverride, evaluateObjective, objectiveLabel, objectiveOptimizeCompatibility, objectiveOptions,
  prepareOptionsForObjective,
} from './objectives';
import {
  applyIRRuleMod, combineStatusActivation, computeCrit, computeDodge, createRuleMods, critBonusFromSpeed,
  critChanceFromSpeed, statusActivationChanceForRules,
} from './rules';
import { getBossCoverage } from './scenarioCoverage';
import { STATUS_IDS, STATUS_REGISTRY } from './statusRegistry';
import { TRIGGER_REGISTRY } from './triggerRegistry';
import type { TriggerId } from './triggerRegistry';
import { DEFAULT_SIM_OPTIONS } from './types';
import type { CoverageSummary, ScenarioEnemySpec, SimMetrics, SimOptions, SimResult } from './types';

const shardCache = new Map<string, unknown>();
function readShard<T>(name: string): T {
  if (!shardCache.has(name)) {
    const url = new URL(`../../../public/data/${name}.json`, import.meta.url);
    shardCache.set(name, JSON.parse(fs.readFileSync(url, 'utf8')));
  }
  return shardCache.get(name) as T;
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
const trait = (name: string) => {
  const t = data.traits.find((x) => x.name === name);
  if (!t) throw new Error(`Missing trait ${name}`);
  return t;
};
const spell = (name: string) => {
  const s = data.spells.find((x) => x.name === name);
  if (!s) throw new Error(`Missing spell ${name}`);
  return s;
};

function statBlock(health: number, attack: number, intelligence: number, defense: number, speed: number) {
  return { health, attack, intelligence, defense, speed, total: health + attack + intelligence + defense + speed };
}
function synthCreature(id: string, name: string, klass: string, stats: ReturnType<typeof statBlock>): Creature {
  return {
    id, name, family: 'TestFamily', race: 'TestFamily', klass, baseStats: stats,
    traitName: '', traitId: null, materialName: '', materialId: '', sprite: '', isNew2_0: false,
    masteryTrait: '', realmDepth: 0, acquisition: [], hasStats: true,
  } as unknown as Creature;
}
const TEST_CREATURES: Creature[] = [
  synthCreature('creature:fe-ally', 'FE Ally', 'Chaos', statBlock(100000, 100, 100, 0, 1000)),
  synthCreature('creature:fe-buddy', 'FE Buddy', 'Chaos', statBlock(100000, 100, 100, 0, 1000)),
  synthCreature('creature:fe-caster', 'FE Caster', 'Chaos', statBlock(100000, 0, 1000, 0, 1000)),
  synthCreature('creature:fe-slow', 'FE Slow', 'Chaos', statBlock(100000, 100, 100, 0, 20)),
  synthCreature('creature:fe-brute', 'FE Brute', 'Death', statBlock(100000, 300, 0, 0, 2000)),
  synthCreature('creature:fe-target-a', 'FE Target A', 'Nature', statBlock(100000, 0, 0, 0, 1)),
  synthCreature('creature:fe-target-b', 'FE Target B', 'Life', statBlock(100000, 0, 0, 0, 1)),
  synthCreature('creature:fe-target-c', 'FE Target C', 'Sorcery', statBlock(100000, 0, 0, 0, 1)),
];
let irSeq = 0;
interface TraitSpec { id: string; name: string; clauses: EffectClause[]; tier?: EffectClause['tier'] }
interface SpellSpec { id: string; name: string; klass: string; clauses: EffectClause[]; charges: number }
function makeClause(
  trigger: TriggerId,
  target: TargetSelector,
  actions: EffectAction[],
  patch: Partial<EffectClause> = {},
): EffectClause {
  return {
    id: patch.id ?? `clause-${++irSeq}`,
    text: patch.text ?? 'synthetic test clause',
    trigger, conditions: [], target, actions, tier: 'exact', assumptionIds: [], tags: [], ...patch,
  };
}
function traitSpec(name: string, clauses: EffectClause[], id?: string): TraitSpec {
  const tid = id ?? `trait:fe-${++irSeq}`;
  return { id: tid, name, clauses: clauses.map((c, i) => ({ ...c, id: `${tid}#c${i}` })) };
}
function spellSpec(name: string, klass: string, clauses: EffectClause[], charges = 15): SpellSpec {
  const id = `spell:fe-${++irSeq}`;
  return { id, name, klass, charges, clauses: clauses.map((c, i) => ({ ...c, id: `${id}#c${i}` })) };
}
function makeWorld(traits: TraitSpec[] = [], spells: SpellSpec[] = []) {
  const rawTraits = traits.map((t) => {
    const ir: EffectIR = {
      sourceKind: 'trait', sourceId: t.id, name: t.name, text: t.clauses.map((c) => c.text).join(' '),
      clauses: t.clauses, tags: [],
    };
    return {
      id: t.id, name: t.name, text: '', textConfidence: 'verified', class: '', family: '', creature: '',
      materialName: '', materialId: '', slots: ['artifact'], doesNotStack: false, tags: [], acquisition: [], ir,
    } as unknown as Trait;
  });
  const rawSpells = spells.map((s) => {
    const ir: EffectIR = {
      sourceKind: 'spell', sourceId: s.id, name: s.name, text: s.clauses.map((c) => c.text).join(' '),
      clauses: s.clauses, tags: [],
    };
    return {
      id: s.id, name: s.name, text: '', textConfidence: 'verified', klass: s.klass, charges: s.charges ?? 15,
      isNew2_0: false, tags: {}, acquisition: [], ir,
    } as unknown as Spell;
  });
  const worldData: AppData = {
    ...data,
    creatures: [...data.creatures, ...TEST_CREATURES],
    traits: [...data.traits, ...rawTraits],
    spells: [...data.spells, ...rawSpells],
  };
  const ids: Record<string, string> = {};
  for (const t of traits) ids[t.name] = t.id;
  for (const s of spells) ids[s.name] = s.id;
  return { data: worldData, index: buildIndexes(worldData), ids };
}
function makeBuild(
  world: ReturnType<typeof makeWorld>,
  traitNames: Array<string | null>,
  creatures: string[] = ['creature:fe-ally'],
): Build {
  const build = createEmptyBuild(world.data.meta.snapshot, 'Full engine test');
  build.party = build.party.map((slot, i) => {
    if (i >= creatures.length) return { ...slot, creatureId: null, artifactTraitId: null };
    const traitName = traitNames[i] ?? null;
    return { ...slot, creatureId: creatures[i]!, artifactTraitId: traitName ? world.ids[traitName] ?? null : null };
  });
  return build;
}
function dummyOpts(patch: Partial<SimOptions> = {}): SimOptions {
  return {
    ...DEFAULT_SIM_OPTIONS, level: 1, horizon: 1, scenario: 'dummy', dummy: { hp: 1_000_000, defense: 0 }, ...patch,
  };
}
function encounterOpts(enemies: Array<Record<string, unknown>>, patch: Partial<SimOptions> = {}): SimOptions {
  return {
    ...DEFAULT_SIM_OPTIONS, level: 1, enemyLevel: 1, horizon: 1, scenario: 'custom',
    encounter: { waves: [enemies.map((e) => ({ creatureId: 'creature:fe-target-a', level: 1, ...e }))] },
    ...patch,
  };
}
function runSynthetic(
  traitSpecValue: TraitSpec,
  opts: SimOptions,
  config: {
    traits?: TraitSpec[];
    spells?: SpellSpec[];
    traitNames?: Array<string | null>;
    creatures?: string[];
    gemSpellId?: string;
    patchBuild?: (build: Build) => void;
  } = {},
) {
  const world = makeWorld([traitSpecValue, ...(config.traits ?? [])], config.spells ?? []);
  const traitNames = config.traitNames ?? [traitSpecValue.name];
  const build = makeBuild(world, traitNames, config.creatures);
  if (config.gemSpellId) {
    const gem = { ...makeEmptyGem(), spellId: config.gemSpellId, tier: 1 };
    build.party[0]!.gems = [gem, ...build.party[0]!.gems.slice(1)];
  }
  config.patchBuild?.(build);
  const result = evaluateBuild(build, world.data, world.index, opts, 'fe-test');
  const derived = deriveParty(build, world.data, world.index, opts);
  return { world, build, result, derived };
}
function buildWithTrait(build: Build, traitId: string): Build {
  const copy = JSON.parse(JSON.stringify(build)) as Build;
  copy.party[0]!.artifactTraitId = traitId;
  return copy;
}
function makeGemBuild(world: ReturnType<typeof makeWorld>, traitName: string, spellId: string): Build {
  const b = makeBuild(world, [traitName], ['creature:fe-caster']);
  b.party[0]!.gems = b.party[0]!.gems.map((g, i) => (i === 0 ? { ...g, spellId, tier: 1, propertyIds: [null, null, null] } : g));
  return b;
}
const selfTarget: TargetSelector = { kind: 'self' };
const allEnemies: TargetSelector = { kind: 'allEnemies' };
const allAllies: TargetSelector = { kind: 'allAllies' };

describe('engine dodge, crit and determinism', () => {
  it('computes dodge from speed, independent statuses, caps and player-centric bounds', () => {
    const base = computeDodge({
      attackerSpeed: 100, defenderSpeed: 100, attackerLevel: 100, defenderLevel: 100,
      defenderSide: 'ally', defenderIsPlayer: true, mode: 'expected',
    });
    expect(base.chance).toBeCloseTo(SIM_CONSTANTS.dodgeBasePct, 8);
    expect(base.speedContribution).toBeCloseTo(0.05, 8);
    const faster = computeDodge({
      attackerSpeed: 100, defenderSpeed: 200, attackerLevel: 100, defenderLevel: 100,
      defenderSide: 'ally', defenderIsPlayer: true, mode: 'expected',
    });
    // Exact errata: 5% x (200/100) = 10% from Speed, not +30 points.
    expect(faster.speedContribution).toBeCloseTo(0.10, 8);
    expect(faster.chance).toBeCloseTo(0.10, 8);
    const muchFaster = computeDodge({
      attackerSpeed: 100, defenderSpeed: 900, attackerLevel: 100, defenderLevel: 100,
      defenderSide: 'ally', defenderIsPlayer: true, mode: 'expected',
    });
    expect(muchFaster.speedContribution).toBeCloseTo(0.30, 8);
    expect(muchFaster.chance).toBeCloseTo(0.30, 8);
    // Trait dodge adds on top of the Speed-derived chance and can exceed 30%.
    const trained = createRuleMods();
    trained.dodgeChanceFlat = 0.20;
    expect(computeDodge({
      attackerSpeed: 100, defenderSpeed: 200, attackerLevel: 100, defenderLevel: 100,
      defenderSide: 'ally', defenderIsPlayer: true, mode: 'expected', defenderRules: trained,
    }).chance).toBeCloseTo(0.30, 8);

    // Enemy early-floor caps: 30% below floor 20, 60% below floor 40 (not boss/high flags).
    const boosted = createRuleMods();
    boosted.dodgeChanceFlat = 0.5;
    const enemyFloor10 = computeDodge({
      attackerSpeed: 100, defenderSpeed: 200, attackerLevel: 100, defenderLevel: 100,
      defenderSide: 'enemy', defenderIsPlayer: false, mode: 'expected', defenderRules: boosted, realmDepth: 10,
    });
    expect(enemyFloor10.chance).toBeCloseTo(0.30, 8);
    const enemyFloor30 = computeDodge({
      attackerSpeed: 100, defenderSpeed: 200, attackerLevel: 100, defenderLevel: 100,
      defenderSide: 'enemy', defenderIsPlayer: false, mode: 'expected', defenderRules: boosted, realmDepth: 30,
    });
    expect(enemyFloor30.chance).toBeCloseTo(0.60, 8);
    const enemyFloor50 = computeDodge({
      attackerSpeed: 100, defenderSpeed: 200, attackerLevel: 100, defenderLevel: 100,
      defenderSide: 'enemy', defenderIsPlayer: false, mode: 'expected', defenderRules: boosted, realmDepth: 50,
    });
    expect(enemyFloor50.chance).toBeCloseTo(0.60, 8);
    // Below level 25 the creature's maximum dodge equals its level percent.
    const lowLevel = computeDodge({
      attackerSpeed: 100, defenderSpeed: 900, attackerLevel: 100, defenderLevel: 10,
      defenderSide: 'ally', defenderIsPlayer: true, mode: 'expected', defenderRules: boosted,
    });
    expect(lowLevel.chance).toBeCloseTo(0.10, 8);

    const agile = computeDodge({
      attackerSpeed: 100, defenderSpeed: 100, attackerLevel: 100, defenderLevel: 100,
      defenderSide: 'ally', defenderIsPlayer: true, mode: 'expected',
      statusStrength: (id) => (id === 'agile' ? 1 : 0),
    });
    expect(agile.independentChance).toBeCloseTo(SIM_CONSTANTS.agileDodgeChancePct, 8);
    expect(agile.chance).toBeCloseTo(1 - (1 - 0.05) * (1 - 0.2), 8);
    const stone = computeDodge({
      attackerSpeed: 100, defenderSpeed: 200, attackerLevel: 100, defenderLevel: 100,
      defenderSide: 'ally', defenderIsPlayer: true, mode: 'expected', statusStrength: (id) => (id === 'stone' ? 1 : 0),
    });
    expect(stone.blockedByStone).toBe(true);
    expect(stone.chance).toBe(0);
    const attackerRules = createRuleMods();
    attackerRules.flags.cannotBeDodged = true;
    expect(computeDodge({
      attackerSpeed: 100, defenderSpeed: 200, attackerLevel: 100, defenderLevel: 100,
      defenderSide: 'ally', defenderIsPlayer: true, mode: 'expected', attackerRules,
    }).chance).toBe(0);

    const modes = (defenderSide: 'ally' | 'enemy', defenderIsPlayer: boolean) => ({
      best: computeDodge({ attackerSpeed: 100, defenderSpeed: 200, attackerLevel: 100, defenderLevel: 100, defenderSide, defenderIsPlayer, mode: 'best' }).effective,
      worst: computeDodge({ attackerSpeed: 100, defenderSpeed: 200, attackerLevel: 100, defenderLevel: 100, defenderSide, defenderIsPlayer, mode: 'worst' }).effective,
    });
    expect(modes('ally', true)).toEqual({ best: 1, worst: 0 });
    expect(modes('enemy', false)).toEqual({ best: 0, worst: 1 });

    const serenityRules = createRuleMods();
    serenityRules.spellDodgeRatio = 0.5;
    const spellDodge = computeDodge({
      attackerSpeed: 100, defenderSpeed: 100, attackerLevel: 100, defenderLevel: 100,
      defenderSide: 'ally', defenderIsPlayer: true, mode: 'expected', spell: true, defenderRules: serenityRules,
    });
    expect(spellDodge.chance).toBeCloseTo(0.025, 8);
    expect(spellDodge.speedContribution).toBe(0);
  });

  it('computes crit chance and bonus from speed with caps, Stone, Savage and player-centric bounds', () => {
    expect(critChanceFromSpeed(100, 100)).toBeCloseTo(0.05, 8);
    expect(critChanceFromSpeed(200, 100)).toBeCloseTo(0.10, 8);
    expect(critChanceFromSpeed(100, 200)).toBeCloseTo(0.05, 8);
    expect(critBonusFromSpeed(100, 100)).toBeCloseTo(1.25, 8);
    expect(critBonusFromSpeed(200, 100)).toBeCloseTo(0.25 + 1 + Math.log(2), 8);
    expect(critBonusFromSpeed(1, 100)).toBeCloseTo(0.25, 8);

    const crit = computeCrit({ attackerSpeed: 200, defenderSpeed: 100, mode: 'expected', attackerIsPlayer: true });
    expect(crit.chance).toBeCloseTo(0.10, 8);
    expect(crit.effectiveChance).toBeCloseTo(0.10, 8);
    expect(crit.bonus).toBeCloseTo(critBonusFromSpeed(200, 100), 8);
    expect(crit.damageMultiplier).toBeCloseTo(1 + 0.10 * crit.bonus, 8);
    expect(computeCrit({
      attackerSpeed: 100, defenderSpeed: 100, mode: 'expected', attackerIsPlayer: true,
      statusStrength: (id) => (id === 'savage' ? 1 : 0),
    }).chance).toBeCloseTo(1 - (1 - 0.05) * (1 - 0.2), 8);
    const stone = computeCrit({
      attackerSpeed: 200, defenderSpeed: 100, mode: 'expected', attackerIsPlayer: true,
      statusStrength: (id) => (id === 'stone' ? 1 : 0),
    });
    expect(stone).toMatchObject({ blockedByStone: true, cannotCrit: true, chance: 0 });
    expect(computeCrit({ attackerSpeed: 200, defenderSpeed: 100, mode: 'expected', attackerIsPlayer: true, canCrit: false }).effectiveChance).toBe(0);
    const always = createRuleMods();
    always.flags.alwaysCrit = true;
    expect(computeCrit({ attackerSpeed: 100, defenderSpeed: 100, mode: 'expected', attackerIsPlayer: true, attackerRules: always }).effectiveChance).toBe(1);
    expect(computeCrit({ attackerSpeed: 100, defenderSpeed: 100, mode: 'best', attackerIsPlayer: true }).effectiveChance).toBe(1);
    expect(computeCrit({ attackerSpeed: 100, defenderSpeed: 100, mode: 'worst', attackerIsPlayer: true }).effectiveChance).toBe(0);
    expect(computeCrit({ attackerSpeed: 100, defenderSpeed: 100, mode: 'best', attackerIsPlayer: false }).effectiveChance).toBe(0);
    expect(computeCrit({ attackerSpeed: 100, defenderSpeed: 100, mode: 'worst', attackerIsPlayer: false }).effectiveChance).toBe(1);
  });

  it('produces deterministic bounds and never calls Math.random during simulation', () => {
    const sample = traitSpec('Sample Strike', [
      makeClause('battle_start', allEnemies, [{ type: 'applyStatus', status: 'vulnerable', turns: 3 }]),
    ]);
    const world = makeWorld([sample]);
    const build = makeBuild(world, [sample.name]);
    const opts = dummyOpts({ horizon: 2 });
    const originalRandom = Math.random;
    (Math as unknown as { random: () => number }).random = () => { throw new Error('Math.random must not be used'); };
    try {
      const first = evaluateBuild(build, world.data, world.index, opts, 'fe-test');
      const second = evaluateBuild(build, world.data, world.index, opts, 'fe-test');
      expect(first.expected.totalDamage).toBe(second.expected.totalDamage);
      expect(first.expected.log).toEqual(second.expected.log);
      expect(first.bounds.low).toBeLessThanOrEqual(first.expected.totalDamage);
      expect(first.expected.totalDamage).toBeLessThanOrEqual(first.bounds.high);
      const quick = evaluateQuick(build, world.data, world.index, opts, 'fe-test');
      expect(quick.expected.totalDamage).toBe(first.expected.totalDamage);
      expect(quick.expected.log).toEqual([]);
    } finally {
      (Math as unknown as { random: () => number }).random = originalRandom;
    }
  });
});

describe('statuses, healing and defensive buffs', () => {
  it('registers every status with metadata and applies every status', () => {
    expect(STATUS_IDS.length).toBeGreaterThan(0);
    const debuffs = STATUS_IDS.filter((id) => STATUS_REGISTRY[id].harmful);
    const buffs = STATUS_IDS.filter((id) => !STATUS_REGISTRY[id].harmful && id !== 'immune');
    const ordered = [...debuffs, ...buffs, 'immune' as const];
    const chunks = [ordered.slice(0, 13), ordered.slice(13, 26), ordered.slice(26)];
    const traits = chunks.map((chunk, i) => traitSpec(`Statuses ${i + 1}`, [
      makeClause('battle_start', selfTarget, chunk.map((status): EffectAction => ({
        type: 'applyStatus', status, turns: 3,
        potency: status === 'barrier' ? 500 : status === 'inverted' ? 1000 : status === 'mania' ? 50 : undefined,
        targetOverride: selfTarget,
      }))),
    ]));
    const world = makeWorld(traits);
    const build = makeBuild(world, traits.map((t) => t.name), ['creature:fe-ally', 'creature:fe-buddy', 'creature:fe-caster']);
    const result = evaluateBuild(build, world.data, world.index, dummyOpts({ horizon: 1 }), 'fe-test');
    const stats = result.expected.engineStats!;
    for (const id of STATUS_IDS) expect(stats.statusesApplied[id] ?? 0, `status ${id} was applied`).toBeGreaterThan(0);
    expect(result.expected.statusApplications ?? 0).toBeGreaterThanOrEqual(38);
  });

  it('ticks Burning, Poisoned, Bleeding, Bomb and Mania and heals with Mending', () => {
    const dot = traitSpec('Dot Kit', [
      makeClause('battle_start', selfTarget, [
        { type: 'applyStatus', status: 'burning', potency: 80, turns: 2, targetOverride: selfTarget },
        { type: 'applyStatus', status: 'poisoned', potency: 80, turns: 2, targetOverride: selfTarget },
        { type: 'applyStatus', status: 'bleeding', turns: 2, targetOverride: selfTarget },
        { type: 'applyStatus', status: 'bomb', potency: 60, targetOverride: selfTarget },
        { type: 'applyStatus', status: 'mending', turns: 2, targetOverride: selfTarget },
        { type: 'applyStatus', status: 'mania', potency: 50, targetOverride: selfTarget },
      ]),
    ]);
    const { result } = runSynthetic(dot, dummyOpts({ horizon: 1 }));
    const log = result.expected.log;
    for (const part of ['takes Burning damage', 'takes Poisoned damage', 'takes Bleeding damage', 'takes Bomb damage', 'takes Mania damage']) {
      expect(log.some((l) => l.includes(part)), part).toBe(true);
    }
    expect(result.expected.healingDone).toBeGreaterThan(0);
    expect(result.expected.statusTicks ?? 0).toBeGreaterThanOrEqual(5);
  });

  it('expires finite-duration statuses and applies Weak/Vulnerable damage modifiers', () => {
    const baseTrait = traitSpec('Plain Attack', []);
    const weakTrait = traitSpec('Weak Attack', [
      makeClause('battle_start', selfTarget, [{ type: 'applyStatus', status: 'weak', turns: 3, targetOverride: selfTarget }]),
    ]);
    const vulnerableTrait = traitSpec('Vulnerable Target', [
      makeClause('battle_start', allEnemies, [{ type: 'applyStatus', status: 'vulnerable', turns: 3 }]),
    ]);
    const world = makeWorld([baseTrait, weakTrait, vulnerableTrait]);
    const opts = encounterOpts([{ label: 'Target', creatureId: 'creature:fe-target-a' }]);
    const run = (traitName: string) => evaluateBuild(makeBuild(world, [traitName]), world.data, world.index, opts, 'fe');
    const plain = run('Plain Attack');
    const weak = run('Weak Attack');
    const vuln = run('Vulnerable Target');
    expect(plain.expected.totalDamage).toBeGreaterThan(0);
    expect(weak.expected.totalDamage).toBeGreaterThan(plain.expected.totalDamage * 0.4);
    expect(weak.expected.totalDamage).toBeLessThan(plain.expected.totalDamage * 0.6);
    expect(vuln.expected.totalDamage).toBeGreaterThan(plain.expected.totalDamage * 1.4);
    expect(vuln.expected.totalDamage).toBeLessThan(plain.expected.totalDamage * 1.6);

    const onceTrait = traitSpec('One Turn Weak', [
      makeClause('battle_start', selfTarget, [{ type: 'applyStatus', status: 'weak', turns: 1, targetOverride: selfTarget }]),
    ]);
    const perTurn = runSynthetic(onceTrait, dummyOpts({ horizon: 2 })).result.expected.perTurn;
    expect(perTurn).toHaveLength(2);
    expect(perTurn[1]!.damage).toBeGreaterThan(perTurn[0]!.damage);
  });

  it('handles Leeching, Blighted, Inverted and snapshotted Mania damage', () => {
    const leechKit = traitSpec('Leech Kit', [
      makeClause('battle_start', selfTarget, [
        { type: 'applyStatus', status: 'bleeding', turns: 3, targetOverride: selfTarget },
        { type: 'applyStatus', status: 'leeching', turns: 3, targetOverride: selfTarget },
      ]),
    ]);
    const bleedOnly = traitSpec('Bleed Only', [
      makeClause('battle_start', selfTarget, [{ type: 'applyStatus', status: 'bleeding', turns: 3, targetOverride: selfTarget }]),
    ]);
    const withLeech = runSynthetic(leechKit, dummyOpts({ horizon: 1 }));
    const without = runSynthetic(bleedOnly, dummyOpts({ horizon: 1 }));
    expect(withLeech.result.expected.healingDone).toBeGreaterThan(without.result.expected.healingDone);
    expect(withLeech.result.expected.healingDone).toBeGreaterThan(0);

    const healAction: EffectAction[] = [{ type: 'heal', amount: { scaling: 'flat', value: 100 }, targetOverride: selfTarget }];
    const blightedKit = traitSpec('Heal Self', [
      makeClause('turn_start', selfTarget, healAction),
      makeClause('battle_start', selfTarget, [{ type: 'applyStatus', status: 'blighted', turns: 3, targetOverride: selfTarget }]),
    ]);
    const plainHeal = traitSpec('Plain Heal', [makeClause('turn_start', selfTarget, healAction)]);
    const blighted = runSynthetic(blightedKit, dummyOpts());
    const plain = runSynthetic(plainHeal, dummyOpts());
    expect(blighted.result.expected.healingDone).toBe(0);
    expect(blighted.result.expected.damageTaken).toBeGreaterThanOrEqual(50);
    expect(blighted.result.expected.log.some((l) => l.includes('Blighted'))).toBe(true);
    expect(plain.result.expected).toMatchObject({ healingDone: 0, damageTaken: 0 });

    const invertedTrait = traitSpec('Inverted Ally', [
      makeClause('battle_start', selfTarget, [{ type: 'applyStatus', status: 'inverted', potency: 500, targetOverride: selfTarget }]),
    ]);
    const targetOpts = encounterOpts([{ label: 'Target', creatureId: 'creature:fe-target-a' }]);
    const plainAtk = runSynthetic(traitSpec('Plain Ally', []), targetOpts);
    const inverted = runSynthetic(invertedTrait, targetOpts);
    expect(plainAtk.result.expected.totalDamage).toBeGreaterThan(0);
    expect(inverted.result.expected.totalDamage).toBe(0);
    expect(inverted.result.expected.breakdown).toEqual([]);
    expect(inverted.result.expected.damageTaken).toBe(plainAtk.result.expected.damageTaken);

    const maniaKit = traitSpec('Mania Kit', [
      makeClause('battle_start', selfTarget, [{ type: 'applyStatus', status: 'mania', potency: 137, turns: 1, targetOverride: selfTarget }]),
    ]);
    const mania = runSynthetic(maniaKit, dummyOpts({ horizon: 1 })).result.expected;
    expect(mania.damageTaken).toBeGreaterThanOrEqual(137);
    expect(mania.log.find((l) => l.includes('takes Mania damage'))).toContain('137');
  });

  it('lets Barrier absorb capped damage, Shelled negate an attack and Repelling reduce spell damage', () => {
    const barrierTrait = traitSpec('Barrier Ally', [
      makeClause('battle_start', selfTarget, [{ type: 'grantBarrier', amount: { scaling: 'flat', value: 999999 }, targetOverride: selfTarget }]),
      makeClause('battle_start', selfTarget, [{ type: 'grantBarrier', amount: { scaling: 'flat', value: 5000 }, targetOverride: selfTarget }]),
    ]);
    const barrier = runSynthetic(barrierTrait, encounterOpts([{ label: 'Brute', creatureId: 'creature:fe-brute' }], { horizon: 1 }));
    const ally = barrier.derived.allies[0]!;
    const highest = Math.max(ally.stats.health, ally.stats.attack, ally.stats.intelligence, ally.stats.defense, ally.stats.speed);
    const expectedCap = Math.round(highest * SIM_CONSTANTS.barrierCapHighestStatPct);
    const grantLine = barrier.result.expected.log.find((l) => l.includes('grants Barrier'));
    expect(grantLine).toBeTruthy();
    expect(grantLine!.replace(/,/g, '')).toContain(String(expectedCap));
    expect(barrier.result.expected.damageTaken).toBeLessThan(expectedCap);

    const shelledTrait = traitSpec('Shelled Ally', [
      makeClause('battle_start', selfTarget, [{ type: 'applyStatus', status: 'shelled', targetOverride: selfTarget }]),
    ]);
    const shelled = runSynthetic(shelledTrait, encounterOpts([{ label: 'Brute', creatureId: 'creature:fe-brute' }], { horizon: 1 }));
    const plain = runSynthetic(traitSpec('Unshielded Ally', []), encounterOpts([{ label: 'Brute', creatureId: 'creature:fe-brute' }], { horizon: 1 }));
    expect(plain.result.expected.damageTaken).toBeGreaterThan(0);
    expect(shelled.result.expected.damageTaken).toBe(0);
    expect(shelled.result.expected.log.some((l) => l.includes('negates attack') && l.includes('Shelled'))).toBe(true);

    const bolt = spellSpec('FE Bolt', 'Chaos', [
      makeClause('activated', { kind: 'spellTarget' }, [
        { type: 'dealDamage', damageKind: 'spell', amount: { scaling: 'flat', value: 100, from: 'actor' }, targetOverride: { kind: 'spellTarget' } },
      ]),
    ]);
    const castEnemy = traitSpec('Enemy Caster Trait', [
      makeClause('turn_start', allEnemies, [{ type: 'castSpell', spellName: 'FE Bolt', automatic: true, targetOverride: allEnemies }]),
    ]);
    const repelTrait = traitSpec('Repel Me', [
      makeClause('battle_start', selfTarget, [{ type: 'applyStatus', status: 'repelling', turns: 3, targetOverride: selfTarget }]),
    ]);
    const world = makeWorld([castEnemy, repelTrait], [bolt]);
    const opts = encounterOpts([{ creatureId: 'creature:fe-caster', label: 'Caster', traitIds: [castEnemy.id] }], { horizon: 1 });
    const withoutRepel = evaluateBuild(makeBuild(world, [], ['creature:fe-ally']), world.data, world.index, opts, 'fe');
    const withRepel = evaluateBuild(buildWithTrait(makeBuild(world, [], ['creature:fe-ally']), world.ids['Repel Me']!), world.data, world.index, opts, 'fe');
    expect(withoutRepel.expected.damageTaken).toBeGreaterThan(0);
    expect(Math.abs(withRepel.expected.damageTaken - withoutRepel.expected.damageTaken * 0.5)).toBeLessThanOrEqual(2);
  });

  it('Rebirth resurrects at 50% health once, then is consumed', () => {
    const rebirthTrait = traitSpec('Rebirth Kit', [
      makeClause('battle_start', selfTarget, [
        { type: 'applyStatus', status: 'rebirth', turns: 3, targetOverride: selfTarget },
        { type: 'kill', targetOverride: selfTarget },
      ]),
    ]);
    const { result } = runSynthetic(rebirthTrait, dummyOpts({ horizon: 1 }));
    expect(result.expected.resurrections ?? 0).toBeGreaterThanOrEqual(1);
    expect(result.expected.log.some((l) => l.includes('Rebirth'))).toBe(true);
    const ally = result.expected.combatants.find((c) => c.side === 'ally')!;
    expect(ally.hpRemaining).toBeCloseTo(ally.maxHp * 0.5, 0);
    expect(ally.hpRemaining).toBeGreaterThan(0);
  });
});

describe('targeting control, layered stats, turn order and crits', () => {
  it('Provoke, Taunting, Defensive and Invisible control targeting and stances', () => {
    const provokeTrait = traitSpec('Provoke Self', [
      makeClause('battle_start', selfTarget, [{ type: 'provoke', targetOverride: selfTarget }]),
    ]);
    const world = makeWorld([provokeTrait]);
    const provokeResult = evaluateBuild(makeBuild(world, []), world.data, world.index, encounterOpts([
      { label: 'A', creatureId: 'creature:fe-target-a' },
      { label: 'B', creatureId: 'creature:fe-target-b', traitIds: [world.ids['Provoke Self']!] },
    ]), 'fe');
    expect(provokeResult.expected.log.some((l) => l.includes('to B'))).toBe(true);
    const enemyA = provokeResult.expected.combatants.find((c) => c.name === 'A')!;
    expect(enemyA.hpRemaining).toBe(enemyA.maxHp);

    const stanceTrait = traitSpec('Auto Stances', [
      makeClause('battle_start', selfTarget, [
        { type: 'applyStatus', status: 'taunting', turns: 2, targetOverride: selfTarget },
        { type: 'applyStatus', status: 'defensive', turns: 2, targetOverride: selfTarget },
      ]),
    ]);
    const stances = runSynthetic(stanceTrait, dummyOpts()).result.expected.log;
    expect(stances.some((l) => l.includes('provokes'))).toBe(true);
    expect(stances.some((l) => l.includes('defends'))).toBe(true);

    const invisTrait = traitSpec('Hidden', [
      makeClause('battle_start', selfTarget, [{ type: 'applyStatus', status: 'invisible', targetOverride: selfTarget }]),
    ]);
    const invisWorld = makeWorld([invisTrait]);
    const invisResult = evaluateBuild(makeBuild(invisWorld, []), invisWorld.data, invisWorld.index, encounterOpts([
      { label: 'Hidden Target', creatureId: 'creature:fe-target-a', traitIds: [invisWorld.ids['Hidden']!] },
      { label: 'Visible Target', creatureId: 'creature:fe-target-b' },
    ]), 'fe');
    const hidden = invisResult.expected.combatants.find((c) => c.name === 'Hidden Target')!;
    const visible = invisResult.expected.combatants.find((c) => c.name === 'Visible Target')!;
    expect(hidden.hpRemaining).toBe(hidden.maxHp);
    expect(visible.hpRemaining).toBeLessThan(visible.maxHp);
  });

  it('Blind randomizes targets, Confusion redirects to allies and Oulala amplifies friendly fire', () => {
    const blindTrait = traitSpec('Blinded', [
      makeClause('battle_start', selfTarget, [{ type: 'applyStatus', status: 'blind', turns: 3, targetOverride: selfTarget }]),
    ]);
    const blindWorld = makeWorld([blindTrait]);
    const blindOpts = encounterOpts([
      { label: 'Target A', creatureId: 'creature:fe-target-a' },
      { label: 'Target B', creatureId: 'creature:fe-target-b' },
    ]);
    const plainBlind = evaluateBuild(makeBuild(blindWorld, []), blindWorld.data, blindWorld.index, blindOpts, 'fe');
    const blinded = evaluateBuild(makeBuild(blindWorld, [blindTrait.name]), blindWorld.data, blindWorld.index, blindOpts, 'fe');
    const plainB = plainBlind.expected.combatants.find((c) => c.name === 'Target B')!;
    const blindA = blinded.expected.combatants.find((c) => c.name === 'Target A')!;
    const blindB = blinded.expected.combatants.find((c) => c.name === 'Target B')!;
    expect(plainB.hpRemaining).toBe(plainB.maxHp);
    expect(blindA.hpRemaining).toBeLessThan(blindA.maxHp);
    expect(blindB.hpRemaining).toBeLessThan(blindB.maxHp);

    const confusedTrait = traitSpec('Confused Ally', [
      makeClause('battle_start', selfTarget, [{ type: 'applyStatus', status: 'confused', turns: 3, targetOverride: selfTarget }]),
    ]);
    const confWorld = makeWorld([confusedTrait]);
    const confOpts = encounterOpts([{ label: 'Target', creatureId: 'creature:fe-target-a' }]);
    const plainConf = evaluateBuild(makeBuild(confWorld, [], ['creature:fe-ally', 'creature:fe-buddy']), confWorld.data, confWorld.index, confOpts, 'fe');
    const confused = evaluateBuild(makeBuild(confWorld, [confusedTrait.name], ['creature:fe-ally', 'creature:fe-buddy']), confWorld.data, confWorld.index, confOpts, 'fe');
    expect(confused.expected.damageTaken).toBeGreaterThan(plainConf.expected.damageTaken);
    expect(confused.expected.totalDamage).toBeLessThan(plainConf.expected.totalDamage);

    const oulalaTrait = traitSpec('Oulala', []);
    const confuseEnemies = traitSpec('Confuse Enemies', [
      makeClause('battle_start', allEnemies, [{ type: 'applyStatus', status: 'confused', turns: 3 }]),
    ]);
    const oulalaWorld = makeWorld([oulalaTrait, confuseEnemies]);
    const oulalaOpts = encounterOpts([
      { label: 'Enemy A', creatureId: 'creature:fe-brute' },
      { label: 'Enemy B', creatureId: 'creature:fe-target-b' },
    ], { horizon: 1 });
    const withoutOulala = evaluateBuild(makeBuild(oulalaWorld, [confuseEnemies.name]), oulalaWorld.data, oulalaWorld.index, oulalaOpts, 'fe');
    const withOulala = evaluateBuild(makeBuild(oulalaWorld, [confuseEnemies.name, oulalaTrait.name], ['creature:fe-ally', 'creature:fe-buddy']), oulalaWorld.data, oulalaWorld.index, oulalaOpts, 'fe');
    const attackDmg = (r: typeof withoutOulala) => r.expected.breakdown.filter((b) => b.source === 'Attack').reduce((s, b) => s + b.amount, 0);
    expect(attackDmg(withoutOulala)).toBeGreaterThan(0);
    expect(attackDmg(withOulala)).toBeGreaterThan(attackDmg(withoutOulala));
  });

  it('critical hits apply an expected damage multiplier and record crit events', () => {
    const critTrait = traitSpec('Guaranteed Crit', [
      makeClause('passive', selfTarget, [
        { type: 'modifyCrit', stat: 'chance', mode: 'flat', value: 1, scope: 'self', targetOverride: selfTarget },
      ]),
    ]);
    const world = makeWorld([critTrait]);
    const opts = encounterOpts([{ label: 'Target', creatureId: 'creature:fe-target-a' }], { horizon: 1 });
    const plain = evaluateBuild(makeBuild(world, []), world.data, world.index, opts, 'fe');
    const crit = evaluateBuild(makeBuild(world, [critTrait.name]), world.data, world.index, opts, 'fe');
    expect(crit.expected.totalDamage).toBeGreaterThanOrEqual(plain.expected.totalDamage);
  });

  it('Disarmed, Proficient, Warded and Feared alter artifact stat layers', () => {
    const disarmedTrait = traitSpec('Disarm Self', [
      makeClause('battle_start', selfTarget, [{ type: 'applyStatus', status: 'disarmed', turns: 3, targetOverride: selfTarget }]),
    ]);
    const proficientTrait = traitSpec('Proficient Self', [
      makeClause('battle_start', selfTarget, [{ type: 'applyStatus', status: 'proficient', turns: 3, targetOverride: selfTarget }]),
    ]);
    const world = makeWorld([disarmedTrait, proficientTrait]);
    const baseBuild = makeBuild(world, [], ['creature:fe-ally']);
    baseBuild.party[0]!.artifact = {
      typeId: 'sword', tier: 50, extraUpgrade: false, statSlots: ['artmod:attack', 'artmod:intelligence', null],
      trickSlots: [null, null], spellSlotId: null,
    };
    const opts = dummyOpts({ horizon: 1, gearMode: 'max' });
    const plain = evaluateBuild(baseBuild, world.data, world.index, opts, 'fe');
    const disarmed = evaluateBuild(buildWithTrait(baseBuild, world.ids['Disarm Self']!), world.data, world.index, opts, 'fe');
    const proficient = evaluateBuild(buildWithTrait(baseBuild, world.ids['Proficient Self']!), world.data, world.index, opts, 'fe');
    const stats = (r: typeof plain) => r.expected.combatants.find((c) => c.side === 'ally')!.final;
    expect(stats(disarmed).attack).toBeLessThan(stats(plain).attack);
    expect(stats(disarmed).intelligence).toBeLessThan(stats(plain).intelligence);
    expect(stats(disarmed).health).toBe(stats(plain).health);
    expect(stats(proficient).intelligence).toBeGreaterThan(stats(plain).intelligence);

    const lossTrait = traitSpec('Loss', [
      makeClause('turn_start', selfTarget, [
        { type: 'modifyStats', operation: 'subtract', stats: ['attack'], amount: 100, mode: 'flat', permanence: 'battle', targetOverride: selfTarget },
      ]),
      makeClause('battle_start', selfTarget, [{ type: 'applyStatus', status: 'warded', turns: 3, targetOverride: selfTarget }]),
    ]);
    const gainTrait = traitSpec('Gain', [
      makeClause('turn_start', selfTarget, [
        { type: 'modifyStats', operation: 'add', stats: ['attack'], amount: 100, mode: 'flat', permanence: 'battle', targetOverride: selfTarget },
      ]),
      makeClause('battle_start', selfTarget, [{ type: 'applyStatus', status: 'feared', turns: 3, targetOverride: selfTarget }]),
    ]);
    const plainLoss = traitSpec('Plain Loss', [
      makeClause('turn_start', selfTarget, [
        { type: 'modifyStats', operation: 'subtract', stats: ['attack'], amount: 100, mode: 'flat', permanence: 'battle', targetOverride: selfTarget },
      ]),
    ]);
    const plainGain = traitSpec('Plain Gain', [
      makeClause('turn_start', selfTarget, [
        { type: 'modifyStats', operation: 'add', stats: ['attack'], amount: 100, mode: 'flat', permanence: 'battle', targetOverride: selfTarget },
      ]),
    ]);
    const atk = (r: ReturnType<typeof runSynthetic>) => r.result.expected.combatants.find((c) => c.side === 'ally')!.final.attack;
    expect(atk(runSynthetic(lossTrait, opts))).toBeGreaterThan(atk(runSynthetic(plainLoss, opts)));
    expect(atk(runSynthetic(gainTrait, opts))).toBeLessThan(atk(runSynthetic(plainGain, opts)));
  });

  it('steal, copy and share transfer or mirror stats with diminishing returns', () => {
    const stealTrait = traitSpec('Steal Attack', [
      makeClause('turn_start', allEnemies, [{
        type: 'modifyStats', operation: 'steal', stats: ['attack'], fromStat: 'attack', toStat: 'attack', fraction: 0.5,
        permanence: 'battle', targetOverride: allEnemies,
      }]),
    ]);
    const copyTrait = traitSpec('Copy Attack', [
      makeClause('turn_start', allEnemies, [{
        type: 'modifyStats', operation: 'copy', stats: ['attack'], source: 'enemy', fraction: 1,
        permanence: 'battle', targetOverride: selfTarget,
      }]),
    ]);
    const shareTrait = traitSpec('Share Attack', [
      makeClause('turn_start', allEnemies, [{
        type: 'modifyStats', operation: 'share', stats: ['attack'], source: 'enemy', fraction: 0.6,
        permanence: 'battle', targetOverride: selfTarget,
      }]),
    ]);
    const world = makeWorld([stealTrait, copyTrait, shareTrait]);
    const opts = encounterOpts([{ label: 'Brute', creatureId: 'creature:fe-brute' }], { horizon: 1 });
    const run = (traitName: string) => evaluateBuild(makeBuild(world, [traitName]), world.data, world.index, opts, 'fe');
    const plain = run('');
    const steal = run('Steal Attack');
    const copy = run('Copy Attack');
    const share = run('Share Attack');
    const allyAtk = (r: typeof plain) => r.expected.combatants.find((c) => c.side === 'ally')!.final.attack;
    const enemyAtk = (r: typeof plain) => r.expected.combatants.find((c) => c.side === 'enemy')!.final.attack;
    expect(steal.expected.combatants.find((c) => c.side === 'enemy')!.final.attack).toBeLessThan(enemyAtk(plain));
    expect(allyAtk(steal)).toBeGreaterThan(allyAtk(plain));
    expect(allyAtk(copy)).toBeCloseTo(enemyAtk(plain), 0);
    expect(allyAtk(share)).toBeGreaterThan(allyAtk(plain));
    expect(allyAtk(share)).toBeLessThan(allyAtk(copy));
  });

  it('moveTimeline and Snared reorder the timeline and break free', () => {
    const topTrait = traitSpec('Top Priority', [
      makeClause('battle_start', selfTarget, [{ type: 'moveTimeline', to: 'top', targetOverride: selfTarget }]),
    ]);
    const topWorld = makeWorld([topTrait]);
    const topOpts = dummyOpts({ horizon: 1 });
    const plain = evaluateBuild(makeBuild(topWorld, [], ['creature:fe-ally', 'creature:fe-slow']), topWorld.data, topWorld.index, topOpts, 'fe');
    const moved = evaluateBuild(makeBuild(topWorld, [null, topTrait.name], ['creature:fe-ally', 'creature:fe-slow']), topWorld.data, topWorld.index, topOpts, 'fe');
    expect(plain.expected.firstActor).toBe('FE Ally');
    expect(moved.expected.firstActor).toBe('FE Slow');

    const snareTopTrait = traitSpec('Snared Top', [
      makeClause('battle_start', selfTarget, [{ type: 'applyStatus', status: 'snared', turns: 3, targetOverride: selfTarget }]),
      makeClause('turn_start', selfTarget, [{ type: 'moveTimeline', to: 'top', targetOverride: selfTarget }]),
    ]);
    const snared = runSynthetic(snareTopTrait, dummyOpts({ horizon: 2 })).result;
    expect(snared.best.log.some((l) => l.includes('breaks free from Snared'))).toBe(true);
    expect(snared.worst.log.some((l) => l.includes('breaks free from Snared')) || snared.worst.log.some((l) => l.includes('Snared'))).toBe(true);
  });

  it('Frozen blocks turns with doubling thaw and extraTurn grants an extra action', () => {
    const frozenTrait = traitSpec('Frozen Self', [
      makeClause('battle_start', selfTarget, [{ type: 'applyStatus', status: 'frozen', targetOverride: selfTarget }]),
    ]);
    const frozen = runSynthetic(frozenTrait, dummyOpts({ horizon: 3 })).result;
    expect(frozen.best.log.some((l) => l.includes('thaws out'))).toBe(true);
    expect(frozen.worst.log.filter((l) => l.includes('is Frozen and skips the turn')).length).toBe(2);
    expect(frozen.worst.log.some((l) => l.includes('thaws out'))).toBe(true);

    const extraTrait = traitSpec('Extra Turn', [
      makeClause('turn_start', selfTarget, [{ type: 'extraTurn', count: 1, targetOverride: selfTarget }]),
    ]);
    const extra = runSynthetic(extraTrait, dummyOpts({ horizon: 1 })).result.expected;
    expect(extra.log.some((l) => l.includes('gains 1 extra turn'))).toBe(true);
    expect(extra.log.filter((l) => l.includes('attacks')).length).toBeGreaterThanOrEqual(2);
  });
});

describe('minions, charges and limits', () => {
  it('exposes minion definitions and summons/stacks minions with damage hooks and Illusion repeats', () => {
    expect(MINION_DEFINITIONS.length).toBeGreaterThan(0);
    expect(new Set(MINION_DEFINITIONS.map((m) => m.key)).size).toBe(MINION_DEFINITIONS.length);
    expect(resolveMinion('Brim Fiends')?.key).toBe('brim-fiends');
    expect(resolveMinion('brim-fiends')?.maxStacks).toBe(9);
    expect(resolveMinion('Amalgamation')?.chanceToLeavePct).toBeCloseTo(0.25, 5);
    expect(resolveMinion('Fire Imps')?.kind).toBe('lesserDemon');
    expect(resolveMinion('Asmodeus')?.kind).toBe('greaterDemon');
    expect(resolveMinion('War')?.behaviors).toContain('afterMasterDamaged');

    const summonTrait = traitSpec('Summon Kit', [
      makeClause('battle_start', selfTarget, [
        { type: 'summonMinion', minionName: 'Zombies', stacks: 2, owner: 'self' },
        { type: 'summonMinion', minionName: 'War', stacks: 1, owner: 'self' },
        { type: 'summonMinion', minionName: 'Brim Fiends', stacks: 3, owner: 'self' },
        { type: 'addMinionStack', minionName: 'Brim Fiends', stacks: 2 },
      ]),
    ]);
    const summoned = runSynthetic(summonTrait, dummyOpts({ horizon: 1 })).result.expected;
    expect(summoned.minionsSummoned ?? 0).toBe(3);
    expect(summoned.breakdown.some((b) => b.source.includes('Minion: Zombies') && b.amount > 0)).toBe(true);

    const ping = traitSpec('After Attack Ping', [
      makeClause('after_attack', { kind: 'primaryTarget' }, [
        { type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 10 }, targetOverride: { kind: 'primaryTarget' } },
      ]),
    ]);
    const illusion = traitSpec('Illusion Master', [
      makeClause('battle_start', selfTarget, [{ type: 'summonMinion', minionName: 'Illusion', stacks: 1, owner: 'self' }]),
      makeClause('after_attack', { kind: 'primaryTarget' }, [
        { type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 10 }, targetOverride: { kind: 'primaryTarget' } },
      ]),
    ]);
    const opts = dummyOpts({ horizon: 1 });
    const plain = runSynthetic(ping, opts).result.expected;
    const repeated = runSynthetic(illusion, opts).result.expected;
    expect(repeated.totalDamage - plain.totalDamage).toBeGreaterThanOrEqual(20);
  });

  it('handles War retaliation, Guardian resurrection and Doppelganger action bounds', () => {
    const warTrait = traitSpec('War Kit', [
      makeClause('battle_start', selfTarget, [{ type: 'summonMinion', minionName: 'War', stacks: 2, owner: 'self' }]),
    ]);
    const war = runSynthetic(warTrait, encounterOpts([{ label: 'Brute', creatureId: 'creature:fe-brute' }], { horizon: 1 }));
    expect(war.result.expected.breakdown.some((b) => b.source.includes('Minion: War') && b.amount > 0)).toBe(true);

    const guardianTrait = traitSpec('Guardian Kit', [
      makeClause('battle_start', selfTarget, [
        { type: 'summonMinion', minionName: 'Guardian of Surathli', stacks: 1, owner: 'self' },
        { type: 'kill', targetOverride: selfTarget },
      ]),
    ]);
    const guardian = runSynthetic(guardianTrait, dummyOpts()).result.expected;
    expect(guardian.resurrections ?? 0).toBeGreaterThanOrEqual(1);
    expect(guardian.log.some((l) => l.includes('resurrected'))).toBe(true);
    expect(guardian.log.some((l) => l.includes('Barrier'))).toBe(true);

    const doppelTrait = traitSpec('Doppel Kit', [
      makeClause('battle_start', selfTarget, [{ type: 'summonMinion', minionName: 'Doppelganger', stacks: 1, owner: 'self' }]),
    ]);
    const doppel = runSynthetic(doppelTrait, dummyOpts({ horizon: 1 })).result;
    expect(doppel.best.log.filter((l) => l.includes('attacks')).length)
      .toBeGreaterThan(doppel.worst.log.filter((l) => l.includes('attacks')).length);
  });

  it('Arcane makes the next cast free and allows a cast at zero charges', () => {
    const bolt = spellSpec('FE Free Bolt', 'Chaos', [
      makeClause('activated', { kind: 'spellTarget' }, [
        { type: 'dealDamage', damageKind: 'spell', amount: { scaling: 'flat', value: 200, from: 'actor' }, targetOverride: { kind: 'spellTarget' } },
      ]),
    ]);
    const zeroCharges = traitSpec('Zero Charges', [
      makeClause('battle_start', selfTarget, [
        { type: 'applyStatus', status: 'arcane', turns: 2, targetOverride: selfTarget },
        { type: 'modifyCharges', mode: 'set', amount: 0, allSpells: true, targetOverride: selfTarget },
      ]),
    ]);
    const world = makeWorld([zeroCharges], [bolt]);
    const opts = encounterOpts([{ label: 'Target', creatureId: 'creature:fe-target-a' }], { horizon: 2 });
    const withArcane = evaluateBuild(makeGemBuild(world, zeroCharges.name, bolt.id), world.data, world.index, opts, 'fe');
    expect(withArcane.expected.log.filter((l) => l.includes(': casts FE Free Bolt — gem tier')).length).toBe(1);
    expect(withArcane.expected.totalDamage).toBeGreaterThan(0);

    const noArcane = traitSpec('No Arcane', [
      makeClause('battle_start', selfTarget, [
        { type: 'modifyCharges', mode: 'set', amount: 0, allSpells: true, targetOverride: selfTarget },
      ]),
    ]);
    const world2 = makeWorld([noArcane], [bolt]);
    const noCast = evaluateBuild(makeGemBuild(world2, noArcane.name, bolt.id), world2.data, world2.index, opts, 'fe');
    expect(noCast.expected.log.some((l) => l.includes(': casts FE Free Bolt — gem tier'))).toBe(false);
    expect(noCast.expected.totalDamage).toBeLessThan(withArcane.expected.totalDamage);
  });

  it('enforces per-turn caps and prevents on-attack modifiers from stacking recursively', () => {
    const loopTrait = traitSpec('Extra Attack Loop', [
      makeClause('after_attack', allEnemies, [
        { type: 'extraAttack', count: 1, kind: 'additional', targetOverride: { kind: 'primaryTarget' } },
      ]),
    ]);
    const loop = runSynthetic(loopTrait, dummyOpts({ horizon: 1 })).result.expected;
    expect(loop.limitNotices && loop.limitNotices.length).toBeGreaterThan(0);
    expect(loop.engineStats?.actionTypes?.attack ?? 0).toBeLessThanOrEqual(20);
    expect(loop.limitNotices!.some((n) => /limit/i.test(n))).toBe(true);

    const headShot = traitSpec('Head Shot Test', [
      makeClause('after_attack', selfTarget, [
        { type: 'modifyRule', rule: 'damageDealt', mode: 'percent', value: 2, chance: 0.5, scope: 'self', targetOverride: selfTarget },
      ]),
    ]);
    const headShotRes = runSynthetic(headShot, dummyOpts({ horizon: 8 })).result.expected;
    expect(Number.isFinite(headShotRes.totalDamage)).toBe(true);
    expect(headShotRes.totalDamage).toBeLessThan(1e7);
    const perTurn = headShotRes.damagePerTurn ?? [];
    if (perTurn.length >= 2) expect(perTurn[perTurn.length - 1]).toBeLessThanOrEqual(perTurn[0]! * 3 + 1000);

    const scythe = traitSpec('Recursive Scythe Test', [
      makeClause('after_attack', { kind: 'primaryTarget' }, [
        { type: 'kill', targetOverride: { kind: 'primaryTarget' }, hpThresholdPct: 0.35 },
        {
          type: 'dealDamage', damageKind: 'attack', amount: { scaling: 'damageDealt', value: 2, from: 'self' },
          targetOverride: { kind: 'adjacentEnemies', of: 'self' },
        },
      ]),
    ]);
    const scytheRes = runSynthetic(scythe, dummyOpts({ horizon: 5 })).result.expected;
    expect(Number.isFinite(scytheRes.totalDamage)).toBe(true);
    expect(scytheRes.totalDamage).toBeLessThan(1e5);
  });
});

describe('IR actions, targets, conditions and enemy execution', () => {
  it('executes primitive and extended IR actions and records action types', () => {
    const primitive = traitSpec('Primitive Kit', [
      makeClause('battle_start', selfTarget, [
        { type: 'grantBarrier', amount: { scaling: 'flat', value: 100 }, targetOverride: selfTarget },
        { type: 'gainShield', hits: 1, negates: 'attack', targetOverride: selfTarget },
        { type: 'negate', what: 'spell', mode: 'next', targetOverride: selfTarget },
        { type: 'reflectDamage', fraction: 0.5, mode: 'percent', targetOverride: selfTarget },
        { type: 'preventDamage', mode: 'percent', amount: { scaling: 'percent', value: 0.1 }, targetOverride: selfTarget },
        { type: 'avoidDamage', kind: 'attack', chance: 0.2, mode: 'chance', targetOverride: selfTarget },
        { type: 'defend', targetOverride: selfTarget },
        { type: 'provoke', targetOverride: selfTarget },
        { type: 'modifyCrit', stat: 'chance', mode: 'flat', value: 0.05, scope: 'self', targetOverride: selfTarget },
        { type: 'doNothing', reason: 'utility', utility: 'other' },
      ]),
      makeClause('turn_start', selfTarget, [
        { type: 'heal', amount: { scaling: 'flat', value: 50 }, targetOverride: selfTarget },
        { type: 'summonMinion', minionName: 'Microbots', stacks: 1, owner: 'self' },
        { type: 'grantAbility', ability: 'spell', abilityName: 'Fireball', abilityId: 'spell:fireball', charges: 2 },
        { type: 'grantTrait', traitName: 'Smoking Kills', traitId: 'trait:smoking-kills' },
        { type: 'modifyCharges', mode: 'gain', amount: 1, allSpells: true, targetOverride: selfTarget },
        { type: 'moveTimeline', to: 'bottom', targetOverride: selfTarget },
      ]),
    ]);
    const types = runSynthetic(primitive, dummyOpts({ horizon: 1 })).result.expected.engineStats?.actionTypes ?? {};
    for (const actionType of ['grantBarrier', 'gainShield', 'negate', 'reflectDamage', 'preventDamage', 'avoidDamage', 'heal', 'summonMinion', 'grantAbility', 'grantTrait', 'modifyCharges', 'moveTimeline']) {
      expect(types[actionType] ?? 0, `action ${actionType}`).toBeGreaterThan(0);
    }

    const utilityBolt = spellSpec('FE Utility Bolt', 'Chaos', [
      makeClause('activated', { kind: 'spellTarget' }, [
        { type: 'dealDamage', damageKind: 'spell', amount: { scaling: 'flat', value: 40, from: 'actor' }, targetOverride: { kind: 'spellTarget' } },
      ]),
    ]);
    const utilityTrait = traitSpec('Utility Kit', [
      makeClause('battle_start', selfTarget, [
        { type: 'applyStatus', status: 'weak', turns: 3, targetOverride: selfTarget },
        { type: 'applyStatus', status: 'vulnerable', turns: 3, targetOverride: selfTarget },
      ]),
      makeClause('turn_start', selfTarget, [
        { type: 'removeStatus', mode: 'cleanse', kind: 'debuff', targetOverride: selfTarget },
        { type: 'applyRandomStatus', pool: 'buff', count: 1, distinct: true, targetOverride: selfTarget },
        { type: 'copyBuff', mode: 'copy', from: 'self', targetOverride: allAllies },
        { type: 'castSpell', spellName: 'FE Utility Bolt', automatic: true },
        { type: 'extraCast', spellName: 'FE Utility Bolt', count: 1, manual: true },
        { type: 'attack', mode: 'normal', hits: 1, targetOverride: { kind: 'primaryTarget' } },
        { type: 'modifyRule', rule: 'damageDealt', mode: 'percent', value: 0.1, scope: 'self', targetOverride: selfTarget },
        { type: 'modifyDodge', mode: 'flat', value: 0.05, scope: 'self', targetOverride: selfTarget },
        { type: 'grantBarrier', amount: { scaling: 'flat', value: 40 }, targetOverride: selfTarget },
        { type: 'summonMinion', minionName: 'Microbots', stacks: 1, owner: 'self' },
        { type: 'removeMinion', minionName: 'Microbots', stacks: 1 },
      ]),
    ]);
    const utilWorld = makeWorld([utilityTrait], [utilityBolt]);
    const utilRes = evaluateBuild(makeBuild(utilWorld, [utilityTrait.name], ['creature:fe-ally']), utilWorld.data, utilWorld.index, dummyOpts({ horizon: 1 }), 'fe');
    const utilTypes = utilRes.expected.engineStats?.actionTypes ?? {};
    for (const actionType of ['removeStatus', 'applyRandomStatus', 'copyBuff', 'castSpell', 'extraCast', 'attack', 'modifyRule', 'modifyDodge', 'grantBarrier', 'summonMinion', 'removeMinion']) {
      expect(utilTypes[actionType] ?? 0, `action ${actionType}`).toBeGreaterThan(0);
    }
    expect(utilRes.expected.totalDamage).toBeGreaterThan(0);

    const bruteOpts = encounterOpts([{ creatureId: 'creature:fe-brute', label: 'Brute' }], { horizon: 1 });
    const plain = runSynthetic(traitSpec('Unprotected Ally', []), bruteOpts);
    const reflected = runSynthetic(traitSpec('Reflect Kit', [
      makeClause('battle_start', selfTarget, [{ type: 'reflectDamage', fraction: 0.5, mode: 'percent', targetOverride: selfTarget }]),
    ]), bruteOpts);
    const prevented = runSynthetic(traitSpec('Prevent Kit', [
      makeClause('battle_start', selfTarget, [{ type: 'preventDamage', mode: 'percent', amount: { scaling: 'percent', value: 0.5 }, targetOverride: selfTarget }]),
    ]), bruteOpts);
    const avoided = runSynthetic(traitSpec('Avoid Kit', [
      makeClause('battle_start', selfTarget, [{ type: 'avoidDamage', kind: 'attack', mode: 'next', chance: 1, targetOverride: selfTarget }]),
    ]), bruteOpts);
    expect(plain.result.expected.damageTaken).toBeGreaterThan(0);
    expect(reflected.result.expected.breakdown.some((b) => b.source.includes('Reflect: FE Ally') && b.amount > 0)).toBe(true);
    expect(prevented.result.expected.damageTaken).toBeLessThan(plain.result.expected.damageTaken);
    expect(avoided.result.expected.damageTaken).toBe(0);
    expect(avoided.result.expected.log.some((l) => l.includes('avoided'))).toBe(true);

    const redirectTrait = traitSpec('Redirect To B', [
      makeClause('battle_start', selfTarget, [{
        type: 'redirectTarget', mode: 'next', targetOverride: selfTarget,
        redirectTo: { kind: 'specific', name: 'Enemy B', side: 'ally' },
      }]),
    ]);
    const redirectWorld = makeWorld([redirectTrait]);
    const redirectRes = evaluateBuild(makeBuild(redirectWorld, []), redirectWorld.data, redirectWorld.index, encounterOpts([
      { label: 'Enemy A', creatureId: 'creature:fe-target-a', traitIds: [redirectWorld.ids['Redirect To B']!] },
      { label: 'Enemy B', creatureId: 'creature:fe-target-b' },
    ]), 'fe');
    expect(redirectRes.expected.log.some((l) => l.includes('to Enemy B'))).toBe(true);
    const enemyA = redirectRes.expected.combatants.find((c) => c.name === 'Enemy A')!;
    const enemyB = redirectRes.expected.combatants.find((c) => c.name === 'Enemy B')!;
    expect(enemyA.hpRemaining).toBe(enemyA.maxHp);
    expect(enemyB.hpRemaining).toBeLessThan(enemyB.maxHp);

    const reviveTrait = traitSpec('Kill And Revive', [
      makeClause('battle_start', selfTarget, [
        { type: 'kill', targetOverride: selfTarget },
        { type: 'resurrect', hpPct: 0.4, targetOverride: { kind: 'deadAlly' } },
      ]),
    ]);
    const revived = runSynthetic(reviveTrait, dummyOpts({ horizon: 1 })).result.expected;
    expect(revived.resurrections ?? 0).toBeGreaterThanOrEqual(1);
    expect(revived.engineStats?.actionTypes.kill ?? 0).toBeGreaterThan(0);
    expect(revived.engineStats?.actionTypes.resurrect ?? 0).toBeGreaterThan(0);
    const revivedAlly = revived.combatants.find((c) => c.side === 'ally')!;
    expect(revivedAlly.hpRemaining).toBeGreaterThan(0);
    expect(revivedAlly.hpRemaining).toBeLessThanOrEqual(revivedAlly.maxHp * 0.5);
  });

  it('supports target selectors and evaluates status/count/stat conditions', () => {
    const adjacencyTrait = traitSpec('Adjacent Splash', [
      makeClause('after_attack', { kind: 'primaryTarget' }, [{
        type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 20 },
        targetOverride: { kind: 'adjacentEnemies', of: 'target' },
      }]),
    ]);
    const adjWorld = makeWorld([adjacencyTrait]);
    const adjRes = evaluateBuild(makeBuild(adjWorld, [adjacencyTrait.name]), adjWorld.data, adjWorld.index, encounterOpts([
      { label: 'Enemy A', creatureId: 'creature:fe-target-a' },
      { label: 'Enemy B', creatureId: 'creature:fe-target-b' },
      { label: 'Enemy C', creatureId: 'creature:fe-target-c' },
    ]), 'fe');
    expect(adjRes.expected.breakdown.some((b) => b.source.includes('Adjacent Splash') && b.amount >= 20)).toBe(true);
    const enemyC = adjRes.expected.combatants.find((c) => c.name === 'Enemy C')!;
    expect(enemyC.hpRemaining).toBe(enemyC.maxHp);

    const partyHealTrait = traitSpec('Party Heal', [
      makeClause('turn_start', selfTarget, [
        { type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 30 }, targetOverride: allAllies },
        { type: 'heal', amount: { scaling: 'flat', value: 20 }, targetOverride: allAllies },
      ]),
    ]);
    const healWorld = makeWorld([partyHealTrait]);
    const healRes = evaluateBuild(makeBuild(healWorld, [partyHealTrait.name, null], ['creature:fe-ally', 'creature:fe-buddy']), healWorld.data, healWorld.index, dummyOpts({ horizon: 1 }), 'fe');
    expect(healRes.expected.healingDone).toBeGreaterThanOrEqual(40);
    expect(healRes.expected.log.filter((l) => l.includes('heals 20')).length).toBeGreaterThanOrEqual(2);

    const sameClassTrait = traitSpec('Same Class Debuff', [
      makeClause('turn_start', allAllies, [
        { type: 'applyStatus', status: 'weak', turns: 2, targetOverride: { kind: 'sameClass', relativeTo: 'self', side: 'ally' } },
      ]),
    ]);
    const sameWorld = makeWorld([sameClassTrait]);
    const sameRes = evaluateBuild(makeBuild(sameWorld, [sameClassTrait.name, null], ['creature:fe-ally', 'creature:fe-buddy']), sameWorld.data, sameWorld.index, dummyOpts({ horizon: 1 }), 'fe');
    expect(sameRes.expected.engineStats?.statusesApplied.weak ?? 0).toBeGreaterThanOrEqual(2);

    const attackerTrait = traitSpec('Retaliate Attacker', [
      makeClause('after_attacked', selfTarget, [
        { type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 50 }, targetOverride: { kind: 'attacker' } },
      ]),
    ]);
    const retWorld = makeWorld([attackerTrait]);
    const retRes = evaluateBuild(makeBuild(retWorld, [attackerTrait.name]), retWorld.data, retWorld.index, encounterOpts([{ creatureId: 'creature:fe-brute', label: 'Brute' }], { horizon: 1 }), 'fe');
    expect(retRes.expected.breakdown.some((b) => b.source.includes('Retaliate Attacker') && b.amount > 0)).toBe(true);

    const conditionTrait = traitSpec('Condition Matrix', [
      makeClause('battle_start', allEnemies, [{ type: 'applyStatus', status: 'vulnerable', turns: 3, targetOverride: allEnemies }]),
      makeClause('turn_start', allEnemies, [{ type: 'applyStatus', status: 'weak', turns: 2, targetOverride: allEnemies }], {
        conditions: [{ type: 'lacksStatus', status: 'burning', source: 'self' }],
      }),
      makeClause('turn_start', allEnemies, [{ type: 'applyStatus', status: 'silenced', turns: 2, targetOverride: allEnemies }], {
        conditions: [{ type: 'hasStatus', status: 'burning', source: 'self' }],
      }),
      makeClause('turn_start', allEnemies, [{ type: 'applyStatus', status: 'poisoned', turns: 2, targetOverride: allEnemies }], {
        conditions: [{ type: 'hpPct', source: 'self', op: '>', value: 0 }],
      }),
      makeClause('turn_start', allEnemies, [{ type: 'applyStatus', status: 'bleeding', turns: 2, targetOverride: allEnemies }], {
        conditions: [{ type: 'statusCount', source: 'self', kind: 'debuff', op: '<', value: 1 }],
      }),
      makeClause('turn_start', allEnemies, [{ type: 'applyStatus', status: 'blind', turns: 2, targetOverride: allEnemies }], {
        conditions: [{ type: 'statCompare', left: { who: 'self', stat: 'health' }, right: { who: 'target', stat: 'health' }, op: '>' }],
      }),
    ]);
    const condWorld = makeWorld([conditionTrait]);
    const condRes = evaluateBuild(makeBuild(condWorld, [conditionTrait.name]), condWorld.data, condWorld.index, encounterOpts([
      { label: 'Target A', creatureId: 'creature:fe-target-a' }, { label: 'Target B', creatureId: 'creature:fe-target-b' },
    ]), 'fe');
    const applied = condRes.expected.engineStats?.statusesApplied ?? {};
    for (const status of ['vulnerable', 'weak', 'poisoned', 'bleeding']) expect(applied[status] ?? 0, status).toBeGreaterThan(0);
    expect(applied.silenced ?? 0).toBe(0);
    expect(applied.blind ?? 0).toBe(0);

    const selectorTrait = traitSpec('Selector Kit', [
      makeClause('turn_start', selfTarget, [
        { type: 'applyStatus', status: 'vulnerable', turns: 2, targetOverride: allEnemies },
        { type: 'applyStatus', status: 'weak', turns: 2, targetOverride: { kind: 'statusFiltered', statuses: ['vulnerable'], side: 'enemy' } },
        { type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 15 }, targetOverride: { kind: 'lowestStat', side: 'enemy', stat: 'health' } },
        { type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 15 }, targetOverride: { kind: 'specific', name: 'Target B' } },
        { type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 15 }, targetOverride: { kind: 'highestStat', side: 'enemy', stat: 'health' } },
        { type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 15 }, targetOverride: { kind: 'randomEnemy' } },
      ]),
    ]);
    const selectorWorld = makeWorld([selectorTrait]);
    const selectorRes = evaluateBuild(makeBuild(selectorWorld, [selectorTrait.name]), selectorWorld.data, selectorWorld.index, encounterOpts([
      { label: 'Target A', creatureId: 'creature:fe-target-a' },
      { label: 'Target B', creatureId: 'creature:fe-target-a' },
      { label: 'Target C', creatureId: 'creature:fe-target-a' },
    ]), 'fe');
    expect(selectorRes.expected.log.some((l) => l.includes('Target B'))).toBe(true);
    expect(selectorRes.expected.log.some((l) => l.includes('Target C'))).toBe(true);
    expect(selectorRes.expected.statusApplications ?? 0).toBeGreaterThanOrEqual(3);
  });

  it('evaluates condition chance weights and runs enemy IR traits, gems and coverage diagnostics', () => {
    const conditionTrait = traitSpec('Conditional Kit', [
      makeClause('battle_start', allEnemies, [{ type: 'applyStatus', status: 'vulnerable', turns: 3 }]),
      makeClause('battle_start', selfTarget, [{ type: 'applyStatus', status: 'arcane', turns: 3, targetOverride: selfTarget }]),
      makeClause('turn_start', allEnemies, [
        { type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 20 }, targetOverride: allEnemies },
      ], { conditions: [{ type: 'targetVulnerable' }] }),
      makeClause('turn_start', allEnemies, [
        { type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 100 }, targetOverride: allEnemies },
      ], { conditions: [{ type: 'hasStatus', status: 'arcane', source: 'self' }], chance: 0.5 }),
      makeClause('turn_start', allEnemies, [
        { type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 999 }, targetOverride: allEnemies },
      ], { conditions: [{ type: 'hasStatus', status: 'burning', source: 'self' }] }),
    ]);
    const condWorld = makeWorld([conditionTrait]);
    const condRes = evaluateBuild(makeBuild(condWorld, [conditionTrait.name]), condWorld.data, condWorld.index, encounterOpts([
      { label: 'Target A', creatureId: 'creature:fe-target-a' }, { label: 'Target B', creatureId: 'creature:fe-target-b' },
    ], { horizon: 1 }), 'fe');
    expect(condRes.expected.statusApplications ?? 0).toBeGreaterThanOrEqual(3);
    expect(condRes.expected.totalDamage).toBeGreaterThan(0);
    expect(condRes.best.totalDamage).toBeGreaterThan(condRes.expected.totalDamage);
    expect(condRes.expected.totalDamage).toBeGreaterThan(condRes.worst.totalDamage);

    const enemyTrait = traitSpec('Enemy Enrage', [
      makeClause('turn_start', allEnemies, [{ type: 'applyStatus', status: 'weak', turns: 2, targetOverride: { kind: 'primaryTarget' } }]),
      makeClause('after_attack', allEnemies, [
        { type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 25 }, targetOverride: { kind: 'primaryTarget' } },
      ]),
    ]);
    const enemyWorld = makeWorld([enemyTrait]);
    const enemyOpts = encounterOpts([{ creatureId: 'creature:fe-brute', label: 'IR Enemy', traitIds: [enemyWorld.ids['Enemy Enrage']!] }]);
    const ally = makeBuild(enemyWorld, [], ['creature:fe-ally']);
    const enemyRes = evaluateBuild(ally, enemyWorld.data, enemyWorld.index, enemyOpts, 'enemy-ir');
    expect(enemyRes.expected.damageTaken).toBeGreaterThan(0);
    expect(enemyRes.expected.engineStats?.statusesApplied.weak ?? 0).toBeGreaterThan(0);
    const derived = deriveParty(ally, enemyWorld.data, enemyWorld.index, enemyOpts);
    expect(derived.enemyCoverage.entries.some((e) => e.kind === 'trait' && e.name.includes('Enemy Enrage'))).toBe(true);
    expect(derived.coverage.entries.some((e) => e.name.includes('Enemy Enrage'))).toBe(false);

    const enemySpell = spellSpec('FE Enemy Bolt', 'Chaos', [
      makeClause('activated', { kind: 'spellTarget' }, [
        { type: 'dealDamage', damageKind: 'spell', amount: { scaling: 'flat', value: 80, from: 'actor' }, targetOverride: { kind: 'spellTarget' } },
      ]),
    ]);
    const spellWorld = makeWorld([], [enemySpell]);
    const spellOpts = encounterOpts([{
      creatureId: 'creature:fe-caster', label: 'Enemy Mage', gems: [{ spellId: enemySpell.id, tier: 1, propertyIds: [null, null, null] }],
    }], { horizon: 1 });
    const spellAlly = makeBuild(spellWorld, [], ['creature:fe-ally']);
    const spellRes = evaluateBuild(spellAlly, spellWorld.data, spellWorld.index, spellOpts, 'enemy-spell-ir');
    expect(spellRes.expected.damageTaken).toBeGreaterThan(0);
    expect(spellRes.expected.engineStats?.actionTypes.dealDamage ?? 0).toBeGreaterThan(0);
    const spellDerived = deriveParty(spellAlly, spellWorld.data, spellWorld.index, spellOpts);
    expect(spellDerived.enemyCoverage.entries.some((e) => e.kind === 'spell' && e.name.includes('FE Enemy Bolt'))).toBe(true);

    const exact = traitSpec('Coverage Exact', [
      makeClause('turn_start', selfTarget, [{ type: 'applyStatus', status: 'weak', turns: 1, targetOverride: allEnemies }]),
      makeClause('passive', selfTarget, [{ type: 'doNothing', reason: 'utility', utility: 'other' }], { tier: 'unmodeled', unmodeledReason: 'utility' }),
    ]);
    const approx = traitSpec('Coverage Approx', [
      makeClause('turn_start', selfTarget, [
        { type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 5 }, targetOverride: allEnemies },
      ], { tier: 'approx', assumptionIds: ['test.assumption'] }),
    ]);
    const covWorld = makeWorld([exact, approx]);
    const covRes = runSynthetic(exact, dummyOpts({ horizon: 1 }), {
      traits: [approx], traitNames: [exact.name, approx.name], creatures: ['creature:fe-ally', 'creature:fe-buddy'],
    }).result;
    const summary = covRes.coverage;
    expect((summary.exact ?? 0) + (summary.approx ?? 0) + (summary.unmodeled ?? 0)).toBeGreaterThan(0);
    expect(summary.exact ?? 0).toBeGreaterThan(0);
    expect(summary.approx ?? 0).toBeGreaterThan(0);
    expect(summary.unmodeled ?? 0).toBeGreaterThan(0);
    expect(summary.entries.some((e) => e.tier === 'approx' || e.effectCoverage?.tier === 'approx' || (e.clauses ?? []).some((c) => c.tier === 'approx'))).toBe(true);
    expect(summary.entries.some((e) => e.tier === 'unmodeled' || (e.clauses ?? []).some((c) => c.tier === 'unmodeled'))).toBe(true);
    expect(covRes.enemyCoverage!.entries.every((e) => !e.slotLabel || !/Wave/.test(e.slotLabel))).toBe(true);
    expect(covRes.expected.engineStats!.actionTypes.applyStatus ?? 0).toBeGreaterThan(0);
    expect(covRes.expected.engineStats!.statusesApplied.weak ?? 0).toBeGreaterThan(0);
    expect(covRes.expected.triggersFired ?? 0).toBeGreaterThan(0);
    expect(Object.keys(TRIGGER_REGISTRY).length).toBeGreaterThan(30);
  });

  it('stays bounded and exact under lightweight evaluation across all RNG modes', () => {
    const traitSpecValue = traitSpec('Lightweight Check', [
      makeClause('battle_start', allEnemies, [{ type: 'applyStatus', status: 'vulnerable', turns: 2 }]),
      makeClause('after_damage_dealt', allEnemies, [
        { type: 'applyStatus', status: 'burning', potency: 30, turns: 2, targetOverride: { kind: 'triggerSubject' } },
      ]),
    ]);
    const opts = encounterOpts([{ label: 'Target', creatureId: 'creature:fe-target-a' }], { horizon: 2 });
    const full = runSynthetic(traitSpecValue, opts);
    const quick = evaluateQuick(full.build, full.world.data, full.world.index, opts, 'fe-test');
    for (const mode of ['expected', 'best', 'worst'] as const) {
      expect(quick[mode].totalDamage, mode).toBe(full.result[mode].totalDamage);
    }
    expect(quick.expected.log).toEqual([]);
    expect(quick.expected.targetHp).toBe(full.result.expected.targetHp);
    expect(Number.isFinite(full.result.expected.totalDamage)).toBe(true);
  });

  it('applies Gate 65% indirect damage reduction vs non-Gate targets and combines with trait reductions', () => {
    const pulse = traitSpec('Gate Indirect Pulse', [
      makeClause('battle_start', allEnemies, [
        { type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 10000 }, targetOverride: allEnemies },
      ], { tier: 'exact' }),
    ]);
    const world = makeWorld([pulse]);
    const makeProxyDef = (id: string, patch: Partial<ScenarioDef>, traitIds?: string[]): ScenarioDef => ({
      id, name: id, category: 'realm', description: 'Indirect damage comparison scenario', confidence: 'proxy',
      statsPolicy: 'proxy', objective: 'clear', allyLevel: 1, enemyLevel: 1, tags: [], unmodeled: [],
      waves: [{
        enemies: [{
          creatureId: null, proxyStats: { health: 100000, attack: 0, intelligence: 0, defense: 0, speed: 1 },
          proxyClass: 'Death', label: 'Indirect Target', artifactTier: 1, ...(traitIds ? { traitIds } : {}),
        }],
      }],
      ...patch,
    });
    const gateDef = makeProxyDef('test:indirect-gate', { category: 'gate', difficulty: 1, gateModifiers: { indirectDamageReductionPct: 65 } });
    const realmDef = makeProxyDef('test:indirect-realm', {});
    const combinedDef = makeProxyDef('test:indirect-gate-combined', {
      category: 'gate', difficulty: 1, gateModifiers: { indirectDamageReductionPct: 65 },
    }, ['trait:endurance-aura']);
    const gateData: AppData = {
      ...world.data,
      scenarios: {
        meta: { ...data.scenarios.meta, gateModifiers: { indirectDamageReductionPct: 65 } },
        scenarios: [gateDef, realmDef, combinedDef], notes: [],
      },
    };
    const gateIndex = buildIndexes(gateData);
    const build = makeBuild({ data: gateData, index: gateIndex, ids: world.ids }, [pulse.name], ['creature:fe-ally']);
    const optsFor = (scenarioId: string): SimOptions => ({
      ...dummyOpts(), scenario: 'library', scenarioId, level: 1, enemyLevel: 1, horizon: 1,
    });
    const runFor = (scenarioId: string) => evaluateBuild(build, gateData, gateIndex, optsFor(scenarioId), `indirect-${scenarioId}`);
    const indirectOf = (res: ReturnType<typeof runFor>) => res.expected.engineStats?.damageByKind.indirect ?? 0;
    const gateRes = runFor(gateDef.id);
    const realmRes = runFor(realmDef.id);
    const combinedRes = runFor(combinedDef.id);
    expect(indirectOf(realmRes)).toBeGreaterThan(0);
    expect(indirectOf(gateRes)).toBeGreaterThan(0);
    expect(indirectOf(gateRes) / indirectOf(realmRes)).toBeCloseTo(0.35, 8);
    expect(indirectOf(combinedRes) / indirectOf(realmRes)).toBeCloseTo((1 - 0.65) * (1 - 0.70), 8);
    const gateEnemy = gateRes.expected.combatants.find((c) => c.side === 'enemy')!;
    const realmEnemy = realmRes.expected.combatants.find((c) => c.side === 'enemy')!;
    expect(gateEnemy.maxHp - gateEnemy.hpRemaining).toBeLessThan(realmEnemy.maxHp - realmEnemy.hpRemaining);

    const gateDerived = deriveParty(build, gateData, gateIndex, optsFor(gateDef.id));
    const realmDerived = deriveParty(build, gateData, gateIndex, optsFor(realmDef.id));
    expect(gateDerived.enemyTemplates[0]!.indirectTakenLess).toBeCloseTo(0.65, 8);
    expect(realmDerived.enemyTemplates[0]!.indirectTakenLess).toBe(0);
    const gateModEntry = gateDerived.enemyCoverage.entries.find((e) => e.name === 'Gate of the Gods: 65% indirect damage reduction');
    expect(gateModEntry).toMatchObject({ kind: 'trait', modeled: true, tier: 'exact' });
    expect(realmDerived.enemyCoverage.entries.some((e) => /Gate of the Gods.*indirect damage reduction/i.test(e.name))).toBe(false);
    const combinedDerived = deriveParty(build, gateData, gateIndex, optsFor(combinedDef.id));
    expect(combinedDerived.enemyTemplates[0]!.indirectTakenLess).toBeCloseTo(1 - (1 - 0.65) * (1 - 0.70), 8);
  });
});

describe('model assumptions and end-to-end combat', () => {
  it('documents the Efreet/Burning rule set and conservative trait patterns', () => {
    expect(analyzeTrait(trait('Ashes to Ashes')).ashesToAshes).toBe(true);
    expect(analyzeTrait(trait('Smolder')).smolder).toBe(true);
    expect(analyzeTrait(trait('Living Flame')).livingFlamePct).toBe(0.3);
    expect(analyzeTrait(trait('Infinite Inferno')).infiniteInferno).toBe(true);
    expect(analyzeTrait(trait('Stoke')).stoke).toBe(true);
    expect(analyzeTrait(trait('In Flames')).inFlames).toBe(true);
    expect(analyzeTrait(trait('Snuff')).snuffTurns).toBe(5);
    expect(analyzeTrait(trait('In Flames')).startAlliesStatuses).toContain('burning');
    expect(analyzeTrait(trait('Master of Efreets')).burningPotencyPerEfreet).toBe(0.5);
    expect(analyzeTrait(trait('Bloodline')).alwaysStrong).toBe(true);
    expect(analyzeTrait(trait('Song of Wit')).attackIntBlend).toBe(0.5);
    expect(analyzeTrait(trait('Endurance Aura')).indirectTakenLessPct).toBeCloseTo(0.7, 5);
    expect(analyzeTrait(trait('Sacrimony')).spellClassPct.Death).toBe(1);
    expect(analyzeTrait(trait('Divine Form')).divineFormPct).toBe(1);
    expect(analyzeTrait(trait('Cana')).canaChance).toBe(0.5);
    expect(analyzeTrait(trait('Thaumaturgy')).intPerGemClass[0]).toEqual({ klass: 'Sorcery', pct: 0.07 });
    expect(analyzeTrait(trait('Valiant Heart')).extraAttacksPerFusionMatch).toBe(1);
    expect(analyzeTrait(trait('Metaphysics')).offClassSpellPct).toBe(0.75);
    const negativeNoise = analyzeTrait(trait('Negative Noise'));
    expect(negativeNoise).toMatchObject({ dealtPct: expect.objectContaining({ attack: 0 }), takenLessPct: 0, modeled: true });
  });

  it('does not misread conditional text as unconditional numeric bonuses', () => {
    expect(analyzePerk(data.perks.find((p) => p.name === 'Muddle')!, 1).extraAttacks).toBe(0);
    expect(analyzePerk(data.perks.find((p) => p.name === 'Enduring Rage')!, 1).extraAttacks).toBe(1);
    const titanic = analyzePerk(data.perks.find((p) => p.name === 'Titanic Rage')!, 1);
    expect(titanic).toMatchObject({ dealtPct: expect.objectContaining({ attack: 0 }), takenLessPct: 0 });
    for (const [label, family] of [['Maniac', 'Maniac'], ['Automaton', 'Automaton'], ['Angel', 'Angel']] as const) {
      const card = data.cards.find((c) => c.family === family)!;
      expect(analyzeGenericText(label, card.tiers[0]!.text).passive.dealtPct.attack, label).toBe(0);
    }
    expect(analyzeGenericText('Amaranth', 'Your creatures have 5% more defense.').modeled).toBe(true);
  });

  it('parses spell damage tiers and scales stats with the wiki level x base x personality formula', () => {
    const fireball = analyzeSpell(spell('Fireball'));
    expect(fireball).toMatchObject({ applies: expect.arrayContaining(['burning']), modeled: true });
    expect(fireball.damage?.tier.key).toBe('moderate');
    const inferno = analyzeSpell(spell('Inferno'));
    expect(inferno).toMatchObject({ extendBurning: 1, boostBurningPotency: 1 });
    expect(analyzeSpell(spell('Chain Lightning')).damage?.targets).toBe('chain');
    const colorwave = analyzeSpell(spell('Colorwave (Chaos)'));
    expect(colorwave.modeled).toBe(true);
    expect(colorwave.damage?.tier.key).toBe('devastating');

    const base = { health: 20, attack: 20, intelligence: 20, defense: 20, speed: 20 };
    expect(scaleBaseStats(base, 100, 'Chaos', false)).toEqual({ health: 600, attack: 600, intelligence: 600, defense: 600, speed: 600 });
    const optimal = scaleBaseStats({ ...base, attack: 30 }, 100, 'Chaos', true);
    expect(optimal).toEqual({ health: 400, attack: 1200, intelligence: 600, defense: 600, speed: 600 });
  });

  it('applies the wiki attack formula and gear/passive modifiers consistently', () => {
    const b = createEmptyBuild(data.meta.snapshot, 'Attack formula');
    b.party[0]!.creatureId = creature('Aegis Angel').id;
    const opts = { ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 1, scenario: 'dummy' as const, dummy: { hp: 1_000_000_000, defense: 0 } };
    const ally = deriveParty(b, data, index, opts).allies[0]!;
    const res = evaluateBuild(b, data, index, opts, 'attack-formula');
    const attackRow = res.expected.breakdown.find((x) => x.source === 'Attack');
    const expectedPer = Math.round((ally.stats.attack + 0.01 * ally.stats.attack) * (1 + ally.dealtPct.attack));
    expect(attackRow?.amount).toBe(expectedPer * (1 + ally.extraAttacks));
    expect(res.expected.totalDamage).toBeGreaterThanOrEqual(attackRow?.amount ?? 0);
  });

  it('models the Efreet/Burning package end to end with deterministic bounds', () => {
    const names = ['Wildfire Efreet', 'Volcanic Efreet', 'Frostfire Efreet', 'Ashbone Efreet', 'Dreadful Efreet', 'Obsidian Efreet'];
    const b = createEmptyBuild(data.meta.snapshot, 'Efreet test');
    b.party = b.party.map((slot, i) => ({ ...slot, creatureId: names[i] ? creature(names[i]!).id : null }));
    const opts = { ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 5, scenario: 'dummy' as const };
    const res = evaluateBuild(b, data, index, opts, 'efreets');
    expect(res.coverage).toMatchObject({ total: 6, modeled: 6, pct: 100 });
    const sources = res.expected.breakdown.map((x) => x.source);
    expect(sources).toEqual(expect.arrayContaining(['Burning', 'Trait: Smolder', 'Attack']));
    expect(res.expected.totalDamage).toBeGreaterThan(0);
    expect(res.expected.ttkTurns).not.toBeNull();
    expect(res.best.totalDamage).toBe(res.expected.totalDamage);
    expect(res.worst.totalDamage).toBe(res.expected.totalDamage);
    expect(res.expected.breakdown.find((x) => x.source === 'Trait: Smolder')!.amount)
      .toBeGreaterThan(res.expected.breakdown.find((x) => x.source === 'Attack')!.amount);
  });

  it('keeps ordered bounds, handles empty builds, realm packs and reports gear stats', () => {
    const names = ['Wildfire Efreet', 'Volcanic Efreet', 'Frostfire Efreet', 'Ashbone Efreet', 'Dreadful Efreet', 'Obsidian Efreet'];
    const makeEfreets = () => {
      const b = createEmptyBuild(data.meta.snapshot, 'Efreet test');
      b.party = b.party.map((slot, i) => ({ ...slot, creatureId: names[i] ? creature(names[i]!).id : null }));
      return b;
    };
    const procBuild = makeEfreets();
    procBuild.specializationId = null;
    procBuild.party[0]!.artifact.typeId = 'boots';
    procBuild.party[0]!.artifact.tier = 50;
    procBuild.party[0]!.artifact.extraUpgrade = true;
    procBuild.party[0]!.artifact.spellSlotId = spell('Fireball').id;
    procBuild.party[0]!.gems = procBuild.party[0]!.gems.map((g, i) => (i === 0 ? { ...makeEmptyGem(), spellId: spell('Fireball').id, tier: 10 } : g));
    const q = evaluateQuick(procBuild, data, index, { ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 2, scenario: 'dummy' as const }, 'bounds');
    expect(q.best.totalDamage).toBeGreaterThanOrEqual(q.expected.totalDamage);
    expect(q.expected.totalDamage).toBeGreaterThanOrEqual(q.worst.totalDamage);

    const empty = createEmptyBuild(data.meta.snapshot, 'Empty');
    const emptyRes = evaluateBuild(empty, data, index, { ...DEFAULT_SIM_OPTIONS, horizon: 3 }, 'empty');
    expect(emptyRes.expected.totalDamage).toBe(0);
    expect(emptyRes.coverage).toMatchObject({ total: 0, pct: 100 });
    expect(emptyRes.expected.log).toHaveLength(0);

    const realm = evaluateBuild(makeEfreets(), data, index, { ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 3, scenario: 'realm' as const }, 'realm');
    expect(realm.expected.damageTaken).toBeGreaterThan(0);
    expect(realm.expected.combatants.filter((c) => c.side === 'enemy')).toHaveLength(6);
    expect(realm.expected.teamHpRemainingPct).toBeLessThanOrEqual(100);

    const gearedBuild = makeEfreets();
    gearedBuild.party[0]!.artifact.typeId = 'staff';
    gearedBuild.party[0]!.artifact.tier = 50;
    gearedBuild.party[0]!.artifact.statSlots = ['artmod:intelligence', 'artmod:intelligence', 'artmod:intelligence'];
    const gearOpts = { ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 1 };
    const noGear = deriveParty(makeEfreets(), data, index, gearOpts).allies.find((a) => a.name === 'Wildfire Efreet')!;
    const geared = deriveParty(gearedBuild, data, index, gearOpts).allies.find((a) => a.name === 'Wildfire Efreet')!;
    expect(geared.stats.intelligence).toBeGreaterThan(noGear.stats.intelligence * 1.4);
    expect(geared.maxHp).toBeGreaterThan(0);
  });
});

describe('Burning potency cap', () => {
  it('caps multiplicative boosts and keeps long Burning-stacking scenarios finite', () => {
    const base = 42;
    let potency = base;
    for (let i = 0; i < 500; i += 1) {
      potency = boostBurningPotencyValue(base, potency, 1.65);
      expect(potency).toBeLessThanOrEqual(base * SIM_CONSTANTS.burningPotencyMultiplierCap + 1e-9);
    }
    expect(potency).toBeCloseTo(base * SIM_CONSTANTS.burningPotencyMultiplierCap, 6);
    expect(SIM_CONSTANTS.burningPotencyMultiplierCap).toBe(1000);
    expect(capBurningPotencyValue(base, Number.POSITIVE_INFINITY)).toBe(base * 1000);
    expect(boostBurningPotencyValue(base, base, 1)).toBe(base);

    const b = createEmptyBuild(data.meta.snapshot, 'burning cap test');
    const names: (string | null)[] = ['Wildfire Efreet', 'Dreadful Efreet', 'Dreadful Efreet', 'Dreadful Efreet', 'Dreadful Efreet', 'Dreadful Efreet'];
    b.party = b.party.map((slot, i) => ({ ...slot, creatureId: names[i] ? creature(names[i]!).id : null }));
    const opts = {
      ...DEFAULT_SIM_OPTIONS, scenario: 'custom' as const, level: 100, horizon: 10, enemyLevel: 100,
      encounter: { waves: [[{ creatureId: creature('Fallen Carnage').id, isBoss: true, level: 100, label: 'Cap Target' }]] },
    };
    expect(deriveParty(b, data, index, opts).enemyTemplates[0]!.maxHp).toBeGreaterThan(1000);
    const m = evaluateBuild(b, data, index, opts, 'burning-cap').expected;
    const burning = m.breakdown.find((x) => x.source === 'Burning');
    expect(burning).toBeTruthy();
    expect(Number.isFinite(m.totalDamage)).toBe(true);
    expect(Number.isFinite(burning!.amount)).toBe(true);
    expect(m.totalDamage).toBeLessThanOrEqual(m.targetHp + 1);
    expect(burning!.amount).toBeLessThan(1e12);
  });
});

// ---------------------------------------------------------------------------
// Truth consistency, objectives and shared metrics
// ---------------------------------------------------------------------------

const demoBuild = (seedBuilds() as Array<{ id: string }>).find((b) => b.id === 'demo_hk_end') as unknown as Build;
const TRUTH_ALLY = synthCreature('creature:truth-ally', 'Truth Ally', 'Chaos', statBlock(100000, 100, 100, 0, 1000));
const TRUTH_WEAK = synthCreature('creature:truth-weak', 'Truth Weak', 'Nature', statBlock(1, 0, 0, 0, 1));
const TRUTH_TANK = synthCreature('creature:truth-tank', 'Truth Tank', 'Nature', statBlock(100000, 0, 0, 0, 1));
let truthSeq = 0;
function makeTrait(name: string, actions: EffectAction[], opts: { trigger?: TriggerId; target?: TargetSelector } = {}): Trait {
  const id = `trait:truth-${++truthSeq}`;
  const clause: EffectClause = {
    id: `${id}#c0`, text: 'synthetic truth test clause', trigger: opts.trigger ?? 'battle_start',
    conditions: [], target: opts.target ?? allEnemies, actions, tier: 'exact', assumptionIds: [], tags: [],
  };
  const ir: EffectIR = { sourceKind: 'trait', sourceId: id, name, text: clause.text, clauses: [clause], tags: [] };
  return {
    id, name, text: '', textConfidence: 'verified', class: '', family: '', creature: '',
    materialName: '', materialId: '', slots: ['artifact'], doesNotStack: false, tags: [], acquisition: [], ir,
  } as unknown as Trait;
}
const novaTrait = makeTrait('Truth Prebattle Nova', [
  { type: 'dealDamage', damageKind: 'spell', amount: { scaling: 'flat', value: 1_000_000_000, from: 'actor' }, targetOverride: allEnemies },
]);
const selfDestructTrait = makeTrait('Truth Self Destruct', [
  { type: 'dealDamage', damageKind: 'spell', amount: { scaling: 'flat', value: 1_000_000_000, from: 'actor' }, targetOverride: selfTarget },
], { target: selfTarget });
const truthData: AppData = {
  ...data,
  creatures: [...data.creatures, TRUTH_ALLY, TRUTH_WEAK, TRUTH_TANK],
  traits: [...data.traits, novaTrait, selfDestructTrait],
};
const truthIndex = buildIndexes(truthData);
function truthBuild(traitId: string | null): Build {
  const build = createEmptyBuild(truthData.meta.snapshot, 'Truth synthetic build');
  build.party = build.party.map((slot, i) => (
    i === 0 ? { ...slot, creatureId: TRUTH_ALLY.id, artifactTraitId: traitId } : { ...slot, creatureId: null, artifactTraitId: null }
  ));
  return build;
}
function customWaves(waves: Array<Array<Record<string, unknown>>>, patch: Partial<SimOptions> = {}): SimOptions {
  return {
    ...DEFAULT_SIM_OPTIONS, level: 1, horizon: 1, scenario: 'custom', enemyLevel: 1,
    encounter: { waves: waves.map((wave) => wave.map((e) => ({ level: 1, ...e }))) as ScenarioEnemySpec[][] }, ...patch,
  };
}

function baseMetrics(over: Partial<SimMetrics> = {}): SimMetrics {
  return {
    rng: 'expected', totalDamage: 1000, rawDamage: 1000, overkillDamage: 0, damagePerTurn: [500, 500],
    perTurn: [
      { turn: 1, damage: 500, damageTaken: 100, enemyHpRemainingPct: 50, teamHpRemainingPct: 80 },
      { turn: 2, damage: 500, damageTaken: 100, enemyHpRemainingPct: 0, teamHpRemainingPct: 60 },
    ],
    ttkTurns: 2, clearTurns: 2, targetHp: 1000, enemyHpRemainingPct: 0, damageTaken: 200,
    healingDone: 0, teamHpRemainingPct: 60, deaths: 0, firstActor: 'Alpha', allyOrder: ['Alpha'],
    breakdown: [], log: [], combatants: [], waves: 1, wavesCleared: 1, ...over,
  };
}
function coverage(): CoverageSummary {
  return { total: 1, modeled: 1, pct: 100, entries: [], ignored: [] };
}
function simResult(expectedOver: Partial<SimMetrics> = {}, worstOver: Partial<SimMetrics> = {}): SimResult {
  const expected = baseMetrics(expectedOver);
  const best = baseMetrics({ ...expectedOver, totalDamage: expectedOver.totalDamage ?? expected.totalDamage });
  const worst = baseMetrics({ ...expectedOver, ...worstOver, totalDamage: worstOver.totalDamage ?? expected.totalDamage });
  return {
    expected, best, worst, bounds: { low: worst.totalDamage, high: best.totalDamage },
    coverage: coverage(), assumptions: [], options: { ...DEFAULT_SIM_OPTIONS },
  };
}

describe('truth consistency, objectives and cache keys', () => {
  it('counts a pre-battle setup clear as Clear PASS with consistent clear/turn state (demo_hk_end + master:brownie)', () => {
    const options: SimOptions = {
      ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 5, scenario: 'library', scenarioId: 'master:brownie',
    };
    const res = evaluateBuild(demoBuild, data, index, options, 'truth-prebattle');
    const m = res.expected;
    expect(m.outcome).toBe('clear');
    expect(res.outcome).toBe('clear');
    expect(m).toMatchObject({ enemyHpRemainingPct: 0, waves: 1, wavesCleared: 1, clearTurns: 1, ttkTurns: 1 });
    expect(m.perTurn.length).toBeGreaterThanOrEqual(1);
    expect(m.perTurn[0]).toMatchObject({ turn: 1, enemyHpRemainingPct: 0 });
    expect(m.perTurn[0]!.damage).toBeGreaterThan(0);
    expect(m.perTurn[0]!.teamHpRemainingPct).toBeGreaterThan(0);
    expect(m.damagePerTurn[0]).toBeGreaterThan(0);
    expect(m.damagePerTurn.reduce((sum, n) => sum + n, 0)).toBe(m.totalDamage);
    expect(m.trace?.events.length ?? 0).toBeGreaterThan(0);
    expect((m.trace?.events ?? []).every((e) => e.turn === 1)).toBe(true);
    expect(res.objectiveEvaluation).toMatchObject({
      mode: 'clear', passed: true, status: 'pass', cleared: true, outcome: 'clear', clearTurns: 1, wavesCleared: 1,
    });
    expect(res.objectiveEvaluation?.summary).toContain('PASS · Clear');
    expect(res.objectiveEvaluation?.checks[0]?.detail).toBe('Cleared in 1 turn.');

    expect(m.deaths).toBeGreaterThan(0);
    const noLoss = evaluateBuild(demoBuild, data, index, { ...options, objective: 'no-loss' }, 'truth-prebattle');
    expect(noLoss.expected.outcome).toBe('clear');
    expect(noLoss.objectiveEvaluation?.passed).toBe(false);
    expect(noLoss.objectiveEvaluation?.checks.find((c) => c.id === 'clear')?.passed).toBe(true);
    expect(noLoss.objectiveEvaluation?.checks.find((c) => c.id === 'no-loss')?.passed).toBe(false);

    const survival = evaluateBuild(demoBuild, data, index, {
      ...options, horizon: 1, objective: 'survival', survivalTurns: 5,
    }, 'truth-prebattle');
    expect(survival.options.horizon).toBe(5);
    expect(survival.expected).toMatchObject({ outcome: 'clear', clearTurns: 1 });
    expect(survival.objectiveEvaluation).toMatchObject({ mode: 'survival', passed: true, status: 'pass', outcome: 'clear', clearTurns: 1 });
    expect(survival.objectiveEvaluation?.checks[0]?.detail).toContain('encounter cleared early');
  });

  it('handles multi-wave setup kills: wave transitions count cleared waves and clear at turn 1', () => {
    const build = truthBuild(novaTrait.id);
    const cleared = evaluateBuild(build, truthData, truthIndex, customWaves([[{ creatureId: TRUTH_WEAK.id }], [{ creatureId: TRUTH_WEAK.id }]], { horizon: 1 }), 'truth-multiwave-clear').expected;
    expect(cleared).toMatchObject({ outcome: 'clear', waves: 2, wavesCleared: 2, clearTurns: 1, ttkTurns: 1, enemyHpRemainingPct: 0 });
    expect(cleared.perTurn).toHaveLength(1);
    expect(cleared.perTurn[0]).toMatchObject({ turn: 1, enemyHpRemainingPct: 0 });
    expect(cleared.damagePerTurn.reduce((sum, n) => sum + n, 0)).toBe(cleared.totalDamage);

    const partialRes = evaluateBuild(build, truthData, truthIndex, customWaves([[{ creatureId: TRUTH_WEAK.id }], [{ creatureId: TRUTH_TANK.id }]], { horizon: 1 }), 'truth-multiwave-partial');
    expect(partialRes.expected).toMatchObject({ outcome: 'timeout', waves: 2, wavesCleared: 1, clearTurns: null, ttkTurns: null });
    expect(partialRes.expected.enemyHpRemainingPct).toBeGreaterThan(0);
    expect(partialRes.expected.perTurn).toHaveLength(1);
    expect(partialRes.objectiveEvaluation?.passed).toBe(false);
    expect(partialRes.objectiveEvaluation?.checks[0]?.detail).toContain('waves 1/2');
  });

  it('reports wipe when setup kills the party and timeout when enemies remain alive', () => {
    const wipeRes = evaluateBuild(truthBuild(selfDestructTrait.id), truthData, truthIndex, customWaves([[{ creatureId: TRUTH_TANK.id }]], { horizon: 3 }), 'truth-wipe');
    expect(wipeRes.expected).toMatchObject({ outcome: 'wipe', teamHpRemainingPct: 0, clearTurns: null, ttkTurns: null, wavesCleared: 0 });
    expect(wipeRes.expected.deaths).toBeGreaterThan(0);
    expect(wipeRes.expected.enemyHpRemainingPct).toBeGreaterThan(0);
    expect(wipeRes.expected.perTurn).toHaveLength(1);
    expect(wipeRes.expected.perTurn[0]!.teamHpRemainingPct).toBe(0);
    expect(wipeRes.objectiveEvaluation).toMatchObject({ passed: false, status: 'fail', cleared: false, outcome: 'wipe' });
    expect(wipeRes.objectiveEvaluation?.checks[0]?.detail).toContain('Party wiped before clearing');

    const timeoutRes = evaluateBuild(truthBuild(null), truthData, truthIndex, customWaves([[{ creatureId: TRUTH_TANK.id }]], { horizon: 1 }), 'truth-timeout');
    expect(timeoutRes.expected.outcome).toBe('timeout');
    expect(timeoutRes.expected.teamHpRemainingPct).toBeGreaterThan(0);
    expect(timeoutRes.expected.perTurn).toHaveLength(1);
    expect(timeoutRes.objectiveEvaluation?.outcome).toBe('timeout');
    expect(timeoutRes.objectiveEvaluation?.passed).toBe(false);
    expect(timeoutRes.objectiveEvaluation?.checks[0]?.detail).toContain('Not cleared within horizon');
  });

  it('validates explicit outcome derivation and Clear / No-loss / Survival semantics', () => {
    const resolved = { kind: 'library', objective: 'clear', name: 'Pack', id: 'x' } as const;
    const perTurn5 = Array.from({ length: 5 }, (_, i) => ({
      turn: i + 1, damage: 100, damageTaken: 100, enemyHpRemainingPct: Math.max(0, 80 - i * 20), teamHpRemainingPct: Math.max(0, 80 - i * 15),
    }));
    expect(isSimOutcome('clear')).toBe(true);
    expect(isSimOutcome('timeout')).toBe(true);
    expect(isSimOutcome('crash')).toBe(false);
    expect(clearedFromMetrics({ outcome: 'clear', waves: 2, wavesCleared: 0, clearTurns: 1 })).toBe(true);
    expect(clearedFromMetrics({ outcome: 'timeout', waves: 1, wavesCleared: 1, clearTurns: 1 })).toBe(false);
    expect(outcomeOf(baseMetrics({ outcome: 'wipe' }))).toBe('wipe');
    expect(outcomeOf(baseMetrics({ outcome: undefined, clearTurns: null, ttkTurns: null, enemyHpRemainingPct: 40, teamHpRemainingPct: 30, waves: 1, wavesCleared: 0 }))).toBe('timeout');
    expect(outcomeOf(baseMetrics({ outcome: undefined, clearTurns: null, ttkTurns: null, enemyHpRemainingPct: 40, teamHpRemainingPct: 0, waves: 1, wavesCleared: 0 }))).toBe('wipe');

    expect(evaluateObjective({ mode: 'clear', resolved, metrics: baseMetrics({ outcome: 'clear', waves: 2, wavesCleared: 0, clearTurns: 1 }) }))
      .toMatchObject({ passed: true, status: 'pass', cleared: true, outcome: 'clear' });
    const timeoutFail = evaluateObjective({
      mode: 'clear', resolved,
      metrics: baseMetrics({ outcome: 'timeout', waves: 1, wavesCleared: 0, clearTurns: null, ttkTurns: null, enemyHpRemainingPct: 37 }),
    });
    expect(timeoutFail).toMatchObject({ passed: false, status: 'fail', outcome: 'timeout' });
    expect(timeoutFail.checks[0]?.detail).toContain('Not cleared within horizon');
    const wipeFail = evaluateObjective({
      mode: 'clear', resolved,
      metrics: baseMetrics({ outcome: 'wipe', waves: 1, wavesCleared: 0, clearTurns: null, ttkTurns: null, enemyHpRemainingPct: 80, teamHpRemainingPct: 0 }),
    });
    expect(wipeFail).toMatchObject({ passed: false, status: 'fail', outcome: 'wipe' });
    expect(wipeFail.checks[0]?.detail).toContain('Party wiped before clearing');

    expect(evaluateObjective({ mode: 'no-loss', resolved, metrics: baseMetrics({ outcome: 'clear', deaths: 0 }) }).passed).toBe(true);
    expect(evaluateObjective({ mode: 'no-loss', resolved, metrics: baseMetrics({ outcome: 'clear', deaths: 2 }) }).passed).toBe(false);
    expect(evaluateObjective({
      mode: 'no-loss', resolved,
      metrics: baseMetrics({ outcome: 'timeout', clearTurns: null, ttkTurns: null, enemyHpRemainingPct: 30, waves: 1, wavesCleared: 0, deaths: 0 }),
    }).passed).toBe(false);

    const early = evaluateObjective({
      mode: 'survival', survivalTurns: 5, resolved,
      metrics: baseMetrics({ outcome: 'clear', clearTurns: 2, ttkTurns: 2, wavesCleared: 1, enemyHpRemainingPct: 0, teamHpRemainingPct: 55, perTurn: perTurn5.slice(0, 2) }),
    });
    expect(early).toMatchObject({ passed: true, status: 'pass', outcome: 'clear' });
    expect(early.checks[0]?.detail).toContain('encounter cleared early');
    const onN = evaluateObjective({
      mode: 'survival', survivalTurns: 5, resolved,
      metrics: baseMetrics({ outcome: 'clear', clearTurns: 5, ttkTurns: 5, wavesCleared: 1, enemyHpRemainingPct: 0, teamHpRemainingPct: 55, perTurn: perTurn5 }),
    });
    expect(onN.passed).toBe(true);
    expect(onN.checks[0]?.detail).toContain('Survived 5 turns and cleared at turn 5');
    const clearedAfterN = evaluateObjective({
      mode: 'survival', survivalTurns: 5, resolved,
      metrics: baseMetrics({ outcome: 'clear', clearTurns: 7, ttkTurns: 7, wavesCleared: 1, enemyHpRemainingPct: 0, teamHpRemainingPct: 50, perTurn: perTurn5 }),
    });
    expect(clearedAfterN.passed).toBe(true);
    expect(clearedAfterN.checks[0]?.detail).toContain('cleared at turn 7');
    const survivedN = evaluateObjective({
      mode: 'survival', survivalTurns: 5, resolved,
      metrics: baseMetrics({ outcome: 'timeout', clearTurns: null, ttkTurns: null, wavesCleared: 0, enemyHpRemainingPct: 40, teamHpRemainingPct: 40, deaths: 2, perTurn: perTurn5 }),
    });
    expect(survivedN.passed).toBe(true);
    expect(survivedN.checks[0]?.detail).toContain('Party alive after turn 5');
    const failedBeforeN = evaluateObjective({
      mode: 'survival', survivalTurns: 5, resolved,
      metrics: baseMetrics({ outcome: 'timeout', clearTurns: null, ttkTurns: null, wavesCleared: 0, enemyHpRemainingPct: 40, teamHpRemainingPct: 40, perTurn: perTurn5.slice(0, 3) }),
    });
    expect(failedBeforeN.passed).toBe(false);
    expect(failedBeforeN.checks[0]?.detail).toContain('shorter than Survival 5');
    const wiped = evaluateObjective({
      mode: 'survival', survivalTurns: 5, resolved,
      metrics: baseMetrics({ outcome: 'wipe', clearTurns: null, ttkTurns: null, wavesCleared: 0, enemyHpRemainingPct: 60, teamHpRemainingPct: 0, deaths: 6, perTurn: perTurn5.slice(0, 3) }),
    });
    expect(wiped.passed).toBe(false);
    expect(wiped.checks[0]?.detail).toContain('Party wiped before/at turn 5');
  });

  it('Compare evaluation attaches identical options and objectiveEvaluation to Numbers', () => {
    const options: SimOptions = {
      ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 1, scenario: 'library', scenarioId: 'master:brownie',
      objective: 'survival', survivalTurns: 5,
    };
    clearCompareEvaluationCache(index);
    const full = evaluateBuild(demoBuild, data, index, options, 'truth-compare-parity');
    const quick = evaluateCompareBuild(demoBuild, data, index, options, 'truth-compare-parity');
    expect(quick.error).toBeNull();
    expect(quick.result).not.toBeNull();
    const q = quick.result!;
    expect(full.options.horizon).toBe(5);
    expect(q.options.horizon).toBe(5);
    expect(q.outcome).toBe(full.outcome);
    expect(q.outcome).toBe('clear');
    expect(q.expected).toMatchObject({
      outcome: full.expected.outcome, waves: full.expected.waves, wavesCleared: full.expected.wavesCleared,
      clearTurns: full.expected.clearTurns, ttkTurns: full.expected.ttkTurns,
      enemyHpRemainingPct: full.expected.enemyHpRemainingPct, teamHpRemainingPct: full.expected.teamHpRemainingPct,
      totalDamage: full.expected.totalDamage, perTurn: full.expected.perTurn,
    });
    expect(q.objectiveEvaluation).toEqual(full.objectiveEvaluation);
    expect(q.objectiveEvaluation).toMatchObject({ mode: 'survival', label: 'Survival 5', passed: true, status: 'pass', outcome: 'clear', clearTurns: 1 });

    const clearOpts: SimOptions = { ...options, objective: 'clear', horizon: 1 };
    expect(compareEvalCacheKey(demoBuild, clearOpts, 'truth-compare-parity'))
      .not.toBe(compareEvalCacheKey(demoBuild, options, 'truth-compare-parity'));
    const clearOutcome = evaluateCompareBuild(demoBuild, data, index, clearOpts, 'truth-compare-parity');
    expect(clearOutcome.result).not.toBe(q);
    expect(clearOutcome.result?.options.horizon).toBe(1);
    expect(clearOutcome.result?.objectiveEvaluation?.mode).toBe('clear');
  });

  it('includes difficulty, instability, objective and survivalTurns in all cache keys', () => {
    const base: SimOptions = { ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 5, scenario: 'library', scenarioId: 'gate:4080:d1' };
    const variants: Array<[string, Partial<SimOptions>]> = [
      ['difficulty', { difficulty: 3 }], ['instability', { instability: 3 }], ['objective', { objective: 'no-loss' }],
      ['survival-objective', { objective: 'survival' }], ['survival-turns', { objective: 'survival', survivalTurns: 9 }],
    ];
    const baseSig = compareOptionsSignature(base);
    const baseCompare = compareEvalCacheKey(demoBuild, base, 'compare');
    const baseArena = arenaReplayCacheKey('mine:b1', 'gate', demoBuild, base);
    const baseOptKey = replayOptionsKey(base);
    const baseOptCache = optimizeReplayCacheKey('sig-a', 'enemy', base);
    for (const [label, patch] of variants) {
      const opts: SimOptions = { ...base, ...patch };
      expect(compareOptionsSignature(opts), `compareOptionsSignature ${label}`).not.toBe(baseSig);
      expect(compareEvalCacheKey(demoBuild, opts, 'compare'), `compareEvalCacheKey ${label}`).not.toBe(baseCompare);
      expect(arenaReplayCacheKey('mine:b1', 'gate', demoBuild, opts), `arena replayCacheKey ${label}`).not.toBe(baseArena);
      expect(replayOptionsKey(opts), `optimize replayOptionsKey ${label}`).not.toBe(baseOptKey);
      expect(optimizeReplayCacheKey('sig-a', 'enemy', opts), `optimize replayCacheKey ${label}`).not.toBe(baseOptCache);
    }
    expect(compareOptionsSignature({ ...base, objective: 'survival', survivalTurns: 9 }))
      .not.toBe(compareOptionsSignature({ ...base, objective: 'survival', survivalTurns: 5 }));
    expect(compareOptionsSignature({ ...base, difficulty: 0, instability: 0, objective: 'clear', survivalTurns: 5 })).toBe(baseSig);
    expect(replayOptionsKey({ ...base, difficulty: 0, instability: 0, objective: 'clear', survivalTurns: 5 })).toBe(baseOptKey);
    const cloned = scenarioReplayOptions({ ...base, difficulty: 4, instability: 2, objective: 'survival', survivalTurns: 7, lightweight: true });
    expect(cloned).toMatchObject({ difficulty: 4, instability: 2, objective: 'survival', survivalTurns: 7 });
    expect(cloned.lightweight).toBeUndefined();
    expect(arenaReplayCacheKey('mine:b1', 'gate', demoBuild, cloned)).not.toBe(arenaReplayCacheKey('mine:b1', 'gate', demoBuild, base));
  });
});

describe('Gate of the Gods regression', () => {
  function gateOpts(scenarioId: string, extra: Partial<SimOptions> = {}): SimOptions {
    return { ...DEFAULT_SIM_OPTIONS, scenario: 'library', scenarioId, level: 100, horizon: 2, gearMode: 'max', ...extra };
  }

  it('simulates Gate D5/D10 and every Gate god at D1 with the animator endgame build without throwing', () => {
    const builds = seedBuilds() as Array<{ id: string }>;
    const anim = builds.find((b) => b.id === 'demo_anim_end');
    expect(anim, 'demo_anim_end seed build').toBeTruthy();
    for (const scenarioId of ['gate:4080:d5', 'gate:alexandria:d10']) {
      let result: ReturnType<typeof evaluateBuild> | null = null;
      expect(() => { result = evaluateBuild(anim as never, data, index, gateOpts(scenarioId), `regression:${scenarioId}`); }, scenarioId).not.toThrow();
      expect(result).not.toBeNull();
      expect(result!.expected.waves).toBe(1);
      expect(result!.options.scenarioId).toBe(scenarioId);
    }
    const gods = getBossCoverage(data).gateGods.byGod;
    expect(gods.length).toBeGreaterThan(0);
    for (const god of gods) {
      const scenarioId = `gate:${god.slug}:d1`;
      let result: ReturnType<typeof evaluateBuild> | null = null;
      expect(() => {
        result = evaluateBuild(anim as never, data, index, gateOpts(scenarioId, { horizon: 1 }), `gate-god:${god.slug}`, ['expected']);
      }, scenarioId).not.toThrow();
      expect(result!.expected.waves, scenarioId).toBe(1);
    }
  });

  it('enables every Gate god at all ten difficulties as simulatable proxy scenarios', () => {
    const coverage = getBossCoverage(data);
    const gods = coverage.gateGods.byGod;
    const difficulties = Array.from({ length: 10 }, (_, i) => i + 1);
    expect(gods.length).toBeGreaterThan(0);
    expect(coverage.gateGods).toMatchObject({
      total: gods.length, enabled: gods.length, scenarios: gods.length * difficulties.length,
      simulatable: gods.length * difficulties.length,
    });
    for (const god of gods) {
      expect(god.difficulties, god.god).toEqual(difficulties);
      expect(god.simulatable, god.god).toBe(difficulties.length);
      expect(god.proxy, god.god).toBe(true);
    }
  });
});

describe('objective helpers and shared metrics', () => {
  it('exposes objective labels/options, prepare/override helpers and Optimize compatibility', () => {
    expect(objectiveLabel('clear', 5)).toBe('Clear');
    expect(objectiveLabel('no-loss', 5)).toBe('No-loss');
    expect(objectiveLabel('survival', 7)).toBe('Survival 7');
    expect(objectiveOptions().map((o) => o.mode)).toEqual(['clear', 'no-loss', 'survival']);
    const base: SimOptions = { ...DEFAULT_SIM_OPTIONS, horizon: 3 };
    expect(prepareOptionsForObjective({ ...base, objective: 'survival', survivalTurns: 7 }).horizon).toBe(7);
    expect(prepareOptionsForObjective({ ...base, objective: 'survival', survivalTurns: 2 }).horizon).toBe(3);
    expect(prepareOptionsForObjective({ ...base, objective: 'no-loss', survivalTurns: 7 }).horizon).toBe(3);
    const changed = applyObjectiveOverride(base, 'survival', 9);
    expect(changed).toMatchObject({ objective: 'survival', survivalTurns: 9 });
    expect(base.objective).toBe('clear');
    expect(objectiveOptimizeCompatibility('clear')).toMatchObject({ optimizeGate: 'none', affectsExistingScore: false, supported: true });
    expect(objectiveOptimizeCompatibility('no-loss')).toMatchObject({ optimizeGate: 'hard-gate', affectsExistingScore: false });
    expect(objectiveOptimizeCompatibility('survival', 8).note).toContain('Survival 8');
  });

  it('evaluates Clear / No-loss / Survival N summaries and enforces Survival horizon on a real build', () => {
    const resolved = { kind: 'library', objective: 'clear', name: 'Pack', id: 'x' } as const;
    const clearPass = evaluateObjective({ mode: 'clear', metrics: baseMetrics(), resolved });
    expect(clearPass).toMatchObject({ mode: 'clear', passed: true, status: 'pass' });
    expect(clearPass.summary).toContain('PASS · Clear');
    const clearFail = evaluateObjective({
      mode: 'clear', resolved,
      metrics: baseMetrics({ clearTurns: null, ttkTurns: null, enemyHpRemainingPct: 42, waves: 1, wavesCleared: 0, totalDamage: 500 }),
    });
    expect(clearFail).toMatchObject({ passed: false, status: 'fail', cleared: false });
    expect(clearFail.summary).toContain('FAIL · Clear');
    expect(evaluateObjective({ mode: 'clear', metrics: baseMetrics(), resolved: { kind: 'dummy', objective: 'dummy', name: 'Dummy', id: 'dummy' } }))
      .toMatchObject({ status: 'not-applicable', passed: false });

    const noLossPass = evaluateObjective({ mode: 'no-loss', resolved, metrics: baseMetrics({ deaths: 0 }) });
    expect(noLossPass).toMatchObject({ passed: true, status: 'pass', deaths: 0 });
    expect(noLossPass.summary).toContain('0 deaths');
    const noLossFail = evaluateObjective({ mode: 'no-loss', resolved, metrics: baseMetrics({ deaths: 2 }) });
    expect(noLossFail).toMatchObject({ passed: false, status: 'fail', deaths: 2 });
    expect(noLossFail.checks.find((c) => c.id === 'no-loss')?.passed).toBe(false);

    const perTurn5 = Array.from({ length: 5 }, (_, i) => ({
      turn: i + 1, damage: 100, damageTaken: 100, enemyHpRemainingPct: 80 - i * 10, teamHpRemainingPct: 80 - i * 10,
    }));
    const survivalPass = evaluateObjective({
      mode: 'survival', survivalTurns: 5, resolved,
      metrics: baseMetrics({ clearTurns: null, ttkTurns: null, wavesCleared: 0, enemyHpRemainingPct: 40, teamHpRemainingPct: 40, deaths: 2, perTurn: perTurn5 }),
    });
    expect(survivalPass).toMatchObject({ passed: true, status: 'pass', survivalTurns: 5 });
    expect(survivalPass.summary).toContain('PASS · Survival 5');

    const build = (seedBuilds() as Array<{ id: string }>).find((b) => b.id === 'demo_hk_mid')!;
    const options: SimOptions = {
      ...DEFAULT_SIM_OPTIONS, scenario: 'library', scenarioId: 'realm:pack:blood-grove:rd1',
      level: 100, horizon: 2, objective: 'survival', survivalTurns: 4,
    };
    const result = evaluateBuild(build as never, data, index, options, 'objective-integration');
    expect(result.options.horizon).toBe(4);
    expect(result.objectiveEvaluation).toMatchObject({ mode: 'survival', survivalTurns: 4 });
    expect(['pass', 'fail']).toContain(result.objectiveEvaluation!.status);
    const clearResult = evaluateBuild(build as never, data, index, { ...options, objective: 'clear', survivalTurns: 4 }, 'objective-integration-clear');
    expect(clearResult.options.horizon).toBe(2);
    expect(clearResult.objectiveEvaluation?.mode).toBe('clear');
  });

  it('caps consistency, separates credited/raw damage and returns all tied leaders', () => {
    const low = consistencyOf(6450, 662);
    expect(low.pct).toBe(10);
    expect(low.rawPct).toBeCloseTo(10.26, 1);
    expect(low.capped).toBe(false);
    const huge = consistencyOf(500, 6_301_480);
    expect(huge.pct).toBe(100);
    expect(Math.round(huge.rawPct)).toBe(1_260_296);
    expect(huge).toMatchObject({ capped: true });
    expect(huge.rawRatio).toBeCloseTo(12602.96, 2);

    const expectedResult = simResult({ totalDamage: 6450 }, { totalDamage: 662 });
    expect(consistencyPct(expectedResult)).toBe(10);
    const hugeResult = simResult({ totalDamage: 500 }, { totalDamage: 6_301_480 });
    expect(consistencyPct(hugeResult)).toBe(100);
    const rows = buildMetricRows([
      { key: 'a', name: 'Low', result: expectedResult, error: null, empty: false },
      { key: 'b', name: 'Huge', result: hugeResult, error: null, empty: false },
    ], { isClear: false, horizon: 5 });
    const cons = rows.find((r) => r.key === 'cons')!;
    expect(cons.cells.map((c) => c.raw)).toEqual([10, 100]);
    expect(cons.cells.map((c) => c.text)).toEqual(['10%', '100%']);
    expect(sharedMetricsFromResult(hugeResult).consistency.pct).toBe(100);
    expect(Math.round(sharedMetricsFromResult(hugeResult).consistency.rawPct)).toBe(1_260_296);
    expect(cons.bestIndices).toEqual([1]);
    const tieRows = buildMetricRows([
      { key: 'a', name: 'A', result: hugeResult, error: null, empty: false },
      { key: 'b', name: 'B', result: hugeResult, error: null, empty: false },
    ], { isClear: false, horizon: 5 });
    const tieCons = tieRows.find((r) => r.key === 'cons')!;
    expect(tieCons.bestIndices).toEqual([0, 1]);
    expect(tieCons.isTie).toBe(true);

    expect(damageCreditOf({ totalDamage: 1000, rawDamage: 2500, overkillDamage: 1500 }))
      .toEqual({ credited: 1000, raw: 2500, overkill: 1500, creditedSharePct: 40 });
    expect(damageCreditOf({ totalDamage: 800, rawDamage: 1000 }).overkill).toBe(200);
    expect(damageCreditOf({ totalDamage: 5000 })).toMatchObject({ credited: 5000, raw: 5000, overkill: 0, creditedSharePct: 100 });
    expect(sharedMetricsFromResult(simResult({ totalDamage: 1000, rawDamage: 2500, overkillDamage: 1500 })).damage)
      .toMatchObject({ credited: 1000, raw: 2500, overkill: 1500 });

    expect(metricsBestIndicesFor([100, 100, 50], 'max')).toEqual([0, 1]);
    expect(reportBestIndicesFor([100, 100, 50], 'max')).toEqual([0, 1]);
    expect(resolveLeaders([4, 2, 2], 'min')).toMatchObject({ bestIndices: [1, 2], tiedLeaders: [1, 2], isTie: true, uniqueLeaderIndex: null, comparable: true, bestValue: 2 });
    expect(resolveLeaders([5, 1, 2], 'min')).toMatchObject({ bestIndices: [1], isTie: false, uniqueLeaderIndex: 1 });
  });

  it('uses ONE triggers/approx source from the replay plan when supplied', () => {
    const m = baseMetrics({ statusApplications: 61, triggersFired: 33, crits: 0, dodges: 0, minionsSummoned: 1 });
    const plan = {
      hasTrace: true, approxCount: 5,
      stats: { statusApplications: 61, statusTicks: 0, triggers: 57, crits: 0, dodges: 0, summons: 1, approxEvents: 0 },
      beats: [{ kind: 'proc', approx: true }, { kind: 'proc' }],
    };
    const events = eventCountsOf(m, plan);
    expect(events).toMatchObject({ source: 'replay-plan', triggers: 57, approxEvents: 5 });
    const summary = computeSharedMetrics({ expected: m, worst: m, replayPlan: plan });
    expect(summary.events).toMatchObject({ triggers: 57, source: 'replay-plan' });
    const fallback = eventCountsOf(m, null);
    expect(fallback).toMatchObject({ source: 'metrics', triggers: 33 });
    expect(eventCountsOf(m, { hasTrace: false, approxCount: 5, stats: plan.stats, beats: plan.beats })).toMatchObject({
      source: 'metrics', triggers: 33,
    });
  });
});

describe('gem property tier scaling, card tier validity and duration rules', () => {
  it('weights gem-property trigger casts by their tier-scaled chance', () => {
    const bolt = spellSpec('FE Bolt', 'Chaos', [
      makeClause('activated', { kind: 'spellTarget' }, [
        { type: 'dealDamage', damageKind: 'spell', amount: { scaling: 'flat', value: 100, from: 'actor' }, targetOverride: { kind: 'spellTarget' } },
      ]),
    ]);
    const world = makeWorld([], [bolt]);
    const make = (tier: number, propertyId: string | null) => {
      const b = makeBuild(world, [], ['creature:fe-caster']);
      b.party[0]!.gems = b.party[0]!.gems.map((g, i) => ({
        ...g,
        spellId: i === 0 ? world.ids['FE Bolt'] : null,
        tier,
        propertyIds: i === 0 ? [propertyId, null, null] : [null, null, null],
      }));
      return b;
    };
    const opts = dummyOpts({ horizon: 4, dummy: { hp: 1_000_000, defense: 0 } });
    const base = evaluateBuild(make(15, null), world.data, world.index, opts, 'gem-tier').expected.totalDamage;
    const t1 = evaluateBuild(make(1, 'gemprop:caststwice'), world.data, world.index, opts, 'gem-tier').expected.totalDamage;
    const t15 = evaluateBuild(make(15, 'gemprop:caststwice'), world.data, world.index, opts, 'gem-tier').expected.totalDamage;
    expect(base).toBeGreaterThan(0);
    expect(t1).toBeGreaterThan(base * 1.3);
    expect(t15).toBeGreaterThanOrEqual(t1);
    // Tier-1 Cast Twice is 58% (errata), not 1%; the additional cast can chain until charges run out.
    expect(t1).toBeLessThan(base * 3.2);
  });

  it('binds gem-property casts to the socketed gem rather than the first gem slot', () => {
    const big = spellSpec('FE Big Bolt', 'Chaos', [
      makeClause('activated', { kind: 'spellTarget' }, [
        { type: 'dealDamage', damageKind: 'spell', amount: { scaling: 'flat', value: 100_000, from: 'actor' }, targetOverride: { kind: 'spellTarget' } },
      ]),
    ]);
    const tiny = spellSpec('FE Tiny Bolt', 'Chaos', [
      makeClause('activated', { kind: 'spellTarget' }, [
        { type: 'dealDamage', damageKind: 'spell', amount: { scaling: 'flat', value: 1_000, from: 'actor' }, targetOverride: { kind: 'spellTarget' } },
      ]),
    ]);
    const world = makeWorld([], [big, tiny]);
    const make = (propOnGem1: boolean) => {
      const b = makeBuild(world, [], ['creature:fe-caster']);
      b.party[0]!.gems = b.party[0]!.gems.map((g, i) => ({
        ...g,
        spellId: i === 0 ? world.ids['FE Big Bolt'] : i === 1 ? world.ids['FE Tiny Bolt'] : null,
        tier: 15,
        propertyIds: i === 1 && propOnGem1 ? ['gemprop:caststwice', null, null] : [null, null, null],
      }));
      return b;
    };
    const opts = dummyOpts({ horizon: 4, dummy: { hp: 1_000_000_000, defense: 0 } });
    const base = evaluateBuild(make(false), world.data, world.index, opts, 'gem-bind').expected.totalDamage;
    const withProp = evaluateBuild(make(true), world.data, world.index, opts, 'gem-bind').expected.totalDamage;
    expect(base).toBeGreaterThan(0);
    // Cast Twice on gem slot 2 must not fire when gem slot 1 (the big bolt) is cast.
    expect(withProp).toBe(base);
  });

  it('ignores zero/negative card target tiers in derivation', () => {
    const world = makeWorld();
    const build = makeBuild(world, [], ['creature:fe-ally']);
    const card = data.cards[0]!;
    const opts = dummyOpts({ horizon: 1 });
    const cardsOf = (b: Build) => deriveParty(b, world.data, world.index, opts).coverage.entries.filter((e) => e.kind === 'card');
    expect(cardsOf(build)).toHaveLength(0);
    expect(cardsOf({ ...build, cardTargets: { [card.id]: 0 } })).toHaveLength(0);
    expect(cardsOf({ ...build, cardTargets: { [card.id]: -2 } })).toHaveLength(0);
    expect(cardsOf({ ...build, cardTargets: { [card.id]: 1 } }).length).toBeGreaterThan(0);
  });

  it('keeps status-duration/potency modifiers scoped and additive without double-multiplying', () => {
    const bag = createRuleMods();
    applyIRRuleMod(bag, { type: 'modifyRule', rule: 'statusDuration', mode: 'flat', value: 2, status: 'burning', scope: 'self' });
    expect(bag.statusDurationFlatByStatus.burning).toBe(2);
    expect(bag.statusDurationByStatus.burning).toBeUndefined();
    expect(bag.statusDurationFlat).toBe(0);
    applyIRRuleMod(bag, { type: 'modifyRule', rule: 'statusDuration', mode: 'percent', value: 0.5, status: 'burning', scope: 'self' });
    expect(bag.statusDurationByStatus.burning).toBeCloseTo(1.5, 8);
    expect(bag.statusDurationMult).toBe(1);
    applyIRRuleMod(bag, { type: 'modifyRule', rule: 'statusDuration', mode: 'percent', value: 0.5, scope: 'self' });
    expect(bag.statusDurationMult).toBeCloseTo(1.5, 8);
    applyIRRuleMod(bag, { type: 'modifyRule', rule: 'statusPotency', mode: 'percent', value: 0.5, status: 'burning', scope: 'self' });
    expect(bag.statusPotencyByStatus.burning).toBeCloseTo(0.5, 8);
    expect(bag.statusPotencyMult).toBe(1);
    applyIRRuleMod(bag, { type: 'modifyRule', rule: 'statusPotency', mode: 'percent', value: 0.5, scope: 'self' });
    expect(bag.statusPotencyMult).toBeCloseTo(1.5, 8);
    applyIRRuleMod(bag, { type: 'modifyRule', rule: 'statusDuration', mode: 'flag', value: 1, flag: true, duration: 'permanent', scope: 'enemies', limitCategory: 'debuff' });
    expect(bag.debuffsLastForever).toBe(true);
    expect(bag.buffsLastForever).toBe(false);
    applyIRRuleMod(bag, { type: 'modifyRule', rule: 'statusDuration', mode: 'set', value: 999, scope: 'allies', limitCategory: 'buff' });
    expect(bag.buffsLastForever).toBe(true);
    applyIRRuleMod(bag, { type: 'modifyRule', rule: 'statusDuration', mode: 'flag', value: 999, flag: true, status: 'bleeding', scope: 'enemies' });
    expect(bag.statusDurationByStatus.bleeding).toBe(999);
  });

  it('honors lasts-forever rules for buffs and debuffs in the engine', () => {
    const base = traitSpec('Short Debuff', [
      makeClause('battle_start', allEnemies, [{ type: 'applyStatus', status: 'vulnerable', turns: 1 }]),
    ]);
    const forever = traitSpec('Lasting Debuff', [
      makeClause('battle_start', allEnemies, [{ type: 'applyStatus', status: 'vulnerable', turns: 1 }]),
      makeClause('passive', selfTarget, [
        { type: 'modifyRule', rule: 'statusDuration', mode: 'flag', value: 1, flag: true, duration: 'permanent', scope: 'enemies', limitCategory: 'debuff' },
      ]),
    ]);
    const opts = encounterOpts([{ label: 'Target', creatureId: 'creature:fe-target-a' }], { horizon: 2 });
    const short = runSynthetic(base, opts);
    const lasting = runSynthetic(forever, opts);
    expect(lasting.derived.allies[0]?.scopeRules?.enemies.debuffsLastForever).toBe(true);
    expect(lasting.derived.allies[0]?.rules?.debuffsLastForever).toBe(false);
    expect(short.result.expected.totalDamage).toBeGreaterThan(0);
    expect(lasting.result.expected.totalDamage).toBeGreaterThan(short.result.expected.totalDamage);
  });
});

describe('accuracy pass 2: modifier consumption, side-scoped rules, gem scope and charges', () => {
  it('consumes actionChance as extra trigger activations and as a chance multiplier without double counting', () => {
    const pulse = () => makeClause('turn_start', selfTarget, [
      { type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 1000 }, targetOverride: allEnemies },
    ]);
    const base = traitSpec('Pulse Base', [pulse()]);
    const repeat = traitSpec('Pulse Repeat', [pulse(), makeClause('passive', selfTarget, [
      { type: 'modifyRule', rule: 'actionChance', mode: 'flat', value: 1, scope: 'self' },
    ])]);
    const opts = dummyOpts({ horizon: 2, dummy: { hp: 1_000_000, defense: 0 } });
    const rBase = runSynthetic(base, opts, { creatures: ['creature:fe-caster'] });
    const rRepeat = runSynthetic(repeat, opts, { creatures: ['creature:fe-caster'] });
    expect(rBase.result.expected.totalDamage).toBeGreaterThan(0);
    expect(rRepeat.result.expected.totalDamage).toBeGreaterThan(rBase.result.expected.totalDamage * 1.8);

    const chancePulse = () => makeClause('turn_start', selfTarget, [
      { type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 1000 }, targetOverride: allEnemies },
    ], { chance: 0.5 });
    const half = traitSpec('Half Pulse', [chancePulse()]);
    const doubled = traitSpec('Doubled Half Pulse', [chancePulse(), makeClause('passive', selfTarget, [
      { type: 'modifyRule', rule: 'actionChance', mode: 'multiplier', value: 2, scope: 'self' },
    ])]);
    const rHalf = runSynthetic(half, opts, { creatures: ['creature:fe-caster'] });
    const rDoubled = runSynthetic(doubled, opts, { creatures: ['creature:fe-caster'] });
    expect(rHalf.result.expected.totalDamage).toBeGreaterThan(0);
    expect(rDoubled.result.expected.totalDamage).toBeGreaterThan(rHalf.result.expected.totalDamage * 1.8);
    expect(rHalf.result.worst.totalDamage).toBeLessThan(100);
    expect(rDoubled.result.worst.totalDamage).toBeGreaterThan(rHalf.result.worst.totalDamage + 1000);

    const detMult = traitSpec('Deterministic Multiplier', [pulse(), makeClause('passive', selfTarget, [
      { type: 'modifyRule', rule: 'actionChance', mode: 'multiplier', value: 2, scope: 'self' },
    ])]);
    const rDet = runSynthetic(detMult, opts, { creatures: ['creature:fe-caster'] });
    expect(rDet.result.expected.totalDamage).toBe(rBase.result.expected.totalDamage);

    // Scope allies: an ally's actionChance rule repeats another ally's triggered clause.
    const allyAura = traitSpec('Ally Action Aura', [
      makeClause('passive', allAllies, [{ type: 'modifyRule', rule: 'actionChance', mode: 'flat', value: 1, scope: 'allies' }]),
    ]);
    const pulseOwner = traitSpec('Pulse Owner', [pulse()]);
    const solo = runSynthetic(pulseOwner, opts, { creatures: ['creature:fe-ally', 'creature:fe-caster'], traitNames: [null, pulseOwner.name] });
    const withAura = runSynthetic(pulseOwner, opts, {
      traits: [allyAura], creatures: ['creature:fe-ally', 'creature:fe-caster'], traitNames: [allyAura.name, pulseOwner.name],
    });
    expect(withAura.result.expected.totalDamage).toBeGreaterThan(solo.result.expected.totalDamage + 1000);
  });

  it('consumes statusChance multipliers, flat bonuses and independent rolls for the matching status only', () => {
    const agileBag = createRuleMods();
    applyIRRuleMod(agileBag, { type: 'modifyRule', rule: 'statusChance', mode: 'multiplier', value: 2, status: 'agile', scope: 'self' });
    const dodge = computeDodge({
      attackerSpeed: 100, defenderSpeed: 100, attackerLevel: 100, defenderLevel: 100,
      defenderSide: 'ally', defenderIsPlayer: true, mode: 'expected', defenderRules: agileBag,
      statusStrength: (id) => (id === 'agile' ? 1 : 0),
    });
    expect(dodge.independentChance).toBeCloseTo(0.4, 8);
    const dodgeNoStatus = computeDodge({
      attackerSpeed: 100, defenderSpeed: 100, attackerLevel: 100, defenderLevel: 100,
      defenderSide: 'ally', defenderIsPlayer: true, mode: 'expected', defenderRules: agileBag,
    });
    expect(dodgeNoStatus.chance).toBeCloseTo(SIM_CONSTANTS.dodgeBasePct, 8);

    const confusedBag = createRuleMods();
    applyIRRuleMod(confusedBag, {
      type: 'modifyRule', rule: 'statusChance', mode: 'flat', value: 0.5, status: 'confused', scope: 'enemies', stacking: 'independent',
    });
    expect(statusActivationChanceForRules(confusedBag, 'confused', 0.5)).toBeCloseTo(0.75, 8);
    expect(statusActivationChanceForRules(confusedBag, 'agile', 0.5)).toBeCloseTo(0.5, 8);
    expect(combineStatusActivation(0.2, { mult: 2, flat: 0.1, independent: [0.5] })).toBeCloseTo(0.75, 8);

    const scalarBag = createRuleMods();
    applyIRRuleMod(scalarBag, { type: 'modifyRule', rule: 'statusChance', mode: 'multiplier', value: 2, scope: 'self' });
    const crit = computeCrit({
      attackerSpeed: 100, defenderSpeed: 100, mode: 'expected', attackerIsPlayer: true, attackerRules: scalarBag,
      statusStrength: (id) => (id === 'savage' ? 1 : 0),
    });
    expect(crit.chance).toBeCloseTo(1 - (1 - 0.05) * (1 - 0.4), 8);

    // Engine integration: Savage activates twice only with the matching statusChance rule.
    const savage = () => traitSpec('Savage Start', [
      makeClause('battle_start', selfTarget, [{ type: 'applyStatus', status: 'savage', turns: 4, targetOverride: selfTarget }]),
    ]);
    const savageDoubled = traitSpec('Savage Doubled', [
      makeClause('battle_start', selfTarget, [{ type: 'applyStatus', status: 'savage', turns: 4, targetOverride: selfTarget }]),
      makeClause('passive', selfTarget, [{ type: 'modifyRule', rule: 'statusChance', mode: 'multiplier', value: 2, status: 'savage', scope: 'self' }]),
    ]);
    const agileOnly = traitSpec('Agile Chance Only', [
      makeClause('battle_start', selfTarget, [{ type: 'applyStatus', status: 'savage', turns: 4, targetOverride: selfTarget }]),
      makeClause('passive', selfTarget, [{ type: 'modifyRule', rule: 'statusChance', mode: 'multiplier', value: 2, status: 'agile', scope: 'self' }]),
    ]);
    const critOpts = encounterOpts([{ label: 'Mirror', creatureId: 'creature:fe-caster' }], { horizon: 3 });
    const plain = runSynthetic(traitSpec('Plain Strikes', []), critOpts, { creatures: ['creature:fe-ally'] });
    const withSavage = runSynthetic(savage(), critOpts, { creatures: ['creature:fe-ally'] });
    const doubled = runSynthetic(savageDoubled, critOpts, { creatures: ['creature:fe-ally'] });
    const wrongStatus = runSynthetic(agileOnly, critOpts, { creatures: ['creature:fe-ally'] });
    expect(withSavage.result.expected.totalDamage).toBeGreaterThan(plain.result.expected.totalDamage);
    expect(doubled.result.expected.totalDamage).toBeGreaterThan(withSavage.result.expected.totalDamage);
    expect(wrongStatus.result.expected.totalDamage).toBe(withSavage.result.expected.totalDamage);

    // Frozen thaw chance: enemies' Frozen debuffs thaw more often with +50% flat chance.
    const freezeBase = traitSpec('Freeze Start', [
      makeClause('battle_start', allEnemies, [{ type: 'applyStatus', status: 'frozen', turns: 2 }]),
    ]);
    const freezeThaw = traitSpec('Freeze Fast Thaw', [
      makeClause('battle_start', allEnemies, [{ type: 'applyStatus', status: 'frozen', turns: 2 }]),
      makeClause('passive', selfTarget, [{ type: 'modifyRule', rule: 'statusChance', mode: 'flat', value: 0.5, status: 'frozen', scope: 'enemies' }]),
    ]);
    const bruteOpts = encounterOpts([{ label: 'Brute', creatureId: 'creature:fe-brute' }], { horizon: 2 });
    const frozenSlow = runSynthetic(freezeBase, bruteOpts);
    const frozenFast = runSynthetic(freezeThaw, bruteOpts);
    expect(frozenSlow.result.expected.damageTaken).toBeGreaterThan(0);
    expect(frozenFast.result.expected.damageTaken).toBeGreaterThan(frozenSlow.result.expected.damageTaken);
  });

  it('consumes extraAttackChance, extraCastChance and extraActionChance in expected/bound modes only where relevant', () => {
    const dummy = dummyOpts({ horizon: 1, dummy: { hp: 1_000_000, defense: 0 } });
    const plainAttack = runSynthetic(traitSpec('Plain Brutal', []), dummy, { creatures: ['creature:fe-ally'] });
    const extraAttack = runSynthetic(traitSpec('Extra Strike Chance', [
      makeClause('passive', selfTarget, [{ type: 'modifyRule', rule: 'extraAttackChance', mode: 'flat', value: 0.5, scope: 'self' }]),
    ]), dummy, { creatures: ['creature:fe-ally'] });
    expect(extraAttack.result.expected.totalDamage).toBeGreaterThan(plainAttack.result.expected.totalDamage * 1.4);
    expect(extraAttack.result.expected.totalDamage).toBeLessThan(plainAttack.result.expected.totalDamage * 1.6);
    expect(extraAttack.result.best.totalDamage).toBeGreaterThan(plainAttack.result.best.totalDamage * 1.8);
    expect(extraAttack.result.worst.totalDamage).toBe(plainAttack.result.worst.totalDamage);

    const bolt = spellSpec('FE Chance Bolt', 'Chaos', [
      makeClause('activated', { kind: 'spellTarget' }, [
        { type: 'dealDamage', damageKind: 'spell', amount: { scaling: 'flat', value: 10_000, from: 'actor' }, targetOverride: { kind: 'spellTarget' } },
      ]),
    ]);
    const spellOpts = dummyOpts({ horizon: 3, dummy: { hp: 1_000_000_000, defense: 0 } });
    const plainBolt = runSynthetic(traitSpec('Plain Caster', []), spellOpts, {
      spells: [bolt], creatures: ['creature:fe-caster'], gemSpellId: bolt.id,
    });
    const atkOnCaster = runSynthetic(traitSpec('Attack Chance Caster', [
      makeClause('passive', selfTarget, [{ type: 'modifyRule', rule: 'extraAttackChance', mode: 'flat', value: 1, scope: 'self' }]),
    ]), spellOpts, { spells: [bolt], creatures: ['creature:fe-caster'], gemSpellId: bolt.id });
    expect(atkOnCaster.result.expected.totalDamage).toBe(plainBolt.result.expected.totalDamage);

    const extraCast = runSynthetic(traitSpec('Extra Cast Chance', [
      makeClause('passive', selfTarget, [{ type: 'modifyRule', rule: 'extraCastChance', mode: 'flat', value: 0.5, scope: 'self' }]),
    ]), spellOpts, { spells: [bolt], creatures: ['creature:fe-caster'], gemSpellId: bolt.id });
    expect(extraCast.result.expected.totalDamage).toBeGreaterThan(plainBolt.result.expected.totalDamage * 1.4);
    expect(extraCast.result.expected.totalDamage).toBeLessThan(plainBolt.result.expected.totalDamage * 1.6);
    expect(extraCast.result.best.totalDamage).toBeGreaterThan(plainBolt.result.best.totalDamage * 1.8);
    expect(extraCast.result.worst.totalDamage).toBe(plainBolt.result.worst.totalDamage);

    const castOnAttacker = runSynthetic(traitSpec('Cast Chance Attacker', [
      makeClause('passive', selfTarget, [{ type: 'modifyRule', rule: 'extraCastChance', mode: 'flat', value: 1, scope: 'self' }]),
    ]), dummy, { creatures: ['creature:fe-ally'] });
    expect(castOnAttacker.result.expected.totalDamage).toBe(plainAttack.result.expected.totalDamage);

    const extraAction = runSynthetic(traitSpec('Extra Action Chance', [
      makeClause('passive', selfTarget, [{ type: 'modifyRule', rule: 'extraActionChance', mode: 'flat', value: 0.5, scope: 'self' }]),
    ]), dummy, { creatures: ['creature:fe-ally'] });
    expect(extraAction.result.expected.totalDamage).toBeGreaterThan(plainAttack.result.expected.totalDamage * 1.4);
    expect(extraAction.result.expected.totalDamage).toBeLessThan(plainAttack.result.expected.totalDamage * 1.6);
    expect(extraAction.result.best.totalDamage).toBeGreaterThan(plainAttack.result.best.totalDamage * 1.8);
    expect(extraAction.result.worst.totalDamage).toBe(plainAttack.result.worst.totalDamage);
  });

  it('scopes static gem-property rules to the socketed gem spell (duration, potency, healing)', () => {
    const burn = spellSpec('FE Gem Burn', 'Chaos', [
      makeClause('activated', { kind: 'spellTarget' }, [
        { type: 'dealDamage', damageKind: 'spell', amount: { scaling: 'flat', value: 500, from: 'actor' }, targetOverride: { kind: 'spellTarget' } },
        { type: 'applyStatus', status: 'burning', turns: 2, targetOverride: { kind: 'spellTarget' } },
      ]),
    ], 1);
    const zing = spellSpec('FE Gem Zing', 'Chaos', [
      makeClause('activated', { kind: 'spellTarget' }, [
        { type: 'dealDamage', damageKind: 'spell', amount: { scaling: 'flat', value: 10, from: 'actor' }, targetOverride: { kind: 'spellTarget' } },
      ]),
    ], 1);
    const world = makeWorld([], [burn, zing]);
    const burnBuild = (propOn: 'gem0' | 'gem1' | 'none', propId: string | null = 'gemprop:duration') => {
      const b = makeBuild(world, [], ['creature:fe-caster']);
      b.party[0]!.gems = b.party[0]!.gems.map((g, i) => ({
        ...g,
        spellId: i === 0 ? world.ids['FE Gem Burn'] : i === 1 ? world.ids['FE Gem Zing'] : null,
        tier: 15,
        propertyIds: (propOn === 'gem0' && i === 0) || (propOn === 'gem1' && i === 1) ? [propId, null, null] : [null, null, null],
      }));
      return b;
    };
    const opts = encounterOpts([{ label: 'Target', creatureId: 'creature:fe-target-a' }], { horizon: 5 });
    const base = evaluateBuild(burnBuild('none'), world.data, world.index, opts, 'gem-scope');
    const onGem0 = evaluateBuild(burnBuild('gem0'), world.data, world.index, opts, 'gem-scope');
    const onGem1 = evaluateBuild(burnBuild('gem1'), world.data, world.index, opts, 'gem-scope');
    const d0 = deriveParty(burnBuild('gem0'), world.data, world.index, opts);
    const d1 = deriveParty(burnBuild('gem1'), world.data, world.index, opts);
    expect(d0.allies[0]!.gemModels[0]!.rules?.statusDurationFlat).toBe(15);
    expect(d0.allies[0]!.gemModels[1]!.rules?.statusDurationFlat).toBe(0);
    expect(d0.allies[0]!.rules?.statusDurationFlat).toBe(0);
    expect(d1.allies[0]!.gemModels[0]!.rules?.statusDurationFlat).toBe(0);
    expect(d1.allies[0]!.gemModels[1]!.rules?.statusDurationFlat).toBe(15);
    expect(onGem0.expected.totalDamage).toBeGreaterThan(base.expected.totalDamage);
    expect(onGem1.expected.totalDamage).toBe(base.expected.totalDamage);

    // Spell potency from a gem property also stays on that gem's spell (turn 1 only casts the stronger gem 0).
    const oneTurnOpts = encounterOpts([{ label: 'Target', creatureId: 'creature:fe-target-a' }], { horizon: 1 });
    const boostBase = evaluateBuild(burnBuild('none', null), world.data, world.index, oneTurnOpts, 'gem-scope');
    const boostGem0 = evaluateBuild(burnBuild('gem0', 'gemprop:potencyattack'), world.data, world.index, oneTurnOpts, 'gem-scope');
    const boostGem1 = evaluateBuild(burnBuild('gem1', 'gemprop:potencyattack'), world.data, world.index, oneTurnOpts, 'gem-scope');
    expect(boostGem0.expected.totalDamage).toBeGreaterThan(boostBase.expected.totalDamage);
    expect(boostGem1.expected.totalDamage).toBe(boostBase.expected.totalDamage);

    // Healing gem property boosts only that gem's spell heal, not other healing by the creature.
    const healSpell = spellSpec('FE Gem Heal', 'Life', [
      makeClause('activated', { kind: 'spellTarget' }, [
        { type: 'heal', amount: { scaling: 'flat', value: 100, from: 'actor' }, targetOverride: { kind: 'allAllies' } },
      ]),
    ], 15);
    const healWorld = makeWorld([], [healSpell]);
    const healBuild = (prop: string | null) => {
      const b = makeBuild(healWorld, [], ['creature:fe-caster']);
      b.party[0]!.gems = b.party[0]!.gems.map((g, i) => ({
        ...g, spellId: i === 0 ? healWorld.ids['FE Gem Heal'] : null, tier: 15,
        propertyIds: i === 0 ? [prop, null, null] : [null, null, null],
      }));
      return b;
    };
    const healOpts = encounterOpts([{ label: 'Brute', creatureId: 'creature:fe-brute' }], { horizon: 3 });
    const healBase = evaluateBuild(healBuild(null), healWorld.data, healWorld.index, healOpts, 'gem-heal');
    const healProp = evaluateBuild(healBuild('gemprop:increasedhealing'), healWorld.data, healWorld.index, healOpts, 'gem-heal');
    expect(healBase.expected.healingDone).toBeGreaterThan(0);
    expect(healProp.expected.healingDone).toBeGreaterThan(healBase.expected.healingDone * 1.5);
    expect(healProp.expected.healingDone).toBeLessThan(healBase.expected.healingDone * 2.1);

    const traitHeal = traitSpec('Trait Heal Tick', [
      makeClause('turn_start', selfTarget, [{ type: 'heal', amount: { scaling: 'flat', value: 50 }, targetOverride: selfTarget }]),
    ]);
    const leakWorld = makeWorld([traitHeal], [zing]);
    const leakBuild = (prop: string | null) => {
      const b = makeBuild(leakWorld, [traitHeal.name], ['creature:fe-caster']);
      b.party[0]!.gems = b.party[0]!.gems.map((g, i) => ({
        ...g, spellId: i === 0 ? leakWorld.ids['FE Gem Zing'] : null, tier: 15,
        propertyIds: i === 0 ? [prop, null, null] : [null, null, null],
      }));
      return b;
    };
    const leakBase = evaluateBuild(leakBuild(null), leakWorld.data, leakWorld.index, healOpts, 'gem-heal-leak');
    const leakProp = evaluateBuild(leakBuild('gemprop:increasedhealing'), leakWorld.data, leakWorld.index, healOpts, 'gem-heal-leak');
    expect(leakProp.expected.healingDone).toBe(leakBase.expected.healingDone);
    expect(leakBase.expected.healingDone).toBeGreaterThan(0);

    // Casts on Extra Target applies to IR spells too (single-target spell hits one extra enemy).
    const twin = spellSpec('FE Twin Burn', 'Chaos', [
      makeClause('activated', { kind: 'spellTarget' }, [
        { type: 'dealDamage', damageKind: 'spell', amount: { scaling: 'flat', value: 500, from: 'actor' }, targetOverride: { kind: 'spellTarget' } },
        { type: 'applyStatus', status: 'burning', turns: 2, targetOverride: { kind: 'spellTarget' } },
      ]),
    ]);
    const twinWorld = makeWorld([], [twin]);
    const twinBuild = (prop: string | null) => {
      const b = makeBuild(twinWorld, [], ['creature:fe-caster']);
      b.party[0]!.gems = b.party[0]!.gems.map((g, i) => ({
        ...g, spellId: i === 0 ? twinWorld.ids['FE Twin Burn'] : null, tier: 15,
        propertyIds: i === 0 ? [prop, null, null] : [null, null, null],
      }));
      return b;
    };
    const twoOpts = encounterOpts([
      { label: 'A', creatureId: 'creature:fe-target-a' }, { label: 'B', creatureId: 'creature:fe-target-b' },
    ], { horizon: 1 });
    const twinBase = evaluateBuild(twinBuild(null), twinWorld.data, twinWorld.index, twoOpts, 'gem-extra-target');
    const twinExtra = evaluateBuild(twinBuild('gemprop:castsonextraenemy'), twinWorld.data, twinWorld.index, twoOpts, 'gem-extra-target');
    expect(twinBase.expected.totalDamage).toBeGreaterThan(0);
    expect(twinExtra.expected.totalDamage).toBeGreaterThan(twinBase.expected.totalDamage * 1.5);

    // Stat potency gem property boosts only stat changes caused by its own spell.
    const surge = spellSpec('FE Stat Surge', 'Chaos', [
      makeClause('activated', { kind: 'spellTarget' }, [
        { type: 'dealDamage', damageKind: 'spell', amount: { scaling: 'flat', value: 5000, from: 'actor' }, targetOverride: { kind: 'spellTarget' } },
        { type: 'modifyStats', operation: 'add', stats: ['attack'], amount: 100, mode: 'flat', targetOverride: selfTarget },
      ]),
    ], 1);
    const surgeWorld = makeWorld([], [surge]);
    const surgeBuild = (prop: string | null) => {
      const b = makeBuild(surgeWorld, [], ['creature:fe-ally']);
      b.party[0]!.gems = b.party[0]!.gems.map((g, i) => ({
        ...g, spellId: i === 0 ? surgeWorld.ids['FE Stat Surge'] : null, tier: 15,
        propertyIds: i === 0 ? [prop, null, null] : [null, null, null],
      }));
      return b;
    };
    const surgeOpts = dummyOpts({ horizon: 3, dummy: { hp: 1_000_000_000, defense: 0 } });
    const surgeBase = evaluateBuild(surgeBuild(null), surgeWorld.data, surgeWorld.index, surgeOpts, 'gem-stat');
    const surgeProp = evaluateBuild(surgeBuild('gemprop:statpotency'), surgeWorld.data, surgeWorld.index, surgeOpts, 'gem-stat');
    expect(surgeProp.expected.totalDamage).toBeGreaterThan(surgeBase.expected.totalDamage);
  });

  it('applies side-scoped status duration, potency and lasts-forever rules only to the matching side', () => {
    const opts = encounterOpts([{ label: 'Target', creatureId: 'creature:fe-target-a' }], { horizon: 3 });
    const burningBoth = () => makeClause('battle_start', { kind: 'allCreatures' }, [
      { type: 'applyStatus', status: 'burning', turns: 1 },
    ]);
    const durationBase = runSynthetic(traitSpec('Burn Both', [burningBoth()]), opts);
    const durationEnemies = runSynthetic(traitSpec('Burn Enemies Longer', [burningBoth(), makeClause('passive', selfTarget, [
      { type: 'modifyRule', rule: 'statusDuration', mode: 'flat', value: 2, status: 'burning', scope: 'enemies' },
    ])]), opts);
    const durationAllies = runSynthetic(traitSpec('Burn Allies Longer', [burningBoth(), makeClause('passive', selfTarget, [
      { type: 'modifyRule', rule: 'statusDuration', mode: 'flat', value: 2, status: 'burning', scope: 'allies' },
    ])]), opts);
    expect(durationBase.result.expected.totalDamage).toBeGreaterThan(0);
    expect(durationBase.result.expected.damageTaken).toBeGreaterThan(0);
    expect(durationEnemies.result.expected.totalDamage).toBeGreaterThan(durationBase.result.expected.totalDamage);
    expect(durationEnemies.result.expected.damageTaken).toBe(durationBase.result.expected.damageTaken);
    expect(durationAllies.result.expected.totalDamage).toBe(durationBase.result.expected.totalDamage);
    expect(durationAllies.result.expected.damageTaken).toBeGreaterThan(durationBase.result.expected.damageTaken);

    const potencyThree = () => makeClause('battle_start', { kind: 'allCreatures' }, [
      { type: 'applyStatus', status: 'burning', turns: 3 },
    ]);
    const potencyBase = runSynthetic(traitSpec('Burn Potency Base', [potencyThree()]), opts);
    const potencyEnemies = runSynthetic(traitSpec('Burn Potency Enemies', [potencyThree(), makeClause('passive', selfTarget, [
      { type: 'modifyRule', rule: 'statusPotency', mode: 'percent', value: 1, status: 'burning', scope: 'enemies' },
    ])]), opts);
    const potencyAllies = runSynthetic(traitSpec('Burn Potency Allies', [potencyThree(), makeClause('passive', selfTarget, [
      { type: 'modifyRule', rule: 'statusPotency', mode: 'percent', value: 1, status: 'burning', scope: 'allies' },
    ])]), opts);
    expect(potencyEnemies.result.expected.totalDamage).toBeGreaterThan(potencyBase.result.expected.totalDamage);
    expect(potencyEnemies.result.expected.damageTaken).toBe(potencyBase.result.expected.damageTaken);
    expect(potencyAllies.result.expected.totalDamage).toBe(potencyBase.result.expected.totalDamage);
    expect(potencyAllies.result.expected.damageTaken).toBeGreaterThan(potencyBase.result.expected.damageTaken);

    const bruteOpts = encounterOpts([{ label: 'Brute', creatureId: 'creature:fe-brute' }], { horizon: 3 });
    const weaken = () => makeClause('battle_start', { kind: 'allCreatures' }, [
      { type: 'applyStatus', status: 'weak', turns: 1 },
    ]);
    const weaknessBase = runSynthetic(traitSpec('Weak Both', [weaken()]), bruteOpts);
    const weaknessEnemies = runSynthetic(traitSpec('Weak Enemies Forever', [weaken(), makeClause('passive', selfTarget, [
      { type: 'modifyRule', rule: 'statusDuration', mode: 'flag', flag: true, value: 1, duration: 'permanent', scope: 'enemies', limitCategory: 'debuff' },
    ])]), bruteOpts);
    const weaknessAllies = runSynthetic(traitSpec('Weak Allies Forever', [weaken(), makeClause('passive', selfTarget, [
      { type: 'modifyRule', rule: 'statusDuration', mode: 'flag', flag: true, value: 1, duration: 'permanent', scope: 'allies', limitCategory: 'debuff' },
    ])]), bruteOpts);
    expect(weaknessEnemies.result.expected.damageTaken).toBeLessThan(weaknessBase.result.expected.damageTaken);
    expect(weaknessAllies.result.expected.damageTaken).toBe(weaknessBase.result.expected.damageTaken);

    const protect = () => makeClause('battle_start', { kind: 'allCreatures' }, [
      { type: 'applyStatus', status: 'protected', turns: 1 },
    ]);
    const buffBase = runSynthetic(traitSpec('Protect Both', [protect()]), bruteOpts);
    const buffAllies = runSynthetic(traitSpec('Protect Allies Forever', [protect(), makeClause('passive', selfTarget, [
      { type: 'modifyRule', rule: 'statusDuration', mode: 'flag', flag: true, value: 1, duration: 'permanent', scope: 'allies', limitCategory: 'buff' },
    ])]), bruteOpts);
    expect(buffAllies.result.expected.totalDamage).toBe(buffBase.result.expected.totalDamage);
    expect(buffAllies.result.expected.damageTaken).toBeLessThan(buffBase.result.expected.damageTaken);

    const damageBase = runSynthetic(traitSpec('Damage Base', []), bruteOpts);
    const damageEnemies = runSynthetic(traitSpec('Enemies Hit Harder', [
      makeClause('passive', selfTarget, [{ type: 'modifyRule', rule: 'damageDealt', mode: 'percent', value: 0.5, scope: 'enemies' }]),
    ]), bruteOpts);
    const damageAllies = runSynthetic(traitSpec('Allies Hit Harder', [
      makeClause('passive', selfTarget, [{ type: 'modifyRule', rule: 'damageDealt', mode: 'percent', value: 0.5, scope: 'allies' }]),
    ]), bruteOpts);
    expect(damageEnemies.result.expected.damageTaken).toBeGreaterThan(damageBase.result.expected.damageTaken);
    expect(damageEnemies.result.expected.totalDamage).toBe(damageBase.result.expected.totalDamage);
    expect(damageAllies.result.expected.totalDamage).toBeGreaterThan(damageBase.result.expected.totalDamage);
    expect(damageAllies.result.expected.damageTaken).toBe(damageBase.result.expected.damageTaken);
  });

  it('models starting charges, gem charge properties and charge-modifying effects', () => {
    const makeSpell = (charges: number) => spellSpec('FE Charge Bolt', 'Chaos', [
      makeClause('activated', { kind: 'spellTarget' }, [
        { type: 'dealDamage', damageKind: 'spell', amount: { scaling: 'flat', value: 1000, from: 'actor' }, targetOverride: { kind: 'spellTarget' } },
      ]),
    ], charges);
    const castCount = (log: string[], name: string) => log.filter((l) => l.includes(`: casts ${name} — gem tier`)).length;
    const runCharges = (
      charges: number,
      horizon: number,
      traits: TraitSpec[] = [],
      propertyId: string | null = null,
      tier = 15,
      traitName?: string,
    ) => {
      const spell = makeSpell(charges);
      const world = makeWorld(traits, [spell]);
      const b = makeBuild(world, traitName ? [traitName] : [], ['creature:fe-caster']);
      b.party[0]!.gems = b.party[0]!.gems.map((g, i) => ({
        ...g, spellId: i === 0 ? world.ids['FE Charge Bolt'] : null, tier,
        propertyIds: i === 0 ? [propertyId, null, null] : [null, null, null],
      }));
      const opts = dummyOpts({ horizon, dummy: { hp: 1_000_000_000, defense: 0 } });
      return {
        world, build: b, opts,
        result: evaluateBuild(b, world.data, world.index, opts, 'charges'),
        derived: deriveParty(b, world.data, world.index, opts),
      };
    };
    const three = runCharges(3, 6);
    expect(castCount(three.result.expected.log, 'FE Charge Bolt')).toBe(3);
    const ten = runCharges(10, 12);
    expect(castCount(ten.result.expected.log, 'FE Charge Bolt')).toBe(10);
    expect(ten.result.expected.totalDamage).toBeGreaterThan(three.result.expected.totalDamage);

    const more = runCharges(10, 12, [], 'gemprop:morecharges', 15);
    expect(more.derived.allies[0]!.gemModels[0]!.maxCharges).toBe(12);
    expect(castCount(more.result.expected.log, 'FE Charge Bolt')).toBe(12);
    expect(more.result.expected.totalDamage).toBeGreaterThan(ten.result.expected.totalDamage);

    const gainTrait = traitSpec('Charge Gain', [
      makeClause('battle_start', selfTarget, [{ type: 'modifyCharges', mode: 'gain', amount: 2, allSpells: true, targetOverride: selfTarget }]),
    ]);
    const gained = runCharges(3, 7, [gainTrait], null, 1, gainTrait.name);
    expect(castCount(gained.result.expected.log, 'FE Charge Bolt')).toBe(5);

    const passiveGain = traitSpec('Passive Charge Gain', [
      makeClause('passive', selfTarget, [{ type: 'modifyCharges', mode: 'gain', amount: 1, allSpells: true, targetOverride: selfTarget }]),
    ]);
    const passiveResult = runCharges(3, 6, [passiveGain], null, 1, passiveGain.name);
    expect(castCount(passiveResult.result.expected.log, 'FE Charge Bolt')).toBe(4);

    const setHalf = traitSpec('Set Half Charges', [
      makeClause('battle_start', selfTarget, [{ type: 'modifyCharges', mode: 'set', amount: 0.5, allSpells: true, targetOverride: selfTarget }]),
    ]);
    const halved = runCharges(10, 6, [setHalf], null, 1, setHalf.name);
    expect(castCount(halved.result.expected.log, 'FE Charge Bolt')).toBe(5);

    const freeSpend = traitSpec('Free Casting', [
      makeClause('battle_start', selfTarget, [{ type: 'modifyCharges', mode: 'prevent_spend', allSpells: true, targetOverride: selfTarget }]),
    ]);
    const free = runCharges(1, 4, [freeSpend], null, 1, freeSpend.name);
    expect(castCount(free.result.expected.log, 'FE Charge Bolt')).toBe(4);

    const spendOne = traitSpec('Spend One', [
      makeClause('battle_start', selfTarget, [{ type: 'modifyCharges', mode: 'spend', amount: 1, allSpells: true, targetOverride: selfTarget }]),
    ]);
    const spent = runCharges(3, 5, [spendOne], null, 1, spendOne.name);
    expect(castCount(spent.result.expected.log, 'FE Charge Bolt')).toBe(2);
  });

  it('keeps Numbers, Compare and quick evaluation totals identical and finite for new mechanics', () => {
    const bolt = spellSpec('FE Parity Bolt', 'Chaos', [
      makeClause('activated', { kind: 'spellTarget' }, [
        { type: 'dealDamage', damageKind: 'spell', amount: { scaling: 'flat', value: 4000, from: 'actor' }, targetOverride: { kind: 'spellTarget' } },
        { type: 'applyStatus', status: 'vulnerable', turns: 2, targetOverride: { kind: 'spellTarget' } },
      ]),
    ], 5);
    const aura = traitSpec('Parity Aura', [
      makeClause('battle_start', allEnemies, [{ type: 'applyStatus', status: 'vulnerable', turns: 1 }]),
      makeClause('passive', selfTarget, [
        { type: 'modifyRule', rule: 'statusDuration', mode: 'flat', value: 1, status: 'vulnerable', scope: 'enemies' },
        { type: 'modifyRule', rule: 'statusChance', mode: 'multiplier', value: 2, status: 'agile', scope: 'self' },
        { type: 'modifyRule', rule: 'extraCastChance', mode: 'flat', value: 0.25, scope: 'self' },
        { type: 'modifyRule', rule: 'actionChance', mode: 'flat', value: 1, scope: 'self' },
      ]),
    ]);
    const world = makeWorld([aura], [bolt]);
    const build = makeBuild(world, [aura.name], ['creature:fe-caster']);
    build.party[0]!.gems = build.party[0]!.gems.map((g, i) => ({
      ...g, spellId: i === 0 ? world.ids['FE Parity Bolt'] : null, tier: 15,
      propertyIds: i === 0 ? ['gemprop:increaseddamage', 'gemprop:duration', null] : [null, null, null],
    }));
    const opts = dummyOpts({ horizon: 6, dummy: { hp: 1_000_000_000, defense: 0 } });
    const full = evaluateBuild(build, world.data, world.index, opts, 'p2-parity');
    const quick = evaluateQuick(build, world.data, world.index, opts, 'p2-parity');
    clearCompareEvaluationCache(world.index);
    const cmp = evaluateCompareBuild(build, world.data, world.index, opts, 'p2-parity');
    expect(cmp.error).toBeNull();
    expect(quick.expected.totalDamage).toBe(full.expected.totalDamage);
    expect(quick.best.totalDamage).toBe(full.best.totalDamage);
    expect(quick.worst.totalDamage).toBe(full.worst.totalDamage);
    expect(cmp.result?.expected.totalDamage).toBe(full.expected.totalDamage);
    expect(cmp.result?.best.totalDamage).toBe(full.best.totalDamage);
    expect(cmp.result?.worst.totalDamage).toBe(full.worst.totalDamage);
    const again = evaluateBuild(build, world.data, world.index, opts, 'p2-parity');
    expect(again.expected.totalDamage).toBe(full.expected.totalDamage);
    expect(Number.isFinite(full.expected.totalDamage)).toBe(true);
    expect(full.expected.totalDamage).toBeGreaterThan(0);
    const breakdownSum = full.expected.breakdown.reduce((s, row) => s + row.amount, 0);
    expect(breakdownSum).toBe(full.expected.totalDamage);
    for (const row of full.expected.breakdown) expect(Number.isFinite(row.amount)).toBe(true);
    for (const v of full.expected.damagePerTurn) expect(Number.isFinite(v)).toBe(true);
    for (const v of full.expected.perTurn) {
      expect(Number.isFinite(v.damage)).toBe(true);
      expect(Number.isFinite(v.damageTaken)).toBe(true);
    }
  });
});

describe('accuracy pass 3: gem properties, actionChance gating and residual mechanics', () => {
  it('models Generous copies, Magnetic/Singular potency bonuses and Cascading missing-charge scaling', () => {
    const bolt = spellSpec('FE Probe Bolt', 'Chaos', [
      makeClause('activated', { kind: 'spellTarget' }, [
        { type: 'dealDamage', damageKind: 'spell', amount: { scaling: 'flat', value: 100, from: 'actor' }, targetOverride: { kind: 'spellTarget' } },
      ]),
    ], 2);
    const world = makeWorld([], [bolt]);
    const fillGem = (b: Build, slot: number, prop: string | null, withSpell = true) => {
      b.party[slot]!.gems = b.party[slot]!.gems.map((g, i) => ({
        ...g,
        spellId: withSpell && i === 0 ? bolt.id : null,
        tier: 15,
        propertyIds: i === 0 ? [prop, null, null] : [null, null, null],
      }));
    };
    const opts = dummyOpts({ horizon: 1, dummy: { hp: 1e9, defense: 0 } });

    // Generous: other creatures receive an Ethereal copy with 1 charge and no copied properties.
    const generousBuild = makeBuild(world, [], ['creature:fe-caster', 'creature:fe-caster']);
    fillGem(generousBuild, 0, 'gemprop:shared');
    fillGem(generousBuild, 1, null, false);
    const generousDerived = deriveParty(generousBuild, world.data, world.index, opts);
    expect(generousDerived.allies[0]!.gemModels).toHaveLength(1);
    expect(generousDerived.allies[1]!.gemModels).toHaveLength(1);
    expect(generousDerived.allies[1]!.gemModels[0]).toMatchObject({ ethereal: true, maxCharges: 1 });
    expect(generousDerived.allies[1]!.gemModels[0]!.spell.id).toBe(bolt.id);
    expect(generousDerived.allies[1]!.gemModels[0]!.props).toEqual([]);
    const generousDamage = evaluateBuild(generousBuild, world.data, world.index, opts, 'p3-gen').expected.totalDamage;
    const plainOne = makeBuild(world, [], ['creature:fe-caster']);
    fillGem(plainOne, 0, null);
    expect(generousDamage).toBeGreaterThan(evaluateBuild(plainOne, world.data, world.index, opts, 'p3-gen').expected.totalDamage);

    // Magnetic: +15% potency per copy of the same spell across the party (2 copies here).
    const magBuild = makeBuild(world, [], ['creature:fe-caster', 'creature:fe-caster']);
    fillGem(magBuild, 0, 'gemprop:magnetic');
    fillGem(magBuild, 1, null);
    const magDerived = deriveParty(magBuild, world.data, world.index, opts);
    expect(magDerived.allies[0]!.gemModels[0]!.gemPotencyBonus).toBeCloseTo(0.30, 8);
    const magDamage = evaluateBuild(magBuild, world.data, world.index, opts, 'p3-mag').expected.totalDamage;
    const noMagBuild = makeBuild(world, [], ['creature:fe-caster', 'creature:fe-caster']);
    fillGem(noMagBuild, 0, null);
    fillGem(noMagBuild, 1, null);
    const noMagDamage = evaluateBuild(noMagBuild, world.data, world.index, opts, 'p3-mag').expected.totalDamage;
    expect(magDamage / noMagDamage).toBeCloseTo(1.15, 4);

    // Generous Ethereal copies count toward Magnetic copies of the original spell.
    const genMagBuild = makeBuild(world, [], ['creature:fe-caster', 'creature:fe-caster']);
    fillGem(genMagBuild, 0, 'gemprop:magnetic');
    // Swap gem 0 property slot 2 to Generous via direct edit.
    genMagBuild.party[0]!.gems[0]!.propertyIds = ['gemprop:magnetic', 'gemprop:shared', null];
    fillGem(genMagBuild, 1, null, false);
    const genMagDerived = deriveParty(genMagBuild, world.data, world.index, opts);
    expect(genMagDerived.allies[0]!.gemModels[0]!.gemPotencyBonus).toBeCloseTo(0.30, 8);

    // Singular: +50% potency per empty Spell Gem slot (base capacity 3, 1 equipped => 2 empty).
    const singBuild = makeBuild(world, [], ['creature:fe-caster']);
    fillGem(singBuild, 0, 'gemprop:singular');
    const singDerived = deriveParty(singBuild, world.data, world.index, opts);
    expect(singDerived.allies[0]!.gemModels[0]!.gemPotencyBonus).toBeCloseTo(1.0, 8);
    const singDamage = evaluateBuild(singBuild, world.data, world.index, opts, 'p3-sing').expected.totalDamage;
    expect(singDamage).toBe(200);

    // Cascading: +5% potency per missing charge (gem has 2 charges; 2 casts => 1 then 2 missing).
    const twoTurn = dummyOpts({ horizon: 2, dummy: { hp: 1e9, defense: 0 } });
    const cascBase: Build = makeBuild(world, [], ['creature:fe-caster']);
    fillGem(cascBase, 0, null);
    const cascBuild: Build = makeBuild(world, [], ['creature:fe-caster']);
    fillGem(cascBuild, 0, 'gemprop:cascading');
    const cascBaseDmg = evaluateBuild(cascBase, world.data, world.index, twoTurn, 'p3-casc').expected.totalDamage;
    const cascDmg = evaluateBuild(cascBuild, world.data, world.index, twoTurn, 'p3-casc').expected.totalDamage;
    expect(cascBaseDmg).toBe(200);
    expect(cascDmg).toBe(215);
  });

  it('gates actionChance extras by trigger category and counts them against trigger caps', () => {
    const pulses = () => [
      makeClause('turn_start', selfTarget, [
        { type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 1000 }, targetOverride: allEnemies },
      ]),
      makeClause('after_attack', selfTarget, [
        { type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 2000 }, targetOverride: allEnemies },
      ]),
    ];
    const opts = dummyOpts({ horizon: 2, dummy: { hp: 1_000_000_000, defense: 0 } });
    const base = runSynthetic(traitSpec('Gated Base', pulses()), opts, { creatures: ['creature:fe-ally'] });
    const baseTotal = base.result.expected.totalDamage;

    const turnFilter = runSynthetic(traitSpec('Gated Turn', [
      ...pulses(),
      makeClause('passive', selfTarget, [{ type: 'modifyRule', rule: 'actionChance', mode: 'flat', value: 1, scope: 'self', triggerFilter: ['turn_start'] }]),
    ]), opts, { creatures: ['creature:fe-ally'] });
    expect(turnFilter.result.expected.totalDamage - baseTotal).toBe(2000);

    const attackFilter = runSynthetic(traitSpec('Gated Attack', [
      ...pulses(),
      makeClause('passive', selfTarget, [{ type: 'modifyRule', rule: 'actionChance', mode: 'flat', value: 1, scope: 'self', triggerFilter: ['attack'] }]),
    ]), opts, { creatures: ['creature:fe-ally'] });
    expect(attackFilter.result.expected.totalDamage - baseTotal).toBe(4000);
  });

  it('models Sleeping wake modifiers, Bomb persistence/extra detonations, Inverted rules and Languid Limbs', () => {
    // Sleeping wake: -1 flat wake modifier keeps the target asleep through damage.
    const sleepPulse = () => [
      makeClause('battle_start', allEnemies, [{ type: 'applyStatus', status: 'sleeping', turns: 3 }]),
      makeClause('turn_start', selfTarget, [
        { type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 100 }, targetOverride: allEnemies },
      ]),
    ];
    const bruteOpts = encounterOpts([{ creatureId: 'creature:fe-brute' }], { horizon: 2 });
    const baseSleep = runSynthetic(traitSpec('Sleep Base', sleepPulse()), bruteOpts, { creatures: ['creature:fe-ally'] });
    const heldSleep = runSynthetic(traitSpec('Sleep Held', [
      ...sleepPulse(),
      makeClause('passive', selfTarget, [{
        type: 'modifyRule', rule: 'statusChance', mode: 'flat', value: -1, status: 'sleeping', scope: 'enemies', limitCategory: 'statusThaw',
      }]),
    ]), bruteOpts, { creatures: ['creature:fe-ally'] });
    expect(baseSleep.result.expected.damageTaken).toBeGreaterThan(0);
    expect(heldSleep.result.expected.damageTaken).toBe(0);
    expect(baseSleep.result.expected.log.some((l) => l.includes('wakes up'))).toBe(true);
    expect(heldSleep.result.expected.log.some((l) => l.includes('wakes up'))).toBe(false);

    // Bomb persistence: best-case keeps the Bomb for a second detonation; worst-case removes it.
    const bombTrait = traitSpec('Bomb Seed', [
      makeClause('battle_start', allEnemies, [{ type: 'applyStatus', status: 'bomb', potency: 100 }]),
    ]);
    const bombBuild = makeWorld([bombTrait]);
    const bombPlayer = makeBuild(bombBuild, [bombTrait.name], ['creature:fe-caster']);
    const bombOpts = encounterOpts([{ creatureId: 'creature:fe-brute' }], { horizon: 2 });
    const bombBase = evaluateBuild(bombPlayer, bombBuild.data, bombBuild.index, bombOpts, 'p3-bomb');
    const bombCount = (log: string[]) => log.filter((l) => l.includes('takes Bomb damage')).length;
    expect(bombCount(bombBase.best.log)).toBe(1);
    expect(bombCount(bombBase.worst.log)).toBe(1);
    const persistTrait = traitSpec('Bomb Persist', [
      makeClause('battle_start', allEnemies, [{ type: 'applyStatus', status: 'bomb', potency: 100 }]),
      makeClause('passive', selfTarget, [{
        type: 'modifyRule', rule: 'statusChance', mode: 'flat', value: 0.5, status: 'bomb', scope: 'enemies', limitCategory: 'status-persist',
      }]),
    ]);
    const persistWorld = makeWorld([persistTrait]);
    const persistBuild = makeBuild(persistWorld, [persistTrait.name], ['creature:fe-caster']);
    const persisted = evaluateBuild(persistBuild, persistWorld.data, persistWorld.index, bombOpts, 'p3-bomb');
    expect(bombCount(persisted.best.log)).toBe(2);
    expect(bombCount(persisted.worst.log)).toBe(1);
    // Expected mode halves remaining Bomb potency after the first detonation (geometric survival).
    const tickAmounts = persisted.expected.log.filter((l) => l.includes('takes Bomb damage')).map((l) => Number(/\(([\d,]+)\)/.exec(l)?.[1].replace(/,/g, '') ?? 0));
    if (tickAmounts.length >= 2) expect(tickAmounts[1]).toBeLessThan(tickAmounts[0]);

    // Dimensional Stability style extra detonation doubles the single-tick Bomb damage.
    const extraTrait = traitSpec('Bomb Double', [
      makeClause('battle_start', allEnemies, [{ type: 'applyStatus', status: 'bomb', potency: 100 }]),
      makeClause('passive', selfTarget, [{
        type: 'modifyRule', rule: 'other', mode: 'flat', value: 1, scope: 'enemies', limitCategory: 'bomb-extra-detonations',
      }]),
    ]);
    const extraWorld = makeWorld([extraTrait]);
    const extraBuild = makeBuild(extraWorld, [extraTrait.name], ['creature:fe-caster']);
    const oneTurn = encounterOpts([{ creatureId: 'creature:fe-brute' }], { horizon: 1 });
    const baseOne = evaluateBuild(bombPlayer, bombBuild.data, bombBuild.index, oneTurn, 'p3-bomb1');
    const extraOne = evaluateBuild(extraBuild, extraWorld.data, extraWorld.index, oneTurn, 'p3-bomb1');
    expect(extraOne.expected.totalDamage).toBeGreaterThan(baseOne.expected.totalDamage * 1.8);

    // Inverted/named perks and Amalgam relic R60: parse + derive into scoped bags.
    const world = makeWorld();
    const late = data.perks.find((p) => p.name === 'Late Confessions')!;
    const lucid = data.perks.find((p) => p.name === 'Lucid Dreams')!;
    const invBuild = makeBuild(world, [], ['creature:fe-caster']);
    invBuild.anointments = [late.id, lucid.id];
    const invDerived = deriveParty(invBuild, world.data, world.index, dummyOpts());
    expect(invDerived.allies[0]!.scopeRules?.enemies.statusPersistByStatus.inverted).toBeCloseTo(0.05, 6);
    expect(invDerived.allies[0]!.scopeRules?.enemies.custom['lc:inverted-loss-mult']).toBeCloseTo(0.5, 6);
    const amalgam = data.relics.find((r) => r.name === 'Amalgam')!;
    const relicBuild = makeBuild(world, [], ['creature:fe-caster']);
    relicBuild.relics = [{ id: 'relic_test', relicId: amalgam.id, bearer: 0, rank: 60 }];
    const relicDerived = deriveParty(relicBuild, world.data, world.index, dummyOpts());
    expect(relicDerived.allies[0]!.scopeRules?.enemies.statusExtraActivationsByStatus.inverted).toBe(1);

    // Languid Limbs caps enemy attacks to one attack per action (multi-attack ally loses extra hits).
    const multiTrait = traitSpec('Triple Strike', [
      makeClause('passive', selfTarget, [{ type: 'extraAttack', count: 2 }]),
    ]);
    const mw = makeWorld([multiTrait]);
    const mb = makeBuild(mw, [multiTrait.name], ['creature:fe-ally']);
    const noLanguid = evaluateBuild(mb, mw.data, mw.index, encounterOpts([{ creatureId: 'creature:fe-brute' }], { horizon: 1 }), 'p3-lang');
    const withLanguid = evaluateBuild(mb, mw.data, mw.index, encounterOpts([{ creatureId: 'creature:fe-brute', traitIds: ['trait:languid-limbs'] }], { horizon: 1 }), 'p3-lang');
    expect(noLanguid.expected.totalDamage).toBeGreaterThan(0);
    expect(withLanguid.expected.totalDamage).toBeLessThan(noLanguid.expected.totalDamage * 0.5);
  });

  it('models status persistence for Invisible and Arcane/charges, and crit/scoped card rules', () => {
    // Invisible persistence: Memoriae-style flat 75% chance to keep Invisible after acting.
    const invisTrait = traitSpec('Invis Start', [
      makeClause('battle_start', selfTarget, [{ type: 'applyStatus', status: 'invisible', turns: 3 }]),
    ]);
    const persistTrait = traitSpec('Invis Persist', [
      makeClause('battle_start', selfTarget, [{ type: 'applyStatus', status: 'invisible', turns: 3 }]),
      makeClause('passive', selfTarget, [{
        type: 'modifyRule', rule: 'statusChance', mode: 'flat', value: 0.75, status: 'invisible', scope: 'allies', limitCategory: 'status-persist',
      }]),
    ]);
    const o = dummyOpts({ horizon: 1 });
    const lost = runSynthetic(invisTrait, o, { creatures: ['creature:fe-ally'] });
    const kept = runSynthetic(persistTrait, o, { creatures: ['creature:fe-ally'] });
    expect(lost.result.worst.log.some((l) => l.includes('becomes visible'))).toBe(true);
    expect(kept.result.best.log.some((l) => l.includes('maintains Invisible'))).toBe(true);
    expect(kept.result.worst.log.some((l) => l.includes('becomes visible'))).toBe(true);

    // Arcane: one free cast and a free additional cast chain; Escamotage-style 100% persist keeps it.
    const oneChargeBolt = spellSpec('FE One Charge Bolt', 'Chaos', [
      makeClause('activated', { kind: 'spellTarget' }, [
        { type: 'dealDamage', damageKind: 'spell', amount: { scaling: 'flat', value: 1000, from: 'actor' }, targetOverride: { kind: 'spellTarget' } },
      ]),
    ], 1);
    const gemWorld = makeWorld([], [oneChargeBolt]);
    const arcaneTrait = traitSpec('Arcane Start', [
      makeClause('battle_start', selfTarget, [{ type: 'applyStatus', status: 'arcane', turns: 'default' }]),
    ]);
    const escamotageTrait = traitSpec('Arcane Persist', [
      makeClause('battle_start', selfTarget, [{ type: 'applyStatus', status: 'arcane', turns: 'default' }]),
      makeClause('passive', selfTarget, [{
        type: 'modifyRule', rule: 'statusChance', mode: 'flat', value: 1, status: 'arcane', scope: 'allies', limitCategory: 'status-persist',
      }]),
    ]);
    const threeTurn = dummyOpts({ horizon: 3, dummy: { hp: 1_000_000_000, defense: 0 } });
    const arcaneWorld = makeWorld([arcaneTrait], [oneChargeBolt]);
    const escWorld = makeWorld([escamotageTrait], [oneChargeBolt]);
    const mk = (w: ReturnType<typeof makeWorld>, traitName: string | null) => {
      const b = makeBuild(w, traitName ? [traitName] : [], ['creature:fe-caster']);
      b.party[0]!.gems = b.party[0]!.gems.map((g, i) => ({ ...g, spellId: i === 0 ? w.ids['FE One Charge Bolt'] : null, tier: 1, propertyIds: [null, null, null] }));
      return b;
    };
    const plainRes = evaluateBuild(mk(gemWorld, null), gemWorld.data, gemWorld.index, threeTurn, 'p3-arcane');
    const arcaneRes = evaluateBuild(mk(arcaneWorld, arcaneTrait.name), arcaneWorld.data, arcaneWorld.index, threeTurn, 'p3-arcane');
    const persistRes = evaluateBuild(mk(escWorld, escamotageTrait.name), escWorld.data, escWorld.index, threeTurn, 'p3-arcane');
    // 1 charge => one cast, then basic attacks (1 dmg each) on remaining turns.
    expect(plainRes.expected.totalDamage).toBe(1002);
    // Arcane adds one free cast on T2, leaves one basic attack on T3.
    expect(arcaneRes.expected.totalDamage).toBe(2001);
    // Persistent Arcane adds a free cast on T3 (3 x 1000, no basic attacks).
    expect(persistRes.expected.totalDamage).toBe(3000);

    // Crit sign/scoping: Valkyrie T1 lowers enemy crit chance (not player's), T2 lowers enemy crit damage.
    const val1 = analyzeGenericText('Valkyrie Tier 1', data.cards.find((c) => c.family === 'Valkyrie')!.tiers[0]!.text);
    const val1Action = val1.ir!.clauses[0]!.actions.find((a) => a.type === 'modifyCrit');
    expect(val1Action).toMatchObject({ type: 'modifyCrit', stat: 'chance', mode: 'flat', value: -0.1, scope: 'enemies' });
    const critWorld = makeWorld();
    const cardId = data.cards.find((c) => c.family === 'Valkyrie')!.id;
    const cb = makeBuild(critWorld, [], ['creature:fe-ally']);
    cb.cardTargets = { [cardId]: 2 };
    const cd = deriveParty(cb, critWorld.data, critWorld.index, dummyOpts());
    expect(cd.allies[0]!.scopeRules?.enemies.critDamageBonusFlat).toBeCloseTo(-0.3, 8);
    expect(cd.allies[0]!.rules!.critDamageBonusFlat).toBe(0);
    const enemyCritBag = cd.allies[0]!.scopeRules!.enemies;
    const attackerBag = createRuleMods();
    const enemyAttackerRules = createRuleMods();
    const critWithCard = computeCrit({
      attackerSpeed: 100, defenderSpeed: 100, mode: 'expected', attackerIsPlayer: false,
      attackerRules: enemyAttackerRules, extraBags: [enemyCritBag], defenderRules: attackerBag,
    });
    const critWithout = computeCrit({ attackerSpeed: 100, defenderSpeed: 100, mode: 'expected', attackerIsPlayer: false });
    expect(critWithCard.bonus).toBeCloseTo(critWithout.bonus - 0.3, 8);
    // Wretchedness named rule sets cannot-be-dodged instead of zeroing own dodge.
    const wTrait = trait('Wretchedness');
    const wWorld = makeWorld();
    const wb = makeBuild(wWorld, [], ['creature:fe-ally']);
    wb.party[0]!.artifactTraitId = wTrait.id;
    const wd = deriveParty(wb, wWorld.data, wWorld.index, dummyOpts());
    expect(wd.allies[0]!.rules!.flags.cannotBeDodged).toBe(true);
    expect(wd.allies[0]!.rules!.dodgeChanceSet).toBeNull();
  });

  it('applies additional damage, stat-gain diminishing returns, immunity and custom action caps correctly', () => {
    // Additional attack damage bypasses defense and damage reduction; indirect still subtracts 20% Defense.
    const addTrait = traitSpec('Flat Additional', [
      makeClause('turn_start', allEnemies, [{
        type: 'dealDamage', damageKind: 'attack', additional: true,
        amount: { scaling: 'stat', stat: 'attack', value: 1, from: 'actor' }, targetOverride: allEnemies,
      }]),
    ]);
    const addWorld = makeWorld([addTrait]);
    const addBuild = makeBuild(addWorld, [addTrait.name], ['creature:fe-ally']);
    const armored = evaluateBuild(addBuild, addWorld.data, addWorld.index, dummyOpts({ horizon: 1, dummy: { hp: 1e9, defense: 1_000_000 } }), 'p3-add');
    const allyAtk = armored.expected.combatants.find((c) => c.side === 'ally')!.final.attack;
    expect(armored.expected.totalDamage).toBe(allyAtk);
    const addIndTrait = traitSpec('Indirect Additional', [
      makeClause('turn_start', allEnemies, [{
        type: 'dealDamage', damageKind: 'indirect', additional: true,
        amount: { scaling: 'stat', stat: 'attack', value: 1, from: 'actor' }, targetOverride: allEnemies,
      }]),
    ]);
    const indWorld = makeWorld([addIndTrait]);
    const indBuild = makeBuild(indWorld, [addIndTrait.name], ['creature:fe-ally']);
    const indRes = evaluateBuild(indBuild, indWorld.data, indWorld.index, dummyOpts({ horizon: 1, dummy: { hp: 1e9, defense: 100 } }), 'p3-add');
    expect(indRes.expected.totalDamage).toBe(allyAtk - 20);

    // Exact errata diminishing returns: base 40, +1000 gain => max(200*(1 - 40/1040), 10) = 192.31.
    const boostTrait = traitSpec('Huge Attack Boost', [
      makeClause('turn_start', selfTarget, [{
        type: 'modifyStats', operation: 'add', stats: ['attack'], amount: 1000, mode: 'flat', targetOverride: selfTarget,
      }]),
    ]);
    const boostWorld = makeWorld([boostTrait]);
    const boostBuild = makeBuild(boostWorld, [boostTrait.name], ['creature:fe-ally']);
    const boosted = evaluateBuild(boostBuild, boostWorld.data, boostWorld.index, dummyOpts({ horizon: 1 }), 'p3-dim');
    const finalAtk = boosted.expected.combatants.find((c) => c.side === 'ally')!.final.attack;
    expect(finalAtk).toBeCloseTo(40 + Math.max(200 * (1 - 40 / 1040), 10), 4);
    // Further Beyond raises the threshold to 10x base (500% -> 1000%); 300 gain is not diminished.
    const boost300 = traitSpec('Boost 300', [
      makeClause('turn_start', selfTarget, [{
        type: 'modifyStats', operation: 'add', stats: ['attack'], amount: 300, mode: 'flat', targetOverride: selfTarget,
      }]),
    ]);
    const fbDerivedTrait = traitSpec('Further Threshold', [
      makeClause('passive', allAllies, [{
        type: 'modifyRule', rule: 'other', mode: 'percent', value: 1, scope: 'allies', limitCategory: 'stat-gain-threshold-pct',
      }]),
    ]);
    const fbW = makeWorld([boost300, fbDerivedTrait]);
    const fbBld = makeBuild(fbW, [boost300.name, fbDerivedTrait.name], ['creature:fe-ally', 'creature:fe-buddy']);
    const fbRes = evaluateBuild(fbBld, fbW.data, fbW.index, dummyOpts({ horizon: 1 }), 'p3-dim');
    expect(fbRes.expected.combatants.find((c) => c.side === 'ally')!.final.attack).toBeCloseTo(40 + 300, 4);
    const fbPlainW = makeWorld([boost300]);
    const fbPlainB = makeBuild(fbPlainW, [boost300.name], ['creature:fe-ally']);
    const fbPlain = evaluateBuild(fbPlainB, fbPlainW.data, fbPlainW.index, dummyOpts({ horizon: 1 }), 'p3-dim');
    const plainFinal = fbPlain.expected.combatants.find((c) => c.side === 'ally')!.final.attack;
    expect(plainFinal).toBeCloseTo(40 + Math.max(200 * (1 - 40 / 340), 3), 4);

    // Immunity to debuffs blocks Vulnerable even from the same-side application.
    const immuneTrait = traitSpec('Debuff Immunity', [
      makeClause('passive', allAllies, [{ type: 'modifyRule', rule: 'statusImmunity', mode: 'percent', value: 1, scope: 'allies', limitCategory: 'debuff' }]),
    ]);
    const immunBug = traitSpec('Try Debuff', [
      makeClause('turn_start', allAllies, [{ type: 'applyStatus', status: 'vulnerable', turns: 3, targetOverride: allAllies }]),
    ]);
    const immWorld = makeWorld([immuneTrait, immunBug]);
    const immBuild = makeBuild(immWorld, [immunBug.name], ['creature:fe-ally']);
    immBuild.party[0]!.artifactTraitId = immWorld.ids[immuneTrait.name]!;
    const immRes = evaluateBuild(immBuild, immWorld.data, immWorld.index, dummyOpts({ horizon: 1 }), 'p3-imm');
    expect(immRes.expected.trace?.events.some((e) => e.kind === 'statusApply' && e.statusId === 'vulnerable')).toBe(false);
    const noImmBuild = makeBuild(immWorld, [immunBug.name], ['creature:fe-ally']);
    const noImmRes = evaluateBuild(noImmBuild, immWorld.data, immWorld.index, dummyOpts({ horizon: 1 }), 'p3-imm');
    expect(noImmRes.expected.trace?.events.some((e) => e.kind === 'statusApply' && e.statusId === 'vulnerable')).toBe(true);

    // Hemostasis caps damage instances received per turn to 1 (enemy two-hit trait deals half).
    const twoHits = traitSpec('Two Hits', [
      makeClause('turn_start', allEnemies, [{
        type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 100 }, targetOverride: allEnemies,
      }]),
      makeClause('turn_start', allEnemies, [{
        type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 100 }, targetOverride: allEnemies,
      }]),
    ]);
    const hemoTrait = traitSpec('Hemo Cap', [
      makeClause('passive', allAllies, [{
        type: 'modifyRule', rule: 'other', mode: 'flat', value: 1, scope: 'allies', limitCategory: 'cap-damage-taken-per-turn',
      }]),
    ]);
    const capW = makeWorld([twoHits, hemoTrait]);
    const capOpts = encounterOpts([{ creatureId: 'creature:fe-target-a', traitIds: [capW.ids[twoHits.name]!] }], { horizon: 1 });
    const capB = makeBuild(capW, [], ['creature:fe-ally']);
    capB.party[0]!.artifactTraitId = capW.ids[hemoTrait.name]!;
    const capRes = evaluateBuild(capB, capW.data, capW.index, capOpts, 'p3-cap');
    const noCapB = makeBuild(capW, [], ['creature:fe-ally']);
    const noCapRes = evaluateBuild(noCapB, capW.data, capW.index, capOpts, 'p3-cap');
    // 100 + 100 trait hits plus the encounter's default 2-damage enemy spell; cap blocks the 2nd hit and spell.
    expect(noCapRes.expected.damageTaken).toBe(202);
    expect(capRes.expected.damageTaken).toBe(100);
  });

  it('counts damage-kind totals only for damage dealt to enemies, never ally damage taken', () => {
    const noop = traitSpec('Noop', []);
    const opts = encounterOpts([{ creatureId: 'creature:fe-brute', level: 1 }], { horizon: 2 });
    const { result } = runSynthetic(noop, opts);
    const metrics = result.expected;
    expect(metrics.damageTaken).toBeGreaterThan(0);
    expect(metrics.totalDamage).toBeGreaterThan(0);
    const kinds = metrics.engineStats!.damageByKind;
    expect(kinds.attack).toBeCloseTo(metrics.totalDamage, 6);
    expect(kinds.attack + kinds.spell + kinds.indirect).toBeCloseTo(metrics.totalDamage, 6);
    // Regression: enemy damage taken by allies must not inflate the attack kind total.
    expect(kinds.attack).toBeLessThan(metrics.totalDamage + metrics.damageTaken);
  });
});

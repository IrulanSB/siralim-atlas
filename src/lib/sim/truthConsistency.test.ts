// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData, Build, Creature, Trait } from '../types';
import { createEmptyBuild } from '../build';
import { buildIndexes } from './dataCore';
import { evaluateBuild } from './evaluate';
import {
  clearCompareEvaluationCache,
  compareEvalCacheKey,
  compareOptionsSignature,
  evaluateCompareBuild,
} from './compareEvaluate';
import { evaluateObjective } from './objectives';
import { clearedFromMetrics, isSimOutcome, outcomeOf } from './metrics';
import type { EffectAction, EffectClause, EffectIR, TargetSelector } from './ir';
import type { TriggerId } from './triggerRegistry';
import type { ScenarioEnemySpec, SimMetrics, SimOptions } from './types';
import { DEFAULT_SIM_OPTIONS } from './types';
import { replayCacheKey as arenaReplayCacheKey, scenarioReplayOptions } from '../../features/sim/compare/arenaModel';
import { replayCacheKey as optimizeReplayCacheKey, replayOptionsKey } from '../../features/sim/optimize/optimizeUi';
// @ts-ignore -- plain Node ESM fixture module (tutorial seed builds).
import { seedBuilds } from '../../../scripts/tutorial/seed.mjs';

function readShard<T>(name: string): T {
  const url = new URL(`../../../public/data/${name}.json`, import.meta.url);
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T;
}

const data: AppData = {
  meta: readShard<AppData['meta']>('meta'),
  creatures: readShard<AppData['creatures']>('creatures'),
  traits: readShard<AppData['traits']>('traits'),
  materials: readShard<AppData['materials']>('materials'),
  spells: readShard<AppData['spells']>('spells'),
  specs: readShard<AppData['specs']>('specs'),
  perks: readShard<AppData['perks']>('perks'),
  relics: readShard<AppData['relics']>('relics'),
  cards: readShard<AppData['cards']>('cards'),
  artifactMods: readShard<AppData['artifactMods']>('artifactMods'),
  gemProps: readShard<AppData['gemProps']>('gemProps'),
  reference: readShard<AppData['reference']>('reference'),
  rules: readShard<AppData['rules']>('rules'),
  sharedBuilds: readShard<AppData['sharedBuilds']>('sharedBuilds'),
  scenarios: readShard<AppData['scenarios']>('scenarios'),
};
const index = buildIndexes(data);
const demoBuild = (seedBuilds() as Array<{ id: string }>).find((b) => b.id === 'demo_hk_end') as unknown as Build;

function statBlock(health: number, attack: number, intelligence: number, defense: number, speed: number) {
  return { health, attack, intelligence, defense, speed, total: health + attack + intelligence + defense + speed };
}

function synthCreature(id: string, name: string, klass: string, stats: ReturnType<typeof statBlock>): Creature {
  return {
    id, name, family: 'TruthFamily', race: 'TruthFamily', klass, baseStats: stats,
    traitName: '', traitId: null, materialName: '', materialId: '', sprite: '', isNew2_0: false,
    masteryTrait: '', realmDepth: 0, acquisition: [], hasStats: true,
  } as unknown as Creature;
}

const TRUTH_ALLY = synthCreature('creature:truth-ally', 'Truth Ally', 'Chaos', statBlock(100000, 100, 100, 0, 1000));
const TRUTH_WEAK = synthCreature('creature:truth-weak', 'Truth Weak', 'Nature', statBlock(1, 0, 0, 0, 1));
const TRUTH_TANK = synthCreature('creature:truth-tank', 'Truth Tank', 'Nature', statBlock(100000, 0, 0, 0, 1));

let irSeq = 0;
const selfTarget: TargetSelector = { kind: 'self' };
const allEnemies: TargetSelector = { kind: 'allEnemies' };

function makeTrait(
  name: string,
  actions: EffectAction[],
  opts: { trigger?: TriggerId; target?: TargetSelector } = {},
): Trait {
  const id = `trait:truth-${++irSeq}`;
  const clause: EffectClause = {
    id: `${id}#c0`,
    text: 'synthetic truth test clause',
    trigger: opts.trigger ?? 'battle_start',
    conditions: [],
    target: opts.target ?? allEnemies,
    actions,
    tier: 'exact',
    assumptionIds: [],
    tags: [],
  };
  const ir: EffectIR = {
    sourceKind: 'trait',
    sourceId: id,
    name,
    text: clause.text,
    clauses: [clause],
    tags: [],
  };
  return {
    id, name, text: '', textConfidence: 'verified', class: '', family: '', creature: '',
    materialName: '', materialId: '', slots: ['artifact'], doesNotStack: false, tags: [], acquisition: [],
    ir,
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
    i === 0
      ? { ...slot, creatureId: TRUTH_ALLY.id, artifactTraitId: traitId }
      : { ...slot, creatureId: null, artifactTraitId: null }
  ));
  return build;
}

function customWaves(waves: Array<Array<Record<string, unknown>>>, patch: Partial<SimOptions> = {}): SimOptions {
  return {
    ...DEFAULT_SIM_OPTIONS,
    level: 1,
    horizon: 1,
    scenario: 'custom',
    enemyLevel: 1,
    encounter: {
      waves: waves.map((wave) => wave.map((e) => ({ level: 1, ...e }))) as ScenarioEnemySpec[][],
    },
    ...patch,
  };
}

function baseMetrics(over: Partial<SimMetrics> = {}): SimMetrics {
  return {
    rng: 'expected',
    totalDamage: 1000,
    rawDamage: 1000,
    overkillDamage: 0,
    damagePerTurn: [500, 500],
    perTurn: [
      { turn: 1, damage: 500, damageTaken: 100, enemyHpRemainingPct: 50, teamHpRemainingPct: 80 },
      { turn: 2, damage: 500, damageTaken: 100, enemyHpRemainingPct: 0, teamHpRemainingPct: 60 },
    ],
    ttkTurns: 2,
    clearTurns: 2,
    targetHp: 1000,
    enemyHpRemainingPct: 0,
    damageTaken: 200,
    healingDone: 0,
    teamHpRemainingPct: 60,
    deaths: 0,
    outcome: 'clear',
    firstActor: 'Alpha',
    allyOrder: ['Alpha'],
    breakdown: [],
    log: [],
    combatants: [],
    waves: 1,
    wavesCleared: 1,
    ...over,
  };
}

describe('simulator truth consistency: pre-battle clear, outcome, survival, cache keys', () => {
  it('counts a pre-battle setup clear as Clear PASS with consistent clear/turn state (demo_hk_end + master:brownie)', () => {
    const options: SimOptions = {
      ...DEFAULT_SIM_OPTIONS,
      level: 100,
      horizon: 5,
      scenario: 'library',
      scenarioId: 'master:brownie',
    };
    const res = evaluateBuild(demoBuild, data, index, options, 'truth-prebattle');
    const m = res.expected;

    expect(m.outcome).toBe('clear');
    expect(res.outcome).toBe('clear');
    expect(m.enemyHpRemainingPct).toBe(0);
    expect(m.waves).toBe(1);
    expect(m.wavesCleared).toBe(1);
    expect(m.clearTurns).toBe(1);
    expect(m.ttkTurns).toBe(1);
    expect(m.perTurn.length).toBeGreaterThanOrEqual(1);
    expect(m.perTurn[0]).toMatchObject({ turn: 1, enemyHpRemainingPct: 0 });
    expect(m.perTurn[0]!.damage).toBeGreaterThan(0);
    expect(m.perTurn[0]!.teamHpRemainingPct).toBeGreaterThan(0);
    expect(m.damagePerTurn[0]).toBeGreaterThan(0);
    expect(m.damagePerTurn.reduce((sum, n) => sum + n, 0)).toBe(m.totalDamage);
    expect(m.trace?.events.length ?? 0).toBeGreaterThan(0);
    expect((m.trace?.events ?? []).every((e) => e.turn === 1)).toBe(true);

    expect(res.objectiveEvaluation).toMatchObject({
      mode: 'clear',
      passed: true,
      status: 'pass',
      cleared: true,
      outcome: 'clear',
      clearTurns: 1,
      wavesCleared: 1,
    });
    expect(res.objectiveEvaluation?.summary).toContain('PASS · Clear');
    expect(res.objectiveEvaluation?.checks[0]?.detail).toBe('Cleared in 1 turn.');

    // Clear tolerates ally deaths; No-loss requires zero deaths and fails on the same battle.
    expect(m.deaths).toBeGreaterThan(0);
    const noLoss = evaluateBuild(demoBuild, data, index, { ...options, objective: 'no-loss' }, 'truth-prebattle');
    expect(noLoss.expected.outcome).toBe('clear');
    expect(noLoss.objectiveEvaluation?.passed).toBe(false);
    expect(noLoss.objectiveEvaluation?.checks.find((c) => c.id === 'clear')?.passed).toBe(true);
    expect(noLoss.objectiveEvaluation?.checks.find((c) => c.id === 'no-loss')?.passed).toBe(false);

    // Survival treats clearing before N as a pass (matches the documented objective wording).
    const survival = evaluateBuild(demoBuild, data, index, {
      ...options,
      horizon: 1,
      objective: 'survival',
      survivalTurns: 5,
    }, 'truth-prebattle');
    expect(survival.options.horizon).toBe(5);
    expect(survival.expected.outcome).toBe('clear');
    expect(survival.expected.clearTurns).toBe(1);
    expect(survival.objectiveEvaluation).toMatchObject({
      mode: 'survival',
      passed: true,
      status: 'pass',
      outcome: 'clear',
      clearTurns: 1,
    });
    expect(survival.objectiveEvaluation?.checks[0]?.detail).toContain('encounter cleared early');
  });

  it('handles multi-wave setup kills: wave transitions count cleared waves and clear at turn 1', () => {
    const build = truthBuild(novaTrait.id);

    // Wave 1 dies in battle-start setup; wave 2 enters turn 1 and is killed by the ally on turn 1.
    const clearedOpts = customWaves([[{ creatureId: TRUTH_WEAK.id }], [{ creatureId: TRUTH_WEAK.id }]], { horizon: 1 });
    const cleared = evaluateBuild(build, truthData, truthIndex, clearedOpts, 'truth-multiwave-clear').expected;
    expect(cleared.outcome).toBe('clear');
    expect(cleared.waves).toBe(2);
    expect(cleared.wavesCleared).toBe(2);
    expect(cleared.clearTurns).toBe(1);
    expect(cleared.ttkTurns).toBe(1);
    expect(cleared.enemyHpRemainingPct).toBe(0);
    expect(cleared.perTurn).toHaveLength(1);
    expect(cleared.perTurn[0]).toMatchObject({ turn: 1, enemyHpRemainingPct: 0 });
    expect(cleared.damagePerTurn.reduce((sum, n) => sum + n, 0)).toBe(cleared.totalDamage);

    // Wave 1 dies in setup; wave 2 is durable -> timeout with 1/2 waves cleared (not 0/2).
    const partialOpts = customWaves([[{ creatureId: TRUTH_WEAK.id }], [{ creatureId: TRUTH_TANK.id }]], { horizon: 1 });
    const partialRes = evaluateBuild(build, truthData, truthIndex, partialOpts, 'truth-multiwave-partial');
    const partial = partialRes.expected;
    expect(partial.outcome).toBe('timeout');
    expect(partial.waves).toBe(2);
    expect(partial.wavesCleared).toBe(1);
    expect(partial.clearTurns).toBeNull();
    expect(partial.ttkTurns).toBeNull();
    expect(partial.enemyHpRemainingPct).toBeGreaterThan(0);
    expect(partial.perTurn).toHaveLength(1);
    expect(partialRes.objectiveEvaluation?.passed).toBe(false);
    expect(partialRes.objectiveEvaluation?.checks[0]?.detail).toContain('waves 1/2');
  });

  it('reports wipe when setup kills the party and timeout when the horizon ends with enemies alive', () => {
    const wipeBuild = truthBuild(selfDestructTrait.id);
    const wipeRes = evaluateBuild(
      wipeBuild,
      truthData,
      truthIndex,
      customWaves([[{ creatureId: TRUTH_TANK.id }]], { horizon: 3 }),
      'truth-wipe',
    );
    const wipe = wipeRes.expected;
    expect(wipe.outcome).toBe('wipe');
    expect(wipe.teamHpRemainingPct).toBe(0);
    expect(wipe.deaths).toBeGreaterThan(0);
    expect(wipe.enemyHpRemainingPct).toBeGreaterThan(0);
    expect(wipe.clearTurns).toBeNull();
    expect(wipe.ttkTurns).toBeNull();
    expect(wipe.wavesCleared).toBe(0);
    expect(wipe.perTurn).toHaveLength(1);
    expect(wipe.perTurn[0]!.teamHpRemainingPct).toBe(0);
    expect(wipeRes.objectiveEvaluation).toMatchObject({
      passed: false,
      status: 'fail',
      cleared: false,
      outcome: 'wipe',
    });
    expect(wipeRes.objectiveEvaluation?.checks[0]?.detail).toContain('Party wiped before clearing');

    const timeoutOpts = customWaves([[{ creatureId: TRUTH_TANK.id }]], { horizon: 1 });
    const timeoutRes = evaluateBuild(truthBuild(null), truthData, truthIndex, timeoutOpts, 'truth-timeout');
    expect(timeoutRes.expected.outcome).toBe('timeout');
    expect(timeoutRes.expected.teamHpRemainingPct).toBeGreaterThan(0);
    expect(timeoutRes.expected.perTurn).toHaveLength(1);
    expect(timeoutRes.objectiveEvaluation?.outcome).toBe('timeout');
    expect(timeoutRes.objectiveEvaluation?.passed).toBe(false);
    expect(timeoutRes.objectiveEvaluation?.checks[0]?.detail).toContain('Not cleared within horizon');
  });

  it('objective evaluation uses explicit outcome and validates Clear / No-loss / Survival semantics', () => {
    const resolved = { kind: 'library', objective: 'clear', name: 'Pack', id: 'x' } as const;
    const perTurn5 = Array.from({ length: 5 }, (_, i) => ({
      turn: i + 1, damage: 100, damageTaken: 100,
      enemyHpRemainingPct: Math.max(0, 80 - i * 20),
      teamHpRemainingPct: Math.max(0, 80 - i * 15),
    }));

    // Explicit outcome overrides stale legacy fields in one shared clear-state rule.
    expect(isSimOutcome('clear')).toBe(true);
    expect(isSimOutcome('timeout')).toBe(true);
    expect(isSimOutcome('crash')).toBe(false);
    expect(clearedFromMetrics({ outcome: 'clear', waves: 2, wavesCleared: 0, clearTurns: 1 })).toBe(true);
    expect(clearedFromMetrics({ outcome: 'timeout', waves: 1, wavesCleared: 1, clearTurns: 1 })).toBe(false);
    expect(outcomeOf({ ...baseMetrics({ outcome: 'wipe' }) })).toBe('wipe');
    expect(outcomeOf(baseMetrics({ outcome: undefined, clearTurns: null, ttkTurns: null, enemyHpRemainingPct: 40, teamHpRemainingPct: 30, waves: 1, wavesCleared: 0 }))).toBe('timeout');
    expect(outcomeOf(baseMetrics({ outcome: undefined, clearTurns: null, ttkTurns: null, enemyHpRemainingPct: 40, teamHpRemainingPct: 0, waves: 1, wavesCleared: 0 }))).toBe('wipe');

    const clearPass = evaluateObjective({
      mode: 'clear',
      resolved,
      metrics: baseMetrics({ outcome: 'clear', waves: 2, wavesCleared: 0, clearTurns: 1 }),
    });
    expect(clearPass).toMatchObject({ passed: true, status: 'pass', cleared: true, outcome: 'clear' });

    const timeoutFail = evaluateObjective({
      mode: 'clear',
      resolved,
      metrics: baseMetrics({ outcome: 'timeout', waves: 1, wavesCleared: 0, clearTurns: null, ttkTurns: null, enemyHpRemainingPct: 37 }),
    });
    expect(timeoutFail).toMatchObject({ passed: false, status: 'fail', outcome: 'timeout' });
    expect(timeoutFail.checks[0]?.detail).toContain('Not cleared within horizon');

    const wipeFail = evaluateObjective({
      mode: 'clear',
      resolved,
      metrics: baseMetrics({ outcome: 'wipe', waves: 1, wavesCleared: 0, clearTurns: null, ttkTurns: null, enemyHpRemainingPct: 80, teamHpRemainingPct: 0 }),
    });
    expect(wipeFail).toMatchObject({ passed: false, status: 'fail', outcome: 'wipe' });
    expect(wipeFail.checks[0]?.detail).toContain('Party wiped before clearing');

    expect(evaluateObjective({
      mode: 'no-loss',
      resolved,
      metrics: baseMetrics({ outcome: 'clear', deaths: 0 }),
    }).passed).toBe(true);
    expect(evaluateObjective({
      mode: 'no-loss',
      resolved,
      metrics: baseMetrics({ outcome: 'clear', deaths: 2 }),
    }).passed).toBe(false);
    expect(evaluateObjective({
      mode: 'no-loss',
      resolved,
      metrics: baseMetrics({ outcome: 'timeout', clearTurns: null, ttkTurns: null, enemyHpRemainingPct: 30, waves: 1, wavesCleared: 0, deaths: 0 }),
    }).passed).toBe(false);

    // Survival: early clear PASSES (even before turn N), clear on/after N PASSES, live through N PASSES.
    const early = evaluateObjective({
      mode: 'survival', survivalTurns: 5, resolved,
      metrics: baseMetrics({
        outcome: 'clear', clearTurns: 2, ttkTurns: 2, wavesCleared: 1,
        enemyHpRemainingPct: 0, teamHpRemainingPct: 55, perTurn: perTurn5.slice(0, 2),
      }),
    });
    expect(early).toMatchObject({ passed: true, status: 'pass', outcome: 'clear' });
    expect(early.checks[0]?.detail).toContain('encounter cleared early');

    const onN = evaluateObjective({
      mode: 'survival', survivalTurns: 5, resolved,
      metrics: baseMetrics({
        outcome: 'clear', clearTurns: 5, ttkTurns: 5, wavesCleared: 1,
        enemyHpRemainingPct: 0, teamHpRemainingPct: 55, perTurn: perTurn5,
      }),
    });
    expect(onN.passed).toBe(true);
    expect(onN.checks[0]?.detail).toContain('Survived 5 turns and cleared at turn 5');

    const clearedAfterN = evaluateObjective({
      mode: 'survival', survivalTurns: 5, resolved,
      metrics: baseMetrics({
        outcome: 'clear', clearTurns: 7, ttkTurns: 7, wavesCleared: 1,
        enemyHpRemainingPct: 0, teamHpRemainingPct: 50, perTurn: perTurn5,
      }),
    });
    expect(clearedAfterN.passed).toBe(true);
    expect(clearedAfterN.checks[0]?.detail).toContain('cleared at turn 7');

    const survivedN = evaluateObjective({
      mode: 'survival', survivalTurns: 5, resolved,
      metrics: baseMetrics({
        outcome: 'timeout', clearTurns: null, ttkTurns: null, wavesCleared: 0,
        enemyHpRemainingPct: 40, teamHpRemainingPct: 40, deaths: 2, perTurn: perTurn5,
      }),
    });
    expect(survivedN.passed).toBe(true);
    expect(survivedN.checks[0]?.detail).toContain('Party alive after turn 5');

    const failedBeforeN = evaluateObjective({
      mode: 'survival', survivalTurns: 5, resolved,
      metrics: baseMetrics({
        outcome: 'timeout', clearTurns: null, ttkTurns: null, wavesCleared: 0,
        enemyHpRemainingPct: 40, teamHpRemainingPct: 40, perTurn: perTurn5.slice(0, 3),
      }),
    });
    expect(failedBeforeN.passed).toBe(false);
    expect(failedBeforeN.checks[0]?.detail).toContain('shorter than Survival 5');

    const wiped = evaluateObjective({
      mode: 'survival', survivalTurns: 5, resolved,
      metrics: baseMetrics({
        outcome: 'wipe', clearTurns: null, ttkTurns: null, wavesCleared: 0,
        enemyHpRemainingPct: 60, teamHpRemainingPct: 0, deaths: 6, perTurn: perTurn5.slice(0, 3),
      }),
    });
    expect(wiped.passed).toBe(false);
    expect(wiped.checks[0]?.detail).toContain('Party wiped before/at turn 5');
  });

  it('Compare evaluation prepares options and attaches objectiveEvaluation identically to Numbers', () => {
    const options: SimOptions = {
      ...DEFAULT_SIM_OPTIONS,
      level: 100,
      horizon: 1,
      scenario: 'library',
      scenarioId: 'master:brownie',
      objective: 'survival',
      survivalTurns: 5,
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
      outcome: full.expected.outcome,
      waves: full.expected.waves,
      wavesCleared: full.expected.wavesCleared,
      clearTurns: full.expected.clearTurns,
      ttkTurns: full.expected.ttkTurns,
      enemyHpRemainingPct: full.expected.enemyHpRemainingPct,
      teamHpRemainingPct: full.expected.teamHpRemainingPct,
      totalDamage: full.expected.totalDamage,
      perTurn: full.expected.perTurn,
    });
    expect(q.objectiveEvaluation).toEqual(full.objectiveEvaluation);
    expect(q.objectiveEvaluation).toMatchObject({
      mode: 'survival',
      label: 'Survival 5',
      passed: true,
      status: 'pass',
      outcome: 'clear',
      clearTurns: 1,
    });

    // A different objective must use a distinct cache entry (no cross-objective cache reuse).
    const clearOpts: SimOptions = { ...options, objective: 'clear', horizon: 1 };
    expect(compareEvalCacheKey(demoBuild, clearOpts, 'truth-compare-parity'))
      .not.toBe(compareEvalCacheKey(demoBuild, options, 'truth-compare-parity'));
    const clearOutcome = evaluateCompareBuild(demoBuild, data, index, clearOpts, 'truth-compare-parity');
    expect(clearOutcome.result).not.toBe(q);
    expect(clearOutcome.result?.options.horizon).toBe(1);
    expect(clearOutcome.result?.objectiveEvaluation?.mode).toBe('clear');
  });

  it('includes difficulty, instability, objective and survivalTurns in all cache keys', () => {
    const base: SimOptions = {
      ...DEFAULT_SIM_OPTIONS,
      level: 100,
      horizon: 5,
      scenario: 'library',
      scenarioId: 'gate:4080:d1',
    };
    const variants: Array<[string, Partial<SimOptions>]> = [
      ['difficulty', { difficulty: 3 }],
      ['instability', { instability: 3 }],
      ['objective', { objective: 'no-loss' }],
      ['survival-objective', { objective: 'survival' }],
      ['survival-turns', { objective: 'survival', survivalTurns: 9 }],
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
    // survivalTurns is only meaningful for survival, but differing values must not collide there.
    expect(compareOptionsSignature({ ...base, objective: 'survival', survivalTurns: 9 }))
      .not.toBe(compareOptionsSignature({ ...base, objective: 'survival', survivalTurns: 5 }));
    // Defaults normalized identically (explicit defaults == omitted optional fields).
    expect(compareOptionsSignature({ ...base, difficulty: 0, instability: 0, objective: 'clear', survivalTurns: 5 }))
      .toBe(baseSig);
    expect(replayOptionsKey({ ...base, difficulty: 0, instability: 0, objective: 'clear', survivalTurns: 5 }))
      .toBe(baseOptKey);
    // Replay option cloning keeps all fields that now participate in the key.
    const cloned = scenarioReplayOptions({ ...base, difficulty: 4, instability: 2, objective: 'survival', survivalTurns: 7, lightweight: true });
    expect(cloned).toMatchObject({ difficulty: 4, instability: 2, objective: 'survival', survivalTurns: 7 });
    expect(cloned.lightweight).toBeUndefined();
    expect(arenaReplayCacheKey('mine:b1', 'gate', demoBuild, cloned))
      .not.toBe(arenaReplayCacheKey('mine:b1', 'gate', demoBuild, base));
  });
});

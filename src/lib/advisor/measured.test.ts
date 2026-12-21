import { describe, expect, it } from 'vitest';
import {
  benchmarkNameForSimOptions, formatSimSettings, measuredAdvice, measuredAdviceFromOptimize, measuredAdviceIsStale,
  simOptionsKey,
} from './measured';
import { buildTeamProfile } from './profile';
import { FIXTURE, gem, newBuild, testEnv } from './testFixtures';
import type { SimOptions, SimResult } from '../sim/types';
import type { OptimizerBenchmarkMetrics, OptimizerBenchmarkResult, OptimizerCandidateResultV2 } from '../sim/optimizerTypes';

const OPTS: SimOptions = {
  level: 100,
  horizon: 5,
  scenario: 'dummy',
  gearMode: 'benchmark',
  baseline: { guildBonuses: false, mastery: false, knowledge: false, personality: false },
  dummy: { hp: null, defense: null },
  scenarioId: null,
  realmDepth: 1,
  enemyLevel: null,
  encounter: null,
};

function simResult(overrides: Partial<SimResult['expected']> = {}, opts: SimOptions = OPTS): SimResult {
  const expected = {
    rng: 'expected',
    totalDamage: 1000,
    damagePerTurn: [200, 200, 200, 200, 200],
    perTurn: [{ turn: 1, damage: 200, damageTaken: 100, enemyHpRemainingPct: 80, teamHpRemainingPct: 90 }],
    ttkTurns: null,
    targetHp: 1000,
    enemyHpRemainingPct: 0,
    damageTaken: 100,
    healingDone: 50,
    teamHpRemainingPct: 90,
    deaths: 0,
    firstActor: 'Aegis Angel',
    allyOrder: ['Aegis Angel'],
    breakdown: [{ source: 'Fireball', kind: 'spell', amount: 400, pct: 40 }],
    log: [],
    combatants: [],
    statusApplications: 4,
    ...overrides,
  };
  return {
    expected: expected as SimResult['expected'],
    best: { totalDamage: 1100, totalDamageUncapped: undefined } as unknown as SimResult['best'],
    worst: { totalDamage: 950 } as unknown as SimResult['worst'],
    bounds: { low: 950, high: 1100 },
    coverage: {
      total: 2, modeled: 2, pct: 100,
      entries: [],
      ignored: [],
      clauses: { exact: 2, approx: 0, unmodeled: 0 },
    },
    assumptions: [],
    options: opts,
  };
}

function optMetrics(overrides: Partial<OptimizerBenchmarkMetrics> = {}): OptimizerBenchmarkMetrics {
  return {
    expectedDamage: 1000,
    bestDamage: 1200,
    worstDamage: 800,
    rawDamage: 1000,
    overkillDamage: 0,
    ttkTurns: 3,
    clearTurns: 3,
    targetHp: 3000,
    survivabilityPct: 85,
    consistencyPct: 90,
    speedScore: 5,
    damageTaken: 500,
    healingDone: 100,
    deaths: 0,
    enemyHpRemainingPct: 0,
    waves: 1,
    wavesCleared: 1,
    controlRaw: 4,
    controlQuality: 2.5,
    statusApplications: 4,
    debuffsApplied: 3,
    triggersFired: 2,
    dodges: 1,
    crits: 1,
    resurrections: 0,
    minionsSummoned: 0,
    coveragePct: 100,
    fusedCount: 0,
    ...overrides,
  };
}

function bench(id: 'dummy' | 'enemy', metrics: OptimizerBenchmarkMetrics): OptimizerBenchmarkResult {
  return {
    id,
    label: id === 'enemy' ? 'Enemy attack benchmark' : 'Training Dummy benchmark',
    scenarioName: id === 'enemy' ? 'Enemy attack benchmark' : 'Training Dummy',
    description: '',
    objective: id === 'enemy' ? 'clear' : 'dummy',
    metrics,
    coverageTiers: { exact: 4, approx: 0, unmodeled: 0 },
    coveragePct: 100,
    options: { ...OPTS },
  };
}

function candidate(overrides: { dummy?: Partial<OptimizerBenchmarkMetrics>; enemy?: Partial<OptimizerBenchmarkMetrics>; breakdown?: { source: string; kind: string; amount: number; pct: number }[] } = {}): OptimizerCandidateResultV2 {
  const dummy = bench('dummy', optMetrics(overrides.dummy));
  const enemy = bench('enemy', optMetrics(overrides.enemy));
  return {
    rank: 1,
    score: 50,
    label: 'Candidate',
    summary: '',
    metrics: {
      expectedDamage: dummy.metrics.expectedDamage,
      bestDamage: dummy.metrics.bestDamage,
      worstDamage: dummy.metrics.worstDamage,
      ttkTurns: dummy.metrics.ttkTurns,
      survivabilityPct: enemy.metrics.survivabilityPct,
      consistencyPct: enemy.metrics.consistencyPct,
      coveragePct: 100,
      speedScore: dummy.metrics.speedScore,
      acquisitionCost: 0,
    },
    breakdown: overrides.breakdown,
    build: newBuild('Candidate build'),
    changes: [],
    benchmarks: { dummy, enemy },
    scoreBreakdown: [],
    signature: 'sig-1',
    coverage: { total: 4, modeled: 4, pct: 100, entries: [], ignored: [] },
    enemyCoverage: { total: 2, modeled: 2, pct: 100, entries: [], ignored: [] },
    coverageTiers: { exact: 4, approx: 0, unmodeled: 0, exactPct: 100, modeledPct: 100, approxPct: 0 },
    warnings: [],
    unmodeledPicks: [],
    inertPicks: [],
    approxPicks: [],
  };
}

describe('measured Advice', () => {
  it('formats benchmark names, settings and stable sim keys', () => {
    expect(benchmarkNameForSimOptions(OPTS)).toBe('Training Dummy');
    expect(benchmarkNameForSimOptions({ ...OPTS, scenario: 'boss' })).toBe('Boss preset');
    expect(benchmarkNameForSimOptions({ ...OPTS, scenario: 'library', scenarioId: 'scn:1' })).toContain('scn:1');
    expect(formatSimSettings(OPTS)).toContain('Ally Lv 100');
    expect(formatSimSettings(OPTS)).toContain('5 turns');
    expect(formatSimSettings(OPTS)).toContain('benchmark gear');
    expect(simOptionsKey(OPTS)).toBe(simOptionsKey({ ...OPTS, lightweight: true }));
    expect(simOptionsKey(OPTS)).not.toBe(simOptionsKey({ ...OPTS, horizon: 9 }));
  });

  it('emits clear failure, survivability, concentration, consistency and control items with numbers', () => {
    const { data, index } = testEnv();
    const build = newBuild('Measured');
    build.party[0].creatureId = FIXTURE.aegisAngel;
    build.party[0].gems[0] = gem({ spellId: 'spell:fireball', tier: 5, propertyIds: [null, null, null] });
    const profile = buildTeamProfile(build, data, index);
    const opts: SimOptions = { ...OPTS, scenario: 'custom', encounter: { waves: [[{ creatureId: FIXTURE.aegisAngel }]], label: 'Test Wave' } };
    const result = simResult({
      waves: 2,
      wavesCleared: 1,
      clearTurns: null,
      enemyHpRemainingPct: 55,
      teamHpRemainingPct: 35,
      deaths: 1,
      totalDamage: 1000,
      breakdown: [{ source: 'Fireball', kind: 'spell', amount: 900, pct: 90 }],
      statusApplications: 0,
    }, opts);
    (result.worst as { totalDamage: number }).totalDamage = 300;
    const items = measuredAdvice(result, opts, build, profile, { limit: 6 });
    const ids = items.map((i) => i.id);
    expect(ids).toEqual(expect.arrayContaining([
      'measured:clear-failure',
      'measured:low-survivability',
      'measured:damage-concentration',
      'measured:consistency-low',
      'measured:control-low',
    ]));
    for (const item of items) {
      expect(item.confidence).toBe('measured');
      expect(item.evidence.benchmark?.name).toBe('Test Wave');
      expect(item.evidence.benchmark?.settings).toContain('Ally Lv 100');
      expect(item.evidence.benchmark?.simKey).toBe(simOptionsKey(result.options));
      expect(item.evidence.benchmark?.buildFingerprint).toBe(profile.fingerprint);
      expect(item.evidence.benchmark?.stale).toBeFalsy();
      expect(item.evidence.facts?.length).toBeGreaterThan(0);
    }
    const clear = items.find((i) => i.id === 'measured:clear-failure')!;
    expect(clear.priority).toBe('high');
    expect(clear.reason).toMatch(/55%/);
    expect(clear.reason).toMatch(/1\/2 waves/);
    const surv = items.find((i) => i.id === 'measured:low-survivability')!;
    expect(surv.reason).toMatch(/1 death/);
    expect(surv.reason).toMatch(/35%/);
    const conc = items.find((i) => i.id === 'measured:damage-concentration')!;
    expect(conc.reason).toMatch(/Fireball/);
    expect(conc.reason).toMatch(/90%/);
    expect(surv.tier).toBe(1);
  });

  it('respects limit and stays quiet on a healthy result', () => {
    const build = newBuild('Healthy');
    const healthy = simResult();
    const items = measuredAdvice(healthy, OPTS, build, null);
    expect(items).toEqual([]);
    const limited = measuredAdvice(simResult({
      teamHpRemainingPct: 20,
      deaths: 2,
      breakdown: [{ source: 'X', kind: 'spell', amount: 1000, pct: 100 }],
      statusApplications: 0,
    }), OPTS, build, null, { limit: 1 });
    expect(limited).toHaveLength(1);
    expect(limited[0].id).toBe('measured:low-survivability');
  });

  it('marks stale measurements when passed options differ from result options', () => {
    const build = newBuild('Stale');
    const result = simResult({ teamHpRemainingPct: 30 }, OPTS);
    const items = measuredAdvice(result, { ...OPTS, horizon: 9 }, build, null);
    expect(items.length).toBe(1);
    expect(items[0].evidence.benchmark?.stale).toBe(true);
    expect(measuredAdviceIsStale(items[0], { simKey: simOptionsKey({ ...OPTS, horizon: 9 }) })).toBe(true);
    expect(measuredAdviceIsStale(items[0], { buildFingerprint: 'other' })).toBe(true);
    expect(measuredAdviceIsStale(items[0], { buildFingerprint: items[0].evidence.benchmark?.buildFingerprint, simKey: items[0].evidence.benchmark?.simKey })).toBe(true);
  });

  it('emits the unmodeled healing caveat only when unmodeled healing picks exist', () => {
    const { data, index } = testEnv();
    const build = newBuild('Healing caveat');
    const slot = build.party[0];
    slot.creatureId = FIXTURE.aegisAngel;
    slot.artifactTraitId = 'trait:master-of-bards'; // unmodeled utility in snapshot? force unmodeled via adjusted trait text fallback below
    const coverage = {
      total: 1, modeled: 0, pct: 0,
      entries: [{
        kind: 'trait' as const, name: 'Unmodeled Healing Aura', modeled: false, rules: [], ignored: 'heals allies but is not modeled', tier: 'unmodeled' as const,
      }],
      ignored: ['Unmodeled Healing Aura'],
      clauses: { exact: 0, approx: 0, unmodeled: 1 },
    };
    const result = simResult({ healingDone: 0 });
    result.coverage = coverage;
    const profile = buildTeamProfile(build, data, index);
    const items = measuredAdvice(result, OPTS, build, profile, { limit: 6 });
    const caveat = items.find((i) => i.id === 'measured:unmodeled-healing-caveat')!;
    expect(caveat).toBeDefined();
    expect(caveat.category).toBe('verify');
    expect(caveat.confidence).toBe('measured');
    expect(caveat.reason).toContain('Unmodeled Healing Aura');
    expect(caveat.reason).toContain('0');
  });

  it('derives optimizer measured advice from candidate benchmarks and respects caps', () => {
    const { data, index } = testEnv();
    const build = newBuild('Opt candidate');
    build.party[0].creatureId = FIXTURE.aegisAngel;
    build.party[0].gems[0] = gem({ spellId: 'spell:fireball', tier: 5, propertyIds: [null, null, null] });
    const profile = buildTeamProfile(build, data, index);
    const cand = candidate({
      enemy: {
        clearTurns: null,
        enemyHpRemainingPct: 40,
        survivabilityPct: 30,
        deaths: 1,
        consistencyPct: 40,
        debuffsApplied: 0,
        statusApplications: 0,
        controlQuality: 0,
      },
      dummy: { consistencyPct: 95 },
      breakdown: [{ source: 'Fireball', kind: 'spell', amount: 900, pct: 90 }],
    });
    const items = measuredAdviceFromOptimize(cand, null, profile, { limit: 8 });
    const ids = items.map((i) => i.id);
    expect(ids).toEqual(expect.arrayContaining([
      'measured:optimize-enemy-clear-failure',
      'measured:optimize-low-survivability',
      'measured:optimize-consistency-low',
      'measured:optimize-damage-concentration',
      'measured:optimize-control-low',
    ]));
    for (const it of items) {
      expect(it.confidence).toBe('measured');
      expect(it.evidence.benchmark?.name).toBeTruthy();
      expect(it.evidence.benchmark?.settings).toContain('Ally Lv 100');
      expect(it.evidence.benchmark?.candidateSignature).toBe('sig-1');
    }
    const limited = measuredAdviceFromOptimize(cand, null, profile, { limit: 2 });
    expect(limited).toHaveLength(2);
    // Signature/fingerprint mismatch flags staleness.
    const any = items[0];
    expect(measuredAdviceIsStale(any, { buildFingerprint: 'different' })).toBe(true);
  });
});

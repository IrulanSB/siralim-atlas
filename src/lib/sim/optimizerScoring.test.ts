import { describe, expect, it } from 'vitest';
import { computeObjectiveScore } from './optimizerScoring';
import type { OptimizerBenchmarkMetrics } from './optimizerTypes';

function metrics(patch: Partial<OptimizerBenchmarkMetrics> = {}): OptimizerBenchmarkMetrics {
  return {
    expectedDamage: 1000, bestDamage: 1000, worstDamage: 800, rawDamage: 1000, overkillDamage: 0,
    ttkTurns: 2, clearTurns: 2, targetHp: 1000, survivabilityPct: 80, worstSurvivabilityPct: 80, worstDeaths: 0,
    consistencyPct: 80, speedScore: 100, damageTaken: 100, healingDone: 0, deaths: 0, enemyHpRemainingPct: 0,
    controlRaw: 4, controlQuality: 1, statusApplications: 2, debuffsApplied: 2, triggersFired: 0, dodges: 0,
    crits: 0, resurrections: 0, minionsSummoned: 0, coveragePct: 50, fusedCount: 0,
    ...patch,
  };
}

describe('optimizer scoring worst-case survival', () => {
  const baseWeights = { damage: 8, ttk: 5, survivability: 4, consistency: 3, speed: 2, acquisition: 0, control: 3 };

  it('adds a worst-case survival component only weighted when worstSurvival > 0', () => {
    const off = computeObjectiveScore({
      weights: baseWeights, dummy: metrics(), enemy: metrics(), baselineDummy: metrics(),
      cost: null, baselineCost: null, softCost: false, level: 100, horizon: 20,
    });
    const comp = off.components.find((c) => c.key === 'enemy.worstSurvival')!;
    expect(comp.weight).toBe(0);
    expect(comp.contribution).toBe(0);

    const on = computeObjectiveScore({
      weights: { ...baseWeights, worstSurvival: 10 }, dummy: metrics(), enemy: metrics(), baselineDummy: metrics(),
      cost: null, baselineCost: null, softCost: false, level: 100, horizon: 20,
    });
    expect(on.components.find((c) => c.key === 'enemy.worstSurvival')!.contribution).toBeCloseTo(8, 5);
    expect(on.objectiveScore).toBeGreaterThan(off.objectiveScore);
  });

  it('penalises any death in the worst-case run by halving worst-case survival quality', () => {
    const score = (worstDeaths: number, worstHp: number) => computeObjectiveScore({
      weights: { ...baseWeights, worstSurvival: 10 },
      dummy: metrics(), enemy: metrics({ worstSurvivabilityPct: worstHp, worstDeaths }), baselineDummy: metrics(),
      cost: null, baselineCost: null, softCost: false, level: 100, horizon: 20,
    }).components.find((c) => c.key === 'enemy.worstSurvival')!.quality;
    expect(score(0, 100)).toBe(1);
    expect(score(1, 100)).toBe(0.5);
    expect(score(0, 50)).toBe(0.5);
    expect(score(2, 0)).toBe(0);
  });

  it('caps dummy damage quality and sanitizes non-finite metrics so wiped candidates cannot outrank safe builds', () => {
    const neverDie = { ...baseWeights, damage: 2, ttk: 1, survivability: 8, consistency: 4, speed: 1, control: 6, worstSurvival: 10 };
    const compute = (
      patch: { dummy?: Partial<OptimizerBenchmarkMetrics>; enemy?: Partial<OptimizerBenchmarkMetrics> },
      objective?: 'clear' | 'no-loss' | 'survival',
    ) => computeObjectiveScore({
      weights: neverDie,
      dummy: metrics(patch.dummy),
      enemy: metrics(patch.enemy),
      baselineDummy: metrics(),
      cost: null, baselineCost: null, softCost: false, level: 100, horizon: 20,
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

    // Under No-loss, survival gates dummy damage so a wiped candidate cannot outrank a safe one.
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
});

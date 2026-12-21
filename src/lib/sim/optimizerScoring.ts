import type { GoalWeights } from './types';
import type { OptimizerBenchmarkMetrics, OptimizerScoreComponent } from './optimizerTypes';
import { ttkValueFrom } from './optimizerBenchmarks';

export interface ScoreComputeArgs {
  weights: GoalWeights & { control?: number };
  dummy: OptimizerBenchmarkMetrics;
  enemy: OptimizerBenchmarkMetrics;
  baselineDummy: OptimizerBenchmarkMetrics;
  cost: number | null;
  baselineCost: number | null;
  softCost: boolean;
  level: number;
  horizon: number;
}

export interface ScoreComputation {
  objectiveScore: number;
  components: OptimizerScoreComponent[];
}

export function clamp01(v: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
}

function capRatio3(v: number): number {
  return Math.max(0, Math.min(3, Number.isFinite(v) ? v : 0));
}

function round(n: number, digits = 6): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

/**
 * Objective score = weighted sum of explicit component qualities across BOTH benchmarks:
 *  - Training Dummy: damage (ratio vs starting build), kill speed/clear-turn value, absolute Speed quality
 *  - Enemy attack benchmark: survival (team HP remaining), control (status disruption/dodges/triggers/
 *    resurrections/minions), reliability (worst/expected consistency floor)
 *  - Acquisition cost (only when soft cost scoring is on and a cost exists)
 * Coverage is NEVER part of the score; it is reported separately as exact/approx/unmodeled clauses.
 */
export function computeObjectiveScore(args: ScoreComputeArgs): ScoreComputation {
  const { weights: w, dummy, enemy, baselineDummy, cost, baselineCost, softCost, level, horizon } = args;
  const components: OptimizerScoreComponent[] = [];

  // Dummy damage: continuous ratio vs the starting build (matches prior behavior; not capped).
  const damageQuality = Math.max(0, dummy.expectedDamage / Math.max(1, baselineDummy.expectedDamage));
  components.push({
    key: 'dummy.damage',
    label: 'Damage · dummy',
    benchmark: 'dummy',
    weight: w.damage,
    quality: damageQuality,
    contribution: w.damage * damageQuality,
    detail: `${Math.round(dummy.expectedDamage).toLocaleString('en-US')} vs starting ${Math.round(baselineDummy.expectedDamage).toLocaleString('en-US')} (ratio ${damageQuality.toFixed(3)})`,
  });

  // Dummy kill speed: (horizon + 1 - TTK) / horizon, 0 when it does not kill in the horizon.
  const ttkQuality = ttkValueFrom(dummy.ttkTurns, horizon);
  components.push({
    key: 'dummy.ttk',
    label: 'Time to kill · dummy',
    benchmark: 'dummy',
    weight: w.ttk,
    quality: ttkQuality,
    contribution: w.ttk * ttkQuality,
    detail: dummy.ttkTurns != null ? `kills in ${dummy.ttkTurns} turn${dummy.ttkTurns === 1 ? '' : 's'} (horizon ${horizon})` : `no kill in ${horizon} turns`,
  });

  // Dummy Speed: absolute log2 quality against level-based canonical reference (baseline-independent).
  const canonicalRef = Math.max(1, level * 10);
  const speedQuality = Math.max(0, Math.min(3, Math.log2(1 + dummy.speedScore / canonicalRef)));
  components.push({
    key: 'dummy.speed',
    label: 'Speed · dummy',
    benchmark: 'dummy',
    weight: w.speed,
    quality: speedQuality,
    contribution: w.speed * speedQuality,
    detail: `speed score ${dummy.speedScore.toFixed(1)} vs canonical Lv×10 = ${canonicalRef}`,
  });

  // Enemy survival: team HP remaining percentage (deaths are reflected in remaining HP too).
  const survivalQuality = clamp01(enemy.survivabilityPct / 100);
  components.push({
    key: 'enemy.survival',
    label: 'Survivability · enemy attack',
    benchmark: 'enemy',
    weight: w.survivability,
    quality: survivalQuality,
    contribution: w.survivability * survivalQuality,
    detail: `${enemy.survivabilityPct}% team HP left · ${enemy.deaths} death${enemy.deaths === 1 ? '' : 's'} vs real enemies`,
  });

  // Enemy control: continuous log quality from debuffs applied, triggers, dodges, resurrections, minions.
  const controlQuality = enemy.controlQuality;
  components.push({
    key: 'enemy.control',
    label: 'Control · enemy attack',
    benchmark: 'enemy',
    weight: w.control ?? 3,
    quality: controlQuality,
    contribution: (w.control ?? 3) * controlQuality,
    detail: `raw control ${enemy.controlRaw.toFixed(1)} (${enemy.debuffsApplied} debuff applications, ${enemy.dodges} dodge${enemy.dodges === 1 ? '' : 's'}, ${enemy.triggersFired} trigger${enemy.triggersFired === 1 ? '' : 's'})`,
  });

  // Enemy reliability: worst-case floor relative to expected (consistency).
  const reliabilityQuality = clamp01(enemy.consistencyPct / 100);
  components.push({
    key: 'enemy.reliability',
    label: 'Reliability · enemy attack',
    benchmark: 'enemy',
    weight: w.consistency,
    quality: reliabilityQuality,
    contribution: w.consistency * reliabilityQuality,
    detail: `${enemy.consistencyPct}% worst-case floor vs expected under real enemy attacks`,
  });

  // Acquisition cost (soft cost only; hard caps are a constraint, not a score).
  let acquisitionQuality = 0;
  let acqDetail = 'soft cost scoring off or no cost estimate';
  if (w.acquisition > 0 && softCost && cost != null) {
    const denom = baselineCost != null && baselineCost > 0 ? baselineCost : Math.max(1, cost);
    acquisitionQuality = capRatio3(denom / Math.max(1, cost));
    acqDetail = `cost ${Math.round(cost).toLocaleString('en-US')} vs starting ${baselineCost != null ? Math.round(baselineCost).toLocaleString('en-US') : 'n/a'}`;
  } else if (cost != null) {
    acqDetail = `cost ${Math.round(cost).toLocaleString('en-US')} (not weighted)`;
  }
  components.push({
    key: 'acquisition',
    label: 'Acquisition cost',
    benchmark: 'acquisition',
    weight: w.acquisition,
    quality: acquisitionQuality,
    contribution: w.acquisition * acquisitionQuality,
    detail: acqDetail,
  });

  const rounded = components.map((c) => ({
    ...c,
    quality: round(c.quality),
    contribution: round(c.contribution),
  }));
  const objectiveScore = round(rounded.reduce((sum, c) => sum + c.contribution, 0));
  return { objectiveScore, components: rounded };
}

export function scoringFormulaLines(): string[] {
  return [
    'Objective = Σ weight × quality across both benchmarks (coverage is never scored):',
    '  dummy damage ratio vs starting build; dummy TTK value (horizon+1−turns)/horizon; absolute dummy speed min(3, log2(1+speed/(level×10)));',
    '  enemy-attack survival = team HP% / 100; enemy control = min(3, log2(1 + raw/4)) where raw = debuffs applied + 0.1×triggers + dodges + 2×resurrections + 0.5×minions;',
    '  enemy reliability = worst/expected damage floor; acquisition = ratio vs starting cost (soft cost only, capped at 3).',
    'Fusion policy preference is added separately after the objective score.',
  ];
}

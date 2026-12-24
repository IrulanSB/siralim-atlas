import type { GoalWeights, SimObjectiveMode } from './types';
import type { OptimizerBenchmarkMetrics, OptimizerScoreComponent } from './optimizerTypes';
import { ttkValueFrom } from './optimizerBenchmarks';

export interface ScoreComputeArgs {
  weights: GoalWeights & { control?: number; worstSurvival?: number };
  dummy: OptimizerBenchmarkMetrics;
  enemy: OptimizerBenchmarkMetrics;
  baselineDummy: OptimizerBenchmarkMetrics;
  cost: number | null;
  baselineCost: number | null;
  softCost: boolean;
  level: number;
  horizon: number;
  /** Objective mode (no-loss gates damage by expected/worst survival so wiped builds cannot win on dummy damage). */
  objective?: SimObjectiveMode;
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

/** Finite non-negative metric value; non-finite/undefined inputs score as 0. */
function finiteMetric(v: number | null | undefined): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0;
}

/**
 * Dummy damage quality: log-scaled ratio vs the starting build, capped at 12 (ratio ~4095x).
 * Log scaling keeps meaningful separation between strong builds while the cap prevents
 * runaway/overflowing dummy damage from overwhelming survival, reliability and worst-case
 * survival terms (e.g. a wiped glass-cannon candidate under Never die).
 */
export function boundedDamageQuality(dummyExpectedDamage: number, baselineExpectedDamage: number): number {
  const base = Math.max(1, finiteMetric(baselineExpectedDamage));
  const ratio = finiteMetric(dummyExpectedDamage) / base;
  return Math.max(0, Math.min(12, Math.log2(1 + ratio)));
}

function round(n: number, digits = 6): number {
  if (!Number.isFinite(n)) return 0;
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

  // Enemy survival inputs are also used to gate damage under the No-loss objective so a wiped
  // glass-cannon candidate cannot outrank a surviving build on dummy damage alone.
  const survivabilityPct = finiteMetric(enemy.survivabilityPct);
  const enemyDeaths = finiteMetric(enemy.deaths);
  const survivalQuality = clamp01(survivabilityPct / 100);
  const worstHp = finiteMetric(enemy.worstSurvivabilityPct ?? enemy.survivabilityPct);
  const worstDeaths = finiteMetric(enemy.worstDeaths ?? enemy.deaths);
  const worstSurvivalQuality = clamp01(worstHp / 100) * (worstDeaths === 0 ? 1 : 0.5);
  // Under No-loss, expected survival gates dummy damage (and any expected death dampens it), so a
  // wiped glass-cannon candidate cannot outrank a surviving build on damage alone. Worst-case
  // survival remains its own explicit weighted component.
  const noLossGate = args.objective === 'no-loss'
    ? survivalQuality * (enemyDeaths === 0 ? 1 : 0.25)
    : 1;

  // Dummy damage: log-scaled ratio vs the starting build, capped at 12 so finite overflow cannot
  // dominate survival / worst-case survival / reliability terms.
  const rawDamageRatio = finiteMetric(dummy.expectedDamage) / Math.max(1, finiteMetric(baselineDummy.expectedDamage));
  const baseDamageQuality = boundedDamageQuality(dummy.expectedDamage, baselineDummy.expectedDamage);
  const damageQuality = baseDamageQuality * noLossGate;
  components.push({
    key: 'dummy.damage',
    label: 'Damage · dummy',
    benchmark: 'dummy',
    weight: w.damage,
    quality: damageQuality,
    contribution: w.damage * damageQuality,
    detail: `${Math.round(finiteMetric(dummy.expectedDamage)).toLocaleString('en-US')} vs starting ${Math.round(finiteMetric(baselineDummy.expectedDamage)).toLocaleString('en-US')} (ratio ${rawDamageRatio.toFixed(3)}; quality ${damageQuality.toFixed(3)}${rawDamageRatio > 4095 ? ' capped at 12' : ''}${noLossGate < 1 ? `; no-loss survival gate ×${noLossGate.toFixed(3)}` : ''})`,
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
  const canonicalRef = Math.max(1, finiteMetric(level) * 10);
  const speedScore = finiteMetric(dummy.speedScore);
  const speedQuality = Math.max(0, Math.min(3, Math.log2(1 + speedScore / canonicalRef)));
  components.push({
    key: 'dummy.speed',
    label: 'Speed · dummy',
    benchmark: 'dummy',
    weight: w.speed,
    quality: speedQuality,
    contribution: w.speed * speedQuality,
    detail: `speed score ${speedScore.toFixed(1)} vs canonical Lv×10 = ${canonicalRef}`,
  });

  // Enemy survival: team HP remaining percentage (deaths are reflected in remaining HP too).
  components.push({
    key: 'enemy.survival',
    label: 'Survivability · enemy attack',
    benchmark: 'enemy',
    weight: w.survivability,
    quality: survivalQuality,
    contribution: w.survivability * survivalQuality,
    detail: `${survivabilityPct}% team HP left · ${enemyDeaths} death${enemyDeaths === 1 ? '' : 's'} vs real enemies`,
  });

  // Enemy control: continuous log quality from debuffs applied, triggers, dodges, resurrections, minions.
  const controlQuality = capRatio3(finiteMetric(enemy.controlQuality));
  const controlRaw = finiteMetric(enemy.controlRaw);
  components.push({
    key: 'enemy.control',
    label: 'Control · enemy attack',
    benchmark: 'enemy',
    weight: w.control ?? 3,
    quality: controlQuality,
    contribution: (w.control ?? 3) * controlQuality,
    detail: `raw control ${controlRaw.toFixed(1)} (${finiteMetric(enemy.debuffsApplied)} debuff applications, ${finiteMetric(enemy.dodges)} dodge${enemy.dodges === 1 ? '' : 's'}, ${finiteMetric(enemy.triggersFired)} trigger${enemy.triggersFired === 1 ? '' : 's'})`,
  });

  // Enemy reliability: worst-case floor relative to expected (consistency).
  const consistencyPct = finiteMetric(enemy.consistencyPct);
  const reliabilityQuality = clamp01(consistencyPct / 100);
  components.push({
    key: 'enemy.reliability',
    label: 'Reliability · enemy attack',
    benchmark: 'enemy',
    weight: w.consistency,
    quality: reliabilityQuality,
    contribution: w.consistency * reliabilityQuality,
    detail: `${consistencyPct}% worst-case damage floor vs expected under real enemy attacks`,
  });

  // Worst-case survival: team HP remaining and deaths in the all-unfavorable-rolls run.
  // Full quality requires 0 deaths; any worst-case death halves the team-HP quality.
  const worstSurvivalWeight = w.worstSurvival ?? 0;
  components.push({
    key: 'enemy.worstSurvival',
    label: 'Worst-case survival · enemy attack',
    benchmark: 'enemy',
    weight: worstSurvivalWeight,
    quality: worstSurvivalQuality,
    contribution: worstSurvivalWeight * worstSurvivalQuality,
    detail: `${worstHp}% team HP left · ${worstDeaths} death${worstDeaths === 1 ? '' : 's'} in the worst-case run vs real enemies`,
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
  const rawTotal = rounded.reduce((sum, c) => sum + c.contribution, 0);
  const objectiveScore = round(Number.isFinite(rawTotal) ? rawTotal : 0);
  return { objectiveScore, components: rounded };
}

export function scoringFormulaLines(): string[] {
  return [
    'Objective = Σ weight × quality across both benchmarks (coverage is never scored):',
    '  dummy damage = min(12, log2(1 + ratio vs starting build)), additionally multiplied by expected survival quality (×0.25 if any expected death) under No-loss; dummy TTK value (horizon+1−turns)/horizon; absolute dummy speed min(3, log2(1+speed/(level×10)));',
    '  enemy-attack survival = team HP% / 100; enemy control = min(3, log2(1 + raw/4)) where raw = debuffs applied + 0.1×triggers + dodges + 2×resurrections + 0.5×minions;',
    '  enemy worst-case survival = worst-run team HP% / 100 (halved if any ally dies in the worst run), weighted only when the worstSurvival weight > 0 (e.g., Never die preset);',
    '  enemy reliability = worst/expected damage floor; acquisition = ratio vs starting cost (soft cost only, capped at 3).',
    'Fusion policy preference is added separately after the objective score.',
  ];
}

import { describe, expect, it } from 'vitest';
import type { SharedBuildEvidence } from '../../lib/types';
import { createEmptyBuild } from '../../lib/build';
import { testData, testIndex } from '../playbook/playbookTestFixtures';
import { buildUpgradeDiff } from './upgradeDiff';
import { compactUnmodeledCosts } from './UpgradePage';
import { isStageOptimizeRouteState, stageOptimizeRouteState } from './upgradeLinks';
import { STAGE_ENVELOPES } from '../../lib/stagePresets';
import {
  assessEvidenceSanity, assessImpactComparison, deltaDirection, diffKindCounts, diffSlotCounts, evidenceMetricValue,
  formatImpactNumber, formatMetricDelta, impactBarWidths, partyBaseStats, statDeltaRows,
} from './upgradeImpactModel';

function evidence(overrides: Partial<SharedBuildEvidence> = {}): SharedBuildEvidence {
  return {
    kind: 'simulated',
    generatedAt: '2026-12-20T00:00:00.000Z',
    dataVersion: 'test',
    coverage: { exact: 2, approx: 1, unmodeled: 1, exactPct: 50, approxPct: 25, modeledPct: 75, unmodeledPct: 25 },
    dummy: { expectedDamage: 1200, ttkTurns: 3, speed: 80, consistencyPct: 70 },
    enemy: { survivabilityPct: 40, control: 1.25, reliabilityPct: 65, ttkTurns: 4, enemyHpRemainingPct: 25 },
    score: 55,
    ...overrides,
  };
}

describe('upgrade impact helpers', () => {
  it('reads and formats real benchmark metrics with honest deltas', () => {
    const before = evidence();
    const after = evidence({
      dummy: { expectedDamage: 1800, ttkTurns: 2, speed: 80, consistencyPct: 70 },
      enemy: { survivabilityPct: 60, control: 1.25, reliabilityPct: 65, ttkTurns: 2, enemyHpRemainingPct: 0 },
      score: 70,
    });
    expect(evidenceMetricValue(before, 'damage')).toBe(1200);
    expect(evidenceMetricValue(after, 'ttk')).toBe(2);
    expect(formatMetricDelta('damage', 1200, 1800)).toBe('+50%');
    expect(formatMetricDelta('survivability', 40, 60)).toBe('+20pt');
    expect(formatMetricDelta('ttk', 4, 2)).toBe('−2t');
    expect(deltaDirection(40, 60, true)).toBe('up');
    expect(deltaDirection(4, 2, false)).toBe('up');
    expect(deltaDirection(60, 40, true)).toBe('down');
    expect(impactBarWidths('survivability', 40, 60, 80)).toEqual({ before: 40, after: 60, target: 80 });
    expect(impactBarWidths('damage', 100, 200, null)).toEqual({ before: 50, after: 100, target: null });
  });

  it('formats large magnitudes with consistent units and keeps drop signs/directions honest', () => {
    expect(formatImpactNumber(69798391108343)).toBe('69.8T');
    expect(formatImpactNumber(17198602)).toBe('17.2M');
    expect(formatImpactNumber(28629172)).toBe('28.6M');
    expect(formatImpactNumber(1200)).toBe('1.2k');
    expect(formatImpactNumber(999)).toBe('999');
    expect(formatImpactNumber(null)).toBe('—');
    expect(formatImpactNumber(Number.NaN)).toBe('—');
    // A legitimate stat drop must render a negative delta and a "down" (worse) direction.
    expect(formatMetricDelta('damage', 1000, 800)).toBe('−20%');
    expect(deltaDirection(1000, 800, true)).toBe('down');
    expect(formatMetricDelta('survivability', 100, 82.6)).toBe('−17.4pt');
    expect(deltaDirection(100, 82.6, true)).toBe('down');
    expect(formatMetricDelta('speed', 753.9, 736.2)).toBe('−2.3%');
    expect(deltaDirection(753.9, 736.2, true)).toBe('down');
    // Slower TTK is mathematically "+" but a worse outcome; faster TTK is "−" and better.
    expect(formatMetricDelta('ttk', 2, 3)).toBe('+1t');
    expect(deltaDirection(2, 3, false)).toBe('down');
    expect(formatMetricDelta('ttk', 3, 2)).toBe('−1t');
    expect(deltaDirection(3, 2, false)).toBe('up');
  });

  it('flags implausible or inconsistent benchmark snapshots before they reach the UI', () => {
    const normal = evidence();
    expect(assessEvidenceSanity(normal)).toEqual([]);
    expect(assessImpactComparison([
      { label: 'current build', evidence: normal },
      { label: 'selected preview', evidence: evidence({ dummy: { expectedDamage: 1800, ttkTurns: 2, speed: 80, consistencyPct: 70 } }) },
    ]).ok).toBe(true);

    const blownUp = evidence({
      dummy: { expectedDamage: 69798391108343, ttkTurns: 1, speed: 736.2, consistencyPct: 45 },
      enemy: { survivabilityPct: 100, control: 1.02, reliabilityPct: 0, ttkTurns: 1, enemyHpRemainingPct: 0 },
      score: 61.8,
    });
    const issues = assessEvidenceSanity(blownUp, 'current build');
    expect(issues.some((i) => i.includes('dummy damage') && i.includes('plausibility'))).toBe(true);
    expect(issues.join(' ')).not.toContain('69798');
    const comparison = assessImpactComparison([
      { label: 'current build', evidence: blownUp },
      { label: 'selected preview', evidence: evidence({ dummy: { expectedDamage: 28629172, ttkTurns: 1, speed: 753.9, consistencyPct: 100 }, enemy: { survivabilityPct: 82.6, control: 2.24, reliabilityPct: 0, ttkTurns: 1, enemyHpRemainingPct: 0 }, score: 70.4 }) },
      { label: 'target build', evidence: evidence({ dummy: { expectedDamage: 17198602, ttkTurns: 1, speed: 769.6, consistencyPct: 100 }, enemy: { survivabilityPct: 82.5, control: 2.24, reliabilityPct: 0, ttkTurns: 1, enemyHpRemainingPct: 0 }, score: 70.5 }) },
    ]);
    expect(comparison.ok).toBe(false);
    expect(comparison.issues.some((i) => i.includes('current build'))).toBe(true);

    // Both snapshots individually plausible, but an extreme cross-snapshot outlier is still rejected.
    const ratioOutlier = assessImpactComparison([
      { label: 'current build', evidence: evidence({ dummy: { expectedDamage: 1e11, ttkTurns: 3, speed: 80, consistencyPct: 70 } }) },
      { label: 'selected preview', evidence: evidence({ dummy: { expectedDamage: 1e5, ttkTurns: 3, speed: 80, consistencyPct: 70 } }) },
    ]);
    expect(ratioOutlier.ok).toBe(false);
    expect(ratioOutlier.issues.some((i) => i.includes('implausible ratio'))).toBe(true);

    expect(assessEvidenceSanity(null, 'target build').length).toBeGreaterThan(0);
    const outOfRange = evidence({ enemy: { survivabilityPct: 150, control: 1.25, reliabilityPct: 65, ttkTurns: 4 } });
    expect(assessEvidenceSanity(outOfRange).some((i) => i.includes('survivability'))).toBe(true);
    const notFinite = evidence({ dummy: { expectedDamage: Number.NaN, ttkTurns: 3, speed: 80, consistencyPct: 70 } });
    expect(assessEvidenceSanity(notFinite).some((i) => i.includes('not finite'))).toBe(true);
  });

  it('counts diff kinds/slots and party stat deltas from real builds', () => {
    const build = createEmptyBuild(testData.meta.snapshot, 'Impact');
    build.party[0].creatureId = testData.creatures.find((c) => c.baseStats)?.id ?? null;
    const target = structuredClone(build);
    target.party[1].creatureId = testData.creatures.filter((c) => c.baseStats)[1]?.id ?? null;
    const diff = buildUpgradeDiff(build, target, testData, testIndex);
    const kinds = diffKindCounts(diff);
    expect(kinds.some((k) => k.key === 'creature' && k.changed >= 1)).toBe(true);
    const slots = diffSlotCounts(diff);
    expect(slots).toHaveLength(7);
    expect(slots.find((s) => s.key === 'slot-2')?.changed).toBeGreaterThan(0);
    const before = partyBaseStats(build, testIndex);
    const after = partyBaseStats(target, testIndex);
    expect(after.slots).toBe(before.slots + 1);
    expect(statDeltaRows(before, after).some((row) => row.delta !== 0)).toBe(true);
  });
});

describe('Upgrade page unmodeled-cost compaction', () => {
  it('strips repeated “not modeled” tails and dedupes while keeping real dimensions', () => {
    expect(compactUnmodeledCosts([
      'Trait material/Amber cost is not modeled.',
      'Spell Gem inscription/Crystal cost is not modeled.',
      'Stat Amber/material cost is not modeled.',
      'Trick material cost is not modeled.',
      'Gem property jewel cost is not modeled.',
      'Spell Gem tier/material cost (Crystal) is not modeled.',
      'Trait material/Amber cost is not modeled.',
    ])).toEqual([
      'Trait material/Amber',
      'Spell Gem inscription/Crystal',
      'Stat Amber/material',
      'Trick material',
      'Gem property jewel',
      'Spell Gem tier/material',
    ]);
    expect(compactUnmodeledCosts(undefined)).toEqual([]);
    expect(compactUnmodeledCosts(['Creature acquisition/copy cost is not modeled.'])).toEqual(['Creature acquisition/copy']);
  });
});

describe('Optimize route state for stage presets', () => {
  it('creates a plain JSON payload with stage envelope gear caps and validates it', () => {
    const state = stageOptimizeRouteState('gate', 'upgrade');
    expect(state.stageId).toBe('gate');
    expect(state.from).toBe('upgrade');
    expect(state.gearCaps).toEqual({ ...STAGE_ENVELOPES.gate });
    expect(isStageOptimizeRouteState(state)).toBe(true);
    // Plain JSON round-trip (history state).
    expect(isStageOptimizeRouteState(JSON.parse(JSON.stringify(state)))).toBe(true);
    const early = stageOptimizeRouteState('early');
    expect(early.from).toBe('upgrade');
    expect('guideId' in early).toBe(false);
    expect(early.gearCaps).toEqual({ ...STAGE_ENVELOPES.early });
    // Not confused with OptimizePage's existing gear policy route state.
    expect(isStageOptimizeRouteState({ preselectGearPolicy: 'upgrade', from: 'compare' })).toBe(false);
    expect(isStageOptimizeRouteState({ stageId: 'story', gearCaps: {}, from: 'upgrade' })).toBe(false);
    expect(isStageOptimizeRouteState({ stageId: 'early', gearCaps: {}, from: 'other' })).toBe(false);
    expect(isStageOptimizeRouteState(null)).toBe(false);
  });
});

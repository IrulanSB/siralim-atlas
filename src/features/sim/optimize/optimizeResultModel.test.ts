import { describe, expect, it } from 'vitest';
import type { OptimizerCandidateResultV2, OptimizerResultV2 } from '../../../lib/sim/optimizerTypes';
import {
  RESULT_ALTERNATIVES_PREVIEW, RESULT_SECTION_ORDER, RESULT_TOP_CHANGES_PREVIEW, RESULT_TRUST_SECTIONS,
  buildOutcomeChart, buildOutcomeTiles, previewAlternativeRows, previewChangeRows, shouldShowEmptyPlaceholder,
} from './optimizeResultModel';

function fixture(baselineOverrides: { damage?: number; ttk?: number | null; survival?: number } = {}, viewOverrides: {
  damage?: number; ttk?: number | null; survival?: number; score?: number; rank?: number; control?: number; speed?: number;
} = {}): { result: OptimizerResultV2; view: OptimizerCandidateResultV2 } {
  const result = {
    baseline: {
      label: 'Starting build',
      benchmarks: {
        dummy: {
          metrics: {
            expectedDamage: baselineOverrides.damage ?? 1000,
            ttkTurns: baselineOverrides.ttk === undefined ? 5 : baselineOverrides.ttk,
            speedScore: 100,
          },
        },
        enemy: {
          metrics: {
            survivabilityPct: baselineOverrides.survival ?? 0,
            controlQuality: 1,
          },
        },
      },
    },
    benchmarks: {
      dummy: { options: { horizon: 5 } },
    },
  } as unknown as OptimizerResultV2;
  const view = {
    rank: viewOverrides.rank ?? 1,
    score: viewOverrides.score ?? 200,
    benchmarks: {
      dummy: {
        metrics: {
          expectedDamage: viewOverrides.damage ?? 2000,
          ttkTurns: viewOverrides.ttk === undefined ? 2 : viewOverrides.ttk,
          speedScore: viewOverrides.speed ?? 200,
        },
      },
      enemy: {
        metrics: {
          survivabilityPct: viewOverrides.survival ?? 80,
          controlQuality: viewOverrides.control ?? 3,
        },
      },
    },
  } as unknown as OptimizerCandidateResultV2;
  return { result, view };
}

describe('optimizeResultModel sections', () => {
  it('locks the compact visual result section order and trust sections', () => {
    expect(RESULT_SECTION_ORDER).toEqual(['header', 'outcome', 'party', 'changes', 'alternatives', 'details']);
    expect(RESULT_TRUST_SECTIONS).toEqual([
      'why', 'next-steps', 'made-compare', 'coverage', 'score-math', 'assumptions', 'loadout', 'notes', 'turn-logs',
    ]);
    expect(RESULT_TOP_CHANGES_PREVIEW).toBe(5);
    expect(RESULT_ALTERNATIVES_PREVIEW).toBe(3);
  });

  it('previews top 5 changes and top 3 alternatives until expanded', () => {
    const changes = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    expect(previewChangeRows(changes, false)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(previewChangeRows(changes, true)).toEqual(changes);
    const alts = [1, 2, 3, 4, 5];
    expect(previewAlternativeRows(alts, false)).toEqual([1, 2, 3]);
    expect(previewAlternativeRows(alts, true)).toEqual(alts);
  });

  it('hides the empty placeholder while a job is active (including queued/paused) or results exist', () => {
    expect(shouldShowEmptyPlaceholder(false, false)).toBe(true);
    expect(shouldShowEmptyPlaceholder(true, false)).toBe(false);
    expect(shouldShowEmptyPlaceholder(false, true)).toBe(false);
    expect(shouldShowEmptyPlaceholder(true, true)).toBe(false);
  });
});

describe('buildOutcomeTiles', () => {
  it('builds before→after delta tiles for Dummy damage, Enemy survival, TTK and Score', () => {
    const { result, view } = fixture();
    const tiles = buildOutcomeTiles(result, view, 10);
    expect(tiles.map((t) => t.id)).toEqual(['dummy-damage', 'enemy-survival', 'dummy-ttk', 'score']);

    expect(tiles[0]).toMatchObject({
      label: 'Dummy damage',
      before: '1.00k',
      after: '2.00k',
      delta: '+100%',
      tone: 'better',
    });
    expect(tiles[1]).toMatchObject({
      label: 'Enemy survival',
      before: '0%',
      after: '80%',
      delta: '+80 pts',
      tone: 'better',
    });
    expect(tiles[2]).toMatchObject({
      label: 'Dummy TTK',
      before: '5 turns',
      after: '2 turns',
      delta: '3 turns faster',
      tone: 'better',
    });
    expect(tiles[3]).toMatchObject({
      label: 'Weighted score',
      before: 'Starting build',
      after: '200',
      delta: '#1 of 10',
      tone: 'better',
    });
  });

  it('reports worse/no-change states honestly and handles missing kills', () => {
    const { result, view } = fixture(
      { damage: 5000, ttk: 2, survival: 80 },
      { damage: 1000, ttk: null, survival: 50, score: 12.5, rank: 3, control: 0.5, speed: 80 },
    );
    const tiles = buildOutcomeTiles(result, view, 5);
    expect(tiles[0].tone).toBe('worse');
    expect(tiles[1]).toMatchObject({ delta: '-30 pts', tone: 'worse' });
    expect(tiles[2]).toMatchObject({ after: 'No kill in 5t', tone: 'worse', delta: 'No longer kills in horizon' });
    expect(tiles[3]).toMatchObject({ after: '12.5', delta: '#3 of 5', tone: 'same' });

    const same = fixture({}, { damage: 1000, ttk: 5, survival: 0, score: 200, rank: 1 });
    const sameTiles = buildOutcomeTiles(same.result, same.view, 1);
    expect(sameTiles[0]).toMatchObject({ delta: 'No change', tone: 'same' });
    expect(sameTiles[1]).toMatchObject({ delta: 'No change', tone: 'same' });
    expect(sameTiles[2]).toMatchObject({ delta: 'No change', tone: 'same' });

    const improvedFromNoKill = fixture({ ttk: null }, { ttk: 1 });
    const improved = buildOutcomeTiles(improvedFromNoKill.result, improvedFromNoKill.view, 1);
    expect(improved[2]).toMatchObject({ before: 'No kill in 5t', after: '1 turn', delta: 'Kills in 1 turn', tone: 'better' });
  });
});

describe('buildOutcomeChart', () => {
  it('returns normalized before/after bar rows for the dashboard chart', () => {
    const { result, view } = fixture();
    const rows = buildOutcomeChart(result, view);
    expect(rows.map((r) => r.id)).toEqual(['dummy-damage', 'enemy-survival', 'dummy-speed', 'enemy-control']);
    expect(rows[0]).toMatchObject({ beforeText: '1.00k', afterText: '2.00k', beforePct: 50, afterPct: 100 });
    expect(rows[1]).toMatchObject({ beforePct: 0, afterPct: 80 });
    expect(rows[2]).toMatchObject({ beforePct: 50, afterPct: 100 });
    expect(rows[3]).toMatchObject({ beforePct: 33.33333333333333, afterPct: 100 });
  });

  it('adds a real worst-case enemy HP row only when the snapshot carries worst-case metrics', () => {
    const { result, view } = fixture();
    (result.baseline.benchmarks.enemy.metrics as { worstSurvivabilityPct?: number }).worstSurvivabilityPct = 40;
    (view.benchmarks.enemy.metrics as { worstSurvivabilityPct?: number }).worstSurvivabilityPct = 90;
    const rows = buildOutcomeChart(result, view);
    expect(rows.map((r) => r.id)).toEqual(['dummy-damage', 'enemy-survival', 'enemy-worst-survival', 'dummy-speed', 'enemy-control']);
    expect(rows[2]).toMatchObject({ label: 'Worst-case HP', beforeText: '40%', afterText: '90%', beforePct: 40, afterPct: 90 });
    // Older snapshots without worst-case metrics keep the original four rows.
    expect(buildOutcomeChart(fixture().result, fixture().view).map((r) => r.id)).not.toContain('enemy-worst-survival');
  });

  it('clamps survival bars to 0..100 and handles zero baselines', () => {
    const { result, view } = fixture({ damage: 0, survival: 120 }, { damage: 0, survival: -10, control: 0, speed: 0 });
    const rows = buildOutcomeChart(result, view);
    expect(rows[0].beforePct).toBe(0);
    expect(rows[1].afterPct).toBe(0);
    expect(rows[1].beforePct).toBe(100);
    expect(rows[2]).toMatchObject({ beforePct: 100, afterPct: 0 });
    expect(rows[3]).toMatchObject({ beforePct: 100, afterPct: 0 });
  });
});

import { describe, expect, it } from 'vitest';
import {
  ATLAS_PLAN_TARGETS_KEY, clearAtlasPlanTarget, isStageOptimizeRouteState, readAtlasPlanTarget,
  sanitizeAtlasPlanTarget, stageOptimizeRouteState, writeAtlasPlanTarget,
} from './upgradeLinks';
import { STAGE_ENVELOPES } from '../../lib/atlasGuides';
import { createMemoryStorage } from '../../lib/optimizeStore';

describe('Atlas plan target localStorage helpers (atlas.guides.plan.v1)', () => {
  it('writes, reads and clears per-build guide/stage selections', () => {
    const storage = createMemoryStorage();
    expect(ATLAS_PLAN_TARGETS_KEY).toBe('atlas.guides.plan.v1');
    expect(readAtlasPlanTarget('build_a', storage)).toBeNull();
    const selection = { guideId: 'atlas:fixture-guide', guideRevision: 2, targetStageId: 'mid' as const };
    expect(writeAtlasPlanTarget('build_a', selection, storage)).toBe(true);
    expect(readAtlasPlanTarget('build_a', storage)).toEqual(selection);
    expect(writeAtlasPlanTarget('build_b', { ...selection, targetStageId: 'endgame' }, storage)).toBe(true);
    expect(readAtlasPlanTarget('build_a', storage)?.targetStageId).toBe('mid');
    expect(readAtlasPlanTarget('build_b', storage)?.targetStageId).toBe('endgame');
    const raw = JSON.parse(storage.getItem(ATLAS_PLAN_TARGETS_KEY) ?? '{}') as Record<string, unknown>;
    expect(Object.keys(raw).sort()).toEqual(['build_a', 'build_b']);
    clearAtlasPlanTarget('build_a', storage);
    expect(readAtlasPlanTarget('build_a', storage)).toBeNull();
    expect(readAtlasPlanTarget('build_b', storage)?.targetStageId).toBe('endgame');
    clearAtlasPlanTarget('missing', storage);
  });

  it('sanitizes malformed records and tolerates corrupt storage', () => {
    expect(sanitizeAtlasPlanTarget({ guideId: 'atlas:x', guideRevision: 1, targetStageId: 'early' })).toEqual({
      guideId: 'atlas:x', guideRevision: 1, targetStageId: 'early',
    });
    expect(sanitizeAtlasPlanTarget({ guideId: '', guideRevision: 1, targetStageId: 'early' })).toBeNull();
    expect(sanitizeAtlasPlanTarget({ guideId: 'atlas:x', guideRevision: 0, targetStageId: 'early' })).toBeNull();
    expect(sanitizeAtlasPlanTarget({ guideId: 'atlas:x', guideRevision: 1, targetStageId: 'story' })).toBeNull();
    expect(sanitizeAtlasPlanTarget(null)).toBeNull();
    expect(sanitizeAtlasPlanTarget('nope')).toBeNull();

    const storage = createMemoryStorage();
    storage.setItem(ATLAS_PLAN_TARGETS_KEY, '{not json');
    expect(readAtlasPlanTarget('build_a', storage)).toBeNull();
    expect(writeAtlasPlanTarget('build_a', { guideId: 'atlas:x', guideRevision: 1, targetStageId: 'early' }, storage)).toBe(true);
    expect(readAtlasPlanTarget('build_a', storage)?.guideId).toBe('atlas:x');

    storage.setItem(ATLAS_PLAN_TARGETS_KEY, JSON.stringify({
      good: { guideId: 'atlas:x', guideRevision: 3, targetStageId: 'gate' },
      badStage: { guideId: 'atlas:x', guideRevision: 3, targetStageId: 'nowhere' },
      badRev: { guideId: 'atlas:x', guideRevision: -1, targetStageId: 'early' },
      notObject: 'x',
    }));
    expect(readAtlasPlanTarget('good', storage)).toEqual({ guideId: 'atlas:x', guideRevision: 3, targetStageId: 'gate' });
    expect(readAtlasPlanTarget('badStage', storage)).toBeNull();
    expect(readAtlasPlanTarget('badRev', storage)).toBeNull();
    expect(readAtlasPlanTarget('notObject', storage)).toBeNull();
    // Invalid selection is not written and does not wipe existing entries.
    expect(writeAtlasPlanTarget('new', { guideId: 'atlas:x', guideRevision: 1, targetStageId: 'nope' as never }, storage)).toBe(false);
    expect(readAtlasPlanTarget('good', storage)?.targetStageId).toBe('gate');
    expect(writeAtlasPlanTarget('', { guideId: 'atlas:x', guideRevision: 1, targetStageId: 'early' }, storage)).toBe(false);
    expect(writeAtlasPlanTarget('x', { guideId: 'atlas:x', guideRevision: 1, targetStageId: 'early' }, null)).toBe(false);
    expect(readAtlasPlanTarget('x', null)).toBeNull();
  });
});

describe('Optimize route state for stage presets', () => {
  it('creates a plain JSON payload with stage envelope gear caps and validates it', () => {
    const state = stageOptimizeRouteState('gate', 'guide', 'atlas:fixture-guide');
    expect(state.stageId).toBe('gate');
    expect(state.from).toBe('guide');
    expect(state.guideId).toBe('atlas:fixture-guide');
    expect(state.gearCaps).toEqual({ ...STAGE_ENVELOPES.gate });
    expect(isStageOptimizeRouteState(state)).toBe(true);
    // Plain JSON round-trip (history state).
    expect(isStageOptimizeRouteState(JSON.parse(JSON.stringify(state)))).toBe(true);
    const noGuide = stageOptimizeRouteState('early', 'upgrade');
    expect('guideId' in noGuide).toBe(false);
    expect(noGuide.gearCaps).toEqual({ ...STAGE_ENVELOPES.early });
    // Not confused with OptimizePage's existing gear policy route state.
    expect(isStageOptimizeRouteState({ preselectGearPolicy: 'upgrade', from: 'compare' })).toBe(false);
    expect(isStageOptimizeRouteState({ stageId: 'story', gearCaps: {}, from: 'guide' })).toBe(false);
    expect(isStageOptimizeRouteState({ stageId: 'early', gearCaps: {}, from: 'other' })).toBe(false);
    expect(isStageOptimizeRouteState(null)).toBe(false);
  });
});

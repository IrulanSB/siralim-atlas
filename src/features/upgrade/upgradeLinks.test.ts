import { describe, expect, it } from 'vitest';
import { isStageOptimizeRouteState, stageOptimizeRouteState } from './upgradeLinks';
import { STAGE_ENVELOPES } from '../../lib/stagePresets';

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

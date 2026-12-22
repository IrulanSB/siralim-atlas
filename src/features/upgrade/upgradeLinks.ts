/**
 * Upgrade-page links, route state and validation helpers.
 *
 * The Optimize page can consume `StageOptimizeRouteState` (from the Upgrade flow) to preselect a
 * stage planning-envelope preset. The payload is intentionally plain JSON so it survives React
 * Router history state and is easy to validate on the receiving side.
 */
import type { StagePresetId } from '../../lib/types';
import type { OptimizerGearCaps } from '../../lib/sim/optimizerTypes';
import { STAGE_ENVELOPES, isStagePresetId } from '../../lib/stagePresets';

// ---------------------------------------------------------------------------
// Optimize page route state (payload for the deferred OptimizePage wiring)
// ---------------------------------------------------------------------------
export interface StageOptimizeRouteState {
  stageId: StagePresetId;
  /** Planning-envelope caps (advisory planning envelope, not a game restriction). */
  gearCaps: OptimizerGearCaps;
  /** Kept as a union for OptimizePage copy compatibility; only 'upgrade' is produced now. */
  from: 'guide' | 'upgrade';
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** Build the route state for `/build/:id/optimize` from an Upgrade flow. */
export function stageOptimizeRouteState(
  stageId: StagePresetId,
  from: 'guide' | 'upgrade' = 'upgrade',
): StageOptimizeRouteState {
  return {
    stageId,
    gearCaps: { ...STAGE_ENVELOPES[stageId] },
    from,
  };
}

/** Runtime guard for OptimizePage to consume the route state. */
export function isStageOptimizeRouteState(value: unknown): value is StageOptimizeRouteState {
  if (!isObject(value)) return false;
  if (!isStagePresetId(value.stageId)) return false;
  if (value.from !== 'guide' && value.from !== 'upgrade') return false;
  const caps = value.gearCaps;
  if (!isObject(caps)) return false;
  return typeof caps.maxArtifactTier === 'number'
    || typeof caps.maxGemTier === 'number'
    || typeof caps.allowNether === 'boolean'
    || typeof caps.maxRelicRank === 'number';
}

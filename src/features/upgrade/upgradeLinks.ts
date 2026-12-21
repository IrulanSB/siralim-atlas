/**
 * Upgrade-page links, route state and per-build target persistence.
 *
 * The Optimize page can consume `StageOptimizeRouteState` (from the Guide and Upgrade pages)
 * to preselect an Atlas stage planning envelope. The payload is intentionally plain JSON so it
 * survives React Router history state and is easy to validate on the receiving side.
 */
import type { AtlasGuideStageId } from '../../lib/types';
import type { OptimizerGearCaps } from '../../lib/sim/optimizerTypes';
import type { StorageLike } from '../../lib/playbookStore';
import { STAGE_ENVELOPES, isAtlasGuideStageId } from '../../lib/atlasGuides';

/** localStorage key holding per-build selected Atlas guide upgrade targets. */
export const ATLAS_PLAN_TARGETS_KEY = 'atlas.guides.plan.v1';

export interface AtlasPlanTargetSelection {
  guideId: string;
  guideRevision: number;
  targetStageId: AtlasGuideStageId;
}

function defaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    // Storage can be unavailable in restricted contexts.
  }
  return null;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** Validate one persisted target selection; malformed values return null. */
export function sanitizeAtlasPlanTarget(raw: unknown): AtlasPlanTargetSelection | null {
  if (!isObject(raw)) return null;
  const guideId = typeof raw.guideId === 'string' ? raw.guideId.trim() : '';
  if (!guideId) return null;
  const guideRevision = typeof raw.guideRevision === 'number' && Number.isFinite(raw.guideRevision)
    ? Math.round(raw.guideRevision)
    : NaN;
  if (!Number.isFinite(guideRevision) || guideRevision < 1) return null;
  if (!isAtlasGuideStageId(raw.targetStageId)) return null;
  return { guideId, guideRevision, targetStageId: raw.targetStageId };
}

function readPlanStore(storage: StorageLike): Record<string, AtlasPlanTargetSelection> {
  let raw: unknown;
  try {
    const text = storage.getItem(ATLAS_PLAN_TARGETS_KEY);
    if (!text) return {};
    raw = JSON.parse(text) as unknown;
  } catch {
    return {};
  }
  if (!isObject(raw)) return {};
  const out: Record<string, AtlasPlanTargetSelection> = {};
  for (const [buildId, value] of Object.entries(raw)) {
    if (!buildId) continue;
    const clean = sanitizeAtlasPlanTarget(value);
    if (clean) out[buildId] = clean;
  }
  return out;
}

function writePlanStore(storage: StorageLike, store: Record<string, AtlasPlanTargetSelection>): boolean {
  try {
    storage.setItem(ATLAS_PLAN_TARGETS_KEY, JSON.stringify(store));
    return true;
  } catch {
    return false;
  }
}

/** Read the persisted Atlas guide upgrade target for one saved build, if any. */
export function readAtlasPlanTarget(
  buildId: string,
  storage: StorageLike | null = defaultStorage(),
): AtlasPlanTargetSelection | null {
  if (!storage || !buildId) return null;
  return readPlanStore(storage)[buildId] ?? null;
}

/** Persist the selected Atlas guide/stage target for one saved build. */
export function writeAtlasPlanTarget(
  buildId: string,
  selection: AtlasPlanTargetSelection,
  storage: StorageLike | null = defaultStorage(),
): boolean {
  if (!storage || !buildId) return false;
  const clean = sanitizeAtlasPlanTarget(selection);
  if (!clean) return false;
  const store = readPlanStore(storage);
  store[buildId] = clean;
  return writePlanStore(storage, store);
}

export function clearAtlasPlanTarget(
  buildId: string,
  storage: StorageLike | null = defaultStorage(),
): void {
  if (!storage || !buildId) return;
  const store = readPlanStore(storage);
  if (!(buildId in store)) return;
  delete store[buildId];
  writePlanStore(storage, store);
}

// ---------------------------------------------------------------------------
// Optimize page route state (payload for the deferred OptimizePage wiring)
// ---------------------------------------------------------------------------
export interface StageOptimizeRouteState {
  stageId: AtlasGuideStageId;
  /** Planning-envelope caps (advisory planning envelope, not a game restriction). */
  gearCaps: OptimizerGearCaps;
  from: 'guide' | 'upgrade';
  guideId?: string;
}

/** Build the route state for `/build/:id/optimize` from a guide/upgrade flow. */
export function stageOptimizeRouteState(
  stageId: AtlasGuideStageId,
  from: 'guide' | 'upgrade',
  guideId?: string | null,
): StageOptimizeRouteState {
  const state: StageOptimizeRouteState = {
    stageId,
    gearCaps: { ...STAGE_ENVELOPES[stageId] },
    from,
  };
  if (guideId) state.guideId = guideId;
  return state;
}

/** Runtime guard for OptimizePage to consume the route state later. */
export function isStageOptimizeRouteState(value: unknown): value is StageOptimizeRouteState {
  if (!isObject(value)) return false;
  if (!isAtlasGuideStageId(value.stageId)) return false;
  if (value.from !== 'guide' && value.from !== 'upgrade') return false;
  const caps = value.gearCaps;
  if (!isObject(caps)) return false;
  return typeof caps.maxArtifactTier === 'number'
    || typeof caps.maxGemTier === 'number'
    || typeof caps.allowNether === 'boolean'
    || typeof caps.maxRelicRank === 'number';
}

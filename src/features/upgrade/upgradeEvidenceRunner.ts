/**
 * Cooperative async runner for Upgrade Simulated evidence and bounded next-best scoring.
 *
 * Shared by the upgrade Web Worker and the main-thread fallback (plus tests): every step yields
 * between full evidence runs so cancellation messages and UI input stay responsive, and every
 * snapshot goes through the bounded semantic-loadout cache in communityEvidence.
 */
import type { AppData, Build, DataIndexes, SharedBuildEvidence } from '../../lib/types';
import type { UpgradePlan } from '../../lib/progression';
import { computeUpgradeEvidence } from './upgradeImpactModel';
import {
  assembleNextBestResult,
  currentEvidenceScore,
  evaluateNextBestGainForAction,
  selectNextBestCandidatePlan,
  type NextBestPlanSelection,
  type NextBestUpgradesResult,
} from './upgradeNextBest';

export interface UpgradeImpactRequest {
  kind: 'impact';
  build: Build;
  /** Preview build to evaluate (same build reference/loadout reuses current evidence). */
  previewBuild: Build;
  targetBuild: Build;
}

export interface UpgradePreviewRequest {
  kind: 'preview';
  /** Current build reference only used to short-circuit an identical preview build. */
  build: Build;
  previewBuild: Build;
}

export interface UpgradeNextBestRequest {
  kind: 'nextBest';
  build: Build;
  targetBuild: Build;
  plan: UpgradePlan;
  limit: number;
  maxCandidates?: number;
}

export type UpgradeEvidenceRequest = UpgradeImpactRequest | UpgradePreviewRequest | UpgradeNextBestRequest;

export interface UpgradeImpactResponse {
  kind: 'impact';
  currentEvidence: SharedBuildEvidence | null;
  previewEvidence: SharedBuildEvidence | null;
  targetEvidence: SharedBuildEvidence | null;
}

export interface UpgradePreviewResponse {
  kind: 'preview';
  previewEvidence: SharedBuildEvidence | null;
}

export interface UpgradeNextBestResponse {
  kind: 'nextBest';
  nextBest: NextBestUpgradesResult | null;
}

export type UpgradeEvidenceResponse = UpgradeImpactResponse | UpgradePreviewResponse | UpgradeNextBestResponse;

export interface UpgradeEvidenceProgress {
  phase: 'impact' | 'preview' | 'nextBest';
  done: number;
  total: number;
  /** Streaming gain for the just-evaluated next-best candidate. */
  gain?: { actionId: string; gain: number | null };
  /** Candidate-set metadata emitted at nextBest start so the UI can label scope honestly. */
  selection?: NextBestPlanSelection;
}

export interface RunUpgradeEvidenceOptions {
  isCancelled?: () => boolean;
  /** Cooperative yield between chunks (defaults to a macrotask timeout). */
  yieldNow?: () => Promise<void>;
  onProgress?: (progress: UpgradeEvidenceProgress) => void;
  /** Set false to bypass the evidence cache (tests only). */
  cache?: boolean;
}

function defaultYieldNow(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

async function runImpact(
  request: UpgradeImpactRequest,
  data: AppData,
  index: DataIndexes,
  opts: RunUpgradeEvidenceOptions,
  cancelled: () => boolean,
): Promise<UpgradeEvidenceResponse | null> {
  const yieldNow = opts.yieldNow ?? defaultYieldNow;
  const evOptions = opts.cache === false ? { cache: false } : {};
  const total = 3;
  if (cancelled()) return null;
  opts.onProgress?.({ phase: 'impact', done: 0, total });
  const currentEvidence = computeUpgradeEvidence(data, request.build, index, evOptions);
  if (cancelled()) return null;
  opts.onProgress?.({ phase: 'impact', done: 1, total });
  await yieldNow();
  if (cancelled()) return null;
  const previewEvidence = request.previewBuild !== request.build
    ? computeUpgradeEvidence(data, request.previewBuild, index, evOptions)
    : currentEvidence;
  if (cancelled()) return null;
  opts.onProgress?.({ phase: 'impact', done: 2, total });
  await yieldNow();
  if (cancelled()) return null;
  let targetEvidence: SharedBuildEvidence | null;
  if (!request.targetBuild) targetEvidence = null;
  else if (request.targetBuild === request.build) targetEvidence = currentEvidence;
  else if (request.targetBuild === request.previewBuild) targetEvidence = previewEvidence;
  else targetEvidence = computeUpgradeEvidence(data, request.targetBuild, index, evOptions);
  if (cancelled()) return null;
  opts.onProgress?.({ phase: 'impact', done: total, total });
  return { kind: 'impact', currentEvidence, previewEvidence, targetEvidence };
}

function runPreview(
  request: UpgradePreviewRequest,
  data: AppData,
  index: DataIndexes,
  opts: RunUpgradeEvidenceOptions,
  cancelled: () => boolean,
): UpgradeEvidenceResponse | null {
  const evOptions = opts.cache === false ? { cache: false } : {};
  if (cancelled()) return null;
  opts.onProgress?.({ phase: 'preview', done: 0, total: 1 });
  const previewEvidence = request.previewBuild === request.build
    ? computeUpgradeEvidence(data, request.build, index, evOptions)
    : computeUpgradeEvidence(data, request.previewBuild, index, evOptions);
  if (cancelled()) return null;
  opts.onProgress?.({ phase: 'preview', done: 1, total: 1 });
  return { kind: 'preview', previewEvidence };
}

async function runNextBest(
  request: UpgradeNextBestRequest,
  data: AppData,
  index: DataIndexes,
  opts: RunUpgradeEvidenceOptions,
  cancelled: () => boolean,
): Promise<UpgradeEvidenceResponse | null> {
  const yieldNow = opts.yieldNow ?? defaultYieldNow;
  const evOptions = opts.cache === false ? { cache: false } : {};
  const limit = Number.isFinite(request.limit) ? Math.max(0, Math.floor(request.limit)) : 3;
  if (cancelled()) return null;
  const selection = selectNextBestCandidatePlan(request.plan, { maxCandidates: request.maxCandidates });
  opts.onProgress?.({ phase: 'nextBest', done: 0, total: selection.candidateIds.length, selection });
  const currentEvidence = computeUpgradeEvidence(data, request.build, index, evOptions);
  if (cancelled()) return null;
  const gains = new Map<string, number | null>();
  if (currentEvidenceScore(currentEvidence) == null) {
    for (const id of selection.candidateIds) gains.set(id, null);
    const nextBest = assembleNextBestResult(request.plan, selection, currentEvidence, gains, limit);
    return { kind: 'nextBest', nextBest };
  }
  if (selection.candidateIds.length === 0) {
    const nextBest = assembleNextBestResult(request.plan, selection, currentEvidence, gains, limit);
    return { kind: 'nextBest', nextBest };
  }
  await yieldNow();
  if (cancelled()) return null;
  for (let i = 0; i < selection.candidateIds.length; i += 1) {
    if (cancelled()) return null;
    const actionId = selection.candidateIds[i];
    let gain: number | null = null;
    try {
      gain = evaluateNextBestGainForAction(
        request.build,
        request.targetBuild,
        request.plan,
        actionId,
        data,
        index,
        currentEvidence,
        opts.cache === false ? { cache: false } : {},
      );
    } catch {
      gain = null;
    }
    if (cancelled()) return null;
    gains.set(actionId, gain);
    opts.onProgress?.({
      phase: 'nextBest',
      done: i + 1,
      total: selection.candidateIds.length,
      gain: { actionId, gain },
    });
    if (i < selection.candidateIds.length - 1) {
      await yieldNow();
      if (cancelled()) return null;
    }
  }
  const nextBest = assembleNextBestResult(request.plan, selection, currentEvidence, gains, limit);
  return { kind: 'nextBest', nextBest };
}

/** Run one Upgrade evidence request, yielding cooperatively; resolves null when cancelled. */
export async function runUpgradeEvidenceRequest(
  request: UpgradeEvidenceRequest,
  data: AppData,
  index: DataIndexes,
  options: RunUpgradeEvidenceOptions = {},
): Promise<UpgradeEvidenceResponse | null> {
  const cancelled = () => options.isCancelled?.() === true;
  if (cancelled()) return null;
  if (request.kind === 'impact') return runImpact(request, data, index, options, cancelled);
  if (request.kind === 'preview') return runPreview(request, data, index, options, cancelled);
  if (request.kind === 'nextBest') return runNextBest(request, data, index, options, cancelled);
  return null;
}

/** Fallback response when computation fails/unavailable so callers never hang. */
export function emptyUpgradeEvidenceResponse(request: UpgradeEvidenceRequest): UpgradeEvidenceResponse {
  if (request.kind === 'impact') {
    return { kind: 'impact', currentEvidence: null, previewEvidence: null, targetEvidence: null };
  }
  if (request.kind === 'preview') return { kind: 'preview', previewEvidence: null };
  return { kind: 'nextBest', nextBest: null };
}

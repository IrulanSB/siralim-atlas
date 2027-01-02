/**
 * Async upgrade evidence hook: current/preview/target snapshots and bounded next-best scoring
 * run off-render through the worker-backed client (cooperative main-thread fallback), with
 * cancellation on build/target/selection changes and unmount. Renders expose lean computing
 * states instead of blocking the paint with synchronous simulator runs.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { AppData, Build, DataIndexes, SharedBuildEvidence } from '../../lib/types';
import type { UpgradePlan } from '../../lib/progression';
import { buildSemanticFingerprint } from '../../lib/buildFingerprint';
import { requestUpgradeEvidence, type UpgradeEvidenceRequestHandle } from './upgradeEvidenceClient';
import type { NextBestPlanSelection, NextBestUpgradesResult } from './upgradeNextBest';

export interface UseUpgradePlanEvidenceOptions {
  enabled: boolean;
  build: Build;
  previewBuild: Build | null;
  targetBuild: Build | null;
  plan: UpgradePlan | null;
  data: AppData;
  index: DataIndexes;
  limit?: number;
  maxCandidates?: number;
  previewDebounceMs?: number;
}

export interface UpgradePlanEvidenceState {
  currentEvidence: SharedBuildEvidence | null;
  previewEvidence: SharedBuildEvidence | null;
  targetEvidence: SharedBuildEvidence | null;
  /** True while current/target or preview evidence is still being computed. */
  impactComputing: boolean;
  nextBest: NextBestUpgradesResult | null;
  nextBestComputing: boolean;
  nextBestUnavailable: boolean;
  nextBestProgress: { done: number; total: number } | null;
  nextBestSelection: NextBestPlanSelection | null;
  /** Candidate gains (partial while computing, final candidate-only map when done). */
  actionGains: ReadonlyMap<string, number | null>;
}

interface BaseState {
  key: string;
  currentEvidence: SharedBuildEvidence | null;
  targetEvidence: SharedBuildEvidence | null;
  done: boolean;
}

interface PreviewState {
  key: string;
  evidence: SharedBuildEvidence | null;
}

interface NextBestState {
  key: string;
  result: NextBestUpgradesResult | null;
  done: boolean;
  error: boolean;
  progress: { done: number; total: number } | null;
  selection: NextBestPlanSelection | null;
  gains: Map<string, number | null>;
}

const EMPTY_GAINS: ReadonlyMap<string, number | null> = new Map();
const PREVIEW_CACHE_MAX = 12;

function rememberPreview(cache: Map<string, SharedBuildEvidence | null>, key: string, evidence: SharedBuildEvidence | null): void {
  if (cache.has(key)) cache.delete(key);
  cache.set(key, evidence);
  while (cache.size > PREVIEW_CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest == null) break;
    cache.delete(oldest);
  }
}

export function useUpgradePlanEvidence(options: UseUpgradePlanEvidenceOptions): UpgradePlanEvidenceState {
  const { enabled, build, previewBuild, targetBuild, plan, data, index, previewDebounceMs = 180 } = options;
  const limit = options.limit ?? 3;
  const maxCandidates = options.maxCandidates;

  const latestRef = useRef({ build, previewBuild, targetBuild, plan, data, index });
  latestRef.current = { build, previewBuild, targetBuild, plan, data, index };

  const buildKey = useMemo(() => buildSemanticFingerprint(build, data), [build, data]);
  const targetKeyFp = useMemo(
    () => (targetBuild ? buildSemanticFingerprint(targetBuild, data) : ''),
    [targetBuild, data],
  );
  const planKey = useMemo(
    () => (plan ? `${plan.fromFingerprint}|${plan.targetFingerprint}|${plan.actions.length}` : ''),
    [plan],
  );
  const previewKey = useMemo(
    () => (previewBuild ? buildSemanticFingerprint(previewBuild, data) : ''),
    [previewBuild, data],
  );
  const baseKey = enabled && targetBuild ? `${buildKey}|${targetKeyFp}` : '';
  const previewCacheKey = enabled && previewBuild && baseKey ? `${baseKey}|${previewKey}` : '';
  const previewIsBase = enabled && !!previewBuild && previewKey === buildKey;
  const nextBestKey = enabled && plan && targetBuild ? `${buildKey}|${targetKeyFp}|${planKey}` : '';

  const [baseState, setBaseState] = useState<BaseState | null>(null);
  const [previewState, setPreviewState] = useState<PreviewState | null>(null);
  const [nextBestState, setNextBestState] = useState<NextBestState | null>(null);
  const previewCacheRef = useRef<Map<string, SharedBuildEvidence | null>>(new Map());

  // Base snapshots (current + target) once per build/target.
  useEffect(() => {
    if (!enabled || !baseKey) return;
    const latest = latestRef.current;
    if (!latest.targetBuild) return;
    let active = true;
    const handle = requestUpgradeEvidence(
      { kind: 'impact', build: latest.build, previewBuild: latest.build, targetBuild: latest.targetBuild },
      { data: latest.data, index: latest.index },
    );
    handle.promise.then((res) => {
      if (!active || !res || res.kind !== 'impact') return;
      setBaseState({
        key: baseKey,
        currentEvidence: res.currentEvidence,
        targetEvidence: res.targetEvidence,
        done: true,
      });
    });
    return () => {
      active = false;
      handle.cancel();
    };
  }, [enabled, baseKey, data, index]);

  // Preview snapshot: debounced on selection ticks, cancelled on the next tick/unmount.
  useEffect(() => {
    if (!enabled || !previewCacheKey || previewIsBase) return;
    const cached = previewCacheRef.current.get(previewCacheKey);
    if (previewCacheRef.current.has(previewCacheKey)) {
      setPreviewState({ key: previewCacheKey, evidence: cached ?? null });
      return;
    }
    const latest = latestRef.current;
    if (!latest.previewBuild) return;
    let active = true;
    let handle: UpgradeEvidenceRequestHandle | null = null;
    const start = () => {
      if (!active) return;
      handle = requestUpgradeEvidence(
        { kind: 'preview', build: latest.build, previewBuild: latest.previewBuild ?? latest.build },
        { data: latest.data, index: latest.index },
      );
      handle.promise.then((res) => {
        if (!active || !res || res.kind !== 'preview') return;
        rememberPreview(previewCacheRef.current, previewCacheKey, res.previewEvidence);
        setPreviewState({ key: previewCacheKey, evidence: res.previewEvidence });
      });
    };
    let timer: ReturnType<typeof setTimeout> | null = null;
    if (previewDebounceMs > 0) timer = setTimeout(start, previewDebounceMs);
    else start();
    return () => {
      active = false;
      if (timer != null) clearTimeout(timer);
      handle?.cancel();
    };
  }, [enabled, previewCacheKey, previewIsBase, previewDebounceMs, data, index]);

  // Bounded next-best scoring: independent from selection ticks; streams partial gains.
  useEffect(() => {
    if (!nextBestKey) return;
    const latest = latestRef.current;
    if (!latest.plan || !latest.targetBuild) return;
    let active = true;
    const handle = requestUpgradeEvidence(
      {
        kind: 'nextBest',
        build: latest.build,
        targetBuild: latest.targetBuild,
        plan: latest.plan,
        limit,
        maxCandidates,
      },
      {
        data: latest.data,
        index: latest.index,
        onProgress: (progress) => {
          if (!active || progress.phase !== 'nextBest') return;
          setNextBestState((prev) => {
            const base: NextBestState = prev && prev.key === nextBestKey
              ? prev
              : { key: nextBestKey, result: null, done: false, error: false, progress: null, selection: null, gains: new Map() };
            const gains = new Map(base.gains);
            if (progress.gain) gains.set(progress.gain.actionId, progress.gain.gain);
            return {
              ...base,
              progress: { done: progress.done, total: progress.total },
              selection: progress.selection ?? base.selection,
              gains,
            };
          });
        },
      },
    );
    handle.promise.then((res) => {
      if (!active) return;
      if (res && res.kind === 'nextBest' && res.nextBest) {
        setNextBestState({
          key: nextBestKey,
          result: res.nextBest,
          done: true,
          error: false,
          progress: null,
          selection: res.nextBest.selection,
          gains: new Map(res.nextBest.gains),
        });
      } else {
        setNextBestState((prev) => ({
          key: nextBestKey,
          result: prev && prev.key === nextBestKey ? prev.result : null,
          done: true,
          error: true,
          progress: null,
          selection: prev && prev.key === nextBestKey ? prev.selection : null,
          gains: prev && prev.key === nextBestKey ? prev.gains : new Map(),
        }));
      }
    });
    return () => {
      active = false;
      handle.cancel();
    };
  }, [nextBestKey, data, index, limit, maxCandidates]);

  const baseMatches = !!baseKey && baseState?.key === baseKey && baseState.done;
  const currentEvidence = enabled && baseMatches ? baseState!.currentEvidence : null;
  const targetEvidence = enabled && baseMatches ? baseState!.targetEvidence : null;
  const baseComputing = enabled && !!targetBuild && !baseMatches;

  let previewEvidence: SharedBuildEvidence | null = null;
  let previewComputing = false;
  if (enabled && previewBuild) {
    if (previewIsBase) {
      previewEvidence = currentEvidence;
      previewComputing = baseComputing;
    } else if (previewState?.key === previewCacheKey) {
      previewEvidence = previewState.evidence;
    } else if (previewCacheRef.current.has(previewCacheKey)) {
      previewEvidence = previewCacheRef.current.get(previewCacheKey) ?? null;
    } else {
      previewComputing = true;
    }
  }
  const impactComputing = baseComputing || previewComputing;

  const nextBestMatches = !!nextBestKey && nextBestState?.key === nextBestKey;
  const nextBestDone = nextBestMatches && nextBestState.done;
  const nextBestComputing = enabled && !!plan && !!targetBuild && !nextBestDone;
  const nextBest = nextBestDone ? nextBestState.result : null;
  const nextBestUnavailable = nextBestDone && nextBestState.error;
  const nextBestProgress = nextBestMatches && !nextBestState.done ? nextBestState.progress : null;
  const nextBestSelection = nextBestMatches ? (nextBestState.selection ?? nextBestState.result?.selection ?? null) : null;
  const actionGains = nextBestMatches ? nextBestState.gains : EMPTY_GAINS;

  return {
    currentEvidence,
    previewEvidence,
    targetEvidence,
    impactComputing,
    nextBest,
    nextBestComputing,
    nextBestUnavailable,
    nextBestProgress,
    nextBestSelection,
    actionGains,
  };
}

/**
 * Per-action simulated score gains for the Upgrade wizard.
 *
 * Every gain is computed honestly from the same deterministic default-benchmark Simulated evidence
 * used by the Projected impact panel: apply that one action (with its transitive prerequisites) to
 * the current build, evaluate it with `computeUpgradeEvidence`, and diff the benchmark score.
 * Unavailable or implausible snapshots stay null instead of being invented.
 *
 * Full plans can hold hundreds of actions, so next-best never simulates every action
 * synchronously: actions are prefiltered to simulation-affecting, non-destructive, non-downgrade
 * actions with safe prerequisite closures, then a deterministic, category-balanced candidate set
 * is capped at NEXT_BEST_MAX_CANDIDATES. Only that bounded set is scored/ranked and the result
 * reports the selection metadata so the UI can label the scope honestly.
 */
import type { AppData, Build, DataIndexes, SharedBuildEvidence } from '../../lib/types';
import {
  applyUpgradeActions, expandPrerequisites, type ApplyUpgradeResult, type UpgradeAction, type UpgradePlan,
} from '../../lib/progression';
import {
  assessEvidenceSanity,
  assessImpactComparison,
  computeUpgradeEvidence,
  evidenceMetricValue,
  formatMetricDelta,
} from './upgradeImpactModel';
import { upgradeCostChips, type UpgradeCostChip } from './upgradeModel';

export const NEXT_BEST_MAX_CANDIDATES = 24;

/** Categories that never change simulated combat inputs (ordering/meta-only). */
const NON_SIM_AFFECTING_CATEGORIES: ReadonlySet<string> = new Set(['perk-order']);
/** Semantic root fields ignored by the simulator (notes/order/checklist/macros). */
const NON_SIM_AFFECTING_ROOTS: ReadonlySet<string> = new Set([
  'perkOrder', 'notes', 'itemNotes', 'acquisitionDone', 'macros',
]);

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/** Signed simulated benchmark-score delta, or null when either snapshot is missing/implausible. */
export function scoreDeltaBetween(
  before: SharedBuildEvidence | null | undefined,
  after: SharedBuildEvidence | null | undefined,
): number | null {
  if (!before || !after) return null;
  const sanity = assessImpactComparison([
    { label: 'current build', evidence: before },
    { label: 'selected preview', evidence: after },
  ]);
  if (!sanity.ok) return null;
  const beforeScore = evidenceMetricValue(before, 'score');
  const afterScore = evidenceMetricValue(after, 'score');
  if (beforeScore == null || afterScore == null) return null;
  return round1(afterScore - beforeScore);
}

/** Signed score delta text (e.g. "+1.4", "−0.8", "±0"), or an em dash when unavailable. */
export function formatScoreGain(gain: number | null | undefined): string {
  if (gain == null || !Number.isFinite(gain)) return '—';
  return formatMetricDelta('score', 0, gain);
}

/** Current-build evidence score, or null when the snapshot is missing/implausible. */
export function currentEvidenceScore(evidence: SharedBuildEvidence | null | undefined): number | null {
  if (!evidence) return null;
  if (assessEvidenceSanity(evidence, 'current build').length > 0) return null;
  return evidenceMetricValue(evidence, 'score');
}

/** True when applying the action changes simulated combat inputs (not notes/order/meta). */
export function isSimulationAffectingAction(action: UpgradeAction): boolean {
  if (NON_SIM_AFFECTING_CATEGORIES.has(action.category)) return false;
  const pathRoot = (action.path ?? '').split('.')[0] ?? '';
  if (NON_SIM_AFFECTING_ROOTS.has(pathRoot)) return false;
  if (action.effect.kind === 'set' || action.effect.kind === 'delete') {
    const effectRoot = String(action.effect.segments[0] ?? '');
    if (NON_SIM_AFFECTING_ROOTS.has(effectRoot)) return false;
  }
  return true;
}

export interface NextBestPlanSelection {
  /** Candidate action ids chosen for simulation (capped, deterministic order). */
  candidateIds: string[];
  /** Sim-affecting non-destructive/non-downgrade actions with safe closure before the cap. */
  eligibleCount: number;
  /** Total actions in the plan. */
  totalActions: number;
  /** True when eligible actions were dropped by the candidate cap. */
  capped: boolean;
  maxCandidates: number;
}

export interface SelectNextBestOptions {
  maxCandidates?: number;
}

function safeClosureMemo(plan: UpgradePlan): (actionId: string) => boolean {
  const byId = new Map(plan.actions.map((a) => [a.id, a]));
  const memo = new Map<string, boolean>();
  const visiting = new Set<string>();
  const isSafe = (id: string): boolean => {
    const known = memo.get(id);
    if (known !== undefined) return known;
    const action = byId.get(id);
    if (!action) return true; // expandPrerequisites ignores unknown prerequisite ids
    if (action.destructive || action.downgrade) {
      memo.set(id, false);
      return false;
    }
    if (visiting.has(id)) return true; // tolerate cycles like expandPrerequisites
    visiting.add(id);
    let safe = true;
    for (const req of action.requires ?? []) {
      if (!isSafe(req)) { safe = false; break; }
    }
    visiting.delete(id);
    memo.set(id, safe);
    return safe;
  };
  return (id: string) => !!byId.has(id) && isSafe(id);
}

/**
 * Prefilter plan actions to simulation-affecting, non-destructive/non-downgrade actions whose
 * prerequisite closure is safe, then pick a bounded deterministic candidate set. Selection is a
 * round-robin sweep across categories (in plan order) so a capped scan still covers every kind of
 * change instead of only the first category block.
 */
export function selectNextBestCandidatePlan(plan: UpgradePlan, options: SelectNextBestOptions = {}): NextBestPlanSelection {
  const requested = options.maxCandidates;
  const maxCandidates = requested == null || !Number.isFinite(requested)
    ? NEXT_BEST_MAX_CANDIDATES
    : Math.max(0, Math.min(NEXT_BEST_MAX_CANDIDATES, Math.floor(requested)));
  const isSafe = safeClosureMemo(plan);
  const groups = new Map<string, UpgradeAction[]>();
  let eligibleCount = 0;
  for (const action of plan.actions) {
    if (!isSimulationAffectingAction(action) || !isSafe(action.id)) continue;
    eligibleCount += 1;
    const list = groups.get(action.category) ?? [];
    list.push(action);
    groups.set(action.category, list);
  }
  const queues = [...groups.values()];
  const candidateIds: string[] = [];
  for (let round = 0; candidateIds.length < maxCandidates; round += 1) {
    let added = false;
    for (const queue of queues) {
      if (candidateIds.length >= maxCandidates) break;
      const action = queue[round];
      if (action) {
        candidateIds.push(action.id);
        added = true;
      }
    }
    if (!added) break;
  }
  return {
    candidateIds,
    eligibleCount,
    totalActions: plan.actions.length,
    capped: eligibleCount > candidateIds.length,
    maxCandidates,
  };
}

/** Evaluate one candidate action's Simulated score delta against the current evidence. */
export function evaluateNextBestGainForAction(
  build: Build,
  targetBuild: Build,
  plan: UpgradePlan,
  actionId: string,
  data: AppData,
  index: DataIndexes,
  currentEvidence: SharedBuildEvidence | null,
  options: { cache?: boolean } = {},
): number | null {
  if (!currentEvidence) return null;
  const ids = expandPrerequisites(plan, [actionId]);
  if (ids.length === 0) return null;
  let result: ApplyUpgradeResult;
  try {
    // Candidate simulation only needs the applied loadout; skip legality + exactness work.
    result = applyUpgradeActions(build, targetBuild, plan, ids, data, index, {
      skipValidation: true,
      skipExact: true,
      now: build.updatedAt,
    });
  } catch {
    return null;
  }
  if (!result.ok) return null;
  const afterEvidence = result.build === build
    ? currentEvidence
    : computeUpgradeEvidence(data, result.build, index, options.cache === false ? { cache: false } : {});
  return scoreDeltaBetween(currentEvidence, afterEvidence);
}

export interface NextBestUpgradeItem {
  actionId: string;
  gain: number;
  gainText: string;
  costChips: UpgradeCostChip[];
  unpricedCount: number;
}

export interface NextBestUpgradesResult {
  /** False when the current build cannot be evaluated honestly. */
  available: boolean;
  currentScore: number | null;
  items: NextBestUpgradeItem[];
  /** Per-action simulated score delta keyed by action id for candidate actions only; null when that action's gain is unavailable. */
  gains: Map<string, number | null>;
  /** Honest scope metadata: candidate ids, eligible count and cap state. */
  selection: NextBestPlanSelection;
}

export interface ComputeNextBestOptions {
  /** Reuse an already-computed current-build evidence snapshot. */
  currentEvidence?: SharedBuildEvidence | null;
  limit?: number;
  /** Cap simulated candidates (default and hard maximum NEXT_BEST_MAX_CANDIDATES). */
  maxCandidates?: number;
  /** Precomputed candidate selection (async runner reuses it). */
  selection?: NextBestPlanSelection;
}

/** Assemble a result from per-candidate gains (shared by the sync helper and async runner). */
export function assembleNextBestResult(
  plan: UpgradePlan,
  selection: NextBestPlanSelection,
  currentEvidence: SharedBuildEvidence | null,
  gainEntries: ReadonlyMap<string, number | null>,
  limit: number,
): NextBestUpgradesResult {
  const maxItems = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 3;
  const gains = new Map<string, number | null>();
  for (const id of selection.candidateIds) gains.set(id, gainEntries.get(id) ?? null);
  const currentScore = currentEvidenceScore(currentEvidence);
  if (currentScore == null) {
    return { available: false, currentScore: null, items: [], gains, selection };
  }
  const candidateSet = new Set(selection.candidateIds);
  const ranked: NextBestUpgradeItem[] = [];
  for (const action of plan.actions) {
    if (!candidateSet.has(action.id)) continue;
    const gain = gains.get(action.id);
    if (gain == null || gain <= 0) continue;
    const unpricedCount = (action.cost.unmodeled ?? []).filter((note) => typeof note === 'string' && note.trim()).length;
    ranked.push({
      actionId: action.id,
      gain,
      gainText: formatScoreGain(gain),
      costChips: upgradeCostChips(action.cost),
      unpricedCount,
    });
  }
  // Stable sort keeps plan order for equal gains.
  ranked.sort((a, b) => b.gain - a.gain);
  return {
    available: true,
    currentScore,
    items: ranked.slice(0, maxItems),
    gains,
    selection,
  };
}

/**
 * Rank the top simulated score-gain upgrades (default top 3) within the bounded candidate set.
 * Only sim-affecting, non-destructive, non-downgrade actions whose prerequisite closure is safe
 * are ranked. Gains are reported for the capped candidate set only; actions outside the set have
 * no entry (never a fabricated zero).
 */
export function computeNextBestUpgrades(
  build: Build,
  targetBuild: Build,
  plan: UpgradePlan,
  data: AppData,
  index: DataIndexes,
  options: ComputeNextBestOptions = {},
): NextBestUpgradesResult {
  const selection = options.selection ?? selectNextBestCandidatePlan(plan, { maxCandidates: options.maxCandidates });
  const currentEvidence = options.currentEvidence !== undefined
    ? options.currentEvidence
    : computeUpgradeEvidence(data, build, index);
  const gains = new Map<string, number | null>();
  if (currentEvidenceScore(currentEvidence) != null) {
    for (const actionId of selection.candidateIds) {
      gains.set(actionId, evaluateNextBestGainForAction(build, targetBuild, plan, actionId, data, index, currentEvidence));
    }
  }
  return assembleNextBestResult(plan, selection, currentEvidence, gains, options.limit ?? 3);
}

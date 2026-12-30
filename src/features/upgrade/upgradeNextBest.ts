/**
 * Per-action simulated score gains for the Upgrade wizard.
 *
 * Every gain is computed honestly from the same deterministic default-benchmark Simulated evidence
 * used by the Projected impact panel: apply that one action (with its transitive prerequisites) to
 * the current build, evaluate it with `computeUpgradeEvidence`, and diff the benchmark score.
 * Unavailable or implausible snapshots stay null instead of being invented.
 */
import type { AppData, Build, DataIndexes, SharedBuildEvidence } from '../../lib/types';
import { applyUpgradeActions, expandPrerequisites, type UpgradePlan } from '../../lib/progression';
import {
  assessEvidenceSanity,
  assessImpactComparison,
  computeUpgradeEvidence,
  evidenceMetricValue,
  formatMetricDelta,
} from './upgradeImpactModel';
import { upgradeCostChips, type UpgradeCostChip } from './upgradeModel';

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
  /** Per-action simulated score delta keyed by action id; null when that action's gain is unavailable. */
  gains: Map<string, number | null>;
}

export interface ComputeNextBestOptions {
  /** Reuse an already-computed current-build evidence snapshot. */
  currentEvidence?: SharedBuildEvidence | null;
  limit?: number;
}

/**
 * Rank the top simulated score-gain upgrades (default top 3). Only non-destructive, non-downgrade
 * actions whose prerequisite closure is also non-destructive are ranked. All plan actions get a
 * gain entry (or null) so every Changes row can show an honest cost/gain chip.
 */
export function computeNextBestUpgrades(
  build: Build,
  targetBuild: Build,
  plan: UpgradePlan,
  data: AppData,
  index: DataIndexes,
  options: ComputeNextBestOptions = {},
): NextBestUpgradesResult {
  const limit = Math.max(0, options.limit ?? 3);
  const currentEvidence = options.currentEvidence !== undefined
    ? options.currentEvidence
    : computeUpgradeEvidence(data, build, index);
  const gains = new Map<string, number | null>();

  const unavailable = (currentScore: number | null): NextBestUpgradesResult => {
    for (const action of plan.actions) gains.set(action.id, null);
    return { available: false, currentScore, items: [], gains };
  };

  if (!currentEvidence || assessEvidenceSanity(currentEvidence, 'current build').length > 0) {
    return unavailable(null);
  }
  const currentScore = evidenceMetricValue(currentEvidence, 'score');
  if (currentScore == null) return unavailable(null);

  const actionById = new Map(plan.actions.map((a) => [a.id, a]));
  const safeClosure = new Map<string, boolean>();
  for (const action of plan.actions) {
    const closureIds = expandPrerequisites(plan, [action.id]);
    const closure = closureIds.map((id) => actionById.get(id)).filter((a): a is NonNullable<typeof a> => !!a);
    const safe = closure.length > 0 && closure.every((a) => !a.destructive && !a.downgrade);
    safeClosure.set(action.id, safe);
    const result = applyUpgradeActions(build, targetBuild, plan, closureIds, data, index);
    if (!result.ok) {
      gains.set(action.id, null);
      continue;
    }
    const afterEvidence = result.build === build
      ? currentEvidence
      : computeUpgradeEvidence(data, result.build, index);
    gains.set(action.id, scoreDeltaBetween(currentEvidence, afterEvidence));
  }

  const ranked: NextBestUpgradeItem[] = [];
  for (const action of plan.actions) {
    if (!safeClosure.get(action.id)) continue;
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
    items: ranked.slice(0, limit),
    gains,
  };
}

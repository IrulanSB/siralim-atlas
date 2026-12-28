/**
 * In-app Acquisition checklist model.
 *
 * Pure derivation over the same `buildAcquisitionGuide` and stable check-off
 * key index the Playbook uses, so the interactive checklist and the printable
 * Playbook can never disagree about steps, quantities, gates or sources.
 * Nothing is invented here: every title, location, cost, gate, bullet, item
 * and source claim comes verbatim from the 2.0 snapshot records.
 */
import {
  buildAcquisitionGuide,
  type BuildGuide,
  type GuideItem,
  type GuidePhaseId,
  type GuidePhaseMeta,
  type GuideStepKind,
  type GuideTotals,
  type ShopCategory,
  type ShoppingItem,
} from '../../lib/guide';
import type { AppData, Build, DataIndexes, SourceClaim } from '../../lib/types';
import {
  safeSourceUrl,
  sourceLabel,
  sourceTone,
  type SourceLabel,
  type SourceTone,
} from '../../lib/sourceLabels';
import { resolveClaimEvidenceUrl } from '../../lib/wikiLinks';
import { buildGuideKeyIndex } from '../playbook/playbookModel';
import { acquisitionFingerprint, type AcquisitionProgress } from './acquisitionStore';

export interface AcquisitionClaimView {
  claim: SourceClaim;
  /** Visible honesty label: Game, Wiki, Game + Wiki or Unknown. */
  label: SourceLabel;
  tone: SourceTone;
  /** Sanitized external evidence URL when the snapshot has one. */
  url?: string;
  linkLabel?: string;
}

export interface AcquisitionSourceSummary {
  label: SourceLabel;
  tone: SourceTone;
  count: number;
}

function claimSourceInput(claim: SourceClaim): string {
  return claim.evidence && claim.evidence !== 'none' ? claim.evidence : claim.confidence;
}

/** Honest source labels present on a set of claims, deduped by tone with counts. */
export function summarizeClaimSources(claims: readonly SourceClaim[]): AcquisitionSourceSummary[] {
  const byTone = new Map<SourceTone, AcquisitionSourceSummary>();
  for (const claim of claims) {
    const input = claimSourceInput(claim);
    const tone = sourceTone(input);
    const existing = byTone.get(tone);
    if (existing) existing.count += 1;
    else byTone.set(tone, { label: sourceLabel(input), tone, count: 1 });
  }
  return [...byTone.values()];
}

export function toAcquisitionClaimViews(
  claims: readonly SourceClaim[],
  guideLinks: readonly { label: string; url: string }[] = [],
): AcquisitionClaimView[] {
  const labelByUrl = new Map(guideLinks.map((l) => [l.url, l.label]));
  return claims.map((claim) => {
    const input = claimSourceInput(claim);
    const url = resolveClaimEvidenceUrl(claim) ?? safeSourceUrl(claim.evidenceUrl);
    return {
      claim,
      label: sourceLabel(input),
      tone: sourceTone(input),
      ...(url ? { url, linkLabel: labelByUrl.get(url) } : {}),
    };
  });
}

export interface AcquisitionStepView {
  key: string;
  /** 1-based global step number across every phase. */
  number: number;
  id: string;
  phase: GuidePhaseId;
  kind: GuideStepKind;
  title: string;
  where?: string;
  cost?: string;
  gate?: string;
  bullets: string[];
  items: GuideItem[];
  claims: SourceClaim[];
  claimViews: AcquisitionClaimView[];
  sourceSummary: AcquisitionSourceSummary[];
}

export interface AcquisitionPhaseView {
  meta: GuidePhaseMeta;
  steps: AcquisitionStepView[];
}

export interface AcquisitionShopItemView extends ShoppingItem {
  key: string;
  category: ShopCategory;
  claimViews: AcquisitionClaimView[];
  sourceSummary: AcquisitionSourceSummary[];
}

export interface AcquisitionShopGroupView {
  category: ShopCategory;
  items: AcquisitionShopItemView[];
}

export interface AcquisitionChecklist {
  buildId: string;
  buildName: string;
  /** Deterministic fingerprint of the build content used to stamp saved progress. */
  contentHash: string;
  snapshot: string;
  guide: BuildGuide;
  specName: string | null;
  route: AcquisitionPhaseView[];
  shopping: AcquisitionShopGroupView[];
  steps: AcquisitionStepView[];
  shopItems: AcquisitionShopItemView[];
  stepKeys: string[];
  shopKeys: string[];
  legacyStepMap: Record<string, string>;
  totals: GuideTotals;
  grossTotals: { steps: number; shop: number; total: number };
  empty: boolean;
}

export function buildAcquisitionChecklist(build: Build, data: AppData, index: DataIndexes): AcquisitionChecklist {
  const guide = buildAcquisitionGuide(build, data, index);
  const keyIndex = buildGuideKeyIndex(guide);

  const steps: AcquisitionStepView[] = [];
  const route: AcquisitionPhaseView[] = guide.phases.map((phase) => {
    const phaseKeys = keyIndex.stepKeysByPhase.get(phase.meta.id) ?? [];
    const view: AcquisitionPhaseView = {
      meta: phase.meta,
      steps: phase.steps.map((step, stepIndex) => {
        const key = phaseKeys[stepIndex] ?? `step:${phase.meta.id}:${step.kind}:${step.id}`;
        const ref = keyIndex.stepByKey.get(key);
        const claimViews = toAcquisitionClaimViews(step.claims, guide.links);
        const item: AcquisitionStepView = {
          key,
          number: ref?.number ?? steps.length + 1,
          id: step.id,
          phase: step.phase,
          kind: step.kind,
          title: step.title,
          where: step.where,
          cost: step.cost,
          gate: step.gate,
          bullets: step.bullets ?? [],
          items: step.items ?? [],
          claims: step.claims,
          claimViews,
          sourceSummary: summarizeClaimSources(step.claims),
        };
        steps.push(item);
        return item;
      }),
    };
    return view;
  });

  const shopItems: AcquisitionShopItemView[] = [];
  const shopping: AcquisitionShopGroupView[] = guide.shopping.map((group) => {
    const keys = keyIndex.shopKeyByCategory.get(group.category) ?? [];
    const items = group.items.map((item, idx) => {
      const key = keys[idx] ?? `${group.category}|${item.id}`;
      const claimViews = toAcquisitionClaimViews(item.claims, guide.links);
      const view: AcquisitionShopItemView = {
        ...item,
        key,
        category: group.category,
        claimViews,
        sourceSummary: summarizeClaimSources(item.claims),
      };
      shopItems.push(view);
      return view;
    });
    return { category: group.category, items };
  });

  return {
    buildId: build.id,
    buildName: build.name,
    contentHash: acquisitionFingerprint(build, data.meta.snapshot),
    snapshot: data.meta.snapshot,
    guide,
    specName: guide.spec?.name ?? null,
    route,
    shopping,
    steps,
    shopItems,
    stepKeys: [...keyIndex.validStepKeys],
    shopKeys: [...keyIndex.validShopKeys],
    legacyStepMap: { ...keyIndex.legacyStepMap },
    totals: guide.totals,
    grossTotals: {
      steps: steps.length,
      shop: shopItems.length,
      total: steps.length + shopItems.length,
    },
    empty: guide.empty || (steps.length === 0 && shopItems.length === 0),
  };
}

export interface AcquisitionPhaseProgress {
  phaseId: GuidePhaseId;
  title: string;
  band: string;
  total: number;
  done: number;
  pct: number;
  keys: string[];
}

export interface AcquisitionProgressSummary {
  phases: AcquisitionPhaseProgress[];
  stepsDone: number;
  stepsTotal: number;
  shopDone: number;
  shopTotal: number;
  done: number;
  total: number;
  pct: number;
}

/**
 * Count only ticks that still match a checklist key, so stored/stale ids can
 * never inflate progress. Mirrors the Playbook progress summary.
 */
export function summarizeAcquisitionProgress(
  checklist: Pick<AcquisitionChecklist, 'route' | 'stepKeys' | 'shopKeys'>,
  progress: AcquisitionProgress,
): AcquisitionProgressSummary {
  const validSteps = new Set(checklist.stepKeys);
  const validShop = new Set(checklist.shopKeys);
  const doneSteps = new Set(progress.steps.filter((k) => validSteps.has(k)));
  const doneShop = new Set(progress.shop.filter((k) => validShop.has(k)));

  const phases: AcquisitionPhaseProgress[] = checklist.route.map((phase) => {
    const keys = phase.steps.map((s) => s.key);
    const done = keys.reduce((count, key) => count + (doneSteps.has(key) ? 1 : 0), 0);
    return {
      phaseId: phase.meta.id,
      title: phase.meta.title,
      band: phase.meta.band,
      total: keys.length,
      done,
      pct: keys.length > 0 ? Math.round((done / keys.length) * 100) : 0,
      keys,
    };
  });
  const stepsTotal = checklist.stepKeys.length;
  const shopTotal = checklist.shopKeys.length;
  const stepsDone = phases.reduce((sum, p) => sum + p.done, 0);
  const shopDone = checklist.shopKeys.reduce((count, key) => count + (doneShop.has(key) ? 1 : 0), 0);
  const total = stepsTotal + shopTotal;
  const done = stepsDone + shopDone;
  return {
    phases,
    stepsDone,
    stepsTotal,
    shopDone,
    shopTotal,
    done,
    total,
    pct: total > 0 ? Math.round((done / total) * 100) : 0,
  };
}

/**
 * Upgrade planner model helpers (pure, unit-testable):
 * target build conversion, initial target resolution (query → persisted → origin/spec default),
 * target change / revision degradation, action grouping, selection with prerequisite expansion
 * and cascade unchecking, and cost chip formatting.
 */
import type {
  AppData, AtlasGuideRecord, AtlasGuideStage, AtlasGuideStageId, Build, DataIndexes, SharedBuildRecord,
} from '../../lib/types';
import { ATLAS_STAGE_META, atlasGuideStage, buildsShareLoadout, evidenceLabel, resolveGuideOrigin, stageLabelFor } from '../../lib/atlasGuides';
import {
  expandPrerequisites, upgradePlanSummary,
  type ApplyUpgradeResult, type UpgradeAction, type UpgradeCategory, type UpgradeCostDelta, type UpgradeCostTotals,
  type UpgradePlan, type UpgradePlanSummary,
} from '../../lib/progression';
import { sharedBuildEntry, sharedBuildsOf } from '../../lib/sharedBuilds';
import type { AtlasPlanTargetSelection } from './upgradeLinks';

// ---------------------------------------------------------------------------
// Target model
// ---------------------------------------------------------------------------
export interface AtlasUpgradeTarget {
  kind: 'atlas';
  key: string;
  guide: AtlasGuideRecord;
  stage: AtlasGuideStage;
  build: Build;
  label: string;
  sublabel: string;
}

export interface SavedUpgradeTarget {
  kind: 'saved';
  key: string;
  build: Build;
  label: string;
  sublabel: string;
}

export interface SharedUpgradeTarget {
  kind: 'shared';
  key: string;
  record: SharedBuildRecord;
  build: Build;
  label: string;
  sublabel: string;
}

export type UpgradeTarget = AtlasUpgradeTarget | SavedUpgradeTarget | SharedUpgradeTarget;

export type UpgradeTargetState =
  | { kind: 'atlas'; guideId: string; stageId: AtlasGuideStageId }
  | { kind: 'saved'; buildId: string }
  | { kind: 'shared'; recordId: string };

export function targetKey(target: UpgradeTarget): string {
  return target.key;
}

export function buildAtlasTarget(guide: AtlasGuideRecord, stage: AtlasGuideStage): AtlasUpgradeTarget {
  const meta = ATLAS_STAGE_META[stage.id];
  return {
    kind: 'atlas',
    key: `atlas:${guide.id}:${stage.id}`,
    guide,
    stage,
    build: stage.build,
    label: guide.name,
    sublabel: `${meta.label} · ${meta.band} · RD target ${stage.rdTarget}`,
  };
}

export function buildSavedTarget(build: Build): SavedUpgradeTarget {
  return {
    kind: 'saved',
    key: `saved:${build.id}`,
    build,
    label: build.name || 'Untitled build',
    sublabel: 'Saved build',
  };
}

/** Convert an owner-approved Shared build record into an upgrade target using its attached build snapshot. */
export function buildSharedTarget(record: SharedBuildRecord): SharedUpgradeTarget {
  const entry = sharedBuildEntry(record);
  const build: Build = {
    ...entry.build,
    // Defensive: some legacy records stored the build under `build` already normalized.
    originSharedId: record.id,
  };
  return {
    kind: 'shared',
    key: `shared:${record.id}`,
    record,
    build,
    label: record.name || record.buildName || entry.build.name || 'Shared build',
    sublabel: `Shared build · ${record.specName || (record.anySpec ? 'Any specialization' : 'Unknown specialization')}`,
  };
}

/** Origin stamped by applyUpgradeActions when the result exactly matches the target (null = don't stamp). */
export function targetOriginFor(target: UpgradeTarget): { guideId: string; stageId: AtlasGuideStageId } | null {
  if (target.kind === 'atlas') return { guideId: target.guide.id, stageId: target.stage.id };
  const originGuideId = typeof target.build.originGuideId === 'string' && target.build.originGuideId.trim()
    ? target.build.originGuideId.trim()
    : null;
  const originStageId = target.build.originStageId;
  if (originGuideId && originStageId && ATLAS_STAGE_META[originStageId]) {
    return { guideId: originGuideId, stageId: originStageId };
  }
  return null;
}

export function targetCoalesceKey(target: UpgradeTarget): string {
  if (target.kind === 'atlas') return `upgrade:${target.guide.slug}:${target.stage.id}`;
  if (target.kind === 'saved') return `upgrade:saved:${target.build.id}`;
  return `upgrade:shared:${target.record.id}`;
}

/** Short target name used in copy names and notices. */
export function targetShortName(target: UpgradeTarget): string {
  if (target.kind === 'atlas') return `${target.guide.name} · ${ATLAS_STAGE_META[target.stage.id].label}`;
  return target.label;
}

export function upgradeCopyName(buildName: string, target: UpgradeTarget, hasChanges: boolean): string {
  const base = (buildName || 'Untitled build').trim() || 'Untitled build';
  const raw = hasChanges ? `${base} — ${targetShortName(target)}` : `${base} (copy)`;
  return raw.length > 80 ? `${raw.slice(0, 77).trimEnd()}…` : raw;
}

/**
 * Finalize a preview/applied build: when exact, stamp the target's Atlas/shared origin (or clear a stale
 * Atlas origin for a plain target); when partial, keep the original origin so the copy stays attributed
 * as locally edited.
 */
export function finalizeUpgradeBuild(result: ApplyUpgradeResult, target: UpgradeTarget): Build {
  const next: Build = { ...result.build };
  if (result.exact) {
    const origin = targetOriginFor(target);
    if (origin) {
      next.originGuideId = origin.guideId;
      next.originStageId = origin.stageId;
      delete next.originSharedId;
    } else {
      delete next.originGuideId;
      delete next.originStageId;
      if (target.kind === 'shared') next.originSharedId = target.record.id;
      else if (target.build.originSharedId) next.originSharedId = target.build.originSharedId;
      else delete next.originSharedId;
    }
  }
  return next;
}

// ---------------------------------------------------------------------------
// Guide selection & default target
// ---------------------------------------------------------------------------
export interface GuideOption {
  guide: AtlasGuideRecord;
  specMatched: boolean;
}

/** Atlas guides ordered for a build: specialization matches first, then other guides. */
export function guideOptionsForBuild(guides: readonly AtlasGuideRecord[], build: Pick<Build, 'specializationId'>): GuideOption[] {
  const specId = build.specializationId ?? null;
  const matched: GuideOption[] = [];
  const other: GuideOption[] = [];
  for (const guide of guides) {
    const specMatched = !!specId && guide.specializationId === specId;
    (specMatched ? matched : other).push({ guide, specMatched });
  }
  return [...matched, ...other];
}

/** Guides of the library with valid stage objects. */
export function guideStagesOf(guide: AtlasGuideRecord): AtlasGuideStage[] {
  return Array.isArray(guide.stages) ? guide.stages.filter((s): s is AtlasGuideStage => !!s && !!ATLAS_STAGE_META[s.id]) : [];
}

export function nextGuideStageId(guide: AtlasGuideRecord, afterStageId: AtlasGuideStageId): AtlasGuideStageId | null {
  const stages = guideStagesOf(guide);
  const idx = stages.findIndex((s) => s.id === afterStageId);
  if (idx < 0) return null;
  return stages[idx + 1]?.id ?? null;
}

/**
 * Default stage for a guide and current build: the present stage after the build's matched/origin
 * stage when it belongs to this guide (or stays on the exact stage when already at the latest stage),
 * otherwise endgame when present.
 */
export function defaultStageIdForGuide(
  guide: AtlasGuideRecord,
  build: Build,
  data: AppData,
  _index?: DataIndexes,
): AtlasGuideStageId | null {
  const stages = guideStagesOf(guide);
  if (stages.length === 0) return null;
  const origin = resolveGuideOrigin(build, data);
  if (origin && origin.guide.id === guide.id && origin.stageId) {
    const next = nextGuideStageId(guide, origin.stageId);
    if (next) return next;
    if (stages.some((s) => s.id === origin.stageId)) return origin.stageId;
  }
  const endgame = stages.find((s) => s.id === 'endgame');
  return endgame?.id ?? stages[stages.length - 1].id;
}

function findGuide(guides: readonly AtlasGuideRecord[], idOrSlug: string | null | undefined): AtlasGuideRecord | null {
  if (!idOrSlug) return null;
  const direct = guides.find((g) => g.id === idOrSlug || g.slug === idOrSlug);
  if (direct) return direct;
  return guides.find((g) => g.id === `atlas:${idOrSlug}`) ?? null;
}

function stageForGuideOrFallback(
  guide: AtlasGuideRecord,
  requestedStage: string | null | undefined,
  build: Build,
  data: AppData,
  index: DataIndexes,
): { stage: AtlasGuideStage | null; fallbackNotice: string | null } {
  const stages = guideStagesOf(guide);
  if (stages.length === 0) return { stage: null, fallbackNotice: null };
  const raw = typeof requestedStage === 'string' ? requestedStage.trim() : '';
  if (raw) {
    const direct = stages.find((s) => s.id === raw);
    if (direct) return { stage: direct, fallbackNotice: null };
  }
  const defaultId = defaultStageIdForGuide(guide, build, data, index) ?? stages[0].id;
  const stage = stages.find((s) => s.id === defaultId) ?? stages[0];
  const fallbackNotice = raw
    ? `Stage "${raw}" is not part of ${guide.name}; showing ${ATLAS_STAGE_META[stage.id].label}.`
    : null;
  return { stage, fallbackNotice };
}

export interface InitialUpgradeTargetInput {
  queryGuide?: string | null;
  queryStage?: string | null;
  persisted?: AtlasPlanTargetSelection | null;
  guides: readonly AtlasGuideRecord[];
  build: Build;
  data: AppData;
  index: DataIndexes;
}

export interface InitialUpgradeTargetResult {
  target: UpgradeTarget | null;
  notice: string | null;
  source: 'query' | 'persisted' | 'origin' | 'spec' | 'none';
  guideId: string | null;
  stageId: AtlasGuideStageId | null;
}

function defaultTargetForBuild(
  guides: readonly AtlasGuideRecord[],
  build: Build,
  data: AppData,
  index: DataIndexes,
): { target: UpgradeTarget | null; source: 'origin' | 'spec' | 'none'; guideId: string | null; stageId: AtlasGuideStageId | null } {
  if (guides.length === 0) return { target: null, source: 'none', guideId: null, stageId: null };
  const origin = resolveGuideOrigin(build, data);
  const originGuide = origin ? guides.find((g) => g.id === origin.guide.id) ?? null : null;
  const guide = originGuide ?? guideOptionsForBuild(guides, build)[0]?.guide ?? guides[0];
  const stageId = defaultStageIdForGuide(guide, build, data, index) ?? guideStagesOf(guide)[0]?.id ?? null;
  const stage = stageId ? atlasGuideStage(guide, stageId) : null;
  if (!guide || !stage) return { target: null, source: 'none', guideId: null, stageId: null };
  return {
    target: buildAtlasTarget(guide, stage),
    source: originGuide ? 'origin' : 'spec',
    guideId: guide.id,
    stageId: stage.id,
  };
}

/**
 * Resolve the initial target for the Upgrade page.
 * Priority: explicit query params → persisted per-build selection → origin/spec default.
 * Missing guides, invalid stages and changed guide revisions degrade to a sensible default with a notice.
 */
export function resolveInitialUpgradeTarget(input: InitialUpgradeTargetInput): InitialUpgradeTargetResult {
  const { guides, build, data, index } = input;
  const queryGuide = typeof input.queryGuide === 'string' ? input.queryGuide.trim() : '';
  const queryStage = typeof input.queryStage === 'string' ? input.queryStage.trim() : '';

  if (queryGuide || queryStage) {
    const guide = findGuide(guides, queryGuide);
    if (guide) {
      const { stage, fallbackNotice } = stageForGuideOrFallback(guide, queryStage, build, data, index);
      if (stage) {
        return {
          target: buildAtlasTarget(guide, stage),
          notice: fallbackNotice,
          source: 'query',
          guideId: guide.id,
          stageId: stage.id,
        };
      }
    }
    const fallback = defaultTargetForBuild(guides, build, data, index);
    const missingNotice = queryGuide
      ? `Atlas guide "${queryGuide}" was not found; showing a different target.`
      : `Stage "${queryStage}" is not part of this guide; showing the default target.`;
    return { ...fallback, notice: missingNotice };
  }

  const persisted = input.persisted ?? null;
  if (persisted) {
    const guide = findGuide(guides, persisted.guideId);
    if (!guide) {
      const fallback = defaultTargetForBuild(guides, build, data, index);
      return { ...fallback, notice: 'Saved upgrade target guide is no longer available; picked a new target.' };
    }
    const revisionChanged = persisted.guideRevision !== guide.revision;
    if (revisionChanged) {
      const stageId = defaultStageIdForGuide(guide, build, data, index) ?? guideStagesOf(guide)[0]?.id ?? null;
      const stage = stageId ? atlasGuideStage(guide, stageId) : null;
      if (stage) {
        return {
          target: buildAtlasTarget(guide, stage),
          notice: `${guide.name} was updated since you last picked this target (revision ${persisted.guideRevision} → ${guide.revision}); showing ${ATLAS_STAGE_META[stage.id].label}.`,
          source: 'persisted',
          guideId: guide.id,
          stageId: stage.id,
        };
      }
    }
    const requested = guideStagesOf(guide).find((s) => s.id === persisted.targetStageId) ?? null;
    if (requested) {
      return {
        target: buildAtlasTarget(guide, requested),
        notice: null,
        source: 'persisted',
        guideId: guide.id,
        stageId: requested.id,
      };
    }
    const stageId = defaultStageIdForGuide(guide, build, data, index) ?? guideStagesOf(guide)[0]?.id ?? null;
    const stage = stageId ? atlasGuideStage(guide, stageId) : null;
    if (stage) {
      return {
        target: buildAtlasTarget(guide, stage),
        notice: `Stage "${persisted.targetStageId}" is no longer part of ${guide.name}; showing ${ATLAS_STAGE_META[stage.id].label}.`,
        source: 'persisted',
        guideId: guide.id,
        stageId: stage.id,
      };
    }
  }

  const fallback = defaultTargetForBuild(guides, build, data, index);
  return { ...fallback, notice: null };
}

/** Convert an explicit target state (from selectors) back to an UpgradeTarget, or null when vanished. */
export function resolveTargetState(
  state: UpgradeTargetState | null,
  guides: readonly AtlasGuideRecord[],
  builds: readonly Build[],
  data: AppData,
): UpgradeTarget | null {
  if (!state) return null;
  if (state.kind === 'atlas') {
    const guide = guides.find((g) => g.id === state.guideId) ?? null;
    const stage = guide ? atlasGuideStage(guide, state.stageId) : null;
    return guide && stage ? buildAtlasTarget(guide, stage) : null;
  }
  if (state.kind === 'saved') {
    const found = builds.find((b) => b.id === state.buildId);
    return found ? buildSavedTarget(found) : null;
  }
  const record = sharedBuildsOf(data).find((r) => r.id === state.recordId);
  return record ? buildSharedTarget(record) : null;
}

export function targetStateFromTarget(target: UpgradeTarget | null): UpgradeTargetState | null {
  if (!target) return null;
  if (target.kind === 'atlas') return { kind: 'atlas', guideId: target.guide.id, stageId: target.stage.id };
  if (target.kind === 'saved') return { kind: 'saved', buildId: target.build.id };
  return { kind: 'shared', recordId: target.record.id };
}

/** Saved and Shared targets ordered for the picker: spec matches first. */
export interface BuildTargetOption {
  target: UpgradeTarget;
  specMatched: boolean;
}

export function buildTargetOptions(
  guides: readonly AtlasGuideRecord[],
  builds: readonly Build[],
  data: AppData,
  specId: string | null,
): BuildTargetOption[] {
  // Keep the guides param for API symmetry/future promotion; saved/shared are listed after guides separately.
  void guides;
  const saved = builds.map((b) => ({ target: buildSavedTarget(b) as UpgradeTarget, specMatched: !!specId && b.specializationId === specId }));
  const shared = sharedBuildsOf(data).map((r) => ({
    target: buildSharedTarget(r) as UpgradeTarget,
    specMatched: !!specId && r.build?.specializationId === specId,
  }));
  const ordered = (list: BuildTargetOption[]) => [...list.filter((o) => o.specMatched), ...list.filter((o) => !o.specMatched)];
  return [...ordered(saved), ...ordered(shared)];
}

// ---------------------------------------------------------------------------
// Selection with prerequisites
// ---------------------------------------------------------------------------
export interface UpgradeSelectionState {
  /** Explicitly selected action ids; auto-selected prerequisites are added via expansion. */
  effectiveIds: string[];
  effectiveSet: Set<string>;
  /** Effective actions in plan order. */
  actions: UpgradeAction[];
  /** Effective ids that were auto-included only as prerequisites. */
  autoIds: string[];
  summary: UpgradePlanSummary;
  destructiveActions: UpgradeAction[];
  downgradeActions: UpgradeAction[];
}

/**
 * Resolve the effective selection: `null` means all actions; otherwise selected ids are expanded
 * with every transitive prerequisite. Unknown ids are ignored.
 */
export function resolveUpgradeSelection(
  plan: UpgradePlan,
  rawSelected: ReadonlySet<string> | null | undefined,
): UpgradeSelectionState {
  const actionById = new Map(plan.actions.map((a) => [a.id, a]));
  const rawSet = rawSelected == null
    ? new Set(plan.actions.map((a) => a.id))
    : new Set([...rawSelected].filter((id) => actionById.has(id)));
  const effectiveIds = rawSelected == null
    ? plan.actions.map((a) => a.id)
    : expandPrerequisites(plan, rawSet);
  const effectiveSet = new Set(effectiveIds);
  const actions = plan.actions.filter((a) => effectiveSet.has(a.id));
  const autoIds = actions.filter((a) => !rawSet.has(a.id)).map((a) => a.id);
  const summary = upgradePlanSummary(actions);
  return {
    effectiveIds,
    effectiveSet,
    actions,
    autoIds,
    summary,
    destructiveActions: actions.filter((a) => a.destructive),
    downgradeActions: actions.filter((a) => a.downgrade),
  };
}

/** All actions that transitively depend on `actionId` (direct and indirect dependents). */
export function dependentActionIds(plan: UpgradePlan, actionId: string): string[] {
  const known = new Set(plan.actions.map((a) => a.id));
  const reverse = new Map<string, string[]>();
  for (const action of plan.actions) {
    for (const req of action.requires ?? []) {
      if (!known.has(req)) continue;
      const list = reverse.get(req) ?? [];
      list.push(action.id);
      reverse.set(req, list);
    }
  }
  const found = new Set<string>();
  const queue = [...(reverse.get(actionId) ?? [])];
  while (queue.length > 0) {
    const id = queue.shift()!;
    if (found.has(id)) continue;
    found.add(id);
    for (const dep of reverse.get(id) ?? []) {
      if (!found.has(dep)) queue.push(dep);
    }
  }
  return plan.actions.filter((a) => found.has(a.id)).map((a) => a.id);
}

/**
 * Toggle one action. Checking adds it (prerequisites stay auto-selected via expansion); unchecking
 * removes it and cascades to every selected action that depends on it. Returns the new raw selection
 * (`null` = all actions selected).
 */
export function toggleUpgradeAction(
  plan: UpgradePlan,
  rawSelected: ReadonlySet<string> | null | undefined,
  actionId: string,
): Set<string> | null {
  const known = plan.actions.some((a) => a.id === actionId);
  if (!known) return rawSelected == null ? null : new Set(rawSelected);
  const rawSet = rawSelected == null
    ? new Set(plan.actions.map((a) => a.id))
    : new Set([...rawSelected].filter((id) => plan.actions.some((a) => a.id === id)));
  const state = resolveUpgradeSelection(plan, rawSelected);
  if (state.effectiveSet.has(actionId)) {
    const dependents = dependentActionIds(plan, actionId);
    rawSet.delete(actionId);
    for (const id of dependents) rawSet.delete(id);
  } else {
    rawSet.add(actionId);
  }
  if (rawSet.size === plan.actions.length) return null;
  return rawSet;
}

// ---------------------------------------------------------------------------
// Categories & cost chips
// ---------------------------------------------------------------------------
export const UPGRADE_CATEGORY_ORDER: UpgradeCategory[] = [
  'specialization', 'perk', 'perk-order', 'ascension', 'anointment',
  'creature', 'fusion',
  'artifact-type', 'artifact-tier', 'artifact-extra', 'artifact-stat', 'artifact-trick', 'artifact-trait', 'artifact-spell',
  'gem-spell', 'gem-tier', 'gem-property', 'gem-slots',
  'nether', 'relic', 'card', 'guild',
];

export const UPGRADE_CATEGORY_LABELS: Record<UpgradeCategory, string> = {
  specialization: 'Specialization',
  creature: 'Creatures',
  fusion: 'Fusion',
  'artifact-type': 'Artifact type',
  'artifact-tier': 'Artifact tier',
  'artifact-extra': 'Artifact extra upgrade',
  'artifact-stat': 'Artifact stat slots',
  'artifact-trick': 'Artifact trick slots',
  'artifact-trait': 'Artifact trait',
  'artifact-spell': 'Artifact spell slot',
  'gem-spell': 'Spell Gem spells',
  'gem-tier': 'Spell Gem tiers',
  'gem-property': 'Spell Gem properties',
  'gem-slots': 'Spell Gem slots',
  nether: 'Nether Stone',
  perk: 'Perks',
  'perk-order': 'Perk pick order',
  anointment: 'Anointments',
  relic: 'Relics',
  card: 'Card targets',
  guild: 'Guild targets',
  ascension: 'Ascension',
};

export interface UpgradeActionGroup {
  category: UpgradeCategory;
  label: string;
  actions: UpgradeAction[];
}

export function groupUpgradeActions(actions: readonly UpgradeAction[]): UpgradeActionGroup[] {
  const byCategory = new Map<UpgradeCategory, UpgradeAction[]>();
  for (const action of actions) {
    const list = byCategory.get(action.category) ?? [];
    list.push(action);
    byCategory.set(action.category, list);
  }
  const order = [...UPGRADE_CATEGORY_ORDER];
  for (const cat of byCategory.keys()) if (!order.includes(cat)) order.push(cat);
  return order
    .filter((cat) => (byCategory.get(cat)?.length ?? 0) > 0)
    .map((cat) => ({ category: cat, label: UPGRADE_CATEGORY_LABELS[cat] ?? cat, actions: byCategory.get(cat)! }));
}

export interface UpgradeCostChip {
  key: 'brimstone' | 'piety' | 'perkPoints' | 'cardCopies' | 'guildRanks' | 'netherRarity';
  label: string;
  value: number;
  text: string;
}

const COST_CHIP_DEFS: { key: UpgradeCostChip['key']; label: string }[] = [
  { key: 'brimstone', label: 'Brimstone' },
  { key: 'piety', label: 'Piety' },
  { key: 'perkPoints', label: 'Perk points' },
  { key: 'cardCopies', label: 'Card copies' },
  { key: 'guildRanks', label: 'Guild ranks' },
  { key: 'netherRarity', label: 'Nether rarity' },
];

/** Cost chips for one action or a totals summary; zero values omitted unless includeZero is set. */
export function upgradeCostChips(
  cost: UpgradeCostDelta | UpgradeCostTotals,
  opts: { includeZero?: boolean } = {},
): UpgradeCostChip[] {
  const out: UpgradeCostChip[] = [];
  for (const def of COST_CHIP_DEFS) {
    const raw = (cost as Partial<Record<UpgradeCostChip['key'], number>>)[def.key];
    const value = typeof raw === 'number' && Number.isFinite(raw) ? Math.max(0, Math.round(raw)) : 0;
    if (value <= 0 && !opts.includeZero) continue;
    out.push({ key: def.key, label: def.label, value, text: value.toLocaleString('en-US') });
  }
  return out;
}

/** Human warning labels for one action (empty when neither destructive nor downgrade). */
export function actionWarningLabels(action: UpgradeAction): string[] {
  const out: string[] = [];
  if (action.destructive) out.push('Replaces/removes content');
  if (action.downgrade) out.push('Downgrade');
  return out;
}

export function formatEvidenceForTarget(guide: AtlasGuideRecord): string {
  return evidenceLabel(guide.evidence);
}

export function targetStageLabel(target: UpgradeTarget): string {
  if (target.kind === 'atlas') return stageLabelFor(target.stage.id);
  return target.sublabel;
}

export function isSameUpgradeLoadout(a: Build, b: Build, data: AppData): boolean {
  return buildsShareLoadout(a, b, data);
}

/**
 * Upgrade planner model helpers (pure, unit-testable):
 * target build conversion + paste parsing, saved/shared/pasted target state, action grouping,
 * selection with prerequisite expansion, quick presets, slot filtering, grouped cost totals and
 * cost chip formatting.
 *
 * Upgrade targets are Saved builds, Shared builds, or a pasted share code / import link / exported
 * build JSON. Atlas guide targets were retired from this page.
 */
import type { AppData, Build, DataIndexes, SharedBuildRecord } from '../../lib/types';
import { buildsShareLoadout } from '../../lib/stagePresets';
import { migrateLegacyBuild } from '../../lib/buildMigration';
import { decodeBuild } from '../../lib/codec';
import {
  expandPrerequisites, upgradePlanSummary,
  type ApplyUpgradeResult, type UpgradeAction, type UpgradeCategory, type UpgradeCostDelta, type UpgradeCostTotals,
  type UpgradePlan, type UpgradePlanSummary,
} from '../../lib/progression';
import { sharedBuildEntry, sharedBuildsOf, sharedSpecLabel } from '../../lib/sharedBuilds';

// ---------------------------------------------------------------------------
// Target model
// ---------------------------------------------------------------------------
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

export interface PastedUpgradeTarget {
  kind: 'pasted';
  key: string;
  build: Build;
  label: string;
  sublabel: string;
}

export type UpgradeTarget = SavedUpgradeTarget | SharedUpgradeTarget | PastedUpgradeTarget;

export type UpgradeTargetState =
  | { kind: 'saved'; buildId: string }
  | { kind: 'shared'; recordId: string }
  | { kind: 'pasted'; build: Build };

export function targetKey(target: UpgradeTarget): string {
  return target.key;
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

/** Wrap a decoded/imported build snapshot as a pasted upgrade target. */
export function buildPastedTarget(build: Build, label?: string | null): PastedUpgradeTarget {
  const name = (label ?? build.name ?? '').trim() || 'Pasted build';
  const keyPart = (build.id || '').trim() || name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'build';
  return {
    kind: 'pasted',
    key: `pasted:${keyPart}`,
    build,
    label: name,
    sublabel: 'Pasted share code / JSON',
  };
}

export interface ParsedUpgradeTargetResult {
  target: PastedUpgradeTarget | null;
  error: string | null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function looksLikeBuildJson(value: Record<string, unknown>): boolean {
  return Array.isArray(value.party)
    || typeof value.specializationId === 'string'
    || typeof value.dataVersion === 'string'
    || 'perkRanks' in value
    || 'anointments' in value
    || 'relics' in value
    || 'cardTargets' in value
    || 'guildTargets' in value;
}

/**
 * Parse pasted input as an upgrade target. Accepts:
 *  - a share code (`SA1…`),
 *  - a share/import link containing `#/import/SA1…` (or `?code=SA1…`),
 *  - exported build JSON (`{ … }`, Atlas build JSON).
 * Uses the shared codec + legacy migration helpers. Returns a clear inline error when invalid.
 */
export function parseUpgradeTargetPaste(
  rawInput: string,
  data: AppData,
  index: DataIndexes,
): ParsedUpgradeTargetResult {
  const raw = (rawInput ?? '').trim();
  if (!raw) {
    return { target: null, error: 'Paste a share code, import link, or build JSON first.' };
  }
  if (raw.startsWith('{')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { target: null, error: 'That JSON could not be parsed. Check for missing quotes or braces.' };
    }
    if (!isPlainObject(parsed) || !looksLikeBuildJson(parsed)) {
      return { target: null, error: 'This JSON does not look like a Siralim Atlas build.' };
    }
  }
  let decoded: ReturnType<typeof decodeBuild>;
  try {
    decoded = decodeBuild(raw, data, index);
  } catch {
    return { target: null, error: 'That code could not be decoded. It may be truncated or from a different app.' };
  }
  if (!decoded.build) {
    return { target: null, error: decoded.error ?? 'Could not read that build.' };
  }
  let migrated: Build;
  try {
    migrated = migrateLegacyBuild(decoded.build) ?? decoded.build;
  } catch {
    return { target: null, error: 'That build could not be migrated for importing.' };
  }
  return { target: buildPastedTarget(migrated), error: null };
}

export function targetCoalesceKey(target: UpgradeTarget): string {
  if (target.kind === 'saved') return `upgrade:saved:${target.build.id}`;
  if (target.kind === 'shared') return `upgrade:shared:${target.record.id}`;
  return `upgrade:pasted:${target.key.slice('pasted:'.length)}`;
}

/** Short target name used in copy names and notices. */
export function targetShortName(target: UpgradeTarget): string {
  return target.label;
}

export function upgradeCopyName(buildName: string, target: UpgradeTarget, hasChanges: boolean): string {
  const base = (buildName || 'Untitled build').trim() || 'Untitled build';
  const raw = hasChanges ? `${base} — ${targetShortName(target)}` : `${base} (copy)`;
  return raw.length > 80 ? `${raw.slice(0, 77).trimEnd()}…` : raw;
}

/** Return `base` if unused, otherwise append " (2)", " (3)"… (case-insensitive). */
export function uniqueUpgradeName(existingNames: Iterable<string>, base: string): string {
  const cleaned = (base || '').trim() || 'Untitled build';
  const existing = new Set<string>();
  for (const name of existingNames) existing.add(String(name ?? '').trim().toLowerCase());
  if (!existing.has(cleaned.toLowerCase())) return cleaned;
  let n = 2;
  while (existing.has(`${cleaned} (${n})`.toLowerCase())) n += 1;
  return `${cleaned} (${n})`;
}

/**
 * Finalize a preview/applied build: when exact, stamp the shared-build origin (or clear a stale
 * shared origin for a plain target); when partial, keep the original origin so the copy stays
 * attributed as locally edited.
 */
export function finalizeUpgradeBuild(result: ApplyUpgradeResult, target: UpgradeTarget): Build {
  const next: Build = { ...result.build };
  if (result.exact) {
    if (target.kind === 'shared') next.originSharedId = target.record.id;
    else if (target.build.originSharedId) next.originSharedId = target.build.originSharedId;
    else delete next.originSharedId;
  }
  return next;
}

/** Convert an explicit target state (from selectors/paste) back to an UpgradeTarget, or null when vanished. */
export function resolveTargetState(
  state: UpgradeTargetState | null,
  builds: readonly Build[],
  data: AppData,
): UpgradeTarget | null {
  if (!state) return null;
  if (state.kind === 'saved') {
    const found = builds.find((b) => b.id === state.buildId);
    return found ? buildSavedTarget(found) : null;
  }
  if (state.kind === 'shared') {
    const record = sharedBuildsOf(data).find((r) => r.id === state.recordId);
    return record ? buildSharedTarget(record) : null;
  }
  return state.build ? buildPastedTarget(state.build) : null;
}

export function targetStateFromTarget(target: UpgradeTarget | null): UpgradeTargetState | null {
  if (!target) return null;
  if (target.kind === 'saved') return { kind: 'saved', buildId: target.build.id };
  if (target.kind === 'shared') return { kind: 'shared', recordId: target.record.id };
  return { kind: 'pasted', build: target.build };
}

/** Saved and Shared targets ordered for the picker: spec matches first. */
export interface BuildTargetOption {
  target: UpgradeTarget;
  specMatched: boolean;
}

export function buildTargetOptions(
  builds: readonly Build[],
  data: AppData,
  specId: string | null,
): BuildTargetOption[] {
  const saved = builds.map((b) => ({ target: buildSavedTarget(b) as UpgradeTarget, specMatched: !!specId && b.specializationId === specId }));
  const shared = sharedBuildsOf(data).map((r) => ({
    target: buildSharedTarget(r) as UpgradeTarget,
    specMatched: !!specId && r.build?.specializationId === specId,
  }));
  const ordered = (list: BuildTargetOption[]) => [...list.filter((o) => o.specMatched), ...list.filter((o) => !o.specMatched)];
  return [...ordered(saved), ...ordered(shared)];
}

export function targetSpecLabel(target: UpgradeTarget, index: DataIndexes): string {
  if (target.kind === 'shared') return sharedSpecLabel(target.record);
  const specId = target.build.specializationId;
  if (!specId) return 'No specialization';
  return index.specById.get(specId)?.name ?? 'Unknown specialization';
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
// Quick presets and slot filtering
// ---------------------------------------------------------------------------
export type UpgradePresetId = 'all' | 'non-destructive' | 'gear' | 'creatures-team' | 'none';

export interface UpgradePresetDef {
  id: UpgradePresetId;
  label: string;
  title: string;
}

export const UPGRADE_PRESETS: readonly UpgradePresetDef[] = [
  { id: 'all', label: 'All', title: 'Select every upgrade action' },
  { id: 'non-destructive', label: 'Non-destructive', title: 'Select actions that neither replace/remove content nor downgrade (including prerequisites)' },
  { id: 'gear', label: 'Gear', title: 'Select artifact, Spell Gem and Nether Stone actions' },
  { id: 'creatures-team', label: 'Creatures+team', title: 'Select creature/fusion and team-rule actions' },
  { id: 'none', label: 'None', title: 'Clear the selection' },
];

export const UPGRADE_GEAR_CATEGORIES: readonly UpgradeCategory[] = [
  'artifact-type', 'artifact-tier', 'artifact-extra', 'artifact-stat', 'artifact-trick', 'artifact-trait',
  'artifact-spell', 'gem-spell', 'gem-tier', 'gem-property', 'gem-slots', 'nether',
];

export const UPGRADE_CREATURE_TEAM_CATEGORIES: readonly UpgradeCategory[] = [
  'specialization', 'perk', 'perk-order', 'ascension', 'anointment', 'creature', 'fusion',
  'relic', 'card', 'guild',
];

/**
 * Deterministic raw selection set for a quick preset (`null` = all actions selected).
 * - non-destructive: excludes both destructive and downgrade actions.
 * - gear: all artifact / Spell Gem / Nether categories.
 * - creatures-team: all creature / fusion / team-rule categories (the complement of gear).
 */
export function upgradePresetSelection(plan: UpgradePlan, preset: UpgradePresetId): Set<string> | null {
  if (preset === 'all') return null;
  if (preset === 'none') return new Set<string>();
  if (preset === 'non-destructive') {
    // Only keep actions whose full transitive prerequisite closure is non-destructive and non-downgrade,
    // otherwise auto-selected prerequisites would reintroduce destructive/downgrade actions.
    const byId = new Map(plan.actions.map((a) => [a.id, a]));
    const safe: string[] = [];
    for (const action of plan.actions) {
      if (action.destructive || action.downgrade) continue;
      const closure = expandPrerequisites(plan, [action.id]);
      const closureSafe = closure.every((id) => {
        const dep = byId.get(id);
        return !!dep && !dep.destructive && !dep.downgrade;
      });
      if (closureSafe) safe.push(action.id);
    }
    return new Set(safe);
  }
  const categories = preset === 'gear' ? UPGRADE_GEAR_CATEGORIES : UPGRADE_CREATURE_TEAM_CATEGORIES;
  const allowed = new Set<UpgradeCategory>(categories);
  return new Set(plan.actions.filter((a) => allowed.has(a.category)).map((a) => a.id));
}

export type UpgradeSlotFilterId = 'all' | 'slot-1' | 'slot-2' | 'slot-3' | 'slot-4' | 'slot-5' | 'slot-6' | 'team';

export interface UpgradeSlotFilterDef {
  id: UpgradeSlotFilterId;
  label: string;
}

export const UPGRADE_SLOT_FILTERS: readonly UpgradeSlotFilterDef[] = [
  { id: 'all', label: 'All' },
  { id: 'slot-1', label: 'Slot 1' },
  { id: 'slot-2', label: 'Slot 2' },
  { id: 'slot-3', label: 'Slot 3' },
  { id: 'slot-4', label: 'Slot 4' },
  { id: 'slot-5', label: 'Slot 5' },
  { id: 'slot-6', label: 'Slot 6' },
  { id: 'team', label: 'Team' },
];

/** Slot bucket for one action: slotIndex 0..5 → slot-N, otherwise team. */
export function actionSlotFilter(action: Pick<UpgradeAction, 'slotIndex'>): Exclude<UpgradeSlotFilterId, 'all'> {
  if (typeof action.slotIndex === 'number' && Number.isInteger(action.slotIndex) && action.slotIndex >= 0 && action.slotIndex < 6) {
    return `slot-${action.slotIndex + 1}` as Exclude<UpgradeSlotFilterId, 'all'>;
  }
  return 'team';
}

export function actionMatchesSlotFilter(action: Pick<UpgradeAction, 'slotIndex'>, filter: UpgradeSlotFilterId): boolean {
  return filter === 'all' || actionSlotFilter(action) === filter;
}

export function filterUpgradeActionsBySlot(
  actions: readonly UpgradeAction[],
  filter: UpgradeSlotFilterId,
): UpgradeAction[] {
  if (filter === 'all') return [...actions];
  return actions.filter((a) => actionMatchesSlotFilter(a, filter));
}

/** Filter grouped actions by slot/team; empty groups are dropped, category order is preserved. */
export function filterUpgradeGroupsBySlot(
  groups: readonly UpgradeActionGroup[],
  filter: UpgradeSlotFilterId,
): UpgradeActionGroup[] {
  if (filter === 'all') return groups.map((g) => ({ ...g, actions: [...g.actions] }));
  return groups
    .map((g) => ({ ...g, actions: g.actions.filter((a) => actionMatchesSlotFilter(a, filter)) }))
    .filter((g) => g.actions.length > 0);
}

// ---------------------------------------------------------------------------
// Categories, costs & grouping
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

/** Sum modeled cost totals for any action list (unmodeled notes are deduped). */
export function sumUpgradeCosts(actions: readonly UpgradeAction[]): UpgradeCostTotals {
  return upgradePlanSummary(actions).cost;
}

/** Cost totals for the selected actions inside one group (empty selection → all zeros). */
export function groupSelectedCosts(
  group: UpgradeActionGroup,
  effectiveSet: ReadonlySet<string> | null | undefined,
): UpgradeCostTotals {
  return sumUpgradeCosts(group.actions.filter((a) => !!effectiveSet && effectiveSet.has(a.id)));
}

/** Full cost totals for one group regardless of selection. */
export function groupTotalCosts(group: UpgradeActionGroup): UpgradeCostTotals {
  return sumUpgradeCosts(group.actions);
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

export function targetStageLabel(target: UpgradeTarget): string {
  return target.sublabel;
}

export function isSameUpgradeLoadout(a: Build, b: Build, data: AppData): boolean {
  return buildsShareLoadout(a, b, data);
}

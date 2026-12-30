/**
 * Upgrade planner model helpers (pure, unit-testable):
 * target build conversion + paste parsing, saved/shared/pasted target state, action grouping,
 * selection with prerequisite expansion, quick presets, slot filtering, grouped cost totals and
 * cost chip formatting.
 *
 * Upgrade targets are Saved builds, Shared builds, or a pasted share code / import link / Playbook
 * bundle. Atlas guide targets were retired from this page.
 */
import type { AppData, Build, DataIndexes, SharedBuildRecord, ValidationIssue } from '../../lib/types';
import { validateBuild } from '../../lib/build';
import { buildsShareLoadout } from '../../lib/stagePresets';
import { migrateLegacyBuild } from '../../lib/buildMigration';
import { decodeBuild } from '../../lib/codec';
import { normalizePlaybookConfig, type PlaybookConfig } from '../../lib/playbookStore';
import {
  applyUpgradeActions, expandPrerequisites, upgradePlanSummary,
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

/**
 * Stable URL key for a restorable target (`saved:<id>` / `shared:<id>`). Pasted builds cannot be
 * restored from a URL, so they return null and are kept in memory only.
 */
export function targetUrlKey(target: UpgradeTarget | null | undefined): string | null {
  if (!target) return null;
  if (target.kind === 'saved') return target.key;
  if (target.kind === 'shared') return target.key;
  return null;
}

/** Parse `?target=` back into target state; unknown/invalid keys return null (safe fallback). */
export function targetStateFromTargetKey(key: string | null | undefined): UpgradeTargetState | null {
  const raw = (key ?? '').trim();
  if (!raw) return null;
  if (raw.startsWith('saved:')) {
    const buildId = raw.slice('saved:'.length).trim();
    return buildId ? { kind: 'saved', buildId } : null;
  }
  if (raw.startsWith('shared:')) {
    const recordId = raw.slice('shared:'.length).trim();
    return recordId ? { kind: 'shared', recordId } : null;
  }
  return null;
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
    sublabel: 'Pasted share code / link',
  };
}

export type UpgradePasteSourceFormat = 'share-code' | 'share-link' | 'playbook-json';

export interface ParsedUpgradeTargetResult {
  target: PastedUpgradeTarget | null;
  error: string | null;
  sourceFormat?: UpgradePasteSourceFormat;
  /** Optional Playbook config unwrapped from a `.playbook.json` bundle. */
  playbookConfig?: PlaybookConfig | null;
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
 *  - a `.playbook.json` bundle (`siralim-atlas-playbook-json`, build + optional playbook config).
 * Uses the shared codec + legacy migration helpers. Returns a clear inline error when invalid.
 */
export function parseUpgradeTargetPaste(
  rawInput: string,
  data: AppData,
  index: DataIndexes,
): ParsedUpgradeTargetResult {
  const raw = (rawInput ?? '').trim();
  if (!raw) {
    return { target: null, error: 'Paste a share code, import link, or Playbook bundle first.' };
  }
  let sourceFormat: UpgradePasteSourceFormat = raw.includes('#/import/') || /[?&]code=SA1/i.test(raw)
    ? 'share-link'
    : 'share-code';
  let decodeInput = raw;
  let playbookConfig: PlaybookConfig | null = null;
  if (raw.startsWith('{')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { target: null, error: 'That JSON could not be parsed. Check for missing quotes or braces.' };
    }
    if (!isPlainObject(parsed) || parsed.format !== 'siralim-atlas-playbook-json') {
      return { target: null, error: 'Only Playbook bundle (.playbook.json) JSON is accepted. Paste a share code or link instead.' };
    }
    if (!isPlainObject(parsed.build)) {
      return { target: null, error: 'This Playbook JSON bundle is missing its build.' };
    }
    sourceFormat = 'playbook-json';
    const buildCandidate = parsed.build;
    if (!looksLikeBuildJson(buildCandidate)) {
      return { target: null, error: 'This Playbook bundle does not contain a Siralim Atlas build.' };
    }
    if (parsed.playbookConfig != null) {
      try {
        playbookConfig = normalizePlaybookConfig(parsed.playbookConfig);
      } catch {
        playbookConfig = null;
      }
    }
    decodeInput = JSON.stringify(buildCandidate);
  }
  let decoded: ReturnType<typeof decodeBuild>;
  try {
    decoded = decodeBuild(decodeInput, data, index);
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
  return { target: buildPastedTarget(migrated), error: null, sourceFormat, playbookConfig };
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

/** Exact badge copy for the open build in the target picker (never selectable as a target). */
export const CURRENT_BUILD_TARGET_LABEL = 'This build — current';

/** True when a target is the build currently open in the Upgrade workspace. */
export function isSelfUpgradeTarget(target: UpgradeTarget, currentBuildId: string): boolean {
  return target.kind === 'saved' && !!currentBuildId && target.build.id === currentBuildId;
}

/** Saved target options with the currently open build removed from selection. */
export function excludeSelfUpgradeTargets(
  options: readonly BuildTargetOption[],
  currentBuildId: string,
): BuildTargetOption[] {
  return options.filter((option) => !isSelfUpgradeTarget(option.target, currentBuildId));
}

/** Non-selectable picker row describing the currently open build. */
export function currentBuildTargetOption(build: Build): BuildTargetOption {
  return { target: buildSavedTarget(build), specMatched: true };
}

// ---------------------------------------------------------------------------
// Target reached (matched) next steps + proof
// ---------------------------------------------------------------------------
export type UpgradeTargetReachedMode = 'reached' | 'already';

export type UpgradeTargetReachedActionId = 'optimize' | 'compare' | 'choose-target' | 'save-new';

export interface UpgradeTargetReachedAction {
  id: UpgradeTargetReachedActionId;
  label: string;
  /** Router path for navigation actions; omitted for in-page actions. */
  to?: string;
  primary?: boolean;
}

/** Ordered next-step actions shown when the current build matches the selected target. */
export function targetReachedActions(buildId: string): UpgradeTargetReachedAction[] {
  const base = `/build/${buildId}`;
  return [
    { id: 'optimize', label: 'Run Optimize on this build', to: `${base}/numbers?tab=optimize`, primary: true },
    { id: 'compare', label: 'Compare with target', to: `${base}/compare` },
    { id: 'choose-target', label: 'Choose another target' },
    { id: 'save-new', label: 'Save as new build' },
  ];
}

const UPGRADE_SNAPSHOT_MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
] as const;

/** Format a snapshot timestamp as a short UTC date (e.g. "Dec 20, 2026"), or null when invalid. */
export function formatUpgradeSnapshotDate(value: string | null | undefined): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return null;
  const date = new Date(ms);
  return `${UPGRADE_SNAPSHOT_MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}, ${date.getUTCFullYear()}`;
}

/** Snapshot date of a target build (updatedAt, falling back to createdAt). */
export function targetSnapshotDate(target: UpgradeTarget): string | null {
  return formatUpgradeSnapshotDate(target.build.updatedAt || target.build.createdAt);
}

export interface UpgradeTargetReachedProof {
  mode: UpgradeTargetReachedMode;
  headline: string;
  proofLine: string;
  sectionCount: number;
  snapshotDate: string | null;
}

/**
 * Derive the target-reached headline + proof line from real diff data: `sectionCount` is the
 * number of diff sections compared (Slot I–VI + Team) and the snapshot date comes from the target.
 * Invalid/missing metadata is omitted rather than invented.
 */
export function buildTargetReachedProof(input: {
  target: UpgradeTarget;
  mode: UpgradeTargetReachedMode;
  sectionCount: number;
  /** Optional override timestamp; pass null to omit the snapshot date. */
  snapshotAt?: string | null;
}): UpgradeTargetReachedProof {
  const { target, mode } = input;
  const headline = mode === 'reached'
    ? `Target reached — matches ${target.label}`
    : `Already matches ${target.label}`;
  const sectionCount = Number.isFinite(input.sectionCount) ? Math.max(0, Math.round(input.sectionCount)) : 0;
  const sectionText = `${sectionCount} section${sectionCount === 1 ? '' : 's'}`;
  const snapshotDate = input.snapshotAt !== undefined
    ? formatUpgradeSnapshotDate(input.snapshotAt)
    : targetSnapshotDate(target);
  const proofLine = snapshotDate
    ? `0 differences across ${sectionText} · snapshot ${snapshotDate}`
    : `0 differences across ${sectionText}`;
  return { mode, headline, proofLine, sectionCount, snapshotDate };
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
  { id: 'non-destructive', label: 'Non-destructive', title: 'Select actions that neither replace/remove content nor downgrade (including prerequisites)' },
  { id: 'all', label: 'All', title: 'Select every upgrade action' },
  { id: 'gear', label: 'Gear', title: 'Select artifact, Spell Gem and Nether Stone actions' },
  { id: 'creatures-team', label: 'Creatures+team', title: 'Select creature/fusion and team-rule actions' },
  { id: 'none', label: 'None', title: 'Clear the selection' },
];

export const DEFAULT_UPGRADE_PRESET: UpgradePresetId = 'non-destructive';

export const UPGRADE_GEAR_CATEGORIES: readonly UpgradeCategory[] = [
  'artifact-type', 'artifact-tier', 'artifact-extra', 'artifact-stat', 'artifact-trick', 'artifact-trait',
  'artifact-spell', 'gem-spell', 'gem-tier', 'gem-property', 'gem-slots', 'nether',
];

export const UPGRADE_CREATURE_TEAM_CATEGORIES: readonly UpgradeCategory[] = [
  'specialization', 'perk', 'perk-order', 'ascension', 'anointment', 'creature', 'personality', 'fusion',
  'relic', 'card', 'guild',
];

/** Build/data context used to keep preset selections legally applicable. */
export interface UpgradeLegalityContext {
  current: Build;
  target: Build;
  data: AppData;
  index: DataIndexes;
}

function validationErrorKey(issue: ValidationIssue): string {
  return `${issue.id}|${issue.message}`;
}

/**
 * Drop candidate actions that introduce new validation errors when applied to the current build
 * (e.g. anointment-cap overflow, relic-bearer conflicts, slot gem limits, locked artifact slots).
 * The full preset is tested first so legal plans keep the exact deterministic selection; only
 * failing plans fall back to a deterministic greedy subset that never introduces a legality error.
 */
function pruneSelectionForLegality(
  plan: UpgradePlan,
  candidateIds: ReadonlySet<string>,
  context: UpgradeLegalityContext,
): Set<string> {
  if (candidateIds.size === 0) return new Set<string>();
  const baseErrors = new Set(
    validateBuild(context.current, context.data, context.index)
      .filter((issue) => issue.severity === 'error')
      .map(validationErrorKey),
  );
  const introducesNewError = (ids: Iterable<string>): boolean => {
    const result = applyUpgradeActions(context.current, context.target, plan, ids, context.data, context.index);
    return result.validation.some((issue) => issue.severity === 'error' && !baseErrors.has(validationErrorKey(issue)));
  };
  if (!introducesNewError(candidateIds)) return new Set(candidateIds);
  const accepted: string[] = [];
  for (const action of plan.actions) {
    if (!candidateIds.has(action.id)) continue;
    if (!introducesNewError([...accepted, action.id])) accepted.push(action.id);
  }
  return new Set(accepted);
}

/**
 * Deterministic selection set for a quick preset (`null` = all actions selected).
 * - non-destructive: excludes both destructive and downgrade actions.
 * - gear: all artifact / Spell Gem / Nether categories.
 * - creatures-team: all creature / fusion / team-rule categories (the complement of gear).
 * When `context` is provided, the preset is pruned to actions that keep the build legal
 * (never pre-selecting anointment overflow, slot/relic conflicts, or other validation errors).
 */
export function upgradePresetSelection(
  plan: UpgradePlan,
  preset: UpgradePresetId,
  context?: UpgradeLegalityContext,
): Set<string> | null {
  if (preset === 'all') return null;
  if (preset === 'none') return new Set<string>();
  let selected: Set<string>;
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
    selected = new Set(safe);
  } else {
    const categories = preset === 'gear' ? UPGRADE_GEAR_CATEGORIES : UPGRADE_CREATURE_TEAM_CATEGORIES;
    const allowed = new Set<UpgradeCategory>(categories);
    selected = new Set(plan.actions.filter((a) => allowed.has(a.category)).map((a) => a.id));
  }
  return context ? pruneSelectionForLegality(plan, selected, context) : selected;
}

/** Safe default raw selection: non-destructive actions, legality-pruned when context is supplied. */
export function defaultUpgradeSelection(plan: UpgradePlan, context?: UpgradeLegalityContext): Set<string> {
  return upgradePresetSelection(plan, DEFAULT_UPGRADE_PRESET, context) ?? new Set<string>();
}

/** Identify which preset (if any) matches a raw selection (`null` = all actions). */
export function upgradePresetForSelection(
  plan: UpgradePlan,
  rawSelected: ReadonlySet<string> | null | undefined,
  context?: UpgradeLegalityContext,
): UpgradePresetId | null {
  if (rawSelected == null) return 'all';
  for (const preset of UPGRADE_PRESETS) {
    if (preset.id === 'all') continue;
    const candidate = upgradePresetSelection(plan, preset.id, context);
    if (!candidate) continue;
    if (candidate.size !== rawSelected.size) continue;
    let equal = true;
    for (const id of candidate) {
      if (!rawSelected.has(id)) { equal = false; break; }
    }
    if (equal) return preset.id;
  }
  return null;
}

export type UpgradeTargetTab = 'saved' | 'shared' | 'paste';

export interface UpgradeTargetOptionGroup {
  key: 'recent' | 'same-spec' | 'other';
  label: string;
  options: BuildTargetOption[];
}

/** Filter Saved/Shared target options by a free-text query (name, spec or source label). */
export function filterUpgradeTargetOptions(
  options: readonly BuildTargetOption[],
  query: string,
): BuildTargetOption[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...options];
  return options.filter((o) => {
    const haystack = [
      o.target.label,
      o.target.sublabel,
      o.target.kind === 'shared' ? o.target.record.specName ?? '' : '',
    ].join(' ').toLowerCase();
    return q.split(/\s+/).every((part) => haystack.includes(part));
  });
}

/**
 * Group visible options into Recent → Same specialization → Other specialization, preserving input order
 * (same-spec first) inside each group. Recent keys are shown first and never duplicated.
 */
export function groupUpgradeTargetOptions(
  options: readonly BuildTargetOption[],
  query: string,
  recentKeys: readonly string[] = [],
): UpgradeTargetOptionGroup[] {
  const filtered = filterUpgradeTargetOptions(options, query);
  const recentOrder = new Map<string, number>();
  recentKeys.forEach((key, index) => { if (!recentOrder.has(key)) recentOrder.set(key, index); });
  const recent = filtered
    .filter((o) => recentOrder.has(o.target.key))
    .sort((a, b) => (recentOrder.get(a.target.key) ?? 0) - (recentOrder.get(b.target.key) ?? 0));
  const rest = filtered.filter((o) => !recentOrder.has(o.target.key));
  const sameSpec = rest.filter((o) => o.specMatched);
  const other = rest.filter((o) => !o.specMatched);
  const groups: UpgradeTargetOptionGroup[] = [];
  if (recent.length > 0) groups.push({ key: 'recent', label: 'Recent', options: recent });
  if (sameSpec.length > 0) groups.push({ key: 'same-spec', label: 'Same specialization', options: sameSpec });
  if (other.length > 0) {
    groups.push({
      key: 'other',
      label: recent.length > 0 || sameSpec.length > 0 ? 'Other specializations' : 'All builds',
      options: other,
    });
  }
  return groups;
}

const UPGRADE_RECENTS_KEY = 'atlas.upgrade.recents.v1';
const UPGRADE_RECENTS_LIMIT = 6;

interface RecentStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultRecentStorage(): RecentStorage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    // storage can be blocked
  }
  return null;
}

export function readUpgradeRecentKeys(storage: RecentStorage | null = defaultRecentStorage()): string[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(UPGRADE_RECENTS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: string[] = [];
    for (const value of parsed) {
      if (typeof value !== 'string' || !value.trim() || out.includes(value)) continue;
      out.push(value);
      if (out.length >= UPGRADE_RECENTS_LIMIT) break;
    }
    return out;
  } catch {
    return [];
  }
}

/** Move/insert a target key at the front of the persisted recents list and return the new list. */
export function rememberUpgradeTargetKey(
  key: string,
  storage: RecentStorage | null = defaultRecentStorage(),
): string[] {
  const clean = (key ?? '').trim();
  const existing = readUpgradeRecentKeys(storage).filter((k) => k !== clean);
  const next = clean ? [clean, ...existing].slice(0, UPGRADE_RECENTS_LIMIT) : existing;
  if (storage) {
    try {
      storage.setItem(UPGRADE_RECENTS_KEY, JSON.stringify(next));
    } catch {
      // ignore quota/blocked storage
    }
  }
  return next;
}

export type UpgradeSlotFilterId = 'all' | 'slot-1' | 'slot-2' | 'slot-3' | 'slot-4' | 'slot-5' | 'slot-6' | 'team';

export interface UpgradeSlotFilterDef {
  id: UpgradeSlotFilterId;
  label: string;
}

export const UPGRADE_SLOT_FILTERS: readonly UpgradeSlotFilterDef[] = [
  { id: 'all', label: 'All sections' },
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

/** Filter grouped actions by a free-text query (title, detail or category label). */
export function filterUpgradeGroupsByQuery(
  groups: readonly UpgradeActionGroup[],
  query: string,
): UpgradeActionGroup[] {
  const q = query.trim().toLowerCase();
  if (!q) return groups.map((g) => ({ ...g, actions: [...g.actions] }));
  const parts = q.split(/\s+/).filter(Boolean);
  return groups
    .map((g) => ({
      ...g,
      actions: g.actions.filter((a) => {
        const haystack = `${a.title} ${a.detail} ${g.label}`.toLowerCase();
        return parts.every((part) => haystack.includes(part));
      }),
    }))
    .filter((g) => g.actions.length > 0);
}

// ---------------------------------------------------------------------------
// Target-first wizard steps
// ---------------------------------------------------------------------------
export type UpgradeWizardStep = 'target' | 'review' | 'apply';

export const UPGRADE_WIZARD_STEPS: readonly { id: UpgradeWizardStep; label: string }[] = [
  { id: 'target', label: 'Target' },
  { id: 'review', label: 'Review plan' },
  { id: 'apply', label: 'Apply' },
];

export function nextUpgradeWizardStep(step: UpgradeWizardStep): UpgradeWizardStep | null {
  const idx = UPGRADE_WIZARD_STEPS.findIndex((s) => s.id === step);
  return idx >= 0 && idx + 1 < UPGRADE_WIZARD_STEPS.length ? UPGRADE_WIZARD_STEPS[idx + 1].id : null;
}

export function prevUpgradeWizardStep(step: UpgradeWizardStep): UpgradeWizardStep | null {
  const idx = UPGRADE_WIZARD_STEPS.findIndex((s) => s.id === step);
  return idx > 0 ? UPGRADE_WIZARD_STEPS[idx - 1].id : null;
}

/** Effective wizard step: no target stays on Target; an on-target match shows Target unless Apply just ran. */
export function resolveUpgradeWizardStep(
  step: UpgradeWizardStep,
  state: { hasTarget: boolean; onTarget: boolean },
): UpgradeWizardStep {
  if (!state.hasTarget) return 'target';
  if (state.onTarget) return step === 'apply' ? 'apply' : 'target';
  return step;
}

// ---------------------------------------------------------------------------
// Categories, costs & grouping
// ---------------------------------------------------------------------------
export const UPGRADE_CATEGORY_ORDER: UpgradeCategory[] = [
  'specialization', 'perk', 'perk-order', 'ascension', 'anointment',
  'creature', 'personality', 'fusion',
  'artifact-type', 'artifact-tier', 'artifact-extra', 'artifact-stat', 'artifact-trick', 'artifact-trait', 'artifact-spell',
  'gem-spell', 'gem-tier', 'gem-property', 'gem-slots',
  'nether', 'relic', 'card', 'guild',
];

export const UPGRADE_CATEGORY_LABELS: Record<UpgradeCategory, string> = {
  specialization: 'Specialization',
  creature: 'Creatures',
  personality: 'Personality',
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

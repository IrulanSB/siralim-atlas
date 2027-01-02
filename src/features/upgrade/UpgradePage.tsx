import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle, ArrowRight, ArrowUpRight, Check, CheckCircle2, ChevronDown, ClipboardPaste, Copy, FlaskConical,
  Gem, Info, Layers, Scale, Search, Shield, Sparkles, Star, Undo2, X,
} from 'lucide-react';
import { useAppData } from '../../lib/data';
import {
  getTopmostModalDialog, hasOpenMenu, isEscapeKeyEvent,
} from '../../lib/hotkeys';
import { useBuilds } from '../../lib/store';
import { summarizeIssues, validateBuild } from '../../lib/build';
import { applyUpgradeActions, buildUpgradePlan, type UpgradeAction } from '../../lib/progression';
import { sharedBuildsOf, sharedSpecLabel } from '../../lib/sharedBuilds';
import type { Build, DataIndexes } from '../../lib/types';
import { EmptyState, Modal } from '../../components/ui';
import { Chip } from '../../components/obsidian';
import { pickerNavTarget } from '../../lib/pickerKeys';
import { GameIcon } from '../../components/GameIcon';
import {
  CURRENT_BUILD_TARGET_LABEL,
  UPGRADE_SLOT_FILTERS,
  UPGRADE_WIZARD_STEPS,
  actionWarningLabels,
  buildTargetReachedProof,
  currentBuildTargetOption,
  defaultUpgradeSelection,
  excludeSelfUpgradeTargets,
  filterUpgradeGroupsByQuery,
  filterUpgradeGroupsBySlot,
  filterUpgradeTargetOptions,
  finalizeUpgradeBuild,
  groupSelectedCosts,
  groupUpgradeActions,
  groupUpgradeTargetOptions,
  isSelfUpgradeTarget,
  parseUpgradeTargetPaste,
  readUpgradeRecentKeys,
  rememberUpgradeTargetKey,
  resolveTargetState,
  resolveUpgradeSelection,
  resolveUpgradeWizardStep,
  targetCoalesceKey,
  targetKey,
  targetReachedActions,
  targetSpecLabel,
  targetStateFromTargetKey,
  targetStateFromTarget,
  targetUrlKey,
  toggleUpgradeAction,
  uniqueUpgradeName,
  upgradeCopyName,
  upgradeCostChips,
  type UpgradeCostChip as UpgradeCostChipModel,
  type UpgradeSlotFilterId,
  type UpgradeTarget,
  type UpgradeTargetReachedMode,
  type UpgradeTargetState,
  type UpgradeTargetTab,
  type UpgradeWizardStep,
} from './upgradeModel';
import { loadNumbersTicks, resetNumbersTicks, saveNumbersTicks, subscribeNumbersTicks } from '../sim/numbersTicks';
import { NumbersTickMemory } from '../sim/numbersSticky';
import {
  buildUpgradeDiff,
  collectUpgradeDiffChanges,
  diffFieldKeysForAction,
  filterUpgradeDiffSlots,
  groupUpgradeDiffByCost,
  groupUpgradeDiffByKind,
  type UpgradeDiff,
  type UpgradeDiffChange,
  type UpgradeDiffField,
  type UpgradeDiffView,
} from './upgradeDiff';
import { UpgradeImpact, UpgradeReachedSnapshot } from './UpgradeImpact';
import { formatScoreGain, scoreDeltaBetween } from './upgradeNextBest';
import { useUpgradePlanEvidence } from './useUpgradePlanEvidence';
import {
  menuItem, menuSeparator, useContextMenu, useContextMenuDelegation, type ContextMenuEntry,
} from '../../components/ContextMenu';
import { copyTextToClipboard } from '../../lib/submissions';
import { buildForCopy, useAcquisitionCopyPrompt } from '../acquisition/copyPrompt';
import './upgrade.css';

/** Compress "cost is not modeled" notes into short tokens for a single muted line. */
export function compactUnmodeledCosts(notes: readonly string[] | undefined): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of notes ?? []) {
    if (typeof raw !== 'string') continue;
    const text = raw
      .trim()
      .replace(/\s+(?:costs?\s+)?(?:\([^)]*\)\s*)?(?:is|are)\s+not modeled\.?$/i, '')
      .replace(/\s+costs?\s+are\s+not\s+modeled\.?$/i, '')
      .trim();
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(text);
  }
  return out;
}

function costIcon(key: string, size = 12): ReactNode {
  switch (key) {
    case 'brimstone':
      return <GameIcon kind="resource" id="brimstone" size={size} label="Brimstone" />;
    case 'piety':
      return <Sparkles size={size} aria-hidden="true" />;
    case 'perkPoints':
      return <Star size={size} aria-hidden="true" />;
    case 'cardCopies':
      return <Copy size={size} aria-hidden="true" />;
    case 'guildRanks':
      return <Shield size={size} aria-hidden="true" />;
    case 'netherRarity':
      return <Gem size={size} aria-hidden="true" />;
    default:
      return <Sparkles size={size} aria-hidden="true" />;
  }
}

function costShortLabel(key: string): string {
  switch (key) {
    case 'brimstone': return 'Brimstone';
    case 'piety': return 'Piety';
    case 'perkPoints': return 'pts';
    case 'cardCopies': return 'copies';
    case 'guildRanks': return 'ranks';
    case 'netherRarity': return 'rarity';
    default: return 'cost';
  }
}

function groupIcon(category: string): ReactNode {
  switch (category) {
    case 'perk-order':
    case 'relic':
    case 'artifact-tier':
    case 'artifact-extra':
      return <Layers size={11} aria-hidden="true" />;
    case 'card':
      return <Copy size={11} aria-hidden="true" />;
    case 'guild':
      return <Shield size={11} aria-hidden="true" />;
    case 'gem-spell':
    case 'gem-tier':
    case 'gem-property':
    case 'gem-slots':
    case 'nether':
      return <Gem size={11} aria-hidden="true" />;
    case 'anointment':
    case 'ascension':
      return <Star size={11} aria-hidden="true" />;
    default:
      return <Sparkles size={11} aria-hidden="true" />;
  }
}

function ArrowLeftIcon() {
  return <ArrowRight size={14} aria-hidden="true" style={{ transform: 'rotate(180deg)' }} />;
}

/** Shared display metadata for an upgrade action (perk actions show the perk name + rank pill). */
function actionDisplayMeta(action: UpgradeAction, index: DataIndexes) {
  const fromRank = typeof action.from === 'number' ? action.from : null;
  const toRank = typeof action.to === 'number' ? action.to : null;
  const isPerk = action.category === 'perk' && fromRank != null && toRank != null;
  const perkId = isPerk && action.path.startsWith('perkRanks.') ? action.path.slice('perkRanks.'.length) : null;
  const perk = perkId ? index.perkById.get(perkId) ?? null : null;
  return {
    title: isPerk ? perk?.name ?? action.title : action.title,
    isPerk,
    fromRank,
    toRank,
    perk,
  };
}

interface ApplyNotice {
  text: string;
  undoable: boolean;
}

interface AppliedProof {
  targetKey: string;
  actions: number;
  diff: UpgradeDiff;
  changes: UpgradeDiffChange[];
}

interface PastePreviewState {
  error: string | null;
  target: UpgradeTarget | null;
  spec: string;
  legalErrors: number;
  legalWarnings: number;
  changes: number;
  slots: number;
  actions: number;
  sourceFormat: string | null;
  playbookPreset: string | null;
}

/**
 * Upgrade workspace embedded as the seventh Numbers sub-tab. NumbersPage owns the workspace nav,
 * build lookup and URL state (`?tab=upgrade&target=<stable key>`); this keeps the `.upgrade-page`
 * wrapper, the Target → Review plan → Apply wizard and the destructive-confirm modal.
 */
export function UpgradeWorkspace({
  build, targetKey: urlTargetKey = null, onTargetKeyChange, initialStep,
}: {
  build: Build;
  /** URL-persisted target key (`saved:<id>` / `shared:<id>`). */
  targetKey?: string | null;
  onTargetKeyChange?: (key: string | null) => void;
  /** Optional explicit starting step (tests); defaults to Review plan when a target key is present. */
  initialStep?: UpgradeWizardStep;
}) {
  const { data, index } = useAppData();
  const { builds, updateBuild, importBuild, undoBuild, canUndo } = useBuilds();
  const navigate = useNavigate();
  const copyPrompt = useAcquisitionCopyPrompt();

  const sharedBuilds = useMemo(() => sharedBuildsOf(data), [data]);
  const spec = build.specializationId ? index.specById.get(build.specializationId) ?? null : null;

  const [targetState, setTargetState] = useState<UpgradeTargetState | null>(() => targetStateFromTargetKey(urlTargetKey));
  const [wizardStep, setWizardStep] = useState<UpgradeWizardStep>(() => (
    initialStep ?? (urlTargetKey ? 'plan' : 'target')
  ));
  const [targetPickerOpen, setTargetPickerOpen] = useState(false);
  const [targetTab, setTargetTab] = useState<UpgradeTargetTab>('saved');
  const [targetQuery, setTargetQuery] = useState('');
  const [targetActiveKey, setTargetActiveKey] = useState<string | null>(null);
  const [recentKeys, setRecentKeys] = useState<string[]>(() => readUpgradeRecentKeys());
  const [pasteInput, setPasteInput] = useState('');
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [costPopOpen, setCostPopOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);
  const targetTriggerRef = useRef<HTMLButtonElement>(null);
  const pickerWasOpenRef = useRef(false);
  const costPopRef = useRef<HTMLDivElement>(null);

  const [rawSelected, setRawSelected] = useState<Set<string> | null | undefined>(undefined);
  const [applyErrors, setApplyErrors] = useState<string[]>([]);
  const [pendingApply, setPendingApply] = useState(false);
  const [applyNotice, setApplyNotice] = useState<ApplyNotice | null>(null);
  const [slotFilter, setSlotFilter] = useState<UpgradeSlotFilterId>('all');
  const [actionQuery, setActionQuery] = useState('');
  const [changesOnly, setChangesOnly] = useState(true);
  const [diffView, setDiffView] = useState<UpgradeDiffView>('slot');
  const [expandedDiffGroups, setExpandedDiffGroups] = useState<Set<string>>(new Set());
  /** null = default (first visible action group expanded); Set = explicit user state. */
  const [expandedGroups, setExpandedGroups] = useState<Set<string> | null>(null);
  const [appliedProof, setAppliedProof] = useState<AppliedProof | null>(null);
  const [reachedDiffOpen, setReachedDiffOpen] = useState(false);
  const [copyStatus, setCopyStatus] = useState('');

  const resolvedTarget: UpgradeTarget | null = useMemo(
    () => resolveTargetState(targetState, builds, data),
    [targetState, builds, data],
  );
  const target: UpgradeTarget | null = useMemo(
    () => (resolvedTarget && isSelfUpgradeTarget(resolvedTarget, build.id) ? null : resolvedTarget),
    [resolvedTarget, build.id],
  );

  const plan = useMemo(
    () => (target ? buildUpgradePlan(build, target.build, data, index) : null),
    [build, target, data, index],
  );
  const diff = useMemo(
    () => (target ? buildUpgradeDiff(build, target.build, data, index) : null),
    [build, target, data, index],
  );
  const planKey = plan && target ? `${targetKey(target)}|${plan.fromFingerprint}|${plan.targetFingerprint}` : 'none';

  // Restore the remembered Upgrade action selection for this build + target (local-only store).
  const lastPlanKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (lastPlanKeyRef.current === planKey) return;
    lastPlanKeyRef.current = planKey;
    const curKey = target ? targetKey(target) : null;
    const ticks = loadNumbersTicks(build.id);
    let restored: Set<string> | null | undefined;
    if (ticks && 'upgradeSelected' in ticks && (ticks.upgradeTargetKey ?? null) === curKey) {
      if (ticks.upgradeSelected === null) restored = null;
      else if (Array.isArray(ticks.upgradeSelected)) {
        const valid = new Set((plan?.actions ?? []).map((a) => a.id));
        restored = new Set(ticks.upgradeSelected.filter((id) => valid.has(id)));
      }
    }
    setRawSelected(restored);
    setApplyErrors([]);
    setPendingApply(false);
  }, [planKey, build.id, target, plan]);

  useEffect(() => {
    setSlotFilter('all');
    setActionQuery('');
    setChangesOnly(true);
    setDiffView('slot');
    setExpandedDiffGroups(new Set());
    setExpandedGroups(null);
    setAppliedProof(null);
    setReachedDiffOpen(false);
  }, [target ? targetKey(target) : 'none']);

  // Keep the internal target state in sync with external URL changes (reload / back-forward / share).
  const urlKey = urlTargetKey ?? null;
  const lastUrlKeyRef = useRef<string | null>(urlKey);
  useEffect(() => {
    if (lastUrlKeyRef.current === urlKey) return;
    lastUrlKeyRef.current = urlKey;
    if (urlKey === targetUrlKey(target)) return;
    const next = targetStateFromTargetKey(urlKey);
    setTargetState(next);
    setWizardStep(next ? 'plan' : 'target');
    setTargetPickerOpen(false);
    setPasteError(null);
    setApplyErrors([]);
    setApplyNotice(null);
    setAppliedProof(null);
    setReachedDiffOpen(false);
  }, [urlKey, target]);

  // Invalid/missing URL target keys (or self targets) clear safely instead of resolving to a bogus target.
  useEffect(() => {
    if (!urlKey || target) return;
    const desired = targetStateFromTargetKey(urlKey);
    if (desired) {
      const currentKey = targetState
        ? targetState.kind === 'saved'
          ? `saved:${targetState.buildId}`
          : targetState.kind === 'shared'
            ? `shared:${targetState.recordId}`
            : null
        : null;
      // Wait for the URL-sync effect above to adopt a restorable key (e.g. browser Back/Forward).
      if (currentKey !== urlKey) return;
    }
    setTargetState(null);
    onTargetKeyChange?.(null);
  }, [urlKey, target, targetState, onTargetKeyChange]);

  useEffect(() => {
    if (!targetPickerOpen) return;
    const onPointer = (ev: PointerEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(ev.target as Node)) setTargetPickerOpen(false);
    };
    const onKey = (ev: KeyboardEvent) => {
      if (isEscapeKeyEvent(ev) && !hasOpenMenu() && !getTopmostModalDialog()) setTargetPickerOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [targetPickerOpen]);

  // Return focus to the target trigger when the picker closes via Esc/selection (focus lost
  // from the unmounted panel), but never steal focus from another control the user clicked.
  useEffect(() => {
    const wasOpen = pickerWasOpenRef.current;
    pickerWasOpenRef.current = targetPickerOpen;
    if (!wasOpen || targetPickerOpen) return undefined;
    const timer = window.setTimeout(() => {
      const active = document.activeElement;
      const lost = active == null || active === document.body
        || (active instanceof HTMLElement && !document.documentElement.contains(active));
      if (lost) targetTriggerRef.current?.focus({ preventScroll: true });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [targetPickerOpen]);

  useEffect(() => {
    if (!costPopOpen) return;
    const onPointer = (ev: PointerEvent) => {
      if (costPopRef.current && !costPopRef.current.contains(ev.target as Node)) setCostPopOpen(false);
    };
    const onKey = (ev: KeyboardEvent) => {
      if (isEscapeKeyEvent(ev) && !hasOpenMenu() && !getTopmostModalDialog()) setCostPopOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [costPopOpen]);

  // Legality context keeps preset/default selections from pre-selecting actions that would make
  // the applied build invalid (e.g. anointment-cap overflow when removals are excluded).
  const selectionContext = useMemo(
    () => (target ? { current: build, target: target.build, data, index } : undefined),
    [target, build, data, index],
  );
  const defaultSelectionRaw = useMemo(
    () => (plan ? defaultUpgradeSelection(plan, selectionContext) : null),
    [plan, selectionContext],
  );
  const effectiveRawSelection = rawSelected === undefined ? defaultSelectionRaw : rawSelected;
  const selection = useMemo(
    () => (plan ? resolveUpgradeSelection(plan, effectiveRawSelection) : null),
    [plan, effectiveRawSelection],
  );
  const preview = useMemo(() => {
    if (!plan || !target || !selection) return null;
    return applyUpgradeActions(build, target.build, plan, selection.effectiveIds, data, index);
  }, [build, target, plan, selection, data, index]);

  const isOnTarget = !!target && !!plan && plan.summary.empty;
  const showPlan = !!target && !!plan && !!selection && !isOnTarget;
  const effectiveStep = resolveUpgradeWizardStep(wizardStep, { hasTarget: !!target, onTarget: isOnTarget });
  const needImpact = showPlan && effectiveStep === 'plan';
  const previewBuildForEvidence = needImpact && preview ? (preview.ok ? preview.build : build) : null;

  // Evidence + bounded next-best scoring run asynchronously off-render (worker / cooperative fallback);
  // the plan step paints immediately with lean Simulated computing placeholders.
  const {
    currentEvidence,
    previewEvidence,
    targetEvidence,
    impactComputing,
    nextBest,
    nextBestComputing,
    nextBestProgress,
    nextBestSelection,
    actionGains,
  } = useUpgradePlanEvidence({
    enabled: needImpact && !!plan && !!target,
    build,
    previewBuild: previewBuildForEvidence,
    targetBuild: target?.build ?? null,
    plan,
    data,
    index,
    limit: 3,
  });

  const previewScoreGain = useMemo(
    () => (needImpact && !(preview && !preview.ok) && !impactComputing
      ? scoreDeltaBetween(currentEvidence, previewEvidence)
      : null),
    [needImpact, preview, impactComputing, currentEvidence, previewEvidence],
  );
  const actionById = useMemo(() => new Map((plan?.actions ?? []).map((a) => [a.id, a])), [plan]);

  const targetIssues = useMemo(
    () => (target ? validateBuild(target.build, data, index) : []),
    [target, data, index],
  );
  const targetValidation = useMemo(() => (target ? summarizeIssues(targetIssues) : null), [target, targetIssues]);
  const targetErrors = useMemo(() => targetIssues.filter((i) => i.severity === 'error'), [targetIssues]);
  const targetSpec = target ? targetSpecLabel(target, index) : '';

  const savedRows = useMemo(() => {
    const specId = build.specializationId;
    const rows = builds.map((b) => ({
      target: { kind: 'saved', key: `saved:${b.id}`, build: b, label: b.name || 'Untitled build', sublabel: 'Saved build' } as UpgradeTarget,
      specMatched: !!specId && b.specializationId === specId,
    }));
    return [...rows.filter((r) => r.specMatched), ...rows.filter((r) => !r.specMatched)];
  }, [builds, build.specializationId]);
  const savedOptions = useMemo(() => excludeSelfUpgradeTargets(savedRows, build.id), [savedRows, build.id]);
  const savedSelfOption = useMemo(() => currentBuildTargetOption(build), [build]);
  const savedSelfVisible = useMemo(
    () => targetTab === 'saved' && filterUpgradeTargetOptions([savedSelfOption], targetQuery).length > 0,
    [savedSelfOption, targetTab, targetQuery],
  );

  const sharedOptions = useMemo(() => {
    const specId = build.specializationId;
    const rows = sharedBuilds.map((record) => ({
      record,
      target: {
        kind: 'shared', key: `shared:${record.id}`, record,
        build: record.build ?? build,
        label: record.name || record.buildName || 'Shared build',
        sublabel: `Shared build · ${record.specName || (record.anySpec ? 'Any specialization' : 'Unknown specialization')}`,
      } as UpgradeTarget,
      matched: !!specId && record.build?.specializationId === specId,
      specLabel: sharedSpecLabel(record),
    }));
    return [...rows.filter((r) => r.matched), ...rows.filter((r) => !r.matched)];
  }, [sharedBuilds, build]);

  const savedOptionGroups = useMemo(
    () => groupUpgradeTargetOptions(savedOptions, targetQuery, recentKeys),
    [savedOptions, targetQuery, recentKeys],
  );
  const sharedOptionGroups = useMemo(
    () => groupUpgradeTargetOptions(
      sharedOptions.map((o) => ({ target: o.target, specMatched: o.matched })),
      targetQuery,
      recentKeys,
    ),
    [sharedOptions, targetQuery, recentKeys],
  );

  const pastePreview = useMemo<PastePreviewState | null>(() => {
    if (!pasteInput.trim()) return null;
    const parsed = parseUpgradeTargetPaste(pasteInput, data, index);
    if (!parsed.target) {
      return {
        error: parsed.error ?? 'Could not read that build.', target: null, spec: '',
        legalErrors: 0, legalWarnings: 0, changes: 0, slots: 0, actions: 0,
        sourceFormat: parsed.sourceFormat ?? null, playbookPreset: null,
      };
    }
    const pastedBuild = parsed.target.build;
    const pastedPlan = buildUpgradePlan(build, pastedBuild, data, index);
    const pastedDiff = buildUpgradeDiff(build, pastedBuild, data, index);
    const pastedIssues = summarizeIssues(validateBuild(pastedBuild, data, index));
    return {
      error: null,
      target: parsed.target,
      spec: targetSpecLabel(parsed.target, index),
      legalErrors: pastedIssues.error,
      legalWarnings: pastedIssues.warning,
      changes: pastedDiff.changed,
      slots: pastedDiff.slotsChanged,
      actions: pastedPlan.actions.length,
      sourceFormat: parsed.sourceFormat ?? null,
      playbookPreset: parsed.playbookConfig?.preset ?? null,
    };
  }, [pasteInput, build, data, index]);

  const groups = useMemo(() => (plan ? groupUpgradeActions(plan.actions) : []), [plan]);
  const filteredGroups = useMemo(() => filterUpgradeGroupsBySlot(groups, slotFilter), [groups, slotFilter]);
  const visibleGroups = useMemo(() => filterUpgradeGroupsByQuery(filteredGroups, actionQuery), [filteredGroups, actionQuery]);
  const filteredActionCount = useMemo(
    () => visibleGroups.reduce((sum, g) => sum + g.actions.length, 0),
    [visibleGroups],
  );
  const unpricedPlanCount = useMemo(
    () => (plan ? plan.actions.filter((a) => (a.cost.unmodeled ?? []).some((n) => typeof n === 'string' && n.trim())).length : 0),
    [plan],
  );
  const diffSlots = useMemo(
    () => (diff ? filterUpgradeDiffSlots(diff.slots, slotFilter, false) : []),
    [diff, slotFilter],
  );
  const diffKindGroups = useMemo(
    () => (diff ? groupUpgradeDiffByKind(diffSlots) : []),
    [diff, diffSlots],
  );
  const diffCostGroups = useMemo(
    () => (diff && plan ? groupUpgradeDiffByCost(diffSlots, plan.actions) : []),
    [diff, diffSlots, plan],
  );
  const selectedAffectedKeys = useMemo(
    () => new Set(selection ? selection.actions.flatMap((a) => diffFieldKeysForAction(a)) : []),
    [selection],
  );

  const unmodeledFull = plan?.summary.cost.unmodeled ?? [];
  const unmodeledShort = compactUnmodeledCosts(unmodeledFull);
  const selectedUnmodeled = selection?.summary.cost.unmodeled ?? [];
  const selectedUnmodeledShort = compactUnmodeledCosts(selectedUnmodeled);
  const costChips = selection ? upgradeCostChips(selection.summary.cost) : [];

  const selectTarget = (picked: UpgradeTarget) => {
    if (isSelfUpgradeTarget(picked, build.id)) return;
    let next: UpgradeTargetState;
    if (picked.kind === 'saved') next = { kind: 'saved', buildId: picked.build.id };
    else if (picked.kind === 'shared') next = { kind: 'shared', recordId: picked.record.id };
    else next = { kind: 'pasted', build: picked.build };
    setTargetState(next);
    setWizardStep('target');
    onTargetKeyChange?.(targetUrlKey(picked));
    setRecentKeys(rememberUpgradeTargetKey(picked.key));
    setTargetPickerOpen(false);
    setTargetQuery('');
    setApplyErrors([]);
    setApplyNotice(null);
    setAppliedProof(null);
    setReachedDiffOpen(false);
    setPasteError(null);
  };

  const handlePasteFile = async (file: File | null | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      setPasteInput(text);
      setPasteError(null);
    } catch {
      setPasteError('Could not read that file.');
    }
  };

  const handlePasteLoad = () => {
    const parsed = parseUpgradeTargetPaste(pasteInput, data, index);
    if (!parsed.target) {
      setPasteError(parsed.error ?? 'Could not read that build.');
      return;
    }
    setPasteError(null);
    setPasteInput('');
    setTargetPickerOpen(false);
    setTargetState(targetStateFromTarget(parsed.target));
    setWizardStep('target');
    onTargetKeyChange?.(targetUrlKey(parsed.target));
    setRecentKeys(rememberUpgradeTargetKey(parsed.target.key));
    setApplyErrors([]);
    setApplyNotice(null);
    setAppliedProof(null);
    setReachedDiffOpen(false);
  };

  const applyRawSelection = (next: Set<string> | null) => {
    setRawSelected(next);
    setApplyErrors([]);
    if (target) {
      saveNumbersTicks(build.id, {
        upgradeSelected: next === null ? null : [...next],
        upgradeTargetKey: targetKey(target),
      });
    }
  };

  const toggleAction = (actionId: string) => {
    if (!plan) return;
    const next = toggleUpgradeAction(plan, rawSelected === undefined ? defaultSelectionRaw : rawSelected, actionId);
    applyRawSelection(next);
  };

  /** Per-group All/None helper (every action remains its own tick; no plan presets). */
  const setGroupSelection = (category: string, on: boolean) => {
    if (!plan || !selection) return;
    const nextSet = new Set(selection.effectiveIds);
    for (const action of plan.actions) {
      if (action.category !== category) continue;
      if (on) nextSet.add(action.id);
      else nextSet.delete(action.id);
    }
    const allSelected = plan.actions.every((a) => nextSet.has(a.id));
    applyRawSelection(allSelected ? null : nextSet);
  };

  // Reset ticks from the Observatory rail (or anywhere) restores the default Upgrade selection.
  useEffect(() => subscribeNumbersTicks(build.id, (change) => {
    if (!change.reset) return;
    setRawSelected(undefined);
    setApplyErrors([]);
    setPendingApply(false);
  }), [build.id]);

  const defaultExpandedGroups = useMemo(
    () => new Set(visibleGroups.length > 0 ? [visibleGroups[0].category] : []),
    [visibleGroups],
  );
  const effectiveExpandedGroups = expandedGroups ?? defaultExpandedGroups;
  const toggleGroup = (category: string) => {
    setExpandedGroups((cur) => {
      const base = cur ?? defaultExpandedGroups;
      const next = new Set(base);
      if (next.has(category)) next.delete(category);
      else next.add(category);
      return next;
    });
  };

  const toggleDiffGroup = (groupKey: string) => {
    setExpandedDiffGroups((cur) => {
      const next = new Set(cur);
      if (next.has(groupKey)) next.delete(groupKey);
      else next.add(groupKey);
      return next;
    });
  };

  const doApply = (ids: string[]) => {
    if (!plan || !target) return;
    const result = applyUpgradeActions(build, target.build, plan, ids, data, index);
    if (!result.ok) {
      setApplyErrors(result.errors);
      setPendingApply(false);
      return;
    }
    const next = finalizeUpgradeBuild(result, target);
    const appliedDiff = buildUpgradeDiff(build, result.build, data, index);
    const appliedChanges = collectUpgradeDiffChanges(appliedDiff);
    updateBuild(build.id, () => next, { coalesceKey: targetCoalesceKey(target) });
    setPendingApply(false);
    setApplyErrors([]);
    setWizardStep('plan');
    const count = result.appliedActionIds.length;
    setApplyNotice({
      text: `Applied ${count} action${count === 1 ? '' : 's'}${result.exact ? ' — now on target.' : ' — partially upgraded.'}`,
      undoable: true,
    });
    setReachedDiffOpen(false);
    setAppliedProof(result.exact && count > 0 ? {
      targetKey: targetKey(target),
      actions: count,
      diff: appliedDiff,
      changes: appliedChanges,
    } : null);
  };

  const requestApply = () => {
    if (!plan || !target || !selection) return;
    setApplyErrors([]);
    if (selection.actions.length === 0) return;
    if (selection.summary.requiresConfirmation) {
      setPendingApply(true);
      return;
    }
    doApply(selection.effectiveIds);
  };

  const saveAsNew = () => {
    if (!plan || !target || !selection) return;
    setApplyErrors([]);
    const result = applyUpgradeActions(build, target.build, plan, selection.effectiveIds, data, index);
    if (!result.ok) {
      setApplyErrors(result.errors);
      return;
    }
    const next = finalizeUpgradeBuild(result, target);
    const hasChanges = !plan.summary.empty && selection.effectiveIds.length > 0;
    const name = uniqueUpgradeName(builds.map((b) => b.name), upgradeCopyName(build.name, target, hasChanges));
    copyPrompt.requestCopy(next, (choice) => {
      const created = importBuild({ ...buildForCopy(next, choice), name });
      setApplyNotice(null);
      navigate(`/build/${created.id}`);
    });
  };

  const handleUndo = () => {
    undoBuild(build.id);
    setApplyErrors([]);
    setApplyNotice({ text: 'Last upgrade undone.', undoable: false });
    setAppliedProof(null);
    setReachedDiffOpen(false);
  };

  const pendingSelection = pendingApply && plan ? selection : null;
  const selectedCount = selection?.actions.length ?? 0;
  const totalCount = plan?.actions.length ?? 0;
  const destructiveCount = selection?.destructiveActions.length ?? 0;
  const planDestructiveCount = plan?.actions.filter((a) => a.destructive).length ?? 0;
  const targetSourceLabel = target ? (target.kind === 'saved' ? 'Saved' : target.kind === 'shared' ? 'Shared' : 'Pasted') : '';
  const activeFilterLabel = UPGRADE_SLOT_FILTERS.find((f) => f.id === slotFilter)?.label ?? 'All sections';
  const pasteErrorMessage = pasteError ?? (pasteInput.trim() && pastePreview && !pastePreview.target ? pastePreview.error : null);
  const pastePreviewTarget = pastePreview?.target ?? null;
  const targetKeyValue = target ? targetKey(target) : '';
  const matchedAppliedProof = appliedProof && targetKeyValue && appliedProof.targetKey === targetKeyValue ? appliedProof : null;
  const reachedMode: UpgradeTargetReachedMode = matchedAppliedProof ? 'reached' : 'already';
  const reachedProof = target && isOnTarget && diff
    ? buildTargetReachedProof({ target, mode: reachedMode, sectionCount: diff.slots.length })
    : null;
  const reachedActions = useMemo(() => targetReachedActions(build.id), [build.id]);
  const bannerShowsViewChanges = !!(applyNotice?.undoable && matchedAppliedProof && matchedAppliedProof.changes.length > 0);
  const showTargetBarUndo = canUndo(build.id) && !applyNotice?.undoable;
  const reachedDiffSlots = useMemo(() => {
    if (!matchedAppliedProof) return [];
    return matchedAppliedProof.diff.slots
      .map((slot) => ({ slot, fields: slot.fields.filter((field) => field.status !== 'unchanged') }))
      .filter((group) => group.fields.length > 0);
  }, [matchedAppliedProof]);
  const actionGroupKeys = useMemo(() => visibleGroups.map((g) => g.category), [visibleGroups]);
  const allActionGroupsCollapsed = actionGroupKeys.length > 0 && actionGroupKeys.every((key) => !effectiveExpandedGroups.has(key));
  const toggleAllActionGroups = () => {
    setExpandedGroups(allActionGroupsCollapsed ? new Set(actionGroupKeys) : new Set());
  };

  const renderGainChip = (gain: number | null | undefined) => {
    if (gain === undefined) return null;
    if (gain == null) {
      return <span className="up-gain-chip is-na" aria-label="Simulated score gain unavailable">—</span>;
    }
    const text = formatScoreGain(gain);
    return (
      <span
        className={`up-gain-chip${gain > 0 ? ' is-up' : gain < 0 ? ' is-down' : ' is-flat'}`}
        aria-label={`Simulated score gain ${text}`}
        data-sim="true"
      >
        {text}
      </span>
    );
  };

  const renderCostChips = (chips: readonly UpgradeCostChipModel[], className = 'up-nb-cost') => chips.map((chip) => (
    <span className={className} key={chip.key}>
      {costIcon(chip.key, 11)}
      <strong>{chip.text}</strong>
      <span>{costShortLabel(chip.key)}</span>
    </span>
  ));

  const renderActionRow = (action: UpgradeAction) => {
    if (!plan || !selection) return null;
    const checked = selection.effectiveSet.has(action.id);
    const isAuto = checked && effectiveRawSelection != null && !effectiveRawSelection.has(action.id);
    const actionIndex = plan.actions.findIndex((a) => a.id === action.id);
    const inputId = `upgrade-act-${actionIndex}`;
    const costChipsForAction = upgradeCostChips(action.cost);
    const unpriced = action.cost.unmodeled ?? [];
    const warnings = actionWarningLabels(action);
    const { isPerk, fromRank, toRank, perk, title } = actionDisplayMeta(action, index);
    const gain = actionGains.get(action.id);
    return (
      <li
        className={`upgrade-action${checked ? ' is-checked' : ''}${action.destructive ? ' is-destructive' : ''}${action.downgrade ? ' is-downgrade' : ''}`}
        key={action.id}
        tabIndex={0}
        data-action-id={action.id}
        data-category={action.category}
        data-slot={typeof action.slotIndex === 'number' ? `slot-${action.slotIndex + 1}` : 'team'}
        data-checked={checked ? 'true' : 'false'}
      >
        <input
          id={inputId}
          type="checkbox"
          checked={checked}
          onChange={() => toggleAction(action.id)}
          aria-label={`${checked ? 'Uncheck' : 'Check'} ${title}`}
        />
        <label htmlFor={inputId} className="upgrade-action-body">
          <span className="upgrade-action-title-row">
            {isPerk ? (
              <>
                <span className="upgrade-action-title">{title}</span>
                <span className="up-rank-pill">
                  <span>{fromRank}</span>
                  <ArrowRight size={9} aria-hidden="true" />
                  <span>{toRank}</span>
                </span>
              </>
            ) : (
              <span className="upgrade-action-title">{action.title}</span>
            )}
          </span>
          {isPerk ? (
            <span className="upgrade-action-detail">
              Rank {fromRank} → {toRank}
              {perk ? ` · ${perk.costPerRank} point${perk.costPerRank === 1 ? '' : 's'} per rank` : ''}
            </span>
          ) : (
            <span className="upgrade-action-detail">{action.detail}</span>
          )}
          {isPerk && perk?.text && <span className="upgrade-action-effect">{perk.text}</span>}
          {action.requires.length > 0 && (
            <span className="upgrade-action-requires">
              Requires: {action.requires.map((rid) => plan.actions.find((a) => a.id === rid)?.title ?? rid).join(' · ')}
            </span>
          )}
        </label>
        <span className="upgrade-action-meta">
          {costChipsForAction.length > 0 && (
            <span className="upgrade-action-cost-pill">
              {costChipsForAction.map((chip) => (
                <span className="upgrade-action-chip" key={chip.key}>
                  {costIcon(chip.key, 11)}
                  <strong>{chip.text}</strong>
                  <span>{costShortLabel(chip.key)}</span>
                </span>
              ))}
            </span>
          )}
          {unpriced.length > 0 && (
            <span className="upgrade-badge upgrade-badge-unpriced">
              unpriced
              {unpriced.length > 0 ? <span className="sr-only"> — {unpriced.join(', ')}</span> : null}
            </span>
          )}
          {gain !== undefined && renderGainChip(gain)}
          {isAuto && (
            <span className="upgrade-badge upgrade-badge-auto">
              Prerequisite · auto
              <span className="sr-only"> — auto-selected because another selected action requires it</span>
            </span>
          )}
          {warnings.map((warning) => (
            <span
              className={`upgrade-badge ${action.destructive && warning === 'Replaces/removes content' ? 'upgrade-badge-destructive' : 'upgrade-badge-downgrade'}`}
              key={warning}
            >
              {warning}
            </span>
          ))}
        </span>
      </li>
    );
  };

  const renderDiffField = (field: UpgradeDiffField, slotLabel?: string) => {
    const affected = field.status !== 'unchanged' && selectedAffectedKeys.has(field.key);
    return (
      <div
        className={`up-diff-field is-${field.status}${affected ? ' is-affected' : ''}`}
        key={`${slotLabel ?? ''}:${field.key}`}
        data-field-key={field.key}
        data-status={field.status}
        data-affected={affected ? 'true' : 'false'}
        aria-label={`${slotLabel ? `${slotLabel} · ` : ''}${field.label}: ${field.from ?? '—'} → ${field.to ?? '—'}`}
      >
        {slotLabel && <span className="up-diff-slot-tag">{slotLabel}</span>}
        <span className="up-diff-label">{field.label}</span>
        <span className="up-diff-values">
          <span className="up-diff-from">{field.from ?? '—'}</span>
          <ArrowRight size={10} aria-hidden="true" />
          <span className="up-diff-to">{field.to ?? '—'}</span>
        </span>
      </div>
    );
  };

  const diffSlotGroups = diffSlots
    .map((slot) => ({
      slot,
      fields: changesOnly ? slot.fields.filter((f) => f.status !== 'unchanged') : slot.fields,
    }))
    .filter((g) => g.fields.length > 0);
  const diffKindViewGroups = diffKindGroups
    .map((group) => ({
      ...group,
      visibleEntries: changesOnly
        ? group.entries.filter((entry) => entry.field.status !== 'unchanged')
        : group.entries,
    }))
    .filter((group) => group.visibleEntries.length > 0);
  const diffCostViewGroups = diffCostGroups.map((group) => ({
    ...group,
    visibleEntries: changesOnly
      ? group.entries.filter((entry) => entry.field.status !== 'unchanged')
      : group.entries,
  })).filter((group) => group.visibleEntries.length > 0);
  const targetOptionGroups = targetTab === 'saved' ? savedOptionGroups : sharedOptionGroups;
  const targetNavItems = useMemo((): { key: string; target: UpgradeTarget }[] => {
    const navGroups = targetTab === 'saved' ? savedOptionGroups : targetTab === 'shared' ? sharedOptionGroups : [];
    const out: { key: string; target: UpgradeTarget }[] = [];
    for (const g of navGroups) {
      for (const o of g.options) out.push({ key: (o as { target: UpgradeTarget }).target.key, target: (o as { target: UpgradeTarget }).target });
    }
    return out;
  }, [targetTab, savedOptionGroups, sharedOptionGroups]);
  const targetActiveIndex = Math.max(0, targetNavItems.findIndex((i) => i.key === targetActiveKey));
  const activeTargetItem = targetNavItems.find((i) => i.key === targetActiveKey) ?? targetNavItems[targetActiveIndex] ?? null;
  const targetOptionDomId = (key: string) => `up-target-opt-${key.replace(/[^a-z0-9_-]/gi, '-')}`;

  // Reset the keyboard cursor when the panel opens or the target list changes.
  useEffect(() => {
    if (!targetPickerOpen) return;
    const selKey = target?.key ?? null;
    if (selKey && targetNavItems.some((i) => i.key === selKey)) {
      setTargetActiveKey(selKey);
      return;
    }
    setTargetActiveKey((prev) => (prev && targetNavItems.some((i) => i.key === prev) ? prev : targetNavItems[0]?.key ?? null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetPickerOpen, targetTab, targetQuery, targetNavItems]);

  const moveTargetActive = (key: string, fromIndex?: number): string | null => {
    if (targetNavItems.length === 0) return null;
    const next = pickerNavTarget(key, fromIndex ?? targetActiveIndex, targetNavItems.length);
    if (next == null) return null;
    const item = targetNavItems[next];
    if (!item) return null;
    setTargetActiveKey(item.key);
    return item.key;
  };

  const onTargetSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.defaultPrevented || e.nativeEvent.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      moveTargetActive(e.key);
      return;
    }
    if (e.key === 'Enter') {
      if (e.repeat) return;
      e.preventDefault();
      if (activeTargetItem) selectTarget(activeTargetItem.target);
    }
  };

  const onTargetListKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.defaultPrevented || e.nativeEvent.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
    const focused = e.target instanceof HTMLElement ? e.target.closest<HTMLElement>('.up-target-option[data-target-key]') : null;
    const curKey = focused?.getAttribute('data-target-key') ?? activeTargetItem?.key ?? null;
    const curIdx = Math.max(0, targetNavItems.findIndex((i) => i.key === curKey));
    const nextKey = moveTargetActive(e.key, curIdx);
    if (!nextKey) return;
    e.preventDefault();
    const el = e.currentTarget.querySelector<HTMLElement>(`.up-target-option[data-target-key="${nextKey.replace(/"/g, '\\"')}"]`);
    el?.focus();
  };

  const copyText = (text: string, what: string) => {
    const value = text.trim();
    if (!value) return;
    void copyTextToClipboard(value).then((ok) => {
      setCopyStatus(ok ? `Copied ${what}` : `Clipboard unavailable for ${what}`);
    });
  };

  // Shared ContextMenu on Upgrade action rows (right-click / Shift+F10 / touch long-press).
  const actionMenu = useContextMenu();
  const actionMenuHandlers = useContextMenuDelegation(actionMenu, (targetNode) => {
    if (targetNode.closest('input[type="search"], input[type="text"], input[type="file"], textarea, select')) return null;
    const row = targetNode.closest<HTMLElement>('.upgrade-action[data-action-id]');
    if (!row || !plan || !selection) return null;
    const actionId = row.dataset.actionId;
    const action = actionId ? actionById.get(actionId) : undefined;
    if (!action) return null;
    const checked = selection.effectiveSet.has(action.id);
    const category = action.category;
    const group = groups.find((g) => g.category === category);
    const groupLabel = group?.label ?? category;
    const groupActions = plan.actions.filter((a) => a.category === category);
    const groupSelectedCount = groupActions.filter((a) => selection.effectiveSet.has(a.id)).length;
    const collapsed = !effectiveExpandedGroups.has(category);
    const meta = actionDisplayMeta(action, index);
    const items: ContextMenuEntry[] = [
      menuItem('toggle-action', checked ? 'Uncheck action' : 'Check action', () => toggleAction(action.id), {
        icon: checked ? <X size={12} aria-hidden="true" /> : <Check size={12} aria-hidden="true" />,
      }),
      menuItem('toggle-group', collapsed ? `Expand ${groupLabel}` : `Collapse ${groupLabel}`, () => toggleGroup(category), {
        icon: <ChevronDown size={12} aria-hidden="true" />,
      }),
      menuItem('group-all', `Select all ${groupLabel}`, () => setGroupSelection(category, true), {
        icon: <Check size={12} aria-hidden="true" />, disabled: groupSelectedCount === groupActions.length,
      }),
      menuItem('group-none', `Clear ${groupLabel} ticks`, () => setGroupSelection(category, false), {
        icon: <X size={12} aria-hidden="true" />, disabled: groupSelectedCount === 0,
      }),
      menuSeparator('copy'),
      menuItem('copy-action-name', 'Copy action name', () => copyText(meta.title, 'action name'), {
        icon: <Copy size={12} aria-hidden="true" />,
      }),
    ];
    return { items, label: `${meta.title} actions`, anchor: row };
  });

  const revealActionInChanges = (actionId: string, category: string) => {
    setSlotFilter('all');
    setActionQuery('');
    setExpandedGroups((cur) => {
      const base = cur ?? defaultExpandedGroups;
      const next = new Set(base);
      next.add(category);
      return next;
    });
    setTimeout(() => {
      const rows = document.querySelectorAll<HTMLElement>('.upgrade-action[data-action-id]');
      for (const row of rows) {
        if (row.dataset.actionId === actionId) {
          row.scrollIntoView({ block: 'nearest' });
          row.focus({ preventScroll: true });
          break;
        }
      }
    }, 0);
  };

  // Shared ContextMenu on Next best tick rows.
  const nextBestMenu = useContextMenu();
  const nextBestMenuHandlers = useContextMenuDelegation(nextBestMenu, (targetNode) => {
    const row = targetNode.closest<HTMLElement>('.up-nb-row[data-action-id]');
    if (!row || !selection) return null;
    const actionId = row.dataset.actionId;
    const action = actionId ? actionById.get(actionId) : undefined;
    if (!action) return null;
    const checked = selection.effectiveSet.has(action.id);
    const meta = actionDisplayMeta(action, index);
    const items: ContextMenuEntry[] = [
      menuItem('toggle-action', checked ? 'Uncheck action' : 'Check action', () => toggleAction(action.id), {
        icon: checked ? <X size={12} aria-hidden="true" /> : <Check size={12} aria-hidden="true" />,
      }),
      menuItem('reveal-action', 'Reveal in Changes', () => revealActionInChanges(action.id, action.category), {
        icon: <Search size={12} aria-hidden="true" />,
      }),
      menuSeparator('copy'),
      menuItem('copy-action-name', 'Copy action name', () => copyText(meta.title, 'action name'), {
        icon: <Copy size={12} aria-hidden="true" />,
      }),
    ];
    return { items, label: `${meta.title} next best actions`, anchor: row };
  });

  // Shared ContextMenu on target picker rows (search/paste inputs stay native).
  const targetMenu = useContextMenu();
  const targetMenuHandlers = useContextMenuDelegation(targetMenu, (targetNode) => {
    if (targetNode.closest('input, textarea, select, label')) return null;
    const row = targetNode.closest<HTMLElement>('.up-target-option[data-target-key]');
    if (!row) return null;
    if (row.hasAttribute('disabled') || row.getAttribute('aria-disabled') === 'true') return null;
    const key = row.dataset.targetKey;
    const item = key ? targetNavItems.find((i) => i.key === key) : null;
    const optionTarget = item?.target;
    if (!optionTarget) return null;
    const selected = target?.key === optionTarget.key;
    const specText = targetSpecLabel(optionTarget, index);
    const items: ContextMenuEntry[] = [
      menuItem('use-target', selected ? 'Target selected' : 'Use as target', () => selectTarget(optionTarget), {
        icon: <Check size={12} aria-hidden="true" />, disabled: selected,
      }),
      menuSeparator('copy'),
      menuItem('copy-target-name', 'Copy target name', () => copyText(optionTarget.label, 'target name'), {
        icon: <Copy size={12} aria-hidden="true" />,
      }),
      menuItem('copy-target-spec', 'Copy target spec', () => copyText(specText, 'target spec'), {
        icon: <Copy size={12} aria-hidden="true" />, disabled: !specText,
      }),
    ];
    return { items, label: `${optionTarget.label} target actions`, anchor: row };
  });

  /* ------------------------------------------------------------------------
   * Wizard render helpers (not hooks; safe to define after all state/memos)
   * ------------------------------------------------------------------------ */

  const stepIndex = UPGRADE_WIZARD_STEPS.findIndex((s) => s.id === effectiveStep);
  const canPlanSteps = !!target && !isOnTarget;
  const goStep = (step: UpgradeWizardStep) => {
    if (step !== 'target' && !canPlanSteps) return;
    setWizardStep(step);
  };

  const renderStepIndicator = () => (
    <nav className="up-wiz-steps" aria-label="Upgrade steps" data-testid="upgrade-wizard-steps">
      {UPGRADE_WIZARD_STEPS.map((step, i) => {
        const isOn = effectiveStep === step.id;
        const isDone = i < stepIndex;
        const disabled = step.id !== 'target' && !canPlanSteps;
        return (
          <Fragment key={step.id}>
            {i > 0 && <span className={`up-wiz-line${i <= stepIndex ? ' is-done' : ''}`} aria-hidden="true" />}
            <button
              type="button"
              className={`up-wiz-step${isOn ? ' is-on' : ''}${isDone ? ' is-done' : ''}`}
              aria-current={isOn ? 'step' : undefined}
              aria-label={`Step ${i + 1}: ${step.label}${isDone ? ' (done)' : ''}`}
              disabled={disabled}
              data-step={step.id}
              onClick={() => goStep(step.id)}
            >
              <i aria-hidden="true">{isDone ? <Check size={10} /> : i + 1}</i>
              <span>{step.label}</span>
            </button>
          </Fragment>
        );
      })}
    </nav>
  );

  const renderNotices = () => (
    <>
      {applyNotice && (
        <div className="upgrade-banner upgrade-banner-ok up-applied-banner" role="status" data-testid="applied-banner">
          <CheckCircle2 size={14} aria-hidden="true" />
          <span className="up-applied-text">{applyNotice.text}</span>
          <div className="up-applied-actions">
            {applyNotice.undoable && (
              <button
                type="button"
                className="btn btn-sm btn-gold upgrade-notice-undo"
                onClick={handleUndo}
                disabled={!canUndo(build.id)}
              >
                <Undo2 size={11} aria-hidden="true" /> Undo
              </button>
            )}
            {bannerShowsViewChanges && (
              <button
                type="button"
                className="link-btn upgrade-notice-view"
                aria-expanded={reachedDiffOpen}
                onClick={() => setReachedDiffOpen((open) => !open)}
                data-testid="applied-view-changes"
              >
                {reachedDiffOpen ? 'Hide what changed' : 'View what changed'}
              </button>
            )}
            <button
              type="button"
              className="upgrade-banner-dismiss"
              onClick={() => setApplyNotice(null)}
              aria-label="Dismiss notice"
            >
              <X size={11} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
      {applyErrors.length > 0 && (
        <div className="upgrade-error-banner" role="alert">
          <AlertTriangle size={13} aria-hidden="true" />
          <div>
            <strong>Apply blocked — validation errors</strong>
            <ul>
              {applyErrors.map((err, i) => <li key={i}>{err}</li>)}
            </ul>
          </div>
        </div>
      )}
    </>
  );

  const renderReachedPanel = () => {
    if (!isOnTarget || !target || !reachedProof) return null;
    return (
      <section
        className="upgrade-panel upgrade-target-reached"
        role="status"
        aria-label="Target reached"
        data-testid="on-target-panel"
        data-reached-mode={reachedMode}
      >
        <div className="up-reached-head">
          <CheckCircle2 size={18} aria-hidden="true" />
          <div className="up-reached-main">
            <h2 data-testid="target-reached-headline">{reachedProof.headline}</h2>
            <div className="up-reached-meta" data-testid="target-reached-proof">
              <span className={`up-source-badge is-${target.kind}`}>{targetSourceLabel}</span>
              <Chip className="up-spec-chip">{targetSpec}</Chip>
              {targetValidation && (targetValidation.error > 0 ? (
                <Chip tone="danger" className="up-chip">{targetValidation.error} error{targetValidation.error === 1 ? '' : 's'}</Chip>
              ) : (
                <Chip tone="success" className="up-chip">
                  <Check size={10} aria-hidden="true" /> Legal
                </Chip>
              ))}
              <span className="up-reached-proof-line">{reachedProof.proofLine}</span>
            </div>
          </div>
        </div>
        <UpgradeReachedSnapshot build={build} data={data} index={index} />
        <div className="up-reached-actions" role="group" aria-label="Next steps">
          {reachedActions.map((action) => (
            action.to ? (
              <Link
                key={action.id}
                to={action.to}
                className={`btn btn-sm ${action.primary ? 'btn-primary' : 'btn-ghost'} up-reached-action${action.primary ? ' is-primary' : ''}`}
                data-testid={`target-reached-${action.id}`}
              >
                {action.id === 'optimize' && <FlaskConical size={12} aria-hidden="true" />}
                {action.id === 'compare' && <Scale size={12} aria-hidden="true" />}
                {action.label}
              </Link>
            ) : (
              <button
                key={action.id}
                type="button"
                className="btn btn-sm btn-ghost up-reached-action"
                data-testid={`target-reached-${action.id}`}
                onClick={() => {
                  if (action.id === 'choose-target') {
                    setWizardStep('target');
                    setTargetPickerOpen(true);
                    setPasteError(null);
                  } else if (action.id === 'save-new') {
                    saveAsNew();
                  }
                }}
              >
                {action.id === 'choose-target' && <ChevronDown size={12} aria-hidden="true" />}
                {action.id === 'save-new' && <Copy size={12} aria-hidden="true" />}
                {action.label}
              </button>
            )
          ))}
        </div>
        {matchedAppliedProof && matchedAppliedProof.changes.length > 0 && (
          <div className="up-reached-proof">
            {!bannerShowsViewChanges && (
              <button
                type="button"
                className="link-btn up-reached-toggle"
                aria-expanded={reachedDiffOpen}
                onClick={() => setReachedDiffOpen((open) => !open)}
                data-testid="reached-view-changes"
              >
                {reachedDiffOpen ? 'Hide what changed' : 'View what changed'}
              </button>
            )}
            {reachedDiffOpen && (
              <div className="up-reached-diff" data-testid="reached-diff">
                <div className="up-reached-diff-summary">
                  <strong>{matchedAppliedProof.changes.length}</strong> changed field{matchedAppliedProof.changes.length === 1 ? '' : 's'} ·{' '}
                  <strong>{matchedAppliedProof.actions}</strong> action{matchedAppliedProof.actions === 1 ? '' : 's'} applied
                </div>
                {reachedDiffSlots.map(({ slot, fields }) => (
                  <section className="up-reached-slot" key={slot.key}>
                    <div className="up-reached-slot-head">
                      <span>{slot.label}</span>
                      <span>{fields.length} change{fields.length === 1 ? '' : 's'}</span>
                    </div>
                    <div className="up-reached-slot-fields">
                      {fields.map((field) => renderDiffField(field, slot.label))}
                    </div>
                  </section>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    );
  };

  const renderLockedTarget = () => {
    if (!target) return null;
    return (
      <div className="up-wiz-locked" data-testid="upgrade-locked-target">
        <Check size={13} aria-hidden="true" />
        <span className={`up-source-badge is-${target.kind}`}>{targetSourceLabel}</span>
        <span className="up-wiz-locked-main">
          <strong className="up-wiz-locked-name">{target.label}</strong>
          <span className="up-wiz-locked-spec">{targetSpec}</span>
        </span>
        {targetValidation && (targetValidation.error > 0 ? (
          <Chip tone="danger" className="up-chip">{targetValidation.error} error{targetValidation.error === 1 ? '' : 's'}</Chip>
        ) : (
          <Chip tone="success" className="up-chip">
            <Check size={10} aria-hidden="true" /> Legal
          </Chip>
        ))}
        <span className="up-wiz-locked-count">
          <strong>{diff?.changed ?? 0}</strong> changes
        </span>
        <button type="button" className="link-btn up-wiz-change-target" onClick={() => setWizardStep('target')}>
          Change target
        </button>
      </div>
    );
  };

  const renderTargetBar = () => (
    <section className="up-target-bar" aria-label="Upgrade target selection">
      <div className="up-target-bar-main">
        <div className="up-target-picker" ref={pickerRef}>
          <button
            ref={targetTriggerRef}
            type="button"
            className={`up-target-trigger${targetPickerOpen ? ' is-open' : ''}${target ? ' has-target' : ''}`}
            role="combobox"
            aria-expanded={targetPickerOpen}
            aria-controls="up-target-panel"
            aria-haspopup="listbox"
            aria-label="Upgrade target"
            onClick={() => {
              setTargetPickerOpen((open) => !open);
              setPasteError(null);
            }}
            data-testid="upgrade-target-combobox"
          >
            <span className="up-field-label">Target</span>
            {target && <span className={`up-source-badge is-${target.kind}`}>{targetSourceLabel}</span>}
            <span className="up-trigger-label">{target ? target.label : 'Choose target…'}</span>
            {target && <span className="up-trigger-spec">{targetSpec}</span>}
            <ChevronDown size={12} aria-hidden="true" />
          </button>
          {targetPickerOpen && (
            <div className="up-target-panel" id="up-target-panel" data-testid="upgrade-target-panel">
              <div className="up-target-tabs" role="tablist" aria-label="Target source">
                {([
                  { id: 'saved' as const, label: `Saved (${savedOptions.length})` },
                  { id: 'shared' as const, label: `Shared (${sharedOptions.length})` },
                  { id: 'paste' as const, label: 'Paste' },
                ]).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={targetTab === tab.id}
                    className={`up-target-tab${targetTab === tab.id ? ' is-active' : ''}`}
                    onClick={() => {
                      setTargetTab(tab.id);
                      setPasteError(null);
                    }}
                    data-testid={tab.id === 'paste' ? 'upgrade-paste-toggle' : undefined}
                  >
                    {tab.id === 'paste' && <ClipboardPaste size={11} aria-hidden="true" />}
                    {tab.label}
                  </button>
                ))}
              </div>
              {targetTab !== 'paste' ? (
                <>
                  <label className="up-target-search">
                    <Search size={12} aria-hidden="true" />
                    <input
                      type="search"
                      role="combobox"
                      aria-expanded="true"
                      aria-controls="up-target-listbox"
                      aria-autocomplete="list"
                      aria-activedescendant={activeTargetItem ? targetOptionDomId(activeTargetItem.key) : undefined}
                      value={targetQuery}
                      onChange={(e) => setTargetQuery(e.target.value)}
                      onKeyDown={onTargetSearchKeyDown}
                      placeholder={`Search ${targetTab} builds…`}
                      aria-label={`Search ${targetTab} builds`}
                      autoFocus
                    />
                    {targetQuery && (
                      <button type="button" className="up-target-search-clear" onClick={() => setTargetQuery('')} aria-label="Clear search">
                        <X size={11} aria-hidden="true" />
                      </button>
                    )}
                  </label>
                  {targetTab === 'shared' && sharedOptions.length === 0 ? (
                    <div className="up-target-empty" data-testid="upgrade-shared-empty">
                      <strong>No approved Shared builds yet.</strong>
                      <span>Paste a share code or link instead.</span>
                    </div>
                  ) : (
                    <div
                      className={`up-target-list${targetTab === 'saved' ? ' is-saved' : ' is-shared'}`}
                      id="up-target-listbox"
                      role="listbox"
                      aria-label={`${targetTab} build targets`}
                      onContextMenu={targetMenuHandlers.onContextMenu}
                      onPointerDown={targetMenuHandlers.onPointerDown}
                      onClickCapture={targetMenuHandlers.onClickCapture}
                      onKeyDown={(e) => {
                        targetMenuHandlers.onKeyDown(e);
                        if (!e.defaultPrevented) onTargetListKeyDown(e);
                      }}
                    >
                      {targetTab === 'saved' && savedSelfVisible && (
                        <button
                          type="button"
                          role="option"
                          aria-selected={false}
                          aria-disabled="true"
                          disabled
                          className="up-target-option is-current"
                          data-testid="upgrade-current-target"
                          data-target-key={savedSelfOption.target.key}
                        >
                          <span className="up-target-option-main">
                            <strong>{savedSelfOption.target.label}</strong>
                            <span className="up-target-option-spec">{targetSpecLabel(savedSelfOption.target, index)}</span>
                          </span>
                          <span className="up-target-cue is-current">{CURRENT_BUILD_TARGET_LABEL}</span>
                        </button>
                      )}
                      {targetOptionGroups.length === 0 ? (
                        <div className="up-target-empty">
                          <span>
                            {targetTab === 'saved' && savedSelfVisible
                              ? (targetQuery ? `No other saved builds match “${targetQuery}”.` : 'No other saved builds yet.')
                              : `No ${targetTab} builds match “${targetQuery}”.`}
                          </span>
                        </div>
                      ) : targetOptionGroups.map((group) => (
                        <div className="up-target-group" key={group.key} role="group" aria-label={group.label}>
                          <div className="up-target-group-label">{group.label}</div>
                          {group.options.map(({ target: optionTarget, specMatched }) => {
                            const selected = target?.key === optionTarget.key;
                            const active = activeTargetItem?.key === optionTarget.key;
                            const optionSpec = targetSpecLabel(optionTarget, index);
                            return (
                              <button
                                key={optionTarget.key}
                                id={targetOptionDomId(optionTarget.key)}
                                type="button"
                                role="option"
                                aria-selected={selected}
                                className={`up-target-option${selected ? ' is-selected' : ''}${active ? ' is-active' : ''}`}
                                onMouseEnter={() => setTargetActiveKey(optionTarget.key)}
                                onClick={() => selectTarget(optionTarget)}
                                data-target-key={optionTarget.key}
                                data-active={active ? 'true' : undefined}
                              >
                                <span className="up-target-option-main">
                                  <strong>{optionTarget.label}</strong>
                                  <span className="up-target-option-spec">{optionSpec}</span>
                                </span>
                                {specMatched && <span className="up-target-cue">Same spec</span>}
                                {selected && <Check size={11} aria-hidden="true" />}
                              </button>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <div className="up-paste-pane" data-testid="upgrade-paste-pane">
                  <div className="up-paste-row">
                    <input
                      className={`obs-field obs-field-sm up-paste-input${pasteErrorMessage ? ' is-invalid' : ''}`}
                      aria-label="Paste share code, import link, or Playbook bundle"
                      placeholder="Share code, link, or .playbook.json"
                      value={pasteInput}
                      onChange={(e) => {
                        setPasteInput(e.target.value);
                        if (pasteError) setPasteError(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && pastePreviewTarget && !e.nativeEvent.isComposing && !e.repeat) {
                          e.preventDefault();
                          handlePasteLoad();
                        }
                      }}
                      aria-invalid={pasteErrorMessage ? true : undefined}
                      data-testid="upgrade-paste-input"
                      autoFocus
                    />
                    <button
                      type="button"
                      className="btn btn-sm btn-primary up-paste-load"
                      onClick={handlePasteLoad}
                      disabled={!pastePreviewTarget}
                      data-testid="upgrade-paste-load"
                    >
                      Load target
                    </button>
                  </div>
                  <label className="up-paste-file">
                    <input
                      type="file"
                      accept=".playbook.json,application/json"
                      onChange={(e) => {
                        void handlePasteFile(e.target.files?.[0]);
                        e.currentTarget.value = '';
                      }}
                      data-testid="upgrade-paste-file"
                    />
                    <span>Or choose a .playbook.json file</span>
                  </label>
                  {pasteErrorMessage && (
                    <div className="up-paste-error" role="alert" data-testid="upgrade-paste-error">
                      <AlertTriangle size={12} aria-hidden="true" /> {pasteErrorMessage}
                    </div>
                  )}
                  {pastePreview?.target && (
                    <div className="up-paste-preview" data-testid="upgrade-paste-preview" role="status">
                      <div className="up-paste-preview-head">
                        <strong>{pastePreview.target.label}</strong>
                        <Chip className="up-spec-chip">{pastePreview.spec}</Chip>
                        {pastePreview.sourceFormat === 'playbook-json' && (
                          <span className="up-paste-format">Playbook bundle{pastePreview.playbookPreset ? ` · ${pastePreview.playbookPreset}` : ''}</span>
                        )}
                      </div>
                      <div className="up-paste-preview-meta">
                        {pastePreview.legalErrors > 0 ? (
                          <Chip tone="danger" className="up-chip">{pastePreview.legalErrors} error{pastePreview.legalErrors === 1 ? '' : 's'}</Chip>
                        ) : (
                          <Chip tone="success" className="up-chip">
                            <Check size={10} aria-hidden="true" /> Legal{pastePreview.legalWarnings > 0 ? ` · ${pastePreview.legalWarnings} warning${pastePreview.legalWarnings === 1 ? '' : 's'}` : ''}
                          </Chip>
                        )}
                        <span><strong>{pastePreview.changes}</strong> changes · <strong>{pastePreview.slots}</strong> slot{pastePreview.slots === 1 ? '' : 's'}</span>
                        <span><strong>{pastePreview.actions}</strong> action{pastePreview.actions === 1 ? '' : 's'}</span>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
        {showTargetBarUndo && (
          <button
            type="button"
            className="btn btn-sm btn-ghost up-undo-btn"
            onClick={handleUndo}
            aria-label="Undo — undo the last change to this build"
            data-testid="target-bar-undo"
          >
            <Undo2 size={12} aria-hidden="true" /> Undo
          </button>
        )}
      </div>
    </section>
  );

  const renderTargetLegality = () => (
    target && targetErrors.length > 0 ? (
      <div className="upgrade-banner upgrade-banner-danger up-target-invalid" role="alert" data-testid="target-legality-warning">
        <AlertTriangle size={13} aria-hidden="true" />
        <span>
          <strong>Target legality:</strong> {targetErrors.length} error{targetErrors.length === 1 ? '' : 's'} — {targetErrors[0]?.message}
          {targetErrors.length > 1 ? ` (+${targetErrors.length - 1} more)` : ''}
        </span>
        <span className="up-target-invalid-more">
          {targetErrors.length > 1 ? <span className="sr-only">Errors: {targetErrors.map((e) => e.message).join('; ')}</span> : null}
        </span>
      </div>
    ) : null
  );

  const renderTargetSummary = () => {
    if (!target) return null;
    return (
      <section className="up-target-summary" data-target-kind={target.kind} aria-label="Selected target summary">
        <div className="up-target-summary-main">
          <span className={`up-source-badge is-${target.kind}`}>{targetSourceLabel}</span>
          <h2>{target.label}</h2>
          <Chip className="up-spec-chip">{targetSpec}</Chip>
          {targetValidation && (targetValidation.error > 0 ? (
            <Chip tone="danger" className="up-chip">{targetValidation.error} error{targetValidation.error === 1 ? '' : 's'}</Chip>
          ) : (
            <Chip tone="success" className="up-chip">
              <Check size={10} aria-hidden="true" /> Legal
              {targetValidation && targetValidation.warning > 0 ? <span className="sr-only"> — {targetValidation.warning} warning{targetValidation.warning === 1 ? '' : 's'}</span> : null}
            </Chip>
          ))}
        </div>
        <div className="up-target-summary-meta">
          <span className="up-target-counts" data-testid="target-counts">
            <strong>{diff?.changed ?? 0}</strong> changes · <strong>{diff?.slotsChanged ?? 0}</strong> slot{(diff?.slotsChanged ?? 0) === 1 ? '' : 's'}
          </span>
          {unmodeledShort.length > 0 && (
            <details className="up-unmodeled-details">
              <summary>
                <Info size={11} aria-hidden="true" /> Unmodeled: {unmodeledShort.length}
              </summary>
              <div className="up-unmodeled-body">
                {unmodeledShort.map((note, i) => <div key={i}>{note}</div>)}
              </div>
            </details>
          )}
        </div>
      </section>
    );
  };

  const renderSelectionMeta = () => (
    <div className="up-sticky-selection">
      <span className="up-selected-count" data-testid="selected-count">
        <strong>{selectedCount}</strong> of <strong>{totalCount}</strong> actions selected
      </span>
      {selection && selection.autoIds.length > 0 && (
        <span className="up-auto-count">
          {selection.autoIds.length} auto
          <span className="sr-only"> prerequisites auto-selected by the current selection</span>
        </span>
      )}
      {destructiveCount > 0 && (
        <span className="up-sticky-destructive">
          <AlertTriangle size={11} aria-hidden="true" /> {destructiveCount} destructive
          <span className="sr-only"> action{destructiveCount === 1 ? '' : 's'} included — confirmation required</span>
        </span>
      )}
      {preview && !preview.ok && (
        <span className="up-sticky-invalid">
          <AlertTriangle size={11} aria-hidden="true" /> {preview.errors.length} error{preview.errors.length === 1 ? '' : 's'}
          <span className="sr-only">: {preview.errors.join('; ')}</span>
        </span>
      )}
    </div>
  );

  const renderCostPop = () => (
    <>
      <div className="up-cost-pop" ref={costPopRef}>
        <button
          type="button"
          className="up-cost-toggle"
          aria-expanded={costPopOpen}
          onClick={() => setCostPopOpen((open) => !open)}
        >
          <Sparkles size={12} aria-hidden="true" /> Costs
        </button>
        <div className={`up-sticky-costs${costPopOpen ? ' is-open' : ''}`} aria-label="Selected cost totals">
          {costChips.length === 0 ? (
            <span className="up-no-cost">No modeled cost</span>
          ) : costChips.map((chip) => (
            <span className="up-cost-chip" key={chip.key} data-cost-key={chip.key}>
              {costIcon(chip.key, 12)}
              <strong>{chip.text}</strong>
              <span>{costShortLabel(chip.key)}</span>
              <span className="sr-only"> {chip.label}</span>
            </span>
          ))}
          {selectedUnmodeledShort.length > 0 && (
            <span className="up-mobile-unpriced">Unpriced: {selectedUnmodeledShort.join(' · ')}</span>
          )}
        </div>
      </div>
      {selectedUnmodeledShort.length > 0 && (
        <details className="up-unmodeled-pop">
          <summary className="up-unpriced-chip">
            <Info size={11} aria-hidden="true" /> {selectedUnmodeledShort.length} unpriced
          </summary>
          <div className="up-unmodeled-pop-body">
            {selectedUnmodeledShort.map((note, i) => <div key={i}>{note}</div>)}
          </div>
        </details>
      )}
    </>
  );

  const renderSimulatedGain = () => (
    previewScoreGain != null ? (
      <span className="up-wiz-gain">
        <span className="up-sim-tag">Simulated</span> {formatScoreGain(previewScoreGain)}
      </span>
    ) : impactComputing ? (
      <span className="up-wiz-gain" data-testid="upgrade-gain-computing">
        <span className="up-sim-tag">Simulated</span> computing…
      </span>
    ) : (
      <span className="up-wiz-gain"><span className="up-sim-tag">Simulated</span></span>
    )
  );

  const renderTargetStep = () => (
    <div className="up-wiz-step-panel up-wiz-target-step" data-testid="upgrade-step-target">
      {renderTargetBar()}
      {renderTargetLegality()}
      {renderNotices()}
      {!target ? (
        <section className="upgrade-panel upgrade-empty obs-panel" aria-label="Choose an upgrade target">
          <EmptyState icon={<ArrowUpRight size={20} aria-hidden="true" />} title="Choose a target">
            Pick a build.
          </EmptyState>
        </section>
      ) : isOnTarget ? (
        renderReachedPanel()
      ) : (
        <>
          {renderTargetSummary()}
          {showPlan && plan && selection && (
            <div className="up-wiz-target-next">
              <span className="sim-muted">
                {totalCount} action{totalCount === 1 ? '' : 's'} to plan · {diff?.changed ?? 0} changed field{diff?.changed === 1 ? '' : 's'} · next: tick actions, review impact, apply
              </span>
              <button
                type="button"
                className="btn btn-sm btn-primary up-wiz-next"
                onClick={() => setWizardStep('plan')}
                data-testid="upgrade-next-plan"
              >
                Next: Plan &amp; Apply <ArrowRight size={12} aria-hidden="true" />
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );

  const renderNextBest = () => {
    const nbSelection = nextBest?.selection ?? nextBestSelection;
    const nbCapped = !!nbSelection && nbSelection.capped;
    const nbProgress = nextBestProgress;
    const progressText = nbProgress
      ? `evaluating ${nbProgress.done}/${nbProgress.total}`
      : 'computing…';
    return (
      <section
        className="up-wiz-nextbest obs-panel"
        aria-label="Next best upgrades"
        data-testid="upgrade-next-best"
        onContextMenu={nextBestMenuHandlers.onContextMenu}
        onPointerDown={nextBestMenuHandlers.onPointerDown}
        onClickCapture={nextBestMenuHandlers.onClickCapture}
        onKeyDown={nextBestMenuHandlers.onKeyDown}
      >
        <div className="up-wiz-nextbest-head">
          <span className="up-wiz-nextbest-title">Next best upgrades</span>
          <span className="up-wiz-nextbest-meta">
            <span className="up-sim-tag">Simulated</span> score gain
            {nextBestComputing
              ? <span className="up-nb-progress" data-testid="upgrade-next-best-progress"> · {progressText}</span>
              : nbSelection && nextBest
                ? (
                  <span className="up-nb-scope" data-testid="upgrade-next-best-scope-inline">
                    {' '}· {nbCapped
                      ? `${nbSelection.candidateIds.length} of ${nbSelection.eligibleCount} eligible scored`
                      : `${nbSelection.candidateIds.length} scored`}
                  </span>
                )
                : null}
          </span>
        </div>
        {nextBestComputing ? (
          <div className="up-wiz-nextbest-computing" role="status" data-testid="upgrade-next-best-computing" aria-label="Simulated score gain computing">
            <div className="up-nb-row is-skeleton" aria-hidden="true">
              <span className="up-skel-block is-rank" />
              <span className="up-skel-block is-name" />
              <span className="up-skel-block is-chip" />
            </div>
            <div className="up-nb-row is-skeleton" aria-hidden="true">
              <span className="up-skel-block is-rank" />
              <span className="up-skel-block is-name" />
              <span className="up-skel-block is-chip" />
            </div>
            <div className="up-nb-row is-skeleton" aria-hidden="true">
              <span className="up-skel-block is-rank" />
              <span className="up-skel-block is-name" />
              <span className="up-skel-block is-chip" />
            </div>
            <div className="up-wiz-nextbest-empty">
              <span className="up-sim-tag">Simulated</span> · computing…{nbProgress ? ` (${nbProgress.done}/${nbProgress.total})` : ''}
            </div>
          </div>
        ) : nextBest && nextBest.items.length > 0 ? (
          <ol className="up-wiz-nextbest-list">
            {nextBest.items.map((item, idx) => {
              const action = actionById.get(item.actionId);
              if (!action) return null;
              const meta = actionDisplayMeta(action, index);
              return (
                <li
                  className={`up-nb-row${idx === 0 ? ' is-top' : ''}${selection?.effectiveSet.has(item.actionId) ? ' is-checked' : ''}`}
                  key={item.actionId}
                  data-action-id={item.actionId}
                  tabIndex={0}
                >
                  <input
                    type="checkbox"
                    className="up-nb-check"
                    checked={!!selection && selection.effectiveSet.has(item.actionId)}
                    onChange={() => toggleAction(item.actionId)}
                    aria-label={`${selection?.effectiveSet.has(item.actionId) ? 'Uncheck' : 'Check'} next best: ${meta.title}`}
                    data-proxy-action={item.actionId}
                  />
                  <span className="up-nb-rank">{idx + 1}</span>
                  <span className="up-nb-main">
                    <span className="up-nb-name">{meta.title}</span>
                    {meta.isPerk && meta.fromRank != null && meta.toRank != null && (
                      <span className="up-rank-pill">
                        <span>{meta.fromRank}</span>
                        <ArrowRight size={9} aria-hidden="true" />
                        <span>{meta.toRank}</span>
                      </span>
                    )}
                  </span>
                  <span className="up-nb-costs">
                    {renderCostChips(item.costChips)}
                    {item.unpricedCount > 0 && <span className="upgrade-badge upgrade-badge-unpriced">unpriced</span>}
                  </span>
                  {renderGainChip(item.gain)}
                </li>
              );
            })}
          </ol>
        ) : (
          <div className="up-wiz-nextbest-empty" role="status">
            {nextBest && nextBest.available
              ? (nbCapped && nbSelection
                ? `No positive simulated score gain among the ${nbSelection.candidateIds.length} of ${nbSelection.eligibleCount} eligible actions scored.`
                : 'No positive simulated score gain actions.')
              : 'Simulated score gain unavailable.'}
          </div>
        )}
        {!nextBestComputing && nextBest && nbCapped && nbSelection && nextBest.items.length > 0 && (
          <p className="up-wiz-nextbest-scope" data-testid="upgrade-next-best-scope">
            Bounded scan · top {nbSelection.candidateIds.length} of {nbSelection.eligibleCount} eligible actions scored (plan has {nbSelection.totalActions} actions).
          </p>
        )}
      </section>
    );
  };

  const renderChanges = () => {
    if (!plan || !selection) return null;
    return (
      <section
        className="up-changes obs-panel"
        aria-label="Upgrade actions"
        data-testid="upgrade-changes"
        onContextMenu={actionMenuHandlers.onContextMenu}
        onPointerDown={actionMenuHandlers.onPointerDown}
        onClickCapture={actionMenuHandlers.onClickCapture}
        onKeyDown={actionMenuHandlers.onKeyDown}
      >
        <div className="up-section-head">
          <h2 className="up-section-title">Changes</h2>
          <span className="up-section-count">
            {filteredActionCount} action{filteredActionCount === 1 ? '' : 's'}
            {slotFilter !== 'all' ? ` of ${plan.actions.length} · ${activeFilterLabel}` : ''}
          </span>
          <span className="up-sec-sim">
            <span className="up-sim-tag">Simulated</span> gain{nextBestComputing ? ' · computing…' : ''}
          </span>
          {visibleGroups.length > 0 && (
            <div className="up-section-controls">
              <button
                type="button"
                className="link-btn up-groups-toggle"
                onClick={toggleAllActionGroups}
                data-testid="action-groups-toggle"
              >
                {allActionGroupsCollapsed ? 'Expand all' : 'Collapse all'}
              </button>
            </div>
          )}
        </div>
        <div className="up-changes-toolbar">
          <label className="up-action-search">
            <Search size={12} aria-hidden="true" />
            <input
              type="search"
              value={actionQuery}
              onChange={(e) => setActionQuery(e.target.value)}
              placeholder="Search actions…"
              aria-label="Search upgrade actions"
              autoComplete="off"
              spellCheck={false}
            />
            {actionQuery && (
              <button type="button" className="up-action-search-clear" onClick={() => setActionQuery('')} aria-label="Clear action search">
                <X size={11} aria-hidden="true" />
              </button>
            )}
          </label>
          {unpricedPlanCount > 0 && (
            <span className="up-wiz-unpriced" aria-label={`${unpricedPlanCount} action${unpricedPlanCount === 1 ? '' : 's'} with unmodeled costs`}>
              {unpricedPlanCount} unpriced
            </span>
          )}
          <div className="up-slot-chips up-section-filter" role="group" aria-label="Filter actions by section">
            {UPGRADE_SLOT_FILTERS.map((filter) => (
              <button
                key={filter.id}
                type="button"
                className={`up-slot-chip${slotFilter === filter.id ? ' is-active' : ''}`}
                aria-pressed={slotFilter === filter.id}
                data-action-slot-filter={filter.id}
                onClick={() => setSlotFilter(filter.id)}
              >
                {filter.label}
              </button>
            ))}
          </div>
        </div>

        <div className="upgrade-alerts">
          {preview && (
            <div className={`upgrade-preview-line${preview.ok ? '' : ' is-error'}`} role="status">
              <span className="up-prev-text">
                <span className={`up-prev-check${preview.ok ? ' is-ok' : ' is-bad'}`} aria-hidden="true">
                  {preview.ok ? <Check size={10} /> : <AlertTriangle size={10} />}
                </span>
                Preview: {preview.exact ? 'matches target' : 'partial upgrade'} · legality{' '}
                <strong className={preview.ok ? 'up-prev-ok' : 'up-prev-bad'}>
                  {preview.ok
                    ? `OK${preview.warnings.length > 0 ? ` · ${preview.warnings.length} warning${preview.warnings.length === 1 ? '' : 's'}` : ''}`
                    : `${preview.errors.length} error${preview.errors.length === 1 ? '' : 's'}`}
                </strong>
              </span>
            </div>
          )}
        </div>

        {preview && !preview.ok && applyErrors.length === 0 && (
          <div className="upgrade-error-banner is-preview" role="note">
            <AlertTriangle size={13} aria-hidden="true" />
            <div>
              <strong>Selected actions would make the build illegal</strong>
              <ul>
                {preview.errors.map((err, i) => <li key={i}>{err}</li>)}
              </ul>
            </div>
          </div>
        )}

        <div className="up-groups">
          {visibleGroups.length === 0 ? (
            <div className="up-empty-filter">
              {actionQuery.trim()
                ? `No upgrade actions match “${actionQuery.trim()}”.`
                : `No upgrade actions match the ${activeFilterLabel} filter.`}
            </div>
          ) : visibleGroups.map((group) => {
            const selectedInGroup = group.actions.filter((a) => selection.effectiveSet.has(a.id)).length;
            const groupCostChips = upgradeCostChips(groupSelectedCosts(group, selection.effectiveSet));
            const collapsed = !effectiveExpandedGroups.has(group.category);
            const isPerkOrder = group.category === 'perk-order';
            const orderAction = isPerkOrder ? group.actions[0] : null;
            const orderIds = orderAction && Array.isArray(orderAction.to)
              ? (orderAction.to as unknown[]).filter((x): x is string => typeof x === 'string')
              : [];
            const orderNames = orderIds.map((pid) => index.perkById.get(pid)?.name ?? pid);
            return (
              <section
                className={`up-group${isPerkOrder ? ' upgrade-order-group' : ''}${collapsed ? ' is-collapsed' : ''}`}
                key={group.category}
                data-category={group.category}
                data-open={!collapsed}
              >
                <div className="up-group-head-row">
                  <button
                    type="button"
                    className={`up-group-head${isPerkOrder ? ' upgrade-order-head' : ''}`}
                    aria-expanded={!collapsed}
                    onClick={() => toggleGroup(group.category)}
                  >
                    <span className={`up-group-rune${group.category === 'perk-order' ? ' is-violet' : ''}`} aria-hidden="true">
                      {groupIcon(group.category)}
                    </span>
                    <span className="up-group-title">{group.label}</span>
                    <span className="up-group-meta">
                      <span className="up-group-count" data-testid={`group-count-${group.category}`}>
                        {selectedInGroup}/{group.actions.length}
                      </span>
                      {groupCostChips.length > 0 && (
                        <span className="up-group-cost" data-testid={`group-cost-${group.category}`}>
                          {groupCostChips.map((chip) => (
                            <span className="up-group-cost-chip" key={chip.key}>
                              {costIcon(chip.key, 11)}
                              <strong>{chip.text}</strong> {costShortLabel(chip.key)}
                            </span>
                          ))}
                        </span>
                      )}
                      <span className="up-group-chev" aria-hidden="true"><ChevronDown size={11} /></span>
                    </span>
                  </button>
                  <span className="up-group-acts" role="group" aria-label={`${group.label} ticks`}>
                    <button
                      type="button"
                      className="link-btn up-group-act"
                      data-testid={`group-all-${group.category}`}
                      onClick={() => setGroupSelection(group.category, true)}
                    >
                      All
                    </button>
                    <span className="opt-mini-sep" aria-hidden="true">·</span>
                    <button
                      type="button"
                      className="link-btn up-group-act"
                      data-testid={`group-none-${group.category}`}
                      onClick={() => setGroupSelection(group.category, false)}
                    >
                      None
                    </button>
                  </span>
                </div>
                {!collapsed && (
                  <div className="up-group-body">
                    {isPerkOrder && orderNames.length > 0 && (
                      <div className="upgrade-order-body">
                        <p className="upgrade-order-hint">
                          Target order for {orderNames.length} {spec?.name ?? 'specialization'} perk{orderNames.length === 1 ? '' : 's'}.
                        </p>
                        <ol className="upg-order-list">
                          {orderNames.map((name, i) => (
                            <li key={`${name}-${i}`}><i aria-hidden="true">{i + 1}</i><span>{name}</span></li>
                          ))}
                        </ol>
                      </div>
                    )}
                    <ul className="upgrade-action-list">
                      {group.actions.map((action) => renderActionRow(action))}
                    </ul>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      </section>
    );
  };

  const renderDiff = () => {
    if (!diff) return null;
    return (
      <section className="up-diff obs-panel" aria-label="Before and after diff" data-testid="upgrade-diff">
        <div className="up-section-head">
          <h2 className="up-section-title">Before → After</h2>
          <span className="up-section-count" data-testid="diff-count">
            {diff.changed} change{diff.changed === 1 ? '' : 's'} · {diff.slotsChanged} slot{diff.slotsChanged === 1 ? '' : 's'}
          </span>
          <div className="up-section-controls">
            <div className="up-diff-view-switch" role="group" aria-label="Diff grouping">
              {([
                { id: 'slot' as const, label: 'By slot' },
                { id: 'kind' as const, label: 'By kind' },
                { id: 'cost' as const, label: 'By cost' },
              ]).map((view) => (
                <button
                  key={view.id}
                  type="button"
                  className={`up-view-chip${diffView === view.id ? ' is-active' : ''}`}
                  aria-pressed={diffView === view.id}
                  onClick={() => setDiffView(view.id)}
                >
                  {view.label}
                </button>
              ))}
            </div>
            <label className="up-changes-only">
              <input
                type="checkbox"
                checked={!changesOnly}
                onChange={(e) => setChangesOnly(!e.target.checked)}
              />
              Show unchanged
            </label>
          </div>
        </div>
        <div className="up-diff-summary" data-testid="diff-summary">
          <span className="up-diff-stat is-added"><strong>{diff.added}</strong> added</span>
          <span className="up-diff-stat is-modified"><strong>{diff.modified}</strong> modified</span>
          {diff.removed > 0 && <span className="up-diff-stat is-removed"><strong>{diff.removed}</strong> removed</span>}
          <span className="up-diff-stat is-destructive"><strong>{planDestructiveCount}</strong> destructive</span>
        </div>
        <div className="up-diff-toolbar">
          <div className="up-slot-chips" role="group" aria-label="Slot filter">
            {UPGRADE_SLOT_FILTERS.map((filter) => (
              <button
                key={filter.id}
                type="button"
                className={`up-slot-chip${slotFilter === filter.id ? ' is-active' : ''}`}
                aria-pressed={slotFilter === filter.id}
                data-slot-filter={filter.id}
                onClick={() => setSlotFilter(filter.id)}
              >
                {filter.label}
              </button>
            ))}
          </div>
        </div>
        <div className="up-diff-groups">
          {diffView === 'slot' && diffSlotGroups.map(({ slot, fields }) => {
            const groupKey = `slot:${slot.key}`;
            const collapsed = !expandedDiffGroups.has(groupKey);
            return (
              <section
                className={`up-diff-group${slot.changed > 0 ? ' has-changes' : ''}${collapsed ? ' is-collapsed' : ''}`}
                key={slot.key}
                data-slot-key={slot.key}
                data-changed={slot.changed}
              >
                <button
                  type="button"
                  className="up-diff-group-head"
                  aria-expanded={!collapsed}
                  onClick={() => toggleDiffGroup(groupKey)}
                >
                  <span className="up-diff-group-title">{slot.label}</span>
                  <span className={`up-diff-group-count${slot.changed > 0 ? ' is-changed' : ''}`}>
                    {slot.changed}/{slot.fields.length} changed
                  </span>
                  <span className="up-group-chev" aria-hidden="true"><ChevronDown size={11} /></span>
                </button>
                {!collapsed && (
                  <div className="up-diff-fields">
                    {fields.map((field) => renderDiffField(field))}
                  </div>
                )}
              </section>
            );
          })}
          {diffView === 'kind' && diffKindViewGroups.map((group) => {
            const groupKey = `kind:${group.key}`;
            const collapsed = !expandedDiffGroups.has(groupKey);
            return (
              <section className={`up-diff-group has-changes${collapsed ? ' is-collapsed' : ''}`} key={group.key} data-kind={group.key}>
                <button
                  type="button"
                  className="up-diff-group-head"
                  aria-expanded={!collapsed}
                  onClick={() => toggleDiffGroup(groupKey)}
                >
                  <span className="up-diff-group-title">{group.label}</span>
                  <span className="up-diff-group-count is-changed">{group.changed}/{group.total} changed</span>
                  <span className="up-group-chev" aria-hidden="true"><ChevronDown size={11} /></span>
                </button>
                {!collapsed && (
                  <div className="up-diff-fields">
                    {group.visibleEntries.map((entry) => renderDiffField(entry.field, entry.slotLabel))}
                  </div>
                )}
              </section>
            );
          })}
          {diffView === 'cost' && diffCostViewGroups.map((group) => {
            const groupKey = `cost:${group.key}`;
            const collapsed = !expandedDiffGroups.has(groupKey);
            return (
              <section className={`up-diff-group has-changes${collapsed ? ' is-collapsed' : ''}`} key={group.key} data-cost-group={group.key}>
                <button
                  type="button"
                  className="up-diff-group-head"
                  aria-expanded={!collapsed}
                  onClick={() => toggleDiffGroup(groupKey)}
                >
                  <span className="up-diff-group-title">{group.label}</span>
                  <span className="up-diff-group-cost">{group.costText ?? 'Cost not modeled'}</span>
                  <span className="up-diff-group-count is-changed">{group.changed} change{group.changed === 1 ? '' : 's'}</span>
                  <span className="up-group-chev" aria-hidden="true"><ChevronDown size={11} /></span>
                </button>
                {!collapsed && (
                  <div className="up-diff-fields">
                    {group.visibleEntries.map((entry) => renderDiffField(entry.field, entry.slotLabel))}
                  </div>
                )}
              </section>
            );
          })}
          {(diffView === 'slot'
            ? diffSlotGroups.length === 0
            : diffView === 'kind'
              ? diffKindViewGroups.length === 0
              : diffCostViewGroups.length === 0) && (
            <div className="up-diff-empty">
              {changesOnly ? 'No changes between these builds.' : 'No detail fields.'}
            </div>
          )}
        </div>
      </section>
    );
  };

  const renderPlanBar = () => {
    if (!plan || !selection) return null;
    return (
      <div className="up-sticky up-wiz-bar" data-testid="upgrade-apply-bar" role="region" aria-label="Apply upgrades">
        <div className="up-sticky-inner">
          <div className="up-sticky-row up-sticky-row-main">
            {renderSelectionMeta()}
            <div className="up-sticky-actions up-wiz-bar-actions">
              <button
                type="button"
                className="btn btn-sm btn-ghost up-wiz-back"
                onClick={() => setWizardStep('target')}
                data-testid="upgrade-back-target"
              >
                <ArrowLeftIcon /> Back
              </button>
              <button
                type="button"
                className="btn btn-sm upgrade-save-new"
                onClick={saveAsNew}
                aria-label="Save as new build"
              >
                <Copy size={12} aria-hidden="true" /> <span className="up-btn-label">Save as new build</span>
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary upgrade-apply-selected"
                onClick={requestApply}
                disabled={selectedCount === 0}
                data-testid="upgrade-apply-primary"
              >
                Apply {selectedCount} of {totalCount} actions
              </button>
            </div>
          </div>
          <div className="up-sticky-row up-sticky-row-options">
            {renderCostPop()}
          </div>
        </div>
      </div>
    );
  };

  const renderPlanStep = () => {
    if (!target) return renderTargetStep();
    return (
      <div className="up-wiz-step-panel up-wiz-plan-step" data-testid="upgrade-step-plan">
        {renderLockedTarget()}
        {renderNotices()}
        {isOnTarget ? renderReachedPanel() : showPlan && plan && selection ? (
          <>
            <div className="up-wiz-plan-head">
              <span className="up-wiz-kicker">Plan &amp; Apply</span>
              <span className="up-selected-count">
                <strong>{selectedCount}</strong> of <strong>{totalCount}</strong> actions selected
              </span>
              {renderSimulatedGain()}
              {destructiveCount > 0 && (
                <span className="up-wiz-plan-warn">
                  <AlertTriangle size={11} aria-hidden="true" /> {destructiveCount} destructive ticked — confirm before apply
                </span>
              )}
            </div>
            {renderNextBest()}
            {renderChanges()}
            <div className="up-plan-summary" aria-label="Selected summary">
              <span className="up-plan-summary-head">
                <strong>{selectedCount}</strong> of <strong>{totalCount}</strong> actions selected
                {selection.autoIds.length > 0 ? ` · ${selection.autoIds.length} auto prerequisites` : ''}
              </span>
              <div className="up-plan-summary-groups">
                {groups.map((group) => {
                  const selectedInGroup = group.actions.filter((a) => selection.effectiveSet.has(a.id)).length;
                  if (selectedInGroup === 0) return null;
                  const groupCostChips = upgradeCostChips(groupSelectedCosts(group, selection.effectiveSet));
                  return (
                    <span className="up-plan-summary-group" key={group.category} data-category={group.category}>
                      <strong>{group.label}</strong>
                      <span className="up-wiz-apply-group-count">{selectedInGroup}/{group.actions.length}</span>
                      {groupCostChips.length > 0 && <span className="up-wiz-apply-group-cost">{renderCostChips(groupCostChips, 'up-nb-cost')}</span>}
                    </span>
                  );
                })}
                {selectedCount === 0 && <span className="up-wiz-apply-empty">No actions selected.</span>}
              </div>
              {selectedUnmodeledShort.length > 0 && (
                <span className="up-mobile-unpriced">Unpriced: {selectedUnmodeledShort.join(' · ')}</span>
              )}
            </div>
            {diff && (
              <UpgradeImpact
                build={build}
                previewBuild={preview?.ok ? preview.build : build}
                targetBuild={target.build}
                data={data}
                index={index}
                diff={diff}
                selectedCount={selectedCount}
                totalCount={totalCount}
                slotFilter={slotFilter}
                onSelectSlot={setSlotFilter}
                evidenceCurrent={currentEvidence}
                evidencePreview={previewEvidence}
                evidenceTarget={targetEvidence}
                evidenceComputing={impactComputing}
              />
            )}
            {renderDiff()}
            {renderPlanBar()}
          </>
        ) : null}
      </div>
    );
  };

  return (
    <div className="upgrade-page">
      {actionMenu.menu}
      {nextBestMenu.menu}
      {targetMenu.menu}
      <span className="sr-only" role="status" aria-live="polite">{copyStatus}</span>
      <div className="upgrade-shell">
        <div className="up-topline">
          {renderStepIndicator()}
          <NumbersTickMemory buildId={build.id} onReset={() => resetNumbersTicks(build.id)} className="up-remember" />
        </div>
        {effectiveStep === 'target' ? renderTargetStep() : renderPlanStep()}
      </div>

      {copyPrompt.dialog}

      <Modal
        open={pendingApply}
        onClose={() => setPendingApply(false)}
        title="Confirm destructive changes"
        subtitle={target ? `Applying to “${build.name || 'Untitled build'}” → ${target.label}` : undefined}
        size="md"
      >
        {pendingSelection && (
          <div className="stack">
            <div className="upgrade-warning-strip" role="alert">
              <AlertTriangle size={13} aria-hidden="true" />
              <span>
                This selection includes <strong>{pendingSelection.summary.destructiveCount}</strong> destructive and{' '}
                <strong>{pendingSelection.summary.downgradeCount}</strong> downgrade action
                {pendingSelection.summary.destructiveCount + pendingSelection.summary.downgradeCount === 1 ? '' : 's'}.
                Existing build content will be replaced or removed; Undo is available after applying.
              </span>
            </div>
            <ul className="upgrade-confirm-list">
              {[
                ...pendingSelection.destructiveActions,
                ...pendingSelection.downgradeActions.filter((a) => !a.destructive),
              ].map((action) => (
                <li key={action.id}>
                  <span className={`upgrade-badge ${action.destructive ? 'upgrade-badge-destructive' : 'upgrade-badge-downgrade'}`}>
                    {action.destructive ? 'Replaces/removes' : 'Downgrade'}
                  </span>
                  <span><strong>{action.title}</strong> — {action.detail}</span>
                </li>
              ))}
            </ul>
            <div className="row-wrap upgrade-confirm-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setPendingApply(false)}>Cancel</button>
              <button
                type="button"
                className="btn btn-danger upgrade-confirm-apply"
                onClick={() => {
                  if (!plan || !selection) return;
                  doApply(selection.effectiveIds);
                }}
              >
                Apply {pendingSelection.actions.length} of {totalCount} actions
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

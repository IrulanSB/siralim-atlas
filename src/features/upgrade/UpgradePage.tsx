import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowRight, ArrowUpRight, Check, CheckCircle2, ChevronDown, ClipboardPaste, Copy, FlaskConical,
  Gem, Info, Layers, Shield, Sparkles, Star, Undo2,
} from 'lucide-react';
import { useAppData } from '../../lib/data';
import { useBuild, useBuilds } from '../../lib/store';
import { summarizeIssues, validateBuild } from '../../lib/build';
import { applyUpgradeActions, buildUpgradePlan, type UpgradeAction } from '../../lib/progression';
import { sharedBuildsOf, sharedSpecLabel } from '../../lib/sharedBuilds';
import type { Build, DataIndexes } from '../../lib/types';
import { EmptyState, Modal } from '../../components/ui';
import { Chip } from '../../components/obsidian';
import { GameIcon } from '../../components/GameIcon';
import { BuildWorkspaceNav } from '../build/BuildWorkspaceNav';
import {
  UPGRADE_PRESETS,
  UPGRADE_SLOT_FILTERS,
  actionWarningLabels,
  filterUpgradeGroupsBySlot,
  finalizeUpgradeBuild,
  groupSelectedCosts,
  groupUpgradeActions,
  parseUpgradeTargetPaste,
  resolveTargetState,
  resolveUpgradeSelection,
  targetCoalesceKey,
  targetKey,
  targetSpecLabel,
  targetStateFromTarget,
  toggleUpgradeAction,
  uniqueUpgradeName,
  upgradeCopyName,
  upgradeCostChips,
  upgradePresetSelection,
  type UpgradePresetId,
  type UpgradeSlotFilterId,
  type UpgradeTarget,
  type UpgradeTargetState,
} from './upgradeModel';
import {
  buildUpgradeDiff,
  collectUpgradeDiffChanges,
  diffFieldKeysForAction,
  filterUpgradeDiffSlots,
  type UpgradeDiffChange,
} from './upgradeDiff';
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

export function UpgradePage() {
  const { id } = useParams<{ id: string }>();
  const build = useBuild(id);
  if (!build) {
    return (
      <div className="upgrade-page">
        <div className="page-wrap upgrade-missing">
          <EmptyState
            icon={<ArrowUpRight size={20} aria-hidden="true" />}
            title="Build not found"
            action={<Link to="/" className="btn btn-primary"><ArrowLeftIcon /> Back to builds</Link>}
          >
            This build isn’t in Saved builds. It may have been removed, or saved on another device.
          </EmptyState>
        </div>
      </div>
    );
  }
  return <UpgradeWorkspace key={build.id} build={build} />;
}

function ArrowLeftIcon() {
  return <ArrowRight size={14} aria-hidden="true" style={{ transform: 'rotate(180deg)' }} />;
}

type ApplyMode = 'selected' | 'all';

interface ApplyNotice {
  text: string;
  undoable: boolean;
  changes: UpgradeDiffChange[];
  changeTotal: number;
}

function UpgradeWorkspace({ build }: { build: Build }) {
  const { data, index } = useAppData();
  const { builds, updateBuild, importBuild, undoBuild, canUndo } = useBuilds();
  const navigate = useNavigate();

  const sharedBuilds = useMemo(() => sharedBuildsOf(data), [data]);
  const spec = build.specializationId ? index.specById.get(build.specializationId) ?? null : null;

  const [targetState, setTargetState] = useState<UpgradeTargetState | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteInput, setPasteInput] = useState('');
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [targetNotice, setTargetNotice] = useState<string | null>(null);

  const [rawSelected, setRawSelected] = useState<Set<string> | null>(null);
  const [applyErrors, setApplyErrors] = useState<string[]>([]);
  const [pendingApplyMode, setPendingApplyMode] = useState<ApplyMode | null>(null);
  const [applyNotice, setApplyNotice] = useState<ApplyNotice | null>(null);
  const [slotFilter, setSlotFilter] = useState<UpgradeSlotFilterId>('all');
  const [changesOnly, setChangesOnly] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());

  const target: UpgradeTarget | null = useMemo(
    () => resolveTargetState(targetState, builds, data),
    [targetState, builds, data],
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

  useEffect(() => {
    setRawSelected(null);
    setApplyErrors([]);
    setPendingApplyMode(null);
  }, [planKey]);

  useEffect(() => {
    setSlotFilter('all');
    setChangesOnly(false);
    setCollapsedGroups(new Set());
  }, [target ? targetKey(target) : 'none']);

  const selection = useMemo(
    () => (plan ? resolveUpgradeSelection(plan, rawSelected) : null),
    [plan, rawSelected],
  );
  const preview = useMemo(() => {
    if (!plan || !target || !selection) return null;
    return applyUpgradeActions(build, target.build, plan, selection.effectiveIds, data, index);
  }, [build, target, plan, selection, data, index]);

  const isOnTarget = !!target && !!plan && plan.summary.empty;
  const targetIssues = useMemo(
    () => (target ? validateBuild(target.build, data, index) : []),
    [target, data, index],
  );
  const targetValidation = useMemo(() => (target ? summarizeIssues(targetIssues) : null), [target, targetIssues]);
  const targetErrors = useMemo(() => targetIssues.filter((i) => i.severity === 'error'), [targetIssues]);
  const targetSpec = target ? targetSpecLabel(target, index) : '';

  const savedOptions = useMemo(() => {
    const specId = build.specializationId;
    const rows = builds.map((b) => ({
      build: b,
      matched: !!specId && b.specializationId === specId,
      specLabel: b.specializationId ? index.specById.get(b.specializationId)?.name ?? 'Unknown specialization' : 'No specialization',
    }));
    return [...rows.filter((r) => r.matched), ...rows.filter((r) => !r.matched)];
  }, [builds, build.specializationId, index]);

  const sharedOptions = useMemo(() => {
    const specId = build.specializationId;
    const rows = sharedBuilds.map((record) => ({
      record,
      matched: !!specId && record.build?.specializationId === specId,
      specLabel: sharedSpecLabel(record),
    }));
    return [...rows.filter((r) => r.matched), ...rows.filter((r) => !r.matched)];
  }, [sharedBuilds, build.specializationId]);

  const groups = useMemo(() => (plan ? groupUpgradeActions(plan.actions) : []), [plan]);
  const filteredGroups = useMemo(() => filterUpgradeGroupsBySlot(groups, slotFilter), [groups, slotFilter]);
  const filteredActionCount = useMemo(
    () => filteredGroups.reduce((sum, g) => sum + g.actions.length, 0),
    [filteredGroups],
  );
  const diffSlots = useMemo(
    () => (diff ? filterUpgradeDiffSlots(diff.slots, slotFilter, changesOnly) : []),
    [diff, slotFilter, changesOnly],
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

  const selectBuildTarget = (value: string) => {
    let next: UpgradeTargetState | null = null;
    if (value.startsWith('saved:')) next = { kind: 'saved', buildId: value.slice('saved:'.length) };
    else if (value.startsWith('shared:')) next = { kind: 'shared', recordId: value.slice('shared:'.length) };
    if (!next) return;
    setTargetState(next);
    setTargetNotice(null);
    setApplyErrors([]);
    setApplyNotice(null);
    setPasteError(null);
  };

  const handlePasteLoad = () => {
    const parsed = parseUpgradeTargetPaste(pasteInput, data, index);
    if (!parsed.target) {
      setPasteError(parsed.error ?? 'Could not read that build.');
      return;
    }
    setPasteError(null);
    setPasteInput('');
    setPasteOpen(false);
    setTargetNotice(null);
    setTargetState(targetStateFromTarget(parsed.target));
    setApplyErrors([]);
    setApplyNotice(null);
  };

  const toggleAction = (actionId: string) => {
    if (!plan) return;
    setRawSelected((cur) => toggleUpgradeAction(plan, cur, actionId));
    setApplyErrors([]);
  };

  const applyPreset = (preset: UpgradePresetId) => {
    if (!plan) return;
    setRawSelected(upgradePresetSelection(plan, preset));
    setApplyErrors([]);
  };

  const toggleGroup = (category: string) => {
    setCollapsedGroups((cur) => {
      const next = new Set(cur);
      if (next.has(category)) next.delete(category);
      else next.add(category);
      return next;
    });
  };

  const doApply = (ids: string[]) => {
    if (!plan || !target) return;
    const result = applyUpgradeActions(build, target.build, plan, ids, data, index);
    if (!result.ok) {
      setApplyErrors(result.errors);
      setPendingApplyMode(null);
      return;
    }
    const next = finalizeUpgradeBuild(result, target);
    const appliedChanges = collectUpgradeDiffChanges(buildUpgradeDiff(build, result.build, data, index));
    updateBuild(build.id, () => next, { coalesceKey: targetCoalesceKey(target) });
    setPendingApplyMode(null);
    setApplyErrors([]);
    const count = result.appliedActionIds.length;
    setApplyNotice({
      text: `Applied ${count} action${count === 1 ? '' : 's'}${result.exact ? ' — now on target.' : ' — partially upgraded.'}`,
      undoable: true,
      changes: appliedChanges.slice(0, 8),
      changeTotal: appliedChanges.length,
    });
  };

  const requestApply = (mode: ApplyMode) => {
    if (!plan || !target || !selection) return;
    setApplyErrors([]);
    const runSelection = mode === 'all' ? resolveUpgradeSelection(plan, null) : selection;
    if (runSelection.actions.length === 0) return;
    if (runSelection.summary.requiresConfirmation) {
      setPendingApplyMode(mode);
      return;
    }
    const ids = mode === 'all' ? plan.actions.map((a) => a.id) : selection.effectiveIds;
    doApply(ids);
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
    const created = importBuild({ ...next, name });
    setApplyNotice(null);
    navigate(`/build/${created.id}`);
  };

  const handleUndo = () => {
    undoBuild(build.id);
    setApplyErrors([]);
    setApplyNotice({ text: 'Last upgrade undone.', undoable: false, changes: [], changeTotal: 0 });
  };

  const pendingSelection = pendingApplyMode && plan
    ? (pendingApplyMode === 'all' ? resolveUpgradeSelection(plan, null) : selection)
    : null;
  const selectedCount = selection?.actions.length ?? 0;
  const totalCount = plan?.actions.length ?? 0;
  const targetSourceLabel = target ? (target.kind === 'saved' ? 'Saved' : target.kind === 'shared' ? 'Shared' : 'Pasted') : '';
  const selectValue = targetState?.kind === 'saved'
    ? `saved:${targetState.buildId}`
    : targetState?.kind === 'shared'
      ? `shared:${targetState.recordId}`
      : '';
  const activeFilterLabel = UPGRADE_SLOT_FILTERS.find((f) => f.id === slotFilter)?.label ?? 'All';
  const showPlan = !!target && !!plan && !!selection && !isOnTarget;

  const renderActionRow = (action: UpgradeAction) => {
    if (!plan || !selection) return null;
    const checked = selection.effectiveSet.has(action.id);
    const isAuto = checked && rawSelected != null && !rawSelected.has(action.id);
    const actionIndex = plan.actions.findIndex((a) => a.id === action.id);
    const inputId = `upgrade-act-${actionIndex}`;
    const costChipsForAction = upgradeCostChips(action.cost);
    const unpriced = action.cost.unmodeled ?? [];
    const warnings = actionWarningLabels(action);
    const fromRank = typeof action.from === 'number' ? action.from : null;
    const toRank = typeof action.to === 'number' ? action.to : null;
    const isPerk = action.category === 'perk' && fromRank != null && toRank != null;
    const perkId = isPerk && action.path.startsWith('perkRanks.') ? action.path.slice('perkRanks.'.length) : null;
    const perk = perkId ? index.perkById.get(perkId) ?? null : null;
    return (
      <li
        className={`upgrade-action${checked ? ' is-checked' : ''}${action.destructive ? ' is-destructive' : ''}${action.downgrade ? ' is-downgrade' : ''}`}
        key={action.id}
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
          aria-label={`${checked ? 'Uncheck' : 'Check'} ${action.title}`}
        />
        <label htmlFor={inputId} className="upgrade-action-body">
          <span className="upgrade-action-title-row">
            {isPerk ? (
              <>
                <span className="upgrade-action-title">{perk?.name ?? action.title}</span>
                <span className="up-rank-pill" title={`Rank ${fromRank} → ${toRank}`}>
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
            <span className="upgrade-badge upgrade-badge-unpriced" title={unpriced.join(' ')}>
              unpriced
            </span>
          )}
          {isAuto && (
            <span className="upgrade-badge upgrade-badge-auto" title="Auto-selected because another selected action requires it">
              Prerequisite · auto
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

  return (
    <div className="upgrade-page">
      <BuildWorkspaceNav build={build} />
      <div className="page-wrap upgrade-shell">
        <section className="up-target-bar" aria-label="Upgrade target selection">
          <div className="up-target-bar-main">
            <div className="up-target-path" title={`${build.name || 'Untitled build'} → ${target ? target.label : 'No target'}`}>
              <span className="up-kicker">Upgrade</span>
              <span className="up-path-current">{build.name || 'Untitled build'}</span>
              <ArrowRight size={11} aria-hidden="true" />
              <span className="up-path-target">{target ? target.label : 'No target'}</span>
            </div>
            <div className="up-target-controls">
              <label className="up-target-field">
                <span className="up-field-label">Target build</span>
                <select
                  className="obs-field obs-field-sm up-select"
                  aria-label="Target saved or shared build"
                  value={selectValue}
                  onChange={(e) => selectBuildTarget(e.target.value)}
                >
                  <option value="">{savedOptions.length === 0 && sharedOptions.length === 0 ? 'No saved or shared builds yet' : 'Choose saved/shared build…'}</option>
                  {savedOptions.length > 0 && (
                    <optgroup label="Saved builds">
                      {savedOptions.map(({ build: b, specLabel }) => (
                        <option key={b.id} value={`saved:${b.id}`}>{b.name} · {specLabel}</option>
                      ))}
                    </optgroup>
                  )}
                  {sharedOptions.length > 0 && (
                    <optgroup label="Shared builds">
                      {sharedOptions.map(({ record, specLabel }) => (
                        <option key={record.id} value={`shared:${record.id}`}>{record.name} · {specLabel}</option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </label>
              <button
                type="button"
                className={`btn btn-sm up-paste-toggle${pasteOpen ? ' is-active' : ''}`}
                aria-expanded={pasteOpen}
                onClick={() => {
                  setPasteOpen((v) => !v);
                  setPasteError(null);
                }}
                data-testid="upgrade-paste-toggle"
              >
                <ClipboardPaste size={12} aria-hidden="true" /> Paste code / link / JSON
              </button>
              {canUndo(build.id) && (
                <button
                  type="button"
                  className="btn btn-sm btn-ghost up-undo-btn"
                  onClick={handleUndo}
                  title="Undo the last change to this build"
                >
                  <Undo2 size={12} aria-hidden="true" /> Undo
                </button>
              )}
            </div>
          </div>
          {pasteOpen && (
            <div className="up-paste-row">
              <input
                className={`obs-field obs-field-sm up-paste-input${pasteError ? ' is-invalid' : ''}`}
                aria-label="Paste share code, import link, or build JSON"
                placeholder="SA1…, #/import/SA1…, or build JSON"
                value={pasteInput}
                onChange={(e) => {
                  setPasteInput(e.target.value);
                  if (pasteError) setPasteError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handlePasteLoad();
                  }
                }}
                aria-invalid={pasteError ? true : undefined}
                data-testid="upgrade-paste-input"
              />
              <button
                type="button"
                className="btn btn-sm btn-primary up-paste-load"
                onClick={handlePasteLoad}
                data-testid="upgrade-paste-load"
              >
                Load target
              </button>
              {pasteError && (
                <div className="up-paste-error" role="alert" data-testid="upgrade-paste-error">
                  <AlertTriangle size={12} aria-hidden="true" /> {pasteError}
                </div>
              )}
            </div>
          )}
        </section>

        {targetNotice && (
          <div className="upgrade-banner upgrade-banner-warn" role="status">
            <AlertTriangle size={13} aria-hidden="true" />
            <span>{targetNotice}</span>
            <button type="button" className="link-btn upgrade-banner-dismiss" onClick={() => setTargetNotice(null)}>Dismiss</button>
          </div>
        )}

        {target && targetErrors.length > 0 && (
          <div className="upgrade-banner upgrade-banner-danger up-target-invalid" role="alert" data-testid="target-legality-warning">
            <AlertTriangle size={13} aria-hidden="true" />
            <span>
              <strong>Target legality:</strong> {targetErrors.length} error{targetErrors.length === 1 ? '' : 's'} — {targetErrors[0]?.message}
              {targetErrors.length > 1 ? ` (+${targetErrors.length - 1} more)` : ''}
            </span>
            <span className="up-target-invalid-more" title={targetErrors.map((e) => e.message).join('\n')}>
              Applying it may be blocked.
            </span>
          </div>
        )}

        {!target ? (
          <section className="upgrade-panel upgrade-empty obs-panel" aria-label="Choose an upgrade target">
            <EmptyState icon={<ArrowUpRight size={20} aria-hidden="true" />} title="Choose an upgrade target">
              Pick a Saved or Shared build above, or paste a share code, import link, or build JSON to compare
              snapshots before/after and apply changes selectively.
            </EmptyState>
          </section>
        ) : (
          <>
            <section className="up-target-summary" data-target-kind={target.kind} aria-label="Selected target summary">
              <div className="up-target-summary-main">
                <span className={`up-source-badge is-${target.kind}`}>{targetSourceLabel}</span>
                <h2>{target.label}</h2>
                <Chip className="up-spec-chip">{targetSpec}</Chip>
                {targetValidation && (targetValidation.error > 0 ? (
                  <Chip tone="danger" className="up-chip">{targetValidation.error} error{targetValidation.error === 1 ? '' : 's'}</Chip>
                ) : (
                  <Chip tone="success" className="up-chip" title={targetValidation.warning > 0 ? `${targetValidation.warning} warning${targetValidation.warning === 1 ? '' : 's'}` : undefined}>
                    <Check size={10} aria-hidden="true" /> Legal
                  </Chip>
                ))}
              </div>
              <div className="up-target-summary-meta">
                <span className="up-target-counts" data-testid="target-counts">
                  <strong>{diff?.changed ?? 0}</strong> changes · <strong>{diff?.slotsChanged ?? 0}</strong> slot{(diff?.slotsChanged ?? 0) === 1 ? '' : 's'}
                </span>
                {unmodeledShort.length > 0 && (
                  <details className="up-unmodeled-details">
                    <summary title={unmodeledFull.join(' ')}>
                      <Info size={11} aria-hidden="true" /> Unmodeled: {unmodeledShort.length}
                    </summary>
                    <div className="up-unmodeled-body">
                      {unmodeledShort.map((note, i) => <div key={i}>{note}</div>)}
                    </div>
                  </details>
                )}
              </div>
            </section>

            {showPlan && plan && selection && (
              <div className="up-sticky" data-testid="upgrade-apply-bar" role="region" aria-label="Apply upgrades">
                <div className="up-sticky-inner">
                  <div className="up-sticky-selection">
                    <span className="up-selected-count" data-testid="selected-count">
                      <strong>{selectedCount}</strong> / {totalCount} selected
                    </span>
                    {selection.autoIds.length > 0 && (
                      <span className="up-auto-count" title="Prerequisites auto-selected by the current selection">
                        {selection.autoIds.length} auto
                      </span>
                    )}
                    {preview && !preview.ok && (
                      <span className="up-sticky-invalid" title={preview.errors.join('\n')}>
                        <AlertTriangle size={10} aria-hidden="true" /> {preview.errors.length} error{preview.errors.length === 1 ? '' : 's'}
                      </span>
                    )}
                  </div>
                  {selectedUnmodeledShort.length > 0 && (
                    <details className="up-unmodeled-pop">
                      <summary className="up-unpriced-chip" title={selectedUnmodeled.join(' ')}>
                        <Info size={11} aria-hidden="true" /> {selectedUnmodeledShort.length} unpriced
                      </summary>
                      <div className="up-unmodeled-pop-body">
                        {selectedUnmodeledShort.map((note, i) => <div key={i}>{note}</div>)}
                      </div>
                    </details>
                  )}
                  <div className="up-presets" role="group" aria-label="Selection presets">
                    {UPGRADE_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        className={`up-preset${preset.id === 'none' ? ' is-clear' : ''}`}
                        data-preset={preset.id}
                        title={preset.title}
                        onClick={() => applyPreset(preset.id)}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                  <div className="up-sticky-costs" aria-label="Selected cost totals">
                    {costChips.length === 0 ? (
                      <span className="up-no-cost">No modeled cost</span>
                    ) : costChips.map((chip) => (
                      <span className="up-cost-chip" key={chip.key} data-cost-key={chip.key} title={`${chip.label}: ${chip.text}`}>
                        {costIcon(chip.key, 12)}
                        <strong>{chip.text}</strong>
                        <span>{costShortLabel(chip.key)}</span>
                      </span>
                    ))}
                  </div>
                  <div className="up-sticky-actions">
                    <button
                      type="button"
                      className="btn btn-sm btn-primary upgrade-apply-selected"
                      onClick={() => requestApply('selected')}
                      disabled={selectedCount === 0}
                    >
                      Apply selected
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost upgrade-apply-all"
                      onClick={() => requestApply('all')}
                      disabled={totalCount === 0}
                    >
                      Apply all
                    </button>
                    <button type="button" className="btn btn-sm upgrade-save-new" onClick={saveAsNew}>
                      <Copy size={11} aria-hidden="true" /> Save as new build
                    </button>
                    <Link
                      to={`/build/${build.id}/optimize`}
                      className="btn btn-sm btn-ghost upgrade-optimize-btn"
                      title="Open Optimize for this build"
                    >
                      <FlaskConical size={11} aria-hidden="true" /> Optimize
                    </Link>
                  </div>
                </div>
              </div>
            )}

            <div className="upgrade-body">
              {applyNotice && (
                <div className="upgrade-banner upgrade-banner-ok up-applied-banner" role="status" data-testid="applied-banner">
                  <CheckCircle2 size={14} aria-hidden="true" />
                  <div className="up-applied-main">
                    <span>{applyNotice.text}</span>
                    {applyNotice.changes.length > 0 && (
                      <div className="up-applied-changes">
                        {applyNotice.changes.map((change) => (
                          <span
                            key={change.key}
                            className={`up-applied-change is-${change.status}`}
                            title={`${change.slotLabel} · ${change.label}: ${change.from ?? '—'} → ${change.to ?? '—'}`}
                          >
                            <b>{change.slotLabel} · {change.label}:</b> {change.from ?? '—'} → {change.to ?? '—'}
                          </span>
                        ))}
                        {applyNotice.changeTotal > applyNotice.changes.length && (
                          <span className="up-applied-more">+{applyNotice.changeTotal - applyNotice.changes.length} more</span>
                        )}
                      </div>
                    )}
                  </div>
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
                  <button type="button" className="link-btn upgrade-banner-dismiss" onClick={() => setApplyNotice(null)}>Dismiss</button>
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

              {isOnTarget && plan && (
                <section className="upgrade-panel upgrade-on-target" role="status" aria-label="Already on target" data-testid="on-target-panel">
                  <div className="upgrade-on-target-head">
                    <CheckCircle2 size={18} aria-hidden="true" />
                    <div>
                      <h2>On target</h2>
                      <p>This build’s loadout matches the selected target snapshot. No upgrade actions remain.</p>
                    </div>
                    <div className="row-wrap upgrade-on-target-actions">
                      <button type="button" className="btn upgrade-save-new" onClick={saveAsNew}>
                        <Copy size={12} aria-hidden="true" /> Save copy
                      </button>
                    </div>
                  </div>
                </section>
              )}

              {showPlan && plan && selection && (
                <>
                  {diff && (
                    <section className="up-diff obs-panel" aria-label="Before and after diff" data-testid="upgrade-diff">
                      <div className="up-section-head">
                        <h2 className="up-section-title">Before → After</h2>
                        <span className="up-section-count" data-testid="diff-count">
                          {diff.changed} change{diff.changed === 1 ? '' : 's'} · {diff.slotsChanged} slot{diff.slotsChanged === 1 ? '' : 's'}
                        </span>
                        <div className="up-section-controls">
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
                          <label className="up-changes-only">
                            <input
                              type="checkbox"
                              checked={changesOnly}
                              onChange={(e) => setChangesOnly(e.target.checked)}
                            />
                            Changes only
                          </label>
                        </div>
                      </div>
                      <div className="up-diff-grid">
                        {diffSlots.map((slot) => (
                          <article
                            className={`up-diff-card${slot.changed > 0 ? ' has-changes' : ''}`}
                            key={slot.key}
                            data-slot-key={slot.key}
                            data-changed={slot.changed}
                          >
                            <header className="up-diff-card-head">
                              <h3>{slot.label}</h3>
                              <span className={`up-diff-card-count${slot.changed > 0 ? ' is-changed' : ''}`}>
                                {slot.changed > 0 ? `${slot.changed} change${slot.changed === 1 ? '' : 's'}` : 'No changes'}
                              </span>
                            </header>
                            {slot.fields.length === 0 ? (
                              <div className="up-diff-empty">{changesOnly ? 'No changes in this slot.' : 'No detail fields.'}</div>
                            ) : (
                              <div className="up-diff-fields">
                                {slot.fields.map((field) => {
                                  const affected = field.status !== 'unchanged' && selectedAffectedKeys.has(field.key);
                                  return (
                                    <div
                                      className={`up-diff-field is-${field.status}${affected ? ' is-affected' : ''}`}
                                      key={field.key}
                                      data-field-key={field.key}
                                      data-status={field.status}
                                      data-affected={affected ? 'true' : 'false'}
                                      title={`${field.label}: ${field.from ?? '—'} → ${field.to ?? '—'}`}
                                    >
                                      <span className="up-diff-label">{field.label}</span>
                                      <span className="up-diff-values">
                                        <span className="up-diff-from">{field.from ?? '—'}</span>
                                        <ArrowRight size={9} aria-hidden="true" />
                                        <span className="up-diff-to">{field.to ?? '—'}</span>
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </article>
                        ))}
                      </div>
                    </section>
                  )}

                  <section className="up-changes obs-panel" aria-label="Upgrade actions" data-testid="upgrade-changes">
                    <div className="up-section-head">
                      <h2 className="up-section-title">Changes</h2>
                      <span className="up-section-count">
                        {filteredActionCount} of {plan.actions.length} action{plan.actions.length === 1 ? '' : 's'}
                        {slotFilter !== 'all' ? ` · ${activeFilterLabel}` : ''}
                      </span>
                      <div className="up-section-controls">
                        {collapsedGroups.size > 0 && (
                          <button type="button" className="link-btn up-groups-toggle" onClick={() => setCollapsedGroups(new Set())}>
                            Expand all
                          </button>
                        )}
                        {groups.length > 1 && (
                          <button
                            type="button"
                            className="link-btn up-groups-toggle"
                            onClick={() => setCollapsedGroups(new Set(groups.map((g) => g.category)))}
                          >
                            Collapse all
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="upgrade-alerts">
                      {selection.summary.requiresConfirmation && (
                        <div className="upgrade-warning-strip" role="note">
                          <AlertTriangle size={12} aria-hidden="true" />
                          <span>
                            <strong>{selection.summary.destructiveCount} destructive</strong> ·{' '}
                            <strong>{selection.summary.downgradeCount} downgrade</strong> — you’ll confirm before applying.
                          </span>
                        </div>
                      )}
                      {preview && (
                        <div className={`upgrade-preview-line${preview.ok ? '' : ' is-error'}`} role="status">
                          <span className="up-prev-text">
                            <span className={`up-prev-check${preview.ok ? ' is-ok' : ' is-bad'}`} aria-hidden="true">
                              {preview.ok ? <Check size={10} /> : <AlertTriangle size={10} />}
                            </span>
                            Preview: <strong>{preview.appliedActionIds.length}</strong> action{preview.appliedActionIds.length === 1 ? '' : 's'} ·{' '}
                            {preview.exact ? 'matches target' : 'partial upgrade'} · legality{' '}
                            <strong className={preview.ok ? 'up-prev-ok' : 'up-prev-bad'}>
                              {preview.ok
                                ? `OK${preview.warnings.length > 0 ? ` · ${preview.warnings.length} warning${preview.warnings.length === 1 ? '' : 's'}` : ''}`
                                : `${preview.errors.length} error${preview.errors.length === 1 ? '' : 's'}`}
                            </strong>
                          </span>
                          {isOnTarget && (
                            <span className="upgrade-on-target-inline"><CheckCircle2 size={11} aria-hidden="true" /> On target</span>
                          )}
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
                      {filteredGroups.length === 0 ? (
                        <div className="up-empty-filter">No upgrade actions match the {activeFilterLabel} filter.</div>
                      ) : filteredGroups.map((group) => {
                        const selectedInGroup = group.actions.filter((a) => selection.effectiveSet.has(a.id)).length;
                        const groupCostChips = upgradeCostChips(groupSelectedCosts(group, selection.effectiveSet));
                        const collapsed = collapsedGroups.has(group.category);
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
                                    {groupCostChips.slice(0, 3).map((chip) => (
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
                            {!collapsed && (
                              <div className="up-group-body">
                                {isPerkOrder && orderNames.length > 0 && (
                                  <div className="upgrade-order-body">
                                    <p className="upgrade-order-hint">
                                      Pick order for the {orderNames.length} {spec?.name ?? 'specialization'} perk{orderNames.length === 1 ? '' : 's'} in the target snapshot.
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
                </>
              )}
            </div>
          </>
        )}
      </div>

      <Modal
        open={!!pendingApplyMode}
        onClose={() => setPendingApplyMode(null)}
        title="Confirm destructive upgrades?"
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
                Existing build content will be replaced or removed. You can Undo after applying.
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
              <button type="button" className="btn btn-ghost" onClick={() => setPendingApplyMode(null)}>Cancel</button>
              <button
                type="button"
                className="btn btn-danger upgrade-confirm-apply"
                onClick={() => {
                  if (!pendingApplyMode || !plan) return;
                  const ids = pendingApplyMode === 'all'
                    ? plan.actions.map((a) => a.id)
                    : selection?.effectiveIds ?? [];
                  doApply(ids);
                }}
              >
                Apply {pendingSelection.actions.length} action{pendingSelection.actions.length === 1 ? '' : 's'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

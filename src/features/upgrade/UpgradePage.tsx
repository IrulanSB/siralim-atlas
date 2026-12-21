import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, CheckCircle2, FileText, FlaskConical, PencilRuler,
  Undo2,
} from 'lucide-react';
import { useAppData } from '../../lib/data';
import { useBuild, useBuilds } from '../../lib/store';
import {
  ATLAS_STAGE_META, STAGE_ENVELOPES, atlasGuideStage, atlasGuidesOf, buildsShareLoadout, evidenceLabel,
  isAtlasGuideStageId, resolveGuideOrigin, stageEnvelopeSummary,
} from '../../lib/atlasGuides';
import { applyUpgradeActions, buildUpgradePlan } from '../../lib/progression';
import { sharedBuildsOf, sharedSpecLabel, stageFilterFor } from '../../lib/sharedBuilds';
import type { Build } from '../../lib/types';
import { EmptyState, Modal } from '../../components/ui';
import { BuildWorkspaceNav } from '../build/BuildWorkspaceNav';
import { uniqueBuildName } from '../guides/guideModel';
import {
  readAtlasPlanTarget, stageOptimizeRouteState, writeAtlasPlanTarget,
} from './upgradeLinks';
import {
  actionWarningLabels, defaultStageIdForGuide, finalizeUpgradeBuild, groupUpgradeActions, guideOptionsForBuild,
  guideStagesOf, nextGuideStageId, resolveInitialUpgradeTarget, resolveTargetState, resolveUpgradeSelection,
  targetCoalesceKey, targetKey, targetOriginFor, targetStateFromTarget, toggleUpgradeAction, upgradeCopyName,
  upgradeCostChips,
  type UpgradeTarget, type UpgradeTargetState,
} from './upgradeModel';
import './upgrade.css';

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
            action={<Link to="/" className="btn btn-primary"><ArrowLeft size={15} aria-hidden="true" /> Back to builds</Link>}
          >
            This build isn’t in Saved builds. It may have been removed, or saved on another device.
          </EmptyState>
        </div>
      </div>
    );
  }
  return <UpgradeWorkspace key={build.id} build={build} />;
}

type ApplyMode = 'selected' | 'all';

function UpgradeWorkspace({ build }: { build: Build }) {
  const { data, index } = useAppData();
  const { builds, updateBuild, importBuild, undoBuild, canUndo } = useBuilds();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const guides = useMemo(() => atlasGuidesOf(data), [data]);
  const guideOptions = useMemo(() => guideOptionsForBuild(guides, build), [guides, build]);
  const sharedBuilds = useMemo(() => sharedBuildsOf(data), [data]);
  const spec = build.specializationId ? index.specById.get(build.specializationId) ?? null : null;

  const [initial] = useState(() => resolveInitialUpgradeTarget({
    queryGuide: searchParams.get('guide'),
    queryStage: searchParams.get('stage'),
    persisted: readAtlasPlanTarget(build.id),
    guides,
    build,
    data,
    index,
  }));
  const [targetState, setTargetState] = useState<UpgradeTargetState | null>(() => targetStateFromTarget(initial.target));
  const [targetNotice, setTargetNotice] = useState<string | null>(initial.notice);

  const [rawSelected, setRawSelected] = useState<Set<string> | null>(null);
  const [applyErrors, setApplyErrors] = useState<string[]>([]);
  const [pendingApplyMode, setPendingApplyMode] = useState<ApplyMode | null>(null);
  const [applyNotice, setApplyNotice] = useState<{ text: string; undoable: boolean } | null>(null);

  const queryGuide = searchParams.get('guide');
  const queryStage = searchParams.get('stage');
  const queryKey = `${queryGuide ?? ''}|${queryStage ?? ''}`;
  const lastQueryKeyRef = useRef(queryKey);

  const syncTargetQuery = (state: UpgradeTargetState | null) => {
    let nextGuide: string | null = null;
    let nextStage: string | null = null;
    if (state?.kind === 'atlas') {
      const guide = guides.find((g) => g.id === state.guideId);
      nextGuide = guide?.slug ?? state.guideId;
      nextStage = state.stageId;
    }
    const nextKey = `${nextGuide ?? ''}|${nextStage ?? ''}`;
    lastQueryKeyRef.current = nextKey;
    if (nextKey === queryKey) return;
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev);
      if (nextGuide) params.set('guide', nextGuide); else params.delete('guide');
      if (nextStage) params.set('stage', nextStage); else params.delete('stage');
      return params;
    }, { replace: true });
  };

  // Follow external query changes (same build, new ?guide=&stage= link) without fighting our own URL sync.
  useEffect(() => {
    if (lastQueryKeyRef.current === queryKey) return;
    lastQueryKeyRef.current = queryKey;
    if (!queryGuide && !queryStage) return;
    const res = resolveInitialUpgradeTarget({
      queryGuide, queryStage, persisted: readAtlasPlanTarget(build.id), guides, build, data, index,
    });
    setTargetState(targetStateFromTarget(res.target));
    setTargetNotice(res.notice);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryKey]);

  const target: UpgradeTarget | null = useMemo(
    () => resolveTargetState(targetState, guides, builds, data),
    [targetState, guides, builds, data],
  );
  const currentGuide = target?.kind === 'atlas' ? target.guide : null;
  const currentStage = target?.kind === 'atlas' ? target.stage : null;

  const plan = useMemo(
    () => (target ? buildUpgradePlan(build, target.build, data, index) : null),
    [build, target, data, index],
  );
  const targetOrigin = useMemo(() => (target ? targetOriginFor(target) : null), [target]);
  const planKey = plan && target ? `${targetKey(target)}|${plan.fromFingerprint}|${plan.targetFingerprint}` : 'none';

  useEffect(() => {
    setRawSelected(null);
    setApplyErrors([]);
    setPendingApplyMode(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planKey]);

  const selection = useMemo(
    () => (plan ? resolveUpgradeSelection(plan, rawSelected) : null),
    [plan, rawSelected],
  );
  const preview = useMemo(() => {
    if (!plan || !target || !selection) return null;
    return applyUpgradeActions(build, target.build, plan, selection.effectiveIds, data, index, { targetOrigin });
  }, [build, target, plan, selection, data, index, targetOrigin]);

  const originResolution = useMemo(() => resolveGuideOrigin(build, data), [build, data]);
  const originStage = originResolution?.stage ?? null;
  const originNextId = originResolution && originStage ? nextGuideStageId(originResolution.guide, originStage.id) : null;
  const originNextStage = originResolution && originNextId ? atlasGuideStage(originResolution.guide, originNextId) : null;
  const isOnTarget = !!target && buildsShareLoadout(build, target.build, data);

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

  const selectAtlasStage = (guide: typeof guides[number], stageId: string) => {
    if (!isAtlasGuideStageId(stageId)) return;
    const stage = atlasGuideStage(guide, stageId);
    if (!stage) return;
    const next: UpgradeTargetState = { kind: 'atlas', guideId: guide.id, stageId: stage.id };
    setTargetState(next);
    setTargetNotice(null);
    setApplyErrors([]);
    setApplyNotice(null);
    writeAtlasPlanTarget(build.id, { guideId: guide.id, guideRevision: guide.revision, targetStageId: stage.id });
    syncTargetQuery(next);
  };

  const selectGuide = (guideId: string) => {
    const guide = guides.find((g) => g.id === guideId);
    if (!guide) return;
    const stageId = defaultStageIdForGuide(guide, build, data, index) ?? guideStagesOf(guide)[0]?.id ?? null;
    if (stageId) selectAtlasStage(guide, stageId);
  };

  const selectBuildTarget = (value: string) => {
    let next: UpgradeTargetState | null = null;
    if (value.startsWith('saved:')) next = { kind: 'saved', buildId: value.slice('saved:'.length) };
    else if (value.startsWith('shared:')) next = { kind: 'shared', recordId: value.slice('shared:'.length) };
    if (!next) return;
    setTargetState(next);
    setTargetNotice(null);
    setApplyErrors([]);
    setApplyNotice(null);
    // A saved/shared target is not an Atlas guide revision target; clear guide query params.
    syncTargetQuery(null);
  };

  const doApply = (ids: string[]) => {
    if (!plan || !target) return;
    const result = applyUpgradeActions(build, target.build, plan, ids, data, index, { targetOrigin });
    if (!result.ok) {
      setApplyErrors(result.errors);
      setPendingApplyMode(null);
      return;
    }
    const next = finalizeUpgradeBuild(result, target);
    updateBuild(build.id, () => next, { coalesceKey: targetCoalesceKey(target) });
    setPendingApplyMode(null);
    setApplyErrors([]);
    const count = result.appliedActionIds.length;
    setApplyNotice({
      text: `Applied ${count} action${count === 1 ? '' : 's'}${result.exact ? ' — now on target.' : ' — partially upgraded.'}`,
      undoable: true,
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
    const result = applyUpgradeActions(build, target.build, plan, selection.effectiveIds, data, index, { targetOrigin });
    if (!result.ok) {
      setApplyErrors(result.errors);
      return;
    }
    const next = finalizeUpgradeBuild(result, target);
    const hasChanges = !plan.summary.empty && selection.effectiveIds.length > 0;
    const name = uniqueBuildName(builds.map((b) => b.name), upgradeCopyName(build.name, target, hasChanges));
    const created = importBuild({ ...next, name });
    setApplyNotice(null);
    navigate(`/build/${created.id}`);
  };

  const optimizeForStage = () => {
    if (!target || target.kind !== 'atlas') return;
    navigate(`/build/${build.id}/optimize`, {
      state: stageOptimizeRouteState(target.stage.id, 'upgrade', target.guide.id),
    });
  };

  const handleUndo = () => {
    undoBuild(build.id);
    setApplyNotice({ text: 'Last upgrade undone.', undoable: false });
  };

  const pendingSelection = pendingApplyMode && plan
    ? (pendingApplyMode === 'all' ? resolveUpgradeSelection(plan, null) : selection)
    : null;
  const groups = plan ? groupUpgradeActions(plan.actions) : [];
  const env = target?.kind === 'atlas' ? STAGE_ENVELOPES[target.stage.id] : null;

  return (
    <div className="upgrade-page">
      <BuildWorkspaceNav build={build} />
      <header className="upgrade-head">
        <div className="upgrade-head-inner">
          <div className="upgrade-head-main">
            <div className="upgrade-title-row">
              <span className="upgrade-kicker">Upgrade plan</span>
              <h1>{build.name || 'Untitled build'}</h1>
              {spec && <span className="spec-tag">{spec.name}</span>}
              {isOnTarget && (
                <span className="upgrade-on-target-badge" title="This build matches the selected target snapshot">
                  <CheckCircle2 size={12} aria-hidden="true" /> On target
                </span>
              )}
            </div>
            <div className="upgrade-head-meta">
              {originResolution && originStage && originResolution.exact && (
                <span className="upgrade-on-stage-pill">
                  On stage: {originResolution.guide.name} · {ATLAS_STAGE_META[originStage.id].label}
                </span>
              )}
              {originResolution && originStage && !originResolution.exact && (
                <span className="upgrade-on-stage-pill is-edited">
                  Locally edited from {originResolution.guide.name} · {ATLAS_STAGE_META[originStage.id].label}
                </span>
              )}
              {target && (
                <span className="upgrade-target-pill">
                  Target: {target.kind === 'atlas'
                    ? `${target.guide.name} · ${ATLAS_STAGE_META[target.stage.id].label}`
                    : target.label}
                </span>
              )}
            </div>
          </div>
          <div className="upgrade-head-actions">
            <button
              type="button"
              className="btn btn-sm btn-ghost upgrade-undo-btn"
              onClick={handleUndo}
              disabled={!canUndo(build.id)}
              title="Undo the last change to this build"
            >
              <Undo2 size={13} aria-hidden="true" /> Undo
            </button>
            <Link to={`/build/${build.id}`} className="btn btn-sm upgrade-head-link">
              <PencilRuler size={13} aria-hidden="true" /> Edit build
            </Link>
            <Link to={`/build/${build.id}/numbers`} className="btn btn-sm upgrade-head-link">
              Numbers
            </Link>
            <Link to={`/build/${build.id}/playbook`} className="btn btn-sm upgrade-head-link">
              <FileText size={13} aria-hidden="true" /> Playbook
            </Link>
          </div>
        </div>
      </header>

      <div className="page-wrap upgrade-body">
        {targetNotice && (
          <div className="upgrade-banner upgrade-banner-warn" role="status">
            <AlertTriangle size={14} aria-hidden="true" />
            <span>{targetNotice}</span>
            <button type="button" className="link-btn upgrade-banner-dismiss" onClick={() => setTargetNotice(null)}>Dismiss</button>
          </div>
        )}
        {applyNotice && (
          <div className="upgrade-banner upgrade-banner-ok" role="status">
            <CheckCircle2 size={14} aria-hidden="true" />
            <span>{applyNotice.text}</span>
            {applyNotice.undoable && (
              <button
                type="button"
                className="btn btn-sm btn-gold upgrade-notice-undo"
                onClick={handleUndo}
                disabled={!canUndo(build.id)}
              >
                <Undo2 size={12} aria-hidden="true" /> Undo
              </button>
            )}
            <button type="button" className="link-btn upgrade-banner-dismiss" onClick={() => setApplyNotice(null)}>Dismiss</button>
          </div>
        )}

        {originResolution && originStage && originResolution.exact && (
          <div className="upgrade-stage-banner" role="status">
            <div className="upgrade-stage-banner-main">
              <span className="upgrade-stage-banner-kicker">On stage</span>
              <strong>{originResolution.guide.name} · {ATLAS_STAGE_META[originStage.id].label}</strong>
              <span className="upgrade-stage-banner-sub">{ATLAS_STAGE_META[originStage.id].summary}</span>
            </div>
            {originNextStage && (
              <button
                type="button"
                className="btn btn-sm btn-gold"
                onClick={() => selectAtlasStage(originResolution.guide, originNextStage.id)}
              >
                Next stage target: {ATLAS_STAGE_META[originNextStage.id].label} <ArrowRight size={13} aria-hidden="true" />
              </button>
            )}
          </div>
        )}

        <section className="upgrade-target-card" aria-label="Upgrade target selection">
          <div className="upgrade-target-row">
            <label className="upgrade-field">
              <span>Atlas build guide</span>
              <select
                className="select select-sm"
                aria-label="Target Atlas build guide"
                value={targetState?.kind === 'atlas' ? targetState.guideId : ''}
                onChange={(e) => selectGuide(e.target.value)}
              >
                <option value="">Choose an Atlas build guide…</option>
                {guideOptions.some((o) => o.specMatched) && (
                  <optgroup label="Matches your specialization">
                    {guideOptions.filter((o) => o.specMatched).map(({ guide }) => (
                      <option key={guide.id} value={guide.id}>{guide.name} · {guide.specName}</option>
                    ))}
                  </optgroup>
                )}
                {guideOptions.some((o) => !o.specMatched) && (
                  <optgroup label="Other Atlas builds">
                    {guideOptions.filter((o) => !o.specMatched).map(({ guide }) => (
                      <option key={guide.id} value={guide.id}>{guide.name} · {guide.specName}</option>
                    ))}
                  </optgroup>
                )}
              </select>
            </label>
            <label className="upgrade-field">
              <span>Stage</span>
              <select
                className="select select-sm"
                aria-label="Target guide stage"
                disabled={!currentGuide}
                value={target?.kind === 'atlas' ? target.stage.id : ''}
                onChange={(e) => {
                  if (currentGuide) selectAtlasStage(currentGuide, e.target.value);
                }}
              >
                {!currentGuide && <option value="">Choose a guide first</option>}
                {currentGuide && guideStagesOf(currentGuide).map((s) => (
                  <option key={s.id} value={s.id}>
                    {ATLAS_STAGE_META[s.id].label} · {ATLAS_STAGE_META[s.id].band} — RD target {s.rdTarget}
                  </option>
                ))}
              </select>
            </label>
            <label className="upgrade-field upgrade-field-build">
              <span>Or target a saved / shared build</span>
              <select
                className="select select-sm"
                aria-label="Target saved or shared build"
                value={targetState?.kind === 'saved'
                  ? `saved:${targetState.buildId}`
                  : targetState?.kind === 'shared'
                    ? `shared:${targetState.recordId}`
                    : ''}
                onChange={(e) => selectBuildTarget(e.target.value)}
              >
                <option value="">Choose a saved or shared build…</option>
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
                {savedOptions.length === 0 && sharedOptions.length === 0 && (
                  <option value="" disabled>No saved or shared builds yet</option>
                )}
              </select>
            </label>
          </div>
          {currentGuide && currentStage ? (
            <p className="upgrade-stage-hint">
              <strong>{ATLAS_STAGE_META[currentStage.id].stageLabel}</strong> · RD target {currentStage.rdTarget} — {currentStage.headline}
            </p>
          ) : guides.length === 0 ? (
            <p className="upgrade-stage-hint muted">
              No Atlas build guides in this data snapshot yet. You can still target a saved build, or <Link to="/">create one</Link>.
            </p>
          ) : null}
        </section>

        {!target ? (
          <section className="upgrade-panel upgrade-empty" aria-label="Choose an upgrade target">
            <EmptyState
              icon={<ArrowUpRight size={20} aria-hidden="true" />}
              title="Choose an upgrade target"
              action={guides.length > 0
                ? <Link to="/?tab=guides" className="btn"><BookOpen size={13} aria-hidden="true" /> Browse Atlas builds</Link>
                : <Link to="/" className="btn">Back to builds</Link>}
            >
              Pick an Atlas build guide stage, or target one of your saved builds
              {sharedBuilds.length > 0 ? ' or a Shared build' : ''} above to compare snapshots and apply changes selectively.
            </EmptyState>
          </section>
        ) : (
          <>
            <section className="upgrade-target-summary" aria-label="Selected target summary">
              <div className="upgrade-target-summary-head">
                <div className="upgrade-target-summary-title">
                  <span className="upgrade-kicker">
                    {target.kind === 'atlas' ? 'Atlas build target' : target.kind === 'saved' ? 'Saved build target' : 'Shared build target'}
                  </span>
                  <h2>
                    {target.kind === 'atlas'
                      ? `${target.guide.name} · ${ATLAS_STAGE_META[target.stage.id].label}`
                      : target.label}
                  </h2>
                  <div className="upgrade-target-badges">
                    {target.kind === 'atlas' && (
                      <>
                        <span className="atlas-badge"><BookOpen size={11} aria-hidden="true" /> Atlas curated</span>
                        <span className="guide-chip">{target.guide.specName}</span>
                        <span className="guide-chip">{evidenceLabel(target.guide.evidence)}</span>
                        <span className="guide-chip">Revision {target.guide.revision}</span>
                      </>
                    )}
                    {target.kind === 'saved' && (
                      <span className="guide-chip">
                        {target.build.specializationId
                          ? index.specById.get(target.build.specializationId)?.name ?? 'Unknown specialization'
                          : 'No specialization'}
                      </span>
                    )}
                    {target.kind === 'shared' && (
                      <span className="guide-chip">{sharedSpecLabel(target.record)} · {target.record.stageLabel || stageFilterFor(target.record.stage).label}</span>
                    )}
                  </div>
                </div>
              </div>
              {target.kind === 'atlas' ? (
                <>
                  <p className="upgrade-target-headline">
                    <strong>RD target {target.stage.rdTarget}</strong> · {target.stage.headline}
                  </p>
                  <p className="upgrade-target-desc">{target.stage.summary}</p>
                  {env && (
                    <div className="upgrade-envelope">
                      <div className="guide-chip-row">
                        <span className="guide-chip">Artifacts ≤ T{env.maxArtifactTier}{env.allowExtraUpgrade ? ' + extra' : ''}</span>
                        <span className="guide-chip">Gems ≤ T{env.maxGemTier}</span>
                        <span className="guide-chip">{env.maxRelicRank > 0 ? `Relics ≤ rank ${env.maxRelicRank}` : 'No Relics'}</span>
                        <span className="guide-chip">{env.maxCardTier > 0 ? `Cards ≤ Tier ${env.maxCardTier}` : 'No cards'}</span>
                        <span className="guide-chip">{env.allowNether ? 'Nether allowed' : 'No Nether'}</span>
                        <span className="guide-chip">{env.allowGuilds ? 'Guilds allowed' : 'No Guilds'}</span>
                        <span className="guide-chip">{env.allowAnointments ? 'Anointments allowed' : 'No Anointments'}</span>
                        <span className="guide-chip">{env.allowAscension ? 'Ascension allowed' : 'No Ascension'}</span>
                      </div>
                      <p className="upgrade-envelope-note">{stageEnvelopeSummary(target.stage.id)}</p>
                    </div>
                  )}
                </>
              ) : (
                <p className="upgrade-target-desc">
                  {target.kind === 'saved'
                    ? 'Comparing this build to the saved build snapshot. Names, notes and ids stay on your build.'
                    : 'Comparing this build to the Shared build snapshot. Names, notes and ids stay on your build.'}
                </p>
              )}
            </section>

            {plan && target && selection && plan.summary.empty ? (
              <section className="upgrade-panel upgrade-on-target" role="status" aria-label="Already on target">
                <div className="upgrade-on-target-head">
                  <CheckCircle2 size={20} aria-hidden="true" />
                  <div>
                    <h2>Already on target</h2>
                    <p>This build’s loadout already matches the selected target snapshot. There are no upgrade actions to apply.</p>
                  </div>
                </div>
                <div className="row-wrap upgrade-on-target-actions">
                  <button type="button" className="btn upgrade-save-new" onClick={saveAsNew}>
                    Save copy
                  </button>
                  <Link to={`/build/${build.id}/playbook`} className="btn">
                    <FileText size={13} aria-hidden="true" /> Open Playbook
                  </Link>
                  {target.kind === 'atlas' && (
                    <button
                      type="button"
                      className="btn btn-gold upgrade-optimize-btn"
                      onClick={optimizeForStage}
                      title={`Open Optimize with the ${ATLAS_STAGE_META[target.stage.id].label} planning-envelope caps`}
                    >
                      <FlaskConical size={13} aria-hidden="true" /> Optimize for this stage
                    </button>
                  )}
                </div>
              </section>
            ) : plan && target && selection ? (
              <div className="upgrade-plan">
                <section className="upgrade-cost-strip" aria-label="Selected upgrade totals">
                  <div className="upgrade-cost-chips">
                    {upgradeCostChips(selection.summary.cost, { includeZero: true }).map((chip) => (
                      <span className={`upgrade-cost-chip${chip.value > 0 ? ' has-value' : ''}`} key={chip.key}>
                        <em>{chip.label}</em>
                        <strong>{chip.text}</strong>
                      </span>
                    ))}
                  </div>
                  {selection.summary.cost.unmodeled.length > 0 && (
                    <p className="upgrade-unmodeled">
                      <strong>Unmodeled costs:</strong> {selection.summary.cost.unmodeled.join(' ')}
                    </p>
                  )}
                </section>

                <section className="upgrade-plan-panel" aria-label="Upgrade actions">
                  <div className="upgrade-plan-toolbar">
                    <div className="upgrade-plan-toolbar-left">
                      <span className="upgrade-count">
                        <strong>{selection.actions.length}</strong> of {plan.actions.length} action{plan.actions.length === 1 ? '' : 's'} selected
                        {selection.autoIds.length > 0 ? ` · ${selection.autoIds.length} auto prerequisite${selection.autoIds.length === 1 ? '' : 's'}` : ''}
                      </span>
                      <button type="button" className="link-btn upgrade-select-all" onClick={() => setRawSelected(null)}>
                        Select all
                      </button>
                      <button type="button" className="link-btn upgrade-select-none" onClick={() => setRawSelected(new Set<string>())}>
                        None
                      </button>
                    </div>
                    <div className="upgrade-plan-toolbar-right">
                      <button
                        type="button"
                        className="btn btn-sm upgrade-apply-all"
                        onClick={() => requestApply('all')}
                        disabled={plan.actions.length === 0}
                      >
                        Apply all
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-primary upgrade-apply-selected"
                        onClick={() => requestApply('selected')}
                        disabled={selection.actions.length === 0}
                      >
                        Apply selected
                      </button>
                      <button type="button" className="btn btn-sm upgrade-save-new" onClick={saveAsNew}>
                        Save as new build
                      </button>
                      {target.kind === 'atlas' && (
                        <button
                          type="button"
                          className="btn btn-sm btn-gold upgrade-optimize-btn"
                          onClick={optimizeForStage}
                          title={`Open Optimize with the ${ATLAS_STAGE_META[target.stage.id].label} planning-envelope caps`}
                        >
                          <FlaskConical size={13} aria-hidden="true" /> Optimize for this stage
                        </button>
                      )}
                    </div>
                  </div>

                  {selection.summary.requiresConfirmation && (
                    <div className="upgrade-warning-strip" role="note">
                      <AlertTriangle size={14} aria-hidden="true" />
                      <span>
                        Selected plan includes <strong>{selection.summary.destructiveCount}</strong> destructive and{' '}
                        <strong>{selection.summary.downgradeCount}</strong> downgrade action
                        {selection.summary.destructiveCount + selection.summary.downgradeCount === 1 ? '' : 's'}.
                        You’ll confirm before applying.
                      </span>
                    </div>
                  )}

                  <div className={`upgrade-preview-line${preview && !preview.ok ? ' is-error' : ''}`} role="status">
                    {preview && (
                      <>
                        <span>
                          Preview: {preview.appliedActionIds.length} action{preview.appliedActionIds.length === 1 ? '' : 's'} →{' '}
                          {preview.exact ? 'matches target' : 'partial upgrade (target not reached)'} · legality{' '}
                          {preview.ok
                            ? `OK${preview.warnings.length > 0 ? ` · ${preview.warnings.length} warning${preview.warnings.length === 1 ? '' : 's'}` : ''}`
                            : `${preview.errors.length} error${preview.errors.length === 1 ? '' : 's'}`}
                        </span>
                        {isOnTarget && (
                          <span className="upgrade-on-target-inline"><CheckCircle2 size={12} aria-hidden="true" /> On target</span>
                        )}
                      </>
                    )}
                  </div>

                  {applyErrors.length > 0 && (
                    <div className="upgrade-error-banner" role="alert">
                      <AlertTriangle size={14} aria-hidden="true" />
                      <div>
                        <strong>Apply blocked — validation errors</strong>
                        <ul>
                          {applyErrors.map((err, i) => <li key={i}>{err}</li>)}
                        </ul>
                      </div>
                    </div>
                  )}
                  {preview && !preview.ok && applyErrors.length === 0 && (
                    <div className="upgrade-error-banner is-preview" role="note">
                      <AlertTriangle size={14} aria-hidden="true" />
                      <div>
                        <strong>Selected actions would make the build illegal</strong>
                        <ul>
                          {preview.errors.map((err, i) => <li key={i}>{err}</li>)}
                        </ul>
                      </div>
                    </div>
                  )}

                  <div className="upgrade-groups">
                    {groups.map((group) => {
                      const selectedInGroup = group.actions.filter((a) => selection.effectiveSet.has(a.id)).length;
                      return (
                        <section className="upgrade-group" key={group.category} data-category={group.category}>
                          <header className="upgrade-group-head">
                            <h2>{group.label}</h2>
                            <span>{selectedInGroup}/{group.actions.length} selected</span>
                          </header>
                          <ul className="upgrade-action-list">
                            {group.actions.map((action) => {
                              const checked = selection.effectiveSet.has(action.id);
                              const isAuto = checked && rawSelected != null && !rawSelected.has(action.id);
                              const actionIndex = plan.actions.findIndex((a) => a.id === action.id);
                              const inputId = `upgrade-act-${actionIndex}`;
                              const costChips = upgradeCostChips(action.cost);
                              const warnings = actionWarningLabels(action);
                              return (
                                <li
                                  className={`upgrade-action${checked ? ' is-checked' : ''}${action.destructive ? ' is-destructive' : ''}${action.downgrade ? ' is-downgrade' : ''}`}
                                  key={action.id}
                                  data-action-id={action.id}
                                  data-checked={checked ? 'true' : 'false'}
                                >
                                  <input
                                    id={inputId}
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => setRawSelected((cur) => toggleUpgradeAction(plan, cur, action.id))}
                                    aria-label={`${checked ? 'Uncheck' : 'Check'} ${action.title}`}
                                  />
                                  <label htmlFor={inputId} className="upgrade-action-body">
                                    <span className="upgrade-action-title">{action.title}</span>
                                    <span className="upgrade-action-detail">{action.detail}</span>
                                    {action.requires.length > 0 && (
                                      <span className="upgrade-action-requires">
                                        Requires: {action.requires.map((rid) => plan.actions.find((a) => a.id === rid)?.title ?? rid).join(' · ')}
                                      </span>
                                    )}
                                  </label>
                                  <span className="upgrade-action-meta">
                                    {costChips.map((chip) => (
                                      <span className="upgrade-action-chip" key={chip.key}>
                                        <strong>{chip.text}</strong> {chip.label}
                                      </span>
                                    ))}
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
                            })}
                          </ul>
                        </section>
                      );
                    })}
                  </div>
                </section>
              </div>
            ) : null}
          </>
        )}
      </div>

      <Modal
        open={!!pendingApplyMode}
        onClose={() => setPendingApplyMode(null)}
        title="Confirm destructive upgrades?"
        subtitle={target ? `Applying to “${build.name || 'Untitled build'}” → ${targetShortLabel(target)}` : undefined}
        size="md"
      >
        {pendingSelection && (
          <div className="stack">
            <div className="upgrade-warning-strip" role="alert">
              <AlertTriangle size={14} aria-hidden="true" />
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

function targetShortLabel(target: UpgradeTarget): string {
  if (target.kind === 'atlas') return `${target.guide.name} · ${ATLAS_STAGE_META[target.stage.id].label}`;
  return target.label;
}

import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, Check, CheckCircle2, Copy, FileText, FlaskConical, Gem, Info,
  Layers, PencilRuler, Plus, Shield, Sparkles, Star, Undo2,
} from 'lucide-react';
import { useAppData } from '../../lib/data';
import { useBuild, useBuilds } from '../../lib/store';
import { summarizeIssues, validateBuild } from '../../lib/build';
import {
  ATLAS_STAGE_META, STAGE_ENVELOPES, atlasGuideStage, atlasGuidesOf, buildsShareLoadout, isAtlasGuideStageId, resolveGuideOrigin,
  stageEnvelopeSummary,
} from '../../lib/atlasGuides';
import { applyUpgradeActions, buildUpgradePlan, type UpgradeAction, type UpgradeCostTotals } from '../../lib/progression';
import { sharedBuildsOf, sharedSpecLabel, stageFilterFor } from '../../lib/sharedBuilds';
import type { Build, DataIndexes } from '../../lib/types';
import { CreatureSprite, EmptyState, Modal } from '../../components/ui';
import { Accordion, Chip, StatTile } from '../../components/obsidian';
import { GameIcon } from '../../components/GameIcon';
import { BuildWorkspaceNav } from '../build/BuildWorkspaceNav';
import { guideSpecAccent, stageEnvelopePills, stageShortLabel, uniqueBuildName } from '../guides/guideModel';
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

const ROMAN_SLOTS = ['I', 'II', 'III', 'IV', 'V', 'VI'] as const;

const CLASS_RGB: Record<string, string> = {
  chaos: '240,122,90',
  death: '167,139,250',
  life: '111,207,151',
  nature: '201,192,106',
  sorcery: '111,184,240',
};

function classRgb(klass?: string | null): string {
  return CLASS_RGB[String(klass ?? '').toLowerCase()] ?? '217,181,106';
}

/** Compress "cost is not modeled" notes into short tokens for a single muted line. */
export function compactUnmodeledCosts(notes: readonly string[] | undefined): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of notes ?? []) {
    if (typeof raw !== 'string') continue;
    const text = raw
      .trim()
      .replace(/\s+(?:costs?\s+)?(?:\([^)]*\)\s*)?(?:is|are)\s+not modeled\.?$/i, '')
      .replace(/\s+costs?\s+are\s+not modeled\.?$/i, '')
      .trim();
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(text);
  }
  return out;
}

function costIcon(key: string, size = 14): ReactNode {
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
      return <Layers size={13} aria-hidden="true" />;
    case 'card':
      return <Copy size={13} aria-hidden="true" />;
    case 'guild':
      return <Shield size={13} aria-hidden="true" />;
    case 'gem-spell':
    case 'gem-tier':
    case 'gem-property':
    case 'gem-slots':
    case 'nether':
      return <Gem size={13} aria-hidden="true" />;
    case 'anointment':
    case 'ascension':
      return <Star size={13} aria-hidden="true" />;
    default:
      return <Sparkles size={13} aria-hidden="true" />;
  }
}

interface TargetTile {
  slot: number;
  name: string | null;
  sprite: string | null;
  klass: string | null;
  fusionName: string | null;
  fusionSprite: string | null;
  fusionKlass: string | null;
  title: string;
}

function targetPartyTiles(build: Build, index: DataIndexes): TargetTile[] {
  return Array.from({ length: 6 }, (_, i) => {
    const slot = build.party?.[i];
    const creature = slot?.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
    if (!creature) {
      return {
        slot: i + 1, name: null, sprite: null, klass: null,
        fusionName: null, fusionSprite: null, fusionKlass: null,
        title: `Empty slot ${ROMAN_SLOTS[i]}`,
      };
    }
    const fusion = slot?.fusionId ? index.creatureById.get(slot.fusionId) ?? null : null;
    return {
      slot: i + 1,
      name: creature.name,
      sprite: creature.sprite,
      klass: creature.klass,
      fusionName: fusion?.name ?? null,
      fusionSprite: fusion?.sprite ?? null,
      fusionKlass: fusion?.klass ?? null,
      title: fusion
        ? `Slot ${i + 1} · ${creature.name} · Fusion: ${fusion.name}`
        : `Slot ${i + 1} · ${creature.name}`,
    };
  });
}

function sumGroupCosts(actions: readonly UpgradeAction[]): UpgradeCostTotals {
  const totals: UpgradeCostTotals = {
    brimstone: 0, piety: 0, perkPoints: 0, cardCopies: 0, guildRanks: 0, netherRarity: 0, unmodeled: [],
  };
  for (const action of actions) {
    totals.brimstone += Math.max(0, action.cost.brimstone ?? 0);
    totals.piety += Math.max(0, action.cost.piety ?? 0);
    totals.perkPoints += Math.max(0, action.cost.perkPoints ?? 0);
    totals.cardCopies += Math.max(0, action.cost.cardCopies ?? 0);
    totals.guildRanks += Math.max(0, action.cost.guildRanks ?? 0);
    totals.netherRarity += Math.max(0, action.cost.netherRarity ?? 0);
  }
  return totals;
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
  const targetValidation = useMemo(
    () => (target ? summarizeIssues(validateBuild(target.build, data, index)) : null),
    [target, data, index],
  );
  const targetTiles = useMemo(
    () => (target ? targetPartyTiles(target.build, index) : []),
    [target, index],
  );
  const targetFilled = target ? (target.build.party ?? []).filter((s) => !!s?.creatureId).length : 0;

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
  const unmodeledFull = plan?.summary.cost.unmodeled ?? [];
  const unmodeledShort = compactUnmodeledCosts(unmodeledFull);
  const unmodeledLine = unmodeledShort.length > 4
    ? [...unmodeledShort.slice(0, 4), `+${unmodeledShort.length - 4} more`]
    : unmodeledShort;
  const targetAccent = target?.kind === 'atlas'
    ? guideSpecAccent(target.guide)
    : guideSpecAccent({ specializationId: target?.build.specializationId ?? '' });
  const onStageLabel = originResolution && originStage ? ATLAS_STAGE_META[originStage.id].label : null;
  const targetLabelShort = target
    ? (target.kind === 'atlas' ? ATLAS_STAGE_META[target.stage.id].label : target.label)
    : null;
  const guideSelectValue = targetState?.kind === 'atlas' ? targetState.guideId : '';
  const stageSelectValue = target?.kind === 'atlas' ? target.stage.id : '';
  const selectedGuideTitle = guideOptions.find((o) => o.guide.id === guideSelectValue)?.guide.name;
  const selectedStageTitle = currentGuide && currentStage
    ? `${ATLAS_STAGE_META[currentStage.id].label} · ${ATLAS_STAGE_META[currentStage.id].band}`
    : undefined;

  return (
    <div className="upgrade-page">
      <BuildWorkspaceNav build={build} />
      <header className="upgrade-head">
        <div className="page-wrap upgrade-head-row">
          <div className="upgrade-head-main">
            <div className="upgrade-head-top">
              <span className="upgrade-kicker">Upgrade plan</span>
              <div className="upgrade-path" aria-label="Upgrade path">
                <span className="upgrade-path-k">On stage:</span>
                {originResolution && originStage ? (
                  <span
                    className={`upgrade-on-stage-pill${originResolution.exact ? '' : ' is-edited'}`}
                    title={`${originResolution.guide.name} · ${ATLAS_STAGE_META[originStage.id].stageLabel}${originResolution.exact ? '' : ' · locally edited'}`}
                  >
                    {ATLAS_STAGE_META[originStage.id].label}
                    {!originResolution.exact && <em> · edited</em>}
                  </span>
                ) : (
                  <span className="upgrade-on-stage-pill is-none" title="This build is not on an Atlas guide stage">—</span>
                )}
                <span className="upgrade-path-arrow" aria-hidden="true"><i /><ArrowRight size={13} /></span>
                <span className="upgrade-path-k">Target:</span>
                {target ? (
                  <span
                    className="upgrade-target-pill"
                    title={target.kind === 'atlas' ? `${target.guide.name} · ${ATLAS_STAGE_META[target.stage.id].stageLabel}` : target.label}
                  >
                    {targetLabelShort}
                  </span>
                ) : (
                  <span className="upgrade-target-pill is-empty">Not chosen</span>
                )}
                {isOnTarget && (
                  <span className="upgrade-on-target-badge" title="This build matches the selected target snapshot">
                    <CheckCircle2 size={12} aria-hidden="true" /> On target
                  </span>
                )}
              </div>
            </div>
            <div className="upgrade-head-meta">
              {originResolution && originStage ? (
                <span className={`upgrade-head-origin${originResolution.exact ? '' : ' is-edited'}`}>
                  {originResolution.exact ? 'On stage' : 'Locally edited from'} {originResolution.guide.name} · {ATLAS_STAGE_META[originStage.id].stageLabel}
                </span>
              ) : (
                <span className="upgrade-head-origin">{build.name || 'Untitled build'}{spec ? ` · ${spec.name}` : ''}</span>
              )}
            </div>
          </div>
          <div className="upgrade-head-side">
            {originResolution && originStage && originNextStage && (
              <button
                type="button"
                className="btn upgrade-next-chip"
                onClick={() => selectAtlasStage(originResolution.guide, originNextStage.id)}
                title={`Set ${ATLAS_STAGE_META[originNextStage.id].label} as the upgrade target`}
              >
                Next stage: {ATLAS_STAGE_META[originNextStage.id].label} <ArrowRight size={13} aria-hidden="true" />
              </button>
            )}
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
              <Link to={`/build/${build.id}`} className="btn btn-sm btn-ghost upgrade-head-link">
                <PencilRuler size={13} aria-hidden="true" /> Edit build
              </Link>
              <Link to={`/build/${build.id}/numbers`} className="btn btn-sm btn-ghost upgrade-head-link">
                Numbers
              </Link>
              <Link to={`/build/${build.id}/playbook`} className="btn btn-sm btn-ghost upgrade-head-link">
                <FileText size={13} aria-hidden="true" /> Playbook
              </Link>
            </div>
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
              <strong>{originResolution.guide.name} · {ATLAS_STAGE_META[originStage.id].stageLabel}</strong>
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
            <label className="upgrade-field upgrade-field-guide">
              <span className="upgrade-field-label">Guide</span>
              <select
                className="obs-field upgrade-select"
                aria-label="Target Atlas build guide"
                title={selectedGuideTitle ?? 'Choose an Atlas build guide'}
                value={guideSelectValue}
                onChange={(e) => selectGuide(e.target.value)}
              >
                <option value="">Choose an Atlas guide…</option>
                {guideOptions.some((o) => o.specMatched) && (
                  <optgroup label="Matches your specialization">
                    {guideOptions.filter((o) => o.specMatched).map(({ guide }) => (
                      <option key={guide.id} value={guide.id}>{guide.name}</option>
                    ))}
                  </optgroup>
                )}
                {guideOptions.some((o) => !o.specMatched) && (
                  <optgroup label="Other Atlas builds">
                    {guideOptions.filter((o) => !o.specMatched).map(({ guide }) => (
                      <option key={guide.id} value={guide.id}>{guide.name}</option>
                    ))}
                  </optgroup>
                )}
              </select>
            </label>
            <label className="upgrade-field upgrade-field-stage">
              <span className="upgrade-field-label">Stage</span>
              <select
                className="obs-field upgrade-select"
                aria-label="Target guide stage"
                title={selectedStageTitle ?? 'Choose a guide first'}
                disabled={!currentGuide}
                value={stageSelectValue}
                onChange={(e) => {
                  if (currentGuide) selectAtlasStage(currentGuide, e.target.value);
                }}
              >
                {!currentGuide && <option value="">Choose a guide first</option>}
                {currentGuide && guideStagesOf(currentGuide).map((s) => (
                  <option key={s.id} value={s.id}>
                    {ATLAS_STAGE_META[s.id].label} · {ATLAS_STAGE_META[s.id].band}
                  </option>
                ))}
              </select>
            </label>
            <label className="upgrade-field upgrade-field-build">
              <span className="upgrade-field-label">Build</span>
              <select
                className="obs-field upgrade-select"
                aria-label="Target saved or shared build"
                value={targetState?.kind === 'saved'
                  ? `saved:${targetState.buildId}`
                  : targetState?.kind === 'shared'
                    ? `shared:${targetState.recordId}`
                    : ''}
                onChange={(e) => selectBuildTarget(e.target.value)}
              >
                <option value="">Choose a saved/shared build…</option>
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
          <section className="upgrade-panel upgrade-empty obs-panel" aria-label="Choose an upgrade target">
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
            <section className="upgrade-target-summary obs-panel" aria-label="Selected target summary">
              <div className="upgrade-target-summary-head">
                <div className="upgrade-target-summary-title">
                  <span className="upgrade-kicker">{target.kind === 'atlas' ? 'Target build' : target.kind === 'saved' ? 'Saved build target' : 'Shared build target'}</span>
                  <h2>
                    {target.kind === 'atlas'
                      ? `${target.guide.name} · ${ATLAS_STAGE_META[target.stage.id].label}`
                      : target.label}
                  </h2>
                  <div className="upgrade-target-badges">
                    {target.kind === 'atlas' && (
                      <>
                        <Chip tone="gold" className="up-chip" icon={<Sparkles size={11} aria-hidden="true" />}>Atlas guide</Chip>
                        <Chip
                          className="up-chip up-spec-chip"
                          style={{ '--sc-rgb': targetAccent.rgb, '--sc2': targetAccent.c2 } as CSSProperties}
                        >
                          <i aria-hidden="true" />{target.guide.specName}
                        </Chip>
                        <Chip className="up-chip up-stage-chip">{ATLAS_STAGE_META[target.stage.id].label} · {ATLAS_STAGE_META[target.stage.id].band}</Chip>
                      </>
                    )}
                    {target.kind === 'saved' && (
                      <Chip className="up-chip">
                        {target.build.specializationId
                          ? index.specById.get(target.build.specializationId)?.name ?? 'Unknown specialization'
                          : 'No specialization'}
                      </Chip>
                    )}
                    {target.kind === 'shared' && (
                      <Chip className="up-chip">{sharedSpecLabel(target.record)} · {target.record.stageLabel || stageFilterFor(target.record.stage).label}</Chip>
                    )}
                    {targetValidation && (targetValidation.error > 0 ? (
                      <Chip tone="danger" className="up-chip">{targetValidation.error} error{targetValidation.error === 1 ? '' : 's'}</Chip>
                    ) : (
                      <Chip tone="success" className="up-chip"><span className="up-dot-ok" aria-hidden="true" /> Legal</Chip>
                    ))}
                  </div>
                </div>
              </div>
              {target.kind === 'atlas' ? (
                <>
                  <p className="upgrade-target-headline">
                    <strong>RD target {target.stage.rdTarget}</strong> · {target.stage.headline}
                  </p>
                  <p className="upgrade-target-desc">{target.stage.summary}</p>
                </>
              ) : (
                <p className="upgrade-target-desc">
                  {target.kind === 'saved'
                    ? 'Comparing this build to the saved build snapshot. Names, notes and ids stay on your build.'
                    : 'Comparing this build to the Shared build snapshot. Names, notes and ids stay on your build.'}
                </p>
              )}
              <div className="upgrade-target-party" aria-label={`Target party lineup${target.kind === 'atlas' ? `, ${ATLAS_STAGE_META[target.stage.id].label} snapshot` : ''}`}>
                <span className="up-tcp-label">Target party <b>{targetFilled}/6</b></span>
                <div className="up-tcp-tiles build-party">
                  {targetTiles.map((t) => (t.name ? (
                    <span
                      className="up-tcp-t build-party-chip"
                      key={t.slot}
                      style={{ '--sc-rgb': classRgb(t.klass) } as CSSProperties}
                      title={t.title}
                    >
                      <span className="up-tcp-r" aria-hidden="true">{ROMAN_SLOTS[t.slot - 1]}</span>
                      <CreatureSprite name={t.name} sprite={t.sprite} klass={t.klass} size="sm" />
                      {t.fusionName && (
                        <span className="up-tcp-p" aria-hidden="true">
                          <CreatureSprite name={t.fusionName} sprite={t.fusionSprite} klass={t.fusionKlass} size="xs" />
                        </span>
                      )}
                    </span>
                  ) : (
                    <span className="up-tcp-t is-empty" key={t.slot} title={t.title}>
                      <span className="up-tcp-r" aria-hidden="true">{ROMAN_SLOTS[t.slot - 1]}</span>
                      <Plus size={12} aria-hidden="true" />
                    </span>
                  )))}
                </div>
                <span className="up-tcp-meta">
                  {target.kind === 'atlas' ? `${ATLAS_STAGE_META[target.stage.id].label} snapshot · slots I–VI` : 'Selected build · slots I–VI'}
                </span>
              </div>
              {target.kind === 'atlas' && env && (
                <div className="g-envelopes up-envelopes" aria-label={`${ATLAS_STAGE_META[target.stage.id].label} stage planning envelope`} title={stageEnvelopeSummary(target.stage.id)}>
                  {stageEnvelopePills(target.stage.id).map((pill) => {
                    if (pill.kind === 'flag') {
                      return (
                        <span key={pill.key} className={`g-env${pill.on ? ' is-on' : ' is-off'}`}>
                          {pill.on ? <Check size={11} aria-hidden="true" /> : <span className="up-env-x" aria-hidden="true">×</span>}
                          {pill.on ? pill.label : `No ${pill.label}`}
                        </span>
                      );
                    }
                    if (pill.value === 'None') {
                      return (
                        <span key={pill.key} className="g-env is-off">
                          <span className="up-env-x" aria-hidden="true">×</span> No {pill.label}
                        </span>
                      );
                    }
                    return (
                      <span key={pill.key} className="g-env">
                        <span>{pill.label}</span>{' '}
                        <b>{pill.value}</b>
                      </span>
                    );
                  })}
                </div>
              )}
              {unmodeledShort.length > 0 && (
                <p className="up-tc-caveat" title={unmodeledFull.join(' ')}>
                  <Info size={12} aria-hidden="true" />
                  <span>Unmodeled: {unmodeledLine.join(' · ')} — not priced.</span>
                </p>
              )}
            </section>

            {plan && target && selection && plan.summary.empty ? (
              <section className="upgrade-panel upgrade-on-target obs-panel" role="status" aria-label="Already on target">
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
                  <div className="upgrade-tiles" role="group" aria-label="Planned cost">
                    {upgradeCostChips(selection.summary.cost, { includeZero: true }).map((chip) => (
                      <StatTile
                        key={chip.key}
                        className={`up-stat-tile up-stat-${chip.key}${chip.value > 0 ? ' has-value' : ''}`}
                        label={chip.label}
                        value={chip.text}
                        icon={<span className="up-tile-ic">{costIcon(chip.key, 13)}</span>}
                        animateKey={`${chip.key}:${chip.value}`}
                        title={`${chip.label}: ${chip.text}`}
                      />
                    ))}
                  </div>
                  {selection.summary.cost.unmodeled.length > 0 && (() => {
                    const notes = compactUnmodeledCosts(selection.summary.cost.unmodeled);
                    const line = notes.length > 4 ? [...notes.slice(0, 4), `+${notes.length - 4} more`] : notes;
                    return (
                      <p className="upgrade-unmodeled" title={selection.summary.cost.unmodeled.join(' ')}>
                        <strong>Unmodeled:</strong> {line.join(' · ')} — not priced.
                      </p>
                    );
                  })()}
                </section>

                <section className="upgrade-plan-panel obs-panel" aria-label="Upgrade actions">
                  <div className="upgrade-plan-toolbar">
                    <div className="upgrade-plan-toolbar-left">
                      <span className="upgrade-count">
                        <strong>{selection.actions.length}</strong> of {plan.actions.length} action{plan.actions.length === 1 ? '' : 's'} selected
                        {selection.autoIds.length > 0 ? ` · ${selection.autoIds.length} auto prerequisite${selection.autoIds.length === 1 ? '' : 's'}` : ''}
                      </span>
                      <span className="upgrade-toolbar-quick">
                        <button type="button" className="link-btn upgrade-select-all" onClick={() => setRawSelected(null)}>
                          Select all
                        </button>
                        <span className="upgrade-toolbar-sep" aria-hidden="true">·</span>
                        <button type="button" className="link-btn upgrade-select-none" onClick={() => setRawSelected(new Set<string>())}>
                          None
                        </button>
                      </span>
                    </div>
                    <div className="upgrade-plan-toolbar-right">
                      <button
                        type="button"
                        className="btn btn-sm btn-primary upgrade-apply-selected"
                        onClick={() => requestApply('selected')}
                        disabled={selection.actions.length === 0}
                      >
                        Apply selected
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost upgrade-apply-all"
                        onClick={() => requestApply('all')}
                        disabled={plan.actions.length === 0}
                      >
                        Apply all
                      </button>
                      <button type="button" className="btn btn-sm upgrade-save-new" onClick={saveAsNew}>
                        <Copy size={13} aria-hidden="true" /> Save as new build
                      </button>
                      {target.kind === 'atlas' && (
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost upgrade-optimize-btn"
                          onClick={optimizeForStage}
                          title={`Open Optimize with the ${ATLAS_STAGE_META[target.stage.id].label} planning-envelope caps`}
                        >
                          <FlaskConical size={13} aria-hidden="true" /> Optimize for this stage
                        </button>
                      )}
                    </div>
                  </div>

                  {(selection.summary.requiresConfirmation || preview) && (
                    <div className="upgrade-alerts">
                      {selection.summary.requiresConfirmation && (
                        <div className="upgrade-warning-strip" role="note">
                          <AlertTriangle size={14} aria-hidden="true" />
                          <span>
                            <strong>{selection.summary.destructiveCount} destructive</strong> action{selection.summary.destructiveCount === 1 ? '' : 's'} ·{' '}
                            <strong>{selection.summary.downgradeCount} downgrade</strong> — you’ll confirm before applying.
                          </span>
                        </div>
                      )}
                      <div className={`upgrade-preview-line${preview && !preview.ok ? ' is-error' : ''}`} role="status">
                        {preview && (
                          <>
                            <span className="up-prev-text">
                              <span className={`up-prev-check${preview.ok ? ' is-ok' : ' is-bad'}`} aria-hidden="true">
                                {preview.ok ? <Check size={11} /> : <AlertTriangle size={11} />}
                              </span>
                              Preview: <strong>{preview.appliedActionIds.length}</strong> action{preview.appliedActionIds.length === 1 ? '' : 's'} ·{' '}
                              {preview.exact ? 'matches target' : 'partial upgrade (target not reached)'} · legality{' '}
                              <strong className={preview.ok ? 'up-prev-ok' : 'up-prev-bad'}>
                                {preview.ok
                                  ? `OK${preview.warnings.length > 0 ? ` · ${preview.warnings.length} warning${preview.warnings.length === 1 ? '' : 's'}` : ''}`
                                  : `${preview.errors.length} error${preview.errors.length === 1 ? '' : 's'}`}
                              </strong>
                            </span>
                            {isOnTarget && (
                              <span className="upgrade-on-target-inline"><CheckCircle2 size={12} aria-hidden="true" /> On target</span>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  )}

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
                      const groupChips = upgradeCostChips(sumGroupCosts(group.actions)).slice(0, 2);
                      const renderActionRow = (action: UpgradeAction) => {
                        const checked = selection.effectiveSet.has(action.id);
                        const isAuto = checked && rawSelected != null && !rawSelected.has(action.id);
                        const actionIndex = plan.actions.findIndex((a) => a.id === action.id);
                        const inputId = `upgrade-act-${actionIndex}`;
                        const costChips = upgradeCostChips(action.cost);
                        const warnings = actionWarningLabels(action);
                        const fromRank = typeof action.from === 'number' ? action.from : null;
                        const toRank = typeof action.to === 'number' ? action.to : null;
                        const isPerk = group.category === 'perk' && fromRank != null && toRank != null;
                        const perkId = isPerk && action.path.startsWith('perkRanks.') ? action.path.slice('perkRanks.'.length) : null;
                        const perk = perkId ? index.perkById.get(perkId) ?? null : null;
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
                              <span className="upgrade-action-title-row">
                                {isPerk ? (
                                  <>
                                    <span className="upgrade-action-title">{perk?.name ?? action.title}</span>
                                    <span className="up-rank-pill" title={`Rank ${fromRank} → ${toRank}`}>
                                      <span>{fromRank}</span>
                                      <ArrowRight size={10} aria-hidden="true" />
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
                              {costChips.length > 0 && (
                                <span className="upgrade-action-cost-pill">
                                  {costChips.map((chip) => (
                                    <span className="upgrade-action-chip" key={chip.key}>
                                      {costIcon(chip.key, 12)}
                                      <strong>{chip.text}</strong>
                                      <span>{costShortLabel(chip.key)}</span>
                                    </span>
                                  ))}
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

                      if (group.category === 'perk-order') {
                        const orderAction = group.actions[0];
                        const orderIds = orderAction && Array.isArray(orderAction.to)
                          ? (orderAction.to as unknown[]).filter((x): x is string => typeof x === 'string')
                          : [];
                        const orderNames = orderIds.map((pid) => index.perkById.get(pid)?.name ?? pid);
                        return (
                          <Accordion
                            key={group.category}
                            className="upgrade-group upgrade-order-group"
                            headClassName="upgrade-group-head upgrade-order-head"
                            title={(
                              <>
                                <span className="upgrade-group-rune is-violet" aria-hidden="true">{groupIcon(group.category)}</span>
                                <h2>{group.label}</h2>
                              </>
                            )}
                            meta={(
                              <span className="upgrade-group-meta">
                                <span className="upgrade-group-count">{selectedInGroup}/{group.actions.length} selected</span>
                              </span>
                            )}
                          >
                            <div className="upgrade-order-body">
                              {orderNames.length > 0 && (
                                <p className="upgrade-order-hint">
                                  Pick order for the {orderNames.length} {currentGuide?.specName ?? spec?.name ?? 'specialization'} perk{orderNames.length === 1 ? '' : 's'} in the {target.kind === 'atlas' ? ATLAS_STAGE_META[target.stage.id].label : 'target'} snapshot.
                                </p>
                              )}
                              {orderNames.length > 0 && (
                                <ol className="upg-order-list">
                                  {orderNames.map((name, i) => (
                                    <li key={`${name}-${i}`}><i aria-hidden="true">{i + 1}</i><span>{name}</span></li>
                                  ))}
                                </ol>
                              )}
                              <ul className="upgrade-action-list">
                                {group.actions.map((action) => renderActionRow(action))}
                              </ul>
                            </div>
                          </Accordion>
                        );
                      }

                      return (
                        <section className="upgrade-group obs-panel" key={group.category} data-category={group.category}>
                          <header className="upgrade-group-head">
                            <span className="upgrade-group-rune" aria-hidden="true">{groupIcon(group.category)}</span>
                            <h2>{group.label}</h2>
                            <span className="upgrade-group-meta">
                              <span className="upgrade-group-count">{selectedInGroup}/{group.actions.length} selected</span>
                              {groupChips.length > 0 && (
                                <span className="upgrade-group-total">
                                  {groupChips.map((chip) => (
                                    <span key={chip.key}><strong>{chip.text}</strong> {chip.label}</span>
                                  ))}
                                </span>
                              )}
                            </span>
                          </header>
                          <ul className="upgrade-action-list">
                            {group.actions.map((action) => renderActionRow(action))}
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

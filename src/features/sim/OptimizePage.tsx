import { useEffect, useMemo, useRef, useState, type SyntheticEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, CheckCircle2, ChevronUp, FlaskConical, Info, Pencil, Play, RotateCcw, Square, X,
} from 'lucide-react';
import { useAppData } from '../../lib/data';
import { useBuild, useBuilds } from '../../lib/store';
import { subscribeOptimizerDataCleared, useOptimizeJobs } from '../../lib/optimizeJobs';
import type { OptimizeJob } from '../../lib/optimizeJobsCore';
import { isLegacyDefaultSimOptions, loadSimOptions } from '../../lib/sim/settings';
import {
  ARCHETYPE_DEFS, ARCHETYPE_IDS, CLASS_NAMES, ORIGIN_IDS, archetypeCreatureIds,
  candidateModeIncludesCustom, encodeCandidatePoolMode, parseCandidatePoolMode, resolveCandidatePool,
  type CandidateMode, type CandidatePoolSelection, type OriginId,
} from '../../lib/sim/candidatePools';
import { resolveDefaultSimOptions } from '../../lib/sim/defaults';
import { STAGE_META, STAGE_PRESET_IDS, isStagePresetId } from '../../lib/stagePresets';
import { evaluateBuild, formatDamage } from '../../lib/sim/evaluate';
import {
  FUSION_POLICIES, OPTIMIZER_MOVES,
  type FusionPolicy, type OptimizerMove, type SimOptions, type SimResult,
} from '../../lib/sim/types';
import {
  EMPTY_OPTIMIZER_CONSTRAINTS, GEAR_POLICIES, PARTNER_POOL_SCOPES, normalizeGoals,
  type GearPolicy, type OptimizeConfig, type OptimizerCandidateResultV2, type OptimizerConstraintsExtended,
  type OptimizerGearCaps, type OptimizerGoalWeights, type OptimizerRequestInput, type PartnerPoolScope,
} from '../../lib/sim/optimizerTypes';
import { defaultOptimizeConfig, resolveOptimizerGearCaps } from '../../lib/sim/optimizer';
import { buildSaveAndCompareNavigation, buildOptimizedCopy as makeOptimizedCopy } from '../../lib/sim/optimizerOutput';
import type { MadeBuildOption } from '../../lib/sim/optimizerCompare';
import {
  clearOptimizeResultState, loadOptimizeConfig, loadOptimizeResultState,
  resetOptimizeConfig, saveOptimizeConfig, saveOptimizeResultState,
  type PersistedOptimizeSnapshot,
} from '../../lib/optimizeStore';
import type { AppData, Build, StagePresetId } from '../../lib/types';
import { BuildWorkspaceNav } from '../build/BuildWorkspaceNav';
import { isStageOptimizeRouteState } from '../upgrade/upgradeLinks';
import { SimSettingsPanel } from '../sim/SimSettingsPanel';
import { CandidatePoolModal, buildCreaturePoolIds } from './CandidatePoolModal';
import { CreatureSprite, EmptyState } from '../../components/ui';
import { Accordion, EmptyDiorama } from '../../components/obsidian';
import { ReplayModal } from './replay';
import { OptimizeLiveStage } from './optimize/OptimizeLiveStage';
import { OptimizeResultPanel } from './optimize/OptimizeResultPanel';
import { OPTIMIZE_JOB_TOAST_SLOT_ID } from './optimize/OptimizeJobsStrip';
import { InfoTip } from '../../components/InfoTip';
import {
  ALL_MOVES_OFF, ALL_MOVES_ON, GOAL_DEFS, LOCK_KEYS, MAX_RD,
  advancedSummary, enabledMoveCount, goalWeightEntries,
  isV2Result, mergeRestoredConfig, normName, normalizeConstraints, normalizeLocks,
  optimizeConfigKey, readGearPolicyRouteState, requestSignature,
} from './optimize/optimizeConfig';
import {
  applyPresetSimOverrides, normalizePresetId, presetDisplayLabel, presetUiDef, presetUiDefs,
} from './optimize/optimizePresetUi';
import {
  loadTheatreSpeed, normalizeTheatreSpeed, saveTheatreSpeed, useTheatrePacing,
} from './optimize/theatrePacing';
import {
  fmtInt, fmtPct, fmtScore, fusionPolicyLabel, gearCapsSummary, replayBenchmarkSpec, replayCacheKey,
  replayOptionsFor, type ReplayBenchmark, type ResultSnapshot,
} from './optimize/optimizeUi';
import { shouldShowEmptyPlaceholder } from './optimize/optimizeResultModel';
import '../sim/sim.css';
import './optimize.css';

interface ReplayOpenState {
  benchmark: ReplayBenchmark;
  result: SimResult;
  buildName: string;
  title: string;
  scenarioLabel: string;
}

/** Short, non-redundant fusion policy notes (full hints live in Settings/Compare docs). */
const FUSION_POLICY_NOTES: Record<FusionPolicy, string> = {
  prefer: 'Favors fused slots and kept pairs over pure score.',
  any: 'Pure score — no fusion preference.',
  'require-all': 'Every filled slot must fuse when feasible.',
  'preserve-existing': 'Keeps existing fusion pairs; other slots may fuse.',
};

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => (
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  ));
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const apply = () => setReduced(mq.matches);
    apply();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', apply);
      return () => mq.removeEventListener('change', apply);
    }
    mq.addListener(apply);
    return () => mq.removeListener(apply);
  }, []);
  return reduced;
}

function liveJobsForBuild(jobs: OptimizeJob[], buildId: string): OptimizeJob[] {
  return jobs.filter((j) => j.buildId === buildId
    && (j.status === 'running' || j.status === 'queued' || j.status === 'paused'));
}

function pickActiveJob(live: OptimizeJob[]): OptimizeJob | null {
  return live.find((j) => j.status === 'running')
    ?? live.find((j) => j.status === 'paused')
    ?? live[0]
    ?? null;
}

/**
 * Load the per-build override (falling back to Settings global defaults) and resolve the
 * simulation snapshot against v4.2 defaults: legacy default-shaped snapshots are treated as
 * "never customized" (fresh Settings defaults), while explicit choices keep their scenario/
 * settings and get the party acquisition-depth floor + real library scenario default.
 */
function loadResolvedOptimizeConfig(build: Build, data: AppData): OptimizeConfig {
  const stored = loadOptimizeConfig(build.id);
  const base = defaultOptimizeConfig(loadSimOptions(), build, data);
  const merged = mergeRestoredConfig(base, stored);
  const rawSim = stored?.sim;
  if (!rawSim || isLegacyDefaultSimOptions(rawSim)) {
    return { ...merged, sim: JSON.parse(JSON.stringify(base.sim)) as SimOptions };
  }
  return { ...merged, sim: resolveDefaultSimOptions(merged.sim, build, data) };
}

export function OptimizePage() {
  const { id } = useParams<{ id: string }>();
  const build = useBuild(id);

  if (!build) {
    return (
      <div className="optimize-page">
        <div className="sim-page">
          <div id={OPTIMIZE_JOB_TOAST_SLOT_ID} className="opt-job-toast-slot" />
          <EmptyState
            icon={<FlaskConical size={20} />}
            title="Build not found"
            action={<Link to="/" className="btn btn-primary"><ArrowLeft size={15} /> Back to Saved builds</Link>}
          >
            This build isn’t in Saved builds. It may have been removed, or saved on another device.
          </EmptyState>
        </div>
      </div>
    );
  }

  return <OptimizeWorkspace key={build.id} build={build} />;
}

function OptimizeWorkspace({ build }: { build: Build }) {
  const { data, index } = useAppData();
  const { builds, importBuild } = useBuilds();
  const navigate = useNavigate();
  const location = useLocation();
  const { jobs, startJob, resumeJob, cancelJob, dismissBuildTerminal } = useOptimizeJobs();
  const reducedMotion = usePrefersReducedMotion();

  const initialConfig = useMemo(() => loadResolvedOptimizeConfig(build, data), [build, data]);
  const initialPersisted = useMemo(() => loadOptimizeResultState(build.id), [build.id]);

  const initialPreset = useMemo(() => normalizePresetId(initialConfig.preset), [initialConfig.preset]);
  const presets = presetUiDefs();
  const [sim, setSim] = useState<SimOptions>(() => JSON.parse(JSON.stringify(initialConfig.sim)) as SimOptions);
  const [goals, setGoals] = useState<OptimizerGoalWeights>(() => ({ ...initialConfig.goals }));
  const [preset, setPreset] = useState(initialPreset);
  const activePreset = presetUiDef(preset);
  const [weightsOpen, setWeightsOpen] = useState(initialPreset === 'custom');
  const [moves, setMoves] = useState<Record<OptimizerMove, boolean>>(() => {
    const out = { ...ALL_MOVES_OFF };
    for (const m of OPTIMIZER_MOVES) out[m.id] = initialConfig.moves[m.id] === true;
    return out;
  });
  const [fusionPolicy, setFusionPolicy] = useState<FusionPolicy>(initialConfig.fusionPolicy);
  const [gearPolicy, setGearPolicy] = useState<GearPolicy>(initialConfig.gearPolicy);
  const [partnerPoolScope, setPartnerPoolScope] = useState<PartnerPoolScope>(initialConfig.partnerPoolScope);
  const [candidateMode, setCandidateMode] = useState<CandidateMode>(initialConfig.candidateMode as CandidateMode);
  const [customPoolIds, setCustomPoolIds] = useState<string[]>(initialConfig.customPoolIds);
  const [specMode, setSpecMode] = useState<'lock' | 'choose'>(initialConfig.specMode);
  const [allowedSpecIds, setAllowedSpecIds] = useState<string[] | null>(initialConfig.allowedSpecIds);
  const [softCost, setSoftCost] = useState(initialConfig.softCost);
  const [hardRdEnabled, setHardRdEnabled] = useState(initialConfig.hardRdEnabled);
  const [hardRd, setHardRd] = useState(initialConfig.hardRd);
  const [maxCostEnabled, setMaxCostEnabled] = useState(initialConfig.maxCostEnabled);
  const [maxCost, setMaxCost] = useState(initialConfig.maxCost);
  const [constraints, setConstraints] = useState<OptimizerConstraintsExtended>(() => normalizeConstraints(initialConfig.constraints));
  const [locks, setLocks] = useState(() => normalizeLocks(initialConfig.locks));
  const [stageId, setStageId] = useState<StagePresetId | null>(() => (isStagePresetId(initialConfig.stageId) ? initialConfig.stageId : null));
  const [gearCaps, setGearCaps] = useState<OptimizerGearCaps | null>(() => (initialConfig.gearCaps ? { ...initialConfig.gearCaps } : null));

  const [poolOpen, setPoolOpen] = useState(false);
  const [poolTab, setPoolTab] = useState<'pool' | 'constraints' | 'locks'>('pool');
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [theatreSpeed, setTheatreSpeedState] = useState<number>(() => loadTheatreSpeed());
  const [theatrePaused, setTheatrePaused] = useState(false);
  const [theatreJobId, setTheatreJobId] = useState<string | null>(null);
  const advancedRef = useRef<HTMLDetailsElement | null>(null);
  const configScrollRef = useRef<HTMLDivElement | null>(null);
  const setTheatreSpeed = (value: number) => {
    const next = normalizeTheatreSpeed(value);
    setTheatreSpeedState(next);
    saveTheatreSpeed(next);
  };
  const [isStackedViewport, setIsStackedViewport] = useState<boolean>(() => (
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 680px)').matches
      : false
  ));

  const [snapshot, setSnapshot] = useState<ResultSnapshot | null>(() => {
    const s = initialPersisted.snapshot;
    if (!s || !isV2Result(s.result)) return null;
    if (s.request?.buildId !== build.id) return null;
    return {
      result: s.result,
      request: s.request,
      requestKey: s.requestKey,
      fusionPolicy: s.fusionPolicy,
      presetLabel: s.presetLabel,
      movesSummary: s.movesSummary,
      poolLabel: s.poolLabel,
    };
  });
  const [selected, setSelected] = useState<OptimizerCandidateResultV2 | null>(() => {
    const s = initialPersisted.snapshot;
    if (!s || !isV2Result(s.result) || s.request?.buildId !== build.id) return null;
    const wanted = s.selectedSignature;
    if (wanted) {
      if (s.result.best.signature === wanted) return s.result.best;
      const alt = s.result.alternatives.find((a) => a.signature === wanted);
      if (alt) return alt;
    }
    return s.result.best;
  });
  const [pins, setPins] = useState<Set<string>>(() => new Set(initialPersisted.pins));
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [mobilePane, setMobilePane] = useState<'setup' | 'results'>(() => (
    initialPersisted.snapshot
    || jobs.some((j) => j.buildId === build.id && (j.status === 'running' || j.status === 'paused' || j.status === 'queued'))
      ? 'results'
      : 'setup'
  ));

  const liveJobs = useMemo(() => liveJobsForBuild(jobs, build.id), [jobs, build.id]);
  const activeJobForBuild: OptimizeJob | null = pickActiveJob(liveJobs);
  const running = activeJobForBuild?.status === 'running';
  const pausedForBuild = activeJobForBuild?.status === 'paused';
  const queuedForBuild = activeJobForBuild?.status === 'queued';
  const progress = activeJobForBuild?.progress ?? null;

  // Remember which job the theatre is presenting (kept after completion so buffered
  // real progress phases can finish playing at a readable pace).
  useEffect(() => {
    if (activeJobForBuild?.id) setTheatreJobId(activeJobForBuild.id);
  }, [activeJobForBuild?.id]);
  const theatreJob = useMemo(
    () => (theatreJobId ? jobs.find((j) => j.id === theatreJobId) ?? null : null),
    [jobs, theatreJobId],
  );
  const pacingJobId = activeJobForBuild?.id ?? theatreJob?.id ?? null;
  useEffect(() => { setTheatrePaused(false); }, [pacingJobId]);
  const pacing = useTheatrePacing({
    jobId: pacingJobId,
    status: activeJobForBuild?.status ?? theatreJob?.status ?? null,
    live: activeJobForBuild != null,
    progress: activeJobForBuild?.progress ?? theatreJob?.progress ?? null,
    speed: theatreSpeed,
    enabled: !reducedMotion,
    paused: theatrePaused,
  });

  const seenTerminalRef = useRef<Set<string> | null>(null);
  if (seenTerminalRef.current === null) {
    const terminal = jobs.filter((j) => j.buildId === build.id && (j.status === 'done' || j.status === 'error'));
    const latestDone = terminal
      .filter((j) => j.status === 'done' && j.result)
      .sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0))[0] ?? null;
    const persisted = initialPersisted.snapshot;
    const matchesPersisted = !!(latestDone?.result && persisted && isV2Result(persisted.result)
      && persisted.request?.buildId === build.id
      && persisted.result.best.signature === latestDone.result.best.signature
      && persisted.requestKey === latestDone.requestKey);
    const applyOnMount = latestDone && !matchesPersisted ? latestDone.id : null;
    seenTerminalRef.current = new Set(
      terminal.filter((j) => j.id !== applyOnMount).map((j) => j.id),
    );
  }

  const [replayOpen, setReplayOpen] = useState<ReplayOpenState | null>(null);
  const [stageOpen, setStageOpen] = useState(false);
  const [replayBusy, setReplayBusy] = useState<{ benchmark: ReplayBenchmark; signature: string } | null>(null);
  const replayCacheRef = useRef<Map<string, SimResult>>(new Map());
  const replaySeqRef = useRef(0);
  const replayTimerRef = useRef<number | null>(null);

  const resultsRef = useRef<HTMLElement | null>(null);
  const liveRef = useRef<HTMLDivElement | null>(null);
  const skipSaveRef = useRef(true);
  const skipSaveKeyRef = useRef<string | null>(null);
  const skipPersistRef = useRef(true);
  const suppressPersistRef = useRef(false);
  const persistTimerRef = useRef<number | null>(null);
  const routeStateKeyRef = useRef<string | null>(null);

  useEffect(() => () => {
    replaySeqRef.current += 1;
    if (replayTimerRef.current != null) window.clearTimeout(replayTimerRef.current);
  }, []);

  useEffect(() => {
    if (!notice) return undefined;
    const t = window.setTimeout(() => setNotice(null), 4200);
    return () => window.clearTimeout(t);
  }, [notice]);

  // Data tools clear: drop in-memory results/pins and stop any pending debounced re-persist.
  useEffect(() => subscribeOptimizerDataCleared(() => {
    if (persistTimerRef.current != null) {
      window.clearTimeout(persistTimerRef.current);
      persistTimerRef.current = null;
    }
    suppressPersistRef.current = true;
    setSnapshot(null);
    setSelected(null);
    setPins(new Set());
    setError(null);
    setTheatreJobId(null);
    setNotice('Optimizer results cleared.');
  }), []);

  // Compare's "Optimize · Upgrade existing" link passes { preselectGearPolicy: 'upgrade', from: 'compare' }.
  // Consume it once per history entry (clear the route state so later navigation/reload stays untouched).
  useEffect(() => {
    if (routeStateKeyRef.current === location.key) return;
    routeStateKeyRef.current = location.key;
    const stagePreset = isStageOptimizeRouteState(location.state) ? location.state : null;
    if (stagePreset) {
      setStageId(stagePreset.stageId);
      setGearCaps({ ...stagePreset.gearCaps });
      const stageLabel = STAGE_META[stagePreset.stageId]?.label ?? stagePreset.stageId;
      setNotice(`Starting with ${stageLabel} stage planning caps.`);
      navigate(`${location.pathname}${location.search}${location.hash}`, { replace: true, state: null });
      return;
    }
    const preselect = readGearPolicyRouteState(location.state);
    if (!preselect) return;
    setGearPolicy(preselect.policy);
    const label = GEAR_POLICIES.find((p) => p.id === preselect.policy)?.label ?? preselect.policy;
    setNotice(preselect.fromCompare
      ? `Starting with ${label} gear policy from Compare.`
      : `Starting with ${label} gear policy.`);
    navigate(`${location.pathname}${location.search}${location.hash}`, { replace: true, state: null });
  }, [location.key, location.pathname, location.search, location.hash, location.state, navigate]);

  useEffect(() => {
    if (preset === 'custom') setWeightsOpen(true);
  }, [preset]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const mq = window.matchMedia('(max-width: 680px)');
    const apply = () => setIsStackedViewport(mq.matches);
    apply();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', apply);
      return () => mq.removeEventListener('change', apply);
    }
    mq.addListener(apply);
    return () => mq.removeListener(apply);
  }, []);

  useEffect(() => {
    if (!running || !isStackedViewport) return undefined;
    setMobilePane('results');
    const el = liveRef.current ?? resultsRef.current;
    if (!el) return undefined;
    const t = window.setTimeout(() => {
      try { el.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' }); } catch { el.scrollIntoView(); }
    }, 40);
    return () => window.clearTimeout(t);
  }, [running, isStackedViewport, reducedMotion]);

  // Local-only simulator settings: Optimize never silently overwrites global SimOptions.
  const setSimOptions = (next: SimOptions) => { setSim(next); };

  const hardRdFilter = hardRdEnabled ? Math.max(1, Math.min(MAX_RD, Math.round(Number(hardRd) || 1))) : null;
  const maxCostCap = maxCostEnabled ? Math.max(0, Math.round(Number(maxCost) || 0)) : null;

  const effectiveConstraints = useMemo<OptimizerConstraintsExtended>(() => ({
    ...constraints,
    maxAcquisitionCost: maxCostCap,
  }), [constraints, maxCostCap]);

  const bannedCreatureIds = useMemo(() => {
    const ids = new Set<string>();
    for (const n of constraints.bannedCreatures) {
      const c = index.creatureByName.get(normName(n));
      if (c) ids.add(c.id);
    }
    for (const aid of constraints.bannedArchetypes) {
      if ((ARCHETYPE_IDS as readonly string[]).includes(aid)) {
        for (const cid of archetypeCreatureIds(data, index, aid as typeof ARCHETYPE_IDS[number])) ids.add(cid);
      }
    }
    return ids;
  }, [constraints.bannedCreatures, constraints.bannedArchetypes, data, index]);

  const requiredCreatureIds = useMemo(() => {
    const ids: string[] = [];
    for (const n of constraints.requiredCreatures) {
      const c = index.creatureByName.get(normName(n));
      if (c && !ids.includes(c.id)) ids.push(c.id);
    }
    return ids;
  }, [constraints.requiredCreatures, index]);

  const livePool = useMemo(() => resolveCandidatePool({
    data,
    index,
    build,
    mode: candidateMode,
    customIds: customPoolIds,
    hardMaxRd: hardRdFilter,
    bannedCreatureIds,
    requiredCreatureIds,
  }), [data, index, build, candidateMode, customPoolIds, hardRdFilter, bannedCreatureIds, requiredCreatureIds]);

  const extraRequired = Math.max(0, livePool.creatures.length - livePool.eligibleCount);
  const hasBuildCreatures = build.party.some((s) => s.creatureId);
  const allowedSpecsEmpty = specMode === 'choose' && allowedSpecIds !== null && allowedSpecIds.length === 0;
  const canRun = livePool.creatures.length > 0 && (hasBuildCreatures || candidateMode !== 'build') && !allowedSpecsEmpty;
  const runBlockReason = !canRun
    ? (allowedSpecsEmpty
      ? 'Choose at least one allowed specialization in Advanced setup or switch Specialization to Lock.'
      : livePool.creatures.length === 0
        ? 'No eligible creatures in this pool after filters. Adjust the pool, hard RD, bans or required lists.'
        : 'Add a creature in Edit or choose another creature pool.')
    : null;

  const currentSpecName = build.specializationId
    ? index.specById.get(build.specializationId)?.name ?? 'current spec'
    : null;

  const enabledMoves = enabledMoveCount(moves);
  const constraintTotal = (Object.keys(EMPTY_OPTIMIZER_CONSTRAINTS) as (keyof OptimizerConstraintsExtended)[])
    .filter((k) => k !== 'maxAcquisitionCost')
    .reduce((n, k) => n + ((constraints[k] as string[] | undefined)?.length ?? 0), 0);
  const requiredTotal = constraints.requiredCreatures.length + constraints.requiredTraits.length
    + constraints.requiredSpells.length + constraints.requiredArtifactTypes.length + constraints.requiredRelics.length
    + constraints.requiredCards.length + constraints.requiredGuilds.length + constraints.requiredPerks.length + constraints.requiredArchetypes.length;
  const bannedTotal = constraints.bannedCreatures.length + constraints.bannedTraits.length
    + constraints.bannedSpells.length + constraints.bannedArtifactTypes.length + constraints.bannedRelics.length
    + constraints.bannedCards.length + constraints.bannedGuilds.length + constraints.bannedPerks.length + constraints.bannedArchetypes.length;
  const lockCount = LOCK_KEYS.reduce((n, key) => n + (locks[key] ?? []).filter(Boolean).length, 0);
  const gearPolicyLabel = GEAR_POLICIES.find((p) => p.id === gearPolicy)?.label ?? gearPolicy;
  const partnerScopeLabel = PARTNER_POOL_SCOPES.find((p) => p.id === partnerPoolScope)?.label ?? partnerPoolScope;
  const resolvedGearCaps = useMemo(
    () => resolveOptimizerGearCaps({ stageId, gearCaps }, sim, data),
    [stageId, gearCaps, sim, data],
  );

  const currentConfig = useMemo<OptimizeConfig>(() => ({
    version: 1,
    sim: JSON.parse(JSON.stringify(sim)) as SimOptions,
    goals: normalizeGoals(goals),
    preset,
    moves: { ...moves },
    fusionPolicy,
    gearPolicy,
    partnerPoolScope,
    candidateMode,
    customPoolIds: [...customPoolIds],
    specMode,
    allowedSpecIds: allowedSpecIds === null ? null : [...allowedSpecIds],
    softCost,
    hardRdEnabled,
    hardRd,
    maxCostEnabled,
    maxCost,
    constraints: { ...effectiveConstraints },
    locks: normalizeLocks(locks),
    stageId,
    gearCaps: gearCaps ? { ...gearCaps } : null,
  }), [sim, goals, preset, moves, fusionPolicy, gearPolicy, partnerPoolScope, candidateMode, customPoolIds, specMode, allowedSpecIds, softCost, hardRdEnabled, hardRd, maxCostEnabled, maxCost, effectiveConstraints, locks, stageId, gearCaps]);

  // Auto-save per-build config override only; global defaults are owned by Settings.
  const currentConfigKey = optimizeConfigKey(currentConfig);
  useEffect(() => {
    if (skipSaveRef.current) { skipSaveRef.current = false; return; }
    if (skipSaveKeyRef.current != null) {
      const skipKey = skipSaveKeyRef.current;
      skipSaveKeyRef.current = null;
      if (skipKey === currentConfigKey) return;
    }
    saveOptimizeConfig(build.id, currentConfig);
  }, [build.id, currentConfig, currentConfigKey]);

  // Background job completion/error events for this build (including jobs still running when this page mounts).
  useEffect(() => {
    const seen = seenTerminalRef.current;
    if (!seen) return;
    const terminal = jobs
      .filter((j) => j.buildId === build.id && (j.status === 'done' || j.status === 'error'))
      .sort((a, b) => (a.finishedAt ?? 0) - (b.finishedAt ?? 0));
    for (const job of terminal) {
      if (seen.has(job.id)) continue;
      seen.add(job.id);
      if (job.status === 'done' && job.result) {
        setSnapshot({
          result: job.result,
          request: job.request,
          requestKey: job.requestKey,
          fusionPolicy: job.fusionPolicy ?? job.request.fusionPolicy ?? 'prefer',
          presetLabel: job.presetLabel,
          movesSummary: job.movesSummary,
          poolLabel: job.poolLabel,
        });
        setSelected(job.result.best);
        setError(null);
        setStageOpen(false);
        if (isStackedViewport) setMobilePane('results');
      } else if (job.status === 'error') {
        setError(job.error ?? 'Optimizer failed.');
      }
    }
  }, [jobs, build.id, isStackedViewport]);

  // Debounced selected candidate + pins persistence.
  const pinsKey = useMemo(() => [...pins].sort().join('\u0001'), [pins]);
  useEffect(() => {
    if (skipPersistRef.current) { skipPersistRef.current = false; return undefined; }
    if (suppressPersistRef.current) { suppressPersistRef.current = false; return undefined; }
    if (persistTimerRef.current != null) window.clearTimeout(persistTimerRef.current);
    persistTimerRef.current = window.setTimeout(() => {
      persistTimerRef.current = null;
      const snap = snapshot
        ? {
          result: snapshot.result,
          request: snapshot.request,
          requestKey: snapshot.requestKey,
          fusionPolicy: snapshot.fusionPolicy,
          presetLabel: snapshot.presetLabel,
          movesSummary: snapshot.movesSummary,
          poolLabel: snapshot.poolLabel,
          selectedSignature: selected?.signature ?? null,
        } satisfies PersistedOptimizeSnapshot
        : null;
      saveOptimizeResultState(build.id, { snapshot: snap, pins: [...pins] });
    }, 300);
    return () => {
      if (persistTimerRef.current != null) {
        window.clearTimeout(persistTimerRef.current);
        persistTimerRef.current = null;
      }
    };
  }, [build.id, snapshot, selected?.signature, pinsKey, pins]);

  const makeRequest = (): OptimizerRequestInput => ({
    buildId: build.id,
    build: JSON.parse(JSON.stringify(build)) as Build,
    sim: JSON.parse(JSON.stringify(sim)) as SimOptions,
    goals: normalizeGoals(goals),
    acquisition: { hardMaxRd: hardRdFilter, softCost, maxCost: maxCostCap },
    moves: { ...moves },
    specMode,
    fusionPolicy,
    gearPolicy,
    partnerPoolScope,
    locks: normalizeLocks(locks),
    candidateMode,
    customPoolIds: candidateModeIncludesCustom(candidateMode) ? [...customPoolIds] : [],
    requiredCreatureNames: [...constraints.requiredCreatures],
    bannedCreatureNames: [...constraints.bannedCreatures],
    requiredTraitNames: [...constraints.requiredTraits],
    bannedTraitNames: [...constraints.bannedTraits],
    constraints: { ...effectiveConstraints },
    allowedSpecIds: specMode === 'choose' ? (allowedSpecIds === null ? null : [...allowedSpecIds]) : null,
    stageId,
    gearCaps: gearCaps ? { ...gearCaps } : null,
  });

  const currentRequestKey = requestSignature(makeRequest());
  const stale = snapshot != null && snapshot.requestKey !== currentRequestKey;

  const applyPreset = (pid: string) => {
    const p = presetUiDef(pid);
    if (!p) return;
    setPreset(pid);
    setGoals(normalizeGoals(p.weights));
    setSoftCost(p.softCost);
    setHardRdEnabled(p.hardRd);
    if (p.hardRd) setHardRd(p.hardRdValue ?? 240);
    // Preset objective is part of the preset contract: no-loss/survival presets set
    // their objective; everything else resets objective to clear (never leave a stale
    // No-loss mode from a previous preset selected).
    const simPatch: Partial<SimOptions> = {
      ...(p.simPatch ?? {}),
      objective: p.objective ?? 'clear',
      ...(p.objective === 'survival' ? { survivalTurns: p.survivalTurns ?? 5 } : {}),
    };
    setSim((prev) => applyPresetSimOverrides(prev, { ...p, simPatch }));
    setWeightsOpen(false);
  };

  const markPresetCustomIfMismatch = (nextSoft: boolean, nextHard: boolean, nextRd: number) => {
    const p = activePreset;
    if (!p) return;
    const rdMismatch = p.hardRd && Math.round(nextRd) !== (p.hardRdValue ?? 240);
    if (nextSoft !== p.softCost || nextHard !== p.hardRd || (nextHard && rdMismatch)) setPreset('custom');
  };
  const onSoftCostChange = (checked: boolean) => {
    setSoftCost(checked);
    markPresetCustomIfMismatch(checked, hardRdEnabled, hardRd);
  };
  const onHardRdEnabledChange = (checked: boolean) => {
    setHardRdEnabled(checked);
    markPresetCustomIfMismatch(softCost, checked, hardRd);
  };
  const onHardRdChange = (value: number) => {
    const v = Math.max(1, Math.min(MAX_RD, Math.round(Number(value) || 1)));
    setHardRd(v);
    markPresetCustomIfMismatch(softCost, hardRdEnabled, v);
  };

  const setAllMoves = (on: boolean) => setMoves(on ? { ...ALL_MOVES_ON } : { ...ALL_MOVES_OFF });

  const poolSelection = useMemo(() => parseCandidatePoolMode(candidateMode), [candidateMode]);
  const updatePoolSelection = (patch: Partial<CandidatePoolSelection>) => {
    const next: CandidatePoolSelection = {
      modes: patch.modes ?? poolSelection.modes,
      classes: patch.classes ?? poolSelection.classes,
      families: patch.families ?? poolSelection.families,
      origins: patch.origins ?? poolSelection.origins,
    };
    setCandidateMode(encodeCandidatePoolMode(next));
  };
  const togglePoolMode = (mode: CandidateMode) => {
    if (mode === 'all') {
      updatePoolSelection({ modes: ['all'] });
      return;
    }
    const current = poolSelection.modes.filter((m) => m !== 'all');
    const has = current.includes(mode);
    const nextModes = has ? current.filter((m) => m !== mode) : [...current, mode];
    if (nextModes.length === 0) {
      updatePoolSelection({ modes: ['all'] });
      return;
    }
    if (mode === 'custom' && !has && customPoolIds.length === 0) {
      const ids = buildCreaturePoolIds(build, index);
      if (ids.length > 0) setCustomPoolIds(ids);
    }
    updatePoolSelection({ modes: nextModes });
  };
  const togglePoolClassFilter = (klass: string) => {
    const has = poolSelection.classes.includes(klass);
    updatePoolSelection({ classes: has ? poolSelection.classes.filter((k) => k !== klass) : [...poolSelection.classes, klass] });
  };
  const togglePoolOriginFilter = (origin: OriginId) => {
    const has = poolSelection.origins.includes(origin);
    updatePoolSelection({ origins: has ? poolSelection.origins.filter((o) => o !== origin) : [...poolSelection.origins, origin] });
  };
  const hasPoolFilters = poolSelection.classes.length > 0 || poolSelection.families.length > 0 || poolSelection.origins.length > 0;
  const clearPoolFilters = () => updatePoolSelection({ classes: [], families: [], origins: [] });
  const resetPoolSelection = () => {
    setCandidateMode('all');
    setCustomPoolIds([]);
  };

  const handleModeChange = (next: CandidateMode) => {
    if (candidateModeIncludesCustom(next) && customPoolIds.length === 0) {
      const ids = buildCreaturePoolIds(build, index);
      if (ids.length > 0) setCustomPoolIds(ids);
    }
    setCandidateMode(next);
  };

  const openPoolModal = (tab: 'pool' | 'constraints' | 'locks' = 'pool') => {
    setPoolTab(tab);
    setPoolOpen(true);
  };

  const revealAdvancedSetup = () => {
    const el = advancedRef.current;
    if (!el) return;
    if (isStackedViewport) {
      try { el.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' }); } catch { el.scrollIntoView(); }
      return;
    }
    const scroller = configScrollRef.current;
    if (!scroller) {
      try { el.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'nearest' }); } catch { el.scrollIntoView(); }
      return;
    }
    const top = Math.max(0, el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - 4);
    try {
      scroller.scrollTo({ top, behavior: reducedMotion ? 'auto' : 'smooth' });
    } catch {
      scroller.scrollTop = top;
    }
  };
  const openAdvancedSetup = () => {
    const el = advancedRef.current;
    if (el && !el.open) el.open = true;
    setAdvancedOpen(true);
    window.requestAnimationFrame(() => revealAdvancedSetup());
  };
  const onAdvancedToggle = (event: SyntheticEvent<HTMLDetailsElement>) => {
    const open = event.currentTarget.open;
    setAdvancedOpen(open);
    if (open) window.requestAnimationFrame(() => revealAdvancedSetup());
  };

  /* ---------------------------------------------------------------------- */
  /* Reset config (returns to Settings global defaults; per-build override cleared) */
  /* ---------------------------------------------------------------------- */
  const handleResetConfig = () => {
    resetOptimizeConfig(build.id);
    const restored = loadResolvedOptimizeConfig(build, data);
    const nextConstraints = {
      ...restored.constraints,
      maxAcquisitionCost: restored.maxCostEnabled ? Math.max(0, Math.round(Number(restored.maxCost) || 0)) : null,
    };
    const nextKey = optimizeConfigKey({ ...restored, constraints: nextConstraints });
    if (nextKey !== currentConfigKey) {
      skipSaveKeyRef.current = nextKey;
      setSim(JSON.parse(JSON.stringify(restored.sim)) as SimOptions);
      setGoals({ ...restored.goals });
      const restoredPreset = normalizePresetId(restored.preset);
      setPreset(restoredPreset);
      setWeightsOpen(restoredPreset === 'custom');
      setMoves({ ...ALL_MOVES_OFF, ...restored.moves } as Record<OptimizerMove, boolean>);
      setFusionPolicy(restored.fusionPolicy);
      setGearPolicy(restored.gearPolicy);
      setPartnerPoolScope(restored.partnerPoolScope);
      setCandidateMode(restored.candidateMode as CandidateMode);
      setCustomPoolIds([...restored.customPoolIds]);
      setSpecMode(restored.specMode);
      setAllowedSpecIds(restored.allowedSpecIds === null ? null : [...restored.allowedSpecIds]);
      setSoftCost(restored.softCost);
      setHardRdEnabled(restored.hardRdEnabled);
      setHardRd(restored.hardRd);
      setMaxCostEnabled(restored.maxCostEnabled);
      setMaxCost(restored.maxCost);
      setConstraints(normalizeConstraints(restored.constraints));
      setLocks(normalizeLocks(restored.locks));
      setStageId(isStagePresetId(restored.stageId) ? restored.stageId : null);
      setGearCaps(restored.gearCaps ? { ...restored.gearCaps } : null);
    }
    setNotice('Optimizer config reset to global defaults (build override cleared; saved results kept).');
  };
  const handleClearSavedResults = () => {
    if (persistTimerRef.current != null) {
      window.clearTimeout(persistTimerRef.current);
      persistTimerRef.current = null;
    }
    suppressPersistRef.current = true;
    clearOptimizeResultState(build.id);
    dismissBuildTerminal(build.id);
    setSnapshot(null);
    setSelected(null);
    setPins(new Set());
    setTheatreJobId(null);
    setNotice('Cleared saved optimizer results and pins for this build.');
  };

  /* ---------------------------------------------------------------------- */
  /* Background job lifecycle (provider-owned workers; survives navigation)  */
  /* ---------------------------------------------------------------------- */
  const run = () => {
    if (activeJobForBuild || !canRun) return;
    const req = makeRequest();
    const reqKey = requestSignature(req);
    const runPresetLabel = preset === 'custom' ? 'Custom weights' : (activePreset?.label ?? presetDisplayLabel(preset));
    const movesSummary = OPTIMIZER_MOVES.filter((m) => req.moves[m.id]).map((m) => m.label).join(', ') || 'none';
    const poolLabel = livePool.poolLabel;

    setError(null);
    setNotice(null);
    if (isStackedViewport) setMobilePane('results');
    const started = startJob({
      buildId: build.id,
      buildName: build.name || 'Build',
      requestKey: reqKey,
      request: req,
      fusionPolicy: req.fusionPolicy ?? 'prefer',
      presetLabel: runPresetLabel,
      movesSummary,
      poolLabel,
    });
    if (started.job?.id) setTheatreJobId(started.job.id);
    if (started.deduped) {
      setNotice(started.job.status === 'running' || started.job.status === 'paused'
        ? 'This optimizer run is already active.'
        : 'This optimizer run is already queued.');
    }
  };

  const resume = () => {
    if (!activeJobForBuild || activeJobForBuild.status !== 'paused') return;
    const resumed = resumeJob(activeJobForBuild.id);
    if (resumed) {
      setNotice('Optimizer resumed.');
      if (isStackedViewport) setMobilePane('results');
    }
  };

  const cancel = () => {
    if (!activeJobForBuild) return;
    const res = cancelJob(activeJobForBuild.id);
    if (res.cancelled) {
      setNotice(res.wasActive ? 'Optimization cancelled.' : 'Queued optimization cancelled.');
    }
  };

  /* ---------------------------------------------------------------------- */
  /* On-demand replay (full evaluateBuild, cached per candidate + benchmark) */
  /* ---------------------------------------------------------------------- */
  const requestReplay = (benchmark: ReplayBenchmark, candidate: OptimizerCandidateResultV2) => {
    if (!snapshot) return;
    const { result: optResult } = snapshot;
    const spec = replayBenchmarkSpec(benchmark);
    if (optResult.infeasible) {
      setNotice('Replay unavailable — this optimizer run was infeasible.');
      return;
    }
    const options = benchmark === 'dummy' ? optResult.dummyBenchmarkOptions : optResult.enemyBenchmarkOptions;
    if (!options) {
      setNotice(`Replay unavailable — no ${spec.scenarioLabel} settings were found in this result snapshot.`);
      return;
    }
    const key = replayCacheKey(candidate.signature, benchmark, options);
    const buildName = `Candidate #${candidate.rank} · ${build.name || 'Build'}`;
    const seq = ++replaySeqRef.current;
    if (replayTimerRef.current != null) {
      window.clearTimeout(replayTimerRef.current);
      replayTimerRef.current = null;
    }
    const cached = replayCacheRef.current.get(key);
    if (cached) {
      setReplayBusy(null);
      setReplayOpen({
        benchmark,
        result: cached,
        buildName,
        title: spec.title,
        scenarioLabel: spec.scenarioLabel,
      });
      return;
    }
    setReplayBusy({ benchmark, signature: candidate.signature });
    // Defer so the "Simulating replay…" state paints before the synchronous full evaluation.
    replayTimerRef.current = window.setTimeout(() => {
      replayTimerRef.current = null;
      try {
        const full = evaluateBuild(candidate.build, data, index, replayOptionsFor(options), 'optimize');
        replayCacheRef.current.set(key, full);
        if (seq !== replaySeqRef.current) return;
        setReplayBusy(null);
        setReplayOpen({
          benchmark,
          result: full,
          buildName,
          title: spec.title,
          scenarioLabel: spec.scenarioLabel,
        });
      } catch (err) {
        if (seq !== replaySeqRef.current) return;
        setReplayBusy(null);
        setNotice(`Replay simulation failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }, 110);
  };

  /* ---------------------------------------------------------------------- */
  /* Save / export / Compare                                                */
  /* ---------------------------------------------------------------------- */
  const buildOptimizedCopy = (candidate: OptimizerCandidateResultV2, snap: ResultSnapshot, extraMade?: MadeBuildOption | null): Build => {
    return makeOptimizedCopy({
      candidate,
      request: snap.request,
      result: snap.result,
      fusionPolicy: snap.fusionPolicy,
      presetLabel: snap.presetLabel,
      movesSummary: snap.movesSummary,
      poolLabel: snap.poolLabel,
      existingNames: builds.map((b) => b.name),
      data,
      index,
      made: extraMade ?? null,
    });
  };

  const saveCopy = (candidate: OptimizerCandidateResultV2) => {
    if (!snapshot) return;
    const copy = buildOptimizedCopy(candidate, snapshot);
    const created = importBuild(copy);
    setNotice(`Saved “${created.name}” to Saved builds — original untouched. (Snapshot settings stay with this result.)`);
  };

  const downloadJson = (candidate: OptimizerCandidateResultV2) => {
    if (!snapshot) return;
    const copy = buildOptimizedCopy(candidate, snapshot);
    const blob = new Blob([JSON.stringify(copy, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${copy.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.atlas.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setNotice('Optimized build exported as JSON (unique name + optimizer notes included).');
  };

  const copyJson = (candidate: OptimizerCandidateResultV2) => {
    if (!snapshot) return;
    try {
      const copy = buildOptimizedCopy(candidate, snapshot);
      const text = JSON.stringify(copy, null, 2);
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(text).then(
          () => setNotice('Copied optimized build JSON to clipboard.'),
          () => setNotice('Could not copy JSON — use Export → Download JSON file.'),
        );
      } else {
        setNotice('Clipboard unavailable — use Export → Download JSON file.');
      }
    } catch (err) {
      setNotice(`Could not copy JSON: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const saveAndCompare = (candidate: OptimizerCandidateResultV2, made: MadeBuildOption) => {
    if (!snapshot) return;
    const copy = buildOptimizedCopy(candidate, snapshot, made);
    const created = importBuild(copy);
    const nav = buildSaveAndCompareNavigation({ optimizedCopy: created, made, result: snapshot.result, data, index });
    navigate(nav.path);
  };

  const snap = snapshot;
  const view: OptimizerCandidateResultV2 | null = snap
    ? (selected && (selected === snap.result.best || snap.result.alternatives.includes(selected)) ? selected : snap.result.best)
    : null;
  const pct = Math.max(0, Math.min(100, Math.round(progress?.pct ?? 0)));
  const rawProgressPhase = pausedForBuild
    ? 'Paused'
    : queuedForBuild
      ? 'Queued'
      : progress?.phase ?? 'Starting worker';
  // Variant workers may emit Done before merge; only the terminal job status is Done.
  const progressPhase = running && rawProgressPhase.trim() === 'Done' ? 'Merging variant results' : rawProgressPhase;
  const workerLoading = running && (!progress || progress.phase === 'Starting worker');
  const activeJobVisible = activeJobForBuild != null;
  const orbNote = pausedForBuild
    ? 'Paused after reload — resume restarts the search, or cancel.'
    : queuedForBuild
      ? 'Queued behind the active run — starts automatically.'
      : workerLoading
        ? 'Loading simulator data in background workers (first run only).'
        : 'Runs continue while you navigate. Cancel any time.';
  const presetLabel = preset === 'custom' ? 'Custom weights' : (activePreset?.label ?? presetDisplayLabel(preset));
  const weightEntries = goalWeightEntries(goals);
  const gearPolicyDef = GEAR_POLICIES.find((p) => p.id === gearPolicy);
  const partnerPoolDef = PARTNER_POOL_SCOPES.find((p) => p.id === partnerPoolScope);

  const placeholderSprites = useMemo(() => build.party.map((slot) => {
    if (!slot.creatureId) return null;
    const c = index.creatureById.get(slot.creatureId);
    if (!c) return null;
    return <CreatureSprite key={slot.id} name={c.name} sprite={c.sprite} klass={c.klass} size="sm" />;
  }), [build.party, index]);

  const hasMobileSwitch = isStackedViewport && (activeJobVisible || !!snap);
  const configHidden = hasMobileSwitch && mobilePane === 'results';
  const resultsHidden = hasMobileSwitch && mobilePane === 'setup';
  const showPlaceholder = shouldShowEmptyPlaceholder(!!snap, activeJobVisible);
  const advancedMeta = advancedSummary({
    sim: { level: sim.level, realmDepth: sim.realmDepth },
    gearPolicy: gearPolicyLabel,
    partnerPoolScope,
    fusePolicy: fusionPolicy,
    hardRdEnabled,
    hardRd,
    stageId,
    partnerLabel: partnerScopeLabel,
    fuseLabel: fusionPolicyLabel(fusionPolicy),
  });
  const liveStageRequest = activeJobForBuild?.request ?? theatreJob?.request ?? snap?.request ?? null;
  const liveStageResult = snap?.result ?? theatreJob?.result ?? null;
  const liveStageBuild = liveStageRequest?.build ?? build;
  const liveStageDetail = pausedForBuild
    ? 'Interrupted by reload — resume or cancel.'
    : queuedForBuild
      ? 'Waiting for the active optimizer job to finish.'
      : progress?.detail;
  // Paced presentation of real observed phases (see theatrePacing.ts). Active jobs
  // always show at least the latest real frame; buffered phases only hold briefly on
  // fast runs so the theatre is readable without delaying results. The "pendingDone"
  // case bridges the render between the job turning terminal and the snapshot state
  // landing so the live panel never unmounts/remounts mid-playback.
  const pendingDonePlayback = !activeJobVisible && !snap && theatreJob?.status === 'done';
  const playbackHolding = !activeJobVisible && (pacing.finishing || pendingDonePlayback);
  const showLivePanel = activeJobVisible || playbackHolding;
  const stageFrame = showLivePanel ? pacing.frame : null;
  const stagePhase = stageFrame?.phase ?? (playbackHolding ? (progressPhase ?? 'Done') : progressPhase);
  const stagePct = stageFrame ? Math.max(0, Math.min(100, Math.round(stageFrame.pct))) : pct;
  const stageDetail = stageFrame?.detail ?? liveStageDetail;
  const stageRunning = activeJobVisible && running;
  const doneStageOpen = !showLivePanel && !!snap && stageOpen;
  const showReplayStrip = !showLivePanel && !!snap && !stageOpen;
  const bestOutcome = snap
    ? {
        rank: snap.result.best.rank,
        score: snap.result.best.score,
        dummy: snap.result.best.benchmarks.dummy.metrics.expectedDamage,
        enemyHp: snap.result.best.benchmarks.enemy.metrics.survivabilityPct,
      }
    : null;
  const theatreHiddenOnPhone = hasMobileSwitch && mobilePane === 'setup';

  return (
    <div className="optimize-page">
      <BuildWorkspaceNav build={build} />
      <div className="sim-page">
        <div className="opt-runbar" role="region" aria-label="Optimizer run bar">
          <div className="opt-runbar-grid">
            <div className="opt-run-summary">
              <span className="opt-run-kicker">Optimize</span>
              <span className="opt-run-goal">{presetLabel}</span>
              <span className="opt-run-meta">
                {livePool.poolLabel} · {fmtInt(livePool.eligibleCount)} eligible · {enabledMoves}/{OPTIMIZER_MOVES.length} moves
              </span>
            </div>
            <div className="opt-runbar-action">
              {!activeJobForBuild ? (
                <button type="button" className="btn btn-primary opt-run-btn" onClick={run} disabled={!canRun}>
                  <FlaskConical size={15} aria-hidden="true" /> Run optimizer
                </button>
              ) : (
                <span className={`opt-run-status is-${activeJobForBuild.status}`} role="status">
                  <span className="opt-run-status-dot" aria-hidden="true" />
                  {running ? `Running · ${pct}%` : pausedForBuild ? 'Paused' : 'Queued'}
                </span>
              )}
            </div>
          </div>
          {!build.specializationId && specMode === 'lock' && (
            <div className="opt-no-spec" role="note">
              <Info size={12} aria-hidden="true" />
              <span>
                No specialization chosen — perks can&apos;t be optimized; choose one in{' '}
                <Link to={`/build/${build.id}`} className="link-btn">Edit</Link>{' '}
                or switch specialization to{' '}
                <button type="button" className="link-btn" onClick={() => setSpecMode('choose')}>Choose</button>.
              </span>
            </div>
          )}
          {runBlockReason && !activeJobForBuild && (
            <span className="opt-run-hint" role="note">
              {runBlockReason}
              {allowedSpecsEmpty && (
                <button type="button" className="link-btn opt-run-hint-link" onClick={openAdvancedSetup}>
                  Open Advanced setup
                </button>
              )}
            </span>
          )}
        </div>

        <div id={OPTIMIZE_JOB_TOAST_SLOT_ID} className="opt-job-toast-slot" />

        {hasMobileSwitch && (
          <div className="opt-mobile-switch" role="tablist" aria-label="Optimizer view">
            <button
              type="button"
              role="tab"
              aria-selected={mobilePane === 'results'}
              className={`opt-mobile-tab${mobilePane === 'results' ? ' is-active' : ''}`}
              onClick={() => setMobilePane('results')}
            >
              Results
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobilePane === 'setup'}
              className={`opt-mobile-tab${mobilePane === 'setup' ? ' is-active' : ''}`}
              onClick={() => setMobilePane('setup')}
            >
              Setup
            </button>
          </div>
        )}

        {(activeJobVisible || snap || showLivePanel) && (
          <div className="opt-stage-slot" ref={liveRef} hidden={theatreHiddenOnPhone}>
            {showLivePanel ? (
              <section className="opt-progress opt-orb-panel opt-live-panel" role="region" aria-label="Optimizer progress">
                <div className="opt-live-stage">
                  <OptimizeLiveStage
                    key={`live-${pacingJobId ?? 'stage'}`}
                    pct={stagePct}
                    phase={stagePhase}
                    detail={stageDetail}
                    build={liveStageBuild}
                    request={liveStageRequest}
                    result={liveStageResult}
                    running={stageRunning}
                    reducedMotion={reducedMotion}
                    poolLabel={activeJobVisible ? livePool.poolLabel : (snap?.poolLabel ?? livePool.poolLabel)}
                    data={data}
                    speed={theatreSpeed}
                    onSpeedChange={setTheatreSpeed}
                    onSkip={pacing.skip}
                    onPauseChange={setTheatrePaused}
                  />
                </div>
                <div className="opt-orb-body">
                  <div className="opt-orb-head">
                    <span className="obs-kicker">{activeJobVisible ? `Live stage · ${presetLabel}` : `Stage playback · ${presetLabel}`}</span>
                    <span className="opt-orb-pct">{activeJobVisible ? (pausedForBuild ? 'Paused' : queuedForBuild ? 'Queued' : `${stagePct}%`) : `${stagePct}%`}</span>
                  </div>
                  <p className="opt-progress-phase" role="status" aria-live="polite">
                    <strong>{stagePhase}</strong>{stageDetail ? ` — ${stageDetail}` : ''}
                  </p>
                  <div
                    className="coverage-bar opt-orb-bar"
                    role="progressbar"
                    aria-label="Optimization progress"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={stagePct}
                    aria-valuetext={`${stagePhase} — ${stagePct}%`}
                  >
                    <span style={{ width: `${stagePct}%` }} />
                  </div>
                  <p className="sim-panel-note opt-orb-note">
                    {activeJobVisible ? (
                      <>
                        {pacing.buffered ? `Pacing observed phases at ${theatreSpeed}× — optimizer keeps running in the background. ` : ''}
                        {orbNote}
                        {snap ? ' Previous results stay below until this run finishes.' : ''}
                      </>
                    ) : snap ? (
                      <>
                        Playing back observed optimizer phases at {theatreSpeed}×. Results are already ready below.
                        {pacing.buffered ? ` ${Math.max(0, pacing.total - 1 - pacing.index)} phase${pacing.total - 1 - pacing.index === 1 ? '' : 's'} left.` : ''}
                      </>
                    ) : (
                      <>Finalizing results at {theatreSpeed}× playback…</>
                    )}
                  </p>
                  <div className="opt-progress-actions">
                    {activeJobVisible && pausedForBuild && (
                      <button type="button" className="btn btn-sm btn-primary" onClick={resume}>
                        <Play size={12} aria-hidden="true" /> Resume
                      </button>
                    )}
                    {activeJobVisible && (
                      <button type="button" className="btn btn-sm btn-danger" onClick={cancel}>
                        <Square size={12} aria-hidden="true" /> {queuedForBuild ? 'Cancel queued' : pausedForBuild ? 'Cancel paused' : 'Cancel search'}
                      </button>
                    )}
                    {(!activeJobVisible || pacing.buffered || pacing.finishing) && (
                      <button type="button" className="btn btn-sm" onClick={pacing.skip}>
                        Skip to results
                      </button>
                    )}
                  </div>
                </div>
              </section>
            ) : doneStageOpen && snap && bestOutcome ? (
              <section className="opt-progress opt-orb-panel opt-live-panel is-done-stage" role="region" aria-label="Optimizer stage replay">
                <div className="opt-live-stage">
                  <OptimizeLiveStage
                    pct={100}
                    phase="Done"
                    detail={`Accepted result: best candidate #${bestOutcome.rank}`}
                    build={snap.request.build ?? build}
                    request={snap.request}
                    result={snap.result}
                    running={false}
                    reducedMotion={reducedMotion}
                    poolLabel={snap.poolLabel ?? livePool.poolLabel}
                    data={data}
                    speed={theatreSpeed}
                    onSpeedChange={setTheatreSpeed}
                  />
                </div>
                <div className="opt-orb-body">
                  <div className="opt-orb-head">
                    <span className="obs-kicker">Live stage replay · Done</span>
                    <span className="opt-orb-pct">100%</span>
                  </div>
                  <p className="opt-progress-phase">
                    <strong>Done</strong> — accepted result <strong>best candidate #{bestOutcome.rank}</strong> (best candidate only).
                  </p>
                  <div
                    className="coverage-bar opt-orb-bar"
                    role="progressbar"
                    aria-label="Optimizer progress"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={100}
                    aria-valuetext="Done — 100%"
                  >
                    <span style={{ width: '100%' }} />
                  </div>
                  <p className="sim-panel-note opt-orb-note">
                    Stage replay of the accepted result. Replays and details stay below.
                  </p>
                  <div className="opt-progress-actions">
                    <button type="button" className="btn btn-sm" onClick={() => setStageOpen(false)}>
                      <ChevronUp size={12} aria-hidden="true" /> Hide stage
                    </button>
                  </div>
                </div>
              </section>
            ) : showReplayStrip && snap && bestOutcome ? (
              <section className="opt-replay-strip" aria-label="Optimizer result summary">
                <div className="opt-replay-strip-main">
                  <span className="opt-replay-kicker">Best result</span>
                  <span className="opt-replay-title">Candidate #{bestOutcome.rank}</span>
                  <span className="opt-replay-meta">
                    Dummy {formatDamage(bestOutcome.dummy)} · Enemy {fmtPct(bestOutcome.enemyHp)}% HP · Score {fmtScore(bestOutcome.score)}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn-sm opt-replay-stage-btn"
                  aria-expanded={false}
                  onClick={() => setStageOpen(true)}
                >
                  <Play size={12} aria-hidden="true" /> Replay stage
                </button>
              </section>
            ) : null}
          </div>
        )}

        <div className={`opt-layout${running || snap ? ' has-output' : ''}`}>
          <aside className="opt-config" aria-label="Optimizer settings" hidden={configHidden}>
            <div className="opt-config-scroll" ref={configScrollRef}>
              <section className="opt-section opt-goal-section">
                <div className="opt-sec-head-row">
                  <h2>Goal</h2>
                  <span className="opt-sec-badge">{presetLabel}</span>
                  <InfoTip
                    content={activePreset
                      ? `${activePreset.label}: ${activePreset.description}${activePreset.objectiveLabel ? ` Objective: ${activePreset.objectiveLabel}.` : ''} Weights: ${activePreset.weightSummary || 'custom'}.`
                      : 'Custom weights for this build. Use the preset cards to reset to a strategy, or adjust weights under Scoring.'}
                    label="About the selected goal preset"
                    placement="bottom"
                  />
                </div>
                <div className="opt-preset-list" role="group" aria-label="Goal presets">
                  {presets.map((p) => {
                    const selected = preset === p.id;
                    return (
                      <button
                        type="button"
                        key={p.id}
                        className={`opt-preset-card${selected ? ' is-active' : ''}`}
                        aria-pressed={selected}
                        aria-label={`${p.label}${p.objectiveLabel ? ` (${p.objectiveLabel})` : ''}: ${p.description}${p.weightSummary ? ` Weights: ${p.weightSummary}.` : ''}`}
                        onClick={() => applyPreset(p.id)}
                      >
                        <span className="opt-preset-name-row">
                          <span className="opt-preset-name">{p.label}</span>
                          {p.objective === 'no-loss' && <span className="opt-preset-badge">No-loss</span>}
                          {p.objective === 'survival' && <span className="opt-preset-badge">Survive {p.survivalTurns ?? 20}</span>}
                          {p.softCost && <span className="opt-preset-badge">Cost</span>}
                          {p.hardRd && <span className="opt-preset-badge">Hard RD</span>}
                          {selected && <span className="opt-preset-picked" aria-hidden="true">Selected</span>}
                        </span>
                        <span className="opt-preset-line">{p.optimizes}</span>
                      </button>
                    );
                  })}
                  {preset === 'custom' && (
                    <span className="opt-custom-tag">Custom weights — edited below</span>
                  )}
                </div>
                <p className="opt-goal-note">
                  {activePreset
                    ? [
                        activePreset.objectiveLabel && activePreset.objective !== 'clear' ? activePreset.objectiveLabel : '',
                        activePreset.sacrifices ? `Trade-off: ${activePreset.sacrifices}` : activePreset.optimizes,
                      ].filter(Boolean).join(' · ')
                    : 'Custom scoring weights for this build.'}
                </p>
                <p className="opt-goal-note opt-goal-note-sub">
                  Presets set scoring weights and may enable cost, hard RD or an objective mode.
                  <InfoTip
                    content="Goal preset cards are driven by the optimizer preset list. Selecting one rewrites the scoring weights (and any preset objective, soft-cost or hard-RD setting). Fine-tune weights and fusion policy under Scoring."
                    label="About goal presets"
                    placement="bottom"
                  />
                </p>
              </section>

              <section className="opt-section opt-pool-section">
                <div className="opt-sec-head-row">
                  <h2>Candidate pool</h2>
                  <span className="opt-sec-badge">{fmtInt(livePool.eligibleCount)} eligible</span>
                </div>
                <button
                  type="button"
                  className={`opt-pool-card${livePool.creatures.length === 0 ? ' is-warn' : ''}`}
                  onClick={() => openPoolModal('pool')}
                  aria-haspopup="dialog"
                  aria-label={`Creature pool, locks and rules: ${livePool.poolLabel}, ${fmtInt(livePool.eligibleCount)} eligible${extraRequired > 0 ? ` plus ${extraRequired} required` : ''}, gear policy ${gearPolicyLabel}. Open creature pool, locks and rules`}
                >
                  <span className="opt-pool-line">
                    <span className="opt-pool-name">{livePool.poolLabel}</span>
                    <span className="opt-pool-edit"><Pencil size={11} aria-hidden="true" /> Change</span>
                  </span>
                  <span className="opt-pool-meta">
                    <strong>{fmtInt(livePool.eligibleCount)}</strong> eligible{extraRequired > 0 ? ` + ${extraRequired} req` : ''} · {fmtInt(livePool.totalCount)} statted
                    {hardRdFilter != null ? ` · RD ≤ ${hardRdFilter}` : ''}
                    {requiredTotal > 0 || bannedTotal > 0 || lockCount > 0 ? (
                      <span className="opt-pool-constraints">
                        {requiredTotal > 0 ? ` · ${requiredTotal} required` : ''}
                        {bannedTotal > 0 ? ` · ${bannedTotal} banned` : ''}
                        {lockCount > 0 ? ` · ${lockCount} lock${lockCount === 1 ? '' : 's'}` : ''}
                      </span>
                    ) : null}
                  </span>
                  <span className="opt-pool-gear">Gear · {gearPolicyLabel}</span>
                </button>
                <div className="opt-pool-quick" aria-label="Pool categories and filters">
                  <div className="opt-pool-quick-head">
                    <span className="opt-pool-quick-title">Categories <em>multi-select</em></span>
                    <button
                      type="button"
                      className="link-btn"
                      onClick={resetPoolSelection}
                      disabled={candidateMode === 'all' && customPoolIds.length === 0}
                    >
                      Reset pool
                    </button>
                  </div>
                  <div className="opt-pool-chips" role="group" aria-label="Pool categories (multi-select)">
                    {([
                      ['all', 'All creatures'],
                      ['build', 'Current build'],
                      ['party-family', 'Party families'],
                      ['party-class', 'Party classes'],
                    ] as [CandidateMode, string][]).map(([id, label]) => {
                      const active = poolSelection.modes.includes(id);
                      return (
                        <button
                          key={id}
                          type="button"
                          className={`opt-pool-chip${active ? ' is-active' : ''}`}
                          aria-pressed={active}
                          onClick={() => togglePoolMode(id)}
                        >
                          {label}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      className={`opt-pool-chip${poolSelection.modes.includes('custom') ? ' is-active' : ''}`}
                      aria-pressed={poolSelection.modes.includes('custom')}
                      onClick={() => togglePoolMode('custom')}
                    >
                      Custom pool
                    </button>
                  </div>
                  <div className="opt-pool-chips" role="group" aria-label="Archetype pools (multi-select)">
                    {ARCHETYPE_DEFS.map((def) => {
                      const mode = `theme:${def.id}` as CandidateMode;
                      const active = poolSelection.modes.includes(mode);
                      return (
                        <button
                          key={def.id}
                          type="button"
                          className={`opt-pool-chip${active ? ' is-active' : ''}`}
                          aria-pressed={active}
                          aria-label={`${def.label} — ${def.description}`}
                          onClick={() => togglePoolMode(mode)}
                        >
                          {def.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                  <div className="opt-pool-filter-row">
                    <span className="opt-pool-quick-title">Class</span>
                    <div className="opt-pool-chips" role="group" aria-label="Class filter">
                      {CLASS_NAMES.map((klass) => {
                        const active = poolSelection.classes.includes(klass);
                        return (
                          <button
                            key={klass}
                            type="button"
                            className={`opt-pool-chip is-filter${active ? ' is-active' : ''}`}
                            aria-pressed={active}
                            onClick={() => togglePoolClassFilter(klass)}
                          >
                            {klass}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="opt-pool-filter-row">
                    <span className="opt-pool-quick-title">Origin</span>
                    <div className="opt-pool-chips" role="group" aria-label="Origin filter">
                      {ORIGIN_IDS.map((origin) => {
                        const active = poolSelection.origins.includes(origin);
                        const label = origin.charAt(0).toUpperCase() + origin.slice(1);
                        return (
                          <button
                            key={origin}
                            type="button"
                            className={`opt-pool-chip is-filter${active ? ' is-active' : ''}`}
                            aria-pressed={active}
                            onClick={() => togglePoolOriginFilter(origin)}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  {(hasPoolFilters || poolSelection.modes.includes('custom') || poolSelection.families.length > 0 || customPoolIds.length > 0) && (
                    <div className="opt-pool-active" aria-live="polite">
                      <span className="opt-pool-active-label">Active:</span>
                      {poolSelection.classes.map((k) => (
                        <span className="opt-pool-tag" key={`class-${k}`}>
                          {k} class
                          <button type="button" aria-label={`Remove ${k} class filter`} onClick={() => togglePoolClassFilter(k)}>
                            <X size={11} aria-hidden="true" />
                          </button>
                        </span>
                      ))}
                      {poolSelection.families.map((f) => (
                        <span className="opt-pool-tag" key={`family-${f}`}>{f} family</span>
                      ))}
                      {poolSelection.origins.map((o) => (
                        <span className="opt-pool-tag" key={`origin-${o}`}>
                          {o} origin
                          <button type="button" aria-label={`Remove ${o} origin filter`} onClick={() => togglePoolOriginFilter(o)}>
                            <X size={11} aria-hidden="true" />
                          </button>
                        </span>
                      ))}
                      {poolSelection.modes.includes('custom') && (
                        <span className="opt-pool-tag">{customPoolIds.length} custom picked</span>
                      )}
                      {poolSelection.families.length > 0 && (
                        <button type="button" className="link-btn" onClick={() => updatePoolSelection({ families: [] })}>Clear families</button>
                      )}
                      {hasPoolFilters && (
                        <button type="button" className="link-btn" onClick={clearPoolFilters}>Clear filters</button>
                      )}
                    </div>
                  )}
                  <div className="opt-pool-quick-foot">
                    <button type="button" className="link-btn" onClick={() => openPoolModal('pool')}>Exact picks &amp; families…</button>
                    <button type="button" className="link-btn" onClick={() => openPoolModal('constraints')}>
                      Required / banned{requiredTotal + bannedTotal > 0 ? ` (${requiredTotal + bannedTotal})` : ''}
                    </button>
                    <button type="button" className="link-btn" onClick={() => openPoolModal('locks')}>
                      Locks &amp; gear{lockCount > 0 ? ` (${lockCount})` : ''}
                    </button>
                  </div>
                </div>
                <label className="opt-field opt-runfield-spec">
                  <span>Specialization</span>
                  <select
                    className="obs-field obs-field-sm opt-spec-select"
                    aria-label="Specialization mode"
                    value={specMode}
                    onChange={(e) => setSpecMode(e.target.value as 'lock' | 'choose')}
                  >
                    <option value="lock">{currentSpecName ? `Lock ${currentSpecName}` : 'Lock: Any spec (none)'}</option>
                    <option value="choose">Optimizer chooses ({allowedSpecIds === null ? data.specs.length : allowedSpecIds.length}/{data.specs.length})</option>
                  </select>
                </label>
              </section>

              <section className="opt-section opt-moves-section">
                <div className="opt-sec-head-row">
                  <h2>What may change</h2>
                  <span className="opt-sec-badge">{enabledMoves}/{OPTIMIZER_MOVES.length}</span>
                  <div className="opt-mini-actions">
                    <button type="button" className="link-btn" onClick={() => setAllMoves(true)}>All</button>
                    <span className="opt-mini-sep" aria-hidden="true">·</span>
                    <button type="button" className="link-btn" onClick={() => setAllMoves(false)}>None</button>
                  </div>
                </div>
                <div className="opt-moves">
                  {OPTIMIZER_MOVES.map((m) => (
                    <label className="opt-move" key={m.id}>
                      <input
                        type="checkbox"
                        checked={moves[m.id]}
                        aria-describedby={`opt-move-hint-${m.id}`}
                        onChange={(e) => setMoves((prev) => ({ ...prev, [m.id]: e.target.checked }))}
                      />
                      <span><strong>{m.label}</strong></span>
                    </label>
                  ))}
                </div>
                <div className="sr-only">
                  {OPTIMIZER_MOVES.map((m) => (
                    <span key={m.id} id={`opt-move-hint-${m.id}`}>{m.label}: {m.hint}</span>
                  ))}
                </div>
              </section>

              <section className="opt-section opt-scoring-section">
                <div className="opt-sec-head-row">
                  <h2>Scoring</h2>
                  <span className="opt-sec-badge">{presetLabel}</span>
                  <InfoTip
                    content="Objective = Σ weight × quality across Training Dummy (damage, kill speed, Speed) and Enemy attack (expected survival, worst-case survival, control, reliability), plus optional build cost. Clause coverage is reported separately in results and never scored."
                    label="About scoring"
                    placement="bottom"
                  />
                </div>
                <div className="opt-weight-summary" aria-label="Current goal weights">
                  {weightEntries.map((entry) => (
                    <InfoTip
                      key={entry.id}
                      plain
                      placement="top"
                      triggerClassName="opt-weight-chip"
                      label={`${entry.label}: ${entry.value}`}
                      content={`${entry.label} weight is set to ${entry.value}.`}
                    >
                      {entry.short} <strong>{entry.value}</strong>
                    </InfoTip>
                  ))}
                </div>
                <Accordion
                  className="opt-weight-acc"
                  title="Custom weights"
                  meta={preset !== 'custom' ? 'preset untouched' : 'editing'}
                  open={weightsOpen}
                  onOpenChange={setWeightsOpen}
                >
                  <div className="opt-weights">
                    {GOAL_DEFS.map((g) => (
                      <label className="opt-weight" key={g.id}>
                        <span>{g.label} <em>{goals[g.id] ?? 0}</em></span>
                        <input
                          type="range"
                          min={0}
                          max={10}
                          step={1}
                          value={Number(goals[g.id] ?? 0)}
                          aria-label={`${g.label} weight`}
                          aria-describedby={`opt-goal-hint-${g.id}`}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            setPreset('custom');
                            setGoals((prev) => ({ ...prev, [g.id]: v }));
                          }}
                        />
                      </label>
                    ))}
                  </div>
                  <div className="sr-only">
                    {GOAL_DEFS.map((g) => (
                      <span key={g.id} id={`opt-goal-hint-${g.id}`}>{g.label}: {g.hint}</span>
                    ))}
                  </div>
                  <p className="sim-panel-note">Sliders save as custom weights for this build.</p>
                </Accordion>
                {Number(goals.acquisition ?? 0) > 0 && !softCost && (
                  <div className="opt-warn-line" role="note">
                    <AlertTriangle size={12} aria-hidden="true" />
                    <span>Acquisition weight is {goals.acquisition}, but soft cost scoring is off — acquisition does not affect ranking.</span>
                    <button type="button" className="link-btn" onClick={() => onSoftCostChange(true)}>Enable soft cost</button>
                  </div>
                )}
                {Number(goals.acquisition ?? 0) === 0 && softCost && (
                  <div className="opt-warn-line" role="note">
                    <AlertTriangle size={12} aria-hidden="true" />
                    <span>Soft cost scoring is on, but the acquisition weight is 0 — it has no effect on ranking.</span>
                  </div>
                )}

                <div className="opt-fusion-policy">
                  <label className="opt-field">
                    <span>Fusion policy</span>
                    <select
                      className="obs-field obs-field-sm"
                      aria-label="Fusion policy"
                      value={fusionPolicy}
                      onChange={(e) => setFusionPolicy(e.target.value as FusionPolicy)}
                    >
                      {FUSION_POLICIES.map((p) => (
                        <option key={p.id} value={p.id}>{p.label}</option>
                      ))}
                    </select>
                  </label>
                  <p className="sim-panel-note">{FUSION_POLICY_NOTES[fusionPolicy]}</p>
                  {!moves.fusions && (
                    <p className="sim-panel-note">Fusion partners move is off — existing pairs are gated by policy only.</p>
                  )}
                </div>
              </section>

              <details
                id="opt-advanced-setup"
                ref={advancedRef}
                className={`opt-section opt-advanced obs-acc${advancedOpen ? ' is-open' : ''}`}
                onToggle={onAdvancedToggle}
              >
                <summary>
                  <span className="opt-advanced-title">Advanced setup</span>
                  <span className="opt-advanced-meta">{advancedMeta}</span>
                </summary>
                <div className="opt-advanced-body">
                  <div className="opt-advanced-block">
                    <div className="opt-advanced-head"><span>Simulation snapshot</span></div>
                    <SimSettingsPanel options={sim} onChange={setSimOptions} compact showScenario={false} />
                    <div className="opt-note-row">
                      <p className="sim-panel-note opt-local-note">Saved with this build only — global defaults live in Settings.</p>
                      <InfoTip
                        content="Optimize keeps its own snapshot of simulation settings so edits here never overwrite global Sim & Optimizer defaults. Reset config returns to the Settings defaults."
                        label="About local snapshot settings"
                        placement="bottom"
                      />
                    </div>
                  </div>

                  <div className="opt-advanced-block">
                    <label className="opt-field">
                      <span>Gear replacement policy</span>
                      <select
                        className="obs-field obs-field-sm"
                        aria-label="Gear replacement policy"
                        value={gearPolicy}
                        onChange={(e) => setGearPolicy(e.target.value as GearPolicy)}
                      >
                        {GEAR_POLICIES.map((p) => (
                          <option key={p.id} value={p.id}>{p.label}</option>
                        ))}
                      </select>
                    </label>
                    <p className="sim-panel-note">{gearPolicyDef?.hint}</p>

                    <label className="opt-field">
                      <span>Partner fusion pool</span>
                      <select
                        className="obs-field obs-field-sm"
                        aria-label="Partner fusion pool"
                        value={partnerPoolScope}
                        onChange={(e) => setPartnerPoolScope(e.target.value as PartnerPoolScope)}
                      >
                        {PARTNER_POOL_SCOPES.map((p) => (
                          <option key={p.id} value={p.id}>{p.label}</option>
                        ))}
                      </select>
                    </label>
                    <p className="sim-panel-note">{partnerPoolDef?.hint}</p>
                  </div>

                  <div className="opt-advanced-block">
                    <div className="opt-advanced-head">
                      <span>Stage preset &amp; gear caps</span>
                    </div>
                    <label className="opt-field">
                      <span>Stage preset</span>
                      <select
                        className="obs-field obs-field-sm"
                        aria-label="Stage preset"
                        value={stageId ?? ''}
                        onChange={(e) => setStageId(isStagePresetId(e.target.value) ? e.target.value : null)}
                      >
                        <option value="">None — uncapped planning</option>
                        {STAGE_PRESET_IDS.map((id) => (
                          <option key={id} value={id}>{STAGE_META[id].stageLabel}</option>
                        ))}
                      </select>
                    </label>
                    {resolvedGearCaps ? (
                      <p className="sim-panel-note opt-caps-line">
                        Active caps: {gearCapsSummary(resolvedGearCaps)}
                        {gearCaps ? ' · explicit gearCaps applied' : ''}
                        <span className="sr-only"> — stage caps are advisory planning envelopes, not game restrictions.</span>
                      </p>
                    ) : (
                      <p className="sim-panel-note">No stage/gear caps — optimizer may use any gear in the selected pool.</p>
                    )}
                    {gearCaps && (
                      <div className="opt-advanced-actions">
                        <button type="button" className="link-btn" onClick={() => setGearCaps(null)}>Clear explicit gear caps</button>
                      </div>
                    )}
                    <p className="sim-panel-note">Stage presets apply generic planning caps; explicit gearCaps are merged over them.</p>
                  </div>

                  <div className="opt-advanced-block">
                    <div className="opt-advanced-head"><span>Acquisition</span></div>
                    <label className="sim-check">
                      <input type="checkbox" checked={hardRdEnabled} onChange={(e) => onHardRdEnabledChange(e.target.checked)} />
                      Hard filter: only creatures/gear available by RD
                    </label>
                    {hardRdEnabled && (
                      <label className="opt-field opt-field-inline">
                        <span>Maximum Realm Depth</span>
                        <input
                          className="obs-field obs-field-sm sim-num"
                          type="number"
                          min={1}
                          max={MAX_RD}
                          value={hardRd}
                          onChange={(e) => onHardRdChange(Number(e.target.value))}
                        />
                      </label>
                    )}
                    <label className="sim-check">
                      <input type="checkbox" checked={softCost} onChange={(e) => onSoftCostChange(e.target.checked)} />
                      Soft cost score (Brimstone + Piety/5 + card counts×100)
                    </label>
                    <label className="sim-check">
                      <input type="checkbox" checked={maxCostEnabled} onChange={(e) => setMaxCostEnabled(e.target.checked)} />
                      Hard acquisition cost cap
                    </label>
                    {maxCostEnabled && (
                      <label className="opt-field opt-field-inline">
                        <span>Maximum acquisition cost</span>
                        <input
                          className="obs-field obs-field-sm sim-num"
                          type="number"
                          min={0}
                          step={100}
                          value={maxCost}
                          onChange={(e) => setMaxCost(Math.max(0, Math.round(Number(e.target.value) || 0)))}
                        />
                      </label>
                    )}
                    <p className="sim-panel-note">
                      Hard RD removes creatures unlocking above it, skips Relics below RD 65 and Anointments/Guild targets below RD 415. Cost cap is a hard constraint on estimated build cost.
                    </p>
                  </div>

                  {specMode === 'choose' && (
                    <div className="opt-advanced-block">
                      <div className="opt-advanced-head">
                        <span>Allowed specializations</span>
                        <div className="opt-mini-actions">
                          <button type="button" className="link-btn" onClick={() => setAllowedSpecIds(null)}>All</button>
                          <span className="opt-mini-sep" aria-hidden="true">·</span>
                          <button type="button" className="link-btn" onClick={() => setAllowedSpecIds([])}>None</button>
                        </div>
                      </div>
                      <div className="opt-spec-grid">
                        {data.specs.map((s) => {
                          const checked = allowedSpecIds === null || allowedSpecIds.includes(s.id);
                          return (
                            <label className="opt-check-row" key={s.id}>
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  const allIds = data.specs.map((x) => x.id);
                                  const current = allowedSpecIds === null ? allIds : allowedSpecIds;
                                  const next = e.target.checked
                                    ? [...current, s.id].filter((x, i, a) => a.indexOf(x) === i)
                                    : current.filter((x) => x !== s.id);
                                  setAllowedSpecIds(next.length === allIds.length ? null : next);
                                }}
                              />
                              <span>{s.name}</span>
                            </label>
                          );
                        })}
                      </div>
                      {allowedSpecsEmpty && <p className="opt-warn-line" role="note"><AlertTriangle size={12} aria-hidden="true" /> No specialization is allowed — the run would be infeasible.</p>}
                    </div>
                  )}

                  <div className="opt-advanced-block">
                    <div className="opt-advanced-head">
                      <span>Locks &amp; rules</span>
                    </div>
                    <div className="opt-advanced-actions">
                      <button type="button" className="btn btn-sm" onClick={() => openPoolModal('locks')}>Open locks &amp; gear</button>
                      <button type="button" className="btn btn-sm" onClick={() => openPoolModal('constraints')}>Required &amp; banned</button>
                    </div>
                    <p className="sim-panel-note">
                      {lockCount > 0 ? `${lockCount} slot lock${lockCount === 1 ? '' : 's'} active.` : 'No slot locks.'}
                      {' '}{constraintTotal > 0 ? `${requiredTotal} required / ${bannedTotal} banned constraint${constraintTotal === 1 ? '' : 's'}.` : 'No required/banned constraints.'}
                    </p>
                  </div>

                  <div className="opt-advanced-block">
                    <div className="opt-advanced-head"><span>Config &amp; saved results</span></div>
                    <div className="opt-advanced-actions">
                      <button type="button" className="btn btn-sm" onClick={handleResetConfig}>
                        <RotateCcw size={12} aria-hidden="true" /> Reset config
                      </button>
                      <button type="button" className="btn btn-sm" onClick={handleClearSavedResults}>Clear saved results &amp; pins</button>
                    </div>
                    <p className="sim-panel-note">
                      Config restores per build; reset returns to the global defaults. Results and pins auto-restore per build.
                    </p>
                  </div>
                </div>
              </details>
            </div>
          </aside>

          <main className="opt-results" aria-live="polite" aria-busy={running} ref={resultsRef} hidden={resultsHidden}>
            {showPlaceholder && (
              <div className="opt-placeholder">
                <EmptyDiorama
                  className="opt-empty"
                  title="Run the optimizer to rank alternatives"
                  line="Scores the Training Dummy + real enemy-attack dual benchmarks; the original build stays untouched until you save a copy."
                  sprites={placeholderSprites}
                  icon={<FlaskConical size={20} />}
                />
              </div>
            )}

            {error && (
              <div className="opt-error" role="alert">
                <AlertTriangle size={15} aria-hidden="true" />
                <span><strong>Optimizer error:</strong> {error}</span>
              </div>
            )}

            {snap && view && (
              <OptimizeResultPanel
                snapshot={snap}
                view={view}
                stale={stale}
                running={running}
                pins={pins}
                onSelect={setSelected}
                onRunAgain={run}
                onSave={saveCopy}
                onExport={downloadJson}
                onCopyJson={copyJson}
                onSaveAndCompare={saveAndCompare}
                onTogglePin={(sig) => setPins((prev) => {
                  const next = new Set(prev);
                  if (next.has(sig)) next.delete(sig); else next.add(sig);
                  return next;
                })}
                onOpenPool={(tab) => openPoolModal(tab)}
                onRequestReplay={requestReplay}
                replayBusy={replayBusy}
              />
            )}
          </main>
        </div>
      </div>

      <CandidatePoolModal
        open={poolOpen}
        build={build}
        mode={candidateMode}
        customPoolIds={customPoolIds}
        hardMaxRd={hardRdFilter}
        constraints={effectiveConstraints}
        locks={locks}
        gearPolicy={gearPolicy}
        initialTab={poolTab}
        onChangeMode={handleModeChange}
        onChangeCustomPoolIds={setCustomPoolIds}
        onChangeConstraints={setConstraints}
        onChangeLocks={setLocks}
        onChangeGearPolicy={setGearPolicy}
        onClose={() => setPoolOpen(false)}
      />

      <ReplayModal
        open={replayOpen != null}
        onClose={() => setReplayOpen(null)}
        result={replayOpen?.result}
        title={replayOpen?.title ?? 'Battle replay'}
        subtitle={replayOpen
          ? `${replayOpen.scenarioLabel} · ${replayOpen.buildName} — on-demand full simulation, computed locally; nothing is saved.`
          : 'On-demand full simulation from the deterministic combat simulator.'}
        scenarioLabel={replayOpen?.scenarioLabel}
        buildName={replayOpen?.buildName}
        showRngSwitch
      />

      {notice && <div className="toast" role="status"><CheckCircle2 size={14} aria-hidden="true" /> {notice}</div>}
    </div>
  );
}

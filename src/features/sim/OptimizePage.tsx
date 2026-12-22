import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, CheckCircle2, FlaskConical, Info, Pencil, Sparkles, Square,
} from 'lucide-react';
import { useAppData } from '../../lib/data';
import { useBuild, useBuilds } from '../../lib/store';
import { loadSimOptions, saveSimOptions } from '../../lib/sim/settings';
import { classColor } from '../../lib/format';
import { ARCHETYPE_IDS, archetypeCreatureIds, resolveCandidatePool, type CandidateMode } from '../../lib/sim/candidatePools';
import { ATLAS_GUIDE_STAGES, ATLAS_STAGE_META, isAtlasGuideStageId } from '../../lib/atlasGuides';
import { evaluateBuild } from '../../lib/sim/evaluate';
import {
  DEFAULT_GOALS, FUSION_POLICIES, OPTIMIZER_MOVES,
  type FusionPolicy, type OptimizerMove, type OptimizerProgress, type SimOptions, type SimResult,
} from '../../lib/sim/types';
import {
  DEFAULT_CONTROL_WEIGHT, EMPTY_OPTIMIZER_CONSTRAINTS, GEAR_POLICIES, LOCK_ROWS, PARTNER_POOL_SCOPES,
  normalizeGoals,
  type GearPolicy, type OptimizeConfig, type OptimizerCandidateResultV2, type OptimizerConstraintsExtended,
  type OptimizerGearCaps, type OptimizerGoalWeights, type OptimizerRequestInput, type OptimizerResultV2,
  type OptimizerSlotLocks, type PartnerPoolScope,
} from '../../lib/sim/optimizerTypes';
import { defaultOptimizeConfig, resolveOptimizerGearCaps } from '../../lib/sim/optimizer';
import { buildSaveAndCompareNavigation, buildOptimizedCopy as makeOptimizedCopy } from '../../lib/sim/optimizerOutput';
import type { MadeBuildOption } from '../../lib/sim/optimizerCompare';
import {
  clearOptimizeResultState, deleteOptimizePreset, listOptimizePresets, loadOptimizeConfig, loadOptimizeResultState,
  resetOptimizeConfig, saveOptimizeConfig, saveOptimizePreset, saveOptimizeResultState, type OptimizePreset,
  type PersistedOptimizeSnapshot,
} from '../../lib/optimizeStore';
import type { AtlasGuideStageId, Build } from '../../lib/types';
import { BuildWorkspaceNav } from '../build/BuildWorkspaceNav';
import { isStageOptimizeRouteState } from '../upgrade/upgradeLinks';
import { SimSettingsPanel } from '../sim/SimSettingsPanel';
import { CandidatePoolModal, buildCreaturePoolIds } from './CandidatePoolModal';
import { CreatureSprite, EmptyState } from '../../components/ui';
import { Accordion, Chip, EmptyDiorama } from '../../components/obsidian';
import { ScryingRing } from '../../components/Motion';
import { ReplayModal } from './replay';
import { ScryingOrb } from './optimize/OptimizeOrb';
import { OptimizeResultPanel } from './optimize/OptimizeResultPanel';
import {
  fmtInt, fmtPct, fusionPolicyLabel, gearCapsSummary, replayBenchmarkSpec, replayCacheKey,
  replayOptionsFor, type ReplayBenchmark, type ResultSnapshot,
} from './optimize/optimizeUi';
import '../sim/sim.css';
import './optimize.css';

const MAX_RD = 600;

const GOAL_DEFS: { id: keyof OptimizerGoalWeights; label: string; hint: string }[] = [
  { id: 'damage', label: 'Dummy damage', hint: 'Training Dummy expected damage vs the starting build (offense component).' },
  { id: 'ttk', label: 'Dummy kill speed', hint: 'Training Dummy time-to-kill over the snapshot horizon.' },
  { id: 'speed', label: 'Dummy speed', hint: 'Average party Speed and acting first, scored against a level-based reference.' },
  { id: 'survivability', label: 'Enemy survival', hint: 'Enemy-attack benchmark: team HP remaining after real enemies attack across turns.' },
  { id: 'control', label: 'Enemy control', hint: 'Enemy-attack benchmark: debuffs applied, triggers, dodges, resurrections and minions (log-scaled).' },
  { id: 'consistency', label: 'Enemy reliability', hint: 'Enemy-attack benchmark: worst-case floor relative to expected.' },
  { id: 'acquisition', label: 'Acquisition cost', hint: 'Soft acquisition cost only (requires soft cost scoring).' },
];

interface GoalPresetDef {
  id: string;
  label: string;
  weights: OptimizerGoalWeights;
  softCost: boolean;
  hardRd: boolean;
}

const GOAL_PRESETS: GoalPresetDef[] = [
  { id: 'balanced', label: 'Balanced', weights: { ...DEFAULT_GOALS, control: DEFAULT_CONTROL_WEIGHT }, softCost: false, hardRd: false },
  { id: 'damage', label: 'Max damage', weights: { damage: 10, ttk: 4, survivability: 1, consistency: 1, speed: 1, acquisition: 0, control: 2 }, softCost: false, hardRd: false },
  { id: 'safe', label: 'Safe', weights: { damage: 4, ttk: 2, survivability: 9, consistency: 5, speed: 1, acquisition: 0, control: 5 }, softCost: false, hardRd: false },
  { id: 'control', label: 'Control', weights: { damage: 4, ttk: 2, survivability: 5, consistency: 4, speed: 1, acquisition: 0, control: 9 }, softCost: false, hardRd: false },
  { id: 'budget', label: 'Budget', weights: { damage: 5, ttk: 3, survivability: 4, consistency: 2, speed: 1, acquisition: 7, control: 3 }, softCost: true, hardRd: true },
];

const ALL_MOVES_ON: Record<OptimizerMove, boolean> = {
  roster: true, fusions: true, order: true, traits: true, gems: true, artifacts: true, relics: true, perks: true, cards: true,
};
const ALL_MOVES_OFF: Record<OptimizerMove, boolean> = {
  roster: false, fusions: false, order: false, traits: false, gems: false, artifacts: false, relics: false, perks: false, cards: false,
};
const LOCK_KEYS = LOCK_ROWS.map((r) => r.key);

type OptimizerWorkerMessageLocal =
  | { type: 'progress'; progress: OptimizerProgress }
  | { type: 'done'; result: OptimizerResultV2 }
  | { type: 'error'; message: string };

interface ReplayOpenState {
  benchmark: ReplayBenchmark;
  result: SimResult;
  buildName: string;
  title: string;
  scenarioLabel: string;
}

function normName(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function normalizeConstraints(raw: Partial<OptimizerConstraintsExtended> | undefined): OptimizerConstraintsExtended {
  const base = { ...EMPTY_OPTIMIZER_CONSTRAINTS };
  if (!raw) return base;
  for (const key of Object.keys(base) as (keyof OptimizerConstraintsExtended)[]) {
    if (key === 'maxAcquisitionCost') {
      base.maxAcquisitionCost = typeof raw.maxAcquisitionCost === 'number' ? raw.maxAcquisitionCost : null;
    } else if (Array.isArray(raw[key])) {
      (base[key] as string[]) = (raw[key] as string[]).filter((x): x is string => typeof x === 'string');
    }
  }
  return base;
}

function normalizeLocks(raw: Partial<OptimizerSlotLocks> | undefined): OptimizerSlotLocks {
  const out: OptimizerSlotLocks = {};
  for (const key of LOCK_KEYS) {
    const arr = raw?.[key];
    if (Array.isArray(arr)) out[key] = Array.from({ length: 6 }, (_, i) => arr[i] === true);
  }
  return out;
}

function mergeRestoredConfig(base: OptimizeConfig, raw: OptimizeConfig | null): OptimizeConfig {
  if (!raw) return base;
  try {
    const goals = normalizeGoals(raw.goals);
    const moves: Record<string, boolean> = { ...base.moves };
    for (const m of OPTIMIZER_MOVES) moves[m.id] = raw.moves?.[m.id] !== false;
    const rawCaps = raw.gearCaps && typeof raw.gearCaps === 'object'
      ? raw.gearCaps
      : (raw.stageCaps && typeof raw.stageCaps === 'object' ? raw.stageCaps : null);
    return {
      ...base,
      sim: raw.sim && typeof raw.sim === 'object' ? { ...base.sim, ...raw.sim } : base.sim,
      goals,
      preset: typeof raw.preset === 'string' ? raw.preset : base.preset,
      moves,
      fusionPolicy: FUSION_POLICIES.some((p) => p.id === raw.fusionPolicy) ? raw.fusionPolicy : base.fusionPolicy,
      gearPolicy: raw.gearPolicy === 'upgrade' || raw.gearPolicy === 'keep' ? raw.gearPolicy : 'free',
      partnerPoolScope: raw.partnerPoolScope === 'any' || raw.partnerPoolScope === 'current' ? raw.partnerPoolScope : 'same',
      candidateMode: typeof raw.candidateMode === 'string' ? raw.candidateMode : base.candidateMode,
      customPoolIds: Array.isArray(raw.customPoolIds) ? raw.customPoolIds.filter((x): x is string => typeof x === 'string') : [],
      specMode: raw.specMode === 'choose' ? 'choose' : 'lock',
      allowedSpecIds: Array.isArray(raw.allowedSpecIds) ? raw.allowedSpecIds.filter((x): x is string => typeof x === 'string') : null,
      softCost: !!raw.softCost,
      hardRdEnabled: !!raw.hardRdEnabled,
      hardRd: Number.isFinite(raw.hardRd) ? Math.max(1, Math.min(MAX_RD, Math.round(raw.hardRd))) : base.hardRd,
      maxCostEnabled: !!raw.maxCostEnabled,
      maxCost: Number.isFinite(raw.maxCost) ? Math.max(0, Math.round(raw.maxCost)) : base.maxCost,
      constraints: normalizeConstraints(raw.constraints),
      locks: normalizeLocks(raw.locks),
      stageId: isAtlasGuideStageId(raw.stageId) ? raw.stageId : (base.stageId ?? null),
      gearCaps: rawCaps ? { ...rawCaps } : (base.gearCaps ?? null),
    };
  } catch {
    return base;
  }
}

function readGearPolicyRouteState(state: unknown): { policy: GearPolicy; fromCompare: boolean } | null {
  if (!state || typeof state !== 'object') return null;
  const s = state as { preselectGearPolicy?: unknown; gearPolicy?: unknown; from?: unknown };
  const value = s.preselectGearPolicy ?? s.gearPolicy;
  if (value !== 'free' && value !== 'upgrade' && value !== 'keep') return null;
  return { policy: value, fromCompare: s.from === 'compare' };
}

function requestSignature(req: OptimizerRequestInput): string {
  return JSON.stringify({
    build: req.build,
    sim: req.sim,
    goals: normalizeGoals(req.goals),
    acquisition: req.acquisition,
    moves: req.moves,
    specMode: req.specMode,
    fusionPolicy: req.fusionPolicy ?? 'prefer',
    candidateMode: req.candidateMode,
    customPoolIds: req.candidateMode === 'custom' ? [...(req.customPoolIds ?? [])].sort() : [],
    requiredCreatureNames: [...req.requiredCreatureNames].sort(),
    bannedCreatureNames: [...req.bannedCreatureNames].sort(),
    requiredTraitNames: [...req.requiredTraitNames].sort(),
    bannedTraitNames: [...req.bannedTraitNames].sort(),
    constraints: req.constraints,
    gearPolicy: req.gearPolicy ?? 'free',
    partnerPoolScope: req.partnerPoolScope ?? 'same',
    locks: req.locks ?? {},
    allowedSpecIds: req.specMode === 'choose' && Array.isArray(req.allowedSpecIds) ? [...req.allowedSpecIds].sort() : null,
    ...(req.stageId ? { stageId: req.stageId } : {}),
    ...(req.gearCaps ? { gearCaps: req.gearCaps } : {}),
  });
}

function isV2Result(result: unknown): result is OptimizerResultV2 {
  if (!result || typeof result !== 'object') return false;
  const r = result as Partial<OptimizerResultV2>;
  return !!r.best && typeof r.best === 'object' && !!r.best.benchmarks?.dummy && !!r.best.benchmarks?.enemy
    && !!r.benchmarks?.enemy && !!r.enemyBenchmarkOptions && !!r.dummyBenchmarkOptions;
}

export function OptimizePage() {
  const { id } = useParams<{ id: string }>();
  const build = useBuild(id);

  if (!build) {
    return (
      <div className="optimize-page">
        <div className="sim-page">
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

  const initialConfig = useMemo(() => {
    const base = defaultOptimizeConfig(loadSimOptions(), build, data);
    return mergeRestoredConfig(base, loadOptimizeConfig(build.id));
  }, [build.id, data]);
  const initialPersisted = useMemo(() => loadOptimizeResultState(build.id), [build.id]);

  const [sim, setSim] = useState<SimOptions>(() => JSON.parse(JSON.stringify(initialConfig.sim)) as SimOptions);
  const [goals, setGoals] = useState<OptimizerGoalWeights>(() => ({ ...initialConfig.goals }));
  const [preset, setPreset] = useState(initialConfig.preset);
  const [weightsOpen, setWeightsOpen] = useState(initialConfig.preset === 'custom');
  const [moves, setMoves] = useState<Record<OptimizerMove, boolean>>(() => {
    const out = { ...ALL_MOVES_ON };
    for (const m of OPTIMIZER_MOVES) out[m.id] = initialConfig.moves[m.id] !== false;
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
  const [locks, setLocks] = useState<OptimizerSlotLocks>(() => normalizeLocks(initialConfig.locks));
  const [stageId, setStageId] = useState<AtlasGuideStageId | null>(() => (isAtlasGuideStageId(initialConfig.stageId) ? initialConfig.stageId : null));
  const [gearCaps, setGearCaps] = useState<OptimizerGearCaps | null>(() => (initialConfig.gearCaps ? { ...initialConfig.gearCaps } : null));

  const [presets, setPresets] = useState<OptimizePreset[]>(() => listOptimizePresets());
  const [presetName, setPresetName] = useState('');
  const [selectedPreset, setSelectedPreset] = useState('');

  const [poolOpen, setPoolOpen] = useState(false);
  const [poolTab, setPoolTab] = useState<'pool' | 'constraints' | 'locks'>('pool');
  const [isStackedViewport, setIsStackedViewport] = useState<boolean>(() => (
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 680px)').matches
      : false
  ));

  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<OptimizerProgress | null>(null);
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
    return s && isV2Result(s.result) && s.request?.buildId === build.id ? s.result.best : null;
  });
  const [pins, setPins] = useState<Set<string>>(() => new Set(initialPersisted.pins));
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [replayOpen, setReplayOpen] = useState<ReplayOpenState | null>(null);
  const [replayBusy, setReplayBusy] = useState<{ benchmark: ReplayBenchmark; signature: string } | null>(null);
  const replayCacheRef = useRef<Map<string, SimResult>>(new Map());
  const replaySeqRef = useRef(0);
  const replayTimerRef = useRef<number | null>(null);

  const workerRef = useRef<Worker | null>(null);
  const runSeqRef = useRef(0);
  const resultsRef = useRef<HTMLElement | null>(null);
  const skipSaveRef = useRef(true);
  const routeStateKeyRef = useRef<string | null>(null);

  useEffect(() => () => {
    runSeqRef.current += 1;
    workerRef.current?.terminate();
    workerRef.current = null;
    replaySeqRef.current += 1;
    if (replayTimerRef.current != null) window.clearTimeout(replayTimerRef.current);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 4200);
    return () => window.clearTimeout(t);
  }, [notice]);

  // Compare's "Optimize · Upgrade existing" link passes { preselectGearPolicy: 'upgrade', from: 'compare' }.
  // Consume it once per history entry (clear the route state so later navigation/reload stays untouched).
  useEffect(() => {
    if (routeStateKeyRef.current === location.key) return;
    routeStateKeyRef.current = location.key;
    const stagePreset = isStageOptimizeRouteState(location.state) ? location.state : null;
    if (stagePreset) {
      setStageId(stagePreset.stageId);
      setGearCaps({ ...stagePreset.gearCaps });
      const stageLabel = ATLAS_STAGE_META[stagePreset.stageId]?.label ?? stagePreset.stageId;
      setNotice(`Starting with Atlas ${stageLabel} stage planning caps from ${stagePreset.from === 'guide' ? 'Guide' : 'Upgrade'}.`);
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
    const el = resultsRef.current;
    if (!el) return undefined;
    const t = window.setTimeout(() => {
      try { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch { el.scrollIntoView(); }
    }, 40);
    return () => window.clearTimeout(t);
  }, [running, isStackedViewport]);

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
      ? 'Choose at least one allowed specialization in Advanced details or switch Specialization to Lock.'
      : livePool.creatures.length === 0
        ? 'No eligible creatures in this pool after filters. Adjust the pool, hard RD, bans or required lists.'
        : 'Add a creature in Edit or choose another creature pool.')
    : null;

  const currentSpecName = build.specializationId
    ? index.specById.get(build.specializationId)?.name ?? 'current spec'
    : null;

  const enabledMoves = OPTIMIZER_MOVES.filter((m) => moves[m.id]).length;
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

  // Auto-restore/save config per build + global fallback.
  useEffect(() => {
    if (skipSaveRef.current) { skipSaveRef.current = false; return; }
    saveOptimizeConfig(build.id, currentConfig);
  }, [build.id, currentConfig]);

  // Auto-restore/save results + pins.
  useEffect(() => {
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
  }, [build.id, snapshot, pins, selected]);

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
    customPoolIds: candidateMode === 'custom' ? [...customPoolIds] : [],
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
    const p = GOAL_PRESETS.find((x) => x.id === pid);
    if (!p) return;
    setPreset(pid);
    setGoals(normalizeGoals(p.weights));
    setSoftCost(p.softCost);
    setHardRdEnabled(p.hardRd);
    if (p.hardRd) setHardRd(240);
    setWeightsOpen(false);
  };

  const markPresetCustomIfMismatch = (nextSoft: boolean, nextHard: boolean, nextRd: number) => {
    const p = GOAL_PRESETS.find((x) => x.id === preset);
    if (!p) return;
    const rdMismatch = p.hardRd && Math.round(nextRd) !== 240;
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

  const handleModeChange = (next: CandidateMode) => {
    if (next === 'custom' && customPoolIds.length === 0) {
      const ids = buildCreaturePoolIds(build, index);
      if (ids.length > 0) setCustomPoolIds(ids);
    }
    setCandidateMode(next);
  };

  const openPoolModal = (tab: 'pool' | 'constraints' | 'locks' = 'pool') => {
    setPoolTab(tab);
    setPoolOpen(true);
  };

  /* ---------------------------------------------------------------------- */
  /* Config presets / reset                                                  */
  /* ---------------------------------------------------------------------- */
  const handleSavePreset = () => {
    const clean = presetName.trim();
    if (!clean) { setNotice('Enter a preset name first.'); return; }
    const next = saveOptimizePreset(clean, currentConfig);
    setPresets(next);
    setSelectedPreset(clean);
    setPresetName('');
    setNotice(`Saved config preset “${clean}”.`);
  };
  const handleLoadPreset = (name: string) => {
    const p = presets.find((x) => x.name === name);
    if (!p) return;
    const merged = mergeRestoredConfig(defaultOptimizeConfig(loadSimOptions(), build, data), p.config);
    setSim(JSON.parse(JSON.stringify(merged.sim)) as SimOptions);
    setGoals({ ...merged.goals });
    setPreset(merged.preset);
    setMoves({ ...ALL_MOVES_ON, ...merged.moves } as Record<OptimizerMove, boolean>);
    setFusionPolicy(merged.fusionPolicy);
    setGearPolicy(merged.gearPolicy);
    setPartnerPoolScope(merged.partnerPoolScope);
    setCandidateMode(merged.candidateMode as CandidateMode);
    setCustomPoolIds(merged.customPoolIds);
    setSpecMode(merged.specMode);
    setAllowedSpecIds(merged.allowedSpecIds);
    setSoftCost(merged.softCost);
    setHardRdEnabled(merged.hardRdEnabled);
    setHardRd(merged.hardRd);
    setMaxCostEnabled(merged.maxCostEnabled);
    setMaxCost(merged.maxCost);
    setConstraints(normalizeConstraints(merged.constraints));
    setLocks(normalizeLocks(merged.locks));
    setStageId(isAtlasGuideStageId(merged.stageId) ? merged.stageId : null);
    setGearCaps(merged.gearCaps ? { ...merged.gearCaps } : null);
    setWeightsOpen(merged.preset === 'custom');
    setNotice(`Loaded config preset “${name}”.`);
  };
  const handleDeletePreset = () => {
    if (!selectedPreset) return;
    const next = deleteOptimizePreset(selectedPreset);
    setPresets(next);
    setNotice(`Deleted config preset “${selectedPreset}”.`);
    setSelectedPreset('');
  };
  const handleResetConfig = () => {
    const base = defaultOptimizeConfig(loadSimOptions(), build, data);
    setSim(JSON.parse(JSON.stringify(base.sim)) as SimOptions);
    setGoals({ ...base.goals });
    setPreset(base.preset);
    setWeightsOpen(false);
    setMoves({ ...ALL_MOVES_ON });
    setFusionPolicy(base.fusionPolicy);
    setGearPolicy(base.gearPolicy);
    setPartnerPoolScope(base.partnerPoolScope);
    setCandidateMode(base.candidateMode as CandidateMode);
    setCustomPoolIds([]);
    setSpecMode('lock');
    setAllowedSpecIds(null);
    setSoftCost(false);
    setHardRdEnabled(false);
    setHardRd(240);
    setMaxCostEnabled(false);
    setMaxCost(base.maxCost);
    setConstraints(normalizeConstraints(EMPTY_OPTIMIZER_CONSTRAINTS));
    setLocks({});
    setStageId(null);
    setGearCaps(null);
    resetOptimizeConfig(build.id);
    saveOptimizeConfig(build.id, base);
    setNotice('Optimizer config reset to defaults (saved presets and results kept).');
  };
  const handleClearSavedResults = () => {
    clearOptimizeResultState(build.id);
    setSnapshot(null);
    setSelected(null);
    setPins(new Set());
    setNotice('Cleared saved optimizer results and pins for this build.');
  };

  /* ---------------------------------------------------------------------- */
  /* Worker lifecycle                                                       */
  /* ---------------------------------------------------------------------- */
  const run = () => {
    if (running || !canRun) return;
    const req = makeRequest();
    const reqKey = requestSignature(req);
    const presetLabel = preset === 'custom'
      ? 'Custom weights'
      : GOAL_PRESETS.find((p) => p.id === preset)?.label ?? 'Custom weights';
    const movesSummary = OPTIMIZER_MOVES.filter((m) => req.moves[m.id]).map((m) => m.label).join(', ') || 'none';
    const poolLabel = livePool.poolLabel;

    setError(null);
    setNotice(null);
    setProgress({ phase: 'Starting worker', pct: 1, detail: 'Starting the background Web Worker and loading simulator data (first run only).' });
    setRunning(true);

    runSeqRef.current += 1;
    const seq = runSeqRef.current;
    workerRef.current?.terminate();
    workerRef.current = null;

    try {
      const worker = new Worker(new URL('../../lib/sim/optimizer.worker.ts', import.meta.url), { type: 'module' });
      workerRef.current = worker;
      const isCurrent = () => seq === runSeqRef.current && workerRef.current === worker;
      worker.onmessage = (ev: MessageEvent<OptimizerWorkerMessageLocal>) => {
        if (!isCurrent()) return;
        const msg = ev.data;
        if (!msg) return;
        if (msg.type === 'progress') {
          setProgress(msg.progress);
        } else if (msg.type === 'done') {
          const nextSnapshot: ResultSnapshot = {
            result: msg.result,
            request: req,
            requestKey: reqKey,
            fusionPolicy: req.fusionPolicy ?? 'prefer',
            presetLabel,
            movesSummary,
            poolLabel,
          };
          setSnapshot(nextSnapshot);
          setSelected(msg.result.best);
          setProgress({ phase: 'Done', pct: 100 });
          setRunning(false);
          worker.terminate();
          if (workerRef.current === worker) workerRef.current = null;
        } else if (msg.type === 'error') {
          setError(msg.message);
          setProgress(null);
          setRunning(false);
          worker.terminate();
          if (workerRef.current === worker) workerRef.current = null;
        }
      };
      worker.onerror = (e) => {
        if (!isCurrent()) return;
        setError(e.message || 'The optimizer worker failed to start.');
        setProgress(null);
        setRunning(false);
        worker.terminate();
        if (workerRef.current === worker) workerRef.current = null;
      };
      worker.postMessage({
        type: 'run',
        request: req,
        baseUrl: new URL(import.meta.env.BASE_URL || '/', window.location.href).href,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setProgress(null);
      setRunning(false);
    }
  };

  const cancel = () => {
    runSeqRef.current += 1;
    workerRef.current?.terminate();
    workerRef.current = null;
    setRunning(false);
    setProgress(null);
    setNotice('Optimization cancelled.');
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
    setNotice(`Saved “${created.name}” to Saved builds — original untouched. (Snapshot settings stay with this result and Compare links; global SimOptions were not overwritten.)`);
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
    // Compare opens in the snapshot enemy-attack benchmark settings (no global SimOptions mutation),
    // with the auto scenario set (current link scenario first + Dummy, Enemy attack and auto library pick).
    const nav = buildSaveAndCompareNavigation({ optimizedCopy: created, made, result: snapshot.result, data, index });
    navigate(nav.path);
  };

  const snap = snapshot;
  const view: OptimizerCandidateResultV2 | null = snap
    ? (selected && (selected === snap.result.best || snap.result.alternatives.includes(selected)) ? selected : snap.result.best)
    : null;
  const pct = Math.max(0, Math.min(100, Math.round(progress?.pct ?? 0)));
  const progressPhase = progress?.phase ?? 'Starting worker';
  const workerLoading = !progress || progress.phase === 'Starting worker';
  const presetLabel = preset === 'custom'
    ? 'Custom weights'
    : GOAL_PRESETS.find((p) => p.id === preset)?.label ?? 'Custom weights';

  const placeholderSprites = useMemo(() => build.party.map((slot) => {
    if (!slot.creatureId) return null;
    const c = index.creatureById.get(slot.creatureId);
    if (!c) return null;
    return <CreatureSprite key={slot.id} name={c.name} sprite={c.sprite} klass={c.klass} size="sm" />;
  }), [build.party, index]);

  const orbTint = useMemo(() => {
    for (const slot of build.party) {
      if (!slot.creatureId) continue;
      const c = index.creatureById.get(slot.creatureId);
      if (c?.klass) return classColor(c.klass);
    }
    return null;
  }, [build.party, index]);

  return (
    <div className="optimize-page">
      <BuildWorkspaceNav build={build} />
      <div className="sim-page">
        <div className="opt-runbar" role="region" aria-label="Optimizer run bar">
          <div className="opt-runbar-grid">
            <button
              type="button"
              className={`opt-pool-card${livePool.creatures.length === 0 ? ' is-warn' : ''}`}
              onClick={() => openPoolModal('pool')}
              aria-haspopup="dialog"
              aria-label={`Creature pool, locks and rules: ${livePool.poolLabel}, ${fmtInt(livePool.eligibleCount)} eligible${extraRequired > 0 ? ` plus ${extraRequired} required` : ''}, gear policy ${gearPolicyLabel}. Open creature pool, locks and rules`}
              title={`Creature pool, locks & rules · Gear: ${gearPolicyLabel}`}
            >
              <span className="opt-pool-head">
                <span className="opt-pool-kicker">Pool · locks · rules</span>
                <span className="opt-pool-edit"><Pencil size={10} aria-hidden="true" /> Change</span>
              </span>
              <span className="opt-pool-line">
                <span className="opt-pool-name">{livePool.poolLabel}</span>
                <span className="opt-pool-meta">
                  <strong>{fmtInt(livePool.eligibleCount)}</strong> eligible{extraRequired > 0 ? ` + ${extraRequired} req` : ''} · {fmtInt(livePool.totalCount)} statted
                  {hardRdFilter != null ? ` · RD ≤ ${hardRdFilter}` : ''}
                </span>
              </span>
              <span className="opt-pool-subline">
                {(requiredTotal > 0 || bannedTotal > 0 || lockCount > 0) && (
                  <span className="opt-pool-constraints">
                    {requiredTotal > 0 && `${requiredTotal} required`}
                    {requiredTotal > 0 && bannedTotal > 0 ? ' · ' : ''}
                    {bannedTotal > 0 && `${bannedTotal} banned`}
                    {(requiredTotal > 0 || bannedTotal > 0) && lockCount > 0 ? ' · ' : ''}
                    {lockCount > 0 && `${lockCount} lock${lockCount === 1 ? '' : 's'}`}
                  </span>
                )}
                <span className="opt-pool-gear">Gear · {gearPolicyLabel}</span>
              </span>
            </button>

            <label className="opt-runfield opt-runfield-spec">
              <span className="opt-runfield-label">Specialization</span>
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

            <div className="opt-runfield opt-runfield-static">
              <span className="opt-runfield-label">Search effort</span>
              <div className="opt-effort-row">
                <Chip tone="gold" className="opt-effort-pill" icon={<Sparkles size={11} aria-hidden="true" />}>Max effort</Chip>
                <span className="opt-effort-note" title="Maximum · full plan to convergence">Maximum · full plan to convergence</span>
              </div>
            </div>

            {!isStackedViewport && (
              <div className="opt-runbar-action">
                {!running ? (
                  <button type="button" className="btn btn-primary opt-run-btn" onClick={run} disabled={!canRun}>
                    <FlaskConical size={15} aria-hidden="true" /> Run optimizer
                  </button>
                ) : (
                  <button type="button" className="btn btn-danger opt-run-btn" onClick={cancel}>
                    <Square size={12} aria-hidden="true" /> Cancel search
                  </button>
                )}
              </div>
            )}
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
          {runBlockReason && !running && <span className="opt-run-hint" role="note">{runBlockReason}</span>}
        </div>

        <div className={`opt-layout${running || snapshot ? ' has-output' : ''}`}>
          <aside className="opt-config" aria-label="Optimizer settings">
            <div className="opt-config-scroll">
              <section className="opt-section opt-sim-section">
                <div className="opt-sec-head-row">
                  <h2>Simulation</h2>
                  <span className="opt-sec-badge">Local snapshot</span>
                </div>
                <SimSettingsPanel options={sim} onChange={setSimOptions} compact showScenario={false} />
                <p className="sim-panel-note opt-local-note" title="Settings stay local to this Optimize snapshot — changes here do not overwrite global SimOptions.">
                  Local to this Optimize snapshot — does not overwrite global SimOptions.
                </p>
                <button type="button" className="link-btn opt-save-global" onClick={() => { saveSimOptions(sim); setNotice('Saved these Optimize settings as the global SimOptions.'); }}>
                  Save settings globally (explicit)
                </button>
              </section>

              <section className="opt-section opt-scoring-section">
                <div className="opt-sec-head-row">
                  <h2>Scoring</h2>
                  <span className="opt-sec-badge">{presetLabel}</span>
                </div>
                <div className="opt-preset-row" role="group" aria-label="Goal presets">
                  {GOAL_PRESETS.map((p) => (
                    <button
                      type="button"
                      key={p.id}
                      className={`chip${preset === p.id ? ' is-active' : ''}`}
                      aria-pressed={preset === p.id}
                      onClick={() => applyPreset(p.id)}
                    >
                      {p.label}
                    </button>
                  ))}
                  {preset === 'custom' && <span className="opt-custom-tag">Custom</span>}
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
                      <label className="opt-weight" key={g.id} title={g.hint}>
                        <span>{g.label} <em>{goals[g.id] ?? 0}</em></span>
                        <input
                          type="range"
                          min={0}
                          max={10}
                          step={1}
                          value={Number(goals[g.id] ?? 0)}
                          aria-label={`${g.label} weight`}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            setPreset('custom');
                            setGoals((prev) => ({ ...prev, [g.id]: v }));
                          }}
                        />
                      </label>
                    ))}
                  </div>
                  <p className="sim-panel-note">Custom weights combine both benchmarks; coverage is displayed separately and never scored.</p>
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
                  <p className="sim-panel-note">{FUSION_POLICIES.find((p) => p.id === fusionPolicy)?.hint}</p>
                  {!moves.fusions && (
                    <p className="sim-panel-note">Fusion partners move is off — no new partners are searched; policy gating still applies to existing pairs.</p>
                  )}
                </div>
              </section>

              <section className="opt-section opt-moves-section">
                <div className="opt-sec-head-row">
                  <h2>What may change</h2>
                  <div className="opt-mini-actions">
                    <button type="button" className="link-btn" onClick={() => setAllMoves(true)}>All</button>
                    <span className="opt-mini-sep" aria-hidden="true">·</span>
                    <button type="button" className="link-btn" onClick={() => setAllMoves(false)}>None</button>
                  </div>
                </div>
                <p className="sim-panel-note">{enabledMoves} of {OPTIMIZER_MOVES.length} move groups enabled · roster and fusion partners are separate toggles.</p>
                <div className="opt-moves">
                  {OPTIMIZER_MOVES.map((m) => (
                    <label className="opt-move" key={m.id} title={m.hint}>
                      <input
                        type="checkbox"
                        checked={moves[m.id]}
                        onChange={(e) => setMoves((prev) => ({ ...prev, [m.id]: e.target.checked }))}
                      />
                      <span><strong>{m.label}</strong></span>
                    </label>
                  ))}
                </div>
              </section>

              <details className="opt-section opt-advanced obs-acc">
                <summary title="Gear policy, partner pool, stage caps, locks, constraints, acquisition, config presets">
                  <span className="opt-advanced-title">Advanced — gear ({gearPolicyLabel}) &amp; rules</span>
                  <span className="opt-advanced-meta">
                    {lockCount > 0 ? `${lockCount} lock${lockCount === 1 ? '' : 's'}` : 'No locks'}
                    {' · '}
                    {constraintTotal > 0 ? `${requiredTotal} req / ${bannedTotal} ban` : 'No rules'}
                  </span>
                </summary>
                <div className="opt-advanced-body">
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
                  <p className="sim-panel-note">{GEAR_POLICIES.find((p) => p.id === gearPolicy)?.hint}</p>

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
                  <p className="sim-panel-note">{PARTNER_POOL_SCOPES.find((p) => p.id === partnerPoolScope)?.hint}</p>

                  <div className="opt-advanced-block">
                    <div className="opt-advanced-head">
                      <span>Stage preset &amp; gear caps</span>
                    </div>
                    <label className="opt-field">
                      <span>Atlas stage preset</span>
                      <select
                        className="obs-field obs-field-sm"
                        aria-label="Atlas stage preset"
                        value={stageId ?? ''}
                        onChange={(e) => setStageId(isAtlasGuideStageId(e.target.value) ? e.target.value : null)}
                      >
                        <option value="">None — uncapped planning</option>
                        {ATLAS_GUIDE_STAGES.map((id) => (
                          <option key={id} value={id}>{ATLAS_STAGE_META[id].stageLabel}</option>
                        ))}
                      </select>
                    </label>
                    {resolvedGearCaps ? (
                      <p className="sim-panel-note opt-caps-line" title="Stage caps are advisory planning envelopes, not game restrictions.">
                        Active caps: {gearCapsSummary(resolvedGearCaps)}
                        {gearCaps ? ' · explicit gearCaps applied' : ''}
                      </p>
                    ) : (
                      <p className="sim-panel-note">No stage/gear caps — optimizer may use any gear in the selected pool.</p>
                    )}
                    {gearCaps && (
                      <div className="opt-advanced-actions">
                        <button type="button" className="link-btn" onClick={() => setGearCaps(null)}>Clear explicit gear caps</button>
                      </div>
                    )}
                    <p className="sim-panel-note">Stage presets start from Atlas planning envelopes; explicit gearCaps are merged over them.</p>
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
                      Hard RD removes creatures unlocking above it, skips Relics below RD 65 and Anointments/Guild targets below RD 415. Cost cap is a hard constraint on the estimated build cost.
                    </p>
                  </div>

                  <div className="opt-advanced-block">
                    <div className="opt-advanced-head"><span>Config presets</span></div>
                    <div className="opt-preset-save">
                      <input
                        className="obs-field obs-field-sm"
                        type="text"
                        value={presetName}
                        placeholder="Preset name…"
                        aria-label="Config preset name"
                        onChange={(e) => setPresetName(e.target.value)}
                      />
                      <button type="button" className="btn btn-sm" onClick={handleSavePreset}>Save preset</button>
                    </div>
                    {presets.length > 0 && (
                      <div className="opt-preset-load">
                        <select
                          className="obs-field obs-field-sm"
                          aria-label="Saved config presets"
                          value={selectedPreset}
                          onChange={(e) => setSelectedPreset(e.target.value)}
                        >
                          <option value="">Choose preset…</option>
                          {presets.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
                        </select>
                        <button type="button" className="btn btn-sm" disabled={!selectedPreset} onClick={() => handleLoadPreset(selectedPreset)}>Load</button>
                        <button type="button" className="btn btn-sm" disabled={!selectedPreset} onClick={handleDeletePreset}>Delete</button>
                      </div>
                    )}
                    <div className="opt-advanced-actions">
                      <button type="button" className="btn btn-sm" onClick={handleResetConfig}>Reset config</button>
                      <button type="button" className="btn btn-sm" onClick={handleClearSavedResults}>Clear saved results &amp; pins</button>
                    </div>
                    <p className="sim-panel-note">Last config, results and pins auto-restore per build (with a global config fallback).</p>
                  </div>
                </div>
              </details>
            </div>
          </aside>

          <main className="opt-results" aria-live="polite" aria-busy={running} ref={resultsRef}>
            {!snap && !running && (
              <div className="opt-placeholder">
                <EmptyDiorama
                  className="opt-empty"
                  title="Run the optimizer to see ranked alternatives"
                  line={(
                    <>
                      Scores both benchmarks automatically — Training Dummy (damage, kill speed, Speed) and real-enemy
                      attack (survival, control, reliability). Coverage is reported separately and never scored.
                    </>
                  )}
                  sprites={placeholderSprites}
                  icon={<FlaskConical size={20} />}
                  actions={(
                    <span className="opt-empty-hint">
                      Set the pool in the run bar, tune scoring on the left, then press <strong>Run optimizer</strong>.
                      The original build stays untouched until you save a copy.
                    </span>
                  )}
                />
              </div>
            )}

            {running && (
              <section className="opt-progress opt-orb-panel" role="region" aria-label="Optimizer progress">
                <ScryingOrb pct={pct} phase={progressPhase} running={running} tint={orbTint} />
                <div className="opt-orb-body">
                  <div className="opt-orb-head">
                    <span className="obs-kicker">Scrying · {preset === 'custom' ? 'custom weights' : presetLabel}</span>
                    <span className="opt-orb-pct">{pct}%</span>
                  </div>
                  <p className="opt-progress-phase">
                    <strong>{progressPhase}</strong>{progress?.detail ? ` — ${progress.detail}` : ''}
                  </p>
                  <div
                    className="coverage-bar opt-orb-bar"
                    role="progressbar"
                    aria-label="Optimization progress"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={pct}
                    aria-valuetext={`${progressPhase} — ${pct}%`}
                  >
                    <span style={{ width: `${pct}%` }} />
                  </div>
                  <p className="sim-panel-note opt-orb-note">
                    {workerLoading
                      ? 'Worker loading: starting the background thread and loading simulator data (first run only).'
                      : 'Maximum effort · full plan to convergence. Cancel any time.'}
                    {snap ? ' Previous results stay below until the new run finishes.' : ''}
                  </p>
                  <div className="opt-progress-actions">
                    <button type="button" className="btn btn-sm btn-danger" onClick={cancel}>
                      <Square size={12} aria-hidden="true" /> Cancel search
                    </button>
                  </div>
                </div>
              </section>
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

      {isStackedViewport && createPortal(
        <div className="opt-dock" role="region" aria-label="Optimizer status">
          {running && (
            <span className="opt-dock-progress" aria-hidden="true">
              <span style={{ width: `${pct}%` }} />
            </span>
          )}
          <ScryingRing
            pct={running ? pct : snapshot ? 100 : 0}
            phase={running ? progressPhase : snapshot ? 'Done' : 'Idle'}
            running={running}
            size={34}
            aria-hidden
            className="opt-dock-ring"
          />
          <div className="opt-dock-info">
            <strong className="opt-dock-title">
              {running ? `Scrying… ${pct}%` : livePool.poolLabel}
            </strong>
            <span className="opt-dock-sub">
              {running
                ? `${progressPhase}${progress?.detail ? ` — ${progress.detail}` : ''}`
                : runBlockReason ?? `${presetLabel} · ${fmtInt(livePool.eligibleCount)} eligible${requiredTotal + bannedTotal > 0 ? ` · ${requiredTotal} req / ${bannedTotal} ban` : ''}${lockCount > 0 ? ` · ${lockCount} lock` : ''}`}
            </span>
          </div>
          {!running ? (
            <button type="button" className="btn btn-primary opt-run-btn opt-dock-run" onClick={run} disabled={!canRun}>
              <FlaskConical size={14} aria-hidden="true" /> Run optimizer
            </button>
          ) : (
            <button type="button" className="btn btn-danger opt-run-btn opt-dock-run" onClick={cancel}>
              <Square size={12} aria-hidden="true" /> Cancel search
            </button>
          )}
        </div>,
        document.body,
      )}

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

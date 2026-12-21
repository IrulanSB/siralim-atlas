import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, CheckCircle2, Download, FlaskConical, Info, Pencil, RefreshCw, Save, Scale, Square, Star, X,
} from 'lucide-react';
import { useAppData } from '../../lib/data';
import { useBuild, useBuilds } from '../../lib/store';
import { loadSimOptions, saveSimOptions } from '../../lib/sim/settings';
import { ARCHETYPE_DEFS, ARCHETYPE_IDS, archetypeCreatureIds, resolveCandidatePool, type CandidateMode } from '../../lib/sim/candidatePools';
import { describeScenario, resolveSimScenario } from '../../lib/sim/scenarios';
import { ATLAS_GUIDE_STAGES, ATLAS_STAGE_META, isAtlasGuideStageId } from '../../lib/atlasGuides';
import { evaluateBuild, formatDamage } from '../../lib/sim/evaluate';
import {
  DEFAULT_GOALS, FUSION_POLICIES, OPTIMIZER_MOVES,
  type FusionPolicy, type GoalWeights, type OptimizerCandidateResult, type OptimizerMove, type OptimizerProgress,
  type OptimizerResult, type ScenarioObjective, type SimOptions,
} from '../../lib/sim/types';
import {
  DEFAULT_CONTROL_WEIGHT, EMPTY_OPTIMIZER_CONSTRAINTS, GEAR_POLICIES, LOCK_ROWS, PARTNER_POOL_SCOPES,
  normalizeGoals,
  type GearPolicy, type OptimizeConfig, type OptimizerCandidateResultV2, type OptimizerConstraintsExtended,
  type OptimizerGearCaps, type OptimizerGoalWeights, type OptimizerRequestInput, type OptimizerResultV2, type OptimizerSlotLocks,
  type PartnerPoolScope, type ResolvedOptimizerGearCaps,
} from '../../lib/sim/optimizerTypes';
import { defaultOptimizeConfig, resolveOptimizerGearCaps } from '../../lib/sim/optimizer';
import { evaluateMadeBuildComparison, madeBuildOptions, type MadeBenchmarkComparison, type MadeBuildOption } from '../../lib/sim/optimizerCompare';
import {
  clearOptimizeResultState, deleteOptimizePreset, listOptimizePresets, loadOptimizeConfig, loadOptimizeResultState,
  resetOptimizeConfig, saveOptimizeConfig, saveOptimizePreset, saveOptimizeResultState, type OptimizePreset,
  type PersistedOptimizeSnapshot,
} from '../../lib/optimizeStore';
import { buildOptimizedCopy as makeOptimizedCopy, buildSaveAndCompareNavigation } from '../../lib/sim/optimizerOutput';
import type { AtlasGuideStageId, Build } from '../../lib/types';
import { BuildWorkspaceNav } from '../build/BuildWorkspaceNav';
import { isStageOptimizeRouteState } from '../upgrade/upgradeLinks';
import { SimSettingsPanel } from '../sim/SimSettingsPanel';
import { ScenarioSummaryButton } from '../sim/ScenarioPicker';
import { CandidatePoolModal, buildCreaturePoolIds, type OptimizerConstraints } from './CandidatePoolModal';
import { EmptyState } from '../../components/ui';
import { ScryingRing } from '../../components/Motion';
import { buildTeamProfile } from '../../lib/advisor/profile';
import { measuredAdviceFromOptimize } from '../../lib/advisor/measured';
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

interface ResultSnapshot {
  result: OptimizerResultV2;
  request: OptimizerRequestInput;
  requestKey: string;
  fusionPolicy: FusionPolicy;
  presetLabel: string;
  movesSummary: string;
  poolLabel: string;
}

type OptimizerWorkerMessageLocal =
  | { type: 'progress'; progress: OptimizerProgress }
  | { type: 'done'; result: OptimizerResultV2 }
  | { type: 'error'; message: string };

function normName(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function fmtInt(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

function fmtPct(n: number): string {
  if (!Number.isFinite(n)) return '—';
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

function fmtScore(n: number): string {
  if (!Number.isFinite(n)) return '—';
  return Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function fusionPolicyLabel(policy: FusionPolicy | string | null | undefined): string {
  const id = policy ?? 'prefer';
  return FUSION_POLICIES.find((p) => p.id === id)?.label ?? 'Prefer fusions';
}

function pctDelta(a: number, b: number): string {
  if (!Number.isFinite(a) || !Number.isFinite(b) || b === 0) return '';
  const pct = ((a - b) / Math.abs(b)) * 100;
  if (Math.abs(pct) < 0.05) return '';
  if (pct >= 1000) return `\u00d7${(a / b).toLocaleString('en-US', { maximumFractionDigits: 1 })}`;
  return `${pct >= 0 ? '+' : ''}${pct.toFixed(Math.abs(pct) >= 100 ? 0 : 1)}%`;
}

function paretoSet(rows: OptimizerCandidateResultV2[]): Set<OptimizerCandidateResultV2> {
  const out = new Set<OptimizerCandidateResultV2>();
  for (const r of rows) {
    const dominated = rows.some((o) => {
      if (o === r) return false;
      const a = o.benchmarks;
      const b = r.benchmarks;
      let better = false;
      let worse = false;
      const cmp = (x: number, y: number) => {
        if (x > y + 1e-9) better = true;
        else if (x < y - 1e-9) worse = true;
      };
      cmp(a.dummy.metrics.expectedDamage, b.dummy.metrics.expectedDamage);
      cmp(-(a.dummy.metrics.ttkTurns ?? 999), -(b.dummy.metrics.ttkTurns ?? 999));
      cmp(a.enemy.metrics.survivabilityPct, b.enemy.metrics.survivabilityPct);
      cmp(a.enemy.metrics.controlQuality, b.enemy.metrics.controlQuality);
      cmp(a.enemy.metrics.consistencyPct, b.enemy.metrics.consistencyPct);
      cmp(a.dummy.metrics.speedScore, b.dummy.metrics.speedScore);
      return better && !worse;
    });
    if (!dominated) out.add(r);
  }
  return out;
}

function conciseChangeLine(changes: string[]): string {
  const clean = changes
    .map((c) => c.trim())
    .filter((c) => c.length > 0 && !/^Fusions:\s*$/i.test(c));
  if (clean.length === 0 || clean.every((c) => /^No changes\b/i.test(c))) {
    return 'No changes — current build already best';
  }
  const pick = clean.find((c) => /^Specialization:/i.test(c))
    ?? clean.find((c) => /^Party:/i.test(c))
    ?? clean[0];
  const colon = pick.indexOf(':');
  const head = colon >= 0 ? pick.slice(0, colon).trim() : 'Change';
  let body = colon >= 0 ? pick.slice(colon + 1).trim() : pick;
  if (/^No changes\b/i.test(head)) return 'No changes — current build already best';
  if (body.includes(',')) {
    const parts = body.split(',').map((p) => p.trim()).filter(Boolean);
    if (parts.length > 3) body = `${parts.slice(0, 3).join(', ')} +${parts.length - 3} more`;
  }
  if (body.length > 70) body = `${body.slice(0, 68).trimEnd()}…`;
  const otherAreas = clean.length - 1;
  return `${head}: ${body}${otherAreas > 0 ? ` · +${otherAreas} more area${otherAreas === 1 ? '' : 's'}` : ''}`;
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

function gearCapsSummary(caps: ResolvedOptimizerGearCaps): string {
  const parts = [
    `artifacts T${caps.maxArtifactTier}${caps.allowExtraUpgrade ? '+' : ''}`,
    `gems T${caps.maxGemTier}`,
    caps.maxRelicRank > 0 ? `relics ≤R${caps.maxRelicRank}` : 'no relics',
    caps.maxCardTier > 0 ? `cards ≤T${caps.maxCardTier}` : 'no cards',
    caps.allowNether ? 'Nether' : 'no Nether',
    caps.allowGuilds ? 'Guilds' : 'no Guilds',
    caps.allowAnointments ? 'Anointments' : 'no Anointments',
    caps.allowAscension ? 'Ascension' : 'no Ascension',
  ];
  if (caps.maxCreatureRd != null) parts.push(`creature RD ≤${caps.maxCreatureRd}`);
  if (!caps.allowExotics) parts.push('no exotics');
  return parts.join(' · ');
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

function buildSourceKey(candidate: OptimizerCandidateResultV2): string {
  return candidate.signature;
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
  const [isCompactViewport, setIsCompactViewport] = useState<boolean>(() => (
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 1020px)').matches
      : false
  ));
  const [railMoreBelow, setRailMoreBelow] = useState(false);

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
  const workerRef = useRef<Worker | null>(null);
  const runSeqRef = useRef(0);
  const resultsRef = useRef<HTMLElement | null>(null);
  const railScrollRef = useRef<HTMLDivElement | null>(null);
  const skipSaveRef = useRef(true);
  const routeStateKeyRef = useRef<string | null>(null);

  useEffect(() => () => {
    runSeqRef.current += 1;
    workerRef.current?.terminate();
    workerRef.current = null;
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
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 1020px)');
    const apply = () => setIsCompactViewport(mq.matches);
    apply();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', apply);
      return () => mq.removeEventListener('change', apply);
    }
    mq.addListener(apply);
    return () => mq.removeListener(apply);
  }, []);

  useEffect(() => {
    if (isCompactViewport) { setRailMoreBelow(false); return; }
    const el = railScrollRef.current;
    if (!el) return;
    const update = () => {
      const more = el.scrollHeight - el.scrollTop - el.clientHeight > 8;
      setRailMoreBelow((prev) => (prev === more ? prev : more));
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(update);
      ro.observe(el);
      for (const child of Array.from(el.children)) ro.observe(child);
    }
    window.addEventListener('resize', update);
    return () => {
      el.removeEventListener('scroll', update);
      ro?.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [isCompactViewport]);

  useEffect(() => {
    if (!running || !isCompactViewport) return;
    const el = resultsRef.current;
    if (!el) return;
    const t = window.setTimeout(() => {
      try { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch { el.scrollIntoView(); }
    }, 40);
    return () => window.clearTimeout(t);
  }, [running, isCompactViewport]);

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
  /* Config presets / reset                                                 */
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

  const copyJson = (candidate: OptimizerCandidateResultV2) => {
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

  const saveAndCompare = (candidate: OptimizerCandidateResultV2, made: MadeBuildOption) => {
    if (!snapshot) return;
    const copy = buildOptimizedCopy(candidate, snapshot, made);
    const created = importBuild(copy);
    // Compare opens in the snapshot enemy-attack benchmark settings (no global SimOptions mutation),
    // with the auto scenario set (current scenario first + Dummy, Enemy attack and auto library pick).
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

  return (
    <div className="optimize-page">
      <BuildWorkspaceNav build={build} />
      <div className="sim-page">
        <div className="opt-runbar" role="region" aria-label="Optimizer run bar">
          <div className="opt-runbar-grid">
            <div className="opt-runbar-target">
              <ScenarioSummaryButton options={sim} onChange={setSimOptions} variant="card" />
            </div>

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
                <span className="scn-card-edit"><Pencil size={11} aria-hidden="true" /> Change</span>
              </span>
              <span className="opt-pool-line">
                <span className="opt-pool-name">{livePool.poolLabel}</span>
                <span className="opt-pool-meta">
                  <strong>{fmtInt(livePool.eligibleCount)}</strong> eligible{extraRequired > 0 ? ` + ${extraRequired} required` : ''} of {fmtInt(livePool.totalCount)} statted
                  {hardRdFilter != null ? ` · RD ≤ ${hardRdFilter}` : ''}
                  {candidateMode === 'custom' ? ` · ${customPoolIds.length} selected` : ''}
                </span>
                {(requiredTotal > 0 || bannedTotal > 0 || lockCount > 0) && (
                  <span className="opt-pool-constraints">
                    {requiredTotal > 0 && `${requiredTotal} required`}
                    {requiredTotal > 0 && bannedTotal > 0 ? ' · ' : ''}
                    {bannedTotal > 0 && `${bannedTotal} banned`}
                    {(requiredTotal > 0 || bannedTotal > 0) && lockCount > 0 ? ' · ' : ''}
                    {lockCount > 0 && `${lockCount} lock${lockCount === 1 ? '' : 's'}`}
                  </span>
                )}
                <span className="opt-pool-gear">Gear: {gearPolicyLabel}</span>
              </span>
            </button>

            <div className="opt-runbar-controls">
              <label className="opt-runfield opt-runfield-spec">
                <span>Specialization</span>
                <select
                  className="select select-sm"
                  aria-label="Specialization mode"
                  value={specMode}
                  onChange={(e) => setSpecMode(e.target.value as 'lock' | 'choose')}
                >
                  <option value="lock">{currentSpecName ? `Lock ${currentSpecName}` : 'Lock: Any spec (none)'}</option>
                  <option value="choose">Optimizer chooses ({allowedSpecIds === null ? data.specs.length : allowedSpecIds.length}/{data.specs.length})</option>
                </select>
              </label>
              <div className="opt-runfield opt-runfield-static">
                <span>Search effort</span>
                <span className="opt-effort-label" title="Maximum · full plan to convergence">Max effort</span>
                <span className="opt-effort-note">Maximum · full plan to convergence</span>
              </div>
            </div>

            <div className="opt-runbar-action">
              {!running ? (
                <button type="button" className="btn btn-primary opt-run-btn" onClick={run} disabled={!canRun}>
                  <FlaskConical size={14} aria-hidden="true" /> Run optimizer
                </button>
              ) : (
                <button type="button" className="btn btn-danger opt-run-btn" onClick={cancel}>
                  <Square size={12} aria-hidden="true" /> Cancel search
                </button>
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
          {runBlockReason && !running && <span className="opt-run-hint">{runBlockReason}</span>}
        </div>

        <div className={`opt-layout${running || snapshot ? ' has-output' : ''}`}>
          <aside className="opt-config" aria-label="Optimizer settings">
            <div className="opt-config-scroll" ref={railScrollRef}>
              <section className="opt-section opt-sim-section">
                <h2>Simulation</h2>
                <SimSettingsPanel options={sim} onChange={setSimOptions} compact showScenario={false} />
                <p className="sim-panel-note opt-local-note" title="Settings stay local to this Optimize snapshot — changes here do not overwrite global SimOptions.">
                  Settings stay local to this Optimize snapshot — changes here do not overwrite global SimOptions.
                </p>
                <button type="button" className="link-btn" onClick={() => { saveSimOptions(sim); setNotice('Saved these Optimize settings as the global SimOptions.'); }}>
                  Save settings globally (explicit)
                </button>
              </section>

              <section className="opt-section opt-scoring-section">
                <h2>Scoring</h2>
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
                <details
                  className="opt-weight-details"
                  open={weightsOpen}
                  onToggle={(e) => setWeightsOpen((e.currentTarget as HTMLDetailsElement).open)}
                >
                  <summary>Custom weights {preset !== 'custom' ? '(preset untouched)' : ''}</summary>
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
                </details>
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
                  <label className="sim-field">
                    <span>Fusion policy</span>
                    <select
                      className="select select-sm"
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
                <div className="opt-section-head">
                  <h2>What may change</h2>
                  <div className="opt-mini-actions">
                    <button type="button" className="link-btn" onClick={() => setAllMoves(true)}>All</button>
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
                      <span><strong>{m.label}</strong><em>{m.hint}</em></span>
                    </label>
                  ))}
                </div>
              </section>

              <details className="opt-section opt-advanced">
                <summary title="Gear policy, partner pool, stage caps, locks, constraints, acquisition, config presets">Advanced — gear ({gearPolicyLabel}) &amp; rules</summary>
                <div className="opt-advanced-body">
                  <label className="sim-field">
                    <span>Gear replacement policy</span>
                    <select
                      className="select select-sm"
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

                  <label className="sim-field">
                    <span>Partner fusion pool</span>
                    <select
                      className="select select-sm"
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
                    <label className="sim-field">
                      <span>Atlas stage preset</span>
                      <select
                        className="select select-sm"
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
                      <label className="sim-field" style={{ marginTop: 4 }}>
                        <span>Maximum Realm Depth</span>
                        <input
                          className="input sim-num"
                          type="number"
                          min={1}
                          max={MAX_RD}
                          value={hardRd}
                          onChange={(e) => onHardRdChange(Number(e.target.value))}
                        />
                      </label>
                    )}
                    <label className="sim-check" style={{ marginTop: 5 }}>
                      <input type="checkbox" checked={softCost} onChange={(e) => onSoftCostChange(e.target.checked)} />
                      Soft cost score (Brimstone + Piety/5 + card counts×100)
                    </label>
                    <label className="sim-check" style={{ marginTop: 5 }}>
                      <input type="checkbox" checked={maxCostEnabled} onChange={(e) => setMaxCostEnabled(e.target.checked)} />
                      Hard acquisition cost cap
                    </label>
                    {maxCostEnabled && (
                      <label className="sim-field" style={{ marginTop: 4 }}>
                        <span>Maximum acquisition cost</span>
                        <input
                          className="input sim-num"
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
                        className="input input-sm"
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
                          className="select select-sm"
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

            {!isCompactViewport && railMoreBelow && (
              <div className="opt-rail-more">
                <button
                  type="button"
                  className="opt-rail-more-btn"
                  onClick={() => {
                    const el = railScrollRef.current;
                    if (!el) return;
                    el.scrollBy({ top: Math.max(180, Math.round(el.clientHeight * 0.8)), behavior: 'smooth' });
                  }}
                >
                  More settings below ▾
                </button>
              </div>
            )}

            {!isCompactViewport && (
              <div className="opt-rail-run opt-run-row">
                {!running ? (
                  <button type="button" className="btn btn-primary btn-block" onClick={run} disabled={!canRun}>
                    <FlaskConical size={15} aria-hidden="true" /> Run optimizer
                  </button>
                ) : (
                  <button type="button" className="btn btn-danger btn-block" onClick={cancel}>
                    <Square size={13} aria-hidden="true" /> Cancel search
                  </button>
                )}
                <p className="opt-rail-note">
                  {running
                    ? `${progressPhase} · ${pct}%`
                    : runBlockReason ?? `${presetLabel} · ${livePool.poolLabel} · ${fmtInt(livePool.eligibleCount)} eligible · ${gearPolicyLabel}`}
                </p>
              </div>
            )}
          </aside>

          <main className="opt-results" aria-live="polite" aria-busy={running} ref={resultsRef}>
            {!snap && !running && (
              <div className="opt-placeholder">
                <EmptyState icon={<FlaskConical size={20} />} title="Run the optimizer to see ranked alternatives">
                  Pick a target and creature pool in the run bar, choose scoring and moves, then press <strong>Run optimizer</strong>.
                  Full search runs in a background worker; nothing is added to Saved builds until Save copy.
                </EmptyState>
                <p className="sim-panel-note">
                  Scores both benchmarks — Training Dummy (damage, kill speed, Speed) and real-enemy attack (survival, control, reliability). Coverage (exact/approx/unmodeled) is reported separately and never scored.
                </p>
              </div>
            )}

            {running && (
              <div className="opt-progress" role="region" aria-label="Optimizer progress">
                <div className="opt-progress-main">
                  <ScryingRing
                    pct={pct}
                    phase={progressPhase}
                    running={running}
                    size={84}
                    aria-hidden
                    className="opt-progress-ring"
                  />
                  <div className="opt-progress-body">
                    <div className="opt-progress-head">
                      <strong><RefreshCw size={14} className="opt-spin" aria-hidden="true" /> Optimizing…</strong>
                      <span className="sim-pill">{pct}%</span>
                    </div>
                    <div
                      className="coverage-bar"
                      role="progressbar"
                      aria-label="Optimization progress"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={pct}
                      aria-valuetext={`${progressPhase} — ${pct}%`}
                    >
                      <span style={{ width: `${pct}%` }} />
                    </div>
                    <p className="opt-progress-phase">
                      <strong>{progressPhase}</strong>{progress?.detail ? ` — ${progress.detail}` : ''}
                    </p>
                    <p className="sim-panel-note">
                      {workerLoading
                        ? 'Worker loading: starting the background thread and loading simulator data (first run only).'
                        : 'Maximum-effort search: all phases run to convergence. Cancel any time.'}
                      {snap ? ' Previous results stay on screen until the new run finishes.' : ''}
                    </p>
                    <div className="opt-progress-actions">
                      <button type="button" className="btn btn-sm btn-danger" onClick={cancel}>
                        <Square size={12} aria-hidden="true" /> Cancel search
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {error && (
              <div className="opt-error" role="alert">
                <strong>Optimizer error:</strong> {error}
              </div>
            )}

            {snap && view && (
              <ResultPanel
                snapshot={snap}
                view={view}
                stale={stale}
                running={running}
                onSelect={setSelected}
                onRunAgain={run}
                onSave={saveCopy}
                onExport={copyJson}
                onSaveAndCompare={saveAndCompare}
                pins={pins}
                onTogglePin={(sig) => setPins((prev) => {
                  const next = new Set(prev);
                  if (next.has(sig)) next.delete(sig); else next.add(sig);
                  return next;
                })}
                onOpenPool={(tab) => openPoolModal(tab)}
              />
            )}
          </main>
        </div>
      </div>

      {isCompactViewport && (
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
            size={32}
            aria-hidden
            className="opt-dock-ring"
          />
          <div className="opt-dock-info">
            <strong className="opt-dock-title">
              {running ? `Optimizing… ${pct}%` : livePool.poolLabel}
            </strong>
            <span className="opt-dock-sub">
              {running
                ? `${progressPhase}${progress?.detail ? ` — ${progress.detail}` : ''}`
                : runBlockReason ?? `${presetLabel} · ${fmtInt(livePool.eligibleCount)} eligible${requiredTotal + bannedTotal > 0 ? ` · ${requiredTotal} req / ${bannedTotal} ban` : ''}${lockCount > 0 ? ` · ${lockCount} lock` : ''}`}
            </span>
          </div>
        </div>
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

      {notice && <div className="toast" role="status"><CheckCircle2 size={14} aria-hidden="true" /> {notice}</div>}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Result panel                                                               */
/* -------------------------------------------------------------------------- */

function TierPill({ tier }: { tier: string }) {
  const cls = tier === 'exact' ? 'is-good' : tier === 'approx' ? 'is-warn' : 'is-bad';
  return <span className={`sim-pill opt-tier-pill ${cls}`}>{tier}</span>;
}

function BenchValueDelta({ value, baseline, kind }: { value: number; baseline: number; kind: 'pct' | 'pts' | 'turns' }) {
  if (kind === 'turns') {
    if (value === baseline) return null;
    const diff = baseline - value;
    return <span className="opt-delta is-better">{diff > 0 ? `${diff} turns faster` : `${-diff} turns slower`}</span>;
  }
  if (kind === 'pts') {
    const d = Number((value - baseline).toFixed(1));
    if (Math.abs(d) < 0.05) return null;
    return <span className={`opt-delta ${d > 0 ? 'is-better' : 'is-worse'}`}>{d > 0 ? '+' : ''}{d} pts</span>;
  }
  const text = pctDelta(value, baseline);
  if (!text) return null;
  return <span className={`opt-delta ${value >= baseline ? 'is-better' : 'is-worse'}`}>{text}</span>;
}

function MadeBenchmarkTable({ bench }: { bench: MadeBenchmarkComparison }) {
  const rows = bench.compactRows.slice(0, 8);
  return (
    <div className="opt-made-bench">
      <div className="opt-made-bench-head">
        <strong>{bench.id === 'dummy' ? 'Training Dummy benchmark' : 'Enemy attack benchmark'}</strong>
        <span className="sim-muted">{bench.leadText}</span>
      </div>
      <div className="sim-table-wrap">
        <table className="sim-table opt-made-table">
          <thead>
            <tr><th>Metric</th><th className="num">Optimized copy</th><th className="num">Made build</th><th className="num">Delta (made vs optimized)</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <td>{r.label}</td>
                <td className="num">{r.candidateText}</td>
                <td className="num">{r.madeText}</td>
                <td className="num">
                  {r.delta ? <span className={`opt-made-delta is-${r.delta.tone}`}>{r.delta.text}</span> : <span className="sim-muted">—</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ResultPanel({
  snapshot, view, stale, running, onSelect, onRunAgain, onSave, onExport, onSaveAndCompare,
  pins, onTogglePin, onOpenPool,
}: {
  snapshot: ResultSnapshot;
  view: OptimizerCandidateResultV2;
  stale: boolean;
  running: boolean;
  onSelect: (candidate: OptimizerCandidateResultV2 | null) => void;
  onRunAgain: () => void;
  onSave: (candidate: OptimizerCandidateResultV2) => void;
  onExport: (candidate: OptimizerCandidateResultV2) => void;
  onSaveAndCompare: (candidate: OptimizerCandidateResultV2, made: MadeBuildOption) => void;
  pins: Set<string>;
  onTogglePin: (sig: string) => void;
  onOpenPool: (tab: 'pool' | 'constraints' | 'locks') => void;
}) {
  const { data, index } = useAppData();
  const { builds } = useBuilds();
  const { result, request } = snapshot;
  const baseline = result.baseline;
  const snapSim = request.sim;
  const horizon = snapSim.horizon;
  const snapshotPolicy: FusionPolicy = snapshot.fusionPolicy ?? result.fusionPolicy ?? request.fusionPolicy ?? 'prefer';
  const policyLabel = fusionPolicyLabel(snapshotPolicy);

  const scenario = useMemo(() => resolveSimScenario(snapSim, data, index), [snapSim, data, index]);
  const summary = useMemo(() => describeScenario(scenario), [scenario]);

  const rows = useMemo(() => [result.best, ...result.alternatives] as OptimizerCandidateResultV2[], [result]);
  const frontier = useMemo(() => paretoSet(rows), [rows]);
  const ALTS_PREVIEW = 6;
  const [altsExpanded, setAltsExpanded] = useState(false);
  const visibleRows = altsExpanded ? rows : rows.slice(0, ALTS_PREVIEW);

  const madeOptions = useMemo(() => madeBuildOptions(request.build, builds, data), [request.build, builds, data]);
  const [madeKey, setMadeKey] = useState<string>(() => madeOptions[0]?.key ?? '');
  useEffect(() => {
    if (!madeOptions.some((o) => o.key === madeKey)) setMadeKey(madeOptions[0]?.key ?? '');
  }, [madeOptions, madeKey]);
  useEffect(() => {
    // Default made-build choice to Original whenever a new result snapshot arrives.
    setMadeKey(madeOptions[0]?.key ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshot.requestKey]);
  const made = madeOptions.find((o) => o.key === madeKey) ?? madeOptions[0] ?? null;

  const madeComparison = useMemo(() => {
    if (!made || !result.dummyBenchmarkOptions || !result.enemyBenchmarkOptions) return null;
    return evaluateMadeBuildComparison({
      candidateBuild: view.build,
      madeBuild: made.build,
      candidateName: 'Optimized copy',
      madeName: made.label,
      dummyOptions: result.dummyBenchmarkOptions,
      enemyOptions: result.enemyBenchmarkOptions,
      data,
      index,
    });
  }, [made, view.build, result, data, index]);

  const [detailsOpen, setDetailsOpen] = useState(false);
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const advisorProfile = useMemo(
    () => buildTeamProfile(view.build, data, index),
    [view.build, data, index],
  );
  const measuredNext = useMemo(
    () => measuredAdviceFromOptimize(view, result, advisorProfile, { limit: 3 }),
    [view, result, advisorProfile],
  );
  const openCoverageDetails = () => {
    setDetailsOpen(true);
    const el = detailsRef.current;
    if (!el) return;
    el.open = true;
    try { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch { el.scrollIntoView(); }
  };
  const selectedFull = useMemo(() => {
    if (!detailsOpen) return null;
    try {
      return {
        dummy: evaluateBuild(view.build, data, index, result.dummyBenchmarkOptions, 'optimizer'),
        enemy: evaluateBuild(view.build, data, index, result.enemyBenchmarkOptions, 'optimizer'),
      };
    } catch {
      return null;
    }
  }, [detailsOpen, view.build, data, index, result]);

  const objective: ScenarioObjective = scenario.objective;
  const isSnapshotClear = objective === 'clear';
  const d = view.benchmarks.dummy.metrics;
  const e = view.benchmarks.enemy.metrics;
  const bd = baseline.benchmarks.dummy.metrics;
  const be = baseline.benchmarks.enemy.metrics;
  const horizonText = `${horizon} turn${horizon === 1 ? '' : 's'}`;
  const objectiveScore = view.metrics.objectiveScore ?? 0;
  const policyAdjusted = Math.abs(view.score - objectiveScore) > 0.005;
  const coverageTiers = view.coverageTiers;
  const rawChanges = view.changes.filter((c) => c.trim().length > 0 && !/^Fusions:\s*$/i.test(c.trim()));
  const isNoChange = rawChanges.length === 0 || rawChanges.every((c) => /^No changes\b/i.test(c.trim()));
  const displayChanges = rawChanges.length > 0 ? rawChanges : ['No changes — the current build already scored best under these settings.'];
  const staleSummary = `${summary.label} · ${horizonText} · dual benchmark (Training Dummy + enemy attack) · ${result.gearPolicy === 'free' ? 'Optimize freely' : result.gearPolicy === 'upgrade' ? 'Upgrade existing' : 'Keep existing'} · ${snapshot.poolLabel ?? result.notes[0] ?? 'pool'} · ${policyLabel}`;
  const resultNotesText = result.notes.join('\n');
  const requireAllFallback = snapshotPolicy === 'require-all' && /require-all could not be satisfied/i.test(resultNotesText);
  const preserveFallback = snapshotPolicy === 'preserve-existing' && /preserve-existing could not keep/i.test(resultNotesText);
  const bestFilled = view.build.party.filter((s) => !!s.creatureId).length;
  const bestFused = view.metrics.fusedCount ?? view.build.party.filter((s) => !!s.creatureId && !!s.fusionId).length;
  const visibleWarnings = [...new Set([...result.warnings, ...view.warnings])].filter((w) => w && !(result.infeasible && result.infeasibleReason && w === result.infeasibleReason));

  let policyNotice: { tone: 'good' | 'warn'; text: string } | null = null;
  if (snapshotPolicy === 'require-all' && (requireAllFallback || (bestFilled > 0 && bestFused < bestFilled))) {
    policyNotice = { tone: 'warn', text: `Fusion policy Require all slots fused could not be satisfied — ${bestFused}/${bestFilled} filled slots fused; returning the best-effort build.` };
  } else if (preserveFallback) {
    policyNotice = { tone: 'warn', text: 'Fusion policy Preserve existing fusions could not keep every original pair under these constraints — returning the best available attempt.' };
  } else if (request.moves?.fusions !== false && bestFused === 0 && snapshotPolicy !== 'any') {
    policyNotice = { tone: 'warn', text: `No fusion partners in this result — policy ${policyLabel} selected an unfused build scoring higher (or no legal partner was available).` };
  } else if (snapshotPolicy === 'require-all') {
    policyNotice = { tone: 'good', text: `Fusion policy Require all slots fused — satisfied (${bestFused}/${bestFilled} filled slots fused).` };
  } else if (snapshotPolicy === 'preserve-existing') {
    policyNotice = { tone: 'good', text: `Fusion policy Preserve existing fusions — existing pairs preserved (${bestFused}/${bestFilled} filled slots fused).` };
  }

  if (result.infeasible) {
    return (
      <>
        {stale && (
          <div className="opt-stale" role="status">
            <AlertTriangle size={14} aria-hidden="true" />
            <span className="opt-stale-text">Settings changed since this run — results snapshot: <strong>{staleSummary}</strong>.</span>
            <button type="button" className="btn btn-sm" onClick={onRunAgain} disabled={running}>Run again</button>
          </div>
        )}
        <section className="opt-infeasible" role="alert" aria-label="No candidate satisfies requirements">
          <h2><AlertTriangle size={18} aria-hidden="true" /> No candidate satisfies requirements</h2>
          <p>{result.infeasibleReason ?? 'No candidate satisfies the required/banned constraints, slot locks, specialization scope and cost cap together.'}</p>
          <p className="sim-panel-note">
            The optimizer refuses to silently fall back to an illegal build. Relax a required/banned rule, unlock a slot, widen the specialization scope, raise/disable the cost cap or switch the gear policy to Optimize freely, then run again.
          </p>
          <ul className="sim-cov-list">
            {result.notes.filter((n) => /Infeasible|Required|could not|constraint|locked/i.test(n)).slice(0, 8).map((n, i) => <li key={i}>{n}</li>)}
          </ul>
          <div className="opt-actions-row">
            <button type="button" className="btn btn-primary" onClick={() => onOpenPool('constraints')}>Edit required &amp; banned</button>
            <button type="button" className="btn" onClick={() => onOpenPool('locks')}>Edit locks &amp; gear</button>
            {stale && <span className="opt-actions-note">Result is stale — this snapshot used its own settings.</span>}
          </div>
        </section>
        <details className="sim-details opt-details">
          <summary>Details — optimizer notes &amp; scoring formula</summary>
          <ul className="sim-cov-list">{result.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
          <ul className="sim-cov-list">{result.assumptions.map((a, i) => <li key={i}>{a}</li>)}</ul>
        </details>
      </>
    );
  }

  const partySlots = view.build.party.map((slot, i) => ({ slot, i })).filter((x) => !!x.slot.creatureId);
  const anointments = (view.build.anointments || []).map((pid) => index.perkById.get(pid)?.name ?? pid).filter(Boolean);
  const relicItems = (view.build.relics || []).filter((r) => !!r.relicId).map((r) => {
    const relicName = index.relicById.get(r.relicId!)?.name ?? r.relicId!;
    return `${relicName} (rank ${r.rank}${r.bearer != null ? `, slot ${r.bearer + 1}` : ''})`;
  });
  const cardEntries = Object.entries(view.build.cardTargets || {}).filter(([, v]) => v > 0);
  const guildEntries = Object.entries(view.build.guildTargets || {}).filter(([, v]) => v > 0);
  const cardText = cardEntries.length === 0
    ? 'None'
    : `${cardEntries.length} set${cardEntries.length === 1 ? '' : 's'} · ${cardEntries.map(([id, tier]) => `${index.cardById.get(id)?.family ?? id} T${tier}`).join(', ')}`;
  const guildText = guildEntries.length === 0
    ? 'None'
    : guildEntries.map(([id, rank]) => `${data.reference.guilds.find((g) => g.id === id)?.name ?? id} rank ${rank}`).join(', ');
  const detailsCoverage = selectedFull?.dummy.coverage ?? view.coverage;
  const detailsEnemyCoverage = selectedFull?.enemy.enemyCoverage ?? view.enemyCoverage;
  const dummyLog = selectedFull?.dummy.expected.log ?? [];
  const enemyLog = selectedFull?.enemy.expected.log ?? [];
  const assumptions = [...new Set([
    ...result.assumptions,
    ...(selectedFull?.dummy.assumptions ?? []),
  ])].slice(0, 60);
  const isPinned = pins.has(view.signature);

  return (
    <>
      {stale && (
        <div className="opt-stale" role="status">
          <AlertTriangle size={14} aria-hidden="true" />
          <span className="opt-stale-text">
            Settings changed since this run — showing results for <strong>{staleSummary}</strong>.
          </span>
          <button type="button" className="btn btn-sm" onClick={onRunAgain} disabled={running}>Run again</button>
        </div>
      )}

      {policyNotice && (
        <div className={`opt-policy-note is-${policyNotice.tone}`} role="status">
          {policyNotice.tone === 'warn' ? <AlertTriangle size={14} aria-hidden="true" /> : <CheckCircle2 size={14} aria-hidden="true" />}
          <span>{policyNotice.text}</span>
        </div>
      )}

      <div className="opt-result-head">
        <div className="opt-result-target">
          <span className="scn-trigger-eyebrow">Showing results for</span>
          <span className="opt-result-label"><strong>{summary.label}</strong> <span className="opt-result-detail">{summary.detail}</span></span>
        </div>
        <div className="opt-result-pills">
          <span className="sim-pill is-good">Dual benchmark</span>
          <span className={`sim-pill${isSnapshotClear ? ' is-good' : ''}`}>Snapshot: {isSnapshotClear ? 'Clear objective' : 'Dummy objective'}</span>
          <span className="sim-pill">Pool: {snapshot.poolLabel ?? '—'}</span>
          <span className="sim-pill">Fusion: {policyLabel}</span>
          <span className="sim-pill">Gear: {GEAR_POLICIES.find((p) => p.id === result.gearPolicy)?.label ?? result.gearPolicy}</span>
          {request.acquisition.hardMaxRd != null && <span className="sim-pill">Hard RD ≤ {request.acquisition.hardMaxRd}</span>}
          {request.acquisition.maxCost != null && <span className="sim-pill">Cost cap ≤ {request.acquisition.maxCost}</span>}
          <span className="sim-pill">Spec: {result.chosenSpecName ?? 'Any'}</span>
          {result.stageId && <span className="sim-pill">Stage: {ATLAS_STAGE_META[result.stageId]?.label ?? result.stageId}</span>}
          {result.gearCaps && <span className="sim-pill">Gear caps active</span>}
        </div>
        <p className="opt-result-line">
          Scored on both benchmarks: Dummy offense/speed + enemy-attack survival/control/reliability. Scenario kept for Compare; coverage is never scored.
        </p>
      </div>

      <section className="opt-next-steps" aria-label="Optimizer next steps">
        <div className="opt-next-head">
          <div className="opt-next-title">
            <span className="eyebrow">Next steps · {view.label}</span>
            <p className="opt-next-sub">
              Candidate flags + measured snapshot notes (no extra simulation); coverage is never scored.
            </p>
          </div>
          <div className="opt-next-links">
            <Link to={`/build/${request.buildId}`} state={{ openAdvisor: true }} className="btn btn-sm btn-gold">Open Advisor</Link>
            <Link to={`/build/${request.buildId}/numbers`} className="btn btn-sm btn-ghost">Numbers</Link>
            <button type="button" className="btn btn-sm btn-ghost" onClick={openCoverageDetails}>Coverage details</button>
          </div>
        </div>
        <div className="opt-next-chips">
          <span
            className={`opt-flag-chip${view.unmodeledPicks.length > 0 ? ' is-warn' : ' is-quiet'}`}
            title={view.unmodeledPicks.length ? view.unmodeledPicks.join(' · ') : 'No unmodeled picks'}
          >
            Unmodeled {view.unmodeledPicks.length}
          </span>
          <span
            className={`opt-flag-chip${view.inertPicks.length > 0 ? ' is-warn' : ' is-quiet'}`}
            title={view.inertPicks.length ? view.inertPicks.join(' · ') : 'No inert picks'}
          >
            Inert {view.inertPicks.length}
          </span>
          <span
            className={`opt-flag-chip${view.approxPicks.length > 0 ? ' is-info' : ' is-quiet'}`}
            title={view.approxPicks.length ? view.approxPicks.join(' · ') : 'No approx picks'}
          >
            Approx {view.approxPicks.length}
          </span>
          {view.warnings.length > 0 && (
            <span className="opt-flag-chip is-warn" title={view.warnings.slice(0, 5).join(' · ')}>
              Warnings {view.warnings.length}
            </span>
          )}
          {isNoChange && <span className="opt-flag-chip is-good">No changes — current build already wins</span>}
        </div>
        {(view.unmodeledPicks.length > 0 || view.inertPicks.length > 0 || view.approxPicks.length > 0) && (
          <p className="opt-next-picks">
            {view.unmodeledPicks.length > 0 && <span><strong>Unmodeled:</strong> {view.unmodeledPicks.slice(0, 3).join(', ')}{view.unmodeledPicks.length > 3 ? ` +${view.unmodeledPicks.length - 3}` : ''}</span>}
            {view.inertPicks.length > 0 && <span><strong>Inert:</strong> {view.inertPicks.slice(0, 3).join(', ')}{view.inertPicks.length > 3 ? ` +${view.inertPicks.length - 3}` : ''}</span>}
            {view.approxPicks.length > 0 && <span><strong>Approx:</strong> {view.approxPicks.slice(0, 3).join(', ')}{view.approxPicks.length > 3 ? ` +${view.approxPicks.length - 3}` : ''}</span>}
          </p>
        )}
        <p className="opt-next-guidance">
          {isNoChange
            ? 'No legal change improved the weighted score. Keep this build or compare alternatives; rerun first if stale.'
            : 'Review measured notes and flagged picks before saving a copy; the original stays untouched until you save.'}
        </p>
        {measuredNext.length === 0 ? (
          <p className="opt-next-measured-empty">
            <CheckCircle2 size={12} aria-hidden="true" /> No measured red flags from this candidate&apos;s benchmark snapshot.
          </p>
        ) : (
          <ul className="opt-next-measured">
            {measuredNext.map((item) => (
              <li key={item.id} className={`is-${item.priority}`} data-measured-id={item.id}>
                <div className="opt-next-measured-top">
                  <strong>{item.title}</strong>
                  <span className="sim-pill is-gold">Measured</span>
                </div>
                <p>{item.reason}</p>
                {item.evidence.benchmark && (
                  <span className="opt-next-measured-bench" title={item.evidence.benchmark.settings}>
                    {item.evidence.benchmark.name}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="opt-bench-grid">
        <section className="opt-bench-panel" aria-label="Training Dummy benchmark">
          <div className="opt-bench-head">
            <h3>Training Dummy benchmark</h3>
            <span className="sim-pill">Dummy</span>
          </div>
          <div className="sim-stats opt-bench-stats">
            <div className="sim-stat">
              <span className="label">Expected damage · {horizonText}</span>
              <span className="value">{formatDamage(d.expectedDamage)}</span>
              <span className="hint">
                current {formatDamage(bd.expectedDamage)} <BenchValueDelta value={d.expectedDamage} baseline={bd.expectedDamage} kind="pct" />
                {' · '}range {formatDamage(d.worstDamage)}–{formatDamage(d.bestDamage)}
              </span>
            </div>
            <div className="sim-stat">
              <span className="label">Time to kill</span>
              <span className="value">{d.ttkTurns != null ? `${d.ttkTurns} turn${d.ttkTurns === 1 ? '' : 's'}` : `Not in ${horizon}`}</span>
              <span className="hint">
                current {bd.ttkTurns != null ? `${bd.ttkTurns}t` : 'not in horizon'}
                {d.ttkTurns != null && bd.ttkTurns != null && d.ttkTurns !== bd.ttkTurns && <BenchValueDelta value={d.ttkTurns} baseline={bd.ttkTurns} kind="turns" />}
              </span>
            </div>
            <div className="sim-stat">
              <span className="label">Speed score</span>
              <span className="value">{d.speedScore.toFixed(1)}</span>
              <span className="hint">current {bd.speedScore.toFixed(1)} · party Speed + first actor</span>
            </div>
            <div className="sim-stat">
              <span className="label">Consistency</span>
              <span className="value">{fmtPct(d.consistencyPct)}%</span>
              <span className="hint">worst-case floor vs expected; current {fmtPct(bd.consistencyPct)}%</span>
            </div>
          </div>
        </section>

        <section className="opt-bench-panel" aria-label="Enemy attack benchmark">
          <div className="opt-bench-head">
            <h3>Enemy attack benchmark</h3>
            <span className="sim-pill is-good">Real enemies</span>
          </div>
          <div className="sim-stats opt-bench-stats">
            <div className="sim-stat">
              <span className="label">Survivability</span>
              <span className="value">{fmtPct(e.survivabilityPct)}%</span>
              <span className="hint">
                team HP left · {e.deaths} death{e.deaths === 1 ? '' : 's'} · current {fmtPct(be.survivabilityPct)}% <BenchValueDelta value={e.survivabilityPct} baseline={be.survivabilityPct} kind="pts" />
              </span>
            </div>
            <div className="sim-stat">
              <span className="label">Control</span>
              <span className="value">{e.controlQuality.toFixed(2)}</span>
              <span className="hint">{e.debuffsApplied} debuffs · {e.dodges} dodge{e.dodges === 1 ? '' : 's'} · {e.triggersFired} trigger{e.triggersFired === 1 ? '' : 's'}</span>
            </div>
            <div className="sim-stat">
              <span className="label">Reliability</span>
              <span className="value">{fmtPct(e.consistencyPct)}%</span>
              <span className="hint">worst/expected floor · current {fmtPct(be.consistencyPct)}%</span>
            </div>
            <div className="sim-stat">
              <span className="label">{e.clearTurns != null ? 'Enemy clear' : 'Enemy HP left'}</span>
              <span className="value">{e.clearTurns != null ? `${e.clearTurns}t` : `${fmtPct(e.enemyHpRemainingPct)}%`}</span>
              <span className="hint">{formatDamage(e.expectedDamage)} damage · current {be.clearTurns != null ? `${be.clearTurns}t` : `${fmtPct(be.enemyHpRemainingPct)}%`}</span>
            </div>
          </div>
        </section>
      </div>

      <div className="sim-stats opt-summary-stats">
        <div className="sim-stat">
          <span className="label">Weighted score</span>
          <span className="value">{fmtScore(view.score)}</span>
          <span className="hint">objective {fmtScore(objectiveScore)}{policyAdjusted ? ` · policy-adjusted (+${fmtScore(view.score - objectiveScore)})` : ''} · spec: {result.chosenSpecName ?? 'Any'}</span>
        </div>
        <div className="sim-stat">
          <span className="label">Clause coverage (not scored)</span>
          <span className="value opt-cov-value">E {coverageTiers.exact} · A {coverageTiers.approx} · U {coverageTiers.unmodeled}</span>
          <span className="hint">exact {fmtPct(coverageTiers.exactPct)}% · approx {fmtPct(coverageTiers.approxPct)}% · unmodeled {fmtPct(100 - coverageTiers.modeledPct)}% of clauses</span>
        </div>
        <div className="sim-stat">
          <span className="label">Acquisition cost</span>
          <span className="value">{view.metrics.acquisitionCost != null ? fmtInt(view.metrics.acquisitionCost) : '—'}</span>
          <span className="hint">{request.acquisition.softCost ? 'soft cost weighted' : 'soft cost off'} · starting {baseline.acquisitionCost != null ? fmtInt(baseline.acquisitionCost) : '—'}</span>
        </div>
        <div className="sim-stat">
          <span className="label">Fusions</span>
          <span className="value">{bestFused}/{bestFilled || 6}</span>
          <span className="hint">policy: {policyLabel} · partner pool: {PARTNER_POOL_SCOPES.find((p) => p.id === result.partnerPoolScope)?.label ?? result.partnerPoolScope}</span>
        </div>
      </div>

      <div className="opt-meta">
        <span><strong>{fmtInt(result.judged)}</strong> candidates evaluated (both benchmarks)</span>
        <span><strong>{fmtInt(result.evaluatedCreatures)}</strong> creatures scored</span>
        <span><strong>{fmtInt(result.poolSize ?? 0)}</strong> in pool{result.shortlistSize != null ? ` · ${result.shortlistSize} shortlist` : ''}</span>
        <span><strong>{result.enemyBenchmarkDefinition.creatures.length}</strong> real benchmark enemies</span>
        <span><strong>{(result.elapsedMs / 1000).toFixed(1)}s</strong> elapsed</span>
      </div>

      <div className="opt-actions-row">
        <button type="button" className="btn btn-primary" onClick={() => onSave(view)}>
          <Save size={14} aria-hidden="true" /> {isNoChange ? 'Save separate build anyway' : 'Save as new build'}
        </button>
        <button type="button" className="btn" onClick={() => onExport(view)}>
          <Download size={14} aria-hidden="true" /> Export JSON
        </button>
        <button type="button" className="btn btn-gold" onClick={() => made && onSaveAndCompare(view, made)} disabled={!made}>
          <Scale size={14} aria-hidden="true" /> Save &amp; Compare
        </button>
        <button type="button" className={`btn${isPinned ? ' btn-gold' : ''}`} onClick={() => onTogglePin(view.signature)} aria-pressed={isPinned}>
          <Star size={14} fill={isPinned ? 'currentColor' : 'none'} aria-hidden="true" /> {isPinned ? 'Pinned' : 'Pin candidate'}
        </button>
        {stale && (
          <span className="opt-actions-note">Result is stale — saving, exporting and Save &amp; Compare use the snapshot settings above, not the changed settings.</span>
        )}
      </div>

      <section className={`sim-panel opt-why${isNoChange ? ' is-nochange' : ''}`}>
        {isNoChange ? (
          <>
            <h2 className="opt-why-positive"><CheckCircle2 size={16} aria-hidden="true" /> The current build already wins under these goals</h2>
            <p className="sim-panel-note">No legal change in the searched pool improves the weighted dual-benchmark score under the snapshot goals and constraints.</p>
          </>
        ) : (
          <h2>Why this wins — #{view.rank} · score {fmtScore(view.score)} · {view.label}</h2>
        )}
        <ul className="opt-changes">
          {displayChanges.map((c, i) => <li key={i}>{c}</li>)}
        </ul>

        {visibleWarnings.length > 0 && (
          <div className="opt-warnings" role="note">
            <h3><AlertTriangle size={14} aria-hidden="true" /> Warnings, unmodeled &amp; inert picks</h3>
            <ul>
              {visibleWarnings.slice(0, 10).map((w, i) => <li key={i}>{w}</li>)}
            </ul>
            {visibleWarnings.length > 10 && <p className="sim-panel-note">+{visibleWarnings.length - 10} more warnings — see Details.</p>}
          </div>
        )}

        {partySlots.length > 0 && (
          <>
            <h3>Resulting party — {view.label} ({bestFused}/{bestFilled} fused)</h3>
            <div className="sim-table-wrap">
              <table className="sim-table opt-party">
                <thead>
                  <tr>
                    <th>Slot</th><th>Primary + fusion partner</th><th>Artifact</th><th>Trait slot &amp; Nether</th><th>Spell Gems</th>
                  </tr>
                </thead>
                <tbody>
                  {partySlots.map(({ slot: s, i }) => {
                    const p = s.creatureId ? index.creatureById.get(s.creatureId) : null;
                    const f = s.fusionId ? index.creatureById.get(s.fusionId) ?? null : null;
                    const at = s.artifactTraitId ? index.traitById.get(s.artifactTraitId) : null;
                    const netherTraits = s.nether?.enabled
                      ? (s.nether.traitIds || []).filter((tid): tid is string => !!tid).map((tid) => index.traitById.get(tid)?.name ?? tid)
                      : [];
                    const gemList = s.gems.filter((g) => !!g.spellId).map((g) => `${index.spellById.get(g.spellId!)?.name ?? g.spellId} T${g.tier}`);
                    const artTypeName = s.artifact.typeId ? index.artifactTypeById.get(s.artifact.typeId)?.name ?? s.artifact.typeId : null;
                    const artMods = [...(s.artifact.statSlots || []), ...(s.artifact.trickSlots || [])]
                      .filter(Boolean).map((id) => index.artModById.get(id!)?.name ?? id);
                    const artSpell = s.artifact.spellSlotId ? index.spellById.get(s.artifact.spellSlotId)?.name : null;
                    return (
                      <tr key={s.id || i}>
                        <td className="num">{i + 1}</td>
                        <td>
                          <strong>{p?.name ?? '—'}</strong>
                          {f ? <> <span className="opt-fusion">+ {f.name}</span></> : <span className="sim-muted"> (no fusion)</span>}
                        </td>
                        <td>
                          {artTypeName ? `${artTypeName} T${s.artifact.tier}${s.artifact.extraUpgrade ? '+' : ''}` : '—'}
                          {artMods.length > 0 && <div className="sim-muted">{artMods.join(' · ')}</div>}
                          {artSpell && <div className="sim-muted">Spell: {artSpell}</div>}
                        </td>
                        <td>
                          {at?.name ?? '—'}
                          {netherTraits.length > 0 && <div className="sim-muted">Nether: {netherTraits.join(', ')}</div>}
                        </td>
                        <td>{gemList.length > 0 ? gemList.join(', ') : '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="opt-loadout">
              <div className="opt-loadout-item"><strong>Anointments ({anointments.length})</strong><span>{anointments.length > 0 ? anointments.join(' · ') : 'None'}</span></div>
              <div className="opt-loadout-item"><strong>Relics ({relicItems.length})</strong><span>{relicItems.length > 0 ? relicItems.join(' · ') : 'None'}</span></div>
              <div className="opt-loadout-item"><strong>Cards ({cardEntries.length})</strong><span>{cardText}</span></div>
              <div className="opt-loadout-item"><strong>Guilds ({guildEntries.length})</strong><span>{guildText}</span></div>
            </div>
          </>
        )}

        <details ref={detailsRef} className="sim-details opt-details" onToggle={(ev) => setDetailsOpen((ev.currentTarget as HTMLDetailsElement).open)}>
          <summary>Details — score math, coverage, assumptions, sources, optimizer notes, contribution &amp; turn log</summary>
          <div className="opt-details-body">
            <h3>Score math (objective = Σ weight × quality)</h3>
            <div className="sim-table-wrap">
              <table className="sim-table opt-score-table">
                <thead>
                  <tr><th>Component</th><th>Benchmark</th><th className="num">Weight</th><th className="num">Quality</th><th className="num">Contribution</th><th>Detail</th></tr>
                </thead>
                <tbody>
                  {view.scoreBreakdown.map((c) => (
                    <tr key={c.key}>
                      <td><strong>{c.label}</strong></td>
                      <td>{c.benchmark}</td>
                      <td className="num">{fmtScore(c.weight)}</td>
                      <td className="num">{c.quality.toFixed(3)}</td>
                      <td className="num">{fmtScore(c.contribution)}</td>
                      <td className="sim-muted">{c.detail}</td>
                    </tr>
                  ))}
                  <tr>
                    <td colSpan={4}><strong>Objective score</strong></td>
                    <td className="num"><strong>{fmtScore(objectiveScore)}</strong></td>
                    <td className="sim-muted">coverage is not a component</td>
                  </tr>
                  {policyAdjusted && (
                    <tr>
                      <td colSpan={4}>Fusion policy adjustment ({policyLabel})</td>
                      <td className="num">{fmtScore(view.score - objectiveScore)}</td>
                      <td className="sim-muted">near-tie / policy terms added after objective</td>
                    </tr>
                  )}
                  <tr>
                    <td colSpan={4}><strong>Weighted score</strong></td>
                    <td className="num"><strong>{fmtScore(view.score)}</strong></td>
                    <td className="sim-muted">objective + fusion policy</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <h3>Coverage — clause-level exact / approx / unmodeled</h3>
            <p className="sim-panel-note">
              Player clauses: exact <strong>{coverageTiers.exact}</strong>, approx <strong>{coverageTiers.approx}</strong>, unmodeled <strong>{coverageTiers.unmodeled}</strong> ({fmtPct(coverageTiers.exactPct)}% exact, {fmtPct(coverageTiers.modeledPct)}% modeled).
              Coverage is never part of optimizer scoring.
            </p>
            {detailsEnemyCoverage && (
              <p className="sim-panel-note">
                Enemy clauses: exact {detailsEnemyCoverage.clauses?.exact ?? detailsEnemyCoverage.exact ?? 0}, approx {detailsEnemyCoverage.clauses?.approx ?? detailsEnemyCoverage.approx ?? 0}, unmodeled {detailsEnemyCoverage.clauses?.unmodeled ?? detailsEnemyCoverage.unmodeled ?? 0}.
              </p>
            )}
            <div className="sim-table-wrap">
              <table className="sim-table opt-cov-table">
                <thead>
                  <tr><th>Active effect</th><th>Tier</th><th>Clauses E/A/U</th><th>Rules / unmodeled</th></tr>
                </thead>
                <tbody>
                  {detailsCoverage.entries.map((entry, i) => {
                    const tier = entry.tier ?? (entry.modeled ? 'approx' : 'unmodeled');
                    const clauses = entry.clauses ?? [];
                    const ce = clauses.filter((c) => c.tier === 'exact').length;
                    const ca = clauses.filter((c) => c.tier === 'approx').length;
                    const cu = clauses.filter((c) => c.tier === 'unmodeled').length;
                    return (
                      <tr key={`${entry.name}-${i}`}>
                        <td><strong>{entry.name}</strong>{entry.slotLabel ? <div className="sim-muted">{entry.slotLabel}</div> : null}</td>
                        <td><TierPill tier={tier} /></td>
                        <td className="num">{clauses.length > 0 ? `${ce}/${ca}/${cu}` : '—'}</td>
                        <td>
                          {entry.rules.length > 0 && <div>{entry.rules.join('; ')}</div>}
                          {entry.ignored && <div className="sim-muted">Ignored/unmodeled: {entry.ignored}</div>}
                          {clauses.filter((c) => c.tier !== 'exact').length > 0 && (
                            <div className="opt-clause-list">
                              {clauses.filter((c) => c.tier !== 'exact').slice(0, 4).map((c, ci) => (
                                <div key={ci} className="sim-muted"><TierPill tier={c.tier} /> {c.text}{c.unmodeledReason ? ` — ${c.unmodeledReason}` : ''}</div>
                              ))}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {detailsCoverage.ignored.length > 0 && (
              <p className="sim-panel-note">Unmodeled picks/clauses: {detailsCoverage.ignored.join(' · ')}</p>
            )}
            {scenario.unmodeled.length > 0 && <p className="sim-panel-note">Snapshot scenario notes: {scenario.unmodeled.join(' · ')}</p>}

            <h3>Benchmarks, sources &amp; searched fields</h3>
            <ul className="sim-cov-list">
              <li><strong>Dummy benchmark:</strong> {result.benchmarks.dummy.description}</li>
              <li><strong>Enemy attack benchmark:</strong> {result.enemyBenchmarkDefinition.description}</li>
              <li><strong>Real benchmark enemies:</strong> {result.enemyBenchmarkDefinition.creatures.map((c) => `${c.name} (${c.klass}${c.spellName ? ` · ${c.spellName}` : ''})`).join('; ')}</li>
              <li><strong>Snapshot scenario:</strong> {summary.label} — {summary.detail} (kept for display/Compare; dual benchmarks use snapshot level {snapSim.level}, {horizonText}, {snapSim.gearMode === 'max' ? 'max gear' : 'benchmark gear'} and baseline toggles).</li>
              <li><strong>Searched:</strong> {result.searchedFields.length > 0 ? result.searchedFields.join(', ') : 'none'}</li>
              <li><strong>Not searched / preserved:</strong> {result.notSearchedFields.join('; ')}</li>
              <li><strong>Gear policy:</strong> {GEAR_POLICIES.find((p) => p.id === result.gearPolicy)?.label ?? result.gearPolicy} — {GEAR_POLICIES.find((p) => p.id === result.gearPolicy)?.hint}</li>
              {(result.stageId || result.gearCaps) && (
                <li>
                  <strong>Stage / gear caps:</strong>{' '}
                  {result.stageId ? `${ATLAS_STAGE_META[result.stageId]?.stageLabel ?? result.stageId} preset` : 'Explicit gear caps'}
                  {result.gearCaps ? ` — ${gearCapsSummary(result.gearCaps)}` : ''} (planning envelope, not a game restriction).
                </li>
              )}
            </ul>

            <h3>Assumptions &amp; formulas</h3>
            <ul className="sim-cov-list">{assumptions.map((line, i) => <li key={i}>{line}</li>)}</ul>

            <h3>Optimizer notes</h3>
            <ul className="sim-cov-list opt-result-notes">{result.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>

            <h3>Per-effect contribution — {view.label}</h3>
            {(view.breakdown && view.breakdown.length > 0 ? view.breakdown : selectedFull?.dummy.expected.breakdown ?? []).length > 0 ? (
              <div className="numbers-breakdown">
                {(view.breakdown && view.breakdown.length > 0 ? view.breakdown : selectedFull?.dummy.expected.breakdown ?? []).slice(0, 12).map((b, i) => (
                  <div className="sim-bar-row" key={`${b.source}-${i}`}>
                    <span className="sim-bar-label" title={b.source}>{b.source}</span>
                    <span className="sim-bar-track"><span className="sim-bar-fill" style={{ width: `${Math.max(1, Math.min(100, b.pct))}%` }} /></span>
                    <span className="sim-bar-val">{formatDamage(b.amount)} · {fmtPct(b.pct)}%</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="sim-panel-note">No modeled damage contribution for this candidate.</p>
            )}

            <h3>Simulated turn log</h3>
            {detailsOpen ? (
              <>
                <p className="sim-panel-note">Dummy benchmark ({dummyLog.length} lines) · Enemy attack benchmark ({enemyLog.length} lines). Logs load when Details is opened.</p>
                <details className="sim-details" open>
                  <summary>Enemy attack turn log ({enemyLog.length} lines)</summary>
                  <pre className="sim-log">{enemyLog.join('\n') || 'No log lines.'}</pre>
                </details>
                <details className="sim-details">
                  <summary>Dummy turn log ({dummyLog.length} lines)</summary>
                  <pre className="sim-log">{dummyLog.join('\n') || 'No log lines.'}</pre>
                </details>
              </>
            ) : (
              <p className="sim-panel-note">Open Details to load turn logs.</p>
            )}
          </div>
        </details>
      </section>

      <section className="sim-panel opt-made-panel" aria-label="Optimized vs made build comparison">
        <div className="opt-made-head">
          <div>
            <h2>Optimized vs made build</h2>
            <p className="sim-panel-note">
              Raw Compare metrics under the same snapshot dummy + enemy benchmarks — optimizer weights are NOT applied to made builds. Deltas are made build relative to the optimized copy.
            </p>
          </div>
          <label className="opt-made-select">
            <span>Made build</span>
            <select
              className="select select-sm"
              aria-label="Made build to compare"
              value={made?.key ?? ''}
              onChange={(e) => setMadeKey(e.target.value)}
            >
              <optgroup label="Original (source build)">
                {madeOptions.filter((o) => o.group === 'original').map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
              </optgroup>
              <optgroup label="Saved builds">
                {madeOptions.filter((o) => o.group === 'saved').map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
              </optgroup>
              <optgroup label="Approved Shared builds">
                {madeOptions.filter((o) => o.group === 'shared').map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
              </optgroup>
            </select>
          </label>
        </div>
        {made && (
          <p className="sim-panel-note opt-made-target">
            Comparing optimized <strong>{view.label}</strong> against <strong>{made.label}</strong> — {made.subtitle}. {made.sharedRecordId ? 'Approved shared build.' : ''}
          </p>
        )}
        {madeComparison ? (
          <>
            <div className={`opt-made-verdict is-${madeComparison.verdict.winner}`} role="status">
              {madeComparison.verdict.winner === 'candidate' ? <CheckCircle2 size={14} aria-hidden="true" />
                : madeComparison.verdict.winner === 'made' ? <AlertTriangle size={14} aria-hidden="true" /> : <Info size={14} aria-hidden="true" />}
              <span><strong>Verdict:</strong> {madeComparison.verdict.text}</span>
              <span className="sim-muted">Leads {madeComparison.verdict.candidateLeads}–{madeComparison.verdict.madeLeads} · {madeComparison.verdict.ties} tied</span>
            </div>
            <div className="opt-made-grid">
              <MadeBenchmarkTable bench={madeComparison.dummy} />
              <MadeBenchmarkTable bench={madeComparison.enemy} />
            </div>
            <div className="opt-made-actions">
              <button type="button" className="btn btn-sm btn-gold" onClick={() => made && onSaveAndCompare(view, made)} disabled={!made}>
                <Scale size={13} aria-hidden="true" /> Save optimized copy &amp; open full Compare
              </button>
              <span className="sim-muted">Saves a separate optimized build, then opens full Compare with exactly the optimized copy + chosen made build under snapshot enemy-benchmark settings.</span>
            </div>
          </>
        ) : (
          <p className="sim-panel-note">Choose a made build to compare raw metrics.</p>
        )}
      </section>

      <section className="sim-panel opt-alts-panel">
        <h2>Ranked alternatives &amp; Pareto trade-offs</h2>
        <p className="sim-panel-note">
          Top results by weighted dual-benchmark score (deduped by visible diff + metrics). <span className="sim-pill is-good">Pareto</span> marks candidates not dominated on dummy damage/TTK/speed and enemy survival/control/reliability.
        </p>
        <div className="sim-table-wrap">
          <table className="sim-table opt-alts">
            <thead>
              <tr>
                <th>#</th>
                <th>Candidate</th>
                <th className="num">Score</th>
                <th className="num">Dummy dmg</th>
                <th className="num">TTK</th>
                <th className="num">Enemy HP</th>
                <th className="num">Control</th>
                <th className="num">Coverage E/A/U</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              <tr className="is-baseline">
                <td className="num col-rank">—</td>
                <td className="col-cand">
                  <div className="opt-cand-body">
                    <span className="sim-pill">Baseline</span>{' '}
                    <strong>{baseline.label}</strong>
                    <div className="sim-muted opt-alt-change">Current build · dummy {formatDamage(bd.expectedDamage)} · enemy {fmtPct(be.survivabilityPct)}% HP</div>
                  </div>
                </td>
                <td className="num col-score" data-label="Score">—</td>
                <td className="num col-dmg" data-label="Dummy dmg">{formatDamage(bd.expectedDamage)}</td>
                <td className="num col-turns" data-label="TTK">{bd.ttkTurns != null ? `${bd.ttkTurns}t` : '—'}</td>
                <td className="num col-ehp" data-label="Enemy HP">{fmtPct(be.survivabilityPct)}%</td>
                <td className="num col-ctrl" data-label="Control">{be.controlQuality.toFixed(2)}</td>
                <td className="num col-cov" data-label="Coverage E/A/U">{fmtPct(baseline.coveragePct)}%</td>
                <td className="col-act"><span className="sim-muted opt-baseline-tag">Baseline</span></td>
              </tr>
              {visibleRows.map((r, idx) => {
                const rD = r.benchmarks.dummy.metrics;
                const rE = r.benchmarks.enemy.metrics;
                const rFullChanges = r.changes.filter((c) => c.trim().length > 0 && !/^Fusions:\s*$/i.test(c.trim()));
                const rConcise = conciseChangeLine(r.changes);
                const pinned = pins.has(r.signature);
                return (
                  <tr key={`${r.rank}-${idx}-${r.signature}`} className={`${r === view ? 'is-selected' : ''}${pinned ? ' is-pinned' : ''}`}>
                    <td className="num col-rank">{idx + 1}</td>
                    <td className="col-cand">
                      <div className="opt-cand-body">
                        <span className="opt-mobile-rank" aria-hidden="true">#{idx + 1}</span>
                        {frontier.has(r) && <span className="sim-pill is-good">Pareto</span>}{' '}
                        {pinned && <span className="sim-pill is-warn">Pinned</span>}{' '}
                        <strong>{r.label}</strong>
                        <div className="sim-muted opt-alt-change" title={rFullChanges.join(' · ')}>{rConcise}</div>
                      </div>
                    </td>
                    <td className="num col-score" data-label="Score">{fmtScore(r.score)}</td>
                    <td className="num col-dmg" data-label="Dummy dmg">{formatDamage(rD.expectedDamage)}</td>
                    <td className="num col-turns" data-label="TTK">{rD.ttkTurns != null ? `${rD.ttkTurns}t` : '—'}</td>
                    <td className="num col-ehp" data-label="Enemy HP">{fmtPct(rE.survivabilityPct)}%</td>
                    <td className="num col-ctrl" data-label="Control">{rE.controlQuality.toFixed(2)}</td>
                    <td className="num col-cov" data-label="Coverage E/A/U" title={`exact ${r.coverageTiers.exact} / approx ${r.coverageTiers.approx} / unmodeled ${r.coverageTiers.unmodeled}`}>
                      {r.coverageTiers.exact}/{r.coverageTiers.approx}/{r.coverageTiers.unmodeled}
                    </td>
                    <td className="col-act">
                      <div className="opt-row-actions">
                        <button
                          type="button"
                          className={`btn btn-sm opt-pin-btn${pinned ? ' is-pinned' : ''}`}
                          aria-label={pinned ? `Unpin candidate ${idx + 1}` : `Pin candidate ${idx + 1}`}
                          aria-pressed={pinned}
                          title={pinned ? 'Unpin candidate' : 'Pin / star candidate'}
                          onClick={() => onTogglePin(r.signature)}
                        >
                          <Star size={12} fill={pinned ? 'currentColor' : 'none'} aria-hidden="true" />
                        </button>
                        <button type="button" className={`btn btn-sm${r === view ? ' btn-primary' : ''}`} onClick={() => onSelect(r)}>
                          {r === view ? 'Viewing' : 'Inspect'}
                        </button>
                        <button type="button" className="btn btn-sm opt-row-icon" aria-label={`Save candidate ${idx + 1}`} title="Save copy" onClick={() => onSave(r)}>
                          <Save size={12} aria-hidden="true" />
                        </button>
                        <button type="button" className="btn btn-sm opt-row-icon" aria-label={`Export candidate ${idx + 1} JSON`} title="Export JSON" onClick={() => onExport(r)}>
                          <Download size={12} aria-hidden="true" />
                        </button>
                        <button type="button" className="btn btn-sm opt-row-icon" aria-label={`Save and compare candidate ${idx + 1}`} title="Save & Compare" onClick={() => made && onSaveAndCompare(r, made)} disabled={!made}>
                          <Scale size={12} aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {rows.length > ALTS_PREVIEW && (
          <div className="opt-alts-more">
            <button
              type="button"
              className="btn btn-sm"
              aria-expanded={altsExpanded}
              onClick={() => setAltsExpanded((v) => !v)}
            >
              {altsExpanded ? `Show top ${ALTS_PREVIEW} candidates` : `Show all ${rows.length} ranked candidates`}
            </button>
          </div>
        )}
        {result.alternatives.length === 0 && (
          <p className="sim-panel-note">No other distinct candidate was found by the full search — enable more move groups or widen the pool for more alternatives.</p>
        )}
      </section>

      <div className="opt-notes">
        <Info size={14} aria-hidden="true" />
        <p>
          Suggestions are never applied automatically. Save copy creates a separate build; original stays unchanged. Snapshot settings travel in Compare links and are not written to global SimOptions unless “Save settings globally” is used.
        </p>
      </div>
    </>
  );
}

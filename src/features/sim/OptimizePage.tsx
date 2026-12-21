import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, CheckCircle2, Download, FlaskConical, Info, Pencil, RefreshCw, Save, Square,
} from 'lucide-react';
import { useAppData } from '../../lib/data';
import { useBuild, useBuilds } from '../../lib/store';
import { loadSimOptions, saveSimOptions } from '../../lib/sim/settings';
import { resolveCandidatePool, type CandidateMode } from '../../lib/sim/candidatePools';
import { describeScenario, resolveSimScenario } from '../../lib/sim/scenarios';
import { evaluateBuild, formatDamage } from '../../lib/sim/evaluate';
import {
  DEFAULT_GOALS, FUSION_POLICIES, OPTIMIZER_MOVES,
  type FusionPolicy, type GoalWeights, type OptimizerCandidateResult, type OptimizerMove, type OptimizerProgress,
  type OptimizerRequest, type OptimizerResult, type OptimizerWorkerMessage, type ScenarioObjective, type SimOptions,
} from '../../lib/sim/types';
import type { Build } from '../../lib/types';
import { BuildWorkspaceNav } from '../build/BuildWorkspaceNav';
import { SimSettingsPanel } from '../sim/SimSettingsPanel';
import { ScenarioSummaryButton } from '../sim/ScenarioPicker';
import { CandidatePoolModal, buildCreaturePoolIds, type OptimizerConstraints } from './CandidatePoolModal';
import { EmptyState } from '../../components/ui';
import '../sim/sim.css';
import './optimize.css';

const MAX_RD = 600;

const GOAL_DEFS: { id: keyof GoalWeights; label: string; hint: string }[] = [
  { id: 'damage', label: 'Damage per turn / total', hint: 'Damage dealt over the horizon; for clear scenarios this is progress through enemy HP (capped at the encounter total).' },
  { id: 'ttk', label: 'Time to kill / clear turns', hint: 'Faster kills or clears score higher; kills beyond the horizon score zero.' },
  { id: 'survivability', label: 'Survivability', hint: 'Team HP remaining at the end of the horizon.' },
  { id: 'consistency', label: 'Consistency', hint: 'Worst-case floor relative to expected value (random procs off).' },
  { id: 'speed', label: 'Speed & turn order', hint: 'Average party Speed and acting first.' },
  { id: 'acquisition', label: 'Acquisition cost / early availability', hint: 'Enable soft cost scoring and pair it with the hard max-RD filter below. Has no effect while soft cost scoring is off.' },
];

const GOAL_PRESETS: { id: string; label: string; weights: GoalWeights; softCost: boolean; hardRd: boolean }[] = [
  { id: 'balanced', label: 'Balanced', weights: { ...DEFAULT_GOALS }, softCost: false, hardRd: false },
  { id: 'damage', label: 'Max damage', weights: { damage: 10, ttk: 4, survivability: 1, consistency: 1, speed: 1, acquisition: 0 }, softCost: false, hardRd: false },
  { id: 'safe', label: 'Safe', weights: { damage: 4, ttk: 2, survivability: 9, consistency: 5, speed: 1, acquisition: 0 }, softCost: false, hardRd: false },
  { id: 'budget', label: 'Budget', weights: { damage: 5, ttk: 3, survivability: 4, consistency: 2, speed: 1, acquisition: 7 }, softCost: true, hardRd: true },
];

const ALL_MOVES_ON: Record<OptimizerMove, boolean> = {
  roster: true, fusions: true, order: true, traits: true, gems: true, artifacts: true, relics: true, perks: true, cards: true,
};
const ALL_MOVES_OFF: Record<OptimizerMove, boolean> = {
  roster: false, fusions: false, order: false, traits: false, gems: false, artifacts: false, relics: false, perks: false, cards: false,
};

interface ResultSnapshot {
  result: OptimizerResult;
  request: OptimizerRequest;
  requestKey: string;
  fusionPolicy: FusionPolicy;
  presetLabel: string;
  movesSummary: string;
  poolLabel: string;
}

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

function uniqueName(base: string, existing: string[]): string {
  const wanted = base.trim() || 'Optimized build';
  if (!existing.includes(wanted)) return wanted;
  let n = 2;
  while (existing.includes(`${wanted} (${n})`)) n += 1;
  return `${wanted} (${n})`;
}

function pctDelta(a: number, b: number): string {
  if (!Number.isFinite(a) || !Number.isFinite(b) || b === 0) return '';
  const pct = ((a - b) / Math.abs(b)) * 100;
  if (Math.abs(pct) < 0.05) return '';
  if (pct >= 1000) return `\u00d7${(a / b).toLocaleString('en-US', { maximumFractionDigits: 1 })}`;
  return `${pct >= 0 ? '+' : ''}${pct.toFixed(Math.abs(pct) >= 100 ? 0 : 1)}%`;
}

function paretoSet(rows: OptimizerCandidateResult[]): Set<OptimizerCandidateResult> {
  const out = new Set<OptimizerCandidateResult>();
  for (const r of rows) {
    const dominated = rows.some((o) => {
      if (o === r) return false;
      const a = o.metrics;
      const b = r.metrics;
      let better = false;
      let worse = false;
      const cmp = (x: number, y: number) => {
        if (x > y + 1e-9) better = true;
        else if (x < y - 1e-9) worse = true;
      };
      cmp(a.expectedDamage, b.expectedDamage);
      cmp(-(a.ttkTurns ?? 999), -(b.ttkTurns ?? 999));
      cmp(a.survivabilityPct, b.survivabilityPct);
      cmp(a.consistencyPct, b.consistencyPct);
      cmp(a.speedScore, b.speedScore);
      return better && !worse;
    });
    if (!dominated) out.add(r);
  }
  return out;
}

/** One concise line for an alternative row (full details stay in the Why panel for the selected candidate). */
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

function requestSignature(req: OptimizerRequest): string {
  return JSON.stringify({
    build: req.build,
    sim: req.sim,
    goals: req.goals,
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
    timeBudgetMs: req.timeBudgetMs,
  });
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

  const [sim, setSim] = useState<SimOptions>(() => loadSimOptions());
  const [goals, setGoals] = useState<GoalWeights>(() => ({ ...DEFAULT_GOALS }));
  const [preset, setPreset] = useState('balanced');
  const [moves, setMoves] = useState<Record<OptimizerMove, boolean>>({ ...ALL_MOVES_ON });
  const [fusionPolicy, setFusionPolicy] = useState<FusionPolicy>('prefer');
  const [candidateMode, setCandidateMode] = useState<CandidateMode>('all');
  const [customPoolIds, setCustomPoolIds] = useState<string[]>([]);
  const [specMode, setSpecMode] = useState<'lock' | 'choose'>('lock');
  const [softCost, setSoftCost] = useState(false);
  const [hardRdEnabled, setHardRdEnabled] = useState(false);
  const [hardRd, setHardRd] = useState(240);
  const [timeBudgetMs, setTimeBudgetMs] = useState(15000);
  const [constraints, setConstraints] = useState<OptimizerConstraints>({
    requiredCreatures: [], bannedCreatures: [], requiredTraits: [], bannedTraits: [],
  });
  const [poolOpen, setPoolOpen] = useState(false);
  const [isCompactViewport, setIsCompactViewport] = useState<boolean>(() => (
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 1020px)').matches
      : false
  ));
  const [railMoreBelow, setRailMoreBelow] = useState(false);

  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<OptimizerProgress | null>(null);
  const [snapshot, setSnapshot] = useState<ResultSnapshot | null>(null);
  const [selected, setSelected] = useState<OptimizerCandidateResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const runSeqRef = useRef(0);
  const resultsRef = useRef<HTMLElement | null>(null);
  const railScrollRef = useRef<HTMLDivElement | null>(null);

  const { requiredCreatures, bannedCreatures, requiredTraits, bannedTraits } = constraints;

  useEffect(() => () => {
    runSeqRef.current += 1;
    workerRef.current?.terminate();
    workerRef.current = null;
  }, []);
  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 3600);
    return () => window.clearTimeout(t);
  }, [notice]);

  // Track the compact (<=1020px) layout so small screens get a single fixed Run/Cancel dock
  // and results-first ordering, while desktop keeps the run bar action + pinned rail footer.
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

  // Desktop config rail: detect whether more settings are hidden below the scroll viewport.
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

  // On compact layouts the results/progress block moves above the settings rail; bring it into
  // view when a run starts so progress is immediately visible instead of stranded below settings.
  useEffect(() => {
    if (!running || !isCompactViewport) return;
    const el = resultsRef.current;
    if (!el) return;
    const t = window.setTimeout(() => {
      try {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } catch {
        el.scrollIntoView();
      }
    }, 40);
    return () => window.clearTimeout(t);
  }, [running, isCompactViewport]);

  const setSimOptions = (next: SimOptions) => { setSim(next); saveSimOptions(next); };

  const hardRdFilter = hardRdEnabled ? Math.max(1, Math.min(MAX_RD, Math.round(Number(hardRd) || 1))) : null;

  const bannedCreatureIds = useMemo(() => {
    const ids = new Set<string>();
    for (const n of bannedCreatures) {
      const c = index.creatureByName.get(normName(n));
      if (c) ids.add(c.id);
    }
    return ids;
  }, [bannedCreatures, index]);

  const requiredCreatureIds = useMemo(() => {
    const ids: string[] = [];
    for (const n of requiredCreatures) {
      const c = index.creatureByName.get(normName(n));
      if (c && !ids.includes(c.id)) ids.push(c.id);
    }
    return ids;
  }, [requiredCreatures, index]);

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
  const canRun = livePool.creatures.length > 0 && (hasBuildCreatures || candidateMode !== 'build');
  const runBlockReason = !canRun
    ? (livePool.creatures.length === 0
      ? 'No eligible creatures in this pool after filters. Adjust the pool, hard RD, bans or required lists.'
      : 'Add a creature in Edit or choose another creature pool.')
    : null;

  const currentSpecName = build.specializationId
    ? index.specById.get(build.specializationId)?.name ?? 'current spec'
    : null;

  const enabledMoves = OPTIMIZER_MOVES.filter((m) => moves[m.id]).length;
  const constraintTotal = requiredCreatures.length + bannedCreatures.length + requiredTraits.length + bannedTraits.length;
  const requiredTotal = requiredCreatures.length + requiredTraits.length;
  const bannedTotal = bannedCreatures.length + bannedTraits.length;

  const makeRequest = (): OptimizerRequest => ({
    buildId: build.id,
    build: JSON.parse(JSON.stringify(build)) as Build,
    sim: JSON.parse(JSON.stringify(sim)) as SimOptions,
    goals: { ...goals },
    acquisition: { hardMaxRd: hardRdFilter, softCost },
    moves: { ...moves },
    specMode,
    fusionPolicy,
    candidateMode,
    customPoolIds: candidateMode === 'custom' ? [...customPoolIds] : [],
    requiredCreatureNames: [...requiredCreatures],
    bannedCreatureNames: [...bannedCreatures],
    requiredTraitNames: [...requiredTraits],
    bannedTraitNames: [...bannedTraits],
    timeBudgetMs,
  });

  const currentRequestKey = requestSignature(makeRequest());
  const stale = snapshot != null && snapshot.requestKey !== currentRequestKey;

  const applyPreset = (pid: string) => {
    const p = GOAL_PRESETS.find((x) => x.id === pid);
    if (!p) return;
    setPreset(pid);
    setGoals({ ...p.weights });
    setSoftCost(p.softCost);
    setHardRdEnabled(p.hardRd);
    if (p.hardRd) setHardRd(240);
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
    setProgress({
      phase: 'Starting worker',
      pct: 1,
      detail: 'Starting the background Web Worker and loading simulator data (first run only).',
    });
    setRunning(true);

    runSeqRef.current += 1;
    const seq = runSeqRef.current;
    workerRef.current?.terminate();
    workerRef.current = null;

    try {
      const worker = new Worker(new URL('../../lib/sim/optimizer.worker.ts', import.meta.url), { type: 'module' });
      workerRef.current = worker;
      const isCurrent = () => seq === runSeqRef.current && workerRef.current === worker;

      worker.onmessage = (ev: MessageEvent<OptimizerWorkerMessage>) => {
        if (!isCurrent()) return;
        const msg = ev.data;
        if (!msg) return;
        if (msg.type === 'progress') {
          setProgress(msg.progress);
        } else if (msg.type === 'done') {
          setSnapshot({
            result: msg.result,
            request: req,
            requestKey: reqKey,
            fusionPolicy: req.fusionPolicy ?? 'prefer',
            presetLabel,
            movesSummary,
            poolLabel,
          });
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
  /* Save / export                                                          */
  /* ---------------------------------------------------------------------- */
  const saveCopy = (candidate: OptimizerCandidateResult) => {
    if (!snapshot) return;
    const snapReq = snapshot.request;
    const sourceName = snapReq.build.name || build.name || 'Untitled build';
    const name = uniqueName(`${sourceName} · Optimized`, builds.map((b) => b.name));
    // Clone the snapshot settings so the snapshot object is never mutated and Numbers/Compare
    // mount with the exact simulator settings this result (and its notes) was computed under.
    const snapshotSim = JSON.parse(JSON.stringify(snapReq.sim)) as SimOptions;
    const snapScenario = resolveSimScenario(snapshotSim, data, index);
    const snapSummary = describeScenario(snapScenario);
    const b = snapshot.result.baseline;
    const candObjective: ScenarioObjective = candidate.metrics.objective ?? b.objective ?? snapScenario.objective;
    const candIsClear = candObjective === 'clear';
    const candFilled = candidate.build.party.filter((s) => !!s.creatureId).length;
    const candFused = candidate.build.party.filter((s) => !!s.creatureId && !!s.fusionId).length;
    const policyText = fusionPolicyLabel(snapshot.fusionPolicy);
    const turns = candidate.metrics.clearTurns ?? candidate.metrics.ttkTurns;
    const baseTurns = b.clearTurns ?? b.ttkTurns;
    const horizon = snapshotSim.horizon;
    const horizonText = `${horizon} turn${horizon === 1 ? '' : 's'}`;
    const turnsText = turns != null ? `${turns} turn${turns === 1 ? '' : 's'}` : `not within ${horizonText}`;
    const baseTurnsText = baseTurns != null ? `${baseTurns} turn${baseTurns === 1 ? '' : 's'}` : `not within ${horizonText}`;
    const resultLine = candIsClear
      ? `Result: score ${fmtScore(candidate.score)} (weighted vs current) · ${formatDamage(candidate.metrics.expectedDamage)} damage to clear (enemy target HP ${formatDamage(candidate.metrics.targetHp ?? b.targetHp ?? 0)}) · turns to clear ${turnsText} (current: ${baseTurnsText}, ${formatDamage(b.expectedDamage)} damage) · fusions ${candFused}/${candFilled} · coverage ${fmtPct(candidate.metrics.coveragePct)}%`
      : `Result: score ${fmtScore(candidate.score)} (weighted vs current) · ${formatDamage(candidate.metrics.expectedDamage)} expected damage over ${horizonText} (current: ${formatDamage(b.expectedDamage)}) · time to kill ${turnsText} (current: ${baseTurnsText}) · fusions ${candFused}/${candFilled} · coverage ${fmtPct(candidate.metrics.coveragePct)}%`;
    const notesBlock = [
      `Optimized build from “${sourceName}” — original build untouched.`,
      `Numbers settings: snapshot simulator settings (${horizonText} · ${snapSummary.label}${snapReq.acquisition.hardMaxRd != null ? ` · hard RD ≤ ${snapReq.acquisition.hardMaxRd}` : ''}) were applied so Numbers opens with the same settings this result was computed under.`,
      `Goals: ${snapshot.presetLabel} · weights damage ${snapReq.goals.damage}, TTK/clear ${snapReq.goals.ttk}, survivability ${snapReq.goals.survivability}, consistency ${snapReq.goals.consistency}, speed ${snapReq.goals.speed}, acquisition ${snapReq.goals.acquisition} · moves: ${snapshot.movesSummary} · fusion policy: ${policyText}`,
      `Scenario: ${snapSummary.label} — ${snapSummary.detail} · pool: ${snapshot.poolLabel}${snapReq.acquisition.hardMaxRd != null ? ` (hard RD ≤ ${snapReq.acquisition.hardMaxRd})` : ''} · specialization: ${snapshot.result.chosenSpecName ?? 'Any'}`,
      resultLine,
    ].join('\n');
    const existingNotes = (candidate.build.notes || '').trim();
    const copy: Build = {
      ...candidate.build,
      name,
      notes: existingNotes ? `${existingNotes}\n\n${notesBlock}` : notesBlock,
    };
    const created = importBuild(copy);
    // Persist the snapshot simulator options before navigating so Numbers (and any Compare page
    // opened next) mounts with the same settings the saved candidate was optimized under, even
    // when the live settings had since drifted (stale result).
    saveSimOptions(snapshotSim);
    navigate(`/build/${created.id}/numbers`, {
      state: { notice: `Saved “${created.name}” to Saved builds (${horizonText} snapshot settings · ${policyText}) — Numbers opened with the snapshot settings; original untouched.` },
    });
  };

  const copyJson = (candidate: OptimizerCandidateResult) => {
    const sourceName = snapshot?.request.build.name || build.name || 'siralim';
    const blob = new Blob([JSON.stringify(candidate.build, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${sourceName.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-optimized.atlas.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setNotice('Optimized build exported as JSON.');
  };

  const snap = snapshot;
  const view: OptimizerCandidateResult | null = snap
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
        <header className="sim-head">
          <div>
            <div className="eyebrow">Optimize · fusion, order &amp; gear</div>
            <h1>{build.name || 'Untitled build'}</h1>
            <p>
              Search legal builds for the best fusion mapping, party order, trait placement, Spell Gems, Artifacts, Relics, perks, Anointments
              and card/Guild targets. Runs locally in a Web Worker; every candidate is scored by the same simulator as Numbers.
            </p>
          </div>
        </header>

        <div className="opt-runbar" role="region" aria-label="Optimizer run bar">
          <div className="opt-runbar-grid">
            <div className="opt-runbar-target">
              <ScenarioSummaryButton options={sim} onChange={setSimOptions} variant="card" />
            </div>

            <button
              type="button"
              className={`opt-pool-card${livePool.creatures.length === 0 ? ' is-warn' : ''}`}
              onClick={() => setPoolOpen(true)}
              aria-haspopup="dialog"
              aria-label={`Creature pool: ${livePool.poolLabel}, ${livePool.eligibleCount} eligible${extraRequired > 0 ? ` plus ${extraRequired} required` : ''}. Open creature pool and constraints`}
            >
              <span className="opt-pool-head">
                <span className="scn-trigger-eyebrow">Creature pool</span>
                <span className="scn-card-edit"><Pencil size={12} aria-hidden="true" /> Change</span>
              </span>
              <span className="opt-pool-name">{livePool.poolLabel}</span>
              <span className="opt-pool-meta">
                <strong>{fmtInt(livePool.eligibleCount)}</strong> eligible{extraRequired > 0 ? ` + ${extraRequired} required` : ''} of {fmtInt(livePool.totalCount)} statted
                {hardRdFilter != null ? ` · RD ≤ ${hardRdFilter}` : ''}
                {candidateMode === 'custom' ? ` · ${customPoolIds.length} selected` : ''}
              </span>
              {(requiredTotal > 0 || bannedTotal > 0) && (
                <span className="opt-pool-constraints">
                  {requiredTotal > 0 && `${requiredTotal} required`}
                  {requiredTotal > 0 && bannedTotal > 0 ? ' · ' : ''}
                  {bannedTotal > 0 && `${bannedTotal} banned`}
                </span>
              )}
            </button>

            <div className="opt-runbar-controls">
              <label className="opt-runfield">
                <span>Specialization</span>
                <select
                  className="select select-sm"
                  value={specMode}
                  onChange={(e) => setSpecMode(e.target.value as 'lock' | 'choose')}
                >
                  <option value="lock">{currentSpecName ? `Lock ${currentSpecName}` : 'Lock: Any spec (none)'}</option>
                  <option value="choose">Optimizer chooses ({data.specs.length})</option>
                </select>
              </label>
              <label className="opt-runfield">
                <span>Time budget</span>
                <select
                  className="select select-sm"
                  value={timeBudgetMs}
                  onChange={(e) => setTimeBudgetMs(Number(e.target.value))}
                >
                  <option value={5000}>Quick · 5s</option>
                  <option value={15000}>Standard · 15s</option>
                  <option value={30000}>Deep · 30s</option>
                </select>
              </label>
            </div>

            <div className="opt-runbar-action">
              {!running ? (
                <button type="button" className="btn btn-primary opt-run-btn" onClick={run} disabled={!canRun}>
                  <FlaskConical size={15} aria-hidden="true" /> Run optimizer
                </button>
              ) : (
                <button type="button" className="btn btn-danger opt-run-btn" onClick={cancel}>
                  <Square size={13} aria-hidden="true" /> Cancel search
                </button>
              )}
              {runBlockReason && !running && <span className="opt-run-hint">{runBlockReason}</span>}
            </div>
          </div>
        </div>

        <div className={`opt-layout${running || snapshot ? ' has-output' : ''}`}>
          <aside className="opt-config" aria-label="Optimizer settings">
            <div className="opt-config-scroll" ref={railScrollRef}>
              <section className="opt-section">
                <h2>Simulation</h2>
                <SimSettingsPanel options={sim} onChange={setSimOptions} compact showScenario={false} />
              </section>

              <section className="opt-section opt-fusion-policy">
                <h2>Fusion policy</h2>
                <label className="sim-field">
                  <span>Policy</span>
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
                <p className="sim-panel-note" style={{ marginTop: 5 }}>
                  {FUSION_POLICIES.find((p) => p.id === fusionPolicy)?.hint}
                </p>
                {!moves.fusions && (
                  <p className="sim-panel-note">Fusion partners move is off — no new partners are searched; policy gating still applies to existing fusion pairs.</p>
                )}
              </section>

              <section className="opt-section">
                <h2>Goal preset &amp; weights</h2>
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
                <div className="opt-weights">
                  {GOAL_DEFS.map((g) => (
                    <label className="opt-weight" key={g.id} title={g.hint}>
                      <span>{g.label} <em>{goals[g.id]}</em></span>
                      <input
                        type="range"
                        min={0}
                        max={10}
                        step={1}
                        value={goals[g.id]}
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
                {goals.acquisition > 0 && !softCost && (
                  <div className="opt-warn-line" role="note">
                    <AlertTriangle size={12} aria-hidden="true" />
                    <span>Acquisition weight is {goals.acquisition}, but soft cost scoring is off — acquisition is not affecting the ranking.</span>
                    <button type="button" className="link-btn" onClick={() => onSoftCostChange(true)}>Enable soft cost</button>
                  </div>
                )}
                {goals.acquisition === 0 && softCost && (
                  <div className="opt-warn-line" role="note">
                    <AlertTriangle size={12} aria-hidden="true" />
                    <span>Soft cost scoring is on, but the acquisition weight is 0 — it has no effect on the ranking.</span>
                  </div>
                )}
                <p className="sim-panel-note">Budget preset enables soft cost scoring and a hard max-RD filter of 240; changing weights or acquisition settings switches to Custom.</p>
              </section>

              <section className="opt-section">
                <h2>Acquisition</h2>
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
                <p className="sim-panel-note">
                  Hard filter removes creatures unlocking above the max RD, skips Relics below RD 65, and skips Anointments and Guild targets below RD 415.
                  Soft cost only affects the ranking when the acquisition weight is above 0 and soft cost is enabled.
                </p>
              </section>

              <section className="opt-section">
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
                    : runBlockReason ?? `${presetLabel} · ${livePool.poolLabel} · ${fmtInt(livePool.eligibleCount)} eligible`}
                </p>
              </div>
            )}
          </aside>

          <main className="opt-results" aria-live="polite" aria-busy={running} ref={resultsRef}>
            {!snap && !running && (
              <div className="opt-placeholder">
                <EmptyState icon={<FlaskConical size={22} />} title="Run the optimizer to see ranked alternatives">
                  Pick a target encounter and creature pool in the run bar above, choose goals, fusion policy and what may change, then press <strong>Run optimizer</strong>.
                  Nothing is added to Saved builds until “Save as new build” is pressed; the current build stays unchanged.
                </EmptyState>
                <div className="opt-explain">
                  <h3>What the optimizer searches</h3>
                  <ul>
                    <li><strong>Target objective</strong> — Training Dummy scores raw damage over the horizon; real encounters are clear-focused, capping displayed damage at enemy HP while scoring clear turns, raw/overkill margin and surviving team HP.</li>
                    <li><strong>Creature pool</strong> — General pools, 8 archetype themes, classes, all families, origins or a custom checklist. Counts update live with the hard RD filter and banned creatures; required creatures are always added.</li>
                    <li><strong>Replace creatures vs fusion partners</strong> — “Replace creatures” changes which creatures fill the six party slots; “Fusion partners” chooses each primary’s partner separately (innate + fused traits, inherited class). Duplicate species are allowed across slots.</li>
                    <li><strong>Fusion policy</strong> — Prefer fusions (default) adds a small near-tie bonus for fused slots and preserved pairs; Any (pure score) ranks by corrected objective score only; Require all slots fused demands a legal partner when feasible (best-effort fallback warns); Preserve existing fusions keeps every current non-null pair.</li>
                    <li><strong>Trait placement</strong> — Artifact Trait Slot and Nether Stone targets. Theme pools scope the trait pool to the theme; other pools keep the trait pool global.</li>
                    <li><strong>Spell Gems &amp; Artifacts</strong> — Class-legal damaging spells with gem tiers and modeled property jewels; artifact type, tier, stat/trick slots and Artifact Spell Slot.</li>
                    <li><strong>Relics, Perks, Anointments, Cards &amp; Guilds</strong> — Distinct stat-matched relics, specialization perks, up to five eligible Anointments, modeled card sets (tier 3) and a matching Guild rank 50. Hard RD skips relics below 65 and anointments/guilds below 415.</li>
                    <li><strong>Required &amp; banned</strong> — Constrain creatures or traits from the pool modal; an item can be required or banned, never both.</li>
                  </ul>
                </div>
              </div>
            )}

            {running && (
              <div className="opt-progress" role="region" aria-label="Optimizer progress">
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
                    ? 'Worker loading: the background thread is starting and loading simulator data (first run only).'
                    : 'Evaluation and search run in a Web Worker, so the page stays responsive. Cancel any time.'}
                  {snap ? ' Previous results stay on screen until the new run finishes.' : ''}
                </p>
                <div className="opt-progress-actions">
                  <button type="button" className="btn btn-sm btn-danger" onClick={cancel}>
                    <Square size={12} aria-hidden="true" /> Cancel search
                  </button>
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
                onSelect={setSelected}
                stale={stale}
                running={running}
                onRunAgain={run}
                onSave={saveCopy}
                onExport={copyJson}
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
          <div className="opt-dock-info">
            <strong className="opt-dock-title">
              {running ? `Optimizing… ${pct}%` : livePool.poolLabel}
            </strong>
            <span className="opt-dock-sub">
              {running
                ? `${progressPhase}${progress?.detail ? ` — ${progress.detail}` : ''}`
                : runBlockReason ?? `${presetLabel} · ${fmtInt(livePool.eligibleCount)} eligible${requiredTotal + bannedTotal > 0 ? ` · ${requiredTotal} req / ${bannedTotal} ban` : ''}`}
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
        requiredCreatures={requiredCreatures}
        bannedCreatures={bannedCreatures}
        requiredTraits={requiredTraits}
        bannedTraits={bannedTraits}
        onChangeMode={handleModeChange}
        onChangeCustomPoolIds={setCustomPoolIds}
        onChangeConstraints={setConstraints}
        onClose={() => setPoolOpen(false)}
      />

      {notice && <div className="toast" role="status"><CheckCircle2 size={14} aria-hidden="true" /> {notice}</div>}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Result panel                                                               */
/* -------------------------------------------------------------------------- */

function ResultPanel({
  snapshot, view, onSelect, stale, running, onRunAgain, onSave, onExport,
}: {
  snapshot: ResultSnapshot;
  view: OptimizerCandidateResult;
  onSelect: (candidate: OptimizerCandidateResult) => void;
  stale: boolean;
  running: boolean;
  onRunAgain: () => void;
  onSave: (candidate: OptimizerCandidateResult) => void;
  onExport: (candidate: OptimizerCandidateResult) => void;
}) {
  const { data, index } = useAppData();
  const { result, request } = snapshot;
  const baseline = result.baseline;
  const snapSim = request.sim;
  const horizon = snapSim.horizon;
  const snapshotPolicy: FusionPolicy = snapshot.fusionPolicy ?? result.fusionPolicy ?? request.fusionPolicy ?? 'prefer';
  const policyLabel = fusionPolicyLabel(snapshotPolicy);

  const scenario = useMemo(() => resolveSimScenario(snapSim, data, index), [snapSim, data, index]);
  const summary = useMemo(() => describeScenario(scenario), [scenario]);
  const reqBannedIds = useMemo(() => {
    const ids = new Set<string>();
    for (const n of request.bannedCreatureNames || []) {
      const c = index.creatureByName.get(normName(n));
      if (c) ids.add(c.id);
    }
    return ids;
  }, [request.bannedCreatureNames, index]);
  const reqRequiredIds = useMemo(() => {
    const ids: string[] = [];
    for (const n of request.requiredCreatureNames || []) {
      const c = index.creatureByName.get(normName(n));
      if (c && !ids.includes(c.id)) ids.push(c.id);
    }
    return ids;
  }, [request.requiredCreatureNames, index]);
  const poolInfo = useMemo(() => resolveCandidatePool({
    data,
    index,
    build: request.build,
    mode: request.candidateMode as CandidateMode,
    customIds: request.customPoolIds,
    hardMaxRd: request.acquisition.hardMaxRd,
    bannedCreatureIds: reqBannedIds,
    requiredCreatureIds: reqRequiredIds,
  }), [data, index, request, reqBannedIds, reqRequiredIds]);

  const selectedEval = useMemo(
    () => evaluateBuild(view.build, data, index, snapSim, 'optimizer'),
    [view, data, index, snapSim],
  );

  const objective: ScenarioObjective = view.metrics.objective ?? baseline.objective ?? scenario.objective;
  const isClear = objective === 'clear';
  const targetHp = view.metrics.targetHp ?? baseline.targetHp ?? 0;

  const rows = useMemo(() => [result.best, ...result.alternatives], [result]);
  const frontier = useMemo(() => paretoSet(rows), [rows]);

  const coverage = selectedEval.coverage;
  const enemyCoverage = selectedEval.enemyCoverage;
  const breakdown = view.breakdown && view.breakdown.length > 0 ? view.breakdown : selectedEval.expected.breakdown;
  const logLines = view.log && view.log.length > 0 ? view.log : selectedEval.expected.log;
  const assumptions = selectedEval.assumptions;

  const rawChanges = view.changes.filter((c) => c.trim().length > 0 && !/^Fusions:\s*$/i.test(c.trim()));
  const isNoChange = rawChanges.length === 0 || rawChanges.every((c) => /^No changes\b/i.test(c.trim()));
  const displayChanges = rawChanges.length > 0 ? rawChanges : ['No changes — the current build already scored best under these settings.'];

  const candidateTurns = isClear
    ? (view.metrics.clearTurns ?? view.metrics.ttkTurns ?? null)
    : (view.metrics.ttkTurns ?? null);
  const baselineTurns = isClear
    ? (baseline.clearTurns ?? baseline.ttkTurns ?? null)
    : (baseline.ttkTurns ?? null);

  const turnsValueText = (turns: number | null, clearObj: boolean): string => {
    if (turns != null) return `${turns} turn${turns === 1 ? '' : 's'}`;
    return clearObj ? `Not cleared in ${horizon}` : `Not in ${horizon} turns`;
  };

  const damageDelta = pctDelta(view.metrics.expectedDamage, baseline.expectedDamage);
  const rawDamage = view.metrics.rawDamage;
  const overkillDamage = view.metrics.overkillDamage
    ?? (typeof rawDamage === 'number' ? Math.max(0, rawDamage - view.metrics.expectedDamage) : 0);
  const rawHint = isClear && typeof rawDamage === 'number' && Number.isFinite(rawDamage) && rawDamage > view.metrics.expectedDamage + 0.5
    ? ` · raw ${formatDamage(rawDamage)} incl. overkill ${formatDamage(overkillDamage)} (scored)`
    : '';
  const damageHint = `${isClear ? `enemy target HP ${formatDamage(targetHp)} · ` : ''}current ${formatDamage(baseline.expectedDamage)}${damageDelta ? ` (${damageDelta})` : ''} · range ${formatDamage(view.metrics.worstDamage)}–${formatDamage(view.metrics.bestDamage)}${rawHint}`;
  const objectiveScore = view.metrics.objectiveScore;
  const policyAdjusted = typeof objectiveScore === 'number' && Number.isFinite(objectiveScore) && Math.abs(view.score - objectiveScore) > 0.005;
  const scoreHint = `weighted by selected goal weights vs the current build · spec: ${result.chosenSpecName ?? 'Any'}${policyAdjusted ? ` · policy-adjusted (objective ${fmtScore(objectiveScore)})` : ''}`;

  const turnsHintBase = `current ${turnsValueText(baselineTurns, isClear)}`;
  let turnsDelta = '';
  if (candidateTurns != null && baselineTurns != null) {
    const diff = baselineTurns - candidateTurns;
    if (diff > 0) turnsDelta = ` · ${diff} turn${diff === 1 ? '' : 's'} faster`;
    else if (diff < 0) turnsDelta = ` · ${-diff} turn${-diff === 1 ? '' : 's'} slower`;
  } else if (candidateTurns != null && baselineTurns == null) {
    turnsDelta = ' · inside horizon (current is not)';
  } else if (candidateTurns == null && baselineTurns != null) {
    turnsDelta = ' · outside horizon (current clears)';
  }
  const turnsHint = `${turnsHintBase}${turnsDelta}${isClear ? ` · target ${formatDamage(targetHp)}` : ''}`;

  const survDelta = view.metrics.survivabilityPct - baseline.survivabilityPct;
  const survDeltaText = Math.abs(survDelta) >= 0.05
    ? ` (${survDelta > 0 ? '+' : ''}${fmtPct(Number(survDelta.toFixed(1)))} pts)`
    : '';
  const survHint = `team HP left · current ${fmtPct(baseline.survivabilityPct)}%${survDeltaText}`;

  const covDelta = view.metrics.coveragePct - baseline.coveragePct;
  const covDeltaText = Math.abs(covDelta) >= 0.05
    ? ` (${covDelta > 0 ? '+' : ''}${fmtPct(Number(covDelta.toFixed(1)))} pts)`
    : '';
  const covHint = `current ${fmtPct(baseline.coveragePct)}%${covDeltaText} · ${coverage.modeled}/${coverage.total} effects modeled`;

  const staleSummary = `${summary.label} · ${horizon} turn${horizon === 1 ? '' : 's'} · ${isClear ? 'clear' : 'dummy'} objective · ${poolInfo.poolLabel} · ${policyLabel}`;
  const poolEligible = poolInfo.eligibleCount;
  const poolIncluded = result.poolSize ?? poolInfo.creatures.length;
  const poolRequiredAdded = Math.max(0, poolIncluded - poolEligible);
  const poolMetaTitle = `Pool: ${poolInfo.poolLabel} · ${fmtInt(poolEligible)} eligible after filters${reqBannedIds.size > 0 ? ` · ${reqBannedIds.size} banned` : ''}${reqRequiredIds.length > 0 ? ` · ${reqRequiredIds.length} required` : ''}${poolRequiredAdded > 0 ? ` · ${poolRequiredAdded} required added` : ''}`;

  const partySlots = view.build.party
    .map((slot, i) => ({ slot, i }))
    .filter((x) => !!x.slot.creatureId);
  const selectedFilled = partySlots.length;
  const selectedFused = partySlots.filter(({ slot }) => !!slot.fusionId).length;
  const bestSlots = result.best.build.party.filter((s) => !!s.creatureId);
  const bestFilled = bestSlots.length;
  const bestFused = result.best.metrics.fusedCount ?? bestSlots.filter((s) => !!s.fusionId).length;
  const fusionsMoveOn = request.moves?.fusions !== false;
  const resultNotesText = result.notes.join('\n');
  const requireAllFallback = snapshotPolicy === 'require-all' && /require-all could not be satisfied/i.test(resultNotesText);
  const preserveFallback = snapshotPolicy === 'preserve-existing' && /preserve-existing could not keep/i.test(resultNotesText);
  let policyNotice: { tone: 'good' | 'warn'; text: string } | null = null;
  if (requireAllFallback || (snapshotPolicy === 'require-all' && bestFilled > 0 && bestFused < bestFilled)) {
    policyNotice = {
      tone: 'warn',
      text: `Fusion policy Require all slots fused could not be satisfied — ${bestFused}/${bestFilled} filled slots have a fusion partner; returning the best-effort build (see optimizer notes).`,
    };
  } else if (preserveFallback) {
    policyNotice = {
      tone: 'warn',
      text: 'Fusion policy Preserve existing fusions could not keep every original fusion pair under these constraints — returning the best available attempt (see optimizer notes).',
    };
  } else if (fusionsMoveOn && bestFused === 0) {
    policyNotice = {
      tone: 'warn',
      text: `No fusion partners in this result — policy ${policyLabel} selected an unfused build scoring higher (or no legal partner was available); see optimizer notes.`,
    };
  } else if (snapshotPolicy === 'require-all') {
    policyNotice = {
      tone: 'good',
      text: `Fusion policy Require all slots fused — satisfied (${bestFused}/${bestFilled} filled slots fused).`,
    };
  } else if (snapshotPolicy === 'preserve-existing') {
    policyNotice = {
      tone: 'good',
      text: `Fusion policy Preserve existing fusions — existing pairs preserved (${bestFused}/${bestFilled} filled slots fused).`,
    };
  }

  const anointments = (view.build.anointments || [])
    .map((pid) => index.perkById.get(pid)?.name ?? pid)
    .filter(Boolean);
  const relicItems = (view.build.relics || [])
    .filter((r) => !!r.relicId)
    .map((r) => {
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
          {policyNotice.tone === 'warn'
            ? <AlertTriangle size={14} aria-hidden="true" />
            : <CheckCircle2 size={14} aria-hidden="true" />}
          <span>{policyNotice.text}</span>
        </div>
      )}

      <div className="opt-result-head">
        <div className="opt-result-target">
          <span className="scn-trigger-eyebrow">Showing results for</span>
          <span className="opt-result-label"><strong>{summary.label}</strong> <span className="opt-result-detail">{summary.detail}</span></span>
        </div>
        <div className="opt-result-pills">
          <span className={`sim-pill${isClear ? ' is-good' : ''}`}>{isClear ? 'Clear objective' : 'Dummy objective'}</span>
          <span className="sim-pill">Pool: {poolInfo.poolLabel}</span>
          <span className="sim-pill">Fusion: {policyLabel}</span>
          {request.acquisition.hardMaxRd != null && <span className="sim-pill">Hard RD ≤ {request.acquisition.hardMaxRd}</span>}
          <span className="sim-pill">Spec: {result.chosenSpecName ?? 'Any'}</span>
        </div>
        <p className="opt-result-line">
          {isClear
            ? `Damage is capped at enemy HP (${formatDamage(targetHp)} across the encounter); scoring also credits continuous raw/overkill quality beyond the cap, clear turns and surviving team HP.`
            : `Training dummy with no enemy turns; raw damage over ${horizon} turn${horizon === 1 ? '' : 's'} is scored relative to the current build.`}
        </p>
      </div>

      <div className="sim-stats">
        <div className="sim-stat">
          <span className="label">{isClear ? 'Damage to clear' : `Expected damage · ${horizon} turns`}</span>
          <span className="value">{formatDamage(view.metrics.expectedDamage)}</span>
          <span className="hint">{damageHint}</span>
        </div>
        <div className="sim-stat">
          <span className="label">{isClear ? 'Turns to clear' : 'Time to kill'}</span>
          <span className="value">{turnsValueText(candidateTurns, isClear)}</span>
          <span className="hint">{turnsHint}</span>
        </div>
        <div className="sim-stat">
          <span className="label">Survivability</span>
          <span className="value">{fmtPct(view.metrics.survivabilityPct)}%</span>
          <span className="hint">{survHint}</span>
        </div>
        <div className="sim-stat">
          <span className="label">Consistency</span>
          <span className="value">{fmtPct(view.metrics.consistencyPct)}%</span>
          <span className="hint">worst-case floor vs expected</span>
        </div>
        <div className="sim-stat">
          <span className="label">Modeled coverage</span>
          <span className="value">{fmtPct(view.metrics.coveragePct)}%</span>
          <span className="hint">{covHint}</span>
        </div>
        <div className="sim-stat">
          <span className="label">Weighted score</span>
          <span className="value">{fmtScore(view.score)}</span>
          <span className="hint">{scoreHint}</span>
        </div>
      </div>

      <div className="opt-meta">
        <span><strong>{fmtInt(result.judged)}</strong> candidates evaluated</span>
        <span><strong>{fmtInt(result.evaluatedCreatures)}</strong> creatures scored</span>
        <span title={poolMetaTitle}>
          <strong>{fmtInt(poolIncluded)}</strong> in pool
          {poolRequiredAdded > 0 ? ` (${fmtInt(poolEligible)} eligible + ${fmtInt(poolRequiredAdded)} required)` : ''}
          {result.shortlistSize != null ? ` · ${result.shortlistSize} shortlist` : ''}
        </span>
        <span title="Fused primary slots in the selected candidate"><strong>{selectedFused}/{selectedFilled || 6}</strong> fused · {policyLabel}</span>
        <span><strong>{(result.elapsedMs / 1000).toFixed(1)}s</strong> elapsed</span>
      </div>

      <div className="opt-actions-row">
        <button type="button" className="btn btn-primary" onClick={() => onSave(view)}>
          <Save size={14} aria-hidden="true" /> {isNoChange ? 'Save separate build anyway' : 'Save as new build'}
        </button>
        <button type="button" className="btn" onClick={() => onExport(view)}>
          <Download size={14} aria-hidden="true" /> Export JSON
        </button>
        {stale && (
          <span className="opt-actions-note">Result is stale — saving and exporting use the snapshot settings above, not the changed settings.</span>
        )}
      </div>

      <section className={`sim-panel opt-why${isNoChange ? ' is-nochange' : ''}`}>
        {isNoChange ? (
          <>
            <h2 className="opt-why-positive"><CheckCircle2 size={16} aria-hidden="true" /> The current build already wins under these goals</h2>
            <p className="sim-panel-note">
              No legal change in the searched pool improves the weighted score under the snapshot goals and constraints. Saving creates a separate build; the starting build stays unchanged.
            </p>
          </>
        ) : (
          <h2>Why this wins — #{view.rank} · score {fmtScore(view.score)} · {view.label}</h2>
        )}
        <ul className="opt-changes">
          {displayChanges.map((c, i) => <li key={i}>{c}</li>)}
        </ul>

        {result.notes.length > 0 && (
          <>
            <h3>Optimizer notes</h3>
            <ul className="sim-cov-list opt-result-notes">
              {result.notes.map((n, i) => <li key={i}>{n}</li>)}
            </ul>
          </>
        )}

        {breakdown.length > 0 ? (
          <>
            <h3>Per-effect contribution — {view.label}</h3>
            <div className="numbers-breakdown">
              {breakdown.slice(0, 12).map((b, i) => (
                <div className="sim-bar-row" key={`${b.source}-${i}`}>
                  <span className="sim-bar-label" title={b.source}>{b.source}</span>
                  <span className="sim-bar-track"><span className="sim-bar-fill" style={{ width: `${Math.max(1, Math.min(100, b.pct))}%` }} /></span>
                  <span className="sim-bar-val">{formatDamage(b.amount)} · {fmtPct(b.pct)}%</span>
                </div>
              ))}
            </div>
          </>
        ) : (
          <p className="sim-panel-note" style={{ marginTop: 6 }}>No modeled damage contribution for this candidate.</p>
        )}

        {partySlots.length > 0 && (
          <>
            <h3>Resulting party — {view.label} ({selectedFused}/{selectedFilled} fused)</h3>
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
                      ? (s.nether.traitIds || [])
                        .filter((tid): tid is string => !!tid)
                        .map((tid) => index.traitById.get(tid)?.name ?? tid)
                      : [];
                    const gemList = s.gems
                      .filter((g) => !!g.spellId)
                      .map((g) => `${index.spellById.get(g.spellId!)?.name ?? g.spellId} T${g.tier}`);
                    const artTypeName = s.artifact.typeId
                      ? index.artifactTypeById.get(s.artifact.typeId)?.name ?? s.artifact.typeId
                      : null;
                    return (
                      <tr key={s.id || i}>
                        <td className="num">{i + 1}</td>
                        <td>
                          <strong>{p?.name ?? '—'}</strong>
                          {f ? <> <span className="opt-fusion">+ {f.name}</span></> : <span className="sim-muted"> (no fusion)</span>}
                        </td>
                        <td>{artTypeName ? `${artTypeName} T${s.artifact.tier}${s.artifact.extraUpgrade ? '+' : ''}` : '—'}</td>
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
              <div className="opt-loadout-item">
                <strong>Anointments ({anointments.length})</strong>
                <span>{anointments.length > 0 ? anointments.join(' · ') : 'None'}</span>
              </div>
              <div className="opt-loadout-item">
                <strong>Relics ({relicItems.length})</strong>
                <span>{relicItems.length > 0 ? relicItems.join(' · ') : 'None'}</span>
              </div>
              <div className="opt-loadout-item">
                <strong>Cards ({cardEntries.length})</strong>
                <span>{cardText}</span>
              </div>
              <div className="opt-loadout-item">
                <strong>Guilds ({guildEntries.length})</strong>
                <span>{guildText}</span>
              </div>
            </div>
          </>
        )}

        {logLines.length > 0 && (
          <details className="sim-details" style={{ marginTop: 8 }}>
            <summary>Simulated turn log — {view.label} ({logLines.length} lines)</summary>
            <pre className="sim-log">{logLines.join('\n')}</pre>
          </details>
        )}
      </section>

      <section className="sim-panel opt-alts-panel">
        <h2>Ranked alternatives &amp; Pareto trade-offs</h2>
        <p className="sim-panel-note">
          Top results by weighted score. <span className="sim-pill is-good">Pareto</span> marks candidates not dominated on damage, time-to-kill, survivability, consistency and speed.
          The baseline row is the current build evaluated with the same snapshot simulator settings.
        </p>
        <div className="sim-table-wrap">
          <table className="sim-table opt-alts">
            <thead>
              <tr>
                <th>#</th>
                <th>Candidate</th>
                <th className="num">Score</th>
                <th className="num">{isClear ? 'Damage to clear' : 'Damage'}</th>
                <th className="num">{isClear ? 'Clear' : 'TTK'}</th>
                <th className="num">Survive</th>
                <th className="num">Consist.</th>
                <th className="num">Coverage</th>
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
                    <div className="sim-muted opt-alt-change">Current build (unchanged)</div>
                  </div>
                </td>
                <td className="num col-score" data-label="Score">—</td>
                <td className="num col-dmg" data-label={isClear ? 'Damage to clear' : 'Damage'}>{formatDamage(baseline.expectedDamage)}</td>
                <td className="num col-turns" data-label={isClear ? 'Clear' : 'TTK'}>{baselineTurns != null ? `${baselineTurns}t` : '—'}</td>
                <td className="num col-surv" data-label="Survive">{fmtPct(baseline.survivabilityPct)}%</td>
                <td className="num col-cons" data-label="Consist.">—</td>
                <td className="num col-cov" data-label="Coverage">{fmtPct(baseline.coveragePct)}%</td>
                <td className="col-act"><span className="sim-muted opt-baseline-tag">Baseline</span></td>
              </tr>
              {rows.map((r, idx) => {
                const rTurns = isClear
                  ? (r.metrics.clearTurns ?? r.metrics.ttkTurns ?? null)
                  : (r.metrics.ttkTurns ?? null);
                const rFullChanges = r.changes.filter((c) => c.trim().length > 0 && !/^Fusions:\s*$/i.test(c.trim()));
                const rConcise = conciseChangeLine(r.changes);
                return (
                  <tr key={`${r.rank}-${idx}-${r.label}`} className={r === view ? 'is-selected' : ''}>
                    <td className="num col-rank">{idx + 1}</td>
                    <td className="col-cand">
                      <div className="opt-cand-body">
                        <span className="opt-mobile-rank" aria-hidden="true">#{idx + 1}</span>
                        {frontier.has(r) && <span className="sim-pill is-good">Pareto</span>}{' '}
                        <strong>{r.label}</strong>
                        <div className="sim-muted opt-alt-change" title={rFullChanges.join(' · ')}>{rConcise}</div>
                      </div>
                    </td>
                    <td className="num col-score" data-label="Score">{fmtScore(r.score)}</td>
                    <td className="num col-dmg" data-label={isClear ? 'Damage to clear' : 'Damage'}>{formatDamage(r.metrics.expectedDamage)}</td>
                    <td className="num col-turns" data-label={isClear ? 'Clear' : 'TTK'}>{rTurns != null ? `${rTurns}t` : '—'}</td>
                    <td className="num col-surv" data-label="Survive">{fmtPct(r.metrics.survivabilityPct)}%</td>
                    <td className="num col-cons" data-label="Consist.">{fmtPct(r.metrics.consistencyPct)}%</td>
                    <td className="num col-cov" data-label="Coverage">{fmtPct(r.metrics.coveragePct)}%</td>
                    <td className="col-act">
                      <button
                        type="button"
                        className={`btn btn-sm${r === view ? ' btn-primary' : ''}`}
                        onClick={() => onSelect(r)}
                      >
                        {r === view ? 'Viewing' : 'Inspect'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {result.alternatives.length === 0 && (
          <p className="sim-panel-note">The optimizer found no other distinct candidate inside the time budget; try a longer budget or enable more moves.</p>
        )}
      </section>

      <details className="sim-details opt-coverage">
        <summary>
          <Info size={13} style={{ verticalAlign: '-2px', marginRight: 5 }} aria-hidden="true" />
          Coverage &amp; assumptions for the selected candidate — {fmtPct(coverage.pct)}% modeled
        </summary>
        <p className="sim-panel-note" style={{ marginTop: 6 }}>
          Selected: <strong>{view.label}</strong>. Modeled {coverage.modeled} of {coverage.total} active effects ({fmtPct(coverage.pct)}%).
          Unmodeled effects: {coverage.ignored.length > 0 ? coverage.ignored.join(', ') : 'none'}.
        </p>
        {enemyCoverage && (
          <p className="sim-panel-note">
            Enemy effects modeled: {fmtPct(enemyCoverage.pct)}% ({enemyCoverage.modeled}/{enemyCoverage.total}).
            {enemyCoverage.ignored.length > 0
              ? ` Unmodeled enemy effects: ${enemyCoverage.ignored.join(', ')}.`
              : ' No unmodeled enemy effects.'}
          </p>
        )}
        {scenario.unmodeled.length > 0 && (
          <p className="sim-panel-note">Scenario notes: {scenario.unmodeled.join(' · ')}</p>
        )}
        {coverage.entries.filter((x) => x.modeled).length > 0 && (
          <ul className="sim-cov-list">
            {coverage.entries.filter((x) => x.modeled).map((x, i) => (
              <li key={`${x.name}-${i}`}><strong>{x.name}</strong> — {x.rules.join('; ')}</li>
            ))}
          </ul>
        )}
        {assumptions.length > 0 && (
          <>
            <h3>Assumptions &amp; warnings</h3>
            <ul className="sim-cov-list">
              {assumptions.map((line, i) => <li key={i}>{line}</li>)}
            </ul>
          </>
        )}
      </details>

      <div className="opt-notes">
        <Info size={14} aria-hidden="true" />
        <p>
          Suggestions are never applied automatically. “Save as new build” creates a separate build in Saved builds; the starting build stays unchanged.
          Validated legal: Artifact tiers, gem classes, Anointment caps, trait duplicates and Relic uniqueness are respected.
        </p>
      </div>
    </>
  );
}

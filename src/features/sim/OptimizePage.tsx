import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, BarChart3, CheckCircle2, Download, FileText, FlaskConical, Info, Plus, RefreshCw, Save, Scale, Square, Trash2, X,
} from 'lucide-react';
import { useAppData } from '../../lib/data';
import { useBuild, useBuilds } from '../../lib/store';
import { loadSimOptions, saveSimOptions } from '../../lib/sim/settings';
import {
  DEFAULT_GOALS, OPTIMIZER_MOVES,
  type AcquisitionMode, type CandidateMode, type GoalWeights, type OptimizerCandidateResult, type OptimizerMove, type OptimizerProgress,
  type OptimizerRequest, type OptimizerResult, type OptimizerWorkerMessage, type SimOptions,
} from '../../lib/sim/types';
import { formatDamage } from '../../lib/sim/evaluate';
import { BuildWorkspaceNav } from '../build/BuildWorkspaceNav';
import { SimSettingsPanel } from '../sim/SimSettingsPanel';
import { EmptyState } from '../../components/ui';
import { formatNumber } from '../../lib/format';
import '../sim/sim.css';
import './optimize.css';

const GOAL_DEFS: { id: keyof GoalWeights; label: string; hint: string }[] = [
  { id: 'damage', label: 'Damage per turn / total', hint: 'Expected damage dealt to the scenario over the horizon.' },
  { id: 'ttk', label: 'Time to kill', hint: 'Faster kill turns score higher; kills beyond the horizon score zero.' },
  { id: 'survivability', label: 'Survivability', hint: 'Team HP remaining at the end of the horizon.' },
  { id: 'consistency', label: 'Consistency', hint: 'Worst-case floor relative to expected value (random procs off).' },
  { id: 'speed', label: 'Speed & turn order', hint: 'Average party Speed and acting first.' },
  { id: 'acquisition', label: 'Acquisition cost / early availability', hint: 'Enable to include a soft cost score; pair with the hard max-RD filter above.' },
];

const GOAL_PRESETS: { id: string; label: string; weights: GoalWeights; softCost?: boolean }[] = [
  { id: 'balanced', label: 'Balanced', weights: { ...DEFAULT_GOALS } },
  { id: 'damage', label: 'Max damage', weights: { damage: 10, ttk: 4, survivability: 1, consistency: 1, speed: 1, acquisition: 0 }, softCost: false },
  { id: 'safe', label: 'Safe', weights: { damage: 4, ttk: 2, survivability: 9, consistency: 5, speed: 1, acquisition: 0 }, softCost: false },
  { id: 'budget', label: 'Budget', weights: { damage: 5, ttk: 3, survivability: 4, consistency: 2, speed: 1, acquisition: 7 }, softCost: true },
];

const EMPTY_MOVES: Record<OptimizerMove, boolean> = {
  fusions: true, order: true, traits: true, gems: true, artifacts: true, relics: true, perks: true, cards: true,
};

function uniqueName(base: string, existing: string[]): string {
  const wanted = base.trim() || 'Optimized build';
  if (!existing.includes(wanted)) return wanted;
  let n = 2;
  while (existing.includes(`${wanted} (${n})`)) n += 1;
  return `${wanted} (${n})`;
}

function NamePicker({ label, names, values, onChange, placeholder, kind }: {
  label: string; names: string[]; values: string[]; onChange: (next: string[]) => void; placeholder: string; kind: 'creature' | 'trait';
}) {
  const [text, setText] = useState('');
  const listId = `opt-${kind}-list-${label.replace(/\W+/g, '').toLowerCase()}`;
  const add = () => {
    const val = text.trim();
    if (!val) return;
    const match = names.find((n) => n.toLowerCase() === val.toLowerCase());
    const next = match ?? val;
    if (!values.some((v) => v.toLowerCase() === next.toLowerCase())) onChange([...values, next]);
    setText('');
  };
  return (
    <div className="opt-picker">
      <span className="opt-picker-label">{label}</span>
      <div className="opt-picker-row">
        <input className="input opt-picker-input" list={listId} value={text} placeholder={placeholder}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} />
        <datalist id={listId}>{names.map((n) => <option value={n} key={n} />)}</datalist>
        <button type="button" className="btn btn-sm" onClick={add}><Plus size={13} aria-hidden="true" /> Add</button>
      </div>
      {values.length > 0 && (
        <div className="opt-chips">
          {values.map((v) => (
            <span className="opt-chip" key={v}>{v}
              <button type="button" className="opt-chip-x" aria-label={`Remove ${v}`} onClick={() => onChange(values.filter((x) => x !== v))}><X size={11} /></button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function pctDelta(a: number, b: number): string {
  if (!Number.isFinite(a) || !Number.isFinite(b) || b === 0) return '';
  const pct = ((a - b) / Math.abs(b)) * 100;
  if (pct >= 1000) return `\u00d7${(a / b).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
  return `${pct >= 0 ? '+' : ''}${pct.toFixed(Math.abs(pct) >= 100 ? 0 : 1)}%`;
}

function paretoSet(rows: OptimizerCandidateResult[]): Set<OptimizerCandidateResult> {
  const out = new Set<OptimizerCandidateResult>();
  for (const r of rows) {
    const dominated = rows.some((o) => {
      if (o === r) return false;
      const a = o.metrics; const b = r.metrics;
      let better = false; let worse = false;
      const cmp = (x: number, y: number) => { if (x > y + 1e-9) better = true; else if (x < y - 1e-9) worse = true; };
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

export function OptimizePage() {
  const { id } = useParams<{ id: string }>();
  const { data, index } = useAppData();
  const build = useBuild(id);
  const { builds, importBuild, patchBuild } = useBuilds();
  const navigate = useNavigate();

  const [sim, setSim] = useState<SimOptions>(() => loadSimOptions());
  const [goals, setGoals] = useState<GoalWeights>(() => ({ ...DEFAULT_GOALS }));
  const [preset, setPreset] = useState('balanced');
  const [moves, setMoves] = useState<Record<OptimizerMove, boolean>>({ ...EMPTY_MOVES });
  const [candidateMode, setCandidateMode] = useState<CandidateMode>('all');
  const [specMode, setSpecMode] = useState<'lock' | 'choose'>('lock');
  const [acquisition, setAcquisition] = useState<AcquisitionMode>({ hardMaxRd: null, softCost: false });
  const [softCost, setSoftCost] = useState(false);
  const [hardRdEnabled, setHardRdEnabled] = useState(false);
  const [hardRd, setHardRd] = useState(240);
  const [timeBudgetMs, setTimeBudgetMs] = useState(15000);
  const [requiredCreatures, setRequiredCreatures] = useState<string[]>([]);
  const [bannedCreatures, setBannedCreatures] = useState<string[]>([]);
  const [requiredTraits, setRequiredTraits] = useState<string[]>([]);
  const [bannedTraits, setBannedTraits] = useState<string[]>([]);

  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<OptimizerProgress | null>(null);
  const [result, setResult] = useState<OptimizerResult | null>(null);
  const [selected, setSelected] = useState<OptimizerCandidateResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const workerRef = useRef<Worker | null>(null);

  useEffect(() => () => { workerRef.current?.terminate(); workerRef.current = null; }, []);
  useEffect(() => { if (!notice) return; const t = window.setTimeout(() => setNotice(null), 3200); return () => window.clearTimeout(t); }, [notice]);

  const creatureNames = useMemo(() => data.creatures.map((c) => c.name).sort((a, b) => a.localeCompare(b)), [data.creatures]);
  const traitNames = useMemo(() => data.traits.map((t) => t.name).sort((a, b) => a.localeCompare(b)), [data.traits]);

  if (!build) {
    return (
      <div className="sim-page">
        <EmptyState icon={<FlaskConical size={20} />} title="This build isn’t in your library" action={<Link to="/" className="btn btn-primary"><ArrowLeft size={15} /> Back to builds</Link>}>
          It may have been deleted, or it was saved in another browser.
        </EmptyState>
      </div>
    );
  }

  const setSimOptions = (next: SimOptions) => { setSim(next); saveSimOptions(next); };
  const applyPreset = (pid: string) => {
    const p = GOAL_PRESETS.find((x) => x.id === pid);
    if (!p) return;
    setPreset(pid);
    setGoals({ ...p.weights });
    const sc = p.softCost ?? false;
    setSoftCost(sc);
    if (pid === 'budget' && !hardRdEnabled) {
      setHardRdEnabled(true);
      setHardRd(240);
    }
  };

  const canRun = build.party.some((s) => s.creatureId) || candidateMode !== 'build';
  const hpOptions = (name: string) => name.toLowerCase();

  const run = () => {
    if (running) return;
    setError(null);
    setResult(null);
    setSelected(null);
    setProgress({ phase: 'Starting worker', pct: 1 });
    setRunning(true);
    const req: OptimizerRequest = {
      buildId: build.id,
      build: JSON.parse(JSON.stringify(build)),
      sim,
      goals,
      acquisition: { hardMaxRd: hardRdEnabled ? Math.max(1, Math.round(hardRd)) : null, softCost },
      moves,
      specMode,
      candidateMode,
      requiredCreatureNames: requiredCreatures,
      bannedCreatureNames: bannedCreatures,
      requiredTraitNames: requiredTraits,
      bannedTraitNames: bannedTraits,
      timeBudgetMs,
    };
    try {
      const worker = new Worker(new URL('../../lib/sim/optimizer.worker.ts', import.meta.url), { type: 'module' });
      workerRef.current = worker;
      worker.onmessage = (ev: MessageEvent<OptimizerWorkerMessage>) => {
        const msg = ev.data;
        if (!msg) return;
        if (msg.type === 'progress') setProgress(msg.progress);
        else if (msg.type === 'done') {
          setResult(msg.result);
          setSelected(msg.result.best);
          setProgress({ phase: 'Done', pct: 100 });
          setRunning(false);
          worker.terminate();
          workerRef.current = null;
        } else if (msg.type === 'error') {
          setError(msg.message);
          setRunning(false);
          worker.terminate();
          workerRef.current = null;
        }
      };
      worker.onerror = (e) => {
        setError(e.message || 'The optimizer worker failed to start.');
        setRunning(false);
        worker.terminate();
        workerRef.current = null;
      };
      worker.postMessage({ type: 'run', request: req, baseUrl: new URL(import.meta.env.BASE_URL || '/', window.location.href).href });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setRunning(false);
    }
  };

  const cancel = () => {
    workerRef.current?.terminate();
    workerRef.current = null;
    setRunning(false);
    setProgress(null);
    setNotice('Optimization cancelled.');
  };

  const saveCopy = (candidate: OptimizerCandidateResult) => {
    const baseName = `${build.name || 'Untitled build'} · Optimized`;
    const name = uniqueName(baseName, builds.map((b) => b.name));
    const copy = { ...candidate.build, name, notes: `${candidate.build.notes || ''}\n\nOptimized copy from “${build.name}” (score ${candidate.score}, ${candidate.metrics.expectedDamage.toLocaleString('en-US')} expected damage, ${candidate.metrics.coveragePct}% modeled).`.trim() };
    const created = importBuild(copy);
    setNotice(`Saved “${created.name}” to My builds.`);
    navigate(`/build/${created.id}/numbers`);
  };

  const copyJson = (candidate: OptimizerCandidateResult) => {
    const blob = new Blob([JSON.stringify(candidate.build, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(build.name || 'siralim').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-optimized.atlas.json`;
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
    setNotice('Optimized build exported as JSON.');
  };

  const rows = result ? [result.best, ...result.alternatives] : [];
  const frontier = paretoSet(rows);
  const view = selected ?? result?.best ?? null;
  const baseline = result?.baseline;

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
          <div className="sim-head-actions">
            <Link to={`/build/${build.id}/numbers`} className="btn btn-sm"><BarChart3 size={14} /> Numbers</Link>
            <Link to={`/build/${build.id}/compare`} className="btn btn-sm"><Scale size={14} /> Compare</Link>
            <Link to={`/build/${build.id}/playbook`} className="btn btn-sm"><FileText size={14} /> Playbook</Link>
            <Link to={`/build/${build.id}`} className="btn btn-sm btn-ghost"><ArrowLeft size={14} /> Edit</Link>
          </div>
        </header>

        <div className="opt-layout">
          <aside className="opt-config" aria-label="Optimizer settings">
            <section className="opt-section">
              <h2>Simulation</h2>
              <SimSettingsPanel options={sim} onChange={setSimOptions} compact />
            </section>

            <section className="opt-section">
              <h2>Goal preset</h2>
              <div className="opt-preset-row" role="group" aria-label="Goal presets">
                {GOAL_PRESETS.map((p) => (
                  <button type="button" key={p.id} className={`chip${preset === p.id ? ' is-active' : ''}`} aria-pressed={preset === p.id}
                    onClick={() => applyPreset(p.id)}>{p.label}</button>
                ))}
              </div>
              <div className="opt-weights">
                {GOAL_DEFS.map((g) => (
                  <label className="opt-weight" key={g.id} title={g.hint}>
                    <span>{g.label} <em>{goals[g.id]}</em></span>
                    <input type="range" min={0} max={10} step={1} value={goals[g.id]}
                      onChange={(e) => { const v = Number(e.target.value); setPreset('custom'); setGoals((prev) => ({ ...prev, [g.id]: v })); }} />
                  </label>
                ))}
              </div>
              <p className="sim-panel-note">Acquisition cost is only scored when its weight is above 0 and “Soft cost score” is enabled.</p>
            </section>

            <section className="opt-section">
              <h2>Acquisition</h2>
              <label className="sim-check"><input type="checkbox" checked={hardRdEnabled} onChange={(e) => setHardRdEnabled(e.target.checked)} /> Hard filter: only use creatures/gear available by RD</label>
              {hardRdEnabled && (
                <label className="sim-field" style={{ marginTop: 4 }}>
                  <span>Maximum Realm Depth</span>
                  <input className="input sim-num" type="number" min={1} max={600} value={hardRd}
                    onChange={(e) => setHardRd(Math.max(1, Math.min(600, Math.round(Number(e.target.value) || 1))))} />
                </label>
              )}
              <label className="sim-check" style={{ marginTop: 5 }}><input type="checkbox" checked={softCost} onChange={(e) => setSoftCost(e.target.checked)} /> Soft cost score (Brimstone + Piety/5 + card counts×100)</label>
              <p className="sim-panel-note">Hard filter removes creatures above the RD, Relics below RD 65, and Anointments/Guilds below RD 415. Soft cost only affects the ranking when the acquisition weight is above 0.</p>
            </section>

            <section className="opt-section">
              <h2>What may change</h2>
              <div className="opt-moves">
                {OPTIMIZER_MOVES.map((m) => (
                  <label className="opt-move" key={m.id} title={m.hint}>
                    <input type="checkbox" checked={moves[m.id]} onChange={(e) => setMoves((prev) => ({ ...prev, [m.id]: e.target.checked }))} />
                    <span><strong>{m.label}</strong><em>{m.hint}</em></span>
                  </label>
                ))}
              </div>
            </section>

            <section className="opt-section">
              <h2>Search pool &amp; specialization</h2>
              <label className="sim-field">
                <span>Creature pool</span>
                <select className="select select-sm" value={candidateMode} onChange={(e) => setCandidateMode(e.target.value as CandidateMode)}>
                  <option value="all">All creatures (1,362; 1,329 with stats scored)</option>
                  <option value="efreet-burning">Efreet + Burning package (golden test pool)</option>
                  <option value="build">Current build’s creatures only</option>
                </select>
              </label>
              <label className="sim-field" style={{ marginTop: 6 }}>
                <span>Specialization</span>
                <select className="select select-sm" value={specMode} onChange={(e) => setSpecMode(e.target.value as 'lock' | 'choose')}>
                  <option value="lock">{build.specializationId ? `Lock ${index.specById.get(build.specializationId)?.name ?? 'current spec'}` : 'Lock Any specialization (none)'}</option>
                  <option value="choose">Let the optimizer choose (checks all 43)</option>
                </select>
              </label>
              <label className="sim-field" style={{ marginTop: 6 }}>
                <span>Time budget</span>
                <select className="select select-sm" value={timeBudgetMs} onChange={(e) => setTimeBudgetMs(Number(e.target.value))}>
                  <option value={5000}>Quick · 5s</option>
                  <option value={15000}>Standard · 15s</option>
                  <option value={30000}>Deep · 30s</option>
                </select>
              </label>
              <p className="sim-panel-note">All 1,362 creatures are scored; the best-scoring roster is searched with local swaps (the shortlist always keeps required creatures and, in the Efreet pool, all seven Efreets).</p>
            </section>

            <details className="opt-section opt-constraints">
              <summary>Constraints — required / banned</summary>
              <NamePicker label="Required creatures" kind="creature" names={creatureNames} values={requiredCreatures} onChange={setRequiredCreatures} placeholder="Creature name" />
              <NamePicker label="Banned creatures" kind="creature" names={creatureNames} values={bannedCreatures} onChange={setBannedCreatures} placeholder="Creature name" />
              <NamePicker label="Required traits" kind="trait" names={traitNames} values={requiredTraits} onChange={setRequiredTraits} placeholder="Trait name" />
              <NamePicker label="Banned traits" kind="trait" names={traitNames} values={bannedTraits} onChange={setBannedTraits} placeholder="Trait name" />
              <p className="sim-panel-note">Required traits are placed in Artifact Trait or Nether slots when those moves are enabled. Banned names are excluded from the pool and from trait selection.</p>
            </details>

            <div className="opt-run-row">
              {!running ? (
                <button type="button" className="btn btn-primary btn-block" onClick={run} disabled={!canRun}>
                  <FlaskConical size={15} aria-hidden="true" /> Run optimizer
                </button>
              ) : (
                <button type="button" className="btn btn-danger btn-block" onClick={cancel}>
                  <Square size={13} aria-hidden="true" /> Cancel search
                </button>
              )}
              {!canRun && <p className="sim-panel-note">Add at least one creature in Edit or choose the all-creatures pool.</p>}
            </div>
          </aside>

          <main className="opt-results" aria-live="polite">
            {!result && !running && !error && (
              <div className="opt-placeholder">
                <EmptyState icon={<FlaskConical size={22} />} title="Run the optimizer to see ranked alternatives">
                  Choose goals and what the optimizer may change, then press <strong>Run optimizer</strong>. Nothing is written to My builds until you press
                  “Save as new build”; the current build stays untouched.
                </EmptyState>
                <div className="opt-explain">
                  <h3>What the optimizer changes</h3>
                  <ul>
                    <li><strong>Fusion map</strong> — six primaries and their fusion partners (innate + fused traits, inherited class).</li>
                    <li><strong>Party order</strong> — slot order 1–6.</li>
                    <li><strong>Trait placement</strong> — Artifact Trait Slot and Nether Stone trait targets (never duplicates on one creature).</li>
                    <li><strong>Spell Gems</strong> — class-legal damaging spells, tier 10/15, modeled property jewels.</li>
                    <li><strong>Artifacts</strong> — type, tier, stat/trick slots and Artifact Spell Slot.</li>
                    <li><strong>Relics</strong> — distinct relics matched to each slot’s damage stat.</li>
                    <li><strong>Perks &amp; Anointments</strong> — modeled specialization perks and up to five eligible Anointments.</li>
                    <li><strong>Cards &amp; Guilds</strong> — modeled unconditional card set effects (tier 3) and the matching Guild rank 50.</li>
                  </ul>
                </div>
              </div>
            )}

            {running && (
              <div className="opt-progress">
                <div className="opt-progress-head">
                  <strong><RefreshCw size={14} className="opt-spin" aria-hidden="true" /> Optimizing…</strong>
                  <span className="sim-pill">{progress?.pct ?? 0}%</span>
                </div>
                <div className="coverage-bar"><span style={{ width: `${progress?.pct ?? 0}%` }} /></div>
                <p className="sim-panel-note">{progress?.phase ?? 'Working'} {progress?.detail ? `— ${progress.detail}` : ''}</p>
                <p className="sim-panel-note">Searches are deterministic; the browser stays responsive because evaluation and search run in a Web Worker. You can cancel at any time.</p>
              </div>
            )}

            {error && (
              <div className="opt-error" role="alert">
                <strong>Optimizer error:</strong> {error}
              </div>
            )}

            {result && view && (
              <>
                <div className="sim-stats">
                  <div className="sim-stat">
                    <span className="label">Expected damage · {sim.horizon} turns</span>
                    <span className="value">{formatDamage(view.metrics.expectedDamage)}</span>
                    <span className="hint">
                      starting {formatDamage(baseline?.expectedDamage ?? 0)} ({pctDelta(view.metrics.expectedDamage, baseline?.expectedDamage ?? 0)}) · range {formatDamage(view.metrics.worstDamage)}–{formatDamage(view.metrics.bestDamage)}
                    </span>
                  </div>
                  <div className="sim-stat">
                    <span className="label">Time to kill</span>
                    <span className="value">{view.metrics.ttkTurns != null ? `${view.metrics.ttkTurns} turn${view.metrics.ttkTurns === 1 ? '' : 's'}` : 'Not in horizon'}</span>
                    <span className="hint">starting {baseline?.ttkTurns != null ? `${baseline.ttkTurns} turn${baseline.ttkTurns === 1 ? '' : 's'}` : `>${sim.horizon} turns`}</span>
                  </div>
                  <div className="sim-stat">
                    <span className="label">Survivability</span>
                    <span className="value">{view.metrics.survivabilityPct}%</span>
                    <span className="hint">team HP left · starting {baseline?.survivabilityPct ?? '—'}%</span>
                  </div>
                  <div className="sim-stat">
                    <span className="label">Consistency</span>
                    <span className="value">{view.metrics.consistencyPct}%</span>
                    <span className="hint">worst-case floor vs expected</span>
                  </div>
                  <div className="sim-stat">
                    <span className="label">Modeled coverage</span>
                    <span className="value">{view.metrics.coveragePct}%</span>
                    <span className="hint">starting {baseline?.coveragePct ?? '—'}% · {result.judged} candidates evaluated</span>
                  </div>
                  <div className="sim-stat">
                    <span className="label">Score</span>
                    <span className="value">{Number(view.score).toLocaleString('en-US', { maximumFractionDigits: 1 })}</span>
                    <span className="hint">spec: {result.chosenSpecName ?? 'Any'} · {result.evaluatedCreatures} creatures scored · {(result.elapsedMs / 1000).toFixed(1)}s</span>
                  </div>
                </div>

                <div className="opt-actions-row">
                  <button type="button" className="btn btn-primary" onClick={() => saveCopy(view)}><Save size={14} /> Save as new build</button>
                  <button type="button" className="btn" onClick={() => copyJson(view)}><Download size={14} /> Export JSON</button>
                  <Link to={`/build/${build.id}/numbers`} className="btn"><BarChart3 size={14} /> Numbers for current build</Link>
                </div>

                <section className="sim-panel opt-why">
                  <h2>Why this wins — {view.label}</h2>
                  <ul className="opt-changes">
                    {view.changes.map((c, i) => <li key={i}>{c}</li>)}
                  </ul>
                  {result.notes.length > 0 && (
                    <ul className="sim-cov-list">{result.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
                  )}
                  {view.breakdown && view.breakdown.length > 0 && (
                    <>
                      <h3>Per-effect contribution</h3>
                      <div className="numbers-breakdown">
                        {view.breakdown.slice(0, 10).map((b) => (
                          <div className="sim-bar-row" key={b.source}>
                            <span className="sim-bar-label" title={b.source}>{b.source}</span>
                            <span className="sim-bar-track"><span className="sim-bar-fill" style={{ width: `${Math.max(1, b.pct)}%` }} /></span>
                            <span className="sim-bar-val">{formatDamage(b.amount)} · {b.pct}%</span>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                  {view.build.party.some((s) => s.creatureId) && (
                    <>
                      <h3>Resulting party</h3>
                      <div className="sim-table-wrap">
                        <table className="sim-table">
                          <thead><tr><th>Slot</th><th>Primary + fusion</th><th>Artifact</th><th>Trait slot</th><th>Spell Gems</th></tr></thead>
                          <tbody>
                            {view.build.party.filter((s) => s.creatureId).map((s, i) => {
                              const p = index.creatureById.get(s.creatureId!);
                              const f = s.fusionId ? index.creatureById.get(s.fusionId) : null;
                              const at = s.artifactTraitId ? index.traitById.get(s.artifactTraitId) : null;
                              return (
                                <tr key={i}>
                                  <td className="num">{i + 1}</td>
                                  <td><strong>{p?.name ?? '?'}</strong>{f ? <> + {f.name}</> : <span className="sim-muted"> (no fusion)</span>}</td>
                                  <td>{s.artifact.typeId ? `${index.artifactTypeById.get(s.artifact.typeId)?.name ?? s.artifact.typeId} T${s.artifact.tier}${s.artifact.extraUpgrade ? '+' : ''}` : '—'}</td>
                                  <td>{at?.name ?? '—'}{s.nether?.enabled && (s.nether.traitIds || []).some(Boolean) ? ` · Nether: ${(s.nether.traitIds || []).filter(Boolean).map((tid) => index.traitById.get(tid!)?.name ?? tid).join(', ')}` : ''}</td>
                                  <td>{s.gems.filter((g) => g.spellId).map((g) => index.spellById.get(g.spellId!)?.name ?? g.spellId).join(', ') || '—'}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                      <p className="sim-panel-note" style={{ marginTop: 5 }}>
                        Anointments: {view.build.anointments.map((pid) => index.perkById.get(pid)?.name ?? pid).join(', ') || 'none'} ·
                        Relics: {view.build.relics.filter((r) => r.relicId).map((r) => `${index.relicById.get(r.relicId!)?.name ?? r.relicId} (rank ${r.rank})`).join(', ') || 'none'} ·
                        Cards: {Object.keys(view.build.cardTargets).length} sets · Guilds: {Object.entries(view.build.guildTargets).filter(([, v]) => v > 0).map(([g, r]) => `${data.reference.guilds.find((x) => x.id === g)?.name ?? g} rank ${r}`).join(', ') || 'none'}
                      </p>
                    </>
                  )}
                  {view.log && view.log.length > 0 && (
                    <details className="sim-details" style={{ marginTop: 8 }}>
                      <summary>Simulated turn log ({view.log.length} lines)</summary>
                      <pre className="sim-log">{view.log.join('\n')}</pre>
                    </details>
                  )}
                </section>

                <section className="sim-panel" style={{ marginTop: 10 }}>
                  <h2>Ranked alternatives &amp; Pareto trade-offs</h2>
                  <p className="sim-panel-note">Top results by your weighted score. <span className="sim-pill is-good">Pareto</span> marks candidates not dominated on damage, time-to-kill, survivability, consistency and speed.</p>
                  <div className="sim-table-wrap">
                    <table className="sim-table opt-alts">
                      <thead>
                        <tr><th>#</th><th>Candidate</th><th className="num">Score</th><th className="num">Damage</th><th className="num">TTK</th><th className="num">Survive</th><th className="num">Consist.</th><th className="num">Coverage</th><th /></tr>
                      </thead>
                      <tbody>
                        {rows.map((r, idx) => (
                          <tr key={`${r.rank}-${idx}-${r.label}`} className={r === view ? 'is-selected' : ''}>
                            <td className="num">{idx + 1}</td>
                            <td>
                              {frontier.has(r) && <span className="sim-pill is-good">Pareto</span>}{' '}
                              <strong>{r.label}</strong>
                              <div className="sim-muted">{r.changes.slice(0, 2).join(' · ')}</div>
                            </td>
                            <td className="num">{Number(r.score).toLocaleString('en-US', { maximumFractionDigits: 1 })}</td>
                            <td className="num">{formatDamage(r.metrics.expectedDamage)}</td>
                            <td className="num">{r.metrics.ttkTurns != null ? `${r.metrics.ttkTurns}t` : '—'}</td>
                            <td className="num">{r.metrics.survivabilityPct}%</td>
                            <td className="num">{r.metrics.consistencyPct}%</td>
                            <td className="num">{r.metrics.coveragePct}%</td>
                            <td>
                              <button type="button" className={`btn btn-sm${r === view ? ' btn-primary' : ''}`} onClick={() => setSelected(r)}>
                                {r === view ? 'Viewing' : 'Inspect'}
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {result.alternatives.length === 0 && <p className="sim-panel-note">The optimizer found no other distinct candidate inside the time budget; try a longer budget or enable more moves.</p>}
                </section>

                <details className="sim-details">
                  <summary><Info size={13} style={{ verticalAlign: '-2px', marginRight: 5 }} />Coverage &amp; assumptions for the selected candidate ({result.coverage.pct}%)</summary>
                  <p className="sim-panel-note" style={{ marginTop: 6 }}>
                    Unmodeled effects in this build: {result.coverage.ignored.length ? result.coverage.ignored.join(', ') : 'none'}.
                    The full assumptions list is on the Numbers tab and in the Playbook formulas reference.
                  </p>
                  <ul className="sim-cov-list">
                    {result.coverage.entries.filter((x) => x.modeled).map((x, i) => <li key={i}><strong>{x.name}</strong> — {x.rules.join('; ')}</li>)}
                  </ul>
                </details>

                <div className="opt-notes">
                  <Info size={14} aria-hidden="true" />
                  <p>
                    Suggestions are never applied automatically. “Save as new build” creates a separate copy in My builds; the build you started from stays unchanged.
                    Validated legal: Artifact tiers, gem classes, Anointment caps, trait duplicates and Relic uniqueness are respected.
                  </p>
                </div>
              </>
            )}
          </main>
        </div>
      </div>
      {notice && <div className="toast" role="status"><CheckCircle2 size={14} aria-hidden="true" /> {notice}</div>}
    </div>
  );
}

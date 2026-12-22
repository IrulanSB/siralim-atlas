import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle, ArrowUpRight, CheckCircle2, ChevronDown, ChevronUp, Copy, Crown, Dna, Download, Flame,
  Gem, GitMerge, Hammer, Info, Landmark, Layers, Loader2, Play, Save, Scale, Shield, Sparkles, Star,
  Swords, Target, Users,
} from 'lucide-react';
import { useAppData } from '../../../lib/data';
import { useBuilds } from '../../../lib/store';
import { evaluateBuild, formatDamage } from '../../../lib/sim/evaluate';
import { ATLAS_STAGE_META } from '../../../lib/atlasGuides';
import { GEAR_POLICIES, PARTNER_POOL_SCOPES, type OptimizerCandidateResultV2 } from '../../../lib/sim/optimizerTypes';
import type { AppData, Build, DataIndexes } from '../../../lib/types';
import {
  evaluateMadeBuildComparison, madeBuildOptions, type MadeBenchmarkComparison, type MadeBuildComparison,
  type MadeBuildOption,
} from '../../../lib/sim/optimizerCompare';
import { buildTeamProfile } from '../../../lib/advisor/profile';
import { measuredAdviceFromOptimize } from '../../../lib/advisor/measured';
import type { AdviceAction } from '../../../lib/advisor/types';
import { CreatureSprite } from '../../../components/ui';
import { Accordion, Chip, Panel } from '../../../components/obsidian';
import {
  benchmarkWeightShare, CHANGE_PREVIEW_ROWS, conciseChangeLine, fmtInt, fmtPct, fmtScore, fusionPolicyLabel,
  gearCapsSummary, paretoSet, parseChangeRows, pctDelta, replayBenchmarkSpec,
  type ChangeArea, type ChangeRow, type ReplayBenchmark, type ResultSnapshot,
} from './optimizeUi';

export interface OptimizeResultPanelProps {
  snapshot: ResultSnapshot;
  view: OptimizerCandidateResultV2;
  stale: boolean;
  running: boolean;
  pins: Set<string>;
  onSelect: (candidate: OptimizerCandidateResultV2 | null) => void;
  onRunAgain: () => void;
  onSave: (candidate: OptimizerCandidateResultV2) => void;
  onExport: (candidate: OptimizerCandidateResultV2) => void;
  onCopyJson: (candidate: OptimizerCandidateResultV2) => void;
  onSaveAndCompare: (candidate: OptimizerCandidateResultV2, made: MadeBuildOption) => void;
  onTogglePin: (sig: string) => void;
  onOpenPool: (tab: 'pool' | 'constraints' | 'locks') => void;
  onRequestReplay: (benchmark: ReplayBenchmark, candidate: OptimizerCandidateResultV2) => void;
  replayBusy: { benchmark: ReplayBenchmark; signature: string } | null;
}

/* -------------------------------------------------------------------------- */
/* Motion-aware count-up                                                       */
/* -------------------------------------------------------------------------- */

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

/** Counts up to `target` on mount/target change; a new `pulse` replays from 0. */
function useCountUp(target: number, pulse: number, durationMs = 900): number {
  const reduced = usePrefersReducedMotion();
  const safeTarget = Number.isFinite(target) ? target : 0;
  const [value, setValue] = useState<number>(() => (reduced ? safeTarget : 0));
  const settledRef = useRef<number>(reduced ? safeTarget : 0);
  const lastPulseRef = useRef<number>(pulse);

  useEffect(() => {
    if (reduced) {
      settledRef.current = safeTarget;
      lastPulseRef.current = pulse;
      setValue(safeTarget);
      return undefined;
    }
    const pulseChanged = lastPulseRef.current !== pulse;
    lastPulseRef.current = pulse;
    const from = pulseChanged ? 0 : settledRef.current;
    if (from === safeTarget || typeof requestAnimationFrame !== 'function') {
      settledRef.current = safeTarget;
      setValue(safeTarget);
      return undefined;
    }
    let raf = 0;
    const start = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const tick = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / durationMs));
      if (t >= 1) {
        settledRef.current = safeTarget;
        setValue(safeTarget);
        return;
      }
      const eased = 1 - (1 - t) ** 3;
      setValue(from + (safeTarget - from) * eased);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [safeTarget, pulse, reduced, durationMs]);

  return reduced ? safeTarget : value;
}

/* -------------------------------------------------------------------------- */
/* Small shared pieces                                                         */
/* -------------------------------------------------------------------------- */

function TierPill({ tier }: { tier: string }) {
  const cls = tier === 'exact' ? 'is-good' : tier === 'approx' ? 'is-warn' : 'is-bad';
  return <span className={`sim-pill opt-tier-pill ${cls}`}>{tier}</span>;
}

function BenchValueDelta({ value, baseline, kind }: { value: number; baseline: number; kind: 'pct' | 'pts' | 'turns' }) {
  if (kind === 'turns') {
    if (value === baseline) return null;
    const diff = baseline - value;
    return <span className="opt-delta is-better">{diff > 0 ? `${diff} turn${diff === 1 ? '' : 's'} faster` : `${-diff} turn${-diff === 1 ? '' : 's'} slower`}</span>;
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

function turnLabel(n: number): string {
  return `${n} turn${n === 1 ? '' : 's'}`;
}

function ScoreShareRing({ pct, tone, label }: { pct: number; tone: 'gold' | 'violet'; label: string }) {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(pct) ? pct : 0));
  const radius = 25;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - clamped / 100);
  const rounded = Math.round(clamped * 10) / 10;
  return (
    <span
      className={`opt-share-ring is-${tone}`}
      role="img"
      aria-label={`${label}: ${fmtPct(rounded)}% of scoring weight`}
      title={`${label} components carry ${fmtPct(rounded)}% of this snapshot's scoring weight`}
    >
      <svg viewBox="0 0 64 64" width="66" height="66" aria-hidden="true" focusable="false">
        <circle className="opt-share-track" cx="32" cy="32" r={radius} />
        <circle
          className="opt-share-fill"
          cx="32"
          cy="32"
          r={radius}
          strokeDasharray={`${circumference} ${circumference}`}
          strokeDashoffset={offset}
        />
      </svg>
      <span className="opt-share-label" aria-hidden="true"><strong>{fmtPct(rounded)}%</strong><em>of weight</em></span>
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/* Result header                                                               */
/* -------------------------------------------------------------------------- */

function ResultHeader({
  snapshot, view, stale, madeOptions, made, madeKey, onMadeChange, pins, onTogglePin, onSave, onExport, onCopyJson,
  onSaveAndCompare,
}: {
  snapshot: ResultSnapshot;
  view: OptimizerCandidateResultV2;
  stale: boolean;
  madeOptions: MadeBuildOption[];
  made: MadeBuildOption | null;
  madeKey: string;
  onMadeChange: (key: string) => void;
  pins: Set<string>;
  onTogglePin: (sig: string) => void;
  onSave: (candidate: OptimizerCandidateResultV2) => void;
  onExport: (candidate: OptimizerCandidateResultV2) => void;
  onCopyJson: (candidate: OptimizerCandidateResultV2) => void;
  onSaveAndCompare: (candidate: OptimizerCandidateResultV2, made: MadeBuildOption) => void;
}) {
  const { result, request } = snapshot;
  const [exportOpen, setExportOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const isPinned = pins.has(view.signature);
  const policyLabel = fusionPolicyLabel(snapshot.fusionPolicy ?? result.fusionPolicy ?? request.fusionPolicy);
  const gearLabel = GEAR_POLICIES.find((p) => p.id === (result.gearPolicy ?? request.gearPolicy))?.label ?? 'Optimize freely';
  const rawChanges = view.changes.filter((c) => c.trim().length > 0 && !/^Fusions:\s*$/i.test(c.trim()));
  const isNoChange = rawChanges.length === 0 || rawChanges.every((c) => /^No changes\b/i.test(c.trim()));

  useEffect(() => {
    if (!exportOpen) return undefined;
    const onDown = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setExportOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setExportOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [exportOpen]);

  return (
    <Panel as="section" className="opt-result-head" tone="gold" aria-label="Optimizer results">
      <div className="opt-head-top">
        <div className="opt-head-titles">
          <div className="opt-head-heading">
            <h2 className="opt-head-title">Results</h2>
            <Chip tone="gold" className="opt-dual-chip" icon={<Swords size={12} aria-hidden="true" />}>
              Training Dummy + Enemy attack
            </Chip>
          </div>
          <div className="opt-head-chips">
            <Chip>Pool · {snapshot.poolLabel ?? '—'}</Chip>
            <Chip>Fusion · {policyLabel}</Chip>
            <Chip>Gear · {gearLabel}</Chip>
            {request.acquisition.hardMaxRd != null && <Chip tone="info">Hard RD ≤ {request.acquisition.hardMaxRd}</Chip>}
            {request.acquisition.maxCost != null && <Chip tone="info">Cost cap ≤ {fmtInt(request.acquisition.maxCost)}</Chip>}
            <Chip>Spec · {result.chosenSpecName ?? 'Any'}</Chip>
            {result.stageId && <Chip tone="violet">Stage · {ATLAS_STAGE_META[result.stageId]?.label ?? result.stageId}</Chip>}
            {result.gearCaps && (
              <Chip tone="violet" title={gearCapsSummary(result.gearCaps)}>Gear caps active</Chip>
            )}
          </div>
        </div>
        <div className="opt-actions-row">
          <button type="button" className="btn btn-primary" onClick={() => onSave(view)}>
            <Save size={14} aria-hidden="true" /> {isNoChange ? 'Save separate build anyway' : 'Save as new build'}
          </button>
          <button
            type="button"
            className="btn btn-gold"
            onClick={() => { if (made) onSaveAndCompare(view, made); }}
            disabled={!made}
            title={made ? `Save optimized copy and open Compare against ${made.label}` : 'Choose a made build to compare first'}
          >
            <Scale size={14} aria-hidden="true" /> Save &amp; Compare
          </button>
          <div className="opt-export-menu" ref={menuRef}>
            <button
              type="button"
              className="btn"
              aria-haspopup="menu"
              aria-expanded={exportOpen}
              onClick={() => setExportOpen((v) => !v)}
            >
              <Download size={14} aria-hidden="true" /> Export <ChevronDown size={12} aria-hidden="true" />
            </button>
            {exportOpen && (
              <div className="opt-export-pop" role="menu" aria-label="Export optimized copy">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => { setExportOpen(false); onExport(view); }}
                >
                  <Download size={13} aria-hidden="true" /> Download JSON file
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => { setExportOpen(false); onCopyJson(view); }}
                >
                  <Copy size={13} aria-hidden="true" /> Copy JSON
                </button>
              </div>
            )}
          </div>
          <button
            type="button"
            className={`btn opt-pin-toggle${isPinned ? ' btn-gold is-pinned' : ''}`}
            onClick={() => onTogglePin(view.signature)}
            aria-pressed={isPinned}
          >
            <Star size={14} fill={isPinned ? 'currentColor' : 'none'} aria-hidden="true" /> {isPinned ? 'Pinned' : 'Pin candidate'}
          </button>
        </div>
      </div>

      <div className="opt-head-foot">
        <label className="opt-made-select">
          <span className="opt-made-select-label">Compare against</span>
          <select
            className="obs-field obs-field-sm opt-made-select-input"
            aria-label="Made build to compare"
            value={made?.key ?? madeKey}
            onChange={(e) => onMadeChange(e.target.value)}
            disabled={madeOptions.length === 0}
          >
            {madeOptions.length === 0 && <option value="">No builds available</option>}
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
        <div className="opt-meta">
          <span><strong>Max effort</strong> full plan</span>
          <span><strong>{fmtInt(result.judged)}</strong> candidates evaluated</span>
          <span><strong>{fmtInt(result.evaluatedCreatures)}</strong> creatures scored</span>
          <span><strong>{fmtInt(result.poolSize ?? 0)}</strong> in pool{result.shortlistSize != null ? ` · ${result.shortlistSize} shortlist` : ''}</span>
          <span><strong>{result.enemyBenchmarkDefinition.creatures.length}</strong> real benchmark enemies</span>
          <span><strong>{(result.elapsedMs / 1000).toFixed(1)}s</strong> elapsed</span>
        </div>
      </div>
      {stale && (
        <p className="opt-actions-note">
          Result is stale — saving, exporting and Save &amp; Compare use the snapshot settings above, not the changed settings.
        </p>
      )}
    </Panel>
  );
}

/* -------------------------------------------------------------------------- */
/* Benchmark tiles                                                             */
/* -------------------------------------------------------------------------- */

function BenchmarkTiles({
  snapshot, view, horizonText, replayBusy, pulse, onReplay,
}: {
  snapshot: ResultSnapshot;
  view: OptimizerCandidateResultV2;
  horizonText: string;
  replayBusy: { benchmark: ReplayBenchmark; signature: string } | null;
  pulse: number;
  onReplay: (benchmark: ReplayBenchmark) => void;
}) {
  const { result } = snapshot;
  const baseline = result.baseline;
  const d = view.benchmarks.dummy.metrics;
  const e = view.benchmarks.enemy.metrics;
  const bd = baseline.benchmarks.dummy.metrics;
  const be = baseline.benchmarks.enemy.metrics;
  const dummyCount = useCountUp(d.expectedDamage, pulse);
  const enemyCount = useCountUp(e.survivabilityPct, pulse);
  const dummyShare = benchmarkWeightShare(view.scoreBreakdown, 'dummy');
  const enemyShare = benchmarkWeightShare(view.scoreBreakdown, 'enemy');
  const dummySpec = replayBenchmarkSpec('dummy');
  const enemySpec = replayBenchmarkSpec('enemy');
  const dummyOptionsReady = !!result.dummyBenchmarkOptions;
  const enemyOptionsReady = !!result.enemyBenchmarkOptions;
  const dummyBusy = replayBusy?.benchmark === 'dummy' && replayBusy.signature === view.signature;
  const enemyBusy = replayBusy?.benchmark === 'enemy' && replayBusy.signature === view.signature;

  return (
    <div className="opt-bench-grid">
      <section className="opt-bench-tile obs-tile obs-tone-gold is-dummy" aria-label="Training Dummy benchmark">
        <header className="opt-bench-head">
          <span className="opt-bench-icon" aria-hidden="true"><Target size={17} /></span>
          <div className="opt-bench-title">
            <span className="opt-bench-kicker">Training Dummy</span>
            <h3>Expected damage</h3>
          </div>
          <button
            type="button"
            className="btn btn-sm opt-replay-btn"
            onClick={() => onReplay('dummy')}
            disabled={!dummyOptionsReady || dummyBusy}
            aria-label={dummySpec.buttonAriaLabel}
            aria-busy={dummyBusy || undefined}
            title={!dummyOptionsReady
              ? 'Replay unavailable — benchmark settings are missing from this result snapshot.'
              : dummyBusy
                ? 'Computing full simulation trace…'
                : 'Run a full on-demand simulation for this candidate and open the Training Dummy battle replay.'}
          >
            {dummyBusy
              ? <Loader2 size={13} className="opt-spin" aria-hidden="true" />
              : <Play size={13} aria-hidden="true" />}
            {dummyBusy ? 'Simulating replay…' : 'Replay sim'}
          </button>
        </header>
        <div className="opt-bench-hero">
          <div className="opt-bench-main">
            <span className="opt-bench-value">{formatDamage(dummyCount)}</span>
            <span className="opt-bench-caption">{horizonText} · expected dummy damage</span>
            <span className="opt-bench-compare">
              current {formatDamage(bd.expectedDamage)} <BenchValueDelta value={d.expectedDamage} baseline={bd.expectedDamage} kind="pct" />
            </span>
          </div>
          <ScoreShareRing pct={dummyShare} tone="gold" label="Training Dummy" />
        </div>
        <dl className="opt-bench-subs">
          <div className="opt-bench-sub">
            <dt>TTK</dt>
            <dd>{d.ttkTurns != null ? turnLabel(d.ttkTurns) : `No kill in ${horizonText}`}</dd>
            <span className="opt-bench-sub-hint">
              current {bd.ttkTurns != null ? turnLabel(bd.ttkTurns) : 'no kill'}
              {d.ttkTurns != null && bd.ttkTurns != null && <BenchValueDelta value={d.ttkTurns} baseline={bd.ttkTurns} kind="turns" />}
            </span>
          </div>
          <div className="opt-bench-sub">
            <dt>Speed</dt>
            <dd>{d.speedScore.toFixed(1)}</dd>
            <span className="opt-bench-sub-hint">current {bd.speedScore.toFixed(1)} · party Speed + first actor</span>
          </div>
          <div className="opt-bench-sub">
            <dt>Consistency</dt>
            <dd>{fmtPct(d.consistencyPct)}%</dd>
            <span className="opt-bench-sub-hint">worst-case floor vs expected · current {fmtPct(bd.consistencyPct)}%</span>
          </div>
        </dl>
        <footer className="opt-bench-foot">
          Range {formatDamage(d.worstDamage)}–{formatDamage(d.bestDamage)}
        </footer>
      </section>

      <section className="opt-bench-tile obs-tile obs-tone-violet is-enemy" aria-label="Enemy attack benchmark">
        <header className="opt-bench-head">
          <span className="opt-bench-icon" aria-hidden="true"><Shield size={17} /></span>
          <div className="opt-bench-title">
            <span className="opt-bench-kicker">Enemy attack</span>
            <h3>Survivability</h3>
          </div>
          <button
            type="button"
            className="btn btn-sm opt-replay-btn"
            onClick={() => onReplay('enemy')}
            disabled={!enemyOptionsReady || enemyBusy}
            aria-label={enemySpec.buttonAriaLabel}
            aria-busy={enemyBusy || undefined}
            title={!enemyOptionsReady
              ? 'Replay unavailable — benchmark settings are missing from this result snapshot.'
              : enemyBusy
                ? 'Computing full simulation trace…'
                : 'Run a full on-demand simulation for this candidate and open the Enemy attack battle replay.'}
          >
            {enemyBusy
              ? <Loader2 size={13} className="opt-spin" aria-hidden="true" />
              : <Play size={13} aria-hidden="true" />}
            {enemyBusy ? 'Simulating replay…' : 'Replay sim'}
          </button>
        </header>
        <div className="opt-bench-hero">
          <div className="opt-bench-main">
            <span className="opt-bench-value">{fmtPct(enemyCount)}%</span>
            <span className="opt-bench-caption">{horizonText} · team HP left vs real enemies</span>
            <span className="opt-bench-compare">
              current {fmtPct(be.survivabilityPct)}% <BenchValueDelta value={e.survivabilityPct} baseline={be.survivabilityPct} kind="pts" />
            </span>
          </div>
          <ScoreShareRing pct={enemyShare} tone="violet" label="Enemy attack" />
        </div>
        <dl className="opt-bench-subs">
          <div className="opt-bench-sub">
            <dt>Control</dt>
            <dd>{e.controlQuality.toFixed(2)}</dd>
            <span className="opt-bench-sub-hint">
              {e.debuffsApplied} debuffs · {e.dodges} dodge{e.dodges === 1 ? '' : 's'} · {e.triggersFired} trigger{e.triggersFired === 1 ? '' : 's'}
            </span>
          </div>
          <div className="opt-bench-sub">
            <dt>Reliability</dt>
            <dd>{fmtPct(e.consistencyPct)}%</dd>
            <span className="opt-bench-sub-hint">worst/expected floor · current {fmtPct(be.consistencyPct)}%</span>
          </div>
          <div className="opt-bench-sub">
            <dt>{e.clearTurns != null ? 'Enemy TTK' : 'Enemy HP left'}</dt>
            <dd>{e.clearTurns != null ? turnLabel(e.clearTurns) : `${fmtPct(e.enemyHpRemainingPct)}%`}</dd>
            <span className="opt-bench-sub-hint">enemy dmg {formatDamage(e.expectedDamage)} · current {be.clearTurns != null ? turnLabel(be.clearTurns) : `${fmtPct(be.enemyHpRemainingPct)}%`}</span>
          </div>
        </dl>
        <footer className="opt-bench-foot">
          {e.deaths} death{e.deaths === 1 ? '' : 's'} · {fmtInt(e.damageTaken)} damage taken · {fmtInt(e.healingDone)} healed
        </footer>
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Resulting party                                                             */
/* -------------------------------------------------------------------------- */

function PartyLineup({
  build, index, data, filled, fused,
}: {
  build: Build;
  index: DataIndexes;
  data: AppData;
  filled: number;
  fused: number;
}) {
  const anointments = (build.anointments || []).map((pid) => index.perkById.get(pid)?.name ?? pid).filter(Boolean);
  const relicItems = (build.relics || []).filter((r) => !!r.relicId).map((r) => {
    const relicName = index.relicById.get(r.relicId!)?.name ?? r.relicId!;
    return `${relicName} (rank ${r.rank}${r.bearer != null ? `, slot ${r.bearer + 1}` : ''})`;
  });
  const cardEntries = Object.entries(build.cardTargets || {}).filter(([, v]) => v > 0);
  const guildEntries = Object.entries(build.guildTargets || {}).filter(([, v]) => v > 0);
  const cardText = cardEntries.length === 0
    ? 'None'
    : `${cardEntries.length} set${cardEntries.length === 1 ? '' : 's'} · ${cardEntries.map(([id, tier]) => `${index.cardById.get(id)?.family ?? id} T${tier}`).join(', ')}`;
  const guildText = guildEntries.length === 0
    ? 'None'
    : guildEntries.map(([id, rank]) => `${data.reference.guilds.find((g) => g.id === id)?.name ?? id} rank ${rank}`).join(', ');

  return (
    <Panel
      as="section"
      className="opt-block opt-party-panel"
      title="Resulting party"
      titleAs="h2"
      headActions={<span className="opt-panel-meta">{filled}/6 filled · {fused} fused</span>}
    >
      <div className="opt-party-grid">
        {build.party.map((slot, i) => {
          const p = slot.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
          const f = slot.fusionId ? index.creatureById.get(slot.fusionId) ?? null : null;
          const fusedTrait = f?.traitId ? index.traitById.get(f.traitId) ?? null : null;
          const fusedTraitName = fusedTrait?.name ?? f?.traitName ?? null;
          const fusedTraitText = fusedTrait?.text ?? null;
          const traitTooltip = fusedTraitName
            ? `${fusedTraitName}${fusedTraitText ? ` — ${fusedTraitText}` : ''}`
            : '';
          const artTypeName = slot.artifact?.typeId
            ? index.artifactTypeById.get(slot.artifact.typeId)?.name ?? slot.artifact.typeId
            : null;
          const artTier = slot.artifact?.tier ?? 0;
          const artExtra = slot.artifact?.extraUpgrade ? '+' : '';
          const artMods = [...(slot.artifact?.statSlots || []), ...(slot.artifact?.trickSlots || [])]
            .filter(Boolean).map((id) => index.artModById.get(id!)?.name ?? id);
          const artSpell = slot.artifact?.spellSlotId
            ? index.spellById.get(slot.artifact.spellSlotId)?.name ?? null
            : null;
          const artTitle = artTypeName
            ? `Artifact: ${artTypeName}${artTier ? ` T${artTier}${artExtra}` : ''}${artMods.length ? ` · ${artMods.join(', ')}` : ''}${artSpell ? ` · Spell: ${artSpell}` : ''}`
            : 'No artifact equipped';
          const gemList = (slot.gems || []).filter((g) => !!g.spellId)
            .map((g) => `${index.spellById.get(g.spellId!)?.name ?? g.spellId} T${g.tier}`);
          const gemTitle = gemList.length > 0 ? `Spell Gems: ${gemList.join(' · ')}` : 'No Spell Gems equipped';
          const artTrait = slot.artifactTraitId ? index.traitById.get(slot.artifactTraitId) ?? null : null;
          const artTraitTitle = artTrait
            ? `Artifact trait: ${artTrait.name}${artTrait.text ? ` — ${artTrait.text}` : ''}`
            : '';
          const empty = !p;
          return (
            <article
              key={slot.id || i}
              className={`opt-party-card${empty ? ' is-empty' : ''}${f ? ' is-fused' : ''}`}
            >
              <div className="opt-party-top">
                <span className="opt-party-slot">Slot {i + 1}</span>
                {empty ? (
                  <span className="opt-party-empty"><Users size={13} aria-hidden="true" /> Empty slot</span>
                ) : (
                  <span className="opt-party-sprites">
                    <span className="opt-party-primary" title={p.name}>
                      <CreatureSprite name={p.name} sprite={p.sprite} klass={p.klass} size="md" />
                    </span>
                    <span className={`opt-party-link${f ? '' : ' is-muted'}`} aria-hidden="true">＋</span>
                    {f ? (
                      <span className="opt-party-partner is-fused" title={`Fusion partner: ${f.name}`}>
                        <CreatureSprite name={f.name} sprite={f.sprite} klass={f.klass} size="xs" />
                      </span>
                    ) : (
                      <span className="opt-party-partner is-empty" title="No fusion partner" aria-hidden="true">—</span>
                    )}
                  </span>
                )}
              </div>
              {!empty && p ? (
                <>
                  <div className="opt-party-names">
                    <strong>{p.name}</strong>
                    {f
                      ? <span className="opt-party-plus">＋ {f.name}</span>
                      : <span className="opt-party-unfused">No fusion partner</span>}
                  </div>
                  {fusedTraitName ? (
                    <span className="opt-party-trait" title={traitTooltip}>
                      <Sparkles size={11} aria-hidden="true" />
                      <span><em>Fused trait</em> {fusedTraitName}</span>
                    </span>
                  ) : null}
                  <div className="opt-party-gear">
                    <span className="opt-party-gear-item" title={artTitle}>
                      <Hammer size={11} aria-hidden="true" />
                      <span>{artTypeName ? `${artTypeName}${artTier ? ` T${artTier}${artExtra}` : ''}` : 'No artifact'}</span>
                    </span>
                    <span className="opt-party-gear-item" title={gemTitle}>
                      <Gem size={11} aria-hidden="true" />
                      <span>{gemList.length > 0 ? `${gemList.length} gem${gemList.length === 1 ? '' : 's'}` : 'No gems'}</span>
                    </span>
                    {artTrait ? (
                      <span className="opt-party-gear-item is-trait" title={artTraitTitle}>
                        <Sparkles size={11} aria-hidden="true" />
                        <span>{artTrait.name}</span>
                      </span>
                    ) : null}
                  </div>
                </>
              ) : null}
            </article>
          );
        })}
      </div>
      <div className="opt-loadout">
        <div className="opt-loadout-item"><strong>Anointments ({anointments.length})</strong><span>{anointments.length > 0 ? anointments.join(' · ') : 'None'}</span></div>
        <div className="opt-loadout-item"><strong>Relics ({relicItems.length})</strong><span>{relicItems.length > 0 ? relicItems.join(' · ') : 'None'}</span></div>
        <div className="opt-loadout-item"><strong>Cards ({cardEntries.length})</strong><span>{cardText}</span></div>
        <div className="opt-loadout-item"><strong>Guilds ({guildEntries.length})</strong><span>{guildText}</span></div>
      </div>
    </Panel>
  );
}

/* -------------------------------------------------------------------------- */
/* Top changes                                                                 */
/* -------------------------------------------------------------------------- */

function ChangeIcon({ area }: { area: ChangeArea }) {
  switch (area) {
    case 'party': return <Users size={13} />;
    case 'fusions': return <GitMerge size={13} />;
    case 'spec': return <Sparkles size={13} />;
    case 'gems': return <Gem size={13} />;
    case 'nether-spells': return <Flame size={13} />;
    case 'artifacts': return <Hammer size={13} />;
    case 'traits': return <Dna size={13} />;
    case 'relics': return <Landmark size={13} />;
    case 'perks': return <Crown size={13} />;
    case 'anointments': return <Sparkles size={13} />;
    case 'cards': return <Layers size={13} />;
    case 'guilds': return <Landmark size={13} />;
    case 'no-changes': return <CheckCircle2 size={13} />;
    default: return <Info size={13} />;
  }
}

function ChangeRows({ rows }: { rows: ChangeRow[] }) {
  return (
    <ul className="opt-change-list">
      {rows.map((row, i) => (
        <li key={`${row.area}-${i}`} className={`opt-change-row is-${row.area}`}>
          <span className="opt-change-icon" aria-hidden="true"><ChangeIcon area={row.area} /></span>
          <span className="opt-change-text">
            <strong>{row.label}</strong>
            <span>{row.body}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function TopChangesPanel({
  rows, isNoChange,
}: {
  rows: ChangeRow[];
  isNoChange: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const preview = rows.slice(0, CHANGE_PREVIEW_ROWS);
  const extra = rows.slice(CHANGE_PREVIEW_ROWS);
  return (
    <Panel
      as="section"
      className="opt-block opt-changes-panel"
      title="Top changes"
      titleAs="h2"
      headActions={(
        <span className="opt-panel-meta">
          {isNoChange ? 'No change needed' : `${rows.length} change${rows.length === 1 ? '' : 's'}`}
        </span>
      )}
    >
      <ChangeRows rows={preview} />
      {expanded && extra.length > 0 && (
        <div className="opt-change-more obs-enter">
          <ChangeRows rows={extra} />
        </div>
      )}
      {rows.length > CHANGE_PREVIEW_ROWS && (
        <div className="opt-expand-row">
          <button
            type="button"
            className="btn btn-sm btn-ghost opt-expand-btn"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? <ChevronUp size={13} aria-hidden="true" /> : <ChevronDown size={13} aria-hidden="true" />}
            {expanded ? 'Show fewer changes' : `Show all ${rows.length} changes`}
          </button>
        </div>
      )}
    </Panel>
  );
}

/* -------------------------------------------------------------------------- */
/* Alternatives                                                                */
/* -------------------------------------------------------------------------- */

const ALTS_PREVIEW = 3;

function AlternativesPanel({
  rows, frontier, view, pins, made, onSelect, onTogglePin, onSave, onExport, onSaveAndCompare,
  baselineDummyText, baselineEnemyText, baselineCoveragePct, hasAlternatives,
}: {
  rows: OptimizerCandidateResultV2[];
  frontier: Set<OptimizerCandidateResultV2>;
  view: OptimizerCandidateResultV2;
  pins: Set<string>;
  made: MadeBuildOption | null;
  onSelect: (candidate: OptimizerCandidateResultV2 | null) => void;
  onTogglePin: (sig: string) => void;
  onSave: (candidate: OptimizerCandidateResultV2) => void;
  onExport: (candidate: OptimizerCandidateResultV2) => void;
  onSaveAndCompare: (candidate: OptimizerCandidateResultV2, made: MadeBuildOption) => void;
  baselineDummyText: string;
  baselineEnemyText: string;
  baselineCoveragePct: number;
  hasAlternatives: boolean;
}) {
  const [altsExpanded, setAltsExpanded] = useState(false);
  const visibleRows = altsExpanded ? rows : rows.slice(0, ALTS_PREVIEW);
  return (
    <Panel
      as="section"
      className="opt-block opt-alts-panel"
      title="Alternatives"
      titleAs="h2"
      headActions={(
        <span className="opt-panel-meta">
          {rows.length} ranked · top {Math.min(ALTS_PREVIEW, rows.length)} shown
        </span>
      )}
    >
      <p className="opt-block-sub">
        Ranked by weighted dual-benchmark score. <span className="opt-pareto-key"><i aria-hidden="true" />Pareto</span> marks
        candidates not dominated on dummy damage/TTK/Speed and enemy survival/control/reliability.
      </p>
      <div className="opt-baseline-line">
        <span className="obs-pill">Baseline</span>
        <strong>Starting build</strong>
        <span>dummy {baselineDummyText} · enemy {baselineEnemyText}% HP · coverage {fmtPct(baselineCoveragePct)}%</span>
      </div>
      <div className={`opt-alt-grid${altsExpanded ? ' is-expanded' : ''}`}>
        {visibleRows.map((r, idx) => {
          const selected = r === view;
          const pinned = pins.has(r.signature);
          const rD = r.benchmarks.dummy.metrics;
          const rE = r.benchmarks.enemy.metrics;
          return (
            <article
              key={`${r.rank}-${r.signature}`}
              className={`opt-alt-card${selected ? ' is-selected' : ''}${pinned ? ' is-pinned' : ''}${frontier.has(r) ? ' is-pareto' : ''}`}
            >
              <button
                type="button"
                className="opt-alt-select"
                onClick={() => onSelect(r)}
                aria-pressed={selected}
                aria-label={`View candidate ${idx + 1}: score ${fmtScore(r.score)}, dummy ${formatDamage(rD.expectedDamage)}, enemy ${fmtPct(rE.survivabilityPct)}% HP`}
              >
                <span className="opt-alt-top">
                  <span className="opt-alt-rank">#{idx + 1}</span>
                  <span className="opt-alt-pills">
                    {frontier.has(r) && <Chip tone="success" className="opt-mini-chip">Pareto</Chip>}
                    {pinned && <Chip tone="gold" className="opt-mini-chip">Pinned</Chip>}
                    {selected && <span className="opt-alt-viewing">Viewing</span>}
                  </span>
                </span>
                <span className="opt-alt-label">{r.label}</span>
                <span className="opt-alt-change">{conciseChangeLine(r.changes)}</span>
                <span className="opt-alt-metrics">
                  <span className="opt-alt-metric"><em>Score</em><strong>{fmtScore(r.score)}</strong></span>
                  <span className="opt-alt-metric"><em>Dummy dmg</em><strong>{formatDamage(rD.expectedDamage)}</strong></span>
                  <span className="opt-alt-metric"><em>Enemy HP</em><strong>{fmtPct(rE.survivabilityPct)}%</strong></span>
                </span>
                {selected && (
                  <span className="opt-alt-detail">
                    TTK {rD.ttkTurns != null ? `${rD.ttkTurns}t` : '—'} · control {rE.controlQuality.toFixed(2)} · coverage {r.coverageTiers.exact}/{r.coverageTiers.approx}/{r.coverageTiers.unmodeled}
                  </span>
                )}
              </button>
              <div className="opt-alt-actions">
                <button
                  type="button"
                  className={`btn btn-sm opt-row-icon opt-pin-btn${pinned ? ' is-pinned' : ''}`}
                  aria-label={pinned ? `Unpin candidate ${idx + 1}` : `Pin candidate ${idx + 1}`}
                  aria-pressed={pinned}
                  title={pinned ? 'Unpin candidate' : 'Pin candidate'}
                  onClick={() => onTogglePin(r.signature)}
                >
                  <Star size={12} fill={pinned ? 'currentColor' : 'none'} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="btn btn-sm opt-row-icon"
                  aria-label={`Save candidate ${idx + 1} as new build`}
                  title="Save copy"
                  onClick={() => onSave(r)}
                >
                  <Save size={12} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="btn btn-sm opt-row-icon"
                  aria-label={`Export candidate ${idx + 1} JSON`}
                  title="Export JSON"
                  onClick={() => onExport(r)}
                >
                  <Download size={12} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="btn btn-sm opt-row-icon"
                  aria-label={`Save and compare candidate ${idx + 1}`}
                  title="Save & Compare"
                  onClick={() => { if (made) onSaveAndCompare(r, made); }}
                  disabled={!made}
                >
                  <Scale size={12} aria-hidden="true" />
                </button>
              </div>
            </article>
          );
        })}
      </div>
      {rows.length > ALTS_PREVIEW && (
        <div className="opt-expand-row">
          <button
            type="button"
            className="btn btn-sm opt-expand-btn"
            aria-expanded={altsExpanded}
            onClick={() => setAltsExpanded((v) => !v)}
          >
            {altsExpanded ? <ChevronUp size={13} aria-hidden="true" /> : <ChevronDown size={13} aria-hidden="true" />}
            {altsExpanded ? `Show top ${ALTS_PREVIEW} candidates` : `Show all ${rows.length} candidates`}
          </button>
        </div>
      )}
      {!hasAlternatives && (
        <p className="sim-panel-note">
          No other distinct candidate was found by the full search — enable more move groups or widen the pool for more alternatives.
        </p>
      )}
    </Panel>
  );
}

/* -------------------------------------------------------------------------- */
/* Made-build comparison                                                       */
/* -------------------------------------------------------------------------- */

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
            <tr><th>Metric</th><th className="num">Optimized</th><th className="num">Made</th><th className="num">Δ made vs optimized</th></tr>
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

function MadeComparePanel({
  view, made, madeComparison, onSaveAndCompare,
}: {
  view: OptimizerCandidateResultV2;
  made: MadeBuildOption | null;
  madeComparison: MadeBuildComparison | null;
  onSaveAndCompare: (candidate: OptimizerCandidateResultV2, made: MadeBuildOption) => void;
}) {
  return (
    <Panel
      as="section"
      className="opt-block opt-made-panel"
      title="Optimized vs made build"
      titleAs="h2"
      headActions={<span className="opt-panel-meta">Raw Compare metrics</span>}
    >
      <p className="opt-block-sub">
        Same snapshot dummy + enemy benchmarks; optimizer weights are not applied to made builds. Deltas are the made build
        relative to the optimized copy.
      </p>
      {made ? (
        <p className="opt-made-target sim-panel-note">
          Comparing optimized <strong>#{view.rank} {view.label}</strong> against <strong>{made.label}</strong> — {made.subtitle}.
          {made.sharedRecordId ? ' Approved shared build.' : ''}
        </p>
      ) : (
        <p className="sim-panel-note">Choose a made build above to compare raw metrics.</p>
      )}
      {made && madeComparison ? (
        <>
          <div className={`opt-made-verdict is-${madeComparison.verdict.winner}`} role="status">
            {madeComparison.verdict.winner === 'candidate'
              ? <CheckCircle2 size={14} aria-hidden="true" />
              : madeComparison.verdict.winner === 'made'
                ? <AlertTriangle size={14} aria-hidden="true" />
                : <Info size={14} aria-hidden="true" />}
            <span><strong>Verdict:</strong> {madeComparison.verdict.text}</span>
            <span className="sim-muted">Leads {madeComparison.verdict.candidateLeads}–{madeComparison.verdict.madeLeads} · {madeComparison.verdict.ties} tied</span>
          </div>
          <div className="opt-made-grid">
            <MadeBenchmarkTable bench={madeComparison.dummy} />
            <MadeBenchmarkTable bench={madeComparison.enemy} />
          </div>
          <div className="opt-made-actions">
            <button type="button" className="btn btn-sm btn-gold" onClick={() => onSaveAndCompare(view, made)}>
              <Scale size={13} aria-hidden="true" /> Save optimized copy &amp; open full Compare
            </button>
            <span className="sim-muted">
              Saves a separate optimized build, then opens Compare with this optimized copy + {made.label} under snapshot
              enemy-benchmark settings.
            </span>
          </div>
        </>
      ) : null}
    </Panel>
  );
}

/* -------------------------------------------------------------------------- */
/* Next steps                                                                  */
/* -------------------------------------------------------------------------- */

function renderStepAction(
  action: Extract<AdviceAction, { kind: 'navigate' }>,
  buildId: string,
  openCoverage: () => void,
) {
  const cls = 'btn btn-sm btn-ghost opt-step-link';
  if (action.target === 'workbench') {
    return (
      <Link key={action.id} to={`/build/${buildId}`} state={{ openAdvisor: true }} className={cls}>
        {action.label}<ArrowUpRight size={12} aria-hidden="true" />
      </Link>
    );
  }
  if (action.target === 'numbers') {
    return (
      <Link key={action.id} to={`/build/${buildId}/numbers`} className={cls}>
        {action.label}<ArrowUpRight size={12} aria-hidden="true" />
      </Link>
    );
  }
  if (action.target === 'coverage') {
    return (
      <button key={action.id} type="button" className={cls} onClick={openCoverage}>
        {action.label}
      </button>
    );
  }
  return null;
}

function NextStepsStrip({
  view, measuredNext, buildId, isNoChange, onOpenCoverage,
}: {
  view: OptimizerCandidateResultV2;
  measuredNext: ReturnType<typeof measuredAdviceFromOptimize>;
  buildId: string;
  isNoChange: boolean;
  onOpenCoverage: () => void;
}) {
  return (
    <Panel as="section" className="opt-next-steps" tone="gold" aria-label="Optimizer next steps">
      <div className="opt-next-head">
        <div className="opt-next-title">
          <span className="obs-kicker">Next steps</span>
          <p className="opt-next-sub">Candidate flags + measured snapshot notes (no extra simulation); coverage is never scored.</p>
        </div>
        <div className="opt-next-links">
          <Link to={`/build/${buildId}`} state={{ openAdvisor: true }} className="btn btn-sm btn-gold">Open Advisor</Link>
          <Link to={`/build/${buildId}/numbers`} className="btn btn-sm btn-ghost">Numbers</Link>
          <button type="button" className="btn btn-sm btn-ghost" onClick={onOpenCoverage}>Coverage details</button>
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
          {view.unmodeledPicks.length > 0 && (
            <span><strong>Unmodeled:</strong> {view.unmodeledPicks.slice(0, 3).join(', ')}{view.unmodeledPicks.length > 3 ? ` +${view.unmodeledPicks.length - 3}` : ''}</span>
          )}
          {view.inertPicks.length > 0 && (
            <span><strong>Inert:</strong> {view.inertPicks.slice(0, 3).join(', ')}{view.inertPicks.length > 3 ? ` +${view.inertPicks.length - 3}` : ''}</span>
          )}
          {view.approxPicks.length > 0 && (
            <span><strong>Approx:</strong> {view.approxPicks.slice(0, 3).join(', ')}{view.approxPicks.length > 3 ? ` +${view.approxPicks.length - 3}` : ''}</span>
          )}
        </p>
      )}
      {measuredNext.length === 0 ? (
        <p className="opt-next-measured-empty">
          <CheckCircle2 size={12} aria-hidden="true" /> No measured red flags from this candidate&apos;s benchmark snapshot.
        </p>
      ) : (
        <ul className="opt-next-measured">
          {measuredNext.map((item) => (
            <li key={item.id} className={`is-${item.priority}`} data-measured-id={item.id}>
              <div className="opt-step-main">
                <div className="opt-step-head">
                  <strong>{item.title}</strong>
                  <span className="sim-pill is-gold">Measured</span>
                </div>
                <p>{item.reason}</p>
                {item.evidence.benchmark && (
                  <span className="opt-next-measured-bench" title={item.evidence.benchmark.settings}>
                    {item.evidence.benchmark.name}
                  </span>
                )}
              </div>
              <div className="opt-step-actions">
                {item.actions
                  .filter((a): a is Extract<AdviceAction, { kind: 'navigate' }> => a.kind === 'navigate')
                  .slice(0, 2)
                  .map((action) => renderStepAction(action, buildId, onOpenCoverage))}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

/* -------------------------------------------------------------------------- */
/* Result panel                                                                */
/* -------------------------------------------------------------------------- */

export function OptimizeResultPanel({
  snapshot, view, stale, running, pins, onSelect, onRunAgain, onSave, onExport, onCopyJson, onSaveAndCompare,
  onTogglePin, onOpenPool, onRequestReplay, replayBusy,
}: OptimizeResultPanelProps) {
  const { data, index } = useAppData();
  const { builds } = useBuilds();
  const { result, request } = snapshot;
  const baseline = result.baseline;
  const snapSim = request.sim;
  const horizon = snapSim.horizon;
  const horizonText = `${horizon} turn${horizon === 1 ? '' : 's'}`;
  const snapshotPolicy = snapshot.fusionPolicy ?? result.fusionPolicy ?? request.fusionPolicy ?? 'prefer';
  const policyLabel = fusionPolicyLabel(snapshotPolicy);
  const gearLabel = GEAR_POLICIES.find((p) => p.id === (result.gearPolicy ?? request.gearPolicy))?.label ?? 'Optimize freely';

  const [madeKey, setMadeKey] = useState<string>('');
  const [pulse, setPulse] = useState(0);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const detailsRef = useRef<HTMLDetailsElement>(null);

  const rows = useMemo(() => [result.best, ...result.alternatives] as OptimizerCandidateResultV2[], [result]);
  const frontier = useMemo(() => paretoSet(rows), [rows]);
  const madeOptions = useMemo(() => madeBuildOptions(request.build, builds, data), [request.build, builds, data]);
  useEffect(() => {
    if (!madeOptions.some((o) => o.key === madeKey)) setMadeKey(madeOptions[0]?.key ?? '');
  }, [madeOptions, madeKey]);
  useEffect(() => {
    // Default the made-build choice to Original whenever a new result snapshot arrives.
    setMadeKey(madeBuildOptions(request.build, builds, data)[0]?.key ?? '');
    setPulse(0);
    setDetailsOpen(false);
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

  const advisorProfile = useMemo(() => buildTeamProfile(view.build, data, index), [view.build, data, index]);
  const measuredNext = useMemo(
    () => measuredAdviceFromOptimize(view, result, advisorProfile, { limit: 2 }),
    [view, result, advisorProfile],
  );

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

  const openCoverageDetails = () => {
    setDetailsOpen(true);
    const el = detailsRef.current;
    if (!el) return;
    el.open = true;
    try { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch { el.scrollIntoView(); }
  };

  const rawChanges = view.changes.filter((c) => c.trim().length > 0 && !/^Fusions:\s*$/i.test(c.trim()));
  const isNoChange = rawChanges.length === 0 || rawChanges.every((c) => /^No changes\b/i.test(c.trim()));
  const parsedChangeRows = useMemo(() => parseChangeRows(rawChanges), [rawChanges]);
  const displayChangeRows: ChangeRow[] = parsedChangeRows.length > 0
    ? parsedChangeRows
    : [{
        area: 'no-changes',
        label: 'No changes',
        body: 'The current build already scored best under these settings.',
        raw: 'No changes',
      }];

  const staleSummary = `dual benchmark (Training Dummy + Enemy attack) · ${horizonText} · ${snapSim.gearMode === 'max' ? 'max gear' : 'benchmark gear'} · ${gearLabel} · ${snapshot.poolLabel ?? '—'} · ${policyLabel}`;

  /* ---- infeasible branch -------------------------------------------------- */
  if (result.infeasible) {
    return (
      <>
        {stale && (
          <div className="opt-stale" role="status">
            <AlertTriangle size={14} aria-hidden="true" />
            <span className="opt-stale-text">
              Settings changed since this run — results snapshot: <strong>{staleSummary}</strong>.
            </span>
            <button type="button" className="btn btn-sm" onClick={onRunAgain} disabled={running}>Run again</button>
          </div>
        )}
        <Panel
          as="section"
          className="opt-infeasible"
          tone="danger"
          title={<><AlertTriangle size={18} aria-hidden="true" /> No candidate satisfies requirements</>}
          titleAs="h2"
        >
          <p>{result.infeasibleReason ?? 'No candidate satisfies the required/banned constraints, slot locks, specialization scope and cost cap together.'}</p>
          <p className="sim-panel-note">
            The optimizer refuses to silently fall back to an illegal build. Relax a required/banned rule, unlock a slot,
            widen the specialization scope, raise/disable the cost cap or switch the gear policy to Optimize freely, then run again.
          </p>
          <ul className="sim-cov-list">
            {result.notes.filter((n) => /Infeasible|Required|could not|constraint|locked/i.test(n)).slice(0, 8).map((n, i) => <li key={i}>{n}</li>)}
          </ul>
          <div className="opt-actions-row">
            <button type="button" className="btn btn-primary" onClick={() => onOpenPool('constraints')}>Edit required &amp; banned</button>
            <button type="button" className="btn" onClick={() => onOpenPool('locks')}>Edit locks &amp; gear</button>
            {stale && <span className="opt-actions-note">Result is stale — this snapshot used its own settings.</span>}
          </div>
          <details className="sim-details opt-infeasible-details">
            <summary>Details — optimizer notes &amp; scoring formula</summary>
            <ul className="sim-cov-list">{result.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
            <ul className="sim-cov-list">{result.assumptions.map((a, i) => <li key={i}>{a}</li>)}</ul>
          </details>
        </Panel>
      </>
    );
  }

  /* ---- feasible result ---------------------------------------------------- */
  const d = view.benchmarks.dummy.metrics;
  const e = view.benchmarks.enemy.metrics;
  const bd = baseline.benchmarks.dummy.metrics;
  const be = baseline.benchmarks.enemy.metrics;
  const objectiveScore = view.metrics.objectiveScore ?? 0;
  const policyAdjusted = Math.abs(view.score - objectiveScore) > 0.005;
  const coverageTiers = view.coverageTiers;
  const visibleWarnings = [...new Set([...result.warnings, ...view.warnings])]
    .filter((w) => w && !(result.infeasible && result.infeasibleReason && w === result.infeasibleReason));
  const bestFilled = view.build.party.filter((s) => !!s.creatureId).length;
  const bestFused = view.metrics.fusedCount ?? view.build.party.filter((s) => !!s.creatureId && !!s.fusionId).length;
  const partnerScopeLabel = PARTNER_POOL_SCOPES.find((p) => p.id === result.partnerPoolScope)?.label ?? result.partnerPoolScope;
  const resultNotesText = result.notes.join('\n');
  const requireAllFallback = snapshotPolicy === 'require-all' && /require-all could not be satisfied/i.test(resultNotesText);
  const preserveFallback = snapshotPolicy === 'preserve-existing' && /preserve-existing could not keep/i.test(resultNotesText);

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

  const detailsCoverage = selectedFull?.dummy.coverage ?? view.coverage;
  const detailsEnemyCoverage = selectedFull?.enemy.enemyCoverage ?? view.enemyCoverage;
  const dummyLog = selectedFull?.dummy.expected.log ?? [];
  const enemyLog = selectedFull?.enemy.expected.log ?? [];
  const assumptions = [...new Set([
    ...result.assumptions,
    ...(selectedFull?.dummy.assumptions ?? []),
  ])].slice(0, 60);
  const contributionRows = (view.breakdown && view.breakdown.length > 0 ? view.breakdown : selectedFull?.dummy.expected.breakdown ?? []).slice(0, 12);

  const handleReplay = (benchmark: ReplayBenchmark) => {
    // Restart the count-up when a replay is requested, then start the on-demand full simulation.
    setPulse((p) => p + 1);
    onRequestReplay(benchmark, view);
  };

  const handleSaveAndCompare = (candidate: OptimizerCandidateResultV2, target: MadeBuildOption) => {
    onSaveAndCompare(candidate, target);
  };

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

      <ResultHeader
        snapshot={snapshot}
        view={view}
        stale={stale}
        madeOptions={madeOptions}
        made={made}
        madeKey={madeKey}
        onMadeChange={setMadeKey}
        pins={pins}
        onTogglePin={onTogglePin}
        onSave={onSave}
        onExport={onExport}
        onCopyJson={onCopyJson}
        onSaveAndCompare={handleSaveAndCompare}
      />

      <BenchmarkTiles
        snapshot={snapshot}
        view={view}
        horizonText={horizonText}
        replayBusy={replayBusy}
        pulse={pulse}
        onReplay={handleReplay}
      />

      <div className="opt-facts" aria-label="Optimize score summary">
        <div className="opt-fact">
          <span className="opt-fact-label">Weighted score</span>
          <span className="opt-fact-value">{fmtScore(view.score)}</span>
          <span className="opt-fact-hint">
            objective {fmtScore(objectiveScore)}{policyAdjusted ? ` · policy +${fmtScore(view.score - objectiveScore)}` : ''} · spec {result.chosenSpecName ?? 'Any'}
          </span>
        </div>
        <div className="opt-fact">
          <span className="opt-fact-label">Clause coverage · not scored</span>
          <span className="opt-fact-chips">
            <Chip tone="success" className="opt-cov-chip">Exact {coverageTiers.exact}</Chip>
            <Chip tone="gold" className="opt-cov-chip">Approx {coverageTiers.approx}</Chip>
            <Chip className="opt-cov-chip">Unmodeled {coverageTiers.unmodeled}</Chip>
          </span>
          <span className="opt-fact-hint">
            {fmtPct(coverageTiers.exactPct)}% exact · {fmtPct(coverageTiers.modeledPct)}% modeled · {fmtPct(100 - coverageTiers.modeledPct)}% unmodeled of clauses
          </span>
        </div>
        <div className="opt-fact">
          <span className="opt-fact-label">Acquisition cost</span>
          <span className="opt-fact-value">{view.metrics.acquisitionCost != null ? fmtInt(view.metrics.acquisitionCost) : '—'}</span>
          <span className="opt-fact-hint">
            {request.acquisition.softCost ? 'soft cost weighted' : 'soft cost off'} · starting {baseline.acquisitionCost != null ? fmtInt(baseline.acquisitionCost) : '—'}
          </span>
        </div>
        <div className="opt-fact">
          <span className="opt-fact-label">Fusions</span>
          <span className="opt-fact-value">{bestFused}/{bestFilled || 6}</span>
          <span className="opt-fact-hint">{policyLabel} · partner pool {partnerScopeLabel}</span>
        </div>
      </div>

      <PartyLineup build={view.build} index={index} data={data} filled={bestFilled} fused={bestFused} />

      <TopChangesPanel rows={displayChangeRows} isNoChange={isNoChange} />

      <Accordion
        className="opt-why-acc"
        icon={<Sparkles size={14} aria-hidden="true" />}
        title="Why this wins"
        meta={`#${view.rank} of ${rows.length} · score ${fmtScore(view.score)}`}
      >
        <p className="opt-why-lead">
          {isNoChange
            ? 'No legal change in the searched pool improves the weighted dual-benchmark score under the snapshot goals and constraints.'
            : view.summary}
        </p>
        <ChangeRows rows={displayChangeRows} />
        {visibleWarnings.length > 0 && (
          <div className="opt-warnings" role="note">
            <h3><AlertTriangle size={14} aria-hidden="true" /> Warnings, unmodeled &amp; inert picks</h3>
            <ul>
              {visibleWarnings.map((w, i) => <li key={i}>{w}</li>)}
            </ul>
          </div>
        )}
      </Accordion>

      <AlternativesPanel
        rows={rows}
        frontier={frontier}
        view={view}
        pins={pins}
        made={made}
        onSelect={onSelect}
        onTogglePin={onTogglePin}
        onSave={onSave}
        onExport={onExport}
        onSaveAndCompare={handleSaveAndCompare}
        baselineDummyText={formatDamage(bd.expectedDamage)}
        baselineEnemyText={fmtPct(be.survivabilityPct)}
        baselineCoveragePct={baseline.coveragePct}
        hasAlternatives={result.alternatives.length > 0}
      />

      <MadeComparePanel
        view={view}
        made={made}
        madeComparison={madeComparison}
        onSaveAndCompare={handleSaveAndCompare}
      />

      <NextStepsStrip
        view={view}
        measuredNext={measuredNext}
        buildId={request.buildId}
        isNoChange={isNoChange}
        onOpenCoverage={openCoverageDetails}
      />

      <details
        ref={detailsRef}
        className="opt-details obs-acc"
        onToggle={(ev) => setDetailsOpen((ev.currentTarget as HTMLDetailsElement).open)}
      >
        <summary>
          <span className="opt-details-summary-main">
            <Info size={14} aria-hidden="true" />
            Details — score math, coverage, assumptions, sources &amp; turn logs
          </span>
          <span className="opt-details-summary-meta">
            E {coverageTiers.exact} · A {coverageTiers.approx} · U {coverageTiers.unmodeled}
          </span>
        </summary>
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

          <h3>Benchmarks, sources &amp; searched fields</h3>
          <ul className="sim-cov-list">
            <li><strong>Dummy benchmark:</strong> {result.benchmarks.dummy.description}</li>
            <li><strong>Enemy attack benchmark:</strong> {result.enemyBenchmarkDefinition.description}</li>
            <li><strong>Real benchmark enemies:</strong> {result.enemyBenchmarkDefinition.creatures.map((c) => `${c.name} (${c.klass}${c.spellName ? ` · ${c.spellName}` : ''})`).join('; ')}</li>
            <li>
              <strong>Snapshot settings:</strong> Level {snapSim.level} · {horizonText} · {snapSim.gearMode === 'max' ? 'max gear' : 'benchmark gear'} · dual benchmark
              (Training Dummy + enemy attack); settings stay with this result and Compare links.
            </li>
            <li><strong>Searched:</strong> {result.searchedFields.length > 0 ? result.searchedFields.join(', ') : 'none'}</li>
            <li><strong>Not searched / preserved:</strong> {result.notSearchedFields.join('; ')}</li>
            <li><strong>Gear policy:</strong> {gearLabel} — {GEAR_POLICIES.find((p) => p.id === result.gearPolicy)?.hint}</li>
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
          {contributionRows.length > 0 ? (
            <div className="numbers-breakdown opt-contribution">
              {contributionRows.map((b, i) => (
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

          <h3>Turn logs</h3>
          {detailsOpen ? (
            <>
              <p className="sim-panel-note">
                Dummy benchmark ({dummyLog.length} lines) · Enemy attack benchmark ({enemyLog.length} lines). Logs load when Details is opened.
              </p>
              <details className="sim-details opt-log-details">
                <summary>Enemy attack turn log ({enemyLog.length} lines)</summary>
                <pre className="sim-log">{enemyLog.join('\n') || 'No log lines.'}</pre>
              </details>
              <details className="sim-details opt-log-details">
                <summary>Dummy turn log ({dummyLog.length} lines)</summary>
                <pre className="sim-log">{dummyLog.join('\n') || 'No log lines.'}</pre>
              </details>
            </>
          ) : (
            <p className="sim-panel-note">Open Details to load turn logs.</p>
          )}
        </div>
      </details>

      <div className="opt-notes">
        <Info size={14} aria-hidden="true" />
        <p>
          Suggestions are never applied automatically. Save as new build creates a separate build; the original stays
          unchanged. Snapshot settings travel in Compare links and are not written to global SimOptions unless
          “Save settings globally (explicit)” is used.
        </p>
      </div>
    </>
  );
}

export default OptimizeResultPanel;

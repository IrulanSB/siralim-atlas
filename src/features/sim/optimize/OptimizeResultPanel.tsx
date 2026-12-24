import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle, ArrowUpRight, CheckCircle2, ChevronDown, ChevronUp, Copy, Crown, Dna, Download, Flame,
  Gem, GitMerge, Hammer, Info, Landmark, Layers, Loader2, Play, Save, Scale, Sparkles, Star, Swords, Users,
} from 'lucide-react';
import { useAppData } from '../../../lib/data';
import { useBuilds } from '../../../lib/store';
import { evaluateBuild, formatDamage } from '../../../lib/sim/evaluate';
import { STAGE_META } from '../../../lib/stagePresets';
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
import { Chip, Panel } from '../../../components/obsidian';
import {
  conciseChangeLine, fmtInt, fmtPct, fmtScore, fusionPolicyLabel, gearCapsSummary, paretoSet,
  parseChangeRows, replayBenchmarkSpec, type ChangeArea, type ChangeRow, type ReplayBenchmark,
  type ResultSnapshot,
} from './optimizeUi';
import {
  RESULT_ALTERNATIVES_PREVIEW, RESULT_TOP_CHANGES_PREVIEW, buildOutcomeChart, buildOutcomeTiles,
  previewAlternativeRows, previewChangeRows,
} from './optimizeResultModel';
import { ScoreAnatomy } from './OptimizeResultCharts';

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

function TierPill({ tier }: { tier: string }) {
  const cls = tier === 'exact' ? 'is-good' : tier === 'approx' ? 'is-warn' : 'is-bad';
  return <span className={`sim-pill opt-tier-pill ${cls}`}>{tier}</span>;
}

function turnText(n: number | null | undefined, fallback: string): string {
  return n == null ? fallback : `${n} turn${n === 1 ? '' : 's'}`;
}

/* -------------------------------------------------------------------------- */
/* Result header                                                               */
/* -------------------------------------------------------------------------- */

function ResultHeader({
  snapshot, view, made, pins, onTogglePin, onSave, onExport, onCopyJson, onSaveAndCompare,
}: {
  snapshot: ResultSnapshot;
  view: OptimizerCandidateResultV2;
  made: MadeBuildOption | null;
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
  const rawChanges = view.changes.filter((c) => c.trim().length > 0 && !/^Fusions:\s*$/i.test(c.trim()));
  const isNoChange = rawChanges.length === 0 || rawChanges.every((c) => /^No changes\b/i.test(c.trim()));
  // Pool / fusion / gear / spec defaults already live in the config rail and run bar;
  // only snapshot-specific constraints that change the search space stay in the header.
  const constraintChips = [
    request.acquisition.hardMaxRd != null
      ? <Chip key="rd" tone="info">Hard RD ≤ {request.acquisition.hardMaxRd}</Chip>
      : null,
    request.acquisition.maxCost != null
      ? <Chip key="cost" tone="info">Cost cap ≤ {fmtInt(request.acquisition.maxCost)}</Chip>
      : null,
    result.stageId
      ? <Chip key="stage" tone="violet">Stage · {STAGE_META[result.stageId]?.label ?? result.stageId}</Chip>
      : null,
    result.gearCaps
      ? (
        <Chip key="caps" tone="violet">
          Gear caps active<span className="sr-only"> — {gearCapsSummary(result.gearCaps)}</span>
        </Chip>
      )
      : null,
  ].filter(Boolean);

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
    <section className="opt-result-head" aria-label="Optimizer results">
      <div className="opt-head-top">
        <div className="opt-head-titles">
          <div className="opt-head-heading">
            <h2 className="opt-head-title">Results</h2>
            <Chip tone="gold" className="opt-dual-chip" icon={<Swords size={12} aria-hidden="true" />}>
              Training Dummy + Enemy attack
            </Chip>
          </div>
          {constraintChips.length > 0 && (
            <div className="opt-head-chips">{constraintChips}</div>
          )}
        </div>
        <div className="opt-actions-row">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onSave(view)}
            aria-label="Save copy — save optimized copy as a new build; original stays untouched"
          >
            <Save size={14} aria-hidden="true" /> {isNoChange ? 'Save copy anyway' : 'Save copy'}
          </button>
          <button
            type="button"
            className="btn btn-gold"
            onClick={() => { if (made) onSaveAndCompare(view, made); }}
            disabled={!made}
            aria-label={made
              ? `Save & Compare — save optimized copy and open Compare against ${made.label}`
              : 'Save & Compare — choose a made build in Details & trust first'}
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
      <div className="opt-meta opt-head-meta">
        <span><strong>{fmtInt(result.judged)}</strong> evaluated</span>
        <span><strong>{fmtInt(result.evaluatedCreatures)}</strong> creatures</span>
        <span><strong>{fmtInt(result.poolSize ?? 0)}</strong> in pool{result.shortlistSize != null ? ` · ${result.shortlistSize} shortlist` : ''}</span>
        <span><strong>{result.enemyBenchmarkDefinition.creatures.length}</strong> enemies</span>
        <span><strong>{(result.elapsedMs / 1000).toFixed(1)}s</strong> elapsed</span>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* Outcome dashboard: before→after tiles + chart                               */
/* -------------------------------------------------------------------------- */

function OutcomeDashboard({
  snapshot, view, totalCandidates, replayBusy, onReplay,
}: {
  snapshot: ResultSnapshot;
  view: OptimizerCandidateResultV2;
  totalCandidates: number;
  replayBusy: { benchmark: ReplayBenchmark; signature: string } | null;
  onReplay: (benchmark: ReplayBenchmark) => void;
}) {
  const { result } = snapshot;
  const tiles = useMemo(() => buildOutcomeTiles(result, view, totalCandidates), [result, view, totalCandidates]);
  const chartRows = useMemo(() => buildOutcomeChart(result, view), [result, view]);
  const dummySpec = replayBenchmarkSpec('dummy');
  const enemySpec = replayBenchmarkSpec('enemy');
  const dummyBusy = replayBusy?.benchmark === 'dummy' && replayBusy.signature === view.signature;
  const enemyBusy = replayBusy?.benchmark === 'enemy' && replayBusy.signature === view.signature;
  const dummyReady = !!result.dummyBenchmarkOptions;
  const enemyReady = !!result.enemyBenchmarkOptions;

  return (
    <section className="opt-block opt-outcome-block" aria-label="Outcome dashboard">
      <div className="opt-block-head">
        <div className="opt-block-head-main">
          <span className="obs-kicker">Outcome</span>
          <h2>Starting build → optimized #{view.rank}</h2>
        </div>
        <div className="opt-replay-row">
          <button
            type="button"
            className="btn btn-sm opt-replay-btn"
            onClick={() => onReplay('dummy')}
            disabled={!dummyReady || dummyBusy}
            aria-label={!dummyReady
              ? `${dummySpec.buttonAriaLabel} — replay unavailable, benchmark settings missing`
              : dummySpec.buttonAriaLabel}
          >
            {dummyBusy ? <Loader2 size={12} className="opt-spin" aria-hidden="true" /> : <Play size={12} aria-hidden="true" />}
            {dummyBusy ? 'Replaying…' : 'Replay dummy'}
          </button>
          <button
            type="button"
            className="btn btn-sm opt-replay-btn"
            onClick={() => onReplay('enemy')}
            disabled={!enemyReady || enemyBusy}
            aria-label={!enemyReady
              ? `${enemySpec.buttonAriaLabel} — replay unavailable, benchmark settings missing`
              : enemySpec.buttonAriaLabel}
          >
            {enemyBusy ? <Loader2 size={12} className="opt-spin" aria-hidden="true" /> : <Play size={12} aria-hidden="true" />}
            {enemyBusy ? 'Replaying…' : 'Replay enemy'}
          </button>
        </div>
      </div>

      <div className="opt-delta-grid">
        {tiles.map((tile) => (
          <article className={`opt-delta-tile is-${tile.tone}`} data-tile={tile.id} key={tile.id}>
            <span className="opt-delta-label">{tile.label}</span>
            <span className="opt-delta-values">
              <span className="opt-delta-before"><span className="sr-only">Starting build: </span>{tile.before}</span>
              <span className="opt-delta-arrow" aria-hidden="true">→</span>
              <strong className="opt-delta-after">{tile.after}</strong>
            </span>
            <span className={`opt-delta-badge is-${tile.tone}`}>{tile.delta}</span>
            <span className="sr-only"> {tile.hint}</span>
          </article>
        ))}
      </div>

      <div className="opt-chart" aria-label="Before and after comparison chart">
        <div className="opt-chart-head">
          <h3>Before → after</h3>
          <span>Bars scaled per metric to the larger value.</span>
        </div>
        <div className="opt-chart-rows">
          {chartRows.map((row) => (
            <div className="opt-chart-row" key={row.id} data-chart-row={row.id}>
              <span className="opt-chart-label">{row.label}</span>
              <div className="opt-chart-bars" aria-hidden="true">
                <span className="opt-chart-bar is-before"><span style={{ width: `${row.beforePct}%` }} /></span>
                <span className="opt-chart-bar is-after"><span style={{ width: `${row.afterPct}%` }} /></span>
              </div>
              <span className="opt-chart-vals"><em>{row.beforeText}</em> → <strong>{row.afterText}</strong></span>
            </div>
          ))}
        </div>
        <div className="opt-chart-key">
          <span><i className="is-before" aria-hidden="true" />Starting build</span>
          <span><i className="is-after" aria-hidden="true" />Optimized #{view.rank}</span>
        </div>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* Resulting party strip                                                       */
/* -------------------------------------------------------------------------- */

function PartyStrip({
  build, index, filled, fused,
}: {
  build: Build;
  index: DataIndexes;
  filled: number;
  fused: number;
}) {
  return (
    <section className="opt-block opt-party-block" aria-label="Resulting party">
      <div className="opt-block-head">
        <div className="opt-block-head-main">
          <h2>Resulting party</h2>
        </div>
        <span className="opt-panel-meta">{filled}/6 filled · {fused} fused</span>
      </div>
      <div className="opt-party-strip">
        {build.party.map((slot, i) => {
          const p = slot.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
          const f = slot.fusionId ? index.creatureById.get(slot.fusionId) ?? null : null;
          const fusedTrait = f?.traitId ? index.traitById.get(f.traitId) ?? null : null;
          const fusedTraitName = fusedTrait?.name ?? f?.traitName ?? null;
          const fusedTraitText = fusedTrait?.text ?? null;
          const traitTooltip = fusedTraitName ? `${fusedTraitName}${fusedTraitText ? ` — ${fusedTraitText}` : ''}` : '';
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
          const artText = artTypeName ? `${artTypeName}${artTier ? ` T${artTier}${artExtra}` : ''}` : 'No artifact';
          const empty = !p;
          const cardTitle = empty
            ? `Slot ${i + 1}: empty`
            : `Slot ${i + 1}: ${p.name}${f ? ` + ${f.name}` : ' (no fusion)'}${traitTooltip ? ` · ${traitTooltip}` : ''} · ${artTitle} · ${gemTitle}`;
          return (
            <article
              key={slot.id || i}
              className={`opt-party-slot${empty ? ' is-empty' : ''}${f ? ' is-fused' : ''}`}
              aria-label={cardTitle}
            >
              <span className="opt-party-slot-top">
                <span className="opt-party-slot-num">Slot {i + 1}</span>
                {fusedTraitName && <Sparkles size={11} aria-hidden="true" className="opt-party-trait-ic" />}
              </span>
              {empty ? (
                <span className="opt-party-empty"><Users size={13} aria-hidden="true" /> Empty slot</span>
              ) : (
                <span className="opt-party-strip-body">
                  <span className="opt-party-sprites">
                    <span className="opt-party-primary">
                      <CreatureSprite name={p.name} sprite={p.sprite} klass={p.klass} size="sm" />
                    </span>
                    <span className={`opt-party-link${f ? '' : ' is-muted'}`} aria-hidden="true">＋</span>
                    {f ? (
                      <span className="opt-party-partner is-fused">
                        <CreatureSprite name={f.name} sprite={f.sprite} klass={f.klass} size="xs" />
                      </span>
                    ) : (
                      <span className="opt-party-partner is-empty" aria-hidden="true">—</span>
                    )}
                  </span>
                  <span className="opt-party-info">
                    <strong>{p.name}</strong>
                    <span className="opt-party-sub">{f ? `+ ${f.name}` : 'No fusion'}</span>
                    {fusedTraitName && (
                      <span className="opt-party-sub is-trait">
                        <Sparkles size={10} aria-hidden="true" /> {fusedTraitName}
                      </span>
                    )}
                    <span className="opt-party-gear-line">
                      {artText} · {(slot.gems || []).filter((g) => !!g.spellId).length} gem{(slot.gems || []).filter((g) => !!g.spellId).length === 1 ? '' : 's'}
                      {artTrait ? ` · ${artTrait.name}` : ''}
                    </span>
                  </span>
                </span>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}

function LoadoutDetails({ build, index, data }: { build: Build; index: DataIndexes; data: AppData }) {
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
    <ul className="opt-loadout-list">
      <li><strong>Anointments ({anointments.length})</strong><span>{anointments.length > 0 ? anointments.join(' · ') : 'None'}</span></li>
      <li><strong>Relics ({relicItems.length})</strong><span>{relicItems.length > 0 ? relicItems.join(' · ') : 'None'}</span></li>
      <li><strong>Cards ({cardEntries.length})</strong><span>{cardText}</span></li>
      <li><strong>Guilds ({guildEntries.length})</strong><span>{guildText}</span></li>
    </ul>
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

function TopChangesPanel({ rows, isNoChange }: { rows: ChangeRow[]; isNoChange: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const visible = previewChangeRows(rows, expanded);
  const hasMore = rows.length > RESULT_TOP_CHANGES_PREVIEW;
  return (
    <section className="opt-block opt-changes-block" aria-label="Top changes">
      <div className="opt-block-head">
        <div className="opt-block-head-main">
          <h2>Top changes</h2>
        </div>
        <span className="opt-panel-meta">
          {isNoChange ? 'No change needed' : `${rows.length} change${rows.length === 1 ? '' : 's'}`}
        </span>
      </div>
      <ChangeRows rows={visible} />
      {hasMore && (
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
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* Alternatives — compact bar list (top 3 + show all)                          */
/* -------------------------------------------------------------------------- */

function AlternativesPanel({
  rows, frontier, view, pins, onSelect, onTogglePin, onSave, onExport, hasAlternatives,
}: {
  rows: OptimizerCandidateResultV2[];
  frontier: Set<OptimizerCandidateResultV2>;
  view: OptimizerCandidateResultV2;
  pins: Set<string>;
  onSelect: (candidate: OptimizerCandidateResultV2 | null) => void;
  onTogglePin: (sig: string) => void;
  onSave: (candidate: OptimizerCandidateResultV2) => void;
  onExport: (candidate: OptimizerCandidateResultV2) => void;
  hasAlternatives: boolean;
}) {
  const [altsExpanded, setAltsExpanded] = useState(false);
  const visibleRows = previewAlternativeRows(rows, altsExpanded);
  return (
    <section className="opt-block opt-alts-block" aria-label="Alternatives">
      <div className="opt-block-head">
        <div className="opt-block-head-main">
          <h2>Alternatives</h2>
        </div>
        <span className="opt-panel-meta">
          {rows.length} ranked · top {Math.min(RESULT_ALTERNATIVES_PREVIEW, rows.length)} shown
        </span>
      </div>
      <p className="opt-block-sub">
        Ranked by weighted score. <span className="opt-pareto-key"><i aria-hidden="true" />Pareto</span> marks candidates not dominated on dummy damage/TTK/Speed and enemy expected + worst-case survival/control/reliability.
      </p>
      <div className="opt-alt-list">
        {visibleRows.map((r, idx) => {
          const selected = r === view;
          const pinned = pins.has(r.signature);
          const rD = r.benchmarks.dummy.metrics;
          const rE = r.benchmarks.enemy.metrics;
          return (
            <article
              key={`${r.rank}-${r.signature}`}
              className={`opt-alt-row${selected ? ' is-selected' : ''}${pinned ? ' is-pinned' : ''}${frontier.has(r) ? ' is-pareto' : ''}`}
            >
              <button
                type="button"
                className="opt-alt-select"
                onClick={() => onSelect(r)}
                aria-pressed={selected}
                aria-label={`View candidate ${idx + 1}: score ${fmtScore(r.score)}, dummy ${formatDamage(rD.expectedDamage)}, enemy ${fmtPct(rE.survivabilityPct)}% HP`}
              >
                <span className="opt-alt-rank">#{idx + 1}</span>
                <span className="opt-alt-main">
                  <span className="opt-alt-topline">
                    <strong className="opt-alt-label">{r.label}</strong>
                    <span className="opt-alt-pills">
                      {frontier.has(r) && <Chip tone="success" className="opt-mini-chip">Pareto</Chip>}
                      {pinned && <Chip tone="gold" className="opt-mini-chip">Pinned</Chip>}
                      {selected && <span className="opt-alt-viewing">Viewing</span>}
                    </span>
                  </span>
                  <span className="opt-alt-change">{conciseChangeLine(r.changes)}</span>
                  <span className="opt-alt-metrics">
                    <span className="opt-alt-metric"><em>Score</em><strong>{fmtScore(r.score)}</strong></span>
                    <span className="opt-alt-metric"><em>Dummy dmg</em><strong>{formatDamage(rD.expectedDamage)}</strong></span>
                    <span className="opt-alt-metric"><em>Enemy HP</em><strong>{fmtPct(rE.survivabilityPct)}%</strong></span>
                    <span className="opt-alt-metric"><em>Enemy control</em><strong>{rE.controlQuality.toFixed(2)}</strong></span>
                    {selected && (
                      <span className="opt-alt-metric"><em>Coverage E/A/U</em><strong>{r.coverageTiers.exact}/{r.coverageTiers.approx}/{r.coverageTiers.unmodeled}</strong></span>
                    )}
                  </span>
                </span>
              </button>
              <div className="opt-alt-actions">
                <button
                  type="button"
                  className={`btn btn-sm opt-row-icon opt-pin-btn${pinned ? ' is-pinned' : ''}`}
                  aria-label={pinned ? `Unpin candidate ${idx + 1}` : `Pin candidate ${idx + 1}`}
                  aria-pressed={pinned}
                  onClick={() => onTogglePin(r.signature)}
                >
                  <Star size={13} fill={pinned ? 'currentColor' : 'none'} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="btn btn-sm opt-row-icon"
                  aria-label={`Save candidate ${idx + 1} as new build`}
                  onClick={() => onSave(r)}
                >
                  <Save size={13} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="btn btn-sm opt-row-icon"
                  aria-label={`Export candidate ${idx + 1} JSON`}
                  onClick={() => onExport(r)}
                >
                  <Download size={13} aria-hidden="true" />
                </button>
              </div>
            </article>
          );
        })}
      </div>
      {rows.length > RESULT_ALTERNATIVES_PREVIEW && (
        <div className="opt-expand-row">
          <button
            type="button"
            className="btn btn-sm opt-expand-btn"
            aria-expanded={altsExpanded}
            onClick={() => setAltsExpanded((v) => !v)}
          >
            {altsExpanded ? <ChevronUp size={13} aria-hidden="true" /> : <ChevronDown size={13} aria-hidden="true" />}
            {altsExpanded ? `Show top ${RESULT_ALTERNATIVES_PREVIEW} candidates` : `Show all ${rows.length} candidates`}
          </button>
        </div>
      )}
      {!hasAlternatives && (
        <p className="sim-panel-note">
          No other distinct candidate was found — enable more move groups or widen the pool for more alternatives.
        </p>
      )}
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* Made-build comparison (inside Details & trust)                              */
/* -------------------------------------------------------------------------- */

function MadeBenchmarkTable({ bench }: { bench: MadeBenchmarkComparison }) {
  const rows = bench.compactRows.slice(0, 8);
  return (
    <div className="opt-made-bench">
      <div className="opt-made-bench-head">
        <strong>{bench.id === 'dummy' ? 'Training Dummy benchmark' : 'Enemy attack benchmark'}</strong>
        <span className="sim-muted">{bench.leadText}</span>
      </div>
      <div className="sim-table-wrap opt-table-scroll">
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

function MadeCompareBlock({
  view, madeOptions, made, madeKey, onMadeChange, madeComparison,
}: {
  view: OptimizerCandidateResultV2;
  madeOptions: MadeBuildOption[];
  made: MadeBuildOption | null;
  madeKey: string;
  onMadeChange: (key: string) => void;
  madeComparison: MadeBuildComparison | null;
}) {
  return (
    <div className="opt-trust-block">
      <h3>Made-build comparison</h3>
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
      {made ? (
        <p className="opt-made-target">
          Optimized <strong>#{view.rank} {view.label}</strong> against <strong>{made.label}</strong> — {made.subtitle}.
          {made.sharedRecordId ? ' Approved shared build.' : ''}
        </p>
      ) : (
        <p className="sim-panel-note">Choose a made build to compare raw metrics.</p>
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
          <p className="sim-panel-note">
            Same snapshot dummy + enemy benchmarks; optimizer weights are not applied to made builds. Deltas are the made build relative to the optimized copy.
          </p>
          <div className="opt-made-grid">
            <MadeBenchmarkTable bench={madeComparison.dummy} />
            <MadeBenchmarkTable bench={madeComparison.enemy} />
          </div>
          <p className="sim-panel-note opt-made-note">
            <strong>Save &amp; Compare</strong> at the top of Results saves optimized #{view.rank} as a new copy and opens Compare against this made build.
          </p>
        </>
      ) : null}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Benchmark detail (inside Details & trust)                                   */
/* -------------------------------------------------------------------------- */

function BenchmarkDetails({
  snapshot, view, horizonText,
}: {
  snapshot: ResultSnapshot;
  view: OptimizerCandidateResultV2;
  horizonText: string;
}) {
  const baseline = snapshot.result.baseline;
  const d = view.benchmarks.dummy.metrics;
  const e = view.benchmarks.enemy.metrics;
  const bd = baseline.benchmarks.dummy.metrics;
  const be = baseline.benchmarks.enemy.metrics;
  return (
    <div className="opt-trust-block">
      <h3>Benchmark detail</h3>
      <div className="opt-bench-detail-grid">
        <div className="opt-bench-detail-card">
          <h4>Training Dummy benchmark · {horizonText}</h4>
          <dl className="opt-bench-detail-list">
            <div><dt>Expected damage</dt><dd>{formatDamage(d.expectedDamage)} <em>current {formatDamage(bd.expectedDamage)}</em></dd></div>
            <div><dt>Range (worst–best)</dt><dd>{formatDamage(d.worstDamage)}–{formatDamage(d.bestDamage)}</dd></div>
            <div><dt>TTK</dt><dd>{turnText(d.ttkTurns, `No kill in ${horizonText}`)} <em>current {turnText(bd.ttkTurns, 'no kill')}</em></dd></div>
            <div><dt>Speed score</dt><dd>{d.speedScore.toFixed(1)} <em>current {bd.speedScore.toFixed(1)} · party Speed + first actor</em></dd></div>
            <div><dt>Consistency</dt><dd>{fmtPct(d.consistencyPct)}% <em>current {fmtPct(bd.consistencyPct)}% · worst-case floor vs expected</em></dd></div>
          </dl>
        </div>
        <div className="opt-bench-detail-card">
          <h4>Enemy attack benchmark · {horizonText}</h4>
          <dl className="opt-bench-detail-list">
            <div><dt>Team HP left</dt><dd>{fmtPct(e.survivabilityPct)}% <em>current {fmtPct(be.survivabilityPct)}%</em></dd></div>
            {(e.worstSurvivabilityPct != null || e.worstDeaths != null) && (
              <div>
                <dt>Worst-case run</dt>
                <dd>
                  {e.worstSurvivabilityPct != null ? `${fmtPct(e.worstSurvivabilityPct)}% team HP` : '—'}
                  {e.worstDeaths != null ? ` · ${e.worstDeaths} death${e.worstDeaths === 1 ? '' : 's'}` : ''}
                  {' '}<em>current {be.worstSurvivabilityPct != null ? `${fmtPct(be.worstSurvivabilityPct)}%` : '—'}{be.worstDeaths != null ? ` · ${be.worstDeaths} death${be.worstDeaths === 1 ? '' : 's'}` : ''}</em>
                </dd>
              </div>
            )}
            <div><dt>Control quality</dt><dd>{e.controlQuality.toFixed(2)} <em>{e.debuffsApplied} debuffs · {e.dodges} dodge{e.dodges === 1 ? '' : 's'} · {e.triggersFired} trigger{e.triggersFired === 1 ? '' : 's'}</em></dd></div>
            <div><dt>Reliability</dt><dd>{fmtPct(e.consistencyPct)}% <em>current {fmtPct(be.consistencyPct)}% · worst/expected floor</em></dd></div>
            <div>
              <dt>{e.clearTurns != null ? 'Enemy TTK' : 'Enemy HP left'}</dt>
              <dd>
                {e.clearTurns != null ? turnText(e.clearTurns, '—') : `${fmtPct(e.enemyHpRemainingPct)}%`}
                {' '}<em>enemy dmg {formatDamage(e.expectedDamage)} · current {be.clearTurns != null ? turnText(be.clearTurns, '—') : `${fmtPct(be.enemyHpRemainingPct)}%`}</em>
              </dd>
            </div>
            <div><dt>Outcome</dt><dd>{e.deaths} death{e.deaths === 1 ? '' : 's'} · {fmtInt(e.damageTaken)} damage taken · {fmtInt(e.healingDone)} healed</dd></div>
          </dl>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Next steps & flags (inside Details & trust)                                 */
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

function NextStepsBlock({
  view, measuredNext, buildId, isNoChange, onOpenCoverage,
}: {
  view: OptimizerCandidateResultV2;
  measuredNext: ReturnType<typeof measuredAdviceFromOptimize>;
  buildId: string;
  isNoChange: boolean;
  onOpenCoverage: () => void;
}) {
  return (
    <div className="opt-trust-block opt-next-block">
      <h3>Next steps &amp; flags</h3>
      <div className="opt-next-links">
        <Link to={`/build/${buildId}`} state={{ openAdvisor: true }} className="btn btn-sm btn-gold">Open Advisor</Link>
        <Link to={`/build/${buildId}/numbers`} className="btn btn-sm btn-ghost">Numbers</Link>
        <button type="button" className="btn btn-sm btn-ghost" onClick={onOpenCoverage}>Coverage details</button>
      </div>
      <div className="opt-next-chips">
        <span className={`opt-flag-chip${view.unmodeledPicks.length > 0 ? ' is-warn' : ' is-quiet'}`}>
          Unmodeled {view.unmodeledPicks.length}
          <span className="sr-only">: {view.unmodeledPicks.length ? view.unmodeledPicks.join(', ') : 'no unmodeled picks'}</span>
        </span>
        <span className={`opt-flag-chip${view.inertPicks.length > 0 ? ' is-warn' : ' is-quiet'}`}>
          Inert {view.inertPicks.length}
          <span className="sr-only">: {view.inertPicks.length ? view.inertPicks.join(', ') : 'no inert picks'}</span>
        </span>
        <span className={`opt-flag-chip${view.approxPicks.length > 0 ? ' is-info' : ' is-quiet'}`}>
          Approx {view.approxPicks.length}
          <span className="sr-only">: {view.approxPicks.length ? view.approxPicks.join(', ') : 'no approx picks'}</span>
        </span>
        {view.warnings.length > 0 && (
          <span className="opt-flag-chip is-warn">
            Warnings {view.warnings.length}
            <span className="sr-only">: {view.warnings.slice(0, 5).join(', ')}{view.warnings.length > 5 ? `, plus ${view.warnings.length - 5} more` : ''}</span>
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
                  <span className="opt-next-measured-bench">
                    {item.evidence.benchmark.name}
                    <span className="sr-only"> — benchmark settings: {item.evidence.benchmark.settings}</span>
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
    </div>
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

  const staleSummary = `${horizonText} · ${snapSim.gearMode === 'max' ? 'max gear' : 'benchmark gear'} · ${gearLabel} · ${snapshot.poolLabel ?? '—'} · ${policyLabel}`;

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
            Relax a required/banned rule, unlock a slot, widen the specialization scope, raise/disable the cost cap or
            switch the gear policy to Optimize freely, then run again.
          </p>
          <ul className="sim-cov-list">
            {result.notes.filter((n) => /Infeasible|Required|could not|constraint|locked/i.test(n)).slice(0, 8).map((n, i) => <li key={i}>{n}</li>)}
          </ul>
          <div className="opt-actions-row">
            <button type="button" className="btn btn-primary" onClick={() => onOpenPool('constraints')}>Edit required &amp; banned</button>
            <button type="button" className="btn" onClick={() => onOpenPool('locks')}>Edit locks &amp; gear</button>
            {stale && <span className="opt-actions-note">Stale result snapshot.</span>}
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
    onRequestReplay(benchmark, view);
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
        made={made}
        pins={pins}
        onTogglePin={onTogglePin}
        onSave={onSave}
        onExport={onExport}
        onCopyJson={onCopyJson}
        onSaveAndCompare={onSaveAndCompare}
      />

      <OutcomeDashboard
        snapshot={snapshot}
        view={view}
        totalCandidates={rows.length}
        replayBusy={replayBusy}
        onReplay={handleReplay}
      />

      <ScoreAnatomy result={result} view={view} rows={rows} onSelect={onSelect} />

      <PartyStrip build={view.build} index={index} filled={bestFilled} fused={bestFused} />

      <TopChangesPanel rows={displayChangeRows} isNoChange={isNoChange} />

      <AlternativesPanel
        rows={rows}
        frontier={frontier}
        view={view}
        pins={pins}
        onSelect={onSelect}
        onTogglePin={onTogglePin}
        onSave={onSave}
        onExport={onExport}
        hasAlternatives={result.alternatives.length > 0}
      />

      <details
        ref={detailsRef}
        className="opt-details obs-acc"
        onToggle={(ev) => setDetailsOpen((ev.currentTarget as HTMLDetailsElement).open)}
      >
        <summary>
          <span className="opt-details-summary-main">
            <Info size={14} aria-hidden="true" />
            Details &amp; trust
          </span>
          <span className="opt-details-summary-meta">
            Why this wins · made comparison · coverage · assumptions · E {coverageTiers.exact} · A {coverageTiers.approx} · U {coverageTiers.unmodeled}
          </span>
        </summary>
        <div className="opt-details-body">
          <div className="opt-trust-block">
            <h3>Why this wins</h3>
            <p className="opt-why-lead">
              {isNoChange
                ? 'No legal change in the searched pool improves the weighted dual-benchmark score under the snapshot goals and constraints.'
                : view.summary}
            </p>
            {visibleWarnings.length > 0 && (
              <div className="opt-warnings" role="note">
                <h4><AlertTriangle size={14} aria-hidden="true" /> Warnings, unmodeled &amp; inert picks</h4>
                <ul>
                  {visibleWarnings.map((w, i) => <li key={i}>{w}</li>)}
                </ul>
              </div>
            )}
          </div>

          <BenchmarkDetails snapshot={snapshot} view={view} horizonText={horizonText} />

          <NextStepsBlock
            view={view}
            measuredNext={measuredNext}
            buildId={request.buildId}
            isNoChange={isNoChange}
            onOpenCoverage={openCoverageDetails}
          />

          <MadeCompareBlock
            view={view}
            madeOptions={madeOptions}
            made={made}
            madeKey={madeKey}
            onMadeChange={setMadeKey}
            madeComparison={madeComparison}
          />

          <div className="opt-trust-block">
            <h3>Score math &amp; run summary</h3>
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
            <p className="sim-panel-note">Objective = Σ weight × quality across Training Dummy (damage, kill speed, Speed) and Enemy attack (expected survival, worst-case survival, control, reliability), plus optional build cost; fusion policy adjustment is added after the objective; coverage is not a score component.</p>
            <div className="sim-table-wrap opt-table-scroll">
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
                      <td className="sim-muted">policy terms added after objective</td>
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
          </div>

          <div className="opt-trust-block">
            <h3>Coverage — clause-level exact / approx / unmodeled</h3>
            <p className="sim-panel-note">
              Player clauses: exact <strong>{coverageTiers.exact}</strong>, approx <strong>{coverageTiers.approx}</strong>, unmodeled <strong>{coverageTiers.unmodeled}</strong> ({fmtPct(coverageTiers.exactPct)}% exact, {fmtPct(coverageTiers.modeledPct)}% modeled).
            </p>
            {detailsEnemyCoverage && (
              <p className="sim-panel-note">
                Enemy clauses: exact {detailsEnemyCoverage.clauses?.exact ?? detailsEnemyCoverage.exact ?? 0}, approx {detailsEnemyCoverage.clauses?.approx ?? detailsEnemyCoverage.approx ?? 0}, unmodeled {detailsEnemyCoverage.clauses?.unmodeled ?? detailsEnemyCoverage.unmodeled ?? 0}.
              </p>
            )}
            <div className="sim-table-wrap opt-table-scroll">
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
          </div>

          <div className="opt-trust-block">
            <h3>Assumptions, benchmarks &amp; sources</h3>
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
                  {result.stageId ? `${STAGE_META[result.stageId]?.stageLabel ?? result.stageId} preset` : 'Explicit gear caps'}
                  {result.gearCaps ? ` — ${gearCapsSummary(result.gearCaps)}` : ''} (planning envelope, not a game restriction).
                </li>
              )}
            </ul>
            <h4 className="opt-trust-subhead">Assumptions &amp; formulas</h4>
            <ul className="sim-cov-list">{assumptions.map((line, i) => <li key={i}>{line}</li>)}</ul>
            <h4 className="opt-trust-subhead">Optimizer notes</h4>
            <ul className="sim-cov-list opt-result-notes">{result.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
          </div>

          <div className="opt-trust-block">
            <h3>Resulting loadout</h3>
            <LoadoutDetails build={view.build} index={index} data={data} />
          </div>

          <div className="opt-trust-block">
            <h3>Per-effect contribution — {view.label}</h3>
            {contributionRows.length > 0 ? (
              <div className="numbers-breakdown opt-contribution">
                {contributionRows.map((b, i) => (
                  <div className="sim-bar-row" key={`${b.source}-${i}`}>
                    <span className="sim-bar-label">{b.source}</span>
                    <span className="sim-bar-track"><span className="sim-bar-fill" style={{ width: `${Math.max(1, Math.min(100, b.pct))}%` }} /></span>
                    <span className="sim-bar-val">{formatDamage(b.amount)} · {fmtPct(b.pct)}%</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="sim-panel-note">No modeled damage contribution for this candidate.</p>
            )}
          </div>

          <div className="opt-trust-block">
            <h3>Turn logs</h3>
            {detailsOpen ? (
              <>
                <p className="sim-panel-note">
                  Dummy benchmark ({dummyLog.length} lines) · Enemy attack benchmark ({enemyLog.length} lines). Logs load when Details &amp; trust is opened.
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
              <p className="sim-panel-note">Open Details &amp; trust to load turn logs.</p>
            )}
          </div>
        </div>
      </details>

      <div className="opt-notes">
        <Info size={14} aria-hidden="true" />
        <p>Nothing is applied automatically — Save creates a separate build; the original stays unchanged.</p>
      </div>
    </>
  );
}

export default OptimizeResultPanel;

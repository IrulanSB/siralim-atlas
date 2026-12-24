/**
 * Print-friendly v4.2 visual blocks for the Playbook Simulator & benchmarks section.
 *
 * All visuals are CSS/inline-SVG only (no external assets) so they survive PDF printing and
 * the standalone .playbook.html export. Values come from real sim metadata and scenario data.
 */
import type { PerTurnMetrics } from '../../lib/sim/types';
import type { InstabilityMetadata } from '../../lib/sim/instability';
import type { BenchmarkLadder } from '../../lib/sim/benchmarkLadder';
import type { ObjectiveOption } from '../../lib/sim/objectives';
import type { StagePresetId } from '../../lib/types';
import { STAGE_META, STAGE_PRESET_IDS } from '../../lib/stagePresets';

const READINESS_LABELS: Record<string, string> = {
  'data-backed': 'Data-backed stats',
  mixed: 'Mixed stats',
  proxy: 'Proxy stats',
  'profile-only': 'Profile only',
};

export function ScenarioChips({ badges }: { badges: readonly string[] }) {
  if (badges.length === 0) return null;
  return (
    <div className="pb-v42-chips" aria-label="Scenario badges">
      {badges.map((badge) => <span className="pb-v42-chip" key={badge}>{badge}</span>)}
    </div>
  );
}

/** Realm Instability 0–5 scale with the simulator's honest modeling status. */
export function InstabilityBlock({ meta }: { meta: InstabilityMetadata }) {
  const level = meta.level;
  return (
    <div className="pb-v42-inst" data-instability={level}>
      <div className="pb-v42-inst-head">
        <span className="pb-v42-cap">Realm Instability</span>
        <strong>{level === 0 ? '0 · Off' : `${level} / 5`}</strong>
        <span className={`pb-v42-status${level > 0 ? ' is-partial' : ''}`}>
          {level === 0 ? 'No modifiers applied' : meta.statusLabel}
        </span>
      </div>
      <div
        className="pb-v42-inst-scale"
        role="img"
        aria-label={`Realm Instability level ${level} of 5. ${level === 0 ? 'Off.' : meta.summary}`}
      >
        {[0, 1, 2, 3, 4, 5].map((n) => (
          <span key={n} className={`pb-v42-inst-dot${n === level ? ' is-on' : ''}${n < level ? ' is-below' : ''}`} />
        ))}
      </div>
      <p className="pb-v42-note">{meta.summary}</p>
    </div>
  );
}

/** Compact inline SVG line chart: enemy HP and team HP remaining across turns (%). */
export function TurnHpChart({
  perTurn,
  wavesTotal = 0,
  waveNums = [],
}: {
  perTurn: readonly PerTurnMetrics[];
  wavesTotal?: number;
  waveNums?: readonly (number | null)[];
}) {
  if (perTurn.length === 0) return null;
  const W = 640;
  const H = 168;
  const padL = 44;
  const padR = 16;
  const padT = 14;
  const padB = 32;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;
  const x = (i: number) => padL + (perTurn.length <= 1 ? innerW / 2 : (i / (perTurn.length - 1)) * innerW);
  const y = (pct: number) => padT + innerH - (Math.max(0, Math.min(100, pct)) / 100) * innerH;
  const enemyPts = perTurn.map((pt, i) => `${x(i).toFixed(1)},${y(pt.enemyHpRemainingPct).toFixed(1)}`).join(' ');
  const teamPts = perTurn.map((pt, i) => `${x(i).toFixed(1)},${y(pt.teamHpRemainingPct).toFixed(1)}`).join(' ');
  const last = perTurn[perTurn.length - 1];
  const labelEvery = Math.max(1, Math.ceil(perTurn.length / 8));
  return (
    <div className="pb-v42-chart">
      <div className="pb-v42-chart-legend">
        <span className="is-enemy"><i aria-hidden="true" /> Enemy HP left</span>
        <span className="is-team"><i aria-hidden="true" /> Team HP left</span>
        {wavesTotal > 1 && <span className="is-wave">Waves on x-axis: {wavesTotal}</span>}
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="pb-v42-svg"
        role="img"
        aria-label={`HP remaining across ${perTurn.length} turn${perTurn.length === 1 ? '' : 's'}: enemy HP ends at ${last.enemyHpRemainingPct}%, team HP ends at ${last.teamHpRemainingPct}%.`}
      >
        {[0, 50, 100].map((pct) => (
          <g key={pct}>
            <line x1={padL} x2={W - padR} y1={y(pct)} y2={y(pct)} className="pb-v42-grid" />
            <text x={padL - 6} y={y(pct) + 4} textAnchor="end" className="pb-v42-axis">{pct}</text>
          </g>
        ))}
        {enemyPts && <polyline points={enemyPts} className="pb-v42-line is-enemy" />}
        {teamPts && <polyline points={teamPts} className="pb-v42-line is-team" />}
        {perTurn.map((pt, i) => (
          <g key={pt.turn}>
            <circle cx={x(i)} cy={y(pt.enemyHpRemainingPct)} r="3.2" className="pb-v42-dot is-enemy" />
            <circle cx={x(i)} cy={y(pt.teamHpRemainingPct)} r="3.2" className="pb-v42-dot is-team" />
            {(i % labelEvery === 0 || i === perTurn.length - 1) && (
              <text x={x(i)} y={H - 10} textAnchor="middle" className="pb-v42-axis">
                {wavesTotal > 1 && waveNums[i] != null ? `W${waveNums[i]}·T${pt.turn}` : `T${pt.turn}`}
              </text>
            )}
          </g>
        ))}
      </svg>
    </div>
  );
}

/** 3-check benchmark ladder built from real scenario data (Target pack → Boss → Anchor depth). */
export function BenchmarkLadderDiagram({ ladder }: { ladder: BenchmarkLadder }) {
  const targetRd = typeof ladder.targetRd === 'number' ? `RD ${ladder.targetRd}` : 'default RD';
  return (
    <div className="pb-v42-ladder" data-anchor-depth={ladder.anchorDepth}>
      <div className="pb-v42-ladder-head">
        <span className="pb-v42-cap">Benchmark ladder</span>
        <span className="pb-v42-note">Real scenario library checks at target depth · {targetRd} · Ally Lv {ladder.targetLevel}</span>
      </div>
      <div className="pb-v42-ladder-track">
        {ladder.checks.map((check, index) => {
          const def = check.def;
          const readiness = check.readiness ? READINESS_LABELS[check.readiness] ?? check.readiness : null;
          return (
            <div className={`pb-v42-ladder-step${check.available ? '' : ' is-missing'}`} key={check.id}>
              <div className="pb-v42-ladder-step-head">
                <span className="pb-v42-ladder-num" aria-hidden="true">{index + 1}</span>
                <strong>{check.label}</strong>
                {def?.realmDepth != null && <span className="pb-v42-ladder-rd">RD {def.realmDepth}</span>}
              </div>
              <span className="pb-v42-ladder-name">{def ? def.name : 'Unavailable in this snapshot'}</span>
              <div className="pb-v42-ladder-tags">
                {readiness && <span className="pb-v42-chip">{readiness}</span>}
                {check.isProxy && <span className="pb-v42-chip is-proxy">Labeled proxy</span>}
                {check.scenarioId && !check.isProxy && <span className="pb-v42-chip is-data">Snapshot scenario</span>}
              </div>
              {def?.description && <span className="pb-v42-ladder-desc">{def.description}</span>}
            </div>
          );
        })}
      </div>
      {ladder.notes.length > 0 && (
        <ul className="pb-v42-notes">
          {ladder.notes.slice(0, 4).map((note, i) => <li key={i}>{note}</li>)}
        </ul>
      )}
    </div>
  );
}

export interface PlaybookOptimizerPreset {
  id: string;
  label: string;
  optimizes: string;
  sacrifices: string;
  objectiveLabel: string | null;
  weightSummary: string;
  softCost: boolean;
  hardRd: boolean;
}

/** Optimizer goal presets exported by the simulator config (auto-picks up new strategy presets). */
export function OptimizerPresetGrid({ presets, defaultId }: { presets: readonly PlaybookOptimizerPreset[]; defaultId: string }) {
  return (
    <div className="pb-v42-presets" data-preset-count={presets.length}>
      <div className="pb-v42-presets-head">
        <span className="pb-v42-cap">Optimizer goal presets</span>
        <span className="pb-v42-note">Each preset rewrites scoring weights · default: {presets.find((p) => p.id === defaultId)?.label ?? defaultId}</span>
      </div>
      <div className="pb-v42-preset-grid">
        {presets.map((preset) => (
          <div className={`pb-v42-preset${preset.id === defaultId ? ' is-default' : ''}`} key={preset.id} data-preset-id={preset.id}>
            <div className="pb-v42-preset-head">
              <strong>{preset.label}</strong>
              {preset.id === defaultId && <span className="pb-v42-chip is-default">Default</span>}
              {preset.objectiveLabel && <span className="pb-v42-chip is-objective">{preset.objectiveLabel}</span>}
            </div>
            <p className="pb-v42-preset-opt"><span aria-hidden="true">▸</span> {preset.optimizes}</p>
            {preset.sacrifices && <p className="pb-v42-preset-sac"><span aria-hidden="true">▾</span> {preset.sacrifices}</p>}
            <div className="pb-v42-preset-foot">
              <span>{preset.weightSummary}</span>
              {(preset.softCost || preset.hardRd) && (
                <span className="pb-v42-preset-flags">
                  {preset.softCost ? 'Soft cost' : ''}{preset.softCost && preset.hardRd ? ' · ' : ''}{preset.hardRd ? 'Hard RD filter' : ''}
                </span>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Objective modes, stage planning envelopes and custom scenario/depth reference. */
export function ScenarioDepthReference({
  objectives,
  scenarioCount,
  categoryCounts,
}: {
  objectives: readonly ObjectiveOption[];
  scenarioCount: number;
  categoryCounts: { label: string; count: number }[];
}) {
  return (
    <div className="pb-v42-ref">
      <div className="pb-v42-ref-col">
        <span className="pb-v42-cap">Objectives</span>
        <ul className="pb-v42-ref-list">
          {objectives.map((obj) => (
            <li key={obj.mode}><strong>{obj.label}</strong><span>{obj.description}</span></li>
          ))}
        </ul>
        <span className="pb-v42-cap pb-v42-cap-gap">Custom scenario &amp; depth</span>
        <ul className="pb-v42-ref-list">
          <li><strong>Scenario library</strong><span>{scenarioCount > 0 ? `${scenarioCount.toLocaleString('en-US')} in-game scenarios` : 'In-game scenarios'} · {categoryCounts.map((c) => `${c.label} ${c.count}`).join(' · ') || 'Realm, Story, Nether boss, Gate, Master, False God'}.</span></li>
          <li><strong>Custom encounter</strong><span>Build waves and enemy creatures in Numbers; custom encounters are labelled Custom in the simulator summary.</span></li>
          <li><strong>Realm Depth</strong><span>Teleportation Shrine depth is availability/label metadata (RD 1–99999); no enemy level curve is invented.</span></li>
        </ul>
      </div>
      <div className="pb-v42-ref-col">
        <span className="pb-v42-cap">Stage presets (advisory caps)</span>
        <div className="pb-v42-stage-list">
          {STAGE_PRESET_IDS.map((id: StagePresetId) => {
            const meta = STAGE_META[id];
            return (
              <div className="pb-v42-stage" key={id}>
                <strong>{meta.label} <em>{meta.band}</em></strong>
                <span>{meta.summary}</span>
              </div>
            );
          })}
        </div>
        <p className="pb-v42-note">Stage envelopes are planning caps for Optimize, not game restrictions; use legality checks in Checks.</p>
      </div>
    </div>
  );
}

/** Gear-mode and baseline assumption callout for benchmark numbers. */
export function BenchmarkAssumptionStrip({
  gearMode,
  baselines,
  horizon,
  level,
  difficultyLabel,
}: {
  gearMode: string;
  baselines: readonly string[];
  horizon: number;
  level: number;
  difficultyLabel: string;
}) {
  const isBenchmark = gearMode !== 'max';
  return (
    <div className="pb-v42-assume">
      <span className="pb-v42-chip is-gear">{isBenchmark ? 'Benchmark gear' : 'Max gear'}</span>
      <span className="pb-v42-assume-text">
        {isBenchmark
          ? 'Benchmark gear = max normal Artifact (T50) with all stat/trick slots, max Spell Gems, no Relics, cards, Guilds or Nether Stones.'
          : 'Max gear includes maximum gear assumptions; compare to Benchmark gear for a normalized reading.'}
      </span>
      <span className="pb-v42-assume-meta">Lv {level} · {horizon} turns · {baselines.join(', ')} · {difficultyLabel}</span>
    </div>
  );
}

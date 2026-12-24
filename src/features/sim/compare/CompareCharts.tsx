import { useMemo } from 'react';
import { fmtDamage, type MetricRow } from '../../../lib/compareReport';
import type { CompareEntry } from '../../../lib/compare';
import type { ResolvedCompareScenarioPick } from '../../../lib/sim/compareScenarios';
import type { SimResult } from '../../../lib/sim/types';
import { InfoTip } from '../../../components/InfoTip';
import {
  ChartLegend, CurveChart, OutcomeRangeBars, TurnBarsChart, type ChartTone, type OutcomeRangeRow,
} from '../replay/CombatCharts';
import type { ScenarioPanelData } from './types';

const BUILD_TONES: ChartTone[] = ['gold', 'ally', 'violet'];

function fmtPct(n: number): string {
  if (!Number.isFinite(n)) return '—';
  return `${Math.round(n * 10) / 10}%`;
}

function shortScenarioName(label: string): string {
  return label.split(/\s+—\s+/)[0]?.trim() || label;
}

/** Party/spec short name when a build name carries a " — <party/spec>" suffix. */
function shortBuildName(name: string): string {
  const trimmed = name.trim();
  const head = trimmed.split(/\s+[—–-]\s+/)[0]?.trim();
  return head || trimmed;
}

function pctOf(part: number, total: number): number {
  if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0) return 0;
  return Math.max(0, Math.min(100, (part / total) * 100));
}

interface BuildChartData {
  entry: CompareEntry;
  tone: ChartTone;
  result: SimResult | null;
  pending: boolean;
  error: string | null;
  empty: boolean;
}

interface ProfileAxis {
  key: string;
  label: string;
  definition: string;
  /** 0–100 = % of the comparison leader on this axis (0 if unavailable/not cleared). */
  pct: number[];
  /** Raw formatted value from the shared metric row (or control count). */
  text: string[];
  has: boolean[];
  leaderIdx: number;
}

function finiteCellRaw(row: MetricRow | undefined, i: number): number | null {
  const raw = row?.cells[i]?.raw;
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
}

function makeRowAxis(
  key: string,
  label: string,
  definition: string,
  row: MetricRow | undefined,
  count: number,
): ProfileAxis {
  const raws = Array.from({ length: count }, (_, i) => finiteCellRaw(row, i));
  const text = Array.from({ length: count }, (_, i) => row?.cells[i]?.text ?? '—');
  const has = raws.map((v) => v != null);
  const finite = raws
    .map((v, i) => ({ v, i }))
    .filter((x): x is { v: number; i: number } => x.v != null);
  let pct = Array.from({ length: count }, () => 0);
  let leaderIdx = -1;
  if (row && row.dir !== 'none' && finite.length > 0) {
    if (row.dir === 'max') {
      const max = Math.max(...finite.map((x) => x.v), 0);
      const lead = finite.find((x) => x.v === max);
      leaderIdx = lead ? lead.i : -1;
      pct = raws.map((v) => (v != null && max > 0 ? Math.max(0, Math.min(100, (v / max) * 100)) : 0));
    } else {
      // Lower is better (turns to clear/kill). Cells that did not clear/kill within the horizon
      // read ">N" and get 0% instead of inheriting the fallback raw turn count.
      const cleared = finite.filter((x) => !text[x.i]?.startsWith('>'));
      if (cleared.length > 0) {
        const min = Math.min(...cleared.map((x) => x.v));
        const lead = cleared.find((x) => x.v === min);
        leaderIdx = lead ? lead.i : -1;
        pct = raws.map((v, i) => {
          if (v == null || text[i]?.startsWith('>')) return 0;
          if (v <= 0) return 100;
          return min > 0 ? Math.max(0, Math.min(100, (min / v) * 100)) : 0;
        });
      } else {
        leaderIdx = finite[0]?.i ?? -1;
      }
    }
  }
  return { key, label, definition, pct, text, has, leaderIdx };
}

function makeControlAxis(panel: ScenarioPanelData, count: number): ProfileAxis {
  const raws = Array.from({ length: count }, (_, i) => {
    const mech = panel.outcome.mechanisms.find((m) => m.index === i);
    if (!mech) return 0;
    return Math.max(0, mech.counts.debuffs ?? 0) + Math.max(0, mech.counts.statusApplications ?? 0);
  });
  const max = Math.max(...raws, 0);
  const leaderIdx = max > 0 ? raws.findIndex((v) => v === max) : 0;
  return {
    key: 'control',
    label: 'Control',
    definition: 'Debuffs applied + status applications in the expected run (info only — not scored).',
    pct: raws.map((v) => (max > 0 ? Math.max(0, Math.min(100, (v / max) * 100)) : 0)),
    text: raws.map((v) => `${v} ctrl`),
    has: panel.columns.slice(0, count).map((c) => !!c.result),
    leaderIdx,
  };
}

function buildProfileAxes(panel: ScenarioPanelData, count: number): ProfileAxis[] {
  const byKey = new Map(panel.rows.map((row) => [row.key, row]));
  return [
    makeRowAxis(
      'damage',
      'Damage',
      panel.isClear
        ? 'Damage credited toward clearing the encounter in the expected outcome (same as the Damage to clear arena row).'
        : 'Expected damage dealt over the horizon (same as the Expected damage arena row).',
      byKey.get('exp'),
      count,
    ),
    makeRowAxis(
      'reliability',
      'Reliability',
      'Consistency: worst-case damage as a percentage of expected damage (capped 0–100).',
      byKey.get('cons'),
      count,
    ),
    makeRowAxis(
      'survival',
      'Survival',
      'Team HP remaining at the end of the horizon (share of party max HP).',
      byKey.get('surv'),
      count,
    ),
    makeRowAxis(
      'tempo',
      'Tempo',
      panel.isClear
        ? 'Turns to clear (lower is better). Builds that did not clear within the horizon score 0 on this axis.'
        : 'Turns to kill the dummy (lower is better). Builds that did not kill within the horizon score 0 on this axis.',
      byKey.get('ttk'),
      count,
    ),
    makeRowAxis(
      'speed',
      'Speed',
      'Average final party Speed (drives turn order).',
      byKey.get('speed'),
      count,
    ),
    makeControlAxis(panel, count),
  ];
}

const RADAR_CX = 150;
const RADAR_CY = 124;
const RADAR_R = 80;
const RADAR_W = 300;
const RADAR_H = 248;

function radarAngle(index: number, count: number): number {
  return -Math.PI / 2 + (index * 2 * Math.PI) / Math.max(1, count);
}

function radarPoint(index: number, pct: number, count: number): [number, number] {
  const angle = radarAngle(index, count);
  const r = (RADAR_R * Math.max(0, Math.min(100, pct))) / 100;
  return [RADAR_CX + Math.cos(angle) * r, RADAR_CY + Math.sin(angle) * r];
}

function radarPolygon(pcts: number[] | null, axisCount: number, ringPct = 100): string {
  return Array.from({ length: axisCount }, (_, ai) => {
    const pct = pcts ? pcts[ai] ?? 0 : ringPct;
    const [x, y] = radarPoint(ai, pct, axisCount);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
}

function radarLabelPos(index: number, count: number): { x: number; y: number; anchor: 'start' | 'middle' | 'end' } {
  const angle = radarAngle(index, count);
  const radius = RADAR_R + 17;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const x = RADAR_CX + cos * radius;
  const y = RADAR_CY + sin * radius + (sin < -0.7 ? -2 : sin > 0.7 ? 10 : 4);
  const anchor = cos > 0.3 ? 'start' : cos < -0.3 ? 'end' : 'middle';
  return { x, y, anchor };
}

/**
 * Arena charts: per-build HP curves + worst→best ranges, per-turn damage
 * comparison, and a clickable scenario × build heatmap with lead-share bars.
 * Every value comes from the same cached evaluations as the arena verdict.
 */
export function CompareCharts({
  entries, panel, picks, panelByKey, activeKey, onSelectScenario,
}: {
  entries: CompareEntry[];
  panel: ScenarioPanelData;
  picks: ResolvedCompareScenarioPick[];
  panelByKey: Map<string, ScenarioPanelData>;
  activeKey: string;
  onSelectScenario: (key: string) => void;
}) {
  const builds = useMemo<BuildChartData[]>(() => entries.map((entry, i) => {
    const col = panel.columns[i];
    const pending = panel.outcome.pending || panel.pendingIndices.includes(i) || !col?.result;
    return {
      entry,
      tone: BUILD_TONES[i % BUILD_TONES.length]!,
      result: col?.result ?? null,
      pending: !!pending && !col?.error && !col?.empty,
      error: col?.error ?? null,
      empty: !!col?.empty || panel.outcome.cells[i]?.status === 'empty',
    };
  }), [entries, panel]);

  const results = builds.map((b) => b.result);
  const hasAnyResult = results.some((r): r is SimResult => !!r);
  if (entries.length === 0) return null;

  const maxTurns = Math.max(0, ...results.map((r) => (r ? Math.max(r.expected.damagePerTurn.length, r.best.damagePerTurn.length, r.worst.damagePerTurn.length) : 0)));
  const turnLabels = Array.from({ length: maxTurns }, (_, i) => i + 1);
  const turnSeries = builds.map((b, i) => ({
    key: b.entry.key,
    label: shortBuildName(b.entry.name),
    tone: b.tone,
    values: results[i]?.expected.damagePerTurn ?? [],
  }));
  const isClearProfile = panel.pick.profile === 'clear';

  // Q3-C profile radar + benchmark ladder: built from the active scenario's own evaluated
  // metric rows (same values as the arena bars) + info-only mechanism counters.
  const axes = buildProfileAxes(panel, entries.length);
  const hasResult = builds.map((b) => !!b.result);
  const radarAria = `Profile radar relative to comparison leader: ${builds.map((b, i) => `${b.entry.name}: ${axes.map((a) => `${a.label} ${Math.round(a.pct[i] ?? 0)}%`).join(', ')}`).join('; ')}`;
  const radarTipFor = (i: number): string => {
    if (!hasResult[i]) return builds[i]?.error ?? 'Evaluating…';
    return `${axes.map((a) => `${a.label} ${a.text[i]} (${Math.round(a.pct[i] ?? 0)}% of leader)`).join(' · ')} — normalized relative to the best build in this scenario; Control is info only.`;
  };
  const axisLeaderText = (axis: ProfileAxis): string => {
    if (axis.leaderIdx >= 0) return axis.text[axis.leaderIdx] ?? '—';
    const first = axis.has.indexOf(true);
    return first >= 0 ? axis.text[first] ?? '—' : '—';
  };

  // Scenario × build heatmap + lead-share counts.
  const counts = entries.map(() => ({ best: 0, tied: 0, pareto: 0, dominated: 0, pending: 0, other: 0 }));
  for (const pick of picks) {
    const p = panelByKey.get(pick.key);
    entries.forEach((_, i) => {
      const cell = p?.outcome.cells[i];
      if (!p || p.outcome.pending || !cell || cell.status === 'pending') counts[i]!.pending += 1;
      else if (cell.status === 'best') counts[i]!.best += 1;
      else if (cell.status === 'best-tied') counts[i]!.tied += 1;
      else if (cell.status === 'pareto') counts[i]!.pareto += 1;
      else if (cell.status === 'dominated') counts[i]!.dominated += 1;
      else counts[i]!.other += 1;
    });
  }
  const denominator = Math.max(1, picks.length);

  return (
    <section className="compare-viz" aria-label="Visual comparison charts">
      <div className="compare-viz-head">
        <span className="obs-kicker">Visual breakdown</span>
        <span className="compare-viz-meta">
          Expected curves · worst→best range · heatmap · radar + ladder · {picks.length} scenario{picks.length === 1 ? '' : 's'}
        </span>
      </div>

      <div className="compare-viz-grid" style={{ ['--viz-cols' as string]: Math.max(1, entries.length) }}>
        {builds.map((b, i) => {
          const result = b.result;
          const exp = result?.expected;
          const turns = exp ? exp.perTurn.map((pt) => pt.turn) : [];
          const series = exp && result ? [
            { key: 'team', label: 'Team HP', tone: 'ally' as ChartTone, values: exp.perTurn.map((pt) => pt.teamHpRemainingPct) },
            { key: 'best', label: 'Best team', tone: 'gold' as ChartTone, dashed: true, values: result.best.perTurn.map((pt) => pt.teamHpRemainingPct) },
            { key: 'worst', label: 'Worst team', tone: 'muted' as ChartTone, dashed: true, values: result.worst.perTurn.map((pt) => pt.teamHpRemainingPct) },
            { key: 'enemy', label: 'Enemy HP', tone: 'enemy' as ChartTone, values: exp.perTurn.map((pt) => pt.enemyHpRemainingPct) },
          ] : [];
          const rangeRows: OutcomeRangeRow[] = result ? [
            {
              key: 'dmg',
              label: isClearProfile ? 'Damage credited' : 'Damage',
              worst: result.worst.totalDamage,
              expected: result.expected.totalDamage,
              best: result.best.totalDamage,
              format: fmtDamage,
            },
            {
              key: 'hp',
              label: 'Team HP left',
              worst: result.worst.teamHpRemainingPct,
              expected: result.expected.teamHpRemainingPct,
              best: result.best.teamHpRemainingPct,
              format: fmtPct,
              max: 100,
            },
            ...(result.worst.deaths > 0 || result.expected.deaths > 0 || result.best.deaths > 0 ? [{
              key: 'deaths',
              label: 'Deaths',
              worst: result.worst.deaths,
              expected: result.expected.deaths,
              best: result.best.deaths,
              format: (n: number) => `${Math.round(n)}`,
              max: Math.max(1, result.worst.deaths, result.expected.deaths, result.best.deaths),
            }] : []),
          ] : [];

          return (
            <article
              key={b.entry.key}
              className={`compare-viz-card is-tone-${b.tone}`}
              data-build-key={b.entry.key}
              aria-label={`${b.entry.name} curves and outcomes`}
            >
              <header className="compare-viz-card-head">
                <span className="compare-viz-swatch" aria-hidden="true" />
                <strong>{b.entry.name}</strong>
                {result && (
                  <span className="compare-viz-card-meta">
                    {result.expected.perTurn.length} turn{result.expected.perTurn.length === 1 ? '' : 's'}
                  </span>
                )}
              </header>
              {result && exp && series.length > 0 ? (
                <>
                  <div className="compare-viz-chart-block">
                    <span className="compare-viz-chart-label">HP by turn</span>
                    <CurveChart
                      series={series}
                      turns={turns}
                      height={64}
                      includeStart
                      ariaLabel={`${b.entry.name} HP by turn from 100% start: ${exp.perTurn.map((pt, ti) => `T${pt.turn} team ${pt.teamHpRemainingPct}% enemy ${pt.enemyHpRemainingPct}%`).join('; ')}`}
                    />
                    <ChartLegend
                      items={[
                        { key: 'team', label: 'Team', tone: 'ally' },
                        { key: 'enemy', label: 'Enemy', tone: 'enemy' },
                        { key: 'range', label: 'Best / worst team', tone: 'gold', dashed: true },
                      ]}
                    />
                  </div>
                  <div className="compare-viz-chart-block">
                    <span className="compare-viz-chart-label">Worst → best</span>
                    <OutcomeRangeBars rows={rangeRows} />
                  </div>
                </>
              ) : (
                <p className="compare-viz-placeholder">
                  {b.error ? b.error : b.empty ? 'No creatures — not charted.' : b.pending ? 'Evaluating…' : 'No data for this scenario.'}
                </p>
              )}
            </article>
          );
        })}
      </div>

      <div className="compare-viz-row">
        <div className="compare-viz-card compare-viz-turncard">
          <div className="compare-viz-card-head">
            <strong>Damage per turn</strong>
            <span className="compare-viz-card-meta">
              expected{isClearProfile ? ' credited' : ''}{maxTurns > 0 ? ` · peak ${fmtDamage(Math.max(0, ...results.flatMap((r) => r?.expected.damagePerTurn ?? [])))}` : ''}
            </span>
          </div>
          {hasAnyResult && maxTurns > 0 ? (
            <TurnBarsChart
              series={turnSeries}
              turns={turnLabels}
              height={62}
              formatValue={fmtDamage}
              ariaLabel={`Expected damage per turn by build in ${panel.pick.label}`}
            />
          ) : (
            <p className="compare-viz-placeholder">{panel.outcome.pending ? 'Evaluating…' : 'No turn damage recorded.'}</p>
          )}
        </div>

        <div className="compare-viz-card compare-viz-heatcard">
          <div className="compare-viz-card-head">
            <strong>Scenario heatmap</strong>
            <span className="compare-viz-card-meta">tap a cell to switch scenario</span>
          </div>
          <div className="cv-heat-scroll">
            <div
              className="cv-heat"
              role="grid"
              aria-label="Scenario by build outcome heatmap"
              style={{ ['--heat-cols' as string]: Math.max(1, entries.length) }}
            >
            <div className="cv-heat-row cv-heat-headrow" role="row">
              <span className="cv-heat-corner" role="columnheader">Scenario</span>
              {entries.map((entry, i) => {
                const shortName = shortBuildName(entry.name);
                return (
                  <span key={entry.key} role="columnheader" className={`cv-heat-colhead is-tone-${BUILD_TONES[i % BUILD_TONES.length]}`}>
                    {shortName !== entry.name ? (
                      <InfoTip
                        plain
                        content={entry.name}
                        label={`${entry.name} — full build name`}
                        triggerClassName="cv-heat-colhead-btn"
                      >
                        {shortName}
                      </InfoTip>
                    ) : entry.name}
                  </span>
                );
              })}
            </div>
            {picks.map((pick) => {
              const p = panelByKey.get(pick.key);
              const active = pick.key === activeKey;
              return (
                <div
                  key={pick.key}
                  className={`cv-heat-row${active ? ' is-active' : ''}`}
                  role="row"
                  data-scenario-key={pick.key}
                >
                  <button
                    type="button"
                    role="rowheader"
                    className="cv-heat-scenario"
                    onClick={() => onSelectScenario(pick.key)}
                    aria-pressed={active}
                    aria-label={`Select scenario ${pick.label}`}
                  >
                    {shortScenarioName(pick.label)}
                  </button>
                  {entries.map((entry, i) => {
                    const cell = p?.outcome.cells[i];
                    const status = p?.outcome.pending || !cell ? 'pending' : cell.status;
                    const keyNum = cell?.keyNumbers?.[0];
                    return (
                      <button
                        key={entry.key}
                        type="button"
                        role="gridcell"
                        className={`cv-heat-cell is-${status}${active ? ' is-active-scenario' : ''}`}
                        onClick={() => onSelectScenario(pick.key)}
                        aria-pressed={active}
                        aria-label={`${entry.name} in ${pick.label}: ${cell?.label ?? 'Evaluating'}`}
                        data-build-key={entry.key}
                        data-status={status}
                      >
                        <span className="cv-heat-status">{cell?.label ?? 'Evaluating…'}</span>
                        <span className="cv-heat-sub">
                          {status === 'pending'
                            ? '…'
                            : keyNum
                              ? `${keyNum.label} ${keyNum.text}`
                              : cell
                                ? `${cell.leads} lead${cell.leads === 1 ? '' : 's'}`
                                : '—'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
            </div>
          </div>
          <div className="cv-scorebars" aria-label="Scenario lead share by build">
            {entries.map((entry, i) => {
              const c = counts[i]!;
              const bestW = pctOf(c.best, denominator);
              const tiedW = pctOf(c.tied, denominator);
              return (
                <div key={entry.key} className="cv-scorebar-row">
                  <span className="cv-scorebar-name">
                    {shortBuildName(entry.name) !== entry.name ? (
                      <InfoTip
                        plain
                        content={entry.name}
                        label={`${entry.name} — full build name`}
                        triggerClassName="cv-scorebar-name-btn"
                      >
                        {shortBuildName(entry.name)}
                      </InfoTip>
                    ) : entry.name}
                  </span>
                  <span
                    className="cv-scorebar-track"
                    role="img"
                    aria-label={`${entry.name}: best in ${c.best}, best tied in ${c.tied}, pareto ${c.pareto}, pending ${c.pending} of ${picks.length} scenarios`}
                  >
                    <span className={`is-best is-tone-${BUILD_TONES[i % BUILD_TONES.length]}`} style={{ width: `${bestW}%` }} />
                    <span className="is-tied" style={{ width: `${tiedW}%` }} />
                  </span>
                  <span className="cv-scorebar-text">
                    {c.best} lead{c.best === 1 ? '' : 's'} · {c.tied} tie{c.tied === 1 ? '' : 's'}
                  </span>
                </div>
              );
            })}
            <ChartLegend
              className="cv-heat-legend"
              items={[
                { key: 'best', label: 'Best', tone: 'gold' },
                { key: 'tied', label: 'Best · tied', tone: 'ally' },
                { key: 'pareto', label: 'Pareto', tone: 'violet' },
                { key: 'dominated', label: 'Dominated', tone: 'enemy' },
              ]}
            />
          </div>
        </div>
      </div>

      <div className="compare-viz-row compare-viz-row-profile">
        <div className="compare-viz-card compare-viz-radar-card" aria-label="Profile radar">
          <div className="compare-viz-card-head">
            <strong>Profile radar</strong>
            <span className="compare-viz-card-meta">% of scenario leader · {axes.length} axes</span>
          </div>
          <div className="cv-radar-wrap">
            <svg className="cv-radar" viewBox={`0 0 ${RADAR_W} ${RADAR_H}`} role="img" aria-label={radarAria}>
              <g className="cv-radar-rings" aria-hidden="true">
                {[25, 50, 75, 100].map((ring) => (
                  <polygon key={ring} points={radarPolygon(null, axes.length, ring)} />
                ))}
              </g>
              <g className="cv-radar-spokes" aria-hidden="true">
                {axes.map((axis, ai) => {
                  const [x, y] = radarPoint(ai, 100, axes.length);
                  return <line key={axis.key} x1={RADAR_CX} y1={RADAR_CY} x2={x} y2={y} />;
                })}
              </g>
              {builds.map((b, i) => {
                if (!hasResult[i]) return null;
                return (
                  <g key={b.entry.key} className={`cv-radar-build is-tone-${b.tone}`}>
                    <polygon
                      points={radarPolygon(axes.map((axis) => axis.pct[i] ?? 0), axes.length)}
                      className={`cv-radar-poly is-tone-${b.tone}`}
                    />
                    {axes.map((axis, ai) => {
                      const [x, y] = radarPoint(ai, axis.pct[i] ?? 0, axes.length);
                      return <circle key={axis.key} cx={x} cy={y} r="2.2" className={`cv-radar-dot is-tone-${b.tone}`} />;
                    })}
                  </g>
                );
              })}
              <g className="cv-radar-labels" aria-hidden="true">
                {axes.map((axis, ai) => {
                  const pos = radarLabelPos(ai, axes.length);
                  return (
                    <text key={axis.key} x={pos.x} y={pos.y} textAnchor={pos.anchor}>
                      {axis.label}
                    </text>
                  );
                })}
              </g>
            </svg>
            <div className="cv-radar-side">
              {builds.map((b, i) => {
                const meanPct = axes.length > 0
                  ? Math.round(axes.reduce((sum, axis) => sum + (axis.pct[i] ?? 0), 0) / axes.length)
                  : 0;
                const displayName = shortBuildName(b.entry.name);
                const fullTip = displayName !== b.entry.name
                  ? `${b.entry.name} — ${radarTipFor(i)}`
                  : radarTipFor(i);
                return (
                  <InfoTip
                    key={b.entry.key}
                    plain
                    content={fullTip}
                    label={`${b.entry.name} profile values`}
                    triggerClassName="cv-radar-legend-row"
                  >
                    <i className={`cv-radar-swatch is-tone-${b.tone}`} aria-hidden="true" />
                    <span className="cv-radar-name">{displayName}</span>
                    <strong>{hasResult[i] ? `${meanPct}%` : '—'}</strong>
                  </InfoTip>
                );
              })}
              <span className="cv-radar-side-note">mean of axes · not an official game score</span>
            </div>
          </div>
          <p className="cv-radar-note">100 = comparison leader on each axis · Control is info only, not scored.</p>
        </div>

        <div className="compare-viz-card compare-viz-benchcard" aria-label="Benchmark ladder">
          <div className="compare-viz-card-head">
            <strong>Benchmark ladder</strong>
            <span className="compare-viz-card-meta">bar = % of leader · tick = start</span>
          </div>
          <div className="cv-bench" role="list">
            {axes.map((axis) => {
              const tip = `${axis.label}: ${builds.map((b, i) => `${b.entry.name} ${axis.text[i]} (${Math.round(axis.pct[i] ?? 0)}% of leader)`).join(' · ')}. ${axis.definition}`;
              const startPct = hasResult[0] ? Math.max(0, Math.min(100, axis.pct[0] ?? 0)) : null;
              return (
                <div key={axis.key} className="cv-bench-row" role="listitem">
                  <InfoTip
                    plain
                    content={tip}
                    label={`${axis.label} benchmark values`}
                    triggerClassName="cv-bench-label"
                  >
                    {axis.label}
                  </InfoTip>
                  <div className="cv-bench-track" role="img" aria-label={tip}>
                    {builds.map((b, i) => {
                      const pct = hasResult[i] ? Math.max(0, Math.min(100, axis.pct[i] ?? 0)) : 0;
                      return (
                        <span
                          key={b.entry.key}
                          className={`cv-bench-bar is-tone-${b.tone}`}
                          style={{ width: `${pct > 0 ? Math.max(2, pct) : 0}%` }}
                          aria-hidden="true"
                        />
                      );
                    })}
                    {startPct != null && (
                      <span className="cv-bench-tick" style={{ left: `${startPct}%` }} aria-hidden="true" />
                    )}
                  </div>
                  <span className="cv-bench-val">{axisLeaderText(axis)}</span>
                </div>
              );
            })}
          </div>
          <div className="cv-bench-legend">
            <span className="cv-bench-legend-item"><i className="cv-bench-tick-sample" aria-hidden="true" /> starting build</span>
            <span className="cv-bench-legend-item">right = scenario leader value</span>
            <span className="cv-bench-legend-item">tap an axis label for exact values</span>
          </div>
        </div>
      </div>
    </section>
  );
}

export default CompareCharts;

import { useId } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import './charts.css';

/* ==========================================================================
 * Lightweight inline SVG / CSS combat charts shared by Compare, Numbers and
 * Replay. No chart dependency; flat Industrial look; 11px type floor.
 * ========================================================================== */

export type ChartTone = 'gold' | 'ally' | 'enemy' | 'violet' | 'info' | 'muted' | 'status';

export interface CurveSeries {
  key: string;
  label: string;
  tone: ChartTone;
  values: (number | null)[];
  dashed?: boolean;
}

export interface ChartLegendItem {
  key: string;
  label: string;
  tone: ChartTone;
  dashed?: boolean;
}

export function ChartLegend({ items, className = '' }: { items: ChartLegendItem[]; className?: string }) {
  return (
    <div className={`cc-legend ${className}`.trim()}>
      {items.map((item) => (
        <span key={item.key} className={`cc-legend-item is-${item.tone}${item.dashed ? ' is-dashed' : ''}`}>
          <i aria-hidden="true" />
          {item.label}
        </span>
      ))}
    </div>
  );
}

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

function pointList(values: (number | null)[]): string {
  const n = Math.max(1, values.length);
  const pts: string[] = [];
  values.forEach((raw, i) => {
    if (raw == null || !Number.isFinite(raw)) return;
    const x = n > 1 ? (i / (n - 1)) * 100 : 100;
    const y = 100 - clampPct(raw);
    pts.push(`${x.toFixed(2)},${y.toFixed(2)}`);
  });
  return pts.join(' ');
}

/** 0–100% multi-series line chart (HP curves etc.) with fixed percent axis. */
export function CurveChart({
  series, turns, ariaLabel, height = 74, showAxis = true, includeStart = false, startValue = 100,
}: {
  series: CurveSeries[];
  turns?: number[];
  ariaLabel: string;
  height?: number;
  showAxis?: boolean;
  /** Prepend a run-start point (default 100%) so single-turn runs and curves begin at start. */
  includeStart?: boolean;
  startValue?: number;
}) {
  const firstTurn = turns && turns.length > 0 ? turns[0] : 1;
  const lastTurn = turns && turns.length > 0 ? turns[turns.length - 1] : 1;
  const plotSeries = includeStart
    ? series.map((s) => ({ ...s, values: [startValue, ...s.values] }))
    : series;
  return (
    <div className="cc-curve" role="img" aria-label={ariaLabel}>
      <div className="cc-curve-plot" style={{ height: `${height}px` } as CSSProperties}>
        <svg className="cc-curve-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <line x1="0" y1="50" x2="100" y2="50" className="cc-grid" vectorEffect="non-scaling-stroke" />
          <line x1="0" y1="0" x2="100" y2="0" className="cc-grid" vectorEffect="non-scaling-stroke" />
          {plotSeries.map((s) => (
            <polyline
              key={s.key}
              points={pointList(s.values)}
              className={`cc-line is-${s.tone}${s.dashed ? ' is-dashed' : ''}`}
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>
        {showAxis && (
          <>
            <span className="cc-axis is-top" aria-hidden="true">100%</span>
            <span className="cc-axis is-bottom" aria-hidden="true">0%</span>
          </>
        )}
      </div>
      {turns && turns.length > 0 && (
        <div className="cc-curve-x" aria-hidden="true">
          <span>{includeStart ? 'Start' : `T${firstTurn}`}</span>
          {lastTurn !== firstTurn || includeStart ? <span>T{lastTurn}</span> : null}
        </div>
      )}
    </div>
  );
}

export interface OutcomeRangeRow {
  key: string;
  label: string;
  worst: number | null;
  expected: number | null;
  best: number | null;
  format: (n: number) => string;
  /** Fixed axis maximum (e.g. 100 for percentages). Defaults to the row maximum. */
  max?: number;
}

function finiteOrNull(v: number | null | undefined): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** Worst → best range track with the expected run marked. */
export function OutcomeRangeBars({ rows }: { rows: OutcomeRangeRow[] }) {
  return (
    <div className="cc-range" role="list">
      {rows.map((row) => {
        const worst = finiteOrNull(row.worst);
        const expected = finiteOrNull(row.expected);
        const best = finiteOrNull(row.best);
        const maxRaw = row.max ?? Math.max(worst ?? 0, expected ?? 0, best ?? 0, 1);
        const max = maxRaw > 0 ? maxRaw : 1;
        const lo = Math.min(...[worst, expected, best].filter((v): v is number => v != null), max);
        const hi = Math.max(...[worst, expected, best].filter((v): v is number => v != null), 0);
        const startPct = clampPct((Math.min(worst ?? lo, best ?? lo) / max) * 100);
        const endPct = clampPct((Math.max(worst ?? hi, best ?? hi) / max) * 100);
        const expPct = expected != null ? clampPct((expected / max) * 100) : null;
        const text = (v: number | null) => (v == null ? '—' : row.format(v));
        const aria = `${row.label}: worst ${text(worst)}, expected ${text(expected)}, best ${text(best)}`;
        return (
          <div key={row.key} className="cc-range-row" role="listitem">
            <div className="cc-range-head">
              <span className="cc-range-label">{row.label}</span>
              <span className="cc-range-values">
                <span><em>W</em> {text(worst)}</span>
                <strong><em>E</em> {text(expected)}</strong>
                <span><em>B</em> {text(best)}</span>
              </span>
            </div>
            <div className="cc-range-track" role="img" aria-label={aria}>
              <span
                className="cc-range-span"
                style={{ left: `${Math.min(startPct, endPct)}%`, width: `${Math.max(1, Math.abs(endPct - startPct))}%` }}
                aria-hidden="true"
              />
              {expPct != null && <span className="cc-range-mark" style={{ left: `${expPct}%` }} aria-hidden="true" />}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export interface TurnBarSeries {
  key: string;
  label: string;
  tone: ChartTone;
  values: (number | null)[];
}

/** Per-turn bars: grouped (damage vs taken, builds side by side) or stacked (statuses). */
export function TurnBarsChart({
  series, turns, stacked = false, ariaLabel, height = 64, formatValue, minColPx,
}: {
  series: TurnBarSeries[];
  turns: number[];
  stacked?: boolean;
  ariaLabel: string;
  height?: number;
  formatValue?: (n: number) => string;
  minColPx?: number;
}) {
  const n = Math.max(1, turns.length, ...series.map((s) => s.values.length));
  const turnLabels = Array.from({ length: n }, (_, i) => (
    i < turns.length
      ? turns[i]!
      : turns.length > 0
        ? turns[turns.length - 1]! + (i - turns.length + 1)
        : i + 1
  ));
  const length = n;
  const val = (s: TurnBarSeries, i: number) => {
    const v = s.values[i];
    return typeof v === 'number' && Number.isFinite(v) ? Math.max(0, v) : 0;
  };
  let max = 0;
  let total = 0;
  for (let i = 0; i < length; i += 1) {
    if (stacked) {
      let sum = 0;
      for (const s of series) sum += val(s, i);
      total += sum;
      if (sum > max) max = sum;
    } else {
      for (const s of series) {
        const v = val(s, i);
        total += v;
        if (v > max) max = v;
      }
    }
  }
  const peak = Math.max(1, max);
  const fmt = formatValue ?? ((v: number) => Math.round(v).toLocaleString('en-US'));
  const colMin = minColPx ?? (stacked ? 18 : Math.max(26, series.length * 7 + 10));
  const columnCount = n;
  return (
    <div className="cc-turnbars" role="img" aria-label={`${ariaLabel} · peak ${fmt(max)} · total ${fmt(total)}`}>
      <div className="cc-tb-scroll">
        <div
          className="cc-tb-inner"
          style={{
            gridTemplateColumns: `repeat(${columnCount}, minmax(${colMin}px, 1fr))`,
            minWidth: `${columnCount * colMin}px`,
          }}
        >
          {Array.from({ length: columnCount }, (_, i) => {
            const turn = turnLabels[i] ?? i + 1;
            if (stacked) {
              const stackTotal = series.reduce((sum, s) => sum + val(s, i), 0);
              return (
                <div key={`t-${turn}`} className="cc-tb-group">
                  <div className="cc-tb-plot" style={{ height: `${height}px` }}>
                    <div className="cc-tb-stack">
                      {[...series].reverse().map((s) => {
                        const v = val(s, i);
                        if (v <= 0) return null;
                        return (
                          <span
                            key={s.key}
                            className={`cc-tb-seg is-${s.tone}`}
                            style={{ height: `${(v / peak) * 100}%` }}
                            aria-hidden="true"
                          />
                        );
                      })}
                    </div>
                    <span className="sr-only">{`Turn ${turn}: ${series.map((s) => `${s.label} ${fmt(val(s, i))}`).join(', ')}`}</span>
                  </div>
                  <div className="cc-tb-turn" aria-hidden="true">{turnLabels.length <= 14 || i % 2 === 0 || i === columnCount - 1 ? `T${turn}` : ''}</div>
                  {stackTotal === 0 && <span className="sr-only">no change</span>}
                </div>
              );
            }
            return (
              <div key={`t-${turn}`} className="cc-tb-group">
                <div className="cc-tb-plot" style={{ height: `${height}px` }}>
                  <div className="cc-tb-bars">
                    {series.map((s) => {
                      const v = val(s, i);
                      return (
                        <span
                          key={s.key}
                          className={`cc-tb-bar is-${s.tone}`}
                          style={{ height: v > 0 ? `${Math.max(3, (v / peak) * 100)}%` : '0%' }}
                          aria-hidden="true"
                        />
                      );
                    })}
                  </div>
                </div>
                <div className="cc-tb-turn" aria-hidden="true">{turnLabels.length <= 14 || i % 2 === 0 || i === columnCount - 1 ? `T${turn}` : ''}</div>
              </div>
            );
          })}
        </div>
      </div>
      {series.length > 0 && (
        <ChartLegend
          className="cc-turnbars-legend"
          items={series.map((s) => ({ key: s.key, label: s.label, tone: s.tone }))}
        />
      )}
    </div>
  );
}

export interface ContributionRow {
  key: string;
  label: string;
  value: number;
  tone?: ChartTone;
  /** Optional secondary text shown after the formatted value (e.g. "34%"). */
  meta?: string;
  icon?: ReactNode;
}

/** Compact horizontal bar list for contributions / event counts. */
export function ContributionBars({
  rows, format, emptyText = 'No data for this run.', ariaLabel,
}: {
  rows: ContributionRow[];
  format?: (n: number) => string;
  emptyText?: string;
  ariaLabel: string;
}) {
  if (rows.length === 0) return <p className="cc-empty">{emptyText}</p>;
  const max = Math.max(1, ...rows.map((r) => (Number.isFinite(r.value) ? r.value : 0)));
  const fmt = format ?? ((v: number) => Math.round(v).toLocaleString('en-US'));
  return (
    <ul className="cc-bars" aria-label={ariaLabel}>
      {rows.map((row) => (
        <li key={row.key} className={`cc-bar-row${row.tone ? ` is-${row.tone}` : ''}`}>
          <span className="cc-bar-label">
            {row.icon}{row.label}
          </span>
          <span className="cc-bar-track" aria-hidden="true">
            <span style={{ width: `${Math.max(row.value > 0 ? 3 : 0, (Math.max(0, row.value) / max) * 100)}%` }} />
          </span>
          <span className="cc-bar-value">
            {fmt(row.value)}{row.meta ? <em> · {row.meta}</em> : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

export interface StackSegment {
  key: string;
  label: string;
  value: number;
  tone: ChartTone;
}

/** Single flat composition bar with optional value legend. */
export function MiniStackedBar({
  segments, format, ariaLabel, showLegend = true,
}: {
  segments: StackSegment[];
  format?: (n: number) => string;
  ariaLabel: string;
  showLegend?: boolean;
}) {
  const total = segments.reduce((sum, s) => sum + (Number.isFinite(s.value) && s.value > 0 ? s.value : 0), 0);
  const fmt = format ?? ((v: number) => Math.round(v).toLocaleString('en-US'));
  if (total <= 0) return <p className="cc-empty">No damage recorded.</p>;
  const visible = segments.filter((s) => s.value > 0);
  const summary = visible.map((s) => `${s.label} ${fmt(s.value)}`).join(', ');
  return (
    <div className="cc-stack-wrap">
      <div className="cc-stack" role="img" aria-label={`${ariaLabel}: ${summary}`}>
        {visible.map((s) => (
          <span
            key={s.key}
            className={`cc-stack-seg is-${s.tone}`}
            style={{ width: `${Math.max(1.5, (s.value / total) * 100)}%` }}
          />
        ))}
      </div>
      {showLegend && (
        <div className="cc-stack-legend">
          {visible.map((s) => (
            <span key={s.key} className={`cc-legend-item is-${s.tone}`}>
              <i aria-hidden="true" />
              {s.label} <strong>{fmt(s.value)}</strong> <em>{Math.round((s.value / total) * 100)}%</em>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/** Tiny sparkline-style progress track used inside table/chart cards. */
export function InlineMeter({ value, max, tone = 'gold', label }: { value: number; max: number; tone?: ChartTone; label?: string }) {
  const id = useId();
  const pct = clampPct(max > 0 ? (value / max) * 100 : 0);
  return (
    <span className={`cc-meter is-${tone}`} role="img" aria-label={label ?? `${Math.round(pct)}%`}>
      <span style={{ width: `${pct}%` }} aria-hidden="true" />
      <span id={id} className="sr-only">{label ?? `${Math.round(pct)}%`}</span>
    </span>
  );
}

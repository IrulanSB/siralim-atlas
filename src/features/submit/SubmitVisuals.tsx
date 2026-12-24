/**
 * Visual pre-submit summary building blocks for the Submit page.
 *
 * - SubmitReadinessMeter: segmented checks bar + per-check state chips + field completion bars.
 * - SubmitBenchmarkContext: benchmark scope chips (default benchmarks vs saved Numbers scenario).
 * - SubmitEncounterPanel: objective bars + Realm Instability scale (uses real sim metadata).
 * Nothing here invents values: every number comes from the checks, evidence summary or sim metadata.
 */
import type { ReactNode } from 'react';
import { AlertTriangle, Check, Info, ShieldCheck, XCircle } from 'lucide-react';
import type { SharedBuildEvidence } from '../../lib/types';
import { DEFAULT_SIM_OPTIONS } from '../../lib/sim/types';

export interface SubmitCheckLike {
  id: string;
  label: string;
  state: 'ok' | 'warn' | 'bad';
  detail: string;
}

export interface SubmitInstabilityInfo {
  level: number;
  statusLabel: string;
  summary: string;
}

function stateIcon(state: SubmitCheckLike['state'], size = 12): ReactNode {
  if (state === 'ok') return <Check size={size} aria-hidden="true" />;
  if (state === 'warn') return <AlertTriangle size={size} aria-hidden="true" />;
  return <XCircle size={size} aria-hidden="true" />;
}

function clampPct(n: number): number {
  return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n * 10) / 10)) : 0;
}

function fmtPct(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return `${Math.round(value * 10) / 10}%`;
}

function fmtNum(value: number | null | undefined, digits = 1): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return value.toLocaleString('en-US', { maximumFractionDigits: digits });
}

/** Segmented check bar + chips + completion bars (compact rail or full checks header). */
export function SubmitReadinessMeter({
  rows,
  ready,
  requiredDone,
  requiredTotal,
  moreFilled,
  moreTotal,
  compact = false,
}: {
  rows: readonly SubmitCheckLike[];
  ready: boolean;
  requiredDone: number;
  requiredTotal: number;
  moreFilled: number;
  moreTotal: number;
  compact?: boolean;
}) {
  const ok = rows.filter((r) => r.state === 'ok').length;
  const warn = rows.filter((r) => r.state === 'warn').length;
  const bad = rows.filter((r) => r.state === 'bad').length;
  const total = Math.max(1, rows.length);
  const reqPct = clampPct((requiredDone / Math.max(1, requiredTotal)) * 100);
  const morePct = clampPct((moreFilled / Math.max(1, moreTotal)) * 100);
  return (
    <div className={`submit-readiness${compact ? ' is-compact' : ''}`} data-testid="submit-readiness">
      {!compact && (
        <div className="submit-readiness-head">
          <span className="submit-readiness-title"><ShieldCheck size={13} aria-hidden="true" /> Readiness</span>
          <span className={`submit-ready-pill${ready ? ' is-ok' : ' is-warn'}`}>
            {ready ? '0 blockers' : `${bad} blocker${bad === 1 ? '' : 's'}`}
          </span>
        </div>
      )}
      <div
        className="submit-readiness-seg"
        role="img"
        aria-label={`Submission checks: ${ok} ok, ${warn} warning${warn === 1 ? '' : 's'}, ${bad} blocker${bad === 1 ? '' : 's'} across ${rows.length} checks.`}
      >
        {rows.map((row) => (
          <span
            key={row.id}
            className={`submit-readiness-seg-part is-${row.state}`}
            style={{ width: `${100 / total}%` }}
          />
        ))}
      </div>
      {!compact && (
        <div className="submit-readiness-counts" aria-hidden="true">
          <span className="is-ok"><i /> {ok} ok</span>
          <span className="is-warn"><i /> {warn} warn</span>
          <span className="is-bad"><i /> {bad} blocker{bad === 1 ? '' : 's'}</span>
        </div>
      )}
      <div className="submit-readiness-checks">
        {rows.map((row) => (
          <span
            key={row.id}
            className={`submit-ready-chip is-${row.state}`}
            data-check-id={row.id}
            data-check-state={row.state}
            aria-label={`${row.label}: ${row.state === 'ok' ? 'ok' : row.state === 'warn' ? 'warning' : 'blocker'} — ${row.detail}`}
          >
            {stateIcon(row.state, 11)}
            <strong>{row.label}</strong>
            {!compact && <em>{row.detail}</em>}
          </span>
        ))}
      </div>
      <div className="submit-completion">
        <div className="submit-completion-row">
          <span>Required fields</span>
          <span className="submit-completion-track" aria-hidden="true">
            <span className={`submit-completion-fill${requiredDone >= requiredTotal ? ' is-ok' : ''}`} style={{ width: `${reqPct}%` }} />
          </span>
          <strong>{requiredDone}/{requiredTotal}</strong>
        </div>
        <div className="submit-completion-row">
          <span>Optional detail</span>
          <span className="submit-completion-track" aria-hidden="true">
            <span className="submit-completion-fill is-muted" style={{ width: `${morePct}%` }} />
          </span>
          <strong>{moreFilled}/{moreTotal}</strong>
        </div>
      </div>
    </div>
  );
}

/** Benchmark scope chips + saved Numbers scenario line, honest about what the evidence runs. */
export function SubmitBenchmarkContext({
  scenarioLabel,
  scenarioDetail,
  compact = false,
}: {
  scenarioLabel?: string;
  scenarioDetail?: string;
  compact?: boolean;
}) {
  return (
    <div className={`submit-bench-context${compact ? ' is-compact' : ''}`} data-testid="submit-benchmark-context">
      <div className="submit-bench-scope">
        <span className="submit-bench-kicker">Evidence scope</span>
        <span className="submit-bench-chip">Training Dummy + Enemy attack benchmark</span>
        <span className="submit-bench-chip">Lv {DEFAULT_SIM_OPTIONS.level}</span>
        <span className="submit-bench-chip">{DEFAULT_SIM_OPTIONS.horizon} turns</span>
        <span className="submit-bench-chip">Benchmark gear</span>
      </div>
      {scenarioLabel && (
        <div className="submit-bench-scenario">
          <span className="submit-bench-kicker">Saved Numbers scenario</span>
          <strong>{scenarioLabel}</strong>
          {scenarioDetail && !compact && <em>{scenarioDetail}</em>}
        </div>
      )}
    </div>
  );
}

/** Realm Instability 0–5 scale with the actual sim-modeling status from the metadata module. */
export function SubmitInstabilityScale({ instability, compact = false }: { instability: SubmitInstabilityInfo; compact?: boolean }) {
  const level = Math.max(0, Math.min(5, Math.round(instability.level)));
  return (
    <div className={`submit-inst${compact ? ' is-compact' : ''}`} data-testid="submit-instability">
      <div className="submit-inst-head">
        <span className="submit-inst-cap">Realm Instability</span>
        <span className="submit-inst-val">{level === 0 ? '0 · Off' : `${level} / 5`}</span>
        <span className={`submit-inst-status${level > 0 ? ' is-partial' : ''}`}>
          {level === 0 ? 'No modifiers applied' : instability.statusLabel}
        </span>
      </div>
      <div
        className="submit-inst-scale"
        role="img"
        aria-label={`Realm Instability level ${level} of 5. ${level === 0 ? 'Off.' : instability.summary}`}
      >
        {[0, 1, 2, 3, 4, 5].map((n) => (
          <span
            key={n}
            className={`submit-inst-dot${n === level ? ' is-on' : ''}${n < level ? ' is-below' : ''}`}
          />
        ))}
      </div>
      {level > 0 && !compact && <p className="submit-inst-summary">{instability.summary}</p>}
    </div>
  );
}

/** Objective bars from the Simulated evidence snapshot (score, reliability, survival, control). */
export function SubmitObjectiveBars({
  evidence,
  compact = false,
}: {
  evidence: SharedBuildEvidence | null;
  compact?: boolean;
}) {
  if (!evidence) {
    return (
      <div className="submit-obj-empty" role="status">
        <Info size={12} aria-hidden="true" /> Simulated evidence unavailable — you can still submit.
      </div>
    );
  }
  const score = clampPct(evidence.score ?? 0);
  const control = evidence.enemy?.control;
  const controlPct = typeof control === 'number' && Number.isFinite(control) ? clampPct((control / 3) * 100) : 0;
  const rows: { key: string; label: string; pct: number; value: string }[] = [
    { key: 'score', label: 'Objective score', pct: score, value: `${fmtNum(evidence.score, 1)} / 100` },
    { key: 'consistency', label: 'Consistency', pct: clampPct(evidence.dummy?.consistencyPct ?? 0), value: fmtPct(evidence.dummy?.consistencyPct) },
    { key: 'survivability', label: 'Survivability', pct: clampPct(evidence.enemy?.survivabilityPct ?? 0), value: fmtPct(evidence.enemy?.survivabilityPct) },
    { key: 'reliability', label: 'Reliability', pct: clampPct(evidence.enemy?.reliabilityPct ?? 0), value: fmtPct(evidence.enemy?.reliabilityPct) },
    { key: 'control', label: 'Control quality', pct: controlPct, value: typeof control === 'number' && Number.isFinite(control) ? `${fmtNum(control, 2)} / 3` : '—' },
  ];
  return (
    <div className={`submit-obj-bars${compact ? ' is-compact' : ''}`} data-testid="submit-objective-bars">
      {!compact && <SubmitBenchmarkContext />}
      {rows.map((row) => (
        <div className="submit-obj-row" key={row.key} data-objective={row.key}>
          <span className="submit-obj-label">{row.label}</span>
          <span
            className="submit-obj-track"
            role="img"
            aria-label={`${row.label}: ${row.value}`}
          >
            <span className={`submit-obj-fill is-${row.key}`} style={{ width: `${row.pct}%` }} />
          </span>
          <strong className="submit-obj-value">{row.value}</strong>
        </div>
      ))}
    </div>
  );
}

/** Compact benchmark summary card for the Describe rail and Submit step. */
export function SubmitBenchmarkSummary({
  evidence,
  instability,
  scenarioLabel,
  scenarioDetail,
  compact = true,
}: {
  evidence: SharedBuildEvidence | null;
  instability: SubmitInstabilityInfo;
  scenarioLabel?: string;
  scenarioDetail?: string;
  compact?: boolean;
}) {
  return (
    <section className={`obs-panel submit-bench-panel${compact ? ' is-compact' : ''}`} aria-label="Benchmark preview">
      <header className="submit-bench-head">
        <span className="obs-kicker">Benchmark preview</span>
        <span className="submit-bench-sim-chip">Simulated</span>
      </header>
      <SubmitBenchmarkContext scenarioLabel={scenarioLabel} scenarioDetail={scenarioDetail} compact={compact} />
      <SubmitObjectiveBars evidence={evidence} compact={compact} />
      <SubmitInstabilityScale instability={instability} compact={compact} />
      <p className="submit-bench-note">Model estimate from the deterministic engine, not a guarantee. Actual game results can differ.</p>
    </section>
  );
}

import type { SharedBuildEvidence } from '../../lib/types';
import { evidenceBarPct } from '../../lib/communityEvidence';
import {
  clampPct,
  evidenceGeneratedLabel,
  formatEvidenceNumber,
  formatEvidencePct,
  formatEvidenceScore,
  formatEvidenceTurns,
} from './communityHelpers';
import './shared.css';

interface BarRow {
  key: string;
  label: string;
  value: number;
  display: string;
}

/** Horizontal 0–100 bar driven by a real evidence metric. */
export function EvidenceBar({ label, value, display }: { label: string; value: number; display: string }) {
  const pct = evidenceBarPct(value);
  return (
    <div className="ev-bar-row">
      <span className="ev-bar-label">{label}</span>
      <span className="ev-bar-track" aria-hidden="true">
        <span className="ev-bar-fill" style={{ width: `${pct}%` }} />
      </span>
      <span className="ev-bar-value">{display}</span>
    </div>
  );
}

/** Stacked coverage bar: exact / approx / unmodeled percentages. */
export function EvidenceCoverageBar({ evidence }: { evidence: SharedBuildEvidence }) {
  const cov = evidence.coverage;
  const exactPct = clampPct(cov?.exactPct);
  const approxPct = clampPct(cov?.approxPct);
  const unmodeledPct = clampPct(cov?.unmodeledPct);
  return (
    <div className="ev-coverage">
      <div className="ev-coverage-head">
        <span className="ev-sub">Model coverage</span>
        <span className="ev-meta">{formatEvidencePct(cov?.modeledPct)} modeled</span>
      </div>
      <div className="ev-stack" role="img" aria-label={`Model coverage: exact ${formatEvidencePct(cov?.exactPct)}, approximate ${formatEvidencePct(cov?.approxPct)}, unmodeled ${formatEvidencePct(cov?.unmodeledPct)}`}>
        <span className="ev-stack-seg is-exact" style={{ width: `${exactPct}%` }} />
        <span className="ev-stack-seg is-approx" style={{ width: `${approxPct}%` }} />
        <span className="ev-stack-seg is-unmodeled" style={{ width: `${unmodeledPct}%` }} />
      </div>
      <div className="ev-coverage-legend">
        <span className="ev-legend is-exact"><i aria-hidden="true" />Exact <strong>{formatEvidencePct(cov?.exactPct)}</strong></span>
        <span className="ev-legend is-approx"><i aria-hidden="true" />Approx <strong>{formatEvidencePct(cov?.approxPct)}</strong></span>
        <span className="ev-legend is-unmodeled"><i aria-hidden="true" />Unmodeled <strong>{formatEvidencePct(cov?.unmodeledPct)}</strong></span>
      </div>
    </div>
  );
}

/**
 * Visual Simulated evidence block: score gauge, four metric tiles, coverage stack and
 * comparison bars. Every value comes from the deterministic engine summary.
 */
export function EvidenceCharts({
  evidence,
  compact = false,
  generatedAtLabel,
}: {
  evidence: SharedBuildEvidence;
  compact?: boolean;
  generatedAtLabel?: string;
}) {
  const dummy = evidence.dummy;
  const enemy = evidence.enemy;
  const score = typeof evidence.score === 'number' && Number.isFinite(evidence.score)
    ? Math.max(0, Math.min(100, evidence.score))
    : null;
  const bars: BarRow[] = [
    { key: 'speed', label: 'Speed', value: dummy?.speed ?? 0, display: formatEvidenceNumber(dummy?.speed) },
    { key: 'consistency', label: 'Consistency', value: dummy?.consistencyPct ?? 0, display: formatEvidencePct(dummy?.consistencyPct) },
    { key: 'survivability', label: 'Survivability', value: enemy?.survivabilityPct ?? 0, display: formatEvidencePct(enemy?.survivabilityPct) },
    { key: 'reliability', label: 'Reliability', value: enemy?.reliabilityPct ?? 0, display: formatEvidencePct(enemy?.reliabilityPct) },
  ];
  return (
    <section className={`shared-section ev-charts${compact ? ' is-compact' : ''}`} aria-label="Simulated evidence">
      <div className="ev-head">
        <div className="ev-head-main">
          <h3>Simulated evidence</h3>
          <span className="ev-kind" title="Model estimate from the deterministic Atlas engine — not an in-game measurement">Simulated</span>
        </div>
        {score != null && (
          <span
            className="ev-score"
            title="0–100 normalized benchmark score using optimizer weights; coverage is not scored"
            aria-label={`Simulated engine score ${formatEvidenceScore(score)} out of 100`}
          >
            <span className="ev-score-num">{formatEvidenceScore(score)}</span>
            <span className="ev-score-cap">score</span>
          </span>
        )}
      </div>
      <p className="ev-disclaimer">
        Model estimate from the deterministic engine. Actual game results can differ.
      </p>
      {score != null && (
        <div className="ev-score-track" aria-hidden="true">
          <span className="ev-score-fill" style={{ width: `${score}%` }} />
        </div>
      )}

      <div className="ev-tiles">
        <div className="ev-tile">
          <span className="ev-tile-cap">Dummy damage</span>
          <strong className="ev-tile-val">{formatEvidenceNumber(dummy?.expectedDamage)}</strong>
        </div>
        <div className="ev-tile">
          <span className="ev-tile-cap">TTK</span>
          <strong className="ev-tile-val">{formatEvidenceTurns(dummy?.ttkTurns)}</strong>
        </div>
        <div className="ev-tile">
          <span className="ev-tile-cap">Survivability</span>
          <strong className="ev-tile-val">{formatEvidencePct(enemy?.survivabilityPct)}</strong>
        </div>
        <div className="ev-tile">
          <span className="ev-tile-cap">Consistency</span>
          <strong className="ev-tile-val">{formatEvidencePct(dummy?.consistencyPct)}</strong>
        </div>
      </div>

      <div className="ev-bars">
        {bars.map((bar) => (
          <EvidenceBar key={bar.key} label={bar.label} value={bar.value} display={bar.display} />
        ))}
      </div>

      <EvidenceCoverageBar evidence={evidence} />

      <div className="ev-foot">
        <span className="ev-meta">{generatedAtLabel ?? evidenceGeneratedLabel(evidence)}</span>
        <span className="ev-facts">
          Control <strong>{formatEvidenceNumber(enemy?.control)}</strong>
          {enemy?.enemyHpRemainingPct != null && (
            <> · Enemy HP <strong>{formatEvidencePct(enemy.enemyHpRemainingPct)}</strong></>
          )}
          {evidence.assumptionsCount != null && (
            <> · Assumptions <strong>{formatEvidenceNumber(evidence.assumptionsCount)}</strong></>
          )}
        </span>
      </div>
    </section>
  );
}

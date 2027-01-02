import { AlertTriangle, Info, Loader2, Plus, Sparkles } from 'lucide-react';
import { InfoTip } from '../../../components/InfoTip';
import { menuItem, useContextMenu, useContextMenuTrigger } from '../../../components/ContextMenu';
import { copyTextToClipboard } from '../../../lib/submissions';
import type { SoloScorecard as SoloScorecardModel } from './arenaModel';

/**
 * Single-build Compare state: a simulated scorecard for the one selected build plus one
 * large visual Add opponent action. Replaces the versus board / leaderboard self-compare.
 */
export function SoloScorecard({
  scorecard,
  onAddOpponent,
  onAutoPick,
}: {
  scorecard: SoloScorecardModel;
  onAddOpponent: () => void;
  onAutoPick?: () => void;
}) {
  const hasScenario = !scorecard.noScenario;
  const showMetrics = hasScenario && !scorecard.pending && !scorecard.error && !scorecard.empty;
  const menu = useContextMenu();
  const trigger = useContextMenuTrigger(menu, () => [
    menuItem('solo-copy-scenario', 'Copy scenario name', () => {
      void copyTextToClipboard(scorecard.scenarioLabel);
    }),
    menuItem('solo-copy-summary', 'Copy scorecard summary', () => {
      const lines = [
        scorecard.scenarioLabel,
        scorecard.actorSummary,
        ...scorecard.metrics.map((metric) => `${metric.label}: ${metric.valueText}`),
      ].filter((line) => line.trim().length > 0);
      void copyTextToClipboard(lines.join('\n'));
    }),
  ]);

  return (
    <section className="compare-solo" data-solo-scorecard aria-label="Single-build scorecard" tabIndex={0} {...trigger}>
      <header className="compare-solo-head">
        <div className="compare-solo-head-main">
          <span className="obs-kicker">Single-build scorecard</span>
          <h2 className="compare-solo-title">
            {scorecard.noScenario ? 'No benchmark scenario selected' : scorecard.scenarioLabel}
          </h2>
          {hasScenario && (
            <div className="compare-solo-sub">
              <span>{scorecard.actorSummary}</span>
              <span>{scorecard.horizon} turn{scorecard.horizon === 1 ? '' : 's'}</span>
              <span>{scorecard.gearLabel}</span>
              <span>{scorecard.profileLabel} profile</span>
            </div>
          )}
        </div>
        <div className="compare-solo-badges">
          {hasScenario && <span className="compare-badge is-type">{scorecard.typeLabel}</span>}
          {scorecard.policyLabel && (
            <span className={`compare-badge ${scorecard.policyLabel.startsWith('Game') ? 'is-data' : 'is-proxy'}`}>{scorecard.policyLabel}</span>
          )}
          <span className="compare-badge is-simulated" data-honesty="Simulated">Simulated</span>
        </div>
      </header>

      {scorecard.noScenario ? (
        <div className="compare-solo-empty">
          <Info size={14} aria-hidden="true" />
          <div>
            <strong>No benchmark scenarios selected</strong>
            {onAutoPick && (
              <button type="button" className="btn btn-sm btn-gold" onClick={onAutoPick}>
                <Sparkles size={12} aria-hidden="true" /> Auto-pick scenarios
              </button>
            )}
          </div>
        </div>
      ) : scorecard.pending ? (
        <div className="compare-solo-pending" role="status">
          <Loader2 size={14} className="compare-spin" aria-hidden="true" />
          <span>Simulating this build in {scorecard.scenarioLabel}…</span>
        </div>
      ) : scorecard.error ? (
        <p className="compare-solo-error" role="alert">
          <AlertTriangle size={13} aria-hidden="true" /> {scorecard.error}
        </p>
      ) : scorecard.empty ? (
        <p className="compare-solo-empty-note">
          <Info size={13} aria-hidden="true" /> No creatures — add a party in Edit to simulate this build.
        </p>
      ) : showMetrics && (
        <>
          <div className="compare-solo-metrics" role="list" aria-label="Simulated scenario metrics">
            {scorecard.metrics.map((metric) => (
              <div className="compare-solo-metric" role="listitem" key={metric.key} data-metric={metric.key}>
                <span className="compare-solo-metric-label">
                  {metric.label}
                  <InfoTip content={metric.definition} label={`${metric.label} definition`} />
                  {metric.notScored && <em className="compare-solo-metric-tag">not scored</em>}
                </span>
                <strong className="compare-solo-metric-value">{metric.valueText}</strong>
                {metric.rawText && metric.rawText !== metric.valueText && (
                  <span className="compare-solo-metric-raw">{metric.rawText}</span>
                )}
              </div>
            ))}
            {scorecard.metrics.length === 0 && <p className="compare-muted-line">No focus metrics available.</p>}
          </div>

          {(scorecard.reasons.length > 0 || scorecard.notes.length > 0) && (
            <div className="compare-solo-notes">
              {scorecard.reasons.length > 0 && (
                <p className="compare-solo-reason">
                  <strong>Why this scenario:</strong> {scorecard.reasons.join(' ')}
                </p>
              )}
              {scorecard.notes.length > 0 && (
                <ul className="compare-solo-note-list" aria-label="Scenario notes">
                  {scorecard.notes.map((note) => (
                    <li key={note.text} className={note.tone === 'warn' ? 'is-warn' : 'is-info'}>
                      {note.tone === 'warn'
                        ? <AlertTriangle size={11} aria-hidden="true" />
                        : <Info size={11} aria-hidden="true" />}
                      <span>{note.text}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {(scorecard.mechanisms.length > 0 || scorecard.coverage) && (
            <div className="compare-solo-facts">
              {scorecard.mechanisms.length > 0 && (
                <div className="compare-solo-fact">
                  <span className="compare-solo-fact-label">Notable mechanisms</span>
                  <span className="compare-solo-mechs">
                    {scorecard.mechanisms.slice(0, 6).map((mech) => (
                      <InfoTip key={mech.key} plain content={mech.title} label={`${mech.label} details`} triggerClassName="compare-solo-mech">
                        {mech.label} <strong>{mech.value}</strong>
                      </InfoTip>
                    ))}
                    <em className="compare-solo-fact-tag">info only · not scored</em>
                  </span>
                </div>
              )}
              {scorecard.coverage && (
                <div className="compare-solo-fact">
                  <span className="compare-solo-fact-label">Model coverage</span>
                  <span className="compare-solo-coverage">
                    {scorecard.coverage.text}
                    {scorecard.coverage.unmodeled.length > 0 && (
                      <span className="compare-solo-coverage-more"> · unmodeled: {scorecard.coverage.unmodeled.join(', ')}</span>
                    )}
                  </span>
                </div>
              )}
            </div>
          )}
        </>
      )}

      <button
        type="button"
        className="compare-solo-add-opponent"
        data-solo-add-opponent
        onClick={onAddOpponent}
        aria-label="Add opponent build to compare"
      >
        <span className="compare-solo-add-icon" aria-hidden="true"><Plus size={22} /></span>
        <span className="compare-solo-add-text">
          <strong>Add opponent</strong>
          <span>Pick a saved or shared build to compare side by side</span>
        </span>
      </button>
      {menu.menu}
    </section>
  );
}

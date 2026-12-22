import { CheckCircle2, Loader2, Play, Trophy } from 'lucide-react';
import type { CompareEntry } from '../../../lib/compare';
import type { ResolvedCompareScenarioPick } from '../../../lib/sim/compareScenarios';
import { COMPARE_OUTCOME_LABELS, type CompareOutcomeStatus } from '../../../lib/sim/compareEvaluate';
import type { ScenarioPanelData } from './types';

/**
 * Full "At a glance" scenario matrix (builds × scenarios), preserved inside a
 * closed Accordion in the verdict area. Each cell carries its own on-demand
 * Replay button so every contender × scenario combination is reachable.
 */
export function ScenarioMatrix({
  entries, picks, panelByKey, embeddedIds, activeKey, onSelectScenario, onReplay, replayLoadingKey,
}: {
  entries: CompareEntry[];
  picks: ResolvedCompareScenarioPick[];
  panelByKey: Map<string, ScenarioPanelData>;
  embeddedIds: Set<string>;
  activeKey: string;
  onSelectScenario: (key: string) => void;
  onReplay: (entry: CompareEntry, pick: ResolvedCompareScenarioPick) => void;
  replayLoadingKey: string | null;
}) {
  return (
    <>
      <p className="compare-scroll-hint" aria-hidden="true">Swipe sideways to see every scenario →</p>
      <div className="sim-table-wrap compare-table-wrap compare-overview-wrap" tabIndex={0} role="group" aria-label="Scenario overview matrix; scroll horizontally for more scenario columns">
        <table className="sim-table compare-table compare-overview-table">
          <thead>
            <tr>
              <th scope="col">Build</th>
              {picks.map((pick) => (
                <th
                  scope="col"
                  key={pick.key}
                  data-scenario-key={pick.key}
                  className={pick.key === activeKey ? 'is-active-scenario' : undefined}
                >
                  <button
                    type="button"
                    className="compare-matrix-scenario-btn"
                    onClick={() => onSelectScenario(pick.key)}
                    title={`Open ${pick.label} in the arena board`}
                  >
                    <span className="compare-th-name">{pick.label}</span>
                    <span className="compare-th-sub">
                      {pick.typeLabel} · {pick.profile === 'dummy' ? 'Dummy profile' : pick.profile === 'enemy-attack' ? 'Enemy attack profile' : 'Clear profile'}
                    </span>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {entries.map((entry, i) => (
              <tr key={entry.key} className="compare-matrix-row" data-build-key={entry.key}>
                <th scope="row">
                  <span className="compare-th-name">{entry.name}</span>
                  <span className="compare-th-sub">
                    {entry.source === 'library' ? 'Shared build' : embeddedIds.has(entry.build.id) ? 'Link copy' : 'Saved build'}
                  </span>
                </th>
                {picks.map((pick) => {
                  const panel = panelByKey.get(pick.key);
                  const cell = panel?.outcome.cells[i];
                  const status: CompareOutcomeStatus = cell?.status ?? 'pending';
                  const loadingKey = `${pick.key}|${entry.key}`;
                  const loading = replayLoadingKey === loadingKey;
                  return (
                    <td
                      key={pick.key}
                      className={`compare-matrix-cell is-${status}${pick.key === activeKey ? ' is-active-scenario' : ''}`}
                      data-scenario-key={pick.key}
                      data-build-key={entry.key}
                      data-status={status}
                    >
                      <span className={`compare-status-badge is-${status}`}>
                        {status === 'best' ? <Trophy size={11} aria-hidden="true" /> : status === 'best-tied' ? <CheckCircle2 size={11} aria-hidden="true" /> : null}
                        {cell?.label ?? COMPARE_OUTCOME_LABELS.pending}
                      </span>
                      <span className="compare-matrix-nums">
                        {(cell?.keyNumbers ?? []).map((k) => (
                          <span key={k.key} className="compare-matrix-num"><em>{k.label}</em> {k.text}</span>
                        ))}
                      </span>
                      {cell && cell.leads + cell.ties > 0 && (
                        <span className="compare-matrix-leads">{cell.leads} lead{cell.leads === 1 ? '' : 's'} · {cell.ties} tie{cell.ties === 1 ? '' : 's'}</span>
                      )}
                      <button
                        type="button"
                        className={`compare-matrix-replay${loading ? ' is-loading' : ''}`}
                        onClick={() => onReplay(entry, pick)}
                        disabled={!!replayLoadingKey}
                        aria-label={loading ? `Simulating replay for ${entry.name} in ${pick.label}` : `Replay ${entry.name} in ${pick.label}`}
                        title={loading ? 'Simulating replay…' : `Replay ${entry.name} in ${pick.label}`}
                      >
                        {loading ? <Loader2 size={11} className="compare-spin" aria-hidden="true" /> : <Play size={11} aria-hidden="true" />}
                        <span>{loading ? 'Simulating…' : 'Replay'}</span>
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

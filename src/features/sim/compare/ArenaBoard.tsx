import { Fragment } from 'react';
import {
  AlertTriangle, CheckCircle2, ChevronDown, Info, Loader2, Trophy,
} from 'lucide-react';
import { GameIcon } from '../../../components/GameIcon';
import { InfoTip } from '../../../components/InfoTip';
import { resolveInstabilityMetadata } from '../../../lib/sim/instability';
import type { CompareEntry } from '../../../lib/compare';
import type { DataIndexes } from '../../../lib/types';
import {
  COMPARE_OUTCOME_LABELS,
  type CompareOutcomeStatus,
} from '../../../lib/sim/compareEvaluate';
import {
  activeScenarioLeader,
  metricBarForCell,
  scenarioPolicyLabel,
  selectHeadlineMetricRows,
  type ScenarioLeaderSummary,
} from './arenaModel';
import { fmtDamage } from '../../../lib/compareReport';
import type { ResolvedCompareScenarioPick } from '../../../lib/sim/compareScenarios';
import { MetricComparisonTable } from './CompareBits';
import { CompareCharts } from './CompareCharts';
import type { ScenarioPanelData } from './types';

function specInfo(entry: CompareEntry, index: DataIndexes): { id: string; name: string } {
  const raw = entry.build.specializationId;
  if (!raw) return { id: 'any', name: 'Any specialization' };
  const spec = index.specById.get(raw);
  return { id: raw, name: spec?.name ?? raw };
}

function StatusIcon({ status }: { status: CompareOutcomeStatus }) {
  if (status === 'best') return <Trophy size={11} aria-hidden="true" />;
  if (status === 'best-tied') return <CheckCircle2 size={11} aria-hidden="true" />;
  return null;
}

/**
 * Arena-first comparison board: one compact scenario header, verdict line,
 * 3 visual metric bar columns, raw tables collapsed. No replay/action duplicates
 * (contender cards own one Replay each; the verdict banner owns the leader Replay).
 */
export function ArenaBoard({
  panelIndex, entries, panel, index, showRawNumbers, onToggleRaw, showDeltas, onToggleDeltas, leader,
  picks, panelByKey, activeKey, onSelectScenario,
}: {
  panelIndex: number;
  entries: CompareEntry[];
  panel: ScenarioPanelData;
  index: DataIndexes;
  showRawNumbers: boolean;
  onToggleRaw: () => void;
  showDeltas: boolean;
  onToggleDeltas: () => void;
  leader?: ScenarioLeaderSummary;
  picks: ResolvedCompareScenarioPick[];
  panelByKey: Map<string, ScenarioPanelData>;
  activeKey: string;
  onSelectScenario: (key: string) => void;
}) {
  const { pick, outcome, pendingIndices, targetHp, isClear } = panel;
  const pending = outcome.pending;
  const view = outcome.metricView;
  const headlineRows = selectHeadlineMetricRows(view, pick.profile, 5);
  const leaderInfo = leader ?? activeScenarioLeader({ pickLabel: pick.label, outcome, names: entries.map((e) => e.name) });
  const policy = scenarioPolicyLabel(pick);
  const allDefRows = [...view.primary, ...view.secondary, ...view.hidden];
  const flags: string[] = [...pick.warnings, ...pick.caveats, ...outcome.caveats];

  return (
    <section
      className={`compare-arena-section compare-panel compare-scenario-panel is-${pick.profile}`}
      role="tabpanel"
      id={`compare-scn-panel-${panelIndex}`}
      aria-labelledby={`compare-scn-tab-${panelIndex}`}
      aria-label={`Arena board: ${pick.label}`}
      data-scenario-key={pick.key}
      data-scenario-profile={pick.profile}
    >
      <header className="compare-arena-head compare-arena-head-compact">
        <div className="compare-arena-head-main">
          <div className="compare-arena-title-line">
            <span className="obs-kicker">Arena board</span>
            <h2>{pick.label}</h2>
            <span className="compare-badge is-type">{pick.typeLabel}</span>
            {pick.isCurrent && <span className="compare-badge is-current">Current</span>}
            {policy && (
              <span className={`compare-badge ${pick.libraryDef?.statsPolicy === 'data-backed' ? 'is-data' : 'is-proxy'}`}>{policy}</span>
            )}
            {pick.isProxy && !policy && <span className="compare-badge is-proxy">Proxy template</span>}
            {(pick.options.instability ?? 0) > 0 && (() => {
              const meta = resolveInstabilityMetadata(pick.options.instability);
              return (
                <InfoTip
                  plain
                  content={`${meta.summary} Extra Realm Properties: ${meta.extraRealmProperties} (metadata only).`}
                  label="Realm Instability details"
                  triggerClassName="compare-instability-chip"
                >
                  Instability {meta.level} · ~{meta.fusionChancePct}% fusion (approx)
                </InfoTip>
              );
            })()}
          </div>
          <div className="compare-scenario-line">
            <span>{pick.actorSummary}</span>
            <span>{pick.options.horizon} turn{pick.options.horizon === 1 ? '' : 's'}</span>
            <span>{pick.options.gearMode === 'max' ? 'Max gear' : 'Benchmark gear'}</span>
            {isClear && targetHp != null && <span>HP {fmtDamage(targetHp)}</span>}
            {flags.length > 0 && (
              <InfoTip
                plain
                content={flags.join(' · ')}
                label={`${flags.length} scenario note${flags.length === 1 ? '' : 's'}`}
                triggerClassName="compare-scenario-flag"
              >
                <AlertTriangle size={11} aria-hidden="true" /> {flags.length} note{flags.length === 1 ? '' : 's'}
              </InfoTip>
            )}
          </div>
        </div>
        <div className="compare-arena-tools">
          <div className="compare-arena-toggles" role="group" aria-label="Arena display options">
            <button
              type="button"
              className={`btn btn-sm compare-toggle compare-raw-toggle${showRawNumbers ? ' is-active' : ''}`}
              aria-pressed={showRawNumbers}
              aria-label="Show exact raw values on arena bars"
              onClick={onToggleRaw}
            >
              <span aria-hidden="true">#</span> Raw
            </button>
            <button
              type="button"
              className={`btn btn-sm compare-toggle compare-delta-toggle${showDeltas ? ' is-active' : ''}`}
              aria-pressed={showDeltas}
              aria-label="Show change vs starting build in metric tables"
              onClick={onToggleDeltas}
            >
              <span aria-hidden="true">Δ</span> vs start
            </button>
          </div>
        </div>
      </header>

      {pending && (
        <div className="compare-arena-verdict-line is-pending" role="status">
          <span className="compare-scenario-pending-line"><Loader2 size={13} className="compare-spin" aria-hidden="true" /> Evaluating…</span>
        </div>
      )}

      <div
        className="compare-arena-board"
        key={`arena-${pick.key}`}
        style={{ ['--arena-cols' as string]: Math.max(1, entries.length) }}
      >
        {entries.map((entry, i) => {
          const column = panel.columns[i];
          const cell = outcome.cells[i];
          const status: CompareOutcomeStatus = cell?.status ?? 'pending';
          const isPending = pending || pendingIndices.includes(i) || !column?.result;
          const isError = !!column?.error;
          const isEmpty = !!column?.empty || status === 'empty';
          const spec = specInfo(entry, index);
          return (
            <article
              key={entry.key}
              className={`compare-arena-col${status === 'best' ? ' is-best' : ''}${status === 'best-tied' ? ' is-tied-best' : ''}${isPending ? ' is-pending' : ''}${isError ? ' is-error' : ''}${isEmpty ? ' is-empty' : ''}`}
              data-build-key={entry.key}
              data-status={status}
              aria-label={`${entry.name} in ${pick.label}`}
            >
              <header className="compare-arena-col-head">
                <div className="compare-arena-col-id">
                  <span className="compare-arena-crest" aria-hidden="true">
                    <GameIcon kind="spec" id={spec.id} size={14} label={spec.name} animate="none" />
                  </span>
                  <div className="compare-arena-col-name">
                    <span className="compare-arena-col-slot">Slot {i + 1}{i === 0 ? ' · Start' : ''}</span>
                    <strong className="compare-arena-col-title">{entry.name}</strong>
                  </div>
                </div>
              </header>

              <div className="compare-arena-col-score">
                <span className={`compare-status-badge is-${status}`}>
                  <StatusIcon status={status} />
                  {cell?.label ?? COMPARE_OUTCOME_LABELS.pending}
                </span>
              </div>

              {isError && column?.error && (
                <p className="compare-arena-error" role="alert">
                  <AlertTriangle size={12} aria-hidden="true" /> {column.error}
                </p>
              )}
              {isEmpty && !isError && (
                <p className="compare-arena-empty-note">
                  <Info size={12} aria-hidden="true" /> No creatures.
                </p>
              )}

              <div className="compare-arena-col-metrics">
                {headlineRows.map((row) => {
                  const bar = metricBarForCell(row, i);
                  const displayText = showRawNumbers ? bar.rawText : bar.valueText;
                  return (
                    <div
                      key={row.key}
                      className={`arena-metric-row${bar.isBest ? ' is-best' : ''}${bar.isTiedBest ? ' is-tied' : ''}${!bar.available ? ' is-na' : ''}`}
                      data-metric={row.key}
                    >
                      <span className="sr-only">{bar.tooltip}</span>
                      <div className="arena-metric-head">
                        <span className="arena-metric-label">
                          {row.label}
                          {row.grade !== 'outcome' && <em className="arena-metric-tag">not scored</em>}
                        </span>
                        <span className="arena-metric-value">{displayText}</span>
                      </div>
                      <div
                        className="arena-bar-track"
                        role="img"
                        aria-label={`${row.label}: ${displayText}${bar.deltaText ? `, ${bar.deltaText}` : ', not comparable'}`}
                      >
                        <span
                          className={`arena-bar-fill${bar.isBest ? ' is-best' : ''}${bar.isTiedBest ? ' is-tied' : ''}${bar.widthPct > 0 ? ' is-drawn' : ''}`}
                          style={{ ['--bar-w' as string]: `${bar.widthPct}%` }}
                        />
                      </div>
                      <div className="arena-metric-foot">
                        <span className={`arena-delta is-${bar.deltaTone}`}>
                          {bar.isTiedBest ? <CheckCircle2 size={10} aria-hidden="true" /> : bar.isBest ? <Trophy size={10} aria-hidden="true" /> : null}
                          {bar.deltaText ?? 'N/A'}
                        </span>
                        <span className="arena-metric-secondary">
                          {showRawNumbers
                            ? <span className="arena-metric-compact">{bar.valueText}</span>
                            : bar.available && row.dir !== 'none' && !bar.isBest ? `${bar.widthPct}% of leader` : ''}
                        </span>
                      </div>
                    </div>
                  );
                })}
                {headlineRows.length === 0 && (
                  <p className="compare-muted-line">No focus metrics available.</p>
                )}
              </div>
            </article>
          );
        })}
      </div>

      <CompareCharts
        entries={entries}
        panel={panel}
        picks={picks}
        panelByKey={panelByKey}
        activeKey={activeKey}
        onSelectScenario={onSelectScenario}
      />

      <details className="compare-all-metrics-acc compare-raw-details">
        <summary>
          <Info size={13} aria-hidden="true" />
          All metrics &amp; definitions
          <span className="compare-raw-details-meta">{view.primary.length} focus · {view.secondary.length} more</span>
          <ChevronDown size={13} className="compare-next-chevron" aria-hidden="true" />
        </summary>
        <div className="compare-scenario-metrics">
          <MetricComparisonTable
            rows={view.primary}
            entries={entries}
            outcome={outcome}
            showDeltas={showDeltas}
            pendingIndices={pendingIndices}
            ariaLabel={`${pick.label} focus metrics table`}
          />
          {view.notes.length > 0 && (
            <p className="compare-muted-line compare-profile-note">
              <Info size={12} aria-hidden="true" /> {view.notes.join(' ')}
            </p>
          )}
          {view.hidden.length > 0 && (
            <p className="compare-muted-line compare-hidden-note">
              Hidden on this profile (not scored): {view.hidden.map((r) => r.label).join(', ')}.
            </p>
          )}
          {view.secondary.length > 0 && (
            <details className="compare-more-metrics compare-print-expand">
              <summary>
                <Info size={13} aria-hidden="true" /> More metrics ({view.secondary.length})
                <ChevronDown size={13} className="compare-next-chevron" aria-hidden="true" />
              </summary>
              <div className="compare-more-metrics-body">
                <MetricComparisonTable
                  rows={view.secondary}
                  entries={entries}
                  outcome={outcome}
                  showDeltas={showDeltas}
                  pendingIndices={pendingIndices}
                  ariaLabel={`${pick.label} additional metrics table`}
                  className="compare-more-table"
                />
              </div>
            </details>
          )}
          <details className="compare-more-metrics">
            <summary>
              <Info size={13} aria-hidden="true" /> Metric definitions
              <ChevronDown size={13} className="compare-next-chevron" aria-hidden="true" />
            </summary>
            <dl className="compare-scenario-defs-list">
              {allDefRows.map((row) => (
                <Fragment key={row.key}>
                  <dt>
                    {row.label}
                    {row.grade !== 'outcome' ? (
                      <span className="compare-def-tag">{row.grade === 'quality' ? 'plan quality · not scored' : 'info · not scored'}</span>
                    ) : !view.primary.some((p) => p.key === row.key) ? (
                      <span className="compare-def-tag">not counted in verdict</span>
                    ) : null}
                  </dt>
                  <dd>{row.definition}</dd>
                </Fragment>
              ))}
            </dl>
          </details>
        </div>
      </details>
    </section>
  );
}

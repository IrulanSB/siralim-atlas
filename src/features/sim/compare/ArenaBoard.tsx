import { Fragment } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle, CheckCircle2, ChevronDown, Info, Loader2, Play, Trophy,
} from 'lucide-react';
import { Accordion } from '../../../components/obsidian';
import { GameIcon } from '../../../components/GameIcon';
import type { CompareEntry } from '../../../lib/compare';
import type { DataIndexes } from '../../../lib/types';
import type { ResolvedCompareScenarioPick } from '../../../lib/sim/compareScenarios';
import {
  COMPARE_OUTCOME_LABELS,
  type CompareOutcomeStatus,
} from '../../../lib/sim/compareEvaluate';
import {
  activeScenarioLeader,
  metricBarForCell,
  numbersHandoffForPick,
  scenarioPolicyLabel,
  selectHeadlineMetricRows,
  type ScenarioLeaderSummary,
} from './arenaModel';
import { fmtDamage } from '../../../lib/compareReport';
import { MetricComparisonTable } from './CompareBits';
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

export function ArenaBoard({
  panelIndex, entries, panel, index, showRawNumbers, onToggleRaw, showDeltas, onToggleDeltas,
  replayLoadingKey, onReplay, onOpenBuild, onOpenFairness, onOpenUpgrades, onOpenLineup,
  leader,
}: {
  panelIndex: number;
  entries: CompareEntry[];
  panel: ScenarioPanelData;
  index: DataIndexes;
  showRawNumbers: boolean;
  onToggleRaw: () => void;
  showDeltas: boolean;
  onToggleDeltas: () => void;
  replayLoadingKey: string | null;
  onReplay: (entry: CompareEntry, pick: ResolvedCompareScenarioPick) => void;
  onOpenBuild: (index: number) => void;
  onOpenFairness: () => void;
  onOpenUpgrades: () => void;
  onOpenLineup: () => void;
  leader?: ScenarioLeaderSummary;
}) {
  const { pick, outcome, pendingIndices, targetHp, isClear } = panel;
  const pending = outcome.pending;
  const view = outcome.metricView;
  const headlineRows = selectHeadlineMetricRows(view, pick.profile, 5);
  const leaderInfo = leader ?? activeScenarioLeader({ pickLabel: pick.label, outcome, names: entries.map((e) => e.name) });
  const profileLabel = pick.profile === 'dummy' ? 'Dummy profile' : pick.profile === 'enemy-attack' ? 'Enemy attack profile' : 'Clear profile';
  const policy = scenarioPolicyLabel(pick);
  const allDefRows = [...view.primary, ...view.secondary, ...view.hidden];
  const flags: { kind: 'warn' | 'caveat'; text: string }[] = [
    ...pick.warnings.map((text) => ({ kind: 'warn' as const, text })),
    ...pick.caveats.map((text) => ({ kind: 'caveat' as const, text })),
    ...outcome.caveats.map((text) => ({ kind: 'caveat' as const, text })),
  ];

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
      <header className="compare-arena-head">
        <div className="compare-arena-head-main">
          <div className="compare-eyebrow-row">
            <span className="obs-kicker">Arena board</span>
            <span className={`compare-badge is-type`}>{pick.typeLabel}</span>
            {pick.isCurrent && <span className="compare-badge is-current">Current</span>}
            <span className="compare-badge is-profile">{profileLabel}</span>
            {policy && (
              <span className={`compare-badge ${pick.libraryDef?.statsPolicy === 'data-backed' ? 'is-data' : 'is-proxy'}`}>{policy}</span>
            )}
            {pick.isProxy && !policy && <span className="compare-badge is-proxy">Proxy template</span>}
          </div>
          <h2>{pick.label}</h2>
          <div className="compare-scenario-line">
            <span>{pick.actorSummary}</span>
            <span className="compare-scenario-detail">{pick.detail}</span>
            <span>{pick.options.horizon} turn{pick.options.horizon === 1 ? '' : 's'}</span>
            <span>{pick.options.gearMode === 'max' ? 'Max gear' : 'Benchmark gear'}</span>
            {isClear && targetHp != null && <span className="compare-scenario-target">Target HP {fmtDamage(targetHp)}</span>}
          </div>
          {pick.reasons.length > 0 && (
            <p className="compare-scenario-reason-line" title={pick.reasons.join(' ')}>
              <Info size={12} aria-hidden="true" /> <strong>Why:</strong> {pick.reasons[0]}
              {pick.reasons.length > 1 ? ` (+${pick.reasons.length - 1} more)` : ''}
            </p>
          )}
          {flags.length > 0 && (
            <ul className="compare-scenario-flags" aria-label="Scenario warnings and caveats">
              {flags.slice(0, 2).map((flag, fi) => (
                <li key={`${flag.kind}-${fi}`}>
                  <AlertTriangle size={11} aria-hidden="true" /> {flag.text}
                </li>
              ))}
              {flags.length > 2 && (
                <li className="compare-scenario-flags-more">
                  <button type="button" className="compare-link-btn" onClick={onOpenFairness}>
                    +{flags.length - 2} more in Fairness &amp; mechanisms
                  </button>
                </li>
              )}
            </ul>
          )}
        </div>
        <div className="compare-arena-tools">
          <div className="compare-arena-toggles" role="group" aria-label="Arena display options">
            <button
              type="button"
              className={`btn btn-sm compare-toggle compare-raw-toggle${showRawNumbers ? ' is-active' : ''}`}
              aria-pressed={showRawNumbers}
              onClick={onToggleRaw}
              title="Show exact raw values on every arena bar instead of compact formatted numbers"
            >
              <span aria-hidden="true">#</span> {showRawNumbers ? 'Exact numbers on' : 'Raw numbers'}
            </button>
            <button
              type="button"
              className={`btn btn-sm compare-toggle compare-delta-toggle${showDeltas ? ' is-active' : ''}`}
              aria-pressed={showDeltas}
              onClick={onToggleDeltas}
              title="Show change vs the starting build in the detailed metric tables"
            >
              <span aria-hidden="true">Δ</span> vs start
            </button>
          </div>
          <div className="compare-arena-quicklinks">
            <button type="button" className="btn btn-sm" onClick={onOpenFairness}>
              Fairness &amp; mechanisms
            </button>
            <button type="button" className="btn btn-sm" onClick={onOpenUpgrades}>
              Next upgrades
            </button>
            <button type="button" className="btn btn-sm" onClick={onOpenLineup}>
              Lineup &amp; coverage
            </button>
          </div>
        </div>
      </header>

      <div className={`compare-arena-verdict-line${pending ? ' is-pending' : ''}`} role="status">
        {pending ? (
          <span className="compare-scenario-pending-line"><Loader2 size={13} className="compare-spin" aria-hidden="true" /> Evaluating builds for this scenario…</span>
        ) : (
          <>
            <span className="compare-arena-winner-line">
              {leaderInfo.unique ? <Trophy size={14} aria-hidden="true" /> : <Info size={14} aria-hidden="true" />}
              <strong>{leaderInfo.title}</strong>
              {leaderInfo.marginText && leaderInfo.unique ? <span className="compare-arena-margin"> · {leaderInfo.marginLabel}: {leaderInfo.marginText}</span> : null}
            </span>
            <span className="compare-arena-verdict-text">{outcome.verdictText || 'No evaluated builds.'}</span>
          </>
        )}
      </div>

      {pending && (
        <div className="compare-scenario-pending" role="status">
          <Info size={13} aria-hidden="true" /> Evaluating builds for this scenario in the background… results appear as each cached evaluation finishes.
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
          const loadingKey = `${pick.key}|${entry.key}`;
          const loading = replayLoadingKey === loadingKey;
          const spec = specInfo(entry, index);
          const handoff = numbersHandoffForPick(pick);
          const replayDisabled = !!replayLoadingKey || isPending || isError || isEmpty;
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
                    <GameIcon kind="spec" id={spec.id} size={30} label={spec.name} animate="none" />
                  </span>
                  <div className="compare-arena-col-name">
                    <span className="compare-arena-col-slot">Slot {i + 1}{i === 0 ? ' · Start' : ''}</span>
                    <strong className="compare-arena-col-title">{entry.name}</strong>
                  </div>
                </div>
                <button
                  type="button"
                  className={`btn btn-sm compare-replay-btn${loading ? ' is-loading' : ''}`}
                  onClick={() => onReplay(entry, pick)}
                  disabled={replayDisabled}
                  aria-busy={loading}
                  aria-label={loading
                    ? `Simulating replay for ${entry.name} in ${pick.label}`
                    : `Replay ${entry.name} in ${pick.label}`}
                  title={isPending
                    ? 'Replay becomes available when this evaluation finishes'
                    : isError
                      ? 'No replay for a build with an evaluation error'
                      : isEmpty
                        ? 'Add creatures to replay this build'
                        : loading
                          ? 'Simulating replay…'
                          : `Open on-demand battle replay: ${entry.name} in ${pick.label}`}
                >
                  {loading ? <Loader2 size={13} className="compare-spin" aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
                  <span>{loading ? 'Simulating…' : 'Replay'}</span>
                </button>
              </header>

              <div className="compare-arena-col-score">
                <span className={`compare-status-badge is-${status}`}>
                  <StatusIcon status={status} />
                  {cell?.label ?? COMPARE_OUTCOME_LABELS.pending}
                </span>
                {cell && cell.keyNumbers.length > 0 && (
                  <span className="compare-arena-keynums">
                    {cell.keyNumbers.map((k) => (
                      <span key={k.key} className="compare-arena-keynum">
                        <em>{k.label}</em> <strong>{k.text}</strong>
                      </span>
                    ))}
                  </span>
                )}
                {cell && (cell.leads > 0 || cell.ties > 0) && (
                  <span className="compare-arena-leads">
                    {cell.leads} lead{cell.leads === 1 ? '' : 's'} · {cell.ties} tie{cell.ties === 1 ? '' : 's'}
                  </span>
                )}
              </div>

              {isError && column?.error && (
                <p className="compare-arena-error" role="alert">
                  <AlertTriangle size={12} aria-hidden="true" /> {column.error}
                </p>
              )}
              {isEmpty && !isError && (
                <p className="compare-arena-empty-note">
                  <Info size={12} aria-hidden="true" /> No creatures — add creatures in Edit to evaluate.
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
                      title={bar.tooltip}
                    >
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
                          className={`arena-bar-fill${bar.isBest ? ' is-best' : ''}${bar.isTiedBest ? ' is-tied' : ''}${
                            bar.widthPct > 0 ? ' is-drawn' : ''
                          }`}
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
                            : bar.available && row.dir !== 'none' ? `${bar.widthPct}% of leader` : ''}
                        </span>
                      </div>
                    </div>
                  );
                })}
                {headlineRows.length === 0 && (
                  <p className="compare-muted-line">No focus metrics available for this scenario yet.</p>
                )}
              </div>

              <footer className="compare-arena-col-foot">
                <Link
                  to={`/build/${entry.build.id}/numbers${handoff.search}`}
                  state={handoff.state}
                  className="btn btn-sm"
                  title={`Open Numbers for ${entry.name} on ${pick.label}`}
                >
                  Numbers in scenario
                </Link>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onOpenBuild(i)}
                  aria-label={`Open build details for ${entry.name}`}
                >
                  Build details
                </button>
              </footer>
            </article>
          );
        })}
      </div>

      <p className="compare-arena-legend">
        <Info size={12} aria-hidden="true" /> Bars are normalized to the row leader (100%); gold marks the best (or tied best) value.
        Deltas compare each build with the leader using the same metric delta rules; <strong>Raw numbers</strong> reveals exact values.
        {showDeltas ? ' Detailed tables show change vs the starting build.' : ''}
      </p>

      <Accordion
        className="compare-all-metrics-acc"
        title="All scenario focus metrics & metric definitions"
        meta={`${view.primary.length} focus · ${view.secondary.length} more`}
        icon={<Info size={13} aria-hidden="true" />}
      >
        <div className="compare-scenario-metrics">
          <div className="compare-subhead">
            <h3>Scenario focus metrics</h3>
            <span className="compare-subhead-note">Verdict counts these focus outcome metrics only</span>
          </div>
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
          <details className="compare-more-metrics compare-print-expand">
            <summary>
              <Info size={13} aria-hidden="true" /> More metrics ({view.secondary.length}), metric definitions &amp; delta rules
              <ChevronDown size={13} className="compare-next-chevron" aria-hidden="true" />
            </summary>
            <div className="compare-more-metrics-body">
              <p className="compare-muted-line">
                Additional metrics are informational and not counted in this scenario’s verdict. Deltas compare each build against the starting build (slot 1).
              </p>
              <MetricComparisonTable
                rows={view.secondary}
                entries={entries}
                outcome={outcome}
                showDeltas={showDeltas}
                pendingIndices={pendingIndices}
                ariaLabel={`${pick.label} additional metrics table`}
                className="compare-more-table"
              />
              <div className="compare-scenario-defs">
                <h3>Metric definitions</h3>
                <dl>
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
              </div>
            </div>
          </details>
        </div>
      </Accordion>
    </section>
  );
}

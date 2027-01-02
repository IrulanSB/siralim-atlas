import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Activity, AlertTriangle, ArrowRight, Clock, Minus, Shield, Target, TrendingDown, TrendingUp } from 'lucide-react';
import type { AppData, Build, DataIndexes, SharedBuildEvidence } from '../../lib/types';
import { DEFAULT_SIM_OPTIONS } from '../../lib/sim/types';
import type { UpgradeDiff } from './upgradeDiff';
import {
  IMPACT_BAR_METRICS,
  IMPACT_METRICS,
  assessEvidenceSanity,
  assessImpactComparison,
  computeUpgradeEvidence,
  deltaDirection,
  diffKindCounts,
  diffSlotCounts,
  evidenceDiffers,
  evidenceMetricValue,
  formatMetricDelta,
  formatMetricValue,
  formatStatNumber,
  hasStatDeltas,
  impactBarWidths,
  partyBaseStats,
  statDeltaRows,
  type ImpactMetricKey,
} from './upgradeImpactModel';
import { UPGRADE_SLOT_FILTERS, type UpgradeSlotFilterId } from './upgradeModel';

const METRIC_BY_KEY = new Map(IMPACT_METRICS.map((m) => [m.key, m]));

function metricDef(key: ImpactMetricKey) {
  return METRIC_BY_KEY.get(key)!;
}

function DeltaBadge({ before, after, metricKey }: { before: number | null; after: number | null; metricKey: ImpactMetricKey }) {
  const def = metricDef(metricKey);
  const dir = deltaDirection(before, after, def.higherIsBetter);
  const text = formatMetricDelta(metricKey, before, after);
  return (
    <span className={`up-impact-delta is-${dir}`} data-dir={dir}>
      {dir === 'up' ? <TrendingUp size={10} aria-hidden="true" /> : dir === 'down' ? <TrendingDown size={10} aria-hidden="true" /> : <Minus size={10} aria-hidden="true" />}
      {text}
    </span>
  );
}

function MiniBar({ pct, tone = 'gold' }: { pct: number; tone?: 'gold' | 'green' | 'red' | 'blue' }) {
  return (
    <span className="up-impact-track" aria-hidden="true">
      <span className={`up-impact-fill is-${tone}`} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
    </span>
  );
}

/** Compact benchmark snapshot shown inside the target-reached panel. */
export function UpgradeReachedSnapshot({ build, data, index }: { build: Build; data: AppData; index: DataIndexes }) {
  const [evidence, setEvidence] = useState<SharedBuildEvidence | null>(null);
  const [computing, setComputing] = useState(true);
  useEffect(() => {
    let active = true;
    setComputing(true);
    const timer = setTimeout(() => {
      if (!active) return;
      setEvidence(computeUpgradeEvidence(data, build, index));
      setComputing(false);
    }, 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [build, data, index]);
  const sanityIssues = useMemo(() => assessEvidenceSanity(evidence, 'this build'), [evidence]);
  if (computing) {
    return (
      <div className="up-reached-snap is-computing" role="status" data-testid="reached-benchmark-computing" aria-label="Benchmark snapshot computing">
        <span className="up-sim-tag">Simulated</span> · computing…
      </div>
    );
  }
  if (!evidence) return null;
  if (sanityIssues.length > 0) {
    return (
      <div className="up-reached-snap is-anomaly" role="status" data-testid="reached-benchmark-anomaly" aria-label="Benchmark snapshot hidden">
        <AlertTriangle size={12} aria-hidden="true" />
        <span>Benchmark snapshot hidden — the simulation returned implausible values.</span>
      </div>
    );
  }
  const score = evidenceMetricValue(evidence, 'score');
  const rows: { key: ImpactMetricKey; value: number | null; pct: number }[] = [
    { key: 'damage', value: evidenceMetricValue(evidence, 'damage'), pct: impactBarWidths('damage', evidenceMetricValue(evidence, 'damage'), null).before },
    { key: 'survivability', value: evidenceMetricValue(evidence, 'survivability'), pct: evidenceMetricValue(evidence, 'survivability') ?? 0 },
    { key: 'consistency', value: evidenceMetricValue(evidence, 'consistency'), pct: evidenceMetricValue(evidence, 'consistency') ?? 0 },
    { key: 'reliability', value: evidenceMetricValue(evidence, 'reliability'), pct: evidenceMetricValue(evidence, 'reliability') ?? 0 },
  ];
  return (
    <div className="up-reached-snap" data-testid="reached-benchmark-snapshot" aria-label="Benchmark snapshot for the current build">
      <div className="up-reached-snap-score">
        <span className="up-reached-snap-cap">Benchmark score</span>
        <strong>{formatMetricValue('score', score)}</strong>
        <span className="up-reached-snap-sub">/ 100 · default benchmarks</span>
      </div>
      <div className="up-reached-snap-bars">
        {rows.map((row) => {
          const def = metricDef(row.key);
          return (
            <div className="up-reached-snap-row" key={row.key}>
              <span>{def.short}</span>
              <MiniBar pct={row.pct} tone={row.key === 'damage' ? 'gold' : 'green'} />
              <strong>{formatMetricValue(row.key, row.value)}</strong>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export interface UpgradeImpactProps {
  build: Build;
  previewBuild: Build;
  targetBuild: Build;
  data: AppData;
  index: DataIndexes;
  diff: UpgradeDiff;
  selectedCount: number;
  totalCount: number;
  slotFilter: UpgradeSlotFilterId;
  onSelectSlot: (slot: UpgradeSlotFilterId) => void;
  /** Optional precomputed snapshots (undefined = compute; null = computed unavailable). */
  evidenceCurrent?: SharedBuildEvidence | null;
  evidencePreview?: SharedBuildEvidence | null;
  evidenceTarget?: SharedBuildEvidence | null;
  /** True while async evidence is computing; shows lean Simulated placeholders instead of numbers. */
  evidenceComputing?: boolean;
}

export function UpgradeImpact({
  build, previewBuild, targetBuild, data, index, diff, selectedCount, totalCount, slotFilter, onSelectSlot,
  evidenceCurrent, evidencePreview, evidenceTarget, evidenceComputing = false,
}: UpgradeImpactProps) {
  const currentEvidence = useMemo(
    () => (evidenceCurrent !== undefined
      ? evidenceCurrent
      : (evidenceComputing ? null : computeUpgradeEvidence(data, build, index))),
    [evidenceCurrent, evidenceComputing, data, build, index],
  );
  const previewEvidence = useMemo(
    () => (evidencePreview !== undefined
      ? evidencePreview
      : (evidenceComputing ? null
        : (previewBuild === build ? currentEvidence : computeUpgradeEvidence(data, previewBuild, index)))),
    [evidencePreview, evidenceComputing, data, previewBuild, build, index, currentEvidence],
  );
  const targetEvidence = useMemo(
    () => (evidenceTarget !== undefined
      ? evidenceTarget
      : (evidenceComputing ? null
        : (targetBuild === build ? currentEvidence : targetBuild === previewBuild ? previewEvidence : computeUpgradeEvidence(data, targetBuild, index)))),
    [evidenceTarget, evidenceComputing, data, targetBuild, build, previewBuild, index, currentEvidence, previewEvidence],
  );
  // All three snapshots use the same shared default-benchmark scope; reject non-finite,
  // out-of-range or extreme-outlier values before they can surface as absurd impact numbers.
  const sanity = useMemo(
    () => (evidenceComputing
      ? { ok: true, issues: [] }
      : assessImpactComparison([
        { label: 'current build', evidence: currentEvidence },
        { label: 'selected preview', evidence: previewEvidence },
        { label: 'target build', evidence: targetEvidence },
      ])),
    [evidenceComputing, currentEvidence, previewEvidence, targetEvidence],
  );

  const currentStats = useMemo(() => partyBaseStats(build, index), [build, index]);
  const previewStats = useMemo(() => partyBaseStats(previewBuild, index), [previewBuild, index]);
  const statRows = useMemo(() => statDeltaRows(currentStats, previewStats), [currentStats, previewStats]);

  const kindRows = useMemo(() => diffKindCounts(diff), [diff]);
  const slotRows = useMemo(() => diffSlotCounts(diff), [diff]);
  const maxKindChanged = Math.max(1, ...kindRows.map((r) => r.changed));
  const targetDiffers = evidenceDiffers(currentEvidence, targetEvidence);

  if (!evidenceComputing && !currentEvidence) {
    return (
      <section className="up-impact obs-panel" aria-label="Projected impact" data-testid="upgrade-impact">
        <div className="up-section-head">
          <h2 className="up-section-title">Projected impact</h2>
          <span className="up-section-count">Simulated · unavailable</span>
        </div>
      </section>
    );
  }

  const scoreBefore = currentEvidence ? evidenceMetricValue(currentEvidence, 'score') : null;
  const scoreAfter = previewEvidence ? evidenceMetricValue(previewEvidence, 'score') : null;
  const scoreTarget = targetDiffers ? evidenceMetricValue(targetEvidence, 'score') : null;
  const scoreBars = impactBarWidths('score', scoreBefore, scoreAfter, scoreTarget);
  const ttkBefore = currentEvidence ? evidenceMetricValue(currentEvidence, 'enemyTtk') : null;
  const ttkAfter = previewEvidence ? evidenceMetricValue(previewEvidence, 'enemyTtk') : null;
  const enemyHpAfter = previewEvidence?.enemy?.enemyHpRemainingPct ?? null;
  const enemyHpBefore = currentEvidence?.enemy?.enemyHpRemainingPct ?? null;
  const enemyCleared = enemyHpAfter != null ? enemyHpAfter <= 0.001 : ttkAfter != null;
  const enemyClearedBefore = enemyHpBefore != null ? enemyHpBefore <= 0.001 : ttkBefore != null;
  const selfCoverage = currentEvidence?.coverage ?? null;
  const changedAll = diff.changed;

  return (
    <section className="up-impact obs-panel" aria-label="Projected impact" data-testid="upgrade-impact" data-computing={evidenceComputing ? 'true' : undefined}>
      <div className="up-section-head">
        <h2 className="up-section-title">Projected impact</h2>
        <span className="up-section-count">
          {evidenceComputing
            ? 'Simulated · computing…'
            : !sanity.ok
              ? 'Simulated · anomaly hidden'
              : `Simulated · ${selectedCount === totalCount ? 'all actions' : `${selectedCount}/${totalCount} selected`}`}
        </span>
        <div className="up-section-controls">
          <span className="up-impact-chip">Benchmark gear</span>
          <span className="up-impact-chip">Lv {DEFAULT_SIM_OPTIONS.level} · {DEFAULT_SIM_OPTIONS.horizon} turns</span>
        </div>
      </div>

      <div className="up-impact-body">
        {evidenceComputing && (
          <div className="up-impact-computing" role="status" data-testid="upgrade-impact-computing" aria-label="Simulated evidence computing">
            <div className="up-impact-computing-head">
              <span className="up-sim-tag">Simulated</span>
              <span className="up-impact-muted">computing…</span>
            </div>
            <div className="up-impact-skel-row">
              <span className="up-impact-skel-label" />
              <span className="up-impact-skel-bar" style={{ width: '92%' }} />
            </div>
            <div className="up-impact-skel-row">
              <span className="up-impact-skel-label" />
              <span className="up-impact-skel-bar" style={{ width: '68%' }} />
            </div>
            <div className="up-impact-skel-row">
              <span className="up-impact-skel-label" />
              <span className="up-impact-skel-bar" style={{ width: '80%' }} />
            </div>
          </div>
        )}
        {!evidenceComputing && !sanity.ok && (
          <div className="up-impact-anomaly" role="status" data-testid="upgrade-impact-anomaly">
            <div className="up-impact-anomaly-head">
              <AlertTriangle size={13} aria-hidden="true" />
              <strong>Simulation anomaly — projected impact hidden</strong>
            </div>
            <p>Implausible benchmark value — numbers hidden; loadout diff unaffected.</p>
            {sanity.issues.length > 0 && (
              <ul className="up-impact-anomaly-list">
                {sanity.issues.slice(0, 2).map((issue) => <li key={issue}>{issue}.</li>)}
              </ul>
            )}
            <Link to={`/build/${build.id}/numbers`} className="btn btn-sm btn-ghost up-impact-anomaly-link">
              Open Numbers
            </Link>
          </div>
        )}
        {!evidenceComputing && sanity.ok && (
          <>
        {/* Objective score gauge ------------------------------------------------ */}
        <div className="up-impact-score" data-testid="impact-score">
          <div className="up-impact-score-head">
            <span className="up-impact-cap"><Target size={11} aria-hidden="true" /> Benchmark score</span>
            <span className="up-impact-score-vals">
              <span className="up-impact-before">{formatMetricValue('score', scoreBefore)}</span>
              <ArrowRight size={11} aria-hidden="true" />
              <strong className="up-impact-after">{formatMetricValue('score', scoreAfter)}</strong>
              <DeltaBadge before={scoreBefore} after={scoreAfter} metricKey="score" />
            </span>
          </div>
          <div
            className="up-impact-score-track"
            role="img"
            aria-label={`Benchmark score ${formatMetricValue('score', scoreBefore)} before, ${formatMetricValue('score', scoreAfter)} after${scoreTarget != null ? `, target ${formatMetricValue('score', scoreTarget)}` : ''}. Normalized 0–100 benchmark.`}
          >
            <span className="up-impact-score-fill" style={{ width: `${scoreBars.after}%` }} />
            <span className="up-impact-score-before" style={{ left: `${scoreBars.before}%` }} />
            {scoreBars.target != null && <span className="up-impact-score-target" style={{ left: `${scoreBars.target}%` }} />}
          </div>
          <div className="up-impact-score-legend">
            <span><i className="is-before" aria-hidden="true" /> Current {formatMetricValue('score', scoreBefore)}</span>
            <span><i className="is-after" aria-hidden="true" /> Projected {formatMetricValue('score', scoreAfter)}</span>
            {scoreTarget != null && <span><i className="is-target" aria-hidden="true" /> Target {formatMetricValue('score', scoreTarget)}</span>}
            <span className="up-impact-muted">0–100 weighted benchmark</span>
          </div>
        </div>

        {/* Before/after metric bars -------------------------------------------- */}
        <div className="up-impact-metrics" data-testid="impact-metrics">
          {IMPACT_BAR_METRICS.map((key) => {
            const def = metricDef(key);
            const before = evidenceMetricValue(currentEvidence, key);
            const after = evidenceMetricValue(previewEvidence, key);
            const targetVal = targetDiffers ? evidenceMetricValue(targetEvidence, key) : null;
            const bars = impactBarWidths(key, before, after, targetVal);
            const beforeText = formatMetricValue(key, before);
            const afterText = formatMetricValue(key, after);
            const dir = deltaDirection(before, after, def.higherIsBetter);
            return (
              <div className="up-impact-row" key={key} data-metric={key}>
                <span className="up-impact-label">{def.label}</span>
                <span
                  className="up-impact-pair"
                  role="img"
                  aria-label={`${def.label}: ${beforeText} before, ${afterText} after (${formatMetricDelta(key, before, after)}${targetVal != null ? `, target ${formatMetricValue(key, targetVal)}` : ''})`}
                >
                  <span className="up-impact-bar is-before" style={{ width: `${bars.before}%` }} />
                  <span className={`up-impact-bar is-after is-${dir}`} style={{ width: `${bars.after}%` }} />
                  {bars.target != null && <i className="up-impact-target-mark" style={{ left: `${bars.target}%` }} />}
                </span>
                <span className="up-impact-values">
                  <span className="up-impact-before">{beforeText}</span>
                  <ArrowRight size={10} aria-hidden="true" />
                  <strong className="up-impact-after">{afterText}</strong>
                  <DeltaBadge before={before} after={after} metricKey={key} />
                </span>
              </div>
            );
          })}
        </div>

        {/* Scenario proof ------------------------------------------------------ */}
        <div className="up-impact-proof" data-testid="impact-proof">
          <div className="up-impact-card">
            <div className="up-impact-card-head">
              <span className="up-impact-card-title"><Activity size={11} aria-hidden="true" /> Training Dummy benchmark</span>
              <span className="up-impact-tag">No enemy turns</span>
            </div>
            <div className="up-impact-tiles">
              <div>
                <span>Expected damage</span>
                <strong>{formatMetricValue('damage', evidenceMetricValue(previewEvidence, 'damage'))}</strong>
                <DeltaBadge before={evidenceMetricValue(currentEvidence, 'damage')} after={evidenceMetricValue(previewEvidence, 'damage')} metricKey="damage" />
              </div>
              <div>
                <span>Dummy TTK</span>
                <strong>{formatMetricValue('ttk', evidenceMetricValue(previewEvidence, 'ttk'))}</strong>
                <DeltaBadge before={evidenceMetricValue(currentEvidence, 'ttk')} after={evidenceMetricValue(previewEvidence, 'ttk')} metricKey="ttk" />
              </div>
              <div>
                <span>Consistency</span>
                <strong>{formatMetricValue('consistency', evidenceMetricValue(previewEvidence, 'consistency'))}</strong>
                <DeltaBadge before={evidenceMetricValue(currentEvidence, 'consistency')} after={evidenceMetricValue(previewEvidence, 'consistency')} metricKey="consistency" />
              </div>
              <div>
                <span>Speed</span>
                <strong>{formatMetricValue('speed', evidenceMetricValue(previewEvidence, 'speed'))}</strong>
                <DeltaBadge before={evidenceMetricValue(currentEvidence, 'speed')} after={evidenceMetricValue(previewEvidence, 'speed')} metricKey="speed" />
              </div>
            </div>
            <div className="up-impact-card-foot">
              <span>Model coverage <strong>{selfCoverage?.modeledPct ?? 0}%</strong></span>
              <span>Exact {selfCoverage?.exactPct ?? 0}%</span>
              <span>Unmodeled {selfCoverage?.unmodeledPct ?? 0}%</span>
            </div>
          </div>

          <div className="up-impact-card">
            <div className="up-impact-card-head">
              <span className="up-impact-card-title"><Shield size={11} aria-hidden="true" /> Enemy attack benchmark</span>
              <span className="up-impact-tag">Real enemies · {enemyCleared ? 'cleared' : 'not cleared'}</span>
            </div>
            <div className="up-impact-tiles">
              <div>
                <span>Turns to clear</span>
                <strong>{enemyCleared ? formatMetricValue('enemyTtk', ttkAfter) : 'Not cleared'}</strong>
                {enemyCleared && enemyClearedBefore
                  ? <DeltaBadge before={ttkBefore} after={ttkAfter} metricKey="enemyTtk" />
                  : <span className="up-impact-delta is-flat">{enemyCleared ? 'Cleared' : enemyHpAfter != null ? `${enemyHpAfter}% left` : '—'}</span>}
              </div>
              <div>
                <span>Survivability</span>
                <strong>{formatMetricValue('survivability', evidenceMetricValue(previewEvidence, 'survivability'))}</strong>
                <DeltaBadge before={evidenceMetricValue(currentEvidence, 'survivability')} after={evidenceMetricValue(previewEvidence, 'survivability')} metricKey="survivability" />
              </div>
              <div>
                <span>Reliability</span>
                <strong>{formatMetricValue('reliability', evidenceMetricValue(previewEvidence, 'reliability'))}</strong>
                <DeltaBadge before={evidenceMetricValue(currentEvidence, 'reliability')} after={evidenceMetricValue(previewEvidence, 'reliability')} metricKey="reliability" />
              </div>
              <div>
                <span>Control quality</span>
                <strong>{formatMetricValue('control', evidenceMetricValue(previewEvidence, 'control'))}</strong>
                <DeltaBadge before={evidenceMetricValue(currentEvidence, 'control')} after={evidenceMetricValue(previewEvidence, 'control')} metricKey="control" />
              </div>
            </div>
            <div className="up-impact-survival">
              <div className="up-impact-survival-head">
                <span><Shield size={10} aria-hidden="true" /> Survival margin · team HP left</span>
                <strong>{formatMetricValue('survivability', evidenceMetricValue(previewEvidence, 'survivability'))}</strong>
              </div>
              <div
                className="up-impact-surv-track"
                role="img"
                aria-label={`Team HP remaining after the enemy attack benchmark: ${formatMetricValue('survivability', evidenceMetricValue(previewEvidence, 'survivability'))}. Marker at 50% low-survival threshold.`}
              >
                <span
                  className="up-impact-surv-fill"
                  style={{ width: `${Math.max(0, Math.min(100, evidenceMetricValue(previewEvidence, 'survivability') ?? 0))}%` }}
                />
                <span className="up-impact-surv-risk" style={{ left: '50%' }} />
              </div>
              <div className="up-impact-survival-foot">
                <span>Enemy HP left <strong>{enemyHpAfter == null ? '—' : `${enemyHpAfter}%`}</strong></span>
                {enemyHpBefore != null && enemyHpAfter != null && enemyHpAfter !== enemyHpBefore && (
                  <span className={enemyHpAfter < enemyHpBefore ? 'is-good' : 'is-bad'}>
                    {enemyHpAfter < enemyHpBefore ? 'Clears further' : 'Clears less'}
                  </span>
                )}
                <span>50% risk marker</span>
              </div>
            </div>
          </div>
        </div>
          </>
        )}

        {/* Target-vs-current diff chart ---------------------------------------- */}
        <div className="up-impact-diff" data-testid="impact-diff">
          <div className="up-impact-diff-head">
            <span className="up-impact-cap"><Target size={11} aria-hidden="true" /> Target vs current</span>
            <span className="up-impact-muted">
              <strong>{changedAll}</strong> changed field{changedAll === 1 ? '' : 's'} · <strong>{diff.slotsChanged}</strong> section{diff.slotsChanged === 1 ? '' : 's'}
            </span>
          </div>
          <div className="up-impact-kinds">
            {kindRows.filter((row) => row.changed > 0).map((row) => (
              <div className="up-impact-kind-row" key={row.key} data-kind={row.key}>
                <span className="up-impact-kind-label">{row.label}</span>
                <span className="up-impact-kind-track" aria-hidden="true">
                  <span className="up-impact-kind-fill" style={{ width: `${Math.round((row.changed / maxKindChanged) * 100)}%` }} />
                </span>
                <span className="up-impact-kind-count"><strong>{row.changed}</strong>/{row.total}</span>
              </div>
            ))}
            {kindRows.every((row) => row.changed === 0) && (
              <span className="up-impact-muted">No loadout changes between current and target.</span>
            )}
          </div>
          <div className="up-impact-slots" role="group" aria-label="Filter diff and actions by section">
            {UPGRADE_SLOT_FILTERS.map((filter) => {
              const row = filter.id === 'all' ? null : slotRows.find((s) => s.key === filter.id);
              const count = filter.id === 'all' ? diff.changed : row?.changed ?? 0;
              const total = filter.id === 'all' ? diff.changed || 1 : row?.total ?? 1;
              const active = slotFilter === filter.id;
              const shortLabel = filter.id === 'all' ? 'All' : filter.label.replace('Slot ', '');
              return (
                <button
                  key={filter.id}
                  type="button"
                  className={`up-impact-slot${active ? ' is-active' : ''}${count === 0 ? ' is-zero' : ''}`}
                  aria-pressed={active}
                  aria-label={`${filter.label}: ${count} changed field${count === 1 ? '' : 's'}`}
                  onClick={() => onSelectSlot(active && filter.id !== 'all' ? 'all' : filter.id)}
                >
                  <span className="up-impact-slot-tag">{shortLabel}</span>
                  <span className="up-impact-slot-count">{filter.id === 'all' ? count : `${count}`}</span>
                  <span className="up-impact-slot-bar" aria-hidden="true">
                    <span style={{ width: `${count === 0 ? 0 : Math.max(8, Math.round((count / Math.max(1, total)) * 100))}%` }} />
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected base-stat deltas ------------------------------------------- */}
        {selectedCount > 0 && (
          <div className="up-impact-stats" data-testid="impact-stat-deltas">
            <span className="up-impact-cap"><Clock size={11} aria-hidden="true" /> Selected base-stat deltas</span>
            {hasStatDeltas(statRows) ? (
              <div className="up-impact-stat-list">
                {statRows.map((row) => (
                  <span
                    key={row.key}
                    className={`up-impact-stat${row.delta > 0 ? ' is-up' : row.delta < 0 ? ' is-down' : ''}`}
                    aria-label={`${row.label}: ${formatStatNumber(row.before)} to ${formatStatNumber(row.after)} (${row.delta > 0 ? '+' : ''}${formatStatNumber(row.delta)})`}
                  >
                    <em>{row.label}</em>
                    <span>{formatStatNumber(row.before)}</span>
                    <ArrowRight size={9} aria-hidden="true" />
                    <strong>{formatStatNumber(row.after)}</strong>
                    {row.delta !== 0 && (
                      <b>{row.delta > 0 ? '+' : ''}{formatStatNumber(row.delta)}</b>
                    )}
                  </span>
                ))}
              </div>
            ) : (
              <span className="up-impact-muted">No base-stat changes in the selected actions.</span>
            )}
          </div>
        )}
      </div>

      {evidenceComputing ? (
        <p className="up-impact-note"><span className="up-sim-tag">Simulated</span> · computing…</p>
      ) : sanity.ok ? (
        <p className="up-impact-note">Modeled estimate; not a guarantee.</p>
      ) : (
        <p className="up-impact-note">Hidden until scopes match.</p>
      )}
    </section>
  );
}

export default UpgradeImpact;

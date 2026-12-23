import { Fragment, useState } from 'react';
import {
  AlertTriangle, CheckCircle2, ChevronDown, Info,
} from 'lucide-react';
import { InfoTip } from '../../../components/InfoTip';
import type { DataIndexes, PartySlot, RelicPlan } from '../../../lib/types';
import {
  coverageInfoFromSummary,
  coverageSummaryText,
  fmtDamage as formatDamage,
  sourceKindLabel,
  type CompareColumn,
  type CoverageInfo,
  type MetricRow,
  type SourceComparison,
} from '../../../lib/compareReport';
import {
  COMPARE_OUTCOME_LABELS,
  MECHANISM_FIELDS,
  type CompareScenarioOutcome,
} from '../../../lib/sim/compareEvaluate';
import type { SimResult } from '../../../lib/sim/types';

function fmtInt(n: number): string {
  return Number.isFinite(n) ? Math.round(n).toLocaleString('en-US') : '—';
}

/* --------------------------------------------------------------------------
 * Full metric matrix table (used in drawers/accordions; focus metrics & more)
 * -------------------------------------------------------------------------- */

export function MetricComparisonTable({
  rows, entries, outcome, showDeltas, pendingIndices, ariaLabel, className = '', singleBuild = false,
}: {
  rows: MetricRow[];
  entries: { key: string; name: string }[];
  outcome: CompareScenarioOutcome;
  showDeltas: boolean;
  pendingIndices: number[];
  ariaLabel: string;
  className?: string;
  singleBuild?: boolean;
}) {
  const pendingSet = new Set(pendingIndices);
  if (rows.length === 0) return <p className="compare-muted-line">No metrics available for this view.</p>;
  return (
    <div className={`sim-table-wrap compare-table-wrap compare-metrics-wrap ${className}`.trim()} tabIndex={0} role="group" aria-label={`${ariaLabel}; scroll horizontally for more columns`}>
      <table className="sim-table compare-table compare-metrics-table">
        <thead>
          <tr>
            <th scope="col">Metric</th>
            {entries.map((entry, i) => {
              const cell = outcome.cells[i];
              const pending = pendingSet.has(i);
              return (
                <th scope="col" key={entry.key}>
                  <div className="compare-th-name">{entry.name}</div>
                  <span className="compare-th-sub">
                    {pending ? COMPARE_OUTCOME_LABELS.pending : cell?.label ?? '—'}
                    {!pending && cell && (cell.leads > 0 || cell.ties > 0)
                      ? ` · ${cell.leads} lead${cell.leads === 1 ? '' : 's'} · ${cell.ties} tie${cell.ties === 1 ? '' : 's'}`
                      : ''}
                  </span>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.key}
              data-metric={row.key}
              className={`compare-metric-row compare-metric-${row.key}${row.grade !== 'outcome' ? ' is-secondary' : ''}`}
            >
              <th scope="row">{row.label}</th>
              {entries.map((entry, i) => {
                const cell = row.cells[i];
                const pending = pendingSet.has(i);
                const isBest = !pending && row.bestIndices.includes(i);
                const classes = [
                  isBest ? 'is-best' : '',
                  row.isTie && isBest ? 'is-tied' : '',
                  row.dir !== 'none' ? 'num' : '',
                  pending ? 'is-pending-cell' : '',
                ].filter(Boolean).join(' ');
                return (
                  <td key={entry.key} data-label={entry.name} className={classes || undefined}>
                    <span className="compare-cell-value">
                      <span className="compare-cell-text">
                        {pending ? COMPARE_OUTCOME_LABELS.pending : cell?.text ?? '—'}
                      </span>
                      {isBest && (
                        <span className={`compare-best-badge${row.isTie ? ' is-tied' : ''}`}>
                          <CheckCircle2 size={12} className="compare-best-icon" aria-hidden="true" />
                          <span>{row.isTie ? 'Best · tied' : 'Best'}</span>
                        </span>
                      )}
                      {showDeltas && i > 0 && !pending && cell?.delta && (
                        <span className={`compare-delta is-${cell.delta.tone}`}>
                          {cell.delta.text}
                          <span className="sr-only"> change vs starting build ({entries[0]?.name ?? ''})</span>
                        </span>
                      )}
                    </span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* --------------------------------------------------------------------------
 * Single-build metrics table (Build detail drawer: full per-build numbers)
 * -------------------------------------------------------------------------- */

export function SingleBuildMetricTable({
  rows, index, scenarioLabel,
}: {
  rows: MetricRow[];
  index: number;
  scenarioLabel: string;
}) {
  if (rows.length === 0) return <p className="compare-muted-line">No metrics available for this scenario yet.</p>;
  return (
    <div className="sim-table-wrap compare-table-wrap compare-metrics-wrap" tabIndex={0} role="group" aria-label={`${scenarioLabel} all metrics for this build`}>
      <table className="sim-table compare-table compare-metrics-table compare-build-metrics-table">
        <thead>
          <tr>
            <th scope="col">Metric</th>
            <th scope="col">Value</th>
            <th scope="col">vs start</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const cell = row.cells[index];
            const isBest = row.bestIndices.includes(index);
            return (
              <tr
                key={row.key}
                data-metric={row.key}
                className={`compare-metric-row${row.grade !== 'outcome' ? ' is-secondary' : ''}`}
              >
                <th scope="row">
                  {row.label}
                  <InfoTip content={row.definition} label={`${row.label} definition`} />
                  {row.grade !== 'outcome' && (
                    <span className="compare-def-tag">{row.grade === 'quality' ? 'plan quality · not scored' : 'info · not scored'}</span>
                  )}
                </th>
                <td className={isBest ? 'num is-best' : row.dir !== 'none' ? 'num' : undefined}>
                  <span className="compare-cell-value">
                    <span className="compare-cell-text">{cell?.text ?? '—'}</span>
                    {isBest && (
                      <span className={`compare-best-badge${row.isTie ? ' is-tied' : ''}`}>
                        <CheckCircle2 size={12} className="compare-best-icon" aria-hidden="true" />
                        <span>{row.isTie ? 'Best · tied' : 'Best'}</span>
                      </span>
                    )}
                  </span>
                </td>
                <td className="num">{index > 0 && cell?.delta ? <span className={`compare-delta is-${cell.delta.tone}`}>{cell.delta.text}</span> : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/* --------------------------------------------------------------------------
 * Mechanism counters (info only, never scored)
 * -------------------------------------------------------------------------- */

export function MechanismChips({ outcome, entries }: { outcome: CompareScenarioOutcome; entries: { key: string; name: string }[] }) {
  return (
    <div className="compare-mechanisms" aria-label="Mechanism counters (informational only, not scored)">
      <div className="compare-subhead">
        <h3>Mechanisms</h3>
        <span className="compare-not-scored-tag">info only · not scored</span>
      </div>
      <div className="compare-mech-grid">
        {entries.map((entry, i) => {
          const mech = outcome.mechanisms.find((m) => m.index === i)?.counts;
          const cell = outcome.cells[i];
          const unavailable = !mech || !cell || cell.status === 'empty' || cell.status === 'error' || cell.status === 'pending';
          return (
            <div className="compare-mech-row" key={entry.key} data-build-key={entry.key}>
              <span className="compare-mech-build">{entry.name}</span>
              <span className="compare-mech-chips">
                {unavailable ? (
                  <span className="compare-mech-chip is-muted">—</span>
                ) : (
                  MECHANISM_FIELDS.map((field) => (
                    <InfoTip
                      key={field.key}
                      plain
                      content={field.title}
                      label={`${field.label} details`}
                      triggerClassName={`compare-mech-chip${mech[field.key] === 0 ? ' is-zero' : ''}`}
                    >
                      {field.label} <strong>{fmtInt(mech[field.key])}</strong>
                    </InfoTip>
                  ))
                )}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------------
 * Enemy coverage list (info only)
 * -------------------------------------------------------------------------- */

export function EnemyCoverageList({
  outcome, entries, hasResult,
}: {
  outcome: CompareScenarioOutcome;
  entries: { key: string; name: string }[];
  hasResult: (index: number) => boolean;
}) {
  const any = outcome.enemyCoverage.some((r) => r.total != null && r.total > 0);
  return (
    <div className="compare-scenario-enemy-cov">
      <div className="compare-subhead">
        <h3>Enemy coverage</h3>
        <span className="compare-not-scored-tag">info only</span>
      </div>
      {!any ? (
        <p className="compare-muted-line">No enemy effects in this scenario.</p>
      ) : (
        <ul className="compare-enemy-cov-list">
          {outcome.enemyCoverage.map((row) => {
            if (row.total == null || row.total === 0) return null;
            if (!entries[row.index] || !hasResult(row.index)) return null;
            return (
              <li key={`${row.name}-${row.index}`} className={row.unmodeled.length > 0 || (row.pct ?? 0) < 100 ? 'is-warn' : ''}>
                <strong>{row.name}</strong>: {row.pct ?? 0}% modeled ({row.modeled ?? 0}/{row.total})
                {row.unmodeled.length > 0 ? ` · unmodeled: ${row.unmodeled.join(', ')}` : ' · all active enemy effects modeled'}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/* --------------------------------------------------------------------------
 * Damage by source comparison table
 * -------------------------------------------------------------------------- */

const SCENARIO_SOURCE_TOP = 5;

export function SourceComparisonTable({
  sourceComparison, entries, scenarioLabel,
}: {
  sourceComparison: SourceComparison;
  entries: { key: string; name: string }[];
  scenarioLabel: string;
}) {
  const [showAll, setShowAll] = useState(false);
  if (sourceComparison.rows.length === 0) return null;
  const visibleRows = showAll ? sourceComparison.rows : sourceComparison.rows.slice(0, SCENARIO_SOURCE_TOP);
  const hasMore = sourceComparison.rows.length > SCENARIO_SOURCE_TOP;
  return (
    <div className="compare-scenario-sources">
      <div className="compare-subhead">
        <h3>Damage by source</h3>
        <span className="compare-subhead-note">union across builds · top {SCENARIO_SOURCE_TOP}</span>
        {hasMore && (
          <button
            type="button"
            className="btn btn-sm compare-show-all-btn"
            onClick={() => setShowAll((v) => !v)}
          >
            {showAll ? `Show top ${SCENARIO_SOURCE_TOP}` : `Show all (${sourceComparison.rows.length})`}
          </button>
        )}
      </div>
      <div className="sim-table-wrap compare-table-wrap" tabIndex={0} role="group" aria-label={`${scenarioLabel} damage source comparison table; scroll horizontally for more columns`}>
        <table className="sim-table compare-table compare-source-table">
          <thead>
            <tr>
              <th scope="col">Source</th>
              {entries.map((entry) => <th scope="col" key={entry.key}>{entry.name}</th>)}
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((sourceRow) => {
              const amounts = sourceRow.cells.map((cell) => (cell ? cell.amount : null));
              const max = sourceRow.max;
              const maxCount = max > 0 ? amounts.filter((v) => v === max).length : 0;
              return (
                <tr key={sourceRow.source}>
                  <th scope="row" className="compare-source-th">
                    <span className="compare-source-name">{sourceRow.source}</span>
                    <span className="compare-source-kind">{sourceKindLabel(sourceRow.kind)}</span>
                  </th>
                  {sourceRow.cells.map((cell, i) => {
                    const isBest = !!cell && max > 0 && cell.amount === max;
                    const tied = isBest && maxCount > 1;
                    return (
                      <td key={entries[i]?.key ?? i} className={`num${isBest ? ' is-best' : ''}${tied ? ' is-tied' : ''}`}>
                        {cell ? (
                          <span className="compare-cell-value">
                            <span className="compare-cell-text">{formatDamage(cell.amount)} · {cell.pct}%</span>
                            {isBest && (
                              <span className={`compare-best-badge${tied ? ' is-tied' : ''}`}>
                                <CheckCircle2 size={12} className="compare-best-icon" aria-hidden="true" />
                                <span>{tied ? 'Best · tied' : 'Best'}</span>
                              </span>
                            )}
                          </span>
                        ) : '—'}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
            <tr className="compare-source-total">
              <th scope="row">Total</th>
              {sourceComparison.totals.map((total, i) => (
                <td key={entries[i]?.key ?? i} className="num">{formatDamage(total)}</td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------------
 * Party slot detail (party & fusions comparisons)
 * -------------------------------------------------------------------------- */

export function SlotDetails({
  slot, relic, index,
}: {
  slot: PartySlot | undefined;
  relic: RelicPlan | undefined;
  index: DataIndexes;
}) {
  if (!slot?.creatureId) return <span className="compare-empty-slot">— empty —</span>;
  const primary = index.creatureById.get(slot.creatureId)?.name ?? slot.creatureId;
  const fusion = slot.fusionId ? index.creatureById.get(slot.fusionId)?.name ?? slot.fusionId : null;
  const traitName = slot.artifactTraitId ? index.traitById.get(slot.artifactTraitId)?.name ?? slot.artifactTraitId : null;

  const art = slot.artifact;
  const artTypeName = art?.typeId ? index.artifactTypeById.get(art.typeId)?.name ?? art.typeId : null;
  const artBits: string[] = [];
  if (artTypeName) artBits.push(artTypeName);
  if (art && (artTypeName || art.tier > 1 || art.extraUpgrade)) {
    artBits.push(`T${art.tier}${art.extraUpgrade ? '+' : ''}`);
  }
  const modNames: string[] = [];
  for (const id of [...(art?.statSlots ?? []), ...(art?.trickSlots ?? [])]) {
    if (id) modNames.push(index.artModById.get(id)?.name ?? id);
  }
  if (art?.spellSlotId) modNames.push(index.spellById.get(art.spellSlotId)?.name ?? art.spellSlotId);

  const gemItems: { spell: string; tier: number; props: string[] }[] = [];
  for (const gem of slot.gems ?? []) {
    if (!gem?.spellId) continue;
    const spellName = index.spellById.get(gem.spellId)?.name ?? gem.spellId;
    const props: string[] = [];
    for (const pid of gem.propertyIds ?? []) {
      if (pid) props.push(index.gemPropById.get(pid)?.name ?? pid);
    }
    gemItems.push({ spell: spellName, tier: gem.tier, props });
  }

  let netherText: string | null = null;
  if (slot.nether?.enabled) {
    const bits: string[] = [`rarity ${slot.nether.rarity}`];
    const netherTraits: string[] = [];
    for (const id of slot.nether.traitIds ?? []) {
      if (id) netherTraits.push(index.traitById.get(id)?.name ?? id);
    }
    const netherSpells: string[] = [];
    for (const id of slot.nether.spellIds ?? []) {
      if (id) netherSpells.push(index.spellById.get(id)?.name ?? id);
    }
    if (netherTraits.length) bits.push(`traits: ${netherTraits.join(', ')}`);
    if (netherSpells.length) bits.push(`spells: ${netherSpells.join(', ')}`);
    netherText = bits.join(' · ');
  }

  let relicText: string | null = null;
  if (relic?.relicId) {
    const relicName = index.relicById.get(relic.relicId)?.name ?? relic.relicId;
    relicText = `${relicName} · rank ${relic.rank}`;
  }

  return (
    <div className="compare-slot">
      <div className="compare-slot-main">
        <strong>{primary}</strong>
        {fusion && <span className="compare-slot-fusion"> + {fusion}</span>}
      </div>
      <div className="compare-slot-row"><em>Trait</em><span>{traitName ?? '—'}</span></div>
      <div className="compare-slot-row"><em>Artifact</em><span>{artBits.length ? artBits.join(' · ') : '—'}</span></div>
      {modNames.length > 0 && <div className="compare-slot-row"><em>Mods</em><span>{modNames.join(', ')}</span></div>}
      <div className="compare-slot-row">
        <em>Gems</em>
        {gemItems.length > 0 ? (
          <ul className="compare-gem-list" aria-label="Spell gems and properties">
            {gemItems.map((gem, gi) => (
              <li key={gi} className="compare-gem-item">
                <span className="compare-gem-spell">{gem.spell}</span>
                <span className="compare-gem-tier"> T{gem.tier}</span>
                {gem.props.length > 0 && (
                  <span className="compare-gem-props">
                    {gem.props.map((prop, pi) => (
                      <Fragment key={prop}>
                        {pi > 0 ? ', ' : ' · '}
                        <span className="compare-gem-prop">{prop}</span>
                      </Fragment>
                    ))}
                  </span>
                )}
              </li>
            ))}
          </ul>
        ) : <span>—</span>}
      </div>
      {relicText && <div className="compare-slot-row"><em>Relic</em><span>{relicText}</span></div>}
      {netherText && <div className="compare-slot-row"><em>Nether</em><span>{netherText}</span></div>}
      {slot.notes?.trim() && (
        <div className="compare-slot-row compare-slot-notes"><em>Slot commentary</em><span>{slot.notes.trim()}</span></div>
      )}
    </div>
  );
}

/* --------------------------------------------------------------------------
 * Build coverage detail (full modeled/unmodeled entries + assumptions)
 * -------------------------------------------------------------------------- */

export function CoverageDetail({
  result, fallbackInfo, emptyHint = 'No result available yet.',
}: {
  result: SimResult | null;
  fallbackInfo?: CoverageInfo | null;
  emptyHint?: string;
}) {
  if (!result) {
    const info = fallbackInfo ?? null;
    return (
      <p className="sim-panel-note">
        {info ? `${coverageSummaryText(info)} — ${emptyHint}` : emptyHint}
      </p>
    );
  }
  const r = result;
  return (
    <div className="compare-cov-detail">
      <p className="compare-cov-summary-line">
        <strong>{r.coverage.pct}% modeled</strong> · {r.coverage.modeled}/{r.coverage.total} active effects modeled · {r.coverage.ignored.length} unmodeled
      </p>
      {r.coverage.ignored.length > 0 && (
        <div className="compare-cov-block">
          <h4>Unmodeled effects ({r.coverage.ignored.length})</h4>
          <ul className="sim-cov-list compare-cov-list">
            {r.coverage.ignored.map((name) => {
              const hit = r.coverage.entries.find((x) => !x.modeled && x.name === name);
              return (
                <li key={name}>
                  <strong>{name}</strong>
                  {hit?.slotLabel ? ` (${hit.slotLabel})` : ''}
                  {hit?.ignored ? ` — ${hit.ignored}` : ''}
                  {hit && hit.unmodeledParts && hit.unmodeledParts.length > 0 ? ` — ${hit.unmodeledParts.join('; ')}` : ''}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <div className="compare-cov-block">
        <h4>Effect entries &amp; rules ({r.coverage.entries.length})</h4>
        {r.coverage.entries.length === 0 ? (
          <p className="sim-panel-note">No active effects in this build plan.</p>
        ) : (
          <ul className="sim-cov-list compare-cov-list">
            {r.coverage.entries.map((x, xi) => {
              const clauseBits = x.clauses && x.clauses.length > 0
                ? x.clauses.reduce<Record<string, number>>((acc, c) => { acc[c.tier] = (acc[c.tier] ?? 0) + 1; return acc; }, {})
                : null;
              return (
                <li key={`${x.kind}-${x.name}-${xi}`} className={x.modeled ? 'is-modeled' : 'is-unmodeled'}>
                  <div className="compare-cov-entry-head">
                    <strong>{x.name}</strong>
                    <span className={`compare-cov-tier${x.modeled ? ' is-modeled' : ' is-unmodeled'}`}>{x.modeled ? 'modeled' : 'unmodeled'}</span>
                    {x.slotLabel && <span className="compare-cov-slot">{x.slotLabel}</span>}
                    {x.kind && <span className="compare-cov-kind">{x.kind}</span>}
                  </div>
                  {x.rules && x.rules.length > 0 && (
                    <div className="compare-cov-rules">Rules: {x.rules.join('; ')}</div>
                  )}
                  {x.ignored && <div className="compare-cov-ignored">Reason: {x.ignored}</div>}
                  {x.unmodeledParts && x.unmodeledParts.length > 0 && (
                    <div className="compare-cov-ignored">Unmodeled parts: {x.unmodeledParts.join('; ')}</div>
                  )}
                  {x.assumptionIds && x.assumptionIds.length > 0 && (
                    <div className="compare-cov-assumptions">Assumptions: {x.assumptionIds.join(', ')}</div>
                  )}
                  {clauseBits && (
                    <div className="compare-cov-clauses">
                      Clauses: {(['exact', 'approx', 'unmodeled'] as const).map((tier) => `${clauseBits[tier] ?? 0} ${tier}`).join(' · ')}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {r.assumptions.length > 0 && (
        <details className="sim-details compare-cov-assumptions compare-print-expand">
          <summary><Info size={12} aria-hidden="true" /> Assumptions &amp; notes ({r.assumptions.length}) <ChevronDown size={12} aria-hidden="true" /></summary>
          <ul>
            {r.assumptions.map((line, li) => <li key={li}>{line}</li>)}
          </ul>
        </details>
      )}
      {!r.coverage.entries.some((x) => !x.modeled) && r.coverage.ignored.length === 0 && (
        <p className="compare-muted-line"><AlertTriangle size={11} aria-hidden="true" /> All active effects are modeled; assumptions above still apply.</p>
      )}
    </div>
  );
}

export { coverageInfoFromSummary };

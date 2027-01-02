import { useMemo, useState } from 'react';
import {
  AlertTriangle, ChevronDown, Copy, FileText, FlaskConical, Info,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import type { AppData, Build, DataIndexes } from '../../../lib/types';
import {
  missingPlanItems,
  type CompareColumn,
} from '../../../lib/compareReport';
import type { CompareEntry } from '../../../lib/compare';
import {
  losingMetricsForIndex,
  type CompareScenarioOutcome,
} from '../../../lib/sim/compareEvaluate';
import { buildStaticAdvice, type AdviceItem } from '../../../lib/advisor';
import type { CompareBuildSignal } from '../../../lib/sim/compareScenarios';

/**
 * Per-build "Next upgrades" content (P0 missing plan items, losing focus metrics,
 * Optimize / Playbook / Edit links or Save a copy, plus top static Advisor items).
 */
export function NextUpgradesDetails({
  entry, entryIndex, signal, embedded, scenarioOutcomes, scenarioLabels, data, index, onSaveCopy, defaultOpen = false,
}: {
  entry: CompareEntry;
  entryIndex: number;
  signal: CompareBuildSignal | undefined;
  embedded: boolean;
  scenarioOutcomes: CompareScenarioOutcome[];
  scenarioLabels: Record<string, string>;
  scenarioPanelSources?: { pickKey: string; label: string }[];
  data: AppData;
  index: DataIndexes;
  onSaveCopy: (entry: CompareEntry) => void;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const isMine = entry.source === 'mine';
  const missing = signal?.missingPlanItems ?? missingPlanItems(entry.build as Build, index);
  const losing = useMemo(
    () => losingMetricsForIndex(scenarioOutcomes, scenarioLabels, entryIndex, 3),
    [scenarioOutcomes, scenarioLabels, entryIndex],
  );
  const advisorItems = useMemo<AdviceItem[]>(() => {
    if (!open || !isMine) return [];
    try {
      const ranked = buildStaticAdvice(entry.build, data, index)
        .slice()
        .sort((a, b) => a.tier - b.tier);
      return ranked.slice(0, 3);
    } catch {
      return [];
    }
  }, [open, isMine, entry.build, data, index]);

  const summaryHint = missing.length > 0
    ? `P0 missing: ${missing.slice(0, 2).join(', ')}${missing.length > 2 ? ` +${missing.length - 2}` : ''}`
    : losing.length > 0
      ? `Losing: ${losing[0].metricLabel} in ${losing[0].scenarioLabel}`
      : 'Plan complete';

  return (
    <details
      className="compare-next-build compare-print-expand"
      data-compare-entry-key={entry.key}
      open={open}
      onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}
    >
      <summary>
        <span className="compare-next-name">{entry.name}</span>
        <span className="compare-next-hint">{summaryHint}</span>
        <ChevronDown size={14} className="compare-next-chevron" aria-hidden="true" />
      </summary>
      <div className="compare-next-body">
        <div className="compare-next-block">
          <span className="compare-priority is-p0">P0</span>
          <div className="compare-next-block-body">
            <strong>Missing plan items</strong>
            {missing.length > 0
              ? <span>{missing.join(', ')}</span>
              : <span>Plan looks complete — nothing detected as missing.</span>}
          </div>
        </div>

        <div className="compare-next-block">
          <span className="compare-priority is-focus">Focus</span>
          <div className="compare-next-block-body">
            <strong>Lowest / losing focus metrics</strong>
            {losing.length > 0 ? (
              <ul className="compare-next-losing-list">
                {losing.map((m) => (
                  <li key={`${m.scenarioKey}-${m.metricKey}`}>
                    <span>{m.isWorst ? 'Lowest' : 'Losing'}: <strong>{m.metricLabel}</strong> in {m.scenarioLabel} — {m.valueText} vs best {m.bestText}{m.bestNames.length ? ` (${m.bestNames.join(', ')})` : ''}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <span>{scenarioOutcomes.length === 0
                ? 'No benchmark scenarios selected.'
                : 'Not losing any focus metric — or only one build is evaluated.'}</span>
            )}
          </div>
        </div>

        <div className="compare-next-links">
          {isMine && !embedded ? (
            <>
              <Link
                to={`/build/${entry.build.id}/numbers?tab=optimize`}
                state={{ preselectGearPolicy: 'upgrade', gearPolicy: 'upgrade', from: 'compare' }}
                className="btn btn-sm btn-gold"
              >
                <FlaskConical size={12} aria-hidden="true" /> Optimize · Upgrade existing
              </Link>
              <Link to={`/build/${entry.build.id}/playbook`} className="btn btn-sm">
                <FileText size={12} aria-hidden="true" /> Playbook
              </Link>
              <Link to={`/build/${entry.build.id}`} className="btn btn-sm">
                Edit
              </Link>
            </>
          ) : (
            <>
              <button type="button" className="btn btn-sm" onClick={() => onSaveCopy(entry)}>
                <Copy size={12} aria-hidden="true" /> Save a copy
              </button>
              <span className="compare-next-note">
                {embedded ? 'Link copy — save it to unlock Optimize, Playbook and Edit links.' : 'Shared build — save a copy to unlock Optimize, Playbook and Edit links.'}
              </span>
            </>
          )}
        </div>

        <div className="compare-next-block compare-next-advisor">
          <span className="compare-priority is-advisor">Advisor</span>
          <div className="compare-next-block-body">
            <strong>Top static Advisor items {isMine ? '' : '(saved builds only)'}</strong>
            {!isMine ? (
              <span>Save a copy to run Advisor checks on this build.</span>
            ) : !open ? (
              <span>Open this section to load top static Advisor items.</span>
            ) : advisorItems.length > 0 ? (
              <ul className="compare-advisor-list">
                {advisorItems.map((item) => (
                  <li key={item.id}>
                    <span className={`compare-priority is-p${item.tier}`}>P{item.tier}</span>
                    <span><strong>{item.title}</strong> — {item.reason}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <span>No static Advisor items flagged.</span>
            )}
          </div>
        </div>
      </div>
    </details>
  );
}

/** Convenience wrapper: an inline note for builds with missing plan items or no creatures. */
export function MissingPlanNote({ missing }: { missing: string[] }) {
  if (missing.length === 0) return null;
  return (
    <p className="compare-missing-plan-note">
      <AlertTriangle size={12} aria-hidden="true" /> Missing plan: {missing.join(', ')}
      <span className="compare-muted-inline"><Info size={11} aria-hidden="true" /> plan quality only — never scored</span>
    </p>
  );
}

export type { CompareColumn };

import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, ArrowRight, CheckCircle2, Info, XCircle,
} from 'lucide-react';
import type { AppData, Build, DataIndexes, IssueSeverity, ValidationIssue } from '../../lib/types';
import { issuePriority, summarizeIssues } from '../../lib/build';
import { EmptyState } from '../../components/ui';
import { InfoTip } from '../../components/InfoTip';
import { useCountRoll } from './motionPack';
import type { ActiveSlot } from './types';

type CheckFilter = 'all' | IssueSeverity;
type ScopeFilter = 'all' | 'this-slot' | 'team';

export interface IssueQuickAction {
  id: string;
  label: string;
  primary?: boolean;
}

function issueTag(issue: ValidationIssue): string {
  if (issue.scope === 'slot' && issue.slotIndex != null) return `Slot ${String(issue.slotIndex + 1).padStart(2, '0')}`;
  if (issue.scope === 'team') return 'Build & rules';
  return 'Build';
}

// ---------------------------------------------------------------------------
// Checks body (dense list + filters + quick fixes)
// ---------------------------------------------------------------------------

export interface ChecksBodyProps {
  build: Build;
  data: AppData;
  index: DataIndexes;
  activeSlot: ActiveSlot;
  issues: ValidationIssue[];
  /** Pre-change issue counts when the panel remounts after a picker apply. */
  motionFrom?: { error: number; warning: number; info: number } | null;
  onGoToIssue: (issue: ValidationIssue) => void;
  issueQuickActions?: (issue: ValidationIssue) => IssueQuickAction[];
  onIssueQuickAction?: (issue: ValidationIssue, actionId: string) => void;
  issueGoLabel?: (issue: ValidationIssue) => string;
}

export function ChecksBody({
  activeSlot, issues, motionFrom = null, onGoToIssue, issueQuickActions, onIssueQuickAction, issueGoLabel,
}: ChecksBodyProps) {
  const [filter, setFilter] = useState<CheckFilter>('all');
  const [scope, setScope] = useState<ScopeFilter>('all');
  const sum = useMemo(() => summarizeIssues(issues), [issues]);
  const errorRoll = useCountRoll(sum.error, { initialFrom: motionFrom?.error ?? null });
  const warningRoll = useCountRoll(sum.warning, { initialFrom: motionFrom?.warning ?? null });
  const infoRoll = useCountRoll(sum.info, { initialFrom: motionFrom?.info ?? null });
  const slotIndex = typeof activeSlot === 'number' ? activeSlot : null;

  const scopeCounts = useMemo(() => {
    let thisSlot = 0;
    let team = 0;
    for (const issue of issues) {
      if (issue.scope === 'slot') {
        if (slotIndex != null && issue.slotIndex === slotIndex) thisSlot += 1;
      } else {
        team += 1;
      }
    }
    return { all: issues.length, thisSlot, team };
  }, [issues, slotIndex]);

  const scopedIssues = useMemo(() => {
    if (scope === 'team') return issues.filter((i) => i.scope !== 'slot');
    if (scope === 'this-slot' && slotIndex != null) return issues.filter((i) => i.scope === 'slot' && i.slotIndex === slotIndex);
    return issues;
  }, [issues, scope, slotIndex]);
  const scopedSum = useMemo(() => summarizeIssues(scopedIssues), [scopedIssues]);
  const sorted = useMemo(
    () => [...scopedIssues].sort((a, b) => issuePriority(a.severity) - issuePriority(b.severity)),
    [scopedIssues],
  );
  const shown = filter === 'all' ? sorted : sorted.filter((issue) => issue.severity === filter);
  const groups: { severity: IssueSeverity; label: string; items: ValidationIssue[] }[] = (
    [
      { severity: 'error' as IssueSeverity, label: 'Errors' },
      { severity: 'warning' as IssueSeverity, label: 'Warnings' },
      { severity: 'info' as IssueSeverity, label: 'Info' },
    ]
  ).map((g) => ({ ...g, items: shown.filter((issue) => issue.severity === g.severity) }))
    .filter((g) => g.items.length > 0);

  useEffect(() => {
    if (slotIndex == null) setScope((prev) => (prev === 'this-slot' ? 'all' : prev));
  }, [slotIndex]);

  const resetCheckFilters = () => {
    setFilter('all');
    setScope('all');
  };

  return (
    <div className="wb-checks-card">
      <div className="wb-check-summary" aria-label="Issue counts">
        <div className={`wb-check-stat ${sum.error > 0 ? 'is-error' : 'is-zero'}`}>
          <XCircle size={14} aria-hidden="true" />
          <div><strong key={`error-${errorRoll.seq}`} className={errorRoll.roll ? 'is-roll' : undefined}>{sum.error}</strong><span>Errors</span></div>
        </div>
        <div className={`wb-check-stat ${sum.warning > 0 ? 'is-warn' : 'is-zero'}`}>
          <AlertTriangle size={14} aria-hidden="true" />
          <div><strong key={`warning-${warningRoll.seq}`} className={warningRoll.roll ? 'is-roll' : undefined}>{sum.warning}</strong><span>Warnings</span></div>
        </div>
        <div className={`wb-check-stat ${sum.info > 0 ? 'is-info' : 'is-zero'}`}>
          <Info size={14} aria-hidden="true" />
          <div><strong key={`info-${infoRoll.seq}`} className={infoRoll.roll ? 'is-roll' : undefined}>{sum.info}</strong><span>Info</span></div>
        </div>
      </div>

      <div className="dp-chip-row wb-check-filters" role="group" aria-label="Filter checks by scope">
        <button type="button" className={`chip dp-chip-sm${scope === 'all' ? ' is-active' : ''}`} aria-pressed={scope === 'all'} onClick={() => setScope('all')}>
          All <span className="chip-count">{scopeCounts.all}</span>
        </button>
        <button
          type="button"
          className={`chip dp-chip-sm${scope === 'this-slot' ? ' is-active' : ''}`}
          aria-pressed={scope === 'this-slot'}
          disabled={slotIndex == null}
          onClick={() => setScope('this-slot')}
        >
          This slot <span className="chip-count">{scopeCounts.thisSlot}</span>
        </button>
        <button type="button" className={`chip dp-chip-sm${scope === 'team' ? ' is-active' : ''}`} aria-pressed={scope === 'team'} onClick={() => setScope('team')}>
          Build <span className="chip-count">{scopeCounts.team}</span>
        </button>
      </div>

      <div className="dp-chip-row wb-check-filters" role="group" aria-label="Filter checks by severity">
        <button type="button" className={`chip dp-chip-sm${filter === 'all' ? ' is-active' : ''}`} aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
          All <span className="chip-count">{sorted.length}</span>
        </button>
        <button type="button" className={`chip dp-chip-sm wb-chip-error${filter === 'error' ? ' is-active' : ''}`} aria-pressed={filter === 'error'} onClick={() => setFilter('error')}>
          Errors <span className="chip-count">{scopedSum.error}</span>
        </button>
        <button type="button" className={`chip dp-chip-sm wb-chip-warn${filter === 'warning' ? ' is-active' : ''}`} aria-pressed={filter === 'warning'} onClick={() => setFilter('warning')}>
          Warnings <span className="chip-count">{scopedSum.warning}</span>
        </button>
        <button type="button" className={`chip dp-chip-sm wb-chip-info${filter === 'info' ? ' is-active' : ''}`} aria-pressed={filter === 'info'} onClick={() => setFilter('info')}>
          Info <span className="chip-count">{scopedSum.info}</span>
        </button>
      </div>

      {issues.length === 0 ? (
        <EmptyState icon={<CheckCircle2 size={18} />} title="No legality issues." />
      ) : shown.length === 0 ? (
        <div className="wb-checks-none">
          <p>No issues match this filter.</p>
          <button type="button" className="link-btn" onClick={resetCheckFilters}>Show all {issues.length} issues</button>
        </div>
      ) : (
        <div className="wb-issue-groups">
          {groups.map((group) => (
            <section key={group.severity} className={`wb-issue-group is-${group.severity}`} aria-label={`${group.label} (${group.items.length})`}>
              <div className="wb-issue-group-head">
                <span className="wb-issue-group-title">
                  {group.severity === 'error' ? <XCircle size={12} aria-hidden="true" /> : group.severity === 'warning' ? <AlertTriangle size={12} aria-hidden="true" /> : <Info size={12} aria-hidden="true" />}
                  {group.label}
                </span>
                <span className="wb-issue-group-count">{group.items.length}</span>
              </div>
              <ul className="wb-issue-list">
                {group.items.map((issue) => {
                  const si = issue.slotIndex;
                  const quick = issueQuickActions?.(issue) ?? [];
                  const goLabel = issueGoLabel
                    ? issueGoLabel(issue)
                    : issue.scope === 'slot' && si != null
                      ? `Go to Slot ${String(si + 1).padStart(2, '0')}`
                      : 'Go to build';
                  return (
                    <li key={issue.id} data-issue-id={issue.id} className={`wb-issuecard is-${issue.severity}`}>
                      <span className="wb-issuecard-icon" aria-hidden="true">
                        {issue.severity === 'error' ? <XCircle size={13} /> : issue.severity === 'warning' ? <AlertTriangle size={13} /> : <Info size={13} />}
                      </span>
                      <div className="wb-issuecard-body">
                        <div className="wb-issuecard-top">
                          <span className="wb-issuecard-tag">{issueTag(issue)}</span>
                          <span className="wb-issuecard-sev">{issue.severity}</span>
                        </div>
                        <button
                          type="button"
                          className="wb-issuecard-msg wb-issuecard-jump"
                          onClick={() => onGoToIssue(issue)}
                          aria-label={`Jump to this field: ${issue.message}`}
                        >
                          {issue.message}
                        </button>
                        <div className="wb-issuecard-actions">
                          <button type="button" className="btn btn-ghost btn-sm wb-issuecard-go" onClick={() => onGoToIssue(issue)}>
                            {goLabel} <ArrowRight size={12} aria-hidden="true" />
                          </button>
                          {quick.map((action) => (
                            <button
                              key={action.id}
                              type="button"
                              className={`btn btn-sm wb-quickfix${action.primary ? ' btn-secondary' : ' btn-ghost'}`}
                              onClick={() => onIssueQuickAction?.(issue, action.id)}
                            >
                              {action.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}

      <div className="wb-checks-note">
        <InfoTip label="Checks scope" content="Checks: build legality." />
      </div>
    </div>
  );
}

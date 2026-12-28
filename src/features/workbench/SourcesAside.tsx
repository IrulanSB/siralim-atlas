import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, ArrowRight, BookOpen, CheckCircle2, ChevronRight, Info, ShieldCheck, Sparkles, XCircle,
} from 'lucide-react';
import type { AppData, Build, DataIndexes, IssueSeverity, ValidationIssue } from '../../lib/types';
import { issuePriority, summarizeIssues } from '../../lib/build';
import { EmptyState } from '../../components/ui';
import { SourceCount, SourceList } from '../../components/SourceCard';
import { buildSlotSourceEntries } from './sources';
import type { ActiveSlot, AsideTab, SourceFocus } from './types';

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
  onGoToIssue: (issue: ValidationIssue) => void;
  issueQuickActions?: (issue: ValidationIssue) => IssueQuickAction[];
  onIssueQuickAction?: (issue: ValidationIssue, actionId: string) => void;
  issueGoLabel?: (issue: ValidationIssue) => string;
}

export function ChecksBody({
  activeSlot, issues, onGoToIssue, issueQuickActions, onIssueQuickAction, issueGoLabel,
}: ChecksBodyProps) {
  const [filter, setFilter] = useState<CheckFilter>('all');
  const [scope, setScope] = useState<ScopeFilter>('all');
  const sum = useMemo(() => summarizeIssues(issues), [issues]);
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
          <div><strong>{sum.error}</strong><span>Errors</span></div>
        </div>
        <div className={`wb-check-stat ${sum.warning > 0 ? 'is-warn' : 'is-zero'}`}>
          <AlertTriangle size={14} aria-hidden="true" />
          <div><strong>{sum.warning}</strong><span>Warnings</span></div>
        </div>
        <div className={`wb-check-stat ${sum.info > 0 ? 'is-info' : 'is-zero'}`}>
          <Info size={14} aria-hidden="true" />
          <div><strong>{sum.info}</strong><span>Info</span></div>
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
        <EmptyState icon={<CheckCircle2 size={18} />} title="No legality issues">
          Every chosen piece matches the documented 2.0 sheet rules. Combat numbers live on the Numbers tab.
        </EmptyState>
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
        <Info size={13} aria-hidden="true" />
        <p>
          Checks cover legality and sourcing only. Combat numbers live on the build&apos;s <strong>Numbers</strong> tab; rule footnotes live on the <Link to="/codex?tab=data">Data &amp; sources</Link> page.
        </p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sources body (focused source card or slot source groups)
// ---------------------------------------------------------------------------

export interface SourcesBodyProps {
  build: Build;
  data: AppData;
  index: DataIndexes;
  activeSlot: ActiveSlot;
  sourceFocus: SourceFocus | null;
  onClearFocus: () => void;
  onOpenTeam?: () => void;
}

export function SourcesBody({
  build, data, index, activeSlot, sourceFocus, onClearFocus,
}: SourcesBodyProps) {
  const [openMap, setOpenMap] = useState<Record<string, boolean>>({});
  const slotIndex = typeof activeSlot === 'number' ? activeSlot : null;
  const slot = slotIndex != null ? build.party[slotIndex] ?? null : null;
  const entries = useMemo(() => (slot ? buildSlotSourceEntries(slot, data, index) : []), [slot, data, index]);

  useEffect(() => { setOpenMap({}); }, [slotIndex]);

  const setGroupOpen = (key: string, open: boolean) => {
    setOpenMap((prev) => (prev[key] === open ? prev : { ...prev, [key]: open }));
  };
  const expandAll = () => setOpenMap(Object.fromEntries(entries.map((e) => [e.key, true])));
  const collapseAll = () => setOpenMap(Object.fromEntries(entries.map((e) => [e.key, false])));

  if (sourceFocus) {
    return (
      <div className="wb-focus">
        <button type="button" className="btn btn-ghost btn-sm wb-focus-back" onClick={onClearFocus}>
          <ArrowLeft size={13} aria-hidden="true" /> Back to slot sources
        </button>
        <div className="wb-focus-head">
          <div className="eyebrow">Focused source</div>
          <h3 className="wb-focus-title">{sourceFocus.title}</h3>
          {sourceFocus.subtitle ? <p className="wb-focus-sub">{sourceFocus.subtitle}</p> : null}
        </div>
        <SourceList claims={sourceFocus.claims} />
      </div>
    );
  }
  if (slotIndex == null) {
    return (
      <div className="wb-aside-hint">
        <span className="wb-aside-hint-icon" aria-hidden="true"><BookOpen size={18} /></span>
        <h3>Build sources live next to each choice</h3>
        <p>Specializations, perks, Anointments, Relics, cards and guild targets show source cards inside Build &amp; rules.</p>
      </div>
    );
  }
  if (entries.length === 0) {
    return (
      <EmptyState icon={<BookOpen size={18} />} title="Nothing to source yet">
        Pick a creature or item and its source cards will collect here.
      </EmptyState>
    );
  }
  return (
    <>
      <div className="wb-sources-top">
        <div className="eyebrow">Slot {String(slotIndex + 1).padStart(2, '0')} · collected sources</div>
        <p className="wb-sources-lede">
          {entries.length} selected item{entries.length === 1 ? '' : 's'} in this slot. Open a row for its full source card{entries.length === 1 ? '' : 's'}.
        </p>
      </div>
      <div className="wb-sources-tools">
        <span className="wb-sources-tools-label">{entries.length} groups</span>
        <button type="button" className="link-btn" onClick={expandAll}>Expand all</button>
        <button type="button" className="link-btn" onClick={collapseAll}>Collapse all</button>
      </div>
      <div className="wb-source-groups">
        {entries.map((entry, i) => {
          const open = openMap[entry.key] ?? (entries.length <= 3 ? true : i < 2);
          return (
            <details
              key={entry.key}
              className={`wb-source-group${open ? ' is-open' : ''}`}
              open={open}
            >
              <summary
                onClick={(ev) => {
                  ev.preventDefault();
                  setGroupOpen(entry.key, !open);
                }}
              >
                <span className="wb-source-summary-main">
                  <span className="wb-source-role">{entry.role}</span>
                  <span className="wb-source-title">{entry.title}</span>
                  {entry.subtitle ? <span className="wb-source-sub">{entry.subtitle}</span> : null}
                </span>
                <span className="wb-source-summary-side">
                  <SourceCount claims={entry.claims} />
                  <ChevronRight size={14} className="wb-source-chev" aria-hidden="true" />
                </span>
              </summary>
              {open ? (
                <div className="wb-source-body">
                  <SourceList claims={entry.claims} />
                </div>
              ) : null}
            </details>
          );
        })}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Legacy SourcesAside wrapper (tabs + checks + sources + advisor slot)
// ---------------------------------------------------------------------------

export interface SourcesAsideProps {
  asideRef: RefObject<HTMLElement | null>;
  build: Build;
  data: AppData;
  index: DataIndexes;
  activeSlot: ActiveSlot;
  tab: AsideTab;
  onTabChange: (tab: AsideTab) => void;
  sourceFocus: SourceFocus | null;
  onClearFocus: () => void;
  issues: ValidationIssue[];
  onGoToIssue: (issue: ValidationIssue) => void;
  issueQuickActions?: (issue: ValidationIssue) => IssueQuickAction[];
  onIssueQuickAction?: (issue: ValidationIssue, actionId: string) => void;
  issueGoLabel?: (issue: ValidationIssue) => string;
  advisorView?: ReactNode;
  advisorCount?: number;
}

/** Compact tabbed panel used by the inspector dock (inspector/advisor/checks/sources bodies are composed by the caller). */
export function SourcesAside({
  asideRef, build, data, index, activeSlot, tab, onTabChange, sourceFocus, onClearFocus, issues,
  onGoToIssue, issueQuickActions, onIssueQuickAction, issueGoLabel, advisorView, advisorCount = 0,
}: SourcesAsideProps) {
  const sum = useMemo(() => summarizeIssues(issues), [issues]);
  const bodyRef = useRef<HTMLDivElement>(null);
  const slotIndex = typeof activeSlot === 'number' ? activeSlot : null;
  const slot = slotIndex != null ? build.party[slotIndex] ?? null : null;
  const entries = useMemo(() => (slot ? buildSlotSourceEntries(slot, data, index) : []), [slot, data, index]);
  const sourcesAvailable = !!sourceFocus || entries.length > 0;
  const activeTab: AsideTab = tab === 'sources' ? 'sources' : tab === 'advisor' ? 'advisor' : tab === 'inspector' ? 'inspector' : 'checks';
  const countClass = sum.error > 0 ? ' is-error' : sum.warning > 0 ? ' is-warn' : ' is-ok';

  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [activeTab, sourceFocus, slotIndex]);

  return (
    <aside ref={asideRef} className="wb-aside wb-scroll-anchor" aria-label="Inspector, advisor, checks and sources">
      <div className={`wb-tabs${sourcesAvailable ? ' has-sources' : ''}`} role="tablist" aria-label="Inspector, advisor, checks and sources">
        <button
          type="button"
          role="tab"
          id="wb-tab-inspector"
          aria-selected={activeTab === 'inspector'}
          aria-controls="wb-tabpanel"
          className={`wb-tab${activeTab === 'inspector' ? ' is-active' : ''}`}
          onClick={() => onTabChange('inspector')}
        >
          <ShieldCheck size={14} aria-hidden="true" /> Inspector
        </button>
        <button
          type="button"
          role="tab"
          id="wb-tab-advisor"
          aria-selected={activeTab === 'advisor'}
          aria-controls="wb-tabpanel"
          className={`wb-tab${activeTab === 'advisor' ? ' is-active' : ''}`}
          onClick={() => onTabChange('advisor')}
        >
          <Sparkles size={14} aria-hidden="true" /> Advisor
          <span className={`wb-tab-count${advisorCount === 0 ? ' is-ok' : ''}`}>
            {advisorCount}
            <span className="sr-only"> advisor item{advisorCount === 1 ? '' : 's'}</span>
          </span>
        </button>
        <button
          type="button"
          role="tab"
          id="wb-tab-checks"
          aria-selected={activeTab === 'checks'}
          aria-controls="wb-tabpanel"
          className={`wb-tab${activeTab === 'checks' ? ' is-active' : ''}`}
          onClick={() => onTabChange('checks')}
        >
          <AlertTriangle size={14} aria-hidden="true" /> Checks
          <span className={`wb-tab-count${countClass}`}>
            {issues.length}
            <span className="sr-only"> — {sum.error} errors · {sum.warning} warnings · {sum.info} info</span>
          </span>
        </button>
        <button
          type="button"
          role="tab"
          id="wb-tab-sources"
          aria-selected={activeTab === 'sources'}
          aria-controls="wb-tabpanel"
          className={`wb-tab${activeTab === 'sources' ? ' is-active' : ''}`}
          onClick={() => onTabChange('sources')}
        >
          <BookOpen size={14} aria-hidden="true" /> Sources
          <span className="wb-tab-count">{entries.length}</span>
        </button>
      </div>
      <div
        ref={bodyRef}
        className="wb-aside-body"
        id="wb-tabpanel"
        role="tabpanel"
        aria-labelledby={activeTab === 'advisor' ? 'wb-tab-advisor' : activeTab === 'checks' ? 'wb-tab-checks' : activeTab === 'sources' ? 'wb-tab-sources' : 'wb-tab-inspector'}
      >
        {activeTab === 'sources' ? (
          <SourcesBody
            build={build}
            data={data}
            index={index}
            activeSlot={activeSlot}
            sourceFocus={sourceFocus}
            onClearFocus={onClearFocus}
          />
        ) : activeTab === 'advisor' ? (
          <div className="wb-advisor">
            {advisorView ?? (
              <EmptyState icon={<Sparkles size={18} />} title="No advisor items">
                Static plan review appears here while you edit.
              </EmptyState>
            )}
          </div>
        ) : activeTab === 'inspector' ? null : (
          <ChecksBody
            build={build}
            data={data}
            index={index}
            activeSlot={activeSlot}
            issues={issues}
            onGoToIssue={onGoToIssue}
            issueQuickActions={issueQuickActions}
            onIssueQuickAction={onIssueQuickAction}
            issueGoLabel={issueGoLabel}
          />
        )}
      </div>
    </aside>
  );
}

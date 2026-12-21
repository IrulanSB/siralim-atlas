import { useEffect, useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, ArrowRight, BookOpen, CheckCircle2, ChevronRight, Info, ShieldCheck, XCircle,
} from 'lucide-react';
import type { AppData, Build, DataIndexes, IssueSeverity, ValidationIssue } from '../../lib/types';
import { issuePriority, summarizeIssues } from '../../lib/build';
import { EmptyState } from '../../components/ui';
import { SourceCount, SourceList } from '../../components/SourceCard';
import { buildSlotSourceEntries } from './sources';
import type { ActiveSlot, AsideTab, SourceFocus } from './types';

type CheckFilter = 'all' | IssueSeverity;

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
  onGoToSlot: (slotIndex: number) => void;
  onGoToTeam: () => void;
}

/**
 * The right-hand reference panel: collected source cards for the active slot
 * (or a focused item), and the live legality check list.
 */
export function SourcesAside({
  asideRef, build, data, index, activeSlot, tab, onTabChange, sourceFocus, onClearFocus, issues, onGoToSlot, onGoToTeam,
}: SourcesAsideProps) {
  const [openMap, setOpenMap] = useState<Record<string, boolean>>({});
  const [filter, setFilter] = useState<CheckFilter>('all');
  const bodyRef = useRef<HTMLDivElement>(null);

  const sum = useMemo(() => summarizeIssues(issues), [issues]);
  const sorted = useMemo(() => [...issues].sort((a, b) => issuePriority(a.severity) - issuePriority(b.severity)), [issues]);
  const shown = filter === 'all' ? sorted : sorted.filter((issue) => issue.severity === filter);

  const slotIndex = typeof activeSlot === 'number' ? activeSlot : null;
  const slot = slotIndex != null ? build.party[slotIndex] ?? null : null;
  const entries = useMemo(() => (slot ? buildSlotSourceEntries(slot, data, index) : []), [slot, data, index]);
  // Hide the Sources tab entirely when there is nothing to source (empty slot / Team & rules).
  const sourcesAvailable = !!sourceFocus || entries.length > 0;
  const activeTab: AsideTab = tab === 'sources' && sourcesAvailable ? 'sources' : 'checks';

  // Each slot starts with the first groups open; open/closed overrides live in openMap.
  useEffect(() => { setOpenMap({}); }, [slotIndex]);

  // When the panel's content changes (tab, focused card, slot), show it from the top —
  // an inner scroll position from the previous view must not hide the new heading.
  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [tab, sourceFocus, slotIndex]);

  const setGroupOpen = (key: string, open: boolean) => {
    setOpenMap((prev) => (prev[key] === open ? prev : { ...prev, [key]: open }));
  };
  const expandAll = () => setOpenMap(Object.fromEntries(entries.map((e) => [e.key, true])));
  const collapseAll = () => setOpenMap(Object.fromEntries(entries.map((e) => [e.key, false])));

  const countClass = sum.error > 0 ? ' is-error' : sum.warning > 0 ? ' is-warn' : ' is-ok';

  // -------------------------------------------------------------------------
  // Sources tab
  // -------------------------------------------------------------------------
  let sourcesView;
  if (sourceFocus) {
    sourcesView = (
      <div className="wb-focus">
        <button type="button" className="btn btn-ghost btn-sm wb-focus-back" onClick={onClearFocus}>
          <ArrowLeft size={14} aria-hidden="true" /> Back to slot sources
        </button>
        <div className="wb-focus-head">
          <div className="eyebrow">Focused source</div>
          <h3 className="wb-focus-title">{sourceFocus.title}</h3>
          {sourceFocus.subtitle ? <p className="wb-focus-sub">{sourceFocus.subtitle}</p> : null}
        </div>
        <SourceList claims={sourceFocus.claims} />
      </div>
    );
  } else if (slotIndex == null) {
    sourcesView = (
      <div className="wb-aside-hint">
        <span className="wb-aside-hint-icon" aria-hidden="true"><BookOpen size={20} /></span>
        <h3>Team sources live next to each choice</h3>
        <p>
          Specializations, perks, Anointments, Relics, cards and guild targets show their own source cards inside
          Team &amp; rules. Switch to Checks to see whether the current setup is legal.
        </p>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => onTabChange('checks')}>
          <ShieldCheck size={14} aria-hidden="true" /> Open checks
        </button>
      </div>
    );
  } else if (entries.length === 0) {
    sourcesView = (
      <EmptyState icon={<BookOpen size={18} />} title="Nothing to source yet">
        Pick a creature or item and its source cards will collect here.
      </EmptyState>
    );
  } else {
    sourcesView = (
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
                    <ChevronRight size={15} className="wb-source-chev" aria-hidden="true" />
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

  // -------------------------------------------------------------------------
  // Checks tab
  // -------------------------------------------------------------------------
  const checksView = (
    <>
      <div className="wb-check-summary" aria-label="Issue counts">
        <div className={`wb-check-stat ${sum.error > 0 ? 'is-error' : 'is-zero'}`}>
          <XCircle size={16} aria-hidden="true" />
          <div><strong>{sum.error}</strong><span>Errors</span></div>
        </div>
        <div className={`wb-check-stat ${sum.warning > 0 ? 'is-warn' : 'is-zero'}`}>
          <AlertTriangle size={16} aria-hidden="true" />
          <div><strong>{sum.warning}</strong><span>Warnings</span></div>
        </div>
        <div className={`wb-check-stat ${sum.info > 0 ? 'is-info' : 'is-zero'}`}>
          <Info size={16} aria-hidden="true" />
          <div><strong>{sum.info}</strong><span>Info</span></div>
        </div>
      </div>

      <div className="chip-row wb-check-filters" role="group" aria-label="Filter checks by severity">
        <button type="button" className={`chip${filter === 'all' ? ' is-active' : ''}`} aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
          All <span className="chip-count">{issues.length}</span>
        </button>
        <button type="button" className={`chip wb-chip-error${filter === 'error' ? ' is-active' : ''}`} aria-pressed={filter === 'error'} onClick={() => setFilter('error')}>
          Errors <span className="chip-count">{sum.error}</span>
        </button>
        <button type="button" className={`chip wb-chip-warn${filter === 'warning' ? ' is-active' : ''}`} aria-pressed={filter === 'warning'} onClick={() => setFilter('warning')}>
          Warnings <span className="chip-count">{sum.warning}</span>
        </button>
        <button type="button" className={`chip wb-chip-info${filter === 'info' ? ' is-active' : ''}`} aria-pressed={filter === 'info'} onClick={() => setFilter('info')}>
          Info <span className="chip-count">{sum.info}</span>
        </button>
      </div>

      {issues.length === 0 ? (
        <EmptyState icon={<CheckCircle2 size={20} />} title="No legality issues">
          Every chosen piece matches the documented 2.0 sheet rules. Combat numbers are modeled separately on the Numbers tab — see the note below.
        </EmptyState>
      ) : shown.length === 0 ? (
        <div className="wb-checks-none">
          <p>No issues match this filter.</p>
          <button type="button" className="link-btn" onClick={() => setFilter('all')}>Show all {issues.length} issues</button>
        </div>
      ) : (
        <ul className="wb-issue-list">
          {shown.map((issue) => {
            const si = issue.slotIndex;
            return (
              <li key={issue.id} className={`wb-issuecard is-${issue.severity}`}>
                <span className="wb-issuecard-icon" aria-hidden="true">
                  {issue.severity === 'error' ? <XCircle size={15} /> : issue.severity === 'warning' ? <AlertTriangle size={15} /> : <Info size={15} />}
                </span>
                <div className="wb-issuecard-body">
                  <div className="wb-issuecard-top">
                    <span className="wb-issuecard-tag">
                      {issue.scope === 'slot' && si != null
                        ? `Slot ${String(si + 1).padStart(2, '0')}`
                        : issue.scope === 'team' ? 'Team & rules' : 'Build'}
                    </span>
                    <span className="wb-issuecard-sev">{issue.severity}</span>
                  </div>
                  <p className="wb-issuecard-msg">{issue.message}</p>
                  {issue.scope === 'slot' && si != null ? (
                    <button type="button" className="btn btn-ghost btn-sm wb-issuecard-go" onClick={() => onGoToSlot(si)}>
                      Go to slot <ArrowRight size={13} aria-hidden="true" />
                    </button>
                  ) : null}
                  {issue.scope === 'team' ? (
                    <button type="button" className="btn btn-ghost btn-sm wb-issuecard-go" onClick={onGoToTeam}>
                      Go to team <ArrowRight size={13} aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <div className="wb-checks-note">
        <Info size={14} aria-hidden="true" />
        <p>
          Checks cover legality and sourcing only. Combat numbers live on the build&apos;s <strong>Numbers</strong> tab; rule footnotes live on
          the <Link to="/data">Data &amp; sources</Link> page.
        </p>
      </div>
    </>
  );

  return (
    <aside ref={asideRef} className="wb-aside wb-scroll-anchor" aria-label="Sources and checks">
      <div className="wb-tabs" role="tablist" aria-label="Sources and checks">
        {sourcesAvailable && (
          <button
            type="button"
            role="tab"
            id="wb-tab-sources"
            aria-selected={activeTab === 'sources'}
            aria-controls="wb-tabpanel"
            className={`wb-tab${activeTab === 'sources' ? ' is-active' : ''}`}
            onClick={() => onTabChange('sources')}
          >
            <BookOpen size={15} aria-hidden="true" /> Sources
          </button>
        )}
        <button
          type="button"
          role="tab"
          id="wb-tab-checks"
          aria-selected={activeTab === 'checks'}
          aria-controls="wb-tabpanel"
          className={`wb-tab${activeTab === 'checks' ? ' is-active' : ''}`}
          onClick={() => onTabChange('checks')}
        >
          <ShieldCheck size={15} aria-hidden="true" /> Checks
          <span className={`wb-tab-count${countClass}`} title={`${sum.error} errors · ${sum.warning} warnings · ${sum.info} info`}>
            {issues.length}
          </span>
        </button>
      </div>
      <div
        ref={bodyRef}
        className="wb-aside-body"
        id="wb-tabpanel"
        role="tabpanel"
        aria-labelledby={activeTab === 'sources' ? 'wb-tab-sources' : 'wb-tab-checks'}
      >
        {activeTab === 'sources' ? sourcesView : checksView}
      </div>
    </aside>
  );
}

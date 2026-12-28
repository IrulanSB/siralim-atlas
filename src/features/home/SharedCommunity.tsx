import { ChevronLeft, ChevronRight, History } from 'lucide-react';
import type { SharedBuildEvidence, SharedBuildRecord } from '../../lib/types';
import { formatDate, formatNumber } from '../../lib/format';
import { EvidenceCharts } from './EvidenceCharts';
import { sharedPageNumbers } from './sharedLibrary';
import {
  hasRevisionInfo,
  nextSharedSort,
  sharedRevisionNumber,
  sharedSortState,
  voteBreakdown,
  type SharedSort,
  type SharedSortColumn,
  type SortDir,
  type VoteView,
} from './communityHelpers';

import './shared.css';

// ---------------------------------------------------------------------------
// Sortable column header (button toggles ascending ↔ descending with ↑/↓)
// ---------------------------------------------------------------------------

export interface SortThProps {
  label: string;
  className?: string;
  active?: boolean;
  dir?: SortDir | null;
  onSort?: () => void;
  /** Spoken column name when the visible label is abbreviated (e.g. "Stage · RD" → "realm depth"). */
  sortLabel?: string;
}

export function SortTh({ label, className = '', active = false, dir = null, onSort, sortLabel }: SortThProps) {
  const classes = `hl-th ${className}${active ? ' is-sorted' : ''}`.replace(/\s+/g, ' ').trim();
  if (!onSort) {
    return <span className={classes} role="columnheader">{label}</span>;
  }
  const next = dir === 'asc' ? 'descending' : dir === 'desc' ? 'ascending' : 'ascending or descending';
  return (
    <span
      className={classes}
      role="columnheader"
      aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}
    >
      <button
        type="button"
        className="hl-sort-btn"
        onClick={onSort}
        aria-label={`Sort by ${sortLabel ?? label}: ${next}`}
      >
        <span className="hl-sort-label">{label}</span>
        <span className={`hl-sort-arrow${active ? ' is-active' : ''}`} aria-hidden="true">
          {active ? (dir === 'asc' ? '↑' : '↓') : '↕'}
        </span>
      </button>
    </span>
  );
}

/** Build the SortTh props for one column from the active Shared sort state. */
export function sharedSortThProps(
  label: string,
  column: SharedSortColumn,
  sort: SharedSort | undefined,
  onSort: ((next: SharedSort) => void) | undefined,
  sortLabel?: string,
): SortThProps {
  const state = sort ? sharedSortState(sort) : null;
  const active = state?.column === column;
  return {
    label,
    active,
    dir: active ? state!.dir : null,
    onSort: sort && onSort ? () => onSort(nextSharedSort(column, sort)) : undefined,
    sortLabel,
  };
}

// ---------------------------------------------------------------------------
// Shared library pagination (bounded page size keeps large libraries fast)
// ---------------------------------------------------------------------------

export interface SharedPaginationProps {
  /** Current page (clamped to 1..pageCount). */
  page: number;
  pageCount: number;
  total: number;
  /** 1-based inclusive row range currently shown. */
  from: number;
  to: number;
  /** Noun phrase after the count, e.g. "shared builds". */
  noun: string;
  onPage: (page: number) => void;
  label?: string;
}

/** Dense pagination footer: "Showing a–b of N", Prev/Next and a compact page window. */
export function SharedPagination({ page, pageCount, total, from, to, noun, onPage, label }: SharedPaginationProps) {
  if (total <= 0) return null;
  const pages = Math.max(1, pageCount);
  const current = Math.min(Math.max(1, Math.floor(page) || 1), pages);
  const pageItems = sharedPageNumbers(current, pages);
  const rangeLabel = from === to ? formatNumber(from) : `${formatNumber(from)}–${formatNumber(to)}`;
  return (
    <nav className="lib-more lib-pagination" aria-label={label ?? 'Shared builds pagination'}>
      <span className="lib-pagination-count">
        Showing <strong>{rangeLabel}</strong> of <strong>{formatNumber(total)}</strong> {noun}
      </span>
      {pages > 1 ? (
        <span className="lib-pagination-controls">
          <button
            type="button"
            className="btn btn-sm lib-page-nav"
            onClick={() => onPage(current - 1)}
            disabled={current <= 1}
            aria-label="Previous page"
          >
            <ChevronLeft size={12} aria-hidden="true" /> Prev
          </button>
          {pageItems.map((item, index) => (
            item === 'ellipsis' ? (
              <span className="lib-page-ellipsis" key={`ellipsis-${index}`} aria-hidden="true">…</span>
            ) : (
              <button
                type="button"
                key={item}
                className={`btn btn-sm lib-page-btn${item === current ? ' is-current' : ''}`}
                aria-current={item === current ? 'page' : undefined}
                aria-label={`Page ${item}${item === current ? ' (current)' : ''}`}
                onClick={() => onPage(item)}
              >
                {item}
              </button>
            )
          ))}
          <button
            type="button"
            className="btn btn-sm lib-page-nav"
            onClick={() => onPage(current + 1)}
            disabled={current >= pages}
            aria-label="Next page"
          >
            Next <ChevronRight size={12} aria-hidden="true" />
          </button>
        </span>
      ) : null}
    </nav>
  );
}

// ---------------------------------------------------------------------------
// Vote badge + breakdown
// ---------------------------------------------------------------------------

export function VoteBadge({
  vote,
  onClick,
  className = '',
}: {
  vote: VoteView | null | undefined;
  onClick?: () => void;
  className?: string;
}) {
  if (!vote) {
    return (
      <span className={`vote-badge is-empty${className ? ` ${className}` : ''}`} aria-label="No votes yet">
        —
      </span>
    );
  }
  const net = vote.up - vote.down;
  const tone = net > 0 ? 'is-up' : net < 0 ? 'is-down' : 'is-zero';
  const label = net > 0
    ? `▲ ${formatNumber(net)}`
    : net < 0
      ? `▼ ${formatNumber(Math.abs(net))}`
      : '0';
  const classes = `vote-badge ${tone}${vote.stale ? ' is-stale' : ''}${onClick ? ' is-clickable' : ''}${className ? ` ${className}` : ''}`;
  const inner = (
    <>
      <span className="vote-badge-value">{label}</span>
      {vote.stale ? <span className="vote-stale-dot" aria-hidden="true" /> : null}
    </>
  );
  const signedNet = net > 0 ? `+${net}` : String(net);
  const sourceLabel = vote.source === 'snapshot' ? 'snapshot counts' : 'live votes';
  const accessibleLabel = `Votes: Net ${signedNet} · Up ${vote.up} · Down ${vote.down} · Total ${vote.total} · ${sourceLabel}${vote.stale ? ' · stale cached counts' : ''}${onClick ? '. Open details.' : ''}`;
  if (onClick) {
    return (
      <button
        type="button"
        className={classes}
        onClick={onClick}
        aria-label={accessibleLabel}
      >
        {inner}
      </button>
    );
  }
  return (
    <span className={classes} aria-label={accessibleLabel}>
      {inner}
    </span>
  );
}

/** Compact 4-column reaction breakdown with emoji + label + count. */
export function ReactionBreakdown({ vote, className = '' }: { vote: VoteView | null | undefined; className?: string }) {
  const entries = voteBreakdown(vote);
  return (
    <div className={`vote-breakdown${className ? ` ${className}` : ''}`} role="list" aria-label="Reaction breakdown">
      {entries.map((entry) => (
        <span
          className={`vote-react${entry.count > 0 ? ' has-count' : ' is-zero'}`}
          role="listitem"
          key={entry.field}
        >
          <span className="vote-react-emoji" aria-hidden="true">{entry.emoji}</span>
          <span className="vote-react-label">{entry.label}</span>
          <span className="vote-react-count">{formatNumber(entry.count)}</span>
        </span>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Simulated evidence (charts/tiles; backward-compatible wrapper)
// ---------------------------------------------------------------------------

export function EvidenceBlock({ evidence, compact = false }: { evidence?: SharedBuildEvidence | null; compact?: boolean }) {
  if (!evidence) return null;
  return <EvidenceCharts evidence={evidence} compact={compact} />;
}

export { EvidenceCharts } from './EvidenceCharts';

// ---------------------------------------------------------------------------
// Revision badge + compact timeline
// ---------------------------------------------------------------------------

export function RevisionBadge({ rec }: { rec: SharedBuildRecord }) {
  if (!hasRevisionInfo(rec)) return null;
  const revision = sharedRevisionNumber(rec);
  const supersedes = typeof rec.supersedes === 'string' && rec.supersedes.trim() ? rec.supersedes.trim() : '';
  return (
    <span className="shared-rev-tag">
      <History size={10} aria-hidden="true" /> Revision {revision}
      {supersedes ? <span className="sr-only"> · supersedes {supersedes}</span> : null}
    </span>
  );
}

export interface RevisionTimelineEntry {
  revision: number;
  title?: string;
  date?: string;
  submissionId?: string;
  supersedes?: string;
  current?: boolean;
}

/** Builds a compact newest-last revision timeline from a shared record. */
export function revisionTimelineFor(rec: SharedBuildRecord): RevisionTimelineEntry[] {
  if (!hasRevisionInfo(rec)) return [];
  const current = sharedRevisionNumber(rec);
  const history = Array.isArray(rec.revisionHistory) ? rec.revisionHistory : [];
  const byRevision = new Map<number, RevisionTimelineEntry>();
  for (const entry of history) {
    const rev = typeof entry?.revision === 'number' && Number.isFinite(entry.revision) ? Math.floor(entry.revision) : 0;
    if (rev <= 0) continue;
    byRevision.set(rev, {
      revision: rev,
      title: entry.title,
      date: entry.approvedAt,
      submissionId: entry.submissionId,
      supersedes: entry.supersedes,
    });
  }
  if (!byRevision.has(current)) {
    byRevision.set(current, {
      revision: current,
      title: rec.name,
      date: rec.approvedAt || rec.reviewedAt,
      submissionId: rec.submissionId ?? undefined,
      supersedes: rec.supersedes,
      current: true,
    });
  }
  return [...byRevision.values()]
    .sort((a, b) => a.revision - b.revision)
    .map((entry) => ({ ...entry, current: entry.revision === current }));
}

/** Compact horizontal revision timeline (v1 → v2 → current). */
export function RevisionTimeline({ rec }: { rec: SharedBuildRecord }) {
  const entries = revisionTimelineFor(rec);
  if (entries.length === 0) return null;
  return (
    <section className="shared-section rev-timeline" aria-label="Revision timeline">
      <div className="rev-timeline-head">
        <h3>Revision timeline</h3>
      </div>
      <ol className="rev-timeline-list">
        {entries.map((entry) => (
          <li key={entry.revision} className={`rev-timeline-item${entry.current ? ' is-current' : ''}`}>
            <span className="rev-timeline-dot" aria-hidden="true" />
            <span className="rev-timeline-card">
              <strong>v{entry.revision}</strong>
              {entry.current && <span className="rev-timeline-current">current</span>}
              {entry.title && <span className="rev-timeline-title">{entry.title}</span>}
              <span className="rev-timeline-date">{entry.date ? formatDate(entry.date) : '—'}</span>
              {entry.supersedes && <span className="rev-timeline-super">supersedes {entry.supersedes}</span>}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function RevisionDetails({ rec }: { rec: SharedBuildRecord }) {
  if (!hasRevisionInfo(rec)) return null;
  return <RevisionTimeline rec={rec} />;
}

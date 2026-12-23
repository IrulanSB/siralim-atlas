import type { CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, History, ShieldCheck } from 'lucide-react';
import type { Creature, DataIndexes, SharedBuildEvidence, SharedBuildRecord } from '../../lib/types';
import type { PendingSubmission } from '../../lib/iruApi';
import { formatDate, formatNumber } from '../../lib/format';
import { CreatureSprite } from '../../components/ui';
import { GameIcon } from '../../components/GameIcon';
import { MiniParty, pendingPartyTiles } from './PartyStrip';
import { EvidenceCharts } from './EvidenceCharts';
import {
  hasRevisionInfo,
  pendingCommentaryNotes,
  pendingCommentarySubtitle,
  pendingCredit,
  pendingDisplayId,
  pendingDisplayTitle,
  pendingKey,
  pendingRd,
  pendingSpecDisplay,
  pendingStage,
  pendingStatus,
  pendingSummaryText,
  pendingTags,
  pendingVoteView,
  sharedRevisionNumber,
  tagLabel,
  voteBreakdown,
  voteTooltip,
  type VoteView,
} from './communityHelpers';

import './shared.css';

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
      <span className={`vote-badge is-empty${className ? ` ${className}` : ''}`} title="No votes yet" aria-label="No votes yet">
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
  const tooltip = voteTooltip(vote);
  const classes = `vote-badge ${tone}${vote.stale ? ' is-stale' : ''}${onClick ? ' is-clickable' : ''}${className ? ` ${className}` : ''}`;
  const inner = (
    <>
      <span className="vote-badge-value">{label}</span>
      {vote.stale ? <span className="vote-stale-dot" aria-hidden="true" /> : null}
    </>
  );
  if (onClick) {
    return (
      <button
        type="button"
        className={classes}
        onClick={onClick}
        title={tooltip}
        aria-label={`Votes: net ${net}, up ${vote.up}, down ${vote.down}. Open details.`}
      >
        {inner}
      </button>
    );
  }
  return (
    <span className={classes} title={tooltip} aria-label={`Votes: net ${net}, up ${vote.up}, down ${vote.down}`}>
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
          title={`${entry.label}: ${formatNumber(entry.count)}`}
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
    <span
      className="shared-rev-tag"
      title={`Published revision ${revision}${supersedes ? ` · supersedes ${supersedes}` : ''}`}
    >
      <History size={10} aria-hidden="true" /> Revision {revision}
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
  const supersedes = typeof rec.supersedes === 'string' && rec.supersedes.trim() ? rec.supersedes.trim() : '';
  return (
    <section className="shared-section rev-timeline" aria-label="Revision timeline">
      <div className="rev-timeline-head">
        <h3>Revision timeline</h3>
        <span className="rev-timeline-meta">
          Current v{sharedRevisionNumber(rec)}{supersedes ? ` · supersedes ${supersedes}` : ''}
        </span>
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

// ---------------------------------------------------------------------------
// In-review pending rows + detail body (backend-native ids, no GitHub actions)
// ---------------------------------------------------------------------------

export function PendingTableHead() {
  return (
    <div className="hl-thead" role="rowgroup">
      <div className="hl-tr" role="row">
        <span className="hl-th hl-col-name" role="columnheader">Name</span>
        <span className="hl-th hl-col-byline" role="columnheader">Spec · Submitter</span>
        <span className="hl-th hl-col-party" role="columnheader">Party</span>
        <span className="hl-th hl-col-votes" role="columnheader">Votes</span>
        <span className="hl-th hl-col-stage" role="columnheader">Stage · Tags</span>
        <span className="hl-th hl-col-actions" role="columnheader">Actions</span>
      </div>
    </div>
  );
}

export interface PendingRowProps {
  item: PendingSubmission;
  index: DataIndexes;
  position: number;
  onDetails?: (item: PendingSubmission) => void;
}

/** Dense table row for an in-review submission. */
export function PendingRow({ item, index, position, onDetails }: PendingRowProps) {
  const preview = item.preview;
  const title = pendingDisplayTitle(item);
  const spec = pendingSpecDisplay(item, index);
  const tiles = pendingPartyTiles(preview, index);
  const credit = pendingCredit(item);
  const stage = pendingStage(item);
  const rd = pendingRd(item);
  const tags = pendingTags(item).map(tagLabel);
  const vote = pendingVoteView(item);
  const createdLabel = item.createdAt ? formatDate(item.createdAt) : '—';
  const status = pendingStatus(item);
  const key = pendingKey(item);
  const idLabel = pendingDisplayId(item);
  const partyCount = tiles
    ? tiles.filter((tile) => tile.name).length
    : (typeof preview?.partyCount === 'number' && Number.isFinite(preview.partyCount) ? preview.partyCount : 0);
  const bylineTooltip = `Submitted by ${credit} · ${createdLabel} · ${idLabel}`;
  return (
    <article
      className="hl-row hl-tr hl-shared-row hl-pending-row"
      role="row"
      data-pending-id={key}
      style={{ '--i': position } as CSSProperties}
    >
      <div className="hl-cell hl-col-name" role="cell">
        {onDetails ? (
          <button
            type="button"
            className="lib-row-name hl-name-link"
            onClick={() => onDetails(item)}
            title="Open submission details"
          >
            {title}
          </button>
        ) : (
          <Link to={`/shared/${encodeURIComponent(key)}`} className="lib-row-name hl-name-link" title="Open submission details">
            {title}
          </Link>
        )}
        <span className={`review-badge is-${status.id}`} title={`Submission ${idLabel} · ${status.label}`}>
          <ShieldCheck size={10} aria-hidden="true" /> {status.label}
        </span>
        {preview?.experimental && <span className="shared-exp-tag" title="Experimental submission">Experimental</span>}
      </div>

      <div className="hl-cell hl-col-byline" role="cell">
        <span className="lib-byline hl-byline-inner pending-byline" title={bylineTooltip}>
          {spec.iconId ? (
            <GameIcon kind="spec" id={spec.iconId} size={14} label={spec.name} />
          ) : null}
          <strong className="pending-spec-name">{spec.name}</strong>
          {stage ? <span className="hl-byline-stage"> · {stage.label}</span> : null}
          <span className="hl-byline-sep"> · </span>
          <span className="pending-byline-author">{credit}</span>
          <span className="hl-byline-sep"> · </span>
          <span>{createdLabel}</span>
        </span>
      </div>

      <div className="hl-cell hl-col-party" role="cell">
        {tiles ? (
          <>
            <MiniParty tiles={tiles} label={`In-review party: ${tiles.filter((t) => t.name).map((t) => t.name).join(', ')}`} />
            <span
              className={`shared-party-badge hl-party-count${partyCount < 6 ? ' is-partial' : ' is-full'}`}
              title={partyCount < 6 ? `Partial party · ${partyCount}/6 creatures` : `${partyCount}/6 creatures`}
            >
              {partyCount}/6
            </span>
          </>
        ) : (
          <span className="pending-party-empty" title="No readable party preview">—</span>
        )}
      </div>

      <div className="hl-cell hl-col-votes" role="cell">
        <VoteBadge vote={vote} />
      </div>

      <div className="hl-cell hl-col-stage" role="cell">
        {stage && <span className={`stage-tag stage-${stage.className}`}>{stage.label}</span>}
        {rd != null && (
          <span className="depth-tag" title="Reported Realm Depth">RD {rd}</span>
        )}
        {tags.length > 0 && (
          <span className="shared-tags-inline">
            {tags.slice(0, 2).map((label) => <span className="shared-tag" key={label}>{label}</span>)}
            {tags.length > 2 && (
              <span className="shared-tag shared-tag-more" title={tags.slice(2).join(', ')}>
                +{tags.length - 2}
              </span>
            )}
          </span>
        )}
        {!preview && item.parseError && (
          <span className="shared-tag pending-parse-tag" title={item.parseError}>Unreadable packet</span>
        )}
      </div>

      <div className="hl-cell hl-col-actions" role="cell">
        <div className="hl-actions lib-row-actions">
          <Link
            to={`/shared/${encodeURIComponent(key)}`}
            className="btn btn-sm btn-gold shared-open-link"
            title={`Open ${title}`}
          >
            Open <ArrowRight size={12} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </article>
  );
}

export interface PendingDetailProps {
  item: PendingSubmission;
  index: DataIndexes;
}

/** Detail body for an in-review submission preview (no build editing, no GitHub links). */
export function PendingDetail({ item, index }: PendingDetailProps) {
  const preview = item.preview;
  const spec = pendingSpecDisplay(item, index);
  const credit = pendingCredit(item);
  const stage = pendingStage(item);
  const rd = pendingRd(item);
  const tags = pendingTags(item);
  const status = pendingStatus(item);
  const summary = pendingSummaryText(item);
  const strategy = (preview?.strategy ?? '').trim();
  const commentary = pendingCommentaryNotes(item);
  const partySlots: { slot: number; creature: Creature; fusion: Creature | null }[] = [];
  (preview?.party ?? []).forEach((slot, i) => {
    const creature = slot?.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
    if (!creature) return;
    const fusion = slot?.fusionId ? index.creatureById.get(slot.fusionId) ?? null : null;
    partySlots.push({ slot: i + 1, creature, fusion });
  });
  const hasPreview = !!preview && (summary.length > 0 || strategy.length > 0 || commentary.length > 0 || partySlots.length > 0 || tags.length > 0);

  return (
    <div className="preset-detail pending-detail">
      <div className="lib-detail-badges">
        <span className={`review-badge is-${status.id}`}>
          <ShieldCheck size={11} aria-hidden="true" /> {status.label}
        </span>
        {preview?.experimental && <span className="shared-exp-tag">Experimental</span>}
        {stage && <span className={`stage-tag stage-${stage.className}`}>{stage.label}</span>}
        {rd != null && (
          <span className="depth-tag" title="Reported Realm Depth">Tested RD {rd}</span>
        )}
      </div>

      <div className="shared-approval">
        <span>
          Spec <strong>{spec.name}</strong>
        </span>
        <span>
          Submitted by <strong>{credit}</strong>
        </span>
        <span>
          ID <strong className="mono">{pendingDisplayId(item)}</strong>
          {item.createdAt ? ` · ${formatDate(item.createdAt)}` : ''}
        </span>
      </div>

      {tags.length > 0 && (
        <div className="shared-tags">
          {tags.map((tag) => <span className="shared-tag" key={tag}>{tagLabel(tag)}</span>)}
        </div>
      )}

      {item.parseError && (
        <div className="pending-parse-warning" role="status">
          <AlertTriangle size={12} aria-hidden="true" />
          <span>Preview unavailable: {item.parseError}</span>
        </div>
      )}

      {hasPreview && (
        <>
          {(summary || strategy) && (
            <section className="shared-section">
              <h3>Summary</h3>
              <div className="shared-notes">
                {summary && (
                  <div className="lib-detail-block shared-note shared-note-wide">
                    <span className="preset-origin-label">Summary</span>
                    <p>{summary}</p>
                  </div>
                )}
                {strategy && (
                  <div className="lib-detail-block shared-note shared-note-wide">
                    <span className="preset-origin-label">Strategy &amp; game plan</span>
                    <p>{strategy}</p>
                  </div>
                )}
              </div>
            </section>
          )}

          {commentary.length > 0 && (
            <section className="shared-section">
              <h3>More detail</h3>
              <div className="shared-notes">
                {commentary.map((note) => (
                  <div
                    className={`lib-detail-block shared-note${note.warn ? ' shared-note-warning' : ''}`}
                    key={note.key}
                  >
                    <span className="preset-origin-label">
                      {note.warn && <AlertTriangle size={10} aria-hidden="true" />} {note.label}
                    </span>
                    <p>{note.text}</p>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="shared-section">
            <h3>Party preview</h3>
            {partySlots.length > 0 ? (
              <ul className="lib-party-list">
                {partySlots.map((slot) => (
                  <li key={slot.slot}>
                    <span className="lib-party-slot">Slot {slot.slot}</span>
                    <CreatureSprite
                      name={slot.creature.name}
                      sprite={slot.creature.sprite}
                      klass={slot.creature.klass}
                      size="xs"
                    />
                    <span className="lib-party-main">
                      <span>
                        <strong>{slot.creature.name}</strong>
                        {slot.fusion ? <> fused with <strong>{slot.fusion.name}</strong></> : null}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted small">No readable party preview yet.</p>
            )}
          </section>
        </>
      )}
    </div>
  );
}

/** Small helper retained for callers that summarize a pending preview. */
export function PendingVoteSummary({ item }: { item: PendingSubmission }) {
  const vote = pendingVoteView(item);
  return (
    <span className="pending-vote-summary">
      <VoteBadge vote={vote} />
      <span className="pending-vote-meta">
        {vote ? `${formatNumber(vote.up)} up · ${formatNumber(vote.down)} down` : 'No votes yet'}
        {vote?.capturedAt ? ` · captured ${formatDate(vote.capturedAt)}` : ''}
      </span>
    </span>
  );
}

export { pendingCommentarySubtitle };

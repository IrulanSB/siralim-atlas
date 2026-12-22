import type { CSSProperties, ReactNode } from 'react';
import { AlertTriangle, ExternalLink, History, RefreshCw, ShieldCheck } from 'lucide-react';
import type { Creature, DataIndexes, SharedBuildEvidence, SharedBuildRecord } from '../../lib/types';
import type { PendingSubmission } from '../../lib/iruApi';
import { formatDate, formatNumber } from '../../lib/format';
import { CreatureSprite } from '../../components/ui';
import { GameIcon } from '../../components/GameIcon';
import { MiniParty, pendingPartyTiles } from './PartyStrip';
import {
  clampPct,
  evidenceGeneratedLabel,
  formatEvidenceNumber,
  formatEvidencePct,
  formatEvidenceScore,
  formatEvidenceTurns,
  hasRevisionInfo,
  humanizeVoteError,
  issueUrlForPending,
  pendingCommentaryNotes,
  pendingCredit,
  pendingDisplayTitle,
  pendingGithubLogin,
  pendingRd,
  pendingSpecDisplay,
  pendingStage,
  pendingSummaryText,
  pendingTags,
  pendingVoteView,
  sharedRevisionNumber,
  tagLabel,
  voteBreakdown,
  voteCapturedLabel,
  voteTooltip,
  type VoteView,
} from './communityHelpers';

// ---------------------------------------------------------------------------
// Vote badge + breakdown + section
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
      <span className={`vote-badge is-empty${className ? ` ${className}` : ''}`} title="No vote data yet" aria-label="No vote data yet">
        —
      </span>
    );
  }
  const tone = vote.net > 0 ? 'is-up' : vote.net < 0 ? 'is-down' : 'is-zero';
  const label = vote.net > 0
    ? `▲ ${formatNumber(vote.net)}`
    : vote.net < 0
      ? `▼ ${formatNumber(Math.abs(vote.net))}`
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
        aria-label={`Votes: net ${vote.net}, up ${vote.up}, down ${vote.down}. Open details.`}
      >
        {inner}
      </button>
    );
  }
  return (
    <span className={classes} title={tooltip} aria-label={`Votes: net ${vote.net}, up ${vote.up}, down ${vote.down}`}>
      {inner}
    </span>
  );
}

/** Compact 4-column (2-row on desktop) reaction breakdown with emoji + label + count. */
export function ReactionBreakdown({ vote, className = '' }: { vote: VoteView | null | undefined; className?: string }) {
  const entries = voteBreakdown(vote);
  return (
    <div className={`vote-breakdown${className ? ` ${className}` : ''}`} role="list" aria-label="Reaction breakdown">
      {entries.map((entry) => (
        <span
          className={`vote-react${entry.count > 0 ? ' has-count' : ' is-zero'}`}
          role="listitem"
          key={entry.field}
          title={`${entry.emoji} ${entry.label}: ${formatNumber(entry.count)}`}
        >
          <span className="vote-react-emoji" aria-hidden="true">{entry.emoji}</span>
          <span className="vote-react-label">{entry.label}</span>
          <span className="vote-react-count">{formatNumber(entry.count)}</span>
        </span>
      ))}
    </div>
  );
}

export interface VoteSectionProps {
  vote: VoteView | null | undefined;
  issueUrl: string | null;
  apiEnabled?: boolean;
  canRefresh?: boolean;
  refreshing?: boolean;
  refreshError?: string | null;
  onRefresh?: () => void;
  title?: string;
  note?: ReactNode;
  extraActions?: ReactNode;
}

/** Dense community-votes block shared by the approved-build and in-review modals. */
export function VoteSection({
  vote,
  issueUrl,
  apiEnabled = false,
  canRefresh = true,
  refreshing = false,
  refreshError = null,
  onRefresh,
  title = 'Community votes',
  note,
  extraActions,
}: VoteSectionProps) {
  const showRefresh = apiEnabled && canRefresh && !!onRefresh;
  const showActions = !!issueUrl || showRefresh || !!extraActions;
  return (
    <section className="shared-section vote-section" aria-label={title}>
      <h3>{title}</h3>
      {vote ? (
        <>
          <div className="vote-summary">
            <VoteBadge vote={vote} />
            <span className="vote-net-text">
              Net <strong>{vote.net > 0 ? `+${formatNumber(vote.net)}` : formatNumber(vote.net)}</strong>
            </span>
            {vote.source === 'snapshot' ? (
              <span className="vote-source" title="Bundled shard snapshot — live vote backend disabled or unreachable">snapshot</span>
            ) : vote.error ? null : (
              <span className="vote-source" title="Live counts from GitHub issue reactions via the community API">live · GitHub reactions</span>
            )}
            {vote.error && (
              <span className="vote-error-inline">Votes unavailable ({humanizeVoteError(vote.error)})</span>
            )}
          </div>
          <ReactionBreakdown vote={vote} />
          <div className="vote-meta">
            <span>{voteCapturedLabel(vote)}</span>
            {vote.stale && (
              <span className="vote-stale-note">
                Stale cache — GitHub request failed; showing the last cached counts.
              </span>
            )}
            {vote.warning && !vote.stale && <span className="vote-warn-note">{vote.warning}</span>}
          </div>
        </>
      ) : (
        <p className="vote-empty-note">
          No vote counts captured yet.{issueUrl ? ' Open the issue on GitHub and react to vote.' : ''}
        </p>
      )}
      {showActions && (
        <div className="vote-actions">
          {issueUrl && (
            <a
              className="btn btn-sm btn-gold vote-github-link"
              href={issueUrl}
              target="_blank"
              rel="noreferrer noopener"
              title="Open the issue on GitHub and add a reaction to vote (👍 up, 👎 down; comments do not count)"
            >
              <ExternalLink size={12} aria-hidden="true" /> Vote on GitHub
            </a>
          )}
          {showRefresh && (
            <button
              type="button"
              className="btn btn-sm vote-refresh-btn"
              onClick={onRefresh}
              disabled={refreshing}
              title="Fetch the latest reactions from GitHub (bypasses the 1-hour cache)"
            >
              <RefreshCw size={12} aria-hidden="true" /> {refreshing ? 'Refreshing…' : 'Refresh votes'}
            </button>
          )}
          {extraActions}
        </div>
      )}
      {refreshError && <p className="vote-error-inline vote-refresh-error" role="status">{refreshError}</p>}
      {note && <div className="vote-carry-note">{note}</div>}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Simulated evidence summary
// ---------------------------------------------------------------------------

export function EvidenceBlock({ evidence }: { evidence?: SharedBuildEvidence | null }) {
  if (!evidence) return null;
  const cov = evidence.coverage;
  const dummy = evidence.dummy;
  const enemy = evidence.enemy;
  const exact = typeof cov?.exact === 'number' ? cov.exact : 0;
  const approx = typeof cov?.approx === 'number' ? cov.approx : 0;
  const unmodeled = typeof cov?.unmodeled === 'number' ? cov.unmodeled : 0;
  const exactPct = clampPct(cov?.exactPct);
  const approxPct = clampPct(cov?.approxPct);
  const unmodeledPct = clampPct(cov?.unmodeledPct);
  const hasFoot = evidence.score != null || evidence.assumptionsCount != null;
  return (
    <section className="shared-section evidence-section" aria-label="Simulated summary">
      <h3>Simulated summary</h3>
      <div className="evidence-head">
        <span className="evidence-kind-tag">Simulated · deterministic engine</span>
        <span className="evidence-meta">{evidenceGeneratedLabel(evidence)}</span>
      </div>
      <p className="evidence-disclaimer">
        Model estimate from the deterministic Atlas engine — not an official or verified in-game measurement.
        Actual game results can differ.
      </p>
      <div className="evidence-tiers" role="group" aria-label="Model coverage">
        <div className="evidence-tier is-exact" title="Mechanics modeled exactly">
          <span className="evidence-tier-label">Exact</span>
          <strong className="evidence-tier-pct">{formatEvidencePct(cov?.exactPct)}</strong>
          <span className="evidence-tier-count">{formatNumber(exact)} {exact === 1 ? 'mechanic' : 'mechanics'}</span>
        </div>
        <div className="evidence-tier is-approx" title="Mechanics approximated">
          <span className="evidence-tier-label">Approx</span>
          <strong className="evidence-tier-pct">{formatEvidencePct(cov?.approxPct)}</strong>
          <span className="evidence-tier-count">{formatNumber(approx)} {approx === 1 ? 'mechanic' : 'mechanics'}</span>
        </div>
        <div className="evidence-tier is-unmodeled" title="Mechanics not modeled">
          <span className="evidence-tier-label">Unmodeled</span>
          <strong className="evidence-tier-pct">{formatEvidencePct(cov?.unmodeledPct)}</strong>
          <span className="evidence-tier-count">{formatNumber(unmodeled)} {unmodeled === 1 ? 'mechanic' : 'mechanics'}</span>
        </div>
      </div>
      <div
        className="evidence-bar"
        aria-hidden="true"
        title={`Modeled ${formatEvidencePct(cov?.modeledPct)} · Unmodeled ${formatEvidencePct(cov?.unmodeledPct)}`}
      >
        <span className="evidence-bar-seg is-exact" style={{ width: `${exactPct}%` }} />
        <span className="evidence-bar-seg is-approx" style={{ width: `${approxPct}%` }} />
        <span className="evidence-bar-seg is-unmodeled" style={{ width: `${unmodeledPct}%` }} />
      </div>
      <div className="evidence-group">
        <span className="preset-origin-label">Dummy metrics</span>
        <dl className="evidence-facts">
          <div className="evidence-fact"><dt>Expected damage</dt><dd>{formatEvidenceNumber(dummy?.expectedDamage)}</dd></div>
          <div className="evidence-fact"><dt>TTK turns</dt><dd>{formatEvidenceTurns(dummy?.ttkTurns)}</dd></div>
          <div className="evidence-fact"><dt>Speed</dt><dd>{formatEvidenceNumber(dummy?.speed)}</dd></div>
          <div className="evidence-fact"><dt>Consistency</dt><dd>{formatEvidencePct(dummy?.consistencyPct)}</dd></div>
        </dl>
      </div>
      <div className="evidence-group">
        <span className="preset-origin-label">Enemy metrics</span>
        <dl className="evidence-facts">
          <div className="evidence-fact"><dt>Survivability</dt><dd>{formatEvidencePct(enemy?.survivabilityPct)}</dd></div>
          <div className="evidence-fact"><dt>Control</dt><dd>{formatEvidenceNumber(enemy?.control)}</dd></div>
          <div className="evidence-fact"><dt>Reliability</dt><dd>{formatEvidencePct(enemy?.reliabilityPct)}</dd></div>
          <div className="evidence-fact"><dt>TTK turns</dt><dd>{formatEvidenceTurns(enemy?.ttkTurns)}</dd></div>
          {enemy?.enemyHpRemainingPct != null && (
            <div className="evidence-fact"><dt>Enemy HP remaining</dt><dd>{formatEvidencePct(enemy.enemyHpRemainingPct)}</dd></div>
          )}
        </dl>
      </div>
      {hasFoot && (
        <div className="evidence-foot">
          {evidence.score != null && <span>Engine score <strong>{formatEvidenceScore(evidence.score)}</strong></span>}
          {evidence.assumptionsCount != null && <span>Assumptions <strong>{formatNumber(evidence.assumptionsCount)}</strong></span>}
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Revision badge + expandable history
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

export function RevisionDetails({ rec }: { rec: SharedBuildRecord }) {
  if (!hasRevisionInfo(rec)) return null;
  const revision = sharedRevisionNumber(rec);
  const history = Array.isArray(rec.revisionHistory) ? rec.revisionHistory : [];
  const sorted = [...history].sort((a, b) => (Number(b?.revision) || 0) - (Number(a?.revision) || 0));
  const supersedes = typeof rec.supersedes === 'string' && rec.supersedes.trim() ? rec.supersedes.trim() : '';
  return (
    <details className="shared-rev-details">
      <summary>
        <History size={11} aria-hidden="true" /> Revision {revision}
        {history.length > 0 ? ` · ${history.length} recorded` : ''}
        {supersedes ? ` · supersedes ${supersedes}` : ''}
      </summary>
      <div className="shared-rev-body">
        {sorted.length > 0 ? (
          <ul className="shared-rev-list">
            {sorted.map((entry, i) => (
              <li key={`${entry.revision}-${entry.submissionId ?? i}`}>
                <span className="shared-rev-num">Revision {entry.revision}</span>
                {entry.title && <span className="shared-rev-title">{entry.title}</span>}
                {entry.approvedAt && <span className="shared-rev-date">{formatDate(entry.approvedAt)}</span>}
                {entry.supersedes && <span className="shared-rev-super">supersedes {entry.supersedes}</span>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="shared-rev-note">
            Revision {revision} is published; earlier revision details were not recorded.
          </p>
        )}
        {supersedes && !sorted.some((entry) => entry.supersedes === supersedes) && (
          <p className="shared-rev-note">Current revision supersedes {supersedes}.</p>
        )}
      </div>
    </details>
  );
}

// ---------------------------------------------------------------------------
// In-review pending rows + detail modal content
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
  onDetails: (item: PendingSubmission) => void;
}

/** Dense table row for an open submission issue in the In review section. */
export function PendingRow({ item, index, position, onDetails }: PendingRowProps) {
  const preview = item.preview;
  const title = pendingDisplayTitle(item);
  const spec = pendingSpecDisplay(item, index);
  const tiles = pendingPartyTiles(preview, index);
  const credit = pendingCredit(item);
  const login = pendingGithubLogin(item);
  const stage = pendingStage(item);
  const rd = pendingRd(item);
  const tags = pendingTags(item).map(tagLabel);
  const vote = pendingVoteView(item);
  const issueUrl = issueUrlForPending(item);
  const createdLabel = formatDate(item.createdAt);
  const partyCount = tiles
    ? tiles.filter((tile) => tile.name).length
    : (typeof preview?.partyCount === 'number' && Number.isFinite(preview.partyCount) ? preview.partyCount : 0);
  const bylineTooltip = `Submitted by ${credit}${login ? ` (${login})` : ''} · ${createdLabel} · Issue #${item.issueNumber}`;
  return (
    <article
      className="hl-row hl-tr hl-shared-row hl-pending-row"
      role="row"
      data-issue-number={item.issueNumber}
      style={{ '--i': position } as CSSProperties}
    >
      <div className="hl-cell hl-col-name" role="cell">
        <button
          type="button"
          className="lib-row-name hl-name-link"
          onClick={() => onDetails(item)}
          title="Open in-review submission details"
        >
          {title}
        </button>
        <span className="review-badge" title={`Open submission issue #${item.issueNumber} awaiting owner review`}>
          <ShieldCheck size={10} aria-hidden="true" /> In review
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
        <VoteBadge vote={vote} onClick={() => onDetails(item)} />
      </div>

      <div className="hl-cell hl-col-stage" role="cell">
        {stage && <span className={`stage-tag stage-${stage.className}`}>{stage.label}</span>}
        {rd != null && (
          <span className="depth-tag" title="Tested Realm Depth reported by the submitter">RD {rd}</span>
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
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => onDetails(item)}>Details</button>
          <a
            className="btn btn-sm btn-gold pending-vote-link"
            href={issueUrl}
            target="_blank"
            rel="noreferrer noopener"
            title={`Open issue #${item.issueNumber} on GitHub and add a reaction to vote (👍 or 👎)`}
            aria-label={`Vote on GitHub for ${title}`}
          >
            Vote on GitHub
          </a>
        </div>
      </div>
    </article>
  );
}

export interface PendingDetailProps {
  item: PendingSubmission;
  index: DataIndexes;
  apiEnabled?: boolean;
  refreshing?: boolean;
  refreshError?: string | null;
  onRefresh?: () => void;
}

/** Compact modal body for an in-review submission (preview only; no build editing). */
export function PendingDetail({
  item,
  index,
  apiEnabled = false,
  refreshing = false,
  refreshError = null,
  onRefresh,
}: PendingDetailProps) {
  const preview = item.preview;
  const spec = pendingSpecDisplay(item, index);
  const credit = pendingCredit(item);
  const login = pendingGithubLogin(item);
  const stage = pendingStage(item);
  const rd = pendingRd(item);
  const tags = pendingTags(item);
  const vote = pendingVoteView(item);
  const issueUrl = issueUrlForPending(item);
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
        <span className="review-badge">
          <ShieldCheck size={11} aria-hidden="true" /> In review
        </span>
        {preview?.experimental && <span className="shared-exp-tag">Experimental</span>}
        {stage && <span className={`stage-tag stage-${stage.className}`}>{stage.label}</span>}
        {rd != null && (
          <span className="depth-tag" title="Tested Realm Depth reported by the submitter">Tested RD {rd}</span>
        )}
      </div>

      <div className="shared-approval">
        <span>
          Spec <strong>{spec.name}</strong>
        </span>
        <span>
          Submitted by <strong>{credit}</strong>{login ? ` (${login})` : ''}
        </span>
        <span>Issue <strong>#{item.issueNumber}</strong> · {formatDate(item.createdAt)}</span>
      </div>

      {tags.length > 0 && (
        <div className="shared-tags">
          {tags.map((tag) => <span className="shared-tag" key={tag}>{tagLabel(tag)}</span>)}
        </div>
      )}

      {item.parseError && (
        <div className="pending-parse-warning" role="status">
          <AlertTriangle size={12} aria-hidden="true" />
          <span>Preview unavailable: {item.parseError} Votes still count on the GitHub issue.</span>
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
              <h3>Author commentary</h3>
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
              <p className="muted small">No readable party preview in the submission packet.</p>
            )}
          </section>
        </>
      )}

      <VoteSection
        title="Community votes"
        vote={vote}
        issueUrl={issueUrl}
        apiEnabled={apiEnabled}
        refreshing={refreshing}
        refreshError={refreshError}
        onRefresh={onRefresh}
        extraActions={(
          <a
            className="btn btn-sm vote-open-issue-link"
            href={issueUrl}
            target="_blank"
            rel="noreferrer noopener"
            title={`Open submission issue #${item.issueNumber} on GitHub`}
          >
            <ExternalLink size={12} aria-hidden="true" /> Open issue
          </a>
        )}
        note="Votes are GitHub reactions on the submission issue (not comments). They carry over automatically when the build is approved."
      />
    </div>
  );
}

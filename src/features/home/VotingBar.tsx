import type { ReactNode } from 'react';
import { ThumbsDown, ThumbsUp, WifiOff } from 'lucide-react';
import { REACTION_META, type ReactionField } from '../../lib/iruApi';
import { formatNumber } from '../../lib/format';
import { VoteBadge } from './SharedCommunity';
import { voteReactionBreakdown, type VoteView } from './communityHelpers';
import './shared.css';

export const VOTE_REACTION_FIELDS: readonly ReactionField[] = REACTION_META
  .map((meta) => meta.field)
  .filter((field) => field !== 'up' && field !== 'down');

export interface VotingBarProps {
  /** Backend submission id/slug used for POST /v1/atlas/submissions/:id/vote. */
  submissionId?: string | null;
  vote: VoteView | null | undefined;
  apiEnabled: boolean;
  myVote?: 'up' | 'down' | null;
  myReaction?: string | null;
  busy?: boolean;
  error?: string | null;
  notice?: string | null;
  onVote?: (next: 'up' | 'down' | null) => void;
  onReaction?: (next: string | null) => void;
  /** Optional Turnstile widget rendered inside the bar when the backend configures it. */
  turnstileSlot?: ReactNode;
}

/**
 * In-app anonymous voting bar: thumbs up/down + optional one reaction chip.
 * Net score is always 👍 minus 👎 (never the optional reaction counts). Read-only
 * snapshot counts render when the backend is disabled/unavailable.
 */
export function VotingBar({
  submissionId,
  vote,
  apiEnabled,
  myVote = null,
  myReaction = null,
  busy = false,
  error = null,
  notice = null,
  onVote,
  onReaction,
  turnstileSlot,
}: VotingBarProps) {
  const up = vote?.up ?? 0;
  const down = vote?.down ?? 0;
  const net = up - down;
  const reactions = voteReactionBreakdown(vote);
  const canVote = apiEnabled && !!submissionId && !!onVote && !busy;
  const canReact = apiEnabled && !!submissionId && !!onReaction && !busy;
  const voteDisabledReason = !apiEnabled
    ? 'Voting is offline — showing saved counts'
    : !submissionId
      ? 'Voting is unavailable for this submission'
      : busy
        ? 'Saving your vote…'
        : undefined;
  const sourceLabel = !apiEnabled
    ? 'Snapshot'
    : vote?.error
      ? 'Offline'
      : vote?.source === 'snapshot'
        ? 'Snapshot'
        : 'Live';

  const handleVote = (choice: 'up' | 'down') => {
    if (!canVote || !onVote) return;
    onVote(myVote === choice ? null : choice);
  };

  const handleReaction = (field: string) => {
    if (!canReact || !onReaction) return;
    onReaction(myReaction === field ? null : field);
  };

  return (
    <section className="vote-bar" aria-label="Community votes">
      <div className="vote-bar-top">
        <div className="vote-bar-title">
          <span className="obs-kicker">Community votes</span>
          <span className={`vote-bar-source is-${sourceLabel.toLowerCase()}`} title={apiEnabled ? 'Live anonymous votes from the Atlas backend' : 'Bundled snapshot counts; live voting is offline'}>
            {!apiEnabled && <WifiOff size={11} aria-hidden="true" />} {sourceLabel}
          </span>
        </div>
        <div className="vote-bar-net" aria-live="polite">
          <VoteBadge vote={vote} />
          <span className="vote-bar-net-text">
            Net <strong>{net > 0 ? `+${formatNumber(net)}` : formatNumber(net)}</strong>
            <em>👍 {formatNumber(up)} − 👎 {formatNumber(down)}</em>
          </span>
        </div>
      </div>

      <div className="vote-bar-actions">
        <button
          type="button"
          className={`vote-choice is-up${myVote === 'up' ? ' is-selected' : ''}`}
          aria-pressed={myVote === 'up'}
          disabled={!canVote}
          title={voteDisabledReason ?? (myVote === 'up' ? 'Remove your up vote' : 'Vote up')}
          onClick={() => handleVote('up')}
        >
          <ThumbsUp size={15} aria-hidden="true" />
          <span className="vote-choice-label">Up</span>
          <span className="vote-choice-count">{formatNumber(up)}</span>
        </button>
        <button
          type="button"
          className={`vote-choice is-down${myVote === 'down' ? ' is-selected' : ''}`}
          aria-pressed={myVote === 'down'}
          disabled={!canVote}
          title={voteDisabledReason ?? (myVote === 'down' ? 'Remove your down vote' : 'Vote down')}
          onClick={() => handleVote('down')}
        >
          <ThumbsDown size={15} aria-hidden="true" />
          <span className="vote-choice-label">Down</span>
          <span className="vote-choice-count">{formatNumber(down)}</span>
        </button>

        <div className="vote-reactions" role="group" aria-label="Optional reaction">
          {reactions.map((entry) => {
            const selected = myReaction === entry.field;
            return (
              <button
                key={entry.field}
                type="button"
                className={`vote-reaction-chip${selected ? ' is-selected' : ''}${entry.count > 0 ? ' has-count' : ''}`}
                aria-pressed={selected}
                disabled={!canReact}
                title={canReact
                  ? `${entry.label} reaction${entry.count > 0 ? ` · ${entry.count}` : ''}${selected ? ' (click to remove)' : ''}`
                  : voteDisabledReason ?? entry.label}
                onClick={() => handleReaction(entry.field)}
              >
                <span className="vote-reaction-emoji" aria-hidden="true">{entry.emoji}</span>
                <span className="vote-reaction-label">{entry.label}</span>
                <span className="vote-reaction-count">{formatNumber(entry.count)}</span>
              </button>
            );
          })}
        </div>
      </div>

      {turnstileSlot && <div className="vote-bar-turnstile">{turnstileSlot}</div>}
      {error && <p className="vote-bar-error" role="alert">{error}</p>}
      {notice && !error && <p className="vote-bar-notice" role="status">{notice}</p>}
    </section>
  );
}

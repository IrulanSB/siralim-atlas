import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Copy, ExternalLink, History, RotateCcw, Trash2 } from 'lucide-react';
import type { SharedBuildLike, SubmissionReceipt, SubmissionReceiptStatus } from '../../lib/submissions';
import {
  copyTextToClipboard,
  effectiveReceiptStatus,
  findApprovedSharedBuildForReceipts,
  receiptStatusLabel,
  receiptViewRef,
  sharedPageUrl,
} from '../../lib/submissions';
import { formatDate } from '../../lib/format';
import './shared.css';

export function ReceiptStatusChip({ status, title }: { status: SubmissionReceiptStatus; title?: string }) {
  return (
    <span
      className={`receipt-chip is-${status}`}
      title={title ?? receiptStatusLabel(status)}
    >
      {receiptStatusLabel(status)}
    </span>
  );
}

/** Truncates a reviewer note to a compact snippet for receipt rows. */
export function reviewerNoteSnippet(note: string | null | undefined, max = 110): string {
  const text = (note ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

export interface SubmissionReceiptRowProps {
  receipt: SubmissionReceipt;
  sharedBuilds?: readonly SharedBuildLike[] | null;
  effectiveStatus?: SubmissionReceiptStatus;
  /** Whether the originating saved build still exists on this device. */
  hasBuild?: boolean;
  onRemove?: (receipt: SubmissionReceipt) => void;
  onResubmit?: (receipt: SubmissionReceipt) => void;
  /** Test hook / origin override for absolute copy links. */
  origin?: string;
}

/** One local submission receipt: status, issue-less id, note snippet and actions. */
export function SubmissionReceiptRow({
  receipt,
  sharedBuilds = null,
  effectiveStatus,
  hasBuild = false,
  onRemove,
  onResubmit,
  origin,
}: SubmissionReceiptRowProps) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);
  useEffect(() => () => {
    if (timerRef.current != null) window.clearTimeout(timerRef.current);
  }, []);

  const status: SubmissionReceiptStatus = effectiveStatus
    ?? (effectiveReceiptStatus(receipt, sharedBuilds) as SubmissionReceiptStatus);
  const ref = receiptViewRef(receipt, sharedBuilds);
  const note = reviewerNoteSnippet(receipt.reviewerNote, 120);
  const canResubmit = !!onResubmit && hasBuild && !!receipt.buildId
    && (status === 'approved' || status === 'needs-changes' || status === 'declined');
  const openLabel = status === 'approved' ? 'View shared' : 'Open detail';

  const copyLink = async () => {
    const ok = await copyTextToClipboard(sharedPageUrl(ref, origin));
    if (!ok) return;
    setCopied(true);
    if (timerRef.current != null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <li className={`receipt-row is-${status}`} data-receipt-id={receipt.id}>
      <div className="receipt-row-main">
        <div className="receipt-row-title">
          <strong>{receipt.title}</strong>
          <ReceiptStatusChip status={status} />
          {typeof receipt.revision === 'number' && receipt.revision > 1 && (
            <span className="receipt-rev-chip" title={`Revision ${receipt.revision}`}>
              <History size={10} aria-hidden="true" /> Revision {receipt.revision}
            </span>
          )}
          {receipt.supersedes && (
            <span className="receipt-super-chip" title={`Supersedes ${receipt.supersedes}`}>
              supersedes {receipt.supersedes}
            </span>
          )}
        </div>
        <div className="receipt-row-meta">
          <span className="mono receipt-id" title="Submission ID">{receipt.id}</span>
          <span>Submitted {formatDate(receipt.createdAt)}</span>
          {!hasBuild && receipt.buildId ? <span className="receipt-orphan-note">Saved build deleted</span> : null}
        </div>
        {note && (
          <p className="receipt-note" title={receipt.reviewerNote ?? note}>
            <span className="receipt-note-cap">Reviewer:</span> {note}
          </p>
        )}
      </div>
      <div className="receipt-row-actions">
        <Link
          to={`/shared/${encodeURIComponent(ref)}`}
          className="btn btn-sm btn-gold receipt-open-link"
          title={`${openLabel}: /shared/${ref}`}
        >
          <ExternalLink size={12} aria-hidden="true" /> {openLabel}
        </Link>
        <button type="button" className="btn btn-sm btn-ghost receipt-copy-link" onClick={() => void copyLink()} title="Copy share link">
          {copied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
          {copied ? 'Copied' : 'Copy link'}
        </button>
        {canResubmit && (
          <button
            type="button"
            className="btn btn-sm btn-ghost receipt-resubmit-btn"
            onClick={() => onResubmit?.(receipt)}
            title="Open Submit to send a revised build"
          >
            <RotateCcw size={12} aria-hidden="true" /> Resubmit revision
          </button>
        )}
        {onRemove && (
          <button
            type="button"
            className="btn btn-sm btn-ghost receipt-remove-btn"
            onClick={() => onRemove(receipt)}
            title="Remove this receipt from this device"
            aria-label={`Remove receipt for ${receipt.title}`}
          >
            <Trash2 size={12} aria-hidden="true" /> Remove
          </button>
        )}
      </div>
    </li>
  );
}

export interface SubmissionsPanelProps {
  receipts: readonly SubmissionReceipt[];
  sharedBuilds?: readonly SharedBuildLike[] | null;
  existingBuildIds?: ReadonlySet<string>;
  onRemove?: (receipt: SubmissionReceipt) => void;
  onResubmit?: (receipt: SubmissionReceipt) => void;
  onClose?: () => void;
  origin?: string;
}

/** Local receipts panel body (status, submission id, note snippet, open/copy/remove/resubmit). */
export function SubmissionsPanel({
  receipts,
  sharedBuilds = null,
  existingBuildIds,
  onRemove,
  onResubmit,
  onClose,
  origin,
}: SubmissionsPanelProps) {
  const approvedMap = useMemo(
    () => findApprovedSharedBuildForReceipts([...receipts], sharedBuilds ?? []),
    [receipts, sharedBuilds],
  );
  return (
    <div className="submissions-panel">
      <div className="submissions-panel-head">
        <div>
          <span className="obs-kicker">Submissions</span>
          <p className="submissions-panel-note">
            Receipts stay on this device even if the saved build is deleted.
          </p>
        </div>
        {onClose && (
          <button type="button" className="btn btn-sm btn-ghost submissions-close-btn" onClick={onClose}>Close</button>
        )}
      </div>
      {receipts.length === 0 ? (
        <p className="submissions-empty">No submissions yet.</p>
      ) : (
        <ul className="receipt-list">
          {receipts.map((receipt) => {
            const match = approvedMap.get(receipt.id) ?? null;
            const status: SubmissionReceiptStatus = match ? 'approved' : (receipt.status ?? 'in-review');
            const hasBuild = receipt.buildId ? (existingBuildIds ? existingBuildIds.has(receipt.buildId) : false) : false;
            return (
              <SubmissionReceiptRow
                key={receipt.id}
                receipt={receipt}
                sharedBuilds={sharedBuilds}
                effectiveStatus={status}
                hasBuild={hasBuild}
                onRemove={onRemove}
                onResubmit={onResubmit}
                origin={origin}
              />
            );
          })}
        </ul>
      )}
    </div>
  );
}

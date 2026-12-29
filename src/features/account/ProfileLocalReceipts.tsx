import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink, History, Plus, RefreshCw, Send } from 'lucide-react';
import { useAppData } from '../../lib/data';
import { formatDate } from '../../lib/format';
import { syncReceiptsWithBackend } from '../../lib/communitySync';
import {
  findApprovedSharedBuildForReceipt, hydrateReceiptSnapshots, loadReceipts, receiptViewRef, saveReceipts,
  sharedBuildRef, sharedBuildsList, type SharedBuildLike, type SubmissionReceipt, type SubmissionReceiptStatus,
} from '../../lib/submissions';
import { ReceiptStatusChip, reviewerNoteSnippet } from '../home/SubmissionsPanel';
import './profileSubmissions.css';

export interface LocalReceiptView {
  status: SubmissionReceiptStatus;
  ref: string;
  liveRef: string | null;
  match: SharedBuildLike | null;
}

/** Truthful local-receipt view: approved shared match wins, otherwise the cached receipt status. */
export function localReceiptView(
  receipt: Pick<SubmissionReceipt, 'id' | 'status' | 'slug' | 'slugHint'>,
  sharedBuilds: readonly SharedBuildLike[] | null | undefined,
): LocalReceiptView {
  const match = findApprovedSharedBuildForReceipt(receipt, sharedBuilds ?? []) ?? null;
  const status: SubmissionReceiptStatus = match ? 'approved' : (receipt.status ?? 'in-review');
  const ref = receiptViewRef(receipt, sharedBuilds ?? null);
  const liveRef = status === 'approved'
    ? (match ? sharedBuildRef(match) : ((receipt.slug ?? '').trim() || ref))
    : null;
  return { status, ref, liveRef, match };
}

/** Guest/local submissions section on /profile: receipts stored on this device with truthful status. */
export function ProfileLocalReceipts({ apiBase = '' }: { apiBase?: string }) {
  const { data } = useAppData();
  const [receipts, setReceipts] = useState<SubmissionReceipt[]>(() => loadReceipts());
  const [syncing, setSyncing] = useState(false);
  const [offline, setOffline] = useState(false);
  const aliveRef = useRef(true);
  const autoRef = useRef(false);

  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  useEffect(() => {
    let alive = true;
    void hydrateReceiptSnapshots().then(() => {
      if (alive) setReceipts(loadReceipts());
    });
    return () => { alive = false; };
  }, []);

  const shared = useMemo(() => sharedBuildsList(data), [data]);

  const refresh = useCallback(async () => {
    if (syncing) return;
    const current = loadReceipts();
    setReceipts(current);
    if (current.length === 0) {
      setOffline(false);
      return;
    }
    if (!apiBase) {
      setOffline(true);
      return;
    }
    setSyncing(true);
    setOffline(false);
    try {
      const res = await syncReceiptsWithBackend(current, { apiBaseUrl: apiBase, limit: 12 });
      if (!aliveRef.current) return;
      if (res.changed) {
        saveReceipts(res.receipts);
        setReceipts(res.receipts);
      }
      if (res.disabled || res.checked === 0) setOffline(true);
    } catch {
      if (aliveRef.current) setOffline(true);
    } finally {
      if (aliveRef.current) setSyncing(false);
    }
  }, [apiBase, syncing]);

  useEffect(() => {
    if (autoRef.current) return;
    autoRef.current = true;
    const current = loadReceipts();
    setReceipts(current);
    if (current.length === 0 || !apiBase) {
      setOffline(current.length > 0 && !apiBase);
      return;
    }
    void refresh();
    // Refresh runs once on mount; manual Refresh status re-reads the receipts store.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const rows = receipts.map((receipt) => ({ receipt, view: localReceiptView(receipt, shared) }));

  return (
    <section
      className="obs-panel account-panel account-submissions profile-local-submissions"
      id="local-submissions"
      aria-labelledby="profile-local-submissions-title"
    >
      <header className="account-panel-head">
        <span className="account-panel-icon" aria-hidden="true"><Send size={16} /></span>
        <div>
          <h2 id="profile-local-submissions-title">Local submissions</h2>
          <p className="account-note">Local receipts.</p>
        </div>
        <div className="account-sub-head-actions">
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => { void refresh(); }}
            disabled={syncing || receipts.length === 0}
            aria-label="Refresh local submission statuses"
          >
            <RefreshCw size={13} aria-hidden="true" className={syncing ? 'is-spinning' : undefined} />
            {syncing ? 'Refreshing…' : 'Refresh status'}
          </button>
          <Link to="/builds" className="btn btn-sm btn-primary">
            <Plus size={13} aria-hidden="true" /> New submission
          </Link>
        </div>
      </header>

      {offline && receipts.length > 0 ? (
        <p className="account-hint profile-local-offline" role="status">Offline — showing saved statuses.</p>
      ) : null}

      {receipts.length === 0 ? (
        <p className="account-empty">No submissions yet.</p>
      ) : (
        <ul className="receipt-list profile-receipt-list" aria-label="Local submissions">
          {rows.map(({ receipt, view }) => {
            const note = reviewerNoteSnippet(receipt.reviewerNote, 140);
            return (
              <li key={receipt.id} className={`receipt-row is-${view.status}`} data-receipt-id={receipt.id}>
                <div className="receipt-row-main">
                  <div className="receipt-row-title">
                    <strong>{receipt.title}</strong>
                    <ReceiptStatusChip status={view.status} />
                    {typeof receipt.revision === 'number' && receipt.revision > 1 ? (
                      <span className="receipt-rev-chip">
                        <History size={10} aria-hidden="true" /> Revision {receipt.revision}
                      </span>
                    ) : null}
                  </div>
                  <div className="receipt-row-meta">
                    <span className="mono receipt-id">{receipt.id}</span>
                    <span>Submitted {formatDate(receipt.createdAt)}</span>
                  </div>
                  {note ? (
                    <p className="receipt-note">
                      <span className="receipt-note-cap">Reviewer:</span> {note}
                    </p>
                  ) : null}
                </div>
                {view.liveRef ? (
                  <div className="receipt-row-actions">
                    <Link
                      to={`/shared/${encodeURIComponent(view.liveRef)}`}
                      className="btn btn-sm btn-gold receipt-open-link"
                      aria-label={`View live ${receipt.title}`}
                    >
                      <ExternalLink size={12} aria-hidden="true" /> View live
                    </Link>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export default ProfileLocalReceipts;

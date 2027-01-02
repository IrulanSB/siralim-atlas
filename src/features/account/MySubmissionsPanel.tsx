import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, Clock3, ExternalLink, Pencil, Plus, RefreshCw, Send } from 'lucide-react';
import { formatDateTime } from '../../lib/format';
import { useBuildActions, useBuilds } from '../../lib/store';
import {
  copyTextToClipboard, loadDraftMetaForBuild, saveDraftMetaForBuild, sharedPageUrl,
} from '../../lib/submissions';
import {
  menuItem, menuSeparator, useContextMenu, useContextMenuDelegation, type ContextMenuEntry,
} from '../../components/ContextMenu';
import {
  OWNED_SUBMISSION_LIMIT, describeRevisionError, getOwnSubmission, getSubmissionEditLink,
  listOwnSubmissions, metaStateFromSubmissionSource, pickRevisionBase, pickStatusLabel, revisionStatusLabel,
  revisionStatusTone, saveSubmissionEditLink,
  type OwnedSubmissionList, type OwnedSubmissionSummary,
} from '../../lib/revisionApi';
import type { Build } from '../../lib/types';
import { buildForCopy, useAcquisitionCopyPrompt } from '../acquisition/copyPrompt';

interface RowError {
  id: string;
  message: string;
}

function shortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  return formatDateTime(iso);
}

/** Owned submissions section on /profile: status chips, reviewer notes, open revisions, Edit build. */
export function MySubmissionsPanel({ apiBase }: { apiBase: string }) {
  const navigate = useNavigate();
  const { builds } = useBuilds();
  const { importBuild, patchBuild } = useBuildActions();
  const copyPrompt = useAcquisitionCopyPrompt();
  const [list, setList] = useState<OwnedSubmissionList | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editBusyId, setEditBusyId] = useState<string | null>(null);
  const [rowError, setRowError] = useState<RowError | null>(null);
  const seqRef = useRef(0);
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  const load = useCallback(async (offset = 0, append = false) => {
    if (!apiBase) {
      setLoading(false);
      setError('The cloud backend is not configured on this build.');
      return;
    }
    const seq = ++seqRef.current;
    if (append) setLoadingMore(true);
    else setLoading(true);
    if (!append) setError(null);
    const res = await listOwnSubmissions({ limit: OWNED_SUBMISSION_LIMIT, offset }, { apiBaseUrl: apiBase });
    if (!aliveRef.current || seq !== seqRef.current) return;
    setLoading(false);
    setLoadingMore(false);
    if (!res.ok) {
      if (res.sessionExpired) return; // auth listener switches /profile to signed-out
      setError(describeRevisionError(res, 'list'));
      return;
    }
    setList((prev) => {
      if (!append || !prev) return res.data;
      const seen = new Set(prev.submissions.map((item) => item.id));
      const merged = [...prev.submissions, ...res.data.submissions.filter((item) => !seen.has(item.id))];
      return { ...res.data, submissions: merged, count: merged.length };
    });
    setError(null);
  }, [apiBase]);

  useEffect(() => {
    void load(0, false);
  }, [load]);

  const linkedBuildIds = new Map<string, string>();
  for (const sub of list?.submissions ?? []) {
    const link = getSubmissionEditLink(sub.id);
    if (link && builds.some((b) => b.id === link.buildId)) linkedBuildIds.set(sub.id, link.buildId);
  }

  const onEdit = async (sub: OwnedSubmissionSummary) => {
    if (editBusyId) return;
    setEditBusyId(sub.id);
    setRowError(null);
    const res = await getOwnSubmission(sub.id, { apiBaseUrl: apiBase });
    if (!aliveRef.current) return;
    if (!res.ok) {
      setEditBusyId(null);
      if (res.sessionExpired) return;
      setRowError({ id: sub.id, message: describeRevisionError(res, 'load') });
      return;
    }
    const base = pickRevisionBase(res.data);
    if (!base.build) {
      setEditBusyId(null);
      setRowError({ id: sub.id, message: 'This submission has no stored build to edit.' });
      return;
    }
    try {
      const meta = metaStateFromSubmissionSource(base.source);
      const existingLink = getSubmissionEditLink(sub.id);
      const linked = existingLink ? builds.find((b) => b.id === existingLink.buildId) ?? null : null;
      let buildId: string;
      if (linked) {
        buildId = linked.id;
        // Keep the user's local edits; only seed metadata if this local copy has no draft yet.
        if (Object.keys(loadDraftMetaForBuild(buildId)).length === 0) {
          saveDraftMetaForBuild(buildId, meta);
          patchBuild(buildId, { notes: meta.strategy }, { coalesceKey: 'submission-edit-seed' });
        }
      } else {
        const sourceBuild = base.build as Build;
        setEditBusyId(null);
        copyPrompt.requestCopy(sourceBuild, (choice) => {
          try {
            const cloned = importBuild({ ...buildForCopy(sourceBuild, choice), notes: meta.strategy });
            saveDraftMetaForBuild(cloned.id, meta);
            saveSubmissionEditLink({ submissionId: sub.id, buildId: cloned.id, title: sub.title });
            navigate(`/build/${encodeURIComponent(cloned.id)}/submit?revision=${encodeURIComponent(sub.id)}`);
          } catch {
            setRowError({ id: sub.id, message: 'Could not prepare a local copy of this build. Retry in a moment.' });
          }
        });
        return;
      }
      navigate(`/build/${encodeURIComponent(buildId)}/submit?revision=${encodeURIComponent(sub.id)}`);
    } catch {
      setEditBusyId(null);
      setRowError({ id: sub.id, message: 'Could not prepare a local copy of this build. Retry in a moment.' });
    }
  };

  const submissions = list?.submissions ?? [];
  const editingSub = editBusyId ? submissions.find((item) => item.id === editBusyId) : null;
  const menu = useContextMenu();
  const cardCtx = useContextMenuDelegation(menu, (target, container) => {
    if (target.closest('input,textarea,select,label')) return null;
    const card = target.closest<HTMLElement>('.account-sub-card[data-submission-id]');
    if (!card || !container.contains(card)) return null;
    const sub = submissions.find((item) => item.id === card.dataset.submissionId);
    if (!sub) return null;
    const items: ContextMenuEntry[] = [];
    if (sub.status === 'approved' && sub.slug) {
      items.push(menuItem('sub-open-live', 'Open live page', () => navigate(`/shared/${encodeURIComponent(sub.slug as string)}`)));
    }
    const busy = editBusyId !== null;
    items.push(menuItem(
      'sub-edit',
      busy && editBusyId === sub.id ? 'Loading build…' : 'Edit build',
      () => { void onEdit(sub); },
      { disabled: busy },
    ));
    items.push(menuSeparator('sub-sep-1'));
    items.push(menuItem('sub-copy-id', 'Copy submission ID', () => { void copyTextToClipboard(sub.id); }));
    items.push(menuItem('sub-copy-title', 'Copy title', () => { void copyTextToClipboard(sub.title); }));
    if (sub.slug) {
      items.push(menuItem('sub-copy-slug', 'Copy slug', () => { void copyTextToClipboard(sub.slug as string); }));
      items.push(menuItem('sub-copy-link', 'Copy live link', () => { void copyTextToClipboard(sharedPageUrl(sub.slug as string)); }));
    }
    if (sub.reviewerNote) {
      items.push(menuItem('sub-copy-note', 'Copy reviewer note', () => { void copyTextToClipboard(sub.reviewerNote as string); }));
    }
    return { label: `Submission actions: ${sub.title}`, anchor: card, items };
  });

  return (
    <section className="obs-panel account-panel account-submissions" id="my-submissions" aria-labelledby="account-submissions-title">
      <header className="account-panel-head">
        <span className="account-panel-icon" aria-hidden="true"><Send size={16} /></span>
        <div>
          <h2 id="account-submissions-title">My submissions</h2>
          <p className="account-note">
            Signed-in submissions. Edit build loads a local copy; edits are reviewed as revisions.
          </p>
        </div>
        <div className="account-sub-head-actions">
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => { void load(0, false); }}
            disabled={loading || loadingMore || editBusyId !== null}
          >
            <RefreshCw size={13} aria-hidden="true" className={loading ? 'is-spinning' : undefined} />
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
          <Link to="/builds" className="btn btn-sm btn-primary">
            <Plus size={13} aria-hidden="true" /> New submission
          </Link>
        </div>
      </header>

      {error ? (
        <div className="account-alert is-error" role="alert">
          <AlertTriangle size={13} aria-hidden="true" />
          <span>{error}</span>
          <button type="button" className="btn btn-sm account-inline-btn" onClick={() => { void load(0, false); }}>
            Retry
          </button>
        </div>
      ) : null}

      {loading && !list ? (
        <p className="account-note account-sub-state" role="status">
          <RefreshCw size={13} aria-hidden="true" className="is-spinning" /> Loading your submissions…
        </p>
      ) : !list && error ? null : submissions.length === 0 ? (
        <div className="account-sub-empty" role="status">
          <p className="account-empty">No submissions yet.</p>
          <p className="account-hint">
            Open a saved build and choose <strong>Submit build</strong> while signed in, or start from{' '}
            <Link to="/builds" className="account-link-inline">Builds</Link>; guest submissions can’t be edited later.
          </p>
        </div>
      ) : (
        <>
          <ul className="account-sub-list" aria-label="My submissions" {...cardCtx}>
            {submissions.map((sub) => {
              const tone = revisionStatusTone(sub.status);
              const open = sub.openRevision;
              const latest = sub.latestRevision;
              const showLatest = !!latest && (!open || latest.id !== open.id);
              const busyRow = editBusyId === sub.id;
              const linkedId = linkedBuildIds.get(sub.id);
              return (
                <li key={sub.id} className="account-sub-item">
                  <article className="account-sub-card" data-submission-id={sub.id} aria-label={sub.title} tabIndex={0}>
                    <div className="account-sub-top">
                      <h3 className="account-sub-title">{sub.title}</h3>
                      <span className={`account-sub-chip is-${tone}`}>{pickStatusLabel(sub.status)}</span>
                    </div>
                    <div className="account-sub-meta">
                      <span className="account-sub-mono">rev {sub.revisionNumber}</span>
                      {sub.slug ? <span className="account-sub-mono account-sub-slug">{sub.slug}</span> : null}
                      {linkedId ? <span className="account-sub-linked">Local copy linked</span> : null}
                    </div>
                    <dl className="account-sub-facts">
                      <div><dt>Submitted</dt><dd>{shortDate(sub.createdAt)}</dd></div>
                      <div><dt>Updated</dt><dd>{shortDate(sub.updatedAt)}</dd></div>
                      {sub.approvedAt ? <div><dt>Approved</dt><dd>{shortDate(sub.approvedAt)}</dd></div> : null}
                    </dl>
                    {sub.reviewerNote ? (
                      <div className="account-sub-note">
                        <span className="account-sub-label">Reviewer note</span>
                        <p>{sub.reviewerNote}</p>
                      </div>
                    ) : null}
                    {open ? (
                      <div className="account-sub-revision is-open">
                        <span className="account-sub-label">
                          <Clock3 size={11} aria-hidden="true" /> Revision v{open.revisionNumber} · {revisionStatusLabel(open.status)}
                        </span>
                        <p>
                          Awaiting review — live build unchanged until approved. Updated {shortDate(open.updatedAt)}.
                        </p>
                        {open.reviewerNote ? <p className="account-sub-revision-note">Reviewer: {open.reviewerNote}</p> : null}
                      </div>
                    ) : null}
                    {showLatest && latest ? (
                      <div className={`account-sub-revision is-${revisionStatusTone(latest.status)}`}>
                        <span className="account-sub-label">
                          Latest revision v{latest.revisionNumber} · {revisionStatusLabel(latest.status)}
                          {latest.title && latest.title !== sub.title ? ` — ${latest.title}` : ''}
                        </span>
                        <p>
                          {latest.status === 'needs_changes' || latest.status === 'declined'
                            ? `Live build unchanged${latest.reviewedAt ? ` · reviewed ${shortDate(latest.reviewedAt)}` : ''}; submit a fresh revision.`
                            : latest.status === 'approved'
                              ? `Published${latest.approvedAt ? ` ${shortDate(latest.approvedAt)}` : ''} · updated ${shortDate(latest.updatedAt)}.`
                              : `Updated ${shortDate(latest.updatedAt)}.`}
                        </p>
                        {latest.reviewerNote ? <p className="account-sub-revision-note">Reviewer: {latest.reviewerNote}</p> : null}
                      </div>
                    ) : null}
                    {rowError?.id === sub.id ? (
                      <p className="account-inline-error" role="alert">
                        <AlertTriangle size={12} aria-hidden="true" /> <span>{rowError.message}</span>
                      </p>
                    ) : null}
                    <div className="account-sub-actions">
                      {sub.status === 'approved' && sub.slug ? (
                        <Link to={`/shared/${encodeURIComponent(sub.slug)}`} className="btn btn-sm">
                          <ExternalLink size={12} aria-hidden="true" /> View live
                        </Link>
                      ) : null}
                      <button
                        type="button"
                        className="btn btn-sm btn-gold account-sub-edit-btn"
                        onClick={() => { void onEdit(sub); }}
                        disabled={editBusyId !== null}
                        aria-label={`Edit build for ${sub.title}`}
                      >
                        <Pencil size={12} aria-hidden="true" />
                        {busyRow ? 'Loading build…' : 'Edit build'}
                      </button>
                    </div>
                    {open ? (
                      <p className="account-hint">
                        Revision v{open.revisionNumber} is open; new revisions unlock after review.
                      </p>
                    ) : null}
                  </article>
                </li>
              );
            })}
          </ul>
          <div className="account-sub-foot">
            <span className="account-hint">
              {submissions.length} shown{list?.hasMore ? ` · more available` : ''}
              {editingSub ? ` · loading “${editingSub.title}”…` : ''}
            </span>
            {list?.hasMore ? (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => { void load(submissions.length, true); }}
                disabled={loadingMore || editBusyId !== null}
              >
                {loadingMore ? 'Loading…' : 'Load more'}
              </button>
            ) : null}
          </div>
        </>
      )}
      {menu.menu}
      {copyPrompt.dialog}
    </section>
  );
}

export default MySubmissionsPanel;

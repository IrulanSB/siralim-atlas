import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, CheckCircle2, Clock3, Eye, EyeOff, ExternalLink, Film, GitMerge, Lock, Pencil,
  RefreshCw, ShieldCheck, Trash2, Wrench, XCircle,
} from 'lucide-react';
import { useAppData } from '../../lib/data';
import { getIruApiConfig, invalidateAtlasPendingCache, invalidateAtlasSubmissionCache } from '../../lib/iruApi';
import { formatDateTime, formatNumber } from '../../lib/format';
import { diffSubmissionRevision, type DiffSourceInput, type RevisionDiff } from '../../lib/submissionDiff';
import { copyTextToClipboard } from '../../lib/submissions';
import {
  menuItem, menuSeparator, useContextMenu, useContextMenuDelegation, type ContextMenuEntry,
} from '../../components/ContextMenu';
import { CreatureSprite, Modal } from '../../components/ui';
import {
  OWNER_QUEUE_TABS, OWNER_REMEMBER_DEFAULT,
  buildOwnerApprovePatch, buildOwnerReviewNotePatch, buildOwnerRevisionPatch, clearStoredOwnerToken, deleteOwnerSubmission,
  fetchOwnerQueue, fetchOwnerRevision, fetchOwnerRevisionQueue, fetchOwnerStats, fetchOwnerSubmission,
  isOpenOwnerRevisionStatus, isValidOwnerSubmissionId, mergeOwnerSubmission, nextOwnerRevisionSelection,
  normalizeOwnerToken, ownerRevisionOpenCount, ownerRevisionOwnerLabel, ownerStatusLabel, ownerTabCount,
  patchOwnerRevision, patchOwnerSubmission, readStoredOwnerToken, rebuildOwnerCache, storeOwnerToken, suggestOwnerSlug,
  type OwnerAdminCounts, type OwnerApiResult, type OwnerQueueResponse, type OwnerRevisionDetailResponse,
  type OwnerRevisionQueueResponse, type OwnerRevisionSummary, type OwnerStatsResponse,
  type OwnerStatusTabKey, type OwnerSubmissionSummary,
} from './ownerApi';
import { VideosAdmin } from './VideosAdmin';
import './owner.css';

// ---------------------------------------------------------------------------
// Small formatting helpers
// ---------------------------------------------------------------------------

const ERA_LABELS: Record<string, string> = {
  story: 'Story',
  'post-story': 'Post-story',
  gotg: 'Gate of the Gods',
  guilds: 'Guilds',
};

const COMMENTARY_FIELDS: readonly { key: string; label: string }[] = [
  { key: 'turnOrder', label: 'Turn order' },
  { key: 'macros', label: 'Macros' },
  { key: 'statPriorities', label: 'Stat priorities' },
  { key: 'matchups', label: 'Matchups' },
  { key: 'weakness', label: 'Weaknesses & counters' },
  { key: 'whenToUse', label: 'When to use' },
  { key: 'gate', label: 'Acquisition / gate notes' },
  { key: 'mandatory', label: 'Mandatory pieces' },
  { key: 'anointNotes', label: 'Anointment notes' },
  { key: 'relicNotes', label: 'Relic notes' },
  { key: 'changelog', label: 'Revision notes' },
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function str(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function firstString(...values: unknown[]): string {
  for (const value of values) {
    const text = str(value);
    if (text) return text;
  }
  return '';
}

function intOrZero(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : 0;
}

function signed(value: number): string {
  return value > 0 ? `+${value}` : String(value);
}

function relativeTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '—';
  const diff = Math.max(0, Date.now() - ms);
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

function statusTone(status: string, held?: boolean): 'gold' | 'green' | 'amber' | 'red' | 'neutral' {
  if (held) return 'red';
  switch (status) {
    case 'approved': return 'green';
    case 'needs_changes': return 'amber';
    case 'declined': return 'red';
    case 'in_review':
    case 'pending': return 'gold';
    default: return 'neutral';
  }
}

function submissionTitle(sub: OwnerSubmissionSummary | null | undefined): string {
  if (!sub) return '(untitled)';
  const meta = isRecord(sub.meta) ? sub.meta : {};
  return firstString(sub.title, meta.title, sub.preview?.title, sub.preview?.name) || '(untitled)';
}

function submissionCredit(sub: OwnerSubmissionSummary | null | undefined): string {
  if (!sub) return 'Unknown submitter';
  const meta = isRecord(sub.meta) ? sub.meta : {};
  return firstString(sub.credit, meta.credit, sub.preview?.credit, sub.preview?.author) || 'Unknown submitter';
}

function submissionEra(sub: OwnerSubmissionSummary | null | undefined): string {
  if (!sub) return '';
  const meta = isRecord(sub.meta) ? sub.meta : {};
  const raw = firstString(sub.era, meta.era, meta.stage, sub.preview?.stage);
  return raw ? (ERA_LABELS[raw] ?? raw) : '';
}

function submissionRd(sub: OwnerSubmissionSummary | null | undefined): number | null {
  if (!sub) return null;
  const meta = isRecord(sub.meta) ? sub.meta : {};
  const candidates = [meta.realmDepth, meta.rd, sub.preview?.testedRd, sub.preview?.rd];
  for (const value of candidates) {
    if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value);
    if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) return Math.trunc(Number(value));
  }
  return null;
}

function voteSummaryText(sub: OwnerSubmissionSummary): string {
  const votes = sub.votes;
  if (!votes) return 'No vote data';
  const up = intOrZero(votes.up);
  const down = intOrZero(votes.down);
  const net = typeof votes.net === 'number' && Number.isFinite(votes.net) ? votes.net : up - down;
  const total = typeof votes.total === 'number' && Number.isFinite(votes.total) ? votes.total : up + down;
  return `▲ ${up} · ▼ ${down} · net ${signed(net)} · total ${total}`;
}

function reactionChipsText(sub: OwnerSubmissionSummary): string {
  const votes = sub.votes;
  if (!votes) return '';
  const entries: [string, unknown][] = [
    ['❤', votes.heart], ['😄', votes.laugh], ['🎉', votes.hooray], ['😕', votes.confused],
    ['🚀', votes.rocket], ['👀', votes.eyes],
  ];
  return entries
    .filter(([, value]) => intOrZero(value) > 0)
    .map(([emoji, value]) => `${emoji} ${intOrZero(value)}`)
    .join(' · ');
}

function Pill({ tone, children }: { tone: string; children: ReactNode }) {
  return <span className={`owner-pill is-${tone}`}>{children}</span>;
}

// ---------------------------------------------------------------------------
// Confirm modal state
// ---------------------------------------------------------------------------

interface ConfirmRequest {
  title: string;
  lines: string[];
  confirmLabel: string;
  danger?: boolean;
  run: () => Promise<void>;
}

interface NoticeState {
  text: string;
  href?: string;
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export function OwnerPage() {
  const { data, index } = useAppData();
  const ownerMenu = useContextMenu();

  const [apiBase, setApiBase] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [remembered, setRemembered] = useState(false);
  const [tokenDraft, setTokenDraft] = useState('');
  const [rememberDraft, setRememberDraft] = useState(OWNER_REMEMBER_DEFAULT);
  const [showToken, setShowToken] = useState(false);
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);

  const [section, setSection] = useState<'submissions' | 'edits' | 'videos'>('submissions');
  const [tab, setTab] = useState<OwnerStatusTabKey>('review');
  const [queue, setQueue] = useState<OwnerQueueResponse | null>(null);
  const [stats, setStats] = useState<OwnerStatsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [videosNonce, setVideosNonce] = useState(0);

  const [revQueue, setRevQueue] = useState<OwnerRevisionQueueResponse | null>(null);
  const [revQueueLoading, setRevQueueLoading] = useState(false);
  const [revQueueError, setRevQueueError] = useState<string | null>(null);
  const [selectedRevId, setSelectedRevId] = useState<string | null>(null);
  const [revDetail, setRevDetail] = useState<OwnerRevisionDetailResponse | null>(null);
  const [revDetailLoading, setRevDetailLoading] = useState(false);
  const [revDetailError, setRevDetailError] = useState<string | null>(null);
  const [revDetailNonce, setRevDetailNonce] = useState(0);
  const [revNote, setRevNote] = useState('');
  const [revApproveNote, setRevApproveNote] = useState('');

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<OwnerSubmissionSummary | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailNonce, setDetailNonce] = useState(0);

  const [notice, setNotice] = useState<NoticeState | null>(null);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);

  const [approveTitle, setApproveTitle] = useState('');
  const [approveSlug, setApproveSlug] = useState('');
  const [approveNote, setApproveNote] = useState('');
  const [reviewerName, setReviewerName] = useState('');
  const [noteText, setNoteText] = useState('');
  const [mergeTarget, setMergeTarget] = useState('');

  const queueSeq = useRef(0);
  const detailSeq = useRef(0);
  const revQueueSeq = useRef(0);
  const revDetailSeq = useRef(0);

  // Resolve the public API config once, then restore any stored token.
  useEffect(() => {
    let cancelled = false;
    getIruApiConfig()
      .then((cfg) => {
        if (cancelled) return;
        setApiBase(cfg.apiBaseUrl);
        const stored = readStoredOwnerToken();
        if (stored) {
          setToken(stored.token);
          setRemembered(stored.remember);
          setRememberDraft(stored.remember);
        }
      })
      .catch(() => { if (!cancelled) setApiBase(''); });
    return () => { cancelled = true; };
  }, []);

  const lockConsole = useCallback((message?: string) => {
    clearStoredOwnerToken();
    setToken(null);
    setRemembered(false);
    setSection('submissions');
    setQueue(null);
    setStats(null);
    setDetail(null);
    setSelectedId(null);
    setDetailError(null);
    setError(null);
    setRevQueue(null);
    setRevQueueLoading(false);
    setRevQueueError(null);
    setRevDetail(null);
    setSelectedRevId(null);
    setRevDetailError(null);
    setRevNote('');
    setRevApproveNote('');
    setNotice(null);
    setActionError(null);
    setActionBusy(null);
    setConfirm(null);
    setUnlockError(message ?? null);
  }, []);

  const loadAll = useCallback(async (
    activeToken: string,
    activeTab: OwnerStatusTabKey,
    activeBase: string | null,
  ) => {
    if (!activeBase) return;
    const seq = ++queueSeq.current;
    setLoading(true);
    setError(null);
    const [statsRes, queueRes] = await Promise.all([
      fetchOwnerStats(activeBase, activeToken),
      fetchOwnerQueue(activeBase, activeToken, activeTab, { limit: 100 }),
    ]);
    if (seq !== queueSeq.current) return;
    setLoading(false);
    if (statsRes.ok) setStats(statsRes.data);
    if (queueRes.ok) setQueue(queueRes.data);
    const failure = !queueRes.ok ? queueRes : !statsRes.ok ? statsRes : null;
    if (failure) {
      if (failure.status === 401) {
        lockConsole('Token not accepted. Try again.');
        return;
      }
      setError(failure.message);
      return;
    }
    setError(null);
  }, [lockConsole]);

  const loadRevisionQueue = useCallback(async (activeToken: string, activeBase: string | null) => {
    if (!activeBase) return;
    const seq = ++revQueueSeq.current;
    setRevQueueLoading(true);
    setRevQueueError(null);
    const res = await fetchOwnerRevisionQueue(activeBase, activeToken, { limit: 100 });
    if (seq !== revQueueSeq.current) return;
    setRevQueueLoading(false);
    if (res.ok) {
      setRevQueue(res.data);
      setRevQueueError(null);
    } else if (res.status === 401) {
      lockConsole('Token not accepted. Try again.');
    } else {
      setRevQueueError(res.message);
    }
  }, [lockConsole]);

  useEffect(() => {
    if (!apiBase || !token) return;
    void loadAll(token, tab, apiBase);
    void loadRevisionQueue(token, apiBase);
  }, [apiBase, token, tab, loadAll, loadRevisionQueue]);

  // Keep a valid pending-edit selection (default to first row; drop rows that left the queue).
  useEffect(() => {
    if (!revQueue) return;
    const rows = Array.isArray(revQueue.revisions) ? revQueue.revisions : [];
    setSelectedRevId((prev) => nextOwnerRevisionSelection(rows, prev));
  }, [revQueue]);

  // Clear stale revision detail when the selected revision changes.
  useEffect(() => {
    setRevDetail((prev) => (prev && prev.revision.id === selectedRevId ? prev : null));
  }, [selectedRevId]);

  // Load the selected revision detail + diff source (only while the Pending edits section is open).
  useEffect(() => {
    if (!apiBase || !token || !selectedRevId || section !== 'edits') {
      if (!selectedRevId) setRevDetail(null);
      setRevDetailLoading(false);
      return;
    }
    const seq = ++revDetailSeq.current;
    setRevDetailLoading(true);
    setRevDetailError(null);
    fetchOwnerRevision(apiBase, token, selectedRevId)
      .then((res) => {
        if (seq !== revDetailSeq.current) return;
        setRevDetailLoading(false);
        if (res.ok) {
          setRevDetail(res.data);
          setRevNote('');
          setRevApproveNote('');
          setActionError(null);
        } else if (res.status === 401) {
          lockConsole('Token not accepted. Try again.');
        } else {
          setRevDetail(null);
          setRevDetailError(res.message);
        }
      })
      .catch(() => {
        if (seq !== revDetailSeq.current) return;
        setRevDetailLoading(false);
        setRevDetailError('Could not load this revision. Try refreshing.');
      });
  }, [apiBase, token, selectedRevId, revDetailNonce, section, lockConsole]);

  // Keep a valid queue selection (auto-select first row, clear selection when empty).
  useEffect(() => {
    if (!queue) return;
    const rows = Array.isArray(queue.submissions) ? queue.submissions : [];
    setSelectedId((prev) => {
      if (prev && rows.some((row) => row.id === prev)) return prev;
      return rows.length > 0 ? rows[0].id : null;
    });
  }, [queue]);

  // Clear stale detail immediately when the selection changes.
  useEffect(() => {
    setDetail((prev) => (prev && prev.id === selectedId ? prev : null));
  }, [selectedId]);

  // Load the selected submission detail + reset action forms.
  useEffect(() => {
    if (!apiBase || !token || !selectedId) {
      setDetail(null);
      setDetailLoading(false);
      setDetailError(null);
      return;
    }
    const seq = ++detailSeq.current;
    setDetailLoading(true);
    setDetailError(null);
    fetchOwnerSubmission(apiBase, token, selectedId)
      .then((res) => {
        if (seq !== detailSeq.current) return;
        setDetailLoading(false);
        if (res.ok) {
          const sub = res.data.submission;
          setDetail(sub);
          setApproveTitle(submissionTitle(sub));
          setApproveSlug(str(sub.slug));
          setApproveNote('');
          setNoteText('');
          setMergeTarget('');
          setActionError(null);
        } else if (res.status === 401) {
          lockConsole('Token not accepted. Try again.');
        } else {
          setDetail(null);
          setDetailError(res.message);
        }
      })
      .catch(() => {
        if (seq !== detailSeq.current) return;
        setDetailLoading(false);
        setDetailError('Could not load this submission. Try refreshing.');
      });
  }, [apiBase, token, selectedId, detailNonce, lockConsole]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const onUnlock = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!apiBase || unlockBusy) return;
    setUnlockError(null);
    const normalized = normalizeOwnerToken(tokenDraft);
    if (!normalized) {
      setUnlockError('Enter a valid admin token.');
      return;
    }
    setUnlockBusy(true);
    const check = await fetchOwnerStats(apiBase, normalized);
    setUnlockBusy(false);
    if (!check.ok) {
      setUnlockError(check.message);
      return;
    }
    const stored = storeOwnerToken(normalized, rememberDraft);
    setRemembered(stored ? rememberDraft : false);
    setToken(normalized);
    setTokenDraft('');
    setUnlockError(null);
  };

  const counts: Partial<OwnerAdminCounts> | null = queue?.counts ?? stats?.counts ?? null;

  const runMutation = async (
    label: string,
    task: () => Promise<OwnerApiResult<unknown>>,
    onSuccess?: (data: unknown) => void,
  ) => {
    if (!token || !apiBase || actionBusy) return;
    setActionBusy(label);
    setActionError(null);
    setNotice(null);
    const res = await task();
    if (res.ok) {
      // Owner mutations change public status lists/details: drop local caches so the
      // Shared builds / submission pages pick up the new state immediately.
      invalidateAtlasPendingCache();
      if (selectedId) invalidateAtlasSubmissionCache(selectedId);
      onSuccess?.(res.data);
      await loadAll(token, tab, apiBase);
      setDetailNonce((n) => n + 1);
    } else if (res.status === 401) {
      lockConsole('Token not accepted. Try again.');
      return;
    } else {
      const fieldText = res.fieldErrors
        ? Object.entries(res.fieldErrors).map(([key, value]) => `${key}: ${value}`).join(' · ')
        : '';
      setActionError(fieldText ? `${res.message} (${fieldText})` : res.message);
    }
    setActionBusy(null);
  };

  const onApprove = () => {
    if (!detail || !token || !apiBase || actionBusy) return;
    setActionError(null);
    const originalTitle = submissionTitle(detail);
    const built = buildOwnerApprovePatch({
      originalTitle,
      title: approveTitle,
      slug: approveSlug,
      note: approveNote,
      reviewer: reviewerName,
    });
    if (!built.ok) {
      setActionError(Object.values(built.errors).join(' '));
      return;
    }
    const titlePreview = approveTitle.trim() || originalTitle;
    const slugLine = approveSlug.trim()
      ? `Custom slug: ${approveSlug.trim()}`
      : `Auto slug: ${built.suggestedSlug}`;
    const alreadyApproved = detail.status === 'approved';
    setConfirm({
      title: alreadyApproved ? 'Save changes & republish?' : 'Approve & publish this build?',
      lines: [
        `Publishes “${titlePreview}” to Shared builds immediately.`,
        slugLine,
      ],
      confirmLabel: alreadyApproved ? 'Save & republish' : 'Approve & publish',
      danger: false,
      run: () => runMutation(
        'approve',
        () => patchOwnerSubmission(apiBase, token, detail.id, built.patch),
        (data) => {
          const sub = isRecord(data) && isRecord(data.submission)
            ? (data.submission as unknown as OwnerSubmissionSummary)
            : null;
          const slug = str(sub?.slug);
          if (slug) invalidateAtlasSubmissionCache(slug);
          setNotice({
            text: `Published “${submissionTitle(sub) || titlePreview}” to Shared builds.`,
            ...(slug ? { href: `#/shared/${encodeURIComponent(slug)}` } : {}),
          });
        },
      ),
    });
  };

  const onReviewDecision = (status: 'declined' | 'needs_changes') => {
    if (!detail || !token || !apiBase || actionBusy) return;
    setActionError(null);
    const built = buildOwnerReviewNotePatch(status, { note: noteText, reviewer: reviewerName });
    if (!built.ok) {
      setActionError(Object.values(built.errors).join(' '));
      return;
    }
    const title = submissionTitle(detail);
    const isDecline = status === 'declined';
    setConfirm({
      title: isDecline ? 'Decline this submission?' : 'Request changes to this submission?',
      lines: [
        isDecline ? `Declines “${title}”.` : `Marks “${title}” as needs changes.`,
        'Leaves the In review queue; the submitter sees your note.',
      ],
      confirmLabel: isDecline ? 'Decline' : 'Request changes',
      danger: isDecline,
      run: () => runMutation(
        status,
        () => patchOwnerSubmission(apiBase, token, detail.id, built.patch),
        () => {
          setNotice({
            text: isDecline ? `Declined “${title}”.` : `Changes requested for “${title}”.`,
          });
        },
      ),
    });
  };

  const onDelete = () => {
    if (!detail || !token || !apiBase || actionBusy) return;
    setActionError(null);
    const title = submissionTitle(detail);
    setConfirm({
      title: 'Delete this submission permanently?',
      lines: [
        `Deletes “${title}” (${detail.id}) plus its votes and reactions.`,
        'Cannot be undone.',
      ],
      confirmLabel: 'Delete permanently',
      danger: true,
      run: () => runMutation(
        'delete',
        () => deleteOwnerSubmission(apiBase, token, detail.id),
        () => { setNotice({ text: `Deleted “${title}”.` }); },
      ),
    });
  };

  const onMerge = () => {
    if (!detail || !token || !apiBase || actionBusy) return;
    setActionError(null);
    const target = mergeTarget.trim();
    if (!target) {
      setActionError('Enter a target id or slug.');
      return;
    }
    if (!isValidOwnerSubmissionId(target)) {
      setActionError('Invalid target id or slug.');
      return;
    }
    if (target === detail.id) {
      setActionError('Target must be a different submission.');
      return;
    }
    const title = submissionTitle(detail);
    setConfirm({
      title: 'Merge this duplicate?',
      lines: [
        `Removes “${title}” (${detail.id})`,
        `Moves votes and reactions to ${target}. Cannot be undone.`,
      ],
      confirmLabel: 'Merge duplicate',
      danger: true,
      run: () => runMutation(
        'merge',
        () => mergeOwnerSubmission(apiBase, token, detail.id, target),
        () => { setNotice({ text: `Merged “${title}” into ${target}.` }); },
      ),
    });
  };

  const onRebuildCache = () => {
    if (!token || !apiBase || actionBusy) return;
    setConfirm({
      title: 'Rebuild API cache?',
      lines: ['Rebuilds the pending and approved list caches.'],
      confirmLabel: 'Rebuild cache',
      danger: false,
      run: () => runMutation(
        'rebuild-cache',
        () => rebuildOwnerCache(apiBase, token),
        (data) => {
          const info = isRecord(data) ? data : {};
          const sizes = isRecord(info.sizes) ? info.sizes : {};
          setNotice({
            text: `Cache rebuilt (pending ${intOrZero(sizes.pending)}, approved ${intOrZero(sizes.approved)}).`,
          });
        },
      ),
    });
  };

  const refreshAll = () => {
    if (!apiBase || !token) return;
    void loadAll(token, tab, apiBase);
    void loadRevisionQueue(token, apiBase);
    setVideosNonce((n) => n + 1);
    if (selectedId) setDetailNonce((n) => n + 1);
    if (selectedRevId) setRevDetailNonce((n) => n + 1);
  };

  const runRevisionDecision = async (
    label: string,
    revId: string,
    decision: 'approved' | 'needs_changes' | 'declined',
    input: { note?: string; reviewer?: string },
  ) => {
    if (!token || !apiBase || actionBusy) return;
    const built = buildOwnerRevisionPatch(decision, input);
    if (!built.ok) {
      setActionError(Object.values(built.errors).join(' '));
      return;
    }
    setActionBusy(label);
    setActionError(null);
    setNotice(null);
    const targetRev = (revDetail && revDetail.revision.id === revId ? revDetail.revision : null)
      ?? revQueue?.revisions.find((row) => row.id === revId)
      ?? null;
    const liveSub = revDetail && revDetail.revision.id === revId ? revDetail.submission : targetRev?.submission ?? null;
    const revNumber = targetRev ? targetRev.revisionNumber : null;
    const title = str(targetRev?.title) || submissionTitle(liveSub) || '(untitled)';
    const res = await patchOwnerRevision(apiBase, token, revId, built.patch);
    if (res.ok) {
      invalidateAtlasPendingCache();
      const returnedSub = res.data.submission ?? null;
      const slug = str(returnedSub?.slug) || str(liveSub?.slug);
      if (returnedSub?.id) invalidateAtlasSubmissionCache(returnedSub.id);
      if (targetRev?.submissionId) invalidateAtlasSubmissionCache(targetRev.submissionId);
      if (slug) invalidateAtlasSubmissionCache(slug);
      if (decision === 'approved') {
        setNotice({
          text: res.data.published
            ? `Approved revision${revNumber != null ? ` v${revNumber}` : ''} — live build updated in place${slug ? ` (${slug})` : ''}. Same id, slug and votes.`
            : `Approved revision${revNumber != null ? ` v${revNumber}` : ''}.`,
          ...(slug ? { href: `#/shared/${encodeURIComponent(slug)}` } : {}),
        });
      } else if (decision === 'needs_changes') {
        setNotice({ text: `Requested changes on revision${revNumber != null ? ` v${revNumber}` : ''} “${title}” — live build unchanged.` });
      } else {
        setNotice({ text: `Declined revision${revNumber != null ? ` v${revNumber}` : ''} “${title}” — live build unchanged.` });
      }
      setRevNote('');
      setRevApproveNote('');
      await Promise.all([loadRevisionQueue(token, apiBase), loadAll(token, tab, apiBase)]);
      setRevDetailNonce((n) => n + 1);
    } else if (res.status === 401) {
      lockConsole('Token not accepted. Try again.');
      return;
    } else {
      setActionError(res.message);
      if (res.error === 'revision_not_open' || res.error === 'duplicate_build_hash') {
        void loadRevisionQueue(token, apiBase);
        setRevDetailNonce((n) => n + 1);
      }
    }
    setActionBusy(null);
  };

  const onApproveRevision = () => {
    if (!revDetail || !token || !apiBase || actionBusy) return;
    setActionError(null);
    const rev = revDetail.revision;
    const live = revDetail.submission;
    if (!isOpenOwnerRevisionStatus(rev.status)) {
      setActionError('This revision is no longer open for review.');
      return;
    }
    const built = buildOwnerRevisionPatch('approved', { note: revApproveNote, reviewer: reviewerName });
    if (!built.ok) {
      setActionError(Object.values(built.errors).join(' '));
      return;
    }
    const title = str(rev.title) || submissionTitle(live);
    const slug = str(live.slug);
    const noteForRun = revApproveNote;
    setConfirm({
      title: 'Approve this revision?',
      lines: [
        `Revision v${rev.revisionNumber} (“${title}”) replaces the live build in place.`,
        slug ? `Keeps the submission id, slug (${slug}) and votes.` : 'Keeps the submission id; a slug is generated on first publish.',
      ],
      confirmLabel: 'Approve revision',
      danger: false,
      run: () => runRevisionDecision('rev-approve', rev.id, 'approved', { note: noteForRun, reviewer: reviewerName }),
    });
  };

  const onRevisionDecision = (decision: 'needs_changes' | 'declined') => {
    if (!revDetail || !token || !apiBase || actionBusy) return;
    setActionError(null);
    const rev = revDetail.revision;
    if (!isOpenOwnerRevisionStatus(rev.status)) {
      setActionError('This revision is no longer open for review.');
      return;
    }
    const built = buildOwnerRevisionPatch(decision, { note: revNote, reviewer: reviewerName });
    if (!built.ok) {
      setActionError(Object.values(built.errors).join(' '));
      return;
    }
    const title = str(rev.title) || submissionTitle(revDetail.submission);
    const isDecline = decision === 'declined';
    const noteForRun = revNote;
    setConfirm({
      title: isDecline ? 'Decline this revision?' : 'Request changes on this revision?',
      lines: [
        `${isDecline ? 'Declines' : 'Requests changes on'} revision v${rev.revisionNumber} (“${title}”).`,
        'Live build, votes and public feeds stay unchanged; the submitter sees your note.',
      ],
      confirmLabel: isDecline ? 'Decline revision' : 'Request changes',
      danger: isDecline,
      run: () => runRevisionDecision(decision, rev.id, decision, { note: noteForRun, reviewer: reviewerName }),
    });
  };

  const copyOwnerValue = (value: string, label: string) => {
    void copyTextToClipboard(value).then((ok) => {
      setNotice({ text: ok ? `Copied ${label}.` : 'Clipboard blocked — copy manually.' });
    });
  };

  const ownerCtx = useContextMenuDelegation(ownerMenu, (target, container) => {
    if (target.closest('input,textarea,select,label')) return null;
    const revCard = target.closest<HTMLElement>('.owner-rev-card[data-revision-id]');
    if (revCard && container.contains(revCard)) {
      const rev = (revQueue?.revisions ?? []).find((row) => row.id === revCard.dataset.revisionId);
      if (rev) {
        const title = str(rev.title) || submissionTitle(rev.submission);
        return {
          label: `Pending edit actions: ${title}`,
          anchor: revCard,
          items: [
            menuItem('rev-card-open', 'Open pending edit', () => setSelectedRevId(rev.id)),
            menuSeparator('rev-card-sep'),
            menuItem('rev-card-copy-id', 'Copy revision ID', () => copyOwnerValue(rev.id, 'revision ID')),
            menuItem('rev-card-copy-title', 'Copy title', () => copyOwnerValue(title, 'title')),
          ],
        };
      }
    }
    const queueCard = target.closest<HTMLElement>('.owner-queue-card[data-owner-submission-id]');
    if (queueCard && container.contains(queueCard)) {
      const sub = (queue?.submissions ?? []).find((row) => row.id === queueCard.dataset.ownerSubmissionId);
      if (sub) {
        const title = submissionTitle(sub);
        const slug = str(sub.slug);
        const items: ContextMenuEntry[] = [
          menuItem('queue-card-open', 'Open for review', () => setSelectedId(sub.id)),
          menuSeparator('queue-card-sep'),
          menuItem('queue-card-copy-id', 'Copy submission ID', () => copyOwnerValue(sub.id, 'submission ID')),
          menuItem('queue-card-copy-title', 'Copy title', () => copyOwnerValue(title, 'title')),
        ];
        if (slug) items.push(menuItem('queue-card-copy-slug', 'Copy slug', () => copyOwnerValue(slug, 'slug')));
        return { label: `Submission actions: ${title}`, anchor: queueCard, items };
      }
    }
    const revDetailEl = target.closest<HTMLElement>('.owner-rev-detail');
    if (revDetailEl && container.contains(revDetailEl) && revDetail) {
      const busy = Boolean(actionBusy);
      const title = str(revDetail.revision.title) || submissionTitle(revDetail.submission);
      const open = isOpenOwnerRevisionStatus(str(revDetail.revision.status) || 'pending');
      const liveSlug = str(revDetail.submission.slug);
      const items: ContextMenuEntry[] = [
        menuItem('rev-detail-copy-rev-id', 'Copy revision ID', () => copyOwnerValue(revDetail.revision.id, 'revision ID')),
        menuItem('rev-detail-copy-live-id', 'Copy live submission ID', () => copyOwnerValue(revDetail.submission.id, 'live submission ID')),
        menuItem('rev-detail-copy-title', 'Copy title', () => copyOwnerValue(title, 'title')),
      ];
      if (liveSlug) items.push(menuItem('rev-detail-copy-slug', 'Copy slug', () => copyOwnerValue(liveSlug, 'slug')));
      items.push(menuSeparator('rev-detail-sep-1'));
      items.push(menuItem('rev-detail-approve', 'Approve revision', onApproveRevision, { disabled: busy || !open }));
      items.push(menuItem('rev-detail-changes', 'Request changes', () => onRevisionDecision('needs_changes'), { disabled: busy || !open }));
      items.push(menuItem('rev-detail-decline', 'Decline revision', () => onRevisionDecision('declined'), { disabled: busy || !open, danger: true }));
      return { label: `Pending edit actions: ${title}`, anchor: revDetailEl, items };
    }
    const detailEl = target.closest<HTMLElement>('.owner-detail');
    if (detailEl && container.contains(detailEl) && detail) {
      const busy = Boolean(actionBusy);
      const title = submissionTitle(detail);
      const slug = str(detail.slug);
      const items: ContextMenuEntry[] = [
        menuItem('detail-copy-id', 'Copy submission ID', () => copyOwnerValue(detail.id, 'submission ID')),
        menuItem('detail-copy-title', 'Copy title', () => copyOwnerValue(title, 'title')),
      ];
      if (slug) items.push(menuItem('detail-copy-slug', 'Copy slug', () => copyOwnerValue(slug, 'slug')));
      items.push(menuItem('detail-copy-json', 'Copy raw JSON', () => copyOwnerValue(JSON.stringify(detail, null, 2), 'raw JSON')));
      items.push(menuSeparator('detail-sep-1'));
      items.push(menuItem(
        'detail-approve',
        detail.status === 'approved' ? 'Save changes & republish' : 'Approve & publish',
        onApprove,
        { disabled: busy },
      ));
      items.push(menuItem('detail-changes', 'Request changes', () => onReviewDecision('needs_changes'), { disabled: busy }));
      items.push(menuItem('detail-decline', 'Decline', () => onReviewDecision('declined'), { disabled: busy, danger: true }));
      items.push(menuSeparator('detail-sep-2'));
      items.push(menuItem('detail-merge', 'Merge duplicate', onMerge, { disabled: busy, danger: true }));
      items.push(menuItem('detail-delete', 'Delete submission', onDelete, { disabled: busy, danger: true }));
      return { label: `Submission actions: ${title}`, anchor: detailEl, items };
    }
    return null;
  });

  const statsCells = useMemo(() => {
    const c = counts ?? {};
    const reviewCount = typeof c.review === 'number' ? c.review : intOrZero(c.pending) + intOrZero(c.in_review);
    return [
      { label: 'In review', value: counts ? formatNumber(reviewCount) : '—' },
      { label: 'Pending', value: counts ? formatNumber(intOrZero(c.pending)) : '—' },
      { label: 'Held', value: counts ? formatNumber(intOrZero(c.held)) : '—' },
      { label: 'Needs changes', value: counts ? formatNumber(intOrZero(c.needs_changes)) : '—' },
      { label: 'Approved', value: counts ? formatNumber(intOrZero(c.approved)) : '—' },
      { label: 'Declined', value: counts ? formatNumber(intOrZero(c.declined)) : '—' },
      { label: 'Total', value: counts ? formatNumber(intOrZero(c.all)) : '—' },
      { label: 'Votes', value: stats ? formatNumber(stats.votes ?? 0) : '—' },
      { label: 'Reactions', value: stats ? formatNumber(stats.reactions ?? 0) : '—' },
    ];
  }, [counts, stats]);

  const revDiff = useMemo<RevisionDiff | null>(() => {
    if (!revDetail) return null;
    return diffSubmissionRevision(
      revDetail.submission as unknown as DiffSourceInput,
      revDetail.revision as unknown as DiffSourceInput,
      { index, data },
    );
  }, [revDetail, index, data]);

  // ---- Config / unlock states ------------------------------------------------

  if (apiBase === null) {
    return (
      <div className="owner-page">
        <div className="page-wrap owner-wrap">
          <div className="owner-state-card obs-panel" role="status">
            <Clock3 size={18} aria-hidden="true" />
            <div>
              <strong>Opening owner console…</strong>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!apiBase) {
    return (
      <div className="owner-page">
        <div className="page-wrap owner-wrap">
          <nav className="owner-crumb" aria-label="Breadcrumb">
            <Link to="/" className="shared-back-link"><ArrowLeft size={13} aria-hidden="true" /> Back to Atlas</Link>
          </nav>
          <section className="obs-panel owner-unlock" role="alert">
            <span className="owner-unlock-mark" aria-hidden="true"><AlertTriangle size={20} /></span>
            <h1>Owner console is offline</h1>
            <p>Owner tools are unavailable on this build.</p>
            <Link to="/" className="btn btn-primary">Back to Atlas</Link>
          </section>
        </div>
      </div>
    );
  }

  if (!token) {
    return (
      <div className="owner-page">
        <div className="page-wrap owner-wrap">
          <nav className="owner-crumb" aria-label="Breadcrumb">
            <Link to="/" className="shared-back-link"><ArrowLeft size={13} aria-hidden="true" /> Back to Atlas</Link>
          </nav>
          <section className="obs-panel owner-unlock" aria-labelledby="owner-unlock-title">
            <span className="owner-unlock-mark" aria-hidden="true"><ShieldCheck size={20} /></span>
            <div className="eyebrow">Owner access</div>
            <h1 id="owner-unlock-title">Owner console</h1>
            <p className="owner-unlock-lede">Review and publish community builds.</p>
            <form className="owner-unlock-form" onSubmit={(event) => void onUnlock(event)}>
              <label className="owner-field" htmlFor="owner-token-input">
                <span className="owner-field-label">Admin token</span>
                <span className="owner-token-row">
                  <input
                    id="owner-token-input"
                    className="input"
                    type={showToken ? 'text' : 'password'}
                    value={tokenDraft}
                    onChange={(event) => setTokenDraft(event.target.value)}
                    autoComplete="current-password"
                    spellCheck={false}
                    placeholder="Enter admin token"
                    maxLength={512}
                    disabled={unlockBusy}
                  />
                  <button
                    type="button"
                    className="btn btn-secondary owner-token-toggle"
                    onClick={() => setShowToken((value) => !value)}
                    aria-label={showToken ? 'Hide token' : 'Show token'}
                  >
                    {showToken ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
                  </button>
                </span>
              </label>
              <label className="owner-check" htmlFor="owner-remember-input">
                <input
                  id="owner-remember-input"
                  type="checkbox"
                  checked={rememberDraft}
                  onChange={(event) => setRememberDraft(event.target.checked)}
                  disabled={unlockBusy}
                />
                <span>
                  Remember on this browser
                  <span className="owner-dim"> — session only otherwise</span>
                </span>
              </label>
              {unlockError && (
                <p className="owner-error" role="alert">
                  <AlertTriangle size={13} aria-hidden="true" /> {unlockError}
                </p>
              )}
              <div className="owner-unlock-actions">
                <button type="submit" className="btn btn-primary btn-lg" disabled={unlockBusy}>
                  {unlockBusy ? 'Checking…' : 'Unlock'}
                </button>
                <Link to="/" className="btn btn-ghost">Cancel</Link>
              </div>
            </form>
          </section>
        </div>
      </div>
    );
  }

  // ---- Console render helpers ------------------------------------------------

  const renderParty = (sub: OwnerSubmissionSummary, compact: boolean) => {
    const build = isRecord(sub.build) ? sub.build : null;
    const rawParty = build && Array.isArray(build.party) ? build.party.filter(isRecord) : [];
    const previewParty = Array.isArray(sub.preview?.party) ? sub.preview!.party! : [];
    const slots: { slot: number; creatureId: string | null; fusionId: string | null }[] = [];
    if (rawParty.length > 0) {
      rawParty.slice(0, 6).forEach((slot, i) => {
        slots.push({
          slot: i + 1,
          creatureId: str(slot.creatureId) || null,
          fusionId: str(slot.fusionId) || null,
        });
      });
    } else if (previewParty.length > 0) {
      previewParty.slice(0, 6).forEach((slot, i) => {
        slots.push({
          slot: i + 1,
          creatureId: str(slot?.creatureId) || null,
          fusionId: str(slot?.fusionId) || null,
        });
      });
    }
    const filled = slots.filter((slot) => slot.creatureId);
    if (filled.length === 0) return <span className="owner-dim">No party preview</span>;
    return (
      <ul className={`owner-party${compact ? ' is-compact' : ''}`}>
        {filled.map((slot) => {
          const creature = slot.creatureId ? index.creatureById.get(slot.creatureId) : null;
          const fusion = slot.fusionId ? index.creatureById.get(slot.fusionId) : null;
          const name = creature?.name ?? slot.creatureId ?? 'Unknown creature';
          return (
            <li key={slot.slot} className="owner-party-slot">
              <CreatureSprite name={name} sprite={creature?.sprite ?? null} klass={creature?.klass ?? null} size="xs" />
              <span className="owner-party-name">
                {name}
                {fusion ? <span className="owner-dim"> + {fusion.name}</span> : null}
              </span>
            </li>
          );
        })}
      </ul>
    );
  };

  const renderQueueCard = (sub: OwnerSubmissionSummary) => {
    const selected = sub.id === selectedId;
    const title = submissionTitle(sub);
    const credit = submissionCredit(sub);
    const era = submissionEra(sub);
    const rd = submissionRd(sub);
    const status = str(sub.status) || 'pending';
    const meta = isRecord(sub.meta) ? sub.meta : {};
    const summary = firstString(sub.summary, meta.summary, sub.preview?.summary, sub.preview?.description);
    const specName = firstString(sub.preview?.specName, meta.specName);
    const reasons = Array.isArray(sub.filterReasonCodes)
      ? sub.filterReasonCodes.filter((code): code is string => typeof code === 'string' && code.length > 0)
      : [];
    const reactions = reactionChipsText(sub);
    const createdIso = firstString(sub.createdAt, sub.updatedAt);
    return (
      <li key={sub.id} className="owner-queue-entry">
        <button
          type="button"
          className={`owner-queue-card${selected ? ' is-selected' : ''}`}
          onClick={() => setSelectedId(sub.id)}
          aria-pressed={selected}
          data-owner-submission-id={sub.id}
        >
          <span className="owner-card-top">
            <span className="owner-card-title">{title}</span>
            <span className="owner-card-pills">
              {sub.held ? <Pill tone="red">HELD</Pill> : null}
              <Pill tone={statusTone(status, sub.held)}>{ownerStatusLabel(status)}</Pill>
            </span>
          </span>
          <span className="owner-card-meta">
            <span>by {credit}</span>
            {specName ? <span>{specName}</span> : null}
            {era ? <span>{era}</span> : null}
            {rd != null ? <span>RD {rd}</span> : null}
            {str(sub.slug) ? <span className="owner-mono">{sub.slug}</span> : null}
            {typeof sub.revisionNumber === 'number' && sub.revisionNumber > 1 ? <span>rev {sub.revisionNumber}</span> : null}
          </span>
          {summary ? <span className="owner-card-summary">{summary}</span> : null}
          <span className="owner-card-party">{renderParty(sub, true)}</span>
          {reasons.length > 0 ? (
            <span className="owner-card-reasons">
              <span className="owner-admin-label">ADMIN · filter</span>
              {reasons.slice(0, 4).map((code) => <span key={code} className="owner-chip is-reason">{code}</span>)}
              {reasons.length > 4 ? <span className="owner-chip">+{reasons.length - 4}</span> : null}
            </span>
          ) : null}
          <span className="owner-card-foot">
            <span className="owner-mono">{voteSummaryText(sub)}</span>
            {reactions ? <span className="owner-mono owner-dim">{reactions}</span> : null}
            <span className="owner-card-date">
              <Clock3 size={11} aria-hidden="true" /> {relativeTime(createdIso)}
              <span className="sr-only"> — created {formatDateTime(createdIso)}</span>
            </span>
          </span>
        </button>
      </li>
    );
  };

  const currentStatus = detail ? str(detail.status) : '';
  const isApproved = currentStatus === 'approved';
  const suggestedSlug = suggestOwnerSlug(approveTitle.trim() || (detail ? submissionTitle(detail) : 'shared-build'));

  const renderDetail = () => {
    if (!selectedId) {
      return (
        <div className="owner-state-card obs-panel" role="status">
          <ShieldCheck size={18} aria-hidden="true" />
          <div>
            <strong>Nothing selected</strong>
            <p>Select a submission to review.</p>
          </div>
        </div>
      );
    }
    if (detailLoading && !detail) {
      return (
        <div className="owner-state-card obs-panel" role="status">
          <Clock3 size={18} aria-hidden="true" />
          <div><strong>Loading submission…</strong></div>
        </div>
      );
    }
    if (detailError && !detail) {
      return (
        <div className="owner-state-card obs-panel is-error" role="alert">
          <AlertTriangle size={18} aria-hidden="true" />
          <div>
            <strong>Could not load this submission</strong>
            <p>{detailError}</p>
            <div className="owner-state-actions">
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setDetailNonce((n) => n + 1)}>Retry</button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={refreshAll}>Refresh queue</button>
            </div>
          </div>
        </div>
      );
    }
    if (!detail) {
      return (
        <div className="owner-state-card obs-panel" role="status">
          <ShieldCheck size={18} aria-hidden="true" />
          <div><strong>Submission unavailable</strong><p>Refresh the queue.</p></div>
        </div>
      );
    }

    const meta = isRecord(detail.meta) ? detail.meta : {};
    const build = isRecord(detail.build) ? detail.build : null;
    const preview = isRecord(detail.preview) ? detail.preview : {};
    const commentary = isRecord(preview.commentary) ? preview.commentary : {};
    const title = submissionTitle(detail);
    const credit = submissionCredit(detail);
    const era = submissionEra(detail);
    const rd = submissionRd(detail);
    const tags = (Array.isArray(meta.tags) ? meta.tags : Array.isArray(preview.tags) ? preview.tags : [])
      .filter((tag): tag is string => typeof tag === 'string' && tag.trim().length > 0);
    const summary = firstString(meta.summary, detail.summary, preview.summary, preview.description);
    const strategy = firstString(meta.strategy, detail.strategy, preview.strategy);
    const buildNotes = str(build?.notes);
    const reasons = Array.isArray(detail.filterReasonCodes)
      ? detail.filterReasonCodes.filter((code): code is string => typeof code === 'string' && code.length > 0)
      : [];
    const specId = str(build?.specializationId);
    const specName = (specId ? index.specById.get(specId)?.name : '') || firstString(preview.specName, meta.specName);
    const commentaryRows: { key: string; label: string; text: string }[] = [];
    for (const field of COMMENTARY_FIELDS) {
      const direct = str(meta[field.key]);
      const fromPreview = commentary[field.key];
      let text = direct;
      if (!text && typeof fromPreview === 'string') text = fromPreview.trim();
      if (!text && Array.isArray(fromPreview)) {
        text = fromPreview.filter((line): line is string => typeof line === 'string' && line.trim().length > 0).join('\n').trim();
      }
      if (text) commentaryRows.push({ key: field.key, label: field.label, text });
    }
    const warningsRaw = Array.isArray(meta.contentWarnings)
      ? meta.contentWarnings
      : Array.isArray(commentary.contentWarnings) ? commentary.contentWarnings : [];
    const warnings = warningsRaw.filter((line): line is string => typeof line === 'string' && line.trim().length > 0);
    const reactions = reactionChipsText(detail);
    const reviewHistory = Array.isArray(detail.revisionHistory) ? detail.revisionHistory : [];
    const slug = str(detail.slug);
    const busy = Boolean(actionBusy);

    return (
      <div className="owner-detail">
        <section className="obs-panel owner-detail-head" aria-label="Submission header">
          <div className="owner-detail-title-row">
            <div>
              <div className="eyebrow">Submission review</div>
              <h2 className="owner-detail-title">{title}</h2>
            </div>
            <div className="owner-detail-pills">
              {detail.held ? <Pill tone="red">HELD</Pill> : null}
              <Pill tone={statusTone(currentStatus, detail.held)}>{ownerStatusLabel(currentStatus)}</Pill>
              {typeof detail.revisionNumber === 'number' && detail.revisionNumber > 1
                ? <Pill tone="neutral">rev {detail.revisionNumber}</Pill>
                : null}
            </div>
          </div>
          <div className="owner-detail-idline owner-mono">
            id: {detail.id}
            {slug ? ` · slug: ${slug}` : ' · slug: generated on publish'}
            {detail.buildHash ? ` · build ${detail.buildHash.slice(0, 16)}…` : ''}
          </div>
          <dl className="owner-facts">
            <div><dt>Author</dt><dd>{credit}</dd></div>
            <div><dt>Specialization</dt><dd>{specName || 'Any specialization'}</dd></div>
            <div><dt>Era</dt><dd>{era || '—'}</dd></div>
            <div><dt>Realm depth</dt><dd>{rd != null ? `RD ${rd}` : '—'}</dd></div>
            <div><dt>Created</dt><dd>{formatDateTime(detail.createdAt)}</dd></div>
            <div><dt>Updated</dt><dd>{formatDateTime(detail.updatedAt)}</dd></div>
            <div><dt>Reviewed</dt><dd>{formatDateTime(detail.reviewedAt)}</dd></div>
            <div><dt>Approved</dt><dd>{formatDateTime(detail.approvedAt)}</dd></div>
            {detail.supersedes ? <div><dt>Supersedes</dt><dd className="owner-mono">{detail.supersedes}</dd></div> : null}
          </dl>
          {tags.length > 0 ? (
            <div className="owner-chips">
              {tags.map((tag) => <span key={tag} className="owner-chip">{tag}</span>)}
            </div>
          ) : null}
          {detail.reviewerNote ? (
            <div className="owner-reviewer-note">
              <span className="owner-admin-label">Reviewer note{detail.reviewer ? ` · ${detail.reviewer}` : ''}</span>
              <p>{detail.reviewerNote}</p>
            </div>
          ) : null}
        </section>

        <section className="obs-panel owner-admin-box" aria-label="Admin-only signals">
          <div className="owner-section-head">
            <Pill tone="admin">ADMIN ONLY</Pill>
          </div>
          <dl className="owner-facts">
            <div><dt>Held for review</dt><dd>{detail.held ? 'Yes · held' : 'No'}</dd></div>
            <div><dt>Filter reason codes</dt><dd>
              {reasons.length > 0
                ? <span className="owner-chips">{reasons.map((code) => <span key={code} className="owner-chip is-reason">{code}</span>)}</span>
                : 'None'}
            </dd></div>
            <div><dt>Votes (backend)</dt><dd className="owner-mono">{voteSummaryText(detail)}{reactions ? ` · ${reactions}` : ''}</dd></div>
            <div><dt>Reviewer</dt><dd>{detail.reviewer || '—'}</dd></div>
            <div><dt>Stored reviewer note</dt><dd>{detail.reviewerNote || '—'}</dd></div>
            <div><dt>Build hash</dt><dd className="owner-mono owner-break">{detail.buildHash || '—'}</dd></div>
          </dl>
        </section>

        <section className="obs-panel owner-detail-card" aria-label="Public submission fields">
          <h3>Submission content</h3>
          <div className="owner-text-blocks">
            {summary ? <div className="owner-text-block"><span className="owner-block-label">Summary</span><p>{summary}</p></div> : null}
            {strategy ? <div className="owner-text-block"><span className="owner-block-label">Strategy &amp; game plan</span><p>{strategy}</p></div> : null}
            {buildNotes ? <div className="owner-text-block"><span className="owner-block-label">Build notes</span><p>{buildNotes}</p></div> : null}
            {commentaryRows.map((row) => (
              <div className="owner-text-block" key={row.key}>
                <span className="owner-block-label">{row.label}</span>
                <p>{row.text}</p>
              </div>
            ))}
            {warnings.length > 0 ? (
              <div className="owner-text-block is-warning">
                <span className="owner-block-label">Content notes</span>
                {warnings.map((line, i) => <p key={i}>{line}</p>)}
              </div>
            ) : null}
            {!summary && !strategy && !buildNotes && commentaryRows.length === 0 && warnings.length === 0 ? (
              <p className="owner-dim">No content notes.</p>
            ) : null}
          </div>
          {reviewHistory.length > 0 ? (
            <div className="owner-history">
              <span className="owner-block-label">Revision history</span>
              <ol className="owner-history-list">
                {reviewHistory.map((entry, i) => {
                  const rec = isRecord(entry) ? entry : {};
                  return (
                    <li key={`${intOrZero(rec.revision)}-${i}`}>
                      <strong>v{intOrZero(rec.revision) || '?'}</strong>
                      {str(rec.title) ? ` — ${str(rec.title)}` : ''}
                      {rec.approvedAt ? ` · ${formatDateTime(String(rec.approvedAt))}` : ''}
                      {str(rec.submissionId) ? ` · ${str(rec.submissionId)}` : ''}
                    </li>
                  );
                })}
              </ol>
            </div>
          ) : null}
        </section>

        <section className="obs-panel owner-detail-card" aria-label="Party">
          <div className="owner-section-head">
            <h3>Party</h3>
            {specName ? <span className="owner-dim">Specialization: <strong>{specName}</strong></span> : null}
          </div>
          {renderParty(detail, false)}
        </section>

        <section className="obs-panel owner-actions" aria-label="Owner actions">
          <div className="owner-section-head">
            <h2 className="owner-actions-title">Review actions</h2>
            <span className="owner-dim">Changes publish immediately.</span>
          </div>
          {actionError ? (
            <p className="owner-error" role="alert"><AlertTriangle size={13} aria-hidden="true" /> {actionError}</p>
          ) : null}
          {busy ? (
            <p className="owner-busy" role="status"><RefreshCw size={13} className="spin" aria-hidden="true" /> Working…</p>
          ) : null}
          <label className="owner-field" htmlFor="owner-reviewer-name">
            <span className="owner-field-label">Reviewer name (optional)</span>
            <input
              id="owner-reviewer-name"
              className="input"
              type="text"
              value={reviewerName}
              onChange={(event) => setReviewerName(event.target.value)}
              maxLength={80}
              autoComplete="off"
              placeholder="Owner"
              disabled={busy}
            />
          </label>

          <div className="owner-action-grid">
            <section className="owner-action-card owner-action-approve" aria-labelledby="owner-approve-heading">
              <h3 id="owner-approve-heading">Approve &amp; publish</h3>
              <p className="owner-action-desc">Publishes to Shared builds.</p>
              <div className="owner-field-row">
                <label className="owner-field" htmlFor="owner-approve-title">
                  <span className="owner-field-label">Title</span>
                  <input
                    id="owner-approve-title"
                    className="input"
                    type="text"
                    value={approveTitle}
                    onChange={(event) => setApproveTitle(event.target.value)}
                    maxLength={70}
                    autoComplete="off"
                    disabled={busy}
                  />
                </label>
                <label className="owner-field" htmlFor="owner-approve-slug">
                  <span className="owner-field-label">Slug (optional)</span>
                  <input
                    id="owner-approve-slug"
                    className="input owner-mono"
                    type="text"
                    value={approveSlug}
                    onChange={(event) => setApproveSlug(event.target.value)}
                    maxLength={80}
                    autoComplete="off"
                    spellCheck={false}
                    placeholder={`auto: ${suggestedSlug}`}
                    disabled={busy}
                  />
                </label>
              </div>
              <label className="owner-field" htmlFor="owner-approve-note">
                <span className="owner-field-label">Publish note (optional)</span>
                <textarea
                  id="owner-approve-note"
                  className="input"
                  rows={2}
                  value={approveNote}
                  onChange={(event) => setApproveNote(event.target.value)}
                  maxLength={1000}
                  placeholder="Optional note shown on the build"
                  disabled={busy}
                />
              </label>
              <div className="owner-action-buttons">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={onApprove}
                  disabled={busy}
                >
                  <CheckCircle2 size={14} aria-hidden="true" />
                  {actionBusy === 'approve' ? 'Publishing…' : isApproved ? 'Save changes & republish' : 'Approve & publish'}
                </button>
              </div>
            </section>

            <section className="owner-action-card" aria-labelledby="owner-feedback-heading">
              <h3 id="owner-feedback-heading">Reviewer feedback</h3>
              <p className="owner-action-desc">Note required; submissions leave In review.</p>
              <label className="owner-field" htmlFor="owner-note-text">
                <span className="owner-field-label">Reviewer note (required)</span>
                <textarea
                  id="owner-note-text"
                  className="input"
                  rows={3}
                  value={noteText}
                  onChange={(event) => setNoteText(event.target.value)}
                  maxLength={1000}
                  placeholder="Explain what to change or why this is declined…"
                  disabled={busy}
                />
              </label>
              <div className="owner-action-buttons">
                <button
                  type="button"
                  className="btn btn-gold"
                  onClick={() => onReviewDecision('needs_changes')}
                  disabled={busy}
                >
                  <Wrench size={14} aria-hidden="true" />
                  {actionBusy === 'needs_changes' ? 'Saving…' : 'Request changes'}
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() => onReviewDecision('declined')}
                  disabled={busy}
                >
                  <XCircle size={14} aria-hidden="true" />
                  {actionBusy === 'declined' ? 'Declining…' : 'Decline'}
                </button>
              </div>
            </section>

            <section className="owner-action-card owner-action-danger" aria-labelledby="owner-danger-heading">
              <h3 id="owner-danger-heading">Duplicate &amp; delete</h3>
              <div className="owner-mini-action">
                <label className="owner-field" htmlFor="owner-merge-target">
                  <span className="owner-field-label">Merge into (target id or slug)</span>
                  <input
                    id="owner-merge-target"
                    className="input owner-mono"
                    type="text"
                    value={mergeTarget}
                    onChange={(event) => setMergeTarget(event.target.value)}
                    maxLength={120}
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="sub_… or kept-slug"
                    disabled={busy}
                  />
                </label>
                <button type="button" className="btn btn-secondary" onClick={onMerge} disabled={busy}>
                  <GitMerge size={14} aria-hidden="true" />
                  {actionBusy === 'merge' ? 'Merging…' : 'Merge duplicate'}
                </button>
                <p className="owner-action-desc">Moves votes to target and deletes this submission.</p>
              </div>
              <div className="owner-mini-action">
                <button type="button" className="btn btn-danger" onClick={onDelete} disabled={busy}>
                  <Trash2 size={14} aria-hidden="true" />
                  {actionBusy === 'delete' ? 'Deleting…' : 'Delete submission'}
                </button>
                <p className="owner-action-desc">Permanently deletes the submission, votes and reactions.</p>
              </div>
            </section>
          </div>

          <details className="owner-raw">
            <summary>Raw JSON</summary>
            <pre className="owner-mono">{JSON.stringify(detail, null, 2)}</pre>
          </details>
        </section>
      </div>
    );
  };

  const renderRevisionCard = (rev: OwnerRevisionSummary) => {
    const selected = rev.id === selectedRevId;
    const title = str(rev.title) || submissionTitle(rev.submission);
    const subTitle = submissionTitle(rev.submission);
    const slug = str(rev.submission?.slug);
    const ownerLabel = ownerRevisionOwnerLabel(rev);
    const status = str(rev.status) || 'pending';
    const createdIso = firstString(rev.createdAt, rev.updatedAt);
    return (
      <li key={rev.id} className="owner-queue-entry">
        <button
          type="button"
          className={`owner-queue-card owner-rev-card${selected ? ' is-selected' : ''}`}
          onClick={() => setSelectedRevId(rev.id)}
          aria-pressed={selected}
          data-revision-id={rev.id}
        >
          <span className="owner-card-top">
            <span className="owner-card-title">{title}</span>
            <span className="owner-card-pills">
              {rev.held ? <Pill tone="red">HELD</Pill> : null}
              <Pill tone={statusTone(status, rev.held)}>{ownerStatusLabel(status)}</Pill>
              <Pill tone="neutral">v{rev.revisionNumber}</Pill>
            </span>
          </span>
          <span className="owner-card-meta">
            <span>live: {subTitle}</span>
            {slug ? <span className="owner-mono">{slug}</span> : <span>slug on first publish</span>}
            {ownerLabel ? <span>owner @{ownerLabel}</span> : null}
            {rev.submission?.status ? <span>live {ownerStatusLabel(rev.submission.status)}</span> : null}
          </span>
          <span className="owner-card-foot">
            <span className="owner-mono">{str(rev.buildHash) ? `build ${str(rev.buildHash).slice(0, 12)}…` : ''}</span>
            <span className="owner-card-date">
              <Clock3 size={11} aria-hidden="true" /> {relativeTime(createdIso)}
              <span className="sr-only"> — submitted {formatDateTime(createdIso)}</span>
            </span>
          </span>
        </button>
      </li>
    );
  };

  const renderRevisionDetail = () => {
    if (!selectedRevId) {
      return (
        <div className="owner-state-card obs-panel" role="status">
          <Pencil size={18} aria-hidden="true" />
          <div>
            <strong>Nothing selected</strong>
            <p>Select a pending edit to review.</p>
          </div>
        </div>
      );
    }
    if (revDetailLoading && !revDetail) {
      return (
        <div className="owner-state-card obs-panel" role="status">
          <Clock3 size={18} aria-hidden="true" />
          <div><strong>Loading revision…</strong></div>
        </div>
      );
    }
    if (revDetailError && !revDetail) {
      return (
        <div className="owner-state-card obs-panel is-error" role="alert">
          <AlertTriangle size={18} aria-hidden="true" />
          <div>
            <strong>Could not load this revision</strong>
            <p>{revDetailError}</p>
            <div className="owner-state-actions">
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setRevDetailNonce((n) => n + 1)}>Retry</button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={refreshAll}>Refresh queue</button>
            </div>
          </div>
        </div>
      );
    }
    if (!revDetail) {
      return (
        <div className="owner-state-card obs-panel" role="status">
          <Pencil size={18} aria-hidden="true" />
          <div><strong>Revision unavailable</strong><p>Refresh Pending edits.</p></div>
        </div>
      );
    }

    const rev = revDetail.revision;
    const live = revDetail.submission;
    const status = str(rev.status) || 'pending';
    const open = isOpenOwnerRevisionStatus(status);
    const title = str(rev.title) || submissionTitle(live);
    const liveTitle = submissionTitle(live);
    const slug = str(live.slug);
    const ownerLabel = ownerRevisionOwnerLabel(rev) || ownerRevisionOwnerLabel({ submission: live as unknown as OwnerSubmissionSummary });
    const reasons = Array.isArray(rev.filterReasonCodes)
      ? rev.filterReasonCodes.filter((code): code is string => typeof code === 'string' && code.length > 0)
      : [];
    const tags = (Array.isArray(rev.tags) ? rev.tags : [])
      .filter((tag): tag is string => typeof tag === 'string' && tag.trim().length > 0);
    const busy = Boolean(actionBusy);
    const proposedEra = ERA_LABELS[str(rev.era)] ?? (str(rev.era) || '—');
    const liveEra = submissionEra(live) || '—';
    const history = Array.isArray(revDetail.revisionHistory) ? revDetail.revisionHistory : [];

    return (
      <div className="owner-detail owner-rev-detail">
        <section className="obs-panel owner-detail-head" aria-label="Pending edit header">
          <div className="owner-detail-title-row">
            <div>
              <div className="eyebrow">Pending edit review</div>
              <h2 className="owner-detail-title">{title}</h2>
            </div>
            <div className="owner-detail-pills">
              {rev.held ? <Pill tone="red">HELD</Pill> : null}
              <Pill tone={statusTone(status, rev.held)}>{ownerStatusLabel(status)}</Pill>
              <Pill tone="neutral">revision v{rev.revisionNumber}</Pill>
              {!open ? <Pill tone="neutral">closed</Pill> : null}
            </div>
          </div>
          <div className="owner-detail-idline owner-mono">
            rev: {rev.id} · sub: {live.id}
            {slug ? ` · slug: ${slug}` : ' · slug: generated on first publish'}
            {rev.buildHash ? ` · build ${rev.buildHash.slice(0, 16)}…` : ''}
          </div>
          <dl className="owner-facts">
            <div><dt>Live build</dt><dd>{liveTitle} · {ownerStatusLabel(str(live.status))}</dd></div>
            <div><dt>Proposed author</dt><dd>{str(rev.credit) || '—'}</dd></div>
            <div><dt>Era</dt><dd>{liveEra} → {proposedEra}</dd></div>
            <div><dt>Owner</dt><dd>{ownerLabel ? `@${ownerLabel}` : rev.createdByUserId ? rev.createdByUserId : '—'}</dd></div>
            <div><dt>Submitted</dt><dd>{formatDateTime(rev.createdAt)}</dd></div>
            <div><dt>Updated</dt><dd>{formatDateTime(rev.updatedAt)}</dd></div>
            <div><dt>Reviewed</dt><dd>{formatDateTime(rev.reviewedAt)}</dd></div>
            <div><dt>Approved</dt><dd>{formatDateTime(rev.approvedAt)}</dd></div>
            {rev.submissionId ? <div><dt>Submission</dt><dd className="owner-mono">{rev.submissionId}</dd></div> : null}
          </dl>
          {tags.length > 0 ? (
            <div className="owner-chips">
              {tags.map((tag) => <span key={tag} className="owner-chip">{tag}</span>)}
            </div>
          ) : null}
          {rev.reviewerNote ? (
            <div className="owner-reviewer-note">
              <span className="owner-admin-label">Reviewer note{rev.reviewer ? ` · ${rev.reviewer}` : ''}</span>
              <p>{rev.reviewerNote}</p>
            </div>
          ) : null}
        </section>

        <section className="obs-panel owner-admin-box" aria-label="Admin-only revision signals">
          <div className="owner-section-head">
            <Pill tone="admin">ADMIN ONLY</Pill>
            <span className="owner-dim">Revision metadata</span>
          </div>
          <dl className="owner-facts">
            <div><dt>Held for review</dt><dd>{rev.held ? 'Yes · held' : 'No'}</dd></div>
            <div><dt>Filter reason codes</dt><dd>
              {reasons.length > 0
                ? <span className="owner-chips">{reasons.map((code) => <span key={code} className="owner-chip is-reason">{code}</span>)}</span>
                : 'None'}
            </dd></div>
            <div><dt>Owner account id</dt><dd className="owner-mono owner-break">{str(rev.createdByUserId) || '—'}</dd></div>
            <div><dt>Live votes (backend)</dt><dd className="owner-mono">{voteSummaryText(live)}</dd></div>
            <div><dt>Live revision</dt><dd>v{typeof live.revisionNumber === 'number' ? live.revisionNumber : 1}</dd></div>
            <div><dt>Revision build hash</dt><dd className="owner-mono owner-break">{str(rev.buildHash) || '—'}</dd></div>
            <div><dt>Reviewer</dt><dd>{rev.reviewer || '—'}</dd></div>
            <div><dt>Archived history</dt><dd>{history.length} entr{history.length === 1 ? 'y' : 'ies'}</dd></div>
          </dl>
        </section>

        <section className="obs-panel owner-detail-card owner-rev-diff" aria-label="Changes from live to proposed revision">
          <div className="owner-section-head">
            <h3>Changes: live → proposed</h3>
            <span className="owner-dim owner-mono">
              {revDiff ? `${revDiff.totalChanges} changed field${revDiff.totalChanges === 1 ? '' : 's'}` : 'Computing…'}
            </span>
          </div>
          {!revDiff || revDiff.identical ? (
            <p className="owner-dim">No changes vs live build.</p>
          ) : (
            <div className="owner-rev-sections">
              {revDiff.sections.map((diffSection) => (
                <section key={diffSection.id} className="owner-rev-section" aria-label={diffSection.label}>
                  <h4 className="owner-rev-section-title">
                    {diffSection.label}
                    <span className="owner-rev-count">{diffSection.entries.length}</span>
                  </h4>
                  <ul className="owner-rev-change-list">
                    {diffSection.entries.map((entry) => (
                      <li key={entry.id} className="owner-rev-change" data-diff-entry={entry.id}>
                        <div className="owner-rev-change-label">{entry.label}</div>
                        <div className="owner-rev-change-grid">
                          <div className="owner-rev-side is-live">
                            <span className="owner-rev-side-label">Live</span>
                            <p>{entry.from}</p>
                          </div>
                          <div className="owner-rev-side is-proposed">
                            <span className="owner-rev-side-label">Proposed</span>
                            <p>{entry.to}</p>
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
          <details className="owner-raw">
            <summary>Proposed revision JSON</summary>
            <pre className="owner-mono">{JSON.stringify(revDetail.revision, null, 2)}</pre>
          </details>
        </section>

        <section className="obs-panel owner-detail-card" aria-label="Party comparison">
          <div className="owner-section-head">
            <h3>Party: live vs proposed</h3>
          </div>
          <div className="owner-rev-party-grid">
            <div>
              <span className="owner-block-label">Live</span>
              {renderParty(live, false)}
            </div>
            <div>
              <span className="owner-block-label">Proposed</span>
              {renderParty(rev as unknown as OwnerSubmissionSummary, false)}
            </div>
          </div>
        </section>

        <section className="obs-panel owner-actions owner-rev-actions" aria-label="Revision review actions">
          <div className="owner-section-head">
            <h2 className="owner-actions-title">Review this revision</h2>
            <span className="owner-dim">
              {open ? 'Approving updates the live build in place.' : 'This revision is no longer open.'}
            </span>
          </div>
          {actionError ? (
            <p className="owner-error" role="alert"><AlertTriangle size={13} aria-hidden="true" /> {actionError}</p>
          ) : null}
          {busy ? (
            <p className="owner-busy" role="status"><RefreshCw size={13} className="spin" aria-hidden="true" /> Working…</p>
          ) : null}
          {!open ? (
            <p className="owner-dim">Already decided ({ownerStatusLabel(status)}).</p>
          ) : null}
          <label className="owner-field" htmlFor="owner-rev-reviewer-name">
            <span className="owner-field-label">Reviewer name (optional)</span>
            <input
              id="owner-rev-reviewer-name"
              className="input"
              type="text"
              value={reviewerName}
              onChange={(event) => setReviewerName(event.target.value)}
              maxLength={80}
              autoComplete="off"
              placeholder="Owner"
              disabled={busy || !open}
            />
          </label>
          <div className="owner-action-grid">
            <section className="owner-action-card owner-action-approve" aria-labelledby="owner-rev-approve-heading">
              <h3 id="owner-rev-approve-heading">Approve revision</h3>
              <p className="owner-action-desc">
                Replaces live build in place — same id, slug and votes.
              </p>
              <label className="owner-field" htmlFor="owner-rev-approve-note">
                <span className="owner-field-label">Approve note (optional)</span>
                <textarea
                  id="owner-rev-approve-note"
                  className="input"
                  rows={2}
                  value={revApproveNote}
                  onChange={(event) => setRevApproveNote(event.target.value)}
                  maxLength={1000}
                  placeholder="Optional note shown on the build"
                  disabled={busy || !open}
                />
              </label>
              <div className="owner-action-buttons">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={onApproveRevision}
                  disabled={busy || !open}
                >
                  <CheckCircle2 size={14} aria-hidden="true" />
                  {actionBusy === 'rev-approve' ? 'Approving…' : 'Approve revision'}
                </button>
              </div>
            </section>

            <section className="owner-action-card" aria-labelledby="owner-rev-feedback-heading">
              <h3 id="owner-rev-feedback-heading">Revision feedback</h3>
              <p className="owner-action-desc">Note required; live build, votes and feeds stay unchanged.</p>
              <label className="owner-field" htmlFor="owner-rev-note">
                <span className="owner-field-label">Reviewer note (required)</span>
                <textarea
                  id="owner-rev-note"
                  className="input"
                  rows={3}
                  value={revNote}
                  onChange={(event) => setRevNote(event.target.value)}
                  maxLength={1000}
                  placeholder="Explain what to change or why this revision is declined…"
                  disabled={busy || !open}
                />
              </label>
              <div className="owner-action-buttons">
                <button
                  type="button"
                  className="btn btn-gold"
                  onClick={() => onRevisionDecision('needs_changes')}
                  disabled={busy || !open}
                >
                  <Wrench size={14} aria-hidden="true" />
                  {actionBusy === 'needs_changes' ? 'Saving…' : 'Request changes'}
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() => onRevisionDecision('declined')}
                  disabled={busy || !open}
                >
                  <XCircle size={14} aria-hidden="true" />
                  {actionBusy === 'declined' ? 'Declining…' : 'Decline revision'}
                </button>
              </div>
            </section>
          </div>
        </section>
      </div>
    );
  };

  const queueRows = queue?.submissions ?? [];
  const queueMeta = queue
    ? `${queueRows.length} shown · fetched ${relativeTime(queue.generatedAt)}`
    : '';
  const revRows = Array.isArray(revQueue?.revisions) ? revQueue!.revisions : [];
  const revCounts = revQueue?.counts ?? null;
  const revQueueMeta = revQueue
    ? `${revRows.length} open · fetched ${relativeTime(revQueue.generatedAt)}`
    : '';

  return (
    <div className="owner-page" {...ownerCtx}>
      <div className="page-wrap owner-wrap">
        <nav className="owner-crumb" aria-label="Breadcrumb">
          <Link to="/" className="shared-back-link"><ArrowLeft size={13} aria-hidden="true" /> Back to Atlas</Link>
          <Link to="/builds?tab=shared" className="shared-back-link"><ExternalLink size={12} aria-hidden="true" /> View Shared builds</Link>
        </nav>

        <header className="owner-header">
          <div className="owner-header-main">
            <div className="eyebrow">Owner</div>
            <h1>Owner console</h1>
            <p className="owner-header-lede">Review and publish community builds.</p>
          </div>
          <div className="owner-header-tools">
            <span className="owner-status-chip" aria-label="Live API connected">
              <span className="owner-live-dot" aria-hidden="true" />
              Live API
            </span>
            <span
              className="owner-token-chip"
              aria-label={remembered ? 'Remembered on this browser' : 'Session only'}
            >
              <Lock size={11} aria-hidden="true" /> {remembered ? 'Remembered on this browser' : 'Session only'}
            </span>
            <button type="button" className="btn btn-secondary" onClick={refreshAll} disabled={loading}>
              <RefreshCw size={14} className={loading ? 'spin' : ''} aria-hidden="true" /> Refresh
            </button>
            <button type="button" className="btn btn-secondary" onClick={onRebuildCache} disabled={Boolean(actionBusy)}>
              <Wrench size={14} aria-hidden="true" /> Rebuild cache
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => lockConsole()}>
              <Lock size={14} aria-hidden="true" /> Lock
            </button>
          </div>
        </header>

        <section className="owner-stats" aria-label="Submission stats">
          {statsCells.map((cell) => (
            <div key={cell.label} className="owner-stat">
              <span className="owner-stat-label">{cell.label}</span>
              <span className="owner-stat-value">{cell.value}</span>
            </div>
          ))}
        </section>

        {notice ? (
          <div className="owner-banner is-ok" role="status">
            <CheckCircle2 size={14} aria-hidden="true" />
            <span>{notice.text}</span>
            {notice.href ? (
              <a className="owner-banner-link" href={notice.href}>
                Open published page <ExternalLink size={11} aria-hidden="true" />
              </a>
            ) : null}
            <button type="button" className="owner-banner-close" onClick={() => setNotice(null)} aria-label="Dismiss message">×</button>
          </div>
        ) : null}

        {error ? (
          <div className="owner-banner is-error" role="alert">
            <AlertTriangle size={14} aria-hidden="true" />
            <span>{error}</span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={refreshAll}>Retry</button>
          </div>
        ) : null}

        <nav className="owner-sections" aria-label="Owner console sections">
          <button
            type="button"
            className={`owner-section-tab${section === 'submissions' ? ' is-active' : ''}`}
            aria-pressed={section === 'submissions'}
            onClick={() => setSection('submissions')}
          >
            <ShieldCheck size={13} aria-hidden="true" /> Submissions
          </button>
          <button
            type="button"
            className={`owner-section-tab${section === 'edits' ? ' is-active' : ''}`}
            aria-pressed={section === 'edits'}
            onClick={() => {
              setSection('edits');
              if (!revQueue && token && apiBase) void loadRevisionQueue(token, apiBase);
            }}
          >
            <Pencil size={13} aria-hidden="true" /> Pending edits
            <span className="owner-tab-count">
              {revQueue ? formatNumber(ownerRevisionOpenCount(revQueue.counts)) : '·'}
            </span>
          </button>
          <button
            type="button"
            className={`owner-section-tab${section === 'videos' ? ' is-active' : ''}`}
            aria-pressed={section === 'videos'}
            onClick={() => setSection('videos')}
          >
            <Film size={13} aria-hidden="true" /> Videos
          </button>
        </nav>

        {section === 'submissions' ? (
        <main className="owner-workspace">
          <section className="owner-queue-pane" aria-labelledby="owner-queue-title">
            <div className="owner-pane-head">
              <h2 id="owner-queue-title">Review queue</h2>
              <span className="owner-dim owner-mono">{queueMeta}</span>
            </div>
            <div className="owner-tabs" role="group" aria-label="Filter submissions by status">
              {OWNER_QUEUE_TABS.map((item) => {
                const active = tab === item.key;
                const count = counts ? ownerTabCount(counts, item.key) : null;
                return (
                  <button
                    key={item.key}
                    type="button"
                    className={`owner-tab${active ? ' is-active' : ''}`}
                    onClick={() => setTab(item.key)}
                    aria-pressed={active}
                  >
                    {item.label}
                    <span className="owner-tab-count">{count === null ? '·' : formatNumber(count)}</span>
                  </button>
                );
              })}
            </div>

            {loading && !queue ? (
              <div className="owner-state-card obs-panel" role="status">
                <Clock3 size={18} aria-hidden="true" />
                <div><strong>Loading queue…</strong></div>
              </div>
            ) : error && !queue ? (
              <div className="owner-state-card obs-panel is-error" role="alert">
                <AlertTriangle size={18} aria-hidden="true" />
                <div>
                  <strong>Could not load the queue</strong>
                  <p>{error}</p>
                  <button type="button" className="btn btn-primary btn-sm" onClick={refreshAll}>Retry</button>
                </div>
              </div>
            ) : queueRows.length === 0 ? (
              <div className="owner-state-card obs-panel" role="status">
                <ShieldCheck size={18} aria-hidden="true" />
                <div>
                  <strong>Nothing in this view</strong>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={refreshAll}>Refresh</button>
                </div>
              </div>
            ) : (
              <ul className="owner-queue-list" aria-label="Submissions">
                {queueRows.map((sub) => renderQueueCard(sub))}
              </ul>
            )}
          </section>

          <section className="owner-detail-pane" aria-label="Submission review">
            {renderDetail()}
          </section>
        </main>
        ) : section === 'edits' ? (
        <main className="owner-workspace owner-edits-workspace">
          <section className="owner-queue-pane" aria-labelledby="owner-edits-title">
            <div className="owner-pane-head">
              <h2 id="owner-edits-title">Pending edits</h2>
              <span className="owner-dim owner-mono">{revQueueMeta}</span>
            </div>
            <div className="owner-rev-counts" aria-label="Revision counts">
              {revCounts ? (
                <>
                  <span className="owner-chip">Pending {formatNumber(intOrZero(revCounts.pending))}</span>
                  <span className="owner-chip">In review {formatNumber(intOrZero(revCounts.in_review))}</span>
                  <span className="owner-chip">Held {formatNumber(intOrZero(revCounts.held))}</span>
                  <span className="owner-chip">Open {formatNumber(ownerRevisionOpenCount(revCounts))}</span>
                </>
              ) : null}
              <button
                type="button"
                className="btn btn-sm owner-rev-refresh"
                onClick={() => { if (token && apiBase) void loadRevisionQueue(token, apiBase); }}
                disabled={revQueueLoading || Boolean(actionBusy)}
              >
                <RefreshCw size={12} className={revQueueLoading ? 'spin' : ''} aria-hidden="true" /> Refresh
              </button>
            </div>

            {revQueueError ? (
              <div className="owner-banner is-error" role="alert">
                <AlertTriangle size={14} aria-hidden="true" />
                <span>{revQueueError}</span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => { if (token && apiBase) void loadRevisionQueue(token, apiBase); }}
                >
                  Retry
                </button>
              </div>
            ) : null}

            {revQueueLoading && !revQueue ? (
              <div className="owner-state-card obs-panel" role="status">
                <Clock3 size={18} aria-hidden="true" />
                <div><strong>Loading pending edits…</strong></div>
              </div>
            ) : revQueueError && !revQueue ? null : revRows.length === 0 ? (
              <div className="owner-state-card obs-panel" role="status">
                <ShieldCheck size={18} aria-hidden="true" />
                <div>
                  <strong>No pending edits</strong>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => { if (token && apiBase) void loadRevisionQueue(token, apiBase); }}
                  >
                    Refresh
                  </button>
                </div>
              </div>
            ) : (
              <ul className="owner-queue-list" aria-label="Pending edit revisions">
                {revRows.map((rev) => renderRevisionCard(rev))}
              </ul>
            )}
          </section>

          <section className="owner-detail-pane" aria-label="Pending edit review">
            {renderRevisionDetail()}
          </section>
        </main>
        ) : (
        <VideosAdmin
          apiBase={apiBase}
          token={token}
          refreshKey={videosNonce}
          onUnauthorized={lockConsole}
        />
        )}
      </div>

      <Modal
        open={confirm !== null}
        onClose={() => { if (!actionBusy) setConfirm(null); }}
        title={confirm?.title}
        size="sm"
        footer={(
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setConfirm(null)} disabled={Boolean(actionBusy)}>
              Cancel
            </button>
            <button
              type="button"
              className={`btn ${confirm?.danger ? 'btn-danger' : 'btn-primary'}`}
              onClick={() => {
                const request = confirm;
                if (!request) return;
                setConfirm(null);
                void request.run();
              }}
              disabled={Boolean(actionBusy)}
            >
              {confirm?.confirmLabel || 'Confirm'}
            </button>
          </>
        )}
      >
        <div className="owner-confirm-body">
          {(confirm?.lines ?? []).map((line, i) => <p key={i}>{line}</p>)}
        </div>
      </Modal>
      {ownerMenu.menu}
    </div>
  );
}

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowRight, CloudUpload } from 'lucide-react';
import { useBuildActions, useBuildsList } from '../../lib/store';
import {
  AUTH_STORAGE_KEY, describeAccountError, loadAuthSession, me as fetchMe, pruneAuthSession, subscribeAuthSession,
  type AccountMe, type AccountUser, type AuthSession,
} from '../../lib/accountApi';
import {
  AUTO_RETRY_MS, SYNC_DEBOUNCE_MS, applyLocalMutations, createCloudSyncApi, derivePendingChanges,
  dismissUploadPrompt, ensureSyncStateForAccount, getLocalOnlyBuilds, getUploadCandidates, loadCloudSyncState,
  resolveCloudConflict as resolveCloudConflictEngine, runCloudSync, saveCloudSyncState, uploadLocalBuildsToCloud,
  type CloudConflict, type CloudConflictResult, type CloudSyncErrorInfo, type CloudSyncRunResult, type CloudSyncState,
  type CloudUploadResult, type ConflictResolution, type LocalBuildMutation, type PendingChanges, type UploadCandidate,
} from '../../lib/cloudSync';
import { Modal } from '../../components/ui';
import { ConflictCard, UploadCandidateList, UploadResultList } from './AccountCards';
import './account.css';

export interface CloudSyncContextValue {
  session: AuthSession | null;
  user: AccountUser | null;
  syncState: CloudSyncState;
  syncing: boolean;
  busyAction: 'upload' | 'conflict' | null;
  lastError: CloudSyncErrorInfo | null;
  lastAttemptAt: string | null;
  pending: PendingChanges;
  uploadCandidates: UploadCandidate[];
  localOnly: UploadCandidate[];
  conflicts: CloudConflict[];
  me: AccountMe | null;
  meLoading: boolean;
  meError: string | null;
  actionNotice: string | null;
  actionError: string | null;
  lastUploadResult: CloudUploadResult | null;
  uploadReportOpen: boolean;
  refreshMe: () => Promise<void>;
  syncNow: () => Promise<CloudSyncRunResult | null>;
  uploadLocal: (ids?: string[]) => Promise<CloudUploadResult | null>;
  dismissPrompt: () => void;
  resolveConflict: (id: string, resolution: ConflictResolution) => Promise<CloudConflictResult | null>;
  clearActionFeedback: () => void;
  dismissUploadReport: () => void;
}

const CloudSyncContext = createContext<CloudSyncContextValue | null>(null);

/** Stable slice consumed by the top-bar menu and sync summary (excludes upload-candidate churn). */
interface CloudSyncShellValue {
  session: AuthSession | null;
  user: AccountUser | null;
  syncState: CloudSyncState;
  syncing: boolean;
  conflicts: CloudConflict[];
  pending: PendingChanges;
  lastError: CloudSyncErrorInfo | null;
  syncNow: () => Promise<CloudSyncRunResult | null>;
}

const CloudSyncShellContext = createContext<CloudSyncShellValue | null>(null);

const EMPTY_UPLOAD_CANDIDATES: UploadCandidate[] = [];
const EMPTY_PENDING: PendingChanges = { newIds: [], changedIds: [], deleteIds: [], pendingCount: 0 };

function sameStringList(a: readonly string[], b: readonly string[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
  return true;
}

function samePendingChanges(a: PendingChanges, b: PendingChanges): boolean {
  return a.pendingCount === b.pendingCount
    && sameStringList(a.newIds, b.newIds)
    && sameStringList(a.changedIds, b.changedIds)
    && sameStringList(a.deleteIds, b.deleteIds);
}

/** Reactive auth session (device store + cross-tab storage events + expiry timer). */
export function useAuthSession(): AuthSession | null {
  const [session, setSession] = useState<AuthSession | null>(() => loadAuthSession());
  useEffect(() => {
    const unsubscribe = subscribeAuthSession((next) => setSession(next));
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === AUTH_STORAGE_KEY) setSession(loadAuthSession());
    };
    window.addEventListener('storage', onStorage);
    setSession((current) => {
      const stored = loadAuthSession();
      return (current?.token ?? null) === (stored?.token ?? null)
        && (current?.expiresAt ?? null) === (stored?.expiresAt ?? null)
        ? current
        : stored;
    });
    return () => {
      unsubscribe();
      window.removeEventListener('storage', onStorage);
    };
  }, []);
  useEffect(() => {
    if (!session) return undefined;
    const ms = Date.parse(session.expiresAt) - Date.now();
    const delay = Number.isFinite(ms) ? Math.max(0, Math.min(ms + 100, 2147483000)) : 0;
    const timer = window.setTimeout(() => {
      pruneAuthSession();
      setSession(loadAuthSession());
    }, delay);
    return () => window.clearTimeout(timer);
  }, [session]);
  return session;
}

export function CloudSyncProvider({ children }: { children: React.ReactNode }) {
  const builds = useBuildsList();
  const { applySyncedBuilds } = useBuildActions();
  const session = useAuthSession();
  const [syncState, setSyncState] = useState<CloudSyncState>(() => loadCloudSyncState());
  const [syncing, setSyncing] = useState(false);
  const [busyAction, setBusyAction] = useState<'upload' | 'conflict' | null>(null);
  const [lastError, setLastError] = useState<CloudSyncErrorInfo | null>(null);
  const [lastAttemptAt, setLastAttemptAt] = useState<string | null>(null);
  const [me, setMe] = useState<AccountMe | null>(null);
  const [meLoading, setMeLoading] = useState(false);
  const [meError, setMeError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [lastUploadResult, setLastUploadResult] = useState<CloudUploadResult | null>(null);
  const [uploadReportOpen, setUploadReportOpen] = useState(false);

  const buildsRef = useRef(builds);
  buildsRef.current = builds;
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const stateRef = useRef(syncState);
  const meRef = useRef<AccountMe | null>(me);
  const generationRef = useRef(0);
  const activeRunRef = useRef<Promise<CloudSyncRunResult | null> | null>(null);
  const rerunRef = useRef(false);
  const syncingRef = useRef(false);

  const commitState = useCallback((next: CloudSyncState) => {
    stateRef.current = next;
    saveCloudSyncState(next);
    setSyncState(next);
  }, []);

  const refreshMe = useCallback(async () => {
    const current = loadAuthSession();
    if (!current) {
      meRef.current = null;
      setMe(null);
      setMeError(null);
      setMeLoading(false);
      return;
    }
    setMeLoading(true);
    const res = await fetchMe({});
    const still = loadAuthSession();
    if (!still || still.user.id !== current.user.id) {
      setMeLoading(false);
      return;
    }
    if (res.ok) {
      meRef.current = res.data;
      setMe(res.data);
      setMeError(null);
    } else {
      // Keep the last known account/limits on transient errors; only surface a retryable message.
      setMeError(describeAccountError(res));
    }
    setMeLoading(false);
  }, []);

  const performSync = useCallback(async (generation: number): Promise<CloudSyncRunResult | null> => {
    const current = loadAuthSession();
    if (!current || generationRef.current !== generation) return null;
    const host = {
      accountId: current.user.id,
      api: createCloudSyncApi(),
      state: ensureSyncStateForAccount(stateRef.current, current.user.id),
      saveState: (next: CloudSyncState) => {
        if (generationRef.current !== generation || !loadAuthSession()) return;
        commitState(next);
      },
      readBuilds: () => buildsRef.current,
      applyMutations: async (mutations: LocalBuildMutation[]) => {
        if (generationRef.current !== generation || !loadAuthSession()) return false;
        const outcome = await applySyncedBuilds((currentBuilds) => applyLocalMutations(currentBuilds, mutations));
        buildsRef.current = outcome.builds;
        return outcome.persisted;
      },
      isActive: () => generationRef.current === generation && !!loadAuthSession(),
      limits: meRef.current?.limits,
    };
    const result = await runCloudSync(host);
    if (generationRef.current !== generation) return null;
    if (!loadAuthSession()) return result;
    setLastError(result.error ?? null);
    setLastAttemptAt(new Date().toISOString());
    if (result.status === 'ok' && (result.pushed > 0 || result.deleted > 0 || result.pulled > 0)) {
      void refreshMe();
    }
    return result;
  }, [applySyncedBuilds, commitState, refreshMe]);

  const runSync = useCallback(async (): Promise<CloudSyncRunResult | null> => {
    if (!loadAuthSession()) return null;
    if (activeRunRef.current) {
      rerunRef.current = true;
      return activeRunRef.current;
    }
    const generation = generationRef.current;
    syncingRef.current = true;
    setSyncing(true);
    setLastError(null);
    const promise = (async () => {
      let last: CloudSyncRunResult | null = null;
      try {
        do {
          rerunRef.current = false;
          last = await performSync(generation);
          if (generationRef.current !== generation || !last) break;
          if (last.status === 'unauthorized') break;
        } while (rerunRef.current);
        return last;
      } finally {
        if (generationRef.current === generation) {
          syncingRef.current = false;
          setSyncing(false);
        }
      }
    })();
    activeRunRef.current = promise;
    try {
      return await promise;
    } finally {
      if (activeRunRef.current === promise) activeRunRef.current = null;
    }
  }, [performSync]);

  // Session changes (sign in / switch account / sign out / expiry) start or stop sync.
  useEffect(() => {
    generationRef.current += 1;
    const generation = generationRef.current;
    activeRunRef.current = null;
    rerunRef.current = false;
    syncingRef.current = false;
    setSyncing(false);
    setLastError(null);
    setLastAttemptAt(null);
    setActionError(null);
    setActionNotice(null);
    setBusyAction(null);
    setLastUploadResult(null);
    setUploadReportOpen(false);
    if (!session) {
      meRef.current = null;
      setMe(null);
      setMeError(null);
      setMeLoading(false);
      return;
    }
    const nextState = loadCloudSyncState(undefined, session.user.id);
    stateRef.current = nextState;
    saveCloudSyncState(nextState);
    setSyncState(nextState);
    void refreshMe();
    void (async () => {
      if (generationRef.current !== generation) return;
      await runSync();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.user.id, session?.token]);

  // If the initial upload prompt has no candidates left (all deleted before answering), close it.
  useEffect(() => {
    if (!session || !syncState.uploadPromptPending || syncing) return;
    const candidates = getUploadCandidates(syncState, builds, { limits: me?.limits });
    if (candidates.length === 0) {
      commitState({ ...syncState, uploadPromptPending: false });
    }
  }, [session, syncState, builds, syncing, me?.limits, commitState]);

  // Signed-out sessions keep constant empty arrays so the context value stays stable across edits.
  const sessionBuilds = session ? builds : null;
  const uploadCandidates = useMemo(
    () => (session && sessionBuilds ? getUploadCandidates(syncState, sessionBuilds, { limits: me?.limits }) : EMPTY_UPLOAD_CANDIDATES),
    [session, syncState, sessionBuilds, me?.limits],
  );
  const localOnly = useMemo(
    () => (session && sessionBuilds ? getLocalOnlyBuilds(syncState, sessionBuilds, { limits: me?.limits }) : EMPTY_UPLOAD_CANDIDATES),
    [session, syncState, sessionBuilds, me?.limits],
  );
  // Guests never sync, so skip hashing every local build on each keystroke.
  const pendingRaw = useMemo(
    () => (session ? derivePendingChanges(syncState, builds) : EMPTY_PENDING),
    [session, syncState, builds],
  );
  const pendingRef = useRef(pendingRaw);
  if (!samePendingChanges(pendingRef.current, pendingRaw)) pendingRef.current = pendingRaw;
  const pending = pendingRef.current;
  const conflicts = useMemo(
    () => Object.values(syncState.conflicts).sort((a, b) => (
      (b.detectedAt || '').localeCompare(a.detectedAt || '') || a.id.localeCompare(b.id)
    )),
    [syncState.conflicts],
  );

  // Debounced push after local edits/creates/deletes (skip while an error is being retried).
  useEffect(() => {
    if (!session || !syncState.initialized || syncState.uploadPromptPending) return undefined;
    if (syncing || lastError) return undefined;
    if (pending.pendingCount <= 0) return undefined;
    const timer = window.setTimeout(() => { void runSync(); }, SYNC_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [session, syncState.initialized, syncState.uploadPromptPending, syncing, lastError, pending.pendingCount, runSync]);

  // Retry loop for offline/5xx/rate-limit failures while changes remain pending.
  useEffect(() => {
    if (!session || !syncState.initialized || syncState.uploadPromptPending) return undefined;
    if (syncing || !lastError?.retryable) return undefined;
    if (pending.pendingCount <= 0) return undefined;
    const timer = window.setTimeout(() => { void runSync(); }, AUTO_RETRY_MS);
    return () => window.clearTimeout(timer);
  }, [session, syncState.initialized, syncState.uploadPromptPending, syncing, lastError, pending.pendingCount, runSync]);

  // Reconnect triggers a retry (and a pull even when nothing is pending).
  useEffect(() => {
    const onOnline = () => {
      if (!sessionRef.current) return;
      setLastError(null);
      void runSync();
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [runSync]);

  const uploadLocal = useCallback(async (ids?: string[]): Promise<CloudUploadResult | null> => {
    const current = loadAuthSession();
    if (!current) return null;
    const generation = generationRef.current;
    setBusyAction('upload');
    setActionError(null);
    setActionNotice(null);
    setUploadReportOpen(false);
    try {
      const result = await uploadLocalBuildsToCloud({
        accountId: current.user.id,
        api: createCloudSyncApi(),
        state: ensureSyncStateForAccount(stateRef.current, current.user.id),
        saveState: (next) => {
          if (generationRef.current !== generation || !loadAuthSession()) return;
          commitState(next);
        },
        readBuilds: () => buildsRef.current,
        applyMutations: () => true,
        isActive: () => generationRef.current === generation && !!loadAuthSession(),
        limits: meRef.current?.limits,
      });
      if (generationRef.current !== generation) return result;
      setLastUploadResult(result);
      if (result.error) setLastError(result.error);
      if (result.uploaded.length > 0) {
        setActionNotice(`Uploaded ${result.uploaded.length} build${result.uploaded.length === 1 ? '' : 's'} to your account.`);
      }
      if (result.skipped.length > 0) setUploadReportOpen(true);
      await refreshMe();
      return result;
    } finally {
      if (generationRef.current === generation) setBusyAction(null);
    }
  }, [commitState, refreshMe]);

  const dismissPrompt = useCallback(() => {
    const current = loadAuthSession();
    if (!current) return;
    dismissUploadPrompt({
      accountId: current.user.id,
      state: ensureSyncStateForAccount(stateRef.current, current.user.id),
      saveState: (next) => commitState(next),
      readBuilds: () => buildsRef.current,
    });
    setActionNotice('Local builds remain in your local library. You can upload them any time from your profile.');
  }, [commitState]);

  const resolveConflict = useCallback(async (
    id: string,
    resolution: ConflictResolution,
  ): Promise<CloudConflictResult | null> => {
    const current = loadAuthSession();
    if (!current) return null;
    const generation = generationRef.current;
    setBusyAction('conflict');
    setActionError(null);
    setActionNotice(null);
    try {
      const result = await resolveCloudConflictEngine({
        accountId: current.user.id,
        api: createCloudSyncApi(),
        state: ensureSyncStateForAccount(stateRef.current, current.user.id),
        saveState: (next) => {
          if (generationRef.current !== generation || !loadAuthSession()) return;
          commitState(next);
        },
        readBuilds: () => buildsRef.current,
        applyMutations: async (mutations) => {
          if (generationRef.current !== generation || !loadAuthSession()) return false;
          const outcome = await applySyncedBuilds((currentBuilds) => applyLocalMutations(currentBuilds, mutations));
          buildsRef.current = outcome.builds;
          return outcome.persisted;
        },
        isActive: () => generationRef.current === generation && !!loadAuthSession(),
        limits: meRef.current?.limits,
      }, id, resolution);
      if (generationRef.current !== generation) return result;
      if (result.status === 'ok') {
        setActionNotice(result.message ?? 'Conflict resolved.');
        await refreshMe();
      } else if (result.status === 'conflict') {
        setActionNotice(result.message ?? 'The cloud copy changed again — review and choose again.');
      } else {
        const message = result.error?.message ?? result.message ?? 'Could not resolve the conflict.';
        setActionError(message);
        if (result.error?.retryable) {
          setLastError({ error: result.error.error, message: result.error.message, retryable: true });
        }
      }
      return result;
    } finally {
      if (generationRef.current === generation) setBusyAction(null);
    }
  }, [applySyncedBuilds, commitState, refreshMe]);

  const clearActionFeedback = useCallback(() => {
    setActionNotice(null);
    setActionError(null);
  }, []);

  const dismissUploadReport = useCallback(() => setUploadReportOpen(false), []);

  const value = useMemo<CloudSyncContextValue>(() => ({
    session,
    user: session?.user ?? null,
    syncState,
    syncing,
    busyAction,
    lastError,
    lastAttemptAt,
    pending,
    uploadCandidates,
    localOnly,
    conflicts,
    me,
    meLoading,
    meError,
    actionNotice,
    actionError,
    lastUploadResult,
    uploadReportOpen,
    refreshMe,
    syncNow: runSync,
    uploadLocal,
    dismissPrompt,
    resolveConflict,
    clearActionFeedback,
    dismissUploadReport,
  }), [
    session, syncState, syncing, busyAction, lastError, lastAttemptAt, pending, uploadCandidates, localOnly,
    conflicts, me, meLoading, meError, actionNotice, actionError, lastUploadResult, uploadReportOpen,
    refreshMe, runSync, uploadLocal, dismissPrompt, resolveConflict, clearActionFeedback, dismissUploadReport,
  ]);

  const shellValue = useMemo<CloudSyncShellValue>(() => ({
    session,
    user: session?.user ?? null,
    syncState,
    syncing,
    conflicts,
    pending,
    lastError,
    syncNow: runSync,
  }), [session, syncState, syncing, conflicts, pending, lastError, runSync]);

  return (
    <CloudSyncContext.Provider value={value}>
      <CloudSyncShellContext.Provider value={shellValue}>
        {children}
        <CloudSyncOverlays />
      </CloudSyncShellContext.Provider>
    </CloudSyncContext.Provider>
  );
}

export function useCloudSync(): CloudSyncContextValue {
  const ctx = useContext(CloudSyncContext);
  if (!ctx) throw new Error('useCloudSync must be used inside CloudSyncProvider');
  return ctx;
}

/** Stable shell subset (no upload-candidate churn) for the top-bar account menu/summary. */
export function useCloudSyncStatus(): CloudSyncShellValue {
  const ctx = useContext(CloudSyncShellContext);
  if (!ctx) throw new Error('useCloudSyncStatus must be used inside CloudSyncProvider');
  return ctx;
}

/** Global prompts: first-login local upload prompt, upload report, and out-of-profile conflicts. */
function CloudSyncOverlays() {
  const {
    session, syncState, uploadCandidates, uploadLocal, dismissPrompt, busyAction,
    conflicts, resolveConflict, actionError, lastUploadResult, uploadReportOpen, dismissUploadReport,
  } = useCloudSync();
  const builds = useBuildsList();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [dismissedConflictSig, setDismissedConflictSig] = useState<string | null>(null);

  const conflictSig = conflicts.map((c) => `${c.id}:${c.server.version}`).join('|');
  useEffect(() => {
    if (conflicts.length === 0) setDismissedConflictSig(null);
  }, [conflicts.length]);

  // On the profile route the inline prompt card handles the choice; elsewhere a modal asks.
  const promptOpen = !!session && syncState.uploadPromptPending && uploadCandidates.length > 0 && pathname !== '/profile';
  const readyCount = uploadCandidates.filter((c) => c.status === 'ready').length;
  const reportOpen = uploadReportOpen && !!lastUploadResult && !promptOpen;
  const showConflictModal = !!session && !promptOpen && !reportOpen
    && pathname !== '/profile' && conflicts.length > 0 && dismissedConflictSig !== conflictSig;
  const primaryConflict = conflicts[0] ?? null;

  const goProfile = () => {
    if (conflictSig) setDismissedConflictSig(conflictSig);
    navigate('/profile');
  };

  return (
    <>
      <Modal
        open={promptOpen}
        onClose={() => { if (busyAction !== 'upload') dismissPrompt(); }}
        title="Upload local builds to your account?"
        subtitle="These builds are in your local library, not in your account yet."
        size="md"
        footer={(
          <>
            <button type="button" className="btn btn-sm btn-ghost" disabled={busyAction === 'upload'} onClick={dismissPrompt}>
              Not now
            </button>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={busyAction === 'upload'}
              onClick={() => { void uploadLocal(uploadCandidates.map((c) => c.id)); }}
            >
              <CloudUpload size={13} aria-hidden="true" />
              {busyAction === 'upload' ? 'Uploading…' : `Upload ${uploadCandidates.length} build${uploadCandidates.length === 1 ? '' : 's'}`}
            </button>
          </>
        )}
      >
        <div className="account-modal-body">
          <p className="account-note">
            Nothing is uploaded until you choose. Your local library is unchanged either way;
            upload adds copies to your account so other devices can pull them.
          </p>
          <UploadCandidateList candidates={uploadCandidates} compact />
          <p className="account-hint">
            {readyCount < uploadCandidates.length
              ? 'Builds marked too large or invalid are skipped and reported; they remain in your local library.'
              : 'Builds already in your account are skipped by id; conflicting copies open the conflict view instead of overwriting.'}
          </p>
        </div>
      </Modal>

      <Modal
        open={reportOpen}
        onClose={dismissUploadReport}
        title="Upload report"
        subtitle={lastUploadResult ? `${lastUploadResult.uploaded.length} uploaded · ${lastUploadResult.skipped.length} skipped` : undefined}
        size="md"
        footer={(
          <>
            {conflicts.length > 0 ? (
              <button type="button" className="btn btn-sm" onClick={() => { dismissUploadReport(); navigate('/profile'); }}>
                Review conflicts <ArrowRight size={13} aria-hidden="true" />
              </button>
            ) : null}
            <button type="button" className="btn btn-sm btn-primary" onClick={dismissUploadReport}>
              Close
            </button>
          </>
        )}
      >
        {lastUploadResult ? (
          <div className="account-modal-body">
            {lastUploadResult.error ? (
              <p className="account-inline-error" role="alert">
                <AlertTriangle size={12} aria-hidden="true" /> <span>{lastUploadResult.error.message}</span>
              </p>
            ) : null}
            <UploadResultList uploaded={lastUploadResult.uploaded} skipped={lastUploadResult.skipped} />
            {lastUploadResult.uploaded.length === 0 && lastUploadResult.skipped.length === 0 && !lastUploadResult.error ? (
              <p className="account-empty">Nothing needed uploading.</p>
            ) : null}
          </div>
        ) : null}
      </Modal>

      <Modal
        open={showConflictModal}
        onClose={() => setDismissedConflictSig(conflictSig)}
        title="Cloud sync conflict"
        subtitle={`${conflicts.length} build${conflicts.length === 1 ? '' : 's'} changed on this device and in your account`}
        size="lg"
        footer={(
          <>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setDismissedConflictSig(conflictSig)}>
              Review later
            </button>
            <button type="button" className="btn btn-sm btn-gold" onClick={goProfile}>
              Open profile <ArrowRight size={13} aria-hidden="true" />
            </button>
          </>
        )}
      >
        {primaryConflict ? (
          <div className="account-modal-body">
            <p className="account-note">
              Sync stopped before overwriting either copy. Resolve the conflict to continue syncing.
            </p>
            <ConflictCard
              conflict={primaryConflict}
              localBuild={builds.find((b) => b.id === primaryConflict.id) ?? null}
              busy={busyAction === 'conflict'}
              error={actionError}
              onResolve={(id, resolution) => { void resolveConflict(id, resolution); }}
            />
            {conflicts.length > 1 ? (
              <p className="account-hint">+{conflicts.length - 1} more conflict{conflicts.length - 1 === 1 ? '' : 's'} on your profile.</p>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </>
  );
}

/** Small helper for the topbar/menu to refresh the account screen after login changes. */
export function useAccountSyncSummary(): { label: string; tone: 'ok' | 'warn' | 'danger' | 'idle' } {
  const { session, syncing, conflicts, lastError, pending, syncState } = useCloudSyncStatus();
  if (!session) return { label: 'Not signed in', tone: 'idle' };
  if (syncing) return { label: 'Syncing…', tone: 'idle' };
  if (conflicts.length > 0) return { label: `${conflicts.length} conflict${conflicts.length === 1 ? '' : 's'}`, tone: 'danger' };
  if (lastError) return { label: lastError.retryable ? 'Offline — changes pending' : 'Sync error', tone: 'warn' };
  if (pending.pendingCount > 0) return { label: `${pending.pendingCount} change${pending.pendingCount === 1 ? '' : 's'} pending`, tone: 'warn' };
  if (!syncState.initialized) return { label: 'Not synced yet', tone: 'idle' };
  return { label: 'Synced', tone: 'ok' };
}

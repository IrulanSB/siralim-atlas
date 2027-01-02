import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowRight, CloudUpload } from 'lucide-react';
import { useBuildActions, useBuildsList } from '../../lib/store';
import {
  AUTH_STORAGE_KEY, describeAccountError, getBackupUsage, getBuildVersion, getTrashItem, listBuildVersions,
  listTrash, loadAuthSession, me as fetchMe, pruneAuthSession, subscribeAuthSession,
  type AccountApiResult, type AccountLimits, type AccountMe, type AccountUsage, type AccountUser, type AuthSession,
  type BackupDailyStatus, type BackupGlobalStatus, type CloudBuildItem, type CloudBuildVersionDetail,
  type CloudBuildVersionList, type CloudTrashDetail, type CloudTrashItem,
} from '../../lib/accountApi';
import {
  AUTO_RETRY_MAX_MS, AUTO_RETRY_MS, applyLocalMutations, applyScheduleToState, applyServerMeta, armAutoPush,
  clearDirtyState, clearPauseForRetry, cloudItemToBuild, CloudAutoPushTimer, createCloudSyncApi,
  createCloudSyncChannel, CLOUD_SYNC_STORAGE_KEY, deriveNotBackedUpIds, derivePendingChanges,
  enqueueExplicitMutation, ensureSyncStateForAccount, getLocalOnlyBuilds, getUploadCandidates, hashBuild,
  isPauseActive, loadCloudSyncState, mergeCloudSyncSchedule, nextDirtyAnchor, readFreshLocalBuilds,
  readPersistedCloudSyncState, reanchorDirtyState, reconcileBootAnchors,
  resolveCloudConflict as resolveCloudConflictEngine, runCloudSync, runCloudSyncLocked, saveCloudSyncState,
  scheduleFromState, setAutoBackupChoice as setAutoBackupChoiceEngine, shouldBackgroundPull, stampAppliedBuild,
  uploadLocalBuildsToCloud, withCloudSyncLock,
  type AutoBackupChoice, type CloudConflict, type CloudConflictResult, type CloudSyncChannelHandle, type CloudSyncErrorInfo,
  type CloudSyncMode, type CloudSyncRunResult, type CloudSyncSchedule, type CloudSyncState, type CloudUploadResult,
  type ConflictResolution, type LocalBuildMutation, type PendingChanges, type UploadCandidate,
} from '../../lib/cloudSync';
import { makeSyncSourceId } from '../../lib/buildsSync';
import { Modal } from '../../components/ui';
import { ConflictCard, UploadCandidateList, UploadResultList } from './AccountCards';
import './account.css';

export interface CloudBackupActionOutcome {
  status: 'ok' | 'conflict' | 'expired' | 'not_found' | 'error' | 'offline' | 'paused' | 'unauthorized';
  clientMutationId?: string;
  message?: string;
  error?: string;
  item?: CloudBuildItem;
  server?: CloudBuildItem;
}

export interface CloudSyncContextValue {
  session: AuthSession | null;
  user: AccountUser | null;
  syncState: CloudSyncState;
  syncing: boolean;
  busyAction: 'upload' | 'conflict' | 'backup' | null;
  lastError: CloudSyncErrorInfo | null;
  lastAttemptAt: string | null;
  pending: PendingChanges;
  outboxPending: number;
  notBackedUpCount: number;
  saveStateWarning: string | null;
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
  autoBackup: AutoBackupChoice;
  usage: AccountUsage | null;
  limits: AccountLimits | null;
  global: BackupGlobalStatus | null;
  daily: BackupDailyStatus | null;
  paused: boolean;
  refreshMe: () => Promise<void>;
  refreshUsage: () => Promise<boolean>;
  syncNow: () => Promise<CloudSyncRunResult | null>;
  uploadLocal: (ids?: string[]) => Promise<CloudUploadResult | null>;
  dismissPrompt: () => void;
  setAutoBackup: (choice: 'enabled' | 'local_only') => Promise<void>;
  resolveConflict: (id: string, resolution: ConflictResolution) => Promise<CloudConflictResult | null>;
  restoreVersion: (id: string, version: number, title?: string, baseVersion?: number) => Promise<CloudBackupActionOutcome>;
  restoreFromTrash: (id: string, baseVersion: number, title?: string) => Promise<CloudBackupActionOutcome>;
  purgeTrash: (id: string, title?: string) => Promise<CloudBackupActionOutcome>;
  useServerCopy: (item: CloudBuildItem) => Promise<boolean>;
  fetchVersions: (id: string) => Promise<AccountApiResult<CloudBuildVersionList>>;
  fetchVersionDetail: (id: string, version: number) => Promise<AccountApiResult<{ item: CloudBuildVersionDetail }>>;
  fetchTrash: () => Promise<AccountApiResult<{ items: CloudTrashItem[]; count: number }>>;
  fetchTrashDetail: (id: string) => Promise<AccountApiResult<{ item: CloudTrashDetail }>>;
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
  outboxPending: number;
  notBackedUpCount: number;
  saveStateWarning: string | null;
  lastError: CloudSyncErrorInfo | null;
  syncNow: () => Promise<CloudSyncRunResult | null>;
}

const CloudSyncShellContext = createContext<CloudSyncShellValue | null>(null);

const EMPTY_UPLOAD_CANDIDATES: UploadCandidate[] = [];
const EMPTY_PENDING: PendingChanges = { newIds: [], changedIds: [], deleteIds: [], guardedDeleteIds: [], pendingCount: 0 };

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
    && sameStringList(a.deleteIds, b.deleteIds)
    && sameStringList(a.guardedDeleteIds, b.guardedDeleteIds);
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
  const [busyAction, setBusyAction] = useState<'upload' | 'conflict' | 'backup' | null>(null);
  const [lastError, setLastError] = useState<CloudSyncErrorInfo | null>(null);
  const [lastAttemptAt, setLastAttemptAt] = useState<string | null>(null);
  const [me, setMe] = useState<AccountMe | null>(null);
  const [meLoading, setMeLoading] = useState(false);
  const [meError, setMeError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [lastUploadResult, setLastUploadResult] = useState<CloudUploadResult | null>(null);
  const [uploadReportOpen, setUploadReportOpen] = useState(false);
  const [saveStateWarning, setSaveStateWarning] = useState<string | null>(null);

  const buildsRef = useRef(builds);
  buildsRef.current = builds;
  const prevBuildsRef = useRef(builds);
  const syncApplyingRef = useRef(false);
  const syncApplyDepthRef = useRef(0);
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const stateRef = useRef(syncState);
  const meRef = useRef<AccountMe | null>(me);
  const generationRef = useRef(0);
  const activeRunRef = useRef<Promise<CloudSyncRunResult | null> | null>(null);
  const rerunRef = useRef(false);
  const rerunRequestRef = useRef<{ mode: CloudSyncMode; manual: boolean } | null>(null);
  const syncingRef = useRef(false);
  const retryAttemptRef = useRef(0);
  const scheduleRef = useRef<CloudSyncSchedule>(scheduleFromState(syncState));
  const timerRef = useRef<CloudAutoPushTimer | null>(null);
  const syncChannelRef = useRef<CloudSyncChannelHandle | null>(null);
  const runSyncInternalRef = useRef<(mode: CloudSyncMode, options?: { manual?: boolean }) => Promise<CloudSyncRunResult | null>>(
    async () => null,
  );

  const commitState = useCallback((next: CloudSyncState) => {
    const merged = applyScheduleToState(next, scheduleRef.current);
    stateRef.current = merged;
    const persisted = saveCloudSyncState(merged);
    setSaveStateWarning(persisted.ok ? null : `Cloud sync state could not be saved in this browser (${persisted.error ?? 'storage unavailable'}). Local builds stay safe; backup timing recovers from your saved builds after reload.`);
    setSyncState(merged);
    try {
      syncChannelRef.current?.post(merged.accountId ?? undefined);
    } catch {
      // Cross-tab notification is best-effort.
    }
  }, []);

  /** Commits state whose dirty/pull anchors were computed explicitly (keeps scheduleRef in sync). */
  const commitAnchors = useCallback((next: CloudSyncState) => {
    scheduleRef.current = scheduleFromState(next);
    commitState(next);
  }, [commitState]);

  /**
   * Sync-applied changes (pull merges/restores) must never look like local edits. Marking the
   * applied array as already seen suppresses markDirty and preserves existing dirty anchors.
   */
  const applySyncedBuildsGuarded = useCallback(async (
    updater: Parameters<typeof applySyncedBuilds>[0],
  ): Promise<Awaited<ReturnType<typeof applySyncedBuilds>>> => {
    syncApplyDepthRef.current += 1;
    syncApplyingRef.current = true;
    try {
      const outcome = await applySyncedBuilds(updater);
      buildsRef.current = outcome.builds;
      prevBuildsRef.current = outcome.builds;
      return outcome;
    } finally {
      syncApplyDepthRef.current = Math.max(0, syncApplyDepthRef.current - 1);
      syncApplyingRef.current = syncApplyDepthRef.current > 0;
    }
  }, [applySyncedBuilds]);

  /** Applies another tab's persisted state locally without writing storage back (avoids event loops). */
  const applyExternalState = useCallback((fresh: CloudSyncState) => {
    const mergedSchedule = mergeCloudSyncSchedule(scheduleRef.current, scheduleFromState(fresh));
    scheduleRef.current = mergedSchedule;
    const next = applyScheduleToState(fresh, mergedSchedule);
    stateRef.current = next;
    setSyncState(next);
  }, []);

  const clearDirty = useCallback(() => {
    const prev = scheduleRef.current;
    if (prev.dirtySince === null && prev.lastEditAt === null) return;
    scheduleRef.current = { ...prev, dirtySince: null, lastEditAt: null };
    const current = stateRef.current;
    if (current) commitState(clearDirtyState(current));
  }, [commitState]);

  const reanchorDirtyAt = useCallback((atMs: number) => {
    const prev = scheduleRef.current;
    const nextSchedule: CloudSyncSchedule = {
      dirtySince: new Date(atMs).toISOString(),
      lastEditAt: new Date(atMs).toISOString(),
      lastPullAt: prev.lastPullAt,
    };
    scheduleRef.current = nextSchedule;
    const current = stateRef.current;
    if (current) commitState(reanchorDirtyState(current, atMs));
  }, [commitState]);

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
      // Keep the stored usage snapshot in sync with GET /v1/me as well.
      const currentState = stateRef.current;
      if (currentState.accountId === current.user.id || currentState.accountId === null) {
        const next = applyServerMeta({ ...currentState, accountId: current.user.id }, res.data, Date.now());
        if (next !== currentState) commitState(next);
      }
    } else {
      // Keep the last known account/limits on transient errors; only surface a retryable message.
      setMeError(describeAccountError(res));
    }
    setMeLoading(false);
  }, [commitState]);

  const refreshUsage = useCallback(async (): Promise<boolean> => {
    const current = loadAuthSession();
    if (!current) return false;
    const res = await getBackupUsage({});
    if (!res.ok) {
      if (res.status === 429 || res.status === 503) {
        setActionError(describeAccountError(res));
      }
      return false;
    }
    const base = ensureSyncStateForAccount(stateRef.current, current.user.id);
    const next = applyServerMeta(base, res.data, Date.now());
    commitState(next);
    setMe((prev) => (prev
      ? { ...prev, usage: res.data.usage, limits: res.data.limits, global: res.data.global, daily: res.data.daily }
      : prev));
    if (meRef.current) {
      meRef.current = { ...meRef.current, usage: res.data.usage, limits: res.data.limits, global: res.data.global, daily: res.data.daily };
    }
    setMeError(null);
    return true;
  }, [commitState]);

  const performSync = useCallback(async (
    generation: number,
    mode: CloudSyncMode,
    manual: boolean,
  ): Promise<CloudSyncRunResult | null> => {
    const current = loadAuthSession();
    if (!current || generationRef.current !== generation) return null;
    const accountId = current.user.id;
    const startedAt = Date.now();

    const result = await runCloudSyncLocked({
      accountId,
      state: ensureSyncStateForAccount(stateRef.current, accountId),
      mode,
      manual,
      refreshLocalBuilds: async () => {
        if (generationRef.current !== generation || !loadAuthSession()) return;
        const freshBuilds = await readFreshLocalBuilds();
        if (freshBuilds !== null) buildsRef.current = freshBuilds;
      },
      skip: (fresh) => {
        if (generationRef.current !== generation || !loadAuthSession()) return true;
        if (mode === 'pull') return !shouldBackgroundPull(fresh, Date.now());
        if (mode === 'outbox') return isPauseActive(fresh.pause, Date.now()) || fresh.outbox.length === 0;
        if (!manual) {
          if (isPauseActive(fresh.pause, Date.now())) return true;
          if (fresh.autoBackup !== 'enabled') return true;
          const pendingNow = derivePendingChanges(fresh, buildsRef.current);
          if (pendingNow.pendingCount === 0 && fresh.outbox.length === 0) return true;
        }
        return false;
      },
      onFreshState: (fresh) => {
        if (generationRef.current !== generation || !loadAuthSession()) return;
        applyExternalState(fresh);
      },
      execute: async (fresh) => {
        if (generationRef.current !== generation || !loadAuthSession()) return null;
        const attemptIso = new Date().toISOString();
        const baseState = applyScheduleToState(fresh, scheduleRef.current);
        const host = {
          accountId,
          api: createCloudSyncApi(),
          state: baseState,
          saveState: (next: CloudSyncState) => {
            if (generationRef.current !== generation || !loadAuthSession()) return;
            commitState(next);
          },
          readBuilds: () => buildsRef.current,
          applyMutations: async (mutations: LocalBuildMutation[]) => {
            if (generationRef.current !== generation || !loadAuthSession()) return false;
            const outcome = await applySyncedBuildsGuarded((currentBuilds) => applyLocalMutations(currentBuilds, mutations));
            return outcome.persisted;
          },
          isActive: () => generationRef.current === generation && !!loadAuthSession(),
          limits: meRef.current?.limits,
        };
        const run = await runCloudSync(host, { mode });
        if (generationRef.current !== generation) return null;
        // Only successful passes advance the pull rate-limit anchor; failed pulls stay retryable.
        if (run.status === 'ok') {
          scheduleRef.current = { ...scheduleRef.current, lastPullAt: attemptIso };
          commitState({ ...run.state, lastPullAt: attemptIso });
        } else {
          commitState({ ...run.state, lastPullAt: scheduleRef.current.lastPullAt });
        }
        return { ...run, state: stateRef.current };
      },
    });

    if (!result || generationRef.current !== generation) return null;
    if (!loadAuthSession()) return result;

    setLastError(result.error ?? null);
    setLastAttemptAt(new Date().toISOString());
    if (result.status === 'ok') {
      retryAttemptRef.current = 0;
    } else if (result.error?.retryable) {
      retryAttemptRef.current = Math.min(retryAttemptRef.current + 1, 6);
    }

    const autoBackupEnabled = stateRef.current.autoBackup === 'enabled';
    if (result.blockedDeletes > 0) {
      setActionNotice(`Cloud backup kept ${result.blockedDeletes} cloud build${result.blockedDeletes === 1 ? '' : 's'} because this device's local library is empty — nothing was deleted.`);
    }
    if (result.status === 'ok') {
      const pendingAfter = derivePendingChanges(stateRef.current, buildsRef.current).pendingCount;
      if (!autoBackupEnabled) {
        clearDirty();
      } else if (mode === 'full' || mode === 'outbox') {
        if (pendingAfter === 0) {
          clearDirty();
        } else {
          // Edits that arrived during the in-flight push stay pending and start a fresh idle window.
          const lastEditMs = scheduleRef.current.lastEditAt ? Date.parse(scheduleRef.current.lastEditAt) : NaN;
          const anchor = Number.isFinite(lastEditMs) && lastEditMs >= startedAt ? lastEditMs : Date.now();
          reanchorDirtyAt(anchor);
        }
      } else if (pendingAfter === 0) {
        clearDirty();
      } else if (!scheduleRef.current.dirtySince || !scheduleRef.current.lastEditAt) {
        // A pull never re-anchors existing edits; missing anchors fall back to build timestamps.
        const next = reconcileBootAnchors(stateRef.current, buildsRef.current, Date.now());
        if (next !== stateRef.current) commitAnchors(next);
      }
    } else if (autoBackupEnabled && (!scheduleRef.current.dirtySince || !scheduleRef.current.lastEditAt)) {
      const next = reconcileBootAnchors(stateRef.current, buildsRef.current, Date.now());
      if (next !== stateRef.current) commitAnchors(next);
    }

    if (result.status === 'ok' && (result.pushed > 0 || result.deleted > 0 || result.pulled > 0)) {
      void refreshMe();
    }
    return result;
  }, [applyExternalState, applySyncedBuildsGuarded, clearDirty, commitAnchors, commitState, reanchorDirtyAt, refreshMe]);

  const runSyncInternal = useCallback(async (
    mode: CloudSyncMode,
    options: { manual?: boolean } = {},
  ): Promise<CloudSyncRunResult | null> => {
    const manual = options.manual === true;
    const current = loadAuthSession();
    if (!current) return null;
    if (manual) {
      retryAttemptRef.current = 0;
      const base = ensureSyncStateForAccount(stateRef.current, current.user.id);
      const cleared = clearPauseForRetry(base);
      if (cleared !== base) commitState(cleared);
    }
    if (mode === 'pull' && !manual) {
      const base = ensureSyncStateForAccount(stateRef.current, current.user.id);
      if (!shouldBackgroundPull(base, Date.now())) return null;
    }
    if (activeRunRef.current) {
      if (manual) {
        rerunRef.current = true;
        rerunRequestRef.current = { mode: 'full', manual: true };
      }
      return activeRunRef.current;
    }
    const generation = generationRef.current;
    syncingRef.current = true;
    setSyncing(true);
    if (manual) setLastError(null);
    const promise = (async () => {
      let last: CloudSyncRunResult | null = null;
      let nextRequest: { mode: CloudSyncMode; manual: boolean } = { mode, manual };
      try {
        do {
          rerunRef.current = false;
          const request = nextRequest;
          last = await performSync(generation, request.mode, request.manual);
          nextRequest = rerunRequestRef.current ?? { mode, manual };
          rerunRequestRef.current = null;
          if (generationRef.current !== generation || !last) break;
          if (last.status === 'unauthorized' || last.status === 'paused') break;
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
  }, [commitState, performSync]);

  runSyncInternalRef.current = runSyncInternal;

  const runSync = useCallback(() => runSyncInternal('full', { manual: true }), [runSyncInternal]);

  // One persistent auto-push timer instance; the effect below arms/cancels it from schedule state.
  useEffect(() => {
    const timer = new CloudAutoPushTimer({
      now: Date.now,
      setTimeout: (fn, ms) => window.setTimeout(fn, ms),
      clearTimeout: (handle) => window.clearTimeout(handle as number),
    }, () => {
      void runSyncInternalRef.current('full', { manual: false });
    });
    timerRef.current = timer;
    return () => {
      timer.cancel();
      if (timerRef.current === timer) timerRef.current = null;
    };
  }, []);

  // Session changes (sign in / switch account / sign out / expiry) start or stop sync.
  useEffect(() => {
    generationRef.current += 1;
    const generation = generationRef.current;
    activeRunRef.current = null;
    rerunRef.current = false;
    rerunRequestRef.current = null;
    syncingRef.current = false;
    retryAttemptRef.current = 0;
    setSyncing(false);
    setLastError(null);
    setLastAttemptAt(null);
    setActionError(null);
    setActionNotice(null);
    setBusyAction(null);
    setLastUploadResult(null);
    setUploadReportOpen(false);
    if (!session) {
      scheduleRef.current = { dirtySince: null, lastEditAt: null, lastPullAt: null };
      timerRef.current?.cancel();
      meRef.current = null;
      setMe(null);
      setMeError(null);
      setMeLoading(false);
      return;
    }
    const nextState = loadCloudSyncState(undefined, session.user.id);
    scheduleRef.current = scheduleFromState(nextState);
    stateRef.current = nextState;
    const persisted = saveCloudSyncState(nextState);
    setSaveStateWarning(persisted.ok ? null : `Cloud sync state could not be saved in this browser (${persisted.error ?? 'storage unavailable'}). Local builds stay safe; backup timing recovers from your saved builds after reload.`);
    setSyncState(nextState);
    void refreshMe();
    void (async () => {
      if (generationRef.current !== generation) return;
      await runSyncInternal('pull', { manual: false });
      if (generationRef.current !== generation) return;
      // Even when the rate-limited pull is skipped, mark the session check as attempted so the
      // one-time auto-backup opt-in modal can settle.
      setLastAttemptAt((prev) => prev ?? new Date().toISOString());
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.user.id, session?.token]);

  // Close a legacy upload-prompt flag when no candidates remain (already-synced accounts).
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
    () => (session && sessionBuilds ? getUploadCandidates(syncState, sessionBuilds, { limits: syncState.limits ?? me?.limits }) : EMPTY_UPLOAD_CANDIDATES),
    [session, syncState, sessionBuilds, me?.limits],
  );
  const localOnly = useMemo(
    () => (session && sessionBuilds ? getLocalOnlyBuilds(syncState, sessionBuilds, { limits: syncState.limits ?? me?.limits }) : EMPTY_UPLOAD_CANDIDATES),
    [session, syncState, sessionBuilds, me?.limits],
  );
  // Guests and local-only accounts never auto-sync, so skip hashing every local build on each keystroke.
  const pendingRaw = useMemo(
    () => (session && syncState.autoBackup === 'enabled' ? derivePendingChanges(syncState, builds) : EMPTY_PENDING),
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
  const outboxPending = syncState.outbox.length;
  const notBackedUpCount = useMemo(
    () => (session && syncState.autoBackup === 'enabled' ? deriveNotBackedUpIds(syncState, builds).length : 0),
    [session, syncState, builds],
  );
  const pause = syncState.pause;
  const pausedActive = isPauseActive(pause, Date.now());

  // Cross-tab refresh: storage events + BroadcastChannel reload saved sync state (never send here).
  useEffect(() => {
    if (!session) return undefined;
    const accountId = session.user.id;
    const refreshFromStorage = () => {
      if (syncingRef.current) return;
      const fresh = readPersistedCloudSyncState(undefined, accountId);
      if (!fresh) return;
      const current = stateRef.current;
      try {
        if (current && JSON.stringify(current) === JSON.stringify(fresh)) return;
      } catch {
        // Fall through and adopt on unserializable in-memory state.
      }
      applyExternalState(fresh);
    };
    const channel = createCloudSyncChannel(makeSyncSourceId('cloudtab'), (message) => {
      if (message.accountId && message.accountId !== accountId) return;
      refreshFromStorage();
    });
    syncChannelRef.current = channel;
    const onStorage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== CLOUD_SYNC_STORAGE_KEY) return;
      refreshFromStorage();
    };
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('storage', onStorage);
      channel?.close();
      if (syncChannelRef.current === channel) syncChannelRef.current = null;
    };
  }, [session?.user.id, applyExternalState]);

  // Mark edits dirty when the local build library changes (auto-backup enabled only).
  useEffect(() => {
    const prev = prevBuildsRef.current;
    prevBuildsRef.current = builds;
    if (prev === builds) return;
    if (!session || syncState.autoBackup !== 'enabled') return;
    // Edits made during an in-flight sync are reconciled when that run finishes; sync-applied
    // pulls/restores never mark dirty (prevBuildsRef already advanced by the guarded apply).
    if (syncingRef.current || syncApplyingRef.current) return;
    const next = nextDirtyAnchor(stateRef.current, builds, { now: Date.now(), syncApplied: false });
    if (next !== stateRef.current) commitAnchors(next);
  }, [builds, session, syncState.autoBackup, commitAnchors]);

  // Reconcile persisted dirty markers with authoritative pending changes after reloads/syncs.
  useEffect(() => {
    if (!session) return;
    if (syncingRef.current) return;
    const next = reconcileBootAnchors(stateRef.current, builds, Date.now());
    if (next !== stateRef.current) commitAnchors(next);
  }, [session, syncState, syncState.autoBackup, builds, syncing, commitAnchors]);

  // Auto-push scheduler: 5 min trailing idle, capped at 30 min after the first unsynced edit.
  // Retryable failures re-arm with backoff; pause/quota/auth cancel until resolved.
  useEffect(() => {
    const timer = timerRef.current;
    if (!timer) return undefined;
    const decision = armAutoPush({
      enabled: !!session && syncState.autoBackup === 'enabled',
      syncing,
      pauseActive: pausedActive || !!pause,
      lastError,
      pendingCount: pending.pendingCount,
      dirtySince: scheduleRef.current.dirtySince ?? syncState.dirtySince,
      lastEditAt: scheduleRef.current.lastEditAt ?? syncState.lastEditAt,
      retryAttempt: retryAttemptRef.current,
      now: Date.now(),
    });
    if (decision.action === 'cancel') {
      timer.cancel();
      return undefined;
    }
    timer.arm(syncState.dirtySince, syncState.lastEditAt, decision.delayMs);
    return () => timer.cancel();
  }, [
    session, syncState.autoBackup, syncState.dirtySince, syncState.lastEditAt,
    syncing, lastError, pausedActive, pause, pending.pendingCount, lastAttemptAt,
  ]);

  // Retry backoff replays only persisted outbox intents (never auto-enqueues new puts).
  useEffect(() => {
    if (!session) return undefined;
    if (syncing || pausedActive) return undefined;
    if (outboxPending <= 0) return undefined;
    if (lastError && !lastError.retryable) return undefined;
    const attempt = Math.min(retryAttemptRef.current, 4);
    const delay = Math.min(AUTO_RETRY_MAX_MS, AUTO_RETRY_MS * 2 ** attempt);
    const timer = window.setTimeout(() => { void runSyncInternal('outbox', { manual: false }); }, delay);
    return () => window.clearTimeout(timer);
  }, [session, syncing, pausedActive, outboxPending, lastError, runSyncInternal]);

  // Paused (429/503): auto-retry stops; one timer fires when retryAfter/resetsAt passes.
  useEffect(() => {
    if (!session || !pause || pause.kind === 'quota') return undefined;
    const now = Date.now();
    const until = pause.until ?? now + 60_000;
    if (until <= now) return undefined;
    const timer = window.setTimeout(() => {
      const current = loadAuthSession();
      if (!current) return;
      const base = ensureSyncStateForAccount(stateRef.current, current.user.id);
      if (base.pause && base.pause.until !== null && base.pause.until <= Date.now()) {
        commitState({ ...base, pause: null });
      }
      // Pause expiry only refreshes via pull; re-anchor dirty edits so they wait for a fresh idle window.
      if (base.autoBackup === 'enabled' && (scheduleRef.current.dirtySince || scheduleRef.current.lastEditAt)) {
        reanchorDirtyAt(Date.now());
      }
      setLastError(null);
      const refreshed = ensureSyncStateForAccount(stateRef.current, current.user.id);
      if (shouldBackgroundPull(refreshed, Date.now())) {
        void runSyncInternal('pull', { manual: false });
      }
    }, Math.min(until - now + 250, 2_147_483_000));
    return () => window.clearTimeout(timer);
  }, [session, pause, commitState, reanchorDirtyAt, runSyncInternal]);

  // Reconnect / returning to the tab only does a rate-limited pull-only refresh. Going online
  // clears a retryable error so pending local edits auto-push/settle without manual Sync now.
  useEffect(() => {
    const pullIfDue = () => {
      if (!sessionRef.current) return;
      const state = stateRef.current;
      if (!shouldBackgroundPull(state, Date.now())) return;
      void runSyncInternal('pull', { manual: false });
    };
    const onOnline = () => {
      retryAttemptRef.current = 0;
      setLastError((prev) => (prev && prev.retryable ? null : prev));
      pullIfDue();
    };
    const onVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') pullIfDue();
    };
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [runSyncInternal]);

  const uploadLocal = useCallback(async (ids?: string[]): Promise<CloudUploadResult | null> => {
    const current = loadAuthSession();
    if (!current) return null;
    const generation = generationRef.current;
    setBusyAction('upload');
    setActionError(null);
    setActionNotice(null);
    setUploadReportOpen(false);
    try {
      const base = ensureSyncStateForAccount(stateRef.current, current.user.id);
      const cleared = clearPauseForRetry(base);
      const result = await withCloudSyncLock(async () => {
        const fresh = readPersistedCloudSyncState(undefined, current.user.id);
        if (fresh) applyExternalState(fresh);
        const freshBuilds = await readFreshLocalBuilds();
        if (freshBuilds !== null) buildsRef.current = freshBuilds;
        const stateForUpload = applyScheduleToState(
          fresh ? ensureSyncStateForAccount(fresh, current.user.id) : cleared,
          scheduleRef.current,
        );
        return uploadLocalBuildsToCloud({
          accountId: current.user.id,
          api: createCloudSyncApi(),
          state: stateForUpload,
          saveState: (next) => {
            if (generationRef.current !== generation || !loadAuthSession()) return;
            commitState(next);
          },
          readBuilds: () => buildsRef.current,
          applyMutations: async (mutations) => {
            if (generationRef.current !== generation || !loadAuthSession()) return false;
            const outcome = await applySyncedBuildsGuarded((currentBuilds) => applyLocalMutations(currentBuilds, mutations));
            return outcome.persisted;
          },
          isActive: () => generationRef.current === generation && !!loadAuthSession(),
          limits: meRef.current?.limits,
        });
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
  }, [applyExternalState, applySyncedBuildsGuarded, commitState, refreshMe]);

  const setAutoBackup = useCallback(async (choice: 'enabled' | 'local_only') => {
    const current = loadAuthSession();
    if (!current) return;
    setAutoBackupChoiceEngine({
      accountId: current.user.id,
      state: ensureSyncStateForAccount(stateRef.current, current.user.id),
      saveState: (state) => commitState(state),
    }, choice);
    if (choice === 'enabled') {
      setActionNotice('Automatic backup is on — local builds upload now; edits back up after 5 minutes without edits.');
      setActionError(null);
      setLastError(null);
      await runSyncInternal('full', { manual: true });
    } else {
      setActionNotice('Local-only: builds stay in this browser. You can turn automatic backup on any time.');
      setActionError(null);
    }
  }, [commitState, runSyncInternal]);

  const dismissPrompt = useCallback(() => {
    const current = loadAuthSession();
    if (!current) return;
    void setAutoBackup('local_only');
  }, [setAutoBackup]);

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
          const outcome = await applySyncedBuildsGuarded((currentBuilds) => applyLocalMutations(currentBuilds, mutations));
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
  }, [applySyncedBuildsGuarded, commitState, refreshMe]);

  /** Enqueues an explicit restore/purge mutation, runs sync, and maps the per-item outcome. */
  const runExplicitMutation = useCallback(async (input: {
    op: 'restore' | 'purge';
    buildId: string;
    baseVersion?: number | null;
    version?: number;
    fromTrash?: boolean;
    title?: string;
  }): Promise<CloudBackupActionOutcome> => {
    const current = loadAuthSession();
    if (!current) return { status: 'unauthorized', message: 'Sign in again.' };
    const generation = generationRef.current;
    setBusyAction('backup');
    setActionError(null);
    setActionNotice(null);
    try {
      // Let any in-flight sync finish before enqueueing so its state snapshot cannot drop the intent.
      if (activeRunRef.current) {
        try { await activeRunRef.current; } catch { /* ignore */ }
      }
      if (generationRef.current !== generation) {
        return { status: 'error', message: 'Sync was interrupted.' };
      }
      let base = ensureSyncStateForAccount(stateRef.current, current.user.id);
      const cleared = clearPauseForRetry(base);
      base = cleared;
      const local = buildsRef.current.find((build) => build.id === input.buildId) ?? null;
      const hash = local ? hashBuild(local) : base.builds[input.buildId]?.hash ?? '';
      const enq = enqueueExplicitMutation(base, {
        op: input.op,
        buildId: input.buildId,
        baseVersion: input.baseVersion,
        version: input.version,
        fromTrash: input.fromTrash,
        title: input.title ?? local?.name ?? base.builds[input.buildId]?.title ?? '',
        hash,
      });
      commitState(enq.state);
      const run = await runSyncInternal('full', { manual: true });
      if (!run || generationRef.current !== generation) {
        return { status: 'error', clientMutationId: enq.entry.clientMutationId, message: 'Sync was interrupted.' };
      }
      const cmid = enq.entry.clientMutationId;
      const result = run.mutationResults[cmid];
      if (result) {
        if (result.ok) {
          return { status: 'ok', clientMutationId: cmid, item: result.item };
        }
        if (result.status === 409 && result.error === 'version_conflict' && result.server) {
          return { status: 'conflict', clientMutationId: cmid, server: result.server, message: result.message };
        }
        if (result.status === 410) {
          return {
            status: 'expired',
            clientMutationId: cmid,
            message: result.message || 'That version or trash item has expired and can no longer be restored.',
          };
        }
        if (result.status === 404) {
          return { status: 'not_found', clientMutationId: cmid, message: result.message || 'That cloud build was not found.' };
        }
        if (result.status === 401 || result.status === 403) {
          return { status: 'unauthorized', clientMutationId: cmid, message: 'Your session expired — sign in again.' };
        }
        if (result.status === 429 || result.status === 503) {
          return {
            status: 'paused',
            clientMutationId: cmid,
            message: result.message || run.error?.message || 'Cloud backup is temporarily paused.',
            error: result.error,
          };
        }
        if (result.status >= 500) {
          return {
            status: 'offline',
            clientMutationId: cmid,
            message: result.message || 'Cloud sync is temporarily unavailable — retry in a moment.',
          };
        }
        return {
          status: 'error',
          clientMutationId: cmid,
          error: result.error,
          message: result.message || describeAccountError({
            ok: false,
            error: result.error ?? 'restore_failed',
            status: result.status,
            ...(result.scope ? { scope: result.scope } : {}),
            limits: run.state.limits ?? undefined,
          }),
        };
      }
      if (run.status === 'paused') {
        return { status: 'paused', clientMutationId: cmid, message: run.error?.message ?? run.state.pause?.message ?? 'Cloud backup is temporarily paused.' };
      }
      if (run.status === 'unauthorized') {
        return { status: 'unauthorized', clientMutationId: cmid, message: run.error?.message };
      }
      if (run.status === 'offline') {
        return { status: 'offline', clientMutationId: cmid, message: run.error?.message ?? 'Network unavailable — retry in a moment.' };
      }
      return {
        status: 'error',
        clientMutationId: cmid,
        message: run.error?.message ?? 'The cloud request did not complete — retry sync.',
      };
    } finally {
      if (generationRef.current === generation) setBusyAction(null);
    }
  }, [commitState, runSyncInternal]);

  const restoreVersion = useCallback(async (id: string, version: number, title?: string, explicitBaseVersion?: number): Promise<CloudBackupActionOutcome> => {
    const state = stateRef.current;
    const baseVersion = explicitBaseVersion ?? state.builds[id]?.version;
    if (!baseVersion) {
      return { status: 'error', message: 'Sync this build before restoring a version, then try again.' };
    }
    const outcome = await runExplicitMutation({ op: 'restore', buildId: id, version, baseVersion, title });
    if (outcome.status === 'ok') {
      setActionNotice(`Restored version v${version} to your cloud copy and this device.`);
      await refreshMe();
    } else if (outcome.status === 'conflict') {
      setActionNotice(`The cloud copy changed (v${outcome.server?.version ?? '?'}). Choose how to continue.`);
    } else if (outcome.message) {
      setActionError(outcome.message);
      if (outcome.status === 'offline') setLastError({ error: outcome.error ?? 'network_error', message: outcome.message, retryable: true });
    }
    return outcome;
  }, [refreshMe, runExplicitMutation]);

  const restoreFromTrash = useCallback(async (id: string, baseVersion: number, title?: string): Promise<CloudBackupActionOutcome> => {
    const outcome = await runExplicitMutation({ op: 'restore', buildId: id, fromTrash: true, baseVersion, title });
    if (outcome.status === 'ok') {
      setActionNotice(`Restored “${title || outcome.item?.title || id}” from trash to your cloud library and this device.`);
      await refreshMe();
    } else if (outcome.status === 'conflict') {
      setActionNotice('That build is no longer in trash — a cloud copy exists. Choose how to continue.');
    } else if (outcome.message) {
      setActionError(outcome.message);
      if (outcome.status === 'offline') setLastError({ error: outcome.error ?? 'network_error', message: outcome.message, retryable: true });
    }
    return outcome;
  }, [refreshMe, runExplicitMutation]);

  const purgeTrash = useCallback(async (id: string, title?: string): Promise<CloudBackupActionOutcome> => {
    const outcome = await runExplicitMutation({ op: 'purge', buildId: id, title });
    if (outcome.status === 'ok') {
      setActionNotice(`Deleted “${title || id}” from trash forever.`);
      await refreshMe();
    } else if (outcome.message) {
      setActionError(outcome.message);
    }
    return outcome;
  }, [refreshMe, runExplicitMutation]);

  const useServerCopy = useCallback(async (item: CloudBuildItem): Promise<boolean> => {
    const current = loadAuthSession();
    if (!current) return false;
    const serverBuild = cloudItemToBuild(item);
    if (!serverBuild) {
      setActionError('The cloud copy could not be read on this device.');
      return false;
    }
    const appliedBuild = stampAppliedBuild(serverBuild, Date.now());
    const outcome = await applySyncedBuildsGuarded((currentBuilds) => applyLocalMutations(currentBuilds, [{ type: 'upsert', build: appliedBuild }]));
    if (!outcome.persisted) {
      setActionError('Could not save synced builds on this device. Free some space and retry.');
      return false;
    }
    buildsRef.current = outcome.builds;
    prevBuildsRef.current = outcome.builds;
    const base = ensureSyncStateForAccount(stateRef.current, current.user.id);
    const hash = hashBuild(appliedBuild);
    const next: CloudSyncState = {
      ...base,
      builds: {
        ...base.builds,
        [item.id]: {
          version: item.version,
          hash,
          serverUpdatedAt: item.updatedAt,
          deleted: false,
          title: item.title,
        },
      },
      conflicts: Object.fromEntries(Object.entries(base.conflicts).filter(([id]) => id !== item.id)),
      failed: Object.fromEntries(Object.entries(base.failed).filter(([id]) => id !== item.id)),
      dismissed: Object.fromEntries(Object.entries(base.dismissed).filter(([id]) => id !== item.id)),
    };
    commitState(next);
    setActionNotice(`Cloud copy “${item.title || serverBuild.name}” v${item.version} saved to this device.`);
    await refreshMe();
    return true;
  }, [applySyncedBuildsGuarded, commitState, refreshMe]);

  const fetchVersions = useCallback((id: string) => listBuildVersions(id), []);
  const fetchVersionDetail = useCallback((id: string, version: number) => getBuildVersion(id, version), []);
  const fetchTrash = useCallback(() => listTrash(), []);
  const fetchTrashDetail = useCallback((id: string) => getTrashItem(id), []);

  const clearActionFeedback = useCallback(() => {
    setActionNotice(null);
    setActionError(null);
  }, []);

  const dismissUploadReport = useCallback(() => setUploadReportOpen(false), []);

  const usage = syncState.usage ?? me?.usage ?? null;
  const limits = syncState.limits ?? me?.limits ?? null;
  const global = syncState.global ?? me?.global ?? null;
  const daily = syncState.daily ?? me?.daily ?? null;
  const paused = isPauseActive(syncState.pause, Date.now()) || global?.paused === true;

  const value = useMemo<CloudSyncContextValue>(() => ({
    session,
    user: session?.user ?? null,
    syncState,
    syncing,
    busyAction,
    lastError,
    lastAttemptAt,
    pending,
    outboxPending,
    notBackedUpCount,
    saveStateWarning,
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
    autoBackup: syncState.autoBackup,
    usage,
    limits,
    global,
    daily,
    paused,
    refreshMe,
    refreshUsage,
    syncNow: runSync,
    uploadLocal,
    dismissPrompt,
    setAutoBackup,
    resolveConflict,
    restoreVersion,
    restoreFromTrash,
    purgeTrash,
    useServerCopy,
    fetchVersions,
    fetchVersionDetail,
    fetchTrash,
    fetchTrashDetail,
    clearActionFeedback,
    dismissUploadReport,
  }), [
    session, syncState, syncing, busyAction, lastError, lastAttemptAt, pending, outboxPending, notBackedUpCount,
    saveStateWarning, uploadCandidates, localOnly, conflicts, me, meLoading, meError, actionNotice, actionError,
    lastUploadResult, uploadReportOpen, usage, limits, global, daily, paused, refreshMe, refreshUsage, runSync,
    uploadLocal, dismissPrompt, setAutoBackup, resolveConflict, restoreVersion, restoreFromTrash, purgeTrash,
    useServerCopy, fetchVersions, fetchVersionDetail, fetchTrash, fetchTrashDetail, clearActionFeedback,
    dismissUploadReport,
  ]);

  const shellValue = useMemo<CloudSyncShellValue>(() => ({
    session,
    user: session?.user ?? null,
    syncState,
    syncing,
    conflicts,
    pending,
    outboxPending,
    notBackedUpCount,
    saveStateWarning,
    lastError,
    syncNow: runSync,
  }), [session, syncState, syncing, conflicts, pending, outboxPending, notBackedUpCount, saveStateWarning, lastError, runSync]);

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

/** Global prompts: one-time auto-backup opt-in, upload report, and out-of-profile conflicts. */
function CloudSyncOverlays() {
  const {
    session, syncState, uploadCandidates, setAutoBackup, busyAction,
    conflicts, resolveConflict, actionError, lastUploadResult, uploadReportOpen, dismissUploadReport,
    syncing, lastAttemptAt,
  } = useCloudSync();
  const builds = useBuildsList();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [dismissedConflictSig, setDismissedConflictSig] = useState<string | null>(null);

  const conflictSig = conflicts.map((c) => `${c.id}:${c.server.version}`).join('|');
  useEffect(() => {
    if (conflicts.length === 0) setDismissedConflictSig(null);
  }, [conflicts.length]);

  // One-time per-account/device opt-in modal; on /profile the inline card handles the choice.
  const optInOpen = !!session && syncState.autoBackup === 'unset' && !syncing && lastAttemptAt !== null && pathname !== '/profile';
  const readyCount = uploadCandidates.filter((c) => c.status === 'ready').length;
  const reportOpen = uploadReportOpen && !!lastUploadResult && !optInOpen;
  const showConflictModal = !!session && !optInOpen && !reportOpen
    && pathname !== '/profile' && conflicts.length > 0 && dismissedConflictSig !== conflictSig;
  const primaryConflict = conflicts[0] ?? null;
  const localBuildCount = builds.length;
  const totalBytes = uploadCandidates.reduce((sum, c) => sum + c.sizeBytes, 0);

  const goProfile = () => {
    if (conflictSig) setDismissedConflictSig(conflictSig);
    navigate('/profile');
  };

  return (
    <>
      <Modal
        open={optInOpen}
        onClose={() => {
          // Closing/Esc is safe: nothing uploads and the account stays local-only (can enable later).
          if (busyAction === null && !syncing) void setAutoBackup('local_only');
        }}
        title="Turn on automatic backup?"
        subtitle="One-time choice for this account on this device."
        size="md"
        footer={(
          <>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              disabled={busyAction !== null || syncing}
              onClick={() => { void setAutoBackup('local_only'); }}
            >
              Local-only
            </button>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={busyAction !== null || syncing}
              onClick={() => { void setAutoBackup('enabled'); }}
            >
              <CloudUpload size={13} aria-hidden="true" />
              {busyAction === 'upload' ? 'Uploading…' : 'Turn on automatic backup'}
            </button>
          </>
        )}
      >
        <div className="account-modal-body">
          <p className="account-note">
            Automatic backup uploads <strong>all {localBuildCount} local build{localBuildCount === 1 ? '' : 's'}</strong> to your
            account now. After that, edits save locally instantly and back up to the cloud automatically after 5 minutes
            without edits (or within 30 minutes of continuous editing). Free-tier cloud storage is limited
            (150 builds, 4 MB active, 16 MB total); usage is always shown in Storage Health and your local library is never touched.
          </p>
          {uploadCandidates.length > 0 ? <UploadCandidateList candidates={uploadCandidates} compact /> : (
            <p className="account-empty">No local builds to upload yet — new builds will back up automatically.</p>
          )}
          <p className="account-hint">
            {localBuildCount > 0 ? `${(totalBytes / 1024).toFixed(1)} KB total · ` : ''}
            {readyCount < uploadCandidates.length && uploadCandidates.length > 0
              ? 'Builds marked too large or invalid stay in your local library and are reported.'
              : 'Choose Local-only to keep every build in this browser; you can turn automatic backup on later from Account or Settings → Storage Health.'}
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
  const { session, syncing, conflicts, lastError, pending, outboxPending, notBackedUpCount, syncState } = useCloudSyncStatus();
  if (!session) return { label: 'Not signed in', tone: 'idle' };
  if (syncState.autoBackup === 'local_only') return { label: 'Local-only', tone: 'idle' };
  if (syncState.autoBackup === 'unset') return { label: 'Backup not chosen', tone: 'warn' };
  if (isPauseActive(syncState.pause, Date.now())) {
    return { label: syncState.pause?.kind === 'quota' ? 'Cloud full — local only' : 'Cloud paused', tone: 'warn' };
  }
  if (syncing) return { label: 'Syncing…', tone: 'idle' };
  if (conflicts.length > 0) return { label: `${conflicts.length} conflict${conflicts.length === 1 ? '' : 's'}`, tone: 'danger' };
  if (lastError) return { label: lastError.retryable ? 'Offline — changes pending' : 'Sync error', tone: 'warn' };
  if (outboxPending > 0) return { label: `${outboxPending} queued change${outboxPending === 1 ? '' : 's'}`, tone: 'warn' };
  if (pending.pendingCount > 0) {
    const count = pending.pendingCount;
    return { label: `${count} change${count === 1 ? '' : 's'} pending`, tone: 'warn' };
  }
  if (notBackedUpCount > 0) return { label: `${notBackedUpCount} not backed up`, tone: 'warn' };
  if (!syncState.initialized) return { label: 'Not synced yet', tone: 'idle' };
  return { label: 'Synced', tone: 'ok' };
}

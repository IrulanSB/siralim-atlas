import { Fragment, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Cloud, Database, Download, FileJson, Sparkles, Trash2, Upload } from 'lucide-react';
import { Modal } from '../../components/ui';
import { useBuilds, useBuildsPersistenceMode } from '../../lib/store';
import type { Build } from '../../lib/types';
import { readSaveIndicatorFromStorage } from '../../lib/saveStatus';
import {
  dismissInstallHint, ensureAutoPersistenceBoot, ensureInstallPromptCapture, getAutoPersistSnapshot,
  getInstallHintContent, getInstallPromptSnapshot, initInstallPromptCapture, isInstallHintDismissed,
  promptInstallApp, subscribeAutoPersist, subscribeInstallPrompt,
} from '../../lib/storageHints';
import { useCloudSync } from '../account/CloudSyncProvider';
import { describeCloudStatus, formatResetsAt, type CloudStatusLineInput } from '../account/accountHelpers';
import { buildCloudHealthRows, buildStorageHealthTiles, cloudDailyLine, persistenceModeLabel, summarizeCloudUsage } from './storageHealth';
import { cancelAllAndClearOptimizerData } from '../../lib/optimizeJobs';
import { clearPersistedOptimizeJobsIdb } from '../../lib/optimizeJobsCore';
import { clearIruApiCache } from '../../lib/iruApi';
import { clearReceiptSnapshots, hydrateReceiptSnapshots } from '../../lib/submissions';
import { freeSpaceSafely, formatFreedBytes } from '../../lib/storageCleanup';
import { idbClear } from '../../lib/idbStore';
import {
  BUILDS_SNAPSHOT_LIMIT, clearBuildsDatabase, restoreBuildsSnapshot, type BuildsSnapshot,
} from '../../lib/buildsIdb';
import { broadcastBuildsChange, subscribeBuildsDataEvents } from '../../lib/buildsSync';
import {
  APP_VERSION, applyBackup, downloadBackup, exportBackup, resetLocalData,
  summarizeBackup, validateBackup, type BackupSummary, type BackupV1,
} from '../../lib/backup';
import {
  backupSummaryLine, buildNamesPreview, formatBackupDate, formatBytes, formatDateTime, pluralize,
  getLocalStorageSafe, getSessionStorageSafe,
} from './settingsUtils';
import {
  clearSessionStorage, clearSpriteCaches, clearTableGroup, readAppShellCacheNames, readLastExport,
  readIdbStorageStats, readLocalStorageUsage, readSessionStorageStats, readSpriteCacheNames,
  readStorageBreakdown, mergeStorageBreakdownWithIdb, resetSettingsKeepBuilds,
  restoreStorageSnapshot, snapshotAllLocalPrefKeys, snapshotLocalKeys, snapshotSessionKeys, writeLastExport,
  EXPORT_REMINDER_DAYS, getBrowserStorageManager,
  readBrowserPersistStatus, readBrowserStorageEstimate, readExportReminder,
  type BrowserPersistState, type BrowserStorageEstimate, type IdbStorageStats, type StorageGroupStats,
  type StorageTableGroupId,
} from './settingsDataTools';
import {
  InfoTip, InlineConfirm, SettingsSectionHeader, type SettingsToastInput,
} from './SettingsControls';
import { BrowserStorageCard, InstallAppCard, SnapshotsList } from './storageCards';
import { settingsSectionDomId } from './settingsSections';

function reloadHome(): void {
  try {
    window.location.hash = '#/';
  } catch {
    // Ignore; reload still lands on the current hash.
  }
  window.location.reload();
}

interface ImportPreview {
  fileName: string;
  backup: BackupV1;
  summary: BackupSummary;
  ignoredPrefCount: number;
}

interface TableRowModel {
  id: StorageTableGroupId | 'sprites' | 'appShell';
  label: string;
  description: string;
  countLabel: string;
  sizeLabel: string;
  clearable: boolean;
  canClear: boolean;
  stats: StorageGroupStats;
}

export interface StorageSectionProps {
  refreshKey: number;
  onDataChanged: () => void;
  onNotify: (toast: SettingsToastInput) => void;
}

export function StorageSection({ refreshKey, onDataChanged, onNotify }: StorageSectionProps) {
  const {
    builds, deleteBuild, saveStatuses, replaceAllBuilds, flushPendingBuilds, createSnapshot, listSnapshots,
  } = useBuilds();
  const persistenceMode = useBuildsPersistenceMode();
  const cloud = useCloudSync();
  const saveStatusesRef = useRef(saveStatuses);
  saveStatusesRef.current = saveStatuses;
  const installState = useSyncExternalStore(subscribeInstallPrompt, getInstallPromptSnapshot, getInstallPromptSnapshot);
  const autoPersist = useSyncExternalStore(subscribeAutoPersist, getAutoPersistSnapshot, getAutoPersistSnapshot);
  const [hintDismissed, setHintDismissed] = useState(() => isInstallHintDismissed());
  const [showDismissedHint, setShowDismissedHint] = useState(false);
  const [installBusy, setInstallBusy] = useState(false);
  const [installNote, setInstallNote] = useState<string | null>(null);
  const [, setHealthTick] = useState(0);

  const [rev, setRev] = useState(0);
  const [idbStats, setIdbStats] = useState<IdbStorageStats | null>(null);
  const [freeBusy, setFreeBusy] = useState(false);
  const [optimizerBusy, setOptimizerBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cacheNote, setCacheNote] = useState<string | null>(null);
  const [importPreview, setImportPreview] = useState<ImportPreview | null>(null);
  const [applying, setApplying] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [cacheBusy, setCacheBusy] = useState(false);
  const [spriteCaches, setSpriteCaches] = useState<string[] | null | undefined>(undefined);
  const [shellCaches, setShellCaches] = useState<string[] | null | undefined>(undefined);
  const [deleteAllOpen, setDeleteAllOpen] = useState(false);
  const [deleteAllBusy, setDeleteAllBusy] = useState(false);
  const [deleteAllNote, setDeleteAllNote] = useState<string | null>(null);
  const [deleteAllError, setDeleteAllError] = useState<string | null>(null);
  const [browserEstimate, setBrowserEstimate] = useState<BrowserStorageEstimate | null>(null);
  const [checkedPersistStatus, setCheckedPersistStatus] = useState<BrowserPersistState | null>(null);
  const [snapshots, setSnapshots] = useState<BuildsSnapshot[]>([]);
  const [snapshotsLoaded, setSnapshotsLoaded] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<BuildsSnapshot | null>(null);
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const bump = useCallback(() => {
    setRev((n) => n + 1);
    onDataChanged();
  }, [onDataChanged]);

  const refreshCacheInfo = useCallback(async () => {
    try {
      const [sprites, shells] = await Promise.all([readSpriteCacheNames(), readAppShellCacheNames()]);
      setSpriteCaches(sprites);
      setShellCaches(shells);
    } catch {
      setSpriteCaches(null);
      setShellCaches(null);
    }
  }, []);

  const refreshIdbInfo = useCallback(async () => {
    try {
      setIdbStats(await readIdbStorageStats());
    } catch {
      setIdbStats(null);
    }
  }, []);

  const refreshBrowserStorage = useCallback(async () => {
    try {
      const manager = getBrowserStorageManager();
      const [estimate, status] = await Promise.all([
        readBrowserStorageEstimate(manager),
        readBrowserPersistStatus(manager),
      ]);
      setBrowserEstimate(estimate);
      setCheckedPersistStatus(status);
    } catch {
      setBrowserEstimate({ supported: false, usageBytes: null, quotaBytes: null, percent: null });
      setCheckedPersistStatus('unsupported');
    }
  }, []);

  useEffect(() => {
    void refreshCacheInfo();
  }, [refreshCacheInfo, refreshKey]);

  useEffect(() => {
    void refreshIdbInfo();
    void refreshBrowserStorage();
    void hydrateReceiptSnapshots();
  }, [refreshIdbInfo, refreshBrowserStorage, refreshKey, rev]);

  useEffect(() => subscribeBuildsDataEvents((message) => {
    // Another tab changed builds/snapshots (e.g. delete/undo/pre-delete snapshot): refresh lists.
    if (message.type === 'snapshots-changed' || message.type === 'builds-changed'
      || message.type === 'builds-replaced' || message.type === 'builds-recovered') {
      setRev((n) => n + 1);
    }
  }), []);

  useEffect(() => {
    ensureInstallPromptCapture();
    // Boot idempotently shares the app-wide auto-persist attempt (once per app load).
    void ensureAutoPersistenceBoot();
  }, []);

  // Light tick so journal/save indicator + relative cloud status stay current while Settings is open.
  useEffect(() => {
    const id = window.setInterval(() => setHealthTick((n) => n + 1), 1500);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => subscribeInstallPrompt(() => {
    setHintDismissed(isInstallHintDismissed());
  }), []);

  useEffect(() => {
    let alive = true;
    void listSnapshots().then(
      (list) => {
        if (!alive) return;
        setSnapshots(list);
        setSnapshotsLoaded(true);
      },
      () => {
        if (!alive) return;
        setSnapshots([]);
        setSnapshotsLoaded(true);
      },
    );
    return () => { alive = false; };
  }, [listSnapshots, refreshKey, rev]);

  /* Wait for the builds store's debounced write to finish so import/reset cannot be overwritten. */
  const waitForPendingSaves = useCallback(async () => {
    const deadline = Date.now() + 2500;
    while (Date.now() < deadline) {
      const pending = Object.values(saveStatusesRef.current).some((status) => status.state === 'saving');
      if (!pending) break;
      await new Promise<void>((resolve) => { window.setTimeout(resolve, 50); });
    }
    try { await flushPendingBuilds(); } catch { /* best-effort */ }
    await new Promise<void>((resolve) => { window.setTimeout(resolve, 30); });
  }, [flushPendingBuilds]);

  /**
   * Optimizer data clear: use the OptimizeJobs helper so active/paused/queued jobs and workers
   * are cancelled, the strip and persisted queue/results are cleared, and mounted Optimize
   * pages drop their in-memory snapshots so nothing re-persists after the clear.
   */
  const clearOptimizeJobsNow = useCallback(() => {
    try {
      cancelAllAndClearOptimizerData();
    } catch {
      // Even if the provider is absent, persisted queue/results are cleared by the helper.
    }
  }, []);

  const local = getLocalStorageSafe();
  const session = getSessionStorageSafe();
  const breakdown = mergeStorageBreakdownWithIdb(readStorageBreakdown(local), idbStats);
  const usage = readLocalStorageUsage(local);
  const lastExport = readLastExport(local);
  const nowMs = Date.now();
  const exportReminder = readExportReminder(local, nowMs);
  const sessionStats = readSessionStorageStats(session);
  const saveIndicator = readSaveIndicatorFromStorage(local, saveStatuses);
  const cloudStatusInput: CloudStatusLineInput = {
    signedIn: !!cloud.session,
    autoBackup: cloud.autoBackup,
    syncing: cloud.syncing,
    initialized: cloud.syncState.initialized,
    lastSyncedAt: cloud.syncState.lastSyncedAt,
    outboxPending: cloud.outboxPending,
    pendingChanges: cloud.pending.pendingCount,
    dirtySince: cloud.syncState.dirtySince,
    lastEditAt: cloud.syncState.lastEditAt,
    notBackedUp: cloud.notBackedUpCount,
    guardedDeletes: cloud.pending.guardedDeleteIds.length,
    pause: cloud.syncState.pause,
    global: cloud.global,
    lastError: cloud.lastError,
    daily: cloud.daily,
    now: nowMs,
  };
  const cloudStatus = describeCloudStatus(cloudStatusInput);
  const persistStatus: BrowserPersistState | null = autoPersist.status !== 'unknown'
    ? autoPersist.status
    : checkedPersistStatus;
  const healthTiles = buildStorageHealthTiles({
    saveIndicator,
    persistStatus,
    persistenceMode,
    buildCount: builds.length,
    snapshotCount: snapshots.length,
    snapshotLimit: BUILDS_SNAPSHOT_LIMIT,
    exportReminder,
    cloudStatus: cloudStatusInput,
    now: nowMs,
  });
  const cloudUsageRows = cloud.usage ? buildCloudHealthRows(cloud.usage, cloud.limits) : [];
  const cloudSummary = summarizeCloudUsage(cloud.usage, cloud.limits);
  const cloudPauseActive = cloud.global?.paused === true
    || (!!cloud.syncState.pause && (cloud.syncState.pause.until === null || cloud.syncState.pause.until > nowMs));
  const cloudPauseUntil = formatResetsAt(cloud.syncState.pause?.resetsAt ?? cloud.global?.resetsAt);
  const installHint = getInstallHintContent(installState.platform);
  const savePipelineStates: { id: string; label: string; active: boolean }[] = [
    { id: 'saved', label: 'Saved', active: saveIndicator.kind === 'saved' },
    { id: 'saving', label: 'Saving…', active: saveIndicator.kind === 'saving' },
    { id: 'journal', label: saveIndicator.kind === 'journal' ? `Journal ${saveIndicator.pendingJournalOps} pending` : 'Journal pending', active: saveIndicator.kind === 'journal' },
    { id: 'error', label: 'Not saved', active: saveIndicator.kind === 'error' },
  ];

  const handleInstall = async () => {
    if (installBusy) return;
    setInstallBusy(true);
    setInstallNote(null);
    const outcome = await promptInstallApp();
    setInstallBusy(false);
    if (outcome === 'accepted') setInstallNote('Installed — opening as an app. Back up or sync builds so the installed app can restore them.');
    else if (outcome === 'dismissed') setInstallNote('Install prompt dismissed. You can install later from this panel.');
    else setInstallNote('Install prompt is not available right now — use your browser menu.');
  };

  const handleDismissInstallHint = () => {
    dismissInstallHint();
    setHintDismissed(true);
    setShowDismissedHint(false);
  };

  const tableRows: TableRowModel[] = breakdown.rows.map((row) => {
    const stats: StorageGroupStats = { count: row.count, bytes: row.bytes, keys: row.keys };
    if (row.id === 'builds') {
      return {
        id: row.id,
        label: row.label,
        description: row.description,
        countLabel: pluralize(builds.length, 'build'),
        sizeLabel: formatBytes(row.bytes),
        clearable: true,
        canClear: builds.length > 0,
        stats,
      };
    }
    return {
      id: row.id,
      label: row.label,
      description: row.description,
      countLabel: pluralize(row.count, 'entry', 'entries'),
      sizeLabel: formatBytes(row.bytes),
      clearable: row.id !== 'account',
      canClear: row.count > 0,
      stats,
    };
  });

  tableRows.push({
    id: 'session',
    label: 'Session data',
    description: 'Session-only compare picks, Playbook snapshots, scenario recipes and clipboard.',
    countLabel: pluralize(sessionStats.count, 'entry', 'entries'),
    sizeLabel: formatBytes(sessionStats.bytes),
    clearable: true,
    canClear: sessionStats.count > 0,
    stats: sessionStats,
  });

  const spriteCountLabel = spriteCaches === undefined
    ? '…'
    : spriteCaches === null
      ? '—'
      : spriteCaches.length === 0
        ? 'None'
        : pluralize(spriteCaches.length, 'cache');
  const shellCountLabel = shellCaches === undefined
    ? '…'
    : shellCaches === null
      ? '—'
      : shellCaches.length === 0
        ? 'None'
        : pluralize(shellCaches.length, 'cache');

  tableRows.push({
    id: 'sprites',
    label: 'Sprite image cache',
    description: 'Cached sprites and icons; the app-shell precache is kept.',
    countLabel: spriteCountLabel,
    sizeLabel: '—',
    clearable: true,
    canClear: Array.isArray(spriteCaches) && spriteCaches.length > 0,
    stats: { count: Array.isArray(spriteCaches) ? spriteCaches.length : 0, bytes: 0, keys: [] },
  });

  tableRows.push({
    id: 'appShell',
    label: 'Offline app-shell cache',
    description: 'Stored by the browser for offline use; clear site data in browser settings.',
    countLabel: shellCountLabel,
    sizeLabel: '—',
    clearable: false,
    canClear: false,
    stats: { count: Array.isArray(shellCaches) ? shellCaches.length : 0, bytes: 0, keys: [] },
  });

  const exportBackupFile = (): { ok: true; line: string } | { ok: false; error: string } => {
    try {
      const backup = exportBackup(window.localStorage, builds, { appVersion: APP_VERSION });
      downloadBackup(backup);
      const exported = summarizeBackup(backup);
      writeLastExport(getLocalStorageSafe(), new Date());
      return { ok: true, line: backupSummaryLine(exported) };
    } catch {
      return { ok: false, error: 'Could not create the backup file on this device.' };
    }
  };

  const ok = (text: string) => {
    setError(null);
    setNotice(text);
    onNotify({ message: text });
  };

  const handleExport = () => {
    setError(null);
    setNotice(null);
    const result = exportBackupFile();
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setNotice(`Backup exported: ${result.line}.`);
    bump();
  };

  const handleFreeSpace = async () => {
    if (freeBusy) return;
    setFreeBusy(true);
    setError(null);
    try {
      const result = await freeSpaceSafely(getLocalStorageSafe(), {
        knownBuildIds: builds.map((b) => b.id),
      });
      await refreshIdbInfo();
      bump();
      const message = result.freedItems > 0
        ? `Freed ${formatFreedBytes(result.freedBytes)} (${pluralize(result.freedItems, 'item')}) safely; builds and receipts kept.`
        : 'Nothing to free — no regenerable data found.';
      ok(message);
    } catch {
      setError('Could not free local space on this device.');
    } finally {
      setFreeBusy(false);
    }
  };

  const handleClearOptimizerData = async () => {
    if (optimizerBusy) return;
    setOptimizerBusy(true);
    setError(null);
    try {
      const localStore = getLocalStorageSafe();
      const beforeLocal = readStorageBreakdown(localStore).rows.find((r) => r.id === 'optimizer')?.count ?? 0;
      const beforeIdb = idbStats?.optimizer.count ?? 0;
      clearOptimizeJobsNow();
      await clearPersistedOptimizeJobsIdb();
      const removed = clearTableGroup('optimizer', localStore, null);
      await refreshIdbInfo();
      bump();
      ok(beforeLocal + beforeIdb > 0 || removed.length > 0
        ? 'Optimizer data and results cleared.'
        : 'Nothing to clear in optimizer data.');
    } finally {
      setOptimizerBusy(false);
    }
  };

  const openFilePicker = () => {
    setError(null);
    setNotice(null);
    setCacheNote(null);
    fileInputRef.current?.click();
  };

  const onImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setNotice(null);
    setImportPreview(null);
    let text: string;
    try {
      text = await file.text();
    } catch {
      setError('That file could not be read.');
      return;
    }
    const result = validateBackup(text);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setImportPreview({
      fileName: file.name,
      backup: result.backup,
      summary: result.summary,
      ignoredPrefCount: result.ignoredPrefCount,
    });
  };

  const cancelImport = () => {
    if (applying) return;
    setImportPreview(null);
    setError(null);
  };

  const confirmImport = async () => {
    if (!importPreview || applying) return;
    setApplying(true);
    setError(null);
    try {
      await waitForPendingSaves();
      await createSnapshot('before-import');
      await applyBackup(window.localStorage, importPreview.backup, {
        persistBuilds: async (restoredBuilds) => {
          const result = await replaceAllBuilds(restoredBuilds);
          if (!result.ok) throw new Error(result.error ?? 'Could not save builds.');
        },
      });
      reloadHome();
    } catch {
      setApplying(false);
      setError('Could not write backup to local storage — free some space and try again.');
    }
  };

  const notifyCleared = (
    message: string,
    snapshot: ReturnType<typeof snapshotLocalKeys> | null,
    localOnly: boolean,
  ) => {
    if (!snapshot) {
      onNotify({ message });
      return;
    }
    onNotify({
      message,
      undo: () => {
        restoreStorageSnapshot(getLocalStorageSafe(), localOnly ? null : getSessionStorageSafe(), snapshot);
      },
    });
  };

  const deleteAllBuilds = async () => {
    const count = builds.length;
    if (count === 0) return;
    const snapshot = builds.map((build) => JSON.parse(JSON.stringify(build)) as Build);
    await createSnapshot('before-delete-builds');
    for (const build of builds) deleteBuild(build.id);
    bump();
    onNotify({
      message: `Deleted ${pluralize(count, 'saved build')}.`,
      undo: () => {
        void (async () => {
          const result = await replaceAllBuilds(snapshot);
          if (result.ok) window.location.reload();
        })();
      },
    });
  };

  const handleClearRow = async (row: TableRowModel) => {
    if (row.id === 'builds') {
      await deleteAllBuilds();
      return;
    }
    if (row.id === 'sprites' || row.id === 'appShell') return;
    const isSession = row.id === 'session';
    const storage = getLocalStorageSafe();
    const sessionStore = getSessionStorageSafe();
    if (row.id === 'apiCache') {
      const removedCount = await clearIruApiCache(storage);
      await refreshIdbInfo();
      bump();
      onNotify({
        message: removedCount === 0
          ? 'Nothing to clear in API cache.'
          : `API cache cleared (${pluralize(removedCount, 'entry', 'entries')}).`,
      });
      return;
    }
    if (row.id === 'submissions') {
      const snapshot = snapshotLocalKeys(storage, row.stats.keys);
      const removed = clearTableGroup('submissions', storage, sessionStore);
      const removedSnapshots = await clearReceiptSnapshots();
      await refreshIdbInfo();
      bump();
      const total = removed.length + removedSnapshots;
      const label = row.label;
      const message = total === 0
        ? `Nothing to clear in ${label}.`
        : `${label} cleared (${pluralize(total, 'entry', 'entries')}).`;
      if (total === 0) onNotify({ message });
      else notifyCleared(message, snapshot, true);
      return;
    }
    const snapshot = isSession
      ? snapshotSessionKeys(sessionStore, row.stats.keys)
      : snapshotLocalKeys(storage, row.stats.keys);
    if (row.id === 'optimizer') {
      clearOptimizeJobsNow();
      await clearPersistedOptimizeJobsIdb();
    }
    const removed = clearTableGroup(row.id, storage, sessionStore);
    if (row.id === 'optimizer') await refreshIdbInfo();
    bump();
    const label = row.label;
    const message = removed.length === 0
      ? `Nothing to clear in ${label}.`
      : `${label} cleared (${pluralize(removed.length, 'entry', 'entries')}).`;
    if (removed.length === 0) onNotify({ message });
    else notifyCleared(message, snapshot, !isSession);
  };

  const handleClearSprites = async () => {
    if (cacheBusy) return;
    setCacheBusy(true);
    setCacheNote(null);
    try {
      const removed = await clearSpriteCaches();
      if (removed === null) {
        setCacheNote('Cache storage is not available in this browser.');
      } else if (removed.length === 0) {
        setCacheNote('No cached sprite images to clear.');
      } else {
        onNotify({ message: `Cleared ${pluralize(removed.length, 'sprite cache')}.` });
      }
      await refreshCacheInfo();
    } catch {
      setCacheNote('Could not clear cached sprites.');
    } finally {
      setCacheBusy(false);
      bump();
    }
  };

  const handleResetSettings = () => {
    const storage = getLocalStorageSafe();
    const snapshot = snapshotAllLocalPrefKeys(storage);
    clearOptimizeJobsNow();
    const removed = resetSettingsKeepBuilds(storage);
    bump();
    onNotify({
      message: `Settings reset (${pluralize(removed.length, 'preference')}); ${pluralize(builds.length, 'saved build')} kept.`,
      undo: () => { restoreStorageSnapshot(getLocalStorageSafe(), null, snapshot); },
    });
  };

  const openDeleteAll = () => {
    setDeleteAllNote(null);
    setDeleteAllError(null);
    setDeleteAllOpen(true);
  };

  const closeDeleteAll = () => {
    if (deleteAllBusy) return;
    setDeleteAllOpen(false);
    setDeleteAllNote(null);
    setDeleteAllError(null);
  };

  const handleDeleteAllExport = () => {
    setDeleteAllError(null);
    setDeleteAllNote(null);
    const result = exportBackupFile();
    if (!result.ok) {
      setDeleteAllError(result.error);
      return;
    }
    setDeleteAllNote(`Backup exported: ${result.line}.`);
    bump();
  };

  const confirmDeleteAll = async () => {
    if (deleteAllBusy) return;
    setDeleteAllBusy(true);
    setDeleteAllError(null);
    try {
      await waitForPendingSaves();
      clearOptimizeJobsNow();
      const localStore = window.localStorage;
      resetLocalData(localStore);
      await clearReceiptSnapshots();
      await idbClear();
      await clearBuildsDatabase();
      broadcastBuildsChange('builds-replaced');
      clearSessionStorage(getSessionStorageSafe());
      try { await clearSpriteCaches(); } catch { /* ignore cache delete failure */ }
      reloadHome();
    } catch {
      setDeleteAllBusy(false);
      setDeleteAllOpen(false);
      setError('Could not clear local storage on this device.');
    }
  };

  const openRestoreSnapshot = (snapshot: BuildsSnapshot) => {
    setRestoreError(null);
    setRestoreTarget(snapshot);
  };

  const closeRestoreSnapshot = () => {
    if (restoreBusy) return;
    setRestoreTarget(null);
    setRestoreError(null);
  };

  const confirmRestoreSnapshot = async () => {
    if (!restoreTarget || restoreBusy) return;
    setRestoreBusy(true);
    setRestoreError(null);
    try {
      await waitForPendingSaves();
      await createSnapshot('before-restore');
      const restored = restoreBuildsSnapshot(restoreTarget);
      const result = await replaceAllBuilds(restored);
      if (!result.ok) {
        setRestoreError(result.error ?? 'Could not restore snapshot.');
        return;
      }
      setRestoreTarget(null);
      bump();
      ok(`Snapshot restored (${pluralize(restored.length, 'build')}).`);
    } catch {
      setRestoreError('Could not restore snapshot.');
    } finally {
      setRestoreBusy(false);
    }
  };

  const importDate = importPreview ? formatBackupDate(importPreview.summary.exportedAt) : '';
  const importNames = importPreview ? buildNamesPreview(importPreview.summary.buildNames, 3) : '';

  return (
    <section
      className="settings-section"
      id={settingsSectionDomId('storage')}
      data-section-id="storage"
      aria-labelledby="settings-storage-heading"
    >
      <SettingsSectionHeader
        icon={<Database size={14} />}
        title="Storage & backup"
        titleId="settings-storage-heading"
        helper="Local saves, snapshots, backup files, cloud backup and browser storage."
        tip="Backups include saved builds and essential preferences only; importing replaces local builds and preferences and ignores excluded legacy entries."
      />

      <div className="settings-health" data-storage-health>
        <div className="settings-health-head">
          <div className="settings-health-title">
            <span className="settings-health-eyebrow">Storage Health</span>
            <span className="settings-health-sub">
              Builds save on this device first. Export a backup file or use cloud backup for an off-device copy.
            </span>
          </div>
          <span className={`settings-health-chip is-${saveIndicator.tone}`} data-save-indicator={saveIndicator.kind} role="status">
            {saveIndicator.label}
          </span>
        </div>
        <ol className="settings-save-pipeline" aria-label="Local save states">
          {savePipelineStates.map((step) => (
            <li key={step.id} className={`settings-save-step${step.active ? ' is-active' : ''}`} data-save-step={step.id} aria-current={step.active ? 'step' : undefined}>
              {step.label}
            </li>
          ))}
        </ol>
        <p className="settings-hint settings-save-detail">{saveIndicator.detail}</p>
        <div className="settings-health-tiles" role="group" aria-label="Storage Health status">
          {healthTiles.map((tile) => (
            <div key={tile.id} className={`settings-health-tile is-${tile.tone}`} data-health-tile={tile.id}>
              <span className="settings-health-tile-label">{tile.label}</span>
              <span className="settings-health-tile-value">{tile.value}</span>
              {tile.detail ? <span className="settings-health-tile-detail">{tile.detail}</span> : null}
            </div>
          ))}
        </div>
      </div>

      <section
        className="settings-block settings-local-copies"
        id="settings-storage-local"
        data-local-copies
        aria-labelledby="settings-storage-local-title"
      >
        <div className="settings-block-head">
          <span className="settings-block-step" aria-hidden="true">1</span>
          <h3 id="settings-storage-local-title">On this device</h3>
          <span className="settings-local-copies-meta">
            {pluralize(builds.length, 'build')} · {snapshotsLoaded ? `${snapshots.length} of ${BUILDS_SNAPSHOT_LIMIT} snapshots` : 'loading snapshots…'}
          </span>
        </div>
        <p className="settings-block-desc">
          Saved builds and rolling snapshots live in this browser ({persistenceModeLabel(persistenceMode)}).
          Restore a snapshot to roll back an accidental change, delete or import.
        </p>
        <div className="settings-snapshots" data-settings-snapshots>
          <div className="settings-sub-label">
            Build snapshots
            <InfoTip label="Build snapshots">
              Rolling local copies of your saved-build library stored in IndexedDB (last {BUILDS_SNAPSHOT_LIMIT} kept).
              Automatic snapshots run at launch when the library changed and the newest snapshot is over an hour old,
              and before import, restore, deleting builds or deleting a single build. Snapshots are not included in backup files; restoring
              replaces current builds after saving a safety snapshot.
            </InfoTip>
            <span className="settings-snapshots-meta">
              {snapshotsLoaded ? `${snapshots.length} of ${BUILDS_SNAPSHOT_LIMIT} kept` : 'Loading…'}
            </span>
          </div>
          <SnapshotsList
            snapshots={snapshots}
            loaded={snapshotsLoaded}
            busyId={restoreBusy ? restoreTarget?.id ?? null : null}
            onRestore={openRestoreSnapshot}
          />
        </div>
      </section>

      <section
        className="settings-block settings-offdevice"
        id="settings-storage-backup"
        data-offdevice-backup
        aria-labelledby="settings-storage-backup-title"
      >
        <div className="settings-block-head">
          <span className="settings-block-step" aria-hidden="true">2</span>
          <h3 id="settings-storage-backup-title">Backup &amp; restore</h3>
          <InfoTip label="Off-device backup">
            A backup file stays safe if this device is lost. Cloud backup (optional account) keeps a copy in your
            account with limited free-tier storage. Both are separate from local snapshots.
          </InfoTip>
        </div>
        <p className="settings-block-desc">
          Keep a copy off this device: download a backup file or use optional cloud backup. Local snapshots above remain on this device.
        </p>
        <div className="settings-offdevice-grid">
          <div className="settings-usage settings-export-card" data-last-export>
            <div className="settings-usage-head">
              <span className="settings-usage-title">Backup file</span>
              <InfoTip label="Last export reminder">
                Backups are marked overdue when never exported or older than {EXPORT_REMINDER_DAYS} days.
                Export now downloads a JSON file with your saved builds and essential preferences;
                importing it replaces local builds and preferences.
              </InfoTip>
              <span className="settings-usage-value">
                {lastExport ? `Last export ${formatDateTime(lastExport)}` : 'Never exported'}
              </span>
            </div>
            {exportReminder.warning ? (
              <p className="settings-warn settings-export-warn">
                <AlertTriangle size={13} aria-hidden="true" /> <span>{exportReminder.warning}</span>
              </p>
            ) : (
              <p className="settings-hint">Backup export is current (within {EXPORT_REMINDER_DAYS} days).</p>
            )}
            <div className="settings-actions">
              <button type="button" className="btn btn-gold" onClick={handleExport} aria-label="Export backup now">
                <Download size={13} aria-hidden="true" /> Export now
              </button>
              <button type="button" className="btn btn-ghost" onClick={openFilePicker} disabled={applying}>
                <Upload size={13} aria-hidden="true" /> Import backup
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                className="sr-only"
                tabIndex={-1}
                aria-label="Choose backup file"
                onChange={(e) => { void onImportFile(e); }}
              />
            </div>
            <p className="settings-hint">JSON file with saved builds + essential preferences. Excludes caches, optimizer results, receipts, drafts and session data.</p>
          </div>

          <div className="settings-usage settings-cloud-health" data-cloud-health>
            <div className="settings-usage-head">
              <span className="settings-usage-title">
                <Cloud size={12} aria-hidden="true" /> Cloud backup
              </span>
              <InfoTip label="Cloud backup">
                Optional account cloud backup with fixed free-tier limits (150 active builds, 4 MB active storage,
                16 MB account total including 8 MB history and 4 MB trash, last 5 versions per build, 30-day trash,
                200 write credits/day and 2000 sync calls/day reset at 00:00 UTC). Cloud storage is limited and never
                unlimited; local builds are never touched when cloud pauses or fills.
              </InfoTip>
              <span className={`settings-usage-value settings-cloud-status is-${cloudStatus.tone}` } data-cloud-status={cloudStatus.tone}>
                {cloudStatus.label}
              </span>
            </div>
            <p className="settings-hint">{cloudStatus.detail}</p>
            {cloud.saveStateWarning ? (
              <p className="settings-warn" role="alert" data-cloud-save-warning>
                <AlertTriangle size={13} aria-hidden="true" /> <span>{cloud.saveStateWarning}</span>
              </p>
            ) : null}
            {cloudPauseActive ? (
              <p className="settings-warn" role="status" data-cloud-paused>
                <AlertTriangle size={13} aria-hidden="true" />
                <span>
                  Cloud backup paused{cloudPauseUntil ? ` until ${cloudPauseUntil}` : ''}. Auto-retry stops until then; local saving keeps working.
                </span>
              </p>
            ) : null}
            {cloud.session ? (
              <>
                {cloudUsageRows.length > 0 ? (
                  <div className="settings-cloud-usage" aria-label="Cloud usage">
                    {cloudUsageRows.map((row) => (
                      <div key={row.id} className="settings-cloud-usage-row" data-cloud-usage-row={row.id}>
                        <div className="settings-cloud-usage-head">
                          <span>{row.label}</span>
                          <span className="settings-cloud-usage-value">{row.value}</span>
                        </div>
                        <div
                          className="settings-usage-bar"
                          role="progressbar"
                          aria-label={`Cloud ${row.label} used`}
                          aria-valuemin={0}
                          aria-valuemax={row.limit}
                          aria-valuenow={row.used}
                        >
                          <span
                            className={`settings-usage-fill${row.percent >= 90 ? ' is-high' : row.percent >= 75 ? ' is-warn' : ''}`}
                            style={{ width: `${Math.max(0, Math.min(100, row.percent))}%` }}
                          />
                        </div>
                      </div>
                    ))}
                    <dl className="settings-cloud-summary">
                      <div><dt>Builds</dt><dd>{cloudSummary.builds}</dd></div>
                      <div><dt>Storage</dt><dd>{cloudSummary.storage}</dd></div>
                      <div><dt>Versions</dt><dd>{cloudSummary.versions}</dd></div>
                      <div><dt>Trash</dt><dd>{cloudSummary.trash}</dd></div>
                    </dl>
                    <p className="settings-hint">{cloudDailyLine(cloud.daily, cloud.limits)}</p>
                  </div>
                ) : (
                  <p className="settings-hint">Cloud usage loads after the next sync or refresh.</p>
                )}
                {cloud.outboxPending > 0 ? (
                  <p className="settings-warn" role="status">
                    <AlertTriangle size={13} aria-hidden="true" /> <span>{pluralize(cloud.outboxPending, 'queued change')} in the local outbox — they send automatically and replay idempotently.</span>
                  </p>
                ) : null}
                {cloud.pending.guardedDeleteIds.length > 0 ? (
                  <p className="settings-warn" role="status" data-cloud-delete-guard>
                    <AlertTriangle size={13} aria-hidden="true" /> <span>Cloud backup kept {pluralize(cloud.pending.guardedDeleteIds.length, 'cloud build')} because this device&apos;s local library is empty — nothing was deleted.</span>
                  </p>
                ) : null}
                <div className="settings-actions settings-cloud-actions">
                  {cloud.autoBackup !== 'enabled' ? (
                    <button
                      type="button"
                      className="btn btn-sm btn-gold settings-cloud-enable"
                      disabled={cloud.busyAction !== null || cloud.syncing}
                      onClick={() => { void cloud.setAutoBackup('enabled'); }}
                    >
                      <Cloud size={13} aria-hidden="true" />
                      {cloud.autoBackup === 'local_only' ? 'Turn on automatic backup' : 'Enable automatic backup'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-sm settings-cloud-sync"
                      disabled={cloud.syncing || cloud.busyAction !== null}
                      onClick={() => { void cloud.syncNow(); }}
                    >
                      {cloud.syncing ? 'Syncing…' : 'Sync now'}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost settings-cloud-refresh"
                    disabled={cloud.meLoading}
                    onClick={() => { void cloud.refreshUsage(); }}
                  >
                    Refresh usage
                  </button>
                  <Link to="/profile" className="btn btn-sm btn-ghost settings-cloud-account-link">
                    Account: versions &amp; trash
                  </Link>
                </div>
              </>
            ) : (
              <div className="settings-actions">
                <Link to="/profile" className="btn btn-sm">Sign in on Account</Link>
                <span className="settings-hint">Optional: sync builds across devices with limited free-tier cloud storage.</span>
              </div>
            )}
          </div>
        </div>

        {notice ? <p className="settings-status" role="status">{notice}</p> : null}
        {error ? (
          <p className="settings-error" role="alert">
            <AlertTriangle size={13} aria-hidden="true" /> <span>{error}</span>
          </p>
        ) : null}

        {importPreview ? (
          <div className="settings-preview" role="group" aria-label="Import preview">
            <div className="settings-preview-head">
              <FileJson size={15} aria-hidden="true" />
              <strong>{importPreview.fileName}</strong>
            </div>
            <p className="settings-preview-meta">
              {backupSummaryLine(importPreview.summary)} · exported {importDate}
              {importPreview.summary.appVersion ? ` · app ${importPreview.summary.appVersion}` : ''}
            </p>
            {importNames ? <p className="settings-preview-names">{importNames}</p> : null}
            {importPreview.ignoredPrefCount > 0 ? (
              <p className="settings-hint">
                {pluralize(importPreview.ignoredPrefCount, 'excluded entry', 'excluded entries')} from an older backup will be ignored.
              </p>
            ) : null}
            <p className="settings-warn">
              <AlertTriangle size={13} aria-hidden="true" />
              <span>Importing replaces all local builds and preferences on this device.</span>
            </p>
            <div className="settings-actions">
              <button type="button" className="btn btn-sm btn-danger" onClick={() => { void confirmImport(); }} disabled={applying}>
                {applying ? 'Replacing…' : 'Replace local data'}
              </button>
              <button type="button" className="btn btn-sm btn-ghost" onClick={cancelImport} disabled={applying}>
                Cancel
              </button>
            </div>
          </div>
        ) : null}
      </section>

      <section
        className="settings-block"
        id="settings-storage-browser"
        aria-labelledby="settings-storage-browser-title"
      >
        <div className="settings-block-head">
          <span className="settings-block-step" aria-hidden="true">3</span>
          <h3 id="settings-storage-browser-title">Browser storage &amp; cleanup</h3>
        </div>
        <p className="settings-block-desc">
          Space used in this browser, automatic storage protection, and safe cleanup.
          Cleanup keeps saved builds, snapshots, receipts and account data.
        </p>
        <BrowserStorageCard estimate={browserEstimate} persistStatus={persistStatus} />
        <div className="settings-cleanup-list" role="group" aria-label="Storage cleanup">
          <div className="settings-row">
            <div className="settings-row-text">
              <div className="settings-row-title">Free space safely</div>
              <div className="settings-row-sub">Clears regenerable caches, picker memory and stale entries; saved builds, snapshots, receipts and account data stay.</div>
            </div>
            <div className="settings-row-actions">
              <button type="button" className="btn btn-sm" onClick={() => { void handleFreeSpace(); }} disabled={freeBusy || applying}>
                <Sparkles size={13} aria-hidden="true" /> {freeBusy ? 'Freeing…' : 'Free space safely'}
              </button>
            </div>
          </div>
          <div className="settings-row">
            <div className="settings-row-text">
              <div className="settings-row-title">Clear optimizer data</div>
              <div className="settings-row-sub">Clears optimizer jobs, results and saved configs; other data stays.</div>
            </div>
            <div className="settings-row-actions">
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => { void handleClearOptimizerData(); }}
                disabled={optimizerBusy || applying}
              >
                <Trash2 size={13} aria-hidden="true" /> {optimizerBusy ? 'Clearing…' : 'Clear optimizer data'}
              </button>
            </div>
          </div>
        </div>
        <details className="settings-advanced-storage" data-advanced-storage>
          <summary>Advanced storage details</summary>
          <div className="settings-advanced-body">
            <p className="settings-hint">
              Estimated localStorage usage and per-group local data. Saved builds and snapshots live in IndexedDB and do not use the localStorage quota.
            </p>
            <div className="settings-usage" role="group" aria-label="Estimated localStorage usage">
              <div className="settings-usage-head">
                <span className="settings-usage-title">Estimated localStorage usage</span>
                <InfoTip label="Estimated localStorage usage">
                  Browsers enforce different localStorage quotas (about 5 million characters, estimated
                  here as ~10.0 MB at 2 bytes per character). Usage is estimated at 2 bytes per character
                  across every local key on this site. Saved builds, snapshots and caches live in
                  IndexedDB and don&apos;t use this quota.
                </InfoTip>
                <span className="settings-usage-value">
                  {formatBytes(usage.usedBytes)} of ~{formatBytes(usage.quotaBytes)} ({usage.percent}%)
                </span>
              </div>
              <div
                className="settings-usage-bar"
                role="progressbar"
                aria-label="Estimated localStorage usage"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={usage.percent}
              >
                <span
                  className={`settings-usage-fill${usage.percent >= 90 ? ' is-high' : usage.percent >= 75 ? ' is-warn' : ''}`}
                  style={{ width: `${Math.max(0, Math.min(100, usage.percent))}%` }}
                />
              </div>
              <p className="settings-hint">
                Estimated quota ~{usage.quotaChars.toLocaleString('en-US')} chars (~{formatBytes(usage.quotaBytes)} at 2 bytes per character; binary units, browser-dependent). Saved builds and snapshots live in IndexedDB and don&apos;t use this quota.
              </p>
            </div>
            <div className="settings-sub-label">Local data by group</div>
            <div className="settings-table-wrap">
              <table className="settings-data-table" aria-label="Local data by group">
                <thead>
                  <tr>
                    <th scope="col">Group</th>
                    <th scope="col">Items</th>
                    <th scope="col">Size</th>
                    <th scope="col" className="settings-col-action">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {tableRows.map((row) => (
                    <Fragment key={row.id}>
                      <tr data-storage-group={row.id}>
                        <td>
                          <div className="settings-group-name">{row.label}</div>
                          <div className="settings-group-desc">{row.description}</div>
                        </td>
                        <td className="settings-mono">{row.countLabel}</td>
                        <td className="settings-mono">{row.sizeLabel}</td>
                        <td className="settings-col-action">
                          {row.clearable ? (
                            <button
                              type="button"
                              className="btn btn-sm btn-ghost"
                              onClick={() => setConfirming(row.id)}
                              disabled={!row.canClear || applying || cacheBusy}
                              aria-label={`Clear ${row.label}`}
                            >
                              Clear
                            </button>
                          ) : (
                            <span className="settings-table-muted">{row.id === 'account' ? 'Kept' : 'Browser'}</span>
                          )}
                        </td>
                      </tr>
                      {confirming === row.id && row.clearable ? (
                        <tr className="settings-confirm-row">
                          <td colSpan={4}>
                            <InlineConfirm
                              open
                              onOpenChange={(open) => { if (!open) setConfirming(null); }}
                              label="Clear"
                              question={row.id === 'sprites' ? 'Clear cached sprite images?' : `Clear ${row.label}?`}
                              confirmLabel={row.id === 'sprites' ? 'Clear cache' : 'Clear'}
                              tone="danger"
                              busy={row.id === 'sprites' ? cacheBusy : false}
                              onConfirm={async () => {
                                if (row.id === 'sprites') await handleClearSprites();
                                else handleClearRow(row);
                              }}
                            />
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
            {cacheNote ? <p className="settings-hint" role="status">{cacheNote}</p> : null}
          </div>
        </details>
      </section>

      <section
        className="settings-block"
        id="settings-storage-install"
        aria-labelledby="settings-storage-install-title"
      >
        <div className="settings-block-head">
          <span className="settings-block-step" aria-hidden="true">4</span>
          <h3 id="settings-storage-install-title">Install as an app</h3>
        </div>
        <p className="settings-block-desc">
          Use Siralim Atlas in its own window on this device. Back up or sync your builds first so the installed app can restore them.
        </p>
        <InstallAppCard
          install={installState}
          hint={installHint}
          hintDismissed={hintDismissed}
          busy={installBusy}
          note={installNote}
          showDismissedHint={showDismissedHint}
          onInstall={() => { void handleInstall(); }}
          onDismissHint={handleDismissInstallHint}
          onShowHint={() => setShowDismissedHint(true)}
        />
      </section>

      <details className="settings-danger-zone">
        <summary>
          <AlertTriangle size={14} aria-hidden="true" /> Danger zone
        </summary>
        <div className="settings-danger-body">
          <div className="settings-row">
            <div className="settings-row-text">
              <div className="settings-row-title">Reset settings only</div>
              <div className="settings-row-sub">Clears preferences and defaults; saved builds stay.</div>
            </div>
            <InlineConfirm
              label={<><Trash2 size={13} aria-hidden="true" /> Reset settings</>}
              question="Reset settings? Saved builds stay."
              confirmLabel="Reset"
              onConfirm={handleResetSettings}
              tone="ghost"
              ariaLabel="Reset settings only, keeping saved builds"
            />
          </div>
          <div className="settings-row">
            <div className="settings-row-text">
              <div className="settings-row-title">Delete saved builds only</div>
              <div className="settings-row-sub">Saves a snapshot, then removes every saved build; preferences stay.</div>
            </div>
            <InlineConfirm
              label={<><Trash2 size={13} aria-hidden="true" /> Delete builds</>}
              question={`Delete all ${pluralize(builds.length, 'saved build')}?`}
              confirmLabel="Delete builds"
              onConfirm={deleteAllBuilds}
              disabled={builds.length === 0}
              tone="danger"
              ariaLabel="Delete saved builds only"
            />
          </div>
          <div className="settings-row">
            <div className="settings-row-text">
              <div className="settings-row-title">Delete everything</div>
              <div className="settings-row-sub">Remove builds, snapshots, preferences, caches and session data.</div>
            </div>
            <button type="button" className="btn btn-sm btn-danger" onClick={openDeleteAll} disabled={applying}>
              <Trash2 size={13} aria-hidden="true" /> Delete everything…
            </button>
          </div>
        </div>
      </details>

      <Modal
        open={!!restoreTarget}
        onClose={closeRestoreSnapshot}
        title="Restore snapshot?"
        size="sm"
        footer={(
          <>
            <button type="button" className="btn btn-sm btn-ghost" onClick={closeRestoreSnapshot} disabled={restoreBusy}>
              Cancel
            </button>
            <button type="button" className="btn btn-sm btn-danger" onClick={() => { void confirmRestoreSnapshot(); }} disabled={restoreBusy}>
              {restoreBusy ? 'Restoring…' : 'Restore snapshot'}
            </button>
          </>
        )}
      >
        {restoreTarget ? (
          <>
            <p className="settings-confirm-lead">
              Replace current local builds with this snapshot ({pluralize(restoreTarget.builds.length, 'build')},{' '}
              {formatDateTime(new Date(restoreTarget.createdAt).toISOString())})?
            </p>
            <p className="settings-confirm-detail">
              Current builds are saved as a Before restore snapshot first. Preferences stay unchanged.
            </p>
            {restoreError ? (
              <p className="settings-error" role="alert">
                <AlertTriangle size={13} aria-hidden="true" /> <span>{restoreError}</span>
              </p>
            ) : null}
          </>
        ) : null}
      </Modal>

      <Modal
        open={deleteAllOpen}
        onClose={closeDeleteAll}
        title="Delete everything?"
        size="sm"
        footer={(
          <>
            <button type="button" className="btn btn-sm btn-ghost" onClick={closeDeleteAll} disabled={deleteAllBusy}>
              Cancel
            </button>
            <button type="button" className="btn btn-sm" onClick={handleDeleteAllExport} disabled={deleteAllBusy}>
              <Download size={13} aria-hidden="true" /> Export backup first
            </button>
            <button type="button" className="btn btn-sm btn-danger" onClick={() => { void confirmDeleteAll(); }} disabled={deleteAllBusy}>
              {deleteAllBusy ? 'Clearing…' : 'Delete everything'}
            </button>
          </>
        )}
      >
        <p className="settings-confirm-lead">Delete all local data on this device?</p>
        <p className="settings-confirm-detail">
          Clears saved builds, build snapshots, preferences, defaults, API cache, session data and cached images; cannot be undone.
        </p>
        {deleteAllNote ? <p className="settings-status" role="status">{deleteAllNote}</p> : null}
        {deleteAllError ? (
          <p className="settings-error" role="alert">
            <AlertTriangle size={13} aria-hidden="true" /> <span>{deleteAllError}</span>
          </p>
        ) : null}
      </Modal>
    </section>
  );
}

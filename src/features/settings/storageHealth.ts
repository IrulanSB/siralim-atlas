/**
 * Pure builders for the v4.8 Storage Health panel (tiles, save pipeline, cloud usage rows).
 * Framework-free so they can be unit-tested alongside the other settings helpers.
 */
import {
  ACCOUNT_LIMIT_DEFAULTS, type AccountLimits, type AccountUsage, type BackupDailyStatus,
} from '../../lib/accountApi';
import type { SaveIndicatorState } from '../../lib/saveStatus';
import type { BuildsPersistenceMode } from '../../lib/store';
import { buildCloudUsageRows, describeCloudStatus, type CloudStatusLine, type CloudStatusLineInput } from '../account/accountHelpers';
import { browserPersistStatusLabel, type BrowserPersistState, type ExportReminder } from './settingsDataTools';
import { formatBytes, formatDateTime } from './settingsUtils';

export interface StorageHealthTile {
  id: 'save' | 'protected' | 'persistence' | 'lastSaved' | 'builds' | 'snapshots' | 'export' | 'cloud';
  label: string;
  value: string;
  detail?: string;
  tone: 'ok' | 'idle' | 'warn' | 'danger';
}

export interface StorageHealthTileInput {
  saveIndicator: SaveIndicatorState;
  persistStatus: BrowserPersistState | null;
  persistenceMode: BuildsPersistenceMode;
  buildCount: number;
  snapshotCount: number;
  snapshotLimit: number;
  exportReminder: ExportReminder;
  cloudStatus: CloudStatusLineInput;
  now?: number;
}

export function persistenceModeLabel(mode: BuildsPersistenceMode): string {
  return mode === 'indexeddb' ? 'IndexedDB' : 'localStorage fallback';
}

export function buildStorageHealthTiles(input: StorageHealthTileInput): StorageHealthTile[] {
  const cloud = describeCloudStatus(input.cloudStatus);
  const saveTone = input.saveIndicator.tone;
  const exportValue = input.exportReminder.lastExport
    ? formatDateTime(input.exportReminder.lastExport)
    : 'Never exported';
  const cloudTone = cloud.tone;
  return [
    {
      id: 'save',
      label: 'Local save',
      value: input.saveIndicator.label,
      detail: input.saveIndicator.detail,
      tone: saveTone,
    },
    {
      id: 'protected',
      label: 'Storage protection',
      value: browserPersistStatusLabel(input.persistStatus),
      detail: input.persistStatus === 'protected'
        ? 'Browser granted persistent storage; local data is kept when space is low.'
        : input.persistStatus === 'unsupported'
          ? 'This browser does not support persistent storage; export a backup to keep builds safe.'
          : input.persistStatus === 'unprotected'
            ? 'Not granted yet; the app asks automatically at launch and after your first interaction or save.'
            : 'Requested automatically at launch; checking browser support.',
      tone: input.persistStatus === 'protected' ? 'ok' : input.persistStatus === 'unsupported' ? 'idle' : 'warn',
    },
    {
      id: 'persistence',
      label: 'Saved builds storage',
      value: persistenceModeLabel(input.persistenceMode),
      detail: input.persistenceMode === 'indexeddb'
        ? 'Builds, order and snapshots are stored in IndexedDB (siralim-atlas-data / siralim-atlas-snapshots).'
        : 'IndexedDB is unavailable — builds fall back to localStorage.',
      tone: input.persistenceMode === 'indexeddb' ? 'ok' : 'warn',
    },
    {
      id: 'lastSaved',
      label: 'Last local commit',
      value: input.saveIndicator.lastSavedAt
        ? formatDateTime(new Date(input.saveIndicator.lastSavedAt).toISOString())
        : 'No saves yet',
      detail: input.saveIndicator.lastSavedAt
        ? 'Latest completed write of your saved builds on this device.'
        : 'Edits are written to this device automatically.',
      tone: 'idle',
    },
    {
      id: 'builds',
      label: 'Local builds',
      value: `${input.buildCount}`,
      detail: input.snapshotCount > 0
        ? `${input.snapshotCount} of ${input.snapshotLimit} local snapshots kept`
        : 'No local snapshots yet',
      tone: 'idle',
    },
    {
      id: 'export',
      label: 'Off-device export',
      value: exportValue,
      detail: input.exportReminder.warning ?? 'Backup export is current (within 14 days).',
      tone: input.exportReminder.warning ? 'danger' : 'ok',
    },
    {
      id: 'cloud',
      label: 'Cloud backup',
      value: cloud.label,
      detail: cloud.detail,
      tone: cloudTone,
    },
  ];
}

export interface CloudHealthRow {
  id: string;
  label: string;
  value: string;
  percent: number;
  used: number;
  limit: number;
}

export function buildCloudHealthRows(
  usage: Partial<AccountUsage> | null | undefined,
  limitsInput?: Partial<AccountLimits> | null,
): CloudHealthRow[] {
  const rows = buildCloudUsageRows(usage, limitsInput);
  return rows.map((row) => ({
    id: row.id,
    label: row.label,
    value: row.valueLabel,
    percent: row.percent,
    used: row.used,
    limit: row.limit,
  }));
}

export function cloudDailyLine(
  daily: Partial<BackupDailyStatus> | null | undefined,
  limitsInput?: Partial<AccountLimits> | null,
): string {
  const limits = { ...ACCOUNT_LIMIT_DEFAULTS, ...(limitsInput ?? {}) };
  if (!daily) return `Daily credits: ${limits.dailyWriteCredits} / day (resets 00:00 UTC)`;
  return `Daily credits: ${daily.creditsRemaining ?? 0} / ${daily.creditsLimit ?? limits.dailyWriteCredits} left · sync calls ${daily.syncCallsRemaining ?? 0} / ${daily.syncCallsLimit ?? limits.dailySyncCalls}`;
}

export interface CloudSizeSummary {
  builds: string;
  storage: string;
  versions: string;
  trash: string;
}

/** Compact one-line cloud usage summary for Storage Health. */
export function summarizeCloudUsage(
  usage: Partial<AccountUsage> | null | undefined,
  limitsInput?: Partial<AccountLimits> | null,
): CloudSizeSummary {
  const limits = { ...ACCOUNT_LIMIT_DEFAULTS, ...(limitsInput ?? {}) };
  const builds = usage?.buildsCount ?? 0;
  const bytesUsed = usage?.bytesUsed ?? 0;
  const totalBytes = usage?.totalBytes ?? bytesUsed;
  const versionsCount = usage?.versionsCount ?? 0;
  const versionsBytes = usage?.versionsBytes ?? 0;
  const trashCount = usage?.trashCount ?? 0;
  const trashBytes = usage?.trashBytes ?? 0;
  return {
    builds: `${builds} / ${limits.maxActiveBuilds ?? limits.maxBuilds} builds`,
    storage: `${formatBytes(bytesUsed)} / ${formatBytes(limits.maxActiveBytes)} active · ${formatBytes(totalBytes)} / ${formatBytes(limits.maxTotalBytes)} total`,
    versions: `${versionsCount} version${versionsCount === 1 ? '' : 's'} · ${formatBytes(versionsBytes)} / ${formatBytes(limits.maxHistoryBytes)}`,
    trash: `${trashCount} item${trashCount === 1 ? '' : 's'} · ${formatBytes(trashBytes)} / ${formatBytes(limits.maxTrashBytes)}`,
  };
}

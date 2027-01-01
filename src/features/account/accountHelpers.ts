/**
 * Pure presentation helpers for the Account cloud backup UI + Storage Health panel.
 * Kept framework-free so they can be unit-tested without a DOM.
 */
import {
  ACCOUNT_LIMIT_DEFAULTS, type AccountLimits, type AccountUsage, type BackupDailyStatus,
  type BackupGlobalStatus, type CloudBuildVersionMeta, type CloudTrashItem,
} from '../../lib/accountApi';
import type { AutoBackupChoice, CloudPauseState, CloudSyncFailure } from '../../lib/cloudSync';
import { formatByteSize } from '../../lib/cloudSync';

export interface CloudUsageRowModel {
  id: 'builds' | 'active' | 'total' | 'history' | 'trash';
  label: string;
  used: number;
  limit: number;
  percent: number;
  valueLabel: string;
  detail: string;
}

function pct(used: number, limit: number): number {
  if (!Number.isFinite(used) || !Number.isFinite(limit) || limit <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((used / limit) * 100)));
}

/** Usage bars for Account → Usage & limits (all values come from the server snapshot). */
export function buildCloudUsageRows(
  usage: Partial<AccountUsage> | null | undefined,
  limitsInput?: Partial<AccountLimits> | null,
): CloudUsageRowModel[] {
  const limits = { ...ACCOUNT_LIMIT_DEFAULTS, ...(limitsInput ?? {}) };
  const builds = usage?.buildsCount ?? 0;
  const bytesUsed = usage?.bytesUsed ?? 0;
  const versionsCount = usage?.versionsCount ?? 0;
  const versionsBytes = usage?.versionsBytes ?? 0;
  const trashCount = usage?.trashCount ?? 0;
  const trashBytes = usage?.trashBytes ?? 0;
  const totalBytes = usage?.totalBytes ?? (bytesUsed + versionsBytes + trashBytes);
  const maxBuilds = limits.maxActiveBuilds ?? limits.maxBuilds;
  const maxActiveBytes = limits.maxActiveBytes;
  return [
    {
      id: 'builds',
      label: 'Active cloud builds',
      used: builds,
      limit: maxBuilds,
      percent: pct(builds, maxBuilds),
      valueLabel: `${builds} / ${maxBuilds}`,
      detail: '150 active builds included on the free tier.',
    },
    {
      id: 'active',
      label: 'Active storage',
      used: bytesUsed,
      limit: maxActiveBytes,
      percent: pct(bytesUsed, maxActiveBytes),
      valueLabel: `${formatByteSize(bytesUsed)} / ${formatByteSize(maxActiveBytes)}`,
      detail: 'Build + metadata JSON for active builds.',
    },
    {
      id: 'total',
      label: 'Account total',
      used: totalBytes,
      limit: limits.maxTotalBytes,
      percent: pct(totalBytes, limits.maxTotalBytes),
      valueLabel: `${formatByteSize(totalBytes)} / ${formatByteSize(limits.maxTotalBytes)}`,
      detail: 'Active + version history + trash combined.',
    },
    {
      id: 'history',
      label: 'Version history',
      used: versionsBytes,
      limit: limits.maxHistoryBytes,
      percent: pct(versionsBytes, limits.maxHistoryBytes),
      valueLabel: `${versionsCount} version${versionsCount === 1 ? '' : 's'} · ${formatByteSize(versionsBytes)} / ${formatByteSize(limits.maxHistoryBytes)}`,
      detail: `Last ${limits.maxVersionsPerBuild} versions per build (edits within ${limits.versionCoalesceMinutes} min coalesce).`,
    },
    {
      id: 'trash',
      label: 'Trash',
      used: trashBytes,
      limit: limits.maxTrashBytes,
      percent: pct(trashBytes, limits.maxTrashBytes),
      valueLabel: `${trashCount} item${trashCount === 1 ? '' : 's'} · ${formatByteSize(trashBytes)} / ${formatByteSize(limits.maxTrashBytes)}`,
      detail: `Deleted builds stay restorable for ${limits.trashRetentionDays} days.`,
    },
  ];
}

/** Human countdown for a trash item's expiresAt. */
export function trashExpiryLabel(expiresAt: string | null | undefined, now: number = Date.now()): string {
  if (!expiresAt) return 'Expiry unknown';
  const ms = Date.parse(expiresAt);
  if (!Number.isFinite(ms)) return 'Expiry unknown';
  const remaining = ms - now;
  if (remaining <= 0) return 'Expired';
  const days = Math.floor(remaining / (24 * 60 * 60 * 1000));
  if (days >= 1) return `${days} day${days === 1 ? '' : 's'} left`;
  const hours = Math.max(1, Math.ceil(remaining / (60 * 60 * 1000)));
  return `${hours} hour${hours === 1 ? '' : 's'} left`;
}

export function formatResetsAt(iso: string | null | undefined): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  try {
    return `${new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' })} UTC`;
  } catch {
    return '';
  }
}

/** "just now" / "5 min ago" / "2 h ago" / "3 d ago" for last sync timestamps. */
export function formatRelativeTime(iso: string | null | undefined, now: number = Date.now()): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const diff = Math.max(0, now - ms);
  if (diff < 45_000) return 'just now';
  if (diff < 60 * 60 * 1000) return `${Math.max(1, Math.round(diff / 60_000))} min ago`;
  if (diff < 24 * 60 * 60 * 1000) return `${Math.max(1, Math.round(diff / (60 * 60 * 1000)))} h ago`;
  return `${Math.max(1, Math.round(diff / (24 * 60 * 60 * 1000)))} d ago`;
}

export interface CloudStatusLineInput {
  signedIn: boolean;
  autoBackup: AutoBackupChoice;
  syncing: boolean;
  initialized: boolean;
  lastSyncedAt: string | null;
  outboxPending: number;
  /** Local edits waiting for the next delayed auto-backup push (optional for older callers). */
  pendingChanges?: number;
  pause: CloudPauseState | null;
  global: BackupGlobalStatus | null;
  lastError?: { message: string; retryable: boolean } | null;
  daily?: BackupDailyStatus | null;
  now?: number;
}

export interface CloudStatusLine {
  label: string;
  detail: string;
  tone: 'ok' | 'idle' | 'warn' | 'danger';
}

/** Cloud backup status line shared by Storage Health + Account summary. */
export function describeCloudStatus(input: CloudStatusLineInput): CloudStatusLine {
  const now = input.now ?? Date.now();
  if (!input.signedIn) {
    return { label: 'Signed out', detail: 'Sign in on Account to back up builds off-device.', tone: 'idle' };
  }
  if (input.autoBackup === 'local_only') {
    return { label: 'Off — local-only', detail: 'Automatic cloud backup is off. Builds stay in this browser; turn it on any time from Account.', tone: 'idle' };
  }
  if (input.autoBackup === 'unset') {
    return { label: 'Not chosen yet', detail: 'Choose automatic backup or local-only to finish cloud setup.', tone: 'warn' };
  }
  const pause = input.pause;
  if (pause && (pause.kind === 'quota' || (pause.until ?? 0) > now || pause.until === null)) {
    if (pause.kind === 'quota') {
      return { label: 'Cloud full — paused', detail: `${pause.message} Local saving keeps working.`, tone: 'warn' };
    }
    const resets = formatResetsAt(pause.resetsAt ?? input.global?.resetsAt);
    return {
      label: 'Paused',
      detail: `${pause.message}${resets ? ` Auto-retry resumes after ${resets}.` : ' Auto-retry resumes after the pause.'}`,
      tone: 'warn',
    };
  }
  if (input.global?.paused) {
    const resets = formatResetsAt(input.global.resetsAt);
    return {
      label: 'Paused',
      detail: `Cloud backup is temporarily paused${resets ? ` until ${resets}` : ''}. Local saving keeps working.`,
      tone: 'warn',
    };
  }
  if (input.syncing) {
    return { label: 'Syncing…', detail: 'Sending pending changes and checking for updates.', tone: 'idle' };
  }
  if (input.lastError) {
    return {
      label: input.lastError.retryable ? 'Offline — pending' : 'Sync error',
      detail: input.lastError.retryable
        ? 'Network unavailable. Local saving keeps working; sync retries automatically.'
        : input.lastError.message,
      tone: input.lastError.retryable ? 'warn' : 'danger',
    };
  }
  if (input.outboxPending > 0) {
    return {
      label: `${input.outboxPending} change${input.outboxPending === 1 ? '' : 's'} pending`,
      detail: 'Queued in the local outbox; sync retries automatically and replays idempotently.',
      tone: 'warn',
    };
  }
  if ((input.pendingChanges ?? 0) > 0) {
    const count = input.pendingChanges ?? 0;
    return {
      label: `${count} change${count === 1 ? '' : 's'} pending`,
      detail: 'Changes are kept locally. Cloud backup runs after 5 minutes without edits (or within 30 minutes of continuous editing); use Sync now to upload immediately.',
      tone: 'warn',
    };
  }
  if (!input.initialized) {
    return { label: 'Not synced yet', detail: 'Waiting for the first sync.', tone: 'idle' };
  }
  if (input.lastSyncedAt) {
    return { label: `Synced ${formatRelativeTime(input.lastSyncedAt, now)}`, detail: 'Cloud backup is up to date.', tone: 'ok' };
  }
  return { label: 'Synced', detail: 'Cloud backup is on.', tone: 'ok' };
}

/** Groups failure map into a small list for Account/Storage Health diagnostics. */
export function listCloudFailures(failed: Record<string, CloudSyncFailure>): { id: string; title: string; message: string; kind: CloudSyncFailure['kind'] }[] {
  return Object.entries(failed).map(([id, failure]) => ({
    id,
    title: failure.title || id,
    message: failure.message,
    kind: failure.kind,
  }));
}

export function versionMetaLabel(version: Pick<CloudBuildVersionMeta, 'version' | 'current'>): string {
  return version.current ? `v${version.version} · current` : `v${version.version}`;
}

export function trashItemActive(item: CloudTrashItem, now: number = Date.now()): boolean {
  const ms = Date.parse(item.expiresAt);
  return Number.isFinite(ms) && ms > now;
}

/** Short copy for auto-backup state chips/cards in Account + Storage Health. */
export function autoBackupStateCopy(choice: AutoBackupChoice, localBuildCount: number): { label: string; detail: string; tone: 'ok' | 'idle' | 'warn' } {
  if (choice === 'enabled') {
    return {
      label: 'Automatic backup on',
      detail: 'All local builds upload to your account; edits save locally instantly and back up after 5 minutes without edits (within 30 minutes of continuous editing).',
      tone: 'ok',
    };
  }
  if (choice === 'local_only') {
    return {
      label: 'Local-only',
      detail: `${localBuildCount} build${localBuildCount === 1 ? '' : 's'} kept in this browser. Turn on automatic backup any time to upload them.`,
      tone: 'idle',
    };
  }
  return {
    label: 'Backup not chosen yet',
    detail: 'Choose automatic backup (recommended) or local-only. Nothing uploads before you choose.',
    tone: 'warn',
  };
}

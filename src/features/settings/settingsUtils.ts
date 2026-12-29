import { estimateAppDataBytes, listAppPrefKeys, type BackupStorage } from '../../lib/backup';

export interface LocalStats {
  prefCount: number;
  bytes: number;
}

/** localStorage access guarded for SSR/private-mode/tests. */
export function getLocalStorageSafe(): BackupStorage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    // storage blocked
  }
  return null;
}

/** sessionStorage access guarded for SSR/private-mode/tests. */
export function getSessionStorageSafe(): BackupStorage | null {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) return window.sessionStorage;
  } catch {
    // storage blocked
  }
  return null;
}

/** Count app preference keys and estimate local app data size for the Settings sheet. */
export function readLocalStats(storage: BackupStorage | null | undefined): LocalStats {
  if (!storage) return { prefCount: 0, bytes: 0 };
  try {
    return {
      prefCount: listAppPrefKeys(storage).length,
      bytes: estimateAppDataBytes(storage),
    };
  } catch {
    return { prefCount: 0, bytes: 0 };
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) {
    const kb = bytes / 1024;
    return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  }
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

export function pluralize(count: number, singular: string, plural: string = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

/** YYYY-MM-DD for a valid ISO timestamp, otherwise the raw string. */
export function formatBackupDate(iso: string): string {
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return iso;
  try {
    return new Date(time).toISOString().slice(0, 10);
  } catch {
    return iso;
  }
}

/** Local `YYYY-MM-DD HH:mm` for an ISO timestamp; `Never` when missing and raw text when invalid. */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return iso;
  try {
    const d = new Date(time);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  } catch {
    return iso;
  }
}

export function backupSummaryLine(summary: { builds: number; prefCount: number }): string {
  return `${pluralize(summary.builds, 'build')} · ${pluralize(summary.prefCount, 'preference')}`;
}

export function buildNamesPreview(names: readonly string[], max = 3): string {
  if (names.length === 0) return '';
  const shown = names.slice(0, max).join(', ');
  return names.length > max ? `${shown} +${names.length - max} more` : shown;
}

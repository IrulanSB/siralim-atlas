import { ShieldCheck } from 'lucide-react';
import type { BuildsSnapshot } from '../../lib/buildsIdb';
import { estimateBuildsSnapshotBytes, snapshotReasonLabel } from '../../lib/buildsIdb';
import { InfoTip } from './SettingsControls';
import { formatBytes, formatDateTime, pluralize } from './settingsUtils';
import {
  browserPersistStatusLabel,
  type BrowserPersistState,
  type BrowserStorageEstimate,
} from './settingsDataTools';

export interface SnapshotsListProps {
  snapshots: readonly BuildsSnapshot[];
  loaded: boolean;
  busyId?: string | null;
  onRestore: (snapshot: BuildsSnapshot) => void;
}

/** Presentational build-snapshot list (newest first) used by Settings → Storage. */
export function SnapshotsList({ snapshots, loaded, busyId, onRestore }: SnapshotsListProps) {
  if (!loaded) return <p className="settings-hint">Loading snapshots…</p>;
  if (snapshots.length === 0) {
    return (
      <p className="settings-hint settings-snapshots-empty">
        No snapshots yet. Snapshots are saved automatically at launch and before import, restore or deleting builds.
      </p>
    );
  }
  return (
    <ul className="settings-snapshot-list" aria-label="Build snapshots">
      {snapshots.map((snap) => {
        const when = formatDateTime(new Date(snap.createdAt).toISOString());
        return (
          <li key={snap.id} className="settings-snapshot-row" data-snapshot-id={snap.id} data-snapshot-reason={snap.reason}>
            <div className="settings-snapshot-main">
              <span className="settings-snapshot-when">{when}</span>
              <span className="settings-snapshot-meta">
                {pluralize(snap.builds.length, 'build')} · {snap.label || snapshotReasonLabel(snap.reason)} · {formatBytes(estimateBuildsSnapshotBytes(snap))}
              </span>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-ghost settings-snapshot-restore"
              onClick={() => onRestore(snap)}
              disabled={!!busyId}
            >
              Restore
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export interface BrowserStorageCardProps {
  estimate: BrowserStorageEstimate | null;
  persistStatus: BrowserPersistState | null;
  canProtect: boolean;
  busy: boolean;
  note: string | null;
  onProtect: () => void;
}

/** Browser-reported storage estimate + persistent-storage protection controls. */
export function BrowserStorageCard({
  estimate, persistStatus, canProtect, busy, note, onProtect,
}: BrowserStorageCardProps) {
  const supported = estimate?.supported === true;
  const percent = estimate?.percent ?? 0;
  const statusLabel = browserPersistStatusLabel(persistStatus);
  const protectDisabled = busy || !canProtect || persistStatus === 'protected';
  return (
    <div className="settings-usage settings-browser-storage" role="group" aria-label="Browser storage" data-browser-storage>
      <div className="settings-usage-head">
        <span className="settings-usage-title">Browser storage</span>
        <InfoTip label="Browser storage">
          Browser-reported estimate from the Storage API (IndexedDB, Cache Storage and service worker data).
          Coverage varies by browser and may exclude localStorage, which has its own estimate beside this one.
        </InfoTip>
        <span className="settings-usage-value">
          {!estimate
            ? 'Estimating…'
            : supported
              ? `${formatBytes(estimate.usageBytes ?? 0)} of ${formatBytes(estimate.quotaBytes ?? 0)} (${estimate.percent ?? 0}%)`
              : 'Unavailable'}
        </span>
      </div>
      {supported ? (
        <div
          className="settings-usage-bar"
          role="progressbar"
          aria-label="Browser storage estimate"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          <span
            className={`settings-usage-fill${percent >= 90 ? ' is-high' : percent >= 75 ? ' is-warn' : ''}`}
            style={{ width: `${Math.max(0, Math.min(100, percent))}%` }}
          />
        </div>
      ) : null}
      <p className="settings-hint">
        {estimate && !supported
          ? 'This browser does not report a storage estimate.'
          : 'Browser-reported estimate (IndexedDB, caches; may exclude localStorage).'}
      </p>
      <div className="settings-persist-row">
        <span className="settings-persist-status">
          {statusLabel}
          <InfoTip label="Storage protection">
            Asks the browser to keep this site&apos;s local data (saved builds, snapshots and caches) from being evicted
            when device space is low. Chromium decides automatically or by heuristic, Firefox shows a permission prompt,
            and Safari usually grants only to installed apps. Protection does not increase the storage quota.
          </InfoTip>
        </span>
        <button
          type="button"
          className="btn btn-sm btn-ghost settings-protect-btn"
          onClick={onProtect}
          disabled={protectDisabled}
        >
          <ShieldCheck size={13} aria-hidden="true" /> {busy ? 'Requesting…' : 'Protect storage'}
        </button>
      </div>
      {note ? <p className="settings-hint settings-persist-note" role="status">{note}</p> : null}
    </div>
  );
}

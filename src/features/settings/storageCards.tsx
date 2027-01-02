import { Download, Smartphone } from 'lucide-react';
import type { BuildsSnapshot } from '../../lib/buildsIdb';
import { estimateBuildsSnapshotBytes, snapshotReasonLabel } from '../../lib/buildsIdb';
import type { InstallHintContent, InstallPromptState } from '../../lib/storageHints';
import { useContextMenu, useContextMenuTrigger, menuItem, menuSeparator } from '../../components/ContextMenu';
import { copyTextToClipboard } from '../account/accountHelpers';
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

function snapshotStatusLabel(snap: BuildsSnapshot): string {
  const when = formatDateTime(new Date(snap.createdAt).toISOString());
  return `${snap.label || snapshotReasonLabel(snap.reason)} · ${when} · ${pluralize(snap.builds.length, 'build')} · ${formatBytes(estimateBuildsSnapshotBytes(snap))}`;
}

function SnapshotRow({ snap, busy, onRestore, menuApi }: {
  snap: BuildsSnapshot;
  busy: boolean;
  onRestore: (snapshot: BuildsSnapshot) => void;
  menuApi: ReturnType<typeof useContextMenu>;
}) {
  const when = formatDateTime(new Date(snap.createdAt).toISOString());
  const label = snap.label || snapshotReasonLabel(snap.reason);
  const trigger = useContextMenuTrigger(menuApi, () => [
    menuItem('restore', 'Restore snapshot…', () => onRestore(snap), { disabled: busy }),
    menuSeparator(),
    menuItem('copy-label', 'Copy label', () => { void copyTextToClipboard(label); }),
    menuItem('copy-status', 'Copy status', () => { void copyTextToClipboard(snapshotStatusLabel(snap)); }),
    menuItem('copy-id', 'Copy snapshot id', () => { void copyTextToClipboard(snap.id); }),
  ]);
  return (
    <li
      className="settings-snapshot-row"
      data-snapshot-id={snap.id}
      data-snapshot-reason={snap.reason}
      tabIndex={0}
      {...trigger}
    >
      <div className="settings-snapshot-main">
        <span className="settings-snapshot-when">{when}</span>
        <span className="settings-snapshot-meta">
          {pluralize(snap.builds.length, 'build')} · {label} · {formatBytes(estimateBuildsSnapshotBytes(snap))}
        </span>
      </div>
      <button
        type="button"
        className="btn btn-sm btn-ghost settings-snapshot-restore"
        onClick={() => onRestore(snap)}
        disabled={!!busy}
      >
        Restore
      </button>
    </li>
  );
}

/** Presentational build-snapshot list (newest first) used by Settings → Storage. */
export function SnapshotsList({ snapshots, loaded, busyId, onRestore }: SnapshotsListProps) {
  const menu = useContextMenu();
  if (!loaded) return <p className="settings-hint">Loading snapshots…</p>;
  if (snapshots.length === 0) {
    return (
      <p className="settings-hint settings-snapshots-empty">
        No snapshots yet. Snapshots are saved automatically at launch and before import, restore or deleting builds.
      </p>
    );
  }
  return (
    <>
      <ul className="settings-snapshot-list" aria-label="Build snapshots">
        {snapshots.map((snap) => (
          <SnapshotRow
            key={snap.id}
            snap={snap}
            busy={!!busyId}
            onRestore={onRestore}
            menuApi={menu}
          />
        ))}
      </ul>
      {menu.menu}
    </>
  );
}

export interface BrowserStorageCardProps {
  estimate: BrowserStorageEstimate | null;
  persistStatus: BrowserPersistState | null;
}

/** Plain-language explanation of the automatic persistent-storage status. */
export function persistStatusExplanation(status: BrowserPersistState | null): string {
  if (status === 'protected') {
    return 'The browser keeps this site\'s local data and will not evict it when device space is low. Requested automatically — no action needed.';
  }
  if (status === 'unprotected') {
    return 'The browser has not granted persistent storage yet. The app asks automatically at launch, after your first interaction and after your first saved build; the browser makes the final decision, so local data may still be evicted if device space is very low.';
  }
  if (status === 'unsupported') {
    return 'This browser does not support persistent storage. Local builds remain in this browser until you clear site data — export a backup to keep them safe.';
  }
  return 'Checking whether the browser keeps local data protected… The app asks automatically at launch.';
}

/** Browser-reported storage estimate + honest automatic persistent-storage status (no toggle). */
export function BrowserStorageCard({ estimate, persistStatus }: BrowserStorageCardProps) {
  const supported = estimate?.supported === true;
  const percent = estimate?.percent ?? 0;
  const statusLabel = browserPersistStatusLabel(persistStatus);
  return (
    <div className="settings-usage settings-browser-storage" role="group" aria-label="Browser storage" data-browser-storage>
      <div className="settings-usage-head">
        <span className="settings-usage-title">Browser storage</span>
        <InfoTip label="Browser storage">
          Browser-reported estimate from the Storage API (IndexedDB, Cache Storage and service worker data).
          Coverage varies by browser and may exclude localStorage, which has its own estimate under Advanced storage details.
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
        <span className="settings-persist-label">Storage protection</span>
        <span
          className={`settings-persist-status is-${persistStatus ?? 'unknown'}`}
          data-persist-status={persistStatus ?? 'unknown'}
        >
          {statusLabel}
        </span>
        <InfoTip label="Storage protection">
          Persistent storage asks the browser to keep this site&apos;s local data (saved builds, snapshots and caches)
          from being evicted when device space is low. The app requests it automatically at launch, after your first
          interaction and after your first saved build. Chromium decides automatically or by heuristic, Firefox may
          show a permission prompt, and Safari usually grants only to installed apps. Protection does not increase the
          storage quota.
        </InfoTip>
      </div>
      <p className="settings-hint settings-persist-explain" data-persist-explain>
        {persistStatusExplanation(persistStatus)}
      </p>
    </div>
  );
}

export interface InstallAppCardProps {
  install: InstallPromptState;
  hint: InstallHintContent | null;
  hintDismissed: boolean;
  busy: boolean;
  note: string | null;
  showDismissedHint: boolean;
  onInstall: () => void;
  onDismissHint: () => void;
  onShowHint: () => void;
}

/** Install-app row: native prompt when available, contextual Safari/iOS steps + backup-first warning otherwise. */
export function InstallAppCard({
  install, hint, hintDismissed, busy, note, showDismissedHint, onInstall, onDismissHint, onShowHint,
}: InstallAppCardProps) {
  const hiddenHint = hint !== null && hintDismissed && !showDismissedHint;
  return (
    <div
      className="settings-usage settings-install-card"
      role="group"
      aria-label="Install app"
      data-install-app
      data-install-platform={install.platform}
    >
      <div className="settings-usage-head">
        <span className="settings-usage-title">
          <Smartphone size={12} aria-hidden="true" /> Install app
        </span>
        <InfoTip label="Install app">
          Installing adds Siralim Atlas to your home screen or dock with its own window. If the browser offers an install
          prompt, Install app opens it. On Safari / iOS the steps are shown instead. Always export a backup or use
          cloud backup first — a newly installed Safari app starts with separate, empty storage.
        </InfoTip>
        <span className="settings-usage-value settings-install-status">
          {install.installed
            ? 'Installed'
            : install.canPrompt
              ? 'Ready to install'
              : hint
                ? 'Manual steps'
                : 'Use browser menu'}
        </span>
      </div>
      {install.installed ? (
        <p className="settings-hint">Siralim Atlas is installed and running as an app on this device.</p>
      ) : install.canPrompt ? (
        <div className="settings-install-actions">
          <button type="button" className="btn btn-sm btn-gold settings-install-btn" onClick={onInstall} disabled={busy}>
            <Download size={13} aria-hidden="true" /> {busy ? 'Opening prompt…' : 'Install app'}
          </button>
          <span className="settings-hint">Back up or sync your builds first so the installed app can restore them.</span>
        </div>
      ) : hint ? (
        hiddenHint ? (
          <div className="settings-install-actions">
            <span className="settings-hint">Install steps hidden on this device.</span>
            <button type="button" className="btn btn-sm btn-ghost settings-install-show" onClick={onShowHint}>
              Show install steps
            </button>
          </div>
        ) : (
          <>
            <div className="settings-install-title">{hint.title}</div>
            <ol className="settings-install-steps">
              {hint.steps.map((step) => <li key={step}>{step}</li>)}
            </ol>
            <p className="settings-install-warning" role="note">{hint.warning}</p>
            <div className="settings-install-actions">
              <button type="button" className="btn btn-sm btn-ghost settings-install-dismiss" onClick={onDismissHint}>
                Dismiss install hint
              </button>
            </div>
          </>
        )
      ) : (
        <p className="settings-hint">
          No install prompt is available in this browser. Use your browser menu → Install app / Add to Home Screen.
          Back up or sync your builds first — a newly installed app can start with separate storage.
        </p>
      )}
      {note ? <p className="settings-hint settings-install-note" role="status">{note}</p> : null}
    </div>
  );
}

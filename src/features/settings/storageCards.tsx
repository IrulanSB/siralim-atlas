import { Download, Smartphone, ShieldCheck } from 'lucide-react';
import type { BuildsSnapshot } from '../../lib/buildsIdb';
import { estimateBuildsSnapshotBytes, snapshotReasonLabel } from '../../lib/buildsIdb';
import type { InstallHintContent, InstallPromptState } from '../../lib/storageHints';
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
          prompt, Install app opens it. On Safari / iOS the steps are shown instead. Always export a backup or turn on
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

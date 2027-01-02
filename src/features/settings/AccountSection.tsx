import { Link } from 'react-router-dom';
import { User } from 'lucide-react';
import { formatDateTime } from '../../lib/format';
import { useAccountSyncSummary, useCloudSync } from '../account/CloudSyncProvider';
import { describeCloudStatus } from '../account/accountHelpers';
import { SettingsSectionHeader } from './SettingsControls';
import { settingsSectionDomId, settingsSectionPath } from './settingsSections';

/** Settings → Account & sync: compact status + link to the full /profile page. */
export function AccountSection() {
  const {
    session, user, syncState, syncing, pending, outboxPending, notBackedUpCount, saveStateWarning,
    conflicts, lastError, global, daily,
  } = useCloudSync();
  const summary = useAccountSyncSummary();
  const signedIn = !!session && !!user;
  const cloudStatus = signedIn ? describeCloudStatus({
    signedIn: true,
    autoBackup: syncState.autoBackup,
    syncing,
    initialized: syncState.initialized,
    lastSyncedAt: syncState.lastSyncedAt,
    outboxPending,
    pendingChanges: pending.pendingCount,
    dirtySince: syncState.dirtySince,
    lastEditAt: syncState.lastEditAt,
    notBackedUp: notBackedUpCount,
    guardedDeletes: pending.guardedDeleteIds.length,
    pause: syncState.pause,
    global,
    lastError,
    daily,
    now: Date.now(),
  }) : null;

  return (
    <section
      className="settings-section"
      id={settingsSectionDomId('account')}
      data-section-id="account"
      aria-labelledby="settings-account-heading"
    >
      <SettingsSectionHeader
        icon={<User size={14} />}
        title="Account & sync"
        titleId="settings-account-heading"
        helper="Optional cloud backup account, profile and sync."
        tip="Accounts are optional; signing in enables cloud backup and syncing builds across devices."
      />

      <dl className="settings-facts">
        <div>
          <dt>Status</dt>
          <dd>{signedIn ? (syncing ? 'Syncing…' : summary.label) : 'Not signed in'}</dd>
        </div>
        <div>
          <dt>Profile</dt>
          <dd>{signedIn ? `${user.displayName || user.username} (@${user.username})` : 'Guest — local only'}</dd>
        </div>
        <div>
          <dt>Last synced</dt>
          <dd>{signedIn && syncState.lastSyncedAt ? formatDateTime(syncState.lastSyncedAt) : '—'}</dd>
        </div>
      </dl>

      {signedIn ? (
        (pending.pendingCount > 0 || outboxPending > 0 || pending.guardedDeleteIds.length > 0 || notBackedUpCount > 0 || conflicts.length > 0 || lastError || saveStateWarning) && (
          <p className={`settings-hint${saveStateWarning ? ' settings-warn' : ''}`} role={saveStateWarning ? 'alert' : undefined} data-cloud-save-warning={saveStateWarning ? 'true' : undefined}>
            {cloudStatus?.detail && (pending.pendingCount > 0 || outboxPending > 0 || pending.guardedDeleteIds.length > 0 || notBackedUpCount > 0 || lastError || saveStateWarning)
              ? `${cloudStatus.detail} ` : ''}
            {conflicts.length > 0 ? `${conflicts.length} conflict${conflicts.length === 1 ? '' : 's'} need attention. ` : ''}
            {lastError ? `${lastError.message} ` : ''}
            {saveStateWarning ? saveStateWarning : ''}
          </p>
        )
      ) : (
        <p className="settings-hint">
          Sign in with a username and password (no email) to sync builds across devices; guests keep
          local builds, share codes and submissions.
        </p>
      )}

      <div className="settings-actions">
        <Link className="btn btn-sm btn-gold" to="/profile">
          <User size={13} aria-hidden="true" /> {signedIn ? 'Open profile & sync' : 'Sign in or create account'}
        </Link>
        <Link className="btn btn-sm btn-ghost" to={settingsSectionPath('storage')}>
          Storage &amp; backup
        </Link>
      </div>
    </section>
  );
}

import { Link } from 'react-router-dom';
import { User } from 'lucide-react';
import { formatDateTime } from '../../lib/format';
import { useAccountSyncSummary, useCloudSync } from '../account/CloudSyncProvider';
import { SettingsSectionHeader } from './SettingsControls';
import { settingsSectionDomId } from './settingsSections';

/** Settings → Account & sync: compact status + link to the full /profile page. */
export function AccountSection() {
  const { session, user, syncState, syncing, pending, conflicts, lastError } = useCloudSync();
  const summary = useAccountSyncSummary();
  const signedIn = !!session && !!user;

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
        helper="Optional profile and cloud build sync."
        tip="Accounts are optional: local builds, share codes and submissions work as a guest. Signing in lets you upload device builds on purpose and sync them across devices; conflicts are resolved explicitly."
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
        <p className="settings-hint">
          {pending.pendingCount > 0 ? `${pending.pendingCount} change${pending.pendingCount === 1 ? '' : 's'} pending. ` : ''}
          {conflicts.length > 0 ? `${conflicts.length} conflict${conflicts.length === 1 ? '' : 's'} need attention. ` : ''}
          {lastError ? `${lastError.message} ` : ''}
          Upload local builds, resolve conflicts, check usage or change your password on the profile page.
        </p>
      ) : (
        <p className="settings-hint">
          Sign in with a username and password (no email) to sync saved builds across devices. Guests keep
          local builds, share codes and submissions.
        </p>
      )}

      <div className="settings-actions">
        <Link className="btn btn-sm btn-gold" to="/profile">
          <User size={13} aria-hidden="true" /> {signedIn ? 'Open profile & sync' : 'Sign in or create account'}
        </Link>
      </div>
    </section>
  );
}

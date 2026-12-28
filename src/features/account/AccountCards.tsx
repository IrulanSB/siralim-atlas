import { AlertTriangle, CloudOff, HardDrive, RefreshCw, Upload } from 'lucide-react';
import { formatDateTime } from '../../lib/format';
import { formatByteSize, type CloudConflict, type ConflictResolution, type UploadCandidate } from '../../lib/cloudSync';
import type { Build } from '../../lib/types';

export function buildTitle(build: Build | null | undefined, fallback = 'Untitled build'): string {
  const name = typeof build?.name === 'string' ? build.name.trim() : '';
  return name || fallback;
}

export function skippedReasonLabel(reason: string): string {
  switch (reason) {
    case 'exists': return 'Already in cloud';
    case 'conflict': return 'Conflict';
    case 'deleted': return 'Deleted in cloud';
    case 'quota_exceeded': return 'Cloud limit reached';
    case 'build_too_large':
    case 'too_large': return 'Too large';
    case 'invalid':
    case 'invalid_build': return 'Not uploadable';
    case 'not_processed': return 'Not processed';
    default: return reason.replace(/_/g, ' ');
  }
}

export function UploadCandidateList({
  candidates,
  compact = false,
}: {
  candidates: readonly UploadCandidate[];
  compact?: boolean;
}) {
  if (candidates.length === 0) {
    return <p className="account-empty">No builds on this device need uploading.</p>;
  }
  return (
    <ul className={`account-candidate-list${compact ? ' is-compact' : ''}`} aria-label="Local builds">
      {candidates.map((candidate) => {
        const warning = candidate.status !== 'ready' || candidate.failed;
        const message = candidate.reason ?? candidate.failed?.message;
        return (
          <li key={candidate.id} className={`account-candidate${warning ? ' is-warn' : ''}`}>
            <span className="account-candidate-icon" aria-hidden="true">
              {warning ? <AlertTriangle size={13} /> : <HardDrive size={13} />}
            </span>
            <span className="account-candidate-main">
              <span className="account-candidate-title">{candidate.title}</span>
              <span className="account-candidate-meta">
                {formatByteSize(candidate.sizeBytes)}
                {candidate.dismissed ? ' · local only' : ''}
                {candidate.failed ? ` · ${skippedReasonLabel(candidate.failed.kind)}` : ''}
              </span>
              {message ? <span className="account-candidate-note">{message}</span> : null}
            </span>
            <span className={`account-candidate-status${warning ? ' is-warn' : ''}`}>
              {candidate.status === 'ready' ? 'Ready' : candidate.status === 'too_large' ? 'Too large' : 'Invalid'}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export interface ConflictCardProps {
  conflict: CloudConflict;
  /** Live local build for this id (undefined = unknown, null = deleted locally). */
  localBuild?: Build | null;
  busy?: boolean;
  error?: string | null;
  onResolve: (id: string, resolution: ConflictResolution) => void;
}

export function ConflictCard({ conflict, localBuild, busy = false, error, onResolve }: ConflictCardProps) {
  const local = localBuild === undefined ? conflict.local : localBuild;
  const hasLocal = !!local;
  const serverDeleted = !!conflict.server.deletedAt;
  const serverTitle = conflict.server.title?.trim() || conflict.title || conflict.id;
  const localTitle = buildTitle(local, conflict.title || 'Untitled build');

  const actions: { resolution: ConflictResolution; label: string; className: string; aria: string }[] = [];
  if (hasLocal && !serverDeleted) {
    actions.push(
      { resolution: 'keep_local', label: 'Keep local', className: 'btn btn-sm btn-primary', aria: `Keep local build for ${localTitle}` },
      { resolution: 'use_server', label: 'Use server', className: 'btn btn-sm', aria: `Use server copy for ${localTitle}` },
      { resolution: 'duplicate_local', label: 'Duplicate local copy', className: 'btn btn-sm btn-ghost', aria: `Duplicate local copy of ${localTitle}` },
    );
  } else if (hasLocal && serverDeleted) {
    actions.push(
      { resolution: 'keep_local', label: 'Keep local as new build', className: 'btn btn-sm btn-primary', aria: `Keep local build ${localTitle} as a new build` },
      { resolution: 'use_server', label: 'Remove local build', className: 'btn btn-sm btn-ghost', aria: `Remove local build ${localTitle}` },
    );
  } else if (!hasLocal && !serverDeleted) {
    actions.push(
      { resolution: 'use_server', label: 'Restore cloud copy', className: 'btn btn-sm', aria: `Restore cloud copy ${serverTitle}` },
      { resolution: 'keep_local', label: 'Keep local deletion', className: 'btn btn-sm btn-danger', aria: `Delete cloud copy ${serverTitle}` },
    );
  } else {
    actions.push(
      { resolution: 'use_server', label: 'Remove conflict', className: 'btn btn-sm', aria: `Remove conflict for ${conflict.id}` },
    );
  }

  return (
    <div className={`account-conflict${hasLocal ? '' : ' is-deleted'}`} data-testid={`conflict-${conflict.id}`}>
      <div className="account-conflict-head">
        <span className="account-conflict-icon" aria-hidden="true"><AlertTriangle size={14} /></span>
        <div className="account-conflict-title-wrap">
          <div className="account-conflict-title">{localTitle}</div>
          <div className="account-conflict-sub">
            Changed on both sides · cloud v{conflict.server.version} · updated {formatDateTime(conflict.server.updatedAt)}
          </div>
        </div>
      </div>
      <dl className="account-conflict-facts">
        <div>
          <dt>On this device</dt>
          <dd>
            {hasLocal
              ? <>{localTitle} · edited locally{local?.updatedAt ? ` · ${formatDateTime(local.updatedAt)}` : ''}</>
              : 'Local build was deleted on this device.'}
          </dd>
        </div>
        <div>
          <dt>In your account</dt>
          <dd>
            {serverDeleted
              ? 'Deleted from your cloud library.'
              : `${serverTitle} · v${conflict.server.version} · ${formatDateTime(conflict.server.updatedAt)}`}
          </dd>
        </div>
      </dl>
      <p className="account-conflict-hint">
        Sync never overwrites automatically. Keep local uploads your device copy over the cloud copy
        {serverDeleted ? ' (under a new id, since cloud deletions can’t be undone in place)' : ''}; Use server replaces the local copy.
        {hasLocal && !serverDeleted ? ' Duplicating keeps the server copy here and saves your local copy as a new build.' : ''}
      </p>
      <div className="account-conflict-actions" role="group" aria-label={`Resolve conflict for ${localTitle}`}>
        {actions.map((action) => (
          <button
            key={action.resolution}
            type="button"
            className={action.className}
            disabled={busy}
            aria-label={action.aria}
            onClick={() => onResolve(conflict.id, action.resolution)}
          >
            {action.label}
          </button>
        ))}
      </div>
      {error ? (
        <p className="account-inline-error" role="alert">
          <AlertTriangle size={12} aria-hidden="true" /> <span>{error}</span>
        </p>
      ) : null}
    </div>
  );
}

export function UploadResultList({
  uploaded,
  skipped,
}: {
  uploaded: readonly { id: string; title: string; version: number }[];
  skipped: readonly { id: string; title: string; reason: string; message: string }[];
}) {
  return (
    <div className="account-upload-result">
      {uploaded.length > 0 ? (
        <p className="account-upload-ok" role="status">
          <Upload size={13} aria-hidden="true" /> Uploaded {uploaded.length} build{uploaded.length === 1 ? '' : 's'}.
        </p>
      ) : null}
      {skipped.length > 0 ? (
        <div className="account-upload-skipped">
          <div className="account-sub-label">
            <CloudOff size={12} aria-hidden="true" /> Skipped ({skipped.length})
          </div>
          <ul className="account-skip-list">
            {skipped.map((item) => (
              <li key={`${item.id}-${item.reason}`}>
                <span className="account-skip-title">{item.title || item.id}</span>
                <span className="account-skip-meta">{skippedReasonLabel(item.reason)} · {item.message}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

export function SyncStatusIcon({ syncing }: { syncing: boolean }) {
  return <RefreshCw size={13} aria-hidden="true" className={syncing ? 'is-spinning' : undefined} />;
}

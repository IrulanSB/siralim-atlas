import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Clock, History, RefreshCw, RotateCcw, Trash2 } from 'lucide-react';
import { Modal } from '../../components/ui';
import { InfoTip } from '../../components/obsidian';
import { useContextMenu, useContextMenuTrigger, menuItem, menuSeparator } from '../../components/ContextMenu';
import { formatDateTime, formatNumber, pluralize } from '../../lib/format';
import { formatByteSize } from '../../lib/cloudSync';
import type {
  CloudBuildItem, CloudBuildVersionDetail, CloudBuildVersionList, CloudBuildVersionMeta, CloudTrashItem,
} from '../../lib/accountApi';
import { useBuilds } from '../../lib/store';
import { useCloudSync } from './CloudSyncProvider';
import {
  copyTextToClipboard, formatRelativeTime, formatResetsAt, trashExpiryLabel, trashItemActive, versionMetaLabel,
} from './accountHelpers';

function VersionRow({ entryId, entryTitle, version, currentVersion, backupBusy, menuApi, onPreview, onRestore }: {
  entryId: string;
  entryTitle: string;
  version: CloudBuildVersionMeta;
  currentVersion?: number;
  backupBusy: boolean;
  menuApi: ReturnType<typeof useContextMenu>;
  onPreview: () => void;
  onRestore: () => void;
}) {
  const title = version.title || entryTitle;
  const label = `${title} ${versionMetaLabel(version)}`;
  const restoreDisabled = version.current || backupBusy
    || (version.version > (currentVersion ?? version.version) && version.version === currentVersion);
  const trigger = useContextMenuTrigger(menuApi, () => [
    menuItem('preview', 'Preview version', onPreview),
    menuItem('restore', 'Restore version…', onRestore, { disabled: restoreDisabled }),
    menuSeparator(),
    menuItem('copy-label', 'Copy version label', () => { void copyTextToClipboard(label); }),
    menuItem('copy-status', 'Copy status', () => {
      void copyTextToClipboard(`${label} · ${formatDateTime(version.updatedAt)} · ${formatByteSize(version.sizeBytes)}`);
    }),
    menuItem('copy-id', 'Copy build id', () => { void copyTextToClipboard(entryId); }),
  ]);
  return (
    <li className="account-version-row" data-version-number={version.version} tabIndex={0} {...trigger}>
      <div className="account-version-row-main">
        <span className="account-version-row-title">
          {title}
          <span className="account-version-tag">{versionMetaLabel(version)}</span>
        </span>
        <span className="account-version-row-meta">
          {formatDateTime(version.updatedAt)} · {formatByteSize(version.sizeBytes)}
        </span>
      </div>
      <div className="account-version-row-actions">
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          aria-label={`Preview ${entryTitle} version ${version.version}`}
          onClick={onPreview}
        >
          Preview
        </button>
        <button
          type="button"
          className="btn btn-sm"
          disabled={restoreDisabled}
          aria-label={`Restore ${entryTitle} version ${version.version}`}
          onClick={onRestore}
        >
          <RotateCcw size={12} aria-hidden="true" /> Restore
        </button>
      </div>
    </li>
  );
}

function TrashRow({ item, active, busy, backupBusy, note, menuApi, onRestore, onPurge }: {
  item: CloudTrashItem;
  active: boolean;
  busy: boolean;
  backupBusy: boolean;
  note: { id: string; kind: 'error' | 'info'; message: string } | null;
  menuApi: ReturnType<typeof useContextMenu>;
  onRestore: () => void;
  onPurge: () => void;
}) {
  const title = item.title || item.id;
  const statusLine = `${title} · v${item.version} · ${formatByteSize(item.sizeBytes)} · deleted ${formatDateTime(item.deletedAt)} · ${trashExpiryLabel(item.expiresAt)}`;
  const trigger = useContextMenuTrigger(menuApi, () => [
    menuItem('restore', 'Restore from trash', onRestore, { disabled: busy || !active || backupBusy }),
    menuItem('purge', 'Delete forever…', onPurge, { disabled: busy || backupBusy, danger: true }),
    menuSeparator(),
    menuItem('copy-label', 'Copy label', () => { void copyTextToClipboard(title); }),
    menuItem('copy-status', 'Copy status', () => { void copyTextToClipboard(statusLine); }),
    menuItem('copy-id', 'Copy build id', () => { void copyTextToClipboard(item.id); }),
  ]);
  return (
    <li
      className={`account-trash-row${active ? '' : ' is-expired'}`}
      data-trash-id={item.id}
      tabIndex={0}
      {...trigger}
    >
      <div className="account-trash-main">
        <span className="account-trash-title">{title}</span>
        <span className="account-trash-meta">
          v{item.version} · {formatByteSize(item.sizeBytes)} · deleted {formatDateTime(item.deletedAt)} ·{' '}
          <span className={active ? 'account-trash-countdown' : 'account-trash-expired'}>
            <Clock size={11} aria-hidden="true" /> {trashExpiryLabel(item.expiresAt)}
            {item.expiresAt ? ` (${formatDateTime(item.expiresAt)})` : ''}
          </span>
        </span>
        {note?.id === item.id ? (
          <span className={note.kind === 'error' ? 'account-inline-error' : 'account-hint'} role={note.kind === 'error' ? 'alert' : 'status'}>
            {note.message}
          </span>
        ) : null}
      </div>
      <div className="account-trash-actions">
        <button
          type="button"
          className="btn btn-sm btn-gold"
          disabled={busy || !active || backupBusy}
          aria-label={`Restore ${title} from trash`}
          onClick={onRestore}
        >
          <RotateCcw size={12} aria-hidden="true" /> {busy ? 'Restoring…' : 'Restore'}
        </button>
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          disabled={busy || backupBusy}
          aria-label={`Delete ${title} forever`}
          onClick={onPurge}
        >
          <Trash2 size={12} aria-hidden="true" /> Delete forever
        </button>
      </div>
    </li>
  );
}

export interface RestoreConflictState {
  id: string;
  version: number;
  title: string;
  server: CloudBuildItem;
}

/** Per-build cloud version history (last 5; preview, restore with confirmation + conflict choice). */
export function CloudVersionsPanel() {
  const cloud = useCloudSync();
  const { builds } = useBuilds();
  const menu = useContextMenu();
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [lists, setLists] = useState<Record<string, CloudBuildVersionList | null>>({});
  const [loading, setLoading] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string | null>>({});
  const [preview, setPreview] = useState<{ loading: boolean; id: string; version: number; title: string; detail: CloudBuildVersionDetail | null; error: string | null } | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<{ id: string; version: number; title: string } | null>(null);
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<RestoreConflictState | null>(null);
  const [conflictBusy, setConflictBusy] = useState(false);

  const entries = Object.entries(cloud.syncState.builds)
    .filter(([, entry]) => !entry.deleted)
    .map(([id, entry]) => ({
      id,
      version: entry.version,
      title: entry.title || builds.find((build) => build.id === id)?.name || id,
      updatedAt: entry.serverUpdatedAt,
    }))
    .sort((a, b) => a.title.localeCompare(b.title));

  const loadVersions = useCallback(async (id: string) => {
    setLoading((prev) => ({ ...prev, [id]: true }));
    setErrors((prev) => ({ ...prev, [id]: null }));
    const res = await cloud.fetchVersions(id);
    if (res.ok) {
      setLists((prev) => ({ ...prev, [id]: res.data }));
    } else {
      const message = res.message || `Could not load versions (${res.error}).`;
      setErrors((prev) => ({ ...prev, [id]: message }));
    }
    setLoading((prev) => ({ ...prev, [id]: false }));
  }, [cloud]);

  const toggle = (id: string) => {
    const next = !expanded[id];
    setExpanded((prev) => ({ ...prev, [id]: next }));
    if (next && !lists[id]) void loadVersions(id);
  };

  const openPreview = async (id: string, version: CloudBuildVersionMeta, title: string) => {
    setPreview({ loading: true, id, version: version.version, title, detail: null, error: null });
    const res = await cloud.fetchVersionDetail(id, version.version);
    setPreview((prev) => {
      if (!prev || prev.id !== id || prev.version !== version.version) return prev;
      if (res.ok) return { ...prev, loading: false, detail: res.data.item, error: null };
      return { ...prev, loading: false, detail: null, error: res.message || `Could not load version (${res.error}).` };
    });
  };

  const openRestore = (id: string, version: number, title: string) => {
    setRestoreError(null);
    setConflict(null);
    setRestoreTarget({ id, version, title });
  };

  const closeRestore = () => {
    if (restoreBusy || conflictBusy) return;
    setRestoreTarget(null);
    setRestoreError(null);
    setConflict(null);
  };

  const refreshAfterRestore = (id: string) => {
    void loadVersions(id);
    void cloud.refreshUsage();
  };

  const confirmRestore = async () => {
    if (!restoreTarget || restoreBusy) return;
    setRestoreBusy(true);
    setRestoreError(null);
    const outcome = await cloud.restoreVersion(restoreTarget.id, restoreTarget.version, restoreTarget.title);
    setRestoreBusy(false);
    if (outcome.status === 'ok') {
      refreshAfterRestore(restoreTarget.id);
      setRestoreTarget(null);
      return;
    }
    if (outcome.status === 'conflict' && outcome.server) {
      setConflict({ ...restoreTarget, server: outcome.server });
      setRestoreError(null);
      return;
    }
    setRestoreError(outcome.message ?? 'Could not restore this version.');
    if (outcome.status === 'expired' || outcome.status === 'not_found') {
      refreshAfterRestore(restoreTarget.id);
    }
  };

  const resendWithServerBase = async () => {
    if (!restoreTarget || !conflict || conflictBusy) return;
    setConflictBusy(true);
    const outcome = await cloud.restoreVersion(restoreTarget.id, restoreTarget.version, restoreTarget.title, conflict.server.version);
    setConflictBusy(false);
    if (outcome.status === 'ok') {
      refreshAfterRestore(restoreTarget.id);
      setRestoreTarget(null);
      setConflict(null);
      return;
    }
    if (outcome.status === 'conflict' && outcome.server) {
      setConflict({ ...restoreTarget, server: outcome.server });
      return;
    }
    setConflict(null);
    setRestoreError(outcome.message ?? 'Could not restore this version.');
  };

  const useServerFromConflict = async () => {
    if (!conflict || conflictBusy) return;
    setConflictBusy(true);
    const ok = await cloud.useServerCopy(conflict.server);
    setConflictBusy(false);
    if (ok) {
      refreshAfterRestore(conflict.id);
      setRestoreTarget(null);
      setConflict(null);
    } else {
      setRestoreError('Could not save the cloud copy on this device.');
    }
  };

  return (
    <section className="obs-panel account-panel" aria-labelledby="account-versions-title" data-account-versions>
      <header className="account-panel-head">
        <span className="account-panel-icon" aria-hidden="true"><History size={16} /></span>
        <div>
          <h2 id="account-versions-title">Cloud version history</h2>
          <p className="account-note">Each build keeps its last 5 cloud versions. Restore replaces the cloud copy and updates this device.</p>
        </div>
        <InfoTip
          label="Cloud version history"
          placement="left"
          content="Every cloud save stores a version snapshot in history (edits within 15 minutes coalesce into one version). History keeps the newest 5 versions per build and counts toward your free-tier cloud storage (8 MB history, 16 MB account total). Restoring a version creates a new current version and saves a snapshot of the replaced one. Cloud storage is limited and never unlimited."
        />
      </header>
      {entries.length === 0 ? (
        <p className="account-empty">No cloud builds yet. Builds appear here once automatic backup has uploaded them.</p>
      ) : (
        <ul className="account-version-builds" aria-label="Cloud builds with version history">
          {entries.map((entry) => {
            const isOpen = !!expanded[entry.id];
            const list = lists[entry.id];
            const busy = !!loading[entry.id];
            return (
              <li key={entry.id} className="account-version-build" data-version-build={entry.id}>
                <div className="account-version-build-head">
                  <div className="account-version-build-main">
                    <span className="account-version-build-title">{entry.title}</span>
                    <span className="account-version-build-meta">
                      v{entry.version} · updated {entry.updatedAt ? formatRelativeTime(entry.updatedAt) : 'unknown'}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    aria-expanded={isOpen}
                    aria-label={`${isOpen ? 'Hide' : 'Show'} cloud versions for ${entry.title}`}
                    onClick={() => toggle(entry.id)}
                  >
                    {isOpen ? 'Hide versions' : 'Versions'}
                  </button>
                </div>
                {isOpen ? (
                  <div className="account-version-list-wrap">
                    {busy && !list ? <p className="account-hint">Loading versions…</p> : null}
                    {errors[entry.id] ? (
                      <p className="account-inline-error" role="alert">
                        <AlertTriangle size={12} aria-hidden="true" /> <span>{errors[entry.id]}</span>
                      </p>
                    ) : null}
                    {list && list.items.length === 0 ? (
                      <p className="account-hint">No stored versions yet — new saves create version history.</p>
                    ) : null}
                    {list && list.items.length > 0 ? (
                      <ul className="account-version-list" aria-label={`Versions for ${entry.title}`}>
                        {list.items.map((version) => (
                          <VersionRow
                            key={version.version}
                            entryId={entry.id}
                            entryTitle={entry.title}
                            version={version}
                            currentVersion={list.currentVersion}
                            backupBusy={cloud.busyAction === 'backup'}
                            menuApi={menu}
                            onPreview={() => { void openPreview(entry.id, version, version.title || entry.title); }}
                            onRestore={() => openRestore(entry.id, version.version, version.title || entry.title)}
                          />
                        ))}
                      </ul>
                    ) : null}
                    <div className="account-version-foot">
                      <button type="button" className="btn btn-sm btn-ghost" onClick={() => { void loadVersions(entry.id); }} disabled={busy}>
                        <RefreshCw size={12} aria-hidden="true" className={busy ? 'is-spinning' : undefined} /> Refresh versions
                      </button>
                      <span className="account-hint">Keeps last {list?.limits.maxVersionsPerBuild ?? 5} versions · edits within {list?.limits.versionCoalesceMinutes ?? 15} min coalesce.</span>
                    </div>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {menu.menu}
      <Modal
        open={!!preview}
        onClose={() => setPreview(null)}
        title={preview ? `Preview v${preview.version}` : 'Preview version'}
        subtitle={preview?.title}
        size="md"
        footer={(
          <button type="button" className="btn btn-sm btn-primary" onClick={() => setPreview(null)}>Close</button>
        )}
      >
        {preview ? (
          <div className="account-modal-body">
            {preview.loading ? <p className="account-hint">Loading version…</p> : null}
            {preview.error ? (
              <p className="account-inline-error" role="alert">
                <AlertTriangle size={12} aria-hidden="true" /> <span>{preview.error}</span>
              </p>
            ) : null}
            {preview.detail ? (
              <dl className="account-facts">
                <div><dt>Title</dt><dd>{preview.detail.title || preview.title}</dd></div>
                <div><dt>Version</dt><dd>v{preview.detail.version}</dd></div>
                <div><dt>Saved</dt><dd>{formatDateTime(preview.detail.updatedAt)}</dd></div>
                <div><dt>Size</dt><dd>{formatByteSize(preview.detail.sizeBytes)}</dd></div>
                <div>
                  <dt>Build</dt>
                  <dd>
                    {preview.detail.build
                      ? `${typeof preview.detail.build.name === 'string' ? preview.detail.build.name : 'Untitled'} · ${Array.isArray(preview.detail.build.party) ? pluralize(preview.detail.build.party.length, 'party slot') : 'no party data'}`
                      : 'Build payload unavailable'}
                  </dd>
                </div>
              </dl>
            ) : null}
          </div>
        ) : null}
      </Modal>

      <Modal
        open={!!restoreTarget}
        onClose={closeRestore}
        title={conflict ? 'Cloud copy changed' : 'Restore cloud version?'}
        size="sm"
        footer={conflict ? (
          <>
            <button type="button" className="btn btn-sm btn-ghost" onClick={closeRestore} disabled={conflictBusy}>Cancel</button>
            <button type="button" className="btn btn-sm" onClick={() => { void useServerFromConflict(); }} disabled={conflictBusy}>
              Use cloud copy v{conflict.server.version}
            </button>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => { void resendWithServerBase(); }} disabled={conflictBusy}>
              {conflictBusy ? 'Restoring…' : `Restore v${conflict.version} on top of v${conflict.server.version}`}
            </button>
          </>
        ) : (
          <>
            <button type="button" className="btn btn-sm btn-ghost" onClick={closeRestore} disabled={restoreBusy}>Cancel</button>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => { void confirmRestore(); }} disabled={restoreBusy}>
              {restoreBusy ? 'Restoring…' : 'Restore version'}
            </button>
          </>
        )}
      >
        {restoreTarget ? (
          conflict ? (
            <>
              <p className="settings-confirm-lead">
                “{restoreTarget.title}” changed in your account since this list loaded (cloud copy is v{conflict.server.version}
                {conflict.server.deletedAt ? ', deleted' : ''}).
              </p>
              <p className="settings-confirm-detail">
                Restoring v{restoreTarget.version} on top of v{conflict.server.version} keeps the newer cloud copy as a history version,
                then makes v{restoreTarget.version} current and updates this device. Using the cloud copy saves v{conflict.server.version} here instead.
              </p>
            </>
          ) : (
            <>
              <p className="settings-confirm-lead">
                Restore “{restoreTarget.title}” v{restoreTarget.version} to your cloud copy and this device?
              </p>
              <p className="settings-confirm-detail">
                The current cloud version is kept in version history (last 5 kept). Your local copy of this build is replaced with the restored version.
              </p>
            </>
          )
        ) : null}
        {restoreError ? (
          <p className="account-inline-error" role="alert">
            <AlertTriangle size={12} aria-hidden="true" /> <span>{restoreError}</span>
          </p>
        ) : null}
      </Modal>
    </section>
  );
}

/** Cloud trash (30-day retention): countdown, restore, and purge with confirmation. */
export function CloudTrashPanel() {
  const cloud = useCloudSync();
  const menu = useContextMenu();
  const [items, setItems] = useState<CloudTrashItem[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [purgeTarget, setPurgeTarget] = useState<CloudTrashItem | null>(null);
  const [purgeBusy, setPurgeBusy] = useState(false);
  const [purgeError, setPurgeError] = useState<string | null>(null);
  const [rowNote, setRowNote] = useState<{ id: string; kind: 'error' | 'info'; message: string } | null>(null);
  const [conflict, setConflict] = useState<{ item: CloudTrashItem; server: CloudBuildItem } | null>(null);
  const [conflictBusy, setConflictBusy] = useState(false);

  const loadTrash = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await cloud.fetchTrash();
    if (res.ok) {
      setItems(res.data.items);
    } else {
      setError(res.message || `Could not load trash (${res.error}).`);
    }
    setLoading(false);
  }, [cloud]);

  useEffect(() => {
    void loadTrash();
    // Refresh trash after syncs so recently deleted builds appear.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloud.syncState.lastSyncedAt]);

  const restore = async (item: CloudTrashItem, baseVersion: number) => {
    if (busyId) return;
    setBusyId(item.id);
    setRowNote(null);
    setConflict(null);
    const outcome = await cloud.restoreFromTrash(item.id, baseVersion, item.title);
    setBusyId(null);
    if (outcome.status === 'ok') {
      setItems((prev) => (prev ? prev.filter((row) => row.id !== item.id) : prev));
      setRowNote({ id: item.id, kind: 'info', message: 'Restored to your cloud library and this device.' });
      return;
    }
    if (outcome.status === 'conflict' && outcome.server) {
      if (!outcome.server.deletedAt) {
        setConflict({ item, server: outcome.server });
      } else {
        setRowNote({ id: item.id, kind: 'info', message: 'The trash item changed — choose Restore again.' });
      }
      return;
    }
    if (outcome.status === 'expired') {
      setItems((prev) => (prev ? prev.filter((row) => row.id !== item.id) : prev));
    }
    setRowNote({ id: item.id, kind: 'error', message: outcome.message ?? 'Could not restore this trash item.' });
  };

  const resendTrashRestore = async () => {
    if (!conflict || conflictBusy) return;
    setConflictBusy(true);
    const outcome = await cloud.restoreFromTrash(conflict.item.id, conflict.server.version, conflict.item.title);
    setConflictBusy(false);
    if (outcome.status === 'ok') {
      setItems((prev) => (prev ? prev.filter((row) => row.id !== conflict.item.id) : prev));
      setConflict(null);
      return;
    }
    if (outcome.status === 'conflict' && outcome.server) {
      setConflict({ item: conflict.item, server: outcome.server });
      return;
    }
    setConflict(null);
    setRowNote({ id: conflict.item.id, kind: 'error', message: outcome.message ?? 'Could not restore this trash item.' });
  };

  const useCloudCopy = async () => {
    if (!conflict || conflictBusy) return;
    setConflictBusy(true);
    const ok = await cloud.useServerCopy(conflict.server);
    setConflictBusy(false);
    if (ok) {
      setItems((prev) => (prev ? prev.filter((row) => row.id !== conflict.item.id) : prev));
      setConflict(null);
    }
  };

  const openPurge = (item: CloudTrashItem) => {
    setPurgeError(null);
    setPurgeTarget(item);
  };

  const closePurge = () => {
    if (purgeBusy) return;
    setPurgeTarget(null);
    setPurgeError(null);
  };

  const confirmPurge = async () => {
    if (!purgeTarget || purgeBusy) return;
    setPurgeBusy(true);
    setPurgeError(null);
    const outcome = await cloud.purgeTrash(purgeTarget.id, purgeTarget.title);
    setPurgeBusy(false);
    if (outcome.status === 'ok') {
      setItems((prev) => (prev ? prev.filter((row) => row.id !== purgeTarget.id) : prev));
      setPurgeTarget(null);
      return;
    }
    if (outcome.status === 'not_found') {
      setItems((prev) => (prev ? prev.filter((row) => row.id !== purgeTarget.id) : prev));
      setPurgeTarget(null);
      return;
    }
    setPurgeError(outcome.message ?? 'Could not delete this item forever.');
  };

  return (
    <section className="obs-panel account-panel" aria-labelledby="account-trash-title" data-account-trash>
      <header className="account-panel-head">
        <span className="account-panel-icon" aria-hidden="true"><Trash2 size={16} /></span>
        <div>
          <h2 id="account-trash-title">Cloud trash</h2>
          <p className="account-note">Deleted cloud builds stay restorable for {cloud.limits?.trashRetentionDays ?? 30} days, then disappear automatically.</p>
        </div>
        <InfoTip
          label="Cloud trash"
          placement="left"
          content="Deleting a cloud build moves it to trash for 30 days (4 MB trash limit on the free tier). Restore brings it back to your cloud library and this device; Delete forever purges the payload and its version history. Trash counts toward your 16 MB account total."
        />
      </header>

      {conflict ? (
        <div className="account-conflict" role="group" aria-label="Trash restore conflict">
          <div className="account-conflict-head">
            <span className="account-conflict-icon" aria-hidden="true"><AlertTriangle size={14} /></span>
            <div className="account-conflict-title-wrap">
              <div className="account-conflict-title">{conflict.item.title || conflict.item.id}</div>
              <div className="account-conflict-sub">No longer in trash · cloud copy v{conflict.server.version} is active</div>
            </div>
          </div>
          <p className="account-conflict-hint">
            Another device restored this build. Save the active cloud copy v{conflict.server.version} to this device, or cancel.
          </p>
          <div className="account-conflict-actions">
            <button type="button" className="btn btn-sm btn-primary" disabled={conflictBusy} onClick={() => { void useCloudCopy(); }}>
              Use cloud copy v{conflict.server.version}
            </button>
            <button type="button" className="btn btn-sm btn-ghost" disabled={conflictBusy} onClick={() => setConflict(null)}>Cancel</button>
          </div>
        </div>
      ) : null}

      {loading && items === null ? <p className="account-hint">Loading trash…</p> : null}
      {error ? (
        <p className="account-inline-error" role="alert">
          <AlertTriangle size={12} aria-hidden="true" /> <span>{error}</span>
        </p>
      ) : null}
      {items && items.length === 0 ? (
        <p className="account-empty">Trash is empty. Deleted cloud builds show up here for 30 days.</p>
      ) : null}
      {items && items.length > 0 ? (
        <ul className="account-trash-list" aria-label="Cloud trash items">
          {items.map((item) => {
            const active = trashItemActive(item);
            const busy = busyId === item.id;
            return (
              <TrashRow
                key={item.id}
                item={item}
                active={active}
                busy={busy}
                backupBusy={cloud.busyAction === 'backup'}
                note={rowNote?.id === item.id ? rowNote : null}
                menuApi={menu}
                onRestore={() => { void restore(item, item.version); }}
                onPurge={() => openPurge(item)}
              />
            );
          })}
        </ul>
      ) : null}
      {menu.menu}
      <div className="account-actions">
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => { void loadTrash(); }} disabled={loading}>
          <RefreshCw size={12} aria-hidden="true" className={loading ? 'is-spinning' : undefined} /> {loading ? 'Refreshing…' : 'Refresh trash'}
        </button>
        {items ? (
          <span className="account-hint">
            {pluralize(items.length, 'item')} · expires after {cloud.limits?.trashRetentionDays ?? 30} days
            {cloud.daily ? ` · daily credits remaining ${formatNumber(cloud.daily.creditsRemaining)}` : ''}
          </span>
        ) : null}
      </div>

      <Modal
        open={!!purgeTarget}
        onClose={closePurge}
        title="Delete forever?"
        size="sm"
        footer={(
          <>
            <button type="button" className="btn btn-sm btn-ghost" onClick={closePurge} disabled={purgeBusy}>Cancel</button>
            <button type="button" className="btn btn-sm btn-danger" onClick={() => { void confirmPurge(); }} disabled={purgeBusy}>
              {purgeBusy ? 'Deleting…' : 'Delete forever'}
            </button>
          </>
        )}
      >
        {purgeTarget ? (
          <>
            <p className="settings-confirm-lead">
              Permanently delete “{purgeTarget.title || purgeTarget.id}” and its cloud version history?
            </p>
            <p className="settings-confirm-detail">
              This cannot be undone. Builds on your devices are not affected; only the cloud trash copy is purged.
            </p>
            {purgeError ? (
              <p className="account-inline-error" role="alert">
                <AlertTriangle size={12} aria-hidden="true" /> <span>{purgeError}</span>
              </p>
            ) : null}
          </>
        ) : null}
      </Modal>
    </section>
  );
}

/** Inline warning shown when a restore/trash action hit a budget or pause state. */
export function CloudPausedNotice({ untilLabel }: { untilLabel?: string }) {
  return (
    <div className="account-alert is-warn" role="status">
      <AlertTriangle size={13} aria-hidden="true" />
      <span>
        Cloud backup is temporarily paused{untilLabel ? ` until ${untilLabel}` : ''}. Local saving keeps working;
        {untilLabel ? ` auto-retry resumes after ${untilLabel}.` : ' retry after the UTC day resets.'}
      </span>
    </div>
  );
}

export function resolveResetsLabel(iso: string | null | undefined): string {
  return formatResetsAt(iso) || 'the UTC day reset';
}

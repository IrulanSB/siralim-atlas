import { forwardRef, useEffect, useState, type CSSProperties, type Ref } from 'react';
import { AlertTriangle, Check, RefreshCw, Save } from 'lucide-react';
import { BUILDS_SNAPSHOT_LIMIT } from '../../lib/buildsIdb';
import type { SaveIndicatorKind, SaveIndicatorState } from '../../lib/saveStatus';
import { useBuilds } from '../../lib/store';
import { useCloudSync } from '../account/CloudSyncProvider';
import {
  describeCloudStatus, formatResetsAt, type CloudStatusLine, type CloudStatusLineInput,
} from '../account/accountHelpers';
import { readExportReminder, type ExportReminder } from './settingsDataTools';
import { formatDateTime, getLocalStorageSafe, pluralize } from './settingsUtils';

export type SaveStatusTone = 'ok' | 'idle' | 'warn' | 'danger';

export interface SaveStatusRowModel {
  id: 'lastCommit' | 'journalOps' | 'localBuilds' | 'export' | 'cloud';
  label: string;
  value: string;
  tone: SaveStatusTone;
}

export interface SaveStatusPanelModel {
  kind: SaveIndicatorKind;
  label: string;
  detail: string;
  tone: SaveStatusTone;
  rows: SaveStatusRowModel[];
}

export interface SaveStatusPanelInput {
  indicator: SaveIndicatorState;
  buildCount: number;
  /** null until snapshots finish loading (renders "—", matching the honest Storage Health fallback). */
  snapshotCount: number | null;
  snapshotLimit?: number;
  exportReminder: ExportReminder;
  cloud: CloudStatusLineInput;
  now?: number;
}

function compactCloudLabel(status: CloudStatusLine, input: CloudStatusLineInput, now: number): string {
  const resets = formatResetsAt(input.pause?.resetsAt ?? input.global?.resetsAt);
  const pauseActive = !!input.pause
    && (input.pause.kind === 'quota' || (input.pause.until ?? 0) > now || input.pause.until === null);
  const globalPaused = input.global?.paused === true;
  if (status.label === 'Paused' && resets && (pauseActive || globalPaused)) return `Paused until ${resets}`;
  return status.label;
}

/** Pure view-model builder for the save status popover (status header + 5 compact rows). */
export function buildSaveStatusPanelModel(input: SaveStatusPanelInput): SaveStatusPanelModel {
  const now = Number.isFinite(input.now) ? (input.now as number) : Date.now();
  const { indicator } = input;
  const snapshotLimit = Math.max(0, Math.floor(input.snapshotLimit ?? BUILDS_SNAPSHOT_LIMIT));
  const snapshotValue = input.snapshotCount === null ? '—' : `${input.snapshotCount}/${snapshotLimit} snapshots`;
  const lastCommit = indicator.lastSavedAt
    ? formatDateTime(new Date(indicator.lastSavedAt).toISOString())
    : 'No saves yet';
  const exportValue = input.exportReminder.lastExport
    ? (input.exportReminder.overdue ? 'Overdue — export a backup' : formatDateTime(input.exportReminder.lastExport))
    : 'Never — export a backup';
  const cloud = describeCloudStatus(input.cloud);
  return {
    kind: indicator.kind,
    label: indicator.label,
    detail: indicator.detail,
    tone: indicator.tone,
    rows: [
      { id: 'lastCommit', label: 'Last local commit', value: lastCommit, tone: 'idle' },
      {
        id: 'journalOps',
        label: 'Pending journal ops',
        value: String(indicator.pendingJournalOps),
        tone: indicator.pendingJournalOps > 0 ? 'warn' : 'idle',
      },
      {
        id: 'localBuilds',
        label: 'Local builds',
        value: `${pluralize(input.buildCount, 'build')} · ${snapshotValue}`,
        tone: 'idle',
      },
      {
        id: 'export',
        label: 'Export reminder',
        value: exportValue,
        tone: input.exportReminder.warning ? 'danger' : 'ok',
      },
      {
        id: 'cloud',
        label: 'Cloud backup',
        value: compactCloudLabel(cloud, input.cloud, now),
        tone: cloud.tone,
      },
    ],
  };
}

function StatusIcon({ kind }: { kind: SaveIndicatorKind }) {
  const Icon = kind === 'error'
    ? AlertTriangle
    : kind === 'saving'
      ? RefreshCw
      : kind === 'journal'
        ? Save
        : Check;
  return (
    <Icon
      size={14}
      strokeWidth={1.75}
      aria-hidden="true"
      className={kind === 'saving' ? 'is-spinning' : undefined}
    />
  );
}

export interface SaveStatusPanelProps {
  model: SaveStatusPanelModel;
  onOpenStorageHealth: () => void;
}

/** Compact status panel: state header, five scannable rows and the Storage Health link button. */
export function SaveStatusPanel({ model, onOpenStorageHealth }: SaveStatusPanelProps) {
  return (
    <div className="save-status-panel" data-save-status-state={model.kind}>
      <div className={`save-status-head is-${model.tone}`} role="status">
        <span className="save-status-head-ico" aria-hidden="true"><StatusIcon kind={model.kind} /></span>
        <div className="save-status-head-text">
          <strong className="save-status-head-label">{model.label}</strong>
          <p className="save-status-head-detail">{model.detail}</p>
        </div>
      </div>
      <div className="save-status-rows">
        {model.rows.map((row) => (
          <div key={row.id} className={`save-status-row is-${row.tone}`} data-save-status-row={row.id}>
            <span className="save-status-row-label">{row.label}</span>
            <span className="save-status-row-value">{row.value}</span>
          </div>
        ))}
      </div>
      <div className="save-status-foot">
        <button
          type="button"
          className="save-status-link"
          data-save-status-open-storage="true"
          onClick={onOpenStorageHealth}
        >
          Open Storage Health →
        </button>
      </div>
    </div>
  );
}

export interface SaveStatusDialogProps {
  id: string;
  model: SaveStatusPanelModel;
  onOpenStorageHealth: () => void;
  style?: CSSProperties;
  placement?: 'top' | 'bottom' | 'left' | 'right';
}

/** Portaled dialog shell for the topbar save chip (topmost Esc, outside-click and focus handling live in SaveChip). */
export const SaveStatusDialog = forwardRef<HTMLDivElement, SaveStatusDialogProps>(function SaveStatusDialog(
  { id, model, onOpenStorageHealth, style, placement = 'bottom' },
  ref,
) {
  return (
    <div
      ref={ref}
      id={id}
      className="save-status-popover"
      role="dialog"
      aria-modal="true"
      aria-label="Save status"
      tabIndex={-1}
      data-save-status-popover="true"
      data-placement={placement}
      style={style}
    >
      <SaveStatusPanel model={model} onOpenStorageHealth={onOpenStorageHealth} />
    </div>
  );
});

export interface SaveStatusPopoverLiveProps {
  indicator: SaveIndicatorState;
  dialogId: string;
  dialogRef?: Ref<HTMLDivElement>;
  dialogStyle?: CSSProperties;
  placement?: 'top' | 'bottom' | 'left' | 'right';
  onOpenStorageHealth: () => void;
}

/**
 * Live popover content: mounted only while the popover is open so the topbar chip does not
 * subscribe to build/cloud churn when closed. Snapshots load asynchronously and honestly show
 * "—" until available (or if IndexedDB is unavailable).
 */
export function SaveStatusPopoverLive({
  indicator, dialogId, dialogRef, dialogStyle, placement, onOpenStorageHealth,
}: SaveStatusPopoverLiveProps) {
  const { builds, listSnapshots } = useBuilds();
  const cloud = useCloudSync();
  const [snapshotCount, setSnapshotCount] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    void listSnapshots().then(
      (list) => { if (alive) setSnapshotCount(list.length); },
      () => { if (alive) setSnapshotCount(null); },
    );
    return () => { alive = false; };
  }, [listSnapshots]);

  const now = Date.now();
  const model = buildSaveStatusPanelModel({
    indicator,
    buildCount: builds.length,
    snapshotCount,
    exportReminder: readExportReminder(getLocalStorageSafe(), now),
    cloud: {
      signedIn: !!cloud.session,
      autoBackup: cloud.autoBackup,
      syncing: cloud.syncing,
      initialized: cloud.syncState.initialized,
      lastSyncedAt: cloud.syncState.lastSyncedAt,
      outboxPending: cloud.outboxPending,
      pendingChanges: cloud.pending.pendingCount,
      pause: cloud.syncState.pause,
      global: cloud.global,
      lastError: cloud.lastError,
      daily: cloud.daily,
      now,
    },
    now,
  });

  return (
    <SaveStatusDialog
      ref={dialogRef}
      id={dialogId}
      model={model}
      onOpenStorageHealth={onOpenStorageHealth}
      style={dialogStyle}
      placement={placement}
    />
  );
}

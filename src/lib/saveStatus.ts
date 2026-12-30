/**
 * Pure save-indicator helpers shared by the topbar Save chip and Settings → Storage Health.
 *
 * Status ladder: Not saved (storage error) > Saving… (debounced write in flight) >
 * Journal N (recovery journal holds un-acked ops) > Saved (all changes committed locally).
 */
import type { BuildSaveStatus } from './store';
import { readBuildsJournal, readBuildsPriorStateMarker, type BuildsJournalState, type JournalStorage } from './buildsJournal';

export type SaveIndicatorKind = 'saved' | 'saving' | 'journal' | 'error';

export interface SaveIndicatorState {
  kind: SaveIndicatorKind;
  /** Compact label: `Saved`, `Saving…`, `Journal N`, `Not saved`. */
  label: string;
  /** Longer explanation for InfoTip/panel. */
  detail: string;
  tone: 'ok' | 'idle' | 'warn' | 'danger';
  pendingJournalOps: number;
  lastSavedAt: number | null;
}

export interface JournalSummary {
  pendingOps: number;
  updatedAt: number | null;
}

export function summarizeJournal(journal: BuildsJournalState | null | undefined): JournalSummary {
  if (!journal) return { pendingOps: 0, updatedAt: null };
  let pendingOps = 0;
  for (const tab of Object.values(journal.tabs)) {
    if (Array.isArray(tab.ops)) pendingOps += tab.ops.length;
  }
  return {
    pendingOps,
    updatedAt: typeof journal.updatedAt === 'number' && Number.isFinite(journal.updatedAt) ? journal.updatedAt : null,
  };
}

/** Reads the persisted recovery journal op count (0 when absent/corrupt/unavailable). */
export function readJournalSummary(storage: JournalStorage | null | undefined): JournalSummary {
  if (!storage) return { pendingOps: 0, updatedAt: null };
  try {
    return summarizeJournal(readBuildsJournal(storage));
  } catch {
    return { pendingOps: 0, updatedAt: null };
  }
}

/** Latest successful save timestamp from per-build statuses (null when none recorded). */
export function latestSaveTimestamp(saveStatuses: Record<string, BuildSaveStatus>): number | null {
  let latest: number | null = null;
  for (const status of Object.values(saveStatuses)) {
    if (typeof status.at === 'number' && Number.isFinite(status.at) && (latest === null || status.at > latest)) {
      latest = status.at;
    }
  }
  return latest;
}

export interface DeriveSaveIndicatorInput {
  saveStatuses: Record<string, BuildSaveStatus>;
  pendingJournalOps?: number;
  lastSavedAt?: number | null;
  markerUpdatedAt?: number | null;
  journalUpdatedAt?: number | null;
}

export function deriveSaveIndicator(input: DeriveSaveIndicatorInput): SaveIndicatorState {
  const statuses = Object.values(input.saveStatuses ?? {});
  const pendingJournalOps = Math.max(0, Math.floor(input.pendingJournalOps ?? 0));
  const errorStatus = statuses.find((status) => status.state === 'error');
  let lastSavedAt = input.lastSavedAt ?? latestSaveTimestamp(input.saveStatuses ?? {});
  if (lastSavedAt === null) lastSavedAt = input.markerUpdatedAt ?? input.journalUpdatedAt ?? null;

  if (errorStatus) {
    const message = errorStatus.error?.trim()
      ? errorStatus.error.trim()
      : 'Changes could not be saved in this browser. Free some space and try again.';
    return {
      kind: 'error',
      label: 'Not saved',
      detail: `Not saved — ${message} Your pending edits stay queued and retry automatically.`,
      tone: 'danger',
      pendingJournalOps,
      lastSavedAt,
    };
  }
  const saving = statuses.find((status) => status.state === 'saving');
  if (saving) {
    return {
      kind: 'saving',
      label: 'Saving…',
      detail: pendingJournalOps > 0
        ? `Saving changes to this device… (${pendingJournalOps} edit${pendingJournalOps === 1 ? '' : 's'} held in the recovery journal until the write completes).`
        : 'Saving changes to this device…',
      tone: 'idle',
      pendingJournalOps,
      lastSavedAt,
    };
  }
  if (pendingJournalOps > 0) {
    return {
      kind: 'journal',
      label: `Journal ${pendingJournalOps}`,
      detail: `${pendingJournalOps} pending edit${pendingJournalOps === 1 ? '' : 's'} held in the local recovery journal. They replay automatically on the next verified save or reload.`,
      tone: 'warn',
      pendingJournalOps,
      lastSavedAt,
    };
  }
  return {
    kind: 'saved',
    label: 'Saved',
    detail: lastSavedAt
      ? `All changes are saved locally (last saved ${new Date(lastSavedAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit' })}).`
      : 'All changes are saved locally.',
    tone: 'ok',
    pendingJournalOps,
    lastSavedAt,
  };
}

/** Convenience: reads journal + marker from storage and derives the indicator. */
export function readSaveIndicatorFromStorage(
  storage: (JournalStorage & { getItem(key: string): string | null }) | null | undefined,
  saveStatuses: Record<string, BuildSaveStatus>,
): SaveIndicatorState {
  const journal = readJournalSummary(storage);
  let markerUpdatedAt: number | null = null;
  try {
    markerUpdatedAt = readBuildsPriorStateMarker(storage)?.updatedAt ?? null;
  } catch {
    markerUpdatedAt = null;
  }
  return deriveSaveIndicator({
    saveStatuses,
    pendingJournalOps: journal.pendingOps,
    markerUpdatedAt,
    journalUpdatedAt: journal.updatedAt,
  });
}

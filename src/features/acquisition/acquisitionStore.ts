/**
 * Per-build persistence for the in-app Acquisition checklist.
 *
 * Ticks are stored separately from the printed Playbook progress
 * (`atlas.playbook.progress.*`), keyed by build id and stamped with a content
 * fingerprint + schema version. Stale keys are reconciled away on load using the
 * shared Playbook key rules, so progress survives harmless edits while removed
 * build pieces never inflate the completed count.
 */
import {
  reconcilePlaybookProgress,
  type PlaybookProgress,
  type PlaybookProgressValidity,
  type StorageLike,
} from '../../lib/playbookStore';
import type { Build } from '../../lib/types';
import { canonicalBuildContent } from '../playbook/playbookModel';

export type { PlaybookProgressValidity, StorageLike };

export interface AcquisitionProgress {
  steps: string[];
  shop: string[];
}

export const ACQUISITION_PROGRESS_VERSION = 1;

/** Storage key: one checklist per build, versioned schema. */
export function acquisitionProgressKey(buildId: string): string {
  return `atlas.acquisition.progress.${encodeURIComponent(buildId)}.v1`;
}

type AcquisitionProgressListener = (buildId: string) => void;
const progressListeners = new Set<AcquisitionProgressListener>();

/** Same-tab change feed so a header button and an embedded panel stay in sync. */
export function subscribeAcquisitionProgress(listener: AcquisitionProgressListener): () => void {
  progressListeners.add(listener);
  return () => { progressListeners.delete(listener); };
}

function notifyAcquisitionProgress(buildId: string): void {
  for (const listener of [...progressListeners]) {
    try { listener(buildId); } catch { /* listeners are independent */ }
  }
}

export function defaultAcquisitionStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    // Storage can be blocked (private mode / sandboxed iframe); fall back to in-memory state.
  }
  return null;
}

/** Short deterministic content fingerprint of the parts of a build that drive the checklist. */
export function acquisitionFingerprint(build: Build, snapshot?: string): string {
  const content = `${snapshot ?? build.dataVersion ?? ''}|${canonicalBuildContent(build)}`;
  let hash = 2166136261;
  for (let i = 0; i < content.length; i += 1) {
    hash ^= content.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `v${ACQUISITION_PROGRESS_VERSION}-${(hash >>> 0).toString(36)}-${content.length.toString(36)}`;
}

function emptyProgress(): AcquisitionProgress {
  return { steps: [], shop: [] };
}

function cleanList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of value) {
    if (typeof raw !== 'string' || !raw || seen.has(raw)) continue;
    seen.add(raw);
    out.push(raw);
  }
  return out;
}

export interface AcquisitionProgressRecord {
  version: number;
  contentHash: string;
  updatedAt: string;
  progress: AcquisitionProgress;
}

export function readAcquisitionProgressRecord(
  buildId: string,
  storage: StorageLike | null = defaultAcquisitionStorage(),
): AcquisitionProgressRecord | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(acquisitionProgressKey(buildId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    // Accept both the stamped record and a bare { steps, shop } payload.
    const source = parsed.progress && typeof parsed.progress === 'object'
      ? parsed.progress as Record<string, unknown>
      : parsed;
    return {
      version: typeof parsed.version === 'number' ? parsed.version : ACQUISITION_PROGRESS_VERSION,
      contentHash: typeof parsed.contentHash === 'string' ? parsed.contentHash : '',
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
      progress: {
        steps: cleanList(source.steps),
        shop: cleanList(source.shop),
      },
    };
  } catch {
    return null;
  }
}

export function writeAcquisitionProgress(
  buildId: string,
  progress: AcquisitionProgress,
  contentHash = '',
  storage: StorageLike | null = defaultAcquisitionStorage(),
): void {
  if (!storage) return;
  try {
    const record: AcquisitionProgressRecord = {
      version: ACQUISITION_PROGRESS_VERSION,
      contentHash,
      updatedAt: new Date().toISOString(),
      progress: { steps: cleanList(progress.steps), shop: cleanList(progress.shop) },
    };
    storage.setItem(acquisitionProgressKey(buildId), JSON.stringify(record));
  } catch {
    // Ignore quota / disabled storage so the checklist keeps working in memory.
  }
  notifyAcquisitionProgress(buildId);
}

export function resetAcquisitionProgress(
  buildId: string,
  storage: StorageLike | null = defaultAcquisitionStorage(),
): void {
  if (!storage) return;
  try {
    storage.removeItem(acquisitionProgressKey(buildId));
  } catch {
    // ignore
  }
  notifyAcquisitionProgress(buildId);
}

export interface LoadedAcquisitionProgress {
  progress: AcquisitionProgress;
  /** True when stale ids were pruned or legacy ids migrated and persisted. */
  changed: boolean;
  removed: number;
  migrated: number;
  /** Stored content fingerprint differs from the current build fingerprint. */
  contentChanged: boolean;
}

/**
 * Read progress for a build, keep only keys that still exist in the current
 * guide (migrating legacy step ids), and persist the reconciled result when it
 * changed or its content fingerprint is stale.
 */
export function loadAcquisitionProgress(
  buildId: string,
  valid: PlaybookProgressValidity,
  contentHash = '',
  storage: StorageLike | null = defaultAcquisitionStorage(),
): LoadedAcquisitionProgress {
  const record = readAcquisitionProgressRecord(buildId, storage);
  if (!record) {
    return { progress: emptyProgress(), changed: false, removed: 0, migrated: 0, contentChanged: false };
  }
  const reconciled = reconcilePlaybookProgress(record.progress as PlaybookProgress, valid);
  const contentChanged = !!contentHash && record.contentHash !== contentHash;
  const hasTicks = reconciled.progress.steps.length > 0 || reconciled.progress.shop.length > 0;
  if (reconciled.changed) {
    writeAcquisitionProgress(buildId, reconciled.progress, contentHash || record.contentHash, storage);
  } else if (contentChanged && hasTicks) {
    // Refresh the stamped fingerprint without altering any valid ticks.
    writeAcquisitionProgress(buildId, reconciled.progress, contentHash, storage);
  }
  return {
    progress: { steps: [...reconciled.progress.steps], shop: [...reconciled.progress.shop] },
    changed: reconciled.changed,
    removed: reconciled.removed,
    migrated: reconciled.migrated,
    contentChanged,
  };
}

/** Immutable toggle of one checklist key. */
export function toggleAcquisitionKey(
  progress: AcquisitionProgress,
  kind: keyof AcquisitionProgress,
  key: string,
): AcquisitionProgress {
  if (!key) return progress;
  const list = progress[kind];
  const exists = list.includes(key);
  const nextList = exists ? list.filter((x) => x !== key) : [...list, key];
  return { ...progress, [kind]: nextList };
}

/** Toggle a key in storage and return the updated cleaned progress. */
export function toggleAcquisitionProgress(
  buildId: string,
  kind: keyof AcquisitionProgress,
  key: string,
  valid: PlaybookProgressValidity,
  contentHash = '',
  storage: StorageLike | null = defaultAcquisitionStorage(),
): AcquisitionProgress {
  const { progress } = loadAcquisitionProgress(buildId, valid, contentHash, storage);
  const next = toggleAcquisitionKey(progress, kind, key);
  writeAcquisitionProgress(buildId, next, contentHash, storage);
  return next;
}

/**
 * Cloud build backup engine for optional Atlas accounts (v4.8).
 *
 * Connects the local saved-build library (Builds store: IndexedDB with localStorage fallback)
 * to the iru-api `/v1/me/backup/sync` endpoint (batched, idempotent mutations + incremental
 * delta pull) plus usage/version/trash endpoints. All network work goes through an injected
 * `CloudSyncApi` and local reads/writes go through a small host adapter, so the merge/conflict/
 * outbox/sync logic is pure enough to unit test without a browser or backend.
 *
 * Safety rules (locked product decisions):
 * - First sign-in never uploads existing device builds silently: a one-time per-account/device
 *   opt-in (`autoBackup`: 'unset' | 'enabled' | 'local_only') decides. 'enabled' uploads ALL
 *   local builds automatically and syncs new edits; 'local_only' keeps builds on this device
 *   until explicitly enabled from Account/Storage Health.
 * - Every mutation intent is written to a persisted outbox BEFORE sending (clientMutationId,
 *   op, buildId, baseVersion, hash/title); payloads are read from local builds at send time.
 *   Batches are ≤10 mutations / ≤2 MiB. Retries and reloads replay the same ids (idempotent).
 * - Remote/local divergence never overwrites either side: conflicts are recorded in state and
 *   surfaced for explicit resolution (`keep_local` / `use_server` / `duplicate_local`).
 * - 429 budget / 503 global-pause responses set `pause` with `until`/`resetsAt`; auto-retry
 *   stops until then and local saving is unaffected. Quota 409/413 sets a paused/full state
 *   with a clear message; local builds are never touched.
 * - Version map (`builds[id] = { version, hash, title, ... }`) is persisted per account so
 *   optimistic concurrency uses the server's `baseVersion`.
 */
import {
  ACCOUNT_LIMIT_DEFAULTS,
  backupSync,
  describeAccountError,
  getBackupUsage,
  normalizeAccountLimits,
  normalizeAccountUsage,
  normalizeBackupDailyStatus,
  normalizeBackupGlobalStatus,
  type AccountApiFailure,
  type AccountApiOptions,
  type AccountApiResult,
  type AccountLimits,
  type AccountUsage,
  type BackupDailyStatus,
  type BackupGlobalStatus,
  type BackupSyncMutation,
  type BackupSyncResponse,
  type BackupSyncResultItem,
  type BackupUsageResponse,
  type CloudBuildItem,
} from './accountApi';
import type { CacheStorage } from './iruApi';
import { normalizePersonalityId } from './personality';
import type { Build, PartySlot } from './types';
import {
  getDefaultBroadcastFactory,
  getDefaultLockManager,
  type BroadcastChannelLike,
  type BuildsBroadcastFactory,
  type LockManagerLike,
} from './buildsSync';
import { createIndexedDbBuildsBackend, parseBuildsDbRaw, type BuildsIdbBackend } from './buildsIdb';
import { applyBuildsJournal, readBuildsJournal } from './buildsJournal';

const LEGACY_BUILDS_STORAGE_KEY = 'siralim-atlas.builds.v1';

/** Stored under the `siralim-atlas.iru.*` namespace so it is excluded from backups. */
export const CLOUD_SYNC_STORAGE_KEY = 'siralim-atlas.iru.cloudSync.v1';
export const CLOUD_SYNC_STATE_VERSION = 1 as const;
/** Legacy pre-v4.14 edit debounce; edits now schedule a delayed idle/max-wait auto push. */
export const SYNC_DEBOUNCE_MS = 700;
/** Auto-backup push after 5 minutes without another local edit. */
export const AUTO_PUSH_IDLE_MS = 300_000;
/** Auto-backup push at most 30 minutes after the first unsynced edit in a burst. */
export const AUTO_PUSH_MAX_WAIT_MS = 1_800_000;
/** Background pull-only refreshes are rate-limited to once every 5 minutes. */
export const PULL_MIN_INTERVAL_MS = 300_000;
export const CLOUD_SYNC_LOCK_NAME = 'siralim-atlas-cloud-sync';
export const CLOUD_SYNC_CHANNEL_NAME = 'siralim-atlas-cloud-sync';
export const AUTO_RETRY_MS = 15000;
export const AUTO_RETRY_MAX_MS = 60000;
export const MAX_SYNC_BATCH = 10;
export const MAX_SYNC_BODY_BYTES = 2 * 1024 * 1024;

/** One sync pass mode: full (enqueue + push + pull), pull-only (no enqueue/mutations), or outbox replay only. */
export type CloudSyncMode = 'full' | 'pull' | 'outbox';
export const CLOUD_BUILD_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
export const CLIENT_MUTATION_ID_RE = /^[A-Za-z0-9_.:-]{1,128}$/;

// ---------------------------------------------------------------------------
// State model
// ---------------------------------------------------------------------------

export interface BuildSyncEntry {
  version: number;
  /** Content hash of the local build matching this server version; '' for deleted/tombstone. */
  hash: string;
  serverUpdatedAt: string;
  deleted: boolean;
  title?: string;
}

export type CloudConflictReason = 'both_changed' | 'id_exists' | 'delete_conflict' | 'remote_deleted';

export interface CloudConflict {
  id: string;
  title: string;
  /** Snapshot of the local build at conflict detection (live store copy is authoritative). */
  local: Build | null;
  server: CloudBuildItem;
  reason: CloudConflictReason;
  detectedAt: string;
}

export interface CloudSyncFailure {
  error: string;
  message: string;
  kind: 'oversized' | 'quota' | 'invalid' | 'other';
  /** Content hash the failure applies to; a later local edit retries automatically. */
  hash: string;
  title: string;
  at: string;
}

/** One-time per-account/device automatic backup choice. */
export type AutoBackupChoice = 'unset' | 'enabled' | 'local_only';

export type CloudOutboxOp = 'put' | 'delete' | 'restore' | 'purge';

/** Persisted mutation intent; payloads for `put` are read from local builds at send time. */
export interface CloudOutboxEntry {
  clientMutationId: string;
  op: CloudOutboxOp;
  buildId: string;
  /** Known server version this mutation is based on (null/undefined = create for put). */
  baseVersion?: number | null;
  /** Restore target: stored version number (or `fromTrash: true`). */
  version?: number;
  fromTrash?: boolean;
  /** Content hash of the local build at enqueue (diagnostics + result matching). */
  hash: string;
  title: string;
  createdAt: string;
  source: 'auto' | 'manual';
}

export interface CloudPauseState {
  kind: 'budget' | 'paused' | 'quota';
  error: string;
  message: string;
  reason?: string;
  scope?: string;
  /** Epoch ms until which auto-retry stops; null = until user acts (quota). */
  until: number | null;
  resetsAt?: string;
  at: string;
}

export interface CloudSyncState {
  version: typeof CLOUD_SYNC_STATE_VERSION;
  accountId: string | null;
  initialized: boolean;
  cursor: string | null;
  builds: Record<string, BuildSyncEntry>;
  conflicts: Record<string, CloudConflict>;
  dismissed: Record<string, true>;
  failed: Record<string, CloudSyncFailure>;
  /** Legacy first-login prompt flag (kept normalized for old stored states). */
  uploadPromptPending: boolean;
  autoBackup: AutoBackupChoice;
  autoBackupDecidedAt: string | null;
  outbox: CloudOutboxEntry[];
  pause: CloudPauseState | null;
  usage: AccountUsage | null;
  limits: AccountLimits | null;
  global: BackupGlobalStatus | null;
  daily: BackupDailyStatus | null;
  usageUpdatedAt: string | null;
  lastSyncedAt: string | null;
  /** First unsynced local edit in the current dirty burst (persisted auto-push anchor). */
  dirtySince: string | null;
  /** Most recent unsynced local edit (persisted auto-push trailing-idle anchor). */
  lastEditAt: string | null;
  /** Last background/manual sync attempt (pull rate-limit anchor). */
  lastPullAt: string | null;
}

export interface PendingChanges {
  newIds: string[];
  changedIds: string[];
  deleteIds: string[];
  /** Active cloud ids that would be deleted by an empty local library — never auto-deleted. */
  guardedDeleteIds: string[];
  pendingCount: number;
}

export interface UploadCandidate {
  id: string;
  title: string;
  sizeBytes: number;
  updatedAt: string;
  status: 'ready' | 'too_large' | 'invalid';
  reason?: string;
  dismissed?: boolean;
  failed?: CloudSyncFailure;
}

export type LocalBuildMutation =
  | { type: 'upsert'; build: Build }
  | { type: 'remove'; id: string };

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Explicit overrides (restore version/trash, use server copy) replace local content even when
 * the restored payload carries an older `updatedAt` than the current local build. Stamping
 * `updatedAt` to now lets the IndexedDB newer-updatedAt guard accept the explicit override.
 */
export function stampAppliedBuild(build: Build, nowMs: number = Date.now()): Build {
  const iso = new Date(nowMs).toISOString();
  const current = typeof build.updatedAt === 'string' ? build.updatedAt : '';
  if (current && current >= iso) return build;
  return { ...build, updatedAt: iso };
}

function defaultStorage(): CacheStorage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    // ignore hardened storage
  }
  return null;
}

export function createEmptyCloudSyncState(accountId: string | null = null): CloudSyncState {
  return {
    version: CLOUD_SYNC_STATE_VERSION,
    accountId,
    initialized: false,
    cursor: null,
    builds: {},
    conflicts: {},
    dismissed: {},
    failed: {},
    uploadPromptPending: false,
    autoBackup: 'unset',
    autoBackupDecidedAt: null,
    outbox: [],
    pause: null,
    usage: null,
    limits: null,
    global: null,
    daily: null,
    usageUpdatedAt: null,
    lastSyncedAt: null,
    dirtySince: null,
    lastEditAt: null,
    lastPullAt: null,
  };
}

function normalizeBuildSyncEntry(raw: unknown): BuildSyncEntry | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.version !== 'number' || !Number.isSafeInteger(raw.version) || raw.version < 1) return null;
  const entry: BuildSyncEntry = {
    version: raw.version,
    hash: typeof raw.hash === 'string' ? raw.hash : '',
    serverUpdatedAt: typeof raw.serverUpdatedAt === 'string' ? raw.serverUpdatedAt : '',
    deleted: raw.deleted === true,
  };
  if (typeof raw.title === 'string' && raw.title) entry.title = raw.title;
  return entry;
}

function normalizeCloudBuildItemLoose(raw: unknown): CloudBuildItem | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== 'string' || !raw.id) return null;
  if (typeof raw.version !== 'number' || !Number.isSafeInteger(raw.version) || raw.version < 1) return null;
  return {
    id: raw.id,
    title: typeof raw.title === 'string' ? raw.title : '',
    build: isRecord(raw.build) ? raw.build : null,
    meta: isRecord(raw.meta) ? raw.meta : null,
    version: raw.version,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
    deletedAt: typeof raw.deletedAt === 'string' && raw.deletedAt ? raw.deletedAt : null,
  };
}

function normalizeOutboxEntry(raw: unknown): CloudOutboxEntry | null {
  if (!isRecord(raw)) return null;
  const clientMutationId = typeof raw.clientMutationId === 'string' ? raw.clientMutationId : '';
  const buildId = typeof raw.buildId === 'string' ? raw.buildId : '';
  const op = raw.op;
  if (!CLIENT_MUTATION_ID_RE.test(clientMutationId) || !isCloudBuildId(buildId)) return null;
  if (op !== 'put' && op !== 'delete' && op !== 'restore' && op !== 'purge') return null;
  const out: CloudOutboxEntry = {
    clientMutationId,
    op,
    buildId,
    hash: typeof raw.hash === 'string' ? raw.hash : '',
    title: typeof raw.title === 'string' ? raw.title : '',
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
    source: raw.source === 'manual' ? 'manual' : 'auto',
  };
  if (typeof raw.baseVersion === 'number' && Number.isSafeInteger(raw.baseVersion) && raw.baseVersion >= 1) {
    out.baseVersion = raw.baseVersion;
  } else if (raw.baseVersion === null) {
    out.baseVersion = null;
  }
  if (typeof raw.version === 'number' && Number.isSafeInteger(raw.version) && raw.version >= 1) out.version = raw.version;
  if (raw.fromTrash === true) out.fromTrash = true;
  return out;
}

function normalizePause(raw: unknown): CloudPauseState | null {
  if (!isRecord(raw)) return null;
  const kind = raw.kind === 'budget' || raw.kind === 'paused' || raw.kind === 'quota' ? raw.kind : null;
  if (!kind) return null;
  const out: CloudPauseState = {
    kind,
    error: typeof raw.error === 'string' ? raw.error : 'cloud_paused',
    message: typeof raw.message === 'string' ? raw.message : 'Cloud backup is temporarily paused.',
    until: typeof raw.until === 'number' && Number.isFinite(raw.until) ? raw.until : null,
    at: typeof raw.at === 'string' ? raw.at : '',
  };
  if (typeof raw.reason === 'string' && raw.reason) out.reason = raw.reason;
  if (typeof raw.scope === 'string' && raw.scope) out.scope = raw.scope;
  if (typeof raw.resetsAt === 'string' && raw.resetsAt) out.resetsAt = raw.resetsAt;
  return out;
}

export function normalizeCloudSyncState(raw: unknown, accountId: string | null = null): CloudSyncState {
  if (!isRecord(raw)) return createEmptyCloudSyncState(accountId);
  const storedAccount = typeof raw.accountId === 'string' && raw.accountId ? raw.accountId : null;
  if (accountId && storedAccount !== accountId) return createEmptyCloudSyncState(accountId);
  const state = createEmptyCloudSyncState(storedAccount ?? accountId);
  state.initialized = raw.initialized === true;
  state.cursor = typeof raw.cursor === 'string' && raw.cursor ? raw.cursor : null;
  state.uploadPromptPending = raw.uploadPromptPending === true;
  state.lastSyncedAt = typeof raw.lastSyncedAt === 'string' && raw.lastSyncedAt ? raw.lastSyncedAt : null;
  state.dirtySince = typeof raw.dirtySince === 'string' && raw.dirtySince ? raw.dirtySince : null;
  state.lastEditAt = typeof raw.lastEditAt === 'string' && raw.lastEditAt ? raw.lastEditAt : null;
  state.lastPullAt = typeof raw.lastPullAt === 'string' && raw.lastPullAt ? raw.lastPullAt : null;
  state.autoBackupDecidedAt = typeof raw.autoBackupDecidedAt === 'string' && raw.autoBackupDecidedAt ? raw.autoBackupDecidedAt : null;
  if (isRecord(raw.builds)) {
    for (const [id, entry] of Object.entries(raw.builds)) {
      const normalized = normalizeBuildSyncEntry(entry);
      if (normalized) state.builds[id] = normalized;
    }
  }
  if (isRecord(raw.conflicts)) {
    for (const [id, entry] of Object.entries(raw.conflicts)) {
      if (!isRecord(entry)) continue;
      const server = normalizeCloudBuildItemLoose(entry.server);
      if (!server) continue;
      const reason = entry.reason === 'both_changed' || entry.reason === 'id_exists'
        || entry.reason === 'delete_conflict' || entry.reason === 'remote_deleted'
        ? entry.reason
        : 'both_changed';
      state.conflicts[id] = {
        id,
        title: typeof entry.title === 'string' ? entry.title : '',
        local: isRecord(entry.local) ? (entry.local as unknown as Build) : null,
        server,
        reason,
        detectedAt: typeof entry.detectedAt === 'string' ? entry.detectedAt : '',
      };
    }
  }
  if (isRecord(raw.dismissed)) {
    for (const [id, value] of Object.entries(raw.dismissed)) {
      if (value === true) state.dismissed[id] = true;
    }
  }
  if (isRecord(raw.failed)) {
    for (const [id, entry] of Object.entries(raw.failed)) {
      if (!isRecord(entry)) continue;
      const kind = entry.kind === 'oversized' || entry.kind === 'quota' || entry.kind === 'invalid'
        ? entry.kind
        : 'other';
      state.failed[id] = {
        error: typeof entry.error === 'string' ? entry.error : 'sync_failed',
        message: typeof entry.message === 'string' ? entry.message : 'This build could not be synced.',
        kind,
        hash: typeof entry.hash === 'string' ? entry.hash : '',
        title: typeof entry.title === 'string' ? entry.title : '',
        at: typeof entry.at === 'string' ? entry.at : '',
      };
    }
  }
  if (raw.autoBackup === 'enabled' || raw.autoBackup === 'local_only' || raw.autoBackup === 'unset') {
    state.autoBackup = raw.autoBackup;
  } else if (raw.initialized === true && raw.uploadPromptPending !== true) {
    // Legacy states: "Not now" (dismissed builds) becomes an explicit local-only choice;
    // already-syncing accounts stay enabled.
    state.autoBackup = Object.keys(state.dismissed).length > 0 ? 'local_only' : 'enabled';
  } else {
    state.autoBackup = 'unset';
  }
  if (Array.isArray(raw.outbox)) {
    const seen = new Set<string>();
    for (const entry of raw.outbox) {
      const normalized = normalizeOutboxEntry(entry);
      if (!normalized || seen.has(normalized.clientMutationId)) continue;
      seen.add(normalized.clientMutationId);
      state.outbox.push(normalized);
    }
  }
  state.pause = normalizePause(raw.pause);
  if (isRecord(raw.usage)) state.usage = normalizeAccountUsage(raw.usage);
  if (isRecord(raw.limits)) state.limits = normalizeAccountLimits(raw.limits);
  if (isRecord(raw.global)) state.global = normalizeBackupGlobalStatus(raw.global);
  if (isRecord(raw.daily)) state.daily = normalizeBackupDailyStatus(raw.daily);
  state.usageUpdatedAt = typeof raw.usageUpdatedAt === 'string' && raw.usageUpdatedAt ? raw.usageUpdatedAt : null;
  return state;
}

export function loadCloudSyncState(
  storage: CacheStorage | null = defaultStorage(),
  accountId: string | null = null,
): CloudSyncState {
  if (!storage) return createEmptyCloudSyncState(accountId);
  try {
    const raw = storage.getItem(CLOUD_SYNC_STORAGE_KEY);
    if (!raw) return createEmptyCloudSyncState(accountId);
    return normalizeCloudSyncState(JSON.parse(raw), accountId);
  } catch {
    return createEmptyCloudSyncState(accountId);
  }
}

export interface CloudSyncPersistResult {
  ok: boolean;
  error?: string;
}

/**
 * Persists sync anchors/outbox state. Returns an honest result so callers can warn instead
 * of silently losing the schedule when browser storage is full or blocked.
 */
export function saveCloudSyncState(
  state: CloudSyncState,
  storage: CacheStorage | null = defaultStorage(),
): CloudSyncPersistResult {
  if (!storage) return { ok: false, error: 'Browser storage is unavailable.' };
  try {
    storage.setItem(CLOUD_SYNC_STORAGE_KEY, JSON.stringify(state));
    return { ok: true };
  } catch (err) {
    const message = err instanceof Error && err.message ? err.message : 'Browser storage is full or blocked.';
    return { ok: false, error: message };
  }
}

/** Returns `state` when it belongs to `accountId`, otherwise a fresh state for that account. */
export function ensureSyncStateForAccount(state: CloudSyncState, accountId: string): CloudSyncState {
  if (state.accountId === accountId) return state;
  return createEmptyCloudSyncState(accountId);
}

// ---------------------------------------------------------------------------
// Auto-push schedule, pull rate limit, locks and cross-tab coordination
// ---------------------------------------------------------------------------

export interface CloudSyncSchedule {
  dirtySince: string | null;
  lastEditAt: string | null;
  lastPullAt: string | null;
}

export function scheduleFromState(state: CloudSyncState): CloudSyncSchedule {
  return { dirtySince: state.dirtySince, lastEditAt: state.lastEditAt, lastPullAt: state.lastPullAt };
}

export function applyScheduleToState(state: CloudSyncState, schedule: CloudSyncSchedule): CloudSyncState {
  if (state.dirtySince === schedule.dirtySince && state.lastEditAt === schedule.lastEditAt && state.lastPullAt === schedule.lastPullAt) {
    return state;
  }
  return {
    ...state,
    dirtySince: schedule.dirtySince,
    lastEditAt: schedule.lastEditAt,
    lastPullAt: schedule.lastPullAt,
  };
}

function parseIsoMs(value: string | null | undefined): number | null {
  if (typeof value !== 'string' || !value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function laterIso(a: string | null, b: string | null): string | null {
  const am = parseIsoMs(a);
  const bm = parseIsoMs(b);
  if (am === null) return bm === null ? null : b;
  if (bm === null) return a;
  return bm > am ? b : a;
}

function earlierIso(a: string | null, b: string | null): string | null {
  const am = parseIsoMs(a);
  const bm = parseIsoMs(b);
  if (am === null) return bm === null ? null : b;
  if (bm === null) return a;
  return am < bm ? a : b;
}

/** Merges persisted/in-memory schedule markers across tabs (earliest dirty anchor, newest edit/pull). */
export function mergeCloudSyncSchedule(a: CloudSyncSchedule, b: CloudSyncSchedule): CloudSyncSchedule {
  const lastPullAt = laterIso(a.lastPullAt, b.lastPullAt);
  const lastEditAt = laterIso(a.lastEditAt, b.lastEditAt);
  const dirtySince = earlierIso(a.dirtySince, b.dirtySince);
  if (lastEditAt === null) return { dirtySince: null, lastEditAt: null, lastPullAt };
  return { dirtySince: dirtySince ?? lastEditAt, lastEditAt, lastPullAt };
}

/** Marks an unsynced local change: anchors the burst on the first edit and refreshes the idle clock. */
export function markDirtyState(state: CloudSyncState, now: number = Date.now()): CloudSyncState {
  const iso = new Date(now).toISOString();
  return { ...state, dirtySince: state.dirtySince ?? iso, lastEditAt: iso };
}

export function clearDirtyState(state: CloudSyncState): CloudSyncState {
  if (state.dirtySince === null && state.lastEditAt === null) return state;
  return { ...state, dirtySince: null, lastEditAt: null };
}

/** Re-anchors remaining unsynced edits after a push (edits made during an in-flight sync). */
export function reanchorDirtyState(state: CloudSyncState, atMs: number = Date.now()): CloudSyncState {
  const iso = new Date(atMs).toISOString();
  return { ...state, dirtySince: iso, lastEditAt: iso };
}

/**
 * Next auto-push time: `last edit + 5 min` trailing idle, capped at `first edit in burst + 30 min`
 * so continuous editing still backs up within 30 minutes.
 */
export function computeAutoPushDueAt(
  dirtySince: string | null | undefined,
  lastEditAt: string | null | undefined,
): number | null {
  const editMs = parseIsoMs(lastEditAt);
  const sinceMs = parseIsoMs(dirtySince);
  if (editMs === null && sinceMs === null) return null;
  const lastEdit = editMs ?? sinceMs!;
  const firstEdit = sinceMs ?? editMs!;
  return Math.min(lastEdit + AUTO_PUSH_IDLE_MS, firstEdit + AUTO_PUSH_MAX_WAIT_MS);
}

export function computeAutoPushDelayMs(
  dirtySince: string | null | undefined,
  lastEditAt: string | null | undefined,
  now: number = Date.now(),
): number | null {
  const due = computeAutoPushDueAt(dirtySince, lastEditAt);
  if (due === null) return null;
  return Math.max(0, due - now);
}

/** Exponential retry backoff for retryable auto-push failures (15s → 30s → 60s cap). */
export function autoPushRetryDelayMs(attempt: number): number {
  const safe = Number.isFinite(attempt) ? Math.max(0, Math.min(Math.floor(attempt), 4)) : 0;
  return Math.min(AUTO_RETRY_MAX_MS, AUTO_RETRY_MS * 2 ** safe);
}

export interface AutoPushArmInput {
  enabled: boolean;
  syncing: boolean;
  pauseActive: boolean;
  lastError: { retryable: boolean } | null;
  pendingCount: number;
  dirtySince: string | null;
  lastEditAt: string | null;
  retryAttempt?: number;
  now?: number;
}

export interface AutoPushArmDecision {
  action: 'cancel' | 'arm';
  reason?: 'inactive' | 'syncing' | 'paused' | 'error' | 'nothing-pending' | 'missing-anchors';
  delayMs?: number;
  retryBackoff?: boolean;
}

/**
 * Pure decision for the auto-push timer. Retryable failures never cancel the timer: pending
 * local changes are re-armed with exponential backoff. Only pause/quota, non-retryable
 * errors, active syncs or nothing pending cancel it — local edits never need manual Sync now.
 */
export function armAutoPush(input: AutoPushArmInput): AutoPushArmDecision {
  if (!input.enabled) return { action: 'cancel', reason: 'inactive' };
  if (input.syncing) return { action: 'cancel', reason: 'syncing' };
  if (input.pauseActive) return { action: 'cancel', reason: 'paused' };
  if (input.lastError && !input.lastError.retryable) return { action: 'cancel', reason: 'error' };
  if (input.pendingCount <= 0) return { action: 'cancel', reason: 'nothing-pending' };
  const now = input.now ?? Date.now();
  const dueDelay = computeAutoPushDelayMs(input.dirtySince, input.lastEditAt, now);
  if (dueDelay === null) return { action: 'cancel', reason: 'missing-anchors' };
  if (input.lastError?.retryable) {
    const backoff = autoPushRetryDelayMs(input.retryAttempt ?? 0);
    return { action: 'arm', delayMs: Math.max(dueDelay, backoff), retryBackoff: true };
  }
  return { action: 'arm', delayMs: dueDelay };
}

/** Newest `updatedAt` (epoch ms) among locally pending builds, or null when none parse. */
export function newestPendingLocalUpdatedAtMs(state: CloudSyncState, localBuilds: readonly Build[]): number | null {
  const pending = derivePendingChanges(state, localBuilds);
  const pendingIds = new Set<string>([...pending.newIds, ...pending.changedIds]);
  let newest: number | null = null;
  for (const build of localBuilds) {
    if (!build || !pendingIds.has(build.id)) continue;
    const ms = parseIsoMs(typeof build.updatedAt === 'string' ? build.updatedAt : null);
    if (ms !== null && (newest === null || ms > newest)) newest = ms;
  }
  return newest;
}

/**
 * Reconciles persisted dirty anchors with pending local changes on boot/reload. Missing anchors
 * are derived from the newest pending local build `updatedAt` (clamped ≤ now) so a reload can
 * push immediately when the idle/max window already elapsed instead of restarting a fresh wait.
 */
export function reconcileBootAnchors(
  state: CloudSyncState,
  localBuilds: readonly Build[],
  now: number = Date.now(),
): CloudSyncState {
  if (state.autoBackup !== 'enabled') {
    return state.dirtySince === null && state.lastEditAt === null ? state : clearDirtyState(state);
  }
  const pending = derivePendingChanges(state, localBuilds);
  if (pending.pendingCount <= 0) {
    return state.dirtySince === null && state.lastEditAt === null ? state : clearDirtyState(state);
  }
  if (state.dirtySince && state.lastEditAt) return state;
  const newest = newestPendingLocalUpdatedAtMs(state, localBuilds);
  const anchorMs = Math.min(newest ?? now, now);
  const iso = new Date(anchorMs).toISOString();
  const lastEditAt = state.lastEditAt ?? iso;
  const dirtySince = state.dirtySince ?? earlierIso(iso, lastEditAt) ?? iso;
  if (state.dirtySince === dirtySince && state.lastEditAt === lastEditAt) return state;
  return { ...state, dirtySince, lastEditAt };
}

/**
 * Applies a local build-library change to the persisted dirty anchors. Real local edits refresh
 * the trailing idle clock; sync-applied/pulled changes keep existing anchors (never re-anchor a
 * remote pull) and only fill missing ones from pending build timestamps.
 */
export function nextDirtyAnchor(
  state: CloudSyncState,
  localBuilds: readonly Build[],
  options: { now?: number; syncApplied?: boolean } = {},
): CloudSyncState {
  const now = options.now ?? Date.now();
  if (state.autoBackup !== 'enabled') {
    return state.dirtySince === null && state.lastEditAt === null ? state : clearDirtyState(state);
  }
  const pending = derivePendingChanges(state, localBuilds);
  if (pending.pendingCount <= 0) {
    return state.dirtySince === null && state.lastEditAt === null ? state : clearDirtyState(state);
  }
  if (options.syncApplied) return reconcileBootAnchors(state, localBuilds, now);
  return markDirtyState(state, now);
}

/** Latest persisted sync activity used by the 5-minute background pull rate limit. */
export function latestSyncActivityMs(state: Pick<CloudSyncState, 'lastSyncedAt' | 'lastPullAt'>): number | null {
  const synced = parseIsoMs(state.lastSyncedAt);
  const pulled = parseIsoMs(state.lastPullAt);
  if (synced === null) return pulled;
  if (pulled === null) return synced;
  return Math.max(synced, pulled);
}

/** True when at least 5 minutes passed since the last pull/sync attempt. */
export function isPullDue(state: CloudSyncState, now: number = Date.now()): boolean {
  const latest = latestSyncActivityMs(state);
  if (latest === null) return true;
  return now - latest >= PULL_MIN_INTERVAL_MS;
}

/** Background triggers (mount/visibility/online/pause expiry) only do rate-limited pull-only. */
export function shouldBackgroundPull(state: CloudSyncState | null | undefined, now: number = Date.now()): boolean {
  if (!state) return false;
  if (isPauseActive(state.pause, now)) return false;
  if (state.autoBackup === 'local_only') return false;
  if (state.autoBackup === 'unset' && state.initialized) return false;
  return isPullDue(state, now);
}

export interface AutoPushTimerHost {
  now?: () => number;
  setTimeout?: (fn: () => void, ms: number) => unknown;
  clearTimeout?: (handle: unknown) => void;
}

/** Timer wrapper used by CloudSyncProvider; exported so fake timers can test idle/max-wait schedule. */
export class CloudAutoPushTimer {
  private handle: unknown = null;
  private readonly now: () => number;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;

  constructor(host: AutoPushTimerHost, private readonly onDue: () => void) {
    this.now = host.now ?? Date.now;
    this.setTimer = host.setTimeout ?? ((fn, ms) => globalThis.setTimeout(fn, ms));
    this.clearTimer = host.clearTimeout ?? ((handle) => { globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>); });
  }

  arm(
    dirtySince: string | null | undefined,
    lastEditAt: string | null | undefined,
    overrideDelayMs?: number,
  ): number | null {
    this.cancel();
    const delay = overrideDelayMs !== undefined && Number.isFinite(overrideDelayMs)
      ? Math.max(0, overrideDelayMs)
      : computeAutoPushDelayMs(dirtySince, lastEditAt, this.now());
    if (delay === null) return null;
    this.handle = this.setTimer(() => {
      this.handle = null;
      this.onDue();
    }, delay);
    return delay;
  }

  cancel(): void {
    if (this.handle === null) return;
    try { this.clearTimer(this.handle); } catch { /* ignore */ }
    this.handle = null;
  }

  isArmed(): boolean {
    return this.handle !== null;
  }
}

/** Serializes cloud sync across tabs with the Web Locks API (falls back to direct execution). */
export async function withCloudSyncLock<T>(
  task: () => T | Promise<T>,
  options: { locks?: LockManagerLike | null } = {},
): Promise<T> {
  const locks = options.locks !== undefined ? options.locks : getDefaultLockManager();
  if (!locks || typeof locks.request !== 'function') return task();
  return locks.request(CLOUD_SYNC_LOCK_NAME, { mode: 'exclusive' }, async () => task());
}

export interface CloudSyncChannelMessage {
  channel: typeof CLOUD_SYNC_CHANNEL_NAME;
  source: string;
  type: 'cloud-sync-changed';
  at: number;
  accountId?: string;
}

export interface CloudSyncChannelHandle {
  post(accountId?: string): void;
  close(): void;
}

export function isCloudSyncChannelMessage(value: unknown): value is CloudSyncChannelMessage {
  if (!value || typeof value !== 'object') return false;
  const msg = value as Record<string, unknown>;
  if (msg.channel !== CLOUD_SYNC_CHANNEL_NAME) return false;
  if (msg.type !== 'cloud-sync-changed') return false;
  if (typeof msg.source !== 'string' || !msg.source) return false;
  if (typeof msg.at !== 'number' || !Number.isFinite(msg.at)) return false;
  return msg.accountId === undefined || typeof msg.accountId === 'string';
}

/** Cross-tab notification for saved sync state (paired with localStorage storage events). */
export function createCloudSyncChannel(
  source: string,
  onMessage: (message: CloudSyncChannelMessage) => void,
  factory: BuildsBroadcastFactory = getDefaultBroadcastFactory(),
): CloudSyncChannelHandle | null {
  let channel: BroadcastChannelLike | null = null;
  try {
    channel = factory(CLOUD_SYNC_CHANNEL_NAME);
  } catch {
    channel = null;
  }
  if (!channel) return null;
  const listener = (event: { data: unknown }) => {
    const data = event?.data;
    if (!isCloudSyncChannelMessage(data)) return;
    if (data.source === source) return;
    try { onMessage(data); } catch { /* listener failures stay isolated */ }
  };
  try {
    if (typeof channel.addEventListener === 'function') channel.addEventListener('message', listener);
    else channel.onmessage = listener;
  } catch {
    return null;
  }
  return {
    post(accountId) {
      const message: CloudSyncChannelMessage = {
        channel: CLOUD_SYNC_CHANNEL_NAME,
        source,
        type: 'cloud-sync-changed',
        at: Date.now(),
        ...(accountId ? { accountId } : {}),
      };
      try { channel?.postMessage(message); } catch { /* non-fatal */ }
    },
    close() {
      try {
        if (typeof channel?.removeEventListener === 'function') channel.removeEventListener('message', listener);
        else if (channel) channel.onmessage = null;
        channel?.close();
      } catch {
        // ignore
      }
    },
  };
}

/** Reads the persisted sync state for an account, returning null when absent or for another account. */
export function readPersistedCloudSyncState(
  storage: CacheStorage | null = defaultStorage(),
  accountId: string | null = null,
): CloudSyncState | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(CLOUD_SYNC_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!isRecord(parsed)) return null;
    const storedAccount = typeof parsed.accountId === 'string' && parsed.accountId ? parsed.accountId : null;
    if (accountId && storedAccount !== accountId) return null;
    return normalizeCloudSyncState(parsed, accountId);
  } catch {
    return null;
  }
}

export interface LockedCloudSyncInput {
  accountId: string;
  state: CloudSyncState;
  mode: CloudSyncMode;
  manual?: boolean;
  now?: () => number;
  locks?: LockManagerLike | null;
  storage?: CacheStorage | null;
  /** Return true to skip network work after reloading the latest persisted state inside the lock. */
  skip?: (fresh: CloudSyncState) => boolean;
  onFreshState?: (fresh: CloudSyncState) => void;
  /** Re-read local builds from the store/IndexedDB inside the lock before enqueueing/merging. */
  refreshLocalBuilds?: () => void | Promise<void>;
  execute: (fresh: CloudSyncState) => Promise<CloudSyncRunResult | null>;
}

/**
 * Runs one sync pass inside the cross-tab cloud-sync lock after reloading persisted state (and
 * refreshing local builds), so two tabs can't both send the same pending mutations or push stale
 * local content.
 */
export async function runCloudSyncLocked(input: LockedCloudSyncInput): Promise<CloudSyncRunResult | null> {
  return withCloudSyncLock(async () => {
    const storage = input.storage === undefined ? defaultStorage() : input.storage;
    const persisted = readPersistedCloudSyncState(storage, input.accountId);
    const fresh = persisted ?? ensureSyncStateForAccount(input.state, input.accountId);
    if (fresh !== input.state) input.onFreshState?.(fresh);
    if (input.refreshLocalBuilds) {
      try { await input.refreshLocalBuilds(); } catch { /* best-effort: keep in-memory builds */ }
    }
    if (input.skip?.(fresh)) return null;
    return input.execute(fresh);
  }, { locks: input.locks });
}

function parseLegacyBuildsJson(raw: string | null): Build[] | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return null;
    const builds: Build[] = [];
    const seen = new Set<string>();
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const candidate = item as Partial<Build>;
      if (typeof candidate.id !== 'string' || !candidate.id || !Array.isArray(candidate.party)) continue;
      if (seen.has(candidate.id)) continue;
      seen.add(candidate.id);
      builds.push(item as Build);
    }
    return builds;
  } catch {
    return null;
  }
}

export interface FreshLocalBuildsOptions {
  storage?: Pick<Storage, 'getItem'> | null;
  backend?: BuildsIdbBackend | null;
}

/**
 * Reads the authoritative local build library fresh (IndexedDB builds DB, legacy localStorage
 * fallback, plus applied write-ahead journal) so a sync pass under the lock never enqueues stale
 * content from a tab whose React state lags behind another tab. Returns null when unreadable.
 */
export async function readFreshLocalBuilds(options: FreshLocalBuildsOptions = {}): Promise<Build[] | null> {
  const storage = options.storage === undefined ? defaultStorage() : options.storage;
  let builds: Build[] | null = null;
  let order: string[] = [];
  let ownedBackend: BuildsIdbBackend | null = null;
  try {
    const backend = options.backend !== undefined ? options.backend : createIndexedDbBuildsBackend();
    if (options.backend === undefined && backend) ownedBackend = backend;
    if (backend) {
      const raw = await backend.readRaw();
      const parsed = parseBuildsDbRaw(raw);
      if (parsed.status === 'ready') {
        builds = parsed.builds;
        order = parsed.ids;
      } else if (parsed.status === 'empty') {
        builds = [];
        order = [];
      }
    }
  } catch {
    builds = null;
  } finally {
    if (ownedBackend) {
      try { ownedBackend.close?.(); } catch { /* ignore */ }
    }
  }
  if (builds === null || builds.length === 0) {
    let legacy: Build[] | null = null;
    try {
      legacy = parseLegacyBuildsJson(storage?.getItem(LEGACY_BUILDS_STORAGE_KEY) ?? null);
    } catch {
      legacy = null;
    }
    if (legacy && legacy.length > 0) {
      builds = legacy;
      order = legacy.map((build) => build.id);
    }
  }
  if (builds === null) return null;
  try {
    const journal = readBuildsJournal(storage as Storage | null);
    if (journal && Object.keys(journal.tabs).length > 0) {
      const applied = applyBuildsJournal(builds, order, journal);
      if (applied.applied) builds = applied.builds;
    }
  } catch {
    // Journal is best-effort; IDB/localStorage snapshot remains authoritative.
  }
  return builds;
}

// ---------------------------------------------------------------------------
// Pure build helpers
// ---------------------------------------------------------------------------

/** Deterministic JSON with sorted object keys (mirrors JSON.stringify semantics). */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) {
    return `[${value.map((item) => (item === undefined || typeof item === 'function' || typeof item === 'symbol' ? 'null' : stableStringify(item))).join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  const parts: string[] = [];
  for (const key of keys) {
    const item = record[key];
    if (item === undefined || typeof item === 'function' || typeof item === 'symbol') continue;
    parts.push(`${JSON.stringify(key)}:${stableStringify(item)}`);
  }
  return `{${parts.join(',')}}`;
}

/** Two independent FNV-1a 32-bit hashes rendered as 16 hex chars. */
export function hashString(text: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code;
    h2 = Math.imul(h2, 0x85ebca6b);
    h2 ^= h2 >>> 13;
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export function hashBuild(build: Build | Record<string, unknown>): string {
  return hashString(stableStringify(build));
}

function utf8Length(text: string): number {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(text).length;
  return text.length * 2;
}

export function buildSizeBytes(build: unknown): number {
  let json: string;
  try {
    json = JSON.stringify(build) ?? '';
  } catch {
    return Number.MAX_SAFE_INTEGER;
  }
  return utf8Length(json);
}

/** Normalizes a build name into the server's 120-char single-line title rules. */
export function normalizeCloudTitle(raw: unknown): string {
  const text = typeof raw === 'string' ? raw : '';
  return text.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, ACCOUNT_LIMIT_DEFAULTS.maxTitleLength);
}

export function isCloudBuildId(id: string): boolean {
  return CLOUD_BUILD_ID_RE.test(id);
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function padStringNulls(value: unknown, length: number): (string | null)[] {
  const arr = Array.isArray(value) ? value : [];
  return Array.from({ length }, (_, i) => (typeof arr[i] === 'string' && (arr[i] as string).trim() ? (arr[i] as string) : null));
}

function coerceRemoteSlot(raw: unknown, index: number): PartySlot {
  const slot = isRecord(raw) ? raw : {};
  const artifactSrc = isRecord(slot.artifact) ? slot.artifact : {};
  const artifact = {
    ...artifactSrc,
    typeId: stringOrNull(artifactSrc.typeId),
    tier: Math.max(1, Math.floor(numberOr(artifactSrc.tier, 1))),
    extraUpgrade: artifactSrc.extraUpgrade === true,
    statSlots: padStringNulls(artifactSrc.statSlots, 3),
    trickSlots: padStringNulls(artifactSrc.trickSlots, 2),
    spellSlotId: stringOrNull(artifactSrc.spellSlotId),
  };
  const netherSrc = isRecord(slot.nether) ? slot.nether : {};
  const nether = {
    ...netherSrc,
    enabled: netherSrc.enabled === true,
    rarity: Math.max(0, Math.floor(numberOr(netherSrc.rarity, 0))),
    traitIds: padStringNulls(netherSrc.traitIds, 3),
    spellIds: padStringNulls(netherSrc.spellIds, 3),
    extraGemSlots: Math.max(0, Math.min(8, Math.floor(numberOr(netherSrc.extraGemSlots, 0)))),
    note: typeof netherSrc.note === 'string' ? netherSrc.note : '',
  };
  const gemsRaw = Array.isArray(slot.gems) ? slot.gems : [];
  const gems = gemsRaw.filter(isRecord).slice(0, 8).map((gem) => ({
    ...gem,
    spellId: stringOrNull(gem.spellId),
    tier: Math.max(1, Math.floor(numberOr(gem.tier, 1))),
    propertyIds: padStringNulls(gem.propertyIds, 3),
  }));
  while (gems.length < 3) gems.push({ spellId: null, tier: 1, propertyIds: [null, null, null] });
  const personality = normalizePersonalityId(slot.personality);
  const out: PartySlot = {
    ...(slot as unknown as PartySlot),
    id: typeof slot.id === 'string' && slot.id ? slot.id : `slot_${index + 1}`,
    creatureId: stringOrNull(slot.creatureId),
    fusionId: stringOrNull(slot.fusionId),
    artifact: artifact as PartySlot['artifact'],
    artifactTraitId: stringOrNull(slot.artifactTraitId),
    nether: nether as PartySlot['nether'],
    gems: gems as PartySlot['gems'],
    notes: typeof slot.notes === 'string' ? slot.notes : '',
  };
  if (personality !== undefined) out.personality = personality;
  else delete (out as { personality?: string }).personality;
  if (typeof slot.gemSlotBonus !== 'number' || !Number.isFinite(slot.gemSlotBonus)) delete (out as { gemSlotBonus?: number }).gemSlotBonus;
  return out;
}

/**
 * Converts a cloud build item into a safe local Build (returns null for tombstones or
 * unreadable payloads). Preserves the build payload as-is (only filling missing fields) so
 * the content hash round-trips identically after a push/pull.
 */
export function cloudItemToBuild(item: CloudBuildItem): Build | null {
  if (!item || item.deletedAt || !isRecord(item.build)) return null;
  const raw = item.build;
  if (!Array.isArray(raw.party)) return null;
  const party = raw.party.filter(isRecord).slice(0, 6).map((slot, index) => coerceRemoteSlot(slot, index));
  if (party.length === 0) return null;
  const fallbackTime = item.updatedAt || item.createdAt || new Date(0).toISOString();
  const build: Record<string, unknown> = {
    ...raw,
    id: item.id,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name : (item.title || 'Untitled build'),
    createdAt: typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : (item.createdAt || fallbackTime),
    updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : fallbackTime,
    dataVersion: typeof raw.dataVersion === 'string' && raw.dataVersion ? raw.dataVersion : 'unknown',
    notes: typeof raw.notes === 'string' ? raw.notes : '',
    specializationId: typeof raw.specializationId === 'string' && raw.specializationId.trim() ? raw.specializationId : null,
    party,
    perkRanks: isRecord(raw.perkRanks) ? raw.perkRanks : {},
    anointments: Array.isArray(raw.anointments) ? raw.anointments.filter((x): x is string => typeof x === 'string') : [],
    ascensionAllSpecs: raw.ascensionAllSpecs === true,
    relics: Array.isArray(raw.relics) ? raw.relics.filter(isRecord) : [],
    cardTargets: isRecord(raw.cardTargets) ? raw.cardTargets : {},
    guildTargets: isRecord(raw.guildTargets) ? raw.guildTargets : {},
  };
  return build as unknown as Build;
}

/** Applies local mutations (upsert replaces in place / prepends new; remove deletes). Pure. */
export function applyLocalMutations(builds: Build[], mutations: readonly LocalBuildMutation[]): Build[] {
  if (mutations.length === 0) return builds;
  const next = builds.slice();
  for (const mutation of mutations) {
    if (mutation.type === 'remove') {
      const index = next.findIndex((build) => build.id === mutation.id);
      if (index >= 0) next.splice(index, 1);
      continue;
    }
    const index = next.findIndex((build) => build.id === mutation.build.id);
    if (index >= 0) next[index] = mutation.build;
    else next.unshift(mutation.build);
  }
  return next;
}

export interface BuildCloudValidation {
  ok: boolean;
  kind?: 'oversized' | 'invalid';
  message?: string;
  sizeBytes: number;
  title: string;
}

export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function resolveLimits(limits?: Partial<AccountLimits> | null): AccountLimits {
  const base = normalizeAccountLimits({
    maxActiveBuilds: limits?.maxActiveBuilds ?? limits?.maxBuilds,
    maxActiveBytes: limits?.maxActiveBytes,
    maxTotalBytes: limits?.maxTotalBytes,
    maxHistoryBytes: limits?.maxHistoryBytes,
    maxTrashBytes: limits?.maxTrashBytes,
    maxBuildBytes: limits?.maxBuildBytes,
    maxMetaBytes: limits?.maxMetaBytes,
    maxTitleLength: limits?.maxTitleLength,
    maxImportItems: limits?.maxImportItems,
    maxPageSize: limits?.maxPageSize,
    maxVersionsPerBuild: limits?.maxVersionsPerBuild,
    versionCoalesceMinutes: limits?.versionCoalesceMinutes,
    trashRetentionDays: limits?.trashRetentionDays,
    maxTombstones: limits?.maxTombstones,
    maxMutationsPerSync: limits?.maxMutationsPerSync,
    dailyWriteCredits: limits?.dailyWriteCredits,
    dailySyncCalls: limits?.dailySyncCalls,
  });
  return base;
}

export function validateBuildForCloud(
  build: Build,
  limitsInput?: Partial<AccountLimits> | null,
): BuildCloudValidation {
  const limits = resolveLimits(limitsInput);
  const title = normalizeCloudTitle(build?.name);
  const sizeBytes = buildSizeBytes(build);
  if (!build || typeof build.id !== 'string' || !isCloudBuildId(build.id)) {
    return {
      ok: false,
      kind: 'invalid',
      message: 'This build id can’t be synced (ids need 8–64 letters, numbers, _ or -). It remains in your local library.',
      sizeBytes,
      title,
    };
  }
  if (!isRecord(build) || !Array.isArray(build.party)) {
    return { ok: false, kind: 'invalid', message: 'This build can’t be read for upload. It remains in your local library.', sizeBytes, title };
  }
  if (sizeBytes > limits.maxBuildBytes) {
    return {
      ok: false,
      kind: 'oversized',
      message: `Too large for cloud sync (${formatByteSize(sizeBytes)}; max ${formatByteSize(limits.maxBuildBytes)} per build). It remains in your local library.`,
      sizeBytes,
      title,
    };
  }
  return { ok: true, sizeBytes, title };
}

// ---------------------------------------------------------------------------
// Immutable state updates
// ---------------------------------------------------------------------------

function omitKey<T>(record: Record<string, T>, id: string): Record<string, T> {
  if (!(id in record)) return record;
  const next = { ...record };
  delete next[id];
  return next;
}

function withBuildEntry(state: CloudSyncState, id: string, entry: BuildSyncEntry): CloudSyncState {
  return { ...state, builds: { ...state.builds, [id]: entry } };
}

function withoutBuildEntry(state: CloudSyncState, id: string): CloudSyncState {
  if (!(id in state.builds)) return state;
  return { ...state, builds: omitKey(state.builds, id) };
}

function withConflict(state: CloudSyncState, conflict: CloudConflict): CloudSyncState {
  return { ...state, conflicts: { ...state.conflicts, [conflict.id]: conflict } };
}

function withoutConflict(state: CloudSyncState, id: string): CloudSyncState {
  return { ...state, conflicts: omitKey(state.conflicts, id) };
}

function withFailure(state: CloudSyncState, id: string, failure: CloudSyncFailure): CloudSyncState {
  return { ...state, failed: { ...state.failed, [id]: failure } };
}

function withoutFailure(state: CloudSyncState, id: string): CloudSyncState {
  return { ...state, failed: omitKey(state.failed, id) };
}

function withoutDismissed(state: CloudSyncState, id: string): CloudSyncState {
  return { ...state, dismissed: omitKey(state.dismissed, id) };
}

function clearIdFlags(state: CloudSyncState, id: string): CloudSyncState {
  return {
    ...state,
    conflicts: omitKey(state.conflicts, id),
    failed: omitKey(state.failed, id),
    dismissed: omitKey(state.dismissed, id),
  };
}

// ---------------------------------------------------------------------------
// Upload candidates + pending changes
// ---------------------------------------------------------------------------

export interface CollectUploadOptions {
  limits?: Partial<AccountLimits> | null;
  includeDismissed?: boolean;
}

/** Local builds that aren't in the cloud yet (never uploaded), with sizes + skip status. */
export function getUploadCandidates(
  state: CloudSyncState,
  localBuilds: readonly Build[],
  options: CollectUploadOptions = {},
): UploadCandidate[] {
  const limits = resolveLimits(state.limits ?? options.limits);
  const out: UploadCandidate[] = [];
  for (const build of localBuilds) {
    if (!build || typeof build.id !== 'string') continue;
    if (state.builds[build.id]) continue;
    if (state.conflicts[build.id]) continue;
    const dismissed = state.dismissed[build.id] === true;
    if (dismissed && !options.includeDismissed) continue;
    const validation = validateBuildForCloud(build, limits);
    const candidate: UploadCandidate = {
      id: build.id,
      title: validation.title || normalizeCloudTitle(build.name) || 'Untitled build',
      sizeBytes: validation.sizeBytes,
      updatedAt: typeof build.updatedAt === 'string' ? build.updatedAt : '',
      status: validation.ok ? 'ready' : validation.kind === 'oversized' ? 'too_large' : 'invalid',
    };
    if (!validation.ok && validation.message) candidate.reason = validation.message;
    if (dismissed) candidate.dismissed = true;
    const failed = state.failed[build.id];
    if (failed) candidate.failed = failed;
    out.push(candidate);
  }
  return out;
}

/** Local builds that exist only on this device (dismissed or failed, not conflicts). */
export function getLocalOnlyBuilds(
  state: CloudSyncState,
  localBuilds: readonly Build[],
  options: CollectUploadOptions = {},
): UploadCandidate[] {
  return getUploadCandidates(state, localBuilds, { ...options, includeDismissed: true });
}

/** Pending local edits/creates/deletes not yet reflected on the server. */
export function derivePendingChanges(state: CloudSyncState, localBuilds: readonly Build[]): PendingChanges {
  const localById = new Map<string, Build>();
  for (const build of localBuilds) {
    if (build && typeof build.id === 'string') localById.set(build.id, build);
  }
  const newIds: string[] = [];
  const changedIds: string[] = [];
  const deleteIds: string[] = [];
  const guardedDeleteIds: string[] = [];
  const localEmpty = localBuilds.length === 0;
  for (const [id, build] of localById) {
    if (state.conflicts[id]) continue;
    const meta = state.builds[id];
    const hash = hashBuild(build);
    const failure = state.failed[id];
    if (meta) {
      if (meta.deleted) {
        // A local build whose cloud row was deleted (e.g. undo before refresh): needs attention.
        if (hash !== '' && !(failure && failure.hash === hash)) changedIds.push(id);
        continue;
      }
      if (meta.hash !== hash && !(failure && failure.hash === hash)) changedIds.push(id);
      continue;
    }
    if (state.dismissed[id]) continue;
    if (failure && failure.hash === hash) continue;
    newIds.push(id);
  }
  for (const [id, meta] of Object.entries(state.builds)) {
    if (state.conflicts[id]) continue;
    if (meta.deleted) continue;
    if (localById.has(id)) continue;
    const failure = state.failed[id];
    if (failure && failure.hash === '') continue;
    // Never auto-delete cloud builds when the local library is empty (unhydrated/fallback tab).
    if (localEmpty) {
      guardedDeleteIds.push(id);
      continue;
    }
    deleteIds.push(id);
  }
  return {
    newIds,
    changedIds,
    deleteIds,
    guardedDeleteIds,
    pendingCount: newIds.length + changedIds.length + deleteIds.length,
  };
}

/** Local builds whose current content failed cloud upload (too large/invalid/etc.), not pending. */
export function deriveNotBackedUpIds(state: CloudSyncState, localBuilds: readonly Build[]): string[] {
  const out: string[] = [];
  for (const build of localBuilds) {
    if (!build || typeof build.id !== 'string') continue;
    if (state.conflicts[build.id]) continue;
    const failure = state.failed[build.id];
    if (!failure) continue;
    const hash = hashBuild(build);
    if (failure.hash !== hash) continue;
    const meta = state.builds[build.id];
    if (meta && !meta.deleted && meta.hash === hash) continue;
    out.push(build.id);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Pull merge (pure)
// ---------------------------------------------------------------------------

export interface MergeRemoteResult {
  state: CloudSyncState;
  mutations: LocalBuildMutation[];
  imported: number;
  updated: number;
  removed: number;
  conflictCount: number;
}

function dedupeItems(items: readonly CloudBuildItem[]): CloudBuildItem[] {
  const byId = new Map<string, CloudBuildItem>();
  for (const item of items) {
    const current = byId.get(item.id);
    if (!current || item.version >= current.version) byId.set(item.id, item);
  }
  return Array.from(byId.values());
}

/**
 * Merges pulled server items into state + local builds without ever overwriting divergent data.
 * Pure: returns the next state, local mutations to apply, and counters.
 */
export function mergeRemoteItems(
  inputState: CloudSyncState,
  localBuilds: readonly Build[],
  rawItems: readonly CloudBuildItem[],
  now: number | string = Date.now(),
): MergeRemoteResult {
  const detectedAt = typeof now === 'string' ? now : new Date(now).toISOString();
  const localById = new Map<string, Build>();
  for (const build of localBuilds) {
    if (build && typeof build.id === 'string') localById.set(build.id, build);
  }
  let state: CloudSyncState = { ...inputState };
  const mutations: LocalBuildMutation[] = [];
  let imported = 0;
  let updated = 0;
  let removed = 0;
  let conflictCount = 0;

  const addConflict = (id: string, local: Build | null, server: CloudBuildItem, reason: CloudConflictReason, title: string) => {
    const existingConflict = state.conflicts[id];
    if (existingConflict && existingConflict.server.version >= server.version) {
      // Same (or older) server revision already recorded this pass — don't double-count.
      return;
    }
    state = withConflict(state, {
      id,
      title: title || local?.name || server.title || id,
      local,
      server,
      reason,
      detectedAt,
    });
    conflictCount += 1;
  };

  const entryFor = (item: CloudBuildItem, hash: string, deleted: boolean): BuildSyncEntry => ({
    version: item.version,
    hash,
    serverUpdatedAt: item.updatedAt,
    deleted,
    title: item.title,
  });

  for (const item of dedupeItems(rawItems)) {
    const id = item.id;
    const local = localById.get(id) ?? null;
    const existing = state.builds[id];
    const localHash = local ? hashBuild(local) : null;
    const serverBuild = cloudItemToBuild(item);
    const serverMetaHash = serverBuild && item.meta && typeof item.meta.hash === 'string' && item.meta.hash
      ? item.meta.hash
      : null;
    const serverHash = serverBuild ? (serverMetaHash ?? hashBuild(serverBuild)) : null;

    if (existing) {
      if (item.version <= existing.version) continue;
      if (item.deletedAt) {
        if (!local) {
          state = withBuildEntry(state, id, entryFor(item, '', true));
          state = withoutFailure(state, id);
          state = withoutDismissed(state, id);
          state = withoutConflict(state, id);
          continue;
        }
        const localDirty = existing.deleted || localHash !== existing.hash;
        if (!localDirty) {
          mutations.push({ type: 'remove', id });
          state = withBuildEntry(state, id, entryFor(item, '', true));
          state = withoutFailure(state, id);
          state = withoutDismissed(state, id);
          state = withoutConflict(state, id);
          removed += 1;
        } else {
          addConflict(id, local, item, 'remote_deleted', local.name);
        }
        continue;
      }
      // Remote active revision newer than what we last synced.
      if (!serverBuild || serverHash === null) {
        // Unreadable payload: report and leave local/state untouched (never delete local data).
        state = withFailure(state, id, {
          error: 'invalid_cloud_build',
          message: 'A cloud copy could not be read on this device and was skipped.',
          kind: 'invalid',
          hash: existing.hash,
          title: item.title || id,
          at: detectedAt,
        });
        continue;
      }
      const localDirty = local
        ? (existing.deleted || localHash !== existing.hash)
        : !existing.deleted;
      if (!localDirty) {
        mutations.push({ type: 'upsert', build: serverBuild });
        if (local) updated += 1;
        else imported += 1;
        state = withBuildEntry(state, id, entryFor(item, serverHash, false));
        state = withoutFailure(state, id);
        state = withoutDismissed(state, id);
        state = withoutConflict(state, id);
        continue;
      }
      if (local && localHash === serverHash) {
        // Both sides converged to identical content: adopt the newer server version silently.
        state = withBuildEntry(state, id, entryFor(item, serverHash, false));
        state = withoutFailure(state, id);
        state = withoutDismissed(state, id);
        state = withoutConflict(state, id);
        continue;
      }
      const reason: CloudConflictReason = !local ? 'delete_conflict' : existing.deleted ? 'remote_deleted' : 'both_changed';
      addConflict(id, local, item, reason, local?.name ?? item.title);
      continue;
    }

    // No known version for this id yet.
    if (!local) {
      if (item.deletedAt) {
        state = withBuildEntry(state, id, entryFor(item, '', true));
      } else if (serverBuild && serverHash !== null) {
        mutations.push({ type: 'upsert', build: serverBuild });
        state = withBuildEntry(state, id, entryFor(item, serverHash, false));
        state = withoutFailure(state, id);
        state = withoutDismissed(state, id);
        imported += 1;
      } else {
        state = withFailure(state, id, {
          error: 'invalid_cloud_build',
          message: 'A cloud copy could not be read on this device and was skipped.',
          kind: 'invalid',
          hash: '',
          title: item.title || id,
          at: detectedAt,
        });
      }
      continue;
    }
    if (item.deletedAt) {
      addConflict(id, local, item, 'remote_deleted', local.name);
      continue;
    }
    if (serverBuild && serverHash === localHash) {
      // Same id + identical content (e.g. after local sync state was cleared): dedupe silently.
      state = withBuildEntry(state, id, entryFor(item, serverHash ?? '', false));
      state = withoutFailure(state, id);
      state = withoutDismissed(state, id);
      continue;
    }
    addConflict(id, local, item, 'id_exists', local.name);
  }

  return { state, mutations, imported, updated, removed, conflictCount };
}

// ---------------------------------------------------------------------------
// Error classification + pause helpers
// ---------------------------------------------------------------------------

export type CloudFailureKind = 'quota' | 'oversized' | 'invalid' | 'auth' | 'retryable' | 'conflict' | 'paused' | 'other';

export interface CloudErrorInfo {
  kind: CloudFailureKind;
  error: string;
  message: string;
  retryable: boolean;
}

export function classifyCloudError(failure: AccountApiFailure): CloudErrorInfo {
  const code = failure.error;
  if (failure.disabled) {
    return { kind: 'retryable', error: code, message: describeAccountError(failure), retryable: false };
  }
  if (failure.network || failure.error === 'network_error' || failure.error === 'timeout') {
    return { kind: 'retryable', error: code, message: describeAccountError(failure), retryable: true };
  }
  if (failure.status === 401 || code === 'unauthorized' || code === 'invalid_session' || code === 'not_signed_in' || code === 'session_expired') {
    return { kind: 'auth', error: code, message: 'Your session expired — sign in again.', retryable: false };
  }
  if (failure.status === 403 && code === 'account_disabled') {
    return { kind: 'auth', error: code, message: 'This account is disabled.', retryable: false };
  }
  if (code === 'sync_budget_exceeded' || code === 'cloud_backup_paused' || failure.status === 503) {
    return { kind: 'paused', error: code, message: describeAccountError(failure), retryable: false };
  }
  if (failure.status === 429 || code === 'rate_limited' || (failure.status !== undefined && failure.status >= 500)) {
    return { kind: 'retryable', error: code, message: describeAccountError(failure), retryable: true };
  }
  if (code === 'version_conflict') {
    return { kind: 'conflict', error: code, message: describeAccountError(failure), retryable: false };
  }
  if (code === 'version_expired') {
    return { kind: 'invalid', error: code, message: describeAccountError(failure), retryable: false };
  }
  if (code === 'build_quota_exceeded' || code === 'storage_quota_exceeded') {
    return { kind: 'quota', error: code, message: describeAccountError(failure), retryable: false };
  }
  if (code === 'build_too_large' || code === 'meta_too_large' || code === 'payload_too_large') {
    return { kind: 'oversized', error: code, message: describeAccountError(failure), retryable: false };
  }
  if (failure.status === 400 || code.startsWith('invalid_')) {
    return { kind: 'invalid', error: code, message: describeAccountError(failure), retryable: false };
  }
  return { kind: 'other', error: code, message: describeAccountError(failure), retryable: false };
}

function failureKindToSyncKind(kind: CloudFailureKind): CloudSyncFailure['kind'] {
  if (kind === 'quota') return 'quota';
  if (kind === 'oversized') return 'oversized';
  if (kind === 'invalid') return 'invalid';
  return 'other';
}

function parseFutureIso(value: string | undefined, now: number): number | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && ms > now ? ms : null;
}

/** True while auto-retry must stay paused (429/503 until retryAfter/resetsAt, quota until user acts). */
export function isPauseActive(pause: CloudPauseState | null | undefined, now: number = Date.now()): boolean {
  if (!pause) return false;
  if (pause.kind === 'quota') return true;
  if (pause.until === null) return true;
  return pause.until > now;
}

function computePauseUntil(failure: AccountApiFailure, now: number): number | null {
  const candidates: number[] = [];
  const resets = parseFutureIso(failure.resetsAt, now);
  if (resets !== null) candidates.push(resets);
  if (typeof failure.retryAfter === 'number' && failure.retryAfter > 0) {
    candidates.push(now + Math.ceil(failure.retryAfter) * 1000);
  }
  if (candidates.length > 0) return Math.max(...candidates);
  return null;
}

export function pauseFromFailure(failure: AccountApiFailure, now: number = Date.now()): CloudPauseState | null {
  const at = new Date(now).toISOString();
  if (failure.error === 'sync_budget_exceeded') {
    const until = computePauseUntil(failure, now);
    return {
      kind: 'budget',
      error: failure.error,
      message: describeAccountError(failure),
      ...(failure.reason ? { reason: failure.reason } : {}),
      until: until ?? now + 60_000,
      ...(failure.resetsAt ? { resetsAt: failure.resetsAt } : {}),
      at,
    };
  }
  if (failure.error === 'cloud_backup_paused') {
    const until = computePauseUntil(failure, now) ?? parseFutureIso(failure.global?.resetsAt, now);
    return {
      kind: 'paused',
      error: failure.error,
      message: describeAccountError(failure),
      ...(failure.reason ?? failure.global?.reason ? { reason: failure.reason ?? failure.global?.reason } : {}),
      until: until ?? now + 60_000,
      ...(failure.resetsAt ?? failure.global?.resetsAt ? { resetsAt: failure.resetsAt ?? failure.global?.resetsAt } : {}),
      at,
    };
  }
  return null;
}

/** True when usage fits comfortably inside every per-account quota. */
export function usageWithinLimits(usage: Partial<AccountUsage> | null | undefined, limitsInput?: Partial<AccountLimits> | null): boolean {
  if (!usage) return true;
  const limits = resolveLimits(limitsInput);
  const builds = usage.buildsCount ?? 0;
  const bytes = usage.bytesUsed ?? 0;
  const versionsBytes = usage.versionsBytes ?? 0;
  const trashBytes = usage.trashBytes ?? 0;
  const totalBytes = usage.totalBytes ?? (bytes + versionsBytes + trashBytes);
  if (builds >= limits.maxActiveBuilds) return false;
  if (bytes >= limits.maxActiveBytes) return false;
  if (versionsBytes >= limits.maxHistoryBytes) return false;
  if (trashBytes >= limits.maxTrashBytes) return false;
  if (totalBytes >= limits.maxTotalBytes) return false;
  return true;
}

/** Clears a pause/quota block and quota failures so the next sync retries pending builds. */
export function clearPauseForRetry(state: CloudSyncState): CloudSyncState {
  if (!state.pause) {
    const quotaIds = Object.entries(state.failed).filter(([, f]) => f.kind === 'quota').map(([id]) => id);
    if (quotaIds.length === 0) return state;
  }
  let failed = state.failed;
  for (const [id, failure] of Object.entries(state.failed)) {
    if (failure.kind === 'quota') failed = omitKey(failed, id);
  }
  return { ...state, pause: null, failed };
}

function mergeFailureMeta(state: CloudSyncState, failure: AccountApiFailure, now: number): CloudSyncState {
  let next = state;
  const patch: Partial<CloudSyncState> = {};
  if (failure.usage) patch.usage = normalizeAccountUsage(failure.usage);
  if (failure.limits) patch.limits = normalizeAccountLimits(failure.limits);
  if (failure.global) patch.global = normalizeBackupGlobalStatus(failure.global);
  if (failure.daily) patch.daily = normalizeBackupDailyStatus(failure.daily);
  if (Object.keys(patch).length > 0) {
    next = { ...next, ...patch, usageUpdatedAt: new Date(now).toISOString() };
  }
  return next;
}

/** Applies usage/limits/global/daily from a sync/usage response to the stored snapshot. */
export function applyServerMeta(
  state: CloudSyncState,
  meta: Partial<BackupUsageResponse & { usage: AccountUsage; limits: AccountLimits; global: BackupGlobalStatus; daily: BackupDailyStatus }>,
  now: number = Date.now(),
): CloudSyncState {
  if (!meta.usage || !meta.limits) return state;
  const global = meta.global ?? { ok: true, paused: false, resetsAt: '' };
  const daily = meta.daily ?? state.daily;
  const iso = new Date(now).toISOString();
  let next: CloudSyncState = {
    ...state,
    usage: meta.usage,
    limits: meta.limits,
    global,
    daily,
    usageUpdatedAt: iso,
  };
  if (global.paused) {
    const until = parseFutureIso(global.resetsAt, now);
    next = {
      ...next,
      pause: next.pause && next.pause.kind === 'paused' && next.pause.error === 'cloud_backup_paused'
        ? next.pause
        : {
            kind: 'paused',
            error: 'cloud_backup_paused',
            message: describeAccountError({ ok: false, error: 'cloud_backup_paused' }),
            ...(global.reason ? { reason: global.reason } : {}),
            until,
            ...(global.resetsAt ? { resetsAt: global.resetsAt } : {}),
            at: iso,
          },
    };
  } else {
    if (next.pause && next.pause.kind !== 'quota') next = { ...next, pause: null };
    if (next.pause?.kind === 'quota' && usageWithinLimits(meta.usage, meta.limits)) {
      next = clearPauseForRetry(next);
    }
  }
  return next;
}

// ---------------------------------------------------------------------------
// Outbox helpers
// ---------------------------------------------------------------------------

let mutationCounter = 0;

/** Unique client mutation id matching the Worker's `[A-Za-z0-9_.:-]{1,128}` rule. */
export function makeClientMutationId(now: number = Date.now(), prefix = 'm'): string {
  mutationCounter = (mutationCounter + 1) % 1_000_000;
  let random = '';
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      random = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
    }
  } catch {
    random = '';
  }
  if (!random) random = Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10);
  return `${prefix}_${now.toString(36)}_${mutationCounter.toString(36)}_${random}`.slice(0, 120);
}

function makeOutboxEntry(
  input: Omit<CloudOutboxEntry, 'clientMutationId' | 'createdAt'> & { clientMutationId?: string },
  now: number,
): CloudOutboxEntry {
  const entry: CloudOutboxEntry = {
    clientMutationId: input.clientMutationId ?? makeClientMutationId(now),
    op: input.op,
    buildId: input.buildId,
    hash: input.hash,
    title: input.title,
    createdAt: new Date(now).toISOString(),
    source: input.source,
  };
  if (input.baseVersion !== undefined) entry.baseVersion = input.baseVersion;
  if (input.version !== undefined) entry.version = input.version;
  if (input.fromTrash === true) entry.fromTrash = true;
  return entry;
}

/**
 * Enqueues an explicit (user-triggered) mutation intent into the persisted outbox.
 * The caller persists state (and runs sync); the same clientMutationId is replayed on retry.
 */
export function enqueueExplicitMutation(
  state: CloudSyncState,
  input: {
    op: CloudOutboxOp;
    buildId: string;
    baseVersion?: number | null;
    version?: number;
    fromTrash?: boolean;
    title?: string;
    hash?: string;
    clientMutationId?: string;
  },
  now: number = Date.now(),
): { state: CloudSyncState; entry: CloudOutboxEntry } {
  const entry = makeOutboxEntry({
    op: input.op,
    buildId: input.buildId,
    baseVersion: input.baseVersion,
    version: input.version,
    fromTrash: input.fromTrash,
    hash: input.hash ?? '',
    title: input.title ?? state.builds[input.buildId]?.title ?? '',
    source: 'manual',
    clientMutationId: input.clientMutationId,
  }, now);
  return { state: { ...state, outbox: [...state.outbox, entry] }, entry };
}

function payloadBytes(value: unknown): number {
  try {
    return utf8Length(JSON.stringify(value));
  } catch {
    return Number.MAX_SAFE_INTEGER;
  }
}

/** Reconciles auto outbox intents against current local builds before sending. */
function reconcileAutoIntents(
  state: CloudSyncState,
  localBuilds: readonly Build[],
  now: number,
  limits: AccountLimits,
): { state: CloudSyncState; failed: number; unchanged: number; blockedDeletes: number } {
  const localById = new Map<string, Build>();
  for (const build of localBuilds) if (build && typeof build.id === 'string') localById.set(build.id, build);
  const localEmpty = localBuilds.length === 0;
  let failed = 0;
  let unchanged = 0;
  let blockedDeletes = 0;
  const iso = new Date(now).toISOString();
  const outbox: CloudOutboxEntry[] = [];
  for (const entry of state.outbox) {
    if (entry.source !== 'auto' || (entry.op !== 'put' && entry.op !== 'delete')) {
      outbox.push(entry);
      continue;
    }
    const local = localById.get(entry.buildId);
    const meta = state.builds[entry.buildId];
    if (entry.op === 'delete') {
      if (!local) {
        // Empty local library: never mass-delete cloud builds from an unhydrated/stale tab.
        if (localEmpty) {
          blockedDeletes += 1;
          continue;
        }
        outbox.push(entry);
        continue;
      }
      // Local build came back (undo) before the delete was sent: cancel it, or convert to put.
      if (!meta || meta.deleted) continue;
      const hash = hashBuild(local);
      if (hash === meta.hash) continue;
      outbox.push(makeOutboxEntry({
        op: 'put', buildId: entry.buildId, baseVersion: meta.version, hash, title: normalizeCloudTitle(local.name), source: 'auto', clientMutationId: entry.clientMutationId,
      }, now));
      continue;
    }
    // put
    if (!local) {
      if (meta && !meta.deleted) {
        if (localEmpty) {
          blockedDeletes += 1;
          continue;
        }
        outbox.push(makeOutboxEntry({
          op: 'delete', buildId: entry.buildId, baseVersion: meta.version, hash: '', title: entry.title, source: 'auto', clientMutationId: entry.clientMutationId,
        }, now));
      }
      continue;
    }
    const hash = hashBuild(local);
    if (meta && !meta.deleted && meta.hash === hash && !state.conflicts[entry.buildId]) {
      unchanged += 1;
      continue;
    }
    if (state.conflicts[entry.buildId]) continue;
    const validation = validateBuildForCloud(local, limits);
    if (!validation.ok) {
      state = withFailure(state, entry.buildId, {
        error: validation.kind === 'oversized' ? 'build_too_large' : 'invalid_build',
        message: validation.message ?? 'This build can’t be synced.',
        kind: validation.kind === 'oversized' ? 'oversized' : 'invalid',
        hash,
        title: validation.title || entry.buildId,
        at: iso,
      });
      failed += 1;
      continue;
    }
    outbox.push(makeOutboxEntry({
      op: 'put',
      buildId: entry.buildId,
      baseVersion: meta && !meta.deleted ? meta.version : null,
      hash,
      title: validation.title || entry.title,
      source: 'auto',
      clientMutationId: entry.clientMutationId,
    }, now));
  }
  return { state: { ...state, outbox }, failed, unchanged, blockedDeletes };
}

/** Enqueues auto intents for every pending local change (dedupes per build). */
function enqueueAutoIntents(
  stateInput: CloudSyncState,
  localBuilds: readonly Build[],
  now: number,
  limits: AccountLimits,
): { state: CloudSyncState; failed: number; unchanged: number; blockedDeletes: number } {
  let state = stateInput;
  let failed = 0;
  const reconciled = reconcileAutoIntents(state, localBuilds, now, limits);
  state = reconciled.state;
  failed += reconciled.failed;
  const unchanged = reconciled.unchanged;
  let blockedDeletes = reconciled.blockedDeletes;
  const iso = new Date(now).toISOString();
  const pending = derivePendingChanges(state, localBuilds);
  blockedDeletes += pending.guardedDeleteIds.length;
  const outboxIds = new Set(state.outbox.map((entry) => entry.buildId));
  const localById = new Map(localBuilds.map((build) => [build.id, build]));
  const push = (entry: CloudOutboxEntry) => {
    state = { ...state, outbox: [...state.outbox, entry] };
    outboxIds.add(entry.buildId);
  };
  for (const id of pending.deleteIds) {
    if (outboxIds.has(id)) continue;
    const meta = state.builds[id];
    if (!meta || meta.deleted) continue;
    push(makeOutboxEntry({
      op: 'delete', buildId: id, baseVersion: meta.version, hash: '', title: meta.title ?? '', source: 'auto',
    }, now));
  }
  for (const id of [...pending.newIds, ...pending.changedIds]) {
    if (outboxIds.has(id)) continue;
    const build = localById.get(id);
    if (!build) continue;
    const validation = validateBuildForCloud(build, limits);
    const hash = hashBuild(build);
    if (!validation.ok) {
      state = withFailure(state, id, {
        error: validation.kind === 'oversized' ? 'build_too_large' : 'invalid_build',
        message: validation.message ?? 'This build can’t be synced.',
        kind: validation.kind === 'oversized' ? 'oversized' : 'invalid',
        hash,
        title: validation.title || id,
        at: iso,
      });
      failed += 1;
      continue;
    }
    const meta = state.builds[id];
    push(makeOutboxEntry({
      op: 'put',
      buildId: id,
      baseVersion: meta && !meta.deleted ? meta.version : null,
      hash,
      title: validation.title || normalizeCloudTitle(build.name) || 'Untitled build',
      source: 'auto',
    }, now));
  }
  return { state, failed, unchanged, blockedDeletes };
}

// ---------------------------------------------------------------------------
// API adapter
// ---------------------------------------------------------------------------

export interface CloudSyncApi {
  sync(input: { since?: string | null; mutations?: BackupSyncMutation[] }): Promise<AccountApiResult<BackupSyncResponse>>;
  getUsage?(): Promise<AccountApiResult<BackupUsageResponse>>;
}

/** Binds the accountApi cloud-backup endpoints to fixed request options (base URL, fetch mock). */
export function createCloudSyncApi(options: AccountApiOptions = {}): CloudSyncApi {
  return {
    sync: (input) => backupSync(input, options),
    getUsage: () => getBackupUsage(options),
  };
}

// ---------------------------------------------------------------------------
// Sync run
// ---------------------------------------------------------------------------

export interface CloudSyncHost {
  accountId: string;
  api: CloudSyncApi;
  state: CloudSyncState;
  saveState: (state: CloudSyncState) => void;
  readBuilds: () => Build[];
  applyMutations: (mutations: LocalBuildMutation[]) => boolean | Promise<boolean>;
  isActive?: () => boolean;
  now?: () => number;
  limits?: Partial<AccountLimits> | null;
  /** Optional default sync mode (see runCloudSync options; options.mode wins). */
  mode?: CloudSyncMode;
}

export interface CloudSyncErrorInfo {
  error: string;
  message: string;
  retryable: boolean;
}

export type CloudSyncRunStatus = 'ok' | 'offline' | 'unauthorized' | 'error' | 'paused';

export interface CloudSyncRunResult {
  state: CloudSyncState;
  status: CloudSyncRunStatus;
  error?: CloudSyncErrorInfo;
  pulled: number;
  pushed: number;
  deleted: number;
  conflicts: number;
  failed: number;
  /** Auto puts skipped because the server already has the same content, or `unchanged: true` results. */
  unchanged: number;
  /** Cloud deletes skipped because the local library is empty (never mass-delete). */
  blockedDeletes: number;
  promptPending: boolean;
  paused: boolean;
  outboxPending: number;
  /** Per-item sync results keyed by clientMutationId (used by explicit restore/purge UI). */
  mutationResults: Record<string, BackupSyncResultItem>;
}

function errorResult(
  base: CloudSyncRunResult,
  status: CloudSyncRunStatus,
  info: CloudErrorInfo | CloudSyncErrorInfo,
): CloudSyncRunResult {
  return {
    ...base,
    status,
    error: { error: info.error, message: info.message, retryable: info.retryable },
  };
}

const MAX_PULL_PAGES = 100;
const MAX_BATCH_ITERATIONS = 200;

interface PreparedMutation {
  entry: CloudOutboxEntry;
  mutation: BackupSyncMutation;
  bytes: number;
  localHash: string;
}

/**
 * One sync pass: (optional) enqueue auto intents from pending local changes → persist outbox →
 * send batched mutations (≤10 / ≤2 MiB) + incremental delta pull → merge results/conflicts →
 * paginate → repeat until the outbox drains. Never throws.
 */
export async function runCloudSync(
  host: CloudSyncHost,
  options: { mode?: CloudSyncMode } = {},
): Promise<CloudSyncRunResult> {
  const mode: CloudSyncMode = options.mode ?? host.mode ?? 'full';
  const now = host.now ?? Date.now;
  const isActive = () => (host.isActive ? host.isActive() : true);
  let state = ensureSyncStateForAccount(host.state, host.accountId);
  if (state !== host.state) host.saveState(state);
  const result: CloudSyncRunResult = {
    state,
    status: 'ok',
    pulled: 0,
    pushed: 0,
    deleted: 0,
    conflicts: 0,
    failed: 0,
    unchanged: 0,
    blockedDeletes: 0,
    promptPending: state.autoBackup === 'unset',
    paused: false,
    outboxPending: state.outbox.length,
    mutationResults: {},
  };
  const commit = () => {
    result.state = state;
    result.promptPending = state.autoBackup === 'unset';
    result.outboxPending = state.outbox.length;
    host.saveState(state);
  };
  const iso = () => new Date(now()).toISOString();

  if (state.autoBackup === 'local_only' && state.outbox.length === 0) return result;
  if (state.autoBackup === 'unset' && state.initialized && state.outbox.length === 0) return result;

  if (isPauseActive(state.pause, now())) {
    const pause = state.pause!;
    result.paused = true;
    return errorResult(result, 'paused', { error: pause.error, message: pause.message, retryable: false });
  }
  if (state.pause) state = { ...state, pause: null };

  if (mode === 'outbox' && state.outbox.length === 0) return result;

  const limits = resolveLimits(state.limits ?? host.limits);
  const shouldAutoUpload = state.autoBackup === 'enabled';
  if (shouldAutoUpload && mode === 'full') {
    const enqueued = enqueueAutoIntents(state, host.readBuilds(), now(), limits);
    state = enqueued.state;
    result.failed += enqueued.failed;
    result.unchanged += enqueued.unchanged;
    result.blockedDeletes += enqueued.blockedDeletes;
    commit();
  }

  const applyFailureSideEffects = (failure: AccountApiFailure, at: number): CloudSyncState => {
    let next = mergeFailureMeta(state, failure, at);
    const pause = pauseFromFailure(failure, at);
    if (pause) next = { ...next, pause };
    return next;
  };

  const handleTopLevelFailure = (
    failure: AccountApiFailure,
    at: number,
  ): CloudSyncRunResult => {
    state = applyFailureSideEffects(failure, at);
    const pause = state.pause;
    if (pause && isPauseActive(pause, at)) {
      commit();
      result.paused = true;
      return errorResult(result, 'paused', { error: failure.error, message: describeAccountError(failure), retryable: false });
    }
    const info = classifyCloudError(failure);
    commit();
    if (info.kind === 'auth') return errorResult(result, 'unauthorized', info);
    if (info.retryable) return errorResult(result, 'offline', { error: info.error, message: info.message, retryable: true });
    return errorResult(result, 'error', info);
  };

  const mergePulled = async (
    nextState: CloudSyncState,
    data: BackupSyncResponse,
    at: number,
  ): Promise<{ state: CloudSyncState; applied: boolean }> => {
    let mergedState = nextState;
    if (data.items.length > 0) {
      const merged = mergeRemoteItems(mergedState, host.readBuilds(), data.items, at);
      if (merged.mutations.length > 0) {
        const applied = await host.applyMutations(merged.mutations);
        if (!applied) return { state: mergedState, applied: false };
        result.pulled += merged.imported + merged.updated;
      }
      result.conflicts += merged.conflictCount;
      mergedState = {
        ...merged.state,
        outbox: mergedState.outbox,
        cursor: data.latestUpdatedAt ?? merged.state.cursor,
      };
    } else {
      mergedState = { ...mergedState, cursor: data.latestUpdatedAt ?? mergedState.cursor };
    }
    return { state: mergedState, applied: true };
  };

  let requested = false;
  let iterations = 0;
  while (iterations++ < MAX_BATCH_ITERATIONS) {
    if (!isActive()) return result;
    const at = now();
    const localBuilds = host.readBuilds();
    const localById = new Map<string, Build>();
    for (const build of localBuilds) if (build && typeof build.id === 'string') localById.set(build.id, build);

    // Drop/adjust intents whose payload is no longer sendable, then build one batch.
    // Pull-only passes never touch the outbox or send mutations.
    const outbox: CloudOutboxEntry[] = [];
    const prepared: PreparedMutation[] = [];
    let droppedAny = false;
    if (mode !== 'pull') {
      let batchBytes = 0;
      let batchFull = false;
      for (const entry of state.outbox) {
        if (batchFull) {
          outbox.push(entry);
          continue;
        }
        let mutation: BackupSyncMutation | null = null;
        let localHash = entry.hash;
        if (entry.op === 'put') {
          const build = localById.get(entry.buildId);
          if (!build) {
            // Local build vanished before sending: convert to delete when a cloud copy is known.
            const meta = state.builds[entry.buildId];
            if (meta && !meta.deleted) {
              outbox.push(makeOutboxEntry({
                op: 'delete', buildId: entry.buildId, baseVersion: meta.version, hash: '', title: entry.title,
                source: entry.source, clientMutationId: entry.clientMutationId,
              }, at));
            } else {
              droppedAny = true;
            }
            continue;
          }
          const localHashNow = hashBuild(build);
          const meta = state.builds[entry.buildId];
          if (entry.source === 'auto' && meta && !meta.deleted && meta.hash === localHashNow && !state.conflicts[entry.buildId]) {
            // Server meta.hash already matches this exact local content: drop the redundant auto put.
            result.unchanged += 1;
            droppedAny = true;
            continue;
          }
          const validation = validateBuildForCloud(build, limits);
          if (!validation.ok) {
            state = withFailure(state, entry.buildId, {
              error: validation.kind === 'oversized' ? 'build_too_large' : 'invalid_build',
              message: validation.message ?? 'This build can’t be synced.',
              kind: validation.kind === 'oversized' ? 'oversized' : 'invalid',
              hash: localHashNow,
              title: validation.title || entry.title || entry.buildId,
              at: new Date(at).toISOString(),
            });
            result.failed += 1;
            droppedAny = true;
            continue;
          }
          localHash = localHashNow;
          mutation = {
            clientMutationId: entry.clientMutationId,
            op: 'put',
            buildId: entry.buildId,
            title: validation.title || entry.title || 'Untitled build',
            build,
            meta: {},
            ...(entry.baseVersion !== undefined && entry.baseVersion !== null ? { baseVersion: entry.baseVersion } : {}),
          };
        } else if (entry.op === 'delete') {
          mutation = {
            clientMutationId: entry.clientMutationId,
            op: 'delete',
            buildId: entry.buildId,
            ...(entry.baseVersion !== undefined && entry.baseVersion !== null ? { baseVersion: entry.baseVersion } : {}),
          };
        } else if (entry.op === 'restore') {
          if ((entry.fromTrash !== true && entry.version === undefined) || typeof entry.baseVersion !== 'number') {
            droppedAny = true;
            continue;
          }
          mutation = {
            clientMutationId: entry.clientMutationId,
            op: 'restore',
            buildId: entry.buildId,
            baseVersion: entry.baseVersion,
            ...(entry.fromTrash ? { fromTrash: true } : { version: entry.version }),
          };
        } else {
          mutation = { clientMutationId: entry.clientMutationId, op: 'purge', buildId: entry.buildId };
        }
        const bytes = payloadBytes(mutation);
        const maxBatch = Math.max(1, limits.maxMutationsPerSync || MAX_SYNC_BATCH);
        if (bytes > MAX_SYNC_BODY_BYTES) {
          state = withFailure(state, entry.buildId, {
            error: 'payload_too_large',
            message: 'The upload is too large for the cloud backend. It remains in your local library.',
            kind: 'oversized',
            hash: localHash,
            title: entry.title || entry.buildId,
            at: new Date(at).toISOString(),
          });
          result.failed += 1;
          droppedAny = true;
          continue;
        }
        if (prepared.length >= maxBatch || (prepared.length > 0 && batchBytes + bytes > MAX_SYNC_BODY_BYTES)) {
          batchFull = true;
          outbox.push(entry);
          continue;
        }
        prepared.push({ entry, mutation, bytes, localHash });
        batchBytes += bytes;
      }

      const beforeCount = state.outbox.length;
      const keptEntries = prepared.map((item) => item.entry);
      const nextOutbox = [...keptEntries, ...outbox];
      state = { ...state, outbox: nextOutbox };
      if (prepared.length > 0 || droppedAny || nextOutbox.length !== beforeCount) commit();
    }

    if (prepared.length === 0 && requested) break;
    if (prepared.length === 0 && state.outbox.length === 0 && !droppedAny) {
      // Nothing to send and no mutations were queued: a pull-only sync will still run below.
    }

    const since = state.cursor;
    const mutations = prepared.map((item) => item.mutation);
    const res = await host.api.sync(mutations.length > 0 ? { since, mutations } : { since });
    if (!isActive()) return result;
    if (!res.ok) return handleTopLevelFailure(res, now());
    requested = true;

    state = applyServerMeta(state, res.data, now());
    if (!state.initialized) state = { ...state, initialized: true };
    let stopRetryable: CloudSyncErrorInfo | null = null;
    let stopUnauthorized = false;
    let quotaPaused = false;
    const remaining = state.outbox.slice();
    const removeIntent = (clientMutationId: string): void => {
      const index = remaining.findIndex((entry) => entry.clientMutationId === clientMutationId);
      if (index >= 0) remaining.splice(index, 1);
    };
    const byClientId = new Map<string, BackupSyncResultItem>();
    for (const item of res.data.results) byClientId.set(item.clientMutationId, item);

    for (const item of prepared) {
      const entry = item.entry;
      const r = byClientId.get(entry.clientMutationId);
      if (!r) continue;
      result.mutationResults[entry.clientMutationId] = r;
      if (r.ok) {
        removeIntent(entry.clientMutationId);
        const serverItem = r.item;
        if (entry.op === 'put') {
          const existing = state.builds[entry.buildId];
          const serverMetaHash = serverItem?.meta && typeof serverItem.meta.hash === 'string' && serverItem.meta.hash
            ? serverItem.meta.hash
            : null;
          if (r.unchanged) {
            // Worker already holds identical content: keep the existing version (no bump) and settle the intent.
            const version = serverItem?.version
              ?? (existing && !existing.deleted ? existing.version : typeof entry.baseVersion === 'number' ? entry.baseVersion : 1);
            state = withBuildEntry(state, entry.buildId, {
              version,
              hash: item.localHash,
              serverUpdatedAt: serverItem?.updatedAt ?? existing?.serverUpdatedAt ?? new Date(now()).toISOString(),
              deleted: false,
              title: serverItem?.title || existing?.title || entry.title,
            });
            state = clearIdFlags(state, entry.buildId);
            result.unchanged += 1;
          } else {
            const build = localById.get(entry.buildId);
            const hash = serverMetaHash ?? (build ? hashBuild(build) : item.localHash);
            const version = serverItem?.version ?? (typeof entry.baseVersion === 'number' ? entry.baseVersion + 1 : 1);
            state = withBuildEntry(state, entry.buildId, {
              version,
              hash,
              serverUpdatedAt: serverItem?.updatedAt ?? new Date(now()).toISOString(),
              deleted: false,
              title: serverItem?.title || entry.title,
            });
            state = clearIdFlags(state, entry.buildId);
            result.pushed += 1;
          }
        } else if (entry.op === 'delete') {
          const version = serverItem?.version ?? (typeof entry.baseVersion === 'number' ? entry.baseVersion + 1 : 1);
          state = withBuildEntry(state, entry.buildId, {
            version,
            hash: '',
            serverUpdatedAt: serverItem?.updatedAt ?? new Date(now()).toISOString(),
            deleted: true,
            title: serverItem?.title || entry.title,
          });
          state = clearIdFlags(state, entry.buildId);
          result.deleted += 1;
        } else if (entry.op === 'restore') {
          if (serverItem) {
            const serverBuild = cloudItemToBuild(serverItem);
            const appliedBuild = serverBuild ? stampAppliedBuild(serverBuild, now()) : null;
            if (appliedBuild) {
              const applied = await host.applyMutations([{ type: 'upsert', build: appliedBuild }]);
              if (!applied) {
                result.conflicts += 0;
                stopRetryable = { error: 'local_storage_failed', message: 'Could not save the restored build on this device. Free some space and retry.', retryable: false };
                remaining.push(entry);
                continue;
              }
            }
            const hash = appliedBuild ? hashBuild(appliedBuild) : '';
            state = withBuildEntry(state, entry.buildId, {
              version: serverItem.version,
              hash,
              serverUpdatedAt: serverItem.updatedAt,
              deleted: false,
              title: serverItem.title || entry.title,
            });
          }
          state = clearIdFlags(state, entry.buildId);
          result.pushed += 1;
        } else {
          // purge
          const version = serverItem?.version ?? state.builds[entry.buildId]?.version ?? 1;
          state = withBuildEntry(state, entry.buildId, {
            version,
            hash: '',
            serverUpdatedAt: serverItem?.updatedAt ?? new Date(now()).toISOString(),
            deleted: true,
            title: serverItem?.title || entry.title,
          });
          state = clearIdFlags(state, entry.buildId);
          result.deleted += 1;
        }
        continue;
      }

      const errorCode = r.error ?? `http_${r.status}`;
      if (r.status === 409 && errorCode === 'version_conflict' && r.server) {
        removeIntent(entry.clientMutationId);
        const server = r.server;
        if (entry.op === 'put') {
          const build = localById.get(entry.buildId) ?? null;
          const meta = state.builds[entry.buildId];
          const serverBuild = cloudItemToBuild(server);
          if (!server.deletedAt && build && serverBuild && hashBuild(serverBuild) === hashBuild(build)) {
            state = withBuildEntry(state, entry.buildId, {
              version: server.version,
              hash: hashBuild(build),
              serverUpdatedAt: server.updatedAt,
              deleted: false,
              title: server.title || entry.title,
            });
            state = clearIdFlags(state, entry.buildId);
          } else {
            const reason: CloudConflictReason = server.deletedAt
              ? 'remote_deleted'
              : meta && !meta.deleted ? 'both_changed' : 'id_exists';
            state = withConflict(state, {
              id: entry.buildId,
              title: build?.name || server.title || entry.title || entry.buildId,
              local: build,
              server,
              reason,
              detectedAt: new Date(now()).toISOString(),
            });
            state = withoutFailure(state, entry.buildId);
            result.conflicts += 1;
          }
        } else if (entry.op === 'delete') {
          if (server.deletedAt) {
            state = withBuildEntry(state, entry.buildId, {
              version: server.version,
              hash: '',
              serverUpdatedAt: server.updatedAt,
              deleted: true,
              title: server.title || entry.title,
            });
            state = clearIdFlags(state, entry.buildId);
          } else {
            state = withConflict(state, {
              id: entry.buildId,
              title: server.title || entry.title || entry.buildId,
              local: null,
              server,
              reason: 'delete_conflict',
              detectedAt: new Date(now()).toISOString(),
            });
            state = withoutFailure(state, entry.buildId);
            result.conflicts += 1;
          }
        } else {
          // restore conflict: leave the outcome to the UI (result carries server copy).
          state = withoutFailure(state, entry.buildId);
        }
        continue;
      }

      if ((r.status === 409 && errorCode === 'build_quota_exceeded') || (r.status === 413 && errorCode === 'storage_quota_exceeded')) {
        removeIntent(entry.clientMutationId);
        const message = describeAccountError({
          ok: false,
          error: errorCode,
          status: r.status,
          ...(r.scope ? { scope: r.scope } : {}),
          limits: res.data.limits,
          ...(r.message ? { message: r.message } : {}),
        });
        state = withFailure(state, entry.buildId, {
          error: errorCode,
          message,
          kind: 'quota',
          hash: item.localHash || state.builds[entry.buildId]?.hash || '',
          title: entry.title || entry.buildId,
          at: new Date(now()).toISOString(),
        });
        state = {
          ...state,
          pause: {
            kind: 'quota',
            error: errorCode,
            message,
            ...(r.scope ? { scope: r.scope } : {}),
            until: null,
            at: new Date(now()).toISOString(),
          },
        };
        quotaPaused = true;
        result.failed += 1;
        continue;
      }

      if (r.status === 410) {
        removeIntent(entry.clientMutationId);
        const message = describeAccountError({ ok: false, error: 'version_expired', message: r.message });
        state = withFailure(state, entry.buildId, {
          error: 'version_expired',
          message,
          kind: 'invalid',
          hash: item.localHash || state.builds[entry.buildId]?.hash || '',
          title: entry.title || entry.buildId,
          at: new Date(now()).toISOString(),
        });
        result.failed += 1;
        continue;
      }

      if (r.status === 401 || r.status === 403) {
        remaining.push(entry);
        stopUnauthorized = true;
        continue;
      }

      if (r.status === 404 || errorCode === 'build_not_found' || errorCode === 'trash_not_found') {
        removeIntent(entry.clientMutationId);
        if (entry.op === 'delete' || entry.op === 'purge') {
          state = withoutBuildEntry(state, entry.buildId);
          state = clearIdFlags(state, entry.buildId);
        } else {
          state = withFailure(state, entry.buildId, {
            error: 'build_not_found',
            message: describeAccountError({ ok: false, error: 'build_not_found', message: r.message }),
            kind: 'other',
            hash: item.localHash || state.builds[entry.buildId]?.hash || '',
            title: entry.title || entry.buildId,
            at: new Date(now()).toISOString(),
          });
          result.failed += 1;
        }
        continue;
      }

      if (r.status >= 500 || errorCode === 'database_unavailable' || errorCode === 'upstream_unavailable') {
        remaining.push(entry);
        stopRetryable = {
          error: errorCode,
          message: r.message || 'Cloud sync is temporarily unavailable — retry in a moment.',
          retryable: true,
        };
        continue;
      }

      // 400 / 413 payload errors and other non-retryable item failures.
      removeIntent(entry.clientMutationId);
      const info = classifyCloudError({
        ok: false,
        error: errorCode,
        status: r.status,
        message: r.message,
        limits: res.data.limits,
      });
      state = withFailure(state, entry.buildId, {
        error: errorCode,
        message: r.message || info.message,
        kind: failureKindToSyncKind(info.kind),
        hash: item.localHash || state.builds[entry.buildId]?.hash || '',
        title: entry.title || entry.buildId,
        at: new Date(now()).toISOString(),
      });
      result.failed += 1;
    }

    state = { ...state, outbox: remaining };
    const mergedAfter = await mergePulled(state, res.data, now());
    if (!mergedAfter.applied) {
      state = { ...mergedAfter.state, outbox: remaining };
      commit();
      return errorResult(result, 'error', {
        error: 'local_storage_failed',
        message: 'Could not save synced builds on this device. Free some space and retry.',
        retryable: false,
      });
    }
    state = { ...mergedAfter.state, outbox: remaining };
    commit();

    if (stopUnauthorized) {
      return errorResult(result, 'unauthorized', { error: 'unauthorized', message: 'Your session expired — sign in again.', retryable: false });
    }
    if (stopRetryable) {
      return errorResult(result, 'offline', stopRetryable);
    }
    if (quotaPaused) {
      result.paused = true;
      return errorResult(result, 'paused', { error: state.pause?.error ?? 'quota', message: state.pause?.message ?? 'Cloud backup is full.', retryable: false });
    }

    // Pull remaining delta pages when the server reports more rows.
    let hasMore = res.data.hasMore;
    let nextSince = res.data.nextSince;
    let pages = 0;
    let currentSince = since;
    while (hasMore && nextSince && nextSince !== currentSince && pages++ < MAX_PULL_PAGES) {
      if (!isActive()) return result;
      const more = await host.api.sync({ since: nextSince });
      if (!isActive()) return result;
      if (!more.ok) {
        if (more.error === 'sync_budget_exceeded' || more.error === 'cloud_backup_paused') {
          return handleTopLevelFailure(more, now());
        }
        const info = classifyCloudError(more);
        state = mergeFailureMeta(state, more, now());
        commit();
        if (info.kind === 'auth') return errorResult(result, 'unauthorized', info);
        if (info.retryable) return errorResult(result, 'offline', { error: info.error, message: info.message, retryable: true });
        break;
      }
      state = applyServerMeta(state, more.data, now());
      currentSince = nextSince;
      const moreMerged = await mergePulled(state, more.data, now());
      if (!moreMerged.applied) {
        state = moreMerged.state;
        commit();
        return errorResult(result, 'error', {
          error: 'local_storage_failed',
          message: 'Could not save synced builds on this device. Free some space and retry.',
          retryable: false,
        });
      }
      state = { ...moreMerged.state, outbox: state.outbox };
      commit();
      hasMore = more.data.hasMore && more.data.nextSince !== nextSince;
      nextSince = more.data.nextSince;
    }

    if (prepared.length === 0) break;
  }

  state = { ...state, lastSyncedAt: iso() };
  commit();
  return result;
}

// ---------------------------------------------------------------------------
// Auto-backup opt-in + explicit local upload
// ---------------------------------------------------------------------------

export function setAutoBackupChoice(
  host: Pick<CloudSyncHost, 'accountId' | 'state' | 'saveState' | 'now'>,
  choice: 'enabled' | 'local_only',
): CloudSyncState {
  const now = (host.now ?? Date.now)();
  let state = ensureSyncStateForAccount(host.state, host.accountId);
  if (choice === 'enabled') {
    state = {
      ...state,
      autoBackup: 'enabled',
      uploadPromptPending: false,
      autoBackupDecidedAt: new Date(now).toISOString(),
      // Turning automatic backup on uploads ALL local builds (explicit user choice).
      dismissed: {},
      pause: state.pause?.kind === 'quota' ? state.pause : null,
    };
  } else {
    state = {
      ...state,
      autoBackup: 'local_only',
      uploadPromptPending: false,
      autoBackupDecidedAt: new Date(now).toISOString(),
    };
  }
  host.saveState(state);
  return state;
}

/**
 * Marks the legacy upload prompt as "not now" (device-local only) and closes the prompt.
 * Kept for compatibility; new UI uses the one-time auto-backup choice.
 */
export function dismissUploadPrompt(host: Pick<CloudSyncHost, 'accountId' | 'state' | 'saveState' | 'readBuilds'>): CloudSyncState {
  let state = ensureSyncStateForAccount(host.state, host.accountId);
  const candidates = getUploadCandidates(state, host.readBuilds());
  const dismissed = { ...state.dismissed };
  for (const candidate of candidates) dismissed[candidate.id] = true;
  state = { ...state, autoBackup: 'local_only', uploadPromptPending: false, dismissed };
  host.saveState(state);
  return state;
}

function generateLocalBuildId(existing: Set<string>): string {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const id = `build_${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-3)}`;
    if (!existing.has(id) && isCloudBuildId(id)) return id;
  }
  return `build_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.slice(0, 64);
}

export interface CloudUploadResult {
  state: CloudSyncState;
  status: 'ok' | 'offline' | 'unauthorized' | 'error' | 'paused';
  uploaded: { id: string; title: string; version: number }[];
  skipped: { id: string; title: string; reason: string; message: string }[];
  conflicts: number;
  error?: CloudSyncErrorInfo;
}

/**
 * Explicitly turns automatic backup on (ALL local builds upload) and enqueues + sends the
 * requested local builds (default: every build not yet in the cloud) through the outbox.
 */
export async function uploadLocalBuildsToCloud(
  host: CloudSyncHost,
  ids?: readonly string[],
): Promise<CloudUploadResult> {
  const now = host.now ?? Date.now;
  const limits = resolveLimits(host.state.limits ?? host.limits);
  let state = ensureSyncStateForAccount(host.state, host.accountId);
  const result: CloudUploadResult = { state, status: 'ok', uploaded: [], skipped: [], conflicts: 0 };
  const iso = () => new Date(now()).toISOString();

  if (!isPauseActive(state.pause, now())) state = { ...state, pause: null };
  state = {
    ...state,
    autoBackup: 'enabled',
    uploadPromptPending: false,
    dismissed: {},
    autoBackupDecidedAt: state.autoBackupDecidedAt ?? iso(),
  };

  const localBuilds = host.readBuilds();
  const wanted = ids ? new Set(ids) : null;
  const targets = localBuilds.filter((build) => {
    if (wanted && !wanted.has(build.id)) return false;
    if (state.conflicts[build.id]) return false;
    const meta = state.builds[build.id];
    if (meta && !meta.deleted && meta.hash === hashBuild(build)) return false;
    return true;
  });
  const failedBefore = new Set(Object.keys(state.failed));
  for (const build of targets) {
    const validation = validateBuildForCloud(build, limits);
    const title = validation.title || normalizeCloudTitle(build.name) || 'Untitled build';
    if (!validation.ok) {
      const message = validation.message ?? 'This build can’t be uploaded.';
      state = withFailure(state, build.id, {
        error: validation.kind === 'oversized' ? 'build_too_large' : 'invalid_build',
        message,
        kind: validation.kind === 'oversized' ? 'oversized' : 'invalid',
        hash: hashBuild(build),
        title,
        at: iso(),
      });
      result.skipped.push({ id: build.id, title, reason: validation.kind ?? 'invalid', message });
      continue;
    }
    if (state.outbox.some((entry) => entry.buildId === build.id && entry.op === 'put')) continue;
    const meta = state.builds[build.id];
    const enq = enqueueExplicitMutation(state, {
      op: 'put',
      buildId: build.id,
      baseVersion: meta && !meta.deleted ? meta.version : null,
      title,
      hash: hashBuild(build),
    }, now());
    state = enq.state;
  }
  host.saveState(state);
  const run = await runCloudSync({ ...host, state });
  state = run.state;
  result.state = state;
  result.conflicts = run.conflicts;
  if (run.status === 'ok') result.status = 'ok';
  else if (run.status === 'unauthorized') result.status = 'unauthorized';
  else if (run.status === 'paused') result.status = 'paused';
  else if (run.status === 'offline') result.status = 'offline';
  else result.status = 'error';
  if (run.error) result.error = run.error;

  const reported = new Set(result.skipped.map((item) => item.id));
  for (const build of targets) {
    const validation = validateBuildForCloud(build, limits);
    const title = validation.title || normalizeCloudTitle(build.name) || 'Untitled build';
    if (reported.has(build.id)) continue;
    const entry = state.builds[build.id];
    const failure = state.failed[build.id];
    if (entry && !entry.deleted && entry.hash === hashBuild(build) && !failure) {
      result.uploaded.push({ id: build.id, title, version: entry.version });
    } else if (failure && (!failedBefore.has(build.id) || !result.skipped.some((s) => s.id === build.id))) {
      if (!result.skipped.some((s) => s.id === build.id)) {
        result.skipped.push({ id: build.id, title, reason: failure.error, message: failure.message });
      }
    } else if (state.conflicts[build.id] && !result.skipped.some((s) => s.id === build.id)) {
      result.skipped.push({
        id: build.id,
        title,
        reason: 'conflict',
        message: 'A different cloud build already uses this id — resolve the conflict.',
      });
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Conflict resolution
// ---------------------------------------------------------------------------

export type ConflictResolution = 'keep_local' | 'use_server' | 'duplicate_local';

export interface CloudConflictResult {
  state: CloudSyncState;
  status: 'ok' | 'conflict' | 'offline' | 'unauthorized' | 'error';
  message?: string;
  error?: CloudSyncErrorInfo;
  conflict?: CloudConflict;
}

/**
 * Resolves one conflict explicitly:
 * - use_server: replace local with the server copy (or remove local if server tombstone).
 * - keep_local: overwrite the server with local using its current version, or if the server
 *   deleted the id, keep local content under a fresh id. If local was deleted, delete remote.
 * - duplicate_local: keep the server copy under the original id and save local content as a
 *   new local build (which then uploads as a new cloud build).
 */
export async function resolveCloudConflict(
  host: CloudSyncHost,
  id: string,
  resolution: ConflictResolution,
): Promise<CloudConflictResult> {
  const now = host.now ?? Date.now;
  const isActive = () => (host.isActive ? host.isActive() : true);
  let state = ensureSyncStateForAccount(host.state, host.accountId);
  const commit = () => host.saveState(state);
  const iso = () => new Date(now()).toISOString();
  const conflict = state.conflicts[id];
  if (!conflict) {
    return { state, status: 'ok', message: 'That conflict was already resolved.' };
  }
  const local = host.readBuilds().find((build) => build.id === id) ?? null;
  const server = conflict.server;

  if (resolution === 'use_server') {
    const mutations: LocalBuildMutation[] = [];
    if (server.deletedAt) {
      if (local) mutations.push({ type: 'remove', id });
      if (mutations.length > 0 && !(await host.applyMutations(mutations))) {
        return { state, status: 'error', message: 'Could not save synced builds on this device. Free some space and retry.' };
      }
      state = withBuildEntry(state, id, { version: server.version, hash: '', serverUpdatedAt: server.updatedAt, deleted: true, title: server.title });
    } else {
      const serverBuild = cloudItemToBuild(server);
      if (!serverBuild) {
        return { state, status: 'error', message: 'The cloud copy could not be read on this device.' };
      }
      const appliedBuild = stampAppliedBuild(serverBuild, now());
      if (!(await host.applyMutations([{ type: 'upsert', build: appliedBuild }]))) {
        return { state, status: 'error', message: 'Could not save synced builds on this device. Free some space and retry.' };
      }
      state = withBuildEntry(state, id, { version: server.version, hash: hashBuild(appliedBuild), serverUpdatedAt: server.updatedAt, deleted: false, title: server.title });
    }
    state = clearIdFlags(state, id);
    commit();
    return { state, status: 'ok' };
  }

  if (resolution === 'duplicate_local') {
    if (!local) {
      return { state, status: 'error', message: 'There is no local build to duplicate.' };
    }
    const existingIds = new Set(host.readBuilds().map((build) => build.id));
    existingIds.add(id);
    const newId = generateLocalBuildId(existingIds);
    const timestamp = iso();
    const copy: Build = { ...local, id: newId, createdAt: timestamp, updatedAt: timestamp };
    const mutations: LocalBuildMutation[] = [{ type: 'upsert', build: copy }];
    if (server.deletedAt) {
      mutations.push({ type: 'remove', id });
      state = withBuildEntry(state, id, { version: server.version, hash: '', serverUpdatedAt: server.updatedAt, deleted: true, title: server.title });
    } else {
      const serverBuild = cloudItemToBuild(server);
      if (!serverBuild) return { state, status: 'error', message: 'The cloud copy could not be read on this device.' };
      const appliedBuild = stampAppliedBuild(serverBuild, now());
      mutations.push({ type: 'upsert', build: appliedBuild });
      state = withBuildEntry(state, id, { version: server.version, hash: hashBuild(appliedBuild), serverUpdatedAt: server.updatedAt, deleted: false, title: server.title });
    }
    if (!(await host.applyMutations(mutations))) {
      return { state, status: 'error', message: 'Could not save synced builds on this device. Free some space and retry.' };
    }
    state = clearIdFlags(state, id);
    commit();
    return { state, status: 'ok', message: 'Local copy saved as a new build; the server copy is now in place.' };
  }

  // keep_local
  if (!local) {
    // Local build was deleted; keeping local means deleting the remote copy.
    if (server.deletedAt) {
      state = clearIdFlags(withBuildEntry(state, id, { version: server.version, hash: '', serverUpdatedAt: server.updatedAt, deleted: true, title: server.title }), id);
      commit();
      return { state, status: 'ok' };
    }
    if (!isActive()) return { state, status: 'ok' };
    const mutation: BackupSyncMutation = {
      clientMutationId: makeClientMutationId(now()),
      op: 'delete',
      buildId: id,
      baseVersion: server.version,
    };
    const res = await host.api.sync({ since: state.cursor, mutations: [mutation] });
    if (!isActive()) return { state, status: 'ok' };
    if (!res.ok) {
      state = mergeFailureMeta(state, res, now());
      const info = classifyCloudError(res);
      commit();
      return {
        state,
        status: info.kind === 'auth' ? 'unauthorized' : info.retryable ? 'offline' : 'error',
        error: { error: info.error, message: info.message, retryable: info.retryable },
      };
    }
    state = applyServerMeta(state, res.data, now());
    const r = res.data.results[0];
    if (r?.ok) {
      const item = r.item;
      state = withBuildEntry(state, id, { version: item?.version ?? server.version + 1, hash: '', serverUpdatedAt: item?.updatedAt ?? iso(), deleted: true, title: item?.title ?? server.title });
      state = clearIdFlags(state, id);
      commit();
      return { state, status: 'ok' };
    }
    if (r?.status === 409 && r.server) {
      const updated: CloudConflict = {
        ...conflict,
        local: null,
        server: r.server,
        reason: r.server.deletedAt ? conflict.reason : 'delete_conflict',
        detectedAt: iso(),
      };
      if (r.server.deletedAt) {
        state = clearIdFlags(withBuildEntry(state, id, { version: r.server.version, hash: '', serverUpdatedAt: r.server.updatedAt, deleted: true, title: r.server.title }), id);
        commit();
        return { state, status: 'ok' };
      }
      state = withConflict(state, updated);
      commit();
      return { state, status: 'conflict', conflict: updated, message: 'The cloud copy changed again — review and choose again.' };
    }
    if (r && (r.status === 404 || r.error === 'build_not_found')) {
      state = clearIdFlags(withoutBuildEntry(state, id), id);
      commit();
      return { state, status: 'ok' };
    }
    if (r && (r.status === 429 || r.status === 503 || r.status >= 500)) {
      const pause = pauseFromFailure({ ok: false, error: r.error ?? `http_${r.status}`, status: r.status, message: r.message }, now());
      if (pause) state = { ...state, pause };
      commit();
      return { state, status: 'offline', error: { error: r.error ?? 'http_error', message: r.message || 'Cloud sync is temporarily unavailable — retry in a moment.', retryable: true } };
    }
    const info = describeAccountError({ ok: false, error: r?.error ?? 'delete_failed', status: r?.status, message: r?.message });
    return { state, status: 'error', error: { error: r?.error ?? 'delete_failed', message: info, retryable: false } };
  }

  // Local build exists; keeping it.
  if (server.deletedAt) {
    // Server copy was deleted: keep local content under a fresh id (cloud deletions restore via Trash).
    const existingIds = new Set(host.readBuilds().map((build) => build.id));
    existingIds.add(id);
    const newId = generateLocalBuildId(existingIds);
    const timestamp = iso();
    const copy: Build = { ...local, id: newId, createdAt: timestamp, updatedAt: timestamp };
    if (!(await host.applyMutations([{ type: 'upsert', build: copy }, { type: 'remove', id }]))) {
      return { state, status: 'error', message: 'Could not save synced builds on this device. Free some space and retry.' };
    }
    state = withBuildEntry(state, id, { version: server.version, hash: '', serverUpdatedAt: server.updatedAt, deleted: true, title: server.title });
    state = clearIdFlags(state, id);
    commit();
    return { state, status: 'ok', message: 'Local build kept as a new build; it will upload under a new id.' };
  }

  const validation = validateBuildForCloud(local, resolveLimits(state.limits ?? host.limits));
  if (!validation.ok) {
    const message = validation.message ?? 'This build can’t be uploaded.';
    return { state, status: 'error', error: { error: 'build_too_large', message, retryable: false } };
  }
  if (!isActive()) return { state, status: 'ok' };
  const hash = hashBuild(local);
  const mutation: BackupSyncMutation = {
    clientMutationId: makeClientMutationId(now()),
    op: 'put',
    buildId: id,
    title: validation.title || 'Untitled build',
    build: local,
    meta: {},
    baseVersion: server.version,
  };
  const res = await host.api.sync({ since: state.cursor, mutations: [mutation] });
  if (!isActive()) return { state, status: 'ok' };
  if (!res.ok) {
    state = mergeFailureMeta(state, res, now());
    const info = classifyCloudError(res);
    commit();
    return {
      state,
      status: info.kind === 'auth' ? 'unauthorized' : info.retryable ? 'offline' : 'error',
      error: { error: info.error, message: info.message, retryable: info.retryable },
    };
  }
  state = applyServerMeta(state, res.data, now());
  const r = res.data.results[0];
  if (r?.ok) {
    const item = r.item;
    state = withBuildEntry(state, id, {
      version: item?.version ?? server.version + 1,
      hash,
      serverUpdatedAt: item?.updatedAt ?? iso(),
      deleted: false,
      title: item?.title ?? validation.title,
    });
    state = clearIdFlags(state, id);
    commit();
    return { state, status: 'ok' };
  }
  if (r?.status === 409 && r.server) {
    const updated: CloudConflict = {
      ...conflict,
      local,
      server: r.server,
      reason: r.server.deletedAt ? 'remote_deleted' : 'both_changed',
      detectedAt: iso(),
    };
    state = withConflict(state, updated);
    commit();
    return { state, status: 'conflict', conflict: updated, message: 'The cloud copy changed again — review and choose again.' };
  }
  if (r && (r.status >= 500 || r.status === 429 || r.status === 503)) {
    commit();
    return { state, status: 'offline', error: { error: r.error ?? 'http_error', message: r.message || 'Cloud sync is temporarily unavailable — retry in a moment.', retryable: true } };
  }
  const message = r?.message || describeAccountError({
    ok: false,
    error: r?.error ?? 'sync_failed',
    status: r?.status,
    ...(r?.scope ? { scope: r.scope } : {}),
    limits: state.limits ?? undefined,
  });
  commit();
  return { state, status: 'error', error: { error: r?.error ?? 'sync_failed', message, retryable: false } };
}

/** Exported for tests that want to assert the routed API surface. */
export type CloudSyncApiShape = ReturnType<typeof createCloudSyncApi>;

/**
 * Dedicated IndexedDB storage for the user's saved-build library and rolling snapshots.
 *
 * Databases:
 * - `siralim-atlas-data` (version 1): `builds` (per-build records keyed by build id) and
 *   `meta` (`order` string[] + `migration` marker). A legacy `snapshots` store (pre-v4.8) is
 *   read once, migrated to the separate snapshots DB and cleared.
 * - `siralim-atlas-snapshots` (version 1): `snapshots` (rolling local build snapshots, newest 3
 *   kept, keyed by snapshot id). Separate so builds-DB corruption/eviction cannot take snapshots.
 * - Regenerable `siralim-atlas-cache` lives in idbStore.ts and is never touched by clears here.
 *
 * Builds are USER DATA: callers must fall back to the existing localStorage backend (never
 * memory-only) when IndexedDB is unavailable/blocked and must not overwrite corrupt DB data.
 */
import type { Build } from './types';

export const BUILDS_DB_NAME = 'siralim-atlas-data';
export const BUILDS_DB_VERSION = 1;
export const BUILDS_DB_BUILDS_STORE = 'builds';
export const BUILDS_DB_META_STORE = 'meta';
/** Legacy snapshots store name kept for migration/back-compat tests. */
export const BUILDS_DB_SNAPSHOTS_STORE = 'snapshots';
export const BUILDS_DB_ORDER_KEY = 'order';
export const BUILDS_DB_MIGRATION_KEY = 'migration';

export const SNAPSHOTS_DB_NAME = 'siralim-atlas-snapshots';
export const SNAPSHOTS_DB_VERSION = 1;
export const SNAPSHOTS_DB_STORE = 'snapshots';

export type BuildsDbMarkerState = 'migrating' | 'ready';
export type BuildsDbMarkerSource = 'fresh' | 'legacy' | 'restore';

export interface BuildsDbMarker {
  version: 1;
  state: BuildsDbMarkerState;
  source: BuildsDbMarkerSource;
  at: number;
  count?: number;
}

export interface BuildsDbRecord {
  id: string;
  value: unknown;
}

/** Raw snapshot of the stores needed for hydration/migration/verification. */
export interface BuildsDbRawSnapshot {
  /** Value of meta.migration (undefined when missing). */
  marker: unknown;
  /** Value of meta.order (undefined when missing). */
  order: unknown;
  /** All records from the builds store (sorted by id for determinism). */
  records: BuildsDbRecord[];
}

export interface BuildsDbWriteBatch {
  /** Builds to insert/replace (keyed by id). */
  puts?: ReadonlyArray<{ id: string; build: Build }>;
  /** Build ids to remove. */
  deletes?: readonly string[];
  /** Display order array written to meta.order. */
  order?: readonly string[];
  /** Migration/marker state written to meta.migration. */
  marker?: BuildsDbMarker;
  /** Clear the builds store before applying puts/deletes in the SAME transaction. */
  clearBuilds?: boolean;
}

export interface BuildsDbStats {
  count: number;
  bytes: number;
  ids: string[];
}

/** Rolling snapshot limit kept in the snapshots DB `snapshots` store. */
export const BUILDS_SNAPSHOT_LIMIT = 3;
/** Automatic boot snapshot interval (churn guard): at most one auto snapshot per hour. */
export const SNAPSHOT_AUTO_INTERVAL_MS = 60 * 60 * 1000;

export const BUILDS_SNAPSHOT_REASONS = [
  'auto', 'before-import', 'before-delete-builds', 'before-delete', 'before-restore',
] as const;
export type BuildsSnapshotReason = (typeof BUILDS_SNAPSHOT_REASONS)[number];

export interface BuildsSnapshot {
  version: 1;
  id: string;
  /** Epoch ms when the snapshot was captured. */
  createdAt: number;
  reason: BuildsSnapshotReason;
  /** Human-readable capture reason shown in Settings. */
  label: string;
  builds: Build[];
}

const SNAPSHOT_REASON_LABELS: Readonly<Record<BuildsSnapshotReason, string>> = {
  auto: 'Automatic',
  'before-import': 'Before import',
  'before-delete-builds': 'Before delete builds',
  'before-delete': 'Before delete',
  'before-restore': 'Before restore',
};

export function snapshotReasonLabel(reason: BuildsSnapshotReason): string {
  return SNAPSHOT_REASON_LABELS[reason] ?? reason;
}

/** Low-level backend contract (real IndexedDB + in-memory fake for tests). */
export interface BuildsIdbBackend {
  readonly kind: 'indexeddb' | 'memory';
  open(): Promise<void>;
  readRaw(): Promise<BuildsDbRawSnapshot>;
  /** One atomic readwrite transaction across builds + meta. */
  writeBatch(batch: BuildsDbWriteBatch): Promise<void>;
  /** Raw records from the snapshots store (validated/ordered by the snapshot helpers). */
  readSnapshots(): Promise<unknown[]>;
  /** Atomically replace every record in the snapshots store (keyed by record id). */
  writeSnapshots(records: readonly BuildsSnapshot[]): Promise<void>;
  /** Upsert snapshot records without clearing existing snapshots (verify-before-prune). */
  putSnapshots?(records: readonly BuildsSnapshot[]): Promise<void>;
  /** Delete only the given snapshot ids (pruning). */
  deleteSnapshots?(ids: readonly string[]): Promise<void>;
  /** Ask in-flight readwrite transactions to commit early where supported (visibility hidden). */
  commitActiveTransactions?(): void;
  /** Clears builds + meta (used for migration rollback); snapshots are preserved. */
  clearBuildsAndMeta(): Promise<void>;
  /** Clears builds + meta + snapshots (explicit Delete everything). */
  clearAll(): Promise<void>;
  close?(): void;
}

export function makeBuildsDbMarker(
  state: BuildsDbMarkerState,
  source: BuildsDbMarkerSource,
  count?: number,
  at: number = Date.now(),
): BuildsDbMarker {
  const marker: BuildsDbMarker = { version: 1, state, source, at };
  if (typeof count === 'number') marker.count = count;
  return marker;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isBuildsDbMarker(value: unknown): value is BuildsDbMarker {
  if (!isRecord(value)) return false;
  if (value.version !== 1) return false;
  if (value.state !== 'migrating' && value.state !== 'ready') return false;
  if (value.source !== 'fresh' && value.source !== 'legacy' && value.source !== 'restore') return false;
  if (typeof value.at !== 'number' || !Number.isFinite(value.at)) return false;
  if (value.count !== undefined && (typeof value.count !== 'number' || !Number.isFinite(value.count))) return false;
  return true;
}

function isStoredBuildRecord(key: unknown, value: unknown): value is Build {
  if (typeof key !== 'string' || !key) return false;
  if (!isRecord(value)) return false;
  if (value.id !== key) return false;
  if (!Array.isArray(value.party)) return false;
  return true;
}

export type ParsedBuildsDb =
  | { status: 'empty' }
  | { status: 'ready'; marker: BuildsDbMarker; builds: Build[]; ids: string[] }
  | { status: 'migrating'; marker: BuildsDbMarker }
  | { status: 'corrupt'; issue: string; rawJson: string };

export function serializeBuildsDbRawForBackup(raw: BuildsDbRawSnapshot): string {
  return JSON.stringify({
    format: 'siralim-atlas-data-corrupt-backup',
    capturedAt: new Date().toISOString(),
    marker: raw.marker === undefined ? null : raw.marker,
    order: raw.order === undefined ? null : raw.order,
    records: raw.records,
  });
}

/** Interpret the raw stores without modifying anything. Never silently drops inconsistent data. */
export function parseBuildsDbRaw(raw: BuildsDbRawSnapshot): ParsedBuildsDb {
  const corrupt = (issue: string): ParsedBuildsDb => ({
    status: 'corrupt',
    issue,
    rawJson: serializeBuildsDbRawForBackup(raw),
  });

  const markerMissing = raw.marker === undefined || raw.marker === null;
  if (markerMissing) {
    const orderEmpty = raw.order === undefined || raw.order === null
      || (Array.isArray(raw.order) && raw.order.length === 0);
    if (raw.records.length === 0 && orderEmpty) return { status: 'empty' };
    return corrupt('Saved builds database has data without an initialization marker.');
  }
  if (!isBuildsDbMarker(raw.marker)) return corrupt('Saved builds database marker is invalid.');
  const marker = raw.marker;
  if (marker.state === 'migrating') return { status: 'migrating', marker };

  const order = raw.order;
  if (!Array.isArray(order)) return corrupt('Saved builds database order is missing or invalid.');
  const seen = new Set<string>();
  for (const id of order) {
    if (typeof id !== 'string' || !id) return corrupt('Saved builds database order contains an invalid id.');
    if (seen.has(id)) return corrupt('Saved builds database order contains duplicate ids.');
    seen.add(id);
  }
  const records = raw.records;
  const byId = new Map<string, Build>();
  for (const record of records) {
    if (!record || typeof record.id !== 'string' || !record.id) {
      return corrupt('Saved builds database contains a record with an invalid key.');
    }
    if (byId.has(record.id)) return corrupt('Saved builds database contains duplicate record keys.');
    if (!isStoredBuildRecord(record.id, record.value)) {
      return corrupt(`Saved builds database record "${record.id}" is unreadable.`);
    }
    byId.set(record.id, record.value);
  }
  if (byId.size !== order.length) {
    return corrupt('Saved builds database records and order list do not match.');
  }
  for (const id of order) {
    if (!byId.has(id)) return corrupt('Saved builds database order references a missing build.');
  }
  const builds = order.map((id) => byId.get(id)!);
  return { status: 'ready', marker, builds, ids: [...order] };
}

/** Verify that a raw DB snapshot contains exactly the expected builds, ids, order and marker state. */
export function verifyBuildsDbContent(
  raw: BuildsDbRawSnapshot,
  expectedBuilds: readonly Build[],
  expectedOrder: readonly string[],
  expectedMarker?: Pick<BuildsDbMarker, 'state' | 'source'>,
): { ok: true } | { ok: false; issue: string } {
  if (!Array.isArray(raw.order)) return { ok: false, issue: 'order is missing' };
  if (raw.order.length !== expectedOrder.length) return { ok: false, issue: 'order length mismatch' };
  for (let i = 0; i < expectedOrder.length; i += 1) {
    if (raw.order[i] !== expectedOrder[i]) return { ok: false, issue: `order mismatch at ${i}` };
  }
  if (expectedMarker) {
    if (!isBuildsDbMarker(raw.marker)) return { ok: false, issue: 'marker missing or invalid' };
    if (raw.marker.state !== expectedMarker.state || raw.marker.source !== expectedMarker.source) {
      return { ok: false, issue: 'marker state mismatch' };
    }
  }
  if (raw.records.length !== expectedBuilds.length) return { ok: false, issue: 'record count mismatch' };
  const byId = new Map<string, unknown>();
  for (const record of raw.records) {
    if (!record || typeof record.id !== 'string') return { ok: false, issue: 'invalid record key' };
    byId.set(record.id, record.value);
  }
  for (const build of expectedBuilds) {
    if (!byId.has(build.id)) return { ok: false, issue: `missing build ${build.id}` };
    let storedJson: string;
    let expectedJson: string;
    try {
      storedJson = JSON.stringify(byId.get(build.id));
      expectedJson = JSON.stringify(build);
    } catch {
      return { ok: false, issue: `unserializable build ${build.id}` };
    }
    if (storedJson !== expectedJson) return { ok: false, issue: `content mismatch for ${build.id}` };
  }
  return { ok: true };
}

/* --------------------------------------------------------------------------
   Rolling build snapshots
   -------------------------------------------------------------------------- */

function isSnapshotReason(value: unknown): value is BuildsSnapshotReason {
  return typeof value === 'string' && (BUILDS_SNAPSHOT_REASONS as readonly string[]).includes(value);
}

function isSnapshotBuild(value: unknown): value is Build {
  if (!isRecord(value)) return false;
  if (typeof value.id !== 'string' || !value.id) return false;
  if (!Array.isArray(value.party)) return false;
  return true;
}

/** Validate one stored snapshot record (version, metadata, build shapes and unique ids). */
export function isBuildsSnapshot(value: unknown): value is BuildsSnapshot {
  if (!isRecord(value)) return false;
  if (value.version !== 1) return false;
  if (typeof value.id !== 'string' || !value.id) return false;
  if (typeof value.createdAt !== 'number' || !Number.isFinite(value.createdAt)) return false;
  if (!isSnapshotReason(value.reason)) return false;
  if (typeof value.label !== 'string') return false;
  if (!Array.isArray(value.builds)) return false;
  const seen = new Set<string>();
  for (const item of value.builds) {
    if (!isSnapshotBuild(item)) return false;
    if (seen.has(item.id)) return false;
    seen.add(item.id);
  }
  return true;
}

function sortSnapshotsNewestFirst(snapshots: readonly BuildsSnapshot[]): BuildsSnapshot[] {
  return [...snapshots].sort((a, b) => (b.createdAt - a.createdAt) || b.id.localeCompare(a.id));
}

/** Keep only valid snapshot records, newest first (invalid/duplicate records are skipped). */
export function parseBuildsSnapshots(records: readonly unknown[]): BuildsSnapshot[] {
  const byId = new Map<string, BuildsSnapshot>();
  for (const record of records) {
    if (!isBuildsSnapshot(record)) continue;
    if (byId.has(record.id)) continue;
    byId.set(record.id, record);
  }
  return sortSnapshotsNewestFirst([...byId.values()]);
}

/** Keep the newest `limit` snapshots (default 3), sorted newest first. */
export function pruneBuildsSnapshots(
  snapshots: readonly BuildsSnapshot[],
  limit: number = BUILDS_SNAPSHOT_LIMIT,
): BuildsSnapshot[] {
  const effective = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : BUILDS_SNAPSHOT_LIMIT;
  if (effective === 0) return [];
  return sortSnapshotsNewestFirst(snapshots).slice(0, effective);
}

/** Verify that raw snapshots-store records contain exactly the expected snapshot set/order/content. */
export function verifyBuildsSnapshots(
  records: readonly unknown[],
  expected: readonly BuildsSnapshot[],
): { ok: true } | { ok: false; issue: string } {
  const expectedSorted = sortSnapshotsNewestFirst(expected);
  if (records.length !== expectedSorted.length) return { ok: false, issue: 'snapshot count mismatch' };
  const parsed = parseBuildsSnapshots(records);
  if (parsed.length !== expectedSorted.length) return { ok: false, issue: 'invalid or duplicate snapshot record' };
  for (let i = 0; i < expectedSorted.length; i += 1) {
    const got = parsed[i];
    const want = expectedSorted[i];
    if (got.id !== want.id) return { ok: false, issue: `snapshot id mismatch at ${i}` };
    if (got.createdAt !== want.createdAt) return { ok: false, issue: `snapshot createdAt mismatch for ${got.id}` };
    if (got.reason !== want.reason) return { ok: false, issue: `snapshot reason mismatch for ${got.id}` };
    if (got.label !== want.label) return { ok: false, issue: `snapshot label mismatch for ${got.id}` };
    let gotJson: string;
    let wantJson: string;
    try {
      gotJson = JSON.stringify(got.builds);
      wantJson = JSON.stringify(want.builds);
    } catch {
      return { ok: false, issue: `unserializable snapshot ${got.id}` };
    }
    if (gotJson !== wantJson) return { ok: false, issue: `snapshot builds mismatch for ${got.id}` };
  }
  return { ok: true };
}

function cloneSnapshotBuilds(builds: readonly Build[]): Build[] {
  try {
    const cloned = JSON.parse(JSON.stringify(builds)) as Build[];
    return Array.isArray(cloned) ? cloned : builds.slice();
  } catch {
    return builds.slice();
  }
}

/** Deep-copy the builds out of a snapshot for restoring into the live library. */
export function restoreBuildsSnapshot(snapshot: BuildsSnapshot): Build[] {
  return cloneSnapshotBuilds(Array.isArray(snapshot.builds) ? snapshot.builds : []);
}

/** Rough binary size estimate of one snapshot payload (for compact Settings notes). */
export function estimateBuildsSnapshotBytes(snapshot: BuildsSnapshot): number {
  try {
    return (snapshot.id.length + snapshot.label.length + JSON.stringify(snapshot.builds).length) * 2;
  } catch {
    return 0;
  }
}

/** True when two build libraries have identical order and serialized content. */
export function snapshotBuildsEqual(a: readonly Build[], b: readonly Build[]): boolean {
  if (a.length !== b.length) return false;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

/**
 * Auto-snapshot policy: non-empty library that differs from the newest snapshot, and either
 * no snapshot exists or the newest one is at least `intervalMs` old. Bounds snapshot churn.
 */
export function shouldCreateAutoSnapshot(
  builds: readonly Build[],
  snapshots: readonly BuildsSnapshot[],
  now: number = Date.now(),
  intervalMs: number = SNAPSHOT_AUTO_INTERVAL_MS,
): boolean {
  if (!Array.isArray(builds) || builds.length === 0) return false;
  const newest = parseBuildsSnapshots(snapshots)[0];
  if (!newest) return true;
  if (snapshotBuildsEqual(builds, newest.builds)) return false;
  const interval = Number.isFinite(intervalMs) && intervalMs >= 0 ? intervalMs : SNAPSHOT_AUTO_INTERVAL_MS;
  const elapsed = now - newest.createdAt;
  if (!Number.isFinite(elapsed)) return true;
  return elapsed >= interval;
}

const snapshotMutationQueues = new WeakMap<BuildsIdbBackend, Promise<void>>();

/** Serialize read-modify-write snapshot mutations per backend so pruning never races. */
function enqueueSnapshotMutation<T>(backend: BuildsIdbBackend, task: () => Promise<T>): Promise<T> {
  const previous = snapshotMutationQueues.get(backend) ?? Promise.resolve();
  const run = previous.then(task, task);
  const tail = run.then(() => undefined, () => undefined);
  snapshotMutationQueues.set(backend, tail);
  void tail.finally(() => {
    if (snapshotMutationQueues.get(backend) === tail) snapshotMutationQueues.delete(backend);
  });
  return run;
}

function makeSnapshotId(createdAt: number, existing: Set<string>): string {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const suffix = Math.random().toString(36).slice(2, 8) || String(attempt + 1);
    const id = `snap_${createdAt.toString(36)}_${suffix}`;
    if (!existing.has(id)) return id;
  }
  return `snap_${createdAt.toString(36)}_${Date.now().toString(36)}`;
}

export interface CreateBuildsSnapshotInput {
  builds: readonly Build[];
  reason: BuildsSnapshotReason;
  label?: string;
  now?: number;
  id?: string;
  limit?: number;
}

/** Verify one snapshot record is present in readback storage with exact metadata/builds. */
export function verifyBuildsSnapshotRecord(
  records: readonly unknown[],
  expected: BuildsSnapshot,
): { ok: true } | { ok: false; issue: string } {
  const found = records.find((record) => {
    if (!record || typeof record !== 'object') return false;
    return (record as { id?: unknown }).id === expected.id;
  });
  if (!found) return { ok: false, issue: 'snapshot record missing' };
  return verifyBuildsSnapshots([found], [expected]);
}

/**
 * Capture a snapshot of `builds` (deep-cloned), verify the newly written record BEFORE
 * pruning/replacing the existing snapshot set, then prune to the newest 3 and verify.
 * Explicit safety snapshots may record an empty library (e.g. before restoring a snapshot);
 * the automatic boot policy skips empty libraries separately. Returns null on backend failure.
 */
export async function createBuildsSnapshot(
  backend: BuildsIdbBackend,
  input: CreateBuildsSnapshotInput,
): Promise<BuildsSnapshot | null> {
  if (!backend || !input || !Array.isArray(input.builds)) return null;
  const createdAt = typeof input.now === 'number' && Number.isFinite(input.now) ? input.now : Date.now();
  const builds = cloneSnapshotBuilds(input.builds);
  const reason: BuildsSnapshotReason = isSnapshotReason(input.reason) ? input.reason : 'auto';
  const label = typeof input.label === 'string' && input.label.trim()
    ? input.label.trim()
    : snapshotReasonLabel(reason);
  const limit = typeof input.limit === 'number' && Number.isFinite(input.limit)
    ? Math.max(1, Math.floor(input.limit))
    : BUILDS_SNAPSHOT_LIMIT;
  try {
    await backend.open();
    return await enqueueSnapshotMutation(backend, async () => {
      let existingRaw: unknown[] = [];
      try { existingRaw = await backend.readSnapshots(); } catch { existingRaw = []; }
      const existing = parseBuildsSnapshots(existingRaw).filter((snap) => snap.id !== input.id);
      let id: string;
      if (typeof input.id === 'string' && input.id) {
        id = input.id;
      } else {
        id = makeSnapshotId(createdAt, new Set(existing.map((snap) => snap.id)));
      }
      const record: BuildsSnapshot = { version: 1, id, createdAt, reason, label, builds };
      const next = pruneBuildsSnapshots([record, ...existing], limit);

      if (typeof backend.putSnapshots === 'function') {
        // Phase 1: write ONLY the new record and verify it before touching existing snapshots.
        await backend.putSnapshots([record]);
        const writtenNew = await backend.readSnapshots();
        const newVerified = verifyBuildsSnapshotRecord(writtenNew, record);
        if (!newVerified.ok) return null;

        // Phase 2: prune only records that fall outside the newest-limit set.
        const nextIds = new Set(next.map((snap) => snap.id));
        const parsedWritten = parseBuildsSnapshots(writtenNew);
        const writtenIsClean = parsedWritten.length === writtenNew.length
          && writtenNew.every((record) => !!record && typeof record === 'object'
            && typeof (record as { id?: unknown }).id === 'string');
        const removeIds = parsedWritten
          .map((snap) => snap.id)
          .filter((snapId) => !nextIds.has(snapId));
        if (!writtenIsClean) {
          // New record was verified above; replace legacy/invalid leftover records with the clean set.
          await backend.writeSnapshots(next);
        } else if (removeIds.length > 0) {
          if (typeof backend.deleteSnapshots === 'function') {
            await backend.deleteSnapshots(removeIds);
          } else {
            await backend.writeSnapshots(next);
          }
        }
        const finalRaw = await backend.readSnapshots();
        const finalVerified = verifyBuildsSnapshots(finalRaw, next);
        if (!finalVerified.ok) return null;
        return next.find((snap) => snap.id === id) ?? null;
      }

      // Legacy/fake backends without put/delete support: verify the whole replacement set.
      await backend.writeSnapshots(next);
      const writtenRaw = await backend.readSnapshots();
      const verified = verifyBuildsSnapshots(writtenRaw, next);
      if (!verified.ok) return null;
      return next.find((snap) => snap.id === id) ?? null;
    });
  } catch {
    return null;
  }
}

/** List snapshots from an explicit or default backend, newest first; never throws. */
export async function listBuildsSnapshots(backendInput?: BuildsIdbBackend | null): Promise<BuildsSnapshot[]> {
  const resolved = backendInput !== undefined
    ? { backend: backendInput, owned: false }
    : defaultBackend();
  const backend = resolved.backend;
  if (!backend) return [];
  try {
    await backend.open();
    return parseBuildsSnapshots(await backend.readSnapshots());
  } catch {
    return [];
  } finally {
    if (resolved.owned) {
      try { backend.close?.(); } catch { /* ignore */ }
    }
  }
}

/**
 * Create an automatic snapshot when the boot policy allows it (see shouldCreateAutoSnapshot).
 * Returns null when skipped or on any failure; never throws.
 */
export async function maybeCreateAutoSnapshot(
  backend: BuildsIdbBackend,
  builds: readonly Build[],
  now: number = Date.now(),
  options: { intervalMs?: number; limit?: number } = {},
): Promise<BuildsSnapshot | null> {
  if (!backend || !Array.isArray(builds) || builds.length === 0) return null;
  try {
    await backend.open();
    const existing = parseBuildsSnapshots(await backend.readSnapshots());
    if (!shouldCreateAutoSnapshot(builds, existing, now, options.intervalMs)) return null;
    return await createBuildsSnapshot(backend, {
      builds,
      reason: 'auto',
      now,
      ...(options.limit !== undefined ? { limit: options.limit } : {}),
    });
  } catch {
    return null;
  }
}

/* --------------------------------------------------------------------------
   Real IndexedDB backend
   -------------------------------------------------------------------------- */

function openDatabase(
  factory: IDBFactory,
  name: string,
  version: number,
  stores: readonly string[],
  label: string,
): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>((resolve, reject) => {
    let settled = false;
    let request: IDBOpenDBRequest;
    try {
      request = factory.open(name, version);
    } catch (err) {
      reject(err);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const store of stores) {
        if (!db.objectStoreNames.contains(store)) db.createObjectStore(store);
      }
    };
    request.onsuccess = () => {
      if (settled) {
        try { request.result.close(); } catch { /* ignore */ }
        return;
      }
      settled = true;
      resolve(request.result);
    };
    request.onerror = () => {
      if (settled) return;
      settled = true;
      reject(request.error ?? new Error(`${label} open failed`));
    };
    request.onblocked = () => {
      if (settled) return;
      settled = true;
      reject(new Error(`${label} open blocked`));
    };
  });
}

/**
 * Open one IndexedDB transaction with `durability: 'strict'` when the engine supports it,
 * falling back to the standard 2-argument transaction call on older engines.
 */
export function openIdbTransactionWithDurability(
  database: Pick<IDBDatabase, 'transaction'>,
  stores: string | string[],
  mode: IDBTransactionMode,
): IDBTransaction {
  try {
    const tx = (database.transaction as unknown as (
      s: string | string[],
      m: IDBTransactionMode,
      o: { durability?: string },
    ) => IDBTransaction)(stores, mode, { durability: 'strict' });
    if (tx) return tx;
  } catch {
    // Older engines may throw on the options argument.
  }
  return database.transaction(stores, mode);
}

function commitTransactionEarly(tx: IDBTransaction): void {
  try {
    const maybe = tx as IDBTransaction & { commit?: () => void };
    if (typeof maybe.commit === 'function') maybe.commit();
  } catch {
    // Transaction already finished or commit unsupported: ignore.
  }
}

export interface LegacySnapshotStoreAdapter {
  readLegacy(): Promise<unknown[]>;
  clearLegacy(): Promise<void>;
}

/**
 * Move legacy snapshots into the separate snapshots backend: merge valid legacy records
 * with any existing snapshots, write + verify first, then clear the legacy store. Idempotent
 * (safe after a crash between write and clear) and non-destructive on verification failure.
 */
export async function migrateLegacySnapshots(
  legacy: LegacySnapshotStoreAdapter,
  snapshotsBackend: Pick<BuildsIdbBackend, 'readSnapshots' | 'writeSnapshots'>,
): Promise<{ migrated: number; cleared: boolean }> {
  let legacyRaw: unknown[];
  try {
    legacyRaw = await legacy.readLegacy();
  } catch {
    return { migrated: 0, cleared: false };
  }
  if (!Array.isArray(legacyRaw) || legacyRaw.length === 0) return { migrated: 0, cleared: false };
  const legacyValid = parseBuildsSnapshots(legacyRaw);
  let current: BuildsSnapshot[];
  try {
    current = parseBuildsSnapshots(await snapshotsBackend.readSnapshots());
  } catch {
    return { migrated: 0, cleared: false };
  }
  const byId = new Map<string, BuildsSnapshot>();
  for (const snap of current) byId.set(snap.id, snap);
  let added = 0;
  for (const snap of legacyValid) {
    if (!byId.has(snap.id)) {
      byId.set(snap.id, snap);
      added += 1;
    }
  }
  const merged = sortSnapshotsNewestFirst([...byId.values()]);
  try {
    await snapshotsBackend.writeSnapshots(merged);
    const readback = await snapshotsBackend.readSnapshots();
    const verified = verifyBuildsSnapshots(readback, merged);
    if (!verified.ok) return { migrated: 0, cleared: false };
  } catch {
    return { migrated: 0, cleared: false };
  }
  try {
    await legacy.clearLegacy();
  } catch {
    return { migrated: added, cleared: false };
  }
  return { migrated: added, cleared: true };
}

/** Real IndexedDB backend. Throws synchronously when no IDBFactory is available. */
export function createIndexedDbBuildsBackend(factory?: IDBFactory | null): BuildsIdbBackend {
  const idb = factory ?? (typeof indexedDB !== 'undefined' ? indexedDB : null);
  if (!idb) throw new Error('IndexedDB is unavailable');
  let buildsDbPromise: Promise<IDBDatabase> | null = null;
  let snapshotsDbPromise: Promise<IDBDatabase> | null = null;
  let migrationPromise: Promise<void> | null = null;
  const activeWriteTransactions = new Set<IDBTransaction>();

  const invalidateBuilds = (database?: IDBDatabase): void => {
    if (buildsDbPromise) buildsDbPromise = null;
    if (database) {
      try { database.onversionchange = null; } catch { /* ignore */ }
      try { database.onclose = null; } catch { /* ignore */ }
      try { database.close(); } catch { /* ignore */ }
    }
  };

  const invalidateSnapshots = (database?: IDBDatabase): void => {
    if (snapshotsDbPromise) snapshotsDbPromise = null;
    if (database) {
      try { database.onversionchange = null; } catch { /* ignore */ }
      try { database.onclose = null; } catch { /* ignore */ }
      try { database.close(); } catch { /* ignore */ }
    }
  };

  const openBuilds = (): Promise<IDBDatabase> => {
    if (!buildsDbPromise) {
      buildsDbPromise = openDatabase(
        idb,
        BUILDS_DB_NAME,
        BUILDS_DB_VERSION,
        [BUILDS_DB_BUILDS_STORE, BUILDS_DB_META_STORE],
        'Saved builds database',
      ).then(
        (database) => {
          database.onversionchange = () => { invalidateBuilds(database); };
          database.onclose = () => { if (buildsDbPromise) buildsDbPromise = null; };
          return database;
        },
        (err) => {
          buildsDbPromise = null;
          throw err;
        },
      );
    }
    return buildsDbPromise;
  };

  const openSnapshots = (): Promise<IDBDatabase> => {
    if (!snapshotsDbPromise) {
      snapshotsDbPromise = openDatabase(
        idb,
        SNAPSHOTS_DB_NAME,
        SNAPSHOTS_DB_VERSION,
        [SNAPSHOTS_DB_STORE],
        'Build snapshots database',
      ).then(
        (database) => {
          database.onversionchange = () => { invalidateSnapshots(database); };
          database.onclose = () => { if (snapshotsDbPromise) snapshotsDbPromise = null; };
          return database;
        },
        (err) => {
          snapshotsDbPromise = null;
          throw err;
        },
      );
    }
    return snapshotsDbPromise;
  };

  const makeTransactionRunner = (
    getDb: () => Promise<IDBDatabase>,
    invalidate: (database?: IDBDatabase) => void,
  ) => async <T>(
    stores: string[],
    mode: IDBTransactionMode,
    run: (tx: IDBTransaction) => T | Promise<T>,
  ): Promise<T> => {
    const database = await getDb();
    return new Promise<T>((resolve, reject) => {
      let settled = false;
      let value: T;
      let tx: IDBTransaction | null = null;
      const fail = (err: unknown, resetConnection = false) => {
        if (settled) return;
        settled = true;
        if (tx) activeWriteTransactions.delete(tx);
        if (resetConnection) invalidate(database);
        reject(err instanceof Error ? err : new Error(String(err ?? 'Saved builds database transaction failed')));
      };
      const succeed = () => {
        if (settled) return;
        settled = true;
        if (tx) activeWriteTransactions.delete(tx);
        resolve(value);
      };
      try {
        tx = openIdbTransactionWithDurability(database, stores, mode);
      } catch (err) {
        fail(err, true);
        return;
      }
      if (mode === 'readwrite') activeWriteTransactions.add(tx);
      tx.oncomplete = () => succeed();
      tx.onerror = () => fail(tx?.error ?? new Error('Saved builds database transaction failed'), true);
      tx.onabort = () => fail(tx?.error ?? new Error('Saved builds database transaction aborted'), true);
      try {
        Promise.resolve(run(tx)).then(
          (result) => { value = result; },
          (err) => {
            fail(err, true);
            try { tx?.abort(); } catch { /* ignore */ }
          },
        );
      } catch (err) {
        fail(err, true);
        try { tx?.abort(); } catch { /* ignore */ }
      }
    });
  };

  const buildsTx = makeTransactionRunner(openBuilds, invalidateBuilds);
  const snapshotsTx = makeTransactionRunner(openSnapshots, invalidateSnapshots);

  const readSnapshots = (): Promise<unknown[]> => snapshotsTx<unknown[]>(
    [SNAPSHOTS_DB_STORE],
    'readonly',
    (tx) => new Promise<unknown[]>((resolve) => {
      const store = tx.objectStore(SNAPSHOTS_DB_STORE);
      const records: unknown[] = [];
      const cursorReq = store.openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (!cursor) { resolve(records); return; }
        records.push(cursor.value);
        cursor.continue();
      };
    }),
  );

  const writeSnapshots = (records: readonly BuildsSnapshot[]): Promise<void> => snapshotsTx<void>(
    [SNAPSHOTS_DB_STORE],
    'readwrite',
    (tx) => {
      const store = tx.objectStore(SNAPSHOTS_DB_STORE);
      store.clear();
      for (const record of records) store.put(record, record.id);
    },
  );

  const putSnapshots = (records: readonly BuildsSnapshot[]): Promise<void> => snapshotsTx<void>(
    [SNAPSHOTS_DB_STORE],
    'readwrite',
    (tx) => {
      const store = tx.objectStore(SNAPSHOTS_DB_STORE);
      for (const record of records) store.put(record, record.id);
    },
  );

  const deleteSnapshots = (ids: readonly string[]): Promise<void> => snapshotsTx<void>(
    [SNAPSHOTS_DB_STORE],
    'readwrite',
    (tx) => {
      const store = tx.objectStore(SNAPSHOTS_DB_STORE);
      for (const id of ids) store.delete(id);
    },
  );

  const readLegacySnapshots = async (database: IDBDatabase): Promise<unknown[]> => {
    if (!database.objectStoreNames.contains(BUILDS_DB_SNAPSHOTS_STORE)) return [];
    return buildsTx<unknown[]>(
      [BUILDS_DB_SNAPSHOTS_STORE],
      'readonly',
      (tx) => new Promise<unknown[]>((resolve) => {
        const store = tx.objectStore(BUILDS_DB_SNAPSHOTS_STORE);
        const records: unknown[] = [];
        const cursorReq = store.openCursor();
        cursorReq.onsuccess = () => {
          const cursor = cursorReq.result;
          if (!cursor) { resolve(records); return; }
          records.push(cursor.value);
          cursor.continue();
        };
      }),
    );
  };

  const clearLegacySnapshots = async (database: IDBDatabase): Promise<void> => {
    if (!database.objectStoreNames.contains(BUILDS_DB_SNAPSHOTS_STORE)) return;
    await buildsTx<void>(
      [BUILDS_DB_SNAPSHOTS_STORE],
      'readwrite',
      (tx) => { tx.objectStore(BUILDS_DB_SNAPSHOTS_STORE).clear(); },
    );
  };

  const runLegacySnapshotMigration = async (database: IDBDatabase): Promise<void> => {
    if (!database.objectStoreNames.contains(BUILDS_DB_SNAPSHOTS_STORE)) return;
    const legacyRaw = await readLegacySnapshots(database);
    if (legacyRaw.length === 0) return;
    await migrateLegacySnapshots(
      {
        readLegacy: async () => legacyRaw,
        clearLegacy: () => clearLegacySnapshots(database),
      },
      { readSnapshots, writeSnapshots },
    );
  };

  const open = async (): Promise<IDBDatabase> => {
    const database = await openBuilds();
    let snapshotsAvailable = false;
    try {
      await openSnapshots();
      snapshotsAvailable = true;
    } catch {
      // Snapshots DB unavailable: builds still hydrate/save normally.
    }
    if (!migrationPromise && snapshotsAvailable) {
      migrationPromise = runLegacySnapshotMigration(database).catch(() => { /* retry next boot */ });
    }
    if (migrationPromise) await migrationPromise;
    return database;
  };

  return {
    kind: 'indexeddb',
    async open() {
      await open();
    },
    readRaw() {
      return buildsTx<BuildsDbRawSnapshot>(
        [BUILDS_DB_BUILDS_STORE, BUILDS_DB_META_STORE],
        'readonly',
        (tx) => new Promise<BuildsDbRawSnapshot>((resolve) => {
          const meta = tx.objectStore(BUILDS_DB_META_STORE);
          const builds = tx.objectStore(BUILDS_DB_BUILDS_STORE);
          let marker: unknown;
          let order: unknown;
          const records: BuildsDbRecord[] = [];
          let pending = 3;
          let finished = false;
          const done = () => {
            if (finished) return;
            pending -= 1;
            if (pending === 0) {
              finished = true;
              records.sort((a, b) => a.id.localeCompare(b.id));
              resolve({ marker, order, records });
            }
          };
          const markerReq = meta.get(BUILDS_DB_MIGRATION_KEY);
          markerReq.onsuccess = () => { marker = markerReq.result; done(); };
          const orderReq = meta.get(BUILDS_DB_ORDER_KEY);
          orderReq.onsuccess = () => { order = orderReq.result; done(); };
          const cursorReq = builds.openCursor();
          cursorReq.onsuccess = () => {
            const cursor = cursorReq.result;
            if (!cursor) { done(); return; }
            records.push({ id: String(cursor.key), value: cursor.value });
            cursor.continue();
          };
        }),
      );
    },
    writeBatch(batch) {
      return buildsTx<void>(
        [BUILDS_DB_BUILDS_STORE, BUILDS_DB_META_STORE],
        'readwrite',
        (tx) => new Promise<void>((resolve, reject) => {
          try {
            const builds = tx.objectStore(BUILDS_DB_BUILDS_STORE);
            const meta = tx.objectStore(BUILDS_DB_META_STORE);
            if (batch.clearBuilds) builds.clear();
            for (const id of batch.deletes ?? []) builds.delete(id);
            for (const put of batch.puts ?? []) builds.put(put.build, put.id);
            if (batch.order) meta.put([...batch.order], BUILDS_DB_ORDER_KEY);
            if (batch.marker) meta.put(batch.marker, BUILDS_DB_MIGRATION_KEY);
            resolve();
          } catch (err) {
            reject(err);
          }
        }),
      );
    },
    readSnapshots,
    writeSnapshots,
    putSnapshots,
    deleteSnapshots,
    commitActiveTransactions() {
      for (const tx of [...activeWriteTransactions]) {
        commitTransactionEarly(tx);
      }
    },
    clearBuildsAndMeta() {
      return buildsTx<void>(
        [BUILDS_DB_BUILDS_STORE, BUILDS_DB_META_STORE],
        'readwrite',
        (tx) => {
          tx.objectStore(BUILDS_DB_BUILDS_STORE).clear();
          tx.objectStore(BUILDS_DB_META_STORE).clear();
        },
      );
    },
    async clearAll() {
      const database = await openBuilds();
      await buildsTx<void>(
        [BUILDS_DB_BUILDS_STORE, BUILDS_DB_META_STORE],
        'readwrite',
        (tx) => {
          tx.objectStore(BUILDS_DB_BUILDS_STORE).clear();
          tx.objectStore(BUILDS_DB_META_STORE).clear();
        },
      );
      if (database.objectStoreNames.contains(BUILDS_DB_SNAPSHOTS_STORE)) {
        try { await clearLegacySnapshots(database); } catch { /* ignore */ }
      }
      await openSnapshots();
      await snapshotsTx<void>(
        [SNAPSHOTS_DB_STORE],
        'readwrite',
        (tx) => { tx.objectStore(SNAPSHOTS_DB_STORE).clear(); },
      );
    },
    close() {
      const pendingBuilds = buildsDbPromise;
      const pendingSnapshots = snapshotsDbPromise;
      buildsDbPromise = null;
      snapshotsDbPromise = null;
      migrationPromise = null;
      if (pendingBuilds) {
        pendingBuilds.then((database) => { try { database.close(); } catch { /* ignore */ } }, () => {});
      }
      if (pendingSnapshots) {
        pendingSnapshots.then((database) => { try { database.close(); } catch { /* ignore */ } }, () => {});
      }
    },
  };
}

/* --------------------------------------------------------------------------
   In-memory backend (tests + injected fake IndexedDB)
   -------------------------------------------------------------------------- */

export interface MemoryBuildsBackend extends BuildsIdbBackend {
  readonly raw: {
    builds: Map<string, unknown>;
    meta: Map<string, unknown>;
    snapshots: Map<string, unknown>;
  };
}

function cloneStored<T>(value: T): T {
  if (value === undefined) return value;
  try {
    if (typeof structuredClone === 'function') return structuredClone(value);
  } catch {
    // fall through
  }
  return value;
}

export function createMemoryBuildsBackend(seed?: {
  builds?: Iterable<[string, unknown]>;
  meta?: Iterable<[string, unknown]>;
  snapshots?: Iterable<[string, unknown]>;
}): MemoryBuildsBackend {
  const raw = {
    builds: new Map<string, unknown>(seed?.builds ?? []),
    meta: new Map<string, unknown>(seed?.meta ?? []),
    snapshots: new Map<string, unknown>(seed?.snapshots ?? []),
  };
  const backend: MemoryBuildsBackend = {
    kind: 'memory',
    raw,
    async open() { /* already open */ },
    async readRaw() {
      const records: BuildsDbRecord[] = [];
      for (const [id, value] of raw.builds) records.push({ id, value: cloneStored(value) });
      records.sort((a, b) => a.id.localeCompare(b.id));
      return {
        marker: raw.meta.has(BUILDS_DB_MIGRATION_KEY) ? cloneStored(raw.meta.get(BUILDS_DB_MIGRATION_KEY)) : undefined,
        order: raw.meta.has(BUILDS_DB_ORDER_KEY) ? cloneStored(raw.meta.get(BUILDS_DB_ORDER_KEY)) : undefined,
        records,
      };
    },
    async writeBatch(batch) {
      // Compute the complete next state first so a failing operation is atomic.
      const nextBuilds = new Map<string, unknown>(batch.clearBuilds ? [] : raw.builds);
      const nextMeta = new Map<string, unknown>(raw.meta);
      for (const id of batch.deletes ?? []) nextBuilds.delete(id);
      for (const put of batch.puts ?? []) nextBuilds.set(put.id, cloneStored(put.build));
      if (batch.order) nextMeta.set(BUILDS_DB_ORDER_KEY, [...batch.order]);
      if (batch.marker) nextMeta.set(BUILDS_DB_MIGRATION_KEY, cloneStored(batch.marker));
      raw.builds.clear();
      for (const [id, value] of nextBuilds) raw.builds.set(id, value);
      raw.meta.clear();
      for (const [key, value] of nextMeta) raw.meta.set(key, value);
    },
    async readSnapshots() {
      return [...raw.snapshots.values()].map((value) => cloneStored(value));
    },
    async writeSnapshots(records) {
      raw.snapshots.clear();
      for (const record of records) raw.snapshots.set(record.id, cloneStored(record));
    },
    async putSnapshots(records) {
      for (const record of records) raw.snapshots.set(record.id, cloneStored(record));
    },
    async deleteSnapshots(ids) {
      for (const id of ids) raw.snapshots.delete(id);
    },
    commitActiveTransactions() { /* nothing to commit */ },
    async clearBuildsAndMeta() {
      raw.builds.clear();
      raw.meta.clear();
    },
    async clearAll() {
      raw.builds.clear();
      raw.meta.clear();
      raw.snapshots.clear();
    },
    close() { /* nothing to close */ },
  };
  return backend;
}

/* --------------------------------------------------------------------------
   High-level helpers shared by the store / Settings
   -------------------------------------------------------------------------- */

/** Replace the whole library in one atomic transaction (used by backup restore / delete undo). */
export async function replaceAllBuildsInDb(
  backend: BuildsIdbBackend,
  builds: readonly Build[],
  source: BuildsDbMarkerSource = 'restore',
): Promise<void> {
  const order = builds.map((build) => build.id);
  const marker = makeBuildsDbMarker('ready', source, builds.length);
  await backend.writeBatch({
    clearBuilds: true,
    puts: builds.map((build) => ({ id: build.id, build })),
    order,
    marker,
  });
  const readBack = await backend.readRaw();
  const verified = verifyBuildsDbContent(readBack, builds, order, { state: 'ready', source });
  if (!verified.ok) throw new Error(`Saved builds database verification failed: ${verified.issue}`);
}

/** Count/estimated bytes of records currently stored in the builds DB. */
export function computeBuildsDbStats(raw: BuildsDbRawSnapshot): BuildsDbStats {
  const ids: string[] = [];
  let bytes = 0;
  for (const record of raw.records) {
    ids.push(record.id);
    let json = '';
    try { json = JSON.stringify(record.value) ?? ''; } catch { json = ''; }
    bytes += (record.id.length + json.length) * 2;
  }
  ids.sort();
  return { count: raw.records.length, bytes, ids };
}

let testDefaultBackend: BuildsIdbBackend | null | undefined;

/** Test hook: inject the default backend used by stats/clear helpers (undefined restores real IDB). */
export function setBuildsIdbBackendForTests(backend: BuildsIdbBackend | null | undefined): void {
  testDefaultBackend = backend;
}

/** Test hook: reset the injected default backend. */
export function resetBuildsIdbForTests(): void {
  testDefaultBackend = undefined;
}

function defaultBackend(): { backend: BuildsIdbBackend | null; owned: boolean } {
  if (testDefaultBackend !== undefined) return { backend: testDefaultBackend, owned: false };
  try {
    return { backend: createIndexedDbBuildsBackend(), owned: true };
  } catch {
    return { backend: null, owned: false };
  }
}

/** Read count/size stats from the builds DB; returns zero stats when IndexedDB is unusable. */
export async function readBuildsDbStats(backendInput?: BuildsIdbBackend | null): Promise<BuildsDbStats> {
  const resolved = backendInput !== undefined
    ? { backend: backendInput, owned: false }
    : defaultBackend();
  const backend = resolved.backend;
  if (!backend) return { count: 0, bytes: 0, ids: [] };
  try {
    await backend.open();
    const raw = await backend.readRaw();
    return computeBuildsDbStats(raw);
  } catch {
    return { count: 0, bytes: 0, ids: [] };
  } finally {
    if (resolved.owned) {
      try { backend.close?.(); } catch { /* ignore */ }
    }
  }
}

/** Clear builds + meta + snapshots in the builds DB (explicit Delete everything). */
export async function clearBuildsDatabase(backendInput?: BuildsIdbBackend | null): Promise<boolean> {
  const resolved = backendInput !== undefined
    ? { backend: backendInput, owned: false }
    : defaultBackend();
  const backend = resolved.backend;
  if (!backend) return false;
  try {
    await backend.open();
    await backend.clearAll();
    return true;
  } catch {
    return false;
  } finally {
    if (resolved.owned) {
      try { backend.close?.(); } catch { /* ignore */ }
    }
  }
}

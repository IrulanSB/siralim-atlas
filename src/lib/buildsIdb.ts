/**
 * Dedicated IndexedDB storage for the user's saved-build library.
 *
 * Database `siralim-atlas-data` (version 1) is SEPARATE from the regenerable
 * `siralim-atlas-cache` database (see idbStore.ts) so cache clears / "Free space safely" can
 * never delete builds or snapshots.
 *
 * Object stores:
 * - `builds`: per-build records keyed by build id (out-of-line keys; value is the Build object).
 * - `meta`: `order` (string[] of build ids) and `migration` (BuildsDbMarker state marker).
 * - `snapshots`: empty store reserved for local build snapshots.
 *
 * Builds are USER DATA: callers must fall back to the existing localStorage backend (never
 * memory-only) when IndexedDB is unavailable/blocked and must not overwrite corrupt DB data.
 */
import type { Build } from './types';

export const BUILDS_DB_NAME = 'siralim-atlas-data';
export const BUILDS_DB_VERSION = 1;
export const BUILDS_DB_BUILDS_STORE = 'builds';
export const BUILDS_DB_META_STORE = 'meta';
export const BUILDS_DB_SNAPSHOTS_STORE = 'snapshots';
export const BUILDS_DB_ORDER_KEY = 'order';
export const BUILDS_DB_MIGRATION_KEY = 'migration';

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

/** Low-level backend contract (real IndexedDB + in-memory fake for tests). */
export interface BuildsIdbBackend {
  readonly kind: 'indexeddb' | 'memory';
  open(): Promise<void>;
  readRaw(): Promise<BuildsDbRawSnapshot>;
  /** One atomic readwrite transaction across builds + meta. */
  writeBatch(batch: BuildsDbWriteBatch): Promise<void>;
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
   Real IndexedDB backend
   -------------------------------------------------------------------------- */

function openBuildsDatabase(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>((resolve, reject) => {
    let settled = false;
    let request: IDBOpenDBRequest;
    try {
      request = factory.open(BUILDS_DB_NAME, BUILDS_DB_VERSION);
    } catch (err) {
      reject(err);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(BUILDS_DB_BUILDS_STORE)) db.createObjectStore(BUILDS_DB_BUILDS_STORE);
      if (!db.objectStoreNames.contains(BUILDS_DB_META_STORE)) db.createObjectStore(BUILDS_DB_META_STORE);
      if (!db.objectStoreNames.contains(BUILDS_DB_SNAPSHOTS_STORE)) db.createObjectStore(BUILDS_DB_SNAPSHOTS_STORE);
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
      reject(request.error ?? new Error('Saved builds database open failed'));
    };
    request.onblocked = () => {
      if (settled) return;
      settled = true;
      reject(new Error('Saved builds database open blocked'));
    };
  });
}

/** Real IndexedDB backend. Throws synchronously when no IDBFactory is available. */
export function createIndexedDbBuildsBackend(factory?: IDBFactory | null): BuildsIdbBackend {
  const idb = factory ?? (typeof indexedDB !== 'undefined' ? indexedDB : null);
  if (!idb) throw new Error('IndexedDB is unavailable');
  let dbPromise: Promise<IDBDatabase> | null = null;

  const invalidate = (database?: IDBDatabase): void => {
    if (dbPromise) dbPromise = null;
    if (database) {
      try { database.onversionchange = null; } catch { /* ignore */ }
      try { database.onclose = null; } catch { /* ignore */ }
      try { database.close(); } catch { /* ignore */ }
    }
  };

  const open = (): Promise<IDBDatabase> => {
    if (!dbPromise) {
      dbPromise = openBuildsDatabase(idb).then(
        (database) => {
          database.onversionchange = () => { invalidate(database); };
          database.onclose = () => { if (dbPromise) dbPromise = null; };
          return database;
        },
        (err) => {
          dbPromise = null;
          throw err;
        },
      );
    }
    return dbPromise;
  };

  const withTransaction = async <T>(
    stores: string[],
    mode: IDBTransactionMode,
    run: (tx: IDBTransaction) => T | Promise<T>,
  ): Promise<T> => {
    const database = await open();
    return new Promise<T>((resolve, reject) => {
      let settled = false;
      let value: T;
      const fail = (err: unknown, resetConnection = false) => {
        if (settled) return;
        settled = true;
        if (resetConnection) invalidate(database);
        reject(err instanceof Error ? err : new Error(String(err ?? 'Saved builds database transaction failed')));
      };
      const succeed = () => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      let tx: IDBTransaction;
      try {
        tx = database.transaction(stores, mode);
      } catch (err) {
        fail(err, true);
        return;
      }
      tx.oncomplete = () => succeed();
      tx.onerror = () => fail(tx.error ?? new Error('Saved builds database transaction failed'), true);
      tx.onabort = () => fail(tx.error ?? new Error('Saved builds database transaction aborted'), true);
      try {
        Promise.resolve(run(tx)).then(
          (result) => { value = result; },
          (err) => {
            fail(err, true);
            try { tx.abort(); } catch { /* ignore */ }
          },
        );
      } catch (err) {
        fail(err, true);
        try { tx.abort(); } catch { /* ignore */ }
      }
    });
  };

  return {
    kind: 'indexeddb',
    async open() {
      await open();
    },
    readRaw() {
      return withTransaction<BuildsDbRawSnapshot>(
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
      return withTransaction<void>(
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
    clearBuildsAndMeta() {
      return withTransaction<void>(
        [BUILDS_DB_BUILDS_STORE, BUILDS_DB_META_STORE],
        'readwrite',
        (tx) => {
          tx.objectStore(BUILDS_DB_BUILDS_STORE).clear();
          tx.objectStore(BUILDS_DB_META_STORE).clear();
        },
      );
    },
    clearAll() {
      return withTransaction<void>(
        [BUILDS_DB_BUILDS_STORE, BUILDS_DB_META_STORE, BUILDS_DB_SNAPSHOTS_STORE],
        'readwrite',
        (tx) => {
          tx.objectStore(BUILDS_DB_BUILDS_STORE).clear();
          tx.objectStore(BUILDS_DB_META_STORE).clear();
          tx.objectStore(BUILDS_DB_SNAPSHOTS_STORE).clear();
        },
      );
    },
    close() {
      const pending = dbPromise;
      dbPromise = null;
      if (pending) {
        pending.then((database) => { try { database.close(); } catch { /* ignore */ } }, () => {});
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
  await backend.writeBatch({
    clearBuilds: true,
    puts: builds.map((build) => ({ id: build.id, build })),
    order,
    marker: makeBuildsDbMarker('ready', source, builds.length),
  });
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

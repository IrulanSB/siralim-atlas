/**
 * Small async IndexedDB key-value cache for regenerable/heavy local data.
 *
 * - Database: `siralim-atlas-cache`, version 1, object store `kv` (string values).
 * - Promise API: get/set/delete/keys/entries/clear.
 * - When IndexedDB is unavailable, blocked or throws (private mode, hardened browsers, Node
 *   tests), operations transparently fall back to an in-memory Map. It NEVER falls back to
 *   localStorage.
 * - Tests can inject a fake backend with `setIdbKvBackendForTests`.
 */

export const IDB_CACHE_DB_NAME = 'siralim-atlas-cache';
export const IDB_CACHE_DB_VERSION = 1;
export const IDB_CACHE_STORE_NAME = 'kv';

export interface IdbKvBackend {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
  keys(): Promise<string[]>;
  entries(): Promise<Array<[string, string]>>;
  clear(): Promise<void>;
}

export function createMemoryKvBackend(initial?: Iterable<[string, string]>): IdbKvBackend {
  const map = new Map<string, string>(initial ?? []);
  return {
    async get(key) {
      return map.has(key) ? map.get(key)! : null;
    },
    async set(key, value) {
      map.set(key, String(value));
    },
    async delete(key) {
      map.delete(key);
    },
    async keys() {
      return [...map.keys()];
    },
    async entries() {
      return [...map.entries()];
    },
    async clear() {
      map.clear();
    },
  };
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function openDatabase(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>((resolve, reject) => {
    let settled = false;
    let request: IDBOpenDBRequest;
    try {
      request = factory.open(IDB_CACHE_DB_NAME, IDB_CACHE_DB_VERSION);
    } catch (err) {
      reject(err);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(IDB_CACHE_STORE_NAME)) {
        db.createObjectStore(IDB_CACHE_STORE_NAME);
      }
    };
    request.onsuccess = () => {
      if (settled) {
        // A blocked open was already rejected; close the late connection so it cannot leak.
        try { request.result.close(); } catch { /* ignore */ }
        return;
      }
      settled = true;
      resolve(request.result);
    };
    request.onerror = () => {
      if (settled) return;
      settled = true;
      reject(request.error ?? new Error('IndexedDB open failed'));
    };
    request.onblocked = () => {
      if (settled) return;
      settled = true;
      reject(new Error('IndexedDB open blocked'));
    };
  });
}

/** Real IndexedDB backend. Throws synchronously if no IDBFactory is available. */
export function createIndexedDbKvBackend(factory?: IDBFactory | null): IdbKvBackend {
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
  const db = (): Promise<IDBDatabase> => {
    if (!dbPromise) {
      dbPromise = openDatabase(idb).then(
        (database) => {
          // Another tab upgrading/deleting the DB, or the browser closing the connection:
          // drop the cached connection so the next call reopens cleanly.
          database.onversionchange = () => { invalidate(database); };
          database.onclose = () => { if (dbPromise) dbPromise = null; };
          return database;
        },
        (err) => {
          // Never cache a rejected open promise: later calls may succeed.
          dbPromise = null;
          throw err;
        },
      );
    }
    return dbPromise;
  };

  const withStore = async <T>(
    mode: IDBTransactionMode,
    run: (store: IDBObjectStore, tx: IDBTransaction) => Promise<T> | T,
  ): Promise<T> => {
    const database = await db();
    return new Promise<T>((resolve, reject) => {
      let settled = false;
      let value: T;
      const fail = (err: unknown, resetConnection = false) => {
        if (settled) return;
        settled = true;
        if (resetConnection) invalidate(database);
        reject(err instanceof Error ? err : new Error(String(err ?? 'IndexedDB transaction failed')));
      };
      const succeed = () => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      let tx: IDBTransaction;
      try {
        tx = database.transaction(IDB_CACHE_STORE_NAME, mode);
      } catch (err) {
        fail(err, true);
        return;
      }
      tx.oncomplete = () => succeed();
      tx.onerror = () => fail(tx.error ?? new Error('IndexedDB transaction failed'), true);
      tx.onabort = () => fail(tx.error ?? new Error('IndexedDB transaction aborted'), true);
      try {
        const store = tx.objectStore(IDB_CACHE_STORE_NAME);
        Promise.resolve(run(store, tx)).then(
          (result) => { value = result; },
          (err) => { fail(err, true); try { tx.abort(); } catch { /* ignore */ } },
        );
      } catch (err) {
        fail(err, true);
        try { tx.abort(); } catch { /* ignore */ }
      }
    });
  };

  return {
    async get(key) {
      return withStore('readonly', async (store) => {
        const raw = await requestToPromise(store.get(key));
        return typeof raw === 'string' ? raw : null;
      });
    },
    async set(key, value) {
      await withStore('readwrite', async (store) => {
        await requestToPromise(store.put(String(value), key));
      });
    },
    async delete(key) {
      await withStore('readwrite', async (store) => {
        await requestToPromise(store.delete(key));
      });
    },
    async keys() {
      return withStore('readonly', async (store) => {
        const raw = await requestToPromise(store.getAllKeys());
        return (Array.isArray(raw) ? raw : []).filter((key): key is string => typeof key === 'string');
      });
    },
    async entries() {
      return withStore('readonly', (store) => new Promise<Array<[string, string]>>((resolve, reject) => {
        const out: Array<[string, string]> = [];
        const request = store.openCursor();
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) {
            resolve(out);
            return;
          }
          if (typeof cursor.key === 'string' && typeof cursor.value === 'string') {
            out.push([cursor.key, cursor.value]);
          }
          cursor.continue();
        };
        request.onerror = () => reject(request.error ?? new Error('IndexedDB cursor failed'));
      }));
    },
    async clear() {
      await withStore('readwrite', async (store) => {
        await requestToPromise(store.clear());
      });
    },
  };
}

let testOverride: IdbKvBackend | null = null;
let activeBackend: IdbKvBackend | null = null;
let memoryFallback: IdbKvBackend = createMemoryKvBackend();

function resolveBackend(): IdbKvBackend {
  if (activeBackend) {
    if (activeBackend !== memoryFallback) return activeBackend;
    // Memory fallback was chosen because IndexedDB was missing; retry if it becomes available.
    if (!testOverride && typeof indexedDB !== 'undefined' && indexedDB) {
      try {
        activeBackend = createIndexedDbKvBackend(indexedDB);
        return activeBackend;
      } catch {
        return activeBackend;
      }
    }
    return activeBackend;
  }
  if (testOverride) {
    activeBackend = testOverride;
    return activeBackend;
  }
  try {
    if (typeof indexedDB !== 'undefined' && indexedDB) {
      activeBackend = createIndexedDbKvBackend(indexedDB);
      return activeBackend;
    }
  } catch {
    // fall through to memory
  }
  activeBackend = memoryFallback;
  return activeBackend;
}

async function runOp<T>(op: (backend: IdbKvBackend) => Promise<T>, fallback: (backend: IdbKvBackend) => Promise<T>): Promise<T> {
  const backend = resolveBackend();
  try {
    return await op(backend);
  } catch {
    if (backend !== memoryFallback) {
      // IndexedDB is unusable right now (private mode / blocked / transient failure): serve this
      // operation from the in-memory cache, but keep the real backend active so a later call can
      // retry and recover once IndexedDB works again.
      return fallback(memoryFallback);
    }
    return fallback(backend);
  }
}

/** Test hook: inject a fake/isolated backend (pass null to restore the default IDB/fallback). */
export function setIdbKvBackendForTests(backend: IdbKvBackend | null): void {
  testOverride = backend;
  activeBackend = null;
  memoryFallback = createMemoryKvBackend();
}

/** Test hook: reset to a fresh in-memory backend so tests never share cache state. */
export function resetIdbStoreForTests(): void {
  setIdbKvBackendForTests(createMemoryKvBackend());
}

/** Test hook: read the currently active backend (after fallback resolution). */
export function getActiveIdbBackend(): IdbKvBackend {
  return resolveBackend();
}

export function idbGet(key: string): Promise<string | null> {
  return runOp((b) => b.get(key), (b) => b.get(key));
}

export async function idbSet(key: string, value: string): Promise<void> {
  await runOp((b) => b.set(key, value), (b) => b.set(key, value));
}

export async function idbDelete(key: string): Promise<void> {
  await runOp((b) => b.delete(key), (b) => b.delete(key));
}

export function idbKeys(): Promise<string[]> {
  return runOp((b) => b.keys(), (b) => b.keys());
}

export function idbEntries(): Promise<Array<[string, string]>> {
  return runOp((b) => b.entries(), (b) => b.entries());
}

export async function idbClear(): Promise<void> {
  await runOp((b) => b.clear(), (b) => b.clear());
}

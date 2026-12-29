import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createIndexedDbKvBackend, createMemoryKvBackend, getActiveIdbBackend, idbClear, idbDelete, idbEntries,
  idbGet, idbKeys, idbSet, resetIdbStoreForTests, setIdbKvBackendForTests, type IdbKvBackend,
} from './idbStore';

/** Minimal fake IDBFactory for testing real-backend open retry / versionchange / blocked handling. */
function makeFakeIdbFactory(options: { failOpenCalls?: number[]; blockOpenCalls?: number[] } = {}) {
  const stores = new Map<string, Map<string, string>>();
  const connections: Array<{ closed: boolean; onversionchange: (() => void) | null; onclose: (() => void) | null; close(): void }> = [];
  const openLog: number[] = [];
  const failOpenCalls = new Set(options.failOpenCalls ?? []);
  const blockOpenCalls = new Set(options.blockOpenCalls ?? []);
  const factory = {
    open(_name: string, _version?: number) {
      const call = openLog.length + 1;
      openLog.push(call);
      const req: Record<string, unknown> = {
        result: undefined, error: null, onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null,
      };
      queueMicrotask(() => {
        if (failOpenCalls.has(call)) {
          req.error = new Error('simulated open failure');
          (req.onerror as (() => void) | null)?.();
          return;
        }
        const db = {
          closed: false,
          onversionchange: null as (() => void) | null,
          onclose: null as (() => void) | null,
          close() { this.closed = true; },
          objectStoreNames: {
            contains: (name: string) => stores.has(name),
          },
          createObjectStore: (name: string) => {
            if (!stores.has(name)) stores.set(name, new Map());
            return {};
          },
          transaction: (storeNames: string | string[], _mode: string) => {
            const name = Array.isArray(storeNames) ? storeNames[0] : storeNames;
            if (!stores.has(name)) throw new Error('missing store');
            const tx: Record<string, unknown> = { error: null, oncomplete: null, onerror: null, onabort: null };
            const complete = () => {
              queueMicrotask(() => queueMicrotask(() => (tx.oncomplete as (() => void) | null)?.()));
            };
            const makeReq = <T>(produce: () => T) => {
              const request: Record<string, unknown> = { result: undefined, error: null, onsuccess: null, onerror: null };
              queueMicrotask(() => {
                try {
                  request.result = produce();
                  (request.onsuccess as (() => void) | null)?.();
                } catch (err) {
                  request.error = err;
                  (request.onerror as (() => void) | null)?.();
                }
                complete();
              });
              return request;
            };
            tx.objectStore = (storeName: string) => {
              const map = stores.get(storeName)!;
              return {
                get: (key: string) => makeReq(() => (map.has(key) ? map.get(key) : undefined)),
                put: (value: string, key: string) => makeReq(() => { map.set(key, value); return key; }),
                delete: (key: string) => makeReq(() => { map.delete(key); return undefined; }),
                clear: () => makeReq(() => { map.clear(); return undefined; }),
                getAllKeys: () => makeReq(() => [...map.keys()]),
              };
            };
            return tx;
          },
        };
        connections.push(db);
        req.result = db;
        (req.onupgradeneeded as (() => void) | null)?.();
        if (blockOpenCalls.has(call)) {
          (req.onblocked as (() => void) | null)?.();
          queueMicrotask(() => (req.onsuccess as (() => void) | null)?.());
          return;
        }
        (req.onsuccess as (() => void) | null)?.();
      });
      return req;
    },
  };
  return {
    factory: factory as unknown as IDBFactory,
    stores,
    connections,
    openLog,
  };
}

describe('idbStore async key-value cache with memory fallback', () => {
  afterEach(() => {
    setIdbKvBackendForTests(null);
  });

  it('supports get/set/delete/keys/entries/clear on an injected memory backend', async () => {
    const backend = createMemoryKvBackend([['seed', 'one']]);
    setIdbKvBackendForTests(backend);
    expect(await idbGet('missing')).toBeNull();
    expect(await idbGet('seed')).toBe('one');
    await idbSet('k1', 'v1');
    await idbSet('k2', 'v2');
    expect(await idbGet('k1')).toBe('v1');
    expect((await idbKeys()).sort()).toEqual(['k1', 'k2', 'seed']);
    expect((await idbEntries()).sort()).toEqual([['k1', 'v1'], ['k2', 'v2'], ['seed', 'one']]);
    await idbDelete('k1');
    expect(await idbGet('k1')).toBeNull();
    await idbClear();
    expect(await idbKeys()).toEqual([]);
    expect(await idbEntries()).toEqual([]);
    backend.set('direct', 'value');
    await Promise.resolve();
    expect(await idbGet('direct')).toBe('value');
  });

  it('uses an in-memory fallback when IndexedDB is missing (never localStorage)', async () => {
    resetIdbStoreForTests();
    expect(typeof localStorage).toBe('undefined');
    await idbSet('api:key', 'payload');
    expect(await idbGet('api:key')).toBe('payload');
    expect((await idbEntries()).length).toBe(1);
    expect(await getActiveIdbBackend().get('api:key')).toBe('payload');
    await idbClear();
    expect(await idbGet('api:key')).toBeNull();
  });

  it('falls back to memory when the backend throws (blocked/broken/private mode)', async () => {
    const failing: IdbKvBackend = {
      get: async () => { throw new Error('blocked'); },
      set: async () => { throw new Error('blocked'); },
      delete: async () => { throw new Error('blocked'); },
      keys: async () => { throw new Error('blocked'); },
      entries: async () => { throw new Error('blocked'); },
      clear: async () => { throw new Error('blocked'); },
    };
    setIdbKvBackendForTests(failing);
    await expect(idbSet('k', 'v')).resolves.toBeUndefined();
    expect(await idbGet('k')).toBe('v');
    expect(await idbKeys()).toEqual(['k']);
    expect(await idbEntries()).toEqual([['k', 'v']]);
    await idbDelete('k');
    expect(await idbGet('k')).toBeNull();
    await idbSet('again', 'value');
    await idbClear();
    expect(await idbEntries()).toEqual([]);
  });

  it('rejects creating a real IndexedDB backend when no factory exists', () => {
    expect(() => createIndexedDbKvBackend(null)).toThrow(/IndexedDB/);
  });

  it('does not pin the memory fallback after a transient failure and recovers on later calls', async () => {
    const real = createMemoryKvBackend([['k', 'v']]);
    let fail = true;
    const flaky: IdbKvBackend = {
      get: async (key) => { if (fail) { fail = false; throw new Error('transient'); } return real.get(key); },
      set: async (key, value) => {
        if (fail) { fail = false; throw new Error('transient'); }
        return real.set(key, value);
      },
      delete: (key) => real.delete(key),
      keys: () => real.keys(),
      entries: () => real.entries(),
      clear: () => real.clear(),
    };
    setIdbKvBackendForTests(flaky);
    expect(await idbGet('k')).toBeNull(); // failed op served from memory fallback
    expect(getActiveIdbBackend()).toBe(flaky); // not permanently pinned to memory
    expect(await idbGet('k')).toBe('v'); // retried real backend and recovered
    await idbSet('k2', 'v2');
    expect(await real.get('k2')).toBe('v2');
    expect(await idbGet('k2')).toBe('v2');
  });

  it('does not cache rejected open promises; retries open and resets on versionchange', async () => {
    const fake = makeFakeIdbFactory({ failOpenCalls: [1] });
    vi.stubGlobal('indexedDB', fake.factory);
    setIdbKvBackendForTests(null);
    try {
      await idbSet('a', '1'); // first open fails -> this op uses memory fallback
      expect(fake.openLog).toEqual([1]);
      await idbSet('a', '2'); // rejected open promise was not cached -> reopens
      expect(fake.openLog).toEqual([1, 2]);
      expect(fake.stores.get('kv')?.get('a')).toBe('2');
      expect(await idbGet('a')).toBe('2');
      const db = fake.connections.at(-1)!;
      db.onversionchange?.();
      expect(db.closed).toBe(true);
      expect(await idbGet('a')).toBe('2'); // reopens after versionchange close
      expect(fake.openLog).toEqual([1, 2, 3]);
    } finally {
      setIdbKvBackendForTests(null);
      vi.unstubAllGlobals();
    }
  });

  it('handles a blocked open gracefully and retries on the next call', async () => {
    const fake = makeFakeIdbFactory({ blockOpenCalls: [1] });
    vi.stubGlobal('indexedDB', fake.factory);
    setIdbKvBackendForTests(null);
    try {
      await idbSet('b', '1');
      expect(fake.openLog).toEqual([1]);
      await idbSet('b', '2');
      expect(fake.openLog).toEqual([1, 2]);
      expect(fake.stores.get('kv')?.get('b')).toBe('2');
      // The late connection from the blocked open was closed instead of leaking.
      expect(fake.connections[0].closed).toBe(true);
      expect(await idbGet('b')).toBe('2');
    } finally {
      setIdbKvBackendForTests(null);
      vi.unstubAllGlobals();
    }
  });
});

import { afterEach, describe, expect, it } from 'vitest';
import {
  createIndexedDbKvBackend, createMemoryKvBackend, getActiveIdbBackend, idbClear, idbDelete, idbEntries,
  idbGet, idbKeys, idbSet, resetIdbStoreForTests, setIdbKvBackendForTests, type IdbKvBackend,
} from './idbStore';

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
});

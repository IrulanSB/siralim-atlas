import { afterEach, describe, expect, it } from 'vitest';
import {
  BUILDS_DB_BUILDS_STORE, BUILDS_DB_META_STORE, BUILDS_DB_MIGRATION_KEY, BUILDS_DB_NAME, BUILDS_DB_ORDER_KEY,
  BUILDS_DB_SNAPSHOTS_STORE, BUILDS_DB_VERSION, BUILDS_SNAPSHOT_LIMIT, SNAPSHOTS_DB_NAME, SNAPSHOTS_DB_STORE,
  SNAPSHOTS_DB_VERSION, SNAPSHOT_AUTO_INTERVAL_MS,
  clearBuildsDatabase, computeBuildsDbStats, createBuildsSnapshot, createIndexedDbBuildsBackend,
  createMemoryBuildsBackend, estimateBuildsSnapshotBytes, isBuildsDbMarker, isBuildsSnapshot,
  listBuildsSnapshots, makeBuildsDbMarker, maybeCreateAutoSnapshot, migrateLegacySnapshots,
  openIdbTransactionWithDurability, parseBuildsDbRaw, parseBuildsSnapshots,
  pruneBuildsSnapshots, readBuildsDbStats, replaceAllBuildsInDb, resetBuildsIdbForTests,
  restoreBuildsSnapshot, serializeBuildsDbRawForBackup, setBuildsIdbBackendForTests,
  shouldCreateAutoSnapshot, snapshotBuildsEqual, snapshotReasonLabel, verifyBuildsDbContent,
  verifyBuildsSnapshotRecord, verifyBuildsSnapshots, type BuildsIdbBackend, type BuildsSnapshot,
} from './buildsIdb';
import type { Build } from './types';

function build(id: string, name = id): Build {
  return {
    id, name, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
    dataVersion: 'test', notes: '', specializationId: null, party: [], perkRanks: {}, anointments: [],
    ascensionAllSpecs: false, relics: [], cardTargets: {}, guildTargets: {},
  } as Build;
}

describe('buildsIdb schema constants and memory backend', () => {
  it('exports the dedicated builds database schema and rejects a real backend without IndexedDB', () => {
    expect(BUILDS_DB_NAME).toBe('siralim-atlas-data');
    expect(BUILDS_DB_VERSION).toBe(1);
    expect(BUILDS_DB_BUILDS_STORE).toBe('builds');
    expect(BUILDS_DB_META_STORE).toBe('meta');
    expect(BUILDS_DB_SNAPSHOTS_STORE).toBe('snapshots');
    expect(() => createIndexedDbBuildsBackend(null)).toThrow(/IndexedDB/);
  });

  it('reads/writes incremental batches atomically in one backend call', async () => {
    const backend = createMemoryBuildsBackend();
    expect(backend.kind).toBe('memory');
    await backend.open();
    expect(await backend.readRaw()).toEqual({ marker: undefined, order: undefined, records: [] });

    const a = build('build_a', 'Alpha');
    const b = build('build_b', 'Beta');
    const marker = makeBuildsDbMarker('ready', 'legacy', 2, 123);
    await backend.writeBatch({
      puts: [{ id: a.id, build: a }, { id: b.id, build: b }],
      order: [b.id, a.id],
      marker,
    });
    let raw = await backend.readRaw();
    expect(raw.marker).toEqual(marker);
    expect(raw.order).toEqual(['build_b', 'build_a']);
    expect(raw.records.map((r) => r.id)).toEqual(['build_a', 'build_b']);
    expect(raw.records.find((r) => r.id === a.id)?.value).toEqual(a);

    const edited = { ...a, name: 'Alpha edited' };
    await backend.writeBatch({ puts: [{ id: edited.id, build: edited }], deletes: [b.id], order: [edited.id] });
    raw = await backend.readRaw();
    expect(raw.records).toEqual([{ id: edited.id, value: edited }]);
    expect(raw.order).toEqual([edited.id]);
    expect(raw.marker).toEqual(marker);

    backend.raw.snapshots.set('snap_1', { builds: [a] });
    await backend.clearBuildsAndMeta();
    expect(backend.raw.builds.size).toBe(0);
    expect(backend.raw.meta.size).toBe(0);
    expect(backend.raw.snapshots.has('snap_1')).toBe(true);

    await backend.writeBatch({ puts: [{ id: a.id, build: a }], order: [a.id], marker });
    await backend.clearAll();
    expect(backend.raw.builds.size).toBe(0);
    expect(backend.raw.meta.size).toBe(0);
    expect(backend.raw.snapshots.size).toBe(0);
  });
});

describe('buildsIdb parsing and corruption handling', () => {
  it('parses empty, ready and migrating snapshots', () => {
    expect(parseBuildsDbRaw({ marker: undefined, order: undefined, records: [] })).toEqual({ status: 'empty' });
    expect(parseBuildsDbRaw({ marker: null, order: [], records: [] })).toEqual({ status: 'empty' });

    const a = build('build_a');
    const b = build('build_b');
    const marker = makeBuildsDbMarker('ready', 'legacy', 2, 123);
    const parsed = parseBuildsDbRaw({
      marker, order: [b.id, a.id],
      records: [{ id: b.id, value: b }, { id: a.id, value: a }],
    });
    expect(parsed).toMatchObject({ status: 'ready', marker, ids: ['build_b', 'build_a'], builds: [b, a] });

    const migrating = makeBuildsDbMarker('migrating', 'legacy', 1, 5);
    expect(parseBuildsDbRaw({ marker: migrating, order: [a.id], records: [{ id: a.id, value: a }] }))
      .toEqual({ status: 'migrating', marker: migrating });
  });

  it('flags unmarked, mismatched and unreadable records as corrupt with a backup payload', () => {
    const a = build('build_a');
    const ready = makeBuildsDbMarker('ready', 'fresh', 1, 1);
    const cases = [
      { marker: undefined, order: undefined, records: [{ id: a.id, value: a }] },
      { marker: undefined, order: [a.id], records: [] },
      { marker: { bad: true }, order: [a.id], records: [{ id: a.id, value: a }] },
      { marker: ready, order: undefined, records: [{ id: a.id, value: a }] },
      { marker: ready, order: [a.id, a.id], records: [{ id: a.id, value: a }] },
      { marker: ready, order: [a.id], records: [] },
      { marker: ready, order: [a.id], records: [{ id: 'build_other', value: a }] },
      { marker: ready, order: [a.id], records: [{ id: a.id, value: { id: a.id, party: 'nope' } }] },
      { marker: ready, order: [], records: [{ id: a.id, value: a }] },
    ];
    for (const raw of cases) {
      const parsed = parseBuildsDbRaw(raw);
      expect(parsed.status, JSON.stringify(raw).slice(0, 80)).toBe('corrupt');
      if (parsed.status === 'corrupt') {
        expect(parsed.issue.length).toBeGreaterThan(0);
        expect(parsed.rawJson).toContain('siralim-atlas-data-corrupt-backup');
        expect(JSON.parse(parsed.rawJson)).toMatchObject({ format: 'siralim-atlas-data-corrupt-backup' });
      }
    }
    expect(isBuildsDbMarker(ready)).toBe(true);
    expect(isBuildsDbMarker({ ...ready, version: 2 })).toBe(false);
    expect(isBuildsDbMarker(migratingLike())).toBe(true);
  });

  function migratingLike() {
    return makeBuildsDbMarker('migrating', 'fresh', 0, 2);
  }

  it('verifies ids/order/content/marker and reports mismatches', () => {
    const a = build('build_a', 'A');
    const b = build('build_b', 'B');
    const marker = makeBuildsDbMarker('ready', 'legacy', 2, 10);
    const raw = { marker, order: [a.id, b.id], records: [{ id: a.id, value: a }, { id: b.id, value: b }] };
    expect(verifyBuildsDbContent(raw, [a, b], [a.id, b.id], { state: 'ready', source: 'legacy' })).toEqual({ ok: true });
    expect(verifyBuildsDbContent(raw, [a, b], [b.id, a.id]).ok).toBe(false);
    expect(verifyBuildsDbContent({ ...raw, records: [{ id: a.id, value: { ...a, name: 'Changed' } }, { id: b.id, value: b }] }, [a, b], [a.id, b.id]).ok).toBe(false);
    expect(verifyBuildsDbContent(raw, [a], [a.id]).ok).toBe(false);
    expect(verifyBuildsDbContent(raw, [a, b], [a.id, b.id], { state: 'migrating', source: 'legacy' }).ok).toBe(false);
    expect(verifyBuildsDbContent({ ...raw, marker: undefined }, [a, b], [a.id, b.id], { state: 'ready', source: 'legacy' }).ok).toBe(false);
    expect(serializeBuildsDbRawForBackup(raw)).toContain('siralim-atlas-data-corrupt-backup');
  });
});

describe('buildsIdb high-level helpers', () => {
  afterEach(() => {
    resetBuildsIdbForTests();
  });

  it('replaces the whole library atomically with restore marker and computes stats', async () => {
    const backend = createMemoryBuildsBackend();
    const a = build('build_a', 'Alpha');
    const b = build('build_b', 'Beta');
    await replaceAllBuildsInDb(backend, [a, b], 'restore');
    const raw = await backend.readRaw();
    expect(raw.order).toEqual([a.id, b.id]);
    expect(raw.marker).toMatchObject({ state: 'ready', source: 'restore', count: 2 });
    expect(raw.records.map((r) => r.id)).toEqual(['build_a', 'build_b']);
    expect(raw.records[0].value).toEqual(a);
    const stats = computeBuildsDbStats(raw);
    expect(stats.count).toBe(2);
    expect(stats.ids).toEqual(['build_a', 'build_b']);
    expect(stats.bytes).toBe(
      (a.id.length + JSON.stringify(a).length) * 2 + (b.id.length + JSON.stringify(b).length) * 2,
    );
  });

  it('reads default-backend stats and clears the builds DB only when explicitly asked', async () => {
    const backend = createMemoryBuildsBackend();
    setBuildsIdbBackendForTests(backend);
    const a = build('build_a');
    await replaceAllBuildsInDb(backend, [a]);
    backend.raw.snapshots.set('snap_keep', { ok: true });
    const stats = await readBuildsDbStats();
    expect(stats.count).toBe(1);
    expect(stats.ids).toEqual(['build_a']);
    expect(stats.bytes).toBeGreaterThan(0);
    expect(await clearBuildsDatabase()).toBe(true);
    expect(backend.raw.builds.size).toBe(0);
    expect(backend.raw.meta.size).toBe(0);
    expect(backend.raw.snapshots.size).toBe(0);
    expect(await readBuildsDbStats()).toEqual({ count: 0, bytes: 0, ids: [] });
    expect(await readBuildsDbStats(undefined)).toEqual({ count: 0, bytes: 0, ids: [] });
    setBuildsIdbBackendForTests(null);
    expect(await readBuildsDbStats()).toEqual({ count: 0, bytes: 0, ids: [] });
    expect(await clearBuildsDatabase()).toBe(false);
  });
});

describe('buildsIdb rolling snapshots', () => {
  afterEach(() => {
    resetBuildsIdbForTests();
  });

  it('creates, validates, prunes to the newest 3, verifies and restores snapshots', async () => {
    expect(BUILDS_SNAPSHOT_LIMIT).toBe(3);
    const backend = createMemoryBuildsBackend();
    const a = build('build_a', 'Alpha');
    const b = build('build_b', 'Beta');
    const emptyBackend = createMemoryBuildsBackend();
    expect(await createBuildsSnapshot(emptyBackend, { builds: [], reason: 'before-restore', now: 5, id: 'snap_empty' }))
      .toMatchObject({ id: 'snap_empty', reason: 'before-restore', builds: [] });
    expect((await listBuildsSnapshots(emptyBackend)).map((snap) => snap.id)).toEqual(['snap_empty']);
    expect(await maybeCreateAutoSnapshot(createMemoryBuildsBackend(), [], 1000)).toBeNull();
    expect(await listBuildsSnapshots(backend)).toEqual([]);

    for (let i = 1; i <= 4; i += 1) {
      const snap = await createBuildsSnapshot(backend, {
        builds: [a, { ...b, name: `Beta ${i}` }],
        reason: i % 2 === 0 ? 'before-import' : 'auto',
        now: i * 1000,
        id: `snap_${i}`,
      });
      expect(snap).toMatchObject({ version: 1, id: `snap_${i}`, createdAt: i * 1000 });
    }
    const list = await listBuildsSnapshots(backend);
    expect(list.map((snap) => snap.id)).toEqual(['snap_4', 'snap_3', 'snap_2']);
    expect(backend.raw.snapshots.size).toBe(3);
    expect([...backend.raw.snapshots.keys()].sort()).toEqual(['snap_2', 'snap_3', 'snap_4']);
    expect(list[0]).toMatchObject({
      version: 1, id: 'snap_4', createdAt: 4000, reason: 'before-import', label: 'Before import',
    });
    expect(list[0].builds[1].name).toBe('Beta 4');
    expect(isBuildsSnapshot(list[0])).toBe(true);
    expect(isBuildsSnapshot({ ...list[0], version: 2 })).toBe(false);
    expect(isBuildsSnapshot({ ...list[0], builds: [{ id: 'x' }] })).toBe(false);
    expect(isBuildsSnapshot({ ...list[0], builds: [a, a] })).toBe(false);
    expect(parseBuildsSnapshots([null, { bad: true }, ...(await backend.readSnapshots())])).toHaveLength(3);
    expect(verifyBuildsSnapshots(await backend.readSnapshots(), list)).toEqual({ ok: true });
    expect(verifyBuildsSnapshots(await backend.readSnapshots(), [list[0], list[1], { ...list[2], createdAt: 1 }]).ok).toBe(false);
    expect(verifyBuildsSnapshots([], list).ok).toBe(false);
    expect(verifyBuildsSnapshots([...(await backend.readSnapshots()), { invalid: true }], list).ok).toBe(false);
    const tampered = await backend.readSnapshots() as Array<Record<string, unknown>>;
    tampered[0] = { ...tampered[0], builds: [a] };
    expect(verifyBuildsSnapshots(tampered, list).ok).toBe(false);

    // Pure pruning helper sorts newest-first and respects custom limits.
    expect(pruneBuildsSnapshots([...list].reverse()).map((snap) => snap.id)).toEqual(['snap_4', 'snap_3', 'snap_2']);
    expect(pruneBuildsSnapshots(list, 2).map((snap) => snap.id)).toEqual(['snap_4', 'snap_3']);
    expect(pruneBuildsSnapshots(list, 0)).toEqual([]);

    const restored = restoreBuildsSnapshot(list[0]);
    expect(restored).toEqual(list[0].builds);
    restored[0].name = 'Changed after restore';
    expect(list[0].builds[0].name).toBe('Alpha');
    expect(estimateBuildsSnapshotBytes(list[0])).toBeGreaterThan(0);
    expect(snapshotReasonLabel('auto')).toBe('Automatic');
    expect(snapshotReasonLabel('before-import')).toBe('Before import');
    expect(snapshotReasonLabel('before-delete-builds')).toBe('Before delete builds');
    expect(snapshotReasonLabel('before-delete')).toBe('Before delete');
    expect(snapshotReasonLabel('before-restore')).toBe('Before restore');
    expect(snapshotBuildsEqual([a], [{ ...a }])).toBe(true);
    expect(snapshotBuildsEqual([a], [b])).toBe(false);

    // Default-backend listing works and clearBuildsAndMeta preserves snapshots while clearAll clears them.
    setBuildsIdbBackendForTests(backend);
    expect((await listBuildsSnapshots()).map((snap) => snap.id)).toEqual(['snap_4', 'snap_3', 'snap_2']);
    await backend.clearBuildsAndMeta();
    expect(backend.raw.snapshots.size).toBe(3);
    expect(await clearBuildsDatabase()).toBe(true);
    expect(backend.raw.snapshots.size).toBe(0);
  });

  it('applies the auto-snapshot policy (interval + content dedupe) and never throws on failure', async () => {
    const a = build('build_a', 'Alpha');
    const now = 10_000_000;
    expect(shouldCreateAutoSnapshot([], [], now)).toBe(false);
    expect(shouldCreateAutoSnapshot([a], [], now)).toBe(true);
    const snap = {
      version: 1 as const, id: 'snap_old', createdAt: now - 1000, reason: 'auto' as const,
      label: 'Automatic', builds: [a],
    };
    expect(shouldCreateAutoSnapshot([a], [snap], now)).toBe(false);
    expect(shouldCreateAutoSnapshot([{ ...a, name: 'Changed' }], [snap], now)).toBe(false);
    const exactlyIntervalOld = { ...snap, createdAt: now - SNAPSHOT_AUTO_INTERVAL_MS };
    expect(shouldCreateAutoSnapshot([{ ...a, name: 'Changed' }], [exactlyIntervalOld], now)).toBe(true);
    expect(shouldCreateAutoSnapshot([a], [exactlyIntervalOld], now)).toBe(false);
    const older = { ...snap, createdAt: now - SNAPSHOT_AUTO_INTERVAL_MS - 1 };
    expect(shouldCreateAutoSnapshot([{ ...a, name: 'Changed' }], [older], now)).toBe(true);
    expect(shouldCreateAutoSnapshot([a], [older], now)).toBe(false);

    const backend = createMemoryBuildsBackend();
    const first = await maybeCreateAutoSnapshot(backend, [a], 1000);
    expect(first).toMatchObject({ reason: 'auto', label: 'Automatic', createdAt: 1000 });
    expect(await maybeCreateAutoSnapshot(backend, [a], 2000)).toBeNull();
    expect(await maybeCreateAutoSnapshot(backend, [{ ...a, name: 'Changed' }], 2000)).toBeNull();
    const second = await maybeCreateAutoSnapshot(backend, [{ ...a, name: 'Changed' }], 1000 + SNAPSHOT_AUTO_INTERVAL_MS + 1);
    expect(second).toMatchObject({ reason: 'auto' });
    expect((await listBuildsSnapshots(backend)).map((snap) => snap.id)).toEqual([second!.id, first!.id]);

    const failing: BuildsIdbBackend = {
      kind: 'memory',
      open: async () => {},
      readRaw: async () => ({ marker: undefined, order: undefined, records: [] }),
      writeBatch: async () => {},
      readSnapshots: async () => { throw new Error('blocked'); },
      writeSnapshots: async () => { throw new Error('blocked'); },
      clearBuildsAndMeta: async () => {},
      clearAll: async () => {},
    };
    expect(await createBuildsSnapshot(failing, { builds: [a], reason: 'auto' })).toBeNull();
    expect(await listBuildsSnapshots(failing)).toEqual([]);
    expect(await maybeCreateAutoSnapshot(failing, [a])).toBeNull();
  });

  it('uses a separate snapshots DB + strict durability helper with clean fallback', () => {
    expect(SNAPSHOTS_DB_NAME).toBe('siralim-atlas-snapshots');
    expect(SNAPSHOTS_DB_VERSION).toBe(1);
    expect(SNAPSHOTS_DB_STORE).toBe('snapshots');
    const tx = { id: 'tx' } as unknown as IDBTransaction;
    const calls: unknown[][] = [];
    const modern = {
      transaction: (...args: unknown[]) => {
        calls.push(args);
        return tx;
      },
    } as unknown as Pick<IDBDatabase, 'transaction'>;
    expect(openIdbTransactionWithDurability(modern, ['builds'], 'readwrite')).toBe(tx);
    expect(calls[0]).toEqual([['builds'], 'readwrite', { durability: 'strict' }]);

    const oldCalls: unknown[][] = [];
    const older = {
      transaction: (...args: unknown[]) => {
        oldCalls.push(args);
        if (args.length > 2) throw new TypeError('options unsupported');
        return tx;
      },
    } as unknown as Pick<IDBDatabase, 'transaction'>;
    expect(openIdbTransactionWithDurability(older, 'builds', 'readonly')).toBe(tx);
    expect(oldCalls).toEqual([['builds', 'readonly', { durability: 'strict' }], ['builds', 'readonly']]);
  });

  it('verifies the newly written snapshot BEFORE pruning/replacing the existing set', async () => {
    const a = build('build_a', 'Alpha');
    const b = build('build_b', 'Beta');
    const base = createMemoryBuildsBackend();
    await createBuildsSnapshot(base, { builds: [a], reason: 'auto', now: 1000, id: 'snap_old1', limit: 5 });
    await createBuildsSnapshot(base, { builds: [a, b], reason: 'auto', now: 2000, id: 'snap_old2', limit: 5 });
    await createBuildsSnapshot(base, { builds: [b], reason: 'auto', now: 2500, id: 'snap_old3', limit: 5 });
    const originalKeys = [...base.raw.snapshots.keys()].sort();
    expect(originalKeys).toEqual(['snap_old1', 'snap_old2', 'snap_old3']);

    const wrap = (overrides: Partial<BuildsIdbBackend> & { deleteCalls?: string[]; putCalls?: number }) => {
      const deleteCalls = overrides.deleteCalls ?? [];
      let putCalls = 0;
      const backend: BuildsIdbBackend = {
        kind: 'memory',
        open: () => base.open(),
        readRaw: () => base.readRaw(),
        writeBatch: (batch) => base.writeBatch(batch),
        readSnapshots: () => base.readSnapshots(),
        writeSnapshots: (records) => base.writeSnapshots(records),
        putSnapshots: async (records) => {
          putCalls += 1;
          if (overrides.putSnapshots) return overrides.putSnapshots(records);
          await base.putSnapshots?.(records);
        },
        deleteSnapshots: async (ids) => {
          deleteCalls.push(...ids);
          if (overrides.deleteSnapshots) return overrides.deleteSnapshots(ids);
          await base.deleteSnapshots?.(ids);
        },
        clearBuildsAndMeta: () => base.clearBuildsAndMeta(),
        clearAll: () => base.clearAll(),
      };
      return { backend, deleteCalls, putCalls: () => putCalls };
    };

    // 1) put failure: existing snapshots untouched, no prune attempted.
    {
      const wrapped = wrap({ putSnapshots: async () => { throw new Error('blocked'); } });
      expect(await createBuildsSnapshot(wrapped.backend, {
        builds: [a], reason: 'before-delete', now: 3000, id: 'snap_new',
      })).toBeNull();
      expect(wrapped.deleteCalls).toEqual([]);
      expect([...base.raw.snapshots.keys()].sort()).toEqual(originalKeys);
    }

    // 2) new-record verification failure (tampered readback): old set still present, no prune.
    {
      const wrapped = wrap({
        putSnapshots: async (records) => {
          const tampered = { ...records[0], label: 'Tampered' } as BuildsSnapshot;
          await base.putSnapshots?.([tampered]);
        },
      });
      expect(await createBuildsSnapshot(wrapped.backend, {
        builds: [a], reason: 'before-delete', now: 3000, id: 'snap_tampered',
      })).toBeNull();
      expect(wrapped.deleteCalls).toEqual([]);
      expect(base.raw.snapshots.has('snap_old1')).toBe(true);
      expect(base.raw.snapshots.has('snap_old2')).toBe(true);
      expect(base.raw.snapshots.has('snap_old3')).toBe(true);
      // clean up the tampered record for the next scenario
      base.raw.snapshots.delete('snap_tampered');
    }

    // 3) prune failure: old snapshots are not cleared/replaced (still present + verified new one).
    {
      const wrapped = wrap({ deleteSnapshots: async () => { throw new Error('prune blocked'); } });
      expect(await createBuildsSnapshot(wrapped.backend, {
        builds: [a], reason: 'before-delete', now: 3000, id: 'snap_new',
      })).toBeNull();
      expect(wrapped.deleteCalls).toEqual(['snap_old1']);
      expect(base.raw.snapshots.has('snap_old1')).toBe(true);
      expect(base.raw.snapshots.has('snap_old2')).toBe(true);
      expect(base.raw.snapshots.has('snap_old3')).toBe(true);
      expect(base.raw.snapshots.has('snap_new')).toBe(true);
      base.raw.snapshots.delete('snap_new');
    }

    // 4) success path: new verified record + prune to 3, label/verify helpers work.
    const created = await createBuildsSnapshot(base, {
      builds: [a], reason: 'before-delete', now: 3000, id: 'snap_ok',
    });
    expect(created).toMatchObject({ id: 'snap_ok', reason: 'before-delete', label: 'Before delete' });
    expect(await base.readSnapshots()).toHaveLength(3);
    expect(verifyBuildsSnapshotRecord(await base.readSnapshots(), created!)).toEqual({ ok: true });
    expect(verifyBuildsSnapshotRecord(await base.readSnapshots(), { ...created!, label: 'Nope' }).ok).toBe(false);
  });

  it('migrates legacy snapshots atomically into the separate snapshot backend (idempotent, verified)', async () => {
    const a = build('build_a', 'Alpha');
    const b = build('build_b', 'Beta');
    const source = createMemoryBuildsBackend();
    const legacy1 = await createBuildsSnapshot(source, {
      builds: [a], reason: 'auto', now: 1000, id: 'snap_legacy1',
    });
    const legacy2 = await createBuildsSnapshot(source, {
      builds: [a, b], reason: 'before-import', now: 2000, id: 'snap_legacy2',
    });
    const existing = await createBuildsSnapshot(createMemoryBuildsBackend(), {
      builds: [b], reason: 'before-restore', now: 500, id: 'snap_existing',
    });
    const legacyStore = { records: [legacy1!, legacy2!] as unknown[] };
    const legacy = {
      readLegacy: async () => legacyStore.records,
      clearLegacy: async () => { legacyStore.records = []; },
    };
    const target = createMemoryBuildsBackend({
      snapshots: [['snap_existing', existing!]],
    });
    const first = await migrateLegacySnapshots(legacy, target);
    expect(first).toEqual({ migrated: 2, cleared: true });
    expect(legacyStore.records).toEqual([]);
    const migrated = await listBuildsSnapshots(target);
    expect(migrated.map((snap) => snap.id)).toEqual(['snap_legacy2', 'snap_legacy1', 'snap_existing']);
    expect(migrated.find((snap) => snap.id === 'snap_legacy2')).toMatchObject({
      reason: 'before-import', label: 'Before import', createdAt: 2000,
    });
    expect(migrated.find((snap) => snap.id === 'snap_legacy1')?.builds).toEqual([a]);
    expect(migrated.find((snap) => snap.id === 'snap_existing')?.builds).toEqual([b]);

    // Idempotent second run: legacy store is empty, snapshot set untouched.
    expect(await migrateLegacySnapshots(legacy, target)).toEqual({ migrated: 0, cleared: false });
    expect((await listBuildsSnapshots(target)).map((snap) => snap.id))
      .toEqual(['snap_legacy2', 'snap_legacy1', 'snap_existing']);

    // Crash between write and clear (same ids already present) dedupes, then clears.
    const retryLegacy = { records: [legacy1!, legacy2!] as unknown[], cleared: false };
    const retry = await migrateLegacySnapshots(
      { readLegacy: async () => retryLegacy.records, clearLegacy: async () => { retryLegacy.cleared = true; retryLegacy.records = []; } },
      target,
    );
    expect(retry).toEqual({ migrated: 0, cleared: true });
    expect(retryLegacy.cleared).toBe(true);
    expect(await target.readSnapshots()).toHaveLength(3);

    // Verification failure never clears the legacy store.
    const failing = { records: [legacy1!] as unknown[], cleared: false };
    const badTarget = {
      readSnapshots: async () => [],
      writeSnapshots: async () => { /* drop write */ },
    };
    const failed = await migrateLegacySnapshots(
      { readLegacy: async () => failing.records, clearLegacy: async () => { failing.cleared = true; } },
      badTarget,
    );
    expect(failed).toEqual({ migrated: 0, cleared: false });
    expect(failing.cleared).toBe(false);
    expect(failing.records).toHaveLength(1);
  });
});

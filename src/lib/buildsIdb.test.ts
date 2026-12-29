import { afterEach, describe, expect, it } from 'vitest';
import {
  BUILDS_DB_BUILDS_STORE, BUILDS_DB_META_STORE, BUILDS_DB_MIGRATION_KEY, BUILDS_DB_NAME, BUILDS_DB_ORDER_KEY,
  BUILDS_DB_SNAPSHOTS_STORE, BUILDS_DB_VERSION, clearBuildsDatabase, computeBuildsDbStats,
  createIndexedDbBuildsBackend, createMemoryBuildsBackend, isBuildsDbMarker, makeBuildsDbMarker,
  parseBuildsDbRaw, readBuildsDbStats, replaceAllBuildsInDb, resetBuildsIdbForTests,
  serializeBuildsDbRawForBackup, setBuildsIdbBackendForTests, verifyBuildsDbContent,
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

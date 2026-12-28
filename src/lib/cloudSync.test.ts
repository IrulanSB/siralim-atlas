import { describe, expect, it } from 'vitest';
import type {
  AccountApiResult, CloudBuildDeleteResult, CloudBuildImportResult, CloudBuildItem, CloudBuildList,
  CloudBuildPutInput, CloudBuildPutResult,
} from './accountApi';
import {
  CLOUD_SYNC_STORAGE_KEY,
  applyLocalMutations,
  buildSizeBytes,
  classifyCloudError,
  cloudItemToBuild,
  createEmptyCloudSyncState,
  derivePendingChanges,
  dismissUploadPrompt,
  ensureSyncStateForAccount,
  getLocalOnlyBuilds,
  getUploadCandidates,
  hashBuild,
  loadCloudSyncState,
  resolveCloudConflict,
  runCloudSync,
  saveCloudSyncState,
  uploadLocalBuildsToCloud,
  validateBuildForCloud,
  type CloudSyncApi,
  type CloudSyncHost,
  type CloudSyncState,
} from './cloudSync';
import type { Build, PartySlot } from './types';

// ---------------------------------------------------------------------------
// Fixtures + fake server
// ---------------------------------------------------------------------------

const T0 = Date.parse('2026-12-27T10:00:00.000Z');
const isoAt = (offsetSeconds: number) => new Date(T0 + offsetSeconds * 1000).toISOString();

function makeSlot(id: string): PartySlot {
  return {
    id: `slot_${id}`,
    creatureId: null,
    fusionId: null,
    artifact: { typeId: null, tier: 1, extraUpgrade: false, statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: null },
    artifactTraitId: null,
    nether: { enabled: false, rarity: 0, traitIds: [null, null, null], spellIds: [null, null, null], extraGemSlots: 0, note: '' },
    gems: Array.from({ length: 3 }, () => ({ spellId: null, tier: 1, propertyIds: [null, null, null] })),
    notes: '',
  };
}

function makeBuild(id: string, name: string, overrides: Partial<Build> = {}): Build {
  return {
    id,
    name,
    createdAt: isoAt(0),
    updatedAt: isoAt(0),
    dataVersion: '2026-12-19',
    notes: '',
    specializationId: null,
    party: Array.from({ length: 6 }, (_, i) => makeSlot(`${id}_${i}`)),
    perkRanks: {},
    anointments: [],
    ascensionAllSpecs: false,
    relics: [],
    cardTargets: {},
    guildTargets: {},
    ...overrides,
  };
}

function cloneBuild(build: Build): Build {
  return JSON.parse(JSON.stringify(build)) as Build;
}

function makeCloudItem(build: Build, version = 1, updatedAt = isoAt(version * 10), deletedAt: string | null = null): CloudBuildItem {
  return {
    id: build.id,
    title: build.name,
    build: deletedAt ? null : (cloneBuild(build) as unknown as Record<string, unknown>),
    meta: deletedAt ? null : {},
    version,
    createdAt: isoAt(0),
    updatedAt,
    deletedAt,
  };
}

interface FailEntry {
  op: 'listBuilds' | 'putBuild' | 'deleteBuild' | 'importBuilds';
  id?: string;
  result: AccountApiResult<never>;
}

interface FakeApi {
  api: CloudSyncApi;
  items: Map<string, CloudBuildItem>;
  calls: { op: string; id?: string; input?: unknown }[];
  failNext: (op: FailEntry['op'], result: AccountApiResult<never>, id?: string) => void;
  tick: () => string;
}

function makeFakeApi(seed: CloudBuildItem[] = []): FakeApi {
  let clock = 100;
  const tick = () => isoAt(clock++);
  const items = new Map<string, CloudBuildItem>();
  for (const item of seed) items.set(item.id, { ...item });
  const calls: { op: string; id?: string; input?: unknown }[] = [];
  const failures: FailEntry[] = [];
  const takeFailure = (op: FailEntry['op'], id?: string) => {
    const index = failures.findIndex((entry) => entry.op === op && (entry.id === undefined || entry.id === id));
    if (index < 0) return null;
    const [entry] = failures.splice(index, 1);
    return entry.result;
  };
  const conflict = (server: CloudBuildItem): AccountApiResult<never> => ({
    ok: false, error: 'version_conflict', message: 'Version conflict', status: 409, server,
  });

  const api: CloudSyncApi = {
    listBuilds: async (params): Promise<AccountApiResult<CloudBuildList>> => {
      calls.push({ op: 'listBuilds', input: params });
      const fail = takeFailure('listBuilds');
      if (fail) return fail;
      const since = params.since ?? null;
      const list = Array.from(items.values())
        .filter((item) => !since || item.updatedAt >= since)
        .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt) || a.id.localeCompare(b.id))
        .map((item) => ({ ...item }));
      const latest = Array.from(items.values()).reduce<string | null>((max, item) => (
        !max || item.updatedAt > max ? item.updatedAt : max
      ), null);
      return {
        ok: true, status: 200,
        data: { items: list, latestUpdatedAt: latest, hasMore: false, nextSince: null },
      };
    },
    putBuild: async (id, input): Promise<AccountApiResult<CloudBuildPutResult>> => {
      calls.push({ op: 'putBuild', id, input });
      const fail = takeFailure('putBuild', id);
      if (fail) return fail;
      const existing = items.get(id);
      const payload = input as CloudBuildPutInput;
      if (payload.baseVersion === undefined || payload.baseVersion === null) {
        if (existing) return conflict(existing);
        const item: CloudBuildItem = {
          id,
          title: payload.title,
          build: JSON.parse(JSON.stringify(payload.build)) as Record<string, unknown>,
          meta: payload.meta ?? {},
          version: 1,
          createdAt: tick(),
          updatedAt: tick(),
          deletedAt: null,
        };
        items.set(id, item);
        return { ok: true, status: 201, data: { created: true, item: { ...item } } };
      }
      if (!existing) {
        return { ok: false, error: 'build_not_found', message: 'Not found', status: 404 };
      }
      if (existing.deletedAt || existing.version !== payload.baseVersion) return conflict(existing);
      const item: CloudBuildItem = {
        id,
        title: payload.title,
        build: JSON.parse(JSON.stringify(payload.build)) as Record<string, unknown>,
        meta: payload.meta ?? {},
        version: existing.version + 1,
        createdAt: existing.createdAt,
        updatedAt: tick(),
        deletedAt: null,
      };
      items.set(id, item);
      return { ok: true, status: 200, data: { created: false, item: { ...item } } };
    },
    deleteBuild: async (id, input): Promise<AccountApiResult<CloudBuildDeleteResult>> => {
      calls.push({ op: 'deleteBuild', id, input });
      const fail = takeFailure('deleteBuild', id);
      if (fail) return fail;
      const existing = items.get(id);
      if (!existing) return { ok: false, error: 'build_not_found', message: 'Not found', status: 404 };
      if (existing.deletedAt) {
        return { ok: true, status: 200, data: { alreadyDeleted: true, item: { ...existing } } };
      }
      if (input?.baseVersion !== undefined && input.baseVersion !== null && existing.version !== input.baseVersion) {
        return conflict(existing);
      }
      const item: CloudBuildItem = {
        ...existing,
        build: null,
        meta: null,
        version: existing.version + 1,
        updatedAt: tick(),
        deletedAt: tick(),
      };
      items.set(id, item);
      return { ok: true, status: 200, data: { alreadyDeleted: false, item: { ...item } } };
    },
    importBuilds: async (batch): Promise<AccountApiResult<CloudBuildImportResult>> => {
      calls.push({ op: 'importBuilds', input: batch });
      const fail = takeFailure('importBuilds');
      if (fail) return fail;
      const created: CloudBuildItem[] = [];
      const skipped: CloudBuildImportResult['skipped'] = [];
      for (const entry of batch) {
        const existing = items.get(entry.id);
        if (existing) {
          skipped.push({ id: entry.id, reason: existing.deletedAt ? 'deleted' : 'exists', server: { ...existing } });
          continue;
        }
        const item: CloudBuildItem = {
          id: entry.id,
          title: entry.title,
          build: JSON.parse(JSON.stringify(entry.build)) as Record<string, unknown>,
          meta: entry.meta ?? {},
          version: 1,
          createdAt: tick(),
          updatedAt: tick(),
          deletedAt: null,
        };
        items.set(entry.id, item);
        created.push({ ...item });
      }
      return {
        ok: true,
        status: 200,
        data: { created, skipped, counts: { received: batch.length, created: created.length, skipped: skipped.length } },
      };
    },
  };
  return {
    api, items, calls, tick,
    failNext: (op, result, id) => { failures.push({ op, id, result }); },
  };
}

function makeHost(
  api: CloudSyncApi,
  accountId: string,
  state: CloudSyncState,
  builds: Build[],
  limits?: CloudSyncHost['limits'],
): CloudSyncHost & { builds: Build[]; saved: CloudSyncState[] } {
  const host = {
    accountId,
    api,
    state,
    builds,
    saved: [] as CloudSyncState[],
    limits,
    saveState(next: CloudSyncState) { host.state = next; host.saved.push(next); },
    readBuilds: () => host.builds,
    applyMutations(mutations: Parameters<CloudSyncHost['applyMutations']>[0]) {
      host.builds = applyLocalMutations(host.builds, mutations);
      return true;
    },
    now: () => T0 + 500_000,
  };
  return host;
}

const ACCOUNT = 'usr_account_1';
const ID_A = 'build_0001';
const ID_B = 'build_0002';
const ID_C = 'build_0003';

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

describe('cloudSync helpers', () => {
  it('hashes build content deterministically and round-trips server items', () => {
    const build = makeBuild(ID_A, 'Alpha');
    const reordered = { ...build, party: build.party.map((slot) => ({ ...slot })) };
    expect(hashBuild(build)).toBe(hashBuild(reordered));
    expect(hashBuild(build)).not.toBe(hashBuild({ ...build, name: 'Changed' }));
    expect(buildSizeBytes(build)).toBeGreaterThan(100);

    const item = makeCloudItem(build, 3);
    const parsed = cloudItemToBuild(item);
    expect(parsed).not.toBeNull();
    expect(parsed?.id).toBe(ID_A);
    expect(hashBuild(parsed!)).toBe(hashBuild(build));
    expect(cloudItemToBuild(makeCloudItem(build, 4, isoAt(40), isoAt(40)))).toBeNull();
  });

  it('validates build ids/sizes for cloud upload', () => {
    expect(validateBuildForCloud(makeBuild(ID_A, 'Alpha')).ok).toBe(true);
    expect(validateBuildForCloud(makeBuild('short', 'Alpha')).kind).toBe('invalid');
    const huge = makeBuild(ID_A, 'Huge', { notes: 'x'.repeat(140_000) });
    const validation = validateBuildForCloud(huge);
    expect(validation.ok).toBe(false);
    expect(validation.kind).toBe('oversized');
    expect(validation.message).toMatch(/Too large/);
  });

  it('loads/saves sync state and resets when the account changes', () => {
    const entries = new Map<string, string>();
    const storage = {
      getItem: (k: string) => entries.get(k) ?? null,
      setItem: (k: string, v: string) => { entries.set(k, v); },
      removeItem: (k: string) => { entries.delete(k); },
    };
    const state = createEmptyCloudSyncState(ACCOUNT);
    state.builds[ID_A] = { version: 2, hash: 'abc', serverUpdatedAt: isoAt(1), deleted: false };
    state.cursor = isoAt(20);
    state.uploadPromptPending = true;
    state.dismissed[ID_B] = true;
    state.conflicts[ID_C] = {
      id: ID_C, title: 'C', local: null, server: makeCloudItem(makeBuild(ID_C, 'C'), 2), reason: 'delete_conflict', detectedAt: isoAt(5),
    };
    saveCloudSyncState(state, storage);
    expect(entries.has(CLOUD_SYNC_STORAGE_KEY)).toBe(true);
    const loaded = loadCloudSyncState(storage, ACCOUNT);
    expect(loaded).toEqual(state);
    expect(loadCloudSyncState(storage, 'usr_other').accountId).toBe('usr_other');
    expect(loadCloudSyncState(storage, 'usr_other').builds).toEqual({});
    expect(ensureSyncStateForAccount(state, ACCOUNT)).toBe(state);
    expect(ensureSyncStateForAccount(state, 'usr_other').accountId).toBe('usr_other');
  });

  it('classifies quota / oversized / retryable / auth errors with clear messages', () => {
    expect(classifyCloudError({ ok: false, error: 'build_quota_exceeded', status: 409 })).toMatchObject({
      kind: 'quota', retryable: false,
    });
    expect(classifyCloudError({ ok: false, error: 'storage_quota_exceeded', status: 413 }).message).toMatch(/2 MB/);
    expect(classifyCloudError({ ok: false, error: 'build_too_large', status: 413 }).kind).toBe('oversized');
    expect(classifyCloudError({ ok: false, error: 'network_error', network: true })).toMatchObject({ kind: 'retryable', retryable: true });
    expect(classifyCloudError({ ok: false, error: 'rate_limited', status: 429, retryAfter: 5 })).toMatchObject({ kind: 'retryable', retryable: true });
    expect(classifyCloudError({ ok: false, error: 'invalid_session', status: 401 })).toMatchObject({ kind: 'auth', retryable: false });
    expect(classifyCloudError({ ok: false, error: 'version_conflict', status: 409, server: makeCloudItem(makeBuild(ID_A, 'A')) }).kind).toBe('conflict');
  });
});

// ---------------------------------------------------------------------------
// Initial login: pull + upload prompt (never silent)
// ---------------------------------------------------------------------------

describe('cloudSync initial login + upload prompt', () => {
  it('pulls remote builds and prompts before uploading existing local builds', async () => {
    const localA = makeBuild(ID_A, 'Local A');
    expect(getUploadCandidates(createEmptyCloudSyncState(ACCOUNT), [localA])).toHaveLength(1);
    const remote = makeBuild(ID_B, 'Remote B');
    const fake = makeFakeApi([makeCloudItem(remote, 1, isoAt(50))]);
    const host = makeHost(fake.api, ACCOUNT, createEmptyCloudSyncState(), [cloneBuild(localA)]);

    const result = await runCloudSync(host);

    expect(result.status).toBe('ok');
    expect(result.promptPending).toBe(true);
    expect(host.state.initialized).toBe(true);
    expect(host.state.uploadPromptPending).toBe(true);
    expect(host.state.cursor).toBe(isoAt(50));
    // Remote build was pulled into the local library.
    expect(host.builds.map((b) => b.id).sort()).toEqual([ID_A, ID_B]);
    expect(hashBuild(host.builds.find((b) => b.id === ID_B)!)).toBe(hashBuild(remote));
    // No silent uploads: only listBuilds was called, never PUT/import.
    expect(fake.calls.map((c) => c.op)).toEqual(['listBuilds']);
    // Pending is blocked while the prompt is open; candidates list the device-only build with size.
    expect(derivePendingChanges(host.state, host.builds).pendingCount).toBe(0);
    const candidates = getUploadCandidates(host.state, host.builds);
    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toMatchObject({ id: ID_A, title: 'Local A', status: 'ready' });
    expect(candidates[0].sizeBytes).toBe(buildSizeBytes(localA));
  });

  it('skips the prompt when no local builds are device-only (including identical server copies)', async () => {
    const local = makeBuild(ID_A, 'Same');
    const fake = makeFakeApi([makeCloudItem(local, 2)]);
    const host = makeHost(fake.api, ACCOUNT, createEmptyCloudSyncState(), [cloneBuild(local)]);
    const result = await runCloudSync(host);
    expect(result.status).toBe('ok');
    expect(result.promptPending).toBe(false);
    expect(host.state.uploadPromptPending).toBe(false);
    expect(host.state.builds[ID_A]).toMatchObject({ version: 2, deleted: false });
    expect(host.state.conflicts).toEqual({});
    expect(fake.calls.filter((c) => c.op === 'putBuild')).toHaveLength(0);

    const emptyFake = makeFakeApi();
    const emptyHost = makeHost(emptyFake.api, ACCOUNT, createEmptyCloudSyncState(), []);
    const empty = await runCloudSync(emptyHost);
    expect(empty.promptPending).toBe(false);
    expect(emptyHost.state.initialized).toBe(true);
  });

  it('Not now keeps candidates device-local and new builds still sync', async () => {
    const localA = makeBuild(ID_A, 'Local A');
    const fake = makeFakeApi();
    const host = makeHost(fake.api, ACCOUNT, createEmptyCloudSyncState(), [cloneBuild(localA)]);
    await runCloudSync(host);

    dismissUploadPrompt(host);
    expect(host.state.uploadPromptPending).toBe(false);
    expect(host.state.dismissed[ID_A]).toBe(true);
    expect(getUploadCandidates(host.state, host.builds)).toHaveLength(0);
    expect(getLocalOnlyBuilds(host.state, host.builds).map((c) => c.id)).toEqual([ID_A]);
    expect(derivePendingChanges(host.state, host.builds).pendingCount).toBe(0);

    const localB = makeBuild(ID_B, 'New B');
    host.builds = [...host.builds, cloneBuild(localB)];
    expect(derivePendingChanges(host.state, host.builds).newIds).toEqual([ID_B]);
    await runCloudSync(host);
    expect(fake.calls.filter((c) => c.op === 'putBuild').map((c) => c.id)).toEqual([ID_B]);
    expect(fake.calls.some((c) => c.op === 'putBuild' && c.id === ID_A)).toBe(false);
    expect(host.state.builds[ID_B]?.version).toBe(1);
    expect(host.state.builds[ID_A]).toBeUndefined();
  });

  it('uploadLocalBuildsToCloud imports ready builds, reports oversized skips, and dedupes by id', async () => {
    const localA = makeBuild(ID_A, 'Local A');
    const oversized = makeBuild(ID_B, 'Too Big', { notes: 'x'.repeat(140_000) });
    const largeSize = buildSizeBytes(oversized);
    const fake = makeFakeApi();
    const host = makeHost(fake.api, ACCOUNT, createEmptyCloudSyncState(), [cloneBuild(localA), cloneBuild(oversized)]);
    await runCloudSync(host);
    expect(host.state.uploadPromptPending).toBe(true);

    const result = await uploadLocalBuildsToCloud(host);
    expect(result.status).toBe('ok');
    expect(result.uploaded).toEqual([{ id: ID_A, title: 'Local A', version: 1 }]);
    expect(result.skipped).toHaveLength(1);
    expect(result.skipped[0]).toMatchObject({ id: ID_B, title: 'Too Big', reason: 'oversized' });
    expect(result.skipped[0].message).toMatch(/Too large/);
    expect(fake.calls.filter((c) => c.op === 'importBuilds')).toHaveLength(1);
    const batch = fake.calls.find((c) => c.op === 'importBuilds')!.input as { id: string; title: string }[];
    expect(batch.map((item) => item.id)).toEqual([ID_A]);
    expect(host.state.uploadPromptPending).toBe(false);
    expect(host.state.builds[ID_A]).toMatchObject({ version: 1 });
    expect(host.state.failed[ID_B]).toMatchObject({ kind: 'oversized' });
    expect(host.state.failed[ID_B].message).toMatch(/Too large/);
    expect(getLocalOnlyBuilds(host.state, host.builds, { limits: { maxBuildBytes: largeSize + 1 } }).map((c) => c.id))
      .toEqual([ID_B]);
    expect(derivePendingChanges(host.state, host.builds).pendingCount).toBe(0);

    // Same content already on the server under the same id: dedupe (no conflict).
    const dupBuild = makeBuild(ID_C, 'Dup');
    const dupServer = makeCloudItem(dupBuild, 3);
    const dupFake = makeFakeApi([dupServer]);
    const dupHost = makeHost(dupFake.api, ACCOUNT, { ...createEmptyCloudSyncState(ACCOUNT), initialized: true }, [cloneBuild(dupBuild)]);
    const dup = await uploadLocalBuildsToCloud(dupHost);
    expect(dup.uploaded).toEqual([]);
    expect(dup.skipped[0]).toMatchObject({ id: ID_C, reason: 'exists' });
    expect(dup.conflicts).toBe(0);
    expect(dupHost.state.builds[ID_C]).toMatchObject({ version: 3 });

    // Different content under an existing id: report a conflict instead of overwriting.
    const differLocal = makeBuild(ID_A, 'Different local');
    const differServer = makeCloudItem(makeBuild(ID_A, 'Server copy'), 4);
    const differFake = makeFakeApi([differServer]);
    const differHost = makeHost(differFake.api, ACCOUNT, { ...createEmptyCloudSyncState(ACCOUNT), initialized: true }, [cloneBuild(differLocal)]);
    const differ = await uploadLocalBuildsToCloud(differHost);
    expect(differ.conflicts).toBe(1);
    expect(differ.skipped[0]).toMatchObject({ id: ID_A, reason: 'conflict' });
    expect(differHost.state.conflicts[ID_A]).toMatchObject({ id: ID_A, reason: 'id_exists' });
    expect(differHost.state.conflicts[ID_A].server.version).toBe(4);
    expect(differFake.calls.filter((c) => c.op === 'putBuild')).toHaveLength(0);
  });

  it('reports server quota errors on upload with a clear message', async () => {
    const local = makeBuild(ID_A, 'Local A');
    const fake = makeFakeApi();
    fake.failNext('importBuilds', {
      ok: false, error: 'build_quota_exceeded', message: 'Too many builds', status: 409,
    });
    const host = makeHost(fake.api, ACCOUNT, createEmptyCloudSyncState(), [cloneBuild(local)]);
    await runCloudSync(host);
    const result = await uploadLocalBuildsToCloud(host);
    expect(result.status).toBe('ok');
    expect(result.uploaded).toEqual([]);
    expect(result.skipped[0]).toMatchObject({ id: ID_A, reason: 'build_quota_exceeded' });
    expect(result.skipped[0].message).toMatch(/50 active builds/);
    expect(host.state.failed[ID_A]).toMatchObject({ kind: 'quota' });
    expect(host.state.uploadPromptPending).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Pull merge + conflict detection
// ---------------------------------------------------------------------------

describe('cloudSync pull merge + conflict detection', () => {
  async function syncedState(local: Build, server: CloudBuildItem[]) {
    const fake = makeFakeApi(server);
    const host = makeHost(fake.api, ACCOUNT, createEmptyCloudSyncState(), [cloneBuild(local)]);
    await runCloudSync(host);
    if (host.state.uploadPromptPending) dismissUploadPrompt(host);
    host.state = { ...host.state, dismissed: {} };
    return { fake, host };
  }

  it('applies clean remote updates and tombstones to local builds', async () => {
    const base = makeBuild(ID_A, 'Base');
    const fake = makeFakeApi([makeCloudItem(base, 1, isoAt(10))]);
    const host = makeHost(fake.api, ACCOUNT, createEmptyCloudSyncState(), [cloneBuild(base)]);
    await runCloudSync(host);
    expect(host.state.builds[ID_A]).toMatchObject({ version: 1, deleted: false });

    const updated = makeBuild(ID_A, 'Remote Renamed');
    fake.items.set(ID_A, makeCloudItem(updated, 2, fake.tick()));
    const run2 = await runCloudSync(host);
    expect(run2.pulled).toBe(1);
    expect(run2.pushed).toBe(0);
    expect(host.builds[0].name).toBe('Remote Renamed');
    expect(host.state.builds[ID_A]).toMatchObject({ version: 2, hash: hashBuild(updated) });
    expect(fake.calls.filter((c) => c.op === 'putBuild')).toHaveLength(0);

    fake.items.set(ID_A, {
      ...fake.items.get(ID_A)!, build: null, meta: null, version: 3, updatedAt: fake.tick(), deletedAt: fake.tick(),
    });
    const run3 = await runCloudSync(host);
    expect(run3.status).toBe('ok');
    expect(host.builds).toEqual([]);
    expect(host.state.builds[ID_A]).toMatchObject({ version: 3, deleted: true, hash: '' });
  });

  it('records a conflict instead of overwriting when local and remote both changed', async () => {
    const base = makeBuild(ID_A, 'Base');
    const { fake, host } = await syncedState(base, [makeCloudItem(base, 1, isoAt(10))]);
    const localEdit = makeBuild(ID_A, 'Local Edit');
    host.builds = [cloneBuild(localEdit)];
    const remoteEdit = makeBuild(ID_A, 'Remote Edit');
    fake.items.set(ID_A, makeCloudItem(remoteEdit, 2, fake.tick()));

    const result = await runCloudSync(host);
    expect(result.status).toBe('ok');
    expect(result.conflicts).toBe(1);
    expect(host.state.conflicts[ID_A]).toMatchObject({ id: ID_A, reason: 'both_changed' });
    expect(host.state.conflicts[ID_A].server.version).toBe(2);
    expect(host.state.conflicts[ID_A].title).toBe('Local Edit');
    // Neither side was overwritten.
    expect(host.builds).toHaveLength(1);
    expect(host.builds[0].name).toBe('Local Edit');
    expect(fake.items.get(ID_A)?.title).toBe('Remote Edit');
    expect(fake.calls.filter((c) => c.op === 'putBuild')).toHaveLength(0);
    expect(host.state.builds[ID_A].version).toBe(1);
    expect(derivePendingChanges(host.state, host.builds).pendingCount).toBe(0);
  });

  it('adopts the newer version silently when both sides converged to identical content', async () => {
    const base = makeBuild(ID_A, 'Base');
    const { fake, host } = await syncedState(base, [makeCloudItem(base, 1, isoAt(10))]);
    const sameEdit = makeBuild(ID_A, 'Same Edit');
    host.builds = [cloneBuild(sameEdit)];
    fake.items.set(ID_A, makeCloudItem(sameEdit, 2, fake.tick()));
    const result = await runCloudSync(host);
    expect(result.conflicts).toBe(0);
    expect(host.state.conflicts).toEqual({});
    expect(host.state.builds[ID_A]).toMatchObject({ version: 2, hash: hashBuild(sameEdit) });
    expect(host.builds[0].name).toBe('Same Edit');
  });

  it('flags conflicts for an unknown id with differing content and remote tombstones', async () => {
    const local = makeBuild(ID_A, 'Device Copy');
    const server = makeCloudItem(makeBuild(ID_A, 'Cloud Copy'), 3);
    const fake = makeFakeApi([server]);
    const host = makeHost(fake.api, ACCOUNT, { ...createEmptyCloudSyncState(ACCOUNT), initialized: true }, [cloneBuild(local)]);
    const result = await runCloudSync(host);
    expect(result.conflicts).toBe(1);
    expect(host.state.conflicts[ID_A]).toMatchObject({ reason: 'id_exists' });
    expect(host.builds[0].name).toBe('Device Copy');
    expect(host.state.builds[ID_A]).toBeUndefined();

    const tombLocal = makeBuild(ID_B, 'Keep Me');
    const tombServer: CloudBuildItem = {
      ...makeCloudItem(makeBuild(ID_B, 'Gone'), 4, isoAt(70)), build: null, meta: null, deletedAt: isoAt(70),
    };
    const fake2 = makeFakeApi([tombServer]);
    const host2 = makeHost(fake2.api, ACCOUNT, { ...createEmptyCloudSyncState(ACCOUNT), initialized: true }, [cloneBuild(tombLocal)]);
    const result2 = await runCloudSync(host2);
    expect(result2.conflicts).toBe(1);
    expect(host2.state.conflicts[ID_B]).toMatchObject({ reason: 'remote_deleted' });
    expect(host2.builds.map((b) => b.id)).toEqual([ID_B]);
  });

  it('conflicts when a local deletion meets a remote edit, and both-deleted resolves cleanly', async () => {
    const base = makeBuild(ID_A, 'Base');
    const { fake, host } = await syncedState(base, [makeCloudItem(base, 1, isoAt(10))]);
    host.builds = [];
    fake.items.set(ID_A, makeCloudItem(makeBuild(ID_A, 'Remote Edit'), 2, fake.tick()));
    const result = await runCloudSync(host);
    expect(result.conflicts).toBe(1);
    expect(host.state.conflicts[ID_A]).toMatchObject({ reason: 'delete_conflict' });

    // Both deleted: local removed + remote tombstone → no conflict, no delete call.
    const baseB = makeBuild(ID_B, 'Base B');
    const fakeB = makeFakeApi([makeCloudItem(baseB, 1, isoAt(10))]);
    const hostB = makeHost(fakeB.api, ACCOUNT, createEmptyCloudSyncState(), [cloneBuild(baseB)]);
    await runCloudSync(hostB);
    hostB.builds = [];
    fakeB.items.set(ID_B, {
      ...fakeB.items.get(ID_B)!, build: null, meta: null, version: 2, updatedAt: fakeB.tick(), deletedAt: fakeB.tick(),
    });
    const runB = await runCloudSync(hostB);
    expect(runB.conflicts).toBe(0);
    expect(hostB.state.builds[ID_B]).toMatchObject({ version: 2, deleted: true });
    expect(fakeB.calls.filter((c) => c.op === 'deleteBuild')).toHaveLength(0);
  });

  it('follows pagination and stores the final cursor', async () => {
    const b1 = makeBuild(ID_A, 'Page 1');
    const b2 = makeBuild(ID_B, 'Page 2');
    const fake = makeFakeApi();
    const item1 = makeCloudItem(b1, 1, isoAt(10));
    const item2 = makeCloudItem(b2, 1, isoAt(20));
    const pages: CloudBuildList[] = [
      { items: [item1], latestUpdatedAt: isoAt(20), hasMore: true, nextSince: isoAt(10) },
      // Boundary item re-delivered (inclusive since) + next item.
      { items: [item1, item2], latestUpdatedAt: isoAt(20), hasMore: false, nextSince: null },
    ];
    const listCalls: (string | null | undefined)[] = [];
    const api: CloudSyncApi = {
      ...fake.api,
      listBuilds: async (params) => {
        listCalls.push(params.since);
        const page = pages.shift() ?? { items: [], latestUpdatedAt: isoAt(20), hasMore: false, nextSince: null };
        return { ok: true, status: 200, data: page };
      },
    };
    const host = makeHost(api, ACCOUNT, createEmptyCloudSyncState(), []);
    const result = await runCloudSync(host);
    expect(listCalls).toEqual([null, isoAt(10)]);
    expect(result.promptPending).toBe(false);
    expect(host.builds.map((build) => build.id).sort()).toEqual([ID_A, ID_B]);
    expect(host.state.cursor).toBe(isoAt(20));
    expect(host.state.builds[ID_A].version).toBe(1);
    expect(host.state.builds[ID_B].version).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Push create/edit/delete + failures
// ---------------------------------------------------------------------------

describe('cloudSync push + tombstones + failures', () => {
  it('pushes new builds as creates, edits with baseVersion, and tombstones deletes', async () => {
    const fake = makeFakeApi();
    const host = makeHost(fake.api, ACCOUNT, createEmptyCloudSyncState(), []);
    await runCloudSync(host);
    expect(host.state.initialized).toBe(true);

    const build = makeBuild(ID_A, 'Mine');
    host.builds = [cloneBuild(build)];
    const created = await runCloudSync(host);
    expect(created.pushed).toBe(1);
    const put1 = fake.calls.filter((c) => c.op === 'putBuild')[0];
    expect(put1.id).toBe(ID_A);
    expect((put1.input as CloudBuildPutInput).baseVersion).toBeUndefined();
    expect(host.state.builds[ID_A]).toMatchObject({ version: 1, hash: hashBuild(build), deleted: false });
    expect(derivePendingChanges(host.state, host.builds).pendingCount).toBe(0);

    // Unchanged second run does not PUT again.
    await runCloudSync(host);
    expect(fake.calls.filter((c) => c.op === 'putBuild')).toHaveLength(1);

    // Local edit pushes with the server version as baseVersion.
    const edited = makeBuild(ID_A, 'Mine Edited');
    host.builds = [cloneBuild(edited)];
    expect(derivePendingChanges(host.state, host.builds).changedIds).toEqual([ID_A]);
    const pushed = await runCloudSync(host);
    expect(pushed.pushed).toBe(1);
    const put2 = fake.calls.filter((c) => c.op === 'putBuild')[1];
    expect((put2.input as CloudBuildPutInput).baseVersion).toBe(1);
    expect(host.state.builds[ID_A]).toMatchObject({ version: 2, hash: hashBuild(edited) });
    expect(fake.items.get(ID_A)?.title).toBe('Mine Edited');

    // Local delete pushes an idempotent tombstone with baseVersion.
    host.builds = [];
    expect(derivePendingChanges(host.state, host.builds).deleteIds).toEqual([ID_A]);
    const deleted = await runCloudSync(host);
    expect(deleted.deleted).toBe(1);
    const del = fake.calls.filter((c) => c.op === 'deleteBuild')[0];
    expect(del.id).toBe(ID_A);
    expect(del.input).toEqual({ baseVersion: 2 });
    expect(host.state.builds[ID_A]).toMatchObject({ version: 3, deleted: true, hash: '' });
    expect(derivePendingChanges(host.state, host.builds).pendingCount).toBe(0);
    await runCloudSync(host);
    expect(fake.calls.filter((c) => c.op === 'deleteBuild')).toHaveLength(1);
  });

  it('409 version_conflict on PUT records a conflict without overwriting local or remote', async () => {
    const fake = makeFakeApi();
    const host = makeHost(fake.api, ACCOUNT, createEmptyCloudSyncState(), []);
    await runCloudSync(host);

    const local = makeBuild(ID_A, 'Local New');
    host.builds = [cloneBuild(local)];
    const remote = makeBuild(ID_A, 'Server Existing');
    fake.items.set(ID_A, makeCloudItem(remote, 2));
    const result = await runCloudSync(host);
    expect(result.status).toBe('ok');
    expect(result.conflicts).toBe(1);
    expect(host.state.conflicts[ID_A]).toMatchObject({ reason: 'id_exists' });
    expect(host.state.conflicts[ID_A].server.version).toBe(2);
    expect(host.builds[0].name).toBe('Local New');
    expect(fake.items.get(ID_A)?.title).toBe('Server Existing');
    expect(host.state.builds[ID_A]).toBeUndefined();
  });

  it('409 with identical server content adopts the version silently', async () => {
    const fake = makeFakeApi();
    const host = makeHost(fake.api, ACCOUNT, { ...createEmptyCloudSyncState(ACCOUNT), initialized: true }, []);
    const build = makeBuild(ID_A, 'Same');
    host.builds = [cloneBuild(build)];
    fake.items.set(ID_A, makeCloudItem(build, 5));
    const result = await runCloudSync(host);
    // Pull sees id_exists with identical content first and links it; no PUT needed.
    expect(result.conflicts).toBe(0);
    expect(host.state.conflicts).toEqual({});
    expect(host.state.builds[ID_A]).toMatchObject({ version: 5, hash: hashBuild(build) });
  });

  it('records quota/oversized failures with clear messages and does not retry unchanged builds', async () => {
    const fake = makeFakeApi();
    fake.failNext('putBuild', {
      ok: false, error: 'storage_quota_exceeded', message: 'Storage full', status: 413,
    }, ID_A);
    const build = makeBuild(ID_A, 'Quota Build');
    const host = makeHost(fake.api, ACCOUNT, { ...createEmptyCloudSyncState(ACCOUNT), initialized: true }, [cloneBuild(build)]);
    const result = await runCloudSync(host);
    expect(result.status).toBe('ok');
    expect(result.failed).toBe(1);
    expect(host.state.failed[ID_A]).toMatchObject({ kind: 'quota' });
    expect(host.state.failed[ID_A].message).toMatch(/storage is full/i);
    expect(derivePendingChanges(host.state, host.builds).pendingCount).toBe(0);
    await runCloudSync(host);
    expect(fake.calls.filter((c) => c.op === 'putBuild')).toHaveLength(1);

    // Editing the build changes its hash and retries.
    const edited = makeBuild(ID_A, 'Quota Build Slim');
    host.builds = [cloneBuild(edited)];
    const retry = await runCloudSync(host);
    expect(retry.pushed).toBe(1);
    expect(host.state.failed[ID_A]).toBeUndefined();
    expect(host.state.builds[ID_A]).toMatchObject({ version: 1 });
  });

  it('skips oversized local builds before any network call and reports them', async () => {
    const fake = makeFakeApi();
    const huge = makeBuild(ID_A, 'Huge', { notes: 'x'.repeat(140_000) });
    const host = makeHost(fake.api, ACCOUNT, { ...createEmptyCloudSyncState(ACCOUNT), initialized: true }, [cloneBuild(huge)]);
    const result = await runCloudSync(host);
    expect(result.failed).toBe(1);
    expect(fake.calls.filter((c) => c.op === 'putBuild')).toHaveLength(0);
    expect(host.state.failed[ID_A]).toMatchObject({ kind: 'oversized' });
    expect(host.state.failed[ID_A].message).toMatch(/128 KB|Too large/);
    expect(host.builds).toHaveLength(1);
  });

  it('offline pushes stay pending and retry cleanly later', async () => {
    const fake = makeFakeApi();
    const build = makeBuild(ID_A, 'Offline Build');
    const host = makeHost(fake.api, ACCOUNT, { ...createEmptyCloudSyncState(ACCOUNT), initialized: true }, [cloneBuild(build)]);
    fake.failNext('putBuild', { ok: false, error: 'network_error', network: true, message: 'offline' }, ID_A);
    const offline = await runCloudSync(host);
    expect(offline.status).toBe('offline');
    expect(offline.error?.retryable).toBe(true);
    expect(host.builds).toHaveLength(1);
    expect(host.state.builds[ID_A]).toBeUndefined();
    expect(derivePendingChanges(host.state, host.builds).newIds).toEqual([ID_A]);

    const retry = await runCloudSync(host);
    expect(retry.status).toBe('ok');
    expect(retry.pushed).toBe(1);
    expect(host.state.builds[ID_A]).toMatchObject({ version: 1 });
  });

  it('delete conflicts keep local deletion pending for resolution; 404 clears the entry', async () => {
    const fake = makeFakeApi();
    const build = makeBuild(ID_A, 'Mine');
    const host = makeHost(fake.api, ACCOUNT, { ...createEmptyCloudSyncState(ACCOUNT), initialized: true }, [cloneBuild(build)]);
    await runCloudSync(host);
    expect(host.state.builds[ID_A].version).toBe(1);

    // Remote changes to v2 while local was deleted → DELETE baseVersion 1 conflicts.
    fake.items.set(ID_A, makeCloudItem(makeBuild(ID_A, 'Remote v2'), 2, fake.tick()));
    host.builds = [];
    const result = await runCloudSync(host);
    expect(result.conflicts).toBe(1);
    expect(host.state.conflicts[ID_A]).toMatchObject({ reason: 'delete_conflict' });
    expect(host.state.conflicts[ID_A].server.version).toBe(2);
    expect(host.state.conflicts[ID_A].local).toBeNull();
    expect(fake.items.get(ID_A)?.deletedAt).toBeNull();

    // 404 on delete (row gone server-side) clears the known entry cleanly.
    const fakeB = makeFakeApi();
    const buildB = makeBuild(ID_B, 'B');
    const hostB = makeHost(fakeB.api, ACCOUNT, { ...createEmptyCloudSyncState(ACCOUNT), initialized: true }, [cloneBuild(buildB)]);
    await runCloudSync(hostB);
    hostB.builds = [];
    fakeB.items.delete(ID_B);
    const runB = await runCloudSync(hostB);
    expect(runB.status).toBe('ok');
    expect(hostB.state.builds[ID_B]).toBeUndefined();
    expect(hostB.state.conflicts[ID_B]).toBeUndefined();
  });

  it('stops with unauthorized on 401 without touching local builds', async () => {
    const fake = makeFakeApi();
    fake.failNext('listBuilds', { ok: false, error: 'invalid_session', message: 'Session expired', status: 401 });
    const build = makeBuild(ID_A, 'Local');
    const host = makeHost(fake.api, ACCOUNT, createEmptyCloudSyncState(), [cloneBuild(build)]);
    const result = await runCloudSync(host);
    expect(result.status).toBe('unauthorized');
    expect(result.error?.retryable).toBe(false);
    expect(host.builds).toEqual([build]);
  });
});

// ---------------------------------------------------------------------------
// Conflict resolution
// ---------------------------------------------------------------------------

describe('cloudSync conflict resolution', () => {
  async function conflictSetup(local: Build | null, server: CloudBuildItem) {
    const fake = makeFakeApi([server]);
    const state: CloudSyncState = {
      ...createEmptyCloudSyncState(ACCOUNT),
      initialized: true,
      builds: {},
      conflicts: {
        [server.id]: {
          id: server.id,
          title: local?.name ?? server.title,
          local,
          server,
          reason: local ? 'both_changed' : 'delete_conflict',
          detectedAt: isoAt(1),
        },
      },
    };
    // Seed the base version as known so resolution paths are realistic.
    if (!server.deletedAt) {
      state.builds[server.id] = { version: server.version - 1, hash: 'old', serverUpdatedAt: isoAt(1), deleted: false };
    } else {
      state.builds[server.id] = { version: server.version - 1, hash: 'old', serverUpdatedAt: isoAt(1), deleted: false };
    }
    const host = makeHost(fake.api, ACCOUNT, state, local ? [cloneBuild(local)] : []);
    return { fake, host };
  }

  it('keep_local pushes the local copy with the server baseVersion and clears the conflict', async () => {
    const local = makeBuild(ID_A, 'Local Version');
    const server = makeCloudItem(makeBuild(ID_A, 'Server Version'), 2, isoAt(20));
    const { fake, host } = await conflictSetup(local, server);
    const result = await resolveCloudConflict(host, ID_A, 'keep_local');
    expect(result.status).toBe('ok');
    expect(host.state.conflicts[ID_A]).toBeUndefined();
    expect(host.builds[0].name).toBe('Local Version');
    expect(fake.items.get(ID_A)?.title).toBe('Local Version');
    expect(fake.items.get(ID_A)?.version).toBe(3);
    expect(host.state.builds[ID_A]).toMatchObject({ version: 3, hash: hashBuild(local), deleted: false });
    const put = fake.calls.find((c) => c.op === 'putBuild')!;
    expect((put.input as CloudBuildPutInput).baseVersion).toBe(2);
  });

  it('use_server replaces the local build (or removes it for a tombstone)', async () => {
    const local = makeBuild(ID_A, 'Local Version');
    const serverBuild = makeBuild(ID_A, 'Server Version');
    const server = makeCloudItem(serverBuild, 2, isoAt(20));
    const { host } = await conflictSetup(local, server);
    const result = await resolveCloudConflict(host, ID_A, 'use_server');
    expect(result.status).toBe('ok');
    expect(host.state.conflicts[ID_A]).toBeUndefined();
    expect(host.builds[0].name).toBe('Server Version');
    expect(host.state.builds[ID_A]).toMatchObject({ version: 2, hash: hashBuild(serverBuild) });

    const tombLocal = makeBuild(ID_B, 'Local');
    const tomb = { ...makeCloudItem(makeBuild(ID_B, 'Gone'), 2, isoAt(20)), build: null, meta: null, deletedAt: isoAt(20) };
    const { host: host2 } = await conflictSetup(tombLocal, tomb);
    const result2 = await resolveCloudConflict(host2, ID_B, 'use_server');
    expect(result2.status).toBe('ok');
    expect(host2.builds).toEqual([]);
    expect(host2.state.builds[ID_B]).toMatchObject({ version: 2, deleted: true, hash: '' });
  });

  it('duplicate_local keeps server under the original id and saves local content as a new pending build', async () => {
    const local = makeBuild(ID_A, 'Local Version');
    const serverBuild = makeBuild(ID_A, 'Server Version');
    const server = makeCloudItem(serverBuild, 2, isoAt(20));
    const { host } = await conflictSetup(local, server);
    const result = await resolveCloudConflict(host, ID_A, 'duplicate_local');
    expect(result.status).toBe('ok');
    expect(host.state.conflicts[ID_A]).toBeUndefined();
    expect(host.builds).toHaveLength(2);
    const original = host.builds.find((b) => b.id === ID_A)!;
    const copy = host.builds.find((b) => b.id !== ID_A)!;
    expect(original.name).toBe('Server Version');
    expect(copy.name).toBe('Local Version');
    expect(copy.id).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(host.state.builds[ID_A]).toMatchObject({ version: 2, hash: hashBuild(serverBuild) });
    expect(host.state.builds[copy.id]).toBeUndefined();
    const pending = derivePendingChanges(host.state, host.builds);
    expect(pending.newIds).toEqual([copy.id]);
  });

  it('keep_local against a server tombstone moves local content to a fresh id; local deletion deletes remote', async () => {
    const local = makeBuild(ID_A, 'Local Keep');
    const tomb = { ...makeCloudItem(makeBuild(ID_A, 'Gone'), 3, isoAt(20)), build: null, meta: null, deletedAt: isoAt(20) };
    const { fake, host } = await conflictSetup(local, tomb);
    const result = await resolveCloudConflict(host, ID_A, 'keep_local');
    expect(result.status).toBe('ok');
    expect(host.state.conflicts[ID_A]).toBeUndefined();
    expect(host.state.builds[ID_A]).toMatchObject({ version: 3, deleted: true });
    expect(host.builds).toHaveLength(1);
    expect(host.builds[0].id).not.toBe(ID_A);
    expect(host.builds[0].name).toBe('Local Keep');
    expect(derivePendingChanges(host.state, host.builds).newIds).toEqual([host.builds[0].id]);
    expect(fake.calls.filter((c) => c.op === 'putBuild')).toHaveLength(0);

    // Local deleted vs server active: keep_local deletes the remote copy.
    const serverActive = makeCloudItem(makeBuild(ID_B, 'Server B'), 4, isoAt(30));
    const { fake: fake2, host: host2 } = await conflictSetup(null, serverActive);
    const result2 = await resolveCloudConflict(host2, ID_B, 'keep_local');
    expect(result2.status).toBe('ok');
    expect(host2.state.conflicts[ID_B]).toBeUndefined();
    expect(fake2.items.get(ID_B)?.deletedAt).not.toBeNull();
    expect(host2.state.builds[ID_B]).toMatchObject({ version: 5, deleted: true });
    expect(fake2.calls.find((c) => c.op === 'deleteBuild')?.input).toEqual({ baseVersion: 4 });
  });

  it('keep_local updates the conflict when the server changes again mid-resolution', async () => {
    const local = makeBuild(ID_A, 'Local Again');
    const server = makeCloudItem(makeBuild(ID_A, 'Server v2'), 2, isoAt(20));
    const { fake, host } = await conflictSetup(local, server);
    const newer = makeCloudItem(makeBuild(ID_A, 'Server v3'), 3, isoAt(30));
    fake.failNext('putBuild', { ok: false, error: 'version_conflict', message: 'Conflict', status: 409, server: newer }, ID_A);
    const result = await resolveCloudConflict(host, ID_A, 'keep_local');
    expect(result.status).toBe('conflict');
    expect(host.state.conflicts[ID_A].server.version).toBe(3);
    expect(host.builds[0].name).toBe('Local Again');
    expect(fake.items.get(ID_A)?.version).toBe(2);
  });

  it('preserves valid slot personality through cloud item conversion and hashes it', () => {
    const build = makeBuild(ID_A, 'Cloud Personality');
    build.party[0].personality = 'personality:lazy';
    const item = makeCloudItem(build, 1);
    const converted = cloudItemToBuild(item)!;
    expect(converted.party[0].personality).toBe('personality:lazy');
    expect(hashBuild(converted)).toBe(hashBuild(cloneBuild(build)));
    const without = makeBuild(ID_A, 'Cloud Personality');
    expect(hashBuild(without)).not.toBe(hashBuild(build));

    const badItem = makeCloudItem(makeBuild(ID_A, 'Bad personality'), 1);
    (badItem.build!.party as Record<string, unknown>[])[0].personality = 5;
    const badConverted = cloudItemToBuild(badItem)!;
    expect('personality' in badConverted.party[0]).toBe(false);
  });
});

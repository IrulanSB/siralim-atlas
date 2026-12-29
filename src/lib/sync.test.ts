import { describe, expect, it, vi } from 'vitest';
import { makeTestBuild, testData, testIndex } from '../features/playbook/playbookTestFixtures';
import type {
  AccountApiResult, CloudBuildDeleteResult, CloudBuildImportResult, CloudBuildItem, CloudBuildList,
  CloudBuildPutInput, CloudBuildPutResult,
} from './accountApi';
import { createEmptyBuild, validateBuild } from './build';
import { migrateLegacyBuild, migrateStoredBuilds, normalizeOriginSharedId, stripLegacyCommunityNotes } from './buildMigration';
import {
  CLOUD_SYNC_STORAGE_KEY, applyLocalMutations, buildSizeBytes, classifyCloudError, cloudItemToBuild,
  createEmptyCloudSyncState, derivePendingChanges, dismissUploadPrompt, ensureSyncStateForAccount,
  getLocalOnlyBuilds, getUploadCandidates, hashBuild, loadCloudSyncState, resolveCloudConflict, runCloudSync,
  saveCloudSyncState, uploadLocalBuildsToCloud, validateBuildForCloud,
} from './cloudSync';
import type { CloudSyncApi, CloudSyncHost, CloudSyncState } from './cloudSync';
import { computeSimulatedEvidence, evidenceBarPct, hasUsableEvidence } from './communityEvidence';
import { fetchAtlasPending, fetchAtlasSubmissionFeed, fetchLiveSharedBuilds, mergeSharedBuilds, sharedRecordFromSubmission } from './iruApi';
import type { AtlasSubmissionDetail } from './iruApi';
import { SHARED_STAGE_FILTERS, sharedBuildById, sharedBuildEntry, sharedBuildsOf, sharedOriginOf, sharedSpecLabel, stageFilterFor } from './sharedBuilds';
import type { AppData, Build, PartySlot, SharedBuildRecord } from './types';
import { testEnv } from './advisor/testFixtures';

const { data, index } = testEnv();
const T0 = Date.parse('2026-12-27T10:00:00.000Z');
const isoAt = (s: number) => new Date(T0 + s * 1000).toISOString();
const ACCOUNT = 'usr_account_1';
const ID_A = 'build_0001';
const ID_B = 'build_0002';
const ID_C = 'build_0003';

function makeSlot(id: string): PartySlot {
  return {
    id: `slot_${id}`, creatureId: null, fusionId: null,
    artifact: { typeId: null, tier: 1, extraUpgrade: false, statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: null },
    artifactTraitId: null,
    nether: { enabled: false, rarity: 0, traitIds: [null, null, null], spellIds: [null, null, null], extraGemSlots: 0, note: '' },
    gems: Array.from({ length: 3 }, () => ({ spellId: null, tier: 1, propertyIds: [null, null, null] })), notes: '',
  };
}
function makeBuild(id: string, name: string, overrides: Partial<Build> = {}): Build {
  return {
    id, name, createdAt: isoAt(0), updatedAt: isoAt(0), dataVersion: '2026-12-19', notes: '', specializationId: null,
    party: Array.from({ length: 6 }, (_, i) => makeSlot(`${id}_${i}`)), perkRanks: {}, anointments: [],
    ascensionAllSpecs: false, relics: [], cardTargets: {}, guildTargets: {}, ...overrides,
  };
}
const cloneBuild = (b: Build): Build => JSON.parse(JSON.stringify(b)) as Build;
function makeCloudItem(build: Build, version = 1, updatedAt = isoAt(version * 10), deletedAt: string | null = null): CloudBuildItem {
  return {
    id: build.id, title: build.name, build: deletedAt ? null : (cloneBuild(build) as unknown as Record<string, unknown>),
    meta: deletedAt ? null : {}, version, createdAt: isoAt(0), updatedAt, deletedAt,
  };
}
interface FailEntry { op: 'listBuilds' | 'putBuild' | 'deleteBuild' | 'importBuilds'; id?: string; result: AccountApiResult<never> }
function makeFakeApi(seed: CloudBuildItem[] = []) {
  let clock = 100;
  const tick = () => isoAt(clock++);
  const items = new Map<string, CloudBuildItem>();
  for (const item of seed) items.set(item.id, { ...item });
  const calls: { op: string; id?: string; input?: unknown }[] = [];
  const failures: FailEntry[] = [];
  const takeFailure = (op: FailEntry['op'], id?: string) => {
    const i = failures.findIndex((e) => e.op === op && (e.id === undefined || e.id === id));
    if (i < 0) return null;
    return failures.splice(i, 1)[0].result;
  };
  const conflict = (server: CloudBuildItem): AccountApiResult<never> => ({ ok: false, error: 'version_conflict', message: 'Version conflict', status: 409, server });
  const api: CloudSyncApi = {
    listBuilds: async (params) => {
      calls.push({ op: 'listBuilds', input: params });
      const fail = takeFailure('listBuilds');
      if (fail) return fail;
      const since = params.since ?? null;
      const list = Array.from(items.values())
        .filter((item) => !since || item.updatedAt >= since)
        .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt) || a.id.localeCompare(b.id))
        .map((item) => ({ ...item }));
      const latest = Array.from(items.values()).reduce<string | null>((max, item) => (!max || item.updatedAt > max ? item.updatedAt : max), null);
      return { ok: true, status: 200, data: { items: list, latestUpdatedAt: latest, hasMore: false, nextSince: null } };
    },
    putBuild: async (id, input) => {
      calls.push({ op: 'putBuild', id, input });
      const fail = takeFailure('putBuild', id);
      if (fail) return fail;
      const existing = items.get(id);
      const payload = input as CloudBuildPutInput;
      if (payload.baseVersion === undefined || payload.baseVersion === null) {
        if (existing) return conflict(existing);
        const item: CloudBuildItem = {
          id, title: payload.title, build: JSON.parse(JSON.stringify(payload.build)), meta: payload.meta ?? {},
          version: 1, createdAt: tick(), updatedAt: tick(), deletedAt: null,
        };
        items.set(id, item);
        return { ok: true, status: 201, data: { created: true, item: { ...item } } };
      }
      if (!existing) return { ok: false, error: 'build_not_found', message: 'Not found', status: 404 };
      if (existing.deletedAt || existing.version !== payload.baseVersion) return conflict(existing);
      const item: CloudBuildItem = {
        id, title: payload.title, build: JSON.parse(JSON.stringify(payload.build)), meta: payload.meta ?? {},
        version: existing.version + 1, createdAt: existing.createdAt, updatedAt: tick(), deletedAt: null,
      };
      items.set(id, item);
      return { ok: true, status: 200, data: { created: false, item: { ...item } } };
    },
    deleteBuild: async (id, input) => {
      calls.push({ op: 'deleteBuild', id, input });
      const fail = takeFailure('deleteBuild', id);
      if (fail) return fail;
      const existing = items.get(id);
      if (!existing) return { ok: false, error: 'build_not_found', message: 'Not found', status: 404 };
      if (existing.deletedAt) return { ok: true, status: 200, data: { alreadyDeleted: true, item: { ...existing } } };
      if (input?.baseVersion != null && existing.version !== input.baseVersion) return conflict(existing);
      const item: CloudBuildItem = { ...existing, build: null, meta: null, version: existing.version + 1, updatedAt: tick(), deletedAt: tick() };
      items.set(id, item);
      return { ok: true, status: 200, data: { alreadyDeleted: false, item: { ...item } } };
    },
    importBuilds: async (batch) => {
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
          id: entry.id, title: entry.title, build: JSON.parse(JSON.stringify(entry.build)), meta: entry.meta ?? {},
          version: 1, createdAt: tick(), updatedAt: tick(), deletedAt: null,
        };
        items.set(entry.id, item);
        created.push({ ...item });
      }
      return { ok: true, status: 200, data: { created, skipped, counts: { received: batch.length, created: created.length, skipped: skipped.length } } };
    },
  };
  return { api, items, calls, tick, failNext: (op: FailEntry['op'], result: AccountApiResult<never>, id?: string) => { failures.push({ op, id, result }); } };
}
function makeHost(api: CloudSyncApi, state: CloudSyncState, builds: Build[], limits?: CloudSyncHost['limits']) {
  const host = {
    accountId: ACCOUNT, api, state, builds, saved: [] as CloudSyncState[], limits,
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

describe('cloudSync helpers, initial prompt and upload', () => {
  it('hashes/validates builds, persists state and classifies cloud errors', () => {
    const build = makeBuild(ID_A, 'Alpha');
    expect(hashBuild(build)).toBe(hashBuild({ ...build, party: build.party.map((slot) => ({ ...slot })) }));
    expect(hashBuild(build)).not.toBe(hashBuild({ ...build, name: 'Changed' }));
    expect(buildSizeBytes(build)).toBeGreaterThan(100);
    const parsed = cloudItemToBuild(makeCloudItem(build, 3));
    expect(parsed?.id).toBe(ID_A);
    expect(hashBuild(parsed!)).toBe(hashBuild(build));
    expect(cloudItemToBuild(makeCloudItem(build, 4, isoAt(40), isoAt(40)))).toBeNull();
    expect(validateBuildForCloud(makeBuild(ID_A, 'Alpha')).ok).toBe(true);
    expect(validateBuildForCloud(makeBuild('short', 'Alpha')).kind).toBe('invalid');
    const huge = validateBuildForCloud(makeBuild(ID_A, 'Huge', { notes: 'x'.repeat(140_000) }));
    expect(huge).toMatchObject({ ok: false, kind: 'oversized' });
    expect(huge.message).toMatch(/Too large/);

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
    state.conflicts[ID_C] = { id: ID_C, title: 'C', local: null, server: makeCloudItem(makeBuild(ID_C, 'C'), 2), reason: 'delete_conflict', detectedAt: isoAt(5) };
    saveCloudSyncState(state, storage);
    expect(entries.has(CLOUD_SYNC_STORAGE_KEY)).toBe(true);
    expect(loadCloudSyncState(storage, ACCOUNT)).toEqual(state);
    expect(loadCloudSyncState(storage, 'usr_other')).toMatchObject({ accountId: 'usr_other', builds: {} });
    expect(ensureSyncStateForAccount(state, ACCOUNT)).toBe(state);
    expect(ensureSyncStateForAccount(state, 'usr_other').accountId).toBe('usr_other');

    expect(classifyCloudError({ ok: false, error: 'build_quota_exceeded', status: 409 })).toMatchObject({ kind: 'quota', retryable: false });
    expect(classifyCloudError({ ok: false, error: 'storage_quota_exceeded', status: 413 }).message).toMatch(/2 MB/);
    expect(classifyCloudError({ ok: false, error: 'build_too_large', status: 413 }).kind).toBe('oversized');
    expect(classifyCloudError({ ok: false, error: 'network_error', network: true })).toMatchObject({ kind: 'retryable', retryable: true });
    expect(classifyCloudError({ ok: false, error: 'rate_limited', status: 429, retryAfter: 5 })).toMatchObject({ kind: 'retryable', retryable: true });
    expect(classifyCloudError({ ok: false, error: 'invalid_session', status: 401 })).toMatchObject({ kind: 'auth', retryable: false });
    expect(classifyCloudError({ ok: false, error: 'version_conflict', status: 409, server: makeCloudItem(build) }).kind).toBe('conflict');
  });

  it('prompts before uploading local builds, respects Not now and uploads imports with quota/oversize handling', async () => {
    const localA = makeBuild(ID_A, 'Local A');
    expect(getUploadCandidates(createEmptyCloudSyncState(ACCOUNT), [localA])).toHaveLength(1);
    const remote = makeBuild(ID_B, 'Remote B');
    const fake = makeFakeApi([makeCloudItem(remote, 1, isoAt(50))]);
    const host = makeHost(fake.api, createEmptyCloudSyncState(), [cloneBuild(localA)]);
    const result = await runCloudSync(host);
    expect(result).toMatchObject({ status: 'ok', promptPending: true });
    expect(host.state).toMatchObject({ initialized: true, uploadPromptPending: true, cursor: isoAt(50) });
    expect(host.builds.map((b) => b.id).sort()).toEqual([ID_A, ID_B]);
    expect(fake.calls.map((c) => c.op)).toEqual(['listBuilds']);
    expect(derivePendingChanges(host.state, host.builds).pendingCount).toBe(0);
    const candidates = getUploadCandidates(host.state, host.builds);
    expect(candidates[0]).toMatchObject({ id: ID_A, title: 'Local A', status: 'ready', sizeBytes: buildSizeBytes(localA) });

    const same = makeBuild(ID_A, 'Same');
    const sameHost = makeHost(makeFakeApi([makeCloudItem(same, 2)]).api, createEmptyCloudSyncState(), [cloneBuild(same)]);
    expect(await runCloudSync(sameHost)).toMatchObject({ status: 'ok', promptPending: false });
    expect(sameHost.state.builds[ID_A]).toMatchObject({ version: 2, deleted: false });
    const emptyHost = makeHost(makeFakeApi().api, createEmptyCloudSyncState(), []);
    expect((await runCloudSync(emptyHost)).promptPending).toBe(false);
    expect(emptyHost.state.initialized).toBe(true);

    dismissUploadPrompt(host);
    expect(host.state).toMatchObject({ uploadPromptPending: false, dismissed: { [ID_A]: true } });
    expect(getUploadCandidates(host.state, host.builds)).toHaveLength(0);
    expect(getLocalOnlyBuilds(host.state, host.builds).map((c) => c.id)).toEqual([ID_A]);
    const localB = makeBuild(ID_C, 'New C');
    host.builds = [...host.builds, cloneBuild(localB)];
    expect(derivePendingChanges(host.state, host.builds).newIds).toEqual([ID_C]);
    await runCloudSync(host);
    expect(fake.calls.filter((c) => c.op === 'putBuild').map((c) => c.id)).toEqual([ID_C]);
    expect(host.state.builds[ID_A]).toBeUndefined();

    const uploadFake = makeFakeApi();
    const oversized = makeBuild(ID_B, 'Too Big', { notes: 'x'.repeat(140_000) });
    const uploadHost = makeHost(uploadFake.api, createEmptyCloudSyncState(), [cloneBuild(localA), cloneBuild(oversized)]);
    await runCloudSync(uploadHost);
    const upload = await uploadLocalBuildsToCloud(uploadHost);
    expect(upload).toMatchObject({
      status: 'ok', uploaded: [{ id: ID_A, title: 'Local A', version: 1 }],
      skipped: [{ id: ID_B, title: 'Too Big', reason: 'oversized' }],
    });
    expect(uploadHost.state.failed[ID_B]).toMatchObject({ kind: 'oversized' });
    expect(uploadHost.state.uploadPromptPending).toBe(false);
    expect(derivePendingChanges(uploadHost.state, uploadHost.builds).pendingCount).toBe(0);

    const quotaFake = makeFakeApi();
    quotaFake.failNext('importBuilds', { ok: false, error: 'build_quota_exceeded', message: 'Too many builds', status: 409 });
    const quotaHost = makeHost(quotaFake.api, createEmptyCloudSyncState(), [cloneBuild(localA)]);
    await runCloudSync(quotaHost);
    const quota = await uploadLocalBuildsToCloud(quotaHost);
    expect(quota.uploaded).toEqual([]);
    expect(quota.skipped[0]).toMatchObject({ id: ID_A, reason: 'build_quota_exceeded' });
    expect(quota.skipped[0].message).toMatch(/50 active builds/);
    expect(quotaHost.state.failed[ID_A]).toMatchObject({ kind: 'quota' });
  });
});

describe('cloudSync pull, push and conflict resolution', () => {
  it('pulls clean updates/tombstones/pagination and records conflicts instead of overwriting', async () => {
    const base = makeBuild(ID_A, 'Base');
    const page1 = makeCloudItem(base, 1, isoAt(10));
    const b2 = makeBuild(ID_B, 'Page 2');
    const item2 = makeCloudItem(b2, 1, isoAt(20));
    const fake = makeFakeApi();
    const pages: CloudBuildList[] = [
      { items: [page1], latestUpdatedAt: isoAt(20), hasMore: true, nextSince: isoAt(10) },
      { items: [page1, item2], latestUpdatedAt: isoAt(20), hasMore: false, nextSince: null },
    ];
    const listCalls: (string | null | undefined)[] = [];
    const api: CloudSyncApi = {
      ...fake.api,
      listBuilds: async (params) => { listCalls.push(params.since); const page = pages.shift()!; return { ok: true, status: 200, data: page }; },
    };
    const host = makeHost(api, createEmptyCloudSyncState(), [cloneBuild(base)]);
    await runCloudSync(host);
    expect(listCalls).toEqual([null, isoAt(10)]);
    expect(host.builds.map((b) => b.id).sort()).toEqual([ID_A, ID_B]);
    expect(host.state.cursor).toBe(isoAt(20));

    const updateBase = makeBuild(ID_A, 'Base');
    const updateFake = makeFakeApi([makeCloudItem(updateBase, 1, isoAt(10))]);
    const updateHost = makeHost(updateFake.api, createEmptyCloudSyncState(), [cloneBuild(updateBase)]);
    await runCloudSync(updateHost);
    const updated = makeBuild(ID_A, 'Remote Renamed');
    updateFake.items.set(ID_A, makeCloudItem(updated, 2, updateFake.tick()));
    const run2 = await runCloudSync(updateHost);
    expect(run2).toMatchObject({ pulled: 1, pushed: 0 });
    expect(updateHost.builds[0].name).toBe('Remote Renamed');
    updateFake.items.set(ID_A, { ...makeCloudItem(updated, 3, updateFake.tick()), build: null, meta: null, deletedAt: updateFake.tick() });
    const run3 = await runCloudSync(updateHost);
    expect(run3.status).toBe('ok');
    expect(updateHost.builds).toEqual([]);
    expect(updateHost.state.builds[ID_A]).toMatchObject({ version: 3, deleted: true, hash: '' });

    const syncBase = makeBuild(ID_A, 'Base');
    const syncFake = makeFakeApi([makeCloudItem(syncBase, 1, isoAt(10))]);
    const syncHost = makeHost(syncFake.api, createEmptyCloudSyncState(), [cloneBuild(syncBase)]);
    await runCloudSync(syncHost);
    dismissUploadPrompt(syncHost);
    syncHost.state = { ...syncHost.state, dismissed: {} };
    syncHost.builds = [cloneBuild(makeBuild(ID_A, 'Local Edit'))];
    syncFake.items.set(ID_A, makeCloudItem(makeBuild(ID_A, 'Remote Edit'), 2, syncFake.tick()));
    const conflictRun = await runCloudSync(syncHost);
    expect(conflictRun).toMatchObject({ status: 'ok', conflicts: 1 });
    expect(syncHost.state.conflicts[ID_A]).toMatchObject({ id: ID_A, reason: 'both_changed', title: 'Local Edit' });
    expect(syncHost.state.conflicts[ID_A].server.version).toBe(2);
    expect(syncHost.builds[0].name).toBe('Local Edit');
    expect(syncFake.items.get(ID_A)?.title).toBe('Remote Edit');
    expect(syncFake.calls.filter((c) => c.op === 'putBuild')).toHaveLength(0);
    expect(syncHost.state.builds[ID_A].version).toBe(1);

    const sameEdit = makeBuild(ID_A, 'Same Edit');
    const sameFake = makeFakeApi([makeCloudItem(syncBase, 1, isoAt(10))]);
    const sameHost = makeHost(sameFake.api, createEmptyCloudSyncState(), [cloneBuild(syncBase)]);
    await runCloudSync(sameHost);
    dismissUploadPrompt(sameHost);
    sameHost.state = { ...sameHost.state, dismissed: {} };
    sameHost.builds = [cloneBuild(sameEdit)];
    sameFake.items.set(ID_A, makeCloudItem(sameEdit, 2, sameFake.tick()));
    expect(await runCloudSync(sameHost)).toMatchObject({ conflicts: 0 });
    expect(sameHost.state.builds[ID_A]).toMatchObject({ version: 2, hash: hashBuild(sameEdit) });

    const device = makeBuild(ID_A, 'Device Copy');
    const unknownFake = makeFakeApi([makeCloudItem(makeBuild(ID_A, 'Cloud Copy'), 3)]);
    const unknownHost = makeHost(unknownFake.api, { ...createEmptyCloudSyncState(ACCOUNT), initialized: true }, [cloneBuild(device)]);
    expect(await runCloudSync(unknownHost)).toMatchObject({ conflicts: 1 });
    expect(unknownHost.state.conflicts[ID_A]).toMatchObject({ reason: 'id_exists' });
    expect(unknownHost.builds[0].name).toBe('Device Copy');
    const tombFake = makeFakeApi([{ ...makeCloudItem(makeBuild(ID_B, 'Gone'), 4, isoAt(70)), build: null, meta: null, deletedAt: isoAt(70) }]);
    const tombHost = makeHost(tombFake.api, { ...createEmptyCloudSyncState(ACCOUNT), initialized: true }, [cloneBuild(makeBuild(ID_B, 'Keep Me'))]);
    expect(await runCloudSync(tombHost)).toMatchObject({ conflicts: 1 });
    expect(tombHost.state.conflicts[ID_B]).toMatchObject({ reason: 'remote_deleted' });
    expect(tombHost.builds.map((b) => b.id)).toEqual([ID_B]);

    const delFake = makeFakeApi([makeCloudItem(syncBase, 1, isoAt(10))]);
    const delHost = makeHost(delFake.api, createEmptyCloudSyncState(), [cloneBuild(syncBase)]);
    await runCloudSync(delHost);
    delHost.builds = [];
    delFake.items.set(ID_A, makeCloudItem(makeBuild(ID_A, 'Remote Edit'), 2, delFake.tick()));
    expect(await runCloudSync(delHost)).toMatchObject({ conflicts: 1 });
    expect(delHost.state.conflicts[ID_A]).toMatchObject({ reason: 'delete_conflict' });
    const bBase = makeBuild(ID_B, 'Base B');
    const bothFake = makeFakeApi([makeCloudItem(bBase, 1, isoAt(10))]);
    const bothHost = makeHost(bothFake.api, createEmptyCloudSyncState(), [cloneBuild(bBase)]);
    await runCloudSync(bothHost);
    bothHost.builds = [];
    bothFake.items.set(ID_B, { ...makeCloudItem(bBase, 2, isoAt(30)), build: null, meta: null, deletedAt: isoAt(30) });
    expect(await runCloudSync(bothHost)).toMatchObject({ conflicts: 0 });
    expect(bothHost.state.builds[ID_B]).toMatchObject({ version: 2, deleted: true });
    expect(bothFake.calls.filter((c) => c.op === 'deleteBuild')).toHaveLength(0);
  });

  it('pushes creates/edits/deletes and handles conflicts, quota, oversize, offline, 404 and 401', async () => {
    const fake = makeFakeApi();
    const host = makeHost(fake.api, createEmptyCloudSyncState(), []);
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
    await runCloudSync(host);
    expect(fake.calls.filter((c) => c.op === 'putBuild')).toHaveLength(1);
    const edited = makeBuild(ID_A, 'Mine Edited');
    host.builds = [cloneBuild(edited)];
    expect(derivePendingChanges(host.state, host.builds).changedIds).toEqual([ID_A]);
    expect((await runCloudSync(host)).pushed).toBe(1);
    expect((fake.calls.filter((c) => c.op === 'putBuild')[1].input as CloudBuildPutInput).baseVersion).toBe(1);
    expect(host.state.builds[ID_A]).toMatchObject({ version: 2, hash: hashBuild(edited) });
    host.builds = [];
    expect(derivePendingChanges(host.state, host.builds).deleteIds).toEqual([ID_A]);
    expect((await runCloudSync(host)).deleted).toBe(1);
    expect(fake.calls.filter((c) => c.op === 'deleteBuild')[0].input).toEqual({ baseVersion: 2 });
    expect(host.state.builds[ID_A]).toMatchObject({ version: 3, deleted: true, hash: '' });
    await runCloudSync(host);
    expect(fake.calls.filter((c) => c.op === 'deleteBuild')).toHaveLength(1);

    const conflictFake = makeFakeApi();
    const conflictHost = makeHost(conflictFake.api, createEmptyCloudSyncState(), []);
    await runCloudSync(conflictHost);
    conflictHost.builds = [cloneBuild(makeBuild(ID_A, 'Local New'))];
    conflictFake.items.set(ID_A, makeCloudItem(makeBuild(ID_A, 'Server Existing'), 2));
    expect(await runCloudSync(conflictHost)).toMatchObject({ status: 'ok', conflicts: 1 });
    expect(conflictHost.state.conflicts[ID_A]).toMatchObject({ reason: 'id_exists' });
    expect(conflictHost.state.conflicts[ID_A].server.version).toBe(2);
    expect(conflictHost.builds[0].name).toBe('Local New');
    expect(conflictFake.items.get(ID_A)?.title).toBe('Server Existing');

    const sameFake = makeFakeApi();
    const sameHost = makeHost(sameFake.api, { ...createEmptyCloudSyncState(ACCOUNT), initialized: true }, []);
    const same = makeBuild(ID_A, 'Same');
    sameHost.builds = [cloneBuild(same)];
    sameFake.items.set(ID_A, makeCloudItem(same, 5));
    expect(await runCloudSync(sameHost)).toMatchObject({ conflicts: 0 });
    expect(sameHost.state.builds[ID_A]).toMatchObject({ version: 5, hash: hashBuild(same) });

    const quotaFake = makeFakeApi();
    quotaFake.failNext('putBuild', { ok: false, error: 'storage_quota_exceeded', message: 'Storage full', status: 413 }, ID_A);
    const quotaHost = makeHost(quotaFake.api, { ...createEmptyCloudSyncState(ACCOUNT), initialized: true }, [cloneBuild(makeBuild(ID_A, 'Quota Build'))]);
    expect(await runCloudSync(quotaHost)).toMatchObject({ status: 'ok', failed: 1 });
    expect(quotaHost.state.failed[ID_A]).toMatchObject({ kind: 'quota' });
    expect(derivePendingChanges(quotaHost.state, quotaHost.builds).pendingCount).toBe(0);
    await runCloudSync(quotaHost);
    expect(quotaFake.calls.filter((c) => c.op === 'putBuild')).toHaveLength(1);
    quotaHost.builds = [cloneBuild(makeBuild(ID_A, 'Quota Build Slim'))];
    expect(await runCloudSync(quotaHost)).toMatchObject({ pushed: 1 });
    expect(quotaHost.state.failed[ID_A]).toBeUndefined();

    const huge = makeBuild(ID_A, 'Huge', { notes: 'x'.repeat(140_000) });
    const hugeFake = makeFakeApi();
    const hugeHost = makeHost(hugeFake.api, { ...createEmptyCloudSyncState(ACCOUNT), initialized: true }, [cloneBuild(huge)]);
    expect(await runCloudSync(hugeHost)).toMatchObject({ failed: 1 });
    expect(hugeFake.calls.filter((c) => c.op === 'putBuild')).toHaveLength(0);
    expect(hugeHost.state.failed[ID_A]).toMatchObject({ kind: 'oversized' });
    expect(hugeHost.builds).toHaveLength(1);

    const offlineFake = makeFakeApi();
    const offlineHost = makeHost(offlineFake.api, { ...createEmptyCloudSyncState(ACCOUNT), initialized: true }, [cloneBuild(makeBuild(ID_A, 'Offline Build'))]);
    offlineFake.failNext('putBuild', { ok: false, error: 'network_error', network: true, message: 'offline' }, ID_A);
    const offline = await runCloudSync(offlineHost);
    expect(offline.status).toBe('offline');
    expect(offline.error?.retryable).toBe(true);
    expect(derivePendingChanges(offlineHost.state, offlineHost.builds).newIds).toEqual([ID_A]);
    expect(await runCloudSync(offlineHost)).toMatchObject({ status: 'ok', pushed: 1 });
    expect(offlineHost.state.builds[ID_A]).toMatchObject({ version: 1 });

    const delFake = makeFakeApi();
    const delHost = makeHost(delFake.api, { ...createEmptyCloudSyncState(ACCOUNT), initialized: true }, [cloneBuild(makeBuild(ID_A, 'Mine'))]);
    await runCloudSync(delHost);
    delFake.items.set(ID_A, makeCloudItem(makeBuild(ID_A, 'Remote v2'), 2, delFake.tick()));
    delHost.builds = [];
    expect(await runCloudSync(delHost)).toMatchObject({ conflicts: 1 });
    expect(delHost.state.conflicts[ID_A]).toMatchObject({ reason: 'delete_conflict' });
    expect(delHost.state.conflicts[ID_A].local).toBeNull();
    expect(delFake.items.get(ID_A)?.deletedAt).toBeNull();
    const goneFake = makeFakeApi();
    const goneHost = makeHost(goneFake.api, { ...createEmptyCloudSyncState(ACCOUNT), initialized: true }, [cloneBuild(makeBuild(ID_B, 'B'))]);
    await runCloudSync(goneHost);
    goneHost.builds = [];
    goneFake.items.delete(ID_B);
    expect((await runCloudSync(goneHost)).status).toBe('ok');
    expect(goneHost.state.builds[ID_B]).toBeUndefined();

    const unauthFake = makeFakeApi();
    unauthFake.failNext('listBuilds', { ok: false, error: 'invalid_session', message: 'Session expired', status: 401 });
    const local = makeBuild(ID_A, 'Local');
    const unauthHost = makeHost(unauthFake.api, createEmptyCloudSyncState(), [cloneBuild(local)]);
    const unauth = await runCloudSync(unauthHost);
    expect(unauth.status).toBe('unauthorized');
    expect(unauth.error?.retryable).toBe(false);
    expect(unauthHost.builds).toEqual([local]);
  });

  it('resolves conflicts with keep_local, use_server and duplicate_local including tombstones and mid-resolution conflicts', async () => {
    const setup = (local: Build | null, server: CloudBuildItem) => {
      const fake = makeFakeApi([server]);
      const state: CloudSyncState = {
        ...createEmptyCloudSyncState(ACCOUNT), initialized: true, builds: {},
        conflicts: { [server.id]: { id: server.id, title: local?.name ?? server.title, local, server, reason: local ? 'both_changed' : 'delete_conflict', detectedAt: isoAt(1) } },
      };
      state.builds[server.id] = { version: server.version - 1, hash: 'old', serverUpdatedAt: isoAt(1), deleted: false };
      return { fake, host: makeHost(fake.api, state, local ? [cloneBuild(local)] : []) };
    };
    const local = makeBuild(ID_A, 'Local Version');
    const server = makeCloudItem(makeBuild(ID_A, 'Server Version'), 2, isoAt(20));
    const keep = setup(local, server);
    expect(await resolveCloudConflict(keep.host, ID_A, 'keep_local')).toMatchObject({ status: 'ok' });
    expect(keep.host.state.conflicts[ID_A]).toBeUndefined();
    expect(keep.host.builds[0].name).toBe('Local Version');
    expect(keep.fake.items.get(ID_A)).toMatchObject({ title: 'Local Version', version: 3 });
    expect(keep.host.state.builds[ID_A]).toMatchObject({ version: 3, hash: hashBuild(local), deleted: false });
    expect((keep.fake.calls.find((c) => c.op === 'putBuild')!.input as CloudBuildPutInput).baseVersion).toBe(2);

    const useServer = setup(local, server);
    expect(await resolveCloudConflict(useServer.host, ID_A, 'use_server')).toMatchObject({ status: 'ok' });
    expect(useServer.host.builds[0].name).toBe('Server Version');
    expect(useServer.host.state.builds[ID_A]).toMatchObject({ version: 2, hash: hashBuild(makeBuild(ID_A, 'Server Version')) });
    const tomb = { ...makeCloudItem(makeBuild(ID_B, 'Gone'), 2, isoAt(20)), build: null, meta: null, deletedAt: isoAt(20) };
    const useTomb = setup(makeBuild(ID_B, 'Local'), tomb);
    expect(await resolveCloudConflict(useTomb.host, ID_B, 'use_server')).toMatchObject({ status: 'ok' });
    expect(useTomb.host.builds).toEqual([]);
    expect(useTomb.host.state.builds[ID_B]).toMatchObject({ version: 2, deleted: true, hash: '' });

    const dup = setup(local, server);
    expect(await resolveCloudConflict(dup.host, ID_A, 'duplicate_local')).toMatchObject({ status: 'ok' });
    expect(dup.host.builds).toHaveLength(2);
    const original = dup.host.builds.find((b) => b.id === ID_A)!;
    const copy = dup.host.builds.find((b) => b.id !== ID_A)!;
    expect(original.name).toBe('Server Version');
    expect(copy.name).toBe('Local Version');
    expect(copy.id).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(dup.host.state.builds[ID_A]).toMatchObject({ version: 2, hash: hashBuild(makeBuild(ID_A, 'Server Version')) });
    expect(dup.host.state.builds[copy.id]).toBeUndefined();
    expect(derivePendingChanges(dup.host.state, dup.host.builds).newIds).toEqual([copy.id]);

    const fresh = setup(makeBuild(ID_A, 'Local Keep'), { ...makeCloudItem(makeBuild(ID_A, 'Gone'), 3, isoAt(20)), build: null, meta: null, deletedAt: isoAt(20) });
    expect(await resolveCloudConflict(fresh.host, ID_A, 'keep_local')).toMatchObject({ status: 'ok' });
    expect(fresh.host.state.builds[ID_A]).toMatchObject({ version: 3, deleted: true });
    expect(fresh.host.builds).toHaveLength(1);
    expect(fresh.host.builds[0].id).not.toBe(ID_A);
    expect(fresh.host.builds[0].name).toBe('Local Keep');
    expect(fresh.fake.calls.filter((c) => c.op === 'putBuild')).toHaveLength(0);
    const localDel = setup(null, makeCloudItem(makeBuild(ID_B, 'Server B'), 4, isoAt(30)));
    expect(await resolveCloudConflict(localDel.host, ID_B, 'keep_local')).toMatchObject({ status: 'ok' });
    expect(localDel.fake.items.get(ID_B)?.deletedAt).not.toBeNull();
    expect(localDel.host.state.builds[ID_B]).toMatchObject({ version: 5, deleted: true });
    expect(localDel.fake.calls.find((c) => c.op === 'deleteBuild')?.input).toEqual({ baseVersion: 4 });

    const again = setup(local, server);
    const newer = makeCloudItem(makeBuild(ID_A, 'Server v3'), 3, isoAt(30));
    again.fake.failNext('putBuild', { ok: false, error: 'version_conflict', message: 'Conflict', status: 409, server: newer }, ID_A);
    expect(await resolveCloudConflict(again.host, ID_A, 'keep_local')).toMatchObject({ status: 'conflict' });
    expect(again.host.state.conflicts[ID_A].server.version).toBe(3);
    expect(again.host.builds[0].name).toBe('Local Version');
    expect(again.fake.items.get(ID_A)?.version).toBe(2);

    const persBuild = makeBuild(ID_A, 'Cloud Personality');
    persBuild.party[0].personality = 'personality:lazy';
    const converted = cloudItemToBuild(makeCloudItem(persBuild))!;
    expect(converted.party[0].personality).toBe('personality:lazy');
    expect(hashBuild(converted)).toBe(hashBuild(cloneBuild(persBuild)));
    expect(hashBuild(makeBuild(ID_A, 'Cloud Personality'))).not.toBe(hashBuild(persBuild));
    const badItem = makeCloudItem(makeBuild(ID_A, 'Bad personality'));
    (badItem.build!.party as Record<string, unknown>[])[0].personality = 5;
    expect('personality' in cloudItemToBuild(badItem)!.party[0]).toBe(false);
  });
});

function fixtureBuild(name = 'Evoker Fixture'): Build {
  const b = createEmptyBuild(data.meta.snapshot, name);
  b.specializationId = 'spec:evoker';
  b.party[0].creatureId = 'creature:aegis-angel';
  b.party[0].fusionId = 'creature:diamond-paragon';
  b.party[1].creatureId = 'creature:asura-blooddrinker';
  b.relics = [{ id: 'relic_plan_0', relicId: data.relics[0].id, bearer: 0, rank: 1 }];
  return b;
}
const sharedRecord: SharedBuildRecord = {
  id: 'shared:synthetic-evoker', slug: 'synthetic-evoker', submissionId: null, name: 'Synthetic Evoker',
  buildName: 'Evoker — Synthetic Evoker', specId: 'spec:evoker', specName: 'Evoker', anySpec: false,
  stage: 'guilds', stageLabel: 'Guilds · RD 415+', rd: 420, experimental: false, tags: ['endgame'],
  author: 'Submitter', credit: 'Submitter Credit', description: 'Synthetic shared build fixture.', reviewer: 'Reviewer',
  reviewedAt: '2026-12-01T00:00:00.000Z', approvedAt: '2026-12-02T00:00:00.000Z', publishedRevision: 1,
  provenanceNote: 'Synthetic provenance', build: fixtureBuild('Evoker — Synthetic Evoker'),
  extras: { fusionCount: 1, anointmentCount: 0, relicCount: 1, netherTraitCount: 0, artifactTraitCount: 0, creatureCount: 2, missing: ['Cards'] },
};
function dataWithShared(builds: SharedBuildRecord[]): AppData {
  return { ...data, sharedBuilds: { ...data.sharedBuilds, meta: { ...data.sharedBuilds.meta, count: builds.length }, builds } };
}
const LEGACY_NOTE = [
  'This older planner link lists more Anointments than the 2.0 base cap of 5; only the first five are kept — swap them in the workbench.',
  'Community build by Westrah (Gamer of Passion - Siralim Ultimate Community Build Directory).',
  'Gate of the Gods · RD 240+ · tested at Realm Depth 245 · 2.0 era · high confidence.',
  'Mandatory: Keep an Occultist in the first slot and keep the Clawing Cockatrice trait in the team.',
  'Source: the Siralim Planner link encodes the specialization, creatures + fusions + traits, Nether traits, Anointments and Relics only. Artifact types/tiers/materials, Spell Gems, cards, scrolls and specialization perks are not in the link — fill them in the workbench and read the author\'s guide for those details.',
  'Planner link: https://berated-bert.github.io/siralim-planner/?b=abc&s=EV',
].join(' ');

describe('sharedBuilds helpers and publishers', () => {
  it('reads/resolves records, origins, entries, labels and stage filters', () => {
    expect(sharedBuildsOf(data)).toEqual([]);
    const shared = dataWithShared([sharedRecord]);
    expect(sharedBuildsOf(shared)).toEqual([sharedRecord]);
    for (const bad of [null, undefined, {} as AppData]) expect(sharedBuildsOf(bad)).toEqual([]);
    expect(sharedBuildsOf({ ...data, sharedBuilds: { ...data.sharedBuilds, builds: 'bad' } } as unknown as AppData)).toEqual([]);
    expect(sharedBuildById(shared, sharedRecord.id)).toBe(sharedRecord);
    expect(sharedBuildById(shared, sharedRecord.build.id)).toBe(sharedRecord);
    expect(sharedBuildById(shared, sharedRecord.slug)).toBe(sharedRecord);
    expect(sharedBuildById(shared, 'shared:missing')).toBeNull();
    expect(sharedBuildById(shared, null)).toBeNull();
    expect(sharedBuildById(data, sharedRecord.id)).toBeNull();
    expect(sharedOriginOf(shared, { ...fixtureBuild(), originSharedId: sharedRecord.id })).toBe(sharedRecord);
    expect(sharedOriginOf(shared, { ...fixtureBuild(), originSharedId: sharedRecord.build.id })).toBe(sharedRecord);
    expect(sharedOriginOf(shared, { ...fixtureBuild(), originSharedId: 'shared:missing' })).toBeNull();
    expect(sharedOriginOf(shared, fixtureBuild())).toBeNull();
    expect(sharedOriginOf(shared, null)).toBeNull();
    expect(sharedOriginOf(shared, { ...fixtureBuild(), originCommunityId: sharedRecord.id } as unknown as Build)).toBeNull();

    const entry = sharedBuildEntry(sharedRecord);
    expect(entry).toMatchObject({
      source: 'library', key: 'lib:shared:synthetic-evoker', name: 'Synthetic Evoker', record: sharedRecord,
    });
    expect(entry.build).toMatchObject({
      originSharedId: sharedRecord.id, name: sharedRecord.buildName, specializationId: 'spec:evoker',
    });
    expect(entry.build.party[0]).toMatchObject({ creatureId: 'creature:aegis-angel', fusionId: 'creature:diamond-paragon' });
    expect(entry.subtitle).toContain('Evoker');
    expect(entry.subtitle).toContain('Submitter');
    expect(entry.subtitle).toContain('RD 420');
    expect('originSharedId' in sharedRecord.build).toBe(false);
    expect('originCommunityId' in entry.build).toBe(false);
    const exp = sharedBuildEntry({ ...sharedRecord, id: 'shared:exp', experimental: true, rd: null, author: '', credit: 'Credit Only' });
    expect(exp.subtitle).toContain('experimental');
    expect(exp.subtitle).toContain('Credit Only');
    expect(exp.subtitle).not.toContain('RD ');
    expect(sharedSpecLabel(sharedRecord)).toBe('Evoker');
    expect(sharedSpecLabel({ ...sharedRecord, specName: null })).toBe('Any specialization');
    expect(SHARED_STAGE_FILTERS.map((s) => s.id)).toEqual(['story', 'post-story', 'gotg', 'guilds']);
    expect(stageFilterFor('gotg')).toMatchObject({ id: 'gotg', label: 'Gate of the Gods', band: 'RD 240+' });
    expect(stageFilterFor('unknown')).toMatchObject({ id: 'unknown', label: 'Stage not stated' });
    expect(stageFilterFor('other')).toEqual({ id: 'other', label: 'other', band: '', hint: '' });
    expect(data.sharedBuilds.meta.count).toBe(data.sharedBuilds.builds.length);
    expect(validateBuild(sharedRecord.build, data, index)).toEqual([]);
  });
});

describe('legacy community notes and build migration', () => {
  it('strips generated builder notes, every legacy variant and fragments aggressively', () => {
    expect(stripLegacyCommunityNotes(LEGACY_NOTE)).toBe('');
    expect(stripLegacyCommunityNotes(`${LEGACY_NOTE} My own note kept here.`)).toBe('My own note kept here.');
    expect(stripLegacyCommunityNotes(`My note first. ${LEGACY_NOTE}`)).toBe('My note first.');
    expect(stripLegacyCommunityNotes(`${LEGACY_NOTE}\n\nMy line one\nMy line two`)).toBe('My line one\nMy line two');
    expect(stripLegacyCommunityNotes('  First line  \r\n\r\n\r\n\r\nSecond line  ')).toBe('First line\n\nSecond line');
    expect(stripLegacyCommunityNotes('   ')).toBe('');
    expect(stripLegacyCommunityNotes(null)).toBe('');
    expect(stripLegacyCommunityNotes(42)).toBe('');
    for (const stage of [
      'Story · RD 1–64 · 2.0 era · high confidence.',
      'Post-story · RD 65+ · tested at Realm Depth 90 · 2.0 beta era · medium confidence.',
      'Gate of the Gods · RD 240+ · Pre-2.0 era · older link (still decodes in the 2.0 planner).',
      'Guilds · RD 415+ · tested at Realm Depth 540 · 2.0 era · high confidence.',
      'Stage not stated · 2.0 beta era · medium confidence.',
    ]) {
      const note = [
        'Community build by Tester (Reddit — r/Siralim).', stage,
        'Source: the Siralim Planner link encodes the specialization, creatures + fusions + traits, Nether traits, Anointments and Relics only. Artifact types/tiers/materials, Spell Gems, cards, scrolls and specialization perks are not in the link — fill them in the workbench and read the author\'s guide for those details.',
        'Planner link: https://berated-bert.github.io/siralim-planner/?b=xyz',
      ].join(' ');
      expect(stripLegacyCommunityNotes(note), stage).toBe('');
      expect(stripLegacyCommunityNotes(`${note} User addendum.`), stage).toBe('User addendum.');
    }
    const fragments = 'My note. Community build by Tester (Forum). Planner link: https://berated-bert.github.io/siralim-planner/?b=xyz  Trailing note.';
    expect(stripLegacyCommunityNotes(fragments)).toContain('Community build by Tester');
    expect(stripLegacyCommunityNotes(fragments, { aggressive: true })).toBe('My note.\n\nTrailing note.');
  });

  it('migrates legacy builds/notes/origins and drops samples/invalid stored entries', () => {
    const original = fixtureBuild('Legacy copy');
    original.notes = `${LEGACY_NOTE}\n\nKeep this user note.\n\n\nAlso this line.`;
    original.anointments = [data.perks.find((p) => p.anointmentEligible)!.id];
    original.cardTargets = { [data.cards[0].id]: 2 };
    const legacyRaw = { ...original, originCommunityId: 'community:never-battle-occultist-evoker', originPresetId: 'preset:old-sample' };
    const migrated = migrateLegacyBuild(legacyRaw)!;
    expect(migrated).not.toBe(legacyRaw);
    expect('originCommunityId' in migrated || 'originPresetId' in migrated).toBe(false);
    expect(migrated.originSharedId).toBeUndefined();
    expect(migrated.notes).toBe('Keep this user note.\n\nAlso this line.');
    expect(migrated).toMatchObject({
      specializationId: 'spec:evoker', anointments: original.anointments, cardTargets: original.cardTargets, relics: original.relics,
    });
    expect(migrated.party).toHaveLength(6);
    expect(migrated.party[0]).toMatchObject({ creatureId: 'creature:aegis-angel', fusionId: 'creature:diamond-paragon' });
    expect(validateBuild(migrated, data, index)).toEqual([]);
    expect(legacyRaw.originCommunityId).toBeDefined();
    expect(legacyRaw.notes).toContain('Community build by');

    const raw = { ...fixtureBuild('Shared copy'), originSharedId: '  shared:synthetic-evoker  ', originCommunityId: { bad: true }, originPresetId: 42, notes: null, isSample: false };
    const sharedMigrated = migrateLegacyBuild(raw)!;
    expect(sharedMigrated).toMatchObject({ originSharedId: 'shared:synthetic-evoker', notes: '' });
    expect('originCommunityId' in sharedMigrated || 'originPresetId' in sharedMigrated || 'isSample' in sharedMigrated).toBe(false);
    for (const bad of ['', '   ', 'bad id', 'x'.repeat(250), 17, null, undefined, {}, []]) {
      const out = migrateLegacyBuild({ ...fixtureBuild(), originSharedId: bad })!;
      expect('originSharedId' in out).toBe(false);
    }
    expect(normalizeOriginSharedId(' shared:ok ')).toBe('shared:ok');
    expect(normalizeOriginSharedId('x'.repeat(201))).toBeUndefined();
    for (const input of [null, undefined, 42, 'text', true, [], [1, 2]]) {
      expect(() => migrateLegacyBuild(input)).not.toThrow();
      expect(migrateLegacyBuild(input)).toBeNull();
    }
    const stored = migrateStoredBuilds([
      { ...fixtureBuild('Legacy stored'), originCommunityId: 'community:old', notes: `${LEGACY_NOTE} Kept.` },
      null, 'garbage', { ...fixtureBuild('Old sample'), isSample: true }, { id: 'no_party', notes: '' },
      { ...fixtureBuild('No id'), id: '' }, { ...fixtureBuild('Shared stored'), originSharedId: 'shared:synthetic-evoker' },
    ]);
    expect(stored).toHaveLength(2);
    expect(stored[0]).toMatchObject({ name: 'Legacy stored', notes: 'Kept.' });
    expect('originCommunityId' in stored[0]).toBe(false);
    expect(stored[1]).toMatchObject({ name: 'Shared stored', originSharedId: 'shared:synthetic-evoker' });
    expect(migrateStoredBuilds(null)).toEqual([]);
    expect(migrateStoredBuilds({ builds: [] })).toEqual([]);
  });
});

describe('community Simulated evidence and live shared builds', () => {
  it('computes deterministic Simulated evidence and clamps bars', () => {
    expect(computeSimulatedEvidence({} as AppData, makeTestBuild())).toBeNull();
    expect(computeSimulatedEvidence(testData, null)).toBeNull();
    expect(computeSimulatedEvidence(testData, { party: null } as never)).toBeNull();
    const build = makeTestBuild({ name: 'Evidence Fixture' });
    const evidence = computeSimulatedEvidence(testData, build, { index: testIndex, generatedAt: '2026-12-22T12:00:00.000Z' })!;
    expect(evidence).toMatchObject({ kind: 'simulated', generatedAt: '2026-12-22T12:00:00.000Z', dataVersion: String(testData.meta.snapshot) });
    expect(Number.isFinite(evidence.dummy.expectedDamage) && evidence.dummy.expectedDamage >= 0).toBe(true);
    expect(evidence.enemy.survivabilityPct).toBeGreaterThanOrEqual(0);
    expect(evidence.enemy.survivabilityPct).toBeLessThanOrEqual(100);
    expect(evidence.dummy.consistencyPct).toBeGreaterThanOrEqual(0);
    expect(evidence.dummy.consistencyPct).toBeLessThanOrEqual(100);
    expect(evidence.score!).toBeGreaterThanOrEqual(0);
    expect(evidence.score!).toBeLessThanOrEqual(100);
    expect(evidence.coverage.exactPct + evidence.coverage.approxPct + evidence.coverage.unmodeledPct).toBeGreaterThan(0);
    expect(hasUsableEvidence(evidence)).toBe(true);
    expect(hasUsableEvidence(null)).toBe(false);
    expect(hasUsableEvidence({} as never)).toBe(false);
    const again = computeSimulatedEvidence(testData, build, { index: testIndex, generatedAt: '2026-12-22T12:00:00.000Z' })!;
    expect(again).toMatchObject({ dummy: evidence.dummy, enemy: evidence.enemy, coverage: evidence.coverage, score: evidence.score });
    expect(evidenceBarPct(52.34)).toBe(52.3);
    expect(evidenceBarPct(-5)).toBe(0);
    expect(evidenceBarPct(140)).toBe(100);
    expect(evidenceBarPct(null)).toBe(0);
    expect(evidenceBarPct(Number.NaN)).toBe(0);
  });

  function approvedDetail(overrides: Partial<AtlasSubmissionDetail> = {}): AtlasSubmissionDetail {
    return {
      id: 'sub_abc123', status: 'approved', slug: 'cleric-angel-wall',
      meta: {
        title: 'Cleric Angel Wall', credit: 'Test Player', era: 'story', summary: 'A sturdy Life party.',
        strategy: 'Open with shield buffs and hold the line.', tags: ['tanky'], realmDepth: 60, turnOrder: 'Tank first',
      },
      build: {
        id: 'build_live_1', name: 'Cleric Angel Wall', createdAt: '2026-12-20T12:00:00.000Z', updatedAt: '2026-12-20T12:00:00.000Z',
        dataVersion: '2026-12-19', notes: '', specializationId: 'spec:cleric',
        party: [{ id: 'slot_1', creatureId: 'creature_life', fusionId: 'creature_life_2', notes: 'Front line' } as never],
        perkRanks: {}, anointments: [], ascensionAllSpecs: false, relics: [], cardTargets: {}, guildTargets: {},
      },
      votes: { id: 'sub_abc123', up: 2, down: 1, heart: 1, laugh: 0, hooray: 0, confused: 0, rocket: 0, eyes: 0, total: 4, net: 1, capturedAt: '2026-12-23T10:00:00.000Z', stale: false },
      reviewer: 'Owner', reviewerNote: 'Nice wall', reviewedAt: '2026-12-22T09:00:00.000Z', approvedAt: '2026-12-22T09:00:00.000Z',
      createdAt: '2026-12-21T09:00:00.000Z', updatedAt: '2026-12-22T09:00:00.000Z', revision: 1, publishedRevision: 1, ...overrides,
    };
  }
  function seedRecord(overrides: Partial<SharedBuildRecord> = {}): SharedBuildRecord {
    return {
      id: 'shared:seed-build', slug: 'seed-build', submissionId: 'sub_seed', name: 'Seed Build', buildName: 'Any spec — Seed Build',
      specId: null, specName: null, anySpec: true, stage: 'story', stageLabel: 'Story', rd: null, experimental: false, tags: [],
      author: 'Seed', credit: 'Seed', description: '', reviewer: 'Owner', reviewedAt: '2026-12-01T00:00:00.000Z',
      approvedAt: '2026-12-01T00:00:00.000Z', publishedRevision: 1, provenanceNote: 'seed', build: approvedDetail().build!,
      extras: { fusionCount: 0, anointmentCount: 0, relicCount: 0, netherTraitCount: 0, artifactTraitCount: 0, creatureCount: 0, missing: [] },
      ...overrides,
    };
  }

  it('maps approved submissions to safe shared records and merges live over seeds', () => {
    const record = sharedRecordFromSubmission(approvedDetail(), {
      index: { specById: new Map([['spec:cleric', { id: 'spec:cleric', name: 'Cleric' } as never]]) },
    })!;
    expect(record).toMatchObject({
      id: 'shared:cleric-angel-wall', slug: 'cleric-angel-wall', submissionId: 'sub_abc123', name: 'Cleric Angel Wall',
      buildName: 'Cleric — Cleric Angel Wall', specId: 'spec:cleric', specName: 'Cleric', anySpec: false, stage: 'story', rd: 60,
      author: 'Test Player', description: 'A sturdy Life party.', setup: 'Open with shield buffs and hold the line.',
      turnOrder: 'Tank first', reviewer: 'Owner', reviewerNote: 'Nice wall', approvedAt: '2026-12-22T09:00:00.000Z',
      publishedRevision: 1, tags: ['tanky'],
      reactions: { up: 2, down: 1, heart: 1, total: 4, net: 1, capturedAt: '2026-12-23T10:00:00.000Z' },
      extras: { creatureCount: 1, fusionCount: 1, anointmentCount: 0, relicCount: 0, netherTraitCount: 0, artifactTraitCount: 0, missing: [] },
    });
    expect(record.build.party[0].artifact.statSlots).toHaveLength(3);
    expect(record.build.party[0].gems).toHaveLength(3);
    expect(record.build.party[0].nether.traitIds).toHaveLength(3);
    expect(sharedRecordFromSubmission(approvedDetail({ build: null }))).toBeNull();

    const older = sharedRecordFromSubmission(approvedDetail({ id: 'sub_old', slug: 'same-slug', approvedAt: '2026-12-20T00:00:00.000Z' }))!;
    const newer = sharedRecordFromSubmission(approvedDetail({ id: 'sub_new', slug: 'same-slug', approvedAt: '2026-12-23T00:00:00.000Z' }))!;
    const liveOther = sharedRecordFromSubmission(approvedDetail({ id: 'sub_other', slug: 'other-build', approvedAt: '2026-12-21T00:00:00.000Z' }))!;
    const seedSameSubmission = seedRecord({ id: 'shared:old-seed', slug: 'seed-slug', submissionId: 'sub_other' });
    const seedOnly = seedRecord();
    const merged = mergeSharedBuilds([seedOnly, seedSameSubmission], [older, liveOther, newer]);
    expect(merged.map((r) => r.id)).toEqual(['shared:same-slug', 'shared:other-build', 'shared:seed-build']);
    expect(merged[0].approvedAt).toBe('2026-12-23T00:00:00.000Z');
    expect(merged[1].submissionId).toBe('sub_other');
    expect(mergeSharedBuilds([seedOnly, seedSameSubmission], []).map((r) => r.id)).toEqual(['shared:seed-build', 'shared:old-seed']);
  });

  it('fetches live approved builds/status feeds and merges native pending statuses', async () => {
    const calls: string[] = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      calls.push(url);
      if (url.includes('status=approved')) {
        return new Response(JSON.stringify({ ok: true, status: 'approved', submissions: [{ ...approvedDetail(), status: 'approved' }, { ...approvedDetail({ id: 'sub_pending', slug: null, status: 'pending' }) }] }), { status: 200 });
      }
      if (url.includes('status=declined')) {
        const declined = approvedDetail({ id: 'sub_declined', slug: null, status: 'declined', reviewerNote: 'Not legal', build: null });
        return new Response(JSON.stringify({ ok: true, status: 'declined', submissions: [{ ...declined, preview: { title: 'Cleric Angel Wall', stage: 'story', party: [{ creatureId: 'creature_life', fusionId: null }] } }] }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: false, error: 'invalid_status' }), { status: 400 });
    }) as unknown as typeof fetch;
    const live = await fetchLiveSharedBuilds({ apiBaseUrl: 'https://api.example', fetchImpl });
    expect(live).toHaveLength(1);
    expect(live![0].submissionId).toBe('sub_abc123');
    expect(calls[0]).toBe('https://api.example/v1/atlas/submissions?status=approved');
    const declined = await fetchAtlasSubmissionFeed('declined', { apiBaseUrl: 'https://api.example', fetchImpl });
    expect(calls[1]).toBe('https://api.example/v1/atlas/submissions?status=declined');
    expect(declined![0]).toMatchObject({ id: 'sub_declined', status: 'declined', reviewerNote: 'Not legal' });
    expect(declined![0]).not.toHaveProperty('build');
    expect(declined![0].preview?.party?.length).toBeGreaterThan(0);

    const pendingCalls: string[] = [];
    const pendingFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      pendingCalls.push(url);
      if (url.includes('/v1/atlas/pending')) {
        return new Response(JSON.stringify({
          ok: true, capturedAt: '2026-12-23T10:00:00.000Z', generatedAt: '2026-12-23T10:00:00.000Z', stale: false, cached: false, repo: 'IrulanSB/siralim-atlas',
          pending: [{ id: 'sub_in_review', status: 'in_review', title: 'In review build', credit: 'A', meta: { title: 'In review build', credit: 'A', era: 'story', summary: 'S', strategy: 'G' }, votes: { up: 1, down: 0, net: 1, reactions: { heart: 0 } }, createdAt: '2026-12-23T09:00:00.000Z' }],
        }), { status: 200 });
      }
      if (url.includes('status=declined')) {
        return new Response(JSON.stringify({ ok: true, status: 'declined', submissions: [{ id: 'sub_declined', status: 'declined', title: 'Declined build', credit: 'B', reviewerNote: 'Nope', meta: { title: 'Declined build', credit: 'B', era: 'story', summary: 'S', strategy: 'G' }, preview: { title: 'Declined build', party: [] }, votes: { up: 0, down: 0, net: 0, reactions: {} }, createdAt: '2026-12-23T08:00:00.000Z' }] }), { status: 200 });
      }
      if (url.includes('status=needs_changes')) {
        return new Response(JSON.stringify({ ok: true, status: 'needs_changes', submissions: [{ id: 'sub_changes', status: 'needs_changes', title: 'Needs changes build', credit: 'C', reviewerNote: 'Add relic', meta: { title: 'Needs changes build', credit: 'C', era: 'story', summary: 'S', strategy: 'G' }, preview: { title: 'Needs changes build', party: [] }, votes: { up: 0, down: 0, net: 0, reactions: {} }, createdAt: '2026-12-23T07:00:00.000Z' }] }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: false }), { status: 404 });
    }) as unknown as typeof fetch;
    const result = await fetchAtlasPending({ apiBaseUrl: 'https://api.example', fetchImpl: pendingFetch, storage: null });
    expect(pendingCalls.sort()).toEqual([
      'https://api.example/v1/atlas/pending', 'https://api.example/v1/atlas/submissions?status=declined',
      'https://api.example/v1/atlas/submissions?status=needs_changes',
    ]);
    const byId = new Map(result!.pending.map((item) => [item.id, item]));
    expect(byId.get('sub_in_review')?.status).toBe('in_review');
    expect(byId.get('sub_declined')).toMatchObject({ status: 'declined', reviewerNote: 'Nope' });
    expect(byId.get('sub_changes')).toMatchObject({ status: 'needs_changes', reviewerNote: 'Add relic' });
  });
});

describe('cloud sync async host adapter (IndexedDB-backed store)', () => {
  it('awaits async applyMutations before committing conflict resolution state', async () => {
    const local = makeBuild(ID_A, 'Local Version');
    const server = makeCloudItem(makeBuild(ID_A, 'Server Version'), 2, isoAt(20));
    const fake = makeFakeApi([server]);
    const state: CloudSyncState = {
      ...createEmptyCloudSyncState(ACCOUNT), initialized: true, builds: {},
      conflicts: { [ID_A]: { id: ID_A, title: 'Local Version', local, server, reason: 'both_changed', detectedAt: isoAt(1) } },
    };
    state.builds[ID_A] = { version: 1, hash: 'old', serverUpdatedAt: isoAt(1), deleted: false };
    const hostBuilds = [cloneBuild(local)];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let appliedMutations = 0;
    const host = {
      accountId: ACCOUNT,
      api: fake.api,
      state,
      limits: undefined,
      saveState(next: CloudSyncState) { host.state = next; },
      readBuilds: () => hostBuilds,
      applyMutations: async (mutations: Parameters<CloudSyncHost['applyMutations']>[0]) => {
        await gate;
        appliedMutations += mutations.length;
        hostBuilds.splice(0, hostBuilds.length, ...applyLocalMutations(hostBuilds, mutations));
        return true;
      },
      now: () => T0 + 500_000,
    };
    let settled = false;
    const promise = resolveCloudConflict(host as unknown as CloudSyncHost, ID_A, 'use_server').then((res) => {
      settled = true;
      return res;
    });
    await Promise.resolve();
    expect(appliedMutations).toBe(0);
    expect(settled).toBe(false);
    release();
    const result = await promise;
    expect(result).toMatchObject({ status: 'ok' });
    expect(appliedMutations).toBe(1);
    expect(hostBuilds[0].name).toBe('Server Version');
    expect(host.state.conflicts[ID_A]).toBeUndefined();
    expect(host.state.builds[ID_A]).toMatchObject({ version: 2, deleted: false });
  });
});

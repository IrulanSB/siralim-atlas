import { describe, expect, it, vi } from 'vitest';
import { makeTestBuild, testData, testIndex } from '../features/playbook/playbookTestFixtures';
import {
  ACCOUNT_LIMIT_DEFAULTS, normalizeAccountLimits, normalizeAccountUsage, normalizeBackupDailyStatus,
  normalizeBackupGlobalStatus, type AccountApiResult, type BackupSyncMutation, type BackupSyncResponse,
  type BackupSyncResultItem, type CloudBuildItem,
} from './accountApi';
import { createEmptyBuild, validateBuild } from './build';
import { migrateLegacyBuild, migrateStoredBuilds, normalizeOriginSharedId, stripLegacyCommunityNotes } from './buildMigration';
import {
  CLOUD_SYNC_STORAGE_KEY, applyLocalMutations, buildSizeBytes, classifyCloudError, cloudItemToBuild,
  createEmptyCloudSyncState, derivePendingChanges, dismissUploadPrompt, ensureSyncStateForAccount,
  enqueueExplicitMutation, getLocalOnlyBuilds, getUploadCandidates, hashBuild, isPauseActive, loadCloudSyncState,
  pauseFromFailure, resolveCloudConflict, runCloudSync, saveCloudSyncState, setAutoBackupChoice,
  stampAppliedBuild, uploadLocalBuildsToCloud, usageWithinLimits, clearPauseForRetry,
  validateBuildForCloud, isCloudBuildId,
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
interface TopFailure { result: AccountApiResult<never> }
interface ItemFailure { op: BackupSyncMutation['op']; id?: string; result: { status: number; error: string; message?: string; scope?: string; server?: CloudBuildItem } }
const FAKE_LIMITS = normalizeAccountLimits({});
function fakeResponse(
  results: BackupSyncResultItem[],
  items: CloudBuildItem[],
  latestUpdatedAt: string | null,
  overrides: Partial<BackupSyncResponse> = {},
): BackupSyncResponse {
  return {
    results,
    items,
    latestUpdatedAt,
    hasMore: false,
    nextSince: null,
    usage: normalizeAccountUsage({}),
    limits: FAKE_LIMITS,
    global: normalizeBackupGlobalStatus({ ok: true, paused: false, resetsAt: isoAt(86_400) }),
    daily: normalizeBackupDailyStatus({}),
    ...overrides,
  };
}
function makeFakeApi(seed: CloudBuildItem[] = []) {
  let clock = 100;
  const tick = () => isoAt(clock++);
  const items = new Map<string, CloudBuildItem>();
  const history = new Map<string, Map<number, CloudBuildItem>>();
  const storedResults = new Map<string, BackupSyncResultItem>();
  const purgedIds = new Set<string>();
  for (const item of seed) {
    items.set(item.id, { ...item });
    if (!history.has(item.id)) history.set(item.id, new Map());
    history.get(item.id)!.set(item.version, JSON.parse(JSON.stringify(item)) as CloudBuildItem);
  }
  const calls: { since: string | null; mutations: BackupSyncMutation[] }[] = [];
  const topFailures: TopFailure[] = [];
  const itemFailures: ItemFailure[] = [];
  const takeItemFailure = (op: BackupSyncMutation['op'], id: string) => {
    const i = itemFailures.findIndex((f) => f.op === op && (f.id === undefined || f.id === id));
    return i < 0 ? null : itemFailures.splice(i, 1)[0].result;
  };
  const snapshot = (item: CloudBuildItem): CloudBuildItem => JSON.parse(JSON.stringify(item)) as CloudBuildItem;
  const recordHistory = (item: CloudBuildItem) => {
    if (!history.has(item.id)) history.set(item.id, new Map());
    history.get(item.id)!.set(item.version, snapshot(item));
  };
  const conflict = (server: CloudBuildItem): BackupSyncResultItem => ({
    clientMutationId: '', status: 409, ok: false, error: 'version_conflict', message: 'Version conflict', server: snapshot(server),
  });
  const applyMutation = (m: BackupSyncMutation): BackupSyncResultItem => {
    const base = { clientMutationId: m.clientMutationId };
    const fail = takeItemFailure(m.op, m.buildId);
    if (fail) return { ...base, ok: false, ...fail };
    const existing = items.get(m.buildId);
    if (m.op === 'put') {
      if (m.baseVersion === undefined || m.baseVersion === null) {
        if (existing) return { ...conflict(existing), clientMutationId: m.clientMutationId };
        const now = tick();
        const item: CloudBuildItem = {
          id: m.buildId, title: m.title ?? '', build: JSON.parse(JSON.stringify(m.build ?? {})), meta: m.meta ?? {},
          version: 1, createdAt: now, updatedAt: tick(), deletedAt: null,
        };
        items.set(m.buildId, item);
        recordHistory(item);
        return { ...base, status: 200, ok: true, created: true, item: snapshot(item) };
      }
      if (!existing) return { ...base, status: 404, ok: false, error: 'build_not_found', message: 'Not found' };
      if (existing.deletedAt || existing.version !== m.baseVersion) return { ...conflict(existing), clientMutationId: m.clientMutationId };
      const item: CloudBuildItem = {
        id: m.buildId, title: m.title ?? '', build: JSON.parse(JSON.stringify(m.build ?? {})), meta: m.meta ?? {},
        version: existing.version + 1, createdAt: existing.createdAt, updatedAt: tick(), deletedAt: null,
      };
      items.set(m.buildId, item);
      recordHistory(item);
      return { ...base, status: 200, ok: true, created: false, item: snapshot(item) };
    }
    if (m.op === 'delete') {
      if (!existing) return { ...base, status: 404, ok: false, error: 'build_not_found', message: 'Not found' };
      if (existing.deletedAt) return { ...base, status: 200, ok: true, alreadyDeleted: true, item: snapshot(existing) };
      if (m.baseVersion != null && existing.version !== m.baseVersion) return { ...conflict(existing), clientMutationId: m.clientMutationId };
      const item: CloudBuildItem = { ...existing, build: null, meta: null, version: existing.version + 1, updatedAt: tick(), deletedAt: tick() };
      items.set(m.buildId, item);
      purgedIds.delete(m.buildId);
      return { ...base, status: 200, ok: true, alreadyDeleted: false, item: snapshot(item) };
    }
    if (m.op === 'restore') {
      if (!existing) return { ...base, status: 404, ok: false, error: 'build_not_found', message: 'Not found' };
      if (m.fromTrash) {
        if (!existing.deletedAt) return { ...conflict(existing), clientMutationId: m.clientMutationId };
        if (existing.version !== m.baseVersion) return { ...conflict(existing), clientMutationId: m.clientMutationId };
        const payload = history.get(m.buildId)?.get(existing.version - 1);
        const item: CloudBuildItem = {
          ...existing,
          build: payload?.build ?? existing.build,
          meta: payload?.meta ?? existing.meta,
          version: existing.version + 1,
          updatedAt: tick(),
          deletedAt: null,
        };
        items.set(m.buildId, item);
        recordHistory(item);
        return { ...base, status: 200, ok: true, restored: true, restoredFrom: { fromTrash: true }, item: snapshot(item) };
      }
      if (existing.deletedAt || existing.version !== m.baseVersion) return { ...conflict(existing), clientMutationId: m.clientMutationId };
      const target = history.get(m.buildId)?.get(m.version ?? -1);
      if (!target) return { ...base, status: 410, ok: false, error: 'version_expired', message: 'That version is no longer available.' };
      const item: CloudBuildItem = {
        ...existing,
        title: target.title,
        build: target.build ? JSON.parse(JSON.stringify(target.build)) : null,
        meta: target.meta ? JSON.parse(JSON.stringify(target.meta)) : {},
        version: existing.version + 1,
        updatedAt: tick(),
        deletedAt: null,
      };
      items.set(m.buildId, item);
      recordHistory(item);
      return { ...base, status: 200, ok: true, restored: true, restoredFrom: { version: m.version }, item: snapshot(item) };
    }
    // purge
    if (!existing) return { ...base, status: 404, ok: false, error: 'build_not_found', message: 'Not found' };
    if (!existing.deletedAt) return { ...conflict(existing), clientMutationId: m.clientMutationId, error: 'not_in_trash' };
    if (purgedIds.has(m.buildId)) return { ...base, status: 200, ok: true, purged: false, alreadyPurged: true, item: snapshot(existing) };
    purgedIds.add(m.buildId);
    return { ...base, status: 200, ok: true, purged: true, alreadyPurged: false, item: snapshot(existing) };
  };
  const api: CloudSyncApi = {
    sync: async (input) => {
      const since = input.since ?? null;
      const mutations = [...(input.mutations ?? [])];
      calls.push({ since, mutations });
      const top = topFailures.shift();
      if (top) return top.result;
      const results: BackupSyncResultItem[] = [];
      for (const m of mutations) {
        const stored = storedResults.get(m.clientMutationId);
        if (stored) {
          results.push({ ...stored, clientMutationId: m.clientMutationId });
          continue;
        }
        const result = applyMutation(m);
        storedResults.set(m.clientMutationId, result);
        results.push(result);
      }
      const all = Array.from(items.values()).sort((a, b) => a.updatedAt.localeCompare(b.updatedAt) || a.id.localeCompare(b.id));
      const list = all
        .filter((item) => !since || item.updatedAt >= since)
        .map((item) => snapshot(item));
      const latest = all.reduce<string | null>((max, item) => (!max || item.updatedAt > max ? item.updatedAt : max), null);
      const active = all.filter((item) => !item.deletedAt);
      const usage = normalizeAccountUsage({
        buildsCount: active.length,
        bytesUsed: active.reduce((sum, item) => sum + buildSizeBytes(item.build ?? {}), 0),
        totalBuilds: all.length,
        totalBytes: active.reduce((sum, item) => sum + buildSizeBytes(item.build ?? {}), 0),
        rows: all.length,
      });
      return { ok: true, status: 200, data: fakeResponse(results, list, latest, { usage }) };
    },
  };
  return {
    api,
    items,
    history,
    calls,
    tick,
    mutations: () => calls.flatMap((call) => call.mutations),
    failTop: (result: AccountApiResult<never>) => { topFailures.push({ result }); },
    failItem: (op: BackupSyncMutation['op'], result: ItemFailure['result'], id?: string) => { itemFailures.push({ op, id, result }); },
    snapshot,
  };
}
function enabledState(overrides: Partial<CloudSyncState> = {}): CloudSyncState {
  return { ...createEmptyCloudSyncState(ACCOUNT), initialized: true, autoBackup: 'enabled', ...overrides };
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

describe('cloudSync helpers, state, limits and error classification', () => {
  it('hashes/validates builds, persists the new state shape and classifies cloud errors + pauses', () => {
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
    expect(ACCOUNT_LIMIT_DEFAULTS).toMatchObject({
      maxBuilds: 150, maxActiveBuilds: 150, maxActiveBytes: 4 * 1024 * 1024,
      maxTotalBytes: 16 * 1024 * 1024, maxHistoryBytes: 8 * 1024 * 1024, maxTrashBytes: 4 * 1024 * 1024,
      maxBuildBytes: 256 * 1024, maxMetaBytes: 32 * 1024, maxVersionsPerBuild: 5, trashRetentionDays: 30,
      maxMutationsPerSync: 10, dailyWriteCredits: 200, dailySyncCalls: 2000,
    });
    const huge = validateBuildForCloud(makeBuild(ID_A, 'Huge', { notes: 'x'.repeat(300_000) }));
    expect(huge).toMatchObject({ ok: false, kind: 'oversized' });
    expect(huge.message).toMatch(/256 KB/);
    expect(validateBuildForCloud(makeBuild(ID_A, 'Fits', { notes: 'x'.repeat(140_000) })).ok).toBe(true);

    const entries = new Map<string, string>();
    const storage = {
      getItem: (k: string) => entries.get(k) ?? null,
      setItem: (k: string, v: string) => { entries.set(k, v); },
      removeItem: (k: string) => { entries.delete(k); },
    };
    const state = createEmptyCloudSyncState(ACCOUNT);
    state.builds[ID_A] = { version: 2, hash: 'abc', serverUpdatedAt: isoAt(1), deleted: false, title: 'Alpha' };
    state.cursor = isoAt(20);
    state.autoBackup = 'enabled';
    state.dismissed[ID_B] = true;
    state.conflicts[ID_C] = { id: ID_C, title: 'C', local: null, server: makeCloudItem(makeBuild(ID_C, 'C'), 2), reason: 'delete_conflict', detectedAt: isoAt(5) };
    state.outbox.push({
      clientMutationId: 'm_test_1', op: 'put', buildId: ID_A, baseVersion: 2, hash: 'abc', title: 'Alpha',
      createdAt: isoAt(2), source: 'auto',
    });
    state.pause = { kind: 'budget', error: 'sync_budget_exceeded', message: 'Budget', until: T0 + 900_000, resetsAt: isoAt(3600), at: isoAt(1) };
    state.usage = normalizeAccountUsage({ buildsCount: 1, bytesUsed: 100, versionsCount: 2, versionsBytes: 200, trashCount: 0, trashBytes: 0, totalBytes: 300 });
    state.limits = normalizeAccountLimits({ maxActiveBuilds: 150, maxActiveBytes: 4 * 1024 * 1024, maxTotalBytes: 16 * 1024 * 1024 });
    state.global = normalizeBackupGlobalStatus({ ok: true, paused: false, resetsAt: isoAt(3600) });
    state.daily = normalizeBackupDailyStatus({ creditsRemaining: 180, creditsUsed: 20, creditsLimit: 200 });
    saveCloudSyncState(state, storage);
    expect(entries.has(CLOUD_SYNC_STORAGE_KEY)).toBe(true);
    expect(loadCloudSyncState(storage, ACCOUNT)).toEqual(state);
    expect(loadCloudSyncState(storage, 'usr_other')).toMatchObject({ accountId: 'usr_other', builds: {}, outbox: [], autoBackup: 'unset' });
    expect(ensureSyncStateForAccount(state, ACCOUNT)).toBe(state);
    expect(ensureSyncStateForAccount(state, 'usr_other').accountId).toBe('usr_other');

    // Legacy states map into the new one-time auto-backup choice.
    expect(loadCloudSyncState({ getItem: () => JSON.stringify({ accountId: ACCOUNT, initialized: true, uploadPromptPending: true }), setItem: () => {}, removeItem: () => {} }, ACCOUNT).autoBackup).toBe('unset');
    expect(loadCloudSyncState({ getItem: () => JSON.stringify({ accountId: ACCOUNT, initialized: true, uploadPromptPending: false, dismissed: { [ID_A]: true } }), setItem: () => {}, removeItem: () => {} }, ACCOUNT).autoBackup).toBe('local_only');
    expect(loadCloudSyncState({ getItem: () => JSON.stringify({ accountId: ACCOUNT, initialized: true, uploadPromptPending: false }), setItem: () => {}, removeItem: () => {} }, ACCOUNT).autoBackup).toBe('enabled');

    expect(classifyCloudError({ ok: false, error: 'build_quota_exceeded', status: 409 })).toMatchObject({ kind: 'quota', retryable: false });
    expect(classifyCloudError({ ok: false, error: 'build_quota_exceeded', status: 409 }).message).toMatch(/150 active builds/);
    expect(classifyCloudError({ ok: false, error: 'storage_quota_exceeded', status: 413 }).message).toMatch(/4\.0 MB|4 MB/);
    expect(classifyCloudError({ ok: false, error: 'storage_quota_exceeded', status: 413, scope: 'history' }).message).toMatch(/history/);
    expect(classifyCloudError({ ok: false, error: 'build_too_large', status: 413 }).kind).toBe('oversized');
    expect(classifyCloudError({ ok: false, error: 'build_too_large', status: 413 }).message).toMatch(/256 KB/);
    expect(classifyCloudError({ ok: false, error: 'network_error', network: true })).toMatchObject({ kind: 'retryable', retryable: true });
    expect(classifyCloudError({ ok: false, error: 'rate_limited', status: 429, retryAfter: 5 })).toMatchObject({ kind: 'retryable', retryable: true });
    expect(classifyCloudError({ ok: false, error: 'sync_budget_exceeded', status: 429, retryAfter: 30, reason: 'credits' })).toMatchObject({ kind: 'paused', retryable: false });
    expect(classifyCloudError({ ok: false, error: 'sync_budget_exceeded', status: 429, reason: 'credits' }).message).toMatch(/200 backup credits/);
    expect(classifyCloudError({ ok: false, error: 'cloud_backup_paused', status: 503 })).toMatchObject({ kind: 'paused', retryable: false });
    expect(classifyCloudError({ ok: false, error: 'version_expired', status: 410 })).toMatchObject({ kind: 'invalid' });
    expect(classifyCloudError({ ok: false, error: 'invalid_session', status: 401 })).toMatchObject({ kind: 'auth', retryable: false });
    expect(classifyCloudError({ ok: false, error: 'version_conflict', status: 409, server: makeCloudItem(build) }).kind).toBe('conflict');

    const now = T0;
    expect(pauseFromFailure({ ok: false, error: 'sync_budget_exceeded', status: 429, retryAfter: 45, resetsAt: isoAt(60), reason: 'credits' }, now)).toMatchObject({
      kind: 'budget', reason: 'credits', until: now + 60_000, resetsAt: isoAt(60),
    });
    expect(pauseFromFailure({ ok: false, error: 'cloud_backup_paused', status: 503, retryAfter: 30, resetsAt: isoAt(30), global: { ok: false, paused: true, resetsAt: isoAt(30), reason: 'capacity' } }, now)).toMatchObject({
      kind: 'paused', reason: 'capacity', until: now + 30_000,
    });
    expect(isPauseActive(null, now)).toBe(false);
    expect(isPauseActive({ kind: 'budget', error: 'x', message: 'x', until: now + 1000, at: isoAt(0) }, now)).toBe(true);
    expect(isPauseActive({ kind: 'budget', error: 'x', message: 'x', until: now - 1, at: isoAt(0) }, now)).toBe(false);
    expect(isPauseActive({ kind: 'quota', error: 'x', message: 'x', until: null, at: isoAt(0) }, now)).toBe(true);
  });
});

describe('cloudSync auto-backup opt-in, outbox and batched upload', () => {
  it('pulls on first sign-in without uploading, then uploads ALL builds once enabled', async () => {
    const localA = makeBuild(ID_A, 'Local A');
    expect(getUploadCandidates(createEmptyCloudSyncState(ACCOUNT), [localA])).toHaveLength(1);
    const remote = makeBuild(ID_B, 'Remote B');
    const fake = makeFakeApi([makeCloudItem(remote, 1, isoAt(50))]);
    const host = makeHost(fake.api, createEmptyCloudSyncState(), [cloneBuild(localA)]);
    const result = await runCloudSync(host);
    expect(result).toMatchObject({ status: 'ok', promptPending: true, outboxPending: 0 });
    expect(host.state).toMatchObject({ initialized: true, autoBackup: 'unset', cursor: isoAt(50) });
    expect(host.builds.map((b) => b.id).sort()).toEqual([ID_A, ID_B]);
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0]).toMatchObject({ since: null, mutations: [] });
    expect(getUploadCandidates(host.state, host.builds).map((c) => c.id)).toEqual([ID_A]);
    // Unset+initialized does not keep calling the network.
    await runCloudSync(host);
    expect(fake.calls).toHaveLength(1);

    // Enabling auto-backup clears dismissals and uploads all local builds without a per-build prompt.
    host.state = setAutoBackupChoice(host, 'enabled');
    expect(host.state.autoBackup).toBe('enabled');
    const uploadRun = await runCloudSync(host);
    expect(uploadRun).toMatchObject({ status: 'ok', promptPending: false, pushed: 1 });
    expect(fake.mutations().map((m) => [m.op, m.buildId])).toEqual([['put', ID_A]]);
    expect(host.state.builds[ID_A]).toMatchObject({ version: 1, deleted: false });
    expect(host.state.builds[ID_A].hash).toBe(hashBuild(localA));

    // Local-only keeps everything on device (no network) until enabled later.
    const localOnlyFake = makeFakeApi();
    const localOnlyHost = makeHost(localOnlyFake.api, createEmptyCloudSyncState(), [cloneBuild(localA)]);
    await runCloudSync(localOnlyHost);
    setAutoBackupChoice(localOnlyHost, 'local_only');
    localOnlyHost.builds = [cloneBuild(makeBuild(ID_C, 'New C'))];
    const localOnlyRun = await runCloudSync(localOnlyHost);
    expect(localOnlyRun.status).toBe('ok');
    expect(localOnlyFake.mutations()).toHaveLength(0);
    expect(localOnlyHost.builds).toHaveLength(1);
    setAutoBackupChoice(localOnlyHost, 'enabled');
    expect((await runCloudSync(localOnlyHost)).pushed).toBe(1);
    expect(localOnlyFake.mutations().map((m) => m.buildId)).toEqual([ID_C]);
  });

  it('batches ≤10 mutations, persists intents before sending, and replays idempotently on retry/reload', async () => {
    const builds = Array.from({ length: 12 }, (_, i) => makeBuild(`build_${String(i + 1).padStart(4, '0')}`, `Build ${i + 1}`));
    const fake = makeFakeApi();
    const state = { ...createEmptyCloudSyncState(ACCOUNT), initialized: true, autoBackup: 'enabled' as const };
    const host = makeHost(fake.api, state, builds.map(cloneBuild));
    const created = await runCloudSync(host);
    expect(created.status).toBe('ok');
    expect(created.pushed).toBe(12);
    const mutationCalls = fake.calls.filter((c) => c.mutations.length > 0);
    expect(mutationCalls.map((c) => c.mutations.length)).toEqual([10, 2]);
    expect(fake.calls.every((c) => c.mutations.length <= 10)).toBe(true);
    expect(host.state.outbox).toEqual([]);
    expect(Object.keys(host.state.builds)).toHaveLength(12);
    // Intents are saved before the first network request.
    expect(host.saved.some((s) => s.outbox.length === 12)).toBe(true);

    // Network failure keeps the intent; retry reuses the same clientMutationId.
    const offlineFake = makeFakeApi();
    const offlineHost = makeHost(offlineFake.api, { ...createEmptyCloudSyncState(ACCOUNT), initialized: true, autoBackup: 'enabled' }, [cloneBuild(makeBuild(ID_A, 'Offline'))]);
    offlineFake.failTop({ ok: false, error: 'network_error', network: true, message: 'offline' });
    const offline = await runCloudSync(offlineHost);
    expect(offline.status).toBe('offline');
    expect(offline.error?.retryable).toBe(true);
    expect(offlineHost.state.outbox).toHaveLength(1);
    const firstId = offlineHost.state.outbox[0].clientMutationId;
    expect(isCloudBuildId(ID_A)).toBe(true);
    expect(await runCloudSync(offlineHost)).toMatchObject({ status: 'ok', pushed: 1 });
    expect(offlineFake.mutations().map((m) => m.clientMutationId)).toEqual([firstId, firstId]);
    expect(offlineHost.state.outbox).toEqual([]);

    // Response lost after the server applied the batch: replay returns the stored result (no v2).
    const replayFake = makeFakeApi();
    const realSync = replayFake.api.sync;
    let drop = true;
    const replayApi: CloudSyncApi = {
      sync: async (input) => {
        if (drop) {
          await realSync(input);
          drop = false;
          return { ok: false, error: 'network_error', network: true, message: 'connection dropped' };
        }
        return realSync(input);
      },
    };
    const replayHost = makeHost(replayApi, { ...createEmptyCloudSyncState(ACCOUNT), initialized: true, autoBackup: 'enabled' }, [cloneBuild(makeBuild(ID_A, 'Replay'))]);
    expect((await runCloudSync(replayHost)).status).toBe('offline');
    expect(replayHost.state.outbox).toHaveLength(1);
    const replayId = replayHost.state.outbox[0].clientMutationId;
    expect((await runCloudSync(replayHost)).status).toBe('ok');
    expect(replayHost.state.builds[ID_A]).toMatchObject({ version: 1, deleted: false });
    expect(replayHost.state.outbox).toEqual([]);
    expect(replayFake.items.get(ID_A)?.version).toBe(1);
    const putCalls = replayFake.calls.filter((c) => c.mutations.some((m) => m.op === 'put'));
    expect(putCalls.every((c) => c.mutations[0].clientMutationId === replayId)).toBe(true);

    // Reload: state loaded from storage with the leftover outbox replays with the same id.
    const savedState: CloudSyncState = JSON.parse(JSON.stringify(offlineHost.state)) as CloudSyncState;
    const reloadFake = makeFakeApi();
    const reloadHost = makeHost(reloadFake.api, { ...savedState, outbox: [] }, [cloneBuild(makeBuild(ID_A, 'Offline'))]);
    const enq = enqueueExplicitMutation(reloadHost.state, { op: 'put', buildId: ID_C, title: 'C', hash: hashBuild(makeBuild(ID_C, 'C')) }, T0);
    reloadHost.state = enq.state;
    reloadHost.builds = [cloneBuild(makeBuild(ID_A, 'Offline')), cloneBuild(makeBuild(ID_C, 'C'))];
    const roundTrip = loadCloudSyncState({
      getItem: () => JSON.stringify(reloadHost.state),
      setItem: () => {},
      removeItem: () => {},
    }, ACCOUNT);
    expect(roundTrip.outbox[0].clientMutationId).toBe(enq.entry.clientMutationId);
    reloadHost.state = roundTrip;
    expect((await runCloudSync(reloadHost)).status).toBe('ok');
    expect(reloadFake.mutations().map((m) => m.clientMutationId)).toEqual([enq.entry.clientMutationId]);
  });

  it('skips oversized/invalid builds, pauses on quota, and uploads explicit local builds with report', async () => {
    const localA = makeBuild(ID_A, 'Local A');
    const oversized = makeBuild(ID_B, 'Too Big', { notes: 'x'.repeat(300_000) });
    const uploadFake = makeFakeApi();
    const uploadHost = makeHost(uploadFake.api, { ...createEmptyCloudSyncState(ACCOUNT), initialized: true, autoBackup: 'enabled' }, [cloneBuild(localA), cloneBuild(oversized)]);
    const first = await runCloudSync(uploadHost);
    expect(first).toMatchObject({ status: 'ok', pushed: 1, failed: 1 });
    expect(uploadHost.state.failed[ID_B]).toMatchObject({ kind: 'oversized' });
    expect(uploadFake.mutations().map((m) => m.buildId)).toEqual([ID_A]);
    expect(uploadHost.builds).toHaveLength(2);

    const upload2Fake = makeFakeApi();
    const upload2Host = makeHost(upload2Fake.api, createEmptyCloudSyncState(), [cloneBuild(localA), cloneBuild(oversized)]);
    await runCloudSync(upload2Host);
    const upload = await uploadLocalBuildsToCloud(upload2Host);
    expect(upload.status).toBe('ok');
    expect(upload.uploaded).toEqual([{ id: ID_A, title: 'Local A', version: 1 }]);
    expect(upload.skipped[0]).toMatchObject({ id: ID_B, title: 'Too Big', reason: 'oversized' });
    expect(upload2Host.state.failed[ID_B]).toMatchObject({ kind: 'oversized' });
    expect(upload2Host.state.autoBackup).toBe('enabled');
    expect(derivePendingChanges(upload2Host.state, upload2Host.builds).pendingCount).toBe(0);

    const quotaFake = makeFakeApi();
    quotaFake.failItem('put', { status: 409, error: 'build_quota_exceeded', message: 'Active build limit reached (max 150).' }, ID_A);
    const quotaHost = makeHost(quotaFake.api, { ...createEmptyCloudSyncState(ACCOUNT), initialized: true, autoBackup: 'enabled' }, [cloneBuild(localA)]);
    const quotaRun = await runCloudSync(quotaHost);
    expect(quotaRun).toMatchObject({ status: 'paused', paused: true, failed: 1 });
    expect(quotaRun.error?.message).toMatch(/150 active builds/);
    expect(quotaHost.state.failed[ID_A]).toMatchObject({ kind: 'quota' });
    expect(quotaHost.state.pause).toMatchObject({ kind: 'quota', error: 'build_quota_exceeded', until: null });
    expect(quotaHost.state.outbox).toEqual([]);
    expect(quotaHost.builds).toEqual([localA]);
    expect(derivePendingChanges(quotaHost.state, quotaHost.builds).pendingCount).toBe(0);
    // Auto-retry stays stopped while quota-paused.
    const callsBefore = quotaFake.calls.length;
    expect((await runCloudSync(quotaHost)).status).toBe('paused');
    expect(quotaFake.calls.length).toBe(callsBefore);
    // Editing the build clears the failure hash so a later explicit retry can upload it.
    quotaHost.builds = [cloneBuild(makeBuild(ID_A, 'Quota Build Slim'))];
    quotaHost.state = { ...quotaHost.state, pause: null };
    expect((await runCloudSync(quotaHost)).pushed).toBe(1);
    expect(quotaHost.state.failed[ID_A]).toBeUndefined();

    const quotaUploadFake = makeFakeApi();
    quotaUploadFake.failItem('put', { status: 409, error: 'build_quota_exceeded', message: 'Active build limit reached (max 150).' }, ID_A);
    const quotaUploadHost = makeHost(quotaUploadFake.api, { ...createEmptyCloudSyncState(ACCOUNT), initialized: true, autoBackup: 'enabled' }, [cloneBuild(localA)]);
    const quotaUpload = await uploadLocalBuildsToCloud(quotaUploadHost);
    expect(quotaUpload.uploaded).toEqual([]);
    expect(quotaUpload.skipped[0]).toMatchObject({ id: ID_A, reason: 'build_quota_exceeded' });
    expect(quotaUpload.skipped[0].message).toMatch(/150 active builds/);
    expect(quotaUploadHost.state.failed[ID_A]).toMatchObject({ kind: 'quota' });
    expect(quotaUploadHost.builds).toEqual([localA]);
  });
});

describe('cloudSync pull, push, conflicts, pause and explicit version/trash mutations', () => {
  it('pulls clean updates/tombstones/pagination and records conflicts instead of overwriting', async () => {
    const base = makeBuild(ID_A, 'Base');
    const page1 = makeCloudItem(base, 1, isoAt(10));
    const b2 = makeBuild(ID_B, 'Page 2');
    const item2 = makeCloudItem(b2, 1, isoAt(20));
    const fake = makeFakeApi([page1, item2]);
    const listCalls: (string | null | undefined)[] = [];
    let pageCall = 0;
    const realSync = fake.api.sync;
    const api: CloudSyncApi = {
      sync: async (input) => {
        listCalls.push(input.since);
        pageCall += 1;
        if (pageCall === 1) {
          return { ok: true, status: 200, data: fakeResponse([], [page1], isoAt(20), { hasMore: true, nextSince: isoAt(10) }) };
        }
        if (pageCall === 2) {
          return { ok: true, status: 200, data: fakeResponse([], [item2], isoAt(20), { hasMore: false, nextSince: null }) };
        }
        return realSync(input);
      },
    };
    const host = makeHost(api, enabledState(), [cloneBuild(base)]);
    await runCloudSync(host);
    expect(listCalls.slice(0, 2)).toEqual([null, isoAt(10)]);
    expect(host.builds.map((b) => b.id).sort()).toEqual([ID_A, ID_B]);
    expect(host.state.cursor).toBe(isoAt(20));

    const updateBase = makeBuild(ID_A, 'Base');
    const updateFake = makeFakeApi([makeCloudItem(updateBase, 1, isoAt(10))]);
    const updateHost = makeHost(updateFake.api, enabledState(), [cloneBuild(updateBase)]);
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

    // Divergent local + remote edit → conflict recorded, local edit queued as put, neither overwritten.
    const syncBase = makeBuild(ID_A, 'Base');
    const syncFake = makeFakeApi([makeCloudItem(syncBase, 1, isoAt(10))]);
    const syncHost = makeHost(syncFake.api, enabledState(), [cloneBuild(syncBase)]);
    await runCloudSync(syncHost);
    syncHost.builds = [cloneBuild(makeBuild(ID_A, 'Local Edit'))];
    syncFake.items.set(ID_A, makeCloudItem(makeBuild(ID_A, 'Remote Edit'), 2, syncFake.tick()));
    const conflictRun = await runCloudSync(syncHost);
    expect(conflictRun).toMatchObject({ status: 'ok', conflicts: 1, pushed: 0 });
    expect(syncHost.state.conflicts[ID_A]).toMatchObject({ id: ID_A, reason: 'both_changed', title: 'Local Edit' });
    expect(syncHost.state.conflicts[ID_A].server.version).toBe(2);
    expect(syncHost.builds[0].name).toBe('Local Edit');
    expect(syncFake.items.get(ID_A)?.title).toBe('Remote Edit');
    expect(syncHost.state.builds[ID_A].version).toBe(1);
    expect(syncHost.state.outbox).toEqual([]);

    // Same content both sides → silently adopt the newer server version.
    const sameEdit = makeBuild(ID_A, 'Same Edit');
    const sameFake = makeFakeApi([makeCloudItem(makeBuild(ID_A, 'Same Base'), 1, isoAt(10))]);
    const sameHost = makeHost(sameFake.api, enabledState(), [cloneBuild(makeBuild(ID_A, 'Same Base'))]);
    await runCloudSync(sameHost);
    sameHost.builds = [cloneBuild(sameEdit)];
    sameFake.items.set(ID_A, makeCloudItem(sameEdit, 2, sameFake.tick()));
    expect(await runCloudSync(sameHost)).toMatchObject({ conflicts: 0 });
    expect(sameHost.state.builds[ID_A]).toMatchObject({ version: 2, hash: hashBuild(sameEdit), deleted: false });

    const device = makeBuild(ID_A, 'Device Copy');
    const unknownFake = makeFakeApi([makeCloudItem(makeBuild(ID_A, 'Cloud Copy'), 3)]);
    const unknownHost = makeHost(unknownFake.api, enabledState(), [cloneBuild(device)]);
    expect(await runCloudSync(unknownHost)).toMatchObject({ conflicts: 1 });
    expect(unknownHost.state.conflicts[ID_A]).toMatchObject({ reason: 'id_exists' });
    expect(unknownHost.builds[0].name).toBe('Device Copy');
    const tombFake = makeFakeApi([{ ...makeCloudItem(makeBuild(ID_B, 'Gone'), 4, isoAt(70)), build: null, meta: null, deletedAt: isoAt(70) }]);
    const tombHost = makeHost(tombFake.api, enabledState(), [cloneBuild(makeBuild(ID_B, 'Keep Me'))]);
    expect(await runCloudSync(tombHost)).toMatchObject({ conflicts: 1 });
    expect(tombHost.state.conflicts[ID_B]).toMatchObject({ reason: 'remote_deleted' });
    expect(tombHost.builds.map((b) => b.id)).toEqual([ID_B]);

    // Local delete vs remote edit → delete_conflict; remote deleted too → clean tombstone.
    const delFake = makeFakeApi([makeCloudItem(syncBase, 1, isoAt(10))]);
    const delHost = makeHost(delFake.api, enabledState(), [cloneBuild(syncBase)]);
    await runCloudSync(delHost);
    delHost.builds = [];
    delFake.items.set(ID_A, makeCloudItem(makeBuild(ID_A, 'Remote Edit'), 2, delFake.tick()));
    expect(await runCloudSync(delHost)).toMatchObject({ conflicts: 1 });
    expect(delHost.state.conflicts[ID_A]).toMatchObject({ reason: 'delete_conflict' });
    const bBase = makeBuild(ID_B, 'Base B');
    const bothFake = makeFakeApi([makeCloudItem(bBase, 1, isoAt(10))]);
    const bothHost = makeHost(bothFake.api, enabledState(), [cloneBuild(bBase)]);
    await runCloudSync(bothHost);
    bothHost.builds = [];
    bothFake.items.set(ID_B, { ...makeCloudItem(bBase, 2, isoAt(30)), build: null, meta: null, deletedAt: isoAt(30) });
    expect(await runCloudSync(bothHost)).toMatchObject({ conflicts: 0 });
    expect(bothHost.state.builds[ID_B]).toMatchObject({ version: 2, deleted: true });
  });

  it('pushes creates/edits/deletes and handles offline, 401, 429/503 pauses, 404, oversized and restore/purge outbox ops', async () => {
    const fake = makeFakeApi();
    const host = makeHost(fake.api, enabledState(), []);
    await runCloudSync(host);
    expect(host.state.initialized).toBe(true);
    const build = makeBuild(ID_A, 'Mine');
    host.builds = [cloneBuild(build)];
    const created = await runCloudSync(host);
    expect(created.pushed).toBe(1);
    const put1 = fake.mutations()[0];
    expect(put1).toMatchObject({ op: 'put', buildId: ID_A });
    expect(put1.baseVersion).toBeUndefined();
    expect(host.state.builds[ID_A]).toMatchObject({ version: 1, hash: hashBuild(build), deleted: false });
    const callsAfterCreate = fake.calls.length;
    await runCloudSync(host);
    expect(fake.mutations()).toHaveLength(1);
    expect(fake.calls.length).toBeGreaterThan(callsAfterCreate);
    const edited = makeBuild(ID_A, 'Mine Edited');
    host.builds = [cloneBuild(edited)];
    expect(derivePendingChanges(host.state, host.builds).changedIds).toEqual([ID_A]);
    expect((await runCloudSync(host)).pushed).toBe(1);
    expect(fake.mutations()[1]).toMatchObject({ op: 'put', buildId: ID_A, baseVersion: 1 });
    expect(host.state.builds[ID_A]).toMatchObject({ version: 2, hash: hashBuild(edited) });
    // Empty local library: auto-delete is guarded (never mass-delete cloud builds).
    host.builds = [];
    const emptyPending = derivePendingChanges(host.state, host.builds);
    expect(emptyPending.deleteIds).toEqual([]);
    expect(emptyPending.guardedDeleteIds).toEqual([ID_A]);
    const guardedRun = await runCloudSync(host);
    expect(guardedRun).toMatchObject({ status: 'ok', deleted: 0, blockedDeletes: 1 });
    expect(fake.items.get(ID_A)?.deletedAt).toBeNull();
    expect(host.state.builds[ID_A]).toMatchObject({ version: 2, deleted: false });
    // With another build still present locally, a single delete syncs normally.
    const keepB = makeBuild(ID_B, 'Keep B');
    host.builds = [cloneBuild(edited), cloneBuild(keepB)];
    expect((await runCloudSync(host)).pushed).toBe(1);
    host.builds = [cloneBuild(keepB)];
    expect(derivePendingChanges(host.state, host.builds)).toMatchObject({ deleteIds: [ID_A], guardedDeleteIds: [] });
    expect((await runCloudSync(host)).deleted).toBe(1);
    expect(fake.mutations().some((m) => m.op === 'delete' && m.buildId === ID_A)).toBe(true);
    expect(fake.items.get(ID_A)?.deletedAt).not.toBeNull();
    expect(host.state.builds[ID_A]).toMatchObject({ deleted: true, hash: '' });
    const countAfterDelete = fake.mutations().length;
    await runCloudSync(host);
    expect(fake.mutations()).toHaveLength(countAfterDelete);

    // 401 session invalid.
    const unauthFake = makeFakeApi();
    unauthFake.failTop({ ok: false, error: 'invalid_session', message: 'Session expired', status: 401 });
    const local = makeBuild(ID_A, 'Local');
    const unauthHost = makeHost(unauthFake.api, enabledState(), [cloneBuild(local)]);
    const unauth = await runCloudSync(unauthHost);
    expect(unauth.status).toBe('unauthorized');
    expect(unauth.error?.retryable).toBe(false);
    expect(unauthHost.builds).toEqual([local]);
    expect(unauthHost.state.outbox).toHaveLength(1);

    // 429 daily budget: pause with until/resetsAt, auto-retry stops until time passes, outbox kept.
    const nowRef = { value: T0 + 500_000 };
    const budgetFake = makeFakeApi();
    const budgetResetsAt = new Date(nowRef.value + 30_000).toISOString();
    budgetFake.failTop({
      ok: false, error: 'sync_budget_exceeded', status: 429, reason: 'credits', retryAfter: 30, resetsAt: budgetResetsAt,
      usage: normalizeAccountUsage({ buildsCount: 0, bytesUsed: 0 }),
      limits: normalizeAccountLimits({}),
      global: normalizeBackupGlobalStatus({ ok: true, paused: false, resetsAt: budgetResetsAt }),
      daily: normalizeBackupDailyStatus({ creditsRemaining: 0, creditsUsed: 200, creditsLimit: 200 }),
    });
    const budgetHost = makeHost(budgetFake.api, enabledState(), [cloneBuild(makeBuild(ID_A, 'Budget'))]);
    budgetHost.now = () => nowRef.value;
    const budgetRun = await runCloudSync(budgetHost);
    expect(budgetRun).toMatchObject({ status: 'paused', paused: true, error: { retryable: false } });
    expect(budgetHost.state.pause).toMatchObject({ kind: 'budget', reason: 'credits' });
    expect(budgetHost.state.pause?.until).toBe(nowRef.value + 30_000);
    expect(budgetHost.state.outbox).toHaveLength(1);
    expect(budgetHost.state.daily).toMatchObject({ creditsRemaining: 0, creditsUsed: 200 });
    const callsAtPause = budgetFake.calls.length;
    expect((await runCloudSync(budgetHost)).status).toBe('paused');
    expect(budgetFake.calls.length).toBe(callsAtPause);
    nowRef.value += 31_000;
    expect((await runCloudSync(budgetHost)).status).toBe('ok');
    expect(budgetHost.state.pause).toBeNull();
    expect(budgetHost.state.outbox).toEqual([]);

    // 503 global pause: same pause semantics, pause reason + resetsAt surfaced.
    const pausedFake = makeFakeApi();
    pausedFake.failTop({
      ok: false, error: 'cloud_backup_paused', status: 503, reason: 'capacity', retryAfter: 45, resetsAt: isoAt(545),
      global: normalizeBackupGlobalStatus({ ok: false, paused: true, resetsAt: isoAt(545), reason: 'capacity' }),
    });
    const pausedHost = makeHost(pausedFake.api, enabledState(), [cloneBuild(makeBuild(ID_A, 'Paused'))]);
    const pausedRun = await runCloudSync(pausedHost);
    expect(pausedRun).toMatchObject({ status: 'paused', paused: true });
    expect(pausedHost.state.pause).toMatchObject({ kind: 'paused', reason: 'capacity', resetsAt: isoAt(545) });
    expect(pausedHost.state.outbox).toHaveLength(1);

    // Oversized local builds are never sent and stay in the library.
    const huge = makeBuild(ID_A, 'Huge', { notes: 'x'.repeat(300_000) });
    const hugeFake = makeFakeApi();
    const hugeHost = makeHost(hugeFake.api, enabledState(), [cloneBuild(huge)]);
    expect(await runCloudSync(hugeHost)).toMatchObject({ failed: 1 });
    expect(hugeFake.mutations()).toHaveLength(0);
    expect(hugeHost.state.failed[ID_A]).toMatchObject({ kind: 'oversized' });
    expect(hugeHost.builds).toHaveLength(1);

    // Delete of a cloud build missing on the server (404) clears the stale sync entry.
    const goneFake = makeFakeApi();
    const goneHost = makeHost(goneFake.api, enabledState(), [cloneBuild(makeBuild(ID_B, 'B')), cloneBuild(makeBuild(ID_C, 'C'))]);
    await runCloudSync(goneHost);
    goneHost.builds = [cloneBuild(makeBuild(ID_C, 'C'))];
    goneFake.items.delete(ID_B);
    expect((await runCloudSync(goneHost)).status).toBe('ok');
    expect(goneHost.state.builds[ID_B]).toBeUndefined();

    // Version history restore + 409 conflict outcome + resend with server baseVersion; trash restore + purge.
    const v1 = makeBuild(ID_A, 'Version One');
    const versionFake = makeFakeApi([makeCloudItem(v1, 1, isoAt(10))]);
    const versionHost = makeHost(versionFake.api, enabledState(), [cloneBuild(v1)]);
    await runCloudSync(versionHost);
    versionHost.builds = [cloneBuild(makeBuild(ID_A, 'Version Two'))];
    await runCloudSync(versionHost);
    versionHost.builds = [cloneBuild(makeBuild(ID_A, 'Version Three'))];
    await runCloudSync(versionHost);
    expect(versionHost.state.builds[ID_A].version).toBe(3);
    // Restore v1: server is at v3, so with baseVersion 2 it returns 409 + server.
    const conflictRestore = enqueueExplicitMutation(versionHost.state, { op: 'restore', buildId: ID_A, version: 1, baseVersion: 2, title: 'Version Three' }, T0);
    versionHost.state = conflictRestore.state;
    const conflictRun2 = await runCloudSync(versionHost);
    const conflictResult = conflictRun2.mutationResults[conflictRestore.entry.clientMutationId];
    expect(conflictResult).toMatchObject({ status: 409, ok: false, error: 'version_conflict' });
    expect(conflictResult.server?.version).toBe(3);
    expect(versionHost.state.outbox).toEqual([]);
    expect(versionHost.state.builds[ID_A].version).toBe(3);
    // Resend with the server copy's baseVersion → success updates cloud + local build.
    const retryRestore = enqueueExplicitMutation(versionHost.state, { op: 'restore', buildId: ID_A, version: 1, baseVersion: 3, title: 'Version Three' }, T0);
    versionHost.state = retryRestore.state;
    const restoredRun = await runCloudSync(versionHost);
    expect(restoredRun.mutationResults[retryRestore.entry.clientMutationId]).toMatchObject({ status: 200, ok: true, restored: true });
    expect(versionHost.builds[0].name).toBe('Version One');
    expect(versionHost.state.builds[ID_A]).toMatchObject({ version: 4, deleted: false });
    expect(versionHost.state.builds[ID_A].hash).toBe(hashBuild(versionHost.builds[0]));
    // Missing version → 410 version_expired.
    const expired = enqueueExplicitMutation(versionHost.state, { op: 'restore', buildId: ID_A, version: 99, baseVersion: 4, title: 'Version One' }, T0);
    versionHost.state = expired.state;
    const expiredRun = await runCloudSync(versionHost);
    expect(expiredRun.mutationResults[expired.entry.clientMutationId]).toMatchObject({ status: 410, ok: false, error: 'version_expired' });

    // Delete → trash; restore fromTrash applies the payload locally; purge succeeds.
    versionHost.builds = [cloneBuild(keepB)];
    await runCloudSync(versionHost);
    expect(versionHost.state.builds[ID_A]).toMatchObject({ version: 5, deleted: true });
    const trashItem = versionFake.items.get(ID_A)!;
    expect(trashItem.deletedAt).not.toBeNull();
    const trashRestore = enqueueExplicitMutation(versionHost.state, { op: 'restore', buildId: ID_A, fromTrash: true, baseVersion: trashItem.version, title: 'Version One' }, T0);
    versionHost.state = trashRestore.state;
    const trashRun = await runCloudSync(versionHost);
    expect(trashRun.mutationResults[trashRestore.entry.clientMutationId]).toMatchObject({ status: 200, ok: true, restoredFrom: { fromTrash: true } });
    expect(versionHost.builds[0].id).toBe(ID_A);
    expect(versionHost.state.builds[ID_A]).toMatchObject({ version: 6, deleted: false });
    versionHost.builds = [cloneBuild(keepB)];
    await runCloudSync(versionHost);
    const purge = enqueueExplicitMutation(versionHost.state, { op: 'purge', buildId: ID_A, title: 'Version One' }, T0);
    versionHost.state = purge.state;
    const purgeRun = await runCloudSync(versionHost);
    expect(purgeRun.mutationResults[purge.entry.clientMutationId]).toMatchObject({ status: 200, ok: true });
    expect(versionHost.state.outbox).toEqual([]);
  });

  it('resolves conflicts with keep_local, use_server and duplicate_local including tombstones and mid-resolution conflicts', async () => {
    const setup = (local: Build | null, server: CloudBuildItem) => {
      const fake = makeFakeApi([server]);
      const state: CloudSyncState = {
        ...enabledState(), builds: {},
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
    expect(keep.fake.mutations()[0]).toMatchObject({ op: 'put', buildId: ID_A, baseVersion: 2 });

    const useServer = setup(local, server);
    expect(await resolveCloudConflict(useServer.host, ID_A, 'use_server')).toMatchObject({ status: 'ok' });
    expect(useServer.host.builds[0].name).toBe('Server Version');
    expect(useServer.host.state.builds[ID_A]).toMatchObject({ version: 2, deleted: false });
    expect(useServer.host.state.builds[ID_A].hash).toBe(hashBuild(useServer.host.builds[0]));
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
    expect(dup.host.state.builds[ID_A]).toMatchObject({ version: 2, deleted: false });
    expect(dup.host.state.builds[ID_A].hash).toBe(hashBuild(original));
    expect(dup.host.state.builds[copy.id]).toBeUndefined();
    expect(derivePendingChanges(dup.host.state, dup.host.builds).newIds).toEqual([copy.id]);

    const fresh = setup(makeBuild(ID_A, 'Local Keep'), { ...makeCloudItem(makeBuild(ID_A, 'Gone'), 3, isoAt(20)), build: null, meta: null, deletedAt: isoAt(20) });
    expect(await resolveCloudConflict(fresh.host, ID_A, 'keep_local')).toMatchObject({ status: 'ok' });
    expect(fresh.host.state.builds[ID_A]).toMatchObject({ version: 3, deleted: true });
    expect(fresh.host.builds).toHaveLength(1);
    expect(fresh.host.builds[0].id).not.toBe(ID_A);
    expect(fresh.host.builds[0].name).toBe('Local Keep');
    expect(fresh.fake.mutations()).toHaveLength(0);
    const localDel = setup(null, makeCloudItem(makeBuild(ID_B, 'Server B'), 4, isoAt(30)));
    expect(await resolveCloudConflict(localDel.host, ID_B, 'keep_local')).toMatchObject({ status: 'ok' });
    expect(localDel.fake.items.get(ID_B)?.deletedAt).not.toBeNull();
    expect(localDel.host.state.builds[ID_B]).toMatchObject({ version: 5, deleted: true });
    expect(localDel.fake.mutations()[0]).toMatchObject({ op: 'delete', buildId: ID_B, baseVersion: 4 });

    const again = setup(local, server);
    const newer = makeCloudItem(makeBuild(ID_A, 'Server v3'), 3, isoAt(30));
    again.fake.failItem('put', { status: 409, error: 'version_conflict', message: 'Conflict', server: newer }, ID_A);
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

describe('cloudSync batch byte caps, pause fallbacks and state hygiene', () => {
  it('splits batches under the 2 MiB body cap and keeps oversized payloads local', async () => {
    // 10 builds of ~250 KB each ≈ 2.5 MiB total → must split under the 2 MiB request cap.
    const big = (i: number) => makeBuild(`build_${String(i).padStart(4, '0')}`, `Big ${i}`, { notes: 'x'.repeat(250_000) });
    const builds = Array.from({ length: 10 }, (_, i) => big(i + 1));
    const fake = makeFakeApi();
    const host = makeHost(fake.api, enabledState(), builds.map(cloneBuild));
    const run = await runCloudSync(host);
    expect(run.pushed).toBe(10);
    const batches = fake.calls.filter((c) => c.mutations.length > 0).map((c) => c.mutations.length);
    expect(batches.length).toBeGreaterThanOrEqual(2);
    expect(batches.reduce((a, b) => a + b, 0)).toBe(10);
    expect(batches.every((n) => n <= 10)).toBe(true);
    expect(Object.keys(host.state.builds)).toHaveLength(10);
    expect(host.state.outbox).toEqual([]);
  });

  it('normalizes malformed state, clears quota pauses and stamps explicit overrides', () => {
    const storage = {
      getItem: () => JSON.stringify({
        accountId: ACCOUNT,
        initialized: true,
        uploadPromptPending: true,
        autoBackup: 'bogus',
        builds: { bad: { version: 0 }, ok: { version: 2, hash: 'h', serverUpdatedAt: '', deleted: false } },
        outbox: [
          { clientMutationId: 'bad id!', op: 'put', buildId: ID_A },
          { clientMutationId: 'm_ok', op: 'put', buildId: ID_A, baseVersion: 1 },
          { clientMutationId: 'm_dup', op: 'put', buildId: ID_A },
          { clientMutationId: 'm_dup', op: 'put', buildId: ID_A },
          { clientMutationId: 'm_restore', op: 'restore', buildId: ID_A, version: 2, fromTrash: false },
        ],
        pause: { kind: 'nonsense' },
        usage: { buildsCount: 2, bytesUsed: 10 },
      }),
      setItem: () => {},
      removeItem: () => {},
    };
    const state = loadCloudSyncState(storage, ACCOUNT);
    expect(state.autoBackup).toBe('unset');
    expect(Object.keys(state.builds)).toEqual(['ok']);
    expect(state.outbox.map((e) => e.clientMutationId)).toEqual(['m_ok', 'm_dup', 'm_restore']);
    expect(state.pause).toBeNull();
    expect(state.usage).toMatchObject({ buildsCount: 2, bytesUsed: 10 });

    const limits = ACCOUNT_LIMIT_DEFAULTS;
    expect(usageWithinLimits(null, limits)).toBe(true);
    expect(usageWithinLimits({ buildsCount: 150, bytesUsed: 0, totalBytes: 0 }, limits)).toBe(false);
    expect(usageWithinLimits({ buildsCount: 1, bytesUsed: 10, versionsBytes: 8 * 1024 * 1024, totalBytes: 10, trashBytes: 0 }, limits)).toBe(false);
    expect(usageWithinLimits({ buildsCount: 1, bytesUsed: 10, versionsBytes: 0, trashBytes: 4 * 1024 * 1024, totalBytes: 10 }, limits)).toBe(false);
    expect(usageWithinLimits({ buildsCount: 1, bytesUsed: 10, versionsBytes: 0, trashBytes: 0, totalBytes: 16 * 1024 * 1024 }, limits)).toBe(false);
    expect(usageWithinLimits({ buildsCount: 3, bytesUsed: 100, versionsBytes: 50, trashBytes: 10, totalBytes: 160 }, limits)).toBe(true);

    const paused = {
      ...enabledState(),
      pause: { kind: 'quota' as const, error: 'build_quota_exceeded', message: 'Full', until: null, at: isoAt(0) },
      failed: {
        [ID_A]: { error: 'build_quota_exceeded', message: 'Full', kind: 'quota' as const, hash: 'h', title: 'A', at: isoAt(0) },
        [ID_B]: { error: 'build_too_large', message: 'Big', kind: 'oversized' as const, hash: 'h2', title: 'B', at: isoAt(0) },
      },
    };
    const cleared = clearPauseForRetry(paused);
    expect(cleared.pause).toBeNull();
    expect(cleared.failed[ID_A]).toBeUndefined();
    expect(cleared.failed[ID_B]).toBeDefined();
    expect(clearPauseForRetry(enabledState())).toMatchObject({ pause: null });

    const oldBuild = makeBuild(ID_A, 'Old', { updatedAt: isoAt(1) });
    const stamped = stampAppliedBuild(oldBuild, T0 + 999_000);
    expect(stamped.updatedAt).toBe(new Date(T0 + 999_000).toISOString());
    const futureBuild = makeBuild(ID_A, 'Future', { updatedAt: isoAt(9_999) });
    expect(stampAppliedBuild(futureBuild, T0)).toBe(futureBuild);

    // 503 pause without retryAfter/resetsAt still pauses with a fallback window.
    const pausedUnknown = pauseFromFailure({ ok: false, error: 'cloud_backup_paused', status: 503 }, T0);
    expect(pausedUnknown).toMatchObject({ kind: 'paused', until: T0 + 60_000 });
    expect(pauseFromFailure({ ok: false, error: 'storage_quota_exceeded', status: 413 }, T0)).toBeNull();
    const metaOnly = createEmptyCloudSyncState(ACCOUNT);
    expect(metaOnly.autoBackup).toBe('unset');
    expect(metaOnly.outbox).toEqual([]);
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

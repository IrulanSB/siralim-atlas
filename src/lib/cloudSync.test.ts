import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  normalizeAccountLimits, normalizeAccountUsage, normalizeBackupDailyStatus, normalizeBackupGlobalStatus,
  type AccountApiResult, type BackupSyncMutation, type BackupSyncResponse, type BackupSyncResultItem, type CloudBuildItem,
} from './accountApi';
import {
  AUTO_PUSH_IDLE_MS, AUTO_PUSH_MAX_WAIT_MS, AUTO_RETRY_MAX_MS, AUTO_RETRY_MS, CLOUD_SYNC_CHANNEL_NAME,
  CLOUD_SYNC_LOCK_NAME, CloudAutoPushTimer, PULL_MIN_INTERVAL_MS, applyLocalMutations, armAutoPush,
  autoPushRetryDelayMs, clearDirtyState, computeAutoPushDelayMs, createCloudSyncChannel, createEmptyCloudSyncState,
  deriveNotBackedUpIds, derivePendingChanges, hashBuild, isPullDue, loadCloudSyncState, markDirtyState,
  mergeCloudSyncSchedule, newestPendingLocalUpdatedAtMs, nextDirtyAnchor, readFreshLocalBuilds,
  readPersistedCloudSyncState, reanchorDirtyState, reconcileBootAnchors, runCloudSync, runCloudSyncLocked,
  saveCloudSyncState, shouldBackgroundPull, withCloudSyncLock,
  type CloudSyncApi, type CloudSyncChannelMessage, type CloudSyncHost, type CloudSyncState,
} from './cloudSync';
import type { BroadcastChannelLike, BuildsBroadcastFactory, LockManagerLike } from './buildsSync';
import { createMemoryBuildsBackend, replaceAllBuildsInDb } from './buildsIdb';
import { writeBuildsJournalTab } from './buildsJournal';
import { autoBackupStateCopy, describeCloudStatus } from '../features/account/accountHelpers';
import type { Build, PartySlot } from './types';

const T0 = Date.parse('2026-12-27T10:00:00.000Z');
const ACCOUNT = 'usr_account_1';
const ID_A = 'build_0001';
const ID_B = 'build_0002';
const isoAt = (seconds: number) => new Date(T0 + seconds * 1000).toISOString();
const isoMs = (ms: number) => new Date(ms).toISOString();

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

function makeCloudItem(build: Build, version = 1, updatedAt = isoAt(version * 10), deletedAt: string | null = null, meta: Record<string, unknown> | null = {}): CloudBuildItem {
  return {
    id: build.id, title: build.name, build: deletedAt ? null : (cloneBuild(build) as unknown as Record<string, unknown>),
    meta: deletedAt ? null : meta, version, createdAt: isoAt(0), updatedAt, deletedAt,
  };
}

const FAKE_LIMITS = normalizeAccountLimits({});
function fakeResponse(
  results: BackupSyncResultItem[],
  items: CloudBuildItem[],
  latestUpdatedAt: string | null,
  overrides: Partial<BackupSyncResponse> = {},
): BackupSyncResponse {
  return {
    results, items, latestUpdatedAt, hasMore: false, nextSince: null,
    usage: normalizeAccountUsage({}), limits: FAKE_LIMITS,
    global: normalizeBackupGlobalStatus({ ok: true, paused: false, resetsAt: isoAt(86_400) }),
    daily: normalizeBackupDailyStatus({}), ...overrides,
  };
}

function makeFakeApi(seed: CloudBuildItem[] = []) {
  let clock = 100;
  const tick = () => isoAt(clock++);
  const items = new Map<string, CloudBuildItem>();
  for (const item of seed) items.set(item.id, JSON.parse(JSON.stringify(item)) as CloudBuildItem);
  const calls: { since: string | null; mutations: BackupSyncMutation[] }[] = [];
  const snapshot = (item: CloudBuildItem): CloudBuildItem => JSON.parse(JSON.stringify(item)) as CloudBuildItem;
  const api: CloudSyncApi = {
    sync: async (input) => {
      calls.push({ since: input.since ?? null, mutations: [...(input.mutations ?? [])] });
      const results: BackupSyncResultItem[] = [];
      for (const m of input.mutations ?? []) {
        if (m.op === 'put') {
          const existing = items.get(m.buildId);
          const payload = (m.build ?? {}) as unknown as Build;
          const meta = { hash: hashBuild(payload) };
          if (m.baseVersion === undefined || m.baseVersion === null) {
            if (existing && !existing.deletedAt) {
              results.push({ clientMutationId: m.clientMutationId, status: 409, ok: false, error: 'version_conflict', server: snapshot(existing) });
              continue;
            }
            const item: CloudBuildItem = {
              id: m.buildId, title: m.title ?? '', build: JSON.parse(JSON.stringify(m.build ?? {})), meta,
              version: 1, createdAt: tick(), updatedAt: tick(), deletedAt: null,
            };
            items.set(m.buildId, item);
            results.push({ clientMutationId: m.clientMutationId, status: 200, ok: true, created: true, item: snapshot(item) });
            continue;
          }
          if (!existing || existing.deletedAt || existing.version !== m.baseVersion) {
            results.push({
              clientMutationId: m.clientMutationId, status: existing ? 409 : 404, ok: false,
              error: existing ? 'version_conflict' : 'build_not_found',
              ...(existing ? { server: snapshot(existing) } : {}),
            });
            continue;
          }
          const item: CloudBuildItem = {
            id: m.buildId, title: m.title ?? existing.title, build: JSON.parse(JSON.stringify(m.build ?? {})), meta,
            version: existing.version + 1, createdAt: existing.createdAt, updatedAt: tick(), deletedAt: null,
          };
          items.set(m.buildId, item);
          results.push({ clientMutationId: m.clientMutationId, status: 200, ok: true, created: false, item: snapshot(item) });
        } else if (m.op === 'delete') {
          const existing = items.get(m.buildId);
          if (!existing) {
            results.push({ clientMutationId: m.clientMutationId, status: 404, ok: false, error: 'build_not_found' });
            continue;
          }
          const item: CloudBuildItem = { ...existing, build: null, meta: null, version: existing.version + 1, updatedAt: tick(), deletedAt: tick() };
          items.set(m.buildId, item);
          results.push({ clientMutationId: m.clientMutationId, status: 200, ok: true, item: snapshot(item) });
        } else {
          results.push({ clientMutationId: m.clientMutationId, status: 400, ok: false, error: 'invalid_op' });
        }
      }
      const all = Array.from(items.values()).sort((a, b) => a.updatedAt.localeCompare(b.updatedAt) || a.id.localeCompare(b.id));
      const list = all
        .filter((item) => !input.since || item.updatedAt >= input.since)
        .map((item) => snapshot(item));
      const latest = all.reduce<string | null>((max, item) => (!max || item.updatedAt > max ? item.updatedAt : max), null);
      return { ok: true, status: 200, data: fakeResponse(results, list, latest) };
    },
  };
  return {
    api, items, calls,
    mutations: () => calls.flatMap((call) => call.mutations),
  };
}

function enabledState(overrides: Partial<CloudSyncState> = {}): CloudSyncState {
  return { ...createEmptyCloudSyncState(ACCOUNT), initialized: true, autoBackup: 'enabled', ...overrides };
}

function makeHost(api: CloudSyncApi, state: CloudSyncState, builds: Build[]) {
  const host = {
    accountId: ACCOUNT, api, state, builds, saved: [] as CloudSyncState[],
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

function makeStorage() {
  const entries = new Map<string, string>();
  return {
    entries,
    storage: {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => { entries.set(key, value); },
      removeItem: (key: string) => { entries.delete(key); },
    },
  };
}

function makeFakeLocks(): LockManagerLike & { maxConcurrent: number; requests: number } {
  let tail: Promise<unknown> = Promise.resolve();
  let active = 0;
  const locks = {
    maxConcurrent: 0,
    requests: 0,
    request<T>(name: string, _options: { mode?: 'exclusive' | 'shared'; ifAvailable?: boolean }, callback: () => T | Promise<T>): Promise<T> {
      locks.requests += 1;
      void name;
      const run = tail.then(async () => {
        active += 1;
        locks.maxConcurrent = Math.max(locks.maxConcurrent, active);
        try {
          return await callback();
        } finally {
          active -= 1;
        }
      });
      tail = run.then(() => undefined, () => undefined);
      return run;
    },
  };
  return locks;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('cloud auto-push scheduler timing', () => {
  it('resets trailing idle 5 min on each edit and caps continuous editing at 30 min', () => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    const fired: number[] = [];
    const timer = new CloudAutoPushTimer({ now: () => Date.now() }, () => fired.push(Date.now()));
    const first = Date.now();
    timer.arm(isoMs(first), isoMs(first));
    expect(vi.getTimerCount()).toBe(1);

    vi.advanceTimersByTime(AUTO_PUSH_IDLE_MS - 1);
    expect(fired).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(fired).toEqual([first + AUTO_PUSH_IDLE_MS]);

    // Continuous edits every 4 minutes must not push the 30-minute cap out forever.
    const firedMax: number[] = [];
    const timerMax = new CloudAutoPushTimer({ now: () => Date.now() }, () => firedMax.push(Date.now()));
    const anchor = Date.now();
    timerMax.arm(isoMs(anchor), isoMs(anchor));
    for (let i = 1; i <= 7; i += 1) {
      vi.advanceTimersByTime(4 * 60_000);
      timerMax.arm(isoMs(anchor), isoMs(Date.now()));
    }
    expect(Date.now() - anchor).toBe(28 * 60_000);
    expect(firedMax).toEqual([]);
    vi.advanceTimersByTime(AUTO_PUSH_MAX_WAIT_MS - 28 * 60_000 - 1);
    expect(firedMax).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(firedMax).toEqual([anchor + AUTO_PUSH_MAX_WAIT_MS]);
    expect(computeAutoPushDelayMs(isoMs(anchor), isoMs(anchor + 28 * 60_000), anchor + 30 * 60_000)).toBe(0);
  });

  it('persists dirty-since/last-edit anchors and resumes the schedule after reload', () => {
    const { storage } = makeStorage();
    let state = createEmptyCloudSyncState(ACCOUNT);
    state = markDirtyState(state, T0);
    const edited = markDirtyState(state, T0 + 120_000);
    expect(edited.dirtySince).toBe(isoMs(T0));
    expect(edited.lastEditAt).toBe(isoMs(T0 + 120_000));
    saveCloudSyncState(edited, storage);
    const loaded = loadCloudSyncState(storage, ACCOUNT);
    expect(loaded.dirtySince).toBe(isoMs(T0));
    expect(loaded.lastEditAt).toBe(isoMs(T0 + 120_000));
    expect(readPersistedCloudSyncState(storage, ACCOUNT)).toMatchObject({
      dirtySince: isoMs(T0), lastEditAt: isoMs(T0 + 120_000),
    });
    expect(readPersistedCloudSyncState(storage, 'usr_other')).toBeNull();
    // Reload 3 minutes after the last edit: 2 minutes remaining before the idle push.
    expect(computeAutoPushDelayMs(loaded.dirtySince, loaded.lastEditAt, T0 + 300_000)).toBe(2 * 60_000);
    // Reload after the deadline: resuming fires immediately instead of dropping the pending edit.
    expect(computeAutoPushDelayMs(loaded.dirtySince, loaded.lastEditAt, T0 + 10 * 60_000)).toBe(0);
    // Re-anchoring and clearing persist through the normalized state shape.
    expect(reanchorDirtyState(loaded, T0 + 300_000)).toMatchObject({ dirtySince: isoMs(T0 + 300_000), lastEditAt: isoMs(T0 + 300_000) });
    expect(clearDirtyState(loaded)).toMatchObject({ dirtySince: null, lastEditAt: null });
    // Cross-tab schedule merge keeps the earliest anchor and newest edit/pull.
    expect(mergeCloudSyncSchedule(
      { dirtySince: isoMs(T0), lastEditAt: isoMs(T0 + 1000), lastPullAt: isoMs(T0 + 2000) },
      { dirtySince: isoMs(T0 + 500), lastEditAt: isoMs(T0 + 3000), lastPullAt: isoMs(T0 + 4000) },
    )).toEqual({ dirtySince: isoMs(T0), lastEditAt: isoMs(T0 + 3000), lastPullAt: isoMs(T0 + 4000) });
  });

  it('rate-limits background pulls to 5 minutes since the last pull/sync and skips paused/local-only states', () => {
    const pulled = enabledState({ lastPullAt: isoMs(T0) });
    expect(isPullDue(pulled, T0 + PULL_MIN_INTERVAL_MS - 1)).toBe(false);
    expect(isPullDue(pulled, T0 + PULL_MIN_INTERVAL_MS)).toBe(true);
    expect(shouldBackgroundPull(pulled, T0 + 60_000)).toBe(false);
    expect(shouldBackgroundPull(pulled, T0 + PULL_MIN_INTERVAL_MS)).toBe(true);
    expect(shouldBackgroundPull({ ...pulled, pause: { kind: 'budget', error: 'x', message: 'x', until: T0 + 900_000, at: isoMs(T0) } }, T0 + PULL_MIN_INTERVAL_MS)).toBe(false);
    expect(shouldBackgroundPull({ ...pulled, autoBackup: 'local_only' }, T0 + PULL_MIN_INTERVAL_MS)).toBe(false);
    expect(shouldBackgroundPull(createEmptyCloudSyncState(ACCOUNT), T0 + PULL_MIN_INTERVAL_MS)).toBe(true);
    expect(shouldBackgroundPull({ ...createEmptyCloudSyncState(ACCOUNT), initialized: true }, T0 + PULL_MIN_INTERVAL_MS)).toBe(false);
  });
});

describe('pull-only, outbox replay and unchanged-skip sync modes', () => {
  it('pull-only never auto-enqueues or sends mutations while merging remote deltas', async () => {
    const localA = makeBuild(ID_A, 'Local Edited');
    const remoteB = makeBuild(ID_B, 'Remote B');
    const fake = makeFakeApi([makeCloudItem(remoteB, 1, isoAt(50))]);
    const state = enabledState();
    const host = makeHost(fake.api, state, [cloneBuild(localA)]);
    const run = await runCloudSync(host, { mode: 'pull' });
    expect(run).toMatchObject({ status: 'ok', pulled: 1, pushed: 0 });
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0].mutations).toEqual([]);
    expect(host.state.outbox).toEqual([]);
    expect(derivePendingChanges(host.state, host.builds).pendingCount).toBe(1);
    expect(host.builds.map((b) => b.id).sort()).toEqual([ID_A, ID_B]);
  });

  it('outbox replay sends only persisted pending ops and never enqueues new dirty builds', async () => {
    const localA = makeBuild(ID_A, 'A');
    const localB = makeBuild(ID_B, 'B');
    const { storage } = makeStorage();
    const state = enabledState({
      outbox: [{
        clientMutationId: 'm_persist_1', op: 'put', buildId: ID_A, baseVersion: null,
        hash: hashBuild(localA), title: 'A', createdAt: isoAt(0), source: 'auto',
      }],
    });
    saveCloudSyncState(state, storage);
    const reloaded = loadCloudSyncState(storage, ACCOUNT);
    const fake = makeFakeApi();
    const host = makeHost(fake.api, reloaded, [cloneBuild(localA), cloneBuild(localB)]);
    const run = await runCloudSync(host, { mode: 'outbox' });
    expect(run).toMatchObject({ status: 'ok', pushed: 1 });
    expect(fake.mutations().map((m) => [m.op, m.buildId, m.clientMutationId])).toEqual([['put', ID_A, 'm_persist_1']]);
    expect(host.state.outbox).toEqual([]);
    expect(host.state.builds[ID_B]).toBeUndefined();
    expect(derivePendingChanges(host.state, host.builds)).toMatchObject({ newIds: [ID_B], pendingCount: 1 });

    // An empty outbox in outbox mode makes no network call at all.
    const callsBefore = fake.calls.length;
    expect(await runCloudSync(host, { mode: 'outbox' })).toMatchObject({ pushed: 0, pulled: 0 });
    expect(fake.calls.length).toBe(callsBefore);
  });

  it('drops auto puts whose content already matches server meta.hash and tolerates unchanged:true without a version bump', async () => {
    const localA = makeBuild(ID_A, 'Same');
    const buildHash = hashBuild(localA);
    const fake = makeFakeApi();
    const state = enabledState({
      builds: { [ID_A]: { version: 3, hash: buildHash, serverUpdatedAt: isoAt(10), deleted: false, title: 'Same' } },
      outbox: [{
        clientMutationId: 'm_same_1', op: 'put', buildId: ID_A, baseVersion: 3,
        hash: buildHash, title: 'Same', createdAt: isoAt(0), source: 'auto',
      }],
    });
    const host = makeHost(fake.api, state, [cloneBuild(localA)]);
    const skippable = await runCloudSync(host);
    expect(skippable).toMatchObject({ status: 'ok', pushed: 0, unchanged: 1 });
    expect(fake.mutations()).toEqual([]);
    expect(host.state.outbox).toEqual([]);
    expect(host.state.builds[ID_A]).toMatchObject({ version: 3, hash: buildHash });

    // Worker returns unchanged:true for an auto put it already has: settle without bumping version.
    const existingVersion = makeCloudItem(localA, 3, isoAt(30));
    let sawMutation: BackupSyncMutation | null = null;
    const unchangedApi: CloudSyncApi = {
      sync: async (input) => {
        const mutation = input.mutations?.[0] ?? null;
        sawMutation = mutation;
        const results: BackupSyncResultItem[] = mutation
          ? [{ clientMutationId: mutation.clientMutationId, status: 200, ok: true, unchanged: true, item: existingVersion }]
          : [];
        return { ok: true, status: 200, data: fakeResponse(results, [], existingVersion.updatedAt) };
      },
    };
    const edited = makeBuild(ID_A, 'Same');
    const unchangedHost = makeHost(
      unchangedApi,
      enabledState({ builds: { [ID_A]: { version: 3, hash: 'old_hash', serverUpdatedAt: isoAt(10), deleted: false, title: 'Same' } } }),
      [cloneBuild(edited)],
    );
    const tolerated = await runCloudSync(unchangedHost);
    expect(sawMutation).not.toBeNull();
    expect(tolerated).toMatchObject({ status: 'ok', pushed: 0, unchanged: 1 });
    expect(unchangedHost.state.outbox).toEqual([]);
    expect(unchangedHost.state.builds[ID_A]).toMatchObject({ version: 3, hash: hashBuild(edited), deleted: false });
    expect(derivePendingChanges(unchangedHost.state, unchangedHost.builds).pendingCount).toBe(0);
  });

  it('keeps an edit made during an in-flight sync pending for the next push', async () => {
    const initial = makeBuild(ID_A, 'Initial');
    const edited = makeBuild(ID_A, 'Edited In Flight');
    let release!: (result: AccountApiResult<BackupSyncResponse>) => void;
    let firstMutations: BackupSyncMutation[] = [];
    let call = 0;
    const api: CloudSyncApi = {
      sync: async (input) => {
        call += 1;
        if (call === 1) {
          firstMutations = [...(input.mutations ?? [])];
          return new Promise<AccountApiResult<BackupSyncResponse>>((resolve) => { release = resolve; });
        }
        const serverItem = makeCloudItem(edited, 2, isoAt(80));
        const results: BackupSyncResultItem[] = (input.mutations ?? []).map((m) => ({
          clientMutationId: m.clientMutationId, status: 200, ok: true, item: makeCloudItem(edited, 2, isoAt(80)),
        }));
        return { ok: true, status: 200, data: fakeResponse(results, [serverItem], serverItem.updatedAt) };
      },
    };
    const host = makeHost(api, enabledState(), [cloneBuild(initial)]);
    const runPromise = runCloudSync(host);
    await Promise.resolve();
    await Promise.resolve();
    expect(firstMutations).toHaveLength(1);
    // Local edit arrives while the put request is in flight; the response reflects the old payload.
    host.builds = [cloneBuild(edited)];
    const serverItem = makeCloudItem(initial, 1, isoAt(40));
    release({
      ok: true, status: 200,
      data: fakeResponse(
        [{ clientMutationId: firstMutations[0].clientMutationId, status: 200, ok: true, item: serverItem }],
        [serverItem],
        serverItem.updatedAt,
      ),
    });
    const first = await runPromise;
    expect(first).toMatchObject({ status: 'ok', pushed: 1 });
    expect(host.state.outbox).toEqual([]);
    expect(host.state.builds[ID_A].hash).toBe(hashBuild(initial));
    expect(derivePendingChanges(host.state, host.builds)).toMatchObject({ changedIds: [ID_A], pendingCount: 1 });
    // The next full push sends the in-flight edit as the next version.
    const second = await runCloudSync(host);
    expect(second.pushed).toBe(1);
    expect(host.state.builds[ID_A]).toMatchObject({ version: 2, hash: hashBuild(edited) });
    expect(derivePendingChanges(host.state, host.builds).pendingCount).toBe(0);
  });

  it('manual full sync flushes immediately even while background pulls are rate-limited', async () => {
    const localA = makeBuild(ID_A, 'Manual Edit');
    const fake = makeFakeApi();
    const state = enabledState({ lastPullAt: isoMs(T0), lastSyncedAt: isoMs(T0) });
    const host = makeHost(fake.api, state, [cloneBuild(localA)]);
    expect(shouldBackgroundPull(host.state, T0 + 60_000)).toBe(false);
    const run = await runCloudSync(host, { mode: 'full' });
    expect(run).toMatchObject({ status: 'ok', pushed: 1 });
    expect(fake.mutations().map((m) => [m.op, m.buildId])).toEqual([['put', ID_A]]);
    expect(derivePendingChanges(host.state, host.builds).pendingCount).toBe(0);
  });

  it('pushes all dirty builds in one timed batch (≤10 per request)', async () => {
    const builds = Array.from({ length: 12 }, (_, i) => makeBuild(`build_${String(i + 1).padStart(4, '0')}`, `Build ${i + 1}`));
    const fake = makeFakeApi();
    const host = makeHost(fake.api, enabledState(), builds.map(cloneBuild));
    const run = await runCloudSync(host);
    expect(run.pushed).toBe(12);
    expect(fake.calls.filter((c) => c.mutations.length > 0).map((c) => c.mutations.length)).toEqual([10, 2]);
    expect(host.state.outbox).toEqual([]);
  });
});

describe('cloud sync cross-tab lock and persisted state refresh', () => {
  it('serializes concurrent sync tasks through the cloud sync Web Lock', async () => {
    const locks = makeFakeLocks();
    const events: string[] = [];
    const first = withCloudSyncLock(async () => {
      events.push('a-start');
      await new Promise((resolve) => setTimeout(resolve, 10));
      events.push('a-end');
    }, { locks });
    const second = withCloudSyncLock(async () => {
      events.push('b-start');
      events.push('b-end');
    }, { locks });
    await Promise.all([first, second]);
    expect(events).toEqual(['a-start', 'a-end', 'b-start', 'b-end']);
    expect(locks.maxConcurrent).toBe(1);
    expect(locks.requests).toBe(2);
    expect(CLOUD_SYNC_LOCK_NAME).toBe('siralim-atlas-cloud-sync');
  });

  it('prevents a stale second tab from duplicating an in-flight/queued push', async () => {
    const { storage } = makeStorage();
    const locks = makeFakeLocks();
    const fake = makeFakeApi();
    const localA = makeBuild(ID_A, 'Shared Build');
    const initialState = enabledState();
    saveCloudSyncState(initialState, storage);
    const tabA: { state: CloudSyncState } = { state: loadCloudSyncState(storage, ACCOUNT) };
    const tabB: { state: CloudSyncState } = { state: loadCloudSyncState(storage, ACCOUNT) };
    const builds = [cloneBuild(localA)];

    const runTab = (tab: { state: CloudSyncState }) => runCloudSyncLocked({
      accountId: ACCOUNT,
      state: tab.state,
      mode: 'full',
      storage,
      locks,
      skip: (fresh) => {
        const pendingNow = derivePendingChanges(fresh, builds);
        return pendingNow.pendingCount === 0 && fresh.outbox.length === 0;
      },
      onFreshState: (fresh) => { tab.state = fresh; },
      execute: async (fresh) => {
        const host = makeHost(fake.api, fresh, builds);
        host.saveState = (next) => {
          host.state = next;
          tab.state = next;
          saveCloudSyncState(next, storage);
        };
        return runCloudSync(host, { mode: 'full' });
      },
    });

    const [resultA, resultB] = await Promise.all([runTab(tabA), runTab(tabB)]);
    const pushedRuns = [resultA, resultB].filter((r) => r && r.pushed > 0);
    expect(pushedRuns).toHaveLength(1);
    expect(pushedRuns[0]).toMatchObject({ pushed: 1 });
    expect(fake.mutations().filter((m) => m.op === 'put' && m.buildId === ID_A)).toHaveLength(1);
    expect(fake.calls).toHaveLength(1);
    expect(tabB.state.builds[ID_A]).toMatchObject({ version: 1, hash: hashBuild(localA) });
    expect(readPersistedCloudSyncState(storage, ACCOUNT)?.outbox).toEqual([]);
  });

  it('broadcasts cross-tab refresh messages without echoing to the sender', () => {
    const listeners = new Set<(event: { data: unknown }) => void>();
    const factory: BuildsBroadcastFactory = (name: string): BroadcastChannelLike | null => {
      if (name !== CLOUD_SYNC_CHANNEL_NAME) return null;
      return {
        postMessage(message: unknown) {
          for (const listener of [...listeners]) listener({ data: message });
        },
        close() {},
        addEventListener(_type, listener) { listeners.add(listener); },
        removeEventListener(_type, listener) { listeners.delete(listener); },
      };
    };
    const seenA: CloudSyncChannelMessage[] = [];
    const seenB: CloudSyncChannelMessage[] = [];
    const channelA = createCloudSyncChannel('tab_a', (message) => seenA.push(message), factory);
    const channelB = createCloudSyncChannel('tab_b', (message) => seenB.push(message), factory);
    channelA?.post(ACCOUNT);
    expect(seenA).toEqual([]);
    expect(seenB).toHaveLength(1);
    expect(seenB[0]).toMatchObject({ channel: CLOUD_SYNC_CHANNEL_NAME, type: 'cloud-sync-changed', accountId: ACCOUNT });
    channelA?.close();
    channelB?.close();
    expect(listeners.size).toBe(0);
  });
});

describe('delayed cloud backup copy', () => {
  it('honestly describes the 5 minute idle / 30 minute max wait window and pending state', () => {
    const enabled = autoBackupStateCopy('enabled', 2);
    expect(enabled).toMatchObject({ label: 'Automatic backup on', tone: 'ok' });
    expect(enabled.detail).toMatch(/5 minutes/);
    expect(enabled.detail).toMatch(/30 minutes/);
    const pending = describeCloudStatus({
      signedIn: true, autoBackup: 'enabled', syncing: false, initialized: true,
      lastSyncedAt: isoAt(0), outboxPending: 0, pendingChanges: 2, pause: null, global: null,
      now: T0 + 60_000,
    });
    expect(pending).toMatchObject({ label: '2 changes pending', tone: 'warn' });
    expect(pending.detail).toMatch(/5 minutes/);
    expect(pending.detail).toMatch(/30 minutes/);
    const queued = describeCloudStatus({
      signedIn: true, autoBackup: 'enabled', syncing: false, initialized: true,
      lastSyncedAt: isoAt(0), outboxPending: 1, pendingChanges: 0, pause: null, global: null,
      now: T0 + 60_000,
    });
    expect(queued).toMatchObject({ label: '1 queued change', tone: 'warn' });
  });

  it('does not tell users to press Sync now: pending copy shows automatic timing and distinct queued/not-backed-up states', () => {
    const base = {
      signedIn: true, autoBackup: 'enabled' as const, syncing: false, initialized: true,
      lastSyncedAt: isoAt(0), outboxPending: 0, pause: null, global: null,
    };
    const scheduled = describeCloudStatus({
      ...base, pendingChanges: 2, dirtySince: isoMs(T0), lastEditAt: isoMs(T0), now: T0 + 60_000,
    });
    expect(scheduled).toMatchObject({ label: '2 changes pending', tone: 'warn' });
    expect(scheduled.detail).toContain('Backs up automatically in 4 min');
    expect(scheduled.detail).not.toMatch(/Sync now/i);
    const dueNow = describeCloudStatus({
      ...base, pendingChanges: 1, dirtySince: isoMs(T0 - 600_000), lastEditAt: isoMs(T0 - 600_000), now: T0,
    });
    expect(dueNow.detail).toContain('Backs up automatically now');
    const noAnchors = describeCloudStatus({ ...base, pendingChanges: 1, now: T0 });
    expect(noAnchors.detail).toMatch(/Backs up automatically after 5 minutes without edits/);
    expect(noAnchors.detail).not.toMatch(/Sync now/i);
    const queued = describeCloudStatus({ ...base, outboxPending: 1, now: T0 });
    expect(queued).toMatchObject({ label: '1 queued change', tone: 'warn' });
    expect(queued.detail).toMatch(/sends automatically/);
    const notBackedUp = describeCloudStatus({ ...base, notBackedUp: 1, now: T0 });
    expect(notBackedUp).toMatchObject({ label: '1 not backed up', tone: 'warn' });
    expect(notBackedUp.detail).toMatch(/this browser only/);
    expect(notBackedUp.detail).not.toMatch(/pending/i);
    const guarded = describeCloudStatus({ ...base, guardedDeletes: 2, now: T0 });
    expect(guarded.detail).toMatch(/kept 2 cloud builds.*local library is empty/);
    expect(guarded.tone).toBe('warn');
  });
});

describe('auto-push scheduling decisions, boot anchors and retryable failures', () => {
  it('never cancels on retryable errors (arms with backoff) and cancels only pause/quota/auth/inactive states', () => {
    const anchors = { dirtySince: isoMs(T0), lastEditAt: isoMs(T0 + 60_000) };
    const base = {
      enabled: true, syncing: false, pauseActive: false, lastError: null, pendingCount: 1,
      ...anchors, retryAttempt: 0, now: T0 + 120_000,
    };
    expect(armAutoPush(base)).toEqual({ action: 'arm', delayMs: AUTO_PUSH_IDLE_MS - 60_000 });
    expect(armAutoPush({ ...base, enabled: false })).toMatchObject({ action: 'cancel', reason: 'inactive' });
    expect(armAutoPush({ ...base, syncing: true })).toMatchObject({ action: 'cancel', reason: 'syncing' });
    expect(armAutoPush({ ...base, pauseActive: true })).toMatchObject({ action: 'cancel', reason: 'paused' });
    expect(armAutoPush({ ...base, lastError: { retryable: false } })).toMatchObject({ action: 'cancel', reason: 'error' });
    expect(armAutoPush({ ...base, pendingCount: 0 })).toMatchObject({ action: 'cancel', reason: 'nothing-pending' });
    expect(autoPushRetryDelayMs(0)).toBe(AUTO_RETRY_MS);
    expect(autoPushRetryDelayMs(1)).toBe(AUTO_RETRY_MS * 2);
    expect(autoPushRetryDelayMs(9)).toBe(AUTO_RETRY_MAX_MS);

    // Retryable failure with due already elapsed still waits the backoff (never tight-loops).
    const offlineDue = armAutoPush({
      ...base, lastError: { retryable: true }, retryAttempt: 0, now: T0 + 10 * 60_000,
    });
    expect(offlineDue).toEqual({ action: 'arm', delayMs: AUTO_RETRY_MS, retryBackoff: true });
    const capped = armAutoPush({
      ...base, lastError: { retryable: true }, retryAttempt: 9, now: T0 + 10 * 60_000,
    });
    expect(capped).toEqual({ action: 'arm', delayMs: AUTO_RETRY_MAX_MS, retryBackoff: true });
    // While the scheduled idle window has not elapsed, the later of due/backoff wins.
    const early = armAutoPush({
      ...base, lastError: { retryable: true }, retryAttempt: 0, now: T0 + 120_000,
    });
    expect(early).toEqual({ action: 'arm', delayMs: AUTO_PUSH_IDLE_MS - 60_000, retryBackoff: true });

    // Timer accepts the explicit decision delay (used for retryable backoff).
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    const fired: number[] = [];
    const timer = new CloudAutoPushTimer({ now: () => Date.now() }, () => fired.push(Date.now()));
    expect(timer.arm(null, null, AUTO_RETRY_MS)).toBe(AUTO_RETRY_MS);
    vi.advanceTimersByTime(AUTO_RETRY_MS - 1);
    expect(fired).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(fired).toEqual([T0 + AUTO_RETRY_MS]);
  });

  it('reconciles boot anchors from newest pending build updatedAt (clamped <= now) so reload pushes immediately when due', () => {
    const editedAt = isoMs(T0 - 10 * 60_000);
    const build = makeBuild(ID_A, 'Old Pending', { updatedAt: editedAt });
    const state = enabledState();
    expect(newestPendingLocalUpdatedAtMs(state, [build])).toBe(T0 - 10 * 60_000);
    const boot = reconcileBootAnchors(state, [build], T0);
    expect(boot).toMatchObject({ dirtySince: editedAt, lastEditAt: editedAt });
    expect(computeAutoPushDelayMs(boot.dirtySince, boot.lastEditAt, T0)).toBe(0);
    expect(armAutoPush({
      enabled: true, syncing: false, pauseActive: false, lastError: null, pendingCount: 1,
      dirtySince: boot.dirtySince, lastEditAt: boot.lastEditAt, now: T0,
    })).toEqual({ action: 'arm', delayMs: 0 });

    // Newest wins across pending builds; future timestamps clamp to now.
    const other = makeBuild(ID_B, 'Other', { updatedAt: isoMs(T0 - 20 * 60_000) });
    const newest = makeBuild(ID_A, 'Newest', { updatedAt: isoMs(T0 - 5 * 60_000) });
    expect(reconcileBootAnchors(state, [other, newest], T0)).toMatchObject({
      dirtySince: isoMs(T0 - 5 * 60_000), lastEditAt: isoMs(T0 - 5 * 60_000),
    });
    const future = reconcileBootAnchors(state, [makeBuild(ID_A, 'Future', { updatedAt: isoMs(T0 + 3_600_000) })], T0);
    expect(future.lastEditAt).toBe(isoMs(T0));
    expect(future.dirtySince).toBe(isoMs(T0));

    // Persisted anchors resume unchanged; no pending builds clears them.
    const anchored = enabledState({ dirtySince: isoMs(T0 - 60_000), lastEditAt: isoMs(T0 - 30_000) });
    expect(reconcileBootAnchors(anchored, [build], T0)).toBe(anchored);
    const clean = enabledState({
      builds: { [ID_A]: { version: 1, hash: hashBuild(build), serverUpdatedAt: isoAt(1), deleted: false } },
      dirtySince: isoMs(T0 - 1000), lastEditAt: isoMs(T0 - 1000),
    });
    expect(reconcileBootAnchors(clean, [build], T0)).toMatchObject({ dirtySince: null, lastEditAt: null });
  });

  it('does not re-anchor existing dirty edits on a remote pull; real local edits refresh the trailing idle clock', () => {
    const build = makeBuild(ID_A, 'Local Edit');
    const state = enabledState({
      builds: { [ID_A]: { version: 1, hash: 'server_hash', serverUpdatedAt: isoAt(1), deleted: false } },
      dirtySince: isoMs(T0 - 60_000),
      lastEditAt: isoMs(T0 - 30_000),
    });
    expect(nextDirtyAnchor(state, [build], { now: T0, syncApplied: true })).toBe(state);
    const localEdit = nextDirtyAnchor(state, [build], { now: T0, syncApplied: false });
    expect(localEdit).toMatchObject({ dirtySince: isoMs(T0 - 60_000), lastEditAt: isoMs(T0) });
    // After a sync-applied change with missing anchors, anchors come from build updatedAt (not now).
    const editedAt = isoMs(T0 - 20 * 60_000);
    const pending = makeBuild(ID_A, 'Pending Old', { updatedAt: editedAt });
    const missing = enabledState({
      builds: { [ID_A]: { version: 1, hash: 'server_hash', serverUpdatedAt: isoAt(1), deleted: false } },
    });
    expect(nextDirtyAnchor(missing, [pending], { now: T0, syncApplied: true })).toMatchObject({
      dirtySince: editedAt, lastEditAt: editedAt,
    });
  });

  it('excludes failed/unsyncable changed builds from pending and surfaces them as not backed up', async () => {
    const huge = makeBuild(ID_A, 'Too Big Edit', { notes: 'x'.repeat(300_000) });
    const state = enabledState({
      builds: { [ID_A]: { version: 2, hash: 'old_hash', serverUpdatedAt: isoAt(10), deleted: false, title: 'Alpha' } },
    });
    const fake = makeFakeApi();
    const host = makeHost(fake.api, state, [cloneBuild(huge)]);
    const run = await runCloudSync(host);
    expect(run).toMatchObject({ status: 'ok', failed: 1 });
    expect(host.state.failed[ID_A]).toMatchObject({ kind: 'oversized', hash: hashBuild(huge) });
    expect(fake.mutations()).toEqual([]);
    const pending = derivePendingChanges(host.state, host.builds);
    expect(pending).toMatchObject({ newIds: [], changedIds: [], pendingCount: 0 });
    expect(deriveNotBackedUpIds(host.state, host.builds)).toEqual([ID_A]);
    // A later local edit changes the hash and is pending again automatically.
    const slim = makeBuild(ID_A, 'Slim Edit');
    host.builds = [cloneBuild(slim)];
    expect(derivePendingChanges(host.state, host.builds)).toMatchObject({ changedIds: [ID_A], pendingCount: 1 });
    expect(deriveNotBackedUpIds(host.state, host.builds)).toEqual([]);
    // Re-running a full sync after the failure makes no repeated mutation attempt for the same hash.
    const callsBefore = fake.calls.length;
    const host2 = makeHost(fake.api, { ...host.state, failed: { [ID_A]: { error: 'build_too_large', message: 'Too large', kind: 'oversized', hash: hashBuild(huge), title: 'Too Big Edit', at: isoAt(1) } } }, [cloneBuild(huge)]);
    const skip = derivePendingChanges(host2.state, host2.builds).pendingCount === 0 && host2.state.outbox.length === 0;
    expect(skip).toBe(true);
    expect(fake.calls.length).toBe(callsBefore);
  });

  it('guards cloud deletes when the local library is empty (no mass-delete from an unhydrated tab)', async () => {
    const localA = makeBuild(ID_A, 'A');
    const localB = makeBuild(ID_B, 'B');
    const state = enabledState({
      builds: {
        [ID_A]: { version: 1, hash: hashBuild(localA), serverUpdatedAt: isoAt(10), deleted: false, title: 'A' },
        [ID_B]: { version: 1, hash: hashBuild(localB), serverUpdatedAt: isoAt(10), deleted: false, title: 'B' },
      },
      outbox: [{
        clientMutationId: 'm_auto_put_1', op: 'put', buildId: ID_A, baseVersion: 1,
        hash: hashBuild(localA), title: 'A', createdAt: isoAt(0), source: 'auto',
      }],
    });
    const pending = derivePendingChanges(state, []);
    expect(pending).toMatchObject({ deleteIds: [], guardedDeleteIds: [ID_A, ID_B], pendingCount: 0 });
    const fake = makeFakeApi([makeCloudItem(localA, 1, isoAt(10)), makeCloudItem(localB, 1, isoAt(10))]);
    const host = makeHost(fake.api, state, []);
    const run = await runCloudSync(host);
    expect(run).toMatchObject({ status: 'ok', deleted: 0, blockedDeletes: 3 });
    expect(fake.mutations()).toEqual([]);
    expect(host.state.builds[ID_A]).toMatchObject({ deleted: false });
    expect(host.state.builds[ID_B]).toMatchObject({ deleted: false });
    expect(fake.items.get(ID_A)?.deletedAt).toBeNull();
    expect(fake.items.get(ID_B)?.deletedAt).toBeNull();
    expect(host.state.outbox).toEqual([]);
  });

  it('reports cloud sync state persistence failures instead of silently losing anchors', () => {
    const { storage } = makeStorage();
    expect(saveCloudSyncState(enabledState(), storage)).toEqual({ ok: true });
    const throwing = {
      getItem: () => null,
      setItem: () => { throw new Error('QuotaExceededError'); },
      removeItem: () => {},
    };
    expect(saveCloudSyncState(enabledState(), throwing)).toEqual({ ok: false, error: 'QuotaExceededError' });
    expect(saveCloudSyncState(enabledState(), null)).toMatchObject({ ok: false });
    expect(saveCloudSyncState(enabledState(), { getItem: () => null, setItem: () => { throw 'blocked'; }, removeItem: () => {} }))
      .toMatchObject({ ok: false, error: 'Browser storage is full or blocked.' });
  });

  it('re-reads authoritative local builds (IndexedDB, legacy fallback, journal) for multi-tab safety', async () => {
    const a = makeBuild(ID_A, 'From IDB');
    const b = makeBuild(ID_B, 'From Legacy');
    const backend = createMemoryBuildsBackend();
    await replaceAllBuildsInDb(backend, [a], 'fresh');
    const { storage } = makeStorage();
    storage.setItem('siralim-atlas.builds.v1', JSON.stringify([b]));
    expect((await readFreshLocalBuilds({ storage, backend }))?.map((x) => x.id)).toEqual([ID_A]);

    // Journal upsert (unflushed local edit) wins over the stored snapshot.
    const edited = makeBuild(ID_A, 'Edited In Journal', { updatedAt: isoAt(50) });
    writeBuildsJournalTab(storage, 'tab_journal', {
      seq: 1, updatedAt: T0, order: [ID_A],
      ops: [{ kind: 'upsert', id: ID_A, seq: 1, at: T0, build: edited }],
    });
    const withJournal = await readFreshLocalBuilds({ storage, backend });
    expect(withJournal).toHaveLength(1);
    expect(withJournal?.[0].name).toBe('Edited In Journal');

    // Empty IDB falls back to legacy localStorage builds; unreadable/no storage returns null.
    const emptyBackend = createMemoryBuildsBackend();
    await replaceAllBuildsInDb(emptyBackend, [], 'fresh');
    const legacyStorage = makeStorage();
    legacyStorage.storage.setItem('siralim-atlas.builds.v1', JSON.stringify([b]));
    expect((await readFreshLocalBuilds({ storage: legacyStorage.storage, backend: emptyBackend }))?.map((x) => x.id)).toEqual([ID_B]);
    const emptyStorage = makeStorage();
    expect(await readFreshLocalBuilds({ storage: emptyStorage.storage, backend: null })).toBeNull();
  });

  it('refreshes local builds inside the sync lock before skip/execute decisions', async () => {
    const { storage } = makeStorage();
    const locks = makeFakeLocks();
    const fake = makeFakeApi();
    const localA = makeBuild(ID_A, 'Fresh Tab Build');
    let freshBuilds: Build[] = [];
    const order: string[] = [];
    const run = await runCloudSyncLocked({
      accountId: ACCOUNT,
      state: enabledState(),
      mode: 'full',
      storage,
      locks,
      refreshLocalBuilds: async () => {
        order.push('refresh');
        freshBuilds = [cloneBuild(localA)];
      },
      skip: (fresh) => {
        order.push('skip');
        return derivePendingChanges(fresh, freshBuilds).pendingCount === 0 && fresh.outbox.length === 0;
      },
      execute: async (fresh) => {
        order.push('execute');
        const host = makeHost(fake.api, fresh, freshBuilds);
        return runCloudSync(host, { mode: 'full' });
      },
    });
    expect(order).toEqual(['refresh', 'skip', 'execute']);
    expect(run).toMatchObject({ status: 'ok', pushed: 1 });
    expect(fake.mutations().map((m) => m.buildId)).toEqual([ID_A]);
  });
});

import { describe, expect, it, vi } from 'vitest';
import { estimateAppDataBytes, type BackupStorage } from '../../lib/backup';
import {
  APP_SHELL_CACHE_PREFIX, LAST_EXPORT_KEY, SPRITE_CACHE_PREFIX, clearLocalStorageGroup,
  clearSessionStorage, clearSpriteCaches, clearTableGroup, classifyLocalStorageKey, mergeStorageSnapshots,
  readAppShellCacheNames, readLastExport, readSessionStorageStats, readSpriteCacheNames,
  readStorageBreakdown, readStorageGroupStats, readTableGroupStats, resetSettingsKeepBuilds,
  restoreStorageSnapshot, snapshotAllLocalPrefKeys, snapshotAllSessionKeys, snapshotLocalKeys,
  snapshotSessionKeys, writeLastExport, type CacheStorageLike,
} from './settingsDataTools';
import {
  ADVISOR_DISMISSED_PREFIX, ADVISOR_PREFS_KEY, COMPARE_DEFAULT_PICKS_KEY, COMPARE_DEFAULT_SET_KEY,
  COMPARE_DEFAULTS_KEY, COMPARE_PICKS_PREFIX, COMPARE_SET_PREFIX, FAVORITES_KEY,
  OPTIMIZE_CONFIG_GLOBAL_KEY, OPTIMIZE_PRESETS_KEY, OPTIMIZE_RESULT_GLOBAL_KEY, PLAYBOOK_CONFIG_GLOBAL_KEY,
  PLAYBOOK_DEFAULTS_KEY, PLAYBOOK_PROGRESS_PREFIX, PLAYBOOK_SNAPSHOT_PREFIX, RECENTS_KEY,
  REPLAY_SPEED_STORAGE_KEY, SIM_OPTIONS_KEY, readReplayDefaults, readSimDefaults, resetReplayDefaults,
  resetSimDefaults, writeGlobalOptimizeConfig, writeReplayDefaults, writeSimDefaults, defaultGlobalOptimizeConfig,
} from './settingsDefaults';
import { DEFAULT_SIM_OPTIONS } from '../../lib/sim/types';
import { OPTIMIZE_JOBS_KEY } from '../../lib/optimizeJobsCore';

class MemoryStorage implements BackupStorage {
  data = new Map<string, string>();
  constructor(initial: Record<string, string> = {}) {
    for (const [key, value] of Object.entries(initial)) this.data.set(key, value);
  }
  get length(): number { return this.data.size; }
  key(i: number): string | null { return Array.from(this.data.keys())[i] ?? null; }
  getItem(key: string): string | null { return this.data.has(key) ? this.data.get(key)! : null; }
  setItem(key: string, value: string): void { this.data.set(key, value); }
  removeItem(key: string): void { this.data.delete(key); }
  keys(): string[] { return Array.from(this.data.keys()).sort(); }
}

const BUILD_KEY = 'siralim-atlas.builds.v1';
const API_VOTE_KEY = 'siralim-atlas.iru.votes.v1:12';
const API_PENDING_KEY = 'siralim-atlas.iru.pending.v1';

function seededLocal(): MemoryStorage {
  return new MemoryStorage({
    [BUILD_KEY]: JSON.stringify([{ id: 'b1' }, { id: 'b2' }]),
    [SIM_OPTIONS_KEY]: '{"level":100}',
    [REPLAY_SPEED_STORAGE_KEY]: '2',
    [OPTIMIZE_CONFIG_GLOBAL_KEY]: '{"version":1}',
    [OPTIMIZE_PRESETS_KEY]: '[]',
    [OPTIMIZE_RESULT_GLOBAL_KEY]: '{}',
    'atlas.optimize.config.build.b1.v1': '{}',
    [PLAYBOOK_DEFAULTS_KEY]: '[]',
    [PLAYBOOK_CONFIG_GLOBAL_KEY]: '{}',
    [`${PLAYBOOK_PROGRESS_PREFIX}b1.v1`]: '{"steps":[]}',
    [ADVISOR_PREFS_KEY]: '{}',
    [`${ADVISOR_DISMISSED_PREFIX}b1`]: '["h"]',
    [COMPARE_DEFAULTS_KEY]: '{"version":1}',
    [COMPARE_DEFAULT_PICKS_KEY]: '["mine:b1"]',
    [COMPARE_DEFAULT_SET_KEY]: '{}',
    [FAVORITES_KEY]: '{"creatures":["creature:1"]}',
    [RECENTS_KEY]: '[]',
    'siralim.atlas.picker.recents.creature': '["creature:1"]',
    'siralim-atlas.submissions.v1': '[]',
    'siralim-atlas.submit-draft.v1': '{}',
    'siralim-atlas.submit-drafts.v2': '{"b1":{}}',
    'siralim.atlas.home.view': 'cards',
    [LAST_EXPORT_KEY]: '2026-12-22T09:30:00.000Z',
    [API_VOTE_KEY]: '{"savedAt":1,"data":{}}',
    [API_PENDING_KEY]: '{"savedAt":1,"data":{"pending":[]}}',
    unrelated: 'keep',
  });
}

function seededSession(): MemoryStorage {
  return new MemoryStorage({
    [`${COMPARE_PICKS_PREFIX}global`]: '["mine:b1"]',
    [`${COMPARE_PICKS_PREFIX}build:b1`]: '[]',
    [`${COMPARE_SET_PREFIX}global`]: '{}',
    [`${PLAYBOOK_SNAPSHOT_PREFIX}b1`]: '{}',
    'siralim-atlas.numbers.scenario.v1:b1': '{}',
    'siralim.atlas.wb.specSkipped.b1': '1',
    'siralim.atlas.wb.slotClipboard': '{"slot":1}',
    unrelated: 'keep',
  });
}

describe('storage breakdown', () => {
  it('groups local app keys including API cache and excludes unrelated keys', () => {
    const empty = readStorageBreakdown(null);
    expect(empty.totalKeys).toBe(0);
    expect(empty.totalBytes).toBe(0);
    expect(empty.prefCount).toBe(0);
    expect(empty.buildCount).toBe(0);
    expect(empty.rows.map((r) => r.id)).toEqual([
      'builds', 'sim', 'optimizer', 'playbook', 'advisor', 'compare', 'codex', 'picker', 'submissions', 'other', 'apiCache',
    ]);

    const storage = seededLocal();
    const breakdown = readStorageBreakdown(storage);
    const byId = Object.fromEntries(breakdown.rows.map((r) => [r.id, r]));
    expect(byId.builds.count).toBe(1);
    expect(breakdown.buildCount).toBe(2);
    expect(byId.builds.keys).toEqual([BUILD_KEY]);
    expect(byId.sim.count).toBe(2);
    expect(byId.optimizer.count).toBe(4);
    expect(byId.playbook.count).toBe(3);
    expect(byId.advisor.count).toBe(2);
    expect(byId.compare.count).toBe(3);
    expect(byId.codex.count).toBe(2);
    expect(byId.picker.count).toBe(1);
    expect(byId.submissions.count).toBe(3);
    expect(byId.other.count).toBe(2);
    expect(byId.other.keys).toEqual(['siralim.atlas.home.view', LAST_EXPORT_KEY].sort());
    expect(byId.apiCache.count).toBe(2);
    expect(byId.apiCache.keys).toEqual([API_PENDING_KEY, API_VOTE_KEY].sort());
    expect(breakdown.totalKeys).toBe(25);
    expect(breakdown.prefCount).toBe(22);
    // Total bytes include API cache; estimateAppDataBytes ignores it.
    const cacheBytes = ([API_VOTE_KEY, API_PENDING_KEY]).reduce((sum, key) => (
      sum + (key.length + (storage.getItem(key)?.length ?? 0)) * 2
    ), 0);
    expect(breakdown.totalBytes - estimateAppDataBytes(storage)).toBe(cacheBytes);
    expect(breakdown.totalBytes).toBeGreaterThan(0);
  });

  it('handles hostile storage without throwing', () => {
    const hostile: BackupStorage = {
      length: 4,
      key: () => { throw new Error('blocked'); },
      getItem: () => { throw new Error('blocked'); },
      setItem: () => {},
      removeItem: () => {},
    };
    const breakdown = readStorageBreakdown(hostile);
    expect(breakdown.totalKeys).toBe(0);
    expect(breakdown.totalBytes).toBe(0);
    expect(readSessionStorageStats(hostile)).toEqual({ count: 0, bytes: 0, keys: [] });
    expect(clearTableGroup('codex', hostile, hostile)).toEqual([]);
  });

  it('classifies API cache keys before other app preferences', () => {
    expect(classifyLocalStorageKey(API_VOTE_KEY)).toBe('apiCache');
    expect(classifyLocalStorageKey('siralim-atlas.iru.pending.v1')).toBe('apiCache');
    expect(classifyLocalStorageKey('atlas.sim.options.v2')).toBe('sim');
    expect(classifyLocalStorageKey('unrelated')).toBeNull();
  });
});

describe('storage table groups and clearing', () => {
  it('reads local + session stats per group', () => {
    const local = seededLocal();
    const session = seededSession();
    expect(readStorageGroupStats('optimizer', local).count).toBe(4);
    expect(readTableGroupStats('session', local, session).count).toBe(7);
    expect(readTableGroupStats('apiCache', local, session).count).toBe(2);
    expect(readSessionStorageStats(session).keys).toContain('siralim.atlas.wb.slotClipboard');
    expect(readStorageGroupStats('codex', null).count).toBe(0);
  });

  it('clears each local group without touching other groups', () => {
    const local = seededLocal();
    expect(clearTableGroup('codex', local, null)).toEqual([FAVORITES_KEY, RECENTS_KEY].sort());
    expect(local.getItem(FAVORITES_KEY)).toBeNull();
    expect(local.getItem(SIM_OPTIONS_KEY)).not.toBeNull();

    const picker = seededLocal();
    expect(clearTableGroup('picker', picker, null)).toEqual(['siralim.atlas.picker.recents.creature']);
    expect(picker.getItem('siralim.atlas.picker.recents.creature')).toBeNull();

    const opt = seededLocal();
    expect(clearTableGroup('optimizer', opt, null)).toEqual([
      OPTIMIZE_CONFIG_GLOBAL_KEY, OPTIMIZE_PRESETS_KEY, OPTIMIZE_RESULT_GLOBAL_KEY,
      'atlas.optimize.config.build.b1.v1',
    ].sort());
    expect(opt.getItem(OPTIMIZE_PRESETS_KEY)).toBeNull();
    expect(opt.getItem(SIM_OPTIONS_KEY)).not.toBeNull();

    const adv = seededLocal();
    expect(clearTableGroup('advisor', adv, null)).toEqual([ADVISOR_PREFS_KEY, `${ADVISOR_DISMISSED_PREFIX}b1`].sort());

    const subs = seededLocal();
    expect(clearTableGroup('submissions', subs, null)).toEqual([
      'siralim-atlas.submissions.v1', 'siralim-atlas.submit-draft.v1', 'siralim-atlas.submit-drafts.v2',
    ].sort());
    expect(subs.getItem('siralim.atlas.home.view')).toBe('cards');
  });

  it('clears Playbook and Compare local data without touching session-only state', () => {
    const local = seededLocal();
    const session = seededSession();
    expect(clearTableGroup('playbook', local, session)).toEqual([
      PLAYBOOK_CONFIG_GLOBAL_KEY, PLAYBOOK_DEFAULTS_KEY, `${PLAYBOOK_PROGRESS_PREFIX}b1.v1`,
    ].sort());
    expect(session.getItem(`${PLAYBOOK_SNAPSHOT_PREFIX}b1`)).toBe('{}');
    expect(local.getItem(COMPARE_DEFAULTS_KEY)).not.toBeNull();

    const compareRemoved = clearTableGroup('compare', local, session);
    expect(compareRemoved).toEqual([
      COMPARE_DEFAULTS_KEY, COMPARE_DEFAULT_PICKS_KEY, COMPARE_DEFAULT_SET_KEY,
    ].sort());
    expect(session.getItem(`${COMPARE_PICKS_PREFIX}global`)).not.toBeNull();
  });

  it('clears API cache and session data independently', () => {
    const local = seededLocal();
    const session = seededSession();
    expect(clearTableGroup('apiCache', local, session)).toEqual([API_PENDING_KEY, API_VOTE_KEY].sort());
    expect(local.getItem(BUILD_KEY)).not.toBeNull();
    expect(local.getItem(LAST_EXPORT_KEY)).not.toBeNull();
    expect(readTableGroupStats('apiCache', local, session).count).toBe(0);

    expect(clearSessionStorage(session)).toHaveLength(7);
    expect([...session.data.keys()]).toEqual(['unrelated']);
    expect(session.getItem('unrelated')).toBe('keep');
    expect(local.getItem(API_VOTE_KEY)).toBeNull();
  });

  it('clears other app preferences and saved builds only', () => {
    const other = seededLocal();
    expect(clearTableGroup('other', other, null)).toEqual(['siralim.atlas.home.view', LAST_EXPORT_KEY].sort());
    expect(other.getItem(BUILD_KEY)).not.toBeNull();
    expect(other.getItem(ADVISOR_PREFS_KEY)).not.toBeNull();

    const builds = seededLocal();
    expect(clearTableGroup('builds', builds, null)).toEqual([BUILD_KEY]);
    expect(builds.getItem(BUILD_KEY)).toBeNull();
    expect(builds.getItem(SIM_OPTIONS_KEY)).not.toBeNull();
  });

  it('resets settings only while keeping builds, API cache and unrelated keys', () => {
    const local = seededLocal();
    const removed = resetSettingsKeepBuilds(local);
    expect(removed).toContain(SIM_OPTIONS_KEY);
    expect(removed).toContain(FAVORITES_KEY);
    expect(removed).toContain(ADVISOR_PREFS_KEY);
    expect(removed).not.toContain(BUILD_KEY);
    expect(removed).not.toContain(API_VOTE_KEY);
    expect(removed).not.toContain('unrelated');
    expect(local.getItem(BUILD_KEY)).not.toBeNull();
    expect(local.getItem(API_VOTE_KEY)).not.toBeNull();
    expect(local.getItem(SIM_OPTIONS_KEY)).toBeNull();
    expect(local.getItem('unrelated')).toBe('keep');
  });

  it('returns empty results for missing storage', () => {
    expect(readStorageGroupStats('codex', null, null)).toEqual({ count: 0, bytes: 0, keys: [] });
    expect(readSessionStorageStats(null)).toEqual({ count: 0, bytes: 0, keys: [] });
    expect(clearLocalStorageGroup('codex', null)).toEqual([]);
    expect(clearSessionStorage(null)).toEqual([]);
    expect(resetSettingsKeepBuilds(null)).toEqual([]);
  });
});

describe('undo snapshots and scoped reset', () => {
  it('captures and restores exact keys, including nulls for keys created later', () => {
    const local = new MemoryStorage({ a: '1', b: '2' });
    const snapshot = snapshotLocalKeys(local, ['a', 'missing']);
    local.removeItem('a');
    local.setItem('missing', 'new');
    local.setItem('c', 'keep');
    const restored = restoreStorageSnapshot(local, null, snapshot);
    expect(restored.local).toEqual(['a', 'missing']);
    expect(local.getItem('a')).toBe('1');
    expect(local.getItem('missing')).toBeNull();
    expect(local.getItem('c')).toBe('keep');
  });

  it('restores prefixed local keys and session keys', () => {
    const local = seededLocal();
    const session = seededSession();
    const snapshot = mergeStorageSnapshots(
      snapshotLocalKeys(local, [], [ADVISOR_DISMISSED_PREFIX]),
      snapshotSessionKeys(session, [], [COMPARE_PICKS_PREFIX, COMPARE_SET_PREFIX]),
    );
    expect(Object.keys(snapshot.local)).toEqual([`${ADVISOR_DISMISSED_PREFIX}b1`]);
    clearLocalStorageGroup('advisor', local);
    clearSessionStorage(session);
    restoreStorageSnapshot(local, session, snapshot);
    expect(local.getItem(`${ADVISOR_DISMISSED_PREFIX}b1`)).toBe('["h"]');
    expect(session.getItem(`${COMPARE_PICKS_PREFIX}global`)).toBe('["mine:b1"]');
    expect(session.getItem('siralim.atlas.wb.slotClipboard')).toBeNull();
  });

  it('undoes Reset settings only and restores all session keys', () => {
    const local = seededLocal();
    const session = seededSession();
    const localSnapshot = snapshotAllLocalPrefKeys(local);
    const sessionSnapshot = snapshotAllSessionKeys(session);
    const removed = resetSettingsKeepBuilds(local);
    expect(removed.length).toBeGreaterThan(0);
    clearSessionStorage(session);
    restoreStorageSnapshot(local, session, mergeStorageSnapshots(localSnapshot, sessionSnapshot));
    expect(local.getItem(SIM_OPTIONS_KEY)).toBe('{"level":100}');
    expect(local.getItem(FAVORITES_KEY)).toBe('{"creatures":["creature:1"]}');
    expect(session.getItem('siralim.atlas.wb.slotClipboard')).toBe('{"slot":1}');
    expect(local.getItem(BUILD_KEY)).not.toBeNull();
  });

  it('restores Sim & replay reset snapshots including the optimizer sim copy', () => {
    const local = new MemoryStorage();
    writeSimDefaults({ ...DEFAULT_SIM_OPTIONS, level: 333, horizon: 8 }, local);
    writeReplayDefaults(4, local);
    writeGlobalOptimizeConfig({ ...defaultGlobalOptimizeConfig(), gearPolicy: 'keep' }, local);
    const snapshot = snapshotLocalKeys(local, [
      SIM_OPTIONS_KEY, REPLAY_SPEED_STORAGE_KEY, OPTIMIZE_CONFIG_GLOBAL_KEY,
    ]);
    resetSimDefaults(local);
    resetReplayDefaults(local);
    expect(readSimDefaults(local).level).not.toBe(333);
    expect(readReplayDefaults(local)).toBe(1);
    restoreStorageSnapshot(local, null, snapshot);
    expect(readSimDefaults(local).level).toBe(333);
    expect(readSimDefaults(local).horizon).toBe(8);
    expect(readReplayDefaults(local)).toBe(4);
    const optimizeRaw = JSON.parse(local.getItem(OPTIMIZE_CONFIG_GLOBAL_KEY) ?? '{}') as { gearPolicy?: string };
    expect(optimizeRaw.gearPolicy).toBe('keep');
  });
});

describe('last export timestamp', () => {
  it('writes and reads valid export timestamps and ignores malformed values', () => {
    const local = new MemoryStorage();
    expect(readLastExport(local)).toBeNull();
    const iso = writeLastExport(local, new Date('2026-12-22T09:30:00.000Z'));
    expect(iso).toBe('2026-12-22T09:30:00.000Z');
    expect(local.getItem(LAST_EXPORT_KEY)).toBe('2026-12-22T09:30:00.000Z');
    expect(readLastExport(local)).toBe('2026-12-22T09:30:00.000Z');
    local.setItem(LAST_EXPORT_KEY, 'not-a-date');
    expect(readLastExport(local)).toBeNull();
    expect(readLastExport(null)).toBeNull();
    expect(writeLastExport(null, new Date('2026-12-22T09:30:00.000Z'))).toBe('2026-12-22T09:30:00.000Z');
    expect(writeLastExport(local, 'bad')).toBeNull();
  });
});

describe('sprite + app-shell cache helpers', () => {
  it('lists only sprite or app-shell cache names', async () => {
    const store: CacheStorageLike = {
      keys: vi.fn(async () => [
        `${SPRITE_CACHE_PREFIX}-v2`, `${APP_SHELL_CACHE_PREFIX}-v2-http://x`, 'other-cache', `${SPRITE_CACHE_PREFIX}-v1`,
      ]),
      delete: vi.fn(async () => true),
    };
    expect(await readSpriteCacheNames(store)).toEqual([`${SPRITE_CACHE_PREFIX}-v1`, `${SPRITE_CACHE_PREFIX}-v2`]);
    expect(await readAppShellCacheNames(store)).toEqual([`${APP_SHELL_CACHE_PREFIX}-v2-http://x`]);
    expect(await readSpriteCacheNames(null)).toBeNull();
    expect(await readAppShellCacheNames(null)).toBeNull();
  });

  it('deletes only atlas-sprites caches and returns sorted names', async () => {
    const deleted: string[] = [];
    const store: CacheStorageLike = {
      keys: vi.fn(async () => [SPRITE_CACHE_PREFIX + '-v2', 'workbox-precache-v2-http://x', SPRITE_CACHE_PREFIX + '-v1']),
      delete: vi.fn(async (name: string) => { deleted.push(name); return true; }),
    };
    const removed = await clearSpriteCaches(store);
    expect(removed).toEqual([`${SPRITE_CACHE_PREFIX}-v1`, `${SPRITE_CACHE_PREFIX}-v2`]);
    expect(deleted).toEqual([`${SPRITE_CACHE_PREFIX}-v2`, `${SPRITE_CACHE_PREFIX}-v1`]);
    expect(store.delete).not.toHaveBeenCalledWith('workbox-precache-v2-http://x');
  });

  it('reports unavailable CacheStorage as null and tolerates key/delete errors', async () => {
    expect(await clearSpriteCaches(null)).toBeNull();
    const failingKeys: CacheStorageLike = {
      keys: async () => { throw new Error('blocked'); },
      delete: async () => true,
    };
    expect(await clearSpriteCaches(failingKeys)).toEqual([]);
    expect(await readSpriteCacheNames(failingKeys)).toEqual([]);
    const failingDelete: CacheStorageLike = {
      keys: async () => [`${SPRITE_CACHE_PREFIX}-v1`],
      delete: async () => { throw new Error('nope'); },
    };
    expect(await clearSpriteCaches(failingDelete)).toEqual([]);
  });
});

describe('optimizer job persistence coverage', () => {
  it('counts and clears persisted optimizer jobs with the Optimizer row', () => {
    const local = seededLocal();
    local.setItem(OPTIMIZE_JOBS_KEY, '[]');
    expect(classifyLocalStorageKey(OPTIMIZE_JOBS_KEY)).toBe('optimizer');
    expect(readStorageGroupStats('optimizer', local).keys).toContain(OPTIMIZE_JOBS_KEY);
    const removed = clearTableGroup('optimizer', local, null);
    expect(removed).toContain(OPTIMIZE_JOBS_KEY);
    expect(local.getItem(OPTIMIZE_JOBS_KEY)).toBeNull();
    expect(local.getItem(OPTIMIZE_CONFIG_GLOBAL_KEY)).toBeNull();
    expect(local.getItem(OPTIMIZE_PRESETS_KEY)).toBeNull();
  });
});

import { describe, expect, it, vi } from 'vitest';
import { estimateAppDataBytes, type BackupStorage } from '../../lib/backup';
import {
  DATA_TOOL_GROUPS, SPRITE_CACHE_PREFIX, clearDataToolGroup, clearSpriteCaches,
  readDataToolGroupStats, readStorageBreakdown, type CacheStorageLike,
} from './settingsDataTools';
import {
  ADVISOR_DISMISSED_PREFIX, ADVISOR_PREFS_KEY, COMPARE_DEFAULT_PICKS_KEY, COMPARE_DEFAULT_SET_KEY,
  COMPARE_DEFAULTS_KEY, COMPARE_PICKS_PREFIX, COMPARE_SET_PREFIX, FAVORITES_KEY,
  OPTIMIZE_CONFIG_GLOBAL_KEY, OPTIMIZE_PRESETS_KEY, OPTIMIZE_RESULT_GLOBAL_KEY, PLAYBOOK_CONFIG_GLOBAL_KEY,
  PLAYBOOK_DEFAULTS_KEY, PLAYBOOK_PROGRESS_PREFIX, PLAYBOOK_SNAPSHOT_PREFIX, RECENTS_KEY,
  REPLAY_SPEED_STORAGE_KEY, SIM_OPTIONS_KEY,
} from './settingsDefaults';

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
    'siralim.atlas.home.view': 'cards',
    unrelated: 'keep',
  });
}

describe('storage breakdown', () => {
  it('groups local app keys with counts and bytes and tolerates missing storage', () => {
    const empty = readStorageBreakdown(null);
    expect(empty.totalKeys).toBe(0);
    expect(empty.totalBytes).toBe(0);
    expect(empty.prefCount).toBe(0);
    expect(empty.buildCount).toBe(0);
    expect(empty.rows.map((r) => r.id)).toEqual([
      'builds', 'sim', 'optimizer', 'playbook', 'advisor', 'compare', 'codex', 'picker', 'submissions', 'other',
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
    expect(byId.submissions.count).toBe(2);
    expect(byId.other.count).toBe(1);
    expect(byId.other.keys).toEqual(['siralim.atlas.home.view']);
    expect(breakdown.totalKeys).toBe(21);
    expect(breakdown.prefCount).toBe(20);
    // Total bytes match the backup estimator and ignore unrelated keys.
    expect(breakdown.totalBytes).toBe(estimateAppDataBytes(storage));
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
  });
});

describe('data tool groups', () => {
  it('exposes all seven clearable groups', () => {
    expect(DATA_TOOL_GROUPS.map((g) => g.id)).toEqual([
      'codex', 'picker', 'optimizer', 'playbook', 'advisor', 'compare', 'submissions',
    ]);
  });

  it('counts and clears the Codex group only', () => {
    const local = seededLocal();
    const session = new MemoryStorage();
    const stats = readDataToolGroupStats('codex', local, session);
    expect(stats.count).toBe(2);
    expect(stats.bytes).toBeGreaterThan(0);
    const removed = clearDataToolGroup('codex', local, session);
    expect(removed).toEqual([FAVORITES_KEY, RECENTS_KEY].sort());
    expect(local.getItem(FAVORITES_KEY)).toBeNull();
    expect(local.getItem(RECENTS_KEY)).toBeNull();
    expect(local.getItem(SIM_OPTIONS_KEY)).not.toBeNull();
    expect(readDataToolGroupStats('codex', local, session).count).toBe(0);
  });

  it('clears picker recents, optimizer data, playbook data and advisor data by key/prefix', () => {
    const session = new MemoryStorage({
      [`${PLAYBOOK_SNAPSHOT_PREFIX}b1`]: '{}',
      other: 'keep',
    });

    const pickerLocal = seededLocal();
    expect(clearDataToolGroup('picker', pickerLocal, null)).toEqual(['siralim.atlas.picker.recents.creature']);
    expect(pickerLocal.getItem('siralim.atlas.picker.recents.creature')).toBeNull();

    const optLocal = seededLocal();
    const optRemoved = clearDataToolGroup('optimizer', optLocal, null);
    expect(optRemoved).toEqual([
      OPTIMIZE_CONFIG_GLOBAL_KEY, OPTIMIZE_PRESETS_KEY, OPTIMIZE_RESULT_GLOBAL_KEY,
      'atlas.optimize.config.build.b1.v1',
    ].sort());
    expect(optLocal.getItem(OPTIMIZE_PRESETS_KEY)).toBeNull();
    expect(optLocal.getItem(SIM_OPTIONS_KEY)).not.toBeNull();

    const pbLocal = seededLocal();
    const pbRemoved = clearDataToolGroup('playbook', pbLocal, session);
    expect(pbRemoved).toEqual([
      PLAYBOOK_CONFIG_GLOBAL_KEY, PLAYBOOK_DEFAULTS_KEY, `${PLAYBOOK_PROGRESS_PREFIX}b1.v1`,
      `${PLAYBOOK_SNAPSHOT_PREFIX}b1`,
    ].sort());
    expect(pbLocal.getItem(PLAYBOOK_CONFIG_GLOBAL_KEY)).toBeNull();
    expect(session.getItem(`${PLAYBOOK_SNAPSHOT_PREFIX}b1`)).toBeNull();
    expect(session.getItem('other')).toBe('keep');

    const advLocal = seededLocal();
    const advRemoved = clearDataToolGroup('advisor', advLocal, null);
    expect(advRemoved).toEqual([ADVISOR_PREFS_KEY, `${ADVISOR_DISMISSED_PREFIX}b1`].sort());
    expect(advLocal.getItem(ADVISOR_DISMISSED_PREFIX + 'b1')).toBeNull();
  });

  it('clears Compare session picks/sets + saved picks/set while preserving base defaults', () => {
    const local = seededLocal();
    local.setItem(COMPARE_DEFAULTS_KEY, JSON.stringify({
      version: 1,
      scenarioMode: 'custom',
      baseMode: 'sim',
      baseSettings: null,
    }));
    const session = new MemoryStorage({
      [`${COMPARE_PICKS_PREFIX}global`]: '["mine:b1"]',
      [`${COMPARE_SET_PREFIX}global`]: '{}',
      [`${COMPARE_PICKS_PREFIX}build:b1`]: '[]',
      other: 'keep',
    });
    expect(readDataToolGroupStats('compare', local, session).count).toBe(5);
    const removed = clearDataToolGroup('compare', local, session);
    expect(removed).toEqual([
      COMPARE_DEFAULT_PICKS_KEY, COMPARE_DEFAULT_SET_KEY,
      `${COMPARE_PICKS_PREFIX}global`, `${COMPARE_PICKS_PREFIX}build:b1`, `${COMPARE_SET_PREFIX}global`,
    ].sort());
    expect(local.getItem(COMPARE_DEFAULT_PICKS_KEY)).toBeNull();
    expect(local.getItem(COMPARE_DEFAULT_SET_KEY)).toBeNull();
    const defaults = JSON.parse(local.getItem(COMPARE_DEFAULTS_KEY) ?? '{}') as { scenarioMode: string; baseMode: string };
    expect(defaults.scenarioMode).toBe('auto');
    expect(defaults.baseMode).toBe('sim');
    expect(session.getItem(`${COMPARE_PICKS_PREFIX}global`)).toBeNull();
    expect(session.getItem('other')).toBe('keep');
  });

  it('clears submission drafts and receipts only', () => {
    const local = seededLocal();
    const removed = clearDataToolGroup('submissions', local, null);
    expect(removed).toEqual(['siralim-atlas.submissions.v1', 'siralim-atlas.submit-draft.v1'].sort());
    expect(local.getItem('siralim.atlas.home.view')).toBe('cards');
    expect(readDataToolGroupStats('submissions', local, null).count).toBe(0);
  });

  it('returns empty stats/clears for missing storage or unknown groups', () => {
    expect(readDataToolGroupStats('codex', null, null)).toEqual({ count: 0, bytes: 0, keys: [] });
    expect(clearDataToolGroup('codex', null, null)).toEqual([]);
    expect(clearDataToolGroup('nope' as never, new MemoryStorage(), null)).toEqual([]);
  });
});

describe('sprite cache clearing', () => {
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
    const failingDelete: CacheStorageLike = {
      keys: async () => [`${SPRITE_CACHE_PREFIX}-v1`],
      delete: async () => { throw new Error('nope'); },
    };
    expect(await clearSpriteCaches(failingDelete)).toEqual([]);
  });
});

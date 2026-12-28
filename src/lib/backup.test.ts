import { describe, expect, it } from 'vitest';
import type { Build } from './types';
import {
  APP_SESSION_ONLY_KEYS,
  APP_SESSION_ONLY_PREFIXES,
  APP_STORAGE_KEYS,
  APP_STORAGE_PREFIXES,
  APP_VERSION,
  BACKUP_FORMAT,
  BACKUP_VERSION,
  BUILDS_STORAGE_KEY,
  applyBackup,
  backupFilename,
  backupToJson,
  clearLocalKeys,
  estimateAppDataBytes,
  exportBackup,
  isAppCacheKey,
  isAppPrefKey,
  isAppSessionKey,
  isAppStorageKey,
  listAppPrefKeys,
  resetLocalData,
  summarizeBackup,
  validateBackup,
  type BackupStorage,
} from './backup';

class MemoryStorage implements BackupStorage {
  data = new Map<string, string>();

  constructor(initial: Record<string, string> = {}) {
    for (const [key, value] of Object.entries(initial)) this.data.set(key, value);
  }

  get length(): number {
    return this.data.size;
  }

  key(index: number): string | null {
    return Array.from(this.data.keys())[index] ?? null;
  }

  getItem(key: string): string | null {
    return this.data.has(key) ? this.data.get(key)! : null;
  }

  setItem(key: string, value: string): void {
    this.data.set(key, String(value));
  }

  removeItem(key: string): void {
    this.data.delete(key);
  }

  dump(): Record<string, string> {
    return Object.fromEntries(this.data.entries());
  }
}

function makeBuild(id: string, name: string, extra: Partial<Build> = {}): Build {
  return {
    id,
    name,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-02T00:00:00.000Z',
    dataVersion: '2026-12-19',
    notes: '',
    specializationId: null,
    party: [],
    perkRanks: {},
    anointments: [],
    ascensionAllSpecs: false,
    relics: [],
    cardTargets: {},
    guildTargets: {},
    ...extra,
  } as Build;
}

const SAMPLE_PREFS: Record<string, string> = {
  'siralim-atlas.codex.favorites.v1': JSON.stringify({ creatures: ['creature:1'] }),
  'siralim-atlas.codex.recents.v1': JSON.stringify([{ tab: 'spells', id: 'spell:fireball', at: 1 }]),
  'siralim-atlas.replay.speed.v1': '2',
  'atlas.sim.options.v2': JSON.stringify({ horizon: 10 }),
  'atlas.guides.plan.v1': JSON.stringify({ build_1: { guideId: 'atlas:x', guideRevision: 1, targetStageId: 'mid' } }),
  'atlas.compare.defaults.v1': JSON.stringify({ version: 1, scenarioMode: 'auto', baseMode: 'sim', baseSettings: null }),
  'atlas.compare.default.picks.v1': JSON.stringify(['mine:build_1']),
  'atlas.compare.default.set.v1': JSON.stringify({ v: 1, mode: 'custom', picks: ['dummy'], gateDifficulty: 1 }),
  'atlas.optimize.config.build.build_1.v1': JSON.stringify({ version: 1 }),
  'atlas.playbook.progress.build_1.v1': JSON.stringify({ steps: ['x'] }),
  'atlas.advisor.prefs.v1': JSON.stringify({ dismissed: [] }),
  'siralim.atlas.home.view': 'cards',
  'siralim.atlas.picker.recents.creature': JSON.stringify(['creature:1']),
  'siralim-atlas.submissions.v1': JSON.stringify([{ id: 's1' }]),
};

describe('backup key registry', () => {
  it('treats known localStorage keys and dynamic prefixes as app preferences, never the builds key', () => {
    expect(isAppPrefKey(BUILDS_STORAGE_KEY)).toBe(false);
    for (const key of Object.values(APP_STORAGE_KEYS)) {
      if (key === BUILDS_STORAGE_KEY) continue;
      expect(isAppPrefKey(key)).toBe(true);
    }
    for (const prefix of APP_STORAGE_PREFIXES) {
      expect(isAppPrefKey(`${prefix}abc`)).toBe(true);
    }
    expect(isAppPrefKey('some-other-app.setting')).toBe(false);
    expect(isAppPrefKey('atlas-not-ours')).toBe(false);
    expect(isAppPrefKey('')).toBe(false);
  });

  it('keeps sessionStorage-only keys out of the local preference registry', () => {
    const localKeys = new Set<string>(Object.values(APP_STORAGE_KEYS));
    const localPrefixes = new Set<string>(APP_STORAGE_PREFIXES);
    for (const key of Object.values(APP_SESSION_ONLY_KEYS)) {
      expect(localKeys.has(key)).toBe(false);
    }
    for (const prefix of APP_SESSION_ONLY_PREFIXES) {
      expect(localPrefixes.has(prefix)).toBe(false);
    }
    expect(APP_SESSION_ONLY_PREFIXES).toContain('atlas.compare.picks.v1.');
    expect(APP_SESSION_ONLY_PREFIXES).toContain('atlas.compare.set.v1.');
    expect(APP_SESSION_ONLY_PREFIXES).toContain('atlas.playbook.snapshot.v1.');
    expect(APP_SESSION_ONLY_PREFIXES).toContain('siralim-atlas.numbers.scenario.v1:');
    expect(APP_SESSION_ONLY_PREFIXES).toContain('siralim.atlas.wb.specSkipped.');
    expect(APP_SESSION_ONLY_KEYS.slotClipboard).toBe('siralim.atlas.wb.slotClipboard');
    expect(APP_STORAGE_KEYS.replaySpeed).toBe('siralim-atlas.replay.speed.v1');
    expect(APP_STORAGE_KEYS.compareDefaults).toBe('atlas.compare.defaults.v1');
  });

  it('excludes API cache keys from preferences while keeping them as app storage', () => {
    const cacheKey = 'siralim-atlas.iru.votes.v1:12';
    const pendingKey = 'siralim-atlas.iru.pending.v1';
    expect(isAppCacheKey(cacheKey)).toBe(true);
    expect(isAppCacheKey(pendingKey)).toBe(true);
    expect(isAppCacheKey('atlas.sim.options.v2')).toBe(false);
    expect(isAppPrefKey(cacheKey)).toBe(false);
    expect(isAppPrefKey(pendingKey)).toBe(false);
    expect(isAppStorageKey(cacheKey)).toBe(true);
    expect(isAppStorageKey(pendingKey)).toBe(true);
    expect(isAppStorageKey(BUILDS_STORAGE_KEY)).toBe(true);
    expect(isAppSessionKey('siralim.atlas.wb.slotClipboard')).toBe(true);
    expect(isAppSessionKey('atlas.compare.picks.v1.global')).toBe(true);
    expect(isAppSessionKey('atlas.playbook.snapshot.v1.b1')).toBe(true);
    expect(isAppSessionKey('atlas.sim.options.v2')).toBe(false);
  });
});

describe('clearLocalKeys', () => {
  it('removes exact keys and prefix matches without touching other entries', () => {
    const storage = new MemoryStorage({ ...SAMPLE_PREFS, 'unrelated.key': 'keep' });
    const removed = clearLocalKeys(storage, {
      keys: ['siralim-atlas.codex.favorites.v1'],
      prefixes: ['siralim.atlas.picker.recents.'],
    });
    expect(removed).toEqual(['siralim-atlas.codex.favorites.v1', 'siralim.atlas.picker.recents.creature']);
    expect(storage.getItem('siralim-atlas.codex.favorites.v1')).toBeNull();
    expect(storage.getItem('siralim.atlas.picker.recents.creature')).toBeNull();
    expect(storage.getItem('siralim-atlas.codex.recents.v1')).not.toBeNull();
    expect(storage.getItem('unrelated.key')).toBe('keep');
  });

  it('returns an empty list when nothing matches or the filter is empty', () => {
    const storage = new MemoryStorage({ foo: 'bar' });
    expect(clearLocalKeys(storage, {})).toEqual([]);
    expect(clearLocalKeys(storage, { keys: ['missing'], prefixes: ['missing.'] })).toEqual([]);
    expect(storage.dump()).toEqual({ foo: 'bar' });
  });

  it('tolerates storage that throws on key enumeration', () => {
    const hostile: BackupStorage = {
      length: 2,
      key: () => { throw new Error('blocked'); },
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    };
    expect(clearLocalKeys(hostile, { keys: ['atlas.sim.options.v2'] })).toEqual([]);
  });
});

describe('exportBackup / validateBackup / applyBackup roundtrip', () => {
  it('roundtrips builds and preferences through JSON and apply', () => {
    const builds = [
      makeBuild('build_1', 'Hell Knight Bruiser', { specializationId: 'spec:hell-knight' }),
      makeBuild('build_2', 'Burning Team'),
    ];
    const storage = new MemoryStorage({ ...SAMPLE_PREFS, 'unrelated.key': 'keep-me' });
    const now = new Date(2026, 11, 22, 9, 30, 0);
    const backup = exportBackup(storage, builds, { now });

    expect(backup.format).toBe(BACKUP_FORMAT);
    expect(backup.version).toBe(BACKUP_VERSION);
    expect(backup.exportedAt).toBe(now.toISOString());
    expect(backup.appVersion).toBe(APP_VERSION);
    expect(backup.builds).toHaveLength(2);
    expect(Object.keys(backup.prefs).sort()).toEqual(Object.keys(SAMPLE_PREFS).sort());
    expect(backup.prefs['unrelated.key']).toBeUndefined();

    const json = backupToJson(backup);
    const validated = validateBackup(json);
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;
    expect(validated.summary.builds).toBe(2);
    expect(validated.summary.prefCount).toBe(Object.keys(SAMPLE_PREFS).length);
    expect(validated.summary.buildNames).toEqual(['Hell Knight Bruiser', 'Burning Team']);
    expect(validated.summary.prefKeys).toEqual(Object.keys(SAMPLE_PREFS).sort());

    const target = new MemoryStorage({
      [BUILDS_STORAGE_KEY]: JSON.stringify([makeBuild('build_old', 'Old build')]),
      'atlas.sim.options.v2': '{"horizon":3}',
      'atlas.optimize.presets.v1': '["stale"]',
      'unrelated.key': 'keep-me',
    });
    applyBackup(target, validated.backup);

    const restored = JSON.parse(target.getItem(BUILDS_STORAGE_KEY) ?? '[]') as Build[];
    expect(restored.map((b) => b.id)).toEqual(['build_1', 'build_2']);
    expect(restored[0].name).toBe('Hell Knight Bruiser');
    expect(target.getItem('atlas.sim.options.v2')).toBe(SAMPLE_PREFS['atlas.sim.options.v2']);
    expect(target.getItem('atlas.optimize.presets.v1')).toBeNull();
    expect(target.getItem('siralim.atlas.home.view')).toBe('cards');
    expect(target.getItem('unrelated.key')).toBe('keep-me');
  });

  it('reads builds from storage when no live builds array is passed', () => {
    const builds = [makeBuild('build_stored', 'Stored build')];
    const storage = new MemoryStorage({
      [BUILDS_STORAGE_KEY]: JSON.stringify(builds),
      'atlas.guides.plan.v1': '{}',
    });
    const backup = exportBackup(storage);
    expect(backup.builds?.map((b) => b.id)).toEqual(['build_stored']);
    expect(Object.keys(backup.prefs)).toEqual(['atlas.guides.plan.v1']);
  });

  it('uses live builds (even an empty array) over storage', () => {
    const storage = new MemoryStorage({ [BUILDS_STORAGE_KEY]: JSON.stringify([makeBuild('build_stored', 'Stored')]) });
    const backup = exportBackup(storage, []);
    expect(backup.builds).toEqual([]);
  });

  it('ignores malformed stored builds JSON when exporting from storage', () => {
    const storage = new MemoryStorage({ [BUILDS_STORAGE_KEY]: '{not json' });
    expect(exportBackup(storage).builds).toEqual([]);
  });

  it('applyBackup with no builds writes an empty library and clears old prefs', () => {
    const storage = new MemoryStorage({
      [BUILDS_STORAGE_KEY]: JSON.stringify([makeBuild('b1', 'Old')]),
      'atlas.sim.options.v2': '{}',
    });
    applyBackup(storage, {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      exportedAt: '2026-12-22T00:00:00.000Z',
      builds: undefined,
      prefs: { 'siralim.atlas.home.view': 'rows' },
    });
    expect(storage.getItem(BUILDS_STORAGE_KEY)).toBe('[]');
    expect(storage.getItem('atlas.sim.options.v2')).toBeNull();
    expect(storage.getItem('siralim.atlas.home.view')).toBe('rows');
  });
});

describe('validateBackup rejections', () => {
  const valid = () => exportBackup(new MemoryStorage(SAMPLE_PREFS), [makeBuild('b1', 'One')]);

  it('rejects empty text and invalid JSON', () => {
    expect(validateBackup('')).toEqual({ ok: false, error: 'The backup file is empty.' });
    expect(validateBackup('{oops')).toEqual({ ok: false, error: 'That file is not valid JSON.' });
  });

  it('rejects non-backup objects and wrong formats', () => {
    expect(validateBackup('[]').ok).toBe(false);
    expect(validateBackup(JSON.stringify({ format: 'something-else', version: 1 }))).toEqual({
      ok: false,
      error: 'That file is not a Siralim Atlas backup.',
    });
    // A build .atlas.json export alone is not a full backup.
    expect(validateBackup(JSON.stringify(makeBuild('b1', 'One'))).ok).toBe(false);
  });

  it('rejects unsupported and future schema versions', () => {
    const old = { ...valid(), version: 0 };
    expect(validateBackup(JSON.stringify(old))).toEqual({ ok: false, error: 'This backup version is not supported.' });
    const future = { ...valid(), version: 2 };
    expect(validateBackup(JSON.stringify(future))).toEqual({
      ok: false,
      error: 'This backup needs a newer app version (format v2).',
    });
  });

  it('rejects missing export date, bad appVersion and missing/invalid prefs', () => {
    const noDate = { ...valid(), exportedAt: 123 };
    expect(validateBackup(JSON.stringify(noDate)).ok).toBe(false);
    const badVersion = { ...valid(), appVersion: 5 };
    expect(validateBackup(JSON.stringify(badVersion)).ok).toBe(false);
    const noPrefs = { ...valid() };
    delete (noPrefs as Record<string, unknown>).prefs;
    expect(validateBackup(JSON.stringify(noPrefs))).toEqual({
      ok: false,
      error: 'The backup is missing its preferences.',
    });
    const badPrefValue = { ...valid(), prefs: { 'atlas.sim.options.v2': 42 } };
    expect(validateBackup(JSON.stringify(badPrefValue)).ok).toBe(false);
    const foreignPref = { ...valid(), prefs: { 'other-app.token': 'x' } };
    const result = validateBackup(JSON.stringify(foreignPref));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('unsupported preference key');
    const buildsAsPref = { ...valid(), prefs: { [BUILDS_STORAGE_KEY]: '[]' } };
    expect(validateBackup(JSON.stringify(buildsAsPref)).ok).toBe(false);
  });

  it('rejects malformed build lists and malformed entries', () => {
    const base = valid();
    expect(validateBackup(JSON.stringify({ ...base, builds: 'nope' })).ok).toBe(false);
    expect(validateBackup(JSON.stringify({ ...base, builds: [null] })).ok).toBe(false);
    expect(validateBackup(JSON.stringify({ ...base, builds: [{ ...makeBuild('b1', 'One'), party: 'no' }] })).ok).toBe(false);
    const sample = { ...makeBuild('b1', 'One'), isSample: true };
    expect(validateBackup(JSON.stringify({ ...base, builds: [sample] })).ok).toBe(false);
    const dup = [makeBuild('b1', 'One'), makeBuild('b1', 'Two')];
    const dupResult = validateBackup(JSON.stringify({ ...base, builds: dup }));
    expect(dupResult.ok).toBe(false);
    if (!dupResult.ok) expect(dupResult.error).toContain('more than once');
  });

  it('accepts a backup with builds omitted as an empty library', () => {
    const base = valid();
    delete (base as unknown as Record<string, unknown>).builds;
    const result = validateBackup(JSON.stringify(base));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.summary.builds).toBe(0);
      expect(result.backup.builds).toEqual([]);
    }
  });
});

describe('API cache exclusions', () => {
  const cacheEntries = {
    'siralim-atlas.iru.votes.v1:12': '{"savedAt":1,"data":{}}',
    'siralim-atlas.iru.pending.v1': '{"savedAt":1,"data":{"pending":[]}}',
  };

  it('excludes API cache keys from exports, pref listing, estimates and validation output', () => {
    const storage = new MemoryStorage({ ...SAMPLE_PREFS, ...cacheEntries });
    expect(listAppPrefKeys(storage)).toEqual(Object.keys(SAMPLE_PREFS).sort());
    const backup = exportBackup(storage, [makeBuild('b1', 'One')]);
    expect(Object.keys(backup.prefs).sort()).toEqual(Object.keys(SAMPLE_PREFS).sort());
    expect(backup.prefs['siralim-atlas.iru.votes.v1:12']).toBeUndefined();
    const estimated = estimateAppDataBytes(storage);
    const withoutCache = estimateAppDataBytes(new MemoryStorage(SAMPLE_PREFS));
    expect(estimated).toBe(withoutCache);

    // Older backups that included API cache keys still validate; the cache keys are dropped.
    const legacy = { ...backup, prefs: { ...backup.prefs, ...cacheEntries } };
    const validated = validateBackup(JSON.stringify(legacy));
    expect(validated.ok).toBe(true);
    if (validated.ok) {
      expect(validated.summary.prefCount).toBe(Object.keys(SAMPLE_PREFS).length);
      expect(validated.backup.prefs['siralim-atlas.iru.votes.v1:12']).toBeUndefined();
      expect(Object.keys(validated.backup.prefs).sort()).toEqual(Object.keys(SAMPLE_PREFS).sort());
    }
  });

  it('clears existing API cache keys when applying a backup or resetting local data', () => {
    const target = new MemoryStorage({ ...cacheEntries, 'unrelated.key': 'keep' });
    applyBackup(target, {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      exportedAt: '2026-12-22T00:00:00.000Z',
      builds: [],
      prefs: { 'siralim.atlas.home.view': 'cards' },
    });
    expect(target.getItem('siralim-atlas.iru.votes.v1:12')).toBeNull();
    expect(target.getItem('siralim-atlas.iru.pending.v1')).toBeNull();
    expect(target.getItem('unrelated.key')).toBe('keep');

    const resetTarget = new MemoryStorage({ ...cacheEntries, [BUILDS_STORAGE_KEY]: '[]', 'unrelated.key': 'keep' });
    const removed = resetLocalData(resetTarget);
    expect(removed).toContain('siralim-atlas.iru.votes.v1:12');
    expect(removed).toContain('siralim-atlas.iru.pending.v1');
    expect(resetTarget.getItem('siralim-atlas.iru.votes.v1:12')).toBeNull();
    expect(resetTarget.getItem('unrelated.key')).toBe('keep');
  });

  it('does not echo raw unsupported preference keys in validation errors', () => {
    const base = exportBackup(new MemoryStorage({}), []);
    const foreign = { ...base, prefs: { 'other-app.secret-token': 'x' } };
    const result = validateBackup(JSON.stringify(foreign));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain('unsupported preference key');
      expect(result.error).not.toContain('other-app.secret-token');
    }
  });
});

describe('resetLocalData', () => {
  it('clears app data and builds but preserves unrelated keys', () => {
    const storage = new MemoryStorage({
      ...SAMPLE_PREFS,
      'atlas.optimize.presets.v1': '[]',
      'atlas.optimize.config.build.b1': '{}',
      'siralim.atlas.wb.slotClipboard': 'x',
      [BUILDS_STORAGE_KEY]: JSON.stringify([makeBuild('b1', 'One')]),
      'unrelated.key': 'keep',
      theme: 'dark',
      'atlas-not-ours': 'also keep',
    });
    const removed = resetLocalData(storage);
    expect(removed).toContain(BUILDS_STORAGE_KEY);
    expect(removed).toContain('atlas.optimize.config.build.b1');
    expect(removed).toContain('siralim.atlas.wb.slotClipboard');
    expect(removed).toEqual([...removed].sort());
    expect(storage.dump()).toEqual({
      'unrelated.key': 'keep',
      theme: 'dark',
      'atlas-not-ours': 'also keep',
    });
  });

  it('is a no-op on storage without app keys', () => {
    const storage = new MemoryStorage({ foo: 'bar' });
    expect(resetLocalData(storage)).toEqual([]);
    expect(storage.dump()).toEqual({ foo: 'bar' });
  });
});

describe('helpers', () => {
  it('lists pref keys sorted and excludes builds / unrelated keys', () => {
    const storage = new MemoryStorage({
      ...SAMPLE_PREFS,
      [BUILDS_STORAGE_KEY]: '[]',
      'other.thing': '1',
    });
    expect(listAppPrefKeys(storage)).toEqual(Object.keys(SAMPLE_PREFS).sort());
  });

  it('estimates app data bytes and ignores unrelated keys', () => {
    const storage = new MemoryStorage({ 'atlas.sim.options.v2': '1234', unrelated: 'x'.repeat(5000) });
    const bytes = estimateAppDataBytes(storage);
    expect(bytes).toBe(('atlas.sim.options.v2'.length + 4) * 2);
  });

  it('formats backup filenames with the local date', () => {
    expect(backupFilename(new Date(2026, 11, 22, 23, 59, 0))).toBe('siralim-atlas-backup-2026-12-22.json');
    expect(backupFilename(new Date(2027, 0, 5, 0, 1, 0))).toBe('siralim-atlas-backup-2027-01-05.json');
  });

  it('summarizes backups without dropping names', () => {
    const backup = exportBackup(new MemoryStorage({ 'atlas.sim.options.v2': '{}' }), [makeBuild('b1', 'Alpha')]);
    const summary = summarizeBackup(backup);
    expect(summary.format).toBe(BACKUP_FORMAT);
    expect(summary.version).toBe(BACKUP_VERSION);
    expect(summary.builds).toBe(1);
    expect(summary.prefCount).toBe(1);
    expect(summary.buildNames).toEqual(['Alpha']);
  });

  it('preserves explicit slot personality through backup export / validate / apply and rejects invalid shapes', () => {
    const built = makeBuild('b1', 'Personality Backup', {
      party: [{
        id: 'slot_1',
        creatureId: 'creature:aegis-angel',
        fusionId: null,
        artifact: { typeId: null, tier: 1, extraUpgrade: false, statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: null },
        artifactTraitId: null,
        nether: { enabled: false, rarity: 0, traitIds: [null, null, null], spellIds: [null, null, null], extraGemSlots: 0, note: '' },
        gems: [],
        personality: 'personality:lazy',
        notes: '',
      }],
    });
    const storage = new MemoryStorage({ 'atlas.sim.options.v2': '{}' });
    const backup = exportBackup(storage, [built], { now: new Date('2026-12-27T12:00:00.000Z') });
    expect(backup.builds![0].party[0].personality).toBe('personality:lazy');
    const validated = validateBackup(backupToJson(backup));
    expect(validated.ok).toBe(true);
    expect(validated.backup!.builds![0].party[0].personality).toBe('personality:lazy');

    const bad = JSON.parse(backupToJson(backup));
    bad.builds[0].party[0].personality = 42;
    const badRes = validateBackup(JSON.stringify(bad));
    expect(badRes.ok).toBe(false);
    expect(badRes.error).toMatch(/personality/i);
  });
});

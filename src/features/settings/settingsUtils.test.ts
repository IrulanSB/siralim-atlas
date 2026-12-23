import { describe, expect, it } from 'vitest';
import { BUILDS_STORAGE_KEY, type BackupStorage } from '../../lib/backup';
import {
  backupSummaryLine,
  buildNamesPreview,
  formatBackupDate,
  formatBytes,
  formatDateTime,
  pluralize,
  readLocalStats,
} from './settingsUtils';

function mockStorage(entries: Record<string, string>): BackupStorage {
  const map = new Map(Object.entries(entries));
  return {
    get length() { return map.size; },
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => { map.set(k, v); },
    removeItem: (k: string) => { map.delete(k); },
  };
}

describe('settings helpers', () => {
  it('formats byte estimates', () => {
    expect(formatBytes(0)).toBe('0 KB');
    expect(formatBytes(Number.NaN)).toBe('0 KB');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(48 * 1024)).toBe('48 KB');
    expect(formatBytes(2.5 * 1024 * 1024)).toBe('2.5 MB');
  });

  it('pluralizes counts', () => {
    expect(pluralize(1, 'build')).toBe('1 build');
    expect(pluralize(0, 'build')).toBe('0 builds');
    expect(pluralize(3, 'preference')).toBe('3 preferences');
    expect(pluralize(2, 'entry', 'entries')).toBe('2 entries');
  });

  it('formats backup dates as YYYY-MM-DD and preserves invalid input', () => {
    expect(formatBackupDate('2026-12-22T09:30:00.000Z')).toBe('2026-12-22');
    expect(formatBackupDate('not-a-date')).toBe('not-a-date');
  });

  it('formats last-export timestamps in local time and handles missing/invalid values', () => {
    const local = new Date(2026, 11, 22, 9, 5, 0);
    expect(formatDateTime(local.toISOString())).toBe('2026-12-22 09:05');
    expect(formatDateTime(null)).toBe('Never');
    expect(formatDateTime(undefined)).toBe('Never');
    expect(formatDateTime('not-a-date')).toBe('not-a-date');
  });

  it('builds the import summary line and name preview', () => {
    expect(backupSummaryLine({ builds: 1, prefCount: 4 })).toBe('1 build · 4 preferences');
    expect(backupSummaryLine({ builds: 0, prefCount: 0 })).toBe('0 builds · 0 preferences');
    expect(buildNamesPreview([])).toBe('');
    expect(buildNamesPreview(['Alpha', 'Beta'])).toBe('Alpha, Beta');
    expect(buildNamesPreview(['A', 'B', 'C', 'D'], 3)).toBe('A, B, C +1 more');
  });

  it('reads local stats from app keys only and tolerates missing storage', () => {
    expect(readLocalStats(null)).toEqual({ prefCount: 0, bytes: 0 });
    const storage = mockStorage({
      [BUILDS_STORAGE_KEY]: '[]',
      'siralim-atlas.codex.favorites.v1': '{}',
      'atlas.sim.options.v2': '{"a":1}',
      'unrelated.key': 'x'.repeat(500),
    });
    const stats = readLocalStats(storage);
    expect(stats.prefCount).toBe(2);
    const expectedBytes = (
      (BUILDS_STORAGE_KEY.length + 2)
      + ('siralim-atlas.codex.favorites.v1'.length + 2)
      + ('atlas.sim.options.v2'.length + 7)
    ) * 2;
    expect(stats.bytes).toBe(expectedBytes);
  });

  it('returns zero stats when storage throws', () => {
    const hostile: BackupStorage = {
      length: 3,
      key: () => { throw new Error('blocked'); },
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('blocked'); },
      removeItem: () => { throw new Error('blocked'); },
    };
    expect(readLocalStats(hostile)).toEqual({ prefCount: 0, bytes: 0 });
  });
});

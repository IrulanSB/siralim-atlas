import { describe, expect, it } from 'vitest';
import {
  PALETTE_RECENTS_KEY,
  PALETTE_RECENTS_LIMIT,
  loadRecentIds,
  parseRecentIds,
  pushRecentId,
  rememberRecentId,
  saveRecentIds,
  type PaletteHistoryStorage,
} from './paletteHistory';

function makeStorage(seed: Record<string, string> = {}): PaletteHistoryStorage & { data: Record<string, string> } {
  const data: Record<string, string> = { ...seed };
  return {
    data,
    getItem: (key) => (key in data ? data[key] : null),
    setItem: (key, value) => { data[key] = String(value); },
  };
}

describe('palette recent-use history', () => {
  it('parses clean, de-duplicated, capped id lists', () => {
    expect(parseRecentIds(null)).toEqual([]);
    expect(parseRecentIds('')).toEqual([]);
    expect(parseRecentIds('not json')).toEqual([]);
    expect(parseRecentIds('{"id":"x"}')).toEqual([]);
    expect(parseRecentIds(JSON.stringify(['build:a', 7, '  ', 'tool:optimize', 'build:a', null, 'place:codex']))).toEqual([
      'build:a', 'tool:optimize', 'place:codex',
    ]);
    const many = Array.from({ length: 20 }, (_, i) => `id:${i}`);
    expect(parseRecentIds(JSON.stringify(many))).toHaveLength(PALETTE_RECENTS_LIMIT);
    expect(parseRecentIds(JSON.stringify(many))[0]).toBe('id:0');
  });

  it('pushes to the front, de-duplicates, ignores blanks and caps length', () => {
    expect(pushRecentId([], 'a')).toEqual(['a']);
    expect(pushRecentId(['a', 'b'], 'b')).toEqual(['b', 'a']);
    expect(pushRecentId(['a', 'b'], 'c')).toEqual(['c', 'a', 'b']);
    expect(pushRecentId(['a'], '   ')).toEqual(['a']);
    expect(pushRecentId(['a', 'b', 'c'], 'd', 2)).toEqual(['d', 'a']);
    expect(pushRecentId(['a', 'b', 'c'], 'b', 0)).toEqual(['b']);
  });

  it('loads, saves and remembers ids through a storage object', () => {
    const storage = makeStorage();
    expect(loadRecentIds(storage)).toEqual([]);
    expect(loadRecentIds(null)).toEqual([]);

    saveRecentIds(['tool:numbers', 'place:codex'], storage);
    expect(storage.data[PALETTE_RECENTS_KEY]).toBe(JSON.stringify(['tool:numbers', 'place:codex']));
    expect(loadRecentIds(storage)).toEqual(['tool:numbers', 'place:codex']);

    const next = rememberRecentId('setting:sim', storage);
    expect(next).toEqual(['setting:sim', 'tool:numbers', 'place:codex']);
    expect(loadRecentIds(storage)).toEqual(next);

    // Remembering an existing id moves it to the front without duplicating.
    expect(rememberRecentId('place:codex', storage)).toEqual(['place:codex', 'setting:sim', 'tool:numbers']);

    // Custom limit applies when remembering.
    expect(rememberRecentId('build:x', storage, 2)).toEqual(['build:x', 'place:codex']);
  });

  it('stays usable when storage is missing, corrupt or throws', () => {
    const corrupt = makeStorage({ [PALETTE_RECENTS_KEY]: '{{{' });
    expect(loadRecentIds(corrupt)).toEqual([]);
    expect(rememberRecentId('place:data', corrupt)).toEqual(['place:data']);
    expect(loadRecentIds(corrupt)).toEqual(['place:data']);

    const throwing: PaletteHistoryStorage = {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('blocked'); },
    };
    expect(loadRecentIds(throwing)).toEqual([]);
    expect(() => saveRecentIds(['a'], throwing)).not.toThrow();
    expect(rememberRecentId('a', throwing)).toEqual(['a']);
  });
});

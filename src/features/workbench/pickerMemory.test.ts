import { afterEach, describe, expect, it } from 'vitest';
import {
  RECENT_QUERY_LIMIT, clearCreaturePickerMemory, emptyCreaturePickerMemory, loadCreaturePickerMemory,
  pickerMemoryKey, rememberSearchQuery, sanitizeCreatureFilters, saveCreaturePickerMemory,
} from './pickerMemory';

class MemoryStorage implements Storage {
  private data = new Map<string, string>();
  get length(): number { return this.data.size; }
  clear(): void { this.data.clear(); }
  getItem(key: string): string | null { return this.data.has(key) ? this.data.get(key)! : null; }
  key(index: number): string | null { return Array.from(this.data.keys())[index] ?? null; }
  removeItem(key: string): void { this.data.delete(key); }
  setItem(key: string, value: string): void { this.data.set(key, String(value)); }
}

function installWindow() {
  const local = new MemoryStorage();
  const session = new MemoryStorage();
  const prev = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = { localStorage: local, sessionStorage: session };
  return {
    local,
    session,
    restore: () => { (globalThis as { window?: unknown }).window = prev; },
  };
}

let restore: (() => void) | null = null;
afterEach(() => {
  restore?.();
  restore = null;
});

describe('pickerMemory', () => {
  it('defaults to a clean memory for a new build (no stored key)', () => {
    const env = installWindow();
    restore = env.restore;
    const mem = loadCreaturePickerMemory('build-new', 'creature');
    expect(mem).toEqual(emptyCreaturePickerMemory());
    expect(mem.query).toBe('');
    expect(mem.recentQueries).toEqual([]);
  });

  it('remembers query, filters, sort and recent searches per build across reloads', () => {
    const env = installWindow();
    restore = env.restore;
    const memory = {
      query: 'burning',
      filters: { ...emptyCreaturePickerMemory().filters, query: 'burning', klass: 'Sorcery', usage: 'in-party' as const, minTotal: '100' },
      sortId: 'total-desc' as const,
      recentQueries: ['burning', 'efreet'],
    };
    saveCreaturePickerMemory('build-a', 'creature', memory);
    expect(env.local.getItem(pickerMemoryKey('build-a', 'creature'))).toBeTruthy();
    expect(env.session.getItem(pickerMemoryKey('build-a', 'creature'))).toBeTruthy();
    // Simulate reload: session cleared, localStorage still has it.
    env.session.clear();
    const loaded = loadCreaturePickerMemory('build-a', 'creature');
    expect(loaded.query).toBe('burning');
    expect(loaded.filters.klass).toBe('Sorcery');
    expect(loaded.filters.usage).toBe('in-party');
    expect(loaded.sortId).toBe('total-desc');
    expect(loaded.recentQueries).toEqual(['burning', 'efreet']);
    // A different build starts clean.
    expect(loadCreaturePickerMemory('build-b', 'creature')).toEqual(emptyCreaturePickerMemory());
    // Fusion picker keeps its own memory slot.
    expect(loadCreaturePickerMemory('build-a', 'fusion')).toEqual(emptyCreaturePickerMemory());
  });

  it('sanitizes malformed stored data and filters', () => {
    const env = installWindow();
    restore = env.restore;
    env.local.setItem(pickerMemoryKey('bad', 'creature'), '{not json');
    expect(loadCreaturePickerMemory('bad', 'creature')).toEqual(emptyCreaturePickerMemory());
    const filters = sanitizeCreatureFilters({ query: 'x', klass: 'Life', usage: 'nonsense', minTotal: 50 });
    expect(filters.query).toBe('x');
    expect(filters.klass).toBe('Life');
    expect(filters.usage).toBe('all');
    expect(filters.minTotal).toBe('');
    env.local.setItem(pickerMemoryKey('weird', 'creature'), JSON.stringify({ query: 42, filters: 'x', sortId: 'bogus', recentQueries: ['a', 3, 'a', ' b ', 'c', 'd', 'e'] }));
    const loaded = loadCreaturePickerMemory('weird', 'creature');
    expect(loaded.query).toBe('');
    expect(loaded.sortId).toBe('auto');
    expect(loaded.recentQueries).toEqual(['a', 'b', 'c', 'd']);
  });

  it('dedupes and limits recent search queries to 4', () => {
    let recents: string[] = [];
    for (const q of ['burning', 'efreet', '', '  ', 'healing', 'Burning', 'death', 'life', 'chaos']) {
      recents = rememberSearchQuery(q, recents);
    }
    expect(recents.length).toBe(RECENT_QUERY_LIMIT);
    expect(recents[0]).toBe('chaos');
    expect(recents).toContain('Burning');
    expect(recents.filter((q) => q.toLowerCase() === 'burning').length).toBe(1);
  });

  it('clears one build memory without touching another', () => {
    const env = installWindow();
    restore = env.restore;
    const base = emptyCreaturePickerMemory();
    saveCreaturePickerMemory('a', 'creature', { ...base, query: 'one' });
    saveCreaturePickerMemory('b', 'creature', { ...base, query: 'two' });
    clearCreaturePickerMemory('a', 'creature');
    expect(loadCreaturePickerMemory('a', 'creature').query).toBe('');
    expect(loadCreaturePickerMemory('b', 'creature').query).toBe('two');
  });
});

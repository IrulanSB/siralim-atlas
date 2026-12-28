import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_TEAM_TAB, TEAM_TAB_IDS, TEAM_TAB_STORAGE_KEY, normalizeTeamTab, readRememberedBox, readTeamTab, writeTeamTab,
} from './teamTabMemory';

describe('teamTabMemory (remembered Sheet box)', () => {
  it('defaults to Spec & Perks and accepts every grouped box id', () => {
    expect(DEFAULT_TEAM_TAB).toBe('spec');
    expect(normalizeTeamTab(null)).toBe('spec');
    expect(normalizeTeamTab('')).toBe('spec');
    expect(normalizeTeamTab('nonsense')).toBe('spec');
    for (const id of TEAM_TAB_IDS) expect(normalizeTeamTab(id)).toBe(id);
    expect(TEAM_TAB_IDS).toEqual(['spec', 'slot', 'artifact', 'nether', 'gems', 'relics', 'cards', 'guilds', 'macros', 'notes']);
    expect(TEAM_TAB_IDS).not.toContain('acquisition');
    expect(TEAM_TAB_IDS).not.toContain('slotNotes');
  });

  it('migrates legacy gear / slot notes values and the removed Acquisition category', () => {
    expect(normalizeTeamTab('gear')).toBe('artifact');
    expect(normalizeTeamTab('slotNotes')).toBe('slot');
    expect(normalizeTeamTab('slotnotes')).toBe('slot');
    expect(normalizeTeamTab('staff')).toBe('artifact');
    // Acquisition moved to the top workspace rail; stale remembered values fall back sensibly.
    expect(normalizeTeamTab('acquisition')).toBe('spec');
    expect(normalizeTeamTab('ACQUISITION')).toBe('spec');
  });

  it('reads and writes the remembered box through localStorage', () => {
    const store = new Map<string, string>();
    const mock = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
    };
    vi.stubGlobal('window', { localStorage: mock });
    try {
      expect(readTeamTab()).toBe('spec');
      expect(readRememberedBox()).toBeNull();
      writeTeamTab('gems');
      expect(store.get(TEAM_TAB_STORAGE_KEY)).toBe('gems');
      expect(readTeamTab()).toBe('gems');
      expect(readRememberedBox()).toBe('gems');
      writeTeamTab('gear' as never);
      expect(store.get(TEAM_TAB_STORAGE_KEY)).toBe('artifact');
      expect(readTeamTab()).toBe('artifact');
      store.set(TEAM_TAB_STORAGE_KEY, 'broken');
      expect(readTeamTab()).toBe('spec');
      expect(readRememberedBox()).toBe('spec');
      store.set(TEAM_TAB_STORAGE_KEY, 'acquisition');
      expect(readTeamTab()).toBe('spec');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('survives unavailable storage', () => {
    vi.stubGlobal('window', {
      localStorage: {
        getItem: () => { throw new Error('blocked'); },
        setItem: () => { throw new Error('blocked'); },
      },
    });
    try {
      expect(readTeamTab()).toBe('spec');
      expect(() => writeTeamTab('relics')).not.toThrow();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

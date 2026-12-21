import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PLAYBOOK_SECTIONS, PLAYBOOK_SECTIONS, normalizeSections, readBuildSections, readGlobalSections, readPlaybookProgress,
  resetPlaybookProgress, saveBuildSections, saveGlobalSections, togglePlaybookProgress, writePlaybookProgress, type PlaybookProgress, type StorageLike,
} from './playbookStore';

function fakeStorage(): StorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); },
  };
}

describe('playbook preferences & check-offs', () => {
  it('ships the expected default sections', () => {
    expect(DEFAULT_PLAYBOOK_SECTIONS).toEqual(['summary', 'overview', 'slots', 'team', 'route', 'shopping', 'sources', 'commentary']);
    expect(DEFAULT_PLAYBOOK_SECTIONS).toHaveLength(8);
    expect(PLAYBOOK_SECTIONS).toHaveLength(11);
    const commentary = PLAYBOOK_SECTIONS.find((s) => s.id === 'commentary');
    expect(commentary).toMatchObject({ label: 'Author commentary & macros', defaultOn: true });
    expect(PLAYBOOK_SECTIONS.map((s) => s.id).indexOf('commentary')).toBeGreaterThan(PLAYBOOK_SECTIONS.map((s) => s.id).indexOf('sources'));
    expect(PLAYBOOK_SECTIONS.map((s) => s.id).indexOf('commentary')).toBeLessThan(PLAYBOOK_SECTIONS.map((s) => s.id).indexOf('notes'));
    expect(PLAYBOOK_SECTIONS.find((s) => s.id === 'notes')?.defaultOn).toBe(false);
    expect(PLAYBOOK_SECTIONS.find((s) => s.id === 'numbers')?.defaultOn).toBe(false);
  });

  it('normalizes a section list into canonical order and drops unknown ids', () => {
    expect(normalizeSections(['sources', 'bogus', 'summary', 'summary', 'numbers'])).toEqual(['summary', 'sources', 'numbers']);
    expect(normalizeSections(['commentary', 'summary'])).toEqual(['summary', 'commentary']);
    expect(normalizeSections(null)).toEqual(DEFAULT_PLAYBOOK_SECTIONS);
    expect(normalizeSections('not-an-array')).toEqual(DEFAULT_PLAYBOOK_SECTIONS);
    expect(normalizeSections([])).toEqual([]);
  });

  it('keeps explicit stored section lists without the new commentary section toggleable', () => {
    const storage = fakeStorage();
    storage.map.set('atlas.playbook.defaults.v1', JSON.stringify(['summary', 'route', 'sources']));
    expect(readGlobalSections(storage)).toEqual(['summary', 'route', 'sources']);
    storage.map.set('atlas.playbook.build.b1.v1', JSON.stringify(['summary', 'team']));
    expect(readBuildSections('b1', storage)).toEqual({ sections: ['summary', 'team'], isOverride: true });
  });

  it('uses global defaults for builds without an override, and keeps per-build overrides separate', () => {
    const storage = fakeStorage();
    expect(readGlobalSections(storage)).toEqual(DEFAULT_PLAYBOOK_SECTIONS);
    expect(readBuildSections('b1', storage)).toEqual({ sections: DEFAULT_PLAYBOOK_SECTIONS, isOverride: false });

    saveGlobalSections(['summary', 'route'], storage);
    expect(readGlobalSections(storage)).toEqual(['summary', 'route']);
    expect(readBuildSections('b1', storage)).toEqual({ sections: ['summary', 'route'], isOverride: false });

    saveBuildSections('b1', ['numbers', 'summary'], storage);
    expect(readBuildSections('b1', storage)).toEqual({ sections: ['summary', 'numbers'], isOverride: true });
    expect(readBuildSections('b2', storage)).toEqual({ sections: ['summary', 'route'], isOverride: false });

    // Clearing the override falls back to the global default.
    saveBuildSections('b1', null, storage);
    expect(readBuildSections('b1', storage)).toEqual({ sections: ['summary', 'route'], isOverride: false });
  });

  it('persists step and shopping check-offs per build and resets them', () => {
    const storage = fakeStorage();
    expect(readPlaybookProgress('b1', storage)).toEqual({ steps: [], shop: [] });
    let p: PlaybookProgress = togglePlaybookProgress('b1', 'steps', 'story:step-1', storage);
    p = togglePlaybookProgress('b1', 'shop', 'Creatures:creature-x', storage);
    expect(p).toEqual({ steps: ['story:step-1'], shop: ['Creatures:creature-x'] });
    expect(readPlaybookProgress('b1', storage)).toEqual({ steps: ['story:step-1'], shop: ['Creatures:creature-x'] });
    expect(readPlaybookProgress('b2', storage)).toEqual({ steps: [], shop: [] });

    // Toggling again removes the entry.
    expect(togglePlaybookProgress('b1', 'steps', 'story:step-1', storage).steps).toEqual([]);

    writePlaybookProgress('b2', { steps: ['a'], shop: ['b'] }, storage);
    resetPlaybookProgress('b2', storage);
    expect(readPlaybookProgress('b2', storage)).toEqual({ steps: [], shop: [] });
  });

  it('survives malformed or missing storage data', () => {
    const storage = fakeStorage();
    storage.map.set('atlas.playbook.defaults.v1', '{broken');
    expect(readGlobalSections(storage)).toEqual(DEFAULT_PLAYBOOK_SECTIONS);
    storage.map.set('atlas.playbook.build.b1.v1', '["unknown", 5, "slots"]');
    expect(readBuildSections('b1', storage)).toEqual({ sections: ['slots'], isOverride: true });
    storage.map.set('atlas.playbook.progress.b1.v1', '{"steps":["x", 3], "shop":"no"}');
    expect(readPlaybookProgress('b1', storage)).toEqual({ steps: ['x'], shop: [] });
    expect(readGlobalSections(null)).toEqual(DEFAULT_PLAYBOOK_SECTIONS);
    expect(readBuildSections('b1', null).isOverride).toBe(false);
  });
});

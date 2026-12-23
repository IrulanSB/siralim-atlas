import { describe, expect, it } from 'vitest';
import { highlightParts, searchSettings, tokenizeSettingsQuery } from './settingsSearch';

describe('settings search', () => {
  it('is inactive for empty or whitespace queries', () => {
    expect(tokenizeSettingsQuery('   ')).toEqual([]);
    for (const q of ['', '   ']) {
      const result = searchSettings(q);
      expect(result.active).toBe(false);
      expect(result.matches).toEqual([]);
      expect(result.sectionIds).toEqual([]);
      expect(result.totalFields).toBe(0);
    }
  });

  it('matches sections and fields across sections', () => {
    const backup = searchSettings('backup');
    expect(backup.active).toBe(true);
    expect(backup.sectionIds).toContain('storage');
    const storageMatch = backup.matches.find((m) => m.section.id === 'storage')!;
    expect(storageMatch.fields.map((f) => f.label)).toEqual(expect.arrayContaining(['Export backup', 'Import backup']));
    expect(storageMatch.fields.map((f) => f.label)).not.toContain('Saved builds');

    const replay = searchSettings('replay speed');
    expect(replay.sectionIds).toEqual(['sim']);
    expect(replay.matches[0].fields.map((f) => f.label)).toContain('Replay speed');

    const apiCache = searchSettings('api cache');
    expect(apiCache.sectionIds).toEqual(['storage']);
    expect(apiCache.matches[0].fields.map((f) => f.label)).toContain('API cache');

    const palette = searchSettings('ctrl k');
    expect(palette.sectionIds).toEqual(['shortcuts']);
    expect(palette.matches[0].fields.map((f) => f.label)).toContain('Command palette');

    const version = searchSettings('version');
    expect(version.sectionIds).toEqual(['about']);
    expect(version.matches[0].fields.map((f) => f.label)).toContain('Version');
  });

  it('supports multi-token queries combining section and field text', () => {
    const result = searchSettings('storage export');
    expect(result.sectionIds).toEqual(['storage']);
    expect(result.matches[0].fields.map((f) => f.label)).toContain('Export backup');
    expect(result.totalFields).toBeGreaterThan(0);
  });

  it('returns no matches for unknown queries', () => {
    const result = searchSettings('zzzznotasetting');
    expect(result.active).toBe(true);
    expect(result.matches).toEqual([]);
    expect(result.sectionIds).toEqual([]);
    expect(result.totalFields).toBe(0);
  });

  it('highlights matching query tokens case-insensitively', () => {
    expect(highlightParts('Export backup', 'backup')).toEqual([
      { text: 'Export ', match: false },
      { text: 'backup', match: true },
    ]);
    expect(highlightParts('Export backup', 'EXPORT')).toEqual([
      { text: 'Export', match: true },
      { text: ' backup', match: false },
    ]);
    const both = highlightParts('Storage & backup', 'storage backup');
    expect(both.filter((p) => p.match).map((p) => p.text)).toEqual(['Storage', 'backup']);
    expect(highlightParts('Sim & replay', '')).toEqual([{ text: 'Sim & replay', match: false }]);
    expect(highlightParts('', 'sim')).toEqual([]);
  });

  it('treats regex characters in the query literally', () => {
    const parts = highlightParts('Ctrl/⌘+K', 'Ctrl/⌘+K');
    expect(parts).toEqual([{ text: 'Ctrl/⌘+K', match: true }]);
    expect(highlightParts('a.b', '.')).toEqual([
      { text: 'a', match: false },
      { text: '.', match: true },
      { text: 'b', match: false },
    ]);
  });
});

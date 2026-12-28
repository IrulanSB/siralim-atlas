import { describe, expect, it } from 'vitest';
import type { BackupStorage } from '../../lib/backup';
import {
  DEFAULT_SETTINGS_SECTION, SETTINGS_GROUPS, SETTINGS_LAST_SECTION_KEY, SETTINGS_SECTION_ALIASES,
  SETTINGS_SECTION_IDS, SETTINGS_SECTIONS, normalizeSettingsSection, readSettingsSectionFromSearch,
  readStoredSettingsSection, resolveSettingsSection, settingsGroupLabel, settingsSectionDomId,
  settingsSectionLabel, settingsSectionPath, writeStoredSettingsSection,
} from './settingsSections';
import { SETTINGS_SEARCH_FIELDS } from './settingsSearch';
import { WORKBENCH_SHORTCUTS } from '../workbench/workbenchHelpers';
import { SHORTCUT_GROUPS, SHORTCUT_OVERLAY_GROUPS, SHORTCUT_OVERLAY_GROUP_IDS } from './shortcutsData';

class MemoryStorage implements BackupStorage {
  data = new Map<string, string>();
  get length(): number { return this.data.size; }
  key(i: number): string | null { return Array.from(this.data.keys())[i] ?? null; }
  getItem(key: string): string | null { return this.data.get(key) ?? null; }
  setItem(key: string, value: string): void { this.data.set(key, value); }
  removeItem(key: string): void { this.data.delete(key); }
}

describe('settings sections and groups', () => {
  it('groups rails as Play / Data / App with one section per destination', () => {
    expect(SETTINGS_GROUPS.map((g) => [g.id, g.label])).toEqual([
      ['play', 'Play'],
      ['data', 'Data'],
      ['app', 'App'],
    ]);
    expect(SETTINGS_SECTIONS.map((s) => [s.id, s.label, s.group])).toEqual([
      ['sim', 'Sim & replay', 'play'],
      ['optimize', 'Optimize', 'play'],
      ['playbook', 'Playbook', 'play'],
      ['advisor', 'Advisor', 'play'],
      ['compare', 'Compare', 'play'],
      ['storage', 'Storage & backup', 'data'],
      ['account', 'Account & sync', 'app'],
      ['shortcuts', 'Shortcuts', 'app'],
      ['about', 'About & updates', 'app'],
    ]);
    expect(SETTINGS_SECTION_IDS).toEqual(['sim', 'optimize', 'playbook', 'advisor', 'compare', 'storage', 'account', 'shortcuts', 'about']);
    expect(settingsSectionLabel('storage')).toBe('Storage & backup');
    expect(settingsGroupLabel('app')).toBe('App');
    expect(settingsSectionDomId('sim')).toBe('settings-sec-sim');
  });

  it('contains no stale labels or raw storage keys in section copy', () => {
    const copy = SETTINGS_SECTIONS.map((s) => `${s.label} ${s.description} ${s.keywords.join(' ')}`).join(' ');
    expect(copy).not.toMatch(/Local workspace|Data backup|Data tools|App & updates/);
    expect(copy).not.toMatch(/atlas\.|siralim-atlas\.|siralim\.atlas\./);
  });

  it('covers every section with searchable field metadata', () => {
    for (const section of SETTINGS_SECTIONS) {
      const fields = SETTINGS_SEARCH_FIELDS[section.id];
      expect(fields.length).toBeGreaterThan(0);
      expect(new Set(fields.map((f) => f.id)).size).toBe(fields.length);
    }
  });
});

describe('settings section query + remembered section', () => {
  it('normalizes canonical ids and legacy aliases', () => {
    expect(normalizeSettingsSection('storage')).toBe('storage');
    expect(normalizeSettingsSection(' SIM ')).toBe('sim');
    expect(normalizeSettingsSection('optimizer')).toBe('optimize');
    expect(normalizeSettingsSection('backup')).toBe('storage');
    expect(normalizeSettingsSection('tools')).toBe('storage');
    expect(normalizeSettingsSection('app')).toBe('about');
    expect(normalizeSettingsSection('updates')).toBe('about');
    expect(normalizeSettingsSection('nope')).toBeNull();
    expect(normalizeSettingsSection('')).toBeNull();
    expect(normalizeSettingsSection(null)).toBeNull();
    expect(SETTINGS_SECTION_ALIASES.backup).toBe('storage');
  });

  it('parses ?section= deep links and preserves other query params', () => {
    expect(readSettingsSectionFromSearch('?section=storage')).toEqual({ raw: 'storage', section: 'storage' });
    expect(readSettingsSectionFromSearch('foo=1&section=sim')).toEqual({ raw: 'sim', section: 'sim' });
    expect(readSettingsSectionFromSearch('?section=backup')).toEqual({ raw: 'backup', section: 'storage' });
    expect(readSettingsSectionFromSearch('')).toEqual({ raw: null, section: null });
    expect(readSettingsSectionFromSearch('?section=bogus')).toEqual({ raw: 'bogus', section: null });
    expect(settingsSectionPath('optimize')).toBe('/settings?section=optimize');
    expect(settingsSectionPath('storage')).toBe('/settings?section=storage');
  });

  it('resolves query over stored over default', () => {
    expect(DEFAULT_SETTINGS_SECTION).toBe('storage');
    expect(resolveSettingsSection('sim', 'about')).toEqual({ section: 'sim', source: 'query' });
    expect(resolveSettingsSection(null, 'compare')).toEqual({ section: 'compare', source: 'stored' });
    expect(resolveSettingsSection(null, null)).toEqual({ section: 'storage', source: 'default' });
  });

  it('remembers the last valid section in localStorage and ignores invalid/blocked values', () => {
    const storage = new MemoryStorage();
    expect(readStoredSettingsSection(storage)).toBeNull();
    writeStoredSettingsSection(storage, 'shortcuts');
    expect(storage.getItem(SETTINGS_LAST_SECTION_KEY)).toBe('shortcuts');
    expect(readStoredSettingsSection(storage)).toBe('shortcuts');
    storage.setItem(SETTINGS_LAST_SECTION_KEY, 'optimizer');
    expect(readStoredSettingsSection(storage)).toBe('optimize');
    storage.setItem(SETTINGS_LAST_SECTION_KEY, 'bogus');
    expect(readStoredSettingsSection(storage)).toBeNull();
    expect(readStoredSettingsSection(null)).toBeNull();
    expect(() => writeStoredSettingsSection(null, 'sim')).not.toThrow();
  });
});

describe('shortcut reference data', () => {
  it('groups shortcuts as Global, Workbench, Pickers, Lists, Codex and Replay', () => {
    expect(SHORTCUT_GROUPS.map((g) => g.id)).toEqual(['global', 'builder', 'picker', 'list', 'codex', 'replay']);
    expect(SHORTCUT_OVERLAY_GROUP_IDS).toEqual(['global', 'builder', 'picker', 'list']);
    expect(SHORTCUT_OVERLAY_GROUPS.map((g) => g.label)).toEqual(['Global', 'Workbench', 'Pickers', 'Lists']);
    for (const group of SHORTCUT_GROUPS) {
      expect(group.label.length).toBeGreaterThan(0);
      expect(group.rows.length).toBeGreaterThan(0);
      for (const row of group.rows) {
        expect(row.keys.length).toBeGreaterThan(0);
        expect(row.keys.every((k) => k.trim().length > 0)).toBe(true);
        expect(row.description.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it('mirrors the active Workbench shortcut helper table and real roster/box keys', () => {
    const builder = SHORTCUT_GROUPS.find((g) => g.id === 'builder')!;
    const derived = WORKBENCH_SHORTCUTS
      .filter((s) => s.id !== 'toggle-help')
      .map((s) => ({ keys: [...s.keys], description: s.label }));
    expect(builder.rows.slice(0, derived.length)).toEqual(derived);
    const text = builder.rows.flatMap((r) => r.keys).join(' ');
    expect(text).toContain('[');
    expect(text).toContain(']');
    expect(text).toContain('Alt+C');
    expect(text).toContain('Alt+V');
    expect(text).toContain('Ctrl/⌘+Z');
    expect(text).toContain('Ctrl+Y');
    expect(text).toContain('↑');
    expect(text).toContain('F10');
    // `?` is documented once under Global (not as a Workbench-only toggle).
    expect(builder.rows.some((r) => r.keys.includes('?'))).toBe(false);
  });

  it('lists the verified global, picker, list, Codex and Replay shortcuts', () => {
    const allKeys = (id: string) => SHORTCUT_GROUPS.find((g) => g.id === id)!.rows.flatMap((r) => r.keys);
    expect(allKeys('global')).toEqual(expect.arrayContaining(['Ctrl/⌘+K', 'Ctrl/⌘+,', 'Alt+R', '?', 'Esc']));
    expect(allKeys('picker')).toEqual(expect.arrayContaining(['↑', '↓', 'Home', 'End', 'PgUp', 'PgDn', 'Enter', 'Alt+Enter', 'Esc']));
    expect(allKeys('list')).toEqual(expect.arrayContaining(['↑', '↓', 'Enter', 'F2', 'Shift+F10', 'Right-click', 'Esc']));
    expect(allKeys('codex')).toEqual(expect.arrayContaining(['/', '[', ']', '←', '→', 'Home', 'End']));
    expect(allKeys('replay')).toEqual(expect.arrayContaining(['←', '→', '↑', '↓', 'Space', 'Home']));
  });
});

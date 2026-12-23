import { describe, expect, it } from 'vitest';
import { WORKBENCH_SHORTCUTS } from '../workbench/workbenchHelpers';
import { SHORTCUT_GROUPS } from './shortcutsData';

describe('shortcut reference data', () => {
  it('groups shortcuts as Global, Builder, Codex and Replay', () => {
    expect(SHORTCUT_GROUPS.map((g) => g.id)).toEqual(['global', 'builder', 'codex', 'replay']);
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

  it('mirrors the active Workbench shortcut helper table exactly', () => {
    const builder = SHORTCUT_GROUPS.find((g) => g.id === 'builder')!;
    expect(builder.rows).toEqual(
      WORKBENCH_SHORTCUTS
        .filter((s) => s.id !== 'toggle-help')
        .map((s) => ({ keys: [...s.keys], description: s.label })),
    );
    const text = builder.rows.flatMap((r) => r.keys).join(' ');
    expect(text).toContain('[');
    expect(text).toContain(']');
    expect(text).toContain('Alt+C');
    expect(text).toContain('Alt+V');
    expect(text).toContain('Ctrl/⌘+Z');
    expect(text).toContain('Ctrl+Y');
    // The retired shortcuts popover toggle is not advertised anymore.
    expect(builder.rows.some((r) => r.keys.includes('?'))).toBe(false);
  });

  it('lists the verified global, Codex and Replay shortcuts', () => {
    const allKeys = (id: string) => SHORTCUT_GROUPS.find((g) => g.id === id)!.rows.flatMap((r) => r.keys);
    expect(allKeys('global')).toEqual(expect.arrayContaining(['Ctrl/⌘+K', 'Ctrl/⌘+,', 'Esc', '↑', '↓', 'Enter']));
    expect(allKeys('codex')).toEqual(expect.arrayContaining(['/', '[', ']', '←', '→', 'Home', 'End']));
    expect(allKeys('replay')).toEqual(expect.arrayContaining(['←', '→', '↑', '↓', 'Space', 'Home']));
  });
});

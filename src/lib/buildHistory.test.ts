import { describe, expect, it } from 'vitest';
import type { Build } from './types';
import {
  BUILD_HISTORY_COALESCE_MS, BUILD_HISTORY_LIMIT, canRedoBuildHistory, canUndoBuildHistory, changedBuildFields,
  emptyBuildHistory, recordBuildEdit, redoBuildHistory, sameBuildContent, undoBuildHistory,
} from './buildHistory';

function makeBuild(name = 'Test build'): Build {
  return {
    id: 'build_1',
    name,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    dataVersion: 'test',
    notes: '',
    specializationId: null,
    party: [],
    perkRanks: {},
    anointments: [],
    ascensionAllSpecs: false,
    relics: [],
    cardTargets: {},
    guildTargets: {},
  };
}

function edited(base: Build, patch: Partial<Build>, updatedAt = '2026-01-01T00:00:01.000Z'): Build {
  return { ...base, ...patch, updatedAt };
}

describe('changedBuildFields / sameBuildContent', () => {
  it('ignores updatedAt and reports leaf paths for nested changes', () => {
    const a = makeBuild();
    const b = edited(a, { name: 'Renamed', notes: 'hello' });
    expect(changedBuildFields(a, b)).toEqual(['name', 'notes']);
    expect(changedBuildFields(a, edited(a, {}))).toEqual([]);
    expect(sameBuildContent(a, edited(a, {}))).toBe(true);
    expect(sameBuildContent(a, b)).toBe(false);
  });

  it('detects array and object leaf differences', () => {
    const a = makeBuild();
    a.anointments = ['perk:a'];
    a.perkRanks = { 'perk:a': 1 };
    const b = structuredClone(a);
    b.anointments = ['perk:a', 'perk:b'];
    b.perkRanks['perk:a'] = 2;
    expect(changedBuildFields(a, b).sort()).toEqual(['anointments[1]', 'perkRanks.perk:a']);
  });
});

describe('recordBuildEdit', () => {
  it('records a snapshot and supports undo/redo', () => {
    const a = makeBuild('A');
    const b = edited(a, { name: 'B' });
    const c = edited(b, { name: 'C' });
    let history = emptyBuildHistory();
    expect(canUndoBuildHistory(history)).toBe(false);
    expect(canRedoBuildHistory(history)).toBe(false);

    history = recordBuildEdit(history, a, b, { now: 1000 });
    history = recordBuildEdit(history, b, c, { now: 3000 });
    expect(history.past).toEqual([a, b]);
    expect(canUndoBuildHistory(history)).toBe(true);

    const undo1 = undoBuildHistory(history, c);
    expect(undo1.build).toEqual(b);
    expect(undo1.history.past).toEqual([a]);
    expect(undo1.history.future).toEqual([c]);
    expect(canRedoBuildHistory(undo1.history)).toBe(true);

    const redo1 = redoBuildHistory(undo1.history, undo1.build!);
    expect(redo1.build).toEqual(c);
    expect(redo1.history.past).toEqual([a, b]);
    expect(redo1.history.future).toEqual([]);

    const undo2 = undoBuildHistory(undo1.history, undo1.build!);
    expect(undo2.build).toEqual(a);
    expect(undo2.history.past).toEqual([]);
    expect(undo2.history.future).toEqual([b, c]);
    expect(canUndoBuildHistory(undo2.history)).toBe(false);
    // Undoing past the start is a no-op.
    const undo3 = undoBuildHistory(undo2.history, undo2.build!);
    expect(undo3).toEqual({ history: undo2.history, build: null });
    expect(redoBuildHistory(redo1.history, redo1.build!)).toEqual({ history: redo1.history, build: null });
  });

  it('coalesces same-field edits inside the window and splits after it', () => {
    const a = makeBuild('A');
    const b = edited(a, { name: 'AB' });
    const c = edited(b, { name: 'ABC' });
    let history = recordBuildEdit(emptyBuildHistory(), a, b, { now: 1000 });
    history = recordBuildEdit(history, b, c, { now: 1000 + BUILD_HISTORY_COALESCE_MS });
    expect(history.past).toEqual([a]);

    const d = edited(c, { name: 'ABCD' });
    history = recordBuildEdit(history, c, d, { now: 1000 + BUILD_HISTORY_COALESCE_MS + 2000 });
    expect(history.past).toEqual([a, c]);
  });

  it('does not coalesce different fields even inside the window', () => {
    const a = makeBuild('A');
    const b = edited(a, { name: 'AB' });
    const c = edited(b, { notes: 'note' });
    let history = recordBuildEdit(emptyBuildHistory(), a, b, { now: 1000 });
    history = recordBuildEdit(history, b, c, { now: 1100 });
    expect(history.past).toEqual([a, b]);
  });

  it('supports an explicit coalesce key', () => {
    const a = makeBuild('A');
    const b = edited(a, { name: 'AB' });
    const c = edited(b, { notes: 'note' });
    let history = recordBuildEdit(emptyBuildHistory(), a, b, { now: 1000, coalesceKey: 'typing' });
    history = recordBuildEdit(history, b, c, { now: 1100, coalesceKey: 'typing' });
    expect(history.past).toEqual([a]);
  });

  it('drops a coalesced step when the edit returns to the original content', () => {
    const a = makeBuild('A');
    const b = edited(a, { ascensionAllSpecs: true });
    const c = edited(b, { ascensionAllSpecs: false });
    let history = recordBuildEdit(emptyBuildHistory(), a, b, { now: 1000 });
    history = recordBuildEdit(history, b, c, { now: 1200 });
    expect(history.past).toEqual([]);
    expect(canUndoBuildHistory(history)).toBe(false);
  });

  it('clears redo on a new edit after undo and does not coalesce across the undo', () => {
    const a = makeBuild('A');
    const b = edited(a, { name: 'B' });
    const c = edited(b, { name: 'C' });
    const d = edited(a, { name: 'D' });
    let history = emptyBuildHistory();
    history = recordBuildEdit(history, a, b, { now: 1000 });
    const undone = undoBuildHistory(history, b);
    expect(undone.build).toEqual(a);
    // Undo reset `last`, so a quick new edit is recorded as its own step.
    history = recordBuildEdit(undone.history, a, d, { now: 1050 });
    expect(history.future).toEqual([]);
    expect(history.past).toEqual([a]);
    expect(canRedoBuildHistory(history)).toBe(false);
    // Unrelated to c, just ensure the original branch remains valid.
    expect(c.name).toBe('C');
  });

  it('caps the past stack at the configured limit', () => {
    let current = makeBuild('0');
    let history = emptyBuildHistory();
    for (let i = 1; i <= BUILD_HISTORY_LIMIT + 10; i += 1) {
      const next = edited(current, { name: String(i) });
      // Distinct fields / far-apart timestamps avoid coalescing.
      history = recordBuildEdit(history, current, next, { now: i * 10_000 });
      current = next;
    }
    expect(history.past).toHaveLength(BUILD_HISTORY_LIMIT);
    expect(history.past[0].name).toBe(String(10));
    expect(history.past[history.past.length - 1].name).toBe(String(BUILD_HISTORY_LIMIT + 9));

    const capped = recordBuildEdit(emptyBuildHistory(), makeBuild('x'), edited(makeBuild('x'), { name: 'y' }), {
      now: 1000, limit: 2,
    });
    expect(capped.past).toHaveLength(1);
  });

  it('returns the same history when content did not change', () => {
    const a = makeBuild();
    const history = recordBuildEdit(emptyBuildHistory(), a, a, { now: 1000 });
    expect(history).toEqual(emptyBuildHistory());
    expect(recordBuildEdit(history, a, edited(a, {}), { now: 1000 })).toBe(history);
  });
});

import { describe, expect, it } from 'vitest';
import type { Build, PartySlot, SourceClaim } from '../../lib/types';
import { createEmptyBuild, createEmptySlot } from '../../lib/build';
import {
  WORKBENCH_SHORTCUTS, applyPartyReorder, matchWorkbenchShortcut, reorderPartySlots, shortcutKeysLabel,
} from './workbenchHelpers';
import { claimsSourceLabel } from './sources';

function event(patch: Partial<Parameters<typeof matchWorkbenchShortcut>[0]>) {
  return { key: '', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...patch };
}

describe('matchWorkbenchShortcut', () => {
  it('maps slot navigation, gear clipboard, help, undo and redo', () => {
    expect(matchWorkbenchShortcut(event({ key: 'ArrowLeft', altKey: true }))).toBe('prev-slot');
    expect(matchWorkbenchShortcut(event({ key: 'ArrowRight', altKey: true }))).toBe('next-slot');
    expect(matchWorkbenchShortcut(event({ key: '[' }))).toBe('prev-slot');
    expect(matchWorkbenchShortcut(event({ key: ']' }))).toBe('next-slot');
    expect(matchWorkbenchShortcut(event({ key: 'c', altKey: true }))).toBe('copy-gear');
    expect(matchWorkbenchShortcut(event({ key: 'v', code: 'KeyV', altKey: true }))).toBe('paste-gear');
    expect(matchWorkbenchShortcut(event({ key: 'ç', code: 'KeyC', altKey: true }))).toBe('copy-gear');
    expect(matchWorkbenchShortcut(event({ key: 'z', ctrlKey: true }))).toBe('undo');
    expect(matchWorkbenchShortcut(event({ key: 'z', metaKey: true }))).toBe('undo');
    expect(matchWorkbenchShortcut(event({ key: 'z', ctrlKey: true, shiftKey: true }))).toBe('redo');
    expect(matchWorkbenchShortcut(event({ key: 'y', ctrlKey: true }))).toBe('redo');
    expect(matchWorkbenchShortcut(event({ key: '?', shiftKey: true }))).toBe('toggle-help');
  });

  it('ignores unknown combos, composing events and prevented events', () => {
    expect(matchWorkbenchShortcut(event({ key: 'x', ctrlKey: true }))).toBeNull();
    expect(matchWorkbenchShortcut(event({ key: 'ArrowLeft' }))).toBeNull();
    expect(matchWorkbenchShortcut(event({ key: 'ArrowLeft', altKey: true, shiftKey: true }))).toBeNull();
    expect(matchWorkbenchShortcut(event({ key: 'c', ctrlKey: true, altKey: true }))).toBeNull();
    expect(matchWorkbenchShortcut(event({ key: 'z' }))).toBeNull();
    expect(matchWorkbenchShortcut(event({ key: 'z', ctrlKey: true, isComposing: true }))).toBeNull();
    expect(matchWorkbenchShortcut(event({ key: 'z', ctrlKey: true, defaultPrevented: true }))).toBeNull();
  });

  it('exposes shortcut hints for help/menu labels', () => {
    expect(WORKBENCH_SHORTCUTS.length).toBeGreaterThanOrEqual(7);
    expect(shortcutKeysLabel('copy-gear')).toBe('Alt+C');
    expect(shortcutKeysLabel('prev-slot')).toContain('[');
  });
});

function slot(id: string, name: string): PartySlot {
  return { ...createEmptySlot(3), id, notes: name };
}

describe('party reorder helpers', () => {
  const party: PartySlot[] = [slot('slot_0', 'A'), slot('slot_1', 'B'), slot('slot_2', 'C'), slot('slot_3', 'D')];

  it('moves content and shifts slots between from/to while keeping position ids', () => {
    const { party: next, indexMap } = reorderPartySlots(party, 0, 2);
    expect(next.map((s) => s.notes)).toEqual(['B', 'C', 'A', 'D']);
    expect(next.map((s) => s.id)).toEqual(['slot_0', 'slot_1', 'slot_2', 'slot_3']);
    expect(indexMap).toEqual([2, 0, 1, 3]);
  });

  it('handles moving backwards, identity and out-of-range indices', () => {
    const back = reorderPartySlots(party, 3, 1);
    expect(back.party.map((s) => s.notes)).toEqual(['A', 'D', 'B', 'C']);
    expect(back.indexMap).toEqual([0, 2, 3, 1]);
    const same = reorderPartySlots(party, 1, 1);
    expect(same.party).toBe(party);
    expect(same.indexMap).toEqual([0, 1, 2, 3]);
    expect(reorderPartySlots([], 0, 1).party).toEqual([]);
  });

  it('applyPartyReorder carries Relic bearers with the moved slots', () => {
    const build: Build = { ...createEmptyBuild('snap', 'Reorder'), party };
    build.relics = [
      { id: 'r1', relicId: 'relic:a', bearer: 0, rank: 10 },
      { id: 'r2', relicId: 'relic:b', bearer: 2, rank: 10 },
      { id: 'r3', relicId: 'relic:c', bearer: null, rank: 10 },
    ];
    const next = applyPartyReorder(build, 0, 2);
    expect(next.party.map((s) => s.notes)).toEqual(['B', 'C', 'A', 'D']);
    expect(next.relics.map((r) => r.bearer)).toEqual([2, 1, null]);
    expect(applyPartyReorder(build, 2, 2)).toBe(build);
  });
});

describe('claimsSourceLabel', () => {
  const claim = (evidence: string, confidence: SourceClaim['confidence'] = 'verified'): SourceClaim => ({
    kind: 'realm', label: 'Test', evidence, confidence,
  });
  it('summarizes Game / Wiki / Game + Wiki / Unknown only', () => {
    expect(claimsSourceLabel([])).toBe('Unknown');
    expect(claimsSourceLabel([claim('game-files')])).toBe('Game');
    expect(claimsSourceLabel([claim('wiki')])).toBe('Wiki');
    expect(claimsSourceLabel([claim('game-files'), claim('wiki')])).toBe('Game + Wiki');
    expect(claimsSourceLabel([claim('none', 'unknown')])).toBe('Unknown');
    expect(claimsSourceLabel([claim('none', 'verified')])).toBe('Game');
  });
});

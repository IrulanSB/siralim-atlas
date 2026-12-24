import { describe, expect, it } from 'vitest';
import type { Build, PartySlot, SourceClaim } from '../../lib/types';
import { createEmptyBuild, createEmptySlot } from '../../lib/build';
import {
  WORKBENCH_SHORTCUTS, applyPartyReorder, buildFusionRedirectTarget, matchWorkbenchShortcut, parseSlotParam,
  pickerContextTitle, pickerKickerLabel, reorderPartySlots, shortcutKeysLabel, slotFromSearch, specChooserFlow, swapTraitSlots,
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

describe('picker context labels', () => {
  it('names the slot and creature in every picker title (never "current"/"needs creature")', () => {
    expect(pickerContextTitle({ kind: 'creature', slotIndex: 0 })).toBe('Slot 01 · Choose creature');
    expect(pickerContextTitle({ kind: 'creature', slotIndex: 0 }, { creatureName: 'Animatus' })).toBe('Slot 01 · Replace Animatus');
    expect(pickerContextTitle({ kind: 'fusion', slotIndex: 0 }, { primaryName: 'Animatus' })).toBe('Fusion partner for Animatus');
    expect(pickerContextTitle({ kind: 'fusion', slotIndex: 1 })).toBe('Slot 02 · Fusion partner');
    expect(pickerContextTitle({ kind: 'artifactTrait', slotIndex: 0 })).toBe('Slot 01 · Artifact trait');
    expect(pickerContextTitle({ kind: 'gemSpell', slotIndex: 1, gemIndex: 0 })).toBe('Slot 02 · Gem 1 spell');
    expect(pickerContextTitle({ kind: 'gemProp', slotIndex: 0, gemIndex: 1, propIndex: 2 })).toBe('Slot 01 · Gem 2 property 3');
    expect(pickerContextTitle({ kind: 'stat', slotIndex: 0, index: 0 })).toBe('Slot 01 · Stat slot I');
    expect(pickerContextTitle({ kind: 'trick', slotIndex: 0, index: 1 })).toBe('Slot 01 · Trick slot II');
    expect(pickerContextTitle({ kind: 'netherTrait', slotIndex: 2, index: 1 })).toBe('Slot 03 · Nether trait 2');
    expect(pickerContextTitle({ kind: 'netherSpell', slotIndex: 2, index: 0 })).toBe('Slot 03 · Nether spell 1');
    expect(pickerContextTitle({ kind: 'teamRelic', slotIndex: 0 })).toBe('Add Relic');
    expect(pickerContextTitle({ kind: 'teamRelic', slotIndex: 0, planId: 'p1' })).toBe('Change Relic');
    expect(pickerContextTitle({ kind: 'teamCard', slotIndex: 0 })).toBe('Add Card');
    for (const kind of ['creature', 'fusion', 'artifactTrait', 'artifactSpell'] as const) {
      const title = pickerContextTitle({ kind, slotIndex: 0 }, { creatureName: 'X', primaryName: 'X' });
      expect(title.toLowerCase()).not.toContain('current');
      expect(title.toLowerCase()).not.toContain('needs creature');
    }
  });

  it('labels the picker kicker', () => {
    expect(pickerKickerLabel({ kind: 'creature', slotIndex: 0 })).toBe('Creature');
    expect(pickerKickerLabel({ kind: 'fusion', slotIndex: 0 })).toBe('Fusion partner');
    expect(pickerKickerLabel({ kind: 'artifactTrait', slotIndex: 2 })).toBe('Artifact trait');
    expect(pickerKickerLabel({ kind: 'teamRelic', slotIndex: 0 })).toBe('Relic');
    expect(pickerKickerLabel({ kind: 'teamCard', slotIndex: 0 })).toBe('Card set');
    expect(pickerKickerLabel({ kind: 'creature', slotIndex: 0 })).not.toContain('Integrated');
  });
});

describe('legacy fusion redirect + slot param helpers', () => {
  it('redirects /build/:id/fusion?slot=N to /build/:id?slot=N', () => {
    expect(buildFusionRedirectTarget('b1', '?slot=3')).toBe('/build/b1?slot=3');
    expect(buildFusionRedirectTarget('b1', '')).toBe('/build/b1');
    expect(buildFusionRedirectTarget('b1', '?slot=abc')).toBe('/build/b1');
    expect(buildFusionRedirectTarget('b1', '?slot=0')).toBe('/build/b1');
  });

  it('parses ?slot=N into a clamped 0-based slot index', () => {
    expect(parseSlotParam('')).toBeNull();
    expect(parseSlotParam('?slot=1')).toBe(0);
    expect(parseSlotParam('?slot=6')).toBe(5);
    expect(parseSlotParam('?slot=99')).toBe(5);
    expect(parseSlotParam('?slot=abc')).toBeNull();
    expect(parseSlotParam('?slot=0')).toBeNull();
    expect(slotFromSearch('?slot=2')).toBe(1);
  });
});

describe('spec chooser flow helpers', () => {
  it('after the first-run chooser (choose or skip): Sheet, Slot 01 and the creature picker open', () => {
    expect(specChooserFlow(true)).toEqual({ openSheet: true, selectSlot: 0, openCreaturePicker: true });
  });

  it('changing a spec later only closes the chooser (no auto picker)', () => {
    expect(specChooserFlow(false)).toEqual({ openSheet: false, selectSlot: null, openCreaturePicker: false });
  });
});

describe('swapTraitSlots (Sheet trait drag & drop)', () => {
  function traitSlot(id: string, patch: Partial<PartySlot> = {}): PartySlot {
    return { ...createEmptySlot(3), id, ...patch };
  }
  function buildWith(...party: PartySlot[]): Build {
    return { ...createEmptyBuild('snap', 'Trait swap'), party };
  }

  it('swaps and moves Artifact traits one-to-one without touching other fields', () => {
    const build = buildWith(
      traitSlot('a', { creatureId: 'c:a', fusionId: 'c:fa', artifactTraitId: 't:one' }),
      traitSlot('b', { creatureId: 'c:b', artifactTraitId: 't:two' }),
      traitSlot('c', { creatureId: 'c:c' }),
    );
    const swap = swapTraitSlots(build, { slotIndex: 0, kind: 'artifact' }, { slotIndex: 1, kind: 'artifact' });
    expect(swap.changed).toBe(true);
    expect(swap.build.party[0].artifactTraitId).toBe('t:two');
    expect(swap.build.party[1].artifactTraitId).toBe('t:one');
    expect(swap.build.party[0].creatureId).toBe('c:a');
    expect(swap.message).toContain('Swapped Artifact traits');

    const move = swapTraitSlots(build, { slotIndex: 0, kind: 'artifact' }, { slotIndex: 2, kind: 'artifact' });
    expect(move.changed).toBe(true);
    expect(move.build.party[0].artifactTraitId).toBeNull();
    expect(move.build.party[2].artifactTraitId).toBe('t:one');
    expect(move.message).toContain('Moved the Artifact trait');
  });

  it('rejects cross-kind drops so an Artifact trait never leaves the Artifact slot', () => {
    const build = buildWith(
      traitSlot('a', { creatureId: 'c:a', artifactTraitId: 't:one' }),
      traitSlot('b', { creatureId: 'c:b', fusionId: 'c:fb' }),
    );
    const toInnate = swapTraitSlots(build, { slotIndex: 0, kind: 'artifact' }, { slotIndex: 1, kind: 'innate' });
    expect(toInnate.changed).toBe(false);
    expect(toInnate.rejected).toBe(true);
    expect(toInnate.build).toBe(build);
    expect(toInnate.message).toMatch(/Artifact traits stay in Artifact Trait Slots/);

    const toArtifact = swapTraitSlots(build, { slotIndex: 1, kind: 'fused' }, { slotIndex: 0, kind: 'artifact' });
    expect(toArtifact.changed).toBe(false);
    expect(toArtifact.rejected).toBe(true);
  });

  it('swaps class traits by exchanging primary creatures and blocks self-fusion', () => {
    const build = buildWith(
      traitSlot('a', { creatureId: 'c:a' }),
      traitSlot('b', { creatureId: 'c:b', fusionId: 'c:a' }),
      traitSlot('c', { creatureId: null }),
    );
    const blocked = swapTraitSlots(build, { slotIndex: 0, kind: 'innate' }, { slotIndex: 1, kind: 'innate' });
    expect(blocked.changed).toBe(false);
    expect(blocked.rejected).toBe(true);

    const clean = buildWith(
      traitSlot('a', { creatureId: 'c:a', fusionId: 'c:x' }),
      traitSlot('b', { creatureId: 'c:b', fusionId: 'c:y' }),
    );
    const swapped = swapTraitSlots(clean, { slotIndex: 0, kind: 'innate' }, { slotIndex: 1, kind: 'innate' });
    expect(swapped.changed).toBe(true);
    expect(swapped.build.party[0].creatureId).toBe('c:b');
    expect(swapped.build.party[1].creatureId).toBe('c:a');
    expect(swapped.build.party[0].fusionId).toBe('c:x');
    expect(swapped.message).toContain('Swapped creatures');

    const emptyTarget = swapTraitSlots(build, { slotIndex: 1, kind: 'innate' }, { slotIndex: 2, kind: 'innate' });
    expect(emptyTarget.changed).toBe(false);
    expect(emptyTarget.rejected).toBe(true);
  });

  it('swaps and moves fusion partners without ever creating a self-fusion', () => {
    const build = buildWith(
      traitSlot('a', { creatureId: 'c:a', fusionId: 'c:fa' }),
      traitSlot('b', { creatureId: 'c:b', fusionId: 'c:fb' }),
      traitSlot('c', { creatureId: 'c:fa' }),
      traitSlot('d', { creatureId: 'c:d' }),
    );
    const swapped = swapTraitSlots(build, { slotIndex: 0, kind: 'fused' }, { slotIndex: 1, kind: 'fused' });
    expect(swapped.changed).toBe(true);
    expect(swapped.build.party[0].fusionId).toBe('c:fb');
    expect(swapped.build.party[1].fusionId).toBe('c:fa');

    // Moving c:fa into slot 3 where c:fa is the primary creature would self-fuse.
    const selfFuse = swapTraitSlots(build, { slotIndex: 0, kind: 'fused' }, { slotIndex: 2, kind: 'fused' });
    expect(selfFuse.changed).toBe(false);
    expect(selfFuse.rejected).toBe(true);

    const moved = swapTraitSlots(build, { slotIndex: 0, kind: 'fused' }, { slotIndex: 3, kind: 'fused' });
    expect(moved.changed).toBe(true);
    expect(moved.build.party[0].fusionId).toBeNull();
    expect(moved.build.party[3].fusionId).toBe('c:fa');
    expect(moved.message).toContain('Moved the fusion partner');
  });
});

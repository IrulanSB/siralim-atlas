import { describe, expect, it } from 'vitest';
import type { Build, PartySlot, SourceClaim } from '../../lib/types';
import { createEmptyBuild, createEmptySlot } from '../../lib/build';
import {
  WORKBENCH_SHORTCUTS, applyPartyReorder, buildFusionRedirectTarget, matchWorkbenchShortcut, parseSlotParam,
  pickerContextTitle, pickerKickerLabel, reorderPartySlots, shortcutKeysLabel, slotFromSearch, specChooserFlow, swapTraitSlots,
  type TraitSwapLookup,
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

describe('swapTraitSlots (Sheet trait drag & drop, validation-driven)', () => {
  function traitSlot(id: string, patch: Partial<PartySlot> = {}): PartySlot {
    return { ...createEmptySlot(3), id, ...patch };
  }
  function buildWith(...party: PartySlot[]): Build {
    return { ...createEmptyBuild('snap', 'Trait swap'), party };
  }
  /** Synthetic creature → trait map; multiple creatures may share a trait. */
  function lookupFor(creatures: Record<string, string>, names: Record<string, string> = {}) {
    const entries = Object.entries(creatures);
    const lookup: TraitSwapLookup = {
      traitOfCreature: (cid) => creatures[cid] ?? null,
      creaturesWithTrait: (tid) => entries.filter(([, t]) => t === tid).map(([cid]) => cid),
      hasTrait: (tid) => !tid.startsWith('missing:'),
      traitName: (tid) => names[tid] ?? tid,
    };
    return lookup;
  }

  it('swaps and moves Artifact traits one-to-one without touching other fields', () => {
    const lookup = lookupFor({ 'c:a': 't:a', 'c:fa': 't:fa', 'c:b': 't:b', 'c:c': 't:c' });
    const build = buildWith(
      traitSlot('a', { creatureId: 'c:a', fusionId: 'c:fa', artifactTraitId: 't:one' }),
      traitSlot('b', { creatureId: 'c:b', artifactTraitId: 't:two' }),
      traitSlot('c', { creatureId: 'c:c' }),
    );
    const swap = swapTraitSlots(build, { slotIndex: 0, kind: 'artifact' }, { slotIndex: 1, kind: 'artifact' }, lookup);
    expect(swap.changed).toBe(true);
    expect(swap.build.party[0].artifactTraitId).toBe('t:two');
    expect(swap.build.party[1].artifactTraitId).toBe('t:one');
    expect(swap.build.party[0].creatureId).toBe('c:a');
    expect(swap.message).toContain('Swapped Artifact traits');
    // Original build stays immutable.
    expect(build.party[0].artifactTraitId).toBe('t:one');

    const move = swapTraitSlots(build, { slotIndex: 0, kind: 'artifact' }, { slotIndex: 2, kind: 'artifact' }, lookup);
    expect(move.changed).toBe(true);
    expect(move.build.party[0].artifactTraitId).toBeNull();
    expect(move.build.party[2].artifactTraitId).toBe('t:one');
    expect(move.message).toContain('Moved the Artifact trait');
  });

  it('swaps innate ↔ fused traits across slots (innate goes into fused and partner becomes primary)', () => {
    const lookup = lookupFor({ 'c:a': 't:x', 'c:b': 't:b', 'c:f': 't:y' });
    const build = buildWith(
      traitSlot('a', { creatureId: 'c:a' }),
      traitSlot('b', { creatureId: 'c:b', fusionId: 'c:f' }),
    );
    const res = swapTraitSlots(build, { slotIndex: 0, kind: 'innate' }, { slotIndex: 1, kind: 'fused' }, lookup);
    expect(res.changed).toBe(true);
    // Slot 1's fused trait is now X (carried by c:a); Slot 0's innate trait is now Y (carried by c:f).
    expect(res.build.party[0].creatureId).toBe('c:f');
    expect(res.build.party[0].fusionId).toBeNull();
    expect(res.build.party[1].creatureId).toBe('c:b');
    expect(res.build.party[1].fusionId).toBe('c:a');
    expect(res.message).toBe('Swapped t:x (Slot 01 innate) with t:y (Slot 02 fused).');
  });

  it('swaps innate ↔ fused within the same slot by exchanging primary and partner roles', () => {
    const lookup = lookupFor({ 'c:a': 't:x', 'c:f': 't:y' });
    const build = buildWith(traitSlot('a', { creatureId: 'c:a', fusionId: 'c:f' }));
    const res = swapTraitSlots(build, { slotIndex: 0, kind: 'innate' }, { slotIndex: 0, kind: 'fused' }, lookup);
    expect(res.changed).toBe(true);
    expect(res.build.party[0].creatureId).toBe('c:f');
    expect(res.build.party[0].fusionId).toBe('c:a');
    expect(res.message).toContain('in Slot 01');
  });

  it('moves a trait into an empty valid slot and rejects orphaned partners', () => {
    const lookup = lookupFor({ 'c:a': 't:x', 'c:b': 't:b', 'c:f': 't:y' });
    const build = buildWith(
      traitSlot('a', { creatureId: 'c:a' }),
      traitSlot('b', { creatureId: 'c:b' }),
    );
    const moved = swapTraitSlots(build, { slotIndex: 0, kind: 'innate' }, { slotIndex: 1, kind: 'fused' }, lookup);
    expect(moved.changed).toBe(true);
    expect(moved.build.party[0].creatureId).toBeNull();
    expect(moved.build.party[1].fusionId).toBe('c:a');
    expect(moved.message).toContain('Moved t:x from Slot 01 innate to Slot 02 fused');

    // Moving an innate trait out of a fused slot would orphan its partner -> rejected.
    const withPartner = buildWith(traitSlot('a', { creatureId: 'c:a', fusionId: 'c:f' }), traitSlot('b', { creatureId: 'c:b' }));
    const orphan = swapTraitSlots(withPartner, { slotIndex: 0, kind: 'innate' }, { slotIndex: 1, kind: 'fused' }, lookup);
    expect(orphan.changed).toBe(false);
    expect(orphan.rejected).toBe(true);
    expect(orphan.message).toMatch(/fusion partner/i);
  });

  it('allows Artifact traits in other kinds only when a real creature carrier exists', () => {
    const lookup = lookupFor({ 'c:a': 't:x', 'c:b': 't:b', 'c:y': 't:y' });
    const build = buildWith(
      traitSlot('a', { creatureId: 'c:a', fusionId: null }),
      traitSlot('b', { creatureId: 'c:b', artifactTraitId: 't:y' }),
      traitSlot('c', { creatureId: 'c:a', artifactTraitId: 'missing:t' }),
    );
    // Artifact trait Y carries creature c:y -> swapping with slot 01 innate puts c:y as primary and X in the artifact slot.
    const swapped = swapTraitSlots(build, { slotIndex: 0, kind: 'innate' }, { slotIndex: 1, kind: 'artifact' }, lookup);
    expect(swapped.changed).toBe(true);
    expect(swapped.build.party[0].creatureId).toBe('c:y');
    expect(swapped.build.party[1].creatureId).toBe('c:b');
    expect(swapped.build.party[1].artifactTraitId).toBe('t:x');

    // A real trait with no creature carrier cannot fill an innate/fused slot.
    const noCarrierBuild = buildWith(
      traitSlot('a', { creatureId: 'c:a', artifactTraitId: 't:material' }),
      traitSlot('b', { creatureId: 'c:b' }),
    );
    const rejected = swapTraitSlots(noCarrierBuild, { slotIndex: 0, kind: 'artifact' }, { slotIndex: 1, kind: 'innate' }, lookup);
    expect(rejected.changed).toBe(false);
    expect(rejected.rejected).toBe(true);
    expect(rejected.build).toBe(noCarrierBuild);
    expect(rejected.message).toMatch(/No creature in this data snapshot has t:material/);

    // Unknown artifact trait ids are rejected too.
    const unknownArt = buildWith(traitSlot('a', { creatureId: 'c:a', artifactTraitId: 'missing:t' }), traitSlot('b', { creatureId: 'c:b' }));
    const badArt = swapTraitSlots(unknownArt, { slotIndex: 0, kind: 'artifact' }, { slotIndex: 1, kind: 'artifact' }, lookup);
    expect(badArt.changed).toBe(false);
    expect(badArt.rejected).toBe(true);
    expect(badArt.message).toMatch(/not in this data snapshot/);
  });

  it('swaps class traits and fusion partners, blocking self-fusion', () => {
    const lookup = lookupFor({ 'c:a': 't:a', 'c:b': 't:b', 'c:x': 't:x', 'c:y': 't:y', 'c:fa': 't:fa', 'c:fb': 't:fb', 'c:c': 't:c' });
    const selfFuseBuild = buildWith(
      traitSlot('a', { creatureId: 'c:a' }),
      traitSlot('b', { creatureId: 'c:b', fusionId: 'c:a' }),
    );
    const blocked = swapTraitSlots(selfFuseBuild, { slotIndex: 0, kind: 'innate' }, { slotIndex: 1, kind: 'innate' }, lookup);
    expect(blocked.changed).toBe(false);
    expect(blocked.rejected).toBe(true);

    const clean = buildWith(
      traitSlot('a', { creatureId: 'c:a', fusionId: 'c:x' }),
      traitSlot('b', { creatureId: 'c:b', fusionId: 'c:y' }),
    );
    const swapped = swapTraitSlots(clean, { slotIndex: 0, kind: 'innate' }, { slotIndex: 1, kind: 'innate' }, lookup);
    expect(swapped.changed).toBe(true);
    expect(swapped.build.party[0].creatureId).toBe('c:b');
    expect(swapped.build.party[1].creatureId).toBe('c:a');
    expect(swapped.build.party[0].fusionId).toBe('c:x');
    expect(swapped.message).toContain('Swapped creatures');

    // Slot 0's innate X would become slot 1's fused trait, but slot 1's primary IS that creature -> self-fusion rejected.
    const selfFused = buildWith(
      traitSlot('a', { creatureId: 'c:x' }),
      traitSlot('b', { creatureId: 'c:x', fusionId: 'c:y' }),
    );
    const collide = swapTraitSlots(selfFused, { slotIndex: 0, kind: 'innate' }, { slotIndex: 1, kind: 'fused' }, lookup);
    expect(collide.changed).toBe(false);
    expect(collide.rejected).toBe(true);
    expect(collide.message).toMatch(/fused with itself/);
  });

  it('relays real validation errors for cross-kind drops and allows artifact tier planning locks', () => {
    const lookup = lookupFor({ 'c:a': 't:x', 'c:b': 't:y' });
    lookup.validateBuild = (candidate) => (
      candidate.party[1].artifactTraitId === 't:b' && candidate.party[1].artifact.tier === 1
        ? [{ id: 'slot-2-artifact-trait-locked', message: 'Slot 2: locked' }]
        : []
    );
    const build = buildWith(
      traitSlot('a', { creatureId: 'c:a', artifactTraitId: 't:b' }),
      traitSlot('b', { creatureId: 'c:b' }),
    );
    const planning = swapTraitSlots(build, { slotIndex: 0, kind: 'artifact' }, { slotIndex: 1, kind: 'artifact' }, lookup);
    expect(planning.changed).toBe(true); // tier lock is allowed for planning, matching the picker

    lookup.validateBuild = (candidate) => (
      candidate.party[1].artifactTraitId === 't:b'
        ? [{ id: 'slot-2-fusion-self', message: 'Slot 2: a creature cannot be fused with itself.' }]
        : []
    );
    const blocked = swapTraitSlots(build, { slotIndex: 0, kind: 'artifact' }, { slotIndex: 1, kind: 'artifact' }, lookup);
    expect(blocked.changed).toBe(false);
    expect(blocked.rejected).toBe(true);
    expect(blocked.message).toContain('cannot be fused with itself');
  });

  it('preserves party row reorder while trait drops never reorder rows', () => {
    const party = [
      traitSlot('slot_0', { creatureId: 'c:a', notes: 'A' }),
      traitSlot('slot_1', { creatureId: 'c:b', notes: 'B' }),
      traitSlot('slot_2', { notes: 'C' }),
    ];
    const reordered = applyPartyReorder(buildWith(...party), 0, 2);
    expect(reordered.party.map((s) => s.notes)).toEqual(['B', 'C', 'A']);
    expect(reordered.party.map((s) => s.id)).toEqual(['slot_0', 'slot_1', 'slot_2']);

    const lookup = lookupFor({ 'c:a': 't:x', 'c:b': 't:b' });
    const build = buildWith(...party);
    const swapped = swapTraitSlots(build, { slotIndex: 0, kind: 'innate' }, { slotIndex: 1, kind: 'innate' }, lookup);
    expect(swapped.changed).toBe(true);
    // Slot ids and order stay put; only creature fields swap.
    expect(swapped.build.party.map((s) => s.id)).toEqual(['slot_0', 'slot_1', 'slot_2']);
    expect(swapped.build.party.map((s) => s.notes)).toEqual(['A', 'B', 'C']);
  });
});

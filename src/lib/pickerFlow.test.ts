import { describe, expect, it } from 'vitest';
import { createEmptyBuild, createEmptySlot } from './build';
import type { PartySlot } from './types';
import {
  SLOT_FILL_ORDER, firstUnfilledInSlot, nextFillTarget, nextStepCueFromParty,
  nextUnfilledInSlot, slotFilled, supportsUseNext,
} from './pickerFlow';

function makeSlot(creatureId: string | null, fusionId: string | null, artifactTraitId: string | null): PartySlot {
  return { ...createEmptySlot(3), creatureId, fusionId, artifactTraitId };
}

describe('picker fill helpers', () => {
  it('orders one slot creature → fusion → artifact trait', () => {
    expect(SLOT_FILL_ORDER).toEqual(['creature', 'fusion', 'artifactTrait']);
    expect(firstUnfilledInSlot(makeSlot(null, null, null))).toBe('creature');
    expect(firstUnfilledInSlot(makeSlot('c1', null, null))).toBe('fusion');
    expect(firstUnfilledInSlot(makeSlot('c1', 'c1', null))).toBe('fusion'); // self-fusion is not a fusion
    expect(firstUnfilledInSlot(makeSlot('c1', 'c2', null))).toBe('artifactTrait');
    expect(firstUnfilledInSlot(makeSlot('c1', 'c2', 't1'))).toBeNull();
    expect(slotFilled(makeSlot('c1', 'c2', 't1'))).toBe(true);
    expect(slotFilled(makeSlot('c1', 'c1', 't1'))).toBe(false);
    expect(slotFilled(undefined)).toBe(false);
    expect(nextUnfilledInSlot([makeSlot('c1', 'c2', null)], 0)).toEqual({ slotIndex: 0, kind: 'artifactTrait' });
    expect(nextUnfilledInSlot([], 0)).toBeNull();
  });

  it('Use & next: from creature fills fusion then artifact trait in the same slot', () => {
    // After applying the creature, slot 0 has a creature and no fusion yet.
    const afterCreature = makeSlot('c1', null, null);
    expect(nextFillTarget([afterCreature], { slotIndex: 0, kind: 'creature' })).toEqual({ slotIndex: 0, kind: 'fusion' });
    // After applying the fusion, slot 0 still lacks its artifact trait.
    const afterFusion = makeSlot('c1', 'c2', null);
    expect(nextFillTarget([afterFusion], { slotIndex: 0, kind: 'fusion' })).toEqual({ slotIndex: 0, kind: 'artifactTrait' });
    // After applying the artifact trait, the slot is complete.
    const complete = makeSlot('c1', 'c2', 't1');
    expect(nextFillTarget([complete], { slotIndex: 0, kind: 'artifactTrait' })).toBeNull();
  });

  it('skips already-filled sideways steps and moves to the next unfilled slot', () => {
    const full = makeSlot('c1', 'c2', 't1');
    // Slot 0 already has a fusion + artifact trait; filling its creature moves straight on.
    const slot0JustCreature = makeSlot('c1', 'c2', 't1');
    const slot1Empty = makeSlot(null, null, null);
    expect(nextFillTarget([slot0JustCreature, slot1Empty], { slotIndex: 0, kind: 'creature' })).toEqual({ slotIndex: 1, kind: 'creature' });
    // From slot 0 artifact trait → next unfilled slot 1 (no creature yet → creature first).
    expect(nextFillTarget([slot0JustCreature, slot1Empty, full], { slotIndex: 0, kind: 'artifactTrait' })).toEqual({ slotIndex: 1, kind: 'creature' });
    // Slot 1 has a creature only → its next step is the fusion partner.
    const slot1Creature = makeSlot('c3', null, null);
    expect(nextFillTarget([full, slot1Creature, full], { slotIndex: 0, kind: 'artifactTrait' })).toEqual({ slotIndex: 1, kind: 'fusion' });
    // Following the sequence step by step from slot 1 creature → slot 1 fusion → slot 1 artifact → slot 2?
    const slot1Fusion = makeSlot('c3', 'c4', null);
    expect(nextFillTarget([full, slot1Fusion, full], { slotIndex: 1, kind: 'fusion' })).toEqual({ slotIndex: 1, kind: 'artifactTrait' });
    const slot1Full = makeSlot('c3', 'c4', 't3');
    // Slot 1 now complete, slot 2 is filled, wraps to slot 0 (still empty in this snapshot).
    expect(nextFillTarget([slot1Empty, slot1Full, full], { slotIndex: 1, kind: 'artifactTrait' })).toEqual({ slotIndex: 0, kind: 'creature' });
    // Never revisits the current slot when every other slot is filled.
    const incompleteEarlier = [makeSlot('c1', null, 't1'), full];
    expect(nextFillTarget(incompleteEarlier, { slotIndex: 0, kind: 'artifactTrait' })).toBeNull();
    // A self-fusion counts as unfilled.
    const selfFused = [makeSlot('c1', 'c1', 't1'), full];
    expect(nextFillTarget(selfFused, { slotIndex: 0, kind: 'creature' })).toEqual({ slotIndex: 0, kind: 'fusion' });
  });

  it('nextFillTarget(null) picks the first unfilled slot in order', () => {
    expect(nextFillTarget([], null)).toBeNull();
    const party = [makeSlot('c1', 'c2', 't1'), makeSlot('c3', 'c4', null), makeSlot(null, null, null)];
    expect(nextFillTarget(party, null)).toEqual({ slotIndex: 1, kind: 'artifactTrait' });
  });

  it('nextStepCue uses the same rule (artifact cue when creatures + fusions exist)', () => {
    const full = makeSlot('c1', 'c2', 't1');
    const noArt = makeSlot('c3', 'c4', null);
    expect(nextStepCueFromParty([full, noArt, full])).toEqual({ slotIndex: 1, kind: 'artifact' });
    expect(nextStepCueFromParty([full, full])).toBeNull();
    expect(nextStepCueFromParty([makeSlot(null, null, null), makeSlot('c1', null, null)])).toEqual({ slotIndex: 0, kind: 'creature' });
    expect(nextStepCueFromParty([full, makeSlot('c3', null, null)])).toEqual({ slotIndex: 1, kind: 'fused' });
    const build = createEmptyBuild('snap', 'Cue');
    expect(nextStepCueFromParty(build.party)).toEqual({ slotIndex: 0, kind: 'creature' });
  });

  it('supportsUseNext is true only for creature, fusion and artifactTrait', () => {
    expect(supportsUseNext('creature')).toBe(true);
    expect(supportsUseNext('fusion')).toBe(true);
    expect(supportsUseNext('artifactTrait')).toBe(true);
    expect(supportsUseNext('stat')).toBe(false);
    expect(supportsUseNext('artifactSpell')).toBe(false);
    expect(supportsUseNext('gemProp')).toBe(false);
  });
});

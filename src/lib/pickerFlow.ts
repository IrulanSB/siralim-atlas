import type { PartySlot } from './types';

/**
 * "Use & next" fill sequence for the Workbench creature / fusion / artifact-trait pickers.
 *
 * One shared rule drives both the Use & next flow and the roster Start here / NEXT cues:
 * for the current slot fill the unfilled base creature → fusion creature → artifact trait,
 * then move to the next unfilled slot and repeat, skipping filled slots, and stop when none
 * remain. Generic pickers (stat, trick, spell, gem, nether, card) keep plain Use.
 *
 * Relic adds also offer Use & next while another free bearer slot exists (see
 * planRelicAdd / nextFreeRelicSlot in workbench/pickerConfig and the teamRelic handler in
 * WorkbenchPage), advancing to the next free slot; the FillKind sequence below stays
 * creature / fusion / artifactTrait.
 */

export type FillKind = 'creature' | 'fusion' | 'artifactTrait';

export interface FillTarget {
  slotIndex: number;
  kind: FillKind;
}

/** Order in which one slot's three trait-defining fields are filled. */
export const SLOT_FILL_ORDER: readonly FillKind[] = ['creature', 'fusion', 'artifactTrait'];

/** True when a slot's three fill steps are all satisfied. */
export function slotFilled(slot: PartySlot | null | undefined): boolean {
  if (!slot || !slot.creatureId) return false;
  if (!slot.fusionId || slot.fusionId === slot.creatureId) return false;
  return !!slot.artifactTraitId;
}

/** First unfilled step in this slot following creature → fusion → artifact trait, or null when filled. */
export function firstUnfilledInSlot(slot: PartySlot | null | undefined): FillKind | null {
  if (!slot) return null;
  if (!slot.creatureId) return 'creature';
  if (!slot.fusionId || slot.fusionId === slot.creatureId) return 'fusion';
  if (!slot.artifactTraitId) return 'artifactTrait';
  return null;
}

/** First unfilled step for one slot (compat helper for roster cues). */
export function nextUnfilledInSlot(party: readonly PartySlot[], slotIndex: number): FillTarget | null {
  const kind = firstUnfilledInSlot(party[slotIndex]);
  return kind ? { slotIndex, kind } : null;
}

/**
 * Next fill target after the step `after` has just been applied to `party`.
 *
 * - `after == null` → scan slots in order from Slot 01 and return the first unfilled step.
 * - Otherwise: finish any later steps in the same slot (creature → fusion → artifact trait),
 *   then scan the remaining slots in order after it (wrapping around, never revisiting the
 *   current slot), skipping filled slots. Returns null when nothing remains.
 */
export function nextFillTarget(party: readonly PartySlot[], after: FillTarget | null = null): FillTarget | null {
  const count = party.length;
  if (count === 0) return null;
  if (!after) {
    for (let i = 0; i < count; i += 1) {
      const kind = firstUnfilledInSlot(party[i]);
      if (kind) return { slotIndex: i, kind };
    }
    return null;
  }
  const current = Math.max(0, Math.min(count - 1, Math.trunc(after.slotIndex)));
  const orderIdx = SLOT_FILL_ORDER.indexOf(after.kind);
  // 1) Later steps in the same slot (sideways through the current slot's sequence).
  const sameSlot = party[current];
  for (let k = orderIdx + 1; k < SLOT_FILL_ORDER.length; k += 1) {
    const kind = SLOT_FILL_ORDER[k];
    if (kind === 'fusion') {
      if (!sameSlot || !sameSlot.creatureId) continue;
      if (!sameSlot.fusionId || sameSlot.fusionId === sameSlot.creatureId) return { slotIndex: current, kind };
    } else if (kind === 'artifactTrait') {
      if (sameSlot && !sameSlot.artifactTraitId) return { slotIndex: current, kind };
    }
  }
  // 2) Next unfilled slot in order, wrapping, skipping the current slot.
  for (let step = 1; step < count; step += 1) {
    const idx = (current + step) % count;
    const kind = firstUnfilledInSlot(party[idx]);
    if (kind) return { slotIndex: idx, kind };
  }
  return null;
}

/** True when the picker kind participates in the Use & next fill sequence. */
export function supportsUseNext(kind: string): kind is FillKind {
  return kind === 'creature' || kind === 'fusion' || kind === 'artifactTrait';
}

export type StepCueKind = 'creature' | 'fused' | 'artifact';

export interface StepCue {
  slotIndex: number;
  kind: StepCueKind;
}

/** Roster Start here / NEXT cue — same rule as the Use & next flow. */
export function nextStepCueFromParty(party: readonly PartySlot[]): StepCue | null {
  const target = nextFillTarget(party, null);
  if (!target) return null;
  return {
    slotIndex: target.slotIndex,
    kind: target.kind === 'creature' ? 'creature' : target.kind === 'fusion' ? 'fused' : 'artifact',
  };
}



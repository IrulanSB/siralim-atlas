import type { PartySlot, SourceClaim } from '../../lib/types';

/** Which editor the center column shows: a party slot index (0–5) or the team/overview panel. */
export type ActiveSlot = number | 'team';

export type AsideTab = 'sources' | 'checks' | 'advisor';

/** A focused source card: opened from a "Sources" button inside the editor. */
export interface SourceFocus {
  title: string;
  subtitle?: string;
  claims: SourceClaim[];
}

/** Which field the shared Picker modal is currently editing. */
export type PickerRequest = (
  | { kind: 'creature'; slotIndex: number }
  | { kind: 'fusion'; slotIndex: number }
  | { kind: 'artifactTrait'; slotIndex: number }
  | { kind: 'stat'; slotIndex: number; index: number }
  | { kind: 'trick'; slotIndex: number; index: number }
  | { kind: 'artifactSpell'; slotIndex: number }
  | { kind: 'gemSpell'; slotIndex: number; gemIndex: number }
  | { kind: 'gemProp'; slotIndex: number; gemIndex: number; propIndex: number }
  | { kind: 'netherTrait'; slotIndex: number; index: number }
  | { kind: 'netherSpell'; slotIndex: number; index: number }
) & {
  /** Optional reason from the Advisor, surfaced in the picker context banner. */
  reason?: string;
  suggestedClass?: string | null;
  suggestedPropId?: string | null;
};

/** Small one-shot pulse passed to panels after a bulk maximize action so they can play feedback motion. */
export interface MaxPulse {
  actionId: import('../../lib/maximize').MaximizeOptionId;
  seq: number;
  slotIndex?: number;
}

/** Patch one party slot; the page resizes its Spell Gem array afterwards. */
export type PatchSlot = (slotIndex: number, updater: (slot: PartySlot) => PartySlot) => void;

export type OpenPicker = (request: PickerRequest) => void;
export type OpenSources = (focus: SourceFocus) => void;

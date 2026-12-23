import type { PartySlot, SourceClaim } from '../../lib/types';

/** Which editor the main workspace shows: the Sheet (roster + docked panel), Team rules or Setup. */
export type ActiveSlot = number | 'team';

/** Tabs inside the docked Inspector panel. */
export type AsideTab = 'inspector' | 'advisor' | 'checks' | 'sources';

/** Tabs inside the inline gear panel (replaces the old More dump). */
export type GearTab = 'artifact' | 'nether' | 'gems' | 'notes';

/** Planning tabs inside Team. */
export type TeamTab = 'relics' | 'cards' | 'guilds' | 'notes';

/** Trait slot kinds shown side-by-side on every roster row. */
export type TraitSlotKind = 'innate' | 'fused' | 'artifact';

/** A focused source card: opened from a "Sources" button inside the editor. */
export interface SourceFocus {
  title: string;
  subtitle?: string;
  claims: SourceClaim[];
}

/** Which field the docked picker is currently editing. */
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
  /** Team planning pickers use the docked picker too; slotIndex is unused (0). */
  | { kind: 'teamRelic'; slotIndex: 0; planId?: string | null }
  | { kind: 'teamCard'; slotIndex: 0; cardSetId?: string | null }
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

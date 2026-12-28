import type { PartySlot, SourceClaim } from '../../lib/types';

/** Selected party slot index (0..5). */
export type ActiveSlot = number;

/** Tabs inside the docked Inspector panel. */
export type AsideTab = 'inspector' | 'advisor' | 'checks' | 'sources';

/** Gear pane ids (rendered by SlotMore as flattened top-level Sheet categories). */
export type GearTab = 'artifact' | 'nether' | 'gems' | 'notes';

/**
 * Top-level categories in the Sheet's bottom panel, for the selected creature / build:
 * Spec & Perks · Artifact · Nether · Spell Gems · Slot Notes · Relics · Cards · Guilds · Build Notes.
 * (Acquisition lives on the top workspace rail at /build/:id/acquisition.)
 */
export type TeamTab =
  | 'spec'
  | 'artifact'
  | 'nether'
  | 'gems'
  | 'slotNotes'
  | 'relics'
  | 'cards'
  | 'guilds'
  | 'notes';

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
  /** Build planning pickers use the docked picker too; slotIndex is unused (0). */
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

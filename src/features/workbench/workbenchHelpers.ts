import type { Build, PartySlot } from '../../lib/types';
import type { PickerRequest, TraitSlotKind } from './types';

/* ==========================================================================
   Keyboard shortcuts
   ========================================================================== */

export type WorkbenchShortcut =
  | 'prev-slot'
  | 'next-slot'
  | 'copy-gear'
  | 'paste-gear'
  | 'undo'
  | 'redo'
  | 'toggle-help';

export interface ShortcutKeyEventLike {
  key: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  isComposing?: boolean;
  defaultPrevented?: boolean;
}

/**
 * Pure matcher for the Workbench's non-intrusive global shortcuts.
 * Returns null when modifiers do not match a known command so browser defaults survive.
 */
export function matchWorkbenchShortcut(ev: ShortcutKeyEventLike): WorkbenchShortcut | null {
  if (ev.defaultPrevented || ev.isComposing) return null;
  const ctrl = !!ev.ctrlKey || !!ev.metaKey;
  const alt = !!ev.altKey;
  const shift = !!ev.shiftKey;
  const key = ev.key;
  const lower = key.length === 1 ? key.toLowerCase() : key;

  if (ctrl && !alt) {
    if (lower === 'z' && !shift) return 'undo';
    if ((lower === 'z' && shift) || (lower === 'y' && !shift)) return 'redo';
    return null;
  }

  if (!ctrl && alt) {
    if (shift) return null;
    if (key === 'ArrowLeft') return 'prev-slot';
    if (key === 'ArrowRight') return 'next-slot';
    const code = ev.code ?? '';
    if (lower === 'c' || code === 'KeyC') return 'copy-gear';
    if (lower === 'v' || code === 'KeyV') return 'paste-gear';
    return null;
  }

  if (!ctrl && !alt) {
    if (key === '[') return 'prev-slot';
    if (key === ']') return 'next-slot';
    if (key === '?') return 'toggle-help';
  }
  return null;
}

export interface ShortcutHint {
  id: WorkbenchShortcut;
  keys: string[];
  label: string;
}

export const WORKBENCH_SHORTCUTS: readonly ShortcutHint[] = [
  { id: 'prev-slot', keys: ['Alt+←', '['], label: 'Previous slot' },
  { id: 'next-slot', keys: ['Alt+→', ']'], label: 'Next slot' },
  { id: 'copy-gear', keys: ['Alt+C'], label: 'Copy gear' },
  { id: 'paste-gear', keys: ['Alt+V'], label: 'Paste gear' },
  { id: 'undo', keys: ['Ctrl/⌘+Z'], label: 'Undo' },
  { id: 'redo', keys: ['Ctrl/⌘+Shift+Z', 'Ctrl+Y'], label: 'Redo' },
  { id: 'toggle-help', keys: ['?'], label: 'Keyboard shortcuts' },
];

export function shortcutKeysLabel(id: WorkbenchShortcut): string {
  const entry = WORKBENCH_SHORTCUTS.find((s) => s.id === id);
  return entry ? entry.keys.join(' or ') : '';
}

/* ==========================================================================
   Party drag reorder
   ========================================================================== */

export interface PartyReorderResult {
  party: PartySlot[];
  /** old slot index -> new slot index (for active selection and Relic bearers). */
  indexMap: number[];
}

/** Move the contents of slot `from` to position `to`, shifting the slots in between. */
export function reorderPartySlots(party: PartySlot[], from: number, to: number): PartyReorderResult {
  const n = party.length;
  const identity = party.map((_, i) => i);
  if (n === 0) return { party, indexMap: identity };
  const fromIdx = Math.max(0, Math.min(n - 1, Math.trunc(from)));
  const toIdx = Math.max(0, Math.min(n - 1, Math.trunc(to)));
  if (fromIdx === toIdx) return { party, indexMap: identity };

  const contents = party.slice();
  const [moved] = contents.splice(fromIdx, 1);
  contents.splice(toIdx, 0, moved);

  // Slot ids identify positions (React keys, notes ids); content moves while containers stay put.
  const nextParty = contents.map((slot, i) => (slot.id === party[i].id ? slot : { ...slot, id: party[i].id }));

  const indexMap = party.map((_, oldIdx) => {
    if (oldIdx === fromIdx) return toIdx;
    if (fromIdx < toIdx && oldIdx > fromIdx && oldIdx <= toIdx) return oldIdx - 1;
    if (fromIdx > toIdx && oldIdx >= toIdx && oldIdx < fromIdx) return oldIdx + 1;
    return oldIdx;
  });
  return { party: nextParty, indexMap };
}

/** Reorder party slots and carry attuned Relic bearers along with their slots. */
export function applyPartyReorder(build: Build, from: number, to: number): Build {
  const { party, indexMap } = reorderPartySlots(build.party, from, to);
  if (party === build.party) return build;
  const relics = build.relics.map((relic) => {
    if (relic.bearer == null) return relic;
    const mapped = relic.bearer >= 0 && relic.bearer < indexMap.length ? indexMap[relic.bearer] : relic.bearer;
    return mapped === relic.bearer ? relic : { ...relic, bearer: mapped };
  });
  return { ...build, party, relics };
}


/* ==========================================================================
   Picker context labels + URL/post-spec flow helpers
   ========================================================================== */

const ROMAN_SLOTS = ['I', 'II', 'III', 'IV', 'V'];

export interface PickerTitleContext {
  /** Name of the slot's current primary creature, or null when empty/unknown. */
  creatureName?: string | null;
  /** Name of the slot's current primary creature for the fusion picker title. */
  primaryName?: string | null;
}

/** Human context title for the docked picker header — always names the slot/creature. */
export function pickerContextTitle(req: PickerRequest, ctx: PickerTitleContext = {}): string {
  const at = `Slot ${String(req.slotIndex + 1).padStart(2, '0')}`;
  switch (req.kind) {
    case 'creature':
      return ctx.creatureName ? `${at} · Replace ${ctx.creatureName}` : `${at} · Choose creature`;
    case 'fusion':
      return ctx.primaryName ? `Fusion partner for ${ctx.primaryName}` : `${at} · Fusion partner`;
    case 'artifactTrait': return `${at} · Artifact trait`;
    case 'stat': return `${at} · Stat slot ${ROMAN_SLOTS[req.index] ?? req.index + 1}`;
    case 'trick': return `${at} · Trick slot ${ROMAN_SLOTS[req.index] ?? req.index + 1}`;
    case 'artifactSpell': return `${at} · Artifact spell`;
    case 'gemSpell': return `${at} · Gem ${req.gemIndex + 1} spell`;
    case 'gemProp': return `${at} · Gem ${req.gemIndex + 1} property ${req.propIndex + 1}`;
    case 'netherTrait': return `${at} · Nether trait ${req.index + 1}`;
    case 'netherSpell': return `${at} · Nether spell ${req.index + 1}`;
    case 'teamRelic': return req.planId ? 'Change Relic' : 'Add Relic';
    case 'teamCard': return 'Add Card';
    default: return at;
  }
}

/** Short factual kicker shown above the picker title (title carries slot + field context). */
export function pickerKickerLabel(req: PickerRequest): string {
  switch (req.kind) {
    case 'creature': return 'Creature';
    case 'fusion': return 'Fusion partner';
    case 'artifactTrait': return 'Artifact trait';
    case 'stat': return 'Stat material';
    case 'trick': return 'Trick material';
    case 'artifactSpell': return 'Artifact spell';
    case 'gemSpell': return 'Spell Gem';
    case 'gemProp': return 'Gem property';
    case 'netherTrait': return 'Nether Stone trait';
    case 'netherSpell': return 'Nether Stone spell';
    case 'teamRelic': return 'Relic';
    case 'teamCard': return 'Card set';
    default: return 'Picker';
  }
}

/** Parse `?slot=N` (1-based) into a clamped 0-based slot index, or null when absent/invalid. */
export function parseSlotParam(search: string, slotCount = 6): number | null {
  const raw = new URLSearchParams(search).get('slot');
  if (raw == null) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 1) return null;
  return Math.min(Math.max(1, Math.trunc(n)), Math.max(1, slotCount)) - 1;
}

/** Redirect target for legacy `/build/:id/fusion?slot=N` links → `/build/:id?slot=N`. */
export function buildFusionRedirectTarget(id: string, search: string): string {
  const raw = new URLSearchParams(search).get('slot');
  if (raw != null) {
    const n = Number(raw);
    if (Number.isFinite(n) && n >= 1) return `/build/${id}?slot=${Math.trunc(n)}`;
  }
  return `/build/${id}`;
}

export interface SpecFlowAction {
  /** Switch the Edit page to the Sheet view. */
  openSheet: boolean;
  /** Slot to select after the chooser closes (null keeps the current selection). */
  selectSlot: number | null;
  /** Open the primary creature picker for the selected slot. */
  openCreaturePicker: boolean;
}

/**
 * After the initial first-run chooser (choose or Skip): land on Sheet, select Slot 01 and
 * open the primary creature picker. Changing a spec later (manual open) only closes the chooser.
 */
export function specChooserFlow(firstRun: boolean): SpecFlowAction {
  if (firstRun) return { openSheet: true, selectSlot: 0, openCreaturePicker: true };
  return { openSheet: false, selectSlot: null, openCreaturePicker: false };
}

/** Legacy `?slot=N` deep links select that slot on the Sheet (never opens a picker). */
export function slotFromSearch(search: string): number | null {
  return parseSlotParam(search);
}

/* ==========================================================================
   Trait-slot drag & drop (Sheet roster)
   ========================================================================== */

export interface TraitSlotRef {
  slotIndex: number;
  kind: TraitSlotKind;
}

export interface TraitSwapResult {
  build: Build;
  changed: boolean;
  /** User-facing message (toast / notice). Empty when the gesture is a no-op. */
  message: string;
  /** True when the drop is not allowed; the message explains why and the build is unchanged. */
  rejected?: boolean;
}

/**
 * Swap one trait slot with the matching trait slot in another party slot.
 * - artifact ↔ artifact: swaps artifactTraitId (empty target = move)
 * - innate ↔ innate: swaps the primary creatures, i.e. their class traits (both slots must hold a creature)
 * - fused ↔ fused: swaps fusion partners (never creates a self-fusion; empty target = move)
 * Cross-kind drops are rejected: an Artifact trait never leaves the Artifact Trait Slot.
 */
export function swapTraitSlots(build: Build, from: TraitSlotRef, to: TraitSlotRef): TraitSwapResult {
  const at = (i: number) => `Slot ${String(i + 1).padStart(2, '0')}`;
  const a = build.party[from.slotIndex];
  const b = build.party[to.slotIndex];
  if (!a || !b) return { build, changed: false, message: '' };
  if (from.slotIndex === to.slotIndex && from.kind === to.kind) return { build, changed: false, message: '' };

  if (from.kind !== to.kind) {
    const artifactInvolved = from.kind === 'artifact' || to.kind === 'artifact';
    return {
      build,
      changed: false,
      rejected: true,
      message: artifactInvolved
        ? 'Artifact traits stay in Artifact Trait Slots — drop onto another slot’s Artifact trait to swap.'
        : 'Drop a trait onto the same kind of trait slot in another slot to swap.',
    };
  }

  if (from.kind === 'artifact') {
    if (!a.artifactTraitId) return { build, changed: false, message: '' };
    if (a.artifactTraitId === b.artifactTraitId) return { build, changed: false, message: '' };
    const party = build.party.map((s, i) => (
      i === from.slotIndex ? { ...s, artifactTraitId: b.artifactTraitId }
        : i === to.slotIndex ? { ...s, artifactTraitId: a.artifactTraitId }
          : s
    ));
    const moved = !b.artifactTraitId;
    return {
      build: { ...build, party },
      changed: true,
      message: moved
        ? `Moved the Artifact trait to ${at(to.slotIndex)}.`
        : `Swapped Artifact traits between ${at(from.slotIndex)} and ${at(to.slotIndex)}.`,
    };
  }

  if (from.kind === 'innate') {
    if (!a.creatureId) return { build, changed: false, message: '' };
    if (!b.creatureId) {
      return { build, changed: false, rejected: true, message: `Choose a creature in ${at(to.slotIndex)} first to swap class traits.` };
    }
    if (a.creatureId === b.creatureId) return { build, changed: false, message: '' };
    if (b.fusionId === a.creatureId || a.fusionId === b.creatureId) {
      return { build, changed: false, rejected: true, message: 'Can’t swap those creatures — one would be fused with itself.' };
    }
    const party = build.party.map((s, i) => (
      i === from.slotIndex ? { ...s, creatureId: b.creatureId }
        : i === to.slotIndex ? { ...s, creatureId: a.creatureId }
          : s
    ));
    return {
      build: { ...build, party },
      changed: true,
      message: `Swapped creatures (class traits) between ${at(from.slotIndex)} and ${at(to.slotIndex)}.`,
    };
  }

  // Fused trait ↔ fused trait: move / swap the fusion partners.
  if (!a.fusionId || a.fusionId === a.creatureId) return { build, changed: false, message: '' };
  if (!b.creatureId) {
    return { build, changed: false, rejected: true, message: `Choose a creature in ${at(to.slotIndex)} first to receive a fusion partner.` };
  }
  const targetPartner = b.fusionId && b.fusionId !== b.creatureId ? b.fusionId : null;
  if (a.fusionId === b.creatureId) {
    return { build, changed: false, rejected: true, message: 'Can’t move that partner there — a creature can’t fuse with itself.' };
  }
  if (targetPartner && targetPartner === a.creatureId) {
    return { build, changed: false, rejected: true, message: 'Can’t swap those partners — one would fuse with itself.' };
  }
  if (a.fusionId === targetPartner) return { build, changed: false, message: '' };
  const party = build.party.map((s, i) => (
    i === from.slotIndex ? { ...s, fusionId: targetPartner }
      : i === to.slotIndex ? { ...s, fusionId: a.fusionId }
        : s
  ));
  return {
    build: { ...build, party },
    changed: true,
    message: targetPartner
      ? `Swapped fusion partners between ${at(from.slotIndex)} and ${at(to.slotIndex)}.`
      : `Moved the fusion partner to ${at(to.slotIndex)}.`,
  };
}

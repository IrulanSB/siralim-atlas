import type { AppData, Build, DataIndexes, PartySlot } from '../../lib/types';
import { validateBuild } from '../../lib/build';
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
  | 'redo';

export interface ShortcutKeyEventLike {
  key: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  isComposing?: boolean;
  defaultPrevented?: boolean;
  repeat?: boolean;
}

/**
 * Pure matcher for the Workbench's non-intrusive global shortcuts.
 * Returns null when modifiers, repeat or composition do not match a known command so
 * browser defaults survive. The global `?` overlay shortcut lives in matchGlobalHotkey.
 */
export function matchWorkbenchShortcut(ev: ShortcutKeyEventLike): WorkbenchShortcut | null {
  if (ev.defaultPrevented || ev.isComposing || ev.repeat) return null;
  const ctrl = !!ev.ctrlKey || !!ev.metaKey;
  const alt = !!ev.altKey;
  const shift = !!ev.shiftKey;
  const key = ev.key;
  const lower = key.length === 1 ? key.toLowerCase() : key;
  const code = ev.code ?? '';

  if (ctrl && !alt) {
    if (shift) return lower === 'z' ? 'redo' : null;
    if (lower === 'z') return 'undo';
    if (lower === 'y') return 'redo';
    return null;
  }

  if (!ctrl && alt) {
    if (shift) return null;
    if (key === 'ArrowLeft' || code === 'ArrowLeft') return 'prev-slot';
    if (key === 'ArrowRight' || code === 'ArrowRight') return 'next-slot';
    // macOS Option+C/V yield "ç"/"√"; fall back to the physical key code.
    if (lower === 'c' || code === 'KeyC') return 'copy-gear';
    if (lower === 'v' || code === 'KeyV') return 'paste-gear';
    return null;
  }

  if (!ctrl && !alt) {
    if (key === '[') return 'prev-slot';
    if (key === ']') return 'next-slot';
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
  { id: 'redo', keys: ['Ctrl/⌘+Shift+Z', 'Ctrl/⌘+Y'], label: 'Redo' },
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
   Trait-slot drag & drop (Sheet roster) — validation-driven, any valid source → any valid target
   ========================================================================== */

export interface TraitSlotRef {
  slotIndex: number;
  kind: TraitSlotKind;
}

export interface TraitSwapIssue {
  id: string;
  message: string;
}

/**
 * Lookups used to resolve trait values ↔ creatures and validate candidate builds.
 * Built from the real data snapshot by `createTraitSwapLookup` (or stubbed in tests).
 */
export interface TraitSwapLookup {
  /** Innate trait id of a creature id (null when unknown). */
  traitOfCreature: (creatureId: string) => string | null;
  /** Creature ids whose innate trait is the given trait id. */
  creaturesWithTrait: (traitId: string) => readonly string[];
  /** True when a trait id exists in the snapshot (used for Artifact Trait Slots). */
  hasTrait?: (traitId: string) => boolean;
  /** Human-readable trait name for notices. */
  traitName?: (traitId: string) => string;
  /** Real build validation errors for a candidate build. */
  validateBuild?: (candidate: Build) => readonly TraitSwapIssue[];
}

export interface TraitSwapResult {
  build: Build;
  changed: boolean;
  /** User-facing message (toast / notice). Empty when the gesture is a no-op. */
  message: string;
  /** True when the drop is not allowed; the message explains why and the build is unchanged. */
  rejected?: boolean;
}

const traitLookupCache = new WeakMap<AppData, { index: DataIndexes; lookup: TraitSwapLookup }>();

/** Build (and cache per data snapshot) the trait swap lookup from the real data + validator. */
export function createTraitSwapLookup(data: AppData, index: DataIndexes): TraitSwapLookup {
  const hit = traitLookupCache.get(data);
  if (hit && hit.index === index) return hit.lookup;
  const traitByCreature = new Map<string, string>();
  for (const [cid, creature] of index.creatureById) traitByCreature.set(cid, creature.traitId);
  const creaturesByTrait = new Map<string, string[]>();
  for (const creature of data.creatures) {
    if (!creature.traitId) continue;
    const arr = creaturesByTrait.get(creature.traitId) ?? [];
    arr.push(creature.id);
    creaturesByTrait.set(creature.traitId, arr);
  }
  const lookup: TraitSwapLookup = {
    traitOfCreature: (creatureId) => traitByCreature.get(creatureId) ?? null,
    creaturesWithTrait: (traitId) => creaturesByTrait.get(traitId) ?? [],
    hasTrait: (traitId) => index.traitById.has(traitId),
    traitName: (traitId) => index.traitById.get(traitId)?.name ?? traitId,
    validateBuild: (candidate) => validateBuild(candidate, data, index)
      .filter((issue) => issue.severity === 'error')
      .map((issue) => ({ id: issue.id, message: issue.message })),
  };
  traitLookupCache.set(data, { index, lookup });
  return lookup;
}

/** Trait id currently shown in a trait slot (null when empty/unavailable). */
export function traitSlotValue(slot: PartySlot, kind: TraitSlotKind, lookup: TraitSwapLookup): string | null {
  if (kind === 'artifact') return slot.artifactTraitId ?? null;
  if (kind === 'innate') return slot.creatureId ? lookup.traitOfCreature(slot.creatureId) : null;
  if (!slot.creatureId || !slot.fusionId || slot.fusionId === slot.creatureId) return null;
  return lookup.traitOfCreature(slot.fusionId);
}

/** Creature carrying a trait slot's value (innate/fused only; artifact slots store the trait id directly). */
export function traitSlotCarrier(slot: PartySlot, kind: TraitSlotKind, lookup: TraitSwapLookup): string | null {
  if (kind === 'innate') return slot.creatureId ?? null;
  if (kind === 'fused') {
    return slot.creatureId && slot.fusionId && slot.fusionId !== slot.creatureId ? slot.fusionId : null;
  }
  void lookup;
  return null;
}

/**
 * Validation-driven trait drop between ANY two trait slots (innate / fused / artifact, same or
 * different party slots):
 * - Occupied valid target → swaps the two trait values one-to-one.
 * - Empty valid target → moves the trait value (clears the source slot role).
 * - Innate/fused slots store a creature carrier for the trait (fusing uses that creature);
 *   artifact slots store the trait id directly.
 * - The candidate build is checked with the real build validator; new blocking errors reject
 *   the drop with a clear notice (Artifact trait tier locks stay allowed for planning, matching
 *   the Artifact trait picker). Warnings (e.g. does-not-stack) are left to Checks/Advisor.
 */
export function swapTraitSlots(build: Build, from: TraitSlotRef, to: TraitSlotRef, lookup: TraitSwapLookup): TraitSwapResult {
  const at = (i: number) => `Slot ${String(i + 1).padStart(2, '0')}`;
  const kindLabel = (k: TraitSlotKind) => (k === 'innate' ? 'innate' : k === 'fused' ? 'fused' : 'artifact');
  const nameOf = (tid: string) => lookup.traitName?.(tid) ?? tid;
  const reject = (message: string): TraitSwapResult => ({ build, changed: false, rejected: true, message });
  const noop: TraitSwapResult = { build, changed: false, message: '' };

  const a = build.party[from.slotIndex];
  const b = build.party[to.slotIndex];
  if (!a || !b) return noop;
  if (from.slotIndex === to.slotIndex && from.kind === to.kind) return noop;
  const fromValue = traitSlotValue(a, from.kind, lookup);
  if (!fromValue) return noop;
  const toValue = traitSlotValue(b, to.kind, lookup);
  if (toValue === fromValue) {
    return { build, changed: false, message: `Both trait slots already hold ${nameOf(fromValue)}.` };
  }
  const sameSlot = from.slotIndex === to.slotIndex;
  const targetOccupied = toValue != null;

  interface RoleWrite {
    slotIndex: number;
    kind: TraitSlotKind;
    value: string | null;
    preferredCarrier: string | null;
  }

  const writes: RoleWrite[] = [
    { slotIndex: to.slotIndex, kind: to.kind, value: fromValue, preferredCarrier: traitSlotCarrier(a, from.kind, lookup) },
    {
      slotIndex: from.slotIndex,
      kind: from.kind,
      value: targetOccupied ? toValue : null,
      preferredCarrier: targetOccupied ? traitSlotCarrier(b, to.kind, lookup) : null,
    },
  ];

  const working = new Map<number, PartySlot>();
  const slotFor = (idx: number): PartySlot => {
    let slot = working.get(idx);
    if (!slot) {
      slot = { ...build.party[idx] };
      working.set(idx, slot);
    }
    return slot;
  };

  // 1) Artifact roles store the trait id directly.
  for (const write of writes) {
    if (write.kind !== 'artifact') continue;
    if (write.value && lookup.hasTrait && !lookup.hasTrait(write.value)) {
      return reject(`That trait is not in this data snapshot, so it can’t go in the ${at(write.slotIndex)} artifact slot.`);
    }
    slotFor(write.slotIndex).artifactTraitId = write.value;
  }

  // 2) Innate/fused roles need a creature carrying the trait; resolve carriers per affected slot.
  const creatureWritesBySlot = new Map<number, RoleWrite[]>();
  for (const write of writes) {
    if (write.kind === 'artifact') continue;
    const arr = creatureWritesBySlot.get(write.slotIndex) ?? [];
    arr.push(write);
    creatureWritesBySlot.set(write.slotIndex, arr);
  }

  for (const [slotIdx, roleWrites] of creatureWritesBySlot) {
    const slot = slotFor(slotIdx);
    const pending = new Map<TraitSlotKind, RoleWrite>(roleWrites.map((w) => [w.kind, w] as const));

    const writeOne = (write: RoleWrite, avoid: string | null): string | null => {
      if (write.value == null) {
        if (write.kind === 'innate') {
          if (slot.fusionId) {
            return `${at(slotIdx)} has a fusion partner — remove or move it before emptying the primary creature.`;
          }
          slot.creatureId = null;
        } else {
          slot.fusionId = null;
        }
        return null;
      }
      const candidates: string[] = [];
      if (write.preferredCarrier) candidates.push(write.preferredCarrier);
      for (const c of lookup.creaturesWithTrait(write.value)) {
        if (!candidates.includes(c)) candidates.push(c);
      }
      let sawCandidate = false;
      for (const cand of candidates) {
        if (lookup.traitOfCreature(cand) !== write.value) continue;
        sawCandidate = true;
        if (avoid && cand === avoid) continue;
        if (write.kind === 'innate') slot.creatureId = cand;
        else slot.fusionId = cand;
        return null;
      }
      if (sawCandidate) {
        return `Can’t place ${nameOf(write.value)} in ${at(slotIdx)} ${kindLabel(write.kind)} — a creature can’t be fused with itself.`;
      }
      return `No creature in this data snapshot has ${nameOf(write.value)} as its innate trait, so it can’t fill the ${at(slotIdx)} ${kindLabel(write.kind)} slot.`;
    };

    if (pending.has('innate') && pending.has('fused')) {
      // Same-slot innate ↔ fused swap: values differ, so their carriers differ. Resolve innate first.
      const innateWrite = pending.get('innate')!;
      const fusedWrite = pending.get('fused')!;
      const errInnate = writeOne(innateWrite, null);
      if (errInnate) return reject(errInnate);
      const errFused = writeOne(fusedWrite, slot.creatureId ?? null);
      if (errFused) return reject(errFused);
    } else if (pending.has('innate')) {
      // Fused role is untouched: avoid the existing fusion partner as the new primary.
      const err = writeOne(pending.get('innate')!, slot.fusionId || null);
      if (err) return reject(err);
    } else if (pending.has('fused')) {
      // Innate role is untouched: avoid the existing primary creature as the new partner.
      const err = writeOne(pending.get('fused')!, slot.creatureId || null);
      if (err) return reject(err);
    }
  }

  const party = build.party.map((slot, i) => working.get(i) ?? slot);
  const candidate: Build = { ...build, party };

  // 3) Real-validation gate: reject any NEW blocking error (except Artifact trait tier locks,
  //    which the picker allows to plan ahead of unlocking).
  if (lookup.validateBuild) {
    const before = new Set(lookup.validateBuild(build).map((e) => `${e.id}|${e.message}`));
    const newErrors = lookup.validateBuild(candidate)
      .filter((e) => !before.has(`${e.id}|${e.message}`))
      .filter((e) => !e.id.endsWith('-artifact-trait-locked'));
    if (newErrors.length > 0) return reject(newErrors[0].message);
  } else {
    // Structural fallback when no validator is supplied (pure unit tests).
    for (const [idx, slot] of working.entries()) {
      if (slot.creatureId && slot.fusionId && slot.creatureId === slot.fusionId) {
        return reject(`${at(idx)}: a creature cannot be fused with itself. Choose a different fusion partner.`);
      }
      if (slot.fusionId && !slot.creatureId) {
        return reject(`${at(idx)}: a fusion partner is selected without a primary creature.`);
      }
    }
  }

  // 4) Notice text.
  let message: string;
  if (from.kind === to.kind) {
    if (from.kind === 'artifact') {
      message = targetOccupied
        ? `Swapped Artifact traits between ${at(from.slotIndex)} and ${at(to.slotIndex)}.`
        : `Moved the Artifact trait to ${at(to.slotIndex)}.`;
    } else if (from.kind === 'innate') {
      message = targetOccupied
        ? `Swapped creatures (class traits) between ${at(from.slotIndex)} and ${at(to.slotIndex)}.`
        : `Moved the creature (innate trait) to ${at(to.slotIndex)}.`;
    } else {
      message = targetOccupied
        ? `Swapped fusion partners between ${at(from.slotIndex)} and ${at(to.slotIndex)}.`
        : `Moved the fusion partner to ${at(to.slotIndex)}.`;
    }
  } else if (targetOccupied && toValue != null) {
    message = sameSlot
      ? `Swapped ${nameOf(fromValue)} (${kindLabel(from.kind)}) with ${nameOf(toValue)} (${kindLabel(to.kind)}) in ${at(from.slotIndex)}.`
      : `Swapped ${nameOf(fromValue)} (${at(from.slotIndex)} ${kindLabel(from.kind)}) with ${nameOf(toValue)} (${at(to.slotIndex)} ${kindLabel(to.kind)}).`;
  } else {
    message = `Moved ${nameOf(fromValue)} from ${at(from.slotIndex)} ${kindLabel(from.kind)} to ${at(to.slotIndex)} ${kindLabel(to.kind)}.`;
  }
  return { build: candidate, changed: true, message };
}

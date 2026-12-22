import type { Build, PartySlot } from '../../lib/types';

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


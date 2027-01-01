/**
 * Keyboard shortcut reference shown in Settings ▸ Shortcuts and the `?` shortcuts overlay.
 * Global rows come from GLOBAL_SHORTCUT_DEFS (the same action ids matchGlobalHotkey returns),
 * Workbench rows come from WORKBENCH_SHORTCUTS, and picker navigation labels come from the
 * shared PICKER_NAV_KEYCAPS map so the reference cannot drift from the handlers.
 */
import { GLOBAL_SHORTCUT_DEFS } from '../../lib/hotkeys';
import { PICKER_ACTION_KEYCAPS, PICKER_NAV_KEYCAPS } from '../../lib/pickerKeys';
import { WORKBENCH_SHORTCUTS } from '../workbench/workbenchHelpers';

export type ShortcutGroupId = 'global' | 'builder' | 'picker' | 'list' | 'codex' | 'replay';

export interface ShortcutRow {
  /** One or more key combos for the action (each rendered as a kbd token group). */
  keys: string[];
  description: string;
}

export interface ShortcutGroup {
  id: ShortcutGroupId;
  label: string;
  hint: string;
  rows: ShortcutRow[];
}

/** Groups shown in the quick `?` overlay (concise; Codex and Replay stay in Settings). */
export const SHORTCUT_OVERLAY_GROUP_IDS: readonly ShortcutGroupId[] = ['global', 'builder', 'picker', 'list'];

export const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
  {
    id: 'global',
    label: 'Global',
    hint: 'Ctrl/⌘ combos work from anywhere except over a dialog; Alt+R and ? are ignored while typing or in a dialog/picker/menu.',
    rows: [
      ...GLOBAL_SHORTCUT_DEFS.map((def) => ({ keys: [...def.keys], description: def.description })),
      { keys: ['Esc'], description: 'Close the open dialog, menu, palette, picker or drawer' },
    ],
  },
  {
    id: 'builder',
    label: 'Workbench',
    hint: 'Sheet workspace when not typing in a field; ignored in dialogs, menus and pickers.',
    rows: [
      ...WORKBENCH_SHORTCUTS.map((s) => ({
        keys: [...s.keys],
        description: s.label,
      })),
      { keys: ['↑', '↓'], description: 'Select the previous / next roster slot' },
      { keys: ['Enter'], description: 'Open the active roster creature in Inspector' },
      { keys: ['←', '→', '↑', '↓'], description: 'Move between category boxes in the 2D grid' },
      { keys: ['Enter'], description: 'Open the selected category box in Inspector' },
      { keys: ['Alt+↑', 'Alt+↓'], description: 'Swap the focused trait with an adjacent slot; reorder a slot from its drag grip' },
      { keys: ['Shift+F10', 'ContextMenu'], description: 'Open the context menu for the focused row, tile or box' },
      { keys: ['↑', '↓', 'Home', 'End'], description: 'Spec & Perks list: select previous / next or first / last specialization' },
      { keys: ['Ctrl/⌘+Enter'], description: 'Spec & Perks: save and continue' },
      { keys: ['Esc'], description: 'Spec & Perks: save valid picks and return to the Sheet' },
    ],
  },
  {
    id: 'picker',
    label: 'Pickers',
    hint: 'Docked creature, trait, spell and gear pickers; the search box stays focused.',
    rows: [
      { keys: [PICKER_NAV_KEYCAPS.ArrowUp, PICKER_NAV_KEYCAPS.ArrowDown], description: 'Move the highlighted row' },
      { keys: [PICKER_NAV_KEYCAPS.Home, PICKER_NAV_KEYCAPS.End], description: 'First / last row (moves the caret while typing in search)' },
      { keys: [PICKER_NAV_KEYCAPS.PageUp, PICKER_NAV_KEYCAPS.PageDown], description: 'Move ten rows' },
      { keys: [PICKER_ACTION_KEYCAPS.choose], description: 'Use the highlighted row' },
      { keys: [PICKER_ACTION_KEYCAPS.useNext], description: 'Use & next — creature, fusion partner, artifact trait, or Relic to the next free slot' },
      { keys: [...PICKER_ACTION_KEYCAPS.menu], description: 'Open the context menu for the highlighted row' },
      { keys: [PICKER_ACTION_KEYCAPS.escape], description: 'Close peek, filters or search first; then close the picker' },
    ],
  },
  {
    id: 'list',
    label: 'Lists',
    hint: 'Home/Builds saved builds, Upgrade targets, and right-click / context menus.',
    rows: [
      { keys: ['↑', '↓'], description: 'Move between saved builds (Builds) or upgrade targets' },
      { keys: ['Enter'], description: 'Open the focused saved build or choose the highlighted target' },
      { keys: ['F2'], description: 'Rename the focused saved build inline' },
      { keys: ['Home', 'End'], description: 'First / last upgrade target' },
      { keys: ['Shift+F10', 'ContextMenu'], description: 'Open the context menu for the focused item' },
      { keys: ['Right-click', 'Long-press'], description: 'Open the context menu for an item (touch: hold ~0.5 s)' },
      { keys: ['←', '→'], description: 'Context menu: close submenu / open submenu' },
      { keys: ['Esc'], description: 'Close the context menu and restore focus' },
    ],
  },
  {
    id: 'codex',
    label: 'Codex',
    hint: 'Browse entries without leaving the keyboard.',
    rows: [
      { keys: ['/'], description: 'Focus the Codex search box' },
      { keys: ['['], description: 'Previous entry in the open detail view' },
      { keys: [']'], description: 'Next entry in the open detail view' },
      { keys: ['←', '→'], description: 'Move between category tabs (tabs focused)' },
      { keys: ['Home', 'End'], description: 'Jump to first / last category tab (tabs focused)' },
    ],
  },
  {
    id: 'replay',
    label: 'Replay',
    hint: 'Active when the Battle Replay panel has focus.',
    rows: [
      { keys: ['←'], description: 'Step to the previous event' },
      { keys: ['→'], description: 'Step to the next event' },
      { keys: ['↑'], description: 'Jump to the previous turn' },
      { keys: ['↓'], description: 'Jump to the next turn' },
      { keys: ['Space'], description: 'Play or pause the replay' },
      { keys: ['Home'], description: 'Restart from the first event' },
    ],
  },
];

/** Groups displayed by the `?` overlay (Global, Workbench, Pickers, Lists). */
export const SHORTCUT_OVERLAY_GROUPS: readonly ShortcutGroup[] = SHORTCUT_OVERLAY_GROUP_IDS
  .map((id) => SHORTCUT_GROUPS.find((g) => g.id === id))
  .filter((g): g is ShortcutGroup => !!g);

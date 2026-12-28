/**
 * Keyboard shortcut cheat-sheet shown in Settings. Workbench rows are derived from the
 * Workbench's own shortcut matcher/table so the reference cannot drift from the handler.
 * The retired shortcuts-help toggle (`?`) is filtered out because the v4 Workbench header
 * no longer opens a help popover.
 */
import { WORKBENCH_SHORTCUTS } from '../workbench/workbenchHelpers';

export type ShortcutGroupId = 'global' | 'builder' | 'codex' | 'replay';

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

export const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
  {
    id: 'global',
    label: 'Global',
    hint: 'Works from anywhere in the app.',
    rows: [
      { keys: ['Ctrl/⌘+K'], description: 'Open or close the command palette' },
      { keys: ['Alt+R'], description: 'Open the Riddle solver' },
      { keys: ['Ctrl/⌘+,'], description: 'Open Settings' },
      { keys: ['Esc'], description: 'Close the open dialog, palette, picker or drawer' },
      { keys: ['↑', '↓'], description: 'Move the highlighted row in pickers and lists' },
      { keys: ['Enter'], description: 'Choose the highlighted picker row' },
    ],
  },
  {
    id: 'builder',
    label: 'Workbench',
    hint: 'Active on the build workspace when not typing in a field.',
    rows: WORKBENCH_SHORTCUTS
      .filter((s) => s.id !== 'toggle-help')
      .map((s) => ({
        keys: [...s.keys],
        description: s.label,
      })),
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

/**
 * Global hotkey guard shared by the shell (App) and the Workbench.
 *
 * - Single-key / Alt shortcuts (Alt+R Riddle, `?` shortcuts overlay, Workbench `[`/`]`, …)
 *   are ignored while typing in inputs/textareas/selects/contenteditable, while a modal is
 *   open, and while the docked picker owns the keyboard.
 * - Ctrl/⌘ combos (Ctrl/⌘+K palette, Ctrl/⌘+, Settings, Ctrl/⌘+Z undo/redo) stay global
 *   across typing and open pickers; an open foundation modal still owns the keyboard.
 */

export interface HotkeyEventLike {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  defaultPrevented?: boolean;
  isComposing?: boolean;
  repeat?: boolean;
}

export type GlobalHotkeyAction = 'palette' | 'settings' | 'riddle' | 'shortcuts';

export interface HotkeyContext {
  /** True when the event target is a text field / select / contenteditable. */
  typing: boolean;
  /** True when a foundation Modal (.modal-layer) is open. */
  modalOpen: boolean;
  /** True when a docked picker is open (.wb-dock-picker). */
  pickerOpen: boolean;
}

export function matchGlobalHotkey(ev: HotkeyEventLike, ctx: HotkeyContext): GlobalHotkeyAction | null {
  if (ev.defaultPrevented || ev.isComposing || ev.repeat) return null;
  const ctrl = !!ev.ctrlKey || !!ev.metaKey;
  const alt = !!ev.altKey;
  const key = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;

  if (ctrl && !alt) {
    if (ctx.modalOpen) return null;
    if (key === 'k') return 'palette';
    if (key === ',') return 'settings';
    return null;
  }
  if (ctrl) return null;

  // Single-key and Alt shortcuts: ignored while typing, inside modals or with the picker open.
  if (ctx.typing || ctx.modalOpen || ctx.pickerOpen) return null;
  if (alt && !ev.shiftKey && key === 'r') return 'riddle';
  if (!alt && ev.key === '?') return 'shortcuts';
  return null;
}

/** Minimal element descriptor accepted by the pure typing guard (unit-testable without a DOM). */
export interface TypingElementLike {
  tagName?: string | null;
  type?: string | null;
  isContentEditable?: boolean;
  contentEditable?: string | null;
}

const NON_TEXT_INPUT_TYPES = new Set([
  'button', 'submit', 'reset', 'checkbox', 'radio', 'file', 'image', 'range', 'color', 'hidden',
]);

/** Pure typing guard: text inputs, textareas, selects and contenteditable hosts own their keys. */
export function isTypingDescriptor(el: TypingElementLike | null | undefined): boolean {
  if (!el) return false;
  const tag = (el.tagName ?? '').toUpperCase();
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const type = (el.type ?? 'text').toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(type);
  }
  if (el.isContentEditable) return true;
  const attr = el.contentEditable;
  return attr === 'true' || attr === '' || attr === 'plaintext-only';
}

/** DOM typing guard used by global key handlers. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  const field = target.closest('input, textarea, select');
  if (field) {
    return isTypingDescriptor({
      tagName: field.tagName,
      type: field instanceof HTMLInputElement ? field.type : null,
      isContentEditable: field instanceof HTMLElement ? field.isContentEditable : false,
    });
  }
  if (target instanceof HTMLElement && target.isContentEditable) return true;
  const editable = target.closest('[contenteditable]');
  if (!editable) return false;
  const attr = editable.getAttribute('contenteditable');
  return attr !== 'false';
}

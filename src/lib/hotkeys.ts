/**
 * Shared keyboard helpers for the whole app: pure matchers/guards, platform modifier
 * labels, and DOM overlay probes so every handler follows the same rules.
 *
 * Rules:
 * - Alt+R, `?`, Workbench single-key/Alt shortcuts are ignored while typing, while a modal
 *   dialog/menu or docked picker owns the keyboard.
 * - Ctrl/⌘ combos (Ctrl/⌘+K palette, Ctrl/⌘+, Settings) stay global across typing, menus and
 *   open pickers; an open modal dialog blocks them (the command palette itself still toggles
 *   closed with Ctrl/⌘+K via `paletteOpen`).
 * - Composition (IME), key repeat and already-prevented events never trigger shortcuts.
 */

export interface HotkeyEventLike {
  key: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  defaultPrevented?: boolean;
  isComposing?: boolean;
  repeat?: boolean;
}

export type GlobalHotkeyAction = 'palette' | 'settings' | 'riddle' | 'shortcuts';

export interface GlobalShortcutDef {
  id: GlobalHotkeyAction;
  /** Keycap tokens rendered in Settings ▸ Shortcuts and the `?` overlay. */
  keys: string[];
  description: string;
}

/** Single source of truth for the global shortcuts shown in the overlay/settings. */
export const GLOBAL_SHORTCUT_DEFS: readonly GlobalShortcutDef[] = [
  { id: 'palette', keys: ['Ctrl/⌘+K'], description: 'Open or close the command palette' },
  { id: 'settings', keys: ['Ctrl/⌘+,'], description: 'Open Settings' },
  { id: 'riddle', keys: ['Alt+R'], description: 'Open the Riddle solver (not while typing or in a dialog/picker)' },
  { id: 'shortcuts', keys: ['?'], description: 'Open the keyboard shortcuts overlay (not while typing or in a dialog/picker)' },
];

export interface HotkeyContext {
  /** True when the event target is a text field / select / contenteditable. */
  typing: boolean;
  /** True when a modal dialog other than the command palette is open. */
  modalOpen: boolean;
  /** True when a docked picker is open (.wb-dock-picker). */
  pickerOpen: boolean;
  /** True when an open menu (context menu or role="menu" popover) owns the keyboard. */
  menuOpen?: boolean;
  /** True when the command palette is open and is the only dialog (Ctrl/⌘+K toggles it). */
  paletteOpen?: boolean;
}

/** Lowercase single-character keys for case-insensitive letter matching. */
export function normalizeShortcutKey(key: string): string {
  return key.length === 1 ? key.toLowerCase() : key;
}

/** True when Ctrl or Meta (⌘) is held. */
export function hasPrimaryModifier(ev: Pick<HotkeyEventLike, 'ctrlKey' | 'metaKey'>): boolean {
  return !!ev.ctrlKey || !!ev.metaKey;
}

/** True when none of Ctrl/Meta/Alt is held (Shift is allowed: needed for `?`). */
export function isUnmodifiedKeyEvent(ev: Pick<HotkeyEventLike, 'ctrlKey' | 'metaKey' | 'altKey'>): boolean {
  return !ev.ctrlKey && !ev.metaKey && !ev.altKey;
}

export function matchGlobalHotkey(ev: HotkeyEventLike, ctx: HotkeyContext): GlobalHotkeyAction | null {
  if (ev.defaultPrevented || ev.isComposing || ev.repeat) return null;
  const ctrl = hasPrimaryModifier(ev);
  const alt = !!ev.altKey;
  const shift = !!ev.shiftKey;
  const key = normalizeShortcutKey(ev.key);

  if (ctrl) {
    // AltGr on Windows reports Ctrl+Alt; never treat it as Ctrl or Alt.
    if (alt) return null;
    if (ctx.modalOpen && !ctx.paletteOpen) return null;
    if (shift) return null;
    if (key === 'k') return 'palette';
    if (key === ',') return 'settings';
    return null;
  }

  // Single-key and Alt shortcuts: ignored while typing, in modals/menus or with the picker open.
  if (ctx.typing || ctx.modalOpen || ctx.pickerOpen || ctx.menuOpen || ctx.paletteOpen) return null;
  if (alt) {
    if (shift) return null;
    // macOS Option+R produces key "®"; fall back to the physical key code.
    if (key === 'r' || ev.code === 'KeyR') return 'riddle';
    return null;
  }
  if (ev.key === '?') return 'shortcuts';
  return null;
}

/* ==========================================================================
   Platform modifier labels
   ========================================================================== */

export type ModKeyLabel = '⌘' | 'Ctrl';

export function detectModKey(platform = '', userAgent = ''): ModKeyLabel {
  const haystack = `${platform} ${userAgent}`;
  return /Mac|iPhone|iPad|iPod/i.test(haystack) ? '⌘' : 'Ctrl';
}

/** Replace the 'Mod' shortcut token with the OS-aware modifier label. */
export function formatShortcut(parts: readonly string[], modLabel: string): string[] {
  return parts.map((part) => (part === 'Mod' ? modLabel : part));
}

/* ==========================================================================
   Shared event guards (native and React synthetic keyboard events)
   ========================================================================== */

export interface KeyGuardEvent {
  key: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  defaultPrevented?: boolean;
  isComposing?: boolean;
  repeat?: boolean;
  nativeEvent?: {
    defaultPrevented?: boolean;
    isComposing?: boolean;
    repeat?: boolean;
  };
}

export function isComposingKey(ev: KeyGuardEvent): boolean {
  return !!(ev.isComposing || ev.nativeEvent?.isComposing);
}

/**
 * Plain Escape (no IME composition, not a key repeat, not already handled).
 * Used by dialogs, popovers, pickers and fenced previews so Esc only closes the topmost layer.
 */
export function isEscapeKeyEvent(ev: KeyGuardEvent): boolean {
  if (ev.key !== 'Escape') return false;
  if (ev.defaultPrevented || ev.nativeEvent?.defaultPrevented) return false;
  if (ev.repeat || ev.nativeEvent?.repeat) return false;
  if (isComposingKey(ev)) return false;
  return true;
}

/** Shift+F10 / ContextMenu key (no command modifiers, no repeat). */
export function isContextMenuKey(ev: KeyGuardEvent): boolean {
  if (ev.ctrlKey || ev.metaKey || ev.altKey) return false;
  if (ev.repeat || ev.defaultPrevented || isComposingKey(ev)) return false;
  if (ev.key === 'ContextMenu' || ev.code === 'ContextMenu') return true;
  return !!ev.shiftKey && (ev.key === 'F10' || ev.code === 'F10');
}

/* ==========================================================================
   Typing target guards
   ========================================================================== */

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

/* ==========================================================================
   DOM overlay probes (shared by App, Workbench, Modals, Pickers, Codex, lists)
   ========================================================================== */

function resolveDoc(doc?: Document | null): Document | null {
  if (doc) return doc;
  return typeof document !== 'undefined' ? document : null;
}

function isVisibleOverlayElement(el: Element): boolean {
  if (!el || typeof el.getClientRects !== 'function' || typeof el.closest !== 'function') return false;
  if (el.closest('.is-closing')) return false;
  // Closed <details> content (e.g. the collapsed mobile tabs menu) still reports layout boxes in
  // Chromium, so a hidden menu inside it must never count as open.
  if (el.closest('details:not([open])')) return false;
  // Render-tree check: excludes display:none / content-visibility:hidden subtrees and (with
  // visibilityProperty) visibility:hidden overlays while still accepting positioned portals.
  const probe = el as Element & { checkVisibility?: (options?: { visibilityProperty?: boolean }) => boolean };
  if (typeof probe.checkVisibility === 'function') {
    if (!probe.checkVisibility({ visibilityProperty: true })) return false;
  } else if (typeof getComputedStyle === 'function') {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return false;
  }
  return el.getClientRects().length > 0;
}

/** Open modal dialogs in DOM order (last one is the topmost layer). */
export function getOpenModalDialogs(doc?: Document | null): HTMLElement[] {
  const d = resolveDoc(doc);
  if (!d) return [];
  return Array.from(d.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]'))
    .filter((el) => isVisibleOverlayElement(el));
}

export function getTopmostModalDialog(doc?: Document | null): HTMLElement | null {
  const list = getOpenModalDialogs(doc);
  return list.length > 0 ? list[list.length - 1] : null;
}

export function isTopmostModalDialog(el: Element | null, doc?: Document | null): boolean {
  if (!el) return false;
  return getTopmostModalDialog(doc) === el;
}

export function isPaletteDialog(el: Element | null): boolean {
  return !!el && el.classList.contains('cmdk-panel');
}

/** True when any modal dialog (optionally ignoring the command palette) is open. */
export function hasOpenModalDialog(opts: { excludePalette?: boolean; doc?: Document | null } = {}): boolean {
  const list = getOpenModalDialogs(opts.doc);
  if (!opts.excludePalette) return list.length > 0;
  return list.some((el) => !isPaletteDialog(el));
}

/** True when a context menu or role="menu" popover is open. */
export function hasOpenMenu(doc?: Document | null): boolean {
  const d = resolveDoc(doc);
  if (!d) return false;
  return Array.from(d.querySelectorAll<HTMLElement>('[role="menu"]'))
    .some((el) => isVisibleOverlayElement(el));
}

/** True when the shared ContextMenu (portal) is open. */
export function hasOpenContextMenu(doc?: Document | null): boolean {
  const d = resolveDoc(doc);
  if (!d) return false;
  return Array.from(d.querySelectorAll<HTMLElement>('.ctx-menu'))
    .some((el) => isVisibleOverlayElement(el));
}

/** True when a docked Workbench picker is open. */
export function hasOpenPicker(doc?: Document | null): boolean {
  const d = resolveDoc(doc);
  if (!d) return false;
  return Array.from(d.querySelectorAll<HTMLElement>('.wb-dock-picker'))
    .some((el) => isVisibleOverlayElement(el));
}

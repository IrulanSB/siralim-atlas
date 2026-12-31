import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  contextMenuEdgeIndex,
  contextMenuFirstIndex,
  contextMenuNextIndex,
  type ContextMenuEntry,
  type ContextMenuSeparator,
  type ContextMenuItem,
  type ContextMenuSubmenu,
} from '../lib/contextMenu';
import { isContextMenuKey } from '../lib/hotkeys';
import './contextMenu.css';

export type {
  ContextMenuEntry, ContextMenuItem, ContextMenuSeparator, ContextMenuSubmenu,
} from '../lib/contextMenu';
export { menuItem, menuSeparator, menuSubmenu } from '../lib/contextMenu';

/* ==========================================================================
   ContextMenu — shared game-style right-click / keyboard context menu.

   - Portal to <body>, fixed, measured + clamped inside the viewport (8px margin).
   - role="menu" / role="menuitem" / role="separator"; disabled items stay focusable
     by pointer but are skipped by keyboard navigation.
   - Submenus open with ArrowRight / Enter / click, close with ArrowLeft / Esc.
   - Keyboard: ArrowUp/Down skip disabled, Home/End, Enter/Space run, Esc closes and
     restores focus to the opener, Tab closes, click-outside / scroll / resize close.
   - Trigger helper `useContextMenuTrigger`: mouse right-click, Shift+F10 / ContextMenu
     key on the focused element, and ~500 ms touch long-press (suppresses the click).
   ========================================================================== */

export interface ContextMenuState {
  x: number;
  y: number;
  items: ContextMenuEntry[];
  label?: string;
  restoreFocus?: HTMLElement | null;
  /** Monotonic id so reopening at the same spot remounts the panel cleanly. */
  seq: number;
}

export interface UseContextMenuApi {
  state: ContextMenuState | null;
  openAt: (x: number, y: number, items: ContextMenuEntry[], opts?: { label?: string; restoreFocus?: HTMLElement | null }) => void;
  openFor: (anchor: HTMLElement, items: ContextMenuEntry[], opts?: { label?: string; restoreFocus?: HTMLElement | null }) => void;
  close: (opts?: { restoreFocus?: boolean }) => void;
  menu: ReactNode;
}

const VIEWPORT_PAD = 8;

function clampToViewport(x: number, y: number, width: number, height: number): { left: number; top: number } {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const left = Math.max(VIEWPORT_PAD, Math.min(Math.max(VIEWPORT_PAD, vw - width - VIEWPORT_PAD), x));
  const top = Math.max(VIEWPORT_PAD, Math.min(Math.max(VIEWPORT_PAD, vh - height - VIEWPORT_PAD), y));
  return { left, top };
}

export function useContextMenu(): UseContextMenuApi {
  const [state, setState] = useState<ContextMenuState | null>(null);
  const stateRef = useRef<ContextMenuState | null>(null);
  stateRef.current = state;
  const seqRef = useRef(0);

  const openAt = useCallback((
    x: number,
    y: number,
    items: ContextMenuEntry[],
    opts: { label?: string; restoreFocus?: HTMLElement | null } = {},
  ) => {
    if (items.length === 0) return;
    seqRef.current += 1;
    const active = typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    const next: ContextMenuState = {
      x,
      y,
      items,
      label: opts.label,
      restoreFocus: opts.restoreFocus !== undefined ? opts.restoreFocus : active,
      seq: seqRef.current,
    };
    stateRef.current = next;
    setState(next);
  }, []);

  const openFor = useCallback((
    anchor: HTMLElement,
    items: ContextMenuEntry[],
    opts: { label?: string; restoreFocus?: HTMLElement | null } = {},
  ) => {
    const rect = anchor.getBoundingClientRect();
    const active = document.activeElement instanceof HTMLElement && anchor.contains(document.activeElement)
      ? document.activeElement
      : anchor;
    openAt(rect.left, rect.bottom + 2, items, {
      ...opts,
      restoreFocus: opts.restoreFocus !== undefined ? opts.restoreFocus : active,
    });
  }, [openAt]);

  const close = useCallback((opts?: { restoreFocus?: boolean }) => {
    const cur = stateRef.current;
    stateRef.current = null;
    setState(null);
    if (opts?.restoreFocus === false) return;
    const target = cur?.restoreFocus;
    if (target && target.isConnected) target.focus({ preventScroll: true });
  }, []);

  return useMemo<UseContextMenuApi>(() => ({
    state,
    openAt,
    openFor,
    close,
    menu: <ContextMenu state={state} onClose={close} />,
  }), [state, openAt, openFor, close]);
}

interface ContextMenuPanelProps {
  state: ContextMenuState;
  onClose: (opts?: { restoreFocus?: boolean }) => void;
}

function renderIcon(icon: unknown): ReactNode {
  if (icon == null) return null;
  return <span className="ctx-menu-ico" aria-hidden="true">{icon as ReactNode}</span>;
}

function ContextMenuPanel({ state, onClose }: ContextMenuPanelProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const submenuRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: state.x, top: state.y });
  const [submenu, setSubmenu] = useState<{ id: string; anchor: { left: number; right: number; top: number; bottom: number } } | null>(null);
  const [subPos, setSubPos] = useState<{ left: number; top: number } | null>(null);
  const pendingSubFocusRef = useRef(false);

  const submenuEntry: ContextMenuSubmenu | null = submenu
    ? (state.items.find((e): e is ContextMenuSubmenu => e.kind === 'submenu' && e.id === submenu.id) ?? null)
    : null;
  const parentIndex = submenu ? state.items.findIndex((e) => e.kind === 'submenu' && e.id === submenu.id) : -1;

  const focusItem = useCallback((level: number, index: number) => {
    const el = rootRef.current?.querySelector<HTMLElement>(`[data-menu-level="${level}"][data-menu-index="${index}"]`);
    el?.focus({ preventScroll: true });
  }, []);

  // Clamp the main menu inside the viewport before paint.
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const next = clampToViewport(state.x, state.y, rect.width, rect.height);
    setPos((prev) => (prev.left === next.left && prev.top === next.top ? prev : next));
  }, [state.seq, state.x, state.y]);

  // Focus the first enabled item when the menu opens.
  useEffect(() => {
    const first = contextMenuFirstIndex(state.items);
    if (first >= 0) focusItem(0, first);
    else rootRef.current?.focus({ preventScroll: true });
  }, [state.seq, state.items, focusItem]);

  // Position + clamp the open submenu; focus its first item when opened from the keyboard.
  useLayoutEffect(() => {
    if (!submenu || !submenuRef.current) {
      setSubPos(null);
      return;
    }
    const rect = submenuRef.current.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = submenu.anchor.right + 2;
    if (left + rect.width > vw - VIEWPORT_PAD) left = submenu.anchor.left - rect.width - 2;
    left = Math.max(VIEWPORT_PAD, Math.min(vw - rect.width - VIEWPORT_PAD, left));
    let top = submenu.anchor.top - 4;
    if (top + rect.height > vh - VIEWPORT_PAD) top = vh - rect.height - VIEWPORT_PAD;
    top = Math.max(VIEWPORT_PAD, top);
    setSubPos((prev) => (prev && prev.left === left && prev.top === top ? prev : { left, top }));
    if (pendingSubFocusRef.current && submenuEntry) {
      pendingSubFocusRef.current = false;
      const first = contextMenuFirstIndex(submenuEntry.items);
      if (first >= 0) focusItem(1, first);
    }
  }, [submenu, submenuEntry, focusItem]);

  // Click outside / scroll / resize close the menu without stealing focus.
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && e.target instanceof Node && rootRef.current.contains(e.target)) return;
      onCloseRef.current({ restoreFocus: false });
    };
    const onScrollOrResize = () => onCloseRef.current({ restoreFocus: false });
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, []);

  const openSubmenu = useCallback((id: string, anchorEl: HTMLElement, focusFirst: boolean) => {
    const rect = anchorEl.getBoundingClientRect();
    pendingSubFocusRef.current = focusFirst;
    setSubmenu((prev) => {
      // Always return a fresh object: a hover-opened submenu that is then clicked must
      // re-run the layout effect so keyboard focus moves into its first enabled item.
      if (prev && prev.id === id) return { ...prev, anchor: prev.anchor };
      return {
        id,
        anchor: { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom },
      };
    });
  }, []);

  const closeSubmenu = useCallback((restoreToParent: boolean) => {
    setSubmenu(null);
    setSubPos(null);
    pendingSubFocusRef.current = false;
    if (restoreToParent && parentIndex >= 0) focusItem(0, parentIndex);
  }, [focusItem, parentIndex]);

  const runItem = useCallback((entry: ContextMenuItem) => {
    if (entry.disabled) return;
    onClose();
    entry.onSelect();
  }, [onClose]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.defaultPrevented || e.nativeEvent.isComposing) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.repeat && (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape')) return;
    const activeEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const inMenu = !!activeEl && !!rootRef.current && rootRef.current.contains(activeEl);
    const level = inMenu && activeEl?.dataset.menuLevel === '1' ? 1 : 0;
    const idx = inMenu && activeEl?.dataset.menuIndex != null ? Number(activeEl.dataset.menuIndex) : -1;
    const entries: readonly ContextMenuEntry[] = level === 1 && submenuEntry ? submenuEntry.items : state.items;
    const entry = idx >= 0 && idx < entries.length ? entries[idx] : null;

    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      const next = contextMenuNextIndex(entries, idx, e.key === 'ArrowDown' ? 1 : -1);
      if (next >= 0) focusItem(level, next);
      return;
    }
    if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      e.stopPropagation();
      const next = contextMenuEdgeIndex(entries, e.key === 'Home' ? 'first' : 'last');
      if (next >= 0) focusItem(level, next);
      return;
    }
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      e.stopPropagation();
      if (level === 0 && entry && entry.kind === 'submenu' && !entry.disabled && activeEl) {
        openSubmenu(entry.id, activeEl, true);
      }
      return;
    }
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      e.stopPropagation();
      if (level === 1) closeSubmenu(true);
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      if (!entry) return;
      if (entry.kind === 'submenu') {
        if (!entry.disabled && activeEl) openSubmenu(entry.id, activeEl, true);
      } else if (entry.kind === 'item') {
        runItem(entry);
      }
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (submenu) {
        closeSubmenu(true);
      } else {
        onClose();
      }
      return;
    }
    if (e.key === 'Tab') {
      e.stopPropagation();
      onClose();
    }
  };

  const renderEntry = (entry: ContextMenuEntry, index: number, level: 0 | 1) => {
    if (entry.kind === 'separator') {
      return <div key={entry.id ?? `sep-${index}`} className="ctx-menu-sep" role="separator" />;
    }
    if (entry.kind === 'submenu') {
      const expanded = level === 0 && submenu?.id === entry.id;
      return (
        <button
          key={entry.id}
          type="button"
          role="menuitem"
          aria-haspopup="menu"
          aria-expanded={expanded}
          aria-disabled={entry.disabled || undefined}
          tabIndex={-1}
          data-menu-level={level}
          data-menu-index={index}
          data-menu-id={entry.id}
          className={`ctx-menu-item ctx-menu-parent${entry.disabled ? ' is-disabled' : ''}${expanded ? ' is-open' : ''}`}
          onMouseEnter={(e) => {
            if (entry.disabled || level !== 0) return;
            openSubmenu(entry.id, e.currentTarget, false);
          }}
          onClick={(e) => {
            e.stopPropagation();
            if (entry.disabled || level !== 0) return;
            openSubmenu(entry.id, e.currentTarget, true);
          }}
        >
          {renderIcon(entry.icon)}
          <span className="ctx-menu-label">{entry.label}</span>
          <span className="ctx-menu-chevron" aria-hidden="true">›</span>
        </button>
      );
    }
    return (
      <button
        key={entry.id}
        type="button"
        role="menuitem"
        aria-disabled={entry.disabled || undefined}
        tabIndex={-1}
        data-menu-level={level}
        data-menu-index={index}
        data-menu-id={entry.id}
        className={`ctx-menu-item${entry.disabled ? ' is-disabled' : ''}${entry.danger ? ' is-danger' : ''}`}
        onMouseEnter={() => {
          if (level === 0 && submenu) closeSubmenu(false);
        }}
        onClick={(e) => {
          e.stopPropagation();
          runItem(entry);
        }}
      >
        {renderIcon(entry.icon)}
        <span className="ctx-menu-label">{entry.label}</span>
        {entry.shortcut ? <span className="ctx-menu-shortcut">{entry.shortcut}</span> : null}
      </button>
    );
  };

  return (
    <div
      ref={rootRef}
      className="ctx-menu"
      role="menu"
      aria-label={state.label ?? 'Context menu'}
      tabIndex={-1}
      style={{ left: pos.left, top: pos.top }}
      onKeyDown={onKeyDown}
      onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }}
    >
      {state.items.map((entry, index) => renderEntry(entry, index, 0))}
      {submenu && submenuEntry ? (
        <div
          ref={submenuRef}
          className="ctx-menu ctx-menu-sub"
          role="menu"
          aria-label={submenuEntry.label}
          // Position from the anchor immediately (clamped in the layout effect before paint):
          // a visibility:hidden first render cannot receive focus, so fast hover+click submenus
          // would otherwise leave keyboard focus on the parent item.
          style={subPos ?? { left: submenu.anchor.right + 2, top: submenu.anchor.top - 4 }}
        >
          {submenuEntry.items.map((entry, index) => renderEntry(entry, index, 1))}
        </div>
      ) : null}
    </div>
  );
}

export function ContextMenu({
  state,
  onClose,
}: {
  state: ContextMenuState | null;
  onClose: (opts?: { restoreFocus?: boolean }) => void;
}) {
  if (!state) return null;
  if (typeof document === 'undefined') return null;
  return createPortal(<ContextMenuPanel key={state.seq} state={state} onClose={onClose} />, document.body);
}

// ---------------------------------------------------------------------------
// Trigger helper: right-click, Shift+F10 / ContextMenu key, touch long-press
// ---------------------------------------------------------------------------

export interface ContextMenuTriggerOptions {
  disabled?: boolean;
  /** Touch long-press duration in ms (default 500). */
  longPressMs?: number;
}

export interface ContextMenuTriggerHandlers {
  onContextMenu: (e: React.MouseEvent<HTMLElement>) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => void;
  onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
  onClickCapture: (e: React.MouseEvent<HTMLElement>) => void;
}

interface LongPressState {
  timer: number;
  onMove: (ev: PointerEvent) => void;
  onUp: () => void;
}

export function useContextMenuTrigger(
  api: Pick<UseContextMenuApi, 'openAt'>,
  getItems: () => ContextMenuEntry[] | null | undefined,
  opts: ContextMenuTriggerOptions = {},
): ContextMenuTriggerHandlers {
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const getItemsRef = useRef(getItems);
  getItemsRef.current = getItems;
  const apiRef = useRef(api);
  apiRef.current = api;
  const longPressRef = useRef<LongPressState | null>(null);
  const suppressClickRef = useRef(false);
  const lastOpenRef = useRef(0);

  const clearLongPress = useCallback(() => {
    const lp = longPressRef.current;
    if (!lp) return;
    window.clearTimeout(lp.timer);
    window.removeEventListener('pointermove', lp.onMove, true);
    window.removeEventListener('pointerup', lp.onUp, true);
    window.removeEventListener('pointercancel', lp.onUp, true);
    longPressRef.current = null;
  }, []);

  useEffect(() => () => clearLongPress(), [clearLongPress]);

  const onContextMenu = useCallback((e: React.MouseEvent<HTMLElement>) => {
    if (optsRef.current.disabled) return;
    const items = getItemsRef.current();
    if (!items || items.length === 0) return;
    e.preventDefault();
    e.stopPropagation();
    const now = Date.now();
    if (now - lastOpenRef.current < 120) return;
    lastOpenRef.current = now;
    clearLongPress();
    const native = e.nativeEvent as MouseEvent & { pointerType?: string };
    const fromTouch = native.pointerType === 'touch';
    if (fromTouch) {
      suppressClickRef.current = true;
      window.setTimeout(() => { suppressClickRef.current = false; }, 900);
    }
    const hasCoords = e.clientX !== 0 || e.clientY !== 0;
    if (hasCoords && (e.button === 2 || fromTouch)) {
      apiRef.current.openAt(e.clientX, e.clientY, items, {
        restoreFocus: document.activeElement instanceof HTMLElement ? document.activeElement : e.currentTarget,
      });
      return;
    }
    // Keyboard-triggered contextmenu (or 0,0 coordinates): anchor to the focused element.
    const target = e.target instanceof HTMLElement && e.currentTarget.contains(e.target) ? e.target : e.currentTarget;
    const anchor = document.activeElement instanceof HTMLElement && e.currentTarget.contains(document.activeElement)
      ? document.activeElement
      : target;
    const rect = anchor.getBoundingClientRect();
    apiRef.current.openAt(rect.left, rect.bottom + 2, items, { restoreFocus: anchor });
  }, [clearLongPress]);

  const onKeyDown = useCallback((e: React.KeyboardEvent<HTMLElement>) => {
    if (optsRef.current.disabled || e.defaultPrevented || e.nativeEvent.isComposing) return;
    if (!isContextMenuKey(e)) return;
    const items = getItemsRef.current();
    if (!items || items.length === 0) return;
    e.preventDefault();
    e.stopPropagation();
    lastOpenRef.current = Date.now();
    clearLongPress();
    const inside = document.activeElement instanceof HTMLElement && e.currentTarget.contains(document.activeElement)
      ? document.activeElement
      : e.currentTarget;
    const rect = inside.getBoundingClientRect();
    apiRef.current.openAt(rect.left, rect.bottom + 2, items, { restoreFocus: inside });
  }, [clearLongPress]);

  const onPointerDown = useCallback((e: React.PointerEvent<HTMLElement>) => {
    const o = optsRef.current;
    if (o.disabled || e.pointerType === 'mouse' || e.button > 0) return;
    clearLongPress();
    const startX = e.clientX;
    const startY = e.clientY;
    const ms = o.longPressMs ?? 500;
    const onMove = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 12) clearLongPress();
    };
    const onUp = () => clearLongPress();
    const timer = window.setTimeout(() => {
      clearLongPress();
      const items = getItemsRef.current();
      if (!items || items.length === 0) return;
      suppressClickRef.current = true;
      lastOpenRef.current = Date.now();
      apiRef.current.openAt(startX, startY, items, {
        restoreFocus: document.activeElement instanceof HTMLElement ? document.activeElement : null,
      });
      window.setTimeout(() => { suppressClickRef.current = false; }, 900);
    }, ms);
    longPressRef.current = { timer, onMove, onUp };
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onUp, true);
  }, [clearLongPress]);

  const onClickCapture = useCallback((e: React.MouseEvent<HTMLElement>) => {
    if (!suppressClickRef.current) return;
    suppressClickRef.current = false;
    e.preventDefault();
    e.stopPropagation();
  }, []);

  return { onContextMenu, onKeyDown, onPointerDown, onClickCapture };
}

// ---------------------------------------------------------------------------
// Container-level delegation (memo-friendly regions: box grid, etc.)
// ---------------------------------------------------------------------------

export interface ContextMenuDelegateTarget {
  items: ContextMenuEntry[];
  label?: string;
  /** Element the menu anchors to for keyboard invocation and focus restoration. */
  anchor?: HTMLElement | null;
}

export interface ContextMenuDelegationHandlers {
  onContextMenu: (e: React.MouseEvent<HTMLElement>) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => void;
  onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
  onClickCapture: (e: React.MouseEvent<HTMLElement>) => void;
}

/**
 * Attach context-menu triggers to a container and resolve the concrete target element
 * (e.g. `.wb-box`) on demand. Supports right-click, Shift+F10 / ContextMenu key,
 * and touch long-press with click suppression; returns null from `resolve` to ignore.
 */
export function useContextMenuDelegation(
  api: Pick<UseContextMenuApi, 'openAt'>,
  resolve: (target: HTMLElement, container: HTMLElement) => ContextMenuDelegateTarget | null,
  opts: { longPressMs?: number } = {},
): ContextMenuDelegationHandlers {
  const apiRef = useRef(api);
  apiRef.current = api;
  const resolveRef = useRef(resolve);
  resolveRef.current = resolve;
  const longPressRef = useRef<LongPressState | null>(null);
  const suppressClickRef = useRef(false);
  const lastOpenRef = useRef(0);

  const clearLongPress = useCallback(() => {
    const lp = longPressRef.current;
    if (!lp) return;
    window.clearTimeout(lp.timer);
    window.removeEventListener('pointermove', lp.onMove, true);
    window.removeEventListener('pointerup', lp.onUp, true);
    window.removeEventListener('pointercancel', lp.onUp, true);
    longPressRef.current = null;
  }, []);
  useEffect(() => () => clearLongPress(), [clearLongPress]);

  const onContextMenu = useCallback((e: React.MouseEvent<HTMLElement>) => {
    const target = e.target instanceof HTMLElement ? e.target : null;
    if (!target) return;
    const hit = resolveRef.current(target, e.currentTarget);
    if (!hit || hit.items.length === 0) return;
    e.preventDefault();
    e.stopPropagation();
    const now = Date.now();
    if (now - lastOpenRef.current < 120) return;
    lastOpenRef.current = now;
    clearLongPress();
    const native = e.nativeEvent as MouseEvent & { pointerType?: string };
    const fromTouch = native.pointerType === 'touch';
    if (fromTouch) {
      suppressClickRef.current = true;
      window.setTimeout(() => { suppressClickRef.current = false; }, 900);
    }
    const anchor = hit.anchor ?? target;
    const hasCoords = e.clientX !== 0 || e.clientY !== 0;
    if (hasCoords && (e.button === 2 || fromTouch)) {
      apiRef.current.openAt(e.clientX, e.clientY, hit.items, {
        label: hit.label,
        restoreFocus: document.activeElement instanceof HTMLElement ? document.activeElement : anchor,
      });
      return;
    }
    const rect = anchor.getBoundingClientRect();
    apiRef.current.openAt(rect.left, rect.bottom + 2, hit.items, { label: hit.label, restoreFocus: anchor });
  }, [clearLongPress]);

  const onKeyDown = useCallback((e: React.KeyboardEvent<HTMLElement>) => {
    if (e.defaultPrevented || e.nativeEvent.isComposing) return;
    if (!isContextMenuKey(e)) return;
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const target = active && e.currentTarget.contains(active) ? active : (e.target instanceof HTMLElement ? e.target : null);
    if (!target) return;
    const hit = resolveRef.current(target, e.currentTarget);
    if (!hit || hit.items.length === 0) return;
    e.preventDefault();
    e.stopPropagation();
    lastOpenRef.current = Date.now();
    clearLongPress();
    const anchor = hit.anchor ?? target;
    const rect = anchor.getBoundingClientRect();
    apiRef.current.openAt(rect.left, rect.bottom + 2, hit.items, { label: hit.label, restoreFocus: anchor });
  }, [clearLongPress]);

  const onPointerDown = useCallback((e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'mouse' || e.button > 0) return;
    const target = e.target instanceof HTMLElement ? e.target : null;
    if (!target) return;
    const hit = resolveRef.current(target, e.currentTarget);
    if (!hit || hit.items.length === 0) return;
    clearLongPress();
    const startX = e.clientX;
    const startY = e.clientY;
    const onMove = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 12) clearLongPress();
    };
    const onUp = () => clearLongPress();
    const timer = window.setTimeout(() => {
      clearLongPress();
      const nowHit = resolveRef.current(target, e.currentTarget);
      if (!nowHit || nowHit.items.length === 0) return;
      suppressClickRef.current = true;
      lastOpenRef.current = Date.now();
      apiRef.current.openAt(startX, startY, nowHit.items, {
        label: nowHit.label,
        restoreFocus: document.activeElement instanceof HTMLElement ? document.activeElement : nowHit.anchor ?? target,
      });
      window.setTimeout(() => { suppressClickRef.current = false; }, 900);
    }, opts.longPressMs ?? 500);
    longPressRef.current = { timer, onMove, onUp };
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onUp, true);
  }, [clearLongPress, opts.longPressMs]);

  const onClickCapture = useCallback((e: React.MouseEvent<HTMLElement>) => {
    if (!suppressClickRef.current) return;
    suppressClickRef.current = false;
    e.preventDefault();
    e.stopPropagation();
  }, []);

  return { onContextMenu, onKeyDown, onPointerDown, onClickCapture };
}

import React, {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { Info } from 'lucide-react';
import './glossary.css';

/* ==========================================================================
   InfoTip — the single accessible tooltip/popover primitive for Siralim Atlas.

   Usage contract for feature agents
   ---------------------------------
   Import: import { InfoTip } from '../components/InfoTip';
           (also re-exported from components/obsidian.tsx and components/ui.tsx)

   <InfoTip content="Explains the metric in 1–2 plain sentences." label="What is Consistency?" />
   <InfoTip content={<p>Rich help with a <a href="#/settings">Settings</a> link.</p>}
            variant="dialog" title="Source labels" label="About source labels" />

   Inline text / chips (no icon chrome; trigger is still a real button):
   <InfoTip plain label="Full trait text" content={trait.text}>
     <span className="dp-preview-trait-text">…clamped text…</span>
   </InfoTip>

   Props
   - content (required): tooltip/popover body. Keep it 1–2 short plain sentences.
   - label: accessible name for the trigger button when using the default
     info icon (and optional override for custom triggers). Default "More info".
   - children: optional custom trigger content (replaces the default icon).
   - placement: preferred side 'top' | 'bottom' | 'left' | 'right' (default 'top').
     Automatically flips to the opposite side and clamps inside the viewport.
   - variant: 'tooltip' (default; plain informational text, hover/focus/tap) or
     'dialog' (click/focus-pinned popover for rich/interactive content).
   - title: optional heading for the dialog variant.
   - plain: render the trigger without chrome so text/chips look untouched
     (use this to wrap truncated text or read-only labels; never nest inside a
     <button> or <a> — trigger is a real button).
   - triggerClassName: extra class on the trigger button.
   - hoverOpen: open on pointer hover (default true for tooltip, false for dialog).
     Every hover-open popup (tooltip and dialog) bridges the gap to the popup:
     the pointer can travel slowly from trigger to popup, hover over the popup
     indefinitely and click its links; moving away from both closes after a
     short grace. Nested InfoTips inside a popup portal into that popup so
     nested tooltips/links never dismiss their parent.
   - focusOpen: open on keyboard focus (default true; keep true for tooltips).
   - open / defaultOpen / onOpenChange: optional controlled or initial state.
   - maxWidth: preferred popup width in px (still clamped to the viewport).
   - disabled, id, className, contentClassName, gap, padding.

   Rich rows & links (exported helpers, styled in components/glossary.css):
   - <InfoTipRow label="Slot" tone="mechanic">Trait Slot</InfoTipRow>
   - <InfoTipActions><a href="#/codex?entry=…">Open in Codex →</a></InfoTipActions>
   - Keyword/cost triggers: use <GlossaryTerm term="…">text</GlossaryTerm> or
     <GlossaryText text="…" /> from components/GlossaryText.

   Behavior & a11y
   - Opens on pointer hover (mouse/pen), keyboard focus, and tap/click.
   - Esc closes and returns focus to the trigger when focus was inside.
   - Pointer-down outside closes; focus leaving closes unless click-pinned.
   - Trigger is a real <button> with aria-label, aria-expanded,
     aria-controls and aria-describedby pointing at the open popup.
   - Popup role is 'tooltip' for plain content or 'dialog' for interactive
     content; tooltip content must not contain focusable/interactive nodes.
   - Rendering only uses flat surfaces/tokens from obsidian.css; motion is
     micro (120ms) and disabled under prefers-reduced-motion.
   - Portals to <body>, position: fixed, measured + clamped (8px safe margin,
     visualViewport aware), repositions on scroll/resize/ResizeObserver, and
     caps height to the visible viewport so it never runs out of bounds.
   ========================================================================== */

export type InfoTipPlacement = 'top' | 'bottom' | 'left' | 'right';
export type InfoTipVariant = 'tooltip' | 'dialog';

/** Hover opens by default for plain tooltips and only when opted-in for dialogs. */
export function infoTipAllowsHover(variant: InfoTipVariant, hoverOpen?: boolean): boolean {
  return hoverOpen ?? variant === 'tooltip';
}

export interface TipRect {
  top: number;
  left: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface TipPositionInput {
  trigger: TipRect;
  tip: { width: number; height: number };
  viewport: { width: number; height: number };
  placement?: InfoTipPlacement;
  /** Gap between trigger and popup in px (default 6). */
  gap?: number;
  /** Minimum distance from viewport edges in px (default 8). */
  padding?: number;
}

export interface TipPosition {
  /** Final side after edge flipping. */
  placement: InfoTipPlacement;
  top: number;
  left: number;
  /** Cross-axis offset (px) for an optional arrow, clamped inside the popup. */
  arrowOffset: number;
}

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(Math.max(value, min), max);
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Pure placement resolver: prefers `placement`, flips to the opposite side when
 * the preferred side does not fit, otherwise uses whichever side has more room,
 * and clamps the popup inside the viewport with `padding`. Oversized popups are
 * pinned to the top-left padding edge rather than overflowing.
 */
export function resolveTipPosition({
  trigger,
  tip,
  viewport,
  placement = 'top',
  gap = 6,
  padding = 8,
}: TipPositionInput): TipPosition {
  const fits: Record<InfoTipPlacement, boolean> = {
    top: trigger.top - gap - tip.height >= padding,
    bottom: trigger.bottom + gap + tip.height <= viewport.height - padding,
    left: trigger.left - gap - tip.width >= padding,
    right: trigger.right + gap + tip.width <= viewport.width - padding,
  };
  const opposite: Record<InfoTipPlacement, InfoTipPlacement> = {
    top: 'bottom',
    bottom: 'top',
    left: 'right',
    right: 'left',
  };

  let actual: InfoTipPlacement = placement;
  if (!fits[placement]) {
    if (fits[opposite[placement]]) {
      actual = opposite[placement];
    } else if (placement === 'top' || placement === 'bottom') {
      const topSpace = trigger.top - gap - padding;
      const bottomSpace = viewport.height - padding - gap - trigger.bottom;
      actual = topSpace >= bottomSpace ? 'top' : 'bottom';
    } else {
      const leftSpace = trigger.left - gap - padding;
      const rightSpace = viewport.width - padding - gap - trigger.right;
      actual = leftSpace >= rightSpace ? 'left' : 'right';
    }
  }

  const maxLeft = Math.max(padding, viewport.width - padding - tip.width);
  const maxTop = Math.max(padding, viewport.height - padding - tip.height);
  const triggerCenterX = trigger.left + trigger.width / 2;
  const triggerCenterY = trigger.top + trigger.height / 2;

  let top: number;
  let left: number;
  if (actual === 'top' || actual === 'bottom') {
    top = actual === 'top' ? trigger.top - gap - tip.height : trigger.bottom + gap;
    left = clamp(triggerCenterX - tip.width / 2, padding, maxLeft);
    top = clamp(top, padding, maxTop);
  } else {
    left = actual === 'left' ? trigger.left - gap - tip.width : trigger.right + gap;
    top = clamp(triggerCenterY - tip.height / 2, padding, maxTop);
    left = clamp(left, padding, maxLeft);
  }

  const arrowOffset = actual === 'top' || actual === 'bottom'
    ? clamp(triggerCenterX - left, 10, Math.max(10, tip.width - 10))
    : clamp(triggerCenterY - top, 10, Math.max(10, tip.height - 10));

  return {
    placement: actual,
    top: round2(top),
    left: round2(left),
    arrowOffset: round2(arrowOffset),
  };
}

/* ==========================================================================
   Hover bridge (trigger → popup travel with live links)
   ========================================================================== */

/** Delay before a hover-open dialog starts closing after the pointer leaves it. */
export const HOVER_LEAVE_GRACE_MS = 220;
/** Re-check interval while the pointer lingers inside the trigger+popup bridge area. */
export const HOVER_BRIDGE_RETRY_MS = 140;
/** Margin around the trigger+popup cluster that still counts as heading for the popup. */
export const HOVER_BRIDGE_MARGIN_PX = 6;

export interface TipPoint {
  x: number;
  y: number;
}

type TipBounds = Pick<TipRect, 'left' | 'top' | 'right' | 'bottom'>;

/**
 * True when the pointer is inside (or within `margin` px of) the bounding box
 * covering both the trigger and its popup. That box includes the visual gap
 * between them, so a pointer slowly travelling from the trigger into the popup
 * stays "near" while it crosses the gap; once it leaves the cluster the close
 * timer can fire. Pure helper, unit-tested without a DOM.
 */
export function isPointNearTipCluster(
  point: TipPoint | null | undefined,
  trigger: TipBounds | null | undefined,
  popup: TipBounds | null | undefined,
  margin = HOVER_BRIDGE_MARGIN_PX,
): boolean {
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
  const rects = [trigger, popup].filter((rect): rect is TipBounds => rect != null);
  if (rects.length === 0) return false;
  const left = Math.min(...rects.map((rect) => rect.left)) - margin;
  const right = Math.max(...rects.map((rect) => rect.right)) + margin;
  const top = Math.min(...rects.map((rect) => rect.top)) - margin;
  const bottom = Math.max(...rects.map((rect) => rect.bottom)) + margin;
  return point.x >= left && point.x <= right && point.y >= top && point.y <= bottom;
}

export interface TipHostSearchRoot {
  closest(selector: string): Element | null;
}

/**
 * Pick the portal target for an InfoTip: a tip rendered inside another
 * `.info-tip-pop` (nested glossary keyword inside a tooltip) mounts its popup
 * inside that parent popup so the parent's pointer/focus/outside-click
 * containment keeps both alive. Top-level tips fall back to document.body.
 */
export function findNestedTipHost(root: TipHostSearchRoot | null | undefined): HTMLElement | null {
  if (!root) return null;
  return (root.closest('.info-tip-pop') as HTMLElement | null) ?? null;
}

/* ==========================================================================
   Interaction state machine (pure, unit-tested without a DOM)
   ========================================================================== */

export interface InfoTipState {
  open: boolean;
  /** True after a click/tap pinned the popup open. */
  pinned: boolean;
  hovered: boolean;
  focused: boolean;
}

export type InfoTipAction =
  | { type: 'pointerEnter' }
  | { type: 'pointerLeave' }
  | { type: 'focus' }
  | { type: 'blur' }
  | { type: 'triggerClick' }
  | { type: 'escape' }
  | { type: 'outside' }
  | { type: 'open' }
  | { type: 'close' };

export const INITIAL_INFO_TIP_STATE: InfoTipState = {
  open: false,
  pinned: false,
  hovered: false,
  focused: false,
};

export function infoTipReducer(state: InfoTipState, action: InfoTipAction): InfoTipState {
  switch (action.type) {
    case 'pointerEnter':
      if (state.open && state.hovered) return state;
      return { ...state, hovered: true, open: true };
    case 'pointerLeave': {
      if (!state.hovered) return state;
      const next = { ...state, hovered: false };
      if (!next.pinned && !next.focused) next.open = false;
      return next;
    }
    case 'focus':
      if (state.open && state.focused) return state;
      return { ...state, focused: true, open: true };
    case 'blur': {
      if (!state.focused) return state;
      const next = { ...state, focused: false };
      if (!next.pinned && !next.hovered) next.open = false;
      return next;
    }
    case 'triggerClick': {
      if (state.open && state.pinned) {
        return { ...state, open: false, pinned: false, hovered: false };
      }
      return { ...state, open: true, pinned: true };
    }
    case 'escape': {
      if (!state.open && !state.pinned && !state.hovered) return state;
      return { ...state, open: false, pinned: false, hovered: false };
    }
    case 'outside': {
      if (!state.open && !state.pinned && !state.hovered && !state.focused) return state;
      return { ...state, open: false, pinned: false, hovered: false, focused: false };
    }
    case 'open':
      return state.open ? state : { ...state, open: true };
    case 'close':
      return !state.open && !state.pinned && !state.hovered
        ? state
        : { ...state, open: false, pinned: false, hovered: false };
    default:
      return state;
  }
}

/* ==========================================================================
   Viewport measurement + anchored positioning hook (shared with rich peeks)
   ========================================================================== */

export interface TipViewport {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Visible viewport in layout-viewport coordinates. Prefers visualViewport so
 * pinch-zoom / mobile browser chrome (and on-screen keyboard) stay in bounds;
 * falls back to window.innerWidth/Height in older or test environments.
 */
export function measureViewport(): TipViewport {
  if (typeof window === 'undefined') {
    return { left: 0, top: 0, width: 1024, height: 768 };
  }
  const vv = window.visualViewport;
  if (vv && Number.isFinite(vv.width) && Number.isFinite(vv.height) && vv.width > 0 && vv.height > 0) {
    return { left: vv.offsetLeft || 0, top: vv.offsetTop || 0, width: vv.width, height: vv.height };
  }
  return { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
}

export interface TipLayout {
  pos: TipPosition;
  /** Max popup size that fits inside the visible viewport minus padding. */
  maxWidth: number;
  maxHeight: number;
}

export interface UseTipPositionOptions {
  open: boolean;
  /** Element the popup is anchored to (re-read every scroll/resize). */
  anchorRef: React.RefObject<HTMLElement | null>;
  /** The rendered popup element (measured with offsetWidth/offsetHeight). */
  popRef: React.RefObject<HTMLElement | null>;
  placement?: InfoTipPlacement;
  gap?: number;
  padding?: number;
  /** Extra dependency values that should trigger a re-measure (content changes, anchor swap). */
  deps?: readonly unknown[];
}

function sameLayout(a: TipLayout | null, b: TipLayout | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.pos.placement === b.pos.placement
    && a.pos.top === b.pos.top
    && a.pos.left === b.pos.left
    && a.pos.arrowOffset === b.pos.arrowOffset
    && a.maxWidth === b.maxWidth
    && a.maxHeight === b.maxHeight;
}

const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

/**
 * Measures the anchor + popup, flips/clamps inside the visible viewport and
 * keeps the result fresh on scroll (capture), resize, visualViewport changes
 * and ResizeObserver updates. Shared by InfoTip and the Workbench roster peek.
 */
export function useTipPosition({
  open,
  anchorRef,
  popRef,
  placement = 'top',
  gap = 6,
  padding = 8,
  deps = [],
}: UseTipPositionOptions): TipLayout | null {
  const [layout, setLayout] = useState<TipLayout | null>(null);
  const depsKey = deps.map((value) => String(value)).join('|');

  useIsoLayoutEffect(() => {
    if (!open) {
      setLayout((prev) => (prev === null ? prev : null));
      return;
    }
    let frame = 0;
    const measure = () => {
      const anchor = anchorRef.current;
      const pop = popRef.current;
      if (!anchor || !pop) return;
      const vp = measureViewport();
      const bounds = {
        maxWidth: Math.max(120, Math.floor(vp.width - padding * 2)),
        maxHeight: Math.max(96, Math.floor(vp.height - padding * 2)),
      };
      const ar = anchor.getBoundingClientRect();
      const tipW = pop.offsetWidth || pop.getBoundingClientRect().width;
      const tipH = pop.offsetHeight || pop.getBoundingClientRect().height;
      const pos = resolveTipPosition({
        trigger: {
          top: ar.top - vp.top,
          left: ar.left - vp.left,
          right: ar.right - vp.left,
          bottom: ar.bottom - vp.top,
          width: ar.width,
          height: ar.height,
        },
        tip: { width: tipW, height: tipH },
        viewport: { width: vp.width, height: vp.height },
        placement,
        gap,
        padding,
      });
      pos.top = round2(pos.top + vp.top);
      pos.left = round2(pos.left + vp.left);
      const next: TipLayout = { pos, ...bounds };
      setLayout((prev) => (sameLayout(prev, next) ? prev : next));
    };
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        measure();
      });
    };
    measure();
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, true);
    const vv = window.visualViewport;
    vv?.addEventListener('resize', schedule);
    vv?.addEventListener('scroll', schedule);
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null;
    if (observer) {
      if (popRef.current) observer.observe(popRef.current);
      if (anchorRef.current) observer.observe(anchorRef.current);
    }
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, true);
      vv?.removeEventListener('resize', schedule);
      vv?.removeEventListener('scroll', schedule);
      observer?.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, placement, gap, padding, depsKey]);

  return open ? layout : null;
}

/* ==========================================================================
   Component
   ========================================================================== */

export interface InfoTipProps {
  /** Tooltip/popover body. Plain text for tooltip variant; rich nodes for dialog. */
  content: React.ReactNode;
  /** Custom trigger content; replaces the default info icon button. */
  children?: React.ReactNode;
  /** Accessible trigger name (defaults to "More info" for the default icon trigger). */
  label?: string;
  /** Optional dialog title (dialog variant). */
  title?: React.ReactNode;
  placement?: InfoTipPlacement;
  variant?: InfoTipVariant;
  /** Render the trigger with no icon-button chrome (for text/chips; trigger stays a real button). */
  plain?: boolean;
  /** Extra class applied to the trigger button. */
  triggerClassName?: string;
  /** Open on pointer hover (default: true for tooltip, false for dialog). */
  hoverOpen?: boolean;
  /** Open on keyboard focus (default true). Keep true for tooltips. */
  focusOpen?: boolean;
  /** Optional controlled or initial state. */
  defaultOpen?: boolean;
  /** Controlled open state; pair with onOpenChange. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /**
   * Use the single child element (a real link/button) as the trigger instead of
   * rendering InfoTip's own button. Hover/focus/tooltip behavior is shared; the
   * child keeps its own click action and accessible name.
   */
  asChild?: boolean;
  disabled?: boolean;
  id?: string;
  className?: string;
  contentClassName?: string;
  /** Gap between trigger and popup in px (default 6). */
  gap?: number;
  /** Minimum viewport margin in px (default 8). */
  padding?: number;
  /** Preferred maximum popup width in px; always clamped inside the viewport. */
  maxWidth?: number;
}

function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export type InfoTipRowTone = 'default' | 'status' | 'stat' | 'combat' | 'mechanic' | 'currency';

export interface InfoTipRowProps {
  label: ReactNode;
  children: ReactNode;
  /** Optional keyword tone for the row label (styled in glossary.css). */
  tone?: InfoTipRowTone;
  className?: string;
}

/** Compact label/value row for rich InfoTip content (backwards-compatible addition). */
export function InfoTipRow({ label, children, tone = 'default', className = '' }: InfoTipRowProps) {
  return (
    <div className={cx('info-tip-row', className)} data-tone={tone}>
      <span className="info-tip-row-label">{label}</span>
      <span className="info-tip-row-value">{children}</span>
    </div>
  );
}

export interface InfoTipActionsProps {
  children: ReactNode;
  className?: string;
}

/** Footer row for links/actions inside a dialog InfoTip. */
export function InfoTipActions({ children, className = '' }: InfoTipActionsProps) {
  return <div className={cx('info-tip-actions', className)}>{children}</div>;
}

export function InfoTip({
  content,
  children,
  label,
  title,
  placement = 'top',
  variant = 'tooltip',
  plain = false,
  triggerClassName = '',
  hoverOpen,
  focusOpen = true,
  defaultOpen = false,
  open: controlledOpen,
  onOpenChange,
  asChild = false,
  disabled = false,
  id,
  className = '',
  contentClassName = '',
  gap = 6,
  padding = 8,
  maxWidth,
}: InfoTipProps) {
  const reactId = useId();
  const safeId = (id ?? `info-tip-${reactId}`).replace(/[^a-zA-Z0-9_-]/g, '');
  const tipId = safeId;
  const triggerId = `${safeId}-trigger`;
  const titleId = `${safeId}-title`;
  const allowHover = infoTipAllowsHover(variant, hoverOpen);

  const controlled = controlledOpen !== undefined;
  const [state, setState] = useState<InfoTipState>(() => ({
    ...INITIAL_INFO_TIP_STATE,
    open: defaultOpen,
    pinned: defaultOpen,
  }));
  const stateRef = useRef(state);
  stateRef.current = state;
  const isOpen = controlled ? Boolean(controlledOpen) : state.open;

  const rootRef = useRef<HTMLSpanElement>(null);
  const triggerRef = useRef<HTMLElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const asChildActive = asChild && React.isValidElement(children);
  const childRef = asChildActive
    ? (children as React.ReactElement<{ ref?: React.Ref<HTMLElement> }>).props.ref
    : undefined;
  const setTriggerRef = useCallback((node: HTMLElement | null) => {
    triggerRef.current = node;
    if (typeof childRef === 'function') childRef(node);
    else if (childRef && typeof childRef === 'object') {
      (childRef as React.MutableRefObject<HTMLElement | null>).current = node;
    }
  }, [childRef]);
  const setButtonTriggerRef = useCallback((node: HTMLButtonElement | null) => {
    triggerRef.current = node;
  }, []);
  const leaveTimerRef = useRef<number | null>(null);
  const lastPointerRef = useRef<TipPoint | null>(null);
  const pointerLeftDocRef = useRef(false);
  const clearLeaveTimer = useCallback(() => {
    if (leaveTimerRef.current == null) return;
    if (typeof window !== 'undefined') window.clearTimeout(leaveTimerRef.current);
    leaveTimerRef.current = null;
  }, []);

  const apply = useCallback((action: InfoTipAction) => {
    if (action.type !== 'pointerLeave') clearLeaveTimer();
    if (disabled && action.type !== 'escape' && action.type !== 'outside' && action.type !== 'close') return;
    const prev = stateRef.current;
    const current = controlled ? { ...prev, open: Boolean(controlledOpen) } : prev;
    const next = infoTipReducer(current, action);
    if (next !== prev) {
      stateRef.current = next;
      setState(next);
    }
    if (controlled && next.open !== Boolean(controlledOpen)) onOpenChange?.(next.open);
  }, [clearLeaveTimer, controlled, controlledOpen, disabled, onOpenChange]);

  const [mounted, setMounted] = useState(false);
  const [portalHost, setPortalHost] = useState<HTMLElement | null>(null);

  useEffect(() => {
    setMounted(true);
    /* Nested InfoTips portal into the parent popup so hover/focus/outside-click
       containment keeps the parent open while a nested tip or link is used. */
    const host = findNestedTipHost(rootRef.current);
    setPortalHost((prev) => (prev === host ? prev : host));
  }, []);

  useEffect(() => () => {
    if (leaveTimerRef.current != null && typeof window !== 'undefined') {
      window.clearTimeout(leaveTimerRef.current);
    }
  }, []);

  /* True when the pointer is actually over our trigger or popup (including a
     nested popup portaled into the parent popup). Rect checks cover environments
     without elementFromPoint; containment catches nested popups that extend
     beyond the parent popup's box. */
  const isPointOverOwnTip = useCallback((point: TipPoint | null): boolean => {
    if (!point || typeof document === 'undefined') return false;
    const trigger = triggerRef.current;
    const pop = popRef.current;
    const inRect = (el: HTMLElement | null) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0
        && point.x >= r.left - 1 && point.x <= r.right + 1
        && point.y >= r.top - 1 && point.y <= r.bottom + 1;
    };
    if (inRect(trigger) || inRect(pop)) return true;
    if (typeof document.elementFromPoint === 'function') {
      const hit = document.elementFromPoint(point.x, point.y);
      if (hit && (rootRef.current?.contains(hit) || pop?.contains(hit))) return true;
    }
    return false;
  }, []);

  /* Close only after the pointer is no longer over the trigger or popup (and not
     crossing the visual gap between them). The retry loop keeps a hover-open tip
     alive while the pointer lingers in the trigger->popup corridor. */
  const scheduleHoverClose = useCallback(() => {
    if (!allowHover || typeof window === 'undefined') return;
    clearLeaveTimer();
    const check = () => {
      leaveTimerRef.current = null;
      const current = stateRef.current;
      if (!current.open) return;
      if (current.pinned || current.focused) {
        if (current.hovered) apply({ type: 'pointerLeave' });
        return;
      }
      if (!pointerLeftDocRef.current && isPointOverOwnTip(lastPointerRef.current)) {
        if (!current.hovered) apply({ type: 'pointerEnter' });
        return;
      }
      if (!pointerLeftDocRef.current && lastPointerRef.current) {
        const triggerBounds = triggerRef.current?.getBoundingClientRect() ?? null;
        const popupBounds = popRef.current?.getBoundingClientRect() ?? null;
        if (isPointNearTipCluster(lastPointerRef.current, triggerBounds, popupBounds)) {
          leaveTimerRef.current = window.setTimeout(check, HOVER_BRIDGE_RETRY_MS);
          return;
        }
      }
      apply({ type: 'pointerLeave' });
    };
    leaveTimerRef.current = window.setTimeout(check, HOVER_LEAVE_GRACE_MS);
  }, [allowHover, apply, clearLeaveTimer, isPointOverOwnTip]);

  /* Track pointer coordinates/document exit while open. Pointer events on the
     portaled popup bubble through the React tree (not the DOM trigger), so a
     document-level move listener is the reliable way to cancel pending close
     timers when the pointer enters the popup—including nested popups and
     tooltip-variant popups that used to be pointer-events: none. */
  useEffect(() => {
    if (!isOpen || !allowHover || typeof document === 'undefined') return undefined;
    const onMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      pointerLeftDocRef.current = false;
      lastPointerRef.current = { x: event.clientX, y: event.clientY };
      if (!stateRef.current.open) return;
      const target = event.target as Node | null;
      const overOwn = !!target && (rootRef.current?.contains(target) || popRef.current?.contains(target));
      if (overOwn) {
        clearLeaveTimer();
        if (!stateRef.current.hovered) apply({ type: 'pointerEnter' });
        return;
      }
      if (stateRef.current.open && stateRef.current.hovered && leaveTimerRef.current == null) {
        scheduleHoverClose();
      }
    };
    const onOut = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      if (event.relatedTarget == null) {
        pointerLeftDocRef.current = true;
        if (stateRef.current.open && stateRef.current.hovered) scheduleHoverClose();
      }
    };
    const onWindowBlur = () => {
      pointerLeftDocRef.current = true;
      if (stateRef.current.open && stateRef.current.hovered) scheduleHoverClose();
    };
    document.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('pointerout', onOut, true);
    window.addEventListener('blur', onWindowBlur);
    return () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerout', onOut, true);
      window.removeEventListener('blur', onWindowBlur);
    };
  }, [isOpen, allowHover, apply, clearLeaveTimer, scheduleHoverClose]);

  const layout = useTipPosition({
    open: isOpen,
    anchorRef: triggerRef,
    popRef,
    placement,
    gap,
    padding,
    deps: [content],
  });
  const pos = layout?.pos ?? null;

  // Esc closes and restores focus to the trigger when focus was inside the popup.
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      const active = document.activeElement;
      apply({ type: 'escape' });
      if (active && popRef.current?.contains(active)) {
        triggerRef.current?.focus({ preventScroll: true });
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, apply]);

  // Pointer-down outside the trigger/popup closes the popup.
  useEffect(() => {
    if (!isOpen) return;
    const onPointerDown = (event: Event) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (rootRef.current?.contains(target)) return;
      if (popRef.current?.contains(target)) return;
      apply({ type: 'outside' });
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [isOpen, apply]);

  const onPointerEnter = (event: React.PointerEvent) => {
    clearLeaveTimer();
    if (!allowHover || event.pointerType === 'touch') return;
    pointerLeftDocRef.current = false;
    lastPointerRef.current = { x: event.clientX, y: event.clientY };
    apply({ type: 'pointerEnter' });
  };
  const onPointerLeave = (event: React.PointerEvent) => {
    if (event.pointerType === 'touch') return;
    lastPointerRef.current = { x: event.clientX, y: event.clientY };
    if (allowHover) {
      scheduleHoverClose();
      return;
    }
    apply({ type: 'pointerLeave' });
  };
  const onFocus = (event: React.FocusEvent) => {
    if (!focusOpen) return;
    const next = event.relatedTarget as Node | null;
    if (next && !rootRef.current?.contains(next) && popRef.current?.contains(next)) return;
    apply({ type: 'focus' });
  };
  const onBlur = (event: React.FocusEvent) => {
    const next = event.relatedTarget as Node | null;
    if (next && (rootRef.current?.contains(next) || popRef.current?.contains(next))) return;
    apply({ type: 'blur' });
  };

  const ariaLabel = label ?? (children ? undefined : 'More info');

  const onTriggerClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (!disabled) apply({ type: 'triggerClick' });
  };

  const onTriggerKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'Escape' && isOpen) {
      event.preventDefault();
      event.stopPropagation();
      apply({ type: 'escape' });
    }
  };

  const preferredWidth = typeof maxWidth === 'number' && Number.isFinite(maxWidth)
    ? Math.max(160, Math.round(maxWidth))
    : null;
  const popupStyle: React.CSSProperties = {
    ...(preferredWidth
      ? { maxWidth: `min(${preferredWidth}px, var(--tip-max-w, calc(100vw - 16px)))` }
      : {}),
    ...(pos
      ? {
        top: pos.top,
        left: pos.left,
        '--tip-arrow': `${pos.arrowOffset}px`,
        '--tip-max-w': `${layout?.maxWidth ?? 300}px`,
        '--tip-max-h': `${layout?.maxHeight ?? 600}px`,
      }
      : { visibility: 'hidden' }),
  } as React.CSSProperties;

  const popup = isOpen ? (
    <div
      ref={popRef}
      id={tipId}
      className={cx('info-tip-pop', contentClassName)}
      role={variant === 'dialog' ? 'dialog' : 'tooltip'}
      data-variant={variant}
      data-placement={pos?.placement ?? placement}
      data-state="open"
      aria-labelledby={variant === 'dialog' ? (title ? titleId : triggerId) : undefined}
      tabIndex={variant === 'dialog' ? -1 : undefined}
      style={popupStyle}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      onFocus={onFocus}
      onBlur={onBlur}
    >
      {title ? <div id={titleId} className="info-tip-title">{title}</div> : null}
      <div className="info-tip-body">{content}</div>
    </div>
  ) : null;

  const portalTarget = mounted ? (portalHost ?? (typeof document !== 'undefined' ? document.body : null)) : null;
  const tooltipNode = popup ? (portalTarget ? createPortal(popup, portalTarget) : popup) : null;

  const triggerClasses = cx('info-tip-trigger', children ? 'is-custom' : 'is-icon', plain && 'is-plain', triggerClassName);

  const childTrigger = asChildActive
    ? React.cloneElement(children as React.ReactElement<Record<string, unknown>>, {
        ref: setTriggerRef,
        ...(isOpen ? { 'aria-describedby': tipId, 'aria-controls': tipId } : {}),
      })
    : null;

  return (
    <span
      ref={rootRef}
      className={cx('info-tip', plain && 'is-plain', asChildActive && 'is-as-child', className)}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      onFocus={onFocus}
      onBlur={onBlur}
    >
      {asChildActive ? childTrigger : (
        <button
          ref={setButtonTriggerRef}
          id={triggerId}
          type="button"
          className={triggerClasses}
          aria-label={ariaLabel}
          aria-describedby={isOpen ? tipId : undefined}
          aria-expanded={isOpen}
          aria-controls={isOpen ? tipId : undefined}
          aria-haspopup={variant === 'dialog' ? 'dialog' : undefined}
          disabled={disabled}
          onClick={onTriggerClick}
          onKeyDown={onTriggerKeyDown}
        >
          {children ?? <Info size={14} aria-hidden="true" focusable="false" className="info-tip-glyph" />}
        </button>
      )}
      {tooltipNode}
    </span>
  );
}

export default InfoTip;

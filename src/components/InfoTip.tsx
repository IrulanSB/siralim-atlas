import React, {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { Info } from 'lucide-react';

/* ==========================================================================
   InfoTip — the single accessible tooltip/popover primitive for Siralim Atlas.

   Usage contract for feature agents
   ---------------------------------
   Import: import { InfoTip } from '../components/InfoTip';
           (also re-exported from components/obsidian.tsx and components/ui.tsx)

   <InfoTip content="Explains the metric in 1–2 plain sentences." label="What is Consistency?" />
   <InfoTip content={<p>Rich help with a <a href="#/settings">Settings</a> link.</p>}
            variant="dialog" title="Source labels" label="About source labels" />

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
   - open / defaultOpen / onOpenChange: optional controlled or initial state.
   - disabled, id, className, contentClassName.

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
   ========================================================================== */

export type InfoTipPlacement = 'top' | 'bottom' | 'left' | 'right';
export type InfoTipVariant = 'tooltip' | 'dialog';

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
 * and clamps the popup inside the viewport with `padding`.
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
  /** Initial open state (uncontrolled). Mainly for stories/tests. */
  defaultOpen?: boolean;
  /** Controlled open state; pair with onOpenChange. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  disabled?: boolean;
  id?: string;
  className?: string;
  contentClassName?: string;
}

const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export function InfoTip({
  content,
  children,
  label,
  title,
  placement = 'top',
  variant = 'tooltip',
  defaultOpen = false,
  open: controlledOpen,
  onOpenChange,
  disabled = false,
  id,
  className = '',
  contentClassName = '',
}: InfoTipProps) {
  const reactId = useId();
  const safeId = (id ?? `info-tip-${reactId}`).replace(/[^a-zA-Z0-9_-]/g, '');
  const tipId = safeId;
  const triggerId = `${safeId}-trigger`;
  const titleId = `${safeId}-title`;

  const controlled = controlledOpen !== undefined;
  const [state, setState] = useState<InfoTipState>(() => ({
    ...INITIAL_INFO_TIP_STATE,
    open: defaultOpen,
    pinned: defaultOpen,
  }));
  const stateRef = useRef(state);
  stateRef.current = state;
  const isOpen = controlled ? Boolean(controlledOpen) : state.open;

  const apply = useCallback((action: InfoTipAction) => {
    if (disabled && action.type !== 'escape' && action.type !== 'outside' && action.type !== 'close') return;
    const prev = stateRef.current;
    const current = controlled ? { ...prev, open: Boolean(controlledOpen) } : prev;
    const next = infoTipReducer(current, action);
    if (next !== prev) {
      stateRef.current = next;
      setState(next);
    }
    if (controlled && next.open !== Boolean(controlledOpen)) onOpenChange?.(next.open);
  }, [controlled, controlledOpen, disabled, onOpenChange]);

  const rootRef = useRef<HTMLSpanElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);
  const [pos, setPos] = useState<TipPosition | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Measure and place the popup, flipping sides near viewport edges.
  useIsoLayoutEffect(() => {
    if (!isOpen) {
      setPos(null);
      return;
    }
    let frame = 0;
    const update = () => {
      const trigger = triggerRef.current;
      const tip = popRef.current;
      if (!trigger || !tip) return;
      const tr = trigger.getBoundingClientRect();
      const tipW = tip.offsetWidth || tip.getBoundingClientRect().width;
      const tipH = tip.offsetHeight || tip.getBoundingClientRect().height;
      const next = resolveTipPosition({
        trigger: {
          top: tr.top,
          left: tr.left,
          right: tr.right,
          bottom: tr.bottom,
          width: tr.width,
          height: tr.height,
        },
        tip: { width: tipW, height: tipH },
        viewport: { width: window.innerWidth, height: window.innerHeight },
        placement,
      });
      setPos(next);
    };
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        update();
      });
    };
    update();
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, true);
    const observer = typeof ResizeObserver !== 'undefined' && popRef.current
      ? new ResizeObserver(schedule)
      : null;
    if (popRef.current) observer?.observe(popRef.current);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, true);
      observer?.disconnect();
    };
  }, [isOpen, placement, content]);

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
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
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
    if (event.pointerType === 'touch') return;
    apply({ type: 'pointerEnter' });
  };
  const onPointerLeave = (event: React.PointerEvent) => {
    if (event.pointerType === 'touch') return;
    apply({ type: 'pointerLeave' });
  };
  const onFocus = (event: React.FocusEvent) => {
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
      style={pos
        ? ({ top: pos.top, left: pos.left, '--tip-arrow': `${pos.arrowOffset}px` } as React.CSSProperties)
        : { visibility: 'hidden' }}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      onFocus={onFocus}
      onBlur={onBlur}
    >
      {title ? <div id={titleId} className="info-tip-title">{title}</div> : null}
      <div className="info-tip-body">{content}</div>
    </div>
  ) : null;

  const portalTarget = mounted && typeof document !== 'undefined' ? document.body : null;
  const tooltipNode = popup ? (portalTarget ? createPortal(popup, portalTarget) : popup) : null;

  return (
    <span
      ref={rootRef}
      className={cx('info-tip', className)}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      onFocus={onFocus}
      onBlur={onBlur}
    >
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        className={cx('info-tip-trigger', children ? 'is-custom' : 'is-icon')}
        aria-label={ariaLabel}
        aria-describedby={isOpen ? tipId : undefined}
        aria-expanded={isOpen}
        aria-controls={isOpen ? tipId : undefined}
        aria-haspopup={variant === 'dialog' ? 'dialog' : undefined}
        disabled={disabled}
        onClick={onTriggerClick}
        onKeyDown={onTriggerKeyDown}
      >
        {children ?? <Info size={14} aria-hidden="true" focusable="false" />}
      </button>
      {tooltipNode}
    </span>
  );
}

export default InfoTip;

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { AlertTriangle, ChevronDown, Sparkles } from 'lucide-react';
import type { AppData, Build } from '../../lib/types';
import { maximizeOptions } from '../../lib/maximize';
import type { MaximizeOptionId, MaximizeOptionSummary } from '../../lib/maximize';
import { formatNumber } from '../../lib/format';
import {
  MAXIMIZE_EMPTY_NOTE, formatMaximizeCost, formatMaximizeCount, groupMaximizeOptions, maximizeCostTitle,
  maximizeTriggerTitle,
} from './maximizeMenuHelpers';
import './maximizeMenu.css';

export type { MaximizeOptionId } from '../../lib/maximize';
export { MAXIMIZE_MENU_GROUPS, MAXIMIZE_MENU_OPTION_IDS } from './maximizeMenuHelpers';

export interface MaximizeMenuProps {
  build: Build;
  data: AppData;
  /** Called with the chosen option id; the parent executes the matching maximize helper + Undo notice. */
  onRun: (optionId: MaximizeOptionId) => void;
  disabled?: boolean;
  className?: string;
}

interface MenuPosition {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
}

/**
 * Compact header "Maximize" menu. Groups the options returned by `maximizeOptions` with their
 * summaries, counts, cost chips and disabled reasons. It never runs work itself; each item calls
 * `onRun(optionId)` and closes the menu. No "max everything" action exists.
 */
export function MaximizeMenu({ build, data, onRun, disabled = false, className = '' }: MaximizeMenuProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const menuId = `mxm-menu-${uid}`;
  const [open, setOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<MenuPosition | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const pendingFocusRef = useRef<'first' | 'last' | null>(null);

  const summary = useMemo(() => maximizeOptions(build, data), [build, data]);
  const groups = useMemo(() => groupMaximizeOptions(summary), [summary]);
  const anyAvailable = summary.anyAvailable;
  const availableCount = summary.availableCount;

  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  const computePos = useCallback(() => {
    if (typeof window === 'undefined') return;
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 8;
    const width = Math.min(400, Math.max(260, vw - margin * 2));
    const left = Math.max(margin, Math.min(rect.right - width, vw - width - margin));
    const top = Math.max(margin, Math.min(rect.bottom + 6, vh - 160));
    const maxHeight = Math.max(160, Math.min(560, vh - top - margin));
    setMenuPos({ top, left, width, maxHeight });
  }, []);

  const closeMenu = useCallback((restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus({ preventScroll: true });
  }, []);

  const openMenu = (focus: 'first' | 'last') => {
    if (disabled) return;
    pendingFocusRef.current = focus;
    computePos();
    setOpen(true);
  };

  // Move focus into the menu to the first or last enabled item after it mounts.
  useEffect(() => {
    if (!open) return;
    const menu = menuRef.current;
    if (!menu) return;
    const items = Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([disabled])'));
    const target = pendingFocusRef.current === 'last' ? items[items.length - 1] : items[0];
    pendingFocusRef.current = null;
    (target ?? menu).focus({ preventScroll: true });
  }, [open]);

  // Outside click, scroll (outside the menu) and resize close the popover.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: Event) => {
      const root = rootRef.current;
      if (!root) return;
      if (e.target instanceof Node && root.contains(e.target)) return;
      setOpen(false);
    };
    const onScroll = (e: Event) => {
      if (e.target instanceof Node && menuRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    const onResize = () => setOpen(false);
    document.addEventListener('mousedown', onPointerDown, true);
    document.addEventListener('touchstart', onPointerDown, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('mousedown', onPointerDown, true);
      document.removeEventListener('touchstart', onPointerDown, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);

  const onTriggerClick = () => {
    if (disabled) return;
    if (open) {
      closeMenu(false);
      return;
    }
    openMenu('first');
  };

  const onTriggerKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      openMenu('first');
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      openMenu('last');
    }
  };

  const onMenuKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const menu = menuRef.current;
    if (!menu) return;
    const items = Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([disabled])'));
    const active = document.activeElement instanceof HTMLButtonElement ? document.activeElement : null;
    const idx = active ? items.indexOf(active) : -1;
    switch (e.key) {
      case 'ArrowDown': {
        e.preventDefault();
        if (items.length === 0) return;
        const next = idx < 0 ? 0 : (idx + 1) % items.length;
        items[next]?.focus();
        break;
      }
      case 'ArrowUp': {
        e.preventDefault();
        if (items.length === 0) return;
        const prev = idx < 0 ? items.length - 1 : (idx - 1 + items.length) % items.length;
        items[prev]?.focus();
        break;
      }
      case 'Home':
        e.preventDefault();
        items[0]?.focus();
        break;
      case 'End':
        e.preventDefault();
        items[items.length - 1]?.focus();
        break;
      case 'Escape':
        e.preventDefault();
        e.stopPropagation();
        closeMenu(true);
        break;
      case 'Tab':
        setOpen(false);
        break;
      default:
        break;
    }
  };

  const runOption = (option: MaximizeOptionSummary) => {
    if (!option.available || disabled) return;
    setOpen(false);
    pendingFocusRef.current = null;
    onRun(option.id);
    triggerRef.current?.focus({ preventScroll: true });
  };

  const menuStyle = menuPos
    ? { top: menuPos.top, left: menuPos.left, width: menuPos.width, maxHeight: menuPos.maxHeight }
    : undefined;

  return (
    <div ref={rootRef} className={`mxm${open ? ' is-open' : ''}${className ? ` ${className}` : ''}`}>
      <button
        ref={triggerRef}
        type="button"
        className={`btn btn-sm mxm-trigger${open ? ' is-open' : ''}${!anyAvailable ? ' is-empty' : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        disabled={disabled}
        onClick={onTriggerClick}
        onKeyDown={onTriggerKeyDown}
        title={maximizeTriggerTitle(disabled, summary)}
      >
        <Sparkles size={14} aria-hidden="true" />
        <span>Maximize</span>
        {!disabled && availableCount > 0 ? (
          <span
            className="mxm-trigger-count"
            title={`${availableCount} option${availableCount === 1 ? '' : 's'} available`}
          >
            {availableCount}
          </span>
        ) : null}
        <ChevronDown size={13} aria-hidden="true" className="mxm-chevron" />
      </button>

      {open ? (
        <div
          ref={menuRef}
          id={menuId}
          className="mxm-menu"
          role="menu"
          aria-label="Maximize build targets"
          tabIndex={-1}
          onKeyDown={onMenuKeyDown}
          style={menuStyle}
        >
          <div className="mxm-menu-head">
            <div className="mxm-menu-heading">
              <span className="eyebrow">Maximize</span>
              <span className="mxm-menu-title">One target group at a time</span>
            </div>
            <span
              className="mxm-menu-badge"
              title={`${availableCount} of ${summary.options.length} options available`}
            >
              {availableCount} available
            </span>
          </div>

          {!anyAvailable ? (
            <div className="mxm-empty" role="note">
              <AlertTriangle size={14} aria-hidden="true" />
              <span>{MAXIMIZE_EMPTY_NOTE}</span>
            </div>
          ) : null}

          <div className="mxm-groups">
            {groups.map((group) => (
              <div className="mxm-group" key={group.id} role="group" aria-label={group.label}>
                <div className="mxm-group-label" role="presentation">{group.label}</div>
                {group.options.map((option) => {
                  const costChip = formatMaximizeCost(option.cost);
                  const countChip = formatMaximizeCount(option);
                  const costTitle = maximizeCostTitle(option.cost);
                  const reason = option.disabledReason ?? option.summary;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      role="menuitem"
                      className={`mxm-item${option.available ? '' : ' is-disabled'}`}
                      disabled={!option.available}
                      onClick={() => runOption(option)}
                      title={option.available ? option.summary : reason}
                      aria-label={`${option.label}. ${option.available ? option.summary : reason}${costChip ? ` Cost: ${costChip}.` : ''}${option.available ? '' : ' Unavailable.'}`}
                    >
                      <span className="mxm-item-main">
                        <span className="mxm-item-head">
                          <span className="mxm-item-label">{option.label}</span>
                          {countChip && option.available ? (
                            <span
                              className="mxm-count"
                              title={`${formatNumber(option.changedCount)} change${option.changedCount === 1 ? '' : 's'}`}
                            >
                              {countChip}
                            </span>
                          ) : null}
                          {costChip ? (
                            <span className={`mxm-cost${option.available ? '' : ' is-muted'}`} title={costTitle}>
                              {costChip}
                            </span>
                          ) : null}
                        </span>
                        <span className="mxm-item-summary">{option.available ? option.summary : reason}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>

          <div className="mxm-menu-foot">Runs one action at a time. Each result can be undone.</div>
        </div>
      ) : null}
    </div>
  );
}

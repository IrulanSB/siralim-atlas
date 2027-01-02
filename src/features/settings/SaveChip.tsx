import {
  forwardRef, useCallback, useEffect, useId, useRef, useState, type CSSProperties,
} from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { AlertTriangle, Check, RefreshCw, Save } from 'lucide-react';
import { useTipPosition } from '../../components/InfoTip';
import { TopbarIcon } from '../../components/TopbarIcon';
import { getTopmostModalDialog, isEscapeKeyEvent } from '../../lib/hotkeys';
import { useSaveStatuses } from '../../lib/store';
import { readSaveIndicatorFromStorage, type SaveIndicatorState } from '../../lib/saveStatus';
import { SaveStatusPopoverLive } from './SaveStatusPopover';
import { settingsSectionPath } from './settingsSections';

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function saveChipAriaLabel(indicator: Pick<SaveIndicatorState, 'label'>): string {
  return `Save status: ${indicator.label}. Open save status details.`;
}

/** Chip click only toggles the popover — it never navigates. */
export function toggleSavePopover(open: boolean, setOpen: (next: boolean) => void): void {
  setOpen(!open);
}

/** Footer link action: close the popover first, then open Settings → Storage & backup. */
export function navigateToStorageHealth(navigate: (to: string) => void, close: () => void): void {
  close();
  navigate(settingsSectionPath('storage'));
}

export interface SavePopoverContains {
  contains(node: Node | null): boolean;
}

/** True only when the pointer landed outside both the chip and the portaled popover. */
export function isSavePopoverOutsidePointer(
  target: Node | null,
  chip: SavePopoverContains | null,
  popup: SavePopoverContains | null,
): boolean {
  if (!target) return false;
  if (chip?.contains(target)) return false;
  if (popup?.contains(target)) return false;
  return true;
}

export interface SavePopoverKeyEvent {
  key: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  defaultPrevented?: boolean;
  isComposing?: boolean;
  repeat?: boolean;
  preventDefault(): void;
  stopPropagation(): void;
}

/**
 * Topmost-Esc handling for the save popover: consume plain Escape (IME/repeat/prevented
 * guarded by isEscapeKeyEvent), close the popover and return focus to the chip.
 */
export function handleSavePopoverKeyDown(
  event: SavePopoverKeyEvent,
  handlers: { close: () => void; focusTrigger: () => void },
): boolean {
  if (!isEscapeKeyEvent(event)) return false;
  event.preventDefault();
  event.stopPropagation();
  handlers.close();
  handlers.focusTrigger();
  return true;
}

function trapSavePopoverTab(event: KeyboardEvent, popup: HTMLElement): void {
  if (event.key !== 'Tab' || event.ctrlKey || event.metaKey || event.altKey) return;
  const focusables = Array.from(popup.querySelectorAll<HTMLElement>(
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
  )).filter((el) => el.getClientRects().length > 0);
  if (focusables.length === 0) {
    event.preventDefault();
    popup.focus({ preventScroll: true });
    return;
  }
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  const active = document.activeElement as HTMLElement | null;
  if (event.shiftKey) {
    if (!active || active === popup || active === first || !popup.contains(active)) {
      event.preventDefault();
      last.focus({ preventScroll: true });
    }
    return;
  }
  if (!active || active === last || !popup.contains(active)) {
    event.preventDefault();
    first.focus({ preventScroll: true });
  }
}

/** Focus the save dialog only once its anchored layout is resolved (hidden until then). */
export function shouldFocusSavePopover(open: boolean, positioned: boolean): boolean {
  return open && positioned;
}

export interface SaveChipButtonProps {
  indicator: SaveIndicatorState;
  open: boolean;
  popoverId: string;
  onToggle: (next: boolean) => void;
}

/**
 * Locked topbar chip markup: icon-only 28px/40px button (approved exception, NOT `.topbar-tool`)
 * with the 6px state-colored corner dot, empty innerText and status in aria-label.
 */
export const SaveChipButton = forwardRef<HTMLButtonElement, SaveChipButtonProps>(function SaveChipButton(
  { indicator, open, popoverId, onToggle },
  ref,
) {
  const Icon = indicator.kind === 'error'
    ? AlertTriangle
    : indicator.kind === 'saving'
      ? RefreshCw
      : indicator.kind === 'journal'
        ? Save
        : Check;
  return (
    <button
      ref={ref}
      type="button"
      className={`topbar-save-chip is-${indicator.kind}`}
      data-save-chip={indicator.kind}
      aria-label={saveChipAriaLabel(indicator)}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-controls={open ? popoverId : undefined}
      onClick={() => toggleSavePopover(open, onToggle)}
    >
      <TopbarIcon icon={Icon} className={indicator.kind === 'saving' ? 'is-spinning' : undefined} />
      <span className="topbar-save-chip-dot" aria-hidden="true" />
    </button>
  );
});

/**
 * Compact topbar save-status chip: clicking pops out a small anchored status dialog (state,
 * last commit, journal, local library, export reminder, cloud line + Storage Health link).
 * Closing follows topmost-Esc/outside-click/route-change conventions.
 */
export function SaveChip() {
  const saveStatuses = useSaveStatuses();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [, setTick] = useState(0);
  const chipRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const reactId = useId();
  const popoverId = `save-status-popover-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  useEffect(() => {
    const bump = () => setTick((n) => n + 1);
    const timer = window.setInterval(bump, 1500);
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || /builds\.(journal|state)/.test(event.key)) bump();
    };
    window.addEventListener('storage', onStorage);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  // Route changes (including query-only Settings section changes) close the popover.
  useEffect(() => {
    setOpen(false);
  }, [location.pathname, location.search]);

  const indicator: SaveIndicatorState = readSaveIndicatorFromStorage(storage(), saveStatuses);
  const layout = useTipPosition({
    open,
    anchorRef: chipRef,
    popRef,
    placement: 'bottom',
    gap: 6,
    deps: [indicator.kind, indicator.label],
  });
  const pos = layout?.pos ?? null;

  const positioned = !!pos;
  // Move focus into the dialog once it is visible/positioned so keyboard users land inside the
  // modal popover (focus() on the pre-layout visibility:hidden node is ignored by browsers).
  useEffect(() => {
    if (!shouldFocusSavePopover(open, positioned)) return;
    popRef.current?.focus({ preventScroll: true });
  }, [open, positioned]);

  // Topmost Esc closes + returns focus to the chip; Tab stays inside the compact dialog.
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      // A context menu opened from a row owns Esc/Tab/arrow keys until it closes.
      if (typeof document !== 'undefined' && document.querySelector('.ctx-menu')) return;
      const topDialog = getTopmostModalDialog();
      if (topDialog && topDialog !== popRef.current) return;
      if (handleSavePopoverKeyDown(event, {
        close: () => setOpen(false),
        focusTrigger: () => chipRef.current?.focus({ preventScroll: true }),
      })) return;
      if (event.key === 'Tab' && popRef.current) trapSavePopoverTab(event, popRef.current);
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [open]);

  // Pointer-down outside the chip and popover closes it (inside clicks stay open).
  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target instanceof Element && target.closest('.ctx-menu')) return;
      if (isSavePopoverOutsidePointer(target, chipRef.current, popRef.current)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [open]);

  const popupStyle: CSSProperties = pos && layout
    ? {
        top: pos.top,
        left: pos.left,
        maxWidth: Math.min(320, layout.maxWidth),
        maxHeight: layout.maxHeight,
      }
    : { visibility: 'hidden' };

  const closeAndNavigate = useCallback(() => {
    navigateToStorageHealth(navigate, () => setOpen(false));
  }, [navigate]);

  const portalTarget = typeof document !== 'undefined' ? document.body : null;
  const popupNode = open && portalTarget
    ? createPortal(
        <SaveStatusPopoverLive
          indicator={indicator}
          dialogId={popoverId}
          dialogRef={popRef}
          dialogStyle={popupStyle}
          placement={pos?.placement}
          onOpenStorageHealth={closeAndNavigate}
        />,
        portalTarget,
      )
    : null;

  return (
    <>
      <SaveChipButton
        ref={chipRef}
        indicator={indicator}
        open={open}
        popoverId={popoverId}
        onToggle={setOpen}
      />
      {popupNode}
    </>
  );
}

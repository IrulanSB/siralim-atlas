/* Passive floating trait preview for Codex list rows.
   Portaled to document.body (so overflow containers never clip it) and fixed-positioned
   below the whole hovered/focused row (or above it when there is no room below). The card
   is informational only: pointer-events: none, no buttons/links, never covers its row, and
   closes on row leave/blur/Escape/scroll. One preview is shown at a time across rows. */
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, FocusEvent as ReactFocusEvent, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode, RefObject } from 'react';
import { createPortal } from 'react-dom';
import { CreatureSprite } from '../../components/ui';
import { CodexClassBadge, CodexGameIcon, renderCodexStatusText } from './CodexBits';
import {
  TRAIT_PREVIEW_CARD_WIDTH, TRAIT_PREVIEW_CLOSE_DELAY_MS,
  computeTraitPreviewPosition, isPointNearTraitPreviewCluster, previewTriggerKindForFocus,
  previewTriggerKindForPointer, traitPreviewOpenDelay,
  type TraitPreviewAnchor, type TraitPreviewPoint, type TraitPreviewPosition,
  type TraitPreviewSourceInfo, type TraitPreviewTriggerKind,
} from './codexTraitPreview';

/** Module-level guard: only one row preview may be open at a time. */
let activePreview: {
  token: object;
  close: () => void;
  anchor: () => TraitPreviewAnchor | null;
} | null = null;
/** Last known pointer position/document-exit flag (card is pointer-events:none). */
let lastPreviewPointer: TraitPreviewPoint | null = null;
let previewPointerLeftDoc = false;

function rectOf(el: HTMLElement | null): TraitPreviewAnchor | null {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (r.width <= 0 && r.height <= 0) return null;
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
}

function activePreviewCardRect(): TraitPreviewAnchor | null {
  return rectOf(document.querySelector<HTMLElement>('.codex-trait-preview'));
}

function pointerOverActivePreviewCluster(point: TraitPreviewPoint | null): boolean {
  if (!point || !activePreview) return false;
  return isPointNearTraitPreviewCluster(point, activePreview.anchor(), activePreviewCardRect());
}

export interface TraitPreviewTriggerHandlers {
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerEnter: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerLeave: (event: ReactPointerEvent<HTMLElement>) => void;
  onFocus: (event: ReactFocusEvent<HTMLElement>) => void;
  onBlur: (event: ReactFocusEvent<HTMLElement>) => void;
  onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => void;
}

export interface TraitPreviewController {
  anchor: TraitPreviewAnchor | null;
  cardId: string;
  cardRef: RefObject<HTMLDivElement | null>;
  openFrom: (anchorEl: HTMLElement | null, kind: TraitPreviewTriggerKind, triggerEl?: HTMLElement | null) => void;
  close: () => void;
  triggerHandlers: (getAnchor?: (current: HTMLElement) => HTMLElement | null) => TraitPreviewTriggerHandlers;
}

function focusVisible(el: HTMLElement): boolean {
  try {
    return el.matches(':focus-visible');
  } catch {
    return false;
  }
}

export function useTraitPreview(): TraitPreviewController {
  const rawId = useId();
  const cardId = `codex-trait-preview-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const [anchor, setAnchor] = useState<TraitPreviewAnchor | null>(null);
  const anchorRef = useRef<TraitPreviewAnchor | null>(null);
  const anchorElRef = useRef<HTMLElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const tokenRef = useRef<object>({});
  const lastPointerRef = useRef<'mouse' | 'touch' | 'pen'>('mouse');

  const clearOpenTimer = useCallback(() => {
    if (openTimerRef.current != null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
  }, []);

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current != null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const close = useCallback(() => {
    clearOpenTimer();
    clearCloseTimer();
    if (activePreview?.token === tokenRef.current) activePreview = null;
    anchorElRef.current = null;
    anchorRef.current = null;
    setAnchor((prev) => (prev == null ? prev : null));
  }, [clearOpenTimer, clearCloseTimer]);

  /* Delay closing on pointer leave so the pointer can cross the gap from the
     hovered row onto the preview card; keep open indefinitely while over the
     row, card or the corridor between them. */
  const scheduleHoverClose = useCallback(() => {
    if (typeof window === 'undefined') return;
    clearCloseTimer();
    const check = () => {
      closeTimerRef.current = null;
      if (!anchorRef.current) return;
      if (!previewPointerLeftDoc && isPointNearTraitPreviewCluster(
        lastPreviewPointer,
        anchorRef.current,
        activePreviewCardRect(),
      )) {
        closeTimerRef.current = window.setTimeout(check, TRAIT_PREVIEW_CLOSE_DELAY_MS);
        return;
      }
      close();
    };
    closeTimerRef.current = window.setTimeout(check, TRAIT_PREVIEW_CLOSE_DELAY_MS);
  }, [clearCloseTimer, close]);

  const commitAnchor = useCallback(() => {
    const el = anchorElRef.current;
    if (!el || !el.isConnected) {
      close();
      return;
    }
    if (activePreview && activePreview.token !== tokenRef.current) activePreview.close();
    const rect = el.getBoundingClientRect();
    const next: TraitPreviewAnchor = {
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
    };
    activePreview = { token: tokenRef.current, close, anchor: () => anchorRef.current };
    if (anchorRef.current) {
      const same = Math.abs(anchorRef.current.left - next.left) < 0.5
        && Math.abs(anchorRef.current.top - next.top) < 0.5
        && Math.abs(anchorRef.current.bottom - next.bottom) < 0.5
        && Math.abs(anchorRef.current.right - next.right) < 0.5;
      if (same) return;
    }
    anchorRef.current = next;
    setAnchor(next);
  }, [close]);

  const openFrom = useCallback((
    el: HTMLElement | null,
    kind: TraitPreviewTriggerKind,
    _triggerEl?: HTMLElement | null,
  ) => {
    const delay = traitPreviewOpenDelay(kind);
    if (delay == null) {
      close();
      return;
    }
    if (!el) return;
    /* The card is passive/pointer-events:none, so crossing the gap onto it may
       hit another row's trigger underneath. Keep the already-open preview for
       the row the pointer came from instead of replacing it mid-travel/on-card. */
    if (activePreview && activePreview.token !== tokenRef.current && pointerOverActivePreviewCluster(lastPreviewPointer)) {
      return;
    }
    if (activePreview && activePreview.token !== tokenRef.current) activePreview.close();
    if (anchorRef.current && anchorElRef.current === el) {
      clearOpenTimer();
      clearCloseTimer();
      return;
    }
    clearOpenTimer();
    clearCloseTimer();
    anchorElRef.current = el;
    if (delay === 0) {
      commitAnchor();
      return;
    }
    openTimerRef.current = window.setTimeout(() => {
      openTimerRef.current = null;
      commitAnchor();
    }, delay);
  }, [clearOpenTimer, clearCloseTimer, close, commitAnchor]);

  /* Escape closes the preview without reaching other handlers; scrolling/resizing closes it. */
  useEffect(() => {
    if (!anchor) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    const onScroll = () => close();
    const onResize = () => close();
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [anchor, close]);

  useEffect(() => () => {
    if (openTimerRef.current != null) window.clearTimeout(openTimerRef.current);
    if (closeTimerRef.current != null) window.clearTimeout(closeTimerRef.current);
    if (activePreview?.token === tokenRef.current) activePreview = null;
  }, []);

  /* Track pointer position/document exit while a preview is open so hover can
     bridge from the row to the passive card across the gap. */
  useEffect(() => {
    if (!anchor || typeof document === 'undefined') return undefined;
    const onMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      previewPointerLeftDoc = false;
      lastPreviewPointer = { x: event.clientX, y: event.clientY };
    };
    const onOut = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      if (event.relatedTarget == null) previewPointerLeftDoc = true;
    };
    const onBlur = () => { previewPointerLeftDoc = true; };
    document.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('pointerout', onOut, true);
    window.addEventListener('blur', onBlur);
    return () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerout', onOut, true);
      window.removeEventListener('blur', onBlur);
    };
  }, [anchor]);

  const triggerHandlers = useCallback((getAnchor?: (current: HTMLElement) => HTMLElement | null): TraitPreviewTriggerHandlers => ({
    onPointerDown: (event) => {
      const type = event.pointerType === 'touch' ? 'touch' : event.pointerType === 'pen' ? 'pen' : 'mouse';
      lastPointerRef.current = type;
    },
    onPointerEnter: (event) => {
      if (event.pointerType !== 'touch') {
        previewPointerLeftDoc = false;
        lastPreviewPointer = { x: event.clientX, y: event.clientY };
      }
      const kind = previewTriggerKindForPointer(event.pointerType);
      const trigger = event.currentTarget;
      const target = getAnchor ? getAnchor(trigger) : trigger;
      openFrom(target, kind, trigger);
    },
    onPointerLeave: (event) => {
      if (event.pointerType === 'touch') return;
      lastPreviewPointer = { x: event.clientX, y: event.clientY };
      if (anchorRef.current) scheduleHoverClose();
    },
    onFocus: (event) => {
      const trigger = event.currentTarget;
      const kind = previewTriggerKindForFocus(lastPointerRef.current, focusVisible(trigger));
      if (!kind) return;
      const target = getAnchor ? getAnchor(trigger) : trigger;
      openFrom(target, kind, trigger);
    },
    onBlur: () => {
      close();
    },
    onKeyDown: (event) => {
      if (event.key === 'Escape' && anchorRef.current) {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    },
  }), [openFrom, close, scheduleHoverClose]);

  return { anchor, cardId, cardRef, openFrom, close, triggerHandlers };
}

export function TraitPreviewPortal({
  controller, ariaLabel, children,
}: {
  controller: TraitPreviewController;
  ariaLabel: string;
  children: ReactNode;
}) {
  const { anchor, cardRef, cardId } = controller;
  const [pos, setPos] = useState<TraitPreviewPosition | null>(null);

  useLayoutEffect(() => {
    if (!anchor) {
      setPos(null);
      return undefined;
    }
    const card = cardRef.current;
    if (!card) return undefined;
    const measure = () => {
      const rect = card.getBoundingClientRect();
      const next = computeTraitPreviewPosition({
        anchor,
        card: {
          width: rect.width || TRAIT_PREVIEW_CARD_WIDTH,
          height: Math.max(rect.height, card.scrollHeight) || 220,
        },
        viewport: { width: window.innerWidth, height: window.innerHeight },
      });
      setPos((prev) => (
        prev && prev.left === next.left && prev.top === next.top
          && prev.placement === next.placement && prev.maxHeight === next.maxHeight
          ? prev
          : next
      ));
    };
    measure();
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(measure);
      observer.observe(card);
    }
    return () => observer?.disconnect();
  }, [anchor, cardRef]);

  if (typeof document === 'undefined' || !anchor) return null;

  const style: CSSProperties = {
    position: 'fixed',
    left: pos?.left ?? 0,
    top: pos?.top ?? 0,
    width: `min(${TRAIT_PREVIEW_CARD_WIDTH}px, calc(100vw - 24px))`,
    maxHeight: pos?.maxHeight != null ? `${pos.maxHeight}px` : 'calc(100vh - 24px)',
    visibility: pos ? 'visible' : 'hidden',
    zIndex: 95,
    pointerEvents: 'none',
  };

  return createPortal(
    <div
      ref={cardRef}
      id={cardId}
      role="tooltip"
      aria-label={ariaLabel}
      className={`codex-trait-preview obs-panel obs-panel-3 obs-ornate is-${pos?.placement ?? 'bottom'}`}
      style={style}
    >
      {children}
    </div>,
    document.body,
  );
}

export interface TraitPreviewCreature {
  name: string;
  klass?: string | null;
  family?: string | null;
  race?: string | null;
  sprite?: string | null;
  realmDepth?: number | null;
}

export interface TraitPreviewCardProps {
  traitName: string;
  traitText?: string | null;
  creature?: TraitPreviewCreature | null;
  materialName?: string | null;
  materialId?: string | null;
  source?: TraitPreviewSourceInfo | null;
}

export function TraitPreviewCard({
  traitName, traitText, creature, materialName, materialId, source,
}: TraitPreviewCardProps) {
  const text = typeof traitText === 'string' && traitText.trim() ? traitText : null;
  const materialLabel = materialName || 'Not recorded';
  return (
    <div className="codex-preview">
      <div className="codex-preview-head">
        {creature ? (
          <div className="codex-preview-creature">
            <CreatureSprite
              name={creature.name}
              sprite={creature.sprite}
              klass={creature.klass}
              size="sm"
              className="codex-preview-sprite"
            />
            <div className="codex-preview-creature-text">
              <div className="codex-preview-creature-name">{creature.name}</div>
              <div className="codex-preview-creature-meta">
                {creature.klass ? <CodexClassBadge klass={creature.klass} /> : null}
                <span>{creature.family ? `${creature.family} family` : 'Family not documented'}</span>
                {creature.race ? (
                  <>
                    <span className="codex-dot" aria-hidden="true">·</span>
                    <span>{creature.race}</span>
                  </>
                ) : null}
                {creature.realmDepth != null ? (
                  <>
                    <span className="codex-dot" aria-hidden="true">·</span>
                    <span>RD {creature.realmDepth}</span>
                  </>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
        <div className="codex-preview-trait-head">
          <div className="codex-preview-trait-heading">
            <span className="codex-preview-kicker">{creature ? 'Innate trait' : 'Trait'}</span>
            <span className="codex-preview-trait-name">{traitName}</span>
          </div>
        </div>
      </div>

      <p className="codex-preview-text">
        {text
          ? renderCodexStatusText(text, { iconSize: 16 })
          : <span className="codex-preview-missing">Trait text is not documented.</span>}
      </p>

      <div className="codex-preview-meta">
        <span className="codex-preview-material">
          <CodexGameIcon
            kind="material"
            id={materialId || materialName || 'unknown'}
            size={22}
            label={materialLabel}
          />
          <span className="codex-preview-material-text">
            <span className="codex-preview-kicker">Material</span>
            <b>{materialLabel}</b>
          </span>
        </span>
        {source && source.tone !== 'unknown' ? (
          <span className={`codex-source-chip is-${source.tone}`}>
            {source.label}
          </span>
        ) : null}
      </div>
    </div>
  );
}

/* Floating trait preview for Codex list rows.
   Portaled to document.body (so overflow containers never clip it), fixed-positioned
   near the hovered/focused trigger, delayed on hover, and closed on leave/blur/Escape/scroll.
   The owning row keeps its own state so hovering one row never re-renders the list. */
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, FocusEvent as ReactFocusEvent, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode, RefObject } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUpRight, X } from 'lucide-react';
import { GameIcon } from '../../components/GameIcon';
import { CreatureSprite } from '../../components/ui';
import { renderStatusText } from '../../lib/statusText';
import { CodexClassBadge } from './CodexBits';
import {
  TRAIT_PREVIEW_CARD_WIDTH, TRAIT_PREVIEW_CLOSE_DELAY_MS,
  computeTraitPreviewPosition, previewTriggerKindForFocus, previewTriggerKindForPointer,
  traitPreviewOpenDelay,
  type TraitPreviewAnchor, type TraitPreviewPosition, type TraitPreviewSourceInfo,
  type TraitPreviewTriggerKind,
} from './codexTraitPreview';

export interface TraitPreviewTriggerHandlers {
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerEnter: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerLeave: () => void;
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
  scheduleClose: () => void;
  cancelClose: () => void;
  triggerHandlers: (getAnchor?: (current: HTMLElement) => HTMLElement | null) => TraitPreviewTriggerHandlers;
  cardHandlers: {
    onPointerEnter: () => void;
    onPointerLeave: () => void;
    onBlur: (event: ReactFocusEvent<HTMLDivElement>) => void;
    onKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => void;
  };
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
  const triggerElRef = useRef<HTMLElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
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

  const commitAnchor = useCallback(() => {
    const el = anchorElRef.current;
    if (!el || !el.isConnected) {
      anchorRef.current = null;
      setAnchor(null);
      return;
    }
    if (anchorRef.current) {
      const rect = el.getBoundingClientRect();
      const same = Math.abs(anchorRef.current.left - rect.left) < 0.5
        && Math.abs(anchorRef.current.top - rect.top) < 0.5
        && Math.abs(anchorRef.current.bottom - rect.bottom) < 0.5
        && Math.abs(anchorRef.current.right - rect.right) < 0.5;
      if (same) return;
    }
    const rect = el.getBoundingClientRect();
    const next: TraitPreviewAnchor = {
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
    };
    anchorRef.current = next;
    setAnchor(next);
  }, []);

  const close = useCallback(() => {
    clearOpenTimer();
    clearCloseTimer();
    anchorElRef.current = null;
    anchorRef.current = null;
    setAnchor((prev) => (prev == null ? prev : null));
  }, [clearOpenTimer, clearCloseTimer]);

  const cancelClose = useCallback(() => {
    clearCloseTimer();
  }, [clearCloseTimer]);

  const scheduleClose = useCallback(() => {
    clearOpenTimer();
    if (!anchorRef.current) return;
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      anchorElRef.current = null;
      anchorRef.current = null;
      setAnchor(null);
    }, TRAIT_PREVIEW_CLOSE_DELAY_MS);
  }, [clearOpenTimer, clearCloseTimer]);

  const openFrom = useCallback((
    el: HTMLElement | null,
    kind: TraitPreviewTriggerKind,
    triggerEl?: HTMLElement | null,
  ) => {
    const delay = traitPreviewOpenDelay(kind);
    if (delay == null) {
      close();
      return;
    }
    if (!el) return;
    clearCloseTimer();
    triggerElRef.current = triggerEl ?? el;
    if (anchorRef.current && anchorElRef.current === el) {
      clearOpenTimer();
      return;
    }
    clearOpenTimer();
    anchorElRef.current = el;
    if (delay === 0) {
      commitAnchor();
      return;
    }
    openTimerRef.current = window.setTimeout(() => {
      openTimerRef.current = null;
      commitAnchor();
    }, delay);
  }, [clearCloseTimer, clearOpenTimer, close, commitAnchor]);

  /* Escape closes the preview without reaching other handlers; scrolling/resizing closes it. */
  useEffect(() => {
    if (!anchor) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    const onScroll = (event: Event) => {
      const target = event.target;
      if (target instanceof Node && cardRef.current?.contains(target)) return;
      close();
    };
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
  }, []);

  const triggerHandlers = useCallback((getAnchor?: (current: HTMLElement) => HTMLElement | null): TraitPreviewTriggerHandlers => ({
    onPointerDown: (event) => {
      const type = event.pointerType === 'touch' ? 'touch' : event.pointerType === 'pen' ? 'pen' : 'mouse';
      lastPointerRef.current = type;
    },
    onPointerEnter: (event) => {
      const kind = previewTriggerKindForPointer(event.pointerType);
      const trigger = event.currentTarget;
      const target = getAnchor ? getAnchor(trigger) : trigger;
      openFrom(target, kind, trigger);
    },
    onPointerLeave: () => {
      scheduleClose();
    },
    onFocus: (event) => {
      const trigger = event.currentTarget;
      const kind = previewTriggerKindForFocus(lastPointerRef.current, focusVisible(trigger));
      if (!kind) return;
      const target = getAnchor ? getAnchor(trigger) : trigger;
      openFrom(target, kind, trigger);
    },
    onBlur: (event) => {
      const related = event.relatedTarget as Node | null;
      if (related && cardRef.current?.contains(related)) return;
      close();
    },
    onKeyDown: (event) => {
      if (event.key === 'Escape' && anchorRef.current) {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    },
  }), [openFrom, scheduleClose, close]);

  const cardHandlers = {
    onPointerEnter: () => {
      cancelClose();
    },
    onPointerLeave: () => {
      scheduleClose();
    },
    onBlur: (event: ReactFocusEvent<HTMLDivElement>) => {
      const related = event.relatedTarget as Node | null;
      if (related && (event.currentTarget.contains(related) || triggerElRef.current?.contains(related))) return;
      close();
    },
    onKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      close();
      triggerElRef.current?.focus?.({ preventScroll: true });
    },
  };

  return {
    anchor, cardId, cardRef, openFrom, close, scheduleClose, cancelClose,
    triggerHandlers, cardHandlers,
  };
}

export function TraitPreviewPortal({
  controller, ariaLabel, children,
}: {
  controller: TraitPreviewController;
  ariaLabel: string;
  children: ReactNode;
}) {
  const { anchor, cardRef, cardId, cardHandlers } = controller;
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
          height: rect.height || 220,
        },
        viewport: { width: window.innerWidth, height: window.innerHeight },
      });
      setPos((prev) => (
        prev && prev.left === next.left && prev.top === next.top && prev.placement === next.placement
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
    visibility: pos ? 'visible' : 'hidden',
    zIndex: 95,
  };

  return createPortal(
    <div
      ref={cardRef}
      id={cardId}
      role="dialog"
      aria-label={ariaLabel}
      className={`codex-trait-preview obs-panel obs-panel-3 obs-ornate is-${pos?.placement ?? 'bottom'}`}
      style={style}
      onPointerEnter={cardHandlers.onPointerEnter}
      onPointerLeave={cardHandlers.onPointerLeave}
      onBlur={cardHandlers.onBlur}
      onKeyDown={cardHandlers.onKeyDown}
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
  onOpenTrait?: () => void;
  onOpenCreature?: () => void;
  onClose?: () => void;
}

export function TraitPreviewCard({
  traitName, traitText, creature, materialName, materialId, source,
  onOpenTrait, onOpenCreature, onClose,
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
          {onClose ? (
            <button
              type="button"
              className="codex-preview-close"
              onClick={onClose}
              aria-label="Close trait preview"
            >
              <X size={13} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      <p className="codex-preview-text">
        {text
          ? renderStatusText(text, { iconSize: 16 })
          : <span className="codex-preview-missing">Trait text is not documented in this snapshot.</span>}
      </p>

      <div className="codex-preview-meta">
        <span className="codex-preview-material">
          <GameIcon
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
        {source ? (
          <span className={`codex-source-chip is-${source.tone}`} title="Trait text source">
            {source.label}
          </span>
        ) : null}
      </div>

      {(onOpenTrait || onOpenCreature) ? (
        <div className="codex-preview-actions">
          {onOpenTrait ? (
            <button type="button" className="codex-preview-action" onClick={onOpenTrait}>
              Open trait <ArrowUpRight size={12} aria-hidden="true" />
            </button>
          ) : null}
          {onOpenCreature ? (
            <button type="button" className="codex-preview-action" onClick={onOpenCreature}>
              Open creature <ArrowUpRight size={12} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

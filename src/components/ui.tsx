import React, { useEffect, useId, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { Confidence } from '../lib/types';
import { CLASS_SLUG, CONFIDENCE_HELP, CONFIDENCE_LABEL, classColor, initials } from '../lib/format';
import { sourceLabel } from '../lib/sourceLabels';
import { hasOpenMenu, isEscapeKeyEvent, isTopmostModalDialog } from '../lib/hotkeys';

export function Eyebrow({ children }: { children: React.ReactNode }) {
  return <div className="eyebrow">{children}</div>;
}

export function ClassBadge({ klass, muted = false }: { klass?: string | null; muted?: boolean }) {
  if (!klass) return null;
  const slug = CLASS_SLUG[klass] ?? 'unknown';
  return (
    <span className={`class-badge class-${slug}${muted ? ' is-muted' : ''}`}>
      <span className="class-glyph" aria-hidden="true">{klass[0]}</span>
      {klass}
    </span>
  );
}

export function ClassDot({ klass }: { klass?: string | null }) {
  if (!klass) return null;
  return <span className="class-dot" style={{ background: classColor(klass) }} aria-hidden="true" />;
}

export function ConfidenceBadge({
  confidence, evidence, small = false, help = true,
}: { confidence: Confidence; evidence?: unknown; small?: boolean; help?: boolean }) {
  const label = evidence !== undefined
    ? sourceLabel(evidence)
    : (CONFIDENCE_LABEL[confidence] ?? sourceLabel(confidence));
  return (
    <span className={`conf-badge conf-${confidence}${small ? ' is-small' : ''}`}>
      <span className="conf-mark" aria-hidden="true" />
      {label}
      {help ? <span className="sr-only">: {CONFIDENCE_HELP[confidence]}</span> : null}
    </span>
  );
}

export function CreatureSprite({
  name, sprite, klass, size = 'md', className = '',
}: { name?: string | null; sprite?: string | null; klass?: string | null; size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl'; className?: string }) {
  const [failed, setFailed] = React.useState(false);
  useEffect(() => { setFailed(false); }, [sprite]);
  const src = sprite ? `${import.meta.env.BASE_URL}${sprite.replace(/^\//, '')}` : null;
  const showImg = src && !failed;
  const style = { '--sprite-class': classColor(klass) } as React.CSSProperties;
  return (
    <span className={`sprite sprite-${size} ${className}`} style={style} data-klass={klass ?? undefined} aria-hidden="true">
      {showImg ? (
        <img src={src} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setFailed(true)} />
      ) : (
        <span className="sprite-fallback">{initials(name || '?')}</span>
      )}
    </span>
  );
}

export function StatusPill({
  tone = 'neutral', children,
}: {
  tone?: 'neutral' | 'gold' | 'red' | 'green' | 'blue' | 'violet';
  children: React.ReactNode;
  /** @deprecated Native `title` is never emitted; accepted for compatibility. */
  title?: string;
}) {
  return <span className={`pill pill-${tone}`}>{children}</span>;
}

export function EmptyState({
  icon, title, children, action,
}: { icon?: React.ReactNode; title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="empty-state">
      {icon && <div className="empty-icon">{icon}</div>}
      <div className="empty-title">{title}</div>
      {children && <div className="empty-body">{children}</div>}
      {action && <div className="empty-action">{action}</div>}
    </div>
  );
}

export function Button({
  children, variant = 'secondary', size = 'md', className = '', type = 'button', ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'gold'; size?: 'sm' | 'md' | 'lg' | 'icon' }) {
  return (
    <button type={type} className={`btn btn-${variant} btn-${size} ${className}`} {...rest}>
      {children}
    </button>
  );
}

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}

const FOCUSABLE_SELECTOR = [
  'a[href]', 'button:not([disabled])', 'input:not([disabled])', 'select:not([disabled])',
  'textarea:not([disabled])', '[tabindex]:not([tabindex="-1"])',
].join(',');

export function Modal({ open, onClose, title, subtitle, size = 'md', children, footer, className = '', bodyClassName = '' }: ModalProps) {
  const titleId = useId();
  const ref = useRef<HTMLDivElement>(null);
  const restoreRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  // Keep the dialog mounted for a brief spring exit after `open` flips false.
  const [render, setRender] = useState(open);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);
  useEffect(() => {
    if (open) {
      setRender(true);
      return;
    }
    if (!render) return;
    const timer = window.setTimeout(() => setRender(false), 160);
    return () => window.clearTimeout(timer);
  }, [open, render]);
  useEffect(() => {
    if (!open) return;
    // Remember what opened the dialog so focus returns there when it closes.
    restoreRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const card = ref.current;
    const focusables = () => (card
      ? Array.from(card.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter((el) => el.getClientRects().length > 0)
      : []);
    const timer = window.setTimeout(() => {
      if (!card || card.contains(document.activeElement)) return;
      // Prefer an explicit autofocus target, then the first field in the body, then the dialog itself.
      const preferred = card.querySelector<HTMLElement>('[data-autofocus]')
        ?? card.querySelector<HTMLElement>('.modal-body input:not([disabled]), .modal-body select:not([disabled]), .modal-body textarea:not([disabled])');
      (preferred ?? card).focus({ preventScroll: true });
    }, 0);
    const onKey = (e: KeyboardEvent) => {
      // Only the topmost dialog handles Esc/Tab; a context/menu popup or an inline
      // control that already handled Esc keeps priority over closing the dialog.
      if (!card || !isTopmostModalDialog(card) || hasOpenMenu()) return;
      if (isEscapeKeyEvent(e)) {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab' || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      const items = focusables();
      if (items.length === 0) {
        e.preventDefault();
        card.focus({ preventScroll: true });
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement as HTMLElement | null;
      const inside = !!active && card.contains(active);
      if (e.shiftKey) {
        if (!inside || active === first || active === card) {
          e.preventDefault();
          last.focus();
        }
      } else if (!inside || active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      const restore = restoreRef.current;
      restoreRef.current = null;
      if (restore && document.contains(restore)) {
        window.setTimeout(() => { if (document.contains(restore)) restore.focus({ preventScroll: true }); }, 0);
      }
    };
  }, [open]);
  const shown = open || render;
  const closing = !open && render;
  if (!shown) return null;
  return (
    <div
      className={`modal-layer${closing ? ' is-closing' : ''}`}
      role="presentation"
      data-state={closing ? 'closing' : 'open'}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div ref={ref} tabIndex={-1} className={`modal-card modal-${size} ${className}`} role="dialog" aria-modal="true" aria-labelledby={title ? titleId : undefined}>
        {(title || subtitle) && (
          <div className="modal-head">
            <div className="modal-title-wrap">
              {title && <h2 id={titleId} className="modal-title">{title}</h2>}
              {subtitle && <div className="modal-subtitle">{subtitle}</div>}
            </div>
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Close dialog"><X size={18} /></button>
          </div>
        )}
        <div className={`modal-body ${bodyClassName}`}>{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function clampStepperValue(value: number, min: number, max: number): number {
  const rounded = Math.round(Number.isFinite(value) ? value : min);
  return Math.max(min, Math.min(max, rounded));
}

/** Parse a typed draft into a whole number; empty/intermediate strings return null. */
export function parseStepperDraft(draft: string): number | null {
  const trimmed = draft.trim();
  if (!/^[+-]?\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Commit a draft on blur/Enter: invalid text keeps the current value, valid text is rounded + clamped. */
export function commitStepperDraft(draft: string, current: number, min: number, max: number): number {
  const parsed = parseStepperDraft(draft);
  if (parsed === null) return clampStepperValue(current, min, max);
  return clampStepperValue(parsed, min, max);
}

/** Arrow/button stepping from the visible draft (clamped) or the current committed value. */
export function stepStepperValue(current: number, draft: string, delta: number, min: number, max: number): number {
  const parsed = parseStepperDraft(draft);
  const base = parsed === null ? clampStepperValue(current, min, max) : clampStepperValue(parsed, min, max);
  return clampStepperValue(base + delta, min, max);
}

/** Allow clearing and partial numeric drafts while typing; negatives only when min < 0. */
export function isStepperDraftAllowed(draft: string, allowNegative = false): boolean {
  return allowNegative ? /^-?\d*$/.test(draft) : /^\d*$/.test(draft);
}

export function Stepper({
  value, min = 0, max = 99, onChange, ariaLabel, disabled = false,
}: { value: number; min?: number; max?: number; onChange: (v: number) => void; ariaLabel?: string; disabled?: boolean }) {
  const [draft, setDraft] = useState(() => String(value));

  // Keep the visible draft in sync with external changes (buttons, undo, parent resets).
  useEffect(() => { setDraft(String(value)); }, [value]);

  const commit = (raw: string) => {
    const next = commitStepperDraft(raw, value, min, max);
    setDraft(String(next));
    if (next !== value) onChange(next);
  };

  const stepBy = (delta: number) => {
    if (disabled) return;
    const next = stepStepperValue(value, draft, delta, min, max);
    setDraft(String(next));
    if (next !== value) onChange(next);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.defaultPrevented || e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      stepBy(1);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      stepBy(-1);
    } else if (e.key === 'Enter') {
      if (e.repeat) return;
      e.preventDefault();
      commit(draft);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setDraft(String(value));
    }
  };

  return (
    <div className={`stepper${disabled ? ' is-disabled' : ''}`} role="group" aria-label={ariaLabel}>
      <button type="button" onClick={() => stepBy(-1)} disabled={disabled || value <= min} aria-label="Decrease">−</button>
      <input
        type="text"
        inputMode="numeric"
        role="spinbutton"
        aria-valuenow={value}
        aria-valuemin={min}
        aria-valuemax={max}
        value={draft}
        disabled={disabled}
        aria-label={ariaLabel}
        autoComplete="off"
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => { if (isStepperDraftAllowed(e.target.value, min < 0)) setDraft(e.target.value); }}
        onBlur={() => commit(draft)}
        onKeyDown={onKeyDown}
      />
      <button type="button" onClick={() => stepBy(1)} disabled={disabled || value >= max} aria-label="Increase">+</button>
    </div>
  );
}

export function InlineSelect({
  value, onChange, children, ariaLabel, className = '', disabled = false,
}: { value: string; onChange: (v: string) => void; children: React.ReactNode; ariaLabel?: string; className?: string; disabled?: boolean }) {
  return (
    <select className={`select ${className}`} value={value} aria-label={ariaLabel} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
      {children}
    </select>
  );
}

export function Divider({ label }: { label?: string }) {
  if (!label) return <hr className="rule" />;
  return <div className="rule-labelled"><span>{label}</span></div>;
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

/* Foundation barrels: InfoTip + typography primitives are also exported here
   so feature agents can keep importing shared UI from components/ui. */
export { BodyText, InfoTip, Kicker, MetaText, measureViewport, useTipPosition } from './obsidian';
export type {
  BodyTextProps,
  InfoTipAction,
  InfoTipPlacement,
  InfoTipProps,
  InfoTipState,
  InfoTipVariant,
  KickerProps,
  MetaTextProps,
  TipLayout,
  TipPosition,
  TipPositionInput,
  TipRect,
  TipViewport,
  UseTipPositionOptions,
} from './obsidian';

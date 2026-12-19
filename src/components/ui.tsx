import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import type { Confidence } from '../lib/types';
import { CLASS_SLUG, CONFIDENCE_HELP, CONFIDENCE_LABEL, classColor, initials } from '../lib/format';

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

export function ConfidenceBadge({ confidence, small = false, help = true }: { confidence: Confidence; small?: boolean; help?: boolean }) {
  const label = CONFIDENCE_LABEL[confidence] ?? confidence;
  return (
    <span className={`conf-badge conf-${confidence}${small ? ' is-small' : ''}`} title={help ? CONFIDENCE_HELP[confidence] : undefined}>
      <span className="conf-mark" aria-hidden="true" />
      {label}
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
    <span className={`sprite sprite-${size} ${className}`} style={style} aria-hidden="true">
      {showImg ? (
        <img src={src} alt="" loading="lazy" draggable={false} onError={() => setFailed(true)} />
      ) : (
        <span className="sprite-fallback">{initials(name || '?')}</span>
      )}
    </span>
  );
}

export function StatusPill({ tone = 'neutral', children, title }: { tone?: 'neutral' | 'gold' | 'red' | 'green' | 'blue' | 'violet'; children: React.ReactNode; title?: string }) {
  return <span className={`pill pill-${tone}`} title={title}>{children}</span>;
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
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);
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
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab' || !card) return;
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
  if (!open) return null;
  return (
    <div className="modal-layer" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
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

export function Stepper({
  value, min = 0, max = 99, onChange, ariaLabel, disabled = false,
}: { value: number; min?: number; max?: number; onChange: (v: number) => void; ariaLabel?: string; disabled?: boolean }) {
  const clamp = (v: number) => Math.max(min, Math.min(max, v));
  return (
    <div className={`stepper${disabled ? ' is-disabled' : ''}`} role="group" aria-label={ariaLabel}>
      <button type="button" onClick={() => onChange(clamp(value - 1))} disabled={disabled || value <= min} aria-label="Decrease">−</button>
      <input
        type="number"
        value={value}
        min={min}
        max={max}
        disabled={disabled}
        aria-label={ariaLabel}
        onChange={(e) => { const n = Number(e.target.value); if (!Number.isNaN(n)) onChange(clamp(Math.round(n))); }}
      />
      <button type="button" onClick={() => onChange(clamp(value + 1))} disabled={disabled || value >= max} aria-label="Increase">+</button>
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

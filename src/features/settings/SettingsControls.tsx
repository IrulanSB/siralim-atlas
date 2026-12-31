import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { InfoTip as SharedInfoTip } from '../../components/InfoTip';
import { isEscapeKeyEvent } from '../../lib/hotkeys';

/* --------------------------------------------------------------------------
   InfoTip — thin settings wrapper around the shared accessible InfoTip
   -------------------------------------------------------------------------- */

export interface InfoTipProps {
  /** Short accessible label describing the setting ("More about …"). */
  label: string;
  children: ReactNode;
  side?: 'top' | 'bottom';
}

export function InfoTip({ label, children, side = 'bottom' }: InfoTipProps) {
  return (
    // Capture-phase preventDefault keeps InfoTip triggers inside <label> wrappers from toggling
    // the surrounding checkbox/select when the tip is tapped.
    <span
      className="settings-infotip-host"
      onClickCapture={(e) => {
        const target = e.target as Element | null;
        if (target && typeof target.closest === 'function' && target.closest('.info-tip-trigger')) {
          e.preventDefault();
        }
      }}
    >
      <SharedInfoTip content={children} label={`More about ${label}`} placement={side} />
    </span>
  );
}

/* --------------------------------------------------------------------------
   Section header — 13px heading + one-line helper + InfoTip + actions
   -------------------------------------------------------------------------- */

export interface SettingsSectionHeaderProps {
  icon: ReactNode;
  title: string;
  titleId: string;
  helper: string;
  tip?: ReactNode;
  actions?: ReactNode;
}

export function SettingsSectionHeader({ icon, title, titleId, helper, tip, actions }: SettingsSectionHeaderProps) {
  return (
    <header className="settings-section-header">
      <div className="settings-section-top">
        <div className="settings-section-heading">
          <span className="settings-section-icon" aria-hidden="true">{icon}</span>
          <h2 id={titleId}>{title}</h2>
          {tip ? <InfoTip label={title}>{tip}</InfoTip> : null}
        </div>
        {actions ? <div className="settings-section-actions">{actions}</div> : null}
      </div>
      <p className="settings-helper">{helper}</p>
    </header>
  );
}

/* --------------------------------------------------------------------------
   NumberSettingField
   -------------------------------------------------------------------------- */

export interface NumberSettingFieldProps {
  label: string;
  value: number | null;
  min: number;
  max: number;
  onCommit: (value: number | null) => void;
  allowBlank?: boolean;
  placeholder?: string;
  info?: ReactNode;
  disabled?: boolean;
  step?: number;
}

/**
 * Compact numeric input that shows a local draft while typing, commits clamped values as you
 * type (via the caller's normalizer), and restores the clamped value on blur.
 */
export function NumberSettingField({
  label, value, min, max, onCommit, allowBlank = false, placeholder, info, disabled = false,
}: NumberSettingFieldProps) {
  const [draft, setDraft] = useState(value == null ? '' : String(value));
  const focused = useRef(false);

  useEffect(() => {
    if (!focused.current) setDraft(value == null ? '' : String(value));
  }, [value]);

  const clampDraft = useCallback((raw: string): number | null => {
    const trimmed = raw.trim();
    if (trimmed === '') return allowBlank ? null : min;
    const n = Number(trimmed);
    if (!Number.isFinite(n)) return allowBlank ? null : min;
    return Math.max(min, Math.min(max, Math.round(n)));
  }, [allowBlank, min, max]);

  const handleChange = (raw: string) => {
    setDraft(raw);
    const trimmed = raw.trim();
    if (trimmed === '') {
      if (allowBlank) onCommit(null);
      return;
    }
    const n = Number(trimmed);
    if (!Number.isFinite(n)) return;
    onCommit(Math.max(min, Math.min(max, Math.round(n))));
  };

  const commitOnBlur = () => {
    focused.current = false;
    const next = clampDraft(draft);
    onCommit(next);
    setDraft(next == null ? '' : String(next));
  };

  return (
    <label className="settings-field">
      <span className="settings-field-label">
        {label}
        {info ? <InfoTip label={label}>{info}</InfoTip> : null}
      </span>
      <input
        type="number"
        className="input settings-num"
        inputMode="numeric"
        min={min}
        max={max}
        value={draft}
        placeholder={placeholder}
        disabled={disabled}
        aria-label={label}
        onFocus={() => { focused.current = true; }}
        onChange={(e) => handleChange(e.target.value)}
        onBlur={commitOnBlur}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.repeat) e.currentTarget.blur();
        }}
      />
    </label>
  );
}

/* --------------------------------------------------------------------------
   InlineConfirm — two-step confirm; Escape cancels the open confirm first
   -------------------------------------------------------------------------- */

export interface InlineConfirmProps {
  label: ReactNode;
  question: string;
  confirmLabel?: string;
  onConfirm: () => void | Promise<void>;
  disabled?: boolean;
  busy?: boolean;
  tone?: 'danger' | 'ghost';
  ariaLabel?: string;
  /** Controlled open state (optional). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function InlineConfirm({
  label, question, confirmLabel = 'Confirm', onConfirm, disabled = false, busy = false,
  tone = 'danger', ariaLabel, open, onOpenChange,
}: InlineConfirmProps) {
  const isControlled = open !== undefined;
  const [innerOpen, setInnerOpen] = useState(false);
  const [working, setWorking] = useState(false);
  const confirming = isControlled ? open : innerOpen;
  const setConfirming = useCallback((next: boolean) => {
    if (!isControlled) setInnerOpen(next);
    onOpenChange?.(next);
  }, [isControlled, onOpenChange]);

  useEffect(() => {
    if (!confirming) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (!isEscapeKeyEvent(e)) return;
      // Capture phase: cancel the inline confirm before any page/modal Escape handling.
      e.preventDefault();
      e.stopPropagation();
      setConfirming(false);
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [confirming, setConfirming]);

  if (!confirming) {
    return (
      <button
        type="button"
        className={`btn btn-sm ${tone === 'danger' ? 'btn-danger' : 'btn-ghost'}`}
        disabled={disabled || busy}
        aria-label={ariaLabel}
        onClick={() => setConfirming(true)}
      >
        {label}
      </button>
    );
  }

  const handleConfirm = () => {
    if (working || busy) return;
    setWorking(true);
    void Promise.resolve(onConfirm()).finally(() => {
      setWorking(false);
      setConfirming(false);
    });
  };

  return (
    <span className="settings-confirm-inline" role="group" aria-label={question}>
      <span className="settings-confirm-q">{question}</span>
      <button
        type="button"
        className="btn btn-sm btn-danger"
        disabled={busy || working}
        onClick={handleConfirm}
      >
        {busy || working ? 'Working…' : confirmLabel}
      </button>
      <button
        type="button"
        className="btn btn-sm btn-ghost"
        disabled={busy || working}
        onClick={() => setConfirming(false)}
      >
        Cancel
      </button>
    </span>
  );
}

/* --------------------------------------------------------------------------
   UndoToast — bottom toast with Undo + dismiss
   -------------------------------------------------------------------------- */

export interface SettingsToastInput {
  message: string;
  undo?: () => void;
}

export interface SettingsToastState extends SettingsToastInput {
  id: number;
}

export interface UndoToastProps {
  toast: SettingsToastState | null;
  onUndo: () => void;
  onDismiss: () => void;
  timeoutMs?: number;
}

export function UndoToast({ toast, onUndo, onDismiss, timeoutMs = 9000 }: UndoToastProps) {
  const toastId = toast?.id ?? null;
  useEffect(() => {
    if (toastId == null) return undefined;
    const timer = window.setTimeout(() => onDismiss(), timeoutMs);
    return () => window.clearTimeout(timer);
  }, [toastId, onDismiss, timeoutMs]);

  if (!toast) return null;
  return (
    <div className="settings-toast" role="status" aria-live="polite">
      <span className="settings-toast-msg">{toast.message}</span>
      {toast.undo ? (
        <button type="button" className="btn btn-sm settings-toast-undo" onClick={onUndo}>
          Undo
        </button>
      ) : null}
      <button type="button" className="settings-toast-close" onClick={onDismiss} aria-label="Dismiss notification">
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

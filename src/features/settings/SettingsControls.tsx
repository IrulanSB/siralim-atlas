import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

/** Brief inline "Saved" feedback used by every settings section (no Apply button). */
export function useSavedPulse(timeoutMs = 1600): { saved: boolean; markSaved: () => void } {
  const [saved, setSaved] = useState(false);
  const timer = useRef<number | null>(null);
  const markSaved = useCallback(() => {
    setSaved(true);
    if (timer.current != null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      setSaved(false);
      timer.current = null;
    }, timeoutMs);
  }, [timeoutMs]);
  useEffect(() => () => {
    if (timer.current != null) window.clearTimeout(timer.current);
  }, []);
  return { saved, markSaved };
}

export function SavedBadge({ saved }: { saved: boolean }) {
  return (
    <span className={`settings-saved${saved ? ' is-on' : ''}`} role="status" aria-live="polite">
      {saved ? 'Saved' : ''}
    </span>
  );
}

export interface NumberSettingFieldProps {
  label: string;
  value: number | null;
  min: number;
  max: number;
  onCommit: (value: number | null) => void;
  allowBlank?: boolean;
  placeholder?: string;
  title?: string;
  disabled?: boolean;
  step?: number;
}

/**
 * Compact numeric input that shows a local draft while typing, commits clamped values as you
 * type (via the caller's normalizer), and restores the clamped value on blur.
 */
export function NumberSettingField({
  label, value, min, max, onCommit, allowBlank = false, placeholder, title, disabled = false,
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
    <label className="settings-field" title={title}>
      <span>{label}</span>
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
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      />
    </label>
  );
}

export interface InlineConfirmProps {
  label: ReactNode;
  question: string;
  confirmLabel?: string;
  onConfirm: () => void | Promise<void>;
  disabled?: boolean;
  busy?: boolean;
  tone?: 'danger' | 'ghost';
  ariaLabel?: string;
  title?: string;
}

/** Small inline two-step confirm (no modal) for clearing one data group or deleting a preset. */
export function InlineConfirm({
  label, question, confirmLabel = 'Confirm', onConfirm, disabled = false, busy = false,
  tone = 'danger', ariaLabel, title,
}: InlineConfirmProps) {
  const [confirming, setConfirming] = useState(false);

  if (!confirming) {
    return (
      <button
        type="button"
        className={`btn btn-sm ${tone === 'danger' ? 'btn-danger' : 'btn-ghost'}`}
        disabled={disabled || busy}
        aria-label={ariaLabel}
        title={title}
        onClick={() => setConfirming(true)}
      >
        {label}
      </button>
    );
  }

  return (
    <span className="settings-confirm-inline" role="group" aria-label={question}>
      <span className="settings-confirm-q">{question}</span>
      <button
        type="button"
        className="btn btn-sm btn-danger"
        disabled={busy}
        onClick={() => { void Promise.resolve(onConfirm()).finally(() => setConfirming(false)); }}
      >
        {busy ? 'Working…' : confirmLabel}
      </button>
      <button
        type="button"
        className="btn btn-sm btn-ghost"
        disabled={busy}
        onClick={() => setConfirming(false)}
      >
        Cancel
      </button>
    </span>
  );
}

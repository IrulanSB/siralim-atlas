import { useId } from 'react';
import type { CSSProperties } from 'react';
import { Pencil } from 'lucide-react';
import './notefield.css';

export interface NoteFieldProps {
  /** Current note text (controlled). */
  value: string;
  onChange: (next: string) => void;
  /** Visible + accessible label, e.g. "Artifact note" or "Slot 01 note". */
  label: string;
  placeholder?: string;
  rows?: number;
  maxLength?: number;
  /** One-line compact presentation for grid boxes and cards. */
  compact?: boolean;
  /** Hide the visible label when surrounding UI already names the item (aria-label still used). */
  hideLabel?: boolean;
  hint?: string;
  className?: string;
  id?: string;
  disabled?: boolean;
  /** Optional char count visibility (defaults on for non-compact fields). */
  showCount?: boolean;
}

/**
 * Shared inline note editor used by Workbench boxes, Inspector item details and Submit,
 * so every note writes to the same build fields (`Build.itemNotes`, legacy mirrors, build.notes).
 */
export function NoteField({
  value,
  onChange,
  label,
  placeholder = 'Add a note…',
  rows,
  maxLength = 500,
  compact = false,
  hideLabel = false,
  hint,
  className = '',
  id,
  disabled = false,
  showCount,
}: NoteFieldProps) {
  const uid = useId();
  const inputId = id ?? `notefield-${uid.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const count = value.length;
  const withCount = showCount ?? !compact;
  const rowsCount = rows ?? (compact ? 1 : 3);
  const style = compact ? ({ '--nf-rows': rowsCount } as CSSProperties) : undefined;

  return (
    <div className={`notefield${compact ? ' is-compact' : ''}${className ? ` ${className}` : ''}`}>
      {!hideLabel ? (
        <label className="notefield-label" htmlFor={inputId}>
          <Pencil size={11} aria-hidden="true" />
          <span>{label}</span>
          {withCount ? <span className="notefield-count">{count}/{maxLength}</span> : null}
        </label>
      ) : null}
      <textarea
        id={inputId}
        className="notefield-input"
        rows={rowsCount}
        value={value}
        maxLength={maxLength}
        placeholder={placeholder}
        aria-label={hideLabel ? label : undefined}
        disabled={disabled}
        spellCheck
        style={style}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
            e.preventDefault();
            e.stopPropagation();
            e.currentTarget.blur();
          }
        }}
      />
      {hint ? <p className="notefield-hint">{hint}</p> : null}
    </div>
  );
}

export default NoteField;

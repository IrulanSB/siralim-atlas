import { AlertTriangle, Check, FileText } from 'lucide-react';
import type { MacroImportPreview } from '../../lib/macroImport';
import { MACRO_NAME_MAX } from '../../lib/macros';
import './macroBuilder.css';

export interface MacroImportPanelProps {
  preview: MacroImportPreview;
  nameOverrides: Record<number, string>;
  onNameChange: (blockIndex: number, name: string) => void;
  /** When provided, renders an editable source textarea above the preview. */
  value?: string;
  onValueChange?: (next: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  rows?: number;
}

/**
 * Shared editable macro import preview: per-line OK/unresolved results, editable macro
 * names and structural cap messages. Used by the MacroBuilder import panel, the Home
 * import modal and the `#/macro/import/SAM1…` route.
 */
export function MacroImportPanel({
  preview, nameOverrides, onNameChange, value, onValueChange, placeholder, ariaLabel, rows = 5,
}: MacroImportPanelProps) {
  const { counts } = preview;
  return (
    <div className="wbm-import-preview" data-macro-import-preview data-import-kind={preview.kind}>
      {onValueChange ? (
        <textarea
          className="input wbm-import-source obs-field"
          rows={rows}
          value={value ?? ''}
          onChange={(event) => onValueChange(event.target.value)}
          placeholder={placeholder ?? 'Paste Copy-Macro text (name line + lines starting with “If …”) or an SAM1 code/link…'}
          aria-label={ariaLabel ?? 'Paste macro text, SAM1 code or link'}
          spellCheck={false}
        />
      ) : null}

      {preview.error ? (
        <div className="form-error" role="alert">
          <AlertTriangle size={13} aria-hidden="true" /> {preview.error}
        </div>
      ) : preview.kind === 'empty' ? (
        <p className="wbm-import-hint">
          Paste Copy-Macro text (a macro name line, then lines starting with “If …”) or an SAM1 share code/link.
          Lines starting with # are ignored.
        </p>
      ) : (
        <>
          <p className="wbm-import-summary" role="status">
            {preview.kind === 'share' ? 'SAM1 share code · ' : ''}
            {counts.macros} macro{counts.macros === 1 ? '' : 's'} · {counts.ok} of {counts.lines} line{counts.lines === 1 ? '' : 's'} ready
            {counts.unresolved > 0 ? ` · ${counts.unresolved} unresolved` : ''}
          </p>
          {preview.errors.length > 0 ? (
            <ul className="wbm-import-notes is-warn">
              {preview.errors.map((error) => <li key={error}>{error}</li>)}
            </ul>
          ) : null}
          {preview.warnings.length > 0 ? (
            <ul className="wbm-import-notes is-warn">
              {preview.warnings.map((warning) => <li key={warning}>{warning}</li>)}
            </ul>
          ) : null}

          {preview.blocks.length === 0 ? (
            <p className="wbm-import-hint">No macro name or command lines were found in that text.</p>
          ) : (
            <div className="wbm-import-blocks">
              {preview.blocks.map((block) => {
                const name = nameOverrides[block.index] ?? block.name;
                return (
                  <section
                    key={`${block.index}:${block.source}`}
                    className={`wbm-import-block${block.macro ? '' : ' is-unusable'}`}
                    data-import-block={block.index}
                  >
                    <div className="wbm-import-block-head">
                      <label className="wbm-field-label" htmlFor={`mb-import-name-${block.index}`}>Macro {block.index + 1} name</label>
                      <input
                        id={`mb-import-name-${block.index}`}
                        className="input wbm-import-name"
                        type="text"
                        value={name}
                        maxLength={MACRO_NAME_MAX}
                        onChange={(event) => onNameChange(block.index, event.target.value)}
                        aria-label={`Imported macro ${block.index + 1} name`}
                        spellCheck={false}
                      />
                      <span className={`mini-tag ${block.macro ? 'mini-gold' : 'mini-warning'}`}>
                        {block.macro
                          ? `${block.macro.lines.length} line${block.macro.lines.length === 1 ? '' : 's'} to add`
                          : 'Not imported'}
                      </span>
                    </div>
                    {block.lines.length === 0 ? (
                      <p className="wbm-import-line is-ok">
                        <span className="wbm-import-line-no" aria-hidden="true">—</span>
                        <span className="wbm-import-line-body"><FileText size={11} aria-hidden="true" /> Empty macro (no lines yet).</span>
                      </p>
                    ) : (
                      <ul className="wbm-import-lines">
                        {block.lines.map((line) => (
                          <li
                            key={line.lineNumber}
                            className={`wbm-import-line is-${line.status}`}
                            data-import-line={line.lineNumber}
                            data-import-status={line.status}
                          >
                            <span className="wbm-import-line-no" aria-hidden="true">{line.lineNumber}</span>
                            <span className="wbm-import-line-body">
                              <span className="wbm-import-line-status">
                                {line.status === 'ok'
                                  ? <><Check size={11} aria-hidden="true" /> OK</>
                                  : <><AlertTriangle size={11} aria-hidden="true" /> Unresolved</>}
                              </span>
                              <code>{line.text ?? line.raw}</code>
                              {line.status === 'unresolved' && line.error ? (
                                <span className="wbm-import-line-error">{line.error}</span>
                              ) : null}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                );
              })}
            </div>
          )}
          {preview.kind === 'text' && counts.unresolved > 0 ? (
            <p className="wbm-import-hint">
              Unresolved lines are skipped on import. Edit the text above to fix the wording, then the preview updates.
            </p>
          ) : null}
          {preview.kind === 'share' && counts.unresolved > 0 ? (
            <p className="wbm-import-hint">
              Incomplete lines in a shared code are kept as planning state; finish them in the Macro builder after import.
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}

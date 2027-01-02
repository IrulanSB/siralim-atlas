import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, ChevronRight, Puzzle, Search, X } from 'lucide-react';
import { useAppData } from '../../lib/data';
import {
  buildRiddleIndex, solveRiddleInput, type RiddleAnswerRow, type RiddleSolveResult,
} from '../../lib/riddleSolver';
import { sourceLabel, sourceTone } from '../../lib/sourceLabels';
import { InfoTip } from '../../components/InfoTip';
import {
  menuItem, menuSeparator, useContextMenu, useContextMenuDelegation, type ContextMenuEntry,
} from '../../components/ContextMenu';
import { copyTextToClipboard } from '../../lib/submissions';
import { Kbd } from '../../components/obsidian';
import { Modal } from '../../components/ui';
import './riddleSolverModal.css';

const EMPTY_RESULT: RiddleSolveResult = {
  raw: '', cleaned: '', parseStatus: 'empty', parsed: null, answer: null, subjectIssue: null,
  unknownRiddle: false, keyword: null, related: null,
};

const EXAMPLES = [
  'What class does the Imp Bishop belong to?',
  'Venedon rules over which Realm?',
  'Which god rules over Caustic Reactor?',
  'What class does the Rupture spell belong to?',
] as const;

export interface RiddleSolverModalProps {
  open: boolean;
  onClose: () => void;
}

function SourceTag({ value, label }: { value: unknown; label?: string }) {
  const tone = sourceTone(value);
  return (
    <span className={`riddle-source is-${tone}`}>
      <span className="riddle-source-dot" aria-hidden="true" />
      {label ?? sourceLabel(value)}
    </span>
  );
}

function selectableRowsFor(result: RiddleSolveResult): { rows: RiddleAnswerRow[]; kind: 'answer' | 'keyword' | 'related' } {
  if (result.answer) return { rows: [result.answer], kind: 'answer' };
  if (result.related && result.related.rows.length > 0) return { rows: result.related.rows, kind: 'related' };
  if (result.keyword && result.keyword.rows.length > 0) return { rows: result.keyword.rows, kind: 'keyword' };
  return { rows: [], kind: 'keyword' };
}

function RiddleRow({
  row, id, active, onActivate, onNavigate,
}: {
  row: RiddleAnswerRow;
  id: string;
  active: boolean;
  onActivate: () => void;
  onNavigate: () => void;
}) {
  const copyValue = `${row.entityName} — ${row.factLabel}: ${row.answer}`;
  return (
    <Link
      id={id}
      to={row.href}
      role="option"
      aria-selected={active}
      className={`riddle-row${active ? ' is-active' : ''}`}
      data-riddle-href={row.href}
      data-riddle-copy={copyValue}
      data-riddle-answer={row.answer}
      data-riddle-entity={row.entityName}
      onMouseMove={onActivate}
      onFocus={onActivate}
      onClick={onNavigate}
    >
      <span className="riddle-row-main">
        <span className="riddle-kind">{row.entityLabel}</span>
        <strong className="riddle-entity">{row.entityName}</strong>
        <span className="riddle-arrow" aria-hidden="true">→</span>
        <span className="riddle-row-answer">{row.answerLabel}</span>
      </span>
      <span className="riddle-row-side">
        <SourceTag value={row.sourceToken === 'both' ? 'game+wiki' : row.source} label={row.source} />
        <span className="riddle-row-open">Codex <ChevronRight size={11} aria-hidden="true" /></span>
      </span>
    </Link>
  );
}

export function RiddleSolverModal({ open, onClose }: RiddleSolverModalProps) {
  const { data } = useAppData();
  const navigate = useNavigate();
  const index = useMemo(() => buildRiddleIndex(data), [data]);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const rawId = useId();
  const idBase = rawId.replace(/[^a-zA-Z0-9_-]/g, '') || 'riddle';
  const listId = `${idBase}-list`;
  const menu = useContextMenu();
  const clearInput = () => {
    setQuery('');
    setActive(0);
    inputRef.current?.focus({ preventScroll: true });
  };

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActive(0);
  }, [open]);

  const result = useMemo(
    () => (query.trim() ? solveRiddleInput(index, query) : EMPTY_RESULT),
    [index, query],
  );
  const selection = useMemo(() => selectableRowsFor(result), [result]);
  const rows = selection.rows;
  const activeIndex = rows.length > 0 ? Math.min(Math.max(active, 0), rows.length - 1) : -1;

  useEffect(() => {
    if (!open || activeIndex < 0) return;
    const el = document.getElementById(`${idBase}-opt-${activeIndex}`);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [open, activeIndex, query, idBase]);

  useEffect(() => {
    setActive(0);
  }, [query]);

  const go = (row: RiddleAnswerRow | undefined) => {
    if (!row) return;
    onClose();
    navigate(row.href);
  };

  const onInputKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (rows.length === 0) return;
      e.preventDefault();
      setActive((prev) => {
        const cur = Math.min(Math.max(prev, 0), rows.length - 1);
        return e.key === 'ArrowDown' ? (cur + 1) % rows.length : (cur - 1 + rows.length) % rows.length;
      });
      return;
    }
    if (e.key === 'Enter') {
      if (rows.length === 0 || e.repeat) return;
      e.preventDefault();
      go(rows[activeIndex]);
    }
  };

  const fillExample = (text: string) => {
    setQuery(text);
    setActive(0);
    requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
  };

  const keywordHeading = (res: RiddleSolveResult): string => {
    if (!res.keyword) return '';
    const q = res.cleaned;
    if (res.unknownRiddle) return 'Keyword matches from that riddle';
    if (res.keyword.exact) return res.keyword.total > 1 ? `Multiple matches for “${q}”` : `Match for “${q}”`;
    return `Closest matches for “${q}”`;
  };

  const ctx = useContextMenuDelegation(menu, (target) => {
    if (target.closest('input,textarea,select,label')) return null;
    const example = target.closest<HTMLElement>('.riddle-example');
    if (example) {
      const text = example.textContent?.trim() ?? '';
      if (!text) return null;
      return {
        label: 'Example actions',
        anchor: example,
        items: [
          menuItem('riddle-example-use', 'Use this example', () => fillExample(text)),
          menuItem('riddle-example-copy', 'Copy example', () => { void copyTextToClipboard(text); }),
        ],
      };
    }
    const row = target.closest<HTMLElement>('.riddle-row, .riddle-answer-card');
    if (row) {
      const href = row.dataset.riddleHref ?? '';
      const copyValue = row.dataset.riddleCopy ?? '';
      const answer = row.dataset.riddleAnswer ?? '';
      const entity = row.dataset.riddleEntity ?? '';
      const riddleText = (result.raw || query || '').trim();
      const items: ContextMenuEntry[] = [];
      if (href) {
        items.push(menuItem('riddle-open-codex', 'Open in Codex', () => {
          onClose();
          navigate(href);
        }));
      }
      if (answer) items.push(menuItem('riddle-copy-answer', 'Copy answer', () => { void copyTextToClipboard(copyValue || answer); }));
      if (entity) items.push(menuItem('riddle-copy-entity', 'Copy entity name', () => { void copyTextToClipboard(entity); }));
      if (riddleText) items.push(menuItem('riddle-copy-text', 'Copy riddle text', () => { void copyTextToClipboard(riddleText); }));
      if (query) {
        items.push(menuSeparator('riddle-sep'));
        items.push(menuItem('riddle-clear', 'Clear input', clearInput));
      }
      if (items.length === 0) return null;
      return { label: entity ? `Answer actions: ${entity}` : 'Riddle actions', anchor: row, items };
    }
    const region = target.closest<HTMLElement>('.riddle-detected, .riddle-answer, .riddle-results, .riddle-notice, .riddle-empty, .riddle-hint');
    if (region) {
      const riddleText = (result.raw || query || '').trim();
      const items: ContextMenuEntry[] = [];
      const answer = result.answer;
      if (answer) {
        items.push(menuItem('riddle-region-copy-answer', 'Copy answer', () => {
          void copyTextToClipboard(`${answer.entityName} — ${answer.factLabel}: ${answer.answer}`);
        }));
      }
      if (riddleText) items.push(menuItem('riddle-region-copy-text', 'Copy riddle text', () => { void copyTextToClipboard(riddleText); }));
      if (query) {
        if (items.length > 0) items.push(menuSeparator('riddle-region-sep'));
        items.push(menuItem('riddle-region-clear', 'Clear input', clearInput));
      }
      if (items.length === 0) return null;
      return { label: 'Riddle actions', anchor: region, items };
    }
    return null;
  });

  const renderKeywordList = (res: RiddleSolveResult, kind: 'keyword' | 'related') => {
    const kw = kind === 'related' ? res.related : res.keyword;
    if (!kw || kw.rows.length === 0) return null;
    const heading = kind === 'related'
      ? `Related matches for “${res.parsed?.subject ?? res.cleaned}” (not a ${res.parsed?.subjectKind ?? 'subject'} answer)`
      : keywordHeading(res);
    return (
      <section className="riddle-results" aria-label={heading}>
        <div className="riddle-results-head">
          <span className="riddle-results-title">{heading}</span>
          {kw.total > kw.rows.length && (
            <span className="riddle-count">Showing {kw.rows.length} of {kw.total}</span>
          )}
        </div>
        <div className="riddle-list" role="listbox" id={listId} aria-label={heading}>
          {kw.rows.map((row, i) => {
            const absIndex = kind === 'keyword' || kind === 'related' ? i : i;
            return (
              <RiddleRow
                key={row.id}
                id={`${idBase}-opt-${absIndex}`}
                row={row}
                active={activeIndex === absIndex}
                onActivate={() => setActive(absIndex)}
                onNavigate={onClose}
              />
            );
          })}
        </div>
      </section>
    );
  };

  const answer = result.answer;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={(
        <span className="riddle-title">
          <Puzzle size={14} aria-hidden="true" />
          Riddle solver
          <InfoTip
            content="Answers the four Riddle Dwarf templates from Siralim Ultimate 2.0 game data."
            label="About the Riddle solver"
            placement="bottom"
          />
        </span>
      )}
      subtitle="Paste a riddle or type a creature, spell, god or realm"
      size="md"
      className="riddle-modal"
      bodyClassName="riddle-modal-body"
      footer={(
        <div className="riddle-foot">
          <span className="riddle-foot-hint"><Kbd>↑</Kbd><Kbd>↓</Kbd> select</span>
          <span className="riddle-foot-hint"><Kbd>Enter</Kbd> open Codex</span>
          <span className="riddle-foot-hint"><Kbd>Esc</Kbd> close</span>
          <span className="riddle-foot-note"><Kbd>Alt</Kbd>+<Kbd>R</Kbd> anywhere</span>
        </div>
      )}
    >
      <div className="riddle-content" {...ctx}>
      <div className="riddle-search">
        <Search size={14} aria-hidden="true" />
        <input
          ref={inputRef}
          data-autofocus
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onInputKeyDown}
          placeholder="Paste a Riddle Dwarf riddle or type a name…"
          aria-label="Paste a riddle or type a creature, spell, god or realm name"
          role="combobox"
          aria-expanded={rows.length > 0}
          aria-controls={listId}
          aria-activedescendant={activeIndex >= 0 ? `${idBase}-opt-${activeIndex}` : undefined}
          aria-autocomplete="list"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
        />
        {query && (
          <button
            type="button"
            className="riddle-clear"
            aria-label="Clear input"
            onClick={clearInput}
          >
            <X size={14} aria-hidden="true" />
          </button>
        )}
      </div>

      {result.parseStatus === 'empty' && (
        <div className="riddle-empty">
          <p className="riddle-lead">Paste a riddle or type a name.</p>
          <div className="riddle-examples" aria-label="Example riddles">
            {EXAMPLES.map((example) => (
              <button key={example} type="button" className="riddle-example" onClick={() => fillExample(example)}>
                {example}
              </button>
            ))}
          </div>
          <p className="riddle-hint">Facts answered: creature class · spell class · god → realm · realm → god</p>
        </div>
      )}

      {result.parseStatus !== 'empty' && (
        <>
          {result.parsed && (
            <div className="riddle-detected">
              <span className="riddle-kicker">Riddle template</span>
              <span className="riddle-template-id">{result.parsed.templateId}</span>
              <span className="riddle-detected-text">
                {result.parsed.template.replace('{1}', result.parsed.subject)}
              </span>
              <SourceTag value="game-files" />
            </div>
          )}

          {result.unknownRiddle && (
            <div className="riddle-notice is-warn" role="status">
              <AlertTriangle size={13} aria-hidden="true" />
              <span>Unknown riddle — not one of the 4 templates in Siralim Ultimate 2.0</span>
            </div>
          )}

          {answer && (
            <section className="riddle-answer" aria-label="Riddle answer">
              <Link
                id={`${idBase}-opt-0`}
                to={answer.href}
                role="option"
                aria-selected
                className="riddle-answer-card"
                data-riddle-href={answer.href}
                data-riddle-copy={`${answer.entityName} — ${answer.factLabel}: ${answer.answer}`}
                data-riddle-answer={answer.answer}
                data-riddle-entity={answer.entityName}
                onClick={onClose}
              >
                <span className="riddle-answer-main">
                  <span className="riddle-kind">{answer.entityLabel}</span>
                  <strong className="riddle-answer-entity">{answer.entityName}</strong>
                  <span className="riddle-arrow" aria-hidden="true">→</span>
                  <span className="riddle-answer-fact">{answer.factLabel}:</span>
                  <span className="riddle-answer-value">{answer.answer}</span>
                </span>
                <span className="riddle-answer-meta">
                  <span className="riddle-answer-question">{answer.question}</span>
                  <span className="riddle-answer-tags">
                    <SourceTag value={answer.sourceToken === 'both' ? 'game+wiki' : answer.source} label={answer.source} />
                    <span className="riddle-row-open">Open in Codex <ChevronRight size={11} aria-hidden="true" /></span>
                  </span>
                </span>
              </Link>
            </section>
          )}

          {result.subjectIssue && (
            <div className="riddle-notice" role="status">
              <AlertTriangle size={13} aria-hidden="true" />
              <span>{result.subjectIssue}</span>
            </div>
          )}

          {renderKeywordList(result, result.related ? 'related' : 'keyword')}

          {!answer && !result.subjectIssue && !result.unknownRiddle && !result.keyword && (
            <div className="riddle-notice" role="status">
              <span>No creature, spell, god or realm matches “{result.cleaned}”.</span>
            </div>
          )}

          {result.unknownRiddle && !result.keyword && (
            <p className="riddle-hint">No creature, spell, god or realm matched the words in that riddle.</p>
          )}
        </>
      )}
      </div>
      {menu.menu}
    </Modal>
  );
}

export default RiddleSolverModal;

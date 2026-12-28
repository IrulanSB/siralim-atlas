import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Search, X } from 'lucide-react';
import { useAppData } from '../../lib/data';
import {
  groupKeywordResults, keywordHighlightRanges, searchKeywords,
  type KeywordHighlightRange, type KeywordSearchResult,
} from '../../lib/keywordSearch';
import { keywordInsertTypes, keywordInsertValue, keywordResultsForInsert } from '../../lib/keywordSearchUi';
import type { KeywordSearchRequest } from './KeywordSearchContext';
import './keywordSearch.css';

function Highlighted({ text, ranges }: { text: string; ranges: readonly KeywordHighlightRange[] }) {
  if (!ranges.length) return <>{text}</>;
  const parts: ReactNode[] = [];
  let cursor = 0;
  ranges.forEach((range, i) => {
    if (range.start > cursor) parts.push(text.slice(cursor, range.start));
    parts.push(<mark key={i} className="kw-mark">{text.slice(range.start, range.end)}</mark>);
    cursor = range.end;
  });
  if (cursor < text.length) parts.push(text.slice(cursor));
  return <>{parts}</>;
}

function toneClass(tone: string): string {
  return tone === 'game' || tone === 'wiki' || tone === 'both' ? tone : 'unknown';
}

function insertPlaceholder(kind: KeywordSearchRequest['insertKind']): string {
  switch (kind) {
    case 'trait': return 'Search traits to insert… (e.g., Squelch, Flesh Rot)';
    case 'spell': return 'Search spells to insert… (e.g., Fireball)';
    case 'buff': return 'Search buffs to insert… (e.g., Agile)';
    case 'debuff': return 'Search debuffs to insert… (e.g., Silenced)';
    default: return 'Search keywords…';
  }
}

export function KeywordSearchOverlay({
  request, onClose,
}: {
  request: KeywordSearchRequest;
  onClose: () => void;
}) {
  const { data } = useAppData();
  const [query, setQuery] = useState('');
  const deferred = useDeferredValue(query);
  const inputRef = useRef<HTMLInputElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const results = useMemo<KeywordSearchResult[]>(() => {
    const q = deferred.trim();
    if (!q) return [];
    if (request.mode === 'insert') {
      const types = keywordInsertTypes(request.insertKind) ?? undefined;
      const raw = searchKeywords(q, data, { limit: 120, types });
      return keywordResultsForInsert(raw, request.insertKind);
    }
    return searchKeywords(q, data, { limit: 80 });
  }, [deferred, data, request.mode, request.insertKind]);

  const groups = useMemo(() => groupKeywordResults(results), [results]);
  const trimmed = query.trim();

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusTimer = window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 0);
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      onCloseRef.current();
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = prevOverflow;
      if (previous && document.contains(previous)) {
        window.setTimeout(() => {
          if (document.contains(previous)) previous.focus({ preventScroll: true });
        }, 0);
      }
    };
  }, []);

  const contextLabel = request.contextLabel?.trim() || (request.mode === 'filter-picker' ? 'this picker' : 'macro parameter');
  const insertNoun = request.insertKind === 'trait'
    ? 'traits'
    : request.insertKind === 'spell'
      ? 'spells'
      : request.insertKind === 'buff'
        ? 'buffs'
        : request.insertKind === 'debuff'
          ? 'debuffs'
          : 'entries';
  const subtitle = request.mode === 'filter-picker'
    ? `Filter ${contextLabel} — results apply to its search in place.`
    : request.mode === 'insert'
      ? `Insert into ${contextLabel} — only ${insertNoun} can be used.`
      : 'Traits, spells, perks, terms, statuses and properties with Codex links.';
  const placeholder = request.mode === 'filter-picker'
    ? 'Search keywords to filter this picker… (e.g., silenced, dodge, undead)'
    : request.mode === 'insert'
      ? insertPlaceholder(request.insertKind)
      : 'Search traits, spells, perks, terms, statuses and properties…';

  const applyFilter = () => {
    const q = query.trim();
    if (!q || !request.onFilterPicker) return;
    request.onFilterPicker(q);
    onClose();
  };

  const overlay = (
    <div
      className="modal-layer kw-layer"
      role="presentation"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div
        className="modal-card modal-lg kw-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="kw-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="kw-head">
          <div className="kw-head-text">
            <span className="obs-kicker">Keyword search</span>
            <h2 id="kw-title" className="kw-title">In-context keyword lookup</h2>
            <p className="kw-subtitle">{subtitle}</p>
          </div>
          <button type="button" className="icon-btn kw-close" onClick={onClose} aria-label="Close keyword search">
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="kw-search-row">
          <div className="search-field kw-search">
            <Search size={14} aria-hidden="true" />
            <input
              ref={inputRef}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && request.mode === 'filter-picker') {
                  event.preventDefault();
                  applyFilter();
                }
              }}
              placeholder={placeholder}
              aria-label={placeholder}
              autoComplete="off"
              spellCheck={false}
            />
            {query ? (
              <button
                type="button"
                className="search-clear"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => { setQuery(''); inputRef.current?.focus(); }}
                aria-label="Clear keyword search"
              >
                <X size={12} aria-hidden="true" />
              </button>
            ) : null}
          </div>
          {request.mode === 'filter-picker' ? (
            <button
              type="button"
              className="btn btn-primary btn-sm kw-filter-btn"
              disabled={!trimmed || !request.onFilterPicker}
              onClick={applyFilter}
            >
              Filter this picker
            </button>
          ) : null}
        </div>

        <div className="kw-body">
          {!trimmed ? (
            <p className="kw-hint">
              Type a keyword to search the loaded Atlas catalogs. Examples: <button type="button" className="kw-example" onClick={() => setQuery('Silenced')}>Silenced</button>
              <button type="button" className="kw-example" onClick={() => setQuery('Agile')}>Agile</button>
              <button type="button" className="kw-example" onClick={() => setQuery('Spell Gem slots')}>Spell Gem slots</button>
            </p>
          ) : results.length === 0 ? (
            <p className="kw-empty">No traits, spells, perks, terms, statuses or properties match “{trimmed}”.</p>
          ) : (
            <>
              <p className="kw-count" aria-live="polite">
                {results.length === 1 ? '1 result' : `${results.length} results`} for “{trimmed}”
              </p>
              {groups.map((group) => (
                <section key={group.type} className="kw-group" aria-label={group.label}>
                  <h3 className="kw-group-title">
                    {group.label} <span className="kw-group-count">{group.items.length}</span>
                  </h3>
                  <div className="kw-list">
                    {group.items.map((result) => {
                      const insertValue = request.mode === 'insert'
                        ? keywordInsertValue(result, request.insertKind, data)
                        : null;
                      const nameRanges = result.nameHighlights.length
                        ? result.nameHighlights
                        : keywordHighlightRanges(result.name, [deferred.trim()]);
                      return (
                        <article
                          key={`${result.type}:${result.id}`}
                          className="kw-row"
                          data-keyword-id={`${result.type}:${result.id}`}
                          data-keyword-type={result.type}
                        >
                          <div className="kw-row-head">
                            <span className="kw-row-name">
                              <Highlighted text={result.name} ranges={nameRanges} />
                            </span>
                            <span className="kw-row-meta">{result.typeLabel} · {result.subtitle}</span>
                            <span className={`kw-source-chip is-${toneClass(result.sourceTone)}`}>
                              <span className="kw-source-dot" aria-hidden="true" />{result.source}
                            </span>
                            <span className="kw-row-actions">
                              {request.mode === 'insert' ? (
                                <button
                                  type="button"
                                  className="btn btn-primary btn-sm kw-use-btn"
                                  disabled={!insertValue}
                                  aria-label={`Insert ${result.name} into ${contextLabel}`}
                                  onClick={() => {
                                    if (!insertValue) return;
                                    request.onInsert?.(insertValue);
                                    onClose();
                                  }}
                                >
                                  Insert
                                </button>
                              ) : (
                                <a
                                  className="btn btn-secondary btn-sm kw-codex-link"
                                  href={result.codexHref}
                                  onClick={onClose}
                                  aria-label={`Open ${result.name} in Codex`}
                                >
                                  Codex
                                </a>
                              )}
                            </span>
                          </div>
                          <p className="kw-excerpt">
                            <Highlighted text={result.excerpt} ranges={result.excerptHighlights} />
                          </p>
                          {request.mode === 'insert' && !insertValue ? (
                            <p className="kw-row-note">Not available as a {request.insertKind} in this snapshot.</p>
                          ) : null}
                        </article>
                      );
                    })}
                  </div>
                </section>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );

  if (typeof document === 'undefined' || !document.body) return overlay;
  return createPortal(overlay, document.body);
}

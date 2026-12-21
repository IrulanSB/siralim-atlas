import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Check, Search, X } from 'lucide-react';
import type { PickerItem } from '../lib/types';
import {
  isStatlessPickerItem,
  pickerItemMatches, pickerQueryTerms, rankPickerItems, readPickerRecents, rememberPickerRecent,
} from '../lib/pickerUtils';
import { Modal, ClassDot } from './ui';

export interface PickerQuickFilter {
  id: string;
  label: string;
  match: (item: PickerItem) => boolean;
  title?: string;
}

export interface PickerSelectOption {
  value: string;
  label: string;
  match: (item: PickerItem) => boolean;
}

export interface PickerSelectFilter {
  id: string;
  label: string;
  options: PickerSelectOption[];
}

interface PickerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  items: PickerItem[];
  onSelect: (id: string) => void;
  selectedId?: string | null;
  allowClear?: boolean;
  onClear?: () => void;
  placeholder?: string;
  emptyText?: string;
  groupFilterLabel?: string;
  /** @deprecated use pageSize — kept so older callers keep working. */
  maxRender?: number;
  /** Rows rendered per page; more load on scroll, keyboard navigation and the Show more button. */
  pageSize?: number;
  /** Quick-filter chips shown below the search field (counts are computed live). */
  quickFilters?: PickerQuickFilter[];
  /** Dropdown filters (e.g. creature archetype themes). The first option is the default. */
  selectFilters?: PickerSelectFilter[];
  /** Contextual banner above the list (fusion preview, gem context, …). */
  contextBanner?: ReactNode;
  /** Rows matching `match` are hidden behind a "Show …" toggle; the selected row stays visible. */
  defaultHidden?: { label: string; match: (item: PickerItem) => boolean };
  /** Enables the Recent quick filter and remembers picks in localStorage under this key. */
  recentKey?: string;
  /** Disable rows that cannot be chosen (e.g. fusing a creature with itself). */
  isDisabled?: (item: PickerItem) => boolean;
}

const DEFAULT_PAGE_SIZE = 48;
const RECENT_FILTER = '__recent__';
const ALL = '__all__';

/** Scroll only the picker list (never the page behind the modal) so `row` is visible. */
function scrollRowIntoList(box: HTMLElement | null, row: HTMLElement | null): void {
  if (!box || !row) return;
  const boxRect = box.getBoundingClientRect();
  const rowRect = row.getBoundingClientRect();
  if (rowRect.height === 0) return;
  const pad = 8;
  if (rowRect.top < boxRect.top + pad) {
    box.scrollTop -= (boxRect.top + pad - rowRect.top);
  } else if (rowRect.bottom > boxRect.bottom - pad) {
    box.scrollTop += (rowRect.bottom - (boxRect.bottom - pad));
  }
}

export function Picker({
  open, onClose, title, subtitle, items, onSelect, selectedId, allowClear, onClear,
  placeholder = 'Search by name, trait, class, source…', emptyText = 'Nothing matches that search.', groupFilterLabel = 'All',
  maxRender, pageSize, quickFilters, selectFilters, contextBanner, defaultHidden, recentKey, isDisabled,
}: PickerProps) {
  const page = Math.max(8, pageSize ?? maxRender ?? DEFAULT_PAGE_SIZE);
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState<string>(ALL);
  const [quick, setQuick] = useState<string>(ALL);
  const [selectValues, setSelectValues] = useState<Record<string, string>>({});
  const [showHidden, setShowHidden] = useState(false);
  const [recents, setRecents] = useState<string[]>([]);
  const [cursor, setCursor] = useState(0);
  const [visibleCount, setVisibleCount] = useState(page);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const baseId = useId();
  const listId = `${baseId}-listbox`;
  const rowDomId = (idx: number) => `${baseId}-opt-${idx}`;

  const terms = useMemo(() => pickerQueryTerms(query), [query]);

  const groups = useMemo(() => {
    const counts = new Map<string, number>();
    for (const it of items) if (it.group) counts.set(it.group, (counts.get(it.group) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [items]);

  const selectDefaults = useMemo(() => {
    const out: Record<string, string> = {};
    for (const sf of selectFilters ?? []) out[sf.id] = sf.options[0]?.value ?? ALL;
    return out;
  }, [selectFilters]);

  const startOfList = useCallback(() => {
    setCursor(0);
    setVisibleCount(page);
  }, [page]);

  // Query search, group chips, dropdown filters and the statless toggle combine.
  const baseItems = useMemo(() => {
    const hidesStatless = !!defaultHidden && !showHidden;
    return items.filter((it) => {
      if (group !== ALL && it.group !== group) return false;
      if (hidesStatless && defaultHidden && it.id !== selectedId && defaultHidden.match(it)) return false;
      for (const sf of selectFilters ?? []) {
        const value = selectValues[sf.id] ?? sf.options[0]?.value ?? ALL;
        const opt = sf.options.find((o) => o.value === value) ?? sf.options[0];
        if (opt && !opt.match(it)) return false;
      }
      return pickerItemMatches(it, terms);
    });
  }, [items, group, defaultHidden, showHidden, selectedId, selectFilters, selectValues, terms]);

  const quickCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const qf of quickFilters ?? []) {
      let n = 0;
      for (const it of baseItems) if (qf.match(it)) n += 1;
      counts[qf.id] = n;
    }
    return counts;
  }, [baseItems, quickFilters]);

  const recentSet = useMemo(() => new Set(recents), [recents]);
  const recentCount = useMemo(() => {
    let n = 0;
    for (const it of baseItems) if (recentSet.has(it.id)) n += 1;
    return n;
  }, [baseItems, recentSet]);

  const filtered = useMemo(() => {
    let list = baseItems;
    if (quick === RECENT_FILTER) {
      list = list.filter((it) => recentSet.has(it.id));
      const order = new Map(recents.map((id, i) => [id, i]));
      return [...list].sort((a, b) => (order.get(a.id) ?? 999) - (order.get(b.id) ?? 999));
    }
    if (quick !== ALL) {
      const qf = (quickFilters ?? []).find((f) => f.id === quick);
      if (qf) list = list.filter(qf.match);
    }
    return terms.length > 0 ? rankPickerItems(list, query) : list;
  }, [baseItems, quick, quickFilters, recentSet, recents, terms, query]);

  // Reset the whole picker session whenever it opens (or switches to another field).
  useEffect(() => {
    if (!open) return;
    setQuery('');
    setGroup(ALL);
    setQuick(ALL);
    setShowHidden(false);
    const defaults: Record<string, string> = {};
    for (const sf of selectFilters ?? []) defaults[sf.id] = sf.options[0]?.value ?? ALL;
    setSelectValues(defaults);
    setRecents(recentKey ? readPickerRecents(recentKey) : []);

    // Place the cursor on the current selection and render enough rows to show it.
    const firstSelects = (selectFilters ?? []).map((sf) => sf.options[0]).filter(Boolean);
    const initial = items.filter((it) => {
      if (defaultHidden && defaultHidden.match(it) && it.id !== selectedId) return false;
      if (selectedId && it.id === selectedId) return true;
      for (const opt of firstSelects) {
        if (opt.value !== ALL && !opt.match(it)) return false;
      }
      return true;
    });
    const selIdx = selectedId ? initial.findIndex((it) => it.id === selectedId) : -1;
    if (selIdx >= 0) {
      setCursor(selIdx);
      setVisibleCount(Math.max(page, selIdx + Math.ceil(page / 2)));
    } else {
      setCursor(0);
      setVisibleCount(page);
    }

    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 30);
    const scrollTimer = window.setTimeout(() => {
      const box = listRef.current;
      if (!box) return;
      const row = box.querySelector<HTMLElement>('.picker-row.is-selected')
        ?? box.querySelector<HTMLElement>('.picker-row.is-cursor');
      scrollRowIntoList(box, row);
    }, 70);
    return () => {
      window.clearTimeout(focusTimer);
      window.clearTimeout(scrollTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, title]);

  const disabledAt = useCallback((item: PickerItem | undefined) => !!item && !!isDisabled?.(item), [isDisabled]);

  // Effective cursor: always inside the filtered list and on a selectable row when possible.
  let activeCursor = -1;
  if (filtered.length > 0) {
    activeCursor = Math.max(0, Math.min(cursor, filtered.length - 1));
    if (disabledAt(filtered[activeCursor])) {
      let next = -1;
      for (let i = activeCursor; i < filtered.length; i += 1) {
        if (!disabledAt(filtered[i])) { next = i; break; }
      }
      if (next < 0) {
        for (let i = activeCursor; i >= 0; i -= 1) {
          if (!disabledAt(filtered[i])) { next = i; break; }
        }
      }
      activeCursor = next;
    }
  }

  const visible = filtered.slice(0, Math.max(visibleCount, activeCursor + 1));
  const hasMore = visible.length < filtered.length;

  const choose = useCallback((item: PickerItem) => {
    if (disabledAt(item)) return;
    if (recentKey) setRecents(rememberPickerRecent(recentKey, item.id));
    onSelect(item.id);
    onClose();
  }, [disabledAt, onClose, onSelect, recentKey]);

  const moveCursor = (delta: 1 | -1) => {
    if (filtered.length === 0 || activeCursor < 0) return;
    let next = activeCursor;
    for (let steps = 0; steps < filtered.length; steps += 1) {
      const candidate = next + delta;
      if (candidate < 0 || candidate >= filtered.length) break;
      next = candidate;
      if (!disabledAt(filtered[next])) break;
    }
    if (next === activeCursor) return;
    setCursor(next);
    if (next >= visibleCount) setVisibleCount(Math.min(filtered.length, next + Math.ceil(page / 2)));
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveCursor(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveCursor(-1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const pick = activeCursor >= 0 ? filtered[activeCursor] : undefined;
      if (pick) choose(pick);
    }
  };

  // Keep the cursor row visible inside the list (and never scroll the page behind the modal).
  useEffect(() => {
    if (!open) return;
    const box = listRef.current;
    if (!box) return;
    scrollRowIntoList(box, box.querySelector<HTMLElement>(`[data-idx="${activeCursor}"]`));
  }, [open, activeCursor, visibleCount]);

  const applyQuery = (value: string) => {
    setQuery(value);
    startOfList();
  };
  const applyGroup = (value: string) => {
    setGroup(value);
    startOfList();
  };
  const applyQuick = (value: string) => {
    setQuick(value);
    startOfList();
  };
  const applySelect = (id: string, value: string) => {
    setSelectValues((prev) => ({ ...prev, [id]: value }));
    startOfList();
  };
  const toggleHidden = () => {
    setShowHidden((v) => !v);
    startOfList();
  };
  const resetFilters = () => {
    setQuery('');
    setGroup(ALL);
    setQuick(ALL);
    setSelectValues(selectDefaults);
    setShowHidden(false);
    startOfList();
    inputRef.current?.focus();
  };

  const hiddenCount = useMemo(() => {
    if (!defaultHidden) return 0;
    let n = 0;
    for (const it of items) {
      if (it.id !== selectedId && defaultHidden.match(it)) n += 1;
    }
    return n;
  }, [items, defaultHidden, selectedId]);

  const filtersActive = query !== '' || group !== ALL || quick !== ALL || showHidden
    || (selectFilters ?? []).some((sf) => (selectValues[sf.id] ?? selectDefaults[sf.id]) !== selectDefaults[sf.id]);

  const showQuickRow = (quickFilters && quickFilters.length > 0) || (!!recentKey && recents.length > 0);
  const countText = visible.length < filtered.length
    ? `${visible.length} of ${filtered.length} results`
    : `${filtered.length} ${filtered.length === 1 ? 'result' : 'results'}`;

  return (
    <Modal open={open} onClose={onClose} title={title} subtitle={subtitle} size="lg" className="picker-modal" bodyClassName="picker-body">
      <div className="picker-controls">
        <div className="search-field">
          <Search size={17} aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={activeCursor >= 0 ? rowDomId(activeCursor) : undefined}
            value={query}
            onChange={(e) => applyQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={placeholder}
            aria-label={placeholder}
            autoComplete="off"
            spellCheck={false}
          />
          {query && (
            <button type="button" className="search-clear" onClick={() => { applyQuery(''); inputRef.current?.focus(); }} aria-label="Clear search">
              <X size={14} />
            </button>
          )}
        </div>

        {showQuickRow && (
          <div className="chip-row picker-quick" role="group" aria-label="Quick filters">
            <button
              type="button"
              className={`chip${quick === ALL ? ' is-active' : ''}`}
              aria-pressed={quick === ALL}
              onClick={() => applyQuick(ALL)}
            >
              All <span className="chip-count">{baseItems.length}</span>
            </button>
            {(quickFilters ?? []).map((qf) => (
              <button
                key={qf.id}
                type="button"
                className={`chip${quick === qf.id ? ' is-active' : ''}`}
                aria-pressed={quick === qf.id}
                title={qf.title}
                onClick={() => applyQuick(qf.id)}
              >
                {qf.label} <span className="chip-count">{quickCounts[qf.id] ?? 0}</span>
              </button>
            ))}
            {recentKey && recents.length > 0 && (
              <button
                type="button"
                className={`chip${quick === RECENT_FILTER ? ' is-active' : ''}`}
                aria-pressed={quick === RECENT_FILTER}
                title="Recently chosen in this picker"
                onClick={() => applyQuick(RECENT_FILTER)}
              >
                Recent <span className="chip-count">{recentCount}</span>
              </button>
            )}
          </div>
        )}

        {selectFilters && selectFilters.length > 0 && (
          <div className="picker-selects">
            {selectFilters.map((sf) => {
              const value = selectValues[sf.id] ?? selectDefaults[sf.id] ?? ALL;
              return (
                <label className="picker-select" key={sf.id}>
                  <span className="picker-select-label">{sf.label}</span>
                  <select
                    className="select select-sm"
                    value={value}
                    aria-label={sf.label}
                    onChange={(e) => applySelect(sf.id, e.target.value)}
                  >
                    {sf.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </label>
              );
            })}
          </div>
        )}

        {groups.length > 1 && (
          <div className="chip-row picker-groups" role="group" aria-label="Filter by group">
            <button type="button" aria-pressed={group === ALL} className={`chip${group === ALL ? ' is-active' : ''}`} onClick={() => { applyGroup(ALL); inputRef.current?.focus(); }}>
              {groupFilterLabel} <span className="chip-count">{items.length}</span>
            </button>
            {groups.map(([g, n]) => (
              <button key={g} type="button" aria-pressed={group === g} className={`chip${group === g ? ' is-active' : ''}`} onClick={() => { applyGroup(g); inputRef.current?.focus(); }}>
                {g} <span className="chip-count">{n}</span>
              </button>
            ))}
          </div>
        )}

        <div className="picker-status">
          <span className="picker-count" aria-live="polite">{countText}</span>
          {defaultHidden && hiddenCount > 0 && (
            <button
              type="button"
              className={`chip picker-hidden-toggle${showHidden ? ' is-active' : ''}`}
              aria-pressed={showHidden}
              onClick={toggleHidden}
              title={showHidden ? `Hide ${defaultHidden.label}` : `Show ${defaultHidden.label} (hidden by default)`}
            >
              {showHidden ? 'Hide' : 'Show'} {defaultHidden.label} <span className="chip-count">{hiddenCount}</span>
            </button>
          )}
          <span className="picker-hint">↑↓ to move · Enter to choose · Esc to close</span>
          <span className="picker-status-links">
            {filtersActive && (
              <button type="button" className="link-btn" onClick={resetFilters}>Reset filters</button>
            )}
            {allowClear && (
              <button type="button" className="link-btn" onClick={() => { onClear?.(); onClose(); }}>Clear selection</button>
            )}
          </span>
        </div>
      </div>

      {contextBanner ? <div className="picker-context">{contextBanner}</div> : null}

      <div
        className="picker-list"
        ref={listRef}
        id={listId}
        role="listbox"
        aria-label={title}
        aria-activedescendant={activeCursor >= 0 ? rowDomId(activeCursor) : undefined}
        onScroll={(e) => {
          const el = e.currentTarget;
          if (visibleCount < filtered.length && el.scrollHeight - el.scrollTop - el.clientHeight < 220) {
            setVisibleCount((c) => Math.min(filtered.length, c + page));
          }
        }}
      >
        {visible.length === 0 && (
          <div className="picker-empty">
            <p>{emptyText}</p>
            {filtersActive && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={resetFilters}>Reset filters</button>
            )}
          </div>
        )}
        {visible.map((it, idx) => {
          const selected = selectedId === it.id;
          const disabled = disabledAt(it);
          return (
            <button
              key={it.id}
              type="button"
              role="option"
              id={rowDomId(idx)}
              data-idx={idx}
              data-id={it.id}
              tabIndex={-1}
              aria-selected={selected}
              aria-disabled={disabled || undefined}
              disabled={disabled}
              className={`picker-row${idx === activeCursor ? ' is-cursor' : ''}${selected ? ' is-selected' : ''}${disabled ? ' is-disabled' : ''}`}
              onMouseMove={() => { if (!disabled && idx !== activeCursor) setCursor(idx); }}
              onClick={() => choose(it)}
              title={disabled ? 'Not available for this picker' : undefined}
            >
              <div className="picker-row-main">
                {it.accent && <ClassDot klass={it.accent} />}
                <div className="picker-row-text">
                  <div className="picker-row-title">
                    {it.title}
                    {it.badges?.map((b, i) => <span key={i} className={`mini-tag mini-${b.tone ?? 'neutral'}`}>{b.label}</span>)}
                  </div>
                  {it.subtitle && <div className="picker-row-sub">{it.subtitle}</div>}
                  {it.description && <div className="picker-row-desc">{it.description}</div>}
                </div>
              </div>
              <div className="picker-row-side">
                {it.meta && <span className="picker-row-meta">{it.meta}</span>}
                {selected && <span className="picker-check" aria-hidden="true"><Check size={15} /></span>}
              </div>
            </button>
          );
        })}
        {hasMore && (
          <div className="picker-more">
            <span>Showing {visible.length} of {filtered.length}</span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setVisibleCount((c) => Math.min(filtered.length, c + page))}
            >
              Show {Math.min(page, filtered.length - visible.length)} more
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
}

/** Exported for callers that want to annotate statless rows the same way the workbench pickers do. */
export { isStatlessPickerItem };

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Search, X } from 'lucide-react';
import type { PickerItem } from '../lib/types';
import { Modal, ClassDot } from './ui';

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
  maxRender?: number;
}

const MAX_RENDER_DEFAULT = 160;

export function Picker({
  open, onClose, title, subtitle, items, onSelect, selectedId, allowClear, onClear,
  placeholder = 'Search by name, trait, class, source…', emptyText = 'Nothing matches that search.', groupFilterLabel = 'All',
  maxRender = MAX_RENDER_DEFAULT,
}: PickerProps) {
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState<string>('__all__');
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setGroup('__all__');
      setCursor(0);
      const t = window.setTimeout(() => inputRef.current?.focus(), 30);
      return () => window.clearTimeout(t);
    }
  }, [open, title]);

  const groups = useMemo(() => {
    const counts = new Map<string, number>();
    for (const it of items) if (it.group) counts.set(it.group, (counts.get(it.group) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const terms = q.split(/\s+/).filter(Boolean);
    return items.filter((it) => {
      if (group !== '__all__' && it.group !== group) return false;
      if (terms.length === 0) return true;
      const hay = `${it.title} ${it.subtitle ?? ''} ${it.description ?? ''} ${it.meta ?? ''} ${it.group ?? ''} ${(it.badges ?? []).map((b) => b.label).join(' ')} ${it.searchText ?? ''}`.toLowerCase();
      return terms.every((t) => hay.includes(t));
    });
  }, [items, query, group]);

  useEffect(() => { setCursor(0); }, [query, group]);

  const visible = filtered.slice(0, maxRender);
  const hasMore = filtered.length > maxRender;

  const choose = (id: string) => {
    onSelect(id);
    onClose();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setCursor((c) => Math.min(filtered.length - 1, c + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setCursor((c) => Math.max(0, c - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const pick = filtered[cursor];
      if (pick) choose(pick.id);
    }
  };

  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-idx="${cursor}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [cursor, open]);

  return (
    <Modal open={open} onClose={onClose} title={title} subtitle={subtitle} size="lg" className="picker-modal" bodyClassName="picker-body">
      <div className="picker-controls">
        <div className="search-field">
          <Search size={17} aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={placeholder}
            aria-label={placeholder}
            autoComplete="off"
            spellCheck={false}
          />
          {query && (
            <button type="button" className="search-clear" onClick={() => { setQuery(''); inputRef.current?.focus(); }} aria-label="Clear search">
              <X size={14} />
            </button>
          )}
        </div>
        {groups.length > 1 && (
          <div className="chip-row picker-groups" role="tablist" aria-label="Filter by group">
            <button type="button" role="tab" aria-selected={group === '__all__'} className={`chip${group === '__all__' ? ' is-active' : ''}`} onClick={() => { setGroup('__all__'); inputRef.current?.focus(); }}>
              {groupFilterLabel} <span className="chip-count">{items.length}</span>
            </button>
            {groups.map(([g, n]) => (
              <button key={g} type="button" role="tab" aria-selected={group === g} className={`chip${group === g ? ' is-active' : ''}`} onClick={() => { setGroup(g); inputRef.current?.focus(); }}>
                {g} <span className="chip-count">{n}</span>
              </button>
            ))}
          </div>
        )}
        <div className="picker-status">
          <span>{filtered.length} {filtered.length === 1 ? 'result' : 'results'}</span>
          <span className="picker-hint">↑↓ to move · Enter to choose · Esc to close</span>
          {allowClear && (
            <button type="button" className="link-btn" onClick={() => { onClear?.(); onClose(); }}>Clear selection</button>
          )}
        </div>
      </div>
      <div className="picker-list" ref={listRef} role="listbox" aria-label={title}>
        {visible.length === 0 && <div className="picker-empty">{emptyText}</div>}
        {visible.map((it, idx) => {
          const selected = selectedId === it.id;
          return (
            <button
              key={it.id}
              type="button"
              role="option"
              aria-selected={selected}
              data-idx={idx}
              className={`picker-row${idx === cursor ? ' is-cursor' : ''}${selected ? ' is-selected' : ''}`}
              onMouseEnter={() => setCursor(idx)}
              onClick={() => choose(it.id)}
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
                {selected && <span className="picker-check"><Check size={15} /></span>}
              </div>
            </button>
          );
        })}
        {hasMore && (
          <div className="picker-more">
            Showing the first {maxRender} of {filtered.length}. Refine your search to see the rest.
          </div>
        )}
      </div>
    </Modal>
  );
}

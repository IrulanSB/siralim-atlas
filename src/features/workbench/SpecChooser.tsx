import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Check, Search, X } from 'lucide-react';
import type { AppData, Build, Perk, Spec } from '../../lib/types';
import { Accordion } from '../../components/obsidian';
import { GameIcon } from '../../components/GameIcon';
import {
  DEFAULT_SPEC_FILTER, SPEC_FILTERS, filterSpecs, perkCostLabel, specCategory, specFilterCounts, specMeta,
  specPerksFor, specPreviewPerks,
} from './specChooserHelpers';
import type { SpecFilterId, SpecMeta } from './specChooserHelpers';
import './specChooser.css';

export interface SpecChooserProps {
  open: boolean;
  build: Build;
  data: AppData;
  onChoose: (specId: string) => void;
  onSkip: () => void;
  onClose?: () => void;
}

const FOCUSABLE_SELECTOR = [
  'a[href]', 'button:not([disabled])', 'input:not([disabled])', 'select:not([disabled])',
  'textarea:not([disabled])', '[tabindex]:not([tabindex="-1"])',
].join(',');

/**
 * Specialization chooser modal. Selecting a card only highlights it; the primary Choose
 * button calls `onChoose`, while Skip for now calls `onSkip`. Closing via X / backdrop /
 * Escape calls `onClose` when provided, otherwise `onSkip`.
 */
export function SpecChooser(props: SpecChooserProps) {
  if (!props.open) return null;
  return <SpecChooserSession {...props} />;
}

function SpecSealIcon({
  spec, meta, size, stamped, animateKey,
}: {
  spec: Spec;
  meta: SpecMeta;
  size: number;
  stamped?: boolean;
  animateKey?: string | number;
}) {
  return (
    <span
      className={`fsc-seal${stamped ? ' is-stamped' : ''}`}
      style={{ width: size, height: size, '--acc': meta.acc } as CSSProperties}
      aria-hidden="true"
    >
      <span className="fsc-seal-halo" />
      <span className="fsc-seal-icon" key={animateKey ?? 'seal'}>
        <GameIcon kind="spec" id={spec.id} size={Math.max(16, Math.round(size * 0.58))} label={spec.name} />
      </span>
      <svg className="fsc-seal-ring" viewBox="0 0 64 64" focusable="false" aria-hidden="true">
        <circle className="fsc-seal-track" cx="32" cy="32" r="29" />
        <circle className="fsc-seal-draw" cx="32" cy="32" r="29" pathLength={1} />
      </svg>
      <span className="fsc-seal-tick is-n" />
      <span className="fsc-seal-tick is-e" />
      <span className="fsc-seal-tick is-s" />
      <span className="fsc-seal-tick is-w" />
    </span>
  );
}

function PerkItem({ perk }: { perk: Perk }) {
  return (
    <li className="fsc-perk">
      <div className="fsc-perk-head">
        <span className="fsc-perk-name">
          {perk.name}
          {perk.ascension ? <span className="fsc-perk-asc">Ascension</span> : null}
        </span>
        <span className="fsc-perk-cost">{perkCostLabel(perk)}</span>
      </div>
      <p className="fsc-perk-text">{perk.text}</p>
    </li>
  );
}

function SpecChooserSession({ build, data, onChoose, onSkip, onClose }: SpecChooserProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const titleId = `fsc-title-${uid}`;
  const subId = `fsc-sub-${uid}`;
  const currentId = build.specializationId && data.specs.some((spec) => spec.id === build.specializationId)
    ? build.specializationId
    : null;

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<SpecFilterId>(DEFAULT_SPEC_FILTER);
  const [selectedId, setSelectedId] = useState<string | null>(currentId);
  const [descOpen, setDescOpen] = useState(false);
  const [perksOpen, setPerksOpen] = useState(false);
  const [stampNonce, setStampNonce] = useState(0);
  const [gridNonce, setGridNonce] = useState(0);

  const layerRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const restoreRef = useRef<HTMLElement | null>(null);

  const handleClose = useCallback(() => {
    if (onClose) onClose();
    else onSkip();
  }, [onClose, onSkip]);

  // Focus trap, Escape/backdrop close, body scroll lock and focus restore.
  useEffect(() => {
    restoreRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const timer = window.setTimeout(() => {
      if (searchRef.current && !panelRef.current?.contains(document.activeElement)) {
        searchRef.current.focus({ preventScroll: true });
      }
    }, 0);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleClose();
        return;
      }
      if (e.key !== 'Tab') return;
      const panel = panelRef.current;
      if (!panel) return;
      const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
        .filter((el) => el.getClientRects().length > 0);
      if (items.length === 0) {
        e.preventDefault();
        panel.focus({ preventScroll: true });
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement as HTMLElement | null;
      const inside = !!active && panel.contains(active);
      if (e.shiftKey) {
        if (!inside || active === first || active === panel) {
          e.preventDefault();
          last.focus();
        }
      } else if (!inside || active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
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
  }, [handleClose]);

  const perkById = useMemo(() => new Map(data.perks.map((perk) => [perk.id, perk])), [data.perks]);
  const counts = useMemo(() => specFilterCounts(data.specs), [data.specs]);
  const list = useMemo(() => filterSpecs(data.specs, query, filter), [data.specs, query, filter]);
  const perksBySpecId = useMemo(() => {
    const map = new Map<string, Perk[]>();
    for (const spec of data.specs) map.set(spec.id, specPerksFor(spec, data.perks, perkById));
    return map;
  }, [data.specs, data.perks, perkById]);

  const selectedSpec = selectedId ? data.specs.find((spec) => spec.id === selectedId) ?? null : null;
  const selectedMeta = selectedSpec ? specMeta(selectedSpec.id) : null;
  const selectedCategory = selectedSpec ? specCategory(selectedSpec) : null;
  const selectedPerks = selectedSpec ? perksBySpecId.get(selectedSpec.id) ?? [] : [];
  const previewPerks = useMemo(
    () => (selectedSpec ? specPreviewPerks(selectedSpec, data.perks, perkById) : []),
    [selectedSpec, data.perks, perkById],
  );
  const trimmedQuery = query.trim();
  const hasActiveFilters = trimmedQuery !== '' || filter !== DEFAULT_SPEC_FILTER;
  const total = data.specs.length;
  const resultSummary = !hasActiveFilters
    ? `${total} specialization${total === 1 ? '' : 's'}`
    : list.length === total
      ? `All ${total} specializations`
      : `${list.length} of ${total} shown`;

  const selectSpec = (id: string) => {
    if (id !== selectedId) {
      setSelectedId(id);
      setDescOpen(false);
      setPerksOpen(false);
    }
    setStampNonce((n) => n + 1);
  };

  const setFilterAndAnimate = (next: SpecFilterId) => {
    if (next === filter) return;
    setFilter(next);
    setGridNonce((n) => n + 1);
  };

  const onQueryChange = (value: string) => {
    setQuery(value);
    setGridNonce((n) => n + 1);
  };

  const clearQuery = () => {
    if (query === '') return;
    setQuery('');
    setGridNonce((n) => n + 1);
    searchRef.current?.focus();
  };

  const resetSearch = () => {
    setQuery('');
    setFilter(DEFAULT_SPEC_FILTER);
    setGridNonce((n) => n + 1);
    window.setTimeout(() => searchRef.current?.focus(), 0);
  };

  const chooseSelected = () => {
    if (selectedSpec) onChoose(selectedSpec.id);
  };

  const renderCard = (spec: Spec, index: number) => {
    const meta = specMeta(spec.id);
    const perks = perksBySpecId.get(spec.id) ?? [];
    const category = specCategory(spec);
    const isSelected = selectedId === spec.id;
    const isCurrent = currentId === spec.id;
    const style = {
      '--acc': meta.acc,
      '--i': Math.min(index, 12),
    } as CSSProperties;
    return (
      <li
        key={`${spec.id}-${gridNonce}`}
        className={`fsc-card${isSelected ? ' is-selected' : ''}${isCurrent ? ' is-current' : ''}`}
        style={style}
      >
        <button
          type="button"
          className="fsc-card-pick"
          aria-pressed={isSelected}
          onClick={() => selectSpec(spec.id)}
          aria-label={`Select ${spec.name}${isCurrent ? ' (current specialization)' : ''}${isSelected ? ', selected' : ''}`}
        >
          <span className="fsc-card-seal">
            <SpecSealIcon
              spec={spec}
              meta={meta}
              size={42}
              stamped={isSelected}
              animateKey={isSelected ? `sel-${stampNonce}` : 'idle'}
            />
          </span>
          <span className="fsc-card-name">
            {spec.name}
            {isCurrent ? <span className="fsc-cur-tag">Current</span> : null}
          </span>
          <span className="fsc-card-tags">
            <span className="fsc-tag is-acc">{meta.tags[0]}</span>
            <span className="fsc-tag">{meta.tags[1]}</span>
            {spec.isNew2_0 ? <span className="fsc-tag is-new">New in 2.0</span> : null}
          </span>
          <span className="fsc-card-hook">{meta.hook}</span>
          <span className="fsc-card-foot">
            <span className="fsc-chip">{perks.length} perk{perks.length === 1 ? '' : 's'}</span>
            <span className={`fsc-chip is-cat is-${category.id}`}>{category.label}</span>
            {isSelected ? (
              <span className="fsc-check" aria-hidden="true">
                <Check size={11} strokeWidth={3} />
              </span>
            ) : null}
          </span>
        </button>
      </li>
    );
  };

  const renderDetail = () => {
    if (!selectedSpec || !selectedMeta || !selectedCategory) {
      return (
        <aside className="fsc-detail is-empty" aria-label="Specialization details">
          <div className="fsc-detail-empty">
            <span className="fsc-detail-empty-seal" aria-hidden="true">
              <GameIcon kind="spec" id="spec:hell-knight" size={38} label="Specializations" />
            </span>
            <h3>Select a specialization</h3>
            <p>Choose a card to preview its perks, rules and role.</p>
          </div>
        </aside>
      );
    }
    const isCurrent = selectedSpec.id === currentId;
    const needsDescToggle = selectedSpec.description.length > 170;
    const showAllPerksButton = selectedPerks.length > previewPerks.length;
    const detailStyle = { '--acc': selectedMeta.acc } as CSSProperties;
    return (
      <aside className="fsc-detail" style={detailStyle} aria-label={`${selectedSpec.name} specialization details`}>
        <div className="fsc-detail-body" key={`${selectedSpec.id}-${stampNonce}`}>
          <div className="fsc-detail-head">
            <SpecSealIcon
              spec={selectedSpec}
              meta={selectedMeta}
              size={78}
              stamped
              animateKey={`detail-${selectedSpec.id}-${stampNonce}`}
            />
            <div className="fsc-detail-id">
              <h3 className="fsc-detail-name" id="fsc-detail-name">{selectedSpec.name}</h3>
              <div className="fsc-detail-tags">
                <span className="fsc-tag is-acc">{selectedMeta.tags[0]}</span>
                <span className="fsc-tag">{selectedMeta.tags[1]}</span>
                <span className={`fsc-chip is-cat is-${selectedCategory.id}`}>{selectedCategory.label}</span>
                {isCurrent ? <span className="fsc-chip is-current">Current</span> : null}
                {selectedSpec.isNew2_0 ? <span className="fsc-tag is-new">New in 2.0</span> : null}
              </div>
            </div>
          </div>
          <p className="fsc-detail-hook">{selectedMeta.hook}</p>
          <div className={`fsc-desc-wrap${descOpen ? ' is-open' : ''}`}>
            <p className="fsc-desc" id={`fsc-desc-${uid}`} title={needsDescToggle && !descOpen ? selectedSpec.description : undefined}>
              {selectedSpec.description}
            </p>
          </div>
          {needsDescToggle ? (
            <button
              type="button"
              className="fsc-more"
              aria-expanded={descOpen}
              aria-controls={`fsc-desc-${uid}`}
              onClick={() => setDescOpen((open) => !open)}
            >
              {descOpen ? 'Less' : 'More'}
            </button>
          ) : null}
          {selectedMeta.keys.length > 0 ? (
            <div className="fsc-keys-wrap">
              <span className="fsc-kicker">Key mechanics</span>
              <div className="fsc-keys">
                {selectedMeta.keys.map((key) => <span className="fsc-key" key={key}>{key}</span>)}
              </div>
            </div>
          ) : null}
          <div className="fsc-perks-head">
            <span className="fsc-kicker">Perks</span>
            <span className="fsc-perks-meta">
              {showAllPerksButton && !perksOpen
                ? `${previewPerks.length} of ${selectedPerks.length}`
                : `${selectedPerks.length} perk${selectedPerks.length === 1 ? '' : 's'}`}
            </span>
          </div>
          {selectedPerks.length === 0 ? (
            <p className="fsc-perks-empty">No perks are listed for this specialization in the data snapshot.</p>
          ) : (
            <>
              {!perksOpen && previewPerks.length > 0 ? (
                <ul className="fsc-perk-list is-preview" aria-label={`${selectedSpec.name} perk highlights`}>
                  {previewPerks.map((perk) => <PerkItem perk={perk} key={perk.id} />)}
                </ul>
              ) : null}
              {showAllPerksButton ? (
                <Accordion
                  className="fsc-perks-acc"
                  title={`View all ${selectedPerks.length} perks`}
                  meta={perksOpen ? `${selectedPerks.length} perks` : undefined}
                  open={perksOpen}
                  onOpenChange={setPerksOpen}
                >
                  <ul className="fsc-perk-list is-all" aria-label={`All ${selectedSpec.name} perks`}>
                    {selectedPerks.map((perk) => <PerkItem perk={perk} key={perk.id} />)}
                  </ul>
                </Accordion>
              ) : null}
            </>
          )}
          <div className="fsc-detail-actions">
            <button type="button" className="fsc-cta fsc-choose-inline" onClick={chooseSelected}>
              Choose {selectedSpec.name}
            </button>
            <button type="button" className="fsc-skip" onClick={onSkip} title="Any specialization is legal — skip for now">
              Skip for now
            </button>
          </div>
        </div>
      </aside>
    );
  };

  const footer = (
    <footer className="fsc-foot">
      <div className="fsc-foot-left" aria-live="polite">
        <span className={`fsc-foot-dot${selectedSpec && selectedSpec.id === currentId ? ' is-current' : ''}`} aria-hidden="true" />
        {selectedSpec ? (
          <span>{selectedSpec.name} selected{selectedSpec.id === currentId ? ' · current' : ''}</span>
        ) : (
          <span className="fsc-foot-none">Select a specialization to continue.</span>
        )}
      </div>
      <div className="fsc-foot-right">
        <button type="button" className="fsc-btn fsc-btn-ghost fsc-skip" onClick={onSkip} title="Any specialization is legal — skip for now">
          Skip for now
        </button>
        <button
          type="button"
          className="fsc-btn fsc-btn-gold fsc-choose-btn"
          disabled={!selectedSpec}
          onClick={chooseSelected}
        >
          {selectedSpec ? `Choose ${selectedSpec.name}` : 'Choose specialization'}
        </button>
      </div>
    </footer>
  );

  const layer = (
    <div
      ref={layerRef}
      className="fsc-layer"
      role="presentation"
      onMouseDown={(e) => { if (e.target === e.currentTarget) handleClose(); }}
    >
      <section
        ref={panelRef}
        className="fsc-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={subId}
        tabIndex={-1}
      >
        <header className="fsc-head">
          <span className="fsc-crest" aria-hidden="true">
            <svg viewBox="0 0 48 48" focusable="false">
              <defs>
                <linearGradient id={`fsc-gold-${uid}`} x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stopColor="#fbe4ae" />
                  <stop offset="0.55" stopColor="#d9b56a" />
                  <stop offset="1" stopColor="#a27d3e" />
                </linearGradient>
              </defs>
              <circle cx="24" cy="24" r="21" fill="none" stroke={`url(#fsc-gold-${uid})`} strokeWidth="1.5" strokeDasharray="3 4" />
              <path d="M24 4.5 42 24 24 43.5 6 24Z" fill="rgba(217,181,106,.16)" stroke={`url(#fsc-gold-${uid})`} strokeWidth="1.8" strokeLinejoin="round" />
              <path d="M24 12.5 33.5 24 24 35.5 14.5 24Z" fill={`url(#fsc-gold-${uid})`} />
              <circle cx="24" cy="24" r="2.8" fill="#0b0f17" />
              <path d="M24 0.8v3.4M24 43.8v3.4M0.8 24h3.4M43.8 24h3.4" stroke={`url(#fsc-gold-${uid})`} strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </span>
          <div className="fsc-head-text">
            <h2 className="fsc-title" id={titleId}>Choose specialization</h2>
            <p className="fsc-sub" id={subId}>Sets your team rules, perks and advisor.</p>
          </div>
          <button type="button" className="fsc-close" onClick={handleClose} aria-label="Close specialization chooser" title="Close">
            <X size={15} aria-hidden="true" />
          </button>
        </header>

        <div className="fsc-body">
          <div className="fsc-main">
            <div className="fsc-controls">
              <div className="fsc-search">
                <Search size={15} aria-hidden="true" className="fsc-search-ico" />
                <input
                  ref={searchRef}
                  data-autofocus
                  type="search"
                  className="fsc-search-input"
                  value={query}
                  onChange={(e) => onQueryChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape' && query) {
                      e.preventDefault();
                      e.stopPropagation();
                      clearQuery();
                    }
                    if (e.key === 'Enter') e.preventDefault();
                  }}
                  placeholder="Search specializations…"
                  aria-label="Search specializations"
                  autoComplete="off"
                  spellCheck={false}
                />
                {query ? (
                  <button type="button" className="fsc-search-clear" onClick={clearQuery} aria-label="Clear specialization search">
                    <X size={11} aria-hidden="true" />
                  </button>
                ) : null}
              </div>
              <div className="fsc-filter-row">
                <div className="fsc-filters" role="group" aria-label="Filter specializations">
                  {SPEC_FILTERS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={`fsc-filter${filter === item.id ? ' is-active' : ''}`}
                      aria-pressed={filter === item.id}
                      onClick={() => setFilterAndAnimate(item.id)}
                    >
                      {item.label}{' '}
                      <span className="fsc-fc">{counts[item.id]}</span>
                    </button>
                  ))}
                </div>
                <span className="fsc-count" role="status" aria-live="polite">{resultSummary}</span>
              </div>
            </div>

            {list.length === 0 ? (
              <div className="fsc-empty">
                <div className="fsc-empty-seal" aria-hidden="true">
                  <GameIcon kind="spec" id="spec:hell-knight" size={34} label="Specializations" />
                </div>
                <b>No specialization matches{trimmedQuery ? ` “${trimmedQuery}”` : ''}.</b>
                <span>Try another name or clear the filters.</span>
                <button type="button" className="fsc-mini" onClick={resetSearch}>Clear search &amp; filters</button>
              </div>
            ) : (
              <ul className="fsc-grid" key={gridNonce} aria-label="Specializations">
                {list.map((spec, index) => renderCard(spec, index))}
              </ul>
            )}
            <span className="sr-only" role="status" aria-live="polite">
              {selectedSpec ? `${selectedSpec.name} selected, ${selectedPerks.length} perks, ${selectedCategory?.label}.` : ''}
            </span>
          </div>
          {renderDetail()}
        </div>

        {footer}
      </section>
    </div>
  );
  if (typeof document === 'undefined') return layer;
  return createPortal(layer, document.body);
}

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Search, X } from 'lucide-react';
import type { AppData, Build, Perk, Spec } from '../../lib/types';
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
 * Compact list + detail specialization chooser. Selecting a row only highlights it; the
 * primary "Choose <Name>" button calls `onChoose`, while Skip for now calls `onSkip`.
 * Closing via X / backdrop / Escape calls `onClose` when provided, otherwise `onSkip`.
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
      <span className="fsc-seal-icon" key={animateKey ?? 'seal'}>
        <GameIcon kind="spec" id={spec.id} size={Math.max(16, Math.round(size * 0.56))} animate="none" label={spec.name} />
      </span>
      <svg className="fsc-seal-ring" viewBox="0 0 64 64" focusable="false" aria-hidden="true">
        <rect className="fsc-seal-track" x="3" y="3" width="58" height="58" rx="4" />
        <rect className="fsc-seal-draw" x="3" y="3" width="58" height="58" rx="4" pathLength={1} />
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

  const clearQuery = () => {
    if (query === '') return;
    setQuery('');
    searchRef.current?.focus();
  };

  const resetSearch = () => {
    setQuery('');
    setFilter(DEFAULT_SPEC_FILTER);
    window.setTimeout(() => searchRef.current?.focus(), 0);
  };

  const chooseSelected = () => {
    if (selectedSpec) onChoose(selectedSpec.id);
  };

  const renderRow = (spec: Spec) => {
    const meta = specMeta(spec.id);
    const perks = perksBySpecId.get(spec.id) ?? [];
    const category = specCategory(spec);
    const isSelected = selectedId === spec.id;
    const isCurrent = currentId === spec.id;
    return (
      <li key={spec.id} className="fsc-row-item">
        <button
          type="button"
          className={`fsc-row${isSelected ? ' is-selected' : ''}${isCurrent ? ' is-current' : ''}`}
          style={{ '--acc': meta.acc } as CSSProperties}
          aria-pressed={isSelected}
          onClick={() => selectSpec(spec.id)}
          aria-label={`Select ${spec.name}${isCurrent ? ' (current specialization)' : ''}${isSelected ? ', selected' : ''}`}
        >
          <span className="fsc-row-ico" aria-hidden="true">
            <GameIcon kind="spec" id={spec.id} size={20} animate="none" />
          </span>
          <span className="fsc-row-body">
            <span className="fsc-row-top">
              <span className="fsc-row-name">{spec.name}</span>
              {isCurrent ? <span className="fsc-tag is-current">Current</span> : null}
              {spec.isNew2_0 ? <span className="fsc-tag is-new">2.0</span> : null}
              <span className={`fsc-cat is-${category.id}`}>{category.label}</span>
            </span>
            <span className="fsc-row-tags">
              <span className="fsc-tag is-acc">{meta.tags[0]}</span>
              <span className="fsc-tag">{meta.tags[1]}</span>
            </span>
            <span className="fsc-row-hook">{meta.hook}</span>
          </span>
          <span className="fsc-row-side">
            <span className="fsc-chip">{perks.length} perk{perks.length === 1 ? '' : 's'}</span>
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
              <GameIcon kind="spec" id="spec:hell-knight" size={30} animate="none" label="Specializations" />
            </span>
            <h3>Select a specialization</h3>
            <p>Pick a specialization from the list to preview its perks, rules and role.</p>
            <button type="button" className="fsc-skip" onClick={onSkip} title="Any specialization is legal — skip for now">
              Skip for now
            </button>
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
        <div className="fsc-detail-body" key={selectedSpec.id}>
          <div className="fsc-detail-head">
            <SpecSealIcon
              spec={selectedSpec}
              meta={selectedMeta}
              size={54}
              stamped
              animateKey={`detail-${selectedSpec.id}-${stampNonce}`}
            />
            <div className="fsc-detail-id">
              <h3 className="fsc-detail-name" id="fsc-detail-name">{selectedSpec.name}</h3>
              <div className="fsc-detail-tags">
                <span className="fsc-tag is-acc">{selectedMeta.tags[0]}</span>
                <span className="fsc-tag">{selectedMeta.tags[1]}</span>
                <span className={`fsc-cat is-${selectedCategory.id}`}>{selectedCategory.label}</span>
                {isCurrent ? <span className="fsc-tag is-current">Current</span> : null}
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
                <button
                  type="button"
                  className={`fsc-perks-toggle${perksOpen ? ' is-open' : ''}`}
                  aria-expanded={perksOpen}
                  onClick={() => setPerksOpen((v) => !v)}
                >
                  <span>{perksOpen ? `Hide full perk list` : `View all ${selectedPerks.length} perks`}</span>
                  <ChevronDown size={13} aria-hidden="true" />
                </button>
              ) : null}
              {perksOpen ? (
                <ul className="fsc-perk-list is-all" aria-label={`All ${selectedSpec.name} perks`}>
                  {selectedPerks.map((perk) => <PerkItem perk={perk} key={perk.id} />)}
                </ul>
              ) : null}
            </>
          )}
        </div>
        <div className="fsc-detail-actions">
          <button type="button" className="btn btn-primary fsc-cta fsc-choose-inline" onClick={chooseSelected} disabled={!selectedSpec}>
            Choose {selectedSpec.name}
          </button>
          <button type="button" className="btn btn-ghost fsc-skip" onClick={onSkip} title="Any specialization is legal — skip for now">
            Skip for now
          </button>
        </div>
      </aside>
    );
  };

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
            <svg viewBox="0 0 24 24" width="18" height="18" focusable="false">
              <path d="M12 2.5 21 12l-9 9.5L3 12Z" fill="rgba(192,162,92,.14)" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
              <path d="M12 7.2 16.4 12 12 16.8 7.6 12Z" fill="currentColor" />
            </svg>
          </span>
          <div className="fsc-head-text">
            <h2 className="fsc-title" id={titleId}>Choose specialization</h2>
            <p className="fsc-sub" id={subId}>Sets your team rules, perks and advisor.</p>
          </div>
          <span className="fsc-head-count" role="status" aria-live="polite">{resultSummary}</span>
          <button type="button" className="icon-btn fsc-close" onClick={handleClose} aria-label="Close specialization chooser" title="Close (Esc)">
            <X size={15} aria-hidden="true" />
          </button>
        </header>

        <div className="fsc-body">
          <div className="fsc-main">
            <div className="fsc-controls">
              <div className="search-field fsc-search">
                <Search size={14} aria-hidden="true" />
                <input
                  ref={searchRef}
                  data-autofocus
                  type="search"
                  className="fsc-search-input"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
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
                  <button type="button" className="search-clear fsc-search-clear" onClick={clearQuery} aria-label="Clear specialization search">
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
                      onClick={() => setFilter(item.id)}
                    >
                      {item.label}{' '}
                      <span className="fsc-fc">{counts[item.id]}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {list.length === 0 ? (
              <div className="fsc-empty">
                <div className="fsc-empty-seal" aria-hidden="true">
                  <GameIcon kind="spec" id="spec:hell-knight" size={28} animate="none" label="Specializations" />
                </div>
                <b>No specialization matches{trimmedQuery ? ` “${trimmedQuery}”` : ''}.</b>
                <span>Try another name or clear the filters.</span>
                <button type="button" className="btn btn-secondary btn-sm fsc-mini" onClick={resetSearch}>Clear search &amp; filters</button>
              </div>
            ) : (
              <ul className="fsc-list" aria-label="Specializations">
                {list.map((spec) => renderRow(spec))}
              </ul>
            )}
            <span className="sr-only" role="status" aria-live="polite">
              {selectedSpec ? `${selectedSpec.name} selected, ${selectedPerks.length} perks, ${selectedCategory?.label}.` : ''}
            </span>
          </div>
          {renderDetail()}
        </div>
      </section>
    </div>
  );
  if (typeof document === 'undefined') return layer;
  return createPortal(layer, document.body);
}

import { useMemo, useState } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';
import type { AppData, Build, Perk, Spec } from '../../lib/types';
import { Modal } from '../../components/ui';
import { SpecSeal } from '../../components/Motion';
import {
  DEFAULT_SPEC_FILTER, SPEC_FILTERS, filterSpecs, specAbbr, specFilterCounts, specPerksFor, specTags,
} from './specChooserHelpers';
import type { SpecFilterId } from './specChooserHelpers';
import './specChooser.css';

export interface SpecChooserProps {
  open: boolean;
  build: Build;
  data: AppData;
  onChoose: (specId: string) => void;
  onSkip: () => void;
  onClose?: () => void;
}

/**
 * Specialization-first chooser modal. Selecting a card only highlights it; the primary Choose
 * button (footer or selected card) calls `onChoose`, while "Any specialization — skip for now"
 * always calls `onSkip`. Closing via X/Escape calls `onClose` when provided, otherwise `onSkip`.
 */
export function SpecChooser(props: SpecChooserProps) {
  if (!props.open) return null;
  return <SpecChooserSession {...props} />;
}

function SpecChooserSession({ build, data, onChoose, onSkip, onClose }: SpecChooserProps) {
  const currentId = build.specializationId && data.specs.some((spec) => spec.id === build.specializationId)
    ? build.specializationId
    : null;
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<SpecFilterId>(DEFAULT_SPEC_FILTER);
  const [selectedId, setSelectedId] = useState<string | null>(currentId);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const handleClose = () => {
    if (onClose) onClose();
    else onSkip();
  };

  const perkById = useMemo(() => new Map(data.perks.map((perk) => [perk.id, perk])), [data.perks]);
  const counts = useMemo(() => specFilterCounts(data.specs), [data.specs]);
  const list = useMemo(() => filterSpecs(data.specs, query, filter), [data.specs, query, filter]);
  const perksBySpecId = useMemo(() => {
    const map = new Map<string, Perk[]>();
    for (const spec of data.specs) map.set(spec.id, specPerksFor(spec, data.perks, perkById));
    return map;
  }, [data.specs, data.perks, perkById]);

  const selectedSpec = selectedId ? data.specs.find((spec) => spec.id === selectedId) ?? null : null;
  const selectedPerkCount = selectedSpec ? (perksBySpecId.get(selectedSpec.id)?.length ?? 0) : 0;
  const currentSpec = currentId ? data.specs.find((spec) => spec.id === currentId) ?? null : null;
  const trimmedQuery = query.trim();
  const hasActiveFilters = trimmedQuery !== '' || filter !== DEFAULT_SPEC_FILTER;

  const resetSearch = () => {
    setQuery('');
    setFilter(DEFAULT_SPEC_FILTER);
  };

  const renderCard = (spec: Spec) => {
    const perks = perksBySpecId.get(spec.id) ?? [];
    const abbr = specAbbr(spec);
    const isSelected = selectedId === spec.id;
    const isCurrent = currentId === spec.id;
    const expanded = expandedId === spec.id;
    const perksId = `fsc-perks-${spec.id.replace(/[^a-zA-Z0-9_-]+/g, '-')}`;
    const tags = specTags(spec);
    return (
      <li
        key={spec.id}
        className={`fsc-card${isSelected ? ' is-selected' : ''}${isCurrent ? ' is-current' : ''}`}
      >
        <button
          type="button"
          className="fsc-card-pick"
          aria-pressed={isSelected}
          onClick={() => setSelectedId(spec.id)}
          aria-label={`Select ${spec.name}${isCurrent ? ' (current specialization)' : ''}${isSelected ? ', selected' : ''}`}
        >
          <SpecSeal
            abbr={abbr}
            name={spec.name}
            size={46}
            active={isSelected || isCurrent}
            animateKey={isSelected ? 'selected' : 'idle'}
            className="fsc-seal"
          />
          <span className="fsc-card-content">
            <span className="fsc-card-top">
              <span className="fsc-card-name">{spec.name}</span>
              <span className="fsc-card-tags">
                {isCurrent ? <span className="mini-tag mini-gold">Current</span> : null}
                {tags.filter((tag) => tag.id !== 'starter').map((tag) => (
                  <span
                    key={tag.id}
                    className={`pill ${tag.tone === 'blue' ? 'pill-blue' : tag.tone === 'red' ? 'pill-red' : 'pill-gold'}`}
                  >
                    {tag.label}
                  </span>
                ))}
                {spec.starterAllowed ? (
                  <span className="mini-tag fsc-starter-tag" title="Can be chosen as a starting specialization">Starter</span>
                ) : (
                  <span className="mini-tag fsc-starter-tag is-no" title="Not available as a starting specialization">Not starter</span>
                )}
              </span>
            </span>
            <span className="fsc-card-desc clamp-2" title={spec.description}>{spec.description}</span>
          </span>
        </button>
        <div className="fsc-card-foot">
          <span className="fsc-card-meta">
            {perks.length} perk{perks.length === 1 ? '' : 's'}
            {spec.unlockText ? <span className="fsc-card-unlock" title={spec.unlockText}>Unlock: {spec.unlock?.[0]?.label ?? 'see unlock notes'}</span> : null}
          </span>
          <span className="fsc-card-actions">
            <button
              type="button"
              className="btn btn-sm btn-ghost fsc-perks-toggle"
              aria-expanded={expanded}
              aria-controls={perksId}
              onClick={() => setExpandedId((prev) => (prev === spec.id ? null : spec.id))}
            >
              <ChevronDown size={13} aria-hidden="true" className={expanded ? 'is-open' : ''} />
              {expanded ? `Hide perks (${perks.length})` : `View perks (${perks.length})`}
            </button>
            {isSelected ? (
              <button
                type="button"
                className="btn btn-sm btn-primary fsc-card-choose"
                onClick={() => onChoose(spec.id)}
              >
                Choose {spec.name}
              </button>
            ) : null}
          </span>
        </div>
        {expanded ? (
          <div className="fsc-perks" id={perksId}>
            {perks.length === 0 ? (
              <p className="fsc-perks-empty">No perks are listed for this specialization in the data snapshot.</p>
            ) : (
              <ul className="fsc-perk-list" aria-label={`${spec.name} perks`}>
                {perks.map((perk) => (
                  <li key={perk.id} className="fsc-perk">
                    <span className="fsc-perk-name">{perk.name}</span>
                    <span className="fsc-perk-meta">
                      {perk.ascension ? 'Ascension · ' : ''}
                      {perk.ranks} rank{perk.ranks === 1 ? '' : 's'} · {perk.costPerRank} pt/rank
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null}
      </li>
    );
  };

  const footer = (
    <div className="fsc-foot">
      <div className="fsc-foot-status" aria-live="polite">
        {selectedSpec ? (
          <>
            <span className="fsc-foot-label">Selected</span>
            <strong>{selectedSpec.name}</strong>
            <span className="fsc-foot-dot" aria-hidden="true">·</span>
            <span>{selectedPerkCount} perk{selectedPerkCount === 1 ? '' : 's'}</span>
            {selectedSpec.id === currentId ? <span className="mini-tag mini-gold">Current</span> : null}
          </>
        ) : (
          <span className="fsc-foot-none">
            {currentSpec ? `Current: ${currentSpec.name}. Select a card to choose another.` : 'Select a specialization card to continue.'}
          </span>
        )}
      </div>
      <div className="fsc-foot-actions">
        <button type="button" className="btn btn-sm btn-ghost fsc-skip" onClick={onSkip}>
          Any specialization — skip for now
        </button>
        <button
          type="button"
          className="btn btn-sm btn-primary fsc-choose-btn"
          disabled={!selectedSpec}
          onClick={() => { if (selectedSpec) onChoose(selectedSpec.id); }}
        >
          {selectedSpec ? `Choose ${selectedSpec.name}` : 'Choose specialization'}
        </button>
      </div>
    </div>
  );

  return (
    <Modal
      open
      onClose={handleClose}
      title="Choose specialization"
      subtitle="Pick the specialization that shapes this build's perks and Anointments — or skip and choose it later."
      size="lg"
      className="fsc-modal"
      bodyClassName="fsc-body"
      footer={footer}
    >
      <div className="fsc-controls">
        <div className="search-field fsc-search">
          <Search size={15} aria-hidden="true" />
          <input
            type="search"
            data-autofocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, abbreviation, description, or unlock…"
            aria-label="Search specializations by name, abbreviation, description, or unlock"
            autoComplete="off"
            spellCheck={false}
          />
          {query ? (
            <button
              type="button"
              className="search-clear"
              onClick={() => setQuery('')}
              aria-label="Clear specialization search"
            >
              <X size={12} aria-hidden="true" />
            </button>
          ) : null}
        </div>
        <div className="fsc-chips chip-row" role="group" aria-label="Filter specializations">
          {SPEC_FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`chip fsc-chip${filter === item.id ? ' is-active' : ''}`}
              aria-pressed={filter === item.id}
              onClick={() => setFilter(item.id)}
            >
              {item.label}
              <span className="chip-count">{counts[item.id]}</span>
            </button>
          ))}
        </div>
        <div className="fsc-status">
          <span>
            <strong>{list.length}</strong> specialization{list.length === 1 ? '' : 's'}
            {' '}· starter-eligible first
          </span>
          {currentSpec ? (
            <span className="fsc-status-current" title={`Current specialization: ${currentSpec.name}`}>
              Current: <strong>{currentSpec.name}</strong>
            </span>
          ) : null}
        </div>
      </div>
      {list.length === 0 ? (
        <div className="fsc-empty">
          <p>
            No specializations match {trimmedQuery ? `“${trimmedQuery}”` : 'this filter'}
            {trimmedQuery && filter !== DEFAULT_SPEC_FILTER ? ' with the selected filter' : ''}.
          </p>
          <button type="button" className="btn btn-sm" onClick={resetSearch}>Reset search &amp; filters</button>
        </div>
      ) : (
        <ul className="fsc-list" aria-label="Specializations, starter-eligible first">
          {list.map((spec) => renderCard(spec))}
        </ul>
      )}
    </Modal>
  );
}

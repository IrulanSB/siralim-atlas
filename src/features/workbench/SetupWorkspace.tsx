import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { Check, Minus, Plus, Search, X } from 'lucide-react';
import type { AppData, Build, DataIndexes, Perk, Spec } from '../../lib/types';
import { GameIcon } from '../../components/GameIcon';
import { InfoTip } from '../../components/InfoTip';
import { Modal } from '../../components/ui';
import { GlossaryText } from './glossary';
import {
  DEFAULT_SPEC_FILTER, SPEC_FILTERS, filterSpecs, perkCostLabel, specCategory, specFilterCounts, specMeta,
  specPerksFor,
} from './specChooserHelpers';
import type { SpecFilterId } from './specChooserHelpers';
import {
  applySetupDraft, clearDraftPerks, createSetupDraft, draftPerkRank, fillDraftPerks, lowerDraftAnointmentsToCap,
  setDraftPerkRank, setupAnointmentCap, setupDraftChanged, setupPerkPoints, switchDraftSpec,
  toggleDraftAnointment,
} from './setupHelpers';
import type { SetupDraft } from './setupHelpers';
import './setup.css';

export interface SetupWorkspaceProps {
  build: Build;
  data: AppData;
  index: DataIndexes;
  /** True when this is the first-run setup for a build that has no specialization yet. */
  firstRun?: boolean;
  /** Save valid picks and open the Slot 01 creature picker when Slot 01 is empty. */
  onConfirm: (draft: SetupDraft) => void;
  /** Save valid picks and return to the sheet with no forced picker (Esc / × / Back / CTA-less exit). */
  onSaveExit: (draft: SetupDraft) => void;
  /** First run: leave specialization unchosen; otherwise discard changes and return to the sheet. */
  onSkip: () => void;
}

interface PendingCapChange {
  kind: 'switch' | 'ascension';
  specId: string | null;
  ascensionValue: boolean;
  nextCap: number;
  prevCap: number;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function Seal({ spec, size = 44, animateKey }: { spec: Spec; size?: number; animateKey?: string | number }) {
  const meta = specMeta(spec.id);
  return (
    <span
      className="setup-seal"
      style={{ width: size, height: size, '--acc': meta.acc } as CSSProperties}
      aria-hidden="true"
    >
      <span className="setup-seal-ico" key={animateKey}>
        <GameIcon kind="spec" id={spec.id} size={Math.max(16, Math.round(size * 0.56))} animate="none" label={spec.name} />
      </span>
    </span>
  );
}

export function SetupWorkspace({
  build, data, index, firstRun = false, onConfirm, onSaveExit, onSkip,
}: SetupWorkspaceProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<SpecFilterId>(DEFAULT_SPEC_FILTER);
  const [draft, setDraft] = useState<SetupDraft>(() => createSetupDraft(build));
  const [pending, setPending] = useState<PendingCapChange | null>(null);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [stampNonce, setStampNonce] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Reset the draft whenever a different build opens in this workspace.
  useEffect(() => {
    const next = createSetupDraft(build);
    setDraft(next);
    setPending(null);
    setDiscardOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [build.id]);

  const perkById = useMemo(() => new Map(data.perks.map((p) => [p.id, p])), [data.perks]);
  const counts = useMemo(() => specFilterCounts(data.specs), [data.specs]);
  const list = useMemo(() => filterSpecs(data.specs, query, filter), [data.specs, query, filter]);
  const selectedSpec = draft.specId ? data.specs.find((s) => s.id === draft.specId) ?? null : null;
  const selectedMeta = selectedSpec ? specMeta(selectedSpec.id) : null;
  const selectedCategory = selectedSpec ? specCategory(selectedSpec) : null;
  const perks = useMemo(() => (selectedSpec ? specPerksFor(selectedSpec, data.perks, perkById) : []), [selectedSpec, data.perks, perkById]);
  const cap = setupAnointmentCap(build, draft, data);
  const pointsSpent = setupPerkPoints(build, draft, data);
  const changed = setupDraftChanged(build, draft);
  const canConfirm = !!draft.specId && changed;
  const isFirstRun = firstRun || !build.specializationId;
  const rankOf = (perk: Perk) => draftPerkRank(draft, perk);
  const titleId = `setup-title-${uid}`;

  const selectedInList = draft.specId && list.some((s) => s.id === draft.specId) ? draft.specId : null;

  const requestSpecChange = useCallback((specId: string) => {
    setDraft((prev) => {
      if (prev.specId === specId) return prev;
      const tentative = switchDraftSpec(prev, specId);
      const prevCap = setupAnointmentCap(build, prev, data);
      const nextCap = setupAnointmentCap(build, tentative, data);
      if (prev.anointments.length > nextCap) {
        setPending({ kind: 'switch', specId, ascensionValue: prev.ascensionAllSpecs, nextCap, prevCap });
        return prev;
      }
      setStampNonce((n) => n + 1);
      return tentative;
    });
  }, [build, data]);

  const requestAscensionChange = useCallback((value: boolean) => {
    setDraft((prev) => {
      if (prev.ascensionAllSpecs === value) return prev;
      const tentative = { ...prev, ascensionAllSpecs: value };
      const prevCap = setupAnointmentCap(build, prev, data);
      const nextCap = setupAnointmentCap(build, tentative, data);
      if (prev.anointments.length > nextCap) {
        setPending({ kind: 'ascension', specId: prev.specId, ascensionValue: value, nextCap, prevCap });
        return prev;
      }
      return tentative;
    });
  }, [build, data]);

  const confirmPendingCap = () => {
    if (!pending) return;
    setDraft((prev) => {
      let next = prev;
      if (pending.kind === 'switch') {
        next = switchDraftSpec(prev, pending.specId);
        setStampNonce((n) => n + 1);
      } else {
        next = { ...prev, ascensionAllSpecs: pending.ascensionValue };
      }
      return lowerDraftAnointmentsToCap(next, pending.nextCap);
    });
    setPending(null);
  };

  const handleSaveExit = useCallback(() => {
    if (pending) return;
    onSaveExit(draft);
  }, [draft, onSaveExit, pending]);

  const handleConfirm = useCallback(() => {
    if (!canConfirm || pending) return;
    onConfirm(draft);
  }, [canConfirm, draft, onConfirm, pending]);

  const discardDraft = useCallback(() => {
    setDraft(createSetupDraft(build));
    setPending(null);
    setDiscardOpen(false);
    setStampNonce((n) => n + 1);
    onSkip();
  }, [build, onSkip]);

  const requestDiscard = useCallback(() => {
    if (changed) {
      setDiscardOpen(true);
      return;
    }
    discardDraft();
  }, [changed, discardDraft]);

  // Esc saves valid picks and exits to the sheet; Ctrl/Cmd+Enter confirms.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (pending) return;
      if (e.key === 'Escape' && !e.defaultPrevented) {
        if (document.querySelector('[aria-modal="true"]')) return;
        e.preventDefault();
        handleSaveExit();
      } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        if (document.querySelector('[aria-modal="true"]')) return;
        e.preventDefault();
        handleConfirm();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [handleConfirm, handleSaveExit, pending]);

  // Focus the search field on desktop only. On narrow viewports (embedded in the Sheet) mobile
  // browsers scroll the whole page to reveal a focused field; a fresh load must stay at scrollY 0.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    if (window.matchMedia('(max-width: 1023px)').matches) return;
    const timer = window.setTimeout(() => {
      const active = document.activeElement;
      if (active && active !== document.body && active !== document.documentElement) return;
      searchRef.current?.focus({ preventScroll: true });
    }, 20);
    return () => window.clearTimeout(timer);
  }, []);

  // Keep the selected row visible in the list when navigating with the keyboard. Scroll only the
  // list container itself — scrollIntoView() would also drag the page to the Spec & Perks pane.
  useEffect(() => {
    if (!selectedInList) return;
    const sheet = listRef.current;
    const row = sheet?.querySelector<HTMLElement>(`[data-spec-id="${CSS.escape(selectedInList)}"]`);
    if (!row || !sheet) return;
    const rowRect = row.getBoundingClientRect();
    const sheetRect = sheet.getBoundingClientRect();
    if (rowRect.top < sheetRect.top) sheet.scrollTop -= sheetRect.top - rowRect.top;
    else if (rowRect.bottom > sheetRect.bottom) sheet.scrollTop += rowRect.bottom - sheetRect.bottom;
  }, [selectedInList]);

  const moveSelection = (dir: 1 | -1 | 'first' | 'last') => {
    if (list.length === 0) return;
    let idx = list.findIndex((s) => s.id === draft.specId);
    if (idx < 0) idx = 0;
    let nextIdx = idx;
    if (dir === 'first') nextIdx = 0;
    else if (dir === 'last') nextIdx = list.length - 1;
    else nextIdx = (idx + dir + list.length) % list.length;
    requestSpecChange(list[nextIdx].id);
  };

  const onLeftKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const target = e.target as Element | null;
    const onSearch = target === searchRef.current;
    const onRow = !!target && typeof (target as Element).closest === 'function' && !!target.closest('.setup-row');
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveSelection(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveSelection(-1);
    } else if (e.key === 'Home' && (onSearch || onRow)) {
      e.preventDefault();
      moveSelection('first');
    } else if (e.key === 'End' && (onSearch || onRow)) {
      e.preventDefault();
      moveSelection('last');
    } else if (e.key === 'Enter' && (onSearch || onRow)) {
      e.preventDefault();
      handleConfirm();
    }
  };

  const applyDraft = (updater: (prev: SetupDraft) => SetupDraft) => setDraft((prev) => updater(prev));

  return (
    <div className="setup" role="region" aria-labelledby={titleId}>
      <header className="setup-head">
        <div className="setup-head-title">
          <h2 id={titleId}>Spec &amp; Perks</h2>
          <span className="setup-head-sub">
            {selectedSpec ? `${selectedSpec.name} · ${pointsSpent} pts · Anointments ${draft.anointments.length}/${cap}` : 'Choose a specialization'}
          </span>
        </div>
        <div className="setup-head-actions">
          {isFirstRun ? (
            <button type="button" className="btn btn-ghost btn-sm setup-skip" onClick={discardDraft} aria-label="Skip for now — any specialization is legal, choose later">
              Skip for now
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-ghost btn-sm setup-skip setup-discard"
              onClick={requestDiscard}
              disabled={!changed}
              aria-label="Discard changes — leave the saved specialization and perks as they were"
            >
              Discard changes
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary btn-sm setup-cta"
            onClick={handleConfirm}
            disabled={!canConfirm}
            aria-label={canConfirm
              ? 'Save & add creatures — save specialization and perks, then choose a creature for Slot 01 (Ctrl/⌘+Enter)'
              : 'Save & add creatures — select a specialization or edit a perk to continue'}
          >
            Save &amp; add creatures
          </button>
        </div>
      </header>

      <div className="setup-body">
        {/* Left: searchable 43-spec list + category filters */}
        <section className="setup-left" aria-label="Specializations" onKeyDown={onLeftKeyDown}>
          <div className="setup-controls">
            <div className="search-field setup-search">
              <Search size={14} aria-hidden="true" />
              <input
                ref={searchRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && query) {
                    e.preventDefault();
                    e.stopPropagation();
                    setQuery('');
                  }
                }}
                placeholder="Search specializations…"
                aria-label="Search specializations"
                autoComplete="off"
                spellCheck={false}
              />
              {query ? (
                <button type="button" className="search-clear" onClick={() => { setQuery(''); searchRef.current?.focus(); }} aria-label="Clear specialization search">
                  <X size={11} aria-hidden="true" />
                </button>
              ) : null}
            </div>
            <div className="setup-filters" role="group" aria-label="Filter specializations">
              {SPEC_FILTERS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`setup-filter${filter === item.id ? ' is-active' : ''}`}
                  aria-pressed={filter === item.id}
                  onClick={() => setFilter(item.id)}
                >
                  {item.label} <span className="setup-fc">{counts[item.id]}</span>
                </button>
              ))}
            </div>
            <div className="setup-count" role="status" aria-live="polite">
              {`${list.length} of ${data.specs.length} specializations`}
            </div>
          </div>

          <div className="setup-list" ref={listRef} role="listbox" aria-label="Specializations">
            {list.length === 0 ? (
              <div className="setup-empty">
                <b>No specialization matches{query.trim() ? ` “${query.trim()}”` : ''}.</b>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setQuery(''); setFilter(DEFAULT_SPEC_FILTER); searchRef.current?.focus(); }}>
                  Clear search &amp; filters
                </button>
              </div>
            ) : list.map((spec) => {
              const meta = specMeta(spec.id);
              const category = specCategory(spec);
              const isSelected = draft.specId === spec.id;
              const isCurrent = build.specializationId === spec.id;
              const specPerks = specPerksFor(spec, data.perks, perkById);
              return (
                <button
                  key={spec.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  data-spec-id={spec.id}
                  className={`setup-row${isSelected ? ' is-selected' : ''}${isCurrent ? ' is-current' : ''}`}
                  style={{ '--acc': meta.acc } as CSSProperties}
                  onClick={() => requestSpecChange(spec.id)}
                  onMouseMove={(e) => { if (e.buttons === 0 && document.activeElement === searchRef.current) return; }}
                >
                  <span className="setup-row-ico" aria-hidden="true">
                    <GameIcon kind="spec" id={spec.id} size={20} animate="none" />
                  </span>
                  <span className="setup-row-body">
                    <span className="setup-row-top">
                      <span className="setup-row-name">{spec.name}</span>
                      {isCurrent ? <span className="setup-tag is-current">Current</span> : null}
                      {spec.isNew2_0 ? <span className="setup-tag is-new">2.0</span> : null}
                      <span className={`setup-cat is-${category.id}`}>{category.label}</span>
                    </span>
                    <span className="setup-row-tags">
                      <span className="setup-tag is-acc">{meta.tags[0]}</span>
                      <span className="setup-tag">{meta.tags[1]}</span>
                    </span>
                  </span>
                  <span className="setup-row-side">{specPerks.length}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Middle: real role tags / description / key mechanics */}
        <section className="setup-detail" aria-label="Specialization details" style={selectedMeta ? { '--acc': selectedMeta.acc } as CSSProperties : undefined}>
          {selectedSpec && selectedMeta && selectedCategory ? (
            <div className="setup-detail-body" key={selectedSpec.id}>
              <div className="setup-detail-head">
                <Seal spec={selectedSpec} size={54} animateKey={`${selectedSpec.id}:${stampNonce}`} />
                <div className="setup-detail-id">
                  <h3>{selectedSpec.name}</h3>
                  <div className="setup-detail-tags">
                    <span className="setup-tag is-acc">{selectedMeta.tags[0]}</span>
                    <span className="setup-tag">{selectedMeta.tags[1]}</span>
                    <span className={`setup-cat is-${selectedCategory.id}`}>{selectedCategory.label}</span>
                    {build.specializationId === selectedSpec.id ? <span className="setup-tag is-current">Current</span> : null}
                    {selectedSpec.isNew2_0 ? <span className="setup-tag is-new">New in 2.0</span> : null}
                  </div>
                </div>
              </div>
              <p className="setup-hook">{selectedMeta.hook}</p>
              <p className="setup-desc">{selectedSpec.description}</p>
              {selectedMeta.keys.length > 0 ? (
                <div className="setup-keys-wrap">
                  <span className="setup-kicker">Key mechanics</span>
                  <div className="setup-keys">
                    {selectedMeta.keys.map((key) => <span className="setup-key" key={key}>{key}</span>)}
                  </div>
                </div>
              ) : null}
              <dl className="setup-stats">
                <div><dt>Perks</dt><dd>{perks.length}</dd></div>
                <div><dt>Max ranks</dt><dd>{perks.reduce((n, p) => n + p.ranks, 0)}</dd></div>
                <div><dt>Anointment cap</dt><dd>{cap}</dd></div>
                <div><dt>Points spent</dt><dd>{pointsSpent}</dd></div>
              </dl>
              {selectedSpec.description.length > 0 ? (
                <p className="setup-hint">Existing saved perk ranks for every specialization are kept when you switch.</p>
              ) : null}
            </div>
          ) : (
            <div className="setup-detail-empty">
              <Seal spec={data.specs[0]} size={44} />
              <h3>Select a specialization</h3>
              <p>Pick from the list to read its roles and edit its perks.</p>
              <button type="button" className="btn btn-ghost btn-sm" onClick={isFirstRun ? discardDraft : requestDiscard}>
                {isFirstRun ? 'Skip for now' : 'Discard changes'}
              </button>
            </div>
          )}
        </section>

        {/* Right: full inline perk editor */}
        <section className="setup-perks" aria-label="Perk editor">
          {selectedSpec ? (
            <>
              <div className="setup-perks-head">
                <div className="setup-perks-title">
                  <h3>Perks</h3>
                  <span className="setup-perks-sum">{pointsSpent} pts · {draft.anointments.length}/{cap} Anointments</span>
                </div>
                <div className="setup-pips" aria-label={`${draft.anointments.length} of ${cap} Anointments equipped`}>
                  {Array.from({ length: Math.max(cap, draft.anointments.length) }, (_, i) => (
                    <span key={i} className={`setup-pip${i < draft.anointments.length ? ' is-on' : ''}${i >= cap ? ' is-over' : ''}`} />
                  ))}
                </div>
                <div className="setup-perks-actions" role="group" aria-label="Perk quick actions">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => applyDraft((prev) => fillDraftPerks(prev, data, 'max-normal'))}
                    disabled={perks.length === 0}
                    aria-label="Max normal — max every non-Ascension perk in this tree"
                  >
                    Max normal
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => applyDraft((prev) => clearDraftPerks(prev, data))}
                    disabled={!perks.some((p) => rankOf(p) > 0)}
                    aria-label="Clear — clear every rank in this specialization"
                  >
                    Clear
                  </button>
                </div>
                <label className="setup-asc-toggle">
                  <input
                    type="checkbox"
                    checked={draft.ascensionAllSpecs}
                    onChange={(e) => requestAscensionChange(e.target.checked)}
                  />
                  <span className="setup-asc-box" aria-hidden="true"><Check size={12} /></span>
                  <span>Include Ascension</span>
                  <span className="sr-only"> — Royal Highborn counts all specs as ascended (+5 instead of +3 Anointment cap); Max also fills Ascension perks</span>
                </label>
                <InfoTip
                  label="About Include Ascension"
                  content="Royal Highborn counts all specs as ascended (+5 instead of +3 Anointment cap); Max also fills Ascension perks."
                  placement="top"
                />
              </div>

              {perks.length === 0 ? (
                <p className="setup-perks-empty">No perks are listed for this specialization in the data snapshot.</p>
              ) : (
                <ul className="setup-perk-list">
                  {perks.map((perk, i) => {
                    const rank = rankOf(perk);
                    const isAnointed = draft.anointments.includes(perk.id);
                    const atCap = draft.anointments.length >= cap;
                    const anointDisabled = !perk.anointmentEligible || (!isAnointed && atCap);
                    const subtotal = rank * perk.costPerRank;
                    const maxTotal = perk.ranks * perk.costPerRank;
                    const anointTitle = !perk.anointmentEligible
                      ? `${perk.name} cannot be an Anointment${perk.anointmentExcludedBy2_0 ? ' (excluded in 2.0)' : ''}`
                      : isAnointed
                        ? `Remove ${perk.name} from Anointments`
                        : atCap
                          ? `Anointment cap ${cap} reached — remove one first`
                          : `Add ${perk.name} as an Anointment`;
                    return (
                      <li key={perk.id} className={`setup-perk${rank > 0 ? ' is-active' : ''}${isAnointed ? ' is-anointed' : ''}`} data-perk-id={perk.id}>
                        <div className="setup-perk-head">
                          <span className="setup-perk-name">
                            {perk.name}
                            {perk.ascension ? <span className="setup-tag is-asc">Ascension</span> : null}
                            {isAnointed ? <span className="setup-tag is-anoint">Anointed</span> : null}
                          </span>
                          <InfoTip
                            plain
                            placement="top"
                            triggerClassName="setup-perk-cost"
                            label={`How ${perk.name} point cost works`}
                            content={`Each rank costs ${perk.costPerRank} point${perk.costPerRank === 1 ? '' : 's'}. Rank changes here stay a draft — lowering a rank frees those points before you confirm.`}
                          >
                            {subtotal > 0 ? `${subtotal} pts` : `${perk.costPerRank} pts/rank`} · max {maxTotal}
                          </InfoTip>
                        </div>
                        <p className="setup-perk-text"><GlossaryText text={perk.text} iconSize={12} /></p>
                        <div className="setup-perk-controls">
                          <div className="setup-rank" role="group" aria-label={`${perk.name} rank`}>
                            <button
                              type="button"
                              className="setup-rank-btn"
                              onClick={() => applyDraft((prev) => setDraftPerkRank(prev, perk, rank - 1))}
                              disabled={rank <= 0}
                              aria-label={`Decrease ${perk.name} rank`}
                            >
                              <Minus size={12} aria-hidden="true" />
                            </button>
                            <input
                              type="number"
                              className="setup-rank-input"
                              min={0}
                              max={perk.ranks}
                              value={rank}
                              aria-label={`${perk.name} rank`}
                              onChange={(e) => {
                                const n = Number(e.target.value);
                                applyDraft((prev) => setDraftPerkRank(prev, perk, Number.isFinite(n) ? n : 0));
                              }}
                            />
                            <span className="setup-rank-max">/ {perk.ranks}</span>
                            <button
                              type="button"
                              className="setup-rank-btn"
                              onClick={() => applyDraft((prev) => setDraftPerkRank(prev, perk, rank + 1))}
                              disabled={rank >= perk.ranks}
                              aria-label={`Increase ${perk.name} rank`}
                            >
                              <Plus size={12} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              className="setup-mini-btn"
                              onClick={() => applyDraft((prev) => setDraftPerkRank(prev, perk, perk.ranks))}
                              disabled={rank >= perk.ranks}
                              aria-label={`Set ${perk.name} to max rank (${perk.ranks})`}
                            >
                              Max
                            </button>
                          </div>
                          <button
                            type="button"
                            className={`setup-anoint-btn${isAnointed ? ' is-on' : ''}`}
                            aria-pressed={isAnointed}
                            disabled={anointDisabled}
                            aria-label={anointTitle}
                            onClick={() => applyDraft((prev) => toggleDraftAnointment(prev, perk.id, cap))}
                          >
                            {isAnointed ? '− Anoint' : '+ Anoint'}
                          </button>
                          <span className="setup-perk-rank-label">Rank {rank}/{perk.ranks}</span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
              <div className="setup-perks-foot">
                <span>↑↓ Home End select · Enter save &amp; add creatures · Esc saves &amp; closes</span>
                <span className="setup-perks-foot-meta">{perks.filter((p) => rankOf(p) > 0).length}/{perks.length} ranked</span>
              </div>
            </>
          ) : (
            <div className="setup-perks-empty">
              <p>Choose a specialization on the left to edit its perks and Anointments.</p>
            </div>
          )}
        </section>
      </div>

      <Modal
        open={discardOpen}
        onClose={() => setDiscardOpen(false)}
        title="Discard changes?"
        size="sm"
        footer={(
          <div className="setup-confirm-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setDiscardOpen(false)}>Cancel</button>
            <button type="button" className="btn btn-danger" onClick={discardDraft}>Discard changes</button>
          </div>
        )}
      >
        <div className="setup-confirm-body">
          <p>Your specialization and perk edits since opening Spec &amp; Perks will be discarded.</p>
          <p className="setup-confirm-note">The saved build stays unchanged.</p>
        </div>
      </Modal>

      <Modal
        open={!!pending}
        onClose={() => setPending(null)}
        title={pending?.kind === 'switch' ? 'Lower Anointments and switch?' : 'Lower Anointments?'}
        size="sm"
        footer={(
          <div className="setup-confirm-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setPending(null)}>Cancel</button>
            <button type="button" className="btn btn-primary" onClick={confirmPendingCap}>
              {pending?.kind === 'switch' ? 'Lower to cap & switch' : 'Lower to cap & apply'}
            </button>
          </div>
        )}
      >
        {pending ? (
          <div className="setup-confirm-body">
            <p>
              {pending.kind === 'switch'
                ? `Switching to ${data.specs.find((s) => s.id === pending.specId)?.name ?? 'this specialization'} lowers the Anointment cap from ${pending.prevCap} to ${pending.nextCap}.`
                : `Turning off Include Ascension lowers the Anointment cap from ${pending.prevCap} to ${pending.nextCap}.`}
            </p>
            <p className="setup-confirm-note">
              {draft.anointments.length} Anointments are selected. Lower to the cap ({pending.nextCap}) to continue, or Cancel to keep the current selection.
            </p>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

/** Apply a draft to the build (shared by WorkbenchPage save handlers). */
export function saveSetupDraft(build: Build, draft: SetupDraft, data: AppData, index: DataIndexes): Build {
  return applySetupDraft(build, draft, data, index);
}

export function setupSlotOneLabel(): string {
  return `Slot ${pad2(1)}`;
}

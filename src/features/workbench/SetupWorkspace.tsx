import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { Check, ChevronDown, Minus, Plus, Search, X } from 'lucide-react';
import type { AppData, Build, DataIndexes, Perk, Spec } from '../../lib/types';
import { GameIcon } from '../../components/GameIcon';
import { InfoTip } from '../../components/InfoTip';
import { Modal } from '../../components/ui';
import { getTopmostModalDialog, hasOpenMenu, hasOpenPicker, isEscapeKeyEvent } from '../../lib/hotkeys';
import { pickerNavTarget } from '../../lib/pickerKeys';
import { GlossaryText, codexHref } from './glossary';
import {
  DEFAULT_SPEC_FILTER, SPEC_FILTERS, filterSpecs, specCategory, specFilterCounts, specMeta, specPerksFor,
} from './specChooserHelpers';
import type { SpecFilterId } from './specChooserHelpers';
import {
  addDraftAnointment, anointmentChoices, applySetupDraft, cacheSetupDraft, clearCachedSetupDraft, clearDraftPerks,
  createSetupDraft, draftPerkRank, draftToBuild, fillDraftPerks, filterAnointmentGroups, lowerDraftAnointmentsToCap,
  readCachedSetupDraft, removeDraftAnointment, resolveDraftAnointments, setDraftPerkRank, setupAnointmentCap,
  setupDraftChanged, setupPerkPoints, switchDraftSpec,
} from './setupHelpers';
import type { AnointmentChoice, AnointmentGroup, SetupDraft } from './setupHelpers';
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
  /**
   * Publishes a live read-only preview build derived from the unsaved draft (null when the draft
   * matches the saved build) so the Sheet's Spec & Perks box reflects edits before Save.
   * Never persists anything; the preview clears on unmount and Save/Discard.
   */
  onDraftChange?: (preview: Build | null) => void;
}

interface PendingCapChange {
  kind: 'switch' | 'ascension';
  specId: string | null;
  ascensionValue: boolean;
  nextCap: number;
  prevCap: number;
}

function draftHasRankedPerks(draft: SetupDraft, data: Pick<AppData, 'specs' | 'perks'>): boolean {
  if (!draft.specId) return false;
  const spec = data.specs.find((s) => s.id === draft.specId);
  if (!spec) return false;
  return specPerksFor(spec, data.perks).some((perk) => (draft.perkRanks[perk.id] ?? 0) > 0);
}

function defaultPerksOpen(draft: SetupDraft, data: Pick<AppData, 'specs' | 'perks'>): boolean {
  return !draftHasRankedPerks(draft, data);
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

export interface AnointmentComboboxProps {
  data: AppData;
  equippedIds: readonly string[];
  cap: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdd: (perk: Perk) => void;
}

/**
 * Searchable multi-add picker over every Anointment-eligible perk across all specs.
 * Excludes ineligible perks and already-equipped Anointments; disables rows at the cap.
 * Keyboard: ↑↓ Home End move, Enter add (panel stays open), Esc close to trigger.
 */
export function AnointmentCombobox({
  data, equippedIds, cap, open, onOpenChange, onAdd,
}: AnointmentComboboxProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const baseId = `setup-anoint-${uid}`;
  const panelId = `${baseId}-panel`;
  const listId = `${baseId}-list`;
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const choices = useMemo(() => anointmentChoices(data), [data]);
  const groups = useMemo(() => filterAnointmentGroups(choices, query, equippedIds), [choices, query, equippedIds]);
  const flatRows = useMemo(() => groups.flatMap((group) => group.rows), [groups]);
  const rowIndexById = useMemo(
    () => new Map(flatRows.map((row, index) => [row.perk.id, index])),
    [flatRows],
  );
  const atCap = equippedIds.length >= Math.max(0, cap);
  const firstEnabled = atCap ? -1 : (flatRows.length > 0 ? 0 : -1);
  const effectiveActive = activeIndex != null && activeIndex >= 0 && activeIndex < flatRows.length && !atCap
    ? activeIndex
    : firstEnabled;
  const activeRowId = effectiveActive >= 0 && flatRows[effectiveActive]
    ? `${baseId}-opt-${flatRows[effectiveActive].perk.id.replace(/[^a-zA-Z0-9_-]/g, '-')}`
    : undefined;

  useEffect(() => {
    if (!open) return undefined;
    setQuery('');
    setActiveIndex(null);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event: PointerEvent) => {
      const root = rootRef.current;
      if (!root) return;
      if (event.target instanceof Node && root.contains(event.target)) return;
      onOpenChange(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [open, onOpenChange]);

  const closeAndRestoreFocus = () => {
    onOpenChange(false);
    triggerRef.current?.focus();
  };

  const selectChoice = (choice: AnointmentChoice) => {
    if (atCap) return;
    setActiveIndex(null);
    onAdd(choice.perk);
    inputRef.current?.focus();
  };

  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      event.stopPropagation();
      if (flatRows.length === 0 || atCap) return;
      const from = effectiveActive >= 0 ? effectiveActive : 0;
      const next = pickerNavTarget(event.key, from, flatRows.length, { isDisabled: () => atCap, keepOnEdge: true });
      if (next != null) setActiveIndex(next);
      return;
    }
    if (event.key === 'Enter') {
      if (event.repeat) return;
      event.preventDefault();
      event.stopPropagation();
      if (effectiveActive >= 0 && !atCap) {
        const choice = flatRows[effectiveActive];
        if (choice) selectChoice(choice);
      }
      return;
    }
    if (event.key === 'Escape' && !event.repeat) {
      event.preventDefault();
      event.stopPropagation();
      closeAndRestoreFocus();
    }
  };

  return (
    <div
      ref={rootRef}
      className={`setup-anoint-combo${open ? ' is-open' : ''}`}
      data-anoint-combobox
      onKeyDown={(event) => {
        if (!open || event.key !== 'Escape' || event.defaultPrevented || event.repeat || event.nativeEvent.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        closeAndRestoreFocus();
      }}
    >
      <div className="setup-anoint-combo-row">
        <button
          ref={triggerRef}
          type="button"
          className="btn btn-secondary btn-sm setup-anoint-add"
          role="combobox"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={panelId}
          aria-label={atCap
            ? `Add anointment — Anointment cap ${cap} reached, remove one first`
            : 'Add anointment — search eligible perks across all specializations'}
          disabled={atCap && !open}
          data-anoint-add
          onClick={() => onOpenChange(!open)}
        >
          + Add anointment
        </button>
        {atCap ? <span className="setup-anoints-full">Cap {cap} reached</span> : null}
      </div>

      {open ? (
        <div className="setup-anoint-panel" id={panelId} data-anoint-panel>
          <div className="setup-anoint-panel-head">
            <span className="setup-anoint-panel-title">Add Anointment</span>
            <span className="setup-anoint-panel-hint">
              {atCap ? `Cap ${cap} reached — remove one first` : `${equippedIds.length}/${cap} equipped`}
            </span>
            <button
              type="button"
              className="setup-anoint-close"
              aria-label="Close anointment picker"
              onClick={closeAndRestoreFocus}
            >
              <X size={11} aria-hidden="true" />
            </button>
          </div>
          <label className="setup-anoint-search">
            <Search size={12} aria-hidden="true" />
            <input
              ref={inputRef}
              type="search"
              role="combobox"
              aria-expanded="true"
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={activeRowId}
              aria-label="Search Anointments"
              placeholder="Search perk, specialization or effect…"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActiveIndex(null);
              }}
              onKeyDown={handleSearchKeyDown}
              autoComplete="off"
              spellCheck={false}
              autoFocus
            />
            {query ? (
              <button
                type="button"
                className="setup-anoint-search-clear"
                aria-label="Clear anointment search"
                onClick={() => {
                  setQuery('');
                  setActiveIndex(null);
                  inputRef.current?.focus();
                }}
              >
                <X size={11} aria-hidden="true" />
              </button>
            ) : null}
          </label>
          <div className="setup-anoint-groups" id={listId} role="listbox" aria-label="Eligible Anointments">
            {groups.length === 0 ? (
              <p className="setup-anoint-none">No eligible Anointments match{query.trim() ? ` “${query.trim()}”` : ''}.</p>
            ) : groups.map((group: AnointmentGroup) => (
              <div
                className="setup-anoint-group"
                key={group.specId || group.specName}
                role="group"
                aria-label={group.specName}
              >
                <div className="setup-anoint-group-head">
                  <span className="setup-anoint-group-ico" aria-hidden="true">
                    {group.specId ? <GameIcon kind="spec" id={group.specId} size={13} animate="none" decorative /> : null}
                  </span>
                  <span className="setup-anoint-group-name">{group.specName}</span>
                  <span className="setup-anoint-group-count">{group.rows.length}</span>
                </div>
                {group.rows.map((choice) => {
                  const rowIndex = rowIndexById.get(choice.perk.id) ?? -1;
                  const active = effectiveActive === rowIndex && !atCap;
                  const optionId = `${baseId}-opt-${choice.perk.id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
                  return (
                    <button
                      key={choice.perk.id}
                      id={optionId}
                      type="button"
                      role="option"
                      aria-selected={false}
                      aria-disabled={atCap || undefined}
                      disabled={atCap}
                      className={`setup-anoint-opt${active ? ' is-active' : ''}${atCap ? ' is-disabled' : ''}`}
                      data-anoint-id={choice.perk.id}
                      data-active={active ? 'true' : undefined}
                      onMouseEnter={() => { if (!atCap) setActiveIndex(rowIndex); }}
                      onClick={() => selectChoice(choice)}
                    >
                      <span className="setup-anoint-opt-head">
                        <span className="setup-anoint-opt-name">{choice.perk.name}</span>
                        <span className="setup-anoint-opt-spec">{choice.specName}</span>
                        {atCap ? <span className="setup-anoint-opt-tag">Cap reached</span> : null}
                      </span>
                      <span className="setup-anoint-opt-effect">{choice.effect}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function SetupWorkspace({
  build, data, index, firstRun = false, onConfirm, onSaveExit, onSkip, onDraftChange,
}: SetupWorkspaceProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<SpecFilterId>(DEFAULT_SPEC_FILTER);
  const [draft, setDraft] = useState<SetupDraft>(() => readCachedSetupDraft(build) ?? createSetupDraft(build));
  const [chooserOpen, setChooserOpen] = useState(() => !(readCachedSetupDraft(build) ?? createSetupDraft(build)).specId);
  const [perksOpen, setPerksOpen] = useState(() => defaultPerksOpen(readCachedSetupDraft(build) ?? createSetupDraft(build), data));
  const [anointsOpen, setAnointsOpen] = useState(true);
  const [pending, setPending] = useState<PendingCapChange | null>(null);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [exitOpen, setExitOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [stampNonce, setStampNonce] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const prevSpecRef = useRef<SetupDraft['specId']>(draft.specId);

  // Reset (or restore any in-memory unsaved draft) whenever a different build opens in this workspace.
  useEffect(() => {
    const initial = readCachedSetupDraft(build) ?? createSetupDraft(build);
    setDraft(initial);
    setChooserOpen(!initial.specId);
    setPerksOpen(defaultPerksOpen(initial, data));
    setAnointsOpen(true);
    prevSpecRef.current = initial.specId;
    setPending(null);
    setDiscardOpen(false);
    setExitOpen(false);
    setAddOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [build.id]);

  // Switching specialization resets the guided section defaults for the new tree.
  useEffect(() => {
    if (prevSpecRef.current === draft.specId) return;
    prevSpecRef.current = draft.specId;
    setPerksOpen(defaultPerksOpen(draft, data));
    setAnointsOpen(true);
    setAddOpen(false);
  }, [draft, data]);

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
  const rankedCount = perks.filter((perk) => rankOf(perk) > 0).length;
  const titleId = `setup-title-${uid}`;
  const perksBodyId = `setup-perks-body-${uid}`;
  const anointsBodyId = `setup-anoints-body-${uid}`;
  const anointmentEntries = useMemo(
    () => resolveDraftAnointments(draft, data, perkById),
    [draft, data, perkById],
  );

  // Keep unsaved edits recoverable while the editor is unmounted (Back / tab / box switches).
  useEffect(() => {
    if (!changed) {
      clearCachedSetupDraft(build.id);
      return;
    }
    cacheSetupDraft(build.id, draft);
  }, [build.id, changed, draft]);

  // Publish the live draft preview for the Sheet's Spec & Perks box (never persisted).
  const draftPreview = useMemo(
    () => (changed ? draftToBuild(build, draft) : null),
    [changed, build, draft],
  );
  useEffect(() => {
    onDraftChange?.(draftPreview);
  }, [draftPreview, onDraftChange]);
  useEffect(() => () => { onDraftChange?.(null); }, [onDraftChange]);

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
    const pendingKind = pending.kind;
    setDraft((prev) => {
      let next = prev;
      if (pendingKind === 'switch') {
        next = switchDraftSpec(prev, pending.specId);
        setStampNonce((n) => n + 1);
      } else {
        next = { ...prev, ascensionAllSpecs: pending.ascensionValue };
      }
      return lowerDraftAnointmentsToCap(next, pending.nextCap);
    });
    if (pendingKind === 'switch') setChooserOpen(false);
    setPending(null);
  };

  const handleSaveExit = useCallback(() => {
    if (pending) return;
    clearCachedSetupDraft(build.id);
    onDraftChange?.(null);
    onSaveExit(draft);
  }, [build.id, draft, onDraftChange, onSaveExit, pending]);

  const handleConfirm = useCallback(() => {
    if (!canConfirm || pending) return;
    clearCachedSetupDraft(build.id);
    onDraftChange?.(null);
    onConfirm(draft);
  }, [build.id, canConfirm, draft, onConfirm, onDraftChange, pending]);

  const discardDraft = useCallback(() => {
    clearCachedSetupDraft(build.id);
    const fresh = createSetupDraft(build);
    setDraft(fresh);
    setChooserOpen(!fresh.specId);
    setPerksOpen(defaultPerksOpen(fresh, data));
    setAnointsOpen(true);
    setPending(null);
    setDiscardOpen(false);
    setExitOpen(false);
    setAddOpen(false);
    setStampNonce((n) => n + 1);
    onDraftChange?.(null);
    onSkip();
  }, [build, data, onDraftChange, onSkip]);

  const requestDiscard = useCallback(() => {
    if (changed) {
      setDiscardOpen(true);
      return;
    }
    discardDraft();
  }, [changed, discardDraft]);

  const selectSpec = (specId: string) => {
    if (draft.specId === specId) {
      setChooserOpen(false);
      return;
    }
    const tentative = switchDraftSpec(draft, specId);
    const nextCap = setupAnointmentCap(build, tentative, data);
    const needsCapConfirm = draft.anointments.length > nextCap;
    requestSpecChange(specId);
    if (!needsCapConfirm) setChooserOpen(false);
  };

  const togglePerks = () => setPerksOpen((v) => !v);
  const toggleAnointments = () => {
    if (anointsOpen) setAddOpen(false);
    setAnointsOpen((v) => !v);
  };
  const handleMaxNormal = () => {
    setDraft((prev) => fillDraftPerks(prev, data, 'max-normal'));
    setPerksOpen(false);
  };
  const openChooser = () => {
    setAddOpen(false);
    setChooserOpen(true);
  };
  const closeChooser = () => setChooserOpen(false);

  const addAnointment = useCallback((perk: Perk) => {
    setDraft((prev) => addDraftAnointment(prev, perk, setupAnointmentCap(build, prev, data)));
  }, [build, data]);

  const removeAnointment = useCallback((perkId: string) => {
    setDraft((prev) => removeDraftAnointment(prev, perkId));
  }, []);

  // Guard the Inspector Back button: unsaved Spec & Perks edits ask before leaving.
  useEffect(() => {
    if (!changed) return undefined;
    const onClickCapture = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const target = event.target;
      if (typeof Element === 'undefined' || !(target instanceof Element)) return;
      if (!target.closest('.wb-insp-back')) return;
      event.preventDefault();
      event.stopPropagation();
      setAddOpen(false);
      setExitOpen(true);
    };
    document.addEventListener('click', onClickCapture, true);
    return () => document.removeEventListener('click', onClickCapture, true);
  }, [changed]);

  // Esc saves valid picks and exits to the sheet; Ctrl/Cmd+Enter confirms.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (pending || e.defaultPrevented || e.isComposing || e.repeat) return;
      if (getTopmostModalDialog() || hasOpenMenu() || hasOpenPicker()) return;
      if (isEscapeKeyEvent(e)) {
        e.preventDefault();
        handleSaveExit();
      } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        handleConfirm();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [handleConfirm, handleSaveExit, pending]);

  // Focus the search field on desktop only (chooser open). On narrow viewports mobile browsers
  // scroll the whole page to reveal a focused field; a fresh load must stay at scrollY 0.
  useEffect(() => {
    if (!chooserOpen) return undefined;
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    if (window.matchMedia('(max-width: 1023px)').matches) return undefined;
    const timer = window.setTimeout(() => {
      const active = document.activeElement;
      if (active && active !== document.body && active !== document.documentElement) return;
      searchRef.current?.focus({ preventScroll: true });
    }, 20);
    return () => window.clearTimeout(timer);
  }, [chooserOpen]);

  // Keep the selected row visible in the list when navigating with the keyboard. Scroll only the
  // list container itself — scrollIntoView() would also drag the page to the Spec & Perks pane.
  useEffect(() => {
    if (!selectedInList || !chooserOpen) return;
    const sheet = listRef.current;
    const row = sheet?.querySelector<HTMLElement>(`[data-spec-id="${CSS.escape(selectedInList)}"]`);
    if (!row || !sheet) return;
    const rowRect = row.getBoundingClientRect();
    const sheetRect = sheet.getBoundingClientRect();
    if (rowRect.top < sheetRect.top) sheet.scrollTop -= sheetRect.top - rowRect.top;
    else if (rowRect.bottom > sheetRect.bottom) sheet.scrollTop += rowRect.bottom - sheetRect.bottom;
  }, [selectedInList, chooserOpen]);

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
    if (e.defaultPrevented || e.nativeEvent.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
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
  const showChooser = chooserOpen || !selectedSpec;
  // Guided stack: with ranked perks, Anointments sits first and Perks stays a one-line summary
  // unless the user expands it; with no ranks, Perks leads. Manual toggles are never overridden
  // while the editor stays mounted (only build/spec switches reset the defaults).
  const anointsFirst = rankedCount > 0 && !perksOpen;

  const anointsSection = (
    <section
      className={`setup-sec setup-anoints${anointsOpen ? ' is-open' : ' is-collapsed'}`}
      aria-label="Anointments"
      data-setup-anointments
      data-setup-section="anointments"
    >
      <div className="setup-anoints-head setup-sec-head">
        <button
          type="button"
          className="setup-sec-toggle"
          aria-expanded={anointsOpen}
          aria-controls={anointsBodyId}
          data-anoint-toggle
          onClick={toggleAnointments}
        >
          <ChevronDown size={13} className="setup-sec-chev" aria-hidden="true" />
          <span className="setup-sec-name">Anointments</span>
          <span className="setup-anoints-count" data-anoint-meter>{draft.anointments.length}/{cap}</span>
          <span
            className="setup-pips"
            role="img"
            aria-label={`${draft.anointments.length} of ${cap} Anointments equipped`}
          >
            {Array.from({ length: Math.max(cap, draft.anointments.length) }, (_, i) => (
              <span key={i} className={`setup-pip${i < draft.anointments.length ? ' is-on' : ''}${i >= cap ? ' is-over' : ''}`} />
            ))}
          </span>
          <span className="setup-sec-edit">{anointsOpen ? 'Collapse' : 'Expand'}</span>
        </button>
      </div>
      {anointsOpen ? (
        <div id={anointsBodyId} className="setup-anoints-body">
          <div className="setup-anoints-actions">
            <AnointmentCombobox
              data={data}
              equippedIds={draft.anointments}
              cap={cap}
              open={addOpen}
              onOpenChange={setAddOpen}
              onAdd={addAnointment}
            />
          </div>
          {anointmentEntries.length === 0 ? (
            <p className="setup-anoints-empty">No Anointments selected.</p>
          ) : (
            <ul className="setup-anoint-chips" aria-label="Equipped Anointments">
              {anointmentEntries.map((entry) => (
                <li key={entry.id} className="setup-anoint-chip" data-anoint-id={entry.id}>
                  <InfoTip
                    plain
                    variant="dialog"
                    placement="bottom"
                    label={`${entry.name} — ${entry.specName}`}
                    triggerClassName="setup-anoint-chip-main"
                    content={(
                      <div className="setup-anoint-tip">
                        <div className="setup-anoint-tip-kicker">{entry.specName}</div>
                        <p className="setup-anoint-tip-text">
                          <GlossaryText text={entry.effect} iconSize={12} />
                        </p>
                      </div>
                    )}
                  >
                    <span className="setup-anoint-chip-head">
                      <span className="setup-anoint-chip-name">{entry.name}</span>
                      <span className="setup-anoint-chip-spec">{entry.specName}</span>
                      {!entry.eligible ? <span className="setup-anoint-chip-tag">Ineligible</span> : null}
                    </span>
                    <span className="setup-anoint-chip-eff">{entry.effect}</span>
                  </InfoTip>
                  <button
                    type="button"
                    className="setup-anoint-chip-x"
                    aria-label={`Remove ${entry.name} from Anointments`}
                    onClick={() => removeAnointment(entry.id)}
                  >
                    <X size={12} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </section>
  );

  const perksSection = (
    <section
      className={`setup-sec setup-perks-sec${perksOpen ? ' is-open' : ' is-collapsed'}`}
      aria-label="Perks"
      data-setup-section="perks"
    >
      <div className="setup-perks-head setup-sec-head">
        <button
          type="button"
          className="setup-sec-toggle"
          aria-expanded={perksOpen}
          aria-controls={perksBodyId}
          data-setup-perks-toggle
          onClick={togglePerks}
        >
          <ChevronDown size={13} className="setup-sec-chev" aria-hidden="true" />
          <span className="setup-sec-name">Perks</span>
          <span className="setup-perks-sum">
            {perksOpen ? `${pointsSpent} pts` : `${pointsSpent} pts · ${rankedCount}/${perks.length} ranked`}
          </span>
          <span className="setup-sec-edit">{perksOpen ? 'Collapse' : 'Edit'}</span>
        </button>
        {perksOpen ? (
          <>
            <div className="setup-perks-actions" role="group" aria-label="Perk quick actions">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleMaxNormal}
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
            </label>
          </>
        ) : null}
      </div>

      {perksOpen ? (
        <div id={perksBodyId} className="setup-perks-body">
          {perks.length === 0 ? (
            <p className="setup-perks-empty">No perks in this snapshot.</p>
          ) : (
            <ul className="setup-perk-list">
              {perks.map((perk) => {
                const rank = rankOf(perk);
                const isAnointed = draft.anointments.includes(perk.id);
                const subtotal = rank * perk.costPerRank;
                const maxTotal = perk.ranks * perk.costPerRank;
                return (
                  <li key={perk.id} className={`setup-perk${rank > 0 ? ' is-active' : ''}${isAnointed ? ' is-anointed' : ''}`} data-perk-id={perk.id}>
                    <div className="setup-perk-head">
                      <span className="setup-perk-name">
                        {perk.name}
                        {perk.ascension ? <span className="setup-tag is-asc">Ascension</span> : null}
                        {isAnointed ? <span className="setup-tag is-anoint">Anointed</span> : null}
                      </span>
                      <span className="setup-perk-cost">
                        {subtotal > 0 ? `${subtotal} pts` : `${perk.costPerRank} pts/rank`} · max {maxTotal}
                      </span>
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
                      <span className="setup-perk-rank-label">Rank {rank}/{perk.ranks}</span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="setup-perks-foot">
            <span>↑↓ Home End select · Enter save &amp; add creatures · Esc saves &amp; closes</span>
            <span className="setup-perks-foot-meta">{rankedCount}/{perks.length} ranked</span>
          </div>
        </div>
      ) : null}
    </section>
  );

  return (
    <div className="setup" role="region" aria-labelledby={titleId} data-setup-stage={showChooser ? 'chooser' : 'perks'}>
      <header className="setup-head">
        <div className="setup-head-title">
          <h2 id={titleId}>Spec &amp; Perks</h2>
          <span className="setup-head-sub">
            {selectedSpec
              ? `${selectedSpec.name} · ${pointsSpent} pts${draft.anointments.length > 0 ? ` · Anointments ${draft.anointments.length}/${cap}` : ''}`
              : 'Choose a specialization'}
          </span>
        </div>
        <div className="setup-head-actions">
          {isFirstRun ? (
            <button type="button" className="btn btn-ghost btn-sm setup-skip" onClick={requestDiscard} aria-label="Skip for now — any specialization is legal, choose later">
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

      <div className={`setup-body${showChooser ? ' is-choosing' : ' is-guided'}`}>
        {showChooser ? (
          <>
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
                      if (e.key === 'Escape' && query && !e.nativeEvent.isComposing) {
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
                      onClick={() => selectSpec(spec.id)}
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

            {/* Middle: role tags / hook / collapsible description / key mechanics */}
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
                  {selectedSpec.description ? (
                    <details className="setup-desc-details">
                      <summary>Description</summary>
                      <p className="setup-desc">{selectedSpec.description}</p>
                    </details>
                  ) : null}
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
                  <div className="setup-detail-actions">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      data-setup-back-to-perks
                      onClick={closeChooser}
                    >
                      Back to perks
                    </button>
                  </div>
                </div>
              ) : (
                <div className="setup-detail-empty">
                  <Seal spec={data.specs[0]} size={44} />
                  <h3>Select a specialization</h3>
                  <p>Perks and Anointments open after you choose.</p>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={requestDiscard}>
                    {isFirstRun ? 'Skip for now' : 'Discard changes'}
                  </button>
                </div>
              )}
            </section>
          </>
        ) : null}

        {!showChooser && selectedSpec && selectedMeta && selectedCategory ? (
          <section className="setup-perks" aria-label="Perk editor">
            <div className="setup-chosen" style={{ '--acc': selectedMeta.acc } as CSSProperties} data-setup-chosen>
              <Seal spec={selectedSpec} size={40} animateKey={`${selectedSpec.id}:${stampNonce}`} />
              <div className="setup-chosen-main">
                <div className="setup-chosen-top">
                  <h3>{selectedSpec.name}</h3>
                  <span className="setup-chosen-pts">{pointsSpent} pts</span>
                </div>
                <div className="setup-detail-tags">
                  <span className="setup-tag is-acc">{selectedMeta.tags[0]}</span>
                  <span className="setup-tag">{selectedMeta.tags[1]}</span>
                  <span className={`setup-cat is-${selectedCategory.id}`}>{selectedCategory.label}</span>
                  {build.specializationId === selectedSpec.id ? <span className="setup-tag is-current">Current</span> : null}
                  {selectedSpec.isNew2_0 ? <span className="setup-tag is-new">New in 2.0</span> : null}
                  <a
                    className="setup-codex-link"
                    href={codexHref(selectedSpec.id)}
                    aria-label={`${selectedSpec.name} in Codex`}
                  >
                    Codex
                  </a>
                </div>
                {selectedSpec.description ? (
                  <details className="setup-desc-details setup-chosen-desc">
                    <summary>Description</summary>
                    <p className="setup-desc">{selectedSpec.description}</p>
                  </details>
                ) : null}
              </div>
            </div>

            <div className="setup-perks-scroll">
              {anointsFirst ? (
                <>
                  {anointsSection}
                  {perksSection}
                </>
              ) : (
                <>
                  {perksSection}
                  {anointsSection}
                </>
              )}
            </div>

            <div className="setup-change-spec">
              <button
                type="button"
                className="btn btn-secondary btn-sm setup-change-spec-btn"
                data-setup-change-spec
                onClick={openChooser}
              >
                Change spec
              </button>
            </div>
          </section>
        ) : null}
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
          <p>Your specialization, perk and Anointment edits since opening Spec &amp; Perks will be discarded.</p>
          <p className="setup-confirm-note">The saved build stays unchanged.</p>
        </div>
      </Modal>

      <Modal
        open={exitOpen}
        onClose={() => setExitOpen(false)}
        title="Save changes before leaving?"
        size="sm"
        footer={(
          <div className="setup-confirm-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setExitOpen(false)}>Cancel</button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                setExitOpen(false);
                discardDraft();
              }}
            >
              Discard &amp; close
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setExitOpen(false);
                handleSaveExit();
              }}
            >
              Save &amp; close
            </button>
          </div>
        )}
      >
        <div className="setup-confirm-body">
          <p>Your specialization, perk and Anointment edits are not saved yet.</p>
          <p className="setup-confirm-note">Save valid picks before returning to the sheet, or discard them.</p>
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

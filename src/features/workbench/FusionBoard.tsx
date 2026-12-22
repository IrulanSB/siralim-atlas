import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CSSProperties, DragEvent as ReactDragEvent, ReactNode } from 'react';
import {
  AlertTriangle, ArrowLeftRight, Check, CheckCircle2, Plus, RotateCcw, Search, X,
} from 'lucide-react';
import type { AppData, Build, Creature, DataIndexes, PartySlot, Trait } from '../../lib/types';
import type { FusionPreview } from '../../lib/fusionPlan';
import { fusionPreview } from '../../lib/fusionPlan';
import type { BuildSaveState } from '../../lib/store';
import { CREATURE_THEMES } from '../../lib/pickerUtils';
import { classColor, formatNumber } from '../../lib/format';
import { highlightText } from '../../lib/searchText';
import { renderStatusText } from '../../lib/statusText';
import { STATUS_ALIASES, STATUS_REGISTRY } from '../../lib/sim/statusRegistry';
import type { StatusId } from '../../lib/sim/statusRegistry';
import { GameIcon } from '../../components/GameIcon';
import { Chip, TraitBlock } from '../../components/obsidian';
import { CreatureSprite } from '../../components/ui';
import { FusionSigil } from '../../components/Motion';
import {
  DEFAULT_FUSION_FILTERS, FUSION_CLASSES, FUSION_LIBRARY_INITIAL_LIMIT, FUSION_LIBRARY_MORE_STEP,
  applyPartnerAssignment, applyPartnerSwap, buildCreatureLibrary, creatureFamilyOptions, deltaClass,
  filterCreatureLibrary, formatDelta, pad2, partyCreatureUsage, partyTraitIds, previewWarningCount,
  recommendPartners, slotLabel, traitSourceLabel,
} from './fusionBoardHelpers';
import type { CreatureLibraryEntry, FusionLibraryFilters, FusionLibrarySort } from './fusionBoardHelpers';
import './fusionBoard.css';

export interface FusionBoardProps {
  build: Build;
  data: AppData;
  index: DataIndexes;
  /** 0-based focused slot (0..5). */
  focusedSlot: number;
  saveState?: BuildSaveState;
  savePulse?: number;
  undoAvailable?: boolean;
  onFocusSlot: (slotIndex: number) => void;
  onAssignPartner: (slotIndex: number, creatureId: string) => void;
  onClearPartner: (slotIndex: number) => void;
  onSwapPartners: (fromSlot: number, toSlot: number) => void;
  onUndo: () => void;
  onToast?: (text: string, opts?: { undo?: boolean }) => void;
}

type DragPayload =
  | { kind: 'candidate'; creatureId: string }
  | { kind: 'partner'; fromSlot: number };

interface SlotView {
  index: number;
  slot: PartySlot | null;
  primaryId: string | null;
  partnerId: string | null;
  primary: Creature | null;
  partner: Creature | null;
  partnerTrait: Trait | null;
  fusedTraitName: string;
  preview: FusionPreview;
  conflictCount: number;
  selfFusion: boolean;
  orphanPartner: boolean;
}

const STAT_ROWS: { key: 'health' | 'attack' | 'intelligence' | 'defense' | 'speed'; label: string }[] = [
  { key: 'health', label: 'Health' },
  { key: 'attack', label: 'Attack' },
  { key: 'intelligence', label: 'Intelligence' },
  { key: 'defense', label: 'Defense' },
  { key: 'speed', label: 'Speed' },
];

const MERGE_EMBERS: { ex: number; ey: number; ed: number }[] = [
  { ex: -50, ey: -40, ed: 40 }, { ex: -30, ey: -50, ed: 110 }, { ex: -12, ey: -34, ed: 20 },
  { ex: 10, ey: -48, ed: 90 }, { ex: 29, ey: -42, ed: 150 }, { ex: 48, ey: -34, ed: 60 },
  { ex: -40, ey: -22, ed: 180 }, { ex: 38, ey: -20, ed: 210 }, { ex: 0, ey: -56, ed: 130 },
  { ex: -20, ey: -28, ed: 240 },
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Mirrors src/lib/statusText.tsx term resolution so status icons + search highlights can combine. */
const STATUS_TERM_TO_ID: ReadonlyMap<string, StatusId> = (() => {
  const entries = new Map<string, StatusId>();
  for (const [alias, id] of Object.entries(STATUS_ALIASES)) {
    const term = alias.trim().toLowerCase();
    if (term.length < 2) continue;
    if (!/^[a-z][a-z' -]*$/.test(term)) continue;
    if (!entries.has(term)) entries.set(term, id);
  }
  for (const def of Object.values(STATUS_REGISTRY)) {
    const term = def.name.trim().toLowerCase();
    if (!entries.has(term)) entries.set(term, def.id);
  }
  return entries;
})();
const STATUS_TERMS_SORTED = Array.from(STATUS_TERM_TO_ID.keys()).sort((a, b) => b.length - a.length || a.localeCompare(b));
const STATUS_SCAN_RE = new RegExp(
  `(?<![A-Za-z0-9_])(${STATUS_TERMS_SORTED.map(escapeRegExp).join('|')})(?![A-Za-z0-9_])`,
  'gi',
);

/** Full trait text with inline status icons and query-term highlights; never clamps. */
function RichTraitText({ text, query, iconSize = 14 }: { text: string; query: string; iconSize?: number }) {
  if (!text) return null;
  const trimmed = query.trim();
  if (!trimmed) return <>{renderStatusText(text, { iconSize })}</>;
  const queryTokens = trimmed.toLowerCase().split(/\s+/).filter(Boolean).map(escapeRegExp);
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let key = 0;
  const pushPlain = (chunk: string) => {
    if (!chunk) return;
    nodes.push(<span key={`plain-${key++}`}>{highlightText(chunk, query)}</span>);
  };
  STATUS_SCAN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = STATUS_SCAN_RE.exec(text)) !== null) {
    const matched = match[0];
    const start = match.index;
    if (!matched) {
      STATUS_SCAN_RE.lastIndex += 1;
      continue;
    }
    const id = STATUS_TERM_TO_ID.get(matched.toLowerCase());
    if (!id) continue;
    if (start > lastIndex) pushPlain(text.slice(lastIndex, start));
    const def = STATUS_REGISTRY[id];
    const termNode = (
      <span key={`status-${key++}`} className="status-term" data-kind={def.kind} data-status={id}>
        <GameIcon kind="status" id={id} size={iconSize} animate="hover" label={def.name} />
        {matched}
      </span>
    );
    const isHit = queryTokens.some((token) => new RegExp(token, 'i').test(matched));
    nodes.push(isHit ? <mark key={`status-hl-${key++}`} className="obs-hl">{termNode}</mark> : termNode);
    lastIndex = start + matched.length;
  }
  if (lastIndex < text.length) pushPlain(text.slice(lastIndex));
  return <>{nodes}</>;
}

function buildSlotViews(build: Build, data: AppData, indexes: DataIndexes): SlotView[] {
  return Array.from({ length: 6 }, (_, i) => {
    const slot = build.party?.[i] ?? null;
    const primaryId = slot?.creatureId || null;
    const partnerId = slot?.fusionId || null;
    const primary = primaryId ? indexes.creatureById.get(primaryId) ?? null : null;
    const partner = partnerId ? indexes.creatureById.get(partnerId) ?? null : null;
    const partnerTrait = partner ? indexes.traitById.get(partner.traitId) ?? null : null;
    const preview = fusionPreview(primaryId, partnerId, slot, indexes, data, { build, slotIndex: i });
    const selfFusion = !!primaryId && !!partnerId && primaryId === partnerId;
    const orphanPartner = !!partnerId && !primaryId;
    const conflictCount = previewWarningCount(preview) + (selfFusion ? 1 : 0) + (orphanPartner ? 1 : 0);
    const fusedTraitName = partner
      ? (partnerTrait?.name ?? (partner.traitName || 'Trait not documented'))
      : 'No partner';
    return {
      index: i,
      slot,
      primaryId,
      partnerId,
      primary,
      partner,
      partnerTrait,
      fusedTraitName,
      preview,
      conflictCount,
      selfFusion,
      orphanPartner,
    };
  });
}

/**
 * Fusion Board body (route /build/:id/fusion): slot rail | candidate browser | preview.
 * Live autosave: partner edits are delegated to the page (one undoable store step each).
 */
export function FusionBoard({
  build,
  data,
  index,
  focusedSlot,
  saveState = 'saved',
  savePulse = 0,
  undoAvailable = false,
  onFocusSlot,
  onAssignPartner,
  onClearPartner,
  onSwapPartners,
  onUndo,
  onToast,
}: FusionBoardProps) {
  const indexes = index;
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const sortSelectId = `fz-sort-${uid}`;
  const slotIndex = Math.max(0, Math.min(5, Number.isFinite(focusedSlot) ? Math.trunc(focusedSlot) : 0));

  const [filters, setFilters] = useState<FusionLibraryFilters>(DEFAULT_FUSION_FILTERS);
  const [autoSort, setAutoSort] = useState(false);
  const [visibleLimit, setVisibleLimit] = useState(FUSION_LIBRARY_INITIAL_LIMIT);
  const [dragPayload, setDragPayload] = useState<DragPayload | null>(null);
  const [dropSlot, setDropSlot] = useState<number | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const dragRef = useRef<DragPayload | null>(null);
  const mergeTimerRef = useRef<number | null>(null);
  const entranceTimerRef = useRef<number | null>(null);
  const introTimerRef = useRef<number | null>(null);

  // ---------------------------------------------------------------------------
  // Derived data
  // ---------------------------------------------------------------------------
  const slotViews = useMemo(() => buildSlotViews(build, data, indexes), [build, data, indexes]);
  const focused = slotViews[slotIndex] ?? slotViews[0];
  const entries = useMemo(() => buildCreatureLibrary(data, indexes), [data, indexes]);
  const families = useMemo(() => creatureFamilyOptions(data), [data]);
  const usageCounts = useMemo(() => partyCreatureUsage(build), [build]);
  const usedCreatureIds = useMemo(() => new Set(Object.keys(usageCounts)), [usageCounts]);
  const usedTraitIds = useMemo(() => partyTraitIds(build, indexes), [build, indexes]);
  const filtered = useMemo(
    () => filterCreatureLibrary(entries, filters, usedCreatureIds),
    [entries, filters, usedCreatureIds],
  );
  const shown = filtered.slice(0, visibleLimit);
  const hasQuery = filters.query.trim().length > 0;
  const filtersActive = hasQuery || filters.klass !== '' || filters.family !== '' || filters.theme !== '' || filters.usage !== 'all';
  const showAutoBadge = hasQuery && autoSort && filters.sort === 'relevance';
  const recommendations = useMemo(
    () => recommendPartners(entries, {
      primary: focused?.primary ?? null,
      partner: focused?.partner ?? null,
      usedCreatureIds,
      usedTraitIds,
      limit: 6,
    }),
    [entries, focused?.primary, focused?.partner, usedCreatureIds, usedTraitIds],
  );
  const showShelf = !hasQuery && recommendations.length > 0;
  const pairsLive = useMemo(() => {
    let count = 0;
    for (const view of slotViews) if (view.primaryId || view.partnerId) count += 1;
    return count;
  }, [slotViews]);

  // ---------------------------------------------------------------------------
  // Effects: reset window / scroll on filter changes
  // ---------------------------------------------------------------------------
  useEffect(() => {
    setVisibleLimit(FUSION_LIBRARY_INITIAL_LIMIT);
    if (listRef.current) listRef.current.scrollTop = 0;
  }, [filters.query, filters.klass, filters.family, filters.theme, filters.usage, filters.sort]);

  // ---------------------------------------------------------------------------
  // Merge + entrance choreography (imperative classes; reduced-motion safe)
  // ---------------------------------------------------------------------------
  const replayMerge = useCallback(() => {
    if (typeof window === 'undefined') return;
    if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const preview = previewRef.current;
    if (!preview) return;
    if (mergeTimerRef.current != null) window.clearTimeout(mergeTimerRef.current);
    preview.classList.remove('is-merging');
    void preview.offsetWidth;
    preview.classList.add('is-merging');
    mergeTimerRef.current = window.setTimeout(() => {
      previewRef.current?.classList.remove('is-merging');
      mergeTimerRef.current = null;
    }, 840);
  }, []);

  const replayEntrance = useCallback(() => {
    if (typeof window === 'undefined') return;
    const root = rootRef.current;
    if (!root) return;
    if (entranceTimerRef.current != null) window.clearTimeout(entranceTimerRef.current);
    root.classList.remove('is-entering');
    void root.offsetWidth;
    root.classList.add('is-entering');
    entranceTimerRef.current = window.setTimeout(() => {
      rootRef.current?.classList.remove('is-entering');
      entranceTimerRef.current = null;
    }, 2100);
  }, []);

  const mergeSig = `${slotIndex}|${focused?.primaryId ?? ''}|${focused?.partnerId ?? ''}`;
  const prevMergeSigRef = useRef(mergeSig);
  useEffect(() => {
    if (prevMergeSigRef.current === mergeSig) return;
    prevMergeSigRef.current = mergeSig;
    replayMerge();
  }, [mergeSig, replayMerge]);

  useEffect(() => {
    replayEntrance();
    introTimerRef.current = window.setTimeout(() => replayMerge(), 320);
    let lastShownAt = 0;
    const onShown = () => {
      const now = Date.now();
      if (now - lastShownAt < 40) return;
      lastShownAt = now;
      replayEntrance();
      replayMerge();
    };
    const root = rootRef.current;
    root?.addEventListener('mock:shown', onShown);
    window.addEventListener('mock:shown', onShown);
    return () => {
      root?.removeEventListener('mock:shown', onShown);
      window.removeEventListener('mock:shown', onShown);
      if (mergeTimerRef.current != null) window.clearTimeout(mergeTimerRef.current);
      if (entranceTimerRef.current != null) window.clearTimeout(entranceTimerRef.current);
      if (introTimerRef.current != null) window.clearTimeout(introTimerRef.current);
    };
  }, [replayEntrance, replayMerge]);

  // ---------------------------------------------------------------------------
  // Search / filter / sort handlers
  // ---------------------------------------------------------------------------
  const patchFilters = (patch: Partial<FusionLibraryFilters>) => {
    setFilters((prev) => ({ ...prev, ...patch }));
  };

  const handleQueryChange = (value: string) => {
    const hadQuery = filters.query.trim().length > 0;
    const nextHasQuery = value.trim().length > 0;
    let nextSort = filters.sort;
    let nextAuto = autoSort;
    if (nextHasQuery && !hadQuery) {
      nextSort = 'relevance';
      nextAuto = true;
    } else if (!nextHasQuery) {
      if (nextSort === 'relevance') nextSort = 'name';
      nextAuto = false;
    } else if (nextSort === 'relevance') {
      nextAuto = true;
    }
    setFilters({ ...filters, query: value, sort: nextSort });
    setAutoSort(nextAuto);
  };

  const clearSearch = () => {
    const nextSort = filters.sort === 'relevance' ? 'name' : filters.sort;
    setFilters({ ...filters, query: '', sort: nextSort });
    setAutoSort(false);
    searchRef.current?.focus();
  };

  const handleSortChange = (sort: FusionLibrarySort) => {
    setFilters((prev) => ({ ...prev, sort }));
    setAutoSort(false);
  };

  const resetFilters = () => {
    setFilters(DEFAULT_FUSION_FILTERS);
    setAutoSort(false);
    window.requestAnimationFrame(() => searchRef.current?.focus());
  };

  // ---------------------------------------------------------------------------
  // Slot focus + drag & drop
  // ---------------------------------------------------------------------------
  const handleFocusSlot = (target: number) => {
    if (target !== slotIndex) onFocusSlot(target);
    replayMerge();
  };

  const clearDrag = () => {
    dragRef.current = null;
    setDragPayload(null);
    setDropSlot(null);
  };

  const startCandidateDrag = (e: ReactDragEvent<HTMLElement>, creatureId: string) => {
    const payload: DragPayload = { kind: 'candidate', creatureId };
    dragRef.current = payload;
    setDragPayload(payload);
    try {
      e.dataTransfer.effectAllowed = 'copyMove';
      e.dataTransfer.setData('text/plain', creatureId);
    } catch {
      // Synthetic drag events may not expose dataTransfer; the ref still carries the payload.
    }
  };

  const startPartnerDrag = (e: ReactDragEvent<HTMLButtonElement>, fromSlot: number) => {
    e.stopPropagation();
    const payload: DragPayload = { kind: 'partner', fromSlot };
    dragRef.current = payload;
    setDragPayload(payload);
    try {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', `partner:${fromSlot}`);
    } catch {
      // ignore
    }
  };

  const dropErrorFor = (payload: DragPayload | null, targetSlot: number): string | null => {
    if (!payload) return 'Nothing to drop.';
    if (payload.kind === 'candidate') {
      const result = applyPartnerAssignment(build, targetSlot, payload.creatureId);
      return result.changed ? null : (result.error ?? null);
    }
    const result = applyPartnerSwap(build, payload.fromSlot, targetSlot);
    return result.changed ? null : (result.error ?? null);
  };

  const onSlotDragOver = (e: ReactDragEvent<HTMLDivElement>, targetSlot: number) => {
    const payload = dragRef.current;
    if (!payload) return;
    const error = dropErrorFor(payload, targetSlot);
    if (error) return;
    e.preventDefault();
    try {
      e.dataTransfer.dropEffect = payload.kind === 'candidate' ? 'copy' : 'move';
    } catch {
      // ignore
    }
    if (dropSlot !== targetSlot) setDropSlot(targetSlot);
  };

  const onSlotDragLeave = (e: ReactDragEvent<HTMLDivElement>, targetSlot: number) => {
    const related = e.relatedTarget as Node | null;
    if (related && e.currentTarget.contains(related)) return;
    setDropSlot((prev) => (prev === targetSlot ? null : prev));
  };

  const onSlotDrop = (e: ReactDragEvent<HTMLDivElement>, targetSlot: number) => {
    const payload = dragRef.current;
    if (!payload) return;
    e.preventDefault();
    const error = dropErrorFor(payload, targetSlot);
    clearDrag();
    if (error) {
      onToast?.(error);
      return;
    }
    if (payload.kind === 'candidate') onAssignPartner(targetSlot, payload.creatureId);
    else onSwapPartners(payload.fromSlot, targetSlot);
  };

  // ---------------------------------------------------------------------------
  // Render: slot rail
  // ---------------------------------------------------------------------------
  const renderSlot = (view: SlotView) => {
    const { index: i, primary, partner, conflictCount } = view;
    const active = i === slotIndex;
    const isDrop = dropSlot === i && !!dragPayload;
    const partnerTraitName = partner ? view.fusedTraitName : 'No partner';
    const slotAria = `Slot ${pad2(i + 1)}: ${primary?.name ?? 'Empty slot'}${partner ? ` fused with ${partner.name}` : ', no fusion partner'}.`
      + `${partner ? ` Fused trait ${partnerTraitName}.` : ''}`
      + `${conflictCount > 0 ? ` ${conflictCount} conflict${conflictCount === 1 ? '' : 's'}.` : ''}`
      + `${active ? ' Focused slot.' : ' Activate to focus this slot.'}`;
    return (
      <div
        key={i}
        className={`fz-slot${active ? ' is-active' : ''}${isDrop ? ' is-drop' : ''}`}
        role="listitem"
        style={{ '--i': i } as CSSProperties}
        onDragOver={(e) => onSlotDragOver(e, i)}
        onDragLeave={(e) => onSlotDragLeave(e, i)}
        onDrop={(e) => onSlotDrop(e, i)}
      >
        <button
          type="button"
          className="fz-slot-hit"
          onClick={() => handleFocusSlot(i)}
          aria-pressed={active}
          aria-label={slotAria}
        />
        <div className="fz-slot-content" aria-hidden="true">
          <div className="fz-slot-head">
            <span className="fz-slot-rune">{pad2(i + 1)}</span>
            {conflictCount > 0 ? (
              <span
                className="fz-slot-conflict"
                title={`${conflictCount} conflict${conflictCount === 1 ? '' : 's'} on this slot`}
              />
            ) : null}
            <span className="fz-slot-trait">{partnerTraitName}</span>
          </div>
          <div className="fz-slot-mainrow">
            <span className={`fz-slot-sprite is-p${primary ? '' : ' is-empty'}`}>
              {primary
                ? <CreatureSprite name={primary.name} sprite={primary.sprite} klass={primary.klass} size="xs" />
                : <span className="fz-slot-sprite-ph">?</span>}
            </span>
            <FusionSigil
              primaryClass={primary?.klass}
              partnerClass={partner?.klass}
              fused={!!(primary && partner && primary.id !== partner.id)}
              size={16}
              animateKey={`slot-${i}-${primary?.id ?? ''}|${partner?.id ?? ''}`}
              className="fz-slot-sigil"
              label={`Slot ${pad2(i + 1)} fusion sigil`}
            />
            <span className={`fz-slot-sprite is-s${partner ? '' : ' is-empty'}`}>
              {partner
                ? <CreatureSprite name={partner.name} sprite={partner.sprite} klass={partner.klass} size="xs" />
                : <span className="fz-slot-sprite-ph">＋</span>}
            </span>
            <span className="fz-slot-primary">{primary?.name ?? 'Empty slot'}</span>
          </div>
        </div>
        <button
          type="button"
          className={`fz-slot-partner${partner ? '' : ' is-empty'}`}
          draggable={!!partner}
          onDragStart={partner ? (e) => startPartnerDrag(e, i) : undefined}
          onDragEnd={clearDrag}
          onClick={() => handleFocusSlot(i)}
          title={partner ? 'Drag onto another slot to swap partners' : 'No fusion partner yet'}
          aria-label={partner
            ? `Slot ${pad2(i + 1)} partner ${partner.name}. Drag onto another slot to swap partners, or activate to focus.`
            : `Slot ${pad2(i + 1)} has no fusion partner. Activate to focus.`}
        >
          <span className="fz-slot-plus" aria-hidden="true">＋</span>
          <span className="fz-slot-partner-name">{partner?.name ?? 'No partner'}</span>
        </button>
      </div>
    );
  };

  // ---------------------------------------------------------------------------
  // Render: candidate row + recommended shelf
  // ---------------------------------------------------------------------------
  const renderCandidate = (entry: CreatureLibraryEntry, rowIndex: number) => {
    const c = entry.creature;
    const isPartner = c.id === focused?.partnerId;
    const isPrimary = c.id === focused?.primaryId;
    const disabled = isPartner || isPrimary;
    const usedCount = usageCounts[c.id] ?? 0;
    const traitName = entry.traitName || c.traitName || 'No innate trait listed';
    const classLabel = c.klass || 'Unknown class';
    const metaBits: ReactNode[] = [
      <span className="fz-cand-class" key="class">
        <i className="fz-cls-dot" style={{ background: classColor(c.klass) }} aria-hidden="true" />
        {highlightText(classLabel, filters.query)}
      </span>,
      <span className="fz-sep" key="sep1" aria-hidden="true">·</span>,
      <span key="family">{highlightText(c.family || 'Unknown family', filters.query)}</span>,
    ];
    if (entry.realmDepth != null) {
      metaBits.push(<span className="fz-sep" key="sep2" aria-hidden="true">·</span>);
      metaBits.push(<span key="rd">RD {entry.realmDepth}</span>);
    }
    const actionLabel = isPartner
      ? `Current partner for ${slotLabel(slotIndex)}`
      : isPrimary
        ? `Same as primary for ${slotLabel(slotIndex)}`
        : `Fuse ${c.name} into ${slotLabel(slotIndex)}`;
    return (
      <article
        key={c.id}
        className={`fz-cand${isPartner ? ' is-current' : ''}`}
        role="listitem"
        style={{ '--d': `${Math.min(rowIndex, 8) * 34}ms` } as CSSProperties}
        data-cid={c.id}
        draggable={!disabled}
        onDragStart={disabled ? undefined : (e) => startCandidateDrag(e, c.id)}
        onDragEnd={clearDrag}
      >
        <button
          type="button"
          className="fz-cand-pick"
          onClick={() => onAssignPartner(slotIndex, c.id)}
          disabled={disabled}
          aria-label={actionLabel}
          title={disabled ? actionLabel : `Fuse ${c.name} into ${slotLabel(slotIndex)}`}
        >
          <span className="fz-cand-sprite">
            <CreatureSprite name={c.name} sprite={c.sprite} klass={c.klass} size="sm" />
          </span>
          <span className="fz-cand-body">
            <span className="fz-cand-top">
              <span className="fz-cand-name">{highlightText(c.name, filters.query)}</span>
              {isPartner ? <span className="fz-cand-state is-current">Current partner</span> : null}
              {isPrimary ? <span className="fz-cand-state is-same">Same as primary</span> : null}
              {!isPartner && !isPrimary && usedCount > 0 ? (
                <span
                  className="fz-cand-used"
                  title={`Used ${usedCount} time${usedCount === 1 ? '' : 's'} in this build's party`}
                >
                  In party ×{usedCount}
                </span>
              ) : null}
            </span>
            <span className="fz-cand-meta">{metaBits}</span>
            <span className="fz-cand-trait">
              <span className="fz-cand-trait-label">Innate</span>
              <span className="fz-cand-trait-name">{highlightText(traitName, filters.query)}</span>{' '}
              <span className="fz-cand-trait-text">
                {entry.traitText
                  ? <RichTraitText text={entry.traitText} query={filters.query} iconSize={13} />
                  : <span className="fz-cand-trait-missing">Trait text is not documented in this snapshot.</span>}
              </span>
            </span>
          </span>
        </button>
        <button
          type="button"
          className="fz-cand-fuse"
          onClick={() => onAssignPartner(slotIndex, c.id)}
          disabled={disabled}
          aria-label={isPartner ? 'Current partner' : isPrimary ? 'Same as primary' : `Fuse with ${c.name}`}
          title={isPartner
            ? `Already fused with ${slotLabel(slotIndex)}`
            : isPrimary
              ? `Already the primary of ${slotLabel(slotIndex)}`
              : `Fuse ${c.name} into ${slotLabel(slotIndex)}`}
        >
          {isPartner ? (<><Check size={11} aria-hidden="true" />Fused</>)
            : isPrimary ? 'Primary'
              : (<><Plus size={11} aria-hidden="true" />Fuse</>)}
        </button>
      </article>
    );
  };

  const renderShelf = () => {
    if (!showShelf) return null;
    return (
      <section className="fz-shelf" aria-label={`Recommended partners for ${slotLabel(slotIndex)}`}>
        <div className="fz-shelf-head">
          <span className="fz-shelf-title">
            <span className="fz-rc-dot" aria-hidden="true" />
            Recommended for {slotLabel(slotIndex)}
          </span>
        </div>
        <div className="fz-shelf-row">
          {recommendations.map(({ entry, reasons }, idx) => {
            const c = entry.creature;
            return (
              <button
                key={c.id}
                type="button"
                className="fz-shelf-card"
                style={{ '--i': idx } as CSSProperties}
                onClick={() => onAssignPartner(slotIndex, c.id)}
                title={reasons.join(' · ')}
                aria-label={`Fuse ${c.name} into ${slotLabel(slotIndex)}. Innate trait: ${entry.traitName || 'not documented'}.`}
              >
                <CreatureSprite name={c.name} sprite={c.sprite} klass={c.klass} size="sm" />
                <span className="fz-shelf-text">
                  <span className="fz-shelf-name">{c.name}</span>
                  <span className="fz-shelf-trait">{entry.traitName || 'No innate trait'}</span>
                </span>
              </button>
            );
          })}
        </div>
      </section>
    );
  };

  // ---------------------------------------------------------------------------
  // Render: preview panel
  // ---------------------------------------------------------------------------
  const renderPreview = () => {
    const view = focused;
    if (!view) return null;
    const primary = view.primary;
    const partner = view.partner;
    const preview = view.preview;
    const hasPartner = !!view.partnerId;
    const trait = view.partnerTrait;
    const source = traitSourceLabel(trait);
    const fusedName = partner
      ? (trait?.name ?? (partner.traitName || 'Trait not documented'))
      : 'No fused trait yet';
    const materialName = trait?.materialName || partner?.materialName || '';
    const stats = preview.baseStats;
    const primaryStats = preview.primaryBaseStats;
    const deltas = preview.statDeltas;
    const showDelta = hasPartner && !!deltas;
    const effClass = preview.effectiveClass ?? partner?.klass ?? primary?.klass ?? null;
    const statusText = saveState === 'saving' ? 'Saving…' : saveState === 'error' ? 'Storage error' : 'Saved automatically';
    const hasClassShift = !!(hasPartner && preview.classChanged && primary?.klass && preview.effectiveClass);
    const hasAnyConflict = view.selfFusion || view.orphanPartner
      || preview.gemClassWarnings.length > 0 || preview.traitConflicts.length > 0;

    const warningNodes: ReactNode[] = [];
    if (view.selfFusion) {
      warningNodes.push(
        <div className="fz-warn-line is-blocking" key="self">
          <AlertTriangle size={12} aria-hidden="true" />
          <span>Self-fusion blocked · a creature cannot be fused with itself</span>
        </div>,
      );
    }
    if (view.orphanPartner) {
      warningNodes.push(
        <div className="fz-warn-line is-blocking" key="orphan">
          <AlertTriangle size={12} aria-hidden="true" />
          <span>Missing primary creature · choose a primary before assigning a partner</span>
        </div>,
      );
    }
    if (hasClassShift) {
      warningNodes.push(
        <div className="fz-conflict-line is-shift" key="class-shift">
          <ArrowLeftRight size={13} aria-hidden="true" />
          <span>Effective class shifts from {primary!.klass} to {preview.effectiveClass}</span>
        </div>,
      );
    }
    preview.gemClassWarnings.forEach((warning) => {
      warningNodes.push(
        <div className="fz-warn-line is-gem" key={`gem-${warning.gemIndex}-${warning.spellId}`} title={warning.message}>
          <AlertTriangle size={12} aria-hidden="true" />
          <span>Spell Gem off-class: {warning.spellName} · {warning.gemClass} vs {warning.creatureClass}</span>
        </div>,
      );
    });
    preview.traitConflicts.forEach((conflict) => {
      warningNodes.push(
        <div className="fz-warn-line is-trait" key={`trait-${conflict.traitId}`} title={conflict.message}>
          <AlertTriangle size={12} aria-hidden="true" />
          <span>No-stack conflict: {conflict.traitName} ×{conflict.count}</span>
        </div>,
      );
    });

    return (
      <aside className="fz-preview" ref={previewRef} aria-label={`Fusion preview for ${slotLabel(slotIndex)}`}>
        <div className="fz-pv-head">
          <div className="fz-pv-head-text">
            <div className="fz-pv-kicker">Fusion Preview</div>
            <h2 className="fz-pv-title">
              <span className="fz-pv-slot">{slotLabel(slotIndex)}</span> · {primary?.name ?? 'Empty slot'}
            </h2>
          </div>
          <button
            type="button"
            className="fz-replay-btn"
            onClick={replayMerge}
            aria-label="Replay merge animation"
            title="Replay merge"
          >
            <RotateCcw size={14} aria-hidden="true" />
          </button>
        </div>

        <div className="fz-pv-body" key={slotIndex}>
          {!primary ? (
            <div className="fz-pv-empty">
              <FusionSigil fused={false} size={46} label="Empty fusion slot" />
              <p><strong>{slotLabel(slotIndex)} is empty.</strong></p>
              <p>Pick a primary creature on the Edit tab, then choose a fusion partner here.</p>
              {view.orphanPartner ? (
                <p className="fz-pv-empty-warn">
                  Missing primary creature — a partner cannot be fused without a primary. Clear the fusion or add a primary in Edit.
                </p>
              ) : null}
              {view.partnerId ? (
                <button type="button" className="fz-clear-btn" onClick={() => onClearPartner(slotIndex)}>
                  Clear fusion
                </button>
              ) : null}
            </div>
          ) : (
            <>
              <div className="fz-pair-stage">
                <span className="fz-stage-bg" aria-hidden="true" />
                <span className="fz-stage-runes" aria-hidden="true" />
                <span className="fz-merge-flash" aria-hidden="true" />
                <span className="fz-merge-burst" aria-hidden="true" />
                <span className="fz-ember-field" aria-hidden="true">
                  {MERGE_EMBERS.map((ember, i) => (
                    <i
                      key={i}
                      style={{ '--ex': `${ember.ex}px`, '--ey': `${ember.ey}px`, '--ed': `${ember.ed}ms` } as CSSProperties}
                    />
                  ))}
                </span>
                <div className="fz-pair-side is-primary">
                  <div className="fz-sprite-plate">
                    <CreatureSprite name={primary.name} sprite={primary.sprite} klass={primary.klass} size="lg" />
                  </div>
                  <span className="fz-side-role">Primary</span>
                  <span className="fz-side-name">{primary.name}</span>
                </div>
                <div className="fz-sigil-wrap">
                  <FusionSigil
                    primaryClass={primary.klass}
                    partnerClass={partner?.klass}
                    fused={!!(partner && primary.id !== partner.id)}
                    size={62}
                    animateKey={`${slotIndex}|${primary.id}|${partner?.id ?? ''}`}
                    label={`${slotLabel(slotIndex)} fusion preview sigil`}
                  />
                </div>
                <div className="fz-pair-side is-partner">
                  {partner ? (
                    <>
                      <div className="fz-sprite-plate">
                        <CreatureSprite name={partner.name} sprite={partner.sprite} klass={partner.klass} size="lg" />
                      </div>
                      <span className="fz-side-role">Partner</span>
                      <span className="fz-side-name">{partner.name}</span>
                    </>
                  ) : (
                    <>
                      <div className="fz-sprite-plate is-empty" aria-hidden="true">
                        <span className="fz-sprite-ph">＋</span>
                      </div>
                      <span className="fz-side-role">Partner</span>
                      <span className="fz-side-name is-empty">No partner</span>
                    </>
                  )}
                </div>
              </div>

              <div className="fz-class-row">
                <span className="fz-class-label">Effective class</span>
                {effClass ? (
                  <Chip
                    klass={effClass}
                    className="fz-class-chip"
                    icon={<GameIcon kind="class" id={effClass} size={15} label={effClass} />}
                  >
                    {effClass}
                  </Chip>
                ) : (
                  <span className="fz-class-unknown">Unknown</span>
                )}
              </div>
              <p className="fz-class-note">
                {partner
                  ? <>Partner sets class · primary is <b>{primary.klass || 'Unknown'}</b></>
                  : <>No partner · class stays <b>{primary.klass || 'Unknown'}</b></>}
              </p>

              {partner ? (
                <TraitBlock
                  className="fz-fused-trait"
                  kicker="Fused Trait"
                  name={fusedName}
                  tone="gold"
                  text={trait?.text
                    ? renderStatusText(trait.text, { iconSize: 15 })
                    : (
                      <span className="fz-pv-note">
                        Trait text is not documented in this snapshot{partner.name ? ` for ${partner.name}` : ''}.
                      </span>
                    )}
                  meta={materialName ? (
                    <span className="fz-fchip">
                      <span className="fz-fchip-key">Material</span>
                      <span className="fz-fchip-val">{materialName}</span>
                    </span>
                  ) : undefined}
                >
                  <span
                    className={`fz-fchip is-source${source === 'Unknown' ? ' is-unknown' : ''}`}
                    aria-label={`Source: ${source}`}
                  >
                    <span className="fz-fchip-key">Source</span>
                    <span className="fz-fchip-val">{source}</span>
                  </span>
                  {trait?.doesNotStack ? (
                    <span
                      className="fz-fchip is-danger"
                      title="This trait does not stack when it appears in multiple trait slots."
                    >
                      Does not stack
                    </span>
                  ) : null}
                </TraitBlock>
              ) : (
                <p className="fz-pv-no-trait">
                  Add a fusion partner to make its innate trait this creature&apos;s Fused trait.
                </p>
              )}

              <div className="fz-stats-block" aria-label="Fused base stats">
                <div className="fz-stats-head">
                  <span className="fz-stats-title">Fused base stats</span>
                  <span className="fz-stats-legend">
                    <span><b className="is-up">▲</b>gain</span>
                    <span><b className="is-down">▼</b>loss</span>
                  </span>
                </div>
                {stats ? (
                  <>
                    {STAT_ROWS.map((row) => {
                      const before = primaryStats ? primaryStats[row.key] : stats[row.key];
                      const after = stats[row.key];
                      const delta = deltas ? deltas[row.key] : 0;
                      return (
                        <div className="fz-stat-row" key={row.key}>
                          <span className="fz-stat-name">
                            <GameIcon kind="stat" id={row.key} size={13} label={row.label} />
                            {row.label}
                          </span>
                          <span className="fz-stat-before">{formatNumber(before)}</span>
                          <span className="fz-stat-arrow" aria-hidden="true">→</span>
                          <span className="fz-stat-after">{formatNumber(after)}</span>
                          <span className={`fz-stat-delta ${showDelta ? deltaClass(delta) : 'is-zero'}`}>
                            {showDelta ? formatDelta(delta) : '—'}
                          </span>
                        </div>
                      );
                    })}
                    <div className="fz-stat-row is-total">
                      <span className="fz-stat-name">Total</span>
                      <span className="fz-stat-before">{formatNumber(primaryStats ? primaryStats.total : stats.total)}</span>
                      <span className="fz-stat-arrow" aria-hidden="true">→</span>
                      <span className="fz-stat-after">{formatNumber(stats.total)}</span>
                      <span className={`fz-stat-delta ${showDelta ? deltaClass(deltas?.total ?? 0) : 'is-zero'}`}>
                        {showDelta ? formatDelta(deltas?.total ?? 0) : '—'}
                      </span>
                    </div>
                    <p className="fz-stats-note">
                      {hasPartner
                        ? (partner?.baseStats
                          ? 'Averaged with the partner, rounded down (floor).'
                          : 'Partner has no documented base stats — stats kept.')
                        : 'Primary base stats before fusion.'}
                    </p>
                  </>
                ) : (
                  <p className="fz-pv-note">No documented base stats for this creature.</p>
                )}
              </div>

              <div className="fz-warnings">
                {warningNodes}
                {!hasAnyConflict && hasPartner && !hasClassShift ? (
                  <div className="fz-conflict-line is-ok">
                    <CheckCircle2 size={13} aria-hidden="true" />
                    <span>No class or stacking conflicts</span>
                  </div>
                ) : null}
              </div>
            </>
          )}
        </div>

        <div className="fz-pv-foot">
          <span className={`fz-pv-saved${saveState === 'saving' ? ' is-saving' : ''}`} key={`saved-${savePulse}`}>
            <span className="fz-pv-saved-dot" aria-hidden="true" />
            <span>{statusText}</span>
          </span>
          <span className="fz-pv-dot" aria-hidden="true">·</span>
          {undoAvailable ? (
            <button type="button" className="fz-pv-undo" onClick={onUndo} aria-label="Undo last change">
              Undo available
            </button>
          ) : (
            <span className="fz-pv-undo-flat">{pairsLive} pair{pairsLive === 1 ? '' : 's'} live</span>
          )}
          {view.partnerId && view.primaryId ? (
            <button
              type="button"
              className="fz-clear-btn"
              onClick={() => onClearPartner(slotIndex)}
              title="Clear this slot's fusion partner (undoable)"
            >
              Clear fusion
            </button>
          ) : null}
        </div>
      </aside>
    );
  };

  // ---------------------------------------------------------------------------
  // Render: board
  // ---------------------------------------------------------------------------
  return (
    <div className="fz-board" ref={rootRef}>
      <aside className="fz-rail" aria-label="Party fusion slots">
        <div className="fz-slots" role="list">
          {slotViews.map((view) => renderSlot(view))}
        </div>
      </aside>

      <section className="fz-browser" aria-label="Candidate partners">
        <div className="fz-search-wrap">
          <Search size={16} aria-hidden="true" className="fz-search-icon" />
          <input
            ref={searchRef}
            type="search"
            className="fz-search-input"
            value={filters.query}
            onChange={(e) => handleQueryChange(e.target.value)}
            placeholder="Search traits, creatures, classes…"
            aria-label="Search traits, creatures, classes"
            autoComplete="off"
            spellCheck={false}
          />
          {filters.query ? (
            <button type="button" className="fz-search-clear" onClick={clearSearch} aria-label="Clear search">
              <X size={12} aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <div className="fz-filters">
          <label className="fz-field">
            <span className="fz-field-label">Class</span>
            <span className="fz-select-wrap">
              <select
                className="fz-select"
                value={filters.klass}
                onChange={(e) => patchFilters({ klass: e.target.value })}
                aria-label="Filter by class"
              >
                <option value="">All classes</option>
                {FUSION_CLASSES.map((klass) => <option key={klass} value={klass}>{klass}</option>)}
              </select>
            </span>
          </label>
          <label className="fz-field">
            <span className="fz-field-label">Family</span>
            <span className="fz-select-wrap">
              <select
                className="fz-select"
                value={filters.family}
                onChange={(e) => patchFilters({ family: e.target.value })}
                aria-label="Filter by family"
              >
                <option value="">All families</option>
                {families.map((family) => <option key={family} value={family}>{family}</option>)}
              </select>
            </span>
          </label>
          <label className="fz-field">
            <span className="fz-field-label">Theme</span>
            <span className="fz-select-wrap">
              <select
                className="fz-select"
                value={filters.theme}
                onChange={(e) => patchFilters({ theme: e.target.value })}
                aria-label="Filter by theme"
              >
                <option value="">All themes</option>
                {CREATURE_THEMES.map((theme) => <option key={theme.id} value={theme.id}>{theme.label}</option>)}
              </select>
            </span>
          </label>
        </div>

        <div className="fz-toolbar">
          <span className="fz-result-count" role="status" aria-live="polite">
            <span className="fz-rc-dot" aria-hidden="true" />
            {formatNumber(filtered.length)} {filtersActive
              ? (filtered.length === 1 ? 'match' : 'matches')
              : (filtered.length === 1 ? 'creature' : 'creatures')}
          </span>
          <div className="fz-sort-field">
            <label className="fz-sort-label" htmlFor={sortSelectId}>Sort</label>
            <span className="fz-select-wrap">
              <select
                id={sortSelectId}
                className="fz-select fz-sort-select"
                value={filters.sort}
                onChange={(e) => handleSortChange(e.target.value as FusionLibrarySort)}
                aria-label="Sort creatures"
                title={filters.sort === 'relevance' && hasQuery ? 'Relevance is selected automatically while searching' : undefined}
              >
                <option value="relevance">Relevance</option>
                <option value="name">Name A–Z</option>
                <option value="total">Total stats</option>
                <option value="realm">Realm depth</option>
              </select>
            </span>
            {showAutoBadge ? (
              <span className="fz-auto-badge" title="Sort switched to Relevance automatically while searching">
                Auto
              </span>
            ) : null}
          </div>
        </div>

        {renderShelf()}

        <div className="fz-cand-list" ref={listRef} role="list" aria-label="Filtered creatures">
          {shown.map((entry, i) => renderCandidate(entry, i))}
          {filtered.length === 0 ? (
            <div className="fz-empty">
              <span className="fz-empty-sigil" aria-hidden="true">
                <FusionSigil fused={false} size={44} label="No matches" />
              </span>
              <h3>No creatures match</h3>
              <p>Try another trait, creature, class, or family.</p>
              <button type="button" className="fz-empty-reset" onClick={resetFilters}>Clear search &amp; filters</button>
            </div>
          ) : null}
          {filtered.length > shown.length ? (
            <div className="fz-list-more-wrap">
              <button
                type="button"
                className="fz-list-more"
                onClick={() => setVisibleLimit((n) => n + FUSION_LIBRARY_MORE_STEP)}
              >
                Show {Math.min(FUSION_LIBRARY_MORE_STEP, filtered.length - shown.length)} more
                {' '}({formatNumber(filtered.length - shown.length)} remaining)
              </button>
            </div>
          ) : null}
        </div>
      </section>

      {renderPreview()}
    </div>
  );
}

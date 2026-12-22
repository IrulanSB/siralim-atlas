import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { AlertTriangle, Check, ChevronDown, Search, SlidersHorizontal, Sparkles, X } from 'lucide-react';
import type { AppData, Build, DataIndexes, PickerItem, PartySlot } from '../../lib/types';
import type { PickerQuickFilter } from '../../lib/pickerUtils';
import { fusionPreview } from '../../lib/fusionPlan';
import type { FusionPreview } from '../../lib/fusionPlan';
import { formatNumber } from '../../lib/format';
import { renderStatusText } from '../../lib/statusText';
import { highlightText } from '../../lib/searchText';
import {
  CREATURE_SORT_OPTIONS, CREATURE_SOURCE_OPTIONS, CREATURE_THEMES, DEFAULT_CREATURE_FILTERS,
  PICKER_RECOMMENDED, PICKER_RECENT, applyPickerQuickFilters, countActiveCreatureFilters, creatureQueryTerms,
  creatureUsageOptions, pickerFacetCounts, pickerFacetMatches, pickerFacetSelectionOf, pickerItemExtra,
  pickerItemSearchScore, pickerQueryTerms, readPickerRecents, rememberPickerRecent, sortPickerItems,
  queryCreatureEntries,
  type CreatureFilterState, type CreatureSearchEntry, type CreatureSearchIndex, type CreatureSortId, type CreatureUsageContext,
} from '../../lib/pickerUtils';
import { GameIcon } from '../../components/GameIcon';
import { Chip, IconWell } from '../../components/obsidian';
import { buildCreatureUsageContext } from './pickerConfig';
import type { PickerView } from './pickerConfig';
import {
  PickerRowIcon, badgeIconFor, highlightNode, itemMatchesTerms, pickerItemHaystack, renderRichText, tokenizeQuery,
} from './pickerRowBits';
import type { PickerRequest } from './types';
import { pickerContextTitle, pickerKickerLabel } from './workbenchHelpers';

export interface DockPickerProps {
  request: PickerRequest;
  view: PickerView;
  build: Build;
  data: AppData;
  index: DataIndexes;
  creatureIndex: CreatureSearchIndex;
  /** Banner above the picker body (context notes, advisor reason). */
  banner?: ReactNode;
  onSelect: (id: string) => void;
  onClear: () => void;
  onClose: () => void;
  onUseNext?: (id: string) => void;
}

const QUERY_PAGE = 60;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function StatCells({ preview, showDelta }: { preview: FusionPreview; showDelta: boolean }) {
  const stats = preview.baseStats;
  if (!stats) return <p className="dp-preview-note">No documented base stats for this preview.</p>;
  const cells: { label: string; key: 'health' | 'attack' | 'intelligence' | 'defense' | 'speed' | 'total' }[] = [
    { label: 'HP', key: 'health' },
    { label: 'ATK', key: 'attack' },
    { label: 'INT', key: 'intelligence' },
    { label: 'DEF', key: 'defense' },
    { label: 'SPD', key: 'speed' },
    { label: 'Total', key: 'total' },
  ];
  return (
    <div className="dp-preview-stats" role="list" aria-label="Averaged base stats">
      {cells.map(({ label, key }) => {
        const delta = showDelta && preview.statDeltas ? preview.statDeltas[key] : null;
        return (
          <div key={key} className={`dp-preview-stat${key === 'total' ? ' is-total' : ''}`} role="listitem">
            <span className="dp-preview-stat-k">{label}</span>
            <span className="dp-preview-stat-v">{formatNumber(stats[key])}</span>
            {delta != null && delta !== 0 ? (
              <span className={`dp-preview-stat-d${delta > 0 ? ' is-up' : ' is-down'}`}>{delta > 0 ? '+' : '−'}{formatNumber(Math.abs(delta))}</span>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function PreviewWarnings({ preview, candidateName, primaryName }: { preview: FusionPreview; candidateName?: string | null; primaryName?: string | null }) {
  const selfFusion = !!preview.primaryId && !!preview.partnerId && preview.primaryId === preview.partnerId;
  const warnings: { key: string; title: string; text: string }[] = [];
  if (selfFusion) {
    warnings.push({
      key: 'self',
      title: 'Self-fusion blocked',
      text: 'A creature cannot be fused with itself. Pick a different fusion partner.',
    });
  }
  for (const w of preview.gemClassWarnings ?? []) {
    warnings.push({
      key: `gem-${w.gemIndex}-${w.spellId}`,
      title: `Spell Gem off-class: ${w.spellName}`,
      text: `Gem ${w.gemIndex + 1} is ${w.gemClass} while the fused creature is ${w.creatureClass}.`,
    });
  }
  for (const c of preview.traitConflicts ?? []) {
    warnings.push({
      key: `trait-${c.traitId}`,
      title: `No-stack conflict: ${c.traitName} ×${c.count}`,
      text: c.message,
    });
  }
  if (warnings.length === 0) return null;
  return (
    <ul className="dp-preview-warns" aria-label="Preview warnings">
      {warnings.map((w) => (
        <li key={w.key} className="dp-preview-warn">
          <AlertTriangle size={12} aria-hidden="true" />
          <span><strong>{w.title}</strong> — {w.text}</span>
        </li>
      ))}
    </ul>
  );
}

/** Live preview for the hovered/active candidate (fusion or primary creature). */
const LivePreview = React.memo(function LivePreview({
  kind, candidate, slot, build, data, index, slotIndex,
}: {
  kind: 'creature' | 'fusion';
  candidate: CreatureSearchEntry | null;
  slot: PartySlot;
  build: Build;
  data: AppData;
  index: DataIndexes;
  slotIndex: number;
}) {
  if (!candidate) {
    return (
      <section className="dp-preview" aria-label="Live preview">
        <div className="dp-preview-head"><span className="dp-preview-kicker">Live preview</span></div>
        <p className="dp-preview-note">Hover, focus or arrow to a creature to preview its trait and stats here.</p>
      </section>
    );
  }
  if (kind === 'fusion') {
    const primaryId = slot.creatureId ?? null;
    const partnerId = candidate.id;
    const preview = fusionPreview(primaryId, partnerId, slot, index, data, { build, slotIndex });
    const warnCount = (preview.gemClassWarnings?.length ?? 0) + (preview.traitConflicts?.length ?? 0)
      + (preview.primaryId && preview.partnerId && preview.primaryId === preview.partnerId ? 1 : 0);
    const trait = preview.fusedTrait;
    const primaryName = preview.primaryName ?? (primaryId ? 'the primary' : null);
    return (
      <section className="dp-preview is-fusion" aria-label="Live fusion preview">
        <div className="dp-preview-head">
          <span className="dp-preview-kicker">Live fusion preview</span>
          {warnCount > 0 ? (
            <span className="dp-warn-pill"><AlertTriangle size={11} aria-hidden="true" /> {warnCount} conflict{warnCount === 1 ? '' : 's'}</span>
          ) : <span className="dp-preview-ok">No conflicts flagged</span>}
        </div>
        {!primaryId ? (
          <p className="dp-preview-note">This slot has no primary creature yet — its innate trait would become the fused trait once chosen.</p>
        ) : null}
        <div className="dp-preview-trait">
          <div className="dp-preview-trait-head">
            <span className="dp-kicker">Fused trait · via {candidate.name}</span>
            {trait.doesNotStack ? <span className="mini-tag mini-warning">Does not stack</span> : null}
          </div>
          <div className="dp-preview-trait-name">{trait.name ?? 'Trait not documented'}</div>
          <div className="dp-preview-trait-text">
            {trait.text
              ? renderStatusText(trait.text, { iconSize: 14 })
              : <span className="dp-preview-note">Trait text is not documented in this snapshot{candidate.name ? ` for ${candidate.name}` : ''}.</span>}
          </div>
        </div>
        <div className="dp-preview-row">
          <span className="dp-preview-label">Effective class</span>
          {preview.effectiveClass
            ? <Chip klass={preview.effectiveClass} icon={<GameIcon kind="class" id={preview.effectiveClass} size={12} />}>{preview.effectiveClass}</Chip>
            : <span className="dp-preview-note">Unknown</span>}
          <span className="dp-preview-note">
            {preview.classChanged && preview.primaryClass && preview.effectiveClass
              ? `${preview.primaryClass} → ${preview.effectiveClass} (from the partner)`
              : primaryName ? `${primaryName} keeps its class` : 'Class unchanged'}
          </span>
        </div>
        <div className="dp-preview-block">
          <span className="dp-preview-label">Averaged base stats <em>· floor of both parents</em></span>
          <StatCells preview={preview} showDelta={!!primaryId} />
        </div>
        <PreviewWarnings preview={preview} />
      </section>
    );
  }
  // Primary creature picker: stats + innate trait of the candidate, plus fusion note when the slot has a partner.
  const creature = index.creatureById.get(candidate.id) ?? null;
  const partnerId = slot.fusionId && slot.fusionId !== candidate.id
    ? slot.fusionId
    : slot.fusionId === candidate.id
      ? slot.creatureId
      : null;
  const preview = fusionPreview(candidate.id, partnerId, slot, index, data, { build, slotIndex });
  const trait = creature ? index.traitById.get(creature.traitId) ?? null : null;
  const stats = creature && creature.hasStats ? creature.baseStats : null;
  const warnCount = (preview.gemClassWarnings?.length ?? 0) + (preview.traitConflicts?.length ?? 0);
  const cells: { label: string; key: 'health' | 'attack' | 'intelligence' | 'defense' | 'speed' | 'total' }[] = [
    { label: 'HP', key: 'health' }, { label: 'ATK', key: 'attack' }, { label: 'INT', key: 'intelligence' },
    { label: 'DEF', key: 'defense' }, { label: 'SPD', key: 'speed' }, { label: 'Total', key: 'total' },
  ];
  return (
    <section className="dp-preview is-creature" aria-label="Live creature preview">
      <div className="dp-preview-head">
        <span className="dp-preview-kicker">Live preview</span>
        {warnCount > 0 ? (
          <span className="dp-warn-pill"><AlertTriangle size={11} aria-hidden="true" /> {warnCount} conflict{warnCount === 1 ? '' : 's'} with current gear</span>
        ) : null}
      </div>
      <div className="dp-preview-id">
        <IconWell className="dp-preview-sprite" src={candidate.sprite} alt="" klass={candidate.klass} size="md" />
        <div className="dp-preview-id-text">
          <strong>{candidate.name}</strong>
          <span className="dp-preview-meta">
            {candidate.klass && <Chip klass={candidate.klass} icon={<GameIcon kind="class" id={candidate.klass} size={12} />}>{candidate.klass}</Chip>}
            <span>{candidate.family}{candidate.race !== candidate.family ? ` · ${candidate.race}` : ''}</span>
            {candidate.realmDepth != null ? <span>RD {candidate.realmDepth}</span> : null}
          </span>
        </div>
      </div>
      <div className="dp-preview-trait">
        <div className="dp-preview-trait-head">
          <span className="dp-kicker">Innate trait</span>
          {trait?.doesNotStack ? <span className="mini-tag mini-warning">Does not stack</span> : null}
        </div>
        <div className="dp-preview-trait-name">{trait?.name ?? candidate.traitName ?? 'Trait not documented'}</div>
        <div className="dp-preview-trait-text">
          {trait?.text
            ? renderStatusText(trait.text, { iconSize: 14 })
            : <span className="dp-preview-note">Trait text is not documented in this snapshot.</span>}
        </div>
      </div>
      <div className="dp-preview-block">
        <span className="dp-preview-label">Base stats</span>
        {stats ? (
          <div className="dp-preview-stats" role="list" aria-label="Candidate base stats">
            {cells.map(({ label, key }) => (
              <div key={key} className={`dp-preview-stat${key === 'total' ? ' is-total' : ''}`} role="listitem">
                <span className="dp-preview-stat-k">{label}</span>
                <span className="dp-preview-stat-v">{formatNumber(stats[key])}</span>
              </div>
            ))}
          </div>
        ) : <p className="dp-preview-note">No documented base stats for this creature.</p>}
      </div>
      {partnerId ? (
        <>
          <p className="dp-preview-fuse-note">
            With partner <strong>{preview.partnerName ?? 'in this slot'}</strong>: effective class{' '}
            <strong>{preview.effectiveClass ?? 'Unknown'}</strong>
            {preview.fusedTrait.name ? <> · fused trait <strong>{preview.fusedTrait.name}</strong></> : null}
            {preview.baseStats ? <> · averaged total <strong>{formatNumber(preview.baseStats.total)}</strong></> : null}
          </p>
          <PreviewWarnings preview={preview} />
        </>
      ) : null}
    </section>
  );
});

// ---------------------------------------------------------------------------
// Creature picker (fast indexed path)
// ---------------------------------------------------------------------------

interface CreatureRowProps {
  entry: CreatureSearchEntry;
  query: string;
  kind: 'creature' | 'fusion';
  active: boolean;
  selected: boolean;
  disabled: boolean;
  usage: CreatureUsageContext;
  slotCreatureId: string | null;
  slotFusionId: string | null;
  slotIndex: number;
  onPick: (entry: CreatureSearchEntry) => void;
  onHover: (index: number) => void;
  rowIndex: number;
}

const CreatureRow = React.memo(function CreatureRow({
  entry, query, kind, active, selected, disabled, usage, slotCreatureId, slotFusionId, slotIndex, onPick, onHover, rowIndex,
}: CreatureRowProps) {
  const primary = usage.primarySlots.get(entry.id) ?? [];
  const fusion = usage.fusionSlots.get(entry.id) ?? [];
  const badges: { label: string; tone: string }[] = [];
  if (kind === 'fusion') {
    if (slotCreatureId && entry.id === slotCreatureId) badges.push({ label: 'Same as primary', tone: 'red' });
    const primOther = primary.filter((n) => n !== slotIndex);
    const fusOther = fusion.filter((n) => n !== slotIndex);
    if (primOther.length) badges.push({ label: `Primary in Slot ${primOther.map((n) => pad2(n + 1)).join(', ')}`, tone: 'blue' });
    if (fusOther.length) badges.push({ label: `Fusion in Slot ${fusOther.map((n) => pad2(n + 1)).join(', ')}`, tone: 'violet' });
  } else {
    if (primary.length) badges.push({ label: `Slot ${primary.map((n) => pad2(n + 1)).join(', ')}`, tone: 'blue' });
    if (fusion.length) badges.push({ label: `Fusion ${fusion.map((n) => pad2(n + 1)).join(', ')}`, tone: 'violet' });
    if (slotFusionId && entry.id === slotFusionId && slotCreatureId !== entry.id) {
      badges.push({ label: 'Swaps roles with primary', tone: 'gold' });
    }
  }
  if (entry.isNew2_0) badges.unshift({ label: '2.0', tone: 'gold' });
  const familyLine = entry.family === entry.race ? entry.family : `${entry.family} · ${entry.race}`;
  const actionLabel = disabled ? 'Primary' : kind === 'fusion' ? (selected ? 'Fused' : 'Fuse') : (selected ? 'Chosen' : 'Use');
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      aria-disabled={disabled || undefined}
      disabled={disabled}
      data-id={entry.id}
      className={`dp-row${active ? ' is-active' : ''}${selected ? ' is-selected' : ''}${disabled ? ' is-disabled' : ''}`}
      onMouseMove={() => onHover(rowIndex)}
      onFocus={() => onHover(rowIndex)}
      onClick={() => onPick(entry)}
      title={disabled ? 'A creature cannot be fused with itself' : undefined}
    >
      <IconWell className="dp-row-icon" src={entry.sprite} alt="" klass={entry.klass} size="sm" />
      <span className="dp-row-text">
        <span className="dp-row-head">
          <span className="dp-row-name">{highlightText(entry.name, query)}</span>
          {badges.map((b) => (
            <span key={b.label} className={`mini-tag mini-${b.tone} dp-badge`}>{b.label}</span>
          ))}
        </span>
        <span className="dp-row-meta">
          {entry.klass || 'Unknown'} · {familyLine}{entry.realmDepth != null ? ` · RD ${entry.realmDepth}` : ''}
        </span>
        <span className="dp-row-trait">
          <span className="dp-innate">Innate</span>
          <span className="dp-row-trait-name">{highlightText(entry.traitName || 'Trait not documented', query)}</span>
          {entry.traitDoesNotStack ? <span className="mini-tag mini-warning">No-stack</span> : null}
        </span>
        <span className="dp-row-desc">
          {entry.traitText
            ? renderRichText(entry.traitText, query)
            : <span className="dp-preview-note">Trait text is not documented.</span>}
        </span>
      </span>
      <span className={`dp-row-act${selected ? ' is-on' : ''}${disabled ? ' is-disabled' : ''}`} aria-hidden="true">
        {selected ? <Check size={11} /> : null}{actionLabel}
      </span>
    </button>
  );
});

function FilterSelect({
  label, value, onChange, options, ariaLabel,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  ariaLabel: string;
}) {
  return (
    <label className="dp-filter">
      <span className="dp-filter-label">{label}</span>
      <select className="select select-sm" value={value} aria-label={ariaLabel} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );
}

function MinStatInput({ label, value, onChange, ariaLabel }: { label: string; value: string; onChange: (v: string) => void; ariaLabel: string }) {
  return (
    <label className="dp-min">
      <span className="dp-filter-label">{label} ≥</span>
      <input
        className="input select-sm dp-min-input"
        type="number"
        min={0}
        inputMode="numeric"
        placeholder="—"
        value={value}
        aria-label={ariaLabel}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

function CreaturePickerBody({
  kind, view, request, build, index, creatureIndex, onSelect, onClear, onUseNext, onActiveChange,
}: {
  kind: 'creature' | 'fusion';
  view: PickerView;
  request: PickerRequest;
  build: Build;
  index: DataIndexes;
  creatureIndex: CreatureSearchIndex;
  onSelect: (id: string) => void;
  onClear: () => void;
  onUseNext?: (id: string) => void;
  onActiveChange: (entry: CreatureSearchEntry | null) => void;
}) {
  const slotIndex = request.slotIndex;
  const slot = build.party[slotIndex];
  const [filters, setFilters] = useState<CreatureFilterState>({ ...DEFAULT_CREATURE_FILTERS });
  const [sortId, setSortId] = useState<CreatureSortId>('auto');
  const [recentOnly, setRecentOnly] = useState(false);
  const [recents, setRecents] = useState<string[]>(() => readPickerRecents(view.recentKey));
  const [cursor, setCursor] = useState(0);
  const [limit, setLimit] = useState(QUERY_PAGE);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const hoverRaf = useRef<number | null>(null);
  const pendingIndex = useRef<number | null>(null);

  const deferredQuery = useDeferredValue(filters.query);
  const queryForFilter = deferredQuery;
  const filtersWithQuery = useMemo<CreatureFilterState>(() => ({ ...filters, query: queryForFilter }), [filters, queryForFilter]);
  const usage = useMemo(() => buildCreatureUsageContext(build, slotIndex), [build, slotIndex]);
  const recentSet = useMemo(() => new Set(recents), [recents]);
  const results = useMemo(
    () => queryCreatureEntries(creatureIndex, filtersWithQuery, usage, sortId, recentOnly ? recentSet : undefined),
    [creatureIndex, filtersWithQuery, usage, sortId, recentOnly, recentSet],
  );
  const searching = creatureQueryTerms(deferredQuery).length > 0;
  const activeFilterCount = countActiveCreatureFilters(filters, recentOnly);

  // Reset paging and cursor when the result set changes (typing, filters, sort, slot switch).
  useEffect(() => {
    setCursor(0);
    setLimit(QUERY_PAGE);
  }, [results]);

  useEffect(() => {
    const t = window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 20);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => () => {
    if (hoverRaf.current != null) window.cancelAnimationFrame(hoverRaf.current);
  }, []);

  // Infinite scroll: load another page when the sentinel enters the list viewport.
  useEffect(() => {
    const root = listRef.current;
    const target = sentinelRef.current;
    if (!root || !target || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        setLimit((l) => (l < results.length ? Math.min(results.length, l + QUERY_PAGE) : l));
      }
    }, { root, rootMargin: '140px 0px' });
    io.observe(target);
    return () => io.disconnect();
  }, [results.length, limit]);

  const setFilter = useCallback(<K extends keyof CreatureFilterState>(key: K, value: CreatureFilterState[K]) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
  }, []);

  const queueHover = useCallback((idx: number) => {
    pendingIndex.current = idx;
    if (hoverRaf.current != null) return;
    hoverRaf.current = window.requestAnimationFrame(() => {
      hoverRaf.current = null;
      const next = pendingIndex.current;
      pendingIndex.current = null;
      if (next != null) setCursor((prev) => (prev === next ? prev : next));
    });
  }, []);

  const resetFilters = () => {
    setFilters({ ...DEFAULT_CREATURE_FILTERS });
    setSortId('auto');
    setRecentOnly(false);
    inputRef.current?.focus();
  };

  const disabledEntry = (entry: CreatureSearchEntry): boolean => (
    kind === 'fusion' && !!slot?.creatureId && entry.id === slot.creatureId
  );

  const choose = useCallback((entry: CreatureSearchEntry) => {
    if (kind === 'fusion' && slot?.creatureId === entry.id) return;
    if (view.recentKey) setRecents(rememberPickerRecent(view.recentKey, entry.id));
    onSelect(entry.id);
  }, [kind, onSelect, slot?.creatureId, view.recentKey]);

  const activeIndex = results.length > 0 ? Math.max(0, Math.min(cursor, results.length - 1)) : -1;
  const activeEntry = activeIndex >= 0 ? results[activeIndex] : null;

  useEffect(() => {
    onActiveChange(activeEntry ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeEntry?.id, onActiveChange]);
  const visible = results.slice(0, limit);
  const hasMore = visible.length < results.length;

  const onSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setCursor((c) => Math.min(results.length - 1, Math.max(0, Math.min(c, results.length - 1) + 1)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setCursor((c) => Math.max(0, Math.min(c, results.length - 1) - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (activeEntry && !disabledEntry(activeEntry)) choose(activeEntry);
    } else if (e.key === 'Escape') {
      if (filters.query) {
        e.preventDefault();
        setFilter('query', '');
      }
    }
  };

  const classOptions = useMemo(() => [
    { value: 'all', label: 'Class: Any' },
    ...creatureIndex.classes.map((k) => ({ value: k, label: k })),
  ], [creatureIndex]);
  const familyOptions = useMemo(() => [
    { value: 'all', label: 'Family: Any' },
    ...creatureIndex.families.map((f) => ({ value: f, label: f })),
  ], [creatureIndex]);
  const raceOptions = useMemo(() => [
    { value: 'all', label: 'Race: Any' },
    ...creatureIndex.races.map((r) => ({ value: r, label: r })),
  ], [creatureIndex]);
  const themeOptions = useMemo(() => [
    { value: 'all', label: 'Theme: Any' },
    ...CREATURE_THEMES.map((t) => ({ value: t.id, label: t.label })),
  ], []);
  const sourceOptions = useMemo(() => [
    { value: 'all', label: 'Source: Any' },
    ...(creatureIndex.sources.length > 0 ? creatureIndex.sources : CREATURE_SOURCE_OPTIONS).map((s) => ({ value: s.id, label: s.label })),
  ], [creatureIndex]);
  const usageOptions = useMemo(() => creatureUsageOptions(kind).map((u) => ({ value: u.value, label: u.label })), [kind]);

  const inPartyCount = useMemo(() => {
    let n = 0;
    for (const e of creatureIndex.entries) if (usage.inPartyIds.has(e.id)) n += 1;
    return n;
  }, [creatureIndex, usage]);
  const recentCount = recents.length;
  const totalIndexed = creatureIndex.entries.length;
  const selectedId = view.selectedId;

  return (
    <>
      <div className="dp-controls">
        <div className="search-field dp-search">
          <Search size={14} aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            value={filters.query}
            onChange={(e) => setFilter('query', e.target.value)}
            onKeyDown={onSearchKeyDown}
            placeholder={view.placeholder || 'Search creatures, traits, classes, families…'}
            aria-label="Search creatures"
            autoComplete="off"
            spellCheck={false}
          />
          {filters.query ? (
            <button type="button" className="search-clear" onClick={() => { setFilter('query', ''); inputRef.current?.focus(); }} aria-label="Clear search">
              <X size={12} aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <div className="dp-filters" role="group" aria-label="Filter creatures">
          <FilterSelect label="Class" ariaLabel="Filter by class" value={filters.klass} onChange={(v) => setFilter('klass', v)} options={classOptions} />
          <FilterSelect label="Family" ariaLabel="Filter by family" value={filters.family} onChange={(v) => setFilter('family', v)} options={familyOptions} />
          <FilterSelect label="Race" ariaLabel="Filter by race" value={filters.race} onChange={(v) => setFilter('race', v)} options={raceOptions} />
          <FilterSelect label="Theme" ariaLabel="Filter by theme" value={filters.theme} onChange={(v) => setFilter('theme', v)} options={themeOptions} />
          <FilterSelect label="Source" ariaLabel="Filter by source" value={filters.source} onChange={(v) => setFilter('source', v)} options={sourceOptions} />
          <FilterSelect label="Usage" ariaLabel="Filter by party usage" value={filters.usage} onChange={(v) => setFilter('usage', v as CreatureFilterState['usage'])} options={usageOptions} />
        </div>

        <div className="dp-filters dp-mins" role="group" aria-label="Minimum stats">
          <MinStatInput label="Total" value={filters.minTotal} onChange={(v) => setFilter('minTotal', v)} ariaLabel="Minimum total stats" />
          <MinStatInput label="HP" value={filters.minHp} onChange={(v) => setFilter('minHp', v)} ariaLabel="Minimum HP" />
          <MinStatInput label="Attack" value={filters.minAttack} onChange={(v) => setFilter('minAttack', v)} ariaLabel="Minimum attack" />
          <MinStatInput label="Speed" value={filters.minSpeed} onChange={(v) => setFilter('minSpeed', v)} ariaLabel="Minimum speed" />
        </div>

        <div className="dp-chip-row" role="group" aria-label="Quick filters">
          <button
            type="button"
            className={`chip dp-chip${recentOnly ? ' is-active' : ''}`}
            aria-pressed={recentOnly}
            disabled={recentCount === 0 && !recentOnly}
            title="Recently chosen in this picker"
            onClick={() => setRecentOnly((v) => !v)}
          >
            Recent <span className="chip-count">{recentCount}</span>
          </button>
          <button
            type="button"
            className={`chip dp-chip${filters.usage === 'in-party' ? ' is-active' : ''}`}
            aria-pressed={filters.usage === 'in-party'}
            onClick={() => setFilter('usage', filters.usage === 'in-party' ? 'all' : 'in-party')}
          >
            In party <span className="chip-count">{inPartyCount}</span>
          </button>
          <button
            type="button"
            className={`chip dp-chip${filters.usage === 'not-in-party' ? ' is-active' : ''}`}
            aria-pressed={filters.usage === 'not-in-party'}
            onClick={() => setFilter('usage', filters.usage === 'not-in-party' ? 'all' : 'not-in-party')}
          >
            Not in party <span className="chip-count">{totalIndexed - inPartyCount}</span>
          </button>
          {searching ? (
            <span className="dp-relevance" data-relevance="auto" title="Search results rank by relevance; the selected sort breaks ties.">
              <Sparkles size={11} aria-hidden="true" /> Relevance active
            </span>
          ) : null}
        </div>

        <div className="dp-status-row">
          <span className="dp-count" aria-live="polite">
            <strong>{formatNumber(results.length)}</strong> match{results.length === 1 ? '' : 'es'}
          </span>
          <span className="dp-indexed">{formatNumber(totalIndexed)} indexed</span>
          <label className="dp-sort">
            <span className="dp-filter-label">Sort</span>
            <select
              className="select select-sm"
              value={sortId}
              aria-label="Sort creatures"
              onChange={(e) => setSortId(e.target.value as CreatureSortId)}
            >
              {CREATURE_SORT_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
          </label>
          {activeFilterCount > 0 ? (
            <button type="button" className="link-btn dp-reset" onClick={resetFilters}>
              Reset filters ({activeFilterCount})
            </button>
          ) : null}
        </div>
      </div>

      <div className="dp-list" ref={listRef} role="listbox" aria-label="Creature candidates">
        {results.length === 0 ? (
          <div className="dp-empty">
            <strong>No creatures match these filters.</strong>
            <span>Try a different search or reset the active filters.</span>
            {activeFilterCount > 0 ? (
              <button type="button" className="btn btn-secondary btn-sm" onClick={resetFilters}>Reset filters ({activeFilterCount})</button>
            ) : null}
          </div>
        ) : (
          visible.map((entry, idx) => (
            <CreatureRow
              key={entry.id}
              entry={entry}
              query={deferredQuery}
              kind={kind}
              active={idx === activeIndex}
              selected={selectedId === entry.id}
              disabled={disabledEntry(entry)}
              usage={usage}
              slotCreatureId={slot?.creatureId ?? null}
              slotFusionId={slot?.fusionId ?? null}
              slotIndex={slotIndex}
              onPick={choose}
              onHover={queueHover}
              rowIndex={idx}
            />
          ))
        )}
        {hasMore ? (
          <div className="dp-more">
            <div ref={sentinelRef} className="dp-sentinel" aria-hidden="true" />
            <span>Showing {formatNumber(visible.length)} of {formatNumber(results.length)}</span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setLimit((l) => Math.min(results.length, l + QUERY_PAGE))}>
              Show {Math.min(QUERY_PAGE, results.length - visible.length)} more
            </button>
          </div>
        ) : null}
      </div>

      <div className="dp-foot">
        <span className="dp-hint">↑↓ move · Enter choose · Esc close</span>
        <span className="dp-foot-actions">
          {view.allowClear && selectedId ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => { onClear(); }} title="Clear this field">
              Clear selection
            </button>
          ) : null}
          <button
            type="button"
            className="btn btn-secondary btn-sm dp-use-next"
            disabled={!activeEntry || disabledEntry(activeEntry)}
            title={activeEntry ? `Apply ${activeEntry.name} and open the next unfilled slot` : 'Choose a creature first'}
            onClick={() => { if (activeEntry && onUseNext) { if (view.recentKey) setRecents(rememberPickerRecent(view.recentKey, activeEntry.id)); onUseNext(activeEntry.id); } }}
          >
            {kind === 'fusion' ? 'Fuse & next' : 'Use & next'}
          </button>
        </span>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Generic picker (traits, spells, artifact mods, gem properties, nether, …)
// ---------------------------------------------------------------------------

interface PreparedGeneric {
  it: PickerItem;
  hay: string;
}

function GenericRow({
  item, query, selected, active, why, recommended, onPick, onHover, rowIndex,
}: {
  item: PickerItem;
  query: string;
  selected: boolean;
  active: boolean;
  why?: string;
  recommended?: boolean;
  onPick: (item: PickerItem) => void;
  onHover: (idx: number) => void;
  rowIndex: number;
}) {
  const extras = pickerItemExtra(item);
  const descTitle = extras.descriptionTitle;
  const descText = extras.descriptionText ?? item.description;
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      data-id={item.id}
      className={`dp-row dp-grow${active ? ' is-active' : ''}${selected ? ' is-selected' : ''}${recommended ? ' is-recommended' : ''}`}
      onMouseMove={() => onHover(rowIndex)}
      onFocus={() => onHover(rowIndex)}
      onClick={() => onPick(item)}
    >
      <PickerRowIcon item={item} compact />
      <span className="dp-row-text">
        <span className="dp-row-head">
          <span className="dp-row-name">{highlightText(item.title, query)}</span>
          {item.badges && item.badges.length > 0 ? (
            <span className="dp-row-badges">
              {item.badges.map((b, i) => (
                <span key={`${b.label}-${i}`} className={`mini-tag mini-${b.tone ?? 'neutral'} dp-badge`}>
                  {badgeIconFor(b.label)}{b.label}
                </span>
              ))}
            </span>
          ) : null}
          {extras.costLabel ? <span className="dp-cost">{highlightText(extras.costLabel, query)}</span> : null}
        </span>
        {item.subtitle ? <span className="dp-row-meta">{highlightText(item.subtitle, query)}</span> : null}
        {(descTitle || descText) ? (
          <span className="dp-row-trait">
            {descTitle ? (
              <>
                <span className="dp-innate">{item.sprite ? 'Innate' : 'Effect'}</span>
                <span className="dp-row-trait-name">{highlightText(descTitle, query)}</span>
              </>
            ) : null}
          </span>
        ) : null}
        {descText ? <span className="dp-row-desc">{renderRichText(descText, query)}</span> : null}
        {why ? <span className="dp-row-why"><Sparkles size={11} aria-hidden="true" /> {highlightText(why, query)}</span> : null}
      </span>
      <span className="dp-row-side">
        {item.meta ? <span className="dp-row-meta dp-row-meta-r">{highlightText(item.meta, query)}</span> : null}
        {selected ? <span className="dp-row-check" aria-hidden="true"><Check size={13} /></span> : <span className="dp-row-act" aria-hidden="true">Use</span>}
      </span>
    </button>
  );
}

function GenericPickerBody({
  view, onSelect, onClear, onUseNext,
}: {
  view: PickerView;
  onSelect: (id: string) => void;
  onClear: () => void;
  onUseNext?: (id: string) => void;
}) {
  const { items } = view;
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [quickIds, setQuickIds] = useState<string[]>(() => {
    const raw = typeof view.initialQuick === 'string' ? [view.initialQuick] : [...(view.initialQuick ?? [])];
    const ids = raw.filter((id) => id && id !== '__all__');
    if (view.quickMode === 'multi') return ids;
    return ids.length ? [ids[0]] : [];
  });
  const [selectValues, setSelectValues] = useState<Record<string, string>>(() => {
    const out: Record<string, string> = {};
    for (const sf of view.selectFilters ?? []) out[sf.id] = sf.options[0]?.value ?? '__all__';
    return out;
  });
  const [facetSelection, setFacetSelection] = useState<Record<string, string[]>>(() => pickerFacetSelectionOf(view.facets));
  const [sortId, setSortId] = useState<string>(() => view.defaultSort ?? 'name-asc');
  const [moreOpen, setMoreOpen] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [recents, setRecents] = useState<string[]>(() => readPickerRecents(view.recentKey));
  const [cursor, setCursor] = useState(0);
  const [limit, setLimit] = useState(QUERY_PAGE);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const hoverRaf = useRef<number | null>(null);
  const pendingIndex = useRef<number | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 20);
    return () => window.clearTimeout(t);
  }, []);
  useEffect(() => () => {
    if (hoverRaf.current != null) window.cancelAnimationFrame(hoverRaf.current);
  }, []);

  const multiQuick = view.quickMode === 'multi';
  const terms = useMemo(() => tokenizeQuery(deferredQuery), [deferredQuery]);
  const searching = terms.length > 0;
  const recentSet = useMemo(() => new Set(recents), [recents]);

  const prepared = useMemo<PreparedGeneric[]>(
    () => items.map((it) => ({ it, hay: pickerItemHaystack(it) })),
    [items],
  );

  const quickFilters = useMemo<PickerQuickFilter[]>(() => {
    const list = [...(view.quickFilters ?? [])];
    if (view.recommended && view.recommended.items.length > 0 && !list.some((q) => q.id === PICKER_RECOMMENDED)) {
      const ids = new Set(view.recommended.items.map((r) => r.id));
      list.unshift({
        id: PICKER_RECOMMENDED,
        label: view.recommended.heuristic ? 'Recommended (heuristic)' : 'Recommended',
        match: (it) => ids.has(it.id),
      });
    }
    return list;
  }, [view.quickFilters, view.recommended]);

  const recommendedItems = useMemo(() => {
    const cfg = view.recommended;
    if (!cfg) return [];
    const byId = new Map(items.map((it) => [it.id, it]));
    const out: PickerItem[] = [];
    const seen = new Set<string>();
    for (const rec of cfg.items) {
      if (seen.has(rec.id)) continue;
      seen.add(rec.id);
      out.push(byId.get(rec.id) ?? rec);
    }
    return out;
  }, [items, view.recommended]);
  const recommendedIds = useMemo(() => new Set(recommendedItems.map((it) => it.id)), [recommendedItems]);
  const recommendedReasons = view.recommended?.reasons;

  // Merge reasons into the haystack search? Keep row `why` visible; searching by reason is rare.
  const base = useMemo(() => {
    const hidesStatless = !!view.defaultHidden && !showHidden;
    const selChecks = (view.selectFilters ?? []).map((sf) => {
      const value = selectValues[sf.id] ?? sf.options[0]?.value ?? '__all__';
      return sf.options.find((o) => o.value === value) ?? sf.options[0];
    }).filter((o) => !!o && o.value !== '__all__');
    const out: PreparedGeneric[] = [];
    for (const p of prepared) {
      if (hidesStatless && view.defaultHidden && p.it.id !== view.selectedId && view.defaultHidden.match(p.it)) continue;
      let ok = true;
      for (const opt of selChecks) if (opt && !opt.match(p.it)) { ok = false; break; }
      if (!ok) continue;
      if (terms.length > 0 && !itemMatchesTerms(p.hay, terms)) continue;
      out.push(p);
    }
    return out;
  }, [prepared, terms, view.selectFilters, view.defaultHidden, view.selectedId, showHidden, selectValues]);

  const facetCounts = useMemo(() => {
    if (!view.facets || view.facets.length === 0) return {};
    return pickerFacetCounts(base.map((p) => p.it), view.facets);
  }, [base, view.facets]);

  const faceted = useMemo(() => {
    if (!view.facets || view.facets.length === 0) return base;
    return base.filter((p) => pickerFacetMatches(p.it, view.facets, facetSelection));
  }, [base, view.facets, facetSelection]);

  const quickCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const qf of quickFilters) {
      let n = 0;
      if (qf.id === PICKER_RECOMMENDED) n = recommendedIds.size;
      else for (const p of faceted) if (qf.match(p.it)) n += 1;
      counts[qf.id] = n;
    }
    return counts;
  }, [faceted, quickFilters, recommendedIds]);

  const quickFiltered = useMemo(() => {
    const quick = quickIds.filter((id) => id && id !== '__all__');
    if (quick.length === 0) return faceted;
    const otherQuick = quick.filter((id) => id !== PICKER_RECENT && id !== PICKER_RECOMMENDED);
    let list = faceted;
    if (quick.includes(PICKER_RECENT)) list = list.filter((p) => recentSet.has(p.it.id));
    if (quick.includes(PICKER_RECOMMENDED)) list = list.filter((p) => recommendedIds.has(p.it.id));
    for (const qid of otherQuick) {
      const qf = quickFilters.find((f) => f.id === qid);
      if (qf) list = list.filter((p) => qf.match(p.it));
    }
    if (quick.includes(PICKER_RECENT)) {
      const order = new Map(recents.map((id, i) => [id, i]));
      return list.slice().sort((a, b) => (order.get(a.it.id) ?? 999) - (order.get(b.it.id) ?? 999));
    }
    if (quick.includes(PICKER_RECOMMENDED)) {
      const order = new Map(recommendedItems.map((it, i) => [it.id, i]));
      return list.slice().sort((a, b) => (order.get(a.it.id) ?? 999) - (order.get(b.it.id) ?? 999));
    }
    return list;
  }, [faceted, quickIds, quickFilters, recentSet, recents, recommendedIds, recommendedItems]);

  const recentView = quickIds.includes(PICKER_RECENT);
  const recommendedView = quickIds.includes(PICKER_RECOMMENDED);
  const otherQuickIds = quickIds.filter((id) => id !== PICKER_RECENT && id !== PICKER_RECOMMENDED);

  const pinnedRows = useMemo(() => {
    if (recommendedItems.length === 0 || recommendedView || recentView) return [] as PickerItem[];
    const maxPinned = Math.max(3, Math.min(5, view.recommended?.max ?? 4));
    const allowed = new Set(quickFiltered.map((p) => p.it.id));
    const pinned = recommendedItems.filter((it) => allowed.has(it.id)).slice(0, maxPinned);
    return pinned;
  }, [recommendedItems, recommendedView, recentView, quickFiltered, view.recommended?.max]);
  const pinnedIds = useMemo(() => new Set(pinnedRows.map((it) => it.id)), [pinnedRows]);

  const mainSorted = useMemo(() => {
    let rows = pinnedRows.length > 0 ? quickFiltered.filter((p) => !pinnedIds.has(p.it.id)) : quickFiltered;
    if (searching) {
      const scores = new Map<string, number>();
      for (const p of rows) scores.set(p.it.id, pickerItemSearchScore(p.it, deferredQuery));
      const sorted = sortPickerItems(rows.map((p) => p.it), sortId, view.sortOptions, { query: deferredQuery });
      return sorted;
    }
    let list = rows.map((p) => p.it);
    if (sortId === '__relevance__') {
      list = sortPickerItems(list, 'name-asc', view.sortOptions);
    } else {
      list = sortPickerItems(list, sortId, view.sortOptions);
    }
    return list;
  }, [quickFiltered, pinnedRows, pinnedIds, searching, deferredQuery, sortId, view.sortOptions]);

  const navigable = useMemo(() => (pinnedRows.length > 0 ? [...pinnedRows, ...mainSorted] : mainSorted), [pinnedRows, mainSorted]);

  useEffect(() => {
    setCursor(0);
    setLimit(QUERY_PAGE);
  }, [navigable]);

  useEffect(() => {
    const root = listRef.current;
    const target = sentinelRef.current;
    if (!root || !target || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        setLimit((l) => (l < navigable.length ? Math.min(navigable.length, l + QUERY_PAGE) : l));
      }
    }, { root, rootMargin: '140px 0px' });
    io.observe(target);
    return () => io.disconnect();
  }, [navigable.length, limit]);

  const queueHover = useCallback((idx: number) => {
    pendingIndex.current = idx;
    if (hoverRaf.current != null) return;
    hoverRaf.current = window.requestAnimationFrame(() => {
      hoverRaf.current = null;
      const next = pendingIndex.current;
      pendingIndex.current = null;
      if (next != null) setCursor((prev) => (prev === next ? prev : next));
    });
  }, []);

  const activeIndex = navigable.length > 0 ? Math.max(0, Math.min(cursor, navigable.length - 1)) : -1;
  const activeItem = activeIndex >= 0 ? navigable[activeIndex] : null;

  const choose = useCallback((item: PickerItem) => {
    if (view.recentKey) setRecents(rememberPickerRecent(view.recentKey, item.id));
    onSelect(item.id);
  }, [onSelect, view.recentKey]);

  const toggleQuick = (id: string) => {
    if (multiQuick) setQuickIds((prev) => (prev.includes(id) ? prev.filter((v) => v !== id) : [...prev, id]));
    else setQuickIds((prev) => (prev.includes(id) ? [] : [id]));
  };
  const filterCount = (deferredQuery.trim() ? 1 : 0)
    + quickIds.length
    + (view.selectFilters ?? []).filter((sf) => (selectValues[sf.id] ?? sf.options[0]?.value) !== sf.options[0]?.value).length
    + (view.facets ?? []).reduce((n, g) => n + (facetSelection[g.id] ?? []).length, 0)
    + (showHidden ? 1 : 0);

  const resetFilters = () => {
    setQuery('');
    setQuickIds([]);
    const defaults: Record<string, string> = {};
    for (const sf of view.selectFilters ?? []) defaults[sf.id] = sf.options[0]?.value ?? '__all__';
    setSelectValues(defaults);
    setFacetSelection(pickerFacetSelectionOf(view.facets));
    setShowHidden(false);
    inputRef.current?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setCursor((c) => Math.min(navigable.length - 1, Math.max(0, Math.min(c, navigable.length - 1) + 1)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setCursor((c) => Math.max(0, Math.min(c, navigable.length - 1) - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (activeItem) choose(activeItem);
    }
  };

  const sortChoices = view.sortOptions && view.sortOptions.length > 0
    ? view.sortOptions
    : [{ id: 'name-asc', label: 'Name A–Z' }];
  const effectiveSort = sortChoices.some((o) => o.id === sortId) ? sortId : sortChoices[0].id;
  const showQuickRow = quickFilters.length > 0 || (!!view.recentKey && recents.length > 0);

  // visible main rows (pinned rows always render; main list is paged)
  const visibleMain = mainSorted.slice(0, limit);
  const totalResults = navigable.length;
  const hasMore = visibleMain.length < mainSorted.length;
  const pinnedCount = pinnedRows.length;

  // Row indices follow the navigable order: pinned first, then main.
  const rowIndexForMain = (i: number) => pinnedCount + i;
  const rowIndexForPinned = (i: number) => i;

  return (
    <>
      <div className="dp-controls">
        <div className="search-field dp-search">
          <Search size={14} aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={view.placeholder || 'Search…'}
            aria-label={view.placeholder || 'Search'}
            autoComplete="off"
            spellCheck={false}
          />
          {query ? (
            <button type="button" className="search-clear" onClick={() => { setQuery(''); inputRef.current?.focus(); }} aria-label="Clear search">
              <X size={12} aria-hidden="true" />
            </button>
          ) : null}
        </div>

        {view.selectFilters && view.selectFilters.length > 0 ? (
          <div className="dp-filters">
            {view.selectFilters.map((sf) => (
              <FilterSelect
                key={sf.id}
                label={sf.label}
                ariaLabel={sf.label}
                value={selectValues[sf.id] ?? sf.options[0]?.value ?? '__all__'}
                onChange={(v) => setSelectValues((prev) => ({ ...prev, [sf.id]: v }))}
                options={sf.options.map((o) => ({ value: o.value, label: o.label }))}
              />
            ))}
          </div>
        ) : null}

        {showQuickRow ? (
          <div className="dp-chip-row" role="group" aria-label="Quick filters">
            <button type="button" className={`chip dp-chip${quickIds.length === 0 ? ' is-active' : ''}`} aria-pressed={quickIds.length === 0} onClick={() => setQuickIds([])}>
              All <span className="chip-count">{base.length}</span>
            </button>
            {quickFilters.map((qf) => {
              const active = quickIds.includes(qf.id);
              return (
                <button
                  key={qf.id}
                  type="button"
                  className={`chip dp-chip${active ? ' is-active' : ''}${qf.id === PICKER_RECOMMENDED ? ' dp-chip-rec' : ''}`}
                  aria-pressed={active}
                  title={qf.title ?? qf.label}
                  onClick={() => toggleQuick(qf.id)}
                >
                  {qf.label} <span className="chip-count">{quickCounts[qf.id] ?? 0}</span>
                </button>
              );
            })}
            {view.recentKey && recents.length > 0 && !quickFilters.some((f) => f.id === PICKER_RECENT) ? (
              <button type="button" className={`chip dp-chip${quickIds.includes(PICKER_RECENT) ? ' is-active' : ''}`} aria-pressed={quickIds.includes(PICKER_RECENT)} onClick={() => toggleQuick(PICKER_RECENT)}>
                Recent <span className="chip-count">{recents.filter((id) => base.some((p) => p.it.id === id)).length}</span>
              </button>
            ) : null}
            {searching ? (
              <span className="dp-relevance" data-relevance="auto" title="Search results rank by relevance; the selected sort breaks ties.">
                <Sparkles size={11} aria-hidden="true" /> Relevance active
              </span>
            ) : null}
          </div>
        ) : null}

        <div className="dp-status-row">
          <span className="dp-count" aria-live="polite">
            <strong>{formatNumber(totalResults)}</strong> {totalResults === 1 ? 'match' : 'matches'}
          </span>
          <label className="dp-sort">
            <span className="dp-filter-label">Sort</span>
            <select className="select select-sm" value={effectiveSort} aria-label="Sort results" onChange={(e) => setSortId(e.target.value)}>
              {sortChoices.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
          </label>
          {view.facets && view.facets.length > 0 ? (
            <button
              type="button"
              className={`chip dp-chip dp-more-toggle${moreOpen ? ' is-active' : ''}`}
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen((v) => !v)}
            >
              <SlidersHorizontal size={11} aria-hidden="true" /> Filters
              {(view.facets ?? []).reduce((n, g) => n + (facetSelection[g.id] ?? []).length, 0) > 0
                ? ` (${(view.facets ?? []).reduce((n, g) => n + (facetSelection[g.id] ?? []).length, 0)})`
                : ''}
              <ChevronDown size={11} aria-hidden="true" />
            </button>
          ) : null}
          {filterCount > 0 ? (
            <button type="button" className="link-btn dp-reset" onClick={resetFilters}>Reset filters ({filterCount})</button>
          ) : null}
        </div>

        {view.facets && view.facets.length > 0 && moreOpen ? (
          <div className="dp-facets" role="group" aria-label="Filters">
            {view.facets.map((fg) => {
              const selected = facetSelection[fg.id] ?? [];
              return (
                <div className="dp-facet-group" key={fg.id} role="group" aria-label={fg.label}>
                  <span className="dp-filter-label">{fg.label}</span>
                  <div className="dp-chip-row">
                    {fg.options.map((opt) => {
                      const active = selected.includes(opt.id);
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          className={`chip dp-chip dp-chip-sm${active ? ' is-active' : ''}`}
                          aria-pressed={active}
                          title={opt.title}
                          onClick={() => setFacetSelection((prev) => {
                            const cur = prev[fg.id] ?? [];
                            return { ...prev, [fg.id]: cur.includes(opt.id) ? cur.filter((v) => v !== opt.id) : [...cur, opt.id] };
                          })}
                        >
                          {opt.label} <span className="chip-count">{facetCounts[fg.id]?.[opt.id] ?? 0}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}
      </div>

      <div className="dp-list" ref={listRef} role="listbox" aria-label={view.title || 'Choices'}>
        {pinnedRows.length > 0 ? (
          <div className="dp-pinned">
            <div className="dp-pinned-head">
              <span className="dp-pinned-title"><Sparkles size={11} aria-hidden="true" /> {view.recommended?.title ?? 'Recommended for this slot'}</span>
              {view.recommended?.heuristic ? <span className="mini-tag mini-violet">Heuristic</span> : null}
              <span className="dp-pinned-count">{pinnedRows.length} pinned</span>
            </div>
            {pinnedRows.map((it, i) => {
              const idx = rowIndexForPinned(i);
              return (
                <GenericRow
                  key={`pin-${it.id}`}
                  item={it}
                  query={deferredQuery}
                  selected={view.selectedId === it.id}
                  active={idx === activeIndex}
                  why={recommendedReasons?.[it.id] ?? pickerItemExtra(it).why}
                  recommended
                  onPick={choose}
                  onHover={queueHover}
                  rowIndex={idx}
                />
              );
            })}
          </div>
        ) : null}

        {totalResults === 0 ? (
          <div className="dp-empty">
            <strong>Nothing matches that search.</strong>
            <span>{filterCount > 0 ? 'Try a different search or reset the active filters.' : 'No items are available for this field.'}</span>
            {filterCount > 0 ? <button type="button" className="btn btn-secondary btn-sm" onClick={resetFilters}>Reset filters ({filterCount})</button> : null}
          </div>
        ) : (
          visibleMain.map((it, i) => {
            const idx = rowIndexForMain(i);
            return (
              <GenericRow
                key={it.id}
                item={it}
                query={deferredQuery}
                selected={view.selectedId === it.id}
                active={idx === activeIndex}
                why={recommendedIds.has(it.id) ? recommendedReasons?.[it.id] ?? pickerItemExtra(it).why : pickerItemExtra(it).why}
                recommended={recommendedIds.has(it.id) || !!pickerItemExtra(it).recommended}
                onPick={choose}
                onHover={queueHover}
                rowIndex={idx}
              />
            );
          })
        )}
        {hasMore ? (
          <div className="dp-more">
            <div ref={sentinelRef} className="dp-sentinel" aria-hidden="true" />
            <span>Showing {formatNumber(pinnedRows.length + visibleMain.length)} of {formatNumber(totalResults)}</span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setLimit((l) => Math.min(mainSorted.length, l + QUERY_PAGE))}>
              Show {Math.min(QUERY_PAGE, mainSorted.length - visibleMain.length)} more
            </button>
          </div>
        ) : null}
      </div>

      <div className="dp-foot">
        <span className="dp-hint">↑↓ move · Enter choose · Esc close</span>
        <span className="dp-foot-actions">
          {view.allowClear && view.selectedId ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={onClear} title="Clear this field">Clear selection</button>
          ) : null}
          {onUseNext ? (
            <button
              type="button"
              className="btn btn-secondary btn-sm dp-use-next"
              disabled={!activeItem}
              onClick={() => { if (activeItem) onUseNext(activeItem.id); }}
            >
              Use &amp; next
            </button>
          ) : null}
        </span>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Docked picker shell
// ---------------------------------------------------------------------------

export function DockPicker({
  request, view, build, data, index, creatureIndex, banner, onSelect, onClear, onClose, onUseNext,
}: DockPickerProps) {
  const slot = build.party[request.slotIndex];
  const creature = slot?.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
  const heading = pickerContextTitle(request, {
    creatureName: creature?.name ?? (slot?.creatureId ? 'creature' : null),
    primaryName: creature?.name ?? (slot?.creatureId ? 'creature' : null),
  });
  const kind = view.creatureKind;
  const [activeEntry, setActiveEntry] = useState<CreatureSearchEntry | null>(null);

  useEffect(() => {
    if (!kind) setActiveEntry(null);
  }, [kind]);

  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      e.preventDefault();
      onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      ref={rootRef}
      className="dp wb-dock-picker"
      role="region"
      aria-label={heading}
      data-picker-kind={request.kind}
    >
      <header className="dp-head">
        <div className="dp-head-main">
          <span className="dp-kicker">{pickerKickerLabel(request)}</span>
          <h2 className="dp-title">{heading}</h2>
        </div>
        <button type="button" className="icon-btn dp-close" onClick={onClose} aria-label="Close picker" title="Close picker (Esc)">
          <X size={16} aria-hidden="true" />
        </button>
      </header>
      {banner ? <div className="dp-banner">{banner}</div> : null}
      {kind && slot ? (
        <>
          <div className="dp-preview-wrap">
            <LivePreview
              kind={kind}
              candidate={activeEntry}
              slot={slot}
              build={build}
              data={data}
              index={index}
              slotIndex={request.slotIndex}
            />
          </div>
          <CreaturePickerBody
            key={kind}
            kind={kind}
            view={view}
            request={request}
            build={build}
            index={index}
            creatureIndex={creatureIndex}
            onSelect={onSelect}
            onClear={onClear}
            onUseNext={onUseNext}
            onActiveChange={setActiveEntry}
          />
        </>
      ) : (
        <GenericPickerBody
          key={request.kind}
          view={view}
          onSelect={onSelect}
          onClear={onClear}
          onUseNext={onUseNext}
        />
      )}
    </div>
  );
}


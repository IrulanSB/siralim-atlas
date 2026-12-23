import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  AlertTriangle, Check, ChevronDown, Clock, Search, SlidersHorizontal, Sparkles, X,
} from 'lucide-react';
import type { AppData, Build, DataIndexes, PickerItem, PartySlot } from '../../lib/types';
import type { PickerQuickFilter } from '../../lib/pickerUtils';
import { fusionPreview } from '../../lib/fusionPlan';
import type { FusionPreview } from '../../lib/fusionPlan';
import { formatNumber } from '../../lib/format';
import { highlightText } from '../../lib/searchText';
import {
  CREATURE_SORT_OPTIONS, CREATURE_SOURCE_OPTIONS, CREATURE_THEMES, DEFAULT_CREATURE_FILTERS,
  PICKER_RECOMMENDED, PICKER_RECENT, applyPickerQuickFilters, countActiveCreatureFilters, creatureQueryTerms,
  creatureUsageOptions, pickerFacetCounts, pickerFacetMatches, pickerFacetSelectionOf, pickerItemExtra,
  pickerItemSearchScore, readPickerRecents, rememberPickerRecent, sortPickerItems,
  queryCreatureEntries,
  type CreatureFilterState, type CreatureSearchEntry, type CreatureSearchIndex, type CreatureSortId, type CreatureUsageContext,
} from '../../lib/pickerUtils';
import { Chip, IconWell } from '../../components/obsidian';
import { InfoTip } from '../../components/InfoTip';
import { buildCreatureUsageContext } from './pickerConfig';
import type { PickerView } from './pickerConfig';
import {
  PickerGameIcon, PickerRowIcon, badgeIconFor, highlightNode, itemMatchesTerms, pickerItemHaystack,
  renderPickerStatusText, renderRichText, tokenizeQuery,
} from './pickerRowBits';
import type { PickerRequest } from './types';
import { pickerContextTitle, pickerKickerLabel } from './workbenchHelpers';
import {
  loadCreaturePickerMemory, rememberSearchQuery, saveCreaturePickerMemory, type CreaturePickerMemory,
} from './pickerMemory';
import { OneShotAnim } from './OneShotAnim';
import type { AnimQuery } from './animManifest';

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

// ---------------------------------------------------------------------------
// Fixed-height preview band (150px) — light on hover, full on keyboard selection.
// Layout: 58px sprite/FX well + identity column on row 1, full-width 2-line
// trait text on row 2, full-width 6-cell stats strip on row 3. Every state
// (empty, light, full, fusion, generic) occupies the same fixed height so the
// results list never reflows on hover or cursor changes.
// ---------------------------------------------------------------------------

const PREVIEW_FX_SIZE = 56;

function PreviewWell({ children, anim }: { children: ReactNode; anim: ReactNode }) {
  return (
    <div className="dp-preview-well" aria-hidden="true">
      {children}
      {anim}
    </div>
  );
}

function PreviewTraitLine({ label, name, noStack }: { label: string; name: string; noStack: boolean }) {
  return (
    <div className="dp-preview-trait-line">
      <span className="dp-innate">{label}</span>
      <span className="dp-preview-trait-name">{name}</span>
      {noStack ? <span className="mini-tag mini-warning">No-stack</span> : null}
    </div>
  );
}

function LightPreviewNote({ kind }: { kind: 'creature' | 'generic' }) {
  return (
    <div className="dp-preview-light-note">
      Quick look — {kind === 'creature' ? 'the active row shows the full trait text and base stats.' : 'the active row shows the full effect text.'}
    </div>
  );
}

function StatCells({ preview, showDelta }: { preview: FusionPreview; showDelta: boolean }) {
  const stats = preview.baseStats;
  if (!stats) return null;
  const cells: { label: string; key: 'health' | 'attack' | 'intelligence' | 'defense' | 'speed' | 'total' }[] = [
    { label: 'HP', key: 'health' }, { label: 'ATK', key: 'attack' }, { label: 'INT', key: 'intelligence' },
    { label: 'DEF', key: 'defense' }, { label: 'SPD', key: 'speed' }, { label: 'TOT', key: 'total' },
  ];
  return (
    <div className="dp-preview-stats" role="list" aria-label="Base stats">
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

function PreviewWarnCount({ preview }: { preview: FusionPreview }) {
  const count = (preview.gemClassWarnings?.length ?? 0) + (preview.traitConflicts?.length ?? 0)
    + (preview.primaryId && preview.partnerId && preview.primaryId === preview.partnerId ? 1 : 0);
  if (count === 0) return null;
  return (
    <span className="dp-warn-pill">
      <AlertTriangle size={10} aria-hidden="true" />
      <span aria-hidden="true">{count}</span>
      <span className="sr-only">{count === 1 ? '1 conflict' : `${count} conflicts`} flagged in Checks</span>
    </span>
  );
}

/** Fixed-height preview for a creature/fusion candidate. `light` = hover (identity + trait name only). */
const CreaturePreview = React.memo(function CreaturePreview({
  kind, candidate, mode, slot, build, data, index, slotIndex,
}: {
  kind: 'creature' | 'fusion';
  candidate: CreatureSearchEntry | null;
  mode: 'full' | 'light';
  slot: PartySlot;
  build: Build;
  data: AppData;
  index: DataIndexes;
  slotIndex: number;
}) {
  if (!candidate) {
    return (
      <section className="dp-preview is-empty" aria-label="Preview">
        <p className="dp-preview-note">Hover for a quick look; arrow keys show full trait and stats. Click or Enter applies.</p>
      </section>
    );
  }
  if (kind === 'fusion') {
    const primaryId = slot.creatureId ?? null;
    const preview = fusionPreview(primaryId, candidate.id, slot, index, data, { build, slotIndex });
    const trait = preview.fusedTrait;
    const light = mode === 'light';
    return (
      <section className={`dp-preview is-fusion${light ? ' is-light' : ' is-full'}`} aria-label="Fusion preview">
        <PreviewWell
          anim={(
            <OneShotAnim
              query={{ category: 'creature', id: candidate.id, family: candidate.family }}
              playKey={`${candidate.id}:${light ? 'l' : 'f'}`}
              fallbackRing
              size={PREVIEW_FX_SIZE}
            />
          )}
        >
          <IconWell className="dp-preview-sprite" src={candidate.sprite} alt="" klass={candidate.klass} size="md" />
        </PreviewWell>
        <div className="dp-preview-head">
          <div className="dp-preview-line">
            <strong className="dp-preview-name">{candidate.name}</strong>
            <PreviewWarnCount preview={preview} />
          </div>
          <div className="dp-preview-tags">
            <Chip klass={candidate.klass} icon={<PickerGameIcon kind="class" id={candidate.klass} size={11} />}>{candidate.klass}</Chip>
            {preview.effectiveClass && preview.effectiveClass !== candidate.klass ? <span className="mini-tag mini-gold">→ {preview.effectiveClass}</span> : null}
            <span className="dp-preview-tag-text">
              {candidate.family}{candidate.race !== candidate.family ? ` · ${candidate.race}` : ''}
            </span>
            {candidate.realmDepth != null ? <span className="dp-preview-rd">RD {candidate.realmDepth}</span> : null}
          </div>
          <PreviewTraitLine
            label={light ? 'Fused trait' : `Fused · via ${candidate.name}`}
            name={trait.name ?? candidate.traitName ?? 'Trait not documented'}
            noStack={!!trait.doesNotStack}
          />
        </div>
        {light ? (
          <LightPreviewNote kind="creature" />
        ) : (
          <>
            {trait.text ? (
              <InfoTip
                plain
                placement="top"
                className="dp-preview-trait-tip"
                triggerClassName="dp-preview-trait-text"
                label={`Full fused trait text: ${trait.name ?? candidate.traitName ?? 'trait'}`}
                content={trait.text}
              >
                {renderPickerStatusText(trait.text, 12)}
              </InfoTip>
            ) : (
              <div className="dp-preview-trait-text is-missing">Trait text is not documented in this snapshot.</div>
            )}
            <div className="dp-preview-side">
              {preview.baseStats
                ? <StatCells preview={preview} showDelta={!!primaryId} />
                : <span className="dp-preview-note">No documented base stats.</span>}
            </div>
          </>
        )}
      </section>
    );
  }
  const creature = index.creatureById.get(candidate.id) ?? null;
  const partnerId = slot.fusionId && slot.fusionId !== candidate.id
    ? slot.fusionId
    : slot.fusionId === candidate.id
      ? slot.creatureId
      : null;
  const preview = fusionPreview(candidate.id, partnerId, slot, index, data, { build, slotIndex });
  const trait = creature ? index.traitById.get(creature.traitId) ?? null : null;
  const stats = creature && creature.hasStats ? creature.baseStats : null;
  const light = mode === 'light';
  return (
    <section className={`dp-preview is-creature${light ? ' is-light' : ' is-full'}`} aria-label="Creature preview">
      <PreviewWell
        anim={(
          <OneShotAnim
            query={{ category: 'creature', id: candidate.id, family: candidate.family }}
            playKey={`${candidate.id}:${light ? 'l' : 'f'}`}
            fallbackRing
            size={PREVIEW_FX_SIZE}
          />
        )}
      >
        <IconWell className="dp-preview-sprite" src={candidate.sprite} alt="" klass={candidate.klass} size="md" />
      </PreviewWell>
      <div className="dp-preview-head">
        <div className="dp-preview-line">
          <strong className="dp-preview-name">{candidate.name}</strong>
          <PreviewWarnCount preview={preview} />
        </div>
        <div className="dp-preview-tags">
          {candidate.klass && <Chip klass={candidate.klass} icon={<PickerGameIcon kind="class" id={candidate.klass} size={11} />}>{candidate.klass}</Chip>}
          <span className="dp-preview-tag-text">
            {candidate.family}{candidate.race !== candidate.family ? ` · ${candidate.race}` : ''}
          </span>
          {candidate.realmDepth != null ? <span className="dp-preview-rd">RD {candidate.realmDepth}</span> : null}
        </div>
        <PreviewTraitLine
          label="Innate"
          name={trait?.name ?? candidate.traitName ?? 'Trait not documented'}
          noStack={!!trait?.doesNotStack}
        />
      </div>
      {light ? (
        <LightPreviewNote kind="creature" />
      ) : (
        <>
          {trait?.text ? (
            <InfoTip
              plain
              placement="top"
              className="dp-preview-trait-tip"
              triggerClassName="dp-preview-trait-text"
              label={`Full innate trait text: ${trait.name ?? candidate.traitName ?? 'trait'}`}
              content={trait.text}
            >
              {renderPickerStatusText(trait.text, 12)}
            </InfoTip>
          ) : (
            <div className="dp-preview-trait-text is-missing">Trait text is not documented in this snapshot.</div>
          )}
          <div className="dp-preview-side">
            {stats
              ? <StatCells preview={preview} showDelta={false} />
              : <span className="dp-preview-note">No documented base stats.</span>}
          </div>
        </>
      )}
    </section>
  );
});

/** Fixed-height preview for generic (trait/spell/relic/card/…) items. */
function GenericPreview({ item, mode, animKind }: { item: PickerItem | null; mode: 'full' | 'light'; animKind: 'relic' | 'spell' | null }) {
  if (!item) {
    return (
      <section className="dp-preview is-empty" aria-label="Preview">
        <p className="dp-preview-note">Hover for a quick look; arrow keys show full text. Click or Enter applies.</p>
      </section>
    );
  }
  const extras = pickerItemExtra(item);
  const desc = extras.descriptionText ?? item.description;
  const light = mode === 'light';
  return (
    <section className={`dp-preview is-generic${light ? ' is-light' : ' is-full'}`} aria-label="Item preview">
      <PreviewWell
        anim={(
          <OneShotAnim
            query={animKind ? ({ category: animKind, id: item.id, name: item.title } as AnimQuery) : { category: 'creature', id: null }}
            playKey={`${animKind ?? 'none'}:${item.id}:${mode}`}
            fallbackRing
            size={PREVIEW_FX_SIZE}
          />
        )}
      >
        <PickerRowIcon item={item} compact={false} />
      </PreviewWell>
      <div className="dp-preview-head">
        <div className="dp-preview-line">
          <strong className="dp-preview-name">{item.title}</strong>
          {extras.costLabel ? <span className="dp-cost">{extras.costLabel}</span> : null}
        </div>
        {(item.badges && item.badges.length > 0) || item.subtitle ? (
          <div className="dp-preview-tags">
            {item.badges?.map((b, i) => (
              <span key={`${b.label}-${i}`} className={`mini-tag mini-${b.tone ?? 'neutral'}`}>{badgeIconFor(b.label)}{b.label}</span>
            ))}
            {item.subtitle ? <span className="dp-preview-tag-text">{item.subtitle}</span> : null}
          </div>
        ) : null}
        {extras.descriptionTitle ? (
          <div className="dp-preview-trait-line">
            <span className="dp-innate">{item.sprite ? 'Innate' : 'Effect'}</span>
            <span className="dp-preview-trait-name">{extras.descriptionTitle}</span>
          </div>
        ) : null}
      </div>
      {light ? (
        <LightPreviewNote kind="generic" />
      ) : (
        <>
          {desc ? (
            <InfoTip
              plain
              placement="top"
              className="dp-preview-trait-tip"
              triggerClassName="dp-preview-trait-text"
              label={`Full ${extras.descriptionTitle ? `${extras.descriptionTitle} ` : ''}text`}
              content={desc}
            >
              {renderPickerStatusText(desc, 12)}
            </InfoTip>
          ) : null}
          {extras.why || item.meta ? (
            <div className="dp-preview-side">
              {extras.why ? (
                <div className="dp-preview-why">
                  <Sparkles size={10} aria-hidden="true" />
                  <span className="dp-preview-tag-text">{extras.why}</span>
                </div>
              ) : <span className="dp-preview-note">{item.meta}</span>}
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Search input with recent-search dropdown (only when search is empty + focused)
// ---------------------------------------------------------------------------

function PickerSearch({
  inputRef, value, onChange, onKeyDown, placeholder, ariaLabel, recentQueries, onPickRecent,
  onFocusChange, onClear,
}: {
  inputRef: React.RefObject<HTMLInputElement | null>;
  value: string;
  onChange: (next: string) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  placeholder: string;
  ariaLabel: string;
  recentQueries: readonly string[];
  onPickRecent: (query: string) => void;
  onFocusChange?: (focused: boolean) => void;
  onClear: () => void;
}) {
  const [focused, setFocused] = useState(false);
  const showRecents = focused && value.trim() === '' && recentQueries.length > 0;
  return (
    <div className="dp-search-wrap">
      <div className="search-field dp-search">
        <Search size={14} aria-hidden="true" />
        <input
          ref={inputRef}
          type="search"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          onFocus={() => { setFocused(true); onFocusChange?.(true); }}
          onBlur={() => { setFocused(false); onFocusChange?.(false); }}
          placeholder={placeholder}
          aria-label={ariaLabel}
          autoComplete="off"
          spellCheck={false}
        />
        {value ? (
          <button
            type="button"
            className="search-clear"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => { onClear(); inputRef.current?.focus(); }}
            aria-label="Clear search"
          >
            <X size={12} aria-hidden="true" />
          </button>
        ) : null}
      </div>
      {showRecents ? (
        <div className="dp-recents" role="listbox" aria-label="Recent searches">
          <span className="dp-recents-label"><Clock size={11} aria-hidden="true" /> Recent searches</span>
          {recentQueries.map((q) => (
            <button
              key={q}
              type="button"
              role="option"
              aria-selected={false}
              className="dp-recent-item"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => { onPickRecent(q); inputRef.current?.focus(); }}
            >
              <Search size={11} aria-hidden="true" /> {q}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Creature picker body (fast indexed path)
// ---------------------------------------------------------------------------

interface CreatureRowProps {
  entry: CreatureSearchEntry;
  query: string;
  kind: 'creature' | 'fusion';
  active: boolean;
  hovered: boolean;
  selected: boolean;
  disabled: boolean;
  usage: CreatureUsageContext;
  slotCreatureId: string | null;
  slotFusionId: string | null;
  slotIndex: number;
  onPick: (entry: CreatureSearchEntry) => void;
  onHover: (index: number | null) => void;
  rowIndex: number;
}

const CreatureRow = React.memo(function CreatureRow({
  entry, query, kind, active, hovered, selected, disabled, usage, slotCreatureId, slotFusionId, slotIndex, onPick, onHover, rowIndex,
}: CreatureRowProps) {
  const primary = usage.primarySlots.get(entry.id) ?? [];
  const fusion = usage.fusionSlots.get(entry.id) ?? [];
  const badges: { label: string; tone: string }[] = [];
  if (kind === 'fusion') {
    if (slotCreatureId && entry.id === slotCreatureId) badges.push({ label: 'Same as primary', tone: 'red' });
    const primOther = primary.filter((n) => n !== slotIndex);
    const fusOther = fusion.filter((n) => n !== slotIndex);
    if (primOther.length) badges.push({ label: `Primary ${primOther.map((n) => pad2(n + 1)).join(', ')}`, tone: 'blue' });
    if (fusOther.length) badges.push({ label: `Fusion ${fusOther.map((n) => pad2(n + 1)).join(', ')}`, tone: 'violet' });
  } else {
    if (primary.length) badges.push({ label: `Slot ${primary.map((n) => pad2(n + 1)).join(', ')}`, tone: 'blue' });
    if (fusion.length) badges.push({ label: `Fusion ${fusion.map((n) => pad2(n + 1)).join(', ')}`, tone: 'violet' });
    if (slotFusionId && entry.id === slotFusionId && slotCreatureId !== entry.id) {
      badges.push({ label: 'Swaps roles', tone: 'gold' });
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
      data-nav-index={rowIndex}
      className={`dp-row dp-crow${active ? ' is-active' : ''}${hovered ? ' is-hover' : ''}${selected ? ' is-selected' : ''}${disabled ? ' is-disabled' : ''}`}
      onMouseMove={() => onHover(rowIndex)}
      onMouseLeave={() => onHover(null)}
      onFocus={() => onHover(null)}
      onClick={() => onPick(entry)}
    >
      <IconWell className="dp-row-icon" src={entry.sprite} alt="" klass={entry.klass} size="sm" />
      <span className="dp-row-text">
        <span className="dp-row-head">
          <span className="dp-row-name">{highlightText(entry.name, query)}</span>
          {badges.map((b) => (
            <span key={b.label} className={`mini-tag mini-${b.tone} dp-badge`}>{b.label}</span>
          ))}
          <span className="dp-crow-trait">
            <span className="dp-innate">Innate</span>
            <span className="dp-row-trait-name">{highlightText(entry.traitName || 'Trait not documented', query)}</span>
            {entry.traitDoesNotStack ? <span className="mini-tag mini-warning">No-stack</span> : null}
          </span>
        </span>
        <span className="dp-row-meta">
          {entry.klass || 'Unknown'} · {familyLine}{entry.realmDepth != null ? ` · RD ${entry.realmDepth}` : ''}
        </span>
      </span>
      <span className={`dp-row-act${selected ? ' is-on' : ''}${disabled ? ' is-disabled' : ''}`} aria-hidden="true">
        {selected ? <Check size={11} /> : null}{actionLabel}
      </span>
      {disabled ? <span className="sr-only">Cannot fuse a creature with itself</span> : null}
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

function FilterOverlay({
  label, count, onClose, onClear, activeChips, children,
}: {
  label: string;
  count: number;
  onClose: () => void;
  onClear: () => void;
  activeChips: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="dp-filter-overlay" role="dialog" aria-label={`${label} filters`}>
      <div className="dp-filter-head">
        <strong>{label} filters{count > 0 ? ` (${count})` : ''}</strong>
        <span className="dp-filter-head-actions">
          <button type="button" className="link-btn dp-reset" onClick={onClear}>Clear</button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>Done</button>
        </span>
      </div>
      <div className="dp-active-chips" aria-label="Active filters">
        {activeChips}
      </div>
      <div className="dp-filter-body">{children}</div>
    </div>
  );
}

function CreaturePickerBody({
  view, request, build, index, creatureIndex, onSelect, onClear, onUseNext, onPreviewChange,
}: {
  view: PickerView;
  request: PickerRequest;
  build: Build;
  index: DataIndexes;
  creatureIndex: CreatureSearchIndex;
  onSelect: (id: string) => void;
  onClear: () => void;
  onUseNext?: (id: string) => void;
  onPreviewChange: (entry: CreatureSearchEntry | null, mode: 'full' | 'light') => void;
}) {
  const kind = view.creatureKind ?? 'creature';
  const slotIndex = request.slotIndex;
  const slot = build.party[slotIndex];
  const initialMemory = useMemo<CreaturePickerMemory>(
    () => loadCreaturePickerMemory(build.id, kind),
    [build.id, kind],
  );
  const [query, setQuery] = useState(initialMemory.query);
  const [filters, setFilters] = useState<CreatureFilterState>(() => ({ ...DEFAULT_CREATURE_FILTERS, ...initialMemory.filters, query: initialMemory.query }));
  const [sortId, setSortId] = useState<CreatureSortId>(initialMemory.sortId);
  const [recentQueries, setRecentQueries] = useState<string[]>(initialMemory.recentQueries);
  const [recentOnly, setRecentOnly] = useState(false);
  const [recents, setRecents] = useState<string[]>(() => readPickerRecents(view.recentKey));
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [cursor, setCursor] = useState(0);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [scrollToCursor, setScrollToCursor] = useState(0);
  const [limit, setLimit] = useState(QUERY_PAGE);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const hoverRaf = useRef<number | null>(null);
  const pendingHover = useRef<number | null | undefined>(undefined);
  const memoryRef = useRef<CreaturePickerMemory>({ ...initialMemory, query, filters: { ...filters, query }, sortId, recentQueries });
  memoryRef.current = { query, filters: { ...filters, query }, sortId, recentQueries };

  const deferredQuery = useDeferredValue(query);
  useEffect(() => {
    if (deferredQuery !== query) return;
    if (filters.query === query) return;
    setFilters((prev) => ({ ...prev, query }));
  }, [query, deferredQuery, filters.query]);

  const filtersWithQuery = useMemo<CreatureFilterState>(() => ({ ...filters, query: deferredQuery }), [filters, deferredQuery]);
  const usage = useMemo(() => buildCreatureUsageContext(build, slotIndex), [build, slotIndex]);
  const recentSet = useMemo(() => new Set(recents), [recents]);
  const results = useMemo(
    () => queryCreatureEntries(creatureIndex, filtersWithQuery, usage, sortId, recentOnly ? recentSet : undefined),
    [creatureIndex, filtersWithQuery, usage, sortId, recentOnly, recentSet],
  );
  // The Filters count excludes the search query: a prefilled query with its × clear is the only query indicator.
  const activeFilterCount = Math.max(0, countActiveCreatureFilters(filtersWithQuery, recentOnly) - (filtersWithQuery.query.trim() ? 1 : 0));

  // Persist the creature query + filters + sort for this build (session + reloads).
  useEffect(() => {
    const timer = window.setTimeout(() => {
      saveCreaturePickerMemory(build.id, kind, memoryRef.current);
    }, 120);
    return () => window.clearTimeout(timer);
  }, [build.id, kind, query, filters, sortId, recentQueries]);
  // Flush the latest memory when the picker unmounts (applying closes it immediately).
  useEffect(() => () => {
    saveCreaturePickerMemory(build.id, kind, memoryRef.current);
  }, [build.id, kind]);

  useEffect(() => {
    setCursor(0);
    setHoverIndex(null);
    setLimit(QUERY_PAGE);
  }, [results]);

  useEffect(() => {
    const t = window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 20);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => () => {
    if (hoverRaf.current != null) window.cancelAnimationFrame(hoverRaf.current);
  }, []);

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
    if (key === 'query') setQuery(String(value));
    setCursor(0);
  }, []);

  const queueHover = useCallback((idx: number | null) => {
    pendingHover.current = idx ?? null;
    if (hoverRaf.current != null) return;
    hoverRaf.current = window.requestAnimationFrame(() => {
      hoverRaf.current = null;
      const next = pendingHover.current ?? null;
      pendingHover.current = undefined;
      setHoverIndex((prev) => (prev === next ? prev : next));
    });
  }, []);

  const clearFilters = () => {
    setFilters((prev) => ({ ...DEFAULT_CREATURE_FILTERS, query: prev.query }));
    setSortId('auto');
    setRecentOnly(false);
    setCursor(0);
  };

  const resetAll = () => {
    clearFilters();
    setQuery('');
    inputRef.current?.focus();
  };

  const disabledEntry = (entry: CreatureSearchEntry): boolean => (
    kind === 'fusion' && !!slot?.creatureId && entry.id === slot.creatureId
  );

  const rememberQuery = useCallback(() => {
    const q = query.trim();
    if (!q) return;
    const next = rememberSearchQuery(q, recentQueries);
    memoryRef.current = { ...memoryRef.current, query, filters: { ...filters, query }, sortId, recentQueries: next };
    saveCreaturePickerMemory(build.id, kind, memoryRef.current);
    setRecentQueries(next);
  }, [build.id, filters, kind, query, recentQueries, sortId]);

  const choose = useCallback((entry: CreatureSearchEntry) => {
    if (kind === 'fusion' && slot?.creatureId === entry.id) return;
    if (view.recentKey) setRecents(rememberPickerRecent(view.recentKey, entry.id));
    rememberQuery();
    onSelect(entry.id);
  }, [kind, onSelect, rememberQuery, slot?.creatureId, view.recentKey]);

  const activeIndex = results.length > 0 ? Math.max(0, Math.min(cursor, results.length - 1)) : -1;
  const activeEntry = activeIndex >= 0 ? results[activeIndex] : null;
  const hoveredEntry = hoverIndex != null && hoverIndex >= 0 && hoverIndex < results.length ? results[hoverIndex] : null;
  const previewEntry = hoveredEntry ?? activeEntry;
  const previewMode: 'full' | 'light' = hoveredEntry && hoverIndex !== activeIndex ? 'light' : 'full';

  useEffect(() => {
    onPreviewChange(previewEntry ?? null, previewMode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewEntry?.id, previewMode, onPreviewChange]);

  // Keep the keyboard-selected row visible in the list.
  useEffect(() => {
    if (!scrollToCursor) return;
    const list = listRef.current;
    const row = list?.querySelector<HTMLElement>(`[data-nav-index="${activeIndex}"]`);
    if (row && typeof row.scrollIntoView === 'function') row.scrollIntoView({ block: 'nearest' });
  }, [scrollToCursor, activeIndex]);

  const visible = results.slice(0, limit);
  const hasMore = visible.length < results.length;

  const moveCursor = (next: number) => {
    setCursor(Math.max(0, Math.min(results.length - 1, next)));
    setHoverIndex(null);
    setScrollToCursor((n) => n + 1);
  };

  const onSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveCursor(activeIndex + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveCursor(activeIndex - 1);
    } else if (e.key === 'Home' && !query) {
      e.preventDefault();
      moveCursor(0);
    } else if (e.key === 'End' && !query) {
      e.preventDefault();
      moveCursor(results.length - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (activeEntry && !disabledEntry(activeEntry)) choose(activeEntry);
    } else if (e.key === 'Escape') {
      if (query) {
        e.preventDefault();
        setFilter('query', '');
      } else if (filtersOpen) {
        e.preventDefault();
        setFiltersOpen(false);
      }
    }
  };

  const classOptions = useMemo(() => [
    { value: 'all', label: 'Any class' },
    ...creatureIndex.classes.map((k) => ({ value: k, label: k })),
  ], [creatureIndex]);
  const familyOptions = useMemo(() => [
    { value: 'all', label: 'Any family' },
    ...creatureIndex.families.map((f) => ({ value: f, label: f })),
  ], [creatureIndex]);
  const raceOptions = useMemo(() => [
    { value: 'all', label: 'Any race' },
    ...creatureIndex.races.map((r) => ({ value: r, label: r })),
  ], [creatureIndex]);
  const themeOptions = useMemo(() => [
    { value: 'all', label: 'Any theme' },
    ...CREATURE_THEMES.map((t) => ({ value: t.id, label: t.label })),
  ], []);
  const sourceOptions = useMemo(() => [
    { value: 'all', label: 'Any source' },
    ...(creatureIndex.sources.length > 0 ? creatureIndex.sources : CREATURE_SOURCE_OPTIONS).map((s) => ({ value: s.id, label: s.label })),
  ], [creatureIndex]);
  const usageOptions = useMemo(() => creatureUsageOptions(kind).map((u) => ({ value: u.value, label: u.label })), [kind]);

  const inPartyCount = useMemo(() => {
    let n = 0;
    for (const e of creatureIndex.entries) if (usage.inPartyIds.has(e.id)) n += 1;
    return n;
  }, [creatureIndex, usage]);
  const totalIndexed = creatureIndex.entries.length;
  const selectedId = view.selectedId;

  const chips: ReactNode[] = [];
  if (filters.klass !== 'all') chips.push(
    <button key="klass" type="button" className="dp-achip" onClick={() => setFilter('klass', 'all')}>Class: {filters.klass} <X size={10} aria-hidden="true" /></button>,
  );
  if (filters.family !== 'all') chips.push(
    <button key="family" type="button" className="dp-achip" onClick={() => setFilter('family', 'all')}>Family: {filters.family} <X size={10} aria-hidden="true" /></button>,
  );
  if (filters.race !== 'all') chips.push(
    <button key="race" type="button" className="dp-achip" onClick={() => setFilter('race', 'all')}>Race: {filters.race} <X size={10} aria-hidden="true" /></button>,
  );
  if (filters.theme !== 'all') chips.push(
    <button key="theme" type="button" className="dp-achip" onClick={() => setFilter('theme', 'all')}>Theme: {CREATURE_THEMES.find((t) => t.id === filters.theme)?.label ?? filters.theme} <X size={10} aria-hidden="true" /></button>,
  );
  if (filters.source !== 'all') chips.push(
    <button key="source" type="button" className="dp-achip" onClick={() => setFilter('source', 'all')}>Source: {sourceOptions.find((s) => s.value === filters.source)?.label ?? filters.source} <X size={10} aria-hidden="true" /></button>,
  );
  if (filters.usage !== 'all') chips.push(
    <button key="usage" type="button" className="dp-achip" onClick={() => setFilter('usage', 'all')}>Usage: {usageOptions.find((u) => u.value === filters.usage)?.label ?? filters.usage} <X size={10} aria-hidden="true" /></button>,
  );
  (['minTotal', 'minHp', 'minAttack', 'minSpeed'] as const).forEach((key) => {
    if (filters[key]) chips.push(
      <button key={key} type="button" className="dp-achip" onClick={() => setFilter(key, '')}>
        {key === 'minTotal' ? 'Total' : key === 'minHp' ? 'HP' : key === 'minAttack' ? 'ATK' : 'SPD'} ≥ {filters[key]} <X size={10} aria-hidden="true" />
      </button>,
    );
  });
  if (recentOnly) chips.push(
    <button key="recent" type="button" className="dp-achip" onClick={() => setRecentOnly(false)}>Recent picks <X size={10} aria-hidden="true" /></button>,
  );

  return (
    <>
      <div className="dp-controls">
        <PickerSearch
          inputRef={inputRef}
          value={query}
          onChange={(next) => { setQuery(next); setFilter('query', next); }}
          onKeyDown={onSearchKeyDown}
          placeholder={view.placeholder || 'Search creatures, traits, classes, families…'}
          ariaLabel="Search creatures"
          recentQueries={recentQueries}
          onPickRecent={(q) => { setQuery(q); setFilter('query', q); }}
          onClear={() => { setQuery(''); setFilter('query', ''); inputRef.current?.focus(); }}
        />
        <div className="dp-toolrow">
          <button
            type="button"
            className={`dp-filters-btn${filtersOpen ? ' is-active' : ''}${activeFilterCount > 0 ? ' has-filters' : ''}`}
            aria-expanded={filtersOpen}
            aria-label={`Filters${activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}`}
            onClick={() => setFiltersOpen((v) => !v)}
          >
            <SlidersHorizontal size={12} aria-hidden="true" /> Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
          </button>
          <span className="dp-count" aria-live="polite">
            <strong>{formatNumber(results.length)}</strong> {results.length === 1 ? 'match' : 'matches'}
          </span>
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
        </div>
      </div>

      <div className="dp-body">
        <div className="dp-list" ref={listRef} role="listbox" aria-label="Creature candidates" onMouseLeave={() => queueHover(null)}>
          {results.length === 0 ? (
            <div className="dp-empty">
              <strong>No creatures match these filters.</strong>
              <span>Try a different search or clear the active filters.</span>
              {activeFilterCount > 0 || query ? (
                <button type="button" className="btn btn-secondary btn-sm" onClick={resetAll}>Clear search &amp; filters</button>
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
                hovered={idx === hoverIndex}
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

        {filtersOpen ? (
          <FilterOverlay
            label="Creature"
            count={activeFilterCount}
            onClose={() => setFiltersOpen(false)}
            onClear={clearFilters}
            activeChips={chips.length > 0 ? chips : <span className="dp-achip is-empty">No active filters</span>}
          >
            <div className="dp-quick-row" role="group" aria-label="Quick filters">
              <button
                type="button"
                className={`chip dp-chip${recentOnly ? ' is-active' : ''}`}
                aria-pressed={recentOnly}
                disabled={recents.length === 0 && !recentOnly}
                onClick={() => setRecentOnly((v) => !v)}
              >
                Recent picks <span className="chip-count">{recents.length}</span>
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
            </div>
            <div className="dp-filters">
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
            {creatureQueryTerms(deferredQuery).length > 0 ? (
              <span className="dp-relevance" data-relevance="auto">
                <Sparkles size={11} aria-hidden="true" /> Relevance breaks ties while searching
              </span>
            ) : null}
          </FilterOverlay>
        ) : null}
      </div>

      <div className="dp-foot">
        <span className="dp-hint">↑↓ move · Enter choose · Esc close</span>
        <span className="dp-foot-actions">
          {view.selectedId ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={onClear}>Clear selection</button>
          ) : null}
          <button
            type="button"
            className="btn btn-secondary btn-sm dp-use-next"
            disabled={!activeEntry || disabledEntry(activeEntry)}
            onClick={() => {
              if (activeEntry && onUseNext) {
                if (view.recentKey) setRecents(rememberPickerRecent(view.recentKey, activeEntry.id));
                rememberQuery();
                onUseNext(activeEntry.id);
              }
            }}
          >
            {kind === 'fusion' ? 'Fuse & next' : 'Use & next'}
          </button>
        </span>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Generic picker (traits, spells, artifact mods, gem props, nether, relic, card)
// ---------------------------------------------------------------------------

interface PreparedGeneric {
  it: PickerItem;
  hay: string;
}

function GenericRow({
  item, query, selected, active, hovered, why, recommended, onPick, onHover, rowIndex,
}: {
  item: PickerItem;
  query: string;
  selected: boolean;
  active: boolean;
  hovered: boolean;
  why?: string;
  recommended?: boolean;
  onPick: (item: PickerItem) => void;
  onHover: (idx: number | null) => void;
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
      data-nav-index={rowIndex}
      className={`dp-row dp-grow${active ? ' is-active' : ''}${hovered ? ' is-hover' : ''}${selected ? ' is-selected' : ''}${recommended ? ' is-recommended' : ''}`}
      onMouseMove={() => onHover(rowIndex)}
      onMouseLeave={() => onHover(null)}
      onFocus={() => onHover(null)}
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
          <span className="dp-grow-desc">
            {descTitle ? <span className="dp-innate">{item.sprite ? 'Innate' : 'Effect'}</span> : null}
            {descTitle ? <span className="dp-row-trait-name">{highlightText(descTitle, query)}</span> : null}
            {descText ? <span className="dp-grow-desc-text">{renderRichText(descText, query)}</span> : null}
          </span>
        ) : null}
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
  view, requestKind, buildId, onSelect, onClear, onUseNext, onPreviewChange,
}: {
  view: PickerView;
  requestKind: PickerRequest['kind'];
  buildId: string;
  onSelect: (id: string) => void;
  onClear: () => void;
  onUseNext?: (id: string) => void;
  onPreviewChange: (item: PickerItem | null, mode: 'full' | 'light', animKind: 'relic' | 'spell' | null) => void;
}) {
  const { items } = view;
  const animKind: 'relic' | 'spell' | null = requestKind === 'teamRelic' ? 'relic'
    : (requestKind === 'artifactSpell' || requestKind === 'gemSpell' || requestKind === 'netherSpell') ? 'spell'
      : null;
  const memoryKey = `siralim.atlas.picker.generic.v1.${buildId}.${requestKind}`;
  const [query, setQuery] = useState(() => {
    try { return typeof window !== 'undefined' ? window.localStorage.getItem(memoryKey) ?? '' : ''; } catch { return ''; }
  });
  useEffect(() => {
    const timer = window.setTimeout(() => { try { if (typeof window !== 'undefined') window.localStorage.setItem(memoryKey, query); } catch { /* ignore */ } }, 120);
    return () => window.clearTimeout(timer);
  }, [memoryKey, query]);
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
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [recents, setRecents] = useState<string[]>(() => readPickerRecents(view.recentKey));
  const [cursor, setCursor] = useState(0);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [scrollToCursor, setScrollToCursor] = useState(0);
  const [limit, setLimit] = useState(QUERY_PAGE);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const hoverRaf = useRef<number | null>(null);
  const pendingHover = useRef<number | null | undefined>(undefined);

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

  const pinnedRows = useMemo(() => {
    if (recommendedItems.length === 0 || recommendedView || recentView) return [] as PickerItem[];
    const maxPinned = Math.max(3, Math.min(5, view.recommended?.max ?? 4));
    const allowed = new Set(quickFiltered.map((p) => p.it.id));
    const pinned = recommendedItems.filter((it) => allowed.has(it.id)).slice(0, maxPinned);
    return pinned;
  }, [recommendedItems, recommendedView, recentView, quickFiltered, view.recommended?.max]);
  const pinnedIds = useMemo(() => new Set(pinnedRows.map((it) => it.id)), [pinnedRows]);

  const mainSorted = useMemo(() => {
    const rows = pinnedRows.length > 0 ? quickFiltered.filter((p) => !pinnedIds.has(p.it.id)) : quickFiltered;
    if (searching) {
      return sortPickerItems(rows.map((p) => p.it), sortId, view.sortOptions, { query: deferredQuery });
    }
    const list = rows.map((p) => p.it);
    if (sortId === '__relevance__') return sortPickerItems(list, 'name-asc', view.sortOptions);
    return sortPickerItems(list, sortId, view.sortOptions);
  }, [quickFiltered, pinnedRows, pinnedIds, searching, deferredQuery, sortId, view.sortOptions]);

  const navigable = useMemo(() => (pinnedRows.length > 0 ? [...pinnedRows, ...mainSorted] : mainSorted), [pinnedRows, mainSorted]);

  useEffect(() => {
    setCursor(0);
    setHoverIndex(null);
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

  const queueHover = useCallback((idx: number | null) => {
    pendingHover.current = idx ?? null;
    if (hoverRaf.current != null) return;
    hoverRaf.current = window.requestAnimationFrame(() => {
      hoverRaf.current = null;
      const next = pendingHover.current ?? null;
      pendingHover.current = undefined;
      setHoverIndex((prev) => (prev === next ? prev : next));
    });
  }, []);

  const activeIndex = navigable.length > 0 ? Math.max(0, Math.min(cursor, navigable.length - 1)) : -1;
  const activeItem = activeIndex >= 0 ? navigable[activeIndex] : null;
  const hoveredItem = hoverIndex != null && hoverIndex >= 0 && hoverIndex < navigable.length ? navigable[hoverIndex] : null;
  const previewItem = hoveredItem ?? activeItem;
  const previewMode: 'full' | 'light' = hoveredItem && hoverIndex !== activeIndex ? 'light' : 'full';

  useEffect(() => {
    onPreviewChange(previewItem ?? null, previewMode, animKind);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewItem?.id, previewMode, animKind, onPreviewChange]);

  useEffect(() => {
    if (!scrollToCursor) return;
    const list = listRef.current;
    const row = list?.querySelector<HTMLElement>(`[data-nav-index="${activeIndex}"]`);
    if (row && typeof row.scrollIntoView === 'function') row.scrollIntoView({ block: 'nearest' });
  }, [scrollToCursor, activeIndex]);

  const choose = useCallback((item: PickerItem) => {
    if (view.recentKey) setRecents(rememberPickerRecent(view.recentKey, item.id));
    onSelect(item.id);
  }, [onSelect, view.recentKey]);

  const toggleQuick = (id: string) => {
    if (multiQuick) setQuickIds((prev) => (prev.includes(id) ? prev.filter((v) => v !== id) : [...prev, id]));
    else setQuickIds((prev) => (prev.includes(id) ? [] : [id]));
  };

  const filterCount = quickIds.length
    + (view.selectFilters ?? []).filter((sf) => (selectValues[sf.id] ?? sf.options[0]?.value) !== sf.options[0]?.value).length
    + (view.facets ?? []).reduce((n, g) => n + (facetSelection[g.id] ?? []).length, 0)
    + (showHidden ? 1 : 0);

  const clearFilters = () => {
    setQuickIds([]);
    const defaults: Record<string, string> = {};
    for (const sf of view.selectFilters ?? []) defaults[sf.id] = sf.options[0]?.value ?? '__all__';
    setSelectValues(defaults);
    setFacetSelection(pickerFacetSelectionOf(view.facets));
    setShowHidden(false);
    setCursor(0);
  };

  const moveCursor = (next: number) => {
    setCursor(Math.max(0, Math.min(navigable.length - 1, next)));
    setHoverIndex(null);
    setScrollToCursor((n) => n + 1);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveCursor(activeIndex + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveCursor(activeIndex - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (activeItem) choose(activeItem);
    } else if (e.key === 'Escape' && query) {
      e.preventDefault();
      setQuery('');
    }
  };

  const sortChoices = view.sortOptions && view.sortOptions.length > 0
    ? view.sortOptions
    : [{ id: 'name-asc', label: 'Name A–Z' }];
  const effectiveSort = sortChoices.some((o) => o.id === sortId) ? sortId : sortChoices[0].id;
  const visibleMain = mainSorted.slice(0, limit);
  const totalResults = navigable.length;
  const hasMore = visibleMain.length < mainSorted.length;
  const pinnedCount = pinnedRows.length;
  const showQuickRow = quickFilters.length > 0 || (!!view.recentKey && recents.length > 0);
  const activeChips: ReactNode[] = [];
  if (showQuickRow) {
    for (const qid of quickIds) {
      const qf = quickFilters.find((f) => f.id === qid);
      const label = qid === PICKER_RECENT ? 'Recent picks' : qid === PICKER_RECOMMENDED ? 'Recommended' : qf?.label ?? qid;
      activeChips.push(
        <button key={`q-${qid}`} type="button" className="dp-achip" onClick={() => toggleQuick(qid)}>{label} <X size={10} aria-hidden="true" /></button>,
      );
    }
  }
  for (const sf of view.selectFilters ?? []) {
    const value = selectValues[sf.id] ?? sf.options[0]?.value;
    if (value === sf.options[0]?.value) continue;
    const opt = sf.options.find((o) => o.value === value);
    activeChips.push(
      <button key={`s-${sf.id}`} type="button" className="dp-achip" onClick={() => setSelectValues((prev) => ({ ...prev, [sf.id]: sf.options[0]?.value ?? '__all__' }))}>
        {sf.label}: {opt?.label ?? value} <X size={10} aria-hidden="true" />
      </button>,
    );
  }
  for (const fg of view.facets ?? []) {
    for (const optId of facetSelection[fg.id] ?? []) {
      const opt = fg.options.find((o) => o.id === optId);
      activeChips.push(
        <button
          key={`f-${fg.id}-${optId}`}
          type="button"
          className="dp-achip"
          onClick={() => setFacetSelection((prev) => ({ ...prev, [fg.id]: (prev[fg.id] ?? []).filter((v) => v !== optId) }))}
        >
          {fg.label}: {opt?.label ?? optId} <X size={10} aria-hidden="true" />
        </button>,
      );
    }
  }
  if (showHidden) activeChips.push(
    <button key="hidden" type="button" className="dp-achip" onClick={() => setShowHidden(false)}>Show hidden <X size={10} aria-hidden="true" /></button>,
  );

  return (
    <>
      <div className="dp-controls">
        <PickerSearch
          inputRef={inputRef}
          value={query}
          onChange={setQuery}
          onKeyDown={onKeyDown}
          placeholder={view.placeholder || 'Search…'}
          ariaLabel={view.placeholder || 'Search'}
          recentQueries={[]}
          onPickRecent={() => {}}
          onClear={() => { setQuery(''); inputRef.current?.focus(); }}
        />
        <div className="dp-toolrow">
          <button
            type="button"
            className={`dp-filters-btn${filtersOpen ? ' is-active' : ''}${filterCount > 0 ? ' has-filters' : ''}`}
            aria-expanded={filtersOpen}
            aria-label={`Filters${filterCount > 0 ? ` (${filterCount})` : ''}`}
            onClick={() => setFiltersOpen((v) => !v)}
          >
            <SlidersHorizontal size={12} aria-hidden="true" /> Filters{filterCount > 0 ? ` (${filterCount})` : ''}
          </button>
          <span className="dp-count" aria-live="polite">
            <strong>{formatNumber(totalResults)}</strong> {totalResults === 1 ? 'match' : 'matches'}
          </span>
          <label className="dp-sort">
            <span className="dp-filter-label">Sort</span>
            <select className="select select-sm" value={effectiveSort} aria-label="Sort results" onChange={(e) => setSortId(e.target.value)}>
              {sortChoices.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
          </label>
        </div>
      </div>

      <div className="dp-body">
        <div className="dp-list" ref={listRef} role="listbox" aria-label={view.title || 'Choices'} onMouseLeave={() => queueHover(null)}>
          {pinnedRows.length > 0 ? (
            <div className="dp-pinned">
              <div className="dp-pinned-head">
                <span className="dp-pinned-title"><Sparkles size={11} aria-hidden="true" /> {view.recommended?.title ?? 'Recommended for this slot'}</span>
                {view.recommended?.heuristic ? <span className="mini-tag mini-violet">Heuristic</span> : null}
                <span className="dp-pinned-count">{pinnedRows.length} pinned</span>
              </div>
              {pinnedRows.map((it, i) => (
                <GenericRow
                  key={`pin-${it.id}`}
                  item={it}
                  query={deferredQuery}
                  selected={view.selectedId === it.id}
                  active={i === activeIndex}
                  hovered={i === hoverIndex}
                  why={recommendedReasons?.[it.id] ?? pickerItemExtra(it).why}
                  recommended
                  onPick={choose}
                  onHover={queueHover}
                  rowIndex={i}
                />
              ))}
            </div>
          ) : null}

          {totalResults === 0 ? (
            <div className="dp-empty">
              <strong>Nothing matches that search.</strong>
              <span>{filterCount > 0 || query ? 'Try a different search or clear the active filters.' : 'No items are available for this field.'}</span>
              {filterCount > 0 || query ? (
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => { clearFilters(); setQuery(''); }}>
                  Clear search &amp; filters
                </button>
              ) : null}
            </div>
          ) : (
            visibleMain.map((it, i) => {
              const idx = pinnedCount + i;
              return (
                <GenericRow
                  key={it.id}
                  item={it}
                  query={deferredQuery}
                  selected={view.selectedId === it.id}
                  active={idx === activeIndex}
                  hovered={idx === hoverIndex}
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
              <span>Showing {formatNumber(pinnedCount + visibleMain.length)} of {formatNumber(totalResults)}</span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setLimit((l) => Math.min(mainSorted.length, l + QUERY_PAGE))}>
                Show {Math.min(QUERY_PAGE, mainSorted.length - visibleMain.length)} more
              </button>
            </div>
          ) : null}
        </div>

        {filtersOpen ? (
          <FilterOverlay
            label="Picker"
            count={filterCount}
            onClose={() => setFiltersOpen(false)}
            onClear={clearFilters}
            activeChips={activeChips.length > 0 ? activeChips : <span className="dp-achip is-empty">No active filters</span>}
          >
            {showQuickRow ? (
              <div className="dp-quick-row" role="group" aria-label="Quick filters">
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
                      onClick={() => toggleQuick(qf.id)}
                    >
                      {qf.label} <span className="chip-count">{quickCounts[qf.id] ?? 0}</span>
                      {qf.title && qf.title !== qf.label ? <span className="sr-only">: {qf.title}</span> : null}
                    </button>
                  );
                })}
                {view.recentKey && recents.length > 0 && !quickFilters.some((f) => f.id === PICKER_RECENT) ? (
                  <button type="button" className={`chip dp-chip${quickIds.includes(PICKER_RECENT) ? ' is-active' : ''}`} aria-pressed={quickIds.includes(PICKER_RECENT)} onClick={() => toggleQuick(PICKER_RECENT)}>
                    Recent picks <span className="chip-count">{recents.filter((id) => base.some((p) => p.it.id === id)).length}</span>
                  </button>
                ) : null}
              </div>
            ) : null}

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

            {view.facets && view.facets.length > 0 ? (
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

            {view.defaultHidden ? (
              <label className="dp-check">
                <input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} />
                <span>Show {view.defaultHidden.label}</span>
              </label>
            ) : null}

            {searching ? (
              <span className="dp-relevance" data-relevance="auto">
                <Sparkles size={11} aria-hidden="true" /> Relevance breaks ties while searching
              </span>
            ) : null}
          </FilterOverlay>
        ) : null}
      </div>

      <div className="dp-foot">
        <span className="dp-hint">↑↓ move · Enter choose · Esc close</span>
        <span className="dp-foot-actions">
          {view.selectedId ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={onClear}>Clear selection</button>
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
  const [previewMode, setPreviewMode] = useState<'full' | 'light'>('full');
  const [activeItem, setActiveItem] = useState<PickerItem | null>(null);
  const [genericMode, setGenericMode] = useState<'full' | 'light'>('full');
  const [genericAnimKind, setGenericAnimKind] = useState<'relic' | 'spell' | null>(null);
  const handleCreaturePreview = useCallback((entry: CreatureSearchEntry | null, mode: 'full' | 'light') => {
    setActiveEntry(entry);
    setPreviewMode(mode);
  }, []);
  const handleGenericPreview = useCallback((item: PickerItem | null, mode: 'full' | 'light', anim: 'relic' | 'spell' | null) => {
    setActiveItem(item);
    setGenericMode(mode);
    setGenericAnimKind(anim);
  }, []);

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
        <button type="button" className="icon-btn dp-close" onClick={onClose} aria-label="Close picker">
          <X size={16} aria-hidden="true" />
        </button>
      </header>
      {banner ? <div className="dp-banner">{banner}</div> : null}
      <div className="dp-preview-wrap" aria-live="polite">
        {kind && slot ? (
          <CreaturePreview
            kind={kind}
            candidate={activeEntry}
            mode={previewMode}
            slot={slot}
            build={build}
            data={data}
            index={index}
            slotIndex={request.slotIndex}
          />
        ) : (
          <GenericPreview item={activeItem} mode={genericMode} animKind={genericAnimKind} />
        )}
      </div>
      {kind && slot ? (
        <CreaturePickerBody
          key={kind}
          view={view}
          request={request}
          build={build}
          index={index}
          creatureIndex={creatureIndex}
          onSelect={onSelect}
          onClear={onClear}
          onUseNext={onUseNext}
          onPreviewChange={handleCreaturePreview}
        />
      ) : (
        <GenericPickerBody
          key={request.kind}
          view={view}
          requestKind={request.kind}
          buildId={build.id}
          onSelect={onSelect}
          onClear={onClear}
          onUseNext={onUseNext}
          onPreviewChange={handleGenericPreview}
        />
      )}
    </div>
  );
}

import React, { useCallback, useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  AlertTriangle, Check, ChevronLeft, Clock, Search, SlidersHorizontal, Sparkles, X,
} from 'lucide-react';
import type { AppData, Build, DataIndexes, PickerItem, PartySlot, SourceClaim } from '../../lib/types';
import type { SourceEntry } from '../../lib/sourceLabels';
import type { PickerQuickFilter } from '../../lib/pickerUtils';
import { fusionPreview } from '../../lib/fusionPlan';
import type { FusionPreview } from '../../lib/fusionPlan';
import { formatNumber } from '../../lib/format';
import { highlightText } from '../../lib/searchText';
import {
  CREATURE_SORT_OPTIONS, CREATURE_SOURCE_OPTIONS, CREATURE_THEMES, DEFAULT_CREATURE_FILTERS,
  PICKER_RECOMMENDED, PICKER_RECENT, applyPickerQuickFilters, countActiveCreatureFilters, creatureQueryTerms,
  creatureUsageOptions, normalizeCreatureSortId, pickerFacetCounts, pickerFacetMatches, pickerFacetSelectionOf,
  pickerItemExtra, readPickerRecents, rememberPickerRecent, sortPickerItems,
  queryCreatureEntries,
  type CreatureFilterState, type CreatureSearchEntry, type CreatureSearchIndex, type CreatureSortId, type CreatureUsageContext,
} from '../../lib/pickerUtils';
import { Chip, IconWell } from '../../components/obsidian';
import {
  HOVER_BRIDGE_RETRY_MS, HOVER_LEAVE_GRACE_MS, InfoTip, isPointNearTipCluster, type TipPoint,
} from '../../components/InfoTip';
import { SourcesBlock } from '../../components/SourceCard';
import { SourceChip } from './Card';
import { buildCreatureUsageContext, relicRankEffectsOf } from './pickerConfig';
import type { PickerView } from './pickerConfig';
import {
  PickerGameIcon, PickerRowIcon, badgeIconFor, itemMatchesTerms, pickerItemHaystack,
  renderPickerStatusText, renderRichText, tokenizeQuery,
} from './pickerRowBits';
import type { PickerRequest } from './types';
import { pickerContextTitle, pickerKickerLabel } from './workbenchHelpers';
import {
  loadCreaturePickerMemory, rememberSearchQuery, saveCreaturePickerMemory, type CreaturePickerMemory,
} from './pickerMemory';
import { GlossaryText } from './glossary';
import { PickerPeek, RelicRankList } from './PickerPeek';
import {
  ContextMenu, menuItem, menuSeparator, useContextMenu, type ContextMenuEntry,
} from '../../components/ContextMenu';
import { matchPickerKey, pickerNavTarget } from '../../lib/pickerKeys';
import { getTopmostModalDialog, hasOpenMenu, isEscapeKeyEvent } from '../../lib/hotkeys';
import { useKeywordSearch } from '../search/KeywordSearchContext';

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

/** Scroll the active row into view inside the picker panel (never scrolls the page behind it). */
function scrollRowInRoot(root: HTMLElement | null, row: HTMLElement | null): void {
  if (!root || !row) return;
  const rootRect = root.getBoundingClientRect();
  const rowRect = row.getBoundingClientRect();
  if (rowRect.height === 0) return;
  const stickyTop = root.querySelector<HTMLElement>('.dp-head')?.getBoundingClientRect().height ?? 0;
  const padTop = Math.max(8, stickyTop + 6);
  const padBottom = 8;
  if (rowRect.top < rootRect.top + padTop) {
    root.scrollTop -= (rootRect.top + padTop - rowRect.top);
  } else if (rowRect.bottom > rootRect.bottom - padBottom) {
    root.scrollTop += (rowRect.bottom - (rootRect.bottom - padBottom));
  }
}

/**
 * True when a keyboard event comes from a control that owns its own arrow/Enter keys.
 * The picker search input is the exception: it keeps focus and drives the list cursor
 * (aria-activedescendant), while selects, textareas and the numeric filter inputs keep
 * their native key handling.
 */
function ownsArrowKeys(target: EventTarget | null, searchInput: HTMLInputElement | null = null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (searchInput && target === searchInput) return false;
  if (target.tagName === 'SELECT' || target.tagName === 'TEXTAREA' || target.tagName === 'INPUT') return true;
  return target.isContentEditable;
}

interface PickerRowMenuParams {
  count: number;
  activeIndex: number;
  isDisabled: (index: number) => boolean;
  hasSelection: boolean;
  onUse: (index: number) => void;
  onUseNext?: (index: number) => void;
  onClear: () => void;
}

/**
 * Picker-row context menu (mouse right-click, Shift+F10 / ContextMenu key on the focused
 * search/row, touch long-press ~500 ms). Mouse click still previews only.
 */
function usePickerRowMenu(params: PickerRowMenuParams) {
  const menu = useContextMenu();
  const openAt = menu.openAt;
  const ref = useRef(params);
  ref.current = params;
  const lastOpenRef = useRef(0);
  const lpRef = useRef<{ timer: number; onMove: (e: PointerEvent) => void; onUp: () => void } | null>(null);

  const cancelLongPress = useCallback(() => {
    const lp = lpRef.current;
    if (!lp) return;
    window.clearTimeout(lp.timer);
    window.removeEventListener('pointermove', lp.onMove, true);
    window.removeEventListener('pointerup', lp.onUp, true);
    window.removeEventListener('pointercancel', lp.onUp, true);
    lpRef.current = null;
  }, []);
  useEffect(() => () => cancelLongPress(), [cancelLongPress]);

  const openRow = useCallback((index: number, x: number, y: number, restoreFocus: HTMLElement | null) => {
    const cur = ref.current;
    if (index < 0 || index >= cur.count || cur.isDisabled(index)) return;
    const now = Date.now();
    if (now - lastOpenRef.current < 80) return;
    lastOpenRef.current = now;
    const items: ContextMenuEntry[] = [
      menuItem('use', 'Use', () => ref.current.onUse(index)),
    ];
    if (cur.onUseNext) items.push(menuItem('use-next', 'Use & next', () => ref.current.onUseNext?.(index)));
    items.push(
      menuSeparator('sel'),
      menuItem('clear', 'Clear selection', () => ref.current.onClear(), { danger: true, disabled: !cur.hasSelection }),
    );
    openAt(x, y, items, { label: 'Picker row actions', restoreFocus });
  }, [openAt]);

  const swallowNextClick = useCallback(() => {
    const swallow = (ev: MouseEvent) => {
      ev.preventDefault();
      ev.stopPropagation();
      ev.stopImmediatePropagation();
      cleanup();
    };
    const timer = window.setTimeout(() => cleanup(), 900);
    const cleanup = () => {
      window.clearTimeout(timer);
      window.removeEventListener('click', swallow, true);
    };
    window.addEventListener('click', swallow, true);
  }, []);

  const onRowContextMenu = useCallback((index: number, ev: React.MouseEvent<HTMLElement>) => {
    ev.preventDefault();
    ev.stopPropagation();
    const row = ev.currentTarget;
    const coords = ev.clientX !== 0 || ev.clientY !== 0;
    if (coords && ev.button === 2) {
      openRow(index, ev.clientX, ev.clientY, document.activeElement instanceof HTMLElement ? document.activeElement : row);
    } else {
      const rect = row.getBoundingClientRect();
      openRow(index, rect.left, rect.bottom + 2, row);
    }
  }, [openRow]);

  const onRowPointerDown = useCallback((index: number, ev: React.PointerEvent<HTMLElement>) => {
    if (ev.pointerType === 'mouse' || ev.button > 0) return;
    cancelLongPress();
    const x = ev.clientX;
    const y = ev.clientY;
    const onMove = (move: PointerEvent) => {
      if (Math.hypot(move.clientX - x, move.clientY - y) > 12) cancelLongPress();
    };
    const onUp = () => cancelLongPress();
    const timer = window.setTimeout(() => {
      cancelLongPress();
      swallowNextClick();
      openRow(index, x, y, document.activeElement instanceof HTMLElement ? document.activeElement : null);
    }, 500);
    lpRef.current = { timer, onMove, onUp };
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onUp, true);
  }, [cancelLongPress, openRow, swallowNextClick]);

  return { menu: menu.menu, onRowContextMenu, onRowPointerDown, openRow };
}

interface PickerHoverPeek {
  index: number;
  el: HTMLElement;
}

/**
 * Hover-peek lifecycle for picker rows. Opens immediately on row hover, then
 * keeps the portaled PickerPeek mounted while the pointer crosses the gap to
 * the card or rests on it (cluster geometry + retry, same model as InfoTip).
 * Leaving the row+card cluster closes after a short grace; Esc, outside
 * pointer-down and result/filter resets clear immediately.
 */
function usePickerPeekHover() {
  const [hover, setHover] = useState<PickerHoverPeek | null>(null);
  const hoverRef = useRef<PickerHoverPeek | null>(null);
  hoverRef.current = hover;
  const popRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const lastPointerRef = useRef<TipPoint | null>(null);
  const pointerLeftDocRef = useRef(false);

  const cancelClose = useCallback(() => {
    if (timerRef.current == null) return;
    window.clearTimeout(timerRef.current);
    timerRef.current = null;
  }, []);

  const clearHover = useCallback(() => {
    cancelClose();
    hoverRef.current = null;
    setHover(null);
  }, [cancelClose]);

  const hoverRow = useCallback((index: number, el: HTMLElement) => {
    cancelClose();
    pointerLeftDocRef.current = false;
    hoverRef.current = { index, el };
    setHover((prev) => (prev && prev.index === index && prev.el === el ? prev : { index, el }));
  }, [cancelClose]);

  const isPointOverHover = useCallback((point: TipPoint | null, target: PickerHoverPeek): boolean => {
    if (!point || typeof document === 'undefined') return false;
    const pop = popRef.current;
    const inRect = (el: HTMLElement | null) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0
        && point.x >= r.left - 1 && point.x <= r.right + 1
        && point.y >= r.top - 1 && point.y <= r.bottom + 1;
    };
    if (inRect(target.el) || inRect(pop)) return true;
    if (typeof document.elementFromPoint === 'function') {
      const hit = document.elementFromPoint(point.x, point.y);
      // Nested glossary tips portal into the peek popup, so DOM containment
      // catches popup content that extends beyond the parent card box.
      if (hit && (target.el.contains(hit) || pop?.contains(hit))) return true;
    }
    return false;
  }, []);

  const scheduleClose = useCallback((target?: PickerHoverPeek | null) => {
    cancelClose();
    const expected = target ?? hoverRef.current;
    if (!expected) return;
    const check = () => {
      timerRef.current = null;
      const cur = hoverRef.current;
      if (!cur || cur.index !== expected.index || cur.el !== expected.el) return;
      if (!pointerLeftDocRef.current && isPointOverHover(lastPointerRef.current, cur)) return;
      const anchorBounds = cur.el.getBoundingClientRect();
      const popupBounds = popRef.current?.getBoundingClientRect() ?? null;
      if (!pointerLeftDocRef.current && lastPointerRef.current
        && isPointNearTipCluster(lastPointerRef.current, anchorBounds, popupBounds)) {
        timerRef.current = window.setTimeout(check, HOVER_BRIDGE_RETRY_MS);
        return;
      }
      hoverRef.current = null;
      setHover((prev) => (prev && prev.index === cur.index && prev.el === cur.el ? null : prev));
    };
    timerRef.current = window.setTimeout(check, HOVER_LEAVE_GRACE_MS);
  }, [cancelClose, isPointOverHover]);

  const onPeekPointerEnter = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'touch') return;
    pointerLeftDocRef.current = false;
    lastPointerRef.current = { x: event.clientX, y: event.clientY };
    cancelClose();
  }, [cancelClose]);

  const onPeekPointerLeave = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'touch') return;
    lastPointerRef.current = { x: event.clientX, y: event.clientY };
    scheduleClose();
  }, [scheduleClose]);

  useEffect(() => {
    if (!hover || typeof document === 'undefined') return undefined;
    const onMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      pointerLeftDocRef.current = false;
      lastPointerRef.current = { x: event.clientX, y: event.clientY };
      const cur = hoverRef.current;
      if (!cur) return;
      const target = event.target as Node | null;
      const pop = popRef.current;
      if (target && (cur.el.contains(target) || (pop ? pop.contains(target) : false))) {
        cancelClose();
        return;
      }
      if (timerRef.current == null) scheduleClose(cur);
    };
    const onOut = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      if (event.relatedTarget != null) return;
      pointerLeftDocRef.current = true;
      const cur = hoverRef.current;
      if (cur) scheduleClose(cur);
    };
    const onBlur = () => {
      pointerLeftDocRef.current = true;
      const cur = hoverRef.current;
      if (cur) scheduleClose(cur);
    };
    document.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('pointerout', onOut, true);
    window.addEventListener('blur', onBlur);
    return () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerout', onOut, true);
      window.removeEventListener('blur', onBlur);
    };
  }, [hover, cancelClose, scheduleClose]);

  // Clicking inside the peek (glossary trigger/link) keeps it open; clicking
  // anywhere else dismisses it immediately.
  useEffect(() => {
    if (!hover) return undefined;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && popRef.current?.contains(target)) return;
      clearHover();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [hover, clearHover]);

  useEffect(() => () => cancelClose(), [cancelClose]);

  return {
    hover,
    hoverRow,
    scheduleClose,
    clearHover,
    peekPopRef: popRef,
    onPeekPointerEnter,
    onPeekPointerLeave,
  };
}

// ---------------------------------------------------------------------------
// Fixed-height preview band (150px) — always shows the SELECTED (cursor) row.
// Geometry is locked: 58px identity row, 30px trait line, 42px stats strip
// (plus padding + hairline = 150px). Hover previews live in the PickerPeek card.
// ---------------------------------------------------------------------------

function PreviewWell({ children }: { children: ReactNode }) {
  return <div className="dp-preview-well" aria-hidden="true">{children}</div>;
}

function PreviewTrait({
  text, label, missing, entries, claims,
}: {
  text: string | null | undefined;
  label: string;
  missing: string;
  entries?: SourceEntry[];
  claims?: SourceClaim[];
}) {
  if (!text) return <div className="dp-preview-trait-text is-missing">{missing}</div>;
  return (
    <InfoTip
      plain
      variant="dialog"
      hoverOpen
      placement="top"
      maxWidth={380}
      className="dp-preview-trait-tip"
      triggerClassName="dp-preview-trait-text"
      contentClassName="dp-preview-trait-pop"
      label={`${label} — full text and sources`}
      content={(
        <span className="dp-preview-full-dialog">
          <span className="dp-preview-fulltext"><GlossaryText text={text} iconSize={12} /></span>
          <SourcesBlock
            entries={entries}
            claims={entries ? undefined : claims ?? []}
            compact
          />
        </span>
      )}
    >
      {renderPickerStatusText(text, 12)}
    </InfoTip>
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

/** Fixed-height preview for the selected creature/fusion candidate. */
const CreaturePreview = React.memo(function CreaturePreview({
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
      <section className="dp-preview is-empty" aria-label="Preview">
        <p className="dp-preview-note">
          {kind === 'fusion' ? 'Select a fusion partner.' : 'Select a creature.'}
        </p>
      </section>
    );
  }
  if (kind === 'fusion') {
    const primaryId = slot.creatureId ?? null;
    const preview = fusionPreview(primaryId, candidate.id, slot, index, data, { build, slotIndex });
    const trait = preview.fusedTrait;
    const candidateCreature = index.creatureById.get(candidate.id) ?? null;
    const fusedTraitRecord = trait.traitId ? index.traitById.get(trait.traitId) ?? null : null;
    const familyLine = candidate.family === candidate.race ? candidate.family : `${candidate.family} · ${candidate.race}`;
    const previewSources: SourceEntry[] = [
      {
        key: 'creature',
        role: 'Fusion partner',
        title: candidate.name,
        subtitle: `${candidate.klass || 'Unknown class'} · ${familyLine}${candidate.realmDepth != null ? ` · RD ${candidate.realmDepth}` : ''}`,
        claims: candidateCreature?.acquisition ?? [],
      },
      {
        key: 'trait-innate',
        role: 'Fused trait',
        title: trait.name ?? candidate.traitName ?? 'Trait not documented',
        subtitle: fusedTraitRecord?.materialName ? `Material: ${fusedTraitRecord.materialName || 'not documented'}` : undefined,
        claims: fusedTraitRecord?.acquisition ?? [],
      },
    ];
    return (
      <section className="dp-preview is-fusion is-full" aria-label="Fusion preview">
        <PreviewWell>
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
          <div className="dp-preview-trait-line">
            <span className="dp-innate">Fused · via {candidate.name}</span>
            <span className="dp-preview-trait-name">{trait.name ?? candidate.traitName ?? 'Trait not documented'}</span>
            {trait.doesNotStack ? <span className="mini-tag mini-warning">No-stack</span> : null}
            <span className="dp-preview-source">
              <SourceChip entries={previewSources} role="Fusion candidate" title={candidate.name} />
            </span>
          </div>
        </div>
        <PreviewTrait
          text={trait.text}
          label={`Full fused trait text: ${trait.name ?? candidate.traitName ?? 'trait'}`}
          missing="Trait text is not documented in this snapshot."
          entries={previewSources}
        />
        <div className="dp-preview-side">
          {preview.baseStats
            ? <StatCells preview={preview} showDelta={!!primaryId} />
            : <span className="dp-preview-note">No documented base stats.</span>}
        </div>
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
  const familyLine = candidate.family === candidate.race ? candidate.family : `${candidate.family} · ${candidate.race}`;
  const previewSources: SourceEntry[] = [
    {
      key: 'creature',
      role: 'Creature',
      title: candidate.name,
      subtitle: `${candidate.klass || 'Unknown class'} · ${familyLine}${candidate.realmDepth != null ? ` · RD ${candidate.realmDepth}` : ''}`,
      claims: creature?.acquisition ?? [],
    },
    {
      key: 'trait-innate',
      role: 'Innate trait',
      title: trait?.name ?? candidate.traitName ?? 'Trait not documented',
      subtitle: trait?.materialName ? `Material: ${trait.materialName || 'not documented'}` : undefined,
      claims: trait?.acquisition ?? [],
    },
  ];
  return (
    <section className="dp-preview is-creature is-full" aria-label="Creature preview">
      <PreviewWell>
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
        <div className="dp-preview-trait-line">
          <span className="dp-innate">Innate</span>
          <span className="dp-preview-trait-name">{trait?.name ?? candidate.traitName ?? 'Trait not documented'}</span>
          {trait?.doesNotStack || candidate.traitDoesNotStack ? <span className="mini-tag mini-warning">No-stack</span> : null}
          <span className="dp-preview-source">
            <SourceChip entries={previewSources} role="Creature candidate" title={candidate.name} />
          </span>
        </div>
      </div>
      <PreviewTrait
        text={trait?.text}
        label={`Full innate trait text: ${trait?.name ?? candidate.traitName ?? 'trait'}`}
        missing="Trait text is not documented in this snapshot."
        entries={previewSources}
      />
      <div className="dp-preview-side">
        {stats
          ? <StatCells preview={preview} showDelta={false} />
          : <span className="dp-preview-note">No documented base stats.</span>}
      </div>
    </section>
  );
});

/** Fixed-height preview for the selected generic (trait/spell/relic/card/…) item. */
function GenericPreview({ item }: { item: PickerItem | null }) {
  if (!item) {
    return (
      <section className="dp-preview is-empty" aria-label="Preview">
        <p className="dp-preview-note">Select a row to preview it here.</p>
      </section>
    );
  }
  const extras = pickerItemExtra(item);
  const desc = extras.descriptionText ?? item.description;
  const itemClaims = item.claims ?? [];
  const relicRanks = relicRankEffectsOf(item);
  if (relicRanks.length > 0) {
    return (
      <section className="dp-preview is-generic is-relic is-full" aria-label="Item preview">
        <PreviewWell>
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
          <div className="dp-preview-relic-meta">
            {item.meta ? <span className="dp-preview-note">{item.meta}</span> : null}
            <span className="dp-preview-source">
              <SourceChip claims={itemClaims} title={item.title} />
            </span>
          </div>
        </div>
        <RelicRankList ranks={relicRanks} variant="preview" />
      </section>
    );
  }
  return (
    <section className="dp-preview is-generic is-full" aria-label="Item preview">
      <PreviewWell>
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
      <PreviewTrait
        text={desc}
        label={`Full ${extras.descriptionTitle ? `${extras.descriptionTitle} ` : ''}text`}
        missing="Text is not documented in this snapshot."
        claims={itemClaims}
      />
      <div className="dp-preview-side dp-preview-side-generic">
        {extras.why ? (
          <div className="dp-preview-why">
            <Sparkles size={10} aria-hidden="true" />
            <span className="dp-preview-tag-text">{extras.why}</span>
          </div>
        ) : item.meta ? <span className="dp-preview-note">{item.meta}</span> : null}
        <span className="dp-preview-source">
          <SourceChip claims={itemClaims} title={item.title} />
        </span>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Search input with recent-search dropdown (only when search is empty + focused)
// ---------------------------------------------------------------------------

function PickerSearch({
  inputRef, value, onChange, placeholder, ariaLabel, recentQueries, onPickRecent,
  onClear, listId, activeDesc, onSearchContextMenu, expanded,
}: {
  inputRef: React.RefObject<HTMLInputElement | null>;
  value: string;
  onChange: (next: string) => void;
  placeholder: string;
  ariaLabel: string;
  recentQueries: readonly string[];
  onPickRecent: (query: string) => void;
  onClear: () => void;
  listId?: string;
  activeDesc?: string;
  /** Keyboard context-menu (Shift+F10 / ContextMenu key) on the focused search opens the active row menu. */
  onSearchContextMenu?: (e: React.MouseEvent<HTMLInputElement>) => void;
  expanded?: boolean;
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
          role="combobox"
          aria-expanded={expanded ?? !!listId}
          aria-autocomplete="list"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onContextMenu={onSearchContextMenu}
          onFocus={() => { setFocused(true); }}
          onBlur={() => { setFocused(false); }}
          placeholder={placeholder}
          aria-label={ariaLabel}
          aria-controls={listId}
          aria-activedescendant={activeDesc}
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
// Shared picker footer: Clear selection · Use & next · Use (the ONLY apply path)
// ---------------------------------------------------------------------------

function PickerFoot({
  hint, selectedId, onClear, activeLabel, canUse, onUse, useLabel, onUseNext,
}: {
  hint: string;
  selectedId: string | null;
  onClear: () => void;
  activeLabel: string | null;
  canUse: boolean;
  onUse: () => void;
  useLabel?: string;
  onUseNext?: () => void;
}) {
  return (
    <div className="dp-foot">
      <span className="dp-hint">{hint}</span>
      <span className="dp-foot-actions">
        {selectedId ? (
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClear}>Clear selection</button>
        ) : null}
        {onUseNext ? (
          <button
            type="button"
            className="btn btn-secondary btn-sm dp-use-next"
            disabled={!canUse}
            aria-label={activeLabel ? `Use and choose next: ${activeLabel}` : 'Use and choose next'}
            onClick={onUseNext}
          >
            Use &amp; next
          </button>
        ) : null}
        <button
          type="button"
          className="btn btn-primary btn-sm dp-use"
          disabled={!canUse}
          aria-label={activeLabel ? `Use ${activeLabel}` : 'Use selected row'}
          onClick={onUse}
        >
          <Check size={12} aria-hidden="true" /> {useLabel ?? 'Use'}
        </button>
      </span>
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
  current: boolean;
  disabled: boolean;
  usage: CreatureUsageContext;
  slotCreatureId: string | null;
  slotFusionId: string | null;
  slotIndex: number;
  domId: string;
  onSelect: (rowIndex: number) => void;
  onHover: (rowIndex: number | null, el: HTMLElement | null) => void;
  onRowContextMenu?: (rowIndex: number, e: React.MouseEvent<HTMLElement>) => void;
  onRowPointerDown?: (rowIndex: number, e: React.PointerEvent<HTMLElement>) => void;
  rowIndex: number;
}

const CreatureRow = React.memo(function CreatureRow({
  entry, query, kind, active, hovered, current, disabled, usage, slotCreatureId, slotFusionId, slotIndex, domId, onSelect, onHover,
  onRowContextMenu, onRowPointerDown, rowIndex,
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
  return (
    <button
      type="button"
      role="option"
      id={domId}
      aria-selected={active}
      aria-disabled={disabled || undefined}
      disabled={disabled}
      data-id={entry.id}
      data-nav-index={rowIndex}
      data-current={current ? 'true' : undefined}
      tabIndex={-1}
      className={`dp-row dp-crow${active ? ' is-active' : ''}${hovered ? ' is-hover' : ''}${current ? ' is-current' : ''}${disabled ? ' is-disabled' : ''}`}
      onPointerMove={(e) => { if (e.pointerType === 'mouse') onHover(rowIndex, e.currentTarget); }}
      onPointerLeave={(e) => { if (e.pointerType === 'mouse') onHover(null, null); }}
      onPointerDown={(e) => onRowPointerDown?.(rowIndex, e)}
      onContextMenu={(e) => onRowContextMenu?.(rowIndex, e)}
      onClick={() => onSelect(rowIndex)}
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
      <span className={`dp-row-side${current ? ' is-current' : ''}${disabled ? ' is-disabled' : ''}`}>
        {current ? <span className="dp-row-current"><Check size={11} aria-hidden="true" /> Current</span> : null}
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

function FilterPanel({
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
    <div className="dp-filter-overlay" role="group" aria-label={`${label} filters`}>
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
  view, request, build, index, creatureIndex, scrollRootRef, onSelect, onClear, onUseNext, onPreviewChange, keywordFilterRef,
}: {
  view: PickerView;
  request: PickerRequest;
  build: Build;
  index: DataIndexes;
  creatureIndex: CreatureSearchIndex;
  scrollRootRef: React.RefObject<HTMLDivElement | null>;
  onSelect: (id: string) => void;
  onClear: () => void;
  onUseNext?: (id: string) => void;
  onPreviewChange: (entry: CreatureSearchEntry | null) => void;
  keywordFilterRef: React.MutableRefObject<((query: string) => void) | null>;
}) {
  const kind = view.creatureKind ?? 'creature';
  const slotIndex = request.slotIndex;
  const slot = build.party[slotIndex];
  const baseId = useId();
  const listId = `${baseId}-list`;
  const rowDomId = (idx: number) => `${baseId}-opt-${idx}`;
  const initialMemory = useMemo<CreaturePickerMemory>(
    () => loadCreaturePickerMemory(build.id, kind),
    [build.id, kind],
  );
  // Stale per-build queries/filters are never restored on open: an explicit change affordance
  // always starts from the full list with the current item selected (sort + recents are kept).
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<CreatureFilterState>(() => ({ ...DEFAULT_CREATURE_FILTERS, query: '' }));
  const [sortId, setSortId] = useState<CreatureSortId>(() => normalizeCreatureSortId(initialMemory.sortId));
  const [recentQueries, setRecentQueries] = useState<string[]>(initialMemory.recentQueries);
  const [recentOnly, setRecentOnly] = useState(false);
  const [recents, setRecents] = useState<string[]>(() => readPickerRecents(view.recentKey));
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [cursor, setCursor] = useState(0);
  const {
    hover, hoverRow, scheduleClose, clearHover, peekPopRef, onPeekPointerEnter, onPeekPointerLeave,
  } = usePickerPeekHover();
  const [limit, setLimit] = useState(QUERY_PAGE);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const didInitRef = useRef(false);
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
  const results = useMemo(() => {
    const raw = queryCreatureEntries(creatureIndex, filtersWithQuery, usage, sortId, recentOnly ? recentSet : undefined);
    // Pin the current creature first when a filter/query does not match it so the cursor can
    // never land on an unrelated row and an explicit Use never replaces with the wrong creature.
    if (!view.selectedId) return raw;
    if (raw.some((e) => e.id === view.selectedId)) return raw;
    const current = creatureIndex.entries.find((e) => e.id === view.selectedId);
    return current ? [current, ...raw] : raw;
  }, [creatureIndex, filtersWithQuery, usage, sortId, recentOnly, recentSet, view.selectedId]);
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

  const prevResultsRef = useRef<CreatureSearchEntry[] | null>(null);
  useEffect(() => {
    // StrictMode re-runs effects with the same results array; never reset the initial cursor twice.
    if (prevResultsRef.current === results) return;
    prevResultsRef.current = results;
    let next = 0;
    if (!didInitRef.current) {
      didInitRef.current = true;
      const sel = view.selectedId ? results.findIndex((e) => e.id === view.selectedId) : -1;
      if (sel >= 0) next = sel;
    } else if (deferredQuery.trim() && view.selectedId && results.length > 1 && results[0]?.id === view.selectedId) {
      // While searching, the current creature stays pinned at the top so the cursor can never
      // Use the wrong row — but highlight the first real search match, not the pinned current row.
      next = 1;
    }
    setCursor(next);
    clearHover();
    setLimit(next + 6 > QUERY_PAGE ? Math.min(results.length, next + 6) : QUERY_PAGE);
    // Only reset when the result set changes (filters/search/sort), not on preview selection.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [results]);

  // Use & next / slot edits change the current creature: move the cursor to it when it is visible.
  const prevSelectedRef = useRef(view.selectedId);
  useEffect(() => {
    if (prevSelectedRef.current === view.selectedId) return;
    prevSelectedRef.current = view.selectedId;
    if (!view.selectedId) return;
    const idx = results.findIndex((e) => e.id === view.selectedId);
    if (idx >= 0) {
      setCursor(idx);
      setLimit((l) => Math.max(l, idx + 6 > l ? Math.min(results.length, idx + Math.ceil(QUERY_PAGE / 2)) : l));
    }
  }, [view.selectedId, results]);

  useEffect(() => {
    clearHover();
  }, [filtersOpen]);

  useEffect(() => {
    const t = window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 20);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    const root = scrollRootRef.current;
    const target = sentinelRef.current;
    if (!root || !target || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        setLimit((l) => (l < results.length ? Math.min(results.length, l + QUERY_PAGE) : l));
      }
    }, { root, rootMargin: '160px 0px' });
    io.observe(target);
    return () => io.disconnect();
  }, [results.length, limit, filtersOpen, scrollRootRef]);

  const setFilter = useCallback(<K extends keyof CreatureFilterState>(key: K, value: CreatureFilterState[K]) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
    if (key === 'query') setQuery(String(value));
    setCursor(0);
  }, []);

  // In-context keyword overlay: "Filter this picker" applies the query to this picker's search.
  useEffect(() => {
    const apply = (next: string) => {
      setQuery(next);
      setFilter('query', next);
      setCursor(0);
    };
    keywordFilterRef.current = apply;
    return () => {
      if (keywordFilterRef.current === apply) keywordFilterRef.current = null;
    };
  }, [keywordFilterRef, setFilter]);

  const onHover = useCallback((idx: number | null, el: HTMLElement | null) => {
    if (idx == null || !el) {
      scheduleClose();
      return;
    }
    hoverRow(idx, el);
  }, [hoverRow, scheduleClose]);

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

  const disabledEntry = useCallback((entry: CreatureSearchEntry | undefined): boolean => (
    !!entry && kind === 'fusion' && !!slot?.creatureId && entry.id === slot.creatureId
  ), [kind, slot?.creatureId]);

  const rememberQuery = useCallback(() => {
    const q = query.trim();
    if (!q) return;
    const next = rememberSearchQuery(q, recentQueries);
    memoryRef.current = { ...memoryRef.current, query, filters: { ...filters, query }, sortId, recentQueries: next };
    saveCreaturePickerMemory(build.id, kind, memoryRef.current);
    setRecentQueries(next);
  }, [build.id, filters, kind, query, recentQueries, sortId]);

  /** Apply the selected row (only called from the explicit Use / Use & next buttons). */
  const choose = useCallback((entry: CreatureSearchEntry) => {
    if (kind === 'fusion' && slot?.creatureId === entry.id) return;
    if (view.recentKey) setRecents(rememberPickerRecent(view.recentKey, entry.id));
    rememberQuery();
    onSelect(entry.id);
  }, [kind, onSelect, rememberQuery, slot?.creatureId, view.recentKey]);

  const useNext = useCallback((entry: CreatureSearchEntry) => {
    if (!onUseNext || (kind === 'fusion' && slot?.creatureId === entry.id)) return;
    if (view.recentKey) setRecents(rememberPickerRecent(view.recentKey, entry.id));
    rememberQuery();
    onUseNext(entry.id);
  }, [kind, onUseNext, rememberQuery, slot?.creatureId, view.recentKey]);

  const activeIndex = results.length > 0 ? Math.max(0, Math.min(cursor, results.length - 1)) : -1;
  const activeEntry = activeIndex >= 0 ? results[activeIndex] : null;
  const hoveredEntry = hover && hover.index >= 0 && hover.index < results.length ? results[hover.index] : null;

  const rowMenu = usePickerRowMenu({
    count: results.length,
    activeIndex,
    isDisabled: (idx) => disabledEntry(results[idx]),
    hasSelection: !!view.selectedId,
    onUse: (idx) => { const entry = results[idx]; if (entry) choose(entry); },
    onUseNext: onUseNext ? (idx) => { const entry = results[idx]; if (entry) useNext(entry); } : undefined,
    onClear,
  });
  const openActiveMenuRef = useRef<() => void>(() => {});
  openActiveMenuRef.current = () => {
    if (activeIndex < 0) return;
    const rowEl = listRef.current?.querySelector<HTMLElement>(`[data-nav-index="${activeIndex}"]`) ?? null;
    const anchor = rowEl ?? inputRef.current;
    const rect = anchor?.getBoundingClientRect();
    const active = document.activeElement;
    const restoreFocus = active instanceof HTMLElement && active !== document.body ? active : (rowEl ?? inputRef.current);
    if (rect) rowMenu.openRow(activeIndex, rect.left, rect.bottom + 2, restoreFocus);
  };

  useEffect(() => {
    onPreviewChange(activeEntry ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeEntry, onPreviewChange]);

  const visible = results.slice(0, limit);
  const hasMore = visible.length < results.length;

  const moveCursor = (next: number) => {
    if (results.length === 0) return;
    let idx = Math.max(0, Math.min(results.length - 1, next));
    if (disabledEntry(results[idx]) && results.length > 1) {
      const dir = next >= activeIndex ? 1 : -1;
      let found = -1;
      for (let i = idx; i >= 0 && i < results.length; i += dir) {
        if (!disabledEntry(results[i])) { found = i; break; }
      }
      if (found < 0) {
        for (let i = idx; i >= 0 && i < results.length; i -= dir) {
          if (!disabledEntry(results[i])) { found = i; break; }
        }
      }
      if (found >= 0) idx = found;
    }
    setCursor(idx);
    clearHover();
    if (document.activeElement instanceof HTMLElement && document.activeElement.classList.contains('dp-row')) {
      inputRef.current?.focus({ preventScroll: true });
    }
    if (idx + 6 > limit) setLimit((l) => Math.max(l, Math.min(results.length, idx + Math.ceil(QUERY_PAGE / 2))));
  };

  const selectRow = useCallback((rowIndex: number) => {
    setCursor(rowIndex);
    clearHover();
  }, [clearHover]);

  // Keep the cursor row visible inside the picker panel (never scrolls the page behind).
  // Only cursor changes scroll: lazy-loaded batches appended below must not snap the view back.
  useEffect(() => {
    const root = scrollRootRef.current;
    const row = root?.querySelector<HTMLElement>(`[data-nav-index="${activeIndex}"]`) ?? null;
    scrollRowInRoot(root, row);
  }, [activeIndex, scrollRootRef]);

  // Root-level keyboard navigation: works from search, filters, chips and rows alike.
  // Enter = Use highlighted row, Alt+Enter = Use & next, ↑↓/PgUp/PgDn move, Home/End jump
  // (Home/End move the text caret while the search input has focus).
  useEffect(() => {
    const root = scrollRootRef.current;
    if (!root) return;
    const onKey = (ev: KeyboardEvent) => {
      const input = inputRef.current;
      const target = ev.target instanceof Element ? ev.target : null;
      const intent = matchPickerKey({
        key: ev.key, code: ev.code, shiftKey: ev.shiftKey, altKey: ev.altKey, ctrlKey: ev.ctrlKey, metaKey: ev.metaKey,
        repeat: ev.repeat, defaultPrevented: ev.defaultPrevented, isComposing: ev.isComposing,
        onSearch: target === input,
        onRow: !!target?.closest('.dp-row'),
        nativeControl: ownsArrowKeys(target, input),
        interactive: !!target?.closest('button, a, select, textarea, input'),
      });
      if (!intent) return;
      if (intent.type === 'menu') {
        ev.preventDefault();
        ev.stopPropagation();
        openActiveMenuRef.current();
        return;
      }
      if (intent.type === 'nav') {
        ev.preventDefault();
        const next = pickerNavTarget(intent.key, activeIndex, results.length, {
          page: 10,
          isDisabled: (idx) => disabledEntry(results[idx]),
        });
        if (next != null && next !== activeIndex) moveCursor(next);
        return;
      }
      if (intent.type === 'choose') {
        const pick = activeIndex >= 0 ? results[activeIndex] : undefined;
        if (!pick || disabledEntry(pick)) return;
        ev.preventDefault();
        if (intent.useNext) {
          if (onUseNext) useNext(pick);
        } else {
          choose(pick);
        }
        return;
      }
      if (hover) {
        // Hover peek closes first; keep the picker open for the next Esc.
        ev.preventDefault();
        ev.stopPropagation();
        clearHover();
      } else if (filtersOpen) {
        ev.preventDefault();
        setFiltersOpen(false);
      } else if (query) {
        ev.preventDefault();
        setQuery('');
        setFilter('query', '');
      }
    };
    root.addEventListener('keydown', onKey);
    return () => root.removeEventListener('keydown', onKey);
  });

  const onSearchContextMenu = (e: React.MouseEvent<HTMLInputElement>) => {
    if (e.button === 2) return; // right-click in the search box keeps the native text menu
    e.preventDefault();
    e.stopPropagation();
    openActiveMenuRef.current();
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
          placeholder={view.placeholder || 'Search creatures, traits, classes, families…'}
          ariaLabel="Search creatures"
          recentQueries={recentQueries}
          onPickRecent={(q) => { setQuery(q); setFilter('query', q); }}
          onClear={() => { setQuery(''); setFilter('query', ''); inputRef.current?.focus(); }}
          listId={filtersOpen ? undefined : listId}
          activeDesc={!filtersOpen && activeEntry ? rowDomId(activeIndex) : undefined}
          onSearchContextMenu={onSearchContextMenu}
          expanded={!filtersOpen}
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
              value={normalizeCreatureSortId(sortId)}
              aria-label="Sort creatures"
              onChange={(e) => setSortId(normalizeCreatureSortId(e.target.value))}
            >
              {CREATURE_SORT_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
          </label>
        </div>
      </div>

      <div className="dp-body">
        {filtersOpen ? (
          <FilterPanel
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
          </FilterPanel>
        ) : (
          <div className="dp-list" ref={listRef} role="listbox" id={listId} aria-label="Creature candidates" aria-activedescendant={activeEntry ? rowDomId(activeIndex) : undefined} onPointerLeave={() => scheduleClose()}>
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
                  hovered={hover ? idx === hover.index : false}
                  current={selectedId === entry.id}
                  disabled={disabledEntry(entry)}
                  usage={usage}
                  slotCreatureId={slot?.creatureId ?? null}
                  slotFusionId={slot?.fusionId ?? null}
                  slotIndex={slotIndex}
                  domId={rowDomId(idx)}
                  onSelect={selectRow}
                  onHover={onHover}
                  onRowContextMenu={rowMenu.onRowContextMenu}
                  onRowPointerDown={rowMenu.onRowPointerDown}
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
        )}
      </div>

      <PickerFoot
        hint={onUseNext
          ? '↑↓ move · Enter use · Alt+Enter use & next · Esc back'
          : '↑↓ move · Enter use · Esc back'}
        selectedId={selectedId}
        onClear={onClear}
        activeLabel={activeEntry?.name ?? null}
        canUse={!!activeEntry && !disabledEntry(activeEntry)}
        onUse={() => { if (activeEntry) choose(activeEntry); }}
        useLabel={kind === 'fusion' ? 'Use partner' : 'Use'}
        onUseNext={onUseNext ? () => { if (activeEntry) useNext(activeEntry); } : undefined}
      />

      {rowMenu.menu}

      {hoveredEntry && hover ? (
        <PickerPeek
          kind={kind}
          anchor={hover.el}
          entry={hoveredEntry}
          index={index}
          label={kind === 'fusion' ? 'Fusion candidate' : 'Creature'}
          popRef={peekPopRef}
          onPointerEnter={onPeekPointerEnter}
          onPointerLeave={onPeekPointerLeave}
        />
      ) : null}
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
  item, query, active, hovered, current, why, recommended, onSelect, onHover,
  onRowContextMenu, onRowPointerDown, rowIndex, domId,
}: {
  item: PickerItem;
  query: string;
  active: boolean;
  hovered: boolean;
  current: boolean;
  why?: string;
  recommended?: boolean;
  onSelect: (rowIndex: number) => void;
  onHover: (idx: number | null, el: HTMLElement | null) => void;
  onRowContextMenu?: (rowIndex: number, e: React.MouseEvent<HTMLElement>) => void;
  onRowPointerDown?: (rowIndex: number, e: React.PointerEvent<HTMLElement>) => void;
  rowIndex: number;
  domId: string;
}) {
  const extras = pickerItemExtra(item);
  const descTitle = extras.descriptionTitle;
  const descText = extras.descriptionText ?? item.description;
  // Relic rows stay compact: their rank cost appears in the picker banner + preview/peek only.
  const isRelicRow = relicRankEffectsOf(item).length > 0;
  return (
    <button
      type="button"
      role="option"
      id={domId}
      aria-selected={active}
      data-id={item.id}
      data-nav-index={rowIndex}
      data-current={current ? 'true' : undefined}
      tabIndex={-1}
      className={`dp-row dp-grow${active ? ' is-active' : ''}${hovered ? ' is-hover' : ''}${current ? ' is-current' : ''}${recommended ? ' is-recommended' : ''}`}
      onPointerMove={(e) => { if (e.pointerType === 'mouse') onHover(rowIndex, e.currentTarget); }}
      onPointerLeave={(e) => { if (e.pointerType === 'mouse') onHover(null, null); }}
      onPointerDown={(e) => onRowPointerDown?.(rowIndex, e)}
      onContextMenu={(e) => onRowContextMenu?.(rowIndex, e)}
      onClick={() => onSelect(rowIndex)}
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
          {extras.costLabel && !isRelicRow ? <span className="dp-cost">{highlightText(extras.costLabel, query)}</span> : null}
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
        {current ? <span className="dp-row-current"><Check size={11} aria-hidden="true" /> Current</span> : null}
      </span>
    </button>
  );
}

function GenericPickerBody({
  view, requestKind, buildId, kicker, scrollRootRef, onSelect, onClear, onUseNext, onPreviewChange, keywordFilterRef,
}: {
  view: PickerView;
  requestKind: PickerRequest['kind'];
  buildId: string;
  kicker: string;
  scrollRootRef: React.RefObject<HTMLDivElement | null>;
  onSelect: (id: string) => void;
  onClear: () => void;
  onUseNext?: (id: string) => void;
  onPreviewChange: (item: PickerItem | null) => void;
  keywordFilterRef: React.MutableRefObject<((query: string) => void) | null>;
}) {
  const { items } = view;
  const baseId = useId();
  const listId = `${baseId}-list`;
  const rowDomId = (idx: number) => `${baseId}-opt-${idx}`;
  const memoryKey = `siralim.atlas.picker.generic.v1.${buildId}.${requestKind}`;
  // Explicit change affordances open from a clean search; stale per-build queries from an
  // earlier edit (e.g. "gift") must never hide the current item or steer Use to another row.
  const [query, setQuery] = useState('');
  useEffect(() => {
    void memoryKey;
  }, [memoryKey]);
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
  const {
    hover, hoverRow, scheduleClose, clearHover, peekPopRef, onPeekPointerEnter, onPeekPointerLeave,
  } = usePickerPeekHover();
  const [limit, setLimit] = useState(QUERY_PAGE);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const didInitRef = useRef(false);

  useEffect(() => {
    const t = window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 20);
    return () => window.clearTimeout(t);
  }, []);

  // In-context keyword overlay: "Filter this picker" applies the query to this picker's search.
  useEffect(() => {
    const apply = (next: string) => {
      setQuery(next);
      setCursor(0);
    };
    keywordFilterRef.current = apply;
    return () => {
      if (keywordFilterRef.current === apply) keywordFilterRef.current = null;
    };
  }, [keywordFilterRef]);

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

  const currentPin = useMemo(() => {
    if (!view.selectedId) return null;
    const selected = prepared.find((p) => p.it.id === view.selectedId)?.it ?? null;
    if (!selected) return null;
    return quickFiltered.some((p) => p.it.id === selected.id) ? null : selected;
  }, [prepared, quickFiltered, view.selectedId]);

  const pinnedRows = useMemo(() => {
    if (recommendedItems.length === 0 || recommendedView || recentView) return [] as PickerItem[];
    const maxPinned = Math.max(3, Math.min(5, view.recommended?.max ?? 4));
    const allowed = new Set(quickFiltered.map((p) => p.it.id));
    const pinned = recommendedItems.filter((it) => allowed.has(it.id) && it.id !== currentPin?.id).slice(0, maxPinned);
    return pinned;
  }, [recommendedItems, recommendedView, recentView, quickFiltered, view.recommended?.max, currentPin]);
  const topRows = useMemo(
    () => (currentPin ? [currentPin, ...pinnedRows] : pinnedRows),
    [currentPin, pinnedRows],
  );
  const pinnedIds = useMemo(() => new Set(topRows.map((it) => it.id)), [topRows]);

  const mainSorted = useMemo(() => {
    const rows = topRows.length > 0 ? quickFiltered.filter((p) => !pinnedIds.has(p.it.id)) : quickFiltered;
    if (searching) {
      return sortPickerItems(rows.map((p) => p.it), sortId, view.sortOptions, { query: deferredQuery });
    }
    const list = rows.map((p) => p.it);
    if (sortId === '__relevance__') return sortPickerItems(list, 'name-asc', view.sortOptions);
    return sortPickerItems(list, sortId, view.sortOptions);
  }, [quickFiltered, topRows, pinnedIds, searching, deferredQuery, sortId, view.sortOptions]);

  const navigable = useMemo(() => (topRows.length > 0 ? [...topRows, ...mainSorted] : mainSorted), [topRows, mainSorted]);

  const prevNavigableRef = useRef<PickerItem[] | null>(null);
  useEffect(() => {
    // StrictMode re-runs effects with the same navigable array; never reset the initial cursor twice.
    if (prevNavigableRef.current === navigable) return;
    prevNavigableRef.current = navigable;
    let next = 0;
    if (!didInitRef.current) {
      didInitRef.current = true;
      const sel = view.selectedId ? navigable.findIndex((it) => it.id === view.selectedId) : -1;
      if (sel >= 0) next = sel;
    } else if (searching && view.selectedId && navigable.length > 1 && navigable[0]?.id === view.selectedId) {
      // Highlight the first matching row while searching instead of the pinned current selection.
      next = 1;
    }
    setCursor(next);
    clearHover();
    setLimit(QUERY_PAGE);
    // Only reset when the visible result set changes (filters/search/sort).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigable]);

  // The edited field's value changes (e.g. Use & next): keep the cursor on the current item.
  const prevSelectedGenericRef = useRef(view.selectedId);
  useEffect(() => {
    if (prevSelectedGenericRef.current === view.selectedId) return;
    prevSelectedGenericRef.current = view.selectedId;
    if (!view.selectedId) return;
    const idx = navigable.findIndex((it) => it.id === view.selectedId);
    if (idx >= 0) {
      setCursor(idx);
      setLimit((l) => Math.max(l, Math.min(navigable.length, idx - topRows.length + Math.ceil(QUERY_PAGE / 2))));
    }
  }, [view.selectedId, navigable, topRows.length]);

  useEffect(() => {
    clearHover();
  }, [filtersOpen]);

  useEffect(() => {
    const root = scrollRootRef.current;
    const target = sentinelRef.current;
    if (!root || !target || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        setLimit((l) => (l < mainSorted.length ? Math.min(mainSorted.length, l + QUERY_PAGE) : l));
      }
    }, { root, rootMargin: '160px 0px' });
    io.observe(target);
    return () => io.disconnect();
  }, [mainSorted.length, limit, filtersOpen, scrollRootRef]);

  const onHover = useCallback((idx: number | null, el: HTMLElement | null) => {
    if (idx == null || !el) {
      scheduleClose();
      return;
    }
    hoverRow(idx, el);
  }, [hoverRow, scheduleClose]);

  const activeIndex = navigable.length > 0 ? Math.max(0, Math.min(cursor, navigable.length - 1)) : -1;
  const activeItem = activeIndex >= 0 ? navigable[activeIndex] : null;
  const hoveredItem = hover && hover.index >= 0 && hover.index < navigable.length ? navigable[hover.index] : null;

  useEffect(() => {
    onPreviewChange(activeItem ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeItem, onPreviewChange]);

  const selectRow = useCallback((rowIndex: number) => {
    setCursor(rowIndex);
    clearHover();
  }, [clearHover]);

  const choose = useCallback((item: PickerItem) => {
    if (view.recentKey) setRecents(rememberPickerRecent(view.recentKey, item.id));
    onSelect(item.id);
  }, [onSelect, view.recentKey]);

  const useNext = useCallback((item: PickerItem) => {
    if (!onUseNext) return;
    if (view.recentKey) setRecents(rememberPickerRecent(view.recentKey, item.id));
    onUseNext(item.id);
  }, [onUseNext, view.recentKey]);

  const rowMenu = usePickerRowMenu({
    count: navigable.length,
    activeIndex,
    isDisabled: () => false,
    hasSelection: !!view.selectedId,
    onUse: (idx) => { const item = navigable[idx]; if (item) choose(item); },
    onUseNext: onUseNext ? (idx) => { const item = navigable[idx]; if (item) useNext(item); } : undefined,
    onClear,
  });
  const openActiveMenuRef = useRef<() => void>(() => {});
  openActiveMenuRef.current = () => {
    if (activeIndex < 0) return;
    const rowEl = listRef.current?.querySelector<HTMLElement>(`[data-nav-index="${activeIndex}"]`) ?? null;
    const anchor = rowEl ?? inputRef.current;
    const rect = anchor?.getBoundingClientRect();
    const active = document.activeElement;
    const restoreFocus = active instanceof HTMLElement && active !== document.body ? active : (rowEl ?? inputRef.current);
    if (rect) rowMenu.openRow(activeIndex, rect.left, rect.bottom + 2, restoreFocus);
  };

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
    if (navigable.length === 0) return;
    const idx = Math.max(0, Math.min(navigable.length - 1, next));
    setCursor(idx);
    clearHover();
    if (document.activeElement instanceof HTMLElement && document.activeElement.classList.contains('dp-row')) {
      inputRef.current?.focus({ preventScroll: true });
    }
    if (idx + 6 > limit) setLimit((l) => Math.max(l, Math.min(mainSorted.length, idx - pinnedRows.length + Math.ceil(QUERY_PAGE / 2))));
  };

  // Keep the cursor row visible inside the picker panel.
  // Only cursor changes scroll: lazy-loaded batches appended below must not snap the view back.
  useEffect(() => {
    const root = scrollRootRef.current;
    const row = root?.querySelector<HTMLElement>(`[data-nav-index="${activeIndex}"]`) ?? null;
    scrollRowInRoot(root, row);
  }, [activeIndex, scrollRootRef]);

  // Root-level keyboard navigation: arrows work from search, filters, chips and rows.
  // Enter = Use highlighted row, Alt+Enter = Use & next (when the view supports it),
  // ↑↓/PgUp/PgDn move, Home/End jump (Home/End move the caret while searching).
  useEffect(() => {
    const root = scrollRootRef.current;
    if (!root) return;
    const onKey = (ev: KeyboardEvent) => {
      const input = inputRef.current;
      const target = ev.target instanceof Element ? ev.target : null;
      const intent = matchPickerKey({
        key: ev.key, code: ev.code, shiftKey: ev.shiftKey, altKey: ev.altKey, ctrlKey: ev.ctrlKey, metaKey: ev.metaKey,
        repeat: ev.repeat, defaultPrevented: ev.defaultPrevented, isComposing: ev.isComposing,
        onSearch: target === input,
        onRow: !!target?.closest('.dp-row'),
        nativeControl: ownsArrowKeys(target, input),
        interactive: !!target?.closest('button, a, select, textarea, input'),
      });
      if (!intent) return;
      if (intent.type === 'menu') {
        ev.preventDefault();
        ev.stopPropagation();
        openActiveMenuRef.current();
        return;
      }
      if (intent.type === 'nav') {
        ev.preventDefault();
        const next = pickerNavTarget(intent.key, activeIndex, navigable.length, { page: 10 });
        if (next != null && next !== activeIndex) moveCursor(next);
        return;
      }
      if (intent.type === 'choose') {
        const pick = activeIndex >= 0 ? navigable[activeIndex] : undefined;
        if (!pick) return;
        ev.preventDefault();
        if (intent.useNext) {
          if (onUseNext) useNext(pick);
        } else {
          choose(pick);
        }
        return;
      }
      if (hover) {
        // Hover peek closes first; keep the picker open for the next Esc.
        ev.preventDefault();
        ev.stopPropagation();
        clearHover();
      } else if (filtersOpen) {
        ev.preventDefault();
        setFiltersOpen(false);
      } else if (query) {
        ev.preventDefault();
        setQuery('');
      }
    };
    root.addEventListener('keydown', onKey);
    return () => root.removeEventListener('keydown', onKey);
  });

  const onSearchContextMenu = (e: React.MouseEvent<HTMLInputElement>) => {
    if (e.button === 2) return; // right-click in the search box keeps the native text menu
    e.preventDefault();
    e.stopPropagation();
    openActiveMenuRef.current();
  };

  const sortChoices = view.sortOptions && view.sortOptions.length > 0
    ? view.sortOptions
    : [{ id: 'name-asc', label: 'Name A–Z' }];
  const effectiveSort = sortChoices.some((o) => o.id === sortId) ? sortId : sortChoices[0].id;
  const pinnedCount = topRows.length;
  const visibleMainCount = Math.max(limit, activeIndex >= pinnedCount ? activeIndex - pinnedCount + 1 : 0);
  const visibleMain = mainSorted.slice(0, visibleMainCount);
  const totalResults = navigable.length;
  const hasMore = visibleMain.length < mainSorted.length;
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
          placeholder={view.placeholder || 'Search…'}
          ariaLabel={view.placeholder || 'Search'}
          recentQueries={[]}
          onPickRecent={() => {}}
          onClear={() => { setQuery(''); inputRef.current?.focus(); }}
          listId={filtersOpen ? undefined : listId}
          activeDesc={!filtersOpen && activeItem ? rowDomId(activeIndex) : undefined}
          onSearchContextMenu={onSearchContextMenu}
          expanded={!filtersOpen}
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
        {filtersOpen ? (
          <FilterPanel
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
          </FilterPanel>
        ) : (
          <div className="dp-list" ref={listRef} role="listbox" id={listId} aria-label={view.title || 'Choices'} aria-activedescendant={activeItem ? rowDomId(activeIndex) : undefined} onPointerLeave={() => scheduleClose()}>
            {currentPin ? (
              <div className="dp-pinned dp-pinned-current">
                <div className="dp-pinned-head">
                  <span className="dp-pinned-title"><Check size={11} aria-hidden="true" /> Current selection</span>
                </div>
                <GenericRow
                  key={`current-${currentPin.id}`}
                  item={currentPin}
                  query={deferredQuery}
                  current
                  active={activeIndex === 0}
                  hovered={hover ? hover.index === 0 : false}
                  why={pickerItemExtra(currentPin).why}
                  onSelect={selectRow}
                  onHover={onHover}
                  onRowContextMenu={rowMenu.onRowContextMenu}
                  onRowPointerDown={rowMenu.onRowPointerDown}
                  rowIndex={0}
                  domId={rowDomId(0)}
                />
              </div>
            ) : null}
            {pinnedRows.length > 0 ? (
              <div className="dp-pinned">
                <div className="dp-pinned-head">
                  <span className="dp-pinned-title"><Sparkles size={11} aria-hidden="true" /> {view.recommended?.title ?? 'Recommended for this slot'}</span>
                  {view.recommended?.heuristic ? <span className="mini-tag mini-violet">Heuristic</span> : null}
                  <span className="dp-pinned-count">{pinnedRows.length} pinned</span>
                </div>
                {pinnedRows.map((it, i) => {
                  const rowIndex = (currentPin ? 1 : 0) + i;
                  return (
                    <GenericRow
                      key={`pin-${it.id}`}
                      item={it}
                      query={deferredQuery}
                      current={view.selectedId === it.id}
                      active={rowIndex === activeIndex}
                      hovered={hover ? rowIndex === hover.index : false}
                      why={recommendedReasons?.[it.id] ?? pickerItemExtra(it).why}
                      recommended
                      onSelect={selectRow}
                      onHover={onHover}
                      onRowContextMenu={rowMenu.onRowContextMenu}
                      onRowPointerDown={rowMenu.onRowPointerDown}
                      rowIndex={rowIndex}
                      domId={rowDomId(rowIndex)}
                    />
                  );
                })}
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
                    current={view.selectedId === it.id}
                    active={idx === activeIndex}
                    hovered={hover ? idx === hover.index : false}
                    why={recommendedIds.has(it.id) ? recommendedReasons?.[it.id] ?? pickerItemExtra(it).why : pickerItemExtra(it).why}
                    recommended={recommendedIds.has(it.id) || !!pickerItemExtra(it).recommended}
                    onSelect={selectRow}
                    onHover={onHover}
                    onRowContextMenu={rowMenu.onRowContextMenu}
                    onRowPointerDown={rowMenu.onRowPointerDown}
                    rowIndex={idx}
                    domId={rowDomId(idx)}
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
        )}
      </div>

      <PickerFoot
        hint={onUseNext
          ? '↑↓ move · Enter use · Alt+Enter use & next · Esc back'
          : '↑↓ move · Enter use · Esc back'}
        selectedId={view.selectedId}
        onClear={onClear}
        activeLabel={activeItem?.title ?? null}
        canUse={!!activeItem}
        onUse={() => { if (activeItem) choose(activeItem); }}
        onUseNext={onUseNext ? () => { if (activeItem) useNext(activeItem); } : undefined}
      />

      {rowMenu.menu}

      {hoveredItem && hover ? (
        <PickerPeek
          kind="item"
          anchor={hover.el}
          item={hoveredItem}
          label={kicker}
          popRef={peekPopRef}
          onPointerEnter={onPeekPointerEnter}
          onPointerLeave={onPeekPointerLeave}
        />
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------------------
// Docked picker shell — takes over the right rail (Back returns to Inspector)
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
  const [activeItem, setActiveItem] = useState<PickerItem | null>(null);
  const handleCreaturePreview = useCallback((entry: CreatureSearchEntry | null) => {
    setActiveEntry(entry);
  }, []);
  const handleGenericPreview = useCallback((item: PickerItem | null) => {
    setActiveItem(item);
  }, []);

  useEffect(() => {
    if (!kind) setActiveEntry(null);
  }, [kind]);

  const rootRef = useRef<HTMLDivElement>(null);
  const keywordFilterRef = useRef<((query: string) => void) | null>(null);
  const { openKeywordSearch } = useKeywordSearch();

  // Esc returns to the Inspector unless a menu/modal owns Esc, a higher dialog is open,
  // or the body already consumed it (peek/filters/search first).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isEscapeKeyEvent(e) || hasOpenMenu()) return;
      const ownModal = rootRef.current?.closest<HTMLElement>('[role="dialog"][aria-modal="true"]') ?? null;
      const topModal = getTopmostModalDialog();
      if (topModal && topModal !== ownModal) return;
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
        <button
          type="button"
          className="dp-back"
          onClick={onClose}
          aria-label="Back — close picker"
        >
          <ChevronLeft size={14} aria-hidden="true" /><span>Back</span>
        </button>
        <div className="dp-head-main">
          <span className="dp-kicker">{pickerKickerLabel(request)}</span>
          <h2 className="dp-title">{heading}</h2>
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-sm dp-keywords-btn"
          onClick={() => openKeywordSearch({
            mode: 'filter-picker',
            contextLabel: view.title || heading,
            onFilterPicker: (query) => { keywordFilterRef.current?.(query); },
          })}
          aria-label="Search keywords and filter this picker"
        >
          <Search size={12} aria-hidden="true" /> Keywords
        </button>
      </header>
      {banner ? <div className="dp-banner">{banner}</div> : null}
      <div className="dp-preview-wrap" aria-live="polite">
        {kind && slot ? (
          <CreaturePreview
            kind={kind}
            candidate={activeEntry}
            slot={slot}
            build={build}
            data={data}
            index={index}
            slotIndex={request.slotIndex}
          />
        ) : (
          <GenericPreview item={activeItem} />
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
          scrollRootRef={rootRef}
          onSelect={onSelect}
          onClear={onClear}
          onUseNext={onUseNext}
          onPreviewChange={handleCreaturePreview}
          keywordFilterRef={keywordFilterRef}
        />
      ) : (
        <GenericPickerBody
          key={request.kind}
          view={view}
          requestKind={request.kind}
          buildId={build.id}
          kicker={pickerKickerLabel(request)}
          scrollRootRef={rootRef}
          onSelect={onSelect}
          onClear={onClear}
          onUseNext={onUseNext}
          onPreviewChange={handleGenericPreview}
          keywordFilterRef={keywordFilterRef}
        />
      )}
    </div>
  );
}

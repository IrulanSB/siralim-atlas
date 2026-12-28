/**
 * @deprecated Dead code — the Workbench uses features/workbench/DockPicker.tsx at runtime
 * (Picker is only referenced by the legacy modal picker tests/SSR checks). Kept for reference;
 * real keyboard/Use & next/context-menu behavior lives in DockPicker.
 */
import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, Sparkles, SlidersHorizontal, X } from 'lucide-react';
import type { PickerItem } from '../lib/types';
import {
  PICKER_ALL,
  PICKER_DEFAULT_SORT,
  PICKER_RECOMMENDED,
  PICKER_RECENT,
  PICKER_RELEVANCE_LABEL,
  PICKER_RELEVANCE_SORT,
  applyPickerQuickFilters,
  countActivePickerFilters,
  countSelectedFacetOptions,
  isStatlessPickerItem,
  pickerFacetCounts,
  pickerFacetMatches,
  pickerFacetSelectionOf,
  pickerItemExtra,
  pickerItemMatches,
  pickerQueryTerms,
  readPickerRecents,
  rememberPickerRecent,
  sortPickerItems,
  type PickerFacetGroup,
  type PickerItemExtras,
  type PickerQuickFilter,
  type PickerRecommendedConfig,
  type PickerRowItem,
  type PickerSelectFilter,
  type PickerSelectOption,
  type PickerSortOption,
} from '../lib/pickerUtils';
import { highlightText } from '../lib/searchText';
import { renderStatusText } from '../lib/statusText';
import { hasGameIcon, resolveGameIconKey } from '../lib/gameIcons';
import { GameIcon } from './GameIcon';
import { EmptyDiorama, IconWell, klassSlug } from './obsidian';
import { Modal } from './ui';
import '../styles/picker.css';

export type {
  PickerFacetGroup,
  PickerFacetOption,
  PickerItemExtras,
  PickerQuickFilter,
  PickerRecommendedConfig,
  PickerRowItem,
  PickerSelectFilter,
  PickerSelectOption,
  PickerSortOption,
} from '../lib/pickerUtils';

export interface PickerProps {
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
  /** @deprecated use pageSize — kept so older callers keep working. */
  maxRender?: number;
  /** Rows rendered per page; more load on scroll, keyboard navigation and the Show more button. */
  pageSize?: number;
  /** Quick-filter chips shown below the search field (counts are computed live). */
  quickFilters?: PickerQuickFilter[];
  /** `single` (default, backward compatible) or `multi` AND-combined quick chips. */
  quickMode?: 'single' | 'multi';
  /** Optional initial quick selection (string or list of ids including built-in `__recent__`/`__recommended__`). */
  initialQuick?: string | readonly string[];
  /** Notified whenever selected quick chip ids change. */
  onQuickChange?: (ids: string[]) => void;
  /** Dropdown filters (e.g. creature archetype themes). The first option is the default. */
  selectFilters?: PickerSelectFilter[];
  /** Facet groups behind the collapsible "More filters (N)" panel; OR within group, AND across groups. */
  facets?: PickerFacetGroup[];
  /** Sort choices; default order remains A–Z when no explicit sort is supplied. */
  sortOptions?: PickerSortOption[];
  /** Controlled sort id; omit for internal state (initialized from defaultSort / A–Z). */
  sort?: string;
  defaultSort?: string;
  onSortChange?: (id: string) => void;
  /** Pinned recommended section (or items marked `recommended: true`) + Recommended view chip. */
  recommended?: PickerRecommendedConfig;
  /** Contextual banner above the list (fusion preview, gem context, …). */
  contextBanner?: ReactNode;
  /** Optional top target bar (full width above controls). */
  targetBar?: ReactNode;
  /** Extra controls rendered inside the controls block (below the search row). */
  headerExtra?: ReactNode;
  /** Extra footer rendered below the list. */
  footerExtra?: ReactNode;
  /** Wide two-pane layout for fusion/creature pickers (list + sticky side preview). */
  variant?: 'default' | 'wide';
  /** Side preview renderer for the active row (wide variant or compact previews). */
  sidePanel?: (activeItem: PickerItem | null) => ReactNode;
  /** Called when the keyboard cursor / previewed row changes. */
  onActiveChange?: (item: PickerItem | null) => void;
  /** Hide class/group chips (callers can move grouping into selectFilters). */
  hideGroups?: boolean;
  /** Compact row density (automatically enabled in wide mode). */
  compact?: boolean;
  /** Optional "Use and choose next" action for the active row; keeps the picker open (parent decides target switch). */
  onUseNext?: (id: string) => void;
  /** Rows matching `match` are hidden behind a "Show …" toggle; the selected row stays visible. */
  defaultHidden?: { label: string; match: (item: PickerItem) => boolean };
  /** Enables the Recent quick filter and remembers picks in localStorage under this key. */
  recentKey?: string;
  /** Disable rows that cannot be chosen (e.g. fusing a creature with itself). */
  isDisabled?: (item: PickerItem) => boolean;
}

const DEFAULT_PAGE_SIZE = 48;
const ALL = PICKER_ALL;
const RECENT_FILTER = PICKER_RECENT;
const RECOMMENDED_FILTER = PICKER_RECOMMENDED;
const CLASS_NAMES = ['Chaos', 'Life', 'Death', 'Nature', 'Sorcery'] as const;
const CLASS_PATTERNS: ReadonlyArray<{ name: string; re: RegExp }> = CLASS_NAMES.map((name) => ({
  name,
  re: new RegExp(`\\b${name}\\b`, 'i'),
}));
const badgeIconCache = new Map<string, { kind: 'class' | 'status'; id: string } | null>();

/** Scroll only the picker list (never the page behind the modal) so `row` is visible. */
function scrollRowIntoList(box: HTMLElement | null, row: HTMLElement | null): void {
  if (!box || !row) return;
  const boxRect = box.getBoundingClientRect();
  const rowRect = row.getBoundingClientRect();
  if (rowRect.height === 0) return;
  const pad = 8;
  if (rowRect.top < boxRect.top + pad) {
    box.scrollTop -= (boxRect.top + pad - rowRect.top);
  } else if (rowRect.bottom > boxRect.bottom - pad) {
    box.scrollTop += (rowRect.bottom - (boxRect.bottom - pad));
  }
}

function initialQuickIds(initial: string | readonly string[] | undefined, multi: boolean): string[] {
  if (initial == null) return [];
  const raw = typeof initial === 'string' ? [initial] : [...initial];
  const ids = raw.filter((id) => typeof id === 'string' && id.length > 0 && id !== ALL);
  if (multi) return ids;
  return ids.length ? [ids[0]] : [];
}

function highlightNode(node: ReactNode, query: string): ReactNode {
  if (typeof node === 'string') return highlightText(node, query);
  if (Array.isArray(node)) return node.map((child) => highlightNode(child, query));
  if (React.isValidElement<{ children?: ReactNode }>(node)) {
    if (node.props.children == null) return node;
    const children = React.Children.map(node.props.children, (child) => highlightNode(child, query));
    return React.cloneElement(node, undefined, children);
  }
  return node;
}

/** Render full trait/spell/effect text with inline status icons and search term highlights. */
function renderRichText(text: string, query: string): ReactNode {
  const statusNodes = renderStatusText(text, { iconSize: 15 });
  if (!query.trim()) return statusNodes;
  return highlightNode(statusNodes, query);
}

function badgeIconFor(label: string): ReactNode {
  let entry = badgeIconCache.get(label);
  if (entry === undefined) {
    entry = null;
    const klass = CLASS_PATTERNS.find((p) => p.re.test(label));
    if (klass) entry = { kind: 'class', id: klass.name };
    else if (hasGameIcon('status', label)) entry = { kind: 'status', id: label };
    else {
      for (const word of label.split(/[^A-Za-z]+/).filter(Boolean)) {
        if (hasGameIcon('status', word)) {
          entry = { kind: 'status', id: word };
          break;
        }
      }
    }
    badgeIconCache.set(label, entry);
  }
  if (!entry) return null;
  return (
    <span className="picker-badge-ico" aria-hidden="true">
      <GameIcon kind={entry.kind} id={entry.id} size={11} animate="none" />
    </span>
  );
}

function PickerRowIcon({ item }: { item: PickerItem }) {
  const extras = pickerItemExtra(item);
  const klass = item.accent ?? null;
  let content: ReactNode;
  let wellClass = 'picker-row-well';
  if (item.sprite) {
    return (
      <span className="picker-row-icon" aria-hidden="true">
        <IconWell className="picker-row-well picker-row-well-sprite" src={item.sprite} alt="" klass={klass} size="md" />
      </span>
    );
  }
  if (extras.icon && hasGameIcon(extras.icon.kind, extras.icon.id)) {
    wellClass += ` picker-row-well-${extras.icon.kind}`;
    content = <GameIcon kind={extras.icon.kind} id={extras.icon.id} size={22} animate="none" />;
  } else if (klassSlug(klass)) {
    wellClass += ' picker-row-well-class';
    content = <GameIcon kind="class" id={klass as string} size={22} animate="none" />;
  } else {
    const specKey = resolveGameIconKey('spec', item.id);
    const relicKey = specKey ? null : resolveGameIconKey('relic', item.id);
    if (specKey) {
      wellClass += ' picker-row-well-spec';
      content = <GameIcon kind="spec" id={specKey} size={22} animate="none" />;
    } else if (relicKey) {
      wellClass += ' picker-row-well-relic';
      content = <GameIcon kind="relic" id={relicKey} size={22} animate="none" />;
    } else {
      wellClass += ' picker-row-well-plain';
      content = <span className="picker-row-glyph">{(item.title.trim().charAt(0) || '?').toUpperCase()}</span>;
    }
  }
  return (
    <span className="picker-row-icon" aria-hidden="true">
      <IconWell className={wellClass} size="md" klass={klass}>
        {content}
      </IconWell>
    </span>
  );
}

export function Picker({
  open, onClose, title, subtitle, items, onSelect, selectedId, allowClear, onClear,
  placeholder = 'Search by name, trait, class, source…', emptyText = 'Nothing matches that search.', groupFilterLabel = 'All',
  maxRender, pageSize, quickFilters, quickMode = 'single', initialQuick, onQuickChange,
  selectFilters, facets, sortOptions, sort, defaultSort, onSortChange,
  recommended, contextBanner, targetBar, headerExtra, footerExtra, variant = 'default', sidePanel,
  onActiveChange, hideGroups = false, compact = false, onUseNext, defaultHidden, recentKey, isDisabled,
}: PickerProps) {
  const page = Math.max(8, pageSize ?? maxRender ?? DEFAULT_PAGE_SIZE);
  const wide = variant === 'wide';
  const dense = compact || wide;

  const [query, setQuery] = useState('');
  const [group, setGroup] = useState<string>(ALL);
  const [quickIds, setQuickIds] = useState<string[]>(() => initialQuickIds(initialQuick, quickMode === 'multi'));
  const [selectValues, setSelectValues] = useState<Record<string, string>>({});
  const [facetSelection, setFacetSelection] = useState<Record<string, string[]>>({});
  const [moreOpen, setMoreOpen] = useState(false);
  const [internalSort, setInternalSort] = useState<string>(() => {
    if (defaultSort) return defaultSort;
    if (sortOptions?.some((o) => o.id === PICKER_DEFAULT_SORT)) return PICKER_DEFAULT_SORT;
    return PICKER_DEFAULT_SORT;
  });
  const [showHidden, setShowHidden] = useState(false);
  const [recents, setRecents] = useState<string[]>([]);
  const [cursor, setCursor] = useState(0);
  const [visibleCount, setVisibleCount] = useState(page);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const baseId = useId();
  const listId = `${baseId}-listbox`;
  const morePanelId = `${baseId}-more`;
  const rowDomId = (idx: number) => `${baseId}-opt-${idx}`;
  const onActiveChangeRef = useRef(onActiveChange);
  useEffect(() => { onActiveChangeRef.current = onActiveChange; }, [onActiveChange]);

  const multiQuick = quickMode === 'multi';
  const effectiveSort = sort ?? internalSort;
  const terms = useMemo(() => pickerQueryTerms(query), [query]);
  const searching = terms.length > 0;

  const groups = useMemo(() => {
    const counts = new Map<string, number>();
    for (const it of items) if (it.group) counts.set(it.group, (counts.get(it.group) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [items]);

  const selectDefaults = useMemo(() => {
    const out: Record<string, string> = {};
    for (const sf of selectFilters ?? []) out[sf.id] = sf.options[0]?.value ?? ALL;
    return out;
  }, [selectFilters]);

  const facetDefaults = useMemo(() => pickerFacetSelectionOf(facets), [facets]);

  const startOfList = useCallback(() => {
    setCursor(0);
    setVisibleCount(page);
  }, [page]);

  // Recommended metadata: explicit recommended prop OR rows marked `recommended`.
  const markedRecommended = useMemo(
    () => items.filter((it) => pickerItemExtra(it).recommended),
    [items],
  );
  const recommendedConfig: PickerRecommendedConfig | null = useMemo(() => {
    if (recommended && recommended.items.length > 0) return recommended;
    if (markedRecommended.length > 0) return { items: markedRecommended };
    if (recommended) return recommended;
    return null;
  }, [recommended, markedRecommended]);
  const recommendedItems = useMemo(() => {
    if (!recommendedConfig) return [];
    const byId = new Map<string, PickerItem>();
    for (const it of items) byId.set(it.id, it);
    const out: PickerItem[] = [];
    const seen = new Set<string>();
    for (const rec of recommendedConfig.items) {
      if (seen.has(rec.id)) continue;
      seen.add(rec.id);
      out.push(byId.get(rec.id) ?? rec);
    }
    return out;
  }, [items, recommendedConfig]);
  const recommendedIds = useMemo(() => new Set(recommendedItems.map((it) => it.id)), [recommendedItems]);
  const recommendedOrder = useMemo(() => {
    const map = new Map<string, number>();
    recommendedItems.forEach((it, idx) => map.set(it.id, idx));
    return map;
  }, [recommendedItems]);

  // Merge recommendation reasons onto searchable copies so why-badge text is searchable too.
  const searchItems = useMemo<PickerRowItem[]>(() => {
    const reasons = recommendedConfig?.reasons;
    if (!reasons) return items as PickerRowItem[];
    return items.map((it) => {
      const reason = reasons[it.id];
      if (!reason) return it as PickerRowItem;
      const extras = pickerItemExtra(it);
      return extras.why === reason ? it as PickerRowItem : ({ ...it, why: extras.why ?? reason } as PickerRowItem);
    });
  }, [items, recommendedConfig]);

  // Query search, group chips, dropdown filters, statless toggle and facets combine.
  const searchBase = useMemo(() => {
    const hidesStatless = !!defaultHidden && !showHidden;
    return searchItems.filter((it) => {
      if (group !== ALL && it.group !== group) return false;
      if (hidesStatless && defaultHidden && it.id !== selectedId && defaultHidden.match(it)) return false;
      for (const sf of selectFilters ?? []) {
        const value = selectValues[sf.id] ?? sf.options[0]?.value ?? ALL;
        const opt = sf.options.find((o) => o.value === value) ?? sf.options[0];
        if (opt && !opt.match(it)) return false;
      }
      return pickerItemMatches(it, terms);
    });
  }, [searchItems, group, defaultHidden, showHidden, selectedId, selectFilters, selectValues, terms]);

  const facetCounts = useMemo(() => pickerFacetCounts(searchBase, facets), [searchBase, facets]);

  const baseItems = useMemo(() => {
    if (!facets || facets.length === 0) return searchBase;
    return searchBase.filter((it) => pickerFacetMatches(it, facets, facetSelection));
  }, [searchBase, facets, facetSelection]);

  const quickCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const qf of quickFilters ?? []) {
      let n = 0;
      for (const it of baseItems) if (qf.match(it)) n += 1;
      counts[qf.id] = n;
    }
    return counts;
  }, [baseItems, quickFilters]);

  const recentSet = useMemo(() => new Set(recents), [recents]);
  const recentCount = useMemo(() => {
    let n = 0;
    for (const it of baseItems) if (recentSet.has(it.id)) n += 1;
    return n;
  }, [baseItems, recentSet]);
  const recommendedCount = useMemo(() => {
    let n = 0;
    for (const it of baseItems) if (recommendedIds.has(it.id)) n += 1;
    return n;
  }, [baseItems, recommendedIds]);

  // While searching, relevance is always primary and the selected sort breaks ties.
  const sortedBase = useMemo(
    () => sortPickerItems(baseItems, effectiveSort, sortOptions, { recommendedOrder, query }),
    [baseItems, effectiveSort, sortOptions, recommendedOrder, query],
  );

  const viewedItems = useMemo(() => applyPickerQuickFilters({
    items: sortedBase,
    quick: quickIds,
    quickFilters,
    recents,
    recentSet,
    recommendedIds,
    recommendedOrder,
    query,
    allowRecommended: true,
  }), [sortedBase, quickIds, quickFilters, recents, recentSet, recommendedIds, recommendedOrder, query]);

  const recommendedView = quickIds.includes(RECOMMENDED_FILTER);
  const recentView = quickIds.includes(RECENT_FILTER);
  const otherQuickIds = quickIds.filter((id) => id !== RECENT_FILTER && id !== RECOMMENDED_FILTER)
    .filter((id) => quickFilters?.some((f) => f.id === id));

  const pinnedRows = useMemo(() => {
    if (recommendedItems.length === 0 || recommendedView || recentView) return [];
    const maxPinned = Math.max(3, Math.min(5, recommendedConfig?.max ?? 4));
    // Keep pinned rows consistent with query / group / select / facets and non-view quick chips.
    const baseIds = new Set(baseItems.map((it) => it.id));
    return recommendedItems
      .filter((it) => baseIds.has(it.id))
      .filter((it) => otherQuickIds.every((qid) => {
        const qf = quickFilters?.find((f) => f.id === qid);
        return !qf || qf.match(it);
      }))
      .filter((it) => !defaultHidden || showHidden || it.id === selectedId || !defaultHidden.match(it))
      .slice(0, maxPinned);
  }, [recommendedItems, recommendedView, recentView, recommendedConfig, baseItems, otherQuickIds, quickFilters, defaultHidden, showHidden, selectedId]);

  const pinnedIdSet = useMemo(() => new Set(pinnedRows.map((it) => it.id)), [pinnedRows]);
  const mainList = useMemo(
    () => (pinnedRows.length > 0 ? viewedItems.filter((it) => !pinnedIdSet.has(it.id)) : viewedItems),
    [viewedItems, pinnedRows, pinnedIdSet],
  );

  // Unified keyboard-navigation list: pinned rows first, then the remaining filtered rows.
  const navigable = useMemo(() => (pinnedRows.length > 0 ? [...pinnedRows, ...mainList] : mainList), [pinnedRows, mainList]);

  // Reset the whole picker session whenever it opens. Intentionally NOT on title:
  // switching targets keeps the user's search/filter session when the parent keeps it open.
  useEffect(() => {
    if (!open) return;
    setQuery('');
    setGroup(ALL);
    const defaults: Record<string, string> = {};
    for (const sf of selectFilters ?? []) defaults[sf.id] = sf.options[0]?.value ?? ALL;
    setSelectValues(defaults);
    const facetDefaultsNow = pickerFacetSelectionOf(facets);
    setFacetSelection(facetDefaultsNow);
    const q = initialQuickIds(initialQuick, quickMode === 'multi');
    setQuickIds(q);
    setMoreOpen(false);
    setShowHidden(false);
    setInternalSort(defaultSort ?? PICKER_DEFAULT_SORT);
    setRecents(recentKey ? readPickerRecents(recentKey) : []);

    // Place the cursor on the current selection and render enough rows to show it.
    const firstSelects = (selectFilters ?? []).map((sf) => sf.options[0]).filter(Boolean);
    const initial = items.filter((it) => {
      if (defaultHidden && defaultHidden.match(it) && it.id !== selectedId) return false;
      if (selectedId && it.id === selectedId) return true;
      for (const opt of firstSelects) {
        if (opt.value !== ALL && !opt.match(it)) return false;
      }
      if (facets && facets.length > 0 && !pickerFacetMatches(it, facets, facetDefaultsNow)) return false;
      return true;
    });
    const selIdx = selectedId ? initial.findIndex((it) => it.id === selectedId) : -1;
    if (selIdx >= 0) {
      setCursor(selIdx);
      setVisibleCount(Math.max(page, selIdx + Math.ceil(page / 2)));
    } else {
      setCursor(0);
      setVisibleCount(page);
    }

    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 30);
    const scrollTimer = window.setTimeout(() => {
      const box = listRef.current;
      if (!box) return;
      const row = box.querySelector<HTMLElement>('.picker-row.is-selected')
        ?? box.querySelector<HTMLElement>('.picker-row.is-cursor');
      scrollRowIntoList(box, row);
    }, 70);
    return () => {
      window.clearTimeout(focusTimer);
      window.clearTimeout(scrollTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const disabledAt = useCallback((item: PickerItem | undefined) => !!item && !!isDisabled?.(item), [isDisabled]);

  // Effective cursor: always inside the navigable list and on a selectable row when possible.
  let activeCursor = -1;
  if (navigable.length > 0) {
    activeCursor = Math.max(0, Math.min(cursor, navigable.length - 1));
    if (disabledAt(navigable[activeCursor])) {
      let next = -1;
      for (let i = activeCursor; i < navigable.length; i += 1) {
        if (!disabledAt(navigable[i])) { next = i; break; }
      }
      if (next < 0) {
        for (let i = activeCursor; i >= 0; i -= 1) {
          if (!disabledAt(navigable[i])) { next = i; break; }
        }
      }
      activeCursor = next;
    }
  }

  const visibleMain = mainList.slice(0, Math.max(visibleCount, Math.max(0, activeCursor - pinnedRows.length + 1)));
  const hasMore = visibleMain.length < mainList.length;
  const visibleCountTotal = pinnedRows.length + visibleMain.length;
  const totalResults = navigable.length;
  const activeItem: PickerItem | null = activeCursor >= 0 ? navigable[activeCursor] ?? null : null;
  const activeItemId = activeItem?.id ?? null;

  useEffect(() => {
    if (!open) return;
    onActiveChangeRef.current?.(activeItem ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeItemId]);

  const choose = useCallback((item: PickerItem) => {
    if (disabledAt(item)) return;
    if (recentKey) setRecents(rememberPickerRecent(recentKey, item.id));
    onSelect(item.id);
    onClose();
  }, [disabledAt, onClose, onSelect, recentKey]);

  const useNext = useCallback((item: PickerItem) => {
    if (disabledAt(item) || !onUseNext) return;
    if (recentKey) setRecents(rememberPickerRecent(recentKey, item.id));
    onUseNext(item.id);
  }, [disabledAt, onUseNext, recentKey]);

  const moveCursor = (delta: 1 | -1) => {
    if (navigable.length === 0 || activeCursor < 0) return;
    let next = activeCursor;
    for (let steps = 0; steps < navigable.length; steps += 1) {
      const candidate = next + delta;
      if (candidate < 0 || candidate >= navigable.length) break;
      next = candidate;
      if (!disabledAt(navigable[next])) break;
    }
    if (next === activeCursor) return;
    setCursor(next);
    if (next >= pinnedRows.length + visibleCount) {
      setVisibleCount(Math.min(mainList.length, next - pinnedRows.length + Math.ceil(page / 2)));
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveCursor(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveCursor(-1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const pick = activeCursor >= 0 ? navigable[activeCursor] : undefined;
      if (pick) choose(pick);
    }
  };

  // Keep the cursor row visible inside the list (and never scroll the page behind the modal).
  useEffect(() => {
    if (!open) return;
    const box = listRef.current;
    if (!box) return;
    scrollRowIntoList(box, box.querySelector<HTMLElement>(`[data-idx="${activeCursor}"]`));
  }, [open, activeCursor, visibleCount]);

  const applyQuery = (value: string) => {
    setQuery(value);
    startOfList();
  };
  const applyGroup = (value: string) => {
    setGroup(value);
    startOfList();
  };
  const applyQuickIds = (next: string[]) => {
    setQuickIds(next);
    onQuickChange?.(next);
    startOfList();
  };
  const toggleQuick = (id: string) => {
    if (multiQuick) {
      applyQuickIds(quickIds.includes(id) ? quickIds.filter((v) => v !== id) : [...quickIds, id]);
    } else {
      applyQuickIds([id]);
    }
  };
  const applySelect = (id: string, value: string) => {
    setSelectValues((prev) => ({ ...prev, [id]: value }));
    startOfList();
  };
  const applySort = (id: string) => {
    if (sort === undefined) setInternalSort(id);
    onSortChange?.(id);
    startOfList();
  };
  const toggleFacet = (groupId: string, optionId: string) => {
    setFacetSelection((prev) => {
      const current = prev[groupId] ?? [];
      const next = current.includes(optionId) ? current.filter((id) => id !== optionId) : [...current, optionId];
      return { ...prev, [groupId]: next };
    });
    startOfList();
  };
  const toggleHidden = () => {
    setShowHidden((v) => !v);
    startOfList();
  };
  const resetFilters = () => {
    setQuery('');
    setGroup(ALL);
    setQuickIds([]);
    onQuickChange?.([]);
    setSelectValues(selectDefaults);
    setFacetSelection(facetDefaults);
    setShowHidden(false);
    startOfList();
    inputRef.current?.focus();
  };

  const hiddenCount = useMemo(() => {
    if (!defaultHidden) return 0;
    let n = 0;
    for (const it of items) {
      if (it.id !== selectedId && defaultHidden.match(it)) n += 1;
    }
    return n;
  }, [items, defaultHidden, selectedId]);

  const activeFilterCount = countActivePickerFilters({
    query,
    group,
    quick: quickIds,
    selectFilters,
    selectValues,
    selectDefaults,
    facets,
    facetSelection,
    showHidden,
  });
  const filtersActive = activeFilterCount > 0;
  const facetActiveCount = countSelectedFacetOptions(
    facets?.map((g) => ({ ...g, selected: facetSelection[g.id] ?? g.selected ?? [] })),
  );
  const hasFacets = !!facets && facets.length > 0;
  const hasSort = !!sortOptions && sortOptions.length > 0;

  const showQuickRow = (quickFilters && quickFilters.length > 0)
    || (!!recentKey && recents.length > 0)
    || recommendedItems.length > 0;

  const countText = visibleCountTotal < totalResults
    ? `${visibleCountTotal} of ${totalResults} results`
    : `${totalResults} ${totalResults === 1 ? 'result' : 'results'}`;

  const sortChoices = useMemo(() => {
    const opts = sortOptions ?? [];
    if (!hasSort) return opts;
    const base = opts.some((o) => o.id === effectiveSort) || effectiveSort === PICKER_RELEVANCE_SORT
      ? opts
      : [{ id: effectiveSort, label: effectiveSort === PICKER_DEFAULT_SORT ? 'Default (A–Z)' : effectiveSort }, ...opts];
    if (base.some((o) => o.id === PICKER_RELEVANCE_SORT)) return base;
    return [{ id: PICKER_RELEVANCE_SORT, label: PICKER_RELEVANCE_LABEL }, ...base];
  }, [sortOptions, hasSort, effectiveSort]);

  const displayedSort = searching && (effectiveSort === PICKER_DEFAULT_SORT || effectiveSort === PICKER_RELEVANCE_SORT)
    ? PICKER_RELEVANCE_SORT
    : (!searching && effectiveSort === PICKER_RELEVANCE_SORT
      ? PICKER_DEFAULT_SORT
      : effectiveSort);
  const tieSortLabel = searching && effectiveSort !== PICKER_DEFAULT_SORT && effectiveSort !== PICKER_RELEVANCE_SORT
    ? (sortOptions?.find((o) => o.id === effectiveSort)?.label ?? effectiveSort)
    : null;

  const pinnedTitle = recommendedConfig?.title ?? 'Recommended';
  const pinnedReasons = recommendedConfig?.reasons ?? {};

  const renderRow = (it: PickerItem, idx: number, opts: { pinned?: boolean; why?: string } = {}) => {
    const selected = selectedId === it.id;
    const disabled = disabledAt(it);
    const extras = pickerItemExtra(it) as PickerItemExtras;
    const recommendedWhy = recommendedIds.has(it.id) ? pinnedReasons[it.id] : undefined;
    const why = opts.why ?? extras.why ?? recommendedWhy;
    const recommendedRow = !!opts.pinned || !!extras.recommended || recommendedIds.has(it.id);
    const descTitle = extras.descriptionTitle;
    const descText = extras.descriptionText ?? it.description;
    const rowStyle = { '--row-i': Math.min(idx, 14) } as CSSProperties;
    return (
      <button
        key={`${opts.pinned ? 'pinned' : 'row'}-${it.id}`}
        type="button"
        role="option"
        id={rowDomId(idx)}
        data-idx={idx}
        data-id={it.id}
        data-pinned={opts.pinned ? 'true' : undefined}
        data-recommended={recommendedRow ? 'true' : undefined}
        tabIndex={-1}
        aria-selected={selected}
        aria-disabled={disabled || undefined}
        disabled={disabled}
        style={rowStyle}
        className={`picker-row${idx === activeCursor ? ' is-cursor' : ''}${selected ? ' is-selected' : ''}${disabled ? ' is-disabled' : ''}${opts.pinned ? ' is-pinned' : ''}${recommendedRow ? ' is-recommended' : ''}`}
        onMouseMove={() => { if (!disabled && idx !== activeCursor) setCursor(idx); }}
        onClick={() => choose(it)}
      >
        <div className="picker-row-main">
          <PickerRowIcon item={it} />
          <div className="picker-row-text">
            <div className="picker-row-head">
              <span className="picker-row-title">{highlightText(it.title, query)}</span>
              {it.badges && it.badges.length > 0 && (
                <span className="picker-row-badges">
                  {it.badges.map((b, i) => (
                    <span key={i} className={`mini-tag mini-${b.tone ?? 'neutral'} picker-badge`}>
                      {badgeIconFor(b.label)}
                      {b.label}
                    </span>
                  ))}
                </span>
              )}
              {extras.costLabel && <span className="picker-cost-chip">{highlightText(extras.costLabel, query)}</span>}
            </div>
            {it.subtitle && <div className="picker-row-sub">{highlightText(it.subtitle, query)}</div>}
            {(descTitle || descText) && (
              <div className="picker-row-desc">
                {descTitle && (
                  <div className="picker-row-trait-head">
                    <span className="picker-row-trait-kicker">Innate</span>
                    <span className="picker-row-trait-name">{highlightText(descTitle, query)}</span>
                  </div>
                )}
                {descText && <div className="picker-row-desc-text">{renderRichText(descText, query)}</div>}
              </div>
            )}
            {why && (
              <div className="picker-row-why">
                {recommendedRow && <Sparkles size={11} aria-hidden="true" />}
                <span>{highlightText(why, query)}</span>
              </div>
            )}
          </div>
        </div>
        <div className="picker-row-side">
          {it.meta && <span className="picker-row-meta">{it.meta}</span>}
          {selected && <span className="picker-check" aria-hidden="true"><Check size={15} /></span>}
        </div>
      </button>
    );
  };

  const layout = (
    <div className={`picker-layout${wide && sidePanel ? ' is-wide' : ''}`}>
      <div className="picker-main">
        <div className="picker-controls">
          <div className="picker-search-row">
            <div className="search-field picker-search-field">
              <Search size={17} aria-hidden="true" />
              <input
                ref={inputRef}
                type="search"
                role="combobox"
                aria-expanded={open}
                aria-controls={listId}
                aria-autocomplete="list"
                aria-activedescendant={activeCursor >= 0 ? rowDomId(activeCursor) : undefined}
                value={query}
                onChange={(e) => applyQuery(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder={placeholder}
                aria-label={placeholder}
                autoComplete="off"
                spellCheck={false}
              />
              {query && (
                <button
                  type="button"
                  className="search-clear picker-search-clear"
                  onClick={() => { applyQuery(''); inputRef.current?.focus(); }}
                  aria-label="Clear search"
                >
                  <X size={14} />
                </button>
              )}
            </div>
            {searching && (
              <span className="picker-relevance-chip" data-relevance="auto">
                <Sparkles size={12} aria-hidden="true" />
                Auto: Relevance{tieSortLabel ? ` · ties: ${tieSortLabel}` : ''}
                <span className="sr-only"> Search results are sorted by relevance first; the selected sort breaks ties.</span>
              </span>
            )}
          </div>

          {headerExtra ? <div className="picker-header-extra">{headerExtra}</div> : null}

          {showQuickRow && (
            <div className="chip-row picker-quick" role="group" aria-label="Quick filters">
              <button
                type="button"
                className={`chip${quickIds.length === 0 ? ' is-active' : ''}`}
                aria-pressed={quickIds.length === 0}
                onClick={() => applyQuickIds([])}
              >
                All <span className="chip-count">{baseItems.length}</span>
              </button>
              {(quickFilters ?? []).map((qf) => {
                const active = quickIds.includes(qf.id);
                return (
                  <button
                    key={qf.id}
                    type="button"
                    className={`chip${active ? ' is-active' : ''} picker-quick-chip`}
                    aria-pressed={active}
                    onClick={() => toggleQuick(qf.id)}
                  >
                    {qf.label} <span className="chip-count">{quickCounts[qf.id] ?? 0}</span>
                    {qf.title && qf.title !== qf.label ? <span className="sr-only"> — {qf.title}</span> : null}
                  </button>
                );
              })}
              {recommendedItems.length > 0 && !(quickFilters ?? []).some((f) => f.id === RECOMMENDED_FILTER) && (
                <button
                  type="button"
                  className={`chip picker-recommended-chip${quickIds.includes(RECOMMENDED_FILTER) ? ' is-active' : ''}`}
                  aria-pressed={quickIds.includes(RECOMMENDED_FILTER)}
                  onClick={() => toggleQuick(RECOMMENDED_FILTER)}
                >
                  Recommended{recommendedConfig?.heuristic ? ' (heuristic)' : ''} <span className="chip-count">{recommendedCount}</span>
                  <span className="sr-only"> — {recommendedConfig?.heuristic ? 'Heuristic recommended spells for this slot' : 'Recommended spells for this slot'}</span>
                </button>
              )}
              {recentKey && recents.length > 0 && (
                <button
                  type="button"
                  className={`chip${quickIds.includes(RECENT_FILTER) ? ' is-active' : ''}`}
                  aria-pressed={quickIds.includes(RECENT_FILTER)}
                  onClick={() => toggleQuick(RECENT_FILTER)}
                >
                  Recent <span className="chip-count">{recentCount}</span>
                  <span className="sr-only"> — Recently chosen in this picker</span>
                </button>
              )}
            </div>
          )}

          {(hasFacets || hasSort) && (
            <div className="picker-tools">
              {hasFacets && (
                <button
                  type="button"
                  className={`chip picker-more-toggle${moreOpen ? ' is-active' : ''}`}
                  aria-expanded={moreOpen}
                  aria-controls={morePanelId}
                  onClick={() => setMoreOpen((v) => !v)}
                >
                  <SlidersHorizontal size={12} aria-hidden="true" />
                  More filters{facetActiveCount > 0 ? ` (${facetActiveCount})` : ''}
                  <ChevronDown size={12} aria-hidden="true" className={moreOpen ? 'is-open' : undefined} />
                </button>
              )}
              {hasSort && (
                <label className="picker-select picker-sort">
                  <span className="picker-select-label">Sort</span>
                  <select
                    className="select select-sm"
                    value={displayedSort}
                    aria-label="Sort results"
                    onChange={(e) => applySort(e.target.value)}
                  >
                    {sortChoices.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                  </select>
                </label>
              )}
            </div>
          )}

          {hasFacets && moreOpen && (
            <div id={morePanelId} className="picker-more-panel codex-more-panel" role="group" aria-label="More filters">
              {(facets ?? []).map((fg) => {
                const selected = facetSelection[fg.id] ?? [];
                return (
                  <div className="picker-facet-group" key={fg.id} role="group" aria-label={fg.label}>
                    <span className="picker-facet-label">{fg.label}</span>
                    <div className="picker-facet-options">
                      {fg.options.map((opt) => {
                        const active = selected.includes(opt.id);
                        const count = facetCounts[fg.id]?.[opt.id] ?? opt.count ?? 0;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            className={`chip picker-facet-chip${active ? ' is-active' : ''}`}
                            aria-pressed={active}
                            onClick={() => toggleFacet(fg.id, opt.id)}
                          >
                            {opt.label} <span className="chip-count">{count}</span>
                            {opt.title && opt.title !== opt.label ? <span className="sr-only"> — {opt.title}</span> : null}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {selectFilters && selectFilters.length > 0 && (
            <div className="picker-selects">
              {selectFilters.map((sf) => {
                const value = selectValues[sf.id] ?? selectDefaults[sf.id] ?? ALL;
                return (
                  <label className="picker-select" key={sf.id}>
                    <span className="picker-select-label">{sf.label}</span>
                    <select
                      className="select select-sm"
                      value={value}
                      aria-label={sf.label}
                      onChange={(e) => applySelect(sf.id, e.target.value)}
                    >
                      {sf.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  </label>
                );
              })}
            </div>
          )}

          {!hideGroups && groups.length > 1 && (
            <div className="chip-row picker-groups" role="group" aria-label="Filter by group">
              <button type="button" aria-pressed={group === ALL} className={`chip${group === ALL ? ' is-active' : ''}`} onClick={() => { applyGroup(ALL); inputRef.current?.focus(); }}>
                {groupFilterLabel} <span className="chip-count">{items.length}</span>
              </button>
              {groups.map(([g, n]) => (
                <button key={g} type="button" aria-pressed={group === g} className={`chip${group === g ? ' is-active' : ''}`} onClick={() => { applyGroup(g); inputRef.current?.focus(); }}>
                  {g} <span className="chip-count">{n}</span>
                </button>
              ))}
            </div>
          )}

          <div className="picker-status">
            <span className="picker-count" aria-live="polite">{countText}</span>
            {defaultHidden && hiddenCount > 0 && (
              <button
                type="button"
                className={`chip picker-hidden-toggle${showHidden ? ' is-active' : ''}`}
                aria-pressed={showHidden}
                onClick={toggleHidden}
              >
                {showHidden ? 'Hide' : 'Show'} {defaultHidden.label} <span className="chip-count">{hiddenCount}</span>
                {!showHidden ? <span className="sr-only"> (hidden by default)</span> : null}
              </button>
            )}
            <span className="picker-hint">↑↓ to move · Enter to choose · Esc to close</span>
            <span className="picker-status-links">
              {filtersActive && (
                <button type="button" className="link-btn" onClick={resetFilters}>Reset filters ({activeFilterCount})</button>
              )}
              {allowClear && (
                <button type="button" className="link-btn" onClick={() => { onClear?.(); onClose(); }}>Clear selection</button>
              )}
            </span>
          </div>
        </div>

        {contextBanner ? <div className="picker-context">{contextBanner}</div> : null}

        <div
          className="picker-list"
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label={title}
          aria-activedescendant={activeCursor >= 0 ? rowDomId(activeCursor) : undefined}
          onScroll={(e) => {
            const el = e.currentTarget;
            if (visibleMain.length < mainList.length && el.scrollHeight - el.scrollTop - el.clientHeight < 220) {
              setVisibleCount((c) => Math.min(mainList.length, c + page));
            }
          }}
        >
          {pinnedRows.length > 0 && (
            <div className="picker-pinned" aria-label={pinnedTitle}>
              <div className="picker-pinned-head">
                <span className="picker-pinned-title">
                  <Sparkles size={12} aria-hidden="true" />
                  {pinnedTitle}
                </span>
                {recommendedConfig?.heuristic && <span className="mini-tag mini-violet">Heuristic</span>}
                <span className="picker-pinned-count">{pinnedRows.length} pinned</span>
              </div>
              {pinnedRows.map((it, pIdx) => renderRow(it, pIdx, {
                pinned: true,
                why: pinnedReasons[it.id] ?? pickerItemExtra(it).why,
              }))}
            </div>
          )}

          {visibleCountTotal === 0 && (
            <div className="picker-empty">
              <EmptyDiorama
                compact
                title={emptyText}
                line={filtersActive ? 'Try a different search or reset the active filters.' : undefined}
                embers={6}
                actions={filtersActive ? (
                  <button type="button" className="btn btn-secondary btn-sm" onClick={resetFilters}>Reset filters ({activeFilterCount})</button>
                ) : undefined}
              />
            </div>
          )}
          {visibleMain.map((it, i) => renderRow(it, pinnedRows.length + i))}
          {hasMore && (
            <div className="picker-more">
              <span>Showing {visibleCountTotal} of {totalResults}</span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setVisibleCount((c) => Math.min(mainList.length, c + page))}
              >
                Show {Math.min(page, mainList.length - visibleMain.length)} more
              </button>
            </div>
          )}
        </div>

        {(footerExtra || (onUseNext && activeItem)) && (
          <div className="picker-footer-extra">
            {footerExtra}
            {onUseNext && activeItem && (
              <button
                type="button"
                className="btn btn-secondary btn-sm picker-use-next"
                disabled={disabledAt(activeItem)}
                onClick={() => useNext(activeItem)}
              >
                Use &amp; choose next<span className="sr-only">: Use {activeItem.title} and choose the next target</span>
              </button>
            )}
          </div>
        )}
      </div>
      {wide && sidePanel && (
        <aside className="picker-side" aria-label="Preview">
          {sidePanel(activeItem)}
        </aside>
      )}
    </div>
  );

  const modalNode = (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      size="lg"
      className={`picker-modal${wide ? ' picker-modal-wide' : ''}${dense ? ' is-compact' : ''}`}
      bodyClassName="picker-body"
    >
      {targetBar ? <div className="picker-targetbar">{targetBar}</div> : null}
      {layout}
    </Modal>
  );
  // Portal to <body> so transformed page-transition ancestors never become the
  // containing block for the fixed modal overlay.
  if (typeof document === 'undefined') return modalNode;
  return createPortal(modalNode, document.body);
}

/** Exported for callers that want to annotate statless rows the same way the workbench pickers do. */
export { isStatlessPickerItem };

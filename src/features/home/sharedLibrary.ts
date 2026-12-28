/**
 * Pure helpers for the Shared builds library tab (Workstream H).
 *
 * Built for volume (hundreds/thousands of approved builds): search text + party classes are
 * precomputed once per record, filters are simple string checks, pagination bounds the number
 * of rendered rows to one page, and list state round-trips through URL query params.
 */
import type { DataIndexes, SharedBuildRecord } from '../../lib/types';
import type { PendingSubmission } from '../../lib/iruApi';
import { sharedSpecLabel } from '../../lib/sharedBuilds';
import { SHARED_SORT_OPTIONS, tagLabel, type SharedSort } from './communityHelpers';

/** Rows rendered per page in the Shared library (Approved, All, and pending buckets). */
export const SHARED_PAGE_SIZE = 30;

/** Canonical party class order used by the Class filter. */
export const SHARED_CLASS_NAMES = ['Chaos', 'Death', 'Life', 'Nature', 'Sorcery'] as const;

const CLASS_ORDER: readonly string[] = SHARED_CLASS_NAMES;

export interface SharedCreditInfo {
  name: string;
  source: 'author' | 'credit' | 'unknown';
}

/** Credit display hook: author first, then legacy credit, then an explicit unknown label. */
export function sharedRecordCredit(rec: Pick<SharedBuildRecord, 'author' | 'credit'>): SharedCreditInfo {
  const author = String(rec?.author ?? '').trim();
  if (author) return { name: author, source: 'author' };
  const credit = String(rec?.credit ?? '').trim();
  if (credit) return { name: credit, source: 'credit' };
  return { name: 'Unknown submitter', source: 'unknown' };
}

export interface SharedLibraryFilters {
  query: string;
  spec: string;
  stage: string;
  klass: string;
}

export interface SharedViewState extends SharedLibraryFilters {
  sort: SharedSort;
  page: number;
}

export interface SharedLibraryEntry {
  rec: SharedBuildRecord;
  /** Lowercased haystack: title, spec, stage, submitter, tags, text, creature names, classes, RD. */
  searchText: string;
  /** Party classes (primary + fusion creatures), canonical order. */
  classes: string[];
}

type ClassSlot = { creatureId?: string | null; fusionId?: string | null };

/** Party creature classes from any party-slot shape (`creatureId`/`fusionId`). */
export function partyClassesFromSlots(
  party: readonly ClassSlot[] | null | undefined,
  index: DataIndexes | null | undefined,
): string[] {
  if (!Array.isArray(party) || !index?.creatureById) return [];
  const found = new Set<string>();
  for (const slot of party) {
    if (!slot) continue;
    for (const id of [slot.creatureId, slot.fusionId]) {
      if (!id) continue;
      const klass = index.creatureById.get(id)?.klass;
      if (klass) found.add(klass);
    }
  }
  return sortClasses(found);
}

function sortClasses(classes: Iterable<string>): string[] {
  return [...new Set(classes)].sort((a, b) => {
    const ai = CLASS_ORDER.indexOf(a);
    const bi = CLASS_ORDER.indexOf(b);
    return (ai === -1 ? CLASS_ORDER.length : ai) - (bi === -1 ? CLASS_ORDER.length : bi) || a.localeCompare(b);
  });
}

export function sharedRecordClasses(rec: Pick<SharedBuildRecord, 'build'>, index: DataIndexes | null | undefined): string[] {
  return partyClassesFromSlots(rec?.build?.party ?? [], index);
}

export function pendingPreviewClasses(item: PendingSubmission | null | undefined, index: DataIndexes | null | undefined): string[] {
  return partyClassesFromSlots(item?.preview?.party ?? [], index);
}

/** Precomputed haystack for one shared record (case-insensitive). */
export function computeSharedRecordSearchText(rec: SharedBuildRecord, index: DataIndexes | null | undefined): string {
  const names = (rec.build?.party ?? [])
    .flatMap((slot) => [slot?.creatureId, slot?.fusionId].map((id) => (id ? index?.creatureById?.get(id)?.name ?? '' : '')))
    .join(' ');
  const classes = sharedRecordClasses(rec, index).join(' ');
  const tagLabels = (rec.tags ?? []).map((tag) => tagLabel(tag)).join(' ');
  return [
    rec.name,
    rec.buildName,
    rec.author,
    rec.credit,
    sharedSpecLabel(rec),
    rec.stage,
    rec.stageLabel,
    rec.rd != null ? `rd ${rec.rd}` : '',
    rec.description,
    rec.whenToUse,
    rec.mandatory,
    rec.gate,
    rec.weakness,
    rec.setup,
    rec.turnOrder,
    rec.macros,
    rec.statPriorities,
    rec.matchups,
    rec.changelog,
    rec.anointNotes,
    rec.relicNotes,
    rec.reviewer,
    (rec.tags ?? []).join(' '),
    tagLabels,
    (rec.contentWarnings ?? []).join(' '),
    names,
    classes,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

const entryCache = new WeakMap<SharedBuildRecord, { index: DataIndexes | null | undefined; entry: SharedLibraryEntry }>();

/** Per-record search text + classes, cached by object identity and index reference. */
export function sharedLibraryEntry(rec: SharedBuildRecord, index: DataIndexes | null | undefined): SharedLibraryEntry {
  const cached = entryCache.get(rec);
  if (cached && cached.index === index) return cached.entry;
  const entry: SharedLibraryEntry = {
    rec,
    searchText: computeSharedRecordSearchText(rec, index),
    classes: sharedRecordClasses(rec, index),
  };
  entryCache.set(rec, { index, entry });
  return entry;
}

export function buildSharedLibraryEntries(
  records: readonly SharedBuildRecord[],
  index: DataIndexes | null | undefined,
): SharedLibraryEntry[] {
  const out: SharedLibraryEntry[] = [];
  for (const rec of records ?? []) {
    if (rec && typeof rec === 'object') out.push(sharedLibraryEntry(rec, index));
  }
  return out;
}

/**
 * Filter approved-library entries: specialization, stage/era, party class and multi-term
 * search (every whitespace-separated term must appear in the precomputed haystack).
 */
export function filterSharedLibraryEntries(
  entries: readonly SharedLibraryEntry[],
  filters: SharedLibraryFilters,
): SharedLibraryEntry[] {
  const spec = String(filters?.spec ?? '').trim();
  const stage = String(filters?.stage ?? '').trim();
  const klass = String(filters?.klass ?? '').trim();
  const tokens = String(filters?.query ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const specActive = spec.length > 0 && spec !== 'all';
  const stageActive = stage.length > 0 && stage !== 'all';
  const classActive = klass.length > 0 && klass !== 'all';
  return entries.filter((entry) => {
    const rec = entry.rec;
    if (specActive && sharedSpecLabel(rec) !== spec) return false;
    if (stageActive && rec.stage !== stage) return false;
    if (classActive && !entry.classes.includes(klass)) return false;
    if (tokens.length > 0 && !tokens.every((token) => entry.searchText.includes(token))) return false;
    return true;
  });
}

export interface SharedClassOption {
  name: string;
  count: number;
}

/** Class filter options with counts across approved entries and pending previews. */
export function sharedClassOptions(
  entries: readonly SharedLibraryEntry[],
  pending: readonly PendingSubmission[],
  index: DataIndexes | null | undefined,
): SharedClassOption[] {
  const counts = new Map<string, number>();
  for (const entry of entries) {
    for (const klass of entry.classes) counts.set(klass, (counts.get(klass) ?? 0) + 1);
  }
  for (const item of pending) {
    for (const klass of pendingPreviewClasses(item, index)) counts.set(klass, (counts.get(klass) ?? 0) + 1);
  }
  return sortClasses(counts.keys()).map((name) => ({ name, count: counts.get(name) ?? 0 }));
}

// ---------------------------------------------------------------------------
// Pagination
// ---------------------------------------------------------------------------

export interface SharedPageSlice<T> {
  /** Clamped current page (1-based; 1 when the list is empty). */
  page: number;
  pageSize: number;
  /** Total pages (0 when the list is empty). */
  pageCount: number;
  total: number;
  /** 0-based slice bounds. */
  start: number;
  end: number;
  /** 1-based display range; both 0 when empty. */
  from: number;
  to: number;
  items: T[];
}

export function sharedPageCount(total: number, pageSize = SHARED_PAGE_SIZE): number {
  const size = Math.max(1, Math.floor(pageSize) || SHARED_PAGE_SIZE);
  const count = Math.max(0, Math.floor(total));
  return count === 0 ? 0 : Math.ceil(count / size);
}

export function clampSharedPage(page: number, total: number, pageSize = SHARED_PAGE_SIZE): number {
  const pages = sharedPageCount(total, pageSize);
  if (pages === 0) return 1;
  const n = Number.isFinite(page) ? Math.floor(page) : 1;
  return Math.min(Math.max(1, n), pages);
}

/** Bounded slice for one page; out-of-range pages clamp to the first/last page. */
export function sharedPageSlice<T>(items: readonly T[], page: number, pageSize = SHARED_PAGE_SIZE): SharedPageSlice<T> {
  const list = Array.isArray(items) ? items : [];
  const size = Math.max(1, Math.floor(pageSize) || SHARED_PAGE_SIZE);
  const total = list.length;
  const pageCount = sharedPageCount(total, size);
  const safePage = clampSharedPage(page, total, size);
  if (total === 0) {
    return { page: 1, pageSize: size, pageCount: 0, total: 0, start: 0, end: 0, from: 0, to: 0, items: [] };
  }
  const start = (safePage - 1) * size;
  const end = Math.min(total, start + size);
  return {
    page: safePage,
    pageSize: size,
    pageCount,
    total,
    start,
    end,
    from: start + 1,
    to: end,
    items: list.slice(start, end),
  };
}

/** Compact page-number window: first/last always, current ± siblings, ellipses for gaps. */
export function sharedPageNumbers(current: number, pageCount: number, siblings = 1): (number | 'ellipsis')[] {
  const pages = Math.max(0, Math.floor(pageCount));
  if (pages === 0) return [];
  const cur = Math.min(Math.max(1, Math.floor(current) || 1), pages);
  const sib = Math.max(0, Math.floor(siblings));
  const edgeCount = sib * 2 + 3;
  const totalSlots = sib * 2 + 5;
  if (pages <= totalSlots) return Array.from({ length: pages }, (_, i) => i + 1);
  if (cur <= edgeCount - 1) {
    const out: (number | 'ellipsis')[] = [];
    for (let p = 1; p <= totalSlots - 2; p += 1) out.push(p);
    out.push('ellipsis', pages);
    return out;
  }
  if (cur >= pages - (edgeCount - 2)) {
    const out: (number | 'ellipsis')[] = [1, 'ellipsis'];
    for (let p = pages - (totalSlots - 2) + 1; p <= pages; p += 1) out.push(p);
    return out;
  }
  const out: (number | 'ellipsis')[] = [1, 'ellipsis'];
  for (let p = cur - sib; p <= cur + sib; p += 1) out.push(p);
  out.push('ellipsis', pages);
  return out;
}

// ---------------------------------------------------------------------------
// URL state
// ---------------------------------------------------------------------------

export const SHARED_VIEW_PARAM_KEYS = ['q', 'spec', 'stage', 'class', 'sort', 'page'] as const;

const SHARED_SORT_IDS = new Set<string>(SHARED_SORT_OPTIONS.map((option) => option.id));

function isSharedSortId(value: string | null | undefined): value is SharedSort {
  return typeof value === 'string' && SHARED_SORT_IDS.has(value);
}

function positiveIntParam(raw: string | null): number {
  if (!raw) return 1;
  const n = Number(raw);
  if (!Number.isFinite(n)) return 1;
  const page = Math.floor(n);
  return page >= 1 ? page : 1;
}

export function readSharedViewParams(params: URLSearchParams | null | undefined): SharedViewState {
  const get = (key: string): string | null => {
    try {
      return params?.get(key) ?? null;
    } catch {
      return null;
    }
  };
  const sortRaw = get('sort');
  return {
    query: get('q') ?? '',
    spec: (get('spec') ?? '').trim() || 'all',
    stage: (get('stage') ?? '').trim() || 'all',
    klass: (get('class') ?? '').trim() || 'all',
    sort: isSharedSortId(sortRaw) ? sortRaw : 'default',
    page: positiveIntParam(get('page')),
  };
}

/**
 * Apply the Shared view state to a copy of the current query params. While on the Shared tab
 * non-default values are written (shareable/bookmarkable URLs); on other tabs the Shared
 * params are removed. Returns a new URLSearchParams (never mutates `prev`).
 */
export function applySharedViewToParams(
  prev: URLSearchParams | string,
  view: Partial<SharedViewState> | null | undefined,
  active: boolean,
): URLSearchParams {
  const next = new URLSearchParams(typeof prev === 'string' ? prev : prev ? prev.toString() : '');
  if (!active) {
    for (const key of SHARED_VIEW_PARAM_KEYS) next.delete(key);
    return next;
  }
  const query = String(view?.query ?? '').trim();
  if (query) next.set('q', query);
  else next.delete('q');
  const spec = String(view?.spec ?? '').trim();
  if (spec && spec !== 'all') next.set('spec', spec);
  else next.delete('spec');
  const stage = String(view?.stage ?? '').trim();
  if (stage && stage !== 'all') next.set('stage', stage);
  else next.delete('stage');
  const klass = String(view?.klass ?? '').trim();
  if (klass && klass !== 'all') next.set('class', klass);
  else next.delete('class');
  const sort = String(view?.sort ?? 'default');
  if (sort && sort !== 'default' && isSharedSortId(sort)) next.set('sort', sort);
  else next.delete('sort');
  const page = Number.isFinite(Number(view?.page)) ? Math.floor(Number(view?.page)) : 1;
  if (page > 1) next.set('page', String(page));
  else next.delete('page');
  return next;
}

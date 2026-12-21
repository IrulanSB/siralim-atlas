import type { AppData, Creature, DataIndexes } from '../../lib/types';
import { creatureThemeIds } from '../../lib/pickerUtils';
import { formatNumber } from '../../lib/format';
import type {
  FusionApplyResult, FusionDraft, FusionPairOrder, FusionPreview, FusionSeatRef, FusionSeatRole,
} from '../../lib/fusionPlan';
import { FUSION_PAIR_COUNT, seatCounts } from '../../lib/fusionPlan';

// ---------------------------------------------------------------------------
// Labels, seat ordering and move/auto-advance helpers
// ---------------------------------------------------------------------------

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function pairLabel(pairIndex: number): string {
  return `Pair ${pad2(pairIndex + 1)}`;
}

export function slotLabel(pairIndex: number): string {
  return `Slot ${pad2(pairIndex + 1)}`;
}

export function seatRoleLabel(role: FusionSeatRole): string {
  return role === 'primary' ? 'Primary' : 'Fusion partner';
}

/** e.g. "Pair 01 · Primary" */
export function seatLabel(ref: FusionSeatRef): string {
  return `${pairLabel(ref.pairIndex)} · ${seatRoleLabel(ref.role)}`;
}

/** e.g. "Pair 01 Primary" (for aria labels) */
export function seatAriaLabel(ref: FusionSeatRef): string {
  return `${pairLabel(ref.pairIndex)} ${ref.role === 'primary' ? 'primary' : 'fusion partner'}`;
}

export function seatKey(ref: FusionSeatRef): string {
  return `${ref.pairIndex}:${ref.role}`;
}

export function parseSeatKey(key: string): FusionSeatRef | null {
  const [pairRaw, roleRaw] = key.split(':');
  const pairIndex = Number(pairRaw);
  if (!Number.isInteger(pairIndex) || pairIndex < 0 || pairIndex >= FUSION_PAIR_COUNT) return null;
  if (roleRaw !== 'primary' && roleRaw !== 'partner') return null;
  return { pairIndex, role: roleRaw };
}

export function sameSeat(a: FusionSeatRef | null | undefined, b: FusionSeatRef | null | undefined): boolean {
  return !!a && !!b && a.pairIndex === b.pairIndex && a.role === b.role;
}

/**
 * The twelve seats in the chosen seat order. `primaries-first` lists all six primaries then all
 * six partners; `pair-by-pair` lists primary/partner for pair 0, then pair 1, etc.
 */
export function orderedSeats(order: FusionPairOrder): FusionSeatRef[] {
  const seats: FusionSeatRef[] = [];
  if (order === 'pair-by-pair') {
    for (let pairIndex = 0; pairIndex < FUSION_PAIR_COUNT; pairIndex += 1) {
      seats.push({ pairIndex, role: 'primary' }, { pairIndex, role: 'partner' });
    }
    return seats;
  }
  for (let pairIndex = 0; pairIndex < FUSION_PAIR_COUNT; pairIndex += 1) {
    seats.push({ pairIndex, role: 'primary' });
  }
  for (let pairIndex = 0; pairIndex < FUSION_PAIR_COUNT; pairIndex += 1) {
    seats.push({ pairIndex, role: 'partner' });
  }
  return seats;
}

export function seatValue(draft: FusionDraft, ref: FusionSeatRef): string | null {
  const pair = draft.pairs?.[ref.pairIndex];
  if (!pair) return null;
  return ref.role === 'primary' ? pair.primary : pair.partner;
}

/**
 * Next empty, fillable seat strictly after `from` in the chosen seat order (wraps around once).
 * Partner seats are only fillable when their primary seat is occupied. Returns null when every
 * fillable seat is taken; pass `from = null` to start at the beginning of the order.
 */
export function nextEmptySeat(
  draft: FusionDraft,
  order: FusionPairOrder,
  from: FusionSeatRef | null,
): FusionSeatRef | null {
  const seats = orderedSeats(order);
  const fillable = (ref: FusionSeatRef): boolean => {
    const pair = draft.pairs?.[ref.pairIndex] ?? { primary: null, partner: null };
    if (ref.role === 'primary') return !pair.primary;
    return !!pair.primary && !pair.partner;
  };
  const start = from ? seats.findIndex((s) => sameSeat(s, from)) : -1;
  for (let step = 1; step <= seats.length; step += 1) {
    const idx = ((start + step) % seats.length + seats.length) % seats.length;
    const ref = seats[idx];
    if (fillable(ref)) return ref;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Draft usage + roster grouping
// ---------------------------------------------------------------------------

export interface DraftUsageCounts {
  seats: Record<string, number>;
  roster: Record<string, number>;
  total: Record<string, number>;
}

/** Multiplicity counts for every draft creature id across seats and the roster tray. */
export function draftUsage(draft: FusionDraft): DraftUsageCounts {
  const seats = seatCounts(draft);
  const roster: Record<string, number> = {};
  for (const id of Array.isArray(draft.roster) ? draft.roster : []) {
    if (typeof id !== 'string' || !id) continue;
    roster[id] = (roster[id] ?? 0) + 1;
  }
  const total: Record<string, number> = { ...seats };
  for (const [id, count] of Object.entries(roster)) {
    total[id] = (total[id] ?? 0) + count;
  }
  return { seats, roster, total };
}

/** Group duplicate roster ids into first-seen-order tokens with multiplicity. */
export function groupRoster(roster: readonly string[] | null | undefined): { id: string; count: number }[] {
  const out: { id: string; count: number }[] = [];
  const indexById = new Map<string, number>();
  for (const id of Array.isArray(roster) ? roster : []) {
    if (typeof id !== 'string' || !id) continue;
    const existing = indexById.get(id);
    if (existing === undefined) {
      indexById.set(id, out.length);
      out.push({ id, count: 1 });
    } else {
      out[existing].count += 1;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Creature library: filter / sort
// ---------------------------------------------------------------------------

export const FUSION_CLASSES = ['Chaos', 'Death', 'Life', 'Nature', 'Sorcery'] as const;
export const FUSION_LIBRARY_INITIAL_LIMIT = 60;
export const FUSION_LIBRARY_MORE_STEP = 120;

export type FusionLibrarySort = 'name' | 'total' | 'health' | 'realm';
export type FusionLibraryUsage = 'all' | 'in-plan' | 'unused';

export interface FusionLibraryFilters {
  query: string;
  klass: string;
  family: string;
  theme: string;
  usage: FusionLibraryUsage;
  sort: FusionLibrarySort;
}

export const DEFAULT_FUSION_FILTERS: FusionLibraryFilters = {
  query: '',
  klass: '',
  family: '',
  theme: '',
  usage: 'all',
  sort: 'name',
};

export interface CreatureLibraryEntry {
  creature: Creature;
  themeIds: string[];
  haystack: string;
  total: number;
  health: number;
  realmDepth: number | null;
}

/** Precompute search text, themes and sort metrics once per data snapshot. */
export function buildCreatureLibrary(data: AppData, index: DataIndexes): CreatureLibraryEntry[] {
  return data.creatures.map((creature) => {
    const trait = index.traitById.get(creature.traitId);
    const themeIds = creatureThemeIds(`${creature.traitName ?? ''} ${trait?.text ?? ''}`, creature);
    const haystack = [
      creature.name,
      creature.klass,
      creature.family,
      creature.race,
      creature.traitName,
      trait?.name ?? '',
      creature.isNew2_0 ? '2.0 new' : '',
    ].join(' ').toLowerCase();
    return {
      creature,
      themeIds,
      haystack,
      total: creature.baseStats?.total ?? 0,
      health: creature.baseStats?.health ?? 0,
      realmDepth: typeof creature.realmDepth === 'number' && Number.isFinite(creature.realmDepth)
        ? creature.realmDepth
        : null,
    };
  });
}

function compareNames(a: CreatureLibraryEntry, b: CreatureLibraryEntry): number {
  return a.creature.name.localeCompare(b.creature.name, undefined, { sensitivity: 'base' })
    || a.creature.name.localeCompare(b.creature.name)
    || a.creature.id.localeCompare(b.creature.id);
}

function compareNumericDesc(a: number, b: number): number {
  return b - a;
}

function compareRealm(a: CreatureLibraryEntry, b: CreatureLibraryEntry): number {
  const ar = a.realmDepth;
  const br = b.realmDepth;
  if (ar == null && br == null) return 0;
  if (ar == null) return 1;
  if (br == null) return -1;
  return ar - br;
}

/** Search name/trait/class/family/race, apply class/family/theme/usage filters and sort. */
export function filterCreatureLibrary(
  entries: readonly CreatureLibraryEntry[],
  filters: FusionLibraryFilters,
  inPlanIds: ReadonlySet<string>,
): CreatureLibraryEntry[] {
  const terms = filters.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const klass = filters.klass.trim();
  const family = filters.family.trim();
  const theme = filters.theme.trim();
  const out = entries.filter((entry) => {
    if (terms.length > 0 && !terms.every((term) => entry.haystack.includes(term))) return false;
    if (klass && entry.creature.klass !== klass) return false;
    if (family && entry.creature.family !== family) return false;
    if (theme && !entry.themeIds.includes(theme)) return false;
    if (filters.usage === 'in-plan' && !inPlanIds.has(entry.creature.id)) return false;
    if (filters.usage === 'unused' && inPlanIds.has(entry.creature.id)) return false;
    return true;
  });
  out.sort((a, b) => {
    switch (filters.sort) {
      case 'total': return compareNumericDesc(a.total, b.total) || compareNames(a, b);
      case 'health': return compareNumericDesc(a.health, b.health) || compareNames(a, b);
      case 'realm': return compareRealm(a, b) || compareNames(a, b);
      case 'name':
      default: return compareNames(a, b);
    }
  });
  return out;
}

export function creatureFamilyOptions(data: AppData): string[] {
  const families = new Set<string>();
  for (const c of data.creatures) {
    if (c.family) families.add(c.family);
  }
  return [...families].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }) || a.localeCompare(b));
}

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

/** Signed number with ASCII sign and thousands separators: +12, -4, 0. */
export function formatDelta(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—';
  if (n > 0) return `+${formatNumber(n)}`;
  if (n < 0) return `-${formatNumber(Math.abs(n))}`;
  return '0';
}

export function deltaClass(n: number | null | undefined): 'is-pos' | 'is-neg' | 'is-zero' {
  if (n == null || !Number.isFinite(n) || n === 0) return 'is-zero';
  return n > 0 ? 'is-pos' : 'is-neg';
}

/** Footer summary, e.g. "2 changes · 1 warning". */
export function formatDraftSummary(changedCount: number, warningCount: number): string {
  const c = Math.max(0, Math.round(Number.isFinite(changedCount) ? changedCount : 0));
  const w = Math.max(0, Math.round(Number.isFinite(warningCount) ? warningCount : 0));
  return `${c} change${c === 1 ? '' : 's'} · ${w} warning${w === 1 ? '' : 's'}`;
}

/** One-line summary passed to the parent's toast/undo notice. */
export function formatApplyToastSummary(changedCount: number, warningCount: number): string {
  const c = Math.max(0, Math.round(Number.isFinite(changedCount) ? changedCount : 0));
  const w = Math.max(0, Math.round(Number.isFinite(warningCount) ? warningCount : 0));
  return `Updated ${c} slot${c === 1 ? '' : 's'} from the Fusion Board${w > 0 ? ` (${w} warning${w === 1 ? '' : 's'})` : ''}.`;
}

export function previewWarningCount(preview: Pick<FusionPreview, 'gemClassWarnings' | 'traitConflicts'>): number {
  return preview.gemClassWarnings.length + preview.traitConflicts.length;
}

/** One-line description of a pair preview for aria-live summaries. */
export function pairPreviewSummary(
  preview: FusionPreview,
  primaryName?: string | null,
  partnerName?: string | null,
): string {
  if (!preview.primaryId) return 'Empty pair.';
  const pName = primaryName ?? preview.primaryName ?? preview.primaryId;
  const qName = partnerName ?? preview.partnerName ?? preview.partnerId ?? 'partner';
  const eff = preview.effectiveClass ?? 'unknown class';
  const warns = previewWarningCount(preview);
  const warnText = `${warns} preview warning${warns === 1 ? '' : 's'}`;
  if (!preview.partnerId) {
    return `${pName} as ${eff}; no fusion partner yet; ${warnText}.`;
  }
  const was = preview.classChanged && preview.primaryClass ? ` (was ${preview.primaryClass})` : '';
  return `${pName} fused with ${qName} → ${eff} class${was}, total stats ${formatDelta(preview.totalDelta)}, ${warnText}.`;
}

export interface ApplyOverwriteSummary {
  primaryReplacements: FusionApplyResult['changes'];
  primaryClearances: FusionApplyResult['changes'];
  hasPrimaryOverwrite: boolean;
}

/**
 * Existing non-empty primaries that change on apply: either replaced by another creature or
 * cleared to an empty slot. Used to gate the confirmation panel before writing the build.
 */
export function applyOverwriteSummary(apply: Pick<FusionApplyResult, 'changes'>): ApplyOverwriteSummary {
  const changedExisting = apply.changes.filter((c) => c.primaryChanged && !!c.fromCreatureId);
  const primaryReplacements = changedExisting.filter((c) => !!c.toCreatureId);
  const primaryClearances = changedExisting.filter((c) => !c.toCreatureId);
  return {
    primaryReplacements,
    primaryClearances,
    hasPrimaryOverwrite: changedExisting.length > 0,
  };
}

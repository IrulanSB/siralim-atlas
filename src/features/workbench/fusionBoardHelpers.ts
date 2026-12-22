import type { AppData, Build, Creature, DataIndexes, Trait } from '../../lib/types';
import { creatureThemeIds } from '../../lib/pickerUtils';
import { formatNumber } from '../../lib/format';
import { rankSearch } from '../../lib/searchText';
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

export type FusionLibrarySort = 'relevance' | 'name' | 'total' | 'health' | 'realm';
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
  /** Resolved innate trait record (if documented in the snapshot). */
  trait: Trait | null;
  /** Display name for the innate trait (creature field with trait-record fallback). */
  traitName: string;
  /** Full innate trait rule text (never truncated by helpers; UI renders it in full). */
  traitText: string;
  themeIds: string[];
  haystack: string;
  total: number;
  health: number;
  realmDepth: number | null;
}

/** Precompute search text (including FULL innate trait text), themes and sort metrics once per snapshot. */
export function buildCreatureLibrary(data: AppData, index: DataIndexes): CreatureLibraryEntry[] {
  const traitFallback = new Map<string, Trait>();
  if (Array.isArray(data.traits)) {
    for (const trait of data.traits) {
      if (trait && !traitFallback.has(trait.id)) traitFallback.set(trait.id, trait);
    }
  }
  return data.creatures.map((creature) => {
    const trait = index.traitById?.get(creature.traitId) ?? traitFallback.get(creature.traitId) ?? null;
    const traitName = creature.traitName || trait?.name || '';
    const traitText = trait?.text ?? '';
    const themeIds = creatureThemeIds(`${traitName} ${traitText}`, creature);
    const haystack = [
      creature.name,
      creature.klass,
      creature.family,
      creature.race,
      traitName,
      trait?.name ?? '',
      traitText,
      creature.isNew2_0 ? '2.0 new' : '',
    ].join(' ').toLowerCase();
    return {
      creature,
      trait,
      traitName,
      traitText,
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

/**
 * Search name/class/family/race + innate trait name + FULL innate trait text, apply
 * class/family/theme/usage filters and sort. `relevance` uses rankSearch (name and trait name
 * outrank meta/trait-text matches); when the query is empty relevance falls back to Name A–Z.
 */
export function filterCreatureLibrary(
  entries: readonly CreatureLibraryEntry[],
  filters: FusionLibraryFilters,
  inPlanIds: ReadonlySet<string>,
): CreatureLibraryEntry[] {
  const trimmedQuery = filters.query.trim();
  const terms = trimmedQuery.toLowerCase().split(/\s+/).filter(Boolean);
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
  if (filters.sort === 'relevance' && trimmedQuery) {
    const scored = out.map((entry) => ({
      entry,
      score: rankSearch(trimmedQuery, {
        primary: [entry.creature.name, entry.traitName || entry.trait?.name || ''],
        secondary: [entry.creature.klass, entry.creature.family, entry.creature.race, entry.traitText],
      }).score,
    }));
    scored.sort((a, b) => b.score - a.score || compareNames(a.entry, b.entry));
    return scored.map((row) => row.entry);
  }
  out.sort((a, b) => {
    switch (filters.sort) {
      case 'total': return compareNumericDesc(a.total, b.total) || compareNames(a, b);
      case 'health': return compareNumericDesc(a.health, b.health) || compareNames(a, b);
      case 'realm': return compareRealm(a, b) || compareNames(a, b);
      case 'name':
      case 'relevance':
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

// ---------------------------------------------------------------------------
// Fusion Board route: slot focus, live partner edits, source labels, recs
// ---------------------------------------------------------------------------

/** Parse `?slot=N` (1-based, clamped to 1..6) into a 0-based slot index. Defaults to 0. */
export function parseSlotParam(value: string | null | undefined): number {
  if (value == null) return 0;
  const trimmed = String(value).trim();
  if (!trimmed) return 0;
  const n = Number(trimmed);
  if (!Number.isFinite(n)) return 0;
  const clamped = Math.max(1, Math.min(FUSION_PAIR_COUNT, Math.trunc(n)));
  return clamped - 1;
}

/** 1-based string for the `slot` query parameter. */
export function slotParamValue(slotIndex: number): string {
  const idx = Number.isFinite(slotIndex) ? Math.trunc(slotIndex) : 0;
  return String(Math.max(1, Math.min(FUSION_PAIR_COUNT, idx + 1)));
}

/** Count slots that currently hold a primary or partner creature. */
export function countFusionPairs(build: Build): number {
  let count = 0;
  for (const slot of build.party ?? []) {
    if (slot?.creatureId || slot?.fusionId) count += 1;
  }
  return count;
}

export type FusionTraitSource = 'Game' | 'Wiki' | 'Game + Wiki' | 'Unknown';

/**
 * Visible honesty label for a trait record derived from its acquisition evidence:
 * "Game + Wiki" when both evidence families are present, otherwise "Game", "Wiki" or "Unknown".
 */
export function traitSourceLabel(trait: Pick<Trait, 'acquisition'> | null | undefined): FusionTraitSource {
  const claims = Array.isArray(trait?.acquisition) ? trait.acquisition : [];
  let game = false;
  let wiki = false;
  for (const claim of claims) {
    const evidence = String(claim?.evidence ?? '').toLowerCase();
    if (evidence.includes('game')) game = true;
    if (evidence.includes('wiki')) wiki = true;
  }
  if (game && wiki) return 'Game + Wiki';
  if (game) return 'Game';
  if (wiki) return 'Wiki';
  return 'Unknown';
}

export interface PartnerMutationResult {
  build: Build;
  changed: boolean;
  error?: string;
}

function isValidSlotIndex(build: Build, slotIndex: number): boolean {
  return Number.isInteger(slotIndex)
    && slotIndex >= 0
    && slotIndex < FUSION_PAIR_COUNT
    && Array.isArray(build.party);
}

/**
 * Assign a new fusion partner to one slot. Only partner changes happen here (the primary stays);
 * every other build field (including origin metadata used for locally-edited attribution) is
 * preserved by spreading the build. Returns `error` for blocked assignments.
 */
export function applyPartnerAssignment(build: Build, slotIndex: number, partnerId: string): PartnerMutationResult {
  if (!isValidSlotIndex(build, slotIndex)) return { build, changed: false, error: 'Invalid fusion slot.' };
  const slot = build.party[slotIndex];
  if (!slot) return { build, changed: false, error: 'Invalid fusion slot.' };
  const id = typeof partnerId === 'string' ? partnerId.trim() : '';
  if (!id) return { build, changed: false, error: 'Choose a fusion partner.' };
  if (!slot.creatureId) {
    return {
      build,
      changed: false,
      error: `Slot ${pad2(slotIndex + 1)} has no primary creature. Pick one on the Edit tab first.`,
    };
  }
  if (slot.creatureId === id) {
    return { build, changed: false, error: 'A creature cannot be fused with itself.' };
  }
  if (slot.fusionId === id) return { build, changed: false };
  const party = build.party.map((entry, i) => (i === slotIndex ? { ...entry, fusionId: id } : entry));
  return { build: { ...build, party }, changed: true };
}

/** Clear the fusion partner on one slot (sets fusionId to null; primary is untouched). */
export function applyClearPartner(build: Build, slotIndex: number): PartnerMutationResult {
  if (!isValidSlotIndex(build, slotIndex)) return { build, changed: false, error: 'Invalid fusion slot.' };
  const slot = build.party[slotIndex];
  if (!slot?.fusionId) return { build, changed: false };
  const party = build.party.map((entry, i) => (i === slotIndex ? { ...entry, fusionId: null } : entry));
  return { build: { ...build, party }, changed: true };
}

/** Swap the fusion partners of two slots (blocked when either side would become a self-fusion). */
export function applyPartnerSwap(build: Build, fromSlot: number, toSlot: number): PartnerMutationResult {
  if (!isValidSlotIndex(build, fromSlot) || !isValidSlotIndex(build, toSlot)) {
    return { build, changed: false, error: 'Invalid fusion slot.' };
  }
  if (fromSlot === toSlot) return { build, changed: false };
  const from = build.party[fromSlot];
  const to = build.party[toSlot];
  const fromPartner = from?.fusionId ?? null;
  if (!fromPartner) return { build, changed: false };
  if (!to?.creatureId) {
    return {
      build,
      changed: false,
      error: `Slot ${pad2(toSlot + 1)} has no primary creature to fuse.`,
    };
  }
  const toPartner = to.fusionId ?? null;
  if (to.creatureId === fromPartner || (toPartner && from?.creatureId === toPartner)) {
    return { build, changed: false, error: 'A creature cannot be fused with itself.' };
  }
  if (fromPartner === toPartner) return { build, changed: false };
  const party = build.party.map((slot, i) => {
    if (i === fromSlot) return { ...slot, fusionId: toPartner };
    if (i === toSlot) return { ...slot, fusionId: fromPartner };
    return slot;
  });
  return { build: { ...build, party }, changed: true };
}

/** Multiplicity of each creature id across the party's primary and fusion seats. */
export function partyCreatureUsage(build: Build): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const slot of build.party ?? []) {
    if (slot?.creatureId) counts[slot.creatureId] = (counts[slot.creatureId] ?? 0) + 1;
    if (slot?.fusionId) counts[slot.fusionId] = (counts[slot.fusionId] ?? 0) + 1;
  }
  return counts;
}

/** Trait ids already represented anywhere in the party (innate, fused, artifact, nether). */
export function partyTraitIds(build: Build, index: Pick<DataIndexes, 'creatureById'>): Set<string> {
  const ids = new Set<string>();
  for (const slot of build.party ?? []) {
    if (!slot) continue;
    const primaryTrait = slot.creatureId ? index.creatureById?.get(slot.creatureId)?.traitId : null;
    if (primaryTrait) ids.add(primaryTrait);
    const partnerTrait = slot.fusionId ? index.creatureById?.get(slot.fusionId)?.traitId : null;
    if (partnerTrait) ids.add(partnerTrait);
    if (slot.artifactTraitId) ids.add(slot.artifactTraitId);
    if (slot.nether?.enabled) {
      for (const traitId of slot.nether.traitIds ?? []) {
        if (traitId) ids.add(traitId);
      }
    }
  }
  return ids;
}

export interface RecommendPartnersOptions {
  primary: Creature | null;
  partner: Creature | null;
  /** Creature ids already in the party (primary/partner seats). */
  usedCreatureIds: ReadonlySet<string>;
  /** Trait ids already in the party; candidates sharing a trait are skipped. */
  usedTraitIds: ReadonlySet<string>;
  limit?: number;
}

export interface PartnerSuggestion {
  entry: CreatureLibraryEntry;
  score: number;
  reasons: string[];
}

/**
 * Pure recommendation helper for the "Recommended for Slot N" shelf. Skips party creatures,
 * the current partner/primary and traits already present in the party, then scores remaining
 * creatures by shared class/family/race with the slot's primary and partner, new trait and
 * total base stats. Deterministic tie-breakers: total stats desc, then name A–Z.
 */
export function recommendPartners(
  entries: readonly CreatureLibraryEntry[],
  opts: RecommendPartnersOptions,
): PartnerSuggestion[] {
  const { primary, partner, usedCreatureIds, usedTraitIds } = opts;
  const limit = Math.max(1, Math.min(12, Math.trunc(opts.limit ?? 6)));
  if (!primary) return [];
  const out: PartnerSuggestion[] = [];
  for (const entry of entries) {
    const c = entry.creature;
    if (!c) continue;
    if (c.id === primary.id || (partner && c.id === partner.id)) continue;
    if (usedCreatureIds.has(c.id)) continue;
    if (!c.traitId || usedTraitIds.has(c.traitId)) continue;
    const reasons: string[] = ['New trait'];
    let score = 2;
    if (primary.klass && c.klass === primary.klass) { score += 3; reasons.push('Same class as primary'); }
    if (primary.family && c.family === primary.family) { score += 3; reasons.push('Same family as primary'); }
    if (primary.race && c.race === primary.race) { score += 1; reasons.push('Same race as primary'); }
    if (partner) {
      if (partner.klass && c.klass === partner.klass) { score += 2; reasons.push('Same class as partner'); }
      if (partner.family && c.family === partner.family) { score += 2; reasons.push('Same family as partner'); }
      if (partner.race && c.race === partner.race) { score += 1; reasons.push('Same race as partner'); }
    }
    score += Math.max(0, Math.min(6, entry.total / 25));
    out.push({ entry, score: Math.round(score * 100) / 100, reasons });
  }
  out.sort((a, b) => (
    b.score - a.score
    || b.entry.total - a.entry.total
    || compareNames(a.entry, b.entry)
  ));
  return out.slice(0, limit);
}

import type { AppData, Build, DataIndexes, PartySlot } from './types';
import type { EffectiveBaseStats } from './build';
import {
  createEmptySlot, defaultGemSlots, effectiveBaseStats, effectiveCreatureClass, fusedTraitId,
  swapClassFromProp, traitRefsForSlot, validateBuild,
} from './build';
import { buildIndexes } from './sim/dataCore';

export const FUSION_PAIR_COUNT = 6;

export type FusionSeatRole = 'primary' | 'partner';

export interface FusionPair {
  primary: string | null;
  partner: string | null;
}

/**
 * Pure draft model for the 12-seat fusion board: six slot-anchored pairs (pair index === party slot
 * index) plus a roster tray that allows duplicate creature ids with multiplicity.
 * Nothing here is persisted on Build.
 */
export interface FusionDraft {
  pairs: FusionPair[];
  roster: string[];
}

export interface FusionSeatRef {
  pairIndex: number;
  role: FusionSeatRole;
}

function emptyPair(): FusionPair {
  return { primary: null, partner: null };
}

function normalizeDraftPairs(draft: FusionDraft): FusionPair[] {
  return Array.from({ length: FUSION_PAIR_COUNT }, (_, i) => {
    const pair = draft.pairs?.[i];
    return {
      primary: typeof pair?.primary === 'string' && pair.primary ? pair.primary : null,
      partner: typeof pair?.partner === 'string' && pair.partner ? pair.partner : null,
    };
  });
}

function validPairIndex(pairIndex: number): boolean {
  return Number.isInteger(pairIndex) && pairIndex >= 0 && pairIndex < FUSION_PAIR_COUNT;
}

function validSeatRef(ref: FusionSeatRef | null | undefined): ref is FusionSeatRef {
  return !!ref && validPairIndex(ref.pairIndex) && (ref.role === 'primary' || ref.role === 'partner');
}

function pairWith(draft: FusionDraft, pairIndex: number, pair: FusionPair): FusionDraft {
  const pairs = normalizeDraftPairs(draft);
  pairs[pairIndex] = pair;
  return { ...draft, pairs };
}

function withPairs(draft: FusionDraft, pairs: FusionPair[]): FusionDraft {
  return { ...draft, pairs, roster: Array.isArray(draft.roster) ? draft.roster : [] };
}

function nameOf(data: AppData | null | undefined, id: string | null | undefined): string {
  if (!id) return 'Empty';
  return data?.creatures?.find((c) => c.id === id)?.name ?? id;
}

function getSeatValue(pairs: FusionPair[], ref: FusionSeatRef): string | null {
  return pairs[ref.pairIndex]?.[ref.role] ?? null;
}

function setSeatValue(pairs: FusionPair[], ref: FusionSeatRef, value: string | null): void {
  pairs[ref.pairIndex][ref.role] = value;
}

function isPairStructurallyValid(pair: FusionPair): boolean {
  if (pair.partner && !pair.primary) return false;
  if (pair.primary && pair.partner && pair.primary === pair.partner) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Draft creation
// ---------------------------------------------------------------------------
export function createFusionDraft(build: Build, _data?: AppData): FusionDraft {
  const pairs: FusionPair[] = [];
  for (let i = 0; i < FUSION_PAIR_COUNT; i += 1) {
    const slot = build.party?.[i];
    pairs.push({
      primary: typeof slot?.creatureId === 'string' && slot.creatureId ? slot.creatureId : null,
      partner: typeof slot?.fusionId === 'string' && slot.fusionId ? slot.fusionId : null,
    });
  }
  return { pairs, roster: [] };
}

// ---------------------------------------------------------------------------
// Roster tray
// ---------------------------------------------------------------------------
export function addRosterCreature(draft: FusionDraft, creatureId: string): FusionDraft {
  if (typeof creatureId !== 'string' || !creatureId.trim()) return draft;
  const roster = Array.isArray(draft.roster) ? draft.roster : [];
  return { ...draft, roster: [...roster, creatureId] };
}

/**
 * Remove one roster occurrence. Pass a roster index, or a creature id plus an optional zero-based
 * occurrence index (defaults to the first match) to handle duplicates.
 */
export function removeRosterCreature(
  draft: FusionDraft,
  target: string | number,
  occurrence = 0,
): FusionDraft {
  const roster = Array.isArray(draft.roster) ? draft.roster : [];
  if (roster.length === 0) return draft;
  if (typeof target === 'number') {
    if (!Number.isInteger(target) || target < 0 || target >= roster.length) return draft;
    return { ...draft, roster: roster.filter((_, i) => i !== target) };
  }
  if (typeof target !== 'string' || !target) return draft;
  if (!Number.isInteger(occurrence) || occurrence < 0) return draft;
  let seen = 0;
  let removeIndex = -1;
  for (let i = 0; i < roster.length; i += 1) {
    if (roster[i] !== target) continue;
    if (seen === occurrence) {
      removeIndex = i;
      break;
    }
    seen += 1;
  }
  if (removeIndex < 0) return draft;
  return { ...draft, roster: roster.filter((_, i) => i !== removeIndex) };
}

/** Counts creature ids across the 12 seats (primary and partner) with multiplicity. */
export function seatCounts(draft: FusionDraft): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const pair of normalizeDraftPairs(draft)) {
    for (const id of [pair.primary, pair.partner]) {
      if (!id) continue;
      counts[id] = (counts[id] ?? 0) + 1;
    }
  }
  return counts;
}

// ---------------------------------------------------------------------------
// Seat editing
// ---------------------------------------------------------------------------
export type FusionAssignBlockCode = 'invalid-pair' | 'empty-primary' | 'partner-collision';

export interface FusionAssignResult {
  draft: FusionDraft;
  changed: boolean;
  blocked: boolean;
  notice?: string;
  code?: FusionAssignBlockCode;
  /** True when the blocked partner collision can be resolved with swapPairRoles. */
  canSwapRoles?: boolean;
  /** True when assigning a primary equal to the old partner auto-swapped the pair roles. */
  autoSwapped?: boolean;
}

export function assignSeat(
  draft: FusionDraft,
  pairIndex: number,
  role: FusionSeatRole,
  creatureId: string | null,
  data?: AppData,
): FusionAssignResult {
  if (!validPairIndex(pairIndex)) {
    return { draft, changed: false, blocked: true, code: 'invalid-pair', notice: 'Invalid fusion seat.' };
  }
  const pairs = normalizeDraftPairs(draft);
  const pair = pairs[pairIndex];
  const id = typeof creatureId === 'string' && creatureId.trim() ? creatureId : null;

  if (role === 'primary') {
    if (id === null) {
      if (pair.primary === null && pair.partner === null) {
        return { draft, changed: false, blocked: false };
      }
      const hadPartner = pair.partner !== null;
      return {
        draft: pairWith(draft, pairIndex, emptyPair()),
        changed: true,
        blocked: false,
        ...(hadPartner ? { notice: 'Cleared the primary creature and its fusion partner.' } : {}),
      };
    }
    if (pair.primary === id) {
      return { draft, changed: false, blocked: false };
    }
    if (pair.partner === id) {
      // Auto-swap roles: the old primary becomes the partner.
      const oldPrimary = pair.primary;
      const notice = oldPrimary
        ? `Swapped roles: ${nameOf(data, id)} is now primary and ${nameOf(data, oldPrimary)} is now the fusion partner.`
        : `${nameOf(data, id)} is now the primary creature.`;
      return {
        draft: pairWith(draft, pairIndex, { primary: id, partner: oldPrimary }),
        changed: true,
        blocked: false,
        autoSwapped: true,
        notice,
      };
    }
    return {
      draft: pairWith(draft, pairIndex, { primary: id, partner: pair.partner }),
      changed: true,
      blocked: false,
    };
  }

  // Partner role
  if (id === null) {
    if (pair.partner === null) return { draft, changed: false, blocked: false };
    return {
      draft: pairWith(draft, pairIndex, { primary: pair.primary, partner: null }),
      changed: true,
      blocked: false,
    };
  }
  if (pair.primary === null) {
    return {
      draft,
      changed: false,
      blocked: true,
      code: 'empty-primary',
      notice: `Choose a primary creature before assigning ${nameOf(data, id)} as a fusion partner.`,
    };
  }
  if (pair.primary === id) {
    const hasPartner = pair.partner !== null && pair.partner !== pair.primary;
    if (hasPartner) {
      return {
        draft,
        changed: false,
        blocked: true,
        code: 'partner-collision',
        canSwapRoles: true,
        notice: `${nameOf(data, id)} is already the primary creature. Swap roles to make ${nameOf(data, id)} the partner and ${nameOf(data, pair.partner)} the primary.`,
      };
    }
    return {
      draft,
      changed: false,
      blocked: true,
      code: 'partner-collision',
      canSwapRoles: false,
      notice: `${nameOf(data, id)} cannot be fused with itself. Choose a different fusion partner.`,
    };
  }
  if (pair.partner === id) return { draft, changed: false, blocked: false };
  return {
    draft: pairWith(draft, pairIndex, { primary: pair.primary, partner: id }),
    changed: true,
    blocked: false,
  };
}

/**
 * Swap primary and partner roles in a pair. When there is no partner this is a no-op so the
 * board never creates an orphan partner; if a raw draft somehow has a partner without a primary,
 * the swap repairs it into the primary seat.
 */
export function swapPairRoles(draft: FusionDraft, pairIndex: number): FusionDraft {
  if (!validPairIndex(pairIndex)) return draft;
  const pairs = normalizeDraftPairs(draft);
  const pair = pairs[pairIndex];
  if (pair.partner === null) return draft;
  if (pair.primary === null) {
    pairs[pairIndex] = { primary: pair.partner, partner: null };
    return withPairs(draft, pairs);
  }
  if (pair.primary === pair.partner) return draft;
  pairs[pairIndex] = { primary: pair.partner, partner: pair.primary };
  return withPairs(draft, pairs);
}

/**
 * Clear a seat or whole pair. Clearing a primary always clears its partner too so no orphan
 * partner can remain; clearing only the partner keeps the primary.
 */
export function clearSeat(draft: FusionDraft, pairIndex: number, role?: FusionSeatRole): FusionDraft {
  if (!validPairIndex(pairIndex)) return draft;
  const pairs = normalizeDraftPairs(draft);
  const pair = pairs[pairIndex];
  if (role === 'partner') {
    if (pair.partner === null) return draft;
    pairs[pairIndex] = { primary: pair.primary, partner: null };
    return withPairs(draft, pairs);
  }
  // Whole pair or primary role (primary implies partner because no orphan partners).
  if (pair.primary === null && pair.partner === null) return draft;
  pairs[pairIndex] = emptyPair();
  return withPairs(draft, pairs);
}

/**
 * Move or swap the creature in one seat with another seat. Only the two affected pairs are
 * checked; moves that would create an orphan partner or a same-pair primary/partner collision
 * (self-fusion) are rejected deterministically by returning the original draft.
 */
export function moveOrSwapSeat(draft: FusionDraft, from: FusionSeatRef, to: FusionSeatRef): FusionDraft;
export function moveOrSwapSeat(
  draft: FusionDraft,
  fromPairIndex: number,
  fromRole: FusionSeatRole,
  toPairIndex: number,
  toRole: FusionSeatRole,
): FusionDraft;
export function moveOrSwapSeat(
  draft: FusionDraft,
  a: FusionSeatRef | number,
  b: FusionSeatRef | FusionSeatRole,
  c?: number,
  d?: FusionSeatRole,
): FusionDraft {
  let from: FusionSeatRef;
  let to: FusionSeatRef;
  if (typeof a === 'number') {
    from = { pairIndex: a, role: b as FusionSeatRole };
    to = { pairIndex: c as number, role: d as FusionSeatRole };
  } else {
    from = a;
    to = b as FusionSeatRef;
  }
  if (!validSeatRef(from) || !validSeatRef(to)) return draft;
  if (from.pairIndex === to.pairIndex && from.role === to.role) return draft;

  const currentPairs = normalizeDraftPairs(draft);
  const fromValue = getSeatValue(currentPairs, from);
  if (fromValue === null) return draft;
  const toValue = getSeatValue(currentPairs, to);

  const nextPairs = currentPairs.map((p) => ({ ...p }));
  setSeatValue(nextPairs, to, fromValue);
  setSeatValue(nextPairs, from, toValue);

  for (const idx of new Set([from.pairIndex, to.pairIndex])) {
    if (!isPairStructurallyValid(nextPairs[idx])) return draft;
  }
  const changed = nextPairs.some((p, i) => (
    p.primary !== currentPairs[i].primary || p.partner !== currentPairs[i].partner
  ));
  if (!changed) return draft;
  return withPairs(draft, nextPairs);
}

// ---------------------------------------------------------------------------
// Roster tray pairing
// ---------------------------------------------------------------------------
export type FusionPairOrder = 'primaries-first' | 'pair-by-pair';

/**
 * Pair up to 12 roster ids into the six slot pairs sequentially. Extra ids are ignored; empty
 * remaining seats are cleared. `primaries-first` fills all six primary seats then the partner
 * seats; `pair-by-pair` fills primary/partner for pair 1, then pair 2, etc. Duplicates are kept.
 */
export function pairInOrder(
  draft: FusionDraft,
  creatureIds: string[],
  order: FusionPairOrder,
): FusionDraft {
  const ids = (Array.isArray(creatureIds) ? creatureIds : [])
    .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    .slice(0, FUSION_PAIR_COUNT * 2);
  const pairs: FusionPair[] = Array.from({ length: FUSION_PAIR_COUNT }, emptyPair);
  if (order === 'pair-by-pair') {
    for (let i = 0; i < FUSION_PAIR_COUNT; i += 1) {
      pairs[i] = {
        primary: ids[i * 2] ?? null,
        partner: ids[i * 2 + 1] ?? null,
      };
    }
  } else {
    for (let i = 0; i < FUSION_PAIR_COUNT; i += 1) {
      pairs[i] = {
        primary: ids[i] ?? null,
        partner: ids[FUSION_PAIR_COUNT + i] ?? null,
      };
    }
  }
  return withPairs(draft, pairs);
}

// ---------------------------------------------------------------------------
// Draft validation
// ---------------------------------------------------------------------------
export type FusionDraftIssueCode = 'self-fusion' | 'orphan-partner' | 'unknown-creature';

export interface FusionDraftIssue {
  code: FusionDraftIssueCode;
  pairIndex: number;
  seat?: FusionSeatRole;
  message: string;
}

/** Validate board-level problems. Duplicate creatures across seats/roster are allowed. */
export function validateFusionDraft(draft: FusionDraft, data?: AppData): FusionDraftIssue[] {
  const issues: FusionDraftIssue[] = [];
  const known = data ? new Set(data.creatures.map((c) => c.id)) : null;
  const pairs = normalizeDraftPairs(draft);
  pairs.forEach((pair, pairIndex) => {
    const label = `Pair ${pairIndex + 1}`;
    if (pair.primary && known && !known.has(pair.primary)) {
      issues.push({
        code: 'unknown-creature',
        pairIndex,
        seat: 'primary',
        message: `${label} primary: unknown creature "${pair.primary}".`,
      });
    }
    if (pair.partner && known && !known.has(pair.partner)) {
      issues.push({
        code: 'unknown-creature',
        pairIndex,
        seat: 'partner',
        message: `${label} partner: unknown creature "${pair.partner}".`,
      });
    }
    if (pair.partner && !pair.primary) {
      issues.push({
        code: 'orphan-partner',
        pairIndex,
        seat: 'partner',
        message: `${label}: ${nameOf(data, pair.partner)} is a fusion partner with no primary creature.`,
      });
    }
    if (pair.primary && pair.partner && pair.primary === pair.partner) {
      issues.push({
        code: 'self-fusion',
        pairIndex,
        message: `${label}: ${nameOf(data, pair.primary)} cannot be fused with itself.`,
      });
    }
  });
  return issues;
}

// ---------------------------------------------------------------------------
// Apply to build
// ---------------------------------------------------------------------------
export type FusionApplyWarningCode =
  | 'primary-replaced'
  | 'gem-class'
  | 'trait-stack'
  | 'orphan-partner'
  | 'self-fusion';

export interface FusionApplyWarning {
  code: FusionApplyWarningCode;
  slotIndex: number;
  message: string;
  field?: string;
  gemIndex?: number;
  traitId?: string;
  relicNames?: string[];
}

export interface FusionApplyChange {
  slotIndex: number;
  fromCreatureId: string | null;
  toCreatureId: string | null;
  fromFusionId: string | null;
  toFusionId: string | null;
  primaryChanged: boolean;
  fusionChanged: boolean;
  relicNames: string[];
}

export interface FusionApplyResult {
  build: Build;
  changes: FusionApplyChange[];
  warnings: FusionApplyWarning[];
  changedCount: number;
}

/**
 * Apply the draft's six anchored pairs onto the build. Slot ids, Artifacts, Artifact traits,
 * Nether Stone blueprints, Spell Gems and notes stay untouched; only creatureId/fusionId change.
 * Missing party slots are created pristine when needed. Orphan partners and self-fusion partners
 * are never written (a warning explains what was skipped).
 */
export function computeFusionApply(draft: FusionDraft, build: Build, data: AppData): FusionApplyResult {
  const index = buildIndexes(data);
  const relicNameById = new Map(data.relics.map((r) => [r.id, r.name]));
  const nameOfId = (id: string | null): string => (id ? index.creatureById.get(id)?.name ?? id : 'Empty');
  const originalParty = Array.isArray(build.party) ? build.party : [];
  const draftPairs = normalizeDraftPairs(draft);
  const warnings: FusionApplyWarning[] = [];

  const targets: FusionPair[] = [];
  draftPairs.forEach((pair, slotIndex) => {
    let primary = pair.primary;
    let partner = pair.partner;
    if (!primary && partner) {
      warnings.push({
        code: 'orphan-partner',
        slotIndex,
        field: 'fusion',
        message: `Slot ${slotIndex + 1}: ${nameOfId(partner)} is a fusion partner with no primary creature; the orphan partner was not applied.`,
      });
      partner = null;
    } else if (primary && partner && primary === partner) {
      warnings.push({
        code: 'self-fusion',
        slotIndex,
        field: 'fusion',
        message: `Slot ${slotIndex + 1}: ${nameOfId(primary)} cannot be fused with itself; the self-fusion partner was not applied.`,
      });
      partner = null;
    }
    targets.push({ primary, partner });
  });

  const changes: FusionApplyChange[] = [];
  for (let slotIndex = 0; slotIndex < FUSION_PAIR_COUNT; slotIndex += 1) {
    const existing = originalParty[slotIndex];
    const oldCreature = existing?.creatureId ?? null;
    const oldFusion = existing?.fusionId ?? null;
    const target = targets[slotIndex];
    if (oldCreature === target.primary && oldFusion === target.partner) continue;

    const relicIds = (build.relics ?? [])
      .filter((r) => r.bearer === slotIndex && !!r.relicId)
      .map((r) => r.relicId as string);
    const relicNames = relicIds.map((id) => relicNameById.get(id) ?? id);
    changes.push({
      slotIndex,
      fromCreatureId: oldCreature,
      toCreatureId: target.primary,
      fromFusionId: oldFusion,
      toFusionId: target.partner,
      primaryChanged: oldCreature !== target.primary,
      fusionChanged: oldFusion !== target.partner,
      relicNames,
    });

    if (oldCreature && oldCreature !== target.primary) {
      const oldName = nameOfId(oldCreature);
      if (target.primary) {
        const newName = nameOfId(target.primary);
        const relicNote = relicNames.length > 0
          ? `Relic ${relicNames.join(', ')} stays bound to Slot ${slotIndex + 1} and now has ${newName} as its bearer.`
          : 'Any Relic bound to this slot changes bearer with the new creature.';
        warnings.push({
          code: 'primary-replaced',
          slotIndex,
          field: 'creature',
          relicNames,
          message: `Slot ${slotIndex + 1}: primary ${oldName} replaced by ${newName}. ${relicNote} Artifact, Spell Gems, Nether Stone, and notes stay on this slot.`,
        });
      } else {
        const relicNote = relicNames.length > 0
          ? `Relic ${relicNames.join(', ')} stays bound to Slot ${slotIndex + 1} with no creature.`
          : 'Any Relic bound to this slot loses its bearer.';
        warnings.push({
          code: 'primary-replaced',
          slotIndex,
          field: 'creature',
          relicNames,
          message: `Slot ${slotIndex + 1}: primary ${oldName} removed. ${relicNote} Artifact, Spell Gems, Nether Stone, and notes stay on this slot.`,
        });
      }
    }
  }

  let newBuild: Build = build;
  if (changes.length > 0) {
    const newParty: PartySlot[] = [];
    for (let slotIndex = 0; slotIndex < FUSION_PAIR_COUNT; slotIndex += 1) {
      const existing = originalParty[slotIndex];
      const target = targets[slotIndex];
      if (!existing) {
        const pristine = createEmptySlot(defaultGemSlots(data));
        newParty.push({ ...pristine, creatureId: target.primary, fusionId: target.partner });
      } else if (existing.creatureId === target.primary && existing.fusionId === target.partner) {
        newParty.push(existing);
      } else {
        newParty.push({ ...existing, creatureId: target.primary, fusionId: target.partner });
      }
    }
    for (let i = FUSION_PAIR_COUNT; i < originalParty.length; i += 1) {
      newParty.push(originalParty[i]);
    }
    newBuild = { ...build, party: newParty };
  }

  // Post-apply warnings reuse validateBuild so gem-class/class-swap and doesNotStack conflict
  // rules stay identical to the main validation sheet, scoped here to those two warning types.
  for (const issue of validateBuild(newBuild, data, index)) {
    const gemMatch = /^slot-(\d+)-gem-class-(\d+)$/.exec(issue.id);
    if (gemMatch) {
      warnings.push({
        code: 'gem-class',
        slotIndex: issue.slotIndex ?? Number(gemMatch[1]) - 1,
        gemIndex: Number(gemMatch[2]),
        field: issue.field,
        message: issue.message,
      });
      continue;
    }
    const stackMatch = /^slot-(\d+)-trait-stack-(.+)$/.exec(issue.id);
    if (stackMatch) {
      warnings.push({
        code: 'trait-stack',
        slotIndex: issue.slotIndex ?? Number(stackMatch[1]) - 1,
        traitId: stackMatch[2],
        field: issue.field,
        message: issue.message,
      });
    }
  }

  return { build: newBuild, changes, warnings, changedCount: changes.length };
}

// ---------------------------------------------------------------------------
// Preview
// ---------------------------------------------------------------------------
export interface FusionTraitPreview {
  traitId: string | null;
  name: string | null;
  text: string | null;
  doesNotStack: boolean;
}

export interface FusionGemClassWarning {
  gemIndex: number;
  spellId: string;
  spellName: string;
  gemClass: string;
  creatureClass: string;
  message: string;
}

export interface FusionTraitConflict {
  traitId: string;
  traitName: string;
  count: number;
  sources: string[];
  message: string;
}

export interface FusionIdUsage {
  draftSeats: number;
  draftRoster: number;
  buildSeats: number;
}

export interface FusionPreviewUsage {
  primary: FusionIdUsage;
  partner: FusionIdUsage;
}

export interface FusionPreviewContext {
  draft?: FusionDraft | null;
  build?: Build | null;
  slotIndex?: number;
}

export interface FusionPreview {
  primaryId: string | null;
  partnerId: string | null;
  primaryName: string | null;
  partnerName: string | null;
  primaryClass: string | null;
  effectiveClass: string | null;
  classChanged: boolean;
  fusedTrait: FusionTraitPreview;
  baseStats: EffectiveBaseStats | null;
  primaryBaseStats: EffectiveBaseStats | null;
  statDeltas: EffectiveBaseStats | null;
  totalDelta: number;
  gemClassWarnings: FusionGemClassWarning[];
  traitConflicts: FusionTraitConflict[];
  usage: FusionPreviewUsage;
}

function zeroUsage(): FusionIdUsage {
  return { draftSeats: 0, draftRoster: 0, buildSeats: 0 };
}

/**
 * Preview a primary/partner pair against a slot's existing gear. Effective stats, class and fused
 * trait build on the same helpers the sheet and simulator use; gem class warnings and trait
 * conflicts mirror validateBuild for the prospective slot.
 */
export function fusionPreview(
  primaryId: string | null,
  partnerId: string | null,
  slot: PartySlot | null | undefined,
  index: DataIndexes,
  _data: AppData,
  context: FusionPreviewContext = {},
): FusionPreview {
  const normalizedPrimary = typeof primaryId === 'string' && primaryId ? primaryId : null;
  const normalizedPartner = typeof partnerId === 'string' && partnerId ? partnerId : null;
  const primary = normalizedPrimary ? index.creatureById.get(normalizedPrimary) ?? null : null;
  const partner = normalizedPartner ? index.creatureById.get(normalizedPartner) ?? null : null;
  const baseSlot = slot ?? createEmptySlot(0);
  const synth: PartySlot = {
    ...baseSlot,
    creatureId: normalizedPrimary,
    fusionId: normalizedPartner,
  };

  const effectiveClass = effectiveCreatureClass(synth, index);
  const primaryClass = primary?.klass ?? null;
  const classChanged = effectiveClass !== primaryClass;

  const fusedTraitIdValue = fusedTraitId(synth, index);
  const fusedTraitRecord = fusedTraitIdValue ? index.traitById.get(fusedTraitIdValue) ?? null : null;
  const fusedTrait: FusionTraitPreview = {
    traitId: fusedTraitIdValue,
    name: fusedTraitRecord?.name ?? null,
    text: fusedTraitRecord?.text ?? null,
    doesNotStack: fusedTraitRecord?.doesNotStack ?? false,
  };

  const baseStats = effectiveBaseStats(synth, index);
  const primaryBaseStats: EffectiveBaseStats | null = primary?.baseStats ? {
    health: primary.baseStats.health,
    attack: primary.baseStats.attack,
    intelligence: primary.baseStats.intelligence,
    defense: primary.baseStats.defense,
    speed: primary.baseStats.speed,
    total: primary.baseStats.health + primary.baseStats.attack + primary.baseStats.intelligence
      + primary.baseStats.defense + primary.baseStats.speed,
  } : null;
  const statDeltas: EffectiveBaseStats | null = baseStats && primaryBaseStats ? {
    health: baseStats.health - primaryBaseStats.health,
    attack: baseStats.attack - primaryBaseStats.attack,
    intelligence: baseStats.intelligence - primaryBaseStats.intelligence,
    defense: baseStats.defense - primaryBaseStats.defense,
    speed: baseStats.speed - primaryBaseStats.speed,
    total: baseStats.total - primaryBaseStats.total,
  } : null;
  const totalDelta = statDeltas?.total ?? 0;

  const gemClassWarnings: FusionGemClassWarning[] = [];
  if (primary) {
    for (let gemIndex = 0; gemIndex < baseSlot.gems.length; gemIndex += 1) {
      const gem = baseSlot.gems[gemIndex];
      if (!gem?.spellId) continue;
      const spell = index.spellById.get(gem.spellId);
      if (!spell) continue;
      let swappedClass: string | null = null;
      for (const propId of gem.propertyIds) {
        if (!propId) continue;
        const prop = index.gemPropById.get(propId);
        const swap = prop ? swapClassFromProp(prop.key) : null;
        if (swap) swappedClass = swap;
      }
      const gemClass = swappedClass ?? spell.klass;
      if (!gemClass || !effectiveClass || gemClass === effectiveClass) continue;
      const classNote = partner
        ? `${primary.name} fused with ${partner.name} takes ${partner.name}'s class (${effectiveClass})`
        : `${primary.name} is ${effectiveClass}`;
      gemClassWarnings.push({
        gemIndex,
        spellId: gem.spellId,
        spellName: spell.name,
        gemClass,
        creatureClass: effectiveClass,
        message: `${spell.name} is ${gemClass}, but ${classNote}. By default a creature can only equip its class's gems — use a Class Swap property, relic, or trait if this is intentional.`,
      });
    }
  }

  const traitConflicts: FusionTraitConflict[] = [];
  const counts = new Map<string, { count: number; sources: string[] }>();
  for (const ref of traitRefsForSlot(synth, index)) {
    const entry = counts.get(ref.traitId) ?? { count: 0, sources: [] };
    entry.count += 1;
    entry.sources.push(ref.source);
    counts.set(ref.traitId, entry);
  }
  for (const [traitId, info] of counts) {
    if (info.count <= 1) continue;
    const trait = index.traitById.get(traitId);
    if (!trait?.doesNotStack) continue;
    traitConflicts.push({
      traitId,
      traitName: trait.name,
      count: info.count,
      sources: info.sources,
      message: `${trait.name} does not stack, but is selected in ${info.count} slots (${info.sources.join(', ')}).`,
    });
  }

  const draft = context.draft ?? null;
  const build = context.build ?? null;
  const draftSeatCounts = draft ? seatCounts(draft) : null;
  const usageFor = (id: string | null): FusionIdUsage => {
    if (!id) return zeroUsage();
    const draftSeats = draftSeatCounts ? draftSeatCounts[id] ?? 0 : 0;
    const draftRoster = draft && Array.isArray(draft.roster)
      ? draft.roster.filter((entry) => entry === id).length
      : 0;
    let buildSeats = 0;
    if (build && Array.isArray(build.party)) {
      for (const partySlot of build.party) {
        if (partySlot?.creatureId === id) buildSeats += 1;
        if (partySlot?.fusionId === id) buildSeats += 1;
      }
    }
    return { draftSeats, draftRoster, buildSeats };
  };

  return {
    primaryId: normalizedPrimary,
    partnerId: normalizedPartner,
    primaryName: primary?.name ?? null,
    partnerName: partner?.name ?? null,
    primaryClass,
    effectiveClass,
    classChanged,
    fusedTrait,
    baseStats,
    primaryBaseStats,
    statDeltas,
    totalDelta,
    gemClassWarnings,
    traitConflicts,
    usage: {
      primary: usageFor(normalizedPrimary),
      partner: usageFor(normalizedPartner),
    },
  };
}

// ---------------------------------------------------------------------------
// Draft/build diff convenience
// ---------------------------------------------------------------------------
export interface FusionDraftDiffEntry {
  pairIndex: number;
  before: FusionPair;
  after: FusionPair;
  primaryChanged: boolean;
  partnerChanged: boolean;
}

export interface FusionDraftDiffSummary {
  changedCount: number;
  changes: FusionDraftDiffEntry[];
}

/** Pair-by-pair diff between the current build party and the draft board. */
export function draftDiffSummary(draft: FusionDraft, build: Build): FusionDraftDiffSummary {
  const changes: FusionDraftDiffEntry[] = [];
  const pairs = normalizeDraftPairs(draft);
  for (let pairIndex = 0; pairIndex < FUSION_PAIR_COUNT; pairIndex += 1) {
    const slot = build.party?.[pairIndex];
    const before: FusionPair = {
      primary: typeof slot?.creatureId === 'string' && slot.creatureId ? slot.creatureId : null,
      partner: typeof slot?.fusionId === 'string' && slot.fusionId ? slot.fusionId : null,
    };
    const after = pairs[pairIndex];
    if (before.primary === after.primary && before.partner === after.partner) continue;
    changes.push({
      pairIndex,
      before,
      after,
      primaryChanged: before.primary !== after.primary,
      partnerChanged: before.partner !== after.partner,
    });
  }
  return { changedCount: changes.length, changes };
}

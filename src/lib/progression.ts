/**
 * PoB-style progression/upgrade engine for Siralim Atlas.
 *
 * A guide stage (or any target saved/shared build) is a full snapshot. This module derives the
 * semantic upgrade plan from the current build to that target at runtime (deltas are never stored),
 * expands prerequisite actions, and applies selected actions to a copy of the current build while
 * preserving the current build's id/name/createdAt/user notes/slot ids.
 */
import type {
  AppData, Build, DataIndexes, GemPlan, PartySlot, RelicPlan, ValidationIssue,
} from './types';
import {
  artifactCost, artifactTierRules, createEmptySlot, defaultGemSlots, makeEmptyArtifact, makeEmptyGem, makeEmptyNether,
  relicCostTotal, validateBuild,
} from './build';
import { GEM_CAPACITY_PERK_IDS, normalizeManualGemSlotBonus } from './gems';
import { normalizePersonalityId, personalityName } from './personality';
import { NETHER_RARITY_SPELL_COST, NETHER_RARITY_TRAIT_COST } from './maximize';
import { normalizePerkOrder } from './perkOrder';
import { buildsShareLoadout, loadoutFingerprint } from './stagePresets';

export {
  ATLAS_STAGE_META, ATLAS_STAGE_RD_BANDS, STAGE_ENVELOPES, stageEnvelopeSummary, stageEnvelopeViolations,
} from './stagePresets';

export type UpgradeCategory =
  | 'specialization'
  | 'creature'
  | 'personality'
  | 'fusion'
  | 'artifact-type'
  | 'artifact-tier'
  | 'artifact-extra'
  | 'artifact-stat'
  | 'artifact-trick'
  | 'artifact-trait'
  | 'artifact-spell'
  | 'gem-spell'
  | 'gem-tier'
  | 'gem-property'
  | 'gem-slots'
  | 'nether'
  | 'perk'
  | 'perk-order'
  | 'anointment'
  | 'relic'
  | 'card'
  | 'guild'
  | 'ascension';

export interface UpgradeCostDelta {
  /** Additional Brimstone required (never negative; downgrades/removals cost 0). */
  brimstone?: number;
  /** Additional Piety required (relic unlock full cost, rank diff; never negative). */
  piety?: number;
  /** Additional specialization perk points required. */
  perkPoints?: number;
  /** Additional card copies required. */
  cardCopies?: number;
  /** Additional guild ranks required. */
  guildRanks?: number;
  /** Estimated additional Nether Stone rarity budget (trait 150 / spell 75). */
  netherRarity?: number;
  /** Cost dimensions the model does not price (e.g. Crystal, Amber, creature copies). */
  unmodeled?: string[];
}

export type UpgradeActionEffect =
  | { kind: 'set'; segments: (string | number)[]; value: unknown }
  | { kind: 'delete'; segments: (string | number)[] }
  | { kind: 'list-add'; list: 'anointments'; value: string }
  | { kind: 'list-remove'; list: 'anointments'; value: string }
  | { kind: 'gems-length'; slotIndex: number; length: number }
  | { kind: 'relic-add'; relicId: string; bearer: number | null; rank: number; planId?: string }
  | { kind: 'relic-remove'; relicId: string }
  | { kind: 'relic-rank'; relicId: string; rank: number }
  | { kind: 'relic-bearer'; relicId: string; bearer: number | null };

export interface UpgradeAction {
  /** Stable id derived from semantic path, e.g. "slot-2-artifact-tier", "perk-rank:perk:x". */
  id: string;
  category: UpgradeCategory;
  slotIndex?: number;
  title: string;
  detail: string;
  path: string;
  from: unknown;
  to: unknown;
  /** Direct prerequisite action ids; use expandPrerequisites for transitive closure. */
  requires: string[];
  cost: UpgradeCostDelta;
  /** Replaces/removes existing non-empty content or changes an existing identity. */
  destructive: boolean;
  /** Lowers/removes a tier, rank or item. */
  downgrade: boolean;
  /** Deterministic application recipe used by applyUpgradeActions. */
  effect: UpgradeActionEffect;
}

export interface UpgradeCostTotals {
  brimstone: number;
  piety: number;
  perkPoints: number;
  cardCopies: number;
  guildRanks: number;
  netherRarity: number;
  unmodeled: string[];
}

export interface UpgradePlanSummary {
  totalActions: number;
  byCategory: Partial<Record<UpgradeCategory, number>>;
  cost: UpgradeCostTotals;
  destructiveCount: number;
  downgradeCount: number;
  requiresConfirmation: boolean;
  empty: boolean;
}

export interface UpgradePlan {
  fromFingerprint: string;
  targetFingerprint: string;
  actions: UpgradeAction[];
  summary: UpgradePlanSummary;
}

export interface BuildUpgradePlanOptions {
  /** Attach unmodeled cost notes (default true). */
  includeUnmodeledNotes?: boolean;
}

export function upgradePlanSummary(actions: readonly UpgradeAction[]): UpgradePlanSummary {
  const byCategory: Partial<Record<UpgradeCategory, number>> = {};
  const cost: UpgradeCostTotals = {
    brimstone: 0, piety: 0, perkPoints: 0, cardCopies: 0, guildRanks: 0, netherRarity: 0, unmodeled: [],
  };
  const unmodeled = new Set<string>();
  let destructiveCount = 0;
  let downgradeCount = 0;
  for (const a of actions) {
    byCategory[a.category] = (byCategory[a.category] ?? 0) + 1;
    cost.brimstone += Math.max(0, a.cost.brimstone ?? 0);
    cost.piety += Math.max(0, a.cost.piety ?? 0);
    cost.perkPoints += Math.max(0, a.cost.perkPoints ?? 0);
    cost.cardCopies += Math.max(0, a.cost.cardCopies ?? 0);
    cost.guildRanks += Math.max(0, a.cost.guildRanks ?? 0);
    cost.netherRarity += Math.max(0, a.cost.netherRarity ?? 0);
    for (const note of a.cost.unmodeled ?? []) unmodeled.add(note);
    if (a.destructive) destructiveCount += 1;
    if (a.downgrade) downgradeCount += 1;
  }
  cost.unmodeled = [...unmodeled];
  return {
    totalActions: actions.length,
    byCategory,
    cost,
    destructiveCount,
    downgradeCount,
    requiresConfirmation: destructiveCount > 0 || downgradeCount > 0,
    empty: actions.length === 0,
  };
}

// ---------------------------------------------------------------------------
// Small value helpers
// ---------------------------------------------------------------------------
function padList<T>(value: readonly T[] | null | undefined, length: number, fallback: T): T[] {
  const out = Array.isArray(value) ? value.slice(0, length) : [];
  while (out.length < length) out.push(fallback);
  return out;
}

function normalizedGem(gem: Partial<GemPlan> | null | undefined): GemPlan {
  return {
    spellId: typeof gem?.spellId === 'string' ? gem.spellId : null,
    tier: typeof gem?.tier === 'number' && Number.isFinite(gem.tier) ? gem.tier : 1,
    propertyIds: padList(gem?.propertyIds, 3, null),
  };
}

function normalizedSlotForDiff(slot: PartySlot | undefined, data: AppData, index: number): PartySlot {
  if (!slot) {
    const empty = createEmptySlot(defaultGemSlots(data));
    empty.id = `slot_${index + 1}`;
    return empty;
  }
  const art = slot.artifact ?? makeEmptyArtifact();
  const nether = slot.nether ?? makeEmptyNether();
  const manualGemSlots = normalizeManualGemSlotBonus(slot.gemSlotBonus);
  const personality = normalizePersonalityId(slot.personality);
  const normalized: PartySlot = {
    ...slot,
    creatureId: slot.creatureId ?? null,
    fusionId: slot.fusionId ?? null,
    artifactTraitId: slot.artifactTraitId ?? null,
    ...(manualGemSlots !== undefined ? { gemSlotBonus: manualGemSlots } : { gemSlotBonus: undefined }),
    artifact: {
      typeId: art.typeId ?? null,
      tier: typeof art.tier === 'number' ? art.tier : 1,
      extraUpgrade: art.extraUpgrade === true,
      statSlots: padList(art.statSlots, 3, null),
      trickSlots: padList(art.trickSlots, 2, null),
      spellSlotId: art.spellSlotId ?? null,
    },
    nether: {
      enabled: nether.enabled === true,
      rarity: typeof nether.rarity === 'number' && Number.isFinite(nether.rarity) ? nether.rarity : 0,
      traitIds: padList(nether.traitIds, 3, null),
      spellIds: padList(nether.spellIds, 3, null),
      extraGemSlots: typeof nether.extraGemSlots === 'number' && Number.isFinite(nether.extraGemSlots) ? nether.extraGemSlots : 0,
      note: typeof nether.note === 'string' ? nether.note : '',
    },
    gems: Array.isArray(slot.gems) ? slot.gems.map((g) => normalizedGem(g)) : [],
  };
  if (personality !== undefined) normalized.personality = personality;
  else delete normalized.personality;
  return normalized;
}

function positiveRank(value: unknown): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  return n > 0 ? n : 0;
}

function hasArtifactPlan(slot: PartySlot): boolean {
  const art = slot.artifact;
  return !!art.typeId || art.tier > 1 || art.extraUpgrade || art.spellSlotId != null
    || art.statSlots.some(Boolean) || art.trickSlots.some(Boolean) || slot.artifactTraitId != null;
}

function artifactUpgradeCostBetween(data: AppData, fromTier: number, toTier: number): number {
  if (!(toTier > fromTier)) return 0;
  return data.rules.artifactCosts.tierUpgrade
    .filter((row) => row.to > fromTier && row.to <= toTier)
    .reduce((sum, row) => sum + Math.max(0, row.cost), 0);
}

function cardRequired(index: DataIndexes, cardId: string, tier: number): number {
  if (tier <= 0) return 0;
  const card = index.cardById.get(cardId);
  const row = card?.tiers.find((t) => t.tier === tier) ?? card?.tiers.find((t) => t.tier >= tier);
  return row?.required ?? 0;
}

function unmodeledNote(...notes: string[]): string[] {
  return [...new Set(notes.filter(Boolean))];
}

// ---------------------------------------------------------------------------
// Plan builder
// ---------------------------------------------------------------------------
export function buildUpgradePlan(
  current: Build,
  target: Build,
  data: AppData,
  index: DataIndexes,
  opts: BuildUpgradePlanOptions = {},
): UpgradePlan {
  const includeNotes = opts.includeUnmodeledNotes !== false;
  const actions: UpgradeAction[] = [];
  const actionIds = new Set<string>();
  const addAction = (action: UpgradeAction): string => {
    if (actionIds.has(action.id)) return action.id;
    actionIds.add(action.id);
    actions.push(action);
    return action.id;
  };
  const notes = (...text: string[]): string[] => (includeNotes ? unmodeledNote(...text) : []);
  const creatureName = (id: string | null | undefined): string =>
    id ? index.creatureById.get(id)?.name ?? id : 'empty';
  const perkName = (id: string): string => index.perkById.get(id)?.name ?? id;
  const spellName = (id: string | null | undefined): string =>
    id ? index.spellById.get(id)?.name ?? id : 'empty';
  const relicName = (id: string): string => index.relicById.get(id)?.name ?? id;
  const cardName = (id: string): string => index.cardById.get(id)?.family ?? id;
  const guildName = (id: string): string => data.reference.guilds.find((g) => g.id === id)?.name ?? id;
  const anointName = (id: string): string => index.perkById.get(id)?.name ?? id;

  const tierRules = artifactTierRules(data);
  const defaultGemSlotCount = defaultGemSlots(data);
  const curParty = Array.from({ length: 6 }, (_, i) => normalizedSlotForDiff(current.party?.[i], data, i));
  const tgtParty = Array.from({ length: 6 }, (_, i) => normalizedSlotForDiff(target.party?.[i], data, i));

  /* --- Specialization ------------------------------------------------ */
  const curSpec = current.specializationId ?? null;
  const tgtSpec = target.specializationId ?? null;
  let specActionId: string | null = null;
  if (curSpec !== tgtSpec) {
    const title = !tgtSpec
      ? 'Remove specialization'
      : curSpec
        ? `Change specialization to ${index.specById.get(tgtSpec)?.name ?? tgtSpec}`
        : `Choose specialization ${index.specById.get(tgtSpec)?.name ?? tgtSpec}`;
    specActionId = addAction({
      id: 'specialization',
      category: 'specialization',
      title,
      detail: curSpec
        ? `From ${index.specById.get(curSpec)?.name ?? curSpec} to ${tgtSpec ? index.specById.get(tgtSpec)?.name ?? tgtSpec : 'none'}.`
        : `Target specialization: ${tgtSpec ? index.specById.get(tgtSpec)?.name ?? tgtSpec : 'none'}.`,
      path: 'specializationId',
      from: curSpec,
      to: tgtSpec,
      requires: [],
      cost: {},
      destructive: curSpec != null && tgtSpec != curSpec,
      downgrade: curSpec != null && tgtSpec == null,
      effect: { kind: 'set', segments: ['specializationId'], value: tgtSpec },
    });
  }

  /* --- Ascension flag ------------------------------------------------ */
  const curAsc = current.ascensionAllSpecs === true;
  const tgtAsc = target.ascensionAllSpecs === true;
  if (curAsc !== tgtAsc) {
    addAction({
      id: 'ascension-all-specs',
      category: 'ascension',
      title: tgtAsc ? 'Enable Royal Ascension (ascensionAllSpecs)' : 'Disable Royal Ascension (ascensionAllSpecs)',
      detail: tgtAsc ? 'Royal Highborn treats all non-challenge specs as ascended.' : 'Return to the non-ascended Highborn allowance.',
      path: 'ascensionAllSpecs',
      from: curAsc,
      to: tgtAsc,
      requires: specActionId ? [specActionId] : [],
      cost: {},
      destructive: curAsc && !tgtAsc,
      downgrade: curAsc && !tgtAsc,
      effect: { kind: 'set', segments: ['ascensionAllSpecs'], value: tgtAsc },
    });
  }

  /* --- Perk ranks ---------------------------------------------------- */
  const curRanks: Record<string, number> = {};
  for (const [pid, rank] of Object.entries(current.perkRanks ?? {})) {
    const r = positiveRank(rank);
    if (r > 0) curRanks[pid] = r;
  }
  const tgtRanks: Record<string, number> = {};
  for (const [pid, rank] of Object.entries(target.perkRanks ?? {})) {
    const r = positiveRank(rank);
    if (r > 0) tgtRanks[pid] = r;
  }
  const tgtOrder = normalizePerkOrder(target, data);
  const orderIndex = new Map(tgtOrder.map((pid, i) => [pid, i]));
  const allPerkIds = [...new Set([...Object.keys(curRanks), ...Object.keys(tgtRanks)])].sort((a, b) => {
    const oa = orderIndex.get(a) ?? Number.MAX_SAFE_INTEGER;
    const ob = orderIndex.get(b) ?? Number.MAX_SAFE_INTEGER;
    return oa - ob || a.localeCompare(b);
  });
  const perkRankActionIds = new Map<string, string>();
  const targetRankAddActionIds: string[] = [];
  for (const pid of allPerkIds) {
    const fromRank = curRanks[pid] ?? 0;
    const toRank = tgtRanks[pid] ?? 0;
    if (fromRank === toRank) continue;
    const perk = index.perkById.get(pid) ?? data.perks.find((p) => p.id === pid);
    const name = perk?.name ?? pid;
    const reqs: string[] = [];
    if (specActionId && perk && perk.specId === tgtSpec) reqs.push(specActionId);
    const raises = toRank > fromRank;
    const cost = raises && perk ? Math.max(0, (toRank - fromRank) * perk.costPerRank) : 0;
    const id = `perk-rank:${pid}`;
    perkRankActionIds.set(pid, id);
    if (raises && toRank > 0) targetRankAddActionIds.push(id);
    addAction({
      id,
      category: 'perk',
      title: toRank === 0
        ? `Remove ${name} ranks`
        : raises
          ? `Rank ${name} to ${toRank}${perk ? ` (${cost} pts)` : ''}`
          : `Lower ${name} to rank ${toRank}`,
      detail: `${name}: rank ${fromRank} → ${toRank}${perk ? ` · ${perk.costPerRank} point${perk.costPerRank === 1 ? '' : 's'} per rank.` : '.'}`,
      path: `perkRanks.${pid}`,
      from: fromRank,
      to: toRank,
      requires: reqs,
      cost: cost > 0 ? { perkPoints: cost } : {},
      destructive: fromRank > 0 && toRank === 0,
      downgrade: toRank < fromRank,
      effect: toRank > 0
        ? { kind: 'set', segments: ['perkRanks', pid], value: toRank }
        : { kind: 'delete', segments: ['perkRanks', pid] },
    });
  }

  /* --- Perk pick order ----------------------------------------------- */
  const curOrder = normalizePerkOrder(current, data);
  if (curOrder.length !== tgtOrder.length || curOrder.some((id, i) => id !== tgtOrder[i])) {
    const reqs: string[] = [];
    if (specActionId) reqs.push(specActionId);
    for (const id of targetRankAddActionIds) if (!reqs.includes(id)) reqs.push(id);
    addAction({
      id: 'perk-order',
      category: 'perk-order',
      title: 'Update specialization perk pick order',
      detail: tgtOrder.length
        ? `New pick order: ${tgtOrder.map((pid) => perkName(pid)).join(' → ')}.`
        : 'Clear specialization perk pick order.',
      path: 'perkOrder',
      from: curOrder,
      to: tgtOrder,
      requires: reqs,
      cost: {},
      destructive: false,
      downgrade: false,
      effect: { kind: 'set', segments: ['perkOrder'], value: [...tgtOrder] },
    });
  }

  /* --- Anointments --------------------------------------------------- */
  const curAnoints = (current.anointments ?? []).filter((x): x is string => typeof x === 'string' && x.length > 0);
  const tgtAnoints = (target.anointments ?? []).filter((x): x is string => typeof x === 'string' && x.length > 0);
  const curAnointSet = new Set(curAnoints);
  const tgtAnointSet = new Set(tgtAnoints);
  for (const pid of [...new Set(curAnoints)].filter((id) => !tgtAnointSet.has(id))) {
    addAction({
      id: `anointment-remove:${pid}`,
      category: 'anointment',
      title: `Remove Anointment ${anointName(pid)}`,
      detail: 'Unequip this Anointment.',
      path: 'anointments',
      from: pid,
      to: null,
      requires: [],
      cost: {},
      destructive: true,
      downgrade: true,
      effect: { kind: 'list-remove', list: 'anointments', value: pid },
    });
  }
  for (const pid of tgtAnoints) {
    if (curAnointSet.has(pid)) continue;
    addAction({
      id: `anointment-add:${pid}`,
      category: 'anointment',
      title: `Equip Anointment ${anointName(pid)}`,
      detail: 'Add this Anointment to the build.',
      path: 'anointments',
      from: null,
      to: pid,
      requires: [],
      cost: {},
      destructive: false,
      downgrade: false,
      effect: { kind: 'list-add', list: 'anointments', value: pid },
    });
  }

  /* --- Party slots --------------------------------------------------- */
  const creatureActionIds: (string | null)[] = new Array(6).fill(null);
  const typeActionIds: (string | null)[] = new Array(6).fill(null);
  const tierActionIds: (string | null)[] = new Array(6).fill(null);
  const extraActionIds: (string | null)[] = new Array(6).fill(null);
  const enableNetherActionIds: (string | null)[] = new Array(6).fill(null);
  const gemSlotProviderIds: string[][] = Array.from({ length: 6 }, () => []);

  // Actions that can change Spell Gem capacity beyond base/trick/Nether providers:
  // spec/perk/anointment changes (capacity perks) and team/trait changes (party composition,
  // fusion, Artifact/Nether traits, enabling Nether). Slot-level actions are planned up front
  // because gem actions are built inside the per-slot loop below, before those actions are added.
  const capacityProviderActions: string[] = [];
  const addCapacityProvider = (id: string | null | undefined) => {
    if (id && !capacityProviderActions.includes(id)) capacityProviderActions.push(id);
  };
  const targetCapacityPerk = (pid: string): { active: boolean; ranked: boolean } => {
    const perk = index.perkById.get(pid) ?? data.perks.find((p) => p.id === pid);
    if (!perk) return { active: false, ranked: false };
    const ownSpec = target.specializationId === perk.specId;
    const rank = ownSpec ? Math.max(0, Math.min(perk.ranks, Math.round(Number(target.perkRanks?.[pid]) || 0))) : 0;
    const anointed = Array.isArray(target.anointments) && target.anointments.includes(pid);
    return { active: rank > 0 || anointed, ranked: rank > 0 };
  };
  const targetCapacityPerks = GEM_CAPACITY_PERK_IDS
    .map((pid) => ({ pid, ...targetCapacityPerk(pid) }))
    .filter((entry) => entry.active);
  if (targetCapacityPerks.length > 0) {
    if (targetCapacityPerks.some((entry) => entry.ranked)) addCapacityProvider(specActionId);
    for (const pid of GEM_CAPACITY_PERK_IDS) addCapacityProvider(perkRankActionIds.get(pid));
    for (const pid of target.anointments ?? []) {
      if ((GEM_CAPACITY_PERK_IDS as readonly string[]).includes(pid) && !curAnointSet.has(pid)) {
        addCapacityProvider(`anointment-add:${pid}`);
      }
    }
  }
  for (let i = 0; i < 6; i += 1) {
    if (curParty[i].creatureId !== tgtParty[i].creatureId) addCapacityProvider(`slot-${i}-creature`);
    if (curParty[i].fusionId !== tgtParty[i].fusionId) addCapacityProvider(`slot-${i}-fusion`);
    if (curParty[i].artifactTraitId !== tgtParty[i].artifactTraitId) addCapacityProvider(`slot-${i}-artifact-trait`);
    if (curParty[i].nether.enabled !== tgtParty[i].nether.enabled) addCapacityProvider(`slot-${i}-nether-enabled`);
    for (let k = 0; k < 3; k += 1) {
      if ((curParty[i].nether.traitIds[k] ?? null) !== (tgtParty[i].nether.traitIds[k] ?? null)) {
        addCapacityProvider(`slot-${i}-nether-trait-${k}`);
      }
    }
  }

  for (let i = 0; i < 6; i += 1) {
    const curSlot = curParty[i];
    const tgtSlot = tgtParty[i];
    const slotNum = i + 1;
    const slotPrefix = `Slot ${slotNum}`;

    /* Creature */
    if (curSlot.creatureId !== tgtSlot.creatureId) {
      const fromId = curSlot.creatureId;
      const toId = tgtSlot.creatureId;
      const title = !toId
        ? `Clear creature from ${slotPrefix}`
        : !fromId
          ? `Add ${creatureName(toId)} to ${slotPrefix}`
          : `Replace ${creatureName(fromId)} with ${creatureName(toId)} in ${slotPrefix}`;
      const id = addAction({
        id: `slot-${i}-creature`,
        category: 'creature',
        slotIndex: i,
        title,
        detail: `${creatureName(fromId)} → ${creatureName(toId)}.`,
        path: `party.${i}.creatureId`,
        from: fromId,
        to: toId,
        requires: [],
        cost: toId ? { unmodeled: notes('Creature acquisition/copy cost is not modeled.') } : {},
        destructive: fromId != null && toId !== fromId,
        downgrade: fromId != null && toId == null,
        effect: { kind: 'set', segments: ['party', i, 'creatureId'], value: toId },
      });
      creatureActionIds[i] = id;
    }
    const creatureReq = (): string[] => (creatureActionIds[i] ? [creatureActionIds[i]!] : []);

    /* Personality (slot-level, overrides the sim baseline toggle for this slot) */
    const curPersonality = curSlot.personality ?? null;
    const tgtPersonality = tgtSlot.personality ?? null;
    if (curPersonality !== tgtPersonality) {
      const label = (id: string | null) => (id ? personalityName(data, id) ?? id : 'unset');
      addAction({
        id: `slot-${i}-personality`,
        category: 'personality',
        slotIndex: i,
        title: tgtPersonality
          ? `Set ${slotPrefix} personality to ${label(tgtPersonality)}`
          : `Clear ${slotPrefix} personality`,
        detail: `${label(curPersonality)} → ${label(tgtPersonality)}.`,
        path: `party.${i}.personality`,
        from: curPersonality,
        to: tgtPersonality,
        requires: [],
        cost: tgtPersonality ? { unmodeled: notes('Personality Tomes are found during travels or bought from the Menagerie; acquisition cost is not modeled.') } : {},
        destructive: curPersonality != null && tgtPersonality !== curPersonality,
        downgrade: tgtPersonality == null,
        effect: tgtPersonality
          ? { kind: 'set', segments: ['party', i, 'personality'], value: tgtPersonality }
          : { kind: 'delete', segments: ['party', i, 'personality'] },
      });
    }

    /* Fusion */
    if (curSlot.fusionId !== tgtSlot.fusionId) {
      const fromId = curSlot.fusionId;
      const toId = tgtSlot.fusionId;
      addAction({
        id: `slot-${i}-fusion`,
        category: 'fusion',
        slotIndex: i,
        title: toId
          ? fromId
            ? `Change fusion partner to ${creatureName(toId)} in ${slotPrefix}`
            : `Fuse ${creatureName(toId)} into ${slotPrefix}`
          : `Remove fusion partner from ${slotPrefix}`,
        detail: `${creatureName(fromId)} → ${creatureName(toId)}.`,
        path: `party.${i}.fusionId`,
        from: fromId,
        to: toId,
        requires: toId && creatureActionIds[i] ? [creatureActionIds[i]!] : [],
        cost: toId ? { unmodeled: notes('Fusion Lab cost is not modeled.') } : {},
        destructive: fromId != null && toId !== fromId,
        downgrade: fromId != null && toId == null,
        effect: { kind: 'set', segments: ['party', i, 'fusionId'], value: toId },
      });
    }

    /* Artifact */
    const curArt = curSlot.artifact;
    const tgtArt = tgtSlot.artifact;
    const curHasArt = hasArtifactPlan(curSlot);
    const tgtHasArt = hasArtifactPlan(tgtSlot);

    if (curArt.typeId !== tgtArt.typeId) {
      const fromId = curArt.typeId;
      const toId = tgtArt.typeId;
      const craftCost = !curHasArt && tgtHasArt && toId ? data.rules.artifactCosts.craft : 0;
      const typeName = (id: string | null) => (id ? index.artifactTypeById.get(id)?.name ?? id : 'none');
      const id = addAction({
        id: `slot-${i}-artifact-type`,
        category: 'artifact-type',
        slotIndex: i,
        title: toId
          ? fromId
            ? `Change ${slotPrefix} Artifact to ${typeName(toId)}`
            : `Craft ${typeName(toId)} Artifact for ${slotPrefix}`
          : `Remove ${slotPrefix} Artifact type`,
        detail: `${typeName(fromId)} → ${typeName(toId)}${craftCost ? ` · ${craftCost} Brimstone craft` : ''}.`,
        path: `party.${i}.artifact.typeId`,
        from: fromId,
        to: toId,
        requires: toId ? creatureReq() : [],
        cost: {
          ...(craftCost > 0 ? { brimstone: craftCost } : {}),
          ...(toId ? { unmodeled: notes('Artifact stat/trick material and Amber costs are not modeled.') } : {}),
        },
        destructive: fromId != null && toId !== fromId,
        downgrade: fromId != null && toId == null,
        effect: { kind: 'set', segments: ['party', i, 'artifact', 'typeId'], value: toId },
      });
      typeActionIds[i] = id;
    }
    const typeReq = (): string[] => (typeActionIds[i] ? [typeActionIds[i]!] : []);

    if (curArt.tier !== tgtArt.tier) {
      const fromTier = curHasArt ? curArt.tier : 1;
      const toTier = tgtArt.tier;
      const upgrade = toTier > fromTier ? artifactUpgradeCostBetween(data, fromTier, toTier) : 0;
      const id = addAction({
        id: `slot-${i}-artifact-tier`,
        category: 'artifact-tier',
        slotIndex: i,
        title: toTier > curArt.tier
          ? `Upgrade ${slotPrefix} Artifact to tier ${toTier}`
          : `Lower ${slotPrefix} Artifact to tier ${toTier}`,
        detail: `Artifact tier ${curArt.tier} → ${toTier}${upgrade ? ` · +${upgrade} Brimstone` : ''}.`,
        path: `party.${i}.artifact.tier`,
        from: curArt.tier,
        to: toTier,
        requires: [...creatureReq(), ...typeReq()],
        cost: upgrade > 0 ? { brimstone: upgrade } : {},
        destructive: false,
        downgrade: toTier < curArt.tier,
        effect: { kind: 'set', segments: ['party', i, 'artifact', 'tier'], value: toTier },
      });
      tierActionIds[i] = id;
    }

    if (curArt.extraUpgrade !== tgtArt.extraUpgrade) {
      const addExtra = tgtArt.extraUpgrade === true;
      const id = addAction({
        id: `slot-${i}-artifact-extra`,
        category: 'artifact-extra',
        slotIndex: i,
        title: addExtra
          ? `Add post-50 extra upgrade to ${slotPrefix} Artifact`
          : `Remove post-50 extra upgrade from ${slotPrefix} Artifact`,
        detail: addExtra
          ? `Costs ${data.rules.artifactCosts.extraUpgrade} Brimstone; opens the Nether Slot at tier ${tierRules.netherTier}.`
          : 'Removes the Nether Slot extra upgrade.',
        path: `party.${i}.artifact.extraUpgrade`,
        from: curArt.extraUpgrade,
        to: tgtArt.extraUpgrade,
        requires: addExtra
          ? [...creatureReq(), ...typeReq(), ...(tierActionIds[i] ? [tierActionIds[i]!] : [])]
          : [],
        cost: addExtra ? { brimstone: data.rules.artifactCosts.extraUpgrade } : {},
        destructive: !addExtra,
        downgrade: !addExtra,
        effect: { kind: 'set', segments: ['party', i, 'artifact', 'extraUpgrade'], value: tgtArt.extraUpgrade },
      });
      extraActionIds[i] = id;
    }

    const artifactTierUnlockReq = (unlockTier: number, targetValuePresent: boolean): string[] => {
      if (!targetValuePresent) return [];
      if (curArt.tier < unlockTier && tgtArt.tier >= unlockTier && tierActionIds[i]) return [tierActionIds[i]!];
      return [];
    };
    const artifactAddReqs = (unlockTier?: number, targetValuePresent = true): string[] => {
      if (!targetValuePresent) return [];
      const reqs: string[] = [...creatureReq(), ...typeReq()];
      if (unlockTier != null) reqs.push(...artifactTierUnlockReq(unlockTier, true));
      return [...new Set(reqs)];
    };

    /* Artifact stat slots */
    for (let si = 0; si < 3; si += 1) {
      const fromId = curArt.statSlots[si] ?? null;
      const toId = tgtArt.statSlots[si] ?? null;
      if (fromId === toId) continue;
      const fromName = fromId ? index.artModById.get(fromId)?.name ?? fromId : 'empty';
      const toName = toId ? index.artModById.get(toId)?.name ?? toId : 'empty';
      const unlockTier = tierRules.statSlotTiers[si] ?? 3;
      addAction({
        id: `slot-${i}-artifact-stat-${si}`,
        category: 'artifact-stat',
        slotIndex: i,
        title: toId
          ? `Socket ${toName} in ${slotPrefix} Stat Slot ${si + 1}`
          : `Clear ${slotPrefix} Stat Slot ${si + 1}`,
        detail: `Stat Slot ${si + 1} (unlocks at Artifact tier ${unlockTier}): ${fromName} → ${toName}.`,
        path: `party.${i}.artifact.statSlots.${si}`,
        from: fromId,
        to: toId,
        requires: artifactAddReqs(unlockTier, toId != null),
        cost: toId ? { unmodeled: notes('Stat Amber/material cost is not modeled.') } : {},
        destructive: fromId != null && toId !== fromId,
        downgrade: toId == null && fromId != null,
        effect: { kind: 'set', segments: ['party', i, 'artifact', 'statSlots', si], value: toId },
      });
    }

    /* Artifact trick slots */
    for (let ti = 0; ti < 2; ti += 1) {
      const fromId = curArt.trickSlots[ti] ?? null;
      const toId = tgtArt.trickSlots[ti] ?? null;
      if (fromId === toId) continue;
      const fromName = fromId ? index.artModById.get(fromId)?.name ?? fromId : 'empty';
      const toName = toId ? index.artModById.get(toId)?.name ?? toId : 'empty';
      const unlockTier = tierRules.trickSlotTiers[ti] ?? 5;
      const reqs = artifactAddReqs(unlockTier, toId != null);
      const id = addAction({
        id: `slot-${i}-artifact-trick-${ti}`,
        category: 'artifact-trick',
        slotIndex: i,
        title: toId
          ? `Socket ${toName} in ${slotPrefix} Trick Slot ${ti + 1}`
          : `Clear ${slotPrefix} Trick Slot ${ti + 1}`,
        detail: `Trick Slot ${ti + 1} (unlocks at Artifact tier ${unlockTier}): ${fromName} → ${toName}.`,
        path: `party.${i}.artifact.trickSlots.${ti}`,
        from: fromId,
        to: toId,
        requires: reqs,
        cost: toId ? { unmodeled: notes('Trick material cost is not modeled.') } : {},
        destructive: fromId != null && toId !== fromId,
        downgrade: toId == null && fromId != null,
        effect: { kind: 'set', segments: ['party', i, 'artifact', 'trickSlots', ti], value: toId },
      });
      if (toId && index.artModById.get(toId)?.key === 'SPELLGEMSLOTS' && !gemSlotProviderIds[i].includes(id)) {
        gemSlotProviderIds[i].push(id);
      }
    }

    /* Artifact Trait */
    if (curSlot.artifactTraitId !== tgtSlot.artifactTraitId) {
      const fromId = curSlot.artifactTraitId;
      const toId = tgtSlot.artifactTraitId;
      addAction({
        id: `slot-${i}-artifact-trait`,
        category: 'artifact-trait',
        slotIndex: i,
        title: toId
          ? `Slot trait ${index.traitById.get(toId)?.name ?? toId} on ${slotPrefix} Artifact`
          : `Clear ${slotPrefix} Artifact trait`,
        detail: `Artifact Trait Slot (tier ${tierRules.artifactTraitTier}): ${fromId ? index.traitById.get(fromId)?.name ?? fromId : 'none'} → ${toId ? index.traitById.get(toId)?.name ?? toId : 'none'}.`,
        path: `party.${i}.artifactTraitId`,
        from: fromId,
        to: toId,
        requires: artifactAddReqs(tierRules.artifactTraitTier, toId != null),
        cost: toId ? { unmodeled: notes('Trait material/Amber cost is not modeled.') } : {},
        destructive: fromId != null && toId !== fromId,
        downgrade: fromId != null && toId == null,
        effect: { kind: 'set', segments: ['party', i, 'artifactTraitId'], value: toId },
      });
    }

    /* Artifact Spell Slot */
    if (curArt.spellSlotId !== tgtArt.spellSlotId) {
      const fromId = curArt.spellSlotId;
      const toId = tgtArt.spellSlotId;
      addAction({
        id: `slot-${i}-artifact-spell`,
        category: 'artifact-spell',
        slotIndex: i,
        title: toId
          ? `Socket ${spellName(toId)} in ${slotPrefix} Artifact Spell Slot`
          : `Clear ${slotPrefix} Artifact Spell Slot`,
        detail: `Artifact Spell Slot (tier ${tierRules.artifactSpellTier}): ${spellName(fromId)} → ${spellName(toId)}.`,
        path: `party.${i}.artifact.spellSlotId`,
        from: fromId,
        to: toId,
        requires: artifactAddReqs(tierRules.artifactSpellTier, toId != null),
        cost: toId ? { unmodeled: notes('Spell inscription/Crystal cost is not modeled.') } : {},
        destructive: fromId != null && toId !== fromId,
        downgrade: fromId != null && toId == null,
        effect: { kind: 'set', segments: ['party', i, 'artifact', 'spellSlotId'], value: toId },
      });
    }

    /* Nether Stone */
    const curN = curSlot.nether;
    const tgtN = tgtSlot.nether;
    const netherSlotUnlockReq = (): string[] => {
      const reqs: string[] = [...creatureReq(), ...typeReq()];
      if (curArt.tier < tierRules.netherTier && tierActionIds[i]) reqs.push(tierActionIds[i]!);
      if (tierRules.netherRequiresExtraUpgrade && !curArt.extraUpgrade && extraActionIds[i]) reqs.push(extraActionIds[i]!);
      return [...new Set(reqs)];
    };
    const netherContentReq = (targetPresent: boolean): string[] => {
      if (!targetPresent) return [];
      const reqs = netherSlotUnlockReq();
      if (enableNetherActionIds[i]) reqs.push(enableNetherActionIds[i]!);
      return [...new Set(reqs)];
    };

    if (curN.enabled !== tgtN.enabled) {
      const id = addAction({
        id: `slot-${i}-nether-enabled`,
        category: 'nether',
        slotIndex: i,
        title: tgtN.enabled ? `Enable ${slotPrefix} Nether Stone` : `Disable ${slotPrefix} Nether Stone`,
        detail: tgtN.enabled
          ? `Requires Artifact tier ${tierRules.netherTier}${tierRules.netherRequiresExtraUpgrade ? ' + extra upgrade' : ''}.`
          : 'Turns the Nether Slot off.',
        path: `party.${i}.nether.enabled`,
        from: curN.enabled,
        to: tgtN.enabled,
        requires: tgtN.enabled ? netherSlotUnlockReq() : [],
        cost: {},
        destructive: curN.enabled && !tgtN.enabled,
        downgrade: curN.enabled && !tgtN.enabled,
        effect: { kind: 'set', segments: ['party', i, 'nether', 'enabled'], value: tgtN.enabled },
      });
      enableNetherActionIds[i] = id;
      if (tgtN.enabled && !gemSlotProviderIds[i].includes(id)) gemSlotProviderIds[i].push(id);
    }

    if (curN.rarity !== tgtN.rarity) {
      addAction({
        id: `slot-${i}-nether-rarity`,
        category: 'nether',
        slotIndex: i,
        title: `Set ${slotPrefix} Nether rarity to ${tgtN.rarity}`,
        detail: `Nether Stone rarity ${curN.rarity} → ${tgtN.rarity}.`,
        path: `party.${i}.nether.rarity`,
        from: curN.rarity,
        to: tgtN.rarity,
        requires: netherContentReq(tgtN.enabled),
        cost: {},
        destructive: false,
        downgrade: tgtN.rarity < curN.rarity,
        effect: { kind: 'set', segments: ['party', i, 'nether', 'rarity'], value: tgtN.rarity },
      });
    }

    for (let k = 0; k < 3; k += 1) {
      const fromId = curN.traitIds[k] ?? null;
      const toId = tgtN.traitIds[k] ?? null;
      if (fromId === toId) continue;
      const added = toId != null && fromId == null;
      addAction({
        id: `slot-${i}-nether-trait-${k}`,
        category: 'nether',
        slotIndex: i,
        title: toId
          ? `Set ${slotPrefix} Nether trait ${k + 1}: ${index.traitById.get(toId)?.name ?? toId}`
          : `Clear ${slotPrefix} Nether trait ${k + 1}`,
        detail: `Nether Stone trait target ${k + 1} (random roll; rarity estimate +${NETHER_RARITY_TRAIT_COST} per added trait).`,
        path: `party.${i}.nether.traitIds.${k}`,
        from: fromId,
        to: toId,
        requires: netherContentReq(toId != null),
        cost: added ? { netherRarity: NETHER_RARITY_TRAIT_COST } : {},
        destructive: fromId != null && toId !== fromId,
        downgrade: fromId != null && toId == null,
        effect: { kind: 'set', segments: ['party', i, 'nether', 'traitIds', k], value: toId },
      });
    }

    for (let k = 0; k < 3; k += 1) {
      const fromId = curN.spellIds[k] ?? null;
      const toId = tgtN.spellIds[k] ?? null;
      if (fromId === toId) continue;
      const added = toId != null && fromId == null;
      addAction({
        id: `slot-${i}-nether-spell-${k}`,
        category: 'nether',
        slotIndex: i,
        title: toId
          ? `Set ${slotPrefix} Nether spell ${k + 1}: ${spellName(toId)}`
          : `Clear ${slotPrefix} Nether spell ${k + 1}`,
        detail: `Nether Stone spell target ${k + 1} (random roll; rarity estimate +${NETHER_RARITY_SPELL_COST} per added spell).`,
        path: `party.${i}.nether.spellIds.${k}`,
        from: fromId,
        to: toId,
        requires: netherContentReq(toId != null),
        cost: added ? { netherRarity: NETHER_RARITY_SPELL_COST } : {},
        destructive: fromId != null && toId !== fromId,
        downgrade: fromId != null && toId == null,
        effect: { kind: 'set', segments: ['party', i, 'nether', 'spellIds', k], value: toId },
      });
    }

    if (curN.extraGemSlots !== tgtN.extraGemSlots) {
      const id = addAction({
        id: `slot-${i}-nether-extra-gems`,
        category: 'nether',
        slotIndex: i,
        title: `Set ${slotPrefix} Nether extra Spell Gem slots to ${tgtN.extraGemSlots}`,
        detail: `Extra Nether Spell Gem slots ${curN.extraGemSlots} → ${tgtN.extraGemSlots}.`,
        path: `party.${i}.nether.extraGemSlots`,
        from: curN.extraGemSlots,
        to: tgtN.extraGemSlots,
        requires: netherContentReq(tgtN.extraGemSlots > 0 || tgtN.enabled),
        cost: {},
        destructive: false,
        downgrade: tgtN.extraGemSlots < curN.extraGemSlots,
        effect: { kind: 'set', segments: ['party', i, 'nether', 'extraGemSlots'], value: tgtN.extraGemSlots },
      });
      if (tgtN.extraGemSlots > 0 && !gemSlotProviderIds[i].includes(id)) gemSlotProviderIds[i].push(id);
    }

    const curManualSlots = curSlot.gemSlotBonus ?? 0;
    const tgtManualSlots = tgtSlot.gemSlotBonus ?? 0;
    if (curManualSlots !== tgtManualSlots) {
      const id = addAction({
        id: `slot-${i}-gem-manual-slots`,
        category: 'gem-slots',
        slotIndex: i,
        title: `Set ${slotPrefix} manual Spell Gem slots to ${tgtManualSlots}`,
        detail: `Manual Spell Gem slots ${curManualSlots} → ${tgtManualSlots}.`,
        path: `party.${i}.gemSlotBonus`,
        from: curManualSlots > 0 ? curManualSlots : null,
        to: tgtManualSlots > 0 ? tgtManualSlots : null,
        requires: [],
        cost: {},
        destructive: false,
        downgrade: tgtManualSlots < curManualSlots,
        effect: tgtManualSlots > 0
          ? { kind: 'set', segments: ['party', i, 'gemSlotBonus'], value: tgtManualSlots }
          : { kind: 'delete', segments: ['party', i, 'gemSlotBonus'] },
      });
      if (tgtManualSlots > 0 && !gemSlotProviderIds[i].includes(id)) gemSlotProviderIds[i].push(id);
    }

    /* Spell Gems */
    const curGems = curSlot.gems;
    const tgtGems = tgtSlot.gems;
    const maxGemLen = Math.max(curGems.length, tgtGems.length);
    for (let gi = 0; gi < maxGemLen; gi += 1) {
      const curGem = curGems[gi] ?? makeEmptyGem();
      const tgtGem = tgtGems[gi] ?? makeEmptyGem();
      const gemLabel = `${slotPrefix} · Gem ${gi + 1}`;
      let gemSpellActionId: string | null = null;
      let gemTierActionId: string | null = null;
      const extraSlotReq = (): string[] =>
        gi >= defaultGemSlotCount ? [...new Set([...gemSlotProviderIds[i], ...capacityProviderActions])] : [];

      if (curGem.spellId !== tgtGem.spellId) {
        const fromId = curGem.spellId;
        const toId = tgtGem.spellId;
        gemSpellActionId = addAction({
          id: `slot-${i}-gem-${gi}-spell`,
          category: 'gem-spell',
          slotIndex: i,
          title: toId
            ? `Set ${gemLabel} to ${spellName(toId)}`
            : `Clear ${gemLabel} spell`,
          detail: `${spellName(fromId)} → ${spellName(toId)}.`,
          path: `party.${i}.gems.${gi}.spellId`,
          from: fromId,
          to: toId,
          requires: toId ? [...creatureReq(), ...extraSlotReq()] : [],
          cost: toId ? { unmodeled: notes('Spell Gem inscription/Crystal cost is not modeled.') } : {},
          destructive: fromId != null && toId !== fromId,
          downgrade: fromId != null && toId == null,
          effect: { kind: 'set', segments: ['party', i, 'gems', gi, 'spellId'], value: toId },
        });
      }

      if (curGem.tier !== tgtGem.tier) {
        const fromTier = curGem.tier;
        const toTier = tgtGem.tier;
        const reqs: string[] = [];
        if (toTier > fromTier || tgtGem.spellId != null) {
          reqs.push(...creatureReq());
          if (gemSpellActionId) reqs.push(gemSpellActionId);
          reqs.push(...extraSlotReq());
        }
        gemTierActionId = addAction({
          id: `slot-${i}-gem-${gi}-tier`,
          category: 'gem-tier',
          slotIndex: i,
          title: toTier > fromTier
            ? `Upgrade ${gemLabel} to tier ${toTier}`
            : `Lower ${gemLabel} to tier ${toTier}`,
          detail: `Gem tier ${fromTier} → ${toTier}; property slots unlock at tiers 5, 10 and 15.`,
          path: `party.${i}.gems.${gi}.tier`,
          from: fromTier,
          to: toTier,
          requires: [...new Set(reqs)],
          cost: toTier > fromTier ? { unmodeled: notes('Spell Gem tier/material cost (Crystal) is not modeled.') } : {},
          destructive: false,
          downgrade: toTier < fromTier,
          effect: { kind: 'set', segments: ['party', i, 'gems', gi, 'tier'], value: toTier },
        });
      }

      for (let pi = 0; pi < 3; pi += 1) {
        const fromId = curGem.propertyIds[pi] ?? null;
        const toId = tgtGem.propertyIds[pi] ?? null;
        if (fromId === toId) continue;
        const propName = (id: string | null) => (id ? index.gemPropById.get(id)?.name ?? id : 'empty');
        const reqs: string[] = [];
        if (toId != null) {
          reqs.push(...creatureReq());
          if (gemSpellActionId) reqs.push(gemSpellActionId);
          if (gemTierActionId) reqs.push(gemTierActionId);
          reqs.push(...extraSlotReq());
        }
        addAction({
          id: `slot-${i}-gem-${gi}-prop-${pi}`,
          category: 'gem-property',
          slotIndex: i,
          title: toId
            ? `Add ${propName(toId)} to ${gemLabel}`
            : `Clear ${gemLabel} property ${pi + 1}`,
          detail: `Property slot ${pi + 1}: ${propName(fromId)} → ${propName(toId)}.`,
          path: `party.${i}.gems.${gi}.propertyIds.${pi}`,
          from: fromId,
          to: toId,
          requires: [...new Set(reqs)],
          cost: toId ? { unmodeled: notes('Gem property jewel cost is not modeled.') } : {},
          destructive: fromId != null && toId !== fromId,
          downgrade: fromId != null && toId == null,
          effect: { kind: 'set', segments: ['party', i, 'gems', gi, 'propertyIds', pi], value: toId },
        });
      }
    }

    if (curGems.length !== tgtGems.length) {
      const shrinking = tgtGems.length < curGems.length;
      const removedContent = shrinking && curGems.slice(tgtGems.length).some((g) =>
        !!g.spellId || g.tier > 1 || (g.propertyIds ?? []).some(Boolean));
      addAction({
        id: `slot-${i}-gems-length`,
        category: 'gem-slots',
        slotIndex: i,
        title: tgtGems.length > curGems.length
          ? `Open ${tgtGems.length - curGems.length} more Spell Gem slot${tgtGems.length - curGems.length === 1 ? '' : 's'} in ${slotPrefix}`
          : `Trim ${slotPrefix} Spell Gem list to ${tgtGems.length} slot${tgtGems.length === 1 ? '' : 's'}`,
        detail: `Spell Gem slots ${curGems.length} → ${tgtGems.length}.`,
        path: `party.${i}.gems.length`,
        from: curGems.length,
        to: tgtGems.length,
        requires: tgtGems.length > curGems.length
          ? [...new Set([...creatureReq(), ...gemSlotProviderIds[i], ...capacityProviderActions])]
          : [],
        cost: {},
        destructive: removedContent,
        downgrade: removedContent,
        effect: { kind: 'gems-length', slotIndex: i, length: tgtGems.length },
      });
    }
  }

  /* --- Relics -------------------------------------------------------- */
  const curRelicMap = new Map<string, RelicPlan>();
  for (const plan of current.relics ?? []) {
    if (!plan || !plan.relicId || curRelicMap.has(plan.relicId)) continue;
    curRelicMap.set(plan.relicId, plan);
  }
  const tgtRelicMap = new Map<string, RelicPlan>();
  for (const plan of target.relics ?? []) {
    if (!plan || !plan.relicId || !index.relicById.has(plan.relicId) || tgtRelicMap.has(plan.relicId)) continue;
    tgtRelicMap.set(plan.relicId, plan);
  }
  const relicIds = [...new Set([...curRelicMap.keys(), ...tgtRelicMap.keys()])].sort((a, b) => a.localeCompare(b));
  const bearerReq = (bearer: number | null): string[] => {
    if (bearer == null || bearer < 0 || bearer >= 6) return [];
    const cid = creatureActionIds[bearer];
    return cid ? [cid] : [];
  };
  for (const relicId of relicIds) {
    const curPlan = curRelicMap.get(relicId);
    const tgtPlan = tgtRelicMap.get(relicId);
    const name = relicName(relicId);
    if (!curPlan && tgtPlan) {
      const rank = Math.max(1, Math.round(tgtPlan.rank || 1));
      const cost = relicCostTotal(rank, data).total;
      addAction({
        id: `relic-add:${relicId}`,
        category: 'relic',
        title: `Unlock Relic ${name} (rank ${rank})`,
        detail: `${cost.toLocaleString('en-US')} Piety${tgtPlan.bearer != null ? ` · attune to Slot ${tgtPlan.bearer + 1}` : ''}.`,
        path: `relics.${relicId}`,
        from: null,
        to: { relicId, bearer: tgtPlan.bearer ?? null, rank },
        requires: bearerReq(tgtPlan.bearer ?? null),
        cost: { piety: cost },
        destructive: false,
        downgrade: false,
        effect: {
          kind: 'relic-add',
          relicId,
          bearer: tgtPlan.bearer ?? null,
          rank,
          planId: tgtPlan.id,
        },
      });
      continue;
    }
    if (curPlan && !tgtPlan) {
      addAction({
        id: `relic-remove:${relicId}`,
        category: 'relic',
        title: `Remove Relic ${name}`,
        detail: `Unequip ${name} (rank ${curPlan.rank}) from the plan.`,
        path: `relics.${relicId}`,
        from: { relicId, bearer: curPlan.bearer ?? null, rank: curPlan.rank },
        to: null,
        requires: [],
        cost: {},
        destructive: true,
        downgrade: true,
        effect: { kind: 'relic-remove', relicId },
      });
      continue;
    }
    if (!curPlan || !tgtPlan) continue;
    const fromRank = Math.max(1, Math.round(curPlan.rank || 1));
    const toRank = Math.max(1, Math.round(tgtPlan.rank || 1));
    if (fromRank !== toRank) {
      const piety = toRank > fromRank
        ? Math.max(0, relicCostTotal(toRank, data).total - relicCostTotal(fromRank, data).total)
        : 0;
      addAction({
        id: `relic-rank:${relicId}`,
        category: 'relic',
        title: toRank > fromRank
          ? `Rank Relic ${name} to ${toRank}`
          : `Lower Relic ${name} to rank ${toRank}`,
        detail: `Relic rank ${fromRank} → ${toRank}${piety ? ` · +${piety.toLocaleString('en-US')} Piety` : ''}.`,
        path: `relics.${relicId}.rank`,
        from: fromRank,
        to: toRank,
        requires: [],
        cost: piety > 0 ? { piety } : {},
        destructive: false,
        downgrade: toRank < fromRank,
        effect: { kind: 'relic-rank', relicId, rank: toRank },
      });
    }
    const curBearer = curPlan.bearer ?? null;
    const tgtBearer = tgtPlan.bearer ?? null;
    if (curBearer !== tgtBearer) {
      addAction({
        id: `relic-bearer:${relicId}`,
        category: 'relic',
        title: `Move Relic ${name} to ${tgtBearer != null ? `Slot ${tgtBearer + 1}` : 'no bearer'}`,
        detail: `Bearer Slot ${curBearer != null ? curBearer + 1 : 'none'} → ${tgtBearer != null ? tgtBearer + 1 : 'none'} (attunement is free).`,
        path: `relics.${relicId}.bearer`,
        from: curBearer,
        to: tgtBearer,
        requires: bearerReq(tgtBearer),
        cost: {},
        destructive: false,
        downgrade: false,
        effect: { kind: 'relic-bearer', relicId, bearer: tgtBearer },
      });
    }
  }

  /* --- Cards --------------------------------------------------------- */
  const curCards: Record<string, number> = {};
  for (const [cid, tier] of Object.entries(current.cardTargets ?? {})) {
    if (typeof tier === 'number' && tier > 0) curCards[cid] = tier;
  }
  const tgtCards: Record<string, number> = {};
  for (const [cid, tier] of Object.entries(target.cardTargets ?? {})) {
    if (typeof tier === 'number' && tier > 0) tgtCards[cid] = tier;
  }
  for (const cid of [...new Set([...Object.keys(curCards), ...Object.keys(tgtCards)])].sort()) {
    const fromTier = curCards[cid] ?? 0;
    const toTier = tgtCards[cid] ?? 0;
    if (fromTier === toTier) continue;
    const family = cardName(cid);
    if (fromTier === 0 && toTier > 0) {
      const copies = cardRequired(index, cid, toTier);
      addAction({
        id: `card:${cid}`,
        category: 'card',
        title: `Collect cards for ${family} (Tier ${toTier})`,
        detail: `${copies} ${family} card copies required for Tier ${toTier}.`,
        path: `cardTargets.${cid}`,
        from: 0,
        to: toTier,
        requires: [],
        cost: copies > 0 ? { cardCopies: copies } : {},
        destructive: false,
        downgrade: false,
        effect: { kind: 'set', segments: ['cardTargets', cid], value: toTier },
      });
    } else if (toTier === 0) {
      addAction({
        id: `card-remove:${cid}`,
        category: 'card',
        title: `Remove ${family} card target`,
        detail: `Card target Tier ${fromTier} → none.`,
        path: `cardTargets.${cid}`,
        from: fromTier,
        to: 0,
        requires: [],
        cost: {},
        destructive: true,
        downgrade: true,
        effect: { kind: 'delete', segments: ['cardTargets', cid] },
      });
    } else {
      const copies = Math.max(0, cardRequired(index, cid, toTier) - cardRequired(index, cid, fromTier));
      addAction({
        id: `card-tier:${cid}`,
        category: 'card',
        title: toTier > fromTier
          ? `Raise ${family} card target to Tier ${toTier}`
          : `Lower ${family} card target to Tier ${toTier}`,
        detail: `Card Tier ${fromTier} → ${toTier}${copies ? ` · +${copies} copies` : ''}.`,
        path: `cardTargets.${cid}`,
        from: fromTier,
        to: toTier,
        requires: [],
        cost: copies > 0 ? { cardCopies: copies } : {},
        destructive: false,
        downgrade: toTier < fromTier,
        effect: { kind: 'set', segments: ['cardTargets', cid], value: toTier },
      });
    }
  }

  /* --- Guilds -------------------------------------------------------- */
  const curGuilds: Record<string, number> = {};
  for (const [gid, rank] of Object.entries(current.guildTargets ?? {})) {
    if (typeof rank === 'number' && rank > 0) curGuilds[gid] = rank;
  }
  const tgtGuilds: Record<string, number> = {};
  for (const [gid, rank] of Object.entries(target.guildTargets ?? {})) {
    if (typeof rank === 'number' && rank > 0) tgtGuilds[gid] = rank;
  }
  for (const gid of [...new Set([...Object.keys(curGuilds), ...Object.keys(tgtGuilds)])].sort()) {
    const fromRank = curGuilds[gid] ?? 0;
    const toRank = tgtGuilds[gid] ?? 0;
    if (fromRank === toRank) continue;
    const name = guildName(gid);
    if (toRank === 0) {
      addAction({
        id: `guild-remove:${gid}`,
        category: 'guild',
        title: `Remove ${name} guild target`,
        detail: `Guild rank target ${fromRank} → none.`,
        path: `guildTargets.${gid}`,
        from: fromRank,
        to: 0,
        requires: [],
        cost: {},
        destructive: true,
        downgrade: true,
        effect: { kind: 'delete', segments: ['guildTargets', gid] },
      });
    } else {
      const delta = toRank > fromRank ? toRank - fromRank : 0;
      addAction({
        id: `guild:${gid}`,
        category: 'guild',
        title: toRank > fromRank
          ? `Raise ${name} guild target to rank ${toRank}`
          : `Lower ${name} guild target to rank ${toRank}`,
        detail: `Guild rank target ${fromRank} → ${toRank}${delta ? ` · +${delta} ranks` : ''}.`,
        path: `guildTargets.${gid}`,
        from: fromRank,
        to: toRank,
        requires: [],
        cost: delta > 0 ? { guildRanks: delta } : {},
        destructive: false,
        downgrade: toRank < fromRank,
        effect: { kind: 'set', segments: ['guildTargets', gid], value: toRank },
      });
    }
  }

  return {
    fromFingerprint: loadoutFingerprint(current, data),
    targetFingerprint: loadoutFingerprint(target, data),
    actions,
    summary: upgradePlanSummary(actions),
  };
}

// ---------------------------------------------------------------------------
// Prerequisite expansion
// ---------------------------------------------------------------------------
/**
 * Expand selected action ids with every transitive prerequisite, returning ids in plan order.
 * Unknown ids are ignored; cycles are tolerated.
 */
export function expandPrerequisites(
  plan: UpgradePlan | readonly UpgradeAction[],
  selectedIds: Iterable<string>,
): string[] {
  const actions: readonly UpgradeAction[] = Array.isArray(plan) ? plan : (plan as UpgradePlan).actions;
  const byId = new Map(actions.map((a) => [a.id, a]));
  const needed = new Set<string>();
  const stack = [...selectedIds];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (!byId.has(id) || needed.has(id)) continue;
    needed.add(id);
    const action = byId.get(id)!;
    for (const req of action.requires ?? []) {
      if (!needed.has(req)) stack.push(req);
    }
  }
  return actions.filter((a) => needed.has(a.id)).map((a) => a.id);
}

// ---------------------------------------------------------------------------
// Applying selected actions
// ---------------------------------------------------------------------------
export interface ApplyUpgradeOptions {
  /** Override updatedAt for deterministic tests; defaults to now. */
  now?: string | Date;
  /**
   * Skip validateBuild (simulation candidates only need the applied loadout). Validation arrays
   * stay empty and ok=true; default false keeps full legality output.
   */
  skipValidation?: boolean;
  /** Skip the semantic loadout equality check (`exact` stays false); default false. */
  skipExact?: boolean;
}

export interface ApplyUpgradeResult {
  build: Build;
  validation: ValidationIssue[];
  /** Error-severity validation messages (empty when the applied result is legal). */
  errors: string[];
  warnings: ValidationIssue[];
  ok: boolean;
  /** True when the applied build's semantic loadout equals the target. */
  exact: boolean;
  appliedActionIds: string[];
}

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function ensureApplyBuildShape(build: Build, data: AppData): void {
  if (!Array.isArray(build.party)) build.party = [];
  while (build.party.length < 6) {
    const slot = createEmptySlot(defaultGemSlots(data));
    slot.id = `slot_${build.party.length + 1}`;
    build.party.push(slot);
  }
  if (build.party.length > 6) build.party.length = 6;
  for (const slot of build.party) {
    if (!slot.artifact || typeof slot.artifact !== 'object') slot.artifact = makeEmptyArtifact();
    slot.artifact.statSlots = padList(slot.artifact.statSlots, 3, null);
    slot.artifact.trickSlots = padList(slot.artifact.trickSlots, 2, null);
    if (!slot.nether || typeof slot.nether !== 'object') slot.nether = makeEmptyNether();
    slot.nether.traitIds = padList(slot.nether.traitIds, 3, null);
    slot.nether.spellIds = padList(slot.nether.spellIds, 3, null);
    if (!Array.isArray(slot.gems)) slot.gems = [];
    slot.notes = typeof slot.notes === 'string' ? slot.notes : '';
    slot.nether.note = typeof slot.nether.note === 'string' ? slot.nether.note : '';
  }
  if (!build.perkRanks || typeof build.perkRanks !== 'object') build.perkRanks = {};
  if (!Array.isArray(build.anointments)) build.anointments = [];
  if (!Array.isArray(build.relics)) build.relics = [];
  if (!build.cardTargets || typeof build.cardTargets !== 'object') build.cardTargets = {};
  if (!build.guildTargets || typeof build.guildTargets !== 'object') build.guildTargets = {};
}

function setAtSegments(root: unknown, segments: (string | number)[], value: unknown): void {
  let cur = root as Record<string | number, unknown>;
  for (let idx = 0; idx < segments.length - 1; idx += 1) {
    const seg = segments[idx];
    const nextSeg = segments[idx + 1];
    if (cur[seg] == null || typeof cur[seg] !== 'object') {
      const isGemElement = segments[0] === 'party' && segments[2] === 'gems' && idx === 3;
      if (isGemElement) cur[seg] = makeEmptyGem();
      else cur[seg] = typeof nextSeg === 'number' ? [] : {};
    }
    cur = cur[seg] as Record<string | number, unknown>;
  }
  cur[segments[segments.length - 1]] = value;
}

function deleteAtSegments(root: unknown, segments: (string | number)[]): void {
  let cur = root as Record<string | number, unknown>;
  for (let idx = 0; idx < segments.length - 1; idx += 1) {
    const seg = segments[idx];
    if (cur == null || typeof cur !== 'object') return;
    cur = cur[seg] as Record<string | number, unknown>;
  }
  if (cur && typeof cur === 'object') delete cur[segments[segments.length - 1]];
}

function applyActionEffect(build: Build, target: Build, action: UpgradeAction): void {
  const effect = action.effect;
  switch (effect.kind) {
    case 'set':
      setAtSegments(build, effect.segments, effect.value);
      break;
    case 'delete':
      deleteAtSegments(build, effect.segments);
      break;
    case 'list-add': {
      const list = Array.isArray(build[effect.list]) ? build[effect.list] as string[] : [];
      if (!list.includes(effect.value)) list.push(effect.value);
      build[effect.list] = list;
      break;
    }
    case 'list-remove': {
      const list = Array.isArray(build[effect.list]) ? build[effect.list] as string[] : [];
      build[effect.list] = list.filter((x) => x !== effect.value);
      break;
    }
    case 'gems-length': {
      const slot = build.party[effect.slotIndex];
      if (!slot) break;
      if (!Array.isArray(slot.gems)) slot.gems = [];
      if (effect.length < slot.gems.length) slot.gems = slot.gems.slice(0, effect.length);
      while (slot.gems.length < effect.length) slot.gems.push(makeEmptyGem());
      break;
    }
    case 'relic-add': {
      if (!Array.isArray(build.relics)) build.relics = [];
      const targetPlan = (target.relics ?? []).find((r) => r.relicId === effect.relicId);
      const existing = build.relics.find((r) => r.relicId === effect.relicId);
      if (existing) {
        existing.bearer = effect.bearer;
        existing.rank = effect.rank;
        break;
      }
      const usedIds = new Set(build.relics.map((r) => r.id));
      let planId = targetPlan?.id ?? effect.planId ?? `relic_${effect.relicId.replace(/[^a-z0-9]+/gi, '_')}`;
      if (usedIds.has(planId)) {
        let n = 2;
        while (usedIds.has(`${planId}_${n}`)) n += 1;
        planId = `${planId}_${n}`;
      }
      build.relics.push({
        id: planId,
        relicId: effect.relicId,
        bearer: effect.bearer,
        rank: effect.rank,
      });
      break;
    }
    case 'relic-remove':
      build.relics = (build.relics ?? []).filter((r) => r.relicId !== effect.relicId);
      break;
    case 'relic-rank': {
      const plan = (build.relics ?? []).find((r) => r.relicId === effect.relicId);
      if (plan) plan.rank = effect.rank;
      break;
    }
    case 'relic-bearer': {
      const plan = (build.relics ?? []).find((r) => r.relicId === effect.relicId);
      if (plan) plan.bearer = effect.bearer;
      break;
    }
    default: {
      const never: never = effect;
      void never;
    }
  }
}

/**
 * Apply selected plan actions (plus transitive prerequisites) to a clone of `current`.
 * Preserves the current build's id, name, createdAt, user notes (build/slot/Nether), slot ids and
 * relic plan ids for existing relics. Returns the resulting build plus validation output; it never
 * mutates `current`. Full selection (all actions) equals the target loadout.
 */
export function applyUpgradeActions(
  current: Build,
  target: Build,
  plan: UpgradePlan,
  selectedIds: Iterable<string>,
  data: AppData,
  index: DataIndexes,
  opts: ApplyUpgradeOptions = {},
): ApplyUpgradeResult {
  const build = deepClone(current);
  ensureApplyBuildShape(build, data);
  const appliedIds = expandPrerequisites(plan, selectedIds);
  const actionById = new Map(plan.actions.map((a) => [a.id, a]));
  for (const id of appliedIds) {
    const action = actionById.get(id);
    if (action) applyActionEffect(build, target, action);
  }
  const now = opts.now instanceof Date ? opts.now.toISOString() : (opts.now ?? new Date().toISOString());
  build.updatedAt = now;

  const validation = opts.skipValidation ? [] : validateBuild(build, data, index);
  const errors = validation.filter((v) => v.severity === 'error').map((v) => v.message);
  const warnings = validation.filter((v) => v.severity === 'warning');
  const exact = opts.skipExact ? false : buildsShareLoadout(build, target, data);

  return {
    build,
    validation,
    errors,
    warnings,
    ok: errors.length === 0,
    exact,
    appliedActionIds: appliedIds,
  };
}

import type { AppData, Build, PartySlot } from './types';
import {
  MAX_GUILD_RANK, activePerkPoints, anointmentCap, artifactCost, artifactTierRules, relicCostTotal, specPerks,
} from './build';
import { normalizePerkOrder } from './perkOrder';
import { inertPositionalPerkIds } from './positional';

export interface MaximizeResult<TDetails = undefined> {
  build: Build;
  changed: boolean;
  summary: string;
  details: TDetails;
}

// ---------------------------------------------------------------------------
// Perks
// ---------------------------------------------------------------------------
export interface MaxPerksOptions {
  /** Also max the active specialization's Ascension perk. */
  includeAscension?: boolean;
}

export interface MaxPerksDetails {
  addedPoints: number;
  totalPoints: number;
  changedPerks: string[];
  skippedAscension: string[];
  /** Positional perks left untouched because Animatus currently disables them. */
  skippedInertPerks: string[];
}

export function maxNonAscensionPerks(
  build: Build,
  data: AppData,
  options: MaxPerksOptions = {},
): MaximizeResult<MaxPerksDetails> {
  const perks = specPerks(build, data);
  const includeAscension = options.includeAscension === true;
  const { spent: spentBefore, ranks } = activePerkPoints(build, data);
  if (perks.length === 0) {
    const summary = !build.specializationId
      ? 'No specialization selected.'
      : 'The selected specialization does not exist in this data snapshot.';
    return {
      build,
      changed: false,
      summary,
      details: { addedPoints: 0, totalPoints: spentBefore, changedPerks: [], skippedAscension: [], skippedInertPerks: [] },
    };
  }

  const order = normalizePerkOrder(build, data);
  const nextRanks: Record<string, number> = { ...build.perkRanks };
  const changedPerks: string[] = [];
  const skippedAscension: string[] = [];
  const skippedInertPerks: string[] = [];
  const inertPositional = inertPositionalPerkIds(build, data);
  let addedPoints = 0;

  for (const p of perks) {
    if (p.ascension && !includeAscension) {
      skippedAscension.push(p.id);
      continue;
    }
    if (inertPositional.has(p.id)) {
      // Disabled by Animatus placement: never spend points ranking an inert positional perk.
      skippedInertPerks.push(p.id);
      continue;
    }
    if (p.ranks <= 0) continue;
    const raw = build.perkRanks[p.id];
    const rawNumber = typeof raw === 'number' && Number.isFinite(raw) ? raw : 0;
    // Never lower a rank that is already at or above the cap.
    if (rawNumber >= p.ranks) continue;
    const currentEffective = ranks[p.id] ?? 0;
    addedPoints += Math.max(0, p.ranks - currentEffective) * p.costPerRank;
    nextRanks[p.id] = p.ranks;
    changedPerks.push(p.id);
  }

  const skippedNote = skippedInertPerks.length > 0
    ? ` (skipped ${skippedInertPerks.length} disabled positional perk${skippedInertPerks.length === 1 ? '' : 's'})`
    : '';
  if (changedPerks.length === 0) {
    const summary = includeAscension
      ? `All perks are already at max rank.${skippedNote}`
      : `All non-Ascension perks are already at max rank.${skippedNote}`;
    return {
      build,
      changed: false,
      summary,
      details: { addedPoints: 0, totalPoints: spentBefore, changedPerks: [], skippedAscension, skippedInertPerks },
    };
  }

  for (const id of changedPerks) {
    if (!order.includes(id)) order.push(id);
  }
  const next: Build = { ...build, perkRanks: nextRanks, perkOrder: order };
  const totalPoints = activePerkPoints(next, data).spent;
  return {
    build: next,
    changed: true,
    summary: `Maxed ${changedPerks.length} perk${changedPerks.length === 1 ? '' : 's'} (+${addedPoints} points; ${totalPoints} total).${skippedNote}`,
    details: { addedPoints, totalPoints, changedPerks, skippedAscension, skippedInertPerks },
  };
}

// ---------------------------------------------------------------------------
// Relics
// ---------------------------------------------------------------------------
export interface MaxRelicChange {
  id: string;
  relicId: string;
  name: string;
  fromRank: number;
  toRank: number;
  addedPiety: number;
}

export interface MaxRelicsDetails {
  addedPiety: number;
  totalPiety: number;
  changedCount: number;
  changes: MaxRelicChange[];
}

export function maxRelicRanks(build: Build, data: AppData): MaximizeResult<MaxRelicsDetails> {
  const maxRank = Math.max(1, Math.round(data.rules.relicRules.maxPerkRank || 100));
  const relicById = new Map(data.relics.map((r) => [r.id, r]));
  const changes: MaxRelicChange[] = [];
  let totalPiety = 0;
  let validPlans = 0;
  let changed = false;
  const nextRelics = (build.relics ?? []).map((plan) => {
    if (!plan.relicId) return plan;
    const relic = relicById.get(plan.relicId);
    if (!relic) return plan;
    validPlans += 1;
    const from = plan.rank;
    if (!Number.isFinite(from) || from >= maxRank) {
      totalPiety += relicCostTotal(from, data).total;
      return plan;
    }
    const addedPiety = Math.max(0, relicCostTotal(maxRank, data).total - relicCostTotal(from, data).total);
    totalPiety += relicCostTotal(maxRank, data).total;
    changes.push({ id: plan.id, relicId: plan.relicId, name: relic.name, fromRank: from, toRank: maxRank, addedPiety });
    changed = true;
    return { ...plan, rank: maxRank };
  });

  const addedPiety = changes.reduce((sum, c) => sum + c.addedPiety, 0);
  if (!changed) {
    const summary = validPlans === 0
      ? 'No planned Relics to max.'
      : `All planned Relics are already at max rank (${maxRank}).`;
    return {
      build,
      changed: false,
      summary,
      details: { addedPiety: 0, totalPiety, changedCount: 0, changes: [] },
    };
  }
  const next: Build = { ...build, relics: nextRelics };
  return {
    build: next,
    changed: true,
    summary: `Maxed ${changes.length} Relic${changes.length === 1 ? '' : 's'} (+${addedPiety} Piety; ${totalPiety} total).`,
    details: { addedPiety, totalPiety, changedCount: changes.length, changes },
  };
}

// ---------------------------------------------------------------------------
// Card sets
// ---------------------------------------------------------------------------
export interface MaxCardChange {
  cardId: string;
  family: string;
  from: number;
  to: number;
}

export interface MaxCardDetails {
  changedCount: number;
  totalCount: number;
  changes: MaxCardChange[];
}

export function maxCardTargets(build: Build, data: AppData): MaximizeResult<MaxCardDetails> {
  const cardsById = new Map(data.cards.map((c) => [c.id, c]));
  const entries = Object.entries(build.cardTargets ?? {});
  const changes: MaxCardChange[] = [];
  let totalCount = 0;
  for (const [cardId, from] of entries) {
    const card = cardsById.get(cardId);
    if (!card) continue; // unknown ids are left untouched
    if (!Number.isFinite(from) || from <= 0) continue; // zero/negative tiers are not active targets
    totalCount += 1;
    const maxTier = card.tiers.length;
    if (maxTier <= 0) continue;
    if (from >= maxTier) continue;
    changes.push({ cardId, family: card.family, from, to: maxTier });
  }
  if (changes.length === 0) {
    const summary = entries.length === 0
      ? 'No card targets planned.'
      : totalCount === 0
        ? 'No known card targets to max.'
        : 'All planned card targets are already at max tier.';
    return { build, changed: false, summary, details: { changedCount: 0, totalCount, changes: [] } };
  }
  const nextTargets: Record<string, number> = { ...build.cardTargets };
  for (const ch of changes) nextTargets[ch.cardId] = ch.to;
  const next: Build = { ...build, cardTargets: nextTargets };
  return {
    build: next,
    changed: true,
    summary: `Maxed ${changes.length} card target${changes.length === 1 ? '' : 's'}.`,
    details: { changedCount: changes.length, totalCount, changes },
  };
}

// ---------------------------------------------------------------------------
// Guilds
// ---------------------------------------------------------------------------
export interface MaxGuildChange {
  guildId: string;
  name: string;
  from: number;
  to: number;
}

export interface MaxGuildDetails {
  changedCount: number;
  totalCount: number;
  changes: MaxGuildChange[];
}

export function maxGuildTargets(build: Build, data: AppData): MaximizeResult<MaxGuildDetails> {
  const guildById = new Map(data.reference.guilds.map((g) => [g.id, g]));
  const entries = Object.entries(build.guildTargets ?? {});
  const changes: MaxGuildChange[] = [];
  let totalCount = 0;
  for (const [guildId, from] of entries) {
    const guild = guildById.get(guildId);
    if (!guild) continue; // unknown ids are left untouched
    totalCount += 1;
    if (!Number.isFinite(from) || from >= MAX_GUILD_RANK) continue;
    changes.push({ guildId, name: guild.name, from, to: MAX_GUILD_RANK });
  }
  if (changes.length === 0) {
    const summary = entries.length === 0
      ? 'No guild targets planned.'
      : totalCount === 0
        ? 'No known guild targets to max.'
        : `All planned guild targets are already at max rank (${MAX_GUILD_RANK}).`;
    return { build, changed: false, summary, details: { changedCount: 0, totalCount, changes: [] } };
  }
  const nextTargets: Record<string, number> = { ...build.guildTargets };
  for (const ch of changes) nextTargets[ch.guildId] = ch.to;
  const next: Build = { ...build, guildTargets: nextTargets };
  return {
    build: next,
    changed: true,
    summary: `Maxed ${changes.length} guild target${changes.length === 1 ? '' : 's'}.`,
    details: { changedCount: changes.length, totalCount, changes },
  };
}

// ---------------------------------------------------------------------------
// Artifacts
// ---------------------------------------------------------------------------
export interface MaxArtifactOptions {
  /** Also buy the post-50 extra upgrade (only applied when the tier reaches 50). */
  extraUpgrade?: boolean;
  /** Restrict to one party slot index; otherwise all planned/typed slots are processed. */
  slotIndex?: number;
}

export interface MaxArtifactSlotResult {
  slotIndex: number;
  fromTier: number;
  toTier: number;
  fromExtraUpgrade: boolean;
  toExtraUpgrade: boolean;
  changed: boolean;
  addedBrimstone: number;
  /** artifactCost of the resulting plan for this slot. */
  totalBrimstone: number;
}

export interface MaxArtifactDetails {
  changedCount: number;
  addedBrimstone: number;
  /** artifactCost total across all considered slots after the action. */
  totalBrimstone: number;
  slots: MaxArtifactSlotResult[];
  changes: MaxArtifactSlotResult[];
}

function slotHasArtifactPlan(slot: PartySlot): boolean {
  const art = slot.artifact;
  return !!art.typeId || art.tier > 1 || art.extraUpgrade || art.spellSlotId != null
    || art.statSlots.some(Boolean) || art.trickSlots.some(Boolean) || slot.artifactTraitId != null;
}

export function maxArtifactTier(
  build: Build,
  data: AppData,
  options: MaxArtifactOptions = {},
): MaximizeResult<MaxArtifactDetails> {
  const tierRules = artifactTierRules(data);
  const maxTier = Math.max(1, Math.round(tierRules.maxTier || 50));
  const wantExtra = options.extraUpgrade === true && maxTier >= tierRules.netherTier;
  const slotFilter = options.slotIndex;
  if (slotFilter !== undefined && (!Number.isInteger(slotFilter) || slotFilter < 0 || slotFilter >= build.party.length)) {
    return {
      build,
      changed: false,
      summary: 'No matching Artifact slot.',
      details: { changedCount: 0, addedBrimstone: 0, totalBrimstone: 0, slots: [], changes: [] },
    };
  }

  const considered: MaxArtifactSlotResult[] = [];
  const changes: MaxArtifactSlotResult[] = [];
  let addedBrimstone = 0;
  let totalBrimstone = 0;
  let partyChanged = false;
  const nextParty = build.party.map((slot, slotIndex) => {
    if (slotFilter !== undefined && slotIndex !== slotFilter) return slot;
    if (!slotHasArtifactPlan(slot)) return slot;
    const art = slot.artifact;
    const fromTier = art.tier;
    const fromExtraUpgrade = art.extraUpgrade === true;
    const toTier = Number.isFinite(fromTier) && fromTier >= maxTier ? fromTier : maxTier;
    const toExtraUpgrade = wantExtra ? true : fromExtraUpgrade;
    const changed = toTier !== fromTier || toExtraUpgrade !== fromExtraUpgrade;
    const beforeCost = artifactCost(fromTier, fromExtraUpgrade, data).total;
    const afterCost = artifactCost(toTier, toExtraUpgrade, data).total;
    const slotAdded = changed ? Math.max(0, afterCost - beforeCost) : 0;
    const entry: MaxArtifactSlotResult = {
      slotIndex,
      fromTier,
      toTier,
      fromExtraUpgrade,
      toExtraUpgrade,
      changed,
      addedBrimstone: slotAdded,
      totalBrimstone: afterCost,
    };
    considered.push(entry);
    totalBrimstone += afterCost;
    if (changed) {
      addedBrimstone += slotAdded;
      changes.push(entry);
      partyChanged = true;
      return { ...slot, artifact: { ...art, tier: toTier, extraUpgrade: toExtraUpgrade } };
    }
    return slot;
  });

  if (!partyChanged) {
    let summary = `All planned Artifacts are already at max tier${wantExtra ? ' with the extra upgrade' : ''}.`;
    if (considered.length === 0) {
      summary = slotFilter !== undefined
        ? `No planned Artifact in Slot ${slotFilter + 1}.`
        : 'No planned Artifacts to upgrade.';
    }
    return {
      build,
      changed: false,
      summary,
      details: { changedCount: 0, addedBrimstone: 0, totalBrimstone, slots: considered, changes: [] },
    };
  }

  const next: Build = { ...build, party: nextParty };
  return {
    build: next,
    changed: true,
    summary: `Upgraded ${changes.length} Artifact${changes.length === 1 ? '' : 's'} (+${addedBrimstone} Brimstone; ${totalBrimstone} total).`,
    details: { changedCount: changes.length, addedBrimstone, totalBrimstone, slots: considered, changes },
  };
}

// ---------------------------------------------------------------------------
// Spell Gems
// ---------------------------------------------------------------------------
export interface MaxGemChange {
  slotIndex: number;
  gemIndex: number;
  fromTier: number;
  toTier: number;
}

export interface MaxGemDetails {
  changedCount: number;
  totalCount: number;
  changes: MaxGemChange[];
}

export function maxGemTiers(build: Build, data: AppData): MaximizeResult<MaxGemDetails> {
  const maxTier = Math.max(1, Math.round(data.rules.spellGemRules.maxTier || 15));
  const changes: MaxGemChange[] = [];
  let totalCount = 0;
  let partyChanged = false;
  const nextParty = build.party.map((slot, slotIndex) => {
    let slotChanged = false;
    const nextGems = slot.gems.map((gem, gemIndex) => {
      if (typeof gem.spellId !== 'string' || gem.spellId.trim().length === 0) return gem;
      totalCount += 1;
      const from = gem.tier;
      if (!Number.isFinite(from) || from >= maxTier) return gem;
      changes.push({ slotIndex, gemIndex, fromTier: from, toTier: maxTier });
      slotChanged = true;
      return { ...gem, tier: maxTier };
    });
    if (!slotChanged) return slot;
    partyChanged = true;
    return { ...slot, gems: nextGems };
  });

  if (!partyChanged) {
    const summary = totalCount === 0
      ? 'No Spell Gems with a spell selected.'
      : `All selected Spell Gems are already at max tier (${maxTier}).`;
    return { build, changed: false, summary, details: { changedCount: 0, totalCount, changes: [] } };
  }
  const next: Build = { ...build, party: nextParty };
  return {
    build: next,
    changed: true,
    summary: `Maxed ${changes.length} Spell Gem${changes.length === 1 ? '' : 's'} to tier ${maxTier}.`,
    details: { changedCount: changes.length, totalCount, changes },
  };
}

// ---------------------------------------------------------------------------
// Nether Stone
// ---------------------------------------------------------------------------
export const NETHER_RARITY_TRAIT_COST = 150;
export const NETHER_RARITY_SPELL_COST = 75;
export const NETHER_RARITY_CAP = 9999;
export const MAX_NETHER_EXTRA_GEM_SLOTS = 8;

function countNonEmptyIds(ids: (string | null)[] | null | undefined): number {
  if (!Array.isArray(ids)) return 0;
  let count = 0;
  for (const id of ids) {
    if (typeof id === 'string' && id.trim().length > 0) count += 1;
  }
  return count;
}

/** Estimated Nether Stone rarity budget for a slot: 150 per non-empty trait, 75 per non-empty spell, capped at 9999. */
export function netherRarityEstimate(build: Build, slotIndex: number): number {
  const slot = build.party[slotIndex];
  if (!slot) return 0;
  const traits = countNonEmptyIds(slot.nether.traitIds);
  const spells = countNonEmptyIds(slot.nether.spellIds);
  return Math.min(NETHER_RARITY_CAP, traits * NETHER_RARITY_TRAIT_COST + spells * NETHER_RARITY_SPELL_COST);
}

export interface NetherRarityChange {
  slotIndex: number;
  fromRarity: number;
  toRarity: number;
}

export interface NetherRarityDetails {
  changedCount: number;
  changes: NetherRarityChange[];
}

export function setNetherEstimateRarity(
  build: Build,
  slotIndex?: number,
): MaximizeResult<NetherRarityDetails>;
export function setNetherEstimateRarity(
  build: Build,
  data: AppData | null | undefined,
  slotIndex?: number,
): MaximizeResult<NetherRarityDetails>;
export function setNetherEstimateRarity(
  build: Build,
  arg?: number | AppData | null,
  maybeSlotIndex?: number,
): MaximizeResult<NetherRarityDetails> {
  const slotIndex = typeof arg === 'number' ? arg : maybeSlotIndex;
  if (slotIndex !== undefined && (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= build.party.length)) {
    return {
      build,
      changed: false,
      summary: 'No matching Nether Stone slot.',
      details: { changedCount: 0, changes: [] },
    };
  }
  const changes: NetherRarityChange[] = [];
  let partyChanged = false;
  const nextParty = build.party.map((slot, idx) => {
    if (slotIndex !== undefined && idx !== slotIndex) return slot;
    const estimate = netherRarityEstimate(build, idx);
    const current = slot.nether.rarity;
    if (estimate <= 0 || !Number.isFinite(current) || estimate <= current) return slot;
    changes.push({ slotIndex: idx, fromRarity: current, toRarity: estimate });
    partyChanged = true;
    return { ...slot, nether: { ...slot.nether, rarity: estimate } };
  });
  if (!partyChanged) {
    const anyContent = slotIndex !== undefined
      ? netherRarityEstimate(build, slotIndex) > 0
      : build.party.some((_, idx) => netherRarityEstimate(build, idx) > 0);
    const summary = anyContent
      ? 'Nether Stone rarity is already at or above the estimate.'
      : 'No Nether Stone traits or spells to estimate.';
    return { build, changed: false, summary, details: { changedCount: 0, changes: [] } };
  }
  const next: Build = { ...build, party: nextParty };
  return {
    build: next,
    changed: true,
    summary: changes.length === 1 && slotIndex !== undefined
      ? `Set Nether Stone rarity estimate to ${changes[0].toRarity}.`
      : `Set Nether Stone rarity estimates on ${changes.length} slot${changes.length === 1 ? '' : 's'}.`,
    details: { changedCount: changes.length, changes },
  };
}

export interface MaxNetherGemSlotsChange {
  slotIndex: number;
  from: number;
  to: number;
}

export interface MaxNetherGemSlotsDetails {
  changedCount: number;
  changes: MaxNetherGemSlotsChange[];
}

export function maxNetherExtraGemSlots(
  build: Build,
  data: AppData,
): MaximizeResult<MaxNetherGemSlotsDetails> {
  const rawMax = data.rules.netherStoneRules.estimatedMaxSpellSlots;
  const maxSlots = Math.max(0, Math.round(Number.isFinite(rawMax) ? rawMax : MAX_NETHER_EXTRA_GEM_SLOTS));
  const changes: MaxNetherGemSlotsChange[] = [];
  let enabledCount = 0;
  let partyChanged = false;
  const nextParty = build.party.map((slot, slotIndex) => {
    if (!slot.nether.enabled) return slot; // never enables Nether
    enabledCount += 1;
    const from = slot.nether.extraGemSlots;
    if (!Number.isFinite(from) || from >= maxSlots) return slot;
    changes.push({ slotIndex, from, to: maxSlots });
    partyChanged = true;
    return { ...slot, nether: { ...slot.nether, extraGemSlots: maxSlots } };
  });
  if (!partyChanged) {
    const summary = enabledCount === 0
      ? 'No enabled Nether Stones.'
      : `All enabled Nether Stones are already at max extra Spell Gem slots (${maxSlots}).`;
    return { build, changed: false, summary, details: { changedCount: 0, changes: [] } };
  }
  const next: Build = { ...build, party: nextParty };
  return {
    build: next,
    changed: true,
    summary: `Set Nether extra Spell Gem slots to ${maxSlots} on ${changes.length} slot${changes.length === 1 ? '' : 's'}.`,
    details: { changedCount: changes.length, changes },
  };
}

// ---------------------------------------------------------------------------
// Anointments
// ---------------------------------------------------------------------------
export interface TrimAnointmentsDetails {
  removedCount: number;
  removedIneligibleCount: number;
  removedDuplicateCount: number;
  removedOverCapCount: number;
  kept: string[];
}

export function trimAnointments(build: Build, data: AppData): MaximizeResult<TrimAnointmentsDetails> {
  const cap = anointmentCap(build, data);
  const perkById = new Map(data.perks.map((p) => [p.id, p]));
  const kept: string[] = [];
  const seen = new Set<string>();
  let removedIneligibleCount = 0;
  let removedDuplicateCount = 0;
  let removedOverCapCount = 0;

  for (const pid of build.anointments ?? []) {
    const perk = perkById.get(pid);
    if (!perk || !perk.anointmentEligible) {
      removedIneligibleCount += 1;
      continue;
    }
    if (seen.has(pid)) {
      removedDuplicateCount += 1;
      continue;
    }
    seen.add(pid);
    if (kept.length >= cap) {
      removedOverCapCount += 1;
      continue;
    }
    kept.push(pid);
  }

  const removedCount = removedIneligibleCount + removedDuplicateCount + removedOverCapCount;
  const current = build.anointments ?? [];
  if (removedCount === 0 && kept.length === current.length) {
    const summary = current.length === 0
      ? 'No Anointments equipped.'
      : `Anointments are already valid (${kept.length}/${cap}).`;
    return {
      build,
      changed: false,
      summary,
      details: { removedCount: 0, removedIneligibleCount: 0, removedDuplicateCount: 0, removedOverCapCount: 0, kept },
    };
  }
  const next: Build = { ...build, anointments: kept };
  return {
    build: next,
    changed: true,
    summary: `Trimmed ${removedCount} Anointment${removedCount === 1 ? '' : 's'}; kept ${kept.length}/${cap}.`,
    details: { kept, removedCount, removedIneligibleCount, removedDuplicateCount, removedOverCapCount },
  };
}

// ---------------------------------------------------------------------------
// Header menu summary
// ---------------------------------------------------------------------------
export type MaximizeOptionId =
  | 'max-perks'
  | 'max-perks-ascension'
  | 'max-relics'
  | 'max-cards'
  | 'max-guilds'
  | 'max-artifact-tiers'
  | 'max-artifact-complete'
  | 'max-gem-tiers'
  | 'max-nether-extra-gems'
  | 'estimate-nether-rarity'
  | 'trim-anointments';

export interface MaximizeOptionCost {
  currency: string;
  added: number;
  total: number;
}

export interface MaximizeOptionSummary {
  id: MaximizeOptionId;
  label: string;
  available: boolean;
  disabledReason?: string;
  summary: string;
  changedCount: number;
  cost?: MaximizeOptionCost;
}

export interface MaximizeOptionsSummary {
  options: MaximizeOptionSummary[];
  availableCount: number;
  anyAvailable: boolean;
}

export function maximizeOptions(build: Build, data: AppData): MaximizeOptionsSummary {
  const perks = maxNonAscensionPerks(build, data);
  const perksAscension = maxNonAscensionPerks(build, data, { includeAscension: true });
  const relics = maxRelicRanks(build, data);
  const cards = maxCardTargets(build, data);
  const guilds = maxGuildTargets(build, data);
  const artifactTiers = maxArtifactTier(build, data);
  const artifactComplete = maxArtifactTier(build, data, { extraUpgrade: true });
  const gemTiers = maxGemTiers(build, data);
  const netherExtra = maxNetherExtraGemSlots(build, data);
  const netherRarity = setNetherEstimateRarity(build, data);
  const trims = trimAnointments(build, data);

  const option = (
    id: MaximizeOptionId,
    label: string,
    result: MaximizeResult<unknown>,
    changedCount: number,
    cost?: MaximizeOptionCost,
  ): MaximizeOptionSummary => {
    const available = result.changed;
    return {
      id,
      label,
      available,
      ...(available ? {} : { disabledReason: result.summary }),
      summary: result.summary,
      changedCount,
      ...(cost ? { cost } : {}),
    };
  };

  const options: MaximizeOptionSummary[] = [
    option('max-perks', 'Max non-Ascension perks', perks, perks.details.changedPerks.length, {
      currency: 'perk points',
      added: perks.details.addedPoints,
      total: perks.details.totalPoints,
    }),
    option('max-perks-ascension', 'Max all perks (include Ascension)', perksAscension, perksAscension.details.changedPerks.length, {
      currency: 'perk points',
      added: perksAscension.details.addedPoints,
      total: perksAscension.details.totalPoints,
    }),
    option('max-relics', 'Max Relic ranks', relics, relics.details.changedCount, {
      currency: 'Piety',
      added: relics.details.addedPiety,
      total: relics.details.totalPiety,
    }),
    option('max-cards', 'Max card set targets', cards, cards.details.changedCount),
    option('max-guilds', 'Max guild targets', guilds, guilds.details.changedCount),
    option('max-artifact-tiers', 'Max Artifact tiers', artifactTiers, artifactTiers.details.changedCount, {
      currency: 'Brimstone',
      added: artifactTiers.details.addedBrimstone,
      total: artifactTiers.details.totalBrimstone,
    }),
    option('max-artifact-complete', 'Max Artifact tiers + extra upgrade', artifactComplete, artifactComplete.details.changedCount, {
      currency: 'Brimstone',
      added: artifactComplete.details.addedBrimstone,
      total: artifactComplete.details.totalBrimstone,
    }),
    option('max-gem-tiers', 'Max Spell Gem tiers', gemTiers, gemTiers.details.changedCount),
    option('max-nether-extra-gems', 'Max Nether extra Spell Gem slots', netherExtra, netherExtra.details.changedCount),
    option('estimate-nether-rarity', 'Set Nether rarity estimates', netherRarity, netherRarity.details.changedCount),
    option('trim-anointments', 'Trim invalid/extra Anointments', trims, trims.details.removedCount),
  ];

  const availableCount = options.filter((o) => o.available).length;
  return { options, availableCount, anyAvailable: availableCount > 0 };
}

import type {
  AppData, ArtifactCostSummary, ArtifactPlan, Build, DataIndexes, GemPlan, IssueSeverity, NetherPlan, PartySlot,
  Perk, RelicCostSummary, ValidationIssue,
} from './types';

export const BASE_GEM_COUNT_FALLBACK = 3;
const uid = (prefix: string) => `${prefix}_${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-3)}`;

export function makeEmptyGem(): GemPlan {
  return { spellId: null, tier: 1, propertyIds: [null, null, null] };
}

export function makeEmptyArtifact(): ArtifactPlan {
  return { typeId: null, tier: 1, extraUpgrade: false, statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: null };
}

export function makeEmptyNether(): NetherPlan {
  return { enabled: false, rarity: 0, traitIds: [null, null, null], spellIds: [null, null, null], extraGemSlots: 0, note: '' };
}

export function createEmptySlot(baseGems = 3): PartySlot {
  return {
    id: uid('slot'),
    creatureId: null,
    fusionId: null,
    artifact: makeEmptyArtifact(),
    artifactTraitId: null,
    nether: makeEmptyNether(),
    gems: Array.from({ length: baseGems }, makeEmptyGem),
    notes: '',
  };
}

export function createEmptyBuild(dataVersion: string, name = 'Untitled build'): Build {
  const now = new Date().toISOString();
  return {
    id: uid('build'),
    name,
    createdAt: now,
    updatedAt: now,
    dataVersion,
    notes: '',
    specializationId: null,
    party: Array.from({ length: 6 }, () => createEmptySlot()),
    perkRanks: {},
    anointments: [],
    ascensionAllSpecs: false,
    relics: [],
    cardTargets: {},
    guildTargets: {},
  };
}

export function propSlotsForTier(tier: number): number {
  if (tier >= 15) return 3;
  if (tier >= 10) return 2;
  if (tier >= 5) return 1;
  return 0;
}

export function defaultGemSlots(data: AppData | null | undefined): number {
  return data?.rules?.spellGemRules?.defaultSlots ?? BASE_GEM_COUNT_FALLBACK;
}

/** Extra creature gem slots granted by artifact Trick Slots ("Spell Gem Slots") and the Nether blueprint. */
export function extraGemSlots(slot: PartySlot, index?: DataIndexes): number {
  let extra = 0;
  for (const modId of slot.artifact.trickSlots) {
    if (!modId) continue;
    const mod = index?.artModById.get(modId);
    if (mod?.key === 'SPELLGEMSLOTS') extra += 1;
  }
  if (slot.nether.enabled) {
    extra += Math.max(0, Math.min(8, slot.nether.extraGemSlots || 0));
  }
  return extra;
}

export function gemSlotCount(slot: PartySlot, data: AppData, index: DataIndexes): number {
  return defaultGemSlots(data) + extraGemSlots(slot, index);
}

/**
 * Resize the stored gems array to match current slot rules, preserving existing entries. Returns a new slot.
 * By default an oversized array is trimmed (used when loading/importing). Pass preserveOverflow = true while
 * editing so lowering a slot bonus keeps the planned gems and lets validation report the overflow instead of
 * silently discarding plans.
 */
export function syncGemSlots(slot: PartySlot, data: AppData, index: DataIndexes, preserveOverflow = false): PartySlot {
  const target = gemSlotCount(slot, data, index);
  if (slot.gems.length === target) return slot;
  if (slot.gems.length > target) {
    return preserveOverflow ? slot : { ...slot, gems: slot.gems.slice(0, target) };
  }
  const gems = [...slot.gems];
  while (gems.length < target) gems.push(makeEmptyGem());
  return { ...slot, gems };
}

export function normalizeBuildGems(build: Build, data: AppData, index: DataIndexes): Build {
  let changed = false;
  const party = build.party.map((slot) => {
    const next = syncGemSlots(slot, data, index);
    if (next !== slot) changed = true;
    return next;
  });
  return changed ? { ...build, party } : build;
}

export function artifactCost(tier: number, extraUpgrade: boolean, data: AppData): ArtifactCostSummary {
  const rules = data.rules.artifactCosts;
  const t = Math.max(1, Math.min(data.rules.artifactRules.maxTier, Math.round(tier || 1)));
  let tierCost = rules.craft;
  for (const row of rules.tierUpgrade) {
    if (row.to <= t) tierCost += row.cost;
  }
  const extra = extraUpgrade ? rules.extraUpgrade : 0;
  return { tierCost, extraUpgrade: extra, total: tierCost + extra };
}

export function relicCostTotal(rank: number, data: AppData): RelicCostSummary {
  const rules = data.rules.relicRules;
  const r = Math.max(1, Math.min(100, Math.round(rank || 1)));
  let upgrades = 0;
  for (let target = 2; target <= r; target += 1) upgrades += target * 100;
  return { unlock: rules.unlockCostPiety, upgrades, total: rules.unlockCostPiety + upgrades };
}

export function specPerks(build: Build, data: AppData): Perk[] {
  if (!build.specializationId) return [];
  const spec = data.specs.find((s) => s.id === build.specializationId);
  if (!spec) return [];
  const set = new Set(spec.perkIds);
  return data.perks.filter((p) => set.has(p.id));
}

export function activePerkPoints(build: Build, data: AppData): { spent: number; ranks: Record<string, number> } {
  const perks = specPerks(build, data);
  let spent = 0;
  const ranks: Record<string, number> = {};
  for (const p of perks) {
    const r = Math.max(0, Math.min(p.ranks, Math.round(build.perkRanks[p.id] ?? 0)));
    if (r > 0) {
      ranks[p.id] = r;
      spent += r * p.costPerRank;
    }
  }
  return { spent, ranks };
}

export function isRoyalPerkActive(build: Build, data: AppData, perkName: string): boolean {
  const spec = data.specs.find((s) => s.id === build.specializationId);
  if (!spec || spec.name !== 'Royal') return false;
  const perk = data.perks.find((p) => p.specName === 'Royal' && p.name === perkName);
  return !!perk && (build.perkRanks[perk.id] ?? 0) > 0;
}

export function anointmentCap(build: Build, data: AppData): number {
  const rules = data.rules.anointmentRules;
  let cap = rules.baseCap;
  if (isRoyalPerkActive(build, data, 'Highborn')) {
    cap += build.ascensionAllSpecs ? rules.royal.highbornAscensionExtra : rules.royal.highbornExtra;
  }
  if (isRoyalPerkActive(build, data, 'Master of All')) cap += rules.royal.masterOfAllExtra;
  return cap;
}

export function primaryTraitId(slot: PartySlot, index: DataIndexes): string | null {
  if (!slot.creatureId) return null;
  return index.creatureById.get(slot.creatureId)?.traitId || null;
}

/**
 * Effective class of the creature in a slot. The offspring inherits the secondary (fusion)
 * parent's class; without a fusion partner it keeps the primary creature's class.
 */
export function effectiveCreatureClass(slot: PartySlot, index: DataIndexes): string | null {
  const fusion = slot.fusionId ? index.creatureById.get(slot.fusionId) : null;
  if (fusion?.klass) return fusion.klass;
  const primary = slot.creatureId ? index.creatureById.get(slot.creatureId) : null;
  return primary?.klass || null;
}

export function fusedTraitId(slot: PartySlot, index: DataIndexes): string | null {
  if (!slot.fusionId) return null;
  return index.creatureById.get(slot.fusionId)?.traitId || null;
}

export function traitRefsForSlot(slot: PartySlot, index: DataIndexes): { traitId: string; source: string }[] {
  const out: { traitId: string; source: string }[] = [];
  const innate = primaryTraitId(slot, index);
  if (innate) out.push({ traitId: innate, source: 'Innate' });
  const fused = fusedTraitId(slot, index);
  if (fused) out.push({ traitId: fused, source: 'Fused' });
  if (slot.artifactTraitId) out.push({ traitId: slot.artifactTraitId, source: 'Artifact Trait' });
  if (slot.nether.enabled) {
    slot.nether.traitIds.forEach((tid) => { if (tid) out.push({ traitId: tid, source: 'Nether Stone' }); });
  }
  return out;
}

function issue(
  severity: IssueSeverity, scope: ValidationIssue['scope'], id: string, message: string,
  extra: Partial<ValidationIssue> = {},
): ValidationIssue {
  return { id, severity, scope, message, ...extra };
}

function swapClassFromProp(key: string): string | null {
  switch (key) {
    case 'SWAPCHAOS': return 'Chaos';
    case 'SWAPDEATH': return 'Death';
    case 'SWAPLIFE': return 'Life';
    case 'SWAPSWAPSORCERY': return 'Sorcery';
    case 'SWAPSORCERY': return 'Sorcery';
    case 'SWAPNATURE': return 'Nature';
    default: return null;
  }
}

export function validateBuild(build: Build, data: AppData, index: DataIndexes): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const slotLabels = ['Slot 1', 'Slot 2', 'Slot 3', 'Slot 4', 'Slot 5', 'Slot 6'];

  // --- Team: specialization + perks ---
  if (!build.specializationId) {
    issues.push(issue('info', 'team', 'team-no-spec', 'No specialization chosen yet.', { field: 'specialization' }));
  } else if (!index.specById.has(build.specializationId)) {
    issues.push(issue('error', 'team', 'team-bad-spec', 'The chosen specialization does not exist in this data snapshot.', { field: 'specialization' }));
  } else {
    for (const p of specPerks(build, data)) {
      const r = build.perkRanks[p.id] ?? 0;
      if (r < 0 || r > p.ranks) {
        issues.push(issue('error', 'team', `perk-rank-${p.id}`, `${p.name}: ranks must be between 0 and ${p.ranks} (currently ${r}).`, { field: `perk:${p.id}` }));
      }
    }
  }

  // --- Team: anointments ---
  const cap = anointmentCap(build, data);
  if (build.anointments.length > cap) {
    issues.push(issue('error', 'team', 'anointments-cap', `You have ${build.anointments.length} Anointments equipped, but the cap for this setup is ${cap}.`, { field: 'anointments' }));
  }
  const seenAnoint = new Set<string>();
  for (const pid of build.anointments) {
    const p = index.perkById.get(pid);
    if (!p) {
      issues.push(issue('error', 'team', `anoint-bad-${pid}`, 'An unknown perk is equipped as an Anointment.', { field: 'anointments' }));
      continue;
    }
    if (seenAnoint.has(pid)) {
      issues.push(issue('error', 'team', `anoint-dup-${pid}`, `${p.name} is equipped as an Anointment more than once.`, { field: 'anointments' }));
    }
    seenAnoint.add(pid);
    if (!p.anointmentEligible) {
      issues.push(issue('error', 'team', `anoint-ineligible-${pid}`, `${p.name} is not eligible as an Anointment${p.anointmentExcludedBy2_0 ? ' (explicitly excluded in 2.0)' : ''}.`, { field: 'anointments' }));
    }
  }

  // --- Team: relics ---
  const relicIdsSeen = new Set<string>();
  const bearerSeen = new Map<number, string>();
  for (const rp of build.relics) {
    if (!rp.relicId) continue;
    const relic = index.relicById.get(rp.relicId);
    if (!relic) {
      issues.push(issue('error', 'team', `relic-bad-${rp.id}`, 'A planned Relic does not exist in this data snapshot.', { field: `relic:${rp.id}` }));
      continue;
    }
    if (rp.rank < 1 || rp.rank > 100) {
      issues.push(issue('warning', 'team', `relic-rank-${rp.id}`, `${relic.name}: ranks above 100 only add stat bonus; rank ${rp.rank} is outside the 1–100 perk range.`, { field: `relic:${rp.id}` }));
    }
    if (relicIdsSeen.has(rp.relicId)) {
      issues.push(issue('error', 'team', `relic-dup-${rp.id}`, `${relic.name} is attuned more than once. The same Relic cannot be attuned to two creatures in your party.`, { field: `relic:${rp.id}` }));
    }
    relicIdsSeen.add(rp.relicId);
    if (rp.bearer == null) {
      issues.push(issue('warning', 'team', `relic-bearer-${rp.id}`, `${relic.name} has no bearer selected.`, { field: `relic:${rp.id}` }));
    } else if (rp.bearer < 0 || rp.bearer > 5) {
      issues.push(issue('error', 'team', `relic-bearer-bad-${rp.id}`, `${relic.name} has an invalid bearer slot.`, { field: `relic:${rp.id}` }));
    } else {
      const prev = bearerSeen.get(rp.bearer);
      if (prev) {
        issues.push(issue('error', 'team', `relic-bearer-dup-${rp.id}`, `${slotLabels[rp.bearer]} has more than one Relic attuned (${prev} and ${relic.name}). A creature can only be attuned to one Relic at a time.`, { field: `relic:${rp.id}` }));
      } else {
        bearerSeen.set(rp.bearer, relic.name);
      }
      if (!build.party[rp.bearer]?.creatureId) {
        issues.push(issue('warning', 'team', `relic-bearer-empty-${rp.id}`, `${relic.name} is attuned to ${slotLabels[rp.bearer]}, which has no creature yet.`, { field: `relic:${rp.id}` }));
      }
    }
  }

  // --- Team: card / guild targets ---
  for (const [cid, tier] of Object.entries(build.cardTargets)) {
    if (!tier) continue;
    const cs = index.cardById.get(cid);
    if (!cs) continue;
    if (tier < 0 || tier > cs.tiers.length) {
      issues.push(issue('error', 'team', `card-${cid}`, `${cs.family} card target must be between 1 and ${cs.tiers.length}.`, { field: `cards:${cid}` }));
    }
  }
  for (const [gid, rank] of Object.entries(build.guildTargets)) {
    if (!rank) continue;
    if (rank < 0 || rank > 50) {
      issues.push(issue('error', 'team', `guild-${gid}`, `Guild target ranks must be between 0 and 50.`, { field: `guilds:${gid}` }));
    }
  }

  // --- Party slots ---
  const prefix = (slotIdx: number, field: string) => `slot-${slotIdx + 1}-${field}`;

  build.party.forEach((slot, slotIdx) => {
    const label = slotLabels[slotIdx] ?? `Slot ${slotIdx + 1}`;
    const creature = slot.creatureId ? index.creatureById.get(slot.creatureId) : null;
    if (slot.creatureId && !creature) {
      issues.push(issue('error', 'slot', prefix(slotIdx, 'creature-bad'), `${label}: the chosen creature does not exist in this data snapshot.`, { slotIndex: slotIdx, field: 'creature' }));
    }
    if (slot.fusionId && !index.creatureById.has(slot.fusionId)) {
      issues.push(issue('error', 'slot', prefix(slotIdx, 'fusion-bad'), `${label}: the chosen fusion partner does not exist in this data snapshot.`, { slotIndex: slotIdx, field: 'fusion' }));
    }

    // Artifact rules
    const art = slot.artifact;
    const artType = art.typeId ? index.artifactTypeById.get(art.typeId) : null;
    if (art.typeId && !artType) {
      issues.push(issue('error', 'slot', prefix(slotIdx, 'artifact-type-bad'), `${label}: unknown Artifact type.`, { slotIndex: slotIdx, field: 'artifact' }));
    }
    if (art.tier < 1 || art.tier > data.rules.artifactRules.maxTier) {
      issues.push(issue('error', 'slot', prefix(slotIdx, 'artifact-tier'), `${label}: Artifact tier must be between 1 and ${data.rules.artifactRules.maxTier}.`, { slotIndex: slotIdx, field: 'artifact' }));
    }
    const hasArtifactContent = !!art.typeId || art.tier > 1 || art.extraUpgrade || art.spellSlotId != null
      || art.statSlots.some(Boolean) || art.trickSlots.some(Boolean) || slot.artifactTraitId != null;
    if (!art.typeId && hasArtifactContent) {
      issues.push(issue('warning', 'slot', prefix(slotIdx, 'artifact-no-type'), `${label}: choose an Artifact type (Helmet, Sword, Staff, Shield, or Boots) so its base stat and Spell Slot trigger are defined.`, { slotIndex: slotIdx, field: 'artifact' }));
    }
    if (art.extraUpgrade && art.tier < 50) {
      issues.push(issue('error', 'slot', prefix(slotIdx, 'artifact-extra-early'), `${label}: the post-50 Nether upgrade requires Artifact tier 50 (currently tier ${art.tier}).`, { slotIndex: slotIdx, field: 'artifact' }));
    }
    const statTiers = [3, 10, 35];
    art.statSlots.forEach((modId, i) => {
      if (!modId) return;
      const mod = index.artModById.get(modId);
      if (!mod) {
        issues.push(issue('error', 'slot', prefix(slotIdx, `stat-bad-${i}`), `${label}: Stat Slot ${i + 1} contains an unknown material.`, { slotIndex: slotIdx, field: 'artifact' }));
      } else if (mod.category !== 'stat') {
        issues.push(issue('error', 'slot', prefix(slotIdx, `stat-type-${i}`), `${label}: ${mod.name} is not a Stat Slot material.`, { slotIndex: slotIdx, field: 'artifact' }));
      }
      if (art.tier < statTiers[i]) {
        issues.push(issue('error', 'slot', prefix(slotIdx, `stat-locked-${i}`), `${label}: Stat Slot ${i + 1} unlocks at Artifact tier ${statTiers[i]} (current tier ${art.tier}).`, { slotIndex: slotIdx, field: 'artifact' }));
      }
    });
    const trickTiers = [5, 25];
    art.trickSlots.forEach((modId, i) => {
      if (!modId) return;
      const mod = index.artModById.get(modId);
      if (!mod) {
        issues.push(issue('error', 'slot', prefix(slotIdx, `trick-bad-${i}`), `${label}: Trick Slot ${i + 1} contains an unknown material.`, { slotIndex: slotIdx, field: 'artifact' }));
      } else if (mod.category !== 'trick') {
        issues.push(issue('error', 'slot', prefix(slotIdx, `trick-type-${i}`), `${label}: ${mod.name} is not a Trick Slot material.`, { slotIndex: slotIdx, field: 'artifact' }));
      }
      if (art.tier < trickTiers[i]) {
        issues.push(issue('error', 'slot', prefix(slotIdx, `trick-locked-${i}`), `${label}: Trick Slot ${i + 1} unlocks at Artifact tier ${trickTiers[i]} (current tier ${art.tier}).`, { slotIndex: slotIdx, field: 'artifact' }));
      }
    });
    if (slot.artifactTraitId) {
      if (!index.traitById.has(slot.artifactTraitId)) {
        issues.push(issue('error', 'slot', prefix(slotIdx, 'artifact-trait-bad'), `${label}: the Artifact trait does not exist in this data snapshot.`, { slotIndex: slotIdx, field: 'artifactTrait' }));
      }
      if (art.tier < 15) {
        issues.push(issue('error', 'slot', prefix(slotIdx, 'artifact-trait-locked'), `${label}: the Artifact Trait Slot unlocks at tier 15 (current tier ${art.tier}).`, { slotIndex: slotIdx, field: 'artifactTrait' }));
      }
    }
    if (art.spellSlotId) {
      if (!index.spellById.has(art.spellSlotId)) {
        issues.push(issue('error', 'slot', prefix(slotIdx, 'artifact-spell-bad'), `${label}: the Artifact Spell Slot contains an unknown spell.`, { slotIndex: slotIdx, field: 'artifact' }));
      }
      if (art.tier < 50) {
        issues.push(issue('error', 'slot', prefix(slotIdx, 'artifact-spell-locked'), `${label}: the Artifact Spell Slot unlocks at tier 50 (current tier ${art.tier}).`, { slotIndex: slotIdx, field: 'artifact' }));
      }
    }

    // Nether Stone blueprint
    const nether = slot.nether;
    const netherTraits = nether.traitIds.filter(Boolean) as string[];
    const netherSpells = nether.spellIds.filter(Boolean) as string[];
    const netherHasContent = netherTraits.length > 0 || netherSpells.length > 0 || nether.extraGemSlots > 0;
    const netherNeedsSlot = nether.enabled || netherHasContent;
    if (netherHasContent && !nether.enabled) {
      issues.push(issue('warning', 'slot', prefix(slotIdx, 'nether-disabled'), `${label}: the Nether Stone blueprint has entries but the Nether Slot is turned off.`, { slotIndex: slotIdx, field: 'nether' }));
    }
    if (netherNeedsSlot && !(art.tier === 50 && art.extraUpgrade)) {
      issues.push(issue('error', 'slot', prefix(slotIdx, 'nether-locked'), `${label}: a Nether Stone needs the Nether Slot — Artifact tier 50 plus the extra upgrade after 50.`, { slotIndex: slotIdx, field: 'nether' }));
    }
    if (nether.enabled) {
      if (netherTraits.length > data.rules.netherStoneRules.maxTraits) {
        issues.push(issue('error', 'slot', prefix(slotIdx, 'nether-traits-cap'), `${label}: a Nether Stone can have at most ${data.rules.netherStoneRules.maxTraits} traits (blueprint lists ${netherTraits.length}).`, { slotIndex: slotIdx, field: 'nether' }));
      }
      if (netherSpells.length > data.rules.netherStoneRules.maxSpells) {
        issues.push(issue('error', 'slot', prefix(slotIdx, 'nether-spells-cap'), `${label}: a Nether Stone can have at most ${data.rules.netherStoneRules.maxSpells} spells (blueprint lists ${netherSpells.length}).`, { slotIndex: slotIdx, field: 'nether' }));
      }
      if (nether.extraGemSlots < 0 || nether.extraGemSlots > (data.rules.netherStoneRules.estimatedMaxSpellSlots || 8)) {
        issues.push(issue('error', 'slot', prefix(slotIdx, 'nether-slots'), `${label}: extra Nether Stone Spell Gem slots must be between 0 and ${data.rules.netherStoneRules.estimatedMaxSpellSlots || 8}.`, { slotIndex: slotIdx, field: 'nether' }));
      }
      if (nether.rarity < 0) {
        issues.push(issue('error', 'slot', prefix(slotIdx, 'nether-rarity'), `${label}: Nether Stone rarity cannot be negative.`, { slotIndex: slotIdx, field: 'nether' }));
      }
      for (const tid of netherTraits) {
        if (!index.traitById.has(tid)) {
          issues.push(issue('error', 'slot', prefix(slotIdx, 'nether-trait-bad'), `${label}: a Nether Stone trait is unknown.`, { slotIndex: slotIdx, field: 'nether' }));
        }
      }
      for (const sid of netherSpells) {
        if (!index.spellById.has(sid)) {
          issues.push(issue('error', 'slot', prefix(slotIdx, 'nether-spell-bad'), `${label}: a Nether Stone spell is unknown.`, { slotIndex: slotIdx, field: 'nether' }));
        }
      }
    }

    // Trait stacking conflicts
    const refs = traitRefsForSlot(slot, index);
    const counts = new Map<string, { count: number; sources: string[] }>();
    for (const r of refs) {
      const entry = counts.get(r.traitId) ?? { count: 0, sources: [] };
      entry.count += 1;
      entry.sources.push(r.source);
      counts.set(r.traitId, entry);
    }
    for (const [tid, info] of counts) {
      if (info.count > 1) {
        const tr = index.traitById.get(tid);
        if (tr?.doesNotStack) {
          issues.push(issue('warning', 'slot', prefix(slotIdx, `trait-stack-${tid}`), `${label}: ${tr.name} does not stack, but is selected in ${info.count} slots (${info.sources.join(', ')}).`, { slotIndex: slotIdx, field: 'traits' }));
        }
      }
    }

    // Spell gems
    const allowedGems = gemSlotCount(slot, data, index);
    if (slot.gems.length > allowedGems) {
      issues.push(issue('error', 'slot', prefix(slotIdx, 'gems-overflow'), `${label}: ${slot.gems.length} Spell Gems listed, but only ${allowedGems} slots are available.`, { slotIndex: slotIdx, field: 'gems' }));
    }
    const seenSpells = new Map<string, number>();
    slot.gems.forEach((gem, gi) => {
      const gemLabel = `${label} · Gem ${gi + 1}`;
      const props = gem.propertyIds.filter(Boolean) as string[];
      if (gem.tier < 1 || gem.tier > data.rules.spellGemRules.maxTier) {
        issues.push(issue('error', 'slot', prefix(slotIdx, `gem-tier-${gi}`), `${gemLabel}: Spell Gem tier must be between 1 and ${data.rules.spellGemRules.maxTier}.`, { slotIndex: slotIdx, field: 'gems' }));
      }
      const allowedProps = propSlotsForTier(gem.tier);
      if (props.length > allowedProps) {
        issues.push(issue('error', 'slot', prefix(slotIdx, `gem-props-${gi}`), `${gemLabel}: tier ${gem.tier} allows ${allowedProps} propert${allowedProps === 1 ? 'y' : 'ies'}, but ${props.length} are selected.`, { slotIndex: slotIdx, field: 'gems' }));
      }
      const propSet = new Set<string>();
      let swappedClass: string | null = null;
      for (const propId of props) {
        const prop = index.gemPropById.get(propId);
        if (!prop) {
          issues.push(issue('error', 'slot', prefix(slotIdx, `gem-prop-bad-${gi}`), `${gemLabel}: unknown Spell Gem property.`, { slotIndex: slotIdx, field: 'gems' }));
          continue;
        }
        if (propSet.has(propId)) {
          issues.push(issue('error', 'slot', prefix(slotIdx, `gem-prop-dup-${gi}`), `${gemLabel}: ${prop.name} is selected more than once.`, { slotIndex: slotIdx, field: 'gems' }));
        }
        propSet.add(propId);
        const sc = swapClassFromProp(prop.key);
        if (sc) swappedClass = sc;
      }
      if (!gem.spellId) {
        if (props.length > 0) {
          issues.push(issue('warning', 'slot', prefix(slotIdx, `gem-nospell-${gi}`), `${gemLabel}: properties are planned on an empty Spell Gem slot.`, { slotIndex: slotIdx, field: 'gems' }));
        }
        return;
      }
      const spell = index.spellById.get(gem.spellId);
      if (!spell) {
        issues.push(issue('error', 'slot', prefix(slotIdx, `gem-spell-bad-${gi}`), `${gemLabel}: unknown spell.`, { slotIndex: slotIdx, field: 'gems' }));
        return;
      }
      const prev = seenSpells.get(spell.id);
      if (prev != null) {
        issues.push(issue('warning', 'slot', prefix(slotIdx, `gem-duplicate-${gi}`), `${label}: ${spell.name} is equipped in both Gem ${prev + 1} and Gem ${gi + 1}. By default a creature cannot equip two copies of the same spell.`, { slotIndex: slotIdx, field: 'gems' }));
      } else {
        seenSpells.set(spell.id, gi);
      }
      if (creature) {
        const gemClass = swappedClass ?? spell.klass;
        const creatureClass = effectiveCreatureClass(slot, index);
        const fusionName = slot.fusionId ? index.creatureById.get(slot.fusionId)?.name : null;
        if (gemClass && creatureClass && gemClass !== creatureClass) {
          const classNote = fusionName
            ? `${creature.name} fused with ${fusionName} takes ${fusionName}'s class (${creatureClass})`
            : `${creature.name} is ${creatureClass}`;
          issues.push(issue('warning', 'slot', prefix(slotIdx, `gem-class-${gi}`), `${label}: ${spell.name} is ${gemClass}, but ${classNote}. By default a creature can only equip its own class's gems — use a Class Swap property, relic, or trait if this is intentional.`, { slotIndex: slotIdx, field: 'gems' }));
        }
      }
    });
  });

  return issues;
}

export function summarizeIssues(issues: ValidationIssue[]): Record<IssueSeverity, number> {
  return issues.reduce<Record<IssueSeverity, number>>((acc, i) => { acc[i.severity] += 1; return acc; }, { error: 0, warning: 0, info: 0 });
}

export function issuePriority(severity: IssueSeverity): number {
  return severity === 'error' ? 0 : severity === 'warning' ? 1 : 2;
}

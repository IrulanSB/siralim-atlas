/**
 * Central Spell Gem capacity & class-permission rules for Siralim Atlas.
 *
 * Capacity model (data-backed by rules.json, artifactMods.json, perks.json and
 * traits.json):
 *   base = rules.spellGemRules.defaultSlots (3 in the 2.0 snapshot)
 *   + manual slot override (slot.gemSlotBonus, clamped 0..8; covers temporary/extra
 *     sources such as effects not modeled below; Ethereal/temporary in-battle gems
 *     are not counted automatically)
 *   + each selected Artifact Trick Slot whose material key is SPELLGEMSLOTS
 *     ("Spell Gem Slots" — "Creature has additional Spell Gem slots.")
 *   + the Nether Stone blueprint's extraGemSlots while the Nether Slot is
 *     enabled, clamped to 0..rules.netherStoneRules.estimatedMaxSpellSlots
 *   + active perks:
 *       Evoker "Expanded Mind"        +1 per rank (max 5), all creatures
 *       Animator "Gray Matter"        +1 per rank (max 5), Animatus only
 *       Druid "Sovereignty"           +1 per party member missing from the group
 *       Mermaid "Taste For Treasure"  +5, your Guardian only
 *   + active traits:
 *       Adept Wizarding               +1 all creatures (does not stack)
 *       Spell Tap                     +3 holder
 *       Prismagic                     +3 holder
 *       Conduit Strike                +1 holder per unique class in the party
 *       Master of Shapeshifters       +1 per Shapeshifter on your side, Shapeshifters only
 *       Proof Is In The Pudding       +1 per Dumpling on your side, Dumplings only
 *
 * Perks apply from the active specialization's ranked perks or from equipped
 * Anointments (rank 1, consistent with the rest of the app). Trait sources are
 * collected from innates, fused traits, Artifact trait slots and enabled Nether
 * Stone trait slots.
 *
 * Primary API:
 *   creatureGemCapacity(build, slotIndex, data, index) -> { base, bonus, max, sources }
 *   gemClassPermission(build, slotIndex, spell, data, index, gem?) -> class legality
 */
import type { AppData, Build, DataIndexes, GemPlan, PartySlot, Spell } from './types';
import { activePerkRank } from './activePerks';

export const BASE_GEM_COUNT_FALLBACK = 3;
export const NETHER_EXTRA_GEM_SLOT_CAP_FALLBACK = 8;
export const MANUAL_GEM_SLOT_CAP = 8;

/** Clamp a user-recorded manual Spell Gem slot bonus to a whole number 0..8 (invalid -> 0). */
export function clampManualGemSlotBonus(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(MANUAL_GEM_SLOT_CAP, Math.round(raw)));
}

/** Canonical optional field value: positive integer 1..8, otherwise undefined (omit/clear). */
export function normalizeManualGemSlotBonus(raw: unknown): number | undefined {
  const n = clampManualGemSlotBonus(raw);
  return n > 0 ? n : undefined;
}

/** Perk ids that directly change Spell Gem capacity (used by upgrade prerequisites / audits). */
export const GEM_CAPACITY_PERK_IDS = [
  'perk:evoker:expanded-mind',
  'perk:animator:gray-matter',
  'perk:druid:sovereignty',
  'perk:unassigned:taste-for-treasure',
] as const;

/** Trait ids that directly change Spell Gem capacity (used by upgrade prerequisites / audits). */
export const GEM_CAPACITY_TRAIT_IDS = [
  'trait:adept-wizarding',
  'trait:spell-tap',
  'trait:prismagic',
  'trait:conduit-strike',
  'trait:master-of-shapeshifters',
  'trait:proof-is-in-the-pudding',
] as const;

export type GemCapacitySourceKind = 'base' | 'manual' | 'artifact' | 'nether' | 'perk' | 'trait';

export interface GemCapacitySource {
  id: string;
  kind: GemCapacitySourceKind;
  label: string;
  /** Signed Spell Gem slots contributed while active (0 when inactive/not applicable). */
  value: number;
  active: boolean;
  /** Exact game text / supporting detail for why the source applies or does not. */
  detail?: string;
}

export interface GemCapacity {
  /** Base slots from rules.spellGemRules.defaultSlots. */
  base: number;
  /** Sum of active bonuses from gear, perks and traits. */
  bonus: number;
  /** Base + bonus = maximum legal Spell Gems the creature may list. */
  max: number;
  sources: GemCapacitySource[];
}

export function defaultGemSlotCount(data: AppData | null | undefined): number {
  const n = data?.rules?.spellGemRules?.defaultSlots;
  return typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.round(n)) : BASE_GEM_COUNT_FALLBACK;
}

export function netherExtraGemSlotCap(data: AppData | null | undefined): number {
  const n = data?.rules?.netherStoneRules?.estimatedMaxSpellSlots;
  return typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.round(n)) : NETHER_EXTRA_GEM_SLOT_CAP_FALLBACK;
}

function traitText(index: DataIndexes, id: string, fallback: string): string {
  return index?.traitById?.get(id)?.text ?? fallback;
}

function perkText(data: AppData, index: DataIndexes, id: string, fallback: string): string {
  return index?.perkById?.get(id)?.text ?? data?.perks?.find((p) => p.id === id)?.text ?? fallback;
}

/** True when a creature matches a species/race/family token by its own race, family or name. */
export function creatureMatchesSpecies(
  creature: { name?: string; race?: string; family?: string } | null | undefined,
  token: string,
): boolean {
  if (!creature) return false;
  const t = token.toLowerCase();
  return [creature.race, creature.family, creature.name].some((v) => (v ?? '').toLowerCase() === t);
}

function creatureIsDumpling(c: { name?: string; race?: string; family?: string } | null | undefined): boolean {
  return creatureMatchesSpecies(c, 'Dumpling');
}
function creatureIsShapeshifter(c: { name?: string; race?: string; family?: string } | null | undefined): boolean {
  return creatureMatchesSpecies(c, 'Shapeshifter');
}
function creatureIsGuardian(c: { name?: string; race?: string; family?: string } | null | undefined): boolean {
  return creatureMatchesSpecies(c, 'Guardian');
}
function creatureIsAnimatus(c: { name?: string; race?: string; family?: string } | null | undefined): boolean {
  return creatureMatchesSpecies(c, 'Animatus');
}

function primaryCreature(slot: PartySlot | undefined, index: DataIndexes) {
  return slot?.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
}

function effectiveClassOfSlot(slot: PartySlot | undefined, index: DataIndexes): string | null {
  if (!slot?.creatureId) return null;
  const fusion = slot.fusionId ? index.creatureById.get(slot.fusionId) : null;
  if (fusion?.klass) return fusion.klass;
  return index.creatureById.get(slot.creatureId)?.klass ?? null;
}

function uniquePartyClasses(build: Build, index: DataIndexes): string[] {
  const out = new Set<string>();
  for (const slot of build?.party ?? []) {
    if (!slot?.creatureId) continue;
    const k = effectiveClassOfSlot(slot, index);
    if (k) out.add(k);
  }
  return [...out];
}

function countPartySpecies(party: PartySlot[], index: DataIndexes, match: (c: { name?: string; race?: string; family?: string } | null) => boolean): number {
  let n = 0;
  for (const slot of party) {
    if (!slot?.creatureId) continue;
    if (match(primaryCreature(slot, index))) n += 1;
  }
  return n;
}

function allFilledAreSpecies(party: PartySlot[], index: DataIndexes, token: string): boolean {
  const filled = party.filter((s) => !!s?.creatureId);
  if (filled.length === 0) return false;
  return filled.every((s) => creatureMatchesSpecies(primaryCreature(s, index), token));
}

interface TraitRef {
  traitId: string;
  source: string;
  slotIndex: number;
}

function traitRefsForSlot(slot: PartySlot | undefined, slotIndex: number, index: DataIndexes): TraitRef[] {
  const out: TraitRef[] = [];
  if (!slot?.creatureId) return out;
  const primary = index.creatureById.get(slot.creatureId);
  if (primary?.traitId && index.traitById.has(primary.traitId)) out.push({ traitId: primary.traitId, source: 'Innate', slotIndex });
  const fused = slot.fusionId ? index.creatureById.get(slot.fusionId) : null;
  if (fused?.traitId && index.traitById.has(fused.traitId)) out.push({ traitId: fused.traitId, source: 'Fused', slotIndex });
  if (slot.artifactTraitId && index.traitById.has(slot.artifactTraitId)) out.push({ traitId: slot.artifactTraitId, source: 'Artifact Trait', slotIndex });
  if (slot.nether?.enabled) {
    for (const tid of slot.nether.traitIds ?? []) {
      if (tid && index.traitById.has(tid)) out.push({ traitId: tid, source: 'Nether Stone', slotIndex });
    }
  }
  return out;
}

function partyTraitRefs(build: Build, index: DataIndexes): TraitRef[] {
  const party = build?.party ?? [];
  return party.flatMap((slot, i) => traitRefsForSlot(slot, i, index));
}

function addSource(sources: GemCapacitySource[], input: GemCapacitySource): void {
  if (input.value === 0 && input.active) return;
  sources.push(input);
}

/**
 * Full, data-backed Spell Gem capacity for one party slot. Pure; accepts the
 * whole build because several perks/traits depend on the active specialization,
 * Anointments or other party members.
 */
export function creatureGemCapacity(build: Build, slotIndex: number, data: AppData, index: DataIndexes): GemCapacity {
  const party = Array.isArray(build?.party) ? build.party : [];
  const slot = party[slotIndex];
  const base = defaultGemSlotCount(data);
  const sources: GemCapacitySource[] = [{
    id: 'base',
    kind: 'base',
    label: 'Base Spell Gem slots',
    value: base,
    active: true,
    detail: `rules.spellGemRules.defaultSlots = ${base}`,
  }];

  // Manual slot adjustment (temporary/extra sources; Ethereal gems are not counted).
  const manual = clampManualGemSlotBonus(slot?.gemSlotBonus);
  if (manual > 0) {
    addSource(sources, {
      id: 'manual:gem-slots',
      kind: 'manual',
      label: 'Manual slots',
      value: manual,
      active: true,
      detail: `Manually recorded extra Spell Gem slots (${manual}); use for temporary/extra sources not modeled by gear, perks or traits. Ethereal/temporary in-game gems are not counted automatically.`,
    });
  }

  // Artifact Trick Slots ("Spell Gem Slots" material).
  const trickSlots = slot?.artifact?.trickSlots ?? [];
  trickSlots.forEach((modId, ti) => {
    if (!modId) return;
    const mod = index.artModById.get(modId);
    if (mod?.key !== 'SPELLGEMSLOTS') return;
    addSource(sources, {
      id: `artifact:trick:${ti}`,
      kind: 'artifact',
      label: `Artifact Trick Slot ${ti + 1} · ${mod.name}`,
      value: 1,
      active: true,
      detail: `${mod.text}${mod.materialName ? ` (${mod.materialName})` : ''}`,
    });
  });

  // Nether Stone blueprint extra slots (only while enabled).
  const nether = slot?.nether;
  if (nether && (nether.enabled || (nether.extraGemSlots ?? 0) > 0)) {
    const cap = netherExtraGemSlotCap(data);
    const raw = Number.isFinite(nether.extraGemSlots) ? Math.round(nether.extraGemSlots) : 0;
    const value = nether.enabled ? Math.max(0, Math.min(cap, raw)) : 0;
    addSource(sources, {
      id: 'nether:extra-gem-slots',
      kind: 'nether',
      label: 'Nether Stone · extra Spell Gem slots',
      value,
      active: !!nether.enabled && value > 0,
      detail: nether.enabled
        ? `Blueprint lists ${Math.max(0, raw)} extra slot${raw === 1 ? '' : 's'} (clamped to 0..${cap}).`
        : 'Nether Slot is disabled, so its extra Spell Gem slots do not apply.',
    });
  }

  const target = primaryCreature(slot, index);
  const partyRefs = partyTraitRefs(build, index);
  const ownRefs = partyRefs.filter((r) => r.slotIndex === slotIndex);

  // ---- Perks -------------------------------------------------------------
  // Evoker · Expanded Mind: all creatures +1 per rank (max 5).
  {
    const id = 'perk:evoker:expanded-mind';
    const rank = activePerkRank(build, data, id);
    if (rank > 0) {
      addSource(sources, {
        id,
        kind: 'perk',
        label: `Expanded Mind (Evoker) · rank ${rank}`,
        value: rank,
        active: true,
        detail: perkText(data, index, id, 'Your creatures can equip 1 additional Spell Gem per rank. Maximum Bonus: 5 extra Gems'),
      });
    }
  }
  // Animator · Gray Matter: your Animatus +1 per rank (max 5).
  {
    const id = 'perk:animator:gray-matter';
    const rank = activePerkRank(build, data, id);
    if (rank > 0) {
      const applies = creatureIsAnimatus(target);
      addSource(sources, {
        id,
        kind: 'perk',
        label: `Gray Matter (Animator) · rank ${rank}`,
        value: applies ? rank : 0,
        active: applies,
        detail: `${perkText(data, index, id, 'Your Animatus gains 1 Spell Slot per rank. Maximum Bonus: 5 extra slots')}${applies ? '' : ' Applies only to Animatus.'}`,
      });
    }
  }
  // Druid · Sovereignty: all creatures +1 per missing party slot.
  {
    const id = 'perk:druid:sovereignty';
    const rank = activePerkRank(build, data, id);
    if (rank > 0) {
      const partySize = Math.max(1, Math.round(Number(data?.rules?.teamRules?.partySize) || 6));
      const filled = party.slice(0, partySize).filter((s) => !!s?.creatureId).length;
      const missing = Math.max(0, partySize - filled);
      addSource(sources, {
        id,
        kind: 'perk',
        label: `Sovereignty (Druid) · ${missing} missing`,
        value: missing,
        active: missing > 0,
        detail: `${perkText(data, index, id, 'Your creatures have 1 additional Spell Gem slot for each creature missing from your group.')} (${filled}/${partySize} slots filled)`,
      });
    }
  }
  // Mermaid · Taste For Treasure: your Guardian +5.
  {
    const id = 'perk:unassigned:taste-for-treasure';
    const rank = activePerkRank(build, data, id);
    if (rank > 0) {
      const applies = creatureIsGuardian(target);
      addSource(sources, {
        id,
        kind: 'perk',
        label: 'Taste For Treasure (Mermaid)',
        value: applies ? 5 : 0,
        active: applies,
        detail: `${perkText(data, index, id, 'Your Guardian can equip 5 additional Spell Gems.')}${applies ? '' : ' Applies only to your Guardian (Benthic Guardian).'}`,
      });
    }
  }

  // ---- Traits ------------------------------------------------------------
  const hasTrait = (id: string) => partyRefs.some((r) => r.traitId === id);
  const ownTraitCount = (id: string) => ownRefs.filter((r) => r.traitId === id).length;

  // Adept Wizarding: all creatures +1, does not stack.
  if (hasTrait('trait:adept-wizarding')) {
    const slots = [...new Set(partyRefs.filter((r) => r.traitId === 'trait:adept-wizarding').map((r) => r.slotIndex + 1))];
    addSource(sources, {
      id: 'trait:adept-wizarding',
      kind: 'trait',
      label: `Adept Wizarding · Slot ${slots.join(', ')}`,
      value: 1,
      active: true,
      detail: traitText(index, 'trait:adept-wizarding', 'Your creatures can equip 1 additional Spell Gem and their spells are 30% more potent. This trait does not stack.'),
    });
  }
  // Spell Tap / Prismagic: holder only +3 once (does not stack).
  for (const [id, label] of [['trait:spell-tap', 'Spell Tap'], ['trait:prismagic', 'Prismagic']] as const) {
    if (ownTraitCount(id) > 0) {
      const sourcesOnSlot = [...new Set(ownRefs.filter((r) => r.traitId === id).map((r) => r.source))];
      addSource(sources, {
        id,
        kind: 'trait',
        label: `${label} · ${sourcesOnSlot.join(', ')}`,
        value: 3,
        active: true,
        detail: traitText(index, id, label),
      });
    }
  }
  // Conduit Strike: holder +1 per unique class among your creatures.
  if (ownTraitCount('trait:conduit-strike') > 0) {
    const classes = uniquePartyClasses(build, index);
    const occurrences = ownTraitCount('trait:conduit-strike');
    const value = classes.length * occurrences;
    addSource(sources, {
      id: 'trait:conduit-strike',
      kind: 'trait',
      label: `Conduit Strike · ${classes.length} unique class${classes.length === 1 ? '' : 'es'}${occurrences > 1 ? ` ×${occurrences}` : ''}`,
      value,
      active: value > 0,
      detail: `${traitText(index, 'trait:conduit-strike', 'This creature can equip an additional Spell Gem for each unique class among your creatures.')} (${classes.join(', ') || 'no creatures'})`,
    });
  }
  // Master of Shapeshifters: Shapeshifters get +1 per Shapeshifter on your side.
  if (hasTrait('trait:master-of-shapeshifters')) {
    const count = countPartySpecies(party, index, creatureIsShapeshifter);
    const applies = creatureIsShapeshifter(target);
    addSource(sources, {
      id: 'trait:master-of-shapeshifters',
      kind: 'trait',
      label: `Master of Shapeshifters · ${count} Shapeshifter${count === 1 ? '' : 's'}`,
      value: applies ? count : 0,
      active: applies && count > 0,
      detail: `${traitText(index, 'trait:master-of-shapeshifters', 'Your Shapeshifters ... can equip 1 additional Spell Gem for each Shapeshifter fighting on your side. This trait does not stack.')}${applies ? '' : ' Applies only to Shapeshifters.'}`,
    });
  }
  // Proof Is In The Pudding: Dumplings get +1 per Dumpling on your side.
  if (hasTrait('trait:proof-is-in-the-pudding')) {
    const count = countPartySpecies(party, index, creatureIsDumpling);
    const applies = creatureIsDumpling(target);
    addSource(sources, {
      id: 'trait:proof-is-in-the-pudding',
      kind: 'trait',
      label: `Proof Is In The Pudding · ${count} Dumpling${count === 1 ? '' : 's'}`,
      value: applies ? count : 0,
      active: applies && count > 0,
      detail: `${traitText(index, 'trait:proof-is-in-the-pudding', 'Your Dumplings can equip 1 more Spell Gem for each Dumpling fighting on your side. This trait does not stack.')}${applies ? '' : ' Applies only to Dumplings.'}`,
    });
  }

  const bonus = sources.reduce((sum, s) => sum + (s.kind === 'base' ? 0 : (s.active ? s.value : 0)), 0);
  return { base, bonus, max: base + bonus, sources };
}

/** Just the numeric legal Spell Gem cap for a build slot. */
export function gemSlotLimit(build: Build, slotIndex: number, data: AppData, index: DataIndexes): number {
  return creatureGemCapacity(build, slotIndex, data, index).max;
}

/** Numeric legal cap for callers holding a slot without its party index (falls back to local gear/traits). */
export function gemSlotLimitForSlot(slot: PartySlot, data: AppData, index: DataIndexes): number {
  const synthetic: Build = {
    id: 'slot-only', name: '', createdAt: '', updatedAt: '', dataVersion: '', notes: '',
    specializationId: null, party: [slot], perkRanks: {}, anointments: [], ascensionAllSpecs: false,
    relics: [], cardTargets: {}, guildTargets: {},
  };
  // Local sources that do not need build context: base, artifact tricks, nether, holder traits.
  return creatureGemCapacity(synthetic, 0, data, index).max;
}

// Convenience re-exports so UI/advisor consumers importing from gems.ts also see fusion guidance.
export { fusionAdviceForSlot, isUnfusedRecommended, type FusionAdvice } from './fusionAdvice';

// ---------------------------------------------------------------------------
// Gem class permissions
// ---------------------------------------------------------------------------
const SWAP_CLASS_BY_KEY: Record<string, string> = {
  SWAPCHAOS: 'Chaos',
  SWAPDEATH: 'Death',
  SWAPLIFE: 'Life',
  SWAPSWAPSORCERY: 'Sorcery',
  SWAPSORCERY: 'Sorcery',
  SWAPNATURE: 'Nature',
};

const EVOKER_MASTERY_BY_CLASS: Record<string, string> = {
  Chaos: 'perk:evoker:chaos-mastery',
  Death: 'perk:evoker:death-mastery',
  Life: 'perk:evoker:life-mastery',
  Nature: 'perk:evoker:nature-mastery',
  Sorcery: 'perk:evoker:sorcery-mastery',
};

export interface GemClassPermission {
  allowed: boolean;
  /** Gem's effective class after Class Swap properties. */
  gemClass: string | null;
  /** Slot's effective creature class (fusion partner's class when fused). */
  creatureClass: string | null;
  /** True when allowed by the default same-class rule. */
  defaultAllowed: boolean;
  /** Human-readable source labels that allow an off-class gem. */
  sources: string[];
  reason: string;
}

function gemClassFromProps(gem: Pick<GemPlan, 'propertyIds'> | null | undefined, index: DataIndexes): string | null {
  // Match pickerUtils.gemSwappedClass / fusionPlan: later Class Swap properties take precedence.
  let swapped: string | null = null;
  for (const pid of gem?.propertyIds ?? []) {
    if (!pid) continue;
    const prop = index.gemPropById.get(pid);
    const sc = prop ? SWAP_CLASS_BY_KEY[String(prop.key ?? '').toUpperCase()] ?? null : null;
    if (sc) swapped = sc;
  }
  return swapped;
}

/**
 * Whether a creature may equip a spell gem, accounting for Class Swap
 * properties, fusion effective class, class-unlocking traits and Evoker
 * mastery perks. `spell` is the spell record or `{ id?, klass?, name? }`.
 */
export function gemClassPermission(
  build: Build,
  slotIndex: number,
  spell: Pick<Spell, 'klass' | 'name'> | { klass?: string | null; name?: string | null } | null | undefined,
  data: AppData,
  index: DataIndexes,
  gem?: Pick<GemPlan, 'propertyIds'> | null,
): GemClassPermission {
  const slot = build?.party?.[slotIndex];
  const creatureClass = effectiveClassOfSlot(slot, index);
  const swapped = gem ? gemClassFromProps(gem, index) : null;
  const gemClass = swapped ?? spell?.klass ?? null;
  if (!creatureClass || !gemClass) {
    return { allowed: true, gemClass, creatureClass, defaultAllowed: true, sources: [], reason: 'No class conflict.' };
  }
  if (gemClass === creatureClass) {
    return { allowed: true, gemClass, creatureClass, defaultAllowed: true, sources: [], reason: `Matches the creature's class (${creatureClass}).` };
  }

  const party = build?.party ?? [];
  const refs = partyTraitRefs(build, index);
  const ownRefs = refs.filter((r) => r.slotIndex === slotIndex);
  const target = primaryCreature(slot, index);
  const sources: string[] = [];

  const hasPartyTrait = (id: string) => refs.some((r) => r.traitId === id);
  const hasOwnTrait = (id: string) => ownRefs.some((r) => r.traitId === id);

  // Party-wide any-class traits.
  if (hasPartyTrait('trait:pandora')) sources.push('Pandora (all creatures can equip any class)');
  if (hasPartyTrait('trait:master-of-gemlings') && allFilledAreSpecies(party, index, 'Gemling')) {
    sources.push('Master of Gemlings (all party creatures are Gemlings)');
  }
  if (hasPartyTrait('trait:spectrometry') && creatureMatchesSpecies(target, 'Spelljuggler')) {
    sources.push('Spectrometry (your Spelljugglers can equip any class)');
  }

  // Holder-only any-class traits.
  const holderAnyClass: [string, string][] = [
    ['trait:prismagic', 'Prismagic'],
    ['trait:yowl', 'Yowl!'],
    ['trait:maow', 'Maow!'],
    ['trait:hisss', 'Hisss!'],
    ['trait:chattering-chant', 'Chattering Chant'],
    ['trait:thrillful-trills', 'Thrillful Trills'],
    ['trait:purrr', 'Purrr'],
  ];
  for (const [id, label] of holderAnyClass) {
    if (hasOwnTrait(id)) sources.push(`${label} (this creature can equip any class)`);
  }
  if (hasOwnTrait('trait:powerful-draw') && /arrow/i.test(spell?.name ?? '')) {
    sources.push('Powerful Draw (this creature can equip Arrow spells from any class)');
  }

  // Evoker mastery perks: "Your creatures can equip <Class> Spell Gems, regardless of their class."
  const masteryId = EVOKER_MASTERY_BY_CLASS[gemClass];
  if (masteryId && activePerkRank(build, data, masteryId) > 0) {
    const perk = index.perkById.get(masteryId) ?? data.perks.find((p) => p.id === masteryId);
    sources.push(`${perk?.name ?? 'Mastery'} (Evoker) — ${perk?.text ?? `${gemClass} Spell Gems regardless of class`}`);
  }
  // Generic fallback for data additions with the same wording.
  if (sources.length === 0) {
    const esc = gemClass.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`can equip ${esc} Spell Gems,? regardless of their class`, 'i');
    for (const p of data?.perks ?? []) {
      if (activePerkRank(build, data, p.id) > 0 && re.test(p.text)) sources.push(`${p.name} — ${p.text}`);
    }
  }

  const allowed = sources.length > 0;
  const reason = allowed
    ? `${gemClass} gem allowed by ${sources.join('; ')}.`
    : `${gemClass} gem is off-class for a ${creatureClass} creature.`;
  return { allowed, gemClass, creatureClass, defaultAllowed: false, sources, reason };
}

/** Convenience boolean wrapper for validation / optimizer repair. */
export function gemClassAllowed(
  build: Build,
  slotIndex: number,
  spell: Pick<Spell, 'klass' | 'name'> | { klass?: string | null; name?: string | null } | null | undefined,
  data: AppData,
  index: DataIndexes,
  gem?: Pick<GemPlan, 'propertyIds'> | null,
): boolean {
  return gemClassPermission(build, slotIndex, spell, data, index, gem).allowed;
}

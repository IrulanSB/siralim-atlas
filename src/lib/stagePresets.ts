/**
 * Stage planning presets and semantic loadout helpers.
 *
 * Generic stage vocabulary (Early / Mid / Late / Gate / Endgame) shared by the optimizer stage
 * presets, Upgrade planner target matching and progression tests. Stage envelopes are advisory
 * planning caps, NOT game restrictions — use validateBuild for legality.
 */
import type { AppData, Build, DataIndexes, PartySlot, Perk, StagePresetId } from './types';
import { normalizePersonalityId } from './personality';
import { normalizePerkOrder } from './perkOrder';

export type StageId = StagePresetId;
export type { AtlasGuideStageId, StagePresetId } from './types';

/** Canonical stage order used by stage presets. */
export const STAGE_PRESET_IDS: readonly StageId[] = ['early', 'mid', 'late', 'gate', 'endgame'] as const;

/** @deprecated compatibility alias for STAGE_PRESET_IDS. */
export const ATLAS_GUIDE_STAGES = STAGE_PRESET_IDS;

// ---------------------------------------------------------------------------
// Stage planning envelopes (advisory planning envelopes, NOT game restrictions)
// ---------------------------------------------------------------------------
export interface StageEnvelope {
  /** Maximum planned Artifact tier (≤). */
  maxArtifactTier: number;
  /** Whether the post-50 extra upgrade / Nether Slot is inside the envelope. */
  allowExtraUpgrade: boolean;
  /** Maximum planned Spell Gem tier (≤). */
  maxGemTier: number;
  /** Maximum Relic rank (0 = no Relics in this stage). */
  maxRelicRank: number;
  /** Maximum card-set target tier (0 = no cards in this stage). */
  maxCardTier: number;
  allowNether: boolean;
  allowGuilds: boolean;
  allowAnointments: boolean;
  allowAscension: boolean;
  /** Optimizer-only RD planning bound for candidate creatures (null = uncapped). */
  maxCreatureRd: number | null;
  /** Optimizer-only Exotic creature allowance. */
  allowExotics: boolean;
}

/** @deprecated compatibility alias for StageEnvelope. */
export type AtlasStageEnvelope = StageEnvelope;

export const STAGE_ENVELOPES: Record<StageId, StageEnvelope> = {
  early: {
    maxArtifactTier: 5,
    allowExtraUpgrade: false,
    maxGemTier: 5,
    maxRelicRank: 0,
    maxCardTier: 0,
    allowNether: false,
    allowGuilds: false,
    allowAnointments: false,
    allowAscension: false,
    maxCreatureRd: 25,
    allowExotics: false,
  },
  mid: {
    maxArtifactTier: 15,
    allowExtraUpgrade: false,
    maxGemTier: 10,
    maxRelicRank: 0,
    maxCardTier: 0,
    allowNether: false,
    allowGuilds: false,
    allowAnointments: false,
    allowAscension: false,
    maxCreatureRd: 64,
    allowExotics: true,
  },
  late: {
    maxArtifactTier: 35,
    allowExtraUpgrade: false,
    maxGemTier: 15,
    maxRelicRank: 100,
    maxCardTier: 1,
    allowNether: false,
    allowGuilds: false,
    allowAnointments: false,
    allowAscension: false,
    maxCreatureRd: 239,
    allowExotics: true,
  },
  gate: {
    maxArtifactTier: 50,
    allowExtraUpgrade: true,
    maxGemTier: 15,
    maxRelicRank: 100,
    maxCardTier: 2,
    allowNether: true,
    allowGuilds: false,
    allowAnointments: false,
    allowAscension: false,
    maxCreatureRd: 414,
    allowExotics: true,
  },
  endgame: {
    maxArtifactTier: 50,
    allowExtraUpgrade: true,
    maxGemTier: 15,
    maxRelicRank: 100,
    maxCardTier: 3,
    allowNether: true,
    allowGuilds: true,
    allowAnointments: true,
    allowAscension: true,
    maxCreatureRd: null,
    allowExotics: true,
  },
};

export const STAGE_RD_BANDS: Record<StageId, { min: number; max: number }> = {
  early: { min: 1, max: 25 },
  mid: { min: 26, max: 64 },
  late: { min: 65, max: 239 },
  gate: { min: 240, max: 414 },
  endgame: { min: 415, max: 99999 },
};

/** @deprecated compatibility alias for STAGE_RD_BANDS. */
export const ATLAS_STAGE_RD_BANDS = STAGE_RD_BANDS;

export interface StageMeta {
  id: StageId;
  label: string;
  band: string;
  /** e.g. "Early · RD 1–25". */
  stageLabel: string;
  summary: string;
  planningNote: string;
}

/** @deprecated compatibility alias for StageMeta. */
export type AtlasStageMeta = StageMeta;

const PLANNING_NOTE = 'Stage caps are advisory planning envelopes, not game restrictions.';

export const STAGE_META: Record<StageId, StageMeta> = {
  early: {
    id: 'early',
    label: 'Early',
    band: 'RD 1–25',
    stageLabel: 'Early · RD 1–25',
    summary: 'Artifacts ≤ T5 · Gems ≤ T5 · no Relics, cards, Nether, Guilds, Anointments or Ascension.',
    planningNote: PLANNING_NOTE,
  },
  mid: {
    id: 'mid',
    label: 'Mid',
    band: 'RD 26–64',
    stageLabel: 'Mid · RD 26–64',
    summary: 'Artifacts ≤ T15 · Gems ≤ T10 · no Relics, cards, Nether, Guilds, Anointments or Ascension.',
    planningNote: PLANNING_NOTE,
  },
  late: {
    id: 'late',
    label: 'Late',
    band: 'RD 65–239',
    stageLabel: 'Late · RD 65–239',
    summary: 'Artifacts ≤ T35 · Gems ≤ T15 · Relics allowed · cards ≤ Tier 1 · no Nether, Guilds, Anointments or Ascension.',
    planningNote: PLANNING_NOTE,
  },
  gate: {
    id: 'gate',
    label: 'Gate of the Gods',
    band: 'RD 240–414',
    stageLabel: 'Gate of the Gods · RD 240–414',
    summary: 'Artifacts ≤ T50 (+ extra upgrade) · Gems ≤ T15 · Relics · cards ≤ Tier 2 · Nether allowed · no Guilds, Anointments or Ascension.',
    planningNote: PLANNING_NOTE,
  },
  endgame: {
    id: 'endgame',
    label: 'Endgame',
    band: 'RD 415+',
    stageLabel: 'Endgame · RD 415+',
    summary: 'Artifacts ≤ T50 (+ extra upgrade) · Gems ≤ T15 · Relics · cards ≤ Tier 3 · Nether, Guilds, Anointments and Ascension allowed.',
    planningNote: PLANNING_NOTE,
  },
};

/** @deprecated compatibility alias for STAGE_META. */
export const ATLAS_STAGE_META = STAGE_META;

export function isStagePresetId(value: unknown): value is StageId {
  return typeof value === 'string' && (STAGE_PRESET_IDS as readonly string[]).includes(value);
}

/** @deprecated compatibility alias for isStagePresetId. */
export const isAtlasGuideStageId = isStagePresetId;

export function stageIndex(stageId: StageId): number {
  return STAGE_PRESET_IDS.indexOf(stageId);
}

export function stageLabelFor(stageId: StageId): string {
  return STAGE_META[stageId]?.stageLabel ?? stageId;
}

export function stageBandFor(stageId: StageId): { min: number; max: number } {
  return STAGE_RD_BANDS[stageId] ?? { min: 1, max: 600 };
}

export function stageEnvelopeSummary(stageId: StageId): string {
  const meta = STAGE_META[stageId];
  return meta ? `${meta.summary} ${meta.planningNote}` : '';
}

export function stageIdsInCanonicalOrder(ids: readonly StageId[]): boolean {
  let last = -1;
  const seen = new Set<string>();
  for (const id of ids) {
    const idx = stageIndex(id);
    if (idx < 0 || idx <= last || seen.has(id)) return false;
    seen.add(id);
    last = idx;
  }
  return true;
}

export function stageRdTargetInBand(stageId: StageId, rdTarget: unknown): boolean {
  if (typeof rdTarget !== 'number' || !Number.isInteger(rdTarget)) return false;
  const band = stageBandFor(stageId);
  return rdTarget >= band.min && rdTarget <= band.max;
}

// ---------------------------------------------------------------------------
// Stage envelope violations (advisory planning envelope checks; NOT legality)
// ---------------------------------------------------------------------------
function hasNetherContent(slot: PartySlot): boolean {
  const n = slot.nether;
  if (!n) return false;
  if (n.enabled) return true;
  if ((n.rarity ?? 0) > 0) return true;
  if ((n.extraGemSlots ?? 0) > 0) return true;
  if ((n.traitIds ?? []).some(Boolean)) return true;
  if ((n.spellIds ?? []).some(Boolean)) return true;
  return false;
}

/**
 * Returns planning-envelope violations for a build at the given stage preset.
 * These are advisory stage-planning caps (not game restrictions); use validateBuild for legality.
 */
export function stageEnvelopeViolations(
  build: Build,
  stageId: StageId,
  data: AppData,
  _index?: DataIndexes,
): string[] {
  const env = STAGE_ENVELOPES[stageId];
  const meta = STAGE_META[stageId];
  if (!env || !meta) return [`Unknown stage preset: ${String(stageId)}`];
  const out: string[] = [];
  const slotLabel = (i: number) => `Slot ${i + 1}`;

  (build.party ?? []).forEach((slot, i) => {
    const label = slotLabel(i);
    const art = slot.artifact;
    if (art) {
      if (typeof art.tier === 'number' && art.tier > env.maxArtifactTier) {
        out.push(`${label}: Artifact tier T${art.tier} exceeds the ${meta.label} planning envelope (max T${env.maxArtifactTier}).`);
      }
      if (art.extraUpgrade && !env.allowExtraUpgrade) {
        out.push(`${label}: the Artifact extra upgrade is outside the ${meta.label} planning envelope.`);
      }
    }
    (slot.gems ?? []).forEach((gem, gi) => {
      if (typeof gem?.tier === 'number' && gem.tier > env.maxGemTier) {
        out.push(`${label} · Gem ${gi + 1}: tier ${gem.tier} exceeds the ${meta.label} planning envelope (max T${env.maxGemTier}).`);
      }
    });
    if (!env.allowNether && hasNetherContent(slot)) {
      out.push(`${label}: Nether Stone content is outside the ${meta.label} planning envelope.`);
    }
  });

  for (const plan of build.relics ?? []) {
    if (!plan?.relicId) continue;
    if (env.maxRelicRank <= 0) {
      out.push(`Relic ${plan.relicId} is outside the ${meta.label} planning envelope (no Relics yet).`);
    } else if (typeof plan.rank === 'number' && plan.rank > env.maxRelicRank) {
      out.push(`Relic ${plan.relicId}: rank ${plan.rank} exceeds the ${meta.label} planning envelope (max rank ${env.maxRelicRank}).`);
    }
  }

  for (const [cardId, tier] of Object.entries(build.cardTargets ?? {})) {
    if (typeof tier !== 'number' || tier <= 0) continue;
    if (tier > env.maxCardTier) {
      if (env.maxCardTier <= 0) out.push(`Cards (${cardId}, tier ${tier}) are outside the ${meta.label} planning envelope (no cards yet).`);
      else out.push(`Card target ${cardId} tier ${tier} exceeds the ${meta.label} planning envelope (max tier ${env.maxCardTier}).`);
    }
  }

  if (!env.allowGuilds) {
    const guilds = Object.entries(build.guildTargets ?? {}).filter(([, rank]) => typeof rank === 'number' && rank > 0);
    if (guilds.length > 0) {
      out.push(`Guild targets (${guilds.map(([id]) => id).join(', ')}) are outside the ${meta.label} planning envelope.`);
    }
  }

  if (!env.allowAnointments && (build.anointments ?? []).length > 0) {
    out.push(`Anointments (${build.anointments.length}) are outside the ${meta.label} planning envelope.`);
  }

  if (!env.allowAscension) {
    if (build.ascensionAllSpecs) {
      out.push(`Ascension (ascensionAllSpecs) is outside the ${meta.label} planning envelope.`);
    }
    const ascensionPerks: string[] = [];
    const knownPerks = new Map<string, Perk>((data?.perks ?? []).map((p) => [p.id, p]));
    for (const [pid, rank] of Object.entries(build.perkRanks ?? {})) {
      if (typeof rank !== 'number' || rank <= 0) continue;
      if (knownPerks.get(pid)?.ascension) ascensionPerks.push(pid);
    }
    if (ascensionPerks.length > 0) {
      out.push(`Ascension perks (${ascensionPerks.join(', ')}) are outside the ${meta.label} planning envelope.`);
    }
  }

  return out;
}

// ---------------------------------------------------------------------------
// Loadout fingerprint helpers (semantic build equality)
// ---------------------------------------------------------------------------
const EMPTY_GEM = { spellId: null as string | null, tier: 1, propertyIds: [null, null, null] as (string | null)[] };
const EMPTY_ARTIFACT = {
  typeId: null as string | null,
  tier: 1,
  extraUpgrade: false,
  statSlots: [null, null, null] as (string | null)[],
  trickSlots: [null, null] as (string | null)[],
  spellSlotId: null as string | null,
};
const EMPTY_NETHER = {
  enabled: false,
  rarity: 0,
  traitIds: [null, null, null] as (string | null)[],
  spellIds: [null, null, null] as (string | null)[],
  extraGemSlots: 0,
};

function padList<T>(value: readonly T[] | null | undefined, length: number, fallback: T): T[] {
  const out = Array.isArray(value) ? value.slice(0, length) : [];
  while (out.length < length) out.push(fallback);
  return out;
}

function numberOrZero(value: unknown): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  return n;
}

function normalizedPerkOrderForLoadout(build: Build, data?: AppData | null): string[] {
  if (data) return normalizePerkOrder(build, data);
  const ranked = new Set<string>();
  for (const [pid, rank] of Object.entries(build.perkRanks ?? {})) {
    if (numberOrZero(rank) > 0) ranked.add(pid);
  }
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of Array.isArray(build.perkOrder) ? build.perkOrder : []) {
    if (typeof raw !== 'string' || seen.has(raw) || !ranked.has(raw)) continue;
    seen.add(raw);
    out.push(raw);
  }
  for (const pid of [...ranked].sort()) {
    if (seen.has(pid)) continue;
    seen.add(pid);
    out.push(pid);
  }
  return out;
}

/**
 * Canonical semantic loadout snapshot. Ignores display/identity/timestamp/note fields:
 * build id/name/timestamps/dataVersion/isSample/origins, slot ids, relic plan ids, build notes,
 * slot notes, Nether notes. Includes normalized perk pick order.
 */
export function buildLoadoutSnapshot(build: Build, data?: AppData | null): unknown {
  const partyIn: PartySlot[] = Array.isArray(build.party) ? build.party : [];
  const party: unknown[] = Array.from({ length: 6 }, (_, i) => {
    const slot = partyIn[i];
    if (!slot) {
      return {
        creatureId: null,
        fusionId: null,
        artifact: { ...EMPTY_ARTIFACT, statSlots: [...EMPTY_ARTIFACT.statSlots], trickSlots: [...EMPTY_ARTIFACT.trickSlots] },
        artifactTraitId: null,
        nether: {
          ...EMPTY_NETHER,
          traitIds: [...EMPTY_NETHER.traitIds],
          spellIds: [...EMPTY_NETHER.spellIds],
        },
        gems: [0, 1, 2].map(() => ({ ...EMPTY_GEM, propertyIds: [...EMPTY_GEM.propertyIds] })),
      };
    }
    const artIn = slot.artifact ?? EMPTY_ARTIFACT;
    const netherIn = slot.nether ?? EMPTY_NETHER;
    return {
      creatureId: slot.creatureId ?? null,
      fusionId: slot.fusionId ?? null,
      artifact: {
        typeId: artIn.typeId ?? null,
        tier: typeof artIn.tier === 'number' ? artIn.tier : 1,
        extraUpgrade: artIn.extraUpgrade === true,
        statSlots: padList(artIn.statSlots, 3, null),
        trickSlots: padList(artIn.trickSlots, 2, null),
        spellSlotId: artIn.spellSlotId ?? null,
      },
      artifactTraitId: slot.artifactTraitId ?? null,
      ...(normalizePersonalityId(slot.personality) ? { personality: normalizePersonalityId(slot.personality) } : {}),
      ...(numberOrZero(slot.gemSlotBonus) > 0 ? { gemSlotBonus: numberOrZero(slot.gemSlotBonus) } : {}),
      nether: {
        enabled: netherIn.enabled === true,
        rarity: numberOrZero(netherIn.rarity),
        traitIds: padList(netherIn.traitIds, 3, null),
        spellIds: padList(netherIn.spellIds, 3, null),
        extraGemSlots: numberOrZero(netherIn.extraGemSlots),
      },
      gems: (Array.isArray(slot.gems) ? slot.gems : []).map((gem) => ({
        spellId: gem?.spellId ?? null,
        tier: typeof gem?.tier === 'number' ? gem.tier : 1,
        propertyIds: padList(gem?.propertyIds, 3, null),
      })),
    };
  });

  const ranks: Record<string, number> = {};
  for (const pid of Object.keys(build.perkRanks ?? {}).sort()) {
    const rank = numberOrZero(build.perkRanks[pid]);
    if (rank > 0) ranks[pid] = rank;
  }

  const anointments = (build.anointments ?? []).filter((x): x is string => typeof x === 'string' && x.length > 0).slice().sort();

  const relics = (build.relics ?? [])
    .filter((r) => r && typeof r.relicId === 'string' && r.relicId.length > 0)
    .map((r) => ({
      relicId: r.relicId,
      bearer: typeof r.bearer === 'number' && Number.isFinite(r.bearer) ? r.bearer : null,
      rank: typeof r.rank === 'number' && Number.isFinite(r.rank) ? r.rank : 1,
    }))
    .sort((a, b) =>
      String(a.relicId).localeCompare(String(b.relicId))
      || (a.bearer ?? -1) - (b.bearer ?? -1)
      || a.rank - b.rank);

  const positiveRecord = (record: Record<string, number> | undefined): [string, number][] =>
    Object.entries(record ?? {})
      .filter(([, v]) => typeof v === 'number' && Number.isFinite(v) && v > 0)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => [k, v]);

  return {
    specializationId: build.specializationId ?? null,
    party,
    perkRanks: ranks,
    perkOrder: normalizedPerkOrderForLoadout(build, data),
    anointments,
    ascensionAllSpecs: build.ascensionAllSpecs === true,
    relics,
    cardTargets: positiveRecord(build.cardTargets),
    guildTargets: positiveRecord(build.guildTargets),
  };
}

/** Stable JSON fingerprint of the build's semantic loadout. */
export function loadoutFingerprint(build: Build, data?: AppData | null): string {
  return JSON.stringify(buildLoadoutSnapshot(build, data));
}

/** True when two builds have the same semantic loadout (ignores names/notes/ids/timestamps/origins). */
export function buildsShareLoadout(a: Build, b: Build, data?: AppData | null): boolean {
  return loadoutFingerprint(a, data) === loadoutFingerprint(b, data);
}

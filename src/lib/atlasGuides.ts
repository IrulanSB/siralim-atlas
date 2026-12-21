/**
 * Atlas builds — curated Atlas build guides (separate from Shared builds).
 *
 * This module owns the stage vocabulary, planning envelopes (advisory caps, NOT game restrictions),
 * loadout equality/fingerprint helpers and guide-origin resolution shared by the progression engine,
 * guide integration, optimizer stage presets and tests.
 */
import type {
  AppData, AtlasGuideDifficulty, AtlasGuideEvidence, AtlasGuideLibrary, AtlasGuideRecord, AtlasGuideStage,
  AtlasGuideStageId, AtlasGuideVerification, AtlasGuideEngineSupport, Build, DataIndexes, GuideCommentaryKey,
  PartySlot, Perk,
} from './types';
import { normalizePerkOrder } from './perkOrder';

/** Canonical stage order for every Atlas build guide. */
export const ATLAS_GUIDE_STAGES: readonly AtlasGuideStageId[] = ['early', 'mid', 'late', 'gate', 'endgame'] as const;

export const ATLAS_GUIDE_TAGS = [
  'beginner-friendly',
  'budget',
  'no-relics',
  'endgame',
  'boss-killer',
  'speed-farm',
  'auto-battler',
  'tanky',
  'glass-cannon',
  'combo',
  'low-apm',
  'high-apm',
  'realm-push',
  'experimental',
  'thematic',
] as const;

export type AtlasGuideTag = (typeof ATLAS_GUIDE_TAGS)[number];

export const ATLAS_GUIDE_TAG_LABELS: Record<AtlasGuideTag, string> = {
  'beginner-friendly': 'Beginner-friendly',
  budget: 'Budget',
  'no-relics': 'No relics',
  endgame: 'Endgame',
  'boss-killer': 'Boss killer',
  'speed-farm': 'Speed farm',
  'auto-battler': 'Auto-battler',
  tanky: 'Tanky',
  'glass-cannon': 'Glass cannon',
  combo: 'Combo',
  'low-apm': 'Low APM',
  'high-apm': 'High APM',
  'realm-push': 'Realm push',
  experimental: 'Experimental',
  thematic: 'Thematic',
};

export const ATLAS_GUIDE_DIFFICULTIES: readonly AtlasGuideDifficulty[] = ['beginner', 'intermediate', 'advanced'] as const;
export const ATLAS_GUIDE_VERIFICATIONS: readonly AtlasGuideVerification[] = ['simulated', 'in-game', 'mixed'] as const;
export const ATLAS_GUIDE_ENGINE_SUPPORT: readonly AtlasGuideEngineSupport[] = ['strong', 'moderate', 'partial', 'design-first'] as const;

export const ATLAS_GUIDE_REVIEW_POLICY = 'atlas-curated-build-guides';

/** Shared field limits used by the pipeline compiler/validator (documented for guide authors). */
export const ATLAS_GUIDE_LIMITS = {
  nameMin: 3,
  nameMax: 70,
  summaryMin: 20,
  summaryMax: 160,
  overviewMin: 80,
  overviewMax: 4000,
  commentaryTotalMax: 12000,
  tagMax: 4,
  headlineMin: 3,
  headlineMax: 120,
  stageSummaryMin: 20,
  stageSummaryMax: 800,
  goalsMax: 6,
  goalMax: 200,
  changesMax: 8,
  changeMax: 200,
  tipsMax: 8,
  tipMax: 240,
  upgradePriorityMax: 8,
  upgradePriorityItemMax: 160,
  flowItemMax: 200,
  curatorMin: 2,
  curatorMax: 60,
  evidenceSummaryMin: 20,
  evidenceSummaryMax: 800,
  evidenceListMax: 10,
  knownModelGapMax: 240,
  revisionMin: 1,
  rdMin: 1,
  rdMax: 600,
  stageBuildNotesMax: 2000,
  slotNotesMax: 500,
} as const;

export const ATLAS_COMMENTARY_FIELDS: readonly GuideCommentaryKey[] = [
  'turnOrder', 'macros', 'statPriorities', 'matchups', 'weakness', 'whenToUse', 'gate', 'mandatory',
  'anointNotes', 'relicNotes', 'changelog',
] as const;

export const ATLAS_COMMENTARY_LIMITS: Record<GuideCommentaryKey, { min: number; max: number }> = {
  turnOrder: { min: 1, max: 1200 },
  macros: { min: 1, max: 1200 },
  statPriorities: { min: 1, max: 800 },
  matchups: { min: 1, max: 800 },
  weakness: { min: 1, max: 600 },
  whenToUse: { min: 1, max: 500 },
  gate: { min: 1, max: 800 },
  mandatory: { min: 1, max: 800 },
  anointNotes: { min: 1, max: 800 },
  relicNotes: { min: 1, max: 800 },
  changelog: { min: 1, max: 400 },
};

export const ATLAS_COMMENTARY_LABELS: Record<GuideCommentaryKey, string> = {
  turnOrder: 'Turn order',
  macros: 'Macros',
  statPriorities: 'Stat priorities',
  matchups: 'Matchups',
  weakness: 'Weakness',
  whenToUse: 'When to use',
  gate: 'Gate / requirements',
  mandatory: 'Mandatory pieces',
  anointNotes: 'Anointment notes',
  relicNotes: 'Relic notes',
  changelog: 'Changelog',
};

// ---------------------------------------------------------------------------
// Stage planning envelopes (derived from guide phases; advisory planning
// envelopes, NOT game restrictions).
// ---------------------------------------------------------------------------
export interface AtlasStageEnvelope {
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

export const STAGE_ENVELOPES: Record<AtlasGuideStageId, AtlasStageEnvelope> = {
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

export const ATLAS_STAGE_RD_BANDS: Record<AtlasGuideStageId, { min: number; max: number }> = {
  early: { min: 1, max: 25 },
  mid: { min: 26, max: 64 },
  late: { min: 65, max: 239 },
  gate: { min: 240, max: 414 },
  endgame: { min: 415, max: 600 },
};

export interface AtlasStageMeta {
  id: AtlasGuideStageId;
  label: string;
  band: string;
  /** e.g. "Early · RD 1–25". */
  stageLabel: string;
  summary: string;
  planningNote: string;
}

const PLANNING_NOTE = 'Stage caps are planning envelopes derived from guide phases, not game restrictions.';

export const ATLAS_STAGE_META: Record<AtlasGuideStageId, AtlasStageMeta> = {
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

export function isAtlasGuideStageId(value: unknown): value is AtlasGuideStageId {
  return typeof value === 'string' && (ATLAS_GUIDE_STAGES as readonly string[]).includes(value);
}

export function isAtlasGuideTag(value: unknown): value is AtlasGuideTag {
  return typeof value === 'string' && (ATLAS_GUIDE_TAGS as readonly string[]).includes(value);
}

export function stageIndex(stageId: AtlasGuideStageId): number {
  return ATLAS_GUIDE_STAGES.indexOf(stageId);
}

export function stageLabelFor(stageId: AtlasGuideStageId): string {
  return ATLAS_STAGE_META[stageId]?.stageLabel ?? stageId;
}

export function stageBandFor(stageId: AtlasGuideStageId): { min: number; max: number } {
  return ATLAS_STAGE_RD_BANDS[stageId] ?? { min: 1, max: 600 };
}

export function stageEnvelopeSummary(stageId: AtlasGuideStageId): string {
  const meta = ATLAS_STAGE_META[stageId];
  return meta ? `${meta.summary} ${meta.planningNote}` : '';
}

export function stageIdsInCanonicalOrder(ids: readonly AtlasGuideStageId[]): boolean {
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

export function guideStagesIncludeRequired(ids: readonly AtlasGuideStageId[]): boolean {
  return ids.includes('early') && ids.includes('endgame');
}

export function stageRdTargetInBand(stageId: AtlasGuideStageId, rdTarget: unknown): boolean {
  if (typeof rdTarget !== 'number' || !Number.isInteger(rdTarget)) return false;
  const band = stageBandFor(stageId);
  return rdTarget >= band.min && rdTarget <= band.max;
}

export function emptyAtlasGuideLibrary(snapshot = ''): AtlasGuideLibrary {
  return {
    meta: {
      schemaVersion: 1,
      generatedAt: snapshot ? `${snapshot}T00:00:00.000Z` : '',
      count: 0,
      reviewPolicy: ATLAS_GUIDE_REVIEW_POLICY,
      note: 'Atlas builds: curated Atlas build guides compiled from data/guides/*.json. Curated Atlas guides are not player submissions and are separate from Shared builds.',
    },
    guides: [],
  };
}

// ---------------------------------------------------------------------------
// Robust shard accessors
// ---------------------------------------------------------------------------
export function atlasGuidesOf(data: AppData | null | undefined): AtlasGuideRecord[] {
  const guides = data?.atlasGuides?.guides;
  return Array.isArray(guides) ? guides.filter((g): g is AtlasGuideRecord => !!g && typeof g === 'object') : [];
}

export function atlasGuideById(
  data: AppData | null | undefined,
  idOrSlug: string | null | undefined,
): AtlasGuideRecord | null {
  if (!idOrSlug) return null;
  const guides = atlasGuidesOf(data);
  const direct = guides.find((g) => g.id === idOrSlug || g.slug === idOrSlug);
  if (direct) return direct;
  return guides.find((g) => g.id === `atlas:${idOrSlug}`) ?? null;
}

export function atlasGuideStage(
  guide: AtlasGuideRecord | null | undefined,
  stageId: AtlasGuideStageId | null | undefined,
): AtlasGuideStage | null {
  if (!guide || !stageId || !Array.isArray(guide.stages)) return null;
  return guide.stages.find((s) => s.id === stageId) ?? null;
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
 * Returns planning-envelope violations for a build at the given guide stage.
 * These are advisory stage-planning caps (not game restrictions); use validateBuild for legality.
 */
export function stageEnvelopeViolations(
  build: Build,
  stageId: AtlasGuideStageId,
  data: AppData,
  _index?: DataIndexes,
): string[] {
  const env = STAGE_ENVELOPES[stageId];
  const meta = ATLAS_STAGE_META[stageId];
  if (!env || !meta) return [`Unknown Atlas guide stage: ${String(stageId)}`];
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
 * Canonical semantic loadout snapshot. Ignores display/identity/timestamp/origin/note fields:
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

// ---------------------------------------------------------------------------
// Guide origin resolution
// ---------------------------------------------------------------------------
export interface ResolveGuideOriginOptions {
  /** When no originGuideId is stored, detect an exact loadout match against any guide stage (default true). */
  detectUnattributed?: boolean;
}

export interface AtlasGuideOriginResolution {
  guide: AtlasGuideRecord;
  stage: AtlasGuideStage | null;
  stageId: AtlasGuideStageId | null;
  /** True when the build's semantic loadout equals the resolved stage snapshot. */
  exact: boolean;
  /** True when the origin came from stored originGuideId/originStageId; false when detected by exact match. */
  attributed: boolean;
  guideId: string;
  guideSlug: string;
  stageLabel: string | null;
}

/**
 * Resolve which Atlas guide/stage a build belongs to, and whether the build still matches the stage
 * snapshot exactly or has been locally edited. Prefers stored originGuideId/originStageId; when
 * absent, optionally detects an exact loadout match across the guide library.
 */
export function resolveGuideOrigin(
  build: Build | null | undefined,
  data: AppData | null | undefined,
  opts: ResolveGuideOriginOptions = {},
): AtlasGuideOriginResolution | null {
  if (!build) return null;
  const guides = atlasGuidesOf(data);
  const originGuideId = typeof build.originGuideId === 'string' && build.originGuideId.trim() ? build.originGuideId.trim() : null;
  const originStageId = isAtlasGuideStageId(build.originStageId) ? build.originStageId : null;

  if (originGuideId) {
    const guide = atlasGuideById(data, originGuideId);
    if (guide) {
      if (originStageId) {
        const stage = atlasGuideStage(guide, originStageId);
        if (stage) {
          return {
            guide,
            stage,
            stageId: stage.id,
            exact: buildsShareLoadout(build, stage.build, data),
            attributed: true,
            guideId: guide.id,
            guideSlug: guide.slug,
            stageLabel: stageLabelFor(stage.id),
          };
        }
      }
      // Missing/invalid stage id: try an exact stage match, else keep guide attribution without stage.
      for (const stage of guide.stages ?? []) {
        if (buildsShareLoadout(build, stage.build, data)) {
          return {
            guide,
            stage,
            stageId: stage.id,
            exact: true,
            attributed: true,
            guideId: guide.id,
            guideSlug: guide.slug,
            stageLabel: stageLabelFor(stage.id),
          };
        }
      }
      return {
        guide,
        stage: null,
        stageId: null,
        exact: false,
        attributed: true,
        guideId: guide.id,
        guideSlug: guide.slug,
        stageLabel: null,
      };
    }
  }

  if (opts.detectUnattributed === false) return null;
  for (const guide of guides) {
    for (const stage of guide.stages ?? []) {
      if (buildsShareLoadout(build, stage.build, data)) {
        return {
          guide,
          stage,
          stageId: stage.id,
          exact: true,
          attributed: false,
          guideId: guide.id,
          guideSlug: guide.slug,
          stageLabel: stageLabelFor(stage.id),
        };
      }
    }
  }
  return null;
}

/** Human evidence label for UI/origin headers, e.g. "Simulated · Strong engine support". */
export function evidenceLabel(evidence: AtlasGuideEvidence | null | undefined): string {
  if (!evidence) return 'Evidence not stated';
  const verification = evidence.verification === 'in-game'
    ? 'In-game'
    : evidence.verification === 'mixed'
      ? 'Mixed'
      : 'Simulated';
  const support = evidence.engineSupport
    ? ({
      strong: 'Strong engine support',
      moderate: 'Moderate engine support',
      partial: 'Partial engine support',
      'design-first': 'Design-first',
    } as const)[evidence.engineSupport]
    : null;
  return support ? `${verification} · ${support}` : verification;
}

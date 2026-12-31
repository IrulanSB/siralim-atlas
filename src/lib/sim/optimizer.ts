import type {
  AppData, ArtifactMod, ArtifactType, Build, CardSet, Creature, DataIndexes, GemProp, PartySlot, Perk, Relic, Spell, StagePresetId, Trait,
} from '../types';
import {
  anointmentCap, artifactCost, artifactTierRules, effectiveCreatureClass, isBuildLegal, partyHasCreature,
  propSlotsForTier, relicCostTotal, signatureCreatureIds, specPerks,
} from '../build';
import { gemClassPermission, gemSlotLimit, normalizeManualGemSlotBonus } from '../gems';
import { normalizePersonalityId } from '../personality';
import { inertPositionalPerkIds, positionalPerkConflicts } from '../positional';
import { STAGE_ENVELOPES, STAGE_META, isStagePresetId } from '../stagePresets';
import { SIM_CONSTANTS, SPELL_TIERS } from './assumptions';
import {
  analyzeArtifactMod, analyzeGemProp, analyzeGenericText, analyzePerk, analyzeRelic, analyzeSpell, analyzeTrait,
  effectTagsOf, type PerkModel, type SpellModel, type TraitModel,
} from './effects';
import { isModelSimulationSafe, isRelicSimulationSafe, isTraitSimulationSafe } from './optimizerBenchmarks';
import {
  candidateModeIncludesCustom, candidateModeIsAll, candidateModeIsBuild, creatureUnlockRd, parseCandidatePoolMode,
  poolTraitAllowed, resolveCandidatePool, type CandidateMode as PoolCandidateMode,
} from './candidatePools';
import { ARCHETYPE_IDS, ARCHETYPE_BY_ID, archetypeCreatureIds, creatureMatchesArchetype, isArchetypeId, type ArchetypeId } from './optimizerArchetypes';
import { resolveSimScenario, describeScenario } from './scenarios';
import { resolveDefaultSimOptions } from './defaults';
import { deriveParty } from './derive';
import { simulate } from './engine';
import {
  benchmarkMetricsFromRuns, benchmarkOptionsLabel, buildBenchmarkResult, buildDummyBenchmarkOptions,
  buildEnemyBenchmarkOptions, controlQualityFrom, controlRawFrom, coverageTierCountsOf, emptyBenchmarkMetrics, emptyFastBenchmarkRun,
  ENEMY_BENCHMARK_LABEL, fastBenchmarkRun, selectEnemyAttackBenchmark, ttkValueFrom, withLightweightOptions,
  RESEARCH_DUMMY_LABEL,
} from './optimizerBenchmarks';
import { boundedDamageQuality, computeObjectiveScore, clamp01, scoringFormulaLines } from './optimizerScoring';
import {
  DEFAULT_CONTROL_WEIGHT, DEFAULT_WORST_SURVIVAL_WEIGHT, EMPTY_OPTIMIZER_CONSTRAINTS, GEAR_POLICIES, LOCK_ROWS, normalizeGoals,
  PARTNER_POOL_SCOPES,
  type EnemyBenchmarkDefinition, type GearPolicy, type OptimizeConfig, type OptimizerBenchmarkMetrics,
  type OptimizerBenchmarkResult, type OptimizerCandidateExtras, type OptimizerCandidateResultV2,
  type OptimizerConstraintsExtended, type OptimizerFullRequest, type OptimizerGearCaps, type OptimizerGoalWeights,
  type OptimizerRequestInput, type OptimizerResultV2, type OptimizerScoreComponent, type OptimizerSlotLocks,
  type PartnerPoolScope, type ResolvedOptimizerGearCaps,
} from './optimizerTypes';
import type {
  CoverageSummary, FusionPolicy, GoalWeights, OptimizerCandidateResult,
  OptimizerMove, OptimizerProgress, OptimizerRequest, ScenarioObjective, SimMetrics, SimOptions,
} from './types';
import { DEFAULT_GOALS } from './types';

const MAX_PARTY = 6;
const CANDIDATE_SHORTLIST_ALL = 56;
const CANDIDATE_SHORTLIST_POOL_MAX = 48;
// v4.2: slightly wider partner shortlists + defense/utility partner categories so support,
// damage-reduction and control fusion traits are reachable outside pure offense rankings.
const PARTNER_SHORTLIST_ALL = 56;
const PARTNER_SHORTLIST_POOL_MAX = 56;
const ROSTER_TRIES_ALL = 16;
const FUSION_TRIES_CAP = 12;
const SPELL_POOL_PER_CLASS = 12;
const TRAIT_POOL = 64;
const PERK_POOL = 18;
const CARD_POOL = 12;
const ARCHIVE_LIMIT = 40;
/** Internal infinite-loop safety guard only — never exposed as a user option. */
const INTERNAL_SAFETY_GUARD_MS = 10 * 60 * 1000;
const MAX_STRUCT_ROUNDS = 4;
const MAX_GEAR_PASSES = 4;
const MAX_OUTER_REFINE = 1;

/* -------------------------------------------------------------------------- */
/* Stage 2 quality upgrades: wider effective pools, staged option windows,     */
/* multi-start trajectories and parallel search variants.                       */
/* -------------------------------------------------------------------------- */

/** Effective widened pools used by challenger rounds (metadata shortlists stay unchanged). */
const WIDE_PRIMARY_POOL_MAX = 96;
const WIDE_PARTNER_POOL_MAX = 96;

/** Per-pass base option windows and widened challenger chunks (indexed after base). */
const TRAIT_TRIES_FULL = 8;
const TRAIT_WIDE_CHUNK = 4;
const SPELL_TRIES_FULL = 4;
const SPELL_WIDE_CHUNK = 2;
const GEM_PROP_TRIES_FULL = 5;
const GEM_PROP_WIDE_CHUNK = 2;
const ART_TYPE_TRIES_FULL = 8;
const ART_TYPE_WIDE_CHUNK = 2;
const STAT_MOD_RANK = 8;
const STAT_MOD_TRIES_FULL = 4;
const STAT_MOD_WIDE_CHUNK = 2;
const TRICK_MOD_RANK = 6;
const TRICK_MOD_TRIES_FULL = 2;
const TRICK_MOD_WIDE_CHUNK = 1;
const ART_SPELL_TRIES_FULL = 4;
const ART_SPELL_WIDE_CHUNK = 2;
const RELIC_TRIES_FULL = 5;
const RELIC_WIDE_CHUNK = 2;
const ANOINT_TRIES_FULL = 8;
const ANOINT_WIDE_CHUNK = 2;
const CARD_TRIES_FULL = 8;
const CARD_WIDE_CHUNK = 2;
const GUILD_TRIES_FULL = 12;
const GUILD_WIDE_CHUNK = 2;

export type OptimizerVariantId = 'balanced' | 'fusion' | 'roster' | 'gear';

export const OPTIMIZER_VARIANTS: { id: OptimizerVariantId; label: string; hint: string }[] = [
  { id: 'balanced', label: 'Balanced', hint: 'Balanced multi-start search across roster, fusions and all gear.' },
  { id: 'fusion', label: 'Fusion-focused', hint: 'Extra fusion seeds, wider partner pools and dedicated primary×partner pairing.' },
  { id: 'roster', label: 'Roster-focused', hint: 'Wider creature pooling, party exchanges and order passes.' },
  { id: 'gear', label: 'Gear-focused', hint: 'Deeper gear refinement with extra widened challenger windows.' },
];

interface VariantConfig {
  id: OptimizerVariantId;
  seed: number;
  /** Structural trajectories (multi-start / restarts). */
  starts: number;
  structRounds: number;
  orderPasses: number;
  gearPasses: number;
  gearWideRounds: number;
  rosterWideRounds: number;
  fusionWideRounds: number;
  /** Base per-slot candidates and widened challenger chunk sizes. */
  rosterTries: number;
  rosterWideChunk: number;
  fusionTries: number;
  fusionWideChunk: number;
  /** Dedicated primary×partner pairing depth. */
  fusionPairAlts: number;
  fusionPairPartners: number;
  /** Extra dedicated pair phase after the first gear pass. */
  extraFusionPair: boolean;
}

const VARIANT_CONFIGS: Record<OptimizerVariantId, VariantConfig> = {
  balanced: {
    id: 'balanced', seed: 1, starts: 1, structRounds: 4, orderPasses: 3, gearPasses: 4,
    gearWideRounds: 1, rosterWideRounds: 1, fusionWideRounds: 1,
    rosterTries: 16, rosterWideChunk: 8, fusionTries: 12, fusionWideChunk: 10,
    fusionPairAlts: 1, fusionPairPartners: 3, extraFusionPair: false,
  },
  fusion: {
    id: 'fusion', seed: 7, starts: 2, structRounds: 3, orderPasses: 2, gearPasses: 2,
    gearWideRounds: 1, rosterWideRounds: 1, fusionWideRounds: 1,
    rosterTries: 12, rosterWideChunk: 8, fusionTries: 16, fusionWideChunk: 10,
    fusionPairAlts: 2, fusionPairPartners: 5, extraFusionPair: true,
  },
  roster: {
    id: 'roster', seed: 13, starts: 2, structRounds: 3, orderPasses: 3, gearPasses: 2,
    gearWideRounds: 1, rosterWideRounds: 1, fusionWideRounds: 1,
    rosterTries: 18, rosterWideChunk: 10, fusionTries: 10, fusionWideChunk: 8,
    fusionPairAlts: 2, fusionPairPartners: 3, extraFusionPair: false,
  },
  gear: {
    id: 'gear', seed: 21, starts: 1, structRounds: 2, orderPasses: 2, gearPasses: 3,
    gearWideRounds: 2, rosterWideRounds: 0, fusionWideRounds: 0,
    rosterTries: 10, rosterWideChunk: 6, fusionTries: 10, fusionWideChunk: 6,
    fusionPairAlts: 1, fusionPairPartners: 2, extraFusionPair: false,
  },
};

function resolveVariant(variant?: OptimizerVariantId | VariantConfig | null): VariantConfig {
  if (variant && typeof variant === 'object') return variant;
  if (variant && variant in VARIANT_CONFIGS) return VARIANT_CONFIGS[variant];
  return VARIANT_CONFIGS.balanced;
}

export const FUSION_POLICY_COEFFICIENTS = {
  /**
   * Smarter default fusion preference (v4.2): a small tie-break only (+0.05 per fused slot,
   * +0.02 per preserved existing pair) so the objective score decides between builds instead of
   * a giant bonus overriding survivability/damage. require-all stays a hard gate while searching.
   */
  preferPerFusedSlot: 0.05,
  preferPerPreservedExistingPair: 0.02,
  requireAllMissingSlotPenalty: 0.05,
} as const;

const FUSION_PREFERENCE_SCORE_CAP = MAX_PARTY * FUSION_POLICY_COEFFICIENTS.preferPerFusedSlot;

export const CLEAR_SCORE_COEFFICIENTS = {
  overkillWeight: 0.15,
  overkillQualityCap: 16,
  speedReferencePerLevel: 10,
  speedQualityCap: 3,
} as const;

const DEFAULT_FUSION_POLICY: FusionPolicy = 'prefer';

type Gear = { artifactTier: number; gemTier: number; relicRank: number; extraUpgrade: boolean };

interface FastBenchRecord {
  expected: SimMetrics;
  best: SimMetrics;
  worst: SimMetrics;
  coverage: CoverageSummary;
  enemyCoverage: CoverageSummary;
  metrics: OptimizerBenchmarkMetrics;
}

interface EvalRecord {
  build: Build;
  sig: string;
  score: number;
  objectiveScore: number;
  components: OptimizerScoreComponent[];
  dummy: FastBenchRecord;
  enemy: FastBenchRecord;
  coverageTiers: ReturnType<typeof coverageTierCountsOf>;
  cost: number | null;
  summary: OptimizerCandidateResult['metrics'];
  violates: boolean;
  policySatisfied: boolean;
  fusedCount: number;
  preservedExistingPairs: number;
  rawDamage: number;
  unmodeledPicks: string[];
  inertPicks: string[];
  approxPicks: string[];
  warnings: string[];
  unmodeledCount: number;
  enriched?: boolean;
}

interface PartialEval {
  sig: string;
  build: Build;
  stats: FusionStats;
  violates: boolean;
  cost: number | null;
  costKnown: boolean;
  dummyExpected?: SimMetrics;
  dummyCoverage?: CoverageSummary;
  dummyEnemyCoverage?: CoverageSummary;
  enemyExpected?: SimMetrics;
  enemyWorst?: SimMetrics;
  enemyCoverage?: CoverageSummary;
  simError?: string | null;
  counted: boolean;
}

interface Ctx {
  req: OptimizerFullRequest;
  data: AppData;
  index: DataIndexes;
  variant: VariantConfig;
  gear: Gear;
  sourceBuild: Build;
  snapshotScenarioName: string;
  dummyOptions: SimOptions;
  enemyOptions: SimOptions;
  dummyOptionsLight: SimOptions;
  enemyOptionsLight: SimOptions;
  enemyDefinition: EnemyBenchmarkDefinition;
  baseline: EvalRecord | null;
  cache: Map<string, EvalRecord>;
  partialCache: Map<string, PartialEval>;
  archive: EvalRecord[];
  judged: number;
  screenSkips: number;
  startTime: number;
  guardDeadline: number;
  guardTripped: boolean;
  fusionPolicy: FusionPolicy;
  existingFusionPairCounts: Map<string, number>;
  existingFusionPairs: { primaryId: string; partnerId: string }[];
  shortlist: Creature[];
  widePrimaryPool: Creature[];
  partnerShortlist: Creature[];
  widePartnerPool: Creature[];
  /** 0 = normal windows; 1..N = widened challenger round index. */
  wideRound: number;
  /** First gear pass evaluates the full base option lists; later convergence passes use narrow top windows. */
  gearFullWindows: boolean;
  /** Max options per field in narrow convergence passes (defaults to 2; can drop to 1 for quick post-wide re-converge). */
  gearNarrowCap: number;
  partnerCategoryLists: Map<string, Creature[]>;
  poolIds: Set<string>;
  poolLabel: string;
  poolSize: number;
  poolEligible: number;
  /** Data-driven unique specialization signature creatures. */
  signatureIds: Set<string>;
  skippedNoStats: number;
  allCreatureCount: number;
  traitPool: Trait[];
  traitScore: Map<string, number>;
  topSpellsByClass: Map<string, Spell[]>;
  topSpellsAll: Spell[];
  topPerks: Perk[];
  topCards: { card: CardSet; score: number }[];
  relicsByStat: Map<string, Relic[]>;
  allRelics: Relic[];
  artifactTypes: ArtifactType[];
  statMods: ArtifactMod[];
  trickMods: ArtifactMod[];
  gemProps: GemProp[];
  notes: string[];
  warnings: string[];
  hardInfeasibleReasons: string[];
  requiredCreatureIds: string[];
  bannedCreatureIds: Set<string>;
  requiredTraitIds: string[];
  bannedTraitIds: Set<string>;
  requiredSpellIds: string[];
  bannedSpellIds: Set<string>;
  requiredArtifactTypes: string[];
  bannedArtifactTypes: Set<string>;
  requiredRelicIds: string[];
  bannedRelicIds: Set<string>;
  requiredCardIds: string[];
  bannedCardIds: Set<string>;
  requiredGuildIds: string[];
  bannedGuildIds: Set<string>;
  requiredPerkIds: string[];
  bannedPerkIds: Set<string>;
  requiredArchetypeIds: ArchetypeId[];
  bannedArchetypeIds: ArchetypeId[];
  maxCost: number | null;
  /** Resolved stage/gear caps; null = default uncapped behavior. */
  caps: ResolvedOptimizerGearCaps | null;
  stageId: StagePresetId | null;
  progress?: (p: OptimizerProgress) => void;
}

interface SearchState {
  working: Build;
  current: EvalRecord;
}

/* -------------------------------------------------------------------------- */
/* Small utilities                                                            */
/* -------------------------------------------------------------------------- */

function deepClone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

function normalizeKey(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ');
}

function moveEnabled(ctx: Ctx, move: OptimizerMove): boolean {
  const moves = ctx.req.moves as Partial<Record<OptimizerMove, boolean>>;
  return moves[move] !== false;
}

function addNote(ctx: Ctx, note: string): void {
  if (!ctx.notes.includes(note)) ctx.notes.push(note);
}

function addWarning(ctx: Ctx, warning: string): void {
  if (!ctx.warnings.includes(warning)) ctx.warnings.push(warning);
}

function addInfeasible(ctx: Ctx, reason: string): void {
  if (!ctx.hardInfeasibleReasons.includes(reason)) ctx.hardInfeasibleReasons.push(reason);
}

/* -------------------------------------------------------------------------- */
/* Stage / gear caps                                                          */
/* -------------------------------------------------------------------------- */

const DEFAULT_GEAR_CAPS: ResolvedOptimizerGearCaps = {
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
};

function finiteCap(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function capsInputHasValue(caps: OptimizerGearCaps | null | undefined): boolean {
  if (!caps || typeof caps !== 'object') return false;
  return Object.entries(caps as unknown as Record<string, unknown>)
    .some(([, value]) => value !== undefined && value !== null);
}

/**
 * Resolve request/config stage presets + explicit gearCaps into concrete caps.
 * Returns null when no stage/caps were supplied so default optimizer behavior is unchanged.
 */
export function resolveOptimizerGearCaps(
  input: { gearCaps?: OptimizerGearCaps | null; stageCaps?: OptimizerGearCaps | null; stageId?: StagePresetId | null } | null | undefined,
  sim?: Pick<SimOptions, 'realmDepth'> | null,
  data?: Pick<AppData, 'rules'> | null,
): ResolvedOptimizerGearCaps | null {
  if (!input) return null;
  const stageId = isStagePresetId(input.stageId) ? input.stageId : null;
  if (!stageId && !capsInputHasValue(input.gearCaps) && !capsInputHasValue(input.stageCaps)) return null;
  const defaultArtifactMax = finiteCap(data?.rules?.artifactRules?.maxTier, 50, 1, 50);
  const defaultGemMax = finiteCap(data?.rules?.spellGemRules?.maxTier, 15, 1, 15);
  const defaults: ResolvedOptimizerGearCaps = {
    ...DEFAULT_GEAR_CAPS,
    maxArtifactTier: defaultArtifactMax,
    maxGemTier: defaultGemMax,
  };
  const resolved: ResolvedOptimizerGearCaps = stageId
    ? { ...defaults, ...STAGE_ENVELOPES[stageId] }
    : { ...defaults };

  const apply = (caps: OptimizerGearCaps | null | undefined): void => {
    if (!caps || typeof caps !== 'object') return;
    if (caps.maxArtifactTier !== undefined) {
      resolved.maxArtifactTier = finiteCap(caps.maxArtifactTier, resolved.maxArtifactTier, 1, defaultArtifactMax);
    }
    if (caps.maxGemTier !== undefined) {
      resolved.maxGemTier = finiteCap(caps.maxGemTier, resolved.maxGemTier, 1, defaultGemMax);
    }
    if (caps.maxRelicRank !== undefined) {
      resolved.maxRelicRank = finiteCap(caps.maxRelicRank, resolved.maxRelicRank, 0, 100);
    }
    if (caps.maxCardTier !== undefined) {
      resolved.maxCardTier = finiteCap(caps.maxCardTier, resolved.maxCardTier, 0, 3);
    }
    if (caps.allowExtraUpgrade !== undefined) resolved.allowExtraUpgrade = caps.allowExtraUpgrade === true;
    if (caps.allowNether !== undefined) resolved.allowNether = caps.allowNether === true;
    if (caps.allowGuilds !== undefined) resolved.allowGuilds = caps.allowGuilds === true;
    if (caps.allowAnointments !== undefined) resolved.allowAnointments = caps.allowAnointments === true;
    if (caps.allowAscension !== undefined) resolved.allowAscension = caps.allowAscension === true;
    if (caps.allowExotics !== undefined) resolved.allowExotics = caps.allowExotics === true;
    if (caps.maxCreatureRd !== undefined) {
      if (caps.maxCreatureRd === null) {
        resolved.maxCreatureRd = null;
      } else {
        resolved.maxCreatureRd = finiteCap(caps.maxCreatureRd, resolved.maxCreatureRd ?? 99999, 1, 99999);
      }
    }
  };
  apply(input.stageCaps);
  apply(input.gearCaps);

  const schedule = input.gearCaps?.artifactTierSchedule ?? input.stageCaps?.artifactTierSchedule;
  if (Array.isArray(schedule) && schedule.length > 0) {
    const realmDepth = typeof sim?.realmDepth === 'number' && Number.isFinite(sim.realmDepth) ? sim.realmDepth : 1;
    const steps = schedule
      .filter((step) => step && typeof step.rd === 'number' && Number.isFinite(step.rd)
        && typeof step.maxArtifactTier === 'number' && Number.isFinite(step.maxArtifactTier))
      .slice()
      .sort((a, b) => a.rd - b.rd);
    let chosen: { rd: number; maxArtifactTier: number } | null = null;
    for (const step of steps) {
      if (step.rd <= realmDepth) chosen = step;
    }
    if (chosen) {
      resolved.maxArtifactTier = Math.min(
        resolved.maxArtifactTier,
        finiteCap(chosen.maxArtifactTier, resolved.maxArtifactTier, 1, defaultArtifactMax),
      );
    }
  }
  return resolved;
}

function isExoticCreature(c: Creature): boolean {
  return c.family === 'Exotic' || c.race === 'Exotic';
}

function creatureAllowedByCaps(ctx: Ctx, c: Creature): boolean {
  if (!ctx.caps) return true;
  if (!ctx.caps.allowExotics && isExoticCreature(c)) return false;
  if (ctx.caps.maxCreatureRd != null && creatureUnlockRd(c) > ctx.caps.maxCreatureRd) return false;
  return true;
}

function gemTierCap(ctx: Ctx): number {
  const base = ctx.data.rules.spellGemRules.maxTier;
  if (!ctx.caps) return base;
  return Math.max(1, Math.min(base, ctx.caps.maxGemTier));
}

function extraUpgradeAllowed(ctx: Ctx): boolean {
  return !ctx.caps || ctx.caps.allowExtraUpgrade;
}

function netherAllowed(ctx: Ctx): boolean {
  return !ctx.caps || ctx.caps.allowNether;
}

function relicRankCap(ctx: Ctx): number {
  return ctx.caps ? ctx.caps.maxRelicRank : 100;
}

function clampRelicRank(ctx: Ctx, rank: number): number {
  const cap = relicRankCap(ctx);
  const n = typeof rank === 'number' && Number.isFinite(rank) ? Math.round(rank) : 1;
  if (cap <= 0 || n <= 0) return 0;
  return Math.max(1, Math.min(100, Math.min(cap, n)));
}

function cardTierCap(ctx: Ctx): number {
  return ctx.caps ? ctx.caps.maxCardTier : 3;
}

function guildsAllowed(ctx: Ctx): boolean {
  return !ctx.caps || ctx.caps.allowGuilds;
}

function anointmentsAllowed(ctx: Ctx): boolean {
  return !ctx.caps || ctx.caps.allowAnointments;
}

function ascensionAllowed(ctx: Ctx): boolean {
  return !ctx.caps || ctx.caps.allowAscension;
}

function capsNote(ctx: Ctx): string | null {
  if (!ctx.caps) return null;
  const c = ctx.caps;
  const parts: string[] = [];
  parts.push(`Artifacts ≤ T${c.maxArtifactTier}${c.allowExtraUpgrade ? ' (+ extra upgrade)' : ' (no extra upgrade)'}`);
  parts.push(`Spell Gems ≤ T${c.maxGemTier}`);
  parts.push(c.maxRelicRank <= 0 ? 'no Relics' : `Relics ≤ rank ${c.maxRelicRank}`);
  parts.push(c.maxCardTier <= 0 ? 'no card targets' : `card targets ≤ Tier ${c.maxCardTier}`);
  if (!c.allowNether) parts.push('no Nether Stones');
  if (!c.allowGuilds) parts.push('no Guild targets');
  if (!c.allowAnointments) parts.push('no Anointments');
  if (!c.allowAscension) parts.push('no Ascension perks/flag');
  if (c.maxCreatureRd != null) parts.push(`creatures available by RD ${c.maxCreatureRd}`);
  if (!c.allowExotics) parts.push('no Exotic creatures');
  const stageMeta = ctx.stageId ? STAGE_META[ctx.stageId] : null;
  const label = stageMeta
    ? `Stage caps active (${stageMeta.stageLabel} stage planning envelope — not a game restriction; override with custom caps if intended):`
    : 'Gear caps active:';
  return `${label} ${parts.join(' · ')}.`;
}

function violatesGearCaps(build: Build, ctx: Ctx): boolean {
  const c = ctx.caps;
  if (!c) return false;
  for (const slot of build.party) {
    if (!slot) continue;
    if (slot.artifact.tier > c.maxArtifactTier) return true;
    if (slot.artifact.extraUpgrade && !c.allowExtraUpgrade) return true;
    for (const gem of slot.gems || []) {
      if (gem.tier > c.maxGemTier) return true;
    }
    const n = slot.nether;
    if (!c.allowNether && n && (n.enabled || (n.rarity ?? 0) > 0 || (n.extraGemSlots ?? 0) > 0
      || (n.traitIds || []).some(Boolean) || (n.spellIds || []).some(Boolean))) return true;
  }
  for (const relic of build.relics || []) {
    if (!relic?.relicId) continue;
    if (c.maxRelicRank <= 0 || relic.rank > c.maxRelicRank) return true;
  }
  if (c.maxCardTier < 3) {
    for (const tier of Object.values(build.cardTargets || {})) {
      if ((tier ?? 0) > c.maxCardTier) return true;
    }
  }
  if (!c.allowGuilds && Object.values(build.guildTargets || {}).some((rank) => (rank ?? 0) > 0)) return true;
  if (!c.allowAnointments && (build.anointments || []).length > 0) return true;
  if (!c.allowAscension) {
    if (build.ascensionAllSpecs) return true;
    for (const [pid, rank] of Object.entries(build.perkRanks || {})) {
      if ((rank ?? 0) > 0 && ctx.index.perkById.get(pid)?.ascension) return true;
    }
  }
  return false;
}

function modelTierOf(m: { modeled?: boolean; tier?: string } | null | undefined): string {
  if (!m) return 'unmodeled';
  if (!m.modeled) return 'unmodeled';
  return m.tier ?? 'exact';
}

function isModeled(m: { modeled?: boolean; tier?: string } | null | undefined): boolean {
  return !!m && m.modeled === true && m.tier !== 'unmodeled';
}

function emit(ctx: Ctx, phase: string, pct: number, detail?: string): void {
  const withCount = ctx.judged > 0 ? `${detail ? `${detail} · ` : ''}${ctx.judged} evaluated` : detail;
  ctx.progress?.({ phase, pct: Math.max(0, Math.min(100, Math.round(pct))), detail: withCount });
}

function continueSearch(ctx: Ctx): boolean {
  if (Date.now() > ctx.guardDeadline) {
    ctx.guardTripped = true;
    addWarning(ctx, 'Internal optimizer safety guard reached; returning the best results found so far.');
    return false;
  }
  return true;
}

/* -------------------------------------------------------------------------- */
/* Build shape helpers                                                        */
/* -------------------------------------------------------------------------- */

function emptySlot(i: number): PartySlot {
  return {
    id: `slot_opt_${i}`,
    creatureId: null, fusionId: null, artifactTraitId: null, notes: '',
    artifact: { typeId: null, tier: 1, extraUpgrade: false, statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: null },
    nether: { enabled: false, rarity: 0, traitIds: [null, null, null], spellIds: [null, null, null], extraGemSlots: 0, note: '' },
    gems: [
      { spellId: null, tier: 1, propertyIds: [null, null, null] },
      { spellId: null, tier: 1, propertyIds: [null, null, null] },
      { spellId: null, tier: 1, propertyIds: [null, null, null] },
    ],
  };
}

function normalizeParty(build: Build): void {
  if (!Array.isArray(build.party)) build.party = [];
  while (build.party.length < MAX_PARTY) build.party.push(emptySlot(build.party.length));
  if (build.party.length > MAX_PARTY) build.party = build.party.slice(0, MAX_PARTY);
  build.party.forEach((s, i) => {
    if (!s.id) s.id = `slot_opt_${i}`;
    if (!s.artifact) s.artifact = { typeId: null, tier: 1, extraUpgrade: false, statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: null };
    if (!Array.isArray(s.artifact.statSlots) || s.artifact.statSlots.length !== 3) s.artifact.statSlots = [null, null, null];
    if (!Array.isArray(s.artifact.trickSlots) || s.artifact.trickSlots.length !== 2) s.artifact.trickSlots = [null, null];
    if (!Number.isFinite(s.artifact.tier)) s.artifact.tier = 1;
    if (!s.nether) s.nether = { enabled: false, rarity: 0, traitIds: [null, null, null], spellIds: [null, null, null], extraGemSlots: 0, note: '' };
    if (!Array.isArray(s.nether.traitIds) || s.nether.traitIds.length !== 3) s.nether.traitIds = [null, null, null];
    if (!Array.isArray(s.nether.spellIds)) s.nether.spellIds = [null, null, null];
    if (typeof s.nether.extraGemSlots !== 'number') s.nether.extraGemSlots = 0;
    if (typeof s.nether.rarity !== 'number') s.nether.rarity = 0;
    if (!Array.isArray(s.gems)) s.gems = [];
    if (s.gemSlotBonus !== undefined) {
      const bonus = normalizeManualGemSlotBonus(s.gemSlotBonus);
      if (bonus === undefined) delete s.gemSlotBonus;
      else s.gemSlotBonus = bonus;
    }
    if (s.personality !== undefined) {
      const personality = normalizePersonalityId(s.personality);
      if (personality === undefined) delete s.personality;
      else s.personality = personality;
    }
  });
}

function ensureSlotShape(slot: PartySlot): void {
  if (!slot.artifact) slot.artifact = emptySlot(0).artifact;
  if (!Array.isArray(slot.artifact.statSlots) || slot.artifact.statSlots.length !== 3) {
    const cur = Array.isArray(slot.artifact.statSlots) ? slot.artifact.statSlots : [];
    slot.artifact.statSlots = [cur[0] ?? null, cur[1] ?? null, cur[2] ?? null];
  }
  if (!Array.isArray(slot.artifact.trickSlots) || slot.artifact.trickSlots.length !== 2) {
    const cur = Array.isArray(slot.artifact.trickSlots) ? slot.artifact.trickSlots : [];
    slot.artifact.trickSlots = [cur[0] ?? null, cur[1] ?? null];
  }
  if (!slot.nether) slot.nether = emptySlot(0).nether;
  if (!Array.isArray(slot.nether.traitIds) || slot.nether.traitIds.length !== 3) {
    const cur = Array.isArray(slot.nether.traitIds) ? slot.nether.traitIds : [];
    slot.nether.traitIds = [cur[0] ?? null, cur[1] ?? null, cur[2] ?? null];
  }
  if (!Array.isArray(slot.nether.spellIds) || slot.nether.spellIds.length !== 3) {
    const cur = Array.isArray(slot.nether.spellIds) ? slot.nether.spellIds : [];
    slot.nether.spellIds = [cur[0] ?? null, cur[1] ?? null, cur[2] ?? null];
  }
  if (!Array.isArray(slot.gems)) slot.gems = [];
  if (slot.gemSlotBonus !== undefined) {
    const bonus = normalizeManualGemSlotBonus(slot.gemSlotBonus);
    if (bonus === undefined) delete slot.gemSlotBonus;
    else slot.gemSlotBonus = bonus;
  }
  if (slot.personality !== undefined) {
    const personality = normalizePersonalityId(slot.personality);
    if (personality === undefined) delete slot.personality;
    else slot.personality = personality;
  }
}

export function buildSignature(build: Build): string {
  const obj = {
    spec: build.specializationId,
    asc: !!build.ascensionAllSpecs,
    party: (build.party || []).map((s) => ({
      c: s.creatureId, f: s.fusionId,
      a: s.artifact ? { t: s.artifact.typeId, tr: s.artifact.tier, e: s.artifact.extraUpgrade, ss: s.artifact.statSlots, ts: s.artifact.trickSlots, sp: s.artifact.spellSlotId } : null,
      at: s.artifactTraitId,
      pers: s.personality ?? null,
      gb: s.gemSlotBonus ?? 0,
      n: s.nether ? { e: s.nether.enabled, r: s.nether.rarity ?? 0, t: s.nether.traitIds ?? [null, null, null], s: s.nether.spellIds ?? [null, null, null], x: s.nether.extraGemSlots ?? 0 } : null,
      g: (s.gems || []).map((g) => [g.spellId, g.tier, g.propertyIds]),
    })),
    r: (build.relics || []).map((r) => [r.relicId, r.bearer, r.rank]),
    p: build.perkRanks, an: build.anointments, ca: build.cardTargets, gu: build.guildTargets,
  };
  return JSON.stringify(obj);
}

function slotFilled(s: PartySlot): boolean { return !!s.creatureId; }

function signatureCreatureIdForSpec(ctx: Ctx, specId: string | null | undefined): string | null {
  if (!specId) return null;
  return ctx.index.specById.get(specId)?.signatureCreatureId ?? null;
}

/** True when a signature creature already appears outside the given slot (primary or fusion). */
function signatureAlreadyInParty(
  ctx: Ctx,
  party: Pick<PartySlot, 'creatureId' | 'fusionId'>[],
  creatureId: string,
  exceptSlotIndex = -1,
): boolean {
  if (!ctx.signatureIds.has(creatureId)) return false;
  for (let i = 0; i < party.length; i += 1) {
    if (i === exceptSlotIndex) continue;
    const slot = party[i];
    if (!slot) continue;
    if (slot.creatureId === creatureId || slot.fusionId === creatureId) return true;
  }
  return false;
}

function hasDuplicateSignatureCreature(ctx: Ctx, party: Pick<PartySlot, 'creatureId' | 'fusionId'>[]): boolean {
  if (ctx.signatureIds.size === 0) return false;
  const seen = new Set<string>();
  for (const slot of party) {
    if (!slot) continue;
    for (const id of [slot.creatureId, slot.fusionId]) {
      if (!id || !ctx.signatureIds.has(id)) continue;
      if (seen.has(id)) return true;
      seen.add(id);
    }
  }
  return false;
}

function effectiveClass(slot: PartySlot, index: DataIndexes): string {
  const partner = slot.fusionId ? index.creatureById.get(slot.fusionId) : null;
  const primary = slot.creatureId ? index.creatureById.get(slot.creatureId) : null;
  return partner?.klass || primary?.klass || '';
}

function roleStat(slot: PartySlot, index: DataIndexes): 'intelligence' | 'attack' {
  const primary = slot.creatureId ? index.creatureById.get(slot.creatureId) : null;
  const partner = slot.fusionId ? index.creatureById.get(slot.fusionId) : null;
  const baseA = primary?.baseStats;
  const baseB = partner?.baseStats;
  const intel = ((baseA?.intelligence ?? 0) + (baseB?.intelligence ?? 0)) / (baseB ? 2 : 1);
  const attack = ((baseA?.attack ?? 0) + (baseB?.attack ?? 0)) / (baseB ? 2 : 1);
  return intel >= attack ? 'intelligence' : 'attack';
}

function rawDamageOf(m: SimMetrics): number {
  return Math.max(0, m.rawDamage ?? m.totalDamage);
}

function fusionPairKey(primaryId: string, partnerId: string): string {
  return `${primaryId}=>${partnerId}`;
}

/* -------------------------------------------------------------------------- */
/* Locks & gear policy helpers                                                */
/* -------------------------------------------------------------------------- */

function normalizeLocks(raw: Partial<OptimizerSlotLocks> | undefined): OptimizerSlotLocks {
  const out: OptimizerSlotLocks = {};
  for (const { key } of LOCK_ROWS) {
    const src = raw?.[key];
    if (Array.isArray(src)) {
      out[key] = Array.from({ length: MAX_PARTY }, (_, i) => src[i] === true);
    }
  }
  return out;
}

function lockAt(ctx: Ctx, key: keyof OptimizerSlotLocks, i: number): boolean {
  return ctx.req.locks[key]?.[i] === true;
}

function slotHasAnyLock(ctx: Ctx, i: number): boolean {
  return LOCK_ROWS.some((row) => lockAt(ctx, row.key, i));
}

function categoryLocked(ctx: Ctx, i: number, category: 'artifact' | 'gems' | 'traits' | 'relic'): boolean {
  if (ctx.req.gearPolicy === 'keep') return true;
  if (lockAt(ctx, 'gear', i)) return true;
  if (category === 'artifact') return lockAt(ctx, 'artifact', i);
  if (category === 'gems') return lockAt(ctx, 'gems', i);
  if (category === 'traits') return lockAt(ctx, 'traits', i);
  if (category === 'relic') return lockAt(ctx, 'relic', i);
  return false;
}

function canEditGear(ctx: Ctx, i: number, category: 'artifact' | 'gems' | 'traits' | 'relic', move: OptimizerMove): boolean {
  return moveEnabled(ctx, move) && ctx.req.gearPolicy !== 'keep' && !categoryLocked(ctx, i, category);
}

function canFreeEdit(ctx: Ctx, i: number, category: 'artifact' | 'gems' | 'traits' | 'relic', move: OptimizerMove): boolean {
  return canEditGear(ctx, i, category, move) && ctx.req.gearPolicy === 'free';
}

function slotCreatureLocked(ctx: Ctx, i: number): boolean {
  return lockAt(ctx, 'creature', i);
}

function slotFusionLocked(ctx: Ctx, i: number): boolean {
  return lockAt(ctx, 'fusion', i);
}

function relicSlotLocked(ctx: Ctx, i: number): boolean {
  return categoryLocked(ctx, i, 'relic');
}

/* -------------------------------------------------------------------------- */
/* Objective helpers                                                          */
/* -------------------------------------------------------------------------- */

function statusWeight(st: string): number {
  return STATUS_WEIGHT[st] ?? 4;
}

function statusesScore(list: readonly string[] | undefined, weights: Record<string, number>): number {
  if (!list) return 0;
  let s = 0;
  for (const st of list) s += weights[st] ?? (weights === ALLY_STATUS_WEIGHT ? 0 : statusWeight(st));
  return s;
}

const STATUS_WEIGHT: Record<string, number> = {
  burning: 60, poisoned: 35, bleeding: 18, weak: 12, vulnerable: 24, berserk: 8, scorned: 14,
  silenced: 12, frozen: 18, disarmed: 8, cursed: 6, blind: 6, confused: 12, sleeping: 9, snared: 9,
  stone: 8, invisible: 8, defensive: 10, agile: 10, arcane: 5, barrier: 12, blighted: 5,
  bomb: 12, feared: 8, inverted: 4, leeching: 8, mania: 4, mending: 12, proficient: 7, protected: 8,
  rebirth: 10, repelling: 8, savage: 8, shelled: 9, splashing: 8, taunting: 7, warded: 8, immune: 8,
};

const START_STATUS_WEIGHT: Record<string, number> = {
  burning: 120, poisoned: 70, bleeding: 25, weak: 25, vulnerable: 45, frozen: 30, berserk: 12,
  scorned: 20, silenced: 20, disarmed: 12, cursed: 10, blind: 10, confused: 20, sleeping: 15,
  snared: 15, stone: 14, taunting: 8, feared: 12, barrier: 25, mending: 18, protected: 12,
};

const ALLY_STATUS_WEIGHT: Record<string, number> = {
  burning: 0, poisoned: 0, bleeding: 0, weak: 0, vulnerable: 0, berserk: 6, scorned: 0,
  defensive: 8, agile: 8, barrier: 12, proficient: 6, protected: 8, mending: 12, savage: 8,
  shelled: 6, warded: 6, leeching: 6, arcane: 4, invisible: 6, rebirth: 8, repelling: 6,
};

const TAG_HEURISTIC: Record<string, number> = {
  dodge: 45, after_dodge: 25, confused: 22, chaos: 12, crit: 38, crit_chance_modifier: 32,
  barrier: 38, healing: 32, leeching: 26, mending: 22, minion: 42, summon_minion: 42,
  minion_modifier: 26, timeline: 22, timeline_move: 24, resurrection: 38, resurrect: 38,
  reflect: 38, redirect: 28, steal: 28, stats: 14, turn: 30, extra_turn: 38, extra_attack: 38,
  extra_cast: 32, prevent_action: 22, provoke: 8, defend: 6, cleanse: 12, copy: 12,
  grant: 10, status: 6, attack: 5, spell: 5, cast: 8, damage: 5,
};

function traitHeuristic(m: TraitModel): number {
  let s = 0;
  s += (m.dealtPct.attack + m.dealtPct.spell + m.dealtPct.indirect) * 130;
  for (const v of Object.values(m.statPct)) s += (v ?? 0) * 60;
  s += m.takenLessPct * 55;
  for (const v of Object.values(m.statusTakenLess ?? {})) s += (v ?? 0) * 30;
  s += (m.indirectTakenLessPct ?? 0) * 30;
  s += m.extraAttacks * 170;
  s += m.spellPotencyPct * 110;
  s += m.barrierPct * 24;
  s += (m.attackIntBlend ?? 0) * 90;
  for (const v of Object.values(m.spellClassPct ?? {})) s += (v ?? 0) * 95;
  s += (m.offClassSpellPct ?? 0) * 90;
  s += (m.artifactStatBoostPct ?? 0) * 70;
  if (m.personalityBonus) s += 5;
  s += (m.divineFormPct ?? 0) * 110;
  for (const ip of m.intPerGemClass ?? []) s += ip.pct * 240;
  s += (m.canaChance ?? 0) * 200;
  s += (m.extraAttacksPerFusionMatch ?? 0) * 220;
  if (m.conditionAllRace) s += 15;
  if (m.alwaysStrong) s += 420;
  s += statusesScore(m.attackAppliesStatuses, STATUS_WEIGHT);
  s += statusesScore(m.startEnemyStatuses, START_STATUS_WEIGHT);
  s += statusesScore(m.startAlliesStatuses, ALLY_STATUS_WEIGHT);
  for (const p of m.periodicEnemyStatuses ?? []) {
    s += (p.chance ?? 0) * (START_STATUS_WEIGHT[p.status] ?? STATUS_WEIGHT[p.status] ?? 4) * 0.9;
  }
  if (m.ashesToAshes) s += 120;
  if (m.smolder) s += 150;
  s += (m.livingFlamePct ?? 0) * 400;
  if (m.infiniteInferno) s += 100;
  if (m.stoke) s += 90;
  if (m.inFlames) s += 45;
  s += (m.snuffTurns ?? 0) * 12;
  if (m.burningPotencyPerEfreet) s += 110;
  if (m.pyre) s += 130;
  s += (m.burningDealtPct ?? 0) * 150;
  s += (m.spellBurningDealtPct ?? 0) * 100;
  s += (m.burningSecondTickChance ?? 0) * 120;
  s += (m.burningPotencyOnCastPct ?? 0) * 150;
  s += (m.burningPotencyOnAttackPct ?? 0) * 70;
  s += (m.enemyBurningTakenMorePct ?? 0) * 80;
  if (m.burningImmuneAllies) s += 40;
  if (m.inFlamesHeal) s += 25;
  for (const tag of effectTagsOf(m)) s += TAG_HEURISTIC[tag] ?? 0;
  if (m.teamWide) s = s * 1.25 + 25;
  if (isModeled(m)) s += 5;
  return Math.max(0, s);
}

function perkHeuristic(m: PerkModel): number {
  let s = 0;
  s += (m.dealtPct.attack + m.dealtPct.spell + m.dealtPct.indirect) * 120;
  for (const v of Object.values(m.statPct)) s += (v ?? 0) * 60;
  s += m.takenLessPct * 50;
  s += m.extraAttacks * 160;
  s += m.spellPotencyPct * 100;
  if (m.enemyAlwaysBurning) s += 140;
  if (m.alliesAlwaysBurning) s += 30;
  if (m.alliesHealedByBurning) s += 40;
  s += (m.hotStreakPct ?? 0) * 160;
  s += (m.burnOutPct ?? 0) * 110;
  s += (m.conflagrationPct ?? 0) * 70;
  s += (m.immolationPct ?? 0) * 60;
  if (m.kindleTheFlame) s += 45;
  s += statusesScore(m.attackAppliesStatuses, STATUS_WEIGHT);
  s += statusesScore(m.startEnemyStatuses, START_STATUS_WEIGHT);
  s += statusesScore(m.startAlliesStatuses, ALLY_STATUS_WEIGHT);
  for (const tag of effectTagsOf(m)) s += (TAG_HEURISTIC[tag] ?? 0) * 0.6;
  if (isModeled(m)) s += 3;
  return Math.max(0, s);
}

function spellHeuristic(m: SpellModel): number {
  if (!isModeled(m)) return 0;
  let s = 8;
  if (m.damage) {
    const tier = SPELL_TIERS.find((t) => t.key === m.damage!.tier.key);
    s += (tier?.potency ?? 1) * 100;
    if (m.damage.targets === 'all') s += 25;
    if (m.damage.targets === 'chain') s += 30;
    if (m.conditional) s += 10;
  }
  for (const st of m.applies) s += (STATUS_WEIGHT[st] ?? 4) * 0.6;
  if (m.razeTurns) s += 55;
  if (m.extendBurning != null) s += 35;
  if (m.boostBurningPotency != null) s += 35;
  if (m.conflagrationPct) s += 35;
  for (const tag of effectTagsOf(m)) s += (TAG_HEURISTIC[tag] ?? 0) * 0.5;
  return s;
}

function genericPassiveScore(model: { dealtPct: { attack: number; spell: number; indirect: number }; statPct: Partial<Record<string, number>>; takenLessPct: number; extraAttacks: number; spellPotencyPct: number; tags?: string[] }): number {
  let s = (model.dealtPct.attack + model.dealtPct.spell + model.dealtPct.indirect) * 120;
  for (const v of Object.values(model.statPct)) s += (v ?? 0) * 45;
  s += model.takenLessPct * 45;
  s += model.extraAttacks * 150;
  s += model.spellPotencyPct * 80;
  for (const tag of model.tags ?? []) s += (TAG_HEURISTIC[tag] ?? 0) * 0.5;
  return s;
}

function creatureHeuristic(c: Creature, index: DataIndexes): number {
  const s = c.baseStats;
  if (!s) return -1e9;
  const trait = index.traitById.get(c.traitId);
  const tm = trait ? analyzeTrait(trait) : null;
  const base = Math.max(s.intelligence, s.attack) * 1.0 + (s.health + s.defense + s.speed) * 0.35;
  const tscore = tm ? traitHeuristic(tm) * 1.25 : 0;
  return base + tscore;
}

function partnerHeuristic(c: Creature, index: DataIndexes): number {
  const s = c.baseStats;
  if (!s) return -1e9;
  const trait = index.traitById.get(c.traitId);
  const tm = trait ? analyzeTrait(trait) : null;
  const base = Math.max(s.intelligence, s.attack) * 0.75 + (s.health + s.defense + s.speed) * 0.26;
  const tscore = tm ? traitHeuristic(tm) * 1.55 : 0;
  return base + tscore;
}

function estimateAcquisitionCost(build: Build, data: AppData): number {
  let brimstone = 0;
  let piety = 0;
  let cardsCount = 0;
  for (const slot of build.party || []) {
    if (slot.artifact?.typeId) {
      const t = Math.max(1, Math.min(data.rules.artifactRules.maxTier, slot.artifact.tier || 1));
      brimstone += artifactCost(t, !!slot.artifact.extraUpgrade, data).total;
    }
  }
  for (const rp of build.relics || []) {
    if (rp.relicId) piety += relicCostTotal(rp.rank || 1, data).total;
  }
  for (const [cid, tierRaw] of Object.entries(build.cardTargets || {})) {
    const rawTier = Number(tierRaw);
    const tier = Number.isFinite(rawTier) ? Math.min(3, Math.max(0, Math.round(rawTier))) : 0;
    if (!tier) continue;
    const card = data.cards.find((c) => c.id === cid);
    const t = card?.tiers.find((x) => x.tier === tier);
    if (t) cardsCount += t.required;
  }
  return Math.round(brimstone + piety / 5 + cardsCount * 100);
}

/* -------------------------------------------------------------------------- */
/* Context setup                                                              */
/* -------------------------------------------------------------------------- */

function resolvePerkId(resolution: { data: AppData; index: DataIndexes }, raw: string): Perk | null {
  const key = normalizeKey(raw);
  return resolution.index.perkById.get(raw) ?? resolution.data.perks.find((p) => normalizeKey(p.name) === key) ?? null;
}

function resolveConstraintsAndLocks(req: OptimizerRequestInput, data: AppData, index: DataIndexes, ctx: Ctx): void {
  const ext = (req.constraints ?? {}) as Partial<OptimizerConstraintsExtended>;
  const merge = (legacy: string[] | undefined, extra: string[] | undefined): string[] => {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const raw of [...(legacy ?? []), ...(extra ?? [])]) {
      if (typeof raw !== 'string') continue;
      const key = normalizeKey(raw);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(raw.trim());
    }
    return out;
  };

  // Creatures
  for (const name of merge(req.requiredCreatureNames, ext.requiredCreatures)) {
    const c = index.creatureByName.get(normalizeKey(name));
    if (!c) addInfeasible(ctx, `Required creature not found: ${name}`);
    else if (!c.baseStats) addInfeasible(ctx, `Required creature has no wiki base stats and cannot be simulated: ${name}`);
    else {
      if (ctx.caps && !ctx.caps.allowExotics && isExoticCreature(c)) {
        addInfeasible(ctx, `Required creature ${c.name} is Exotic and excluded by the active stage/gear caps.`);
      }
      if (ctx.caps && ctx.caps.maxCreatureRd != null && creatureUnlockRd(c) > ctx.caps.maxCreatureRd) {
        addInfeasible(ctx, `Required creature ${c.name} unlocks after RD ${ctx.caps.maxCreatureRd} and is excluded by the active stage/gear caps.`);
      }
      if (!ctx.requiredCreatureIds.includes(c.id)) ctx.requiredCreatureIds.push(c.id);
    }
  }
  for (const name of merge(req.bannedCreatureNames, ext.bannedCreatures)) {
    const c = index.creatureByName.get(normalizeKey(name));
    if (c) ctx.bannedCreatureIds.add(c.id);
    else addNote(ctx, `Banned creature not found: ${name}`);
  }
  for (const id of ctx.requiredCreatureIds) {
    if (ctx.bannedCreatureIds.has(id)) {
      const c = index.creatureById.get(id);
      addInfeasible(ctx, `Required creature ${c?.name ?? id} is also banned.`);
    }
  }
  if (new Set(ctx.requiredCreatureIds).size > MAX_PARTY * 2) {
    addInfeasible(ctx, `Too many distinct required creatures (${new Set(ctx.requiredCreatureIds).size}); a party holds at most ${MAX_PARTY * 2} creatures including fusion partners.`);
  }

  // Traits
  for (const name of merge(req.requiredTraitNames, ext.requiredTraits)) {
    const t = data.traits.find((x) => normalizeKey(x.name) === normalizeKey(name));
    if (t) { if (!ctx.requiredTraitIds.includes(t.id)) ctx.requiredTraitIds.push(t.id); }
    else addInfeasible(ctx, `Required trait not found: ${name}`);
  }
  for (const name of merge(req.bannedTraitNames, ext.bannedTraits)) {
    const t = data.traits.find((x) => normalizeKey(x.name) === normalizeKey(name));
    if (t) ctx.bannedTraitIds.add(t.id);
    else addNote(ctx, `Banned trait not found: ${name}`);
  }
  for (const rid of ctx.requiredTraitIds) {
    if (ctx.bannedTraitIds.has(rid)) {
      const t = index.traitById.get(rid);
      addInfeasible(ctx, `Required trait ${t?.name ?? rid} is also banned.`);
    }
  }
  for (const rid of ctx.requiredCreatureIds) {
    const c = index.creatureById.get(rid);
    if (c?.traitId && ctx.bannedTraitIds.has(c.traitId)) {
      const trait = index.traitById.get(c.traitId);
      addInfeasible(ctx, `Required creature ${c.name} has banned innate trait ${trait?.name ?? c.traitId} and cannot satisfy both constraints.`);
    }
  }

  // Spells
  const resolveSpell = (raw: string): Spell | null => {
    const byId = index.spellById.get(raw);
    if (byId) return byId;
    const byName = index.spellByName?.get(normalizeKey(raw));
    if (byName) return byName;
    return data.spells.find((s) => normalizeKey(s.name) === normalizeKey(raw)) ?? null;
  };
  for (const raw of merge([], ext.requiredSpells)) {
    const sp = resolveSpell(raw);
    if (!sp) addInfeasible(ctx, `Required spell not found: ${raw}`);
    else if (!ctx.requiredSpellIds.includes(sp.id)) ctx.requiredSpellIds.push(sp.id);
  }
  for (const raw of merge([], ext.bannedSpells)) {
    const sp = resolveSpell(raw);
    if (sp) ctx.bannedSpellIds.add(sp.id);
    else addNote(ctx, `Banned spell not found: ${raw}`);
  }
  for (const sid of ctx.requiredSpellIds) {
    if (ctx.bannedSpellIds.has(sid)) {
      const sp = index.spellById.get(sid);
      addInfeasible(ctx, `Required spell ${sp?.name ?? sid} is also banned.`);
    }
  }

  // Artifact types
  const resolveArtifactType = (raw: string): ArtifactType | null => {
    const byId = index.artifactTypeById.get(raw);
    if (byId) return byId;
    const name = normalizeKey(raw);
    return data.rules.artifactTypes.find((t) => normalizeKey(t.name) === name || normalizeKey(t.id) === name) ?? null;
  };
  for (const raw of merge([], ext.requiredArtifactTypes)) {
    const t = resolveArtifactType(raw);
    if (!t) addInfeasible(ctx, `Required artifact type not found: ${raw}`);
    else if (!ctx.requiredArtifactTypes.includes(t.id)) ctx.requiredArtifactTypes.push(t.id);
  }
  for (const raw of merge([], ext.bannedArtifactTypes)) {
    const t = resolveArtifactType(raw);
    if (t) ctx.bannedArtifactTypes.add(t.id);
    else addNote(ctx, `Banned artifact type not found: ${raw}`);
  }
  for (const tid of ctx.requiredArtifactTypes) {
    if (ctx.bannedArtifactTypes.has(tid)) addInfeasible(ctx, `Required artifact type ${tid} is also banned.`);
  }
  if (ctx.requiredArtifactTypes.length > MAX_PARTY) addInfeasible(ctx, 'Too many required artifact types for a six-slot party.');

  // Relics
  const resolveRelic = (raw: string): Relic | null => {
    const byId = index.relicById.get(raw);
    if (byId) return byId;
    const name = normalizeKey(raw);
    return data.relics.find((r) => normalizeKey(r.name) === name) ?? null;
  };
  for (const raw of merge([], ext.requiredRelics)) {
    const r = resolveRelic(raw);
    if (!r) addInfeasible(ctx, `Required relic not found: ${raw}`);
    else if (!ctx.requiredRelicIds.includes(r.id)) ctx.requiredRelicIds.push(r.id);
  }
  for (const raw of merge([], ext.bannedRelics)) {
    const r = resolveRelic(raw);
    if (r) ctx.bannedRelicIds.add(r.id);
    else addNote(ctx, `Banned relic not found: ${raw}`);
  }
  for (const rid of ctx.requiredRelicIds) {
    if (ctx.bannedRelicIds.has(rid)) addInfeasible(ctx, 'A required relic is also banned.');
  }
  if (ctx.requiredRelicIds.length > MAX_PARTY) addInfeasible(ctx, 'Too many required relics for a six-slot party.');

  // Cards
  const resolveCard = (raw: string): CardSet | null => {
    const byId = index.cardById.get(raw);
    if (byId) return byId;
    return index.cardByName.get(normalizeKey(raw)) ?? data.cards.find((c) => normalizeKey(c.family) === normalizeKey(raw)) ?? null;
  };
  for (const raw of merge([], ext.requiredCards)) {
    const c = resolveCard(raw);
    if (!c) addInfeasible(ctx, `Required card set not found: ${raw}`);
    else if (!ctx.requiredCardIds.includes(c.id)) ctx.requiredCardIds.push(c.id);
  }
  for (const raw of merge([], ext.bannedCards)) {
    const c = resolveCard(raw);
    if (c) ctx.bannedCardIds.add(c.id);
    else addNote(ctx, `Banned card set not found: ${raw}`);
  }
  for (const cid of ctx.requiredCardIds) if (ctx.bannedCardIds.has(cid)) addInfeasible(ctx, 'A required card set is also banned.');

  // Guilds
  const resolveGuild = (raw: string): { id: string; name: string } | null => {
    const key = normalizeKey(raw);
    const g = data.reference.guilds.find((x) => x.id === raw || normalizeKey(x.name) === key || normalizeKey(x.id) === key);
    return g ? { id: g.id, name: g.name } : null;
  };
  for (const raw of merge([], ext.requiredGuilds)) {
    const g = resolveGuild(raw);
    if (!g) addInfeasible(ctx, `Required guild not found: ${raw}`);
    else if (!ctx.requiredGuildIds.includes(g.id)) ctx.requiredGuildIds.push(g.id);
  }
  for (const raw of merge([], ext.bannedGuilds)) {
    const g = resolveGuild(raw);
    if (g) ctx.bannedGuildIds.add(g.id);
    else addNote(ctx, `Banned guild not found: ${raw}`);
  }
  for (const gid of ctx.requiredGuildIds) if (ctx.bannedGuildIds.has(gid)) addInfeasible(ctx, 'A required guild is also banned.');
  if (ctx.requiredGuildIds.length > 0 && req.acquisition.hardMaxRd != null && req.acquisition.hardMaxRd < 415) {
    addInfeasible(ctx, 'Required guild targets are unavailable below RD 415 (hard max RD filter).');
  }
  if (ctx.requiredRelicIds.length > 0 && req.acquisition.hardMaxRd != null && req.acquisition.hardMaxRd < 65) {
    addInfeasible(ctx, 'Required relics are unavailable below RD 65 (hard max RD filter).');
  }

  // Perks & anointments
  for (const raw of merge([], ext.requiredPerks)) {
    const p = resolvePerkId({ data, index }, raw);
    if (!p) addInfeasible(ctx, `Required perk/anointment not found: ${raw}`);
    else if (!ctx.requiredPerkIds.includes(p.id)) ctx.requiredPerkIds.push(p.id);
  }
  for (const raw of merge([], ext.bannedPerks)) {
    const p = resolvePerkId({ data, index }, raw);
    if (p) ctx.bannedPerkIds.add(p.id);
    else addNote(ctx, `Banned perk/anointment not found: ${raw}`);
  }
  for (const pid of ctx.requiredPerkIds) {
    if (ctx.bannedPerkIds.has(pid)) addInfeasible(ctx, 'A required perk/anointment is also banned.');
    const p = index.perkById.get(pid);
    if (!p) { addInfeasible(ctx, `Required perk/anointment is missing from the index.`); continue; }
    const inSomeSpec = data.specs.some((s) => s.perkIds.includes(pid));
    if (!inSomeSpec && !p.anointmentEligible) addInfeasible(ctx, `Required perk ${p.name} belongs to no specialization and is not Anointment-eligible.`);
    if (req.acquisition.hardMaxRd != null && req.acquisition.hardMaxRd < 415 && !inSomeSpec) {
      addInfeasible(ctx, `Required Anointment ${p.name} is unavailable below RD 415 (hard max RD filter).`);
    }
  }

  // Archetypes
  for (const raw of merge([], ext.requiredArchetypes)) {
    const key = normalizeKey(raw).replace(/^theme:/, '');
    const id = isArchetypeId(key) ? key : (ARCHETYPE_IDS as readonly string[]).find((x) => normalizeKey(ARCHETYPE_BY_ID[x as ArchetypeId].label) === key || normalizeKey(x) === key);
    if (!id || !isArchetypeId(id)) addInfeasible(ctx, `Required archetype not found: ${raw}`);
    else if (!ctx.requiredArchetypeIds.includes(id)) ctx.requiredArchetypeIds.push(id);
  }
  for (const raw of merge([], ext.bannedArchetypes)) {
    const key = normalizeKey(raw).replace(/^theme:/, '');
    const id = isArchetypeId(key) ? key : (ARCHETYPE_IDS as readonly string[]).find((x) => normalizeKey(ARCHETYPE_BY_ID[x as ArchetypeId].label) === key || normalizeKey(x) === key);
    if (id && isArchetypeId(id)) ctx.bannedArchetypeIds.push(id);
    else addNote(ctx, `Banned archetype not found: ${raw}`);
  }
  for (const id of ctx.requiredArchetypeIds) {
    if (ctx.bannedArchetypeIds.includes(id)) addInfeasible(ctx, `Required archetype ${ARCHETYPE_BY_ID[id].label} is also banned.`);
  }
  for (const id of ctx.bannedArchetypeIds) {
    const ids = archetypeCreatureIds(data, index, id);
    let matched = 0;
    for (const cid of ids) {
      if (ctx.requiredCreatureIds.includes(cid)) {
        const c = index.creatureById.get(cid);
        addInfeasible(ctx, `Required creature ${c?.name ?? cid} matches banned archetype ${ARCHETYPE_BY_ID[id].label}.`);
      }
      if (!ctx.bannedCreatureIds.has(cid)) { ctx.bannedCreatureIds.add(cid); matched += 1; }
    }
    if (matched === 0) addNote(ctx, `Banned archetype ${ARCHETYPE_BY_ID[id].label} matched no statted creatures.`);
  }
  // Stage/gear caps vs required pieces.
  if (ctx.caps) {
    const c = ctx.caps;
    if (c.maxRelicRank <= 0 && ctx.requiredRelicIds.length > 0) {
      addInfeasible(ctx, 'Required relics are excluded by the active stage/gear caps (no Relics allowed).');
    }
    if (!c.allowGuilds && ctx.requiredGuildIds.length > 0) {
      addInfeasible(ctx, 'Required guild targets are excluded by the active stage/gear caps (no Guilds allowed).');
    }
    if (c.maxCardTier <= 0 && ctx.requiredCardIds.length > 0) {
      addInfeasible(ctx, 'Required card sets are excluded by the active stage/gear caps (no card targets allowed).');
    }
    for (const pid of ctx.requiredPerkIds) {
      const p = index.perkById.get(pid);
      if (!p) continue;
      const inSomeSpec = data.specs.some((s) => s.perkIds.includes(pid));
      if (!c.allowAscension && p.ascension) {
        addInfeasible(ctx, `Required perk ${p.name} is an Ascension perk and is excluded by the active stage/gear caps.`);
      }
      if (!c.allowAnointments && !inSomeSpec && p.anointmentEligible) {
        addInfeasible(ctx, `Required perk ${p.name} is Anointment-only and is excluded by the active stage/gear caps.`);
      }
    }
  }
  // Cost cap
  const maxCost = ext.maxAcquisitionCost ?? req.acquisition.maxCost ?? null;
  if (maxCost != null) {
    const n = Number(maxCost);
    if (Number.isFinite(n) && n >= 0) ctx.maxCost = Math.round(n);
  }
  // Specialization scope
  if (req.specMode === 'choose' && Array.isArray(req.allowedSpecIds)) {
    if (req.allowedSpecIds.length === 0) addInfeasible(ctx, 'No specializations are allowed by the specialization scope.');
  }
  // Locks vs source build
  const src = ctx.sourceBuild;
  for (let i = 0; i < MAX_PARTY; i += 1) {
    const lockC = lockAt(ctx, 'creature', i);
    const lockF = lockAt(ctx, 'fusion', i);
    if (lockC) {
      const id = src.party[i]?.creatureId ?? null;
      if (id && ctx.bannedCreatureIds.has(id)) {
        const c = index.creatureById.get(id);
        addInfeasible(ctx, `Slot ${i + 1} is locked to banned creature ${c?.name ?? id}.`);
      }
      if (id && !index.creatureById.has(id)) addInfeasible(ctx, `Slot ${i + 1} is locked to unknown creature ${id}.`);
      if (ctx.requiredArchetypeIds.length > 0 && id) {
        for (const aid of ctx.requiredArchetypeIds) {
          const c = index.creatureById.get(id);
          // required archetype can still be satisfied by other slots; no hard conflict here
          void c; void aid;
        }
      }
    }
    if (lockF) {
      const fid = src.party[i]?.fusionId ?? null;
      if (fid && ctx.bannedCreatureIds.has(fid)) {
        const c = index.creatureById.get(fid);
        addInfeasible(ctx, `Slot ${i + 1} fusion is locked to banned creature ${c?.name ?? fid}.`);
      }
      if (fid && src.party[i]?.creatureId && fid === src.party[i]?.creatureId) {
        addInfeasible(ctx, `Slot ${i + 1} fusion is locked to a self-fusion (${fid}).`);
      }
      if (fid && ctx.bannedTraitIds.size > 0) {
        const c = index.creatureById.get(fid);
        if (c?.traitId && ctx.bannedTraitIds.has(c.traitId)) {
          addInfeasible(ctx, `Slot ${i + 1} fusion is locked to a creature with a banned innate trait.`);
        }
      }
    }
  }
}

function gemPropScore(prop: GemProp): number {
  const m = analyzeGemProp(prop);
  let s = 0;
  if (m.damagePctPerTier) s += m.damagePctPerTier * 1000;
  if (m.defensePenPerTier) s += m.defensePenPerTier * 1000;
  if (m.extraTarget) s += 250;
  for (const tag of effectTagsOf(m)) s += TAG_HEURISTIC[tag] ?? 0;
  s += (m.rules?.length ?? 0) * 3;
  return s;
}

function buildGearPools(ctx: Ctx): void {
  ctx.artifactTypes = dataArtifactTypes(ctx);
  ctx.statMods = ctx.data.artifactMods.filter((m) => {
    if (m.category !== 'stat') return false;
    const model = analyzeArtifactMod(m);
    return isModeled(model) && isModelSimulationSafe(model, ctx.data, ctx.index);
  });
  ctx.trickMods = ctx.data.artifactMods.filter((m) => {
    if (m.category !== 'trick') return false;
    const model = analyzeArtifactMod(m);
    return isModeled(model) && isModelSimulationSafe(model, ctx.data, ctx.index);
  });
  ctx.gemProps = ctx.data.gemProps.filter((p) => {
    const m = analyzeGemProp(p);
    return isModeled(m) && !m.classSwap && isModelSimulationSafe(m, ctx.data, ctx.index);
  }).sort((a, b) => gemPropScore(b) - gemPropScore(a) || a.name.localeCompare(b.name));
}

function dataArtifactTypes(ctx: Ctx): ArtifactType[] {
  const out: ArtifactType[] = [];
  for (const t of ctx.data.rules.artifactTypes) {
    const fromIndex = ctx.index.artifactTypeById.get(t.id);
    if (fromIndex) out.push(fromIndex);
  }
  return out;
}

function buildContext(
  reqInput: OptimizerRequestInput,
  data: AppData,
  index: DataIndexes,
  startTime: number,
  progress: Ctx['progress'],
  variantInput?: OptimizerVariantId | VariantConfig | null,
): Ctx {
  const variant = resolveVariant(variantInput);
  const goals = normalizeGoals(reqInput.goals);
  const fusionPolicyRaw = reqInput.fusionPolicy;
  const fusionPolicy: FusionPolicy = fusionPolicyRaw === 'any' || fusionPolicyRaw === 'prefer'
    || fusionPolicyRaw === 'require-all' || fusionPolicyRaw === 'preserve-existing'
    ? fusionPolicyRaw
    : DEFAULT_FUSION_POLICY;
  const gearPolicy: GearPolicy = reqInput.gearPolicy === 'upgrade' || reqInput.gearPolicy === 'keep' ? reqInput.gearPolicy : 'free';
  const partnerPoolScope: PartnerPoolScope = reqInput.partnerPoolScope === 'any' || reqInput.partnerPoolScope === 'current' ? reqInput.partnerPoolScope : 'same';
  const locks = normalizeLocks(reqInput.locks);
  const constraints: OptimizerConstraintsExtended = { ...EMPTY_OPTIMIZER_CONSTRAINTS, ...(reqInput.constraints ?? {}) };
  const stageId: StagePresetId | null = isStagePresetId(reqInput.stageId) ? reqInput.stageId : null;
  const caps = resolveOptimizerGearCaps(
    { gearCaps: reqInput.gearCaps, stageCaps: reqInput.stageCaps, stageId },
    reqInput.sim,
    data,
  );
  const req: OptimizerFullRequest = {
    ...reqInput,
    goals,
    acquisition: { hardMaxRd: reqInput.acquisition.hardMaxRd, softCost: !!reqInput.acquisition.softCost, maxCost: reqInput.acquisition.maxCost ?? null },
    constraints,
    gearPolicy,
    partnerPoolScope,
    locks,
    fusionPolicy,
    gearCaps: caps,
    stageId,
  };

  const gear: Gear = req.sim.gearMode === 'max'
    ? { ...SIM_CONSTANTS.maxGear }
    : { ...SIM_CONSTANTS.benchmarkGear };
  const snapshotSim = JSON.parse(JSON.stringify(req.sim)) as SimOptions;
  const resolvedSnapshot = resolveSimScenario(snapshotSim, data, index);
  const dummyOptions = buildDummyBenchmarkOptions(snapshotSim);
  const enemyDefinition = selectEnemyAttackBenchmark(data, index);
  const enemyOptions = buildEnemyBenchmarkOptions(snapshotSim, enemyDefinition);
  const scoringGoals = { ...goals } as GoalWeights & { control: number };

  const ctx: Ctx = {
    req, data, index, variant, gear,
    sourceBuild: deepClone(req.build),
    snapshotScenarioName: resolvedSnapshot.name,
    dummyOptions,
    enemyOptions,
    dummyOptionsLight: withLightweightOptions(dummyOptions),
    enemyOptionsLight: withLightweightOptions(enemyOptions),
    enemyDefinition,
    baseline: null,
    cache: new Map(),
    partialCache: new Map(),
    archive: [],
    judged: 0,
    screenSkips: 0,
    startTime,
    guardDeadline: startTime + INTERNAL_SAFETY_GUARD_MS,
    guardTripped: false,
    fusionPolicy,
    existingFusionPairCounts: new Map(),
    existingFusionPairs: [],
    shortlist: [],
    widePrimaryPool: [],
    partnerShortlist: [],
    widePartnerPool: [],
    wideRound: 0,
    gearFullWindows: true,
    gearNarrowCap: 3,
    partnerCategoryLists: new Map(),
    poolIds: new Set(),
    poolLabel: 'All creatures',
    poolSize: 0,
    poolEligible: 0,
    signatureIds: new Set(signatureCreatureIds(data)),
    skippedNoStats: 0,
    allCreatureCount: 0,
    traitPool: [],
    traitScore: new Map(),
    topSpellsByClass: new Map(),
    topSpellsAll: [],
    topPerks: [],
    topCards: [],
    relicsByStat: new Map(),
    allRelics: [],
    artifactTypes: [],
    statMods: [],
    trickMods: [],
    gemProps: [],
    notes: [],
    warnings: [],
    hardInfeasibleReasons: [],
    requiredCreatureIds: [],
    bannedCreatureIds: new Set(),
    requiredTraitIds: [],
    bannedTraitIds: new Set(),
    requiredSpellIds: [],
    bannedSpellIds: new Set(),
    requiredArtifactTypes: [],
    bannedArtifactTypes: new Set(),
    requiredRelicIds: [],
    bannedRelicIds: new Set(),
    requiredCardIds: [],
    bannedCardIds: new Set(),
    requiredGuildIds: [],
    bannedGuildIds: new Set(),
    requiredPerkIds: [],
    bannedPerkIds: new Set(),
    requiredArchetypeIds: [],
    bannedArchetypeIds: [],
    maxCost: null,
    caps,
    stageId,
    progress,
  };
  if (caps) {
    const capNote = capsNote(ctx);
    if (capNote) addNote(ctx, capNote);
  }
  void scoringGoals;
  normalizeParty(ctx.sourceBuild);
  normalizeParty(req.build);
  if (fusionPolicyRaw && fusionPolicyRaw !== fusionPolicy) {
    addNote(ctx, `Unknown fusion policy "${String(fusionPolicyRaw)}"; using default "${DEFAULT_FUSION_POLICY}".`);
  }
  resolveConstraintsAndLocks(reqInput, data, index, ctx);

  const src = ctx.sourceBuild;
  // Existing non-null fusion pairs captured from the original build.
  for (const slot of src.party) {
    if (!slot.creatureId || !slot.fusionId) continue;
    if (slot.creatureId === slot.fusionId) continue;
    if (ctx.bannedCreatureIds.has(slot.fusionId)) continue;
    const partner = index.creatureById.get(slot.fusionId);
    if (!partner) continue;
    if (partner.traitId && ctx.bannedTraitIds.has(partner.traitId)) continue;
    ctx.existingFusionPairs.push({ primaryId: slot.creatureId, partnerId: slot.fusionId });
    const key = fusionPairKey(slot.creatureId, slot.fusionId);
    ctx.existingFusionPairCounts.set(key, (ctx.existingFusionPairCounts.get(key) ?? 0) + 1);
  }

  ctx.allRelics = [...data.relics].sort((a, b) => a.name.localeCompare(b.name));
  for (const r of ctx.allRelics) {
    const key = r.statBonus || '';
    if (!ctx.relicsByStat.has(key)) ctx.relicsByStat.set(key, []);
    ctx.relicsByStat.get(key)!.push(r);
  }
  buildGearPools(ctx);

  // Spells ranked per class and overall (modeled only; banned excluded; required force-included).
  const allSpells: { spell: Spell; score: number; castable: boolean }[] = [];
  for (const s of data.spells) {
    const m = analyzeSpell(s);
    const safe = isModelSimulationSafe(m, data, index);
    const score = safe ? spellHeuristic(m) : 0;
    const castable = isModeled(m) && safe && (
      m.damage != null || m.razeTurns != null || m.extendBurning != null || m.boostBurningPotency != null
      || m.applies.length > 0 || (m.rules?.length ?? 0) > 0
    );
    allSpells.push({ spell: s, score, castable: castable && !ctx.bannedSpellIds.has(s.id) });
  }
  const classes = ['Chaos', 'Death', 'Life', 'Nature', 'Sorcery'];
  const pushRequiredSpells = (list: Spell[]) => {
    for (const sid of ctx.requiredSpellIds) {
      const sp = index.spellById.get(sid);
      if (sp && !list.some((x) => x.id === sp.id)) list.unshift(sp);
    }
  };
  for (const klass of classes) {
    const list = allSpells.filter((x) => x.spell.klass === klass && x.castable && x.score > 0)
      .sort((a, b) => b.score - a.score || a.spell.name.localeCompare(b.spell.name))
      .slice(0, SPELL_POOL_PER_CLASS)
      .map((x) => x.spell);
    pushRequiredSpells(list);
    ctx.topSpellsByClass.set(klass, list);
  }
  const allTop = allSpells.filter((x) => x.castable && x.score > 0)
    .sort((a, b) => b.score - a.score || a.spell.name.localeCompare(b.spell.name))
    .slice(0, 12)
    .map((x) => x.spell);
  pushRequiredSpells(allTop);
  ctx.topSpellsAll = allTop;

  // Perks (eligible Anointments) ranked; modeled only unless required.
  const perkList: { perk: Perk; score: number }[] = [];
  for (const p of data.perks) {
    if (!p.anointmentEligible || p.ascension) continue;
    if (ctx.bannedPerkIds.has(p.id)) continue;
    const required = ctx.requiredPerkIds.includes(p.id);
    const m = analyzePerk(p, Math.max(1, p.ranks || 1));
    const safe = isModelSimulationSafe(m, data, index);
    if ((!isModeled(m) || !safe) && !required) continue;
    const score = perkHeuristic(m) + (required ? 10000 : 0);
    if (score > 0) perkList.push({ perk: p, score });
  }
  for (const rid of ctx.requiredPerkIds) {
    const p = index.perkById.get(rid);
    if (p && p.anointmentEligible && !p.ascension && !ctx.bannedPerkIds.has(rid) && !perkList.some((x) => x.perk.id === rid)) {
      perkList.push({ perk: p, score: 10000 });
    }
  }
  ctx.topPerks = perkList.sort((a, b) => b.score - a.score || a.perk.name.localeCompare(b.perk.name))
    .slice(0, PERK_POOL).map((x) => x.perk);

  // Cards ranked by parsed modeled effects across tiers 1-3; modeled only unless required.
  const cardList: { card: CardSet; score: number }[] = [];
  for (const card of data.cards) {
    if (ctx.bannedCardIds.has(card.id)) continue;
    const required = ctx.requiredCardIds.includes(card.id);
    let score = 0;
    let anyModeled = false;
    let safe = true;
    for (const t of card.tiers) {
      const res = analyzeGenericText(`${card.family} T${t.tier}`, t.text);
      if (!isModelSimulationSafe((res as { ir?: unknown }).ir as { ir?: { clauses?: { actions?: { type?: string; traitId?: string; traitName?: string; copy?: boolean }[] }[] } }, data, index)) {
        safe = false;
        break;
      }
      if (isModeled(res as unknown as { modeled: boolean; tier?: string }) || res.modeled) {
        if (res.modeled) anyModeled = true;
        score += genericPassiveScore(res.passive);
      }
    }
    if (required) score += 10000;
    if (((anyModeled && score > 0 && safe) || required)) cardList.push({ card, score });
  }
  ctx.topCards = cardList.sort((a, b) => b.score - a.score || a.card.family.localeCompare(b.card.family)).slice(0, CARD_POOL);

  // Candidate creature pool resolved through the shared candidatePools module.
  const poolMode = req.candidateMode as PoolCandidateMode;
  const effectiveHardMaxRd = caps && caps.maxCreatureRd != null
    ? (req.acquisition.hardMaxRd == null
      ? caps.maxCreatureRd
      : Math.min(req.acquisition.hardMaxRd, caps.maxCreatureRd))
    : req.acquisition.hardMaxRd;
  const pool = resolveCandidatePool({
    data,
    index,
    build: req.build,
    mode: poolMode,
    customIds: req.customPoolIds,
    hardMaxRd: effectiveHardMaxRd,
    bannedCreatureIds: ctx.bannedCreatureIds,
    requiredCreatureIds: ctx.requiredCreatureIds,
  });
  ctx.allCreatureCount = pool.totalCount;
  ctx.poolLabel = pool.poolLabel;
  let poolCreatures = [...pool.creatures];
  if (caps) poolCreatures = poolCreatures.filter((c) => creatureAllowedByCaps(ctx, c));
  ctx.poolSize = poolCreatures.length;
  ctx.poolEligible = caps ? poolCreatures.length : pool.eligibleCount;
  ctx.skippedNoStats = pool.skippedNoStats;

  // Required archetypes: ensure matching candidates enter the pool.
  if (ctx.requiredArchetypeIds.length > 0) {
    const included = new Set(poolCreatures.map((c) => c.id));
    for (const aid of ctx.requiredArchetypeIds) {
      const matches = data.creatures
        .filter((c) => c.baseStats && !ctx.bannedCreatureIds.has(c.id) && creatureAllowedByCaps(ctx, c) && creatureMatchesArchetype(c, aid, index))
        .sort((a, b) => creatureHeuristic(b, index) - creatureHeuristic(a, index) || a.name.localeCompare(b.name));
      if (matches.length === 0) {
        addInfeasible(ctx, `Required archetype ${ARCHETYPE_BY_ID[aid].label} has no eligible statted creature in the current data/pool filters.`);
      }
      for (const c of matches.slice(0, 3)) {
        if (!included.has(c.id)) { included.add(c.id); poolCreatures.push(c); }
      }
    }
  }
  if (candidateModeIncludesCustom(req.candidateMode) && (!req.customPoolIds || req.customPoolIds.length === 0) && ctx.requiredCreatureIds.length === 0) {
    addNote(ctx, 'Custom pool has no creature IDs; only required creatures can be used.');
  }
  ctx.poolIds = new Set(poolCreatures.map((c) => c.id));
  ctx.poolSize = poolCreatures.length;

  const mode = req.candidateMode;
  const isAll = candidateModeIsAll(mode);
  const isBuild = candidateModeIsBuild(mode);
  const poolLen = poolCreatures.length;
  const shortlistLimit = isAll
    ? CANDIDATE_SHORTLIST_ALL
    : isBuild
      ? Math.max(poolLen, 16)
      : poolLen <= 32
        ? poolLen
        : CANDIDATE_SHORTLIST_POOL_MAX;

  const scored = poolCreatures.map((c) => ({ c, s: creatureHeuristic(c, index) }))
    .sort((a, b) => b.s - a.s || a.c.name.localeCompare(b.c.name));
  const short: Creature[] = [];
  const addShort = (c: Creature, allowOverflow = false) => {
    if (creatureHasBannedInnateTrait(ctx, c)) return false;
    if (ctx.bannedCreatureIds.has(c.id)) return false;
    if (!allowOverflow && short.length >= shortlistLimit) return false;
    if (short.some((x) => x.id === c.id)) return false;
    short.push(c);
    return true;
  };
  for (const id of ctx.requiredCreatureIds) {
    const c = index.creatureById.get(id);
    if (c && ctx.poolIds.has(c.id) && !ctx.bannedCreatureIds.has(c.id)) addShort(c, true);
  }
  for (const aid of ctx.requiredArchetypeIds) {
    for (const { c } of scored) {
      if (short.length >= shortlistLimit + 3) break;
      if (creatureMatchesArchetype(c, aid, index)) addShort(c, short.length < shortlistLimit ? false : true);
      if (short.filter((x) => creatureMatchesArchetype(x, aid, index)).length >= 2) break;
    }
  }
  const poolSelection = parseCandidatePoolMode(req.candidateMode);
  if (pool.theme === 'burning' || poolSelection.modes.includes('theme:burning')) {
    for (const { c } of scored) {
      if (/efreet/i.test(c.family) || /efreet/i.test(c.name)) addShort(c, true);
    }
  }
  for (const { c } of scored) {
    if (short.length >= shortlistLimit) break;
    addShort(c);
  }
  ctx.shortlist = short;

  // Partner pool scope: Same as pool (default), Any creature, Current only.
  const buildUsedIds = new Set<string>();
  for (const slot of src.party) {
    if (slot.creatureId) buildUsedIds.add(slot.creatureId);
    if (slot.fusionId) buildUsedIds.add(slot.fusionId);
  }
  for (const id of ctx.requiredCreatureIds) buildUsedIds.add(id);
  let partnerSource: Creature[];
  if (req.partnerPoolScope === 'any') {
    partnerSource = data.creatures.filter((c) => !!c.baseStats);
  } else if (req.partnerPoolScope === 'current') {
    partnerSource = [...buildUsedIds]
      .map((id) => index.creatureById.get(id))
      .filter((c): c is Creature => !!c && !!c.baseStats);
  } else {
    partnerSource = poolCreatures;
  }
  if (caps) partnerSource = partnerSource.filter((c) => creatureAllowedByCaps(ctx, c));
  const isNarrow = (req.partnerPoolScope === 'same' && (isAll || isBuild || poolLen <= 32));
  const partnerLimit = req.partnerPoolScope === 'any'
    ? PARTNER_SHORTLIST_ALL
    : req.partnerPoolScope === 'current'
      ? Math.max(partnerSource.length, 1)
      : isNarrow
        ? (isAll ? PARTNER_SHORTLIST_ALL : Math.max(partnerSource.length, 16))
        : partnerSource.length <= 32 ? partnerSource.length : PARTNER_SHORTLIST_POOL_MAX;

  const partnerAnalyzed = partnerSource.map((c) => {
    const tr = c.traitId ? index.traitById.get(c.traitId) : null;
    const tm = tr ? analyzeTrait(tr) : null;
    return { c, s: partnerHeuristic(c, index), tm };
  });
  const partnerRanked = [...partnerAnalyzed].sort((a, b) => b.s - a.s || a.c.name.localeCompare(b.c.name));
  const partners: Creature[] = [];
  const addPartner = (c: Creature) => {
    if (!c) return;
    if (ctx.bannedCreatureIds.has(c.id) || creatureHasBannedInnateTrait(ctx, c)) return;
    if (partners.some((x) => x.id === c.id)) return;
    partners.push(c);
  };
  for (const id of ctx.requiredCreatureIds) {
    const c = index.creatureById.get(id);
    if (c && (req.partnerPoolScope !== 'same' || ctx.poolIds.has(c.id)) && !ctx.bannedCreatureIds.has(c.id)) addPartner(c);
  }
  for (const slot of src.party) {
    if (!slot.fusionId) continue;
    const c = index.creatureById.get(slot.fusionId);
    if (c) addPartner(c);
  }
  const protectedPartnerCount = partners.length;
  const partnerCapacity = Math.max(partnerLimit, protectedPartnerCount);
  const legalAnalyzed = partnerAnalyzed.filter((x) => !ctx.bannedCreatureIds.has(x.c.id) && !creatureHasBannedInnateTrait(ctx, x.c));
  const categoryDefs: { id: string; score: (x: typeof partnerAnalyzed[number]) => number }[] = [
    { id: 'trait', score: (x) => (x.tm ? traitHeuristic(x.tm) : 0) },
    { id: 'teamwide', score: (x) => (x.tm?.teamWide ? traitHeuristic(x.tm) + 120 : 0) },
    { id: 'cana', score: (x) => (x.tm ? (x.tm.canaChance ?? 0) * 1000 + (x.tm.extraAttacksPerFusionMatch ?? 0) * 500 : 0) },
    { id: 'extra-attacks', score: (x) => (x.tm ? (x.tm.extraAttacks ?? 0) * 900 + (x.tm.extraAttacksPerFusionMatch ?? 0) * 1100 : 0) },
    {
      id: 'offense',
      score: (x) => {
        const tm = x.tm;
        if (!tm) return 0;
        return (tm.dealtPct.attack + tm.dealtPct.spell + tm.dealtPct.indirect) * 600
          + tm.spellPotencyPct * 500 + (tm.attackIntBlend ?? 0) * 400 + tm.extraAttacks * 250;
      },
    },
    {
      id: 'defense',
      score: (x) => {
        const tm = x.tm;
        if (!tm) return 0;
        const statusLess = Object.values(tm.statusTakenLess ?? {}).reduce((n, v) => n + (v ?? 0), 0);
        return tm.takenLessPct * 1200 + tm.barrierPct * 450 + tm.indirectTakenLessPct * 500 + statusLess * 100;
      },
    },
    {
      id: 'utility',
      score: (x) => {
        const tm = x.tm;
        if (!tm) return 0;
        return tm.startAlliesStatuses.length * 160
          + tm.startEnemyStatuses.length * 130
          + tm.periodicEnemyStatuses.length * 100
          + tm.attackAppliesStatuses.length * 80
          + Object.keys(tm.statPct ?? {}).length * 60
          + (tm.teamWide ? 50 : 0);
      },
    },
  ];
  const categoryReps: Creature[] = [];
  for (const def of categoryDefs) {
    const picks = legalAnalyzed
      .map((x) => ({ c: x.c, score: def.score(x) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || a.c.name.localeCompare(b.c.name))
      .slice(0, 2)
      .map((x) => x.c);
    ctx.partnerCategoryLists.set(def.id, picks);
    for (const c of picks) if (!categoryReps.some((x) => x.id === c.id)) categoryReps.push(c);
  }
  for (const { c } of partnerRanked) {
    if (partners.length >= partnerCapacity) break;
    addPartner(c);
  }
  let replaceIdx = partners.length - 1;
  for (const c of categoryReps) {
    if (partners.some((x) => x.id === c.id)) continue;
    if (partners.length < partnerCapacity) addPartner(c);
    else if (replaceIdx >= protectedPartnerCount) {
      while (replaceIdx >= protectedPartnerCount && partners[replaceIdx] && categoryReps.some((rep) => rep.id === partners[replaceIdx].id)) replaceIdx -= 1;
      if (replaceIdx >= protectedPartnerCount) {
        partners[replaceIdx] = c;
        replaceIdx -= 1;
      }
    }
  }
  ctx.partnerShortlist = partners;

  // Effective widened pools for staged challenger rounds. Metadata shortlists stay untouched
  // (notes/shortlistSize keep reporting the initial shortlist), while challenger sweeps can reach
  // strong options outside the initial heuristic shortlist.
  const widePrimaries: Creature[] = [...short];
  const widePrimarySeen = new Set(widePrimaries.map((c) => c.id));
  for (const { c } of scored) {
    if (widePrimaries.length >= WIDE_PRIMARY_POOL_MAX) break;
    if (widePrimarySeen.has(c.id)) continue;
    if (ctx.bannedCreatureIds.has(c.id) || creatureHasBannedInnateTrait(ctx, c)) continue;
    widePrimarySeen.add(c.id);
    widePrimaries.push(c);
  }
  ctx.widePrimaryPool = widePrimaries;

  const widePartners: Creature[] = [...partners];
  const widePartnerSeen = new Set(widePartners.map((c) => c.id));
  for (const { c } of partnerRanked) {
    if (widePartners.length >= WIDE_PARTNER_POOL_MAX) break;
    if (widePartnerSeen.has(c.id)) continue;
    if (ctx.bannedCreatureIds.has(c.id) || creatureHasBannedInnateTrait(ctx, c)) continue;
    widePartnerSeen.add(c.id);
    widePartners.push(c);
  }
  ctx.widePartnerPool = widePartners;

  // Trait pool: modeled traits only unless required; theme pools scope traits; required force-added.
  const traitCandidates: Trait[] = [];
  for (const t of data.traits) {
    if (ctx.bannedTraitIds.has(t.id)) continue;
    if (!poolTraitAllowed(t, { mode: poolMode, poolCreatureIds: ctx.poolIds, requiredTraitIds: ctx.requiredTraitIds })) continue;
    const m = analyzeTrait(t);
    const safe = isTraitSimulationSafe(t, data, index);
    const required = ctx.requiredTraitIds.includes(t.id);
    if ((!isModeled(m) || !safe) && !required) continue;
    const score = traitHeuristic(m) + (required ? 10000 : 0);
    if (score <= 0 && !required) continue;
    ctx.traitScore.set(t.id, score);
    traitCandidates.push(t);
  }
  for (const rid of ctx.requiredTraitIds) {
    if (ctx.bannedTraitIds.has(rid)) continue;
    let t = traitCandidates.find((x) => x.id === rid);
    if (!t) {
      t = index.traitById.get(rid);
      if (t) traitCandidates.push(t);
    }
    if (t) ctx.traitScore.set(t.id, 10000);
  }
  ctx.traitPool = traitCandidates
    .sort((a, b) => (ctx.traitScore.get(b.id) ?? 0) - (ctx.traitScore.get(a.id) ?? 0) || a.name.localeCompare(b.name))
    .slice(0, Math.max(TRAIT_POOL, ctx.requiredTraitIds.length));

  return ctx;
}

function creatureHasBannedInnateTrait(ctx: Ctx, c: Creature | null | undefined): boolean {
  if (!c || !c.traitId) return false;
  return ctx.bannedTraitIds.has(c.traitId);
}

function creatureIdHasBannedInnateTrait(ctx: Ctx, id: string | null | undefined): boolean {
  if (!id) return false;
  return creatureHasBannedInnateTrait(ctx, ctx.index.creatureById.get(id));
}

function cleanFusionId(ctx: Ctx, fusionId: string | null | undefined, primaryId: string | null, slotIndex?: number): string | null {
  if (!fusionId || !primaryId) return null;
  if (fusionId === primaryId) return null;
  if (!ctx.index.creatureById.has(fusionId)) return null;
  if (ctx.bannedCreatureIds.has(fusionId)) return null;
  if (creatureIdHasBannedInnateTrait(ctx, fusionId)) return null;
  if (slotIndex != null && slotFusionLocked(ctx, slotIndex)) return fusionId;
  return fusionId;
}

/* -------------------------------------------------------------------------- */
/* Fusion stats & record comparison                                           */
/* -------------------------------------------------------------------------- */

interface FusionStats {
  filledCount: number;
  fusedCount: number;
  preservedExistingPairs: number;
  policySatisfied: boolean;
}

function fusionStats(ctx: Ctx, build: Build): FusionStats {
  const pairCounts = new Map<string, number>();
  let filledCount = 0;
  let fusedCount = 0;
  for (const slot of build.party || []) {
    if (!slot.creatureId) continue;
    filledCount += 1;
    if (slot.fusionId) {
      fusedCount += 1;
      const key = fusionPairKey(slot.creatureId, slot.fusionId);
      pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);
    }
  }
  let preservedExistingPairs = 0;
  for (const [key, need] of ctx.existingFusionPairCounts) {
    preservedExistingPairs += Math.min(need, pairCounts.get(key) ?? 0);
  }
  let policySatisfied = true;
  if (ctx.fusionPolicy === 'require-all') {
    policySatisfied = filledCount === 0 || fusedCount === filledCount;
  } else if (ctx.fusionPolicy === 'preserve-existing') {
    for (const [key, need] of ctx.existingFusionPairCounts) {
      if ((pairCounts.get(key) ?? 0) < need) { policySatisfied = false; break; }
    }
  }
  return { filledCount, fusedCount, preservedExistingPairs, policySatisfied };
}

function policyBonusFor(ctx: Ctx, stats: FusionStats): number {
  const c = FUSION_POLICY_COEFFICIENTS;
  if (ctx.fusionPolicy === 'prefer') {
    return stats.fusedCount * c.preferPerFusedSlot + stats.preservedExistingPairs * c.preferPerPreservedExistingPair;
  }
  if (ctx.fusionPolicy === 'require-all') {
    return -(stats.filledCount - stats.fusedCount) * c.requireAllMissingSlotPenalty;
  }
  return 0;
}

function roundScore(v: number): number {
  return Math.round(v * 1e6) / 1e6;
}

/**
 * Deterministic total order (negative = a better):
 * policy gate -> score -> fusion policy tie-break -> raw damage -> clear/turn speed -> enemy survival ->
 * consistency -> fewer unmodeled picks -> build signature.
 */
function compareRecords(a: EvalRecord, b: EvalRecord, ctx: Ctx): number {
  const gate = ctx.fusionPolicy === 'require-all' || ctx.fusionPolicy === 'preserve-existing';
  if (gate && a.policySatisfied !== b.policySatisfied) return a.policySatisfied ? -1 : 1;
  if (a.score > b.score + 1e-9) return -1;
  if (b.score > a.score + 1e-9) return 1;
  if (ctx.fusionPolicy !== 'any') {
    if (a.fusedCount !== b.fusedCount) return b.fusedCount - a.fusedCount;
    if (ctx.fusionPolicy === 'prefer' && a.preservedExistingPairs !== b.preservedExistingPairs) {
      return b.preservedExistingPairs - a.preservedExistingPairs;
    }
  }
  if (Math.abs(a.rawDamage - b.rawDamage) > 1e-9) return b.rawDamage - a.rawDamage;
  const ta = a.dummy.metrics.ttkTurns;
  const tb = b.dummy.metrics.ttkTurns;
  if (ta !== tb) {
    if (ta == null) return 1;
    if (tb == null) return -1;
    return ta - tb;
  }
  const sa = a.enemy.metrics.survivabilityPct;
  const sb = b.enemy.metrics.survivabilityPct;
  if (Math.abs(sa - sb) > 1e-9) return sb - sa;
  const ca = a.enemy.metrics.consistencyPct;
  const cb = b.enemy.metrics.consistencyPct;
  if (ca !== cb) return cb - ca;
  // Tie-break: prefer fewer selected unmodeled picks (never a score reward).
  if (a.unmodeledCount !== b.unmodeledCount) return a.unmodeledCount - b.unmodeledCount;
  return a.sig.localeCompare(b.sig);
}

function shouldAcceptCandidate(ctx: Ctx, rec: EvalRecord, current: EvalRecord): boolean {
  if (rec.violates) return false;
  if (current.violates) return true;
  if (ctx.fusionPolicy === 'preserve-existing') {
    if (!rec.policySatisfied) return false;
    if (!current.policySatisfied) return true;
  }
  if (ctx.fusionPolicy === 'require-all' && rec.policySatisfied !== current.policySatisfied) {
    return rec.policySatisfied;
  }
  return compareRecords(rec, current, ctx) < 0;
}

/* -------------------------------------------------------------------------- */
/* Constraint violations                                                      */
/* -------------------------------------------------------------------------- */

function buildTraitIdsPresent(build: Build, index: DataIndexes): Set<string> {
  const out = new Set<string>();
  for (const s of build.party) {
    if (s.artifactTraitId) out.add(s.artifactTraitId);
    if (s.nether?.enabled) for (const nt of s.nether.traitIds || []) if (nt) out.add(nt);
    const p = s.creatureId ? index.creatureById.get(s.creatureId) : null;
    const fp = s.fusionId ? index.creatureById.get(s.fusionId) : null;
    if (p?.traitId) out.add(p.traitId);
    if (fp?.traitId) out.add(fp.traitId);
  }
  return out;
}

function buildSpellIdsPresent(build: Build): Set<string> {
  const out = new Set<string>();
  for (const s of build.party) {
    for (const g of s.gems || []) if (g.spellId) out.add(g.spellId);
    if (s.artifact?.spellSlotId) out.add(s.artifact.spellSlotId);
  }
  return out;
}

function activePerkIds(build: Build, data: AppData): Set<string> {
  const out = new Set<string>();
  const spec = build.specializationId ? data.specs.find((s) => s.id === build.specializationId) : null;
  if (spec) {
    for (const p of specPerks(build, data)) {
      if ((build.perkRanks?.[p.id] ?? 0) > 0) out.add(p.id);
    }
  }
  for (const pid of build.anointments || []) if (pid) out.add(pid);
  return out;
}

function violatesBaseLegality(build: Build, ctx: Ctx): boolean {
  if (violatesGearCaps(build, ctx)) return true;
  return !isBuildLegal(build, ctx.data, ctx.index);
}

function violatesSearchConstraints(build: Build, ctx: Ctx): boolean {
  for (const rid of ctx.requiredCreatureIds) {
    if (!build.party.some((s) => s.creatureId === rid || s.fusionId === rid)) return true;
  }
  for (const bid of ctx.bannedCreatureIds) {
    if (build.party.some((s) => s.creatureId === bid || s.fusionId === bid)) return true;
  }
  const traits = buildTraitIdsPresent(build, ctx.index);
  for (const rt of ctx.requiredTraitIds) if (!traits.has(rt)) return true;
  for (const bt of ctx.bannedTraitIds) if (traits.has(bt)) return true;

  const spells = buildSpellIdsPresent(build);
  for (const rs of ctx.requiredSpellIds) if (!spells.has(rs)) return true;
  for (const bs of ctx.bannedSpellIds) if (spells.has(bs)) return true;

  const artTypes = new Set<string>();
  for (const s of build.party) if (s.artifact?.typeId) artTypes.add(s.artifact.typeId);
  for (const rt of ctx.requiredArtifactTypes) if (!artTypes.has(rt)) return true;
  for (const bt of ctx.bannedArtifactTypes) if (artTypes.has(bt)) return true;

  const relicIds = new Set((build.relics || []).map((r) => r.relicId).filter((x): x is string => !!x));
  for (const rr of ctx.requiredRelicIds) if (!relicIds.has(rr)) return true;
  for (const br of ctx.bannedRelicIds) if (relicIds.has(br)) return true;

  const cardEntries = build.cardTargets || {};
  for (const rc of ctx.requiredCardIds) if (!((cardEntries[rc] ?? 0) > 0)) return true;
  for (const bc of ctx.bannedCardIds) if ((cardEntries[bc] ?? 0) > 0) return true;

  const guildEntries = build.guildTargets || {};
  for (const rg of ctx.requiredGuildIds) if (!((guildEntries[rg] ?? 0) > 0)) return true;
  for (const bg of ctx.bannedGuildIds) if ((guildEntries[bg] ?? 0) > 0) return true;

  const perks = activePerkIds(build, ctx.data);
  for (const rp of ctx.requiredPerkIds) if (!perks.has(rp)) return true;
  for (const bp of ctx.bannedPerkIds) if (perks.has(bp)) return true;

  for (const aid of ctx.requiredArchetypeIds) {
    const present = build.party.some((s) => {
      const p = s.creatureId ? ctx.index.creatureById.get(s.creatureId) : null;
      const f = s.fusionId ? ctx.index.creatureById.get(s.fusionId) : null;
      return (!!p && creatureMatchesArchetype(p, aid, ctx.index)) || (!!f && creatureMatchesArchetype(f, aid, ctx.index));
    });
    if (!present) return true;
  }
  for (const aid of ctx.bannedArchetypeIds) {
    for (const s of build.party) {
      const p = s.creatureId ? ctx.index.creatureById.get(s.creatureId) : null;
      const f = s.fusionId ? ctx.index.creatureById.get(s.fusionId) : null;
      if ((p && creatureMatchesArchetype(p, aid, ctx.index)) || (f && creatureMatchesArchetype(f, aid, ctx.index))) return true;
    }
  }

  // Locks on primary/fusion/position.
  for (let i = 0; i < MAX_PARTY; i += 1) {
    if (lockAt(ctx, 'creature', i)) {
      if ((build.party[i]?.creatureId ?? null) !== (ctx.sourceBuild.party[i]?.creatureId ?? null)) return true;
    }
    if (lockAt(ctx, 'fusion', i)) {
      if ((build.party[i]?.fusionId ?? null) !== (ctx.sourceBuild.party[i]?.fusionId ?? null)) return true;
    }
  }
  if (ctx.req.specMode === 'choose' && Array.isArray(ctx.req.allowedSpecIds)) {
    const allowed = new Set(ctx.req.allowedSpecIds);
    if (!build.specializationId || !allowed.has(build.specializationId)) return true;
  }
  if (ctx.maxCost != null) {
    const cost = estimateAcquisitionCost(build, ctx.data);
    if (cost > ctx.maxCost) return true;
  }
  return false;
}

function violatesConstraints(build: Build, ctx: Ctx): boolean {
  return violatesBaseLegality(build, ctx) || violatesSearchConstraints(build, ctx);
}

/* -------------------------------------------------------------------------- */
/* Coverage / warning extraction                                              */
/* -------------------------------------------------------------------------- */

function coverageWarnings(build: Build, coverage: CoverageSummary, ctx: Ctx): {
  unmodeledPicks: string[];
  inertPicks: string[];
  approxPicks: string[];
  warnings: string[];
} {
  const unmodeled = new Set<string>();
  const approx = new Set<string>();
  for (const e of coverage?.entries ?? []) {
    const clauseTotal = e.clauses?.length ?? 0;
    const clauseExact = e.clauses ? e.clauses.filter((c) => c.tier === 'exact').length : 0;
    const clauseApprox = e.clauses ? e.clauses.filter((c) => c.tier === 'approx').length : 0;
    const allUnmodeled = clauseTotal > 0 && clauseExact + clauseApprox === 0;
    if (!e.modeled || e.tier === 'unmodeled' || allUnmodeled) unmodeled.add(e.name);
    else if (e.tier === 'approx' || clauseApprox > 0) approx.add(e.name);
  }
  const inert = new Set<string>();
  const guildTargets = Object.entries(build.guildTargets || {}).filter(([, r]) => (r ?? 0) > 0);
  if (guildTargets.length > 0 && !ctx.req.sim.baseline.guildBonuses) {
    inert.add('Guild targets (Guild bonuses baseline toggle is off, so guild bonuses are not simulated)');
  }
  const netherSpellCount = build.party.reduce((n, s) => n + (s.nether?.enabled ? (s.nether.spellIds || []).filter(Boolean).length : 0), 0);
  if (netherSpellCount > 0) inert.add('Nether spell targets (rolled randomly; not castable/simulated)');
  for (const conflict of positionalPerkConflicts(build, ctx.data)) {
    const name = ctx.index.perkById.get(conflict.perkId)?.name ?? conflict.perkId;
    inert.add(`Positional perk disabled: ${name} (Animatus in Slot ${conflict.animatusSlotIndex + 1} disables target Slot ${conflict.targetPartySlot})`);
  }
  const unmodeledPicks = [...unmodeled];
  const inertPicks = [...inert];
  const approxPicks = [...approx];
  const warnings: string[] = [];
  for (const name of unmodeledPicks) warnings.push(`Unmodeled effect selected (ignored by simulator): ${name}`);
  for (const name of inertPicks) warnings.push(`Inert pick: ${name}`);
  return { unmodeledPicks, inertPicks, approxPicks, warnings };
}

/* -------------------------------------------------------------------------- */
/* Evaluation record + scoring                                                */
/* -------------------------------------------------------------------------- */

function makeBenchFromFast(
  id: 'dummy' | 'enemy',
  fast: ReturnType<typeof fastBenchmarkRun>,
  fusedCount: number,
): FastBenchRecord {
  const metrics = benchmarkMetricsFromRuns({
    id,
    expected: fast.expected,
    best: fast.expected,
    worst: fast.worst,
    coveragePct: fast.coverage.pct,
    fusedCount,
  });
  return {
    expected: fast.expected,
    best: fast.expected,
    worst: fast.worst,
    coverage: fast.coverage,
    enemyCoverage: fast.enemyCoverage,
    metrics,
  };
}

function summarizeMetrics(rec: EvalRecord, ctx: Ctx): OptimizerCandidateResult['metrics'] {
  const d = rec.dummy.metrics;
  const e = rec.enemy.metrics;
  return {
    expectedDamage: d.expectedDamage,
    bestDamage: d.bestDamage,
    worstDamage: d.worstDamage,
    ttkTurns: d.ttkTurns,
    survivabilityPct: e.survivabilityPct,
    consistencyPct: e.consistencyPct,
    coveragePct: d.coveragePct,
    speedScore: d.speedScore,
    acquisitionCost: rec.cost,
    objective: 'dummy',
    clearTurns: null,
    targetHp: d.targetHp,
    rawDamage: d.rawDamage,
    overkillDamage: d.overkillDamage,
    objectiveScore: rec.objectiveScore,
    fusedCount: rec.fusedCount,
  };
}

function applyRecordScores(ctx: Ctx, record: EvalRecord): void {
  const stats = fusionStats(ctx, record.build);
  record.fusedCount = stats.fusedCount;
  record.preservedExistingPairs = stats.preservedExistingPairs;
  record.policySatisfied = stats.policySatisfied;
  record.rawDamage = rawDamageOf(record.dummy.expected);
  const baselineForScore = ctx.baseline && record.sig !== ctx.baseline.sig ? ctx.baseline : record;
  const { objectiveScore, components } = computeObjectiveScore({
    weights: ctx.req.goals,
    dummy: record.dummy.metrics,
    enemy: record.enemy.metrics,
    baselineDummy: baselineForScore.dummy.metrics,
    cost: record.cost,
    baselineCost: ctx.baseline?.cost ?? null,
    softCost: ctx.req.acquisition.softCost,
    level: ctx.req.sim.level,
    horizon: ctx.req.sim.horizon,
    objective: ctx.req.sim.objective,
  });
  record.objectiveScore = roundScore(objectiveScore);
  record.components = components;
  record.score = roundScore(objectiveScore + policyBonusFor(ctx, stats));
  record.summary = summarizeMetrics(record, ctx);
  // Extra runtime convenience fields (never typed in the base contract).
  Object.assign(record.summary, {
    enemySurvivalPct: record.enemy.metrics.survivabilityPct,
    enemyControlQuality: record.enemy.metrics.controlQuality,
    enemyControlRaw: record.enemy.metrics.controlRaw,
    enemyConsistencyPct: record.enemy.metrics.consistencyPct,
    enemyDeaths: record.enemy.metrics.deaths,
    dummyDamage: record.dummy.metrics.expectedDamage,
    enemyDamage: record.enemy.metrics.expectedDamage,
    enemyClearTurns: record.enemy.metrics.clearTurns,
  });
}

const SCREEN_MARGIN = 0.01;

function zeroSummaryMetrics(): EvalRecord['summary'] {
  return {
    expectedDamage: 0, bestDamage: 0, worstDamage: 0, ttkTurns: null, survivabilityPct: 0, consistencyPct: 0,
    coveragePct: 0, speedScore: 0, acquisitionCost: null, objective: 'dummy', targetHp: 1,
    rawDamage: 0, overkillDamage: 0, objectiveScore: 0, fusedCount: 0,
  };
}

/** Lightweight sentinel returned when a candidate is screened out before full evaluation. Never archived/cached. */
function makeScreenedRecord(build: Build, sig: string): EvalRecord {
  const empty = emptyFastBenchmarkRun();
  const dummy: FastBenchRecord = { ...empty, best: empty.expected, metrics: emptyBenchmarkMetrics('dummy', 0) };
  const enemy: FastBenchRecord = { ...empty, best: empty.expected, metrics: emptyBenchmarkMetrics('enemy', 0) };
  return {
    build,
    sig,
    score: 0,
    objectiveScore: 0,
    components: [],
    dummy,
    enemy,
    coverageTiers: coverageTierCountsOf(empty.coverage),
    cost: null,
    summary: zeroSummaryMetrics(),
    violates: true,
    policySatisfied: false,
    fusedCount: 0,
    preservedExistingPairs: 0,
    rawDamage: 0,
    unmodeledPicks: [],
    inertPicks: [],
    approxPicks: [],
    warnings: [],
    unmodeledCount: 0,
  };
}

function makeDummyBenchRecord(
  expected: SimMetrics,
  coverage: CoverageSummary,
  enemyCoverage: CoverageSummary,
  fusedCount: number,
): FastBenchRecord {
  const metrics = benchmarkMetricsFromRuns({
    id: 'dummy',
    expected,
    best: expected,
    worst: expected,
    coveragePct: coverage.pct,
    fusedCount,
  });
  return { expected, best: expected, worst: expected, coverage, enemyCoverage, metrics };
}

function makeEnemyBenchRecord(
  expected: SimMetrics,
  worst: SimMetrics,
  coverage: CoverageSummary,
  enemyCoverage: CoverageSummary,
  fusedCount: number,
): FastBenchRecord {
  const metrics = benchmarkMetricsFromRuns({
    id: 'enemy',
    expected,
    best: expected,
    worst,
    coveragePct: coverage.pct,
    fusedCount,
  });
  return { expected, best: expected, worst, coverage, enemyCoverage, metrics };
}

/** Lightweight expected-only dummy run (identical metrics to fastBenchmarkRun(..., false).expected). */
function simulateDummyExpected(ctx: Ctx, build: Build): { expected: SimMetrics; coverage: CoverageSummary; enemyCoverage: CoverageSummary } {
  const derived = deriveParty(build, ctx.data, ctx.index, ctx.dummyOptionsLight);
  const seed = `optimizer|${build.id}`;
  const expected = simulate(cloneDerivedForSimulation(derived), ctx.data, ctx.index, 'expected', seed, true).metrics;
  return { expected, coverage: derived.coverage, enemyCoverage: derived.enemyCoverage };
}

/** Lightweight enemy expected run; worst can be run in a second pass reusing the derived party. */
function simulateEnemyRun(
  ctx: Ctx,
  build: Build,
  includeWorst: boolean,
): { expected: SimMetrics; worst: SimMetrics; coverage: CoverageSummary; enemyCoverage: CoverageSummary } {
  const derived = deriveParty(build, ctx.data, ctx.index, ctx.enemyOptionsLight);
  const seed = `optimizer|${build.id}`;
  const expected = simulate(cloneDerivedForSimulation(derived), ctx.data, ctx.index, 'expected', seed, true).metrics;
  const worst = includeWorst
    ? simulate(cloneDerivedForSimulation(derived), ctx.data, ctx.index, 'worst', seed, true).metrics
    : expected;
  return { expected, worst, coverage: derived.coverage, enemyCoverage: derived.enemyCoverage };
}

function needsCostEstimate(ctx: Ctx): boolean {
  return ctx.req.acquisition.softCost || (ctx.req.goals.acquisition ?? 0) > 0 || ctx.maxCost != null;
}

function acquisitionUpperContribution(ctx: Ctx, cost: number | null, costKnown: boolean): number {
  const w = ctx.req.goals.acquisition ?? 0;
  if (w <= 0 || !ctx.req.acquisition.softCost) return 0;
  if (!costKnown || cost == null) return w * 3;
  const baselineCost = ctx.baseline?.cost ?? null;
  const denom = baselineCost != null && baselineCost > 0 ? baselineCost : Math.max(1, cost);
  return w * Math.max(0, Math.min(3, denom / Math.max(1, cost)));
}

/**
 * Optimistic objective upper bound from partial benchmark data. Dummy damage/TTK/Speed are exact;
 * enemy survival/control are exact when enemy expected is known (otherwise assumed max) and enemy
 * reliability is assumed 100% (worst == expected) until the worst-case run is executed. Acquisition
 * uses the max quality (3x) until the cost is known. The margin covers 6-decimal score rounding.
 */
function partialObjectiveUpperBound(
  ctx: Ctx,
  dummyMetrics: OptimizerBenchmarkMetrics,
  enemy: { survivabilityPct: number; controlQuality: number } | null,
  cost: number | null,
  costKnown: boolean,
): number {
  const w = ctx.req.goals;
  const controlWeight = w.control ?? DEFAULT_CONTROL_WEIGHT;
  const baselineDummy = ctx.baseline?.dummy.metrics;
  const baseDamage = Math.max(1, baselineDummy?.expectedDamage ?? Math.max(1, Number.isFinite(dummyMetrics.expectedDamage) ? dummyMetrics.expectedDamage : 1));
  const damageQuality = boundedDamageQuality(dummyMetrics.expectedDamage, baseDamage);
  const ttkQuality = ttkValueFrom(dummyMetrics.ttkTurns, ctx.req.sim.horizon);
  const canonicalRef = Math.max(1, ctx.req.sim.level * 10);
  const speedScore = Number.isFinite(dummyMetrics.speedScore) ? Math.max(0, dummyMetrics.speedScore) : 0;
  const speedQuality = Math.max(0, Math.min(3, Math.log2(1 + speedScore / canonicalRef)));
  const dummyPart = w.damage * damageQuality + w.ttk * ttkQuality + w.speed * speedQuality;
  const worstSurvivalWeight = w.worstSurvival ?? 0;
  const enemyPart = enemy
    ? w.survivability * clamp01(enemy.survivabilityPct / 100)
      + controlWeight * Math.max(0, Math.min(3, enemy.controlQuality))
      + w.consistency * 1
      + worstSurvivalWeight * 1
    : w.survivability * 1 + controlWeight * 3 + w.consistency * 1 + worstSurvivalWeight * 1;
  return dummyPart + enemyPart + acquisitionUpperContribution(ctx, cost, costKnown) + SCREEN_MARGIN;
}

function ensurePartialEval(ctx: Ctx, build: Build, sig: string, stats: FusionStats, violates: boolean): PartialEval {
  const existing = ctx.partialCache.get(sig);
  if (existing) return existing;
  const partial: PartialEval = {
    sig,
    build: deepClone(build),
    stats,
    violates,
    cost: null,
    costKnown: false,
    counted: true,
  };
  ctx.partialCache.set(sig, partial);
  ctx.judged += 1;
  try {
    const d = simulateDummyExpected(ctx, partial.build);
    partial.dummyExpected = d.expected;
    partial.dummyCoverage = d.coverage;
    partial.dummyEnemyCoverage = d.enemyCoverage;
  } catch (err) {
    partial.simError = err instanceof Error ? err.message : String(err);
    const empty = emptyFastBenchmarkRun();
    partial.dummyExpected = empty.expected;
    partial.dummyCoverage = empty.coverage;
    partial.dummyEnemyCoverage = empty.enemyCoverage;
  }
  return partial;
}

function completeEvalRecord(ctx: Ctx, partial: PartialEval, assess: boolean, archive: boolean): EvalRecord {
  const stats = partial.stats;
  const build = partial.build;
  const sig = partial.sig;
  // Enemy expected + worst (computed lazily; failures mirror old zero-metric fallback).
  if (!partial.enemyExpected || !partial.enemyWorst) {
    if (partial.simError) {
      const empty = emptyFastBenchmarkRun();
      partial.enemyExpected = empty.expected;
      partial.enemyWorst = empty.expected;
      partial.enemyCoverage = empty.coverage;
    } else {
      try {
        if (partial.enemyExpected && !partial.enemyWorst) {
          // Reuse cached expected metrics; only the worst run + coverage need re-deriving.
          const run = simulateEnemyRun(ctx, build, true);
          partial.enemyWorst = run.worst;
          partial.enemyCoverage = run.coverage;
          partial.dummyEnemyCoverage = partial.dummyEnemyCoverage ?? run.enemyCoverage;
        } else {
          const run = simulateEnemyRun(ctx, build, true);
          partial.enemyExpected = run.expected;
          partial.enemyWorst = run.worst;
          partial.enemyCoverage = run.coverage;
          partial.dummyEnemyCoverage = partial.dummyEnemyCoverage ?? run.enemyCoverage;
        }
      } catch (err) {
        partial.simError = err instanceof Error ? err.message : String(err);
        const empty = emptyFastBenchmarkRun();
        partial.enemyExpected = empty.expected;
        partial.enemyWorst = empty.expected;
        partial.enemyCoverage = empty.coverage;
      }
    }
  }
  if (!partial.costKnown) {
    partial.cost = needsCostEstimate(ctx) ? estimateAcquisitionCost(build, ctx.data) : null;
    partial.costKnown = true;
  }
  const dummyExpected = partial.dummyExpected ?? emptyFastBenchmarkRun().expected;
  const dummyCoverage = partial.dummyCoverage ?? emptyFastBenchmarkRun().coverage;
  const dummyEnemyCoverage = partial.dummyEnemyCoverage ?? emptyFastBenchmarkRun().enemyCoverage;
  const enemyExpected = partial.enemyExpected ?? emptyFastBenchmarkRun().expected;
  const enemyWorst = partial.enemyWorst ?? enemyExpected;
  const enemyCoverage = partial.enemyCoverage ?? emptyFastBenchmarkRun().coverage;
  const simError = partial.simError ?? null;
  const dummy: FastBenchRecord = simError
    ? { ...emptyFastBenchmarkRun(), best: emptyFastBenchmarkRun().expected, metrics: emptyBenchmarkMetrics('dummy', stats.fusedCount) }
    : makeDummyBenchRecord(dummyExpected, dummyCoverage, dummyEnemyCoverage, stats.fusedCount);
  const enemy: FastBenchRecord = simError
    ? { ...emptyFastBenchmarkRun(), best: emptyFastBenchmarkRun().expected, metrics: emptyBenchmarkMetrics('enemy', stats.fusedCount) }
    : makeEnemyBenchRecord(enemyExpected, enemyWorst, enemyCoverage, enemyCoverage, stats.fusedCount);
  if (simError) addWarning(ctx, `Simulation error for a candidate (${simError}); candidate scored 0.`);
  const covWarn = coverageWarnings(build, dummyCoverage, ctx);
  const coverageTiers = coverageTierCountsOf(dummyCoverage);
  const record: EvalRecord = {
    build,
    sig,
    score: 0,
    objectiveScore: 0,
    components: [],
    dummy,
    enemy,
    coverageTiers,
    cost: partial.cost ?? 0,
    summary: {
      expectedDamage: 0, bestDamage: 0, worstDamage: 0, ttkTurns: null, survivabilityPct: 0, consistencyPct: 0,
      coveragePct: dummyCoverage.pct, speedScore: 0, acquisitionCost: partial.cost, objective: 'dummy', targetHp: 1,
      rawDamage: 0, overkillDamage: 0, objectiveScore: 0, fusedCount: stats.fusedCount,
    },
    violates: partial.violates,
    policySatisfied: stats.policySatisfied,
    fusedCount: stats.fusedCount,
    preservedExistingPairs: stats.preservedExistingPairs,
    rawDamage: rawDamageOf(dummyExpected),
    unmodeledPicks: covWarn.unmodeledPicks,
    inertPicks: covWarn.inertPicks,
    approxPicks: covWarn.approxPicks,
    warnings: covWarn.warnings,
    unmodeledCount: covWarn.unmodeledPicks.length + covWarn.inertPicks.length,
  };
  record.summary = summarizeMetrics(record, ctx);
  if (assess) applyRecordScores(ctx, record);
  ctx.cache.set(sig, record);
  ctx.partialCache.delete(sig);
  if (archive && !partial.violates) insertArchive(ctx, record);
  return record;
}

function screenGateAllows(ctx: Ctx, stats: FusionStats, target: EvalRecord): boolean {
  if (!ctx.baseline || target.violates) return false;
  const gate = ctx.fusionPolicy === 'require-all' || ctx.fusionPolicy === 'preserve-existing';
  if (gate && stats.policySatisfied && !target.policySatisfied) return false;
  return true;
}

function evaluateRecordCtx(
  ctx: Ctx,
  build: Build,
  assess = true,
  archive = true,
  screenAgainst?: EvalRecord | null,
): EvalRecord {
  const sig = buildSignature(build);
  const cached = ctx.cache.get(sig);
  if (cached) {
    if (assess && ctx.baseline && !cached.enriched) {
      // Score may change after baseline becomes available.
      applyRecordScores(ctx, cached);
    }
    return cached;
  }
  // Hard-illegal builds are never simulated, scored, archived, or returned.
  if (violatesBaseLegality(build, ctx)) return makeScreenedRecord(deepClone(build), sig);
  const stats = fusionStats(ctx, build);
  const violates = violatesSearchConstraints(build, ctx);
  const canScreen = !!screenAgainst && assess && screenGateAllows(ctx, stats, screenAgainst);
  if (canScreen && violates) {
    ctx.screenSkips += 1;
    return makeScreenedRecord(deepClone(build), sig);
  }
  const partial = ensurePartialEval(ctx, build, sig, stats, violates);
  if (!partial.simError) {
    const dummy = partial.dummyCoverage && partial.dummyExpected && partial.dummyEnemyCoverage
      ? makeDummyBenchRecord(partial.dummyExpected, partial.dummyCoverage, partial.dummyEnemyCoverage, stats.fusedCount)
      : null;
    if (canScreen && screenAgainst && dummy) {
      const policy = policyBonusFor(ctx, stats);
      const acqKnown = partial.costKnown;
      // Stage 1: optimistic enemy (perfect survival/control/reliability) after dummy-only sim.
      const ub1 = partialObjectiveUpperBound(ctx, dummy.metrics, null, partial.cost, acqKnown) + policy;
      if (ub1 < screenAgainst.score) {
        ctx.screenSkips += 1;
        return makeScreenedRecord(deepClone(partial.build), sig);
      }
      if (!partial.enemyExpected && !partial.simError) {
        try {
          const run = simulateEnemyRun(ctx, partial.build, false);
          partial.enemyExpected = run.expected;
          partial.enemyCoverage = run.coverage;
          partial.dummyEnemyCoverage = partial.dummyEnemyCoverage ?? run.enemyCoverage;
        } catch (err) {
          partial.simError = err instanceof Error ? err.message : String(err);
        }
      }
      if (partial.enemyExpected && !partial.simError) {
        // Stage 2: exact expected enemy survival/control, assuming perfect consistency until worst runs.
        const enemyPart = {
          survivabilityPct: partial.enemyExpected.teamHpRemainingPct,
          controlQuality: controlQualityFrom(controlRawFrom(partial.enemyExpected)),
        };
        const ub2 = partialObjectiveUpperBound(ctx, dummy.metrics, enemyPart, partial.cost, acqKnown) + policy;
        if (ub2 < screenAgainst.score) {
          ctx.screenSkips += 1;
          return makeScreenedRecord(deepClone(partial.build), sig);
        }
      }
      if (!partial.costKnown && needsCostEstimate(ctx)) {
        // Cost only affects the feasibility check (`maxCost`) and acquisition score; estimate before accepting.
        try {
          partial.cost = estimateAcquisitionCost(partial.build, ctx.data);
          partial.costKnown = true;
        } catch {
          // leave unknown; completeEvalRecord will retry
        }
      }
    }
  }
  return completeEvalRecord(ctx, partial, assess, archive);
}

function trimArchive(ctx: Ctx): void {
  if (ctx.archive.length <= ARCHIVE_LIMIT) return;
  const all = ctx.archive;
  const keep = all.slice(0, ARCHIVE_LIMIT);
  const hasFused = keep.some((r) => r.fusedCount > 0);
  const hasUnfused = keep.some((r) => r.fusedCount === 0);
  if (!hasFused) {
    const alt = all.slice(ARCHIVE_LIMIT).find((r) => r.fusedCount > 0);
    if (alt) keep[keep.length - 1] = alt;
  }
  if (!hasUnfused) {
    const alt = all.slice(ARCHIVE_LIMIT).find((r) => r.fusedCount === 0);
    if (alt) keep[keep.length - 2 >= 0 ? keep.length - 2 : 0] = alt;
  }
  keep.sort((a, b) => compareRecords(a, b, ctx));
  ctx.archive = keep;
}

function insertArchive(ctx: Ctx, record: EvalRecord): void {
  const existingIdx = ctx.archive.findIndex((r) => r.sig === record.sig);
  if (existingIdx >= 0) {
    if (compareRecords(record, ctx.archive[existingIdx], ctx) < 0) ctx.archive[existingIdx] = record;
  } else {
    ctx.archive.push(record);
  }
  ctx.archive.sort((a, b) => compareRecords(a, b, ctx));
  trimArchive(ctx);
}

function scoreBaseline(ctx: Ctx, original: Build): EvalRecord {
  const rec = evaluateRecordCtx(ctx, original, false, true);
  ctx.baseline = rec;
  applyRecordScores(ctx, rec);
  for (const r of ctx.archive) {
    if (r.sig === rec.sig) continue;
    applyRecordScores(ctx, r);
  }
  ctx.archive.sort((a, b) => compareRecords(a, b, ctx));
  trimArchive(ctx);
  return rec;
}

/** Re-run full expected/best/worst evaluation for final candidates (best-case/logs/coverage). */
function enrichRecord(ctx: Ctx, rec: EvalRecord): EvalRecord {
  const build = rec.build;
  const dummyQ = runFullBenchmark(ctx, build, ctx.dummyOptions, 'dummy');
  const enemyQ = runFullBenchmark(ctx, build, ctx.enemyOptions, 'enemy');
  const copy: EvalRecord = {
    ...rec,
    dummy: dummyQ,
    enemy: enemyQ,
    coverageTiers: coverageTierCountsOf(dummyQ.coverage),
    enriched: true,
  };
  const covWarn = coverageWarnings(build, dummyQ.coverage, ctx);
  copy.unmodeledPicks = covWarn.unmodeledPicks;
  copy.inertPicks = covWarn.inertPicks;
  copy.approxPicks = covWarn.approxPicks;
  copy.warnings = covWarn.warnings;
  copy.unmodeledCount = covWarn.unmodeledPicks.length + covWarn.inertPicks.length;
  applyRecordScores(ctx, copy);
  ctx.cache.set(copy.sig, copy);
  return copy;
}

function runFullBenchmark(
  ctx: Ctx,
  build: Build,
  options: SimOptions,
  id: 'dummy' | 'enemy',
): FastBenchRecord {
  // evaluateQuick runs expected/best/worst with lightweight overhead; derive once.
  const fast = fastBenchmarkRun(build, ctx.data, ctx.index, options, 'optimizer');
  const best = simulateBest(ctx, build, options);
  const stats = fusionStats(ctx, build);
  const metrics = benchmarkMetricsFromRuns({
    id,
    expected: fast.expected,
    best,
    worst: fast.worst,
    coveragePct: fast.coverage.pct,
    fusedCount: stats.fusedCount,
  });
  return {
    expected: fast.expected,
    best,
    worst: fast.worst,
    coverage: fast.coverage,
    enemyCoverage: fast.enemyCoverage,
    metrics,
  };
}

function simulateBest(ctx: Ctx, build: Build, options: SimOptions): SimMetrics {
  const opts = withLightweightOptions(options);
  const derived = derivePartyFor(ctx, build, opts);
  const seed = `optimizer|${build.id}`;
  return simulateMode(ctx, cloneDerivedForSimulation(derived), 'best', seed);
}

function cloneDerivedForSimulation(derived: ReturnType<typeof deriveParty>): ReturnType<typeof deriveParty> {
  const cloneFighter = <T extends { traitModels?: unknown[] }>(f: T): T => ({
    ...f,
    ...(Array.isArray(f.traitModels) ? { traitModels: [...f.traitModels] } : {}),
  });
  return {
    ...derived,
    allies: derived.allies.map(cloneFighter) as ReturnType<typeof deriveParty>['allies'],
    enemyTemplates: derived.enemyTemplates.map(cloneFighter),
    enemyWaves: derived.enemyWaves.map((w) => ({
      ...w,
      enemies: (w.enemies ?? []).map((e) => cloneFighter(e)),
    })),
  };
}

// deriveParty/simulate are imported at the top of this module.

function derivePartyFor(ctx: Ctx, build: Build, options: SimOptions) {
  return deriveParty(build, ctx.data, ctx.index, options);
}

function simulateMode(ctx: Ctx, derived: ReturnType<typeof deriveParty>, rng: 'expected' | 'best' | 'worst', seed: string): SimMetrics {
  return simulate(derived, ctx.data, ctx.index, rng, seed, true).metrics;
}

/* -------------------------------------------------------------------------- */
/* Legality sanitization & gear preparation                                   */
/* -------------------------------------------------------------------------- */

function artifactTierConfig(ctx: Ctx) {
  const r = artifactTierRules(ctx.data);
  const baseMaxTier = ctx.data.rules.artifactRules.maxTier;
  const maxTier = ctx.caps ? Math.max(1, Math.min(baseMaxTier, ctx.caps.maxArtifactTier)) : baseMaxTier;
  return {
    statSlots: r.statSlotTiers ?? [3, 10, 35],
    trickSlots: r.trickSlotTiers ?? [5, 25],
    traitTier: r.artifactTraitTier ?? 15,
    spellTier: r.artifactSpellTier ?? baseMaxTier,
    netherTier: r.netherTier ?? 50,
    netherRequiresExtra: r.netherRequiresExtraUpgrade ?? true,
    maxTier,
  };
}

function artifactReadyForNether(slot: PartySlot, ctx: Ctx): boolean {
  if (!netherAllowed(ctx) || !extraUpgradeAllowed(ctx)) return false;
  const cfg = artifactTierConfig(ctx);
  return slot.artifact.tier >= cfg.netherTier && (!cfg.netherRequiresExtra || !!slot.artifact.extraUpgrade);
}

function sanitizePerks(build: Build, ctx: Ctx): void {
  const ranks = (build.perkRanks && typeof build.perkRanks === 'object')
    ? build.perkRanks as Record<string, number>
    : {};
  for (const pid of Object.keys(ranks)) {
    const perk = ctx.index.perkById.get(pid);
    if (!perk) { delete ranks[pid]; continue; }
    const raw = Number(ranks[pid]);
    if (!Number.isFinite(raw) || raw < 0) { delete ranks[pid]; continue; }
    if (raw === 0) { ranks[pid] = 0; continue; }
    const maxRank = Math.max(1, perk.ranks || 1);
    ranks[pid] = Math.max(1, Math.min(maxRank, Math.round(raw)));
  }
  if (!ascensionAllowed(ctx)) {
    for (const pid of Object.keys(ranks)) {
      if (ctx.index.perkById.get(pid)?.ascension) delete ranks[pid];
    }
    if (build.ascensionAllSpecs) build.ascensionAllSpecs = false;
  }
  build.perkRanks = ranks;
  const hardRd = ctx.req.acquisition.hardMaxRd;
  if (!anointmentsAllowed(ctx)) { build.anointments = []; return; }
  if (hardRd != null && hardRd < 415) { build.anointments = []; return; }
  const rawAnoints = Array.isArray(build.anointments) ? build.anointments : [];
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const pid of rawAnoints) {
    if (typeof pid !== 'string' || !pid || seen.has(pid)) continue;
    const perk = ctx.index.perkById.get(pid);
    if (!perk || !perk.anointmentEligible) continue;
    seen.add(pid);
    unique.push(pid);
  }
  const cap = Math.max(0, anointmentCap(build, ctx.data));
  build.anointments = unique.slice(0, cap);
}

function sanitizeCardsGuilds(build: Build, ctx: Ctx): void {
  const cardCap = cardTierCap(ctx);
  if (cardCap <= 0) {
    build.cardTargets = {};
  } else {
    const cards = (build.cardTargets && typeof build.cardTargets === 'object')
      ? build.cardTargets as Record<string, number>
      : {};
    for (const cid of Object.keys(cards)) {
      const card = ctx.index.cardById.get(cid);
      if (!card) { delete cards[cid]; continue; }
      const raw = Number(cards[cid]);
      if (!Number.isFinite(raw) || raw < 0) { delete cards[cid]; continue; }
      if (raw === 0) { cards[cid] = 0; continue; }
      const maxTier = Math.min(cardCap, Math.max(1, card.tiers.length || 1));
      cards[cid] = Math.max(1, Math.min(maxTier, Math.round(raw)));
    }
    build.cardTargets = cards;
  }
  const guilds = (build.guildTargets && typeof build.guildTargets === 'object')
    ? build.guildTargets as Record<string, number>
    : {};
  const hardRd = ctx.req.acquisition.hardMaxRd;
  if (!guildsAllowed(ctx) || (hardRd != null && hardRd < 415)) { build.guildTargets = {}; return; }
  for (const gid of Object.keys(guilds)) {
    if (!ctx.data.reference.guilds.some((g) => g.id === gid)) { delete guilds[gid]; continue; }
    const raw = Number(guilds[gid]);
    if (!Number.isFinite(raw) || raw < 0) { delete guilds[gid]; continue; }
    if (raw === 0) { guilds[gid] = 0; continue; }
    guilds[gid] = Math.max(1, Math.min(50, Math.round(raw)));
  }
  build.guildTargets = guilds;
}

function sanitizeRelics(build: Build, ctx: Ctx): void {
  const hardRd = ctx.req.acquisition.hardMaxRd;
  const rankCap = relicRankCap(ctx);
  if (rankCap <= 0 || (hardRd != null && hardRd < 65)) { build.relics = []; return; }
  const existing = Array.isArray(build.relics) ? build.relics : [];
  const usedRelics = new Set<string>();
  const usedBearers = new Set<number>();
  const kept: typeof build.relics = [];
  for (const r of existing) {
    if (!r || !r.relicId) continue;
    if (!ctx.index.relicById.has(r.relicId)) continue;
    if (usedRelics.has(r.relicId)) continue;
    if (typeof r.bearer !== 'number' || r.bearer < 0 || r.bearer >= MAX_PARTY || usedBearers.has(r.bearer)) continue;
    const rank = Math.max(1, Math.min(100, Math.min(rankCap, Math.round(r.rank || 1))));
    usedRelics.add(r.relicId);
    usedBearers.add(r.bearer);
    kept.push({ ...r, rank });
  }
  build.relics = kept;
}

function sanitizeSlotArtifact(slot: PartySlot, ctx: Ctx): void {
  ensureSlotShape(slot);
  const cfg = artifactTierConfig(ctx);
  const art = slot.artifact;
  if (art.typeId && !ctx.index.artifactTypeById.has(art.typeId)) art.typeId = null;
  art.tier = Math.max(1, Math.min(cfg.maxTier, Math.round(art.tier || 1)));
  if (art.extraUpgrade && (!extraUpgradeAllowed(ctx) || art.tier < cfg.netherTier)) art.extraUpgrade = false;
  if (art.tier < cfg.spellTier) art.spellSlotId = null;
  else if (art.spellSlotId && !ctx.index.spellById.has(art.spellSlotId)) art.spellSlotId = null;
  art.statSlots = art.statSlots.map((modId, i) => {
    if (!modId) return null;
    const mod = ctx.index.artModById.get(modId);
    if (!mod || mod.category !== 'stat' || art.tier < (cfg.statSlots[i] ?? 999)) return null;
    return modId;
  }) as [string | null, string | null, string | null];
  art.trickSlots = art.trickSlots.map((modId, i) => {
    if (!modId) return null;
    const mod = ctx.index.artModById.get(modId);
    if (!mod || mod.category !== 'trick' || art.tier < (cfg.trickSlots[i] ?? 999)) return null;
    return modId;
  }) as [string | null, string | null];
  if (slot.artifactTraitId && (!ctx.index.traitById.has(slot.artifactTraitId) || art.tier < cfg.traitTier)) {
    slot.artifactTraitId = null;
  }
  const nether = slot.nether;
  if (!Array.isArray(nether.traitIds) || nether.traitIds.length !== 3) {
    const cur = Array.isArray(nether.traitIds) ? nether.traitIds : [];
    nether.traitIds = [cur[0] ?? null, cur[1] ?? null, cur[2] ?? null];
  }
  if (!Array.isArray(nether.spellIds) || nether.spellIds.length !== 3) {
    const cur = Array.isArray(nether.spellIds) ? nether.spellIds : [];
    nether.spellIds = [cur[0] ?? null, cur[1] ?? null, cur[2] ?? null];
  }
  const maxTraits = Math.max(0, ctx.data.rules.netherStoneRules.maxTraits ?? 3);
  const maxSpells = Math.max(0, ctx.data.rules.netherStoneRules.maxSpells ?? 3);
  const maxExtraGemSlots = Math.max(0, ctx.data.rules.netherStoneRules.estimatedMaxSpellSlots || 8);
  const capNetherIds = (ids: (string | null)[], max: number): (string | null)[] => {
    let kept = 0;
    return ids.map((id) => {
      if (!id) return null;
      kept += 1;
      return kept <= max ? id : null;
    });
  };
  nether.traitIds = capNetherIds(
    nether.traitIds.map((tid) => (tid && ctx.index.traitById.has(tid) ? tid : null)),
    maxTraits,
  ) as [string | null, string | null, string | null];
  nether.spellIds = capNetherIds(
    nether.spellIds.map((sid) => (sid && ctx.index.spellById.has(sid) ? sid : null)),
    maxSpells,
  );
  nether.rarity = Number.isFinite(nether.rarity) ? Math.max(0, nether.rarity) : 0;
  const extraSlots = Number.isFinite(nether.extraGemSlots) ? Math.round(nether.extraGemSlots) : 0;
  nether.extraGemSlots = Math.max(0, Math.min(maxExtraGemSlots, extraSlots));
  if (!artifactReadyForNether(slot, ctx)) {
    // An unusable Nether Slot cannot retain blueprint content: validateBuild treats any content as locked.
    nether.enabled = false;
    nether.rarity = 0;
    nether.traitIds = [null, null, null];
    nether.spellIds = nether.spellIds.map(() => null);
    nether.extraGemSlots = 0;
  }
}

function allowedGemSlotsForSlot(build: Build, slotIndex: number, ctx: Ctx): number {
  return gemSlotLimit(build, slotIndex, ctx.data, ctx.index);
}

function sanitizeSlotGems(slot: PartySlot, ctx: Ctx, build: Build, slotIndex: number): void {
  ensureSlotShape(slot);
  const maxTier = gemTierCap(ctx);
  slot.gems = slot.gems.map((g) => {
    const gem = g ?? { spellId: null, tier: 1, propertyIds: [null, null, null] };
    if (!Array.isArray(gem.propertyIds)) gem.propertyIds = [null, null, null];
    while (gem.propertyIds.length < 3) gem.propertyIds.push(null);
    if (gem.propertyIds.length > 3) gem.propertyIds = gem.propertyIds.slice(0, 3);
    if (!Number.isFinite(gem.tier)) gem.tier = 1;
    gem.tier = Math.max(1, Math.min(maxTier, Math.round(gem.tier || 1)));
    if (gem.spellId && !ctx.index.spellById.has(gem.spellId)) gem.spellId = null;
    const allowed = propSlotsForTier(gem.tier);
    for (let pi = allowed; pi < 3; pi += 1) gem.propertyIds[pi] = null;
    const seen = new Set<string>();
    for (let pi = 0; pi < 3; pi += 1) {
      const pid = gem.propertyIds[pi];
      if (!pid) continue;
      if (!ctx.index.gemPropById.has(pid) || seen.has(pid)) gem.propertyIds[pi] = null;
      else seen.add(pid);
    }
    return gem;
  });
  const allowed = allowedGemSlotsForSlot(build, slotIndex, ctx);
  if (slot.gems.length > allowed) slot.gems = slot.gems.slice(0, allowed);
}

interface SanitizeLegalityOptions {
  /** Trim duplicate signature creatures (source/initial repair). Search mutations keep duplicates so legality rejects them instead of silently altering other slots. */
  trimSignatureDuplicates?: boolean;
  /** Insert the active specialization's signature creature into the first available empty slot when absent. */
  autoInsertSignature?: boolean;
}

function trimDuplicateSignatureCreatures(build: Build, ctx: Ctx): void {
  if (ctx.signatureIds.size === 0) return;
  const isSignature = (id: string | null | undefined): id is string => !!id && ctx.signatureIds.has(id);
  const seen = new Set<string>();
  for (const slot of build.party) {
    const primary = slot.creatureId;
    if (isSignature(primary)) {
      if (seen.has(primary)) {
        const fusion = slot.fusionId;
        const canPromote = !!fusion && fusion !== primary
          && ctx.index.creatureById.has(fusion)
          && (!isSignature(fusion) || !seen.has(fusion));
        if (canPromote) {
          slot.creatureId = fusion;
          slot.fusionId = null;
          if (isSignature(fusion)) seen.add(fusion);
        } else {
          slot.creatureId = null;
          slot.fusionId = null;
        }
      } else {
        seen.add(primary);
      }
    }
    const fusion = slot.fusionId;
    if (isSignature(fusion)) {
      if (fusion === slot.creatureId || seen.has(fusion)) slot.fusionId = null;
      else seen.add(fusion);
    }
  }
}

function ensureSignatureCreature(build: Build, ctx: Ctx): void {
  const signatureId = signatureCreatureIdForSpec(ctx, build.specializationId);
  if (!signatureId) return;
  if (partyHasCreature(build.party, signatureId)) return;
  if (ctx.bannedCreatureIds.has(signatureId)) return;
  const creature = ctx.index.creatureById.get(signatureId);
  if (!creature || !creature.baseStats || !creatureAllowedByCaps(ctx, creature)) return;
  for (let i = 0; i < MAX_PARTY; i += 1) {
    const slot = build.party[i];
    if (!slot || slot.creatureId) continue;
    if (lockAt(ctx, 'creature', i) || lockAt(ctx, 'fusion', i)) continue;
    slot.creatureId = signatureId;
    slot.fusionId = null;
    return;
  }
}

function sanitizeBuildLegality(build: Build, ctx: Ctx, options: SanitizeLegalityOptions = {}): void {
  const trimSignatureDuplicates = options.trimSignatureDuplicates !== false;
  const autoInsertSignature = options.autoInsertSignature !== false;
  normalizeParty(build);
  if (build.specializationId && !ctx.index.specById.has(build.specializationId)) {
    build.specializationId = null;
  }
  for (const slot of build.party) {
    ensureSlotShape(slot);
    if (slot.creatureId && !ctx.index.creatureById.has(slot.creatureId)) slot.creatureId = null;
    if (slot.fusionId && !ctx.index.creatureById.has(slot.fusionId)) slot.fusionId = null;
    if (!slot.creatureId) slot.fusionId = null;
    if (slot.fusionId && slot.fusionId === slot.creatureId) slot.fusionId = null;
  }
  if (trimSignatureDuplicates) trimDuplicateSignatureCreatures(build, ctx);
  if (autoInsertSignature) ensureSignatureCreature(build, ctx);
  // Perks/party/traits affect gem capacity, so sanitize perks and every slot's
  // Artifact/Nether content before trimming any slot's gems. A locked Artifact
  // trait or Nether trait on one slot can otherwise be cleared after another
  // slot's gems were already validated against the old capacity.
  sanitizePerks(build, ctx);
  sanitizeCardsGuilds(build, ctx);
  sanitizeRelics(build, ctx);
  for (const slot of build.party) {
    sanitizeSlotArtifact(slot, ctx);
  }
  for (let i = 0; i < build.party.length; i += 1) {
    sanitizeSlotGems(build.party[i]!, ctx, build, i);
  }
}

/* -------------------------------------------------------------------------- */
/* Default gear values (modeled picks only)                                   */
/* -------------------------------------------------------------------------- */

const STAT_MOD_ID: Record<string, string> = {
  health: 'artmod:health', attack: 'artmod:attack', intelligence: 'artmod:intelligence', defense: 'artmod:defense', speed: 'artmod:speed',
};

const GEM_DEFAULT_PROP_IDS = ['gemprop:increaseddamage', 'gemprop:defensepenetration', 'gemprop:castsonextraenemy'];

function isBannedArtifactType(ctx: Ctx, id: string | null | undefined): boolean {
  return !!id && ctx.bannedArtifactTypes.has(id);
}

function allowedArtifactTypes(ctx: Ctx): string[] {
  return ctx.artifactTypes.map((t) => t.id).filter((id) => !isBannedArtifactType(ctx, id));
}

function defaultArtifactType(ctx: Ctx, slot: PartySlot): string | null {
  const role = roleStat(slot, ctx.index);
  const preferred = role === 'intelligence' ? 'staff' : 'sword';
  const allowed = allowedArtifactTypes(ctx);
  if (allowed.includes(preferred)) return preferred;
  return allowed[0] ?? null;
}

function defaultTrickMods(ctx: Ctx, role: 'intelligence' | 'attack', tickSlots: number[]): (string | null)[] {
  const modeled = new Set(ctx.trickMods.map((m) => m.id));
  const first = role === 'intelligence' ? 'artmod:spellpotency' : 'artmod:attackdamage';
  const second = 'artmod:damagereduction';
  return [0, 1].map((i) => {
    if ((tickSlots[i] ?? 999) === 999) return null;
    const want = i === 0 ? first : second;
    if (modeled.has(want)) return want;
    return ctx.trickMods[i]?.id ?? ctx.trickMods[0]?.id ?? null;
  });
}

function defaultGemProperties(ctx: Ctx, tier: number): (string | null)[] {
  const allowed = propSlotsForTier(tier);
  const modeled = new Set(ctx.gemProps.map((p) => p.id));
  const props: (string | null)[] = [null, null, null];
  let pi = 0;
  for (const want of GEM_DEFAULT_PROP_IDS) {
    if (pi >= allowed) break;
    if (modeled.has(want)) props[pi] = want;
    else if (ctx.gemProps[pi]) props[pi] = ctx.gemProps[pi].id;
    pi += 1;
  }
  // Prefer the ranked modeled property list; keeps defaults aligned with the top search set.
  const ranked = ctx.gemProps.slice(0, allowed).map((p) => p.id);
  if (ranked.length > 0) {
    const out: (string | null)[] = [null, null, null];
    for (let i = 0; i < allowed; i += 1) out[i] = ranked[i] ?? props[i] ?? null;
    return out;
  }
  return props;
}

function fillArtifactSlot(slot: PartySlot, ctx: Ctx, forcedTypeId: string | null = null): void {
  if (!slotFilled(slot)) return;
  const cfg = artifactTierConfig(ctx);
  const tier = Math.min(cfg.maxTier, Math.max(1, ctx.gear.artifactTier));
  const extra = ctx.gear.extraUpgrade && extraUpgradeAllowed(ctx) && tier >= cfg.netherTier;
  const typeId = forcedTypeId && !isBannedArtifactType(ctx, forcedTypeId)
    ? forcedTypeId
    : defaultArtifactType(ctx, slot);
  slot.artifact.typeId = typeId;
  slot.artifact.tier = tier;
  slot.artifact.extraUpgrade = extra;
  const role = roleStat(slot, ctx.index);
  const statSlots: (string | null)[] = [null, null, null];
  const primaryMod = STAT_MOD_ID[role] ?? 'artmod:intelligence';
  for (let i = 0; i < 3; i += 1) {
    if (tier >= (cfg.statSlots[i] ?? 999) && ctx.statMods.some((m) => m.id === primaryMod)) statSlots[i] = primaryMod;
  }
  slot.artifact.statSlots = statSlots;
  slot.artifact.trickSlots = defaultTrickMods(ctx, role, cfg.trickSlots) as [string | null, string | null];
  const spell = tier >= cfg.spellTier ? ctx.topSpellsAll[0] : null;
  slot.artifact.spellSlotId = spell && !ctx.bannedSpellIds.has(spell.id) ? spell.id : null;
  const nether = slot.nether;
  if (extra && netherAllowed(ctx)) {
    nether.enabled = true;
    nether.rarity = nether.rarity || 0;
    nether.extraGemSlots = nether.extraGemSlots || 0;
  } else {
    nether.enabled = false;
    nether.traitIds = [null, null, null];
  }
}

function upgradeArtifactSlot(slot: PartySlot, ctx: Ctx): void {
  if (!slotFilled(slot)) return;
  const cfg = artifactTierConfig(ctx);
  const art = slot.artifact;
  ensureSlotShape(slot);
  const type = art.typeId ? ctx.index.artifactTypeById.get(art.typeId) : null;
  if (!type || isBannedArtifactType(ctx, art.typeId)) return;
  const targetTier = Math.min(cfg.maxTier, Math.max(1, ctx.gear.artifactTier));
  const targetExtra = ctx.gear.extraUpgrade && extraUpgradeAllowed(ctx) && targetTier >= cfg.netherTier;
  art.tier = Math.min(cfg.maxTier, Math.max(art.tier || 1, targetTier));
  if (targetExtra) art.extraUpgrade = true;
  if (art.tier < cfg.netherTier || !extraUpgradeAllowed(ctx)) art.extraUpgrade = false;
  const role = roleStat(slot, ctx.index);
  const statSlots = [...art.statSlots] as (string | null)[];
  const primaryMod = STAT_MOD_ID[role] ?? 'artmod:intelligence';
  for (let i = 0; i < 3; i += 1) {
    if (!statSlots[i] && art.tier >= (cfg.statSlots[i] ?? 999) && ctx.statMods.some((m) => m.id === primaryMod)) statSlots[i] = primaryMod;
  }
  art.statSlots = statSlots as [string | null, string | null, string | null];
  const trickDefaults = defaultTrickMods(ctx, role, cfg.trickSlots);
  const trickSlots = [...art.trickSlots] as (string | null)[];
  for (let i = 0; i < 2; i += 1) {
    if (!trickSlots[i] && art.tier >= (cfg.trickSlots[i] ?? 999) && trickDefaults[i]) trickSlots[i] = trickDefaults[i];
  }
  art.trickSlots = trickSlots as [string | null, string | null];
  if (art.tier >= cfg.spellTier && !art.spellSlotId && ctx.topSpellsAll[0]) {
    art.spellSlotId = ctx.topSpellsAll[0].id;
  }
  if (artifactReadyForNether(slot, ctx) && netherAllowed(ctx)) slot.nether.enabled = true;
  else if (!netherAllowed(ctx)) {
    slot.nether.enabled = false;
    slot.nether.traitIds = [null, null, null];
  }
}

function repairArtifactSlot(slot: PartySlot, ctx: Ctx): void {
  if (!slotFilled(slot)) return;
  const cfg = artifactTierConfig(ctx);
  const art = slot.artifact;
  ensureSlotShape(slot);
  const type = art.typeId ? ctx.index.artifactTypeById.get(art.typeId) : null;
  if (!type || (ctx.req.gearPolicy === 'free' && isBannedArtifactType(ctx, art.typeId))) {
    if (ctx.req.gearPolicy === 'free') fillArtifactSlot(slot, ctx);
    return;
  }
  if (ctx.req.gearPolicy === 'upgrade') upgradeArtifactSlot(slot, ctx);
  if (artifactReadyForNether(slot, ctx) && ctx.req.gearPolicy !== 'keep') slot.nether.enabled = true;
  void cfg;
}

function fillArtsInitial(build: Build, ctx: Ctx): void {
  const requiredTypes = ctx.requiredArtifactTypes.filter((id) => !isBannedArtifactType(ctx, id));
  const requiredQueue = [...requiredTypes];
  for (let i = 0; i < build.party.length; i += 1) {
    const slot = build.party[i];
    if (!slotFilled(slot)) continue;
    if (!canEditGear(ctx, i, 'artifact', 'artifacts')) continue;
    if (ctx.req.gearPolicy === 'free') {
      const forced = requiredQueue.shift() ?? null;
      fillArtifactSlot(slot, ctx, forced);
    } else if (ctx.req.gearPolicy === 'upgrade') {
      upgradeArtifactSlot(slot, ctx);
    }
  }
}

function repairArts(build: Build, ctx: Ctx): void {
  for (let i = 0; i < build.party.length; i += 1) {
    const slot = build.party[i];
    if (!slotFilled(slot)) continue;
    if (!canEditGear(ctx, i, 'artifact', 'artifacts')) continue;
    repairArtifactSlot(slot, ctx);
  }
}

function classSpellsFor(ctx: Ctx, klass: string): Spell[] {
  const list = ctx.topSpellsByClass.get(klass) ?? [];
  return list.filter((s) => !ctx.bannedSpellIds.has(s.id));
}

function fillGemSlot(slot: PartySlot, ctx: Ctx): void {
  if (!slotFilled(slot)) return;
  const tier = Math.min(gemTierCap(ctx), Math.max(1, ctx.gear.gemTier));
  const klass = effectiveClass(slot, ctx.index);
  const spells = classSpellsFor(ctx, klass).slice(0, 3);
  slot.gems = [0, 1, 2].map((gi) => {
    const sp = spells[gi];
    if (!sp) return { spellId: null, tier: 1, propertyIds: [null, null, null] as (string | null)[] };
    return { spellId: sp.id, tier, propertyIds: defaultGemProperties(ctx, tier) };
  });
}

function repairGemSlotFree(slot: PartySlot, ctx: Ctx, build: Build, slotIndex: number): void {
  if (!slotFilled(slot)) return;
  if (!Array.isArray(slot.gems) || slot.gems.length === 0 || slot.gems.every((g) => !g.spellId)) {
    fillGemSlot(slot, ctx);
    return;
  }
  sanitizeSlotGems(slot, ctx, build, slotIndex);
  const klass = effectiveClass(slot, ctx.index);
  const classSpells = classSpellsFor(ctx, klass);
  const usedSpells = new Set<string>();
  for (let gi = 0; gi < slot.gems.length; gi += 1) {
    const gem = slot.gems[gi];
    if (!gem) continue;
    const allowedProps = propSlotsForTier(gem.tier);
    if (gem.spellId && allowedProps > 0) {
      const defaults = defaultGemProperties(ctx, gem.tier);
      for (let pi = 0; pi < allowedProps; pi += 1) {
        if (!gem.propertyIds[pi]) gem.propertyIds[pi] = defaults[pi] ?? null;
      }
    }
    if (!gem.spellId) continue;
    const spell = ctx.index.spellById.get(gem.spellId);
    if (!spell) { gem.spellId = null; continue; }
    const mismatch = !gemClassPermission(build, slotIndex, spell, ctx.data, ctx.index, gem).allowed;
    const duplicate = usedSpells.has(gem.spellId);
    if (mismatch || duplicate) {
      const replacement = classSpells.find((sp) => !usedSpells.has(sp.id));
      if (replacement) gem.spellId = replacement.id;
      else if (duplicate) gem.spellId = null;
    }
    if (gem.spellId) usedSpells.add(gem.spellId);
  }
  if (slot.gems.every((g) => !g.spellId)) fillGemSlot(slot, ctx);
}

function upgradeGemSlot(slot: PartySlot, ctx: Ctx, build: Build, slotIndex: number): void {
  if (!slotFilled(slot)) return;
  if (!Array.isArray(slot.gems) || slot.gems.length === 0) return;
  sanitizeSlotGems(slot, ctx, build, slotIndex);
  const targetTier = Math.min(gemTierCap(ctx), Math.max(1, ctx.gear.gemTier));
  for (const gem of slot.gems) {
    if (!gem.spellId) continue;
    gem.tier = Math.max(gem.tier || 1, targetTier);
    const allowed = propSlotsForTier(gem.tier);
    const defaults = defaultGemProperties(ctx, gem.tier);
    for (let pi = 0; pi < allowed; pi += 1) {
      if (!gem.propertyIds[pi]) gem.propertyIds[pi] = defaults[pi] ?? null;
    }
  }
}

function repairGemSlot(slot: PartySlot, ctx: Ctx, build: Build, slotIndex: number): void {
  if (!slotFilled(slot)) return;
  ensureSlotShape(slot);
  if (ctx.req.gearPolicy === 'upgrade') {
    upgradeGemSlot(slot, ctx, build, slotIndex);
  } else if (ctx.req.gearPolicy === 'free') {
    repairGemSlotFree(slot, ctx, build, slotIndex);
  }
}

function fillGemsInitial(build: Build, ctx: Ctx): void {
  for (let i = 0; i < build.party.length; i += 1) {
    const slot = build.party[i];
    if (!slotFilled(slot)) continue;
    if (!canEditGear(ctx, i, 'gems', 'gems')) continue;
    if (ctx.req.gearPolicy === 'free') fillGemSlot(slot, ctx);
    else if (ctx.req.gearPolicy === 'upgrade') upgradeGemSlot(slot, ctx, build, i);
  }
}

function repairGems(build: Build, ctx: Ctx): void {
  for (let i = 0; i < build.party.length; i += 1) {
    const slot = build.party[i];
    if (!slotFilled(slot)) continue;
    if (!canEditGear(ctx, i, 'gems', 'gems')) continue;
    repairGemSlot(slot, ctx, build, i);
  }
}

function gemSpellClass(gem: { spellId: string | null; propertyIds: (string | null)[] }, ctx: Ctx): string | null {
  const spell = gem.spellId ? ctx.index.spellById.get(gem.spellId) : null;
  if (!spell) return null;
  let swapped: string | null = null;
  for (const pid of gem.propertyIds || []) {
    if (!pid) continue;
    const prop = ctx.index.gemPropById.get(pid);
    if (!prop) continue;
    switch (prop.key) {
      case 'SWAPCHAOS': swapped = 'Chaos'; break;
      case 'SWAPDEATH': swapped = 'Death'; break;
      case 'SWAPLIFE': swapped = 'Life'; break;
      case 'SWAPSORCERY':
      case 'SWAPSWAPSORCERY': swapped = 'Sorcery'; break;
      case 'SWAPNATURE': swapped = 'Nature'; break;
      default: break;
    }
  }
  return swapped ?? spell.klass ?? null;
}

function traitAlreadyInParty(build: Build, traitId: string, ctx: Ctx): boolean {
  for (const slot of build.party) {
    if (!slotFilled(slot)) continue;
    const primary = ctx.index.creatureById.get(slot.creatureId!);
    if (primary && primary.traitId === traitId) return true;
    const partner = slot.fusionId ? ctx.index.creatureById.get(slot.fusionId) : null;
    if (partner && partner.traitId === traitId) return true;
    if (slot.artifactTraitId === traitId) return true;
    if (slot.nether?.enabled && (slot.nether.traitIds || []).includes(traitId)) return true;
  }
  return false;
}

function traitPresentInParty(build: Build, traitId: string, ctx: Ctx): boolean {
  return traitAlreadyInParty(build, traitId, ctx);
}

function nextBestTrait(build: Build, ctx: Ctx, exclude: Set<string>): Trait | null {
  for (const t of ctx.traitPool) {
    if (exclude.has(t.id)) continue;
    if (ctx.bannedTraitIds.has(t.id)) continue;
    if (!traitUsable(ctx, t.id)) continue;
    if (traitAlreadyInParty(build, t.id, ctx)) continue;
    return t;
  }
  return null;
}

function traitUsable(ctx: Ctx, traitId: string | null | undefined): boolean {
  if (!traitId) return false;
  const t = ctx.index.traitById.get(traitId);
  if (!t) return false;
  if (ctx.bannedTraitIds.has(traitId)) return false;
  if (ctx.requiredTraitIds.includes(traitId)) return true;
  return isModeled(analyzeTrait(t)) && isTraitSimulationSafe(t, ctx.data, ctx.index);
}

type TraitTarget =
  | { slot: PartySlot; kind: 'artifact' }
  | { slot: PartySlot; kind: 'nether'; index: number };

function assignTraitTarget(target: TraitTarget, traitId: string): void {
  if (target.kind === 'artifact') target.slot.artifactTraitId = traitId;
  else target.slot.nether.traitIds[target.index] = traitId;
}

function currentTraitAt(target: TraitTarget): string | null {
  return target.kind === 'artifact' ? target.slot.artifactTraitId : target.slot.nether.traitIds[target.index];
}

function freeTraitTargets(build: Build, ctx: Ctx): TraitTarget[] {
  const out: TraitTarget[] = [];
  const cfg = artifactTierConfig(ctx);
  for (let i = 0; i < build.party.length; i += 1) {
    const slot = build.party[i];
    if (!slotFilled(slot)) continue;
    if (!canEditGear(ctx, i, 'traits', 'traits')) continue;
    const art = slot.artifact;
    if (art.tier >= cfg.traitTier && !slot.artifactTraitId) out.push({ slot, kind: 'artifact' });
    if (artifactReadyForNether(slot, ctx) && slot.nether?.enabled) {
      for (let ni = 0; ni < 3; ni += 1) {
        if (!slot.nether.traitIds[ni]) out.push({ slot, kind: 'nether', index: ni });
      }
    }
  }
  return out;
}

function replaceableTraitTargets(build: Build, ctx: Ctx, protectedTraits: Set<string>): TraitTarget[] {
  const out: TraitTarget[] = [];
  const cfg = artifactTierConfig(ctx);
  for (let i = 0; i < build.party.length; i += 1) {
    const slot = build.party[i];
    if (!slotFilled(slot)) continue;
    if (!canEditGear(ctx, i, 'traits', 'traits')) continue;
    if (slot.artifactTraitId && !protectedTraits.has(slot.artifactTraitId) && slot.artifact.tier >= cfg.traitTier) {
      out.push({ slot, kind: 'artifact' });
    }
    if (artifactReadyForNether(slot, ctx) && slot.nether?.enabled) {
      for (let ni = 0; ni < 3; ni += 1) {
        const tid = slot.nether.traitIds[ni];
        if (tid && !protectedTraits.has(tid)) out.push({ slot, kind: 'nether', index: ni });
      }
    }
  }
  return out;
}

function fillTraits(build: Build, ctx: Ctx, phase: 'initial' | 'repair'): void {
  if (!moveEnabled(ctx, 'traits')) return;
  if (ctx.req.gearPolicy === 'keep') return;
  const cfg = artifactTierConfig(ctx);
  // Clear unmodeled / banned incumbents under Optimize freely so inert picks are not kept.
  if (ctx.req.gearPolicy === 'free') {
    for (let i = 0; i < build.party.length; i += 1) {
      const slot = build.party[i];
      if (!slotFilled(slot) || !canEditGear(ctx, i, 'traits', 'traits')) continue;
      if (slot.artifactTraitId && !traitUsable(ctx, slot.artifactTraitId) && !ctx.requiredTraitIds.includes(slot.artifactTraitId)) {
        slot.artifactTraitId = null;
      }
      if (slot.nether?.enabled) {
        slot.nether.traitIds = slot.nether.traitIds.map((tid) => {
          if (!tid) return null;
          if (!traitUsable(ctx, tid) && !ctx.requiredTraitIds.includes(tid)) return null;
          return tid;
        }) as [string | null, string | null, string | null];
      }
    }
  }
  for (let i = 0; i < build.party.length; i += 1) {
    const slot = build.party[i];
    if (!slotFilled(slot)) continue;
    if (!canEditGear(ctx, i, 'traits', 'traits')) continue;
    if (slot.artifact.tier < cfg.traitTier) slot.artifactTraitId = null;
    if (artifactReadyForNether(slot, ctx) && netherAllowed(ctx)) {
      slot.nether.enabled = true;
      if (!Array.isArray(slot.nether.traitIds) || slot.nether.traitIds.length !== 3) slot.nether.traitIds = [null, null, null];
    } else {
      slot.nether.enabled = false;
      slot.nether.traitIds = [null, null, null];
      if (ctx.caps) {
        slot.nether.spellIds = [null, null, null];
        slot.nether.extraGemSlots = 0;
        slot.nether.rarity = 0;
      }
    }
  }
  const required = ctx.requiredTraitIds.filter((id) => !ctx.bannedTraitIds.has(id));
  const requiredSet = new Set(required);
  for (const rt of required) {
    if (traitPresentInParty(build, rt, ctx)) continue;
    const free = freeTraitTargets(build, ctx);
    if (free.length > 0) { assignTraitTarget(free[0], rt); continue; }
    if (ctx.req.gearPolicy === 'free') {
      const replaceable = replaceableTraitTargets(build, ctx, requiredSet);
      if (replaceable.length > 0) { assignTraitTarget(replaceable[0], rt); continue; }
    }
    const t = ctx.index.traitById.get(rt);
    addWarning(ctx, `Required trait could not be placed legally: ${t?.name ?? rt}`);
  }
  const emptyExclude = new Set<string>();
  for (let i = 0; i < build.party.length; i += 1) {
    const slot = build.party[i];
    if (!slotFilled(slot) || !canEditGear(ctx, i, 'traits', 'traits')) continue;
    if (slot.artifact.tier >= cfg.traitTier && !slot.artifactTraitId) {
      const t = nextBestTrait(build, ctx, emptyExclude);
      if (t) slot.artifactTraitId = t.id;
    }
    if (artifactReadyForNether(slot, ctx) && slot.nether?.enabled) {
      for (let ni = 0; ni < 3; ni += 1) {
        if (slot.nether.traitIds[ni]) continue;
        const t = nextBestTrait(build, ctx, emptyExclude);
        if (!t) break;
        slot.nether.traitIds[ni] = t.id;
      }
    }
  }
  void phase;
}

function eligibleRelicIds(ctx: Ctx): string[] {
  const out: string[] = [];
  const rank = clampRelicRank(ctx, ctx.gear.relicRank) || 1;
  for (const r of ctx.allRelics) {
    if (ctx.bannedRelicIds.has(r.id)) continue;
    const required = ctx.requiredRelicIds.includes(r.id);
    if (!required && !isRelicSimulationSafe(r, ctx.data, ctx.index, rank)) continue;
    out.push(r.id);
  }
  return out;
}

function fillRelics(build: Build, ctx: Ctx, phase: 'initial' | 'repair'): void {
  const hardRd = ctx.req.acquisition.hardMaxRd;
  const rankCap = relicRankCap(ctx);
  if (rankCap <= 0 || (hardRd != null && hardRd < 65)) { build.relics = []; return; }
  if (!moveEnabled(ctx, 'relics') || ctx.req.gearPolicy === 'keep') {
    sanitizeRelics(build, ctx);
    return;
  }
  // Benchmark gear assumption = NO Relics (switch Gear assumed to Max gear to optimize Relics).
  if (ctx.gear.relicRank <= 0) {
    build.relics = [];
    return;
  }
  const targetRank = clampRelicRank(ctx, ctx.gear.relicRank);
  if (ctx.req.gearPolicy === 'upgrade') {
    // Preserve identities/bearers; raise ranks on unlocked slots.
    const existing = Array.isArray(build.relics) ? build.relics : [];
    build.relics = existing.map((r) => {
      if (!r || !r.relicId || !ctx.index.relicById.has(r.relicId)) return r;
      const locked = typeof r.bearer === 'number' && relicSlotLocked(ctx, r.bearer);
      return {
        ...r,
        rank: locked ? Math.max(1, Math.min(rankCap, r.rank || 1)) : Math.max(r.rank || 1, targetRank),
      };
    });
    sanitizeRelics(build, ctx);
    return;
  }
  // Free policy
  const original = deepClone(Array.isArray(build.relics) ? build.relics : []);
  const usedRelics = new Set<string>();
  const usedBearers = new Set<number>();
  const kept: typeof build.relics = [];
  // Preserve locked-bearer relic plans.
  for (const r of original) {
    if (!r || !r.relicId || !ctx.index.relicById.has(r.relicId)) continue;
    if (typeof r.bearer !== 'number' || r.bearer < 0 || r.bearer >= MAX_PARTY) continue;
    if (!relicSlotLocked(ctx, r.bearer)) continue;
    if (usedBearers.has(r.bearer) || usedRelics.has(r.relicId)) continue;
    usedBearers.add(r.bearer);
    usedRelics.add(r.relicId);
    kept.push({ ...r, rank: Math.max(1, Math.min(100, Math.min(rankCap, r.rank || 1))) });
  }
  if (phase === 'repair') {
    // Preserve incumbent legal relics on unlocked bearers, repairing only missing/invalid ones.
    for (const r of original) {
      if (!r || !r.relicId || !ctx.index.relicById.has(r.relicId)) continue;
      if (ctx.bannedRelicIds.has(r.relicId)) continue;
      if (typeof r.bearer !== 'number' || r.bearer < 0 || r.bearer >= MAX_PARTY) continue;
      if (usedBearers.has(r.bearer) || usedRelics.has(r.relicId)) continue;
      usedBearers.add(r.bearer);
      usedRelics.add(r.relicId);
      kept.push({ ...r, rank: Math.max(1, Math.min(100, Math.min(rankCap, r.rank || 1))) });
    }
  }
  let pi = 0;
  const nextId = (slotIdx: number) => {
    let rid = `relic_opt_${slotIdx}`;
    let suffix = 1;
    while (kept.some((r) => r.id === rid)) { rid = `relic_opt_${slotIdx}_${suffix}`; suffix += 1; }
    return rid;
  };
  // Required relics first.
  for (const rr of ctx.requiredRelicIds) {
    if (ctx.bannedRelicIds.has(rr) || usedRelics.has(rr)) continue;
    if (!ctx.index.relicById.has(rr)) continue;
    let targetSlot = -1;
    for (let i = 0; i < build.party.length; i += 1) {
      if (!slotFilled(build.party[i])) continue;
      if (usedBearers.has(i) || relicSlotLocked(ctx, i)) continue;
      targetSlot = i;
      break;
    }
    if (targetSlot < 0) {
      // Replace a non-required relic on an unlocked bearer if all are taken.
      const replaceIdx = kept.findIndex((r) => r.bearer != null && !relicSlotLocked(ctx, r.bearer) && !ctx.requiredRelicIds.includes(r.relicId ?? ''));
      if (replaceIdx >= 0) {
        const old = kept[replaceIdx];
        usedBearers.delete(old.bearer as number);
        usedRelics.delete(old.relicId as string);
        kept.splice(replaceIdx, 1);
        for (let i = 0; i < build.party.length; i += 1) {
          if (!slotFilled(build.party[i]) || usedBearers.has(i) || relicSlotLocked(ctx, i)) continue;
          targetSlot = i; break;
        }
      }
    }
    if (targetSlot >= 0) {
      usedBearers.add(targetSlot);
      usedRelics.add(rr);
      kept.push({ id: nextId(targetSlot), relicId: rr, bearer: targetSlot, rank: targetRank });
      pi += 1;
    }
  }
  // Fill remaining filled unlocked bearer slots with role-matched modeled relics.
  for (let i = 0; i < build.party.length; i += 1) {
    const slot = build.party[i];
    if (!slotFilled(slot) || usedBearers.has(i) || relicSlotLocked(ctx, i)) continue;
    const role = roleStat(slot, ctx.index);
    const statName = role === 'intelligence' ? 'Intelligence' : 'Attack';
    let choices = (ctx.relicsByStat.get(statName) ?? []).filter((r) => !usedRelics.has(r.id) && !ctx.bannedRelicIds.has(r.id) && isRelicSimulationSafe(r, ctx.data, ctx.index, targetRank));
    if (choices.length === 0) choices = ctx.allRelics.filter((r) => !usedRelics.has(r.id) && !ctx.bannedRelicIds.has(r.id) && isRelicSimulationSafe(r, ctx.data, ctx.index, targetRank));
    const relic = choices[0];
    if (!relic) break;
    usedRelics.add(relic.id);
    usedBearers.add(i);
    kept.push({ id: nextId(i), relicId: relic.id, bearer: i, rank: targetRank });
    pi += 1;
  }
  build.relics = kept;
  void pi;
}

function fillPerks(build: Build, ctx: Ctx, phase: 'initial' | 'repair'): void {
  sanitizePerks(build, ctx);
  if (!moveEnabled(ctx, 'perks') || ctx.req.gearPolicy === 'keep') return;
  const hardRd = ctx.req.acquisition.hardMaxRd;
  const spec = build.specializationId ? ctx.index.specById.get(build.specializationId) ?? null : null;
  const required = ctx.requiredPerkIds.filter((id) => !ctx.bannedPerkIds.has(id));
  const ascensionOk = ascensionAllowed(ctx);
  const anointmentsOk = anointmentsAllowed(ctx);
  const positionalInert = inertPositionalPerkIds(build, ctx.data);
  const isInert = (pid: string) => positionalInert.has(pid) && !required.includes(pid);
  if (ctx.req.gearPolicy === 'free') {
    if (phase === 'initial') {
      build.perkRanks = {};
      if (spec) {
        for (const p of specPerks(build, ctx.data)) {
          if (ctx.bannedPerkIds.has(p.id)) continue;
          if (p.ascension && !ascensionOk) continue;
          if (isInert(p.id)) continue;
          const maxRank = Math.max(1, p.ranks || 1);
          const model = analyzePerk(p, maxRank);
          const req = required.includes(p.id);
          if ((req || (isModeled(model) && perkHeuristic(model) > 0))) {
            build.perkRanks[p.id] = maxRank;
          }
        }
      }
    } else {
      // Repair: keep valid ranks; add required modeled spec perks if missing.
      if (spec) {
        for (const p of specPerks(build, ctx.data)) {
          if (ctx.bannedPerkIds.has(p.id)) continue;
          if (p.ascension && !ascensionOk) continue;
          if (isInert(p.id)) continue;
          if ((build.perkRanks[p.id] ?? 0) > 0) continue;
          const req = required.includes(p.id);
          const model = analyzePerk(p, Math.max(1, p.ranks || 1));
          if (req || (isModeled(model) && perkHeuristic(model) > 0)) {
            if (!required.includes(p.id) && phase === 'repair' && Object.keys(build.perkRanks).length > 0) continue;
            build.perkRanks[p.id] = Math.max(1, p.ranks || 1);
          }
        }
      }
    }
    if (!anointmentsOk || (hardRd != null && hardRd < 415)) {
      build.anointments = [];
      sanitizePerks(build, ctx);
      return;
    }
    if (phase === 'initial') build.anointments = [];
    const existingAn = new Set(build.anointments || []);
    const ownedSpec = new Set(Object.entries(build.perkRanks || {}).filter(([, r]) => r > 0).map(([id]) => id));
    const cap = Math.max(0, anointmentCap(build, ctx.data));
    const result: string[] = [];
    const add = (pid: string) => {
      if (result.length >= cap || result.includes(pid)) return;
      if (isInert(pid)) return;
      const p = ctx.index.perkById.get(pid);
      if (!p || !p.anointmentEligible || ctx.bannedPerkIds.has(pid)) return;
      result.push(pid);
    };
    for (const pid of required) {
      if (ownedSpec.has(pid)) continue;
      add(pid);
    }
    for (const pid of build.anointments || []) add(pid);
    for (const p of ctx.topPerks) {
      if (result.length >= cap) break;
      if (ownedSpec.has(p.id)) continue;
      add(p.id);
    }
    build.anointments = result.slice(0, cap);
    sanitizePerks(build, ctx);
    void existingAn;
  } else if (ctx.req.gearPolicy === 'upgrade') {
    // Upgrade existing spec perk ranks to max; fill empty Anointment slots only.
    if (spec) {
      for (const p of specPerks(build, ctx.data)) {
        if (p.ascension && !ascensionOk) continue;
        if (isInert(p.id)) continue;
        const r = build.perkRanks[p.id] ?? 0;
        if (r > 0 && !ctx.bannedPerkIds.has(p.id)) {
          build.perkRanks[p.id] = Math.max(1, p.ranks || 1);
        }
      }
    }
    if (!anointmentsOk || (hardRd != null && hardRd < 415)) {
      build.anointments = [];
      sanitizePerks(build, ctx);
      return;
    }
    const cap = Math.max(0, anointmentCap(build, ctx.data));
    const ownedSpec = new Set(Object.entries(build.perkRanks || {}).filter(([, r]) => r > 0).map(([id]) => id));
    const list = [...(build.anointments || [])];
    for (const pid of required) {
      if (ownedSpec.has(pid) || list.includes(pid)) continue;
      if (isInert(pid)) continue;
      const p = ctx.index.perkById.get(pid);
      if (!p || !p.anointmentEligible || ctx.bannedPerkIds.has(pid)) continue;
      if (list.length < cap) list.push(pid);
    }
    for (const p of ctx.topPerks) {
      if (list.length >= cap) break;
      if (ownedSpec.has(p.id) || list.includes(p.id)) continue;
      if (isInert(p.id)) continue;
      list.push(p.id);
    }
    build.anointments = list.slice(0, cap);
    sanitizePerks(build, ctx);
  }
}

function pickGuildForRole(build: Build, ctx: Ctx): string | null {
  let intRoles = 0;
  let atkRoles = 0;
  for (const slot of build.party) {
    if (!slotFilled(slot)) continue;
    if (roleStat(slot, ctx.index) === 'intelligence') intRoles += 1; else atkRoles += 1;
  }
  const wantSpell = intRoles >= atkRoles;
  const guilds = ctx.data.reference.guilds.filter((g) => !ctx.bannedGuildIds.has(g.id));
  for (const g of guilds) {
    const hasSpell = g.bonuses.some((b) => /spell damage/i.test(b));
    const hasAtk = g.bonuses.some((b) => /attack damage/i.test(b));
    if (wantSpell && hasSpell) return g.id;
    if (!wantSpell && hasAtk) return g.id;
  }
  return guilds[0]?.id ?? null;
}

function fillCardsGuilds(build: Build, ctx: Ctx, phase: 'initial' | 'repair'): void {
  sanitizeCardsGuilds(build, ctx);
  if (!moveEnabled(ctx, 'cards') || ctx.req.gearPolicy === 'keep') return;
  // Benchmark gear assumption = NO Cards and NO Guilds. Switch Gear assumed to Max gear to
  // optimize them (explicit existing cards still evaluate when the Cards move is off).
  if (ctx.req.sim.gearMode !== 'max') {
    build.cardTargets = {};
    build.guildTargets = {};
    sanitizeCardsGuilds(build, ctx);
    return;
  }
  const hardRd = ctx.req.acquisition.hardMaxRd;
  const cardCap = cardTierCap(ctx);
  const maxCardTier = (card: CardSet) =>
    (cardCap <= 0 ? 0 : Math.max(1, Math.min(cardCap, card.tiers.length || 1)));
  if (ctx.req.gearPolicy === 'upgrade') {
    for (const [cid] of Object.entries(build.cardTargets || {})) {
      const card = ctx.index.cardById.get(cid);
      if (!card) continue;
      if (ctx.bannedCardIds.has(cid)) continue;
      const maxTier = maxCardTier(card);
      if (maxTier <= 0) { delete build.cardTargets[cid]; continue; }
      build.cardTargets[cid] = maxTier;
    }
    if (!guildsAllowed(ctx) || (hardRd != null && hardRd < 415)) {
      build.guildTargets = {};
      sanitizeCardsGuilds(build, ctx);
      return;
    }
    for (const [gid, raw] of Object.entries(build.guildTargets || {})) {
      if (ctx.bannedGuildIds.has(gid)) continue;
      build.guildTargets[gid] = Math.max(1, Math.min(50, Math.max(raw || 1, 50)));
    }
    sanitizeCardsGuilds(build, ctx);
    return;
  }
  if (phase === 'initial') {
    build.cardTargets = {};
    const chosen: string[] = [];
    if (cardCap > 0) {
      for (const cid of ctx.requiredCardIds) {
        if (ctx.bannedCardIds.has(cid)) continue;
        if (!chosen.includes(cid)) chosen.push(cid);
      }
      for (const { card } of ctx.topCards) {
        if (chosen.length >= 6) break;
        if (ctx.bannedCardIds.has(card.id) || chosen.includes(card.id)) continue;
        chosen.push(card.id);
      }
      for (const cid of chosen) {
        const card = ctx.index.cardById.get(cid);
        const maxTier = card ? maxCardTier(card) : 0;
        if (card && maxTier > 0) build.cardTargets[cid] = maxTier;
      }
    }
  } else {
    // Repair: ensure required cards exist; keep incumbent optimized targets.
    if (cardCap > 0) {
      for (const cid of ctx.requiredCardIds) {
        if (ctx.bannedCardIds.has(cid)) continue;
        if ((build.cardTargets[cid] ?? 0) <= 0) {
          const card = ctx.index.cardById.get(cid);
          const maxTier = card ? maxCardTier(card) : 0;
          if (card && maxTier > 0) build.cardTargets[cid] = maxTier;
        }
      }
    }
  }
  if (!guildsAllowed(ctx) || (hardRd != null && hardRd < 415)) {
    build.guildTargets = {};
    sanitizeCardsGuilds(build, ctx);
    return;
  }
  if (!ctx.req.sim.baseline.guildBonuses) {
    if (ctx.requiredGuildIds.length === 0) {
      build.guildTargets = {};
    } else {
      build.guildTargets = {};
      for (const gid of ctx.requiredGuildIds) {
        if (!ctx.bannedGuildIds.has(gid)) build.guildTargets[gid] = 50;
      }
    }
    sanitizeCardsGuilds(build, ctx);
    return;
  }
  if (phase === 'initial') {
    build.guildTargets = {};
    for (const gid of ctx.requiredGuildIds) {
      if (ctx.bannedGuildIds.has(gid)) continue;
      build.guildTargets[gid] = 50;
    }
    if (Object.keys(build.guildTargets).length === 0) {
      const gid = pickGuildForRole(build, ctx);
      if (gid) build.guildTargets[gid] = 50;
    }
  } else {
    for (const gid of ctx.requiredGuildIds) {
      if (ctx.bannedGuildIds.has(gid)) continue;
      if ((build.guildTargets[gid] ?? 0) <= 0) build.guildTargets[gid] = 50;
    }
    if (Object.keys(build.guildTargets).length === 0) {
      const gid = pickGuildForRole(build, ctx);
      if (gid) build.guildTargets[gid] = 50;
    }
  }
  sanitizeCardsGuilds(build, ctx);
}

function ensureRequiredSpells(build: Build, ctx: Ctx): void {
  const required = ctx.requiredSpellIds.filter((id) => !ctx.bannedSpellIds.has(id));
  if (required.length === 0) return;
  const present = buildSpellIdsPresent(build);
  const policy = ctx.req.gearPolicy;
  if (policy === 'keep') return;
  for (const sid of required) {
    if (present.has(sid)) continue;
    const spell = ctx.index.spellById.get(sid);
    if (!spell) continue;
    let placed = false;
    // 1) matching-class gem slot (prefer empty slot, then replace in free mode).
    for (let i = 0; i < build.party.length && !placed; i += 1) {
      const slot = build.party[i];
      if (!slotFilled(slot) || !canEditGear(ctx, i, 'gems', 'gems')) continue;
      const klass = effectiveClass(slot, ctx.index);
      if (klass && spell.klass !== klass) continue;
      const emptyIdx = slot.gems.findIndex((g) => !g.spellId);
      if (emptyIdx >= 0) {
        const targetTier = Math.min(gemTierCap(ctx), Math.max(1, ctx.gear.gemTier));
        slot.gems[emptyIdx] = {
          spellId: sid,
          tier: targetTier,
          propertyIds: defaultGemProperties(ctx, targetTier),
        };
        placed = true;
        break;
      }
      if (policy === 'free') {
        const dup = slot.gems.some((g) => g.spellId === sid);
        if (!dup) {
          slot.gems[0] = { ...slot.gems[0], spellId: sid };
          placed = true;
          break;
        }
      }
    }
    if (placed) { present.add(sid); continue; }
    // 2) Artifact Spell Slot on an unlocked slot at/above its unlock tier.
    const cfg = artifactTierConfig(ctx);
    for (let i = 0; i < build.party.length && !placed; i += 1) {
      const slot = build.party[i];
      if (!slotFilled(slot) || !canEditGear(ctx, i, 'artifact', 'artifacts')) continue;
      if (slot.artifact.tier < cfg.spellTier) continue;
      if (policy === 'upgrade' && slot.artifact.spellSlotId) continue;
      slot.artifact.spellSlotId = sid;
      placed = true;
    }
    if (placed) { present.add(sid); continue; }
    const label = spell.name;
    addNote(ctx, `Required spell could not be placed legally: ${label}`);
  }
}

function fitGearToCostCap(build: Build, ctx: Ctx): void {
  if (ctx.maxCost == null) return;
  const cap = ctx.maxCost;
  const cfg = artifactTierConfig(ctx);
  const tiers = [1, ...cfg.statSlots, ...cfg.trickSlots, cfg.traitTier, cfg.netherTier, cfg.maxTier]
    .filter((v, i, a) => Number.isFinite(v) && a.indexOf(v) === i && v >= 1 && v <= cfg.maxTier)
    .sort((a, b) => a - b);
  for (let guard = 0; guard < 100 && estimateAcquisitionCost(build, ctx.data) > cap; guard += 1) {
    let changed = false;
    // Drop extra upgrades first if it saves cost.
    for (let i = 0; i < build.party.length && estimateAcquisitionCost(build, ctx.data) > cap; i += 1) {
      const slot = build.party[i];
      if (!slotFilled(slot) || !slot.artifact.typeId) continue;
      if (categoryLocked(ctx, i, 'artifact')) continue;
      if (slot.artifact.extraUpgrade) { slot.artifact.extraUpgrade = false; changed = true; }
    }
    if (estimateAcquisitionCost(build, ctx.data) <= cap) break;
    // Reduce artifact tiers stepwise (highest first).
    const order = build.party.map((s, i) => ({ s, i }))
      .filter(({ s, i }) => slotFilled(s) && !!s.artifact.typeId && !categoryLocked(ctx, i, 'artifact'))
      .sort((a, b) => b.s.artifact.tier - a.s.artifact.tier);
    for (const { s } of order) {
      if (estimateAcquisitionCost(build, ctx.data) <= cap) break;
      if (s.artifact.tier <= 1) continue;
      const lower = [...tiers].reverse().find((t) => t < s.artifact.tier) ?? 1;
      s.artifact.tier = lower;
      s.artifact.extraUpgrade = false;
      sanitizeSlotArtifact(s, ctx);
      changed = true;
    }
    if (estimateAcquisitionCost(build, ctx.data) <= cap) break;
    // Reduce relic ranks.
    for (const r of build.relics || []) {
      if (estimateAcquisitionCost(build, ctx.data) <= cap) break;
      if (!r.relicId || r.rank <= 1) continue;
      if (typeof r.bearer === 'number' && relicSlotLocked(ctx, r.bearer)) continue;
      r.rank = Math.max(1, Math.floor(r.rank / 2));
      changed = true;
    }
    if (estimateAcquisitionCost(build, ctx.data) <= cap) break;
    // Reduce card tiers.
    for (const cid of Object.keys(build.cardTargets || {})) {
      if (estimateAcquisitionCost(build, ctx.data) <= cap) break;
      const t = build.cardTargets[cid] ?? 0;
      if (t > 1) { build.cardTargets[cid] = t - 1; changed = true; }
    }
    if (!changed) break;
  }
}

function prepareGear(build: Build, ctx: Ctx, mode: 'initial' | 'repair'): void {
  normalizeParty(build);
  for (const slot of build.party) ensureSlotShape(slot);
  const options: SanitizeLegalityOptions = mode === 'initial'
    ? { trimSignatureDuplicates: true, autoInsertSignature: true }
    : { trimSignatureDuplicates: false, autoInsertSignature: true };
  sanitizeBuildLegality(build, ctx, options);
  if (ctx.req.gearPolicy === 'keep') return;
  fillArtsInitialIfMode(build, ctx, mode);
  if (mode === 'initial') {
    fillGemsInitial(build, ctx);
    fillTraits(build, ctx, 'initial');
    fillRelics(build, ctx, 'initial');
    fillPerks(build, ctx, 'initial');
    fillCardsGuilds(build, ctx, 'initial');
    ensureRequiredSpells(build, ctx);
    fitGearToCostCap(build, ctx);
    sanitizeBuildLegality(build, ctx, options);
  } else {
    repairGems(build, ctx);
    fillTraits(build, ctx, 'repair');
    fillRelics(build, ctx, 'repair');
    fillPerks(build, ctx, 'repair');
    fillCardsGuilds(build, ctx, 'repair');
    ensureRequiredSpells(build, ctx);
    sanitizeBuildLegality(build, ctx, options);
  }
}

function fillArtsInitialIfMode(build: Build, ctx: Ctx, mode: 'initial' | 'repair'): void {
  if (mode === 'initial') fillArtsInitial(build, ctx);
  else repairArts(build, ctx);
}

function repairBuild(build: Build, ctx: Ctx): Build {
  prepareGear(build, ctx, 'repair');
  return build;
}

/* -------------------------------------------------------------------------- */
/* Structural search helpers                                                  */
/* -------------------------------------------------------------------------- */

function partnerLegalForSlot(ctx: Ctx, slot: PartySlot, partnerId: string | null | undefined): boolean {
  if (!partnerId || !slot.creatureId) return false;
  if (partnerId === slot.creatureId) return false;
  if (ctx.bannedCreatureIds.has(partnerId)) return false;
  if (creatureIdHasBannedInnateTrait(ctx, partnerId)) return false;
  const c = ctx.index.creatureById.get(partnerId);
  return !!c;
}

function slotHasProtectedExistingPair(ctx: Ctx, slot: PartySlot): boolean {
  if (ctx.fusionPolicy !== 'preserve-existing') return false;
  if (!slot.creatureId || !slot.fusionId) return false;
  return ctx.existingFusionPairCounts.has(fusionPairKey(slot.creatureId, slot.fusionId));
}

function initialPrimaries(build: Build, ctx: Ctx): (string | null)[] {
  const current = build.party.map((s) => s.creatureId ?? null).slice(0, MAX_PARTY);
  while (current.length < MAX_PARTY) current.push(null);
  if (!moveEnabled(ctx, 'roster')) return current;
  const allowed = (id: string | null): id is string => {
    if (!id) return false;
    if (ctx.bannedCreatureIds.has(id)) return false;
    if (!ctx.poolIds.has(id)) return false;
    if (creatureIdHasBannedInnateTrait(ctx, id)) return false;
    const c = ctx.index.creatureById.get(id);
    return !!c && !!c.baseStats;
  };
  const chosen: (string | null)[] = new Array(MAX_PARTY).fill(null);
  const locked = (i: number) => slotCreatureLocked(ctx, i);
  const fusionSignatures = new Set<string>();
  for (const slot of build.party) {
    if (slot.fusionId && ctx.signatureIds.has(slot.fusionId)) fusionSignatures.add(slot.fusionId);
  }
  // Locked primary slots keep their source creature.
  for (let i = 0; i < MAX_PARTY; i += 1) {
    if (locked(i)) chosen[i] = ctx.sourceBuild.party[i]?.creatureId ?? null;
  }
  const used = () => new Set(chosen.filter(Boolean) as string[]);
  const place = (id: string | null, allowDuplicate = false): boolean => {
    if (!allowed(id)) return false;
    const present = used();
    if (present.has(id)) {
      if (!allowDuplicate || ctx.signatureIds.has(id)) return false;
    }
    // Signature creatures stay unique across primaries and preserved fusion partners.
    if (ctx.signatureIds.has(id) && fusionSignatures.has(id)) return false;
    // Prefer keeping the creature in its original slot when unlocked and empty.
    for (let i = 0; i < MAX_PARTY; i += 1) {
      if (locked(i)) continue;
      if (chosen[i] === null && (current[i] === id || !present.has(id))) {
        chosen[i] = id;
        return true;
      }
    }
    for (let i = 0; i < MAX_PARTY; i += 1) {
      if (locked(i)) continue;
      if (chosen[i] === null) { chosen[i] = id; return true; }
    }
    return false;
  };
  // Required creatures first.
  for (const rid of ctx.requiredCreatureIds) {
    if (used().has(rid)) continue;
    place(rid);
  }
  // Required archetypes: reserve one matching creature.
  for (const aid of ctx.requiredArchetypeIds) {
    const present = chosen.some((id) => {
      const c = id ? ctx.index.creatureById.get(id) : null;
      return !!c && creatureMatchesArchetype(c, aid, ctx.index);
    });
    if (present) continue;
    const candidates = [...ctx.shortlist]
      .filter((c) => creatureMatchesArchetype(c, aid, ctx.index) && allowed(c.id))
      .sort((a, b) => creatureHeuristic(b, ctx.index) - creatureHeuristic(a, ctx.index));
    for (const c of candidates) {
      if (place(c.id)) break;
    }
  }
  // Keep current primaries, including intentional duplicate species.
  for (let i = 0; i < MAX_PARTY; i += 1) {
    if (locked(i)) continue;
    const id = current[i];
    if (id === null) continue;
    if (!allowed(id)) continue;
    if (chosen[i] !== null) continue;
    // Preserve slot position when possible.
    if (chosen.includes(id)) continue;
    if (ctx.signatureIds.has(id) && fusionSignatures.has(id)) continue;
    chosen[i] = id;
  }
  for (const id of current) {
    if (id && allowed(id) && !chosen.includes(id) && !(ctx.signatureIds.has(id) && fusionSignatures.has(id))) place(id);
  }
  // Fill from ranked shortlist (distinct first, then duplicates allowed).
  for (const c of ctx.shortlist) {
    if (chosen.every((x) => x !== null)) break;
    if (!allowed(c.id)) continue;
    place(c.id);
  }
  for (const c of ctx.shortlist) {
    if (chosen.every((x) => x !== null)) break;
    if (!allowed(c.id)) continue;
    place(c.id, true);
  }
  // Keep locked slots even if null/illegal; already set.
  return chosen;
}

function applyPrimaries(build: Build, primaries: (string | null)[], ctx: Ctx): void {
  normalizeParty(build);
  const prev = build.party;
  const consumed = new Set<number>();
  const matchedFusion: (string | null)[] = new Array(MAX_PARTY).fill(null);
  const matched = new Array<boolean>(MAX_PARTY).fill(false);
  for (let i = 0; i < MAX_PARTY; i += 1) {
    const primaryId = primaries[i] ?? null;
    if (!primaryId) continue;
    if (!consumed.has(i) && prev[i] && prev[i].creatureId === primaryId) {
      matchedFusion[i] = prev[i].fusionId ?? null;
      matched[i] = true;
      consumed.add(i);
      continue;
    }
    let found = -1;
    for (let j = 0; j < MAX_PARTY; j += 1) {
      if (!consumed.has(j) && prev[j]?.creatureId === primaryId) { found = j; break; }
    }
    if (found >= 0) {
      matchedFusion[i] = prev[found].fusionId ?? null;
      matched[i] = true;
      consumed.add(found);
    }
  }
  const next: PartySlot[] = [];
  for (let i = 0; i < MAX_PARTY; i += 1) {
    const base = prev[i] ?? emptySlot(i);
    const primaryId = primaries[i] ?? null;
    let fusionId: string | null = matched[i] ? matchedFusion[i] : null;
    if (primaryId && !matched[i] && prev[i] && !consumed.has(i)) {
      fusionId = prev[i].fusionId ?? null;
      consumed.add(i);
    }
    if (slotFusionLocked(ctx, i)) fusionId = prev[i]?.fusionId ?? null;
    // Preserve locked fusion even if it conflicts so constraints surface explicitly.
    if (!slotFusionLocked(ctx, i)) fusionId = cleanFusionId(ctx, fusionId, primaryId, i);
    else if (fusionId && fusionId !== primaryId && !ctx.index.creatureById.has(fusionId)) fusionId = null;
    next.push({
      ...emptySlot(i),
      ...base,
      id: base.id || `slot_opt_${i}`,
      creatureId: primaryId,
      fusionId,
      artifactTraitId: base.artifactTraitId,
      nether: base.nether
        ? { ...base.nether, spellIds: Array.isArray(base.nether.spellIds) ? [...base.nether.spellIds] : [null, null, null] }
        : base.nether,
      notes: base.notes ?? '',
    });
  }
  build.party = next;
}

function ensureRequiredCreatures(build: Build, ctx: Ctx): void {
  const present = (id: string): boolean => build.party.some((s) => s.creatureId === id || s.fusionId === id);
  const missing = ctx.requiredCreatureIds.filter((id) => !ctx.bannedCreatureIds.has(id) && !present(id));
  for (const rid of missing) {
    const c = ctx.index.creatureById.get(rid);
    if (!c || !c.baseStats) {
      addWarning(ctx, `Required creature cannot be placed (missing wiki base stats): ${c?.name ?? rid}`);
      continue;
    }
    if (!ctx.poolIds.has(rid)) {
      addWarning(ctx, `Required creature ${c.name} is outside the current pool/filters and could not be placed.`);
      continue;
    }
    if (present(rid)) continue;
    let placed = false;
    if (moveEnabled(ctx, 'roster')) {
      const primaries = build.party.map((s) => s.creatureId ?? null);
      let slotIdx = -1;
      for (let i = MAX_PARTY - 1; i >= 0; i -= 1) {
        if (slotCreatureLocked(ctx, i)) continue;
        const id = primaries[i];
        if (id && ctx.requiredCreatureIds.includes(id)) continue;
        if (!moveEnabled(ctx, 'fusions') && build.party[i]?.fusionId === rid) continue;
        if (slotFusionLocked(ctx, i) && build.party[i]?.fusionId === rid && rid !== id) continue;
        slotIdx = i;
        break;
      }
      if (slotIdx >= 0) {
        primaries[slotIdx] = rid;
        applyPrimaries(build, primaries, ctx);
        placed = present(rid);
      }
    }
    if (!placed && moveEnabled(ctx, 'fusions')) {
      for (let i = 0; i < MAX_PARTY; i += 1) {
        const slot = build.party[i];
        if (!slot.creatureId || slotFusionLocked(ctx, i)) continue;
        if (slot.creatureId === rid) continue;
        const existing = slot.fusionId ?? null;
        if (existing && ctx.requiredCreatureIds.includes(existing) && existing !== rid) {
          const count = build.party.reduce((n, s) => n + (s.creatureId === existing ? 1 : 0) + (s.fusionId === existing ? 1 : 0), 0);
          if (count <= 1) continue;
        }
        if (existing && !moveEnabled(ctx, 'roster') && slot.creatureId && ctx.requiredCreatureIds.includes(slot.creatureId)) {
          // still ok to change partner for required creature if partner unlocked
        }
        slot.fusionId = rid;
        placed = present(rid);
        if (placed) break;
      }
    }
    if (!placed) addWarning(ctx, `Required creature ${c.name} could not be placed (locked slots or disabled moves).`);
  }
}

function structurallyLegalAfterArchetypePlacement(cand: Build, ctx: Ctx): boolean {
  if (hasDuplicateSignatureCreature(ctx, cand.party)) return false;
  for (const rid of ctx.requiredCreatureIds) {
    if (!cand.party.some((s) => s.creatureId === rid || s.fusionId === rid)) return false;
  }
  for (const bid of ctx.bannedCreatureIds) {
    if (cand.party.some((s) => s.creatureId === bid || s.fusionId === bid)) return false;
  }
  for (let i = 0; i < MAX_PARTY; i += 1) {
    if (lockAt(ctx, 'creature', i) && (cand.party[i]?.creatureId ?? null) !== (ctx.sourceBuild.party[i]?.creatureId ?? null)) return false;
    if (lockAt(ctx, 'fusion', i) && (cand.party[i]?.fusionId ?? null) !== (ctx.sourceBuild.party[i]?.fusionId ?? null)) return false;
  }
  return true;
}

function ensureRequiredArchetypes(build: Build, ctx: Ctx): void {
  for (const aid of ctx.requiredArchetypeIds) {
    const has = build.party.some((s) => {
      const p = s.creatureId ? ctx.index.creatureById.get(s.creatureId) : null;
      const f = s.fusionId ? ctx.index.creatureById.get(s.fusionId) : null;
      return (!!p && creatureMatchesArchetype(p, aid, ctx.index)) || (!!f && creatureMatchesArchetype(f, aid, ctx.index));
    });
    if (has) continue;
    const candidates = ctx.data.creatures
      .filter((c) => c.baseStats && !ctx.bannedCreatureIds.has(c.id) && creatureMatchesArchetype(c, aid, ctx.index))
      .sort((a, b) => creatureHeuristic(b, ctx.index) - creatureHeuristic(a, ctx.index) || a.name.localeCompare(b.name));
    let placed = false;
    if (moveEnabled(ctx, 'roster')) {
      for (let i = MAX_PARTY - 1; i >= 0; i -= 1) {
        if (slotCreatureLocked(ctx, i)) continue;
        const replacing = build.party[i]?.creatureId ?? null;
        if (replacing && ctx.requiredCreatureIds.includes(replacing)) continue;
        for (const c of candidates.slice(0, 8)) {
          const primaries = build.party.map((s) => s.creatureId ?? null);
          primaries[i] = c.id;
          const cand = deepClone(build);
          applyPrimaries(cand, primaries, ctx);
          if (structurallyLegalAfterArchetypePlacement(cand, ctx)) {
            build.party = cand.party;
            placed = true;
            break;
          }
        }
        if (placed) break;
      }
    }
    if (!placed && moveEnabled(ctx, 'fusions')) {
      for (let i = 0; i < MAX_PARTY && !placed; i += 1) {
        const slot = build.party[i];
        if (!slot.creatureId || slotFusionLocked(ctx, i)) continue;
        for (const c of candidates.slice(0, 8)) {
          if (c.id === slot.creatureId) continue;
          const cand = deepClone(build);
          cand.party[i].fusionId = c.id;
          if (structurallyLegalAfterArchetypePlacement(cand, ctx)) {
            build.party = cand.party;
            placed = true;
            break;
          }
        }
      }
    }
    if (!placed) addWarning(ctx, `Required archetype ${ARCHETYPE_BY_ID[aid].label} could not be placed in the party.`);
  }
}

function wouldRemoveOnlyRequiredPartner(ctx: Ctx, build: Build, slotIndex: number, nextPartner: string | null): boolean {
  const currentPartner = build.party[slotIndex]?.fusionId ?? null;
  if (!currentPartner || !ctx.requiredCreatureIds.includes(currentPartner)) return false;
  if (nextPartner === currentPartner) return false;
  if (nextPartner && ctx.requiredCreatureIds.includes(nextPartner)) return false;
  let occurrences = 0;
  for (const s of build.party) {
    if (s.creatureId === currentPartner) occurrences += 1;
    if (s.fusionId === currentPartner) occurrences += 1;
  }
  return occurrences <= 1;
}

function buildFusionSeeds(ctx: Ctx, baseBuild: Build): Build[] {
  if (!moveEnabled(ctx, 'fusions') || ctx.partnerShortlist.length === 0) return [];
  const seeds: Build[] = [];
  const seenFusionShape = new Set<string>();
  const shapeKey = (b: Build) => JSON.stringify(b.party.map((s) => [s.creatureId ?? null, s.fusionId ?? null]));
  const pushSeed = (cand: Build | null) => {
    if (!cand) return;
    const key = shapeKey(cand);
    if (seenFusionShape.has(key)) return;
    seenFusionShape.add(key);
    seeds.push(cand);
  };
  const topLegalPartner = (slot: PartySlot, slotIndex: number, party: PartySlot[], offset = 0): Creature | null => {
    const list = ctx.partnerShortlist;
    if (list.length === 0) return null;
    for (let step = 0; step < list.length; step += 1) {
      const p = list[(offset + step) % list.length];
      if (partnerLegalForSlot(ctx, slot, p.id) && !signatureAlreadyInParty(ctx, party, p.id, slotIndex)) return p;
    }
    return null;
  };
  const makeSeed = (
    picker: (slot: PartySlot, slotIndex: number, party: PartySlot[]) => string | null | undefined,
  ): Build | null => {
    const cand = deepClone(baseBuild);
    let changed = false;
    for (let i = 0; i < cand.party.length; i += 1) {
      const slot = cand.party[i];
      if (!slot.creatureId || slotFusionLocked(ctx, i)) continue;
      if (slotHasProtectedExistingPair(ctx, slot)) continue;
      const next = picker(slot, i, cand.party);
      if (next === undefined) continue;
      if (next !== null && (!partnerLegalForSlot(ctx, slot, next) || signatureAlreadyInParty(ctx, cand.party, next, i))) continue;
      if (slot.fusionId !== next) changed = true;
      slot.fusionId = next;
    }
    return changed ? cand : null;
  };
  pushSeed(makeSeed((slot, i, party) => (slot.fusionId ? undefined : topLegalPartner(slot, i, party)?.id ?? undefined)));
  if (ctx.fusionPolicy !== 'preserve-existing') {
    pushSeed(makeSeed((slot, i, party) => topLegalPartner(slot, i, party)?.id ?? undefined));
  }
  pushSeed(makeSeed((slot, i, party) => topLegalPartner(slot, i, party, i)?.id ?? undefined));
  const categoryOrder = ['teamwide', 'cana', 'extra-attacks', 'offense', 'trait'];
  pushSeed(makeSeed((slot, i, party) => {
    for (let ci = 0; ci < categoryOrder.length; ci += 1) {
      const cat = categoryOrder[(i + ci) % categoryOrder.length];
      const picks = ctx.partnerCategoryLists.get(cat) ?? [];
      for (const p of picks) {
        if (partnerLegalForSlot(ctx, slot, p.id) && !signatureAlreadyInParty(ctx, party, p.id, i)) return p.id;
      }
    }
    return topLegalPartner(slot, i, party)?.id ?? undefined;
  }));
  // Multiple deterministic rotation seeds per slot (seed-aware) so every slot can try different
  // partner ranks and category-biased assignments instead of one shared top choice.
  const offsetBase = (ctx.variant.seed % 3) + 1;
  for (let rot = 0; rot < 2; rot += 1) {
    const offset = offsetBase + rot;
    pushSeed(makeSeed((slot, i, party) => topLegalPartner(slot, i, party, i * offset + rot)?.id ?? undefined));
  }
  pushSeed(makeSeed((slot, i, party) => {
    const cat = categoryOrder[(i + offsetBase + ctx.variant.seed) % categoryOrder.length];
    const picks = ctx.partnerCategoryLists.get(cat) ?? [];
    for (const p of picks) {
      if (partnerLegalForSlot(ctx, slot, p.id) && !signatureAlreadyInParty(ctx, party, p.id, i)) return p.id;
    }
    return topLegalPartner(slot, i, party, i + offsetBase)?.id ?? undefined;
  }));
  if (ctx.fusionPolicy !== 'preserve-existing' && ctx.fusionPolicy !== 'require-all') {
    pushSeed(makeSeed((slot) => (slot.fusionId ? null : undefined)));
  }
  return seeds;
}

function seedFusions(ctx: Ctx, state: SearchState): boolean {
  if (!moveEnabled(ctx, 'fusions') || ctx.partnerShortlist.length === 0) return false;
  const seeds = buildFusionSeeds(ctx, state.working);
  let improved = false;
  for (const cand of seeds) {
    if (!continueSearch(ctx)) break;
    repairBuild(cand, ctx);
    if (violatesConstraints(cand, ctx)) continue;
    const rec = evaluateRecordCtx(ctx, cand);
    if (shouldAcceptCandidate(ctx, rec, state.current)) {
      state.working = deepClone(rec.build);
      state.current = rec;
      improved = true;
    }
  }
  return improved;
}

function costMatters(ctx: Ctx): boolean {
  return ctx.maxCost != null || (ctx.req.acquisition.softCost && (ctx.req.goals.acquisition ?? 0) > 0);
}

function optionWindow<T>(ctx: Ctx, list: readonly T[], base: number, wideChunk: number): T[] {
  if (ctx.wideRound <= 0) return list.slice(0, Math.max(0, base));
  const start = base + (ctx.wideRound - 1) * wideChunk;
  return list.slice(start, start + Math.max(0, wideChunk));
}

/**
 * Gear option window: first pass uses the full base list (same coverage as the original search),
 * later convergence passes evaluate only the top narrow options, and widened challenger rounds
 * evaluate the next chunks beyond the full base list.
 */
function gearWindow<T>(ctx: Ctx, list: readonly T[], fullBase: number, wideChunk: number): T[] {
  if (ctx.wideRound > 0) {
    const start = fullBase + (ctx.wideRound - 1) * wideChunk;
    return list.slice(start, start + Math.max(0, wideChunk));
  }
  if (ctx.gearFullWindows) return list.slice(0, Math.max(0, fullBase));
  const narrow = Math.max(1, Math.min(fullBase, ctx.gearNarrowCap));
  return list.slice(0, narrow);
}

function fusionSearchCandidates(ctx: Ctx): Creature[] {
  const out: Creature[] = [];
  const seen = new Set<string>();
  const add = (c: Creature | undefined | null) => {
    if (!c || seen.has(c.id)) return;
    if (ctx.bannedCreatureIds.has(c.id) || creatureHasBannedInnateTrait(ctx, c)) return;
    if (!c.baseStats) return;
    seen.add(c.id);
    out.push(c);
  };
  for (const c of ctx.widePartnerPool) add(c);
  for (const list of ctx.partnerCategoryLists.values()) for (const c of list) add(c);
  for (const id of ctx.requiredCreatureIds) add(ctx.index.creatureById.get(id));
  for (const slot of ctx.sourceBuild.party) if (slot.fusionId) add(ctx.index.creatureById.get(slot.fusionId));
  return out;
}

function buildAlternateStarts(ctx: Ctx, baseBuild: Build): Build[] {
  const out: Build[] = [];
  const baseSig = buildSignature(baseBuild);
  if (moveEnabled(ctx, 'fusions') && ctx.partnerShortlist.length > 0) {
    const seeds = buildFusionSeeds(ctx, baseBuild);
    for (const seed of seeds) {
      if (buildSignature(seed) === baseSig) continue;
      if (violatesConstraints(seed, ctx)) continue;
      out.push(seed);
      break;
    }
  }
  if (moveEnabled(ctx, 'roster') && ctx.widePrimaryPool.length > 0) {
    const used = new Set<string>();
    for (const s of baseBuild.party) if (s.creatureId) used.add(s.creatureId);
    const fresh = ctx.widePrimaryPool.filter((c) => !used.has(c.id) && !ctx.bannedCreatureIds.has(c.id)
      && !creatureHasBannedInnateTrait(ctx, c) && !signatureAlreadyInParty(ctx, baseBuild.party, c.id));
    if (fresh.length > 0) {
      const alt = fresh[0];
      for (let i = MAX_PARTY - 1; i >= 0; i -= 1) {
        const slot = baseBuild.party[i];
        if (!slot || !slot.creatureId) continue;
        if (slotCreatureLocked(ctx, i)) continue;
        if (ctx.requiredCreatureIds.includes(slot.creatureId)) continue;
        if (slotHasProtectedExistingPair(ctx, slot)) continue;
        const cand = deepClone(baseBuild);
        const partner = cand.party[i].fusionId ?? null;
        cand.party[i].creatureId = alt.id;
        if (partner) {
          const illegal = partner === alt.id || !partnerLegalForSlot(ctx, cand.party[i], partner);
          if (illegal) {
            if (slotFusionLocked(ctx, i)) continue;
            cand.party[i].fusionId = null;
          }
        }
        repairBuild(cand, ctx);
        if (buildSignature(cand) === baseSig) continue;
        if (violatesConstraints(cand, ctx)) continue;
        out.push(cand);
        break;
      }
    }
  }
  return out;
}

function rosterSweep(ctx: Ctx, state: SearchState): boolean {
  if (!moveEnabled(ctx, 'roster')) return false;
  if (ctx.widePrimaryPool.length === 0) return false;
  const tries = optionWindow(ctx, ctx.widePrimaryPool, ctx.variant.rosterTries, ctx.variant.rosterWideChunk);
  let improved = false;
  for (let i = 0; i < MAX_PARTY; i += 1) {
    if (!continueSearch(ctx)) break;
    if (slotCreatureLocked(ctx, i)) continue;
    const currentId = state.working.party[i].creatureId ?? null;
    if (currentId && ctx.requiredCreatureIds.includes(currentId)) continue;
    const slotPartner = state.working.party[i].fusionId ?? null;
    if (slotHasProtectedExistingPair(ctx, state.working.party[i])) continue;
    if (slotPartner && ctx.fusionPolicy === 'preserve-existing'
      && ctx.existingFusionPairCounts.has(fusionPairKey(currentId ?? '', slotPartner))) continue;
    let bestRec = state.current;
    let bestId = currentId;
    for (const c of tries) {
      if (!continueSearch(ctx)) break;
      if (c.id === currentId) continue;
      if (ctx.bannedCreatureIds.has(c.id)) continue;
      if (!c.baseStats) continue;
      if (creatureHasBannedInnateTrait(ctx, c)) continue;
      if (signatureAlreadyInParty(ctx, state.working.party, c.id, i)) continue;
      if (!moveEnabled(ctx, 'fusions') && slotPartner && slotPartner === c.id) continue;
      if (slotFusionLocked(ctx, i) && slotPartner && slotPartner === c.id) continue;
      const cand = deepClone(state.working);
      const slot = cand.party[i];
      const oldFusion = slot.fusionId ?? null;
      slot.creatureId = c.id;
      slot.fusionId = slotFusionLocked(ctx, i) ? oldFusion : (oldFusion && oldFusion !== c.id ? oldFusion : null);
      repairBuild(cand, ctx);
      if (violatesConstraints(cand, ctx)) continue;
      const rec = evaluateRecordCtx(ctx, cand, true, true, bestRec);
      if (shouldAcceptCandidate(ctx, rec, bestRec)) { bestRec = rec; bestId = c.id; }
    }
    if (bestId !== (state.working.party[i].creatureId ?? null) && bestRec !== state.current) {
      state.working = deepClone(bestRec.build);
      state.current = bestRec;
      improved = true;
    }
  }
  return improved;
}

function fusionSweep(ctx: Ctx, state: SearchState): boolean {
  if (!moveEnabled(ctx, 'fusions')) return false;
  const fusionCandidates = optionWindow(ctx, fusionSearchCandidates(ctx), ctx.variant.fusionTries, ctx.variant.fusionWideChunk);
  if (fusionCandidates.length === 0 && ctx.wideRound > 0) return false;
  let improved = false;
  for (let i = 0; i < MAX_PARTY; i += 1) {
    if (!continueSearch(ctx)) break;
    if (slotFusionLocked(ctx, i)) continue;
    const slot = state.working.party[i];
    const primaryId = slot.creatureId;
    if (!primaryId) continue;
    if (slotHasProtectedExistingPair(ctx, slot)) continue;
    const currentPartner = slot.fusionId ?? null;
    let bestRec = state.current;
    let bestPartner = currentPartner;
    const consider = (nextPartner: string | null) => {
      if (!continueSearch(ctx)) return;
      if (nextPartner && signatureAlreadyInParty(ctx, state.working.party, nextPartner, i)) return;
      if (wouldRemoveOnlyRequiredPartner(ctx, state.working, i, nextPartner)) return;
      if (ctx.fusionPolicy === 'preserve-existing' && currentPartner && ctx.existingFusionPairCounts.has(fusionPairKey(primaryId, currentPartner)) && nextPartner !== currentPartner) return;
      const cand = deepClone(state.working);
      cand.party[i].fusionId = nextPartner;
      repairBuild(cand, ctx);
      if (violatesConstraints(cand, ctx)) return;
      const rec = evaluateRecordCtx(ctx, cand, true, true, bestRec);
      if (shouldAcceptCandidate(ctx, rec, bestRec)) { bestRec = rec; bestPartner = nextPartner; }
    };
    if (currentPartner !== null && ctx.fusionPolicy !== 'require-all') consider(null);
    for (const c of fusionCandidates) {
      if (!continueSearch(ctx)) break;
      if (c.id === primaryId) continue;
      if (ctx.bannedCreatureIds.has(c.id)) continue;
      if (creatureHasBannedInnateTrait(ctx, c)) continue;
      if (c.id === currentPartner) continue;
      consider(c.id);
    }
    if (bestPartner !== (state.working.party[i].fusionId ?? null) && bestRec !== state.current) {
      state.working = deepClone(bestRec.build);
      state.current = bestRec;
      improved = true;
    }
  }
  return improved;
}

function jointSweep(ctx: Ctx, state: SearchState): boolean {
  if (!moveEnabled(ctx, 'roster') || !moveEnabled(ctx, 'fusions')) return false;
  if (ctx.widePrimaryPool.length === 0 || ctx.widePartnerPool.length === 0) return false;
  const primaryPool = optionWindow(ctx, ctx.widePrimaryPool, candidateModeIsAll(ctx.req.candidateMode) ? 4 : 5, 4);
  const partnerPool = optionWindow(ctx, fusionSearchCandidates(ctx), ctx.variant.fusionTries, ctx.variant.fusionWideChunk).slice(0, 6);
  let improved = false;
  for (let i = 0; i < MAX_PARTY; i += 1) {
    if (!continueSearch(ctx)) break;
    if (slotCreatureLocked(ctx, i) || slotFusionLocked(ctx, i)) continue;
    const slot = state.working.party[i];
    const curPrimary = slot.creatureId ?? null;
    const curPartner = slot.fusionId ?? null;
    if (!curPrimary) continue;
    if (slotHasProtectedExistingPair(ctx, slot)) continue;
    const canChangePrimary = !ctx.requiredCreatureIds.includes(curPrimary);
    const primaryOptions: string[] = [curPrimary];
    if (canChangePrimary) {
      for (const c of primaryPool) {
        if (primaryOptions.length >= 4) break;
        if (c.id === curPrimary) continue;
        if (ctx.bannedCreatureIds.has(c.id) || !c.baseStats || creatureHasBannedInnateTrait(ctx, c)) continue;
        if (signatureAlreadyInParty(ctx, state.working.party, c.id, i)) continue;
        if (!primaryOptions.includes(c.id)) primaryOptions.push(c.id);
      }
    }
    let bestRec = state.current;
    let bestPrimary = curPrimary;
    let bestPartner = curPartner;
    const considerPair = (nextPrimary: string, nextPartner: string | null) => {
      if (!continueSearch(ctx)) return;
      if (nextPrimary === curPrimary && nextPartner === curPartner) return;
      if (!partnerLegalForSlot(ctx, { ...slot, creatureId: nextPrimary }, nextPartner)) {
        if (nextPartner !== null) return;
      }
      if (wouldRemoveOnlyRequiredPartner(ctx, state.working, i, nextPartner)) return;
      const cand = deepClone(state.working);
      cand.party[i].creatureId = nextPrimary;
      cand.party[i].fusionId = nextPartner;
      repairBuild(cand, ctx);
      if (violatesConstraints(cand, ctx)) return;
      const rec = evaluateRecordCtx(ctx, cand, true, true, bestRec);
      if (shouldAcceptCandidate(ctx, rec, bestRec)) {
        bestRec = rec;
        bestPrimary = nextPrimary;
        bestPartner = nextPartner;
      }
    };
    for (const pid of primaryOptions) {
      if (!continueSearch(ctx)) break;
      const tempSlot: PartySlot = { ...slot, creatureId: pid };
      const partnerOptions: (string | null)[] = [];
      if (curPartner && curPartner !== pid && partnerLegalForSlot(ctx, tempSlot, curPartner)) partnerOptions.push(curPartner);
      for (const p of partnerPool) {
        if (partnerOptions.length >= 2) break;
        if (p.id === pid || partnerOptions.includes(p.id)) continue;
        if (!partnerLegalForSlot(ctx, tempSlot, p.id)) continue;
        if (signatureAlreadyInParty(ctx, state.working.party, p.id, i)) continue;
        partnerOptions.push(p.id);
      }
      if (ctx.fusionPolicy !== 'require-all' && !partnerOptions.includes(null)) partnerOptions.push(null);
      for (const partnerId of partnerOptions) {
        if (!continueSearch(ctx)) break;
        considerPair(pid, partnerId);
      }
    }
    if ((bestPrimary !== curPrimary || bestPartner !== curPartner) && bestRec !== state.current) {
      state.working = deepClone(bestRec.build);
      state.current = bestRec;
      improved = true;
    }
  }
  return improved;
}

/* -------------------------------------------------------------------------- */
/* Stage 2 structural moves: partner/role swaps, roster exchanges, pair phase */
/* -------------------------------------------------------------------------- */

function swapFusionPartnersSweep(ctx: Ctx, state: SearchState): boolean {
  if (!moveEnabled(ctx, 'fusions')) return false;
  let any = false;
  for (let i = 0; i < MAX_PARTY; i += 1) {
    if (!continueSearch(ctx)) break;
    if (slotFusionLocked(ctx, i)) continue;
    for (let j = i + 1; j < MAX_PARTY; j += 1) {
      if (!continueSearch(ctx)) break;
      if (slotFusionLocked(ctx, j)) continue;
      const si = state.working.party[i];
      const sj = state.working.party[j];
      if (!si.creatureId || !sj.creatureId) continue;
      if (slotHasProtectedExistingPair(ctx, si) || slotHasProtectedExistingPair(ctx, sj)) continue;
      const pi = si.fusionId ?? null;
      const pj = sj.fusionId ?? null;
      if (pi === pj) continue;
      if (pj !== null && !partnerLegalForSlot(ctx, { ...si, creatureId: si.creatureId }, pj)) continue;
      if (pi !== null && !partnerLegalForSlot(ctx, { ...sj, creatureId: sj.creatureId }, pi)) continue;
      if (wouldRemoveOnlyRequiredPartner(ctx, state.working, i, pj)) continue;
      if (wouldRemoveOnlyRequiredPartner(ctx, state.working, j, pi)) continue;
      const cand = deepClone(state.working);
      cand.party[i].fusionId = pj;
      cand.party[j].fusionId = pi;
      repairBuild(cand, ctx);
      if (violatesConstraints(cand, ctx)) continue;
      const rec = evaluateRecordCtx(ctx, cand, true, true, state.current);
      if (shouldAcceptCandidate(ctx, rec, state.current)) {
        acceptRecord(state, rec);
        any = true;
      }
    }
  }
  return any;
}

function swapFusionRolesSweep(ctx: Ctx, state: SearchState): boolean {
  if (!moveEnabled(ctx, 'roster') || !moveEnabled(ctx, 'fusions')) return false;
  let any = false;
  for (let i = 0; i < MAX_PARTY; i += 1) {
    if (!continueSearch(ctx)) break;
    if (slotCreatureLocked(ctx, i) || slotFusionLocked(ctx, i)) continue;
    const slot = state.working.party[i];
    if (!slot.creatureId || !slot.fusionId) continue;
    if (slotHasProtectedExistingPair(ctx, slot)) continue;
    const nextPrimary = slot.fusionId;
    const nextPartner = slot.creatureId;
    if (nextPrimary === nextPartner) continue;
    if (!partnerLegalForSlot(ctx, { ...slot, creatureId: nextPrimary }, nextPartner)) continue;
    if (wouldRemoveOnlyRequiredPartner(ctx, state.working, i, nextPartner)) continue;
    const cand = deepClone(state.working);
    cand.party[i].creatureId = nextPrimary;
    cand.party[i].fusionId = nextPartner;
    repairBuild(cand, ctx);
    if (violatesConstraints(cand, ctx)) continue;
    const rec = evaluateRecordCtx(ctx, cand, true, true, state.current);
    if (shouldAcceptCandidate(ctx, rec, state.current)) {
      acceptRecord(state, rec);
      any = true;
    }
  }
  return any;
}

function rosterExchangeSweep(ctx: Ctx, state: SearchState): boolean {
  if (!moveEnabled(ctx, 'roster')) return false;
  let any = false;
  for (let i = 0; i < MAX_PARTY; i += 1) {
    if (!continueSearch(ctx)) break;
    if (slotCreatureLocked(ctx, i) || lockAt(ctx, 'position', i)) continue;
    for (let j = i + 1; j < MAX_PARTY; j += 1) {
      if (!continueSearch(ctx)) break;
      if (slotCreatureLocked(ctx, j) || lockAt(ctx, 'position', j)) continue;
      const si = state.working.party[i];
      const sj = state.working.party[j];
      if (!si.creatureId || !sj.creatureId) continue;
      if (si.creatureId === sj.creatureId) continue;
      if (slotHasProtectedExistingPair(ctx, si) || slotHasProtectedExistingPair(ctx, sj)) continue;
      const newPi = sj.creatureId;
      const newPj = si.creatureId;
      const pi = si.fusionId ?? null;
      const pj = sj.fusionId ?? null;
      if (pi && !partnerLegalForSlot(ctx, { ...si, creatureId: newPi }, pi)) continue;
      if (pj && !partnerLegalForSlot(ctx, { ...sj, creatureId: newPj }, pj)) continue;
      const cand = deepClone(state.working);
      cand.party[i].creatureId = newPi;
      cand.party[j].creatureId = newPj;
      repairBuild(cand, ctx);
      if (violatesConstraints(cand, ctx)) continue;
      const rec = evaluateRecordCtx(ctx, cand, true, true, state.current);
      if (shouldAcceptCandidate(ctx, rec, state.current)) {
        acceptRecord(state, rec);
        any = true;
      }
    }
  }
  return any;
}

function alternatePrimaryPool(ctx: Ctx, state: SearchState): Creature[] {
  const current = new Set<string>();
  for (const s of state.working.party) if (s.creatureId) current.add(s.creatureId);
  const fresh: Creature[] = [];
  const present: Creature[] = [];
  for (const c of ctx.widePrimaryPool) {
    if (current.has(c.id)) present.push(c);
    else fresh.push(c);
  }
  return [...fresh, ...present];
}

/**
 * Dedicated fusion-pair optimization: evaluate primary×partner pairs with the current (default)
 * gear, including alternate primary creatures paired with each partner and optional unfusing.
 */
function fusionPairSweep(ctx: Ctx, state: SearchState): boolean {
  if (!moveEnabled(ctx, 'fusions')) return false;
  const allPartners = fusionSearchCandidates(ctx);
  if (allPartners.length === 0) return false;
  const partnerBase = Math.max(1, ctx.variant.fusionPairPartners);
  const partners = optionWindow(ctx, allPartners, partnerBase, partnerBase).slice(0, partnerBase);
  if (partners.length === 0) return false;
  const altBase = Math.max(0, ctx.variant.fusionPairAlts);
  const altPrimaries = altBase > 0 && moveEnabled(ctx, 'roster')
    ? (() => {
      const ordered = ctx.wideRound > 0
        ? ctx.widePrimaryPool
        : alternatePrimaryPool(ctx, state);
      return optionWindow(ctx, ordered, altBase, altBase).slice(0, altBase);
    })()
    : [];
  let any = false;
  for (let i = 0; i < MAX_PARTY; i += 1) {
    if (!continueSearch(ctx)) break;
    const slot = state.working.party[i];
    if (!slot.creatureId) continue;
    if (slotHasProtectedExistingPair(ctx, slot)) continue;
    const fusionLocked = slotFusionLocked(ctx, i);
    const creatureLocked = slotCreatureLocked(ctx, i);
    const curPrimary = slot.creatureId;
    const curPartner = slot.fusionId ?? null;
    const primaryIds: string[] = [curPrimary];
    if (!creatureLocked && moveEnabled(ctx, 'roster')) {
      for (const c of altPrimaries) {
        if (primaryIds.length > altBase) break;
        if (c.id === curPrimary || primaryIds.includes(c.id)) continue;
        if (ctx.bannedCreatureIds.has(c.id) || creatureHasBannedInnateTrait(ctx, c)) continue;
        if (signatureAlreadyInParty(ctx, state.working.party, c.id, i)) continue;
        primaryIds.push(c.id);
      }
    }
    for (const primaryId of primaryIds) {
      if (!continueSearch(ctx)) break;
      const baseCand = deepClone(state.working);
      baseCand.party[i].creatureId = primaryId;
      const partnerOpts: (string | null)[] = [];
      let slotAccepted = false;
      if (!fusionLocked) {
        for (const p of partners) {
          if (p.id === primaryId) continue;
          if (primaryId === curPrimary && p.id === curPartner) continue;
          if (!partnerLegalForSlot(ctx, baseCand.party[i], p.id)) continue;
          if (signatureAlreadyInParty(ctx, state.working.party, p.id, i)) continue;
          partnerOpts.push(p.id);
        }
        if (primaryId === curPrimary) {
          if (ctx.fusionPolicy !== 'require-all' && curPartner !== null) partnerOpts.push(null);
        } else {
          if (curPartner && curPartner !== primaryId && partnerLegalForSlot(ctx, baseCand.party[i], curPartner) && !partnerOpts.includes(curPartner)) {
            partnerOpts.unshift(curPartner);
          }
          if (ctx.fusionPolicy !== 'require-all') partnerOpts.push(null);
        }
      } else {
        if (primaryId === curPrimary) continue;
        if (curPartner && !partnerLegalForSlot(ctx, baseCand.party[i], curPartner)) continue;
        partnerOpts.push(curPartner);
      }
      for (const partnerId of partnerOpts) {
        if (!continueSearch(ctx)) break;
        if (slotAccepted) break;
        if (primaryId === curPrimary && partnerId === curPartner) continue;
        if (wouldRemoveOnlyRequiredPartner(ctx, state.working, i, partnerId)) continue;
        if (partnerId !== null && !partnerLegalForSlot(ctx, baseCand.party[i], partnerId)) continue;
        const cand = deepClone(baseCand);
        cand.party[i].fusionId = partnerId;
        repairBuild(cand, ctx);
        if (violatesConstraints(cand, ctx)) continue;
        const rec = evaluateRecordCtx(ctx, cand, true, true, state.current);
        if (shouldAcceptCandidate(ctx, rec, state.current)) {
          acceptRecord(state, rec);
          any = true;
          slotAccepted = true;
        }
      }
      if (slotAccepted) break;
    }
  }
  return any;
}

function searchOrder(ctx: Ctx, state: SearchState): boolean {
  if (!moveEnabled(ctx, 'order')) return false;
  let any = false;
  for (let pass = 0; pass < Math.max(1, ctx.variant.orderPasses); pass += 1) {
    let improved = false;
    for (let a = 0; a < MAX_PARTY; a += 1) {
      if (!continueSearch(ctx)) break;
      for (let b = a + 1; b < MAX_PARTY; b += 1) {
        if (!continueSearch(ctx)) break;
        if (slotHasAnyLock(ctx, a) || slotHasAnyLock(ctx, b)) continue;
        if (!state.working.party[a].creatureId && !state.working.party[b].creatureId) continue;
        const cand = deepClone(state.working);
        const tmp = cand.party[a]; cand.party[a] = cand.party[b]; cand.party[b] = tmp;
        for (const r of cand.relics || []) {
          if (r.bearer === a) r.bearer = b;
          else if (r.bearer === b) r.bearer = a;
        }
        repairBuild(cand, ctx);
        if (violatesConstraints(cand, ctx)) continue;
        const rec = evaluateRecordCtx(ctx, cand, true, true, state.current);
        if (shouldAcceptCandidate(ctx, rec, state.current)) {
          state.working = deepClone(rec.build);
          state.current = rec;
          improved = true;
          any = true;
        }
      }
    }
    if (!improved) break;
  }
  return any;
}

/* -------------------------------------------------------------------------- */
/* Gear local search (free policy)                                            */
/* -------------------------------------------------------------------------- */

function acceptRecord(state: SearchState, rec: EvalRecord): void {
  state.working = deepClone(rec.build);
  state.current = rec;
}

function searchTraits(ctx: Ctx, state: SearchState): boolean {
  if (!moveEnabled(ctx, 'traits') || ctx.req.gearPolicy !== 'free') return false;
  if (ctx.traitPool.length === 0) return false;
  const candidates = gearWindow(ctx, ctx.traitPool, TRAIT_TRIES_FULL, TRAIT_WIDE_CHUNK);
  if (candidates.length === 0) return false;
  let any = false;
  const cfg = artifactTierConfig(ctx);
  for (let i = 0; i < MAX_PARTY; i += 1) {
    if (!continueSearch(ctx)) break;
    const slot = state.working.party[i];
    if (!slot.creatureId) continue;
    if (!canFreeEdit(ctx, i, 'traits', 'traits')) continue;
    const targets: { kind: 'artifact' | 'nether'; index: number }[] = [];
    if (slot.artifact.tier >= cfg.traitTier) targets.push({ kind: 'artifact', index: 0 });
    if (artifactReadyForNether(slot, ctx) && slot.nether?.enabled) {
      for (let ni = 0; ni < 3; ni += 1) targets.push({ kind: 'nether', index: ni });
    }
    for (const target of targets) {
      if (!continueSearch(ctx)) break;
      const cur = target.kind === 'artifact' ? state.working.party[i].artifactTraitId : state.working.party[i].nether.traitIds[target.index];
      let bestRec = state.current;
      let bestTrait = cur ?? null;
      for (const t of candidates) {
        if (!continueSearch(ctx)) break;
        if (t.id === cur) continue;
        if (ctx.bannedTraitIds.has(t.id)) continue;
        const m = analyzeTrait(t);
        if ((!isModeled(m) || !isTraitSimulationSafe(t, ctx.data, ctx.index)) && !ctx.requiredTraitIds.includes(t.id)) continue;
        // Avoid swapping to a trait already active elsewhere in the party.
        const others = new Set<string>();
        state.working.party.forEach((s, si) => {
          const p = s.creatureId ? ctx.index.creatureById.get(s.creatureId) : null;
          const fp = s.fusionId ? ctx.index.creatureById.get(s.fusionId) : null;
          if (p?.traitId) others.add(p.traitId);
          if (fp?.traitId) others.add(fp.traitId);
          if (si === i) {
            if (target.kind === 'artifact') {
              if (s.nether?.enabled) for (const nt of s.nether.traitIds || []) if (nt) others.add(nt);
            } else {
              if (s.artifactTraitId) others.add(s.artifactTraitId);
              for (let ni = 0; ni < 3; ni += 1) {
                const nt = s.nether?.traitIds?.[ni];
                if (nt && ni !== target.index) others.add(nt);
              }
            }
            return;
          }
          if (s.artifactTraitId) others.add(s.artifactTraitId);
          if (s.nether?.enabled) for (const nt of s.nether.traitIds || []) if (nt) others.add(nt);
        });
        if (others.has(t.id)) continue;
        const cand = deepClone(state.working);
        if (target.kind === 'artifact') cand.party[i].artifactTraitId = t.id;
        else cand.party[i].nether.traitIds[target.index] = t.id;
        if (violatesConstraints(cand, ctx)) continue;
        const rec = evaluateRecordCtx(ctx, cand, true, true, bestRec);
        if (shouldAcceptCandidate(ctx, rec, bestRec)) { bestRec = rec; bestTrait = t.id; }
      }
      if (bestTrait !== (cur ?? null) && bestRec !== state.current) {
        acceptRecord(state, bestRec);
        any = true;
      }
    }
  }
  return any;
}

function trickModScore(mod: ArtifactMod, role: 'intelligence' | 'attack'): number {
  const m = analyzeArtifactMod(mod);
  if (m.dealtPct.attack) return role === 'attack' ? 100 : 40;
  if (m.dealtPct.spell) return role === 'intelligence' ? 100 : 40;
  if (m.takenLessPct) return 80;
  if (m.classStrengthPct) return 30;
  return m.modeled ? 10 : -1;
}

function statModScore(mod: ArtifactMod, role: 'intelligence' | 'attack'): number {
  const m = analyzeArtifactMod(mod);
  let s = 0;
  for (const [stat, pct] of Object.entries(m.statPct)) {
    const w = stat === role ? 1.5 : stat === 'health' || stat === 'defense' ? 1.1 : stat === 'speed' ? 1.0 : 0.7;
    s += (pct ?? 0) * w;
  }
  return s;
}

function searchGemSpells(ctx: Ctx, state: SearchState): boolean {
  let any = false;
  for (let i = 0; i < MAX_PARTY; i += 1) {
    if (!continueSearch(ctx)) break;
    if (!state.working.party[i].creatureId) continue;
    if (!canFreeEdit(ctx, i, 'gems', 'gems')) continue;
    const klass = effectiveClass(state.working.party[i], ctx.index);
    const pool = gearWindow(ctx, classSpellsFor(ctx, klass), SPELL_TRIES_FULL, SPELL_WIDE_CHUNK);
    if (pool.length === 0) continue;
    const gemCount = Math.min(3, state.working.party[i].gems.length || 3);
    for (let gi = 0; gi < gemCount; gi += 1) {
      if (!continueSearch(ctx)) break;
      const cur = state.working.party[i].gems[gi]?.spellId ?? null;
      let bestRec = state.current;
      let bestSpell = cur;
      for (const sp of pool) {
        if (!continueSearch(ctx)) break;
        if (sp.id === cur) continue;
        if (ctx.bannedSpellIds.has(sp.id)) continue;
        const cand = deepClone(state.working);
        if (!cand.party[i].gems[gi]) cand.party[i].gems[gi] = { spellId: null, tier: 1, propertyIds: [null, null, null] };
        if (cand.party[i].gems.some((g, gj) => gj !== gi && g.spellId === sp.id)) continue;
        cand.party[i].gems[gi].spellId = sp.id;
        repairGemSlotFree(cand.party[i], ctx, cand, i);
        if (violatesConstraints(cand, ctx)) continue;
        const rec = evaluateRecordCtx(ctx, cand, true, true, bestRec);
        if (shouldAcceptCandidate(ctx, rec, bestRec)) { bestRec = rec; bestSpell = sp.id; }
      }
      if (bestSpell !== (state.working.party[i].gems[gi]?.spellId ?? null) && bestRec !== state.current) {
        acceptRecord(state, bestRec);
        any = true;
      }
    }
  }
  return any;
}

function searchGemTiers(ctx: Ctx, state: SearchState): boolean {
  if (ctx.req.gearPolicy !== 'free') return false;
  if (ctx.wideRound > 0) return false;
  const maxTier = gemTierCap(ctx);
  const cost = costMatters(ctx);
  const tiers = Array.from(new Set([1, ...(ctx.data.rules.spellGemRules.propertyTiers ?? [5, 10, 15]), maxTier]))
    .filter((t) => Number.isFinite(t) && t >= 1 && t <= maxTier)
    .sort((a, b) => a - b);
  let any = false;
  for (let i = 0; i < MAX_PARTY; i += 1) {
    if (!continueSearch(ctx)) break;
    if (!state.working.party[i].creatureId) continue;
    if (!canFreeEdit(ctx, i, 'gems', 'gems')) continue;
    for (let gi = 0; gi < state.working.party[i].gems.length; gi += 1) {
      if (!continueSearch(ctx)) break;
      const cur = state.working.party[i].gems[gi]?.tier ?? 1;
      if (cur >= maxTier && !cost) continue;
      let bestRec = state.current;
      let bestTier = cur;
      for (const t of tiers) {
        if (!continueSearch(ctx)) break;
        if (t === cur) continue;
        const cand = deepClone(state.working);
        const gem = cand.party[i].gems[gi];
        if (!gem) continue;
        gem.tier = t;
        sanitizeSlotGems(cand.party[i], ctx, cand, i);
        // Fill newly unlocked property slots with modeled defaults so tier up is evaluated honestly.
        if (gem.spellId) {
          const allowed = propSlotsForTier(t);
          const used = new Set((gem.propertyIds || []).filter(Boolean) as string[]);
          for (let pi = 0; pi < allowed; pi += 1) {
            if (gem.propertyIds[pi]) continue;
            const pick = ctx.gemProps.find((p) => !used.has(p.id));
            if (pick) { gem.propertyIds[pi] = pick.id; used.add(pick.id); }
          }
        }
        if (violatesConstraints(cand, ctx)) continue;
        const rec = evaluateRecordCtx(ctx, cand, true, true, bestRec);
        if (shouldAcceptCandidate(ctx, rec, bestRec)) { bestRec = rec; bestTier = t; }
      }
      if (bestTier !== (state.working.party[i].gems[gi]?.tier ?? 1) && bestRec !== state.current) {
        acceptRecord(state, bestRec);
        any = true;
      }
    }
  }
  return any;
}

function searchGemProperties(ctx: Ctx, state: SearchState): boolean {
  if (!moveEnabled(ctx, 'gems') || ctx.req.gearPolicy !== 'free') return false;
  if (ctx.gemProps.length === 0) return false;
  let any = false;
  for (let i = 0; i < MAX_PARTY; i += 1) {
    if (!continueSearch(ctx)) break;
    if (!state.working.party[i].creatureId) continue;
    if (!canFreeEdit(ctx, i, 'gems', 'gems')) continue;
    for (let gi = 0; gi < state.working.party[i].gems.length; gi += 1) {
      if (!continueSearch(ctx)) break;
      const gemState = state.working.party[i].gems[gi];
      if (!gemState?.spellId) continue;
      const allowed = propSlotsForTier(gemState.tier);
      const propCandidates = gearWindow(ctx, ctx.gemProps, GEM_PROP_TRIES_FULL, GEM_PROP_WIDE_CHUNK);
      if (propCandidates.length === 0) continue;
      const topSet = ctx.gemProps.slice(0, Math.min(allowed, ctx.gemProps.length)).map((p) => p.id);
      const currentSet = (gemState.propertyIds || []).slice(0, allowed).filter(Boolean) as string[];
      const modeledIds = new Set(ctx.gemProps.map((p) => p.id));
      if (ctx.wideRound === 0
        && currentSet.length === Math.min(allowed, ctx.gemProps.length)
        && topSet.every((id) => currentSet.includes(id))
        && currentSet.every((id) => modeledIds.has(id))) continue;
      for (let pi = 0; pi < allowed; pi += 1) {
        if (!continueSearch(ctx)) break;
        const current = state.working.party[i].gems[gi].propertyIds[pi] ?? null;
        let bestRec = state.current;
        let bestProp = current;
        for (const prop of propCandidates) {
          if (!continueSearch(ctx)) break;
          if (prop.id === current) continue;
          if (state.working.party[i].gems[gi].propertyIds.some((p, idx) => idx !== pi && p === prop.id)) continue;
          const cand = deepClone(state.working);
          cand.party[i].gems[gi].propertyIds[pi] = prop.id;
          sanitizeSlotGems(cand.party[i], ctx, cand, i);
          if (violatesConstraints(cand, ctx)) continue;
          const rec = evaluateRecordCtx(ctx, cand, true, true, bestRec);
          if (shouldAcceptCandidate(ctx, rec, bestRec)) { bestRec = rec; bestProp = prop.id; }
        }
        if (bestProp !== current && bestRec !== state.current) {
          acceptRecord(state, bestRec);
          any = true;
        }
      }
    }
  }
  return any;
}

function searchArtifactTypes(ctx: Ctx, state: SearchState): boolean {
  if (!moveEnabled(ctx, 'artifacts') || ctx.req.gearPolicy !== 'free') return false;
  const types = gearWindow(ctx, allowedArtifactTypes(ctx), ART_TYPE_TRIES_FULL, ART_TYPE_WIDE_CHUNK);
  if (types.length === 0) return false;
  let any = false;
  for (let i = 0; i < MAX_PARTY; i += 1) {
    if (!continueSearch(ctx)) break;
    if (!state.working.party[i].creatureId) continue;
    if (!canFreeEdit(ctx, i, 'artifact', 'artifacts')) continue;
    const cur = state.working.party[i].artifact.typeId ?? null;
    let bestRec = state.current;
    let bestType = cur;
    for (const typeId of types) {
      if (!continueSearch(ctx)) break;
      if (typeId === cur) continue;
      const cand = deepClone(state.working);
      cand.party[i].artifact.typeId = typeId;
      if (violatesConstraints(cand, ctx)) continue;
      const rec = evaluateRecordCtx(ctx, cand, true, true, bestRec);
      if (shouldAcceptCandidate(ctx, rec, bestRec)) { bestRec = rec; bestType = typeId; }
    }
    if (bestType !== cur && bestRec !== state.current) {
      acceptRecord(state, bestRec);
      any = true;
    }
  }
  return any;
}

function searchArtifactTiers(ctx: Ctx, state: SearchState): boolean {
  if (!moveEnabled(ctx, 'artifacts') || ctx.req.gearPolicy !== 'free') return false;
  if (ctx.wideRound > 0) return false;
  const cfg = artifactTierConfig(ctx);
  const cost = costMatters(ctx);
  const tiers = Array.from(new Set([
    1, ...cfg.statSlots, ...cfg.trickSlots, cfg.traitTier, cfg.netherTier, cfg.spellTier, cfg.maxTier,
  ])).filter((t) => Number.isFinite(t) && t >= 1 && t <= cfg.maxTier).sort((a, b) => a - b);
  let any = false;
  for (let i = 0; i < MAX_PARTY; i += 1) {
    if (!continueSearch(ctx)) break;
    if (!state.working.party[i].creatureId) continue;
    if (!canFreeEdit(ctx, i, 'artifact', 'artifacts')) continue;
    const curTier = state.working.party[i].artifact.tier;
    const curExtra = !!state.working.party[i].artifact.extraUpgrade;
    if (curTier >= cfg.maxTier && (!extraUpgradeAllowed(ctx) || curExtra) && !cost) continue;
    let bestRec = state.current;
    let bestCombo = `${curTier}|${curExtra ? 1 : 0}`;
    const options: { tier: number; extra: boolean }[] = [];
    for (const t of tiers) options.push({ tier: t, extra: false });
    if (ctx.gear.extraUpgrade && extraUpgradeAllowed(ctx)) {
      for (const t of tiers) if (t >= cfg.netherTier) options.push({ tier: t, extra: true });
    }
    for (const opt of options) {
      if (!continueSearch(ctx)) break;
      if (opt.tier === curTier && opt.extra === curExtra) continue;
      const cand = deepClone(state.working);
      cand.party[i].artifact.tier = opt.tier;
      cand.party[i].artifact.extraUpgrade = opt.extra;
      sanitizeSlotArtifact(cand.party[i], ctx);
      if (violatesConstraints(cand, ctx)) continue;
      const rec = evaluateRecordCtx(ctx, cand, true, true, bestRec);
      if (shouldAcceptCandidate(ctx, rec, bestRec)) {
        bestRec = rec;
        bestCombo = `${opt.tier}|${opt.extra ? 1 : 0}`;
      }
    }
    if (bestCombo !== `${curTier}|${curExtra ? 1 : 0}` && bestRec !== state.current) {
      acceptRecord(state, bestRec);
      any = true;
    }
  }
  return any;
}

function searchArtifactMods(ctx: Ctx, state: SearchState): boolean {
  if (!moveEnabled(ctx, 'artifacts') || ctx.req.gearPolicy !== 'free') return false;
  const cfg = artifactTierConfig(ctx);
  const role = state.working.specializationId ? null : null;
  void role;
  let any = false;
  for (let i = 0; i < MAX_PARTY; i += 1) {
    if (!continueSearch(ctx)) break;
    const slot = state.working.party[i];
    if (!slot.creatureId || !slot.artifact.typeId) continue;
    if (!canFreeEdit(ctx, i, 'artifact', 'artifacts')) continue;
    const slotRole = roleStat(slot, ctx.index);
    const statRanked = [...ctx.statMods].sort((a, b) => statModScore(b, slotRole) - statModScore(a, slotRole) || a.name.localeCompare(b.name)).slice(0, STAT_MOD_RANK);
    const trickRanked = [...ctx.trickMods].sort((a, b) => trickModScore(b, slotRole) - trickModScore(a, slotRole) || a.name.localeCompare(b.name)).slice(0, TRICK_MOD_RANK);
    const statOptions = gearWindow(ctx, statRanked, STAT_MOD_TRIES_FULL, STAT_MOD_WIDE_CHUNK);
    const trickOptions = gearWindow(ctx, trickRanked, TRICK_MOD_TRIES_FULL, TRICK_MOD_WIDE_CHUNK);
    // Stat slots
    for (let si = 0; si < 3; si += 1) {
      if (!continueSearch(ctx)) break;
      if (slot.artifact.tier < (cfg.statSlots[si] ?? 999)) continue;
      if (statOptions.length === 0) continue;
      const cur = state.working.party[i].artifact.statSlots[si] ?? null;
      let bestRec = state.current;
      let bestVal = cur;
      for (const mod of statOptions) {
        if (!continueSearch(ctx)) break;
        if (mod.id === cur) continue;
        const cand = deepClone(state.working);
        cand.party[i].artifact.statSlots[si] = mod.id;
        if (violatesConstraints(cand, ctx)) continue;
        const rec = evaluateRecordCtx(ctx, cand, true, true, bestRec);
        if (shouldAcceptCandidate(ctx, rec, bestRec)) { bestRec = rec; bestVal = mod.id; }
      }
      if (bestVal !== cur && bestRec !== state.current) { acceptRecord(state, bestRec); any = true; }
    }
    // Trick slots
    for (let ti = 0; ti < 2; ti += 1) {
      if (!continueSearch(ctx)) break;
      if (slot.artifact.tier < (cfg.trickSlots[ti] ?? 999)) continue;
      if (trickOptions.length === 0) continue;
      const cur = state.working.party[i].artifact.trickSlots[ti] ?? null;
      let bestRec = state.current;
      let bestVal = cur;
      for (const mod of trickOptions) {
        if (!continueSearch(ctx)) break;
        if (mod.id === cur) continue;
        const cand = deepClone(state.working);
        cand.party[i].artifact.trickSlots[ti] = mod.id;
        if (violatesConstraints(cand, ctx)) continue;
        const rec = evaluateRecordCtx(ctx, cand, true, true, bestRec);
        if (shouldAcceptCandidate(ctx, rec, bestRec)) { bestRec = rec; bestVal = mod.id; }
      }
      if (bestVal !== cur && bestRec !== state.current) { acceptRecord(state, bestRec); any = true; }
    }
  }
  return any;
}

function searchArtifactSpellSlot(ctx: Ctx, state: SearchState): boolean {
  if (!moveEnabled(ctx, 'artifacts') || ctx.req.gearPolicy !== 'free') return false;
  const cfg = artifactTierConfig(ctx);
  const spells = [...ctx.topSpellsAll].filter((s) => !ctx.bannedSpellIds.has(s.id)).slice(0, 16);
  for (const sid of ctx.requiredSpellIds) {
    const sp = ctx.index.spellById.get(sid);
    if (sp && !ctx.bannedSpellIds.has(sid) && !spells.some((x) => x.id === sp.id)) spells.unshift(sp);
  }
  if (spells.length === 0) return false;
  const spellOptions = gearWindow(ctx, spells, ART_SPELL_TRIES_FULL, ART_SPELL_WIDE_CHUNK);
  if (spellOptions.length === 0) return false;
  let any = false;
  for (let i = 0; i < MAX_PARTY; i += 1) {
    if (!continueSearch(ctx)) break;
    const slot = state.working.party[i];
    if (!slot.creatureId || !slot.artifact.typeId) continue;
    if (slot.artifact.tier < cfg.spellTier) continue;
    if (!canFreeEdit(ctx, i, 'artifact', 'artifacts')) continue;
    const cur = slot.artifact.spellSlotId ?? null;
    let bestRec = state.current;
    let bestVal = cur;
    for (const sp of spellOptions) {
      if (!continueSearch(ctx)) break;
      if (sp.id === cur) continue;
      const cand = deepClone(state.working);
      cand.party[i].artifact.spellSlotId = sp.id;
      if (violatesConstraints(cand, ctx)) continue;
      const rec = evaluateRecordCtx(ctx, cand, true, true, bestRec);
      if (shouldAcceptCandidate(ctx, rec, bestRec)) { bestRec = rec; bestVal = sp.id; }
    }
    if (bestVal !== cur && bestRec !== state.current) { acceptRecord(state, bestRec); any = true; }
  }
  return any;
}

function searchRelics(ctx: Ctx, state: SearchState): boolean {
  if (!moveEnabled(ctx, 'relics') || ctx.req.gearPolicy !== 'free') return false;
  const hardRd = ctx.req.acquisition.hardMaxRd;
  if (hardRd != null && hardRd < 65) return false;
  const rankCap = relicRankCap(ctx);
  if (rankCap <= 0) return false;
  const targetRank = clampRelicRank(ctx, ctx.gear.relicRank);
  if (targetRank <= 0) return false;
  const allowed = eligibleRelicIds(ctx);
  if (allowed.length === 0) return false;
  const relicScoreForSlot = (slot: PartySlot, relicId: string): number => {
    const relic = ctx.index.relicById.get(relicId);
    if (!relic) return -1;
    const m = analyzeRelic(relic, targetRank);
    const role = roleStat(slot, ctx.index);
    const want = role === 'intelligence' ? 'Intelligence' : 'Attack';
    let s = 0;
    if ((relic.statBonus || '').toLowerCase() === want.toLowerCase()) s += 100;
    for (const tag of effectTagsOf(m)) s += (TAG_HEURISTIC[tag] ?? 0) * 2;
    s += (m.rules?.length ?? 0) * 4;
    if (m.statBonus) s += 20;
    return s;
  };
  let any = false;
  // Identity + rank per bearer.
  for (let i = 0; i < MAX_PARTY; i += 1) {
    if (!continueSearch(ctx)) break;
    if (!state.working.party[i].creatureId || relicSlotLocked(ctx, i)) continue;
    const planIdx = state.working.relics.findIndex((r) => r.bearer === i);
    const curPlan = planIdx >= 0 ? state.working.relics[planIdx] : null;
    const curId = curPlan?.relicId ?? null;
    let bestRec = state.current;
    let bestId = curId;
    let bestRank = curPlan?.rank ?? targetRank;
    const slotRelicOptions = [...allowed]
      .sort((a, b) => relicScoreForSlot(state.working.party[i], b) - relicScoreForSlot(state.working.party[i], a) || a.localeCompare(b));
    const windowedRelics = gearWindow(ctx, slotRelicOptions, RELIC_TRIES_FULL, RELIC_WIDE_CHUNK);
    const candidateIds = Array.from(new Set([
      ...ctx.requiredRelicIds.filter((id) => allowed.includes(id)),
      ...(curId ? [curId] : []),
      ...windowedRelics,
    ]));
    for (const relicId of candidateIds) {
      if (!continueSearch(ctx)) break;
      if (relicId === curId) continue;
      if (state.working.relics.some((r, idx) => idx !== planIdx && r.bearer !== i && r.relicId === relicId)) continue;
      const cand = deepClone(state.working);
      if (planIdx >= 0) {
        cand.relics[planIdx].relicId = relicId;
        cand.relics[planIdx].rank = targetRank;
      } else {
        cand.relics.push({ id: `relic_opt_${i}`, relicId, bearer: i, rank: targetRank });
      }
      if (violatesConstraints(cand, ctx)) continue;
      const rec = evaluateRecordCtx(ctx, cand, true, true, bestRec);
      if (shouldAcceptCandidate(ctx, rec, bestRec)) { bestRec = rec; bestId = relicId; bestRank = targetRank; }
    }
    // Rank options for current identity (free initial fill uses max rank unless cost-aware).
    if (ctx.wideRound === 0 && curId && (costMatters(ctx) || (state.working.relics[planIdx]?.rank ?? 1) < targetRank)) {
      const rankOptions = Array.from(new Set([1, 25, 50, 100, targetRank]))
        .filter((r) => r >= 1 && r <= rankCap)
        .sort((a, b) => a - b);
      for (const rank of rankOptions) {
        if (!continueSearch(ctx)) break;
        if (rank === (state.working.relics[planIdx]?.rank ?? 1)) continue;
        const cand = deepClone(state.working);
        cand.relics[planIdx].rank = rank;
        if (violatesConstraints(cand, ctx)) continue;
        const rec = evaluateRecordCtx(ctx, cand, true, true, bestRec);
        if (shouldAcceptCandidate(ctx, rec, bestRec)) { bestRec = rec; bestRank = rank; }
      }
    }
    if (bestRec !== state.current) {
      acceptRecord(state, bestRec);
      any = true;
      void bestId; void bestRank;
    }
  }
  // Bearer swaps between unlocked slots (normal windows only; identity ranking is revisited in wide rounds).
  if (ctx.wideRound === 0) for (let i = 0; i < MAX_PARTY; i += 1) {
    if (!continueSearch(ctx)) break;
    if (relicSlotLocked(ctx, i)) continue;
    for (let j = i + 1; j < MAX_PARTY; j += 1) {
      if (!continueSearch(ctx)) break;
      if (relicSlotLocked(ctx, j)) continue;
      if (!state.working.party[i].creatureId && !state.working.party[j].creatureId) continue;
      const pi = state.working.relics.findIndex((r) => r.bearer === i);
      const pj = state.working.relics.findIndex((r) => r.bearer === j);
      if (pi < 0 || pj < 0) continue;
      if (state.working.relics[pi].relicId === state.working.relics[pj].relicId) continue;
      const cand = deepClone(state.working);
      const a = cand.relics[pi]; const b = cand.relics[pj];
      const ar = a.relicId; const br = b.relicId;
      a.relicId = br; b.relicId = ar;
      if (violatesConstraints(cand, ctx)) continue;
      const rec = evaluateRecordCtx(ctx, cand, true, true, state.current);
      if (shouldAcceptCandidate(ctx, rec, state.current)) {
        acceptRecord(state, rec);
        any = true;
      }
    }
  }
  return any;
}

function searchSpecPerkRanks(ctx: Ctx, state: SearchState): boolean {
  if (!moveEnabled(ctx, 'perks') || ctx.req.gearPolicy !== 'free') return false;
  if (ctx.wideRound > 0) return false;
  const spec = state.working.specializationId ? ctx.index.specById.get(state.working.specializationId) : null;
  if (!spec) return false;
  const perks = specPerks(state.working, ctx.data);
  const positionalInert = inertPositionalPerkIds(state.working, ctx.data);
  let any = false;
  for (const p of perks) {
    if (!continueSearch(ctx)) break;
    if (p.ascension && !ascensionAllowed(ctx)) continue;
    // Disabled positional perks are inert: never spend points ranking them (keep any existing rank as-is).
    if (positionalInert.has(p.id) && !ctx.requiredPerkIds.includes(p.id)) continue;
    const maxRank = Math.max(1, p.ranks || 1);
    const cur = state.working.perkRanks?.[p.id] ?? 0;
    let bestRec = state.current;
    let bestRank = cur;
    for (let rank = 0; rank <= maxRank; rank += 1) {
      if (!continueSearch(ctx)) break;
      if (rank === cur) continue;
      const cand = deepClone(state.working);
      if (!cand.perkRanks) cand.perkRanks = {};
      if (rank === 0) delete cand.perkRanks[p.id];
      else cand.perkRanks[p.id] = rank;
      if (violatesConstraints(cand, ctx)) continue;
      const rec = evaluateRecordCtx(ctx, cand, true, true, bestRec);
      if (shouldAcceptCandidate(ctx, rec, bestRec)) { bestRec = rec; bestRank = rank; }
    }
    if (bestRank !== cur && bestRec !== state.current) {
      acceptRecord(state, bestRec);
      any = true;
    }
  }
  return any;
}

function uniqueLegalAnointments(ctx: Ctx, build: Build): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const pid of build.anointments || []) {
    if (typeof pid !== 'string' || !pid || seen.has(pid)) continue;
    const perk = ctx.index.perkById.get(pid);
    if (!perk || !perk.anointmentEligible) continue;
    seen.add(pid);
    out.push(pid);
  }
  return out;
}

function searchAnointments(ctx: Ctx, state: SearchState): boolean {
  if (!moveEnabled(ctx, 'perks') || ctx.req.gearPolicy !== 'free') return false;
  if (!anointmentsAllowed(ctx)) return false;
  if (ctx.topPerks.length === 0) return false;
  const hardRd = ctx.req.acquisition.hardMaxRd;
  if (hardRd != null && hardRd < 415) return false;
  const cap = Math.max(0, anointmentCap(state.working, ctx.data));
  if (cap === 0) return false;
  const positionalInert = inertPositionalPerkIds(state.working, ctx.data);
  const candidates = gearWindow(
    ctx,
    ctx.topPerks.filter((p) => p.anointmentEligible && !p.ascension && !ctx.bannedPerkIds.has(p.id) && !positionalInert.has(p.id)),
    ANOINT_TRIES_FULL,
    ANOINT_WIDE_CHUNK,
  );
  if (candidates.length === 0) return false;
  let any = false;
  for (let pass = 0; pass < 2; pass += 1) {
    if (!continueSearch(ctx)) break;
    let improved = false;
    for (let ai = 0; ai < cap; ai += 1) {
      if (!continueSearch(ctx)) break;
      const baseList = uniqueLegalAnointments(ctx, state.working).slice(0, cap);
      const currentAt = baseList[ai] ?? null;
      let bestRec = state.current;
      const others = new Set(baseList.filter((_, idx) => idx !== ai));
      for (const p of candidates) {
        if (!continueSearch(ctx)) break;
        if (others.has(p.id) || p.id === currentAt) continue;
        const cand = deepClone(state.working);
        const next = [...uniqueLegalAnointments(ctx, cand).slice(0, cap)];
        if (ai < next.length) next[ai] = p.id;
        else next.push(p.id);
        const deduped: string[] = [];
        for (const pid of next) if (!deduped.includes(pid)) deduped.push(pid);
        cand.anointments = deduped.slice(0, cap);
        if (!cand.anointments.includes(p.id)) continue;
        if (violatesConstraints(cand, ctx)) continue;
        const rec = evaluateRecordCtx(ctx, cand, true, true, bestRec);
        if (shouldAcceptCandidate(ctx, rec, bestRec)) bestRec = rec;
      }
      if (bestRec !== state.current) {
        acceptRecord(state, bestRec);
        improved = true;
        any = true;
      }
    }
    if (!improved) break;
  }
  return any;
}

function allowedCardsForSearch(ctx: Ctx): CardSet[] {
  const out: CardSet[] = [];
  const seen = new Set<string>();
  for (const cid of ctx.requiredCardIds) {
    const card = ctx.index.cardById.get(cid);
    if (card && !ctx.bannedCardIds.has(cid) && !seen.has(cid)) { seen.add(cid); out.push(card); }
  }
  for (const { card } of ctx.topCards) {
    if (seen.has(card.id) || ctx.bannedCardIds.has(card.id)) continue;
    seen.add(card.id);
    out.push(card);
    if (out.length >= 12) break;
  }
  return out;
}

function searchCards(ctx: Ctx, state: SearchState): boolean {
  if (!moveEnabled(ctx, 'cards') || ctx.req.gearPolicy !== 'free') return false;
  const cardCap = cardTierCap(ctx);
  if (cardCap <= 0) return false;
  const allowed = allowedCardsForSearch(ctx);
  if (allowed.length === 0) return false;
  const cardPool = gearWindow(ctx, allowed, CARD_TRIES_FULL, CARD_WIDE_CHUNK);
  if (cardPool.length === 0) return false;
  let any = false;
  const maxTierFor = (card: CardSet) => Math.max(1, Math.min(cardCap, card.tiers.length || 1));
  for (let slot = 0; slot < 6; slot += 1) {
    if (!continueSearch(ctx)) break;
    const entries = Object.entries(state.working.cardTargets || {}).filter(([, v]) => (v ?? 0) > 0);
    entries.sort(([a], [b]) => a.localeCompare(b));
    const curId = slot < entries.length ? entries[slot][0] : null;
    const curTier = curId ? entries[slot][1] : null;
    let bestRec = state.current;
    for (const card of cardPool) {
      if (!continueSearch(ctx)) break;
      if (card.id === curId) continue;
      if (entries.some(([id]) => id === card.id)) continue;
      const cand = deepClone(state.working);
      const tier = maxTierFor(card);
      if (curId && entries.length > 0) {
        cand.cardTargets = {};
        entries.forEach(([id, t], idx) => {
          const targetId = idx === slot ? card.id : id;
          const targetTier = idx === slot ? tier : t;
          cand.cardTargets![targetId] = Math.max(1, Math.min(3, Math.round(targetTier)));
        });
      } else {
        cand.cardTargets = { ...(cand.cardTargets || {}), [card.id]: tier };
      }
      if (violatesConstraints(cand, ctx)) continue;
      const rec = evaluateRecordCtx(ctx, cand, true, true, bestRec);
      if (shouldAcceptCandidate(ctx, rec, bestRec)) bestRec = rec;
    }
    // Removal option for incumbent (never required).
    if (curId && !ctx.requiredCardIds.includes(curId)) {
      const cand = deepClone(state.working);
      if (cand.cardTargets) delete cand.cardTargets[curId];
      if (!violatesConstraints(cand, ctx)) {
        const rec = evaluateRecordCtx(ctx, cand, true, true, bestRec);
        if (shouldAcceptCandidate(ctx, rec, bestRec)) bestRec = rec;
      }
    }
    if (bestRec !== state.current) {
      acceptRecord(state, bestRec);
      any = true;
    }
  }
  // Tier search on current targets (free initial fills max tier; only useful when tier is below max or cost-aware).
  if (ctx.wideRound === 0) for (const [cid, curTier] of Object.entries(state.working.cardTargets || {})) {
    if (!continueSearch(ctx)) break;
    if (!((curTier ?? 0) > 0)) continue;
    const card = ctx.index.cardById.get(cid);
    if (!card) continue;
    const maxTier = maxTierFor(card);
    if (curTier >= maxTier && !costMatters(ctx)) continue;
    let bestRec = state.current;
    let bestTier = curTier;
    for (let tier = 1; tier <= maxTier; tier += 1) {
      if (!continueSearch(ctx)) break;
      if (tier === curTier) continue;
      const cand = deepClone(state.working);
      cand.cardTargets[cid] = tier;
      if (violatesConstraints(cand, ctx)) continue;
      const rec = evaluateRecordCtx(ctx, cand, true, true, bestRec);
      if (shouldAcceptCandidate(ctx, rec, bestRec)) { bestRec = rec; bestTier = tier; }
    }
    if (bestTier !== curTier && bestRec !== state.current) {
      acceptRecord(state, bestRec);
      any = true;
    }
  }
  return any;
}

function searchGuilds(ctx: Ctx, state: SearchState): boolean {
  if (!moveEnabled(ctx, 'cards') || ctx.req.gearPolicy !== 'free') return false;
  if (!guildsAllowed(ctx)) return false;
  const hardRd = ctx.req.acquisition.hardMaxRd;
  if (hardRd != null && hardRd < 415) return false;
  if (!ctx.req.sim.baseline.guildBonuses && ctx.requiredGuildIds.length === 0) return false;
  const allGuilds = ctx.data.reference.guilds.filter((g) => !ctx.bannedGuildIds.has(g.id));
  if (allGuilds.length === 0) return false;
  const guilds = gearWindow(ctx, allGuilds, GUILD_TRIES_FULL, GUILD_WIDE_CHUNK);
  if (guilds.length === 0) return false;
  let any = false;
  // Ensure at least one guild target exists when guild baseline is on.
  if (ctx.wideRound === 0 && ctx.req.sim.baseline.guildBonuses && ctx.requiredGuildIds.length === 0) {
    const entries = Object.entries(state.working.guildTargets || {}).filter(([, r]) => (r ?? 0) > 0);
    if (entries.length === 0) {
      for (const g of allGuilds) {
        if (!continueSearch(ctx)) break;
        const cand = deepClone(state.working);
        cand.guildTargets = { ...(cand.guildTargets || {}), [g.id]: 50 };
        if (violatesConstraints(cand, ctx)) continue;
        const rec = evaluateRecordCtx(ctx, cand);
        if (shouldAcceptCandidate(ctx, rec, state.current)) { acceptRecord(state, rec); any = true; break; }
      }
    }
  }
  // Identity change for each target slot (with required guilds preserved).
  for (let slot = 0; slot < 3; slot += 1) {
    if (!continueSearch(ctx)) break;
    const entries = Object.entries(state.working.guildTargets || {}).filter(([, r]) => (r ?? 0) > 0);
    entries.sort(([a], [b]) => a.localeCompare(b));
    const curId = slot < entries.length ? entries[slot][0] : null;
    if (!curId) continue;
    let bestRec = state.current;
    for (const g of guilds) {
      if (!continueSearch(ctx)) break;
      if (g.id === curId) continue;
      if (entries.some(([id]) => id === g.id)) continue;
      const cand = deepClone(state.working);
      if (curId) {
        cand.guildTargets = {};
        entries.forEach(([id, r], idx) => {
          cand.guildTargets![idx === slot ? g.id : id] = Math.max(1, Math.min(50, Math.round(r)));
        });
      } else {
        cand.guildTargets = { ...(cand.guildTargets || {}), [g.id]: 50 };
      }
      if (violatesConstraints(cand, ctx)) continue;
      const rec = evaluateRecordCtx(ctx, cand, true, true, bestRec);
      if (shouldAcceptCandidate(ctx, rec, bestRec)) bestRec = rec;
    }
    if (curId && !ctx.requiredGuildIds.includes(curId)) {
      const cand = deepClone(state.working);
      if (cand.guildTargets) delete cand.guildTargets[curId];
      if (!violatesConstraints(cand, ctx)) {
        const rec = evaluateRecordCtx(ctx, cand, true, true, bestRec);
        if (shouldAcceptCandidate(ctx, rec, bestRec)) bestRec = rec;
      }
    }
    if (bestRec !== state.current) { acceptRecord(state, bestRec); any = true; }
  }
  // Rank search (free initial fills rank 50; only useful when below max or cost-aware).
  if (ctx.wideRound === 0) for (const [gid, curRank] of Object.entries(state.working.guildTargets || {})) {
    if (!continueSearch(ctx)) break;
    if (!((curRank ?? 0) > 0)) continue;
    if (curRank >= 50 && !costMatters(ctx)) continue;
    let bestRec = state.current;
    let bestRank = curRank;
    for (const rank of Array.from(new Set([1, 25, 50])).sort((a, b) => a - b)) {
      if (!continueSearch(ctx)) break;
      if (rank === curRank) continue;
      const cand = deepClone(state.working);
      cand.guildTargets[gid] = rank;
      if (violatesConstraints(cand, ctx)) continue;
      const rec = evaluateRecordCtx(ctx, cand, true, true, bestRec);
      if (shouldAcceptCandidate(ctx, rec, bestRec)) { bestRec = rec; bestRank = rank; }
    }
    if (bestRank !== curRank && bestRec !== state.current) { acceptRecord(state, bestRec); any = true; }
  }
  return any;
}

function refineGearAfterStructure(ctx: Ctx, state: SearchState): void {
  if (!continueSearch(ctx)) return;
  ctx.gearFullWindows = false;
  if (moveEnabled(ctx, 'traits')) searchTraits(ctx, state);
  if (!continueSearch(ctx)) return;
  if (moveEnabled(ctx, 'gems')) {
    searchGemTiers(ctx, state);
    searchGemProperties(ctx, state);
    searchGemSpells(ctx, state);
  }
  if (!continueSearch(ctx)) return;
  if (moveEnabled(ctx, 'artifacts')) {
    searchArtifactTypes(ctx, state);
    searchArtifactTiers(ctx, state);
    searchArtifactMods(ctx, state);
    searchArtifactSpellSlot(ctx, state);
  }
  if (!continueSearch(ctx)) return;
  if (moveEnabled(ctx, 'relics')) searchRelics(ctx, state);
  if (!continueSearch(ctx)) return;
  if (moveEnabled(ctx, 'perks')) {
    searchSpecPerkRanks(ctx, state);
    searchAnointments(ctx, state);
  }
  if (!continueSearch(ctx)) return;
  if (moveEnabled(ctx, 'cards')) {
    searchCards(ctx, state);
    searchGuilds(ctx, state);
  }
}

function runGearPlan(ctx: Ctx, state: SearchState, pct: number): boolean {
  const before = state.current.sig;
  if (!continueSearch(ctx)) return false;
  if (moveEnabled(ctx, 'traits')) { emit(ctx, 'Searching trait placement', pct, `pool ${ctx.traitPool.length}`); searchTraits(ctx, state); }
  if (continueSearch(ctx) && moveEnabled(ctx, 'gems')) {
    emit(ctx, 'Searching Spell Gems', pct + 2, 'spells, tiers, properties');
    searchGemTiers(ctx, state);
    searchGemProperties(ctx, state);
    searchGemSpells(ctx, state);
  }
  if (continueSearch(ctx) && moveEnabled(ctx, 'artifacts')) {
    emit(ctx, 'Searching Artifacts', pct + 5, 'type, tier, stat/trick mods, spell slot');
    searchArtifactTypes(ctx, state);
    searchArtifactTiers(ctx, state);
    searchArtifactMods(ctx, state);
    searchArtifactSpellSlot(ctx, state);
  }
  if (continueSearch(ctx) && moveEnabled(ctx, 'relics')) {
    emit(ctx, 'Searching Relics', pct + 8, 'identity, bearer, rank');
    searchRelics(ctx, state);
  }
  if (continueSearch(ctx) && moveEnabled(ctx, 'perks')) {
    emit(ctx, 'Searching Perks & Anointments', pct + 10, 'spec perk ranks, anointments');
    searchSpecPerkRanks(ctx, state);
    searchAnointments(ctx, state);
  }
  if (continueSearch(ctx) && moveEnabled(ctx, 'cards')) {
    emit(ctx, 'Searching Cards & Guilds', pct + 12, 'sets, tiers, guilds');
    searchCards(ctx, state);
    searchGuilds(ctx, state);
  }
  return state.current.sig !== before;
}

function structuralRefinePass(ctx: Ctx, state: SearchState): boolean {
  let changed = false;
  if (continueSearch(ctx) && moveEnabled(ctx, 'roster') && rosterSweep(ctx, state)) changed = true;
  if (continueSearch(ctx) && moveEnabled(ctx, 'fusions') && fusionSweep(ctx, state)) changed = true;
  if (continueSearch(ctx) && moveEnabled(ctx, 'fusions') && swapFusionPartnersSweep(ctx, state)) changed = true;
  if (continueSearch(ctx) && moveEnabled(ctx, 'roster') && moveEnabled(ctx, 'fusions') && swapFusionRolesSweep(ctx, state)) changed = true;
  if (continueSearch(ctx) && moveEnabled(ctx, 'roster') && rosterExchangeSweep(ctx, state)) changed = true;
  if (continueSearch(ctx) && changed && moveEnabled(ctx, 'roster') && moveEnabled(ctx, 'fusions') && jointSweep(ctx, state)) changed = true;
  return changed;
}

/* -------------------------------------------------------------------------- */
/* Specialization selection                                                   */
/* -------------------------------------------------------------------------- */

function allowedSpecs(ctx: Ctx) {
  if (ctx.req.specMode !== 'choose') return [];
  const allowed = Array.isArray(ctx.req.allowedSpecIds) ? new Set(ctx.req.allowedSpecIds) : null;
  return ctx.data.specs.filter((s) => !allowed || allowed.has(s.id));
}

function specCandidateRecord(ctx: Ctx, state: SearchState, specId: string): EvalRecord {
  const cand = deepClone(state.working);
  cand.specializationId = specId;
  if (moveEnabled(ctx, 'perks')) {
    if (ctx.req.gearPolicy === 'free') {
      cand.perkRanks = {};
      cand.anointments = [];
      fillPerks(cand, ctx, 'initial');
    } else {
      // Keep existing anointment identities; sanitize and top up empty slots per policy.
      sanitizePerks(cand, ctx);
      fillPerks(cand, ctx, 'repair');
    }
  }
  sanitizePerks(cand, ctx);
  sanitizeBuildLegality(cand, ctx);
  return evaluateRecordCtx(ctx, cand);
}

function chooseBestSpecification(ctx: Ctx, state: SearchState): string[] {
  const records: EvalRecord[] = [];
  for (const spec of allowedSpecs(ctx)) {
    if (!continueSearch(ctx)) break;
    records.push(specCandidateRecord(ctx, state, spec.id));
  }
  records.sort((a, b) => compareRecords(a, b, ctx));
  let bestRec = state.current;
  for (const rec of records) {
    if (shouldAcceptCandidate(ctx, rec, bestRec)) bestRec = rec;
  }
  if (bestRec !== state.current) {
    state.working = deepClone(bestRec.build);
    state.current = bestRec;
  }
  const ids: string[] = [];
  for (const rec of records) {
    const id = rec.build.specializationId;
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids.slice(0, 8);
}

function revisitSpecifications(ctx: Ctx, state: SearchState, topSpecIds: string[]): void {
  if (topSpecIds.length === 0) return;
  let bestRec = state.current;
  for (const specId of topSpecIds) {
    if (!continueSearch(ctx)) break;
    if (!ctx.index.specById.has(specId)) continue;
    if (Array.isArray(ctx.req.allowedSpecIds) && !ctx.req.allowedSpecIds.includes(specId)) continue;
    const rec = specCandidateRecord(ctx, state, specId);
    if (shouldAcceptCandidate(ctx, rec, bestRec)) bestRec = rec;
  }
  if (bestRec === state.current) return;
  if (!bestRec) return;
  state.working = deepClone(bestRec.build);
  state.current = bestRec;
  // A spec switch can change which roster/fusion/trait package is best; re-search and re-refine gear.
  let changed = true;
  if (moveEnabled(ctx, 'roster') || moveEnabled(ctx, 'fusions')) {
    changed = false;
    if (continueSearch(ctx) && moveEnabled(ctx, 'fusions') && fusionSweep(ctx, state)) changed = true;
    if (continueSearch(ctx) && moveEnabled(ctx, 'roster') && rosterSweep(ctx, state)) changed = true;
    if (continueSearch(ctx) && moveEnabled(ctx, 'fusions') && fusionSweep(ctx, state)) changed = true;
    if (continueSearch(ctx) && moveEnabled(ctx, 'roster') && moveEnabled(ctx, 'fusions') && jointSweep(ctx, state)) changed = true;
  }
  if (changed) refineGearAfterStructure(ctx, state);
  else if (moveEnabled(ctx, 'perks')) {
    searchSpecPerkRanks(ctx, state);
    searchAnointments(ctx, state);
  }
}

/* -------------------------------------------------------------------------- */
/* Explainability helpers                                                     */
/* -------------------------------------------------------------------------- */

function fusionPolicyNote(): string {
  const c = FUSION_POLICY_COEFFICIENTS;
  return `Fusion policy: any = pure objective score; prefer (default) = +${c.preferPerFusedSlot} per fused slot and +${c.preferPerPreservedExistingPair} per preserved existing fusion pair (near-tie preference); require-all = every filled slot must be fused when feasible (-${c.requireAllMissingSlotPenalty} per unfilled slot while searching, best-effort warning if impossible); preserve-existing = existing non-null fusion pairs are kept (previously unfused slots may still be fused). Existing fusion partners remain eligible even when outside the candidate pool.`;
}

function gearPolicyNote(ctx: Ctx): string {
  const policyDef = GEAR_POLICIES.find((g) => g.id === ctx.req.gearPolicy);
  return `Artifact, Nether & gems policy: ${policyDef?.label ?? ctx.req.gearPolicy}. ${policyDef?.hint ?? ''}`;
}

function formatInteger(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

function candidateLabel(rec: EvalRecord, ctx: Ctx): string {
  const names = rec.build.party.map((s) => {
    const p = s.creatureId ? ctx.index.creatureById.get(s.creatureId)?.name : '';
    const f = s.fusionId ? ctx.index.creatureById.get(s.fusionId)?.name : '';
    return p ? (f ? `${p} + ${f}` : p) : '';
  }).filter(Boolean);
  const base = names.slice(0, 3).join(' / ') + (names.length > 3 ? ` +${names.length - 3}` : '');
  const d = rec.dummy.metrics;
  const e = rec.enemy.metrics;
  const tail = `dummy ${formatInteger(d.expectedDamage)} · enemy ${e.survivabilityPct}% HP`;
  return base ? `${base} · ${tail}` : tail;
}

function baselineLabel(build: Build, ctx: Ctx): string {
  const spec = build.specializationId ? ctx.index.specById.get(build.specializationId)?.name : null;
  return `${build.name || 'Current build'}${spec ? ` (${spec})` : ''}`;
}

function candidateSummary(rec: EvalRecord, ctx: Ctx): string {
  const d = rec.dummy.metrics;
  const e = rec.enemy.metrics;
  const ttk = d.ttkTurns != null ? `kills in ${d.ttkTurns} turn${d.ttkTurns === 1 ? '' : 's'}` : `no kill in ${ctx.req.sim.horizon} turns`;
  const cov = rec.coverageTiers;
  const enemyClear = e.clearTurns != null ? `clears in ${e.clearTurns}t` : `enemy HP left ${e.enemyHpRemainingPct}%`;
  return `Dummy: ${formatInteger(d.expectedDamage)} damage (${ttk}); Enemy attack: ${e.survivabilityPct}% team HP left, ${e.deaths} death${e.deaths === 1 ? '' : 's'}, control ${e.controlQuality.toFixed(2)}, ${enemyClear}; clauses exact ${cov.exact} / approx ${cov.approx} / unmodeled ${cov.unmodeled}.`;
}

function describeChanges(original: Build, result: Build, ctx: Ctx): string[] {
  const out: string[] = [];
  const nameOf = (id: string | null | undefined) => (id ? ctx.index.creatureById.get(id)?.name ?? id : '—');
  const origOrder = original.party.map((s) => s.creatureId);
  const resOrder = result.party.map((s) => s.creatureId);
  if (JSON.stringify(origOrder) !== JSON.stringify(resOrder)) {
    out.push(`Party: ${resOrder.filter(Boolean).map((id) => nameOf(id)).join(', ') || 'empty'}`);
  }
  const fusionPairList = (b: Build) => b.party
    .filter((s) => s.creatureId && s.fusionId)
    .map((s) => `${s.creatureId}=>${s.fusionId}`)
    .sort();
  if (JSON.stringify(fusionPairList(original)) !== JSON.stringify(fusionPairList(result))) {
    const resultFused = result.party.filter((s) => s.creatureId && s.fusionId);
    if (resultFused.length === 0) out.push('Fusions: removed (all creatures unfused)');
    else out.push('Fusions: ' + resultFused.map((s) => `${nameOf(s.creatureId)} + ${nameOf(s.fusionId)}`).join(', '));
  }
  if ((original.specializationId ?? null) !== (result.specializationId ?? null)) {
    out.push(`Specialization: ${result.specializationId ? ctx.index.specById.get(result.specializationId)?.name ?? result.specializationId : 'none'}`);
  }
  const gemStr = (b: Build) => b.party.map((s) => (s.gems || []).map((g) => `${g.spellId ?? ''}:${g.tier}:${(g.propertyIds || []).filter(Boolean).join('+')}`).join(',')).join(' | ');
  if (gemStr(original) !== gemStr(result)) {
    const names = result.party.flatMap((s) => (s.gems || []).map((g) => (g.spellId ? ctx.index.spellById.get(g.spellId)?.name : null)).filter(Boolean)) as string[];
    const propNames = result.party.flatMap((s) => (s.gems || []).flatMap((g) => (g.propertyIds || []).filter(Boolean).map((pid) => ctx.index.gemPropById.get(pid!)?.name ?? pid))) as string[];
    const tiers = [...new Set(result.party.flatMap((s) => (s.gems || []).filter((g) => g.spellId).map((g) => g.tier)))];
    const parts: string[] = [];
    if (names.length) parts.push([...new Set(names)].slice(0, 8).join(', '));
    if (tiers.length) parts.push(`tiers ${tiers.join('/')}`);
    if (propNames.length) parts.push(`properties: ${[...new Set(propNames)].slice(0, 6).join(', ')}`);
    out.push(`Spell Gems: ${parts.join(' · ') || 'updated'}`);
  }
  const netherSpellStr = (b: Build) => b.party.map((s) => (s.nether?.spellIds || []).map((id) => id ?? '').join(',')).join(' | ');
  if (netherSpellStr(original) !== netherSpellStr(result)) {
    const spellNames = result.party.flatMap((s) => (s.nether?.spellIds || []).filter(Boolean).map((id) => ctx.index.spellById.get(id!)?.name ?? id));
    out.push(`Nether spells: ${[...new Set(spellNames)].slice(0, 6).join(', ') || 'none'}`);
  }
  const artStr = (b: Build) => b.party.map((s) => `${s.artifact.typeId}:${s.artifact.tier}:${s.artifact.extraUpgrade ? 'x' : ''}:${s.artifact.statSlots.join(',')}:${s.artifact.trickSlots.join(',')}:${s.artifact.spellSlotId ?? ''}`).join(' | ');
  if (artStr(original) !== artStr(result)) {
    const parts = result.party.filter((s) => s.creatureId && s.artifact.typeId).slice(0, 2).map((s) => {
      const mods = [...(s.artifact.statSlots || []), ...(s.artifact.trickSlots || [])]
        .filter(Boolean)
        .map((id) => ctx.index.artModById.get(id!)?.name ?? id)
        .filter(Boolean);
      const sp = s.artifact.spellSlotId ? ctx.index.spellById.get(s.artifact.spellSlotId)?.name : null;
      const bits = [`${ctx.index.artifactTypeById.get(s.artifact.typeId!)?.name ?? s.artifact.typeId} T${s.artifact.tier}${s.artifact.extraUpgrade ? '+' : ''}`];
      if (mods.length) bits.push(mods.join('/'));
      if (sp) bits.push(`spell ${sp}`);
      return bits.join(' · ');
    });
    out.push(`Artifacts: ${parts.join('; ')}${result.party.length > 2 ? '…' : ''}`);
  }
  const trStr = (b: Build) => b.party.map((s) => `${s.artifactTraitId ?? ''}/${(s.nether?.traitIds || []).join(',')}`).join(' | ');
  if (trStr(original) !== trStr(result)) {
    const artifactTraits = result.party.map((s) => s.artifactTraitId).filter(Boolean).map((id) => ctx.index.traitById.get(id!)?.name ?? id);
    const netherTraits = result.party.flatMap((s) => (s.nether?.enabled ? s.nether.traitIds : [])).filter(Boolean).map((id) => ctx.index.traitById.get(id!)?.name ?? id);
    const bits: string[] = [];
    if (artifactTraits.length) bits.push(`Artifact: ${[...new Set(artifactTraits)].slice(0, 5).join(', ')}`);
    if (netherTraits.length) bits.push(`Nether: ${[...new Set(netherTraits)].slice(0, 5).join(', ')}`);
    out.push(`Trait placement: ${bits.join(' · ') || 'updated'}`);
  }
  const relStr = (b: Build) => b.relics.map((r) => `${r.relicId}@${r.bearer}:${r.rank}`).join('|');
  if (relStr(original) !== relStr(result)) {
    out.push(`Relics: ${result.relics.filter((r) => r.relicId).map((r) => `${ctx.index.relicById.get(r.relicId!)?.name ?? r.relicId} (rank ${r.rank}${r.bearer != null ? `, slot ${r.bearer + 1}` : ''})`).slice(0, 6).join(', ') || 'none'}`);
  }
  const pkStr = (b: Build) => JSON.stringify(b.perkRanks) + '|' + (b.anointments || []).join(',');
  if (pkStr(original) !== pkStr(result)) {
    const owned = Object.entries(result.perkRanks || {}).filter(([, r]) => r > 0);
    const an = result.anointments || [];
    const ownedTxt = owned.length ? owned.slice(0, 6).map(([id, r]) => `${ctx.index.perkById.get(id)?.name ?? id} R${r}`).join(', ') : 'none';
    out.push(`Perks: ${ownedTxt} · Anointments: ${an.map((id) => ctx.index.perkById.get(id)?.name ?? id).join(', ') || 'none'}`);
  }
  const cgStr = (b: Build) => JSON.stringify(b.cardTargets) + '|' + JSON.stringify(b.guildTargets);
  if (cgStr(original) !== cgStr(result)) {
    const cards = Object.entries(result.cardTargets || {}).filter(([, v]) => v > 0);
    const guilds = Object.entries(result.guildTargets || {}).filter(([, v]) => v > 0).map(([g, r]) => `${ctx.data.reference.guilds.find((x) => x.id === g)?.name ?? g} rank ${r}`);
    out.push(`Cards: ${cards.length ? cards.map(([id, t]) => `${ctx.index.cardById.get(id)?.family ?? id} T${t}`).slice(0, 6).join(', ') : 'none'} · Guilds: ${guilds.join(', ') || 'none'}`);
  }
  if (out.length === 0) out.push('No changes — the current build already scored best under these settings.');
  return out;
}

function visibleRecordKey(rec: EvalRecord, changes: string[]): string {
  const d = rec.dummy.metrics;
  const e = rec.enemy.metrics;
  return JSON.stringify({
    score: Math.round(rec.score * 1000) / 1000,
    dummy: [Math.round(d.expectedDamage), d.ttkTurns, Math.round(d.speedScore), Math.round(d.consistencyPct)],
    enemy: [Math.round(e.survivabilityPct), e.deaths, Math.round(e.controlQuality * 100), Math.round(e.consistencyPct), Math.round(e.enemyHpRemainingPct)],
    changes,
  });
}

function paretoFrontier(records: EvalRecord[], goals: GoalWeights, ctx: Ctx): EvalRecord[] {
  const useDamage = goals.damage > 0;
  const useTtk = goals.ttk > 0;
  const useSurv = goals.survivability > 0;
  const useCons = goals.consistency > 0;
  const useSpeed = goals.speed > 0;
  const useControl = (ctx.req.goals.control ?? DEFAULT_CONTROL_WEIGHT) > 0;
  const useCost = goals.acquisition > 0;
  const dominates = (a: EvalRecord, b: EvalRecord): boolean => {
    let better = false;
    let worse = false;
    const cmp = (av: number, bv: number) => {
      if (av > bv + 1e-9) better = true;
      else if (av < bv - 1e-9) worse = true;
    };
    if (useDamage) cmp(a.dummy.metrics.expectedDamage, b.dummy.metrics.expectedDamage);
    if (useTtk) {
      const av = a.dummy.metrics.ttkTurns != null ? -a.dummy.metrics.ttkTurns : -999;
      const bv = b.dummy.metrics.ttkTurns != null ? -b.dummy.metrics.ttkTurns : -999;
      cmp(av, bv);
    }
    if (useSurv) cmp(a.enemy.metrics.survivabilityPct, b.enemy.metrics.survivabilityPct);
    if (useControl) cmp(a.enemy.metrics.controlQuality, b.enemy.metrics.controlQuality);
    if (useCons) cmp(a.enemy.metrics.consistencyPct, b.enemy.metrics.consistencyPct);
    if (useSpeed) cmp(a.dummy.metrics.speedScore, b.dummy.metrics.speedScore);
    if (useCost && a.cost != null && b.cost != null) cmp(-(a.cost ?? 0), -(b.cost ?? 0));
    return better && !worse;
  };
  const frontier: EvalRecord[] = [];
  for (const r of records) {
    if (!records.some((o) => o !== r && dominates(o, r))) frontier.push(r);
  }
  return frontier.sort((a, b) => compareRecords(a, b, ctx));
}

function computeSearchedFields(ctx: Ctx): { searched: string[]; notSearched: string[] } {
  const searched: string[] = [];
  const moves = ctx.req.moves;
  if (moves.roster) searched.push('Primary creatures');
  if (moves.fusions) searched.push('Fusion partners', 'Fusion policy allowance');
  if (moves.order) searched.push('Party order');
  const policy = ctx.req.gearPolicy;
  if (policy === 'free') {
    if (moves.artifacts) searched.push('Artifact type', 'Artifact tier', 'Artifact stat material slots', 'Artifact trick material slots', 'Artifact Spell Slot');
    if (moves.gems) searched.push('Spell Gem spells', 'Spell Gem tiers', 'Spell Gem properties');
    if (moves.traits) searched.push('Artifact Trait', 'Nether trait targets');
    if (moves.relics) searched.push('Relic identity', 'Relic bearer', 'Relic rank');
    if (moves.perks) searched.push('Specialization perk ranks', 'Anointments');
    if (moves.cards) searched.push('Card sets', 'Card tiers', 'Guild targets');
  } else if (policy === 'upgrade') {
    if (moves.artifacts) searched.push('Existing artifact tier/upgrade and missing unlocked sub-slots (identity kept)');
    if (moves.gems) searched.push('Existing gem tier and missing properties (spell identity kept)');
    if (moves.traits) searched.push('Existing trait preservation and empty trait-slot fill');
    if (moves.relics) searched.push('Existing relic rank upgrades (identity/bearer kept)');
    if (moves.perks) searched.push('Existing spec perk rank upgrades and empty Anointment fill');
    if (moves.cards) searched.push('Existing card tier and guild rank upgrades');
  } else {
    searched.push('No gear fields (Keep existing policy)');
  }
  const notSearched = [
    'Nether spell targets (random roll; not simulated) are preserved and never auto-selected',
    'Nether rarity, extra Gem slots and note are preserved, not searched',
    'Gem class-swap properties are not selected by free search (legality-only)',
    'Unmodeled artifact trick mods, gem properties, traits and spells are excluded unless locked/required; existing locked/kept ones are flagged',
  ];
  if (policy !== 'free') notSearched.push(`Gear replacement is disabled by the ${policy === 'upgrade' ? 'Upgrade existing' : 'Keep existing'} policy`);
  if (ctx.caps) {
    const c = ctx.caps;
    const baseArtifactMax = ctx.data.rules.artifactRules.maxTier;
    const baseGemMax = ctx.data.rules.spellGemRules.maxTier;
    if (c.maxArtifactTier < baseArtifactMax) {
      notSearched.push(`Artifact tiers above T${c.maxArtifactTier} and sub-slots locked behind them (active gear caps)`);
    }
    if (!c.allowExtraUpgrade) notSearched.push('Artifact post-50 extra upgrade / Nether Slot (active gear caps)');
    if (c.maxGemTier < baseGemMax) notSearched.push(`Spell Gem tiers above T${c.maxGemTier} (active gear caps)`);
    if (c.maxRelicRank <= 0) notSearched.push('Relics (active gear caps)');
    else if (c.maxRelicRank < 100) notSearched.push(`Relic ranks above ${c.maxRelicRank} (active gear caps)`);
    if (c.maxCardTier <= 0) notSearched.push('Card sets and card tiers (active gear caps)');
    else if (c.maxCardTier < 3) notSearched.push(`Card tiers above T${c.maxCardTier} (active gear caps)`);
    if (!c.allowNether) notSearched.push('Nether Stones and Nether trait/spell targets (active gear caps)');
    if (!c.allowGuilds) notSearched.push('Guild targets (active gear caps)');
    if (!c.allowAnointments) notSearched.push('Anointments (active gear caps)');
    if (!c.allowAscension) notSearched.push('Ascension perks and ascensionAllSpecs (active gear caps)');
    if (c.maxCreatureRd != null) notSearched.push(`Creatures unlocking after RD ${c.maxCreatureRd} (active gear caps)`);
    if (!c.allowExotics) notSearched.push('Exotic creatures (active gear caps)');
  }
  return { searched, notSearched };
}

function toBenchmarkResult(ctx: Ctx, id: 'dummy' | 'enemy', bench: FastBenchRecord): OptimizerBenchmarkResult {
  const options = id === 'dummy' ? ctx.dummyOptions : ctx.enemyOptions;
  return buildBenchmarkResult({
    id,
    options,
    metrics: bench.metrics,
    coverage: bench.coverage,
    description: id === 'enemy' ? ctx.enemyDefinition.description : undefined,
  });
}

function toCandidateResult(ctx: Ctx, rec: EvalRecord, rank: number, includeDetail: boolean): OptimizerCandidateResultV2 {
  const baseMetrics = { ...rec.summary, objectiveScore: rec.objectiveScore, fusedCount: rec.fusedCount };
  const candidate: OptimizerCandidateResultV2 = {
    rank,
    score: rec.score,
    label: candidateLabel(rec, ctx),
    summary: candidateSummary(rec, ctx),
    metrics: baseMetrics,
    build: deepClone(rec.build),
    changes: describeChanges(ctx.sourceBuild, rec.build, ctx),
    benchmarks: {
      dummy: toBenchmarkResult(ctx, 'dummy', rec.dummy),
      enemy: toBenchmarkResult(ctx, 'enemy', rec.enemy),
    },
    scoreBreakdown: rec.components,
    signature: rec.sig,
    coverage: rec.dummy.coverage,
    enemyCoverage: rec.enemy.enemyCoverage,
    coverageTiers: rec.coverageTiers,
    warnings: rec.warnings,
    unmodeledPicks: rec.unmodeledPicks,
    inertPicks: rec.inertPicks,
    approxPicks: rec.approxPicks,
  };
  if (includeDetail) {
    candidate.breakdown = rec.dummy.expected.breakdown.map((b) => ({ source: b.source, kind: b.kind, amount: b.amount, pct: b.pct }));
    candidate.log = rec.dummy.expected.log ?? [];
  }
  return candidate;
}

function toBaselineResult(ctx: Ctx, rec: EvalRecord): OptimizerResultV2['baseline'] {
  const d = rec.dummy.metrics;
  const e = rec.enemy.metrics;
  return {
    expectedDamage: d.expectedDamage,
    survivabilityPct: e.survivabilityPct,
    coveragePct: d.coveragePct,
    ttkTurns: d.ttkTurns,
    speedScore: d.speedScore,
    acquisitionCost: rec.cost,
    label: baselineLabel(rec.build, ctx),
    objective: 'dummy',
    targetHp: d.targetHp,
    clearTurns: null,
    rawDamage: d.rawDamage,
    overkillDamage: d.overkillDamage,
    benchmarks: {
      dummy: toBenchmarkResult(ctx, 'dummy', rec.dummy),
      enemy: toBenchmarkResult(ctx, 'enemy', rec.enemy),
    },
    coverageTiers: rec.coverageTiers,
  };
}

function buildResult(
  ctx: Ctx,
  startTime: number,
  baseline: EvalRecord,
  best: EvalRecord,
  alternatives: EvalRecord[],
  infeasibleReason: string | null,
): OptimizerResultV2 {
  emit(ctx, 'Enriching finalists', 96, `${1 + alternatives.length} candidate${alternatives.length === 0 ? '' : 's'} with full expected/best/worst runs`);
  const enrichedBaseline = enrichRecord(ctx, baseline);
  const enrichedBest = enrichRecord(ctx, best);
  const enrichedAlts = alternatives.map((r) => enrichRecord(ctx, r));
  const bestCandidate = toCandidateResult(ctx, enrichedBest, 1, true);
  const altCandidates = enrichedAlts.map((r, i) => toCandidateResult(ctx, r, i + 2, false));
  const spec = enrichedBest.build.specializationId ? ctx.index.specById.get(enrichedBest.build.specializationId) ?? null : null;
  const searched = computeSearchedFields(ctx);
  const warnings = new Set<string>(ctx.warnings);
  for (const w of enrichedBest.warnings) warnings.add(w);
  if (infeasibleReason) warnings.add(infeasibleReason);
  const elapsedMs = Date.now() - startTime;
  const notes = [...ctx.notes];
  if (elapsedMs > 0 && ctx.guardTripped) notes.push('Search stopped by the internal safety guard (not a user setting).');
  return {
    judged: ctx.judged,
    evaluatedCreatures: ctx.allCreatureCount,
    poolSize: ctx.poolSize,
    shortlistSize: ctx.shortlist.length,
    specMode: ctx.req.specMode,
    chosenSpecName: spec?.name ?? null,
    fusionPolicy: ctx.fusionPolicy,
    best: bestCandidate,
    alternatives: altCandidates,
    baseline: toBaselineResult(ctx, enrichedBaseline),
    notes,
    elapsedMs,
    coverage: enrichedBest.dummy.coverage,
    assumptions: [...scoringFormulaLines()],
    benchmarks: {
      dummy: {
        label: RESEARCH_DUMMY_LABEL,
        scenarioName: 'Training Dummy',
        description: 'Dummy benchmark derived from snapshot level/horizon/gear/baselines: dummy offense, kill speed and Speed are scored.',
        options: ctx.dummyOptions,
      },
      enemy: {
        label: ENEMY_BENCHMARK_LABEL,
        scenarioName: ctx.enemyOptions.encounter?.label || ENEMY_BENCHMARK_LABEL,
        description: ctx.enemyDefinition.description,
        options: ctx.enemyOptions,
        definition: ctx.enemyDefinition,
      },
    },
    enemyBenchmarkDefinition: ctx.enemyDefinition,
    enemyBenchmarkOptions: ctx.enemyOptions,
    dummyBenchmarkOptions: ctx.dummyOptions,
    gearPolicy: ctx.req.gearPolicy,
    partnerPoolScope: ctx.req.partnerPoolScope,
    locks: ctx.req.locks,
    constraints: ctx.req.constraints,
    gearCaps: ctx.caps,
    stageId: ctx.stageId,
    infeasible: !!infeasibleReason,
    infeasibleReason,
    warnings: [...warnings],
    scoreBreakdown: enrichedBest.components,
    coverageTiers: enrichedBest.coverageTiers,
    searchedFields: searched.searched,
    notSearchedFields: searched.notSearched,
  };
}

function emitContextNotes(ctx: Ctx): void {
  if (ctx.skippedNoStats > 0) {
    ctx.notes.push(`${ctx.skippedNoStats} of ${ctx.data.creatures.length} creatures have no wiki base stats and cannot be simulated; ${ctx.allCreatureCount} were scored.`);
  }
  ctx.notes.push(`Candidate pool: ${ctx.poolLabel} — ${ctx.poolEligible} eligible, ${ctx.poolSize} in pool (${ctx.shortlist.length} primary shortlist, ${ctx.partnerShortlist.length} partner shortlist); ${ctx.skippedNoStats} of ${ctx.data.creatures.length} creatures skipped for missing wiki base stats.`);
  ctx.notes.push(`Objectives: dual benchmark — ${RESEARCH_DUMMY_LABEL} (dummy offense/kill speed/Speed) + ${ENEMY_BENCHMARK_LABEL} (real enemy attacks: survival/control/reliability). Snapshot scenario "${ctx.snapshotScenarioName}" and ${benchmarkOptionsLabel(ctx.req.sim)} are preserved for display/Compare; both benchmarks use snapshot level/horizon/gear/baselines, and coverage is never scored.`);
  ctx.notes.push(`Enemy attack benchmark definition: ${ctx.enemyDefinition.description}`);
  ctx.notes.push(fusionPolicyNote());
  ctx.notes.push(gearPolicyNote(ctx));
  ctx.notes.push(`Partner fusion pool scope: ${PARTNER_POOL_SCOPES.find((p) => p.id === ctx.req.partnerPoolScope)?.label ?? ctx.req.partnerPoolScope}.`);
  const lockSummary = LOCK_ROWS.map((row) => {
    const indices = (ctx.req.locks[row.key] ?? []).map((v, i) => (v ? i + 1 : 0)).filter(Boolean);
    return indices.length ? `${row.label} slots ${indices.join(',')}` : null;
  }).filter(Boolean);
  if (lockSummary.length > 0) ctx.notes.push(`Slot locks: ${lockSummary.join(' · ')}.`);
  const constraintSummary = constraintSummaryLine(ctx);
  if (constraintSummary) ctx.notes.push(`Constraints: ${constraintSummary}.`);
  if (ctx.maxCost != null) ctx.notes.push(`Hard acquisition cost cap: ${ctx.maxCost}.`);
  if (ctx.req.specMode === 'choose' && Array.isArray(ctx.req.allowedSpecIds)) {
    ctx.notes.push(`Specialization scope: ${ctx.req.allowedSpecIds.length} allowed specialization${ctx.req.allowedSpecIds.length === 1 ? '' : 's'}.`);
  }
  for (const reason of ctx.hardInfeasibleReasons) ctx.notes.push(`Infeasible: ${reason}`);
}

function constraintSummaryLine(ctx: Ctx): string {
  const parts: string[] = [];
  const name = (ids: string[], lookup: (id: string) => string | undefined) => ids.map((id) => lookup(id) ?? id).join(', ');
  if (ctx.requiredCreatureIds.length) parts.push(`require creatures ${name(ctx.requiredCreatureIds, (id) => ctx.index.creatureById.get(id)?.name)}`);
  if (ctx.bannedCreatureIds.size) parts.push(`${ctx.bannedCreatureIds.size} banned creature(s)`);
  if (ctx.requiredTraitIds.length) parts.push(`require traits ${name(ctx.requiredTraitIds, (id) => ctx.index.traitById.get(id)?.name)}`);
  if (ctx.bannedTraitIds.size) parts.push(`${ctx.bannedTraitIds.size} banned trait(s)`);
  if (ctx.requiredSpellIds.length) parts.push(`require spells ${name(ctx.requiredSpellIds, (id) => ctx.index.spellById.get(id)?.name)}`);
  if (ctx.bannedSpellIds.size) parts.push(`${ctx.bannedSpellIds.size} banned spell(s)`);
  if (ctx.requiredArtifactTypes.length) parts.push(`require artifact types ${ctx.requiredArtifactTypes.join(', ')}`);
  if (ctx.bannedArtifactTypes.size) parts.push(`${ctx.bannedArtifactTypes.size} banned artifact type(s)`);
  if (ctx.requiredRelicIds.length) parts.push(`require relics ${name(ctx.requiredRelicIds, (id) => ctx.index.relicById.get(id)?.name)}`);
  if (ctx.bannedRelicIds.size) parts.push(`${ctx.bannedRelicIds.size} banned relic(s)`);
  if (ctx.requiredCardIds.length) parts.push(`require cards ${name(ctx.requiredCardIds, (id) => ctx.index.cardById.get(id)?.family)}`);
  if (ctx.bannedCardIds.size) parts.push(`${ctx.bannedCardIds.size} banned card(s)`);
  if (ctx.requiredGuildIds.length) parts.push(`require guilds ${ctx.requiredGuildIds.join(', ')}`);
  if (ctx.bannedGuildIds.size) parts.push(`${ctx.bannedGuildIds.size} banned guild(s)`);
  if (ctx.requiredPerkIds.length) parts.push(`require perks ${name(ctx.requiredPerkIds, (id) => ctx.index.perkById.get(id)?.name)}`);
  if (ctx.bannedPerkIds.size) parts.push(`${ctx.bannedPerkIds.size} banned perk(s)`);
  if (ctx.requiredArchetypeIds.length) parts.push(`require archetypes ${ctx.requiredArchetypeIds.map((id) => ARCHETYPE_BY_ID[id].label).join(', ')}`);
  if (ctx.bannedArchetypeIds.length) parts.push(`ban archetypes ${ctx.bannedArchetypeIds.map((id) => ARCHETYPE_BY_ID[id].label).join(', ')}`);
  return parts.join('; ');
}

/* -------------------------------------------------------------------------- */
/* Main optimizer                                                             */
/* -------------------------------------------------------------------------- */

export interface RunOptimizationOptions {
  /** Search variant (defaults to balanced). Used by the parallel job orchestrator. */
  variant?: OptimizerVariantId;
}

export function runOptimization(
  reqInput: OptimizerRequestInput | OptimizerRequest,
  data: AppData,
  index: DataIndexes,
  onProgress?: (p: OptimizerProgress) => void,
  options?: RunOptimizationOptions,
): OptimizerResultV2 {
  const start = Date.now();
  const reqAsInput = reqInput as OptimizerRequestInput;
  const variant = resolveVariant(options?.variant);
  const ctx = buildContext(reqAsInput, data, index, start, onProgress, variant);
  const log = (phase: string, pct: number, detail?: string) => emit(ctx, phase, pct, detail);
  emitContextNotes(ctx);
  log('Scoring candidate pools', 3, `${ctx.shortlist.length} shortlist / ${ctx.partnerShortlist.length} partners from ${ctx.poolLabel} (${ctx.poolEligible} eligible, ${ctx.allCreatureCount} statted)`);

  // Baseline from the source build (legality sanitized, no auto-fill).
  const baselineBuild = deepClone(ctx.sourceBuild);
  sanitizeBuildLegality(baselineBuild, ctx, { trimSignatureDuplicates: true, autoInsertSignature: false });
  const baseline = scoreBaseline(ctx, baselineBuild);

  if (ctx.hardInfeasibleReasons.length > 0) {
    log('No candidate satisfies requirements', 100, ctx.hardInfeasibleReasons[0]);
    const reason = `No candidate satisfies requirements: ${ctx.hardInfeasibleReasons.join(' ')}`;
    return buildResult(ctx, start, baseline, baseline, [], reason);
  }

  // Initial working build.
  const working = deepClone(ctx.sourceBuild);
  const primaries = initialPrimaries(working, ctx);
  applyPrimaries(working, primaries, ctx);
  ensureRequiredCreatures(working, ctx);
  ensureRequiredArchetypes(working, ctx);
  prepareGear(working, ctx, 'initial');
  ensureRequiredCreatures(working, ctx);
  const initialRec = evaluateRecordCtx(ctx, working);
  const baseState: SearchState = { working: deepClone(initialRec.build), current: initialRec };

  // Specialization selection early so structural search runs under the chosen spec.
  let topSpecIds: string[] = [];
  if (ctx.req.specMode === 'choose') {
    log('Checking specializations', 7, `${allowedSpecs(ctx).length} allowed`);
    topSpecIds = chooseBestSpecification(ctx, baseState);
  }

  const structuralEnabled = moveEnabled(ctx, 'roster') || moveEnabled(ctx, 'fusions');
  let state: SearchState | null = null;
  const considerState = (st: SearchState) => {
    if (!state) { state = st; return; }
    if (st.current.violates && !state.current.violates) return;
    if (!st.current.violates && state.current.violates) { state = st; return; }
    if (compareRecords(st.current, state.current, ctx) < 0) state = st;
  };

  if (!structuralEnabled) {
    state = baseState;
  } else {
    // Multi-start trajectories: standard initial build plus alternate fusion/roster seeds
    // (shared cache + archive, so revisits are cache hits and non-winning trajectories still
    // contribute evaluated candidates/alternatives to the archive).
    const startBuilds: Build[] = [deepClone(baseState.working)];
    if (variant.starts > 1) {
      const alts = buildAlternateStarts(ctx, baseState.working);
      for (const alt of alts.slice(0, variant.starts - 1)) startBuilds.push(alt);
    }
    log('Searching creature roster & fusions', 12, `shortlist ${ctx.shortlist.length} from ${ctx.poolLabel} (${ctx.poolSize} in pool) · ${startBuilds.length} start${startBuilds.length === 1 ? '' : 's'}`);
    for (let si = 0; si < startBuilds.length; si += 1) {
      if (!continueSearch(ctx)) break;
      let st: SearchState;
      if (si === 0) {
        st = { working: deepClone(baseState.working), current: baseState.current };
      } else {
        const rec = evaluateRecordCtx(ctx, startBuilds[si]);
        if (rec.violates) continue;
        st = { working: deepClone(rec.build), current: rec };
        emit(ctx, 'Searching creature roster & fusions', 13 + si * 2, `alternate start ${si + 1}/${startBuilds.length}`);
      }
      if (moveEnabled(ctx, 'fusions')) seedFusions(ctx, st);
      for (let round = 0; round < variant.structRounds; round += 1) {
        if (!continueSearch(ctx)) break;
        let roundImproved = false;
        if (moveEnabled(ctx, 'fusions') && fusionSweep(ctx, st)) roundImproved = true;
        if (!continueSearch(ctx)) break;
        if (moveEnabled(ctx, 'roster') && rosterSweep(ctx, st)) roundImproved = true;
        if (!continueSearch(ctx)) break;
        if (!roundImproved) break;
        emit(ctx, 'Searching creature roster & fusions', 16 + round * 2 + si * 2, `round ${round + 1} converged: ${ctx.judged} evaluated`);
      }
    if (continueSearch(ctx) && moveEnabled(ctx, 'roster') && moveEnabled(ctx, 'fusions')) jointSweep(ctx, st);
      considerState(st);
    }
  }
  const activeState: SearchState = state ?? { working: deepClone(baseState.working), current: baseState.current };
  if (structuralEnabled) {
    // Dedicated fusion-aware moves on the best structural incumbent: primary×partner pairing,
    // partner exchanges between slots, primary/partner role swaps and two-slot roster exchanges.
    if (continueSearch(ctx) && moveEnabled(ctx, 'fusions')) {
      log('Pairing fusion partners', 26, `partners ${ctx.partnerShortlist.length} / wide ${ctx.widePartnerPool.length}`);
      let changed = fusionPairSweep(ctx, activeState);
      if (continueSearch(ctx) && swapFusionPartnersSweep(ctx, activeState)) changed = true;
      if (continueSearch(ctx) && moveEnabled(ctx, 'roster') && swapFusionRolesSweep(ctx, activeState)) changed = true;
      if (continueSearch(ctx) && moveEnabled(ctx, 'roster') && rosterExchangeSweep(ctx, activeState)) changed = true;
      if (changed && continueSearch(ctx) && moveEnabled(ctx, 'roster')) rosterSweep(ctx, activeState);
      if (changed && continueSearch(ctx) && moveEnabled(ctx, 'roster') && moveEnabled(ctx, 'fusions')) jointSweep(ctx, activeState);
    }
  }

  log('Searching party order', 34);
  searchOrder(ctx, activeState);

  // Gear local search to convergence (first pass full base options, later passes narrow top
  // windows; widened challenger rounds later evaluate the next chunks beyond the full base list).
  let gearFirstPass = true;
  for (let pass = 0; pass < variant.gearPasses; pass += 1) {
    if (!continueSearch(ctx)) break;
    ctx.gearFullWindows = gearFirstPass;
    const changed = runGearPlan(ctx, activeState, 40 + pass * 5);
    gearFirstPass = false;
    if (pass === 0 && variant.extraFusionPair && continueSearch(ctx) && moveEnabled(ctx, 'fusions')) {
      log('Refining fusion pairings after gear', 56, `partners ${ctx.widePartnerPool.length}`);
      let pairChanged = fusionPairSweep(ctx, activeState);
      if (continueSearch(ctx) && swapFusionPartnersSweep(ctx, activeState)) pairChanged = true;
      if (continueSearch(ctx) && moveEnabled(ctx, 'roster') && swapFusionRolesSweep(ctx, activeState)) pairChanged = true;
      if (pairChanged) refineGearAfterStructure(ctx, activeState);
    }
    if (!changed) break;
  }

  // Post-gear structural refinement + gear refinement to convergence.
  for (let pass = 0; pass < MAX_OUTER_REFINE; pass += 1) {
    if (!continueSearch(ctx)) break;
    if (!structuralEnabled) break;
    log('Refining roster & fusions', 64 + pass * 4, `pass ${pass + 1} · partners ${ctx.partnerShortlist.length} · shortlist ${ctx.shortlist.length}`);
    const changed = structuralRefinePass(ctx, activeState);
    if (!changed) break;
    log('Refining gear after structure', 67 + pass * 4, `pass ${pass + 1}`);
    refineGearAfterStructure(ctx, activeState);
  }

  // Widened challenger rounds: reach creatures/partners/options outside the initial shortlists and
  // base option windows. Screening keeps the extra evaluations cheap.
  const widthRounds = Math.max(variant.fusionWideRounds, variant.rosterWideRounds, variant.gearWideRounds);
  for (let round = 1; round <= widthRounds; round += 1) {
    if (!continueSearch(ctx)) break;
    emit(ctx, 'Refining roster & fusions', 72 + round * 3, `widened round ${round}: wider pools & option windows`);
    ctx.wideRound = round;
    ctx.gearFullWindows = false;
    let changed = false;
    if (round <= variant.fusionWideRounds && moveEnabled(ctx, 'fusions')) {
      if (continueSearch(ctx) && fusionSweep(ctx, activeState)) changed = true;
      if (continueSearch(ctx) && fusionPairSweep(ctx, activeState)) changed = true;
      if (continueSearch(ctx) && swapFusionPartnersSweep(ctx, activeState)) changed = true;
      if (continueSearch(ctx) && moveEnabled(ctx, 'roster') && swapFusionRolesSweep(ctx, activeState)) changed = true;
    }
    if (round <= variant.rosterWideRounds && moveEnabled(ctx, 'roster')) {
      if (continueSearch(ctx) && rosterSweep(ctx, activeState)) changed = true;
      if (continueSearch(ctx) && rosterExchangeSweep(ctx, activeState)) changed = true;
    }
    if (round <= variant.gearWideRounds) {
      if (continueSearch(ctx) && runGearPlan(ctx, activeState, 74 + round * 3)) changed = true;
    }
    ctx.wideRound = 0;
    if (changed && continueSearch(ctx)) {
      log('Refining gear after structure', 82 + round * 2, `re-converge after widened round ${round}`);
      if (structuralEnabled && continueSearch(ctx)) structuralRefinePass(ctx, activeState);
      if (continueSearch(ctx)) runGearPlan(ctx, activeState, 84 + round * 2);
    }
  }
  ctx.wideRound = 0;

  // Revisit top specializations on the optimized structure.
  if (ctx.req.specMode === 'choose') {
    log('Revisiting specializations', 89);
    revisitSpecifications(ctx, activeState, topSpecIds);
  }

  log('Ranking results', 94);
  // Final pool: only constraint-satisfying and centrally legal records; policy gate applied.
  let pool = ctx.archive.filter((r) => !r.violates && !violatesBaseLegality(r.build, ctx));
  const baselineFitsConstraints = !baseline.violates && !violatesBaseLegality(baseline.build, ctx);
  if (baselineFitsConstraints && !pool.some((r) => r.sig === baseline.sig)) {
    pool.push(baseline);
  }
  if (pool.length === 0) {
    const reason = ctx.hardInfeasibleReasons[0]
      ?? 'No candidate satisfies requirements: required/banned constraints, slot locks, specialization scope, or acquisition cost cap could not all be met with legal moves.';
    ctx.notes.push(`Infeasible: ${reason}`);
    log('No candidate satisfies requirements', 100, reason);
    return buildResult(ctx, start, baseline, baseline, [], reason);
  }
  const usePolicyGate = ctx.fusionPolicy === 'require-all' || ctx.fusionPolicy === 'preserve-existing';
  if (usePolicyGate && pool.length > 0) {
    const satisfied = pool.filter((r) => r.policySatisfied);
    if (satisfied.length > 0) {
      pool = satisfied;
    } else if (ctx.fusionPolicy === 'require-all') {
      addNote(ctx, 'Fusion policy require-all could not be satisfied with legal fusion partners for every filled slot; returning the best-effort build.');
    } else {
      addNote(ctx, 'Fusion policy preserve-existing could not keep every original fusion pair under the current constraints; returning the best available attempt.');
    }
  }
  pool.sort((a, b) => compareRecords(a, b, ctx));
  const bestRecord = pool[0];

  // Build deduped visible alternatives: best + Pareto frontier + top records, deduped by visible diff/metrics.
  const selected: { rec: EvalRecord; changes: string[]; key: string }[] = [];
  const seenKeys = new Set<string>();
  const pushSelected = (rec: EvalRecord | undefined) => {
    if (!rec || selected.length >= 10) return;
    const changes = describeChanges(ctx.sourceBuild, rec.build, ctx);
    const key = visibleRecordKey(rec, changes);
    if (seenKeys.has(key)) return;
    if (selected.some((s) => s.rec.sig === rec.sig)) return;
    seenKeys.add(key);
    selected.push({ rec, changes, key });
  };
  pushSelected(bestRecord);
  for (const r of paretoFrontier(pool, ctx.req.goals, ctx)) {
    if (selected.length >= 10) break;
    pushSelected(r);
  }
  for (const r of pool) {
    if (selected.length >= 10) break;
    pushSelected(r);
  }
  // Keep fused/unfused diversity when both exist.
  const ensureCategory = (wantFused: boolean) => {
    if (selected.some((s) => (s.rec.fusedCount > 0) === wantFused)) return;
    const alt = pool.find((r) => (r.fusedCount > 0) === wantFused && !selected.some((s) => s.rec.sig === r.sig));
    if (!alt) return;
    const entry = { rec: alt, changes: describeChanges(ctx.sourceBuild, alt.build, ctx), key: '' };
    entry.key = visibleRecordKey(alt, entry.changes);
    if (selected.length < 10) selected.push(entry);
    else if (selected.length > 1) selected[selected.length - 1] = entry;
  };
  ensureCategory(true);
  ensureCategory(false);

  const altRecords = selected.slice(1).map((s) => s.rec);
  const result = buildResult(ctx, start, baseline, bestRecord, altRecords, null);
  // Enrich warnings/notes; visible dedupe already applied.
  log('Done', 100, `${ctx.judged} builds evaluated; ${result.infeasible ? 'infeasible' : 'complete'}`);
  return result;
}

/** Run one named search variant (used by the parallel worker orchestrator). */
export function runOptimizationVariant(
  reqInput: OptimizerRequestInput | OptimizerRequest,
  data: AppData,
  index: DataIndexes,
  variant: OptimizerVariantId,
  onProgress?: (p: OptimizerProgress) => void,
): OptimizerResultV2 {
  return runOptimization(reqInput, data, index, onProgress, { variant });
}

function mergedCandidateBetter(a: OptimizerCandidateResultV2, b: OptimizerCandidateResultV2): number {
  if (Math.abs(a.score - b.score) > 1e-9) return b.score - a.score;
  const ad = a.benchmarks.dummy.metrics;
  const bd = b.benchmarks.dummy.metrics;
  const ae = a.benchmarks.enemy.metrics;
  const be = b.benchmarks.enemy.metrics;
  if (Math.abs(ad.expectedDamage - bd.expectedDamage) > 1e-9) return bd.expectedDamage - ad.expectedDamage;
  if (ae.survivabilityPct !== be.survivabilityPct) return be.survivabilityPct - ae.survivabilityPct;
  if (Math.abs(ae.controlQuality - be.controlQuality) > 1e-9) return be.controlQuality - ae.controlQuality;
  if (ae.consistencyPct !== be.consistencyPct) return be.consistencyPct - ae.consistencyPct;
  if (ad.ttkTurns !== bd.ttkTurns) {
    if (ad.ttkTurns == null) return 1;
    if (bd.ttkTurns == null) return -1;
    return ad.ttkTurns - bd.ttkTurns;
  }
  return a.signature.localeCompare(b.signature);
}

function mergedVisibleKey(c: OptimizerCandidateResultV2): string {
  const d = c.benchmarks.dummy.metrics;
  const e = c.benchmarks.enemy.metrics;
  return JSON.stringify({
    changes: c.changes,
    score: Math.round(c.score * 1000) / 1000,
    dummy: Math.round(d.expectedDamage),
    enemy: [e.survivabilityPct, e.deaths, Math.round(e.controlQuality * 100), e.consistencyPct, e.clearTurns],
    fused: c.metrics.fusedCount ?? 0,
  });
}

/**
 * Merge parallel variant results into one OptimizerResultV2: choose the best overall candidate
 * across variants, union unique alternatives (deduped by signature + visible diff/metrics, with
 * fused/unfused diversity), take max elapsed time, sum judged counts and union warnings/notes.
 * Deterministic regardless of the order results finish in.
 */
export function mergeOptimizerResults(results: OptimizerResultV2[]): OptimizerResultV2 {
  if (!results || results.length === 0) throw new Error('mergeOptimizerResults requires at least one result');
  const ordered = [...results].sort((a, b) => a.best.signature.localeCompare(b.best.signature));
  const feasible = ordered.filter((r) => !r.infeasible);
  if (feasible.length === 0) {
    const winner = ordered[0];
    const notes = [...new Set(ordered.flatMap((r) => r.notes))];
    const warnings = [...new Set(ordered.flatMap((r) => r.warnings))];
    return {
      ...winner,
      judged: ordered.reduce((sum, r) => sum + r.judged, 0),
      elapsedMs: Math.max(...ordered.map((r) => r.elapsedMs)),
      notes,
      warnings,
    };
  }
  const allCandidates: OptimizerCandidateResultV2[] = [];
  for (const r of feasible) {
    allCandidates.push(r.best, ...r.alternatives);
  }
  allCandidates.sort(mergedCandidateBetter);
  const picked: OptimizerCandidateResultV2[] = [];
  const seenSigs = new Set<string>();
  const seenKeys = new Set<string>();
  const pushCandidate = (c: OptimizerCandidateResultV2 | undefined) => {
    if (!c || picked.length >= 10) return;
    if (seenSigs.has(c.signature)) return;
    const key = mergedVisibleKey(c);
    if (seenKeys.has(key)) return;
    seenSigs.add(c.signature);
    seenKeys.add(key);
    picked.push(c);
  };
  for (const c of allCandidates) {
    if (picked.length >= 10) break;
    pushCandidate(c);
  }
  // Ensure fused/unfused diversity when both categories were evaluated.
  const ensureCategory = (wantFused: boolean) => {
    if (picked.some((c) => ((c.metrics.fusedCount ?? 0) > 0) === wantFused)) return;
    const alt = allCandidates.find((c) => ((c.metrics.fusedCount ?? 0) > 0) === wantFused && !seenSigs.has(c.signature));
    if (!alt) return;
    if (picked.length < 10) picked.push(alt);
    else if (picked.length > 1) picked[picked.length - 1] = alt;
    seenSigs.add(alt.signature);
  };
  ensureCategory(true);
  ensureCategory(false);
  picked.sort(mergedCandidateBetter);
  const best = { ...picked[0], rank: 1 };
  const alternatives = picked.slice(1).map((c, i) => ({ ...c, rank: i + 2 }));
  const winner = feasible.find((r) => r.best.signature === best.signature) ?? feasible[0];
  const notes = [...new Set(ordered.flatMap((r) => r.notes))];
  const warnings = [...new Set([...ordered.flatMap((r) => r.warnings), ...best.warnings])];
  const searchedFields = [...new Set(ordered.flatMap((r) => r.searchedFields))];
  const notSearchedFields = [...new Set(ordered.flatMap((r) => r.notSearchedFields))];
  return {
    ...winner,
    judged: ordered.reduce((sum, r) => sum + r.judged, 0),
    elapsedMs: Math.max(...ordered.map((r) => r.elapsedMs)),
    best,
    alternatives,
    notes,
    warnings,
    scoreBreakdown: best.scoreBreakdown,
    coverageTiers: best.coverageTiers,
    coverage: best.coverage,
    searchedFields,
    notSearchedFields,
  };
}

/* -------------------------------------------------------------------------- */
/* Default config helpers (used by UI/tests)                                  */
/* -------------------------------------------------------------------------- */

export function defaultOptimizeConfig(sim: SimOptions, build: Build | null, data: AppData): OptimizeConfig {
  // v4.2 default: NO move groups selected so users explicitly choose what Optimize may change
  // (faster runs; nothing is mutated by default). Party-aware real scenario + depth defaults.
  const moves: Record<string, boolean> = {};
  for (const m of ['roster', 'fusions', 'order', 'traits', 'gems', 'artifacts', 'relics', 'perks', 'cards']) moves[m] = false;
  return {
    version: 1,
    sim: deepClone(resolveDefaultSimOptions(sim, build, data)),
    goals: { ...DEFAULT_GOALS, control: DEFAULT_CONTROL_WEIGHT, worstSurvival: DEFAULT_WORST_SURVIVAL_WEIGHT },
    preset: 'balanced',
    moves,
    fusionPolicy: DEFAULT_FUSION_POLICY,
    gearPolicy: 'free',
    partnerPoolScope: 'same',
    candidateMode: 'all',
    customPoolIds: [],
    specMode: 'lock',
    allowedSpecIds: null,
    softCost: false,
    hardRdEnabled: false,
    hardRd: 240,
    maxCostEnabled: false,
    maxCost: 100000,
    constraints: deepClone(EMPTY_OPTIMIZER_CONSTRAINTS),
    locks: {},
    stageId: null,
    gearCaps: null,
  };
}

export { DEFAULT_GOALS };
export type { OptimizerRequestInput, OptimizerResultV2, OptimizerCandidateResultV2 };

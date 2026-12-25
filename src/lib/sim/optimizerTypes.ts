import type { AppData, Build, DataIndexes, PartySlot, StagePresetId } from '../types';
import type {
  CoverageSummary,
  CoverageTierCounts,
  FusionPolicy,
  GoalWeights,
  OptimizerCandidateResult,
  OptimizerProgress,
  OptimizerRequest,
  OptimizerResult,
  ScenarioObjective,
  SimOptions,
} from './types';

/** Gear replacement policy (locked user decision). */
export type GearPolicy = 'free' | 'upgrade' | 'keep';

export const GEAR_POLICIES: { id: GearPolicy; label: string; hint: string }[] = [
  {
    id: 'free',
    label: 'Optimize freely',
    hint: 'Default: auto-fill legal Artifacts, Nether, Spell Gems, Relics, cards and Guilds to the selected simulation target (Benchmark = T50 artifact stat/trick slots + max T15 gems, no relics/cards/guilds/Nether; Max = adds extra upgrade/Nether, rank-100 relics, cards/guilds), then locally search the enabled move groups.',
  },
  {
    id: 'upgrade',
    label: 'Upgrade existing',
    hint: 'Keep existing Artifact, Nether, Spell Gem, Relic, card and Guild choices and only upgrade their tiers/ranks and fill missing sub-slots; never replaces chosen artifact types, gem spells, relics, card sets or guilds.',
  },
  {
    id: 'keep',
    label: 'Keep existing',
    hint: 'Never add, replace or upgrade items; only legality and hard-RD repairs run. Disabled move groups always preserve their existing values under every policy.',
  },
];

export type PartnerPoolScope = 'same' | 'any' | 'current';

export const PARTNER_POOL_SCOPES: { id: PartnerPoolScope; label: string; hint: string }[] = [
  { id: 'same', label: 'Same as pool', hint: 'Fusion partners come from the selected creature pool(s) and filters (plus existing partners and required creatures).' },
  { id: 'any', label: 'Any creature', hint: 'Fusion partners may come from every statted creature, even when the primary pool is restricted.' },
  { id: 'current', label: 'Current only', hint: 'Fusion partners are limited to creatures already used in the source build (and required creatures).' },
];

export interface OptimizerSlotLocks {
  /** Lock the primary creature in each slot (index 0-5). */
  creature?: boolean[];
  /** Lock the fusion partner in each slot. */
  fusion?: boolean[];
  /** Lock the party position (prevents order swaps involving the slot). */
  position?: boolean[];
  /** Keep all gear on the slot unchanged. */
  gear?: boolean[];
  /** Finer gear locks (subset of keep gear) when enabled. */
  artifact?: boolean[];
  gems?: boolean[];
  traits?: boolean[];
  relic?: boolean[];
}

export type OptimizerLockKey = keyof OptimizerSlotLocks;

export const LOCK_ROWS: { key: OptimizerLockKey; label: string; hint: string }[] = [
  { key: 'creature', label: 'Creature', hint: 'Lock the primary creature in this slot.' },
  { key: 'fusion', label: 'Fusion', hint: 'Lock the fusion partner in this slot.' },
  { key: 'position', label: 'Position', hint: 'Pin the slot index; party order swaps skip this slot.' },
  { key: 'gear', label: 'Keep gear', hint: 'Keep all gear (artifact, gems, traits, relic) on this slot.' },
  { key: 'artifact', label: 'Artifact', hint: 'Lock this slot’s artifact type/tier/mods/spell slot.' },
  { key: 'gems', label: 'Gems', hint: 'Lock this slot’s Spell Gems (spells/tiers/properties).' },
  { key: 'traits', label: 'Traits', hint: 'Lock this slot’s Artifact Trait and Nether trait targets.' },
];

export interface OptimizerConstraintsExtended {
  requiredCreatures: string[];
  bannedCreatures: string[];
  requiredTraits: string[];
  bannedTraits: string[];
  requiredSpells: string[];
  bannedSpells: string[];
  requiredArtifactTypes: string[];
  bannedArtifactTypes: string[];
  requiredRelics: string[];
  bannedRelics: string[];
  requiredCards: string[];
  bannedCards: string[];
  requiredGuilds: string[];
  bannedGuilds: string[];
  requiredPerks: string[];
  bannedPerks: string[];
  requiredArchetypes: string[];
  bannedArchetypes: string[];
  maxAcquisitionCost: number | null;
}

export const EMPTY_OPTIMIZER_CONSTRAINTS: OptimizerConstraintsExtended = {
  requiredCreatures: [],
  bannedCreatures: [],
  requiredTraits: [],
  bannedTraits: [],
  requiredSpells: [],
  bannedSpells: [],
  requiredArtifactTypes: [],
  bannedArtifactTypes: [],
  requiredRelics: [],
  bannedRelics: [],
  requiredCards: [],
  bannedCards: [],
  requiredGuilds: [],
  bannedGuilds: [],
  requiredPerks: [],
  bannedPerks: [],
  requiredArchetypes: [],
  bannedArchetypes: [],
  maxAcquisitionCost: null,
};

export interface OptimizerGoalWeights extends GoalWeights {
  /** Enemy-benchmark control weight (status disruption, dodges, triggers, resurrections). Optional for back-compat defaults to 3. */
  control?: number;
  /** Worst-case survival weight (enemy-attack worst-case team HP% + deaths; 0 = off for back-compat). */
  worstSurvival?: number;
}

export const DEFAULT_WORST_SURVIVAL_WEIGHT = 0;

/** Optional artifact tier step keyed by Realm Depth (highest step with rd <= sim.realmDepth applies). */
export interface OptimizerArtifactTierStep {
  rd: number;
  maxArtifactTier: number;
}

/**
 * Gear/progression caps enforced throughout the optimizer (fills, sanitizers, local searches and
 * candidate validation). Omitted fields are uncapped for default behavior; a `stageId` preset starts
 * from the stage planning envelope (advisory, not a game restriction).
 */
export interface OptimizerGearCaps {
  maxArtifactTier?: number;
  allowExtraUpgrade?: boolean;
  maxGemTier?: number;
  /** 0 = no Relics allowed. */
  maxRelicRank?: number;
  /** 0 = no card targets allowed. */
  maxCardTier?: number;
  allowNether?: boolean;
  allowGuilds?: boolean;
  allowAnointments?: boolean;
  allowAscension?: boolean;
  /** Candidate-creature Realm Depth planning bound (null = uncapped). */
  maxCreatureRd?: number | null;
  allowExotics?: boolean;
  artifactTierSchedule?: OptimizerArtifactTierStep[];
}

/** Alias for callers that prefer the stage-oriented name. */
export type StageCaps = OptimizerGearCaps;

/** Fully resolved caps (all fields concrete); null means default uncapped behavior. */
export interface ResolvedOptimizerGearCaps {
  maxArtifactTier: number;
  allowExtraUpgrade: boolean;
  maxGemTier: number;
  maxRelicRank: number;
  maxCardTier: number;
  allowNether: boolean;
  allowGuilds: boolean;
  allowAnointments: boolean;
  allowAscension: boolean;
  maxCreatureRd: number | null;
  allowExotics: boolean;
}

export interface OptimizerRequestExtras {
  /** Explicit constraints; legacy top-level required/banned arrays remain supported and merged. */
  constraints?: Partial<OptimizerConstraintsExtended>;
  gearPolicy?: GearPolicy;
  partnerPoolScope?: PartnerPoolScope;
  locks?: Partial<OptimizerSlotLocks>;
  /** When specMode === 'choose', restrict the searched specializations to these ids (empty = none allowed). */
  allowedSpecIds?: string[] | null;
  /** Enforced optimizer caps; stageCaps is an alias merged before gearCaps. */
  gearCaps?: OptimizerGearCaps | null;
  stageCaps?: OptimizerGearCaps | null;
  /** Stage preset: starts from STAGE_ENVELOPES[stageId] before applying explicit caps. */
  stageId?: StagePresetId | null;
}

export type OptimizerRequestInput = Omit<OptimizerRequest, 'goals' | 'acquisition' | 'timeBudgetMs'> & {
  goals: OptimizerGoalWeights;
  acquisition: { hardMaxRd: number | null; softCost: boolean; maxCost?: number | null };
  /** @deprecated Ignored: the optimizer always runs the full search plan. Kept optional for old callers. */
  timeBudgetMs?: number;
} & OptimizerRequestExtras;

export interface OptimizerScoreComponent {
  key: string;
  label: string;
  benchmark: 'dummy' | 'enemy' | 'acquisition' | 'policy';
  weight: number;
  /** Unweighted 0..N quality (or raw ratio) before multiplying by weight. */
  quality: number;
  contribution: number;
  detail: string;
}

export interface OptimizerBenchmarkMetrics {
  expectedDamage: number;
  bestDamage: number;
  worstDamage: number;
  rawDamage: number;
  overkillDamage: number;
  ttkTurns: number | null;
  clearTurns: number | null;
  targetHp: number;
  survivabilityPct: number;
  /** Worst-case (all unfavorable rolls) team HP% remaining on the enemy benchmark. */
  worstSurvivabilityPct?: number;
  /** Worst-case allied deaths on the enemy benchmark. */
  worstDeaths?: number;
  consistencyPct: number;
  speedScore: number;
  damageTaken: number;
  healingDone: number;
  deaths: number;
  enemyHpRemainingPct: number;
  waves?: number;
  wavesCleared?: number;
  /** Raw control counters/quality for the enemy benchmark; 0 for dummy. */
  controlRaw: number;
  controlQuality: number;
  statusApplications: number;
  debuffsApplied: number;
  triggersFired: number;
  dodges: number;
  crits: number;
  resurrections: number;
  minionsSummoned: number;
  /** Informational only: coverage is never part of the optimizer score. */
  coveragePct: number;
  fusedCount: number;
}

export interface OptimizerBenchmarkResult {
  id: 'dummy' | 'enemy';
  label: string;
  scenarioName: string;
  description: string;
  objective: ScenarioObjective;
  metrics: OptimizerBenchmarkMetrics;
  coverageTiers: CoverageTierCounts;
  coveragePct: number;
  /** Option snapshot actually used for this benchmark (without lightweight flag). */
  options: SimOptions;
}

export interface OptimizerDualBenchmarks {
  dummy: OptimizerBenchmarkResult;
  enemy: OptimizerBenchmarkResult;
}

export interface OptimizerCandidateExtras {
  benchmarks: OptimizerDualBenchmarks;
  scoreBreakdown: OptimizerScoreComponent[];
  /** Stable signature of the candidate build. */
  signature: string;
  coverage: CoverageSummary;
  enemyCoverage: CoverageSummary;
  coverageTiers: CoverageTierCounts & { exactPct: number; modeledPct: number; approxPct: number };
  warnings: string[];
  unmodeledPicks: string[];
  inertPicks: string[];
  approxPicks: string[];
}

export type OptimizerCandidateResultV2 = OptimizerCandidateResult & OptimizerCandidateExtras;

export type OptimizerBaselineV2 = OptimizerResult['baseline'] & {
  benchmarks: OptimizerDualBenchmarks;
  coverageTiers: CoverageTierCounts & { exactPct: number; modeledPct: number; approxPct: number };
};

export interface EnemyBenchmarkDefinition {
  id: 'enemy-attack-benchmark';
  name: string;
  description: string;
  creatures: { creatureId: string; name: string; klass: string; spellId: string | null; spellName: string | null }[];
}

export interface OptimizerResultExtras {
  benchmarks: {
    dummy: { label: string; scenarioName: string; description: string; options: SimOptions };
    enemy: { label: string; scenarioName: string; description: string; options: SimOptions; definition: EnemyBenchmarkDefinition };
  };
  enemyBenchmarkDefinition: EnemyBenchmarkDefinition;
  enemyBenchmarkOptions: SimOptions;
  dummyBenchmarkOptions: SimOptions;
  gearPolicy: GearPolicy;
  partnerPoolScope: PartnerPoolScope;
  locks: OptimizerSlotLocks;
  constraints: OptimizerConstraintsExtended;
  /** Resolved caps actually enforced by this run (null = default uncapped behavior). */
  gearCaps: ResolvedOptimizerGearCaps | null;
  /** Stage preset used for the caps, when any. */
  stageId: StagePresetId | null;
  infeasible: boolean;
  infeasibleReason: string | null;
  warnings: string[];
  scoreBreakdown: OptimizerScoreComponent[];
  coverageTiers: CoverageTierCounts & { exactPct: number; modeledPct: number; approxPct: number };
  searchedFields: string[];
  notSearchedFields: string[];
}

export type OptimizerResultV2 = Omit<OptimizerResult, 'best' | 'alternatives' | 'baseline' | 'coverage'> & {
  best: OptimizerCandidateResultV2;
  alternatives: OptimizerCandidateResultV2[];
  baseline: OptimizerBaselineV2;
  coverage: CoverageSummary;
} & OptimizerResultExtras;

export const DEFAULT_CONTROL_WEIGHT = 3;

export function normalizeGoals(goals: OptimizerGoalWeights | GoalWeights | null | undefined): Required<GoalWeights> & { control: number; worstSurvival: number } {
  const g = (goals ?? {}) as Partial<OptimizerGoalWeights>;
  const clamp = (v: unknown, fallback: number) => {
    const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
    return Math.max(0, Math.min(10, n));
  };
  return {
    damage: clamp(g.damage, 8),
    ttk: clamp(g.ttk, 5),
    survivability: clamp(g.survivability, 4),
    consistency: clamp(g.consistency, 3),
    speed: clamp(g.speed, 2),
    acquisition: clamp(g.acquisition, 0),
    control: clamp(g.control, DEFAULT_CONTROL_WEIGHT),
    worstSurvival: clamp(g.worstSurvival, DEFAULT_WORST_SURVIVAL_WEIGHT),
  };
}

export interface OptimizerFullRequest extends Omit<OptimizerRequestInput, 'goals' | 'acquisition'> {
  goals: Required<GoalWeights> & { control: number; worstSurvival: number };
  acquisition: { hardMaxRd: number | null; softCost: boolean; maxCost: number | null };
  constraints: OptimizerConstraintsExtended;
  gearPolicy: GearPolicy;
  partnerPoolScope: PartnerPoolScope;
  locks: OptimizerSlotLocks;
  fusionPolicy: FusionPolicy;
  gearCaps: ResolvedOptimizerGearCaps | null;
  stageId: StagePresetId | null;
}

export interface OptimizeConfig {
  version: 1;
  sim: SimOptions;
  goals: Required<GoalWeights> & { control: number; worstSurvival?: number };
  preset: string;
  moves: Record<string, boolean>;
  fusionPolicy: FusionPolicy;
  gearPolicy: GearPolicy;
  partnerPoolScope: PartnerPoolScope;
  candidateMode: string;
  customPoolIds: string[];
  specMode: 'lock' | 'choose';
  allowedSpecIds: string[] | null;
  softCost: boolean;
  hardRdEnabled: boolean;
  hardRd: number;
  maxCostEnabled: boolean;
  maxCost: number;
  constraints: OptimizerConstraintsExtended;
  locks: OptimizerSlotLocks;
  /** Persisted optimizer stage/gear caps (optional for backwards compatibility with stored configs). */
  stageId?: StagePresetId | null;
  gearCaps?: OptimizerGearCaps | null;
  stageCaps?: OptimizerGearCaps | null;
}

export type OptimizerProgressCallback = (p: OptimizerProgress) => void;

export interface OptimizerInternalArgs {
  data: AppData;
  index: DataIndexes;
  sourceBuild: Build;
}

export type UnusedPartySlot = PartySlot;

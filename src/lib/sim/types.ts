import type { ClauseCoverage, CoverageTier, EffectCoverage } from './ir';
import type { SimTrace } from './trace';
import type { DifficultyApplication } from './difficulty';
import type { InstabilityMetadata } from './instability';
import type { ObjectiveEvaluation } from './objectives';

export type { ClauseCoverage, CoverageTier, EffectCoverage } from './ir';
export type {
  SimEventKind, SimTrace, SimTraceCombatant, SimTraceControl, SimTraceEvent,
} from './trace';
export {
  SIM_TRACE_MAX_EVENTS, SIM_TRACE_FULL_MAX_EVENTS, normalizeTraceLimit, hasTrace, traceEventsOf,
} from './trace';

export type StatKey = 'health' | 'attack' | 'intelligence' | 'defense' | 'speed';
export type DamageKind = 'attack' | 'spell' | 'indirect';
export type RngMode = 'expected' | 'best' | 'worst';
/** Explicit battle outcome computed once by the engine from actual battle state. */
export type SimOutcome = 'clear' | 'wipe' | 'timeout';
export type SimScenario = 'dummy' | 'realm' | 'boss' | 'library' | 'custom';
export type GearMode = 'max' | 'benchmark';
/** Objective modes: Clear (default), No-loss clear, Survival N turns. */
export type SimObjectiveMode = 'clear' | 'no-loss' | 'survival';

// ---------------------------------------------------------------------------
// Scenario library contract
//
// These interfaces mirror the scenario data contract owned by `src/lib/types.ts`.
// They are declared here as a local structural fallback so the simulator
// foundation compiles independently while the data layer is being wired up.
// ---------------------------------------------------------------------------
export interface ScenarioEnemySpec {
  creatureId: string | null;
  fusionId?: string | null;
  traitIds?: string[];
  gems?: { spellId: string; tier: number; propertyIds?: string[] }[];
  level?: number | null;
  statScale?: number;
  isBoss?: boolean;
  label?: string;
  proxyStats?: { health: number; attack: number; intelligence: number; defense: number; speed: number } | null;
  proxyClass?: string | null;
  /** Optional explicit enemy artifact tier override (1-50). Missing = modeled from Realm Depth. */
  artifactTier?: number | null;
}

export interface ScenarioWave {
  label?: string;
  enemies: ScenarioEnemySpec[];
}

/** Intentionally permissive: provenance claim fields are defined with the data layer. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type ScenarioProvenanceClaim = Record<string, any>;

export interface ScenarioGateModifiers {
  indirectDamageReductionPct?: number;
}

export interface ScenarioRealmInstabilityMeta {
  name: string;
  aliases?: string[];
  min: number;
  max: number;
  off: number;
  unlockRealmDepth?: number;
  documentedEffects?: string[];
  modeling?: {
    enemyFusion?: string;
    realmProperties?: string;
    notModeled?: string[];
  };
  researchFile?: string;
}

export interface ScenarioOffRaceGuest {
  creatureId: string;
  name: string;
  family?: string;
  count: number;
}

export interface ScenarioDef {
  id: string;
  name: string;
  category: 'realm' | 'story' | 'nether' | 'gate' | 'master' | 'falsegod';
  group?: string;
  realm?: string | null;
  realmDepth?: number | null;
  tier?: number | null;
  difficulty?: number | null;
  description: string;
  confidence: 'verified' | 'template' | 'profile' | 'derived' | 'proxy';
  statsPolicy: 'data-backed' | 'mixed' | 'proxy' | 'profile-only';
  objective: 'clear';
  allyLevel?: number | null;
  enemyLevel?: number | null;
  waves: ScenarioWave[];
  tags?: string[];
  provenance?: ScenarioProvenanceClaim[];
  unmodeled?: string[];
  notes?: string;
  /* Documented profile / scenario fields carried by the data layer. */
  traitName?: string;
  traitId?: string;
  traitText?: string;
  gateModifiers?: ScenarioGateModifiers;
  companionPool?: string[];
  companionPoolSize?: number;
  companionSample?: string[];
  masterName?: string;
  masteryTraitId?: string;
  masteryTraitName?: string;
  duplicateCreatureIds?: string[];
  offRaceGuests?: ScenarioOffRaceGuest[];
  raceChangeTraitIds?: string[];
  avatarBacked?: boolean;
  avatarCreatureId?: string;
  avatarName?: string;
  avatarClass?: string;
  ultimateSpell?: string;
  proxy?: boolean;
  proxyKind?: string;
  proxySource?: string;
  sourceProfileId?: string;
  schemaFlags?: { proxy?: boolean; syntheticRoster?: boolean; dataBackedEnemies?: boolean; profileReference?: boolean };
}

export interface ScenariosData {
  meta: {
    snapshot: string;
    ruleset: string;
    gameBuildId: string;
    counts: Record<string, number>;
    gateModifiers?: ScenarioGateModifiers;
    realmInstability?: ScenarioRealmInstabilityMeta;
  };
  scenarios: ScenarioDef[];
  notes?: string[];
}

export interface StatBlock {
  health: number;
  attack: number;
  intelligence: number;
  defense: number;
  speed: number;
}

export interface BaselineOptions {
  guildBonuses: boolean;
  mastery: boolean;
  knowledge: boolean;
  personality: boolean;
}

export interface SimEnemyGem {
  spellId: string;
  tier: number;
  propertyIds?: string[];
}

/** Scenario enemy spec used by the engine (compatible alias of ScenarioEnemySpec). */
export type SimEnemy = ScenarioEnemySpec;

export interface SimEncounter {
  waves: ScenarioEnemySpec[][];
  label?: string;
}

export interface SimOptions {
  level: number;
  horizon: number;
  scenario: SimScenario;
  gearMode: GearMode;
  baseline: BaselineOptions;
  dummy: {
    hp: number | null;
    defense: number | null;
  };
  /** ScenarioDef id used when `scenario === 'library'`. */
  scenarioId: string | null;
  /** Realm Depth metadata/label only; never converted into or used to scale an enemy level. */
  realmDepth: number;
  /** Explicit enemy level override for clear-focused scenarios. */
  enemyLevel: number | null;
  /** Custom encounter builder payload used when `scenario === 'custom'`. */
  encounter: SimEncounter | null;
  /** Difficulty 0-10: 0 = None; 1-10 = real Gate of the Gods D1-D10 only (non-Gate: not applicable). */
  difficulty?: number;
  /** Realm Instability 0-5 (research: status not_modeled; never alters simulation). */
  instability?: number;
  /** Objective mode: Clear (default), No-loss, Survival N turns. */
  objective?: SimObjectiveMode;
  /** Survival N turns target (1-20). */
  survivalTurns?: number;
  /** Optional structured-trace event cap for full evaluations (default 1200; high cap for "Load full log"). */
  traceLimit?: number;
  /** Lightweight evaluation mode (optimizer): skips log/coverage-detail string overhead where safe. */
  lightweight?: boolean;
}

export const DEFAULT_SIM_OPTIONS: SimOptions = {
  /** Ally creature level. Scales ally stats (level x base stat x personality); fixed-level scenarios override it. Lv 100 is the Gate of the Gods ally level and a clean mid/late benchmark. */
  level: 100,
  /** Turn horizon (1-20). 20 gives long DoT/attrition/ramp strategies room to resolve. */
  horizon: 20,
  /** Real library scenario by default; a null scenarioId auto-selects the nearest real data-backed realm encounter to realmDepth. */
  scenario: 'library',
  /** Benchmark gear = max normal artifact (T50) with all stat/trick slots, max spell gems, no relics/cards/guilds/Nether. */
  gearMode: 'benchmark',
  /** Players change personality; Guild/Mastery are late-game systems (off); Codex knowledge rank C is not assumed by default. */
  baseline: { guildBonuses: false, mastery: false, knowledge: false, personality: true },
  dummy: { hp: null, defense: null },
  scenarioId: null,
  realmDepth: 1,
  enemyLevel: null,
  encounter: null,
  difficulty: 0,
  instability: 0,
  objective: 'clear',
  survivalTurns: 5,
};

export type ScenarioObjective = 'dummy' | 'clear';
export type ScenarioKind = 'dummy' | 'legacy-realm' | 'legacy-boss' | 'library' | 'custom' | 'fallback-dummy';

export interface ResolvedScenario {
  id: string;
  name: string;
  kind: ScenarioKind;
  objective: ScenarioObjective;
  allyLevel: number;
  enemyLevel: number;
  realmDepth: number;
  waves: ScenarioEnemySpec[][];
  statsPolicy: ScenarioDef['statsPolicy'] | null;
  confidence: ScenarioDef['confidence'] | null;
  category?: ScenarioDef['category'];
  group?: string | null;
  realm?: string | null;
  description?: string;
  warnings: string[];
  unmodeled: string[];
  tags: string[];
  legacyPreset?: 'realm' | 'boss';
  profileOnly?: boolean;
  scenarioDef?: ScenarioDef;
  /** Effective Gate tier (1..10) when this is a Gate scenario. */
  gateDifficulty?: number | null;
  /** Difficulty 0-10 application metadata (Gate only; non-Gate reports not-applicable). */
  difficultyApplication?: DifficultyApplication;
  /** Realm Instability metadata (status not_modeled; no modifiers applied). */
  instability?: InstabilityMetadata;
  /** Objective mode + survival turns resolved from options. */
  objectiveMode?: SimObjectiveMode;
  survivalTurns?: number;
  /** Labeled proxy template metadata copied from the scenario definition. */
  proxy?: boolean;
  proxyKind?: string;
  schemaFlags?: ScenarioDef['schemaFlags'];
  /** Realm Instability modeling metadata (0 = off). */
  instabilityFusedCount?: number;
  instabilityFusionChancePct?: number;
  instabilityExtraProperties?: number;
}

export type EffectKind =
  | 'trait' | 'perk' | 'relic' | 'card' | 'guild' | 'gem-prop' | 'artifact-mod' | 'artifact-type' | 'spell' | 'fusion';

export interface CoverageTierCounts {
  exact: number;
  approx: number;
  unmodeled: number;
}

export interface CoverageEntry {
  kind: EffectKind;
  name: string;
  slotLabel?: string;
  modeled: boolean;
  /** Short description of what the engine did with this effect. */
  rules: string[];
  /** Why it is unmodeled / what was ignored. */
  ignored?: string;
  /** Three-way classification for the full-coverage rebuild (optional until derive/UI switch to IR). */
  tier?: CoverageTier;
  /** Clause-level IR coverage rows (exact/approx/unmodeled per parsed clause). */
  clauses?: ClauseCoverage[];
  /** Effect-level IR summary for this entry, when available. */
  effectCoverage?: EffectCoverage;
  /** Assumption ids backing approx clauses/effect in this entry. */
  assumptionIds?: string[];
  /** Unmodeled clause/utility descriptions preserved alongside legacy `ignored`. */
  unmodeledParts?: string[];
  /** Optional source id linking this coverage entry to its EffectIR sourceId. */
  sourceId?: string;
}

export interface CoverageSummary {
  total: number;
  modeled: number;
  pct: number;
  entries: CoverageEntry[];
  /** Unmodeled effect names grouped for compact display. */
  ignored: string[];
  /** Optional three-way counts for the full-coverage rebuild (clause-level when clauses are present). */
  exact?: number;
  approx?: number;
  unmodeled?: number;
  /** Clause-level rollup derived from entries[].clauses when present. */
  clauses?: CoverageTierCounts;
  /** Effect-level three-way counts from entries[].tier (falling back to modeled boolean). */
  tierCounts?: CoverageTierCounts;
  /** Clause-level percentage of exact clauses (0-100); approx/unmodeled are never counted as exact. */
  exactPct?: number;
  /** Clause-level percentage of executed clauses (exact + approx, 0-100). */
  modeledPct?: number;
  /** Clause-level percentage of approx clauses (0-100). */
  approxPct?: number;
  /** Optional alias of tierCounts for consumers that group counts by tier. */
  byTier?: CoverageTierCounts;
}

export interface BoundaryMetrics {
  damage: number;
}

export interface PerTurnMetrics {
  turn: number;
  damage: number;
  damageTaken: number;
  enemyHpRemainingPct: number;
  teamHpRemainingPct: number;
}

export interface ContributionRow {
  source: string;
  kind: 'attack' | 'spell' | 'burning' | 'poisoned' | 'bleeding' | 'trait' | 'perk' | 'relic' | 'other';
  amount: number;
  pct: number;
}

export interface SimMetrics {
  rng: RngMode;
  totalDamage: number;
  /** Uncapped damage dealt to enemies before the clear-scoring remaining-HP cap (post-Barrier; set on every run). */
  rawDamage?: number;
  /** Damage credited beyond an enemy's remaining HP in clear-scoring scenarios (rawDamage - totalDamage contribution). */
  overkillDamage?: number;
  damagePerTurn: number[];
  perTurn: PerTurnMetrics[];
  ttkTurns: number | null;
  targetHp: number;
  enemyHpRemainingPct: number;
  damageTaken: number;
  healingDone: number;
  teamHpRemainingPct: number;
  deaths: number;
  /** Explicit engine outcome: clear (all waves defeated), wipe (all allies dead first), or timeout (horizon). */
  outcome?: SimOutcome;
  firstActor: string | null;
  allyOrder: string[];
  breakdown: ContributionRow[];
  log: string[];
  combatants: CombatantSummary[];
  /** Structured event trace from full (non-lightweight) simulations; undefined in lightweight runs. */
  trace?: SimTrace;
  /** Clear-focused scenario metrics (optional; legacy metrics remain valid). */
  waves?: number;
  wavesCleared?: number;
  clearTurns?: number | null;
  /** Total enemy target HP across the resolved encounter, when applicable. */
  encounterHp?: number;
  /** Full-engine diagnostics (optional; never required by existing consumers). */
  statusApplications?: number;
  statusTicks?: number;
  triggersFired?: number;
  minionsSummoned?: number;
  resurrections?: number;
  dodges?: number;
  crits?: number;
  limitNotices?: string[];
  /** Action/status/trigger usage counters for tests/diagnostics. */
  engineStats?: {
    actionTypes: Record<string, number>;
    statusesApplied: Record<string, number>;
    triggers: Record<string, number>;
    damageByKind: Record<DamageKind, number>;
  };
}

export interface CombatantSummary {
  side: 'ally' | 'enemy';
  name: string;
  klass: string;
  slot: number | null;
  base: StatBlock;
  final: StatBlock;
  maxHp: number;
  hpRemaining: number;
  spellGems: string[];
  artifact: string | null;
  traits: string[];
}

export interface SimResult {
  expected: SimMetrics;
  best: SimMetrics;
  worst: SimMetrics;
  bounds: { low: number; high: number };
  coverage: CoverageSummary;
  /** Coverage of modeled enemy effects in a non-dummy scenario. */
  enemyCoverage?: CoverageSummary;
  assumptions: string[];
  options: SimOptions;
  /** Explicit outcome of the expected run (same as expected.outcome). */
  outcome?: SimOutcome;
  /** PASS/FAIL evaluation for Clear / No-loss / Survival N (evaluated in evaluateBuild). */
  objectiveEvaluation?: ObjectiveEvaluation;
}

export interface GoalWeights {
  damage: number;
  ttk: number;
  survivability: number;
  consistency: number;
  speed: number;
  acquisition: number;
}

export const DEFAULT_GOALS: GoalWeights = {
  damage: 8,
  ttk: 5,
  survivability: 4,
  consistency: 3,
  speed: 2,
  acquisition: 0,
};

export type AcquisitionMode = {
  hardMaxRd: number | null; // null = no hard filter
  softCost: boolean;
};

export type CandidateMode =
  | 'all'
  | 'build'
  | 'party-family'
  | 'party-class'
  | 'efreet-burning'
  | 'custom'
  | `theme:${string}`
  | `class:${string}`
  | `family:${string}`
  | `origin:${string}`
  | `multi:${string}`;

export type OptimizerMove =
  | 'roster' | 'fusions' | 'order' | 'traits' | 'gems' | 'artifacts' | 'relics' | 'perks' | 'cards';

/**
 * How the optimizer treats fusions when selecting the winning candidate.
 * - any: pure corrected objective score; fusion search still runs, no artificial preference.
 * - prefer (default): strong fusion preference bonus for every fused slot and preserved existing pairs,
 *   so fused builds are favored unless a pure-score alternative is clearly better.
 * - require-all: every filled primary slot must have a fusion partner when legally possible; otherwise
 *   a best-effort build is returned with a warning note.
 * - preserve-existing: existing non-null fusion pairs are a hard constraint (never unfused/replaced);
 *   previously unfused filled slots may be fused.
 */
export type FusionPolicy = 'any' | 'prefer' | 'require-all' | 'preserve-existing';

export const FUSION_POLICIES: { id: FusionPolicy; label: string; hint: string }[] = [
  { id: 'prefer', label: 'Prefer fusions', hint: 'Default: objective score decides; fusions are only a small tie-break (+0.05 per fused slot, +0.02 per preserved existing pair), so a weaker fused build never beats a stronger unfused one.' },
  { id: 'any', label: 'Any (pure score)', hint: 'Use the objective score only; fusion search still runs and improves builds with no fusion tie-break preference.' },
  { id: 'require-all', label: 'Require all slots fused', hint: 'Every filled primary slot must have a legal fusion partner when feasible; falls back best-effort with a warning note.' },
  { id: 'preserve-existing', label: 'Preserve existing fusions', hint: 'Keep every existing non-null fusion pair; previously unfused slots may still be fused.' },
];

export const OPTIMIZER_MOVES: { id: OptimizerMove; label: string; hint: string }[] = [
  { id: 'roster', label: 'Replace creatures', hint: 'Which six creatures fill the party (primary parents); fusion partners are chosen separately.' },
  { id: 'fusions', label: 'Fusion partners', hint: 'Which partner fuses into each primary creature (innate/fused trait + inherited class).' },
  { id: 'order', label: 'Party order', hint: 'Slot order 1-6 for positional perks and triggers.' },
  { id: 'traits', label: 'Trait placement', hint: 'Artifact Trait Slots and Nether Stone targets (innate and fused traits come from creatures/fusions).' },
  { id: 'gems', label: 'Spell Gems', hint: 'Class-legal spells, gem tiers (5/10/15) and property jewels per gem.' },
  { id: 'artifacts', label: 'Artifacts', hint: 'Artifact type, tier, stat/trick slots and Artifact Spell Slot.' },
  { id: 'relics', label: 'Relics', hint: 'Relics, bearers and ranks.' },
  { id: 'perks', label: 'Perks & Anointments', hint: 'Specialization perk ranks and up to five Anointments.' },
  { id: 'cards', label: 'Cards & Guilds', hint: 'Card-set tiers and Guild rank targets (also influences acquisition scoring).' },
];

export interface OptimizerRequest {
  buildId: string;
  build: import('../types').Build;
  sim: SimOptions;
  goals: GoalWeights;
  acquisition: AcquisitionMode;
  moves: Record<OptimizerMove, boolean>;
  specMode: 'lock' | 'choose';
  candidateMode: CandidateMode;
  /** Fusion selection/scoring policy; defaults to 'prefer' when omitted. */
  fusionPolicy?: FusionPolicy;
  /** Explicit creature ids for `candidateMode === 'custom'` (resolved by the UI/pool picker). */
  customPoolIds?: string[];
  requiredCreatureNames: string[];
  bannedCreatureNames: string[];
  requiredTraitNames: string[];
  bannedTraitNames: string[];
  /** Max milliseconds for search; the worker stops gracefully and returns the best result found. */
  timeBudgetMs: number;
}

export interface OptimizerCandidateResult {
  rank: number;
  score: number;
  label: string;
  summary: string;
  metrics: {
    expectedDamage: number;
    bestDamage: number;
    worstDamage: number;
    ttkTurns: number | null;
    survivabilityPct: number;
    consistencyPct: number;
    coveragePct: number;
    speedScore: number;
    acquisitionCost: number | null;
    /** Clear-focused objective metadata, when the optimizer evaluates a non-dummy scenario. */
    objective?: ScenarioObjective;
    clearTurns?: number | null;
    targetHp?: number;
    /** Uncapped damage (fallback: expectedDamage); scored internally for clear quality beyond the cap. */
    rawDamage?: number;
    overkillDamage?: number;
    /** Objective score before fusion-policy preference terms (score is the selected policy score). */
    objectiveScore?: number;
    /** Number of filled primary slots with a fusion partner. */
    fusedCount?: number;
  };
  breakdown?: { source: string; kind: string; amount: number; pct: number }[];
  log?: string[];
  build: import('../types').Build;
  changes: string[];
}

export interface OptimizerProgress {
  phase: string;
  pct: number;
  detail?: string;
}

export interface OptimizerResult {
  judged: number;
  evaluatedCreatures: number;
  /** Size of the resolved candidate pool used by the search (creatures with base stats, after filters and required additions). */
  poolSize?: number;
  /** Number of creatures kept in the primary/roster shortlist. */
  shortlistSize?: number;
  specMode: 'lock' | 'choose';
  chosenSpecName: string | null;
  /** Fusion policy actually applied to this result (defaults to 'prefer'). */
  fusionPolicy?: FusionPolicy;
  best: OptimizerCandidateResult;
  alternatives: OptimizerCandidateResult[];
  baseline: {
    expectedDamage: number;
    survivabilityPct: number;
    coveragePct: number;
    ttkTurns: number | null;
    speedScore: number;
    acquisitionCost: number | null;
    label: string;
    objective?: ScenarioObjective;
    targetHp?: number;
    clearTurns?: number | null;
    rawDamage?: number;
    overkillDamage?: number;
  };
  notes: string[];
  elapsedMs: number;
  coverage: CoverageSummary;
  assumptions: string[];
}

export interface OptimizerProgressMessage {
  type: 'progress';
  progress: OptimizerProgress;
}

export interface OptimizerDoneMessage {
  type: 'done';
  result: OptimizerResult;
}

export interface OptimizerErrorMessage {
  type: 'error';
  message: string;
}

export type OptimizerWorkerMessage = OptimizerProgressMessage | OptimizerDoneMessage | OptimizerErrorMessage;

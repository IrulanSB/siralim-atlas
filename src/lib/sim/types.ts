export type StatKey = 'health' | 'attack' | 'intelligence' | 'defense' | 'speed';
export type DamageKind = 'attack' | 'spell' | 'indirect';
export type RngMode = 'expected' | 'best' | 'worst';
export type SimScenario = 'dummy' | 'realm' | 'boss';
export type GearMode = 'max' | 'benchmark';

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
}

export const DEFAULT_SIM_OPTIONS: SimOptions = {
  level: 100,
  horizon: 5,
  scenario: 'dummy',
  gearMode: 'benchmark',
  baseline: { guildBonuses: false, mastery: false, knowledge: false, personality: false },
  dummy: { hp: null, defense: null },
};

export type EffectKind =
  | 'trait' | 'perk' | 'relic' | 'card' | 'guild' | 'gem-prop' | 'artifact-mod' | 'artifact-type' | 'spell' | 'fusion';

export interface CoverageEntry {
  kind: EffectKind;
  name: string;
  slotLabel?: string;
  modeled: boolean;
  /** Short description of what the engine did with this effect. */
  rules: string[];
  /** Why it is unmodeled / what was ignored. */
  ignored?: string;
}

export interface CoverageSummary {
  total: number;
  modeled: number;
  pct: number;
  entries: CoverageEntry[];
  /** Unmodeled effect names grouped for compact display. */
  ignored: string[];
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
  damagePerTurn: number[];
  perTurn: PerTurnMetrics[];
  ttkTurns: number | null;
  targetHp: number;
  enemyHpRemainingPct: number;
  damageTaken: number;
  healingDone: number;
  teamHpRemainingPct: number;
  deaths: number;
  firstActor: string | null;
  allyOrder: string[];
  breakdown: ContributionRow[];
  log: string[];
  combatants: CombatantSummary[];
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
  assumptions: string[];
  options: SimOptions;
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

export type CandidateMode = 'all' | 'build' | 'efreet-burning';

export type OptimizerMove =
  | 'fusions' | 'order' | 'traits' | 'gems' | 'artifacts' | 'relics' | 'perks' | 'cards';

export const OPTIMIZER_MOVES: { id: OptimizerMove; label: string; hint: string }[] = [
  { id: 'fusions', label: 'Fusion mapping', hint: 'Which creatures are the six primaries and which partner fuses into each (innate/fused trait + inherited class).' },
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
  specMode: 'lock' | 'choose';
  chosenSpecName: string | null;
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

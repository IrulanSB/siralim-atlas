/**
 * Advisor types shared by the static role/profile/rules pass, measured pass,
 * picker recommendations and the standalone AdvisorPanel.
 */
import type { Build, ValidationIssue } from '../types';
import type { CoverageTier } from '../sim/ir';
import type { SimOptions } from '../sim/types';
import type { ArchetypeId } from '../sim/optimizerArchetypes';

// ---------------------------------------------------------------------------
// Role vocabulary + provenance
// ---------------------------------------------------------------------------

export type RoleId =
  // offense
  | 'damage'
  | 'attack-damage'
  | 'spell-damage'
  | 'indirect-damage'
  | 'aoe'
  | 'crit'
  | 'crit-payoff'
  // healing / sustain
  | 'heal'
  | 'leech'
  | 'mending'
  // support
  | 'buff'
  | 'support'
  | 'cleanse'
  | 'stat-gain'
  | 'copy-buff'
  | 'dispel'
  // defense
  | 'defense'
  | 'dodge'
  | 'avoid'
  | 'taunt'
  | 'immunity'
  // control
  | 'control'
  | 'hard-control'
  | 'debuff'
  // packages / engines
  | 'barrier'
  | 'minions'
  | 'reflect'
  | 'stat-steal'
  | 'extra-attack'
  | 'extra-cast'
  | 'extra-turn'
  | 'timeline'
  | 'resurrect'
  | 'charges'
  | 'arcane'
  | 'economy'
  | 'kill';

export type RoleEvidenceSource = 'ir-exact' | 'ir-approx' | 'data-tag' | 'text-fallback';

export type RoleGroupId = 'damage' | 'crit' | 'healing' | 'support' | 'defense' | 'control' | 'utility';

export interface RoleEvidence {
  role: RoleId;
  source: RoleEvidenceSource;
  detail?: string;
}

export interface EffectDependency {
  kind: 'class' | 'race' | 'family' | 'status' | 'trait' | 'spell' | 'minion' | 'equipment' | 'team';
  value?: string;
  /** self = applies to the creature itself; allies/team = team composition dependency; enemies = enemy-side condition. */
  qualifier?: 'self' | 'allies' | 'enemies' | 'team' | 'any';
  requiresAll?: boolean;
  minCount?: number;
  text?: string;
}

export interface EffectRoleFacts {
  roles: Record<RoleId, RoleEvidenceSource[]>;
  roleList: RoleId[];
  evidence: RoleEvidence[];
  dependencies: EffectDependency[];
  archetypes: ArchetypeId[];
  utility: boolean;
  utilityReasons: string[];
  scaling: Array<'health' | 'attack' | 'intelligence' | 'defense' | 'speed'>;
  coverage: CoverageCounts;
  tags: string[];
}

export interface CoverageCounts {
  exact: number;
  approx: number;
  unmodeled: number;
  total: number;
  /** (exact + approx) / total, rounded to one decimal; 0 when total is 0. */
  modeledPct: number;
  /** exact / total, rounded to one decimal; 0 when total is 0. */
  exactPct: number;
  tier: 'exact' | 'approx' | 'unmodeled';
}

export type PickKind =
  | 'trait'
  | 'spell'
  | 'gem-prop'
  | 'artifact-mod'
  | 'artifact-spell'
  | 'nether-spell'
  | 'relic'
  | 'perk'
  | 'anointment'
  | 'card';

export interface PickFact {
  id: string;
  kind: PickKind;
  name: string;
  slotIndex?: number;
  bearer?: number | null;
  source: string;
  coverageTier: CoverageTier;
  coverage: CoverageCounts;
  assumptionIds: string[];
  /** Unmodeled reasons / utility parts / notes. */
  reasons: string[];
  rules: string[];
  roles: RoleId[];
  roleEvidence?: Partial<Record<RoleId, RoleEvidenceSource[]>>;
  dependencies?: EffectDependency[];
  archetypes?: ArchetypeId[];
  /** doNothing utility clauses were present; never counted as strength. */
  utility?: boolean;
  inert?: boolean;
  inertReason?: string;
}

export interface SlotGemProfile {
  gemIndex: number;
  spellId: string | null;
  spellName: string | null;
  spellClass: string | null;
  swappedClass: string | null;
  effectiveClass: string | null;
  tier: number;
  propIds: string[];
  propNames: string[];
  coverageTier: CoverageTier | null;
  roles: RoleId[];
  offClass: boolean;
  duplicate: boolean;
}

export interface SlotProfile {
  slotIndex: number;
  hasCreature: boolean;
  creatureId: string | null;
  creatureName: string | null;
  primaryClass: string | null;
  fusionId: string | null;
  fusionName: string | null;
  fusionClass: string | null;
  effectiveClass: string | null;
  race: string | null;
  family: string | null;
  baseStats: { health: number; attack: number; intelligence: number; defense: number; speed: number; total: number } | null;
  primaryDamageStat: 'attack' | 'intelligence' | null;
  roles: RoleId[];
  roleEvidence: Partial<Record<RoleId, RoleEvidenceSource[]>>;
  dependencies: EffectDependency[];
  archetypes: ArchetypeId[];
  coverage: CoverageCounts;
  picks: PickFact[];
  unmodeledPicks: PickFact[];
  inertPicks: PickFact[];
  approxPicks: PickFact[];
  spellClasses: { klass: string; count: number; spells: string[] }[];
  gems: SlotGemProfile[];
  artifact: {
    typeId: string | null;
    typeName: string | null;
    tier: number;
    extraUpgrade: boolean;
    traitId: string | null;
    traitName: string | null;
    spellId: string | null;
    spellName: string | null;
  };
  nether: { enabled: boolean; traitIds: string[]; spellIds: string[]; extraGemSlots: number; rarity: number };
  traitIds: string[];
  artifactPlanned: boolean;
}

export interface RoleGroupCoverage {
  id: RoleGroupId;
  label: string;
  present: boolean;
  slots: number[];
  roles: RoleId[];
}

export interface TeamDependencyFact extends EffectDependency {
  slotIndex?: number;
  source: string;
  name: string;
  pickId: string;
}

export interface TeamProfile {
  fingerprint: string;
  buildId: string;
  dataVersion: string;
  empty: boolean;
  partial: boolean;
  partySize: number;
  filledSlots: number;
  filledSlotIndexes: number[];
  emptySlotIndexes: number[];
  slots: SlotProfile[];
  teamRoles: RoleId[];
  roleEvidence: Partial<Record<RoleId, RoleEvidenceSource[]>>;
  roleSlotCounts: Record<RoleId, number>;
  roleSlotIndexes: Partial<Record<RoleId, number[]>>;
  roleGroups: Record<RoleGroupId, RoleGroupCoverage>;
  coverage: CoverageCounts;
  picks: PickFact[];
  unmodeledPicks: PickFact[];
  inertPicks: PickFact[];
  approxPicks: PickFact[];
  dependencies: TeamDependencyFact[];
  archetypes: {
    counts: Record<ArchetypeId, number>;
    slots: Partial<Record<ArchetypeId, number[]>>;
    hints: ArchetypeId[];
  };
  spellClasses: { klass: string; count: number; spells: string[] }[];
  primaryScaling: { attack: number; intelligence: number; none: number };
  spec: {
    id: string | null;
    name: string | null;
    valid: boolean;
    perkPoints: number;
    unmaxedPerkIds: string[];
    perksMaxed: boolean;
  };
  anointments: {
    ids: string[];
    cap: number;
    ineligible: string[];
    duplicates: string[];
    unknown: string[];
    overCap: boolean;
    validCount: number;
  };
  relics: { planId: string; relicId: string; name: string; rank: number; bearer: number | null }[];
  cards: { id: string; family: string; tier: number; maxTier: number }[];
  guilds: { id: string; name: string; rank: number }[];
  stats: {
    count: number;
    health: number;
    attack: number;
    intelligence: number;
    defense: number;
    speed: number;
    total: number;
    avgDefense: number;
    avgOffense: number;
    lowDefense: boolean;
  };
  hasCritEnabler: boolean;
  hasCritPayoff: boolean;
  issues: ValidationIssue[];
}

// ---------------------------------------------------------------------------
// Advisor items
// ---------------------------------------------------------------------------

export type AdvisorCategory = 'fix' | 'improve' | 'verify';
export type AdvisorPriority = 'high' | 'medium' | 'low';
export type AdvisorConfidence = 'rules' | 'modeled' | 'heuristic' | 'measured';
export type AdvisorScope = 'build' | 'team' | 'slot';

export const ADVICE_CATEGORY_ORDER: readonly AdvisorCategory[] = ['fix', 'improve', 'verify'];
export const ADVICE_CATEGORY_LABELS: Record<AdvisorCategory, string> = {
  fix: 'Fix first',
  improve: 'Improve',
  verify: 'Verify',
};
export const ADVICE_PRIORITY_RANK: Record<AdvisorPriority, number> = { high: 0, medium: 1, low: 2 };
export const ADVICE_PRIORITY_TIER: Record<AdvisorPriority, 1 | 2 | 3> = { high: 1, medium: 2, low: 3 };
export const ADVICE_PRIORITY_LABELS: Record<AdvisorPriority, string> = { high: 'High', medium: 'Medium', low: 'Low' };

export interface AdviceBenchmark {
  name: string;
  settings?: string;
  summary?: string;
  simKey?: string;
  buildFingerprint?: string;
  candidateSignature?: string;
  stale?: boolean;
}

export interface AdviceCostFact {
  label: string;
  amount?: number;
  currency?: string;
}

export interface AdviceEvidence {
  facts?: string[];
  pickIds?: string[];
  assumptionIds?: string[];
  rules?: string[];
  coverage?: CoverageCounts;
  costs?: AdviceCostFact[];
  benchmark?: AdviceBenchmark;
}

export interface AdvicePickerTarget {
  kind:
    | 'creature'
    | 'fusion'
    | 'artifactTrait'
    | 'stat'
    | 'trick'
    | 'artifactSpell'
    | 'gemSpell'
    | 'gemProp'
    | 'netherTrait'
    | 'netherSpell';
  slotIndex: number;
  index?: number;
  gemIndex?: number;
  propIndex?: number;
  reason?: string;
  /** Optional hint used by the Workbench picker to pre-filter the replacement list. */
  suggestedClass?: string | null;
  suggestedPropId?: string | null;
}

export type AdviceFixAction =
  | { type: 'raise-artifact-tier'; slotIndex: number; minTier?: number; extraUpgrade?: boolean }
  | { type: 'set-gem-tier-for-props'; slotIndex: number; gemIndex: number }
  | { type: 'set-gem-tier'; slotIndex: number; gemIndex: number; tier: number }
  | { type: 'raise-gem-milestone'; slotIndex: number; tier: number }
  | { type: 'trim-overflow-gems'; slotIndex: number }
  | { type: 'dedupe-gems'; slotIndex: number }
  | { type: 'clear-duplicate-props'; slotIndex: number; gemIndex: number }
  | { type: 'clear-gem-props'; slotIndex: number; gemIndex: number }
  | { type: 'trim-anointments' }
  | { type: 'max-perks' }
  | { type: 'max-relics' }
  | { type: 'max-cards' }
  | { type: 'max-guilds' }
  | { type: 'max-gems' }
  | { type: 'set-relic-rank'; planId: string; rank: number };

export type AdviceAction =
  | { id: string; label: string; kind: 'apply-fix'; fix: AdviceFixAction; primary?: boolean }
  | { id: string; label: string; kind: 'picker'; picker: AdvicePickerTarget; primary?: boolean }
  | {
      id: string;
      label: string;
      kind: 'navigate';
      target: 'slot' | 'team' | 'coverage' | 'optimizer' | 'numbers' | 'workbench';
      slotIndex?: number;
      anchor?: string;
      primary?: boolean;
    }
  | { id: string; label: string; kind: 'dismiss'; primary?: boolean };

export interface AdviceItem {
  id: string;
  category: AdvisorCategory;
  priority: AdvisorPriority;
  /** Priority tier: 1 = high, 2 = medium, 3 = low (mirrors priority). */
  tier: 1 | 2 | 3;
  scope: AdvisorScope;
  slotIndex?: number;
  title: string;
  reason: string;
  confidence: AdvisorConfidence;
  evidence: AdviceEvidence;
  actions: AdviceAction[];
  /** Stable evidence hash used for per-build dismissals. */
  evidenceHash: string;
}

export interface AdviceFixResult {
  build: Build;
  changed: boolean;
  message: string;
}

export interface AdvisorCounts {
  total: number;
  fix: number;
  improve: number;
  verify: number;
  byCategory: Record<AdvisorCategory, number>;
  byConfidence: Record<AdvisorConfidence, number>;
  high: number;
  medium: number;
  low: number;
}

export interface AdvisorReport {
  profile: TeamProfile;
  fingerprint: string;
  items: AdviceItem[];
  staticItems: AdviceItem[];
  measuredItems: AdviceItem[];
  counts: AdvisorCounts;
  buildId: string;
}

export interface BuildAdviceOptions {
  profile?: TeamProfile;
  simOptions?: SimOptions | null;
  /** Explicit sim result (Numbers page or passed through from Workbench). */
  simResult?: import('../sim/types').SimResult | null;
  /** Explicit optimizer result/candidate (Optimize page or passed through). */
  optimizeResult?: import('../sim/optimizerTypes').OptimizerResultV2 | null;
  optimizeCandidate?: import('../sim/optimizerTypes').OptimizerCandidateResultV2 | null;
  /** Precomputed measured items; takes precedence over deriving them when no sim/optimize result is passed. */
  measured?: AdviceItem[];
  /** Measurement label/settings overrides forwarded to the measured pass. */
  benchmarkName?: string;
  settingsLabel?: string;
}

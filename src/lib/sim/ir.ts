/**
 * Foundational typed Effect IR for the full-coverage simulator rebuild.
 *
 * Design rules:
 * - Every effect source (trait, spell, perk, card tier, relic rank, artifact
 *   mod, gem property, passive/minion/...) parses into an `EffectIR` composed of
 *   `EffectClause`s. Each clause preserves its original text span and has a
 *   stable id (`stableClauseId(sourceId, index)`).
 * - `CoverageTier` is a three-way contract:
 *     exact     = executed behavior, fully source-backed, no modeling guesses
 *     approx    = executed behavior that relies on >= 1 explicit assumption id
 *     unmodeled = utility/no-op, unsupported, or not executed
 *   Utility text (`doNothing`) is ALWAYS unmodeled, even if a parser mistakenly
 *   labels it otherwise; `summarizeEffectIR` and `effectiveClauseTier` enforce
 *   that downgrade.
 * - Conditions, targets and actions are open discriminated unions. Parsers
 *   should add a new member rather than stuffing semantics into notes.
 */

import type { DamageKind, StatKey } from './types';
import type { StatusId } from './statusRegistry';
import type { TriggerId } from './triggerRegistry';

// ---------------------------------------------------------------------------
// Coverage tiers
// ---------------------------------------------------------------------------

export const COVERAGE_TIERS = ['exact', 'approx', 'unmodeled'] as const;
export type CoverageTier = (typeof COVERAGE_TIERS)[number];

export function isCoverageTier(value: unknown): value is CoverageTier {
  return value === 'exact' || value === 'approx' || value === 'unmodeled';
}
export function isExactTier(tier: CoverageTier): boolean {
  return tier === 'exact';
}
export function isApproxTier(tier: CoverageTier): boolean {
  return tier === 'approx';
}
export function isUnmodeledTier(tier: CoverageTier): boolean {
  return tier === 'unmodeled';
}

// ---------------------------------------------------------------------------
// Source metadata / Effect IR
// ---------------------------------------------------------------------------

export const EFFECT_SOURCE_KINDS = [
  'trait',
  'spell',
  'perk',
  'card-tier',
  'relic-rank',
  'artifact-mod',
  'gem-prop',
  'passive',
  'minion',
  'artifact-type',
  'guild',
  'spec',
] as const;
export type EffectSourceKind = (typeof EFFECT_SOURCE_KINDS)[number];

export interface EffectIR {
  sourceKind: EffectSourceKind;
  /** Stable data id (e.g. `trait:ashes-to-ashes`, `spell:fireball`, `perk:pyromancer:firestarter`). */
  sourceId: string;
  name: string;
  /** Data snapshot/build version used to build this IR. */
  snapshot?: string;
  version?: string;
  /** Original full effect text. Clause `span` offsets refer into this string. */
  text?: string;
  /** Rank/tier context when applicable (perk rank, card tier, relic rank, gem tier, artifact tier). */
  rank?: number;
  tier?: number;
  slotLabel?: string;
  clauses: EffectClause[];
  /** Effect-level mechanic tags (union with clause tags in summaries). */
  tags: string[];
  meta?: Record<string, unknown>;
}

export interface EffectClause {
  /** Stable id within the source effect (see `stableClauseId`). Must not change when unrelated text is reformatted. */
  id: string;
  /** Original source text span, preserved verbatim. */
  text: string;
  /** Character offsets into `EffectIR.text` when the parser can supply them. */
  span?: { start: number; end: number };
  trigger: TriggerId;
  conditions: EffectCondition[];
  /** Overall proc chance 0..1; undefined means always when trigger/conditions are met. */
  chance?: number;
  target: TargetSelector;
  actions: EffectAction[];
  duration?: EffectDuration;
  /** Stack count for stackable effects (minion stacks, repeated applications). */
  stacks?: number;
  scaling?: ScalingExpr;
  tier: CoverageTier;
  assumptionIds: string[];
  unmodeledReason?: string;
  tags: string[];
  note?: string;
  meta?: Record<string, unknown>;
}

export interface ClauseCoverage {
  clauseId: string;
  tier: CoverageTier;
  text?: string;
  tags: string[];
  assumptionIds: string[];
  unmodeledReason?: string;
  trigger?: TriggerId;
  actionTypes: ActionType[];
}

export interface EffectCoverage {
  sourceKind?: EffectSourceKind;
  sourceId?: string;
  name?: string;
  tier: CoverageTier;
  totalClauses: number;
  exact: number;
  approx: number;
  unmodeled: number;
  clauses: ClauseCoverage[];
  tags: string[];
  assumptionIds: string[];
  unmodeledReasons: string[];
  modeled: boolean;
  /** Fraction of clauses labeled exact (0..1); unmodeled/approx are not exact. */
  exactPct: number;
  /** Fraction of clauses executed as exact or approx (0..1). */
  modeledPct: number;
}

export interface EffectIRSummary extends EffectCoverage {
  clauseIds: string[];
  approxPct: number;
}

/** Stable clause id convention. Parser should use sourceId + clause index/order. */
export function stableClauseId(sourceId: string, index: number): string {
  return `${sourceId}#clause-${index}`;
}

// ---------------------------------------------------------------------------
// Durations / scaling
// ---------------------------------------------------------------------------

export const EFFECT_DURATION_KEYWORDS = [
  'until_cast',
  'until_action',
  'until_damaged',
  'until_depleted',
  'until_detonated',
  'until_thaw',
  'until_wake',
  'until_break',
  'until_offset',
  'until_removed',
  'permanent',
] as const;
export type EffectDurationKeyword = (typeof EFFECT_DURATION_KEYWORDS)[number];
/** Number of turns, or an until-condition keyword. */
export type EffectDuration = number | EffectDurationKeyword;

export type ScalingPer =
  | 'rank'
  | 'stack'
  | 'turn'
  | 'creature'
  | 'enemy'
  | 'ally'
  | 'buff'
  | 'debuff'
  | 'minion'
  | 'gem'
  | 'card'
  | 'trait'
  | 'statPoint'
  | 'damageDealt'
  | 'event'
  | 'custom';

export interface ScalingExpr {
  per?: ScalingPer;
  /** Amount added/multiplied per unit. */
  amount: number;
  /** Stat or count that drives scaling. */
  basis?:
    | StatKey
    | 'highestStat'
    | 'lowestStat'
    | 'maxHp'
    | 'currentHp'
    | 'missingHp'
    | 'targetMaxHp'
    | 'targetCurrentHp'
    | 'damageDealt'
    | 'healingDone'
    | 'rank'
    | 'stacks'
    | 'count';
  /** Optional filter for count-based scaling (race/class/status/family/card set). */
  filter?: {
    race?: string;
    klass?: string;
    family?: string;
    status?: StatusId;
    trait?: string;
    spell?: string;
    cardSet?: string;
    tag?: string;
  };
  /** Human-readable formula/description for coverage/debugging. */
  formula?: string;
  note?: string;
}

// ---------------------------------------------------------------------------
// Conditions (extensible discriminated union)
// ---------------------------------------------------------------------------

export type ComparisonOp = '<' | '<=' | '>' | '>=' | '==' | '!=';

export type EffectSide =
  | 'self'
  | 'target'
  | 'attacker'
  | 'defender'
  | 'triggerSubject'
  | 'sourceOwner'
  | 'ally'
  | 'enemy'
  | 'any';

export type TargetGroup = 'allies' | 'enemies' | 'allCreatures';

export type StatRefWho =
  | 'self'
  | 'target'
  | 'attacker'
  | 'defender'
  | 'triggerSubject'
  | 'sourceOwner'
  | 'highestAlly'
  | 'highestEnemy'
  | 'lowestAlly'
  | 'lowestEnemy';

export type StatRefKind = StatKey | 'highest' | 'lowest' | 'currentHp' | 'maxHp' | 'missingHp';

export interface StatRef {
  who: StatRefWho;
  stat: StatRefKind;
}

export type ActionState =
  | 'defending'
  | 'provoking'
  | 'alive'
  | 'dead'
  | 'hasActed'
  | 'hasNotActed'
  | 'hitThisTurn'
  | 'critThisTurn'
  | 'dodgedThisTurn'
  | 'killedThisTurn'
  | 'damagedThisTurn'
  | 'healedThisTurn'
  | 'movedThisTurn'
  | 'isMinion'
  | 'isBoss'
  | 'isFrozen'
  | 'isSilenced'
  | 'isScorned'
  | 'isConfused'
  | 'isSleeping'
  | 'isInvisible';

export type CountSubject =
  | 'allies'
  | 'livingAllies'
  | 'deadAllies'
  | 'enemies'
  | 'livingEnemies'
  | 'deadEnemies'
  | 'allCreatures'
  | 'buffs'
  | 'debuffs'
  | 'statuses'
  | 'minions'
  | 'minionStacks'
  | 'gems'
  | 'traits'
  | 'extraTraits'
  | 'cards'
  | 'artifacts'
  | 'creatures';

export interface CountFilter {
  race?: string;
  klass?: string;
  family?: string;
  status?: StatusId;
  trait?: string;
  spell?: string;
  minion?: string;
  tag?: string;
  name?: string;
}

export type EffectCondition =
  | { type: 'hasStatus'; status: StatusId; source?: EffectSide; negate?: boolean; minTurns?: number; minPotency?: number }
  | { type: 'lacksStatus'; status: StatusId; source?: EffectSide }
  | { type: 'targetHasStatus'; status: StatusId; negate?: boolean; minTurns?: number }
  | { type: 'targetBurning'; negate?: boolean }
  | { type: 'targetBleeding'; negate?: boolean }
  | { type: 'targetPoisoned'; negate?: boolean }
  | { type: 'targetWeak'; negate?: boolean }
  | { type: 'targetVulnerable'; negate?: boolean }
  | { type: 'targetBerserk'; negate?: boolean }
  | { type: 'targetCursed'; negate?: boolean }
  | { type: 'targetBlinded'; negate?: boolean }
  | { type: 'targetSilenced'; negate?: boolean }
  | { type: 'targetFrozen'; negate?: boolean }
  | { type: 'targetSleeping'; negate?: boolean }
  | { type: 'targetSnared'; negate?: boolean }
  | { type: 'targetConfused'; negate?: boolean }
  | { type: 'targetFeared'; negate?: boolean }
  | { type: 'statusCount'; source?: EffectSide; status?: StatusId; kind?: 'buff' | 'debuff'; op: ComparisonOp; value: number }
  | { type: 'hpPct'; source: EffectSide; op: ComparisonOp; value: number }
  | { type: 'hpCompare'; left: StatRef; right: StatRef; op: ComparisonOp; ratio?: number }
  | { type: 'statCompare'; left: StatRef; right: StatRef; op: ComparisonOp; ratio?: number }
  | {
      type: 'casterStatCompare';
      stat: StatKey | 'highest' | 'lowest';
      compareTo?: StatKey | 'highest' | 'lowest';
      against?: 'target' | 'attacker' | 'defender' | 'triggerSubject' | 'self' | 'average';
      againstWho?: StatRefWho;
      op: ComparisonOp;
      multiplier?: number;
      negate?: boolean;
    }
  | { type: 'allRace'; race: string; group?: TargetGroup }
  | { type: 'allClass'; klass: string; group?: TargetGroup }
  | { type: 'isRace'; race: string; source?: EffectSide; negate?: boolean }
  | { type: 'isClass'; klass: string; source?: EffectSide; negate?: boolean }
  | { type: 'teamComposition'; group: TargetGroup; all?: boolean; race?: string; klass?: string; family?: string; minCount?: number; maxCount?: number; negate?: boolean }
  | { type: 'isDefending'; source?: EffectSide; negate?: boolean }
  | { type: 'isProvoking'; source?: EffectSide; negate?: boolean }
  | { type: 'actionState'; state: ActionState; source?: EffectSide; negate?: boolean }
  | { type: 'rankAtLeast'; value: number; negate?: boolean }
  | { type: 'rankCompare'; op: ComparisonOp; value: number }
  | { type: 'stackCount'; target?: 'self' | 'target' | 'triggerSubject' | 'sourceOwner' | 'minion' | 'trait'; minionId?: string; traitId?: string; op: ComparisonOp; value: number }
  | { type: 'perStack'; per?: string; min?: number; max?: number }
  | { type: 'count'; subject: CountSubject; filter?: CountFilter; op: ComparisonOp; value: number; side?: 'ally' | 'enemy' | 'any' }
  | { type: 'chance'; value: number; negate?: boolean }
  | { type: 'hasTrait'; traitId?: string; traitName?: string; source?: EffectSide; negate?: boolean }
  | { type: 'hasSpell'; spellId?: string; spellName?: string; spellClass?: string; source?: EffectSide; negate?: boolean }
  | { type: 'hasMinion'; minionId?: string; minionName?: string; minStacks?: number; source?: EffectSide; negate?: boolean }
  | { type: 'equipment'; slot: 'artifact' | 'weapon' | 'shield' | 'helmet' | 'boots' | 'accessory' | 'spellSlot' | 'traitSlot' | 'trickSlot' | 'statSlot'; traitName?: string; spellName?: string; source?: EffectSide; negate?: boolean }
  | { type: 'timelinePosition'; position: 'top' | 'bottom' | 'first' | 'last' | 'above' | 'below'; source?: EffectSide; relativeTo?: EffectSide }
  | { type: 'damageThreshold'; source?: EffectSide; op: ComparisonOp; value: number; unit?: 'flat' | 'pctMaxHp' | 'pctCurrentHp' }
  | { type: 'resourceThreshold'; resource: 'mana' | 'charges' | 'barrier' | 'shield' | 'corpses' | 'favor' | 'health' | string; op: ComparisonOp; value: number; source?: EffectSide }
  | { type: 'outcome'; outcome: 'hit' | 'miss' | 'dodge' | 'crit' | 'kill' | 'overkill' | 'blocked' | 'negated' | 'resisted' | 'died' | 'healed' | 'damaged'; negate?: boolean }
  | { type: 'oncePerBattle' }
  | { type: 'oncePerTurn' }
  | { type: 'custom'; description: string; params?: Record<string, unknown> };

export const CONDITION_TYPES = [
  'hasStatus', 'lacksStatus', 'targetHasStatus', 'targetBurning', 'targetBleeding', 'targetPoisoned',
  'targetWeak', 'targetVulnerable', 'targetBerserk', 'targetCursed', 'targetBlinded', 'targetSilenced',
  'targetFrozen', 'targetSleeping', 'targetSnared', 'targetConfused', 'targetFeared', 'statusCount',
  'hpPct', 'hpCompare', 'statCompare', 'casterStatCompare', 'allRace', 'allClass', 'isRace', 'isClass',
  'teamComposition', 'isDefending', 'isProvoking', 'actionState', 'rankAtLeast', 'rankCompare',
  'stackCount', 'perStack', 'count', 'chance', 'hasTrait', 'hasSpell', 'hasMinion', 'equipment',
  'timelinePosition', 'damageThreshold', 'resourceThreshold', 'outcome', 'oncePerBattle', 'oncePerTurn', 'custom',
] as const;

// ---------------------------------------------------------------------------
// Target selectors
// ---------------------------------------------------------------------------

export type TargetKind =
  | 'self'
  | 'primaryTarget'
  | 'spellTarget'
  | 'triggerSubject'
  | 'attacker'
  | 'allEnemies'
  | 'allAllies'
  | 'allCreatures'
  | 'randomEnemy'
  | 'randomAlly'
  | 'randomAny'
  | 'adjacentEnemies'
  | 'adjacentAllies'
  | 'adjacentAny'
  | 'lowestStat'
  | 'highestStat'
  | 'statusFiltered'
  | 'minion'
  | 'deadAlly'
  | 'deadEnemy'
  | 'sameRace'
  | 'sameClass'
  | 'sameFamily'
  | 'specific'
  | 'sourceOwner'
  | 'none';

export const TARGET_KINDS: readonly TargetKind[] = [
  'self', 'primaryTarget', 'spellTarget', 'triggerSubject', 'attacker', 'allEnemies', 'allAllies',
  'allCreatures', 'randomEnemy', 'randomAlly', 'randomAny', 'adjacentEnemies', 'adjacentAllies',
  'adjacentAny', 'lowestStat', 'highestStat', 'statusFiltered', 'minion', 'deadAlly', 'deadEnemy',
  'sameRace', 'sameClass', 'sameFamily', 'specific', 'sourceOwner', 'none',
];

export type TargetSelectMode = 'all' | 'random' | 'lowestHp' | 'highestHp' | 'lowestStat' | 'highestStat' | 'first' | 'last';

export interface TargetBase {
  /** Filter to creatures with/without specific statuses (e.g. cursed, confused, burning). */
  statuses?: StatusId[];
  statusMode?: 'any' | 'all' | 'none';
  race?: string;
  klass?: string;
  family?: string;
  excludeSelf?: boolean;
  includeDead?: boolean;
  /** Number of targets selected from the set; undefined = all (or 1 for singular kinds). */
  count?: number;
  /** How to pick a subset when count < set size. */
  select?: TargetSelectMode;
  /** Stat used by lowestStat/highestStat or lowestHp/highestHp selection. */
  stat?: StatKey | 'highest' | 'lowest';
  note?: string;
}

export type TargetSelector =
  | (TargetBase & { kind: 'self' })
  | (TargetBase & { kind: 'primaryTarget' })
  | (TargetBase & { kind: 'spellTarget' })
  | (TargetBase & { kind: 'triggerSubject' })
  | (TargetBase & { kind: 'attacker' })
  | (TargetBase & { kind: 'allEnemies' })
  | (TargetBase & { kind: 'allAllies' })
  | (TargetBase & { kind: 'allCreatures'; side?: 'all' | 'ally' | 'enemy' })
  | (TargetBase & { kind: 'randomEnemy' })
  | (TargetBase & { kind: 'randomAlly' })
  | (TargetBase & { kind: 'randomAny' })
  | (TargetBase & { kind: 'adjacentEnemies'; of?: 'self' | 'target' | 'spellTarget' })
  | (TargetBase & { kind: 'adjacentAllies'; of?: 'self' | 'target' })
  | (TargetBase & { kind: 'adjacentAny'; of?: 'self' | 'target' })
  | (TargetBase & { kind: 'lowestStat'; side: 'ally' | 'enemy' | 'any'; stat?: StatKey | 'highest' | 'lowest' })
  | (TargetBase & { kind: 'highestStat'; side: 'ally' | 'enemy' | 'any'; stat?: StatKey | 'highest' | 'lowest' })
  | (TargetBase & { kind: 'statusFiltered'; statuses: StatusId[]; statusMode?: 'any' | 'all' | 'none'; side?: 'ally' | 'enemy' | 'any' })
  | (TargetBase & { kind: 'minion'; owner?: 'self' | 'ally' | 'enemy' | 'triggerSubject' | 'target'; minionId?: string; minionName?: string })
  | (TargetBase & { kind: 'deadAlly' })
  | (TargetBase & { kind: 'deadEnemy' })
  | (TargetBase & { kind: 'sameRace'; relativeTo?: 'self' | 'target' | 'triggerSubject' | 'sourceOwner'; side?: 'ally' | 'enemy' | 'any' })
  | (TargetBase & { kind: 'sameClass'; relativeTo?: 'self' | 'target' | 'triggerSubject' | 'sourceOwner'; side?: 'ally' | 'enemy' | 'any' })
  | (TargetBase & { kind: 'sameFamily'; relativeTo?: 'self' | 'target' | 'triggerSubject' | 'sourceOwner'; side?: 'ally' | 'enemy' | 'any' })
  | (TargetBase & { kind: 'specific'; name?: string; id?: string; side?: 'ally' | 'enemy' | 'any' })
  | (TargetBase & { kind: 'sourceOwner' })
  | (TargetBase & { kind: 'none' });

// ---------------------------------------------------------------------------
// Actions (extensible discriminated union)
// ---------------------------------------------------------------------------

export interface ActionBase {
  id?: string;
  targetOverride?: TargetSelector;
  /** Independent action-level chance 0..1 (in addition to clause chance). */
  chance?: number;
  /** Duration override for applied effects/modifiers. */
  duration?: EffectDuration;
  /** Stacks applied (status/minion/trait/ability). */
  stacks?: number;
  /** Nested conditions evaluated before the action runs. */
  conditions?: EffectCondition[];
  note?: string;
}

/** Scaling basis for damage/heal/barrier values. Covers flat, stat-scaling, percent, HP pools and referenced events. */
export type ScalingBasis =
  | 'flat'
  | 'stat'
  | 'percent'
  | 'currentHp'
  | 'missingHp'
  | 'maxHp'
  | 'attack'
  | 'intelligence'
  | 'defense'
  | 'speed'
  | 'health'
  | 'highestStat'
  | 'lowestStat'
  | 'highestOtherStat'
  | 'targetMaxHp'
  | 'targetCurrentHp'
  | 'targetMissingHp'
  | 'targetAttack'
  | 'targetIntelligence'
  | 'targetDefense'
  | 'targetSpeed'
  | 'damageDealt'
  | 'healingDone'
  | 'barrierPotency'
  | 'targetBarrier'
  | 'statSlotTotal'
  | 'artifactStatTotal'
  | 'custom';

export type ValueSource =
  | 'actor'
  | 'self'
  | 'target'
  | 'sourceOwner'
  | 'triggerSubject'
  | 'attacker'
  | 'defender'
  | 'afflictor'
  | 'highestAlly'
  | 'highestEnemy'
  | 'lowestAlly'
  | 'lowestEnemy';

export interface ScalingAmount {
  scaling: ScalingBasis;
  /** Flat amount, stat coefficient (0.3 = 30% stat), or fraction (0.5 = 50%) depending on scaling. */
  value: number;
  /** Explicit stat key when `scaling === 'stat'` or a stat alias is needed. */
  stat?: StatKey;
  /** Whose stat/value is referenced; defaults to actor for outgoing values and target for target* bases. */
  from?: ValueSource;
  /** Pool reference for percent/current/missing scaling. */
  pool?: 'currentHp' | 'maxHp' | 'missingHp' | 'attack' | 'intelligence' | 'defense' | 'speed' | 'health' | 'statSlotTotal' | 'artifactStatTotal';
  perStack?: boolean;
  formula?: string;
  note?: string;
}

export interface DealDamageAction extends ActionBase {
  type: 'dealDamage';
  damageKind: DamageKind;
  amount: ScalingAmount;
  hits?: number;
  multiplier?: number;
  /** Defaults by damageKind: attack true/true, spell true (crit) / false (dodge unless stated), indirect false/false. */
  canCrit?: boolean;
  canDodge?: boolean;
  /** Fraction of target Defense ignored (0..1). */
  ignoreDefensePct?: number;
  /** True additional damage bypasses defense/damage reduction per rules. */
  additional?: boolean;
  spellId?: string;
  spellName?: string;
  /** Set when this action detonates/ticks a status (e.g. Bomb, Burning tick). */
  statusSource?: StatusId;
  tags?: string[];
}

export interface HealAction extends ActionBase {
  type: 'heal';
  amount: ScalingAmount;
  /** When true, dead targets can be revived by the heal (prefer resurrect for explicit resurrection). */
  revive?: boolean;
  overheal?: 'discard' | 'barrier' | 'none';
  tags?: string[];
}

export interface ApplyStatusAction extends ActionBase {
  type: 'applyStatus';
  status: StatusId;
  /** Magnitude: DoT potency / Barrier amount / status strength; meaning refined by potencyKind. */
  potency?: number;
  potencyKind?:
    | 'flat'
    | 'pctActorStat'
    | 'pctTargetStat'
    | 'pctTargetMaxHp'
    | 'pctTargetCurrentHp'
    | 'percentOfSource'
    | 'turnsOfStatus';
  potencyStat?: StatKey | 'highestStat' | 'lowestStat';
  /** Convenience turn count; ActionBase.duration also accepts number/until keyword. */
  turns?: number | 'default' | 'permanent';
  /** Apply even if the target already has the status (overwrite semantics). */
  overwrite?: boolean;
  tags?: string[];
}

export interface ApplyRandomStatusAction extends ActionBase {
  type: 'applyRandomStatus';
  pool: 'buff' | 'debuff' | 'status' | 'all';
  count?: number;
  exclude?: StatusId[];
  distinct?: boolean;
  turns?: number | 'default' | 'permanent';
  tags?: string[];
}

export interface RemoveStatusAction extends ActionBase {
  type: 'removeStatus';
  mode: 'cleanse' | 'dispel' | 'remove' | 'steal' | 'transfer' | 'expire';
  statuses?: StatusId[];
  kind?: 'buff' | 'debuff' | 'any';
  /** Maximum number removed; undefined = all matching. */
  count?: number;
  /** Recipient for steal/transfer. */
  toTarget?: TargetSelector;
  grantTo?: TargetSelector;
  tags?: string[];
}

export type StatModOperation = 'add' | 'subtract' | 'multiply' | 'set' | 'steal' | 'share' | 'copy';
export type StatChangePermanence = 'temporary' | 'permanent' | 'battle' | 'until_death';

export interface ModifyStatsAction extends ActionBase {
  type: 'modifyStats';
  operation: StatModOperation;
  /** Destination stats affected. Defaults to all stats for set/copy/share, or all listed in amounts. */
  stats?: StatKey[];
  /** Per-stat amounts (flat, or fraction of basis when mode === 'percent'). */
  amounts?: Partial<Record<StatKey, number>>;
  /** Uniform amount applied to each stat in `stats` when `amounts` is omitted (or for steal/share fraction). */
  amount?: number;
  /** 'flat' (additive stat points) or 'percent' (fraction of current/base/basis). Defaults to flat. */
  mode?: 'flat' | 'percent';
  permanence?: StatChangePermanence;
  /** Source creature for steal/share/copy/set. */
  source?: EffectSide;
  fromStat?: StatKey | 'highestStat' | 'lowestStat' | 'all';
  toStat?: StatKey | 'highestStat' | 'lowestStat';
  /** Fraction taken/copied (0..1); defaults to amount or 1. */
  fraction?: number;
  basis?: 'current' | 'base' | 'startOfBattle';
  allStats?: boolean;
  tags?: string[];
}

export interface GrantBarrierAction extends ActionBase {
  type: 'grantBarrier';
  amount: ScalingAmount;
  /** Override barrier cap (defaults to 200% highest stat at application). */
  capHighestStatPct?: number;
}

export interface GainShieldAction extends ActionBase {
  type: 'gainShield';
  /** Shield/absorb pool size; omit for count-based negations. */
  amount?: ScalingAmount;
  hits?: number;
  negates?: 'attack' | 'spell' | 'attackOrSpell' | 'damage' | 'debuff' | 'status' | 'action' | 'any';
  consumesOnTrigger?: boolean;
}

export interface NegateAction extends ActionBase {
  type: 'negate';
  what: 'attack' | 'spell' | 'attackOrSpell' | 'damage' | 'debuff' | 'status' | 'action' | 'effect' | 'crit' | 'dodge';
  mode?: 'next' | 'chance' | 'always' | 'perTurn';
  count?: number;
  damageKind?: DamageKind;
  tags?: string[];
}

export interface ResurrectAction extends ActionBase {
  type: 'resurrect';
  /** Fraction of maximum Health restored (Rebirth = 0.5). Defaults to 1 when omitted (or effect text percentage). */
  hpPct?: number;
  count?: number;
  fullHp?: boolean;
  /** Status/buff consumed to fuel the resurrection (e.g. 'rebirth'). */
  consumesStatus?: StatusId;
  tags?: string[];
}

export interface KillAction extends ActionBase {
  type: 'kill';
  execute?: boolean;
  hpThresholdPct?: number;
  bossImmune?: boolean;
  cause?: string;
}

export interface SummonMinionAction extends ActionBase {
  type: 'summonMinion';
  minionId?: string;
  minionName?: string;
  owner?: 'self' | 'ally' | 'enemy' | 'target';
  chanceToLeavePct?: number;
  maxStacks?: number;
}

export interface AddMinionStackAction extends ActionBase {
  type: 'addMinionStack';
  minionId?: string;
  minionName?: string;
  maxStacks?: number;
}

export interface RemoveMinionAction extends ActionBase {
  type: 'removeMinion';
  minionId?: string;
  minionName?: string;
  all?: boolean;
}

export interface ExtraAttackAction extends ActionBase {
  type: 'extraAttack';
  count?: number;
  multiplier?: number;
  kind?: 'attack' | 'additional' | 'retaliate' | 'random';
  requireTarget?: boolean;
  canCrit?: boolean;
  canDodge?: boolean;
}

export interface ExtraCastAction extends ActionBase {
  type: 'extraCast';
  count?: number;
  spellId?: string;
  spellName?: string;
  spellClass?: string;
  random?: boolean;
  manual?: boolean;
  requireCharges?: boolean;
}

export interface ExtraTurnAction extends ActionBase {
  type: 'extraTurn';
  count?: number;
  immediate?: boolean;
  moveTo?: 'top' | 'bottom';
  resetTurnLimits?: boolean;
}

export interface AttackAction extends ActionBase {
  type: 'attack';
  mode?: 'normal' | 'additional' | 'retaliate' | 'randomEnemy' | 'allEnemies';
  hits?: number;
  multiplier?: number;
  canCrit?: boolean;
  canDodge?: boolean;
  requireHealthDamage?: boolean;
  tags?: string[];
}

export interface CastSpellAction extends ActionBase {
  type: 'castSpell';
  spellId?: string;
  spellName?: string;
  spellClass?: string;
  /** Manual cast counts as manual for triggers. Default depends on context (true for explicit "casts", false for triggered casts). */
  manual?: boolean;
  automatic?: boolean;
  chargeCost?: number | 'none' | 'normal';
  count?: number;
  random?: 'sameClass' | 'known' | 'enemy' | 'any';
  randomTarget?: boolean;
  ignoreSilence?: boolean;
  tags?: string[];
}

export interface DefendAction extends ActionBase {
  type: 'defend';
  bonusPct?: number;
}

export interface ProvokeAction extends ActionBase {
  type: 'provoke';
  bonusPct?: number;
}

export type TimelineMovePosition = 'top' | 'bottom' | 'position' | 'above' | 'below' | 'up' | 'down';

export interface MoveTimelineAction extends ActionBase {
  type: 'moveTimeline';
  to: TimelineMovePosition;
  /** 1-based slot when to === 'position'. */
  position?: number;
  /** Steps for up/down/above/below. */
  amount?: number;
  resetTurnLimits?: boolean;
  ignoresBossImmunity?: boolean;
}

export interface ModifyChargesAction extends ActionBase {
  type: 'modifyCharges';
  mode: 'gain' | 'spend' | 'refill' | 'set' | 'prevent_spend';
  amount?: number;
  spellId?: string;
  spellName?: string;
  allSpells?: boolean;
  randomSpell?: boolean;
}

export interface GrantTraitAction extends ActionBase {
  type: 'grantTrait';
  traitId?: string;
  traitName?: string;
  source?: 'self' | 'target' | 'triggerSubject' | 'ally' | 'enemy' | 'random';
  copy?: boolean;
  temporary?: boolean;
}

export interface GrantAbilityAction extends ActionBase {
  type: 'grantAbility';
  ability: 'spell' | 'trait' | 'perk' | 'artifactProperty' | 'artifactTrick' | 'minion' | 'rule' | 'other';
  abilityId?: string;
  abilityName?: string;
  description?: string;
  charges?: number;
  chargesUnlimited?: boolean;
}

export interface CopyBuffAction extends ActionBase {
  type: 'copyBuff';
  mode: 'copy' | 'steal' | 'share';
  statuses?: StatusId[];
  kind?: 'buff' | 'debuff' | 'any';
  from?: 'self' | 'target' | 'triggerSubject' | 'ally' | 'enemy' | 'randomAlly' | 'randomEnemy';
  count?: number;
  preserveDuration?: boolean;
}

export interface RedirectTargetAction extends ActionBase {
  type: 'redirectTarget';
  redirectTo?: TargetSelector;
  mode?: 'next' | 'until_attacked' | 'while_active' | 'permanent';
  attackOnly?: boolean;
  spellOnly?: boolean;
}

export interface ReflectDamageAction extends ActionBase {
  type: 'reflectDamage';
  /** Fraction of incoming damage reflected (0..1) when mode === 'percent'. */
  fraction: number;
  mode?: 'percent' | 'flat' | 'stat';
  stat?: StatKey;
  damageKind?: DamageKind;
  source?: 'attacker' | 'target' | 'triggerSubject';
  tags?: string[];
}

export type RuleModifierKey =
  | 'dodgeChance'
  | 'dodgeChanceIndependent'
  | 'dodgeChanceMin'
  | 'dodgeChanceMax'
  | 'critChance'
  | 'critChanceIndependent'
  | 'critChanceMin'
  | 'critChanceMax'
  | 'critDamage'
  | 'damageDealt'
  | 'damageTaken'
  | 'attackDamage'
  | 'spellDamage'
  | 'indirectDamage'
  | 'spellPotency'
  | 'spellIgnoreDefense'
  | 'healingDone'
  | 'healingReceived'
  | 'healingEffectiveness'
  | 'statGain'
  | 'statLoss'
  | 'statGainLimit'
  | 'statusDuration'
  | 'statusPotency'
  | 'statusChance'
  | 'statusImmunity'
  | 'actionChance'
  | 'extraActionChance'
  | 'extraAttackChance'
  | 'extraCastChance'
  | 'speed'
  | 'targeting'
  | 'damageReductionCap'
  | 'minionEffectiveness'
  | 'minionStacks'
  | 'resourceGain'
  | 'treasure'
  | 'actionLimit'
  | 'resurrectionLimit'
  | 'extraTraitLimit'
  | 'other';

export type RuleModifierScope = 'self' | 'allies' | 'enemies' | 'allCreatures' | 'sourceOwner' | 'triggerSubject';
export type RuleStacking = 'additive' | 'independent' | 'multiplicative' | 'max';

export interface ModifyRuleAction extends ActionBase {
  type: 'modifyRule';
  rule: RuleModifierKey;
  mode?: 'flat' | 'percent' | 'multiplier' | 'set' | 'flag';
  value?: number;
  flag?: boolean;
  scope?: RuleModifierScope;
  damageKind?: DamageKind;
  status?: StatusId;
  klass?: string;
  race?: string;
  spellId?: string;
  spellName?: string;
  stacking?: RuleStacking;
  stat?: StatKey;
  limitCategory?: string;
  /** Optional trigger-category gate for actionChance rules (e.g. attack/cast/turn_start). */
  triggerFilter?: string[];
  /** Optional decay applied to repeated activations of the same triggered effect (0..1 factor per repeat). */
  repeatDecay?: number;
}

/** Convenience action for dodge-rule modifiers (equivalent to modifyRule with rule dodgeChance/dodgeChanceIndependent). */
export interface ModifyDodgeAction extends ActionBase {
  type: 'modifyDodge';
  mode: 'flat' | 'percent' | 'multiplier' | 'set';
  value: number;
  independent?: boolean;
  scope?: RuleModifierScope;
  stacking?: RuleStacking;
}

/** Convenience action for critical-hit rule modifiers. */
export interface ModifyCritAction extends ActionBase {
  type: 'modifyCrit';
  stat: 'chance' | 'damage' | 'minChance' | 'maxChance';
  mode: 'flat' | 'percent' | 'multiplier' | 'set';
  value: number;
  independent?: boolean;
  scope?: RuleModifierScope;
  stacking?: RuleStacking;
}

export interface PreventDamageAction extends ActionBase {
  type: 'preventDamage';
  amount?: ScalingAmount;
  mode: 'flat' | 'percent' | 'all' | 'nextHit' | 'hpFloor';
  damageKind?: DamageKind;
  source?: 'target' | 'self' | 'triggerSubject';
  hpFloorPct?: number;
}

export interface AvoidDamageAction extends ActionBase {
  type: 'avoidDamage';
  kind: 'attack' | 'spell' | 'indirect' | 'any';
  mode: 'chance' | 'next' | 'always';
  count?: number;
  canDodge?: boolean;
  bypassesDodgeCap?: boolean;
}

export interface DoNothingAction extends ActionBase {
  type: 'doNothing';
  /** Why the clause is unmodeled (utility/no-op, non-combat, unsupported mechanic...). */
  reason: string;
  utility?:
    | 'flavor'
    | 'refund'
    | 'charge'
    | 'targeting'
    | 'status_utility'
    | 'non_combat'
    | 'unsupported'
    | 'duplicate'
    | 'other';
}

export type EffectAction =
  | DealDamageAction
  | HealAction
  | ApplyStatusAction
  | ApplyRandomStatusAction
  | RemoveStatusAction
  | ModifyStatsAction
  | GrantBarrierAction
  | GainShieldAction
  | NegateAction
  | ResurrectAction
  | KillAction
  | SummonMinionAction
  | AddMinionStackAction
  | RemoveMinionAction
  | ExtraAttackAction
  | ExtraCastAction
  | ExtraTurnAction
  | AttackAction
  | CastSpellAction
  | DefendAction
  | ProvokeAction
  | MoveTimelineAction
  | ModifyChargesAction
  | GrantTraitAction
  | GrantAbilityAction
  | CopyBuffAction
  | RedirectTargetAction
  | ReflectDamageAction
  | ModifyRuleAction
  | ModifyDodgeAction
  | ModifyCritAction
  | PreventDamageAction
  | AvoidDamageAction
  | DoNothingAction;

export type ActionType = EffectAction['type'];

export const ACTION_TYPES = [
  'dealDamage',
  'heal',
  'applyStatus',
  'applyRandomStatus',
  'removeStatus',
  'modifyStats',
  'grantBarrier',
  'gainShield',
  'negate',
  'resurrect',
  'kill',
  'summonMinion',
  'addMinionStack',
  'removeMinion',
  'extraAttack',
  'extraCast',
  'extraTurn',
  'attack',
  'castSpell',
  'defend',
  'provoke',
  'moveTimeline',
  'modifyCharges',
  'grantTrait',
  'grantAbility',
  'copyBuff',
  'redirectTarget',
  'reflectDamage',
  'modifyRule',
  'modifyDodge',
  'modifyCrit',
  'preventDamage',
  'avoidDamage',
  'doNothing',
] as const;

// ---------------------------------------------------------------------------
// Coverage helpers / type guards
// ---------------------------------------------------------------------------

/** True when a clause contains at least one action other than doNothing. */
export function hasExecutableAction(clause: Pick<EffectClause, 'actions'>): boolean {
  return clause.actions.some((action) => action.type !== 'doNothing');
}

/** True when a clause is utility/no-op or has no actions; such clauses can never be exact/approx. */
export function isUtilityNoopClause(clause: Pick<EffectClause, 'actions'>): boolean {
  return !hasExecutableAction(clause);
}

export function isUtilityNoopAction(action: EffectAction): action is DoNothingAction {
  return action.type === 'doNothing';
}

/**
 * Effective clause tier: utility/no-action clauses are forced to unmodeled.
 * An explicitly unmodeled clause with executable actions remains unmodeled
 * (parser marked it unsupported); an exact clause with no assumptionIds stays
 * exact only if it has executable actions.
 */
export function effectiveClauseTier(clause: Pick<EffectClause, 'actions' | 'tier'>): CoverageTier {
  if (!hasExecutableAction(clause)) return 'unmodeled';
  return clause.tier;
}

/** True when the clause is executed as exact/approx (after utility downgrade). */
export function isClauseModeled(clause: Pick<EffectClause, 'actions' | 'tier'>): boolean {
  return effectiveClauseTier(clause) !== 'unmodeled';
}

/** Summarize clause coverage counts/tags/assumptions for an EffectIR. */
export function summarizeEffectIR(ir: EffectIR): EffectIRSummary {
  const clauses: ClauseCoverage[] = [];
  let exact = 0;
  let approx = 0;
  let unmodeled = 0;
  const tags: string[] = [];
  const assumptionIds: string[] = [];
  const unmodeledReasons: string[] = [];
  const seenTags = new Set<string>();
  const seenAssumptions = new Set<string>();
  const pushTag = (tag: string) => {
    if (!tag || seenTags.has(tag)) return;
    seenTags.add(tag);
    tags.push(tag);
  };

  for (const tag of ir.tags ?? []) pushTag(tag);

  for (const clause of ir.clauses ?? []) {
    const tier = effectiveClauseTier(clause);
    if (tier === 'exact') exact += 1;
    else if (tier === 'approx') approx += 1;
    else unmodeled += 1;

    for (const tag of clause.tags ?? []) pushTag(tag);
    for (const id of clause.assumptionIds ?? []) {
      if (id && !seenAssumptions.has(id)) {
        seenAssumptions.add(id);
        assumptionIds.push(id);
      }
    }
    if (tier === 'unmodeled') {
      const reason = clause.unmodeledReason?.trim() || (isUtilityNoopClause(clause) ? 'utility/no-op' : 'unmodeled');
      if (!unmodeledReasons.includes(reason)) unmodeledReasons.push(reason);
    }

    clauses.push({
      clauseId: clause.id,
      tier,
      text: clause.text,
      tags: [...(clause.tags ?? [])],
      assumptionIds: [...(clause.assumptionIds ?? [])],
      unmodeledReason: tier === 'unmodeled' ? clause.unmodeledReason : undefined,
      trigger: clause.trigger,
      actionTypes: clause.actions.map((a) => a.type),
    });
  }

  const totalClauses = clauses.length;
  const modeled = exact + approx > 0;
  let tier: CoverageTier;
  if (totalClauses === 0 || exact + approx === 0) tier = 'unmodeled';
  else if (exact === totalClauses) tier = 'exact';
  else tier = 'approx';

  return {
    sourceKind: ir.sourceKind,
    sourceId: ir.sourceId,
    name: ir.name,
    tier,
    totalClauses,
    exact,
    approx,
    unmodeled,
    clauses,
    clauseIds: clauses.map((c) => c.clauseId),
    tags,
    assumptionIds,
    unmodeledReasons,
    modeled,
    exactPct: totalClauses ? exact / totalClauses : 0,
    modeledPct: totalClauses ? (exact + approx) / totalClauses : 0,
    approxPct: totalClauses ? approx / totalClauses : 0,
  };
}

/** Collect assumptions referenced by an EffectIR (clause-level, deduped in clause order). */
export function collectEffectAssumptionIds(ir: EffectIR): string[] {
  return summarizeEffectIR(ir).assumptionIds;
}

/** Collect all tags from an EffectIR and its clauses (deduped). */
export function collectEffectTags(ir: EffectIR): string[] {
  return summarizeEffectIR(ir).tags;
}

/** Build a utility/no-op clause that is guaranteed to be unmodeled. */
export function makeUtilityClause(params: {
  id: string;
  sourceId?: string;
  index?: number;
  text: string;
  reason: string;
  trigger?: TriggerId;
  target?: TargetSelector;
  tags?: string[];
  utility?: DoNothingAction['utility'];
  span?: { start: number; end: number };
}): EffectClause {
  return {
    id: params.id ?? stableClauseId(params.sourceId ?? 'source', params.index ?? 0),
    text: params.text,
    span: params.span,
    trigger: params.trigger ?? 'passive',
    conditions: [],
    target: params.target ?? { kind: 'self' },
    actions: [{ type: 'doNothing', reason: params.reason, utility: params.utility ?? 'other' }],
    tier: 'unmodeled',
    assumptionIds: [],
    unmodeledReason: params.reason,
    tags: params.tags ?? [],
  };
}

import type { AppData, DataIndexes } from '../types';
import { ASSUMPTION_LINES, CLASS_PRIMARY_STAT, SIM_CONSTANTS, SPELL_TIERS, STAT_KEYS, type SpellTier } from './assumptions';
import { deriveParty, scaleBaseStats, type ArtifactTriggerRuntime, type DerivedParty, type EnemyRuntime, type FighterRuntime, type GemRuntime } from './derive';
import {
  MODELED_STATUSES, statusesFromList, summarizeIgnoredText, analyzeSpell, analyzeTrait, type BasePassiveModel, type PerkModel, type SimStatus, type SpellModel, type TraitModel,
} from './effects';
import type {
  CombatantSummary, ContributionRow, PerTurnMetrics, ResolvedScenario, RngMode, SimMetrics, SimOutcome, SimOptions, StatBlock, StatKey, DamageKind,
} from './types';
import type { Build } from '../types';
import { effectiveClauseTier } from './ir';
import { normalizeTraceLimit, SIM_TRACE_MAX_EVENTS, type SimEventKind, type SimTraceCombatant, type SimTraceControl, type SimTraceEvent } from './trace';
import {
  STATUS_IDS, STATUS_REGISTRY, normalizeStatusId, getStatusDefinition,
  type StatusId, type StatusDuration,
} from './statusRegistry';
import {
  TRIGGER_REGISTRY, normalizeTriggerId, type TriggerId,
} from './triggerRegistry';
import type {
  EffectAction, EffectCondition, EffectClause, EffectIR, TargetSelector, ComparisonOp,
  DealDamageAction, HealAction, ApplyStatusAction, ApplyRandomStatusAction, RemoveStatusAction,
  ModifyStatsAction, GrantBarrierAction, GainShieldAction, NegateAction, ResurrectAction, KillAction,
  SummonMinionAction, AddMinionStackAction, RemoveMinionAction, ExtraAttackAction, ExtraCastAction,
  ExtraTurnAction, AttackAction, CastSpellAction, DefendAction, ProvokeAction, MoveTimelineAction,
  ModifyChargesAction, GrantTraitAction, GrantAbilityAction, CopyBuffAction, RedirectTargetAction,
  ReflectDamageAction, ModifyRuleAction, ModifyDodgeAction, ModifyCritAction, PreventDamageAction,
  AvoidDamageAction, DoNothingAction, ScalingAmount, StatRef, StatRefWho, EffectSide, ActionState, CountFilter, ValueSource,
} from './ir';
import type { TargetSelector as IRTargetSelector } from './ir';
import {
  computeDodge, computeCrit, createRuleMods, cloneRuleMods, mergeRuleModsInto, applyIRRuleMod,
  resolveStatusId, scalingBasisValue, compareValues, uniformWeights, clamp01, clamp, getModelIRs, irHasModeledClauses,
  statusActivationModsFromRules, combineStatusActivation,
  type RuleMods, type DodgeResult, type CritResult, type ScopeRuleSet, type StatusActivationMods,
} from './rules';
import { compileModel, type AlwaysStatusSpec, type IrBindingRuntime } from './compile';
import {
  createMinionRuntime, resolveMinion, MINION_BY_KEY, MINION_DEFINITIONS, type MinionRuntime,
} from './minions';

/** Shared empty binding list (never mutated). */
const EMPTY_BINDINGS: IrBindingRuntime[] = [];

/** Memoized trigger normalization: dispatched events check many bindings per trigger. */
const triggerIdMemo = new Map<string, TriggerId | null>();
function cachedTriggerId(input: string | null | undefined): TriggerId | null {
  if (!input) return null;
  let v = triggerIdMemo.get(input);
  if (v === undefined) {
    v = normalizeTriggerId(input);
    triggerIdMemo.set(input, v);
  }
  return v;
}

/** Post-action trigger events repeated twice more by the Illusion minion. */
const ILLUSION_REPEAT_TRIGGERS: ReadonlySet<TriggerId> = new Set<TriggerId>([
  'after_attack', 'after_cast', 'after_manual_cast', 'after_spell_cast', 'after_action',
  'after_defend', 'after_provoke', 'after_attack_damage', 'after_spell_damage',
]);

/** Triggers delivered only to the acting/subject creature (or its side for team-wide bindings). */
const SINGLE_SUBJECT_TRIGGERS: ReadonlySet<TriggerId> = new Set<TriggerId>([
  'after_attacked', 'after_damage_taken', 'after_crit_received', 'after_resurrect', 'after_targeted_by_cast',
  'after_status_tick', 'after_status_expired', 'after_status_removed', 'after_timeline_move', 'after_extra_turn',
  'after_attack_damage', 'after_spell_damage', 'after_damage_dealt', 'after_critical', 'after_cast',
  'after_spell_cast', 'after_manual_cast', 'after_defend', 'after_provoke', 'after_kill', 'after_attack',
  'after_action', 'before_action', 'before_attack', 'before_cast', 'before_defend', 'before_provoke',
  'after_charge_spent', 'after_summon', 'after_effect_activates',
]);

interface StatusState {
  status: StatusId;
  potency: number;
  /** Potency at application (Burning multiplicative boosts are capped relative to this). */
  basePotency: number;
  turns: number; // Infinity for permanent/until-condition
  sourceName: string;
  sourceSlot: number | null;
  sourceSide: 'ally' | 'enemy' | null;
  /** Stable source identity so wave enemies with colliding slots resolve correctly. */
  sourceUid: string | null;
  sourceClass: string;
  burningDealtPct: number;
  permanent?: boolean;
  durationKeyword?: StatusDuration;
  resistant?: boolean;
  /** Frozen: number of failed thaw checks (doubles next chance). */
  frozenTurns?: number;
  /** Mania snapshot damage / Inverted offset tracking. */
  maniaHealed?: number;
  invertedOffset?: number;
  /** Independent source chances for Agile/Savage stacking. */
  independentChances?: number[];
  /** Additional status payload (e.g., Shielded negate count). */
  charges?: number;
  /** Status was applied with probability weight <1 in expected mode. */
  weighted?: boolean;
  /** Snared expected-mode break accumulator. */
  snaredAccum?: number;
  /** Frozen thaw chance for the current turn. */
  chance?: number;
  /** Applied from an approximate coverage clause (propagates approx markers to ticks/expiry). */
  approx?: boolean;
}

interface ReflectRule {
  fraction: number;
  mode: 'percent' | 'flat' | 'stat';
  stat?: StatKey;
  damageKind?: DamageKind;
  source?: 'attacker' | 'target' | 'triggerSubject';
  remaining?: number;
}

interface RedirectRule {
  selector: TargetSelector;
  mode: 'next' | 'until_attacked' | 'while_active' | 'permanent';
  attackOnly?: boolean;
  spellOnly?: boolean;
  remaining: number;
}

interface DamagePreventionRule {
  mode: 'flat' | 'percent' | 'all' | 'nextHit' | 'hpFloor';
  amount?: number;
  damageKind?: DamageKind;
  hpFloorPct?: number;
  remaining: number;
}

interface FighterState {
  side: 'ally' | 'enemy';
  /** Stable unique identity within this battle (wave + slot for enemies). */
  uid: string;
  ref: FighterRuntime | null;
  name: string;
  family: string;
  klass: string;
  slot: number | null;
  wave: number;
  spawned: boolean;
  stats: StatBlock;
  baseStats: StatBlock;
  /** Stats snapshot at start of battle (floor/diminishing reference). */
  startStats?: StatBlock;
  maxHp: number;
  hp: number;
  barrier: number;
  dealing: 'ally' | 'enemy';
  statuses: Partial<Record<StatusId, StatusState>>;
  defending: boolean;
  provoking: boolean;
  gemCharges: number[];
  traitModels: TraitModel[];
  gemModels: GemRuntime[];
  artifactTrigger: ArtifactTriggerRuntime | null;
  artifactTypeName: string | null;
  relicLabel: string | null;
  dealtPct: { attack: number; spell: number; indirect: number };
  takenLessList: number[];
  statusTakenLess: Partial<Record<SimStatus, number>>;
  extraAttacks: number;
  barrierPct: number;
  spellPotencyPct: number;
  attackAppliesStatuses: SimStatus[];
  classStrength: Record<string, number>;
  indirectTakenLess: number;
  alwaysStrong: boolean;
  attackIntBlend: number;
  spellClassPct: Record<string, number>;
  offClassSpellPct: number;
  canaChance: number;
  alive: boolean;
  isDummy: boolean;
  defeated?: boolean;
  // ---- Full-coverage engine additions ----
  level: number;
  isBoss: boolean;
  rules: RuleMods;
  /** Side-scoped static rules aggregated once for this fighter's side. */
  scopeRules: ScopeRuleSet | null;
  runtimeBindings: IrBindingRuntime[];
  alwaysStatuses: AlwaysStatusSpec[];
  statusImmunity: StatusId[];
  statusResistant: StatusId[];
  initialMinions: { name: string; stacks: number }[];
  namedFlags: Record<string, boolean>;
  minions: MinionRuntime[];
  artifactTypeContrib: Partial<Record<StatKey, number>>;
  artifactStatContrib: Partial<Record<StatKey, number>>;
  artifactStatSlotContrib: Partial<Record<StatKey, number>>;
  artifactProficientBonus: Partial<Record<StatKey, number>>;
  artifactStatSlotTotal: number;
  /** Sum of in-battle stat modifications applied to stats (for death reset / recompute). */
  inBattleDeltas: Partial<Record<StatKey, number>>;
  /** Per-turn action/trigger counters. */
  turnCounters: Record<string, number>;
  triggerCounters: Record<string, number>;
  resurrectionsUsed: number;
  temporaryTraits: { name: string; traitId?: string; model?: TraitModel }[];
  extraTurns: number;
  actedThisTurn: boolean;
  reflects: ReflectRule[];
  redirects: RedirectRule[];
  preventions: DamagePreventionRule[];
  negates: { attack: number; spell: number; debuff: number; status: number; action: number; damage: number; crit: number; dodge: number };
  shields: { negates?: string; remaining: number }[];
  /** Extra stats/AI flags from IR/status actions. */
  immuneStatusAll?: boolean;
  nextAttackCostZero?: boolean;
  bonusSpellDamageMult?: number;
  bonusAttackMult?: number;
  /** Snapshot used to recompute Disarmed/Proficient artifact stat adjustments. */
  artifactStatusBase?: StatBlock;
  /** Tracks last action for once-per-turn trigger conditions. */
  lastActionKind?: string;
  lastActionHit?: boolean;
  lastActionCrit?: boolean;
  lastActionDodged?: boolean;
  lastActionKilled?: boolean;
  lastActionDamaged?: boolean;
  lastActionHealed?: boolean;
  lastActionMoved?: boolean;
}

interface LogEntry { turn: number; actor: string; target?: string; action: string; amount?: number; note?: string; side: 'ally' | 'enemy' | 'system' }

interface BreakdownAcc { source: string; kind: ContributionRow['kind']; amount: number }

interface RunOutput extends SimMetrics {
  _debug?: string;
}

interface TriggerEvent {
  trigger: TriggerId;
  actor?: FighterState | null;
  subject?: FighterState | null;
  target?: FighterState | null;
  other?: FighterState | null;
  sourceName?: string;
  amount?: number;
  damageKind?: DamageKind;
  crit?: boolean;
  status?: StatusId;
  actionKind?: string;
  outcome?: string;
  prevented?: boolean;
  spellModel?: SpellModel | null;
  gem?: GemRuntime | null;
  /** Probability weight for expected-mode trigger execution. */
  weight?: number;
  sequence: number;
}

interface TriggerTask {
  priority: number;
  sequence: number;
  event: TriggerEvent;
  binding: IrBindingRuntime;
  owner: FighterState;
}

interface ExecCtx {
  actor: FighterState | null;
  owner: FighterState | null;
  target?: FighterState | null;
  primaryTarget?: FighterState | null;
  sourceName: string;
  event?: TriggerEvent;
  /** Probability weight (e.g., expected random targeting or chance weighting). */
  weight?: number;
  /** Multiplier passed down from parent action. */
  actionKind?: string;
  automatic?: boolean;
  spellModel?: SpellModel | null;
  gem?: GemRuntime | null;
  sourceIR?: EffectIR;
  /** Confusion-redirected attack/action (used for Oulala). */
  confusedRedirect?: boolean;
  /** Causal control modifier applied to this execution's targeting (annotation only). */
  control?: SimTraceControl;
  controlNote?: string;
  binding?: IrBindingRuntime | null;
  clauseTargetKind?: string;
  /** Original target before redirection. */
  originalTarget?: FighterState | null;
  /** Depth guard for recursive actions. */
  depth?: number;
  isExtraAttack?: boolean;
  attackMultiplier?: number;
  canCrit?: boolean;
  canDodge?: boolean;
  /** True when this execution originates from an approximate coverage clause. */
  approx?: boolean;
  /** Spell text forces this cast's damaging hits to critically hit ("always deals critical damage"). */
  forceCrit?: boolean;
}

function cloneStats(s: StatBlock): StatBlock { return { ...s }; }

function statusStrengthOf(st: StatusState | undefined): number {
  if (!st || st.turns <= 0) return 0;
  const p = Number.isFinite(st.potency) ? st.potency : 1;
  return Math.max(0, Math.min(1, p));
}

function classMod(attackerClass: string, defenderClass: string): number {
  if (!attackerClass || !defenderClass) return 1;
  if (SIM_CONSTANTS.classStrong[attackerClass] === defenderClass) return 2;
  if (SIM_CONSTANTS.classWeak[attackerClass] === defenderClass) return 0.5;
  return 1;
}

function round(n: number): number { return Math.round(n); }

const FMT_NUM_RE = /\B(?=(\d{3})+(?!\d))/g;
function fmtNum(n: number): string {
  const v = Math.round(n);
  if (!Number.isFinite(v)) return String(v);
  return String(v).replace(FMT_NUM_RE, ',');
}

function effFactor(master: FighterState, _m: MinionRuntime): number {
  return master.rules.minionEffectiveness ?? 1;
}

function modelHasModeledIR(model: unknown): boolean {
  return getModelIRs(model).some(irHasModeledClauses);
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Cap cumulative multiplicative Burning potency boosts relative to the status's starting potency.
 * Exported for tests/diagnostics; the engine applies this on every boost/refresh.
 */
export function capBurningPotencyValue(basePotency: number, potency: number): number {
  const base = Number.isFinite(basePotency) ? Math.max(0, basePotency) : 0;
  const cap = base * SIM_CONSTANTS.burningPotencyMultiplierCap;
  if (!Number.isFinite(potency)) return cap;
  return Math.min(Math.max(0, potency), cap);
}

/** Apply one multiplicative Burning potency boost, capped relative to the status's starting potency. */
export function boostBurningPotencyValue(basePotency: number, currentPotency: number, factor: number): number {
  if (!Number.isFinite(factor) || factor <= 0) return currentPotency;
  return capBurningPotencyValue(basePotency, currentPotency * factor);
}

/** Deterministic pseudo-random generator used only where the rng mode needs discrete sampling (not expected mode). */
function makeRng(seed: number): () => number {
  let s = seed || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 0x100000000;
  };
}

export function createEnemyStates(derived: DerivedParty, data: AppData, options: SimOptions): FighterState[] {
  void data;
  const avg = derived.avgBase;
  const fallbackKind = options.scenario === 'dummy' ? 'dummy'
    : options.scenario === 'boss' ? 'legacy-boss'
      : options.scenario === 'realm' ? 'legacy-realm'
        : options.scenario === 'library' ? 'library'
          : options.scenario === 'custom' ? 'custom' : 'fallback-dummy';
  const resolved: ResolvedScenario = derived.resolvedScenario ?? {
    id: options.scenario,
    name: options.scenario,
    kind: fallbackKind,
    objective: fallbackKind === 'dummy' || fallbackKind === 'fallback-dummy' ? 'dummy' : 'clear',
    allyLevel: options.level,
    enemyLevel: options.enemyLevel ?? options.level,
    realmDepth: options.realmDepth ?? 1,
    waves: [],
    statsPolicy: null,
    confidence: null,
    warnings: [],
    unmodeled: [],
    tags: [],
  };
  const enemyLevel = resolved?.enemyLevel ?? options.level;
  const neutralAvg = scaleBaseStats(avg, enemyLevel, 'Chaos', false);
  const emptyRuntimeExtra = (rules?: RuleMods): Pick<FighterState,
    'rules' | 'scopeRules' | 'runtimeBindings' | 'alwaysStatuses' | 'statusImmunity' | 'statusResistant' | 'initialMinions' |
    'namedFlags' | 'minions' | 'artifactTypeContrib' | 'artifactStatContrib' | 'artifactStatSlotContrib' | 'artifactProficientBonus' |
    'artifactStatSlotTotal' | 'inBattleDeltas' | 'turnCounters' | 'triggerCounters' | 'resurrectionsUsed' |
    'temporaryTraits' | 'extraTurns' | 'actedThisTurn' | 'reflects' | 'redirects' | 'preventions' | 'negates' | 'shields'
  > => ({
    rules: rules ? cloneRuleMods(rules) : createRuleMods(),
    scopeRules: null,
    runtimeBindings: [], alwaysStatuses: [], statusImmunity: [], statusResistant: [], initialMinions: [], namedFlags: {},
    minions: [], artifactTypeContrib: {}, artifactStatContrib: {}, artifactStatSlotContrib: {}, artifactProficientBonus: {}, artifactStatSlotTotal: 0,
    inBattleDeltas: {}, turnCounters: {}, triggerCounters: {}, resurrectionsUsed: 0, temporaryTraits: [], extraTurns: 0,
    actedThisTurn: false, reflects: [], redirects: [], preventions: [],
    negates: { attack: 0, spell: 0, debuff: 0, status: 0, action: 0, damage: 0, crit: 0, dodge: 0 },
    shields: [],
  });

  const makeBase = (
    uid: string,
    name: string,
    klass: string,
    stats: StatBlock,
    maxHp: number,
    isDummy: boolean,
    wave: number,
    slot: number,
    alive = true,
    levelValue = enemyLevel,
    isBoss = false,
  ): FighterState => ({
    side: 'enemy', uid, ref: null, name, family: '', klass, slot, wave, spawned: alive,
    stats: cloneStats(stats), baseStats: cloneStats(stats), maxHp, hp: maxHp,
    barrier: 0, dealing: 'enemy', statuses: {}, defending: false, provoking: false, gemCharges: [], traitModels: [],
    gemModels: [], artifactTrigger: null, artifactTypeName: null, relicLabel: null,
    dealtPct: { attack: 0, spell: 0, indirect: 0 }, takenLessList: [], statusTakenLess: {}, extraAttacks: 0,
    barrierPct: 0, spellPotencyPct: 0, attackAppliesStatuses: [], classStrength: {},
    indirectTakenLess: 0, alwaysStrong: false, attackIntBlend: 0, spellClassPct: {}, offClassSpellPct: 0, canaChance: 0,
    alive, isDummy, level: levelValue, isBoss, startStats: cloneStats(stats), ...emptyRuntimeExtra(),
  });

  const makeDummy = (): FighterState[] => {
    const hp = options.dummy.hp != null && options.dummy.hp > 0
      ? Math.round(options.dummy.hp)
      : Math.max(1, Math.round(neutralAvg.health * 10));
    const def = options.dummy.defense != null && options.dummy.defense >= 0
      ? Math.round(options.dummy.defense)
      : Math.round(neutralAvg.defense);
    const stats: StatBlock = { health: hp, attack: 0, intelligence: 0, defense: def, speed: 0 };
    return [makeBase('enemy:dummy:0', 'Training Dummy', 'Neutral', stats, hp, true, 0, 0)];
  };

  const kind = resolved?.kind ?? (
    options.scenario === 'dummy' ? 'dummy'
      : options.scenario === 'boss' ? 'legacy-boss'
        : options.scenario === 'realm' ? 'legacy-realm'
          : options.scenario === 'library' ? 'library'
            : options.scenario === 'custom' ? 'custom' : 'fallback-dummy'
  );

  if (kind === 'dummy' || kind === 'fallback-dummy') return makeDummy();

  if (kind === 'legacy-boss') {
    const hp = Math.round(neutralAvg.health * 25);
    const stats: StatBlock = {
      health: hp,
      attack: Math.round(neutralAvg.attack * 1.25),
      intelligence: Math.round(neutralAvg.intelligence * 1.25),
      defense: Math.round(neutralAvg.defense * 1.15),
      speed: Math.round(neutralAvg.speed * 0.9),
    };
    return [makeBase('enemy:legacy:boss:0', 'Benchmark Boss', 'Death', stats, hp, false, 0, 0, true, enemyLevel, true)];
  }

  if (kind === 'legacy-realm') {
    const classes = ['Chaos', 'Death', 'Life', 'Nature', 'Sorcery', 'Chaos'];
    return classes.map((klass, idx) => {
      const hp = Math.max(1, Math.round(neutralAvg.health));
      const stats: StatBlock = {
        health: hp,
        attack: Math.round(neutralAvg.attack),
        intelligence: Math.round(neutralAvg.intelligence),
        defense: Math.round(neutralAvg.defense),
        speed: Math.round(neutralAvg.speed),
      };
      return makeBase(`enemy:legacy:realm:${idx}`, `Realm Enemy ${idx + 1} (${klass})`, klass, stats, hp, false, 0, idx);
    });
  }

  // Library/custom waves: all enemy states are created up front; later waves stay unspawned.
  const templates: EnemyRuntime[] = derived.enemyTemplates?.length
    ? derived.enemyTemplates
    : (derived.enemyWaves ?? []).flatMap((w) => w.enemies);
  if (templates.length === 0) return makeDummy();

  return templates.map((er): FighterState => {
    const alive = er.wave === 0;
    return {
      side: 'enemy', uid: er.uid, ref: er, name: er.name, family: er.family, klass: er.klass,
      slot: er.slot, wave: er.wave, spawned: alive,
      stats: cloneStats(er.stats), baseStats: cloneStats(er.baseStats), maxHp: er.maxHp, hp: er.maxHp,
      barrier: 0, dealing: 'enemy', statuses: {}, defending: false, provoking: false,
      traitModels: [...er.traitModels], gemModels: [...er.gemModels],
      artifactTrigger: null, artifactTypeName: null, relicLabel: null,
      dealtPct: { ...er.dealtPct }, takenLessList: [...er.takenLessList], statusTakenLess: { ...er.statusTakenLess },
      extraAttacks: er.extraAttacks, barrierPct: er.barrierPct, spellPotencyPct: er.spellPotencyPct,
      attackAppliesStatuses: [...er.attackAppliesStatuses], classStrength: { ...er.classStrength },
      indirectTakenLess: er.indirectTakenLess, alwaysStrong: er.alwaysStrong, attackIntBlend: er.attackIntBlend,
      spellClassPct: { ...er.spellClassPct }, offClassSpellPct: er.offClassSpellPct, canaChance: er.canaChance,
      alive, isDummy: false, level: er.level ?? enemyLevel, isBoss: !!er.isBoss, startStats: cloneStats(er.stats),
      ...emptyRuntimeExtra(er.rules),
      scopeRules: er.scopeRules ?? null,
      gemCharges: er.gemModels.map((g) => Math.max(1, Math.round(g.maxCharges ?? g.spell?.charges ?? 15))),
      runtimeBindings: [...(er.runtimeBindings ?? [])],
      alwaysStatuses: [...(er.alwaysStatuses ?? [])],
      statusImmunity: [...(er.statusImmunity ?? [])],
      statusResistant: [...(er.statusResistant ?? [])],
      initialMinions: [...(er.initialMinions ?? [])],
      namedFlags: { ...(er.namedFlags ?? {}) },
      artifactTypeContrib: { ...(er.artifactTypeContrib ?? {}) },
      artifactStatContrib: { ...(er.artifactStatContrib ?? {}) },
      artifactStatSlotContrib: { ...(er.artifactStatSlotContrib ?? {}) },
      artifactProficientBonus: { ...(er.artifactProficientBonus ?? {}) },
      artifactStatSlotTotal: er.artifactStatSlotTotal ?? 0,
    };
  });
}

function makeAllyState(ref: FighterRuntime, index: number, level: number): FighterState {
  return {
    side: 'ally', uid: ref.uid ?? `ally:${index}:${ref.creatureId ?? ref.name}`, ref, name: ref.name, family: ref.family, klass: ref.klass,
    slot: ref.slot ?? index, wave: 0, spawned: true,
    stats: cloneStats(ref.stats), baseStats: cloneStats(ref.baseStats), maxHp: ref.maxHp, hp: ref.maxHp, barrier: 0,
    dealing: 'ally', statuses: {}, defending: false, provoking: false,
    gemCharges: ref.gemModels.map((g) => Math.max(1, Math.round(g.maxCharges ?? g.spell?.charges ?? 15))),
    traitModels: ref.traitModels, gemModels: ref.gemModels, artifactTrigger: ref.artifactTrigger,
    artifactTypeName: ref.artifactType?.name ?? null, relicLabel: ref.relicLabel,
    dealtPct: { ...ref.dealtPct }, takenLessList: [...ref.takenLessList], statusTakenLess: { ...ref.statusTakenLess },
    extraAttacks: ref.extraAttacks, barrierPct: ref.barrierPct, spellPotencyPct: ref.spellPotencyPct,
    attackAppliesStatuses: [...ref.attackAppliesStatuses], classStrength: { ...ref.classStrength },
    indirectTakenLess: ref.indirectTakenLess, alwaysStrong: ref.alwaysStrong, attackIntBlend: ref.attackIntBlend,
    spellClassPct: { ...ref.spellClassPct }, offClassSpellPct: ref.offClassSpellPct, canaChance: ref.canaChance,
    alive: true, isDummy: false, level, isBoss: false, startStats: cloneStats(ref.stats),
    rules: ref.rules ? cloneRuleMods(ref.rules) : createRuleMods(),
    scopeRules: ref.scopeRules ?? null,
    runtimeBindings: [...(ref.runtimeBindings ?? [])],
    alwaysStatuses: [...(ref.alwaysStatuses ?? [])],
    statusImmunity: [...(ref.statusImmunity ?? [])],
    statusResistant: [...(ref.statusResistant ?? [])],
    initialMinions: [...(ref.initialMinions ?? [])],
    namedFlags: { ...(ref.namedFlags ?? {}) },
    minions: [],
    artifactTypeContrib: { ...(ref.artifactTypeContrib ?? {}) },
    artifactStatContrib: { ...(ref.artifactStatContrib ?? {}) },
    artifactStatSlotContrib: { ...(ref.artifactStatSlotContrib ?? {}) },
    artifactProficientBonus: { ...(ref.artifactProficientBonus ?? {}) },
    artifactStatSlotTotal: ref.artifactStatSlotTotal ?? 0,
    inBattleDeltas: {}, turnCounters: {}, triggerCounters: {}, resurrectionsUsed: 0, temporaryTraits: [],
    extraTurns: 0, actedThisTurn: false, reflects: [], redirects: [], preventions: [],
    negates: { attack: 0, spell: 0, debuff: 0, status: 0, action: 0, damage: 0, crit: 0, dodge: 0 },
    shields: [],
  };
}

class Battle {
  private derived: DerivedParty;
  private data: AppData;
  private index: DataIndexes;
  private options: SimOptions;
  private resolved: ResolvedScenario;
  private rngMode: RngMode;
  private allies: FighterState[];
  private enemies: FighterState[];
  private turn = 0;
  private breakdown = new Map<string, BreakdownAcc>();
  private damagePerTurn: number[] = [];
  private damageTakenPerTurn: number[] = [];
  private perTurn: PerTurnMetrics[] = [];
  private log: LogEntry[] = [];
  // Structured trace (full mode only; stays null in lightweight mode so no events are allocated).
  private traceEvents: SimTraceEvent[] | null = null;
  private traceCombatants: SimTraceCombatant[] | null = null;
  private traceTruncated = false;
  private traceLimit = SIM_TRACE_MAX_EVENTS;
  private traceSeq = 0;
  private damageTakenTotal = 0;
  private rawDamageTotal = 0;
  private overkillDamageTotal = 0;
  private healingTotal = 0;
  private deaths = 0;
  private hotStreakMult = 1;
  private targetHp: number;
  private firstActor: string | null = null;
  private allyOrder: string[] = [];
  private flameDeaths = 0;
  private rand: () => number;
  private enemyAlwaysBurningRefresh = false;
  private dummyMode: boolean;
  private clearObjective: boolean;
  private wavesTotal = 0;
  private activeWave = 0;
  // ---- Full-engine runtime state ----
  private lightweight = false;
  private counters = { statusApplications: 0, statusTicks: 0, triggersFired: 0, minionsSummoned: 0, resurrections: 0, dodges: 0, crits: 0 };
  private limitNoticeSet = new Set<string>();
  private limitNotices: string[] = [];
  private actionTypeCounts: Record<string, number> = {};
  private statusAppliedCounts: Record<string, number> = {};
  private triggerUsageCounts: Record<string, number> = {};
  private damageKindTotals: Record<DamageKind, number> = { attack: 0, spell: 0, indirect: 0 };
  private eventQueue: TriggerTask[] = [];
  private eventSeq = 0;
  private processingEvents = false;
  private totalHealedAllCreatures = 0;
  private battleSpellsCast: { caster: FighterState; model: SpellModel; gem: GemRuntime | null }[] = [];
  private currentActorForEvents: FighterState | null = null;
  private eventDepth = 0;
  private bindingIndexCache = new WeakMap<FighterState, { len: number; byTrigger: Map<string, IrBindingRuntime[]> }>();
  private activeRedirects = 0;
  private roundOrder: FighterState[] = [];
  private pendingExtraTurnActors: FighterState[] = [];
  private timelineTopPriority: string[] = [];
  private timelineBottomPriority: string[] = [];
  /** Cumulative displayed damage credit per enemy in clear scenarios (capped at its max HP even if healed). */
  private enemyCreditByUid = new Map<string, number>();

  constructor(derived: DerivedParty, data: AppData, index: DataIndexes, rngMode: RngMode, seedKey: string, lightweight = false) {
    this.derived = derived;
    this.data = data;
    this.index = index;
    this.options = derived.options;
    this.resolved = derived.resolvedScenario ?? {
      id: this.options.scenario,
      name: this.options.scenario,
      kind: this.options.scenario === 'dummy' ? 'dummy' : 'fallback-dummy',
      objective: 'dummy',
      allyLevel: this.options.level,
      enemyLevel: this.options.level,
      realmDepth: this.options.realmDepth ?? 1,
      waves: [],
      statsPolicy: null,
      confidence: null,
      warnings: [],
      unmodeled: [],
      tags: [],
    };
    this.rngMode = rngMode;
    this.allies = derived.allies.map((f, i) => makeAllyState(f, i, this.options.level));
    this.enemies = createEnemyStates(derived, data, this.options);
    this.dummyMode = this.resolved.kind === 'dummy'
      || this.resolved.kind === 'fallback-dummy'
      || this.enemies.some((e) => e.isDummy);
    this.clearObjective = !this.dummyMode && this.resolved.objective === 'clear' && this.enemies.length > 0;
    const usesWaves = this.resolved.kind === 'library' || this.resolved.kind === 'custom';
    this.wavesTotal = this.clearObjective ? (usesWaves ? Math.max(1, derived.enemyWaves?.length ?? 0) : 1) : 0;
    this.targetHp = this.enemies.reduce((sum, e) => sum + e.maxHp, 0);
    const scenarioSignature = JSON.stringify([
      this.resolved.id, this.resolved.kind, this.resolved.allyLevel, this.resolved.enemyLevel,
      this.resolved.realmDepth, this.resolved.waves,
    ]);
    this.rand = makeRng(hashSeed(`${seedKey}|${scenarioSignature}`));
    this.lightweight = lightweight || derived.options.lightweight === true;
    this.traceLimit = normalizeTraceLimit(derived.options.traceLimit);
    if (!this.lightweight) {
      this.traceEvents = [];
      this.traceCombatants = this.allFighterStates().map((f): SimTraceCombatant => ({
        uid: f.uid,
        side: f.side,
        slot: f.slot,
        ...(f.side === 'enemy' ? { wave: f.wave } : {}),
        name: f.name,
        klass: f.klass,
        creatureId: f.ref?.creatureId ?? null,
        level: f.level ?? null,
        maxHp: f.maxHp,
        startHp: f.hp,
        isBoss: !!f.isBoss,
        isProxy: !!(f.ref && (f.ref as EnemyRuntime).isProxy === true),
        isDummy: !!f.isDummy,
      }));
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Full-engine helpers: status/rules/conditions/targeting                  */
  /* ---------------------------------------------------------------------- */

  private isPlayerSide(side: 'ally' | 'enemy'): boolean { return side === 'ally'; }

  /** Side-scoped rule set for one side (enemy waves carry their own wave-scoped set). */
  private scopeSetForSide(side: 'ally' | 'enemy', ref?: FighterState | null): ScopeRuleSet | null {
    if (side === 'ally') return this.allies[0]?.scopeRules ?? null;
    if (ref && ref.side === 'enemy' && ref.scopeRules) return ref.scopeRules;
    for (const e of this.enemies) if (e.scopeRules && e.alive && e.spawned) return e.scopeRules;
    for (const e of this.enemies) if (e.scopeRules) return e.scopeRules;
    return null;
  }

  private opponentRefFor(f: FighterState, vs?: FighterState | null): FighterState | null {
    const opp = this.opposingSide(f.side);
    if (vs && vs.side === opp) return vs;
    if (opp === 'ally') return this.allies.find((a) => a.alive) ?? this.allies[0] ?? null;
    return this.enemies.find((e) => e.alive && e.spawned) ?? this.enemies[0] ?? null;
  }

  /** Scoped static bags affecting `f`: own side's allies/all rules + opposing side's enemies/all rules. */
  private scopedBagsFor(f: FighterState | null, vs?: FighterState | null): RuleMods[] {
    if (!f) return [];
    const ownSet = f.scopeRules ?? this.scopeSetForSide(f.side, f);
    const oppRef = this.opponentRefFor(f, vs);
    const oppSet = oppRef?.scopeRules ?? this.scopeSetForSide(this.opposingSide(f.side), oppRef);
    const bags: RuleMods[] = [];
    if (ownSet) { bags.push(ownSet.allies); bags.push(ownSet.allCreatures); }
    if (oppSet) { bags.push(oppSet.enemies); bags.push(oppSet.allCreatures); }
    return bags;
  }

  private scopedProduct(f: FighterState | null, pick: (bag: RuleMods) => number | undefined, vs?: FighterState | null): number {
    let m = 1;
    for (const bag of this.scopedBagsFor(f, vs)) {
      const v = pick(bag);
      if (typeof v === 'number' && Number.isFinite(v)) m *= v;
    }
    return m;
  }

  private scopedSum(f: FighterState | null, pick: (bag: RuleMods) => number | undefined, vs?: FighterState | null): number {
    let s = 0;
    for (const bag of this.scopedBagsFor(f, vs)) {
      const v = pick(bag);
      if (typeof v === 'number' && Number.isFinite(v)) s += v;
    }
    return s;
  }

  private scopedStatusActivation(f: FighterState, status: StatusId, vs?: FighterState | null): StatusActivationMods {
    return statusActivationModsFromRules([f.rules, ...this.scopedBagsFor(f, vs)], status);
  }

  private extraAttackChanceFor(f: FighterState): number {
    return clamp01((f.rules.extraAttackChance ?? 0) + this.scopedSum(f, (b) => b.extraAttackChance));
  }

  private extraCastChanceFor(f: FighterState): number {
    return clamp01((f.rules.extraCastChance ?? 0) + this.scopedSum(f, (b) => b.extraCastChance));
  }

  private extraActionChanceFor(f: FighterState): number {
    return clamp01((f.rules.extraActionChance ?? 0) + this.scopedSum(f, (b) => b.extraActionChance));
  }

  private actionChanceMultFor(f: FighterState, triggerCategories?: string[]): number {
    let m = Math.max(0, f.rules.actionChanceMult ?? 1);
    for (const bag of this.scopedBagsFor(f)) m *= Math.max(0, bag.actionChanceMult ?? 1);
    if (triggerCategories && triggerCategories.length > 0) {
      const applyMap = (map: Record<string, number> | undefined) => {
        if (!map) return;
        for (const cat of triggerCategories) {
          const v = map[cat];
          if (typeof v === 'number' && Number.isFinite(v)) m *= Math.max(0, v);
        }
      };
      applyMap(f.rules.actionChanceMultByTrigger);
      for (const bag of this.scopedBagsFor(f)) applyMap(bag.actionChanceMultByTrigger);
    }
    return m;
  }

  private triggerExtraActivationsFor(f: FighterState, triggerCategories?: string[]): number {
    let total = Math.max(0, (f.rules.triggerExtraActivations ?? 0) + this.scopedSum(f, (b) => b.triggerExtraActivations));
    if (triggerCategories && triggerCategories.length > 0) {
      const sumMap = (map: Record<string, number> | undefined) => {
        if (!map) return 0;
        let s = 0;
        for (const cat of triggerCategories) {
          const v = map[cat];
          if (typeof v === 'number' && Number.isFinite(v)) s += v;
        }
        return s;
      };
      total += sumMap(f.rules.triggerExtraActivationsByTrigger);
      for (const bag of this.scopedBagsFor(f)) total += sumMap(bag.triggerExtraActivationsByTrigger);
    }
    return Math.max(0, total);
  }

  /** High-confidence trigger categories used to gate actionChance rules named by their effect text. */
  private triggerCategoriesFor(trigger: TriggerId, binding?: IrBindingRuntime | null): string[] {
    const cats = new Set<string>();
    const add = (...xs: string[]) => { for (const x of xs) cats.add(x); };
    switch (trigger) {
      case 'after_attack': case 'after_attack_damage': case 'before_attack':
        add('attack'); break;
      case 'after_attacked':
        add('attacked'); break;
      case 'after_cast': case 'after_spell_cast': case 'after_manual_cast': case 'before_cast':
        add('cast'); break;
      case 'after_defend': case 'before_defend':
        add('defend'); break;
      case 'after_provoke': case 'before_provoke':
        add('provoke'); break;
      case 'after_critical': case 'after_crit_received':
        add('critical', 'crit'); break;
      case 'after_dodged': case 'after_enemy_dodge':
        add('dodge'); break;
      case 'turn_start':
        add('turn_start'); break;
      case 'turn_end':
        add('turn_end'); break;
      case 'after_heal': case 'after_healed': case 'after_ally_healed':
        add('heal'); break;
      case 'after_death': case 'after_ally_death':
        add('death'); break;
      case 'after_resurrect':
        add('resurrect'); break;
      case 'after_buff_gained':
        add('buff'); break;
      case 'after_status_applied':
        add('status', 'debuff'); break;
      case 'after_minion_gained': case 'after_minion_lost':
        add('minion'); break;
      case 'after_timeline_move':
        add('timeline'); break;
      case 'after_stat_gain': case 'after_stat_loss': case 'after_stat_change':
        add('stat'); break;
      default:
        break;
    }
    if (binding?.sourceKind === 'trait') add('innate', 'trait');
    return [...cats];
  }

  private gemPotencyPropertyMult(caster: FighterState | null, gem: GemRuntime | null | undefined): number {
    if (!gem) return 1;
    let bonus = gem.gemPotencyBonus ?? 0;
    if (gem.props.some((p) => p.propKey === 'CASCADING')) {
      const max = Math.max(1, gem.maxCharges ?? gem.spell?.charges ?? 15);
      const cur = caster ? caster.gemCharges[gem.gemIndex] : undefined;
      const current = typeof cur === 'number' && Number.isFinite(cur) ? cur : max;
      const missing = Math.max(0, max - current);
      bonus += SIM_CONSTANTS.gemCascadingPctPerMissingCharge * missing;
    }
    return Math.max(0, 1 + bonus);
  }

  private gemPropDamagePct(gem: GemRuntime | null | undefined): number {
    if (!gem) return 0;
    let pct = 0;
    for (const p of gem.props) pct += p.damagePct ?? 0;
    return pct;
  }

  private gemPropPenPct(gem: GemRuntime | null | undefined): number {
    if (!gem) return 0;
    let pct = 0;
    for (const p of gem.props) pct += p.defensePenPct ?? 0;
    return pct;
  }

  /** Chance (0..1) a status persists when it would be removed/consumed, from rules + side bags. */
  private statusPersistChance(target: FighterState, status: StatusId, source?: FighterState | null): number {
    const bags = [target.rules, ...this.scopedBagsFor(target, source ?? null)];
    let miss = 1;
    for (const bag of bags) {
      const p = bag.statusPersistByStatus?.[status] ?? 0;
      if (p > 0) miss *= 1 - clamp01(p);
      if (STATUS_REGISTRY[status]?.beneficial) {
        const all = bag.custom?.['lc:status-persist-all-buffs'] ?? 0;
        if (all > 0) miss *= 1 - clamp01(all);
      }
    }
    return 1 - miss;
  }

  /** Decide whether a persist-on-consume roll keeps the status. */
  private rollStatusPersist(ownerSide: 'ally' | 'enemy', chance: number): boolean {
    if (chance <= 0) return false;
    if (chance >= 1) return true;
    if (this.rngMode === 'expected') return chance >= 0.5;
    return this.procChance(ownerSide, chance) >= 1;
  }

  private customScopedSum(f: FighterState, key: string, vs?: FighterState | null): number {
    let sum = f.rules.custom?.[key] ?? 0;
    for (const bag of this.scopedBagsFor(f, vs)) sum += bag.custom?.[key] ?? 0;
    return sum;
  }

  private statusExtraActivationsFor(f: FighterState, status: StatusId, vs?: FighterState | null): number {
    let sum = f.rules.statusExtraActivationsByStatus?.[status] ?? 0;
    for (const bag of this.scopedBagsFor(f, vs)) sum += bag.statusExtraActivationsByStatus?.[status] ?? 0;
    return Math.max(0, sum);
  }

  /** Inverted potency offset advance: Late Confessions keep chance + Lucid Dreams 50% slower depletion. */
  private advanceInvertedOffset(source: FighterState, st: StatusState, amount: number): void {
    if (!(amount > 0)) return;
    const keepChance = this.statusPersistChance(source, 'inverted', null);
    if (keepChance > 0 && this.rollStatusPersist(source.side, keepChance)) return;
    const lossReduction = clamp01(this.customScopedSum(source, 'lc:inverted-loss-mult', null));
    st.invertedOffset = (st.invertedOffset ?? 0) + amount * (1 - lossReduction);
    if (Number.isFinite(st.potency) && st.invertedOffset >= st.potency) {
      this.removeStatus(source, 'inverted', 'expire', { actor: source });
    }
  }

  private hasStatus(f: FighterState | null | undefined, id: StatusId): boolean {
    if (!f) return false;
    const st = f.statuses[id];
    return !!st && st.turns > 0;
  }

  private statusResistant(f: FighterState, id: StatusId): boolean {
    const st = f.statuses[id];
    if (st?.resistant) return true;
    if (f.statusResistant.includes(id)) return true;
    if (f.rules.statusResistant.includes(id)) return true;
    return false;
  }

  private statusImmune(f: FighterState, id: StatusId, inflictor?: FighterState | null): boolean {
    if (inflictor && (inflictor.rules.custom[`ignore-status-immunity:${id}`] || inflictor.rules.custom['ignore-status-immunity:all'])) return false;
    if (f.statusImmunity.includes(id) || f.rules.statusImmunity.includes(id)) return true;
    const kind = STATUS_REGISTRY[id].kind;
    if (f.rules.flags.immuneToDebuffs && kind === 'debuff') return true;
    if (f.rules.flags.immuneToBuffs && kind === 'buff') return true;
    for (const bag of this.scopedBagsFor(f)) {
      if (bag.statusImmunity.includes(id)) return true;
      if (bag.flags.immuneToDebuffs && kind === 'debuff') return true;
      if (bag.flags.immuneToBuffs && kind === 'buff') return true;
    }
    if (f.immuneStatusAll && kind === 'debuff') return true;
    const def = STATUS_REGISTRY[id];
    if (def.kind === 'debuff' && this.hasStatus(f, 'immune')) return true;
    if (id === 'burning' && this.anyTraitOn(f.side, (m) => !!m.burningImmuneAllies)) return true;
    // ally-wide status immunity rules (e.g., 'allies are immune to X')
    for (const ally of this.aliveOnSide(f.side)) {
      if (ally !== f && ally.rules.statusImmunity.includes(id) && ally.rules.flags.statusImmunityTeamWide) return true;
    }
    return false;
  }

  private noteLimit(message: string): void {
    if (this.limitNoticeSet.has(message)) return;
    this.limitNoticeSet.add(message);
    this.limitNotices.push(message);
    if (!this.lightweight) {
      this.addLog(this.turn, 'System', message, { side: 'system' });
      if (this.traceEvents) this.traceEvent('other', 'System', { action: message, note: 'limit' });
    }
  }

  private resetTurnCounters(f: FighterState): void {
    f.turnCounters = {};
    const keep: Record<string, number> = {};
    for (const [k, v] of Object.entries(f.triggerCounters)) if (k.startsWith('battle:')) keep[k] = v;
    f.triggerCounters = keep;
    f.actedThisTurn = false;
  }

  /** Custom per-turn cap named by a trait/perk (e.g. "can only heal 1 time per turn"). */
  private customActionCap(owner: FighterState, category: string): number | null {
    const key = category === 'healing_received' ? 'lc:cap-healing-received-per-turn'
      : category === 'stats_gained' ? 'lc:cap-stat-gains-per-turn'
        : category === 'damage_taken' ? 'lc:cap-damage-taken-per-turn'
          : category === 'buffs_gained' ? 'lc:cap-buffs-per-turn'
            : null;
    if (!key) return null;
    const raw = this.customScopedSum(owner, key, null);
    if (!(raw > 0)) return null;
    return Math.max(0, Math.floor(raw));
  }

  private claimActionCounter(owner: FighterState, category: string, amount = 1): boolean {
    let limit = SIM_CONSTANTS.actionCategoryLimitPerTurn + (owner.rules.actionLimitBonus ?? 0);
    const customCap = this.customActionCap(owner, category);
    if (customCap != null) limit = Math.min(limit, customCap);
    const cur = owner.turnCounters[category] ?? 0;
    if (cur >= limit) {
      this.noteLimit(`${owner.name} reached the action limit for ${category} (${limit}/turn)`);
      return false;
    }
    owner.turnCounters[category] = cur + Math.min(amount, limit - cur);
    return true;
  }

  private canFireTrigger(owner: FighterState, trigger: TriggerId): boolean {
    const def = TRIGGER_REGISTRY[trigger];
    if (!def) return true;
    const bonus = owner.rules.actionLimitBonus ?? 0;
    const perTurn = def.perTurnCap;
    if (perTurn != null) {
      const key = `turn:${trigger}`;
      const cur = owner.triggerCounters[key] ?? 0;
      if (cur >= perTurn + bonus) {
        this.noteLimit(`${owner.name} reached the ${def.label} trigger limit (${perTurn}/turn)`);
        return false;
      }
    }
    if (def.perBattleCap != null) {
      const key = `battle:${trigger}`;
      const cur = owner.triggerCounters[key] ?? 0;
      if (cur >= def.perBattleCap + bonus) {
        this.noteLimit(`${owner.name} reached the ${def.label} battle limit (${def.perBattleCap})`);
        return false;
      }
    }
    if (['action', 'damage', 'status', 'stat', 'minion', 'timeline', 'resource'].includes(def.category)) {
      const key = `cat:${def.category}`;
      const limit = SIM_CONSTANTS.actionCategoryLimitPerTurn + bonus;
      const cur = owner.triggerCounters[key] ?? 0;
      if (cur >= limit) {
        this.noteLimit(`${owner.name} reached the ${def.category} trigger category limit (${limit}/turn)`);
        return false;
      }
    }
    return true;
  }

  private consumeTriggerCap(owner: FighterState, trigger: TriggerId): void {
    const def = TRIGGER_REGISTRY[trigger];
    if (!def) return;
    const bump = (key: string) => { owner.triggerCounters[key] = (owner.triggerCounters[key] ?? 0) + 1; };
    if (def.perTurnCap != null) bump(`turn:${trigger}`);
    if (def.perBattleCap != null) bump(`battle:${trigger}`);
    if (['action', 'damage', 'status', 'stat', 'minion', 'timeline', 'resource'].includes(def.category)) bump(`cat:${def.category}`);
  }

  private conditionMentionsTriggerSubject(c: EffectCondition): boolean {
    switch (c.type) {
      case 'hasStatus':
      case 'lacksStatus':
      case 'statusCount':
      case 'hpPct':
      case 'isDefending':
      case 'isProvoking':
      case 'actionState':
      case 'isRace':
      case 'isClass':
        return c.source === 'triggerSubject' || c.source === 'target';
      case 'hpCompare':
      case 'statCompare':
        return c.left.who === 'triggerSubject' || c.left.who === 'target' || c.right.who === 'triggerSubject' || c.right.who === 'target';
      case 'casterStatCompare':
        return c.against === 'triggerSubject' || c.against === 'target' || c.against === 'attacker' || c.against === 'defender';
      default:
        return false;
    }
  }

  private shouldDeliverBinding(owner: FighterState, binding: IrBindingRuntime, ev: TriggerEvent): boolean {
    const trigger = ev.trigger;
    const subject = ev.subject ?? null;
    const actor = ev.actor ?? null;
    if (binding.gemIndex != null
      && (trigger === 'after_cast' || trigger === 'after_spell_cast' || trigger === 'after_manual_cast')) {
      // A gem-property cast trigger (e.g. Chance to Cast Twice) belongs to that socketed gem's spell only.
      if (!ev.gem || ev.gem.gemIndex !== binding.gemIndex) return false;
    }
    if (trigger === 'after_dodged') {
      if (!subject) return false;
      return owner === subject || (binding.teamWide && owner.side === subject.side);
    }
    if (trigger === 'after_enemy_dodge') {
      const attackerSide = actor?.side ?? (subject ? this.opposingSide(subject.side) : null);
      return attackerSide != null && owner.side === attackerSide;
    }
    if (trigger === 'after_death') {
      if (!subject) return false;
      return owner === subject || (binding.teamWide && owner.side === subject.side);
    }
    if (trigger === 'after_ally_death') {
      if (!subject) return false;
      return owner.side === subject.side;
    }
    if (trigger === 'after_ally_healed') {
      if (!subject) return false;
      return owner.side === subject.side;
    }
    if (trigger === 'after_heal') {
      if (!actor) return false;
      return owner === actor || (binding.teamWide && owner.side === actor.side);
    }
    if (trigger === 'after_healed') {
      if (!subject) return false;
      return owner === subject || (binding.teamWide && owner.side === subject.side);
    }
    if (trigger === 'turn_start' || trigger === 'turn_end') {
      if (subject && owner === subject) return true;
      if (subject && binding.teamWide && owner.side === subject.side) return true;
      if (subject && (binding.clause.target?.kind === 'triggerSubject'
        || binding.clause.conditions.some((c) => this.conditionMentionsTriggerSubject(c))
        || /(?:each|every)\s+(?:other\s+)?(?:enemy|ally|creature)(?:'s|s')?\s+turn|enemy'?s turn/i.test(binding.clause.text))) return true;
      return false;
    }
    if (SINGLE_SUBJECT_TRIGGERS.has(trigger)) {
      if (!subject) return owner === actor;
      return owner === subject || (binding.teamWide && owner.side === subject.side);
    }
    // Generic events (status/stat/minion/buff) can be observed by both source and recipient.
    if (subject && owner === subject) return true;
    if (actor && owner === actor) return true;
    if (binding.teamWide) {
      const side = subject?.side ?? actor?.side;
      if (side && owner.side === side) return true;
    }
    if (!subject && !actor) return true;
    return false;
  }

  private emitEvent(trigger: TriggerId | string, data: Omit<TriggerEvent, 'trigger' | 'sequence'> = {}): void {
    const id = cachedTriggerId(trigger) ?? (trigger as TriggerId);
    const actor = data.actor ?? null;
    const illusionRepeats = actor && actor.alive && ILLUSION_REPEAT_TRIGGERS.has(id)
      && actor.minions.some((m) => m.key === 'illusion' && m.stacks > 0);
    const repeat = illusionRepeats ? 3 : 1;
    for (let i = 0; i < repeat; i += 1) {
      const ev: TriggerEvent = { trigger: id, ...data, sequence: ++this.eventSeq };
      this.dispatchEvent(ev);
    }
  }

  private bindingsForTrigger(owner: FighterState, trigger: string): IrBindingRuntime[] {
    let idx = this.bindingIndexCache.get(owner);
    if (!idx || idx.len !== owner.runtimeBindings.length) {
      const byTrigger = new Map<string, IrBindingRuntime[]>();
      for (const b of owner.runtimeBindings) {
        const t = cachedTriggerId(b.clause.trigger) ?? b.clause.trigger;
        if (!t) continue;
        let list = byTrigger.get(t);
        if (!list) { list = []; byTrigger.set(t, list); }
        list.push(b);
      }
      idx = { len: owner.runtimeBindings.length, byTrigger };
      this.bindingIndexCache.set(owner, idx);
    }
    return idx.byTrigger.get(trigger) ?? EMPTY_BINDINGS;
  }

  private dispatchEvent(ev: TriggerEvent): void {
    const seenKeys = new Set<string>();
    const deadIrrelevant = ev.trigger !== 'after_death' && ev.trigger !== 'after_ally_death' && ev.trigger !== 'after_resurrect';
    for (let sideListIdx = 0; sideListIdx < 2; sideListIdx += 1) {
      const owners = sideListIdx === 0 ? this.allies : this.enemies;
      for (const owner of owners) {
        if (!owner.alive && deadIrrelevant) continue;
        const candidates = this.bindingsForTrigger(owner, ev.trigger);
        for (const binding of candidates) {
          if (!this.shouldDeliverBinding(owner, binding, ev)) continue;
          const dedupe = binding.teamWide
            ? `T|${owner.side}|${binding.sourceId}|${binding.clause.id}|${ev.sequence}|${binding.gemIndex ?? ''}`
            : `N|${owner.uid}|${binding.sourceId}|${binding.clause.id}|${ev.sequence}|${binding.gemIndex ?? ''}`;
          if (seenKeys.has(dedupe)) continue;
          seenKeys.add(dedupe);
          if (!this.canFireTrigger(owner, ev.trigger)) continue;
          const def = TRIGGER_REGISTRY[ev.trigger];
          this.eventQueue.push({
            priority: def?.priority ?? 500,
            sequence: ++this.eventSeq,
            event: ev,
            binding,
            owner,
          });
        }
      }
    }
    if (this.eventQueue.length > 0 && !this.processingEvents) this.flushEvents();
  }

  private flushEvents(): void {
    if (this.processingEvents) return;
    this.processingEvents = true;
    try {
      let processed = 0;
      while (this.eventQueue.length > 0) {
        if (processed >= 600 || this.eventDepth > 80) {
          this.noteLimit('Trigger recursion guard reached; remaining triggers skipped');
          this.eventQueue = [];
          break;
        }
        // Highest priority first; FIFO by sequence for ties.
        let bestIdx = 0;
        for (let i = 1; i < this.eventQueue.length; i += 1) {
          const a = this.eventQueue[i]!;
          const b = this.eventQueue[bestIdx]!;
          if (a.priority > b.priority || (a.priority === b.priority && a.sequence < b.sequence)) bestIdx = i;
        }
        const task = this.eventQueue.splice(bestIdx, 1)[0]!;
        processed += 1;
        this.eventDepth += 1;
        try {
          this.executeIRBinding(task.owner, task.binding, task.event);
        } finally {
          this.eventDepth -= 1;
        }
      }
    } finally {
      this.processingEvents = false;
    }
  }

  /** Execute battle-start / passive runtime IR bindings for a fighter. */
  private runStartBindings(f: FighterState, trigger: 'battle_start' | 'wave_start' | 'after_start_of_battle_effects', seen?: Set<string>): void {
    if (!f.alive) return;
    const ev: TriggerEvent = { trigger, actor: f, subject: f, sequence: ++this.eventSeq };
    const localSeen = seen ?? this.startBindingSeen;
    for (const binding of f.runtimeBindings) {
      const bt = cachedTriggerId(binding.clause.trigger) ?? binding.clause.trigger;
      if (bt !== trigger && !(trigger === 'battle_start' && bt === 'passive')) continue;
      const key = binding.teamWide
        ? `${trigger}|${f.side}|${binding.sourceId}|${binding.clause.id}|${binding.gemIndex ?? ''}`
        : `${trigger}|${f.uid}|${binding.sourceId}|${binding.clause.id}|${binding.gemIndex ?? ''}`;
      if (localSeen.has(key)) continue;
      localSeen.add(key);
      if (!this.canFireTrigger(f, bt === 'passive' ? 'battle_start' : bt)) continue;
      this.executeIRBinding(f, binding, ev);
    }
  }

  private startBindingSeen = new Set<string>();

  private resolveWho(who: EffectSide | StatRefWho | ValueSource | undefined, ctx: ExecCtx): FighterState | null {
    const owner = ctx.owner ?? ctx.actor;
    switch (who) {
      case 'actor':
        return ctx.actor ?? ctx.owner ?? null;
      case 'self':
      case 'sourceOwner':
        return owner;
      case 'target':
        return ctx.target ?? null;
      case 'attacker':
        return ctx.event?.actor ?? ctx.actor ?? null;
      case 'defender':
        return ctx.event?.subject ?? ctx.target ?? null;
      case 'triggerSubject':
        return ctx.event?.subject ?? ctx.target ?? null;
      case 'afflictor':
        return ctx.event?.actor ?? owner;
      case 'ally':
        return this.aliveOnSide(owner?.side ?? 'ally').find((x) => x !== owner) ?? owner ?? null;
      case 'enemy':
        return this.aliveOnSide(this.opposingSide(owner?.side ?? 'ally'))[0] ?? null;
      case 'highestAlly':
      case 'lowestAlly': {
        const list = this.aliveOnSide(owner?.side ?? 'ally');
        if (list.length === 0) return null;
        const sorted = [...list].sort((a, b) => this.statOf(a, 'highest') - this.statOf(b, 'highest'));
        return who === 'highestAlly' ? sorted[sorted.length - 1]! : sorted[0]!;
      }
      case 'highestEnemy':
      case 'lowestEnemy': {
        const list = this.aliveOnSide(this.opposingSide(owner?.side ?? 'ally'));
        if (list.length === 0) return null;
        const sorted = [...list].sort((a, b) => this.statOf(a, 'highest') - this.statOf(b, 'highest'));
        return who === 'highestEnemy' ? sorted[sorted.length - 1]! : sorted[0]!;
      }
      default:
        return ctx.target ?? owner ?? null;
    }
  }

  private statRefValue(ref: StatRef, ctx: ExecCtx): number {
    const who = this.resolveWho(ref.who, ctx);
    if (!who) return 0;
    return this.statOf(who, ref.stat);
  }

  private statOf(f: FighterState, stat: StatRef['stat'] | StatKey | 'highest' | 'lowest' | 'highestStat' | 'lowestStat' | 'highestOtherStat'): number {
    if (stat === 'currentHp') return f.hp;
    if (stat === 'maxHp') return f.maxHp;
    if (stat === 'missingHp') return Math.max(0, f.maxHp - f.hp);
    if (stat === 'highest' || stat === 'highestStat') return Math.max(f.stats.health, f.stats.attack, f.stats.intelligence, f.stats.defense, f.stats.speed);
    if (stat === 'lowest' || stat === 'lowestStat') return Math.min(f.stats.health, f.stats.attack, f.stats.intelligence, f.stats.defense, f.stats.speed);
    if (stat === 'highestOtherStat') return Math.max(f.stats.attack, f.stats.intelligence, f.stats.defense, f.stats.speed);
    return f.stats[stat] ?? 0;
  }

  private evalCondition(cond: EffectCondition, ctx: ExecCtx): boolean {
    const owner = ctx.owner ?? ctx.actor;
    const target = ctx.target ?? ctx.primaryTarget ?? null;
    const aliveAlliesOf = (f: FighterState | null): FighterState[] => (f ? this.allOnSide(f.side) : []);
    const livingAlliesOf = (f: FighterState | null): FighterState[] => (f ? this.aliveOnSide(f.side) : []);
    const livingEnemiesOf = (f: FighterState | null): FighterState[] => (f ? this.aliveOnSide(this.opposingSide(f.side)) : []);
    const check = (v: number, op: import('./ir').ComparisonOp, rhs: number): boolean => compareValues(v, op, rhs);
    switch (cond.type) {
      case 'hasStatus': {
        const who = this.resolveWho(cond.source ?? 'self', ctx);
        if (!who) return false;
        const id = normalizeStatusId(cond.status);
        if (!id) return false;
        const st = who.statuses[id];
        let ok = this.hasStatus(who, id);
        if (ok && cond.minTurns != null) ok = !Number.isFinite(st!.turns) || st!.turns >= cond.minTurns;
        if (ok && cond.minPotency != null) ok = st!.potency >= cond.minPotency;
        return cond.negate ? !ok : ok;
      }
      case 'lacksStatus': {
        const who = this.resolveWho(cond.source ?? 'self', ctx);
        const id = normalizeStatusId(cond.status);
        return who && id ? !this.hasStatus(who, id) : false;
      }
      case 'targetHasStatus':
      case 'targetBurning':
      case 'targetBleeding':
      case 'targetPoisoned':
      case 'targetWeak':
      case 'targetVulnerable':
      case 'targetBerserk':
      case 'targetCursed':
      case 'targetBlinded':
      case 'targetSilenced':
      case 'targetFrozen':
      case 'targetSleeping':
      case 'targetSnared':
      case 'targetConfused':
      case 'targetFeared': {
        const map: Record<string, StatusId> = {
          targetBurning: 'burning', targetBleeding: 'bleeding', targetPoisoned: 'poisoned', targetWeak: 'weak',
          targetVulnerable: 'vulnerable', targetBerserk: 'berserk', targetCursed: 'cursed', targetBlinded: 'blind',
          targetSilenced: 'silenced', targetFrozen: 'frozen', targetSleeping: 'sleeping', targetSnared: 'snared',
          targetConfused: 'confused', targetFeared: 'feared',
        };
        const id = cond.type === 'targetHasStatus' ? normalizeStatusId(cond.status) : map[cond.type]!;
        if (!id || !target) return false;
        let ok = this.hasStatus(target, id);
        if (ok && 'minTurns' in cond && cond.minTurns != null) {
          const st = target.statuses[id];
          ok = !st || !Number.isFinite(st.turns) || st.turns >= cond.minTurns;
        }
        return cond.negate ? !ok : ok;
      }
      case 'statusCount': {
        const who = this.resolveWho(cond.source ?? 'self', ctx);
        if (!who) return false;
        let count = 0;
        for (const id of STATUS_IDS) {
          if (!this.hasStatus(who, id)) continue;
          if (cond.status && normalizeStatusId(cond.status) !== id) continue;
          if (cond.kind && STATUS_REGISTRY[id].kind !== cond.kind) continue;
          count += 1;
        }
        return check(count, cond.op, cond.value);
      }
      case 'hpPct': {
        const who = this.resolveWho(cond.source, ctx);
        if (!who || who.maxHp <= 0) return false;
        const val = cond.value > 1 ? cond.value / 100 : cond.value;
        return check(who.hp / who.maxHp, cond.op, val);
      }
      case 'hpCompare': {
        const left = this.statRefValue(cond.left, ctx);
        const right = this.statRefValue(cond.right, ctx) * (cond.ratio ?? 1);
        return check(left, cond.op, right);
      }
      case 'statCompare': {
        const left = this.statRefValue(cond.left, ctx);
        const right = this.statRefValue(cond.right, ctx) * (cond.ratio ?? 1);
        return check(left, cond.op, right);
      }
      case 'casterStatCompare': {
        const caster = owner ?? ctx.actor;
        if (!caster) return false;
        const a = this.statOf(caster, cond.stat);
        const who = cond.against === 'average' ? null : this.resolveWho(cond.againstWho ?? (cond.against as StatRefWho | EffectSide | undefined) ?? 'target', ctx);
        let b: number;
        if (cond.against === 'average') {
          const all = this.allFighterStates().filter((f) => f.alive);
          b = all.length ? all.reduce((s, f) => s + this.statOf(f, cond.compareTo ?? 'highest'), 0) / all.length : 0;
        } else if (who) {
          b = this.statOf(who, cond.compareTo ?? cond.stat);
        } else {
          b = 0;
        }
        let ok = check(a, cond.op, b * (cond.multiplier ?? 1));
        if (cond.negate) ok = !ok;
        return ok;
      }
      case 'allRace':
      case 'allClass': {
        const side = cond.type === 'allRace' ? null : null;
        const group = cond.group ?? 'allies';
        void side;
        const base = owner ?? ctx.actor;
        if (!base) return false;
        let list: FighterState[];
        if (group === 'allies') list = livingAlliesOf(base);
        else if (group === 'enemies') list = livingEnemiesOf(base);
        else list = [...livingAlliesOf(base), ...livingEnemiesOf(base)];
        if (list.length === 0) return false;
        if (cond.type === 'allRace') return list.every((f) => f.family.toLowerCase() === cond.race.trim().toLowerCase());
        return list.every((f) => f.klass.toLowerCase() === cond.klass.trim().toLowerCase());
      }
      case 'isRace':
      case 'isClass': {
        const who = this.resolveWho(cond.source ?? 'self', ctx);
        if (!who) return false;
        const expected = cond.type === 'isRace' ? cond.race : cond.klass;
        const actual = cond.type === 'isRace' ? who.family : who.klass;
        const ok = actual.toLowerCase() === expected.trim().toLowerCase();
        return cond.negate ? !ok : ok;
      }
      case 'teamComposition': {
        const base = owner ?? ctx.actor;
        if (!base) return false;
        const group = cond.group;
        const list = group === 'allies' ? livingAlliesOf(base) : group === 'enemies' ? livingEnemiesOf(base) : [...livingAlliesOf(base), ...livingEnemiesOf(base)];
        let matching = 0;
        for (const f of list) {
          if (cond.race && f.family.toLowerCase() !== cond.race.toLowerCase()) continue;
          if (cond.klass && f.klass.toLowerCase() !== cond.klass.toLowerCase()) continue;
          if (cond.family && f.family.toLowerCase() !== cond.family.toLowerCase()) continue;
          matching += 1;
        }
        let ok: boolean;
        if (cond.minCount != null) ok = matching >= cond.minCount;
        else if (cond.maxCount != null) ok = matching <= cond.maxCount;
        else if (cond.all) ok = list.length > 0 && matching === list.length;
        else ok = matching > 0;
        return cond.negate ? !ok : ok;
      }
      case 'isDefending': {
        const who = this.resolveWho(cond.source ?? 'self', ctx);
        const ok = !!who?.defending;
        return cond.negate ? !ok : ok;
      }
      case 'isProvoking': {
        const who = this.resolveWho(cond.source ?? 'self', ctx);
        const ok = !!who?.provoking;
        return cond.negate ? !ok : ok;
      }
      case 'actionState': {
        const who = this.resolveWho(cond.source ?? 'self', ctx) ?? owner;
        if (!who) return false;
        let ok = false;
        switch (cond.state) {
          case 'defending': ok = who.defending; break;
          case 'provoking': ok = who.provoking; break;
          case 'alive': ok = who.alive; break;
          case 'dead': ok = !who.alive; break;
          case 'hasActed': ok = who.actedThisTurn; break;
          case 'hasNotActed': ok = !who.actedThisTurn; break;
          case 'hitThisTurn': ok = !!who.lastActionHit; break;
          case 'critThisTurn': ok = !!who.lastActionCrit; break;
          case 'dodgedThisTurn': ok = !!who.lastActionDodged; break;
          case 'killedThisTurn': ok = !!who.lastActionKilled; break;
          case 'damagedThisTurn': ok = !!who.lastActionDamaged; break;
          case 'healedThisTurn': ok = !!who.lastActionHealed; break;
          case 'movedThisTurn': ok = !!who.lastActionMoved; break;
          case 'isMinion': ok = false; break;
          case 'isBoss': ok = who.isBoss; break;
          case 'isFrozen': ok = this.hasStatus(who, 'frozen'); break;
          case 'isSilenced': ok = this.hasStatus(who, 'silenced'); break;
          case 'isScorned': ok = this.hasStatus(who, 'scorned'); break;
          case 'isConfused': ok = this.hasStatus(who, 'confused'); break;
          case 'isSleeping': ok = this.hasStatus(who, 'sleeping'); break;
          case 'isInvisible': ok = this.hasStatus(who, 'invisible'); break;
        }
        return cond.negate ? !ok : ok;
      }
      case 'rankAtLeast': {
        const rank = ctx.sourceIR?.rank ?? ctx.sourceIR?.tier ?? 1;
        const ok = rank >= cond.value;
        return cond.negate ? !ok : ok;
      }
      case 'rankCompare': {
        const rank = ctx.sourceIR?.rank ?? ctx.sourceIR?.tier ?? 1;
        return check(rank, cond.op, cond.value);
      }
      case 'stackCount': {
        let value = 0;
        if (cond.minionId) {
          const m = (owner ?? ctx.actor)?.minions.find((x) => x.id === cond.minionId || x.key === cond.minionId);
          value = m?.stacks ?? 0;
        } else if (cond.traitId) {
          value = (owner ?? ctx.actor)?.traitModels.filter((t) => t.traitId === cond.traitId).length ?? 0;
        } else if (cond.target === 'minion') {
          value = (owner ?? ctx.actor)?.minions.reduce((s, m) => s + m.stacks, 0) ?? 0;
        } else if (cond.target === 'trait') {
          value = (owner ?? ctx.actor)?.traitModels.length ?? 0;
        } else {
          const who = this.resolveWho(cond.target ?? 'self', ctx);
          value = who ? Object.values(who.statuses).reduce((s, st) => s + (st?.potency ?? 0), 0) : 0;
        }
        return check(value, cond.op, cond.value);
      }
      case 'perStack':
        return true;
      case 'count': {
        const base = owner ?? ctx.actor;
        let count = 0;
        const match = (f: FighterState): boolean => {
          const fl = cond.filter;
          if (!fl) return true;
          if (fl.race && f.family.toLowerCase() !== fl.race.toLowerCase()) return false;
          if (fl.klass && f.klass.toLowerCase() !== fl.klass.toLowerCase()) return false;
          if (fl.family && f.family.toLowerCase() !== fl.family.toLowerCase()) return false;
          if (fl.status) { const id = normalizeStatusId(fl.status); if (!id || !this.hasStatus(f, id)) return false; }
          if (fl.trait && !f.traitModels.some((t) => (t.traitId ?? '').toLowerCase() === fl.trait!.toLowerCase() || t.name.toLowerCase() === fl.trait!.toLowerCase())) return false;
          if (fl.spell && !f.gemModels.some((g) => g.spell.id === fl.spell || g.spell.name.toLowerCase() === fl.spell!.toLowerCase())) return false;
          if (fl.minion) {
            const m = f.minions.find((x) => x.id === fl.minion || x.key === fl.minion || x.name.toLowerCase() === fl.minion!.toLowerCase());
            if (!m || (fl.minion === undefined)) return false;
          }
          return true;
        };
        const subject = cond.subject;
        if (subject === 'allies' || subject === 'livingAllies' || subject === 'deadAllies') {
          const list = subject === 'livingAllies' ? livingAlliesOf(base) : subject === 'deadAllies' ? aliveAlliesOf(base).filter((f) => !f.alive) : (base ? this.allOnSide(base.side) : []);
          count = list.filter(match).length;
        } else if (subject === 'enemies' || subject === 'livingEnemies' || subject === 'deadEnemies') {
          const opp = base ? this.opposingSide(base.side) : 'enemy';
          const list = subject === 'livingEnemies' ? this.aliveOnSide(opp) : subject === 'deadEnemies' ? this.allOnSide(opp).filter((f) => !f.alive) : this.allOnSide(opp);
          count = list.filter(match).length;
        } else if (subject === 'allCreatures') {
          count = this.allFighterStates().filter(match).length;
        } else if (subject === 'buffs' || subject === 'debuffs' || subject === 'statuses') {
          const who = base;
          if (who) for (const id of STATUS_IDS) {
            if (!this.hasStatus(who, id)) continue;
            if (subject === 'buffs' && !STATUS_REGISTRY[id].beneficial) continue;
            if (subject === 'debuffs' && !STATUS_REGISTRY[id].harmful) continue;
            if (cond.filter?.status && normalizeStatusId(cond.filter.status) !== id) continue;
            count += 1;
          }
        } else if (subject === 'minions' || subject === 'minionStacks') {
          const m = base?.minions ?? [];
          count = subject === 'minions' ? m.length : m.reduce((s, x) => s + x.stacks, 0);
        } else if (subject === 'gems') count = base?.gemModels.length ?? 0;
        else if (subject === 'traits' || subject === 'extraTraits') count = base?.traitModels.length ?? 0;
        else if (subject === 'artifacts') count = base?.artifactTypeName ? 1 : 0;
        else if (subject === 'cards') count = 0;
        else if (subject === 'creatures') count = base ? (cond.side === 'enemy' ? livingEnemiesOf(base).length : cond.side === 'ally' ? livingAlliesOf(base).length : this.allFighterStates().filter((f) => f.alive).length) : 0;
        return check(count, cond.op, cond.value);
      }
      case 'chance': {
        if (this.rngMode === 'expected') return !cond.negate;
        const side = (owner ?? ctx.actor)?.side ?? 'ally';
        const success = side === 'ally' ? this.rngMode === 'best' : this.rngMode === 'worst';
        const roll = success ? cond.value : 1 - cond.value;
        const ok = roll >= 0.5;
        return cond.negate ? !ok : ok;
      }
      case 'hasTrait': {
        const who = this.resolveWho(cond.source ?? 'self', ctx);
        const ok = !!who && who.traitModels.some((t) => (cond.traitId && t.traitId === cond.traitId) || (cond.traitName && t.name.toLowerCase() === cond.traitName.toLowerCase()));
        return cond.negate ? !ok : ok;
      }
      case 'hasSpell': {
        const who = this.resolveWho(cond.source ?? 'self', ctx);
        const ok = !!who && who.gemModels.some((g) => (cond.spellId && g.spell.id === cond.spellId) || (cond.spellName && g.spell.name.toLowerCase() === cond.spellName.toLowerCase()) || (cond.spellClass && g.spell.klass === cond.spellClass));
        return cond.negate ? !ok : ok;
      }
      case 'hasMinion': {
        const who = this.resolveWho(cond.source ?? 'self', ctx);
        if (!who) return false;
        const ok = who.minions.some((m) => (cond.minionId ? m.id === cond.minionId || m.key === cond.minionId : true)
          && (cond.minionName ? m.name.toLowerCase() === cond.minionName.toLowerCase() : true)
          && (cond.minStacks == null || m.stacks >= cond.minStacks));
        return cond.negate ? !ok : ok;
      }
      case 'equipment': {
        const who = this.resolveWho(cond.source ?? 'self', ctx);
        let ok = false;
        if (who) {
          if (cond.slot === 'artifact') ok = !!this.getFighterRef(who)?.artifactType;
          else if (cond.slot === 'spellSlot') ok = !!this.artifactTriggerFor(who, 'Cast') || !!who.ref?.artifactTrigger;
          else if (cond.traitName) ok = this.getFighterRef(who)?.traitModels.some((t) => t.name.toLowerCase() === cond.traitName!.toLowerCase()) ?? false;
          else if (cond.spellName) ok = this.getFighterRef(who)?.spellGemNames.some((s) => s.toLowerCase() === cond.spellName!.toLowerCase()) ?? false;
          else ok = false;
        }
        return cond.negate ? !ok : ok;
      }
      case 'timelinePosition': {
        const who = this.resolveWho(cond.source ?? 'self', ctx);
        if (!who) return false;
        const order = this.currentTimelineOrder();
        const idx = order.indexOf(who);
        const rel = this.resolveWho(cond.relativeTo ?? 'self', ctx);
        const relIdx = rel ? order.indexOf(rel) : -1;
        let ok = false;
        switch (cond.position) {
          case 'top': case 'first': ok = idx === 0; break;
          case 'bottom': case 'last': ok = idx === order.length - 1; break;
          case 'above': ok = relIdx >= 0 && idx >= 0 && idx < relIdx; break;
          case 'below': ok = relIdx >= 0 && idx >= 0 && idx > relIdx; break;
        }
        return ok;
      }
      case 'damageThreshold': {
        const amount = ctx.event?.amount ?? 0;
        const who = this.resolveWho(cond.source ?? 'target', ctx);
        let value = cond.value;
        if (cond.unit === 'pctMaxHp') value = (who?.maxHp ?? 1) * (cond.value > 1 ? cond.value / 100 : cond.value);
        else if (cond.unit === 'pctCurrentHp') value = (who?.hp ?? 1) * (cond.value > 1 ? cond.value / 100 : cond.value);
        return check(amount, cond.op, value);
      }
      case 'resourceThreshold': {
        const who = this.resolveWho(cond.source ?? 'self', ctx);
        const res = cond.resource;
        let value = 0;
        if (who) {
          if (res === 'health') value = who.hp;
          else if (res === 'barrier') value = who.barrier;
          else if (res === 'charges') value = who.gemCharges.reduce((s, c) => s + Math.max(0, c), 0);
          else if (res === 'shield') value = who.shields.reduce((s, sh) => s + sh.remaining, 0);
          else if (res === 'corpses' || res === 'favor' || res === 'mana') value = 0;
        }
        return check(value, cond.op, cond.value);
      }
      case 'outcome': {
        const outcome = ctx.event?.outcome;
        const ok = outcome === cond.outcome;
        return cond.negate ? !ok : ok;
      }
      case 'oncePerBattle': return true;
      case 'oncePerTurn': return true;
      case 'custom': return false;
      default: return false;
    }
  }

  private evalConditions(conditions: EffectCondition[] | undefined, ctx: ExecCtx): boolean {
    if (!conditions || conditions.length === 0) return true;
    for (const c of conditions) {
      if (c.type === 'chance') {
        if (this.rngMode === 'expected') {
          // Chance conditions contribute probability weight in expected mode; handled by conditionWeight.
          continue;
        }
        if (!this.evalCondition(c, ctx)) return false;
        continue;
      }
      if (c.type === 'oncePerBattle' || c.type === 'oncePerTurn') {
        const key = `${c.type}:${ctx.owner?.uid ?? ctx.actor?.uid ?? ''}:${ctx.sourceIR?.sourceId ?? ctx.sourceName}:${ctx.event?.trigger ?? 'passive'}`;
        const fullKey = c.type === 'oncePerTurn' ? `${key}:t${this.turn}` : key;
        if (this.onceFlags.has(fullKey)) return false;
        continue;
      }
      if (!this.evalCondition(c, ctx)) return false;
    }
    return true;
  }

  private conditionChanceWeight(conditions: EffectCondition[] | undefined, ctx: ExecCtx): number {
    if (!conditions || this.rngMode !== 'expected') return 1;
    let w = 1;
    for (const c of conditions) {
      if (c.type === 'chance') {
        const v = clamp01(c.value);
        w *= c.negate ? 1 - v : v;
      }
    }
    return w;
  }

  /** Choose deterministic target for best/worst modes or expected single random. */
  private selectSingleFrom(candidates: FighterState[], ctx: ExecCtx, harmful: boolean): FighterState | null {
    if (candidates.length === 0) return null;
    if (candidates.length === 1) return candidates[0]!;
    if (this.rngMode === 'expected') return candidates[0]!; // callers spread weight for random kinds
    const ownerSide = (ctx.owner ?? ctx.actor)?.side ?? 'ally';
    const mode = this.rngMode;
    const favorableToPlayer = (c: FighterState): number => {
      // For harmful actions, lower effective HP is better for actor; player-perspective flips for enemy actors.
      return c.hp + c.barrier;
    };
    const sorted = [...candidates].sort((a, b) => {
      const ha = favorableToPlayer(a);
      const hb = favorableToPlayer(b);
      if (ha !== hb) return ha - hb;
      return (a.slot ?? 0) - (b.slot ?? 0) || a.uid.localeCompare(b.uid);
    });
    const actorIsPlayer = ownerSide === 'ally';
    const playerWantsFavorable = mode === 'best';
    const wantLowHp = harmful ? playerWantsFavorable : !playerWantsFavorable;
    // For player actor: best harmful picks lowest HP; worst picks highest HP.
    // For enemy actor: player-best means enemy picks highest HP (less lethal), player-worst picks lowest HP.
    const chooseLow = actorIsPlayer ? wantLowHp : !wantLowHp;
    return chooseLow ? sorted[0]! : sorted[sorted.length - 1]!;
  }

  /** Returns side relative to the effect owner: 'ally' = owner's side, 'enemy' = opposing side. */
  private targetSideFor(owner: FighterState | null, actor: FighterState | null, selector: TargetSelector): 'ally' | 'enemy' | 'all' {
    switch (selector.kind) {
      case 'allAllies':
      case 'randomAlly':
      case 'adjacentAllies':
      case 'deadAlly':
      case 'self':
      case 'sourceOwner':
      case 'minion':
        return 'ally';
      case 'allEnemies':
      case 'randomEnemy':
      case 'adjacentEnemies':
      case 'deadEnemy':
      case 'primaryTarget':
      case 'spellTarget':
      case 'attacker':
        return 'enemy';
      case 'allCreatures':
        return selector.side === 'ally' ? 'ally' : selector.side === 'enemy' ? 'enemy' : 'all';
      case 'lowestStat':
      case 'highestStat':
      case 'statusFiltered':
      case 'sameRace':
      case 'sameClass':
      case 'sameFamily':
      case 'specific':
        if ('side' in selector) {
          if (selector.side === 'ally') return 'ally';
          if (selector.side === 'enemy') return 'enemy';
        }
        return 'enemy';
      case 'randomAny':
      case 'adjacentAny':
        return 'all';
      default:
        return 'enemy';
    }
  }

  private filterCandidates(candidates: FighterState[], selector: TargetSelector): FighterState[] {
    let list = candidates.filter((f) => f && (selector.includeDead ? true : f.alive));
    const statuses = selector.statuses?.map((s) => normalizeStatusId(s)).filter(Boolean) as StatusId[] | undefined;
    if (statuses && statuses.length > 0) {
      const mode = selector.statusMode ?? 'any';
      list = list.filter((f) => {
        const checks = statuses.map((id) => this.hasStatus(f, id));
        if (mode === 'all') return checks.every(Boolean);
        if (mode === 'none') return checks.every((v) => !v);
        return checks.some(Boolean);
      });
    }
    if (selector.race) list = list.filter((f) => f.family.toLowerCase() === selector.race!.toLowerCase());
    if (selector.klass) list = list.filter((f) => f.klass.toLowerCase() === selector.klass!.toLowerCase());
    if (selector.family) list = list.filter((f) => f.family.toLowerCase() === selector.family!.toLowerCase());
    if (selector.excludeSelf) {
      // caller may filter after; handled by caller context? keep as no-op if base unknown
    }
    return list;
  }

  private selectTargetsDetailed(selector: TargetSelector | undefined, ctx: ExecCtx, harmful: boolean): { target: FighterState; weight: number }[] {
    if (!selector) return [];
    const owner = ctx.owner ?? ctx.actor;
    const actor = ctx.actor ?? ctx.owner;
    const base = owner ?? actor;
    if (!base) return [];
    const prevTarget = ctx.target ?? null;
    let candidates: FighterState[] = [];
    let kind = selector.kind;
    const ov = (selector as { targetOverride?: TargetSelector }).targetOverride;
    if (ov) return this.selectTargetsDetailed(ov, ctx, harmful);
    const side = this.targetSideFor(owner, actor, selector);
    const listForSide = (s: 'ally' | 'enemy' | 'all'): FighterState[] => {
      if (s === 'ally') return this.allOnSide(base.side);
      if (s === 'enemy') return this.allOnSide(this.opposingSide(base.side));
      return [...this.allOnSide('ally'), ...this.allOnSide('enemy')];
    };
    const filterManualInvisible = (list: FighterState[]): FighterState[] => {
      if (kind !== 'primaryTarget' && kind !== 'spellTarget' && kind !== 'specific' && kind !== 'lowestStat' && kind !== 'highestStat') return list;
      return list.filter((f) => !(f.side !== base.side && this.hasStatus(f, 'invisible')));
    };
    switch (kind) {
      case 'self':
      case 'sourceOwner': {
        candidates = [base];
        break;
      }
      case 'primaryTarget':
      case 'spellTarget': {
        const intended = ctx.primaryTarget
          ?? (ctx.target && ctx.target.alive ? ctx.target : null)
          ?? this.primaryTargetForSide(base, ctx);
        candidates = intended ? [intended] : filterManualInvisible(this.filterCandidates(listForSide(side), selector));
        const filtered = filterManualInvisible(this.filterCandidates(candidates, selector));
        // Provoke redirection for enemy-side single targets.
        const provoked = this.provokingTargetFor(actor ?? base, filtered[0]?.side ?? this.opposingSide(base.side));
        if (provoked && filtered.length > 0 && !filtered.some((f) => f.provoking)) candidates = [provoked];
        else candidates = filtered.length > 0 ? filtered : filterManualInvisible(this.filterCandidates(listForSide(side), selector));
        break;
      }
      case 'triggerSubject': {
        const t = ctx.event?.subject ?? ctx.target;
        candidates = t ? [t] : [];
        break;
      }
      case 'attacker': {
        const t = ctx.event?.actor ?? null;
        candidates = t ? [t] : [];
        break;
      }
      case 'allEnemies':
      case 'allAllies':
      case 'allCreatures': {
        candidates = filterManualInvisible(this.filterCandidates(listForSide(side), selector));
        break;
      }
      case 'randomEnemy':
      case 'randomAlly':
      case 'randomAny': {
        const list = filterManualInvisible(this.filterCandidates(listForSide(kind === 'randomEnemy' ? (this.opposingSide(base.side)) : kind === 'randomAlly' ? base.side : 'all'), selector));
        candidates = list;
        if (this.rngMode === 'expected') {
          candidates = this.applyExpectedCount(list, selector, ctx, harmful);
          return candidates.map((t) => ({ target: t, weight: 1 / Math.max(1, candidates.length) }));
        }
        const chosen = this.selectSingleFrom(list, ctx, harmful);
        return chosen ? [{ target: chosen, weight: 1 }] : [];
      }
      case 'adjacentEnemies':
      case 'adjacentAllies':
      case 'adjacentAny': {
        const adjSel = selector as Extract<TargetSelector, { kind: 'adjacentEnemies' | 'adjacentAllies' | 'adjacentAny' }>;
        let refWho = adjSel.of === 'target' ? (ctx.target ?? base) : adjSel.of === 'spellTarget' ? (ctx.primaryTarget ?? ctx.target ?? base) : base;
        const targetSideForAdj = kind === 'adjacentAllies' ? base.side : kind === 'adjacentEnemies' ? this.opposingSide(base.side) : refWho.side;
        // "adjacent enemies" (of self) is relative to the primary enemy target when the source is on
        // the opposing side; adjacency is computed over all slots (including just-killed targets).
        if (kind === 'adjacentEnemies' && refWho.side !== targetSideForAdj) {
          const fallback = ctx.primaryTarget ?? ctx.target ?? null;
          if (fallback && fallback.side === targetSideForAdj) refWho = fallback;
        }
        const sideList = [...this.allOnSide(targetSideForAdj)].sort((a, b) => (a.slot ?? 0) - (b.slot ?? 0));
        const idx = sideList.indexOf(refWho);
        if (idx >= 0) candidates = [sideList[idx - 1], sideList[idx + 1]].filter((x): x is FighterState => !!x);
        else candidates = this.aliveOnSide(targetSideForAdj).slice(0, 2);
        candidates = this.filterCandidates(candidates, selector);
        break;
      }
      case 'lowestStat':
      case 'highestStat': {
        const list = filterManualInvisible(this.filterCandidates(listForSide(side), selector));
        const statKey = selector.stat ?? (kind === 'lowestStat' ? 'lowest' : 'highest');
        const sorted = [...list].sort((a, b) => this.statOf(a, statKey) - this.statOf(b, statKey));
        if (sorted.length === 0) return [];
        candidates = [kind === 'lowestStat' ? sorted[0]! : sorted[sorted.length - 1]!];
        break;
      }
      case 'statusFiltered': {
        const list = filterManualInvisible(this.filterCandidates(listForSide(side), { kind: 'self' } as TargetSelector));
        const statuses = (selector.statuses ?? []).map((s) => normalizeStatusId(s)).filter(Boolean) as StatusId[];
        const mode = selector.statusMode ?? 'any';
        candidates = list.filter((f) => {
          const checks = statuses.map((id) => this.hasStatus(f, id));
          if (mode === 'all') return checks.every(Boolean);
          if (mode === 'none') return checks.every((v) => !v);
          return checks.some(Boolean);
        });
        candidates = this.filterCandidates(candidates, selector);
        break;
      }
      case 'minion': {
        const minSel = selector as Extract<TargetSelector, { kind: 'minion' }>;
        const ownerSide = minSel.owner === 'enemy' ? this.opposingSide(base.side) : base.side;
        const owners = this.allOnSide(ownerSide).filter((f) => f.alive && f.minions.some((m) => (!minSel.minionId || m.id === minSel.minionId || m.key === minSel.minionId) && (!minSel.minionName || m.name.toLowerCase() === minSel.minionName.toLowerCase())));
        candidates = this.filterCandidates(owners, selector);
        break;
      }
      case 'deadAlly':
      case 'deadEnemy': {
        const s = kind === 'deadAlly' ? base.side : this.opposingSide(base.side);
        candidates = this.allOnSide(s).filter((f) => !f.alive);
        break;
      }
      case 'sameRace':
      case 'sameClass':
      case 'sameFamily': {
        const relSel = selector as Extract<TargetSelector, { kind: 'sameRace' | 'sameClass' | 'sameFamily' }>;
        const relWho = relSel.relativeTo === 'target' ? (ctx.target ?? base) : relSel.relativeTo === 'triggerSubject' ? (ctx.event?.subject ?? base) : relSel.relativeTo === 'sourceOwner' ? (owner ?? base) : base;
        const list = filterManualInvisible(this.filterCandidates(listForSide(side), selector));
        const val = kind === 'sameClass' ? relWho.klass : relWho.family;
        candidates = list.filter((f) => (kind === 'sameClass' ? f.klass : f.family).toLowerCase() === val.toLowerCase());
        break;
      }
      case 'specific': {
        const specSel = selector as Extract<TargetSelector, { kind: 'specific' }>;
        const list = filterManualInvisible(this.filterCandidates(listForSide(side), selector));
        if (specSel.id) candidates = list.filter((f) => f.uid === specSel.id || (this.getFighterRef(f)?.creatureId ?? '') === specSel.id);
        else if (specSel.name) candidates = list.filter((f) => f.name.toLowerCase() === specSel.name!.toLowerCase());
        else candidates = list;
        break;
      }
      case 'none':
        return [];
    }
    // Common filters and count/weights.
    candidates = candidates.filter((f) => !!f);
    if (selector.excludeSelf) candidates = candidates.filter((f) => f !== base);
    let weighted: { target: FighterState; weight: number }[];
    if (selector.count != null && selector.count > 0 && candidates.length > selector.count) {
      if (this.rngMode === 'expected') {
        const picked = this.applyExpectedCount(candidates, selector, ctx, harmful);
        const w = selector.count / Math.max(1, picked.length);
        weighted = picked.map((t) => ({ target: t, weight: w }));
      } else {
        const sorted = this.sortTargetsForSelection(candidates, selector, ctx, harmful);
        const picked = sorted.slice(0, selector.count);
        weighted = picked.map((t) => ({ target: t, weight: 1 }));
      }
    } else {
      weighted = candidates.map((t) => ({ target: t, weight: 1 }));
    }
    return weighted;
  }

  private sortTargetsForSelection(candidates: FighterState[], selector: TargetSelector, ctx: ExecCtx, harmful: boolean): FighterState[] {
    const mode = selector.select ?? 'all';
    const sorted = [...candidates];
    if (mode === 'random') {
      // deterministic subset for bounds: choose favorable/adverse targets
      for (let i = 0; i < sorted.length; i += 1) {
        for (let j = i + 1; j < sorted.length; j += 1) {
          const better = this.selectSingleFrom([sorted[i]!, sorted[j]!], ctx, harmful);
          if (better === sorted[j]) { const tmp = sorted[i]!; sorted[i] = sorted[j]!; sorted[j] = tmp; }
        }
      }
      return sorted;
    }
    if (mode === 'lowestHp' || mode === 'highestHp') {
      return sorted.sort((a, b) => (mode === 'lowestHp' ? a.hp - b.hp : b.hp - a.hp) || (a.slot ?? 0) - (b.slot ?? 0));
    }
    if (mode === 'lowestStat' || mode === 'highestStat') {
      return sorted.sort((a, b) => (mode === 'lowestStat' ? this.statOf(a, selector.stat ?? 'lowest') - this.statOf(b, selector.stat ?? 'lowest') : this.statOf(b, selector.stat ?? 'highest') - this.statOf(a, selector.stat ?? 'highest')));
    }
    if (mode === 'first') return sorted.sort((a, b) => (a.slot ?? 0) - (b.slot ?? 0) || a.uid.localeCompare(b.uid));
    if (mode === 'last') return sorted.sort((a, b) => (b.slot ?? 0) - (a.slot ?? 0) || b.uid.localeCompare(a.uid));
    return sorted;
  }

  private applyExpectedCount(candidates: FighterState[], selector: TargetSelector, ctx: ExecCtx, harmful: boolean): FighterState[] {
    const count = selector.count ?? 1;
    if (candidates.length <= count) return candidates;
    const sorted = this.sortTargetsForSelection(candidates, { ...selector, select: selector.select === 'all' ? 'random' : selector.select }, ctx, harmful);
    return sorted.slice(0, count);
  }

  private primaryTargetForSide(base: FighterState, ctx: ExecCtx): FighterState | null {
    const foes = this.aliveOnSide(this.opposingSide(base.side));
    if (foes.length === 0) return null;
    const provoked = this.provokingTargetFor(base, this.opposingSide(base.side));
    if (provoked) return provoked;
    const visible = foes.filter((f) => !this.hasStatus(f, 'invisible'));
    const pool = visible.length > 0 ? visible : foes;
    const planned = ctx.primaryTarget && ctx.primaryTarget.alive ? ctx.primaryTarget : null;
    if (planned) return planned;
    return pool[0] ?? null;
  }

  private provokingTargetFor(actor: FighterState, targetSide: 'ally' | 'enemy'): FighterState | null {
    const list = this.aliveOnSide(targetSide).filter((f) => f.provoking && !(f.side !== actor.side && this.hasStatus(f, 'invisible')));
    return list[0] ?? null;
  }

  private allOnSide(side: 'ally' | 'enemy'): FighterState[] { return side === 'ally' ? this.allies : this.enemies; }
  private currentTimelineOrder(): FighterState[] {
    return this.roundOrder?.length ? this.roundOrder.filter((f) => f.alive) : [...this.allies, ...this.enemies].filter((f) => f.alive);
  }

  private getFighterRef(f: FighterState): FighterRuntime | null { return f.ref; }

  private scalingFor(amount: ScalingAmount, ctx: ExecCtx, targetOverride?: FighterState | null): number {
    const actor = ctx.actor ?? ctx.owner;
    const target = targetOverride ?? ctx.target ?? ctx.primaryTarget ?? null;
    const sourceWho = amount.from ? this.resolveWho(amount.from, ctx) : null;
    const actorStats = sourceWho && amount.from !== 'actor' ? sourceWho.stats : (actor?.stats ?? null);
    const targetStats = target?.stats ?? null;
    const pool = amount.pool;
    const a = actor;
    const t = target;
    const extraValue = (() => {
      if (amount.scaling === 'stat' && amount.stat) {
        const who = sourceWho ?? actor;
        if (!who) return 0;
        if (amount.stat === 'health') return who.maxHp * amount.value;
        return (who.stats[amount.stat] ?? 0) * amount.value;
      }
      return undefined;
    })();
    if (extraValue !== undefined) return extraValue;
    const ctxVals = {
      actorStats,
      targetStats,
      sourceStats: sourceWho?.stats ?? actorStats,
      actorHp: sourceWho?.hp ?? a?.hp,
      actorMaxHp: sourceWho?.maxHp ?? a?.maxHp,
      targetHp: t?.hp,
      targetMaxHp: t?.maxHp,
      barrierPotency: target?.barrier ?? 0,
      artifactStatTotal: a?.artifactStatSlotTotal ?? 0,
      statSlotTotal: a?.artifactStatSlotTotal ?? 0,
      damageDealt: ctx.event?.amount,
      healingDone: 0,
      extra: pool && ['attack', 'intelligence', 'defense', 'speed', 'health'].includes(pool) ? (actorStats?.[pool as StatKey] ?? 0) : undefined,
    };
    // If amount.from is target/self etc, override basis for currentHp/missingHp/maxHp/stat.
    if (amount.from && amount.from !== 'actor') {
      const who = sourceWho;
      if (who) {
        switch (amount.scaling) {
          case 'currentHp': return who.hp * amount.value;
          case 'missingHp': return Math.max(0, who.maxHp - who.hp) * amount.value;
          case 'maxHp': return who.maxHp * amount.value;
          case 'attack': return who.stats.attack * amount.value;
          case 'intelligence': return who.stats.intelligence * amount.value;
          case 'defense': return who.stats.defense * amount.value;
          case 'speed': return who.stats.speed * amount.value;
          case 'health': return who.stats.health * amount.value;
          case 'highestStat': return this.statOf(who, 'highest') * amount.value;
          case 'lowestStat': return this.statOf(who, 'lowest') * amount.value;
          case 'highestOtherStat': return Math.max(who.stats.attack, who.stats.intelligence, who.stats.defense, who.stats.speed) * amount.value;
        }
      }
    }
    if (amount.scaling === 'targetMaxHp') return (t?.maxHp ?? targetStats?.health ?? 0) * amount.value;
    if (amount.scaling === 'targetCurrentHp') return (t?.hp ?? 0) * amount.value;
    if (amount.scaling === 'targetMissingHp') return Math.max(0, (t?.maxHp ?? 0) - (t?.hp ?? 0)) * amount.value;
    if (amount.scaling === 'targetAttack') return (t?.stats.attack ?? 0) * amount.value;
    if (amount.scaling === 'targetIntelligence') return (t?.stats.intelligence ?? 0) * amount.value;
    if (amount.scaling === 'targetDefense') return (t?.stats.defense ?? 0) * amount.value;
    if (amount.scaling === 'targetSpeed') return (t?.stats.speed ?? 0) * amount.value;
    const val = scalingBasisValue(amount, ctxVals);
    // perStack scaling
    if (amount.perStack && a) {
      const stacks = a.minions.reduce((s, m) => s + m.stacks, 0) || a.traitModels.length || 1;
      return Number.isFinite(val * stacks) ? val * stacks : 0;
    }
    return Number.isFinite(val) ? Math.min(Number.MAX_SAFE_INTEGER, Math.max(-Number.MAX_SAFE_INTEGER, val)) : 0;
  }

  private addOnceFlagCheck(conditions: EffectCondition[] | undefined, key: string): boolean {
    if (!conditions) return true;
    for (const c of conditions) {
      if (c.type === 'oncePerTurn' || c.type === 'oncePerBattle') {
        const full = c.type === 'oncePerTurn' ? `${key}:t${this.turn}` : key;
        if (this.onceFlags.has(full)) return false;
        this.onceFlags.add(full);
      }
    }
    return true;
  }

  private onceFlags = new Set<string>();

  /** Player-centric probability bound: ally procs favor best, enemy procs favor worst. */
  private procChance(side: 'ally' | 'enemy', p: number): number {
    if (p <= 0) return 0;
    if (p >= 1) return 1;
    if (this.rngMode === 'expected') return p;
    if (side === 'ally') return this.rngMode === 'best' ? 1 : 0;
    return this.rngMode === 'best' ? 0 : 1;
  }

  private propChance(p: number): number {
    return this.procChance('ally', p);
  }

  private addLog(turn: number, actor: string, action: string, opts: { target?: string; amount?: number; note?: string; side?: 'ally' | 'enemy' | 'system' } = {}): void {
    if (this.lightweight) return;
    if (this.log.length >= 400) return;
    this.log.push({ turn, actor, action, target: opts.target, amount: opts.amount != null ? Math.round(opts.amount) : undefined, note: opts.note, side: opts.side ?? 'ally' });
  }

  /**
   * Append one structured trace event (full mode only). Call sites guard with
   * `if (this.traceEvents)` so lightweight runs skip option/object allocation.
   */
  private traceEvent(
    kind: SimEventKind,
    actor: FighterState | string | null,
    opts: {
      actorSide?: 'ally' | 'enemy' | 'system';
      actorSlot?: number | null;
      target?: FighterState | string | null;
      targetSide?: 'ally' | 'enemy' | 'system';
      targetUid?: string;
      targetSlot?: number | null;
      targetDisplay?: string;
      action?: string;
      amount?: number;
      statusId?: string;
      source?: string;
      spellName?: string;
      crit?: boolean;
      dodge?: boolean;
      approx?: boolean;
      control?: SimTraceControl;
      note?: string;
    } = {},
  ): void {
    const events = this.traceEvents;
    if (!events) return;
    if (events.length >= this.traceLimit) {
      this.traceTruncated = true;
      return;
    }
    const actorF = actor != null && typeof actor !== 'string' ? actor : null;
    const targetF = opts.target != null && typeof opts.target !== 'string' ? opts.target : null;
    const actorName = actorF ? actorF.name : typeof actor === 'string' ? actor : 'System';
    const actorSide: 'ally' | 'enemy' | 'system' = actorF ? actorF.side : (opts.actorSide ?? 'system');
    const ev: SimTraceEvent = {
      seq: this.traceSeq++,
      turn: this.turn > 0 ? this.turn : 1,
      kind,
      ...(actorF ? { actorUid: actorF.uid, actorHp: Math.max(0, Math.round(actorF.hp)) } : {}),
      actor: actorName,
      actorSide,
      actorSlot: actorF ? actorF.slot : (opts.actorSlot ?? null),
      ...(opts.action != null ? { action: opts.action } : {}),
      ...(opts.amount != null && Number.isFinite(opts.amount) ? { amount: Math.round(opts.amount) } : {}),
      ...(opts.statusId ? { statusId: opts.statusId } : {}),
      ...(opts.source != null ? { source: opts.source } : {}),
      ...(opts.spellName != null ? { spellName: opts.spellName } : {}),
      ...(opts.crit ? { crit: true } : {}),
      ...(opts.dodge ? { dodge: true } : {}),
      ...(opts.approx ? { approx: true } : {}),
      ...(opts.control ? { control: opts.control } : {}),
      ...(opts.note != null ? { note: opts.note } : {}),
    };
    if (targetF) {
      ev.targetUid = targetF.uid;
      ev.target = targetF.name;
      ev.targetSide = targetF.side;
      ev.targetSlot = targetF.slot;
      ev.targetHp = Math.max(0, Math.round(targetF.hp));
    } else if (typeof opts.target === 'string' || opts.targetDisplay) {
      ev.target = typeof opts.target === 'string' ? opts.target : opts.targetDisplay;
      if (opts.targetSide) ev.targetSide = opts.targetSide;
      if (opts.targetUid) ev.targetUid = opts.targetUid;
      if (opts.targetSlot !== undefined) ev.targetSlot = opts.targetSlot;
    } else if (opts.targetUid || opts.targetSide) {
      if (opts.targetUid) ev.targetUid = opts.targetUid;
      if (opts.targetSide) ev.targetSide = opts.targetSide;
      if (opts.targetSlot !== undefined) ev.targetSlot = opts.targetSlot;
    }
    events.push(ev);
  }

  private spellNameFromSource(sourceName: string): string | undefined {
    if (sourceName.startsWith('Spell: ')) return sourceName.slice(7);
    if (sourceName.startsWith('Artifact: ')) return sourceName.slice(10);
    return undefined;
  }

  private traceDamageEvent(
    target: FighterState,
    sourceName: string,
    kind: ContributionRow['kind'],
    damageKind: DamageKind,
    opts: {
      attacker?: FighterState | null;
      action?: string;
      traceKind?: SimEventKind;
      statusId?: string;
      spellName?: string;
      approx?: boolean;
      control?: SimTraceControl;
      traceActor?: FighterState | null;
    },
    amount: number,
    note?: string,
    crit?: boolean,
  ): void {
    if (!this.traceEvents) return;
    const traceKind: SimEventKind = opts.traceKind
      ?? (damageKind === 'attack' ? 'attack' : (damageKind === 'spell' || kind === 'spell') ? 'cast' : 'other');
    const actor: FighterState | string = opts.traceActor ?? opts.attacker ?? sourceName;
    const spellName = opts.spellName ?? this.spellNameFromSource(sourceName);
    this.traceEvent(traceKind, actor, {
      actorSide: typeof actor === 'object' ? actor.side : 'system',
      target,
      action: opts.action ?? (traceKind === 'attack' ? 'attacks' : traceKind === 'cast' ? 'casts at' : 'damages'),
      amount,
      ...(opts.statusId ? { statusId: opts.statusId } : {}),
      source: sourceName,
      ...(spellName ? { spellName } : {}),
      crit,
      approx: opts.approx,
      control: opts.control,
      note,
    });
  }

  /** Human-readable causal annotation for an actually applied targeting control modifier. */
  private controlNoteFor(control: SimTraceControl | undefined): string | undefined {
    if (control === 'confused') {
      return this.rngMode === 'expected' ? 'Confused → redirected to ally (weighted)' : 'Confused → redirected to ally';
    }
    if (control === 'blind') {
      return this.rngMode === 'expected' ? 'Blinded → random target (weighted)' : 'Blinded → random target';
    }
    return undefined;
  }

  private alive(list: FighterState[]): FighterState[] { return list.filter((x) => x.alive); }
  private aliveAllies(): FighterState[] { return this.alive(this.allies); }
  private aliveEnemies(): FighterState[] { return this.alive(this.enemies); }

  private allFighterStates(): FighterState[] { return [...this.allies, ...this.enemies]; }

  private aliveOnSide(side: 'ally' | 'enemy'): FighterState[] {
    return side === 'ally' ? this.aliveAllies() : this.aliveEnemies();
  }

  private opposingSide(side: 'ally' | 'enemy'): 'ally' | 'enemy' {
    return side === 'ally' ? 'enemy' : 'ally';
  }

  private enemyTarget(): FighterState | null {
    const alive = this.aliveEnemies();
    const prov = alive.find((a) => a.provoking);
    if (prov) return prov;
    const visible = alive.filter((a) => !this.hasStatus(a, 'invisible'));
    return (visible.length > 0 ? visible : alive)[0] ?? null;
  }

  private allyTarget(): FighterState | null {
    const alive = this.aliveAllies();
    const prov = alive.find((a) => a.provoking);
    if (prov) return prov;
    const visible = alive.filter((a) => !this.hasStatus(a, 'invisible'));
    return (visible.length > 0 ? visible : alive)[0] ?? null;
  }

  private primaryTargetFor(attackerSide: 'ally' | 'enemy'): FighterState | null {
    return attackerSide === 'ally' ? this.enemyTarget() : this.allyTarget();
  }

  private orderedFoes(attackerSide: 'ally' | 'enemy'): FighterState[] {
    const foes = this.aliveOnSide(this.opposingSide(attackerSide));
    const primary = this.primaryTargetFor(attackerSide);
    if (primary && foes[0] !== primary) return [primary, ...foes.filter((f) => f !== primary)];
    return foes;
  }

  private traitModelsOn(side: 'ally' | 'enemy'): TraitModel[] {
    return this.aliveOnSide(side).flatMap((f) => f.traitModels);
  }

  private perkModelsAlive(): PerkModel[] {
    // Perks stay active as long as at least one ally lives.
    if (this.aliveAllies().length === 0) return [];
    return this.derived.perkModels.map((p) => p.model);
  }

  private anyTraitOn(side: 'ally' | 'enemy', pred: (m: TraitModel) => boolean): boolean {
    return this.traitModelsOn(side).some(pred);
  }

  private anyTrait(pred: (m: TraitModel) => boolean): boolean {
    return this.anyTraitOn('ally', pred);
  }

  private anyPerk(pred: (m: PerkModel) => boolean): boolean {
    return this.perkModelsAlive().some(pred);
  }

  private maxTraitFlagOn(side: 'ally' | 'enemy', fn: (m: TraitModel) => number | undefined): number {
    let max = 0;
    for (const m of this.traitModelsOn(side)) {
      const v = fn(m);
      if (v && v > max) max = v;
    }
    return max;
  }

  private maxTraitFlag(fn: (m: TraitModel) => number | undefined): number {
    return this.maxTraitFlagOn('ally', fn);
  }

  private maxPerkFlag(fn: (m: PerkModel) => number | undefined): number {
    let max = 0;
    for (const m of this.perkModelsAlive()) {
      const v = fn(m);
      if (v && v > max) max = v;
    }
    return max;
  }

  private classFactor(attacker: FighterState, target: FighterState, attackClass?: string): number {
    if (attacker.alwaysStrong) return 2;
    return classMod(attackClass || attacker.klass, target.klass);
  }

  private effectiveSpeed(f: FighterState): number {
    const mod = f.rules.custom.speedMod ?? 0;
    return Math.max(0, f.stats.speed) * Math.max(0.05, 1 + mod);
  }

  private effectiveDefense(target: FighterState, ignorePct = 0, ignoreAll = false): number {
    if (ignoreAll) return 0;
    let def = target.stats.defense * (target.defending ? 1 + SIM_CONSTANTS.defendDefenseBonus : 1);
    // Provoke: -35% Defense while provoking.
    if (target.provoking) def *= 0.65;
    return def * (1 - Math.min(1, Math.max(0, ignorePct)));
  }

  private attackDamage(attacker: FighterState, target: FighterState, opts: {
    ignoreDefense?: boolean; ignoreDefensePct?: number; extraPct?: number; noClass?: boolean; rawOnly?: boolean;
    attackPower?: number; additional?: boolean; extraMult?: number; bypassReduction?: boolean;
  } = {}): number {
    if (!target.alive) return 0;
    const def = opts.additional ? 0 : this.effectiveDefense(target, opts.ignoreDefensePct ?? 0, !!opts.ignoreDefense);
    const blended = attacker.attackIntBlend > 0
      ? attacker.stats.attack * (1 - attacker.attackIntBlend) + attacker.stats.intelligence * attacker.attackIntBlend
      : attacker.stats.attack;
    const atkStat = opts.attackPower ?? blended;
    let base = Math.max(atkStat - def, 0) + SIM_CONSTANTS.attackBasePct * atkStat;
    if (opts.rawOnly) base = atkStat;
    let mods = (1 + attacker.dealtPct.attack + (opts.extraPct ?? 0)) * (opts.noClass ? 1 : this.classFactor(attacker, target));
    mods *= this.outgoingStatusMult(attacker, 'attack');
    // Expected-mode partial control: probability the creature is not Scorned/Frozen for this action.
    const scorned = attacker.statuses.scorned;
    const scornedStr = this.statusStrength(scorned);
    if (scornedStr > 0) {
      if (scorned?.resistant) mods *= 1 - 0.5 * scornedStr;
      else mods *= Math.max(0, 1 - scornedStr);
    }
    mods *= Math.max(0, 1 - this.frozenBlockStrength(attacker));
    const sleepBlock = this.statusStrength(attacker.statuses.sleeping);
    if (sleepBlock > 0) mods *= Math.max(0, 1 - sleepBlock);
    mods *= (opts.extraMult ?? 1) * (attacker.bonusAttackMult ?? 1);
    mods *= this.targetTakenMult(target, 'attack', attacker, { bypassReduction: opts.additional || opts.bypassReduction });
    const out = base * mods;
    if (!Number.isFinite(out)) return 0;
    return Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, Math.round(out)));
  }

  /** Expected-mode chance weighting: control status potency stores the probability (best/worst = 1/0). */
  private statusStrength(st: StatusState | undefined): number {
    return statusStrengthOf(st);
  }

  private frozenBlockStrength(f: FighterState): number {
    const st = f.statuses.frozen;
    if (!st || st.turns <= 0) return 0;
    // Expected-mode chicken/egg: keep potency as probability weight of being frozen if chance-applied;
    // deterministic full Frozen skips the turn before reaching damage (handled in action loop).
    return this.rngMode === 'expected' ? Math.min(1, Math.max(0, st.potency)) : 0;
  }

  private outgoingStatusMult(attacker: FighterState, kind: DamageKind = 'attack'): number {
    let m = 1;
    const weakStrength = this.statusStrength(attacker.statuses.weak);
    if (weakStrength > 0) m *= 1 - SIM_CONSTANTS.weakPct * weakStrength;
    const berserkStrength = this.statusStrength(attacker.statuses.berserk);
    if (berserkStrength > 0) m *= 1 + SIM_CONSTANTS.berserkPct * berserkStrength;
    // Disarmed etc do not affect outgoing; rules from IR/traits do.
    m *= attacker.rules.damageDealtMult * attacker.rules.damageDealtKindMult[kind];
    for (const bag of this.scopedBagsFor(attacker)) {
      m *= bag.damageDealtMult * bag.damageDealtKindMult[kind];
    }
    return m;
  }

  private targetTakenMult(target: FighterState, kind: 'attack' | 'spell' | 'indirect', attacker: FighterState | null, opts: { ignoreDefending?: boolean; burning?: boolean; bypassReduction?: boolean; statusTaken?: StatusId[] } = {}): number {
    let m = 1;
    if (!opts.bypassReduction) {
      for (const v of target.takenLessList) m *= 1 - Math.min(0.9, Math.max(0, v));
      const protStrength = this.statusStrength(target.statuses.protected);
      if (protStrength > 0) m *= 1 - SIM_CONSTANTS.protectedDamageReductionPct * protStrength;
    }
    const vulnStrength = this.statusStrength(target.statuses.vulnerable);
    if (vulnStrength > 0) m *= 1 + SIM_CONSTANTS.vulnerablePct * vulnStrength;
    if (target.defending && !opts.ignoreDefending) m *= SIM_CONSTANTS.defendDamageTakenFactor;
    // Defensive class strength: "takes less damage from X creatures".
    if (attacker && !opts.bypassReduction) {
      const cs = target.classStrength[attacker.klass];
      if (cs) m *= 1 - Math.min(0.9, cs);
    }
    if (opts.burning) {
      const less = target.statusTakenLess.burning ?? 0;
      if (less) m *= 1 - less;
      const statusRule = target.rules.statusDamageTakenByStatus.burning;
      if (statusRule != null) m *= statusRule;
      // Enemy Burning taken-more is side-relative: traits on a side affect the opposing side.
      const moreSide: 'ally' | 'enemy' = target.side === 'enemy' ? 'ally' : 'enemy';
      const more = this.maxTraitFlagOn(moreSide, (x) => x.enemyBurningTakenMorePct ?? 0);
      if (more > 0) m *= 1 + more;
    }
    if (opts.statusTaken) {
      for (const id of opts.statusTaken) {
        const less = target.statusTakenLess[id] ?? 0;
        if (less) m *= 1 - less;
        const sm = target.rules.statusDamageTakenByStatus[id];
        if (sm != null) m *= sm;
      }
    }
    if (kind === 'indirect' && target.indirectTakenLess > 0) {
      m *= 1 - Math.min(0.95, target.indirectTakenLess);
    }
    if (!opts.bypassReduction) {
      m *= target.rules.damageTakenMult * target.rules.damageTakenKindMult[kind];
      // Enemy Burning taken-more fallback for generic damage taken rules already in rules.
    }
    for (const bag of this.scopedBagsFor(target, attacker)) {
      if (!opts.bypassReduction) m *= bag.damageTakenMult * bag.damageTakenKindMult[kind];
      if (opts.burning) {
        const br = bag.statusDamageTakenByStatus.burning;
        if (br != null) m *= br;
      }
      if (opts.statusTaken) {
        for (const id of opts.statusTaken) {
          const sm = bag.statusDamageTakenByStatus[id];
          if (sm != null) m *= sm;
        }
      }
    }
    // Mammon: damage reduced 2% per stack of each Lesser Demon owned by target (when master has Mammon).
    if (attacker) {
      const mammon = target.minions.find((x) => x.key === 'mammon');
      if (mammon) {
        const lesserStacks = target.minions.filter((x) => x.kind === 'lesserDemon').reduce((s, x) => s + x.stacks, 0);
        m *= Math.max(0.2, 1 - 0.02 * lesserStacks);
      }
    }
    return m;
  }

  private spellPotency(attacker: FighterState, spellClass: string, tier: SpellTier, opts: { extraPotencyPct?: number; gemDamagePct?: number; gemPotencyMult?: number; burningSpell?: boolean } = {}): number {
    // "% Intelligence Used" table, plus caster spell potency modifiers. Gem-property Damage Increased
    // is a post-defense spell damage modifier (applied in spellDamage), not potency.
    const immolation = opts.burningSpell && attacker.side === 'ally' ? this.maxPerkFlag((m) => m.immolationPct) : 0;
    const offClass = spellClass && attacker.klass && spellClass !== attacker.klass ? attacker.offClassSpellPct : 0;
    const classBonus = spellClass ? (attacker.spellClassPct[spellClass] ?? 0) : 0;
    const factor = (1 + attacker.spellPotencyPct + (opts.extraPotencyPct ?? 0) + immolation + offClass + classBonus)
      * attacker.rules.spellPotencyMult * this.scopedProduct(attacker, (b) => b.spellPotencyMult)
      * (opts.gemPotencyMult ?? 1);
    return attacker.stats.intelligence * tier.potency * factor;
  }

  private spellDamage(
    attacker: FighterState,
    target: FighterState,
    spellClass: string,
    tier: SpellTier,
    opts: { extraPotencyPct?: number; extraDamagePct?: number; ignoreDefenseExtra?: number; aoe?: boolean; burningSpell?: boolean; gemDamagePct?: number; gemPotencyMult?: number; burningSpellDamagePct?: number; additional?: boolean } = {},
  ): number {
    const potency = this.spellPotency(attacker, spellClass, tier, { extraPotencyPct: opts.extraPotencyPct, gemDamagePct: opts.gemDamagePct, gemPotencyMult: opts.gemPotencyMult, burningSpell: opts.burningSpell });
    const ignore = Math.min(0.9, tier.ignoreDefense + (opts.ignoreDefenseExtra ?? 0) + attacker.rules.spellIgnoreDefense + this.scopedSum(attacker, (b) => b.spellIgnoreDefense));
    const def = this.effectiveDefense(target, ignore);
    const base = Math.max(potency - def, 0);
    let mods = 1 + attacker.dealtPct.spell + (opts.extraDamagePct ?? 0) + (opts.gemDamagePct ?? 0) + (opts.burningSpellDamagePct ?? 0);
    mods *= this.classFactor(attacker, target, spellClass || attacker.klass);
    mods *= this.outgoingStatusMult(attacker, 'spell');
    const silenced = attacker.statuses.silenced;
    const silStr = this.statusStrength(silenced);
    if (silenced?.resistant && silStr > 0) mods *= 1 - 0.5 * silStr;
    mods *= (attacker.bonusSpellDamageMult ?? 1);
    mods *= this.targetTakenMult(target, 'spell', attacker, { bypassReduction: opts.additional });
    if (opts.aoe) mods *= SIM_CONSTANTS.aoeSpellFactor;
    return Math.max(0, Math.round(base * mods));
  }

  private indirectDamage(
    source: { klass: string; indirectPct: number; burningDealtPct?: number },
    target: FighterState,
    potency: number,
    opts: { kind: 'attack' | 'spell' | 'indirect'; sourceName: string; burning?: boolean; extraTakenMore?: number; ignoreDefenseSub?: boolean } = { kind: 'indirect', sourceName: '' },
  ): number {
    const pct = opts.burning ? (opts.extraTakenMore ?? 0) : 0;
    let mods = 1 + source.indirectPct + (opts.burning ? (source.burningDealtPct ?? 0) : 0);
    mods *= classMod(source.klass, target.klass);
    mods *= this.targetTakenMult(target, opts.kind, null, { burning: opts.burning });
    const base = potency * mods;
    const def = opts.ignoreDefenseSub === false ? 0 : SIM_CONSTANTS.indirectDefensePct * target.stats.defense;
    const afterDef = base - def;
    // Vulnerable is already factored through targetTakenMult with chance-weighted strength.
    void pct;
    return Math.max(0, Math.round(afterDef));
  }

  private recordDamage(
    source: string,
    kind: ContributionRow['kind'],
    amount: number,
    targetSide: 'enemy' | 'ally',
    rawAmount = 0,
    overkillAmount = 0,
  ): void {
    // Pre-battle / battle-start setup runs at turn 0; attribute that damage to turn 1
    // (same convention as trace events) so per-turn totals are never written to index -1.
    const turnIndex = Math.max(0, this.turn - 1);
    if (targetSide === 'enemy') {
      if (amount > 0) {
        this.damagePerTurn[turnIndex] = (this.damagePerTurn[turnIndex] ?? 0) + amount;
        const cur = this.breakdown.get(source) ?? { source, kind, amount: 0 };
        cur.amount += amount;
        this.breakdown.set(source, cur);
      }
      // Uncapped enemy damage tracking (post-Barrier; see applyDamage). Kept separate from totalDamage/breakdown.
      if (rawAmount > 0) this.rawDamageTotal += rawAmount;
      if (overkillAmount > 0) this.overkillDamageTotal += overkillAmount;
    } else if (amount > 0) {
      this.damageTakenTotal += amount;
      this.damageTakenPerTurn[turnIndex] = (this.damageTakenPerTurn[turnIndex] ?? 0) + amount;
    }
  }

  private removeStatus(target: FighterState, status: StatusId, reason: 'remove' | 'expire' | 'consume' | 'cleanse' | 'dispel' | 'steal' | 'deplete' = 'remove', opts: { silent?: boolean; actor?: FighterState | null; approx?: boolean } = {}): void {
    const st = target.statuses[status];
    if (!st) return;
    const wasApprox = st.approx === true || opts.approx === true;
    delete target.statuses[status];
    if (status === 'barrier') target.barrier = 0;
    if (target.statuses[status]) delete target.statuses[status];
    if (status === 'disarmed' || status === 'proficient') this.refreshArtifactStatusStats(target);
    if (this.traceEvents && status !== 'barrier') {
      this.traceEvent('statusExpire', opts.actor ?? target, {
        target,
        action: reason === 'expire' ? 'status expires' : `status removed (${reason})`,
        statusId: status,
        source: st.sourceName || undefined,
        approx: wasApprox,
        note: reason,
      });
    }
    if (!opts.silent) {
      this.emitEvent('after_status_removed', { actor: opts.actor ?? target, subject: target, target, status, outcome: reason });
      if (reason === 'expire') this.emitEvent('after_status_expired', { actor: opts.actor ?? target, subject: target, target, status, outcome: 'expired' });
      if (reason === 'expire' || reason === 'consume' || reason === 'remove' || reason === 'deplete') {
        this.emitEvent('after_status_effect', { actor: opts.actor ?? target, subject: target, target, status, outcome: reason });
      }
    }
  }

  private healCreature(
    source: FighterState | null,
    target: FighterState | null,
    amount: number,
    sourceName: string,
    opts: { weight?: number; overheal?: 'discard' | 'barrier' | 'none'; silent?: boolean; isLeech?: boolean; isTick?: boolean; ignoreInverted?: boolean; silentTrace?: boolean; approx?: boolean; gemHealMult?: number } = {},
  ): number {
    if (!target || !target.alive || amount <= 0) return 0;
    const weight = this.rngMode === 'expected' ? clamp01(opts.weight ?? 1) : 1;
    let attempted = amount * weight;
    if (attempted <= 0) return 0;
    // Inverted source: healing instead damages the target (enemies healed? text: inverted creature heals enemies and damages allies).
    if (source && source !== target && !opts.ignoreInverted && this.hasStatus(source, 'inverted')) {
      const offsetAdd = attempted;
      const dmg = Math.max(1, Math.round(attempted));
      const st = source.statuses.inverted;
      const extraActivations = this.statusExtraActivationsFor(source, 'inverted', target);
      const activations = Math.max(1, Math.floor(1 + extraActivations + 1e-9));
      for (let i = 0; i < activations; i += 1) {
        if (!target.alive) break;
        this.applyDamage(target, dmg, sourceName, 'other', { attacker: source, action: i === 0 ? 'Inverted healing becomes damage' : 'Inverted healing becomes damage (additional activation)', damageKind: 'indirect' });
        if (st && source.statuses.inverted) this.advanceInvertedOffset(source, st, offsetAdd);
      }
      return 0;
    }
    // Blighted: cannot be healed; attempted heal becomes 50% indirect damage.
    const blighted = target.statuses.blighted;
    if (blighted || target.rules.cannotBeHealed) {
      if (blighted) {
        const strength = this.statusStrength(blighted);
        const dmg = Math.max(1, Math.round(attempted * SIM_CONSTANTS.blightedHealDamagePct * (strength > 0 ? strength : 1)));
        this.applyDamage(target, dmg, 'Blighted', 'other', { action: 'takes damage from Blighted healing', damageKind: 'indirect' });
        this.emitEvent('after_status_effect', { actor: source, subject: target, target, status: 'blighted', outcome: 'healed_as_damage', amount: dmg });
      }
      return 0;
    }
    const scopedHeal = (source ? this.scopedProduct(source, (b) => b.healingDoneMult, target) : 1)
      * this.scopedProduct(target, (b) => b.healingReceivedMult, source);
    const healMods = (source?.rules.healingDoneMult ?? 1) * (target.rules.healingReceivedMult ?? 1)
      * (1 + (source?.rules.custom.healingDoneFlat ?? 0)) * (1 + (target?.rules.custom.healingReceivedFlat ?? 0))
      * scopedHeal * (opts.gemHealMult ?? 1);
    attempted = Math.max(0, attempted * healMods);
    const missing = Math.max(0, target.maxHp - target.hp);
    let effective = Math.min(Math.round(attempted), missing);
    if (effective > 0 && !this.claimActionCounter(target, 'healing_received')) effective = 0;
    if (effective > 0) {
      target.hp += effective;
      this.totalHealedAllCreatures += effective;
      if (target.side === 'ally') this.healingTotal += effective;
      target.lastActionHealed = true;
      if (source) source.lastActionHealed = true;
    }
    if (opts.overheal === 'barrier') {
      const excess = Math.max(0, Math.round(attempted) - effective);
      if (excess > 0) this.grantBarrierTo(target, excess, source, sourceName, undefined, opts.approx);
    }
    if (effective > 0 || attempted > 0) {
      if (effective > 0 && !opts.silent) {
        this.addLog(this.turn, source?.name ?? sourceName, `heals ${fmtNum(effective)}${source ? ` on ${target.name}` : ''}`, { target: target.name, amount: effective, note: sourceName, side: target.side === 'ally' ? 'enemy' : 'ally' });
      }
      if (effective > 0) {
        if (this.traceEvents && !opts.silentTrace) {
          const spellName = this.spellNameFromSource(sourceName);
          this.traceEvent('heal', source ?? sourceName, {
            actorSide: source ? source.side : target.side,
            target,
            action: 'heals',
            amount: effective,
            source: sourceName,
            ...(spellName ? { spellName } : {}),
            approx: opts.approx,
          });
        }
        this.emitEvent('after_heal', { actor: source ?? target, subject: target, target, amount: effective, outcome: 'healed', sourceName });
        this.emitEvent('after_healed', { actor: source ?? target, subject: target, target, amount: effective, outcome: 'healed', sourceName });
        this.emitEvent('after_ally_healed', { actor: source ?? target, subject: target, target, amount: effective, outcome: 'healed', sourceName });
      }
    }
    return effective;
  }

  private grantBarrierTo(target: FighterState, rawAmount: number, source: FighterState | null, sourceName: string, capHighestStatPct?: number, approx = false): number {
    if (!target.alive) return 0;
    const highest = Math.max(target.stats.health, target.stats.attack, target.stats.intelligence, target.stats.defense, target.stats.speed);
    const cap = capHighestStatPct != null ? capHighestStatPct * highest : SIM_CONSTANTS.barrierCapHighestStatPct * highest;
    const amount = Math.max(0, Math.min(Math.round(rawAmount), Math.max(0, Math.round(cap))));
    if (amount <= 0) return 0;
    // Registry max-replace: keep the higher potency when already present.
    const prev = target.barrier;
    target.barrier = Math.min(cap, Math.max(prev, amount));
    const added = target.barrier - prev;
    const existing = target.statuses.barrier;
    if (existing) {
      existing.potency = Math.max(existing.potency, target.barrier);
      existing.basePotency = Math.max(existing.basePotency, target.barrier);
      existing.turns = Infinity;
    } else {
      target.statuses.barrier = {
        status: 'barrier', potency: target.barrier, basePotency: target.barrier, turns: Infinity, durationKeyword: 'until_depleted',
        sourceName, sourceSlot: source?.slot ?? null, sourceSide: source?.side ?? null, sourceUid: source?.uid ?? null,
        sourceClass: source?.klass ?? '', burningDealtPct: 0,
      };
      this.counters.statusApplications += 1;
      this.statusAppliedCounts.barrier = (this.statusAppliedCounts.barrier ?? 0) + 1;
      this.emitEvent('after_status_applied', { actor: source, subject: target, target, status: 'barrier', outcome: 'applied' });
      this.emitEvent('after_buff_gained', { actor: source, subject: target, target, status: 'barrier', outcome: 'applied' });
    }
    if (added > 0 && this.traceEvents) {
      this.traceEvent('barrier', source ?? sourceName, {
        actorSide: source ? source.side : target.side,
        target,
        action: 'grants Barrier',
        amount: added,
        statusId: 'barrier',
        source: sourceName,
        approx,
      });
    }
    if (added > 0) this.addLog(this.turn, source?.name ?? sourceName, `grants Barrier to ${target.name}`, { target: target.name, amount: target.barrier, note: sourceName, side: target.side === 'ally' ? 'enemy' : 'ally' });
    return added;
  }

  private resurrectCreature(target: FighterState, hpPct: number, source: FighterState | null, sourceName: string, opts: { consumesStatus?: StatusId; silent?: boolean; approx?: boolean } = {}): boolean {
    if (target.alive) return false;
    const cap = SIM_CONSTANTS.resurrectionLimitPerBattle + (target.rules.resurrectionLimitBonus ?? 0);
    if (target.resurrectionsUsed >= cap) {
      this.noteLimit(`${target.name} reached the resurrection limit (${cap}/battle)`);
      return false;
    }
    target.resurrectionsUsed += 1;
    this.counters.resurrections += 1;
    target.alive = true;
    const pct = clamp01(hpPct);
    const restored = Math.max(1, Math.round(target.maxHp * pct));
    target.hp = Math.min(target.maxHp, restored);
    target.defending = false;
    target.provoking = false;
    if (target.statuses) target.statuses = {};
    target.barrier = 0;
    if (opts.consumesStatus) delete target.statuses[opts.consumesStatus];
    if (!opts.silent) {
      this.addLog(this.turn, target.name, `is resurrected with ${fmtNum(target.hp)} health`, { side: target.side === 'ally' ? 'enemy' : 'ally', note: sourceName });
    }
    if (this.traceEvents) {
      this.traceEvent('revive', source ?? target, {
        actorSide: source ? source.side : target.side,
        target,
        action: 'is resurrected',
        amount: target.hp,
        source: sourceName,
        approx: opts.approx,
      });
    }
    this.emitEvent('after_resurrect', { actor: source ?? target, subject: target, target, outcome: 'resurrected', sourceName });
    return true;
  }

  private applyDamage(target: FighterState, amount: number, sourceName: string, kind: ContributionRow['kind'], opts: { attacker?: FighterState | null; action?: string; silent?: boolean; damageKind?: DamageKind; noReflect?: boolean; noLeech?: boolean; depth?: number; cannotKill?: boolean; traceKind?: SimEventKind; statusId?: string; spellName?: string; approx?: boolean; crit?: boolean; control?: SimTraceControl; traceNote?: string; traceActor?: FighterState | null } = {}): number {
    if (!target.alive || !Number.isFinite(amount) || amount <= 0) return 0;
    const safeAmount = Math.min(Number.MAX_SAFE_INTEGER, amount);
    let dmg = Math.round(safeAmount);
    if (!Number.isFinite(dmg) || dmg <= 0) return 0;
    const depth = opts.depth ?? 0;
    const damageKind: DamageKind = opts.damageKind ?? (kind === 'attack' ? 'attack' : kind === 'spell' ? 'spell' : 'indirect');
    // One-shot damage prevention / reduction rules stored on the target.
    for (let i = target.preventions.length - 1; i >= 0; i -= 1) {
      const p = target.preventions[i]!;
      if (p.damageKind && p.damageKind !== damageKind) continue;
      if (p.mode === 'all') {
        dmg = 0;
        if (p.remaining <= 1) target.preventions.splice(i, 1); else p.remaining -= 1;
      } else if (p.mode === 'nextHit') {
        dmg = 0;
        if (p.remaining <= 1) target.preventions.splice(i, 1); else p.remaining -= 1;
      } else if (p.mode === 'percent') {
        dmg = Math.max(0, Math.round(dmg * (1 - clamp01(p.amount ?? 0))));
      } else if (p.mode === 'flat') {
        dmg = Math.max(0, dmg - Math.max(0, p.amount ?? 0));
      }
      if (dmg <= 0) break;
    }
    if (dmg <= 0) {
      if (!opts.silent) this.addLog(this.turn, sourceName, `${opts.action ?? 'damage'} => ${target.name}`, { target: target.name, amount: 0, note: 'prevented', side: target.side === 'ally' ? 'enemy' : 'ally' });
      if (this.traceEvents) {
        const blockedNote = opts.traceNote ? `${opts.traceNote} · prevented` : 'prevented';
        this.traceDamageEvent(target, sourceName, kind, damageKind, opts, 0, blockedNote);
      }
      return 0;
    }
    const hpBefore = target.hp;
    if (target.barrier > 0) {
      const absorbed = Math.min(target.barrier, dmg);
      target.barrier -= absorbed;
      dmg -= absorbed;
      const bst = target.statuses.barrier;
      if (bst) bst.potency = target.barrier;
      if (target.barrier <= 1e-9) {
        target.barrier = 0;
        if (target.statuses.barrier) this.removeStatus(target, 'barrier', 'deplete', { actor: opts.attacker ?? null });
      }
      if (this.traceEvents && absorbed > 0) {
        this.traceEvent('barrier', opts.attacker ?? sourceName, {
          actorSide: opts.attacker ? opts.attacker.side : 'system',
          target,
          action: 'absorbs damage with Barrier',
          amount: absorbed,
          statusId: 'barrier',
          source: sourceName,
          approx: opts.approx,
          note: `${Math.round(target.barrier)} left`,
        });
      }
      if (dmg <= 0) {
        if (!opts.silent) this.addLog(this.turn, sourceName, `${opts.action ?? 'damage'} => ${target.name}`, { target: target.name, amount, note: `absorbed by Barrier (${Math.round(target.barrier)} left)`, side: target.side === 'ally' ? 'enemy' : 'ally' });
        if (this.traceEvents) {
          const absorbedNote = `absorbed by Barrier (${Math.round(target.barrier)} left)`;
          this.traceDamageEvent(target, sourceName, kind, damageKind, opts, 0, opts.traceNote ? `${opts.traceNote} · ${absorbedNote}` : absorbedNote);
        }
        return 0;
      }
    }
    // hpFloor prevention
    for (const p of target.preventions) {
      if (p.mode === 'hpFloor' && p.hpFloorPct != null) {
        const floor = Math.ceil(target.maxHp * clamp01(p.hpFloorPct));
        dmg = Math.min(dmg, Math.max(0, target.hp - floor));
      }
    }
    // Clear-focused scoring: enemy damage credit is capped at remaining target HP (no overkill credit)
    // and cumulatively at the target's max HP (healing does not allow double-crediting the same HP).
    const dmgCap = this.customActionCap(target, 'damage_taken');
    if (dmgCap != null && (target.turnCounters.damage_taken ?? 0) >= dmgCap) {
      this.noteLimit(`${target.name} reached the custom damage-taken limit (${dmgCap}/turn)`);
      return 0;
    }
    const enemyTarget = target.side === 'enemy';
    let credited = dmg;
    if (this.clearObjective && enemyTarget && !target.isDummy) {
      const already = this.enemyCreditByUid.get(target.uid) ?? 0;
      const remainingCap = Math.max(0, target.maxHp - already);
      credited = Math.min(dmg, Math.max(0, hpBefore), remainingCap);
      if (credited > 0) this.enemyCreditByUid.set(target.uid, already + credited);
    }
    const rawDmg = enemyTarget ? dmg : 0;
    const overkill = enemyTarget ? Math.max(0, dmg - credited) : 0;
    const hpDamage = Math.min(dmg, Math.max(0, hpBefore));
    // Damage-taken category counter (observed for limits/diagnostics; does not block damage itself).
    const dmgLimit = SIM_CONSTANTS.actionCategoryLimitPerTurn + (target.rules.actionLimitBonus ?? 0);
    const dmgCount = (target.turnCounters.damage_taken ?? 0) + 1;
    target.turnCounters.damage_taken = dmgCount;
    if (dmgCount === dmgLimit + 1) this.noteLimit(`${target.name} reached the action limit for damage_taken (${dmgLimit}/turn)`);
    target.hp = Math.max(0, hpBefore - dmg);
    this.recordDamage(sourceName, kind, credited, target.side, rawDmg, overkill);
    // Damage-kind totals describe damage DEALT to enemy targets only; ally damage taken is
    // tracked separately via damageTakenTotal/damageTakenPerTurn.
    if (enemyTarget) this.damageKindTotals[damageKind] += credited;
    target.lastActionDamaged = true;
    if (opts.attacker) {
      opts.attacker.lastActionHit = true;
      opts.attacker.lastActionDamaged = false;
    }
    if (!opts.silent) {
      this.addLog(this.turn, opts.attacker?.name ?? sourceName, `${opts.action ?? 'deals'} ${fmtNum(credited)} to ${target.name}`, { target: target.name, amount: credited, note: sourceName !== (opts.attacker?.name ?? '') && sourceName ? sourceName : undefined, side: target.side === 'ally' ? 'enemy' : 'ally' });
    }
    if (this.traceEvents) {
      const critApplied = opts.crit === true && (hpDamage > 0 || (target.isDummy && dmg > 0));
      this.traceDamageEvent(target, sourceName, kind, damageKind, opts, credited, opts.traceNote, critApplied);
      if (critApplied) {
        const actor: FighterState | string = opts.traceActor ?? opts.attacker ?? sourceName;
        const spellName = opts.spellName ?? this.spellNameFromSource(sourceName);
        this.traceEvent('crit', actor, {
          actorSide: typeof actor === 'object' ? actor.side : 'system',
          target,
          action: opts.action ?? 'critical hit',
          amount: credited,
          ...(opts.statusId ? { statusId: opts.statusId } : {}),
          source: sourceName,
          ...(spellName ? { spellName } : {}),
          crit: true,
          approx: opts.approx,
          control: opts.control,
          note: opts.traceNote,
        });
      }
    }
    // Damage wakes Sleeping creatures (any damage), modified by statusChance wake rules
    // (Dream Touch flat -1 = never wake from attacks; Siren cards flat -0.25 = 25% chance to stay asleep).
    if (hpDamage > 0 && this.hasStatus(target, 'sleeping')) {
      const wakeMods = this.scopedStatusActivation(target, 'sleeping', opts.attacker ?? null);
      const wakeChance = combineStatusActivation(1, wakeMods);
      const st = target.statuses.sleeping!;
      let wakes = false;
      if (wakeChance <= 0) wakes = false;
      else if (wakeChance >= 1) wakes = true;
      else if (this.rngMode === 'expected') {
        // Keep the residual skip probability as potency (1 = fully asleep, 0 = awake).
        const residual = Math.max(0, Math.min(1, (statusStrengthOf(st) || 1) * (1 - wakeChance)));
        if (residual <= 1e-9) wakes = true;
        else { st.potency = residual; st.weighted = true; }
      } else {
        const wakeSuccess = target.side === 'ally' ? this.rngMode === 'best' : this.rngMode === 'worst';
        wakes = wakeSuccess;
      }
      if (wakes) {
        this.removeStatus(target, 'sleeping', 'expire', { actor: opts.attacker ?? null });
        this.addLog(this.turn, target.name, 'wakes up', { side: target.side === 'ally' ? 'enemy' : 'ally', note: 'damaged while Sleeping' });
        // Vivid Nightmares: after an enemy wakes up from Sleeping, it takes 20% max Health damage.
        const wakeDmgPct = Math.max(0, this.customScopedSum(target, 'lc:wake-damage-pct', opts.attacker ?? null));
        if (wakeDmgPct > 0 && target.alive && depth < 3) {
          const wakeDmg = Math.max(1, Math.round(target.maxHp * wakeDmgPct));
          this.applyDamage(target, wakeDmg, 'Trait: Vivid Nightmares', 'trait', {
            attacker: opts.attacker ?? null, action: 'Vivid Nightmares wake damage', damageKind: 'indirect', depth: depth + 1,
          });
        }
      }
    }
    // Leeching heals the attacker for a share of post-mitigation health damage.
    if (opts.attacker && !opts.noLeech && opts.attacker !== target && hpDamage > 0 && opts.attacker.alive) {
      const leech = opts.attacker.statuses.leeching;
      if (leech) {
        const strength = Math.max(0.0001, this.statusStrength(leech));
        const healAmt = Math.round(hpDamage * SIM_CONSTANTS.leechingHealPct * strength);
        if (healAmt > 0) this.healCreature(opts.attacker, opts.attacker, healAmt, `Leeching${sourceName ? ` (${sourceName})` : ''}`, { isLeech: true, silent: true });
      }
    }
    // Minion hooks that trigger when the master takes damage (War, Spiderlings, Writhelings).
    if (hpDamage > 0 && target.alive && depth < 4) {
      this.triggerMinionAfterDamagedHooks(target, opts.attacker ?? null, hpDamage, damageKind, depth);
    }
    // Reflect/counter damage back to the attacker (attack/spell damage only, no recursive reflects).
    if (opts.attacker && !opts.noReflect && opts.attacker !== target && opts.attacker.alive && (damageKind === 'attack' || damageKind === 'spell') && target.reflects.length > 0 && depth < 4) {
      for (const r of target.reflects) {
        let amt = 0;
        if (r.mode === 'flat') amt = r.fraction;
        else if (r.mode === 'stat') amt = (r.stat ? target.stats[r.stat] : target.stats.defense) * r.fraction;
        else amt = (hpDamage > 0 ? hpDamage : dmg) * r.fraction;
        if (r.remaining != null) {
          if (r.remaining <= 0) continue;
          r.remaining -= 1;
        }
        amt = Math.round(amt);
        if (amt > 0) {
          this.applyDamage(opts.attacker, amt, `Reflect: ${target.name}`, 'other', {
            attacker: null, action: 'takes reflected damage', damageKind: r.damageKind ?? 'indirect', noReflect: true, noLeech: true, depth: depth + 1,
          });
        }
      }
    }
    if (target.hp <= 0) {
      if (target.isDummy) {
        // The training dummy absorbs the whole horizon of damage so DPS-style totals are comparable; TTK is recorded separately.
        target.hp = 0;
        if (!target.defeated) {
          target.defeated = true;
          this.addLog(this.turn, target.name, 'is defeated (damage continues on the training dummy)', { side: 'ally' });
          if (this.traceEvents) {
            this.traceEvent('death', opts.attacker ?? target, {
              actorSide: opts.attacker ? opts.attacker.side : target.side,
              target,
              action: 'is defeated',
              note: 'damage continues on the training dummy',
              source: sourceName,
              approx: opts.approx,
            });
          }
        }
      } else if (!opts.cannotKill) {
        this.kill(target, { attacker: opts.attacker ?? null, cause: sourceName, damageKind, approx: opts.approx });
      }
    }
    return hpDamage > 0 || target.isDummy ? dmg : 0;
  }

  private kill(target: FighterState, opts: { attacker?: FighterState | null; cause?: string; damageKind?: DamageKind; approx?: boolean } = {}): void {
    if (!target.alive) return;
    const hadRebirth = this.hasStatus(target, 'rebirth');
    const guardian = target.minions.find((m) => m.key === 'guardian-of-surathli');
    const attacker = opts.attacker ?? null;
    target.alive = false;
    target.hp = 0;
    target.statuses = {};
    target.barrier = 0;
    target.defending = false;
    target.provoking = false;
    target.minions = [];
    target.reflects = [];
    for (const r of target.redirects) if (r.remaining > 0) this.activeRedirects = Math.max(0, this.activeRedirects - 1);
    target.redirects = [];
    target.preventions = [];
    // Death resets stats to start-of-battle/base values and clears in-battle deltas.
    if (SIM_CONSTANTS.statLossOnDeathReset) {
      const base = target.startStats ?? target.ref?.stats ?? target.stats;
      if (base) {
        target.stats = cloneStats(base);
        target.maxHp = Math.max(1, Math.round(base.health));
      }
      target.inBattleDeltas = {};
    }
    if (target.side === 'ally') {
      this.addLog(this.turn, target.name, 'is defeated', { note: 'ally', side: 'enemy' });
    } else {
      this.addLog(this.turn, target.name, 'is defeated', { side: 'ally' });
    }
    if (this.traceEvents) {
      this.traceEvent('death', attacker ?? target, {
        actorSide: attacker ? attacker.side : target.side,
        target,
        action: 'is defeated',
        source: opts.cause,
        approx: opts.approx,
      });
    }
    if (attacker) {
      attacker.lastActionKilled = true;
      if (target.side !== attacker.side) this.emitEvent('after_kill', { actor: attacker, subject: attacker, target, outcome: 'kill' });
    }
    this.emitEvent('after_death', { actor: attacker, subject: target, target, outcome: 'died', damageKind: opts.damageKind });
    // after_death triggers may have resurrected the target.
    if (!target.alive) {
      if (hadRebirth) {
        const consumed = target.statuses.rebirth;
        void consumed;
        if (this.resurrectCreature(target, SIM_CONSTANTS.rebirthHealthPct, target, 'Rebirth')) {
          this.addLog(this.turn, target.name, 'is resurrected by Rebirth', { side: target.side === 'ally' ? 'enemy' : 'ally' });
        }
      } else if (guardian) {
        target.minions = [];
        if (this.resurrectCreature(target, 1, target, 'Guardian of Surathli')) {
          this.grantBarrierTo(target, target.maxHp, target, 'Guardian of Surathli');
        }
      }
    }
    if (!target.alive) {
      if (target.side === 'ally') this.deaths += 1;
      this.emitEvent('after_ally_death', { actor: attacker, subject: target, target, outcome: 'died' });
      if (attacker && attacker.alive && target.side !== attacker.side) this.triggerMinionAfterMasterKill(attacker);
    }
  }

  private statsForHighestInt(side: 'ally' | 'enemy' = 'ally'): number {
    const list = this.aliveOnSide(side);
    return Math.max(1, ...list.map((a) => a.stats.intelligence));
  }

  private burningPotencyOnApply(inflictor: FighterState, target: FighterState, opts: { potencyScale?: number; sourceName?: string } = {}): number {
    const base = SIM_CONSTANTS.dotPotencyPct * inflictor.stats.intelligence;
    let mult = 1;
    // Book of the Arsonist-like modifiers are applied at tick time; Master of Efreets applies on infliction.
    const perEfreet = this.maxTraitFlagOn(inflictor.side, (m) => m.burningPotencyPerEfreet);
    if (perEfreet > 0) {
      const count = this.aliveOnSide(inflictor.side).filter((a) => a.family.toLowerCase() === 'efreet').length;
      mult *= 1 + perEfreet * count;
    }
    void target;
    return base * mult * (opts.potencyScale ?? 1);
  }

  /** Burning potency boosts compound but are capped at burningPotencyMultiplierCap x the starting potency. */
  private capBurningPotency(st: StatusState, potency: number): number {
    return capBurningPotencyValue(st.basePotency, potency);
  }

  private multiplyBurningPotency(st: StatusState, factor: number): void {
    if (!Number.isFinite(factor) || factor <= 0) return;
    if (!(st.basePotency > 0)) st.basePotency = Math.max(0, st.potency);
    st.potency = boostBurningPotencyValue(st.basePotency, st.potency, factor);
  }

  private setBurningPotency(st: StatusState, potency: number, basePotency?: number): void {
    if (basePotency != null && basePotency > st.basePotency) st.basePotency = basePotency;
    if (!(st.basePotency > 0)) st.basePotency = Math.max(0, basePotency ?? st.potency);
    st.potency = this.capBurningPotency(st, Math.max(st.potency, potency));
  }

  private burningIsPermanent(targetSide: 'ally' | 'enemy'): boolean {
    // Opposing side's Infinite Inferno makes this side's Burning permanent; own side needs In Flames too.
    const opposing = this.opposingSide(targetSide);
    if (this.anyTraitOn(opposing, (m) => !!m.infiniteInferno)) return true;
    if (this.anyTraitOn(targetSide, (m) => !!m.infiniteInferno) && this.anyTraitOn(targetSide, (m) => !!m.inFlames)) return true;
    return false;
  }

  private applyStatus(target: FighterState, statusInput: StatusId | SimStatus | string, opts: {
    potency?: number; turns?: number | 'default' | 'permanent'; sourceName: string; inflictor: FighterState | null;
    chance?: number; permanent?: boolean; overwrite?: boolean; silent?: boolean; noEvents?: boolean; keyword?: StatusDuration; approx?: boolean;
    /** Static rules scoped to the cast gem's spell (e.g. "Duration Increased By 1"). */
    gemRules?: RuleMods | null;
  }): boolean {
    if (!target.alive) return false;
    const status = normalizeStatusId(statusInput) ?? (statusInput as StatusId);
    const def = STATUS_REGISTRY[status];
    if (!def) return false;
    const chance = opts.chance ?? 1;
    if (chance <= 0) return false;
    // Immunity (Immune buff, statusImmunity rules, side-wide Burning immunity, legacy traits).
    if (this.statusImmune(target, status, opts.inflictor)) return false;
    if (status === 'burning' && this.anyTraitOn(target.side, (m) => !!m.burningImmuneAllies)) return false;
    const existing = target.statuses[status];
    if (!existing && def.beneficial) {
      const buffCap = this.customActionCap(target, 'buffs_gained');
      if (buffCap != null) {
        const cur = target.turnCounters.buffs_gained ?? 0;
        if (cur >= buffCap) {
          this.noteLimit(`${target.name} reached the custom buff-gain limit (${buffCap}/turn)`);
          return false;
        }
        target.turnCounters.buffs_gained = cur + 1;
      }
    }
    if (!existing && !this.claimActionCounter(target, 'statuses_gained')) return false;

    const chanceWeight = this.rngMode === 'expected' && chance < 1 ? chance : 1;
    const weighted = chanceWeight < 1;
    const inflictor = opts.inflictor;
    const sourceMatches = (): Pick<StatusState, 'sourceName' | 'sourceSlot' | 'sourceSide' | 'sourceUid' | 'sourceClass'> => ({
      sourceName: opts.sourceName,
      sourceSlot: inflictor?.slot ?? null,
      sourceSide: inflictor?.side ?? null,
      sourceUid: inflictor?.uid ?? null,
      sourceClass: inflictor?.klass ?? 'Sorcery',
    });
    // Scope-aware status modifiers: owner self rules + target's side allies scope +
    // opposing side enemies scope + all-creatures scope (+ cast gem rules when present).
    const statusBags: RuleMods[] = [];
    const pushStatusBag = (bag: RuleMods | null | undefined): void => {
      if (bag && !statusBags.includes(bag)) statusBags.push(bag);
    };
    pushStatusBag(inflictor?.rules);
    pushStatusBag(target.rules);
    for (const bag of this.scopedBagsFor(target, inflictor)) pushStatusBag(bag);
    pushStatusBag(opts.gemRules);
    let potencyByStatus = 0;
    let potencyMult = 1;
    for (const bag of statusBags) {
      potencyByStatus += bag.statusPotencyByStatus[status] ?? 0;
      potencyMult *= Math.max(0, bag.statusPotencyMult ?? 1);
    }
    const potencyBonus = Math.max(0, 1 + potencyByStatus) * potencyMult;
    let durationFactor: number | null = null;
    let durMult = 1;
    let flatDuration = 0;
    for (const bag of statusBags) {
      const df = bag.statusDurationByStatus[status];
      if (df != null) durationFactor = durationFactor == null ? df : durationFactor * df;
      durMult *= Math.max(0, bag.statusDurationMult ?? 1);
      flatDuration += (bag.statusDurationFlat ?? 0) + (bag.statusDurationFlatByStatus[status] ?? 0);
    }
    const lastsForeverRule = def.beneficial
      ? statusBags.some((bag) => !!bag.buffsLastForever)
      : (def.harmful && statusBags.some((bag) => !!bag.debuffsLastForever));
    const permanentReq = !!opts.permanent || opts.turns === 'permanent' || String(opts.keyword) === 'permanent' || lastsForeverRule;
    let turns: number;
    if (opts.turns != null && opts.turns !== 'default') {
      if (opts.turns === 'permanent') turns = Infinity;
      else if (typeof opts.turns === 'number' && !Number.isFinite(opts.turns)) turns = Infinity;
      else turns = Math.max(1, Math.round(opts.turns));
    } else if (permanentReq) turns = Infinity;
    else if (typeof def.defaultDuration === 'number') turns = def.defaultDuration;
    else turns = Infinity;
    if (Number.isFinite(turns)) {
      turns = Math.max(1, Math.round(turns * durMult));
    }
    if (durationFactor != null) {
      if (!Number.isFinite(durationFactor) || durationFactor >= 100) turns = Infinity;
      else if (Number.isFinite(turns)) turns = Math.max(1, Math.round(turns * Math.max(0, durationFactor)));
      else if (durationFactor === 0) turns = 0;
    }
    if (Number.isFinite(turns) && Number.isFinite(flatDuration) && flatDuration !== 0) {
      turns = Math.max(1, Math.round(turns + flatDuration));
    }
    const keyword = opts.keyword ?? (typeof def.defaultDuration === 'string' ? def.defaultDuration : undefined);
    if (keyword && String(keyword) !== 'permanent' && (opts.turns == null || opts.turns === 'default')) turns = Infinity;
    const potencyRaw = opts.potency;
    const resistant = def.kind === 'debuff' ? this.statusResistant(target, status) : false;
    const durKeyword: StatusDuration | undefined =
      keyword === 'until_expired' ? 'until_removed' : (keyword as StatusDuration | undefined);

    // Conflicts: Scorned and Silenced overwrite each other.
    if (status === 'scorned' && target.statuses.silenced) this.removeStatus(target, 'silenced', 'remove', { silent: true, actor: inflictor });
    if (status === 'silenced' && target.statuses.scorned) this.removeStatus(target, 'scorned', 'remove', { silent: true, actor: inflictor });

    // Barrier status maps onto the numeric barrier pool (max-replace, capped at 200% highest stat).
    if (status === 'barrier') {
      const amount = (potencyRaw != null && potencyRaw > 0 ? potencyRaw : target.barrier) * potencyBonus;
      const added = this.grantBarrierTo(target, amount, inflictor, opts.sourceName, undefined, opts.approx);
      return added > 0 || target.barrier > 0;
    }

    if (status === 'burning') {
      const permanent = permanentReq || this.burningIsPermanent(target.side);
      let p = potencyRaw != null && potencyRaw > 0 ? potencyRaw : 0;
      if (p <= 0) p = inflictor ? this.burningPotencyOnApply(inflictor, target) : SIM_CONSTANTS.dotPotencyPct * Math.max(1, this.statsForHighestInt(target.side === 'ally' ? 'ally' : 'enemy'));
      p *= chanceWeight * potencyBonus;
      const sourceDealt = inflictor ? this.maxTraitOnFighter(inflictor, (m) => m.burningDealtPct) : 0;
      const next: StatusState = {
        status, potency: p, basePotency: p, turns: permanent ? Infinity : turns,
        ...sourceMatches(), burningDealtPct: sourceDealt, permanent, durationKeyword: permanent ? undefined : durKeyword,
        resistant, weighted,
      };
      if (existing) {
        const oldPotency = existing.potency;
        const keepNewSource = next.potency >= oldPotency;
        const oldBase = existing.basePotency > 0 ? existing.basePotency : oldPotency;
        existing.basePotency = Math.max(oldBase, next.basePotency);
        existing.potency = this.capBurningPotency(existing, Math.max(oldPotency, next.potency));
        existing.turns = permanent ? Infinity : Math.max(existing.turns, turns);
        existing.permanent = existing.permanent || permanent;
        existing.resistant = existing.resistant || resistant;
        if (keepNewSource) {
          existing.sourceName = next.sourceName;
          existing.burningDealtPct = next.burningDealtPct;
          existing.sourceSlot = next.sourceSlot;
          existing.sourceSide = next.sourceSide;
          existing.sourceUid = next.sourceUid;
          existing.sourceClass = next.sourceClass;
        }
      } else {
        target.statuses.burning = next;
      }
      this.recordStatusApplied(target, status, inflictor, opts);
      return true;
    }

    if (status === 'poisoned' || status === 'bleeding') {
      let p = potencyRaw != null && potencyRaw > 0 ? potencyRaw : 0;
      if (status === 'bleeding') {
        // Potency stores a multiplier on the 30% current-HP tick (legacy: 1 deterministic, 0.5 @ 50% expected).
        const nextPotency = (p > 0 ? p * chanceWeight : chanceWeight) * potencyBonus;
        const next: StatusState = {
          status, potency: nextPotency, basePotency: nextPotency, turns: permanentReq ? Infinity : turns,
          ...sourceMatches(), burningDealtPct: 0, durationKeyword: durKeyword, resistant, weighted,
        };
        if (existing) {
          const oldPotency = existing.potency;
          const keepNewSource = nextPotency >= oldPotency;
          const oldBase = existing.basePotency > 0 ? existing.basePotency : oldPotency;
          existing.basePotency = Math.max(oldBase, next.basePotency);
          existing.potency = this.capBurningPotency(existing, Math.max(oldPotency, nextPotency));
          existing.turns = permanentReq ? Infinity : Math.max(existing.turns, turns);
          if (keepNewSource) {
            existing.sourceName = next.sourceName; existing.sourceSlot = next.sourceSlot; existing.sourceSide = next.sourceSide;
            existing.sourceUid = next.sourceUid; existing.sourceClass = next.sourceClass;
          }
        } else target.statuses[status] = next;
        this.recordStatusApplied(target, status, inflictor, opts);
        return true;
      }
      if (p <= 0) p = inflictor ? SIM_CONSTANTS.dotPotencyPct * inflictor.stats.attack : SIM_CONSTANTS.dotPotencyPct * Math.max(1, this.statsForHighestInt(target.side));
      p *= chanceWeight * potencyBonus;
      const next: StatusState = {
        status, potency: p, basePotency: p, turns: permanentReq ? Infinity : turns,
        ...sourceMatches(), burningDealtPct: 0, durationKeyword: durKeyword, resistant, weighted,
      };
      if (existing) {
        const oldPotency = existing.potency;
        const keepNewSource = p >= oldPotency;
        const oldBase = existing.basePotency > 0 ? existing.basePotency : oldPotency;
        existing.basePotency = Math.max(oldBase, next.basePotency);
        existing.potency = this.capBurningPotency(existing, Math.max(oldPotency, p));
        existing.turns = permanentReq ? Infinity : Math.max(existing.turns, turns);
        if (keepNewSource) {
          existing.sourceName = next.sourceName; existing.sourceSlot = next.sourceSlot; existing.sourceSide = next.sourceSide;
          existing.sourceUid = next.sourceUid; existing.sourceClass = next.sourceClass;
        }
      } else target.statuses[status] = next;
      this.recordStatusApplied(target, status, inflictor, opts);
      return true;
    }

    if (status === 'bomb') {
      let p = potencyRaw != null && potencyRaw > 0 ? potencyRaw : 0;
      if (p <= 0 && inflictor) p = SIM_CONSTANTS.bombAfflictorSpeedPct * inflictor.stats.speed;
      p *= chanceWeight * potencyBonus;
      const next: StatusState = {
        status, potency: p, basePotency: p, turns: Infinity, ...sourceMatches(), burningDealtPct: 0,
        durationKeyword: 'until_detonated', resistant, weighted,
      };
      if (existing) {
        const keepNewSource = next.potency >= existing.potency;
        existing.potency = Math.max(existing.potency, next.potency);
        existing.basePotency = Math.max(existing.basePotency, next.basePotency);
        if (keepNewSource) {
          existing.sourceName = next.sourceName; existing.sourceSlot = next.sourceSlot; existing.sourceSide = next.sourceSide;
          existing.sourceUid = next.sourceUid; existing.sourceClass = next.sourceClass;
        }
      } else target.statuses.bomb = next;
      this.recordStatusApplied(target, status, inflictor, opts);
      return true;
    }

    if (status === 'mania') {
      const snapshot = potencyRaw != null && potencyRaw > 0 ? potencyRaw : this.totalHealedAllCreatures * SIM_CONSTANTS.maniaHealedPct;
      const p = snapshot * chanceWeight * potencyBonus;
      const next: StatusState = {
        status, potency: p, basePotency: p, turns: turns === Infinity ? SIM_CONSTANTS.maniaTurns : turns,
        ...sourceMatches(), burningDealtPct: 0, maniaHealed: p, resistant, weighted,
      };
      if (existing) {
        existing.turns = Math.max(existing.turns, next.turns);
        if (p >= existing.potency) {
          existing.potency = p; existing.basePotency = p; existing.maniaHealed = p;
          existing.sourceName = next.sourceName; existing.sourceSlot = next.sourceSlot; existing.sourceSide = next.sourceSide;
          existing.sourceUid = next.sourceUid; existing.sourceClass = next.sourceClass;
        }
      } else target.statuses.mania = next;
      this.recordStatusApplied(target, status, inflictor, opts);
      return true;
    }

    if (status === 'inverted') {
      const offset = (potencyRaw != null && potencyRaw > 0 ? potencyRaw * chanceWeight : target.maxHp) * potencyBonus;
      const next: StatusState = {
        status, potency: offset, basePotency: offset, turns: Infinity, ...sourceMatches(), burningDealtPct: 0,
        durationKeyword: 'until_offset', invertedOffset: 0, resistant, weighted,
      };
      if (existing) {
        existing.turns = Infinity;
        if (offset >= existing.potency) {
          existing.potency = offset; existing.basePotency = offset;
          existing.sourceName = next.sourceName; existing.sourceSlot = next.sourceSlot; existing.sourceSide = next.sourceSide;
          existing.sourceUid = next.sourceUid; existing.sourceClass = next.sourceClass;
        }
      } else target.statuses.inverted = next;
      this.recordStatusApplied(target, status, inflictor, opts);
      return true;
    }

    // Presence / control / modifier statuses: potency carries the expected chance weight.
    let potency = (potencyRaw != null ? Math.max(0, potencyRaw) : 1) * chanceWeight * potencyBonus;
    if (potency === 0 && potencyRaw == null) potency = chanceWeight;
    const isIndependentStatus = status === 'agile' || status === 'savage';
    if (existing) {
      if (def.refresh === 'none' && !opts.overwrite) {
        // Reapplying an until-removed/until-action buff while present does not refresh it.
      } else if (def.refresh === 'replace') {
        existing.turns = turns;
        existing.potency = potency;
        existing.basePotency = potency;
        existing.sourceName = opts.sourceName;
        existing.sourceSlot = inflictor?.slot ?? null;
        existing.sourceSide = inflictor?.side ?? null;
        existing.sourceUid = inflictor?.uid ?? null;
        existing.sourceClass = inflictor?.klass ?? 'Sorcery';
        existing.resistant = resistant;
      } else {
        existing.turns = Math.max(existing.turns, turns);
        const keepNewSource = potency >= existing.potency;
        existing.potency = Math.max(existing.potency, potency);
        existing.basePotency = Math.max(existing.basePotency, potency);
        existing.resistant = existing.resistant || resistant;
        if (isIndependentStatus && inflictor && existing.sourceUid && inflictor.uid !== existing.sourceUid) {
          existing.independentChances = [...(existing.independentChances ?? []), status === 'agile' ? SIM_CONSTANTS.agileDodgeChancePct : SIM_CONSTANTS.savageCritChancePct];
        }
        if (keepNewSource) {
          existing.sourceName = opts.sourceName;
          existing.sourceSlot = inflictor?.slot ?? null;
          existing.sourceSide = inflictor?.side ?? null;
          existing.sourceUid = inflictor?.uid ?? null;
          existing.sourceClass = inflictor?.klass ?? '';
        }
      }
    } else {
      target.statuses[status] = {
        status, potency, basePotency: potency, turns: permanentReq ? Infinity : turns,
        ...sourceMatches(), burningDealtPct: 0, durationKeyword: durKeyword, resistant, weighted,
        ...(status === 'frozen' ? { frozenTurns: 0 } : {}),
      };
    }
    this.recordStatusApplied(target, status, inflictor, opts);
    return true;
  }

  private refreshArtifactStatusStats(target: FighterState): void {
    const hasDisarmed = this.hasStatus(target, 'disarmed');
    const hasProficient = this.hasStatus(target, 'proficient');
    if (!target.artifactStatusBase) {
      if (!hasDisarmed && !hasProficient) return;
      target.artifactStatusBase = cloneStats(target.stats);
    }
    const next = cloneStats(target.artifactStatusBase);
    const contrib = target.artifactStatContrib ?? {};
    const prof = target.artifactProficientBonus ?? {};
    for (const k of ['health', 'attack', 'intelligence', 'defense', 'speed'] as StatKey[]) {
      if (hasDisarmed && k !== 'health') next[k] -= contrib[k] ?? 0;
      if (hasProficient && !(hasDisarmed && k !== 'health')) next[k] += prof[k] ?? 0;
      next[k] = k === 'defense' ? Math.max(0, next[k]) : Math.max(1, next[k]);
    }
    target.stats = next;
    target.maxHp = Math.max(1, Math.round(next.health));
    target.hp = Math.min(target.hp, target.maxHp);
    if (!hasDisarmed && !hasProficient) target.artifactStatusBase = undefined;
  }

  private recordStatusApplied(target: FighterState, status: StatusId, inflictor: FighterState | null, opts: { sourceName: string; silent?: boolean; noEvents?: boolean; approx?: boolean }): void {
    this.counters.statusApplications += 1;
    this.statusAppliedCounts[status] = (this.statusAppliedCounts[status] ?? 0) + 1;
    if (status === 'disarmed' || status === 'proficient') this.refreshArtifactStatusStats(target);
    if (opts.approx) {
      const st = target.statuses[status];
      if (st) st.approx = true;
    }
    if (this.traceEvents) {
      this.traceEvent('statusApply', inflictor ?? opts.sourceName, {
        actorSide: inflictor ? inflictor.side : 'system',
        target,
        action: `applies ${status}`,
        statusId: status,
        source: opts.sourceName,
        approx: opts.approx,
      });
    }
    if (opts.noEvents) return;
    this.emitEvent('after_status_applied', { actor: inflictor, subject: target, target, status, outcome: 'applied', sourceName: opts.sourceName });
    if (STATUS_REGISTRY[status]?.beneficial) {
      this.emitEvent('after_buff_gained', { actor: inflictor, subject: target, target, status, outcome: 'applied', sourceName: opts.sourceName });
    }
  }

  private maxTraitOnFighter(f: FighterState, fn: (m: TraitModel) => number | undefined): number {
    let max = 0;
    for (const m of f.traitModels) {
      const v = fn(m);
      if (v && v > max) max = v;
    }
    return max;
  }

  private applyBurningFrom(inflictor: FighterState, target: FighterState, sourceName: string, opts: { potencyScale?: number; chance?: number; approx?: boolean; gemRules?: RuleMods | null } = {}): void {
    if (!target.alive) return;
    const potency = this.burningPotencyOnApply(inflictor, target, { potencyScale: opts.potencyScale });
    this.applyStatus(target, 'burning', { potency, sourceName, inflictor, chance: opts.chance, approx: opts.approx, gemRules: opts.gemRules });
  }

  private applyAttackStatuses(attacker: FighterState, target: FighterState, trait: TraitModel | null, status: SimStatus): void {
    if (!target.alive) return;
    const sourceName = trait ? `Trait: ${trait.name}` : 'Attack';
    if (status === 'burning') {
      this.applyBurningFrom(attacker, target, sourceName);
    } else if (status === 'poisoned') {
      this.applyStatus(target, 'poisoned', { potency: SIM_CONSTANTS.dotPotencyPct * attacker.stats.attack, sourceName, inflictor: attacker });
    } else if (status === 'bleeding') {
      this.applyStatus(target, 'bleeding', { potency: 0, sourceName, inflictor: attacker });
    } else {
      this.applyStatus(target, status, { potency: 1, sourceName, inflictor: attacker });
    }
  }

  /** Damage of one Burning tick on target, including defenses and taken modifiers but not post-tick effects. */
  private burningTickRaw(target: FighterState, st: StatusState): number {
    if (st.status !== 'burning') return 0;
    const inflictor = this.findFighter(st.sourceSide, st.sourceSlot, st.sourceUid ?? null);
    const indirectPct = inflictor ? inflictor.dealtPct.indirect : 0;
    const sourceClass = inflictor?.klass ?? st.sourceClass;
    let mods = 1 + indirectPct + st.burningDealtPct;
    mods *= classMod(sourceClass, target.klass);
    if (inflictor?.alwaysStrong) mods *= 2;
    mods *= this.targetTakenMult(target, 'indirect', inflictor, { burning: true });
    const amount = st.potency * mods - SIM_CONSTANTS.indirectDefensePct * target.stats.defense;
    return Math.max(0, Math.round(amount));
  }

  private poisonedTickRaw(target: FighterState, st: StatusState): number {
    const inflictor = this.findFighter(st.sourceSide, st.sourceSlot, st.sourceUid ?? null);
    const indirectPct = inflictor ? inflictor.dealtPct.indirect : 0;
    const sourceClass = inflictor?.klass ?? st.sourceClass;
    let mods = 1 + indirectPct;
    mods *= classMod(sourceClass, target.klass);
    if (inflictor?.alwaysStrong) mods *= 2;
    mods *= this.targetTakenMult(target, 'indirect', inflictor, { statusTaken: ['poisoned'] });
    if (st.resistant) mods *= 1 - 0.66;
    return Math.max(0, Math.round(st.potency * mods - SIM_CONSTANTS.indirectDefensePct * target.stats.defense));
  }

  private bleedingTickRaw(target: FighterState, st?: StatusState): number {
    // Potency stores the probability-weighted damage factor for Bleeding (1 for deterministic sources).
    const factor = st && st.potency > 0 ? st.potency : 1;
    const potency = SIM_CONSTANTS.dotPotencyPct * target.hp * factor;
    let mods = 1;
    mods *= this.targetTakenMult(target, 'indirect', null, { statusTaken: ['bleeding'] });
    return Math.max(0, Math.round(potency * mods - SIM_CONSTANTS.indirectDefensePct * target.stats.defense));
  }

  private findFighter(side: 'ally' | 'enemy' | null, slot: number | null, uid: string | null = null): FighterState | null {
    if (uid) {
      if (side === 'ally' || side == null) {
        const hit = this.allies.find((a) => a.uid === uid);
        if (hit) return hit;
      }
      if (side === 'enemy' || side == null) {
        const hit = this.enemies.find((e) => e.uid === uid);
        if (hit) return hit;
      }
    }
    if (side === 'ally') return this.allies.find((a) => a.slot === slot) ?? null;
    if (side === 'enemy' && slot == null) return this.enemies[0] ?? null;
    if (side === 'enemy') return this.enemies.find((e) => e.slot === slot) ?? null;
    return null;
  }

  /* ---------------------------------------------------------------------- */
  /* Burning tick effects                                                    */
  /* ---------------------------------------------------------------------- */

  private triggerAfterBurningDamage(
    target: FighterState,
    tickDamage: number,
    sourceLabel: string,
    opts: { damageTaken: boolean } = { damageTaken: true },
  ): void {
    if (tickDamage <= 0) return;
    // Traits that trigger when "an enemy takes Burning damage" belong to the side opposing the Burning target.
    const ownerSide = this.opposingSide(target.side);
    const ownerTargets = this.aliveOnSide(target.side);

    // Damage-triggered traits only fire when Burning actually dealt damage, not when Burning heals (In Flames).
    if (opts.damageTaken) {
      // Living Flame (Frostfire Efreet): max 30% of the damage to all other enemies (non-stacking).
      const livingPct = this.maxTraitFlagOn(ownerSide, (m) => m.livingFlamePct);
      if (livingPct > 0 && ownerTargets.length > 0) {
        const others = ownerTargets.filter((e) => e !== target);
        for (const other of others) {
          const dmg = Math.max(0, Math.round(tickDamage * livingPct));
          if (dmg > 0) this.applyDamage(other, dmg, 'Trait: Living Flame', 'trait', { action: 'Living Flame splash' });
        }
      }

      // Ceaseless Flame: chance to repeat damage; player-centric bounds depend on the trait owner's side.
      const ceaseless = this.maxTraitFlagOn(ownerSide, (m) => m.burningSecondTickChance ?? 0);
      if (ceaseless > 0) {
        const expectedReps = ceaseless / Math.max(0.01, 1 - ceaseless);
        const ownerFavored = (ownerSide === 'ally' && this.rngMode === 'best') || (ownerSide === 'enemy' && this.rngMode === 'worst');
        const reps = this.rngMode === 'expected' ? Math.min(3, expectedReps) : ownerFavored ? 3 : 0;
        if (reps > 0 && target.alive) {
          const extra = Math.round(tickDamage * reps);
          this.applyDamage(target, extra, 'Trait: Ceaseless Flame', 'burning', { action: 'Ceaseless Flame repeat' });
        }
      }
    }

    // Hot Streak / Conflagration trigger when an ally is damaged OR healed by Burning (designed behavior).
    if (target.side === 'ally') {
      const hot = this.maxPerkFlag((m) => m.hotStreakPct ?? 0);
      if (hot > 0) {
        const prev = this.hotStreakMult;
        this.hotStreakMult = Math.min(1.5, prev * (1 + hot));
        const ratio = this.hotStreakMult / prev;
        if (ratio > 1) {
          for (const f of this.allFighterStates()) {
            for (const st of Object.values(f.statuses)) {
              if (st && st.status === 'burning') this.multiplyBurningPotency(st, ratio);
            }
          }
        }
      }
      // Conflagration perk: when an ally is damaged/healed by Burning, a random enemy takes a % of it.
      const confl = this.maxPerkFlag((m) => m.conflagrationPct ?? 0);
      if (confl > 0 && enemyTargetAlive(this)) {
        const tgt = this.aliveEnemies()[0];
        const amount = Math.max(0, Math.round(tickDamage * confl));
        if (amount > 0) this.applyDamage(tgt, amount, 'Perk: Conflagration', 'other', { action: 'Conflagration' });
      }
    }

    // The source label is included in the breakdown through applyDamage calls above.
    void sourceLabel;
    void this.index;
  }

  private statusSource(st: StatusState): FighterState | null {
    return this.findFighter(st.sourceSide ?? null, st.sourceSlot ?? null, st.sourceUid ?? null);
  }

  private tickStatuses(f: FighterState): void {
    if (!f.alive) return;
    // Burning
    const burn = f.statuses.burning;
    if (burn) {
      const healMode = this.anyTraitOn(f.side, (m) => !!m.inFlamesHeal)
        || (f.side === 'ally' && this.anyPerk((m) => !!m.alliesHealedByBurning));
      const raw = this.burningTickRaw(f, burn);
      const healByRules = f.rules.flags.burningHeals === true || this.aliveOnSide(f.side).some((x) => x.rules.flags.burningHeals);
      if (healMode || healByRules) {
        const healed = Math.min(raw, f.maxHp - f.hp);
        f.hp += healed;
        if (f.side === 'ally') this.healingTotal += healed;
        this.totalHealedAllCreatures += healed;
        if (healed > 0) f.lastActionHealed = true;
        this.counters.statusTicks += 1;
        this.addLog(this.turn, f.name, `Burning heals ${fmtNum(healed)}`, { side: f.side, note: 'In Flames / Living Flame' });
        if (this.traceEvents) {
          this.traceEvent('statusTick', f, {
            target: f,
            action: 'Burning heals',
            amount: healed,
            statusId: 'burning',
            source: 'In Flames / Living Flame',
            approx: burn.approx === true,
          });
        }
        this.emitEvent('after_status_tick', { actor: null, subject: f, target: f, status: 'burning', amount: healed, outcome: 'healed' });
        this.triggerAfterBurningDamage(f, raw, 'Burning', { damageTaken: false });
      } else if (raw > 0) {
        const dealt = this.applyDamage(f, raw, 'Burning', 'burning', {
          action: 'takes Burning damage', silent: false, damageKind: 'indirect',
          traceKind: 'statusTick', statusId: 'burning', approx: burn.approx === true,
          traceActor: this.traceEvents ? (this.statusSource(burn) ?? f) : undefined,
        });
        this.counters.statusTicks += 1;
        this.emitEvent('after_status_tick', { actor: null, subject: f, target: f, status: 'burning', amount: raw, outcome: dealt > 0 ? 'damaged' : 'blocked' });
        if (dealt > 0) this.triggerAfterBurningDamage(f, raw, 'Burning', { damageTaken: true });
      }
    }
    // Poisoned
    const pois = f.statuses.poisoned;
    if (pois && f.alive) {
      let raw = this.poisonedTickRaw(f, pois);
      const poisonCapPct = Math.max(0, Math.min(1, this.customScopedSum(f, 'lc:poisoned-damage-cap-pct', null)));
      if (poisonCapPct > 0 && raw > f.hp * poisonCapPct) raw = Math.max(0, Math.round(f.hp * poisonCapPct));
      if (raw > 0) {
        this.applyDamage(f, raw, 'Poisoned', 'poisoned', {
          action: 'takes Poisoned damage', damageKind: 'indirect',
          traceKind: 'statusTick', statusId: 'poisoned', approx: pois.approx === true,
          traceActor: this.traceEvents ? (this.statusSource(pois) ?? f) : undefined,
        });
        this.counters.statusTicks += 1;
        this.emitEvent('after_status_tick', { actor: null, subject: f, target: f, status: 'poisoned', amount: raw, outcome: 'damaged' });
      }
    }
    // Bleeding
    const bleed = f.statuses.bleeding;
    if (bleed && f.alive) {
      let raw = this.bleedingTickRaw(f, bleed);
      if (this.statusResistant(f, 'bleeding')) raw = Math.round(raw * (1 - 0.66));
      if (raw > 0) {
        this.applyDamage(f, raw, 'Bleeding', 'bleeding', {
          action: 'takes Bleeding damage', damageKind: 'indirect',
          traceKind: 'statusTick', statusId: 'bleeding', approx: bleed.approx === true,
          traceActor: this.traceEvents ? (this.statusSource(bleed) ?? f) : undefined,
        });
        this.counters.statusTicks += 1;
        this.emitEvent('after_status_tick', { actor: null, subject: f, target: f, status: 'bleeding', amount: raw, outcome: 'damaged' });
      }
    }
    // Bomb detonates at the start of the afflicted creature's turn.
    const bomb = f.statuses.bomb;
    if (bomb && f.alive) {
      const source = this.findFighter(bomb.sourceSide, bomb.sourceSlot, bomb.sourceUid ?? null);
      const rawBase = bomb.potency > 0 ? bomb.potency : (source ? SIM_CONSTANTS.bombAfflictorSpeedPct * source.stats.speed : 0);
      let mods = 1 + (source?.dealtPct.indirect ?? 0);
      mods *= source ? (source.alwaysStrong ? 2 : classMod(source.klass, f.klass)) : classMod(bomb.sourceClass, f.klass);
      mods *= this.outgoingStatusMult(source ?? ({ rules: createRuleMods(), statuses: {} } as unknown as FighterState), 'indirect');
      mods *= this.targetTakenMult(f, 'indirect', source, { statusTaken: ['bomb'] });
      const dmg = Math.max(0, Math.round(rawBase * mods - SIM_CONSTANTS.indirectDefensePct * f.stats.defense));
      if (dmg > 0) {
        this.applyDamage(f, dmg, 'Bomb', 'other', {
          action: 'takes Bomb damage', damageKind: 'indirect',
          traceKind: 'statusTick', statusId: 'bomb', approx: bomb.approx === true,
          traceActor: this.traceEvents ? (source ?? f) : undefined,
        });
      }
      // Additional detonations: Dimensional Stability (flat), Master of Toxdwellers (independent
      // 50% per Toxdweller on the rule owner's side), Deathwalker's Destruction (repeat chance).
      const toxChancePer = Math.max(0, this.customScopedSum(f, 'lc:bomb-extra-detonation-toxdwellers', source));
      const toxSide = source ? source.side : this.opposingSide(f.side);
      const toxCount = this.allOnSide(toxSide).filter((x) => x.alive && (x.family || '').toLowerCase().includes('toxdweller')).length;
      const toxExtra = toxChancePer * toxCount;
      const flatExtra = Math.max(0, this.customScopedSum(f, 'lc:bomb-extra-detonations', source));
      const repeatChance = clamp01(this.customScopedSum(f, 'lc:bomb-repeat-chance', source));
      let extraDetonations = 0;
      if (this.rngMode === 'expected') {
        extraDetonations = flatExtra + toxExtra;
        if (repeatChance > 0 && repeatChance < 1) extraDetonations += Math.min(10, repeatChance / (1 - repeatChance));
        else if (repeatChance >= 1) extraDetonations += 10;
      } else {
        const favorsDefenderSide = f.side === 'ally' ? this.rngMode === 'best' : this.rngMode === 'worst';
        const proc = (p: number) => (p >= 1 || (p > 0 && (f.side === 'ally' ? (this.rngMode === 'worst') : (this.rngMode === 'best'))));
        extraDetonations = Math.floor(flatExtra);
        if (toxChancePer > 0) extraDetonations += proc(toxChancePer) ? toxCount : 0;
        if (repeatChance > 0 && (f.side === 'enemy' ? this.rngMode === 'best' : this.rngMode === 'worst')) extraDetonations += 5;
        void favorsDefenderSide;
      }
      extraDetonations = Math.min(10, Math.max(0, extraDetonations));
      if (extraDetonations > 0 && dmg > 0 && f.alive) {
        const extraAmount = Math.max(0, Math.round(dmg * extraDetonations));
        if (extraAmount > 0) {
          this.applyDamage(f, extraAmount, 'Bomb (additional detonation)', 'other', {
            action: 'takes additional Bomb detonations', damageKind: 'indirect',
            traceKind: 'statusTick', statusId: 'bomb', approx: true,
          });
        }
      }
      const persistChance = clamp01(this.statusPersistChance(f, 'bomb', source));
      let persisted = false;
      if (persistChance > 0 && f.alive) {
        if (this.rngMode === 'expected') {
          if (persistChance >= 1) persisted = true;
          else {
            // Geometric survival expectation: next tick's potency is weighted by the persist chance.
            bomb.potency = Math.max(0, bomb.potency * persistChance);
            bomb.basePotency = bomb.potency;
            persisted = bomb.potency > 1e-6;
          }
        } else {
          const favorSide = f.side === 'ally' ? 'enemy' : 'ally';
          persisted = this.procChance(favorSide, persistChance) >= 1;
        }
      }
      if (!persisted) this.removeStatus(f, 'bomb', 'consume', { actor: source, silent: true });
      this.counters.statusTicks += 1;
      this.emitEvent('after_status_effect', { actor: source, subject: f, target: f, status: 'bomb', amount: dmg, outcome: 'detonated' });
      this.emitEvent('after_status_tick', { actor: source, subject: f, target: f, status: 'bomb', amount: dmg, outcome: 'damaged' });
    }
    // Mending heals 30% max Health at start of turn.
    const mending = f.statuses.mending;
    if (mending && f.alive) {
      const strength = this.statusStrength(mending);
      const amount = f.maxHp * SIM_CONSTANTS.mendingHealPct * (strength > 0 ? strength : 1);
      const healed = this.healCreature(f, f, amount, 'Mending', { silent: true, ignoreInverted: true, silentTrace: true });
      this.counters.statusTicks += 1;
      if (this.traceEvents) {
        this.traceEvent('statusTick', f, {
          target: f,
          action: 'Mending heals',
          amount: healed,
          statusId: 'mending',
          source: 'Mending',
          approx: mending.approx === true,
        });
      }
      this.emitEvent('after_status_tick', { actor: f, subject: f, target: f, status: 'mending', amount: healed, outcome: 'healed' });
    }
  }

  private resolveFrozenStart(f: FighterState): void {
    const st = f.statuses.frozen;
    if (!st) return;
    const resistant = this.statusResistant(f, 'frozen');
    const base = resistant ? SIM_CONSTANTS.frozenResistantThawChancePct : SIM_CONSTANTS.frozenThawChancePct;
    const turnsPassed = st.frozenTurns ?? 0;
    const thawBase = base * Math.pow(SIM_CONSTANTS.frozenThawDoublesEachTurn ? 2 : 1, turnsPassed);
    const chance = Math.min(1, combineStatusActivation(thawBase, this.scopedStatusActivation(f, 'frozen', this.opponentRefFor(f))));
    if (this.rngMode === 'expected') {
      if (chance >= 1) {
        this.removeStatus(f, 'frozen', 'remove', { silent: true });
        this.addLog(this.turn, f.name, 'thaws out', { side: f.side });
      } else {
        // Block probability = 1 - thaw chance; action damage scales by thaw chance.
        st.potency = 1 - chance;
        st.chance = chance;
      }
      return;
    }
    const thawSuccess = f.side === 'ally' ? this.rngMode === 'best' : this.rngMode === 'worst';
    if (chance >= 1 || thawSuccess) {
      this.removeStatus(f, 'frozen', 'remove', { silent: true });
      this.addLog(this.turn, f.name, 'thaws out', { side: f.side, note: `thaw chance ${Math.round(chance * 100)}%` });
      this.lastThawTurn.add(f.uid);
    } else {
      st.potency = 1;
      st.chance = chance;
    }
  }

  private lastThawTurn = new Set<string>();

  private resolveSnaredBreaks(): void {
    const all = this.allFighterStates();
    for (const f of all) {
      if (!f.alive) continue;
      const st = f.statuses.snared;
      if (!st) continue;
      const base = this.statusResistant(f, 'snared') ? SIM_CONSTANTS.snaredResistantBreakChancePct : SIM_CONSTANTS.snaredBreakChancePct;
      const chance = Math.min(1, combineStatusActivation(base, this.scopedStatusActivation(f, 'snared', this.opponentRefFor(f))));
      if (this.rngMode === 'expected') {
        st.snaredAccum = (st.snaredAccum ?? 0) + chance;
        if (st.snaredAccum >= 1) {
          st.snaredAccum -= 1;
          this.removeStatus(f, 'snared', 'remove', { silent: true });
          this.emitEvent('after_status_effect', { actor: null, subject: f, target: f, status: 'snared', outcome: 'broke_free' });
          this.addLog(this.turn, f.name, 'breaks free from Snared', { side: f.side });
        }
      } else {
        const breaks = f.side === 'ally' ? this.rngMode === 'best' : this.rngMode === 'worst';
        if (breaks && chance > 0) {
          this.removeStatus(f, 'snared', 'remove', { silent: true });
          this.emitEvent('after_status_effect', { actor: null, subject: f, target: f, status: 'snared', outcome: 'broke_free' });
          this.addLog(this.turn, f.name, 'breaks free from Snared', { side: f.side });
        }
      }
    }
  }

  private endOfTurnStatuses(f: FighterState): void {
    if (!f.alive) return;
    // Mania ticks at end of turn.
    const mania = f.statuses.mania;
    if (mania) {
      const amount = Math.max(0, Math.round((mania.maniaHealed ?? mania.potency) * (this.rngMode === 'expected' ? 1 : 1)));
      if (amount > 0) {
        this.applyDamage(f, amount, 'Mania', 'other', {
          action: 'takes Mania damage', damageKind: 'indirect',
          traceKind: 'statusTick', statusId: 'mania', approx: mania.approx === true,
          traceActor: this.traceEvents ? (this.statusSource(mania) ?? f) : undefined,
        });
        this.counters.statusTicks += 1;
        this.emitEvent('after_status_tick', { actor: null, subject: f, target: f, status: 'mania', amount, outcome: 'damaged' });
      }
    }
    // Frozen: failed thaw checks double next turn's chance (Yeti T3 can suppress the increase).
    if (f.statuses.frozen) {
      const skipChance = clamp01(this.customScopedSum(f, 'lc:frozen-skip-double', null));
      let skip = false;
      if (skipChance >= 1) skip = true;
      else if (skipChance > 0) {
        if (this.rngMode === 'expected') {
          f.statuses.frozen.frozenTurns = (f.statuses.frozen.frozenTurns ?? 0) + (1 - skipChance);
          skip = true;
        } else {
          skip = f.side === 'enemy' ? this.rngMode === 'best' : this.rngMode === 'worst';
        }
      }
      if (!skip) f.statuses.frozen.frozenTurns = (f.statuses.frozen.frozenTurns ?? 0) + 1;
    }
    // Decrement finite-duration statuses at end of the owner's turn.
    for (const id of [...STATUS_IDS]) {
      const st = f.statuses[id];
      if (!st) continue;
      if (id === 'barrier' || id === 'frozen' || id === 'bomb' || id === 'inverted') continue;
      if (!Number.isFinite(st.turns)) continue;
      st.turns -= 1;
      if (st.turns <= 0) {
        if (id === 'burning') {
          const raw = this.burningTickRaw(f, st);
          this.removeStatus(f, id, 'expire');
          if (f.alive) {
            const snuff = this.maxTraitFlagOn(this.opposingSide(f.side), (m) => m.snuffTurns ?? 0);
            if (snuff > 0) {
              const dmg = Math.round(raw * snuff);
              if (dmg > 0) this.applyDamage(f, Math.max(0, dmg), 'Trait: Snuff', 'trait', { action: 'Snuff burst', damageKind: 'indirect' });
            }
          }
        } else {
          this.removeStatus(f, id, 'expire');
        }
      }
    }
  }

  private refreshAlwaysStatuses(permanentOnly = true): void {
    const all = this.allFighterStates();
    const seen = new Set<string>();
    for (const f of all) {
      if (!f.alive) continue;
      for (const spec of f.alwaysStatuses) {
        if (permanentOnly && !spec.permanent) continue;
        const targetSide = spec.scope === 'enemies' ? this.opposingSide(f.side) : f.side;
        const key = `${spec.scope}|${spec.status}|${spec.sourceName}|${targetSide}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const targets = spec.scope === 'self' ? [f] : this.aliveOnSide(targetSide);
        for (const t of targets) {
          if (!t.alive) continue;
          if (this.hasStatus(t, spec.status)) {
            if (spec.permanent && t.statuses[spec.status]) {
              t.statuses[spec.status]!.permanent = true;
              t.statuses[spec.status]!.turns = Infinity;
            }
          } else {
            this.applyStatus(t, spec.status, {
              potency: spec.potency, turns: spec.permanent ? 'permanent' : (spec.turns ?? 'default'),
              permanent: spec.permanent === true, sourceName: spec.sourceName, inflictor: f, chance: 1, silent: true,
            });
          }
        }
      }
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Full-engine damage pipeline, defense helpers and action execution       */
  /* ---------------------------------------------------------------------- */

  private consumeNegate(target: FighterState, what: 'attack' | 'spell' | 'attackOrSpell' | 'damage' | 'debuff' | 'status' | 'action' | 'any'): boolean {
    const map: Record<string, keyof FighterState['negates']> = {
      attack: 'attack', spell: 'spell', damage: 'damage', debuff: 'debuff', status: 'status', action: 'action',
    };
    const tryCounter = (key: keyof FighterState['negates']): boolean => {
      if (target.negates[key] > 0) { target.negates[key] -= 1; return true; }
      return false;
    };
    if (what === 'attackOrSpell') {
      if (tryCounter('attack') || tryCounter('spell')) return true;
    } else if (what !== 'any') {
      if (tryCounter(map[what]!)) return true;
    }
    const matches = new Set<string>();
    if (what === 'attackOrSpell') { matches.add('attack'); matches.add('spell'); matches.add('attackOrSpell'); matches.add('any'); }
    else if (what === 'any') { matches.add('any'); matches.add('attack'); matches.add('spell'); matches.add('damage'); matches.add('debuff'); matches.add('status'); matches.add('action'); }
    else { matches.add(what); matches.add('any'); if (what === 'attack') matches.add('attackOrSpell'); if (what === 'spell') matches.add('attackOrSpell'); if (what === 'debuff' || what === 'status') matches.add('debuff'); }
    for (const sh of target.shields) {
      if (sh.remaining <= 0) continue;
      if (sh.negates && (matches.has(sh.negates) || sh.negates === 'any')) {
        sh.remaining -= 1;
        return true;
      }
    }
    return false;
  }

  private resolveAvoidMult(target: FighterState, kind: DamageKind | 'any'): number {
    const probs: number[] = [];
    for (let i = target.rules.avoidDamage.length - 1; i >= 0; i -= 1) {
      const r = target.rules.avoidDamage[i]!;
      const matches = r.kind === 'any' || r.kind === kind;
      if (!matches) continue;
      if (r.mode === 'next') {
        if (r.remaining <= 0) { target.rules.avoidDamage.splice(i, 1); continue; }
        r.remaining -= 1;
        probs.push(1);
      } else if (r.mode === 'always') probs.push(1);
      else probs.push(clamp01(r.chance));
    }
    if (kind === 'spell' && this.hasStatus(target, 'repelling')) {
      const st = target.statuses.repelling!;
      probs.push(clamp01(SIM_CONSTANTS.repellingSpellIgnorePct * (this.rngMode === 'expected' ? (this.statusStrength(st) || 1) : 1)));
    }
    if (probs.length === 0) return 1;
    if (this.rngMode === 'expected') {
      let miss = 1;
      for (const p of probs) miss *= 1 - p;
      return miss;
    }
    const targetIsPlayer = target.side === 'ally';
    const avoids = targetIsPlayer ? this.rngMode === 'best' : this.rngMode === 'worst';
    return avoids ? 0 : 1;
  }

  private resolveDamageHit(opts: {
    attacker: FighterState;
    target: FighterState;
    baseDamage: number;
    kind: DamageKind;
    canDodge: boolean;
    canCrit: boolean;
    sourceName: string;
    actionName?: string;
    contributionKind?: ContributionRow['kind'];
    weight?: number;
    ignoreShelled?: boolean;
    ctx?: ExecCtx;
    noCursed?: boolean;
    ignoreAvoid?: boolean;
    spellName?: string;
    approx?: boolean;
    /** Causal control annotation when targeting was altered by Confusion/Blind. */
    note?: string;
    control?: SimTraceControl;
    /** True only for real attack actions (manual/extra attacks); triggered damage must not re-fire after_attack. */
    attackAction?: boolean;
    /** Guaranteed critical hit from spell text ("This spell always deals critical damage"). */
    forceCrit?: boolean;
  }): { dealt: number; hpDamage: number; dodged: boolean; crit: boolean; blocked: boolean; finalDamage: number; critBonus: number; attempted: boolean } {
    const { attacker, target, kind } = opts;
    const zero = { dealt: 0, hpDamage: 0, dodged: false, crit: false, blocked: false, finalDamage: 0, critBonus: 0, attempted: false };
    if (!target.alive || !attacker.alive) return zero;
    let base = Number.isFinite(opts.baseDamage) ? Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, opts.baseDamage)) : 0;
    const probWeight = this.rngMode === 'expected' ? clamp01(opts.weight ?? 1) : 1;
    if (base <= 0 && kind !== 'indirect') return zero;

    // Inverted: attacks and spells heal the target instead of damaging it.
    if (!target.isDummy && (kind === 'attack' || kind === 'spell') && this.hasStatus(attacker, 'inverted')) {
      const inv = attacker.statuses.inverted!;
      const healAmt = Math.max(1, Math.round(base * probWeight));
      this.healCreature(attacker, target, healAmt, opts.sourceName || 'Inverted', { ignoreInverted: true });
      this.advanceInvertedOffset(attacker, inv, healAmt);
      return { ...zero, blocked: true, attempted: true, finalDamage: healAmt };
    }

    // Full-action negation: Shelled buff, negate counters/shields.
    if (!opts.ignoreShelled && (kind === 'attack' || kind === 'spell')) {
      if (this.checkActionNegation(attacker, target, kind, opts.actionName ?? kind)) {
        return { ...zero, blocked: true };
      }
    }
    if (kind === 'indirect' && this.consumeNegate(target, 'damage')) return { ...zero, blocked: true };

    // Damage avoidance sources (avoidDamage rules, Repelling spell ignore).
    if (!opts.ignoreAvoid) {
      const avoidMult = this.resolveAvoidMult(target, kind);
      if (avoidMult <= 0) {
        this.addLog(this.turn, attacker.name, `${opts.actionName ?? kind} is avoided by ${target.name}`, { target: target.name, side: target.side === 'ally' ? 'enemy' : 'ally', note: 'avoided' });
        if (this.traceEvents) {
          this.traceEvent('dodge', attacker, {
            target,
            action: opts.actionName ?? kind,
            source: opts.sourceName,
            spellName: opts.spellName ?? this.spellNameFromSource(opts.sourceName),
            dodge: true,
            approx: opts.approx,
            control: opts.control,
            note: opts.note ? `${opts.note} · avoided` : 'avoided',
          });
        }
        this.emitEvent('after_dodged', { actor: attacker, subject: target, target: attacker, outcome: 'miss', weight: probWeight });
        return { ...zero, blocked: true };
      }
      if (avoidMult < 1) base *= avoidMult;
    }

    // Dodge pipeline (attacks normally, spells only via Serenity/spell-dodge rules).
    const spell = kind === 'spell';
    const dummy = target.isDummy;
    let dodged = false;
    let dodgeWeight = 0;
    if (!dummy && opts.canDodge && kind !== 'indirect') {
      const defenderBags = this.scopedBagsFor(target, attacker);
      const attackerBags = this.scopedBagsFor(attacker, target);
      const dodge = computeDodge({
        attackerSpeed: this.effectiveSpeed(attacker),
        defenderSpeed: this.effectiveSpeed(target),
        attackerLevel: attacker.level,
        defenderLevel: target.level,
        defenderSide: target.side,
        defenderIsBoss: target.isBoss,
        defenderRules: target.rules,
        attackerRules: attacker.rules,
        extraBags: defenderBags,
        attackerExtraBags: attackerBags,
        spell,
        realmDepth: this.resolved?.realmDepth ?? this.options.realmDepth,
        statusStrength: (id) => this.statusStrength(target.statuses[id]),
        resistant: (id) => this.statusResistant(target, id),
        statusChanceMods: (id) => this.scopedStatusActivation(target, id, attacker),
        mode: this.rngMode,
        defenderIsPlayer: target.side === 'ally',
      });
      if (dodge.effective >= 1) {
        this.counters.dodges += 1;
        target.lastActionDodged = true;
        attacker.lastActionDodged = true;
        this.addLog(this.turn, attacker.name, `${opts.actionName ?? (spell ? 'spell' : 'attack')} is dodged by ${target.name}`, { target: target.name, side: target.side === 'ally' ? 'enemy' : 'ally', note: 'dodged' });
        if (this.traceEvents) {
          this.traceEvent('dodge', attacker, {
            target,
            action: opts.actionName ?? (spell ? 'spell' : 'attack'),
            source: opts.sourceName,
            spellName: opts.spellName ?? this.spellNameFromSource(opts.sourceName),
            dodge: true,
            approx: opts.approx,
            control: opts.control,
            note: opts.note ? `${opts.note} · dodged` : 'dodged',
          });
        }
        const evW = probWeight;
        this.emitEvent('after_dodged', { actor: attacker, subject: target, target: attacker, outcome: 'dodge', weight: evW });
        this.emitEvent('after_enemy_dodge', { actor: attacker, subject: target, target, outcome: 'dodge', weight: evW });
        return { ...zero, dodged: true, blocked: true };
      }
      if (dodge.effective > 0) {
        // Expected mode: probability-weight damage and on-dodge triggers.
        base *= 1 - dodge.effective;
        dodgeWeight = probWeight * dodge.effective;
        this.emitEvent('after_dodged', { actor: attacker, subject: target, target: attacker, outcome: 'dodge', weight: dodgeWeight });
        this.emitEvent('after_enemy_dodge', { actor: attacker, subject: target, target, outcome: 'dodge', weight: dodgeWeight });
        this.counters.dodges += dodge.effective;
      }
      if (dodge.chance > 0 && this.rngMode !== 'expected' && dodge.effective < 1) {
        target.lastActionDodged = true;
      }
    }

    // Critical hit pipeline.
    let crit = false;
    let critWeight = 0;
    let critBonus = 0;
    if (!dummy && kind !== 'indirect' && opts.canCrit && opts.forceCrit) {
      const critResult = computeCrit({
        attackerSpeed: this.effectiveSpeed(attacker),
        defenderSpeed: this.effectiveSpeed(target),
        attackerRules: attacker.rules,
        defenderRules: target.rules,
        extraBags: this.scopedBagsFor(attacker, target),
        defenderExtraBags: this.scopedBagsFor(target, attacker),
        statusStrength: (id) => this.statusStrength(attacker.statuses[id]),
        resistant: (id) => this.statusResistant(attacker, id),
        statusChanceMods: (id) => this.scopedStatusActivation(attacker, id, target),
        mode: this.rngMode,
        attackerIsPlayer: attacker.side === 'ally',
        canCrit: true,
        bypassStone: true,
      });
      critBonus = critResult.bonus;
      crit = true;
      base *= critResult.multiplier;
    } else if (!dummy && kind !== 'indirect' && opts.canCrit) {
      const critResult = computeCrit({
        attackerSpeed: this.effectiveSpeed(attacker),
        defenderSpeed: this.effectiveSpeed(target),
        attackerRules: attacker.rules,
        defenderRules: target.rules,
        extraBags: this.scopedBagsFor(attacker, target),
        defenderExtraBags: this.scopedBagsFor(target, attacker),
        statusStrength: (id) => this.statusStrength(attacker.statuses[id]),
        resistant: (id) => this.statusResistant(attacker, id),
        statusChanceMods: (id) => this.scopedStatusActivation(attacker, id, target),
        mode: this.rngMode,
        attackerIsPlayer: attacker.side === 'ally',
        canCrit: opts.canCrit,
      });
      critBonus = critResult.bonus;
      if (this.rngMode === 'expected') {
        if (critResult.effectiveChance > 0) {
          base *= critResult.damageMultiplier;
          critWeight = probWeight * critResult.effectiveChance;
        }
      } else if (critResult.effectiveChance >= 1) {
        crit = true;
        base *= critResult.multiplier;
      }
    }

    const weightedRaw = Math.round(base * probWeight);
    const weightedDamage = Number.isFinite(weightedRaw) ? Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, weightedRaw)) : 0;
    if (weightedDamage <= 0 && probWeight > 0 && base <= 0) {
      // Still counts as action/avoided? no damage event.
      return zero;
    }
    const attempted = weightedDamage > 0;
    const hpBefore = target.hp;
    const contribKind: ContributionRow['kind'] = opts.contributionKind ?? (kind === 'attack' ? 'attack' : kind === 'spell' ? 'spell' : opts.ctx?.gem?.spell ? 'spell' : 'other');
    const damageOpts: NonNullable<Parameters<Battle['applyDamage']>[4]> = {
      attacker,
      action: opts.actionName ?? (kind === 'attack' ? 'attacks' : kind === 'spell' ? 'casts at' : 'damages'),
      damageKind: kind,
    };
    if (this.traceEvents) {
      damageOpts.traceKind = kind === 'attack' ? 'attack' : kind === 'spell' ? 'cast' : 'other';
      damageOpts.spellName = opts.spellName ?? this.spellNameFromSource(opts.sourceName);
      damageOpts.approx = opts.approx ?? opts.ctx?.approx;
      damageOpts.crit = crit;
      damageOpts.traceNote = opts.note;
      damageOpts.control = opts.control;
    }
    const dealt = this.applyDamage(target, weightedDamage, opts.sourceName, contribKind, damageOpts);
    const hpDamage = Math.max(0, hpBefore - target.hp);
    const hit = dealt > 0 || (hpBefore > 0 && target.hp < hpBefore);
    if (crit && hit) {
      this.counters.crits += 1;
      attacker.lastActionCrit = true;
    }
    if (hit) {
      const evW = probWeight;
      this.emitEvent('after_damage_dealt', { actor: attacker, subject: attacker, target, amount: dealt, damageKind: kind, crit, weight: evW, sourceName: opts.sourceName, outcome: 'damaged' });
      this.emitEvent('after_damage_taken', { actor: attacker, subject: target, target, amount: dealt, damageKind: kind, crit, weight: evW, sourceName: opts.sourceName, outcome: 'damaged' });
      if (kind === 'attack') {
        // Only real attack actions fire "after this creature attacks" / "after attack damage".
        // Triggered attack-kind damage (e.g. Shadow Scythe's 200%-of-damage-dealt splash) must
        // not re-trigger after_attack, otherwise damageDealt scaling recurses exponentially.
        if (opts.attackAction === true) {
          this.emitEvent('after_attack_damage', { actor: attacker, subject: attacker, target, amount: dealt, damageKind: kind, crit, weight: evW, sourceName: opts.sourceName, outcome: 'hit' });
          this.emitEvent('after_attack', { actor: attacker, subject: attacker, target, amount: dealt, damageKind: kind, crit, weight: evW, sourceName: opts.sourceName, outcome: 'hit' });
        }
      } else if (kind === 'spell') {
        this.emitEvent('after_spell_damage', { actor: attacker, subject: attacker, target, amount: dealt, damageKind: kind, crit, weight: evW, sourceName: opts.sourceName, outcome: 'hit' });
      }
      if (critWeight > 0 && this.rngMode === 'expected') {
        this.emitEvent('after_critical', { actor: attacker, subject: attacker, target, amount: dealt, damageKind: kind, crit: true, weight: critWeight, sourceName: opts.sourceName, outcome: 'crit' });
        this.emitEvent('after_crit_received', { actor: attacker, subject: target, target: attacker, amount: dealt, damageKind: kind, crit: true, weight: critWeight, sourceName: opts.sourceName, outcome: 'crit' });
      } else if (crit) {
        this.emitEvent('after_critical', { actor: attacker, subject: attacker, target, amount: dealt, damageKind: kind, crit: true, sourceName: opts.sourceName, outcome: 'crit' });
        this.emitEvent('after_crit_received', { actor: attacker, subject: target, target: attacker, amount: dealt, damageKind: kind, crit: true, sourceName: opts.sourceName, outcome: 'crit' });
      }
      // Splashing: 50% of attack damage to adjacent enemies (attack actions only).
      if (kind === 'attack' && opts.attackAction === true && this.hasStatus(attacker, 'splashing')) {
        const st = attacker.statuses.splashing!;
        const str = this.rngMode === 'expected' ? (this.statusStrength(st) || 1) : 1;
        const splashPct = SIM_CONSTANTS.splashingPct * str;
        const sideList = this.aliveOnSide(target.side).sort((a, b) => (a.slot ?? 0) - (b.slot ?? 0));
        const idx = sideList.indexOf(target);
        const adj = idx >= 0 ? [sideList[idx - 1], sideList[idx + 1]].filter(Boolean) as FighterState[] : [];
        for (const other of adj) {
          if (!other.alive) continue;
          const amt = Math.round(weightedDamage * splashPct);
          if (amt > 0) {
            this.applyDamage(other, amt, 'Splashing', 'other', {
              attacker, action: 'Splashing damage', damageKind: 'indirect', noReflect: true,
              approx: opts.approx ?? opts.ctx?.approx,
            });
            this.emitEvent('after_damage_dealt', { actor: attacker, subject: attacker, target: other, amount: amt, damageKind: 'indirect', weight: probWeight, sourceName: 'Splashing', outcome: 'damaged' });
          }
        }
      }
    }
    return { dealt, hpDamage, dodged, crit, blocked: false, finalDamage: weightedDamage, critBonus, attempted };
  }

  private sourceNameOrFallback(name?: string): string {
    return name || 'Inverted';
  }

  private applyCursedIfNeeded(attacker: FighterState, target: FighterState | null, kind: DamageKind, dealtAny: boolean): void {
    if (!dealtAny || !attacker.alive || !target || kind === 'indirect') return;
    const st = attacker.statuses.cursed;
    if (!st) return;
    const strength = this.rngMode === 'expected' ? Math.max(0.0001, this.statusStrength(st)) : 1;
    const dmg = Math.max(0, Math.round(target.stats.attack * SIM_CONSTANTS.cursedTargetAttackPct * strength));
    if (dmg > 0) {
      this.applyDamage(attacker, dmg, 'Cursed', 'other', {
        attacker: null, action: 'takes Cursed damage', damageKind: 'indirect', noReflect: true, noLeech: true,
      });
      this.emitEvent('after_status_effect', { actor: target, subject: attacker, target, status: 'cursed', amount: dmg, outcome: 'triggered' });
    }
  }

  private checkActionNegation(attacker: FighterState, target: FighterState, kind: DamageKind, actionName?: string): boolean {
    if (kind !== 'attack' && kind !== 'spell') return false;
    if (this.hasStatus(target, 'shelled') && SIM_CONSTANTS.shelledNegatesNextAttackOrSpell) {
      const persist = this.statusPersistChance(target, 'shelled', attacker);
      if (this.rollStatusPersist(target.side, persist)) {
        // Escamotage/Unending Boon kept Shelled after negating this action.
      } else {
        this.removeStatus(target, 'shelled', 'consume', { actor: attacker });
      }
      this.addLog(this.turn, target.name, `negates ${actionName ?? kind}`, { side: target.side === 'ally' ? 'enemy' : 'ally', note: 'Shelled' });
      if (this.traceEvents) {
        this.traceEvent('other', target, {
          target: attacker,
          action: `negates ${actionName ?? kind}`,
          source: 'Shelled',
          note: 'Shelled',
        });
      }
      this.emitEvent('after_status_effect', { actor: attacker, subject: target, target, status: 'shelled', outcome: 'negated' });
      return true;
    }
    if (this.consumeNegate(target, kind === 'attack' ? 'attack' : 'spell')) {
      this.addLog(this.turn, target.name, `negates ${actionName ?? kind}`, { side: target.side === 'ally' ? 'enemy' : 'ally', note: 'Negate' });
      if (this.traceEvents) {
        this.traceEvent('other', target, {
          target: attacker,
          action: `negates ${actionName ?? kind}`,
          source: 'Negate',
          note: 'Negate',
        });
      }
      return true;
    }
    return false;
  }

  private actionIsHarmful(action: EffectAction): boolean {
    switch (action.type) {
      case 'dealDamage':
      case 'attack':
      case 'kill':
        return true;
      case 'applyStatus': {
        const def = STATUS_REGISTRY[normalizeStatusId(action.status) ?? ('weak' as StatusId)];
        return !!def && def.harmful;
      }
      case 'applyRandomStatus':
        return action.pool === 'debuff';
      case 'removeStatus':
        return action.mode === 'dispel' || action.mode === 'steal';
      case 'modifyStats':
        return action.operation === 'subtract' || action.operation === 'steal';
      case 'moveTimeline':
        return action.to === 'bottom' || action.to === 'down';
      case 'extraAttack':
        return true;
      case 'castSpell':
        return false;
      default:
        return false;
    }
  }

  private executeIRBinding(owner: FighterState, binding: IrBindingRuntime, event: TriggerEvent): void {
    const clause = binding.clause;
    if (!owner.alive && event.trigger !== 'after_death' && event.trigger !== 'after_ally_death' && event.trigger !== 'after_resurrect') return;
    const approx = this.traceEvents ? effectiveClauseTier(clause) === 'approx' : undefined;
    const ctx: ExecCtx = {
      actor: owner,
      owner,
      sourceName: binding.sourceName,
      event,
      target: event.target ?? event.subject ?? null,
      primaryTarget: event.target ?? event.subject ?? null,
      weight: 1,
      sourceIR: binding.ir,
      gem: binding.gemIndex != null ? (owner.gemModels.find((g) => g.gemIndex === binding.gemIndex) ?? null) : null,
      approx,
    };
    if (!this.evalConditions(clause.conditions, ctx)) return;
    if (!this.addOnceFlagCheck(clause.conditions, `once:${owner.uid}:${binding.sourceId}:${clause.id}:${event.trigger}:${binding.gemIndex ?? ''}`)) return;
    let baseWeight = this.conditionChanceWeight(clause.conditions, ctx);
    const triggerCats = this.triggerCategoriesFor(event.trigger, binding);
    if ((clause.chance ?? 1) < 1) {
      const chance = clamp01((clause.chance ?? 1) * this.actionChanceMultFor(owner, triggerCats));
      if (this.rngMode === 'expected') baseWeight *= chance;
      else {
        const roll = this.procChance(owner.side, chance);
        if (roll <= 0) return;
        baseWeight *= roll;
      }
    }
    baseWeight *= event.weight != null ? clamp01(event.weight) : 1;
    if (this.rngMode !== 'expected') baseWeight = event.weight != null && event.weight < 1 ? baseWeight : 1;
    if (baseWeight <= 0) return;
    this.counters.triggersFired += 1;
    this.triggerUsageCounts[event.trigger] = (this.triggerUsageCounts[event.trigger] ?? 0) + 1;
    this.consumeTriggerCap(owner, event.trigger);
    if (this.traceEvents) {
      this.traceEvent('proc', owner, {
        target: event.target ?? event.subject ?? owner,
        action: binding.sourceName,
        source: binding.sourceName,
        statusId: event.status,
        approx,
        note: `trigger: ${event.trigger}${event.outcome ? ` (${event.outcome})` : ''}`,
      });
    }
    this.executeClauseActions(owner, binding.ir, clause, { ...ctx, weight: baseWeight }, binding);
    // "Effects activate N additional times" / chance-based extra activations (gated by trigger category).
    const extraActivations = this.triggerExtraActivationsFor(owner, triggerCats);
    if (extraActivations > 0 && event.trigger !== 'battle_start' && event.trigger !== 'wave_start' && event.trigger !== 'after_start_of_battle_effects') {
      const full = Math.min(15, Math.floor(extraActivations + 1e-9));
      for (let i = 0; i < full; i += 1) {
        if (!owner.alive) break;
        // Every additional activation counts toward the per-turn/per-battle/category trigger caps.
        if (!this.canFireTrigger(owner, event.trigger)) break;
        this.consumeTriggerCap(owner, event.trigger);
        this.counters.triggersFired += 1;
        this.triggerUsageCounts[event.trigger] = (this.triggerUsageCounts[event.trigger] ?? 0) + 1;
        this.executeClauseActions(owner, binding.ir, clause, { ...ctx, weight: baseWeight }, binding);
      }
      const frac = extraActivations - Math.floor(extraActivations);
      if (frac > 1e-9 && owner.alive && this.canFireTrigger(owner, event.trigger)) {
        const fracWeight = this.rngMode === 'expected' ? frac : this.procChance(owner.side, frac);
        if (fracWeight > 0) {
          this.consumeTriggerCap(owner, event.trigger);
          this.counters.triggersFired += 1;
          this.triggerUsageCounts[event.trigger] = (this.triggerUsageCounts[event.trigger] ?? 0) + 1;
          this.executeClauseActions(owner, binding.ir, clause, { ...ctx, weight: baseWeight * (this.rngMode === 'expected' ? fracWeight : 1) }, binding);
        }
      }
    }
  }

  private executeIRClauseDirect(owner: FighterState, ir: EffectIR, clause: EffectClause, event: TriggerEvent, sourceName: string, opts?: { weight?: number; automatic?: boolean; gem?: GemRuntime | null; spellModel?: SpellModel | null; sourceIR?: EffectIR; control?: SimTraceControl; controlNote?: string; forceCrit?: boolean }): void {
    const ctx: ExecCtx = {
      actor: owner,
      owner,
      sourceName,
      event,
      target: event.target ?? event.subject ?? null,
      primaryTarget: event.target ?? event.subject ?? null,
      weight: opts?.weight ?? 1,
      automatic: opts?.automatic,
      gem: opts?.gem ?? null,
      spellModel: opts?.spellModel ?? null,
      sourceIR: opts?.sourceIR ?? ir,
      approx: this.traceEvents ? effectiveClauseTier(clause) === 'approx' : undefined,
      forceCrit: opts?.forceCrit,
      ...(opts?.control ? { control: opts.control, controlNote: opts.controlNote } : {}),
    };
    if (!this.evalConditions(clause.conditions, ctx)) return;
    if (!this.addOnceFlagCheck(clause.conditions, `once:${owner.uid}:${ir.sourceId}:${clause.id}`)) return;
    let baseWeight = this.conditionChanceWeight(clause.conditions, ctx) * (ctx.weight ?? 1);
    const directCats = this.triggerCategoriesFor(cachedTriggerId(clause.trigger) ?? 'passive');
    if ((clause.chance ?? 1) < 1) {
      const chance = clamp01((clause.chance ?? 1) * this.actionChanceMultFor(owner, directCats));
      if (this.rngMode === 'expected') baseWeight *= chance;
      else if (this.procChance(owner.side, chance) <= 0) return;
    }
    if (baseWeight <= 0) return;
    this.executeClauseActions(owner, ir, clause, { ...ctx, weight: baseWeight }, {
      ir, clause, sourceName, sourceKind: ir.sourceKind, sourceId: ir.sourceId, teamWide: false,
    });
  }

  private executeClauseActions(owner: FighterState, ir: EffectIR, clause: EffectClause, ctx: ExecCtx, binding: IrBindingRuntime): void {
    const actions = clause.actions ?? [];
    if (actions.length === 0) return;
    for (const action of actions) {
      if (action.type === 'doNothing') continue;
      // "This spell always deals critical damage": the flag is applied by the damage resolution itself,
      // not by mutating target/owner crit rules during the cast.
      if (ctx.forceCrit && action.type === 'modifyCrit' && action.stat === 'chance' && action.mode === 'set' && (action.value ?? 0) >= 1) continue;
      if (ctx.forceCrit && action.type === 'modifyRule' && action.rule === 'critChance' && action.mode === 'set' && (action.value ?? 0) >= 1) continue;
      // On-attack/on-cast damage modifiers are applied to the triggering action itself before it resolves.
      if ((ctx.event?.trigger === 'after_attack' || ctx.event?.trigger === 'after_cast') && this.isTriggeredDamageRuleAction(action)) continue;
      const isRuleAction = action.type === 'modifyRule' || action.type === 'modifyDodge' || action.type === 'modifyCrit';
      let weight = ctx.weight ?? 1;
      if (this.rngMode === 'expected' && action.conditions?.length) weight *= this.conditionChanceWeight(action.conditions, ctx);
      if (action.type !== 'avoidDamage' && action.chance != null && action.chance < 1) {
        if (this.rngMode === 'expected') weight *= action.chance;
        else if (this.procChance(owner.side, action.chance) <= 0) continue;
      }
      if (weight <= 0) continue;
      const selector = action.targetOverride ?? clause.target;
      const actCtxBase: ExecCtx = { ...ctx, weight, binding, clauseTargetKind: selector.kind };

      if (isRuleAction) {
        const scope = (action as ModifyRuleAction).scope;
        if (scope || selector.kind === 'allAllies' || selector.kind === 'allEnemies' || selector.kind === 'allCreatures' || selector.kind === 'self' || selector.kind === 'sourceOwner') {
          this.executeIRAction(owner, binding, ir, action, { ...actCtxBase, target: selector.kind === 'self' || selector.kind === 'sourceOwner' ? owner : (ctx.target ?? null) });
        } else {
          const targets = this.selectTargetsDetailed(selector, actCtxBase, false);
          for (const tw of targets) {
            this.executeIRAction(owner, binding, ir, action, { ...actCtxBase, target: tw.target, primaryTarget: tw.target, weight: weight * tw.weight });
          }
        }
        continue;
      }

      const harmful = this.actionIsHarmful(action);
      // Rule target selectors: actions that explicitly operate on self/owner even if selector self.
      if (selector.kind === 'none') continue;

      // Chain/bounce damage: hits other creatures on the primary target's side with -15% per bounce,
      // and stops entirely when the caster is unfavored (player-worst for allies / player-best for enemies).
      if (action.type === 'dealDamage' && ((action.tags ?? []).some((t) => /bounce|chain/i.test(t)) || /bounce/i.test(action.note ?? ''))) {
        const casterUnfavored = (owner.side === 'ally' && this.rngMode === 'worst') || (owner.side === 'enemy' && this.rngMode === 'best');
        if (casterUnfavored) continue;
        const primary = ctx.primaryTarget ?? ctx.target ?? null;
        if (!primary) continue;
        const sideList = this.aliveOnSide(primary.side).filter((f) => f.alive && f !== primary).sort((a, b) => (a.slot ?? 0) - (b.slot ?? 0));
        let bounceIdx = 0;
        for (const bt of sideList) {
          bounceIdx += 1;
          const factor = Math.pow(0.85, bounceIdx - 1);
          const bounceAction: DealDamageAction = {
            ...action,
            amount: { ...action.amount, value: action.amount.value * factor },
          };
          this.executeIRAction(owner, binding, ir, bounceAction, { ...actCtxBase, target: bt, primaryTarget: bt, weight });
        }
        continue;
      }

      // Action-level conditions may depend on the target; evaluate per target below.
      // Pre-select targets once for action (Confusion/Blind redirection applied to primary/spellTarget via helpers).
      let targets: { target: FighterState; weight: number; control?: SimTraceControl }[] = this.selectTargetsDetailed(selector, actCtxBase, harmful);
      // Apply Blind random targeting and Confusion redirect for primary/spell target actions.
      targets = this.applyTargetingControl(owner, action, selector, targets, actCtxBase);
      if (targets.length === 0 && (selector.kind === 'primaryTarget' || selector.kind === 'spellTarget')) {
        const fallback = this.primaryTargetForSide(owner, actCtxBase);
        if (fallback) targets = [{ target: fallback, weight: 1 }];
      }
      for (const tw of targets) {
        if (!tw.target || tw.weight <= 0) continue;
        const tCtx: ExecCtx = {
          ...actCtxBase,
          target: tw.target,
          primaryTarget: tw.target,
          weight: weight * tw.weight,
          ...(tw.control ? { control: tw.control, controlNote: this.controlNoteFor(tw.control) } : {}),
        };
        if (action.conditions?.length && !this.evalConditions(action.conditions, tCtx)) continue;
        this.executeIRAction(owner, binding, ir, action, tCtx);
      }
      // Cursed for attack/spell action is applied in the action methods.
    }
  }

  /** Blind/Confused/Provoke/Invisible handling for single-target controlled actions. */
  private applyTargetingControl(
    actor: FighterState,
    action: EffectAction,
    selector: TargetSelector,
    targets: { target: FighterState; weight: number; control?: SimTraceControl }[],
    ctx: ExecCtx,
  ): { target: FighterState; weight: number; control?: SimTraceControl }[] {
    const singleManual = selector.kind === 'primaryTarget' || selector.kind === 'spellTarget';
    const harmful = this.actionIsHarmful(action) && action.type !== 'heal';
    const confused = actor.statuses.confused;
    const blind = actor.statuses.blind;
    const confusionApplies = !!confused
      && (action.type === 'attack' || action.type === 'dealDamage' || action.type === 'applyStatus' || action.type === 'modifyStats' || action.type === 'removeStatus' || action.type === 'kill')
      && (selector.kind === 'primaryTarget' || selector.kind === 'spellTarget' || action.type === 'attack')
      && !this.isAoeTargetSelector(selector);
    const blindApplies = !!blind && (action.type === 'attack' || ((action.type === 'dealDamage' || action.type === 'applyStatus') && singleManual));
    // Fast path: no targeting-control modifiers can change this target list.
    if (!confusionApplies && !blindApplies && this.activeRedirects === 0) {
      let needsFilter = false;
      if (singleManual) {
        for (const tw of targets) {
          if (tw.target.side !== actor.side && tw.target.statuses.invisible) { needsFilter = true; break; }
        }
        if (!needsFilter && harmful && targets.length > 0) {
          const side = targets[0]!.target.side;
          const list = side === 'ally' ? this.allies : this.enemies;
          for (const f of list) if (f.alive && f.provoking) { needsFilter = true; break; }
        }
      }
      if (!needsFilter) return targets;
    }
    // Invisible manual targeting filter (for enemy targeting and primary/spell targets; AoE bypasses).
    let out: { target: FighterState; weight: number; control?: SimTraceControl }[] = targets;
    if (singleManual) {
      const visible = out.filter((tw) => !(tw.target.side !== actor.side && this.hasStatus(tw.target, 'invisible')));
      if (visible.length > 0) out = visible;
    }
    // Provoke redirection for opposing-side single-target harmful actions.
    if (singleManual && harmful) {
      const side = out[0]?.target.side ?? this.opposingSide(actor.side);
      const prov = this.provokingTargetFor(actor, side);
      if (prov && !out.some((tw) => tw.target.provoking)) out = [{ target: prov, weight: 1 }];
    }
    // Confusion redirect (50% per action, one roll for all hits; AoE unaffected; no living ally -> normal).
    if (confusionApplies && confused) {
      const allies = this.aliveOnSide(actor.side).filter((f) => f !== actor);
      if (allies.length > 0) {
        const harmfulTarget = harmful || action.type === 'attack' || action.type === 'dealDamage' || action.type === 'kill';
        if (this.rngMode === 'expected') {
          const confBase = SIM_CONSTANTS.confusionChance * (confused.potency > 0 ? Math.min(1, confused.potency) : 1);
          const confTarget = ctx.target && ctx.target.side !== actor.side ? ctx.target : null;
          const redirectProb = combineStatusActivation(confBase, this.scopedStatusActivation(actor, 'confused', confTarget));
          if (redirectProb > 0) {
            const orig = out;
            // 1-redirectProb normal targets weighted; redirectProb spread evenly across living allies.
            const normal = orig.map((tw) => ({ target: tw.target, weight: tw.weight * (1 - redirectProb) }));
            const redirect = allies.flatMap((ally) => orig.map((tw) => ({
              target: ally,
              weight: tw.weight * redirectProb / allies.length,
              control: 'confused' as SimTraceControl,
            })));
            out = [...normal, ...redirect].filter((tw) => tw.weight > 0);
          }
        } else {
          const redirects = actor.side === 'ally' ? this.rngMode === 'worst' : this.rngMode === 'best';
          if (redirects && harmfulTarget) {
            const chosen = [...allies].sort((a, b) => a.hp - b.hp || (a.slot ?? 0) - (b.slot ?? 0))[0]!;
            out = [{ target: chosen, weight: 1, control: 'confused' }];
            ctx.confusedRedirect = true;
          }
        }
      }
    }
    // Blind randomizes attack/single-target spell targets.
    if (blindApplies && blind) {
      const side = out[0]?.target.side ?? this.opposingSide(actor.side);
      const pool = this.aliveOnSide(side).filter((f) => !(f.side !== actor.side && this.hasStatus(f, 'invisible')));
      if (pool.length > 1) {
        if (this.rngMode === 'expected') {
          out = [{ target: pool[0]!, weight: 1 / pool.length }];
          // For multiple enemies, spread damage across all targets to preserve expectation.
          out = pool.map((f) => ({ target: f, weight: 1 / pool.length, control: 'blind' as SimTraceControl }));
        } else {
          // Choose favorable/adverse target deterministically.
          const sorted = [...pool].sort((a, b) => a.hp + a.barrier - (b.hp + b.barrier) || (a.slot ?? 0) - (b.slot ?? 0));
          const actorIsPlayer = actor.side === 'ally';
          const chooseLow = actorIsPlayer ? this.rngMode === 'best' : this.rngMode === 'worst';
          out = [{ target: chooseLow ? sorted[0]! : sorted[sorted.length - 1]!, weight: 1, control: 'blind' }];
        }
      }
    }
    // Redirect rules (IR redirectTarget).
    if (singleManual && out.length > 0) {
      const tgt = out[0]!.target;
      for (const f of this.allFighterStates()) {
        if (!f.alive || f.side !== tgt.side) continue;
        for (const r of f.redirects) {
          if (r.remaining <= 0) continue;
          if (r.attackOnly && action.type !== 'attack' && action.type !== 'dealDamage') continue;
          if (r.spellOnly && !(action.type === 'castSpell' || action.type === 'dealDamage')) continue;
          const redirectTargets = this.selectTargetsDetailed(r.selector, { actor: f, owner: f, sourceName: 'Redirect', weight: 1 }, false);
          if (redirectTargets.length > 0) {
            out = [{ target: redirectTargets[0]!.target, weight: 1 }];
            if (r.remaining !== Infinity) {
              r.remaining -= 1;
              if (r.remaining <= 0) this.activeRedirects = Math.max(0, this.activeRedirects - 1);
            }
            break;
          }
        }
        if (out[0]?.target !== tgt) break;
      }
    }
    return out;
  }

  private isAoeTargetSelector(selector: TargetSelector): boolean {
    return selector.kind === 'allEnemies' || selector.kind === 'allAllies' || selector.kind === 'allCreatures' || selector.kind === 'adjacentEnemies' || selector.kind === 'adjacentAny' || selector.kind === 'randomAny';
  }

  private isTriggeredDamageRuleAction(action: EffectAction): action is ModifyRuleAction {
    return action.type === 'modifyRule'
      && (action.rule === 'damageDealt' || action.rule === 'attackDamage' || action.rule === 'spellDamage' || action.rule === 'indirectDamage');
  }

  /**
   * Collect damage-rule modifiers from "when this creature attacks/casts ..." clauses and apply
   * them to the triggering attack/spell itself. Those clauses describe a modifier on the action
   * ("it deals 200% more damage"), not a permanent stacking buff; applying them as persistent
   * rule mutations made damage grow exponentially across turns/casts.
   */
  private collectTriggeredDamageRuleMult(
    owner: FighterState,
    trigger: 'after_attack' | 'after_cast',
    baseCtx: ExecCtx,
    target: FighterState | null,
    damageKind: DamageKind,
  ): number {
    let mult = 1;
    for (const binding of this.bindingsForTrigger(owner, trigger)) {
      const clause = binding.clause;
      const actions = clause.actions.filter((a): a is ModifyRuleAction => this.isTriggeredDamageRuleAction(a)
        && a.scope !== 'enemies' && a.scope !== 'allCreatures' && a.scope !== 'triggerSubject');
      if (actions.length === 0) continue;
      const event: TriggerEvent = {
        trigger,
        actor: owner,
        subject: owner,
        target,
        weight: 1,
        sequence: ++this.eventSeq,
        ...(baseCtx.spellModel ? { spellModel: baseCtx.spellModel } : {}),
        ...(baseCtx.gem ? { gem: baseCtx.gem } : {}),
      };
      const ctx: ExecCtx = {
        ...baseCtx,
        actor: owner,
        owner,
        sourceName: binding.sourceName,
        sourceIR: binding.ir,
        target,
        primaryTarget: target,
        weight: 1,
        event,
      };
      if (!this.evalConditions(clause.conditions, ctx)) continue;
      let baseWeight = this.conditionChanceWeight(clause.conditions, ctx);
      if ((clause.chance ?? 1) < 1) {
        const chance = clause.chance ?? 1;
        if (this.rngMode === 'expected') baseWeight *= chance;
        else if (this.procChance(owner.side, chance) <= 0) continue;
      }
      if (baseWeight <= 0) continue;
      for (const action of actions) {
        let actionWeight = baseWeight;
        if (action.conditions?.length) {
          if (!this.evalConditions(action.conditions, ctx)) continue;
          actionWeight *= this.conditionChanceWeight(action.conditions, ctx);
        }
        if (action.chance != null && action.chance < 1) {
          if (this.rngMode === 'expected') actionWeight *= action.chance;
          else if (this.procChance(owner.side, action.chance) <= 0) continue;
        }
        if (actionWeight <= 0) continue;
        const bag = createRuleMods();
        let scaledAction: ModifyRuleAction = action;
        const mode = action.mode ?? 'flat';
        const value = action.value ?? 0;
        if (this.rngMode === 'expected' && actionWeight !== 1) {
          if (mode === 'percent') scaledAction = { ...action, value: value * actionWeight };
          else if (mode === 'multiplier') scaledAction = { ...action, mode: 'percent', value: (value - 1) * actionWeight };
        }
        applyIRRuleMod(bag, scaledAction);
        const actionMult = (bag.damageDealtMult ?? 1) * (bag.damageDealtKindMult?.[damageKind] ?? 1);
        if (Number.isFinite(actionMult)) mult *= actionMult;
      }
    }
    if (!Number.isFinite(mult)) return 1;
    return Math.max(0, Math.min(1000, mult));
  }

  private executeIRAction(owner: FighterState, binding: IrBindingRuntime | null, ir: EffectIR, action: EffectAction, ctx: ExecCtx): void {
    const depth = ctx.depth ?? 0;
    if (depth > 12) return;
    const actor = ctx.actor ?? owner;
    const target = ctx.target ?? null;
    const sourceName = ctx.sourceName;
    const sourceKind = ir.sourceKind;
    const contributionKind: ContributionRow['kind'] =
      sourceKind === 'trait' ? 'trait' : sourceKind === 'perk' ? 'perk' : sourceKind === 'relic-rank' ? 'relic' : sourceKind === 'spell' ? 'spell' : 'other';
    const actionNameFor = (kind: DamageKind): string => {
      if (ctx.spellModel) return kind === 'spell' ? `casts ${ctx.spellModel.name} at` : kind === 'attack' ? 'attacks' : 'damages';
      return kind === 'attack' ? 'attacks' : kind === 'spell' ? 'casts at' : 'damages';
    };
    const weight = this.rngMode === 'expected' ? clamp01(ctx.weight ?? 1) : 1;
    this.actionTypeCounts[action.type] = (this.actionTypeCounts[action.type] ?? 0) + 1;

    switch (action.type) {
      case 'dealDamage': {
        if (!target || !target.alive) return;
        const kind = action.damageKind;
        const hits = Math.max(1, Math.min(15, Math.round(action.hits ?? 1)));
        const mult = action.multiplier ?? 1;
        const label = actionNameFor(kind);
        let dealtAny = false;
        if (this.checkActionNegation(actor, target, kind, kind === 'attack' ? 'attack' : kind === 'spell' ? 'spell' : undefined)) {
          this.emitEvent('after_attacked', { actor, subject: target, target: actor, outcome: 'negated', weight });
          return;
        }
        // Belphegor: single-target spell also hits all creatures on target side.
        let hitTargets = [target];
        if (kind === 'spell' && target && owner.minions.some((m) => m.key === 'belphegor' || (m !== undefined && m.behaviors.includes('onSingleTargetCast')))) {
          if (ctx.gem && ctx.spellModel?.damage?.targets !== 'all') {
            const ownersAll = this.aliveOnSide(target.side);
            if (ownersAll.length > 1) hitTargets = ownersAll;
          }
        }
        for (const hitTarget of hitTargets) {
          for (let h = 0; h < hits; h += 1) {
            if (!target.alive && hitTarget === target) break;
            if (!hitTarget.alive) break;
            if (kind === 'attack' && !this.claimActionCounter(owner, 'attacks')) break;
            const rawScaled = this.irDamageScaling(action, ctx, hitTarget);
            const rawUnclamped = Number.isFinite(rawScaled) ? rawScaled * mult : 0;
            const raw = Number.isFinite(rawUnclamped) ? Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, rawUnclamped)) : 0;
            const fromDamageDealt = action.amount.scaling === 'damageDealt';
            const pureAdditional = action.additional === true && !fromDamageDealt;
            let base: number;
            let canDodge = action.canDodge;
            let canCrit = action.canCrit;
            if (pureAdditional) {
              // Errata: "Additional" damage is added after modifiers and bypasses Defense (attack/spell)
              // and damage reduction; indirect additional damage still subtracts 20% Defense.
              base = kind === 'indirect'
                ? Math.max(0, Math.round(raw - SIM_CONSTANTS.indirectDefensePct * hitTarget.stats.defense))
                : Math.round(raw);
              if (kind === 'attack') {
                canDodge = action.canDodge ?? true;
                canCrit = action.canCrit ?? true;
              } else if (kind === 'spell') {
                canDodge = action.canDodge ?? (hitTarget.rules.spellDodgeRatio > 0);
                canCrit = action.canCrit ?? SIM_CONSTANTS.critAppliesToSpells;
              } else {
                canDodge = false;
                canCrit = false;
              }
            } else if (fromDamageDealt) {
              // "Deals damage equal to X% of the damage dealt": the scaled amount is already final
              // damage from the triggering hit, so do not re-apply attack/spell/indirect modifiers
              // (re-applying them compounded Shadow Scythe/Sweeping Smash-style effects exponentially).
              base = Math.round(raw);
              if (kind === 'attack') {
                canDodge = action.canDodge ?? true;
                canCrit = action.canCrit ?? true;
              } else if (kind === 'spell') {
                canDodge = action.canDodge ?? (hitTarget.rules.spellDodgeRatio > 0);
                canCrit = action.canCrit ?? SIM_CONSTANTS.critAppliesToSpells;
              } else {
                canDodge = false;
                canCrit = false;
              }
            } else if (kind === 'attack') {
              base = this.attackDamage(owner, hitTarget, {
                attackPower: raw, extraMult: 1, ignoreDefensePct: action.ignoreDefensePct, additional: action.additional,
              });
              canDodge = action.canDodge ?? true;
              canCrit = action.canCrit ?? true;
            } else if (kind === 'spell') {
              const gemForSpell = ctx.gem ?? null;
              const gemDamagePct = this.gemPropDamagePct(gemForSpell);
              const gemPen = this.gemPropPenPct(gemForSpell);
              const gemPropertyMult = this.gemPotencyPropertyMult(owner, gemForSpell);
              const spellClass = ctx.spellModel?.klass ?? owner.klass;
              const offClass = spellClass && owner.klass && spellClass !== owner.klass ? owner.offClassSpellPct : 0;
              const classBonus = spellClass ? (owner.spellClassPct[spellClass] ?? 0) : 0;
              const immolation = ctx.spellModel?.pyromancerBurningSpell && owner.side === 'ally' ? this.maxPerkFlag((m) => m.immolationPct) : 0;
              const potFactor = Math.max(0, 1 + owner.spellPotencyPct + offClass + classBonus + immolation)
                * Math.max(0, owner.rules.spellPotencyMult) * this.scopedProduct(owner, (b) => b.spellPotencyMult, hitTarget)
                * Math.max(0, ctx.gem?.rules?.spellPotencyMult ?? 1)
                * gemPropertyMult;
              const matchedTier = SPELL_TIERS.find((t) => Math.abs(t.potency - action.amount.value) < 0.03) ?? ctx.spellModel?.damage?.tier ?? null;
              const tierIgnore = matchedTier?.ignoreDefense ?? 0;
              const ignorePct = (action.ignoreDefensePct ?? 0) + tierIgnore + gemPen;
              base = this.spellDamagePower(owner, hitTarget, raw * potFactor, { ignoreDefensePct: ignorePct, extraDamagePct: gemDamagePct, additional: action.additional, spellClass });
              const isAoeSpell = action.targetOverride?.kind === 'allEnemies' || action.targetOverride?.kind === 'allCreatures'
                || ((ctx.clauseTargetKind === 'allEnemies' || ctx.clauseTargetKind === 'allCreatures') && !(action.tags ?? []).some((t) => /bounce|chain/i.test(t)));
              if (isAoeSpell) base = Math.round(base * SIM_CONSTANTS.aoeSpellFactor);
              canDodge = action.canDodge ?? (hitTarget.rules.spellDodgeRatio > 0);
              canCrit = action.canCrit ?? SIM_CONSTANTS.critAppliesToSpells;
            } else {
              base = this.indirectDamagePower(owner, hitTarget, raw, { additional: action.additional });
              canDodge = false;
              canCrit = false;
            }
            const res = this.resolveDamageHit({
              attacker: owner, target: hitTarget, baseDamage: base, kind, canDodge: !!canDodge, canCrit: !!canCrit,
              sourceName, actionName: label, contributionKind, weight, ignoreShelled: true, ctx,
              spellName: ctx.spellModel?.name, approx: ctx.approx,
              forceCrit: kind !== 'indirect' && ctx.forceCrit === true,
              ...(ctx.control && (ctx.control !== 'confused' || hitTarget.side === owner.side)
                ? { note: ctx.controlNote, control: ctx.control }
                : {}),
            });
            if (res.dealt > 0 || res.blocked === false) dealtAny = dealtAny || res.dealt > 0;
            if (kind === 'attack') {
              this.emitEvent('after_attacked', { actor: owner, subject: hitTarget, target: owner, outcome: res.dodged ? 'dodge' : res.blocked ? 'blocked' : 'hit', weight });
            }
          }
        }
        if (dealtAny) this.applyCursedIfNeeded(owner, target, kind, true);
        if (kind === 'spell') this.applySpellMinionAftermath(owner, target, dealtAny);
        return;
      }
      case 'attack':
      case 'extraAttack': {
        this.performIRAttackAction(owner, action, ctx, binding);
        return;
      }
      case 'heal': {
        const targets = target ? [target] : [];
        for (const t of targets) {
          if (!t.alive) {
            if (action.revive) this.resurrectCreature(t, 1, owner, sourceName, { approx: ctx.approx });
            continue;
          }
          const amount = this.scalingFor(action.amount, ctx, t);
          this.healCreature(owner, t, amount, sourceName, { weight, overheal: action.overheal, approx: ctx.approx, gemHealMult: ctx.gem?.rules?.healingDoneMult ?? 1 });
        }
        return;
      }
      case 'applyStatus': {
        if (!target) return;
        const status = normalizeStatusId(action.status);
        if (!status) return;
        const potency = this.potencyForStatusAction(action, target, ctx);
        const turns = this.turnsForAction(action, binding?.clause);
        const keyword = typeof action.duration === 'string' ? action.duration : (binding?.clause.duration === undefined ? undefined : (typeof binding.clause.duration === 'string' ? binding.clause.duration : undefined));
        const chance = this.rngMode === 'expected' ? weight : 1;
        this.applyStatus(target, status, {
          potency, turns, permanent: turns === 'permanent' || (typeof action.duration === 'string' && action.duration === 'permanent') || (typeof action.duration === 'string' && action.duration.startsWith('until_')),
          sourceName, inflictor: owner, chance, overwrite: action.overwrite, keyword: keyword as StatusDuration | undefined,
          approx: ctx.approx, gemRules: ctx.gem?.rules ?? null,
        });
        return;
      }
      case 'applyRandomStatus': {
        this.applyRandomStatusAction(owner, action, ctx, target);
        return;
      }
      case 'removeStatus': {
        this.applyRemoveStatusAction(owner, action, ctx, target);
        return;
      }
      case 'modifyStats': {
        const targets = target ? [target] : [];
        for (const t of targets) this.applyModifyStatsAction(owner, action, ctx, t);
        return;
      }
      case 'grantBarrier': {
        if (!target) return;
        const raw = this.scalingFor(action.amount, ctx, target) * (this.rngMode === 'expected' ? weight : 1);
        this.grantBarrierTo(target, raw, owner, sourceName, action.capHighestStatPct, ctx.approx);
        return;
      }
      case 'gainShield': {
        const t = target ?? owner;
        if (!t.alive) return;
        const count = action.hits ?? 1;
        t.shields.push({ negates: action.negates ?? 'any', remaining: Math.max(1, Math.round(count)) });
        this.addLog(this.turn, t.name, `gains a shield (${action.negates ?? 'any'})`, { side: t.side === 'ally' ? 'enemy' : 'ally', note: sourceName });
        if (this.traceEvents) {
          this.traceEvent('other', t, {
            target: t,
            action: `gains a shield (${action.negates ?? 'any'})`,
            source: sourceName,
            approx: ctx.approx,
          });
        }
        return;
      }
      case 'negate': {
        const t = target ?? owner;
        if (!t.alive) return;
        const what = action.what;
        const mode = action.mode ?? 'next';
        const count = Math.max(1, Math.round(action.count ?? 1));
        if (mode === 'chance') {
          const chance = action.chance ?? 0.5;
          if (what === 'attack' || what === 'spell' || what === 'attackOrSpell' || what === 'damage') {
            t.rules.avoidDamage.push({ kind: what === 'attack' ? 'attack' : what === 'spell' ? 'spell' : what === 'damage' ? 'any' : 'any', chance, mode: 'chance', remaining: 99 });
          } else if (what === 'debuff' || what === 'status') {
            t.rules.custom.statusNegateChance = Math.max(t.rules.custom.statusNegateChance ?? 0, chance);
          } else if (what === 'crit') {
            t.rules.flags.cannotBeCrit = true;
          } else if (what === 'dodge') {
            t.rules.flags.cannotDodge = true;
          } else if (what === 'action') {
            t.negates.action += chance;
          }
          return;
        }
        if (what === 'crit') { t.rules.flags.cannotBeCrit = true; return; }
        if (what === 'dodge') { t.rules.flags.cannotDodge = true; return; }
        const amount = mode === 'always' || mode === 'perTurn' ? 999 : count;
        if (what === 'attack') t.negates.attack += amount;
        else if (what === 'spell') t.negates.spell += amount;
        else if (what === 'attackOrSpell') { t.negates.attack += amount; t.negates.spell += amount; }
        else if (what === 'damage') t.negates.damage += amount;
        else if (what === 'debuff') t.negates.debuff += amount;
        else if (what === 'status') t.negates.status += amount;
        else t.negates.action += amount;
        return;
      }
      case 'resurrect': {
        const t = target ?? ctx.event?.subject ?? null;
        if (!t || t.alive) return;
        const count = Math.max(1, Math.round(action.count ?? 1));
        for (let i = 0; i < count; i += 1) {
          if (t.alive) break;
          const hpPct = action.fullHp ? 1 : (action.hpPct ?? 1);
          if (action.consumesStatus) {
            const st = t.statuses[action.consumesStatus];
            void st;
          }
          this.resurrectCreature(t, hpPct, owner, sourceName, { consumesStatus: action.consumesStatus, approx: ctx.approx });
        }
        return;
      }
      case 'kill': {
        if (!target || !target.alive) return;
        if (action.hpThresholdPct != null && target.hp / Math.max(1, target.maxHp) > action.hpThresholdPct) return;
        if (target.isBoss && action.bossImmune === true) return;
        if (target.isDummy) {
          this.applyDamage(target, target.hp || 1, sourceName, 'other', { attacker: owner, action: 'executes', approx: ctx.approx });
          return;
        }
        if (this.rngMode === 'expected' && weight < 0.999) return;
        this.kill(target, { attacker: owner, cause: action.cause ?? sourceName, damageKind: 'indirect', approx: ctx.approx });
        return;
      }
      case 'summonMinion':
      case 'addMinionStack':
      case 'removeMinion': {
        this.applyMinionAction(owner, action, ctx, target);
        return;
      }
      case 'castSpell':
      case 'extraCast': {
        this.executeCastIRAction(owner, action, ctx);
        return;
      }
      case 'extraTurn': {
        const t = ctx.target ?? (ctx.event?.subject ?? owner);
        if (!t.alive) return;
        const count = Math.max(1, Math.round(action.count ?? 1));
        t.extraTurns += count;
        if (action.moveTo === 'top') this.moveFighterTimeline(t, 'top', { resetTurnLimits: action.resetTurnLimits, actor: owner, approx: ctx.approx });
        else if (action.moveTo === 'bottom') this.moveFighterTimeline(t, 'bottom', { resetTurnLimits: action.resetTurnLimits, actor: owner, approx: ctx.approx });
        if (action.resetTurnLimits) this.resetTurnCounters(t);
        this.pendingExtraTurnActors.push(t);
        this.addLog(this.turn, t.name, `gains ${count} extra turn${count === 1 ? '' : 's'}`, { side: t.side === 'ally' ? 'enemy' : 'ally', note: sourceName });
        if (this.traceEvents) {
          this.traceEvent('extraTurn', owner, {
            target: t,
            action: `gains ${count} extra turn${count === 1 ? '' : 's'}`,
            amount: count,
            source: sourceName,
            approx: ctx.approx,
            note: action.moveTo ? `moves ${action.moveTo}` : undefined,
          });
        }
        this.emitEvent('after_extra_turn', { actor: owner, subject: t, target: t, weight, outcome: 'granted' });
        return;
      }
      case 'defend': {
        this.doDefendOrProvoke(target && target.alive ? target : owner, 'defend');
        return;
      }
      case 'provoke': {
        this.doDefendOrProvoke(target && target.alive ? target : owner, 'provoke');
        return;
      }
      case 'moveTimeline': {
        const t = target ?? owner;
        this.moveFighterTimeline(t, action.to, {
          position: action.position, amount: action.amount, resetTurnLimits: action.resetTurnLimits, ignoresBossImmunity: action.ignoresBossImmunity,
          actor: owner, approx: ctx.approx,
        });
        return;
      }
      case 'modifyCharges': {
        this.applyModifyChargesAction(owner, action, ctx);
        return;
      }
      case 'grantTrait': {
        this.applyGrantTraitAction(owner, action, ctx, target);
        return;
      }
      case 'grantAbility': {
        this.applyGrantAbilityAction(owner, action, ctx, target);
        return;
      }
      case 'copyBuff': {
        this.applyCopyBuffAction(owner, action, ctx, target);
        return;
      }
      case 'redirectTarget': {
        const t = target ?? owner;
        if (!t.alive) return;
        let redirectSel: TargetSelector = action.redirectTo ?? { kind: 'self' };
        if (redirectSel.kind === 'self') redirectSel = { kind: 'specific', id: t.uid, side: t.side === 'ally' ? 'ally' : 'enemy' };
        const mode = action.mode ?? 'next';
        t.redirects.push({
          selector: redirectSel, mode, attackOnly: action.attackOnly, spellOnly: action.spellOnly,
          remaining: mode === 'next' || mode === 'until_attacked' ? 1 : 999,
        });
        this.activeRedirects += 1;
        return;
      }
      case 'reflectDamage': {
        const t = target ?? owner;
        if (!t.alive) return;
        t.reflects.push({
          fraction: action.fraction, mode: action.mode ?? 'percent', stat: action.stat, damageKind: action.damageKind, source: action.source,
        });
        return;
      }
      case 'modifyRule':
      case 'modifyDodge':
      case 'modifyCrit': {
        // Spell-internal damage computation notes (e.g. "based on lowest stat instead of intelligence")
        // must not persist as stacking caster rule modifiers during spell execution.
        if (action.type === 'modifyRule' && action.limitCategory === 'damage-rule' && (ir.sourceKind === 'spell' || ctx.spellModel)) return;
        if (action.type === 'modifyRule' && action.rule === 'statusPotency' && action.status) {
          let recips = this.ruleRecipients(owner, action, ctx, target);
          const singleTargeted = (ctx.clauseTargetKind === 'primaryTarget' || ctx.clauseTargetKind === 'spellTarget' || ctx.clauseTargetKind === 'specific');
          if (singleTargeted && target && target.side !== owner.side) recips = [target];
          const mode = action.mode ?? 'percent';
          const factor = mode === 'set' ? Math.max(0, action.value ?? 0) : Math.max(0, 1 + (action.value ?? 0));
          for (const r of recips) {
            if (!r.alive) continue;
            const st = r.statuses[action.status];
            if (!st) continue;
            if (st.status === 'burning' || st.status === 'poisoned' || st.status === 'bleeding' || st.status === 'bomb' || st.status === 'mania') {
              this.multiplyBurningPotency(st, factor);
            } else {
              st.potency *= factor;
              st.basePotency *= factor;
            }
            this.emitEvent('after_status_effect', { actor: owner, subject: r, target: r, status: action.status, weight, outcome: 'potency_boosted' });
          }
          return;
        }
        if (action.type === 'modifyRule' && action.rule === 'statusDuration' && action.status) {
          const recips = this.ruleRecipients(owner, action, ctx, target);
          const mode = action.mode ?? 'percent';
          for (const r of recips) {
            if (!r.alive) continue;
            const st = r.statuses[action.status];
            if (!st) continue;
            if (mode === 'set') {
              const v = action.value ?? 1;
              st.turns = v >= 100 || !Number.isFinite(v) ? Infinity : Math.max(1, v);
            } else if (mode === 'multiplier' || mode === 'percent') {
              const f = mode === 'percent' ? 1 + (action.value ?? 0) : (action.value ?? 1);
              if (Number.isFinite(st.turns)) st.turns = Math.max(1, Math.round(st.turns * f));
            } else if (mode === 'flat') {
              const v = action.value ?? 0;
              if (Number.isFinite(v) && Number.isFinite(st.turns)) st.turns = Math.max(1, Math.round(st.turns + v));
            }
          }
          return;
        }
        if (action.type === 'modifyRule' && action.rule === 'other' && action.mode === 'flag' && action.limitCategory === 'burning-heals') {
          for (const r of this.ruleRecipients(owner, action, ctx, target)) {
            if (r.alive) r.rules.flags.burningHeals = true;
          }
          return;
        }
        // Reactive triggered damage modifiers (after damage taken/dealt, after being attacked, ...)
        // must not mutate persistent rules on every trigger; that caused unbounded stacking across
        // turns. Attack/cast damage modifiers were already applied for the triggering action.
        if (action.type === 'modifyRule'
          && (action.rule === 'damageDealt' || action.rule === 'attackDamage' || action.rule === 'spellDamage'
            || action.rule === 'indirectDamage' || action.rule === 'damageTaken')
          && ctx.event
          && String(ctx.event.trigger).startsWith('after_')
          && ctx.event.trigger !== 'after_start_of_battle_effects') return;
        if (action.type === 'modifyRule' && action.rule === 'dodgeChance' && action.mode === 'set' && (action.value ?? 0) <= 0) {
          owner.rules.flags.cannotBeDodged = true;
          return;
        }
        const recipients = this.ruleRecipients(owner, action, ctx, target);
        for (const r of recipients) {
          if (!r.alive) continue;
          applyIRRuleMod(r.rules, action);
          // Keep assistant flags in sync for Disarmed/Proficient etc.
          if (action.type === 'modifyRule') {
            if (action.rule === 'dodgeChance' && action.mode === 'set' && action.value === 0) r.rules.flags.cannotDodge = true;
            if (action.rule === 'other' && action.mode === 'flag' && action.limitCategory === 'burning-heals') r.rules.flags.burningHeals = true;
          }
        }
        return;
      }
      case 'preventDamage': {
        const t = action.source === 'target' ? (ctx.event?.subject ?? target ?? owner) : (ctx.event?.subject && action.source === 'self' ? owner : (target ?? owner));
        if (!t.alive) return;
        let amount = 0;
        if (action.amount) {
          if (action.amount.scaling === 'percent') amount = action.amount.value;
          else amount = this.scalingFor(action.amount, ctx, t) * (this.rngMode === 'expected' ? weight : 1);
        }
        t.preventions.push({
          mode: action.mode, amount,
          damageKind: action.damageKind,
          hpFloorPct: action.hpFloorPct ?? (action.mode === 'hpFloor' ? 0.5 : undefined),
          remaining: action.mode === 'nextHit' ? 1 : 999,
        });
        return;
      }
      case 'avoidDamage': {
        const t = target ?? owner;
        if (!t.alive) return;
        const chance = action.mode === 'always' || action.mode === 'next'
          ? 1
          : clamp01(action.chance ?? 0.2);
        t.rules.avoidDamage.push({
          kind: action.kind === 'any' ? 'any' : action.kind,
          chance,
          mode: action.mode,
          remaining: action.mode === 'next' ? Math.max(1, Math.round(action.count ?? 1)) : 999,
        });
        return;
      }
    }
  }

  private ruleRecipients(owner: FighterState, action: EffectAction, ctx: ExecCtx, target: FighterState | null): FighterState[] {
    const scope = 'scope' in action ? action.scope : undefined;
    let list: FighterState[];
    if (scope === 'allies') list = this.aliveOnSide(owner.side);
    else if (scope === 'enemies') list = this.aliveOnSide(this.opposingSide(owner.side));
    else if (scope === 'allCreatures') list = this.allFighterStates().filter((f) => f.alive);
    else if (scope === 'triggerSubject') list = ctx.event?.subject ? [ctx.event.subject] : [];
    else if (scope === 'self' || scope === 'sourceOwner') list = [owner];
    else if (target) list = [target];
    else list = [owner];
    return list;
  }

  private irDamageScaling(action: DealDamageAction, ctx: ExecCtx, target: FighterState): number {
    const amount = action.amount;
    if (amount.scaling === 'custom' && action.statusSource) {
      const stId = normalizeStatusId(action.statusSource);
      if (stId === 'burning') {
        if (amount.value > 1) {
          const st = target.statuses.burning;
          return st ? this.burningTickRaw(target, st) * amount.value : 0;
        }
        const sourceWho = amount.from === 'self' ? (ctx.owner ?? ctx.actor) : (amount.from === 'target' ? target : (ctx.event?.subject ?? target));
        const st = sourceWho?.statuses.burning ?? target.statuses.burning;
        if (!st) return 0;
        const selected = amount.from === 'target' || amount.from === 'triggerSubject' ? target.statuses.burning ?? st : st;
        return selected.potency * amount.value;
      }
      if (stId) {
        const st = target.statuses[stId] ?? (ctx.owner ?? ctx.actor)?.statuses[stId];
        if (!st) return 0;
        return st.potency * amount.value;
      }
    }
    if (amount.scaling === 'custom') {
      const base = Number.isFinite(ctx.event?.amount ?? 0) ? (ctx.event?.amount ?? 0) : 0;
      const v = base * amount.value;
      return Number.isFinite(v) ? v : 0;
    }
    return this.scalingFor(amount, ctx, target);
  }

  private spellDamagePower(attacker: FighterState, target: FighterState, potency: number, opts: { ignoreDefensePct?: number; extraDamagePct?: number; additional?: boolean; spellClass?: string } = {}): number {
    const ignore = Math.min(0.9, (opts.ignoreDefensePct ?? 0) + attacker.rules.spellIgnoreDefense + this.scopedSum(attacker, (b) => b.spellIgnoreDefense));
    const def = opts.additional ? 0 : this.effectiveDefense(target, ignore);
    const base = Math.max(potency - def, 0);
    let mods = 1 + attacker.dealtPct.spell + (opts.extraDamagePct ?? 0);
    mods *= this.classFactor(attacker, target, opts.spellClass || attacker.klass);
    mods *= this.outgoingStatusMult(attacker, 'spell');
    const silenced = attacker.statuses.silenced;
    const silStr = this.statusStrength(silenced);
    if (silenced?.resistant && silStr > 0) mods *= 1 - 0.5 * silStr;
    mods *= (attacker.bonusSpellDamageMult ?? 1);
    mods *= this.targetTakenMult(target, 'spell', attacker, { bypassReduction: opts.additional });
    return Math.max(0, Math.round(base * mods));
  }

  private indirectDamagePower(source: FighterState | null, target: FighterState, potency: number, opts: { additional?: boolean; extraSourceClass?: string } = {}): number {
    let mods = 1 + (source?.dealtPct.indirect ?? 0);
    const srcKlass = source?.klass ?? opts.extraSourceClass ?? '';
    mods *= source?.alwaysStrong ? 2 : classMod(srcKlass, target.klass);
    mods *= source ? this.outgoingStatusMult(source, 'indirect') : 1;
    mods *= this.targetTakenMult(target, 'indirect', source, { bypassReduction: opts.additional });
    const base = potency * mods;
    const def = opts.additional ? 0 : SIM_CONSTANTS.indirectDefensePct * target.stats.defense;
    return Math.max(0, Math.round(base - def));
  }

  private potencyForStatusAction(action: ApplyStatusAction, target: FighterState, ctx: ExecCtx): number | undefined {
    const actor = ctx.actor ?? ctx.owner;
    if (action.potency == null) return undefined;
    switch (action.potencyKind) {
      case 'pctActorStat':
        return actor ? this.statOf(actor, action.potencyStat ?? 'intelligence') * action.potency : action.potency;
      case 'pctTargetStat':
        return this.statOf(target, action.potencyStat ?? 'highest') * action.potency;
      case 'pctTargetMaxHp':
        return target.maxHp * action.potency;
      case 'pctTargetCurrentHp':
        return target.hp * action.potency;
      case 'percentOfSource':
        return actor ? this.statOf(actor, action.potencyStat ?? 'highest') * action.potency : action.potency;
      case 'turnsOfStatus':
      case 'flat':
      default:
        return action.potency;
    }
  }

  private turnsForAction(action: { turns?: number | 'default' | 'permanent'; duration?: import('./ir').EffectDuration }, clause?: EffectClause): number | 'default' | 'permanent' {
    if (action.turns != null) return action.turns;
    const d = action.duration ?? clause?.duration;
    if (d == null) return 'default';
    if (typeof d === 'number') return d;
    if (d === 'permanent') return 'permanent';
    // until-keyword statuses default Infinity via keyword; pass 'permanent' to avoid finite duration.
    return 'permanent';
  }

  private performIRAttackAction(owner: FighterState, action: AttackAction | ExtraAttackAction, ctx: ExecCtx, binding: IrBindingRuntime | null): void {
    const isExtra = action.type === 'extraAttack';
    const attackCapOnce = this.customScopedSum(owner, 'lc:cap-attacks-once') > 0;
    const hits = attackCapOnce ? 1 : (isExtra ? 1 : Math.max(1, Math.min(10, Math.round(action.hits ?? 1))));
    const count = attackCapOnce ? 1 : (isExtra ? Math.max(1, Math.min(20, Math.round(action.count ?? 1))) : 1);
    const multiplier = action.multiplier ?? 1;
    const canDodge = action.canDodge ?? true;
    const canCrit = action.canCrit ?? true;
    const mode = isExtra ? (action.kind === 'random' ? 'randomEnemy' : action.kind === 'retaliate' ? 'retaliate' : 'additional') : (action.mode ?? 'normal');
    const weight = this.rngMode === 'expected' ? clamp01(ctx.weight ?? 1) : 1;

    let targetList: { target: FighterState; weight: number }[] = [];
    const fallbackTarget = () => {
      if (ctx.target && ctx.target.alive && (ctx.target.side !== owner.side || ctx.confusedRedirect)) return ctx.target;
      if (ctx.event?.actor && ctx.event.actor.alive && ctx.event.actor.side !== owner.side && (mode === 'retaliate' || !ctx.target)) return ctx.event.actor;
      if (ctx.primaryTarget && ctx.primaryTarget.alive && ctx.primaryTarget.side !== owner.side) return ctx.primaryTarget;
      return this.primaryTargetForSide(owner, ctx);
    };
    const foes = this.aliveOnSide(this.opposingSide(owner.side));
    if (mode === 'allEnemies') {
      targetList = foes.map((f) => ({ target: f, weight: 1 }));
    } else if (mode === 'randomEnemy') {
      const pool = foes;
      if (pool.length > 0) {
        if (this.rngMode === 'expected') targetList = pool.map((f) => ({ target: f, weight: 1 / pool.length }));
        else {
          const chosen = this.selectSingleFrom(pool, ctx, true);
          if (chosen) targetList = [{ target: chosen, weight: 1 }];
        }
      }
    } else if (ctx.target && ctx.target.alive && ctx.target.side === owner.side && ctx.confusedRedirect) {
      targetList = [{ target: ctx.target, weight: 1 }];
    } else {
      const t = ctx.target && ctx.target.alive && ctx.target.side !== owner.side
        ? ctx.target
        : (mode === 'retaliate' && ctx.event?.actor && ctx.event.actor.alive && ctx.event.actor.side !== owner.side
          ? ctx.event.actor
          : (ctx.primaryTarget && ctx.primaryTarget.alive && ctx.primaryTarget.side !== owner.side ? ctx.primaryTarget : fallbackTarget()));
      if (t) targetList = [{ target: t, weight: 1 }];
    }
    if (targetList.length === 0) return;

    // Pre-attack minion multipliers (Brim Fiends / Asmodeus).
    let preMult = 1;
    let asmodeus = false;
    for (const m of owner.minions) {
      if (m.key === 'brim-fiends' && (mode === 'normal' || mode === 'additional' || mode === 'retaliate')) {
        const stacks = m.stacks;
        preMult *= 1 + 0.5 * stacks;
        this.removeMinionStacks(owner, m.key, stacks, owner);
        this.addLog(this.turn, owner.name, `sacrifices ${stacks} Brim Fiends`, { note: `+${stacks * 50}% attack damage`, side: owner.side });
      }
      if (m.key === 'asmodeus') asmodeus = true;
    }
    const opponentHasOulala = owner.side === 'enemy' && this.aliveOnSide('ally').some((f) => f.namedFlags.oulala || f.traitModels.some((t) => /oulala/i.test(t.name)));
    const prevAlwaysIR = owner.rules.flags.alwaysCrit;
    const prevNoDodgeIR = owner.rules.flags.cannotBeDodged;
    if (asmodeus) { owner.rules.flags.alwaysCrit = true; owner.rules.flags.cannotBeDodged = true; }
    let anyDealtIR = false;
    try {
    for (let c = 0; c < count; c += 1) {
      for (const tw of targetList) {
        let target = tw.target;
        if (!target.alive) {
          const next = this.primaryTargetForSide(owner, ctx);
          if (!next) return;
          target = next;
        }
        for (let h = 0; h < hits; h += 1) {
          if (!target.alive) break;
          if (!this.claimActionCounter(owner, 'attacks')) return;
          if (this.checkActionNegation(owner, target, 'attack', 'attack')) {
            this.emitEvent('after_attacked', { actor: owner, subject: target, target: owner, outcome: 'negated', weight: weight * tw.weight });
            continue;
          }
          const preAttackMult = this.collectTriggeredDamageRuleMult(owner, 'after_attack', ctx, target, 'attack');
          let base = this.attackDamage(owner, target, {
            extraMult: multiplier * preMult * preAttackMult,
            attackPower: undefined,
          });
          const oulalaMult = target.side === owner.side && owner.side === 'enemy'
            && opponentHasOulala && this.hasStatus(owner, 'confused')
            && (ctx.confusedRedirect || this.rngMode === 'expected') ? 2.5 : 1;
          if (oulalaMult !== 1) base = Math.round(base * oulalaMult);
          const attackControl = ctx.control && (ctx.control !== 'confused' || target.side === owner.side) ? ctx.control : undefined;
          const res = this.resolveDamageHit({
            attacker: owner, target, baseDamage: base, kind: 'attack', canDodge, canCrit,
            sourceName: ctx.sourceName, actionName: 'attacks', contributionKind: 'attack',
            weight: weight * tw.weight, ignoreShelled: true, ctx, attackAction: true,
            approx: ctx.approx,
            ...(attackControl ? { note: ctx.controlNote, control: attackControl } : {}),
          });
          if (res.attempted && !res.dodged && !res.blocked) anyDealtIR = true;
          if (target.alive || res.dealt > 0) {
            if (res.dealt > 0) {
              if (ctx.spellModel || binding?.sourceKind === 'spell' || !binding) {
                this.triggerAttackAftermath(owner, target);
              }
              // Minion post-attack hooks (Dire Wolves, Animated Weapon, Famine, Asmodeus splash).
              this.triggerMinionAttackHooks(owner, target, res.finalDamage, res.dealt);
            }
            this.emitEvent('after_attacked', { actor: owner, subject: target, target: owner, outcome: res.dodged ? 'dodge' : res.blocked ? 'blocked' : 'hit', weight: weight * tw.weight });
          }
        }
      }
    }
    } finally {
      owner.rules.flags.alwaysCrit = prevAlwaysIR;
      owner.rules.flags.cannotBeDodged = prevNoDodgeIR;
    }
    const firstTarget = targetList[0]?.target ?? null;
    this.applyCursedIfNeeded(owner, firstTarget, 'attack', anyDealtIR);
  }

  private findSpellByRef(id?: string, name?: string): { spell: import('../types').Spell; model: SpellModel; gem: GemRuntime | null; ir?: EffectIR[] } | null {
    if (id) {
      const sp = this.index.spellById.get(id);
      if (sp) {
        const ir = getModelIRs(sp);
        return { spell: sp, model: analyzeSpell(sp), gem: null, ...(ir.length ? { ir } : {}) };
      }
    }
    if (name) {
      const sp = this.index.spellByName?.get(name.toLowerCase()) ?? this.data.spells.find((s) => s.name.toLowerCase() === name.toLowerCase());
      if (sp) {
        const ir = getModelIRs(sp);
        return { spell: sp, model: analyzeSpell(sp), gem: null, ...(ir.length ? { ir } : {}) };
      }
    }
    return null;
  }

  private executeCastIRAction(caster: FighterState, action: CastSpellAction | ExtraCastAction, ctx: ExecCtx): void {
    if (!caster.alive) return;
    const count = Math.max(1, Math.min(10, Math.round(action.count ?? 1)));
    const autoFlag = 'automatic' in action ? action.automatic : undefined;
    const manual = action.manual != null ? action.manual : !autoFlag;
    const random = 'random' in action ? action.random : undefined;
    const spellClass = 'spellClass' in action ? action.spellClass : undefined;
    const expectedChance = this.rngMode === 'expected' ? clamp01(ctx.weight ?? 1) : 1;
    for (let i = 0; i < count; i += 1) {
      let ref: { spell: import('../types').Spell; model: SpellModel; gem: GemRuntime | null; ir?: EffectIR[] } | null = null;
      let gem: GemRuntime | null = null;
      if (random) {
        let pool = caster.gemModels;
        if (random === 'sameClass' && spellClass) pool = pool.filter((g) => g.spell.klass?.toLowerCase() === spellClass.toLowerCase());
        if (random === 'known' || random === 'enemy' || random === 'any') pool = pool;
        if (pool.length > 0) {
          const idx = hashSeed(`${caster.uid}|${this.turn}|${this.eventSeq}|${i}|${random}|${spellClass ?? ''}`) % pool.length;
          gem = pool[idx]!;
          ref = { spell: gem.spell, model: gem.model, gem, ...(gem.ir?.length ? { ir: gem.ir } : {}) };
        } else if (random === 'any') {
          const spells = this.data.spells;
          if (spells.length > 0) {
            const sp = spells[hashSeed(`${caster.uid}|${this.turn}|${this.eventSeq}|${i}|any`) % spells.length]!;
            const ir = getModelIRs(sp);
            ref = { spell: sp, model: analyzeSpell(sp), gem: null, ...(ir.length ? { ir } : {}) };
          }
        }
      } else {
        if (action.spellId || action.spellName) ref = this.findSpellByRef(action.spellId, action.spellName);
        else if (spellClass) {
          gem = caster.gemModels.find((g) => g.spell.klass?.toLowerCase() === spellClass.toLowerCase()) ?? null;
          if (gem) ref = { spell: gem.spell, model: gem.model, gem, ...(gem.ir?.length ? { ir: gem.ir } : {}) };
        }
        if (!ref && ctx.gem) {
          gem = ctx.gem;
          ref = { spell: gem.spell, model: gem.model, gem, ...(gem.ir?.length ? { ir: gem.ir } : {}) };
        }
        if (!ref && caster.gemModels.length > 0) {
          gem = caster.gemModels[0]!;
          ref = { spell: gem.spell, model: gem.model, gem, ...(gem.ir?.length ? { ir: gem.ir } : {}) };
        }
      }
      if (!ref) continue;
      if (action.type === 'extraCast' && gem) {
        const idx = gem.gemIndex;
        const charges = caster.gemCharges[idx];
        if (charges != null) {
          const arcaneFree = this.hasStatus(caster, 'arcane') || (caster.rules.custom.arcaneChainFree ?? 0) > 0;
          const freeFlag = (caster.rules.custom.freeSpellCharges ?? 0) > 0;
          const kindle = caster.side === 'ally' && ref.model.pyromancerBurningSpell && this.maxPerkFlag((m) => m.kindleTheFlame ? 1 : 0) > 0;
          if (!arcaneFree && !freeFlag && !kindle) {
            if (charges <= 1e-9) continue;
            const cost = this.rngMode === 'expected' ? clamp01(ctx.weight ?? 1) : 1;
            if (cost > 0) {
              caster.gemCharges[idx] = Math.max(0, charges - cost);
              this.emitEvent('after_charge_spent', { actor: caster, subject: caster, target: caster, amount: cost, outcome: 'spent' });
            }
          } else if (freeFlag) {
            delete caster.rules.custom.freeSpellCharges;
          }
        }
      }
      if (action.type === 'extraCast' && action.requireCharges && gem) {
        const cIdx = gem.gemIndex;
        if (caster.gemCharges[cIdx] != null && caster.gemCharges[cIdx]! <= 0) continue;
      }
      if (action.type === 'castSpell' && action.chargeCost === 'none') {
        caster.rules.custom.freeSpellCharges = 1;
      }
      const automatic = !manual || action.type === 'extraCast' ? !manual : false;
      this.castSpell(caster, ref.model, {
        gem: gem ?? undefined,
        automatic: !manual,
        chance: expectedChance,
        ir: ref.ir,
        approx: ctx.approx,
      });
    }
  }

  private applyRandomStatusAction(actor: FighterState, action: ApplyRandomStatusAction, ctx: ExecCtx, target: FighterState | null): void {
    if (!target || !target.alive) return;
    const poolIds = STATUS_IDS.filter((id) => {
      const def = STATUS_REGISTRY[id];
      if (action.pool === 'buff' && !def.beneficial) return false;
      if (action.pool === 'debuff' && !def.harmful) return false;
      if (action.pool === 'all' && !def.harmful && !def.beneficial) return false;
      if (action.pool === 'status' && !def.harmful && !def.beneficial) return false;
      if (action.exclude?.map((s) => normalizeStatusId(s)).includes(id)) return false;
      if (def.params.excludedFromRandomDebuffs === true && def.harmful && action.pool !== 'buff') return false;
      return true;
    });
    if (poolIds.length === 0) return;
    const count = Math.max(1, Math.min(poolIds.length, Math.round(action.count ?? 1)));
    const distinct = action.distinct !== false;
    const chosen: StatusId[] = [];
    let seedStr = `${actor.uid}|${target.uid}|${this.turn}|${this.eventSeq}|${action.id ?? ''}`;
    let attempt = 0;
    while (chosen.length < count && attempt < 50) {
      const idx = hashSeed(`${seedStr}|${attempt}`) % poolIds.length;
      const id = poolIds[idx]!;
      if (!distinct || !chosen.includes(id)) chosen.push(id);
      attempt += 1;
    }
    for (const id of chosen) {
      const turns = action.turns === 'permanent' ? 'permanent' : action.turns;
      this.applyStatus(target, id, {
        turns: turns ?? 'default', permanent: action.turns === 'permanent', sourceName: ctx.sourceName, inflictor: actor,
        chance: this.rngMode === 'expected' ? clamp01(ctx.weight ?? 1) : 1,
        approx: ctx.approx, gemRules: ctx.gem?.rules ?? null,
      });
    }
  }

  private applyRemoveStatusAction(actor: FighterState, action: RemoveStatusAction, ctx: ExecCtx, target: FighterState | null): void {
    if (!target) return;
    const wanted = action.statuses?.map((s) => normalizeStatusId(s)).filter(Boolean) as StatusId[] | undefined;
    const kind = action.kind ?? (action.mode === 'cleanse' ? 'debuff' : action.mode === 'dispel' ? 'buff' : 'any');
    const matched: StatusId[] = [];
    for (const id of STATUS_IDS) {
      if (!target.statuses[id]) continue;
      if (wanted && wanted.length > 0 && !wanted.includes(id)) continue;
      if (kind === 'buff' && !STATUS_REGISTRY[id].beneficial) continue;
      if (kind === 'debuff' && !STATUS_REGISTRY[id].harmful) continue;
      matched.push(id);
    }
    const max = action.count != null ? Math.max(0, Math.round(action.count)) : matched.length;
    const picked = matched.slice(0, max);
    const reason: Parameters<Battle['removeStatus']>[2] =
      action.mode === 'cleanse' ? 'cleanse' : action.mode === 'dispel' ? 'dispel' : action.mode === 'expire' ? 'expire' : action.mode === 'steal' || action.mode === 'transfer' ? 'steal' : 'remove';
    let recipients: FighterState[] = [];
    if (action.mode === 'steal' || action.mode === 'transfer') {
      const sel = action.toTarget ?? action.grantTo;
      if (sel) recipients = this.selectTargetsDetailed(sel, ctx, false).map((x) => x.target);
      if (recipients.length === 0) recipients = [actor];
    }
    for (const id of picked) {
      const st = target.statuses[id];
      if (!st) continue;
      const info = { ...st };
      this.removeStatus(target, id, reason, { actor, approx: ctx.approx });
      if (action.mode === 'steal' || action.mode === 'transfer') {
        for (const rec of recipients) {
          if (!rec.alive) continue;
          this.applyStatus(rec, id, {
            potency: info.potency, turns: Number.isFinite(info.turns) ? Math.max(1, info.turns) : 'permanent',
            sourceName: ctx.sourceName, inflictor: actor, chance: 1, overwrite: true, approx: ctx.approx,
          });
        }
      }
    }
  }

  private applyStatChange(owner: FighterState | null, target: FighterState, stat: StatKey, delta: number, sourceName: string, modifierRules?: RuleMods | null): number {
    if (!target.alive || !Number.isFinite(delta) || delta === 0) return 0;
    if (delta > 0) {
      if (this.hasStatus(target, 'feared') || target.rules.flags.blocksStatGain) return 0;
      delta *= 1 + (target.rules.custom.statGainBonus ?? 0) + (modifierRules?.custom.statGainBonus ?? 0);
    } else {
      if (this.hasStatus(target, 'warded') || target.rules.flags.blocksStatLoss) return 0;
      delta *= Math.max(0, 1 - (target.rules.custom.statLossReduction ?? 0) - (modifierRules?.custom.statLossReduction ?? 0));
    }
    const old = target.stats[stat];
    const baseRef = target.startStats ?? target.stats;
    let newVal = old + delta;
    let actual = delta;
    if (delta > 0) {
      const base = Math.max(1, baseRef?.[stat] ?? old);
      const thresholdMult = 1 + Math.max(0, this.customScopedSum(target, 'lc:stat-gain-threshold-pct', null));
      const threshold = (target.rules.flags.furtherBeyond ? SIM_CONSTANTS.statGainDiminishingThresholdFurtherBeyond : SIM_CONSTANTS.statGainDiminishingThreshold) * thresholdMult;
      const total = old + delta;
      if (total >= base * threshold) {
        // Exact errata: max(base x threshold x (1 - current/(current+value)), 1% x value).
        const gain = Math.max(
          base * threshold * (1 - old / Math.max(1e-9, total)),
          SIM_CONSTANTS.statGainDiminishingMinPct * delta,
        );
        newVal = old + gain;
        actual = gain;
      }
    } else {
      const floor = Math.max(stat === 'health' ? 1 : 0, (baseRef?.[stat] ?? old) * SIM_CONSTANTS.statFloorPctOfStart);
      if (newVal < floor) newVal = floor;
      if (newVal > old && delta < 0) newVal = old;
      actual = newVal - old;
    }
    if (Math.abs(actual) < 1e-9) return 0;
    if (!this.claimActionCounter(target, actual > 0 ? 'stats_gained' : 'stats_lost')) return 0;
    target.stats[stat] = stat === 'defense' ? Math.max(0, newVal) : Math.max(1, newVal);
    actual = target.stats[stat] - old;
    target.inBattleDeltas[stat] = (target.inBattleDeltas[stat] ?? 0) + actual;
    if (target.artifactStatusBase) target.artifactStatusBase[stat] = Math.max(stat === 'defense' ? 0 : 1, target.artifactStatusBase[stat] + actual);
    if (stat === 'health') {
      target.maxHp = Math.max(1, Math.round(target.stats.health));
      target.hp = Math.min(target.hp, target.maxHp);
    }
    if (actual > 0) {
      this.emitEvent('after_stat_gain', { actor: owner, subject: target, target, amount: actual, outcome: 'gain', sourceName });
    } else {
      this.emitEvent('after_stat_loss', { actor: owner, subject: target, target, amount: -actual, outcome: 'loss', sourceName });
    }
    this.emitEvent('after_stat_change', { actor: owner, subject: target, target, amount: Math.abs(actual), outcome: actual > 0 ? 'gain' : 'loss', sourceName });
    return actual;
  }

  private applyModifyStatsAction(owner: FighterState, action: ModifyStatsAction, ctx: ExecCtx, target: FighterState): void {
    if (!target.alive) return;
    const gemRules = ctx.gem?.rules ?? null;
    const sourceWho = action.source ? this.resolveWho(action.source, ctx) : null;
    const allStats: StatKey[] = ['health', 'attack', 'intelligence', 'defense', 'speed'];
    const op = action.operation;
    const fraction = action.fraction ?? action.amount ?? 1;
    const pickFromStat = (f: FighterState, spec: ModifyStatsAction['fromStat']): StatKey => {
      if (spec && spec !== 'all' && spec !== 'highestStat' && spec !== 'lowestStat') return spec;
      if (spec === 'lowestStat') {
        return (['attack', 'intelligence', 'defense', 'speed'] as StatKey[]).sort((a, b) => f.stats[a] - f.stats[b])[0]!;
      }
      return (['attack', 'intelligence', 'defense', 'speed'] as StatKey[]).sort((a, b) => f.stats[b] - f.stats[a])[0]!;
    };
    if (op === 'steal') {
      const thief = action.source === 'target' ? target : owner;
      const victim = action.source === 'target' ? owner : target;
      if (thief === victim) return;
      const fromStat = pickFromStat(victim, action.fromStat ?? 'highestStat');
      const toStat = action.toStat && action.toStat !== 'highestStat' && action.toStat !== 'lowestStat' ? action.toStat : (action.stats?.[0] ?? fromStat);
      const amount = Math.max(0, victim.stats[fromStat] * clamp01(fraction) * (this.rngMode === 'expected' ? clamp01(ctx.weight ?? 1) : 1));
      if (amount <= 0) return;
      if (this.hasStatus(victim, 'warded') || victim.rules.flags.blocksStatLoss) return;
      const lost = -this.applyStatChange(thief, victim, fromStat, -amount, ctx.sourceName, gemRules);
      if (lost > 0) this.applyStatChange(owner, thief, toStat, lost, ctx.sourceName, gemRules);
      return;
    }
    if (op === 'share' || op === 'copy') {
      const source = sourceWho ?? (action.source === 'target' ? target : owner);
      const dest = target;
      const stats = action.stats && action.stats.length > 0 ? action.stats : allStats;
      for (const stat of stats) {
        const srcVal = this.statOf(source, stat);
        const desired = source === dest ? srcVal : srcVal * clamp01(fraction);
        let delta: number;
        if (op === 'copy') delta = desired - dest.stats[stat];
        else delta = Math.max(0, desired - dest.stats[stat]);
        if (op === 'share' && delta <= 0) continue;
        if (Math.abs(delta) > 1e-9) {
          this.applyStatChange(owner, dest, stat, Math.round(delta), ctx.sourceName, gemRules);
        }
      }
      return;
    }
    const stats: StatKey[] = action.stats && action.stats.length > 0
      ? action.stats
      : action.allStats
        ? allStats
        : action.amounts
          ? Object.keys(action.amounts) as StatKey[]
          : action.toStat && action.toStat !== 'highestStat' && action.toStat !== 'lowestStat'
            ? [action.toStat]
            : ['attack', 'intelligence', 'defense', 'speed'];
    const basisRef = action.basis === 'base' ? (target.ref?.stats ?? target.startStats ?? target.stats) : (target.startStats ?? target.stats);
    for (const stat of stats) {
      const val = action.amounts?.[stat] ?? action.amount ?? 0;
      const sign = op === 'subtract' ? -1 : 1;
      let delta = 0;
      if (op === 'add' || op === 'subtract') {
        delta = action.mode === 'percent' ? basisRef[stat] * val * sign : val * sign;
      } else if (op === 'multiply') {
        const factor = action.mode === 'percent' ? 1 + val : val;
        delta = target.stats[stat] * (factor - 1);
      } else if (op === 'set') {
        const desired = action.mode === 'percent' ? basisRef[stat] * val : val;
        delta = desired - target.stats[stat];
      }
      if (this.rngMode === 'expected') delta *= clamp01(ctx.weight ?? 1);
      if (Math.abs(delta) > 1e-9) this.applyStatChange(owner, target, stat, delta, ctx.sourceName, gemRules);
    }
  }

  private applyMinionAction(owner: FighterState, action: SummonMinionAction | AddMinionStackAction | RemoveMinionAction, ctx: ExecCtx, target: FighterState | null): void {
    if (action.type === 'removeMinion') {
      const recipient = target ?? owner;
      if (action.all) {
        for (const m of [...recipient.minions]) this.removeMinionStacks(recipient, m.key, m.stacks, owner);
        return;
      }
      const name = action.minionName ?? action.minionId;
      const def = resolveMinion(name);
      const m = def ? recipient.minions.find((x) => x.id === def.id || x.key === def.key) : recipient.minions[0];
      if (!m) return;
      const count = action.stacks ?? m.stacks;
      this.removeMinionStacks(recipient, m.key, count, owner);
      return;
    }
    const recipient = action.type === 'summonMinion' && action.owner === 'enemy'
      ? this.aliveOnSide(this.opposingSide(owner.side))[0] ?? owner
      : (action.type === 'summonMinion' && action.owner === 'target' ? (target ?? owner) : owner);
    const name = action.minionName ?? action.minionId;
    if (!name && action.type === 'addMinionStack') {
      // Add a stack to a random/first existing minion when unspecified.
      const existing = recipient.minions[0];
      if (!existing) return;
      const cap = existing.maxStacks + Math.floor(recipient.rules.minionStacksBonus ?? 0);
      const before = existing.stacks;
      existing.stacks = Math.min(cap, existing.stacks + (action.stacks ?? 1));
      const added = existing.stacks - before;
      if (this.traceEvents && added > 0) {
        this.traceEvent('summon', owner, {
          target: recipient,
          action: `gains ${added} stack${added === 1 ? '' : 's'} of ${existing.name}`,
          amount: added,
          source: ctx.sourceName,
          approx: ctx.approx,
          note: action.type,
        });
      }
      this.emitEvent('after_minion_gained', { actor: owner, subject: recipient, target: recipient, outcome: 'gained' });
      return;
    }
    const def = resolveMinion(name);
    if (!def) return;
    if (!this.claimActionCounter(recipient, 'minions_gained')) return;
    const baseCap = action.type === 'addMinionStack' || action.type === 'summonMinion' ? (action.maxStacks ?? def.maxStacks) : def.maxStacks;
    const cap = baseCap + Math.floor(recipient.rules.minionStacksBonus ?? 0);
    const requested = Math.max(1, Math.round(action.stacks ?? 1));
    let existing = recipient.minions.find((m) => m.id === def.id || m.key === def.key);
    const before = existing?.stacks ?? 0;
    if (existing) {
      existing.stacks = Math.min(cap, existing.stacks + requested);
    } else {
      existing = createMinionRuntime(def.id, Math.min(cap, requested), cap) ?? undefined;
      if (existing) {
        existing.maxStacks = cap;
        recipient.minions.push(existing);
      }
    }
    if (!existing) return;
    const addedStacks = existing.stacks - before;
    if (action.type === 'summonMinion') this.counters.minionsSummoned += 1;
    if (addedStacks > 0 && def.key === 'unstable-horror') {
      for (const stat of ['health', 'attack', 'intelligence', 'defense', 'speed'] as StatKey[]) {
        const delta = recipient.stats[stat] * 0.05 * addedStacks;
        if (Math.abs(delta) > 1e-9) this.applyStatChange(owner, recipient, stat, delta, `Minion: ${def.name}`);
      }
    }
    if (addedStacks > 0) {
      this.addLog(this.turn, recipient.name, `gains ${addedStacks} stack${addedStacks === 1 ? '' : 's'} of ${def.name}`, { side: recipient.side === 'ally' ? 'enemy' : 'ally', note: ctx.sourceName });
      if (this.traceEvents) {
        this.traceEvent('summon', owner, {
          target: recipient,
          action: `gains ${addedStacks} stack${addedStacks === 1 ? '' : 's'} of ${def.name}`,
          amount: addedStacks,
          source: ctx.sourceName,
          approx: ctx.approx,
          note: action.type,
        });
      }
      if (action.type === 'summonMinion') this.emitEvent('after_summon', { actor: owner, subject: recipient, target: recipient, outcome: 'summoned' });
      this.emitEvent('after_minion_gained', { actor: owner, subject: recipient, target: recipient, outcome: 'gained' });
    }
  }

  private removeMinionStacks(owner: FighterState, key: string, count: number, actor: FighterState | null): void {
    const idx = owner.minions.findIndex((m) => m.key === key || m.id === key || m.name.toLowerCase() === key.toLowerCase());
    if (idx < 0) return;
    const m = owner.minions[idx]!;
    const removed = Math.min(m.stacks, Math.max(1, count));
    m.stacks -= removed;
    if (m.stacks <= 0) owner.minions.splice(idx, 1);
    if (this.traceEvents) {
      this.traceEvent('other', actor ?? owner, {
        target: owner,
        action: `loses ${removed} stack${removed === 1 ? '' : 's'} of ${m.name}`,
        amount: removed,
        note: 'minion removed',
      });
    }
    this.emitEvent('after_minion_lost', { actor, subject: owner, target: owner, outcome: 'lost', amount: removed });
  }

  private applyModifyChargesAction(owner: FighterState, action: ModifyChargesAction, ctx: ExecCtx): void {
    const target = ctx.target ?? owner;
    if (!target) return;
    const amount = action.amount ?? 1;
    let indices: number[] = [];
    if (action.allSpells || (!action.spellId && !action.spellName && !action.randomSpell)) indices = target.gemModels.map((g) => g.gemIndex);
    else if (action.randomSpell) {
      const pool = target.gemModels;
      if (pool.length > 0) indices = [pool[hashSeed(`${target.uid}|${this.turn}|${this.eventSeq}|charge`) % pool.length]!.gemIndex];
    } else {
      const ref = this.findSpellByRef(action.spellId, action.spellName);
      const gem = ref ? target.gemModels.find((g) => g.spell.id === ref.spell.id) : null;
      if (gem) indices = [gem.gemIndex];
    }
    if (action.mode === 'prevent_spend') {
      const chance = action.chance != null ? clamp01(action.chance) : 1;
      if (chance >= 1) target.rules.custom.preventChargeSpend = 1;
      else {
        const prev = clamp01(target.rules.custom.preventChargeChance ?? 0);
        target.rules.custom.preventChargeChance = 1 - (1 - prev) * (1 - chance);
      }
      return;
    }
    const maxChargesFor = (idx: number): number => {
      const gem = target.gemModels.find((g) => g.gemIndex === idx);
      return Math.max(1, Math.round(gem?.maxCharges ?? gem?.spell?.charges ?? 15));
    };
    for (const idx of indices) {
      if (target.gemCharges[idx] == null) continue;
      const cur = target.gemCharges[idx]!;
      const mx = maxChargesFor(idx);
      let next = cur;
      if (action.mode === 'gain') {
        // >=100 is "recover 100% charges"; >10 is treated as a percent refill; otherwise flat charges.
        const add = amount >= 100 ? mx * (amount / 100) : amount > 10 ? mx * (amount / 100) : amount;
        next = Math.min(99, cur + add);
      } else if (action.mode === 'spend') {
        const cost = amount > 0 && amount < 1 ? Math.round(mx * amount) : amount;
        next = Math.max(0, cur - cost);
      } else if (action.mode === 'refill') {
        next = Math.max(cur, mx);
      } else if (action.mode === 'set') {
        const nextVal = amount > 0 && amount <= 1 ? Math.round(mx * amount) : amount;
        next = Math.max(0, Math.min(99, nextVal));
      }
      target.gemCharges[idx] = next;
      if (next < cur) this.emitEvent('after_charge_spent', { actor: owner, subject: target, target, amount: cur - next, outcome: 'spent' });
    }
  }

  private applyGrantTraitAction(owner: FighterState, action: GrantTraitAction, ctx: ExecCtx, target: FighterState | null): void {
    let recipient: FighterState | null;
    let sourceFighter: FighterState | null = null;
    if (action.source === 'target') { recipient = target ?? owner; sourceFighter = owner; }
    else if (action.source === 'self') { recipient = owner; sourceFighter = target ?? ctx.event?.subject ?? null; }
    else if (action.source === 'triggerSubject') { recipient = ctx.event?.subject ?? target ?? owner; sourceFighter = owner; }
    else if (action.source === 'ally') { recipient = this.aliveOnSide(owner.side).find((f) => f !== owner) ?? owner; }
    else if (action.source === 'enemy') { recipient = this.aliveOnSide(this.opposingSide(owner.side))[0] ?? null; }
    else if (action.source === 'random') {
      const pool = this.allFighterStates().filter((f) => f.alive);
      recipient = pool.length > 0 ? pool[hashSeed(`${owner.uid}|${this.turn}|${this.eventSeq}|trait`) % pool.length]! : owner;
    } else recipient = target ?? owner;
    if (!recipient || !recipient.alive) return;
    let trait: import('../types').Trait | undefined;
    if (action.traitId) trait = this.index.traitById.get(action.traitId);
    if (!trait && action.traitName) {
      trait = this.data.traits.find((t) => t.name.toLowerCase() === action.traitName!.toLowerCase());
      if (!trait) trait = this.data.traits.find((t) => t.id.endsWith(action.traitName!.toLowerCase().replace(/\s+/g, '-')));
    }
    if (!trait && action.copy && sourceFighter) {
      const srcTrait = sourceFighter.traitModels[0];
      if (srcTrait?.traitId) trait = this.index.traitById.get(srcTrait.traitId);
    }
    const cap = SIM_CONSTANTS.extraTraitLimitAtOnce + Math.floor(recipient.rules.extraTraitLimitBonus ?? 0);
    if (recipient.temporaryTraits.length >= cap) {
      this.noteLimit(`${recipient.name} reached the extra trait limit (${cap})`);
      return;
    }
    if (!trait) {
      if (action.traitName) {
        // Graceful fallback: grant a named stub model so tests/diagnostics can see the granted trait.
        const stub = {
          name: action.traitName, text: '', traitId: action.traitId, modeled: false, rules: [], doesNotStack: false, teamWide: false,
          startAlliesStatuses: [], startEnemyStatuses: [], periodicEnemyStatuses: [], attackAppliesStatuses: [],
        } as unknown as TraitModel;
        recipient.traitModels.push(stub);
        recipient.temporaryTraits.push({ name: action.traitName, traitId: action.traitId, model: stub });
        this.emitEvent('after_trait_gained', { actor: owner, subject: recipient, target: recipient, outcome: 'gained', sourceName: ctx.sourceName });
      }
      return;
    }
    const model = analyzeTrait(trait);
    if (recipient.traitModels.some((t) => t.traitId === trait!.id)) return;
    recipient.traitModels.push(model);
    recipient.temporaryTraits.push({ name: trait.name, traitId: trait.id, model });
    const compiled = compileModel(model, {
      sourceName: `Trait: ${trait.name}`, teamWide: model.teamWide, doesNotStack: model.doesNotStack, extraIRs: getModelIRs(trait),
    });
    mergeRuleModsInto(recipient.rules, compiled.rules);
    for (const b of compiled.runtimeBindings) recipient.runtimeBindings.push(b);
    for (const s of compiled.alwaysStatuses) recipient.alwaysStatuses.push(s);
    for (const s of compiled.statusImmunity) if (!recipient.statusImmunity.includes(s)) recipient.statusImmunity.push(s);
    for (const s of compiled.statusResistant) if (!recipient.statusResistant.includes(s)) recipient.statusResistant.push(s);
    for (const [k, v] of Object.entries(compiled.namedFlags)) if (v) recipient.namedFlags[k] = true;
    this.addLog(this.turn, recipient.name, `gains trait ${trait.name}`, { side: recipient.side === 'ally' ? 'enemy' : 'ally', note: ctx.sourceName });
    if (this.traceEvents) {
      this.traceEvent('other', owner, {
        target: recipient,
        action: `gains trait ${trait.name}`,
        source: ctx.sourceName,
        approx: ctx.approx,
      });
    }
    this.emitEvent('after_trait_gained', { actor: owner, subject: recipient, target: recipient, outcome: 'gained', sourceName: ctx.sourceName });
  }

  private applyGrantAbilityAction(owner: FighterState, action: GrantAbilityAction, ctx: ExecCtx, target: FighterState | null): void {
    const recipient = target ?? owner;
    if (!recipient.alive) return;
    if (action.ability === 'spell') {
      const ref = this.findSpellByRef(action.abilityId, action.abilityName);
      if (!ref) return;
      const gemIndex = recipient.gemModels.length;
      const grantedMax = action.chargesUnlimited ? 99 : Math.max(1, Math.round(action.charges ?? 1));
      const gem: GemRuntime = {
        gemIndex, spell: ref.spell, model: ref.model, tier: 1, props: [], propNames: [],
        maxCharges: grantedMax, ...(ref.ir?.length ? { ir: ref.ir } : {}),
      };
      recipient.gemModels.push(gem);
      recipient.gemCharges[gemIndex] = action.chargesUnlimited ? 99 : Math.max(0, action.charges ?? 1);
      recipient.ref?.spellGemNames?.push(ref.spell.name);
      this.addLog(this.turn, recipient.name, `gains spell ${ref.spell.name}`, { side: recipient.side === 'ally' ? 'enemy' : 'ally', note: ctx.sourceName });
      if (this.traceEvents) {
        this.traceEvent('other', owner, {
          target: recipient,
          action: `gains spell ${ref.spell.name}`,
          spellName: ref.spell.name,
          source: ctx.sourceName,
          approx: ctx.approx,
        });
      }
      this.emitEvent('after_effect_activates', { actor: owner, subject: recipient, target: recipient, outcome: 'granted', sourceName: ctx.sourceName });
      return;
    }
    if (action.ability === 'trait') {
      this.applyGrantTraitAction(owner, { type: 'grantTrait', traitId: action.abilityId, traitName: action.abilityName, source: 'target', copy: false }, ctx, recipient);
      return;
    }
    if (action.ability === 'minion') {
      this.applyMinionAction(owner, { type: 'summonMinion', minionId: action.abilityId, minionName: action.abilityName, owner: 'self', stacks: action.charges ?? 1 }, ctx, recipient);
      return;
    }
    recipient.rules.custom[`granted:${action.ability}:${action.abilityName ?? action.abilityId ?? 'x'}`] = action.charges ?? 1;
    recipient.rules.flags[`granted:${action.ability}`] = true;
    this.addLog(this.turn, recipient.name, `gains ${action.ability}${action.abilityName ? `: ${action.abilityName}` : ''}`, { side: recipient.side === 'ally' ? 'enemy' : 'ally', note: ctx.sourceName });
    if (this.traceEvents) {
      this.traceEvent('other', owner, {
        target: recipient,
        action: `gains ${action.ability}${action.abilityName ? `: ${action.abilityName}` : ''}`,
        source: ctx.sourceName,
        approx: ctx.approx,
      });
    }
    this.emitEvent('after_effect_activates', { actor: owner, subject: recipient, target: recipient, outcome: 'granted', sourceName: ctx.sourceName });
  }

  private applyCopyBuffAction(owner: FighterState, action: CopyBuffAction, ctx: ExecCtx, target: FighterState | null): void {
    const from = action.from ?? 'self';
    let source: FighterState | null = null;
    if (from === 'self') source = owner;
    else if (from === 'target') source = target;
    else if (from === 'triggerSubject') source = ctx.event?.subject ?? target;
    else if (from === 'ally') source = this.aliveOnSide(owner.side).find((f) => f !== owner) ?? owner;
    else if (from === 'enemy') source = this.aliveOnSide(this.opposingSide(owner.side))[0] ?? null;
    else if (from === 'randomAlly') source = this.aliveOnSide(owner.side)[0] ?? owner;
    else if (from === 'randomEnemy') source = this.aliveOnSide(this.opposingSide(owner.side))[0] ?? null;
    if (!source) return;
    const recipient = target ?? owner;
    if (!recipient.alive || recipient === source) return;
    const wanted = action.statuses?.map((s) => normalizeStatusId(s)).filter(Boolean) as StatusId[] | undefined;
    const kind = action.kind ?? 'buff';
    const matched: StatusId[] = [];
    for (const id of STATUS_IDS) {
      if (!source.statuses[id]) continue;
      if (wanted && wanted.length > 0 && !wanted.includes(id)) continue;
      if (kind === 'buff' && !STATUS_REGISTRY[id].beneficial) continue;
      if (kind === 'debuff' && !STATUS_REGISTRY[id].harmful) continue;
      matched.push(id);
    }
    const max = action.count != null ? Math.max(0, Math.round(action.count)) : matched.length;
    for (const id of matched.slice(0, max)) {
      const st = source.statuses[id]!;
      const info = { ...st };
      if (action.mode === 'steal') this.removeStatus(source, id, 'steal', { actor: owner });
      this.applyStatus(recipient, id, {
        potency: info.potency,
        turns: action.preserveDuration ? (Number.isFinite(info.turns) ? info.turns : 'permanent') : (Number.isFinite(info.turns) ? Math.max(1, info.turns) : 'permanent'),
        sourceName: ctx.sourceName, inflictor: owner, chance: 1, overwrite: true, approx: ctx.approx,
      });
    }
  }

  private moveFighterTimeline(target: FighterState, to: MoveTimelineAction['to'], opts: { position?: number; amount?: number; resetTurnLimits?: boolean; ignoresBossImmunity?: boolean; actor?: FighterState | null; approx?: boolean } = {}): void {
    if (!target.alive) return;
    const mover = opts.actor ?? target;
    const bottomImmune = target.isBoss && SIM_CONSTANTS.timelineBottomImmuneBoss && !opts.ignoresBossImmunity;
    if (to === 'bottom' && bottomImmune) {
      this.addLog(this.turn, target.name, 'ignores timeline movement', { side: target.side === 'ally' ? 'enemy' : 'ally', note: 'boss immunity' });
      if (this.traceEvents) {
        this.traceEvent('timeline', mover, {
          target,
          action: 'ignores timeline movement',
          source: target.isBoss ? 'boss immunity' : undefined,
          approx: opts.approx,
          note: 'boss immunity',
        });
      }
      return;
    }
    // Snared creatures remain pinned to the bottom.
    if (this.hasStatus(target, 'snared') && to === 'top') {
      this.addLog(this.turn, target.name, 'is Snared and stays at the bottom of the Timeline', { side: target.side === 'ally' ? 'enemy' : 'ally' });
      if (this.traceEvents) {
        this.traceEvent('timeline', mover, {
          target,
          action: 'stays at the bottom of the Timeline',
          source: 'Snared',
          approx: opts.approx,
          note: 'Snared',
        });
      }
      return;
    }
    const order = this.roundOrder.length > 0 ? this.roundOrder.filter((f) => f.alive || f === target) : [...this.allFighterStates()].filter((f) => f.alive);
    let idx = order.indexOf(target);
    if (idx < 0) { order.push(target); idx = order.length - 1; }
    let changed = false;
    if (to === 'top') {
      const wasTop = idx === 0;
      order.splice(idx, 1);
      if (SIM_CONSTANTS.timelineTopSendsTopToBottom && order.length > 0) {
        const oldTop = order[0]!;
        if (oldTop !== target) {
          order.shift();
          // Snared or boss? still sends current top to bottom.
          order.push(oldTop);
        }
      }
      order.unshift(target);
      if (!this.timelineTopPriority.includes(target.uid)) this.timelineTopPriority.unshift(target.uid);
      // Moving to the top does not itself reset turn limits; the immediate turn start resets all limits.
      changed = !wasTop || true;
    } else if (to === 'bottom') {
      order.splice(idx, 1);
      order.push(target);
      this.timelineBottomPriority = this.timelineBottomPriority.filter((id) => id !== target.uid);
      this.timelineBottomPriority.push(target.uid);
      this.timelineTopPriority = this.timelineTopPriority.filter((id) => id !== target.uid);
      changed = true;
    } else if (to === 'position' && opts.position != null) {
      const dest = Math.max(0, Math.min(order.length - 1, Math.round(opts.position) - 1));
      order.splice(idx, 1);
      order.splice(dest, 0, target);
      changed = true;
    } else if (to === 'above' || to === 'below') {
      const delta = (to === 'above' ? -1 : 1) * Math.max(1, Math.round(opts.amount ?? 1));
      const dest = Math.max(0, Math.min(order.length - 1, idx + delta));
      order.splice(idx, 1);
      order.splice(dest, 0, target);
      changed = true;
    } else if (to === 'up' || to === 'down') {
      const delta = (to === 'up' ? -1 : 1) * Math.max(1, Math.round(opts.amount ?? 1));
      const dest = Math.max(0, Math.min(order.length - 1, idx + delta));
      order.splice(idx, 1);
      order.splice(dest, 0, target);
      changed = true;
    }
    this.roundOrder = order;
    if (changed) {
      target.lastActionMoved = true;
      if (this.rngMode === 'expected') {
        // Timeline moves are deterministic; still count usage.
      }
      this.addLog(this.turn, target.name, `moves to ${to === 'position' ? `position ${opts.position}` : to} of the Timeline`, { side: target.side === 'ally' ? 'enemy' : 'ally' });
      if (this.traceEvents) {
        this.traceEvent('timeline', mover, {
          target,
          action: `moves to ${to === 'position' ? `position ${opts.position}` : to} of the Timeline`,
          source: opts.actor && opts.actor !== target ? opts.actor.name : undefined,
          approx: opts.approx,
        });
      }
      this.emitEvent('after_timeline_move', { actor: target, subject: target, target, outcome: to });
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Minion runtime behaviors                                                */
  /* ---------------------------------------------------------------------- */

  private triggerMinionAttackHooks(master: FighterState, target: FighterState, damage: number, dealt: number): void {
    if (!master.alive) return;
    for (const m of [...master.minions]) {
      const effectiveness = master.rules.minionEffectiveness ?? 1;
      if (m.key === 'dire-wolves' && target.alive) {
        const amt = Math.round(0.3 * master.stats.speed * m.stacks * effectiveness);
        if (amt > 0) this.applyDamage(target, amt, `Minion: ${m.name}`, 'other', { attacker: master, action: 'Dire Wolves damage', damageKind: 'indirect' });
        this.emitEvent('after_minion_act', { actor: master, subject: master, target, amount: amt, outcome: 'damaged' });
      } else if (m.key === 'animated-weapon' && target.alive) {
        const amt = Math.round((master.artifactStatSlotTotal || Math.max(master.stats.attack, master.stats.intelligence, master.stats.defense, master.stats.speed)) * m.stacks * effectiveness * 0.5);
        if (amt > 0) this.applyDamage(target, amt, `Minion: ${m.name}`, 'other', { attacker: master, action: 'Animated Weapon damage', damageKind: 'indirect' });
        this.emitEvent('after_minion_act', { actor: master, subject: master, target, amount: amt, outcome: 'damaged' });
      } else if (m.key === 'famine' && target.alive && dealt > 0) {
        const reduce = Math.round(dealt * 0.3 * m.stacks);
        if (reduce > 0) {
          const before = target.maxHp;
          target.maxHp = Math.max(1, target.maxHp - reduce);
          target.stats.health = target.maxHp;
          target.hp = Math.min(target.hp, target.maxHp);
          if (before !== target.maxHp) {
            this.addLog(this.turn, master.name, `Famine reduces ${target.name}'s maximum health`, { target: target.name, amount: reduce, side: target.side === 'ally' ? 'enemy' : 'ally' });
            if (this.traceEvents) {
              this.traceEvent('other', master, {
                target,
                action: `reduces ${target.name}'s maximum health`,
                amount: reduce,
                source: `Minion: ${m.name}`,
              });
            }
          }
        }
      } else if (m.key === 'asmodeus' && target.alive) {
        const others = this.aliveOnSide(target.side).filter((f) => f !== target);
        for (const o of others) {
          const amt = Math.round(damage * 0.5 * effectiveness);
          if (amt > 0) this.applyDamage(o, amt, `Minion: ${m.name}`, 'other', { attacker: master, action: 'Asmodeus splash', damageKind: 'indirect' });
        }
      }
    }
    // Amalgamation triggers after master deals damage with attack or spell.
    const amalg = master.minions.find((m) => m.key === 'amalgamation');
    if (amalg && this.rngMode !== 'expected') {
      const enemyPool = this.aliveOnSide(this.opposingSide(master.side));
      if (enemyPool.length > 0) {
        const chosen = enemyPool[hashSeed(`${master.uid}|${this.turn}|${this.eventSeq}|amalg`) % enemyPool.length]!;
        const totalStacks = master.minions.reduce((s, x) => s + x.stacks, 0);
        const amt = Math.round(this.statOf(master, 'highest') * 0.05 * totalStacks * amalg.stacks * (master.rules.minionEffectiveness ?? 1));
        if (amt > 0) this.applyDamage(chosen, amt, `Minion: ${amalg.name}`, 'other', { attacker: master, action: 'Amalgamation damage', damageKind: 'indirect' });
        this.emitEvent('after_minion_act', { actor: master, subject: master, target: chosen, amount: amt, outcome: 'damaged' });
      }
    } else if (amalg) {
      for (const chosen of this.aliveOnSide(this.opposingSide(master.side))) {
        const totalStacks = master.minions.reduce((s, x) => s + x.stacks, 0);
        const amt = Math.round(this.statOf(master, 'highest') * 0.05 * totalStacks * amalg.stacks * (master.rules.minionEffectiveness ?? 1) / Math.max(1, this.aliveOnSide(this.opposingSide(master.side)).length));
        if (amt > 0) this.applyDamage(chosen, amt, `Minion: ${amalg.name}`, 'other', { attacker: master, action: 'Amalgamation damage', damageKind: 'indirect' });
      }
    }
  }

  private applySpellMinionAftermath(master: FighterState, target: FighterState | null, dealtAny: boolean): void {
    if (!master.alive || !target) return;
    for (const m of [...master.minions]) {
      if (m.key === 'amalgamation' && dealtAny) {
        const enemyPool = this.aliveOnSide(this.opposingSide(master.side));
        if (enemyPool.length > 0) {
          const chosen = enemyPool[0]!;
          const totalStacks = master.minions.reduce((s, x) => s + x.stacks, 0);
          const amt = Math.round(this.statOf(master, 'highest') * 0.05 * totalStacks * m.stacks * (master.rules.minionEffectiveness ?? 1));
          if (amt > 0) this.applyDamage(chosen, amt, `Minion: ${m.name}`, 'other', { attacker: master, action: 'Amalgamation damage', damageKind: 'indirect' });
        }
      }
    }
  }

  private triggerMinionManualCastHooks(master: FighterState): void {
    if (!master.alive) return;
    for (const m of [...master.minions]) {
      if (m.key === 'animated-gem') {
        const gems = master.gemModels;
        if (gems.length > 0) {
          const gem = gems[hashSeed(`${master.uid}|${this.turn}|${this.eventSeq}|animatedgem`) % gems.length]!;
          this.castSpell(master, gem.model, { gem, automatic: true });
        }
        this.emitEvent('after_minion_act', { actor: master, subject: master, amount: 0, outcome: 'cast' });
      } else if (m.key === 'conquest') {
        for (const ally of this.aliveOnSide(master.side)) {
          this.applyRandomStatusAction(master, { type: 'applyRandomStatus', pool: 'buff', count: 1, turns: 'default' }, { actor: master, owner: master, sourceName: `Minion: ${m.name}`, weight: 1 }, ally);
        }
        this.emitEvent('after_minion_act', { actor: master, subject: master, amount: 0, outcome: 'buff' });
      }
    }
  }

  private triggerMinionStartTurnHooks(master: FighterState): void {
    if (!master.alive) return;
    for (const m of master.minions) {
      const eff = effFactor(master, m);
      if (m.key === 'death') {
        const enemies = this.aliveOnSide(this.opposingSide(master.side));
        if (enemies.length > 0) {
          const lowest = [...enemies].sort((a, b) => a.hp - b.hp)[0]!;
          const p = clamp01(1 - lowest.hp / Math.max(1, lowest.maxHp));
          const chance = this.procChance(master.side, p);
          if (chance > 0 && !lowest.isBoss) {
            this.addLog(this.turn, master.name, `Death attempts to slay ${lowest.name}`, { side: master.side, note: `${Math.round(p * 100)}%` });
            if (this.traceEvents) {
              this.traceEvent('other', master, {
                target: lowest,
                action: `Death attempts to slay ${lowest.name}`,
                source: `Minion: ${m.name}`,
                note: `${Math.round(p * 100)}%`,
              });
            }
            this.applyDamage(lowest, lowest.hp, `Minion: ${m.name}`, 'other', { attacker: master, action: 'Death execution', damageKind: 'indirect' });
            this.emitEvent('after_minion_act', { actor: master, subject: master, target: lowest, outcome: 'kill' });
          }
        }
      } else if (m.key === 'lucifer') {
        const pool = this.aliveOnSide(this.opposingSide(master.side));
        for (let i = 0; i < 3; i += 1) {
          const tgt = pool.length > 0 ? pool[(this.eventSeq + i) % pool.length]! : null;
          if (!tgt || !tgt.alive) continue;
          const amt = Math.round(this.attackDamage(master, tgt, { extraMult: 0.5 * eff }));
          if (amt > 0) {
            this.applyDamage(tgt, amt, `Minion: ${m.name}`, 'other', { attacker: master, action: 'Lucifer attack', damageKind: 'attack' });
            this.emitEvent('after_minion_act', { actor: master, subject: master, target: tgt, amount: amt, outcome: 'attack' });
          }
        }
      } else if (m.key === 'zombies') {
        const pool = this.aliveOnSide(this.opposingSide(master.side));
        for (let s = 0; s < m.stacks; s += 1) {
          const tgt = pool.length > 0 ? pool[(this.eventSeq + s) % pool.length]! : null;
          if (!tgt || !tgt.alive) continue;
          const amt = Math.round(master.stats.attack * 0.5 * eff);
          if (amt > 0) this.applyDamage(tgt, amt, `Minion: ${m.name}`, 'other', { attacker: master, action: 'Zombies damage', damageKind: 'indirect' });
        }
        this.emitEvent('after_minion_act', { actor: master, subject: master, outcome: 'damaged' });
      } else if (m.key === 'doppelganger') {
        // 25% chance for an extra turn; deterministic bounds resolve via procChance.
        if (this.rngMode !== 'expected' && this.procChance(master.side, 0.25) > 0) {
          master.extraTurns += 1;
          this.pendingExtraTurnActors.push(master);
          if (this.traceEvents) {
            this.traceEvent('extraTurn', master, {
              target: master,
              action: 'gains 1 extra turn',
              amount: 1,
              source: `Minion: ${m.name}`,
              note: 'Doppelganger',
            });
          }
          this.emitEvent('after_minion_act', { actor: master, subject: master, outcome: 'extra_turn' });
        } else if (this.rngMode === 'expected') {
          // Expected extra action weight is approximated as a fractional extra turn probability stored in custom.
          master.rules.custom.expectedExtraTurnChance = 0.25;
          if (this.traceEvents) {
            this.traceEvent('extraTurn', master, {
              target: master,
              action: 'expected extra turn chance',
              amount: 1,
              source: `Minion: ${m.name}`,
              approx: true,
              note: 'Doppelganger 25% expected chance (not executed)',
            });
          }
        }
      }
    }
  }

  private triggerMinionEndTurnHooks(master: FighterState): void {
    if (!master.alive) return;
    const enemies = this.aliveOnSide(this.opposingSide(master.side));
    for (const m of master.minions) {
      const eff = effFactor(master, m);
      if (m.key === 'microbots' && enemies.length > 0) {
        for (let s = 0; s < m.stacks; s += 1) {
          const tgt = enemies[(this.eventSeq + s) % enemies.length]!;
          if (!tgt.alive) continue;
          const amt = Math.round(master.stats.intelligence * 0.5 * eff);
          if (amt > 0) this.applyDamage(tgt, amt, `Minion: ${m.name}`, 'other', { attacker: master, action: 'Microbots damage', damageKind: 'indirect' });
        }
        this.emitEvent('after_minion_act', { actor: master, subject: master, outcome: 'damaged' });
      } else if (m.key === 'satanachia') {
        const last = this.battleSpellsCast.slice(-3);
        for (const cast of last) {
          if (!cast.caster.alive) continue;
          this.castSpell(master, cast.model, { automatic: true });
        }
        this.emitEvent('after_minion_act', { actor: master, subject: master, outcome: 'cast' });
      }
    }
  }

  private triggerMinionDefendProvokeHooks(master: FighterState): void {
    if (!master.alive) return;
    const enemies = this.aliveOnSide(this.opposingSide(master.side));
    for (const m of [...master.minions]) {
      const eff = effFactor(master, m);
      if (m.key === 'chaos-satyrs') {
        const stacks = m.stacks;
        const amount = Math.round(this.statOf(master, 'highest') * 0.15 * stacks * eff);
        this.removeMinionStacks(master, m.key, stacks, master);
        for (const e of enemies) {
          if (e.alive && amount > 0) this.applyDamage(e, amount, `Minion: ${m.name}`, 'other', { attacker: master, action: 'Chaos Satyrs damage', damageKind: 'indirect' });
        }
        this.emitEvent('after_minion_act', { actor: master, subject: master, outcome: 'damaged' });
      } else if (m.key === 'unstable-horror') {
        const amount = Math.round(this.statOf(master, 'highest') * 0.10 * m.stacks * eff);
        for (const e of enemies) {
          if (e.alive && amount > 0) this.applyDamage(e, amount, `Minion: ${m.name}`, 'other', { attacker: master, action: 'Unstable Horror damage', damageKind: 'indirect' });
        }
        this.emitEvent('after_minion_act', { actor: master, subject: master, outcome: 'damaged' });
      }
    }
  }

  private triggerMinionAfterDamagedHooks(master: FighterState, attacker: FighterState | null, damage: number, damageKind: DamageKind, depth = 0): void {
    if (!master.alive) return;
    for (const m of [...master.minions]) {
      const eff = effFactor(master, m);
      if (m.key === 'war' && attacker && attacker.alive && damage > 0) {
        const amt = Math.round(damage * 0.5 * m.stacks * eff);
        if (amt > 0) this.applyDamage(attacker, amt, `Minion: ${m.name}`, 'other', { attacker: master, action: 'War retaliation', damageKind: 'indirect', depth: depth + 1 });
        this.emitEvent('after_minion_act', { actor: master, subject: master, target: attacker, amount: amt, outcome: 'damaged' });
      } else if (m.key === 'spiderlings' && attacker && attacker.alive && damage > 0) {
        const stacks = m.stacks;
        const amt = Math.round(master.hp * 0.5 * stacks * eff);
        this.removeMinionStacks(master, m.key, stacks, master);
        if (amt > 0) this.applyDamage(attacker, amt, `Minion: ${m.name}`, 'other', { attacker: master, action: 'Spiderlings explode', damageKind: 'indirect', depth: depth + 1 });
        this.emitEvent('after_minion_act', { actor: master, subject: master, target: attacker, amount: amt, outcome: 'damaged' });
      } else if (m.key === 'writhelings' && (damageKind === 'attack' || damageKind === 'spell')) {
        for (let s = 0; s < m.stacks; s += 1) {
          const enemies = this.aliveOnSide(this.opposingSide(master.side));
          const tgt = enemies[hashSeed(`${master.uid}|${this.turn}|${this.eventSeq}|writh${s}`) % Math.max(1, enemies.length)];
          if (tgt) this.applyRandomStatusAction(master, { type: 'applyRandomStatus', pool: 'debuff', count: 1 }, { actor: master, owner: master, sourceName: `Minion: ${m.name}`, weight: 1 }, tgt);
        }
        this.emitEvent('after_minion_act', { actor: master, subject: master, outcome: 'debuff' });
      }
    }
  }

  private triggerMinionAfterMasterKill(master: FighterState): void {
    if (!master.alive) return;
    for (const m of [...master.minions]) {
      if (m.key === 'beelzebub') {
        const greater = MINION_DEFINITIONS.filter((d) => d.kind === 'greaterDemon');
        const chosen = greater[hashSeed(`${master.uid}|${this.turn}|${this.eventSeq}|beelzebub`) % greater.length]!;
        this.applyMinionAction(master, { type: 'addMinionStack', minionName: chosen.name, stacks: 1 }, { actor: master, owner: master, sourceName: `Minion: ${m.name}`, weight: 1 }, master);
      } else if (m.key === 'leviathan') {
        const lesser = MINION_DEFINITIONS.filter((d) => d.kind === 'lesserDemon');
        for (const d of lesser) this.applyMinionAction(master, { type: 'addMinionStack', minionName: d.name, stacks: 5 }, { actor: master, owner: master, sourceName: `Minion: ${m.name}`, weight: 1 }, master);
      }
      this.emitEvent('after_minion_act', { actor: master, subject: master, outcome: 'kill_trigger' });
    }
  }

  private setupInitialMinions(f: FighterState): void {
    for (const spec of f.initialMinions) {
      const def = resolveMinion(spec.name);
      if (!def) continue;
      const stacks = Math.max(1, Math.min(def.maxStacks, spec.stacks));
      const existing = f.minions.find((m) => m.id === def.id);
      if (existing) existing.stacks = Math.min(def.maxStacks, existing.stacks + stacks);
      else {
        const rt = createMinionRuntime(def.id, stacks);
        if (rt) f.minions.push(rt);
      }
      if (this.traceEvents) {
        this.traceEvent('summon', f, {
          target: f,
          action: `summons ${stacks} stack${stacks === 1 ? '' : 's'} of ${def.name}`,
          amount: stacks,
          source: 'Start of battle',
          note: 'initial minion',
        });
      }
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Extra abilities                                                         */
  /* ---------------------------------------------------------------------- */

  private artifactTriggerFor(f: FighterState, trigger: string): ArtifactTriggerRuntime | null {
    const tr = f.artifactTrigger;
    if (!tr) return null;
    if (tr.trigger.toLowerCase() !== trigger.toLowerCase()) return null;
    return tr;
  }

  private castSpell(caster: FighterState, model: SpellModel, opts: {
    chance?: number; gem?: GemRuntime | null; automatic?: boolean; ir?: EffectIR[]; manual?: boolean;
    ignoreSilence?: boolean; preferredTarget?: FighterState | null; approx?: boolean;
  } = {}): void {
    const chance = opts.chance ?? 1;
    if (chance <= 0 || !caster.alive) return;
    const sleepStrength = this.statusStrength(caster.statuses.sleeping);
    if (sleepStrength >= 1) return;
    const sil = caster.statuses.silenced;
    const silencedStrength = this.statusStrength(sil);
    if (silencedStrength >= 1 && !sil?.resistant && !opts.ignoreSilence) return;
    const silControl = sil?.resistant ? 1 : Math.max(0, 1 - silencedStrength);
    const frozenStrength = this.statusStrength(caster.statuses.frozen);
    if (frozenStrength >= 1) return;
    const controlFactor = silControl * Math.max(0, 1 - frozenStrength) * Math.max(0, 1 - sleepStrength);
    const proc = this.rngMode === 'expected' ? chance : this.procChance(caster.side, chance);
    const expectedChance = proc * controlFactor;
    if (expectedChance <= 0) return;
    if (!this.claimActionCounter(caster, 'casts')) return;
    const targets = this.orderedFoes(caster.side);
    if (targets.length === 0) return;
    const manual = opts.manual ?? !opts.automatic;
    const automatic = !manual;
    const opposingWord = caster.side === 'ally' ? 'enemies' : 'allies';
    const sourceLabel = automatic
      ? (caster.side === 'ally' ? `Artifact: ${model.name}` : `Spell: ${model.name}`)
      : `Spell: ${model.name}`;
    const arcane = this.hasStatus(caster, 'arcane');
    const gem = opts.gem ?? null;
    const spellApprox = this.traceEvents
      ? (opts.approx === true || model.tier === 'approx' || model.coverage?.tier === 'approx')
      : undefined;
    if (this.traceEvents) {
      this.traceEvent('cast', caster, {
        target: targets[0] ?? null,
        action: `casts ${model.name}`,
        spellName: model.name,
        source: sourceLabel,
        approx: spellApprox,
        note: gem ? `gem tier ${gem.tier}` : undefined,
      });
    }

    // Fire Imps: sacrifice stacks to boost this spell's potency (30% per stack).
    let fireImpMult = 1;
    for (const m of [...caster.minions]) {
      if (m.key === 'fire-imps' && m.stacks > 0) {
        fireImpMult *= 1 + 0.3 * m.stacks;
        this.removeMinionStacks(caster, m.key, m.stacks, caster);
      }
    }
    const preCastMult = this.collectTriggeredDamageRuleMult(
      caster,
      'after_cast',
      { actor: caster, owner: caster, sourceName: sourceLabel, spellModel: model, gem, weight: 1 },
      targets[0] ?? null,
      'spell',
    );
    const prevSpellMult = caster.bonusSpellDamageMult ?? 1;
    caster.bonusSpellDamageMult = prevSpellMult * fireImpMult * preCastMult;

    const modelIRs = getModelIRs(model);
    const modelHasModeled = modelIRs.some(irHasModeledClauses);
    const irs = opts.ir ?? (modelHasModeled ? modelIRs : (gem?.ir ?? []));
    const hasModeledIR = irs.some((ir) => ir.clauses?.some((c) => c.tier !== 'unmodeled'));
    if (hasModeledIR) {
      this.executeSpellIR(caster, model, irs, {
        gem, automatic, sourceLabel, chanceWeight: expectedChance, targets, preferredTarget: opts.preferredTarget ?? null,
      });
    } else {
      const singleTargetSpell = model.damage ? model.damage.targets === 'single' : !/^enemies|all enemies/i.test(model.text);
      const harmfulSpell = !!model.damage || model.applies.some((s) => getStatusDefinition(s)?.harmful === true);
      let branches: { target: FighterState; weight: number; control?: SimTraceControl }[] = targets[0] ? [{ target: targets[0], weight: 1 }] : [];
      if (singleTargetSpell && harmfulSpell && targets[0]) {
        const cctx: ExecCtx = { actor: caster, owner: caster, sourceName: sourceLabel, weight: 1, primaryTarget: targets[0] };
        const synthetic: EffectAction = { type: 'dealDamage', damageKind: 'spell', amount: { scaling: 'flat', value: 1 } };
        const controlled = this.applyTargetingControl(caster, synthetic, { kind: 'spellTarget' }, [{ target: targets[0], weight: 1 }], cctx);
        if (controlled.length > 0) branches = controlled;
      }
      for (const br of branches) {
        if (br.weight <= 0) continue;
        const ordered = br.target === targets[0] ? targets : [br.target, ...targets.filter((t) => t !== br.target)];
        this.executeLegacySpell(caster, model, {
          gem, automatic, sourceLabel, expectedChance, targets: ordered, opposingWord, manual, weight: br.weight, approx: spellApprox,
          ...(br.control ? { control: br.control, controlNote: this.controlNoteFor(br.control) } : {}),
        });
      }
    }
    caster.bonusSpellDamageMult = prevSpellMult;
    if (arcane) {
      // Arcane protects this cast and all additional casts from charge consumption until the
      // cast (including after-cast triggers) finishes.
      caster.rules.custom.arcaneChainFree = (caster.rules.custom.arcaneChainFree ?? 0) + 1;
      this.consumeArcaneForCast(caster, gem);
    }
    this.battleSpellsCast.push({ caster, model, gem });
    if (manual) this.triggerMinionManualCastHooks(caster);
    if (manual) {
      // Inoculant-like: after this creature casts, boost opposing-side Burning potency.
      const castBoost = this.maxTraitOnFighter(caster, (m) => m.burningPotencyOnCastPct);
      if (castBoost > 0) {
        for (const e of this.aliveOnSide(this.opposingSide(caster.side))) {
          const st = e.statuses.burning;
          if (st) this.multiplyBurningPotency(st, 1 + castBoost);
        }
      }
    }
    const primary = targets[0] ?? null;
    try {
      this.emitEvent('after_cast', { actor: caster, subject: caster, target: primary, spellModel: model, gem, weight: expectedChance, outcome: 'cast' });
      this.emitEvent('after_spell_cast', { actor: caster, subject: caster, target: primary, spellModel: model, gem, weight: expectedChance, outcome: 'cast' });
      if (manual) this.emitEvent('after_manual_cast', { actor: caster, subject: caster, target: primary, spellModel: model, gem, weight: expectedChance, outcome: 'cast' });
      this.emitEvent('after_effect_activates', { actor: caster, subject: caster, target: primary, spellModel: model, gem, weight: expectedChance, outcome: 'cast' });
    } finally {
      if (arcane) caster.rules.custom.arcaneChainFree = Math.max(0, (caster.rules.custom.arcaneChainFree ?? 1) - 1);
    }
  }

  private addGemCharge(caster: FighterState, gem: GemRuntime, amount: number): void {
    const idx = gem.gemIndex;
    const cur = caster.gemCharges[idx];
    if (cur == null || !(amount > 0)) return;
    const max = Math.max(1, gem.maxCharges ?? gem.spell?.charges ?? 15);
    caster.gemCharges[idx] = Math.min(max, cur + amount);
  }

  /** Consume Arcane (or keep it via Escamotage/Grimoire), grant Grimoire T1 charge chance, then remove. */
  private consumeArcaneForCast(caster: FighterState, gem: GemRuntime | null): void {
    if (!this.hasStatus(caster, 'arcane')) return;
    const chargeChance = clamp01(this.customScopedSum(caster, 'lc:arcane-charge-chance', caster));
    if (gem && chargeChance > 0 && caster.gemCharges[gem.gemIndex] != null) {
      if (this.rngMode === 'expected') this.addGemCharge(caster, gem, chargeChance);
      else if (this.procChance(caster.side, chargeChance) >= 1) this.addGemCharge(caster, gem, 1);
    }
    const persist = this.statusPersistChance(caster, 'arcane', caster);
    if (this.rollStatusPersist(caster.side, persist)) {
      this.addLog(this.turn, caster.name, 'maintains Arcane', { side: caster.side, note: 'Arcane persisted' });
      return;
    }
    this.removeStatus(caster, 'arcane', 'consume', { actor: caster, silent: true });
  }

  private executeSpellIR(caster: FighterState, model: SpellModel, irs: EffectIR[], opts: {
    gem: GemRuntime | null; automatic: boolean; sourceLabel: string; chanceWeight: number;
    targets: FighterState[]; preferredTarget: FighterState | null;
  }): void {
    const primaryBase = opts.preferredTarget && opts.preferredTarget.alive ? opts.preferredTarget : opts.targets[0];
    if (!primaryBase) return;
    const excludedTriggers = new Set<string>([
      'after_attack', 'after_attacked', 'after_defend', 'after_provoke', 'after_heal', 'after_healed',
      'after_death', 'after_kill', 'after_resurrect', 'after_summon', 'turn_start', 'turn_end',
      'after_status_applied', 'after_status_tick', 'after_status_expired', 'after_status_removed',
      'after_stat_gain', 'after_stat_loss', 'after_minion_act', 'after_extra_turn', 'after_timeline_move',
      'after_dodged', 'after_enemy_dodge', 'after_critical', 'after_crit_received', 'after_charge_spent',
      'battle_start', 'wave_start', 'after_start_of_battle_effects', 'after_ally_death', 'after_ally_healed',
    ]);
    let isAoe = false;
    let harmful = false;
    let forceCrit = false;
    for (const ir of irs) {
      for (const clause of ir.clauses ?? []) {
        if (clause.tier === 'unmodeled') continue;
        if (this.isAoeTargetSelector(clause.target)) isAoe = true;
        if (clause.actions.some((a) => this.actionIsHarmful(a))) harmful = true;
        if (clause.actions.some((a) =>
          (a.type === 'modifyCrit' && a.stat === 'chance' && a.mode === 'set' && (a.value ?? 0) >= 1)
          || (a.type === 'modifyRule' && a.rule === 'critChance' && a.mode === 'set' && (a.value ?? 0) >= 1))) {
          forceCrit = true;
        }
      }
    }
    let branches: { target: FighterState; weight: number; control?: SimTraceControl }[] = [{ target: primaryBase, weight: opts.chanceWeight }];
    if (!isAoe && harmful) {
      const ctxForControl: ExecCtx = {
        actor: caster, owner: caster, sourceName: opts.sourceLabel, weight: opts.chanceWeight,
        spellModel: model, gem: opts.gem, primaryTarget: primaryBase,
      };
      const synthetic: EffectAction = { type: 'dealDamage', damageKind: 'spell', amount: { scaling: 'flat', value: 1 } };
      branches = this.applyTargetingControl(caster, synthetic, { kind: 'spellTarget' }, [{ target: primaryBase, weight: opts.chanceWeight }], ctxForControl);
      if (branches.length === 0) branches = [{ target: primaryBase, weight: opts.chanceWeight }];
    }
    const seenClauseSignatures = new Set<string>();
    for (const ir of irs) {
      for (const clause of ir.clauses ?? []) {
        if (clause.tier === 'unmodeled') continue;
        if (!clause.actions || clause.actions.every((a) => a.type === 'doNothing')) continue;
        const trig = cachedTriggerId(clause.trigger) ?? clause.trigger;
        if (trig === 'after_manual_cast' && opts.automatic) continue;
        if (excludedTriggers.has(trig)) continue;
        const sig = JSON.stringify([trig, clause.target, clause.actions]);
        if (seenClauseSignatures.has(sig)) continue;
        seenClauseSignatures.add(sig);
        const singleTargetClause = clause.target.kind === 'spellTarget' || clause.target.kind === 'primaryTarget'
          || clause.actions.some((a) => a.type === 'dealDamage' && a.damageKind === 'spell'
            && (a.targetOverride?.kind === 'spellTarget' || a.targetOverride?.kind === 'primaryTarget'));
        const runClauseBranch = (target: FighterState, weight: number, control?: SimTraceControl): void => {
          const event: TriggerEvent = {
            trigger: trig, actor: caster, subject: caster, target, spellModel: model, gem: opts.gem,
            weight, sequence: ++this.eventSeq,
          };
          this.executeIRClauseDirect(caster, ir, clause, event, opts.sourceLabel, {
            weight, automatic: opts.automatic, gem: opts.gem, spellModel: model, sourceIR: ir,
            forceCrit,
            ...(control ? { control, controlNote: this.controlNoteFor(control) } : {}),
          });
          this.emitEvent('after_targeted_by_cast', { actor: caster, subject: target, target: caster, spellModel: model, weight });
        };
        for (const br of branches) {
          if (br.weight <= 0) continue;
          runClauseBranch(br.target, br.weight, br.control);
          // "Casts on Extra Target" gem property: single-target spells also hit one extra enemy.
          if (!isAoe && singleTargetClause && opts.gem?.props.some((p) => p.extraTarget)) {
            const extra = opts.targets.find((t) => t.alive && t !== br.target) ?? null;
            if (extra) runClauseBranch(extra, br.weight);
          }
        }
      }
    }
  }

  private executeLegacySpell(caster: FighterState, model: SpellModel, opts: {
    gem: GemRuntime | null; automatic: boolean; sourceLabel: string; expectedChance: number;
    targets: FighterState[]; opposingWord: string; manual: boolean; weight?: number; approx?: boolean;
    control?: SimTraceControl; controlNote?: string;
  }): void {
    const { gem, sourceLabel, expectedChance, targets, opposingWord } = opts;
    const spellApprox = opts.approx === true;
    const branchWeight = opts.weight ?? 1;
    const effectiveChance = expectedChance * branchWeight;
    const gemDamagePct = this.gemPropDamagePct(gem);
    const gemPen = this.gemPropPenPct(gem);
    const gemPropertyMult = this.gemPotencyPropertyMult(caster, gem);
    const hasExtraTarget = gem ? gem.props.some((p) => p.extraTarget) : false;
    const burningSpell = !!model.pyromancerBurningSpell;
    let burningSpellDamagePct = 0;
    if (model.applies.includes('burning')) burningSpellDamagePct = this.maxTraitOnFighter(caster, (m) => m.spellBurningDealtPct);
    let lastDamagedTarget: FighterState | null = null;
    let anySpellDamage = false;
    const chanceScaledBase = this.rngMode === 'expected' ? effectiveChance : 1;

    const hitTarget = (target: FighterState, tierOverride?: SpellTier, opts2: { aoe?: boolean; mult?: number; label?: string } = {}) => {
      if (!model.damage) return 0;
      if (!target.alive) return 0;
      const tier = tierOverride ?? model.damage.tier;
      const baseDmg = this.spellDamage(caster, target, model.klass, tier, {
        extraPotencyPct: 0,
        extraDamagePct: 0,
        ignoreDefenseExtra: gemPen,
        aoe: opts2.aoe,
        burningSpell,
        gemDamagePct,
        gemPotencyMult: gemPropertyMult * (gem?.rules?.spellPotencyMult ?? 1),
        burningSpellDamagePct,
      });
      const weightedBase = baseDmg * chanceScaledBase * (opts2.mult ?? 1);
      const res = this.resolveDamageHit({
        attacker: caster, target, baseDamage: Math.round(weightedBase), kind: 'spell',
        canDodge: target.rules.spellDodgeRatio > 0,
        canCrit: SIM_CONSTANTS.critAppliesToSpells,
        sourceName: sourceLabel,
        actionName: opts2.aoe ? `casts at all ${opposingWord}` : `casts ${model.name} at`,
        contributionKind: 'spell',
        weight: 1,
        spellName: model.name,
        approx: spellApprox,
        ...(opts.control ? { note: opts.controlNote, control: opts.control } : {}),
      });
      if (res.dealt > 0 || res.blocked === false) {
        // Track barrier/dodge-inclusive spell damage for Cursed (damage-to-barrier still counts).
        if (!res.dodged && !res.blocked) { anySpellDamage = true; lastDamagedTarget = target; }
      }
      return res.dealt;
    };

    const applyModelStatuses = (target: FighterState, _isPrimary: boolean) => {
      for (const status of model.applies) {
        if (!target.alive) break;
        if (status === 'burning') {
          this.applyBurningFrom(caster, target, sourceLabel, { chance: effectiveChance, approx: spellApprox, gemRules: gem?.rules ?? null });
        } else if (status === 'poisoned') {
          this.applyStatus(target, 'poisoned', { potency: SIM_CONSTANTS.dotPotencyPct * caster.stats.attack, sourceName: sourceLabel, inflictor: caster, chance: effectiveChance, approx: spellApprox, gemRules: gem?.rules ?? null });
        } else if (status === 'bleeding') {
          this.applyStatus(target, 'bleeding', { potency: 0, sourceName: sourceLabel, inflictor: caster, chance: effectiveChance, approx: spellApprox, gemRules: gem?.rules ?? null });
        } else {
          this.applyStatus(target, status, { potency: 1, sourceName: sourceLabel, inflictor: caster, chance: effectiveChance, approx: spellApprox, gemRules: gem?.rules ?? null });
        }
      }
    };

    if (model.razeTurns) {
      for (const e of targets) {
        const st = e.statuses.burning;
        if (!st) continue;
        const tick = this.burningTickRaw(e, st);
        const dmg = Math.round(tick * model.razeTurns * expectedChance);
        if (dmg > 0) this.applyDamage(e, dmg, sourceLabel, 'spell', { attacker: caster, action: 'Raze', approx: spellApprox });
      }
    }

    if (model.damage) {
      if (model.damage.targets === 'all') {
        for (const e of targets) {
          if (!e.alive) continue;
          hitTarget(e, undefined, { aoe: true });
          applyModelStatuses(e, false);
        }
      } else if (model.damage.targets === 'chain') {
        const primary = targets[0];
        if (primary) {
          const tier = model.damage.tier;
          hitTarget(primary, tier);
          applyModelStatuses(primary, true);
          let mult = 1;
          const casterUnfavored = (caster.side === 'ally' && this.rngMode === 'worst')
            || (caster.side === 'enemy' && this.rngMode === 'best');
          for (let i = 1; i < targets.length; i += 1) {
            mult *= 0.85;
            if (casterUnfavored) break;
            if (targets[i]!.alive) hitTarget(targets[i]!, tier, { mult });
          }
        }
      } else {
        const primary = targets[0];
        if (primary) {
          let tier = model.damage.tier;
          if (model.conditional === 'massive-if-burning' || model.conditional === 'small-or-massive') {
            if (primary.statuses.burning) tier = SPELL_TIERS.find((t) => t.key === 'massive')!;
          }
          const beforeHp = primary.hp;
          hitTarget(primary, tier);
          if (primary.alive || beforeHp > 0) applyModelStatuses(primary, true);
          if (hasExtraTarget && targets.length > 1) {
            const extra = targets[1]!;
            if (extra.alive) {
              const tier2 = model.conditional && extra.statuses.burning ? SPELL_TIERS.find((t) => t.key === 'massive')! : tier;
              hitTarget(extra, tier2, { label: 'extra target' });
              applyModelStatuses(extra, false);
            }
          }
          if (model.conflagrationPct) {
            const st = primary.statuses.burning;
            if (st) {
              const remaining = this.burningTickRaw(primary, st) * (Number.isFinite(st.turns) ? st.turns : this.options.horizon);
              const share = Math.round(remaining * model.conflagrationPct * expectedChance);
              for (const e of targets) {
                if (e === primary) continue;
                if (e.alive && share > 0) this.applyDamage(e, share, sourceLabel, 'spell', { attacker: caster, action: 'Conflagration', approx: spellApprox });
              }
            }
          }
        }
      }
    } else if (model.applies.length) {
      const allTarget = /^enemies|all enemies/i.test(model.text);
      const spellTargets = allTarget ? targets : targets.slice(0, 1);
      for (const e of spellTargets) if (e && e.alive) applyModelStatuses(e, true);
    }

    if (model.extendBurning != null || model.boostBurningPotency != null) {
      for (const e of targets) {
        const st = e.statuses.burning;
        if (st) {
          if (model.extendBurning != null && Number.isFinite(st.turns)) st.turns += model.extendBurning;
          if (model.boostBurningPotency != null) this.multiplyBurningPotency(st, 1 + model.boostBurningPotency);
        }
      }
      if (model.extendOthers) {
        for (const e of targets) {
          const st = e.statuses[model.extendOthers.status];
          if (st) {
            if (Number.isFinite(st.turns)) st.turns += model.extendOthers.turns;
            this.multiplyBurningPotency(st, 1 + model.extendOthers.potency);
          }
        }
      }
      this.addLog(this.turn, caster.name, `casts ${model.name}`, { side: caster.side, note: 'extends / empowers Burning' });
    }
    if (anySpellDamage) this.applyCursedIfNeeded(caster, lastDamagedTarget, 'spell', true);
    this.applySpellMinionAftermath(caster, lastDamagedTarget, anySpellDamage);
  }

  /* ---------------------------------------------------------------------- */
  /* Actions                                                                 */
  /* ---------------------------------------------------------------------- */

  private triggerAttackAftermath(attacker: FighterState, target: FighterState): void {
    const opposingSide = this.opposingSide(attacker.side);
    if (target.side === opposingSide) {
      const alreadyBurning = !!target.statuses.burning;
      const opposingTargets = this.aliveOnSide(opposingSide);
      for (const trait of attacker.traitModels) {
        if (trait.ashesToAshes) {
          const potencyBase = () => this.burningPotencyOnApply(attacker, target);
          if (alreadyBurning) {
            for (const e of opposingTargets) {
              this.applyStatus(e, 'burning', { potency: potencyBase(), sourceName: 'Trait: Ashes to Ashes', inflictor: attacker });
            }
            this.addLog(this.turn, attacker.name, `Ashes to Ashes spreads Burning to all ${attacker.side === 'ally' ? 'enemies' : 'allies'}`, { side: attacker.side });
          } else if (target.alive) {
            this.applyStatus(target, 'burning', { potency: potencyBase(), sourceName: 'Trait: Ashes to Ashes', inflictor: attacker });
          }
          continue; // generic attack status for Burning is superseded by the special rule
        }
        if (trait.pyre || trait.attackAppliesStatuses.length) {
          // generic statuses (including pyre's burning) are applied once per trait below
          const statuses = new Set<SimStatus>();
          if (trait.pyre) statuses.add('burning');
          for (const s of trait.attackAppliesStatuses) statuses.add(s);
          for (const s of statuses) {
            if (!target.alive) break;
            this.applyAttackStatuses(attacker, target, trait, s);
          }
        }
        if (trait.smolder && target.statuses.burning && target.alive) {
          const st = target.statuses.burning;
          const tick = this.burningTickRaw(target, st);
          const dmg = Math.round(tick * 4);
          if (dmg > 0) this.applyDamage(target, dmg, 'Trait: Smolder', 'trait', { attacker, action: 'Smolder (4 turns of Burning)' });
        }
        if (trait.burningPotencyOnAttackPct) {
          const st = target.statuses.burning;
          if (st) this.multiplyBurningPotency(st, 1 + trait.burningPotencyOnAttackPct);
          const ps = target.statuses.poisoned;
          if (ps) this.multiplyBurningPotency(ps, 1 + trait.burningPotencyOnAttackPct);
        }
      }
      // Generic attack statuses from artifact or other non-trait sources.
      for (const s of attacker.attackAppliesStatuses) {
        const coveredByTrait = attacker.traitModels.some((t) => t.pyre && s === 'burning') || (s === 'burning' && attacker.traitModels.some((t) => t.ashesToAshes));
        if (!coveredByTrait && target.alive) this.applyAttackStatuses(attacker, target, null, s);
      }
    }
    // Burn Out perk: allies with Burning deal additional damage equal to pct of their Burning potency on their attacks.
    if (attacker.side === 'ally') {
      const ownBurn = attacker.statuses.burning;
      const burnOut = this.maxPerkFlag((m) => m.burnOutPct ?? 0);
      if (ownBurn && burnOut > 0 && target.alive) {
        const dmg = Math.round(ownBurn.potency * burnOut);
        if (dmg > 0) this.applyDamage(target, dmg, 'Perk: Burn Out', 'other', { attacker, action: 'Burn Out additional damage' });
      }
    }
  }

  private doAttack(attacker: FighterState, target: FighterState, weight = 1): void {
    if (!attacker.alive) return;
    const scorned = attacker.statuses.scorned;
    if (scorned && !scorned.resistant && this.statusStrength(scorned) >= 1) {
      this.addLog(this.turn, attacker.name, 'cannot attack while Scorned', { side: attacker.side });
      if (this.traceEvents) {
        this.traceEvent('other', attacker, {
          action: 'cannot attack while Scorned',
          source: 'Scorned',
        });
      }
      return;
    }
    const attackCapOnce = this.customScopedSum(attacker, 'lc:cap-attacks-once') > 0;
    const baseAttacks = attackCapOnce ? 1 : Math.max(1, Math.min(15, 1 + attacker.extraAttacks + Math.round(attacker.rules.extraAttacks ?? 0)));
    const extraAttackChance = attackCapOnce ? 0 : this.extraAttackChanceFor(attacker);
    const extraAttackWeight = extraAttackChance > 0
      ? (this.rngMode === 'expected' ? extraAttackChance : this.procChance(attacker.side, extraAttackChance))
      : 0;
    const attacks = Math.min(16, baseAttacks + (extraAttackWeight > 0 ? 1 : 0));
    const actionWeight = this.rngMode === 'expected' ? clamp01(weight) : 1;
    // Pre-attack minion modifiers (Brim Fiends sacrifice / Asmodeus always crit + cannot be dodged).
    let preMult = 1;
    let asmodeus = false;
    for (const m of [...attacker.minions]) {
      if (m.key === 'brim-fiends' && m.stacks > 0) {
        const stacks = m.stacks;
        preMult *= 1 + 0.5 * stacks;
        this.removeMinionStacks(attacker, m.key, stacks, attacker);
        this.addLog(this.turn, attacker.name, `sacrifices ${stacks} Brim Fiends`, { note: `+${stacks * 50}% attack damage`, side: attacker.side });
      }
      if (m.key === 'asmodeus') asmodeus = true;
    }
    const prevAlways = attacker.rules.flags.alwaysCrit;
    const prevNoDodge = attacker.rules.flags.cannotBeDodged;
    if (asmodeus) { attacker.rules.flags.alwaysCrit = true; attacker.rules.flags.cannotBeDodged = true; }
    // Confusion / Blind / Provoke / Redirect targeting for the attack.
    const controlCtx: ExecCtx = { actor: attacker, owner: attacker, sourceName: 'Attack', weight: 1 };
    const branches = this.applyTargetingControl(attacker, { type: 'attack' }, { kind: 'primaryTarget' }, [{ target, weight: 1 }], controlCtx);
    const opponentHasOulala = attacker.side === 'enemy' && this.aliveOnSide('ally').some((f) => f.namedFlags.oulala || f.traitModels.some((t) => /oulala/i.test(t.name)));
    let anyDamageDealt = false;
    let cursedTarget: FighterState | null = null;
    try {
      for (const br of branches) {
        if (br.weight <= 0) continue;
        let branchTarget = br.target;
        if (!branchTarget.alive) continue;
        for (let a = 0; a < attacks; a += 1) {
          const hitWeight = br.weight * actionWeight * (a >= baseAttacks ? extraAttackWeight : 1);
          if (!branchTarget.alive) {
            if (br.target.side === attacker.side) break;
            const next = this.primaryTargetForSide(attacker, { ...controlCtx, primaryTarget: null });
            if (!next) break;
            branchTarget = next;
          }
          if (!this.claimActionCounter(attacker, 'attacks')) break;
          if (this.checkActionNegation(attacker, branchTarget, 'attack', 'attack')) {
            this.emitEvent('after_attacked', { actor: attacker, subject: branchTarget, target: attacker, outcome: 'negated', weight: hitWeight });
            break;
          }
          const preAttackMult = this.collectTriggeredDamageRuleMult(attacker, 'after_attack', controlCtx, branchTarget, 'attack');
          let base = this.attackDamage(attacker, branchTarget, { extraMult: preMult * preAttackMult });
          // Oulala: confused enemies deal 150% more damage to each other with attacks.
          if ((controlCtx.confusedRedirect || this.rngMode === 'expected')
            && attacker.side === branchTarget.side && attacker.side === 'enemy' && opponentHasOulala && this.hasStatus(attacker, 'confused')) {
            base = Math.round(base * 2.5);
          }
          const res = this.resolveDamageHit({
            attacker, target: branchTarget, baseDamage: base, kind: 'attack', canDodge: true, canCrit: true,
            sourceName: 'Attack', actionName: attacks > 1 ? `attacks (${a + 1}/${attacks})` : 'attacks',
            contributionKind: 'attack', weight: hitWeight, ignoreShelled: true, attackAction: true,
            ctx: { ...controlCtx, confusedRedirect: controlCtx.confusedRedirect },
            ...(br.control ? { note: this.controlNoteFor(br.control), control: br.control } : {}),
          });
          this.emitEvent('after_attacked', {
            actor: attacker, subject: branchTarget, target: attacker,
            outcome: res.dodged ? 'dodge' : res.blocked ? 'blocked' : 'hit', weight: hitWeight,
          });
          if (res.attempted && !res.dodged && !res.blocked) {
            anyDamageDealt = true;
            cursedTarget = branchTarget;
          }
          if (res.dealt > 0) {
            // On-attack triggers require actual health damage (wiki On-Attack Triggers).
            this.triggerAttackAftermath(attacker, branchTarget);
            this.triggerMinionAttackHooks(attacker, branchTarget, res.finalDamage, res.dealt);
            // Sword artifact: 25% chance to cast after attacking (enemies have no artifacts).
            const sword = this.artifactTriggerFor(attacker, 'Attack');
            if (sword) {
              const p = this.procChance(attacker.side, sword.proc);
              if (p > 0) this.castSpell(attacker, sword.model, { chance: p, automatic: true, ir: sword.ir, manual: false });
            }
          }
        }
      }
    } finally {
      attacker.rules.flags.alwaysCrit = prevAlways;
      attacker.rules.flags.cannotBeDodged = prevNoDodge;
    }
    this.applyCursedIfNeeded(attacker, cursedTarget, 'attack', anyDamageDealt);
  }

  private doCast(attacker: FighterState, gem: GemRuntime, weight = 1): void {
    const model = gem.model;
    const hasIR = modelHasModeledIR(model) || (gem.ir ?? []).some(irHasModeledClauses);
    if (!model.modeled && !hasIR) return;
    const arcane = this.hasStatus(attacker, 'arcane');
    const freeChargeFlag = (attacker.rules.custom.freeSpellCharges ?? 0) > 0;
    const kindle = attacker.side === 'ally' && model.pyromancerBurningSpell && this.maxPerkFlag((m) => m.kindleTheFlame ? 1 : 0) > 0;
    const free = arcane || freeChargeFlag || kindle;
    const execWeight = this.rngMode === 'expected' ? clamp01(weight) : 1;
    if (freeChargeFlag) delete attacker.rules.custom.freeSpellCharges;
    if (!free && attacker.gemCharges[gem.gemIndex] != null) {
      const cur = attacker.gemCharges[gem.gemIndex]!;
      if (cur <= 1e-9) return;
      let chargeCost = 1;
      if ((attacker.rules.custom.preventChargeSpend ?? 0) >= 1) chargeCost = 0;
      else {
        const preventChance = clamp01(attacker.rules.custom.preventChargeChance ?? 0);
        if (preventChance > 0) {
          const prevented = this.rngMode === 'expected' ? preventChance : this.procChance(attacker.side, preventChance);
          chargeCost = 1 - prevented;
        }
      }
      chargeCost *= execWeight;
      if (chargeCost > 0) {
        attacker.gemCharges[gem.gemIndex] = Math.max(0, cur - chargeCost);
        this.emitEvent('after_charge_spent', { actor: attacker, subject: attacker, target: attacker, amount: chargeCost, outcome: 'spent' });
      }
    }
    this.addLog(this.turn, attacker.name, `casts ${model.name}`, { side: attacker.side, note: `gem tier ${gem.tier}` });
    this.castSpell(attacker, model, { chance: this.rngMode === 'expected' ? execWeight : 1, gem, automatic: false, ir: gem.ir, manual: true });
    // Extra cast chance ("50% chance to cast 1 additional time") — expected-mode fractional cast.
    if (attacker.alive) {
      const extraCastChance = this.extraCastChanceFor(attacker);
      if (extraCastChance > 0) {
        const exW = this.rngMode === 'expected' ? extraCastChance : this.procChance(attacker.side, extraCastChance);
        if (exW > 0 && attacker.alive) {
          const extraFree = free || this.hasStatus(attacker, 'arcane') || (attacker.rules.custom.freeSpellCharges ?? 0) > 0;
          const cur = attacker.gemCharges[gem.gemIndex];
          if (extraFree || cur == null || cur > 1e-9) {
            if (!extraFree && cur != null) {
              attacker.gemCharges[gem.gemIndex] = Math.max(0, cur - (this.rngMode === 'expected' ? exW : 1));
            }
            this.castSpell(attacker, model, {
              chance: this.rngMode === 'expected' ? exW : 1, gem, automatic: true, ir: gem.ir, manual: false,
            });
          }
        }
      }
    }
    // Staff: after bearer casts, chance to cast the artifact spell.
    const staff = this.artifactTriggerFor(attacker, 'Cast');
    if (staff) {
      const p = this.procChance(attacker.side, staff.proc);
      if (p > 0) this.castSpell(attacker, staff.model, { chance: p, automatic: true, ir: staff.ir, manual: false });
    }
  }

  private doDefendOrProvoke(attacker: FighterState, kind: 'defend' | 'provoke'): void {
    if (!attacker.alive) return;
    if (!this.claimActionCounter(attacker, 'actions')) return;
    if (kind === 'defend') {
      attacker.defending = true;
      this.addLog(this.turn, attacker.name, 'defends', { side: attacker.side });
    } else {
      attacker.provoking = true;
      this.addLog(this.turn, attacker.name, 'provokes', { side: attacker.side });
    }
    if (this.traceEvents) {
      this.traceEvent('other', attacker, {
        target: attacker,
        action: kind === 'defend' ? 'defends' : 'provokes',
        note: kind,
      });
    }
    // Stoke: after this creature Defends or Provokes, opposing side Burning potency +65% (capped).
    if (attacker.traitModels.some((m) => m.stoke)) {
      let boosted = 0;
      for (const e of this.aliveOnSide(this.opposingSide(attacker.side))) {
        const st = e.statuses.burning;
        if (st) { this.multiplyBurningPotency(st, 1.65); boosted += 1; }
      }
      if (boosted > 0) {
        this.addLog(this.turn, attacker.name, `Stoke empowers ${attacker.side === 'ally' ? 'enemy' : 'ally'} Burning`, { side: attacker.side, note: '+65% potency' });
        if (this.traceEvents) {
          this.traceEvent('other', attacker, {
            action: `Stoke empowers ${attacker.side === 'ally' ? 'enemy' : 'ally'} Burning`,
            source: 'Trait: Stoke',
            note: '+65% potency',
          });
        }
      }
    }
    this.triggerMinionDefendProvokeHooks(attacker);
    if (kind === 'defend') this.emitEvent('after_defend', { actor: attacker, subject: attacker, target: attacker, outcome: 'defend' });
    else this.emitEvent('after_provoke', { actor: attacker, subject: attacker, target: attacker, outcome: 'provoke' });
    const trig = this.artifactTriggerFor(attacker, kind === 'defend' ? 'Defend' : 'Provoke');
    if (trig) {
      const p = this.procChance(attacker.side, trig.proc);
      if (p > 0) this.castSpell(attacker, trig.model, { chance: p, automatic: true, ir: trig.ir, manual: false });
    }
  }

  private startOfTurn(f: FighterState): void {
    // Reset defensive stances and per-turn limits at the start of the creature's own turn.
    f.defending = false;
    f.provoking = false;
    // Errata: turn limits reset for every creature on the field whenever any creature starts its turn
    // (moving to the top of the timeline does not reset them by itself; the immediate turn does).
    for (const x of this.allFighterStates()) {
      if (x.alive) this.resetTurnCounters(x);
    }
    if (f.extraTurns > 0) f.extraTurns = 0;

    this.resolveSnaredBreaks();
    this.resolveFrozenStart(f);
    if (this.hasStatus(f, 'sleeping') && this.statusResistant(f, 'sleeping')) {
      this.removeStatus(f, 'sleeping', 'expire', { actor: f });
      this.addLog(this.turn, f.name, 'wakes up', { side: f.side, note: 'resistant to Sleeping' });
    }
    if (!f.alive) return;
    this.emitEvent('turn_start', { actor: f, subject: f, target: f });

    // Periodic opposing-side status attempts from this creature's legacy traits (start of its turn).
    // Temporary grant-trait stubs / some IR-only models may omit periodicEnemyStatuses; treat as empty.
    const periodicTargets = this.aliveOnSide(this.opposingSide(f.side));
    for (const trait of f.traitModels) {
      const periodicStatuses = Array.isArray(trait.periodicEnemyStatuses) ? trait.periodicEnemyStatuses : [];
      for (const p of periodicStatuses) {
        const chance = this.procChance(f.side, p.chance);
        if (chance <= 0) continue;
        for (const e of periodicTargets) {
          if (!e.alive) continue;
          if (p.status === 'burning') this.applyBurningFrom(f, e, `Trait: ${trait.name}`, { chance });
          else if (p.status === 'poisoned') this.applyStatus(e, 'poisoned', { potency: SIM_CONSTANTS.dotPotencyPct * f.stats.attack, sourceName: `Trait: ${trait.name}`, inflictor: f, chance });
          else if (p.status === 'bleeding') this.applyStatus(e, 'bleeding', { potency: 0, sourceName: `Trait: ${trait.name}`, inflictor: f, chance });
          else this.applyStatus(e, p.status, { potency: 1, sourceName: `Trait: ${trait.name}`, inflictor: f, chance });
        }
      }
    }

    this.tickStatuses(f);
    if (!f.alive) return;
    this.triggerMinionStartTurnHooks(f);

    // Boots artifact: 15% chance at start of bearer's turn.
    const boots = this.artifactTriggerFor(f, 'Start of turn');
    if (boots) {
      const p = this.procChance(f.side, boots.proc);
      if (p > 0) this.castSpell(f, boots.model, { chance: p, automatic: true, ir: boots.ir, manual: false });
    }
  }

  private chooseAllyAction(f: FighterState): { kind: 'attack' | 'cast' | 'defend' | 'provoke'; gem?: GemRuntime } {
    return this.chooseAction(f);
  }

  /**
   * Deterministic greedy expected-value policy for both sides (highest immediate value; ties go to attack, then cast,
   * then stance). Enemy stances are only selected when Stoke (or an artifact trigger, which enemies lack) is valuable;
   * otherwise enemies attack because stanceValue is 0.
   */
  private chooseAction(f: FighterState): { kind: 'attack' | 'cast' | 'defend' | 'provoke'; gem?: GemRuntime } {
    const foes = this.orderedFoes(f.side);
    if (foes.length === 0) return { kind: 'attack' };
    const target = foes[0];
    const targetSide = this.opposingSide(f.side);
    const scornedStrength = this.statusStrength(f.statuses.scorned);
    const silencedStrength = this.statusStrength(f.statuses.silenced);
    const frozenStrength = this.statusStrength(f.statuses.frozen);
    const canAttack = scornedStrength < 1 || !!f.statuses.scorned?.resistant;
    const canCast = silencedStrength < 1 || !!f.statuses.silenced?.resistant;
    const silControl = f.statuses.silenced?.resistant ? 1 : Math.max(0, 1 - silencedStrength);
    const castControlFactor = silControl * Math.max(0, 1 - this.frozenBlockStrength(f));
    void frozenStrength;

    const estimateBurnValue = (tgt: FighterState, assumeApplied: boolean): number => {
      // Value of a fresh/refreshed Burning: ~3 turns of ticks plus Smolder / Living Flame expected extras.
      const potency = this.burningPotencyOnApply(f, tgt);
      let tick = this.burningTickRaw(tgt, {
        status: 'burning', potency, basePotency: potency, turns: 3, sourceName: '', sourceSlot: f.slot, sourceSide: f.side,
        sourceUid: f.uid, sourceClass: f.klass, burningDealtPct: this.maxTraitOnFighter(f, (m) => m.burningDealtPct),
      });
      if (this.burningIsPermanent(targetSide)) tick *= Math.max(1, this.options.horizon - this.turn + 1);
      else tick *= 3;
      const living = this.maxTraitFlagOn(f.side, (m) => m.livingFlamePct ?? 0);
      const livingTargets = Math.max(0, foes.length - 1);
      const smolder = f.traitModels.some((m) => m.smolder) ? tick * 4 : 0;
      void assumeApplied;
      return tick + tick * living * livingTargets + smolder;
    };

    const attackCount = Math.min(7, 1 + f.extraAttacks);
    let attackValue = 0;
    if (canAttack) {
      attackValue = this.attackDamage(f, target) * attackCount;
      const alreadyBurning = !!target.statuses.burning;
      for (const tr of f.traitModels) {
        if (tr.ashesToAshes) {
          if (alreadyBurning) for (const e of foes) attackValue += estimateBurnValue(e, true);
          else attackValue += estimateBurnValue(target, true);
        } else {
          const sts = new Set<SimStatus>([...(tr.pyre ? ['burning' as SimStatus] : []), ...tr.attackAppliesStatuses]);
          for (const s of sts) {
            if (s === 'burning') attackValue += estimateBurnValue(target, true);
            else if (s === 'poisoned') {
              const pot = SIM_CONSTANTS.dotPotencyPct * f.stats.attack;
              attackValue += this.poisonedTickRaw(target, { status: 'poisoned', potency: pot, basePotency: pot, turns: 3, sourceName: '', sourceSlot: f.slot, sourceSide: f.side, sourceUid: f.uid, sourceClass: f.klass, burningDealtPct: 0 }) * 3;
            }
          }
        }
        if (tr.smolder && alreadyBurning) attackValue += this.burningTickRaw(target, target.statuses.burning!) * 4;
      }
      const sword = this.artifactTriggerFor(f, 'Attack');
      if (sword) {
        // Action choice is always evaluated with expected probabilities so best/worst bounds use the same policy.
        const p = sword.proc;
        if (p > 0) {
          attackValue += this.estimateSpellValue(f, { gemIndex: -1, spell: sword.spell, model: sword.model, tier: 15, props: [], propNames: [] }, p)
            * castControlFactor;
        }
      }
    }

    let castBest: { gem: GemRuntime; value: number } | null = null;
    const freeGemCast = this.hasStatus(f, 'arcane') || (f.rules.custom.freeSpellCharges ?? 0) > 0;
    if (canCast) {
      for (const gem of f.gemModels) {
        const hasIR = modelHasModeledIR(gem.model) || (gem.ir ?? []).some(irHasModeledClauses);
        if (!gem.model.modeled && !hasIR) continue;
        if (!freeGemCast && (f.gemCharges[gem.gemIndex] ?? 0) <= 0) continue;
        let value = this.estimateSpellValue(f, gem, 1);
        if (!gem.model.modeled && hasIR) {
          const modelIRs = getModelIRs(gem.model);
          const irs = modelIRs.some(irHasModeledClauses) ? modelIRs : (gem.ir ?? []);
          value = this.estimateIRSpellValue(f, irs);
        }
        value *= castControlFactor;
        if (!castBest || value > castBest.value) castBest = { gem, value };
      }
    }

    let stanceValue = 0;
    let stanceKind: 'defend' | 'provoke' = 'defend';
    const stoke = f.traitModels.some((m) => m.stoke);
    if (stoke) {
      let v = 0;
      for (const e of foes) {
        const st = e.statuses.burning;
        if (!st) continue;
        const ticks = Number.isFinite(st.turns) ? st.turns : Math.max(1, this.options.horizon - this.turn + 1);
        v += this.burningTickRaw(e, st) * ticks * 0.65;
      }
      if (v > stanceValue) { stanceValue = v; stanceKind = 'defend'; }
    }
    const shieldTr = this.artifactTriggerFor(f, 'Defend');
    if (shieldTr) {
      const p = shieldTr.proc;
      if (p > 0) {
        const v = this.estimateSpellValue(f, { gemIndex: -1, spell: shieldTr.spell, model: shieldTr.model, tier: 15, props: [], propNames: [] }, p)
          * castControlFactor;
        if (stanceValue === 0 || v > stanceValue) { stanceValue = v; stanceKind = 'defend'; }
      }
    }
    const helmetTr = this.artifactTriggerFor(f, 'Provoke');
    if (helmetTr) {
      const p = helmetTr.proc;
      if (p > 0) {
        const v = this.estimateSpellValue(f, { gemIndex: -1, spell: helmetTr.spell, model: helmetTr.model, tier: 15, props: [], propNames: [] }, p)
          * castControlFactor;
        if (v > stanceValue) { stanceValue = v; stanceKind = 'provoke'; }
      }
    }

    // Choose highest estimated immediate value; ties go to attack, then cast, then stance.
    if (castBest && castBest.value > attackValue * 1.02 && castBest.value >= stanceValue) {
      return { kind: 'cast', gem: castBest.gem };
    }
    if (stanceValue > attackValue * 1.02) return { kind: stanceKind };
    if (!canAttack) {
      if (castBest && castBest.value > 0) return { kind: 'cast', gem: castBest.gem };
      return { kind: stanceKind };
    }
    return { kind: 'attack' };
  }

  private estimateIRSpellValue(caster: FighterState, irs: EffectIR[]): number {
    let value = 0;
    const foes = this.aliveOnSide(this.opposingSide(caster.side));
    const target = foes[0];
    if (!target) return 0;
    for (const ir of irs) {
      for (const clause of ir.clauses ?? []) {
        if (clause.tier === 'unmodeled') continue;
        const fallbackTarget = clause.target.kind === 'allEnemies' || clause.target.kind === 'allCreatures' ? foes : [target];
        for (const action of clause.actions) {
          if (action.type === 'dealDamage') {
            let base = 0;
            const fakeCtx: ExecCtx = { actor: caster, owner: caster, target, primaryTarget: target, sourceName: 'estimate', weight: 1 };
            for (const t of fallbackTarget) {
              const raw = this.scalingFor(action.amount, fakeCtx, t);
              if (action.damageKind === 'spell') base += this.spellDamagePower(caster, t, raw, {});
              else if (action.damageKind === 'attack') base += this.attackDamage(caster, t, { attackPower: raw });
              else base += this.indirectDamagePower(caster, t, raw, {});
            }
            value += base * Math.max(1, action.hits ?? 1) * (action.multiplier ?? 1);
          } else if (action.type === 'applyStatus' || action.type === 'applyRandomStatus') {
            value += this.statOf(caster, 'intelligence') * 0.5;
          } else if (action.type === 'heal') {
            value += this.statOf(caster, 'intelligence') * 0.3;
          }
        }
      }
    }
    return value;
  }

  private estimateSpellValue(caster: FighterState, gem: GemRuntime, chance: number): number {
    const model = gem.model;
    if (!model.modeled) return 0;
    const foes = this.orderedFoes(caster.side);
    if (foes.length === 0) return 0;
    const targetSide = this.opposingSide(caster.side);
    const gemDamagePct = this.gemPropDamagePct(gem);
    const gemPen = this.gemPropPenPct(gem);
    const gemPropertyMult = this.gemPotencyPropertyMult(caster, gem);
    let value = 0;
    const burningSpell = !!model.pyromancerBurningSpell;
    const bsd = model.applies.includes('burning') ? this.maxTraitOnFighter(caster, (m) => m.spellBurningDealtPct) : 0;

    const estBurn = (tgt: FighterState): number => {
      const potency = this.burningPotencyOnApply(caster, tgt);
      const tick = this.burningTickRaw(tgt, {
        status: 'burning', potency, basePotency: potency, turns: 3, sourceName: '', sourceSlot: caster.slot, sourceSide: caster.side,
        sourceUid: caster.uid, sourceClass: caster.klass, burningDealtPct: this.maxTraitOnFighter(caster, (m) => m.burningDealtPct),
      });
      const ticks = this.burningIsPermanent(targetSide) ? Math.max(1, this.options.horizon - this.turn + 1) : 3;
      const living = this.maxTraitFlagOn(caster.side, (m) => m.livingFlamePct ?? 0);
      return tick * ticks + tick * living * Math.max(0, foes.length - 1);
    };

    if (model.razeTurns) {
      for (const e of foes) {
        const st = e.statuses.burning;
        if (st) value += this.burningTickRaw(e, st) * model.razeTurns;
      }
      return value * chance;
    }
    if (model.extendBurning != null || model.boostBurningPotency != null) {
      for (const e of foes) {
        const st = e.statuses.burning;
        if (!st) continue;
        const extraTurns = model.extendBurning ?? 0;
        value += this.burningTickRaw(e, st) * extraTurns + st.potency * (model.boostBurningPotency ?? 0) * 0.6;
      }
      return value * chance;
    }
    if (model.damage) {
      const fire = (tgt: FighterState, tier: SpellTier, aoe: boolean, mult = 1) => {
        const dmg = this.spellDamage(caster, tgt, model.klass, tier, {
          ignoreDefenseExtra: gemPen, aoe, burningSpell, gemDamagePct, gemPotencyMult: gemPropertyMult * (gem.rules?.spellPotencyMult ?? 1), burningSpellDamagePct: bsd,
        });
        return dmg * mult;
      };
      if (model.damage.targets === 'all') {
        for (const e of foes) {
          const tier = model.conditional && e.statuses.burning ? SPELL_TIERS.find((t) => t.key === 'massive')! : model.damage.tier;
          value += fire(e, tier, true);
          if (model.applies.includes('burning') && !e.statuses.burning) value += estBurn(e);
          else if (model.applies.includes('burning')) value += estBurn(e) * 0.5;
        }
      } else if (model.damage.targets === 'chain') {
        const t = model.damage.tier;
        let mult = 1;
        for (let i = 0; i < foes.length; i += 1) {
          value += fire(foes[i], t, false, mult);
          mult *= 0.85;
        }
        if (model.applies.includes('burning')) value += estBurn(foes[0]);
      } else {
        const primary = foes[0];
        const tier = model.conditional && primary.statuses.burning ? SPELL_TIERS.find((t) => t.key === 'massive')! : model.damage.tier;
        value += fire(primary, tier, false);
        if (gem.props.some((p) => p.extraTarget) && foes[1]) value += fire(foes[1], tier, false);
        if (model.applies.includes('burning')) value += estBurn(primary);
        if (model.conflagrationPct) {
          const st = primary.statuses.burning;
          if (st) {
            const remaining = this.burningTickRaw(primary, st) * (Number.isFinite(st.turns) ? st.turns : this.options.horizon);
            value += remaining * model.conflagrationPct * Math.max(0, foes.length - 1);
          }
        }
      }
      if (!model.damage && model.applies.includes('burning')) for (const e of foes) value += estBurn(e);
    } else if (model.applies.length) {
      const allTarget = /^enemies|all enemies/i.test(model.text);
      const targets = allTarget ? foes : foes.slice(0, 1);
      for (const e of targets) {
        if (model.applies.includes('burning')) value += estBurn(e);
        if (model.applies.includes('vulnerable')) value += 0.25 * (this.attackDamage(caster, e) * 3);
      }
    }
    return value * chance;
  }

  private refreshAlwaysBurning(): void {
    if (!this.enemyAlwaysBurningRefresh) return;
    if (!this.anyPerk((m) => !!m.enemyAlwaysBurning)) return;
    const intel = this.statsForHighestInt('ally');
    for (const e of this.aliveEnemies()) {
      if (!e.statuses.burning) {
        this.applyStatus(e, 'burning', {
          potency: SIM_CONSTANTS.dotPotencyPct * intel, sourceName: 'Perk: Firestarter', inflictor: null, permanent: true,
        });
      } else {
        e.statuses.burning.permanent = true;
        e.statuses.burning.turns = Infinity;
      }
    }
  }

  private setupBarrier(f: FighterState): void {
    if (f.barrierPct > 0) {
      const highest = Math.max(f.stats.health, f.stats.attack, f.stats.intelligence, f.stats.defense, f.stats.speed);
      const prev = f.barrier;
      f.barrier = Math.max(f.barrier, Math.round(f.barrierPct * highest));
      const added = f.barrier - prev;
      if (this.traceEvents && added > 0) {
        this.traceEvent('barrier', f, {
          target: f,
          action: 'starts with Barrier',
          amount: added,
          statusId: 'barrier',
          source: 'Start of battle',
        });
      }
    }
  }

  private sideStartEffects(side: 'ally' | 'enemy'): { allies: SimStatus[]; enemies: SimStatus[] } {
    const allies: SimStatus[] = [];
    const enemies: SimStatus[] = [];
    for (const m of this.traitModelsOn(side)) {
      allies.push(...m.startAlliesStatuses);
      enemies.push(...m.startEnemyStatuses);
    }
    if (side === 'ally') {
      for (const pm of this.perkModelsAlive()) {
        allies.push(...pm.startAlliesStatuses);
        enemies.push(...pm.startEnemyStatuses);
      }
    }
    return { allies: [...new Set(allies)], enemies: [...new Set(enemies)] };
  }

  private applyStartStatusToTargets(
    targetSide: 'ally' | 'enemy',
    targets: FighterState[],
    statuses: SimStatus[],
    sourceSide: 'ally' | 'enemy',
    permanentBurning: boolean,
  ): void {
    if (statuses.length === 0 || targets.length === 0) return;
    const intel = this.statsForHighestInt(sourceSide);
    for (const tgt of targets) {
      if (!tgt.alive) continue;
      for (const s of statuses) {
        if (!MODELED_STATUSES.has(s)) continue;
        if (s === 'burning') {
          this.applyStatus(tgt, 'burning', {
            potency: SIM_CONSTANTS.dotPotencyPct * intel,
            sourceName: 'Start of battle',
            inflictor: null,
            permanent: permanentBurning,
          });
        } else {
          this.applyStatus(tgt, s, { potency: 1, sourceName: 'Start of battle', inflictor: null });
        }
      }
    }
    void targetSide;
  }

  private applyStartStatuses(targetSide: 'ally' | 'enemy', targets: FighterState[]): void {
    const same = this.sideStartEffects(targetSide);
    const opposing = this.opposingSide(targetSide);
    const opp = this.sideStartEffects(opposing);
    this.applyStartStatusToTargets(targetSide, targets, same.allies, targetSide, false);
    this.applyStartStatusToTargets(targetSide, targets, opp.enemies, opposing, true);
  }

  private triggerCanaCasts(states: FighterState[], side: 'ally' | 'enemy'): void {
    for (const a of states) {
      if (!a.alive || a.canaChance <= 0) continue;
      const firstDamaging = a.gemModels.filter((g) => g.model.damage != null).slice(0, 3);
      for (const gem of firstDamaging) {
        const chance = this.procChance(side, a.canaChance);
        if (chance > 0) this.castSpell(a, gem.model, { chance, gem, automatic: true });
      }
    }
  }

  private activeWaveCleared(): boolean {
    const waveEnemies = this.enemies.filter((e) => e.wave === this.activeWave);
    return waveEnemies.length > 0 && waveEnemies.every((e) => !e.alive || e.hp <= 0);
  }

  private spawnWave(waveIndex: number): void {
    const list = this.enemies.filter((e) => e.wave === waveIndex);
    if (list.length === 0) return;
    for (const e of list) {
      e.alive = true;
      e.spawned = true;
      e.hp = e.maxHp;
      e.statuses = {};
      e.defending = false;
      e.provoking = false;
      e.barrier = 0;
      e.minions = [];
      e.gemCharges = e.gemModels.map((g) => Math.max(1, Math.round(g.maxCharges ?? g.spell?.charges ?? 15)));
      this.resetTurnCounters(e);
    }
    for (const e of list) {
      this.setupBarrier(e);
      this.setupInitialMinions(e);
    }
    // Start-of-battle / wave-start IR bindings for new enemies, then always-have statuses for everyone.
    const waveSeen = new Set<string>();
    for (const e of list) {
      this.runStartBindings(e, 'battle_start', waveSeen);
      this.runStartBindings(e, 'wave_start', waveSeen);
    }
    for (const f of this.allFighterStates().filter((x) => x.alive)) this.runStartBindings(f, 'wave_start', waveSeen);
    this.refreshAlwaysStatuses(false);
    this.refreshAlwaysBurning();
    this.triggerCanaCasts(list, 'enemy');
    this.triggerCanaCasts(this.aliveAllies(), 'ally');
    const label = (list[0].ref as EnemyRuntime | null)?.waveLabel ?? `Wave ${waveIndex + 1}`;
    this.addLog(this.turn, 'Battle', `${label} enters`, { side: 'system' });
    if (this.traceEvents) {
      this.traceEvent('other', 'Battle', { action: `${label} enters`, note: 'wave' });
    }
  }

  private buildRoundOrder(): FighterState[] {
    const alive = [...this.aliveAllies(), ...this.aliveEnemies()];
    const sorted = [...alive].sort((a, b) =>
      b.stats.speed - a.stats.speed
      || (a.side === b.side ? (a.slot ?? 0) - (b.slot ?? 0) : a.side === 'ally' ? -1 : 1)
      || a.uid.localeCompare(b.uid));
    const top: FighterState[] = [];
    const bottom: FighterState[] = [];
    for (const id of this.timelineTopPriority) {
      const f = sorted.find((x) => x.uid === id);
      if (f && !top.includes(f)) top.push(f);
    }
    for (const id of this.timelineBottomPriority) {
      const f = sorted.find((x) => x.uid === id);
      if (f && !bottom.includes(f) && !top.includes(f)) bottom.push(f);
    }
    const rest = sorted.filter((f) => !top.includes(f) && !bottom.includes(f));
    const ordered = [...top, ...rest, ...bottom];
    const snaredPosition = (f: FighterState) => this.hasStatus(f, 'snared') ? 1 : 0;
    const nonSnared = ordered.filter((f) => snaredPosition(f) === 0);
    const snared = ordered.filter((f) => snaredPosition(f) === 1);
    this.timelineTopPriority = [];
    this.timelineBottomPriority = [];
    return [...nonSnared, ...snared];
  }

  private executeChosenAction(f: FighterState, isExtraAction: boolean, weight = 1): void {
    const action = this.chooseAction(f);
    const targetBefore = action.kind === 'attack' ? this.primaryTargetFor(f.side) : (action.kind === 'cast' ? this.primaryTargetFor(f.side) : null);
    const execWeight = this.rngMode === 'expected' ? clamp01(weight) : 1;
    f.lastActionKind = action.kind;
    f.lastActionHit = false; f.lastActionCrit = false; f.lastActionDodged = false; f.lastActionKilled = false;
    f.lastActionDamaged = false; f.lastActionHealed = false; f.lastActionMoved = false;
    this.currentActorForEvents = f;
    if (action.kind === 'attack') {
      if (targetBefore) this.doAttack(f, targetBefore, execWeight);
      else if (execWeight >= 0.999 || this.rngMode !== 'expected') this.doDefendOrProvoke(f, 'defend');
    } else if (action.kind === 'cast' && action.gem) {
      this.doCast(f, action.gem, execWeight);
    } else if (action.kind === 'defend' || action.kind === 'provoke') {
      if (execWeight >= 0.999 || this.rngMode !== 'expected') this.doDefendOrProvoke(f, action.kind);
    }
    // Invisible is removed after the creature takes an action; Memoriae/Shade/Unending Boon can keep it.
    if (f.alive && this.hasStatus(f, 'invisible')) {
      const persist = this.statusPersistChance(f, 'invisible', null);
      if (!this.rollStatusPersist(f.side, persist)) {
        this.removeStatus(f, 'invisible', 'consume', { actor: f, silent: true });
        this.addLog(this.turn, f.name, 'becomes visible', { side: f.side });
      } else {
        this.addLog(this.turn, f.name, 'maintains Invisible', { side: f.side, note: 'Invisible persisted' });
      }
    }
    f.actedThisTurn = true;
    this.emitEvent('after_action', { actor: f, subject: f, target: targetBefore, outcome: action.kind });
    if (isExtraAction) this.emitEvent('after_extra_turn', { actor: f, subject: f, target: f, outcome: action.kind });
    this.currentActorForEvents = null;
  }

  private performExtraActionForOther(f: FighterState): void {
    if (!f.alive || !f.spawned || f.isDummy) return;
    this.executeChosenAction(f, true);
  }

  private runActorTurn(f: FighterState): void {
    if (!f.alive) return;
    this.currentActorForEvents = f;
    this.startOfTurn(f);
    if (!f.alive) return;
    const frozenBlocked = this.hasStatus(f, 'frozen') && this.statusStrength(f.statuses.frozen) >= 1;
    const sleepStrengthVal = f.statuses.sleeping ? this.statusStrength(f.statuses.sleeping) : 0;
    const sleepBlocked = !!f.statuses.sleeping && (this.rngMode !== 'expected' || sleepStrengthVal >= 1);
    if (frozenBlocked || sleepBlocked) {
      this.addLog(this.turn, f.name, frozenBlocked ? 'is Frozen and skips the turn' : 'is Sleeping and skips the turn', { side: f.side });
      if (this.traceEvents) {
        this.traceEvent('other', f, {
          target: f,
          action: frozenBlocked ? 'is Frozen and skips the turn' : 'is Sleeping and skips the turn',
          source: frozenBlocked ? 'Frozen' : 'Sleeping',
        });
      }
      f.lastActionKind = 'skip';
      if (f.isDummy) return;
      this.endOfTurnStatuses(f);
      if (f.alive) this.emitEvent('turn_end', { actor: f, subject: f });
      this.currentActorForEvents = null;
      return;
    }
    if (f.isDummy) { this.currentActorForEvents = null; return; }
    // Expected-mode partial sleep (e.g. chance-applied Sleeping or Siren wake retention): act with
    // probability (1 - residual sleep potency) instead of a binary skip.
    const sleepActionWeight = this.rngMode === 'expected' && sleepStrengthVal > 0 && sleepStrengthVal < 1
      ? 1 - sleepStrengthVal : 1;
    this.emitEvent('before_action', { actor: f, subject: f, weight: sleepActionWeight });
    let actionsToRun = 1 + Math.min(15, Math.max(0, Math.floor(f.extraTurns)));
    f.extraTurns = 0;
    let safety = 0;
    for (let ai = 0; ai < actionsToRun && safety < 20; ai += 1, safety += 1) {
      if (!f.alive) break;
      if (this.aliveEnemies().length === 0 || this.aliveAllies().length === 0) break;
      this.executeChosenAction(f, ai > 0, sleepActionWeight);
      if (f.extraTurns > 0) {
        actionsToRun = Math.min(1 + 15, actionsToRun + Math.floor(f.extraTurns));
        f.extraTurns = 0;
      }
    }
    if (f.alive && this.aliveEnemies().length > 0 && this.aliveAllies().length > 0) {
      const extraActionChance = this.extraActionChanceFor(f);
      if (extraActionChance > 0) {
        const exW = this.rngMode === 'expected' ? extraActionChance : this.procChance(f.side, extraActionChance);
        if (exW > 0 && f.alive) this.executeChosenAction(f, true, exW * sleepActionWeight);
      }
    }
    this.pendingExtraTurnActors = this.pendingExtraTurnActors.filter((a) => a !== f);
    if (!f.alive) { this.currentActorForEvents = null; return; }
    this.triggerMinionEndTurnHooks(f);
    if (f.alive && this.hasStatus(f, 'defensive')) this.doDefendOrProvoke(f, 'defend');
    if (f.alive && this.hasStatus(f, 'taunting')) this.doDefendOrProvoke(f, 'provoke');
    this.endOfTurnStatuses(f);
    if (f.alive) this.emitEvent('turn_end', { actor: f, subject: f, weight: 1 });
    this.currentActorForEvents = null;
  }

  run(): RunOutput {
    // Battle setup: barriers, start statuses, IR battle-start bindings, Firestarter refresh, Cana-like auto casts.
    this.enemyAlwaysBurningRefresh = this.anyPerk((m) => !!m.enemyAlwaysBurning);
    for (const f of this.allFighterStates()) {
      if (!f.alive) continue;
      this.setupBarrier(f);
      this.setupInitialMinions(f);
      if (!f.startStats) f.startStats = cloneStats(f.stats);
    }
    this.startBindingSeen = new Set();
    for (const f of this.allFighterStates().filter((x) => x.alive)) this.runStartBindings(f, 'battle_start', this.startBindingSeen);
    for (const f of this.allFighterStates().filter((x) => x.alive)) this.runStartBindings(f, 'wave_start', this.startBindingSeen);
    this.refreshAlwaysStatuses(false);
    this.refreshAlwaysBurning();
    this.triggerCanaCasts(this.aliveAllies(), 'ally');
    this.triggerCanaCasts(this.aliveEnemies(), 'enemy');
    for (const f of this.allFighterStates().filter((x) => x.alive)) this.runStartBindings(f, 'after_start_of_battle_effects', this.startBindingSeen);
    for (const f of this.allFighterStates().filter((x) => x.alive)) f.startStats = cloneStats(f.stats);

    const horizon = Math.max(1, Math.min(20, this.options.horizon));
    const firstRoundOrder = this.buildRoundOrder();
    this.allyOrder = firstRoundOrder.filter((f) => f.side === 'ally').map((f) => f.name);
    this.firstActor = firstRoundOrder[0]?.name ?? null;

    let ttk: number | null = null;
    let wavesCleared = 0;

    for (let t = 1; t <= horizon; t += 1) {
      this.turn = t;
      if (t > 1) {
        this.damagePerTurn[t - 1] = 0;
        this.damageTakenPerTurn[t - 1] = 0;
      } else {
        // Preserve pre-battle (turn-0 setup) damage attributed to turn 1.
        this.damagePerTurn[0] = this.damagePerTurn[0] ?? 0;
        this.damageTakenPerTurn[0] = this.damageTakenPerTurn[0] ?? 0;
      }

      // Next wave enters at the start of the turn after the active wave is fully cleared.
      if (this.clearObjective && this.wavesTotal > 1 && this.activeWave < this.wavesTotal - 1 && this.activeWaveCleared()) {
        // The previous wave was cleared (possibly during pre-battle setup before turn 1).
        wavesCleared = Math.max(wavesCleared, this.activeWave + 1);
        this.activeWave += 1;
        this.spawnWave(this.activeWave);
      }

      // Pre-battle setup kills (or a wave-start trigger when the next wave enters) can end the
      // battle before any creature acts on turn 1. Do not skip turn/per-turn/clear accounting:
      // still record this turn from actual engine state and resolve clear/wipe/timeout below.
      const endedBeforeActions = this.aliveEnemies().length === 0 || this.aliveAllies().length === 0;
      if (!endedBeforeActions) {
        this.refreshAlwaysBurning();
        this.refreshAlwaysStatuses(true);

        const order = this.buildRoundOrder();
        this.roundOrder = order;
        const scheduled = new Set<string>();
        let actorSafety = 0;
        for (let idx = 0; idx < this.roundOrder.length && actorSafety < 200; idx += 1, actorSafety += 1) {
          const f = this.roundOrder[idx];
          if (!f || !f.alive || !f.spawned || scheduled.has(f.uid)) continue;
          scheduled.add(f.uid);
          if (this.aliveEnemies().length === 0) break;
          if (this.aliveAllies().length === 0) break;
          this.runActorTurn(f);
        }
        // Resolve extra turns granted to other creatures.
        let extraSafety = 0;
        while (this.pendingExtraTurnActors.length > 0 && extraSafety < 20) {
          extraSafety += 1;
          const extraActor = this.pendingExtraTurnActors.shift()!;
          if (!extraActor.alive || !extraActor.spawned) continue;
          if (this.aliveEnemies().length === 0 || this.aliveAllies().length === 0) break;
          this.performExtraActionForOther(extraActor);
        }
      }
      this.pendingExtraTurnActors = [];
      this.roundOrder = [];
      if (this.currentActorForEvents) this.currentActorForEvents = null;

      // Pad / record per-turn summaries (unspawned waves count at full HP).
      const dmgThisTurn = this.damagePerTurn[t - 1] ?? 0;
      const takenThisTurn = this.damageTakenPerTurn[t - 1] ?? 0;
      const enemyHp = this.enemies.reduce((s, e) => s + Math.max(0, e.hp), 0);
      const enemyHpStart = Math.max(1, this.targetHp);
      const teamHp = this.allies.reduce((s, a) => s + Math.max(0, a.hp), 0);
      const teamMax = Math.max(1, this.allies.reduce((s, a) => s + a.maxHp, 0));
      this.perTurn.push({
        turn: t, damage: dmgThisTurn, damageTaken: takenThisTurn,
        enemyHpRemainingPct: Math.max(0, Math.round((enemyHp / enemyHpStart) * 1000) / 10),
        teamHpRemainingPct: Math.max(0, Math.round((teamHp / teamMax) * 1000) / 10),
      });

      const noAliveEnemies = this.aliveEnemies().length === 0;
      if (this.dummyMode) {
        if (ttk == null && this.enemies.length > 0 && this.enemies.every((e) => !e.alive || e.hp <= 0)) ttk = t;
      } else if (this.clearObjective && noAliveEnemies) {
        wavesCleared = Math.max(wavesCleared, this.activeWave + 1);
        if (this.activeWave >= this.wavesTotal - 1) {
          if (ttk == null) ttk = t;
          break;
        }
        // Intermediate wave cleared: the actor loop ends and the next wave enters next turn.
      } else if (!this.clearObjective && noAliveEnemies) {
        if (ttk == null) ttk = t;
        break;
      }
      if (this.aliveAllies().length === 0) break;
    }

    // Final truth from engine state (single place; objectives/UI consume `outcome`):
    //  - clear: every enemy in every wave is defeated (pre-battle setup kills count)
    //  - wipe: all allies are dead before the encounter was cleared
    //  - timeout: horizon reached with at least one ally alive and encounter not cleared
    const allEnemiesDefeated = this.enemies.length > 0 && this.enemies.every((e) => !e.alive || e.hp <= 0);
    const encounterCleared = this.clearObjective && allEnemiesDefeated;
    const dummyTargetDefeated = this.dummyMode && allEnemiesDefeated;
    const outcome: SimOutcome = encounterCleared || dummyTargetDefeated
      ? 'clear'
      : (this.aliveAllies().length === 0 ? 'wipe' : 'timeout');
    if (this.clearObjective) {
      // Count sequentially cleared waves from actual enemy state; a cleared encounter is all waves.
      let clearedFromState = 0;
      for (let w = 0; w < this.wavesTotal; w += 1) {
        const waveEnemies = this.enemies.filter((e) => e.wave === w);
        if (waveEnemies.length > 0 && waveEnemies.every((e) => !e.alive || e.hp <= 0)) clearedFromState += 1;
        else break;
      }
      wavesCleared = encounterCleared ? this.wavesTotal : clearedFromState;
      if (encounterCleared && ttk == null) {
        // Defensive fallback: a clear always occurs inside the turn loop; use the last recorded turn.
        ttk = this.perTurn[this.perTurn.length - 1]?.turn ?? 1;
      }
    }

    // If the battle ended before the horizon, pad per-turn arrays with zeros for stable charts.
    while (this.damagePerTurn.length < horizon) this.damagePerTurn.push(0);

    const totalDamage = [...this.breakdown.values()].reduce((s, b) => s + b.amount, 0);
    const breakdown: ContributionRow[] = [...this.breakdown.values()]
      .sort((a, b) => b.amount - a.amount)
      .map((b) => ({ source: b.source, kind: b.kind, amount: b.amount, pct: totalDamage > 0 ? Math.round((b.amount / totalDamage) * 1000) / 10 : 0 }));

    const enemyHpEnd = this.enemies.reduce((s, e) => s + Math.max(0, e.hp), 0);
    const teamHpEnd = this.allies.reduce((s, a) => s + Math.max(0, a.hp), 0);
    const teamMax = Math.max(1, this.allies.reduce((s, a) => s + a.maxHp, 0));

    const enemyCombatants: (CombatantSummary & { wave: number; uid: string })[] = this.enemies.map((e) => ({
      side: 'enemy' as const, name: e.name, klass: e.klass, slot: e.slot, wave: e.wave, uid: e.uid,
      base: e.baseStats, final: e.stats, maxHp: e.maxHp, hpRemaining: Math.max(0, e.hp),
      spellGems: e.gemModels.map((g) => g.spell.name), artifact: null, traits: e.traitModels.map((t) => t.name),
    }));
    const combatants: CombatantSummary[] = [
      ...this.allies.map((a) => ({
        side: 'ally' as const, name: a.name, klass: a.klass, slot: a.slot, base: a.baseStats, final: a.stats,
        maxHp: a.maxHp, hpRemaining: Math.max(0, a.hp), spellGems: a.gemModels.map((g) => g.spell.name),
        artifact: a.artifactTypeName, traits: a.traitModels.map((t) => t.name),
      })),
      ...enemyCombatants,
    ];

    const logLines = this.log.slice(0, 220).map((l) => {
      const target = l.target ? ` ${l.target}` : '';
      const amount = l.amount != null ? ` (${fmtNum(l.amount)})` : '';
      const note = l.note ? ` — ${l.note}` : '';
      return `T${l.turn} ${l.actor}${target}: ${l.action}${amount}${note}`;
    });
    const trace = this.traceEvents ? {
      events: this.traceEvents,
      combatants: this.traceCombatants ?? [],
      truncated: this.traceTruncated,
      limit: this.traceLimit,
    } : undefined;

    return {
      rng: this.rngMode,
      totalDamage,
      rawDamage: this.rawDamageTotal,
      overkillDamage: this.overkillDamageTotal,
      damagePerTurn: this.damagePerTurn,
      perTurn: this.perTurn,
      ttkTurns: ttk,
      targetHp: this.targetHp,
      enemyHpRemainingPct: this.targetHp > 0 ? Math.round((enemyHpEnd / this.targetHp) * 1000) / 10 : 0,
      damageTaken: this.damageTakenTotal,
      healingDone: this.healingTotal,
      teamHpRemainingPct: Math.round((teamHpEnd / teamMax) * 1000) / 10,
      deaths: this.deaths,
      firstActor: this.firstActor,
      allyOrder: this.allyOrder,
      outcome,
      breakdown,
      log: logLines,
      combatants,
      ...(trace ? { trace } : {}),
      encounterHp: this.targetHp,
      statusApplications: this.counters.statusApplications,
      statusTicks: this.counters.statusTicks,
      triggersFired: this.counters.triggersFired,
      minionsSummoned: this.counters.minionsSummoned,
      resurrections: this.counters.resurrections,
      dodges: Math.round(this.counters.dodges),
      crits: this.counters.crits,
      limitNotices: [...this.limitNotices],
      engineStats: {
        actionTypes: { ...this.actionTypeCounts },
        statusesApplied: { ...this.statusAppliedCounts },
        triggers: { ...this.triggerUsageCounts },
        damageByKind: { ...this.damageKindTotals },
      },
      ...(this.clearObjective
        ? {
          waves: this.wavesTotal,
          wavesCleared,
          clearTurns: outcome === 'clear' ? ttk : null,
        }
        : {}),
    };
  }
}

function enemyTargetAlive(b: Battle): boolean {
  // Helper kept outside the class's private surface for inline reachability checks.
  return (b as unknown as { aliveEnemies(): FighterState[] }).aliveEnemies().length > 0;
}

export function simulate(derived: DerivedParty, data: AppData, index: DataIndexes, rngMode: RngMode = 'expected', seedKey = 'atlas', lightweight = false): { metrics: SimMetrics; derived: DerivedParty } {
  const battle = new Battle(derived, data, index, rngMode, `${seedKey}|${rngMode}`, lightweight);
  const metrics = battle.run();
  return { metrics, derived };
}

export function runSimulation(build: Build, data: AppData, index: DataIndexes, options: SimOptions, seedKey = 'atlas'): {
  expected: SimMetrics; best: SimMetrics; worst: SimMetrics; coverage: DerivedParty['coverage']; assumptions: string[]; derived: DerivedParty;
} {
  const derived = deriveParty(build, data, index, options);
  const seed = `${seedKey}|${build.id}|${options.level}|${options.horizon}|${options.scenario}`;
  const expected = simulate(derived, data, index, 'expected', seed).metrics;
  const best = simulate(derived, data, index, 'best', seed).metrics;
  const worst = simulate(derived, data, index, 'worst', seed).metrics;
  const assumptions: string[] = [...ASSUMPTION_LINES];
  const seen = new Set<string>(assumptions);
  const add = (line: string) => {
    if (!line || seen.has(line)) return;
    seen.add(line);
    assumptions.push(line);
  };
  for (const w of derived.resolvedScenario.warnings) add(`Warning: ${w}`);
  for (const w of derived.warnings) add(`Warning: ${w}`);
  for (const u of derived.resolvedScenario.unmodeled) add(`Unmodeled: ${u}`);
  return { expected, best, worst, coverage: derived.coverage, assumptions, derived };
}

import type { AppData, ArtifactMod, ArtifactType, Build, CardSet, Creature, DataIndexes, GemProp, PartySlot, Perk, Relic, Spell, Trait } from '../types';
import { specPerks } from '../build';
import { gemSlotLimitForSlot } from '../gems';
import { personalityBenefitPctFromText, personalityMultipliers, personalityRuleOf } from '../personality';
import { CLASS_PRIMARY_STAT, SIM_CONSTANTS } from './assumptions';
import {
  analyzeArtifactMod, analyzeGemProp, analyzeGenericText, analyzePerk, analyzeRelic, analyzeSpell, analyzeTrait,
  MODELED_STATUSES, summarizeIgnoredText,
  type ArtifactModModel, type BasePassiveModel, type DealtMods, type GemPropModel, type PerkModel, type RelicModel,
  type SimStatus, type SpellModel, type TraitModel,
} from './effects';
import {
  compileModel, coverageEntryFromCompile, mergeCompiledRules, isLegacySpecialModel,
  type AlwaysStatusSpec, type IrBindingRuntime, type ModelCompileResult,
} from './compile';
import {
  cloneRuleMods, createRuleMods, createScopeRuleSet, mergeRuleModsInto, mergeScopeRuleSetInto, getModelIRs,
  type RuleMods, type ScopeRuleSet,
} from './rules';
import { normalizeStatusId, type StatusId } from './statusRegistry';
import { resolveMinion } from './minions';
import { defaultEnemyGems, resolveEnemyArtifactLoadout, shouldAutoAssignEnemyGems } from './enemyLoadout';
import type { EffectIR } from './ir';
import type {
  CoverageEntry, CoverageSummary, ResolvedScenario, ScenarioEnemySpec, SimOptions, StatBlock, StatKey,
} from './types';
import { resolveSimScenario } from './scenarios';

export interface GemRuntime {
  gemIndex: number;
  spell: Spell;
  model: SpellModel;
  tier: number;
  props: GemPropModel[];
  propNames: string[];
  /** Starting/maximum charges for this gem (spell charges + More Charges property). */
  maxCharges?: number;
  /** Static gem-property modifiers scoped to this gem's spell only. */
  rules?: RuleMods;
  /** IR from the raw spell data or parser model, when present. */
  ir?: EffectIR[];
  /** True for battle-only Ethereal copies (e.g. Generous) that disappear after battle. */
  ethereal?: boolean;
  /** Precomputed additive potency bonus from Magnetic/Singular gem properties (0.15/0.50 per step). */
  gemPotencyBonus?: number;
}

export interface ArtifactTriggerRuntime {
  source: string;
  trigger: string; // Attack | Cast | Defend | Provoke | Start of turn
  proc: number; // 0..1
  spell: Spell;
  model: SpellModel;
  ir?: EffectIR[];
}

export interface FighterRuntime {
  side: 'ally' | 'enemy';
  /** Stable per-battle identity used to resolve status sources across waves. */
  uid: string;
  slot: number | null;
  name: string;
  creatureId: string | null;
  family: string;
  klass: string;
  /** Final non-temporary stats after level, personality, gear and passive stat modifiers. */
  stats: StatBlock;
  baseStats: StatBlock;
  maxHp: number;
  traitIds: string[];
  traitModels: TraitModel[];
  gemModels: GemRuntime[];
  artifactType: ArtifactType | null;
  artifactTrigger: ArtifactTriggerRuntime | null;
  artifactLabel: string | null;
  relicLabel: string | null;
  /** Effective combat modifiers after party-wide passives and gear. */
  dealtPct: DealtMods;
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
  missingStats: boolean;
  /** For reporting. */
  traitNames: string[];
  spellGemNames: string[];
  /** Full-engine compiled data (optional additions; existing fields preserved). */
  rules?: RuleMods;
  /** Side-scoped static rule bags aggregated once for this fighter's side. */
  scopeRules?: ScopeRuleSet;
  irBindings?: IrBindingRuntime[];
  runtimeBindings?: IrBindingRuntime[];
  alwaysStatuses?: AlwaysStatusSpec[];
  statusImmunity?: StatusId[];
  statusResistant?: StatusId[];
  initialMinions?: { name: string; stacks: number }[];
  namedFlags?: Record<string, boolean>;
  artifactTypeContrib?: Partial<Record<StatKey, number>>;
  artifactStatContrib?: Partial<Record<StatKey, number>>;
  artifactStatSlotContrib?: Partial<Record<StatKey, number>>;
  artifactProficientBonus?: Partial<Record<StatKey, number>>;
  artifactStatSlotTotal?: number;
  /** Static stat points added after percent scaling (IR modifyStats flat). */
  flatStatBonus?: Partial<Record<StatKey, number>>;
  /** Legal Spell Gem capacity used by the Singular gem property (empty slots = capacity - permanent gems). */
  gemSlotCapacity?: number;
}

export interface PartyPassive {
  source: string;
  ownerSlot: number | null;
  model: BasePassiveModel;
  compiled?: ModelCompileResult;
}

export interface EnemyRuntime extends FighterRuntime {
  side: 'enemy';
  /** Stable identity (wave + slot based). */
  uid: string;
  wave: number;
  waveLabel: string;
  /** 0-based position within its wave. */
  enemyIndex: number;
  isBoss: boolean;
  isProxy: boolean;
  level: number;
  label?: string;
  spec: ScenarioEnemySpec;
}

export interface EnemyWaveRuntime {
  wave: number;
  label: string;
  enemies: EnemyRuntime[];
}

export interface DerivedParty {
  options: SimOptions;
  /** Resolved scenario (levels, objective, warnings, unmodeled notes). */
  resolvedScenario: ResolvedScenario;
  allies: FighterRuntime[];
  /** Derived enemy wave templates for library/custom scenarios (empty for dummy/legacy presets). */
  enemyWaves: EnemyWaveRuntime[];
  /** Flattened enemy templates, in wave/slot order. */
  enemyTemplates: EnemyRuntime[];
  /** Enemy-only coverage (kept separate from player coverage/optimizer scoring). */
  enemyCoverage: CoverageSummary;
  /** Party-wide passive sources: team-wide traits, perks, parsed card effects. */
  partyPassives: PartyPassive[];
  perkModels: { perk: Perk; model: PerkModel; rank: number }[];
  coverage: CoverageSummary;
  /** Average base stat line of all creatures with wiki stats (for preset enemies/dummy benchmarks). */
  avgBase: StatBlock;
  warnings: string[];
  /** Derivation/compilation stats for tests and diagnostics. */
  engineStats?: EngineDerivationStats;
}

export interface EngineDerivationStats {
  irModels: number;
  legacyModels: number;
  clausesExact: number;
  clausesApprox: number;
  clausesUnmodeled: number;
  actionTypes: Record<string, number>;
  statuses: Record<string, number>;
  triggers: Record<string, number>;
  enemyIrModels: number;
  enemyLegacyModels: number;
}

export function summarizeCoverage(entries: CoverageEntry[]): CoverageSummary {
  const modeled = entries.filter((e) => e.modeled).length;
  const total = entries.length;
  const ignoredSet = new Set<string>();
  for (const e of entries) if (!e.modeled) ignoredSet.add(e.name);
  const tierCounts = { exact: 0, approx: 0, unmodeled: 0 };
  const clauseCounts = { exact: 0, approx: 0, unmodeled: 0 };
  let hasClauses = false;
  for (const e of entries) {
    const tier = e.tier ?? (e.modeled ? 'exact' : 'unmodeled');
    tierCounts[tier] += 1;
    if (e.clauses && e.clauses.length > 0) {
      hasClauses = true;
      for (const c of e.clauses) clauseCounts[c.tier] += 1;
    }
  }
  const clauses = hasClauses ? clauseCounts : { ...tierCounts };
  const totalClauses = clauses.exact + clauses.approx + clauses.unmodeled;
  const pctOf = (n: number): number => (totalClauses > 0 ? Math.round((n / totalClauses) * 1000) / 10 : 0);
  return {
    total,
    modeled,
    pct: total ? Math.round((modeled / total) * 100) : 100,
    entries,
    ignored: [...ignoredSet],
    exact: clauses.exact,
    approx: clauses.approx,
    unmodeled: clauses.unmodeled,
    clauses,
    tierCounts,
    exactPct: pctOf(clauses.exact),
    approxPct: pctOf(clauses.approx),
    modeledPct: pctOf(clauses.exact + clauses.approx),
    byTier: tierCounts,
  };
}

/* -------------------------------------------------------------------------- */
/* Compilation helpers                                                        */
/* -------------------------------------------------------------------------- */

const compileCache = new WeakMap<object, Map<string, ModelCompileResult>>();

function cachedCompile(model: unknown, opts: Parameters<typeof compileModel>[1] & { legacyKind?: 'trait' | 'perk' | 'other'; forceIr?: boolean }): ModelCompileResult {
  if (!model || typeof model !== 'object') return compileModel(model, opts);
  const special = !opts.forceIr && isLegacySpecialModel(model, opts.legacyKind ?? 'other');
  const key = JSON.stringify([
    opts.sourceName, opts.teamWide ?? false, opts.doesNotStack ?? false, opts.slotLabel ?? '',
    opts.legacyStatuses?.allies ?? [], opts.legacyStatuses?.enemies ?? [],
    (opts.extraIRs ?? []).length, opts.legacyKind ?? 'other', special, !!opts.forceIr,
  ]);
  let byKey = compileCache.get(model as object);
  if (!byKey) {
    byKey = new Map();
    compileCache.set(model as object, byKey);
  }
  let hit = byKey.get(key);
  if (!hit) {
    const compileOpts = special ? { ...opts, forceLegacyAlwaysStatuses: true } : opts;
    hit = compileModel(model, compileOpts);
    if (special) hit = { ...hit, runtimeBindings: [] };
    byKey.set(key, hit);
  }
  return hit;
}

interface RuntimeAggregate {
  rules: RuleMods;
  bindings: IrBindingRuntime[];
  runtimeBindings: IrBindingRuntime[];
  alwaysStatuses: AlwaysStatusSpec[];
  statusImmunity: StatusId[];
  statusResistant: StatusId[];
  initialMinions: { name: string; stacks: number }[];
  namedFlags: Record<string, boolean>;
  scopedRules: ScopeRuleSet;
  artifactTypePct: Partial<Record<StatKey, number>>;
  artifactSlotBasePct: Partial<Record<StatKey, number>>;
  artifactSlotPct: Partial<Record<StatKey, number>>;
  statFlat: Partial<Record<StatKey, number>>;
  statPctFromIR: Partial<Record<StatKey, number>>;
  dealtFromIR: DealtMods;
  takenLessFromIR: number[];
  extraAttacksFromIR: number;
  barrierFromIR: number;
  spellPotencyFromIR: number;
}

function newRuntimeAggregate(): RuntimeAggregate {
  return {
    rules: createRuleMods(),
    bindings: [],
    runtimeBindings: [],
    alwaysStatuses: [],
    statusImmunity: [],
    statusResistant: [],
    initialMinions: [],
    namedFlags: {},
    scopedRules: createScopeRuleSet(),
    artifactTypePct: {},
    artifactSlotBasePct: {},
    artifactSlotPct: {},
    statFlat: {},
    statPctFromIR: {},
    dealtFromIR: { attack: 0, spell: 0, indirect: 0 },
    takenLessFromIR: [],
    extraAttacksFromIR: 0,
    barrierFromIR: 0,
    spellPotencyFromIR: 0,
  };
}

function addAlwaysUnique(target: AlwaysStatusSpec[], spec: AlwaysStatusSpec): void {
  if (target.some((s) => s.status === spec.status && s.scope === spec.scope && s.sourceName === spec.sourceName)) return;
  target.push(spec);
}

function addCompiledRuntimeToAggregate(agg: RuntimeAggregate, compiled: ModelCompileResult, gemIndex?: number): void {
  const tag = (b: IrBindingRuntime): IrBindingRuntime => (gemIndex != null ? { ...b, gemIndex } : b);
  for (const b of compiled.bindings) agg.bindings.push(tag(b));
  for (const b of compiled.runtimeBindings) agg.runtimeBindings.push(tag(b));
  for (const s of compiled.alwaysStatuses) addAlwaysUnique(agg.alwaysStatuses, s);
  for (const s of compiled.statusImmunity) if (!agg.statusImmunity.includes(s)) agg.statusImmunity.push(s);
  for (const s of compiled.statusResistant) if (!agg.statusResistant.includes(s)) agg.statusResistant.push(s);
  for (const m of compiled.initialMinions) {
    const ex = agg.initialMinions.find((x) => x.name.toLowerCase() === m.name.toLowerCase());
    if (ex) ex.stacks = Math.max(ex.stacks, m.stacks);
    else agg.initialMinions.push({ ...m });
  }
  for (const [k, v] of Object.entries(compiled.namedFlags)) if (v) agg.namedFlags[k] = true;
}

function addCompiledToAggregate(agg: RuntimeAggregate, compiled: ModelCompileResult, includeStaticLegacy = true, includeScoped = true): void {
  mergeRuleModsInto(agg.rules, compiled.rules);
  if (includeScoped) mergeScopeRuleSetInto(agg.scopedRules, compiled.scopedRules);
  addCompiledRuntimeToAggregate(agg, compiled);
  if (includeStaticLegacy && compiled.preferIR) {
    for (const [k, v] of Object.entries(compiled.legacyFromIR.statPct) as [StatKey, number][]) {
      agg.statPctFromIR[k] = (agg.statPctFromIR[k] ?? 0) + (v ?? 0);
    }
    for (const [k, v] of Object.entries(compiled.legacyFromIR.statFlat) as [StatKey, number][]) {
      agg.statFlat[k] = (agg.statFlat[k] ?? 0) + (v ?? 0);
    }
    agg.dealtFromIR.attack += compiled.legacyFromIR.dealtPct.attack;
    agg.dealtFromIR.spell += compiled.legacyFromIR.dealtPct.spell;
    agg.dealtFromIR.indirect += compiled.legacyFromIR.dealtPct.indirect;
    agg.takenLessFromIR.push(...compiled.legacyFromIR.takenLess);
    agg.extraAttacksFromIR += compiled.legacyFromIR.extraAttacks;
    agg.barrierFromIR += compiled.legacyFromIR.barrierPct;
    agg.spellPotencyFromIR += compiled.legacyFromIR.spellPotencyPct;
  }
}

function combineLessInto(list: number[], value: number): void {
  if (value > 0) list.push(Math.min(0.9, value));
}

function addPctMap(target: Partial<Record<StatKey, number>>, source: Partial<Record<StatKey, number>>, factor = 1): void {
  for (const k of Object.keys(source) as StatKey[]) target[k] = (target[k] ?? 0) + (source[k] ?? 0) * factor;
}

function covModel(
  entries: CoverageEntry[],
  kind: CoverageEntry['kind'],
  name: string,
  model: unknown,
  compiled: ModelCompileResult,
  fallback: { modeled: boolean; rules: string[]; ignored?: string },
  slotLabel?: string,
): void {
  entries.push(coverageEntryFromCompile(kind, name, compiled, { ...fallback, slotLabel }));
}

function covPlain(
  entries: CoverageEntry[],
  kind: CoverageEntry['kind'],
  name: string,
  modeled: boolean,
  rules: string[],
  ignored?: string,
  slotLabel?: string,
): void {
  entries.push({ kind, name, modeled, rules, ignored, slotLabel, tier: modeled ? 'exact' : 'unmodeled' });
}

function accumulateDerivationStats(stats: EngineDerivationStats, compiled: ModelCompileResult, enemy = false): void {
  if (compiled.coverage) {
    if (compiled.coverage.modeled) {
      if (enemy) stats.enemyIrModels += 1; else stats.irModels += 1;
    }
    stats.clausesExact += compiled.coverage.exact;
    stats.clausesApprox += compiled.coverage.approx;
    stats.clausesUnmodeled += compiled.coverage.unmodeled;
    for (const c of compiled.coverage.clauses) {
      for (const at of c.actionTypes) stats.actionTypes[at] = (stats.actionTypes[at] ?? 0) + 1;
    }
  } else if (enemy) stats.enemyLegacyModels += 1; else stats.legacyModels += 1;
  for (const b of compiled.bindings) {
    stats.triggers[b.clause.trigger] = (stats.triggers[b.clause.trigger] ?? 0) + 1;
    for (const a of b.clause.actions) {
      if (a.type === 'applyStatus') {
        const id = normalizeStatusId(a.status);
        if (id) stats.statuses[id] = (stats.statuses[id] ?? 0) + 1;
      } else if (a.type === 'applyRandomStatus') {
        const key = `random:${a.pool}`;
        stats.statuses[key] = (stats.statuses[key] ?? 0) + 1;
      }
    }
  }
}

export function averageBaseStats(data: AppData): StatBlock {
  const withStats = data.creatures.filter((c) => c.baseStats);
  const sum: StatBlock = { health: 0, attack: 0, intelligence: 0, defense: 0, speed: 0 };
  for (const c of withStats) {
    const s = c.baseStats!;
    sum.health += s.health; sum.attack += s.attack; sum.intelligence += s.intelligence; sum.defense += s.defense; sum.speed += s.speed;
  }
  const n = Math.max(1, withStats.length);
  return {
    health: sum.health / n, attack: sum.attack / n, intelligence: sum.intelligence / n,
    defense: sum.defense / n, speed: sum.speed / n,
  };
}

export function scaleBaseStats(
  base: StatBlock,
  level: number,
  klass: string,
  optimalPersonality: boolean,
  explicitPersonality?: { boostStat: StatKey; penaltyStat: StatKey } | null,
  personalityBenefitPct = 0,
): StatBlock {
  const mult = personalityMultipliers(base, klass, optimalPersonality, explicitPersonality, personalityBenefitPct);
  return {
    health: level * base.health * mult.health,
    attack: level * base.attack * mult.attack,
    intelligence: level * base.intelligence * mult.intelligence,
    defense: level * base.defense * mult.defense,
    speed: level * base.speed * mult.speed,
  };
}

/**
 * Party-wide "more benefit from their Personalities" bonus (trait/card hook):
 * - Traits such as False Bravado (+100%) do not stack, so the largest equipped trait applies once.
 * - Card tiers such as Calumnier (+3% additive per active tier) add together.
 */
export function partyPersonalityBenefitPct(build: Build, index: DataIndexes): number {
  let traitBonus = 0;
  const seenTraits = new Set<string>();
  const scanTrait = (traitId: string | null | undefined) => {
    if (!traitId || seenTraits.has(traitId)) return;
    seenTraits.add(traitId);
    const t = index.traitById.get(traitId);
    if (!t) return;
    const pct = personalityBenefitPctFromText(t.text);
    if (pct != null) traitBonus = Math.max(traitBonus, pct);
  };
  for (const slot of build.party ?? []) {
    const primary = slot?.creatureId ? index.creatureById.get(slot.creatureId) : null;
    const partner = slot?.fusionId ? index.creatureById.get(slot.fusionId) : null;
    scanTrait(primary?.traitId);
    scanTrait(partner?.traitId);
    scanTrait(slot?.artifactTraitId);
    if (slot?.nether?.enabled) for (const tid of slot.nether.traitIds ?? []) scanTrait(tid);
  }
  let cardBonus = 0;
  for (const [cardId, tierRaw] of Object.entries(build.cardTargets ?? {})) {
    const tier = Math.min(3, Math.max(0, Math.round(tierRaw || 0)));
    if (!tier) continue;
    const card = index.cardById.get(cardId);
    if (!card) continue;
    for (const t of card.tiers.filter((x) => x.tier <= tier)) {
      const pct = personalityBenefitPctFromText(t.text);
      if (pct != null) cardBonus += pct;
    }
  }
  return traitBonus + cardBonus;
}

function addStatPct(target: Partial<Record<StatKey, number>>, source: Partial<Record<StatKey, number>>): void {
  for (const k of Object.keys(source) as StatKey[]) {
    target[k] = (target[k] ?? 0) + (source[k] ?? 0);
  }
}

function addDealt(target: DealtMods, src: DealtMods): void {
  target.attack += src.attack; target.spell += src.spell; target.indirect += src.indirect;
}

function combineLess(list: number[], value: number): void {
  if (value > 0) list.push(Math.min(0.9, value));
}

function mergeStatusLess(target: Partial<Record<SimStatus, number>>, source: Partial<Record<SimStatus, number>>, factor = 1): void {
  for (const key of Object.keys(source) as SimStatus[]) {
    const v = Math.min(0.95, (source[key] ?? 0) * factor);
    if (v <= 0) continue;
    target[key] = 1 - (1 - (target[key] ?? 0)) * (1 - v);
  }
}

interface WorkingFighter {
  runtime: Omit<FighterRuntime, 'stats' | 'dealtPct' | 'takenLessList' | 'statusTakenLess' | 'extraAttacks' | 'barrierPct' | 'spellPotencyPct' | 'attackAppliesStatuses' | 'classStrength' | 'indirectTakenLess' | 'alwaysStrong' | 'attackIntBlend' | 'spellClassPct' | 'offClassSpellPct' | 'canaChance'> & { fused: boolean; fusionId: string | null };
  rawBase: StatBlock;
  /** Explicit slot personality (null = unset, keeps the global Personality baseline toggle). */
  personalityRule: { boostStat: StatKey; penaltyStat: StatKey } | null;
  baseStatPct: Partial<Record<StatKey, number>>;
  ownPassives: { model: BasePassiveModel; compiled: ModelCompileResult }[];
  ownDealt: DealtMods;
  ownTakenLess: number[];
  ownStatusLess: Partial<Record<SimStatus, number>>;
  ownClassStrength: Record<string, number>;
  ownExtraAttacks: number;
  ownBarrierPct: number;
  ownSpellPotencyPct: number;
  ownAttackApplies: SimStatus[];
  agg: RuntimeAggregate;
  /** Artifact-specific percentage contributions populated while processing gear. */
  artifactTypePct: Partial<Record<StatKey, number>>;
  artifactSlotBasePct: Partial<Record<StatKey, number>>;
  artifactSlotPct: Partial<Record<StatKey, number>>;
  /** Legacy/own stat% contributions that are not artifact (for Disarmed/Proficient math). */
  baseStatPctRaw: Partial<Record<StatKey, number>>;
}

function emptyRaw(): StatBlock {
  return { health: 0, attack: 0, intelligence: 0, defense: 0, speed: 0 };
}

function statsFromCreature(c: Creature | null): StatBlock | null {
  if (!c?.baseStats) return null;
  const s = c.baseStats;
  return { health: s.health, attack: s.attack, intelligence: s.intelligence, defense: s.defense, speed: s.speed };
}

function avgStats(a: StatBlock, b: StatBlock): StatBlock {
  return {
    health: Math.floor((a.health + b.health) / 2),
    attack: Math.floor((a.attack + b.attack) / 2),
    intelligence: Math.floor((a.intelligence + b.intelligence) / 2),
    defense: Math.floor((a.defense + b.defense) / 2),
    speed: Math.floor((a.speed + b.speed) / 2),
  };
}

const STAT_WORD: Record<string, StatKey> = {
  health: 'health', attack: 'attack', intelligence: 'intelligence', defense: 'defense', speed: 'speed',
};

/* -------------------------------------------------------------------------- */
/* Enemy derivation                                                           */
/* -------------------------------------------------------------------------- */

interface EnemyDerivation {
  waves: EnemyWaveRuntime[];
  templates: EnemyRuntime[];
  coverage: CoverageSummary;
  warnings: string[];
  stats?: EngineDerivationStats;
}

interface EnemyWorking {
  spec: ScenarioEnemySpec;
  name: string;
  family: string;
  klass: string;
  rawBase: StatBlock;
  isBoss: boolean;
  isProxy: boolean;
  level: number;
  statScale: number;
  enemyIndex: number;
  traitIds: string[];
  traitModels: TraitModel[];
  traitCompileds: ModelCompileResult[];
  traitNames: string[];
  gemModels: GemRuntime[];
  spellGemNames: string[];
  fusionId: string | null;
  agg: RuntimeAggregate;
  gemPropCompileds: ModelCompileResult[];
}

const enemyDerivationCache = new WeakMap<object, Map<string, EnemyDerivation>>();

function enemyScenarioKey(resolved: ResolvedScenario): string {
  const def = resolved.scenarioDef;
  return JSON.stringify({
    kind: resolved.kind,
    id: resolved.id,
    category: resolved.category ?? def?.category,
    enemyLevel: resolved.enemyLevel,
    realmDepth: resolved.realmDepth,
    instability: resolved.instability?.level ?? 0,
    waves: resolved.waves,
    scenarioMechanics: def
      ? {
          traitId: def.traitId ?? null,
          traitName: def.traitName ?? null,
          traitText: def.traitText ?? null,
          gateModifiers: def.gateModifiers ?? null,
          masteryTraitId: def.masteryTraitId ?? null,
          masteryTraitName: def.masteryTraitName ?? null,
          raceChangeTraitIds: def.raceChangeTraitIds ?? null,
          offRaceGuests: def.offRaceGuests ?? null,
          duplicateCreatureIds: def.duplicateCreatureIds ?? null,
        }
      : null,
  });
}

function clampEnemyLevel(v: unknown, fallback: number): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  if (!Number.isFinite(n)) return Math.max(1, Math.min(100000, Math.round(fallback)));
  return Math.max(1, Math.min(100000, Math.round(n)));
}

function clampStatScale(v: unknown): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  if (!Number.isFinite(n) || n <= 0) return 1;
  return Math.max(0.01, Math.min(100, n));
}

function emptyDerivation(): EnemyDerivation {
  return {
    waves: [], templates: [], coverage: summarizeCoverage([]), warnings: [],
    stats: {
      irModels: 0, legacyModels: 0, clausesExact: 0, clausesApprox: 0, clausesUnmodeled: 0,
      actionTypes: {}, statuses: {}, triggers: {}, enemyIrModels: 0, enemyLegacyModels: 0,
    },
  };
}

function synthesizeGateChallengeTrait(def: NonNullable<ResolvedScenario['scenarioDef']>): Trait | null {
  const text = typeof def.traitText === 'string' ? def.traitText.trim() : '';
  if (!text) return null;
  const name = typeof def.traitName === 'string' && def.traitName.trim()
    ? def.traitName.trim()
    : 'Gate of the Gods challenge trait';
  const id = typeof def.traitId === 'string' && def.traitId.trim()
    ? def.traitId.trim()
    : `gotg:${def.id.replace(/^gate:/, '')}`;
  return {
    id,
    name,
    text,
    textConfidence: 'verified',
    class: '',
    family: '',
    creature: 'Gate of the Gods',
    materialName: '',
    materialId: '',
    slots: [],
    doesNotStack: /does not stack/i.test(text),
    tags: { triggers: ['passive'] },
    acquisition: [],
  };
}

function deriveEnemyForces(resolved: ResolvedScenario, index: DataIndexes, data?: AppData): EnemyDerivation {
  const entries: CoverageEntry[] = [];
  const warnings: string[] = [];
  const estats: EngineDerivationStats = {
    irModels: 0, legacyModels: 0, clausesExact: 0, clausesApprox: 0, clausesUnmodeled: 0,
    actionTypes: {}, statuses: {}, triggers: {}, enemyIrModels: 0, enemyLegacyModels: 0,
  };
  const cov = (kind: CoverageEntry['kind'], name: string, modeled: boolean, rules: string[], ignored?: string, slotLabel?: string) => {
    covPlain(entries, kind, name, modeled, rules, ignored, slotLabel);
  };
  const scenarioDef = resolved.scenarioDef;
  const scenarioCategory = scenarioDef?.category ?? resolved.category;
  const isGateScenario = scenarioCategory === 'gate';
  const isMasterScenario = scenarioCategory === 'master';

  const gateRawPct = isGateScenario
    ? (scenarioDef?.gateModifiers?.indirectDamageReductionPct ?? data?.scenarios?.meta?.gateModifiers?.indirectDamageReductionPct)
    : undefined;
  const gateIndirectReductionPct = typeof gateRawPct === 'number' && Number.isFinite(gateRawPct)
    ? Math.max(0, Math.min(95, gateRawPct))
    : 0;
  const gateIndirectTakenLess = Math.min(0.95, gateIndirectReductionPct / 100);
  if (gateIndirectReductionPct > 0) {
    cov('trait', `Gate of the Gods: ${gateIndirectReductionPct}% indirect damage reduction`, true, [
      `Applied to every Gate enemy as ${gateIndirectReductionPct}% incoming indirect damage reduction (combines multiplicatively with trait reductions via 1-(1-a)(1-b), capped at 95% by the engine).`,
      'Documented wiki Gate modifier (gateModifiers.indirectDamageReductionPct).',
    ]);
  }
  const gateChallengeTrait = isGateScenario && scenarioDef ? synthesizeGateChallengeTrait(scenarioDef) : null;

  const masteryTraitId = isMasterScenario && typeof scenarioDef?.masteryTraitId === 'string'
    ? scenarioDef.masteryTraitId.trim()
    : '';
  const masteryTrait = masteryTraitId ? index.traitById.get(masteryTraitId) : undefined;
  const masteryFamily = masteryTrait
    ? (masteryTrait.family?.trim() || masteryTrait.tags?.families?.[0]?.trim() || '')
    : '';
  if (isMasterScenario && masteryTraitId && !masteryTrait) {
    cov('trait', `Master scenario: mastery trait ${masteryTraitId} not found`, false, [],
      `Unknown mastery trait id ${masteryTraitId}; mastery aura and family override were not applied.`);
    warnings.push(`Master scenario "${resolved.name}": unknown mastery trait id ${masteryTraitId}; ignored.`);
  }
  if (isMasterScenario && masteryTrait) {
    const offRaceGuests = scenarioDef?.offRaceGuests?.length ?? 0;
    const duplicateGroups = scenarioDef?.duplicateCreatureIds?.length ?? 0;
    cov('trait', `Master scenario: ${masteryTrait.name}`, true, [
      masteryFamily
        ? `Mastery trait added to every enemy; effective family/race set to ${masteryFamily} for every enemy in the wave${offRaceGuests > 0 ? ` (including ${offRaceGuests} off-race guest creature${offRaceGuests === 1 ? '' : 's'} kept from the fixed template)` : ''}.`
        : 'Mastery trait added to every enemy; the trait has no family field, so enemy families were not overridden.',
      'Mastery aura is applied once per wave as a team-wide passive; duplicate creature ids from the template are preserved.',
      ...(duplicateGroups > 0 ? [`Fixed template repeats ${duplicateGroups} creature id${duplicateGroups === 1 ? '' : 's'}; duplicate entries remain separate enemies.`] : []),
    ]);
  }

  const wavesOut: EnemyWaveRuntime[] = [];
  const templates: EnemyRuntime[] = [];
  const resolvedWaves = Array.isArray(resolved.waves) ? resolved.waves : [];

  for (let w = 0; w < resolvedWaves.length; w += 1) {
    const specs = Array.isArray(resolvedWaves[w]) ? resolvedWaves[w] : [];
    const waveNumber = w + 1;
    const waveLabel = `Wave ${waveNumber}`;
    const working: EnemyWorking[] = [];

    for (let sIdx = 0; sIdx < specs.length; sIdx += 1) {
      const spec = specs[sIdx];
      if (!spec || typeof spec !== 'object') continue;
      const enemyNumber = sIdx + 1;
      const slotLabel = `${waveLabel} · Enemy ${enemyNumber}`;
      const rawLevel = spec.level;
      const level = rawLevel != null ? clampEnemyLevel(rawLevel, resolved.enemyLevel) : Math.max(1, Math.min(100000, Math.round(resolved.enemyLevel)));
      const statScale = clampStatScale(spec.statScale);
      const isBoss = spec.isBoss === true;
      const isProxy = !!spec.proxyStats;
      const fusionId = typeof spec.fusionId === 'string' && spec.fusionId.trim() ? spec.fusionId.trim() : null;

      let primary: Creature | undefined;
      let partner: Creature | undefined;
      let name: string;
      let family: string;
      let klass: string;
      let rawBase: StatBlock;

      if (isProxy) {
        const ps = spec.proxyStats!;
        rawBase = {
          health: Number.isFinite(Number(ps.health)) ? Math.max(0, Number(ps.health)) : 0,
          attack: Number.isFinite(Number(ps.attack)) ? Math.max(0, Number(ps.attack)) : 0,
          intelligence: Number.isFinite(Number(ps.intelligence)) ? Math.max(0, Number(ps.intelligence)) : 0,
          defense: Number.isFinite(Number(ps.defense)) ? Math.max(0, Number(ps.defense)) : 0,
          speed: Number.isFinite(Number(ps.speed)) ? Math.max(0, Number(ps.speed)) : 0,
        };
        primary = spec.creatureId ? index.creatureById.get(spec.creatureId) : undefined;
        partner = fusionId ? index.creatureById.get(fusionId) : undefined;
        klass = typeof spec.proxyClass === 'string' && spec.proxyClass.trim() ? spec.proxyClass.trim() : 'Chaos';
        name = (typeof spec.label === 'string' && spec.label.trim()) || primary?.name || `Enemy ${enemyNumber}`;
        family = primary?.family || primary?.race || '';
        cov('fusion', `Proxy stats: ${name}`, false, [
          `Proxy base stats used (health ${rawBase.health}, attack ${rawBase.attack}, intelligence ${rawBase.intelligence}, defense ${rawBase.defense}, speed ${rawBase.speed}), scaled at enemy level ${level} as class ${klass}.`,
          'Proxy/god stats are approximations and are not documented wiki creature stats.',
        ], 'Proxy enemy stats are approximations, not data-backed wiki stats.', slotLabel);
        warnings.push(`${slotLabel} (${name}): proxy enemy stats are approximations, not documented wiki data.`);
      } else {
        primary = spec.creatureId ? index.creatureById.get(spec.creatureId) : undefined;
        if (!primary) {
          cov('fusion', `Missing enemy: ${spec.creatureId ?? '(no creature)'}`, false, [],
            'Creature id missing/not found in the data snapshot; enemy dropped (no average stat line substituted).', slotLabel);
          warnings.push(`${slotLabel}: missing creature ${spec.creatureId ?? '(none)'} (not found); enemy dropped.`);
          continue;
        }
        const sA = statsFromCreature(primary);
        if (!sA) {
          cov('fusion', `Missing enemy stats: ${primary.name}`, false, [],
            'Creature has missing wiki base stats; enemy dropped (no average stat line substituted).', slotLabel);
          warnings.push(`${slotLabel}: missing base stats for ${primary.name}; enemy dropped.`);
          continue;
        }
        let raw = sA;
        if (fusionId) {
          partner = index.creatureById.get(fusionId);
          const sB = statsFromCreature(partner ?? null);
          if (!partner || !sB) {
            cov('fusion', `Missing fusion partner: ${fusionId} (${primary.name})`, false, [],
              'Fusion partner is missing or has missing wiki base stats; enemy dropped (no substituted average).', slotLabel);
            warnings.push(`${slotLabel}: missing fusion partner ${fusionId} for ${primary.name} (or missing base stats); enemy dropped.`);
            continue;
          }
          raw = avgStats(sA, sB);
        }
        klass = partner?.klass || primary.klass || '';
        name = (typeof spec.label === 'string' && spec.label.trim()) || primary.name;
        family = primary.family || primary.race || '';
        rawBase = raw;
      }

      // Master scenario: the mastery aura also changes every enemy's effective race/family.
      if (isMasterScenario && masteryTrait && masteryFamily) family = masteryFamily;

      const traitModels: TraitModel[] = [];
      const traitCompileds: ModelCompileResult[] = [];
      const traitIds: string[] = [];
      const traitNames: string[] = [];
      const agg = newRuntimeAggregate();
      const seenTraits = new Set<string>();
      const addTraitModel = (
        trait: Trait | undefined,
        traitIdKey: string | null | undefined,
        sourceLabel: string,
        note?: string,
        opts?: { forceTeamWide?: boolean; forceIr?: boolean },
      ) => {
        const key = trait?.id || (typeof traitIdKey === 'string' ? traitIdKey.trim() : '');
        if (!key || seenTraits.has(key)) return;
        if (!trait) {
          seenTraits.add(key);
          cov('trait', `${name}: ${sourceLabel} trait ${key} not found`, false, [],
            `Unknown trait id ${key}; ignored for this enemy.`, slotLabel);
          warnings.push(`${slotLabel} (${name}): unknown trait id ${key}; ignored.`);
          return;
        }
        seenTraits.add(key);
        const analyzed = analyzeTrait(trait);
        const model = opts?.forceTeamWide && !analyzed.teamWide ? { ...analyzed, teamWide: true } : analyzed;
        const compiled = cachedCompile(model, {
          sourceName: `Trait: ${trait.name}`,
          teamWide: model.teamWide,
          doesNotStack: model.doesNotStack,
          slotLabel,
          legacyStatuses: { allies: model.startAlliesStatuses, enemies: model.startEnemyStatuses },
          extraIRs: getModelIRs(trait),
          legacyKind: 'trait',
          ...(opts?.forceIr ? { forceIr: true } : {}),
        });
        traitModels.push(model);
        traitCompileds.push(compiled);
        traitIds.push(trait.id);
        traitNames.push(trait.name);
        accumulateDerivationStats(estats, compiled, true);
        if (!model.teamWide) addCompiledToAggregate(agg, compiled);
        const rules = note ? [...model.rules, note] : model.rules;
        covModel(entries, 'trait', `${name}: ${trait.name}`, model, compiled, {
          modeled: model.modeled, rules, ignored: model.ignored,
        }, slotLabel);
      };
      const addTraitById = (traitId: string | null | undefined, sourceLabel: string, note?: string) => {
        if (!traitId || seenTraits.has(traitId)) return;
        addTraitModel(index.traitById.get(traitId), traitId, sourceLabel, note);
      };

      addTraitById(primary?.traitId, 'Innate');
      if (partner) addTraitById(partner.traitId, 'Fused');
      for (const tid of spec.traitIds ?? []) addTraitById(tid, 'Extra');
      if (isGateScenario && gateChallengeTrait && (isProxy || isBoss)) {
        addTraitModel(
          gateChallengeTrait,
          gateChallengeTrait.id,
          'Gate challenge',
          `Gate of the Gods challenge trait attached to the proxy god enemy and parsed into effect IR; unmodeled clauses are reported in coverage.`,
          { forceIr: true },
        );
      }
      if (isMasterScenario && masteryTrait) {
        addTraitModel(
          masteryTrait,
          masteryTrait.id,
          'Mastery',
          `Master scenario: effective family/race set to ${masteryFamily || '(trait family)'}; mastery aura applied once per wave as a team-wide passive.`,
          { forceTeamWide: true, forceIr: true },
        );
      }

      // Spell Gems: explicit spec gems win; otherwise a fair modeled class-legal loadout
      // (up to 3 property-less tier-15 damaging gems) is auto-assigned. Class mismatch on
      // explicit custom gems is allowed (class modifier uses the spell class).
      const gemModels: GemRuntime[] = [];
      const spellGemNames: string[] = [];
      const explicitGems = Array.isArray(spec.gems) ? spec.gems : [];
      const autoGems = data && shouldAutoAssignEnemyGems(explicitGems) ? defaultEnemyGems(klass, data) : [];
      const rawGems = autoGems.length > 0 ? autoGems : explicitGems;
      if (autoGems.length > 0) {
        cov('spell', `${name}: Modeled enemy Spell Gems (${autoGems.length} class-legal, tier 15, no properties)`, true, [
          `Auto-assigned ${autoGems.length} class-legal property-less tier-15 damaging Spell Gems for ${klass || 'unknown'} class (enemy gems in game are class-appropriate; exact count/tier is a labeled model).`,
          `Spells: ${autoGems.map((g) => index.spellById.get(g.spellId)?.name ?? g.spellId).join(', ')}.`,
        ], undefined, slotLabel);
      }
      for (let gi = 0; gi < rawGems.length; gi += 1) {
        const gem = rawGems[gi];
        if (!gem || typeof gem !== 'object' || typeof gem.spellId !== 'string' || !gem.spellId) continue;
        const rawTier = Number(gem.tier);
        let tierClamped = false;
        let tier = Number.isFinite(rawTier) ? Math.round(rawTier) : 1;
        if (!Number.isFinite(rawTier) || tier < 1 || tier > 15) {
          tier = Number.isFinite(tier) ? Math.max(1, Math.min(15, tier)) : 1;
          tierClamped = true;
        }
        const spell = index.spellById.get(gem.spellId);
        if (!spell) {
          cov('spell', `${name}: Gem ${gi + 1} unknown spell ${gem.spellId}`, false, [],
            `Unknown spell id ${gem.spellId}; gem ignored.`, slotLabel);
          warnings.push(`${slotLabel} (${name}): unknown spell gem id ${gem.spellId}; ignored.`);
          continue;
        }
        const props: GemPropModel[] = [];
        const propNames: string[] = [];
        const gemModelIndex = gemModels.length;
        const gemRules = createRuleMods();
        let moreChargesProps = 0;
        for (const pid of (gem.propertyIds ?? []).filter(Boolean) as string[]) {
          const prop: GemProp | undefined = index.gemPropById.get(pid);
          if (!prop) {
            cov('gem-prop', `${name}: Gem ${gi + 1} unknown property ${pid}`, false, [],
              `Unknown gem property id ${pid}; ignored.`, slotLabel);
            warnings.push(`${slotLabel} (${name}): unknown gem property id ${pid}; ignored.`);
            continue;
          }
          const pm = analyzeGemProp(prop, tier);
          props.push(pm);
          propNames.push(prop.name);
          if (prop.key === 'MORECHARGES') moreChargesProps += 1;
          const pcomp = cachedCompile(pm, {
            sourceName: `Gem Property: ${prop.name}`,
            teamWide: false,
            slotLabel,
            extraIRs: getModelIRs(prop),
          });
          if (!isLegacyTierScaledGemProp(pm)) {
            mergeRuleModsInto(gemRules, gemScopedRulesFromCompile(pm, pcomp));
            // Static gem-property rules stay on the gem; bindings/triggers are tagged with its index.
            if (prop.key !== 'MORECHARGES') addCompiledRuntimeToAggregate(agg, pcomp, gemModelIndex);
          }
          accumulateDerivationStats(estats, pcomp, true);
          covModel(entries, 'gem-prop', `${name}: Gem ${gi + 1} property: ${prop.name}`, pm, pcomp, {
            modeled: pm.modeled, rules: pm.rules, ignored: pm.ignored,
          }, slotLabel);
        }
        const sm = analyzeSpell(spell);
        const spellCompiled = cachedCompile(sm, {
          sourceName: `Spell: ${spell.name}`,
          teamWide: false,
          slotLabel,
          extraIRs: getModelIRs(spell),
        });
        accumulateDerivationStats(estats, spellCompiled, true);
        const rules = [...sm.rules];
        if (tierClamped) rules.push(`Tier clamped to ${tier} (valid range 1..15)`);
        if (spell.klass && klass && spell.klass !== klass) {
          rules.push(`Off-class enemy gem allowed; damage uses the spell's ${spell.klass} class`);
        }
        const gemIndex = gemModels.length;
        const rawSpellIRs = getModelIRs(spell);
        const spellIRs = rawSpellIRs.length > 0 ? rawSpellIRs : getModelIRs(sm);
        const maxCharges = gemMaxCharges(spell, tier, moreChargesProps);
        gemModels.push({ gemIndex, spell, model: sm, tier, props, propNames, maxCharges, rules: gemRules, ...(spellIRs.length ? { ir: spellIRs } : {}) });
        spellGemNames.push(spell.name);
        covModel(entries, 'spell', `${name}: Gem ${gi + 1}: ${spell.name} (tier ${tier})`, sm, spellCompiled, {
          modeled: sm.modeled, rules, ignored: sm.ignored,
        }, slotLabel);
      }

      working.push({
        spec, name, family, klass, rawBase, isBoss, isProxy, level, statScale, enemyIndex: sIdx,
        traitIds, traitModels, traitCompileds, traitNames, gemModels, spellGemNames, fusionId, agg, gemPropCompileds: [],
      });
    }

    if (working.length === 0) continue;
    const waveIndex = wavesOut.length;
    const effectiveWaveLabel = `Wave ${waveNumber}`;

    // Enemy-side team-wide passives are scoped to the wave that owns them.
    // Non-stacking team-wide traits apply at most once per wave, even if multiple enemies carry the trait.
    const teamPassives: { model: BasePassiveModel; compiled: ModelCompileResult }[] = [];
    const seenWaveNoStackTraitIds = new Set<string>();
    for (const w of working) {
      for (let ti = 0; ti < w.traitModels.length; ti += 1) {
        const m = w.traitModels[ti]!;
        const isMasteryAura = !!masteryTrait && m.traitId === masteryTrait.id;
        if (!m.teamWide && !isMasteryAura) continue;
        if (m.doesNotStack || isMasteryAura) {
          const key = m.traitId ?? m.name;
          if (seenWaveNoStackTraitIds.has(key)) continue;
          seenWaveNoStackTraitIds.add(key);
        }
        teamPassives.push({ model: m, compiled: w.traitCompileds[ti]! });
      }
    }
    // Team-wide compiled effects apply to every enemy in the wave.
    for (const w of working) {
      for (const tp of teamPassives) addCompiledToAggregate(w.agg, tp.compiled, true, false);
    }
    // Side-scoped static rules are aggregated once per wave (non-team-wide sources + team passives once).
    const waveScope = createScopeRuleSet();
    for (const w of working) mergeScopeRuleSetInto(waveScope, w.agg.scopedRules);
    for (const tp of teamPassives) mergeScopeRuleSetInto(waveScope, tp.compiled.scopedRules);
    const classGemCounts: Record<string, number> = {};
    for (const w of working) for (const g of w.gemModels) classGemCounts[g.spell.klass] = (classGemCounts[g.spell.klass] ?? 0) + 1;
    const allWaveFamily = (race: string) => working.length > 0 && working.every((w) => w.family.toLowerCase() === race.trim().toLowerCase());
    const enemies: EnemyRuntime[] = [];

    for (const w of working) {
      const statPct: Partial<Record<StatKey, number>> = {};
      const dealt: DealtMods = { attack: 0, spell: 0, indirect: 0 };
      const takenLess: number[] = [];
      const statusLess: Partial<Record<SimStatus, number>> = {};
      const classStrength: Record<string, number> = {};
      let extraAttacks = 0;
      let barrierPct = 0;
      let spellPotency = 0;
      const attackApplies: SimStatus[] = [];
      let indirectTakenLess = gateIndirectTakenLess;
      let alwaysStrong = false;
      let attackIntBlend = 0;
      const spellClassPct: Record<string, number> = {};
      let offClassSpellPct = 0;
      let canaChance = 0;
      let extraAttacksPerFusionMatch = 0;

      const addPassive = (m: BasePassiveModel, compiled?: ModelCompileResult) => {
        if (m.conditionAllRace && !allWaveFamily(m.conditionAllRace)) return;
        void compiled;
        addStatPct(statPct, m.statPct);
        addDealt(dealt, m.dealtPct);
        combineLess(takenLess, m.takenLessPct);
        mergeStatusLess(statusLess, m.statusTakenLess);
        extraAttacks += m.extraAttacks;
        barrierPct += m.barrierPct;
        spellPotency += m.spellPotencyPct;
        for (const s of m.attackAppliesStatuses) if (!attackApplies.includes(s)) attackApplies.push(s);
        indirectTakenLess = 1 - (1 - indirectTakenLess) * (1 - Math.min(0.95, m.indirectTakenLessPct));
        if (m.alwaysStrong) alwaysStrong = true;
        if (m.attackIntBlend > attackIntBlend) attackIntBlend = m.attackIntBlend;
        for (const [k, v] of Object.entries(m.spellClassPct)) spellClassPct[k] = (spellClassPct[k] ?? 0) + (v ?? 0);
        offClassSpellPct += m.offClassSpellPct;
        canaChance = Math.max(canaChance, m.canaChance);
        extraAttacksPerFusionMatch += m.extraAttacksPerFusionMatch;
        if (m.divineFormPct > 0 && w.fusionId) {
          const primaryStat = CLASS_PRIMARY_STAT[w.klass] ?? 'attack';
          addStatPct(statPct, { [primaryStat]: m.divineFormPct } as Partial<Record<StatKey, number>>);
        }
        for (const ip of m.intPerGemClass) {
          const count = classGemCounts[ip.klass] ?? 0;
          if (count > 0) addStatPct(statPct, { intelligence: count * ip.pct });
        }
      };
      for (let ti = 0; ti < w.traitModels.length; ti += 1) {
        const m = w.traitModels[ti]!;
        if (!m.teamWide) addPassive(m, w.traitCompileds[ti]);
      }
      for (const tp of teamPassives) addPassive(tp.model, tp.compiled);
      // Merge IR static legacy contributions aggregated onto this enemy.
      addStatPct(statPct, w.agg.statPctFromIR);
      addDealt(dealt, w.agg.dealtFromIR);
      for (const v of w.agg.takenLessFromIR) combineLess(takenLess, v);
      extraAttacks += w.agg.extraAttacksFromIR;
      barrierPct += w.agg.barrierFromIR;
      spellPotency += w.agg.spellPotencyFromIR;

      if (extraAttacksPerFusionMatch > 0 && w.fusionId) {
        const same = working.filter((o) => o !== w && o.fusionId === w.fusionId).length;
        extraAttacks += Math.min(6, extraAttacksPerFusionMatch * same);
      }

      // Modeled fair enemy artifact loadout: class artifact at a Realm-Depth-scaled tier with
      // unlocked stat/trick slots (T50 with all slots at high depth). No relics/cards/guilds/nether.
      const loadout = data
        ? resolveEnemyArtifactLoadout({
          klass: w.klass,
          realmDepth: resolved.realmDepth,
          category: scenarioCategory ?? null,
          explicitTier: w.spec.artifactTier ?? null,
          data,
          index,
        })
        : null;
      if (loadout) {
        addStatPct(statPct, loadout.statPct);
        addDealt(dealt, loadout.dealtPct);
        combineLess(takenLess, loadout.takenLessPct);
        cov('artifact-type', `${w.name}: Modeled enemy artifact (${loadout.label})`, true, loadout.rules, undefined, `Wave ${waveIndex + 1} · Enemy ${w.enemyIndex + 1}`);
      }

      const scaled = scaleBaseStats(w.rawBase, w.level, w.klass, false);
      const boss = w.isBoss ? { health: 25, attack: 1.25, intelligence: 1.25, defense: 1.15, speed: 0.9 } : { health: 1, attack: 1, intelligence: 1, defense: 1, speed: 1 };
      const safeStat = (v: number, min: number): number => (Number.isFinite(v) ? Math.max(min, Math.round(v)) : min);
      const flat = w.agg.statFlat;
      const stats: StatBlock = {
        health: safeStat((scaled.health * (1 + (statPct.health ?? 0)) + (flat.health ?? 0)) * w.statScale * boss.health, 1),
        attack: safeStat((scaled.attack * (1 + (statPct.attack ?? 0)) + (flat.attack ?? 0)) * w.statScale * boss.attack, 1),
        intelligence: safeStat((scaled.intelligence * (1 + (statPct.intelligence ?? 0)) + (flat.intelligence ?? 0)) * w.statScale * boss.intelligence, 1),
        defense: safeStat((scaled.defense * (1 + (statPct.defense ?? 0)) + (flat.defense ?? 0)) * w.statScale * boss.defense, 0),
        speed: safeStat((scaled.speed * (1 + (statPct.speed ?? 0)) + (flat.speed ?? 0)) * w.statScale * boss.speed, 1),
      };
      const uid = `enemy:w${waveIndex}:s${w.enemyIndex}:${w.spec.creatureId ?? (w.isProxy ? 'proxy' : 'none')}`;
      const enemy: EnemyRuntime = {
        side: 'enemy', uid, slot: w.enemyIndex, name: w.name, creatureId: w.spec.creatureId ?? null, family: w.family, klass: w.klass,
        stats, baseStats: w.rawBase, maxHp: stats.health, traitIds: w.traitIds, traitModels: w.traitModels, gemModels: w.gemModels,
        artifactType: loadout?.type ?? null, artifactTrigger: null, artifactLabel: loadout?.label ?? null, relicLabel: null,
        dealtPct: dealt, takenLessList: takenLess, statusTakenLess: statusLess,
        extraAttacks: Math.min(6, extraAttacks), barrierPct: Math.min(10, barrierPct), spellPotencyPct: Math.min(10, spellPotency),
        attackAppliesStatuses: attackApplies, classStrength, indirectTakenLess: Math.min(0.95, indirectTakenLess), alwaysStrong, attackIntBlend,
        spellClassPct, offClassSpellPct, canaChance, missingStats: false,
        traitNames: w.traitNames, spellGemNames: w.spellGemNames,
        wave: waveIndex, waveLabel: effectiveWaveLabel, enemyIndex: w.enemyIndex, isBoss: w.isBoss, isProxy: w.isProxy,
        level: w.level, label: w.name, spec: w.spec,
        rules: w.agg.rules,
        scopeRules: waveScope,
        irBindings: w.agg.bindings,
        runtimeBindings: w.agg.runtimeBindings,
        alwaysStatuses: w.agg.alwaysStatuses,
        statusImmunity: w.agg.statusImmunity,
        statusResistant: w.agg.statusResistant,
        initialMinions: w.agg.initialMinions,
        namedFlags: w.agg.namedFlags,
        // status modifiers from IR are additive into legacy fields already; also keep rules bag
      };
      enemies.push(enemy);
      templates.push(enemy);
    }
    wavesOut.push({ wave: waveIndex, label: effectiveWaveLabel, enemies });
  }

  return {
    waves: wavesOut,
    templates,
    coverage: summarizeCoverage(entries),
    warnings,
    stats: estats,
  };
}

function deriveEnemyForcesCached(resolved: ResolvedScenario, data: AppData, index: DataIndexes): EnemyDerivation {
  if (resolved.kind !== 'library' && resolved.kind !== 'custom') return emptyDerivation();
  if (!Array.isArray(resolved.waves) || resolved.waves.length === 0) return emptyDerivation();
  const key = enemyScenarioKey(resolved);
  let perData = enemyDerivationCache.get(data as object);
  if (!perData) {
    perData = new Map<string, EnemyDerivation>();
    enemyDerivationCache.set(data as object, perData);
  }
  const cached = perData.get(key);
  if (cached) return cached;
  const derived = deriveEnemyForces(resolved, index, data);
  perData.set(key, derived);
  return derived;
}

/**
 * Static rules from a gem property apply only while its socketed gem's spell resolves.
 * Damage/penetration properties are applied by the per-gem tier-scaled damage path instead.
 */
function gemScopedRulesFromCompile(pm: GemPropModel, compiled: ModelCompileResult): RuleMods {
  const rules = cloneRuleMods(compiled.rules);
  if (pm.damagePct != null) {
    rules.damageDealtMult = 1;
    rules.damageDealtKindMult = { attack: 1, spell: 1, indirect: 1 };
  }
  if (pm.defensePenPct != null) rules.spellIgnoreDefense = 0;
  // Static spell potency was mapped to legacy fields during compilation; move it onto the gem rule bag.
  const legacyPotency = compiled.legacyFromIR?.spellPotencyPct ?? 0;
  if (legacyPotency !== 0) rules.spellPotencyMult *= Math.max(0, 1 + legacyPotency);
  // Generic "targeting" flag from the parser is not a cannot-be-targeted flag for gem properties.
  if (rules.flags.cannotBeTargeted) delete rules.flags.cannotBeTargeted;
  return rules;
}

/** Starting/maximum charges for a socketed gem: spell charges scaled by "More Charges" properties (+1% per tier each). */
function gemMaxCharges(spell: Spell, tier: number, moreChargesProps: number): number {
  const base = Math.max(1, Math.round(Number(spell.charges) || 15));
  if (!(moreChargesProps > 0)) return base;
  const pct = moreChargesProps * 0.01 * Math.max(1, Math.min(15, Math.round(tier) || 1));
  return Math.max(1, Math.round(base * (1 + pct)));
}

/** Damage/penetration gem properties are applied per-tier on the gem's spell by the engine legacy path. */
function isLegacyTierScaledGemProp(pm: GemPropModel): boolean {
  return pm.damagePct != null || pm.defensePenPct != null;
}

export function deriveParty(build: Build, data: AppData, index: DataIndexes, options: SimOptions): DerivedParty {
  const entries: CoverageEntry[] = [];
  const warnings: string[] = [];
  const avgBase = averageBaseStats(data);
  let resolvedScenario = resolveSimScenario(options, data, index);
  let enemyDerivation = deriveEnemyForcesCached(resolvedScenario, data, index);
  if ((resolvedScenario.kind === 'library' || resolvedScenario.kind === 'custom') && enemyDerivation.waves.length === 0) {
    const fallbackWarning = `No simulatable enemies could be derived for "${resolvedScenario.name}"; using the training dummy instead.`;
    resolvedScenario = {
      ...resolvedScenario,
      kind: 'fallback-dummy',
      objective: 'dummy',
      enemyLevel: resolvedScenario.allyLevel,
      warnings: [...resolvedScenario.warnings, fallbackWarning],
      profileOnly: resolvedScenario.profileOnly,
    };
    enemyDerivation = {
      waves: [],
      templates: [],
      coverage: enemyDerivation.coverage,
      warnings: enemyDerivation.warnings,
    };
    warnings.push(fallbackWarning);
  }
  warnings.push(...enemyDerivation.warnings);

  const cov = (kind: CoverageEntry['kind'], name: string, modeled: boolean, rules: string[], ignored?: string, slotLabel?: string) => {
    covPlain(entries, kind, name, modeled, rules, ignored, slotLabel);
  };
  const estats: EngineDerivationStats = {
    irModels: enemyDerivation.stats?.enemyIrModels ?? 0,
    legacyModels: 0,
    clausesExact: enemyDerivation.stats?.clausesExact ?? 0,
    clausesApprox: enemyDerivation.stats?.clausesApprox ?? 0,
    clausesUnmodeled: enemyDerivation.stats?.clausesUnmodeled ?? 0,
    actionTypes: { ...(enemyDerivation.stats?.actionTypes ?? {}) },
    statuses: { ...(enemyDerivation.stats?.statuses ?? {}) },
    triggers: { ...(enemyDerivation.stats?.triggers ?? {}) },
    enemyIrModels: enemyDerivation.stats?.enemyIrModels ?? 0,
    enemyLegacyModels: enemyDerivation.stats?.enemyLegacyModels ?? 0,
  };

  // ---- Active perks: active specialization's bought perks + Anointments ----
  const spec = build.specializationId ? index.specById.get(build.specializationId) ?? null : null;
  const perkModels: { perk: Perk; model: PerkModel; rank: number }[] = [];
  const perkCompileds: ModelCompileResult[] = [];
  const seenPerkIds = new Set<string>();
  const addPerkModel = (p: Perk, model: PerkModel, rank: number, label: string) => {
    const compiled = cachedCompile(model, {
      sourceName: `Perk: ${p.name}`,
      teamWide: model.teamWide,
      doesNotStack: model.doesNotStack,
      legacyStatuses: { allies: model.startAlliesStatuses, enemies: model.startEnemyStatuses },
      extraIRs: getModelIRs(p),
      legacyKind: 'perk',
    });
    if (/serenity/i.test(p.name)) {
      compiled.rules.spellDodgeRatio = Math.max(compiled.rules.spellDodgeRatio, Math.min(1, rank * 0.05));
    }
    perkModels.push({ perk: p, model, rank });
    perkCompileds.push(compiled);
    accumulateDerivationStats(estats, compiled);
    covModel(entries, 'perk', label, model, compiled, {
      modeled: model.modeled, rules: model.rules, ignored: model.ignored,
    });
  };
  if (spec) {
    for (const p of specPerks(build, data)) {
      const rank = build.perkRanks?.[p.id] ?? 0;
      if (rank > 0) {
        const model = analyzePerk(p, rank);
        addPerkModel(p, model, rank, `${p.name}${rank > 1 ? ` (rank ${rank})` : ''}`);
        seenPerkIds.add(p.id);
      }
    }
  }
  for (const pid of build.anointments ?? []) {
    if (seenPerkIds.has(pid)) continue;
    const p = index.perkById.get(pid);
    if (!p) continue;
    const model = analyzePerk(p, 1);
    addPerkModel(p, model, 1, `${p.name} (Anointment)`);
    seenPerkIds.add(pid);
  }

  // Party-wide generic passives (team-wide traits + perks + parsed card effects).
  const partyPassives: PartyPassive[] = [];
  for (let pi = 0; pi < perkModels.length; pi += 1) {
    const pm = perkModels[pi]!;
    partyPassives.push({ source: `Perk: ${pm.perk.name}`, ownerSlot: null, model: pm.model, compiled: perkCompileds[pi] });
  }

  // ---- Cards (generic parsed tier effects) ----
  for (const [cardId, tierRaw] of Object.entries(build.cardTargets ?? {})) {
    const rawTier = Number(tierRaw);
    const tier = Number.isFinite(rawTier) ? Math.min(3, Math.max(0, Math.round(rawTier))) : 0;
    if (!tier) continue;
    const card: CardSet | undefined = index.cardById.get(cardId);
    if (!card) continue;
    const lines: string[] = [];
    const parsedRules: string[] = [];
    let unparsed = 0;
    let cardPartnerPassive: BasePassiveModel | null = null;
    let cardModeled = false;
    const cardClauses: CoverageEntry['clauses'] = [];
    const cardAssumptions: string[] = [];
    const cardUnmodeledParts: string[] = [];
    let cardExact = 0;
    let cardApprox = 0;
    let cardUnmodeled = 0;
    for (const t of card.tiers.filter((x) => x.tier <= tier)) {
      const res = analyzeGenericText(`${card.family} Tier ${t.tier}`, t.text);
      const extraIRs = getModelIRs(t as unknown);
      const compiled = cachedCompile(res.passive, {
        sourceName: `Cards: ${card.family} T${t.tier}`,
        teamWide: true,
        legacyStatuses: { allies: res.passive.startAlliesStatuses, enemies: res.passive.startEnemyStatuses },
        extraIRs,
      });
      accumulateDerivationStats(estats, compiled);
      if (!cardPartnerPassive) cardPartnerPassive = res.passive;
      const hasIRCoverage = !!compiled.coverage;
      if (hasIRCoverage && compiled.coverage) {
        for (const c of compiled.coverage.clauses) {
          cardClauses!.push(c);
          if (c.tier === 'exact') cardExact += 1;
          else if (c.tier === 'approx') cardApprox += 1;
          else {
            cardUnmodeled += 1;
            cardUnmodeledParts!.push(c.text ? `${c.unmodeledReason ?? 'unmodeled'}: ${c.text}` : (c.unmodeledReason ?? 'unmodeled'));
          }
          for (const id of c.assumptionIds) if (!cardAssumptions.includes(id)) cardAssumptions.push(id);
          if (c.tier !== 'unmodeled') parsedRules.push(`T${t.tier}: ${c.text || c.actionTypes.join('/')}`);
        }
        if (compiled.coverage.modeled) {
          cardModeled = true;
          partyPassives.push({ source: `Cards: ${card.family} T${t.tier}`, ownerSlot: null, model: res.passive, compiled });
        }
      } else if (res.modeled) {
        cardModeled = true;
        parsedRules.push(...res.rules.map((r) => `T${t.tier}: ${r}`));
        partyPassives.push({ source: `Cards: ${card.family} T${t.tier}`, ownerSlot: null, model: res.passive, compiled });
      } else {
        unparsed += 1;
        lines.push(t.text);
      }
    }
    if (cardClauses && cardClauses.length > 0) {
      const total = cardClauses.length;
      const tierName = cardExact === total ? 'exact' : cardModeled ? 'approx' : 'unmodeled';
      entries.push({
        kind: 'card',
        name: `${card.family} cards (Tier ${tier})`,
        modeled: cardModeled,
        rules: parsedRules,
        ignored: cardUnmodeled > 0 || unparsed > 0
          ? [...cardUnmodeledParts ?? [], ...(unparsed ? [`${unparsed} of ${tier} tier effect line${unparsed === 1 ? '' : 's'} not modeled: ${summarizeIgnoredText(lines.join(' | '))}`] : [])].join(' | ')
          : undefined,
        tier: tierName,
        clauses: cardClauses,
        assumptionIds: cardAssumptions,
        unmodeledParts: cardUnmodeledParts,
      });
    } else {
      cov('card', `${card.family} cards (Tier ${tier})`, parsedRules.length > 0, parsedRules,
        unparsed ? `${unparsed} of ${tier} tier effect line${unparsed === 1 ? '' : 's'} not modeled: ${summarizeIgnoredText(lines.join(' | '))}` : undefined);
    }
    void cardPartnerPassive;
  }

  // ---- Guild targets (combat bonus applied only when the Guild baseline toggle is ON) ----
  const guildBonuses: { name: string; rank: number; bonusPerLine: number; lines: string[] }[] = [];
  for (const [gid, rankRaw] of Object.entries(build.guildTargets ?? {})) {
    const rank = Math.max(0, Math.min(50, rankRaw || 0));
    if (!rank) continue;
    const guild = data.reference.guilds.find((g) => g.id === gid);
    const bonusPerLine = SIM_CONSTANTS.guildBonusPerRankPerLine * rank;
    const mapped: string[] = [];
    const ignored: string[] = [];
    for (const line of guild?.bonuses ?? []) {
      if (/attack damage/i.test(line)) mapped.push(`+${(bonusPerLine * 100).toFixed(2)}% attack damage`);
      else if (/spell damage/i.test(line)) mapped.push(`+${(bonusPerLine * 100).toFixed(2)}% spell damage`);
      else if (/less\)?\s*attack\/spell damage taken|less.*damage taken/i.test(line)) mapped.push(`${(bonusPerLine * 100).toFixed(2)}% less damage taken`);
      else if (/critical|minion|healing|reduction effects|stat boost/i.test(line)) ignored.push(line);
      else mapped.push(`${line} (assumed +${(bonusPerLine * 100).toFixed(2)}% damage)`);
    }
    guildBonuses.push({ name: guild?.name ?? gid, rank, bonusPerLine, lines: mapped });
    cov('guild', `${guild?.name ?? gid} rank ${rank}`, mapped.length > 0, mapped,
      ignored.length ? `Not numerically modeled: ${ignored.join(', ')}. Applies only when the Guild baseline toggle is on.` : undefined);
  }

  // ---- Slots ----
  const artifactStatBoostFactor = 1 + Math.max(0, ...perkModels.map((p) => p.model.artifactStatBoostPct));
  const personalityBenefitPct = partyPersonalityBenefitPct(build, index);
  const allyScope = createScopeRuleSet();
  const working: WorkingFighter[] = [];
  /** Trait ids whose party-wide non-stacking passive has already been applied once for the party. */
  const partyNoStackTraitIds = new Set<string>();
  const slotList = (build.party ?? []).map((slot, i) => ({ slot, i })).filter(({ slot }) => !!slot.creatureId);

  for (const { slot, i } of slotList) {
    const slotLabel = `Slot ${i + 1}`;
    const primary = index.creatureById.get(slot.creatureId!);
    if (!primary) {
      warnings.push(`${slotLabel}: unknown creature id ${slot.creatureId}`);
      continue;
    }
    const partner = slot.fusionId ? index.creatureById.get(slot.fusionId) ?? null : null;
    const klass = partner?.klass || primary.klass || '';
    const sA = statsFromCreature(primary);
    const sB = statsFromCreature(partner);
    let raw = sA ?? emptyRaw();
    let missingStats = !sA;
    if (partner) {
      if (sA && sB) raw = avgStats(sA, sB);
      else if (!sA && sB) raw = sB;
      if (!sB) {
        missingStats = true;
        cov('fusion', `${partner.name} (${slotLabel}) has no wiki base stats`, false, [], 'Partner base stats missing: primary stats used; fusion stat average not modeled.');
      }
    }
    if (!sA) {
      cov('fusion', `${primary.name} (${slotLabel}) has no wiki base stats`, false, [], 'Creature has no wiki stat infobox; simulator uses zero base stats for this slot.');
    }

    const traitModels: TraitModel[] = [];
    const traitIds: string[] = [];
    const traitNames: string[] = [];
    const ownPassives: { model: BasePassiveModel; compiled: ModelCompileResult }[] = [];
    const agg = newRuntimeAggregate();
    const artifactTypePctLocal: Partial<Record<StatKey, number>> = {};
    const artifactSlotBasePctLocal: Partial<Record<StatKey, number>> = {};
    const artifactSlotPctLocal: Partial<Record<StatKey, number>> = {};
    /** Non-stacking trait ids already present on this creature (innate/fused/artifact/nether). */
    const slotNoStackTraitIds = new Set<string>();

    const addTrait = (trait: Trait | undefined, sourceLabel: string, note?: string) => {
      if (!trait) return;
      const model = analyzeTrait(trait);
      const compiled = cachedCompile(model, {
        sourceName: `Trait: ${trait.name}`,
        teamWide: model.teamWide,
        doesNotStack: model.doesNotStack,
        slotLabel,
        legacyStatuses: { allies: model.startAlliesStatuses, enemies: model.startEnemyStatuses },
        extraIRs: getModelIRs(trait),
        legacyKind: 'trait',
      });
      accumulateDerivationStats(estats, compiled);
      const noStackKey = model.doesNotStack ? (model.traitId ?? model.name) : null;
      let duplicateOnCreature = false;
      let duplicatePartyWide = false;
      if (noStackKey != null) {
        if (slotNoStackTraitIds.has(noStackKey)) {
          duplicateOnCreature = true;
        } else {
          slotNoStackTraitIds.add(noStackKey);
          if (model.teamWide) {
            if (partyNoStackTraitIds.has(noStackKey)) duplicatePartyWide = true;
            else partyNoStackTraitIds.add(noStackKey);
          }
        }
      }
      if (!duplicateOnCreature) {
        traitModels.push(model);
        traitIds.push(trait.id);
        traitNames.push(trait.name);
        if (model.teamWide) {
          if (!duplicatePartyWide) {
            partyPassives.push({ source: `Trait: ${model.name} (${sourceLabel})`, ownerSlot: i, model, compiled });
          }
        } else {
          ownPassives.push({ model, compiled });
          addCompiledToAggregate(agg, compiled);
        }
      }
      covModel(entries, 'trait', `${sourceLabel}: ${trait.name}`, model, compiled, {
        modeled: model.modeled, rules: model.rules, ignored: model.ignored,
      }, slotLabel);
      const extraRules: string[] = [];
      if (note) extraRules.push(note);
      if (duplicateOnCreature) extraRules.push('Duplicate copy on the same creature ignored (does not stack)');
      else if (duplicatePartyWide) extraRules.push('Duplicate party-wide copy ignored (does not stack; applied once per party)');
      if (extraRules.length > 0) {
        const last = entries[entries.length - 1];
        last.rules = [...last.rules, ...extraRules];
      }
    };

    // Innate and fused traits
    addTrait(primary.traitId ? index.traitById.get(primary.traitId) : undefined, primary.name);
    if (partner) addTrait(partner.traitId ? index.traitById.get(partner.traitId) : undefined, `${primary.name} + ${partner.name} (Fused)`);

    // Artifact trait slot
    if (slot.artifactTraitId) {
      const t = index.traitById.get(slot.artifactTraitId);
      if (t) addTrait(t, `Artifact Trait (${primary.name})`, 'Artifact Trait Slot');
      else cov('trait', `${slotLabel}: Artifact trait`, false, [], `Unknown trait id ${slot.artifactTraitId}`);
    }

    // Nether Stone target traits (optimistic: assumes the desired rolls)
    const netherTraitIds = slot.nether?.enabled ? (slot.nether.traitIds ?? []).filter(Boolean) as string[] : [];
    for (const tid of netherTraitIds) {
      const t = index.traitById.get(tid);
      if (t) addTrait(t, `Nether target (${primary.name})`, 'Nether target: assumes the desired Nether Stone roll');
    }
    const netherSpellIds = slot.nether?.enabled ? (slot.nether.spellIds ?? []).filter(Boolean) as string[] : [];
    for (const sid of netherSpellIds) {
      const sp = index.spellById.get(sid);
      if (sp) cov('spell', `Nether target spell: ${sp.name} (${slotLabel})`, false, [], 'Nether spell targets are rolled randomly and not simulated as castable.');
    }

    // Artifact gear
    let artifactType: ArtifactType | null = null;
    let artifactTrigger: ArtifactTriggerRuntime | null = null;
    let artifactLabel: string | null = null;
    const artifact = slot.artifact;
    const statPct: Partial<Record<StatKey, number>> = {};
    const gearDealt: DealtMods = { attack: 0, spell: 0, indirect: 0 };
    const gearTakenLess: number[] = [];
    const gearClassStrength: Record<string, number> = {};
    const art = artifact;
    if (art) {
      const type = art.typeId ? index.artifactTypeById.get(art.typeId) ?? null : null;
      if (type) {
        artifactType = type;
        const tierFactor = Math.min(1, Math.max(0, art.tier) / 50);
        const statKey = STAT_WORD[type.stat.toLowerCase()];
        if (statKey) {
          const pct = SIM_CONSTANTS.artifactTypeStatPctAt50 * tierFactor;
          statPct[statKey] = (statPct[statKey] ?? 0) + pct;
          artifactTypePctLocal[statKey] = (artifactTypePctLocal[statKey] ?? 0) + pct;
        }
        artifactLabel = `${type.name} T${art.tier}${art.extraUpgrade ? '+' : ''}`;
        const typeIRs = getModelIRs(type);
        if (typeIRs.length > 0) {
          const tcomp = cachedCompile(type, { sourceName: `Artifact: ${type.name}`, teamWide: false, slotLabel, extraIRs: typeIRs });
          addCompiledToAggregate(agg, tcomp);
          accumulateDerivationStats(estats, tcomp);
        }
        const spellId = art.spellSlotId;
        const spell = spellId ? index.spellById.get(spellId) : undefined;
        if (spell) {
          const sm = analyzeSpell(spell);
          const spellCompiled = cachedCompile(sm, { sourceName: `Spell: ${spell.name}`, teamWide: false, slotLabel, extraIRs: getModelIRs(spell) });
          accumulateDerivationStats(estats, spellCompiled);
          const rawSpellIRs = getModelIRs(spell);
          const spellIRs = rawSpellIRs.length > 0 ? rawSpellIRs : getModelIRs(sm);
          artifactTrigger = {
            source: `Spell Slot (${spell.name})`, trigger: type.trigger, proc: Math.min(1, type.proc / 100), spell, model: sm,
            ...(spellIRs.length ? { ir: spellIRs } : {}),
          };
          covModel(entries, 'spell', `Artifact Spell Slot: ${spell.name} (${slotLabel})`, sm, spellCompiled, {
            modeled: sm.modeled, rules: sm.rules, ignored: sm.ignored,
          });
        }
        cov('artifact-type', `${type.name} (${slotLabel})`, true, [
          `${type.trigger} trigger: ${type.proc}% chance to cast the Artifact Spell Slot spell`,
          `+${(SIM_CONSTANTS.artifactTypeStatPctAt50 * tierFactor * 100).toFixed(1)}% ${type.stat} (assumed stat magnitude at tier ${art.tier})`,
        ]);
      } else if (art.typeId && !type) {
        cov('artifact-type', `${slotLabel}: unknown Artifact type ${art.typeId}`, false, [], 'Unknown Artifact type id.');
      }
      // Stat slots
      (art.statSlots ?? []).forEach((modId, si) => {
        if (!modId) return;
        const mod = index.artModById.get(modId);
        if (!mod) return;
        const mm = analyzeArtifactMod(mod);
        const mcomp = cachedCompile(mm, {
          sourceName: `Artifact: ${mod.name}`, teamWide: false, slotLabel, extraIRs: getModelIRs(mod),
        });
        addCompiledToAggregate(agg, mcomp);
        accumulateDerivationStats(estats, mcomp);
        {
          const boosted: Partial<Record<StatKey, number>> = {};
          for (const [k, v] of Object.entries(mm.statPct) as [StatKey, number][]) {
            boosted[k] = (v ?? 0) * artifactStatBoostFactor;
            artifactSlotBasePctLocal[k] = (artifactSlotBasePctLocal[k] ?? 0) + (v ?? 0);
            artifactSlotPctLocal[k] = (artifactSlotPctLocal[k] ?? 0) + boosted[k]!;
          }
          addStatPct(statPct, boosted);
          addDealt(gearDealt, mm.dealtPct);
          combineLess(gearTakenLess, mm.takenLessPct);
        }
        covModel(entries, 'artifact-mod', `${slotLabel} Stat Slot ${si + 1}: ${mod.name}`, mm, mcomp, {
          modeled: mm.modeled, rules: mm.rules, ignored: mm.ignored,
        });
      });
      // Trick slots
      (art.trickSlots ?? []).forEach((modId, ti) => {
        if (!modId) return;
        const mod = index.artModById.get(modId);
        if (!mod) return;
        const mm = analyzeArtifactMod(mod);
        const mcomp = cachedCompile(mm, {
          sourceName: `Artifact: ${mod.name}`, teamWide: false, slotLabel, extraIRs: getModelIRs(mod),
        });
        addCompiledToAggregate(agg, mcomp);
        accumulateDerivationStats(estats, mcomp);
        addDealt(gearDealt, mm.dealtPct);
        combineLess(gearTakenLess, mm.takenLessPct);
        if (mm.classStrengthPct > 0) {
          const cls = /^(.+) Strength$/.exec(mod.name)?.[1];
          if (cls) gearClassStrength[cls] = (gearClassStrength[cls] ?? 0) + mm.classStrengthPct;
        }
        covModel(entries, 'artifact-mod', `${slotLabel} Trick Slot ${ti + 1}: ${mod.name}`, mm, mcomp, {
          modeled: mm.modeled, rules: mm.rules, ignored: mm.ignored,
        });
      });
      // Nether spells note handled above; artifact spell alone was already covered.
    }

    // Relics (per slot bearer)
    let relicLabel: string | null = null;
    const relicsForSlot = (build.relics ?? []).filter((r) => r.bearer === i && r.relicId);
    for (const rp of relicsForSlot) {
      const relic: Relic | undefined = index.relicById.get(rp.relicId!);
      if (!relic) continue;
      const rank = Math.max(1, Math.min(100, rp.rank || 1));
      const rm = analyzeRelic(relic, rank);
      if (rm.statBonus) {
        const pct = SIM_CONSTANTS.relicStatPctPerRank * rank;
        statPct[rm.statBonus] = (statPct[rm.statBonus] ?? 0) + pct;
      }
      const relicIRs = getModelIRs(relic);
      const relicTeamWide = relicIRs.some((ir) => /your creatures|allies|your party/i.test(ir.text ?? '')) || /your creatures|allies|your party/i.test((relic.ranks || []).filter((r) => r.rank <= rank).map((r) => r.text).join(' '));
      const rcomp = cachedCompile(rm, {
        sourceName: `Relic: ${relic.name}`, teamWide: relicTeamWide, slotLabel, extraIRs: relicIRs,
      });
      accumulateDerivationStats(estats, rcomp);
      if (!relicTeamWide) addCompiledToAggregate(agg, rcomp);
      else mergeScopeRuleSetInto(allyScope, rcomp.scopedRules);
      // Relic rank passives (unlocked by rank) are compiled too.
      const rankRules: string[] = [...rm.rules];
      const rankClauses: CoverageEntry['clauses'] = [];
      let rankModeled = rm.modeled;
      let rankTier: CoverageEntry['tier'] = rcomp.coverage?.tier;
      const rankAssumptions: string[] = [...(rcomp.coverage?.assumptionIds ?? [])];
      if (rcomp.coverage) {
        for (const c of rcomp.coverage.clauses) rankClauses!.push(c);
      }
      const unlocked = (relic.ranks || []).filter((r) => r.rank <= rank && r.text.trim());
      const unmodeledRankTexts: string[] = [];
      for (const rr of unlocked) {
        const res = analyzeGenericText(`${relic.name} R${rr.rank}`, rr.text);
        const rcompRank = cachedCompile(res.passive, {
          sourceName: `Relic: ${relic.name} R${rr.rank}`,
          teamWide: res.passive.teamWide || /your creatures|allies/i.test(rr.text),
          slotLabel,
          legacyStatuses: { allies: res.passive.startAlliesStatuses, enemies: res.passive.startEnemyStatuses },
          extraIRs: getModelIRs(rr as unknown),
        });
        accumulateDerivationStats(estats, rcompRank);
        if (rcompRank.coverage) {
          for (const c of rcompRank.coverage.clauses) rankClauses!.push(c);
          for (const id of rcompRank.coverage.assumptionIds) if (!rankAssumptions.includes(id)) rankAssumptions.push(id);
          if (rcompRank.coverage.modeled) {
            rankModeled = true;
            for (const c of rcompRank.coverage.clauses) if (c.tier !== 'unmodeled') rankRules.push(`R${rr.rank}: ${c.text || c.actionTypes.join('/')}`);
          }
        } else if (res.modeled) {
          rankModeled = true;
          for (const r of res.rules) rankRules.push(`R${rr.rank}: ${r}`);
        } else {
          unmodeledRankTexts.push(`R${rr.rank}: ${summarizeIgnoredText(rr.text)}`);
        }
        // rcomp already compiled every unlocked rank line through parseRelicIR; the per-rank
        // loop above is kept for coverage/label metadata only so rules are not applied twice.
      }
      if (rankClauses && rankClauses.length > 0) {
        const total = rankClauses.length;
        const ex = rankClauses.filter((c) => c.tier === 'exact').length;
        const ap = rankClauses.filter((c) => c.tier === 'approx').length;
        rankTier = ex === total ? 'exact' : rankModeled ? 'approx' : 'unmodeled';
        entries.push({
          kind: 'relic',
          name: `${relic.name} (rank ${rank}, ${slotLabel})`,
          modeled: rankModeled,
          rules: rankRules,
          ignored: unmodeledRankTexts.length || (rcomp.coverage && rcomp.coverage.unmodeled > 0)
            ? [...unmodeledRankTexts, ...(rcomp.coverage?.unmodeledReasons ?? [])].join(' | ')
            : rm.ignored,
          tier: rankTier,
          clauses: rankClauses,
          assumptionIds: rankAssumptions,
          unmodeledParts: [...unmodeledRankTexts],
          effectCoverage: rcomp.coverage ?? undefined,
        });
      } else {
        const rankEntryModeled = rm.modeled || unlocked.some((rr) => analyzeGenericText(`${relic.name} R${rr.rank}`, rr.text).modeled);
        cov('relic', `${relic.name} (rank ${rank}, ${slotLabel})`, rankEntryModeled, rankRules,
          unmodeledRankTexts.length ? `Rank passives not modeled: ${unmodeledRankTexts.join(' | ')}` : rm.ignored);
      }
      relicLabel = relicLabel ? `${relicLabel}, ${relic.name}` : relic.name;
    }

    // Spell Gems
    const gemModels: GemRuntime[] = [];
    const spellGemNames: string[] = [];
    (slot.gems ?? []).forEach((gem, gi) => {
      const propNames = (gem.propertyIds ?? []).filter(Boolean).map((pid) => index.gemPropById.get(pid!)?.name ?? '').filter(Boolean);
      const props: GemPropModel[] = [];
      const gemTier = Math.max(1, Math.min(15, Math.round(Number(gem.tier) || 1)));
      const gemModelIndex = gemModels.length;
      const gemRules = createRuleMods();
      let moreChargesProps = 0;
      for (const pid of (gem.propertyIds ?? []).filter(Boolean) as string[]) {
        const prop: GemProp | undefined = index.gemPropById.get(pid);
        if (!prop) continue;
        const pm = analyzeGemProp(prop, gemTier);
        props.push(pm);
        if (prop.key === 'MORECHARGES') moreChargesProps += 1;
        const pcomp = cachedCompile(pm, {
          sourceName: `Gem Property: ${prop.name}`, teamWide: false, slotLabel, extraIRs: getModelIRs(prop),
        });
        if (!isLegacyTierScaledGemProp(pm)) {
          mergeRuleModsInto(gemRules, gemScopedRulesFromCompile(pm, pcomp));
          if (prop.key !== 'MORECHARGES') addCompiledRuntimeToAggregate(agg, pcomp, gemModelIndex);
        }
        accumulateDerivationStats(estats, pcomp);
        covModel(entries, 'gem-prop', `Gem ${gi + 1} property: ${prop.name} (${slotLabel})`, pm, pcomp, {
          modeled: pm.modeled, rules: pm.rules, ignored: pm.ignored,
        });
      }
      if (!gem.spellId) return;
      const spell = index.spellById.get(gem.spellId);
      if (!spell) return;
      const sm = analyzeSpell(spell);
      const spellCompiled = cachedCompile(sm, {
        sourceName: `Spell: ${spell.name}`, teamWide: false, slotLabel, extraIRs: getModelIRs(spell),
      });
      accumulateDerivationStats(estats, spellCompiled);
      const rawSpellIRs = getModelIRs(spell);
      const spellIRs = rawSpellIRs.length > 0 ? rawSpellIRs : getModelIRs(sm);
      gemModels.push({
        gemIndex: gemModels.length, spell, model: sm, tier: gemTier, props, propNames,
        maxCharges: gemMaxCharges(spell, gemTier, moreChargesProps),
        rules: gemRules,
        ...(spellIRs.length ? { ir: spellIRs } : {}),
      });
      spellGemNames.push(spell.name);
      covModel(entries, 'spell', `${slotLabel} Gem ${gi + 1}: ${spell.name} (tier ${gem.tier || 1})`, sm, spellCompiled, {
        modeled: sm.modeled, rules: sm.rules, ignored: sm.ignored,
      });
    });

    const runtimeBase: WorkingFighter['runtime'] = {
      side: 'ally', uid: `ally:${i}:${primary.id}`, slot: i, name: primary.name, creatureId: primary.id, family: primary.family || primary.race || '',
      klass, baseStats: raw, maxHp: 1, traitIds, traitModels, gemModels, artifactType, artifactTrigger,
      artifactLabel, relicLabel, missingStats, traitNames, spellGemNames,
      fused: !!partner, fusionId: slot.fusionId ?? null,
      gemSlotCapacity: gemSlotLimitForSlot(slot, data, index),
    };
    working.push({
      runtime: runtimeBase, rawBase: raw, personalityRule: personalityRuleOf(data, slot.personality),
      baseStatPct: statPct, ownPassives, ownDealt: gearDealt, ownTakenLess: gearTakenLess,
      ownStatusLess: {}, ownClassStrength: gearClassStrength, ownExtraAttacks: 0, ownBarrierPct: 0, ownSpellPotencyPct: 0,
      ownAttackApplies: [],
      agg,
      artifactTypePct: artifactTypePctLocal,
      artifactSlotBasePct: artifactSlotBasePctLocal,
      artifactSlotPct: artifactSlotPctLocal,
      baseStatPctRaw: { ...statPct },
    });
  }

  // ---- Precompute Efreet count for Master of Efreets ----
  const efreetCount = working.filter((w) => w.runtime.family.toLowerCase() === 'efreet').length;

  // ---- Aggregate party-wide passives into each fighter ----
  for (const w of working) mergeScopeRuleSetInto(allyScope, w.agg.scopedRules);
  for (const pp of partyPassives) if (pp.compiled) mergeScopeRuleSetInto(allyScope, pp.compiled.scopedRules);
  const classGemCounts: Record<string, number> = {};
  for (const w of working) for (const g of w.runtime.gemModels) classGemCounts[g.spell.klass] = (classGemCounts[g.spell.klass] ?? 0) + 1;
  const allPartyFamily = (race: string) => working.length > 0 && working.every((w) => w.runtime.family.toLowerCase() === race.trim().toLowerCase());
  const allies: FighterRuntime[] = [];
  for (const w of working) {
    const statPct: Partial<Record<StatKey, number>> = { ...w.baseStatPct };
    const agg = w.agg;
    for (const pp of partyPassives) if (pp.compiled) addCompiledToAggregate(agg, pp.compiled, true, false);
    // Merge IR static legacy contributions.
    addStatPct(statPct, agg.statPctFromIR);
    const statFlat: Partial<Record<StatKey, number>> = { ...agg.statFlat };

    const dealt: DealtMods = { attack: w.ownDealt.attack + agg.dealtFromIR.attack, spell: w.ownDealt.spell + agg.dealtFromIR.spell, indirect: w.ownDealt.indirect + agg.dealtFromIR.indirect };
    const takenLess: number[] = [...w.ownTakenLess, ...agg.takenLessFromIR];
    const statusLess: Partial<Record<SimStatus, number>> = { ...w.ownStatusLess };
    const classStrength: Record<string, number> = { ...w.ownClassStrength };
    let extraAttacks = w.ownExtraAttacks + agg.extraAttacksFromIR;
    let barrierPct = w.ownBarrierPct + agg.barrierFromIR;
    let spellPotency = w.ownSpellPotencyPct + agg.spellPotencyFromIR;
    const attackApplies: SimStatus[] = [...w.ownAttackApplies];
    let indirectTakenLess = 0;
    let alwaysStrong = false;
    let attackIntBlend = 0;
    const spellClassPct: Record<string, number> = {};
    let offClassSpellPct = 0;
    let canaChance = 0;
    let extraAttacksPerFusionMatch = 0;

    // Own non-team-wide passives (traits analyzed onto this fighter).
    const addPassive = (m: BasePassiveModel, compiled?: ModelCompileResult) => {
      if (m.conditionAllRace && !allPartyFamily(m.conditionAllRace)) return;
      void compiled;
      addStatPct(statPct, m.statPct);
      addDealt(dealt, m.dealtPct);
      combineLess(takenLess, m.takenLessPct);
      mergeStatusLess(statusLess, m.statusTakenLess);
      extraAttacks += m.extraAttacks;
      barrierPct += m.barrierPct;
      spellPotency += m.spellPotencyPct;
      for (const s of m.attackAppliesStatuses) if (!attackApplies.includes(s)) attackApplies.push(s);
      indirectTakenLess = 1 - (1 - indirectTakenLess) * (1 - Math.min(0.95, m.indirectTakenLessPct));
      if (m.alwaysStrong) alwaysStrong = true;
      if (m.attackIntBlend > attackIntBlend) attackIntBlend = m.attackIntBlend;
      for (const [k, v] of Object.entries(m.spellClassPct)) spellClassPct[k] = (spellClassPct[k] ?? 0) + (v ?? 0);
      offClassSpellPct += m.offClassSpellPct;
      canaChance = Math.max(canaChance, m.canaChance);
      extraAttacksPerFusionMatch += m.extraAttacksPerFusionMatch;
      if (m.divineFormPct > 0 && w.runtime.fused) {
        const primaryStat = CLASS_PRIMARY_STAT[w.runtime.klass] ?? 'attack';
        addStatPct(statPct, { [primaryStat]: m.divineFormPct } as Partial<Record<StatKey, number>>);
      }
      for (const ip of m.intPerGemClass) {
        const count = classGemCounts[ip.klass] ?? 0;
        if (count > 0) addStatPct(statPct, { intelligence: count * ip.pct });
      }
    };
    for (const op of w.ownPassives) addPassive(op.model, op.compiled);
    for (const pp of partyPassives) addPassive(pp.model, pp.compiled);

    // Shared secondary-Fusion bonus (e.g. Valiant Heart).
    if (extraAttacksPerFusionMatch > 0 && w.runtime.fusionId) {
      const same = working.filter((o) => o !== w && o.runtime.fusionId === w.runtime.fusionId).length;
      extraAttacks += Math.min(6, extraAttacksPerFusionMatch * same);
    }

    // Master of Efreets (Burning potency per Efreet) is read by the engine through traitModels; count stored on party.
    void efreetCount;

    // Artifact stat slots duplicate add? baseStatPct already included gear stat slots; don't add again.
    // Trait/perk statPct from passives were added via addPassive. Base stat scaling below.
    // Explicit slot personality always overrides the global Personality baseline toggle for this slot.
    const scaled = scaleBaseStats(
      w.rawBase,
      resolvedScenario.allyLevel,
      w.runtime.klass,
      options.baseline.personality,
      w.personalityRule,
      personalityBenefitPct,
    );
    const stats: StatBlock = {
      health: scaled.health * (1 + (statPct.health ?? 0)) + (statFlat.health ?? 0),
      attack: scaled.attack * (1 + (statPct.attack ?? 0)) + (statFlat.attack ?? 0),
      intelligence: scaled.intelligence * (1 + (statPct.intelligence ?? 0)) + (statFlat.intelligence ?? 0),
      defense: scaled.defense * (1 + (statPct.defense ?? 0)) + (statFlat.defense ?? 0),
      speed: scaled.speed * (1 + (statPct.speed ?? 0)) + (statFlat.speed ?? 0),
    };
    stats.health = Math.max(1, Math.round(stats.health));
    stats.attack = Math.max(1, Math.round(stats.attack));
    stats.intelligence = Math.max(1, Math.round(stats.intelligence));
    stats.defense = Math.max(0, Math.round(stats.defense));
    stats.speed = Math.max(1, Math.round(stats.speed));

    // Layered artifact contributions (absolute stat values) for Disarmed/Proficient.
    const artifactTypeContrib: Partial<Record<StatKey, number>> = {};
    const artifactSlotContrib: Partial<Record<StatKey, number>> = {};
    const artifactProficientBonus: Partial<Record<StatKey, number>> = {};
    let artifactStatSlotTotal = 0;
    for (const k of ['health', 'attack', 'intelligence', 'defense', 'speed'] as StatKey[]) {
      const typeShare = scaled[k] * (w.artifactTypePct[k] ?? 0);
      const slotShare = scaled[k] * (w.artifactSlotPct[k] ?? 0);
      const profShare = scaled[k] * (w.artifactSlotBasePct[k] ?? 0) * SIM_CONSTANTS.proficientStatSlotBonusPct;
      if (typeShare !== 0) artifactTypeContrib[k] = typeShare;
      if (slotShare !== 0) {
        artifactSlotContrib[k] = slotShare;
        artifactStatSlotTotal += Math.abs(slotShare);
      }
      if (profShare !== 0) artifactProficientBonus[k] = profShare;
    }
    // Proficient bonus stored via rules custom for engine; artifact contributions attached on runtime below.

    // Baselines + guild bonuses.
    if (options.baseline.knowledge) {
      dealt.attack += SIM_CONSTANTS.knowledgePct;
      dealt.spell += SIM_CONSTANTS.knowledgePct;
      dealt.indirect += SIM_CONSTANTS.knowledgePct;
      combineLess(takenLess, SIM_CONSTANTS.knowledgePct);
    }
    if (options.baseline.mastery) {
      const m = SIM_CONSTANTS.maxMastery / 100;
      dealt.attack += m; dealt.spell += m; dealt.indirect += m;
      combineLess(takenLess, m);
    }
    if (options.baseline.guildBonuses) {
      for (const gb of guildBonuses) {
        for (const line of gb.lines) {
          if (/attack damage/i.test(line)) dealt.attack += gb.bonusPerLine;
          else if (/spell damage/i.test(line)) dealt.spell += gb.bonusPerLine;
          else if (/less damage taken/i.test(line)) combineLess(takenLess, gb.bonusPerLine);
          else dealt.attack += gb.bonusPerLine;
        }
      }
    }

    const maxHp = stats.health;
    const artifactStatContrib: Partial<Record<StatKey, number>> = {};
    for (const k of ['health', 'attack', 'intelligence', 'defense', 'speed'] as StatKey[]) {
      const v = (artifactTypeContrib[k] ?? 0) + (artifactSlotContrib[k] ?? 0);
      if (v !== 0) artifactStatContrib[k] = v;
    }
    // Include artifact proficiency bonus inside rules bag custom map for engine.
   (w.agg.rules.custom as Record<string, number>).artifactStatSlotTotal = artifactStatSlotTotal;
    allies.push({
      ...w.runtime,
      stats,
      baseStats: w.rawBase,
      maxHp,
      dealtPct: dealt,
      takenLessList: takenLess,
      statusTakenLess: statusLess,
      extraAttacks: Math.min(6, extraAttacks),
      barrierPct: Math.min(10, barrierPct),
      spellPotencyPct: Math.min(10, spellPotency),
      attackAppliesStatuses: attackApplies,
      classStrength,
      indirectTakenLess,
      alwaysStrong,
      attackIntBlend,
      spellClassPct,
      offClassSpellPct,
      canaChance,
      rules: w.agg.rules,
      scopeRules: allyScope,
      irBindings: w.agg.bindings,
      runtimeBindings: w.agg.runtimeBindings,
      alwaysStatuses: w.agg.alwaysStatuses,
      statusImmunity: w.agg.statusImmunity,
      statusResistant: w.agg.statusResistant,
      initialMinions: w.agg.initialMinions,
      namedFlags: w.agg.namedFlags,
      artifactTypeContrib,
      artifactStatSlotContrib: artifactSlotContrib,
      artifactStatContrib,
      artifactProficientBonus,
      artifactStatSlotTotal,
      flatStatBonus: statFlat,
    });
  }

  // ---- Spell Gem property post-pass: Generous Ethereal copies + Magnetic / Singular potency ----
  // Generous: every OTHER party creature gets an Ethereal copy of the gem with exactly 1 charge
  // (even with Obelisk). Copies do not recursively generate more copies.
  const originalGems = allies.map((a) => a.gemModels.filter((g) => !g.ethereal));
  for (let ownerIdx = 0; ownerIdx < allies.length; ownerIdx += 1) {
    const owner = allies[ownerIdx]!;
    const generousGems = originalGems[ownerIdx]!.filter((g) => g.props.some((p) => p.propKey === 'SHARED'));
    for (const gem of generousGems) {
      for (let targetIdx = 0; targetIdx < allies.length; targetIdx += 1) {
        if (targetIdx === ownerIdx) continue;
        const target = allies[targetIdx]!;
        if (target.gemModels.some((g) => g.ethereal && g.spell.id === gem.spell.id)) continue;
        const copyIndex = target.gemModels.length;
        target.gemModels.push({
          gemIndex: copyIndex,
          spell: gem.spell,
          model: gem.model,
          tier: gem.tier,
          // Ethereal copies created in battle do not copy enchantments/properties (wiki.gg Spell Gems),
          // and always have exactly 1 charge even with Obelisk.
          props: [],
          propNames: [],
          maxCharges: SIM_CONSTANTS.gemGenerousEtherealCharges,
          rules: undefined,
          ir: gem.ir,
          ethereal: true,
        });
      }
    }
  }
  // Magnetic counts every copy of the spell across the party, including Ethereal copies.
  for (const owner of allies) {
    for (const gem of owner.gemModels) {
      let bonus = gem.gemPotencyBonus ?? 0;
      const propKeys = new Set(gem.props.map((p) => p.propKey));
      if (propKeys.has('MAGNETIC')) {
        let copies = 0;
        for (const a of allies) for (const g of a.gemModels) if (g.spell.id === gem.spell.id) copies += 1;
        bonus += SIM_CONSTANTS.gemMagneticPctPerCopy * copies;
      }
      if (propKeys.has('SINGULAR')) {
        const permanentOnOwner = owner.gemModels.filter((g) => !g.ethereal).length;
        const empty = Math.max(0, (owner.gemSlotCapacity ?? owner.gemModels.length) - permanentOnOwner);
        bonus += SIM_CONSTANTS.gemSingularPctPerEmptySlot * empty;
      }
      if (bonus > 0) gem.gemPotencyBonus = bonus;
    }
  }

  return {
    options,
    resolvedScenario,
    allies,
    enemyWaves: enemyDerivation.waves,
    enemyTemplates: enemyDerivation.templates,
    enemyCoverage: enemyDerivation.coverage,
    partyPassives,
    perkModels,
    coverage: summarizeCoverage(entries),
    avgBase,
    warnings,
    engineStats: estats,
  };
}

/** Helper for optimizer/UI: total active Burn-related effects on a party (used in descriptions). */
export function describeCoverageForSlot(coverage: CoverageSummary, slotLabel: string): CoverageEntry[] {
  return coverage.entries.filter((e) => e.slotLabel === slotLabel);
}

export function artifactModForStat(index: DataIndexes, stat: StatKey): ArtifactMod | null {
  return index.artModById.get(`artmod:${stat}`) ?? null;
}

export function spellModelOf(index: DataIndexes, spellId: string | null | undefined): SpellModel | null {
  if (!spellId) return null;
  const spell = index.spellById.get(spellId);
  return spell ? analyzeSpell(spell) : null;
}

export type { ArtifactModModel, GemPropModel, PerkModel, RelicModel, SpellModel, TraitModel, BasePassiveModel };
export { MODELED_STATUSES };

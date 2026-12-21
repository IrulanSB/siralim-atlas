import type { AppData, Build, CardSet, Creature, DataIndexes, PartySlot, Perk, Relic, Spell, Trait } from '../types';
import { anointmentCap, artifactCost, propSlotsForTier, relicCostTotal, specPerks } from '../build';
import { SIM_CONSTANTS, SPELL_TIERS } from './assumptions';
import { analyzeGenericText, analyzePerk, analyzeSpell, analyzeTrait, type PerkModel, type SpellModel, type TraitModel } from './effects';
import { evaluateQuick, type QuickEvaluation } from './evaluate';
import {
  poolTraitAllowed, resolveCandidatePool, type CandidateMode as PoolCandidateMode,
} from './candidatePools';
import { resolveSimScenario } from './scenarios';
import type {
  FusionPolicy, GoalWeights, OptimizerCandidateResult, OptimizerMove, OptimizerProgress, OptimizerRequest,
  OptimizerResult, ResolvedScenario, ScenarioObjective, SimMetrics,
} from './types';

const MAX_PARTY = 6;
const CANDIDATE_SHORTLIST_ALL = 56;
const CANDIDATE_SHORTLIST_POOL_MAX = 48;
const PARTNER_SHORTLIST_ALL = 48;
const PARTNER_SHORTLIST_POOL_MAX = 48;
const ROSTER_TRIES_ALL = 26;
const SPELL_POOL_PER_CLASS = 10;
const TRAIT_POOL = 64;
const PERK_POOL = 14;
const CARD_POOL = 8;
const ARCHIVE_LIMIT = 32;

/** Tunable, documented fusion-policy scoring coefficients (added to the corrected objective score). */
export const FUSION_POLICY_COEFFICIENTS = {
  /** 'prefer': added per filled primary slot that has a legal fusion partner. */
  preferPerFusedSlot: 0.05,
  /** 'prefer': added per original non-null fusion pair kept intact (tolerance before replacing existing fusions). */
  preferPerPreservedExistingPair: 0.05,
  /** 'require-all': penalty per filled slot still missing a fusion while evaluating best-effort candidates. */
  requireAllMissingSlotPenalty: 0.15,
} as const;

/** Clear-objective saturation guards / continuous quality weights (documented in assumptions + result notes). */
export const CLEAR_SCORE_COEFFICIENTS = {
  /** Fraction of the damage weight available as overkill/raw-damage quality beyond the clear cap. */
  overkillWeight: 0.15,
  /** Continuous log overkill quality: min(cap, log2(1 + overkill / targetHp)); cap 16 ~ 65,535x target HP overkill. */
  overkillQualityCap: 16,
  /** Canonical speed reference = sim.level * speedReferencePerLevel; absolute, never request-baseline relative. */
  speedReferencePerLevel: 10,
  /** Absolute speed quality = min(3, log2(1 + speed / canonicalRef)). */
  speedQualityCap: 3,
} as const;

const DEFAULT_FUSION_POLICY: FusionPolicy = 'prefer';

type Gear = { artifactTier: number; gemTier: number; relicRank: number; extraUpgrade: boolean };

interface EvalRecord {
  build: Build;
  sig: string;
  score: number;
  /** Corrected objective score before fusion-policy preference terms. */
  objectiveScore: number;
  coveragePct: number;
  quick: QuickEvaluation;
  cost: number;
  summary: OptimizerCandidateResult['metrics'];
  /** True when the build violates required/banned creature or trait constraints. */
  violates: boolean;
  /** Policy gate: require-all satisfaction or preserve-existing pair preservation (always true for any/prefer). */
  policySatisfied: boolean;
  fusedCount: number;
  preservedExistingPairs: number;
  /** Expected raw (uncapped) damage used by tie-breaks. */
  rawDamage: number;
}

interface Ctx {
  req: OptimizerRequest;
  data: AppData;
  index: DataIndexes;
  gear: Gear;
  baseline: EvalRecord | null;
  cache: Map<string, EvalRecord>;
  archive: EvalRecord[];
  judged: number;
  startTime: number;
  deadline: number;
  timedOut: boolean;
  scenario: ResolvedScenario;
  objective: ScenarioObjective;
  fusionPolicy: FusionPolicy;
  /** Original non-null fusion pairs (valid/legal under banned/self constraints) keyed by primary=>partner counts. */
  existingFusionPairCounts: Map<string, number>;
  existingFusionPairs: { primaryId: string; partnerId: string }[];
  shortlist: Creature[];
  partnerShortlist: Creature[];
  partnerCategoryLists: Map<string, Creature[]>;
  poolIds: Set<string>;
  poolLabel: string;
  poolSize: number;
  poolEligible: number;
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
  notes: string[];
  requiredCreatureIds: string[];
  bannedCreatureIds: Set<string>;
  requiredTraitIds: string[];
  bannedTraitIds: Set<string>;
  progress?: (p: OptimizerProgress) => void;
}

interface SearchState {
  working: Build;
  current: EvalRecord;
}

function deepClone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

function normalizeKey(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ');
}

function moveEnabled(ctx: Ctx, move: OptimizerMove): boolean {
  // Default all moves on for callers that predate the `roster` flag (the UI fills the full map).
  const moves = ctx.req.moves as Partial<Record<OptimizerMove, boolean>>;
  return moves[move] !== false;
}

function addNote(ctx: Ctx, note: string): void {
  if (!ctx.notes.includes(note)) ctx.notes.push(note);
}

function creatureHasBannedInnateTrait(ctx: Ctx, c: Creature | null | undefined): boolean {
  if (!c || !c.traitId) return false;
  return ctx.bannedTraitIds.has(c.traitId);
}

function creatureIdHasBannedInnateTrait(ctx: Ctx, id: string | null | undefined): boolean {
  if (!id) return false;
  return creatureHasBannedInnateTrait(ctx, ctx.index.creatureById.get(id));
}

function shouldAcceptCandidate(ctx: Ctx, rec: EvalRecord, current: EvalRecord): boolean {
  if (rec.violates) return false;
  if (current.violates) return true;
  // preserve-existing is a hard constraint: never accept a challenger that drops/replaces an existing fusion pair.
  if (ctx.fusionPolicy === 'preserve-existing') {
    if (!rec.policySatisfied) return false;
    if (!current.policySatisfied) return true;
  }
  // require-all: any policy-satisfying build beats an unsatisfied one, and a satisfied incumbent is never downgraded.
  if (ctx.fusionPolicy === 'require-all' && rec.policySatisfied !== current.policySatisfied) {
    return rec.policySatisfied;
  }
  return compareRecords(rec, current, ctx) < 0;
}

function continueSearch(ctx: Ctx): boolean {
  if (Date.now() > ctx.deadline) { ctx.timedOut = true; return false; }
  return true;
}

function emit(ctx: Ctx, phase: string, pct: number, detail?: string): void {
  ctx.progress?.({ phase, pct: Math.max(0, Math.min(100, Math.round(pct))), detail });
}

/* -------------------------------------------------------------------------- */
/* Build helpers                                                              */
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
    if (!s.nether) s.nether = { enabled: false, rarity: 0, traitIds: [null, null, null], spellIds: [null, null, null], extraGemSlots: 0, note: '' };
    if (!Array.isArray(s.nether.traitIds) || s.nether.traitIds.length !== 3) s.nether.traitIds = [null, null, null];
    if (!Array.isArray(s.nether.spellIds)) s.nether.spellIds = [null, null, null];
    if (typeof s.nether.extraGemSlots !== 'number') s.nether.extraGemSlots = 0;
    if (typeof s.nether.rarity !== 'number') s.nether.rarity = 0;
    if (!s.gems) s.gems = [];
  });
}

export function buildSignature(build: Build): string {
  const obj = {
    spec: build.specializationId,
    asc: !!build.ascensionAllSpecs,
    party: (build.party || []).map((s) => ({
      c: s.creatureId, f: s.fusionId,
      a: s.artifact ? { t: s.artifact.typeId, tr: s.artifact.tier, e: s.artifact.extraUpgrade, ss: s.artifact.statSlots, ts: s.artifact.trickSlots, sp: s.artifact.spellSlotId } : null,
      at: s.artifactTraitId,
      n: s.nether ? { e: s.nether.enabled, r: s.nether.rarity ?? 0, t: s.nether.traitIds ?? [null, null, null], s: s.nether.spellIds ?? [null, null, null], x: s.nether.extraGemSlots ?? 0 } : null,
      g: (s.gems || []).map((g) => [g.spellId, g.tier, g.propertyIds]),
    })),
    r: (build.relics || []).map((r) => [r.relicId, r.bearer, r.rank]),
    p: build.perkRanks, an: build.anointments, ca: build.cardTargets, gu: build.guildTargets,
  };
  return JSON.stringify(obj);
}

function slotFilled(s: PartySlot): boolean { return !!s.creatureId; }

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

function overkillDamageOf(m: SimMetrics, targetHp?: number): number {
  const hp = Math.max(1, targetHp ?? m.targetHp ?? m.encounterHp ?? 1);
  if (typeof m.overkillDamage === 'number') return Math.max(0, m.overkillDamage);
  return Math.max(0, rawDamageOf(m) - hp);
}

function fusionPairKey(primaryId: string, partnerId: string): string {
  return `${primaryId}=>${partnerId}`;
}

interface FusionStats {
  filledCount: number;
  fusedCount: number;
  preservedExistingPairs: number;
  policySatisfied: boolean;
}

/** Compute fusion count, original-pair preservation and policy satisfaction for a build. */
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

/** Policy preference term added to the corrected objective score (documented coefficients above). */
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
 * Deterministic total order for candidate selection/archive sorting (negative means `a` is better):
 * policy gate -> score (includes prefer/require-all policy terms) -> fusion policy tie-break ->
 * raw/uncapped damage -> overkill/clear margin -> lower clear turns -> survivability -> consistency -> signature.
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
  if (ctx.objective === 'clear') {
    const ta = clearTurnsOf(a.quick.expected);
    const tb = clearTurnsOf(b.quick.expected);
    if (ta !== tb) {
      if (ta == null) return 1;
      if (tb == null) return -1;
      return ta - tb;
    }
    const oa = overkillDamageOf(a.quick.expected);
    const ob = overkillDamageOf(b.quick.expected);
    if (Math.abs(oa - ob) > 1e-9) return ob - oa;
  } else {
    const ta = a.quick.expected.ttkTurns;
    const tb = b.quick.expected.ttkTurns;
    if (ta !== tb) {
      if (ta == null) return 1;
      if (tb == null) return -1;
      return ta - tb;
    }
  }
  if (Math.abs(a.quick.expected.teamHpRemainingPct - b.quick.expected.teamHpRemainingPct) > 1e-9) {
    return b.quick.expected.teamHpRemainingPct - a.quick.expected.teamHpRemainingPct;
  }
  const ca = a.summary.consistencyPct;
  const cb = b.summary.consistencyPct;
  if (ca !== cb) return cb - ca;
  return a.sig.localeCompare(b.sig);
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
  for (const [cid, tier] of Object.entries(build.cardTargets || {})) {
    const card = data.cards.find((c) => c.id === cid);
    const t = card?.tiers.find((x) => x.tier === Math.min(3, Math.max(1, tier || 0)));
    if (t) cardsCount += t.required;
  }
  return Math.round(brimstone + piety / 5 + cardsCount * 100);
}

/* -------------------------------------------------------------------------- */
/* Heuristics for pre-ranking candidates                                      */
/* -------------------------------------------------------------------------- */

const STATUS_WEIGHT: Record<string, number> = {
  burning: 60, poisoned: 35, bleeding: 18, weak: 12, vulnerable: 24, berserk: 8, scorned: 14,
  silenced: 8, frozen: 16, disarmed: 6, cursed: 5, blind: 5, confused: 5, sleeping: 5, snared: 5,
  stone: 5, invisible: 4, defensive: 8, agile: 6, arcane: 4, barrier: 8, blighted: 4,
  bomb: 8, feared: 4, inverted: 4, leeching: 4, mania: 4, mending: 8, proficient: 6, protected: 6,
  rebirth: 6, repelling: 4, savage: 4, shelled: 6, splashing: 4, taunting: 6, warded: 6,
};

const START_STATUS_WEIGHT: Record<string, number> = {
  burning: 120, poisoned: 70, bleeding: 25, weak: 25, vulnerable: 45, frozen: 30, berserk: 12,
  scorned: 20, silenced: 15, disarmed: 12, cursed: 10, blind: 10, confused: 10, sleeping: 10,
  snared: 10, stone: 10, taunting: 8,
};

const ALLY_STATUS_WEIGHT: Record<string, number> = {
  burning: 0, poisoned: 0, bleeding: 0, weak: 0, vulnerable: 0, berserk: 6, scorned: 0,
  defensive: 8, agile: 6, barrier: 8, proficient: 6, protected: 6, mending: 8, savage: 6,
  shelled: 6, warded: 6, leeching: 4, arcane: 4,
};

function statusesScore(list: readonly string[] | undefined, weights: Record<string, number>): number {
  if (!list) return 0;
  let s = 0;
  for (const st of list) s += weights[st] ?? 0;
  return s;
}

function traitHeuristic(m: TraitModel): number {
  let s = 0;
  // BasePassiveModel: every modeled numeric/triggered field is included so high-impact partners
  // (e.g. Bloodline's alwaysStrong team effect) rank into the partner shortlist.
  s += (m.dealtPct.attack + m.dealtPct.spell + m.dealtPct.indirect) * 130;
  for (const v of Object.values(m.statPct)) s += (v ?? 0) * 60;
  s += m.takenLessPct * 55;
  for (const v of Object.values(m.statusTakenLess ?? {})) s += (v ?? 0) * 30;
  s += (m.indirectTakenLessPct ?? 0) * 30;
  s += m.extraAttacks * 170;
  s += m.spellPotencyPct * 110;
  s += m.barrierPct * 20;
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
    s += (p.chance ?? 0) * (START_STATUS_WEIGHT[p.status] ?? STATUS_WEIGHT[p.status] ?? 0) * 0.9;
  }
  // TraitModel specifics.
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
  if (m.teamWide) {
    s = s * 1.25 + 25;
  }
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
  return Math.max(0, s);
}

function spellHeuristic(m: SpellModel): number {
  if (!m.modeled) return 0;
  let s = 0;
  if (m.damage) {
    const tier = SPELL_TIERS.find((t) => t.key === m.damage!.tier.key);
    s += (tier?.potency ?? 1) * 100;
    if (m.damage.targets === 'all') s += 25;
    if (m.damage.targets === 'chain') s += 30;
    if (m.conditional) s += 10;
  }
  if (m.applies.includes('burning')) s += 55;
  if (m.applies.includes('vulnerable')) s += 30;
  if (m.applies.includes('weak')) s += 12;
  if (m.razeTurns) s += 55;
  if (m.extendBurning != null) s += 35;
  if (m.boostBurningPotency != null) s += 35;
  if (m.conflagrationPct) s += 35;
  return s;
}

function genericPassiveScore(model: { dealtPct: { attack: number; spell: number; indirect: number }; statPct: Partial<Record<string, number>>; takenLessPct: number; extraAttacks: number; spellPotencyPct: number }): number {
  let s = (model.dealtPct.attack + model.dealtPct.spell + model.dealtPct.indirect) * 120;
  for (const v of Object.values(model.statPct)) s += (v ?? 0) * 45;
  s += model.takenLessPct * 45;
  s += model.extraAttacks * 150;
  s += model.spellPotencyPct * 80;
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

/* -------------------------------------------------------------------------- */
/* Context setup                                                              */
/* -------------------------------------------------------------------------- */

function buildContext(req: OptimizerRequest, data: AppData, index: DataIndexes, start: number, progress: Ctx['progress']): Ctx {
  const gear: Gear = req.sim.gearMode === 'max'
    ? { ...SIM_CONSTANTS.maxGear }
    : { ...SIM_CONSTANTS.benchmarkGear };
  const scenario = resolveSimScenario(req.sim, data, index);
  const requestedPolicy = req.fusionPolicy;
  const fusionPolicy: FusionPolicy = requestedPolicy === 'any' || requestedPolicy === 'prefer'
    || requestedPolicy === 'require-all' || requestedPolicy === 'preserve-existing'
    ? requestedPolicy
    : DEFAULT_FUSION_POLICY;
  const ctx: Ctx = {
    req, data, index, gear, baseline: null, cache: new Map(), archive: [], judged: 0,
    startTime: start, deadline: start + Math.max(500, req.timeBudgetMs), timedOut: false,
    scenario, objective: scenario.objective, fusionPolicy,
    existingFusionPairCounts: new Map(), existingFusionPairs: [],
    shortlist: [], partnerShortlist: [], partnerCategoryLists: new Map(), poolIds: new Set(), poolLabel: 'All creatures', poolSize: 0, poolEligible: 0,
    skippedNoStats: 0, allCreatureCount: 0, traitPool: [], traitScore: new Map(),
    topSpellsByClass: new Map(), topSpellsAll: [], topPerks: [], topCards: [], relicsByStat: new Map(), allRelics: [],
    notes: [], requiredCreatureIds: [], bannedCreatureIds: new Set(), requiredTraitIds: [], bannedTraitIds: new Set(), progress,
  };
  normalizeParty(req.build);
  if (requestedPolicy && requestedPolicy !== fusionPolicy) {
    addNote(ctx, `Unknown fusion policy "${String(requestedPolicy)}"; using default "${DEFAULT_FUSION_POLICY}".`);
  }

  // Required / banned names -> ids
  const byName = index.creatureByName;
  for (const name of req.requiredCreatureNames || []) {
    const c = byName.get(normalizeKey(name));
    if (c) {
      if (!c.baseStats) addNote(ctx, `Required creature has no wiki base stats and cannot be simulated: ${name}`);
      else if (!ctx.requiredCreatureIds.includes(c.id)) ctx.requiredCreatureIds.push(c.id);
    } else if (name.trim()) addNote(ctx, `Required creature not found: ${name}`);
  }
  for (const name of req.bannedCreatureNames || []) {
    const c = byName.get(normalizeKey(name));
    if (c) ctx.bannedCreatureIds.add(c.id);
    else if (name.trim()) addNote(ctx, `Banned creature not found: ${name}`);
  }
  for (const rid of ctx.requiredCreatureIds) {
    if (ctx.bannedCreatureIds.has(rid)) {
      const c = index.creatureById.get(rid);
      addNote(ctx, `Required creature ${c?.name ?? rid} is also banned and cannot be included.`);
    }
  }
  for (const name of req.requiredTraitNames || []) {
    const t = data.traits.find((x) => normalizeKey(x.name) === normalizeKey(name));
    if (t && !ctx.requiredTraitIds.includes(t.id)) ctx.requiredTraitIds.push(t.id);
    else if (name.trim() && !t) addNote(ctx, `Required trait not found: ${name}`);
  }
  for (const name of req.bannedTraitNames || []) {
    const t = data.traits.find((x) => normalizeKey(x.name) === normalizeKey(name));
    if (t) ctx.bannedTraitIds.add(t.id);
    else if (name.trim()) addNote(ctx, `Banned trait not found: ${name}`);
  }
  for (const rid of ctx.requiredCreatureIds) {
    const c = index.creatureById.get(rid);
    if (creatureHasBannedInnateTrait(ctx, c)) {
      const trait = c?.traitId ? index.traitById.get(c.traitId) : null;
      addNote(ctx, `Required creature ${c?.name ?? rid} has banned innate/fused trait ${trait?.name ?? c?.traitId} and cannot satisfy both constraints.`);
    }
  }

  // Existing non-null fusion pairs captured from the original build: kept eligible even when the partner is
  // outside the selected candidate pool, and used by prefer (bonus) / preserve-existing (hard constraint).
  for (const slot of req.build.party) {
    if (!slot.creatureId || !slot.fusionId) continue;
    if (slot.creatureId === slot.fusionId) continue;
    if (ctx.bannedCreatureIds.has(slot.fusionId)) continue;
    if (creatureIdHasBannedInnateTrait(ctx, slot.fusionId)) continue;
    if (!index.creatureById.has(slot.fusionId)) continue;
    ctx.existingFusionPairs.push({ primaryId: slot.creatureId, partnerId: slot.fusionId });
    const key = fusionPairKey(slot.creatureId, slot.fusionId);
    ctx.existingFusionPairCounts.set(key, (ctx.existingFusionPairCounts.get(key) ?? 0) + 1);
  }

  // Relics
  ctx.allRelics = [...data.relics].sort((a, b) => a.name.localeCompare(b.name));
  for (const r of ctx.allRelics) {
    const key = r.statBonus || '';
    if (!ctx.relicsByStat.has(key)) ctx.relicsByStat.set(key, []);
    ctx.relicsByStat.get(key)!.push(r);
  }

  // Spells ranked per class and overall.
  const allSpells: { spell: Spell; score: number; castable: boolean }[] = [];
  for (const s of data.spells) {
    const m = analyzeSpell(s);
    const score = spellHeuristic(m);
    allSpells.push({ spell: s, score, castable: m.modeled && (m.damage != null || m.razeTurns != null || m.extendBurning != null || m.boostBurningPotency != null || m.applies.length > 0) });
  }
  const classes = ['Chaos', 'Death', 'Life', 'Nature', 'Sorcery'];
  for (const klass of classes) {
    const list = allSpells.filter((x) => x.spell.klass === klass && x.castable && x.score > 0)
      .sort((a, b) => b.score - a.score || a.spell.name.localeCompare(b.spell.name))
      .slice(0, SPELL_POOL_PER_CLASS)
      .map((x) => x.spell);
    ctx.topSpellsByClass.set(klass, list);
  }
  ctx.topSpellsAll = allSpells.filter((x) => x.castable && analyzeSpell(x.spell).damage != null)
    .sort((a, b) => b.score - a.score || a.spell.name.localeCompare(b.spell.name))
    .slice(0, 10)
    .map((x) => x.spell);

  // Perks (eligible Anointments) ranked.
  const perkList: { perk: Perk; score: number }[] = [];
  for (const p of data.perks) {
    if (!p.anointmentEligible || p.ascension) continue;
    const m = analyzePerk(p, Math.max(1, p.ranks || 1));
    if (!m.modeled) continue;
    const score = perkHeuristic(m);
    if (score > 0) perkList.push({ perk: p, score });
  }
  ctx.topPerks = perkList.sort((a, b) => b.score - a.score || a.perk.name.localeCompare(b.perk.name))
    .slice(0, PERK_POOL).map((x) => x.perk);

  // Card sets ranked by parsed modeled effects across tiers 1-3.
  const cardList: { card: CardSet; score: number }[] = [];
  for (const card of data.cards) {
    let score = 0;
    for (const t of card.tiers) {
      const res = analyzeGenericText(`${card.family} T${t.tier}`, t.text);
      if (res.modeled) score += genericPassiveScore(res.passive);
    }
    if (score > 0) cardList.push({ card, score });
  }
  ctx.topCards = cardList.sort((a, b) => b.score - a.score || a.card.family.localeCompare(b.card.family)).slice(0, CARD_POOL);

  // Candidate creature pool resolved through the shared candidatePools module.
  const poolMode = req.candidateMode as PoolCandidateMode;
  const pool = resolveCandidatePool({
    data,
    index,
    build: req.build,
    mode: poolMode,
    customIds: req.customPoolIds,
    hardMaxRd: req.acquisition.hardMaxRd,
    bannedCreatureIds: ctx.bannedCreatureIds,
    requiredCreatureIds: ctx.requiredCreatureIds,
  });
  ctx.allCreatureCount = pool.totalCount;
  ctx.poolLabel = pool.poolLabel;
  ctx.poolSize = pool.creatures.length;
  ctx.poolEligible = pool.eligibleCount;
  ctx.skippedNoStats = pool.skippedNoStats;
  ctx.poolIds = new Set(pool.creatures.map((c) => c.id));
  if (req.candidateMode === 'custom' && (!req.customPoolIds || req.customPoolIds.length === 0)) {
    addNote(ctx, 'Custom pool has no creature IDs; only required creatures can be used.');
  }

  const mode = req.candidateMode;
  const isAll = mode === 'all';
  const isBuild = mode === 'build';
  const poolLen = pool.creatures.length;
  const shortlistLimit = isAll
    ? CANDIDATE_SHORTLIST_ALL
    : isBuild
      ? Math.max(poolLen, 16)
      : poolLen <= 32
        ? poolLen
        : CANDIDATE_SHORTLIST_POOL_MAX;

  const scored = pool.creatures.map((c) => ({ c, s: creatureHeuristic(c, index) }))
    .sort((a, b) => b.s - a.s || a.c.name.localeCompare(b.c.name));
  const short: Creature[] = [];
  const addShort = (c: Creature, allowOverflow = false) => {
    if (creatureHasBannedInnateTrait(ctx, c)) return false;
    if (!allowOverflow && short.length >= shortlistLimit) return false;
    if (short.some((x) => x.id === c.id)) return false;
    short.push(c);
    return true;
  };
  // Required creatures first (already force-added to the pool by resolveCandidatePool).
  for (const id of ctx.requiredCreatureIds) {
    const c = index.creatureById.get(id);
    if (c && ctx.poolIds.has(c.id) && !ctx.bannedCreatureIds.has(c.id)) addShort(c, true);
  }
  // Keep every Efreet from a burning-themed pool reachable for fusion/primary ordering (legacy test pool contract).
  if (pool.theme === 'burning') {
    for (const { c } of scored) {
      if (/efreet/i.test(c.family) || /efreet/i.test(c.name)) addShort(c, true);
    }
  }
  for (const { c } of scored) {
    if (short.length >= shortlistLimit) break;
    addShort(c);
  }
  ctx.shortlist = short;

  // Partner shortlist: overall ranking plus explicit diversity slots by trait dimension (teamwide, Cana,
  // extra attacks, offense) so seeds/sweeps see partners beyond the raw stat/trait total. Existing fusion
  // partners are always eligible even when they are outside the selected candidate pool.
  const partnerLimit = isAll
    ? PARTNER_SHORTLIST_ALL
    : isBuild
      ? Math.max(poolLen, 16)
      : poolLen <= 32
        ? poolLen
        : PARTNER_SHORTLIST_POOL_MAX;
  const partnerAnalyzed = pool.creatures.map((c) => {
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
  // Required creatures and all existing fusion partners (in-pool or off-pool) are protected entries.
  for (const id of ctx.requiredCreatureIds) {
    const c = index.creatureById.get(id);
    if (c && ctx.poolIds.has(c.id) && !ctx.bannedCreatureIds.has(c.id)) addPartner(c);
  }
  for (const slot of req.build.party) {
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
  // Fill with the overall ranking first so seeds/sweeps start from the strongest general partners.
  for (const { c } of partnerRanked) {
    if (partners.length >= partnerCapacity) break;
    addPartner(c);
  }
  // Inject category representatives by replacing the lowest-ranked non-protected tail entries, keeping
  // the shortlist size capped while guaranteeing teamwide/Cana/extra-attack/offense/trait diversity.
  let replaceIdx = partners.length - 1;
  for (const c of categoryReps) {
    if (partners.some((x) => x.id === c.id)) continue;
    if (partners.length < partnerCapacity) {
      addPartner(c);
    } else if (replaceIdx >= protectedPartnerCount) {
      while (replaceIdx >= protectedPartnerCount && partners[replaceIdx] && categoryReps.some((rep) => rep.id === partners[replaceIdx].id)) {
        replaceIdx -= 1;
      }
      if (replaceIdx >= protectedPartnerCount) {
        partners[replaceIdx] = c;
        replaceIdx -= 1;
      }
    }
  }
  ctx.partnerShortlist = partners;

  // Trait pool (Artifact Trait & Nether targets). Theme pools scope traits with poolTraitAllowed;
  // non-theme pools keep the global top trait pool; required traits are force-added.
  const traitCandidates: Trait[] = [];
  for (const t of data.traits) {
    if (ctx.bannedTraitIds.has(t.id)) continue;
    if (!poolTraitAllowed(t, {
      mode: poolMode,
      poolCreatureIds: ctx.poolIds,
      requiredTraitIds: ctx.requiredTraitIds,
    })) continue;
    const m = analyzeTrait(t);
    const score = traitHeuristic(m);
    if (score <= 0 && !ctx.requiredTraitIds.includes(t.id)) continue;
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
    if (t) ctx.traitScore.set(t.id, 1000);
  }
  ctx.traitPool = traitCandidates
    .sort((a, b) => (ctx.traitScore.get(b.id) ?? 0) - (ctx.traitScore.get(a.id) ?? 0) || a.name.localeCompare(b.name))
    .slice(0, TRAIT_POOL);

  return ctx;
}

/* -------------------------------------------------------------------------- */
/* Auto-fill moves                                                            */
/* -------------------------------------------------------------------------- */

const STAT_MOD_ID: Record<string, string> = {
  health: 'artmod:health', attack: 'artmod:attack', intelligence: 'artmod:intelligence', defense: 'artmod:defense', speed: 'artmod:speed',
};

const GEM_DEFAULT_PROP_IDS = ['gemprop:increaseddamage', 'gemprop:defensepenetration', 'gemprop:castsonextraenemy'];

function artifactEmpty(art: PartySlot['artifact']): boolean {
  return !art.typeId && (art.tier || 1) <= 1 && !art.extraUpgrade && art.spellSlotId == null
    && !(art.statSlots || []).some(Boolean) && !(art.trickSlots || []).some(Boolean);
}

function fillArtifactSlot(slot: PartySlot, ctx: Ctx): void {
  const tier = ctx.gear.artifactTier;
  const extra = ctx.gear.extraUpgrade;
  const role = roleStat(slot, ctx.index);
  const typeId = role === 'intelligence' ? 'staff' : 'sword';
  slot.artifact.typeId = typeId;
  slot.artifact.tier = tier;
  slot.artifact.extraUpgrade = extra;
  const unlockedStats: number[] = [];
  if (tier >= 3) unlockedStats.push(0);
  if (tier >= 10) unlockedStats.push(1);
  if (tier >= 35) unlockedStats.push(2);
  const statSlots: (string | null)[] = [null, null, null];
  const primaryMod = STAT_MOD_ID[role] ?? 'artmod:intelligence';
  for (const si of unlockedStats) statSlots[si] = primaryMod;
  slot.artifact.statSlots = statSlots;
  const trickSlots: (string | null)[] = [null, null];
  if (tier >= 5) trickSlots[0] = role === 'intelligence' ? 'artmod:spellpotency' : 'artmod:attackdamage';
  if (tier >= 25) trickSlots[1] = 'artmod:damagereduction';
  slot.artifact.trickSlots = trickSlots;
  slot.artifact.spellSlotId = tier >= 50 ? (ctx.topSpellsAll[0]?.id ?? null) : null;
}

/** Preserve an incumbent artifact when legal; only repair locked/unknown fields or fill an empty slot. */
function ensureArtifactSlot(slot: PartySlot, ctx: Ctx): void {
  if (!slotFilled(slot)) return;
  const art = slot.artifact;
  normalizeArtifactShape(art);
  const type = art.typeId ? ctx.index.artifactTypeById.get(art.typeId) : null;
  if (!type || artifactEmpty(art)) {
    fillArtifactSlot(slot, ctx);
    return;
  }
  const maxTier = ctx.data.rules.artifactRules.maxTier;
  art.tier = Math.max(1, Math.min(maxTier, Math.round(art.tier || 1)));
  if (art.extraUpgrade && art.tier < 50) art.extraUpgrade = false;
  if (art.tier < 50) art.spellSlotId = null;
  else if (art.spellSlotId && !ctx.index.spellById.has(art.spellSlotId)) art.spellSlotId = null;
  const statTiers = [3, 10, 35];
  art.statSlots = art.statSlots.map((modId, i) => {
    if (!modId) return null;
    const mod = ctx.index.artModById.get(modId);
    if (!mod || mod.category !== 'stat' || art.tier < statTiers[i]) return null;
    return modId;
  }) as [string | null, string | null, string | null];
  const trickTiers = [5, 25];
  art.trickSlots = art.trickSlots.map((modId, i) => {
    if (!modId) return null;
    const mod = ctx.index.artModById.get(modId);
    if (!mod || mod.category !== 'trick' || art.tier < trickTiers[i]) return null;
    return modId;
  }) as [string | null, string | null];
}

function normalizeArtifactShape(art: PartySlot['artifact']): void {
  if (!art) return;
  if (!Array.isArray(art.statSlots) || art.statSlots.length !== 3) art.statSlots = [null, null, null];
  if (!Array.isArray(art.trickSlots) || art.trickSlots.length !== 2) art.trickSlots = [null, null];
}

/** Initial auto-fill: reset enabled artifacts to the configured gear target (tier, stat/trick slots, spell). */
function fillArtifactsInitial(build: Build, ctx: Ctx): void {
  for (const slot of build.party) {
    if (!slotFilled(slot)) continue;
    fillArtifactSlot(slot, ctx);
  }
}

/** Structural repair: preserve incumbent legal artifacts and only fill/repair what is missing or invalid. */
function fillArtifacts(build: Build, ctx: Ctx): void {
  for (const slot of build.party) {
    if (!slotFilled(slot)) continue;
    ensureArtifactSlot(slot, ctx);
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

function defaultGemProperties(ctx: Ctx, tier: number): (string | null)[] {
  const allowed = propSlotsForTier(tier);
  const props: (string | null)[] = [null, null, null];
  for (let pi = 0; pi < allowed && pi < 3; pi += 1) props[pi] = GEM_DEFAULT_PROP_IDS[pi] ?? null;
  return props;
}

/** Auto-fill an empty/new Spell Gem slot (default class spells + properties). */
function fillGemSlot(slot: PartySlot, ctx: Ctx): void {
  const tier = ctx.gear.gemTier;
  const klass = effectiveClass(slot, ctx.index);
  const spells = (ctx.topSpellsByClass.get(klass) ?? []).slice(0, 3);
  slot.gems = [0, 1, 2].map((gi) => {
    const sp = spells[gi];
    if (!sp) return { spellId: null, tier: 1, propertyIds: [null, null, null] as (string | null)[] };
    return { spellId: sp.id, tier, propertyIds: defaultGemProperties(ctx, tier) };
  });
}

/**
 * Preserve incumbent gems where legal. Repair only:
 * - empty/new slots (fill defaults),
 * - missing property jewels for the gem tier (e.g. user stripped properties),
 * - class-mismatched spells after a primary/fusion effective-class change (keep tier/properties and spell slot order),
 * - duplicate spell copies within a slot.
 */
function ensureGemSlot(slot: PartySlot, ctx: Ctx): void {
  if (!slotFilled(slot)) return;
  if (!Array.isArray(slot.gems) || slot.gems.length === 0) {
    fillGemSlot(slot, ctx);
    return;
  }
  normalizePartyGemsShape(slot);
  if (slot.gems.every((g) => !g.spellId)) {
    fillGemSlot(slot, ctx);
    return;
  }
  const klass = effectiveClass(slot, ctx.index);
  const classSpells = ctx.topSpellsByClass.get(klass) ?? [];
  const usedSpells = new Set<string>();
  for (let gi = 0; gi < slot.gems.length; gi += 1) {
    const gem = slot.gems[gi];
    if (!gem) continue;
    if (!Number.isFinite(gem.tier)) gem.tier = 1;
    gem.tier = Math.max(1, Math.min(ctx.data.rules.spellGemRules.maxTier, Math.round(gem.tier || 1)));
    if (!Array.isArray(gem.propertyIds)) gem.propertyIds = [null, null, null];
    while (gem.propertyIds.length < 3) gem.propertyIds.push(null);
    if (gem.propertyIds.length > 3) gem.propertyIds = gem.propertyIds.slice(0, 3);
    const allowedProps = propSlotsForTier(gem.tier);
    const existingProps = gem.propertyIds.filter(Boolean) as string[];
    if (gem.spellId && existingProps.length === 0 && allowedProps > 0) {
      // Fill missing jewel selections (all-null property arrays) without touching existing jewels.
      const defaults = defaultGemProperties(ctx, gem.tier);
      for (let pi = 0; pi < allowedProps && pi < 3; pi += 1) {
        if (!gem.propertyIds[pi]) gem.propertyIds[pi] = defaults[pi] ?? null;
      }
    }
    for (let pi = allowedProps; pi < 3; pi += 1) gem.propertyIds[pi] = null;
    // Clear duplicate/unknown properties deterministically (keeps first).
    const seenProps = new Set<string>();
    for (let pi = 0; pi < 3; pi += 1) {
      const pid = gem.propertyIds[pi];
      if (!pid) continue;
      if (!ctx.index.gemPropById.has(pid) || seenProps.has(pid)) gem.propertyIds[pi] = null;
      else seenProps.add(pid);
    }
    if (!gem.spellId) continue;
    const spell = ctx.index.spellById.get(gem.spellId);
    if (!spell) {
      gem.spellId = null;
      continue;
    }
    const mismatch = klass && gemSpellClass(gem, ctx) !== klass;
    const duplicate = usedSpells.has(gem.spellId);
    if (mismatch || duplicate) {
      const replacement = classSpells.find((sp) => !usedSpells.has(sp.id));
      if (replacement && (mismatch || replacement.id !== gem.spellId)) {
        gem.spellId = replacement.id;
      } else if (duplicate) {
        gem.spellId = null;
      }
    }
    if (gem.spellId) usedSpells.add(gem.spellId);
  }
  if (slot.gems.every((g) => !g.spellId)) fillGemSlot(slot, ctx);
}

function normalizePartyGemsShape(slot: PartySlot): void {
  for (let gi = 0; gi < slot.gems.length; gi += 1) {
    const g = slot.gems[gi];
    if (!g) slot.gems[gi] = { spellId: null, tier: 1, propertyIds: [null, null, null] };
    else {
      if (!Array.isArray(g.propertyIds)) g.propertyIds = [null, null, null];
      if (typeof g.tier !== 'number') g.tier = 1;
    }
  }
}

/** Initial auto-fill: reset enabled gems to configured tier/properties and class spells. */
function fillGemsInitial(build: Build, ctx: Ctx): void {
  for (const slot of build.party) {
    if (!slotFilled(slot)) continue;
    fillGemSlot(slot, ctx);
  }
}

/** Structural repair: preserve incumbent legal gems and only fill/repair missing or class-mismatched entries. */
function fillGems(build: Build, ctx: Ctx): void {
  for (const slot of build.party) {
    if (!slotFilled(slot)) continue;
    ensureGemSlot(slot, ctx);
  }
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

function nextBestTrait(build: Build, ctx: Ctx, exclude: Set<string>): Trait | null {
  for (const t of ctx.traitPool) {
    if (exclude.has(t.id)) continue;
    if (ctx.bannedTraitIds.has(t.id)) continue;
    const conflict = traitAlreadyInParty(build, t.id, ctx);
    if (conflict) continue;
    return t;
  }
  return null;
}

function traitPresentInParty(build: Build, traitId: string, ctx: Ctx): boolean {
  for (const slot of build.party) {
    if (!slotFilled(slot)) continue;
    const primary = ctx.index.creatureById.get(slot.creatureId!);
    if (primary?.traitId === traitId) return true;
    const partner = slot.fusionId ? ctx.index.creatureById.get(slot.fusionId) : null;
    if (partner?.traitId === traitId) return true;
    if (slot.artifactTraitId === traitId) return true;
    if (slot.nether?.enabled && (slot.nether.traitIds || []).includes(traitId)) return true;
  }
  return false;
}

type TraitTarget =
  | { slot: PartySlot; kind: 'artifact' }
  | { slot: PartySlot; kind: 'nether'; index: number };

function assignTraitTarget(target: TraitTarget, traitId: string): void {
  if (target.kind === 'artifact') target.slot.artifactTraitId = traitId;
  else target.slot.nether.traitIds[target.index] = traitId;
}

function freeTraitTargets(build: Build): TraitTarget[] {
  const out: TraitTarget[] = [];
  for (const slot of build.party) {
    if (!slotFilled(slot)) continue;
    if (slot.artifact.tier >= 15 && !slot.artifactTraitId) out.push({ slot, kind: 'artifact' });
    if (slot.artifact.tier >= 50 && slot.artifact.extraUpgrade && slot.nether?.enabled) {
      for (let ni = 0; ni < 3; ni += 1) {
        if (!slot.nether.traitIds[ni]) out.push({ slot, kind: 'nether', index: ni });
      }
    }
  }
  return out;
}

function replaceableTraitTargets(build: Build, protectedTraits: Set<string>): TraitTarget[] {
  const out: TraitTarget[] = [];
  for (const slot of build.party) {
    if (!slotFilled(slot)) continue;
    if (slot.artifactTraitId && !protectedTraits.has(slot.artifactTraitId)) out.push({ slot, kind: 'artifact' });
    if (slot.artifact.tier >= 50 && slot.artifact.extraUpgrade && slot.nether?.enabled) {
      for (let ni = 0; ni < 3; ni += 1) {
        const tid = slot.nether.traitIds[ni];
        if (tid && !protectedTraits.has(tid)) out.push({ slot, kind: 'nether', index: ni });
      }
    }
  }
  return out;
}

/**
 * Preserve incumbent Artifact Trait / Nether trait choices when legal and fill missing/empty slots
 * (initial auto-fill, newly filled roster slots, or structurally invalid choices). Required traits
 * are ensured first (free slot first, then replacing a non-required trait) so structural challengers
 * can never silently drop them. Nether spellIds are user data and are never touched.
 */
function fillTraits(build: Build, ctx: Ctx): void {
  const required = ctx.requiredTraitIds.filter((id) => !ctx.bannedTraitIds.has(id));
  const requiredSet = new Set(required);

  for (const slot of build.party) {
    if (!slot) continue;
    normalizePartySlotGear(slot);
    if (!slotFilled(slot)) continue;
    const art = slot.artifact;
    if (art.tier < 15) {
      slot.artifactTraitId = null;
    } else if (slot.artifactTraitId && (ctx.bannedTraitIds.has(slot.artifactTraitId) || !ctx.index.traitById.has(slot.artifactTraitId))) {
      slot.artifactTraitId = null;
    }
    const nether = slot.nether;
    if (art.tier >= 50 && art.extraUpgrade) {
      nether.enabled = true;
      nether.rarity = nether.rarity || 0;
      nether.extraGemSlots = nether.extraGemSlots || 0;
      nether.traitIds = nether.traitIds.map((tid) => (
        tid && !ctx.bannedTraitIds.has(tid) && ctx.index.traitById.has(tid) ? tid : null
      ));
    } else {
      nether.enabled = false;
      nether.traitIds = [null, null, null];
    }
  }

  // Required traits first: place into a free slot, else replace a non-required trait.
  for (const rt of required) {
    if (traitPresentInParty(build, rt, ctx)) continue;
    const free = freeTraitTargets(build);
    if (free.length > 0) {
      assignTraitTarget(free[0], rt);
      continue;
    }
    const replaceable = replaceableTraitTargets(build, requiredSet);
    if (replaceable.length > 0) {
      assignTraitTarget(replaceable[0], rt);
      continue;
    }
    const t = ctx.index.traitById.get(rt);
    addNote(ctx, `Required trait could not be placed: ${t?.name ?? rt}`);
  }

  // Fill remaining empty artifact/nether trait slots from the ranked trait pool (skipping conflicts).
  const emptyExclude = new Set<string>();
  for (const slot of build.party) {
    if (!slotFilled(slot)) continue;
    const art = slot.artifact;
    if (art.tier >= 15 && !slot.artifactTraitId) {
      const t = nextBestTrait(build, ctx, emptyExclude);
      if (t) slot.artifactTraitId = t.id;
    }
    if (art.tier >= 50 && art.extraUpgrade) {
      const nether = slot.nether;
      for (let ni = 0; ni < 3; ni += 1) {
        if (nether.traitIds[ni]) continue;
        const t = nextBestTrait(build, ctx, emptyExclude);
        if (!t) break;
        nether.traitIds[ni] = t.id;
      }
    }
  }
}

function normalizePartySlotGear(slot: PartySlot): void {
  normalizeArtifactShape(slot.artifact);
  if (!slot.nether) slot.nether = { enabled: false, rarity: 0, traitIds: [null, null, null], spellIds: [null, null, null], extraGemSlots: 0, note: '' };
  if (!Array.isArray(slot.nether.traitIds) || slot.nether.traitIds.length !== 3) {
    const cur = Array.isArray(slot.nether.traitIds) ? slot.nether.traitIds : [];
    slot.nether.traitIds = [cur[0] ?? null, cur[1] ?? null, cur[2] ?? null];
  }
  if (!Array.isArray(slot.nether.spellIds)) slot.nether.spellIds = [null, null, null];
  if (!Array.isArray(slot.gems)) slot.gems = [];
}

function sanitizeRelicsHardRd(build: Build, ctx: Ctx): void {
  const hardRd = ctx.req.acquisition.hardMaxRd;
  if (hardRd != null && hardRd < 65) build.relics = [];
}

/** Initial auto-fill: reset enabled relics to the role-matched target relic at the configured rank. */
function fillRelicsInitial(build: Build, ctx: Ctx): void {
  build.relics = [];
  const hardRd = ctx.req.acquisition.hardMaxRd;
  if (hardRd != null && hardRd < 65) return;
  const used = new Set<string>();
  let pi = 0;
  for (let i = 0; i < build.party.length; i += 1) {
    const slot = build.party[i];
    if (!slotFilled(slot)) continue;
    const role = roleStat(slot, ctx.index);
    const statName = role === 'intelligence' ? 'Intelligence' : 'Attack';
    let pool = (ctx.relicsByStat.get(statName) ?? []).filter((r) => !used.has(r.id));
    if (pool.length === 0) pool = ctx.allRelics.filter((r) => !used.has(r.id));
    const relic = pool[0];
    if (!relic) break;
    used.add(relic.id);
    build.relics.push({ id: `relic_opt_${pi}`, relicId: relic.id, bearer: i, rank: ctx.gear.relicRank });
    pi += 1;
  }
}

/** Structural repair: preserve incumbent legal relics and fill missing bearer slots at target rank. */
function fillRelics(build: Build, ctx: Ctx): void {
  const hardRd = ctx.req.acquisition.hardMaxRd;
  if (hardRd != null && hardRd < 65) { build.relics = []; return; }
  const existing = Array.isArray(build.relics) ? build.relics : [];
  const usedRelics = new Set<string>();
  const usedBearers = new Set<number>();
  const kept: typeof build.relics = [];
  for (const r of existing) {
    if (!r || !r.relicId) continue;
    if (!ctx.index.relicById.has(r.relicId)) continue;
    if (usedRelics.has(r.relicId)) continue;
    if (typeof r.bearer !== 'number' || r.bearer < 0 || r.bearer >= MAX_PARTY || usedBearers.has(r.bearer)) continue;
    const rank = Math.max(1, Math.min(100, Math.round(r.rank || 1)));
    usedRelics.add(r.relicId);
    usedBearers.add(r.bearer);
    kept.push({ ...r, rank });
  }
  const usedIds = new Set(kept.map((r) => r.id));
  for (let i = 0; i < build.party.length; i += 1) {
    const slot = build.party[i];
    if (!slotFilled(slot) || usedBearers.has(i)) continue;
    const role = roleStat(slot, ctx.index);
    const statName = role === 'intelligence' ? 'Intelligence' : 'Attack';
    let pool = (ctx.relicsByStat.get(statName) ?? []).filter((r) => !usedRelics.has(r.id));
    if (pool.length === 0) pool = ctx.allRelics.filter((r) => !usedRelics.has(r.id));
    const relic = pool[0];
    if (!relic) break;
    let rid = `relic_opt_${i}`;
    let suffix = 1;
    while (usedIds.has(rid)) { rid = `relic_opt_${i}_${suffix}`; suffix += 1; }
    usedRelics.add(relic.id);
    usedBearers.add(i);
    usedIds.add(rid);
    kept.push({ id: rid, relicId: relic.id, bearer: i, rank: ctx.gear.relicRank });
  }
  build.relics = kept;
}

/**
 * Repair perk/anointment legality and hard-RD availability in place:
 * unknown perks removed, ranks clamped to the perk max, anointments deduped/eligible/capped,
 * and anointments cleared when acquisition.hardMaxRd < 415.
 */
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
  build.perkRanks = ranks;
  const hardRd = ctx.req.acquisition.hardMaxRd;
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

/** Reset spec perks/anointments to the optimizer's ranked auto-fill (initial auto-fill and spec switches). */
function fillPerks(build: Build, ctx: Ctx): void {
  build.perkRanks = {};
  const spec = build.specializationId ? ctx.index.specById.get(build.specializationId) ?? null : null;
  const owned = new Set<string>();
  if (spec) {
    for (const p of specPerks(build, ctx.data)) {
      const rank = Math.max(1, p.ranks || 1);
      const model = analyzePerk(p, rank);
      if (model.modeled && perkHeuristic(model) > 0) {
        build.perkRanks[p.id] = rank;
        owned.add(p.id);
      }
    }
  }
  const hardRd = ctx.req.acquisition.hardMaxRd;
  if (hardRd != null && hardRd < 415) {
    build.anointments = [];
    sanitizePerks(build, ctx);
    return;
  }
  build.anointments = [];
  const cap = Math.max(0, anointmentCap(build, ctx.data));
  for (const p of ctx.topPerks) {
    if (build.anointments.length >= cap) break;
    if (owned.has(p.id)) continue;
    if (build.anointments.includes(p.id)) continue;
    build.anointments.push(p.id);
  }
  sanitizePerks(build, ctx);
}

function ensurePerks(build: Build, ctx: Ctx): void {
  sanitizePerks(build, ctx);
  const hasPerks = Object.keys(build.perkRanks || {}).length > 0 || (build.anointments || []).length > 0;
  if (!hasPerks) fillPerks(build, ctx);
  sanitizePerks(build, ctx);
}

function fillCardsGuilds(build: Build, ctx: Ctx): void {
  build.cardTargets = {};
  for (const { card } of ctx.topCards.slice(0, 6)) build.cardTargets[card.id] = 3;
  build.guildTargets = {};
  const hardRd = ctx.req.acquisition.hardMaxRd;
  if (hardRd != null && hardRd < 415) return;
  // Choose the guild matching the dominant damage role.
  let intRoles = 0;
  let atkRoles = 0;
  for (const slot of build.party) {
    if (!slotFilled(slot)) continue;
    if (roleStat(slot, ctx.index) === 'intelligence') intRoles += 1; else atkRoles += 1;
  }
  const wantSpell = intRoles >= atkRoles;
  let guildId: string | null = null;
  for (const g of ctx.data.reference.guilds) {
    const hasSpell = g.bonuses.some((b) => /spell damage/i.test(b));
    const hasAtk = g.bonuses.some((b) => /attack damage/i.test(b));
    if (wantSpell && hasSpell) { guildId = g.id; break; }
    if (!wantSpell && hasAtk) { guildId = g.id; break; }
  }
  if (!guildId) guildId = ctx.data.reference.guilds[0]?.id ?? 'chaos';
  build.guildTargets[guildId] = 50;
}

/** Repair card/guild target legality and hard-RD availability in place. */
function sanitizeCardsGuilds(build: Build, ctx: Ctx): void {
  const cards = (build.cardTargets && typeof build.cardTargets === 'object')
    ? build.cardTargets as Record<string, number>
    : {};
  for (const cid of Object.keys(cards)) {
    const card = ctx.index.cardById.get(cid);
    if (!card) { delete cards[cid]; continue; }
    const raw = Number(cards[cid]);
    if (!Number.isFinite(raw) || raw < 0) { delete cards[cid]; continue; }
    if (raw === 0) { cards[cid] = 0; continue; }
    const maxTier = Math.max(1, card.tiers.length || 1);
    cards[cid] = Math.max(1, Math.min(maxTier, Math.round(raw)));
  }
  build.cardTargets = cards;
  const guilds = (build.guildTargets && typeof build.guildTargets === 'object')
    ? build.guildTargets as Record<string, number>
    : {};
  const hardRd = ctx.req.acquisition.hardMaxRd;
  if (hardRd != null && hardRd < 415) { build.guildTargets = {}; return; }
  for (const gid of Object.keys(guilds)) {
    if (!ctx.data.reference.guilds.some((g) => g.id === gid)) { delete guilds[gid]; continue; }
    const raw = Number(guilds[gid]);
    if (!Number.isFinite(raw) || raw < 0) { delete guilds[gid]; continue; }
    if (raw === 0) { guilds[gid] = 0; continue; }
    guilds[gid] = Math.max(1, Math.min(50, Math.round(raw)));
  }
  build.guildTargets = guilds;
}

function ensureCardsGuilds(build: Build, ctx: Ctx): void {
  sanitizeCardsGuilds(build, ctx);
  const hasCards = Object.keys(build.cardTargets || {}).length > 0;
  const hasGuilds = Object.keys(build.guildTargets || {}).length > 0;
  if (!hasCards && !hasGuilds) fillCardsGuilds(build, ctx);
  sanitizeCardsGuilds(build, ctx);
}

/** Legality/availability sanitization applied even when the matching gear move is disabled. */
function sanitizeBuildLegality(build: Build, ctx: Ctx): void {
  sanitizePerks(build, ctx);
  sanitizeCardsGuilds(build, ctx);
  sanitizeRelicsHardRd(build, ctx);
}

/**
 * Shared gear ensure/repair pass with explicit modes:
 * - initial: auto-fill/upgrade enabled gear to configured targets (tier/rank/properties/cards/guilds)
 *   while preserving disabled gear categories;
 * - repair: preserve incumbent optimized gear and repair only invalid/missing structural pieces.
 */
function ensureBuildGear(build: Build, ctx: Ctx, mode: 'initial' | 'repair'): Build {
  normalizeParty(build);
  for (const slot of build.party) {
    if (slot.creatureId && slot.fusionId) {
      slot.fusionId = cleanFusionId(ctx, slot.fusionId, slot.creatureId);
    }
  }
  if (mode === 'initial') {
    if (moveEnabled(ctx, 'artifacts')) fillArtifactsInitial(build, ctx);
    if (moveEnabled(ctx, 'gems')) fillGemsInitial(build, ctx);
    if (moveEnabled(ctx, 'traits')) fillTraits(build, ctx);
    if (moveEnabled(ctx, 'relics')) fillRelicsInitial(build, ctx);
    else sanitizeRelicsHardRd(build, ctx);
    if (moveEnabled(ctx, 'perks')) ensurePerks(build, ctx);
    sanitizePerks(build, ctx);
    if (moveEnabled(ctx, 'cards')) fillCardsGuilds(build, ctx);
    sanitizeCardsGuilds(build, ctx);
  } else {
    if (moveEnabled(ctx, 'artifacts')) fillArtifacts(build, ctx);
    if (moveEnabled(ctx, 'gems')) fillGems(build, ctx);
    if (moveEnabled(ctx, 'traits')) fillTraits(build, ctx);
    if (moveEnabled(ctx, 'relics')) fillRelics(build, ctx);
    else sanitizeRelicsHardRd(build, ctx);
    if (moveEnabled(ctx, 'perks')) ensurePerks(build, ctx);
    sanitizePerks(build, ctx);
    if (moveEnabled(ctx, 'cards')) ensureCardsGuilds(build, ctx);
    sanitizeCardsGuilds(build, ctx);
  }
  return build;
}

/**
 * Initial auto-fill: builds legal optimized gear choices from an empty or unoptimized build,
 * upgrading enabled categories to configured targets (tier/rank/properties/cards/guilds).
 */
function prepareBuild(build: Build, ctx: Ctx): Build {
  return ensureBuildGear(build, ctx, 'initial');
}

/**
 * Structural candidate repair (roster/fusion/order/seeding): never resets optimized incumbent gear.
 * Keeps legal artifacts/gems/traits/relics/perks/cards intact and repairs only what the structural
 * change invalidated (class-mismatched gems, empty new slot gear, required/banned traits, self-fusion).
 */
function repairBuild(build: Build, ctx: Ctx): Build {
  return ensureBuildGear(build, ctx, 'repair');
}

/* -------------------------------------------------------------------------- */
/* Scoring                                                                    */
/* -------------------------------------------------------------------------- */

function speedScoreOf(metrics: SimMetrics): number {
  const allies = metrics.combatants.filter((c) => c.side === 'ally');
  if (allies.length === 0) return 0;
  const avg = allies.reduce((s, c) => s + c.final.speed, 0) / allies.length;
  const firstAlly = metrics.firstActor != null && allies.some((a) => a.name === metrics.firstActor);
  return avg * (firstAlly ? 1.05 : 1);
}

function ttkValueFrom(turns: number | null, horizon: number): number {
  if (turns == null) return 0;
  return Math.max(0, (horizon + 1 - turns) / Math.max(1, horizon));
}

function ttkValue(metrics: SimMetrics, horizon: number): number {
  return ttkValueFrom(metrics.ttkTurns, horizon);
}

function clearTurnsOf(metrics: SimMetrics): number | null {
  return metrics.clearTurns ?? metrics.ttkTurns ?? null;
}

function summarizeRecordMetrics(ctx: Ctx, quick: QuickEvaluation, cost: number | null): OptimizerCandidateResult['metrics'] {
  const expected = quick.expected;
  const targetHp = Math.max(1, expected.targetHp || expected.encounterHp || 1);
  const isClear = ctx.objective === 'clear';
  const capDamage = (v: number): number => (isClear ? Math.min(Math.max(0, v), targetHp) : v);
  const expectedDamage = capDamage(expected.totalDamage);
  const bestDamage = capDamage(quick.best.totalDamage);
  const worst = capDamage(quick.worst.totalDamage);
  const consistency = expectedDamage > 0 ? Math.max(0, Math.min(100, Math.round((worst / expectedDamage) * 100))) : 0;
  const clearTurns = isClear ? clearTurnsOf(expected) : (expected.clearTurns ?? null);
  return {
    expectedDamage,
    bestDamage,
    worstDamage: worst,
    ttkTurns: isClear ? clearTurnsOf(expected) : expected.ttkTurns,
    survivabilityPct: expected.teamHpRemainingPct,
    consistencyPct: consistency,
    coveragePct: quick.coverage.pct,
    speedScore: Math.round(speedScoreOf(expected) * 10) / 10,
    acquisitionCost: cost,
    objective: ctx.objective,
    clearTurns,
    targetHp,
    rawDamage: rawDamageOf(expected),
    overkillDamage: overkillDamageOf(expected, targetHp),
  };
}

/** Absolute, request-baseline-independent speed quality (log2 against a level-based canonical reference). */
function speedQuality(ctx: Ctx, metrics: SimMetrics): number {
  const canonicalRef = Math.max(1, (ctx.req.sim.level || 100) * CLEAR_SCORE_COEFFICIENTS.speedReferencePerLevel);
  const speed = speedScoreOf(metrics);
  if (speed <= 0) return 0;
  return Math.max(0, Math.min(
    CLEAR_SCORE_COEFFICIENTS.speedQualityCap,
    Math.log2(1 + speed / canonicalRef),
  ));
}

/**
 * Corrected objective score before fusion-policy preferences.
 *
 * Clear objective: coverage (0.05 * pct) + damage weight * [clear progress capped at 1
 * + 0.15 * overkill quality], where overkill quality = min(16, log2(1 + overkill/targetHp))
 * (continuous log reward through ~65,535x target HP overkill); clear-turn value = (horizon + 1 - clearTurns)/horizon;
 * survivability = team HP remaining / 100; consistency = worst/expected capped-damage ratio;
 * speed = absolute log2(1 + speedScore / (level * 10)) capped at 3; acquisition unchanged.
 * The displayed expectedDamage stays capped at enemy HP; raw/overkill only drive scoring.
 *
 * Dummy objective: preserves the original ratio-vs-baseline damage/ttk/survivability/consistency
 * scoring; speed uses the same absolute reference-independent quality as clear.
 */
function computeObjectiveScore(ctx: Ctx, quick: QuickEvaluation, cost: number | null): number {
  const w = ctx.req.goals;
  const base = ctx.baseline?.quick;
  const bm = base?.expected;
  const cm = quick.expected;
  const horizon = ctx.req.sim.horizon;
  const capRatio = (v: number) => Math.max(0, Math.min(3, v));
  let score = 0.05 * quick.coverage.pct;

  if (ctx.objective === 'clear') {
    const targetHp = Math.max(1, cm.targetHp || cm.encounterHp || 1);
    const credited = Math.max(0, cm.totalDamage);
    const clearProgress = Math.max(0, Math.min(1, credited / targetHp));
    const raw = rawDamageOf(cm);
    const overkill = overkillDamageOf(cm, targetHp);
    const overkillRatio = targetHp > 0 ? overkill / targetHp : 0;
    const overkillQuality = overkillRatio > 0
      ? Math.min(CLEAR_SCORE_COEFFICIENTS.overkillQualityCap, Math.log2(1 + overkillRatio))
      : 0;
    const clearTurns = clearTurnsOf(cm);
    if (w.damage > 0) {
      // Continuous quality beyond the binary clear cap: clear progress + raw/overkill margin.
      score += w.damage * (clearProgress + CLEAR_SCORE_COEFFICIENTS.overkillWeight * overkillQuality);
    }
    if (w.ttk > 0) {
      score += w.ttk * ttkValueFrom(clearTurns, horizon);
    }
    if (w.survivability > 0) {
      score += w.survivability * capRatio(cm.teamHpRemainingPct / 100);
    }
    if (w.consistency > 0) {
      const cc = cm.totalDamage > 0 ? Math.min(1, quick.worst.totalDamage / cm.totalDamage) : 0;
      score += w.consistency * capRatio(cc);
    }
    if (w.speed > 0) {
      score += w.speed * speedQuality(ctx, cm);
    }
    if (w.acquisition > 0 && ctx.req.acquisition.softCost && cost != null) {
      const baselineCost = ctx.baseline?.cost ?? 0;
      const denom = baselineCost > 0 ? baselineCost : Math.max(1, cost);
      score += w.acquisition * capRatio(denom / Math.max(1, cost));
    }
    return score;
  }

  // Dummy objective: original ratio-vs-baseline scoring (speed made absolute/reference-independent).
  if (w.damage > 0) {
    // Damage is the primary continuous axis; do not cap it (ratio vs the starting build).
    score += w.damage * (cm.totalDamage / Math.max(1, bm?.totalDamage ?? 1));
  }
  if (w.ttk > 0) {
    const bv = bm ? ttkValue(bm, horizon) : 0;
    const cv = ttkValue(cm, horizon);
    const denom = bv > 0 ? bv : 0.25;
    score += w.ttk * capRatio(cv / denom);
  }
  if (w.survivability > 0) {
    score += w.survivability * capRatio(cm.teamHpRemainingPct / Math.max(1, bm?.teamHpRemainingPct ?? 100));
  }
  if (w.consistency > 0) {
    const bc = base && base.expected.totalDamage > 0 ? base.worst.totalDamage / base.expected.totalDamage * 100 : 100;
    const cc = cm.totalDamage > 0 ? quick.worst.totalDamage / cm.totalDamage * 100 : 0;
    score += w.consistency * capRatio(cc / Math.max(1, bc));
  }
  if (w.speed > 0) {
    score += w.speed * speedQuality(ctx, cm);
  }
  if (w.acquisition > 0 && ctx.req.acquisition.softCost && cost != null) {
    const baselineCost = ctx.baseline?.cost ?? 0;
    const denom = baselineCost > 0 ? baselineCost : Math.max(1, cost);
    score += w.acquisition * capRatio(denom / Math.max(1, cost));
  }
  return score;
}

function applyRecordScores(ctx: Ctx, record: EvalRecord): void {
  const stats = fusionStats(ctx, record.build);
  record.fusedCount = stats.fusedCount;
  record.preservedExistingPairs = stats.preservedExistingPairs;
  record.policySatisfied = stats.policySatisfied;
  record.rawDamage = rawDamageOf(record.quick.expected);
  const objective = computeObjectiveScore(ctx, record.quick, record.cost);
  record.objectiveScore = roundScore(objective);
  record.score = roundScore(objective + policyBonusFor(ctx, stats));
  record.summary.objectiveScore = record.objectiveScore;
  record.summary.fusedCount = record.fusedCount;
}

function trimArchive(ctx: Ctx): void {
  if (ctx.archive.length <= ARCHIVE_LIMIT) return;
  const all = ctx.archive;
  const keep = all.slice(0, ARCHIVE_LIMIT);
  // Reserve diversity: never let the 32-item cap or signature sorting hide fused/unfused alternatives.
  const hasFused = keep.some((r) => r.fusedCount > 0);
  const hasUnfused = keep.some((r) => r.fusedCount === 0);
  if (!hasFused) {
    const alt = all.slice(ARCHIVE_LIMIT).find((r) => r.fusedCount > 0);
    if (alt) keep[keep.length - 1] = alt;
  }
  if (!hasUnfused) {
    const alt = all.slice(ARCHIVE_LIMIT).find((r) => r.fusedCount === 0);
    if (alt) keep[keep.length >= 2 ? keep.length - 2 : keep.length - 1] = alt;
  }
  keep.sort((a, b) => compareRecords(a, b, ctx));
  ctx.archive = keep;
}

function insertArchive(ctx: Ctx, record: EvalRecord): void {
  const ck = coreKey(record.build);
  const existingIdx = ctx.archive.findIndex((r) => coreKey(r.build) === ck);
  if (existingIdx >= 0) {
    if (compareRecords(record, ctx.archive[existingIdx], ctx) < 0) {
      ctx.archive[existingIdx] = record;
    }
  } else {
    ctx.archive.push(record);
  }
  ctx.archive.sort((a, b) => compareRecords(a, b, ctx));
  trimArchive(ctx);
}

function evaluateBuildCtx(ctx: Ctx, build: Build, assess = true): EvalRecord {
  const sig = buildSignature(build);
  const cached = ctx.cache.get(sig);
  if (cached) return cached;
  const quick = evaluateQuick(build, ctx.data, ctx.index, ctx.req.sim, 'optimizer');
  ctx.judged += 1;
  const cost = ctx.req.acquisition.softCost || (ctx.req.goals.acquisition > 0) ? estimateAcquisitionCost(build, ctx.data) : null;
  const violates = violatesConstraints(build, ctx);
  const stats = fusionStats(ctx, build);
  const record: EvalRecord = {
    build: deepClone(build), sig, score: 0, objectiveScore: 0, coveragePct: quick.coverage.pct, quick, cost: cost ?? 0,
    summary: summarizeRecordMetrics(ctx, quick, cost), violates,
    policySatisfied: stats.policySatisfied,
    fusedCount: stats.fusedCount,
    preservedExistingPairs: stats.preservedExistingPairs,
    rawDamage: rawDamageOf(quick.expected),
  };
  if (assess) applyRecordScores(ctx, record);
  else {
    record.summary.objectiveScore = 0;
    record.summary.fusedCount = stats.fusedCount;
  }
  ctx.cache.set(sig, record);
  if (violates) return record; // violating builds are never archived
  insertArchive(ctx, record);
  return record;
}

function coreKey(build: Build): string {
  return JSON.stringify([
    build.specializationId ?? null,
    (build.party || []).map((s) => [s.creatureId ?? null, s.fusionId ?? null]),
  ]);
}

function scoreBaseline(ctx: Ctx, original: Build): EvalRecord {
  const rec = evaluateBuildCtx(ctx, original, false);
  ctx.baseline = rec;
  applyRecordScores(ctx, rec);
  // Recompute archived candidate scores with baseline normalization (dummy objective only).
  for (const r of ctx.archive) {
    if (r.sig === rec.sig) continue;
    applyRecordScores(ctx, r);
  }
  ctx.archive.sort((a, b) => compareRecords(a, b, ctx));
  trimArchive(ctx);
  return rec;
}

/* -------------------------------------------------------------------------- */
/* Team selection helpers                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Clear a fusion that would be a nonsensical self-fusion, a banned creature, or a banned innate/fused trait.
 * Pool membership is deliberately NOT a validity rule: the selected pool only adds search candidates; existing
 * fusion partners outside the pool stay eligible and are never stripped just because they are off-pool.
 */
function cleanFusionId(ctx: Ctx, fusionId: string | null | undefined, primaryId: string | null): string | null {
  if (!fusionId || !primaryId) return null;
  if (fusionId === primaryId) return null;
  if (!ctx.index.creatureById.has(fusionId)) return null;
  if (ctx.bannedCreatureIds.has(fusionId)) return null;
  if (creatureIdHasBannedInnateTrait(ctx, fusionId)) return null;
  return fusionId;
}

/**
 * Apply primary creature ids to a build while preserving fusion partners by creature identity
 * (not just slot index) and carrying a replaced slot's partner forward unless it would self-fuse.
 * Species duplicates are allowed freely; only self-fusion within one slot is disallowed.
 */
function applyPrimaries(build: Build, primaries: (string | null)[], ctx: Ctx): void {
  normalizeParty(build);
  const prev = build.party;
  const consumed = new Set<number>();
  const matchedFusion: (string | null)[] = new Array(MAX_PARTY).fill(null);
  const matched = new Array<boolean>(MAX_PARTY).fill(false);

  // Pass 1: preserve fusions by creature identity (exact slot first, then any unconsumed old slot with the same primary).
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

  // Pass 2: replaced primaries carry the old slot's partner as the starting fusion.
  const next: PartySlot[] = [];
  for (let i = 0; i < MAX_PARTY; i += 1) {
    const base = prev[i] ?? emptySlot(i);
    const primaryId = primaries[i] ?? null;
    let fusionId: string | null = matched[i] ? matchedFusion[i] : null;
    if (primaryId && !matched[i] && prev[i] && !consumed.has(i)) {
      fusionId = prev[i].fusionId ?? null;
      consumed.add(i);
    }
    fusionId = cleanFusionId(ctx, fusionId, primaryId);
    next.push({
      ...emptySlot(i),
      ...base,
      id: base.id || `slot_opt_${i}`,
      creatureId: primaryId,
      fusionId,
      // Gear (including trait choices and nether spell targets) is preserved here; gear repair/fill
      // happens in ensureBuildGear so a primary/fusion change never wipes optimized incumbent choices.
      artifactTraitId: base.artifactTraitId,
      nether: base.nether
        ? { ...base.nether, spellIds: Array.isArray(base.nether.spellIds) ? [...base.nether.spellIds] : [null, null, null] }
        : base.nether,
      notes: base.notes ?? '',
    });
  }
  build.party = next;
}

function initialPrimaries(build: Build, ctx: Ctx): (string | null)[] {
  const current = build.party.map((s) => s.creatureId ?? null).slice(0, MAX_PARTY);
  while (current.length < MAX_PARTY) current.push(null);
  if (!moveEnabled(ctx, 'roster')) {
    // Lock current primaries exactly; partners can still be selected later if fusions move.
    return current;
  }
  const allowed = (id: string | null): id is string => {
    if (!id) return false;
    if (ctx.bannedCreatureIds.has(id)) return false;
    if (!ctx.poolIds.has(id)) return false;
    if (creatureIdHasBannedInnateTrait(ctx, id)) return false;
    const c = ctx.index.creatureById.get(id);
    return !!c && !!c.baseStats;
  };
  const chosen: (string | null)[] = [];
  const pushDistinct = (id: string | null) => {
    if (chosen.length >= MAX_PARTY) return;
    if (!allowed(id)) return;
    if (chosen.includes(id)) return;
    chosen.push(id);
  };
  // Required creatures not already in the party are placed first.
  const placeFirst = ctx.requiredCreatureIds.filter((rid) => allowed(rid) && !current.includes(rid));
  for (const rid of placeFirst) pushDistinct(rid);
  // Keep current primaries, including intentional duplicate species, with their fusions preserved by identity.
  for (const id of current) {
    if (chosen.length >= MAX_PARTY) break;
    if (!allowed(id)) continue;
    chosen.push(id);
  }
  // Fill from the ranked shortlist (distinct first, then duplicates are allowed freely).
  for (const c of ctx.shortlist) {
    if (chosen.length >= MAX_PARTY) break;
    pushDistinct(c.id);
  }
  for (const c of ctx.shortlist) {
    if (chosen.length >= MAX_PARTY) break;
    if (!allowed(c.id)) continue;
    chosen.push(c.id);
  }
  while (chosen.length < MAX_PARTY) chosen.push(null);
  return chosen;
}

function ensureRequiredCreatures(build: Build, ctx: Ctx): void {
  const present = (id: string): boolean => build.party.some((s) => s.creatureId === id || s.fusionId === id);
  const missing = ctx.requiredCreatureIds.filter((id) => !ctx.bannedCreatureIds.has(id) && !present(id));
  for (const rid of missing) {
    const c = ctx.index.creatureById.get(rid);
    if (!c || !c.baseStats) {
      addNote(ctx, `Required creature cannot be placed (missing wiki base stats): ${c?.name ?? rid}`);
      continue;
    }
    if (!ctx.poolIds.has(rid)) {
      addNote(ctx, `Required creature ${c.name} is outside the current pool/filters and could not be placed.`);
      continue;
    }
    if (present(rid)) continue;
    if (moveEnabled(ctx, 'roster')) {
      const primaries = build.party.map((s) => s.creatureId ?? null);
      let slotIdx = -1;
      for (let i = MAX_PARTY - 1; i >= 0; i -= 1) {
        const id = primaries[i];
        if (id && ctx.requiredCreatureIds.includes(id)) continue;
        // With fusions locked, never replace a primary with its own locked partner (would self-fuse/null it).
        if (!moveEnabled(ctx, 'fusions') && build.party[i]?.fusionId === rid) continue;
        slotIdx = i;
        break;
      }
      if (slotIdx < 0) {
        addNote(ctx, `Required creature ${c.name} could not fit as a primary (all slots required or locked).`);
        continue;
      }
      primaries[slotIdx] = rid;
      applyPrimaries(build, primaries, ctx);
    } else if (moveEnabled(ctx, 'fusions')) {
      let placed = false;
      for (let i = 0; i < MAX_PARTY; i += 1) {
        const slot = build.party[i];
        if (!slot.creatureId || slot.creatureId === rid) continue;
        if (slot.fusionId && ctx.requiredCreatureIds.includes(slot.fusionId) && slot.fusionId !== rid) {
          const count = build.party.reduce((n, s) => n + (s.creatureId === slot.fusionId ? 1 : 0) + (s.fusionId === slot.fusionId ? 1 : 0), 0);
          if (count <= 1) continue;
        }
        slot.fusionId = rid;
        placed = true;
        break;
      }
      if (!placed) addNote(ctx, `Required creature ${c.name} could not be placed as a fusion partner.`);
    } else {
      addNote(ctx, `Required creature ${c.name} could not be placed because roster and fusion moves are disabled.`);
    }
  }
}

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

/** Diverse deterministic fusion seeds (preserve-existing fill, all-top, per-slot rotated, category mix, unfused). */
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
  const topLegalPartner = (slot: PartySlot, offset = 0): Creature | null => {
    const list = ctx.partnerShortlist;
    if (list.length === 0) return null;
    for (let step = 0; step < list.length; step += 1) {
      const p = list[(offset + step) % list.length];
      if (partnerLegalForSlot(ctx, slot, p.id)) return p;
    }
    return null;
  };
  const makeSeed = (
    label: string,
    picker: (slot: PartySlot, slotIndex: number) => string | null | undefined,
  ): Build | null => {
    const cand = deepClone(baseBuild);
    let changed = false;
    for (let i = 0; i < cand.party.length; i += 1) {
      const slot = cand.party[i];
      if (!slot.creatureId) continue;
      if (slotHasProtectedExistingPair(ctx, slot)) continue;
      const next = picker(slot, i);
      if (next === undefined) continue;
      if (next !== null && !partnerLegalForSlot(ctx, slot, next)) continue;
      if (slot.fusionId !== next) changed = true;
      slot.fusionId = next;
    }
    void label;
    return changed ? cand : null;
  };

  // 1) Keep existing fusions and fuse every previously unfused filled slot with the top legal partner.
  pushSeed(makeSeed('preserve-fill', (slot) => (slot.fusionId ? undefined : topLegalPartner(slot)?.id ?? undefined)));
  // 2) All slots use the overall top legal partner #1 (replaces existing unless preserve-existing).
  if (ctx.fusionPolicy !== 'preserve-existing') {
    pushSeed(makeSeed('all-top', (slot) => topLegalPartner(slot)?.id ?? undefined));
  }
  // 3) Per-slot top partners rotated through the shortlist so slots get distinct high-ranked partners.
  pushSeed(makeSeed('per-slot-top', (slot, i) => topLegalPartner(slot, i)?.id ?? undefined));
  // 4) Mixed category partners: teamwide / Cana / extra attacks / offense / trait representatives per slot.
  const categoryOrder = ['teamwide', 'cana', 'extra-attacks', 'offense', 'trait'];
  pushSeed(makeSeed('category-mix', (slot, i) => {
    for (let ci = 0; ci < categoryOrder.length; ci += 1) {
      const cat = categoryOrder[(i + ci) % categoryOrder.length];
      const picks = ctx.partnerCategoryLists.get(cat) ?? [];
      for (const p of picks) {
        if (partnerLegalForSlot(ctx, slot, p.id)) return p.id;
      }
    }
    return topLegalPartner(slot, i)?.id ?? undefined;
  }));
  // 5) Explicitly unfused alternative (not meaningful for preserve-existing which must keep pairs).
  if (ctx.fusionPolicy !== 'preserve-existing' && ctx.fusionPolicy !== 'require-all') {
    pushSeed(makeSeed('unfused', (slot) => (slot.fusionId ? null : undefined)));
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
    const rec = evaluateBuildCtx(ctx, cand);
    if (shouldAcceptCandidate(ctx, rec, state.current)) {
      state.working = deepClone(rec.build);
      state.current = rec;
      improved = true;
    }
  }
  return improved;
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

function rosterSweep(ctx: Ctx, state: SearchState): boolean {
  if (!moveEnabled(ctx, 'roster')) return false;
  if (ctx.shortlist.length === 0) return false;
  const tries = ctx.req.candidateMode === 'all' ? ctx.shortlist.slice(0, ROSTER_TRIES_ALL) : ctx.shortlist;
  let improved = false;
  for (let i = 0; i < MAX_PARTY; i += 1) {
    if (!continueSearch(ctx)) break;
    const currentId = state.working.party[i].creatureId ?? null;
    if (currentId && ctx.requiredCreatureIds.includes(currentId)) continue;
    const slotPartner = state.working.party[i].fusionId ?? null;
    // preserve-existing: never replace a primary whose existing fusion pair must be kept.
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
      // With fusions locked, a new primary equal to the slot's locked partner would self-fuse and null the
      // partner; skip that candidate safely instead of dropping the existing fusion.
      if (!moveEnabled(ctx, 'fusions') && slotPartner && slotPartner === c.id) continue;
      const cand = deepClone(state.working);
      const slot = cand.party[i];
      const oldFusion = slot.fusionId ?? null;
      slot.creatureId = c.id;
      // Keep fusions by identity through primary swaps: carry the slot's partner unless it would self-fuse.
      slot.fusionId = oldFusion && oldFusion !== c.id ? oldFusion : null;
      repairBuild(cand, ctx);
      if (violatesConstraints(cand, ctx)) continue;
      const rec = evaluateBuildCtx(ctx, cand);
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
  let improved = false;
  for (let i = 0; i < MAX_PARTY; i += 1) {
    if (!continueSearch(ctx)) break;
    const slot = state.working.party[i];
    const primaryId = slot.creatureId;
    if (!primaryId) continue;
    if (slotHasProtectedExistingPair(ctx, slot)) continue;
    const currentPartner = slot.fusionId ?? null;
    const existingPairsForPrimary = ctx.fusionPolicy === 'preserve-existing'
      ? ctx.existingFusionPairCounts.has(fusionPairKey(primaryId, currentPartner ?? ''))
      : false;
    if (existingPairsForPrimary) continue;
    let bestRec = state.current;
    let bestPartner = currentPartner;
    const consider = (nextPartner: string | null) => {
      if (!continueSearch(ctx)) return;
      if (wouldRemoveOnlyRequiredPartner(ctx, state.working, i, nextPartner)) return;
      const cand = deepClone(state.working);
      cand.party[i].fusionId = nextPartner;
      repairBuild(cand, ctx);
      if (violatesConstraints(cand, ctx)) return;
      const rec = evaluateBuildCtx(ctx, cand);
      if (shouldAcceptCandidate(ctx, rec, bestRec)) { bestRec = rec; bestPartner = nextPartner; }
    };
    // Option: no fusion (unless that would drop the only copy of a required creature or require-all demands fusion).
    if (currentPartner !== null && ctx.fusionPolicy !== 'require-all') consider(null);
    for (const c of ctx.partnerShortlist) {
      if (!continueSearch(ctx)) break;
      if (c.id === primaryId) continue; // skip nonsensical self-fusion within one slot; duplicates across slots are allowed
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

/**
 * Joint (primary, partner) slot moves: explores pairs together so a structurally fused improvement that
 * neither a roster-only nor a fusion-only move can reach still escapes the single-slot trap.
 */
function jointSweep(ctx: Ctx, state: SearchState): boolean {
  if (!moveEnabled(ctx, 'roster') || !moveEnabled(ctx, 'fusions')) return false;
  if (ctx.shortlist.length === 0 || ctx.partnerShortlist.length === 0) return false;
  const primaryPool = ctx.req.candidateMode === 'all' ? ctx.shortlist.slice(0, 6) : ctx.shortlist.slice(0, 8);
  const partnerPool = ctx.partnerShortlist.slice(0, 10);
  let improved = false;
  for (let i = 0; i < MAX_PARTY; i += 1) {
    if (!continueSearch(ctx)) break;
    const slot = state.working.party[i];
    const curPrimary = slot.creatureId ?? null;
    const curPartner = slot.fusionId ?? null;
    if (!curPrimary) continue;
    if (slotHasProtectedExistingPair(ctx, slot)) continue;
    const canChangePrimary = !ctx.requiredCreatureIds.includes(curPrimary);
    const primaryOptions: string[] = [curPrimary];
    if (canChangePrimary) {
      for (const c of primaryPool) {
        if (primaryOptions.length >= 6) break;
        if (c.id === curPrimary) continue;
        if (ctx.bannedCreatureIds.has(c.id) || !c.baseStats || creatureHasBannedInnateTrait(ctx, c)) continue;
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
      const rec = evaluateBuildCtx(ctx, cand);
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
      if (curPartner && curPartner !== pid && partnerLegalForSlot(ctx, tempSlot, curPartner)) {
        partnerOptions.push(curPartner);
      }
      for (const p of partnerPool) {
        if (partnerOptions.length >= 3) break;
        if (p.id === pid || partnerOptions.includes(p.id)) continue;
        if (!partnerLegalForSlot(ctx, tempSlot, p.id)) continue;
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
/* Local search helpers                                                       */
/* -------------------------------------------------------------------------- */

function searchTraits(ctx: Ctx, state: SearchState): boolean {
  if (!moveEnabled(ctx, 'traits') || ctx.traitPool.length === 0) return false;
  let any = false;
  const candidates = ctx.traitPool.slice(0, 14);
  for (let i = 0; i < MAX_PARTY; i += 1) {
    if (!continueSearch(ctx)) break;
    if (!state.working.party[i].creatureId) continue;
    if (state.working.party[i].artifact.tier < 15) continue;
    let bestRec = state.current;
    let bestTrait = state.working.party[i].artifactTraitId ?? null;
    for (const t of candidates) {
      if (!continueSearch(ctx)) break;
      if (ctx.bannedTraitIds.has(t.id)) continue;
      if (t.id === (state.working.party[i].artifactTraitId ?? null)) continue;
      // Avoid swapping to a trait already active on another creature/artifact.
      const others = new Set<string>();
      state.working.party.forEach((s, si) => {
        const p = s.creatureId ? ctx.index.creatureById.get(s.creatureId) : null;
        const fp = s.fusionId ? ctx.index.creatureById.get(s.fusionId) : null;
        if (p?.traitId) others.add(p.traitId);
        if (fp?.traitId) others.add(fp.traitId);
        if (si === i) {
          // Own nether targets must not duplicate the new Artifact Trait either.
          if (s.nether?.enabled) for (const nt of s.nether.traitIds || []) if (nt) others.add(nt);
          return;
        }
        if (s.artifactTraitId) others.add(s.artifactTraitId);
        if (s.nether?.enabled) for (const nt of s.nether.traitIds || []) if (nt) others.add(nt);
      });
      if (others.has(t.id)) continue;
      const cand = deepClone(state.working);
      cand.party[i].artifactTraitId = t.id;
      // Never replace a required trait (or otherwise violate constraints) during local trait swaps.
      if (violatesConstraints(cand, ctx)) continue;
      const rec = evaluateBuildCtx(ctx, cand);
      if (shouldAcceptCandidate(ctx, rec, bestRec)) { bestRec = rec; bestTrait = t.id; }
    }
    if (bestTrait !== (state.working.party[i].artifactTraitId ?? null) && bestRec !== state.current) {
      state.working = deepClone(bestRec.build);
      state.current = bestRec;
      any = true;
    }
  }
  return any;
}

function searchGems(ctx: Ctx, state: SearchState): boolean {
  if (!moveEnabled(ctx, 'gems')) return false;
  let any = false;
  for (let i = 0; i < MAX_PARTY; i += 1) {
    if (!continueSearch(ctx)) break;
    if (!state.working.party[i].creatureId) continue;
    const klass = effectiveClass(state.working.party[i], ctx.index);
    const pool = (ctx.topSpellsByClass.get(klass) ?? []).slice(0, 6);
    for (let gi = 0; gi < 3; gi += 1) {
      if (!continueSearch(ctx)) break;
      let bestRec = state.current;
      let bestSpell = state.working.party[i].gems[gi]?.spellId ?? null;
      for (const sp of pool) {
        if (!continueSearch(ctx)) break;
        const cand = deepClone(state.working);
        if (!cand.party[i].gems[gi]) cand.party[i].gems[gi] = { spellId: null, tier: 1, propertyIds: [null, null, null] };
        // A creature cannot equip duplicate copies of the same spell.
        const dup = cand.party[i].gems.some((g, gj) => gj !== gi && g.spellId === sp.id);
        if (dup) continue;
        cand.party[i].gems[gi].spellId = sp.id;
        const rec = evaluateBuildCtx(ctx, cand);
        if (shouldAcceptCandidate(ctx, rec, bestRec)) { bestRec = rec; bestSpell = sp.id; }
      }
      if (bestSpell !== (state.working.party[i].gems[gi]?.spellId ?? null) && bestRec !== state.current) {
        state.working = deepClone(bestRec.build);
        state.current = bestRec;
        any = true;
      }
    }
  }
  return any;
}

function searchArtifacts(ctx: Ctx, state: SearchState): boolean {
  if (!moveEnabled(ctx, 'artifacts')) return false;
  const types = ['helmet', 'sword', 'staff', 'shield', 'boots'];
  let any = false;
  for (let i = 0; i < MAX_PARTY; i += 1) {
    if (!continueSearch(ctx)) break;
    if (!state.working.party[i].creatureId) continue;
    let bestRec = state.current;
    let bestType = state.working.party[i].artifact.typeId ?? null;
    for (const typeId of types) {
      if (!continueSearch(ctx)) break;
      if (typeId === state.working.party[i].artifact.typeId) continue;
      const cand = deepClone(state.working);
      cand.party[i].artifact.typeId = typeId;
      const rec = evaluateBuildCtx(ctx, cand);
      if (shouldAcceptCandidate(ctx, rec, bestRec)) { bestRec = rec; bestType = typeId; }
    }
    if (bestType !== (state.working.party[i].artifact.typeId ?? null) && bestRec !== state.current) {
      state.working = deepClone(bestRec.build);
      state.current = bestRec;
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
  if (!moveEnabled(ctx, 'perks') || ctx.topPerks.length === 0) return false;
  const hardRd = ctx.req.acquisition.hardMaxRd;
  if (hardRd != null && hardRd < 415) return false;
  const cap = Math.max(0, anointmentCap(state.working, ctx.data));
  const ownedPerks = new Set(Object.keys(state.working.perkRanks || {}));
  const candidates = ctx.topPerks.filter((p) => !ownedPerks.has(p.id));
  let any = false;
  for (let pass = 0; pass < 2; pass += 1) {
    if (!continueSearch(ctx)) break;
    let improved = false;
    const slots = Math.min(cap, 5);
    for (let ai = 0; ai < slots; ai += 1) {
      if (!continueSearch(ctx)) break;
      const baseList = uniqueLegalAnointments(ctx, state.working).slice(0, cap);
      const currentAt = baseList[ai] ?? null;
      let bestRec = state.current;
      const others = new Set(baseList.filter((_, idx) => idx !== ai));
      for (const p of candidates) {
        if (!continueSearch(ctx)) break;
        if (others.has(p.id) || p.id === currentAt) continue;
        const cand = deepClone(state.working);
        const next = [...baseList];
        if (ai < next.length) next[ai] = p.id;
        else next.push(p.id);
        // Keep a unique list compacted up to the anointment cap.
        const deduped: string[] = [];
        for (const pid of next) if (!deduped.includes(pid)) deduped.push(pid);
        cand.anointments = deduped.slice(0, cap);
        if (!cand.anointments.includes(p.id)) continue;
        const rec = evaluateBuildCtx(ctx, cand);
        if (shouldAcceptCandidate(ctx, rec, bestRec)) bestRec = rec;
      }
      if (bestRec !== state.current) {
        state.working = deepClone(bestRec.build);
        state.current = bestRec;
        improved = true;
        any = true;
      }
    }
    if (!improved) break;
  }
  return any;
}

function searchOrder(ctx: Ctx, state: SearchState): boolean {
  if (!moveEnabled(ctx, 'order')) return false;
  let any = false;
  for (let pass = 0; pass < 2; pass += 1) {
    let improved = false;
    for (let a = 0; a < MAX_PARTY; a += 1) {
      if (!continueSearch(ctx)) break;
      for (let b = a + 1; b < MAX_PARTY; b += 1) {
        if (!continueSearch(ctx)) break;
        if (!state.working.party[a].creatureId && !state.working.party[b].creatureId) continue;
        const cand = deepClone(state.working);
        const tmp = cand.party[a]; cand.party[a] = cand.party[b]; cand.party[b] = tmp;
        // Relic bearers follow their creature's gear when slots swap.
        for (const r of cand.relics || []) {
          if (r.bearer === a) r.bearer = b;
          else if (r.bearer === b) r.bearer = a;
        }
        repairBuild(cand, ctx);
        if (violatesConstraints(cand, ctx)) continue;
        const rec = evaluateBuildCtx(ctx, cand);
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

function specCandidateRecord(ctx: Ctx, state: SearchState, specId: string): EvalRecord {
  const cand = deepClone(state.working);
  cand.specializationId = specId;
  cand.perkRanks = {};
  cand.anointments = [];
  // Only perks change here; keep all optimized gear/structure intact.
  if (moveEnabled(ctx, 'perks')) fillPerks(cand, ctx);
  return evaluateBuildCtx(ctx, cand);
}

/** Evaluate every specialization against the current build; apply the best and return top ranked spec ids. */
function chooseBestSpecification(ctx: Ctx, state: SearchState): string[] {
  const records: EvalRecord[] = [];
  for (const spec of ctx.data.specs) {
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

/** Revisit top specializations on the optimized structure; if the spec changes, re-run structural search + gear refinement. */
function revisitSpecifications(ctx: Ctx, state: SearchState, topSpecIds: string[]): void {
  if (topSpecIds.length === 0) return;
  let bestRec = state.current;
  for (const specId of topSpecIds) {
    if (!continueSearch(ctx)) break;
    if (!ctx.index.specById.has(specId)) continue;
    const rec = specCandidateRecord(ctx, state, specId);
    if (shouldAcceptCandidate(ctx, rec, bestRec)) bestRec = rec;
  }
  if (bestRec === state.current) return;
  state.working = deepClone(bestRec.build);
  state.current = bestRec;
  // Spec switch can change which roster/fusion/trait package is best: re-search structurally within budget.
  if (moveEnabled(ctx, 'roster') || moveEnabled(ctx, 'fusions')) {
    let changed = false;
    if (continueSearch(ctx) && moveEnabled(ctx, 'fusions') && fusionSweep(ctx, state)) changed = true;
    if (continueSearch(ctx) && moveEnabled(ctx, 'roster') && rosterSweep(ctx, state)) changed = true;
    if (continueSearch(ctx) && moveEnabled(ctx, 'fusions') && fusionSweep(ctx, state)) changed = true;
    if (continueSearch(ctx) && moveEnabled(ctx, 'roster') && moveEnabled(ctx, 'fusions') && jointSweep(ctx, state)) changed = true;
    if (changed) refineGearAfterStructure(ctx, state);
  }
}

function refineGearAfterStructure(ctx: Ctx, state: SearchState): void {
  if (!continueSearch(ctx)) return;
  if (moveEnabled(ctx, 'traits')) searchTraits(ctx, state);
  if (continueSearch(ctx) && moveEnabled(ctx, 'gems')) searchGems(ctx, state);
  if (continueSearch(ctx) && moveEnabled(ctx, 'artifacts')) searchArtifacts(ctx, state);
  if (continueSearch(ctx) && moveEnabled(ctx, 'perks')) searchAnointments(ctx, state);
}

/** Gear-preserving post-gear structural refinement pass (roster/fusion/joint). */
function structuralRefinePass(ctx: Ctx, state: SearchState): boolean {
  let changed = false;
  if (moveEnabled(ctx, 'fusions') && fusionSweep(ctx, state)) changed = true;
  if (continueSearch(ctx) && moveEnabled(ctx, 'roster') && rosterSweep(ctx, state)) changed = true;
  if (continueSearch(ctx) && moveEnabled(ctx, 'fusions') && fusionSweep(ctx, state)) changed = true;
  if (continueSearch(ctx) && moveEnabled(ctx, 'roster') && moveEnabled(ctx, 'fusions') && jointSweep(ctx, state)) changed = true;
  return changed;
}

function fusionPolicyNote(): string {
  const c = FUSION_POLICY_COEFFICIENTS;
  const s = CLEAR_SCORE_COEFFICIENTS;
  return `Fusion policy: any = pure corrected score; prefer (default) = +${c.preferPerFusedSlot} per fused slot and +${c.preferPerPreservedExistingPair} per preserved existing fusion pair (near-tie preference); require-all = every filled slot must be fused when feasible (-${c.requireAllMissingSlotPenalty} per unfilled slot while searching, fallback warns); preserve-existing = existing non-null fusion pairs are kept (previously unfused slots may still be fused). Existing fusion partners remain eligible even when outside the candidate pool. Clear scoring uses displayed capped damage plus continuous overkill quality (weight ${s.overkillWeight} x min(${s.overkillQualityCap}, log2(1 + overkill/targetHp))), clear turns, absolute speed min(${s.speedQualityCap}, log2(1 + speed/(level*${s.speedReferencePerLevel}))), survivability, consistency and coverage.`;
}

/* -------------------------------------------------------------------------- */
/* Main optimizer                                                             */
/* -------------------------------------------------------------------------- */

export function runOptimization(req: OptimizerRequest, data: AppData, index: DataIndexes, onProgress?: (p: OptimizerProgress) => void): OptimizerResult {
  const start = Date.now();
  const ctx = buildContext(req, data, index, start, onProgress);
  const log = (phase: string, pct: number, detail?: string) => emit(ctx, phase, pct, detail);

  if (ctx.skippedNoStats > 0) {
    ctx.notes.push(`${ctx.skippedNoStats} of ${data.creatures.length} creatures have no wiki base stats and cannot be simulated; ${ctx.allCreatureCount} were scored.`);
  }
  ctx.notes.push(`Candidate pool: ${ctx.poolLabel} — ${ctx.poolEligible} eligible, ${ctx.poolSize} in pool (${ctx.shortlist.length} primary shortlist, ${ctx.partnerShortlist.length} partner shortlist); ${ctx.skippedNoStats} of ${data.creatures.length} creatures skipped for missing wiki base stats.`);
  if (ctx.objective === 'clear') {
    ctx.notes.push(`Objective: clear (${ctx.scenario.name}) — displayed damage is capped at enemy HP; scoring uses clear progress plus continuous raw/overkill quality, clear turns, absolute speed (canonical level-based reference), survivability, consistency and coverage.`);
  } else {
    ctx.notes.push(`Objective: dummy (${ctx.scenario.name}) — no enemy turns; damage is scored relative to the starting build with absolute speed quality.`);
  }
  ctx.notes.push(fusionPolicyNote());

  log('Scoring candidate pools', 3, `${ctx.shortlist.length} shortlist / ${ctx.partnerShortlist.length} partners from ${ctx.poolLabel} (${ctx.poolEligible} eligible, ${ctx.allCreatureCount} statted)`);

  // ---- Baseline from the original build ----
  const original = deepClone(req.build);
  normalizeParty(original);
  // Legality/availability repairs apply even when the matching gear move is disabled.
  sanitizeBuildLegality(original, ctx);
  const baseline = scoreBaseline(ctx, original);

  // ---- Initial party (preserves current primaries/fusions when possible, honours moves.roster) ----
  let working = deepClone(original);
  const primaries = initialPrimaries(working, ctx);
  applyPrimaries(working, primaries, ctx);
  ensureRequiredCreatures(working, ctx);
  prepareBuild(working, ctx);
  let current = evaluateBuildCtx(ctx, working);
  const state: SearchState = { working: deepClone(current.build), current };

  // ---- Specialization selection (early, so structural search runs under the chosen spec) ----
  let topSpecIds: string[] = [];
  if (req.specMode === 'choose') {
    log('Checking specializations', 7);
    topSpecIds = chooseBestSpecification(ctx, state);
  }

  // ---- Diverse multi-start fusion seeds before local search ----
  if (moveEnabled(ctx, 'fusions')) {
    seedFusions(ctx, state);
  }

  // ---- Interleaved roster <-> fusion passes + one joint structural move pass ----
  log('Searching creature roster', 10, `shortlist ${ctx.shortlist.length} from ${ctx.poolLabel} (${ctx.poolSize} in pool)`);
  log('Searching fusions', 16, `partners ${ctx.partnerShortlist.length} from ${ctx.poolLabel}`);
  if (moveEnabled(ctx, 'roster') || moveEnabled(ctx, 'fusions')) {
    for (let round = 0; round < 2; round += 1) {
      if (!continueSearch(ctx)) break;
      let roundImproved = false;
      if (moveEnabled(ctx, 'roster')) {
        if (rosterSweep(ctx, state)) roundImproved = true;
      }
      if (!continueSearch(ctx)) break;
      if (moveEnabled(ctx, 'fusions')) {
        if (fusionSweep(ctx, state)) roundImproved = true;
      }
      if (!roundImproved) break;
    }
    if (continueSearch(ctx) && moveEnabled(ctx, 'roster') && moveEnabled(ctx, 'fusions')) {
      jointSweep(ctx, state);
    }
  }

  // ---- Party order search ----
  log('Searching party order', 36);
  searchOrder(ctx, state);

  // ---- Trait placement local search (Artifact Trait Slot) ----
  log('Searching trait placement', 55);
  searchTraits(ctx, state);

  // ---- Spell Gem local search ----
  log('Searching Spell Gems', 64);
  searchGems(ctx, state);

  // ---- Artifact type local search ----
  log('Searching Artifacts', 73);
  searchArtifacts(ctx, state);

  // ---- Anointments local search ----
  log('Searching Anointments', 82);
  searchAnointments(ctx, state);

  // ---- Post-gear structural refinement using gear-preserving evaluation + local gear repair/optimization ----
  log('Refining roster & fusions', 88, `partners ${ctx.partnerShortlist.length} · shortlist ${ctx.shortlist.length}`);
  if (moveEnabled(ctx, 'roster') || moveEnabled(ctx, 'fusions')) {
    for (let pass = 0; pass < 2; pass += 1) {
      if (!continueSearch(ctx)) break;
      const changed = structuralRefinePass(ctx, state);
      if (!changed) break;
      refineGearAfterStructure(ctx, state);
    }
  }

  // ---- Revisit top specializations on the optimized structure ----
  if (req.specMode === 'choose') {
    log('Revisiting specializations', 90);
    revisitSpecifications(ctx, state, topSpecIds);
  } else if (!state.working.specializationId) {
    // locked "any spec" build: keep no spec, but anointments auto-fill still works.
  }

  log('Ranking results', 92);
  if (ctx.timedOut) {
    addNote(ctx, `Time budget (${Math.round(req.timeBudgetMs / 100) / 10}s) reached; returning the best results found so far.`);
  }

  // Build final candidate list: only builds that satisfy required/banned constraints; policy gate applied.
  const baselineFitsConstraints = !baseline.violates;
  let pool = ctx.archive.filter((r) => !r.violates);
  if (baselineFitsConstraints && !pool.some((r) => r.sig === baseline.sig)) pool.push(baseline);
  const usePolicyGate = ctx.fusionPolicy === 'require-all' || ctx.fusionPolicy === 'preserve-existing';
  if (usePolicyGate && pool.length > 0) {
    const satisfied = pool.filter((r) => r.policySatisfied);
    if (satisfied.length > 0) {
      pool = satisfied;
    } else if (ctx.fusionPolicy === 'require-all') {
      addNote(ctx, 'Fusion policy require-all could not be satisfied with legal fusion partners for every filled slot; returning the best-effort build. Enable more creatures or adjust constraints.');
    } else {
      addNote(ctx, 'Fusion policy preserve-existing could not keep every original fusion pair under the current constraints; returning the best available attempt.');
    }
  }
  let bestRecord: EvalRecord;
  if (pool.length > 0) {
    pool.sort((a, b) => compareRecords(a, b, ctx));
    bestRecord = pool[0];
  } else if (baselineFitsConstraints) {
    bestRecord = baseline;
  } else {
    // No build satisfies every required/banned constraint (for example a required trait could not be placed).
    // Return the best available attempt with an explicit note instead of silently violating; violating candidates were
    // never archived, so if any valid candidate had been found it would be chosen above.
    addNote(ctx, 'No candidate satisfies all required/banned constraints; returning the current build as the best available attempt. Enable the needed moves or adjust the constraints.');
    bestRecord = baseline;
  }
  const records = pool.length > 0 ? [...pool] : [bestRecord];
  if (!records.some((r) => r.sig === bestRecord.sig)) records.push(bestRecord);
  records.sort((a, b) => compareRecords(a, b, ctx));

  const chosenSpec = bestRecord.build.specializationId ? index.specById.get(bestRecord.build.specializationId) ?? null : null;

  const toCandidate = (rec: EvalRecord, rank: number, includeDetail = false): OptimizerCandidateResult => {
    const candidate: OptimizerCandidateResult = {
      rank,
      score: rec.score,
      label: candidateLabel(rec, ctx),
      summary: candidateSummary(rec, ctx),
      metrics: rec.summary,
      build: deepClone(rec.build),
      changes: describeChanges(original, rec.build, ctx),
    };
    if (includeDetail) {
      candidate.breakdown = rec.quick.expected.breakdown.map((b) => ({ source: b.source, kind: b.kind, amount: b.amount, pct: b.pct }));
      candidate.log = rec.quick.expected.log;
    }
    return candidate;
  };

  // Alternatives: top distinct cores by score/comparator, plus Pareto-optimal cores; keep fused/unfused diversity.
  const distinct: EvalRecord[] = [];
  const seen = new Set<string>();
  const pushDistinct = (rec: EvalRecord | undefined) => {
    if (!rec || seen.has(rec.sig)) return;
    seen.add(rec.sig);
    distinct.push(rec);
  };
  pushDistinct(bestRecord);
  // Pareto-optimal cores come first so the table shows the trade-off frontier; then fill with the top remaining cores.
  const frontier = paretoFrontier(records, req.goals, ctx);
  for (const r of frontier) {
    if (distinct.length >= 10) break;
    pushDistinct(r);
  }
  for (const r of records) {
    if (distinct.length >= 10) break;
    pushDistinct(r);
  }
  // Ensure alternatives retain at least one fused and one unfused core when both exist in the candidate pool.
  const ensureFusionCategory = (wantFused: boolean) => {
    if (distinct.some((r) => (r.fusedCount > 0) === wantFused)) return;
    const alt = records.find((r) => (r.fusedCount > 0) === wantFused && !seen.has(r.sig));
    if (!alt) return;
    if (distinct.length < 10) {
      pushDistinct(alt);
    } else {
      const replaceIdx = distinct.length - 1;
      if (distinct[replaceIdx] !== bestRecord) {
        seen.delete(distinct[replaceIdx].sig);
        distinct[replaceIdx] = alt;
        seen.add(alt.sig);
      }
    }
  };
  ensureFusionCategory(true);
  ensureFusionCategory(false);

  const bestCandidate = toCandidate(bestRecord, 1, true);
  const alternatives = distinct.slice(1, 10).map((r, idx) => toCandidate(r, idx + 2, false));

  const elapsedMs = Date.now() - start;
  log('Done', 100, `${ctx.judged} builds evaluated`);

  return {
    judged: ctx.judged,
    evaluatedCreatures: ctx.allCreatureCount,
    poolSize: ctx.poolSize,
    shortlistSize: ctx.shortlist.length,
    specMode: req.specMode,
    chosenSpecName: chosenSpec?.name ?? null,
    fusionPolicy: ctx.fusionPolicy,
    best: bestCandidate,
    alternatives,
    baseline: {
      expectedDamage: baseline.summary.expectedDamage,
      survivabilityPct: baseline.summary.survivabilityPct,
      coveragePct: baseline.summary.coveragePct,
      ttkTurns: baseline.summary.ttkTurns,
      speedScore: baseline.summary.speedScore,
      acquisitionCost: baseline.summary.acquisitionCost,
      label: baselineLabel(original, ctx),
      objective: baseline.summary.objective,
      targetHp: baseline.summary.targetHp,
      clearTurns: baseline.summary.clearTurns,
      rawDamage: baseline.summary.rawDamage,
      overkillDamage: baseline.summary.overkillDamage,
    },
    notes: ctx.notes,
    elapsedMs,
    coverage: bestRecord.quick.coverage,
    assumptions: [],
  };
}

function violatesConstraints(build: Build, ctx: Ctx): boolean {
  for (const rid of ctx.requiredCreatureIds) {
    if (!build.party.some((s) => s.creatureId === rid || s.fusionId === rid)) return true;
  }
  for (const bid of ctx.bannedCreatureIds) {
    if (build.party.some((s) => s.creatureId === bid || s.fusionId === bid)) return true;
  }
  if (ctx.requiredTraitIds.length) {
    const present = new Set<string>();
    for (const s of build.party) {
      if (s.artifactTraitId) present.add(s.artifactTraitId);
      if (s.nether?.enabled) for (const nt of s.nether.traitIds || []) if (nt) present.add(nt);
      const p = s.creatureId ? ctx.index.creatureById.get(s.creatureId) : null;
      const fp = s.fusionId ? ctx.index.creatureById.get(s.fusionId) : null;
      if (p?.traitId) present.add(p.traitId);
      if (fp?.traitId) present.add(fp.traitId);
    }
    for (const rt of ctx.requiredTraitIds) if (!present.has(rt)) return true;
  }
  for (const bt of ctx.bannedTraitIds) {
    for (const s of build.party) {
      if (s.artifactTraitId === bt) return true;
      if (s.nether?.enabled) for (const nt of s.nether.traitIds || []) if (nt === bt) return true;
      const p = s.creatureId ? ctx.index.creatureById.get(s.creatureId) : null;
      const fp = s.fusionId ? ctx.index.creatureById.get(s.fusionId) : null;
      if (p?.traitId === bt || fp?.traitId === bt) return true;
    }
  }
  return false;
}

function candidateLabel(rec: EvalRecord, ctx: Ctx): string {
  const names = rec.build.party.map((s) => {
    const p = s.creatureId ? ctx.index.creatureById.get(s.creatureId)?.name : '';
    const f = s.fusionId ? ctx.index.creatureById.get(s.fusionId)?.name : '';
    return p ? (f ? `${p} + ${f}` : p) : '';
  }).filter(Boolean);
  const base = names.slice(0, 3).join(' / ') + (names.length > 3 ? ` +${names.length - 3}` : '');
  if (ctx.objective === 'clear') {
    const ct = rec.summary.clearTurns;
    const clearText = ct != null ? `clear ${ct}t` : 'no clear';
    return base ? `${base} · ${clearText}` : clearText;
  }
  return base;
}

function baselineLabel(build: Build, ctx: Ctx): string {
  const spec = build.specializationId ? ctx.index.specById.get(build.specializationId)?.name : null;
  return `${build.name || 'Current build'}${spec ? ` (${spec})` : ''}`;
}

function candidateSummary(rec: EvalRecord, ctx: Ctx): string {
  const m = rec.summary;
  if (ctx.objective === 'clear') {
    const clearText = m.clearTurns != null
      ? `clears in ${m.clearTurns} turn${m.clearTurns === 1 ? '' : 's'}`
      : `does not clear in ${ctx.req.sim.horizon} turns`;
    return `${m.expectedDamage.toLocaleString('en-US')} damage vs ${m.targetHp?.toLocaleString('en-US') ?? '?'} enemy HP (${clearText}); ${m.survivabilityPct}% team HP left; ${m.coveragePct}% effects modeled.`;
  }
  const ttk = m.ttkTurns != null ? `kills in ${m.ttkTurns} turn${m.ttkTurns === 1 ? '' : 's'}` : 'does not kill in horizon';
  return `${m.expectedDamage.toLocaleString('en-US')} damage over ${ctx.req.sim.horizon} turns (${ttk}); ${m.survivabilityPct}% team HP left; ${m.coveragePct}% effects modeled.`;
}

function describeChanges(original: Build, result: Build, ctx: Ctx): string[] {
  const out: string[] = [];
  const nameOf = (id: string | null | undefined) => (id ? ctx.index.creatureById.get(id)?.name ?? id : '—');
  const origOrder = original.party.map((s) => s.creatureId);
  const resOrder = result.party.map((s) => s.creatureId);
  if (JSON.stringify(origOrder) !== JSON.stringify(resOrder)) {
    out.push(`Party: ${resOrder.filter(Boolean).map((id) => nameOf(id)).join(', ') || 'empty'}`);
  }
  // Compare fusion mappings as slot pairs sorted as a multiset so duplicate species/partners are handled correctly.
  const fusionPairList = (b: Build) => b.party
    .filter((s) => s.creatureId && s.fusionId)
    .map((s) => `${s.creatureId}=>${s.fusionId}`)
    .sort();
  if (JSON.stringify(fusionPairList(original)) !== JSON.stringify(fusionPairList(result))) {
    const resultFused = result.party.filter((s) => s.creatureId && s.fusionId);
    if (resultFused.length === 0) {
      out.push('Fusions: removed (all creatures unfused)');
    } else {
      out.push('Fusions: ' + resultFused.map((s) => `${nameOf(s.creatureId)} + ${nameOf(s.fusionId)}`).join(', '));
    }
  }
  if ((original.specializationId ?? null) !== (result.specializationId ?? null)) {
    out.push(`Specialization: ${result.specializationId ? ctx.index.specById.get(result.specializationId)?.name ?? result.specializationId : 'none'}`);
  }
  const gemsStr = (b: Build) => b.party.map((s) => (s.gems || []).map((g) => `${g.spellId ?? ''}:${g.tier}:${(g.propertyIds || []).filter(Boolean).join('+')}`).join(',')).join(' | ');
  if (gemsStr(original) !== gemsStr(result)) {
    const names = result.party.flatMap((s) => (s.gems || []).map((g) => (g.spellId ? ctx.index.spellById.get(g.spellId)?.name : null)).filter(Boolean)) as string[];
    const propNames = result.party.flatMap((s) => (s.gems || []).flatMap((g) => (g.propertyIds || []).filter(Boolean).map((pid) => ctx.index.gemPropById.get(pid!)?.name ?? pid))) as string[];
    const parts: string[] = [];
    if (names.length) parts.push([...new Set(names)].slice(0, 8).join(', '));
    if (propNames.length) parts.push(`properties: ${[...new Set(propNames)].slice(0, 6).join(', ')}`);
    out.push(`Spell Gems: ${parts.join(' · ') || 'updated'}`);
  }
  const netherSpellStr = (b: Build) => b.party.map((s) => (s.nether?.spellIds || []).map((id) => id ?? '').join(',')).join(' | ');
  if (netherSpellStr(original) !== netherSpellStr(result)) {
    const spellNames = result.party.flatMap((s) => (s.nether?.spellIds || []).filter(Boolean).map((id) => ctx.index.spellById.get(id!)?.name ?? id));
    out.push(`Nether spells: ${[...new Set(spellNames)].slice(0, 6).join(', ') || 'none'}`);
  }
  const artStr = (b: Build) => b.party.map((s) => `${s.artifact.typeId}:${s.artifact.tier}:${s.artifact.extraUpgrade ? 'x' : ''}:${s.artifact.statSlots.join(',')}:${s.artifact.trickSlots.join(',')}:${s.artifact.spellSlotId ?? ''}`).join(' | ');
  if (artStr(original) !== artStr(result)) out.push(`Artifacts: ${result.party.filter((s) => s.creatureId && s.artifact.typeId).map((s) => `${s.artifact.typeId} T${s.artifact.tier}${s.artifact.extraUpgrade ? '+' : ''}`).slice(0, 3).join(', ')}${result.party.length > 3 ? '…' : ''}`);
  const trStr = (b: Build) => b.party.map((s) => `${s.artifactTraitId ?? ''}/${(s.nether?.traitIds || []).join(',')}`).join(' | ');
  if (trStr(original) !== trStr(result)) {
    const traits = result.party.flatMap((s) => [s.artifactTraitId, ...(s.nether?.enabled ? s.nether.traitIds : [])]).filter(Boolean).map((id) => ctx.index.traitById.get(id!)?.name ?? id);
    out.push(`Trait placement: ${[...new Set(traits)].slice(0, 8).join(', ') || 'updated'}`);
  }
  const relStr = (b: Build) => b.relics.map((r) => `${r.relicId}@${r.bearer}:${r.rank}`).join('|');
  if (relStr(original) !== relStr(result)) {
    out.push(`Relics: ${result.relics.filter((r) => r.relicId).map((r) => `${ctx.index.relicById.get(r.relicId!)?.name ?? r.relicId} (rank ${r.rank})`).slice(0, 6).join(', ') || 'none'}`);
  }
  const pkStr = (b: Build) => JSON.stringify(b.perkRanks) + '|' + (b.anointments || []).join(',');
  if (pkStr(original) !== pkStr(result)) {
    const owned = Object.keys(result.perkRanks || {});
    const an = result.anointments || [];
    out.push(`Perks: ${owned.length ? `${owned.length} specced` : 'none'} · Anointments: ${an.map((id) => ctx.index.perkById.get(id)?.name ?? id).join(', ') || 'none'}`);
  }
  const cgStr = (b: Build) => JSON.stringify(b.cardTargets) + '|' + JSON.stringify(b.guildTargets);
  if (cgStr(original) !== cgStr(result)) {
    const cards = Object.entries(result.cardTargets || {}).filter(([, v]) => v > 0).length;
    const guilds = Object.entries(result.guildTargets || {}).filter(([, v]) => v > 0).map(([g, r]) => `${ctx.data.reference.guilds.find((x) => x.id === g)?.name ?? g} rank ${r}`);
    out.push(`Cards: ${cards} set${cards === 1 ? '' : 's'} targeted · Guilds: ${guilds.join(', ') || 'none'}`);
  }
  if (out.length === 0) out.push('No changes — the current build already scored best under these settings.');
  return out;
}

function paretoFrontier(records: EvalRecord[], goals: GoalWeights, ctx: Ctx): EvalRecord[] {
  const useDamage = goals.damage > 0;
  const useTtk = goals.ttk > 0;
  const useSurv = goals.survivability > 0;
  const useCons = goals.consistency > 0;
  const useSpeed = goals.speed > 0;
  const useCost = goals.acquisition > 0;
  const dominates = (a: EvalRecord, b: EvalRecord): boolean => {
    let better = false;
    let worse = false;
    const cmp = (av: number, bv: number) => {
      if (av > bv + 1e-9) better = true;
      else if (av < bv - 1e-9) worse = true;
    };
    if (useDamage) cmp(a.summary.expectedDamage, b.summary.expectedDamage);
    if (useTtk) {
      const av = a.summary.ttkTurns != null ? -a.summary.ttkTurns : -999;
      const bv = b.summary.ttkTurns != null ? -b.summary.ttkTurns : -999;
      cmp(av, bv);
    }
    if (useSurv) cmp(a.summary.survivabilityPct, b.summary.survivabilityPct);
    if (useCons) cmp(a.summary.consistencyPct, b.summary.consistencyPct);
    if (useSpeed) cmp(a.summary.speedScore, b.summary.speedScore);
    if (useCost && a.summary.acquisitionCost != null && b.summary.acquisitionCost != null) cmp(-a.summary.acquisitionCost, -b.summary.acquisitionCost);
    return better && !worse;
  };
  const frontier: EvalRecord[] = [];
  for (const r of records) {
    if (!records.some((o) => o !== r && dominates(o, r))) frontier.push(r);
  }
  return frontier.sort((a, b) => compareRecords(a, b, ctx));
}

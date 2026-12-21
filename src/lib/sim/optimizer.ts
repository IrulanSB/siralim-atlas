import type { AppData, Build, CardSet, Creature, DataIndexes, PartySlot, Perk, Relic, Spell, Trait } from '../types';
import { anointmentCap, artifactCost, relicCostTotal, specPerks } from '../build';
import { SIM_CONSTANTS, SPELL_TIERS } from './assumptions';
import { analyzeGenericText, analyzePerk, analyzeSpell, analyzeTrait, type PerkModel, type SpellModel, type TraitModel } from './effects';
import { evaluateQuick, type QuickEvaluation } from './evaluate';
import {
  poolTraitAllowed, resolveCandidatePool, type CandidateMode as PoolCandidateMode,
} from './candidatePools';
import { resolveSimScenario } from './scenarios';
import type {
  GoalWeights, OptimizerCandidateResult, OptimizerMove, OptimizerProgress, OptimizerRequest,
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

type Gear = { artifactTier: number; gemTier: number; relicRank: number; extraUpgrade: boolean };

interface EvalRecord {
  build: Build;
  sig: string;
  score: number;
  coveragePct: number;
  quick: QuickEvaluation;
  cost: number;
  summary: OptimizerCandidateResult['metrics'];
  /** True when the build violates required/banned creature or trait constraints. */
  violates: boolean;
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
  shortlist: Creature[];
  partnerShortlist: Creature[];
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

function shouldAcceptCandidate(rec: EvalRecord, current: EvalRecord): boolean {
  if (rec.violates) return false;
  if (current.violates) return true;
  return rec.score > current.score + 1e-9;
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
  const ctx: Ctx = {
    req, data, index, gear, baseline: null, cache: new Map(), archive: [], judged: 0,
    startTime: start, deadline: start + Math.max(500, req.timeBudgetMs), timedOut: false,
    scenario, objective: scenario.objective,
    shortlist: [], partnerShortlist: [], poolIds: new Set(), poolLabel: 'All creatures', poolSize: 0, poolEligible: 0,
    skippedNoStats: 0, allCreatureCount: 0, traitPool: [], traitScore: new Map(),
    topSpellsByClass: new Map(), topSpellsAll: [], topPerks: [], topCards: [], relicsByStat: new Map(), allRelics: [],
    notes: [], requiredCreatureIds: [], bannedCreatureIds: new Set(), requiredTraitIds: [], bannedTraitIds: new Set(), progress,
  };
  normalizeParty(req.build);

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

  // Partner shortlist: separate ranking focused on fused trait value plus average-friendly stats.
  const partnerLimit = isAll
    ? PARTNER_SHORTLIST_ALL
    : isBuild
      ? Math.max(poolLen, 16)
      : poolLen <= 32
        ? poolLen
        : PARTNER_SHORTLIST_POOL_MAX;
  const partnerRanked = pool.creatures.map((c) => ({ c, s: partnerHeuristic(c, index) }))
    .sort((a, b) => b.s - a.s || a.c.name.localeCompare(b.c.name));
  const partners: Creature[] = [];
  const addPartner = (c: Creature) => {
    if (ctx.bannedCreatureIds.has(c.id) || creatureHasBannedInnateTrait(ctx, c)) return;
    if (!partners.some((x) => x.id === c.id)) partners.push(c);
  };
  for (const id of ctx.requiredCreatureIds) {
    const c = index.creatureById.get(id);
    if (c && ctx.poolIds.has(c.id) && !ctx.bannedCreatureIds.has(c.id)) addPartner(c);
  }
  for (const slot of req.build.party) {
    if (!slot.fusionId || !ctx.poolIds.has(slot.fusionId)) continue;
    const c = index.creatureById.get(slot.fusionId);
    if (c && !ctx.bannedCreatureIds.has(c.id)) addPartner(c);
  }
  for (const { c } of partnerRanked) {
    if (partners.length >= Math.max(partnerLimit, ctx.requiredCreatureIds.length)) break;
    addPartner(c);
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

function fillArtifacts(build: Build, ctx: Ctx): void {
  const tier = ctx.gear.artifactTier;
  const extra = ctx.gear.extraUpgrade;
  for (const slot of build.party) {
    if (!slotFilled(slot)) continue;
    const role = roleStat(slot, ctx.index);
    const typeId = role === 'intelligence' ? 'staff' : 'sword';
    slot.artifact.typeId = typeId;
    slot.artifact.tier = tier;
    slot.artifact.extraUpgrade = extra;
    const unlockedStats: number[] = [];
    if (tier >= 3) unlockedStats.push(0);
    if (tier >= 10) unlockedStats.push(1);
    if (tier >= 35) unlockedStats.push(2);
    slot.artifact.statSlots = [null, null, null];
    const primaryMod = STAT_MOD_ID[role] ?? 'artmod:intelligence';
    for (const si of unlockedStats) slot.artifact.statSlots[si] = primaryMod;
    slot.artifact.trickSlots = [null, null];
    if (tier >= 5) slot.artifact.trickSlots[0] = role === 'intelligence' ? 'artmod:spellpotency' : 'artmod:attackdamage';
    if (tier >= 25) slot.artifact.trickSlots[1] = 'artmod:damagereduction';
    slot.artifact.spellSlotId = tier >= 50 ? (ctx.topSpellsAll[0]?.id ?? null) : null;
  }
}

function fillGems(build: Build, ctx: Ctx): void {
  const tier = ctx.gear.gemTier;
  const propCount = tier >= 15 ? 3 : tier >= 10 ? 2 : tier >= 5 ? 1 : 0;
  const propIds = ['gemprop:increaseddamage', 'gemprop:defensepenetration', 'gemprop:castsonextraenemy'];
  for (const slot of build.party) {
    if (!slotFilled(slot)) continue;
    const klass = effectiveClass(slot, ctx.index);
    // Use the broadest modeled class pool (damage + Burning/status interaction spells) so a
    // class-changing fusion partner is evaluated with sensible gems instead of a narrow 3-spell slice.
    const spells = (ctx.topSpellsByClass.get(klass) ?? []).slice(0, 3);
    slot.gems = [0, 1, 2].map((gi) => {
      const sp = spells[gi];
      if (!sp) return { spellId: null, tier: 1, propertyIds: [null, null, null] as (string | null)[] };
      const props: (string | null)[] = [null, null, null];
      for (let pi = 0; pi < propCount && pi < 3; pi += 1) props[pi] = propIds[pi] ?? null;
      return { spellId: sp.id, tier, propertyIds: props };
    });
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

function fillTraits(build: Build, ctx: Ctx): void {
  const exclude = new Set<string>();
  // Reserve creature traits (innate/fused) so we do not duplicate them in artifact/nether slots.
  for (const slot of build.party) {
    if (!slotFilled(slot)) continue;
    const primary = ctx.index.creatureById.get(slot.creatureId!);
    if (primary?.traitId) exclude.add(primary.traitId);
    const partner = slot.fusionId ? ctx.index.creatureById.get(slot.fusionId) : null;
    if (partner?.traitId) exclude.add(partner.traitId);
  }
  for (const t of ctx.traitPool) if (ctx.bannedTraitIds.has(t.id)) exclude.add(t.id);
  for (const bid of ctx.bannedTraitIds) exclude.add(bid);

  // Required traits take precedence.
  const required = ctx.requiredTraitIds.filter((id) => !ctx.bannedTraitIds.has(id));
  for (const slot of build.party) {
    if (!slotFilled(slot)) continue;
    const artifact = slot.artifact;
    // Artifact Trait Slot
    if (artifact.tier >= 15) {
      let pick: string | null = null;
      for (const rt of required) {
        if (!exclude.has(rt)) { pick = rt; break; }
      }
      if (!pick) {
        const t = nextBestTrait(build, ctx, exclude);
        pick = t?.id ?? null;
      }
      if (pick) {
        slot.artifactTraitId = pick;
        exclude.add(pick);
      } else {
        slot.artifactTraitId = null;
      }
    } else {
      slot.artifactTraitId = null;
    }
    // Nether Slot targets (only with extra upgrade)
    if (artifact.tier >= 50 && artifact.extraUpgrade) {
      const nether = slot.nether || { enabled: false, rarity: 0, traitIds: [null, null, null], spellIds: [null, null, null], extraGemSlots: 0, note: '' };
      nether.enabled = true;
      nether.rarity = nether.rarity || 0;
      nether.traitIds = [null, null, null];
      // Nether spell targets are user data (never modified by trait optimization); preserve them.
      nether.spellIds = Array.isArray(nether.spellIds) ? [...nether.spellIds] : [null, null, null];
      nether.extraGemSlots = nether.extraGemSlots || 0;
      slot.nether = nether;
      for (let ni = 0; ni < 3; ni += 1) {
        let pick: string | null = null;
        for (const rt of required) {
          if (!exclude.has(rt)) { pick = rt; break; }
        }
        if (!pick) {
          const t = nextBestTrait(build, ctx, exclude);
          pick = t?.id ?? null;
        }
        if (!pick) break;
        nether.traitIds[ni] = pick;
        exclude.add(pick);
      }
    } else if (slot.nether) {
      slot.nether.enabled = false;
      slot.nether.traitIds = [null, null, null];
      // Preserve slot.nether.spellIds (user data) while disabling trait-target optimization.
    }
  }
  // If required traits could not be placed (e.g., no available slots), report once.
  for (const rt of required) {
    if (!traitAlreadyInParty(build, rt, ctx)) {
      const t = ctx.index.traitById.get(rt);
      addNote(ctx, `Required trait could not be placed: ${t?.name ?? rt}`);
    }
  }
}

function fillRelics(build: Build, ctx: Ctx): void {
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
  if (hardRd != null && hardRd < 415) { build.anointments = []; return; }
  build.anointments = [];
  const cap = Math.max(0, anointmentCap(build, ctx.data));
  for (const p of ctx.topPerks) {
    if (build.anointments.length >= cap) break;
    if (owned.has(p.id)) continue;
    if (build.anointments.includes(p.id)) continue;
    build.anointments.push(p.id);
  }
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

function prepareBuild(build: Build, ctx: Ctx): Build {
  normalizeParty(build);
  if (moveEnabled(ctx, 'artifacts')) fillArtifacts(build, ctx);
  if (moveEnabled(ctx, 'gems')) fillGems(build, ctx);
  if (moveEnabled(ctx, 'traits')) fillTraits(build, ctx);
  if (moveEnabled(ctx, 'relics')) fillRelics(build, ctx);
  if (moveEnabled(ctx, 'perks')) fillPerks(build, ctx);
  if (moveEnabled(ctx, 'cards')) fillCardsGuilds(build, ctx);
  return build;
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
  };
}

function computeScore(ctx: Ctx, quick: QuickEvaluation, cost: number | null): number {
  const w = ctx.req.goals;
  const base = ctx.baseline?.quick;
  const bm = base?.expected;
  const cm = quick.expected;
  const horizon = ctx.req.sim.horizon;
  const capRatio = (v: number) => Math.max(0, Math.min(3, v));
  let score = 0.05 * quick.coverage.pct;

  if (ctx.objective === 'clear') {
    // Clear-focused scoring: damage is credited as progress through enemy HP (capped at 1),
    // clear turns are weighted strongly, and survivability is measured on an absolute scale.
    const targetHp = Math.max(1, cm.targetHp || cm.encounterHp || 1);
    const damageProgress = Math.max(0, Math.min(1, cm.totalDamage / targetHp));
    const clearTurns = clearTurnsOf(cm);
    if (w.damage > 0) {
      score += w.damage * damageProgress;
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
      const baselineSpeed = bm ? speedScoreOf(bm) : 1;
      score += w.speed * capRatio(speedScoreOf(cm) / Math.max(1, baselineSpeed));
    }
    if (w.acquisition > 0 && ctx.req.acquisition.softCost && cost != null) {
      const baselineCost = ctx.baseline?.cost ?? 0;
      const denom = baselineCost > 0 ? baselineCost : Math.max(1, cost);
      score += w.acquisition * capRatio(denom / Math.max(1, cost));
    }
    return Math.round(score * 1000) / 1000;
  }

  // Dummy objective: keep the original ratio-vs-baseline scoring unchanged.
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
    score += w.speed * capRatio(speedScoreOf(cm) / Math.max(1, bm ? speedScoreOf(bm) : 1));
  }
  if (w.acquisition > 0 && ctx.req.acquisition.softCost && cost != null) {
    const baselineCost = ctx.baseline?.cost ?? 0;
    const denom = baselineCost > 0 ? baselineCost : Math.max(1, cost);
    score += w.acquisition * capRatio(denom / Math.max(1, cost));
  }
  return Math.round(score * 1000) / 1000;
}

function evaluateBuildCtx(ctx: Ctx, build: Build, assess = true): EvalRecord {
  const sig = buildSignature(build);
  const cached = ctx.cache.get(sig);
  if (cached) return cached;
  const quick = evaluateQuick(build, ctx.data, ctx.index, ctx.req.sim, 'optimizer');
  ctx.judged += 1;
  const cost = ctx.req.acquisition.softCost || (ctx.req.goals.acquisition > 0) ? estimateAcquisitionCost(build, ctx.data) : null;
  const score = assess ? computeScore(ctx, quick, cost) : 0;
  const violates = violatesConstraints(build, ctx);
  const record: EvalRecord = {
    build: deepClone(build), sig, score, coveragePct: quick.coverage.pct, quick, cost: cost ?? 0,
    summary: summarizeRecordMetrics(ctx, quick, cost), violates,
  };
  ctx.cache.set(sig, record);
  if (violates) return record; // violating builds are never archived
  // Keep the best-scoring variant per distinct core (specialization + roster + fusion mapping) for meaningful alternatives.
  const ck = coreKey(record.build);
  const existingIdx = ctx.archive.findIndex((r) => coreKey(r.build) === ck);
  if (existingIdx >= 0) {
    if (ctx.archive[existingIdx].violates) {
      ctx.archive.splice(existingIdx, 1, record);
    } else {
      const old = ctx.archive[existingIdx];
      const better = record.score > old.score + 1e-9
        || (Math.abs(record.score - old.score) <= 1e-9 && record.quick.expected.totalDamage >= old.quick.expected.totalDamage);
      if (better) ctx.archive.splice(existingIdx, 1, record);
    }
  } else {
    ctx.archive.push(record);
  }
  ctx.archive.sort((a, b) => b.score - a.score || b.quick.expected.totalDamage - a.quick.expected.totalDamage || a.sig.localeCompare(b.sig));
  if (ctx.archive.length > 32) ctx.archive.length = 32;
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
  rec.score = computeScore(ctx, rec.quick, rec.cost);
  // Recompute archived candidate scores with baseline normalization.
  for (const r of ctx.archive) {
    if (r.sig === rec.sig) continue;
    r.score = computeScore(ctx, r.quick, r.cost);
  }
  ctx.archive.sort((a, b) => b.score - a.score || b.quick.expected.totalDamage - a.quick.expected.totalDamage || a.sig.localeCompare(b.sig));
  return rec;
}

/* -------------------------------------------------------------------------- */
/* Team selection helpers                                                     */
/* -------------------------------------------------------------------------- */

/** Clear a fusion that would be a nonsensical self-fusion, a banned creature, or a banned innate/fused trait. */
function cleanFusionId(ctx: Ctx, fusionId: string | null | undefined, primaryId: string | null): string | null {
  if (!fusionId || !primaryId) return null;
  if (fusionId === primaryId) return null;
  if (ctx.bannedCreatureIds.has(fusionId)) return null;
  if (creatureIdHasBannedInnateTrait(ctx, fusionId)) return null;
  if (moveEnabled(ctx, 'fusions')) {
    // While fusions may change, only partners inside the resolved candidate pool (or required) are kept/searched.
    if (!ctx.poolIds.has(fusionId)) return null;
    const fc = ctx.index.creatureById.get(fusionId);
    if (!fc || !fc.baseStats) return null;
  }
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
      artifactTraitId: moveEnabled(ctx, 'traits') ? null : base.artifactTraitId,
      nether: moveEnabled(ctx, 'traits')
        ? {
          enabled: false,
          rarity: base.nether?.rarity ?? 0,
          traitIds: [null, null, null],
          spellIds: Array.isArray(base.nether?.spellIds) ? [...base.nether.spellIds] : [null, null, null],
          extraGemSlots: base.nether?.extraGemSlots ?? 0,
          note: base.nether?.note ?? '',
        }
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

function seedFusions(ctx: Ctx, state: SearchState): boolean {
  if (!moveEnabled(ctx, 'fusions') || ctx.partnerShortlist.length === 0) return false;
  const makeSeed = (replaceExisting: boolean): Build | null => {
    const cand = deepClone(state.working);
    let changed = false;
    for (const slot of cand.party) {
      if (!slot.creatureId) continue;
      if (!replaceExisting && slot.fusionId) continue;
      const pick = ctx.partnerShortlist.find((p) => p.id !== slot.creatureId && !ctx.bannedCreatureIds.has(p.id));
      if (!pick) continue;
      if (slot.fusionId !== pick.id) changed = true;
      slot.fusionId = pick.id;
    }
    return changed ? cand : null;
  };
  const seeds = [makeSeed(false), makeSeed(true)].filter((b): b is Build => !!b);
  let improved = false;
  for (const cand of seeds) {
    if (!continueSearch(ctx)) break;
    prepareBuild(cand, ctx);
    if (violatesConstraints(cand, ctx)) continue;
    const rec = evaluateBuildCtx(ctx, cand);
    if (shouldAcceptCandidate(rec, state.current)) {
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
    let bestRec = state.current;
    let bestId = currentId;
    for (const c of tries) {
      if (!continueSearch(ctx)) break;
      if (c.id === currentId) continue;
      if (ctx.bannedCreatureIds.has(c.id)) continue;
      if (!c.baseStats) continue;
      if (creatureHasBannedInnateTrait(ctx, c)) continue;
      if (!moveEnabled(ctx, 'fusions') && slotPartner && slotPartner === c.id) continue; // preserve locked partner; no self-fusion
      const cand = deepClone(state.working);
      const slot = cand.party[i];
      const oldFusion = slot.fusionId ?? null;
      slot.creatureId = c.id;
      // Keep fusions by identity through primary swaps: carry the slot's partner unless it would self-fuse.
      slot.fusionId = oldFusion && oldFusion !== c.id ? oldFusion : null;
      prepareBuild(cand, ctx);
      if (violatesConstraints(cand, ctx)) continue;
      const rec = evaluateBuildCtx(ctx, cand);
      if (shouldAcceptCandidate(rec, bestRec)) { bestRec = rec; bestId = c.id; }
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
    const currentPartner = slot.fusionId ?? null;
    let bestRec = state.current;
    let bestPartner = currentPartner;
    const consider = (nextPartner: string | null) => {
      if (!continueSearch(ctx)) return;
      if (wouldRemoveOnlyRequiredPartner(ctx, state.working, i, nextPartner)) return;
      const cand = deepClone(state.working);
      cand.party[i].fusionId = nextPartner;
      prepareBuild(cand, ctx);
      if (violatesConstraints(cand, ctx)) return;
      const rec = evaluateBuildCtx(ctx, cand);
      if (shouldAcceptCandidate(rec, bestRec)) { bestRec = rec; bestPartner = nextPartner; }
    };
    // Option: no fusion (unless that would drop the only copy of a required creature).
    if (currentPartner !== null) consider(null);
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
    ctx.notes.push(`Objective: clear (${ctx.scenario.name}) — damage is credited as progress through enemy HP (capped), clear turns and surviving team HP are scored.`);
  } else {
    ctx.notes.push(`Objective: dummy (${ctx.scenario.name}) — no enemy turns; damage is scored relative to the starting build.`);
  }

  log('Scoring candidate pools', 3, `${ctx.shortlist.length} shortlist / ${ctx.partnerShortlist.length} partners from ${ctx.poolLabel} (${ctx.poolEligible} eligible, ${ctx.allCreatureCount} statted)`);

  // ---- Baseline from the original build ----
  const original = deepClone(req.build);
  normalizeParty(original);
  const baseline = scoreBaseline(ctx, original);

  // ---- Initial party (preserves current primaries/fusions when possible, honours moves.roster) ----
  let working = deepClone(original);
  const primaries = initialPrimaries(working, ctx);
  applyPrimaries(working, primaries, ctx);
  ensureRequiredCreatures(working, ctx);
  prepareBuild(working, ctx);
  let current = evaluateBuildCtx(ctx, working);
  const state: SearchState = { working: deepClone(current.build), current };

  // ---- Seed fused configurations before local search ----
  if (moveEnabled(ctx, 'fusions')) {
    seedFusions(ctx, state);
  }

  // ---- Interleaved roster <-> fusion passes ----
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
  }

  // ---- Party order search ----
  log('Searching party order', 36);
  if (moveEnabled(ctx, 'order')) {
    for (let pass = 0; pass < 2; pass += 1) {
      let improved = false;
      for (let a = 0; a < MAX_PARTY; a += 1) {
        if (!continueSearch(ctx)) break;
        for (let b = a + 1; b < MAX_PARTY; b += 1) {
          if (!continueSearch(ctx)) break;
          if (!state.working.party[a].creatureId && !state.working.party[b].creatureId) continue;
          const cand = deepClone(state.working);
          const tmp = cand.party[a]; cand.party[a] = cand.party[b]; cand.party[b] = tmp;
          prepareBuild(cand, ctx);
          if (violatesConstraints(cand, ctx)) continue;
          const rec = evaluateBuildCtx(ctx, cand);
          if (shouldAcceptCandidate(rec, state.current)) {
            state.working = deepClone(rec.build);
            state.current = rec;
            improved = true;
          }
        }
      }
      if (!improved) break;
    }
  }

  // ---- Specialization selection ----
  log('Checking specializations', 46);
  if (req.specMode === 'choose') {
    let bestSpec: EvalRecord = state.current;
    for (const spec of data.specs) {
      if (!continueSearch(ctx)) break;
      const cand = deepClone(state.working);
      cand.specializationId = spec.id;
      cand.perkRanks = {};
      cand.anointments = [];
      // Only perks change here; keep all other optimized pieces intact.
      if (moveEnabled(ctx, 'perks')) fillPerks(cand, ctx);
      const rec = evaluateBuildCtx(ctx, cand);
      if (shouldAcceptCandidate(rec, bestSpec)) bestSpec = rec;
    }
    if (bestSpec !== state.current) {
      state.working = deepClone(bestSpec.build);
      state.current = bestSpec;
    }
  } else if (!state.working.specializationId) {
    // locked "any spec" build: keep no spec, but anointments auto-fill still works.
  }

  // ---- Trait placement local search (Artifact Trait Slot) ----
  log('Searching trait placement', 55);
  if (moveEnabled(ctx, 'traits') && ctx.traitPool.length > 0) {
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
          const p = s.creatureId ? index.creatureById.get(s.creatureId) : null;
          const fp = s.fusionId ? index.creatureById.get(s.fusionId) : null;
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
        if (shouldAcceptCandidate(rec, bestRec)) { bestRec = rec; bestTrait = t.id; }
      }
      if (bestTrait !== (state.working.party[i].artifactTraitId ?? null) && bestRec !== state.current) {
        state.working = deepClone(bestRec.build);
        state.current = bestRec;
      }
    }
  }

  // ---- Spell Gem local search ----
  log('Searching Spell Gems', 64);
  if (moveEnabled(ctx, 'gems')) {
    for (let i = 0; i < MAX_PARTY; i += 1) {
      if (!continueSearch(ctx)) break;
      if (!state.working.party[i].creatureId) continue;
      const klass = effectiveClass(state.working.party[i], index);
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
          if (shouldAcceptCandidate(rec, bestRec)) { bestRec = rec; bestSpell = sp.id; }
        }
        if (bestSpell !== (state.working.party[i].gems[gi]?.spellId ?? null) && bestRec !== state.current) {
          state.working = deepClone(bestRec.build);
          state.current = bestRec;
        }
      }
    }
  }

  // ---- Artifact type local search ----
  log('Searching Artifacts', 73);
  if (moveEnabled(ctx, 'artifacts')) {
    const types = ['helmet', 'sword', 'staff', 'shield', 'boots'];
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
        if (shouldAcceptCandidate(rec, bestRec)) { bestRec = rec; bestType = typeId; }
      }
      if (bestType !== (state.working.party[i].artifact.typeId ?? null) && bestRec !== state.current) {
        state.working = deepClone(bestRec.build);
        state.current = bestRec;
      }
    }
  }

  // ---- Anointments local search ----
  log('Searching Anointments', 82);
  if (moveEnabled(ctx, 'perks') && ctx.topPerks.length > 0) {
    const hardRd = req.acquisition.hardMaxRd;
    if (hardRd == null || hardRd >= 415) {
      const cap = Math.max(0, anointmentCap(state.working, data));
      const ownedPerks = new Set(Object.keys(state.working.perkRanks || {}));
      const candidates = ctx.topPerks.filter((p) => !ownedPerks.has(p.id));
      for (let pass = 0; pass < 2; pass += 1) {
        if (!continueSearch(ctx)) break;
        let improved = false;
        const slots = Math.min(cap, 5);
        for (let ai = 0; ai < slots; ai += 1) {
          if (!continueSearch(ctx)) break;
          let bestRec = state.current;
          let bestAnoint = state.working.anointments[ai] ?? null;
          const others = new Set(state.working.anointments.filter((_, idx) => idx !== ai));
          for (const p of candidates) {
            if (!continueSearch(ctx)) break;
            if (others.has(p.id)) continue;
            const cand = deepClone(state.working);
            const next = [...(cand.anointments || [])];
            while (next.length < slots) next.push(p.id);
            next[ai] = p.id;
            cand.anointments = next.slice(0, cap);
            const rec = evaluateBuildCtx(ctx, cand);
            if (shouldAcceptCandidate(rec, bestRec)) { bestRec = rec; bestAnoint = p.id; }
          }
          if (bestAnoint !== (state.working.anointments[ai] ?? null) && bestRec !== state.current) {
            state.working = deepClone(bestRec.build);
            state.current = bestRec;
            improved = true;
          }
        }
        if (!improved) break;
      }
    }
  }

  // ---- Refinement after gear/trait/perk/anointment search ----
  log('Refining roster & fusions', 88, `partners ${ctx.partnerShortlist.length} · shortlist ${ctx.shortlist.length}`);
  if (continueSearch(ctx) && moveEnabled(ctx, 'fusions')) {
    fusionSweep(ctx, state);
  }
  if (continueSearch(ctx) && moveEnabled(ctx, 'roster')) {
    const rosterChanged = rosterSweep(ctx, state);
    if (rosterChanged && continueSearch(ctx) && moveEnabled(ctx, 'fusions')) {
      fusionSweep(ctx, state);
    }
  }

  log('Ranking results', 92);
  if (ctx.timedOut) {
    addNote(ctx, `Time budget (${Math.round(req.timeBudgetMs / 100) / 10}s) reached; returning the best results found so far.`);
  }

  // Build final candidate list: only builds that satisfy required/banned constraints; baseline can win only if it does too.
  const baselineFitsConstraints = !baseline.violates;
  const candidates = ctx.archive.filter((r) => !r.violates);
  const topCandidate = candidates[0];
  let bestRecord: EvalRecord;
  if (candidates.length > 0) {
    bestRecord = baselineFitsConstraints && baseline.score > topCandidate.score + 1e-9 ? baseline : topCandidate;
  } else if (baselineFitsConstraints) {
    bestRecord = baseline;
  } else {
    // No build satisfies every required/banned constraint (for example a required trait could not be placed).
    // Return the best available attempt with an explicit note instead of silently violating; violating candidates were
    // never archived, so if any valid candidate had been found it would be chosen above.
    addNote(ctx, 'No candidate satisfies all required/banned constraints; returning the current build as the best available attempt. Enable the needed moves or adjust the constraints.');
    bestRecord = baseline;
  }
  const records = candidates.length > 0 ? [...candidates] : [bestRecord];
  if (!records.some((r) => r.sig === bestRecord.sig)) records.unshift(bestRecord);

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

  // Alternatives: top distinct cores by score, plus Pareto-optimal cores.
  const distinct: EvalRecord[] = [];
  const seen = new Set<string>();
  const pushDistinct = (rec: EvalRecord | undefined) => {
    if (!rec || seen.has(rec.sig)) return;
    seen.add(rec.sig);
    distinct.push(rec);
  };
  pushDistinct(bestRecord);
  // Pareto-optimal cores come first so the table shows the trade-off frontier; then fill with the top remaining cores.
  const frontier = paretoFrontier(records, req.goals);
  for (const r of frontier) {
    if (distinct.length >= 10) break;
    pushDistinct(r);
  }
  for (const r of records) {
    if (distinct.length >= 10) break;
    pushDistinct(r);
  }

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

function paretoFrontier(records: EvalRecord[], goals: GoalWeights): EvalRecord[] {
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
  return frontier.sort((a, b) => b.score - a.score || b.quick.expected.totalDamage - a.quick.expected.totalDamage);
}

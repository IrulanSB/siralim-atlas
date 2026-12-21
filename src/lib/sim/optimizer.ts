import type { AppData, Build, CardSet, Creature, DataIndexes, PartySlot, Perk, Relic, Spell, Trait } from '../types';
import { anointmentCap, artifactCost, relicCostTotal, specPerks } from '../build';
import { SIM_CONSTANTS, SPELL_TIERS } from './assumptions';
import { analyzeGenericText, analyzePerk, analyzeSpell, analyzeTrait, type PerkModel, type SpellModel, type TraitModel } from './effects';
import { evaluateQuick, type QuickEvaluation } from './evaluate';
import type {
  CoverageSummary, GoalWeights, OptimizerCandidateResult, OptimizerProgress, OptimizerRequest, OptimizerResult, SimMetrics,
} from './types';

const MAX_PARTY = 6;
const CANDIDATE_SHORTLIST_ALL = 56;
const CANDIDATE_SHORTLIST_POOL = 32;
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
  shortlist: Creature[];
  poolIds: Set<string>;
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

function deepClone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

function normalizeKey(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ');
}

function weightedGoalTotal(w: GoalWeights): number {
  return Math.max(0, w.damage) + Math.max(0, w.ttk) + Math.max(0, w.survivability)
    + Math.max(0, w.consistency) + Math.max(0, w.speed) + Math.max(0, w.acquisition);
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
    if (!s.gems) s.gems = [];
  });
}

function buildSignature(build: Build): string {
  const obj = {
    spec: build.specializationId,
    party: (build.party || []).map((s) => ({
      c: s.creatureId, f: s.fusionId,
      a: s.artifact ? { t: s.artifact.typeId, tr: s.artifact.tier, e: s.artifact.extraUpgrade, ss: s.artifact.statSlots, ts: s.artifact.trickSlots, sp: s.artifact.spellSlotId } : null,
      at: s.artifactTraitId,
      n: s.nether ? { e: s.nether.enabled, t: s.nether.traitIds } : null,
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

function creatureUnlockRd(c: Creature): number {
  let rd = 999;
  for (const cl of c.acquisition || []) {
    const k = cl.kind;
    let v = 999;
    if (k === 'starter') v = 0;
    else if (k === 'realm') v = typeof c.realmDepth === 'number' ? c.realmDepth : 1;
    else if (k === 'exotic' || k === 'stardust') v = 30;
    else if (k === 'gotg') v = 240;
    else if (k === 'guild' || k === 'special') v = 415;
    else if (k === 'unknown') v = 999;
    else v = typeof c.realmDepth === 'number' ? c.realmDepth : 240;
    if (v < rd) rd = v;
  }
  if (typeof c.realmDepth === 'number') rd = Math.min(rd, c.realmDepth);
  return rd;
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

function traitHeuristic(m: TraitModel): number {
  let s = 0;
  s += (m.dealtPct.attack + m.dealtPct.spell + m.dealtPct.indirect) * 120;
  for (const v of Object.values(m.statPct)) s += (v ?? 0) * 60;
  s += m.takenLessPct * 50;
  s += m.extraAttacks * 160;
  s += m.spellPotencyPct * 100;
  s += m.barrierPct * 20;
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
  if (m.teamWide) s += 25;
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

/* -------------------------------------------------------------------------- */
/* Context setup                                                              */
/* -------------------------------------------------------------------------- */

function buildContext(req: OptimizerRequest, data: AppData, index: DataIndexes, start: number, progress: Ctx['progress']): Ctx {
  const gear: Gear = req.sim.gearMode === 'max'
    ? { ...SIM_CONSTANTS.maxGear }
    : { ...SIM_CONSTANTS.benchmarkGear };
  const ctx: Ctx = {
    req, data, index, gear, baseline: null, cache: new Map(), archive: [], judged: 0,
    startTime: start, deadline: start + Math.max(500, req.timeBudgetMs), timedOut: false,
    shortlist: [], poolIds: new Set(), allCreatureCount: 0, traitPool: [], traitScore: new Map(),
    topSpellsByClass: new Map(), topSpellsAll: [], topPerks: [], topCards: [], relicsByStat: new Map(), allRelics: [],
    notes: [], requiredCreatureIds: [], bannedCreatureIds: new Set(), requiredTraitIds: [], bannedTraitIds: new Set(), progress,
  };
  normalizeParty(req.build);

  // Required / banned names -> ids
  const byName = index.creatureByName;
  for (const name of req.requiredCreatureNames || []) {
    const c = byName.get(normalizeKey(name));
    if (c) ctx.requiredCreatureIds.push(c.id);
    else if (name.trim()) ctx.notes.push(`Required creature not found: ${name}`);
  }
  for (const name of req.bannedCreatureNames || []) {
    const c = byName.get(normalizeKey(name));
    if (c) ctx.bannedCreatureIds.add(c.id);
    else if (name.trim()) ctx.notes.push(`Banned creature not found: ${name}`);
  }
  for (const name of req.requiredTraitNames || []) {
    const t = data.traits.find((x) => normalizeKey(x.name) === normalizeKey(name));
    if (t) ctx.requiredTraitIds.push(t.id);
    else if (name.trim()) ctx.notes.push(`Required trait not found: ${name}`);
  }
  for (const name of req.bannedTraitNames || []) {
    const t = data.traits.find((x) => normalizeKey(x.name) === normalizeKey(name));
    if (t) ctx.bannedTraitIds.add(t.id);
    else if (name.trim()) ctx.notes.push(`Banned trait not found: ${name}`);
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

  // Candidate creature pool.
  const hardRd = req.acquisition.hardMaxRd;
  const allWithStats = data.creatures.filter((c) => c.baseStats && !ctx.bannedCreatureIds.has(c.id)
    && (hardRd == null || creatureUnlockRd(c) <= hardRd));
  ctx.allCreatureCount = data.creatures.filter((c) => c.baseStats).length;

  const inPool = (c: Creature): boolean => {
    if (req.candidateMode === 'build') {
      const used = new Set<string>();
      for (const s of req.build.party) { if (s.creatureId) used.add(s.creatureId); if (s.fusionId) used.add(s.fusionId); }
      return used.has(c.id) || ctx.requiredCreatureIds.includes(c.id);
    }
    if (req.candidateMode === 'efreet-burning') {
      if (ctx.requiredCreatureIds.includes(c.id)) return true;
      const isEfreet = /efreet/i.test(c.family) || /efreet/i.test(c.name) || /efreet/i.test(c.race || '');
      const trait = index.traitById.get(c.traitId);
      const burning = !!trait && /burning/i.test(trait.text);
      return isEfreet || burning;
    }
    return true;
  };

  const pool = allWithStats.filter(inPool);
  for (const c of pool) ctx.poolIds.add(c.id);

  // Efreet golden pool also allows any creature whose trait text has Burning (even if family Efreet).
  const requiredInPool = ctx.requiredCreatureIds
    .map((id) => index.creatureById.get(id))
    .filter((c): c is Creature => !!c && !!c.baseStats && !ctx.bannedCreatureIds.has(c.id)
      && (hardRd == null || creatureUnlockRd(c) <= hardRd));
  const poolAll = [...pool];
  for (const c of requiredInPool) if (!poolAll.some((p) => p.id === c.id)) poolAll.push(c);

  const scored = poolAll.map((c) => ({ c, s: creatureHeuristic(c, index) }))
    .sort((a, b) => b.s - a.s || a.c.name.localeCompare(b.c.name));
  const limit = req.candidateMode === 'all' ? CANDIDATE_SHORTLIST_ALL : req.candidateMode === 'efreet-burning' ? CANDIDATE_SHORTLIST_POOL : Math.max(8, req.candidateMode === 'build' ? 16 : CANDIDATE_SHORTLIST_POOL);
  const short: Creature[] = [];
  // Required creatures first, then top scored.
  for (const id of ctx.requiredCreatureIds) {
    const c = index.creatureById.get(id);
    if (c && c.baseStats && !short.some((x) => x.id === c.id) && !ctx.bannedCreatureIds.has(c.id) && (hardRd == null || creatureUnlockRd(c) <= hardRd)) short.push(c);
  }
  // Keep every Efreet candidate in the Efreet test shortlist so fusion ordering can explore all seven.
  if (req.candidateMode === 'efreet-burning') {
    for (const { c } of scored) {
      if (/efreet/i.test(c.family) || /efreet/i.test(c.name)) {
        if (!short.some((x) => x.id === c.id) && short.length < limit + 7) short.push(c);
      }
    }
  }
  for (const { c } of scored) {
    if (short.length >= limit) break;
    if (!short.some((x) => x.id === c.id)) short.push(c);
  }
  ctx.shortlist = short;

  // Trait pool (used for Artifact Trait & Nether targets).
  const poolCreatureIds = new Set(poolAll.map((c) => c.id));
  const traitCandidates: Trait[] = [];
  for (const t of data.traits) {
    if (ctx.bannedTraitIds.has(t.id)) continue;
    if (req.candidateMode === 'efreet-burning') {
      const ownerInPool = poolAll.some((c) => c.traitId === t.id);
      const burning = /burning|efreet/i.test(t.text);
      if (!ownerInPool && !burning && normalizeKey(t.name) !== 'master of efreets') continue;
    }
    const m = analyzeTrait(t);
    const score = traitHeuristic(m);
    if (score <= 0 && !ctx.requiredTraitIds.includes(t.id)) continue;
    ctx.traitScore.set(t.id, score);
    traitCandidates.push(t);
  }
  for (const rid of ctx.requiredTraitIds) {
    const t = index.traitById.get(rid);
    if (t && !traitCandidates.some((x) => x.id === t.id) && !ctx.bannedTraitIds.has(t.id)) {
      ctx.traitScore.set(t.id, 1000);
      traitCandidates.push(t);
    }
  }
  ctx.traitPool = traitCandidates.sort((a, b) => (ctx.traitScore.get(b.id) ?? 0) - (ctx.traitScore.get(a.id) ?? 0) || a.name.localeCompare(b.name)).slice(0, TRAIT_POOL);
  void poolCreatureIds;

  return ctx;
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
    const spells = (ctx.topSpellsByClass.get(klass) ?? []).filter((sp) => analyzeSpell(sp).damage != null).slice(0, 3);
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
      nether.spellIds = [null, null, null];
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
      slot.nether.spellIds = [null, null, null];
    }
  }
  // If required traits could not be placed (e.g., no available slots), report once.
  for (const rt of required) {
    if (!traitAlreadyInParty(build, rt, ctx)) {
      const t = ctx.index.traitById.get(rt);
      ctx.notes.push(`Required trait could not be placed: ${t?.name ?? rt}`);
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
  if (ctx.req.moves.artifacts) fillArtifacts(build, ctx);
  if (ctx.req.moves.gems) fillGems(build, ctx);
  if (ctx.req.moves.traits) fillTraits(build, ctx);
  if (ctx.req.moves.relics) fillRelics(build, ctx);
  if (ctx.req.moves.perks) fillPerks(build, ctx);
  if (ctx.req.moves.cards) fillCardsGuilds(build, ctx);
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

function ttkValue(metrics: SimMetrics, horizon: number): number {
  if (metrics.ttkTurns == null) return 0;
  return Math.max(0, (horizon + 1 - metrics.ttkTurns) / Math.max(1, horizon));
}

function coverageOf(quick: QuickEvaluation): CoverageSummary { return quick.coverage; }

function summarizeRecordMetrics(quick: QuickEvaluation, cost: number | null): OptimizerCandidateResult['metrics'] {
  const worst = quick.worst.totalDamage;
  const expected = quick.expected.totalDamage;
  const consistency = expected > 0 ? Math.max(0, Math.min(100, Math.round((worst / expected) * 100))) : 0;
  return {
    expectedDamage: expected,
    bestDamage: quick.best.totalDamage,
    worstDamage: worst,
    ttkTurns: quick.expected.ttkTurns,
    survivabilityPct: quick.expected.teamHpRemainingPct,
    consistencyPct: consistency,
    coveragePct: quick.coverage.pct,
    speedScore: Math.round(speedScoreOf(quick.expected) * 10) / 10,
    acquisitionCost: cost,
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
  const record: EvalRecord = {
    build: deepClone(build), sig, score, coveragePct: quick.coverage.pct, quick, cost: cost ?? 0,
    summary: summarizeRecordMetrics(quick, cost),
  };
  ctx.cache.set(sig, record);
  // Keep the best-scoring variant per distinct core (specialization + roster + fusion mapping) for meaningful alternatives.
  const ck = coreKey(record.build);
  const existingIdx = ctx.archive.findIndex((r) => coreKey(r.build) === ck);
  if (existingIdx >= 0) {
    const old = ctx.archive[existingIdx];
    const better = record.score > old.score + 1e-9
      || (Math.abs(record.score - old.score) <= 1e-9 && record.quick.expected.totalDamage >= old.quick.expected.totalDamage);
    if (better) ctx.archive.splice(existingIdx, 1, record);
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

function setPartyCreatures(build: Build, primaries: (string | null)[]): void {
  normalizeParty(build);
  const prev = build.party;
  build.party = [];
  for (let i = 0; i < MAX_PARTY; i += 1) {
    const base = prev[i] ?? emptySlot(i);
    const id = primaries[i] ?? null;
    const same = base.creatureId === id;
    build.party.push({
      ...emptySlot(i),
      ...base,
      id: base.id || `slot_opt_${i}`,
      creatureId: id,
      fusionId: same ? base.fusionId : null,
      artifactTraitId: null,
      nether: { enabled: false, rarity: 0, traitIds: [null, null, null], spellIds: [null, null, null], extraGemSlots: 0, note: '' },
      notes: base.notes ?? '',
    });
  }
}

function initialPrimaries(build: Build, ctx: Ctx): string[] {
  const banned = ctx.bannedCreatureIds;
  const hardRd = ctx.req.acquisition.hardMaxRd;
  const allowedCreature = (id: string): boolean => {
    if (banned.has(id)) return false;
    const c = ctx.index.creatureById.get(id);
    if (!c || !c.baseStats) return false;
    return hardRd == null || creatureUnlockRd(c) <= hardRd;
  };
  if (ctx.req.candidateMode === 'build' || !ctx.req.moves.fusions) {
    const current = build.party.map((s) => s.creatureId).filter((id): id is string => !!id && allowedCreature(id));
    const chosen = current.slice(0, MAX_PARTY);
    // Fill missing slots if fusions move is enabled and we have fewer than six.
    if (ctx.req.moves.fusions) {
      for (const c of ctx.shortlist) {
        if (chosen.length >= MAX_PARTY) break;
        if (!chosen.includes(c.id)) chosen.push(c.id);
      }
      while (chosen.length < MAX_PARTY) chosen.push(chosen[chosen.length % Math.max(1, chosen.length)] ?? ctx.shortlist[0]?.id ?? '');
    }
    return chosen.filter(Boolean);
  }
  // New team from shortlist: required first, then heuristic ranking.
  const chosen: string[] = [];
  for (const id of ctx.requiredCreatureIds) {
    if (!allowedCreature(id)) continue;
    if (chosen.length < MAX_PARTY && !chosen.includes(id) && ctx.shortlist.some((c) => c.id === id)) chosen.push(id);
  }
  for (const c of ctx.shortlist) {
    if (chosen.length >= MAX_PARTY) break;
    if (!chosen.includes(c.id)) chosen.push(c.id);
  }
  // If shortlist has fewer than 6 creatures, allow duplicates from the pool.
  while (chosen.length < MAX_PARTY && ctx.shortlist.length > 0) {
    chosen.push(ctx.shortlist[chosen.length % ctx.shortlist.length].id);
  }
  return chosen.slice(0, MAX_PARTY);
}

/* -------------------------------------------------------------------------- */
/* Main optimizer                                                             */
/* -------------------------------------------------------------------------- */

export function runOptimization(req: OptimizerRequest, data: AppData, index: DataIndexes, onProgress?: (p: OptimizerProgress) => void): OptimizerResult {
  const start = Date.now();
  const ctx = buildContext(req, data, index, start, onProgress);
  const log = (phase: string, pct: number, detail?: string) => emit(ctx, phase, pct, detail);
  if (ctx.allCreatureCount < data.creatures.length) {
    ctx.notes.push(`${data.creatures.length - ctx.allCreatureCount} of ${data.creatures.length} creatures have no wiki base stats and cannot be simulated; ${ctx.allCreatureCount} were scored.`);
  }

  log('Scoring candidate pools', 3, `${ctx.shortlist.length} shortlist from ${ctx.poolIds.size} eligible creatures (all ${ctx.allCreatureCount} with stats scanned)`);

  // ---- Baseline from the original build ----
  const original = deepClone(req.build);
  normalizeParty(original);
  const baseline = scoreBaseline(ctx, original);

  // ---- Initial party ----
  let working = deepClone(original);
  const primaries = initialPrimaries(working, ctx);
  setPartyCreatures(working, primaries);
  prepareBuild(working, ctx);

  let current = evaluateBuildCtx(ctx, working);
  const teamPool = ctx.shortlist;

  // Ensure required creatures are present (best effort).
  const missingRequired = ctx.requiredCreatureIds.filter((id) => !ctx.bannedCreatureIds.has(id) && !working.party.some((s) => s.creatureId === id || s.fusionId === id));
  if (missingRequired.length && ctx.req.moves.fusions) {
    for (const rid of missingRequired) {
      const c = index.creatureById.get(rid);
      if (!c) continue;
      let replaced = false;
      for (let i = 0; i < working.party.length; i += 1) {
        if (!ctx.requiredCreatureIds.includes(working.party[i].creatureId ?? '')) {
          working.party[i] = { ...emptySlot(i), ...working.party[i], creatureId: rid, fusionId: null, artifactTraitId: null };
          replaced = true;
          break;
        }
      }
      if (!replaced) ctx.notes.push(`Required creature ${c.name} could not fit (party full)`);
    }
    prepareBuild(working, ctx);
    current = evaluateBuildCtx(ctx, working);
  }

  // ---- Primary creatures local search (beam-like swaps) ----
  log('Searching creature roster', 10, `shortlist ${teamPool.length}`);
  if (ctx.req.moves.fusions && teamPool.length > 0) {
    const tries = teamPool.slice(0, ctx.req.candidateMode === 'all' ? 26 : teamPool.length);
    for (let pass = 0; pass < (ctx.req.candidateMode === 'all' ? 2 : 2); pass += 1) {
      let improved = false;
      for (let i = 0; i < MAX_PARTY; i += 1) {
        if (!continueSearch(ctx)) break;
        const currentId = working.party[i].creatureId;
        if (currentId && ctx.requiredCreatureIds.includes(currentId)) continue; // locked required creature
        const used = new Set(working.party.map((s) => s.creatureId).filter(Boolean) as string[]);
        used.delete(currentId ?? '');
        let bestRec = current;
        let bestId = currentId;
        for (const c of tries) {
          if (used.has(c.id)) continue;
          if (ctx.bannedCreatureIds.has(c.id)) continue;
          const cand = deepClone(working);
          cand.party[i] = { ...emptySlot(i), ...cand.party[i], creatureId: c.id, fusionId: null, artifactTraitId: null };
          prepareBuild(cand, ctx);
          const rec = evaluateBuildCtx(ctx, cand);
          if (rec.score > bestRec.score + 1e-9) { bestRec = rec; bestId = c.id; }
        }
        if (bestId !== currentId && bestRec !== current) {
          working = deepClone(bestRec.build);
          current = bestRec;
          improved = true;
        }
      }
      if (!improved) break;
    }
  }

  // ---- Fusion partner search ----
  log('Searching fusions', 22);
  if (ctx.req.moves.fusions) {
    const partners = ctx.shortlist.slice(0, ctx.req.candidateMode === 'all' ? 18 : teamPool.length);
    for (let pass = 0; pass < 2; pass += 1) {
      let improved = false;
      for (let i = 0; i < MAX_PARTY; i += 1) {
        if (!continueSearch(ctx)) break;
        if (!working.party[i].creatureId) continue;
        const primaryId = working.party[i].creatureId;
        let bestRec = current;
        let bestPartner: string | null = working.party[i].fusionId ?? null;
        // Option: no fusion
        {
          const cand = deepClone(working);
          cand.party[i].fusionId = null;
          prepareBuild(cand, ctx);
          const rec = evaluateBuildCtx(ctx, cand);
          if (rec.score > bestRec.score + 1e-9) { bestRec = rec; bestPartner = null; }
        }
        for (const c of partners) {
          if (!continueSearch(ctx)) break;
          if (c.id === primaryId) continue;
          if (ctx.bannedCreatureIds.has(c.id)) continue;
          // Keep fusion partners unique across the party so optimization does not rely on owning many copies of one species.
          if (working.party.some((s, sj) => sj !== i && s.fusionId === c.id)) continue;
          const cand = deepClone(working);
          cand.party[i].fusionId = c.id;
          prepareBuild(cand, ctx);
          const rec = evaluateBuildCtx(ctx, cand);
          if (rec.score > bestRec.score + 1e-9) { bestRec = rec; bestPartner = c.id; }
        }
        if (bestPartner !== (working.party[i].fusionId ?? null) && bestRec !== current) {
          working = deepClone(bestRec.build);
          current = bestRec;
          improved = true;
        }
      }
      if (!improved) break;
    }
  }

  // ---- Party order search ----
  log('Searching party order', 36);
  if (ctx.req.moves.order) {
    for (let pass = 0; pass < 2; pass += 1) {
      let improved = false;
      for (let a = 0; a < MAX_PARTY; a += 1) {
        for (let b = a + 1; b < MAX_PARTY; b += 1) {
          if (!continueSearch(ctx)) break;
          if (!working.party[a].creatureId && !working.party[b].creatureId) continue;
          const cand = deepClone(working);
          const tmp = cand.party[a]; cand.party[a] = cand.party[b]; cand.party[b] = tmp;
          prepareBuild(cand, ctx);
          const rec = evaluateBuildCtx(ctx, cand);
          if (rec.score > current.score + 1e-9) {
            working = deepClone(rec.build);
            current = rec;
            improved = true;
          }
        }
      }
      if (!improved) break;
    }
  }

  // ---- Specialization selection ----
  log('Checking specializations', 46);
  if (ctx.req.specMode === 'choose') {
    let bestSpec: EvalRecord = current;
    for (const spec of data.specs) {
      if (!continueSearch(ctx)) break;
      const cand = deepClone(working);
      cand.specializationId = spec.id;
      cand.perkRanks = {};
      cand.anointments = [];
      // Only perks change here; keep all other optimized pieces intact.
      if (ctx.req.moves.perks) fillPerks(cand, ctx);
      const rec = evaluateBuildCtx(ctx, cand);
      if (rec.score > bestSpec.score + 1e-9) bestSpec = rec;
    }
    if (bestSpec !== current) {
      working = deepClone(bestSpec.build);
      current = bestSpec;
    }
  } else if (!working.specializationId) {
    // locked "any spec" build: keep no spec, but anointments auto-fill still works.
  }

  // ---- Trait placement local search (Artifact Trait Slot) ----
  log('Searching trait placement', 55);
  if (ctx.req.moves.traits && ctx.traitPool.length > 0) {
    const candidates = ctx.traitPool.slice(0, 14);
    for (let i = 0; i < MAX_PARTY; i += 1) {
      if (!continueSearch(ctx)) break;
      if (!working.party[i].creatureId) continue;
      if (working.party[i].artifact.tier < 15) continue;
      let bestRec = current;
      let bestTrait = working.party[i].artifactTraitId ?? null;
      for (const t of candidates) {
        if (ctx.bannedTraitIds.has(t.id)) continue;
        // Avoid swapping to a trait already active on another creature/artifact.
        const others = new Set<string>();
        working.party.forEach((s, si) => {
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
        const cand = deepClone(working);
        cand.party[i].artifactTraitId = t.id;
        const rec = evaluateBuildCtx(ctx, cand);
        if (rec.score > bestRec.score + 1e-9) { bestRec = rec; bestTrait = t.id; }
      }
      if (bestTrait !== (working.party[i].artifactTraitId ?? null) && bestRec !== current) {
        working = deepClone(bestRec.build);
        current = bestRec;
      }
    }
  }

  // ---- Spell Gem local search ----
  log('Searching Spell Gems', 64);
  if (ctx.req.moves.gems) {
    for (let i = 0; i < MAX_PARTY; i += 1) {
      if (!continueSearch(ctx)) break;
      if (!working.party[i].creatureId) continue;
      const klass = effectiveClass(working.party[i], index);
      const pool = (ctx.topSpellsByClass.get(klass) ?? []).filter((sp) => analyzeSpell(sp).damage != null).slice(0, 6);
      for (let gi = 0; gi < 3; gi += 1) {
        if (!continueSearch(ctx)) break;
        let bestRec = current;
        let bestSpell = working.party[i].gems[gi]?.spellId ?? null;
        for (const sp of pool) {
          const cand = deepClone(working);
          if (!cand.party[i].gems[gi]) cand.party[i].gems[gi] = { spellId: null, tier: 1, propertyIds: [null, null, null] };
          // A creature cannot equip duplicate copies of the same spell.
          const dup = cand.party[i].gems.some((g, gj) => gj !== gi && g.spellId === sp.id);
          if (dup) continue;
          cand.party[i].gems[gi].spellId = sp.id;
          const rec = evaluateBuildCtx(ctx, cand);
          if (rec.score > bestRec.score + 1e-9) { bestRec = rec; bestSpell = sp.id; }
        }
        if (bestSpell !== (working.party[i].gems[gi]?.spellId ?? null) && bestRec !== current) {
          working = deepClone(bestRec.build);
          current = bestRec;
        }
      }
    }
  }

  // ---- Artifact type local search ----
  log('Searching Artifacts', 73);
  if (ctx.req.moves.artifacts) {
    const types = ['helmet', 'sword', 'staff', 'shield', 'boots'];
    for (let i = 0; i < MAX_PARTY; i += 1) {
      if (!continueSearch(ctx)) break;
      if (!working.party[i].creatureId) continue;
      let bestRec = current;
      let bestType = working.party[i].artifact.typeId ?? null;
      for (const typeId of types) {
        if (typeId === working.party[i].artifact.typeId) continue;
        const cand = deepClone(working);
        cand.party[i].artifact.typeId = typeId;
        const rec = evaluateBuildCtx(ctx, cand);
        if (rec.score > bestRec.score + 1e-9) { bestRec = rec; bestType = typeId; }
      }
      if (bestType !== (working.party[i].artifact.typeId ?? null) && bestRec !== current) {
        working = deepClone(bestRec.build);
        current = bestRec;
      }
    }
  }

  // ---- Anointments local search ----
  log('Searching Anointments', 82);
  if (ctx.req.moves.perks && ctx.topPerks.length > 0) {
    const hardRd = ctx.req.acquisition.hardMaxRd;
    if (hardRd == null || hardRd >= 415) {
      const cap = Math.max(0, anointmentCap(working, data));
      const ownedPerks = new Set(Object.keys(working.perkRanks || {}));
      const candidates = ctx.topPerks.filter((p) => !ownedPerks.has(p.id));
      for (let pass = 0; pass < 2; pass += 1) {
        let improved = false;
        const slots = Math.min(cap, 5);
        for (let ai = 0; ai < slots; ai += 1) {
          if (!continueSearch(ctx)) break;
          let bestRec = current;
          let bestAnoint = working.anointments[ai] ?? null;
          const others = new Set(working.anointments.filter((_, idx) => idx !== ai));
          for (const p of candidates) {
            if (others.has(p.id)) continue;
            const cand = deepClone(working);
            const next = [...(cand.anointments || [])];
            while (next.length < slots) next.push(p.id);
            next[ai] = p.id;
            cand.anointments = next.slice(0, cap);
            const rec = evaluateBuildCtx(ctx, cand);
            if (rec.score > bestRec.score + 1e-9) { bestRec = rec; bestAnoint = p.id; }
          }
          if (bestAnoint !== (working.anointments[ai] ?? null) && bestRec !== current) {
            working = deepClone(bestRec.build);
            current = bestRec;
            improved = true;
          }
        }
        if (!improved) break;
      }
    }
  }

  log('Ranking results', 92);
  if (ctx.timedOut) ctx.notes.push(`Time budget (${Math.round(req.timeBudgetMs / 100) / 10}s) reached; returning the best results found so far.`);

  // Build final candidate list: only builds that satisfy required/banned constraints; baseline can win only if it does too.
  const baselineFitsConstraints = !violatesConstraints(original, ctx);
  const candidates = ctx.archive.filter((r) => !violatesConstraints(r.build, ctx));
  const topCandidate = candidates[0];
  let bestRecord: EvalRecord;
  if (candidates.length > 0) {
    bestRecord = baselineFitsConstraints && baseline.score > topCandidate.score + 1e-9 ? baseline : topCandidate;
  } else {
    // No archived build satisfies every constraint (for example a required trait could not be placed).
    // Still return the best-scoring attempt and keep the explanation in notes; never silently keep a banned creature if avoidable.
    bestRecord = baselineFitsConstraints ? baseline : (ctx.archive[0] ?? baseline);
  }
  const records = candidates.length > 0 ? [...candidates] : [...ctx.archive];
  if (!records.some((r) => r.sig === bestRecord.sig)) records.unshift(bestRecord);

  const chosenSpec = bestRecord.build.specializationId ? index.specById.get(bestRecord.build.specializationId) ?? null : null;

  const toCandidate = (rec: EvalRecord, rank: number, includeDetail = false): OptimizerCandidateResult => {
    const candidate: OptimizerCandidateResult = {
      rank,
      score: rec.score,
      label: candidateLabel(rec, ctx),
      summary: candidateSummary(rec, ctx, original),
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
  return names.slice(0, 3).join(' / ') + (names.length > 3 ? ` +${names.length - 3}` : '');
}

function baselineLabel(build: Build, ctx: Ctx): string {
  const spec = build.specializationId ? ctx.index.specById.get(build.specializationId)?.name : null;
  return `${build.name || 'Current build'}${spec ? ` (${spec})` : ''}`;
}

function candidateSummary(rec: EvalRecord, ctx: Ctx, original: Build): string {
  const m = rec.summary;
  const ttk = m.ttkTurns != null ? `kills in ${m.ttkTurns} turn${m.ttkTurns === 1 ? '' : 's'}` : 'does not kill in horizon';
  const delta = original.id === rec.build.id ? '' : '';
  void delta;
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
  const fusionSig = (b: Build) => JSON.stringify(b.party.map((s) => [s.creatureId, s.fusionId]));
  const origFusions = new Map<string, string | null>(original.party.filter((s) => s.creatureId).map((s) => [s.creatureId!, s.fusionId ?? null]));
  const resFusions = new Map<string, string | null>(result.party.filter((s) => s.creatureId).map((s) => [s.creatureId!, s.fusionId ?? null]));
  let fusionChanged = false;
  for (const [cid, fid] of resFusions) if ((origFusions.get(cid) ?? null) !== (fid ?? null)) fusionChanged = true;
  for (const [cid, fid] of origFusions) if (!resFusions.has(cid) && fid) fusionChanged = true;
  void fusionSig;
  if (fusionChanged) {
    out.push('Fusions: ' + result.party.filter((s) => s.creatureId && s.fusionId).map((s) => `${nameOf(s.creatureId)} + ${nameOf(s.fusionId)}`).join(', '));
  }
  if ((original.specializationId ?? null) !== (result.specializationId ?? null)) {
    out.push(`Specialization: ${result.specializationId ? ctx.index.specById.get(result.specializationId)?.name ?? result.specializationId : 'none'}`);
  }
  const gemsStr = (b: Build) => b.party.map((s) => (s.gems || []).map((g) => `${g.spellId ?? ''}:${g.tier}`).join(',')).join(' | ');
  if (gemsStr(original) !== gemsStr(result)) {
    const names = result.party.flatMap((s) => (s.gems || []).map((g) => (g.spellId ? ctx.index.spellById.get(g.spellId)?.name : null)).filter(Boolean)) as string[];
    out.push(`Spell Gems: ${[...new Set(names)].slice(0, 8).join(', ') || 'updated'}`);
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

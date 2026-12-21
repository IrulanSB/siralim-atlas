import type { AppData, DataIndexes } from '../types';
import { CLASS_PRIMARY_STAT, SIM_CONSTANTS, SPELL_TIERS, STAT_KEYS, type SpellTier } from './assumptions';
import { deriveParty, scaleBaseStats, type ArtifactTriggerRuntime, type DerivedParty, type FighterRuntime, type GemRuntime } from './derive';
import {
  MODELED_STATUSES, summarizeIgnoredText, type BasePassiveModel, type PerkModel, type SimStatus, type SpellModel, type TraitModel,
} from './effects';
import type {
  CombatantSummary, ContributionRow, PerTurnMetrics, RngMode, SimMetrics, SimOptions, StatBlock,
} from './types';
import type { Build } from '../types';

interface StatusState {
  status: SimStatus;
  potency: number;
  turns: number; // Infinity for permanent
  sourceName: string;
  sourceSlot: number | null;
  sourceSide: 'ally' | 'enemy' | null;
  sourceClass: string;
  burningDealtPct: number;
  permanent?: boolean;
}

interface FighterState {
  side: 'ally' | 'enemy';
  ref: FighterRuntime | null;
  name: string;
  family: string;
  klass: string;
  slot: number | null;
  stats: StatBlock;
  baseStats: StatBlock;
  maxHp: number;
  hp: number;
  barrier: number;
  dealing: 'ally' | 'enemy';
  statuses: Partial<Record<SimStatus, StatusState>>;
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
}

interface LogEntry { turn: number; actor: string; target?: string; action: string; amount?: number; note?: string; side: 'ally' | 'enemy' | 'system' }

interface BreakdownAcc { source: string; kind: ContributionRow['kind']; amount: number }

interface RunOutput extends SimMetrics {
  _debug?: string;
}

function cloneStats(s: StatBlock): StatBlock { return { ...s }; }

function classMod(attackerClass: string, defenderClass: string): number {
  if (!attackerClass || !defenderClass) return 1;
  if (SIM_CONSTANTS.classStrong[attackerClass] === defenderClass) return 2;
  if (SIM_CONSTANTS.classWeak[attackerClass] === defenderClass) return 0.5;
  return 1;
}

function round(n: number): number { return Math.round(n); }

function fmtNum(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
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
  const avg = derived.avgBase;
  const neutralAvg = scaleBaseStats(avg, options.level, 'Chaos', false);
  const makeBase = (name: string, klass: string, stats: StatBlock, maxHp: number, isDummy: boolean): FighterState => ({
    side: 'enemy', ref: null, name, family: '', klass, slot: null, stats, baseStats: stats, maxHp, hp: maxHp,
    barrier: 0, dealing: 'enemy', statuses: {}, defending: false, provoking: false, gemCharges: [], traitModels: [],
    gemModels: [], artifactTrigger: null, artifactTypeName: null, relicLabel: null,
    dealtPct: { attack: 0, spell: 0, indirect: 0 }, takenLessList: [], statusTakenLess: {}, extraAttacks: 0,
    barrierPct: 0, spellPotencyPct: 0, attackAppliesStatuses: [], classStrength: {},
    indirectTakenLess: 0, alwaysStrong: false, attackIntBlend: 0, spellClassPct: {}, offClassSpellPct: 0, canaChance: 0,
    alive: true, isDummy,
  });

  if (options.scenario === 'dummy') {
    const hp = options.dummy.hp != null && options.dummy.hp > 0 ? Math.round(options.dummy.hp) : Math.max(1, Math.round(neutralAvg.health * 10));
    const def = options.dummy.defense != null && options.dummy.defense >= 0 ? Math.round(options.dummy.defense) : Math.round(neutralAvg.defense);
    const stats: StatBlock = { health: hp, attack: 0, intelligence: 0, defense: def, speed: 0 };
    return [makeBase('Training Dummy', 'Neutral', stats, hp, true)];
  }

  if (options.scenario === 'boss') {
    const hp = Math.round(neutralAvg.health * 25);
    const stats: StatBlock = {
      health: hp,
      attack: Math.round(neutralAvg.attack * 1.25),
      intelligence: Math.round(neutralAvg.intelligence * 1.25),
      defense: Math.round(neutralAvg.defense * 1.15),
      speed: Math.round(neutralAvg.speed * 0.9),
    };
    return [makeBase('Benchmark Boss', 'Death', stats, hp, false)];
  }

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
    return makeBase(`Realm Enemy ${idx + 1} (${klass})`, klass, stats, hp, false);
  });
}

function makeAllyState(ref: FighterRuntime, index: number): FighterState {
  return {
    side: 'ally', ref, name: ref.name, family: ref.family, klass: ref.klass, slot: ref.slot ?? index,
    stats: cloneStats(ref.stats), baseStats: cloneStats(ref.baseStats), maxHp: ref.maxHp, hp: ref.maxHp, barrier: 0,
    dealing: 'ally', statuses: {}, defending: false, provoking: false,
    gemCharges: ref.gemModels.map(() => 99),
    traitModels: ref.traitModels, gemModels: ref.gemModels, artifactTrigger: ref.artifactTrigger,
    artifactTypeName: ref.artifactType?.name ?? null, relicLabel: ref.relicLabel,
    dealtPct: { ...ref.dealtPct }, takenLessList: [...ref.takenLessList], statusTakenLess: { ...ref.statusTakenLess },
    extraAttacks: ref.extraAttacks, barrierPct: ref.barrierPct, spellPotencyPct: ref.spellPotencyPct,
    attackAppliesStatuses: [...ref.attackAppliesStatuses], classStrength: { ...ref.classStrength },
    indirectTakenLess: ref.indirectTakenLess, alwaysStrong: ref.alwaysStrong, attackIntBlend: ref.attackIntBlend,
    spellClassPct: { ...ref.spellClassPct }, offClassSpellPct: ref.offClassSpellPct, canaChance: ref.canaChance,
    alive: true, isDummy: false,
  };
}

class Battle {
  private derived: DerivedParty;
  private data: AppData;
  private index: DataIndexes;
  private options: SimOptions;
  private rngMode: RngMode;
  private allies: FighterState[];
  private enemies: FighterState[];
  private turn = 0;
  private breakdown = new Map<string, BreakdownAcc>();
  private damagePerTurn: number[] = [];
  private damageTakenPerTurn: number[] = [];
  private perTurn: PerTurnMetrics[] = [];
  private log: LogEntry[] = [];
  private damageTakenTotal = 0;
  private healingTotal = 0;
  private deaths = 0;
  private hotStreakMult = 1;
  private targetHp: number;
  private firstActor: string | null = null;
  private allyOrder: string[] = [];
  private flameDeaths = 0;
  private rand: () => number;
  private enemyAlwaysBurningRefresh = false;

  constructor(derived: DerivedParty, data: AppData, index: DataIndexes, rngMode: RngMode, seedKey: string) {
    this.derived = derived;
    this.data = data;
    this.index = index;
    this.options = derived.options;
    this.rngMode = rngMode;
    this.allies = derived.allies.map((f, i) => makeAllyState(f, i));
    this.enemies = createEnemyStates(derived, data, this.options);
    this.targetHp = this.enemies.reduce((sum, e) => sum + e.maxHp, 0);
    this.rand = makeRng(hashSeed(seedKey));
  }

  private propChance(p: number): number {
    if (p <= 0) return 0;
    if (p >= 1) return 1;
    if (this.rngMode === 'worst') return 0;
    if (this.rngMode === 'best') return 1;
    return p;
  }

  private addLog(turn: number, actor: string, action: string, opts: { target?: string; amount?: number; note?: string; side?: 'ally' | 'enemy' | 'system' } = {}): void {
    if (this.log.length >= 400) return;
    this.log.push({ turn, actor, action, target: opts.target, amount: opts.amount != null ? Math.round(opts.amount) : undefined, note: opts.note, side: opts.side ?? 'ally' });
  }

  private alive(list: FighterState[]): FighterState[] { return list.filter((x) => x.alive); }
  private aliveAllies(): FighterState[] { return this.alive(this.allies); }
  private aliveEnemies(): FighterState[] { return this.alive(this.enemies); }

  private allFighterStates(): FighterState[] { return [...this.allies, ...this.enemies]; }

  private enemyTarget(): FighterState | null {
    return this.aliveEnemies()[0] ?? null;
  }

  private allyTarget(): FighterState | null {
    const alive = this.aliveAllies();
    const taunt = alive.find((a) => a.provoking);
    if (taunt) return taunt;
    return alive[0] ?? null;
  }

  private traitModelsOn(side: 'ally' | 'enemy'): TraitModel[] {
    if (side !== 'ally') return [];
    return this.aliveAllies().flatMap((a) => a.traitModels);
  }

  private perkModelsAlive(): PerkModel[] {
    // Perks stay active as long as at least one ally lives.
    if (this.aliveAllies().length === 0) return [];
    return this.derived.perkModels.map((p) => p.model);
  }

  private anyTrait(pred: (m: TraitModel) => boolean): boolean {
    return this.traitModelsOn('ally').some(pred);
  }

  private anyPerk(pred: (m: PerkModel) => boolean): boolean {
    return this.perkModelsAlive().some(pred);
  }

  private maxTraitFlag(fn: (m: TraitModel) => number | undefined): number {
    let max = 0;
    for (const m of this.traitModelsOn('ally')) {
      const v = fn(m);
      if (v && v > max) max = v;
    }
    return max;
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

  private attackDamage(attacker: FighterState, target: FighterState, opts: { ignoreDefense?: boolean; extraPct?: number; noClass?: boolean; rawOnly?: boolean } = {}): number {
    if (!target.alive) return 0;
    const def = target.stats.defense * (target.defending ? 1 + SIM_CONSTANTS.defendDefenseBonus : 1);
    const atkStat = attacker.attackIntBlend > 0
      ? attacker.stats.attack * (1 - attacker.attackIntBlend) + attacker.stats.intelligence * attacker.attackIntBlend
      : attacker.stats.attack;
    let base = Math.max(atkStat - def, 0) + SIM_CONSTANTS.attackBasePct * atkStat;
    if (opts.rawOnly) base = atkStat;
    let mods = (1 + attacker.dealtPct.attack + (opts.extraPct ?? 0)) * (opts.noClass ? 1 : this.classFactor(attacker, target));
    mods *= this.outgoingStatusMult(attacker);
    mods *= this.targetTakenMult(target, 'attack', attacker);
    return Math.max(0, Math.round(base * mods));
  }

  private outgoingStatusMult(attacker: FighterState): number {
    let m = 1;
    const weak = attacker.statuses.weak;
    if (weak && weak.turns > 0) m *= 1 - SIM_CONSTANTS.weakPct;
    const berserk = attacker.statuses.berserk;
    if (berserk && berserk.turns > 0) m *= 1 + SIM_CONSTANTS.berserkPct;
    return m;
  }

  private targetTakenMult(target: FighterState, kind: 'attack' | 'spell' | 'indirect', attacker: FighterState | null, opts: { ignoreDefending?: boolean; burning?: boolean } = {}): number {
    let m = 1;
    for (const v of target.takenLessList) m *= 1 - Math.min(0.9, Math.max(0, v));
    const vuln = target.statuses.vulnerable;
    if (vuln && vuln.turns > 0) m *= 1 + SIM_CONSTANTS.vulnerablePct;
    if (target.defending && !opts.ignoreDefending) m *= SIM_CONSTANTS.defendDamageTakenFactor;
    // Artifact class strength defensive half: "takes less damage from X creatures".
    if (attacker && target.side === 'ally') {
      const cs = target.classStrength[attacker.klass];
      if (cs) m *= 1 - Math.min(0.9, cs);
    }
    const st = kind === 'attack' ? 'attack' : kind === 'spell' ? 'spell' : 'indirect';
    void st;
    if (opts.burning) {
      const less = target.statusTakenLess.burning ?? 0;
      if (less) m *= 1 - less;
      const more = this.maxTraitFlag((x) => x.enemyBurningTakenMorePct ?? 0);
      if (more > 0 && target.side === 'enemy') m *= 1 + more;
    }
    if (kind === 'indirect' && target.indirectTakenLess > 0) {
      m *= 1 - Math.min(0.95, target.indirectTakenLess);
    }
    return m;
  }

  private spellPotency(attacker: FighterState, spellClass: string, tier: SpellTier, opts: { extraPotencyPct?: number; gemDamagePct?: number; burningSpell?: boolean } = {}): number {
    // "% Intelligence Used" table, plus caster spell potency modifiers.
    const immolation = opts.burningSpell ? this.maxPerkFlag((m) => m.immolationPct) : 0;
    const offClass = spellClass && attacker.klass && spellClass !== attacker.klass ? attacker.offClassSpellPct : 0;
    const classBonus = spellClass ? (attacker.spellClassPct[spellClass] ?? 0) : 0;
    const factor = 1 + attacker.spellPotencyPct + (opts.extraPotencyPct ?? 0) + (opts.gemDamagePct ?? 0) + immolation + offClass + classBonus;
    return attacker.stats.intelligence * tier.potency * factor;
  }

  private spellDamage(
    attacker: FighterState,
    target: FighterState,
    spellClass: string,
    tier: SpellTier,
    opts: { extraPotencyPct?: number; extraDamagePct?: number; ignoreDefenseExtra?: number; aoe?: boolean; burningSpell?: boolean; gemDamagePct?: number; burningSpellDamagePct?: number } = {},
  ): number {
    const potency = this.spellPotency(attacker, spellClass, tier, { extraPotencyPct: opts.extraPotencyPct, gemDamagePct: opts.gemDamagePct, burningSpell: opts.burningSpell });
    const ignore = Math.min(0.9, tier.ignoreDefense + (opts.ignoreDefenseExtra ?? 0));
    const def = target.stats.defense * (1 - ignore) * (target.defending ? 1 + SIM_CONSTANTS.defendDefenseBonus : 1);
    const base = Math.max(potency - def, 0);
    let mods = 1 + attacker.dealtPct.spell + (opts.extraDamagePct ?? 0) + (opts.burningSpellDamagePct ?? 0);
    mods *= this.classFactor(attacker, target, spellClass || attacker.klass);
    mods *= this.outgoingStatusMult(attacker);
    mods *= this.targetTakenMult(target, 'spell', attacker);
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
    // Burning taken-more (e.g. Firedevil's Will) applies to enemies hit by Burning.
    const vuln = target.statuses.vulnerable && target.statuses.vulnerable.turns > 0 ? 1 + SIM_CONSTANTS.vulnerablePct : 1;
    void vuln;
    void pct;
    return Math.max(0, Math.round(afterDef));
  }

  private recordDamage(source: string, kind: ContributionRow['kind'], amount: number, targetSide: 'enemy' | 'ally'): void {
    if (amount <= 0) return;
    if (targetSide === 'enemy') {
      this.damagePerTurn[this.turn - 1] = (this.damagePerTurn[this.turn - 1] ?? 0) + amount;
      const cur = this.breakdown.get(source) ?? { source, kind, amount: 0 };
      cur.amount += amount;
      this.breakdown.set(source, cur);
    } else {
      this.damageTakenTotal += amount;
      this.damageTakenPerTurn[this.turn - 1] = (this.damageTakenPerTurn[this.turn - 1] ?? 0) + amount;
    }
  }

  private applyDamage(target: FighterState, amount: number, sourceName: string, kind: ContributionRow['kind'], opts: { attacker?: FighterState | null; action?: string; silent?: boolean } = {}): number {
    if (!target.alive || amount <= 0) return 0;
    let dmg = Math.round(amount);
    if (target.barrier > 0) {
      const absorbed = Math.min(target.barrier, dmg);
      target.barrier -= absorbed;
      dmg -= absorbed;
      if (dmg <= 0) {
        this.addLog(this.turn, sourceName, `${opts.action ?? 'damage'} => ${target.name}`, { target: target.name, amount, note: `absorbed by Barrier (${Math.round(target.barrier)} left)`, side: target.side === 'ally' ? 'enemy' : 'ally' });
        return 0;
      }
    }
    target.hp = Math.max(0, target.hp - dmg);
    this.recordDamage(sourceName, kind, dmg, target.side);
    if (!opts.silent) {
      this.addLog(this.turn, opts.attacker?.name ?? sourceName, `${opts.action ?? 'deals'} ${fmtNum(dmg)} to ${target.name}`, { target: target.name, amount: dmg, note: sourceName !== (opts.attacker?.name ?? '') && sourceName ? sourceName : undefined, side: target.side === 'ally' ? 'enemy' : 'ally' });
    }
    if (target.hp <= 0) {
      if (target.isDummy) {
        // The training dummy absorbs the whole horizon of damage so DPS-style totals are comparable; TTK is recorded separately.
        target.hp = 0;
        if (!target.defeated) {
          target.defeated = true;
          this.addLog(this.turn, target.name, 'is defeated (damage continues on the training dummy)', { side: 'ally' });
        }
      } else {
        this.kill(target);
      }
    }
    return dmg;
  }

  private kill(target: FighterState): void {
    if (!target.alive) return;
    target.alive = false;
    target.statuses = {};
    if (target.side === 'ally') {
      this.deaths += 1;
      this.addLog(this.turn, target.name, 'is defeated', { note: 'ally', side: 'enemy' });
    } else {
      this.addLog(this.turn, target.name, 'is defeated', { side: 'ally' });
    }
  }

  private statsForHighestInt(): number {
    return Math.max(1, ...this.aliveAllies().map((a) => a.stats.intelligence));
  }

  private burningPotencyOnApply(inflictor: FighterState, target: FighterState, opts: { potencyScale?: number; sourceName?: string } = {}): number {
    const base = SIM_CONSTANTS.dotPotencyPct * inflictor.stats.intelligence;
    let mult = 1 + (inflictor.dealtPct.indirect > 0 ? 0 : 0);
    // Book of the Arsonist-like modifiers are applied at tick time; Master of Efreets applies on infliction.
    const perEfreet = this.maxTraitFlag((m) => m.burningPotencyPerEfreet);
    if (perEfreet > 0) {
      const count = this.aliveAllies().filter((a) => a.family.toLowerCase() === 'efreet').length;
      mult *= 1 + perEfreet * count;
    }
    void target;
    return base * mult * (opts.potencyScale ?? 1);
  }

  private burningIsPermanent(targetSide: 'ally' | 'enemy'): boolean {
    const infinite = this.anyTrait((m) => !!m.infiniteInferno);
    if (!infinite) return false;
    if (targetSide === 'enemy') return true;
    return this.anyTrait((m) => !!m.inFlames);
  }

  private applyStatus(target: FighterState, status: SimStatus, opts: {
    potency: number; turns?: number; sourceName: string; inflictor: FighterState | null; chance?: number; permanent?: boolean;
  }): void {
    if (!target.alive) return;
    const chance = opts.chance ?? 1;
    if (chance <= 0) return;
    const statusModeled = MODELED_STATUSES.has(status);
    // No point recording unmodeled utility statuses for the sim; the engine only tracks modeled ones.
    if (!statusModeled) return;

    if (status === 'burning' && target.side === 'ally' && this.anyTrait((m) => !!m.burningImmuneAllies)) return;

    const potency = opts.potency * (this.rngMode === 'expected' && chance < 1 ? chance : 1);
    const turns = opts.turns ?? SIM_CONSTANTS.defaultStatusTurns;
    const inflictor = opts.inflictor;
    const existing = target.statuses[status];

    if (status === 'burning') {
      const permanent = opts.permanent || this.burningIsPermanent(target.side);
      const sourceDealt = inflictor ? this.maxTraitOnFighter(inflictor, (m) => m.burningDealtPct) : 0;
      const next: StatusState = {
        status, potency, turns: permanent ? Infinity : turns, sourceName: opts.sourceName,
        sourceSlot: inflictor?.slot ?? null, sourceSide: inflictor?.side ?? null, sourceClass: inflictor?.klass ?? 'Sorcery',
        burningDealtPct: sourceDealt, permanent,
      };
      if (existing) {
        existing.potency = Math.max(existing.potency, next.potency);
        existing.turns = permanent ? Infinity : Math.max(existing.turns, turns);
        existing.permanent = existing.permanent || permanent;
        existing.sourceName = next.sourceName;
        existing.burningDealtPct = Math.max(existing.burningDealtPct, next.burningDealtPct);
        existing.sourceSlot = next.sourceSlot;
        existing.sourceSide = next.sourceSide;
        existing.sourceClass = next.sourceClass;
      } else {
        target.statuses.burning = next;
      }
      return;
    }

    if (status === 'poisoned' || status === 'bleeding') {
      const next: StatusState = {
        status, potency: opts.potency, turns: opts.permanent ? Infinity : turns, sourceName: opts.sourceName,
        sourceSlot: inflictor?.slot ?? null, sourceSide: inflictor?.side ?? null, sourceClass: inflictor?.klass ?? 'Sorcery',
        burningDealtPct: 0,
      };
      if (existing) {
        existing.potency = Math.max(existing.potency, next.potency);
        existing.turns = Math.max(existing.turns, turns);
        existing.sourceName = next.sourceName;
      } else target.statuses[status] = next;
      return;
    }

    // Weak / Vulnerable / Berserk / control statuses: refresh longest duration.
    if (existing) {
      existing.turns = Math.max(existing.turns, turns);
      existing.potency = Math.max(existing.potency, potency);
    } else {
      target.statuses[status] = {
        status, potency, turns: opts.permanent ? Infinity : turns, sourceName: opts.sourceName,
        sourceSlot: inflictor?.slot ?? null, sourceSide: inflictor?.side ?? null, sourceClass: inflictor?.klass ?? '',
        burningDealtPct: 0,
      };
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

  private applyBurningFrom(inflictor: FighterState, target: FighterState, sourceName: string, opts: { potencyScale?: number; chance?: number } = {}): void {
    if (!target.alive) return;
    const potency = this.burningPotencyOnApply(inflictor, target, { potencyScale: opts.potencyScale });
    this.applyStatus(target, 'burning', { potency, sourceName, inflictor, chance: opts.chance });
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
    const inflictor = this.findFighter(st.sourceSide, st.sourceSlot);
    const indirectPct = inflictor ? inflictor.dealtPct.indirect : 0;
    const sourceClass = inflictor?.klass ?? st.sourceClass;
    let mods = 1 + indirectPct + st.burningDealtPct;
    mods *= classMod(sourceClass, target.klass);
    if (inflictor?.alwaysStrong) mods *= 2;
    mods *= this.targetTakenMult(target, 'indirect', inflictor, { burning: true });
    let amount = st.potency * mods - SIM_CONSTANTS.indirectDefensePct * target.stats.defense;
    return Math.max(0, Math.round(amount));
  }

  private poisonedTickRaw(target: FighterState, st: StatusState): number {
    const inflictor = this.findFighter(st.sourceSide, st.sourceSlot);
    const indirectPct = inflictor ? inflictor.dealtPct.indirect : 0;
    const sourceClass = inflictor?.klass ?? st.sourceClass;
    let mods = 1 + indirectPct;
    mods *= classMod(sourceClass, target.klass);
    mods *= this.targetTakenMult(target, 'indirect', inflictor);
    return Math.max(0, Math.round(st.potency * mods - SIM_CONSTANTS.indirectDefensePct * target.stats.defense));
  }

  private bleedingTickRaw(target: FighterState): number {
    const potency = SIM_CONSTANTS.dotPotencyPct * target.hp;
    let mods = 1;
    mods *= this.targetTakenMult(target, 'indirect', null);
    return Math.max(0, Math.round(potency * mods - SIM_CONSTANTS.indirectDefensePct * target.stats.defense));
  }

  private findFighter(side: 'ally' | 'enemy' | null, slot: number | null): FighterState | null {
    if (side === 'ally') return this.allies.find((a) => a.slot === slot) ?? null;
    if (side === 'enemy' && slot == null) return this.enemies[0] ?? null;
    return null;
  }

  /* ---------------------------------------------------------------------- */
  /* Burning tick effects                                                    */
  /* ---------------------------------------------------------------------- */

  private triggerAfterBurningDamage(target: FighterState, tickDamage: number, sourceLabel: string): void {
    if (tickDamage <= 0) return;
    const enemiesAlive = this.aliveEnemies();
    const alliesAlive = this.aliveAllies();

    // Living Flame (Frostfire Efreet): max 30% of the damage to all other enemies (non-stacking).
    const livingPct = this.maxTraitFlag((m) => m.livingFlamePct);
    if (livingPct > 0 && enemiesAlive.length > 0) {
      const others = enemiesAlive.filter((e) => e !== target);
      for (const other of others) {
        const dmg = Math.max(0, Math.round(tickDamage * livingPct));
        if (dmg > 0) this.applyDamage(other, dmg, 'Trait: Living Flame', 'trait', { action: 'Living Flame splash' });
      }
    }

    // Ceaseless Flame: chance to take the damage again (expected = geometric sum; best capped at 3, worst 0).
    const ceaseless = this.maxTraitFlag((m) => m.burningSecondTickChance ?? 0);
    if (ceaseless > 0) {
      const factor = this.rngMode === 'best' ? 3 : this.rngMode === 'worst' ? 0 : ceaseless / Math.max(0.01, 1 - ceaseless);
      // Expected-mode chance factor already includes probability; best/worst use hard bounds.
      const reps = this.rngMode === 'expected' ? factor : this.rngMode === 'best' ? 3 : 0;
      if (reps > 0 && target.alive) {
        const extra = Math.round(tickDamage * reps);
        this.applyDamage(target, extra, 'Trait: Ceaseless Flame', 'burning', { action: 'Ceaseless Flame repeat' });
      }
    }

    // Hot Streak (when an ally is damaged/healed by Burning) boosts all Burning potency.
    if (target.side === 'ally') {
      const hot = this.maxPerkFlag((m) => m.hotStreakPct ?? 0);
      if (hot > 0) {
        const prev = this.hotStreakMult;
        this.hotStreakMult = Math.min(1.5, prev * (1 + hot));
        const ratio = this.hotStreakMult / prev;
        if (ratio > 1) {
          for (const f of this.allFighterStates()) {
            for (const st of Object.values(f.statuses)) {
              if (st && st.status === 'burning') st.potency *= ratio;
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
    void alliesAlive;
    void this.index;
  }

  private tickStatuses(f: FighterState): void {
    // Burning
    const burn = f.statuses.burning;
    if (burn) {
      const healMode = f.side === 'ally' && (this.anyTrait((m) => !!m.inFlamesHeal) || this.anyPerk((m) => !!m.alliesHealedByBurning));
      const raw = this.burningTickRaw(f, burn);
      if (healMode) {
        const healed = Math.min(raw, f.maxHp - f.hp);
        f.hp += healed;
        this.healingTotal += healed;
        this.addLog(this.turn, f.name, `Burning heals ${fmtNum(healed)}`, { side: 'ally', note: 'In Flames / Living Flame' });
        this.triggerAfterBurningDamage(f, raw, 'Burning');
      } else if (raw > 0) {
        this.applyDamage(f, raw, 'Burning', 'burning', { action: 'takes Burning damage', silent: false });
        this.triggerAfterBurningDamage(f, raw, 'Burning');
      }
      if (!burn.permanent) {
        burn.turns -= 1;
        if (burn.turns <= 0) {
          delete f.statuses.burning;
          if (f.alive && f.side === 'enemy') {
            const snuff = this.maxTraitFlag((m) => m.snuffTurns ?? 0);
            if (snuff > 0) {
              const dmg = Math.round(raw * snuff);
              if (dmg > 0) this.applyDamage(f, Math.max(0, dmg), 'Trait: Snuff', 'trait', { action: 'Snuff burst' });
            }
          }
        }
      }
    }
    // Poisoned
    const pois = f.statuses.poisoned;
    if (pois) {
      const raw = this.poisonedTickRaw(f, pois);
      if (raw > 0) this.applyDamage(f, raw, 'Poisoned', 'poisoned', { action: 'takes Poisoned damage' });
      if (!Number.isFinite(pois.turns)) { /* permanent */ } else {
        pois.turns -= 1;
        if (pois.turns <= 0) delete f.statuses.poisoned;
      }
    }
    // Bleeding
    const bleed = f.statuses.bleeding;
    if (bleed) {
      const raw = this.bleedingTickRaw(f);
      if (raw > 0) this.applyDamage(f, raw, 'Bleeding', 'bleeding', { action: 'takes Bleeding damage' });
      if (Number.isFinite(bleed.turns)) {
        bleed.turns -= 1;
        if (bleed.turns <= 0) delete f.statuses.bleeding;
      }
    }
    // Other lasting statuses decrement by turn.
    for (const key of Object.keys(f.statuses) as SimStatus[]) {
      if (key === 'burning' || key === 'poisoned' || key === 'bleeding') continue;
      const st = f.statuses[key];
      if (!st) continue;
      if (Number.isFinite(st.turns)) {
        st.turns -= 1;
        if (st.turns <= 0) delete f.statuses[key];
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

  private castSpell(caster: FighterState, model: SpellModel, opts: { chance?: number; gem?: GemRuntime | null; automatic?: boolean } = {}): void {
    const chance = opts.chance ?? 1;
    if (chance <= 0) return;
    if (caster.statuses.silenced && caster.statuses.silenced.turns > 0) return;
    const enemies = this.aliveEnemies();
    if (enemies.length === 0) return;

    const gem = opts.gem ?? null;
    const gemDamagePct = gem ? gem.tier * 0.01 * (gem.props.filter((p) => p.damagePctPerTier).length) : 0;
    const gemPen = gem ? gem.tier * 0.01 * (gem.props.filter((p) => p.defensePenPerTier).length) : 0;
    const hasExtraTarget = gem ? gem.props.some((p) => p.extraTarget) : false;
    const burningSpell = !!model.pyromancerBurningSpell;
    const sourceLabel = opts.automatic ? `Artifact: ${model.name}` : `Spell: ${model.name}`;

    // Extra damage from Book of the Arsonist for spells that apply Burning.
    let burningSpellDamagePct = 0;
    if (model.applies.includes('burning')) burningSpellDamagePct = this.maxTraitOnFighter(caster, (m) => m.spellBurningDealtPct);

    const expectedChance = this.rngMode === 'expected' ? chance : this.rngMode === 'best' ? 1 : 0;

    const hitTarget = (target: FighterState, tierOverride?: SpellTier, opts2: { aoe?: boolean; mult?: number; label?: string } = {}) => {
      if (!model.damage) return 0;
      const tier = tierOverride ?? model.damage.tier;
      const baseDmg = this.spellDamage(caster, target, model.klass, tier, {
        extraPotencyPct: 0,
        extraDamagePct: 0,
        ignoreDefenseExtra: gemPen,
        aoe: opts2.aoe,
        burningSpell,
        gemDamagePct,
        burningSpellDamagePct,
      });
      const dmg = Math.round(baseDmg * expectedChance * (opts2.mult ?? 1));
      const dealt = this.applyDamage(target, dmg, `${sourceLabel}`, 'spell', {
        attacker: caster, action: opts2.aoe ? 'casts at all enemies' : `casts ${model.name} at`,
      });
      return dealt;
    };

    const applyModelStatuses = (target: FighterState, isPrimary: boolean) => {
      for (const status of model.applies) {
        if (!MODELED_STATUSES.has(status)) continue;
        if (status === 'burning') {
          this.applyBurningFrom(caster, target, sourceLabel, { chance: expectedChance || (this.rngMode === 'expected' ? 0 : 0) });
        } else if (status === 'poisoned') {
          this.applyStatus(target, 'poisoned', { potency: SIM_CONSTANTS.dotPotencyPct * caster.stats.attack, sourceName: sourceLabel, inflictor: caster, chance: expectedChance });
        } else if (status === 'bleeding') {
          this.applyStatus(target, 'bleeding', { potency: 0, sourceName: sourceLabel, inflictor: caster, chance: expectedChance });
        } else {
          this.applyStatus(target, status, { potency: 1, sourceName: sourceLabel, inflictor: caster, chance: expectedChance });
        }
      }
      if (!isPrimary) void isPrimary;
    };

    // Raze: damage equal to 2 turns of Burning to each enemy.
    if (model.razeTurns) {
      for (const e of enemies) {
        const st = e.statuses.burning;
        if (!st) continue;
        const tick = this.burningTickRaw(e, st);
        const dmg = Math.round(tick * model.razeTurns * expectedChance);
        if (dmg > 0) this.applyDamage(e, dmg, sourceLabel, 'spell', { attacker: caster, action: 'Raze' });
      }
    }

    if (model.damage) {
      const targets = enemies;
      if (model.damage.targets === 'all') {
        for (const e of targets) {
          const dealt = hitTarget(e, undefined, { aoe: true });
          if (dealt >= 0) applyModelStatuses(e, false);
        }
      } else if (model.damage.targets === 'chain') {
        // Chain Lightning: primary hit, then bounce to each other enemy at -15% per bounce.
        const primary = targets[0];
        const tier = model.damage.tier;
        hitTarget(primary, tier);
        applyModelStatuses(primary, true);
        let mult = 1;
        for (let i = 1; i < targets.length; i += 1) {
          mult *= 0.85;
          if (this.rngMode === 'worst') break;
          hitTarget(targets[i], tier, { mult });
        }
      } else {
        const primary = targets[0];
        let tier = model.damage.tier;
        if (model.conditional === 'massive-if-burning' || model.conditional === 'small-or-massive') {
          if (primary.statuses.burning) tier = SPELL_TIERS.find((t) => t.key === 'massive')!;
        }
        const beforeHp = primary.hp;
        hitTarget(primary, tier);
        if (primary.alive || beforeHp > 0) applyModelStatuses(primary, true);
        if (hasExtraTarget && targets.length > 1) {
          const extra = targets[1];
          const tier2 = model.conditional && extra.statuses.burning ? SPELL_TIERS.find((t) => t.key === 'massive')! : tier;
          hitTarget(extra, tier2, { label: 'extra target' });
          applyModelStatuses(extra, false);
        }
        if (model.conflagrationPct) {
          const st = primary.statuses.burning;
          if (st) {
            const remaining = this.burningTickRaw(primary, st) * (Number.isFinite(st.turns) ? st.turns : this.options.horizon);
            const share = Math.round(remaining * model.conflagrationPct * expectedChance);
            for (const e of enemies) {
              if (e === primary) continue;
              if (share > 0) this.applyDamage(e, share, sourceLabel, 'spell', { attacker: caster, action: 'Conflagration' });
            }
          }
        }
      }
    } else if (model.applies.length) {
      // Pure status spells: target single or all enemies.
      const allTarget = /^enemies|all enemies/i.test(model.text);
      const targets = allTarget ? enemies : enemies.slice(0, 1);
      for (const e of targets) applyModelStatuses(e, true);
    }

    // Burning utility spells: extend / boost Burning (and Poisoned for Devastation).
    if (model.extendBurning != null || model.boostBurningPotency != null) {
      for (const e of enemies) {
        const st = e.statuses.burning;
        if (st) {
          if (model.extendBurning != null && Number.isFinite(st.turns)) st.turns += model.extendBurning;
          if (model.boostBurningPotency != null) st.potency *= 1 + model.boostBurningPotency;
        }
      }
      if (model.extendOthers) {
        for (const e of enemies) {
          const st = e.statuses[model.extendOthers.status];
          if (st) {
            if (Number.isFinite(st.turns)) st.turns += model.extendOthers.turns;
            st.potency *= 1 + model.extendOthers.potency;
          }
        }
      }
      this.addLog(this.turn, caster.name, `casts ${model.name}`, { side: caster.side, note: 'extends / empowers Burning' });
    }

    // Pyromancer Burning-spell charges are handled by the caller; after manual casts trigger Inoculant and staff proc below.
    if (!opts.automatic) {
      // Inoculant-like: after this creature casts, boost enemies' Burning potency.
      const castBoost = this.maxTraitOnFighter(caster, (m) => m.burningPotencyOnCastPct);
      if (castBoost > 0) {
        for (const e of enemies) {
          const st = e.statuses.burning;
          if (st) st.potency *= 1 + castBoost;
        }
      }
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Actions                                                                 */
  /* ---------------------------------------------------------------------- */

  private triggerAttackAftermath(attacker: FighterState, target: FighterState): void {
    if (target.side === 'enemy') {
      const alreadyBurning = !!target.statuses.burning;
      for (const trait of attacker.traitModels) {
        if (trait.ashesToAshes) {
          const potencyBase = () => this.burningPotencyOnApply(attacker, target);
          if (alreadyBurning) {
            for (const e of this.aliveEnemies()) {
              this.applyStatus(e, 'burning', { potency: potencyBase(), sourceName: 'Trait: Ashes to Ashes', inflictor: attacker });
            }
            this.addLog(this.turn, attacker.name, 'Ashes to Ashes spreads Burning to all enemies', { side: 'ally' });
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
          if (st) st.potency *= 1 + trait.burningPotencyOnAttackPct;
          const ps = target.statuses.poisoned;
          if (ps) ps.potency *= 1 + trait.burningPotencyOnAttackPct;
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

  private doAttack(attacker: FighterState, target: FighterState): void {
    const attacks = Math.min(7, 1 + attacker.extraAttacks);
    for (let a = 0; a < attacks; a += 1) {
      if (!target.alive) {
        const next = attacker.side === 'ally' ? this.enemyTarget() : this.allyTarget();
        if (!next) break;
        target = next;
      }
      const dmg = this.attackDamage(attacker, target);
      const dealt = this.applyDamage(target, dmg, 'Attack', 'attack', { attacker, action: attacks > 1 ? `attacks (${a + 1}/${attacks})` : 'attacks' });
      // On-attack triggers require actual health damage (wiki On-Attack Triggers); our applyDamage returns dealt after barrier.
      if (dealt > 0 && attacker.side === 'ally') {
        this.triggerAttackAftermath(attacker, target);
        // Sword artifact: 25% chance to cast after attacking.
        const sword = this.artifactTriggerFor(attacker, 'Attack');
        if (sword) {
          const p = this.propChance(sword.proc);
          if (p > 0) this.castSpell(attacker, sword.model, { chance: p, automatic: true });
        }
      }
      if (attacker.side === 'enemy') {
        // No enemy traits in the benchmark.
      }
    }
  }

  private doCast(attacker: FighterState, gem: GemRuntime): void {
    const model = gem.model;
    if (!model.modeled) return;
    // Charge cost (Kindle the Flame prevents Burning-spell charge use).
    const free = model.pyromancerBurningSpell && this.maxPerkFlag((m) => m.kindleTheFlame ? 1 : 0) > 0;
    if (!free && attacker.gemCharges[gem.gemIndex] != null) {
      if (attacker.gemCharges[gem.gemIndex] <= 0) return;
      attacker.gemCharges[gem.gemIndex] -= 1;
    }
    this.addLog(this.turn, attacker.name, `casts ${model.name}`, { side: 'ally', note: `gem tier ${gem.tier}` });
    this.castSpell(attacker, model, { chance: 1, gem, automatic: false });
    // Staff: after bearer casts, chance to cast the artifact spell.
    const staff = this.artifactTriggerFor(attacker, 'Cast');
    if (staff) {
      const p = this.propChance(staff.proc);
      if (p > 0) this.castSpell(attacker, staff.model, { chance: p, automatic: true });
    }
  }

  private doDefendOrProvoke(attacker: FighterState, kind: 'defend' | 'provoke'): void {
    if (kind === 'defend') {
      attacker.defending = true;
      this.addLog(this.turn, attacker.name, 'defends', { side: 'ally' });
    } else {
      attacker.provoking = true;
      this.addLog(this.turn, attacker.name, 'provokes', { side: 'ally' });
    }
    // Stoke: after this creature Defends or Provokes, each enemy's Burning potency +65%.
    if (attacker.traitModels.some((m) => m.stoke)) {
      let boosted = 0;
      for (const e of this.aliveEnemies()) {
        const st = e.statuses.burning;
        if (st) { st.potency *= 1.65; boosted += 1; }
      }
      if (boosted > 0) this.addLog(this.turn, attacker.name, 'Stoke empowers enemy Burning', { side: 'ally', note: '+65% potency' });
    }
    const trig = this.artifactTriggerFor(attacker, kind === 'defend' ? 'Defend' : 'Provoke');
    if (trig) {
      const p = this.propChance(trig.proc);
      if (p > 0) this.castSpell(attacker, trig.model, { chance: p, automatic: true });
    }
  }

  private startOfTurn(f: FighterState): void {
    // Reset defensive stances at the start of the creature's own turn.
    f.defending = false;
    f.provoking = false;

    // Periodic enemy status attempts from traits (start of this creature's turn).
    if (f.side === 'ally') {
      for (const trait of f.traitModels) {
        for (const p of trait.periodicEnemyStatuses) {
          const chance = this.propChance(p.chance);
          if (chance <= 0) continue;
          for (const e of this.aliveEnemies()) {
            if (p.status === 'burning') this.applyBurningFrom(f, e, `Trait: ${trait.name}`, { chance });
            else if (p.status === 'poisoned') this.applyStatus(e, 'poisoned', { potency: SIM_CONSTANTS.dotPotencyPct * f.stats.attack, sourceName: `Trait: ${trait.name}`, inflictor: f, chance });
            else this.applyStatus(e, p.status, { potency: 1, sourceName: `Trait: ${trait.name}`, inflictor: f, chance });
          }
        }
      }
    }

    this.tickStatuses(f);
    if (!f.alive) return;

    // Boots artifact: 15% chance at start of bearer's turn.
    if (f.side === 'ally') {
      const boots = this.artifactTriggerFor(f, 'Start of turn');
      if (boots) {
        const p = this.propChance(boots.proc);
        if (p > 0) this.castSpell(f, boots.model, { chance: p, automatic: true });
      }
    }
  }

  private chooseAllyAction(f: FighterState): { kind: 'attack' | 'cast' | 'defend' | 'provoke'; gem?: GemRuntime } {
    const enemies = this.aliveEnemies();
    if (enemies.length === 0) return { kind: 'attack' };
    const target = enemies[0];
    const canAttack = !(f.statuses.scorned && f.statuses.scorned.turns > 0);
    const canCast = !(f.statuses.silenced && f.statuses.silenced.turns > 0);

    const estimateBurnValue = (tgt: FighterState, assumeApplied: boolean): number => {
      // Value of a fresh/refreshed Burning: ~3 turns of ticks plus Smolder / Living Flame expected extras.
      let potency = this.burningPotencyOnApply(f, tgt);
      let tick = this.burningTickRaw(tgt, {
        status: 'burning', potency, turns: 3, sourceName: '', sourceSlot: f.slot, sourceSide: f.side,
        sourceClass: f.klass, burningDealtPct: this.maxTraitOnFighter(f, (m) => m.burningDealtPct),
      });
      if (this.burningIsPermanent('enemy')) tick *= Math.max(1, this.options.horizon - this.turn + 1);
      else tick *= 3;
      const living = this.maxTraitFlag((m) => m.livingFlamePct ?? 0);
      const livingTargets = Math.max(0, enemies.length - 1);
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
          if (alreadyBurning) for (const e of this.aliveEnemies()) attackValue += estimateBurnValue(e, true);
          else attackValue += estimateBurnValue(target, true);
        } else {
          const sts = new Set<SimStatus>([...(tr.pyre ? ['burning' as SimStatus] : []), ...tr.attackAppliesStatuses]);
          for (const s of sts) {
            if (s === 'burning') attackValue += estimateBurnValue(target, true);
            else if (s === 'poisoned') attackValue += this.poisonedTickRaw(target, { status: 'poisoned', potency: SIM_CONSTANTS.dotPotencyPct * f.stats.attack, turns: 3, sourceName: '', sourceSlot: f.slot, sourceSide: f.side, sourceClass: f.klass, burningDealtPct: 0 }) * 3;
          }
        }
        if (tr.smolder && alreadyBurning) attackValue += this.burningTickRaw(target, target.statuses.burning!) * 4;
      }
      const sword = this.artifactTriggerFor(f, 'Attack');
      if (sword) {
        // Action choice is always evaluated with expected probabilities so best/worst bounds use the same policy.
        const p = sword.proc;
        if (p > 0) attackValue += this.estimateSpellValue(f, { gemIndex: -1, spell: sword.spell, model: sword.model, tier: 15, props: [], propNames: [] }, p);
      }
    }

    let castBest: { gem: GemRuntime; value: number } | null = null;
    if (canCast) {
      for (const gem of f.gemModels) {
        if (!gem.model.modeled) continue;
        if ((f.gemCharges[gem.gemIndex] ?? 0) <= 0) continue;
        const value = this.estimateSpellValue(f, gem, 1);
        if (!castBest || value > castBest.value) castBest = { gem, value };
      }
    }

    let stanceValue = 0;
    let stanceKind: 'defend' | 'provoke' = 'defend';
    const stoke = f.traitModels.some((m) => m.stoke);
    if (stoke) {
      let v = 0;
      for (const e of this.aliveEnemies()) {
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
        const v = this.estimateSpellValue(f, { gemIndex: -1, spell: shieldTr.spell, model: shieldTr.model, tier: 15, props: [], propNames: [] }, p);
        if (stanceValue === 0 || v > stanceValue) { stanceValue = v; stanceKind = 'defend'; }
      }
    }
    const helmetTr = this.artifactTriggerFor(f, 'Provoke');
    if (helmetTr) {
      const p = helmetTr.proc;
      if (p > 0) {
        const v = this.estimateSpellValue(f, { gemIndex: -1, spell: helmetTr.spell, model: helmetTr.model, tier: 15, props: [], propNames: [] }, p);
        if (v > stanceValue) { stanceValue = v; stanceKind = 'provoke'; }
      }
    }

    // Choose highest estimated immediate value; ties go to attack, then cast, then stance.
    if (castBest && castBest.value > attackValue * 1.02 && castBest.value >= stanceValue) {
      return { kind: 'cast', gem: castBest.gem };
    }
    if (stanceValue > attackValue * 1.02) return { kind: stanceKind };
    return { kind: 'attack' };
  }

  private estimateSpellValue(caster: FighterState, gem: GemRuntime, chance: number): number {
    const model = gem.model;
    if (!model.modeled) return 0;
    const enemies = this.aliveEnemies();
    if (enemies.length === 0) return 0;
    const gemDamagePct = gem.tier * 0.01 * gem.props.filter((p) => p.damagePctPerTier).length;
    const gemPen = gem.tier * 0.01 * gem.props.filter((p) => p.defensePenPerTier).length;
    let value = 0;
    const burningSpell = !!model.pyromancerBurningSpell;
    const bsd = model.applies.includes('burning') ? this.maxTraitOnFighter(caster, (m) => m.spellBurningDealtPct) : 0;

    const estBurn = (tgt: FighterState): number => {
      const potency = this.burningPotencyOnApply(caster, tgt);
      const tick = this.burningTickRaw(tgt, {
        status: 'burning', potency, turns: 3, sourceName: '', sourceSlot: caster.slot, sourceSide: caster.side,
        sourceClass: caster.klass, burningDealtPct: this.maxTraitOnFighter(caster, (m) => m.burningDealtPct),
      });
      const ticks = this.burningIsPermanent('enemy') ? Math.max(1, this.options.horizon - this.turn + 1) : 3;
      const living = this.maxTraitFlag((m) => m.livingFlamePct ?? 0);
      return tick * ticks + tick * living * Math.max(0, enemies.length - 1);
    };

    if (model.razeTurns) {
      for (const e of enemies) {
        const st = e.statuses.burning;
        if (st) value += this.burningTickRaw(e, st) * model.razeTurns;
      }
      return value * chance;
    }
    if (model.extendBurning != null || model.boostBurningPotency != null) {
      for (const e of enemies) {
        const st = e.statuses.burning;
        if (!st) continue;
        const ticks = Number.isFinite(st.turns) ? st.turns : Math.max(1, this.options.horizon - this.turn + 1);
        const extraTurns = model.extendBurning ?? 0;
        value += this.burningTickRaw(e, st) * extraTurns + st.potency * (model.boostBurningPotency ?? 0) * 0.6;
        void ticks;
      }
      return value * chance;
    }
    if (model.damage) {
      const fire = (tgt: FighterState, tier: SpellTier, aoe: boolean, mult = 1) => {
        const dmg = this.spellDamage(caster, tgt, model.klass, tier, {
          ignoreDefenseExtra: gemPen, aoe, burningSpell, gemDamagePct, burningSpellDamagePct: bsd,
        });
        return dmg * mult;
      };
      if (model.damage.targets === 'all') {
        for (const e of enemies) {
          const tier = model.conditional && e.statuses.burning ? SPELL_TIERS.find((t) => t.key === 'massive')! : model.damage.tier;
          value += fire(e, tier, true);
          if (model.applies.includes('burning') && !e.statuses.burning) value += estBurn(e);
          else if (model.applies.includes('burning')) value += estBurn(e) * 0.5;
        }
      } else if (model.damage.targets === 'chain') {
        const t = model.damage.tier;
        let mult = 1;
        for (let i = 0; i < enemies.length; i += 1) {
          value += fire(enemies[i], t, false, mult);
          mult *= 0.85;
        }
        if (model.applies.includes('burning')) value += estBurn(enemies[0]);
      } else {
        const primary = enemies[0];
        const tier = model.conditional && primary.statuses.burning ? SPELL_TIERS.find((t) => t.key === 'massive')! : model.damage.tier;
        value += fire(primary, tier, false);
        if (gem.props.some((p) => p.extraTarget) && enemies[1]) value += fire(enemies[1], tier, false);
        if (model.applies.includes('burning')) value += estBurn(primary);
        if (model.conflagrationPct) {
          const st = primary.statuses.burning;
          if (st) {
            const remaining = this.burningTickRaw(primary, st) * (Number.isFinite(st.turns) ? st.turns : this.options.horizon);
            value += remaining * model.conflagrationPct * Math.max(0, enemies.length - 1);
          }
        }
      }
      if (!model.damage && model.applies.includes('burning')) for (const e of enemies) value += estBurn(e);
    } else if (model.applies.length) {
      const allTarget = /^enemies|all enemies/i.test(model.text);
      const targets = allTarget ? enemies : enemies.slice(0, 1);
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
    const intel = this.statsForHighestInt();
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

  run(): RunOutput {
    // Battle setup: barriers, start statuses, Firestarter refresh.
    this.enemyAlwaysBurningRefresh = this.anyPerk((m) => !!m.enemyAlwaysBurning);
    for (const a of this.allies) {
      if (a.barrierPct > 0) {
        const highest = Math.max(a.stats.health, a.stats.attack, a.stats.intelligence, a.stats.defense, a.stats.speed);
        a.barrier = Math.max(0, Math.round(a.barrierPct * highest));
      }
      // Start-of-battle statuses on allies (e.g. In Flames / Pyromancer Living Flame).
      const allySts = new Set<SimStatus>();
      for (const t of a.traitModels) for (const s of t.startAlliesStatuses) allySts.add(s);
      for (const pm of this.perkModelsAlive()) for (const s of pm.startAlliesStatuses) allySts.add(s);
      for (const s of allySts) {
        if (s === 'burning') {
          this.applyStatus(a, 'burning', {
            potency: SIM_CONSTANTS.dotPotencyPct * this.statsForHighestInt(), sourceName: 'Start of battle', inflictor: null,
          });
        } else {
          this.applyStatus(a, s, { potency: 1, sourceName: 'Start of battle', inflictor: null });
        }
      }
    }
    // Start-of-battle enemy statuses from perks/traits (e.g. Firestarter).
    const enemySts = new Set<SimStatus>();
    for (const pm of this.perkModelsAlive()) for (const s of pm.startEnemyStatuses) enemySts.add(s);
    for (const a of this.aliveAllies()) for (const t of a.traitModels) for (const s of t.startEnemyStatuses) enemySts.add(s);
    for (const e of this.aliveEnemies()) {
      for (const s of enemySts) {
        if (s === 'burning') {
          this.applyStatus(e, 'burning', {
            potency: SIM_CONSTANTS.dotPotencyPct * this.statsForHighestInt(), sourceName: 'Start of battle', inflictor: null, permanent: true,
          });
        } else {
          this.applyStatus(e, s, { potency: 1, sourceName: 'Start of battle', inflictor: null });
        }
      }
    }
    this.refreshAlwaysBurning();

    // Cana-like start-of-battle automatic Spell Gem casts (expected value at the configured chance).
    for (const a of this.aliveAllies()) {
      if (a.canaChance <= 0) continue;
      const firstDamaging = a.gemModels.filter((g) => g.model.damage != null).slice(0, 3);
      for (const gem of firstDamaging) {
        const chance = this.propChance(a.canaChance);
        if (chance > 0) this.castSpell(a, gem.model, { chance, gem, automatic: true });
      }
    }

    const horizon = Math.max(1, Math.min(20, this.options.horizon));
    const firstRoundOrder = [...this.aliveAllies(), ...this.aliveEnemies()]
      .sort((a, b) => b.stats.speed - a.stats.speed || (a.side === b.side ? (a.slot ?? 0) - (b.slot ?? 0) : a.side === 'ally' ? -1 : 1));
    this.allyOrder = firstRoundOrder.filter((f) => f.side === 'ally').map((f) => f.name);
    this.firstActor = firstRoundOrder[0]?.name ?? null;

    let ttk: number | null = null;

    for (let t = 1; t <= horizon; t += 1) {
      this.turn = t;
      this.damagePerTurn[t - 1] = 0;
      this.damageTakenPerTurn[t - 1] = 0;

      if (this.aliveEnemies().length === 0) break;
      this.refreshAlwaysBurning();

      const order = [...this.aliveAllies(), ...this.aliveEnemies()]
        .sort((a, b) => b.stats.speed - a.stats.speed || (a.side === b.side ? (a.slot ?? 0) - (b.slot ?? 0) : a.side === 'ally' ? -1 : 1));

      for (const f of order) {
        if (!f.alive) continue;
        if (this.aliveEnemies().length === 0) break;
        if (this.aliveAllies().length === 0) break;

        this.startOfTurn(f);
        if (!f.alive) continue;

        // Frozen creatures lose their action (no thaw model: lasts its duration).
        if (f.statuses.frozen && f.statuses.frozen.turns > 0) {
          this.addLog(this.turn, f.name, 'is Frozen and skips the turn', { side: f.side === 'ally' ? 'ally' : 'enemy' });
          continue;
        }

        if (f.side === 'ally') {
          const action = this.chooseAllyAction(f);
          if (action.kind === 'attack') {
            const target = this.enemyTarget();
            if (target) this.doAttack(f, target);
          } else if (action.kind === 'cast' && action.gem) {
            this.doCast(f, action.gem);
          } else if (action.kind === 'defend' || action.kind === 'provoke') {
            this.doDefendOrProvoke(f, action.kind);
          }
        } else {
          if (f.isDummy) continue;
          const target = this.allyTarget();
          if (!target) continue;
          const base = this.attackDamage(f, target);
          const healthDmg = this.applyDamage(target, base, 'Enemy attack', 'attack', { attacker: f, action: 'attacks' });
          void healthDmg;
        }
        if (this.aliveEnemies().length === 0) break;
      }

      // Pad / record per-turn summaries.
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

      if (ttk == null && this.enemies.length > 0 && this.enemies.every((e) => !e.alive || e.hp <= 0)) ttk = t;
      if (this.aliveEnemies().length === 0) {
        if (ttk == null) ttk = t;
        break;
      }
      if (this.aliveAllies().length === 0) break;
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

    const combatants: CombatantSummary[] = [
      ...this.allies.map((a) => ({
        side: 'ally' as const, name: a.name, klass: a.klass, slot: a.slot, base: a.baseStats, final: a.stats,
        maxHp: a.maxHp, hpRemaining: Math.max(0, a.hp), spellGems: a.gemModels.map((g) => g.spell.name),
        artifact: a.artifactTypeName, traits: a.traitModels.map((t) => t.name),
      })),
      ...this.enemies.map((e) => ({
        side: 'enemy' as const, name: e.name, klass: e.klass, slot: null, base: e.baseStats, final: e.stats,
        maxHp: e.maxHp, hpRemaining: Math.max(0, e.hp), spellGems: [], artifact: null, traits: [],
      })),
    ];

    const logLines = this.log.slice(0, 220).map((l) => {
      const target = l.target ? ` ${l.target}` : '';
      const amount = l.amount != null ? ` (${fmtNum(l.amount)})` : '';
      const note = l.note ? ` — ${l.note}` : '';
      return `T${l.turn} ${l.actor}${target}: ${l.action}${amount}${note}`;
    });

    return {
      rng: this.rngMode,
      totalDamage,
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
      breakdown,
      log: logLines,
      combatants,
    };
  }
}

function enemyTargetAlive(b: Battle): boolean {
  // Helper kept outside the class's private surface for inline reachability checks.
  return (b as unknown as { aliveEnemies(): FighterState[] }).aliveEnemies().length > 0;
}

export function simulate(derived: DerivedParty, data: AppData, index: DataIndexes, rngMode: RngMode = 'expected', seedKey = 'atlas'): { metrics: SimMetrics; derived: DerivedParty } {
  const battle = new Battle(derived, data, index, rngMode, `${seedKey}|${rngMode}`);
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
  return { expected, best, worst, coverage: derived.coverage, assumptions: [], derived };
}

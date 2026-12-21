import type { AppData, ArtifactMod, ArtifactType, Build, CardSet, Creature, DataIndexes, GemProp, PartySlot, Perk, Relic, Spell, Trait } from '../types';
import { specPerks } from '../build';
import { CLASS_PRIMARY_STAT, SIM_CONSTANTS } from './assumptions';
import {
  analyzeArtifactMod, analyzeGemProp, analyzeGenericText, analyzePerk, analyzeRelic, analyzeSpell, analyzeTrait,
  MODELED_STATUSES, summarizeIgnoredText,
  type ArtifactModModel, type BasePassiveModel, type DealtMods, type GemPropModel, type PerkModel, type RelicModel,
  type SimStatus, type SpellModel, type TraitModel,
} from './effects';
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
}

export interface ArtifactTriggerRuntime {
  source: string;
  trigger: string; // Attack | Cast | Defend | Provoke | Start of turn
  proc: number; // 0..1
  spell: Spell;
  model: SpellModel;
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
}

export interface PartyPassive {
  source: string;
  ownerSlot: number | null;
  model: BasePassiveModel;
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
}

export function summarizeCoverage(entries: CoverageEntry[]): CoverageSummary {
  const modeled = entries.filter((e) => e.modeled).length;
  const total = entries.length;
  const ignoredSet = new Set<string>();
  for (const e of entries) if (!e.modeled) ignoredSet.add(e.name);
  return {
    total,
    modeled,
    pct: total ? Math.round((modeled / total) * 100) : 100,
    entries,
    ignored: [...ignoredSet],
  };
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

export function scaleBaseStats(base: StatBlock, level: number, klass: string, optimalPersonality: boolean): StatBlock {
  const primary = CLASS_PRIMARY_STAT[klass] ?? 'attack';
  let penalty: StatKey | null = null;
  if (optimalPersonality) {
    const order: StatKey[] = ['health', 'attack', 'intelligence', 'defense', 'speed'];
    let lowest: StatKey = order.find((k) => k !== primary) ?? 'defense';
    for (const k of order) {
      if (k === primary) continue;
      if (base[k] < base[lowest]) lowest = k;
    }
    penalty = lowest;
  }
  const multFor = (k: StatKey): number => {
    if (!optimalPersonality) return SIM_CONSTANTS.personalityNeutral;
    if (k === primary) return SIM_CONSTANTS.personalityBoost;
    if (k === penalty) return SIM_CONSTANTS.personalityPenalty;
    return SIM_CONSTANTS.personalityNeutral;
  };
  return {
    health: level * base.health * multFor('health'),
    attack: level * base.attack * multFor('attack'),
    intelligence: level * base.intelligence * multFor('intelligence'),
    defense: level * base.defense * multFor('defense'),
    speed: level * base.speed * multFor('speed'),
  };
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
  baseStatPct: Partial<Record<StatKey, number>>;
  ownPassives: BasePassiveModel[];
  ownDealt: DealtMods;
  ownTakenLess: number[];
  ownStatusLess: Partial<Record<SimStatus, number>>;
  ownClassStrength: Record<string, number>;
  ownExtraAttacks: number;
  ownBarrierPct: number;
  ownSpellPotencyPct: number;
  ownAttackApplies: SimStatus[];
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
  traitNames: string[];
  gemModels: GemRuntime[];
  spellGemNames: string[];
  fusionId: string | null;
}

const enemyDerivationCache = new WeakMap<object, Map<string, EnemyDerivation>>();

function enemyScenarioKey(resolved: ResolvedScenario): string {
  return JSON.stringify({
    kind: resolved.kind,
    id: resolved.id,
    enemyLevel: resolved.enemyLevel,
    waves: resolved.waves,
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
  return { waves: [], templates: [], coverage: summarizeCoverage([]), warnings: [] };
}

function deriveEnemyForces(resolved: ResolvedScenario, index: DataIndexes): EnemyDerivation {
  const entries: CoverageEntry[] = [];
  const warnings: string[] = [];
  const cov = (kind: CoverageEntry['kind'], name: string, modeled: boolean, rules: string[], ignored?: string, slotLabel?: string) => {
    entries.push({ kind, name, modeled, rules, ignored, slotLabel });
  };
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
          'Proxy/god stats are approximations and are not verified wiki creature stats.',
        ], 'Proxy enemy stats are approximations, not data-backed wiki stats.', slotLabel);
        warnings.push(`${slotLabel} (${name}): proxy enemy stats are approximations, not verified wiki data.`);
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

      const traitModels: TraitModel[] = [];
      const traitIds: string[] = [];
      const traitNames: string[] = [];
      const seenTraits = new Set<string>();
      const addTraitById = (traitId: string | null | undefined, sourceLabel: string, note?: string) => {
        if (!traitId || seenTraits.has(traitId)) return;
        const trait = index.traitById.get(traitId);
        if (!trait) {
          seenTraits.add(traitId);
          cov('trait', `${name}: ${sourceLabel} trait ${traitId} not found`, false, [],
            `Unknown trait id ${traitId}; ignored for this enemy.`, slotLabel);
          warnings.push(`${slotLabel} (${name}): unknown trait id ${traitId}; ignored.`);
          return;
        }
        seenTraits.add(traitId);
        const model = analyzeTrait(trait);
        traitModels.push(model);
        traitIds.push(trait.id);
        traitNames.push(trait.name);
        const rules = note ? [...model.rules, note] : model.rules;
        cov('trait', `${name}: ${trait.name}`, model.modeled, rules, model.ignored, slotLabel);
      };

      addTraitById(primary?.traitId, 'Innate');
      if (partner) addTraitById(partner.traitId, 'Fused');
      for (const tid of spec.traitIds ?? []) addTraitById(tid, 'Extra');

      // Spell Gems: only explicit enemy spec gems; class mismatch is allowed (class modifier uses spell class).
      const gemModels: GemRuntime[] = [];
      const spellGemNames: string[] = [];
      const rawGems = Array.isArray(spec.gems) ? spec.gems : [];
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
        for (const pid of (gem.propertyIds ?? []).filter(Boolean) as string[]) {
          const prop: GemProp | undefined = index.gemPropById.get(pid);
          if (!prop) {
            cov('gem-prop', `${name}: Gem ${gi + 1} unknown property ${pid}`, false, [],
              `Unknown gem property id ${pid}; ignored.`, slotLabel);
            warnings.push(`${slotLabel} (${name}): unknown gem property id ${pid}; ignored.`);
            continue;
          }
          const pm = analyzeGemProp(prop);
          props.push(pm);
          propNames.push(prop.name);
          cov('gem-prop', `${name}: Gem ${gi + 1} property: ${prop.name}`, pm.modeled, pm.rules, pm.ignored, slotLabel);
        }
        const sm = analyzeSpell(spell);
        const rules = [...sm.rules];
        if (tierClamped) rules.push(`Tier clamped to ${tier} (valid range 1..15)`);
        if (spell.klass && klass && spell.klass !== klass) {
          rules.push(`Off-class enemy gem allowed; damage uses the spell's ${spell.klass} class`);
        }
        const gemIndex = gemModels.length;
        gemModels.push({ gemIndex, spell, model: sm, tier, props, propNames });
        spellGemNames.push(spell.name);
        cov('spell', `${name}: Gem ${gi + 1}: ${spell.name} (tier ${tier})`, sm.modeled, rules, sm.ignored, slotLabel);
      }

      working.push({
        spec, name, family, klass, rawBase, isBoss, isProxy, level, statScale, enemyIndex: sIdx,
        traitIds, traitModels, traitNames, gemModels, spellGemNames, fusionId,
      });
    }

    if (working.length === 0) continue;
    const waveIndex = wavesOut.length;
    const effectiveWaveLabel = `Wave ${waveNumber}`;

    // Enemy-side team-wide passives are scoped to the wave that owns them.
    // Non-stacking team-wide traits apply at most once per wave, even if multiple enemies carry the trait.
    const teamPassives: BasePassiveModel[] = [];
    const seenWaveNoStackTraitIds = new Set<string>();
    for (const w of working) {
      for (const m of w.traitModels) {
        if (!m.teamWide) continue;
        if (m.doesNotStack) {
          const key = m.traitId ?? m.name;
          if (seenWaveNoStackTraitIds.has(key)) continue;
          seenWaveNoStackTraitIds.add(key);
        }
        teamPassives.push(m);
      }
    }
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
      let indirectTakenLess = 0;
      let alwaysStrong = false;
      let attackIntBlend = 0;
      const spellClassPct: Record<string, number> = {};
      let offClassSpellPct = 0;
      let canaChance = 0;
      let extraAttacksPerFusionMatch = 0;

      const addPassive = (m: BasePassiveModel) => {
        if (m.conditionAllRace && !allWaveFamily(m.conditionAllRace)) return;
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
      for (const m of w.traitModels) if (!m.teamWide) addPassive(m);
      for (const m of teamPassives) addPassive(m);

      if (extraAttacksPerFusionMatch > 0 && w.fusionId) {
        const same = working.filter((o) => o !== w && o.fusionId === w.fusionId).length;
        extraAttacks += Math.min(6, extraAttacksPerFusionMatch * same);
      }

      const scaled = scaleBaseStats(w.rawBase, w.level, w.klass, false);
      const boss = w.isBoss ? { health: 25, attack: 1.25, intelligence: 1.25, defense: 1.15, speed: 0.9 } : { health: 1, attack: 1, intelligence: 1, defense: 1, speed: 1 };
      const safeStat = (v: number, min: number): number => (Number.isFinite(v) ? Math.max(min, Math.round(v)) : min);
      const stats: StatBlock = {
        health: safeStat(scaled.health * (1 + (statPct.health ?? 0)) * w.statScale * boss.health, 1),
        attack: safeStat(scaled.attack * (1 + (statPct.attack ?? 0)) * w.statScale * boss.attack, 1),
        intelligence: safeStat(scaled.intelligence * (1 + (statPct.intelligence ?? 0)) * w.statScale * boss.intelligence, 1),
        defense: safeStat(scaled.defense * (1 + (statPct.defense ?? 0)) * w.statScale * boss.defense, 0),
        speed: safeStat(scaled.speed * (1 + (statPct.speed ?? 0)) * w.statScale * boss.speed, 1),
      };
      const uid = `enemy:w${waveIndex}:s${w.enemyIndex}:${w.spec.creatureId ?? (w.isProxy ? 'proxy' : 'none')}`;
      const enemy: EnemyRuntime = {
        side: 'enemy', uid, slot: w.enemyIndex, name: w.name, creatureId: w.spec.creatureId ?? null, family: w.family, klass: w.klass,
        stats, baseStats: w.rawBase, maxHp: stats.health, traitIds: w.traitIds, traitModels: w.traitModels, gemModels: w.gemModels,
        artifactType: null, artifactTrigger: null, artifactLabel: null, relicLabel: null,
        dealtPct: dealt, takenLessList: takenLess, statusTakenLess: statusLess,
        extraAttacks: Math.min(6, extraAttacks), barrierPct: Math.min(10, barrierPct), spellPotencyPct: Math.min(10, spellPotency),
        attackAppliesStatuses: attackApplies, classStrength, indirectTakenLess, alwaysStrong, attackIntBlend,
        spellClassPct, offClassSpellPct, canaChance, missingStats: false,
        traitNames: w.traitNames, spellGemNames: w.spellGemNames,
        wave: waveIndex, waveLabel: effectiveWaveLabel, enemyIndex: w.enemyIndex, isBoss: w.isBoss, isProxy: w.isProxy,
        level: w.level, label: w.name, spec: w.spec,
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
  const derived = deriveEnemyForces(resolved, index);
  perData.set(key, derived);
  return derived;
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
    entries.push({ kind, name, modeled, rules, ignored, slotLabel });
  };

  // ---- Active perks: active specialization's bought perks + Anointments ----
  const spec = build.specializationId ? index.specById.get(build.specializationId) ?? null : null;
  const perkModels: { perk: Perk; model: PerkModel; rank: number }[] = [];
  const seenPerkIds = new Set<string>();
  if (spec) {
    for (const p of specPerks(build, data)) {
      const rank = build.perkRanks?.[p.id] ?? 0;
      if (rank > 0) {
        const model = analyzePerk(p, rank);
        perkModels.push({ perk: p, model, rank });
        seenPerkIds.add(p.id);
        cov('perk', `${p.name}${rank > 1 ? ` (rank ${rank})` : ''}`, model.modeled, model.rules, model.ignored);
      }
    }
  }
  for (const pid of build.anointments ?? []) {
    if (seenPerkIds.has(pid)) continue;
    const p = index.perkById.get(pid);
    if (!p) continue;
    const model = analyzePerk(p, 1);
    perkModels.push({ perk: p, model, rank: 1 });
    seenPerkIds.add(pid);
    cov('perk', `${p.name} (Anointment)`, model.modeled, model.rules, model.ignored);
  }

  // Party-wide generic passives (team-wide traits + perks + parsed card effects).
  const partyPassives: PartyPassive[] = [];
  for (const pm of perkModels) {
    partyPassives.push({ source: `Perk: ${pm.perk.name}`, ownerSlot: null, model: pm.model });
  }

  // ---- Cards (generic parsed tier effects) ----
  for (const [cardId, tierRaw] of Object.entries(build.cardTargets ?? {})) {
    const tier = Math.min(3, Math.max(1, tierRaw || 0));
    if (!tier) continue;
    const card: CardSet | undefined = index.cardById.get(cardId);
    if (!card) continue;
    const lines: string[] = [];
    const parsedRules: string[] = [];
    let unparsed = 0;
    for (const t of card.tiers.filter((x) => x.tier <= tier)) {
      const res = analyzeGenericText(`${card.family} Tier ${t.tier}`, t.text);
      if (res.modeled) {
        parsedRules.push(...res.rules.map((r) => `T${t.tier}: ${r}`));
        partyPassives.push({ source: `Cards: ${card.family} T${t.tier}`, ownerSlot: null, model: res.passive });
      } else {
        unparsed += 1;
        lines.push(t.text);
      }
    }
    cov('card', `${card.family} cards (Tier ${tier})`, parsedRules.length > 0, parsedRules,
      unparsed ? `${unparsed} of ${tier} tier effect line${unparsed === 1 ? '' : 's'} not modeled: ${summarizeIgnoredText(lines.join(' | '))}` : undefined);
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
    const ownPassives: BasePassiveModel[] = [];
    /** Non-stacking trait ids already present on this creature (innate/fused/artifact/nether). */
    const slotNoStackTraitIds = new Set<string>();

    const addTrait = (trait: Trait | undefined, sourceLabel: string, note?: string) => {
      if (!trait) return;
      const model = analyzeTrait(trait);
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
            partyPassives.push({ source: `Trait: ${model.name} (${sourceLabel})`, ownerSlot: i, model });
          }
        } else {
          ownPassives.push(model);
        }
      }
      cov('trait', `${sourceLabel}: ${trait.name}`, model.modeled, model.rules, model.ignored ?? (model.ignored ? undefined : undefined), slotLabel);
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
        }
        artifactLabel = `${type.name} T${art.tier}${art.extraUpgrade ? '+' : ''}`;
        const spellId = art.spellSlotId;
        const spell = spellId ? index.spellById.get(spellId) : undefined;
        if (spell) {
          const sm = analyzeSpell(spell);
          artifactTrigger = { source: `Spell Slot (${spell.name})`, trigger: type.trigger, proc: Math.min(1, type.proc / 100), spell, model: sm };
          cov('spell', `Artifact Spell Slot: ${spell.name} (${slotLabel})`, sm.modeled, sm.rules, sm.ignored);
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
        const boosted: Partial<Record<StatKey, number>> = {};
        for (const [k, v] of Object.entries(mm.statPct) as [StatKey, number][]) boosted[k] = (v ?? 0) * artifactStatBoostFactor;
        addStatPct(statPct, boosted);
        addDealt(gearDealt, mm.dealtPct);
        combineLess(gearTakenLess, mm.takenLessPct);
        cov('artifact-mod', `${slotLabel} Stat Slot ${si + 1}: ${mod.name}`, mm.modeled, mm.rules, mm.ignored);
      });
      // Trick slots
      (art.trickSlots ?? []).forEach((modId, ti) => {
        if (!modId) return;
        const mod = index.artModById.get(modId);
        if (!mod) return;
        const mm = analyzeArtifactMod(mod);
        addDealt(gearDealt, mm.dealtPct);
        combineLess(gearTakenLess, mm.takenLessPct);
        if (mm.classStrengthPct > 0) {
          const cls = /^(.+) Strength$/.exec(mod.name)?.[1];
          if (cls) gearClassStrength[cls] = (gearClassStrength[cls] ?? 0) + mm.classStrengthPct;
        }
        cov('artifact-mod', `${slotLabel} Trick Slot ${ti + 1}: ${mod.name}`, mm.modeled, mm.rules, mm.ignored);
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
      cov('relic', `${relic.name} (rank ${rank}, ${slotLabel})`, rm.modeled, rm.rules, rm.ignored);
      relicLabel = relicLabel ? `${relicLabel}, ${relic.name}` : relic.name;
    }

    // Spell Gems
    const gemModels: GemRuntime[] = [];
    const spellGemNames: string[] = [];
    (slot.gems ?? []).forEach((gem, gi) => {
      const propNames = (gem.propertyIds ?? []).filter(Boolean).map((pid) => index.gemPropById.get(pid!)?.name ?? '').filter(Boolean);
      const props: GemPropModel[] = [];
      for (const pid of (gem.propertyIds ?? []).filter(Boolean) as string[]) {
        const prop: GemProp | undefined = index.gemPropById.get(pid);
        if (!prop) continue;
        const pm = analyzeGemProp(prop);
        props.push(pm);
        cov('gem-prop', `Gem ${gi + 1} property: ${prop.name} (${slotLabel})`, pm.modeled, pm.rules, pm.ignored);
      }
      if (!gem.spellId) return;
      const spell = index.spellById.get(gem.spellId);
      if (!spell) return;
      const sm = analyzeSpell(spell);
      gemModels.push({ gemIndex: gi, spell, model: sm, tier: gem.tier || 1, props, propNames });
      spellGemNames.push(spell.name);
      cov('spell', `${slotLabel} Gem ${gi + 1}: ${spell.name} (tier ${gem.tier || 1})`, sm.modeled, sm.rules, sm.ignored);
    });

    const runtimeBase: WorkingFighter['runtime'] = {
      side: 'ally', uid: `ally:${i}:${primary.id}`, slot: i, name: primary.name, creatureId: primary.id, family: primary.family || primary.race || '',
      klass, baseStats: raw, maxHp: 1, traitIds, traitModels, gemModels, artifactType, artifactTrigger,
      artifactLabel, relicLabel, missingStats, traitNames, spellGemNames,
      fused: !!partner, fusionId: slot.fusionId ?? null,
    };
    working.push({
      runtime: runtimeBase, rawBase: raw, baseStatPct: statPct, ownPassives, ownDealt: gearDealt, ownTakenLess: gearTakenLess,
      ownStatusLess: {}, ownClassStrength: gearClassStrength, ownExtraAttacks: 0, ownBarrierPct: 0, ownSpellPotencyPct: 0,
      ownAttackApplies: [],
    });
  }

  // ---- Precompute Efreet count for Master of Efreets ----
  const efreetCount = working.filter((w) => w.runtime.family.toLowerCase() === 'efreet').length;

  // ---- Aggregate party-wide passives into each fighter ----
  const classGemCounts: Record<string, number> = {};
  for (const w of working) for (const g of w.runtime.gemModels) classGemCounts[g.spell.klass] = (classGemCounts[g.spell.klass] ?? 0) + 1;
  const allPartyFamily = (race: string) => working.length > 0 && working.every((w) => w.runtime.family.toLowerCase() === race.trim().toLowerCase());
  const allies: FighterRuntime[] = [];
  for (const w of working) {
    const statPct: Partial<Record<StatKey, number>> = { ...w.baseStatPct };

    const dealt: DealtMods = { attack: w.ownDealt.attack, spell: w.ownDealt.spell, indirect: w.ownDealt.indirect };
    const takenLess: number[] = [...w.ownTakenLess];
    const statusLess: Partial<Record<SimStatus, number>> = { ...w.ownStatusLess };
    const classStrength: Record<string, number> = { ...w.ownClassStrength };
    let extraAttacks = w.ownExtraAttacks;
    let barrierPct = w.ownBarrierPct;
    let spellPotency = w.ownSpellPotencyPct;
    const attackApplies: SimStatus[] = [...w.ownAttackApplies];
    let indirectTakenLess = 0;
    let alwaysStrong = false;
    let attackIntBlend = 0;
    const spellClassPct: Record<string, number> = {};
    let offClassSpellPct = 0;
    let canaChance = 0;
    let extraAttacksPerFusionMatch = 0;

    // Own non-team-wide passives (traits analyzed onto this fighter).
    const addPassive = (m: BasePassiveModel) => {
      if (m.conditionAllRace && !allPartyFamily(m.conditionAllRace)) return;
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
    for (const m of w.ownPassives) addPassive(m);
    for (const pp of partyPassives) addPassive(pp.model);

    // Shared secondary-Fusion bonus (e.g. Valiant Heart).
    if (extraAttacksPerFusionMatch > 0 && w.runtime.fusionId) {
      const same = working.filter((o) => o !== w && o.runtime.fusionId === w.runtime.fusionId).length;
      extraAttacks += Math.min(6, extraAttacksPerFusionMatch * same);
    }

    // Master of Efreets (Burning potency per Efreet) is read by the engine through traitModels; count stored on party.
    void efreetCount;

    // Artifact stat slots duplicate add? baseStatPct already included gear stat slots; don't add again.
    // Trait/perk statPct from passives were added via addPassive. Base stat scaling below.
    const scaled = scaleBaseStats(w.rawBase, resolvedScenario.allyLevel, w.runtime.klass, options.baseline.personality);
    const stats: StatBlock = {
      health: scaled.health * (1 + (statPct.health ?? 0)),
      attack: scaled.attack * (1 + (statPct.attack ?? 0)),
      intelligence: scaled.intelligence * (1 + (statPct.intelligence ?? 0)),
      defense: scaled.defense * (1 + (statPct.defense ?? 0)),
      speed: scaled.speed * (1 + (statPct.speed ?? 0)),
    };
    stats.health = Math.max(1, Math.round(stats.health));
    stats.attack = Math.max(1, Math.round(stats.attack));
    stats.intelligence = Math.max(1, Math.round(stats.intelligence));
    stats.defense = Math.max(0, Math.round(stats.defense));
    stats.speed = Math.max(1, Math.round(stats.speed));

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
    });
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

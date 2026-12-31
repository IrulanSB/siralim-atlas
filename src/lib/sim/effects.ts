import type { ArtifactMod, GemProp, Perk, Relic, Spell, Trait } from '../types';
import { CLASS_PRIMARY_STAT, SIM_CONSTANTS, SPELL_TIERS, gemCastTwiceChanceAtTier, gemPropertyPctAtTier, type SpellTier } from './assumptions';
import type { StatKey } from './types';
import type { CoverageTier, EffectIR, EffectIRSummary } from './ir';
import { collectEffectAssumptionIds, summarizeEffectIR } from './ir';
import { STATUS_IDS, STATUS_REGISTRY, normalizeStatusId, type StatusId } from './statusRegistry';
import { extractStatuses } from './effectLexicon';
import {
  parseArtifactModIR,
  parseCardTierIR,
  parseGemPropIR,
  parsePerkIR,
  parseRelicIR,
  parseSpellIR,
  parseTraitIR,
} from './effectParser';
import { actionSummary } from './parsers/shared';

/** All 38 statuses from statusRegistry (kept as a type alias for compatibility). */
export type SimStatus = StatusId;

export const STATUS_NAMES: Record<string, SimStatus> = (() => {
  const out: Record<string, SimStatus> = {};
  for (const id of STATUS_IDS) {
    out[id] = id;
    out[STATUS_REGISTRY[id].name.toLowerCase()] = id;
  }
  out.blinded = 'blind';
  return out;
})();

/** Statuses the engine models numerically. All 38 registry statuses are implemented. */
export const MODELED_STATUSES = new Set<SimStatus>([...STATUS_IDS]);

export function statusesFromList(text: string): SimStatus[] {
  // All 38 statuses/aliases from statusRegistry are recognized; nothing is silently filtered.
  return extractStatuses(text);
}

export interface DealtMods {
  attack: number;
  spell: number;
  indirect: number;
}

export function emptyDealt(): DealtMods {
  return { attack: 0, spell: 0, indirect: 0 };
}

export interface BasePassiveModel {
  name: string;
  modeled: boolean;
  rules: string[];
  ignored?: string;
  /** Trait id when this model was built from a Trait (used for non-stacking deduplication). */
  traitId?: string;
  /** True when duplicate copies of this effect must not stack (Trait.doesNotStack). */
  doesNotStack: boolean;
  /** True when the text says "your creatures" / "allies" so the passive applies to the whole party. */
  teamWide: boolean;
  statPct: Partial<Record<StatKey, number>>;
  dealtPct: DealtMods;
  takenLessPct: number;
  statusTakenLess: Partial<Record<SimStatus, number>>;
  extraAttacks: number;
  barrierPct: number;
  spellPotencyPct: number;
  attackAppliesStatuses: SimStatus[];
  startEnemyStatuses: SimStatus[];
  startAlliesStatuses: SimStatus[];
  periodicEnemyStatuses: { status: SimStatus; chance: number }[];
  /* Additional modeled mechanics for triggered/conditional text (documented approximations where noted). */
  indirectTakenLessPct: number;
  alwaysStrong: boolean;
  attackIntBlend: number;
  spellClassPct: Record<string, number>;
  offClassSpellPct: number;
  artifactStatBoostPct: number;
  divineFormPct: number;
  personalityBonus: boolean;
  intPerGemClass: { klass: string; pct: number }[];
  canaChance: number;
  extraAttacksPerFusionMatch: number;
  conditionAllRace?: string;
  /** Full clause-level EffectIR built from the new parser. */
  ir?: EffectIR;
  /** Clause-level coverage summary for the IR above. */
  coverage?: EffectIRSummary;
  /** Overall effect tier (exact only when every clause is exact; unmodeled when no executable clause). */
  tier?: CoverageTier;
  /** Mechanic tags derived from clauses/actions/conditions and curated tags. */
  tags?: string[];
  /** Original text of clauses that could not be executed (utility/no-op/unsupported). */
  unmodeledParts?: string[];
  /** Assumption ids backing approx clauses. */
  assumptionIds?: string[];
}

function newBasePassive(name: string): BasePassiveModel {
  return {
    name, modeled: false, rules: [], doesNotStack: false, teamWide: false, statPct: {}, dealtPct: emptyDealt(), takenLessPct: 0, statusTakenLess: {},
    extraAttacks: 0, barrierPct: 0, spellPotencyPct: 0, attackAppliesStatuses: [], startEnemyStatuses: [],
    startAlliesStatuses: [], periodicEnemyStatuses: [],
    indirectTakenLessPct: 0, alwaysStrong: false, attackIntBlend: 0, spellClassPct: {}, offClassSpellPct: 0,
    artifactStatBoostPct: 0, divineFormPct: 0, personalityBonus: false, intPerGemClass: [], canaChance: 0,
    extraAttacksPerFusionMatch: 0,
    tags: [], unmodeledParts: [], assumptionIds: [],
  };
}

function addRule(model: BasePassiveModel | SpellModel, rule: string): void {
  model.modeled = true;
  if (!model.rules.includes(rule)) model.rules.push(rule);
}

/** Human-readable rule line for an IR clause (used to enrich legacy model.rules). */
function irClauseRuleLine(clause: EffectIR['clauses'][number]): string {
  const actionText = clause.actions.filter((a) => a.type !== 'doNothing').map((a) => actionSummary(a)).join(', ');
  if (!actionText) return '';
  const trigger = clause.trigger && clause.trigger !== 'passive' ? `${clause.trigger}: ` : '';
  const cond = clause.conditions.length
    ? ` (${clause.conditions.map((c) => {
        if ('status' in c && typeof c.status === 'string') return `${c.type === 'targetHasStatus' ? 'target ' : ''}${c.status}${'negate' in c && c.negate ? ' off' : ''}`;
        return c.type;
      }).join(' & ')})`
    : '';
  const chance = clause.chance != null ? ` ${Math.round(clause.chance * 100)}%` : '';
  return `${trigger}${actionText}${cond}${chance}`.trim();
}

export function irRuleLines(ir: EffectIR | undefined): string[] {
  if (!ir) return [];
  const out: string[] = [];
  for (const clause of ir.clauses) {
    const line = irClauseRuleLine(clause);
    if (line && !out.includes(line)) out.push(line);
  }
  return out;
}

/** Attach IR/coverage/tier/tags/assumption fields and derive `modeled`/`rules`/`ignored` from IR. */
export function attachIr<T extends { modeled: boolean; rules: string[]; ignored?: string }>(model: T, ir: EffectIR): T {
  const coverage = summarizeEffectIR(ir);
  const target = model as T & {
    ir?: EffectIR;
    coverage?: EffectIRSummary;
    tier?: CoverageTier;
    tags?: string[];
    assumptionIds?: string[];
    unmodeledParts?: string[];
  };
  target.ir = ir;
  target.coverage = coverage;
  target.tier = coverage.tier;
  target.tags = coverage.tags;
  target.assumptionIds = coverage.assumptionIds;
  const unmodeledParts = ir.clauses
    .filter((c) => c.tier === 'unmodeled' || !c.actions.some((a) => a.type !== 'doNothing'))
    .map((c) => c.text)
    .filter(Boolean);
  target.unmodeledParts = unmodeledParts;
  for (const line of irRuleLines(ir)) {
    if (!model.rules.includes(line)) model.rules.push(line);
  }
  // modeled means at least one executable exact/approx clause (IR contract).
  model.modeled = coverage.modeled;
  model.ignored = unmodeledParts.length
    ? summarizeIgnoredText(unmodeledParts.join(' '))
    : coverage.modeled
      ? undefined
      : summarizeIgnoredText(ir.text ?? '');
  return model;
}

/** Mechanic tags for any effect model (IR-aware). */
export function effectTagsOf(model: { tags?: string[]; ir?: EffectIR; coverage?: { tags?: string[] } }): string[] {
  if (model.tags && model.tags.length) return [...model.tags];
  if (model.coverage?.tags?.length) return [...model.coverage.tags];
  if (model.ir) return summarizeEffectIR(model.ir).tags;
  return [];
}

/** Assumption ids referenced by a model's IR clauses (deduped). */
export function modelAssumptionIds(model: { assumptionIds?: string[]; ir?: EffectIR; coverage?: { assumptionIds?: string[] } }): string[] {
  if (model.assumptionIds) return [...model.assumptionIds];
  if (model.coverage?.assumptionIds) return [...model.coverage.assumptionIds];
  if (model.ir) return collectEffectAssumptionIds(model.ir);
  return [];
}

export function clauseCountsOf(model: { coverage?: EffectIRSummary | { totalClauses: number; exact: number; approx: number; unmodeled: number }; ir?: EffectIR }): {
  total: number;
  exact: number;
  approx: number;
  unmodeled: number;
} {
  const c = model.coverage ?? (model.ir ? summarizeEffectIR(model.ir) : null);
  if (!c) return { total: 0, exact: 0, approx: 0, unmodeled: 0 };
  return { total: c.totalClauses, exact: c.exact, approx: c.approx, unmodeled: c.unmodeled };
}

export function modelIR(model: { ir?: EffectIR }): EffectIR | undefined {
  return model.ir;
}

export function modelCoverageOf(model: { coverage?: EffectIRSummary; ir?: EffectIR }): EffectIRSummary | undefined {
  if (model.coverage) return model.coverage;
  return model.ir ? summarizeEffectIR(model.ir) : undefined;
}

function addStatPct(model: BasePassiveModel, stat: StatKey, pct: number): void {
  if (!pct) return;
  model.statPct[stat] = (model.statPct[stat] ?? 0) + pct;
  addRule(model, `+${Math.round(pct * 100)}% ${stat}`);
}

const STAT_WORD: Record<string, StatKey> = {
  health: 'health', attack: 'attack', intelligence: 'intelligence', defense: 'defense', speed: 'speed',
};

/** Shared regex-based passive parser used for traits, perks, relic lines and card effects. */
function legacyParseGenericPassives(model: BasePassiveModel, rawText: string): void {
  const text = rawText.replace(/\s+/g, ' ').trim();
  if (/your creatures|allies|your party/i.test(text)) model.teamWide = true;
  let m: RegExpMatchArray | null;

  // Damage dealt by this creature's attacks (also "attacks deal N% more damage and ...").
  const attackDmgRe = /(?:this creature'?s\s+)?attacks deal (\d+)% more damage/gi;
  while ((m = attackDmgRe.exec(text)) !== null) {
    const pct = Number(m[1]) / 100;
    model.dealtPct.attack += pct;
    addRule(model, `+${m[1]}% attack damage`);
  }
  // Spells of this creature / your creatures.
  const spellDmgRe = /(?:this creature'?s|your creatures'?)?\s*spells?(?: that [a-z ]+?)?(?: deal| deals| are) (\d+)% more (?:damage|potent)/gi;
  while ((m = spellDmgRe.exec(text)) !== null) {
    const pct = Number(m[1]) / 100;
    model.dealtPct.spell += pct;
    addRule(model, `+${m[1]}% spell damage`);
  }
  // General damage (avoid matching the already-parsed attack/spell lines twice when prefixed by "this creature's attacks").
  if (!/attacks deal \d+% more damage/i.test(text) && !/spells?[^.]{0,60}\d+% more (?:damage|potent)/i.test(text)) {
    const generalRe = /(?:this creature|your creatures) deals? (\d+)% more damage/gi;
    while ((m = generalRe.exec(text)) !== null) {
      const pct = Number(m[1]) / 100;
      model.dealtPct.attack += pct;
      model.dealtPct.spell += pct;
      addRule(model, `+${m[1]}% all damage`);
    }
  }
  // Damage taken reductions, including status-specific lines.
  const takenStatusRe = /takes? (\d+)% less damage from ([A-Za-z, ]+?)(?:\.| and |$)/gi;
  let statusTakenMatched = false;
  while ((m = takenStatusRe.exec(text)) !== null) {
    const pct = Number(m[1]) / 100;
    const statuses = statusesFromList(m[2]);
    if (statuses.length > 0) {
      statusTakenMatched = true;
      for (const s of statuses) {
        model.statusTakenLess[s] = 1 - (1 - (model.statusTakenLess[s] ?? 0)) * (1 - Math.min(0.95, pct));
      }
      addRule(model, `${m[1]}% less ${statuses.join('/')} damage`);
    }
  }
  if (!statusTakenMatched) {
    const takenRe = /(?:this creature|your creatures) takes? (\d+)% less damage/gi;
    while ((m = takenRe.exec(text)) !== null) {
      const pct = Math.min(0.9, Number(m[1]) / 100);
      model.takenLessPct = 1 - (1 - model.takenLessPct) * (1 - pct);
      addRule(model, `${m[1]}% less damage taken`);
    }
  }
  // Stat increases ("has N% more X", "have N% more X", "gains N% X").
  const statRe = /(?:has|have|gains?)\s+(\d+)%\s+more\s+(health|attack|intelligence|defense|speed)/gi;
  while ((m = statRe.exec(text)) !== null) {
    const stat = STAT_WORD[m[2].toLowerCase()];
    if (stat) addStatPct(model, stat, Number(m[1]) / 100);
  }
  const statRe2 = /(?:increases?|increasing)\s+(?:the\s+)?(health|attack|intelligence|defense|speed)\s+(?:of\s+[^.]{0,40}?)?by\s+(\d+)%/gi;
  while ((m = statRe2.exec(text)) !== null) {
    const stat = STAT_WORD[m[1].toLowerCase()];
    if (stat) addStatPct(model, stat, Number(m[2]) / 100);
  }
  // Extra attacks.
  const extraRe = /attacks? (?:an additional|one additional|(\d+) additional|(\d+) more) times?/gi;
  while ((m = extraRe.exec(text)) !== null) {
    const n = m[1] ? Number(m[1]) : m[2] ? Number(m[2]) : 1;
    if (n > 0 && n <= 5) {
      model.extraAttacks += n;
      addRule(model, `+${n} attack${n === 1 ? '' : 's'} per turn`);
    }
  }
  // Barrier at start of battle.
  m = text.match(/gains? a Barrier that absorbs damage equal to (\d+)% of its highest stat/i);
  if (m) {
    model.barrierPct += Number(m[1]) / 100;
    addRule(model, `starts with Barrier = ${m[1]}% highest stat`);
  }
  // Spell potency bonus (e.g. "Your creatures' spells are 25% more potent").
  const potencyMatch = text.match(/spells? (?:are|deal) (\d+)% more potent/i);
  if (potencyMatch) {
    model.spellPotencyPct += Number(potencyMatch[1]) / 100;
    addRule(model, `+${potencyMatch[1]}% spell potency`);
  }
  // Start-of-battle statuses.
  m = text.match(/enemies always have ([A-Za-z, and]+)/i);
  if (m) {
    const sts = statusesFromList(m[1]);
    if (sts.length) {
      model.startEnemyStatuses.push(...sts);
      addRule(model, `enemies always have ${sts.join(', ')}`);
    }
  }
  m = text.match(/(?:your creatures|allies) always have ([A-Za-z, and]+)/i);
  if (m) {
    const sts = statusesFromList(m[1]);
    if (sts.length) {
      model.startAlliesStatuses.push(...sts);
      addRule(model, `allies always have ${sts.join(', ')}`);
    }
  }
  // Attacks afflict the target with statuses.
  for (const re of [
    /after this creature attacks,? (?:it )?afflicts? the target with ([^.;]+)/gi,
    /attacks deal \d+% more damage and afflict the target with ([^.;]+)/gi,
    /after this creature attacks,? (?:it )?afflicts? ([^.;]+?)\./gi,
  ]) {
    while ((m = re.exec(text)) !== null) {
      const sts = statusesFromList(m[1]);
      if (sts.length && !model.attackAppliesStatuses.some((x) => sts.includes(x))) {
        model.attackAppliesStatuses.push(...sts);
        addRule(model, `attacks afflict target with ${sts.join(', ')}`);
      }
    }
  }
  // Periodic enemy status attempts at the start of this creature's turn.
  for (const re of [
    /at the start of this creature'?s turn,? each enemy has a (\d+)% chance to be afflicted with ([^.;]+)/gi,
    /at the start of this creature'?s turn,? (?:it )?afflicts? each enemy with ([^.;]+)/gi,
  ]) {
    let pm: RegExpMatchArray | null;
    while ((pm = re.exec(text)) !== null) {
      const chance = pm[2] !== undefined ? Number(pm[1]) / 100 : 1;
      const statusText = pm[2] !== undefined ? pm[2] : pm[1];
      const sts = statusesFromList(statusText);
      if (sts.length) {
        for (const s of sts) {
          model.periodicEnemyStatuses.push({ status: s, chance });
          addRule(model, `start of turn: ${Math.round(chance * 100)}% chance to afflict enemies with ${s}`);
        }
      }
    }
  }
}

/**
 * Conservative passive parser: only unconditional sentences are turned into passive numeric rules.
 * Conditional text ("while dead", "chance to", "to Life creatures", "with Berserk", etc.) is left to named
 * handlers; otherwise a 5% chance would be misread as an unconditional bonus.
 */
function parseGenericPassives(model: BasePassiveModel, rawText: string): void {
  const text = rawText.replace(/\s+/g, ' ').trim();
  if (/your creatures|allies|your party/i.test(text)) model.teamWide = true;
  let m: RegExpMatchArray | null;

  // Barrier at start of battle (always its own trigger).
  m = text.match(/gains? a Barrier that absorbs damage equal to (\d+)% of its highest stat/i);
  if (m) {
    model.barrierPct += Number(m[1]) / 100;
    addRule(model, `starts with Barrier = ${m[1]}% highest stat`);
  }

  // "Enemies always have X" / "Your creatures always have X".
  m = text.match(/enemies always have ([A-Za-z, and]+)/i);
  if (m) {
    const sts = statusesFromList(m[1]);
    if (sts.length) {
      model.startEnemyStatuses.push(...sts);
      addRule(model, `enemies always have ${sts.join(', ')}`);
    }
  }
  m = text.match(/(?:your creatures|allies) always have ([A-Za-z, and]+)/i);
  if (m) {
    const sts = statusesFromList(m[1]);
    if (sts.length) {
      model.startAlliesStatuses.push(...sts);
      addRule(model, `allies always have ${sts.join(', ')}`);
    }
  }

  // Triggered status applications on attack (explicit trigger wording, safe to parse).
  for (const re of [
    /after this creature attacks,? (?:it )?afflicts? the target with ([^.;]+)/gi,
    /attacks? (?:deal|deals) \d+% more damage and afflict the target with ([^.;]+)/gi,
  ]) {
    while ((m = re.exec(text)) !== null) {
      const sts = statusesFromList(m[1]);
      if (sts.length && !model.attackAppliesStatuses.some((x) => sts.includes(x))) {
        model.attackAppliesStatuses.push(...sts);
        addRule(model, `attacks afflict target with ${sts.join(', ')}`);
      }
    }
  }

  // Start-of-turn enemy status attempts.
  for (const re of [
    /at the start of this creature'?s turn,? each enemy has a (\d+)% chance to be afflicted with ([^.;]+)/gi,
    /at the start of this creature'?s turn,? (?:it )?afflicts? each enemy with ([^.;]+)/gi,
  ]) {
    let pm: RegExpMatchArray | null;
    while ((pm = re.exec(text)) !== null) {
      const chance = pm[2] !== undefined ? Number(pm[1]) / 100 : 1;
      const statusText = pm[2] !== undefined ? pm[2] : pm[1];
      const sts = statusesFromList(statusText);
      if (sts.length) {
        for (const s of sts) {
          model.periodicEnemyStatuses.push({ status: s, chance });
          addRule(model, `start of turn: ${Math.round(chance * 100)}% chance to afflict enemies with ${s}`);
        }
      }
    }
  }

  // Status-specific damage reduction is unconditional ("takes 90% less damage from Burning and Poisoned").
  const takenStatusRe = /(?:this creature|your creatures) takes? (\d+)% less damage from ([A-Za-z, and]+?)(?=[.;]|$)/gi;
  let tsm: RegExpMatchArray | null;
  while ((tsm = takenStatusRe.exec(text)) !== null) {
    const pct = Math.min(0.95, Number(tsm[1]) / 100);
    const sts = statusesFromList(tsm[2]);
    if (sts.length) {
      for (const s of sts) model.statusTakenLess[s] = 1 - (1 - (model.statusTakenLess[s] ?? 0)) * (1 - pct);
      addRule(model, `${tsm[1]}% less ${sts.join('/')} damage`);
    }
  }

  // ---- Conditional / triggered approximations (each rule documents what was modeled) ----
  m = text.match(/(?:cast|casts) (Chaos|Death|Life|Nature|Sorcery) spells as if they have (\d+)% more intelligence/i);
  if (m) {
    model.spellClassPct[m[1]] = (model.spellClassPct[m[1]] ?? 0) + Number(m[2]) / 100;
    addRule(model, `+${m[2]}% Intelligence for ${m[1]} spells`);
  }
  m = text.match(/spells? that (?:do not|don'?t) belong to their class deal (\d+)% more damage/i) || text.match(/deal (\d+)% more damage with spells that (?:do not|don'?t) belong to their class/i);
  if (m) {
    model.offClassSpellPct += Number(m[1]) / 100;
    addRule(model, `+${m[1]}% damage for off-class spells`);
  }
  m = text.match(/after (?:your creatures|this creature) casts? an? (Chaos|Death|Life|Nature|Sorcery) spell, (?:they|it) gains? (\d+)% intelligence/i);
  if (m) {
    model.spellClassPct[m[1]] = (model.spellClassPct[m[1]] ?? 0) + Number(m[2]) / 100;
    addRule(model, `after casting a ${m[1]} spell: +${m[2]}% Intelligence (approximated as ${m[1]} spell potency)`);
  }
  m = text.match(/always deal damage as if they are strong against (?:their|the) enem(?:y'?s|y) class/i);
  if (m) {
    model.alwaysStrong = true;
    addRule(model, 'always treated as strong against the enemy class (2x class modifier)');
  }
  m = text.match(/attacks? deal (\d+)% of their damage using intelligence instead of attack/i);
  if (m) {
    model.attackIntBlend = Math.max(model.attackIntBlend, Math.min(1, Number(m[1]) / 100));
    addRule(model, `attacks use ${m[1]}% Intelligence instead of Attack`);
  }
  m = text.match(/(?:take|takes) (\d+)% less indirect damage/i);
  if (m) {
    const pct = Math.min(0.95, Number(m[1]) / 100);
    model.indirectTakenLessPct = 1 - (1 - model.indirectTakenLessPct) * (1 - pct);
    addRule(model, `${m[1]}% less indirect damage`);
  } else if (/immune to indirect damage/i.test(text)) {
    m = text.match(/if all the creatures in your party are ([^,]+), they are immune to indirect damage/i);
    model.indirectTakenLessPct = 1;
    if (m) model.conditionAllRace = m[1].trim();
    addRule(model, `immune to indirect damage${m ? ` (only if all party creatures are ${m[1].trim()})` : ''}`);
  }
  if (/gain (\d+)% more benefit from their personalities/i.test(text)) {
    const pm = text.match(/gain (\d+)% more benefit from their personalities/i)!;
    model.personalityBonus = true;
    addRule(model, `personality benefit +${pm[1]}% (expands the 40%/20% personality growth deviation from the 30% neutral rate; no effect at neutral baseline)`);
  }
  m = text.match(/(?:gain|gains) (\d+)% more benefit from their artifact'?s stat slots/i);
  if (m) {
    model.artifactStatBoostPct += Number(m[1]) / 100;
    addRule(model, `Artifact Stat Slots +${m[1]}% effect`);
  }
  m = text.match(/gain (\d+)% more of whatever stat corresponds to their fused creature'?s class/i);
  if (m) {
    model.divineFormPct += Number(m[1]) / 100;
    addRule(model, `+${m[1]}% of the stat matching each fused creature's class`);
  }
  m = text.match(/have (\d+)% more intelligence for each permanent (Chaos|Death|Life|Nature|Sorcery) spell gem each of your creatures have equipped/i);
  if (m) {
    model.intPerGemClass.push({ klass: m[2], pct: Number(m[1]) / 100 });
    addRule(model, `+${m[1]}% Intelligence per permanent ${m[2]} Spell Gem in the party`);
  }
  m = text.match(/first 3 permanent, damaging spell gems each have a (\d+)% chance to be cast automatically at the start of battle/i);
  if (m) {
    model.canaChance = Math.max(model.canaChance, Math.min(1, Number(m[1]) / 100));
    addRule(model, `first 3 damaging gems: ${m[1]}% chance each to auto-cast at battle start`);
  }
  m = text.match(/attack and cast (\d+) additional times? for each creature with the same secondary fusion/i);
  if (m) {
    model.extraAttacksPerFusionMatch += Math.min(3, Number(m[1]));
    addRule(model, `+${m[1]} attack per other party creature sharing the same fusion partner (cast part not modeled)`);
  }
  m = text.match(/spell gems deal (\d+)% more damage for each time they'?ve been cast in the current battle/i);
  if (m) {
    // Approximate the per-cast ramp as one average additional cast's bonus.
    model.dealtPct.spell += Number(m[1]) / 100;
    addRule(model, `Spell Gems +${m[1]}% damage per prior cast (approximated as one stack)`);
  }
  m = text.match(/when it is not their turn/i);
  if (m && /(\d+)% more damage/i.test(text)) {
    const pm = text.match(/(\d+)% more damage/i)!;
    // Automatic/off-turn damage is folded into spell damage as a documented approximation.
    model.dealtPct.spell += Number(pm[1]) / 100;
    addRule(model, `+${pm[1]}% off-turn damage (approximated onto spell damage)`);
  }
  m = text.match(/your creatures'? spell gems that summon minions do not consume (?:any )?charges/i);
  if (m) addRule(model, 'summoning Spell Gems keep charges (no numeric damage change)');

  // Utility/no-op text is NOT modeled: IR classification marks it unmodeled with a reason.
  // Do not call utilityRule/addRule here (legacy utilityRule falsely counted utility as modeled).
  if (!model.modeled) {
    // Unmodeled legacy text is summarized on the model by attachIr from the parsed EffectIR.
  }

  // Unconditional sentences only.
  const CONDITIONAL = /\b(while|when|whenever|if|unless|chance|after|before|at the start|at the end|each turn|for each|for every|per rank|each time|up to|that are|that is|that interact|in the current battle|this battle|dead|killed|dying|to enemies|berserk|burning|poisoned|bleeding|weak|vulnerable|cursed|blinded|silenced|frozen|sleeping|snared|stone|immune|invisible|defensive|agile|arcane|barrier|blighted|bomb|feared|inverted|leeching|mania|mending|proficient|protected|rebirth|repelling|savage|shelled|splashing|taunting|warded|they're|has a|have a|start-of-battle|with attacks|with spells|with an attack|to chaos creatures|to death creatures|to life creatures|to nature creatures|to sorcery creatures|from chaos|from death|from life|from nature|from sorcery)\b/i;
  const segments = text.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
  for (const seg of segments) {
    if (CONDITIONAL.test(seg)) continue;

    m = seg.match(/(?:this creature'?s\s+)?attacks deal (\d+)% more damage/i);
    if (m) {
      model.dealtPct.attack += Number(m[1]) / 100;
      addRule(model, `+${m[1]}% attack damage`);
    }

    m = seg.match(/spells?(?: that [a-z ]+?)? (?:deal|deals|are) (\d+)% more (damage|potent)/i);
    if (m) {
      if (m[2].toLowerCase() === 'potent') {
        model.spellPotencyPct += Number(m[1]) / 100;
        addRule(model, `+${m[1]}% spell potency`);
      } else {
        model.dealtPct.spell += Number(m[1]) / 100;
        addRule(model, `+${m[1]}% spell damage`);
      }
    } else {
      m = seg.match(/(?:this creature|your creatures) deals? (\d+)% more damage(?: with ([a-z]+))?/i);
      if (m) {
        const pct = Number(m[1]) / 100;
        const kind = (m[2] || '').toLowerCase();
        if (kind === 'attacks') {
          model.dealtPct.attack += pct;
          addRule(model, `+${m[1]}% attack damage`);
        } else if (kind === 'spells') {
          model.dealtPct.spell += pct;
          addRule(model, `+${m[1]}% spell damage`);
        } else if (kind === 'indirect') {
          model.dealtPct.indirect += pct;
          addRule(model, `+${m[1]}% indirect damage`);
        } else {
          model.dealtPct.attack += pct;
          model.dealtPct.spell += pct;
          model.dealtPct.indirect += pct;
          addRule(model, `+${m[1]}% all damage`);
        }
      }
    }

    // Generic damage reduction (status-specific reductions were handled above).
    if (!/from (?:attacks|spells|Bleeding|Poisoned|Burning|Bomb)/i.test(seg)) {
      m = seg.match(/(?:this creature|your creatures) takes? (\d+)% less damage/i);
      if (m) {
        const pct = Math.min(0.9, Number(m[1]) / 100);
        model.takenLessPct = 1 - (1 - model.takenLessPct) * (1 - pct);
        addRule(model, `${m[1]}% less damage taken`);
      }
    }

    // Unconditional stat increases.
    const statRes: RegExp[] = [
      /(?:has|have|gains?)\s+(\d+)%\s+more\s+(health|attack|intelligence|defense|speed)/gi,
      /(?:increases?|increasing)\s+(?:the\s+)?(health|attack|intelligence|defense|speed)\s+(?:of\s+[^.]{0,40}?)?by\s+(\d+)%/gi,
    ];
    let sm: RegExpMatchArray | null;
    while ((sm = statRes[0].exec(seg)) !== null) {
      const stat = STAT_WORD[sm[2].toLowerCase()];
      if (stat) addStatPct(model, stat, Number(sm[1]) / 100);
    }
    while ((sm = statRes[1].exec(seg)) !== null) {
      const stat = STAT_WORD[sm[1].toLowerCase()];
      if (stat) addStatPct(model, stat, Number(sm[2]) / 100);
    }

    // Unconditional extra attacks.
    m = seg.match(/attacks? (?:an?|one|(\d+)) additional times?/i) || seg.match(/attacks? (\d+) more times?/i);
    if (m) {
      const n = m[1] ? Number(m[1]) : 1;
      if (n > 0 && n <= 3) {
        model.extraAttacks += n;
        addRule(model, `+${n} attack${n === 1 ? '' : 's'} per turn`);
      }
    }
  }
}

function utilityRule(text: string): string | null {
  if (/do not consume (?:any )?charges|does not consume (?:any )?charges/i.test(text)) return 'charge-cost utility (approximated as no damage change)';
  if (/immune to (?:Confused|Silence|Silenced|Blind|Frozen|Sleeping|Scorned|Snared|Stone|Weak|Vulnerable|Cursed)/i.test(text)) return 'status immunity (no effect in the benchmark scenario)';
  if (/cannot be (?:reduced|lowered)/i.test(text)) return 'stat-floor protection (no numeric damage change)';
  if (/top of the Timeline/i.test(text)) return 'turn-order priority (approximated as no damage change)';
  if (/resurrect(?:ed|s)?\b/i.test(text)) return 'revive/resurrection utility (approximated as no damage change)';
  if (/ethereal spell gems/i.test(text)) return 'Ethereal-only effect (modeled gems are permanent; no numeric change)';
  if (/races? (?:of the last \d+ creatures )?(?:are|is) changed|race of the last \d+ creatures/i.test(text)) return 'race-change utility (approximated as no numeric change)';
  return null;
}

/** Trait-specific rules layered on top of the generic passives. */
export interface TraitModel extends BasePassiveModel {
  traitId: string;
  species?: string;
  ashesToAshes?: boolean;
  smolder?: boolean;
  livingFlamePct?: number;
  infiniteInferno?: boolean;
  inFlames?: boolean;
  stoke?: boolean;
  snuffTurns?: number;
  burningPotencyPerEfreet?: number;
  burningPotencyOnCastPct?: number;
  burningPotencyOnAttackPct?: number;
  burningDealtPct?: number;
  spellBurningDealtPct?: number;
  pyre?: boolean;
  burningSecondTickChance?: number;
  inFlamesHeal?: boolean;
  burningImmuneAllies?: boolean;
  enemyBurningTakenMorePct?: number;
  /** Non-numeric team effects the engine tracks (e.g. prevents stat loss) are left unmodeled. */
}

/** Mirror IR clause statuses into legacy passive status fields without dropping any status. */
function syncLegacyStatusFields(model: BasePassiveModel, ir: EffectIR): void {
  const addUnique = (list: SimStatus[], status: SimStatus) => {
    if (!list.includes(status)) list.push(status);
  };
  for (const clause of ir.clauses) {
    for (const action of clause.actions) {
      const target = action.targetOverride ?? clause.target;
      if (action.type === 'applyStatus') {
        const status = action.status;
        if (clause.trigger === 'battle_start' || /\balways\b/i.test(clause.text)) {
          if (target.kind === 'allEnemies' || target.kind === 'randomEnemy' || (target.kind === 'primaryTarget' && /\benem/i.test(clause.text))) {
            addUnique(model.startEnemyStatuses, status);
          } else if (target.kind === 'allAllies' || target.kind === 'self' || target.kind === 'adjacentAllies' || target.kind === 'randomAlly') {
            addUnique(model.startAlliesStatuses, status);
          }
        }
        if (clause.trigger === 'after_attack' || /\battacks?\b[^.]*\bafflict/i.test(clause.text)) {
          addUnique(model.attackAppliesStatuses, status);
        }
        if (clause.trigger === 'turn_start' && (target.kind === 'allEnemies' || target.kind === 'randomEnemy')) {
          const chance = action.chance ?? clause.chance ?? 1;
          if (!model.periodicEnemyStatuses.some((p) => p.status === status && Math.abs(p.chance - chance) < 1e-6)) {
            model.periodicEnemyStatuses.push({ status, chance });
          }
        }
      }
      if (action.type === 'modifyRule' && action.rule === 'damageTaken' && action.status && action.value != null && action.value < 0) {
        const scope = action.scope ?? 'self';
        if (scope === 'self' || scope === 'allies' || scope === 'allCreatures') {
          const less = Math.min(0.95, Math.abs(action.value));
          model.statusTakenLess[action.status] = 1 - (1 - (model.statusTakenLess[action.status] ?? 0)) * (1 - less);
        }
      }
    }
  }
}

function buildTraitModel(trait: Trait): TraitModel {
  const model: TraitModel = {
    ...newBasePassive(trait.name),
    traitId: trait.id,
    doesNotStack: trait.doesNotStack === true,
    species: trait.creature || undefined,
  };
  const text = (trait.text || '').replace(/\s+/g, ' ').trim();
  parseGenericPassives(model, text);

  const name = trait.name.toLowerCase();
  if (name === 'ashes to ashes') {
    model.ashesToAshes = true;
    addRule(model, 'after attack: Burning on target, or all enemies if the target already has Burning');
  }
  if (name === 'smolder') {
    model.smolder = true;
    addRule(model, 'after attacking a Burning target: deal 4 turns of its Burning debuff');
  }
  if (name === 'living flame') {
    model.livingFlamePct = 0.30;
    addRule(model, 'when an enemy takes Burning damage: deal 30% of it to all other enemies');
  }
  if (name === 'infinite inferno') {
    model.infiniteInferno = true;
    addRule(model, 'enemies\' Burning lasts forever (also allies\' Burning while In Flames is present)');
  }
  if (name === 'stoke') {
    model.stoke = true;
    addRule(model, 'after Defend or Provoke: +65% potency to each enemy\'s Burning');
  }
  if (name === 'in flames') {
    model.inFlames = true;
    model.inFlamesHeal = true;
    if (!model.startAlliesStatuses.includes('burning')) model.startAlliesStatuses.push('burning');
    addRule(model, 'allies heal from Burning instead of taking damage and start battle with Burning');
  }
  if (name === 'snuff') {
    model.snuffTurns = 5;
    addRule(model, 'when an enemy\'s Burning expires: deal 5 turns of the debuff');
  }
  if (name === 'pyre') {
    model.pyre = true;
    if (!model.attackAppliesStatuses.includes('burning')) model.attackAppliesStatuses.push('burning');
    addRule(model, 'attacks deal +75% damage and afflict the target with Burning');
  }
  if (name === 'master of efreets') {
    model.burningPotencyPerEfreet = 0.50;
    addRule(model, 'Burning afflictions +50% potency per allied Efreet');
  }
  if (name === 'book of the arsonist') {
    model.burningDealtPct = (model.burningDealtPct ?? 0) + 0.30;
    model.spellBurningDealtPct = (model.spellBurningDealtPct ?? 0) + 0.30;
    addRule(model, 'spells that apply Burning deal +30%; Burning applied by this creature deals +30%');
  }
  if (name === 'ceaseless flame') {
    model.burningSecondTickChance = 0.50;
    addRule(model, 'when an enemy takes Burning damage: 50% chance to repeat that damage once');
  }
  if (name === 'inoculant') {
    model.burningPotencyOnCastPct = 0.10;
    addRule(model, 'after this creature casts: enemies\' Burning potency +10%');
  }
  if (name === 'intensify') {
    model.burningPotencyOnAttackPct = 0.50;
    addRule(model, 'after attacking: target\'s Burning and Poisoned potency +50%');
  }
  if (name === "firedevil's will") {
    model.burningImmuneAllies = true;
    model.enemyBurningTakenMorePct = 0.50;
    addRule(model, 'allies are immune to Burning; enemies take +50% Burning damage');
  }
  if (name === 'triple suns') {
    for (const s of ['burning', 'poisoned', 'bleeding', 'bomb'] as SimStatus[]) {
      model.statusTakenLess[s] = Math.max(model.statusTakenLess[s] ?? 0, 0.90);
    }
    addRule(model, 'allies take 90% less damage from Burning, Poisoned, Bleeding and Bomb');
  }

  const ir = parseTraitIR(trait);
  syncLegacyStatusFields(model, ir);
  attachIr(model, ir);
  return model;
}

export interface PerkModel extends BasePassiveModel {
  rank: number;
  ranks: number;
  enemyAlwaysBurning?: boolean;
  alliesAlwaysBurning?: boolean;
  alliesHealedByBurning?: boolean;
  hotStreakPct?: number;
  burnOutPct?: number;
  conflagrationPct?: number;
  immolationPct?: number;
  kindleTheFlame?: boolean;
}

function buildPerkModel(perk: Perk, rank: number): PerkModel {
  const model: PerkModel = { ...newBasePassive(perk.name), rank, ranks: Math.max(1, perk.ranks || 1) };
  const text = (perk.text || '').replace(/\s+/g, ' ').trim();
  parseGenericPassives(model, text);
  // Perks act on the whole party unless they explicitly affect only this creature with no ally wording.
  if (!/this creature/i.test(text) || /your creatures|allies|your party/i.test(text)) model.teamWide = true;
  const name = perk.name.toLowerCase();

  // Scale per-rank numbers in generic passives where the text says "per rank" and gives a max.
  if (/per rank/i.test(text) && model.modeled) {
    const frac = Math.min(1, rank / Math.max(1, perk.ranks || 1));
    // Undo full-value generic stat/damage additions only if they were matched from "per rank" text (rare).
    // Most generic perk lines are flat ("Your creatures deal 10% more damage."), not per-rank.
    void frac;
  }

  if (name === 'firestarter') {
    model.enemyAlwaysBurning = true;
    addRule(model, 'enemies always have Burning');
  }
  if (name === 'living flame' && /instead of taking damage/i.test(text)) {
    model.alliesAlwaysBurning = true;
    model.alliesHealedByBurning = true;
    if (!model.startAlliesStatuses.includes('burning')) model.startAlliesStatuses.push('burning');
    addRule(model, 'allies always have Burning and are healed by it');
  }
  if (name === 'hot streak') {
    const pct = Math.min(0.50, 0.02 * rank);
    model.hotStreakPct = pct;
    addRule(model, `when an ally takes Burning damage: all Burning potency +${Math.round(pct * 100)}% (rank ${rank})`);
  }
  if (name === 'burn out') {
    const pct = Math.min(0.20, 0.01 * rank);
    model.burnOutPct = pct;
    addRule(model, `allies deal +${Math.round(pct * 100)}% of their Burning potency as additional damage (rank ${rank})`);
  }
  if (name === 'immolation') {
    const pct = Math.min(1.0, 0.05 * rank);
    model.immolationPct = pct;
    addRule(model, `Burning-interacting spells +${Math.round(pct * 100)}% potency (rank ${rank})`);
  }
  if (name === 'kindle the flame') {
    model.kindleTheFlame = true;
    addRule(model, 'allies\' Burning-interacting spells do not consume charges');
  }
  if (name === 'conflagration') {
    const pct = Math.min(1.0, 0.05 * rank);
    model.conflagrationPct = pct;
    addRule(model, `when an ally is damaged/healed by Burning: a random enemy takes ${Math.round(pct * 100)}% of that amount (rank ${rank})`);
  }
  if (name === 'unity') {
    const pct = Math.min(0.20, 0.025 * rank);
    model.dealtPct.attack += pct; model.dealtPct.spell += pct; model.dealtPct.indirect += pct;
    addRule(model, `+${Math.round(pct * 100)}% damage per adjacent ally (approximated as one adjacent ally, rank ${rank})`);
  }
  if (name === 'hybridization') {
    const pct = Math.min(0.05, 0.01 * rank);
    addStatPct(model, 'attack', pct); addStatPct(model, 'intelligence', pct); addStatPct(model, 'defense', pct); addStatPct(model, 'speed', pct);
    addRule(model, `same-race stat bonus (approximated as one same-race ally, rank ${rank})`);
  }

  const ir = parsePerkIR(perk, rank);
  syncLegacyStatusFields(model, ir);
  attachIr(model, ir);
  return model;
}

/* -------------------------------------------------------------------------- */
/* Spells                                                                     */
/* -------------------------------------------------------------------------- */

export type SpellTargets = 'single' | 'all' | 'chain';
export type BurningConditional = 'massive-if-burning' | 'small-or-massive';

export interface SpellModel {
  name: string;
  klass: string;
  charges: number | null;
  text: string;
  modeled: boolean;
  rules: string[];
  ignored?: string;
  damage: { tier: SpellTier; targets: SpellTargets } | null;
  /** All-target spells use the 25% post-defense modifier from the wiki (Chain Lightning does not). */
  applies: SimStatus[];
  conditional?: BurningConditional;
  extendBurning?: number;
  boostBurningPotency?: number;
  extendOthers?: { status: SimStatus; turns: number; potency: number };
  razeTurns?: number;
  conflagrationPct?: number;
  pyromancerBurningSpell?: boolean;
  ir?: EffectIR;
  coverage?: EffectIRSummary;
  tier?: CoverageTier;
  tags?: string[];
  unmodeledParts?: string[];
  assumptionIds?: string[];
}

function tierFromWord(word: string): SpellTier {
  const key = word.toLowerCase();
  return SPELL_TIERS.find((t) => t.key === key) ?? SPELL_TIERS[0];
}

function buildSpellModel(spell: Spell): SpellModel {
  const text = (spell.text || '').replace(/\s+/g, ' ').trim();
  const ir = parseSpellIR(spell);
  const model: SpellModel = {
    name: spell.name, klass: spell.klass, charges: spell.charges ?? null, text,
    modeled: false, rules: [], damage: null, applies: [],
  };
  const name = spell.name.toLowerCase();

  const dmgMatch = text.match(/\b(small|moderate|large|massive|devastating) amount of damage/i);
  // "Barrier that absorbs a moderate amount of damage" is not spell damage.
  const dmgAbsorbed = !!dmgMatch && /\babsorbs?\s+(?:up\s+to\s+)?(?:a\s+|an\s+)?$/i.test(text.slice(Math.max(0, dmgMatch.index! - 24), dmgMatch.index!));
  if (dmgMatch && !dmgAbsorbed) {
    const tier = tierFromWord(dmgMatch[1]);
    let targets: SpellTargets = 'single';
    if (/^(?:all enemies|enemies) take/i.test(text) || /all enemies take (?:a|an) (?:small|moderate|large|massive|devastating) amount of damage/i.test(text) || /^enemies take/i.test(text) || /each enemy takes/i.test(text)) targets = 'all';
    model.damage = { tier, targets };
    addRule(model, `${tier.label} ${targets === 'all' ? 'all-enemy' : 'single-target'} damage`);
  } else if (!dmgAbsorbed) {
    const takeM = /\b(?:deals?|takes?)\s+(?:a\s+)?(small|moderate|large|massive|devastating) amount of damage/i.exec(text);
    if (takeM) {
      model.damage = { tier: tierFromWord(takeM[1]), targets: 'single' };
      addRule(model, `${tierFromWord(takeM[1]).label} single-target damage`);
    }
  }

  // Statuses explicitly applied by the spell ("afflicted with X", "afflicts ... with X").
  const afflictRe = /afflict(?:s|ed)? (?:the target |them |it )?with ([^.;]+)/gi;
  let m: RegExpMatchArray | null;
  while ((m = afflictRe.exec(text)) !== null) {
    const sts = statusesFromList(m[1].replace(/ and /gi, ', '));
    for (const s of sts) if (!model.applies.includes(s)) model.applies.push(s);
  }
  if (/^target is afflicted with/i.test(text)) {
    const tail = text.replace(/^target is afflicted with/i, '');
    for (const s of statusesFromList(tail)) if (!model.applies.includes(s)) model.applies.push(s);
  }
  // Mirror every status application in the IR (gain/afflict/always etc; all 38 statuses, no filtering).
  for (const clause of ir.clauses) {
    for (const action of clause.actions) {
      if (action.type === 'applyStatus') {
        if (!model.applies.includes(action.status)) model.applies.push(action.status);
      } else if (action.type === 'grantBarrier') {
        if (!model.applies.includes('barrier')) model.applies.push('barrier');
      }
    }
  }
  // Derive damage shape from IR spell damage clauses when legacy regex missed it.
  if (!model.damage) {
    const dmg = ir.clauses.flatMap((c) => c.actions).find((a): a is Extract<typeof a, { type: 'dealDamage' }> => a.type === 'dealDamage' && a.damageKind === 'spell');
    if (dmg) {
      const tier = SPELL_TIERS.find((t) => Math.abs(t.potency - dmg.amount.value) < 0.001) ?? SPELL_TIERS[0];
      const targets: SpellTargets = dmg.targetOverride?.kind === 'allEnemies' ? 'all' : 'single';
      model.damage = { tier, targets };
    }
  }

  // Named interactions for the Burning spell package (and Chain Lightning for a representative shared build).
  if (name === 'inferno') {
    model.extendBurning = 1;
    model.boostBurningPotency = 1.0;
    addRule(model, 'extend enemies\' Burning +1 turn and +100% potency');
    addRule(model, 'Burning-interacting spell');
    model.pyromancerBurningSpell = true;
  }
  if (name === 'devastation') {
    model.extendBurning = 3;
    model.boostBurningPotency = 0.5;
    model.extendOthers = { status: 'poisoned', turns: 3, potency: 0.5 };
    addRule(model, 'extend enemies\' Burning and Poisoned +3 turns and +50% potency');
    model.pyromancerBurningSpell = true;
  }
  if (name === 'blastwave') {
    model.damage = { tier: tierFromWord('small'), targets: 'all' };
    model.conditional = 'massive-if-burning';
    model.pyromancerBurningSpell = true;
    addRule(model, 'small damage to all enemies; massive if the enemy has Burning');
  }
  if (name === 'infernal pillars') {
    model.damage = { tier: tierFromWord('small'), targets: 'single' };
    model.conditional = 'massive-if-burning';
    model.pyromancerBurningSpell = true;
    addRule(model, 'small damage to target; massive if the target has Burning');
  }
  if (name === 'raze') {
    model.damage = null;
    model.razeTurns = 2;
    model.pyromancerBurningSpell = true;
    addRule(model, 'all enemies take 2 turns of their Burning debuff');
  }
  if (name === 'conflagration') {
    model.damage = { tier: tierFromWord('small'), targets: 'single' };
    model.conflagrationPct = 0.35;
    model.pyromancerBurningSpell = true;
    addRule(model, 'small single-target damage + all enemies take 35% of the target\'s remaining Burning');
  }
  if (name === 'fireball' || name === 'firestorm') {
    if (!model.applies.includes('burning')) model.applies.push('burning');
    model.pyromancerBurningSpell = true;
  }
  if (name === 'chain lightning') {
    model.damage = { tier: tierFromWord('large'), targets: 'chain' };
    model.rules = ['large single-target damage, then bounces to other enemies at -15% per bounce'];
    model.modeled = true;
  }
  if (name === 'fire breath') {
    model.damage = { tier: tierFromWord('large'), targets: 'single' };
    if (!model.applies.includes('burning')) model.applies.push('burning');
    model.pyromancerBurningSpell = true;
    model.rules.push('continuous component approximated as one large hit (documented approximation)');
  }

  // Any spell whose text applies Burning counts as Burning-interacting for Pyromancer's Immolation/Kindle.
  if (model.applies.includes('burning')) model.pyromancerBurningSpell = true;

  if (model.damage || model.applies.length > 0 || model.rules.length > 0) {
    model.modeled = true;
    if (model.applies.length) addRule(model, `applies ${model.applies.join(', ')}`);
  }
  attachIr(model, ir);
  return model;
}

/* -------------------------------------------------------------------------- */
/* Artifacts, gem properties, relics                                          */
/* -------------------------------------------------------------------------- */

export interface ArtifactModModel {
  modeled: boolean;
  rules: string[];
  statPct: Partial<Record<StatKey, number>>;
  dealtPct: DealtMods;
  takenLessPct: number;
  classStrengthPct: number;
  ignored?: string;
  ir?: EffectIR;
  coverage?: EffectIRSummary;
  tier?: CoverageTier;
  tags?: string[];
  unmodeledParts?: string[];
  assumptionIds?: string[];
}

function buildArtifactModModel(mod: ArtifactMod): ArtifactModModel {
  const out: ArtifactModModel = {
    modeled: false, rules: [], statPct: {}, dealtPct: emptyDealt(), takenLessPct: 0, classStrengthPct: 0,
  };
  if (mod.category === 'stat' && Array.isArray(mod.stats) && mod.stats.length) {
    for (const raw of mod.stats) {
      const stat = STAT_WORD[String(raw).toLowerCase()];
      if (stat) out.statPct[stat] = (out.statPct[stat] ?? 0) + SIM_CONSTANTS.artifactStatSlotPctPerStat;
    }
    if (Object.keys(out.statPct).length) {
      out.modeled = true;
      out.rules.push(`stat slot: +${Math.round(SIM_CONSTANTS.artifactStatSlotPctPerStat * 100)}% per matching stat (assumption)`);
    }
  }
  if (mod.category === 'trick') {
    const name = mod.name;
    const t = SIM_CONSTANTS.artifactTrick;
    if (name === 'Attack Damage') {
      out.dealtPct.attack += t.attackDamagePct; out.modeled = true; out.rules.push(`+${Math.round(t.attackDamagePct * 100)}% attack damage (assumed magnitude)`);
    } else if (name === 'Spell Potency') {
      out.dealtPct.spell += t.spellPotencyPct; out.modeled = true; out.rules.push(`+${Math.round(t.spellPotencyPct * 100)}% spell damage (assumed magnitude)`);
    } else if (name === 'Damage Reduction') {
      out.takenLessPct = t.damageReductionPct; out.modeled = true; out.rules.push(`-${Math.round(t.damageReductionPct * 100)}% damage taken (assumed magnitude)`);
    } else if (/ Strength$/.test(name)) {
      out.classStrengthPct = t.classStrengthPct; out.modeled = true; out.rules.push(`class strength vs ${name.replace(/ Strength$/, '')} (assumed magnitude)`);
    }
  }
  if (!out.modeled) out.ignored = `${mod.category} modifier: ${mod.text}`;
  attachIr(out, parseArtifactModIR(mod));
  return out;
}

export interface GemPropModel {
  modeled: boolean;
  rules: string[];
  /** Raw data property key (e.g. SHARED/MAGNETIC/SINGULAR/CASCADING/MORECHARGES). */
  propKey?: string;
  /** Resolved tier-scaled potency/damage fractions for this analyzed gem tier. */
  damagePct?: number;
  defensePenPct?: number;
  extraTarget?: boolean;
  classSwap?: string;
  ignored?: string;
  ir?: EffectIR;
  coverage?: EffectIRSummary;
  tier?: CoverageTier;
  tags?: string[];
  unmodeledParts?: string[];
  assumptionIds?: string[];
}

function buildGemPropModel(prop: GemProp, tier = 1): GemPropModel {
  const out: GemPropModel = { modeled: false, rules: [], propKey: prop.key };
  const name = prop.name;
  const t = Math.max(1, Math.min(15, Math.round(Number.isFinite(tier) ? tier : 1)));
  if (name === 'Increased Damage') {
    out.damagePct = gemPropertyPctAtTier(t);
    out.modeled = true;
    out.rules.push(`+${Math.round(out.damagePct * 100)}% spell damage (35% base +5% per gem tier in 2.0)`);
  } else if (name === 'Defense Penetration') {
    out.defensePenPct = 0.01 * t;
    out.modeled = true;
    out.rules.push(`+${t}% Defense penetration at gem tier ${t}`);
  } else if (name === 'Casts on Extra Target') {
    out.extraTarget = true; out.modeled = true; out.rules.push('single-target spell also hits one extra enemy');
  } else if (name.startsWith('Class Swap: ')) {
    out.classSwap = name.slice('Class Swap: '.length); out.modeled = true; out.rules.push(`allows ${out.classSwap} spells (legality only)`);
  } else if (name.startsWith('Generous')) {
    out.modeled = true; out.rules.push('other party creatures gain Ethereal copies with 1 charge');
  } else if (name === 'Magnetic' || name === 'Singular' || name === 'Cascading') {
    out.modeled = true; out.rules.push(`${name}: adds ${name === 'Magnetic' ? '15% per same-spell copy' : name === 'Singular' ? '50% per empty spell slot' : '5% per missing charge'} potency`);
  } else if (name === 'Chance to Cast Twice') {
    out.modeled = true; out.rules.push(`${Math.round(gemCastTwiceChanceAtTier(t) * 100)}% chance to cast this spell twice at gem tier ${t}`);
  }
  if (!out.modeled) out.ignored = `gem property: ${prop.text || name}`;
  attachIr(out, parseGemPropIR(prop, tier));
  return out;
}

export interface RelicModel {
  modeled: boolean;
  rules: string[];
  statBonus?: StatKey;
  rank: number;
  ignored?: string;
  ir?: EffectIR;
  coverage?: EffectIRSummary;
  tier?: CoverageTier;
  tags?: string[];
  unmodeledParts?: string[];
  assumptionIds?: string[];
}

function buildRelicModel(relic: Relic, rank: number): RelicModel {
  const out: RelicModel = { modeled: false, rules: [], rank };
  const stat = STAT_WORD[(relic.statBonus || '').toLowerCase()];
  if (stat) {
    out.statBonus = stat;
    out.modeled = true;
    out.rules.push(`+${(SIM_CONSTANTS.relicStatPctPerRank * rank * 100).toFixed(1)}% ${stat} (0.1%/rank)`);
  }
  const ir = parseRelicIR(relic, rank);
  attachIr(out, ir);
  // The relic stat bonus is itself a modeled passive primitive even when no rank line is unlocked.
  if (stat) {
    out.modeled = true;
    if (!out.tier || out.tier === 'unmodeled') out.tier = 'exact';
  }
  return out;
}

/** Best-effort label for unmodeled text (shown in the coverage list). */
export function summarizeIgnoredText(text: string): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > 110 ? `${t.slice(0, 107)}...` : t;
}

/** Generic parser for card tier effects; returns modeled passive lines plus full IR. */
function buildGenericText(name: string, text: string): {
  modeled: boolean;
  rules: string[];
  ignored?: string;
  passive: BasePassiveModel;
  ir?: EffectIR;
  coverage?: EffectIRSummary;
  tier?: CoverageTier;
  tags?: string[];
  unmodeledParts?: string[];
  assumptionIds?: string[];
} {
  const model = newBasePassive(name);
  parseGenericPassives(model, text);
  const ir = parseCardTierIR(name, text);
  attachIr(model, ir);
  return {
    modeled: model.modeled,
    rules: model.rules,
    ignored: model.ignored,
    passive: model,
    ir,
    coverage: model.coverage,
    tier: model.tier,
    tags: model.tags,
    unmodeledParts: model.unmodeledParts,
    assumptionIds: model.assumptionIds,
  };
}

export { CLASS_PRIMARY_STAT };


/* -------------------------------------------------------------------------- */
/* Memoized public analyzers (effect text is static per snapshot)             */
/* -------------------------------------------------------------------------- */

const traitCache = new Map<string, TraitModel>();
const perkCache = new Map<string, PerkModel>();
const spellCache = new Map<string, SpellModel>();
const artModCache = new Map<string, ArtifactModModel>();
const gemPropCache = new Map<string, GemPropModel>();
const relicCache = new Map<string, RelicModel>();
const genericCache = new Map<string, ReturnType<typeof buildGenericText>>();

export function analyzeTrait(trait: Trait): TraitModel {
  const key = trait.id || trait.name;
  let v = traitCache.get(key);
  if (!v) { v = buildTraitModel(trait); traitCache.set(key, v); }
  return v;
}

export function analyzePerk(perk: Perk, rank: number): PerkModel {
  const key = `${perk.id || perk.name}|${rank}`;
  let v = perkCache.get(key);
  if (!v) { v = buildPerkModel(perk, rank); perkCache.set(key, v); }
  return v;
}

export function analyzeSpell(spell: Spell): SpellModel {
  const key = spell.id || spell.name;
  let v = spellCache.get(key);
  if (!v) { v = buildSpellModel(spell); spellCache.set(key, v); }
  return v;
}

export function analyzeArtifactMod(mod: ArtifactMod): ArtifactModModel {
  const key = mod.id || mod.name;
  let v = artModCache.get(key);
  if (!v) { v = buildArtifactModModel(mod); artModCache.set(key, v); }
  return v;
}

export function analyzeGemProp(prop: GemProp, tier = 1): GemPropModel {
  const normalizedTier = Math.max(1, Math.min(15, Math.round(Number.isFinite(tier) ? tier : 1)));
  const key = `${prop.id || prop.name}|${normalizedTier}`;
  let v = gemPropCache.get(key);
  if (!v) { v = buildGemPropModel(prop, normalizedTier); gemPropCache.set(key, v); }
  return v;
}

export function analyzeRelic(relic: Relic, rank: number): RelicModel {
  const key = `${relic.id || relic.name}|${rank}`;
  let v = relicCache.get(key);
  if (!v) { v = buildRelicModel(relic, rank); relicCache.set(key, v); }
  return v;
}

export function analyzeGenericText(name: string, text: string): ReturnType<typeof buildGenericText> {
  const key = `${name}|${text}`;
  let v = genericCache.get(key);
  if (!v) { v = buildGenericText(name, text); genericCache.set(key, v); }
  return v;
}

/**
 * Spell taxonomy: memoized, provenance-aware spell facts derived from the
 * effect IR (`analyzeSpell`), curated spell tags and narrow keyword fallbacks.
 *
 * Design rules:
 * - IR actions are the primary source of executable mechanics.
 * - Curated data tags are unioned in (provenance `tag`) so tag-only spell
 *   entries (for example `stat_change` spells the parser only partially
 *   models, or status application tags the parser did not emit an action for)
 *   never disappear from filters. Unmodeled text is still surfaced through
 *   coverage facts — tag facts never turn unmodeled behavior into exact.
 * - Keywords only fill narrow, explicitly listed gaps and are recorded with
 *   provenance `keyword`.
 */
import type { Spell } from '../types';
import { SPELL_TIERS } from './assumptions';
import { analyzeSpell, type SpellModel } from './effects';
import type { EffectAction, TargetKind, TargetSelector } from './ir';
import {
  BUFF_STATUS_IDS,
  DEBUFF_STATUS_IDS,
  normalizeStatusId,
  type StatusId,
} from './statusRegistry';

export type FactSource = 'ir' | 'tag' | 'keyword';

export const SPELL_CONCEPTS = [
  'damage',
  'aoe',
  'single-target',
  'chain',
  'ally-heal',
  'harmful-heal',
  'buff',
  'debuff',
  'control',
  'hard-control',
  'barrier',
  'cleanse',
  'dispel',
  'resurrect',
  'stat-buff',
  'stat-debuff',
  'stat-steal',
  'minions',
  'timeline',
  'extra-action',
  'extra-cast',
  'extra-attack',
  'charges',
  'arcane',
  'kill',
  'copy-buff',
  'steal-buff',
  'cannot-cast-manually',
  'auto-cast-only',
  'ultimate',
  'special',
  'special-scaling',
] as const;

export type SpellConcept = (typeof SPELL_CONCEPTS)[number];

export type SpellRoleId =
  | 'damage'
  | 'aoe'
  | 'heal'
  | 'buff'
  | 'debuff'
  | 'control'
  | 'barrier'
  | 'cleanse'
  | 'dispel'
  | 'resurrect'
  | 'stats'
  | 'minions'
  | 'timeline'
  | 'extra-action'
  | 'charges'
  | 'arcane'
  | 'kill';

export const SPELL_ROLE_IDS: readonly SpellRoleId[] = [
  'damage', 'aoe', 'heal', 'buff', 'debuff', 'control', 'barrier', 'cleanse',
  'dispel', 'resurrect', 'stats', 'minions', 'timeline', 'extra-action', 'charges',
  'arcane', 'kill',
];

export const SPELL_ROLE_LABELS: Record<SpellRoleId, string> = {
  damage: 'Damage',
  aoe: 'AoE',
  heal: 'Heal',
  buff: 'Buff',
  debuff: 'Debuff',
  control: 'Control',
  barrier: 'Barrier',
  cleanse: 'Cleanse',
  dispel: 'Dispel',
  resurrect: 'Resurrect',
  stats: 'Stats',
  minions: 'Minions',
  timeline: 'Timeline',
  'extra-action': 'Extra action',
  charges: 'Charges',
  arcane: 'Arcane',
  kill: 'Kill',
};

export type ChargesBand = 'low' | 'mid' | 'high' | 'unknown';

export const SPELL_SOURCE_KIND_LABELS: Record<string, string> = {
  starter: 'Starter',
  godShop: 'God Shop',
  guild: 'Guild',
  arena: 'Arena',
  falseGod: 'False God',
  inscription: 'Inscription',
  special: 'Special',
};

export const SPELL_SOURCE_KINDS_ORDER = [
  'starter', 'godShop', 'guild', 'arena', 'falseGod', 'inscription', 'special',
] as const;

export const SPELL_DAMAGE_TIER_KEYS = ['small', 'moderate', 'large', 'massive', 'devastating'] as const;
export type SpellDamageTierKey = (typeof SPELL_DAMAGE_TIER_KEYS)[number];

export const SPELL_DAMAGE_TIER_LABELS: Record<SpellDamageTierKey, string> = {
  small: 'Small',
  moderate: 'Moderate',
  large: 'Large',
  massive: 'Massive',
  devastating: 'Devastating',
};

export interface SpellTargeting {
  allEnemies: boolean;
  allAllies: boolean;
  allCreatures: boolean;
  self: boolean;
  randomEnemy: boolean;
  randomAlly: boolean;
  randomAny: boolean;
  deadAlly: boolean;
  singleEnemy: boolean;
  singleAlly: boolean;
  adjacent: boolean;
}

export interface SpellCoverageFacts {
  tier: 'exact' | 'approx' | 'unmodeled';
  exact: number;
  approx: number;
  unmodeled: number;
  total: number;
  hasExact: boolean;
  hasApprox: boolean;
  hasUnmodeled: boolean;
}

export interface SpellStatusFact {
  status: StatusId;
  sources: FactSource[];
}

export interface SpellFacts {
  id: string;
  name: string;
  klass: string;
  charges: number | null;
  chargesBand: ChargesBand;
  isNew2_0: boolean;
  concepts: Record<SpellConcept, boolean>;
  provenance: Partial<Record<SpellConcept, FactSource[]>>;
  roles: SpellRoleId[];
  damageTier: number;
  damageTierKey: SpellDamageTierKey | 'special' | null;
  damageTierLabel: string;
  specialScaling: boolean;
  targeting: SpellTargeting;
  coverage: SpellCoverageFacts;
  kind: string | null;
  ultimate: boolean;
  autoCastOnly: boolean;
  cannotCastManually: boolean;
  statusesApplied: SpellStatusFact[];
  statusesRemoved: SpellStatusFact[];
  randomStatusPools: Array<'buff' | 'debuff' | 'status' | 'all'>;
  sourceKinds: string[];
  searchText: string;
}

const BUFF_SET = new Set<string>(BUFF_STATUS_IDS);
const DEBUFF_SET = new Set<string>(DEBUFF_STATUS_IDS);

/** Soft and hard control statuses (hard control removes a creature's agency). */
export const CONTROL_STATUS_IDS: readonly StatusId[] = [
  'frozen', 'sleeping', 'silenced', 'scorned', 'confused', 'feared', 'snared', 'blind', 'stone', 'weak', 'vulnerable', 'taunting',
];
export const HARD_CONTROL_STATUS_IDS: readonly StatusId[] = [
  'frozen', 'sleeping', 'silenced', 'scorned', 'confused', 'feared',
];
const CONTROL_SET = new Set<string>(CONTROL_STATUS_IDS);
const HARD_CONTROL_SET = new Set<string>(HARD_CONTROL_STATUS_IDS);

const TIER_RANK: Record<string, number> = {
  small: 1, moderate: 2, large: 3, massive: 4, devastating: 5,
};
const RANK_TIER: Record<number, SpellDamageTierKey> = {
  1: 'small', 2: 'moderate', 3: 'large', 4: 'massive', 5: 'devastating',
};

function tagList(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  return values
    .filter((v): v is string => typeof v === 'string')
    .map((v) => v.trim())
    .filter(Boolean);
}

function emptyConcepts(): Record<SpellConcept, boolean> {
  const out = {} as Record<SpellConcept, boolean>;
  for (const key of SPELL_CONCEPTS) out[key] = false;
  return out;
}

function isEnemyKind(kind: TargetKind | undefined): boolean {
  return kind === 'allEnemies' || kind === 'randomEnemy' || kind === 'adjacentEnemies'
    || kind === 'deadEnemy' || kind === 'attacker';
}
function isAllyKind(kind: TargetKind | undefined): boolean {
  return kind === 'self' || kind === 'allAllies' || kind === 'randomAlly' || kind === 'deadAlly'
    || kind === 'adjacentAllies' || kind === 'minion' || kind === 'sourceOwner';
}

type Side = 'enemy' | 'ally' | 'both' | 'unknown';

function tagSide(tagTargets: string[]): Side {
  let enemy = false;
  let ally = false;
  for (const raw of tagTargets) {
    const t = raw.toLowerCase();
    if (t === 'enemies' || t === 'random_enemy' || t === 'enemy' || t === 'adjacent_enemies') enemy = true;
    if (t === 'allies' || t === 'caster' || t === 'random_ally' || t === 'ally' || t === 'adjacent_allies') ally = true;
  }
  if (enemy && ally) return 'both';
  if (enemy) return 'enemy';
  if (ally) return 'ally';
  return 'unknown';
}

function sideFor(
  action: EffectAction,
  clauseTarget: TargetSelector | undefined,
  tagTargets: string[],
  fallback: 'enemy' | 'ally',
): Side {
  const kinds = [action.targetOverride?.kind, clauseTarget?.kind].filter(Boolean) as TargetKind[];
  if (kinds.includes('allCreatures')) return 'both';
  const enemy = kinds.some(isEnemyKind);
  const ally = kinds.some(isAllyKind);
  if (enemy && ally) return 'both';
  if (enemy) return 'enemy';
  if (ally) return 'ally';
  const fromTags = tagSide(tagTargets);
  if (fromTags !== 'unknown') return fromTags;
  return fallback;
}

function damageTierOfAction(action: Extract<EffectAction, { type: 'dealDamage' }>): SpellDamageTierKey | null {
  for (const tag of action.tags ?? []) {
    const key = String(tag).toLowerCase();
    if (key in TIER_RANK) return key as SpellDamageTierKey;
  }
  const formula = action.amount.formula ?? '';
  const fm = /\b(small|moderate|large|massive|devastating)\b/i.exec(formula);
  if (fm) return fm[1].toLowerCase() as SpellDamageTierKey;
  if (action.amount.scaling === 'stat' && (action.amount.stat ?? 'intelligence') === 'intelligence') {
    const tier = SPELL_TIERS.find((t) => Math.abs(t.potency - action.amount.value) < 0.001);
    if (tier) return tier.key as SpellDamageTierKey;
  }
  return null;
}

function isStandardSpellDamage(action: Extract<EffectAction, { type: 'dealDamage' }>): boolean {
  if (action.amount.scaling !== 'stat') return false;
  if (action.amount.stat !== 'intelligence') return false;
  // Bounce / multi-hit derivatives of a qualitative tier are still standard spell damage.
  if (/\bspell damage\b/i.test(action.amount.formula ?? '')) return true;
  return SPELL_TIERS.some((t) => Math.abs(t.potency - action.amount.value) < 0.001);
}

function isNoiseDefaultDamage(action: Extract<EffectAction, { type: 'dealDamage' }>): boolean {
  const formula = action.amount.formula ?? '';
  return /default damage|unstated damage/i.test(formula);
}

function classifyStatText(text: string, mark: (concept: SpellConcept) => void): void {
  const lower = text.toLowerCase();
  const steal = /\bsteals?\b[^.]*\b(?:stat|stats|attack|intelligence|defense|speed|health)\b/.test(lower)
    || /\bsteals?\s+(?:\d+(?:\.\d+)?%\s+)?(?:of\s+)?(?:the target's|its|their)?\s*(?:highest|lowest)?\s*stat\b/.test(lower);
  if (steal) mark('stat-steal');
  const gain = /\b(?:gain(?:s|ed|ing)?|increases?|increased|gets?|adds?|raise[sd]?|boost(?:s|ed)?|equal to|averaged|maximum health equal)\b/.test(lower);
  const loss = /\b(?:lose[sd]?|losing|lost|reduces?|reduced|decreases?|lower(?:s|ed)?|inverted|set to (?:its |their )?minimum|sacrifices?)\b/.test(lower);
  if (loss) mark('stat-debuff');
  if (gain && !loss) mark('stat-buff');
  if (gain && loss) {
    mark('stat-buff');
    mark('stat-debuff');
  }
  if (!gain && !loss && !steal) mark('stat-buff');
}

function coverageFacts(model: SpellModel): SpellCoverageFacts {
  const c = model.coverage;
  const tier = (c?.tier ?? model.tier ?? (model.modeled ? 'approx' : 'unmodeled')) as SpellCoverageFacts['tier'];
  const exact = c?.exact ?? 0;
  const approx = c?.approx ?? 0;
  const unmodeled = c?.unmodeled ?? 0;
  return {
    tier,
    exact,
    approx,
    unmodeled,
    total: c?.totalClauses ?? 0,
    hasExact: exact > 0,
    hasApprox: approx > 0,
    hasUnmodeled: unmodeled > 0 || tier === 'unmodeled',
  };
}

/** Derive memoized taxonomy facts for one spell. */
export function spellFacts(spell: Spell): SpellFacts {
  const cached = spellFactCache.get(spell);
  if (cached) return cached;

  const model = analyzeSpell(spell);
  const ir = model.ir;
  const text = (spell.text ?? '').trim();
  const tags = spell.tags ?? {};
  const verbs = tagList(tags.verbs).map((v) => v.toLowerCase());
  const tagTargets = tagList(tags.targets).map((v) => v.toLowerCase());
  const statusInteractions = tagList(tags.statusInteractions);

  const concepts = emptyConcepts();
  const provenance: Partial<Record<SpellConcept, FactSource[]>> = {};
  const mark = (concept: SpellConcept, source: FactSource): void => {
    concepts[concept] = true;
    const list = provenance[concept] ?? (provenance[concept] = []);
    if (!list.includes(source)) list.push(source);
  };
  const mirrorSources = (concept: SpellConcept, from: SpellConcept[]): void => {
    for (const src of from) {
      if (concepts[src]) for (const s of provenance[src] ?? []) mark(concept, s);
    }
  };

  const statusSources = new Map<StatusId, Set<FactSource>>();
  const removedSources = new Map<StatusId, Set<FactSource>>();
  const markStatusApplied = (status: StatusId, source: FactSource): void => {
    let set = statusSources.get(status);
    if (!set) { set = new Set(); statusSources.set(status, set); }
    set.add(source);
    if (BUFF_SET.has(status)) {
      mark('buff', source);
      if (status === 'barrier') mark('barrier', source);
      if (status === 'arcane') mark('arcane', source);
    }
    if (DEBUFF_SET.has(status)) {
      mark('debuff', source);
      if (CONTROL_SET.has(status)) {
        mark('control', source);
        if (HARD_CONTROL_SET.has(status)) mark('hard-control', source);
      }
    }
  };
  const markStatusRemoved = (status: StatusId, source: FactSource): void => {
    let set = removedSources.get(status);
    if (!set) { set = new Set(); removedSources.set(status, set); }
    set.add(source);
  };

  const targeting: SpellTargeting = {
    allEnemies: false,
    allAllies: false,
    allCreatures: false,
    self: false,
    randomEnemy: false,
    randomAlly: false,
    randomAny: false,
    deadAlly: false,
    singleEnemy: false,
    singleAlly: false,
    adjacent: false,
  };
  const targetSourceSet = new Set<FactSource>();
  let irAllEnemies = false;
  let irAllAllies = false;
  let irAllCreatures = false;
  let irSelf = false;
  let irRandomEnemy = false;
  let irRandomAlly = false;
  let irDeadAlly = false;

  const applyTargetKind = (kind: TargetKind | undefined, source: FactSource): void => {
    if (!kind) return;
    if (kind === 'allEnemies') { targeting.allEnemies = true; targetSourceSet.add(source); if (source === 'ir') irAllEnemies = true; }
    else if (kind === 'allAllies') { targeting.allAllies = true; targetSourceSet.add(source); if (source === 'ir') irAllAllies = true; }
    else if (kind === 'allCreatures') { targeting.allCreatures = true; targetSourceSet.add(source); if (source === 'ir') irAllCreatures = true; }
    else if (kind === 'self') { targeting.self = true; if (source === 'ir') irSelf = true; }
    else if (kind === 'randomEnemy') { targeting.randomEnemy = true; if (source === 'ir') irRandomEnemy = true; }
    else if (kind === 'randomAlly') { targeting.randomAlly = true; if (source === 'ir') irRandomAlly = true; }
    else if (kind === 'deadAlly') { targeting.deadAlly = true; if (source === 'ir') irDeadAlly = true; }
    else if (kind === 'deadEnemy') { targeting.deadAlly = false; }
    else if (kind === 'adjacentEnemies' || kind === 'adjacentAllies' || kind === 'adjacentAny') targeting.adjacent = true;
  };

  const spellDamageActions: Array<Extract<EffectAction, { type: 'dealDamage' }>> = [];
  const randomStatusPools: Array<'buff' | 'debuff' | 'status' | 'all'> = [];
  let damageTierRank = 0;
  let extraTurn = false;
  let specialRule = false;
  const cannotCastManuallyText = /\bcannot be cast manually\b/i.test(text);

  const TARGETING_ACTIONS = new Set<string>([
    'dealDamage', 'attack', 'extraAttack', 'heal', 'applyStatus', 'applyRandomStatus',
    'removeStatus', 'modifyStats', 'grantBarrier', 'gainShield', 'resurrect', 'kill',
    'summonMinion', 'addMinionStack', 'removeMinion', 'moveTimeline', 'modifyCharges',
    'copyBuff', 'grantAbility', 'grantTrait', 'castSpell', 'extraCast', 'provoke',
  ]);

  if (ir) {
    for (const clause of ir.clauses) {
      for (const action of clause.actions) {
        if (TARGETING_ACTIONS.has(action.type) && !(action.type === 'dealDamage' && action.tags?.includes('bounce'))) {
          applyTargetKind(action.targetOverride?.kind ?? clause.target?.kind, 'ir');
        }
        switch (action.type) {
          case 'dealDamage': {
            mark('damage', 'ir');
            const tier = damageTierOfAction(action);
            if (tier) damageTierRank = Math.max(damageTierRank, TIER_RANK[tier] ?? 0);
            if (action.damageKind === 'spell') spellDamageActions.push(action);
            break;
          }
          case 'attack':
          case 'extraAttack': {
            mark('damage', 'ir');
            mark('extra-attack', 'ir');
            break;
          }
          case 'extraCast': {
            mark('extra-cast', 'ir');
            break;
          }
          case 'castSpell': {
            if (!cannotCastManuallyText) mark('extra-cast', 'ir');
            break;
          }
          case 'extraTurn': {
            extraTurn = true;
            break;
          }
          case 'heal': {
            const side = sideFor(action, clause.target, tagTargets, 'ally');
            if (side === 'enemy') mark('harmful-heal', 'ir');
            else if (side === 'both') { mark('ally-heal', 'ir'); mark('harmful-heal', 'ir'); }
            else mark('ally-heal', 'ir');
            break;
          }
          case 'applyStatus': {
            markStatusApplied(action.status, 'ir');
            break;
          }
          case 'applyRandomStatus': {
            if (!['buff', 'debuff', 'status', 'all'].includes(action.pool)) break;
            if (!randomStatusPools.includes(action.pool)) randomStatusPools.push(action.pool);
            if (action.pool === 'buff' || action.pool === 'all') mark('buff', 'ir');
            if (action.pool === 'debuff' || action.pool === 'all') mark('debuff', 'ir');
            break;
          }
          case 'removeStatus': {
            const list = action.statuses ?? [];
            for (const st of list) markStatusRemoved(st, 'ir');
            if (action.mode === 'cleanse') mark('cleanse', 'ir');
            else if (action.mode === 'dispel') mark('dispel', 'ir');
            else if (action.mode === 'remove' || action.mode === 'expire') {
              if (action.kind === 'debuff') mark('cleanse', 'ir');
              else if (action.kind === 'buff') mark('dispel', 'ir');
              else if (list.length) {
                if (list.some((st) => DEBUFF_SET.has(st))) mark('cleanse', 'ir');
                if (list.some((st) => BUFF_SET.has(st))) mark('dispel', 'ir');
              }
            } else if (action.mode === 'steal' && action.kind !== 'debuff') {
              mark('steal-buff', 'ir');
            }
            break;
          }
          case 'modifyStats': {
            const op = action.operation;
            const side = sideFor(action, clause.target, tagTargets, op === 'subtract' ? 'enemy' : 'ally');
            if (op === 'steal') {
              mark('stat-steal', 'ir');
            } else if (op === 'subtract') {
              mark('stat-debuff', 'ir');
            } else if (side === 'enemy') {
              mark('stat-debuff', 'ir');
            } else if (side === 'both') {
              mark('stat-buff', 'ir');
              mark('stat-debuff', 'ir');
            } else {
              mark('stat-buff', 'ir');
            }
            break;
          }
          case 'grantBarrier': {
            mark('barrier', 'ir');
            markStatusApplied('barrier', 'ir');
            break;
          }
          case 'resurrect': {
            mark('resurrect', 'ir');
            const side = sideFor(action, clause.target, tagTargets, 'ally');
            if (side !== 'enemy') targeting.deadAlly = true;
            if (side === 'enemy') targeting.randomEnemy = targeting.randomEnemy || action.targetOverride?.kind === 'randomEnemy';
            break;
          }
          case 'kill': {
            mark('kill', 'ir');
            break;
          }
          case 'summonMinion':
          case 'addMinionStack':
          case 'removeMinion': {
            mark('minions', 'ir');
            break;
          }
          case 'grantAbility': {
            if (action.ability === 'minion') mark('minions', 'ir');
            break;
          }
          case 'moveTimeline': {
            mark('timeline', 'ir');
            break;
          }
          case 'modifyCharges': {
            if (action.mode === 'gain' || action.mode === 'refill' || action.mode === 'set') mark('charges', 'ir');
            break;
          }
          case 'copyBuff': {
            if (action.mode === 'steal') {
              if (action.kind !== 'debuff') mark('steal-buff', 'ir');
            } else if (action.kind !== 'debuff') {
              mark('copy-buff', 'ir');
            }
            break;
          }
          case 'modifyRule': {
            // Only explicit stat-basis rules indicate special damage scaling; generic
            // conditional damage modifiers ("damage is increased by ...") stay ordinary.
            if (action.rule === 'spellDamage' && /^damageBasis/i.test(action.limitCategory ?? '')) {
              specialRule = true;
            }
            break;
          }
          case 'provoke': {
            mark('control', 'ir');
            break;
          }
          case 'negate': {
            if (action.what === 'action') {
              mark('control', 'ir');
              mark('hard-control', 'ir');
            }
            break;
          }
          default:
            break;
        }
      }
    }
  }

  // Curated target tags.
  for (const t of tagTargets) {
    switch (t) {
      case 'enemies': applyTargetKind('allEnemies', 'tag'); break;
      case 'allies': applyTargetKind('allAllies', 'tag'); break;
      case 'caster': applyTargetKind('self', 'tag'); break;
      case 'random_enemy': applyTargetKind('randomEnemy', 'tag'); break;
      case 'random_ally': applyTargetKind('randomAlly', 'tag'); break;
      case 'random_any': targeting.randomAny = true; targeting.randomEnemy = true; targeting.randomAlly = true; break;
      case 'adjacent_any':
      case 'adjacent_enemies':
      case 'adjacent_allies': targeting.adjacent = true; break;
      case 'enemy': targeting.singleEnemy = true; break;
      case 'ally': targeting.singleAlly = true; break;
      default: break;
    }
  }

  // Curated status interactions (tag union; fixes parser status gaps).
  for (const entry of statusInteractions) {
    const [rawStatus, rawVerb] = entry.split('|');
    const verb = (rawVerb ?? '').trim().toLowerCase();
    const statusId = normalizeStatusId((rawStatus ?? '').trim());
    if (!statusId) continue;
    if (verb === 'inflicts' || verb === 'grants') {
      markStatusApplied(statusId, 'tag');
    } else if (verb === 'removes') {
      markStatusRemoved(statusId, 'tag');
      if (DEBUFF_SET.has(statusId)) mark('cleanse', 'tag');
      else if (BUFF_SET.has(statusId)) mark('dispel', 'tag');
    } else if (verb === 'detonates') {
      mark('damage', 'tag');
    } else if (verb === 'steals' && BUFF_SET.has(statusId)) {
      mark('steal-buff', 'tag');
    }
  }

  // Curated verbs (tag union).
  const verbSet = new Set(verbs);
  for (const verb of verbs) {
    switch (verb) {
      case 'deal_damage':
        mark('damage', 'tag');
        break;
      case 'heal': {
        if (concepts['ally-heal']) mark('ally-heal', 'tag');
        else if (concepts['harmful-heal']) mark('harmful-heal', 'tag');
        else {
          const side = tagSide(tagTargets);
          if (side === 'enemy') mark('harmful-heal', 'tag');
          else mark('ally-heal', 'tag');
        }
        break;
      }
      case 'stat_change': {
        // Tag-only stat spells: classify direction from text and record tag provenance.
        const markedBefore = new Set<SpellConcept>();
        classifyStatText(text, (c) => { markedBefore.add(c); mark(c, 'tag'); });
        for (const c of markedBefore) mark(c, 'keyword');
        if (markedBefore.size === 0 && !concepts['stat-steal']) {
          mark('stat-buff', 'tag');
        }
        break;
      }
      case 'resurrect': mark('resurrect', 'tag'); break;
      case 'kill': mark('kill', 'tag'); break;
      case 'summon_minion':
      case 'minion_modifier':
        mark('minions', 'tag');
        break;
      case 'timeline_move': mark('timeline', 'tag'); break;
      case 'gain_charges': mark('charges', 'tag'); break;
      case 'prevent_action':
        mark('control', 'tag');
        mark('hard-control', 'tag');
        break;
      case 'extra_turn': extraTurn = true; break;
      case 'attack':
        mark('damage', 'tag');
        mark('extra-attack', 'tag');
        break;
      case 'cast':
        if (!cannotCastManuallyText) mark('extra-cast', 'tag');
        break;
      default:
        break;
    }
  }
  if (verbSet.has('stat_change')) {
    for (const c of ['stat-buff', 'stat-debuff', 'stat-steal'] as const) {
      if (concepts[c]) mark(c, 'tag');
    }
  }

  // ---- Narrow keyword fallbacks ------------------------------------------------
  const lower = text.toLowerCase();

  if (!concepts.damage
    && /\b(?:takes?|deals?|inflicts?)\s+(?:a\s+|an\s+)?(?:small|moderate|large|massive|devastating)\s+amount\s+of\s+damage\b|\b(?:take|deal|inflict)[s]?\s+damage\s+equal\s+to\b/i.test(text)
    && !/\babsorbs?\b[^.]*\bdamage\b/i.test(text)) {
    mark('damage', 'keyword');
  }
  if (!concepts.buff && /\brandom buff\b/i.test(text)) mark('buff', 'keyword');
  if (!concepts.debuff && /\brandom debuff\b/i.test(text)) mark('debuff', 'keyword');

  // Targeting keyword fallbacks only where IR/tag evidence did not already decide them.
  if (!targeting.allEnemies && /\b(?:all enemies|each enemy|each other enemy|enemies take|enemies are|enemies have|enemies with|enemies each|enemies gain|enemies lose|afflicts? (?:all|each) enem)/i.test(text)) {
    applyTargetKind('allEnemies', 'keyword');
  }
  if (!targeting.allAllies && /\b(?:your creatures|all allies)\b/i.test(text)) {
    applyTargetKind('allAllies', 'keyword');
  }
  if (!targeting.self && /\b(?:caster|this creature)\b[^.]*\b(?:gains?|recovers?|is healed|loses)\b/i.test(text)) {
    applyTargetKind('self', 'keyword');
  }
  if (!targeting.randomEnemy && /\brandom(?:ly)?\s+(?:an?\s+)?(?:enemy|enemies)\b/i.test(text)) {
    applyTargetKind('randomEnemy', 'keyword');
  }
  if (!targeting.randomAlly && /\brandom ally\b/i.test(text)) {
    applyTargetKind('randomAlly', 'keyword');
  }
  if (!targeting.deadAlly && /\b(?:dead allies?|ally is dead|resurrect|revive)\b/i.test(text)) {
    targeting.deadAlly = true;
  }

  if (!concepts.chain && /\bbounces?\s+to\b/i.test(text)) mark('chain', 'keyword');

  if (!concepts['ally-heal'] && !concepts['harmful-heal']
    && /\b(?:recover(?:s|ed|ing)?|heal(?:s|ed|ing)?|restore(?:s|d)?)\b[^.]*\b(?:health|hp)\b/i.test(text)) {
    const side = tagSide(tagTargets);
    const harmful = side === 'enemy' || /\benemies\b[^.]*\b(?:recover|heal)/i.test(text);
    mark(harmful ? 'harmful-heal' : 'ally-heal', 'keyword');
  }

  if (!concepts.barrier
    && /\b(?:gains?|grants?|receives?|gets?)\s+(?:a\s+|an\s+)?Barrier\b|\bBarrier\b[^.]*\babsorbs\b|\b(?:its|their|the|target's)\s+Barrier\b[^.]*\b(?:strength|potency|explodes|shatters)\b/i.test(text)) {
    mark('barrier', 'keyword');
  }

  if (!concepts.arcane && /\bArcane\b/.test(text)) mark('arcane', 'keyword');

  if (!concepts.control && /\b(?:cannot act|unable to act|lose[sd]? (?:its|their|a) turn|prevent(?:s)? [^.]* from (?:acting|attacking|casting)|stun(?:s|ned)?|petrif(?:y|ied))\b/i.test(text)) {
    mark('control', 'keyword');
    mark('hard-control', 'keyword');
  }

  if (!concepts.cleanse
    && /\bdebuffs?\b[^.]*\b(?:are|is)?\s*(?:removed|cleansed)\b|\bremoves?\s+(?:a\s+|one\s+|all\s+|up to \w+\s+)?(?:of\s+)?(?:the\s+|its\s+|target's\s+)?debuffs?\b|\bcleanses?\b/i.test(text)) {
    mark('cleanse', 'keyword');
  }
  if (!concepts.dispel
    && /\bbuffs?\b[^.]*\b(?:are|is)?\s*(?:removed|stolen|converted to random debuffs?)\b|\bremoves?\s+(?:all\s+|the\s+|its\s+|target's\s+|enemies'?\s+)?buffs?\b|\bdispels?\b/i.test(text)) {
    mark('dispel', 'keyword');
  }

  if (!concepts.resurrect && /\b(?:resurrect(?:s|ed|ing|ion)?|revives?|revived|reborn)\b/i.test(text)) mark('resurrect', 'keyword');
  if (!concepts.kill && /\bkill(?:s|ed|ing)?\b/i.test(text)) mark('kill', 'keyword');
  if (!concepts.minions && /\b(?:minions?|summon(?:s|ed|ing)?)\b/i.test(text)) mark('minions', 'keyword');
  if (!concepts.timeline && /\btimeline\b/i.test(text)) mark('timeline', 'keyword');

  if (!concepts.charges
    && (verbSet.has('gain_charges')
      || /\b(?:gains?|recovers?|regenerates?|refills?|restores?)\b[^.]*\bcharges?\b|\bcharges?\b[^.]*\b(?:are\s+)?set to\b/i.test(text))) {
    if (verbSet.has('gain_charges')) mark('charges', 'tag');
    else mark('charges', 'keyword');
  }

  const copyBuffText = /\b(?:gains?|gain)\s+copies?\s+of\b[^.]*\bbuffs?\b|\bcopy\s+(?:of\s+)?(?:all\s+)?(?:the\s+)?(?:target's\s+)?buffs?\b|\bbuffs?\b[^.]*\bspread\b/i.test(text)
    || (/\bcopy\b/i.test(text) && /\bbuffs?\b/i.test(text) && !/\bdebuffs?\b/i.test(text));
  if (copyBuffText && !concepts['copy-buff']) {
    mark('copy-buff', verbSet.has('copy') ? 'tag' : 'keyword');
  }
  const stealBuffText = /\bsteals?\b[^.]*\bbuffs?\b|\bbuffs?\b[^.]*\bstolen\b|\bgains?\s+(?:(?:all|those|its|their)\s+)*buffs?\b|\btakes?\s+(?:all\s+)?(?:its|their)\s+buffs?\b/i.test(text)
    && !/\bdebuffs?\b/i.test(text);
  if (stealBuffText && !concepts['steal-buff']) {
    mark('steal-buff', verbSet.has('steal_status') ? 'tag' : 'keyword');
  }

  // A tag-only status application may still mark the general statuses; nothing else needed.

  // Spell kind metadata.
  const kindMatch = /This spell is an? ([A-Z][A-Za-z\- ]*?) Spell/i.exec(text);
  const kind = kindMatch ? kindMatch[1].trim() : null;
  if (kind) {
    mark('special', 'keyword');
    if (/ultimate/i.test(kind)) mark('ultimate', 'keyword');
  }

  // Special-scaling damage.
  const hasSpecialBasisText = /\bdamage(?:\s+dealt)?\b[^.]*\bbased on\b|\bdamage\b[^.]*\binstead of intelligence\b/i.test(text);
  const hasStandardPrimary = spellDamageActions.some(isStandardSpellDamage);
  const hasNonStandardDamage = spellDamageActions.some((a) => {
    if (isStandardSpellDamage(a)) return false;
    if (isNoiseDefaultDamage(a) && hasStandardPrimary && !hasSpecialBasisText) return false;
    return true;
  });
  const specialScaling = concepts.damage && (hasSpecialBasisText || specialRule || hasNonStandardDamage);
  if (specialScaling) {
    mark('special-scaling', 'ir');
    if (hasSpecialBasisText) mark('special-scaling', 'keyword');
    mark('special', 'ir');
    if (hasSpecialBasisText) mark('special', 'keyword');
  }

  // Auto-cast-only spells.
  if (cannotCastManuallyText) {
    mark('cannot-cast-manually', 'keyword');
    mark('auto-cast-only', 'keyword');
  } else if (/\b(?:has|with)\s+(?:a\s+)?\d+(?:\.\d+)?%\s+chance\s+to\s+(?:be\s+)?cast\s+(?:when|at|on|after)\b|\bchance\s+to\s+cast\s+(?:when|at)\b/i.test(text)) {
    mark('auto-cast-only', 'keyword');
  }

  // Extra action mirrors extra cast / extra attack / extra turn.
  if (extraTurn) {
    // Extra turns are recorded as a direct concept source when parsed from IR above.
    mark('extra-action', 'ir');
  }
  if (concepts['extra-cast'] || concepts['extra-attack'] || extraTurn) {
    if (concepts['extra-cast']) mirrorSources('extra-action', ['extra-cast']);
    if (concepts['extra-attack']) mirrorSources('extra-action', ['extra-attack']);
  }

  // AoE / single-target / chain derived from targeting + action shape.
  if (targeting.allEnemies || targeting.allAllies || targeting.allCreatures) {
    if (irAllEnemies || irAllAllies || irAllCreatures) mark('aoe', 'ir');
    if (tagTargets.includes('enemies') || tagTargets.includes('allies')) mark('aoe', 'tag');
    if (!concepts.aoe) mark('aoe', 'keyword');
  }
  if (targeting.singleEnemy === false) {
    const enemySide = concepts.damage || concepts.debuff || concepts.kill || concepts['harmful-heal'];
    if (enemySide && !targeting.allEnemies && !concepts.chain) {
      // Explicit targeted spells with an enemy effect are single-enemy targets.
      if (/\b(?:the target|target|an enemy|one enemy)\b/i.test(text)) targeting.singleEnemy = true;
    }
  }
  if (!targeting.singleAlly && !targeting.self && !targeting.allAllies && !targeting.allEnemies) {
    const allyEffect = concepts['ally-heal'] || concepts.buff || concepts.barrier || concepts.resurrect
      || concepts.cleanse || concepts['stat-buff'];
    if (allyEffect && /\b(?:the target|target|an ally|ally)\b/i.test(text)) {
      targeting.singleAlly = true;
    }
  }
  if (!concepts.aoe && !concepts.chain) {
    const single = targeting.self || targeting.singleEnemy || targeting.singleAlly
      || targeting.randomEnemy || targeting.randomAlly || targeting.deadAlly;
    if (single) {
      if (irSelf || irRandomEnemy || irRandomAlly || irDeadAlly) mark('single-target', 'ir');
      if (tagTargets.length > 0) mark('single-target', 'tag');
      if (!concepts['single-target']) mark('single-target', 'keyword');
    }
  }

  const roles = SPELL_ROLE_IDS.filter((role) => {
    switch (role) {
      case 'heal': return concepts['ally-heal'] || concepts['harmful-heal'];
      case 'stats': return concepts['stat-buff'] || concepts['stat-debuff'] || concepts['stat-steal'];
      default: return concepts[role];
    }
  });

  const coverage = coverageFacts(model);
  const charges = spell.charges ?? null;
  const chargesBand: ChargesBand = charges == null ? 'unknown' : charges <= 5 ? 'low' : charges <= 14 ? 'mid' : 'high';
  let damageTierKey: SpellDamageTierKey | 'special' | null = null;
  if (damageTierRank > 0) damageTierKey = RANK_TIER[damageTierRank] ?? null;
  else if (concepts.damage && specialScaling) damageTierKey = 'special';
  else if (concepts.damage && model.damage?.tier?.key && model.damage.tier.key in TIER_RANK) {
    damageTierKey = model.damage.tier.key as SpellDamageTierKey;
    damageTierRank = TIER_RANK[damageTierKey] ?? 0;
  }
  const damageTier = damageTierRank;
  const damageTierLabel = damageTierKey === 'special'
    ? 'Special'
    : damageTierKey ? SPELL_DAMAGE_TIER_LABELS[damageTierKey] : '';

  const sourceKinds: string[] = [];
  for (const claim of spell.acquisition ?? []) {
    const k = String(claim.kind ?? '').trim();
    if (k && !sourceKinds.includes(k)) sourceKinds.push(k);
  }
  sourceKinds.sort((a, b) => {
    const ia = SPELL_SOURCE_KINDS_ORDER.indexOf(a as typeof SPELL_SOURCE_KINDS_ORDER[number]);
    const ib = SPELL_SOURCE_KINDS_ORDER.indexOf(b as typeof SPELL_SOURCE_KINDS_ORDER[number]);
    return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib) || a.localeCompare(b);
  });

  const statusesApplied: SpellStatusFact[] = [...statusSources.entries()].map(([status, sources]) => ({
    status,
    sources: [...sources],
  }));
  const statusesRemoved: SpellStatusFact[] = [...removedSources.entries()].map(([status, sources]) => ({
    status,
    sources: [...sources],
  }));

  const searchParts: string[] = [
    spell.name, spell.klass, text,
    kind ?? '',
    ...roles.map((r) => `${r} ${SPELL_ROLE_LABELS[r]}`),
    ...SPELL_CONCEPTS.filter((c) => concepts[c]),
    ...statusesApplied.map((s) => s.status),
    ...sourceKinds.map((k) => `${k} ${SPELL_SOURCE_KIND_LABELS[k] ?? ''}`),
    coverage.tier, chargesBand, 'charges',
    damageTierLabel,
    specialScaling ? 'special scaling' : '',
    concepts['auto-cast-only'] ? 'auto-cast only' : '',
  ];

  const facts: SpellFacts = {
    id: spell.id,
    name: spell.name,
    klass: spell.klass,
    charges,
    chargesBand,
    isNew2_0: spell.isNew2_0 === true,
    concepts,
    provenance,
    roles,
    damageTier,
    damageTierKey,
    damageTierLabel,
    specialScaling,
    targeting,
    coverage,
    kind,
    ultimate: concepts.ultimate,
    autoCastOnly: concepts['auto-cast-only'],
    cannotCastManually: concepts['cannot-cast-manually'],
    statusesApplied,
    statusesRemoved,
    randomStatusPools,
    sourceKinds,
    searchText: searchParts.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim(),
  };

  spellFactCache.set(spell, facts);
  return facts;
}

const spellFactCache = new WeakMap<Spell, SpellFacts>();

/** Alias kept for callers that read `getSpellFacts`. */
export const getSpellFacts = spellFacts;

export function hasSpellConcept(facts: SpellFacts, concept: SpellConcept): boolean {
  return facts.concepts[concept] === true;
}

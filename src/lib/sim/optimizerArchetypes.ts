import type { AppData, Creature, DataIndexes, Trait } from '../types';
import { analyzeTrait, effectTagsOf } from './effects';
import type { CoverageTier } from './ir';
import { BUFF_STATUS_IDS, DEBUFF_STATUS_IDS, normalizeStatusId } from './statusRegistry';

/**
 * Tag-driven archetype pools. Built from parsed EffectIR tags/actions/conditions AND the
 * curated data tags on traits (triggers, verbs, targets, conditions, status interactions),
 * with a narrow text fallback for mechanics the IR intentionally leaves unmodeled.
 */
export const ARCHETYPE_IDS = [
  'dodge',
  'on-dodge',
  'confusion',
  'control',
  'crit',
  'support',
  'healing',
  'minions',
  'barrier',
  'reflect',
  'stat-steal',
  'extra-actions',
  'timeline',
  'resurrect',
] as const;

export type ArchetypeId = (typeof ARCHETYPE_IDS)[number];

export interface ArchetypeDef {
  id: ArchetypeId;
  label: string;
  shortLabel: string;
  description: string;
  tags: string[];
}

export const ARCHETYPE_DEFS: readonly ArchetypeDef[] = [
  {
    id: 'dodge',
    label: 'Dodge / Evasion',
    shortLabel: 'Dodge',
    description: 'Creatures whose innate trait grants dodge/evasion chances or triggers Agile/Invisible evasion.',
    tags: ['dodge', 'evasion', 'agile', 'invisible'],
  },
  {
    id: 'on-dodge',
    label: 'On-dodge',
    shortLabel: 'On-dodge',
    description: 'Creatures with after-dodge triggers: counters, casts, buffs or enemy punishments when an ally dodges.',
    tags: ['after_dodge', 'trigger'],
  },
  {
    id: 'confusion',
    label: 'Confusion & Chaos',
    shortLabel: 'Confusion',
    description: 'Creatures that afflict or exploit Confusion, redirect attacks, or reference Chaos/confusion mechanics.',
    tags: ['confused', 'redirect', 'chaos'],
  },
  {
    id: 'control',
    label: 'Control',
    shortLabel: 'Control',
    description: 'Creatures that disable, prevent actions, provoke/taunt, or inflict hard control statuses (Freeze, Sleep, Silence, Snare, Fear, Confusion, Stone).',
    tags: ['control', 'prevent_action', 'frozen', 'sleeping', 'silenced', 'snared', 'feared'],
  },
  {
    id: 'crit',
    label: 'Crit',
    shortLabel: 'Crit',
    description: 'Creatures whose innate trait modifies critical chance, critical damage, or guarantees crits.',
    tags: ['crit', 'crit_chance_modifier'],
  },
  {
    id: 'support',
    label: 'Buffs / Support',
    shortLabel: 'Support',
    description: 'Creatures that grant buff statuses, barrier, ally stats, spells/abilities or copy/cleanse statuses for the team.',
    tags: ['buff', 'allies', 'grant', 'copy', 'cleanse'],
  },
  {
    id: 'healing',
    label: 'Healing / Leech',
    shortLabel: 'Healing',
    description: 'Creatures whose innate trait heals allies, converts damage into healing, or grants Leeching/Mending.',
    tags: ['healing', 'leeching', 'mending'],
  },
  {
    id: 'minions',
    label: 'Minions',
    shortLabel: 'Minions',
    description: 'Creatures that summon, stack, modify or sacrifice minions.',
    tags: ['minion', 'summon', 'summon_minion', 'minion_modifier'],
  },
  {
    id: 'barrier',
    label: 'Barrier',
    shortLabel: 'Barrier',
    description: 'Creatures that grant, scale or interact with Barrier.',
    tags: ['barrier'],
  },
  {
    id: 'reflect',
    label: 'Reflect / Counter',
    shortLabel: 'Reflect',
    description: 'Creatures that reflect damage, redirect attacks or counter-attack when attacked/dodging.',
    tags: ['reflect', 'redirect', 'counter'],
  },
  {
    id: 'stat-steal',
    label: 'Stat Steal',
    shortLabel: 'Stat steal',
    description: 'Creatures that steal, drain or transfer enemy stats.',
    tags: ['stats', 'steal', 'stolen'],
  },
  {
    id: 'extra-actions',
    label: 'Extra Actions',
    shortLabel: 'Extra actions',
    description: 'Creatures that grant extra turns, extra attacks, extra casts or additional actions.',
    tags: ['extra_turn', 'extra_attack', 'extra_cast', 'extra_action', 'turn', 'cast'],
  },
  {
    id: 'timeline',
    label: 'Timeline',
    shortLabel: 'Timeline',
    description: 'Creatures that move, manipulate or scale from Timeline position/turn counters.',
    tags: ['timeline', 'timeline_move', 'turn counter'],
  },
  {
    id: 'resurrect',
    label: 'Resurrect',
    shortLabel: 'Resurrect',
    description: 'Creatures that resurrect, revive or trigger after being resurrected.',
    tags: ['resurrection', 'resurrect', 'after_resurrected'],
  },
];

export const ARCHETYPE_BY_ID: Readonly<Record<ArchetypeId, ArchetypeDef>> = Object.freeze(
  Object.fromEntries(ARCHETYPE_DEFS.map((d) => [d.id, d])) as Record<ArchetypeId, ArchetypeDef>,
);

const ARCHETYPE_ID_SET = new Set<string>(ARCHETYPE_IDS);

export function isArchetypeId(value: string | null | undefined): value is ArchetypeId {
  return typeof value === 'string' && ARCHETYPE_ID_SET.has(value);
}

export interface ArchetypeReadiness {
  id: ArchetypeId;
  poolId: `theme:${ArchetypeId}`;
  label: string;
  shortLabel: string;
  description: string;
  tags: string[];
  /** Statted creatures whose innate trait matches this archetype. */
  candidates: number;
  /** Sum of parsed innate-trait clauses across matching creatures. */
  clauseExact: number;
  clauseApprox: number;
  clauseUnmodeled: number;
  /** Matching creatures classified by their innate trait's clause coverage. */
  exactCandidates: number;
  approxCandidates: number;
  unmodeledCandidates: number;
  /** Clause-level (exact + approx) / total coverage percentage across matching traits. */
  readinessPct: number;
}

interface TraitFacts {
  tags: Set<string>;
  data: {
    triggers: Set<string>;
    verbs: Set<string>;
    targets: Set<string>;
    qualifiers: Set<string>;
    conditions: Set<string>;
    markers: Set<string>;
    /** normalized status id -> interaction verbs ("inflicts", "grants", ...) */
    statusInteractions: Map<string, Set<string>>;
  };
  ir: {
    triggers: Set<string>;
    actions: Set<string>;
    ruleMods: Set<string>;
    operations: Set<string>;
    statuses: Set<string>;
    conditions: string[];
    targets: Set<string>;
  };
  text: string;
  trait?: Trait;
  coverage: { exact: number; approx: number; unmodeled: number; tier: CoverageTier };
  modeled: boolean;
}

const BUFF_SET = new Set<string>(BUFF_STATUS_IDS);
const DEBUFF_SET = new Set<string>(DEBUFF_STATUS_IDS);

const CONTROL_STATUSES = new Set<string>([
  'frozen', 'sleeping', 'silenced', 'snared', 'feared', 'confused', 'stone', 'blind', 'cursed', 'disarmed', 'weak', 'vulnerable', 'taunting',
]);

function lowerList(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  return values
    .filter((v): v is string => typeof v === 'string')
    .map((v) => v.trim().toLowerCase())
    .filter(Boolean);
}

function dataTagsFor(tags: Record<string, string[]> | undefined): TraitFacts['data'] {
  const out: TraitFacts['data'] = {
    triggers: new Set(), verbs: new Set(), targets: new Set(), qualifiers: new Set(),
    conditions: new Set(), markers: new Set(), statusInteractions: new Map(),
  };
  if (!tags || typeof tags !== 'object') return out;
  for (const [key, raw] of Object.entries(tags)) {
    const vals = lowerList(raw);
    if (key === 'triggers') vals.forEach((v) => out.triggers.add(v));
    else if (key === 'verbs') vals.forEach((v) => out.verbs.add(v));
    else if (key === 'targets') vals.forEach((v) => out.targets.add(v));
    else if (key === 'qualifiers') vals.forEach((v) => out.qualifiers.add(v));
    else if (key === 'conditions') vals.forEach((v) => out.conditions.add(v));
    else if (key === 'markers') vals.forEach((v) => out.markers.add(v));
    else if (key === 'statusInteractions') {
      for (const entry of raw) {
        if (typeof entry !== 'string') continue;
        const [statusRaw, verbRaw] = entry.split('|');
        const status = normalizeStatusId(statusRaw) ?? statusRaw.trim().toLowerCase();
        const verb = (verbRaw ?? '').trim().toLowerCase();
        if (!status) continue;
        let verbs = out.statusInteractions.get(status);
        if (!verbs) { verbs = new Set(); out.statusInteractions.set(status, verbs); }
        if (verb) verbs.add(verb);
      }
    }
  }
  return out;
}

const factCache = new WeakMap<Trait, TraitFacts>();

/** Extract normalized mechanic facts from a trait's IR + data tags. Memoized per trait object. */
export function traitFacts(trait: Trait): TraitFacts {
  const cached = factCache.get(trait);
  if (cached) return cached;
  const model = analyzeTrait(trait);
  const data = dataTagsFor(trait.tags);
  const tags = new Set<string>();
  for (const t of effectTagsOf(model)) tags.add(String(t).toLowerCase());
  for (const v of data.triggers) tags.add(v);
  for (const v of data.verbs) tags.add(v);
  for (const v of data.targets) tags.add(v);
  for (const v of data.qualifiers) tags.add(v);
  for (const v of data.conditions) tags.add(v);
  for (const v of data.markers) tags.add(v);
  for (const [st, verbs] of data.statusInteractions) {
    tags.add(st);
    for (const verb of verbs) tags.add(verb);
  }

  const ir: TraitFacts['ir'] = {
    triggers: new Set(), actions: new Set(), ruleMods: new Set(), operations: new Set(),
    statuses: new Set(), conditions: [], targets: new Set(),
  };
  const effectIr = model.ir;
  if (effectIr) {
    for (const clause of effectIr.clauses) {
      if (clause.trigger) ir.triggers.add(String(clause.trigger).toLowerCase());
      if (clause.target?.kind) ir.targets.add(String(clause.target.kind).toLowerCase());
      for (const c of clause.conditions) {
        ir.conditions.push(c.type);
        if ('status' in c && typeof c.status === 'string') ir.statuses.add(c.status.toLowerCase());
      }
      for (const action of clause.actions) {
        ir.actions.add(action.type);
        if (action.type === 'applyStatus') ir.statuses.add(action.status.toLowerCase());
        else if (action.type === 'applyRandomStatus') ir.statuses.add('random');
        else if (action.type === 'modifyStats') ir.operations.add(action.operation);
        else if (action.type === 'modifyRule') ir.ruleMods.add(action.rule);
        else if (action.type === 'grantBarrier') ir.statuses.add('barrier');
      }
    }
  }
  // Coverage counts for readiness.
  const cov = model.coverage;
  const exact = cov?.exact ?? 0;
  const approx = cov?.approx ?? 0;
  const unmodeled = cov?.unmodeled ?? 0;
  const tier: CoverageTier = cov?.tier ?? (model.modeled ? 'approx' : 'unmodeled');
  const facts: TraitFacts = {
    tags, data, ir,
    text: `${trait.name ?? ''} ${trait.text ?? ''}`.toLowerCase(),
    trait,
    coverage: { exact, approx, unmodeled, tier },
    modeled: exact + approx > 0,
  };
  factCache.set(trait, facts);
  return facts;
}

function hasAnyVerb(f: TraitFacts, verbs: string[]): boolean {
  return verbs.some((v) => f.data.verbs.has(v) || f.tags.has(v));
}

function appliesBuffStatus(f: TraitFacts): boolean {
  for (const st of f.ir.statuses) if (BUFF_SET.has(st)) return true;
  for (const st of f.data.statusInteractions.keys()) {
    const norm = normalizeStatusId(st) ?? st;
    if (BUFF_SET.has(norm)) return true;
  }
  return false;
}

function appliesDebuffStatus(f: TraitFacts): boolean {
  for (const st of f.ir.statuses) if (DEBUFF_SET.has(st)) return true;
  for (const st of f.data.statusInteractions.keys()) {
    const norm = normalizeStatusId(st) ?? st;
    if (DEBUFF_SET.has(norm)) return true;
  }
  return false;
}

function appliedStatuses(f: TraitFacts): Set<string> {
  const out = new Set<string>();
  for (const st of f.ir.statuses) out.add(st);
  for (const st of f.data.statusInteractions.keys()) {
    const norm = normalizeStatusId(st) ?? st;
    out.add(norm);
    out.add(st);
  }
  return out;
}

function hasAfterDodge(f: TraitFacts): boolean {
  return f.data.triggers.has('after_dodge') || f.ir.triggers.has('after_dodge') || f.tags.has('after_dodge');
}

function matchesArchetypeFacts(id: ArchetypeId, f: TraitFacts): boolean {
  const statuses = appliedStatuses(f);
  switch (id) {
    case 'dodge':
      return f.tags.has('dodge') || f.data.verbs.has('dodge_modifier') || statuses.has('agile') || /\bdodg(?:e|es|ing)\b/.test(f.text);
    case 'on-dodge':
      return hasAfterDodge(f) || /after [^.]*dodg/.test(f.text);
    case 'confusion':
      return statuses.has('confused') || f.tags.has('confused') || f.data.verbs.has('redirect_target')
        || f.ir.actions.has('redirectTarget') || /\bconfus/.test(f.text) || /\bchaos\b/.test(f.text);
    case 'control':
      for (const st of statuses) if (CONTROL_STATUSES.has(st)) return true;
      return f.data.verbs.has('prevent_action') || f.tags.has('control') || f.data.verbs.has('provoke')
        || /\b(?:silence|freeze|frozen|sleep|snare|stun|fear|confus|prevent(?:s|ed)? (?:an? )?action)/.test(f.text);
    case 'crit':
      return f.tags.has('crit') || f.data.verbs.has('crit_chance_modifier') || /\bcritical\b|\bcrit\b/.test(f.text);
    case 'support': {
      if (appliesBuffStatus(f)) return true;
      if (f.data.verbs.has('copy') || f.data.verbs.has('remove_status')) return true;
      if (f.ir.actions.has('copyBuff') || f.ir.actions.has('removeStatus') || f.ir.actions.has('grantAbility') || f.ir.actions.has('grantTrait')) return true;
      const allyTarget = f.data.targets.has('allies') || f.data.targets.has('other') || f.data.targets.has('adjacent_allies')
        || f.ir.targets.has('allallies') || f.ir.targets.has('adjacentallies') || f.ir.targets.has('randomally');
      const supportVerb = f.data.verbs.has('stat_change') || f.data.verbs.has('cast') || f.data.verbs.has('status_modifier')
        || f.data.verbs.has('grant_ability') || f.data.verbs.has('activation_modifier') || f.data.verbs.has('trait_modifier')
        || f.data.verbs.has('defend') || f.data.verbs.has('provoke');
      if (allyTarget && supportVerb && !f.data.targets.has('enemies')) return true;
      return false;
    }
    case 'healing':
      return f.tags.has('healing') || f.data.verbs.has('heal') || statuses.has('leeching') || statuses.has('mending')
        || /\b(?:heal|heals|healed|healing|leech|leeches|leeching)\b/.test(f.text);
    case 'minions':
      return f.tags.has('minion') || f.data.verbs.has('summon_minion') || f.data.verbs.has('minion_modifier') || f.data.verbs.has('remove_minion')
        || f.ir.actions.has('summonMinion') || f.ir.actions.has('addMinionStack') || /\b(?:minion|minions|summon|summons)\b/.test(f.text);
    case 'barrier':
      return f.tags.has('barrier') || statuses.has('barrier') || f.ir.actions.has('grantBarrier') || /\bbarrier\b/.test(f.text);
    case 'reflect': {
      if (f.tags.has('reflect') || f.data.verbs.has('redirect_target') || f.ir.actions.has('reflectDamage') || f.ir.actions.has('redirectTarget')) return true;
      if (/\b(?:reflect|reflects|reflected|counter-attack|counterattack|counter)\b/.test(f.text)) return true;
      if (hasAfterDodge(f) && (f.data.verbs.has('attack') || f.ir.actions.has('extraAttack') || f.ir.actions.has('attack'))) return true;
      if ((f.data.triggers.has('after_damaged') || f.data.triggers.has('after_attacked'))
        && (f.data.targets.has('attacker') || f.ir.targets.has('attacker'))
        && (f.data.verbs.has('deal_damage') || f.data.verbs.has('attack'))) return true;
      return false;
    }
    case 'stat-steal':
      return f.ir.operations.has('steal') || f.tags.has('steal') || f.data.qualifiers.has('stolen')
        || f.data.verbs.has('steal_status')
        || (/\bsteal/.test(f.text) && /\b(?:stat|stats|attack|intelligence|defense|speed|health)\b/.test(f.text));
    case 'extra-actions':
      for (const v of f.data.verbs) {
        if (/^extra_(?:turn|attack|cast|action)/.test(v) || v === 'extra_turn' || v === 'extra_attack' || v === 'extra_cast') return true;
      }
      if (f.ir.actions.has('extraAttack') || f.ir.actions.has('extraCast') || f.ir.actions.has('extraTurn')) return true;
      for (const rule of f.ir.ruleMods) {
        if (/^extra(?:Action|Attack|Cast|Turn)Chance$/.test(rule) || rule === 'extraActionChance') return true;
      }
      if (f.ir.triggers.has('after_extra_turn') || f.data.triggers.has('after_extra_turn')) return true;
      return /\b(?:extra (?:turn|attack|cast|action)|additional (?:turn|attack|cast)|takes? another (?:turn|action)|acts? again)\b/.test(f.text);
    case 'timeline':
      return f.tags.has('timeline') || f.data.verbs.has('timeline_move') || f.ir.actions.has('moveTimeline')
        || f.ir.conditions.includes('timelinePosition')
        || /\b(?:timeline|turn counter|turn order)\b/.test(f.text);
    case 'resurrect':
      return f.tags.has('resurrection') || f.data.verbs.has('resurrect') || f.ir.actions.has('resurrect')
        || f.data.triggers.has('after_resurrected') || f.ir.triggers.has('after_resurrected')
        || /\b(?:resurrect|resurrected|resurrecting|revive|revived)\b/.test(f.text);
    default:
      return false;
  }
}

export function archetypeTraitMatches(trait: Trait | undefined, id: ArchetypeId): boolean {
  if (!trait) return false;
  return matchesArchetypeFacts(id, traitFacts(trait));
}

export function creatureArchetypeFacts(c: Creature, index: DataIndexes): TraitFacts | null {
  const trait = c.traitId ? index.traitById.get(c.traitId) : undefined;
  return trait ? traitFacts(trait) : null;
}

export function creatureMatchesArchetype(c: Creature, id: ArchetypeId, index: DataIndexes): boolean {
  if (!c.baseStats) return false;
  const f = creatureArchetypeFacts(c, index);
  return !!f && matchesArchetypeFacts(id, f);
}

const archetypeIdsCache = new WeakMap<DataIndexes, Map<ArchetypeId, string[]>>();

function allArchetypeIds(data: AppData, index: DataIndexes): Map<ArchetypeId, string[]> {
  let cached = archetypeIdsCache.get(index);
  if (cached) return cached;
  const sets = new Map<ArchetypeId, string[]>();
  for (const id of ARCHETYPE_IDS) sets.set(id, []);
  for (const c of data.creatures) {
    if (!c.baseStats) continue;
    const f = creatureArchetypeFacts(c, index);
    if (!f) continue;
    for (const id of ARCHETYPE_IDS) {
      if (matchesArchetypeFacts(id, f)) sets.get(id)!.push(c.id);
    }
  }
  cached = sets;
  archetypeIdsCache.set(index, cached);
  return cached;
}

/** Cached creature ids matching an archetype (statted creatures only). */
export function archetypeCreatureIds(data: AppData, index: DataIndexes, id: ArchetypeId): ReadonlySet<string> {
  return new Set(allArchetypeIds(data, index).get(id) ?? []);
}

const readinessCache = new WeakMap<DataIndexes, readonly ArchetypeReadiness[]>();
const readinessByIdCache = new WeakMap<DataIndexes, Map<ArchetypeId, ArchetypeReadiness>>();

/** Tag-driven archetype readiness: candidate counts plus exact/approx/unmodeled clause and creature counts. */
export function archetypeReadiness(data: AppData, index: DataIndexes): readonly ArchetypeReadiness[] {
  const cached = readinessCache.get(index);
  if (cached) return cached;
  const ids = allArchetypeIds(data, index);
  const list: ArchetypeReadiness[] = [];
  const byId = new Map<ArchetypeId, ArchetypeReadiness>();
  for (const def of ARCHETYPE_DEFS) {
    const creatureIds = ids.get(def.id) ?? [];
    let clauseExact = 0;
    let clauseApprox = 0;
    let clauseUnmodeled = 0;
    let exactCandidates = 0;
    let approxCandidates = 0;
    let unmodeledCandidates = 0;
    for (const cid of creatureIds) {
      const c = index.creatureById.get(cid);
      const trait = c?.traitId ? index.traitById.get(c.traitId) : undefined;
      if (!trait) { unmodeledCandidates += 1; continue; }
      const f = traitFacts(trait);
      clauseExact += f.coverage.exact;
      clauseApprox += f.coverage.approx;
      clauseUnmodeled += f.coverage.unmodeled;
      const total = f.coverage.exact + f.coverage.approx + f.coverage.unmodeled;
      if (total > 0 && f.coverage.exact === total) exactCandidates += 1;
      else if (f.coverage.exact + f.coverage.approx > 0) approxCandidates += 1;
      else unmodeledCandidates += 1;
    }
    const totalClauses = clauseExact + clauseApprox + clauseUnmodeled;
    const readiness: ArchetypeReadiness = {
      id: def.id,
      poolId: `theme:${def.id}`,
      label: def.label,
      shortLabel: def.shortLabel,
      description: def.description,
      tags: [...def.tags],
      candidates: creatureIds.length,
      clauseExact,
      clauseApprox,
      clauseUnmodeled,
      exactCandidates,
      approxCandidates,
      unmodeledCandidates,
      readinessPct: totalClauses > 0 ? Math.round(((clauseExact + clauseApprox) / totalClauses) * 1000) / 10 : 0,
    };
    list.push(readiness);
    byId.set(def.id, readiness);
  }
  readinessCache.set(index, list);
  readinessByIdCache.set(index, byId);
  return list;
}

export function archetypeReadinessFor(data: AppData, index: DataIndexes, id: ArchetypeId): ArchetypeReadiness | null {
  archetypeReadiness(data, index);
  return readinessByIdCache.get(index)?.get(id) ?? null;
}

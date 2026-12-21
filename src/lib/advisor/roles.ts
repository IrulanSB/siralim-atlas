/**
 * Advisor role vocabulary + provenance-aware role extraction.
 *
 * Every selected effect (trait, spell, perk, relic rank line, card tier,
 * artifact mod, gem property) is reduced to generic `RoleId` facts. Evidence
 * carries provenance:
 *   - ir-exact      parsed IR clause executed exactly
 *   - ir-approx     parsed IR clause executed with assumptions
 *   - data-tag      curated data tags (triggers/verbs/targets/status interactions…)
 *   - text-fallback narrow keyword fallback; NEVER presented as modeled
 *
 * Contract: `doNothing` utility actions are never counted as strength. A clause
 * that only contains utility actions marks `utility` and contributes no roles.
 */
import type { ArtifactMod, CardSet, GemProp, Perk, Relic, Spell, Trait } from '../types';
import {
  analyzeArtifactMod, analyzeGemProp, analyzeGenericText, analyzePerk, analyzeRelic, analyzeSpell, analyzeTrait,
} from '../sim/effects';
import {
  effectiveClauseTier, summarizeEffectIR,
  type EffectAction, type EffectClause, type EffectCondition, type EffectIR, type TargetKind,
} from '../sim/ir';
import {
  CONTROL_STATUS_IDS, HARD_CONTROL_STATUS_IDS,
} from '../sim/effectTaxonomy';
import {
  BUFF_STATUS_IDS, DEBUFF_STATUS_IDS, STATUS_REGISTRY, normalizeStatusId, type StatusId,
} from '../sim/statusRegistry';
import { ARCHETYPE_IDS, archetypeTraitMatches, type ArchetypeId } from '../sim/optimizerArchetypes';
import type {
  CoverageCounts, EffectDependency, EffectRoleFacts, RoleEvidence, RoleEvidenceSource, RoleGroupCoverage,
  RoleGroupId, RoleId,
} from './types';

export type { EffectRoleFacts, RoleEvidence, RoleEvidenceSource, RoleGroupCoverage, RoleGroupId, RoleId } from './types';

// ---------------------------------------------------------------------------
// Vocabulary
// ---------------------------------------------------------------------------

export const ROLE_IDS: readonly RoleId[] = [
  'damage', 'attack-damage', 'spell-damage', 'indirect-damage', 'aoe', 'crit', 'crit-payoff',
  'heal', 'leech', 'mending',
  'buff', 'support', 'cleanse', 'stat-gain', 'copy-buff', 'dispel',
  'defense', 'dodge', 'avoid', 'taunt', 'immunity',
  'control', 'hard-control', 'debuff',
  'barrier', 'minions', 'reflect', 'stat-steal',
  'extra-attack', 'extra-cast', 'extra-turn', 'timeline', 'resurrect',
  'charges', 'arcane', 'economy', 'kill',
] as const;

export const ROLE_LABELS: Record<RoleId, string> = {
  damage: 'Damage',
  'attack-damage': 'Attack damage',
  'spell-damage': 'Spell damage',
  'indirect-damage': 'Indirect damage',
  aoe: 'AoE',
  crit: 'Crit enabler',
  'crit-payoff': 'Crit payoff',
  heal: 'Healing',
  leech: 'Leech',
  mending: 'Mending',
  buff: 'Buffs',
  support: 'Support',
  cleanse: 'Cleanse',
  'stat-gain': 'Stat gain',
  'copy-buff': 'Copy/steal buff',
  dispel: 'Dispel',
  defense: 'Damage reduction',
  dodge: 'Dodge',
  avoid: 'Avoid/negate',
  taunt: 'Taunt',
  immunity: 'Immunity',
  control: 'Control',
  'hard-control': 'Hard control',
  debuff: 'Debuffs',
  barrier: 'Barrier',
  minions: 'Minions',
  reflect: 'Reflect/counter',
  'stat-steal': 'Stat steal',
  'extra-attack': 'Extra attack',
  'extra-cast': 'Extra cast',
  'extra-turn': 'Extra turn',
  timeline: 'Timeline',
  resurrect: 'Resurrect',
  charges: 'Charges',
  arcane: 'Arcane',
  economy: 'Resource economy',
  kill: 'Kill/execute',
};

export interface RoleGroupDef {
  id: RoleGroupId;
  label: string;
  roles: readonly RoleId[];
}

export const ROLE_GROUPS: readonly RoleGroupDef[] = [
  { id: 'damage', label: 'Damage', roles: ['damage', 'attack-damage', 'spell-damage', 'indirect-damage', 'aoe'] },
  { id: 'crit', label: 'Crit', roles: ['crit', 'crit-payoff'] },
  { id: 'healing', label: 'Healing & sustain', roles: ['heal', 'leech', 'mending'] },
  {
    id: 'support',
    label: 'Buffs & support',
    roles: ['buff', 'support', 'cleanse', 'stat-gain', 'copy-buff', 'dispel', 'charges', 'arcane', 'economy'],
  },
  { id: 'defense', label: 'Defense', roles: ['defense', 'dodge', 'avoid', 'taunt', 'immunity', 'barrier'] },
  { id: 'control', label: 'Control & debuffs', roles: ['control', 'hard-control', 'debuff', 'taunt'] },
  {
    id: 'utility',
    label: 'Utility packages',
    roles: ['minions', 'reflect', 'stat-steal', 'extra-attack', 'extra-cast', 'extra-turn', 'timeline', 'resurrect', 'kill'],
  },
] as const;

export const ROLE_GROUP_BY_ID: Readonly<Record<RoleGroupId, RoleGroupDef>> = Object.freeze(
  Object.fromEntries(ROLE_GROUPS.map((g) => [g.id, g])) as Record<RoleGroupId, RoleGroupDef>,
);

export function roleGroupIdsForRole(role: RoleId): RoleGroupId[] {
  return ROLE_GROUPS.filter((g) => g.roles.includes(role)).map((g) => g.id);
}

export function roleLabel(role: RoleId): string {
  return ROLE_LABELS[role] ?? role;
}

// ---------------------------------------------------------------------------
// Coverage helpers
// ---------------------------------------------------------------------------

export function zeroCoverage(): CoverageCounts {
  return { exact: 0, approx: 0, unmodeled: 0, total: 0, modeledPct: 0, exactPct: 0, tier: 'unmodeled' };
}

export function finalizeCoverage(c: { exact: number; approx: number; unmodeled: number }): CoverageCounts {
  const total = c.exact + c.approx + c.unmodeled;
  const pct = (n: number) => (total > 0 ? Math.round((n / total) * 1000) / 10 : 0);
  const tier: CoverageCounts['tier'] = total === 0 || c.exact + c.approx === 0
    ? 'unmodeled'
    : c.exact === total ? 'exact' : 'approx';
  return {
    exact: c.exact, approx: c.approx, unmodeled: c.unmodeled, total,
    modeledPct: pct(c.exact + c.approx), exactPct: pct(c.exact), tier,
  };
}

export function addCoverageCounts(target: { exact: number; approx: number; unmodeled: number }, add: CoverageCounts): void {
  target.exact += add.exact;
  target.approx += add.approx;
  target.unmodeled += add.unmodeled;
}

export function coverageTierOf(c: CoverageCounts): 'exact' | 'approx' | 'unmodeled' {
  if (c.total === 0) return 'unmodeled';
  if (c.unmodeled >= c.total) return 'unmodeled';
  if (c.unmodeled > 0 || c.approx > 0) return 'approx';
  return 'exact';
}

// ---------------------------------------------------------------------------
// Generic EffectFacts
// ---------------------------------------------------------------------------

export interface RoleModelLike {
  name?: string;
  ir?: EffectIR;
  coverage?: {
    exact?: number;
    approx?: number;
    unmodeled?: number;
    totalClauses?: number;
    tier?: 'exact' | 'approx' | 'unmodeled';
    tags?: string[];
  };
  tags?: string[];
  rules?: string[];
  unmodeledParts?: string[];
  ignored?: string;
  modeled?: boolean;
}

export interface RoleTagInput {
  text?: string;
  tags?: Record<string, unknown>;
  /** Extra archetype hints known externally (for example trait archetype matcher). */
  archetypes?: ArchetypeId[];
  /** When false, skips the narrow keyword fallback (default true). */
  textFallback?: boolean;
}

const BUFF_SET = new Set<string>(BUFF_STATUS_IDS);
const DEBUFF_SET = new Set<string>(DEBUFF_STATUS_IDS);
const CONTROL_SET = new Set<string>(CONTROL_STATUS_IDS);
const HARD_CONTROL_SET = new Set<string>(HARD_CONTROL_STATUS_IDS);
const DOT_STATUSES = new Set<string>(['burning', 'poisoned', 'bleeding', 'bomb']);
const CRIT_PAYOFF_OUTCOMES = new Set(['crit']);

interface RoleCtx {
  evidence: RoleEvidence[];
  roleSources: Map<RoleId, Set<RoleEvidenceSource>>;
  dependencies: EffectDependency[];
  dependencyKeys: Set<string>;
  archetypes: Set<ArchetypeId>;
  utility: boolean;
  utilityReasons: Set<string>;
  scaling: Set<'health' | 'attack' | 'intelligence' | 'defense' | 'speed'>;
  tags: Set<string>;
  statuses: Set<StatusId>;
  triggers: Set<string>;
  hasRole: (role: RoleId) => boolean;
  add: (role: RoleId, source: RoleEvidenceSource, detail?: string) => void;
  addDep: (dep: EffectDependency) => void;
  addUtility: (reason: string) => void;
}

function makeCtx(): RoleCtx {
  const roleSources = new Map<RoleId, Set<RoleEvidenceSource>>();
  const ctx: RoleCtx = {
    evidence: [],
    roleSources,
    dependencies: [],
    dependencyKeys: new Set(),
    archetypes: new Set(),
    utility: false,
    utilityReasons: new Set(),
    scaling: new Set(),
    tags: new Set(),
    statuses: new Set(),
    triggers: new Set(),
    hasRole: (role) => roleSources.has(role),
    add: (role, source, detail) => {
      let sources = roleSources.get(role);
      if (!sources) { sources = new Set(); roleSources.set(role, sources); }
      if (sources.has(source)) return;
      sources.add(source);
      ctx.evidence.push({ role, source, ...(detail ? { detail } : {}) });
    },
    addDep: (dep) => {
      const key = [dep.kind, (dep.value ?? '').toLowerCase(), dep.qualifier ?? '', dep.requiresAll ? 'all' : '', dep.minCount ?? ''].join('|');
      if (ctx.dependencyKeys.has(key)) return;
      ctx.dependencyKeys.add(key);
      ctx.dependencies.push(dep);
    },
    addUtility: (reason) => {
      ctx.utility = true;
      if (reason) ctx.utilityReasons.add(reason);
    },
  };
  return ctx;
}

function tagValues(input: Record<string, unknown> | undefined, key: string): string[] {
  const raw = input?.[key];
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((v): v is string => typeof v === 'string')
    .map((v) => v.trim())
    .filter(Boolean);
}

function lowerTagValues(input: Record<string, unknown> | undefined, key: string): string[] {
  return tagValues(input, key).map((v) => v.toLowerCase());
}

function normalizeKey(value: string): string {
  return value.trim().toLowerCase();
}

type Side = 'ally' | 'enemy' | 'both' | 'unknown';

function kindSide(kind: TargetKind | undefined): Side {
  if (!kind) return 'unknown';
  switch (kind) {
    case 'self':
    case 'allAllies':
    case 'randomAlly':
    case 'adjacentAllies':
    case 'deadAlly':
    case 'minion':
    case 'sourceOwner':
    case 'sameRace':
    case 'sameClass':
    case 'sameFamily':
      return 'ally';
    case 'allEnemies':
    case 'randomEnemy':
    case 'adjacentEnemies':
    case 'deadEnemy':
    case 'attacker':
      return 'enemy';
    case 'allCreatures':
    case 'adjacentAny':
    case 'randomAny':
      return 'both';
    default:
      return 'unknown';
  }
}

function combineSides(sides: Side[]): Side {
  const set = new Set(sides.filter((s) => s !== 'unknown'));
  if (set.size === 0) return 'unknown';
  if (set.size === 1) return [...set][0]!;
  return 'both';
}

function clauseSide(clause: EffectClause, action: EffectAction, fallback?: Side): Side {
  const sides = [
    kindSide(action.targetOverride?.kind),
    kindSide(clause.target?.kind),
  ];
  const combined = combineSides(sides);
  if (combined !== 'unknown') return combined;
  return fallback ?? 'unknown';
}

function isTeamTarget(clause: EffectClause, action: EffectAction, tagTargets: string[], text: string): boolean {
  const kinds = [action.targetOverride?.kind, clause.target?.kind];
  if (kinds.some((k) => k === 'allAllies' || k === 'randomAlly' || k === 'adjacentAllies' || k === 'deadAlly')) return true;
  if (tagTargets.some((t) => t === 'allies' || t === 'adjacent_allies' || t === 'random_ally' || t === 'other')) return true;
  return /\b(?:allies|your creatures|your party|other creatures)\b/i.test(text);
}

function addScaling(ctx: RoleCtx, action: Extract<EffectAction, { type: 'dealDamage' }>): void {
  const a = action.amount;
  if (a.scaling === 'stat' && a.stat) {
    if (a.stat === 'health' || a.stat === 'attack' || a.stat === 'intelligence' || a.stat === 'defense' || a.stat === 'speed') {
      ctx.scaling.add(a.stat);
    }
  } else if (a.scaling === 'attack' || a.scaling === 'intelligence' || a.scaling === 'defense' || a.scaling === 'speed' || a.scaling === 'health') {
    ctx.scaling.add(a.scaling);
  }
}

function addStatusRoles(status: StatusId, side: Side, source: RoleEvidenceSource, ctx: RoleCtx, detail: string): void {
  ctx.statuses.add(status);
  const def = STATUS_REGISTRY[status];
  const buff = BUFF_SET.has(status) || def?.kind === 'buff';
  const debuff = DEBUFF_SET.has(status) || def?.kind === 'debuff';
  if (buff) {
    ctx.add('buff', source, detail);
    if (side === 'ally') ctx.add('support', source, detail);
  }
  if (debuff) {
    ctx.add('debuff', source, detail);
    if (CONTROL_SET.has(status)) ctx.add('control', source, detail);
    if (HARD_CONTROL_SET.has(status)) ctx.add('hard-control', source, detail);
    if (DOT_STATUSES.has(status)) {
      ctx.add('damage', source, detail);
      ctx.add('indirect-damage', source, detail);
    }
  }
  switch (status) {
    case 'barrier': ctx.add('barrier', source, detail); break;
    case 'agile': ctx.add('dodge', source, detail); break;
    case 'arcane': ctx.add('arcane', source, detail); ctx.add('charges', source, detail); break;
    case 'berserk': ctx.add('damage', source, detail); break;
    case 'defensive': ctx.add('defense', source, detail); break;
    case 'immune': ctx.add('immunity', source, detail); break;
    case 'invisible':
    case 'shelled':
    case 'repelling':
      ctx.add('avoid', source, detail);
      break;
    case 'leeching': ctx.add('leech', source, detail); break;
    case 'mending': ctx.add('mending', source, detail); break;
    case 'proficient': ctx.add('stat-gain', source, detail); break;
    case 'protected':
    case 'warded':
      ctx.add('defense', source, detail);
      break;
    case 'rebirth': ctx.add('resurrect', source, detail); break;
    case 'savage': ctx.add('crit', source, detail); break;
    case 'splashing':
      ctx.add('aoe', source, detail);
      ctx.add('damage', source, detail);
      break;
    case 'taunting': ctx.add('taunt', source, detail); break;
    default: break;
  }
}

function addStatusRolesByName(raw: string, side: Side, source: RoleEvidenceSource, ctx: RoleCtx, detail: string): void {
  const status = normalizeStatusId(raw);
  if (status) {
    addStatusRoles(status, side, source, ctx, detail);
    return;
  }
  const key = normalizeKey(raw);
  if (!key || key === '*') return;
  if (key.includes('barrier')) ctx.add('barrier', source, detail);
  else if (key.includes('leech')) ctx.add('leech', source, detail);
  else if (key.includes('mending')) ctx.add('mending', source, detail);
  else if (key.includes('rebirth') || key.includes('resurrect')) ctx.add('resurrect', source, detail);
  else if (key.includes('shell') || key.includes('invisible')) ctx.add('avoid', source, detail);
  else if (key.includes('buff')) ctx.add('buff', source, detail);
  else if (key.includes('debuff')) ctx.add('debuff', source, detail);
}

function actionRoleSource(clause: EffectClause): RoleEvidenceSource {
  return effectiveClauseTier(clause) === 'exact' ? 'ir-exact' : 'ir-approx';
}

// ---------------------------------------------------------------------------
// IR extraction
// ---------------------------------------------------------------------------

function parseConditionRoles(cond: EffectCondition, source: RoleEvidenceSource, ctx: RoleCtx): void {
  switch (cond.type) {
    case 'allRace':
      if (cond.race) ctx.addDep({ kind: 'race', value: cond.race, qualifier: 'allies', requiresAll: true, text: 'allRace' });
      break;
    case 'allClass':
      if (cond.klass) ctx.addDep({ kind: 'class', value: cond.klass, qualifier: 'allies', requiresAll: true, text: 'allClass' });
      break;
    case 'teamComposition': {
      if (cond.race) ctx.addDep({
        kind: 'race', value: cond.race, qualifier: 'team',
        ...(cond.all != null ? { requiresAll: cond.all } : {}),
        ...(cond.minCount != null ? { minCount: cond.minCount } : {}),
        text: 'teamComposition',
      });
      if (cond.klass) ctx.addDep({
        kind: 'class', value: cond.klass, qualifier: 'team',
        ...(cond.all != null ? { requiresAll: cond.all } : {}),
        ...(cond.minCount != null ? { minCount: cond.minCount } : {}),
        text: 'teamComposition',
      });
      if (cond.family) ctx.addDep({
        kind: 'family', value: cond.family, qualifier: 'team',
        ...(cond.all != null ? { requiresAll: cond.all } : {}),
        ...(cond.minCount != null ? { minCount: cond.minCount } : {}),
        text: 'teamComposition',
      });
      break;
    }
    case 'isRace':
      if (cond.race && cond.source === 'self' && !cond.negate) {
        ctx.addDep({ kind: 'race', value: cond.race, qualifier: 'self', text: 'isRace' });
      }
      break;
    case 'isClass':
      if (cond.klass && cond.source === 'self' && !cond.negate) {
        ctx.addDep({ kind: 'class', value: cond.klass, qualifier: 'self', text: 'isClass' });
      }
      break;
    case 'hasStatus':
    case 'lacksStatus':
    case 'targetHasStatus':
      ctx.addDep({
        kind: 'status',
        value: cond.status,
        qualifier: cond.type === 'targetHasStatus' ? 'enemies' : 'any',
        text: cond.type,
      });
      break;
    case 'hasTrait':
      if (cond.traitId || cond.traitName) ctx.addDep({ kind: 'trait', value: cond.traitId ?? cond.traitName, qualifier: 'any', text: 'hasTrait' });
      break;
    case 'hasSpell':
      if (cond.spellId || cond.spellName) ctx.addDep({ kind: 'spell', value: cond.spellId ?? cond.spellName, qualifier: 'any', text: 'hasSpell' });
      break;
    case 'hasMinion':
      if (cond.minionId || cond.minionName) ctx.addDep({ kind: 'minion', value: cond.minionId ?? cond.minionName, qualifier: 'any', text: 'hasMinion' });
      break;
    case 'equipment':
      ctx.addDep({ kind: 'equipment', value: cond.traitName ?? cond.spellName ?? cond.slot, qualifier: 'self', text: 'equipment' });
      break;
    case 'outcome':
      if (cond.outcome === 'crit' && !cond.negate) ctx.add('crit-payoff', source, 'critical outcome condition');
      if (cond.outcome === 'dodge' && !cond.negate) ctx.add('dodge', source, 'dodge outcome condition');
      break;
    case 'timelinePosition':
      ctx.add('timeline', source, 'timeline position condition');
      break;
    case 'actionState':
      if (cond.state === 'critThisTurn') ctx.add('crit-payoff', source, 'crit action condition');
      break;
    case 'statusCount':
      if (cond.status) ctx.addDep({ kind: 'status', value: cond.status, qualifier: 'any', text: 'statusCount' });
      break;
    default:
      break;
  }
}

function parseTriggerRoles(trigger: string | undefined, source: RoleEvidenceSource, ctx: RoleCtx): void {
  if (!trigger) return;
  const t = String(trigger).toLowerCase();
  ctx.triggers.add(t);
  switch (t) {
    case 'after_critical': ctx.add('crit-payoff', source, 'after_critical trigger'); break;
    case 'after_dodge': ctx.add('dodge', source, 'after_dodge trigger'); break;
    case 'after_resurrected': ctx.add('resurrect', source, 'after_resurrected trigger'); break;
    case 'after_heal':
    case 'after_healed':
      ctx.add('heal', source, `${t} trigger`);
      break;
    case 'after_minion_gained':
    case 'after_minion_lost':
      ctx.add('minions', source, `${t} trigger`);
      break;
    case 'after_timeline_move': ctx.add('timeline', source, 'after_timeline_move trigger'); break;
    case 'after_gains_buff': ctx.add('buff', source, 'after_gains_buff trigger'); break;
    case 'after_status_removed': ctx.add('cleanse', source, 'after_status_removed trigger'); break;
    case 'after_kill': ctx.add('kill', source, 'after_kill trigger'); break;
    case 'after_defend': ctx.add('defense', source, 'after_defend trigger'); break;
    case 'after_provoke': ctx.add('taunt', source, 'after_provoke trigger'); break;
    default: break;
  }
}

function parseActionRoles(clause: EffectClause, action: EffectAction, source: RoleEvidenceSource, ctx: RoleCtx, tagTargets: string[], text: string): void {
  const detail = `${action.type}${clause.trigger && clause.trigger !== 'passive' ? ` @ ${clause.trigger}` : ''}`;
  switch (action.type) {
    case 'doNothing':
      ctx.addUtility(action.reason || 'utility/no-op');
      return;
    case 'dealDamage': {
      ctx.add('damage', source, detail);
      if (action.damageKind === 'attack') ctx.add('attack-damage', source, detail);
      else if (action.damageKind === 'spell') ctx.add('spell-damage', source, detail);
      else if (action.damageKind === 'indirect') ctx.add('indirect-damage', source, detail);
      const sideKind = action.targetOverride?.kind ?? clause.target?.kind;
      if (sideKind === 'allEnemies' || sideKind === 'allCreatures' || sideKind === 'adjacentEnemies' || (action.tags ?? []).includes('bounce')) {
        ctx.add('aoe', source, detail);
      }
      addScaling(ctx, action);
      return;
    }
    case 'attack': {
      ctx.add('damage', source, detail);
      ctx.add('attack-damage', source, detail);
      if (action.mode === 'allEnemies' || action.targetOverride?.kind === 'allEnemies' || clause.target?.kind === 'allEnemies') {
        ctx.add('aoe', source, detail);
      }
      return;
    }
    case 'extraAttack': {
      ctx.add('extra-attack', source, detail);
      ctx.add('damage', source, detail);
      ctx.add('attack-damage', source, detail);
      return;
    }
    case 'extraCast': {
      ctx.add('extra-cast', source, detail);
      return;
    }
    case 'castSpell': {
      ctx.add('extra-cast', source, detail);
      ctx.add('spell-damage', source, detail);
      return;
    }
    case 'extraTurn': {
      ctx.add('extra-turn', source, detail);
      return;
    }
    case 'heal': {
      const side = clauseSide(clause, action, 'ally');
      if (side === 'enemy') return;
      ctx.add('heal', source, detail);
      if (side === 'ally' && isTeamTarget(clause, action, tagTargets, text)) ctx.add('support', source, detail);
      return;
    }
    case 'applyStatus': {
      const side = clauseSide(clause, action, BUFF_SET.has(action.status) ? 'ally' : 'enemy');
      addStatusRoles(action.status, side, source, ctx, detail);
      return;
    }
    case 'applyRandomStatus': {
      if (action.pool === 'buff' || action.pool === 'all') {
        ctx.add('buff', source, detail);
        if (isTeamTarget(clause, action, tagTargets, text)) ctx.add('support', source, detail);
      }
      if (action.pool === 'debuff' || action.pool === 'status' || action.pool === 'all') {
        ctx.add('debuff', source, detail);
      }
      return;
    }
    case 'removeStatus': {
      const statuses = action.statuses ?? [];
      const removesDebuff = action.kind === 'debuff' || statuses.some((s) => DEBUFF_SET.has(s));
      const removesBuff = action.kind === 'buff' || statuses.some((s) => BUFF_SET.has(s));
      if (action.mode === 'cleanse') ctx.add('cleanse', source, detail);
      else if (action.mode === 'dispel') ctx.add('dispel', source, detail);
      else if (action.mode === 'steal' && action.kind !== 'debuff') {
        ctx.add('buff', source, detail);
        ctx.add('copy-buff', source, detail);
      } else if (action.mode === 'transfer' && removesDebuff) {
        ctx.add('cleanse', source, detail);
      } else if (action.mode === 'remove' || action.mode === 'expire') {
        if (removesDebuff && action.kind !== 'buff') ctx.add('cleanse', source, detail);
        if (removesBuff && action.kind !== 'debuff') ctx.add('dispel', source, detail);
      }
      if (action.mode === 'cleanse' && isTeamTarget(clause, action, tagTargets, text)) ctx.add('support', source, detail);
      return;
    }
    case 'modifyStats': {
      const op = action.operation;
      const side = clauseSide(clause, action, op === 'subtract' ? 'enemy' : 'ally');
      if (op === 'steal') {
        ctx.add('stat-steal', source, detail);
        ctx.add('stat-gain', source, detail);
      } else if (op === 'subtract') {
        ctx.add('debuff', source, detail);
      } else if (side === 'enemy') {
        ctx.add('debuff', source, detail);
      } else {
        ctx.add('stat-gain', source, detail);
        if ((op === 'copy' || op === 'share') && isTeamTarget(clause, action, tagTargets, text)) ctx.add('support', source, detail);
      }
      return;
    }
    case 'grantBarrier': {
      ctx.add('barrier', source, detail);
      ctx.add('buff', source, detail);
      if (isTeamTarget(clause, action, tagTargets, text)) ctx.add('support', source, detail);
      return;
    }
    case 'gainShield': {
      ctx.add('avoid', source, detail);
      ctx.add('defense', source, detail);
      return;
    }
    case 'negate': {
      if (action.what === 'action') {
        ctx.add('control', source, detail);
        ctx.add('hard-control', source, detail);
      } else {
        ctx.add('defense', source, detail);
        ctx.add('avoid', source, detail);
        if (action.what === 'debuff' || action.what === 'status') ctx.add('immunity', source, detail);
      }
      return;
    }
    case 'resurrect': {
      ctx.add('resurrect', source, detail);
      return;
    }
    case 'kill': {
      ctx.add('kill', source, detail);
      return;
    }
    case 'summonMinion':
    case 'addMinionStack':
    case 'removeMinion': {
      ctx.add('minions', source, detail);
      return;
    }
    case 'defend': {
      ctx.add('defense', source, detail);
      return;
    }
    case 'provoke': {
      ctx.add('taunt', source, detail);
      return;
    }
    case 'moveTimeline': {
      ctx.add('timeline', source, detail);
      return;
    }
    case 'modifyCharges': {
      if (action.mode === 'gain' || action.mode === 'refill' || action.mode === 'set') ctx.add('charges', source, detail);
      if (action.mode === 'prevent_spend') ctx.add('economy', source, detail);
      return;
    }
    case 'grantTrait':
    case 'grantAbility': {
      if (action.type === 'grantAbility' && action.ability === 'minion') ctx.add('minions', source, detail);
      else ctx.add('support', source, detail);
      return;
    }
    case 'copyBuff': {
      if (action.kind === 'debuff') return;
      if (action.mode === 'steal') {
        ctx.add('stat-steal', source, detail);
        ctx.add('buff', source, detail);
        ctx.add('copy-buff', source, detail);
      } else {
        ctx.add('copy-buff', source, detail);
        ctx.add('buff', source, detail);
        if (action.mode === 'share' || isTeamTarget(clause, action, tagTargets, text)) ctx.add('support', source, detail);
      }
      return;
    }
    case 'redirectTarget': {
      ctx.add('reflect', source, detail);
      ctx.add('defense', source, detail);
      return;
    }
    case 'reflectDamage': {
      ctx.add('reflect', source, detail);
      return;
    }
    case 'preventDamage': {
      ctx.add('defense', source, detail);
      ctx.add('avoid', source, detail);
      return;
    }
    case 'avoidDamage': {
      ctx.add('avoid', source, detail);
      ctx.add('defense', source, detail);
      return;
    }
    case 'modifyDodge': {
      if (action.scope === 'enemies') ctx.add('debuff', source, detail);
      else ctx.add('dodge', source, detail);
      return;
    }
    case 'modifyCrit': {
      if (action.scope === 'enemies') {
        ctx.add('debuff', source, detail);
      } else if (action.stat === 'damage') {
        ctx.add('crit-payoff', source, detail);
      } else {
        ctx.add('crit', source, detail);
      }
      return;
    }
    case 'modifyRule': {
      parseModifyRuleRoles(action, source, ctx, detail);
      return;
    }
    default:
      return;
  }
}

function parseModifyRuleRoles(action: Extract<EffectAction, { type: 'modifyRule' }>, source: RoleEvidenceSource, ctx: RoleCtx, detail: string): void {
  const rule = action.rule;
  switch (rule) {
    case 'dodgeChance':
    case 'dodgeChanceIndependent':
    case 'dodgeChanceMin':
    case 'dodgeChanceMax':
      if (action.scope === 'enemies') ctx.add('debuff', source, detail);
      else ctx.add('dodge', source, detail);
      break;
    case 'critChance':
    case 'critChanceIndependent':
    case 'critChanceMin':
    case 'critChanceMax':
      if (action.scope === 'enemies') ctx.add('debuff', source, detail);
      else ctx.add('crit', source, detail);
      break;
    case 'critDamage':
      if (action.scope === 'enemies') ctx.add('debuff', source, detail);
      else ctx.add('crit-payoff', source, detail);
      break;
    case 'damageDealt':
      ctx.add('damage', source, detail);
      if (action.damageKind === 'attack') ctx.add('attack-damage', source, detail);
      else if (action.damageKind === 'spell') ctx.add('spell-damage', source, detail);
      else if (action.damageKind === 'indirect') ctx.add('indirect-damage', source, detail);
      break;
    case 'attackDamage':
      ctx.add('damage', source, detail);
      ctx.add('attack-damage', source, detail);
      break;
    case 'spellDamage':
      ctx.add('damage', source, detail);
      ctx.add('spell-damage', source, detail);
      break;
    case 'indirectDamage':
      ctx.add('damage', source, detail);
      ctx.add('indirect-damage', source, detail);
      break;
    case 'damageTaken':
      if (action.scope === 'enemies') ctx.add('damage', source, detail);
      else {
        ctx.add('defense', source, detail);
        ctx.add('avoid', source, detail);
      }
      break;
    case 'spellPotency':
    case 'spellIgnoreDefense':
      ctx.add('spell-damage', source, detail);
      break;
    case 'healingDone':
    case 'healingReceived':
    case 'healingEffectiveness':
      ctx.add('heal', source, detail);
      break;
    case 'statGain':
    case 'statGainLimit':
    case 'speed':
      ctx.add('stat-gain', source, detail);
      break;
    case 'statLoss':
      ctx.add('defense', source, detail);
      break;
    case 'statusDuration':
    case 'statusPotency':
    case 'statusChance':
      if (action.status) {
        addStatusRoles(action.status, action.scope === 'enemies' ? 'enemy' : 'ally', source, ctx, detail);
      } else {
        ctx.add('debuff', source, detail);
      }
      break;
    case 'statusImmunity':
      ctx.add('immunity', source, detail);
      break;
    case 'extraAttackChance':
      ctx.add('extra-attack', source, detail);
      break;
    case 'extraCastChance':
      ctx.add('extra-cast', source, detail);
      break;
    case 'extraActionChance':
      ctx.add('extra-turn', source, detail);
      break;
    case 'minionEffectiveness':
    case 'minionStacks':
      ctx.add('minions', source, detail);
      break;
    case 'resurrectionLimit':
      ctx.add('resurrect', source, detail);
      break;
    case 'actionLimit':
    case 'resourceGain':
    case 'extraTraitLimit':
      ctx.add('economy', source, detail);
      break;
    case 'damageReductionCap':
      ctx.add('defense', source, detail);
      break;
    case 'targeting':
      ctx.add('avoid', source, detail);
      break;
    default:
      break;
  }
}

function extractIR(ir: EffectIR | undefined, ctx: RoleCtx): void {
  if (!ir) return;
  for (const clause of ir.clauses) {
    const tier = effectiveClauseTier(clause);
    const source: RoleEvidenceSource = tier === 'exact' ? 'ir-exact' : 'ir-approx';
    const text = clause.text ?? '';
    parseTriggerRoles(clause.trigger, source, ctx);
    for (const cond of clause.conditions) parseConditionRoles(cond, source, ctx);
    if (tier === 'unmodeled') {
      if (!clause.actions.some((a) => a.type !== 'doNothing')) ctx.addUtility(clause.unmodeledReason ?? 'utility/no-op');
    }
    for (const action of clause.actions) {
      if (tier === 'unmodeled' && action.type !== 'doNothing') continue;
      parseActionRoles(clause, action, source, ctx, [], text);
    }
  }
}

// ---------------------------------------------------------------------------
// Curated data tag extraction
// ---------------------------------------------------------------------------

const VERB_ROLE_MAP: Partial<Record<string, RoleId[]>> = {
  deal_damage: ['damage'],
  attack: ['damage', 'attack-damage'],
  heal: ['heal'],
  crit_chance_modifier: ['crit'],
  dodge_modifier: ['dodge'],
  prevent_action: ['control', 'hard-control'],
  stat_change: ['stat-gain'],
  timeline_move: ['timeline'],
  charge_modifier: ['charges'],
  gain_charges: ['charges'],
  resource_gain: ['economy'],
  cast: ['extra-cast', 'spell-damage'],
  grant_ability: ['support'],
  equipment_modifier: ['support'],
  activation_modifier: ['support'],
  trait_modifier: ['support'],
  spell_modifier: ['spell-damage'],
  damage_modifier: ['damage'],
  healing_modifier: ['heal'],
  redirect_target: ['reflect'],
  prevent_status: ['immunity'],
  minion_modifier: ['minions'],
  summon_minion: ['minions'],
  resurrect: ['resurrect'],
  extra_turn: ['extra-turn'],
  extra_attack: ['extra-attack', 'damage', 'attack-damage'],
  extra_cast: ['extra-cast'],
  defend: ['defense'],
  provoke: ['taunt'],
  kill: ['kill'],
  detonate: ['damage', 'indirect-damage'],
  copy: ['copy-buff', 'buff'],
  steal_status: ['copy-buff'],
  limit_modifier: ['economy'],
};

function extractCuratedTags(tags: Record<string, unknown> | undefined, text: string, ctx: RoleCtx): void {
  if (!tags) return;
  const verbs = lowerTagValues(tags, 'verbs');
  const triggers = lowerTagValues(tags, 'triggers');
  const targets = lowerTagValues(tags, 'targets');
  const conditions = lowerTagValues(tags, 'conditions');
  const qualifiers = lowerTagValues(tags, 'qualifiers');
  const statusInteractions = tagValues(tags, 'statusInteractions');

  for (const v of verbs) ctx.tags.add(v);
  for (const t of triggers) ctx.tags.add(t);
  for (const t of targets) ctx.tags.add(t);
  for (const c of conditions) ctx.tags.add(c);
  for (const q of qualifiers) ctx.tags.add(q);
  const tagTargets = targets;

  for (const trigger of triggers) {
    parseTriggerRoles(trigger, 'data-tag', ctx);
  }

  const teamTarget = tagTargets.some((t) => t === 'allies' || t === 'adjacent_allies' || t === 'random_ally' || t === 'other');
  const enemyTarget = tagTargets.some((t) => t === 'enemies' || t === 'enemy' || t === 'random_enemy' || t === 'adjacent_enemies');
  const side: Side = teamTarget && enemyTarget ? 'both' : enemyTarget ? 'enemy' : teamTarget ? 'ally' : 'unknown';

  for (const entry of statusInteractions) {
    const [rawStatus, rawVerb] = entry.split('|');
    const statusKey = (rawStatus ?? '').trim();
    const verb = (rawVerb ?? '').trim().toLowerCase();
    if (!verb) continue;
    if (verb === 'grants' || verb === 'inflicts') {
      if (statusKey === '*') {
        if (verb === 'grants') {
          ctx.add('buff', 'data-tag', entry);
          if (teamTarget) ctx.add('support', 'data-tag', entry);
        } else {
          ctx.add('debuff', 'data-tag', entry);
        }
      } else {
        addStatusRolesByName(statusKey, side, 'data-tag', ctx, entry);
      }
    } else if (verb === 'removes') {
      if (statusKey === '*') {
        if (/\bdebuffs?\b/i.test(text)) ctx.add('cleanse', 'data-tag', entry);
        if (/\bbuffs?\b/i.test(text)) ctx.add('dispel', 'data-tag', entry);
      } else {
        const status = normalizeStatusId(statusKey);
        if (status && DEBUFF_SET.has(status)) ctx.add('cleanse', 'data-tag', entry);
        else if (status && BUFF_SET.has(status)) ctx.add('dispel', 'data-tag', entry);
        else {
          ctx.add('cleanse', 'data-tag', entry);
          ctx.add('dispel', 'data-tag', entry);
        }
      }
    } else if (verb === 'prevents') {
      ctx.add('immunity', 'data-tag', entry);
    } else if (verb === 'steals') {
      if (statusKey === '*' || (normalizeStatusId(statusKey) && BUFF_SET.has(normalizeStatusId(statusKey)!))) {
        ctx.add('copy-buff', 'data-tag', entry);
        ctx.add('buff', 'data-tag', entry);
      }
      if (qualifiers.includes('stolen') && /\b(?:stat|stats|attack|intelligence|defense|speed|health)\b/i.test(text)) {
        ctx.add('stat-steal', 'data-tag', entry);
      }
    } else if (verb === 'detonates') {
      ctx.add('damage', 'data-tag', entry);
      ctx.add('indirect-damage', 'data-tag', entry);
    } else if (verb === 'interacts' || verb === 'conditions_on' || verb === 'triggers_off' || verb === 'modifies') {
      if (statusKey && statusKey !== '*') {
        ctx.addDep({ kind: 'status', value: normalizeStatusId(statusKey) ?? statusKey.toLowerCase(), qualifier: 'any', text: `status|${verb}` });
      }
    }
  }

  for (const verb of verbs) {
    const roles = VERB_ROLE_MAP[verb];
    if (roles) {
      for (const role of roles) ctx.add(role, 'data-tag', `verb:${verb}`);
    }
    if (verb === 'stat_change' || verb === 'stat_rule') {
      if (/\bsteal(?:s|ing)?\b|\bdrain(?:s|ing)?\b/i.test(text)) ctx.add('stat-steal', 'data-tag', `verb:${verb}`);
      if (/\b(?:reduce|lower|decrease|subtract|shrink)s?\b[^.]*\b(?:stat|stats|attack|intelligence|defense|speed|health)\b/i.test(text)) {
        ctx.add('debuff', 'data-tag', `verb:${verb}`);
      } else if (enemyTarget && !teamTarget && /\b(?:enemy|enemies|target)\b/i.test(text) && !/\b(?:gain|increase|boost|raise|copy|share)\b/i.test(text)) {
        ctx.add('debuff', 'data-tag', `verb:${verb}`);
      } else {
        ctx.add('stat-gain', 'data-tag', `verb:${verb}`);
      }
    }
    if (verb === 'steal_status' && /\b(?:stat|stats)\b/i.test(text)) ctx.add('stat-steal', 'data-tag', `verb:${verb}`);
    if (verb === 'copy' && /\bstats?\b/i.test(text) && !/\bbuffs?\b/i.test(text)) ctx.add('stat-gain', 'data-tag', `verb:${verb}`);
    if (verb === 'heal' && teamTarget) ctx.add('support', 'data-tag', `verb:${verb}`);
    if ((verb === 'apply_status' || verb === 'status_modifier') && /\b(?:buff|buffs)\b/i.test(text)) ctx.add('buff', 'data-tag', `verb:${verb}`);
    if ((verb === 'apply_status' || verb === 'status_modifier') && /\b(?:debuff|debuffs|afflict)\b/i.test(text)) ctx.add('debuff', 'data-tag', `verb:${verb}`);
    if ((verb === 'damage_modifier' || verb === 'attack') && /\bspells?\b/i.test(text)) ctx.add('spell-damage', 'data-tag', `verb:${verb}`);
    if (verb === 'damage_modifier' && /\battacks?\b/i.test(text)) ctx.add('attack-damage', 'data-tag', `verb:${verb}`);
    if (verb === 'damage_modifier' && /\bindirect\b/i.test(text)) ctx.add('indirect-damage', 'data-tag', `verb:${verb}`);
    if ((verb === 'spell_modifier' || verb === 'cast') && /\bdamage\b/i.test(text)) ctx.add('spell-damage', 'data-tag', `verb:${verb}`);
  }

  // Condition tags → dependencies (value unknown from tags; IR conditions carry explicit values).
  for (const c of conditions) {
    if (c === 'race_is') ctx.addDep({ kind: 'race', qualifier: 'any', text: 'condition:race_is' });
    else if (c === 'class_is') ctx.addDep({ kind: 'class', qualifier: 'any', text: 'condition:class_is' });
    else if (c === 'team_composition') ctx.addDep({ kind: 'team', qualifier: 'team', text: 'condition:team_composition' });
    else if (c === 'equipment') ctx.addDep({ kind: 'equipment', qualifier: 'self', text: 'condition:equipment' });
  }

  // Multi-target curated tag (if a meaningful role exists, mark aoe).
  const multi = tagTargets.some((t) => t === 'enemies' || t === 'allies' || t.startsWith('adjacent'));
  if (multi) {
    const hasAnyEffect = ['damage', 'heal', 'buff', 'debuff', 'control', 'barrier', 'cleanse', 'stat-gain'].some((r) => ctx.hasRole(r as RoleId));
    if (hasAnyEffect) ctx.add('aoe', 'data-tag', 'multi-target');
  }
}

// ---------------------------------------------------------------------------
// Narrow keyword fallback (never labeled modeled)
// ---------------------------------------------------------------------------

const UTILITY_TEXT = /\b(?:does nothing|do nothing|no effect|purely cosmetic|flavor text)\b/i;

function extractTextFallback(text: string, ctx: RoleCtx): void {
  const t = (text ?? '').trim();
  if (!t) return;
  if (UTILITY_TEXT.test(t)) {
    ctx.addUtility('utility text');
    return;
  }
  const add = (role: RoleId, re: RegExp, detail: string) => {
    if (ctx.hasRole(role)) return;
    if (re.test(t)) ctx.add(role, 'text-fallback', detail);
  };
  const addDep = (dep: EffectDependency) => ctx.addDep(dep);

  // Healing / sustain.
  add('heal', /\b(?:heal(?:s|ed|ing)?|restore(?:s|d)?)\b[^.]*\b(?:health|hp|allies|ally|target|creature|creatures)\b/i, 'heal keyword');
  add('leech', /\bleech(?:es|ed|ing)?\b/i, 'leech keyword');
  add('mending', /\bmending\b/i, 'mending keyword');

  // Damage kinds.
  if (/\b(?:deals?|take(?:s)?|inflicts?|damage equal to)\b[^.]*\bdamage\b/i.test(t) || /\bdamage\b[^.]*\b(?:equal to|based on)\b/i.test(t)) {
    add('damage', /[\s\S]/, 'damage keyword');
    if (/\battacks?\b/i.test(t)) add('attack-damage', /[\s\S]/, 'attack damage keyword');
    if (/\bspells?\b/i.test(t)) add('spell-damage', /[\s\S]/, 'spell damage keyword');
    if (/\bindirect\b/i.test(t)) add('indirect-damage', /[\s\S]/, 'indirect damage keyword');
    if (/\ball (?:enemies|creatures)\b|\beach enemy\b/i.test(t)) add('aoe', /[\s\S]/, 'AoE keyword');
  }
  add('crit', /\b(?:critical hit chance|crit(?:ical)? chance|chance to (?:deal a )?critical|always (?:deal a )?critical)\b/i, 'crit chance keyword');
  add('crit-payoff', /\b(?:critical (?:hit )?damage|critical hits? deal|bonus (?:damage|effect)[^.]*critical|after (?:landing )?a critical)\b/i, 'crit payoff keyword');

  // Buffs / support.
  add('buff', /\b(?:random buff|gains? (?:a |an )?(?:random )?buff|buffs?)\b/i, 'buff keyword');
  add('cleanse', /\bdebuffs?\b[^.]*\b(?:removed|cleansed)\b|\bcleanses?\b|\bremoves? (?:a |one |all )?(?:of )?(?:the )?(?:target'?s )?debuffs?\b/i, 'cleanse keyword');
  add('dispel', /\bbuffs?\b[^.]*\b(?:removed|dispelled|stolen)\b|\bdispels?\b|\bremoves? (?:all )?(?:the )?(?:enemy'?s |target'?s )?buffs?\b/i, 'dispel keyword');
  add('copy-buff', /\bcop(?:y|ies)\b[^.]*\bbuffs?\b|\bspreads?[^.]*\bbuffs?\b|\bgains? copies of\b[^.]*\bbuffs?\b/i, 'copy buff keyword');
  add('stat-gain', /\b(?:gain(?:s|ed|ing)?|increases?|raises?|boosts?)\b[^.]*\b(?:attack|intelligence|defense|speed|health|stats?)\b/i, 'stat gain keyword');
  add('stat-steal', /\bsteals?\b[^.]*\b(?:stat|stats|attack|intelligence|defense|speed|health)\b/i, 'stat steal keyword');

  // Defense.
  add('defense', /\b(?:takes?|take)\s+\d+%\s+less\s+damage\b|\bdamage reduction\b|\bless damage\b|\breduces? damage taken\b/i, 'damage reduction keyword');
  add('dodge', /\bdodg(?:e|es|ing)\b/i, 'dodge keyword');
  add('avoid', /\b(?:negat(?:e|es)|avoid(?:s)?|ignore)\b[^.]*\b(?:damage|attack|spell|hit)\b/i, 'avoid keyword');
  add('taunt', /\btaunt(?:s|ing)?\b|\bprovok(?:e|es|ing)\b/i, 'taunt keyword');
  add('immunity', /\bimmune\b|\bcannot be (?:afflicted|frozen|silenced|stunned|slept|feared|confused|poisoned|burned|bleeding)\b/i, 'immunity keyword');
  add('barrier', /\bbarrier\b/i, 'barrier keyword');

  // Control / debuffs.
  add('hard-control', /\b(?:freeze|freezes|frozen|stun(?:s|ned)?|sleep(?:s|ing)?|silence(?:s|d)?|scorned|petrif(?:y|ied)|cannot act|unable to act|prevent(?:s)? [^.]* from (?:acting|attacking|casting)|lose[sd]? (?:its|their|a) turn)\b/i, 'hard control keyword');
  add('control', /\b(?:control|stun|freeze|frozen|silence|sleep|snare|fear|confus|taunt|provoke)\b/i, 'control keyword');
  add('debuff', /\bdebuffs?\b|\bafflict(?:s|ed|ing)?\b|\bweak\b|\bvulnerable\b|\bpoisoned\b|\bburning\b|\bbleeding\b/i, 'debuff keyword');

  // Packages.
  add('minions', /\bminions?\b|\bsummons?\b/i, 'minions keyword');
  add('reflect', /\breflect(?:s|ed|ing)?\b|\bcounter(?:-?attack|s|ed)?\b|\bredirect(?:s|ed)?\b/i, 'reflect/counter keyword');
  add('extra-attack', /\bextra attacks?\b|\badditional attacks?\b|\battacks?[^.]*additional times?\b/i, 'extra attack keyword');
  add('extra-cast', /\bextra casts?\b|\badditional casts?\b|\bcasts?[^.]*additional times?\b/i, 'extra cast keyword');
  add('extra-turn', /\bextra turns?\b|\badditional turns?\b|\bacts? again\b/i, 'extra turn keyword');
  add('timeline', /\btimeline\b/i, 'timeline keyword');
  add('resurrect', /\bresurrect(?:s|ed|ion)?\b|\brevive(?:s|d)?\b|\breborn\b/i, 'resurrect keyword');
  add('kill', /\bexecute(?:s|d)?\b|\binstantly kill|\bkill(?:s|ed)? (?:an? )?(?:enemy|target|creature)\b/i, 'kill keyword');
  add('charges', /\bcharges?\b/i, 'charges keyword');
  add('arcane', /\barcane\b/i, 'arcane keyword');
  add('economy', /\bdoes not consume\b|\bwithout consuming\b|\brefund|\baction limit\b|\bresource\b/i, 'economy keyword');

  // Class/race dependency text fallback (only with explicit value wording).
  const raceAll = /\ball (?:of your )?(?:allies|creatures|party members?) are ([A-Z][A-Za-z'-]+)/.exec(t);
  if (raceAll) addDep({ kind: 'race', value: raceAll[1], qualifier: 'allies', requiresAll: true, text: 'text-fallback' });
  const classAll = /\ball (?:of your )?(?:allies|creatures|party members?) are ([A-Z][A-Za-z'-]+)(?: class)?/.exec(t);
  if (classAll && !raceAll) addDep({ kind: 'class', value: classAll[1], qualifier: 'allies', requiresAll: true, text: 'text-fallback' });
}

// ---------------------------------------------------------------------------
// Archetype hints from generic roles/tags/statuses
// ---------------------------------------------------------------------------

function deriveArchetypeHints(ctx: RoleCtx, text: string): ArchetypeId[] {
  const out = new Set<ArchetypeId>(ctx.archetypes);
  const has = (r: RoleId) => ctx.hasRole(r);
  if (has('dodge') || ctx.statuses.has('agile') || ctx.tags.has('dodge') || ctx.tags.has('evasion')) out.add('dodge');
  if (ctx.triggers.has('after_dodge') || /after [^.]*dodg/i.test(text)) out.add('on-dodge');
  if (ctx.statuses.has('confused') || ctx.tags.has('confused') || ctx.tags.has('redirect_target') || /\bconfus|\bchaos\b/i.test(text)) out.add('confusion');
  if (has('control') || has('hard-control') || ctx.tags.has('prevent_action') || ctx.tags.has('provoke')) out.add('control');
  if (has('crit') || ctx.tags.has('crit') || ctx.tags.has('crit_chance_modifier')) out.add('crit');
  if (has('buff') || has('support') || has('cleanse') || has('copy-buff')) out.add('support');
  if (has('heal') || has('leech') || has('mending') || ctx.statuses.has('leeching') || ctx.statuses.has('mending')) out.add('healing');
  if (has('minions') || ctx.tags.has('summon_minion') || ctx.tags.has('minion')) out.add('minions');
  if (has('barrier') || ctx.statuses.has('barrier')) out.add('barrier');
  if (has('reflect')) out.add('reflect');
  if (has('stat-steal')) out.add('stat-steal');
  if (has('extra-attack') || has('extra-cast') || has('extra-turn')) out.add('extra-actions');
  if (has('timeline')) out.add('timeline');
  if (has('resurrect') || ctx.triggers.has('after_resurrected')) out.add('resurrect');
  return ARCHETYPE_IDS.filter((id) => out.has(id));
}

// ---------------------------------------------------------------------------
// Main extraction
// ---------------------------------------------------------------------------

function coverageFromModel(model: RoleModelLike): CoverageCounts {
  if (model.ir) {
    const sum = summarizeEffectIR(model.ir);
    return finalizeCoverage({ exact: sum.exact, approx: sum.approx, unmodeled: sum.unmodeled });
  }
  const c = model.coverage;
  if (c && (typeof c.exact === 'number' || typeof c.approx === 'number' || typeof c.unmodeled === 'number')) {
    return finalizeCoverage({ exact: c.exact ?? 0, approx: c.approx ?? 0, unmodeled: c.unmodeled ?? 0 });
  }
  return zeroCoverage();
}

/** Derive generic, provenance-aware role facts for any analyzed effect model. */
export function roleTagsForModel(model: RoleModelLike, input: RoleTagInput = {}): EffectRoleFacts {
  const ctx = makeCtx();
  const text = (input.text ?? '').trim();
  if (input.archetypes) for (const a of input.archetypes) ctx.archetypes.add(a);
  const ir = model.ir;
  if (ir) {
    for (const tag of ir.tags ?? []) ctx.tags.add(String(tag).toLowerCase());
  }
  extractIR(ir, ctx);
  // Contract: a pure utility/no-op IR (doNothing only) never contributes strength from tags/text.
  const utilityOnlyIR = !!ir && ir.clauses.length > 0
    && !ir.clauses.some((c) => c.actions.some((a) => a.type !== 'doNothing'));
  if (utilityOnlyIR) {
    for (const clause of ir!.clauses) {
      for (const action of clause.actions) {
        if (action.type === 'doNothing') ctx.addUtility(action.reason || clause.unmodeledReason || 'utility/no-op');
      }
    }
  } else {
    extractCuratedTags(input.tags, text, ctx);
    if (input.textFallback !== false) extractTextFallback(text, ctx);
  }

  // Additional note from legacy ignored text when IR has no unmodeled reasons.
  if (!ctx.utility && model.ignored && coverageFromModel(model).unmodeled > 0) {
    ctx.addUtility(model.ignored);
  }

  const roles: Partial<Record<RoleId, RoleEvidenceSource[]>> = {};
  for (const role of ROLE_IDS) {
    const sources = ctx.roleSources.get(role);
    if (sources && sources.size > 0) roles[role] = [...sources];
  }
  const roleList = ROLE_IDS.filter((r) => roles[r] != null);
  const coverage = coverageFromModel(model);
  const archetypes = deriveArchetypeHints(ctx, text);
  const facts: EffectRoleFacts = {
    roles: roles as Record<RoleId, RoleEvidenceSource[]>,
    roleList,
    evidence: ctx.evidence,
    dependencies: ctx.dependencies,
    archetypes,
    utility: ctx.utility,
    utilityReasons: [...ctx.utilityReasons],
    scaling: (['health', 'attack', 'intelligence', 'defense', 'speed'] as const).filter((s) => ctx.scaling.has(s)),
    coverage,
    tags: [...ctx.tags],
  };
  return facts;
}

export function factsHaveRole(facts: EffectRoleFacts | null | undefined, role: RoleId): boolean {
  return !!facts && facts.roleList.includes(role);
}

/** Convenience: roles whose evidence includes a given provenance source. */
export function rolesBySource(facts: EffectRoleFacts, source: RoleEvidenceSource): RoleId[] {
  return facts.roleList.filter((r) => facts.roles[r]?.includes(source));
}

// ---------------------------------------------------------------------------
// Curated per-kind helpers (memoized per source object/rank)
// ---------------------------------------------------------------------------

const traitFactsCache = new WeakMap<Trait, EffectRoleFacts>();
export function roleTagsForTrait(trait: Trait): EffectRoleFacts {
  const hit = traitFactsCache.get(trait);
  if (hit) return hit;
  const model = analyzeTrait(trait);
  const archetypes = ARCHETYPE_IDS.filter((id) => archetypeTraitMatches(trait, id));
  const facts = roleTagsForModel(model, { text: trait.text, tags: trait.tags, archetypes });
  traitFactsCache.set(trait, facts);
  return facts;
}

const spellFactsCache = new WeakMap<Spell, EffectRoleFacts>();
export function roleTagsForSpell(spell: Spell): EffectRoleFacts {
  const hit = spellFactsCache.get(spell);
  if (hit) return hit;
  const model = analyzeSpell(spell);
  const facts = roleTagsForModel(model, { text: spell.text, tags: spell.tags });
  spellFactsCache.set(spell, facts);
  return facts;
}

const perkFactsCache = new Map<string, EffectRoleFacts>();
export function roleTagsForPerk(perk: Perk, rank: number): EffectRoleFacts {
  const key = `${perk.id}|${Math.max(1, Math.floor(rank || 1))}`;
  const hit = perkFactsCache.get(key);
  if (hit) return hit;
  const model = analyzePerk(perk, rank);
  const facts = roleTagsForModel(model, { text: perk.text, tags: perk.tags });
  if (perkFactsCache.size > 512) perkFactsCache.clear();
  perkFactsCache.set(key, facts);
  return facts;
}

const relicFactsCache = new Map<string, EffectRoleFacts>();
export function roleTagsForRelic(relic: Relic, rank: number): EffectRoleFacts {
  const key = `${relic.id}|${Math.max(1, Math.floor(rank || 1))}`;
  const hit = relicFactsCache.get(key);
  if (hit) return hit;
  const model = analyzeRelic(relic, rank);
  const unlockedText = (relic.ranks ?? []).filter((r) => r.rank <= rank && r.text).map((r) => r.text).join(' ');
  const base = roleTagsForModel(model, { text: unlockedText });
  let facts = base;
  // The Relic's passive stat bonus is modeled even when no rank line has unlocked yet.
  if (model.statBonus && !base.roleList.includes('stat-gain')) {
    const roles = { ...base.roles, 'stat-gain': [...(base.roles['stat-gain'] ?? []), 'ir-exact' as const] };
    const coverage = base.coverage.total === 0
      ? finalizeCoverage({ exact: 1, approx: 0, unmodeled: 0 })
      : base.coverage;
    facts = {
      ...base,
      roles,
      roleList: ROLE_IDS.filter((r) => roles[r] != null),
      evidence: [...base.evidence, { role: 'stat-gain', source: 'ir-exact' as const, detail: `${relic.statBonus} stat bonus` }],
      coverage,
    };
  }
  if (relicFactsCache.size > 256) relicFactsCache.clear();
  relicFactsCache.set(key, facts);
  return facts;
}

const gemPropFactsCache = new WeakMap<GemProp, EffectRoleFacts>();
export function roleTagsForGemProp(prop: GemProp): EffectRoleFacts {
  const hit = gemPropFactsCache.get(prop);
  if (hit) return hit;
  const model = analyzeGemProp(prop);
  const facts = roleTagsForModel(model, { text: prop.text, tags: { verbs: [], statusInteractions: [] } });
  gemPropFactsCache.set(prop, facts);
  return facts;
}

const artifactModFactsCache = new WeakMap<ArtifactMod, EffectRoleFacts>();
export function roleTagsForArtifactMod(mod: ArtifactMod): EffectRoleFacts {
  const hit = artifactModFactsCache.get(mod);
  if (hit) return hit;
  const model = analyzeArtifactMod(mod);
  const facts = roleTagsForModel(model, { text: mod.text });
  artifactModFactsCache.set(mod, facts);
  return facts;
}

const cardTierFactsCache = new Map<string, EffectRoleFacts>();
export function roleTagsForCardTier(card: CardSet, tier: number): EffectRoleFacts {
  const key = `${card.id}|${tier}`;
  const hit = cardTierFactsCache.get(key);
  if (hit) return hit;
  const def = card.tiers.find((t) => t.tier === tier);
  const text = def?.text ?? '';
  const model = analyzeGenericText(`${card.family} Tier ${tier}`, text);
  const facts = roleTagsForModel(model, { text, textFallback: true });
  if (cardTierFactsCache.size > 512) cardTierFactsCache.clear();
  cardTierFactsCache.set(key, facts);
  return facts;
}

/** Role facts for raw effect text (used by tests/tools; text-only fallback provenance). */
export function roleTagsForText(name: string, text: string): EffectRoleFacts {
  void name;
  const ctx = makeCtx();
  const clean = (text ?? '').trim();
  extractTextFallback(clean, ctx);
  const roles: Partial<Record<RoleId, RoleEvidenceSource[]>> = {};
  for (const role of ROLE_IDS) {
    const sources = ctx.roleSources.get(role);
    if (sources && sources.size > 0) roles[role] = [...sources];
  }
  return {
    roles: roles as Record<RoleId, RoleEvidenceSource[]>,
    roleList: ROLE_IDS.filter((r) => roles[r] != null),
    evidence: ctx.evidence,
    dependencies: ctx.dependencies,
    archetypes: deriveArchetypeHints(ctx, clean),
    utility: ctx.utility,
    utilityReasons: [...ctx.utilityReasons],
    scaling: [],
    coverage: zeroCoverage(),
    tags: [...ctx.tags],
  };
}

export { zeroCoverage as emptyCoverage };

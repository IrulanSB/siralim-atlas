/**
 * Advisor picker recommendations (spell pickers + role-based ranking helpers).
 *
 * Locked policy:
 *   - Unmodeled spells/effects are excluded from recommendations.
 *   - Approx coverage is allowed, badged in the reason line, slightly penalized,
 *     and exact wins ties.
 *   - Recommendations score static role coverage + team needs; they are marked
 *     heuristic (not simulated). Charge/duplicate/class/caster mismatches are
 *     visible reasons/warnings, never hidden.
 *   - `recommendationsForPicker` returns the exact `SpellRecommendationInput`
 *     shape expected by `features/workbench/spellPicker.ts`.
 */
import type { AppData, Build, DataIndexes, Perk, Relic, Trait } from '../types';
import { effectiveBaseStats, effectiveCreatureClass, swapClassFromProp } from '../build';
import { gemClassPermission } from '../gems';
import { gemSwappedClass } from '../pickerUtils';
import { spellFacts, type SpellFacts } from '../sim/effectTaxonomy';
import { spellIsUnmodeled } from '../spellFilters';
import { analyzePerk, analyzeRelic, analyzeGenericText } from '../sim/effects';
import {
  ROLE_GROUPS, ROLE_LABELS, roleLabel, roleTagsForCardTier, roleTagsForGemProp, roleTagsForPerk, roleTagsForRelic,
  roleTagsForSpell, roleTagsForTrait, type EffectRoleFacts, type RoleGroupId, type RoleId,
} from './roles';
import { buildTeamProfile } from './profile';
import type { CoverageCounts, TeamProfile } from './types';

export type SpellPickerMode = 'gem' | 'artifact' | 'nether';

export interface SpellRecommendationInput {
  orderedIds?: readonly string[];
  scores?: Record<string, number>;
  reasons?: Record<string, string>;
  heuristic?: boolean;
  title?: string;
  maxPinned?: number;
}

export interface SpellRecommendation {
  id: string;
  name: string;
  klass: string;
  score: number;
  reasons: string[];
  warnings: string[];
  coverageTier: 'exact' | 'approx' | 'unmodeled';
  exact: boolean;
  approx: boolean;
  facts: SpellFacts;
}

export interface SpellRecommendationContext {
  mode: SpellPickerMode;
  slotIndex: number;
  build: Build;
  data: AppData;
  index: DataIndexes;
  profile?: TeamProfile | null;
  /** Optional candidate spell pool (defaults to data.spells). */
  spells?: readonly import('../types').Spell[];
  effectiveClass?: string | null;
  swappedClass?: string | null;
  currentGemIndex?: number;
  currentSpellId?: string | null;
  duplicateBySpell?: ReadonlyMap<string, number[]> | Record<string, number[]>;
  gemSpellUsage?: ReadonlyMap<string, number[]> | Record<string, number[]>;
  usedSpellIds?: ReadonlySet<string> | readonly string[];
  /** Optional custom pool restriction (spell ids allowed). */
  candidateSpellIds?: readonly string[] | null;
  /** Alias for candidateSpellIds. */
  customPoolIds?: readonly string[] | null;
  casterAttack?: number | null;
  casterIntelligence?: number | null;
  maxResults?: number;
}

export interface SpellRecommendationResult {
  mode: SpellPickerMode;
  slotIndex: number;
  ordered: SpellRecommendation[];
  orderedIds: string[];
  scores: Record<string, number>;
  reasons: Record<string, string>;
  warnings: Record<string, string[]>;
  excludedUnmodeled: string[];
  recommendation: SpellRecommendationInput;
  meta: {
    effectiveClass: string | null;
    swappedClass: string | null;
    missingGroups: RoleGroupId[];
    casterPrimary: 'attack' | 'intelligence' | 'balanced' | null;
    needs: RoleId[];
    customPoolNote: string | null;
  };
}

const ROLE_SCORE: Partial<Record<RoleId, number>> = {
  damage: 1.6,
  'spell-damage': 0.6,
  'attack-damage': 0.6,
  'indirect-damage': 1.0,
  aoe: 1.1,
  crit: 0.7,
  'crit-payoff': 0.4,
  heal: 1.7,
  leech: 1.2,
  mending: 1.0,
  buff: 1.1,
  support: 0.9,
  cleanse: 1.1,
  'stat-gain': 1.0,
  'copy-buff': 1.2,
  dispel: 0.8,
  defense: 1.1,
  dodge: 0.9,
  avoid: 1.2,
  taunt: 0.8,
  immunity: 1.2,
  control: 1.5,
  'hard-control': 1.3,
  debuff: 0.7,
  barrier: 1.5,
  minions: 1.1,
  reflect: 0.9,
  'stat-steal': 1.1,
  'extra-attack': 0.9,
  'extra-cast': 1.1,
  'extra-turn': 1.3,
  timeline: 0.9,
  resurrect: 1.1,
  charges: 0.4,
  arcane: 0.6,
  economy: 0.3,
  kill: 1.0,
};

const GROUP_GAP_WEIGHT: Record<RoleGroupId, number> = {
  damage: 3.2,
  crit: 0.8,
  healing: 2.4,
  support: 1.4,
  defense: 2.6,
  control: 2.2,
  utility: 0.8,
};

function toIndexRecord(map: ReadonlyMap<string, number[]> | Record<string, number[]> | undefined): Record<string, number[]> {
  if (!map) return {};
  if (map instanceof Map) {
    const out: Record<string, number[]> = {};
    for (const [k, v] of map) out[k] = [...v];
    return out;
  }
  return map as Record<string, number[]>;
}

function toIdSet(ids: ReadonlySet<string> | readonly string[] | undefined): Set<string> {
  if (!ids) return new Set();
  return ids instanceof Set ? new Set(ids) : new Set(ids);
}

interface NeedModel {
  need: Partial<Record<RoleId, number>>;
  groupNeed: Record<RoleGroupId, number>;
  missingGroups: RoleGroupId[];
  needs: RoleId[];
}

function buildNeedModel(profile: TeamProfile): NeedModel {
  const need: Partial<Record<RoleId, number>> = {};
  const groupNeed = {} as Record<RoleGroupId, number>;
  const missingGroups: RoleGroupId[] = [];
  for (const group of ROLE_GROUPS) {
    const coverage = profile.roleGroups[group.id];
    let weight: number;
    if (profile.empty) {
      weight = group.id === 'utility' ? 0.1 : 0.35;
    } else if (!coverage.present) {
      weight = GROUP_GAP_WEIGHT[group.id];
      if (group.id !== 'crit' && group.id !== 'utility') missingGroups.push(group.id);
    } else if (profile.filledSlots >= 3 && coverage.slots.length <= 1) {
      weight = 0.75;
    } else {
      weight = 0.15;
    }
    groupNeed[group.id] = weight;
    for (const role of group.roles) {
      need[role] = Math.max(need[role] ?? 0, weight);
    }
  }
  // Specific extra needs for common support roles when the group is present but thin.
  const needs = (Object.keys(need) as RoleId[]).filter((r) => (need[r] ?? 0) >= 1).sort((a, b) => (need[b] ?? 0) - (need[a] ?? 0));
  return { need, groupNeed, missingGroups, needs };
}

interface RoleScoreOpts {
  /** Role score map replaced/extra; default ROLE_SCORE. */
  extraRoleBonus?: Partial<Record<RoleId, number>>;
  excludeUnmodeled?: boolean;
  /** Do not apply the generic coverage penalty/bonus (caller handles). */
  skipCoverage?: boolean;
}

interface RoleScoreResult {
  score: number;
  reasons: string[];
  warnings: string[];
  coverageTier: 'exact' | 'approx' | 'unmodeled';
  roleScore: number;
  needScore: number;
}

function scoreRolesWithNeeds(
  facts: EffectRoleFacts,
  needModel: NeedModel,
  opts: RoleScoreOpts = {},
): RoleScoreResult | null {
  const coverage = facts.coverage;
  const tier: 'exact' | 'approx' | 'unmodeled' = coverage.total === 0
    ? 'unmodeled'
    : coverage.unmodeled >= coverage.total
      ? 'unmodeled'
      : (coverage.unmodeled > 0 || coverage.approx > 0) ? 'approx' : 'exact';
  if (opts.excludeUnmodeled !== false && (tier === 'unmodeled' || coverage.unmodeled > 0)) return null;
  const roles = facts.roleList;
  let roleScore = 0;
  let needScore = 0;
  const matchedNeeds: string[] = [];
  for (const role of roles) {
    roleScore += (ROLE_SCORE[role] ?? 0.2) + (opts.extraRoleBonus?.[role] ?? 0);
    const n = needModel.need[role] ?? 0.15;
    if (n >= 0.7) {
      needScore += n * 1.25;
      // Identify group gap wording.
      const group = ROLE_GROUPS.find((g) => g.roles.includes(role) && (needModel.groupNeed[g.id] ?? 0) >= 1);
      if (group) matchedNeeds.push(group.label);
    }
  }
  const reasons: string[] = [];
  const warnings: string[] = [];
  if (roles.length > 0) {
    const sortedRoles = [...roles].sort((a, b) => (ROLE_SCORE[b] ?? 0) - (ROLE_SCORE[a] ?? 0));
    reasons.push(sortedRoles.slice(0, 3).map(roleLabel).join(', '));
  }
  if (matchedNeeds.length > 0) {
    reasons.push(`Covers ${[...new Set(matchedNeeds)].slice(0, 2).join(' & ')} need`);
  }
  let coverageScore = 0;
  if (!opts.skipCoverage) {
    if (tier === 'exact') { coverageScore = 0.4; reasons.push('Exact coverage'); }
    else { coverageScore = -0.4; reasons.push('Approx coverage — modeled with assumptions'); }
  }
  const score = roleScore + needScore + coverageScore;
  return { score, reasons, warnings, coverageTier: tier, roleScore, needScore };
}

function spellRolesForScoring(spell: import('../types').Spell, facts: SpellFacts): { roles: RoleId[]; roleFacts: EffectRoleFacts } {
  const roleFacts = roleTagsForSpell(spell);
  const roles = new Set<RoleId>(roleFacts.roleList);
  const c = facts.concepts;
  if (c.damage) { roles.add('damage'); roles.add('spell-damage'); }
  if (c.aoe) roles.add('aoe');
  if (c['hard-control']) { roles.add('control'); roles.add('hard-control'); }
  if (c.debuff) roles.add('debuff');
  if (c.control) roles.add('control');
  if (c.barrier) roles.add('barrier');
  if (c.cleanse) roles.add('cleanse');
  if (c.dispel) roles.add('dispel');
  if (c.resurrect) roles.add('resurrect');
  if (c.minions) roles.add('minions');
  if (c.timeline) roles.add('timeline');
  if (c.charges) roles.add('charges');
  if (c.arcane) roles.add('arcane');
  if (c.kill) roles.add('kill');
  if (c['extra-attack']) roles.add('extra-attack');
  if (c['extra-cast']) roles.add('extra-cast');
  if (c['extra-action']) roles.add('extra-turn');
  if (c['stat-buff']) roles.add('stat-gain');
  if (c['stat-debuff']) roles.add('debuff');
  if (c['stat-steal']) roles.add('stat-steal');
  if (c['copy-buff'] || c['steal-buff']) { roles.add('copy-buff'); roles.add('buff'); }
  if (c.buff) roles.add('buff');
  if (c['ally-heal']) roles.add('heal');
  const statuses = new Set(facts.statusesApplied.map((s) => s.status));
  if (statuses.has('leeching')) roles.add('leech');
  if (statuses.has('mending')) roles.add('mending');
  if (statuses.has('agile')) roles.add('dodge');
  if (statuses.has('savage')) roles.add('crit');
  if (statuses.has('barrier')) roles.add('barrier');
  if (statuses.has('immune')) roles.add('immunity');
  if (statuses.has('shelled') || statuses.has('invisible') || statuses.has('repelling')) roles.add('avoid');
  if (statuses.has('protected') || statuses.has('defensive') || statuses.has('warded')) roles.add('defense');
  if (statuses.has('rebirth')) roles.add('resurrect');
  if (statuses.has('arcane')) roles.add('arcane');
  if (roles.has('heal') || roles.has('buff') || roles.has('barrier') || roles.has('cleanse')) roles.add('support');
  return { roles: [...roles], roleFacts };
}

function modeTitle(mode: SpellPickerMode): string {
  switch (mode) {
    case 'gem': return 'Recommended for this slot';
    case 'artifact': return 'Recommended for the Artifact Spell Slot';
    case 'nether': return 'Recommended for the Nether Stone';
    default: return 'Recommended for this slot';
  }
}

export function compareSpellRecommendations(a: SpellRecommendation, b: SpellRecommendation): number {
  if (b.score !== a.score) return b.score - a.score;
  if (a.exact !== b.exact) return a.exact ? -1 : 1;
  return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
}

/** Score and order spell candidates for a Workbench spell picker. */
export function recommendSpells(ctx: SpellRecommendationContext): SpellRecommendationResult {
  const { mode, slotIndex, build, data, index } = ctx;
  const profile = ctx.profile ?? buildTeamProfile(build, data, index);
  const slot = build.party[slotIndex] ?? null;
  const effectiveClass = ctx.effectiveClass !== undefined
    ? ctx.effectiveClass
    : slot ? effectiveCreatureClass(slot, index) : null;
  let swappedClass = ctx.swappedClass;
  let currentGem = null as (typeof slot extends null ? never : NonNullable<typeof slot>['gems'][number] | null);
  if (mode === 'gem' && slot && ctx.currentGemIndex != null) {
    currentGem = slot.gems?.[ctx.currentGemIndex] ?? null;
    if (swappedClass === undefined && currentGem) swappedClass = gemSwappedClass(currentGem, index.gemPropById);
  }
  swappedClass = swappedClass ?? null;

  const baseStats = slot ? effectiveBaseStats(slot, index) : null;
  const attack = ctx.casterAttack ?? baseStats?.attack ?? null;
  const intelligence = ctx.casterIntelligence ?? baseStats?.intelligence ?? null;
  let casterPrimary: 'attack' | 'intelligence' | 'balanced' | null = null;
  if (attack != null && intelligence != null) {
    if (attack > intelligence * 1.15) casterPrimary = 'attack';
    else if (intelligence > attack * 1.15) casterPrimary = 'intelligence';
    else casterPrimary = 'balanced';
  }

  const needModel = buildNeedModel(profile);

  // Duplicate / usage maps.
  const dupRecord = toIndexRecord(ctx.duplicateBySpell ?? (mode === 'gem' && slot
    ? (() => {
        const m: Record<string, number[]> = {};
        slot.gems.forEach((g, gi) => {
          if (!g.spellId) return;
          (m[g.spellId] ?? (m[g.spellId] = [])).push(gi);
        });
        return m;
      })()
    : undefined));
  const gemUsage = toIndexRecord(ctx.gemSpellUsage ?? (mode === 'artifact' && slot
    ? (() => {
        const m: Record<string, number[]> = {};
        slot.gems.forEach((g, gi) => {
          if (!g.spellId) return;
          (m[g.spellId] ?? (m[g.spellId] = [])).push(gi);
        });
        return m;
      })()
    : undefined));
  let usedSet = toIdSet(ctx.usedSpellIds);
  if (mode === 'nether' && ctx.usedSpellIds === undefined) {
    usedSet = new Set();
    build.party.forEach((s, si) => {
      if (!s.nether?.enabled) return;
      (s.nether.spellIds ?? []).forEach((sid, k) => {
        if (!sid) return;
        if (si === slotIndex && sid === ctx.currentSpellId) return;
        usedSet.add(sid);
      });
    });
  }
  // Artifact usage in other slots is a minor duplicate warning.
  const artifactUsageOtherSlots = new Set<string>();
  if (mode === 'artifact') {
    build.party.forEach((s, si) => {
      if (si === slotIndex) return;
      if (s.artifact?.spellSlotId) artifactUsageOtherSlots.add(s.artifact.spellSlotId);
    });
  }

  const customPool = ctx.candidateSpellIds ?? ctx.customPoolIds ?? null;
  const poolSet = customPool ? new Set(customPool) : null;
  const poolSpells = (ctx.spells ?? data.spells).filter((s) => !poolSet || poolSet.has(s.id));

  const ranked: SpellRecommendation[] = [];
  const excludedUnmodeled: string[] = [];
  let customPoolNote: string | null = null;
  let poolModeledCount = 0;

  for (const spell of poolSpells) {
    const facts = spellFacts(spell);
    if (spellIsUnmodeled(facts)) {
      excludedUnmodeled.push(spell.id);
      continue;
    }
    poolModeledCount += 1;
    const { roles, roleFacts } = spellRolesForScoring(spell, facts);
    const roleSet = new Set(roles);
    const coverage = facts.coverage;
    const coverageTier: 'exact' | 'approx' | 'unmodeled' =
      coverage.tier === 'exact' && !coverage.hasUnmodeled ? 'exact'
        : coverage.tier === 'unmodeled' ? 'unmodeled' : 'approx';

    const reasons: string[] = [];
    const warnings: string[] = [];

    // Base role score + team-need score.
    let roleScore = 0;
    let needScore = 0;
    const matchedGroups: string[] = [];
    for (const role of roles) {
      roleScore += ROLE_SCORE[role] ?? 0.2;
      const n = needModel.need[role] ?? 0.15;
      if (n >= 0.7) {
        needScore += n * 1.25;
        const grp = ROLE_GROUPS.find((g) => g.roles.includes(role) && (needModel.groupNeed[g.id] ?? 0) >= 1);
        if (grp) matchedGroups.push(grp.label);
      }
    }
    const hasDamageRole = roleSet.has('damage') || roleSet.has('aoe') || roleSet.has('spell-damage') || roleSet.has('attack-damage') || roleSet.has('indirect-damage');
    if (hasDamageRole) {
      roleScore += facts.damageTier * 0.55;
      if (facts.specialScaling) roleScore += 0.5;
    }
    const sortedRoles = [...roles].sort((a, b) => (ROLE_SCORE[b] ?? 0) - (ROLE_SCORE[a] ?? 0));
    if (sortedRoles.length > 0) {
      reasons.push(sortedRoles.slice(0, 3).map((r) => ROLE_LABELS[r] ?? roleLabel(r)).join(', '));
    }
    if (matchedGroups.length > 0) {
      reasons.push(`Covers ${[...new Set(matchedGroups)].slice(0, 2).join(' & ')} need`);
    }

    // Coverage: approx allowed but badged & slightly penalized; exact slightly favored.
    let coverageScore = 0;
    if (coverageTier === 'exact') {
      coverageScore += 0.4;
      reasons.push('Exact coverage');
    } else {
      coverageScore -= 0.4;
      reasons.push('Approx coverage — modeled with assumptions');
      warnings.push('Approx: some clauses rely on assumptions');
    }

    // Class legality (gem picker only) — aware of Class Swap, class-unlocking traits and Evoker masteries.
    let classScore = 0;
    if (mode === 'gem' && effectiveClass) {
      const checkedClass = swappedClass ?? spell.klass;
      const perm = gemClassPermission(build, slotIndex, spell, data, index, currentGem);
      if (checkedClass === effectiveClass) {
        if (swappedClass) {
          classScore += 2.8;
          reasons.push(`Fits via Class Swap → ${swappedClass}`);
        } else {
          classScore += 3.0;
          reasons.push(`Matches ${effectiveClass} class`);
        }
      } else if (perm.allowed) {
        classScore += 3.0;
        reasons.push(`Class allowed: ${perm.sources[0] ?? perm.gemClass}`);
      } else {
        classScore -= 4.5;
        warnings.push(swappedClass
          ? `Class Swap → ${swappedClass} does not match ${effectiveClass}`
          : `Off-class (${spell.klass}) for ${effectiveClass} — needs a Class Swap property`);
      }
    }

    // Charges heuristics (visible; never simulated).
    let chargeScore = 0;
    if (facts.charges != null) {
      if (facts.chargesBand === 'low') {
        chargeScore -= 1.4;
        warnings.push(`Low charges (${facts.charges}) — limited casts between refills`);
      } else if (facts.chargesBand === 'high') {
        chargeScore += 0.3;
        reasons.push(`High charges (${facts.charges})`);
      }
      if (facts.chargesBand === 'mid') reasons.push(`${facts.charges} charges`);
    }
    if (mode === 'gem' && (facts.autoCastOnly || facts.cannotCastManually)) {
      chargeScore -= 4;
      warnings.push('Cannot be cast manually (auto-cast only)');
    }
    if (facts.kind) {
      if (facts.ultimate) reasons.push('Ultimate spell');
      else if (facts.kind !== 'Ultimate') reasons.push(`${facts.kind} spell`);
    }

    // Caster Attack vs Intelligence.
    let casterScore = 0;
    if (hasDamageRole) {
      if (facts.specialScaling) {
        reasons.push('Special scaling — check its formula');
      } else if (casterPrimary === 'attack' && attack != null && intelligence != null) {
        casterScore -= 2.2;
        warnings.push(`Attack (${attack}) exceeds Intelligence (${intelligence}) — standard spell damage scales with Intelligence`);
      } else if (casterPrimary === 'intelligence' && attack != null && intelligence != null) {
        casterScore += 0.5;
      }
    }

    // Duplicate / usage warnings.
    let duplicatePenalty = 0;
    if (mode === 'gem') {
      const others = (dupRecord[spell.id] ?? []).filter((gi) => gi !== ctx.currentGemIndex);
      if (others.length > 0) {
        duplicatePenalty -= 5;
        warnings.push(`Already in Gem ${others.map((gi) => gi + 1).join(', ')} of this slot`);
      }
    } else if (mode === 'artifact') {
      const gems = gemUsage[spell.id] ?? [];
      if (gems.length > 0) {
        duplicatePenalty -= 3;
        warnings.push(`Already in Spell Gem ${gems.map((gi) => gi + 1).join(', ')} of this slot`);
      }
      if (artifactUsageOtherSlots.has(spell.id)) {
        duplicatePenalty -= 1.5;
        warnings.push('Also in another slot\'s Artifact Spell Slot');
      }
    } else if (mode === 'nether') {
      if (usedSet.has(spell.id) && spell.id !== ctx.currentSpellId) {
        duplicatePenalty -= 3;
        warnings.push('Already targeted by another Nether spell slot');
      }
    }

    const score = roleScore + needScore + coverageScore + classScore + chargeScore + casterScore + duplicatePenalty;
    // Keep modeled spells in the ranking (even negative matches, so warnings stay visible in a small custom pool);
    // limit/ranking keeps negative matches out of normal large pools.
    ranked.push({
      id: spell.id,
      name: spell.name,
      klass: spell.klass,
      score: Math.round(score * 1000) / 1000,
      reasons,
      warnings,
      coverageTier,
      exact: coverageTier === 'exact',
      approx: coverageTier === 'approx',
      facts: spellFacts(spell),
    });
  }

  ranked.sort(compareSpellRecommendations);

  const maxResults = Math.max(1, Math.min(100, ctx.maxResults ?? 20));
  const top = ranked.slice(0, maxResults);
  if (poolSet) {
    if (poolModeledCount === 0) customPoolNote = 'Custom spell pool excludes every modeled spell — relax the pool to get recommendations.';
    else if (poolSet.size < 5) customPoolNote = `Custom spell pool leaves only ${poolModeledCount} modeled spell${poolModeledCount === 1 ? '' : 's'}.`;
    else if (effectiveClass && mode === 'gem' && !top.some((r) => (swappedClass ?? r.klass) === effectiveClass)) {
      customPoolNote = `Custom spell pool has no modeled ${effectiveClass} spell.`;
    }
  }
  if (mode === 'gem' && effectiveClass && swappedClass && swappedClass !== effectiveClass) {
    // Per-spell warnings already flag the mismatched Class Swap target.
  }

  const orderedIds = top.map((r) => r.id);
  const scores: Record<string, number> = {};
  const reasons: Record<string, string> = {};
  const warningsMap: Record<string, string[]> = {};
  for (const r of top) {
    scores[r.id] = r.score;
    const why = [
      ...r.reasons.slice(0, 4),
      ...r.warnings.slice(0, 2).map((w) => `⚠ ${w}`),
    ].join(' · ');
    reasons[r.id] = why;
    warningsMap[r.id] = r.warnings;
  }
  const recommendation: SpellRecommendationInput = {
    orderedIds,
    scores,
    reasons,
    heuristic: true,
    title: modeTitle(mode),
    maxPinned: 4,
  };
  return {
    mode,
    slotIndex,
    ordered: top,
    orderedIds,
    scores,
    reasons,
    warnings: warningsMap,
    excludedUnmodeled,
    recommendation,
    meta: {
      effectiveClass: effectiveClass ?? null,
      swappedClass,
      missingGroups: needModel.missingGroups,
      casterPrimary,
      needs: needModel.needs,
      customPoolNote,
    },
  };
}

function warningsNote(_top: SpellRecommendation[]): void {
  // Reserved for future cross-candidate warnings; per-spell warnings already carry Swap mismatches.
}

/**
 * Picker-compatible entry point:
 * `recommendationsForPicker('gem', slotIndex, build, data, index, opts)`.
 */
export function recommendationsForPicker(
  kind: SpellPickerMode,
  slotIndex: number,
  build: Build,
  data: AppData,
  index: DataIndexes,
  opts: Omit<SpellRecommendationContext, 'mode' | 'slotIndex' | 'build' | 'data' | 'index'> = {},
): SpellRecommendationInput {
  const res = recommendSpells({ ...opts, mode: kind, slotIndex, build, data, index });
  return res.recommendation;
}

// ---------------------------------------------------------------------------
// Generic role-based ranking helpers (gem props / traits / relics /
// anointments / cards / guilds)
// ---------------------------------------------------------------------------

export interface RoleOptionRecommendation {
  id: string;
  score: number;
  reasons: string[];
  warnings: string[];
  coverageTier: 'exact' | 'approx' | 'unmodeled';
}

export interface RoleRecommendationResult {
  orderedIds: string[];
  scores: Record<string, number>;
  reasons: Record<string, string>;
  warnings: Record<string, string[]>;
  items: RoleOptionRecommendation[];
  heuristic: boolean;
}

function finalizeRoleRecommendations(
  items: RoleOptionRecommendation[],
  maxResults: number,
): RoleRecommendationResult {
  items.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const ae = a.coverageTier === 'exact';
    const be = b.coverageTier === 'exact';
    if (ae !== be) return ae ? -1 : 1;
    return a.id.localeCompare(b.id);
  });
  const top = items.slice(0, Math.max(1, Math.min(100, maxResults)));
  const orderedIds: string[] = [];
  const scores: Record<string, number> = {};
  const reasons: Record<string, string> = {};
  const warnings: Record<string, string[]> = {};
  for (const it of top) {
    orderedIds.push(it.id);
    scores[it.id] = Math.round(it.score * 1000) / 1000;
    reasons[it.id] = [...it.reasons.slice(0, 3), ...it.warnings.slice(0, 2).map((w) => `⚠ ${w}`)].join(' · ');
    warnings[it.id] = it.warnings;
  }
  return { orderedIds, scores, reasons, warnings, items: top, heuristic: true };
}

export interface GemPropRecommendationContext {
  build: Build;
  data: AppData;
  index: DataIndexes;
  profile?: TeamProfile | null;
  slotIndex?: number;
  gemIndex?: number;
  effectiveClass?: string | null;
  maxResults?: number;
}

/** Rank Spell Gem properties by team needs + off-class swap fix value. */
export function recommendGemProps(ctx: GemPropRecommendationContext): RoleRecommendationResult {
  const profile = ctx.profile ?? buildTeamProfile(ctx.build, ctx.data, ctx.index);
  const needModel = buildNeedModel(profile);
  const slot = ctx.slotIndex != null ? ctx.build.party[ctx.slotIndex] : null;
  const effectiveClass = ctx.effectiveClass !== undefined
    ? ctx.effectiveClass
    : slot ? effectiveCreatureClass(slot, ctx.index) : null;
  const gem = slot && ctx.gemIndex != null ? slot.gems?.[ctx.gemIndex] : null;
  const gemSpell = gem?.spellId ? ctx.index.spellById.get(gem.spellId) ?? null : null;
  const gemSwap = gem ? gemSwappedClass(gem, ctx.index.gemPropById) : null;
  const gemClass = gemSwap ?? gemSpell?.klass ?? null;
  const perm = slot && ctx.slotIndex != null
    ? gemClassPermission(ctx.build, ctx.slotIndex, gemSpell, ctx.data, ctx.index, gem)
    : null;
  const offClass = !!(slot && effectiveClass && perm && perm.creatureClass && perm.gemClass && !perm.allowed);
  const items: RoleOptionRecommendation[] = [];
  for (const prop of ctx.data.gemProps) {
    const facts = roleTagsForGemProp(prop);
    const scored = scoreRolesWithNeeds(facts, needModel);
    if (!scored) continue;
    let score = scored.score;
    const reasons = [...scored.reasons];
    const warnings = [...scored.warnings];
    const swapTo = swapClassFromProp(prop.key);
    if (swapTo) {
      if (slot && effectiveClass) {
        if (swapTo === effectiveClass) {
          if (offClass) {
            score += 9.5;
            reasons.unshift(`Fixes off-class gem (${gemClass} → ${effectiveClass})`);
          } else {
            score += 0.8;
            reasons.unshift(`Allows ${effectiveClass} spells on this gem`);
          }
        } else if (offClass && gemClass === swapTo) {
          // A swap that matches the current spell class does not fix the slot class.
          score -= 1.5;
          warnings.push(`Class Swap → ${swapTo} does not match ${effectiveClass}`);
        } else {
          score -= 0.3;
        }
      } else {
        score += 0.2;
      }
    }
    if (gem) {
      gem.propertyIds.forEach((pid, pi) => {
        if (pid === prop.id && pi !== (ctx.gemIndex ?? -1) && gem.propertyIds.includes(prop.id)) {
          score -= 3;
          warnings.push(`Already in a property slot of this gem (P${pi + 1})`);
        }
      });
    }
    if (score <= 0) continue;
    items.push({ id: prop.id, score, reasons, warnings, coverageTier: scored.coverageTier });
  }
  return finalizeRoleRecommendations(items, ctx.maxResults ?? 12);
}

export interface TraitRecommendationContext {
  build: Build;
  data: AppData;
  index: DataIndexes;
  profile?: TeamProfile | null;
  slotIndex?: number;
  /** Restrict the candidate traits (recommended for large pools). */
  traitIds?: readonly string[];
  maxResults?: number;
}

/** Rank traits by team needs/archetypes; excludes unmodeled and non-stacking conflicts. */
export function recommendTraits(ctx: TraitRecommendationContext): RoleRecommendationResult {
  const profile = ctx.profile ?? buildTeamProfile(ctx.build, ctx.data, ctx.index);
  const needModel = buildNeedModel(profile);
  const slot = ctx.slotIndex != null ? ctx.build.party[ctx.slotIndex] : null;
  const presentInSlot = new Set<string>();
  const presentInParty = new Map<string, number[]>();
  if (ctx.slotIndex != null && slot?.creatureId) {
    for (const ref of (() => {
      const out: string[] = [];
      if (slot.creatureId) { const p = ctx.index.creatureById.get(slot.creatureId); if (p?.traitId) out.push(p.traitId); }
      if (slot.fusionId) { const f = ctx.index.creatureById.get(slot.fusionId); if (f?.traitId) out.push(f.traitId); }
      if (slot.artifactTraitId) out.push(slot.artifactTraitId);
      if (slot.nether?.enabled) for (const tid of slot.nether.traitIds ?? []) if (tid) out.push(tid);
      return out;
    })()) presentInSlot.add(ref);
  }
  ctx.build.party.forEach((s, si) => {
    if (!s.creatureId) return;
    const ids: string[] = [];
    const p = ctx.index.creatureById.get(s.creatureId); if (p?.traitId) ids.push(p.traitId);
    if (s.fusionId) { const f = ctx.index.creatureById.get(s.fusionId); if (f?.traitId) ids.push(f.traitId); }
    if (s.artifactTraitId) ids.push(s.artifactTraitId);
    if (s.nether?.enabled) for (const tid of s.nether.traitIds ?? []) if (tid) ids.push(tid);
    for (const tid of ids) {
      const arr = presentInParty.get(tid) ?? [];
      if (!arr.includes(si)) arr.push(si);
      presentInParty.set(tid, arr);
    }
  });
  const candidates: Trait[] = ctx.traitIds
    ? ctx.traitIds.map((id) => ctx.index.traitById.get(id)).filter((t): t is Trait => !!t)
    : ctx.data.traits;
  const items: RoleOptionRecommendation[] = [];
  const hintSet = new Set(profile.archetypes.hints);
  for (const trait of candidates) {
    if (presentInSlot.has(trait.id)) continue;
    if (trait.doesNotStack) {
      const existing = presentInParty.get(trait.id) ?? [];
      if (existing.length > 0) continue;
    }
    const facts = roleTagsForTrait(trait);
    const scored = scoreRolesWithNeeds(facts, needModel);
    if (!scored) continue;
    let score = scored.score;
    const reasons = [...scored.reasons];
    const warnings = [...scored.warnings];
    const archetypeHits = facts.archetypes.filter((a) => hintSet.has(a));
    if (archetypeHits.length > 0) {
      score += 0.5 * archetypeHits.length;
      reasons.push(`Fits ${archetypeHits[0]} theme`);
    }
    if (trait.doesNotStack) {
      score -= 0.2;
      warnings.push('Does not stack');
    }
    if (score <= 0) continue;
    items.push({ id: trait.id, score, reasons, warnings, coverageTier: scored.coverageTier });
  }
  return finalizeRoleRecommendations(items, ctx.maxResults ?? 12);
}

export interface RelicRecommendationContext {
  build: Build;
  data: AppData;
  index: DataIndexes;
  profile?: TeamProfile | null;
  slotIndex?: number;
  maxResults?: number;
}

/** Rank Relics by team needs + bearer stat fit. */
export function recommendRelics(ctx: RelicRecommendationContext): RoleRecommendationResult {
  const profile = ctx.profile ?? buildTeamProfile(ctx.build, ctx.data, ctx.index);
  const needModel = buildNeedModel(profile);
  const slot = ctx.slotIndex != null ? ctx.build.party[ctx.slotIndex] : null;
  const stats = slot ? effectiveBaseStats(slot, ctx.index) : null;
  const already = new Set((ctx.build.relics ?? []).map((r) => r.relicId).filter((x): x is string => !!x));
  const items: RoleOptionRecommendation[] = [];
  for (const relic of ctx.data.relics) {
    if (already.has(relic.id)) continue;
    const facts = roleTagsForRelic(relic, 1);
    const scored = scoreRolesWithNeeds(facts, needModel);
    if (!scored) continue;
    let score = scored.score;
    const reasons = [...scored.reasons];
    const warnings = [...scored.warnings];
    if (stats) {
      const stat = relic.statBonus.toLowerCase();
      if (stat.includes('attack') && profile.primaryScaling.attack > profile.primaryScaling.intelligence) { score += 0.6; reasons.push('Matches Attack-leaning party'); }
      if (stat.includes('intelligence') && profile.primaryScaling.intelligence > profile.primaryScaling.attack) { score += 0.6; reasons.push('Matches Intelligence-leaning party'); }
      if (stat.includes('defense') && (profile.roleGroups.defense.present || profile.stats.lowDefense)) { score += 0.5; reasons.push('Defense stat bonus'); }
      if (stat.includes('health')) { score += 0.4; reasons.push('Health stat bonus'); }
    }
    if (score <= 0) continue;
    items.push({ id: relic.id, score, reasons, warnings, coverageTier: scored.coverageTier });
  }
  return finalizeRoleRecommendations(items, ctx.maxResults ?? 12);
}

export interface AnointmentRecommendationContext {
  build: Build;
  data: AppData;
  index: DataIndexes;
  profile?: TeamProfile | null;
  maxResults?: number;
}

/** Rank eligible Anointments by team needs, excluding already-equipped picks. */
export function recommendAnointments(ctx: AnointmentRecommendationContext): RoleRecommendationResult {
  const profile = ctx.profile ?? buildTeamProfile(ctx.build, ctx.data, ctx.index);
  const needModel = buildNeedModel(profile);
  const equipped = new Set(ctx.build.anointments ?? []);
  const capFull = profile.anointments.validCount >= profile.anointments.cap;
  const items: RoleOptionRecommendation[] = [];
  for (const perk of ctx.data.perks) {
    if (!perk.anointmentEligible || perk.anointmentExcludedBy2_0) continue;
    if (equipped.has(perk.id)) continue;
    const facts = roleTagsForPerk(perk, 1);
    const scored = scoreRolesWithNeeds(facts, needModel);
    if (!scored) continue;
    const warnings = [...scored.warnings];
    if (capFull) warnings.push(`Anointment cap full (${profile.anointments.cap}) — replace an equipped Anointment`);
    const score = scored.score - (capFull ? 0.2 : 0);
    if (score <= 0) continue;
    items.push({ id: perk.id, score, reasons: [...scored.reasons], warnings, coverageTier: scored.coverageTier });
  }
  return finalizeRoleRecommendations(items, ctx.maxResults ?? 12);
}

export interface CardRecommendationContext {
  build: Build;
  data: AppData;
  index: DataIndexes;
  profile?: TeamProfile | null;
  maxResults?: number;
}

/** Rank card sets (tier 1 line) by team needs. */
export function recommendCards(ctx: CardRecommendationContext): RoleRecommendationResult {
  const profile = ctx.profile ?? buildTeamProfile(ctx.build, ctx.data, ctx.index);
  const needModel = buildNeedModel(profile);
  const targeted = new Set(Object.entries(ctx.build.cardTargets ?? {}).filter(([, v]) => (v ?? 0) > 0).map(([id]) => id));
  const items: RoleOptionRecommendation[] = [];
  for (const card of ctx.data.cards) {
    if (targeted.has(card.id)) continue;
    const firstTier = card.tiers.find((t) => t.tier === 1) ?? card.tiers[0];
    if (!firstTier) continue;
    const facts = roleTagsForCardTier(card, firstTier.tier);
    const scored = scoreRolesWithNeeds(facts, needModel);
    if (!scored) continue;
    if (scored.score <= 0) continue;
    items.push({
      id: card.id, score: scored.score, reasons: [...scored.reasons], warnings: [...scored.warnings], coverageTier: scored.coverageTier,
    });
  }
  return finalizeRoleRecommendations(items, ctx.maxResults ?? 12);
}

export interface GuildRecommendationContext {
  build: Build;
  data: AppData;
  index: DataIndexes;
  profile?: TeamProfile | null;
}

/** Rank guilds by party class balance and missing layers (uses documented bonus lines). */
export function recommendGuilds(ctx: GuildRecommendationContext): RoleRecommendationResult {
  const profile = ctx.profile ?? buildTeamProfile(ctx.build, ctx.data, ctx.index);
  const attackShare = profile.filledSlots > 0 ? profile.primaryScaling.attack / profile.filledSlots : 0.5;
  const intShare = profile.filledSlots > 0 ? profile.primaryScaling.intelligence / profile.filledSlots : 0.5;
  const items: RoleOptionRecommendation[] = [];
  for (const guild of ctx.data.reference.guilds) {
    const text = guild.bonuses.join(' ');
    let score = 0.2;
    const reasons: string[] = [];
    const warnings: string[] = [];
    if (/attack damage/i.test(text)) {
      score += 0.6 + attackShare * 1.5;
      if (attackShare >= 0.5) reasons.push('Boosts Attack-damage slots');
    }
    if (/spell damage/i.test(text)) {
      score += 0.6 + intShare * 1.5;
      if (intShare >= 0.5) reasons.push('Boosts Intelligence/spell slots');
    }
    if (/less\)?\s*attack\/spell damage taken|less.*damage taken/i.test(text)) {
      score += profile.roleGroups.defense.present ? 0.8 : 1.4;
      reasons.push(profile.roleGroups.defense.present ? 'Damage reduction bonus' : 'Covers defense need');
    }
    if (/critical/i.test(text)) {
      score += profile.hasCritEnabler || profile.hasCritPayoff ? 0.9 : 0.3;
      if (profile.hasCritEnabler || profile.hasCritPayoff) reasons.push('Supports crit package');
    }
    if (/healing/i.test(text)) {
      score += profile.roleGroups.healing.present ? 0.6 : 1.2;
      if (!profile.roleGroups.healing.present) reasons.push('Covers healing need');
    }
    if (/minion/i.test(text)) {
      score += profile.roleGroups.utility.roles.includes('minions') ? 1.0 : 0.2;
      if (profile.teamRoles.includes('minions')) reasons.push('Supports minions');
    }
    if (/stat boost/i.test(text)) {
      score += 0.7;
      reasons.push('Stat boost bonus');
    }
    if (/reduction effects/i.test(text)) score += 0.3;
    if (reasons.length === 0) {
      const fallback = guild.bonuses[0];
      if (fallback) reasons.push(fallback);
    }
    if (score <= 0) continue;
    items.push({ id: guild.id, score, reasons, warnings, coverageTier: 'exact' });
  }
  return finalizeRoleRecommendations(items, 5);
}

export { ROLE_SCORE, buildNeedModel as _buildNeedModel };

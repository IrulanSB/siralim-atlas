/**
 * Runtime rules, combat formulas and Effect IR helpers for the full-coverage engine.
 *
 * Kept separate from `effects.ts` (owned by the parser agent) so the engine can
 * consume `model.ir` when present and fall back to legacy model fields.
 */

import { SIM_CONSTANTS } from './assumptions';
import {
  effectiveClauseTier,
  summarizeEffectIR,
  type CoverageTier,
  type EffectAction,
  type EffectClause,
  type EffectCondition,
  type EffectIR,
  type ModifyCritAction,
  type ModifyDodgeAction,
  type ModifyRuleAction,
  type RuleModifierKey,
  type ScalingAmount,
  type TargetSelector,
} from './ir';
import type { StatusId } from './statusRegistry';
import { STATUS_REGISTRY, normalizeStatusId } from './statusRegistry';
import type { TriggerId } from './triggerRegistry';
import { normalizeTriggerId } from './triggerRegistry';
import type { ComparisonOp } from './ir';
import type { DamageKind, RngMode, StatBlock, StatKey } from './types';

/* -------------------------------------------------------------------------- */
/* IR access helpers                                                          */
/* -------------------------------------------------------------------------- */

export function isEffectIRLike(value: unknown): value is EffectIR {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<EffectIR>;
  return typeof v.sourceId === 'string' && Array.isArray(v.clauses);
}

/** Extract any attached EffectIR(s) from a parser model or raw data object. */
export function getModelIRs(source: unknown): EffectIR[] {
  if (!source || typeof source !== 'object') return [];
  const obj = source as Record<string, unknown>;
  const out: EffectIR[] = [];
  const push = (v: unknown) => {
    if (isEffectIRLike(v) && !out.includes(v)) out.push(v);
  };
  push(obj.ir);
  push(obj.effectIR);
  if (Array.isArray(obj.irs)) obj.irs.forEach(push);
  if (Array.isArray(obj.rankIrs)) obj.rankIrs.forEach(push);
  if (Array.isArray(obj.irByRank)) obj.irByRank.forEach(push);
  return out;
}

export function modelHasIR(source: unknown): boolean {
  return getModelIRs(source).length > 0;
}

/** True when the IR contains at least one modeled (exact/approx) clause. */
export function irHasModeledClauses(ir: EffectIR): boolean {
  return (ir.clauses ?? []).some((c) => effectiveClauseTier(c) !== 'unmodeled');
}

/** True when a model carries modeled IR and legacy aggregates should be skipped. */
export function modelPrefersIR(source: unknown): boolean {
  return getModelIRs(source).some(irHasModeledClauses);
}

export function modelCoverageSummary(source: unknown): ReturnType<typeof summarizeEffectIR> | null {
  const irs = getModelIRs(source);
  if (irs.length === 0) return null;
  if (irs.length === 1) return summarizeEffectIR(irs[0]!);
  const merged: EffectIR = {
    sourceKind: irs[0]!.sourceKind,
    sourceId: irs[0]!.sourceId,
    name: irs[0]!.name,
    clauses: irs.flatMap((ir) => ir.clauses ?? []),
    tags: [...new Set(irs.flatMap((ir) => ir.tags ?? []))],
  };
  return summarizeEffectIR(merged);
}

/* -------------------------------------------------------------------------- */
/* Rule bag                                                                   */
/* -------------------------------------------------------------------------- */

export interface AvoidDamageRule {
  kind: 'attack' | 'spell' | 'indirect' | 'any';
  chance: number;
  mode: 'chance' | 'next' | 'always';
  remaining: number;
}

export interface RuleMods {
  /** Boolean flags gathered from traits/IR (alwaysDodge, cannotDodge, cannotBeDodged, alwaysCrit, cannotCrit, alwaysStrong, ...). */
  flags: Record<string, boolean>;
  /** Additive percentage points to base dodge (0.1 = +10 points). */
  dodgeChanceFlat: number;
  dodgeChancePercent: number;
  dodgeChanceSet: number | null;
  /** Additional independent dodge chances (each a probability 0..1). */
  dodgeIndependent: number[];
  dodgeChanceMin: number | null;
  dodgeChanceMax: number | null;
  /** Critical hit chance modifiers. */
  critChanceFlat: number;
  critChancePercent: number;
  critChanceSet: number | null;
  critIndependent: number[];
  critChanceMin: number | null;
  critChanceMax: number | null;
  /** Additive percentage points of critical damage bonus (0.25 = +25% bonus). */
  critDamageBonusFlat: number;
  /** Multiplicative damage modifiers applied outside legacy dealtPct/takenLess lists. */
  damageDealtMult: number;
  damageTakenMult: number;
  damageDealtKindMult: Record<DamageKind, number>;
  damageTakenKindMult: Record<DamageKind, number>;
  healingDoneMult: number;
  healingReceivedMult: number;
  spellPotencyMult: number;
  spellIgnoreDefense: number;
  statusDurationMult: number;
  /** Flat turns added to every finite-duration status (e.g. gem property "Duration Increased By 1"). */
  statusDurationFlat: number;
  /** Flat turns added per status id. */
  statusDurationFlatByStatus: Partial<Record<StatusId, number>>;
  statusChanceMult: number;
  /** Per-status activation-chance multipliers (default 1) and flat/independent additions. */
  statusChanceByStatus: Partial<Record<StatusId, number>>;
  statusChanceFlatByStatus: Partial<Record<StatusId, number>>;
  statusChanceIndependentByStatus: Partial<Record<StatusId, number[]>>;
  statusPotencyMult: number;
  /** "Your creatures' buffs last forever" / "Enemies' debuffs last forever" flags. */
  buffsLastForever: boolean;
  debuffsLastForever: boolean;
  statusImmunity: StatusId[];
  statusResistant: StatusId[];
  /** Per-status numeric modifiers from parser IR (potency/duration/damage-taken multipliers). */
  statusPotencyByStatus: Partial<Record<StatusId, number>>;
  statusDurationByStatus: Partial<Record<StatusId, number>>;
  statusDamageTakenByStatus: Partial<Record<StatusId, number>>;
  minionEffectiveness: number;
  minionStacksBonus: number;
  /** Serenity style spell dodge: fraction of base dodge applied to single-target spells. */
  spellDodgeRatio: number;
  /** Permanent-ish extra action counters. */
  extraAttacks: number;
  /** Probability (0..1) of one additional basic attack per attack action. */
  extraAttackChance: number;
  /** Probability (0..1) of one additional action (attack/cast) after acting. */
  extraActionChance: number;
  /** Probability (0..1) of one additional cast per cast. */
  extraCastChance: number;
  /** Expected number of additional activations of owned triggered effects ("activate 1 additional time"). */
  triggerExtraActivations: number;
  /** Per-trigger-category extra activations for gated actionChance rules. */
  triggerExtraActivationsByTrigger: Record<string, number>;
  /** Multiplier applied to chance-based activation of owned triggered effects ("chance is doubled"). */
  actionChanceMult: number;
  /** Per-trigger-category chance multipliers for gated actionChance rules. */
  actionChanceMultByTrigger: Record<string, number>;
  /** Expected extra activations per status (e.g. Bomb extra detonations, Inverted extra heals). */
  statusExtraActivationsByStatus: Partial<Record<StatusId, number>>;
  /** Chance (0..1) a status persists when it would be removed/consumed. */
  statusPersistByStatus: Partial<Record<StatusId, number>>;
  avoidDamage: AvoidDamageRule[];
  /** Per-turn category cap bonus, resurrection/trait cap bonuses. */
  actionLimitBonus: number;
  resurrectionLimitBonus: number;
  extraTraitLimitBonus: number;
  /** Named mechanics not covered by legacy model flags. */
  cannotBeHealed: boolean;
  /** Custom key/value storage for parser-driven rules. */
  custom: Record<string, number>;
}

export function createRuleMods(): RuleMods {
  return {
    flags: {},
    dodgeChanceFlat: 0,
    dodgeChancePercent: 0,
    dodgeChanceSet: null,
    dodgeIndependent: [],
    dodgeChanceMin: null,
    dodgeChanceMax: null,
    critChanceFlat: 0,
    critChancePercent: 0,
    critChanceSet: null,
    critIndependent: [],
    critChanceMin: null,
    critChanceMax: null,
    critDamageBonusFlat: 0,
    damageDealtMult: 1,
    damageTakenMult: 1,
    damageDealtKindMult: { attack: 1, spell: 1, indirect: 1 },
    damageTakenKindMult: { attack: 1, spell: 1, indirect: 1 },
    healingDoneMult: 1,
    healingReceivedMult: 1,
    spellPotencyMult: 1,
    spellIgnoreDefense: 0,
    statusDurationMult: 1,
    statusDurationFlat: 0,
    statusDurationFlatByStatus: {},
    statusChanceMult: 1,
    statusChanceByStatus: {},
    statusChanceFlatByStatus: {},
    statusChanceIndependentByStatus: {},
    statusPotencyMult: 1,
    buffsLastForever: false,
    debuffsLastForever: false,
    statusImmunity: [],
    statusResistant: [],
    statusPotencyByStatus: {},
    statusDurationByStatus: {},
    statusDamageTakenByStatus: {},
    minionEffectiveness: 1,
    minionStacksBonus: 0,
    spellDodgeRatio: 0,
    extraAttacks: 0,
    extraAttackChance: 0,
    extraActionChance: 0,
    extraCastChance: 0,
    triggerExtraActivations: 0,
    triggerExtraActivationsByTrigger: {},
    actionChanceMult: 1,
    actionChanceMultByTrigger: {},
    statusExtraActivationsByStatus: {},
    statusPersistByStatus: {},
    avoidDamage: [],
    actionLimitBonus: 0,
    resurrectionLimitBonus: 0,
    extraTraitLimitBonus: 0,
    cannotBeHealed: false,
    custom: {},
  };
}

export function cloneRuleMods(r: RuleMods): RuleMods {
  return {
    ...r,
    flags: { ...r.flags },
    dodgeIndependent: [...r.dodgeIndependent],
    critIndependent: [...r.critIndependent],
    damageDealtKindMult: { ...r.damageDealtKindMult },
    damageTakenKindMult: { ...r.damageTakenKindMult },
    statusImmunity: [...r.statusImmunity],
    statusResistant: [...r.statusResistant],
    statusPotencyByStatus: { ...r.statusPotencyByStatus },
    statusChanceByStatus: { ...r.statusChanceByStatus },
    statusChanceFlatByStatus: { ...r.statusChanceFlatByStatus },
    statusChanceIndependentByStatus: Object.fromEntries(
      Object.entries(r.statusChanceIndependentByStatus ?? {}).map(([k, v]) => [k, [...(v ?? [])]]),
    ) as Partial<Record<StatusId, number[]>>,
    statusDurationByStatus: { ...r.statusDurationByStatus },
    statusDurationFlatByStatus: { ...r.statusDurationFlatByStatus },
    statusDamageTakenByStatus: { ...r.statusDamageTakenByStatus },
    triggerExtraActivationsByTrigger: { ...(r.triggerExtraActivationsByTrigger ?? {}) },
    actionChanceMultByTrigger: { ...(r.actionChanceMultByTrigger ?? {}) },
    statusExtraActivationsByStatus: { ...(r.statusExtraActivationsByStatus ?? {}) },
    statusPersistByStatus: { ...(r.statusPersistByStatus ?? {}) },
    avoidDamage: r.avoidDamage.map((a) => ({ ...a })),
    custom: { ...r.custom },
  };
}

export function mergeRuleModsInto(target: RuleMods, source: Partial<RuleMods>): void {
  if (!source) return;
  if (source.flags) for (const [k, v] of Object.entries(source.flags)) if (v) target.flags[k] = true;
  target.dodgeChanceFlat += source.dodgeChanceFlat ?? 0;
  target.dodgeChancePercent += source.dodgeChancePercent ?? 0;
  if (source.dodgeChanceSet != null) target.dodgeChanceSet = applySet(target.dodgeChanceSet, source.dodgeChanceSet);
  if (source.dodgeIndependent) target.dodgeIndependent.push(...source.dodgeIndependent);
  if (source.dodgeChanceMin != null) target.dodgeChanceMin = Math.max(target.dodgeChanceMin ?? 0, source.dodgeChanceMin);
  if (source.dodgeChanceMax != null) target.dodgeChanceMax = target.dodgeChanceMax == null ? source.dodgeChanceMax : Math.min(target.dodgeChanceMax, source.dodgeChanceMax);
  target.critChanceFlat += source.critChanceFlat ?? 0;
  target.critChancePercent += source.critChancePercent ?? 0;
  if (source.critChanceSet != null) target.critChanceSet = applySet(target.critChanceSet, source.critChanceSet);
  if (source.critIndependent) target.critIndependent.push(...source.critIndependent);
  if (source.critChanceMin != null) target.critChanceMin = Math.max(target.critChanceMin ?? 0, source.critChanceMin);
  if (source.critChanceMax != null) target.critChanceMax = target.critChanceMax == null ? source.critChanceMax : Math.min(target.critChanceMax, source.critChanceMax);
  target.critDamageBonusFlat += source.critDamageBonusFlat ?? 0;
  target.damageDealtMult *= source.damageDealtMult ?? 1;
  target.damageTakenMult *= source.damageTakenMult ?? 1;
  for (const k of ['attack', 'spell', 'indirect'] as DamageKind[]) {
    target.damageDealtKindMult[k] *= source.damageDealtKindMult?.[k] ?? 1;
    target.damageTakenKindMult[k] *= source.damageTakenKindMult?.[k] ?? 1;
  }
  target.healingDoneMult *= source.healingDoneMult ?? 1;
  target.healingReceivedMult *= source.healingReceivedMult ?? 1;
  target.spellPotencyMult *= source.spellPotencyMult ?? 1;
  target.spellIgnoreDefense += source.spellIgnoreDefense ?? 0;
  target.statusDurationMult *= source.statusDurationMult ?? 1;
  target.statusDurationFlat += source.statusDurationFlat ?? 0;
  for (const [id, v] of Object.entries(source.statusDurationFlatByStatus ?? {}) as [StatusId, number][]) {
    target.statusDurationFlatByStatus[id] = (target.statusDurationFlatByStatus[id] ?? 0) + v;
  }
  target.statusChanceMult *= source.statusChanceMult ?? 1;
  for (const [id, v] of Object.entries(source.statusChanceByStatus ?? {}) as [StatusId, number][]) {
    target.statusChanceByStatus[id] = (target.statusChanceByStatus[id] ?? 1) * v;
  }
  for (const [id, v] of Object.entries(source.statusChanceFlatByStatus ?? {}) as [StatusId, number][]) {
    target.statusChanceFlatByStatus[id] = (target.statusChanceFlatByStatus[id] ?? 0) + v;
  }
  for (const [id, list] of Object.entries(source.statusChanceIndependentByStatus ?? {}) as [StatusId, number[]][]) {
    target.statusChanceIndependentByStatus[id] = [...(target.statusChanceIndependentByStatus[id] ?? []), ...(list ?? [])];
  }
  target.statusPotencyMult *= source.statusPotencyMult ?? 1;
  if (source.buffsLastForever) target.buffsLastForever = true;
  if (source.debuffsLastForever) target.debuffsLastForever = true;
  for (const s of source.statusImmunity ?? []) if (!target.statusImmunity.includes(s)) target.statusImmunity.push(s);
  for (const s of source.statusResistant ?? []) if (!target.statusResistant.includes(s)) target.statusResistant.push(s);
  for (const [id, v] of Object.entries(source.statusPotencyByStatus ?? {}) as [StatusId, number][]) {
    target.statusPotencyByStatus[id] = (target.statusPotencyByStatus[id] ?? 0) + v;
  }
  for (const [id, v] of Object.entries(source.statusDurationByStatus ?? {}) as [StatusId, number][]) {
    target.statusDurationByStatus[id] = (target.statusDurationByStatus[id] ?? 1) * v;
  }
  for (const [id, v] of Object.entries(source.statusDamageTakenByStatus ?? {}) as [StatusId, number][]) {
    target.statusDamageTakenByStatus[id] = (target.statusDamageTakenByStatus[id] ?? 1) * v;
  }
  target.minionEffectiveness *= source.minionEffectiveness ?? 1;
  target.minionStacksBonus += source.minionStacksBonus ?? 0;
  target.spellDodgeRatio = Math.max(target.spellDodgeRatio, source.spellDodgeRatio ?? 0);
  target.extraAttacks += source.extraAttacks ?? 0;
  target.extraAttackChance = clamp01(target.extraAttackChance + (source.extraAttackChance ?? 0));
  target.extraActionChance = clamp01(target.extraActionChance + (source.extraActionChance ?? 0));
  target.extraCastChance = clamp01(target.extraCastChance + (source.extraCastChance ?? 0));
  target.triggerExtraActivations += source.triggerExtraActivations ?? 0;
  for (const [k, v] of Object.entries(source.triggerExtraActivationsByTrigger ?? {})) {
    target.triggerExtraActivationsByTrigger[k] = (target.triggerExtraActivationsByTrigger[k] ?? 0) + v;
  }
  target.actionChanceMult *= source.actionChanceMult ?? 1;
  for (const [k, v] of Object.entries(source.actionChanceMultByTrigger ?? {})) {
    target.actionChanceMultByTrigger[k] = (target.actionChanceMultByTrigger[k] ?? 1) * v;
  }
  for (const [id, v] of Object.entries(source.statusExtraActivationsByStatus ?? {}) as [StatusId, number][]) {
    target.statusExtraActivationsByStatus[id] = (target.statusExtraActivationsByStatus[id] ?? 0) + (v ?? 0);
  }
  for (const [id, v] of Object.entries(source.statusPersistByStatus ?? {}) as [StatusId, number][]) {
    const p = Math.max(0, Math.min(1, v ?? 0));
    const prev = Math.max(0, Math.min(1, target.statusPersistByStatus[id] ?? 0));
    target.statusPersistByStatus[id] = 1 - (1 - prev) * (1 - p);
  }
  if (source.avoidDamage) target.avoidDamage.push(...source.avoidDamage.map((a) => ({ ...a })));
  target.actionLimitBonus += source.actionLimitBonus ?? 0;
  target.resurrectionLimitBonus += source.resurrectionLimitBonus ?? 0;
  target.extraTraitLimitBonus += source.extraTraitLimitBonus ?? 0;
  if (source.cannotBeHealed) target.cannotBeHealed = true;
  if (source.custom) for (const [k, v] of Object.entries(source.custom)) target.custom[k] = (target.custom[k] ?? 0) + v;
}

function applySet(current: number | null, next: number): number {
  return current == null ? next : next;
}

/**
 * Side-scoped static rule bags. `allies` applies to creatures on the rule owner's side,
 * `enemies` to creatures on the opposing side, `allCreatures` to everyone. Bags are
 * aggregated once per side during derivation so team-wide passives are never double-counted.
 */
export interface ScopeRuleSet {
  allies: RuleMods;
  enemies: RuleMods;
  allCreatures: RuleMods;
}

export function createScopeRuleSet(): ScopeRuleSet {
  return { allies: createRuleMods(), enemies: createRuleMods(), allCreatures: createRuleMods() };
}

export function mergeScopeRuleSetInto(target: ScopeRuleSet, source: ScopeRuleSet | null | undefined): void {
  if (!source) return;
  mergeRuleModsInto(target.allies, source.allies);
  mergeRuleModsInto(target.enemies, source.enemies);
  mergeRuleModsInto(target.allCreatures, source.allCreatures);
}

export interface StatusActivationMods {
  mult: number;
  flat: number;
  independent: number[];
}

/** Combine one or more rule bags into effective status activation modifiers for `status`. */
export function statusActivationModsFromRules(bags: Array<RuleMods | null | undefined>, status: StatusId): StatusActivationMods {
  let mult = 1;
  let flat = 0;
  const independent: number[] = [];
  for (const bag of bags) {
    if (!bag) continue;
    mult *= Math.max(0, bag.statusChanceMult ?? 1) * Math.max(0, bag.statusChanceByStatus?.[status] ?? 1);
    flat += bag.statusChanceFlatByStatus?.[status] ?? 0;
    const ind = bag.statusChanceIndependentByStatus?.[status];
    if (ind) for (const p of ind) independent.push(clamp01(p));
  }
  return { mult, flat, independent };
}

/** Effective activation probability for a base chance, applying multiplier, flat and independent rolls. */
export function combineStatusActivation(baseChance: number, mods: StatusActivationMods | null | undefined): number {
  let chance = clamp01(Math.max(0, baseChance) * (mods?.mult ?? 1) + (mods?.flat ?? 0));
  if (mods?.independent?.length) {
    for (const p of mods.independent) chance = 1 - (1 - chance) * (1 - clamp01(p));
  }
  return clamp01(chance);
}

export function statusActivationChanceForRules(rules: RuleMods | null | undefined, status: StatusId, baseChance: number): number {
  return combineStatusActivation(baseChance, statusActivationModsFromRules([rules], status));
}

/**
 * Apply a `modifyRule` / `modifyDodge` / `modifyCrit` IR action to a RuleMods bag.
 * Pure; used both during derivation (static passives) and runtime trigger actions.
 */
export function applyIRRuleMod(bag: RuleMods, action: ModifyRuleAction | ModifyDodgeAction | ModifyCritAction): void {
  if (action.type === 'modifyDodge') {
    // Scoped static effects are routed into side-scoped bags during compilation; runtime
    // triggers resolve concrete recipients before calling this helper, so callers never rely
    // on action.scope here.
    if (action.independent) {
      const p = clamp01(evalModifier(action.mode, action.value, 0));
      // independent values are probabilities, not percentages
      const ind = action.mode === 'flat' ? action.value : p;
      if (ind > 0) bag.dodgeIndependent.push(clamp01(ind));
      return;
    }
    switch (action.mode) {
      case 'flat':
      case 'percent':
        bag.dodgeChanceFlat += action.value;
        break;
      case 'multiplier':
        // multiplier expressed as e.g. 1.5 -> 50% more base dodge; handled in the formula once.
        bag.custom.dodgeMultiplier = (bag.custom.dodgeMultiplier ?? 1) * Math.max(0, action.value || 1);
        break;
      case 'set':
        bag.dodgeChanceSet = action.value;
        break;
    }
    return;
  }
  if (action.type === 'modifyCrit') {
    const stat = action.stat;
    if (action.independent && stat === 'chance') {
      const ind = action.mode === 'flat' ? action.value : clamp01(action.value);
      if (ind > 0) bag.critIndependent.push(clamp01(ind));
      return;
    }
    if (stat === 'chance') {
      switch (action.mode) {
        case 'flat':
        case 'percent':
          bag.critChanceFlat += action.value;
          break;
        case 'multiplier':
          bag.custom.critMultiplier = (bag.custom.critMultiplier ?? 1) * Math.max(0, action.value || 1);
          break;
        case 'set':
          bag.critChanceSet = action.value;
          break;
      }
    } else if (stat === 'damage') {
      if (action.mode === 'flat' || action.mode === 'percent') bag.critDamageBonusFlat += action.value;
      else if (action.mode === 'multiplier') bag.critDamageBonusFlat += action.value - 1;
      else if (action.mode === 'set') bag.critDamageBonusFlat += action.value;
    } else if (stat === 'minChance') {
      bag.critChanceMin = Math.max(bag.critChanceMin ?? 0, action.value);
    } else if (stat === 'maxChance') {
      bag.critChanceMax = bag.critChanceMax == null ? action.value : Math.min(bag.critChanceMax, action.value);
    }
    return;
  }

  // modifyRule
  const rule = action.rule;
  const value = action.value ?? 0;
  const mode = action.mode ?? 'flat';
  const applyMult = (cur: number): number => {
    if (mode === 'set') return action.flag ? 1 : value;
    if (mode === 'multiplier') return cur * (value || 1);
    if (mode === 'flag') return action.flag ? 1 : cur;
    if (mode === 'percent') return cur * (1 + value);
    return cur + value;
  };
  switch (rule) {
    case 'dodgeChance':
      if (mode === 'set') bag.dodgeChanceSet = value;
      else if (mode === 'percent') bag.custom.dodgeBasePercent = (bag.custom.dodgeBasePercent ?? 0) + value;
      else if (mode === 'multiplier') bag.custom.dodgeMultiplier = (bag.custom.dodgeMultiplier ?? 1) * (value || 1);
      else bag.dodgeChanceFlat += value;
      break;
    case 'dodgeChanceIndependent':
      if (value > 0) bag.dodgeIndependent.push(clamp01(value));
      break;
    case 'dodgeChanceMin':
      bag.dodgeChanceMin = Math.max(bag.dodgeChanceMin ?? 0, value);
      break;
    case 'dodgeChanceMax':
      bag.dodgeChanceMax = bag.dodgeChanceMax == null ? value : Math.min(bag.dodgeChanceMax, value);
      break;
    case 'critChance':
      if (mode === 'set') bag.critChanceSet = value;
      else if (mode === 'percent') bag.custom.critBasePercent = (bag.custom.critBasePercent ?? 0) + value;
      else if (mode === 'multiplier') bag.custom.critMultiplier = (bag.custom.critMultiplier ?? 1) * (value || 1);
      else bag.critChanceFlat += value;
      break;
    case 'critChanceIndependent':
      if (value > 0) bag.critIndependent.push(clamp01(value));
      break;
    case 'critChanceMin':
      bag.critChanceMin = Math.max(bag.critChanceMin ?? 0, value);
      break;
    case 'critChanceMax':
      bag.critChanceMax = bag.critChanceMax == null ? value : Math.min(bag.critChanceMax, value);
      break;
    case 'critDamage':
      if (mode === 'multiplier') bag.critDamageBonusFlat += (value || 1) - 1;
      else bag.critDamageBonusFlat += value;
      break;
    case 'damageDealt':
      if (mode === 'multiplier' || mode === 'percent') bag.damageDealtMult *= applyMult(1);
      else bag.custom.damageDealtFlat = (bag.custom.damageDealtFlat ?? 0) + value;
      break;
    case 'damageTaken':
      if (action.status) {
        const id = action.status;
        if (mode === 'multiplier' || mode === 'percent') {
          bag.statusDamageTakenByStatus[id] = (bag.statusDamageTakenByStatus[id] ?? 1) * Math.max(0, mode === 'percent' ? 1 + value : value || 1);
        }
      } else if (mode === 'multiplier') bag.damageTakenMult *= Math.max(0, value || 1);
      else if (mode === 'percent') bag.damageTakenMult *= Math.max(0, 1 + value);
      else bag.custom.damageTakenFlat = (bag.custom.damageTakenFlat ?? 0) + value;
      break;
    case 'attackDamage':
    case 'spellDamage':
    case 'indirectDamage': {
      const kind: DamageKind = rule === 'attackDamage' ? 'attack' : rule === 'spellDamage' ? 'spell' : 'indirect';
      if (mode === 'percent' || mode === 'multiplier') {
        bag.damageDealtKindMult[kind] *= mode === 'percent' ? Math.max(0, 1 + value) : Math.max(0, value || 1);
      } else if (mode === 'set') {
        bag.damageDealtKindMult[kind] = value;
      } else {
        bag.custom[`${rule}Flat`] = (bag.custom[`${rule}Flat`] ?? 0) + value;
      }
      break;
    }
    case 'spellPotency':
      bag.spellPotencyMult *= applyMult(1);
      break;
    case 'spellIgnoreDefense':
      bag.spellIgnoreDefense = clamp01(bag.spellIgnoreDefense + value);
      break;
    case 'healingDone':
      bag.healingDoneMult *= mode === 'percent' || mode === 'multiplier' ? Math.max(0, mode === 'percent' ? 1 + value : value || 1) : 1;
      if (mode === 'flat') bag.custom.healingDoneFlat = (bag.custom.healingDoneFlat ?? 0) + value;
      break;
    case 'healingReceived':
    case 'healingEffectiveness':
      bag.healingReceivedMult *= mode === 'percent' || mode === 'multiplier' ? Math.max(0, mode === 'percent' ? 1 + value : value || 1) : 1;
      if (mode === 'flat') bag.custom.healingReceivedFlat = (bag.custom.healingReceivedFlat ?? 0) + value;
      break;
    case 'statusDuration': {
      const forever = mode === 'flag' || (mode === 'set' && value >= 100);
      if (action.status) {
        if (forever || mode === 'set') bag.statusDurationByStatus[action.status] = forever ? 999 : value;
        else if (mode === 'flat') bag.statusDurationFlatByStatus[action.status] = (bag.statusDurationFlatByStatus[action.status] ?? 0) + value;
        else if (mode === 'percent' || mode === 'multiplier') {
          bag.statusDurationByStatus[action.status] = (bag.statusDurationByStatus[action.status] ?? 1)
            * Math.max(0, mode === 'percent' ? 1 + value : value || 1);
        }
      } else if (forever) {
        const category = action.limitCategory === 'buff' || action.limitCategory === 'debuff' ? action.limitCategory : null;
        if (category !== 'debuff') bag.buffsLastForever = true;
        if (category !== 'buff') bag.debuffsLastForever = true;
      } else if (mode === 'flat') {
        bag.statusDurationFlat += value;
      } else if (mode === 'percent' || mode === 'multiplier') {
        bag.statusDurationMult *= Math.max(0, mode === 'percent' ? 1 + value : value || 1);
      }
      break;
    }
    case 'statusPotency':
      if (action.status) {
        if (mode === 'percent') bag.statusPotencyByStatus[action.status] = (bag.statusPotencyByStatus[action.status] ?? 0) + value;
        else if (mode === 'multiplier') bag.statusPotencyByStatus[action.status] = (bag.statusPotencyByStatus[action.status] ?? 0) + Math.max(0, (value || 1) - 1);
        else if (mode === 'flat') bag.statusPotencyByStatus[action.status] = (bag.statusPotencyByStatus[action.status] ?? 0) + value;
      } else if (mode === 'percent' || mode === 'multiplier') {
        bag.statusPotencyMult *= Math.max(0, mode === 'percent' ? 1 + value : value || 1);
      }
      break;
    case 'statusChance': {
      const chanceWeight = action.chance != null && action.chance < 1 ? Math.max(0, action.chance) : 1;
      const category = action.limitCategory;
      if (category === 'extra-status-activation') {
        // Deterministic / expected additional activations of a status (e.g. Inverted heal extra time).
        if (action.status) {
          const st = action.status;
          const add = mode === 'multiplier' ? Math.max(0, (value || 1) - 1) : Math.max(0, value) * chanceWeight;
          bag.statusExtraActivationsByStatus[st] = (bag.statusExtraActivationsByStatus[st] ?? 0) + add;
        }
        break;
      }
      if (category === 'status-persist' || category === 'bomb-persist' || category === 'inverted-potency-keep') {
        if (action.status) {
          const st = action.status;
          const p = Math.max(0, Math.min(1, (mode === 'percent' ? value : mode === 'multiplier' ? (value || 1) - 1 : value) * chanceWeight));
          const prev = Math.max(0, Math.min(1, bag.statusPersistByStatus[st] ?? 0));
          bag.statusPersistByStatus[st] = 1 - (1 - prev) * (1 - p);
        }
        break;
      }
      if (action.status && (category === 'bomb-extra-detonation-toxdwellers' || category === 'bomb-extra-detonation')) {
        // Named bomb-detonation modifiers read by the engine through scoped custom keys.
        const key = `lc:${category}`;
        bag.custom[key] = (bag.custom[key] ?? 0) + Math.max(0, value) * chanceWeight;
        break;
      }
      if (action.status) {
        const st = action.status;
        if (mode === 'flat') {
          // Preserve sign: negative flat modifiers (e.g. Dream Touch -1 wake, Frozen -5% thaw) reduce the roll.
          const add = value * chanceWeight;
          if (action.stacking === 'independent') {
            const list = bag.statusChanceIndependentByStatus[st] ?? [];
            list.push(clamp01(add));
            bag.statusChanceIndependentByStatus[st] = list;
          } else {
            bag.statusChanceFlatByStatus[st] = (bag.statusChanceFlatByStatus[st] ?? 0) + add;
          }
        } else if (mode === 'percent') {
          bag.statusChanceByStatus[st] = (bag.statusChanceByStatus[st] ?? 1) * Math.max(0, 1 + value * chanceWeight);
        } else if (mode === 'multiplier') {
          bag.statusChanceByStatus[st] = (bag.statusChanceByStatus[st] ?? 1) * Math.max(0, value || 1);
        } else if (mode === 'set') {
          bag.statusChanceByStatus[st] = Math.max(0, value);
        }
      } else if (mode === 'percent') {
        bag.statusChanceMult *= Math.max(0, 1 + value * chanceWeight);
      } else if (mode === 'multiplier') {
        bag.statusChanceMult *= Math.max(0, value || 1);
      } else if (mode === 'flat') {
        bag.custom.statusChanceFlatAll = (bag.custom.statusChanceFlatAll ?? 0) + value * chanceWeight;
      }
      break;
    }
    case 'statusImmunity':
      if (action.limitCategory === 'debuff') {
        bag.flags.immuneToDebuffs = true;
      } else if (action.limitCategory === 'buff') {
        bag.flags.immuneToBuffs = true;
      } else if (action.mode === 'flag' && action.flag === false) {
        bag.custom[`ignore-status-immunity:${action.status ?? 'all'}`] = 1;
      } else if (action.status) {
        pushUnique(bag.statusImmunity, action.status);
      } else if (action.flag) {
        for (const id of Object.keys(STATUS_REGISTRY) as StatusId[]) pushUnique(bag.statusImmunity, id);
      }
      break;
    case 'minionEffectiveness':
      bag.minionEffectiveness *= mode === 'percent' || mode === 'multiplier' ? Math.max(0, mode === 'percent' ? 1 + value : value || 1) : 1;
      break;
    case 'minionStacks':
      bag.minionStacksBonus += value;
      break;
    case 'extraAttackChance':
    case 'extraCastChance':
    case 'extraActionChance': {
      const chanceWeight = action.chance != null && action.chance < 1 ? Math.max(0, action.chance) : 1;
      let add: number;
      if (mode === 'multiplier') add = Math.max(0, (value || 1) - 1) * chanceWeight;
      else add = Math.max(0, value) * chanceWeight;
      if (rule === 'extraAttackChance') bag.extraAttackChance = clamp01(bag.extraAttackChance + add);
      else if (rule === 'extraCastChance') bag.extraCastChance = clamp01(bag.extraCastChance + add);
      else bag.extraActionChance = clamp01(bag.extraActionChance + add);
      break;
    }
    case 'actionChance': {
      const chanceWeight = action.chance != null && action.chance < 1 ? Math.max(0, action.chance) : 1;
      const filters = (action.triggerFilter ?? []).map((f) => f.toLowerCase()).filter(Boolean);
      if (filters.length > 0) {
        for (const key of filters) {
          if (mode === 'multiplier') bag.actionChanceMultByTrigger[key] = (bag.actionChanceMultByTrigger[key] ?? 1) * Math.max(0, value || 1);
          else if (mode === 'percent') bag.actionChanceMultByTrigger[key] = (bag.actionChanceMultByTrigger[key] ?? 1) * Math.max(0, 1 + value * chanceWeight);
          else if (mode === 'set') bag.triggerExtraActivationsByTrigger[key] = Math.max(0, value) * chanceWeight;
          else if (mode === 'flat') bag.triggerExtraActivationsByTrigger[key] = (bag.triggerExtraActivationsByTrigger[key] ?? 0) + Math.max(0, value) * chanceWeight;
        }
        break;
      }
      if (mode === 'multiplier') bag.actionChanceMult *= Math.max(0, value || 1);
      else if (mode === 'percent') bag.actionChanceMult *= Math.max(0, 1 + value * chanceWeight);
      else if (mode === 'set') bag.triggerExtraActivations = Math.max(0, value) * chanceWeight;
      else if (mode === 'flat') bag.triggerExtraActivations += Math.max(0, value) * chanceWeight;
      break;
    }
    case 'speed':
      bag.custom.speedMod = (bag.custom.speedMod ?? 0) + (mode === 'percent' ? value : 0);
      break;
    case 'statGain':
      bag.custom.statGainBonus = (bag.custom.statGainBonus ?? 0) + value;
      break;
    case 'statLoss':
      bag.custom.statLossReduction = (bag.custom.statLossReduction ?? 0) + value;
      break;
    case 'actionLimit':
      bag.actionLimitBonus += value;
      break;
    case 'resurrectionLimit':
      bag.resurrectionLimitBonus += value;
      break;
    case 'extraTraitLimit':
      bag.extraTraitLimitBonus += value;
      break;
    case 'damageReductionCap':
      bag.custom.damageReductionCap = action.flag ? value : Math.min(bag.custom.damageReductionCap ?? 0.8, value || 0.8);
      break;
    case 'targeting':
      if (action.flag || value > 0) bag.flags.cannotBeTargeted = true;
      break;
    default:
      if (action.flag) {
        bag.flags[`rule:${rule}`] = true;
        if (rule === 'other' && action.limitCategory === 'burning-heals') bag.flags.burningHeals = true;
        if (action.status && action.limitCategory === 'burning-heals') bag.flags.burningHeals = true;
      }
      bag.custom[`rule:${rule}`] = (bag.custom[`rule:${rule}`] ?? 0) + value;
      if (action.limitCategory) {
        const key = `lc:${action.limitCategory}`;
        const add = mode === 'percent' ? value * (action.chance != null && action.chance < 1 ? action.chance : 1) : mode === 'multiplier' ? (value || 1) - 1 : (action.flag && !value ? 1 : value);
        bag.custom[key] = (bag.custom[key] ?? 0) + add;
      }
      break;
  }
}

function evalModifier(_mode: string, value: number, base: number): number {
  return base + value;
}

function pushUnique<T>(arr: T[], value: T): void {
  if (!arr.includes(value)) arr.push(value);
}

/* -------------------------------------------------------------------------- */
/* Combat formulas                                                            */
/* -------------------------------------------------------------------------- */

export function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

export function clamp(n: number, lo: number, hi: number): number {
  if (!Number.isFinite(n)) return lo;
  return Math.max(lo, Math.min(hi, n));
}

export function statValue(stats: StatBlock, key: StatKey | 'highest' | 'lowest'): number {
  if (key === 'highest') return Math.max(stats.health, stats.attack, stats.intelligence, stats.defense, stats.speed);
  if (key === 'lowest') return Math.min(stats.health, stats.attack, stats.intelligence, stats.defense, stats.speed);
  return stats[key] ?? 0;
}

/**
 * Speed-based dodge chance (total from Speed/base): 5% base, or 5% x (defender Speed / attacker Speed)
 * when the dodger is faster, capped at 30% from Speed alone (exact errata formula).
 */
export function speedDodgeContribution(defenderSpeed: number, attackerSpeed: number): number {
  const d = Math.max(0, defenderSpeed);
  const a = Math.max(1, attackerSpeed);
  const base = SIM_CONSTANTS.dodgeBasePct;
  if (d <= a) return base;
  return Math.min(SIM_CONSTANTS.dodgeSpeedContributionCap, base * (d / a));
}

export interface DodgeInputs {
  attackerSpeed: number;
  defenderSpeed: number;
  attackerLevel: number;
  defenderLevel: number;
  defenderSide: 'ally' | 'enemy';
  defenderIsBoss?: boolean;
  defenderStatuses?: Partial<Record<StatusId, { potency?: number; resistant?: boolean }>>;
  defenderRules?: RuleMods;
  attackerRules?: RuleMods;
  /** Serenity style fraction (0..1) applied to base dodge for single-target spells. */
  spell?: boolean;
  /** 0..1 effectiveness of statuses (expected-mode chance weighting). */
  statusStrength?: (id: StatusId) => number;
  resistant?: (id: StatusId) => boolean;
  /** Optional engine-side status activation modifiers (rules + side-scoped bags). */
  statusChanceMods?: (id: StatusId) => StatusActivationMods | null | undefined;
  /** Side-scoped static rule bags that apply to the defender/attacker. */
  extraBags?: RuleMods[];
  attackerExtraBags?: RuleMods[];
  /** Realm depth for the enemy early-floor dodge caps (below floor 20: 30%, below floor 40: 60%). */
  realmDepth?: number;
  mode: RngMode;
  /** Entity that benefits from the roll relative to the player: true when the defender is the player's ally. */
  defenderIsPlayer: boolean;
}

export interface DodgeResult {
  /** Probability of dodging (expected mode and diagnostic). */
  chance: number;
  /** Deterministic outcome for best/worst, or expected probability weighted value for expected. */
  effective: number;
  baseChance: number;
  speedContribution: number;
  independentChance: number;
  cappedChance: number;
  blockedByStone: boolean;
  alwaysDodge: boolean;
  cannotDodge: boolean;
  spell: boolean;
}

/** Core dodge chance computation following `dodge.formula` / `dodge.stacking` assumptions. */
export function computeDodge(input: DodgeInputs): DodgeResult {
  const dRules = input.defenderRules ?? createRuleMods();
  const aRules = input.attackerRules ?? createRuleMods();
  const dBags = input.extraBags ?? [];
  const aBags = input.attackerExtraBags ?? [];
  const spell = !!input.spell;
  let blockedByStone = false;
  let cannotDodge = !!dRules.flags.cannotDodge;
  let alwaysDodge = !!dRules.flags.alwaysDodge || !!dRules.flags.perfectDodge;
  for (const b of dBags) {
    if (b.flags.cannotDodge) cannotDodge = true;
    if (b.flags.alwaysDodge || b.flags.perfectDodge) alwaysDodge = true;
  }

  const statusStrength = input.statusStrength ?? (() => 0);
  const resistant = input.resistant ?? (() => false);

  // Stone blocks dodging (half penalty when Stone-resistant).
  const stoneStr = statusStrength('stone');
  if (stoneStr >= 1 && !resistant('stone')) {
    blockedByStone = true;
    cannotDodge = true;
  }

  for (const b of aBags) if (b.flags.cannotBeDodged || b.flags.ignoreDodge) cannotDodge = true;
  if (aRules.flags.cannotBeDodged || aRules.flags.ignoreDodge) cannotDodge = true;
  // Assumption: anti-dodge ("cannot be dodged") wins over always-dodge unless the defender also ignores anti-dodge.
  if ((dRules.flags.ignoreCannotBeDodged || dBags.some((b) => b.flags.ignoreCannotBeDodged)) && !aRules.flags.unblockable && !aBags.some((b) => b.flags.unblockable)) {
    cannotDodge = false;
  }

  const stoneFactor = stoneStr > 0
    ? (resistant('stone') ? Math.max(0, 1 - 0.5 * (stoneStr >= 1 ? 1 : stoneStr)) : Math.max(0, 1 - stoneStr))
    : 1;

  // Exact errata formula: 5% base; when faster, 5% x (defender Speed / attacker Speed), capped at 30% from Speed.
  // Trait/perk/card dodge chances are added on top of the Speed-derived chance.
  let speedContribution: number;
  if (spell) speedContribution = 0;
  else speedContribution = speedDodgeContribution(input.defenderSpeed, input.attackerSpeed);
  const baseBasePct: number = SIM_CONSTANTS.dodgeBasePct;
  let base: number = spell ? baseBasePct * clamp01(dRules.spellDodgeRatio) : speedContribution;
  let dodgeSet: number | null = dRules.dodgeChanceSet;
  let dodgeMin: number | null = dRules.dodgeChanceMin;
  let dodgeMax: number | null = dRules.dodgeChanceMax;
  let dodgePercent = dRules.dodgeChancePercent;
  let dodgeMultiplier = dRules.custom.dodgeMultiplier ?? 1;
  let dodgeBasePercent = dRules.custom.dodgeBasePercent ?? 0;
  let enemyDodgeFlat = aRules.custom.enemyDodgeFlat ?? 0;
  let enemyDodgeSet: number | null = aRules.custom.enemyDodgeSet ?? null;
  let dodgeFlatSum = dRules.dodgeChanceFlat;
  for (const b of dBags) {
    dodgeFlatSum += b.dodgeChanceFlat;
    dodgePercent += b.dodgeChancePercent;
    dodgeMultiplier *= b.custom.dodgeMultiplier ?? 1;
    dodgeBasePercent += b.custom.dodgeBasePercent ?? 0;
    if (b.dodgeChanceSet != null) dodgeSet = b.dodgeChanceSet;
    if (b.dodgeChanceMin != null) dodgeMin = Math.max(dodgeMin ?? 0, b.dodgeChanceMin);
    if (b.dodgeChanceMax != null) dodgeMax = dodgeMax == null ? b.dodgeChanceMax : Math.min(dodgeMax, b.dodgeChanceMax);
  }
  for (const b of aBags) {
    enemyDodgeFlat += b.custom.enemyDodgeFlat ?? 0;
    if (b.custom.enemyDodgeSet != null) enemyDodgeSet = b.custom.enemyDodgeSet;
  }
  if (spell) {
    const ratio = clamp01(dRules.spellDodgeRatio);
    if (dodgeSet != null) base = Math.min(base, dodgeSet * ratio);
  } else {
    base += enemyDodgeFlat;
    if (enemyDodgeSet != null) base = Math.min(base, enemyDodgeSet);
    base += dodgeFlatSum;
    base *= 1 + dodgePercent;
    base *= dodgeMultiplier;
    base *= 1 + dodgeBasePercent;
    if (dodgeSet != null) base = dodgeSet;
    if (dodgeMin != null) base = Math.max(base, dodgeMin);
  }
  if (spell) blockedByStone = stoneStr >= 1 && !resistant('stone');
  base *= stoneFactor;

  // Independent chances (Agile from status plus traits/IR independent modifiers).
  const independentList: number[] = [];
  if (!spell) {
    const agileBase = SIM_CONSTANTS.agileDodgeChancePct * statusStrength('agile');
    if (agileBase > 0) {
      const agileMods = input.statusChanceMods?.('agile');
      const agile = agileMods ? combineStatusActivation(agileBase, agileMods) : statusActivationChanceForRules(dRules, 'agile', agileBase);
      independentList.push(clamp01(agile));
    }
    for (const p of dRules.dodgeIndependent) independentList.push(clamp01(p));
    for (const b of dBags) for (const p of b.dodgeIndependent) independentList.push(clamp01(p));
  }
  let independentChance = 0;
  if (independentList.length > 0) {
    let miss = 1;
    for (const p of independentList) miss *= 1 - p;
    independentChance = 1 - miss;
  }
  if (cannotDodge) {
    base = 0;
    independentChance = 0;
  }

  // Caps.
  let cap: number = SIM_CONSTANTS.dodgeOverallCapPct;
  if (SIM_CONSTANTS.dodgeLowLevelCapEqualsLevel && input.defenderLevel > 0 && input.defenderLevel < 25 && !spell) {
    // A creature below level 25 can dodge at most its level percent.
    cap = Math.min(cap, Math.max(0, input.defenderLevel / 100));
  }
  if (input.defenderSide === 'enemy' && input.realmDepth != null && input.realmDepth > 0) {
    // Errata: enemies in normal battles have lower maximum dodge on early floors.
    if (input.realmDepth < 20) cap = Math.min(cap, SIM_CONSTANTS.dodgeEnemyFloorCap);
    else if (input.realmDepth < 40) cap = Math.min(cap, SIM_CONSTANTS.dodgeEnemyFloorCapHigh);
  }
  if (dodgeMax != null) cap = Math.min(cap, dodgeMax);
  if (dodgeMin != null) cap = Math.max(cap, dodgeMin);

  // Minimum 5% chance (except anti-dodge/Stone/never-dodge overrides) for attack dodge.
  const minChance = spell ? 0 : SIM_CONSTANTS.dodgeBasePct;
  const forcedZero = cannotDodge || (dodgeSet != null && dodgeSet <= 0);
  if (!forcedZero && !spell) base = Math.max(base, minChance);
  const baseClamped = clamp(base, 0, cap);
  const combinedRaw = 1 - (1 - baseClamped) * (1 - independentChance);
  const chance = clamp(combinedRaw, 0, cap);
  const cappedChance = chance;

  let effective: number;
  if (alwaysDodge && !cannotDodge) {
    effective = 1;
  } else if (input.mode === 'expected') {
    effective = chance;
  } else {
    // best/worst: guard deterministic outcomes by player perspective.
    const dodges = chance > 0;
    const success = input.defenderIsPlayer ? input.mode === 'best' : input.mode === 'worst';
    effective = dodges ? (success ? 1 : 0) : 0;
  }

  return {
    chance,
    effective,
    baseChance: baseBasePct,
    speedContribution,
    independentChance,
    cappedChance,
    blockedByStone,
    alwaysDodge,
    cannotDodge,
    spell,
  };
}

export interface CritInputs {
  attackerSpeed: number;
  defenderSpeed: number;
  attackerStatuses?: Partial<Record<StatusId, { potency?: number }>>;
  defenderStatuses?: Partial<Record<StatusId, { potency?: number }>>;
  attackerRules?: RuleMods;
  defenderRules?: RuleMods;
  statusStrength?: (id: StatusId) => number;
  resistant?: (id: StatusId) => boolean;
  /** Optional engine-side status activation modifiers (rules + side-scoped bags). */
  statusChanceMods?: (id: StatusId) => StatusActivationMods | null | undefined;
  /** Side-scoped static rule bags that apply to attacker/defender. */
  extraBags?: RuleMods[];
  defenderExtraBags?: RuleMods[];
  mode: RngMode;
  /** True when the attacker belongs to the player. */
  attackerIsPlayer: boolean;
  /** Explicit canCrit flag (false for indirect). */
  canCrit?: boolean;
  bypassStone?: boolean;
}

export interface CritResult {
  chance: number;
  /** Effective probability/multiplier weight: expected = probability; best/worst = 0 or 1. */
  effectiveChance: number;
  /** Crit damage bonus (0.25 = +25% bonus; multiplier = 1 + bonus). */
  bonus: number;
  multiplier: number;
  /** Multiplier to apply to damage for the given RNG mode. */
  damageMultiplier: number;
  blockedByStone: boolean;
  alwaysCrit: boolean;
  cannotCrit: boolean;
}

/** Raw critical hit chance before modifiers (5% base, speed scaling when faster; 5% minimum). */
export function critChanceFromSpeed(attackerSpeed: number, defenderSpeed: number): number {
  const a = Math.max(0, attackerSpeed);
  const d = Math.max(1, defenderSpeed);
  const base = SIM_CONSTANTS.critBaseChancePct;
  if (!SIM_CONSTANTS.critChanceSpeedScaling) return base;
  if (a > d) {
    // 5% x attackerSpeed/targetSpeed when faster; never below 5%. Capped at 100% later.
    return Math.max(base, base * (a / d));
  }
  return base;
}

/** Critical damage bonus from Speed: 25% + max(0, 100% + 100% * ln(attackerSpeed / targetSpeed)). */
export function critBonusFromSpeed(attackerSpeed: number, defenderSpeed: number): number {
  const a = Math.max(1, attackerSpeed);
  const d = Math.max(1, defenderSpeed);
  const ratio = a / d;
  const logTerm = SIM_CONSTANTS.critDamageFlatLogPct + SIM_CONSTANTS.critDamageLogScale * Math.log(Math.max(ratio, 1e-9));
  return Math.max(
    SIM_CONSTANTS.critDamageMinBonusPct,
    SIM_CONSTANTS.critDamageBaseBonusPct + Math.max(0, logTerm),
  );
}

export function computeCrit(input: CritInputs): CritResult {
  const aRules = input.attackerRules ?? createRuleMods();
  const dRules = input.defenderRules ?? createRuleMods();
  const aBags = input.extraBags ?? [];
  const dBags = input.defenderExtraBags ?? [];
  const statusStrength = input.statusStrength ?? (() => 0);
  const resistant = input.resistant ?? (() => false);
  const canCrit = input.canCrit !== false;
  let blockedByStone = false;
  let cannotCrit = !!aRules.flags.cannotCrit || !!dRules.flags.cannotBeCrit || !canCrit
    || aBags.some((b) => b.flags.cannotCrit) || dBags.some((b) => b.flags.cannotBeCrit);
  let alwaysCrit = !!aRules.flags.alwaysCrit || !!dRules.flags.alwaysBeCrit
    || aBags.some((b) => b.flags.alwaysCrit) || dBags.some((b) => b.flags.alwaysBeCrit);
  if ((aRules.flags.critIgnoresBlock || aBags.some((b) => b.flags.critIgnoresBlock)) && !canCrit) cannotCrit = false;

  const attackerStone = statusStrength('stone');
  let stoneFactor = 1;
  if (!input.bypassStone && attackerStone > 0) {
    if (attackerStone >= 1 && !resistant('stone')) {
      blockedByStone = true;
      cannotCrit = true;
      stoneFactor = 0;
    } else {
      stoneFactor = resistant('stone') ? Math.max(0, 1 - 0.5 * (attackerStone >= 1 ? 1 : attackerStone)) : Math.max(0, 1 - attackerStone);
    }
  }

  const baseFromSpeed = critChanceFromSpeed(input.attackerSpeed, input.defenderSpeed);
  let base = baseFromSpeed;
  let critFlat = aRules.critChanceFlat;
  let critPercent = aRules.critChancePercent;
  let critMultiplier = (aRules.custom.critMultiplier ?? 1) * (1 + (aRules.custom.critBasePercent ?? 0));
  let critSet = aRules.critChanceSet;
  let critMin = aRules.critChanceMin;
  let critMax = aRules.critChanceMax;
  let critBonusFlat = aRules.critDamageBonusFlat;
  for (const b of aBags) {
    critFlat += b.critChanceFlat;
    critPercent += b.critChancePercent;
    critMultiplier *= (b.custom.critMultiplier ?? 1) * (1 + (b.custom.critBasePercent ?? 0));
    if (b.critChanceSet != null) critSet = b.critChanceSet;
    if (b.critChanceMin != null) critMin = Math.max(critMin ?? 0, b.critChanceMin);
    if (b.critChanceMax != null) critMax = critMax == null ? b.critChanceMax : Math.min(critMax, b.critChanceMax);
    critBonusFlat += b.critDamageBonusFlat;
  }
  for (const b of dBags) {
    if (b.critChanceMin != null) critMin = Math.max(critMin ?? 0, b.critChanceMin);
    if (b.critChanceMax != null) critMax = critMax == null ? b.critChanceMax : Math.min(critMax, b.critChanceMax);
  }
  base += critFlat;
  base *= 1 + critPercent;
  base *= critMultiplier;
  if (critSet != null) base = critSet;
  base *= stoneFactor;

  const independentList: number[] = [];
  const savageBase = SIM_CONSTANTS.savageCritChancePct * statusStrength('savage');
  if (savageBase > 0) {
    const savageMods = input.statusChanceMods?.('savage');
    const savage = savageMods ? combineStatusActivation(savageBase, savageMods) : statusActivationChanceForRules(aRules, 'savage', savageBase);
    independentList.push(clamp01(savage * stoneFactor));
  }
  for (const p of aRules.critIndependent) independentList.push(clamp01(p * stoneFactor));
  for (const b of aBags) for (const p of b.critIndependent) independentList.push(clamp01(p * stoneFactor));
  if (dRules.critIndependent.length) for (const p of dRules.critIndependent) independentList.push(clamp01(p));
  for (const b of dBags) for (const p of b.critIndependent) independentList.push(clamp01(p));
  let independentChance = 0;
  if (independentList.length > 0) {
    let miss = 1;
    for (const p of independentList) miss *= 1 - p;
    independentChance = 1 - miss;
  }
  base = clamp(base, 0, 1);
  let combined = 1 - (1 - base) * (1 - independentChance);
  if (cannotCrit) {
    blockedByStone = blockedByStone || attackerStone >= 1 || !canCrit;
    combined = 0;
  }
  const minC = critMin ?? SIM_CONSTANTS.critChanceMinPct;
  const maxC = critMax ?? 1;
  combined = clamp(combined, minC, maxC);
  if (cannotCrit) combined = 0;
  if (alwaysCrit && !cannotCrit) combined = 1;

  let bonus = critBonusFromSpeed(input.attackerSpeed, input.defenderSpeed) + critBonusFlat;
  bonus = Math.max(SIM_CONSTANTS.critDamageMinBonusPct, bonus);
  // Allow a "critDamage" set/flag? Keep additive per assumption.
  const multiplier = 1 + bonus;

  let effectiveChance: number;
  if (alwaysCrit && !cannotCrit) effectiveChance = 1;
  else if (input.mode === 'expected') effectiveChance = combined;
  else if (combined <= 0) effectiveChance = 0;
  else {
    const success = input.attackerIsPlayer ? input.mode === 'best' : input.mode === 'worst';
    effectiveChance = success ? 1 : 0;
  }
  const damageMultiplier = 1 + effectiveChance * bonus;
  return {
    chance: combined,
    effectiveChance,
    bonus,
    multiplier,
    damageMultiplier,
    blockedByStone,
    alwaysCrit,
    cannotCrit,
  };
}

/* -------------------------------------------------------------------------- */
/* Scaling / condition helpers                                                */
/* -------------------------------------------------------------------------- */

export function resolveStatusId(value: string | null | undefined): StatusId | null {
  return normalizeStatusId(value);
}

export function resolveTriggerId(value: string | null | undefined): TriggerId | null {
  return normalizeTriggerId(value);
}

export function scalingBasisValue(
  amount: ScalingAmount,
  ctx: {
    actorStats?: StatBlock | null;
    targetStats?: StatBlock | null;
    sourceStats?: StatBlock | null;
    actorHp?: number; actorMaxHp?: number;
    targetHp?: number; targetMaxHp?: number;
    barrierPotency?: number;
    artifactStatTotal?: number;
    statSlotTotal?: number;
    damageDealt?: number;
    healingDone?: number;
    extra?: number;
  },
): number {
  const a = ctx.actorStats;
  const t = ctx.targetStats;
  const s = ctx.sourceStats ?? a;
  const pick = (st: StatBlock | null | undefined, key: StatKey | 'highestStat' | 'lowestStat' | 'highestOtherStat'): number => {
    if (!st) return 0;
    if (key === 'highestStat') return Math.max(st.health, st.attack, st.intelligence, st.defense, st.speed);
    if (key === 'lowestStat') return Math.min(st.health, st.attack, st.intelligence, st.defense, st.speed);
    if (key === 'highestOtherStat') return Math.max(st.attack, st.intelligence, st.defense, st.speed);
    return st[key] ?? 0;
  };
  const value = amount.value;
  switch (amount.scaling) {
    case 'flat':
      return value;
    case 'stat':
      return pick(a, (amount.stat ?? 'attack') as StatKey) * value;
    case 'percent':
      return value;
    case 'currentHp':
      return (ctx.actorHp ?? 0) * value;
    case 'missingHp':
      return Math.max(0, (ctx.actorMaxHp ?? 0) - (ctx.actorHp ?? 0)) * value;
    case 'maxHp':
      return (ctx.actorMaxHp ?? 0) * value;
    case 'attack':
      return (a?.attack ?? 0) * value;
    case 'intelligence':
      return (a?.intelligence ?? 0) * value;
    case 'defense':
      return (a?.defense ?? 0) * value;
    case 'speed':
      return (a?.speed ?? 0) * value;
    case 'health':
      return (a?.health ?? 0) * value;
    case 'highestStat':
      return pick(a, 'highestStat') * value;
    case 'lowestStat':
      return pick(a, 'lowestStat') * value;
    case 'highestOtherStat':
      return pick(a, 'highestOtherStat') * value;
    case 'targetMaxHp':
      return (ctx.targetMaxHp ?? t?.health ?? 0) * value;
    case 'targetCurrentHp':
      return (ctx.targetHp ?? 0) * value;
    case 'targetMissingHp':
      return Math.max(0, (ctx.targetMaxHp ?? 0) - (ctx.targetHp ?? 0)) * value;
    case 'targetAttack':
      return (t?.attack ?? 0) * value;
    case 'targetIntelligence':
      return (t?.intelligence ?? 0) * value;
    case 'targetDefense':
      return (t?.defense ?? 0) * value;
    case 'targetSpeed':
      return (t?.speed ?? 0) * value;
    case 'damageDealt':
      return (ctx.damageDealt ?? 0) * value;
    case 'healingDone':
      return (ctx.healingDone ?? 0) * value;
    case 'barrierPotency':
      return (ctx.barrierPotency ?? 0) * value;
    case 'targetBarrier':
      return (ctx.barrierPotency ?? 0) * value;
    case 'statSlotTotal':
      return (ctx.statSlotTotal ?? 0) * value;
    case 'artifactStatTotal':
      return (ctx.artifactStatTotal ?? 0) * value;
    case 'custom':
      return (ctx.extra ?? 0) * value;
    default:
      return value;
  }
}

export function compareValues(left: number, op: ComparisonOp, right: number): boolean {
  switch (op) {
    case '<': return left < right;
    case '<=': return left <= right;
    case '>': return left > right;
    case '>=': return left >= right;
    case '==': return Math.abs(left - right) < 1e-9;
    case '!=': return Math.abs(left - right) >= 1e-9;
    default: return false;
  }
}

export function conditionReferencesStatus(cond: EffectCondition): StatusId | null {
  if ('status' in cond && cond.status) return resolveStatusId(cond.status);
  return null;
}

export function actionPrimaryDamageKind(action: EffectAction): DamageKind | null {
  if (action.type === 'dealDamage') return action.damageKind;
  if (action.type === 'attack') return 'attack';
  return null;
}

export function targetKindIsSingleManual(selector: TargetSelector | undefined): boolean {
  if (!selector) return false;
  return selector.kind === 'primaryTarget' || selector.kind === 'spellTarget' || selector.kind === 'specific' || selector.kind === 'lowestStat' || selector.kind === 'highestStat';
}

export function targetKindIsAllEnemies(selector: TargetSelector | undefined): boolean {
  return !!selector && (selector.kind === 'allEnemies' || selector.kind === 'allCreatures' || selector.kind === 'adjacentEnemies');
}

export function targetSelectorIsHarmful(selector: TargetSelector | undefined, action: EffectAction): boolean {
  if (action.type === 'dealDamage' || action.type === 'applyStatus' || action.type === 'applyRandomStatus' || action.type === 'kill' || action.type === 'modifyStats' || action.type === 'removeStatus' || action.type === 'moveTimeline' || action.type === 'reflectDamage') return true;
  if (action.type === 'attack') return true;
  if (action.type === 'heal' || action.type === 'resurrect' || action.type === 'grantBarrier' || action.type === 'defend' || action.type === 'provoke') return false;
  return selector?.kind === 'allEnemies' || selector?.kind === 'randomEnemy' || selector?.kind === 'primaryTarget' || selector?.kind === 'spellTarget';
}

export interface TargetSelectionWeights<T> {
  target: T;
  weight: number;
}

export function uniformWeights<T>(targets: T[]): TargetSelectionWeights<T>[] {
  if (targets.length === 0) return [];
  const w = 1 / targets.length;
  return targets.map((target) => ({ target, weight: w }));
}

export function clauseTierOf(clause: EffectClause): CoverageTier {
  return effectiveClauseTier(clause);
}

export { SIM_CONSTANTS };

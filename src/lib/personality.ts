/**
 * Personality helpers (user item O2).
 *
 * Data-driven from `rules.personalities` (curated in data/curated/core.json, mapped 1:1
 * from the in-game Codex personality pages). An explicit PartySlot.personality always
 * overrides the simulator's global Personality baseline toggle for that slot; unset slots
 * keep the existing toggle behaviour; enemies stay neutral.
 */
import type { AppData, PersonalityRule, PersonalityStat, RulesData } from './types';
import { CLASS_PRIMARY_STAT, SIM_CONSTANTS, STAT_KEYS } from './sim/assumptions';
import type { StatBlock, StatKey } from './sim/types';

export type PersonalitySource =
  | AppData
  | Pick<AppData, 'rules'>
  | { rules?: Partial<RulesData> | null }
  | null
  | undefined;

export const PERSONALITY_STATS: readonly PersonalityStat[] = ['health', 'attack', 'intelligence', 'defense', 'speed'];

export const PERSONALITY_STAT_LABELS: Record<PersonalityStat, string> = {
  health: 'Health',
  attack: 'Attack',
  intelligence: 'Intelligence',
  defense: 'Defense',
  speed: 'Speed',
};

/** Curated personality rules from rules.personalities (tolerates older data without the block). */
export function personalityRulesOf(source: PersonalitySource): PersonalityRule[] {
  if (!source || typeof source !== 'object') return [];
  const rules = (source as { rules?: { personalities?: unknown } }).rules;
  if (rules && Array.isArray(rules.personalities)) return rules.personalities as PersonalityRule[];
  return [];
}

/** Look up a personality rule by id using AppData/rules. */
export function personalityRuleOf(source: PersonalitySource, id: unknown): PersonalityRule | null {
  if (typeof id !== 'string') return null;
  const trimmed = id.trim();
  if (!trimmed) return null;
  const rules = personalityRulesOf(source);
  return rules.find((r) => r.id === trimmed) ?? null;
}

/**
 * Normalize an explicit personality id: trimmed non-empty string, optionally checked against
 * rules.personalities. Invalid/unknown values become undefined (omitted from the slot).
 */
export function normalizePersonalityId(value: unknown, source?: PersonalitySource): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 80) return undefined;
  if (source) {
    const rules = personalityRulesOf(source);
    if (rules.length > 0) {
      return rules.some((r) => r.id === trimmed) ? trimmed : undefined;
    }
  }
  return trimmed;
}

export function isKnownPersonalityId(source: PersonalitySource, id: unknown): boolean {
  if (typeof id !== 'string') return false;
  const trimmed = id.trim();
  if (!trimmed) return false;
  const rules = personalityRulesOf(source);
  if (rules.length === 0) return false;
  return rules.some((r) => r.id === trimmed);
}

/** Return a slot with its optional personality normalized (unknown/invalid/null -> omitted). */
export function withNormalizedPersonality<T extends { personality?: string | null }>(slot: T, source?: PersonalitySource): T {
  const normalized = normalizePersonalityId(slot.personality, source);
  if (normalized === slot.personality) return slot;
  const { personality: _drop, ...rest } = slot;
  return (normalized === undefined ? rest : { ...rest, personality: normalized }) as T;
}

export function personalityName(source: PersonalitySource, id: unknown): string | null {
  return personalityRuleOf(source, id)?.name ?? null;
}

/** Short effect summary using the game Codex growth rates (40% boost / 20% penalty / 30% neutral). */
export function personalityEffectText(rule: Pick<PersonalityRule, 'boostStat' | 'penaltyStat'>): string {
  const boost = Math.round(SIM_CONSTANTS.personalityBoost * 100);
  const penalty = Math.round(SIM_CONSTANTS.personalityPenalty * 100);
  return `+${boost}% ${PERSONALITY_STAT_LABELS[rule.boostStat]} growth / ${penalty}% ${PERSONALITY_STAT_LABELS[rule.penaltyStat]} growth`;
}

export function personalityStatShort(rule: Pick<PersonalityRule, 'boostStat' | 'penaltyStat'>): string {
  return `${PERSONALITY_STAT_LABELS[rule.boostStat]} ↑ / ${PERSONALITY_STAT_LABELS[rule.penaltyStat]} ↓`;
}

export interface PersonalityScalingExplicit {
  boostStat: StatKey;
  penaltyStat: StatKey;
}

/**
 * Per-stat growth multipliers for a slot.
 * - Explicit personality: 40% boost stat / 20% penalty stat / 30% others (game Codex), regardless
 *   of the baseline toggle.
 * - Unset: baseline toggle ON → class-optimal 40% primary / 20% lowest other stat of `base`;
 *   OFF → 30% neutral.
 * - `benefitPct` (False Bravado / Calumnier hook) scales the deviation from the 30% neutral rate
 *   for both boost and penalty: boost = 30% + 10% × (1 + bonus/100),
 *   penalty = 30% − 10% × (1 + bonus/100), clamped at 0%.
 */
export function personalityMultipliers(
  base: StatBlock,
  klass: string,
  optimalPersonality: boolean,
  explicit?: PersonalityScalingExplicit | null,
  benefitPct = 0,
): Record<StatKey, number> {
  const neutral = SIM_CONSTANTS.personalityNeutral;
  const boostDeviation = SIM_CONSTANTS.personalityBoost - neutral;
  const penaltyDeviation = neutral - SIM_CONSTANTS.personalityPenalty;
  const benefitFactor = 1 + Math.max(0, benefitPct) / 100;
  const out: Record<StatKey, number> = {
    health: neutral, attack: neutral, intelligence: neutral, defense: neutral, speed: neutral,
  };
  let boostStat: StatKey | null = null;
  let penaltyStat: StatKey | null = null;
  if (explicit) {
    boostStat = explicit.boostStat;
    penaltyStat = explicit.penaltyStat;
  } else if (optimalPersonality) {
    const primary = (CLASS_PRIMARY_STAT[klass] ?? 'attack') as StatKey;
    const order: StatKey[] = ['health', 'attack', 'intelligence', 'defense', 'speed'];
    let lowest: StatKey = order.find((k) => k !== primary) ?? 'defense';
    for (const k of order) {
      if (k === primary) continue;
      if (base[k] < base[lowest]) lowest = k;
    }
    boostStat = primary;
    penaltyStat = lowest;
  }
  if (boostStat) {
    out[boostStat] = neutral + boostDeviation * benefitFactor;
    if (penaltyStat && penaltyStat !== boostStat) {
      out[penaltyStat] = Math.max(0, neutral - penaltyDeviation * benefitFactor);
    }
  }
  return out;
}

/** Parse a "gain N% more benefit from their Personalities" line (trait/card text). */
export function personalityBenefitPctFromText(text: string | null | undefined): number | null {
  if (!text) return null;
  const m = /gain(?:s)?\s+(\d+(?:\.\d+)?)%\s+(?:\(additive\)\s+)?more\s+benefit\s+from\s+their\s+personalities/i.exec(text);
  if (!m) return null;
  const pct = Number(m[1]);
  return Number.isFinite(pct) && pct > 0 ? pct : null;
}

/** Export helper for UI/checks: stat keys in canonical order. */
export const PERSONALITY_STAT_KEYS: readonly StatKey[] = STAT_KEYS;

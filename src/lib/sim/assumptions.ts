import type { StatBlock, StatKey } from './types';

/**
 * Modeled combat rules use the formulas published on the Siralim Wiki (Combat, Spell Gems, Debuffs, Class pages)
 * plus the installed game's localized effect text. Magnitudes that are not documented in either source are kept
 * as named constants here and listed on the Numbers page and in the Playbook formulas section.
 */
export const SIM_CONSTANTS = {
  /** Wiki Combat: attack damage = (MAX(Attack - Defense, 0) + 1% Attack) x modifiers + additional. */
  attackBasePct: 0.01,
  /** Wiki Combat: indirect damage subtracts 20% of Defense after modifiers. */
  indirectDefensePct: 0.20,
  /** Wiki Debuffs: Burning / Poisoned use 30% of the afflicter's Intelligence / Attack. */
  dotPotencyPct: 0.30,
  /** Wiki Debuffs: default duration for Burning, Poisoned, Bleeding, Weak, Vulnerable. */
  defaultStatusTurns: 3,
  /** Wiki Debuffs: Weak = -50% damage dealt, Vulnerable = +50% damage taken, Berserk = +50%. */
  weakPct: 0.50,
  vulnerablePct: 0.50,
  berserkPct: 0.50,
  /** Wiki Combat: Defending takes 35% less damage and has 50% more Defense. */
  defendDamageTakenFactor: 0.65,
  defendDefenseBonus: 0.50,
  /** Wiki Combat: party-wide spells have a 25% post-defense modifier. */
  aoeSpellFactor: 0.75,
  /** Wiki Classes: counter cycle. */
  classStrong: { Life: 'Death', Death: 'Chaos', Chaos: 'Sorcery', Sorcery: 'Nature', Nature: 'Life' } as Record<string, string>,
  classWeak: { Death: 'Life', Chaos: 'Death', Sorcery: 'Chaos', Nature: 'Sorcery', Life: 'Nature' } as Record<string, string>,
  /** Wiki Combat: Knowledge rank C gives +-15% vs that species (modeled as +15% dealt / -15% taken when the baseline toggle is on). */
  knowledgePct: 0.15,
  /** Wiki Rodian Creature Masters: 1% per Mastery up to 50. Toggle assumes maxed 50. */
  maxMastery: 50,
  /** Wiki Guilds: permanent bonuses are about 0.1% per rank, cycling across the guild's three bonuses. */
  guildBonusPerRankPerLine: 0.001 / 3,
  guildAssumedRank: 50,
  /** Wiki Artifacts: stat relic bonus is 0.1% per rank. */
  relicStatPctPerRank: 0.001,
  /** Wiki Combat formulas: critical chance/damage from Speed has no published formula; speed crits are not modeled. */
  critFromSpeedModeled: false,

  /** Assumption constants (documented approximations, not published numbers). */
  artifactTypeStatPctAt50: 0.15,
  artifactStatSlotPctPerStat: 0.10,
  artifactTrick: {
    attackDamagePct: 0.20,
    spellPotencyPct: 0.20,
    damageReductionPct: 0.15,
    classStrengthPct: 0.25,
  } as Record<string, number>,
  /** Personality: neutral = 30% multiplier on every stat; "optimal" puts 40% on the class's primary stat and 20% on the lowest other stat. */
  personalityNeutral: 0.30,
  personalityBoost: 0.40,
  personalityPenalty: 0.20,
  /** Gear mode benchmark assumes mid-game tier 25 artifacts / tier 10 gems / rank 25 relics; max assumes tier 50 + extra. */
  benchmarkGear: { artifactTier: 25, gemTier: 10, relicRank: 25, extraUpgrade: false },
  maxGear: { artifactTier: 50, gemTier: 15, relicRank: 100, extraUpgrade: true },
} as const;

/** Spell potency tiers from the wiki Spell Gems table (% of Intelligence), with the Combat page's +10% base note applied. */
export const SPELL_TIERS = [
  { key: 'small', label: 'Small', potency: 1.00, ignoreDefense: 0.00 },
  { key: 'moderate', label: 'Moderate', potency: 1.20, ignoreDefense: 0.10 },
  { key: 'large', label: 'Large', potency: 1.30, ignoreDefense: 0.20 },
  { key: 'massive', label: 'Massive', potency: 1.40, ignoreDefense: 0.30 },
  { key: 'devastating', label: 'Devastating', potency: 1.60, ignoreDefense: 0.40 },
] as const;
export type SpellTier = (typeof SPELL_TIERS)[number];

export const CLASS_PRIMARY_STAT: Record<string, StatKey> = {
  Life: 'health',
  Death: 'defense',
  Chaos: 'attack',
  Sorcery: 'intelligence',
  Nature: 'speed',
};

export const STAT_KEYS: StatKey[] = ['health', 'attack', 'intelligence', 'defense', 'speed'];

export const ASSUMPTION_LINES: string[] = [
  'Attack, spell and indirect damage use the formulas on the Siralim Wiki Combat page (attack mixes Attack vs Defense with +1% Attack; spells compare potency vs Defense with tier-based Defense ignored; indirect damage subtracts 20% of Defense after modifiers).',
  'Spell potency tiers come from the wiki Spell Gems table (small/moderate/large/massive/devastating), with the +10% base potency noted on the Combat page.',
  'Burning and Poisoned use 30% of the afflicter\'s Intelligence / Attack as potency and last 3 turns by default; Weak is -50% damage dealt and Vulnerable is +50% damage taken.',
  'Level stats use Level x Base Stat x Personality% (30% neutral; 40%/20% when the Personality baseline toggle is on).',
  'Critical chance/damage from Speed has no published formula on the wiki and is not simulated; only explicitly stated critical modifiers are considered.',
  'Artifact magnitudes that are not printed in game text are transparent assumptions: +15% of the type stat at tier 50, +10% of a stat per matching Stat Slot material, and a small modeled set of Trick modifiers (attack/spell +20%, damage reduction 15%, class strength 25%).',
  'Relic stat bonus is +0.1% per rank; Guild bonuses are about 0.1% per rank cycling across the three guild lines (rank 50 assumed when the toggle is on).',
  'Baselines (Guild bonuses, maxed Mastery, Knowledge rank C, optimal Personality) are OFF by default so numbers stay comparable; turn them on to reflect an account-wide maxed setup.',
  'Scenarios: a training dummy has no turns and uses your configured or benchmark stats; preset realm enemies use the average wiki stat line at the chosen level and a simple attack policy.',
  'Turn policy: each creature automatically picks the highest estimated immediate-value action (attack, a modeled damaging Spell Gem, or Defend/Provoke when that triggers a modeled effect).',
  'Effects the rule engine does not model are never silently added: they are listed on the Numbers page and the modeled coverage percentage is shown on every result.',
];

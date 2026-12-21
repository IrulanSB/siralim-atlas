import type { StatBlock, StatKey } from './types';
import { assumptionHeadlines } from './assumptionRegistry';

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
  /** Assumption cap on multiplicative Burning potency stacking in one battle (keeps repeated boosts finite). */
  burningPotencyMultiplierCap: 1000,
  /** Wiki Gate of the Gods: party creatures are always scaled to level 100. */
  gateAllyLevel: 100,
  /** Wiki Gate of the Gods: enemy level by difficulty 1..10. */
  gateEnemyLevelByDifficulty: {
    1: 100, 2: 150, 3: 200, 4: 250, 5: 300, 6: 400, 7: 500, 8: 700, 9: 1000, 10: 1500,
  } as Record<number, number>,

  // -------------------------------------------------------------------------
  // Full-coverage rebuild constants (all additive; existing keys above unchanged)
  // See assumptionRegistry.ts for ids/explanations backing these values.
  // -------------------------------------------------------------------------

  /** Dodge: base 5%; Speed difference adds up to +30 percentage points; overall cap 90%; low-level cap = attacker level. */
  dodgeBasePct: 0.05,
  dodgeSpeedContributionCap: 0.30,
  dodgeOverallCapPct: 0.90,
  dodgeLowLevelCapEqualsLevel: true,
  /** Enemy level-advantage floor caps (normal / high-or-boss); exact split is an explicit assumption. */
  dodgeEnemyFloorCap: 0.30,
  dodgeEnemyFloorCapHigh: 0.60,

  /** Crit chance: base 5%; when faster, 5% x attackerSpeed / targetSpeed (minimum 5%). */
  critBaseChancePct: 0.05,
  critChanceMinPct: 0.05,
  critChanceSpeedScaling: true,
  critAppliesToSpells: true,
  /** Crit damage bonus = 25% + max(0, 100% + 100% x ln(attackerSpeed / targetSpeed)); equal +125%, 2x +194%, 3x +235%, 27x +455%. */
  critDamageBaseBonusPct: 0.25,
  critDamageFlatLogPct: 1.00,
  critDamageLogScale: 1.00,
  critDamageMinBonusPct: 0.25,

  /** Confusion: 50% chance per action, 3 turns default; redirects attacks/harmful single-target spells to a random ally. */
  confusionChance: 0.50,
  confusionTurns: 3,

  /** Status effect values (source-backed unless noted). */
  agileDodgeChancePct: 0.20, // assumption: magnitude not printed in game text
  savageCritChancePct: 0.20, // assumption: magnitude not printed in game text
  barrierCapHighestStatPct: 2.00, // max 200% of highest stat at application, max-replace
  barrierMaxReplace: true,
  shelledNegatesNextAttackOrSpell: true,
  rebirthHealthPct: 0.50,
  protectedDamageReductionPct: 0.50,
  repellingSpellIgnorePct: 0.50,
  leechingHealPct: 0.25,
  mendingHealPct: 0.30, // reference/game text 30%
  mendingWikiHealPct: 0.25, // wiki conflict value
  blightedHealDamagePct: 0.50,
  bombAfflictorSpeedPct: 0.80,
  cursedTargetAttackPct: 1.00,
  bleedingCurrentHpPct: 0.30,
  maniaHealedPct: 0.03,
  maniaTurns: 1, // wiki default 1 turn; reference omits duration (explicit assumption)
  invertedOffsetPotency: true,
  snaredBreakChancePct: 0.10,
  snaredResistantBreakChancePct: 0.30, // 3x resistant
  frozenThawChancePct: 0.25,
  frozenResistantThawChancePct: 0.50, // 2x resistant
  frozenThawDoublesEachTurn: true,
  sleepingWakesOnDamage: true,
  scornedSilencedOverwriteEachOther: true,
  stoneDisablesDodgeCrit: true,
  splashingPct: 0.50, // reference/game text 50%
  splashingWikiPct: 1.00, // wiki conflict value
  proficientStatSlotBonusPct: 0.30,
  disarmedArtifactStatBonusesLost: true,
  disarmedArtifactHealthKept: true,
  disarmedArtifactTricksKept: true,
  disarmedArtifactTraitsKept: true,

  /** Healing rules: healing cannot exceed max HP unless stated; Leeching heals 25% of damage dealt; Blighted converts heals to damage. */
  healOverhealAllowed: false,
  leechingHealsFromAllDamage: true,

  /** Action limits per creature (wiki Combat): 15 per category per turn, 10 resurrections per battle, 10 extra traits at once. */
  actionLimitPerTurn: 15,
  actionCategoryLimitPerTurn: 15,
  resurrectionLimitPerBattle: 10,
  extraTraitLimitAtOnce: 10,

  /** Stat floors and diminishing returns (wiki Combat): floor 20% of start-of-battle; diminishing kicks in at 5x base (10x Further Beyond), min 1% of gain. */
  statFloorPctOfStart: 0.20,
  statGainDiminishingThreshold: 5,
  statGainDiminishingThresholdFurtherBeyond: 10,
  statGainDiminishingMinPct: 0.01,
  statLossOnDeathReset: true,

  /** Timeline rules (wiki Combat): top move sends current top to bottom and resets turn limits; bottom move ignored by bosses. */
  timelineTopSendsTopToBottom: true,
  timelineBottomImmuneBoss: true,
  timelineTopResetsTurnLimits: true,

  /** Minions (reference metadata): chance to leave after battle 5% lesser / 25% standard / 35% greater; stack cap 9 where stated. */
  minionDefaultLeaveChancePct: 0.25,
  minionLeaveChancePct: { lesserDemon: 0.05, standard: 0.25, greaterDemon: 0.35 } as Record<string, number>,
  minionStackCapPerType: 9,
} as const;

/** Gate of the Gods allies are always scaled to this level. */
export const GATE_ALLY_LEVEL = SIM_CONSTANTS.gateAllyLevel;

/** Gate of the Gods enemy level table (wiki): Difficulty 1..10 -> enemy level. */
export const GATE_ENEMY_LEVEL_TABLE: Record<number, number> = { ...SIM_CONSTANTS.gateEnemyLevelByDifficulty };

/** Clamp a Gate difficulty to 1..10 and return the fixed enemy level from the wiki table. */
export function gateEnemyLevel(difficulty: number | null | undefined): number {
  const n = typeof difficulty === 'number' && Number.isFinite(difficulty) ? Math.round(difficulty) : 1;
  const clamped = Math.max(1, Math.min(10, n));
  return GATE_ENEMY_LEVEL_TABLE[clamped] ?? 100;
}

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
  'Artifact magnitudes that are not printed in game text are transparent assumptions: +15% of the type stat at tier 50, +10% of a stat per matching Stat Slot material, and a small modeled set of Trick modifiers (attack/spell +20%, damage reduction 15%, class strength 25%).',
  'Relic stat bonus is +0.1% per rank; Guild bonuses are about 0.1% per rank cycling across the three guild lines (rank 50 assumed when the toggle is on).',
  'Baselines (Guild bonuses, maxed Mastery, Knowledge rank C, optimal Personality) are OFF by default so numbers stay comparable; enabling them reflects an account-wide maxed setup.',
  'Training dummy has no enemy turns and uses the configured or benchmark stats; legacy realm and boss presets keep their averaged synthetic stat profiles (now with clear-focused scoring).',
  'Scenario enemies (library and custom encounters) use real creature wiki base stats, class and neutral personality scaled at the chosen enemy level (level x base stat x 30%), with per-enemy level/stat-scale overrides applied where present.',
  'Enemy Spell Gems and traits are modeled where the rule engine supports them; unsupported enemy traits, spells and passives are listed in the scenario unmodeled notes and the enemy coverage summary instead of being silently added.',
  'Gate of the Gods fights scale the party to level 100 and use the wiki Difficulty 1-10 enemy level table (100, 150, 200, 250, 300, 400, 500, 700, 1000, 1500); god stats that are not data-backed are explicitly labeled as proxy approximations.',
  'Realm Depth records and labels depth/availability metadata only; it is never converted into or used to scale enemy level. Library selection warns when the chosen RD is below the entry\'s listed RD but does not filter it out. Enemy level is explicit (scenario fixed level or the explicit enemy-level override).',
  'Non-dummy scenarios score clearing the encounter: displayed damage credit is capped at enemy HP, while scoring also values uncapped raw/overkill damage, clear turns (TTK/clear-turn) and surviving team HP.',
  'Optimizer clear scoring is unsaturated beyond a binary clear: objective = 0.05 x coverage% + damage weight x (clear progress capped at 1 + 0.15 x overkill quality) + ttk weight x clear-turn value + survivability + consistency + speed weight x absolute speed quality. Overkill quality = min(16, log2(1 + overkill/target HP)) (continuous log reward through ~65,535x target HP overkill); raw/overkill metrics fall back to expected damage if absent. Speed quality = min(3, log2(1 + speedScore / (sim level x 10))) and never references the starting build, so re-optimizing an optimized build has stable objective semantics. Reported expectedDamage remains capped damage-to-clear.',
  'Optimizer fusion policies (default prefer): any = pure corrected score with fusion search still active; prefer = adds +0.05 per fused filled slot and +0.05 per preserved existing fusion pair for near-ties; require-all = every filled primary slot must have a legal fusion partner when feasible (unfilled slots carry -0.15 while searching; impossible cases return a best-effort build with a warning); preserve-existing = existing non-null fusion pairs are a hard constraint and are never unfused or replaced, while previously unfused slots may still be fused.',
  'Optimizer candidate tie-breaks are deterministic: policy gate (require-all / preserve-existing), score, fusion policy preference, raw/uncapped damage, overkill/clear margin, lower clear turns, survivability, consistency, then build signature. At least one fused and one unfused alternative are retained when both exist.',
  'Existing fusion partners remain eligible for optimization even when they are outside the selected creature pool: the pool only adds search candidates, and only banned creatures/traits, self-fusion or required/banned constraints can remove an existing fusion.',
  'Burning potency multiplicative boosts compound during a battle but are capped at 1000x (documented assumption) so repeated stacking stays finite.',
  'Custom encounters run through the same engine with real creatures and optional fusion, traits, gems and level overrides; scenarios marked profile-only or with no simulatable waves fall back to the training dummy with a warning.',
  'Turn policy: each creature automatically picks the highest estimated immediate-value action (attack, a modeled damaging Spell Gem, or Defend/Provoke when that triggers a modeled effect).',
  'Effects the rule engine does not model are never silently added: they are listed on the Numbers page and the modeled coverage percentage is shown on every result.',
  ...assumptionHeadlines(),
];

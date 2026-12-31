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
  /**
   * Gear assumption (v4.2):
   *  - benchmark: max normal artifact (tier 50, all 3 stat + 2 trick slots modeled), max spell gems (tier 15),
   *    no Relics (relicRank 0), no Nether Stone / extra upgrade (extraUpgrade false). Cards and Guilds are
   *    controlled by their own move toggles/baseline and are off by default.
   *  - max: the same plus the post-50 extra upgrade / Nether slot and rank-100 Relics.
   */
  benchmarkGear: { artifactTier: 50, gemTier: 15, relicRank: 0, extraUpgrade: false },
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

  /** Exact errata dodge formula: base 5%; if faster, 5% x (defender Speed / attacker Speed), capped at 30% from Speed; overall 90%; below level 25 max = level%. */
  dodgeBasePct: 0.05,
  dodgeSpeedContributionCap: 0.30,
  dodgeOverallCapPct: 0.90,
  dodgeLowLevelCapEqualsLevel: true,
  /** Enemy early-floor caps in normal battles: 30% below floor 20 and 60% below floor 40. */
  dodgeEnemyFloorCap: 0.30,
  dodgeEnemyFloorCapHigh: 0.60,

  /** Exact errata / wiki.gg gem-property mechanics (potency multipliers applied before spell-stat modifiers). */
  gemMagneticPctPerCopy: 0.15,
  gemSingularPctPerEmptySlot: 0.50,
  gemCascadingPctPerMissingCharge: 0.05,
  gemGenerousEtherealCharges: 1,
  gemCastTwiceBasePct: 0.58,
  gemCastTwicePerTierPct: 0.03,
  /** 2.0 Spell Gem property strength: 35% base + 5% per tier for Damage/Healing/Stats properties. */
  gemPropertyBasePct: 0.35,
  gemPropertyPerTierPct: 0.05,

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

/** 2.0 Spell Gem Damage/Healing/Stats property strength at a gem tier (35% base +5% per tier above 1). */
export function gemPropertyPctAtTier(tier: number): number {
  const t = Math.max(1, Math.min(15, Math.round(Number.isFinite(tier) ? tier : 1)));
  return SIM_CONSTANTS.gemPropertyBasePct + SIM_CONSTANTS.gemPropertyPerTierPct * (t - 1);
}

/** 2.0 Spell Gem "Chance to Cast Twice" chance at a gem tier (58% at tier 1, +3% per tier, capped 100%). */
export function gemCastTwiceChanceAtTier(tier: number): number {
  const t = Math.max(1, Math.min(15, Math.round(Number.isFinite(tier) ? tier : 1)));
  return Math.min(1, SIM_CONSTANTS.gemCastTwiceBasePct + SIM_CONSTANTS.gemCastTwicePerTierPct * (t - 1));
}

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
  'Level stats use Level x Base Stat x Personality%: 30% neutral; the Personality baseline toggle ON assumes an optimal personality (40% class primary / 20% lowest other stat) and OFF uses 30% for every stat.',
  'Explicit slot personalities use the in-game Codex growth rates verbatim (Game): 40% on the personality boost stat, 20% on its penalty stat and 30% on the other three stats; an explicit slot personality always overrides the Personality baseline toggle for that slot, fusion uses the primary creature slot personality, unset slots keep the toggle and enemies stay neutral. False Bravado (+100%) and Calumnier card tiers (+3% additive each) scale the boost/penalty deviation from 30% (documented Modeled assumption).',
  'Artifact magnitudes that are not printed in game text are transparent assumptions: +15% of the type stat at tier 50, +10% of a stat per matching Stat Slot material, and a small modeled set of Trick modifiers (attack/spell +20%, damage reduction 15%, class strength 25%).',
  'Relic stat bonus is +0.1% per rank; Guild bonuses are about 0.1% per rank cycling across the three guild lines (rank 50 assumed when the toggle is on).',
  'Baselines default: Optimal Personality ON (assume personality was changed: +40% primary / 20% lowest other stat); Guild bonuses and maxed Mastery (late-game systems) OFF; Codex knowledge rank C OFF (farmed per species).',
  'Default scenario is a real simulatable library encounter (nearest data-backed Realm pack to Realm Depth); Training Dummy and legacy realm/boss synthetic presets remain optional tools only, never defaults. Default turn horizon is 20 and ally level is 100 (Gate ally level).',
  'Gear assumed default = Benchmark: artifact at max normal tier 50 with all unlocked stat slots (3) and trick slots (2) filled with max materials, Spell Gem slots filled at tier 15, no Relics, no cards, no Guilds and no Nether Stone (extra upgrade off). Max gear adds the post-50 extra upgrade/Nether slot, rank-100 Relics and allows card/Guild optimisation.',
  'Scenario enemies (library and custom encounters) use real creature wiki base stats, class and neutral personality scaled at the chosen enemy level (level x base stat x 30%), with per-enemy level/stat-scale overrides applied where present.',
  'Modeled fair enemy loadout: innate/fused traits, class-legal property-less tier-15 Spell Gems (up to 3 auto-assigned when the spec lists none), and a class artifact whose tier scales with Realm Depth (model: T5 at RD 1, T20 at RD 50, T30 at RD 75, T50 at RD 240+) with all unlocked stat/trick slots filled. No Relics, cards, guilds or Nether Stones are assumed for enemies; boss multipliers remain labeled modeled approximations.',
  'Enemy Spell Gems and traits are modeled where the rule engine supports them; unsupported enemy traits, spells and passives are listed in the scenario unmodeled notes and the enemy coverage summary instead of being silently added.',
  'Realm Instability 0-5 (the game name; not "Insanity", and not Gate difficulty) is partially modeled: eligible non-boss enemies in realm/master/custom encounters have a deterministic approx 15% fusion chance per level (capped 75%) using real fusion math; Realm Properties are counted (2 extra per level, wiki one shown + one hidden) but not simulated; no flat enemy level/stat multiplier is applied.',
  'Gate of the Gods fights scale the party to level 100 and use the wiki Difficulty 1-10 enemy level table (100, 150, 200, 250, 300, 400, 500, 700, 1000, 1500); god stats that are not data-backed are explicitly labeled as proxy approximations.',
  'Realm Depth records and labels depth/availability metadata only; it is never converted into or used to scale enemy level. Default Realm Depth is at least the party\'s highest creature acquisition/unlock depth; any custom depth can be entered. Library selection warns when the chosen RD is below the entry\'s listed RD but does not filter it out. Enemy level is explicit (scenario fixed level or the explicit enemy-level override).',
  'Non-dummy scenarios score clearing the encounter: displayed damage credit is capped at enemy HP, while scoring also values uncapped raw/overkill damage, clear turns (TTK/clear-turn) and surviving team HP.',
  'Optimizer scoring = weighted sum of explicit dual-benchmark qualities (coverage is never scored): dummy damage ratio vs starting build, dummy TTK value, absolute Speed quality, enemy-attack expected survival, worst-case survival (only when weighted), control, reliability (worst/expected damage floor) and optional soft build-cost bonus. Worst-case survival quality = worst-run team HP% / 100, halved if any ally dies in the worst run (0 unless the worstSurvival weight is raised, e.g., Never die). Reported expectedDamage remains capped damage-to-clear.',
  'Optimizer fusion policies (default prefer): any = pure corrected score with fusion search still active; prefer = small tie-break only (+0.05 per fused filled slot, +0.02 per preserved existing fusion pair) so objective score decides; require-all = every filled primary slot must have a legal fusion partner when feasible (unfilled slots carry -0.05 while searching; impossible cases return a best-effort build with a warning); preserve-existing = existing non-null fusion pairs are a hard constraint and are never unfused or replaced, while previously unfused slots may still be fused.',
  'Optimizer candidate tie-breaks are deterministic: policy gate (require-all / preserve-existing), score, fusion policy preference, raw/uncapped damage, overkill/clear margin, lower clear turns, survivability, consistency, then build signature. At least one fused and one unfused alternative are retained when both exist.',
  'Existing fusion partners remain eligible for optimization even when they are outside the selected creature pool: the pool only adds search candidates, and only banned creatures/traits, self-fusion or required/banned constraints can remove an existing fusion.',
  'Burning potency multiplicative boosts compound during a battle but are capped at 1000x (documented assumption) so repeated stacking stays finite.',
  'Custom encounters run through the same engine with real creatures and optional fusion, traits, gems and level overrides; scenarios marked profile-only or with no simulatable waves fall back to the training dummy with a warning.',
  'Turn policy: each creature automatically picks the highest estimated immediate-value action (attack, a modeled damaging Spell Gem, or Defend/Provoke when that triggers a modeled effect).',
  'Effects the rule engine does not model are never silently added: they are listed on the Numbers page and the modeled coverage percentage is shown on every result.',
  ...assumptionHeadlines(),
];

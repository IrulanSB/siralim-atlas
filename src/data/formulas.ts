/**
 * Curated formula reference (Workstream L).
 *
 * Every entry carries an exact honesty label from the shared vocabulary, explicit source
 * references and worked examples. Game mechanics use verbatim installed 2.0 wording where
 * quoted; damage/crit/dodge use the simulator's actual constants and formulas in
 * `src/lib/sim/assumptions.ts` / `rules.ts`. Nothing here invents game math: values that
 * are modeled assumptions are labeled Modeled/Simulated and point at the assumption ids.
 */

export const FORMULA_HONESTY_LABELS = [
  'Game',
  'Wiki',
  'Game+Wiki',
  'Unknown',
  'Simulated',
  'Modeled',
  'Proxy',
] as const;

export type FormulaHonestyLabel = (typeof FORMULA_HONESTY_LABELS)[number];

export type FormulaReferenceKind =
  | 'constant'
  | 'assumption'
  | 'rule'
  | 'perk'
  | 'trait'
  | 'mod'
  | 'creature'
  | 'status'
  | 'gameText'
  | 'source';

export interface FormulaReference {
  kind: FormulaReferenceKind;
  id: string;
  note?: string;
}

export interface FormulaExample {
  label: string;
  calculation: string;
  outcome: string;
  note?: string;
}

export interface FormulaEntry {
  id: string;
  title: string;
  label: FormulaHonestyLabel;
  /** Concise symbolic/plain formula. */
  formula: string;
  explanation: string;
  breakdown?: string[];
  examples: FormulaExample[];
  references: FormulaReference[];
  caveats?: string[];
}

export interface FormulaGroup {
  id: string;
  title: string;
  description: string;
  entries: FormulaEntry[];
}

export const FORMULA_GROUPS: readonly FormulaGroup[] = [
  {
    id: 'stats-personality',
    title: 'Stats & personality',
    description: 'Level scaling, the in-game personality growth rates and fused base stats, including worked Abomination Brute examples.',
    entries: [
      {
        id: 'stat-level-growth',
        title: 'Level stat growth',
        label: 'Game',
        formula: 'Stat = Level × Base Stat × growth rate',
        explanation:
          'Creatures gain 30% of their base amount per level; the personality raises one stat to 40% growth per level and lowers another to 20% growth per level. The other three stats stay at 30%.',
        breakdown: [
          'Base Stat: the creature\'s level-1 base stat from the Atlas snapshot (for example Abomination Brute: Health 42, Attack 22, Intelligence 12, Defense 17, Speed 17).',
          'Growth rate per level (per the in-game personality Codex text): 40% for the personality\'s boosted stat, 20% for its penalized stat, 30% for the other three stats.',
          'The rate multiplies the base amount per level; it is not a +40% / -20% adjustment on top of a 100% baseline.',
        ],
        examples: [
          {
            label: 'Lv 100 Abomination Brute with Lazy (+40% Health growth / 20% Attack growth)',
            calculation:
              'Health 100 × 42 × 0.40 = 1,680; Attack 100 × 22 × 0.20 = 440; Intelligence 100 × 12 × 0.30 = 360; Defense 100 × 17 × 0.30 = 510; Speed 100 × 17 × 0.30 = 510.',
            outcome: 'Health 1,680 · Attack 440 · Intelligence 360 · Defense 510 · Speed 510 (Total 3,500).',
            note:
              'The unmodified Level × Base Stat product for Health is 4,200 (100 × 42); applying the 40% Health growth rate gives 1,680. Neutral 30% growth gives Health 1,260 (100 × 42 × 0.30), not 4,200.',
          },
        ],
        references: [
          { kind: 'gameText', id: 'L_CODD_CREATURES_PERSONALITIES' },
          { kind: 'gameText', id: 'L_CODD_CREATURES_HEALTH_PERSONALITIES' },
          { kind: 'rule', id: 'personalities' },
          { kind: 'constant', id: 'personalityNeutral' },
          { kind: 'constant', id: 'personalityBoost' },
          { kind: 'constant', id: 'personalityPenalty' },
          { kind: 'creature', id: 'creature:abomination-brute' },
        ],
      },
      {
        id: 'personality-rates',
        title: 'Personality growth rates',
        label: 'Game',
        formula: 'Boosted stat 40% per level · penalized stat 20% per level · remaining three stats 30% per level',
        explanation:
          'All 20 personalities pick one stat to grow at 40% per level and one different stat to grow at only 20% per level. Changing personality adjusts stats retroactively.',
        breakdown: [
          'Lazy: +Health / -Attack; Apathetic: +Health / -Defense; Relaxed: +Health / -Speed; Indifferent: +Health / -Intelligence.',
          'Attack personalities: Reckless, Brave, Brutal, Daring; Intelligence: Analytical, Careful, Clever, Shrewd.',
          'Defense: Selfless, Protective, Gentle, Peaceful; Speed: Nervous, Bashful, Shy, Timid.',
        ],
        examples: [
          {
            label: 'Same rates with False Bravado (+100% benefit from personalities)',
            calculation:
              'Existing Atlas modeled hook: boost = 30% + 10% × (1 + 100/100) = 50%; penalty = 30% − 10% × (1 + 100/100) = 10%.',
            outcome: 'Boosted stat grows at 50% and penalized stat at 10% while that trait/card hook is active.',
            note: 'This scaling hook is labeled Modeled in the simulator assumptions; the base 40/30/20 rates above are Game text.',
          },
        ],
        references: [
          { kind: 'gameText', id: 'L_CODD_CREATURES_PERSONALITIES' },
          { kind: 'gameText', id: 'L_CODD_CREATURES_ATTACK_PERSONALITIES' },
          { kind: 'gameText', id: 'L_CODD_CREATURES_INTELLIGENCE_PERSONALITIES' },
          { kind: 'gameText', id: 'L_CODD_CREATURES_DEFENSE_PERSONALITIES' },
          { kind: 'gameText', id: 'L_CODD_CREATURES_SPEED_PERSONALITIES' },
          { kind: 'rule', id: 'personalities' },
          { kind: 'constant', id: 'personalityNeutral' },
          { kind: 'constant', id: 'personalityBoost' },
          { kind: 'constant', id: 'personalityPenalty' },
        ],
      },
      {
        id: 'fusion-base-stats',
        title: 'Fusion base stats',
        label: 'Game',
        formula: 'Fused stat = floor((primary stat + fusion partner stat) / 2); Total = Health + Attack + Intelligence + Defense + Speed; class = fusion partner\'s class',
        explanation:
          'Fusing averages each base stat with the fusion partner and rounds down. Total is the sum of the five rounded-down stats; the offspring keeps both parents\' traits and takes its class from the fusion partner.',
        breakdown: [
          'Health, Attack, Intelligence, Defense and Speed are each averaged separately, then rounded down (floor).',
          'Total = the sum of the five rounded-down stats, not the average of the parents\' totals.',
          'Class comes from the fusion partner (secondary parent); race comes from the primary parent.',
          'Without a fusion partner the primary creature\'s stats are used unchanged; if only the partner has stats, the partner\'s stats are used.',
        ],
        examples: [
          {
            label: 'Abomination Brute + Aegis Angel',
            calculation:
              'Health floor((42 + 31) / 2) = 36; Attack floor((22 + 21) / 2) = 21; Intelligence floor((12 + 16) / 2) = 14; Defense floor((17 + 17) / 2) = 17; Speed floor((17 + 22) / 2) = 19.',
            outcome: 'Health 36 · Attack 21 · Intelligence 14 · Defense 17 · Speed 19 (Total 107) · Life class from Aegis Angel.',
            note: 'Total 107 is the sum of the rounded-down stats, not the 108.5 average of the parents\' totals (110 and 107).',
          },
        ],
        references: [
          { kind: 'gameText', id: 'L_CODD_CREATURES_FUSION' },
          { kind: 'creature', id: 'creature:abomination-brute' },
          { kind: 'creature', id: 'creature:aegis-angel' },
          { kind: 'source', id: 'src/lib/build.ts · effectiveBaseStats / effectiveCreatureClass' },
        ],
      },
    ],
  },
  {
    id: 'gem-capacity',
    title: 'Spell Gem capacity',
    description: 'How many Spell Gems a creature may equip, with a full component breakdown.',
    entries: [
      {
        id: 'spell-gem-capacity',
        title: 'Spell Gem slots',
        label: 'Game',
        formula: 'Spell Gem capacity = 3 base + Spell Gem Slots trick bonuses + Expanded Mind ranks + other perk/trait/Nether bonuses',
        explanation:
          'By default a creature can equip up to 3 Spell Gems; the game Codex notes that limits can be raised by Spell Gem properties, creature traits, specialization perks and more, up to 18 Spell Gems.',
        breakdown: [
          'Base slots: 3 (rules.spellGemRules.defaultSlots matches the in-game Codex default).',
          'Spell Gem Slots (Artifact trick material): each socketed Spell Gem Slots trick adds 1 slot in Atlas; the material text says "Creature has additional Spell Gem slots." without printing a magnitude.',
          'Evoker · Expanded Mind: +1 slot per rank for your creatures (maximum 5 extra Gems).',
          'Other modeled sources: Artifact Trick Slots, Nether Stone extra slots, Gray Matter (Animatus only), Sovereignty (per missing party member), Taste For Treasure (Guardian +5), and the traits Adept Wizarding (+1), Spell Tap (+3 holder), Prismagic (+3 holder), Conduit Strike (+1 per unique party class), Master of Shapeshifters (+1 per Shapeshifter), Proof Is In The Pudding (+1 per Dumpling).',
        ],
        examples: [
          {
            label: '3 base + Spell Gem Slots trick + Expanded Mind rank 1',
            calculation: '3 base + 1 (Artifact Trick Slot: Spell Gem Slots) + 1 (Expanded Mind rank 1) = 5.',
            outcome: '5 Spell Gem slots.',
          },
          {
            label: 'Maximum printed cap',
            calculation: 'In-game Codex: "At most, a creature can have 18 Spell Gems equipped with the help of these bonuses."',
            outcome: '18 Spell Gems (game-documented maximum).',
          },
        ],
        caveats: [
          'The Spell Gem Slots trick material text does not print a number; counting each selected Spell Gem Slots trick as +1 is the Atlas planning model in src/lib/gems.ts. Anointments count at rank 1, consistent with the rest of the app; temporary/extra slots can be recorded with the manual Spell Gem slot field.',
        ],
        references: [
          { kind: 'gameText', id: 'L_CODD_SPELLGEMS_INTRODUCTION' },
          { kind: 'rule', id: 'spellGemRules.defaultSlots' },
          { kind: 'mod', id: 'artmod:spellgemslots' },
          { kind: 'perk', id: 'perk:evoker:expanded-mind' },
          { kind: 'perk', id: 'perk:animator:gray-matter' },
          { kind: 'perk', id: 'perk:druid:sovereignty' },
          { kind: 'perk', id: 'perk:unassigned:taste-for-treasure' },
          { kind: 'trait', id: 'trait:adept-wizarding' },
          { kind: 'trait', id: 'trait:spell-tap' },
          { kind: 'trait', id: 'trait:prismagic' },
          { kind: 'trait', id: 'trait:conduit-strike' },
          { kind: 'trait', id: 'trait:master-of-shapeshifters' },
          { kind: 'trait', id: 'trait:proof-is-in-the-pudding' },
          { kind: 'source', id: 'src/lib/gems.ts · creatureGemCapacity' },
        ],
      },
    ],
  },
  {
    id: 'damage-crit-dodge',
    title: 'Damage, critical hits & dodge',
    description: 'Simulator formulas and constants with honest Wiki / Modeled / Simulated labels.',
    entries: [
      {
        id: 'attack-damage',
        title: 'Attack damage',
        label: 'Wiki',
        formula: 'Attack damage = (max(Attack − Defense, 0) + 1% × Attack) × damage modifiers + additional damage',
        explanation:
          'The Siralim Wiki Combat formula starts with the positive Attack − Defense difference plus 1% of Attack, then applies damage modifiers and additional damage.',
        breakdown: [
          'Base term uses max(Attack − Defense, 0); Defense cannot push it below zero.',
          'Plus 1% of the attacker\'s Attack (SIM_CONSTANTS.attackBasePct = 0.01).',
          'Multipliers include modeled dealt-damage modifiers (traits, buffs/debuffs, gear, class strength) and additional flat damage where an effect adds it.',
        ],
        examples: [
          {
            label: 'Attack 1,000 vs Defense 400 with a +20% damage modifier',
            calculation: 'max(1,000 − 400, 0) + 1% × 1,000 = 600 + 10 = 610; 610 × 1.20 = 732.',
            outcome: '732 damage before additional flat damage.',
          },
        ],
        caveats: [
          'Multipliers from individual traits/spells are only applied when the simulator models that effect; unmodeled effects stay listed on the Numbers page.',
        ],
        references: [
          { kind: 'source', id: 'Siralim Wiki · Combat' },
          { kind: 'constant', id: 'attackBasePct' },
          { kind: 'source', id: 'src/lib/sim/rules.ts · attack resolution / src/lib/sim/assumptions.ts' },
        ],
      },
      {
        id: 'crit-chance',
        title: 'Critical hit chance',
        label: 'Modeled',
        formula: '5% base; when attacker Speed > target Speed: max(5%, 5% × attacker Speed / target Speed); final clamp 0–100%',
        explanation:
          'Critical chance starts at 5%; a faster attacker scales it proportionally to the Speed ratio, never below 5%. The community-derived Speed formula is an explicit Atlas/community modeling assumption rather than a published wiki formula.',
        breakdown: [
          'Base and minimum chance: 5% (SIM_CONSTANTS.critBaseChancePct / critChanceMinPct).',
          'Faster attacker: 5% × attacker Speed / target Speed (for example 200 vs 100 = 10%).',
          'Independent chances (for example Savage, assumed 20%) combine multiplicatively after the base chance; Stone blocks crits unless bypassed; final chance is clamped to 0–100%.',
        ],
        examples: [
          { label: 'Equal Speed 100 vs 100', calculation: 'max(5%, 5% × 100 / 100) = 5%.', outcome: '5% critical chance.' },
          { label: 'Attacker Speed 200 vs target 100', calculation: '5% × 200 / 100 = 10%.', outcome: '10% critical chance.' },
        ],
        caveats: ['Community-derived fit to displayed Speed breakpoints; labeled Modeled, not a verbatim game formula. Spells can crit; indirect damage cannot.'],
        references: [
          { kind: 'assumption', id: 'crit.formula' },
          { kind: 'assumption', id: 'crit.damage_stacking' },
          { kind: 'constant', id: 'critBaseChancePct' },
          { kind: 'constant', id: 'critChanceMinPct' },
          { kind: 'constant', id: 'critChanceSpeedScaling' },
          { kind: 'source', id: 'src/lib/sim/rules.ts · critChanceFromSpeed' },
        ],
      },
      {
        id: 'crit-bonus',
        title: 'Critical hit damage bonus',
        label: 'Modeled',
        formula: 'Crit bonus = 25% + max(0, 100% + 100% × ln(attacker Speed / target Speed)); damage multiplier = 1 + bonus',
        explanation:
          'The critical damage bonus uses the community-fitted logarithm formula: +125% at equal Speed, about +194% at 2× Speed, +235% at 3× Speed and +455% at 27× Speed, with a minimum +25% bonus.',
        breakdown: [
          'Base bonus: 25% (critDamageBaseBonusPct).',
          'Log term: 100% + 100% × ln(Speed ratio) (critDamageFlatLogPct / critDamageLogScale), floored at zero before adding to the base.',
          'Critical damage modifiers stack additively with this Speed-derived bonus; minimum bonus is 25%.',
        ],
        examples: [
          { label: 'Equal Speed', calculation: '25% + max(0, 100% + 100% × ln(1)) = 125% bonus.', outcome: '×2.25 critical damage.' },
          { label: '2× Speed', calculation: '25% + 100% + 100% × ln(2) ≈ 194.31% bonus.', outcome: '≈ ×2.94 critical damage.' },
          { label: '3× Speed', calculation: '25% + 100% + 100% × ln(3) ≈ 234.86% bonus.', outcome: '≈ ×3.35 critical damage.' },
          { label: '27× Speed', calculation: '25% + 100% + 100% × ln(27) ≈ 454.59% bonus.', outcome: '≈ ×5.55 critical damage.' },
        ],
        caveats: ['Community-derived fit to wiki-stated Speed breakpoints; labeled Modeled.'],
        references: [
          { kind: 'assumption', id: 'crit.formula' },
          { kind: 'constant', id: 'critDamageBaseBonusPct' },
          { kind: 'constant', id: 'critDamageFlatLogPct' },
          { kind: 'constant', id: 'critDamageLogScale' },
          { kind: 'constant', id: 'critDamageMinBonusPct' },
          { kind: 'source', id: 'src/lib/sim/rules.ts · critBonusFromSpeed' },
        ],
      },
      {
        id: 'crit-expected-multiplier',
        title: 'Expected critical damage multiplier',
        label: 'Simulated',
        formula: 'Expected damage multiplier = 1 + effective crit chance × crit bonus',
        explanation:
          'In the simulator\'s expected mode, the critical contribution is probability-weighted: 1 + chance × bonus. Best/worst bounds instead treat the crit as certain or absent when the chance is above zero.',
        examples: [
          {
            label: 'Attacker Speed 200 vs target Speed 100',
            calculation: 'Chance = 10%; bonus = 25% + 100% + 100% × ln(2) ≈ 194.31%; expected multiplier = 1 + 0.10 × 1.9431 ≈ 1.194.',
            outcome: '≈ 19.4% expected damage increase from critical hits before other modifiers.',
          },
        ],
        references: [
          { kind: 'assumption', id: 'crit.formula' },
          { kind: 'constant', id: 'critBaseChancePct' },
          { kind: 'constant', id: 'critDamageBaseBonusPct' },
          { kind: 'constant', id: 'critDamageFlatLogPct' },
          { kind: 'constant', id: 'critDamageLogScale' },
          { kind: 'source', id: 'src/lib/sim/rules.ts · computeCrit' },
        ],
      },
      {
        id: 'dodge-chance',
        title: 'Dodge chance',
        label: 'Modeled',
        formula:
          'Dodge = min(cap, 5% × (defenderSpeed ÷ attackerSpeed) when faster, else 5%, + trait/card dodge) with independent chances multiplied',
        explanation:
          'Exact errata formula: base dodge is 5%; if the dodger is faster, 5% × (defender Speed ÷ attacker Speed), up to a maximum of 30% from Speed alone. Dodge chance from traits, perks and cards is then added on top and can pass 30%. Independent dodge chances (such as Agile, assumed 20%) roll separately. The overall cap is 90%; a creature below level 25 has a maximum equal to its level percent; enemies in normal battles are capped at 30% below floor 20 and 60% below floor 40. Minimum 5% except anti-dodge/never-dodge/Stone.',
        breakdown: [
          'Base/Speed dodge: 5% when slower or equal; faster dodger gets min(30%, 5% × defenderSpeed / attackerSpeed). Single-target spells use 0 unless Serenity applies.',
          'Trait/perk/card additive dodge is added on top of the Speed-derived chance; independent chances combine as 1 − Π(1 − p), then the total is clamped to the cap.',
          'Caps: overall 90% (dodgeOverallCapPct); below level 25 max = defenderLevel / 100; enemy early-floor caps 30% below floor 20 and 60% below floor 40.',
          'Stone prevents dodging unless the effect bypasses it; Agile adds an assumed independent 20% chance (modeled).',
        ],
        examples: [
          { label: 'Equal Speed 100 vs 100', calculation: '5% base (not faster) = 5%.', outcome: '5% dodge chance.' },
          { label: 'Defender Speed 200 vs attacker Speed 100', calculation: 'min(30%, 5% × 200 / 100) = 10%.', outcome: '10% dodge chance.' },
          {
            label: '10% base plus independent Agile (assumed 20%)',
            calculation: '1 − (1 − 0.10) × (1 − 0.20) = 1 − 0.72 = 0.28.',
            outcome: '28% combined dodge chance (under the 90% cap).',
          },
        ],
        caveats: [
          'Agile\'s 20% magnitude is assumed because game text prints no number. Serenity applies a fraction of base dodge only to spells.',
        ],
        references: [
          { kind: 'assumption', id: 'dodge.formula' },
          { kind: 'assumption', id: 'dodge.stacking' },
          { kind: 'assumption', id: 'dodge.enemy_floor_caps' },
          { kind: 'assumption', id: 'status.agile.dodge_chance' },
          { kind: 'constant', id: 'dodgeBasePct' },
          { kind: 'constant', id: 'dodgeSpeedContributionCap' },
          { kind: 'constant', id: 'dodgeOverallCapPct' },
          { kind: 'constant', id: 'dodgeLowLevelCapEqualsLevel' },
          { kind: 'constant', id: 'dodgeEnemyFloorCap' },
          { kind: 'constant', id: 'dodgeEnemyFloorCapHigh' },
          { kind: 'constant', id: 'agileDodgeChancePct' },
          { kind: 'status', id: 'buff:agile' },
          { kind: 'source', id: 'src/lib/sim/rules.ts · computeDodge' },
        ],
      },
    ],
  },
];

export const ALL_FORMULAS: readonly FormulaEntry[] = FORMULA_GROUPS.flatMap((group) => group.entries);

export function formulaById(id: string): FormulaEntry | null {
  return ALL_FORMULAS.find((entry) => entry.id === id) ?? null;
}

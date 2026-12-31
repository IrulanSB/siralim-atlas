/**
 * Assumption registry for the full-coverage simulator rebuild.
 *
 * Every non-source-backed magnitude or modeling decision gets a stable id here.
 * Effect IR clauses and status definitions reference these ids by string
 * (`assumptionIds`), and the coverage layer must never report an `approx`
 * clause/effect without at least one resolvable assumption id.
 *
 * Source notes intentionally stay generic ("game text", "wiki formula",
 * "community formula", "internal decision") so patch/UI copy can be trimmed or
 * reworded without chasing external citations in code.
 */

export type AssumptionCategory =
  | 'dodge'
  | 'crit'
  | 'control'
  | 'status'
  | 'healing'
  | 'stats'
  | 'actions'
  | 'timeline'
  | 'minions'
  | 'resurrection'
  | 'combat'
  | 'specialization'
  | 'parser';

export type AssumptionConfidence =
  | 'source-backed'
  | 'community-formula'
  | 'explicit-assumption'
  | 'source-conflict';

export type AssumptionParam = number | string | boolean | number[];

export interface AssumptionEntry {
  /** Stable identifier referenced from IR clauses, status definitions and coverage entries. */
  id: string;
  /** Concise user-facing line; entries with a headline are appended to ASSUMPTION_LINES. */
  headline?: string;
  /** Complete internal/UI explanation of the modeled rule or decision. */
  text: string;
  category: AssumptionCategory;
  confidence: AssumptionConfidence;
  /** Generic provenance note (game text / wiki formula / community formula / internal decision). */
  source: string;
  /** Mechanic/status/registry tags this assumption applies to. */
  usedBy: string[];
  /** Names of constants in `assumptions.ts` that implement this decision. */
  constants?: string[];
  /** Structured values mirroring the constants/params for tests and tooling. */
  params?: Record<string, AssumptionParam>;
}

const ENTRIES: AssumptionEntry[] = [
  // -------------------------------------------------------------------------
  // Dodge / critical hits
  // -------------------------------------------------------------------------
  {
    id: 'dodge.formula',
    headline:
      'Dodge is 5% base, or 5% x (defender Speed / attacker Speed) when faster (max 30% from Speed); trait/perk/card dodge adds on top, overall cap 90%, level <25 cap = level%, enemy early-floor caps 30%/60%.',
    text:
      'Exact errata formula: base dodge chance is 5%. If the dodger is faster than the attacker, the Speed-derived chance is 5% x (dodger Speed / attacker Speed), up to a maximum of 30% from Speed alone. Dodge chance from traits, perks and cards is then added on top and can pass 30%. Overall maximum 90%; a creature below level 25 has a maximum equal to its level percent. Enemies in normal battles have a lower maximum on early floors: 30% below floor 20 and 60% below floor 40. Minimum 5% except anti-dodge/never-dodge effects.',
    category: 'dodge',
    confidence: 'source-backed',
    source: 'wiki.gg Formulas & Errata (Great Big List of Siralim Ultimate Formulas and Errata)',
    usedBy: ['dodge', 'engine', 'ir', 'status:agile', 'status:stone'],
    constants: [
      'dodgeBasePct',
      'dodgeSpeedContributionCap',
      'dodgeOverallCapPct',
      'dodgeLowLevelCapEqualsLevel',
      'dodgeEnemyFloorCap',
      'dodgeEnemyFloorCapHigh',
    ],
    params: {
      basePct: 0.05,
      speedContributionCapPct: 0.3,
      overallCapPct: 0.9,
      lowLevelCapEqualsLevel: true,
      lowLevelCapThreshold: 25,
      minChancePct: 0.05,
      enemyEarlyFloor20CapPct: 0.3,
      enemyEarlyFloor40CapPct: 0.6,
    },
  },
  {
    id: 'dodge.stacking',
    headline:
      'Base/Speed dodge is one additive chance; "additional, independent chance to dodge" sources (Agile, traits) roll separately and combine multiplicatively toward the 90% cap; "greater chance to dodge" modifiers add to the base chance.',
    text:
      'Base dodge and the Speed contribution are added into a single chance. Effects phrased as an "additional, independent chance to dodge" (Agile, traits, card independent lines) roll as separate independent checks; the combined chance to be hit is the product of failed checks and the overall dodge chance is still capped at 90%. Effects phrased as "X% greater chance to dodge" modify the base/Speed chance additively, not as separate rolls.',
    category: 'dodge',
    confidence: 'community-formula',
    source: 'game wording + community stacking description',
    usedBy: ['dodge', 'status:agile', 'ir', 'engine'],
    params: {
      baseAndSpeedAdditive: true,
      independentSourcesMultiply: true,
      greaterChanceAdditiveToBase: true,
      overallCapPct: 0.9,
    },
  },
  {
    id: 'dodge.enemy_floor_caps',
    text:
      'Enemies in normal battles have lower dodge maximums on early floors: capped at 30% below realm floor 20 and 60% below realm floor 40 (errata). Boss/high-level flags do not select the cap; realm depth does.',
    category: 'dodge',
    confidence: 'source-backed',
    source: 'wiki.gg Formulas & Errata (early-floor enemy dodge maximums)',
    usedBy: ['dodge', 'engine'],
    constants: ['dodgeEnemyFloorCap', 'dodgeEnemyFloorCapHigh'],
    params: { belowFloor20CapPct: 0.3, belowFloor40CapPct: 0.6 },
  },
  {
    id: 'crit.formula',
    headline:
      'Critical chance is 5% base, scaling to 5% x attacker Speed / target Speed when faster (minimum 5%); critical damage bonus is 25% + max(0, 100% + 100% x ln(attacker Speed / target Speed)) — about +125% at equal Speed, +194% at 2x, +235% at 3x, +455% at 27x (explicit assumption).',
    text:
      'Critical chance starts at 5%. If the attacker is faster than the target, chance is 5% multiplied by attacker Speed / target Speed, never below 5%. Critical damage bonus is 25% + max(0, 100% + 100% * ln(attacker Speed / target Speed)): equal Speed gives +125% bonus, 2x gives about +194%, 3x about +235%, and 27x about +455%. These formulas are a community-derived fit with the displayed breakpoints and are treated as an explicit assumption.',
    category: 'crit',
    confidence: 'community-formula',
    source: 'community formula fitted to wiki-stated 2x/3x/27x values',
    usedBy: ['crit', 'engine', 'ir', 'status:savage', 'status:stone'],
    constants: [
      'critBaseChancePct',
      'critChanceMinPct',
      'critChanceSpeedScaling',
      'critDamageBaseBonusPct',
      'critDamageFlatLogPct',
      'critDamageLogScale',
      'critDamageMinBonusPct',
    ],
    params: {
      baseChancePct: 0.05,
      minChancePct: 0.05,
      bonusBasePct: 0.25,
      bonusFlatPct: 1.0,
      bonusLogScale: 1.0,
      minBonusPct: 0.25,
      equalSpeedBonusPct: 1.25,
      twoXBonusPct: 1.943,
      threeXBonusPct: 2.349,
      twentySevenXBonusPct: 4.546,
    },
  },
  {
    id: 'crit.damage_stacking',
    text:
      'Critical damage modifiers from effects ("+X% critical damage") stack additively with the Speed-derived critical bonus. Attacks and spells can critically hit; indirect damage cannot. Minimum/maximum critical chance modifiers from traits/cards are applied after base chance computation, and Stone suppresses critical hits entirely unless the effect is immune to Stone.',
    category: 'crit',
    confidence: 'source-backed',
    source: 'wiki combat formula + game status text',
    usedBy: ['crit', 'engine', 'status:savage', 'status:stone'],
    constants: ['critAppliesToSpells'],
    params: { additiveWithSpeedBonus: true, spellsCanCrit: true, indirectCanCrit: false },
  },
  {
    id: 'combat.on_attack_requires_health_damage',
    text:
      'On-attack / after-attack triggers require the attack to deal actual Health damage to a creature; attacks that are dodged, absorbed by Barrier, or negated by Shelled do not count as "after attack" for trigger purposes (the attack action itself still occurred for action-based triggers).',
    category: 'combat',
    confidence: 'source-backed',
    source: 'wiki combat on-attack trigger rule',
    usedBy: ['combat', 'trigger:after_attack', 'trigger:after_attack_damage', 'trigger:after_damage_dealt', 'engine'],
    params: { requiresHealthDamage: true },
  },

  // -------------------------------------------------------------------------
  // Confusion / control
  // -------------------------------------------------------------------------
  {
    id: 'confusion.chance_duration',
    text: 'Confused has a 50% chance to redirect an eligible action and lasts 3 turns by default.',
    category: 'control',
    confidence: 'source-backed',
    source: 'game status text',
    usedBy: ['status:confused', 'control', 'engine'],
    constants: ['confusionChance', 'confusionTurns'],
    params: { chance: 0.5, turns: 3 },
  },
  {
    id: 'confusion.targeting',
    headline:
      'Confused creatures have a 50% chance per action (3 turns) to redirect attacks and harmful single-target spells to a random living ally; AoE spells are unaffected, multi-hit actions use one roll, and with no living ally the action resolves normally.',
    text:
      'Once per action, a Confused creature has a 50% chance to redirect: attacks and harmful single-target spells target a uniformly random living ally instead of an enemy. Friendly spells, Defend/Provoke and non-targeted actions are unaffected. If the creature has no living ally, the action resolves normally against enemies. Expected mode weights the redirected outcome at 50% (best/worst force it off/on).',
    category: 'control',
    confidence: 'explicit-assumption',
    source: 'game status text + explicit edge-case decisions',
    usedBy: ['status:confused', 'control', 'engine'],
    params: {
      chance: 0.5,
      randomLivingAlly: true,
      noAllyFallback: 'normal_action',
      redirectAttack: true,
      redirectHarmfulSingleTargetSpell: true,
    },
  },
  {
    id: 'confusion.aoe',
    text:
      'Area-of-effect and multi-target spells are not redirected by Confusion; only attacks and single-target harmful spells are eligible.',
    category: 'control',
    confidence: 'explicit-assumption',
    source: 'internal modeling decision from game wording ("harmful spells on their allies")',
    usedBy: ['status:confused', 'control', 'engine'],
    params: { redirectAoe: false, redirectSingleTargetOnly: true },
  },
  {
    id: 'confusion.multihit',
    text:
      'Confusion rolls once per action, not per hit. If an attack or eligible spell has multiple hits, every hit uses the redirected target.',
    category: 'control',
    confidence: 'explicit-assumption',
    source: 'internal modeling decision',
    usedBy: ['status:confused', 'control', 'engine'],
    params: { rollsPerAction: 1, allHitsRedirected: true },
  },
  {
    id: 'status.blind.targeting',
    text:
      'Blind creatures cannot choose targets for attacks or single-target spells; the engine selects a uniformly random valid enemy target for each action. AoE spells and non-targeted actions are unaffected.',
    category: 'control',
    confidence: 'explicit-assumption',
    source: 'game status text + explicit random-target policy',
    usedBy: ['status:blind', 'control', 'engine'],
    params: { randomTargetAttacks: true, randomTargetSingleSpells: true, affectsAoe: false },
  },
  {
    id: 'status.scorned_silenced.overwrite',
    text:
      'Scorned prevents both manual and triggered attacks; Silenced prevents both manual and triggered casts. Applying Scorned removes Silenced and applying Silenced removes Scorned; both last 1 turn by default. Resistant creatures instead deal 50% less damage with the blocked action type.',
    category: 'control',
    confidence: 'source-backed',
    source: 'game status text + wiki debuff notes',
    usedBy: ['status:scorned', 'status:silenced', 'control', 'engine'],
    params: { scornedTurns: 1, silencedTurns: 1, resistantPenaltyPct: 0.5, mutualOverwrite: true },
  },
  {
    id: 'status.frozen.thaw',
    text:
      'Frozen prevents the creature from acting. At the start of its turn it has a 25% chance to thaw; after each of its turns the thaw chance doubles (25% -> 50% -> 100%). Frozen-resistant creatures start at 50% thaw chance (2x) and still double.',
    category: 'control',
    confidence: 'source-backed',
    source: 'game status text',
    usedBy: ['status:frozen', 'control', 'engine'],
    constants: ['frozenThawChancePct', 'frozenResistantThawChancePct', 'frozenThawDoublesEachTurn'],
    params: { baseThawChancePct: 0.25, resistantThawChancePct: 0.5, doublesEachTurn: true },
  },
  {
    id: 'status.snared.break',
    text:
      'Snared keeps the creature at the bottom of the Timeline. It has a 10% chance to break free at the start of each creature\'s turn (30% for Snared-resistant creatures, triple) and lasts 3 turns by default.',
    category: 'control',
    confidence: 'source-backed',
    source: 'game status text + wiki debuff notes',
    usedBy: ['status:snared', 'control', 'timeline', 'engine'],
    constants: ['snaredBreakChancePct', 'snaredResistantBreakChancePct'],
    params: { breakChancePct: 0.1, resistantBreakChancePct: 0.3, timing: 'start_of_each_creature_turn' },
  },
  {
    id: 'status.sleeping.wake',
    text:
      'Sleeping prevents the creature from acting until it takes damage or the debuff expires (3 turns). The engine assumes any damage (attack, spell or indirect) wakes the creature; Sleeping-resistant creatures wake at the start of their turn.',
    category: 'control',
    confidence: 'explicit-assumption',
    source: 'game status text + explicit wake-on-any-damage decision',
    usedBy: ['status:sleeping', 'control', 'engine'],
    params: { wakesOnAnyDamage: true, resistantWakesAtTurnStart: true, defaultTurns: 3 },
  },
  {
    id: 'status.stone.dodge_crit',
    text:
      'Stone prevents the creature from dodging and from dealing critical damage (both base and independent chances). Stone-resistant creatures have a 50% lower chance to dodge and to deal critical damage. Default duration is 1 turn.',
    category: 'control',
    confidence: 'source-backed',
    source: 'game status text + wiki debuff notes',
    usedBy: ['status:stone', 'control', 'dodge', 'crit', 'engine'],
    params: { blocksDodge: true, blocksCrit: true, resistantPenaltyPct: 0.5, defaultTurns: 1 },
  },

  // -------------------------------------------------------------------------
  // Status magnitudes and edge rules
  // -------------------------------------------------------------------------
  {
    id: 'status.barrier.cap',
    text:
      'Barrier absorbs damage up to its potency and is removed when depleted. Its strength cannot exceed 200% of the creature\'s highest stat at the moment the buff is applied. Reapplying Barrier uses max-replace: the higher potency and longer duration are kept and potencies do not add.',
    category: 'status',
    confidence: 'source-backed',
    source: 'game status text + wiki buff notes',
    usedBy: ['status:barrier', 'engine', 'ir'],
    constants: ['barrierCapHighestStatPct'],
    params: { capHighestStatPct: 2.0, maxReplace: true, absorbsDamage: true },
  },
  {
    id: 'status.shelled.scope',
    text:
      'Shelled negates the next incoming attack or spell as a whole action (all hits of that action), then is removed. The negated action deals no Health damage and does not satisfy on-attack trigger requirements.',
    category: 'status',
    confidence: 'explicit-assumption',
    source: 'game status text + explicit multi-hit scope decision',
    usedBy: ['status:shelled', 'engine', 'ir'],
    params: { negatesNext: 'attack_or_spell', removesOnNegate: true, negatesAllHitsOfAction: true },
  },
  {
    id: 'status.inverted.potency',
    text:
      'Inverted makes the creature heal enemies instead of damaging them with attacks and spells, and damage allies instead of healing them. Its potency stores the damage/healing amount that must be offset; the debuff is removed once cumulative offset reaches that potency. Inverted (and Mania) are excluded from random-debuff applications.',
    category: 'status',
    confidence: 'explicit-assumption',
    source: 'game status text + wiki note + explicit offset accounting',
    usedBy: ['status:inverted', 'healing', 'engine'],
    params: { swapsDamageAndHealing: true, offsetPotency: true, excludedFromRandomDebuffs: true },
  },
  {
    id: 'status.disarmed.scope',
    headline:
      'Disarmed removes Artifact stat bonuses except Health but keeps Artifact trick and trait slots (explicit conflict assumption between game text and wiki wording).',
    text:
      'Modeled scope: Disarmed suppresses Artifact stat bonuses (flat/percent stat slots and artifact-type stat lines) while preserving the Health bonus, Artifact trick slots and Artifact trait slots. This follows the rebuild decision; the reference text says "lose the benefits ... other than health" and another source says all benefits except artifact traits, so the exact scope is a documented conflict.',
    category: 'status',
    confidence: 'source-conflict',
    source: 'game reference text vs wiki wording vs rebuild decision',
    usedBy: ['status:disarmed', 'engine'],
    params: {
      losesArtifactStatBonuses: true,
      preservesHealthBonus: true,
      preservesTrickSlots: true,
      preservesTraitSlots: true,
    },
  },
  {
    id: 'status.invisible.targeting',
    text:
      'Invisible prevents manual targeting by enemy attacks and single-target spells. Random-target and AoE effects can still hit the creature. The buff is removed after the owner takes an action (attack, cast, defend, provoke or an action granted by a trigger) unless an effect preserves it.',
    category: 'status',
    confidence: 'explicit-assumption',
    source: 'game status text ("cannot be manually targeted") + explicit AoE/random decision',
    usedBy: ['status:invisible', 'engine'],
    params: { blocksManualTargeting: true, blocksRandomOrAoe: false, removesAfterAction: true },
  },
  {
    id: 'status.mending.pct',
    headline:
      'Mending restores 30% Health at the start of the turn per reference/game text (wiki lists 25%; modeled as 30% with an explicit conflict assumption).',
    text:
      'Reference/game text says Mending recovers 30% Health at the start of the creature\'s turn; the wiki lists 25%. The engine models 30% and keeps the 25% value as a named conflict parameter so the alternate can be tested.',
    category: 'status',
    confidence: 'source-conflict',
    source: 'game reference text vs wiki buff page',
    usedBy: ['status:mending', 'healing', 'engine'],
    constants: ['mendingHealPct', 'mendingWikiHealPct'],
    params: { referenceHealPct: 0.3, wikiHealPct: 0.25, modeledHealPct: 0.3 },
  },
  {
    id: 'status.splashing.pct',
    headline:
      'Splashing deals 50% of attack damage to enemies adjacent to the target per reference/game text (wiki lists 100%; modeled as 50% with an explicit conflict assumption).',
    text:
      'Reference/game text says Splashing deals 50% of the damage to enemies adjacent to the attack target; the wiki lists 100%. The engine models 50% splash damage to adjacent enemies and keeps the 100% value as a named conflict parameter.',
    category: 'status',
    confidence: 'source-conflict',
    source: 'game reference text vs wiki buff page',
    usedBy: ['status:splashing', 'engine'],
    constants: ['splashingPct', 'splashingWikiPct'],
    params: { referenceSplashPct: 0.5, wikiSplashPct: 1.0, modeledSplashPct: 0.5 },
  },
  {
    id: 'status.proficient.scope',
    headline:
      'Proficient grants +30% to Artifact Stat Slot bonuses only (additive with other percentage stat-slot modifiers), leaving other Artifact benefits unchanged.',
    text:
      'Proficient grants 30% more benefit from the Artifact\'s Stat Slots. The engine applies the 30% bonus only to stat-slot-derived bonuses and stacks it additively with other percentage stat-slot modifiers; whether it affects non-stat-slot artifact properties is unclear, so the narrow scope is an explicit assumption.',
    category: 'status',
    confidence: 'source-conflict',
    source: 'game status text + explicit scope decision',
    usedBy: ['status:proficient', 'engine'],
    constants: ['proficientStatSlotBonusPct'],
    params: { statSlotBonusPct: 0.3, additive: true, affectsTricksOrTraits: false },
  },
  {
    id: 'status.auto_actions',
    text:
      'Defensive automatically Defends at the end of the owner\'s turn and Taunting automatically Provokes at the end of the owner\'s turn. These automatic actions resolve after the main action and end-of-turn effects, count as Defend/Provoke actions for triggers and per-turn action limits, and can be skipped if the creature is prevented from acting or dead.',
    category: 'status',
    confidence: 'explicit-assumption',
    source: 'game status text + explicit ordering decision',
    usedBy: ['status:defensive', 'status:taunting', 'trigger:after_defend', 'trigger:after_provoke', 'engine'],
    params: { resolvesAfterMainAction: true, countsAsAction: true, timing: 'turn_end' },
  },
  {
    id: 'status.warded.stat_loss',
    text:
      'Warded prevents all stat loss while active, including stat steals, percentage reductions and negative stat effects. Stats still reset to base on death unless a separate effect prevents that reset.',
    category: 'status',
    confidence: 'explicit-assumption',
    source: 'game status text + explicit scope decision',
    usedBy: ['status:warded', 'stats', 'engine'],
    params: { blocksAllStatLoss: true, blocksStatSteal: true, resetsOnDeath: true },
  },
  {
    id: 'status.feared.stat_gain',
    text:
      'Feared prevents all stat gains while active, including start-of-battle stat gains if Feared is applied before the stat-increase step of start-of-battle ordering. Start-of-battle order is: traits, races/classes, spell gems, buffs/debuffs/minions, stat increases, stat decreases, battle starts.',
    category: 'status',
    confidence: 'explicit-assumption',
    source: 'game status text + wiki start-of-battle order',
    usedBy: ['status:feared', 'stats', 'engine'],
    params: { blocksAllStatGain: true, blocksStartOfBattleGainsWhenActive: true },
  },
  {
    id: 'status.dot.potency',
    text:
      'Burning uses 30% of the afflictor\'s Intelligence and Poisoned uses 30% of the afflictor\'s Attack as their per-turn indirect damage potency; Bleeding deals 30% of the target\'s current Health. All three default to 3 turns, tick at the start of the afflicted creature\'s turn, are mitigated by 20% of Defense as indirect damage, and reapply with max-replace (highest potency, longest duration) up to the 1000x starting-potency growth cap.',
    category: 'status',
    confidence: 'source-backed',
    source: 'game status text + wiki debuff formulas',
    usedBy: ['status:burning', 'status:poisoned', 'status:bleeding', 'healing', 'engine'],
    constants: ['dotPotencyPct', 'defaultStatusTurns', 'indirectDefensePct', 'burningPotencyMultiplierCap'],
    params: { dotPotencyPct: 0.3, defaultTurns: 3, indirectDefensePct: 0.2, growthCapMultiplier: 1000 },
  },
  {
    id: 'status.bleeding.tick',
    text:
      'Bleeding deals damage equal to 30% of the target\'s current Health at the start of each of its turns (recalculated every tick, not frozen at application), as indirect damage subject to 20% Defense mitigation and indirect modifiers. Bleeding-resistant creatures take 66% less damage from Bleeding.',
    category: 'status',
    confidence: 'source-backed',
    source: 'game status text + wiki debuff notes',
    usedBy: ['status:bleeding', 'engine'],
    constants: ['bleedingCurrentHpPct'],
    params: { currentHpPct: 0.3, tickTiming: 'turn_start', resistantDamageReductionPct: 0.66 },
  },
  {
    id: 'status.bomb.timing',
    text:
      'Bomb detonates at the start of the afflicted creature\'s turn, dealing 80% of the afflictor\'s Speed as indirect damage, then is removed (unless an effect preserves it).',
    category: 'status',
    confidence: 'source-backed',
    source: 'game status text + wiki debuff notes',
    usedBy: ['status:bomb', 'engine'],
    constants: ['bombAfflictorSpeedPct'],
    params: { afflictorSpeedPct: 0.8, damageKind: 'indirect', removesOnDetonate: true },
  },
  {
    id: 'status.cursed.trigger',
    text:
      'When a Cursed creature deals damage with an attack or spell, it takes indirect damage equal to 100% of the damaged target\'s Attack. The engine triggers this once per damaging action and treats damage-to-Barrier as still dealing damage with an attack/spell (explicit interpretation).',
    category: 'status',
    confidence: 'explicit-assumption',
    source: 'game status text + explicit trigger interpretation',
    usedBy: ['status:cursed', 'engine'],
    constants: ['cursedTargetAttackPct'],
    params: { targetAttackPct: 1.0, damageKind: 'indirect', triggersOn: 'attack_or_spell_damage', oncePerAction: true },
  },
  {
    id: 'status.blighted.heal_conversion',
    text:
      'Blighted creatures cannot be healed. Any healing effect attempted on a Blighted creature applies no healing and instead deals damage equal to 50% of the attempted healing amount to the Blighted creature (indirect damage).',
    category: 'status',
    confidence: 'explicit-assumption',
    source: 'game status text + explicit recipient/damage-type decision',
    usedBy: ['status:blighted', 'healing', 'engine'],
    constants: ['blightedHealDamagePct'],
    params: { blocksHealing: true, healToDamagePct: 0.5, damageKind: 'indirect' },
  },
  {
    id: 'status.leeching.scope',
    text:
      'Leeching restores Health equal to 25% of damage dealt after mitigation, for all damage types excluding self-inflicted damage. Blighted converts the healing into damage as usual, and healing cannot exceed maximum Health.',
    category: 'status',
    confidence: 'explicit-assumption',
    source: 'game status text + explicit scope decisions',
    usedBy: ['status:leeching', 'healing', 'engine'],
    constants: ['leechingHealPct'],
    params: { healPctOfDamageDealt: 0.25, allDamageTypes: true, excludesSelfDamage: true },
  },
  {
    id: 'status.mania.potency',
    text:
      'When Mania is applied, its potency records 3% of the Health all creatures had recovered at that moment. At the end of the afflicted creature\'s turn it takes that stored amount as indirect damage. When Elegant/Round of Applause applies Mania after an ally heals an enemy, the recorded amount is 3% of that effective heal.',
    category: 'status',
    confidence: 'explicit-assumption',
    source: 'game status text + explicit snapshot/trigger decision',
    usedBy: ['status:mania', 'healing', 'spec:Elegant', 'engine'],
    constants: ['maniaHealedPct'],
    params: { healedPct: 0.03, damageKind: 'indirect', cadence: 'turn_end', recordsHealingAtApplication: true },
  },
  {
    id: 'status.mania.duration',
    headline:
      'Mania lasts 1 turn by default (wiki lists 1 turn; reference text omits duration) and deals 3% of Health all creatures recovered when applied at the end of the afflicted creature\'s turn.',
    text:
      'The reference status list omits Mania\'s duration while the wiki lists 1 turn. The engine models a 1-turn default; Mania is excluded from random-debuff applications. Mania deals indirect damage at the end of the afflicted creature\'s turn equal to 3% of total Health healed by all creatures at application time.',
    category: 'status',
    confidence: 'source-conflict',
    source: 'game reference text (omits duration) vs wiki debuff page (1 turn)',
    usedBy: ['status:mania', 'engine'],
    constants: ['maniaTurns'],
    params: { modeledTurns: 1, excludedFromRandomDebuffs: true },
  },
  {
    id: 'status.modifier_stacking',
    text:
      'Weak (-50% damage dealt), Vulnerable (+50% damage taken), Berserk (+50% damage dealt) and Protected (-50% damage taken) are multiplicative damage modifiers; separate sources stack multiplicatively, while percentage bonuses/penalties within the same source category add before multiplying. Individual "takes less damage" effects are capped at 80% unless stated otherwise.',
    category: 'status',
    confidence: 'source-backed',
    source: 'wiki combat damage modifier rules + game status text',
    usedBy: ['status:weak', 'status:vulnerable', 'status:berserk', 'status:protected', 'engine'],
    constants: ['weakPct', 'vulnerablePct', 'berserkPct', 'protectedDamageReductionPct'],
    params: { weakPct: 0.5, vulnerablePct: 0.5, berserkPct: 0.5, protectedPct: 0.5, perSourceDamageReductionCapPct: 0.8 },
  },
  {
    id: 'status.agile.dodge_chance',
    headline:
      'Agile has no printed magnitude; modeled as an independent 20% chance to dodge attacks (explicit assumption).',
    text:
      'Agile grants an additional, independent chance to dodge attacks, but neither the reference text nor wiki prints the magnitude. The engine models 20% as an explicit assumption; "greater chance" card/perk modifiers apply to this chance.',
    category: 'status',
    confidence: 'explicit-assumption',
    source: 'game status text with unstated magnitude',
    usedBy: ['status:agile', 'dodge', 'engine'],
    constants: ['agileDodgeChancePct'],
    params: { dodgeChancePct: 0.2, independent: true },
  },
  {
    id: 'status.savage.crit_chance',
    headline:
      'Savage has no printed magnitude; modeled as an independent 20% chance to deal critical damage with attacks (explicit assumption).',
    text:
      'Savage grants an additional, independent chance to deal critical damage with attacks, but neither the reference text nor wiki prints the magnitude. The engine models 20% as an explicit assumption; "greater chance" card/perk modifiers apply to this chance.',
    category: 'status',
    confidence: 'explicit-assumption',
    source: 'game status text with unstated magnitude',
    usedBy: ['status:savage', 'crit', 'engine'],
    constants: ['savageCritChancePct'],
    params: { critChancePct: 0.2, independent: true },
  },

  // -------------------------------------------------------------------------
  // Healing / resurrection
  // -------------------------------------------------------------------------
  {
    id: 'healing.rules',
    headline:
      'Healing is capped at maximum Health; Leeching heals 25% of damage dealt, Mending ticks 30% at turn start (wiki 25%), Blighted converts heals into 50% damage, and Inverted flips healing/damage recipients.',
    text:
      'Healing cannot exceed a creature\'s maximum Health; overheal is discarded (and does not count as Health recovered for Mania). Healing modifiers apply multiplicatively, then Blighted converts the attempted heal into damage, then Inverted redirects the heal to the opposing side. Leeching triggers after damage is dealt (25% of post-mitigation damage).',
    category: 'healing',
    confidence: 'explicit-assumption',
    source: 'game status text + wiki rules + explicit ordering decisions',
    usedBy: ['healing', 'status:leeching', 'status:mending', 'status:blighted', 'status:inverted', 'status:rebirth', 'engine'],
    constants: ['healOverhealAllowed', 'leechingHealPct', 'mendingHealPct', 'blightedHealDamagePct'],
    params: { overhealAllowed: false, countEffectiveHealingOnly: true, leechingPct: 0.25, mendingPct: 0.3, blightedHealToDamagePct: 0.5 },
  },
  {
    id: 'resurrection.rules',
    headline:
      'Death resets stats and clears statuses; resurrection returns the creature at the effect\'s stated Health (Rebirth 50%), consumes Rebirth, is capped at 10 resurrections per creature per battle, and fires after-resurrect triggers.',
    text:
      'On death a creature\'s stats reset to base values (unless an effect prevents it) and its statuses are cleared; Rebirth is consumed when it triggers and resurrects at 50% maximum Health. Each creature can be resurrected at most 10 times per battle. Resurrection cannot occur after the cap is reached, and after-resurrect triggers fire after the creature is restored.',
    category: 'resurrection',
    confidence: 'explicit-assumption',
    source: 'wiki combat action limits + game status text + explicit cleanup decisions',
    usedBy: ['resurrection', 'status:rebirth', 'trigger:after_resurrect', 'engine'],
    constants: ['resurrectionLimitPerBattle', 'rebirthHealthPct', 'statLossOnDeathReset'],
    params: { perBattleCap: 10, rebirthHpPct: 0.5, resetsStatsOnDeath: true, clearsStatusesOnDeath: true, consumesRebirth: true },
  },

  // -------------------------------------------------------------------------
  // Action limits, stat floors/diminishing, timeline, minions
  // -------------------------------------------------------------------------
  {
    id: 'actions.limits',
    headline:
      'Each action category (attacks, casts, statuses gained, damage taken, healing received, stat/minion gains or losses) is capped at 15 per turn per creature; resurrection is capped at 10 per battle; extra traits are capped at 10 at a time.',
    text:
      'Creatures can attack, cast, receive buffs/debuffs/minions, gain stats, lose stats, take damage and receive healing at most 15 times per turn per category. Each creature can resurrect at most 10 times per battle. Each creature can have at most 10 traits gained in battle at any given time (fusion/artifact/nether traits do not count). Turn limits reset for every creature on the field whenever any creature starts its turn (moving to the top does not reset them by itself).',
    category: 'actions',
    confidence: 'source-backed',
    source: 'wiki combat action limits',
    usedBy: ['actions', 'engine', 'trigger:after_attack', 'trigger:after_cast', 'trigger:after_resurrect'],
    constants: ['actionLimitPerTurn', 'actionCategoryLimitPerTurn', 'resurrectionLimitPerBattle', 'extraTraitLimitAtOnce', 'timelineTopResetsTurnLimits'],
    params: { perCategoryPerTurn: 15, resurrectionsPerBattle: 10, extraTraitsAtOnce: 10, resetsOnAnyTurnStart: true },
  },
  {
    id: 'stat.floors',
    headline:
      'Stats cannot fall below 20% of their start-of-battle values; gains diminish above 5x base (10x with Further Beyond) using max(base x threshold x (1 - current/(current+gain)), 1% x gain).',
    text:
      'Creature stats cannot fall below 20% of their start-of-battle values. Stat gains above 5x base (10x with Further Beyond) are reduced to max(base * threshold * (1 - current/(current + gain)), 1% * gain). Warded prevents all loss, Feared prevents all gain; stat resets on death restore base values before these rules apply.',
    category: 'stats',
    confidence: 'source-backed',
    source: 'wiki combat additional tips + stat gain formula',
    usedBy: ['stats', 'engine', 'status:warded', 'status:feared'],
    constants: ['statFloorPctOfStart', 'statGainDiminishingThreshold', 'statGainDiminishingThresholdFurtherBeyond', 'statGainDiminishingMinPct'],
    params: { floorPctOfStart: 0.2, threshold: 5, furtherBeyondThreshold: 10, minGainPct: 0.01 },
  },
  {
    id: 'stat.gain_diminishing',
    text:
      'Stat gain diminishing returns: when current + gain < threshold x base, add gain normally; otherwise add max(base x threshold x (1 - current/(current + gain)), 1% x gain). Base includes start-of-battle stat gains but excludes "have" stat effects; current includes "have" effects.',
    category: 'stats',
    confidence: 'source-backed',
    source: 'wiki stat gain formula',
    usedBy: ['stats', 'engine'],
    constants: ['statGainDiminishingThreshold', 'statGainDiminishingThresholdFurtherBeyond', 'statGainDiminishingMinPct'],
    params: { threshold: 5, furtherBeyondThreshold: 10, minGainPct: 0.01 },
  },
  {
    id: 'timeline.rules',
    headline:
      'Moving a creature to the top of the Timeline sends the current top creature to the bottom; turn limits reset when any creature starts its turn, not by the move itself; moving to the bottom is ignored by boss enemies.',
    text:
      'Effects that move a creature to the top of the Timeline send the creature currently at the top to the bottom. Moving to the top does not itself reset per-turn action limits; the immediate turn start does (all creatures reset their limits whenever any creature starts its turn). Effects that move a creature to the bottom do not work on enemies in boss battles. Timeline order is deterministic for ties; Snared pins a creature to the bottom until it breaks free.',
    category: 'timeline',
    confidence: 'source-backed',
    source: 'wiki timeline movement rules',
    usedBy: ['timeline', 'engine', 'status:snared', 'trigger:after_timeline_move'],
    constants: ['timelineTopSendsTopToBottom', 'timelineBottomImmuneBoss', 'timelineTopResetsTurnLimits'],
    params: { topSendsTopToBottom: true, bottomImmuneOnBoss: true, topResetsTurnLimits: false, turnStartResetsAllLimits: true },
  },
  {
    id: 'minion.rules',
    headline:
      'Minions use reference chance-to-leave values (5%/25%/35%, default 25%), stack up to 9 per minion type when a cap applies, and act on their described triggers without occupying a party slot.',
    text:
      'Minions are tracked per creature with stack counts and do not occupy party slots. Each minion type has a reference chance-to-leave after battle (lesser demons 5%, standard 25%, greater demons 35%; fallback 25%). Stack-based minions cap at 9 stacks (e.g. Brim Fiends) unless their text states another cap. Minion triggers resolve after the master\'s triggering event and count toward action limits where they attack, cast, heal or apply damage.',
    category: 'minions',
    confidence: 'explicit-assumption',
    source: 'reference minion metadata + explicit stack/trigger decisions',
    usedBy: ['minions', 'engine', 'ir'],
    constants: ['minionDefaultLeaveChancePct', 'minionStackCapPerType'],
    params: { defaultLeaveChancePct: 0.25, stackCapDefault: 9, occupiesPartySlot: false },
  },
  {
    id: 'minion.leave_chance',
    text:
      'Reference minion chance-to-leave metadata is used as-is: 5% for lesser demons (Brim Fiends, Chaos Satyrs, etc.), 25% for standard minions, and 35% for greater demons (Asmodeus, Beelzebub, Belphegor, etc.); unknown minions fall back to 25%.',
    category: 'minions',
    confidence: 'source-backed',
    source: 'reference minion metadata',
    usedBy: ['minions', 'engine'],
    constants: ['minionDefaultLeaveChancePct'],
    params: { lesserDemonPct: 0.05, standardPct: 0.25, greaterDemonPct: 0.35, fallbackPct: 0.25 },
  },

  // -------------------------------------------------------------------------
  // Spell Gem properties (Generous / Magnetic / Singular / Cascading)
  // -------------------------------------------------------------------------
  {
    id: 'gem.generous',
    headline:
      'Generous grants every other party creature an Ethereal copy of the Spell Gem with exactly 1 charge (even with Obelisk).',
    text:
      'Generous (data key SHARED): each other creature on the caster side receives a temporary Ethereal copy of the socketed Spell Gem. Ethereal copies always have 1 charge, even with the Obelisk trait, and count as copies of the spell for Magnetic potency. The simulator adds the copies during party derivation.',
    category: 'combat',
    confidence: 'source-backed',
    source: 'wiki.gg Formulas & Errata (Spell Gem Properties) + game key SHARED',
    usedBy: ['gem', 'ir', 'derive', 'engine'],
    constants: ['gemGenerousEtherealCharges'],
    params: { etherealCopyCharges: 1, countsForMagnetic: true },
  },
  {
    id: 'gem.magnetic',
    headline:
      'Magnetic adds +15% spell potency per copy of the same Spell Gem across the caster side, including Ethereal (Generous) copies.',
    text:
      'Magnetic multiplies the spell base potency: each Spell Gem with the same spell across the caster\'s side (including Etheral copies, counting gems rather than creatures) contributes +15% potency. Magnetic, Singular and Cascading bonuses add together first, then multiply base potency before spell-stat enchantments and other potency modifiers.',
    category: 'combat',
    confidence: 'source-backed',
    source: 'wiki.gg Formulas & Errata (Spell Gem Properties) + wiki.gg Spell Gems',
    usedBy: ['gem', 'ir', 'engine'],
    constants: ['gemMagneticPctPerCopy'],
    params: { pctPerCopy: 0.15, includesEtherealCopies: true, addsBeforeMultiplyingBase: true },
  },
  {
    id: 'gem.singular',
    headline:
      'Singular adds +50% spell potency per empty Spell Gem slot in the code (+30% printed).',
    text:
      'Singular adds +50% spell potency per empty Spell Gem slot on the creature (game code value; the in-game description prints 30%). The simulator uses the creature\'s legal Spell Gem capacity minus equipped permanent Spell Gems. Singular adds together with Magnetic and Cascading before multiplying base potency.',
    category: 'combat',
    confidence: 'source-backed',
    source: 'wiki.gg Formulas & Errata (Singular code value 50% per empty slot)',
    usedBy: ['gem', 'ir', 'engine'],
    constants: ['gemSingularPctPerEmptySlot'],
    params: { pctPerEmptySlot: 0.5, printedPct: 0.3 },
  },
  {
    id: 'gem.cascading',
    headline:
      'Cascading adds +5% spell potency per missing charge in the code (+3% printed).',
    text:
      'Cascading adds +5% spell potency per charge missing from the socketed Spell Gem\'s maximum (game code value; the in-game description prints 3%). It adds together with Magnetic and Singular before multiplying base potency.',
    category: 'combat',
    confidence: 'source-backed',
    source: 'wiki.gg Formulas & Errata (Cascading code value 5% per missing charge)',
    usedBy: ['gem', 'ir', 'engine'],
    constants: ['gemCascadingPctPerMissingCharge'],
    params: { pctPerMissingCharge: 0.05, printedPct: 0.03 },
  },

  // -------------------------------------------------------------------------
  // Specializations / named interactions
  // -------------------------------------------------------------------------
  {
    id: 'spec.serenity.spell_dodge',
    headline:
      'Serenity applies 5% per rank (max 100%) of the creature\'s base Speed-derived dodge chance to incoming single-target spells, ignoring independent dodge chances from other effects.',
    text:
      'The Serenity perk applies 5% of the creature\'s chance to dodge attacks per rank (maximum 100% at rank 20) to spells as well. It explicitly ignores independent chances to dodge granted by other effects, so only the base 5% + Speed component (capped as usual) is applied to single-target harmful spells; AoE spells are not dodged.',
    category: 'specialization',
    confidence: 'source-backed',
    source: 'game perk text + explicit single-target/AoE scope',
    usedBy: ['spec:Monk', 'perk:Serenity', 'dodge', 'engine'],
    params: { perRankPct: 0.05, maxPct: 1.0, includesIndependentChances: false, appliesToSingleTargetSpells: true, appliesToAoeSpells: false },
  },
  {
    id: 'elegant.mania_on_heal',
    headline:
      'Elegant/Round of Applause applies Mania to an enemy healed by an ally; Mania records 3% of the effective healing done and deals that amount at the end of the enemy\'s turn.',
    text:
      'When an ally heals an enemy, Round of Applause afflicts that enemy with Mania; the applied Mania records 3% of the effective Health restored by that heal (or total Health recovered at application when another source applies Mania). Mania is applied after the heal resolves, and enemies with Mania casting a healing spell trigger the follow-up Words of Encouragement cast as described by the trait.',
    category: 'specialization',
    confidence: 'explicit-assumption',
    source: 'game trait text + explicit potency snapshot decision',
    usedBy: ['trait:Round of Applause', 'status:mania', 'healing', 'engine'],
    constants: ['maniaHealedPct'],
    params: { maniaPctOfEffectiveHeal: 0.03, appliesAfterHealResolves: true },
  },

  // -------------------------------------------------------------------------
  // Parser / coverage contract
  // -------------------------------------------------------------------------
  {
    id: 'parser.coverage_tiers',
    headline:
      'Coverage tiers are exact (executed, source-backed), approx (executed with explicit assumptions), or unmodeled (utility/no-op or unsupported); utility no-ops are never exact, and every approx clause names at least one assumption id.',
    text:
      'Exact means every executed behavior of the clause is fully source-backed and implemented without modeling guesses. Approx means the clause is executed by the engine but relies on one or more named assumptions (the clause must list those assumptionIds). Unmodeled means the clause is utility/no-op text, unsupported, or not executed; utility text such as "does nothing" must be unmodeled with a reason and never counted as exact. Clause ids stay stable per source/order and clause text must preserve the original source span.',
    category: 'parser',
    confidence: 'source-backed',
    source: 'internal rebuild contract',
    usedBy: ['ir', 'parser', 'coverage', 'engine'],
    params: { utilityIsUnmodeled: true, approxRequiresAssumptionIds: true, exactRequiresExecutedAction: true },
  },
  {
    id: 'parser.unstated_chance',
    headline:
      'Effects that say "has a chance" without printing a percentage are modeled at a default 25% proc chance unless tier/rank scaling is supplied.',
    text:
      'Some effect texts (artifact trick properties, gem properties, minions and a few traits) say "has a chance" without a printed percentage. The parser assigns an explicit default 25% chance per trigger (or uses tier/rank scaling where the source data supplies one) so the effect executes approximately and lists this assumption id.',
    category: 'parser',
    confidence: 'explicit-assumption',
    source: 'unstated magnitude in game text; explicit modeling default',
    usedBy: ['parser', 'ir', 'artifact', 'gem'],
    params: { defaultChance: 0.25 },
  },
  {
    id: 'parser.unstated_magnitude',
    headline:
      'Unprinted numeric magnitudes (e.g. "more potent", "a small amount", "increased chance") are modeled with modest explicit defaults (10% or one small tier unit) and tagged approx.',
    text:
      'When effect text omits a numeric magnitude or uses a qualitative amount ("small", "moderate", "additional", "increased"), the parser emits a concrete IR primitive using a documented default (10% for unstated percentage modifiers, one spell tier or 25% for qualitative spell/heal amounts, 1 stack/turn where applicable) and marks the clause approx with this assumption id. Printed numbers are always converted exactly and do not use this assumption for their magnitude.',
    category: 'parser',
    confidence: 'explicit-assumption',
    source: 'unstated or qualitative magnitude in game text; explicit modeling default',
    usedBy: ['parser', 'ir'],
    params: { defaultPercent: 0.1, defaultFlat: 1, defaultHealPct: 0.25 },
  },
  {
    id: 'parser.default_target',
    headline:
      'When a clause does not clearly name an action target, the parser infers it from grammar and data tags, defaulting to all enemies for harmful actions and self/allies for beneficial ones.',
    text:
      'Effect text often omits an explicit target on a follow-up phrase ("... and afflicts the target with Weak", "they take 10% less damage"). The parser resolves targets from pronouns, subjects, and curated data tags (enemy/ally/target/random_enemy/adjacent_*), falling back to all enemies for harmful verbs and self/allies for beneficial verbs. Clauses relying on this inference for a non-obvious target carry this assumption id.',
    category: 'parser',
    confidence: 'explicit-assumption',
    source: 'grammar/tag inference with documented defaults',
    usedBy: ['parser', 'ir'],
    params: { harmfulDefault: 'allEnemies', beneficialDefault: 'self' },
  },
  {
    id: 'parser.default_timing',
    headline:
      'When a clause has no explicit timing/trigger phrase, the parser uses the source data trigger tags if present, otherwise passive/continuous timing.',
    text:
      'Unprefixed clauses are treated as continuous passive effects unless the source data tags name a trigger (start of battle, after attack, after cast, etc.), in which case that trigger is used. Clauses relying on tag-derived timing rather than explicit text carry this assumption id.',
    category: 'parser',
    confidence: 'explicit-assumption',
    source: 'curated data trigger tags + explicit default passive timing',
    usedBy: ['parser', 'ir'],
    params: { fallbackTrigger: 'passive' },
  },
  {
    id: 'parser.partial_text',
    headline:
      'Clauses where some wording is unparsed still execute the recognized primitives as approx, with the residual wording recorded instead of silently dropped.',
    text:
      'If a clause contains at least one recognized executable primitive but also contains words or clauses the parser cannot map precisely, the parser emits the recognized primitives, marks the clause approx with this assumption id, and records the unresolved wording in clause meta/effect unmodeledParts so nothing is silently dropped. Only clauses with no safe executable interpretation are marked unmodeled.',
    category: 'parser',
    confidence: 'explicit-assumption',
    source: 'internal parser coverage contract',
    usedBy: ['parser', 'ir'],
    params: { recordsResidual: true },
  },
  {
    id: 'parser.tag_fallback',
    headline:
      'When sentence syntax cannot be parsed directly, the parser synthesizes approximate executable IR primitives from the curated data tags (triggers, verbs, targets, status interactions, conditions).',
    text:
      'Every trait, spell and perk carries curated tags (triggers, verbs, targets, statusInteractions, conditions, qualifiers, markers). When direct text parsing fails or only partially succeeds, the parser emits concrete approximate IR primitives (status application/modification, stat changes, damage/heal, casts/attacks, rule modifiers, timeline/minion/resurrection actions) from those tags and marks the clause approx with this assumption id plus any magnitude/target/timing assumption used.',
    category: 'parser',
    confidence: 'explicit-assumption',
    source: 'curated data tags + explicit fallback mapping',
    usedBy: ['parser', 'ir'],
    params: { usesDataTags: true },
  },
  {
    id: 'parser.rank_scaling',
    headline:
      'Per-rank perk text scales linearly with purchased rank (clamped by the printed Maximum Bonus), and each rank interval uses the printed per-rank increment.',
    text:
      'Perks whose text prints "per rank" scale their printed per-rank increment by the purchased rank, capped by any printed Maximum Bonus; counts of targets/creatures are rounded up to a whole number and clamped to the maximum (e.g. "All six enemies"). When a perk has no per-rank wording its text is used as-is at every rank. Rank-scaled clauses record the effective value plus the scaling expression in the IR.',
    category: 'parser',
    confidence: 'source-backed',
    source: 'game perk text with per-rank and Maximum Bonus wording',
    usedBy: ['parser', 'ir', 'perk'],
    params: { linear: true, clampAtMaximumBonus: true },
  },
];

export const ASSUMPTIONS: readonly AssumptionEntry[] = Object.freeze(ENTRIES);

export const ASSUMPTION_BY_ID: Readonly<Record<string, AssumptionEntry>> = Object.freeze(
  ASSUMPTIONS.reduce<Record<string, AssumptionEntry>>((acc, entry) => {
    acc[entry.id] = entry;
    return acc;
  }, {}),
);

export const ASSUMPTION_IDS: readonly string[] = Object.freeze(ASSUMPTIONS.map((a) => a.id));

/** Look up an assumption entry by id; returns undefined for unknown ids. */
export function assumptionById(id: string): AssumptionEntry | undefined {
  return ASSUMPTION_BY_ID[id];
}

/** Look up an assumption entry by id; throws on unknown ids (use in strict engine/parser paths). */
export function getAssumption(id: string): AssumptionEntry {
  const entry = ASSUMPTION_BY_ID[id];
  if (!entry) throw new Error(`Unknown assumption id: ${id}`);
  return entry;
}

/** User-facing text for an assumption id, or the id itself when unknown (callers can validate separately). */
export function assumptionText(id: string): string {
  return ASSUMPTION_BY_ID[id]?.text ?? id;
}

/** Return all assumption ids referenced by the supplied ids that are not registered. */
export function missingAssumptionIds(ids: readonly string[]): string[] {
  const missing: string[] = [];
  for (const id of ids) if (!ASSUMPTION_BY_ID[id] && !missing.includes(id)) missing.push(id);
  return missing;
}

/** Entries matching a category or tag (usedBy may contain short tags or "kind:value" tags). */
export function assumptionsFor(tag: string): AssumptionEntry[] {
  const needle = tag.toLowerCase();
  return ASSUMPTIONS.filter(
    (a) => a.category.toLowerCase() === needle || a.usedBy.some((u) => u.toLowerCase() === needle || u.toLowerCase().startsWith(`${needle}:`)),
  );
}

/** Concise user-facing assumption lines generated from registry headlines (deduplicated). */
export function assumptionHeadlines(include?: (entry: AssumptionEntry) => boolean): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const entry of ASSUMPTIONS) {
    if (!entry.headline) continue;
    if (include && !include(entry)) continue;
    if (seen.has(entry.headline)) continue;
    seen.add(entry.headline);
    out.push(entry.headline);
  }
  return out;
}

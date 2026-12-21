/**
 * Registry of all 38 Siralim Ultimate status effects (18 buffs + 20 debuffs)
 * keyed by the lowercase id used by the simulator (`SimStatus` in effects.ts).
 *
 * Ids, names, kinds and rules text mirror `public/data/reference.json`
 * (`buff:agile`, `debuff:burning`, ...). Numeric parameters reference the
 * shared constants in `assumptions.ts` and explicit assumptions in
 * `assumptionRegistry.ts`.
 */

import { SIM_CONSTANTS } from './assumptions';
import type { CoverageTier } from './ir';

export const STATUS_IDS = [
  'agile',
  'arcane',
  'barrier',
  'berserk',
  'bleeding',
  'blighted',
  'blind',
  'bomb',
  'burning',
  'confused',
  'cursed',
  'defensive',
  'disarmed',
  'feared',
  'frozen',
  'immune',
  'inverted',
  'invisible',
  'leeching',
  'mania',
  'mending',
  'poisoned',
  'proficient',
  'protected',
  'rebirth',
  'repelling',
  'savage',
  'scorned',
  'shelled',
  'silenced',
  'sleeping',
  'snared',
  'splashing',
  'stone',
  'taunting',
  'vulnerable',
  'warded',
  'weak',
] as const;

export type StatusId = (typeof STATUS_IDS)[number];
export type StatusKind = 'buff' | 'debuff';

/** Default duration: fixed turns or an until-condition matching the game text. */
export type StatusDuration =
  | number
  | 'until_cast'
  | 'until_action'
  | 'until_damaged'
  | 'until_depleted'
  | 'until_detonated'
  | 'until_thaw'
  | 'until_wake'
  | 'until_break'
  | 'until_offset'
  | 'until_removed'
  | 'until_expired';

/** How re-applying the same status combines with an existing instance. */
export type StatusStackingPolicy =
  | 'max_replace' // keep higher potency + longer duration; potencies do not add (DoTs, Barrier)
  | 'refresh' // refresh duration; single magnitude
  | 'replace' // new instance replaces old
  | 'independent' // presence-only status whose per-source proc rolls are independent (Agile/Savage)
  | 'none';

/** Duration-refresh behavior when already present. */
export type StatusRefreshPolicy = 'longest' | 'reset' | 'extend' | 'replace' | 'independent' | 'none';

export type StatusParamValue = number | boolean | string | string[];
export type StatusParams = Record<string, StatusParamValue>;

export interface StatusDefinition {
  id: StatusId;
  name: string;
  kind: StatusKind;
  /** Reference data id, e.g. "buff:agile" / "debuff:burning". */
  referenceId: string;
  /** Exact rules text from public/data/reference.json. */
  text: string;
  harmful: boolean;
  beneficial: boolean;
  defaultDuration: StatusDuration;
  /** Numeric default turns for fixed-duration statuses; null for until-condition statuses. */
  defaultTurns: number | null;
  /** Raw duration text from reference.json (kept verbatim; empty when unspecified). */
  referenceDurationText: string;
  stacking: StatusStackingPolicy;
  refresh: StatusRefreshPolicy;
  /** One-line mechanics summary used by coverage/UI. */
  mechanics: string;
  /** Engine/parser parameters (potency fractions, chances, flags, tags). */
  params: StatusParams;
  tags: string[];
  /** Statuses that are overwritten by / mutually exclusive with this one. */
  conflictIds: StatusId[];
  /** Assumption ids (must exist in assumptionRegistry.ts) backing any modeled approximation. */
  assumptionIds: string[];
  /** Coverage classification of this registry entry's numeric behavior. */
  coverageTier: CoverageTier;
  /** Readiness flag for the rebuilt engine (all 38 are in the full-coverage target). */
  implemented: boolean;
}

const D3 = 3;

/** All 38 status definitions in reference order (buffs and debuffs interleaved as in data). */
const STATUS_DEFINITIONS: readonly StatusDefinition[] = [
    {
      id: 'agile',
      name: 'Agile',
      kind: 'buff',
      referenceId: 'buff:agile',
      text: 'Creatures with Agile have an additional, independent chance to dodge attacks.',
      harmful: false,
      beneficial: true,
      defaultDuration: D3,
      defaultTurns: D3,
      referenceDurationText: '3 Turns',
      stacking: 'independent',
      refresh: 'longest',
      mechanics: 'Additional independent chance to dodge attacks (assumed 20%; magnitude is not printed in game text).',
      params: { independent: true, dodgeChancePct: SIM_CONSTANTS.agileDodgeChancePct },
      tags: ['buff', 'dodge', 'defense'],
      conflictIds: [],
      assumptionIds: ['dodge.stacking', 'status.agile.dodge_chance'],
      coverageTier: 'approx',
      implemented: true,
    },
    {
      id: 'arcane',
      name: 'Arcane',
      kind: 'buff',
      referenceId: 'buff:arcane',
      text: 'When an Arcane creature casts a spell, the spell does not consume any charges. Then, this buff is removed.',
      harmful: false,
      beneficial: true,
      defaultDuration: 'until_cast',
      defaultTurns: null,
      referenceDurationText: 'Until creature casts a spell.',
      stacking: 'refresh',
      refresh: 'none',
      mechanics: 'Next spell cast consumes no charges (including additional casts), then Arcane is removed.',
      params: { preventsChargeConsumption: true, removesAfterCast: true, appliesToAdditionalCasts: true },
      tags: ['buff', 'spell', 'charges'],
      conflictIds: [],
      assumptionIds: [],
      coverageTier: 'exact',
      implemented: true,
    },
    {
      id: 'barrier',
      name: 'Barrier',
      kind: 'buff',
      referenceId: 'buff:barrier',
      text: 'Barrier absorbs a certain amount of damage. After the maximum amount of damage is dealt, the buff is removed. Barrier strength cannot exceed 200% of a creature\'s highest stat when this buff is applied.',
      harmful: false,
      beneficial: true,
      defaultDuration: 'until_depleted',
      defaultTurns: null,
      referenceDurationText: 'Until barrier is depleted.',
      stacking: 'max_replace',
      refresh: 'longest',
      mechanics: 'Absorbs damage up to potency; capped at 200% of highest stat on application; reapplication keeps the higher potency (max-replace).',
      params: {
        absorbsDamage: true,
        capHighestStatPct: SIM_CONSTANTS.barrierCapHighestStatPct,
        maxReplace: true,
        removesWhenDepleted: true,
        triggersOnAttackRequireHealthDamage: true,
      },
      tags: ['buff', 'barrier', 'defense', 'absorb'],
      conflictIds: [],
      assumptionIds: ['status.barrier.cap'],
      coverageTier: 'exact',
      implemented: true,
    },
    {
      id: 'berserk',
      name: 'Berserk',
      kind: 'buff',
      referenceId: 'buff:berserk',
      text: 'Berserk creatures deal 50% more damage.',
      harmful: false,
      beneficial: true,
      defaultDuration: D3,
      defaultTurns: D3,
      referenceDurationText: '3 Turns',
      stacking: 'refresh',
      refresh: 'longest',
      mechanics: 'Deals 50% more damage.',
      params: { damageDealtPctBonus: SIM_CONSTANTS.berserkPct },
      tags: ['buff', 'damage', 'offense'],
      conflictIds: [],
      assumptionIds: ['status.modifier_stacking'],
      coverageTier: 'exact',
      implemented: true,
    },
    {
      id: 'bleeding',
      name: 'Bleeding',
      kind: 'debuff',
      referenceId: 'debuff:bleeding',
      text: 'Creatures with Bleeding take damage equal to 30% of their Current health at the start of each turn.',
      harmful: true,
      beneficial: false,
      defaultDuration: D3,
      defaultTurns: D3,
      referenceDurationText: '3 Turns',
      stacking: 'max_replace',
      refresh: 'longest',
      mechanics: 'Takes 30% of current Health as indirect damage at the start of each turn (3 turns).',
      params: {
        currentHpPct: SIM_CONSTANTS.bleedingCurrentHpPct,
        damageKind: 'indirect',
        tickTiming: 'turn_start',
        recalculatesFromCurrentHp: true,
        resistantDamageReductionPct: 0.66,
      },
      tags: ['debuff', 'dot', 'bleeding', 'indirect'],
      conflictIds: [],
      assumptionIds: ['status.dot.potency', 'status.bleeding.tick'],
      coverageTier: 'exact',
      implemented: true,
    },
    {
      id: 'blighted',
      name: 'Blighted',
      kind: 'debuff',
      referenceId: 'debuff:blighted',
      text: 'Creatures with Blighted cannot be healed and take damage from healing effects equal to 50% of the effect.',
      harmful: true,
      beneficial: false,
      defaultDuration: D3,
      defaultTurns: D3,
      referenceDurationText: '3 Turns',
      stacking: 'refresh',
      refresh: 'longest',
      mechanics: 'Cannot be healed; healing effects instead deal 50% of the attempted heal as damage to the Blighted creature.',
      params: {
        blocksHealing: true,
        healToDamagePct: SIM_CONSTANTS.blightedHealDamagePct,
        damageKind: 'indirect',
      },
      tags: ['debuff', 'healing', 'anti-heal'],
      conflictIds: [],
      assumptionIds: ['status.blighted.heal_conversion', 'healing.rules'],
      coverageTier: 'exact',
      implemented: true,
    },
    {
      id: 'blind',
      name: 'Blind',
      kind: 'debuff',
      referenceId: 'debuff:blind',
      text: 'Blind creatures cannot choose their targets when attacking or casting single-target spells.',
      harmful: true,
      beneficial: false,
      defaultDuration: D3,
      defaultTurns: D3,
      referenceDurationText: '3 Turns',
      stacking: 'refresh',
      refresh: 'longest',
      mechanics: 'Cannot choose targets when attacking or casting single-target spells; targets are chosen uniformly at random.',
      params: {
        randomizeAttackTargets: true,
        randomizeSingleTargetSpells: true,
        affectsAoeSpells: false,
      },
      tags: ['debuff', 'control', 'blind', 'targeting'],
      conflictIds: [],
      assumptionIds: ['status.blind.targeting'],
      coverageTier: 'approx',
      implemented: true,
    },
    {
      id: 'bomb',
      name: 'Bomb',
      kind: 'debuff',
      referenceId: 'debuff:bomb',
      text: 'At the start of a creature\'s turn, its Bomb detonates, dealing damage to the creature equal to 80% of the afflictor\'s speed. Then, this debuff is removed.',
      harmful: true,
      beneficial: false,
      defaultDuration: 'until_detonated',
      defaultTurns: null,
      referenceDurationText: '',
      stacking: 'max_replace',
      refresh: 'longest',
      mechanics: 'At start of afflicted creature\'s turn, detonates for 80% of afflictor Speed as indirect damage, then is removed.',
      params: {
        afflictorSpeedPct: SIM_CONSTANTS.bombAfflictorSpeedPct,
        damageKind: 'indirect',
        removesOnDetonate: true,
        tickTiming: 'turn_start',
      },
      tags: ['debuff', 'bomb', 'indirect', 'delayed-damage'],
      conflictIds: [],
      assumptionIds: ['status.bomb.timing'],
      coverageTier: 'exact',
      implemented: true,
    },
    {
      id: 'burning',
      name: 'Burning',
      kind: 'debuff',
      referenceId: 'debuff:burning',
      text: 'Creatures with Burning take damage based on the inflictor\'s intelligence each turn.',
      harmful: true,
      beneficial: false,
      defaultDuration: D3,
      defaultTurns: D3,
      referenceDurationText: '3 Turns',
      stacking: 'max_replace',
      refresh: 'longest',
      mechanics: 'Takes damage based on inflictor Intelligence (30% potency) as indirect damage each turn.',
      params: {
        potencyStat: 'intelligence',
        potencyPct: SIM_CONSTANTS.dotPotencyPct,
        damageKind: 'indirect',
        tickTiming: 'turn_start',
        growthCapMultiplier: SIM_CONSTANTS.burningPotencyMultiplierCap,
      },
      tags: ['debuff', 'dot', 'burning', 'fire', 'indirect'],
      conflictIds: [],
      assumptionIds: ['status.dot.potency'],
      coverageTier: 'exact',
      implemented: true,
    },
    {
      id: 'confused',
      name: 'Confused',
      kind: 'debuff',
      referenceId: 'debuff:confused',
      text: 'Confused creatures have a 50% chance to attack or cast harmful spells on their allies.',
      harmful: true,
      beneficial: false,
      defaultDuration: D3,
      defaultTurns: D3,
      referenceDurationText: '3 Turns',
      stacking: 'refresh',
      refresh: 'longest',
      mechanics: '50% chance per action to redirect attacks and harmful single-target spells to a random living ally; 3 turns.',
      params: {
        chance: SIM_CONSTANTS.confusionChance,
        turns: SIM_CONSTANTS.confusionTurns,
        redirectAttacks: true,
        redirectHarmfulSingleTargetSpells: true,
        redirectAoeSpells: false,
        rollsPerAction: 1,
        noAllyFallback: 'normal_action',
      },
      tags: ['debuff', 'control', 'confusion', 'redirect'],
      conflictIds: [],
      assumptionIds: [
        'confusion.chance_duration',
        'confusion.targeting',
        'confusion.aoe',
        'confusion.multihit',
      ],
      coverageTier: 'approx',
      implemented: true,
    },
    {
      id: 'cursed',
      name: 'Cursed',
      kind: 'debuff',
      referenceId: 'debuff:cursed',
      text: 'When creatures with Cursed deal damage with attacks or spells, they take damage equal to 100% of their target\'s attack.',
      harmful: true,
      beneficial: false,
      defaultDuration: D3,
      defaultTurns: D3,
      referenceDurationText: '3 Turns',
      stacking: 'refresh',
      refresh: 'longest',
      mechanics: 'After dealing damage with an attack or spell, takes indirect damage equal to 100% of the target\'s Attack.',
      params: {
        targetAttackPct: SIM_CONSTANTS.cursedTargetAttackPct,
        damageKind: 'indirect',
        triggersOn: 'attack_or_spell_damage',
        oncePerAction: true,
      },
      tags: ['debuff', 'cursed', 'indirect', 'punish'],
      conflictIds: [],
      assumptionIds: ['status.cursed.trigger'],
      coverageTier: 'exact',
      implemented: true,
    },
    {
      id: 'defensive',
      name: 'Defensive',
      kind: 'buff',
      referenceId: 'buff:defensive',
      text: 'Creatures with Defensive automatically defend at the end of their turn.',
      harmful: false,
      beneficial: true,
      defaultDuration: D3,
      defaultTurns: D3,
      referenceDurationText: '3 Turns',
      stacking: 'refresh',
      refresh: 'longest',
      mechanics: 'Automatically Defends at the end of the owner\'s turn.',
      params: { autoAction: 'defend', timing: 'turn_end', countsAsAction: true },
      tags: ['buff', 'defend', 'stance', 'auto-action'],
      conflictIds: [],
      assumptionIds: ['status.auto_actions'],
      coverageTier: 'exact',
      implemented: true,
    },
    {
      id: 'disarmed',
      name: 'Disarmed',
      kind: 'debuff',
      referenceId: 'debuff:disarmed',
      text: 'Disarmed creatures lose the benefits from their equipped Artifact, other than health.',
      harmful: true,
      beneficial: false,
      defaultDuration: D3,
      defaultTurns: D3,
      referenceDurationText: '3 Turns',
      stacking: 'refresh',
      refresh: 'longest',
      mechanics: 'Loses Artifact stat bonuses except Health; Artifact tricks and traits are preserved (explicit conflict assumption).',
      params: {
        loseArtifactStatBonuses: true,
        preserveHealthBonus: true,
        preserveTricks: true,
        preserveTraits: true,
      },
      tags: ['debuff', 'artifact', 'gear', 'disarmed'],
      conflictIds: [],
      assumptionIds: ['status.disarmed.scope'],
      coverageTier: 'approx',
      implemented: true,
    },
    {
      id: 'feared',
      name: 'Feared',
      kind: 'debuff',
      referenceId: 'debuff:feared',
      text: 'Feared creatures cannot gain stats.',
      harmful: true,
      beneficial: false,
      defaultDuration: D3,
      defaultTurns: D3,
      referenceDurationText: '3 Turns',
      stacking: 'refresh',
      refresh: 'longest',
      mechanics: 'Cannot gain stats while active.',
      params: { blocksStatGain: true, blocksStartOfBattleGainsWhenActive: true },
      tags: ['debuff', 'stats', 'fear', 'control'],
      conflictIds: [],
      assumptionIds: ['status.feared.stat_gain'],
      coverageTier: 'exact',
      implemented: true,
    },
    {
      id: 'frozen',
      name: 'Frozen',
      kind: 'debuff',
      referenceId: 'debuff:frozen',
      text: 'Frozen creatures are unable to act until they thaw, and have a 25% chance to thaw at the start of their turn. This chance doubles after each of their turns.',
      harmful: true,
      beneficial: false,
      defaultDuration: 'until_thaw',
      defaultTurns: null,
      referenceDurationText: '',
      stacking: 'refresh',
      refresh: 'longest',
      mechanics: 'Cannot act; 25% thaw chance at start of turn doubling after each turn (50% start if Frozen-resistant).',
      params: {
        blocksActions: true,
        thawChance: SIM_CONSTANTS.frozenThawChancePct,
        resistantThawChance: SIM_CONSTANTS.frozenResistantThawChancePct,
        doublesEachTurn: SIM_CONSTANTS.frozenThawDoublesEachTurn,
      },
      tags: ['debuff', 'control', 'frozen', 'skip-turn'],
      conflictIds: [],
      assumptionIds: ['status.frozen.thaw'],
      coverageTier: 'exact',
      implemented: true,
    },
    {
      id: 'immune',
      name: 'Immune',
      kind: 'buff',
      referenceId: 'buff:immune',
      text: 'Creatures with Immune can\'t be afflicted with debuffs.',
      harmful: false,
      beneficial: true,
      defaultDuration: 1,
      defaultTurns: 1,
      referenceDurationText: '1 Turn',
      stacking: 'refresh',
      refresh: 'longest',
      mechanics: 'Cannot be afflicted with debuffs (existing debuffs are not removed).',
      params: { debuffImmune: true, removesExistingDebuffs: false },
      tags: ['buff', 'immune', 'debuff-immunity'],
      conflictIds: [],
      assumptionIds: [],
      coverageTier: 'exact',
      implemented: true,
    },
    {
      id: 'inverted',
      name: 'Inverted',
      kind: 'debuff',
      referenceId: 'debuff:inverted',
      text: 'Inverted creatures heal enemies instead of damaging them with attacks and spells, and damage allies instead of healing them. This debuff is removed after enough damage or healing has been done to offset its potency.',
      harmful: true,
      beneficial: false,
      defaultDuration: 'until_offset',
      defaultTurns: null,
      referenceDurationText: '',
      stacking: 'refresh',
      refresh: 'longest',
      mechanics: 'Heals enemies instead of damaging them with attacks/spells; damages allies instead of healing; removed when cumulative offset reaches potency.',
      params: {
        swapsDamageAndHealing: true,
        offsetPotency: true,
        removedWhenOffset: true,
        excludedFromRandomDebuffs: true,
      },
      tags: ['debuff', 'inverted', 'healing', 'control'],
      conflictIds: [],
      assumptionIds: ['status.inverted.potency'],
      coverageTier: 'approx',
      implemented: true,
    },
    {
      id: 'invisible',
      name: 'Invisible',
      kind: 'buff',
      referenceId: 'buff:invisible',
      text: 'Invisible creatures cannot be manually targeted by enemy attacks or spells. This buff is removed after the creature takes an action.',
      harmful: false,
      beneficial: true,
      defaultDuration: 'until_action',
      defaultTurns: null,
      referenceDurationText: 'Until creature takes an action.',
      stacking: 'refresh',
      refresh: 'none',
      mechanics: 'Cannot be manually targeted by enemy attacks or spells; removed after taking an action (AoE/random may still hit).',
      params: {
        blocksManualTargeting: true,
        blocksRandomOrAoe: false,
        removesAfterAction: true,
      },
      tags: ['buff', 'invisible', 'targeting', 'defense'],
      conflictIds: [],
      assumptionIds: ['status.invisible.targeting'],
      coverageTier: 'exact',
      implemented: true,
    },
    {
      id: 'leeching',
      name: 'Leeching',
      kind: 'buff',
      referenceId: 'buff:leeching',
      text: 'Creatures with Leeching recover health equal to 25% of the damage they deal.',
      harmful: false,
      beneficial: true,
      defaultDuration: D3,
      defaultTurns: D3,
      referenceDurationText: '3 Turns',
      stacking: 'refresh',
      refresh: 'longest',
      mechanics: 'Recovers Health equal to 25% of damage dealt (post-mitigation).',
      params: {
        healPctOfDamageDealt: SIM_CONSTANTS.leechingHealPct,
        allDamageTypes: true,
        excludesSelfDamage: true,
      },
      tags: ['buff', 'leeching', 'healing', 'sustain'],
      conflictIds: [],
      assumptionIds: ['status.leeching.scope', 'healing.rules'],
      coverageTier: 'exact',
      implemented: true,
    },
    {
      id: 'mania',
      name: 'Mania',
      kind: 'debuff',
      referenceId: 'debuff:mania',
      text: 'Creatures with Mania take damage at the end of their turn equal to 3% of the health all creatures had recovered when this debuff was applied.',
      harmful: true,
      beneficial: false,
      defaultDuration: 1,
      defaultTurns: 1,
      referenceDurationText: '',
      stacking: 'refresh',
      refresh: 'longest',
      mechanics: 'At end of turn takes damage equal to 3% of Health all creatures recovered when Mania was applied; defaults to 1 turn (conflict assumption).',
      params: {
        healedPct: SIM_CONSTANTS.maniaHealedPct,
        defaultTurns: SIM_CONSTANTS.maniaTurns,
        damageKind: 'indirect',
        tickTiming: 'turn_end',
        excludedFromRandomDebuffs: true,
        recordsHealingAtApplication: true,
      },
      tags: ['debuff', 'mania', 'delayed-damage', 'healing'],
      conflictIds: [],
      assumptionIds: ['status.mania.potency', 'status.mania.duration'],
      coverageTier: 'approx',
      implemented: true,
    },
    {
      id: 'mending',
      name: 'Mending',
      kind: 'buff',
      referenceId: 'buff:mending',
      text: 'Creatures with Mending recover 30% health at the start of their turn.',
      harmful: false,
      beneficial: true,
      defaultDuration: D3,
      defaultTurns: D3,
      referenceDurationText: '3 Turns',
      stacking: 'refresh',
      refresh: 'longest',
      mechanics: 'Recovers 30% Health at start of turn (reference/game text 30%; wiki lists 25% — conflict assumption).',
      params: {
        healPct: SIM_CONSTANTS.mendingHealPct,
        wikiHealPct: SIM_CONSTANTS.mendingWikiHealPct,
        tickTiming: 'turn_start',
      },
      tags: ['buff', 'mending', 'healing', 'hot'],
      conflictIds: [],
      assumptionIds: ['status.mending.pct', 'healing.rules'],
      coverageTier: 'approx',
      implemented: true,
    },
    {
      id: 'poisoned',
      name: 'Poisoned',
      kind: 'debuff',
      referenceId: 'debuff:poisoned',
      text: 'Creatures with Poisoned take damage based on the inflictor\'s attack each turn.',
      harmful: true,
      beneficial: false,
      defaultDuration: D3,
      defaultTurns: D3,
      referenceDurationText: '3 Turns',
      stacking: 'max_replace',
      refresh: 'longest',
      mechanics: 'Takes damage based on inflictor Attack (30% potency) as indirect damage each turn.',
      params: {
        potencyStat: 'attack',
        potencyPct: SIM_CONSTANTS.dotPotencyPct,
        damageKind: 'indirect',
        tickTiming: 'turn_start',
        growthCapMultiplier: SIM_CONSTANTS.burningPotencyMultiplierCap,
      },
      tags: ['debuff', 'dot', 'poison', 'indirect'],
      conflictIds: [],
      assumptionIds: ['status.dot.potency'],
      coverageTier: 'exact',
      implemented: true,
    },
    {
      id: 'proficient',
      name: 'Proficient',
      kind: 'buff',
      referenceId: 'buff:proficient',
      text: 'Proficient creatures gain 30% more benefits from their Artifact\'s Stat Slots.',
      harmful: false,
      beneficial: true,
      defaultDuration: D3,
      defaultTurns: D3,
      referenceDurationText: '3 Turns',
      stacking: 'refresh',
      refresh: 'longest',
      mechanics: 'Gains +30% benefit from Artifact Stat Slots only (additive; scope assumption).',
      params: {
        statSlotBonusPct: SIM_CONSTANTS.proficientStatSlotBonusPct,
        additive: true,
        affectsTricksOrTraits: false,
      },
      tags: ['buff', 'artifact', 'stats', 'proficient'],
      conflictIds: [],
      assumptionIds: ['status.proficient.scope'],
      coverageTier: 'approx',
      implemented: true,
    },
    {
      id: 'protected',
      name: 'Protected',
      kind: 'buff',
      referenceId: 'buff:protected',
      text: 'Creatures with Protected take 50% less damage.',
      harmful: false,
      beneficial: true,
      defaultDuration: D3,
      defaultTurns: D3,
      referenceDurationText: '3 Turns',
      stacking: 'refresh',
      refresh: 'longest',
      mechanics: 'Takes 50% less damage.',
      params: { damageTakenPctReduction: SIM_CONSTANTS.protectedDamageReductionPct },
      tags: ['buff', 'protected', 'defense', 'damage-reduction'],
      conflictIds: [],
      assumptionIds: ['status.modifier_stacking'],
      coverageTier: 'exact',
      implemented: true,
    },
    {
      id: 'rebirth',
      name: 'Rebirth',
      kind: 'buff',
      referenceId: 'buff:rebirth',
      text: 'Creatures with Rebirth are resurrected with 50% health when they die.',
      harmful: false,
      beneficial: true,
      defaultDuration: D3,
      defaultTurns: D3,
      referenceDurationText: '3 Turns',
      stacking: 'refresh',
      refresh: 'longest',
      mechanics: 'On death, resurrects with 50% Health and consumes Rebirth (counts toward 10 resurrections per battle).',
      params: {
        resurrectHpPct: SIM_CONSTANTS.rebirthHealthPct,
        consumesOnTrigger: true,
        countsTowardResurrectionLimit: true,
      },
      tags: ['buff', 'rebirth', 'resurrection', 'death'],
      conflictIds: [],
      assumptionIds: ['resurrection.rules'],
      coverageTier: 'exact',
      implemented: true,
    },
    {
      id: 'repelling',
      name: 'Repelling',
      kind: 'buff',
      referenceId: 'buff:repelling',
      text: 'Repelling creatures have a 50% chance to ignore damage from spells.',
      harmful: false,
      beneficial: true,
      defaultDuration: D3,
      defaultTurns: D3,
      referenceDurationText: '3 Turns',
      stacking: 'refresh',
      refresh: 'longest',
      mechanics: '50% chance to ignore damage from spells.',
      params: { spellIgnoreChance: SIM_CONSTANTS.repellingSpellIgnorePct },
      tags: ['buff', 'repelling', 'spell', 'defense'],
      conflictIds: [],
      assumptionIds: [],
      coverageTier: 'exact',
      implemented: true,
    },
    {
      id: 'savage',
      name: 'Savage',
      kind: 'buff',
      referenceId: 'buff:savage',
      text: 'Savage creatures have an additional, independent chance to deal critical damage with attacks.',
      harmful: false,
      beneficial: true,
      defaultDuration: D3,
      defaultTurns: D3,
      referenceDurationText: '3 Turns',
      stacking: 'independent',
      refresh: 'longest',
      mechanics: 'Additional independent chance to deal critical damage with attacks (assumed 20%; magnitude is not printed in game text).',
      params: { independent: true, critChancePct: SIM_CONSTANTS.savageCritChancePct },
      tags: ['buff', 'crit', 'offense'],
      conflictIds: [],
      assumptionIds: ['crit.damage_stacking', 'status.savage.crit_chance'],
      coverageTier: 'approx',
      implemented: true,
    },
    {
      id: 'scorned',
      name: 'Scorned',
      kind: 'debuff',
      referenceId: 'debuff:scorned',
      text: 'Creatures with Scorned cannot attack. Overwrites Silenced.',
      harmful: true,
      beneficial: false,
      defaultDuration: 1,
      defaultTurns: 1,
      referenceDurationText: '1 Turn',
      stacking: 'refresh',
      refresh: 'replace',
      mechanics: 'Cannot attack (manual or triggered); overwrites Silenced; 1 turn.',
      params: { blocksAttack: true, overwrites: 'silenced', resistantPenaltyPct: 0.5 },
      tags: ['debuff', 'control', 'scorned', 'silence-like'],
      conflictIds: ['silenced'],
      assumptionIds: ['status.scorned_silenced.overwrite'],
      coverageTier: 'exact',
      implemented: true,
    },
    {
      id: 'shelled',
      name: 'Shelled',
      kind: 'buff',
      referenceId: 'buff:shelled',
      text: 'Shelled negates the next incoming attack or spell.',
      harmful: false,
      beneficial: true,
      defaultDuration: 'until_removed',
      defaultTurns: null,
      referenceDurationText: '',
      stacking: 'refresh',
      refresh: 'none',
      mechanics: 'Negates the next incoming attack or spell, then is removed.',
      params: {
        negatesNext: 'attack_or_spell',
        removesOnNegate: true,
        negatesAllHitsOfAction: true,
        onAttackTriggersFire: false,
      },
      tags: ['buff', 'shelled', 'negate', 'defense'],
      conflictIds: [],
      assumptionIds: ['status.shelled.scope'],
      coverageTier: 'exact',
      implemented: true,
    },
    {
      id: 'silenced',
      name: 'Silenced',
      kind: 'debuff',
      referenceId: 'debuff:silenced',
      text: 'Creatures with Silenced cannot cast spells. Overwrites Scorned.',
      harmful: true,
      beneficial: false,
      defaultDuration: 1,
      defaultTurns: 1,
      referenceDurationText: '1 Turn',
      stacking: 'refresh',
      refresh: 'replace',
      mechanics: 'Cannot cast spells (manual or triggered); overwrites Scorned; 1 turn.',
      params: { blocksCast: true, overwrites: 'scorned', resistantPenaltyPct: 0.5 },
      tags: ['debuff', 'control', 'silenced', 'silence'],
      conflictIds: ['scorned'],
      assumptionIds: ['status.scorned_silenced.overwrite'],
      coverageTier: 'exact',
      implemented: true,
    },
    {
      id: 'sleeping',
      name: 'Sleeping',
      kind: 'debuff',
      referenceId: 'debuff:sleeping',
      text: 'Creatures with Sleeping cannot act until they either take damage or this debuff wears off.',
      harmful: true,
      beneficial: false,
      defaultDuration: D3,
      defaultTurns: D3,
      referenceDurationText: '3 Turns',
      stacking: 'refresh',
      refresh: 'longest',
      mechanics: 'Cannot act until damaged (any damage assumed) or expires; resistant creatures wake at start of turn.',
      params: { blocksActions: true, wakesOnDamage: true, resistantWakesAtTurnStart: true },
      tags: ['debuff', 'control', 'sleeping', 'skip-turn'],
      conflictIds: [],
      assumptionIds: ['status.sleeping.wake'],
      coverageTier: 'exact',
      implemented: true,
    },
    {
      id: 'snared',
      name: 'Snared',
      kind: 'debuff',
      referenceId: 'debuff:snared',
      text: 'Creatures with Snared are stuck at the bottom of the Timeline until they break free. They have a 10% chance to break free at the start of each creature\'s turn.',
      harmful: true,
      beneficial: false,
      defaultDuration: D3,
      defaultTurns: D3,
      referenceDurationText: '3 Turns',
      stacking: 'refresh',
      refresh: 'longest',
      mechanics: 'Stuck at bottom of Timeline; 10% break chance at start of each creature\'s turn (30% if Snared-resistant); 3 turns.',
      params: {
        stuckBottomTimeline: true,
        breakChance: SIM_CONSTANTS.snaredBreakChancePct,
        resistantBreakChance: SIM_CONSTANTS.snaredResistantBreakChancePct,
        bossBottomImmune: SIM_CONSTANTS.timelineBottomImmuneBoss,
      },
      tags: ['debuff', 'control', 'snared', 'timeline'],
      conflictIds: [],
      assumptionIds: ['status.snared.break', 'timeline.rules'],
      coverageTier: 'exact',
      implemented: true,
    },
    {
      id: 'splashing',
      name: 'Splashing',
      kind: 'buff',
      referenceId: 'buff:splashing',
      text: 'Creatures with Splashing deal 50% of their damage to enemies adjacent to the target they attack.',
      harmful: false,
      beneficial: true,
      defaultDuration: D3,
      defaultTurns: D3,
      referenceDurationText: '3 Turns',
      stacking: 'refresh',
      refresh: 'longest',
      mechanics: 'Deals 50% of attack damage to enemies adjacent to the target (reference 50%; wiki lists 100% — conflict assumption).',
      params: {
        splashPct: SIM_CONSTANTS.splashingPct,
        wikiSplashPct: SIM_CONSTANTS.splashingWikiPct,
        adjacentEnemies: true,
      },
      tags: ['buff', 'splashing', 'aoe', 'adjacent', 'offense'],
      conflictIds: [],
      assumptionIds: ['status.splashing.pct'],
      coverageTier: 'approx',
      implemented: true,
    },
    {
      id: 'stone',
      name: 'Stone',
      kind: 'debuff',
      referenceId: 'debuff:stone',
      text: 'Creatures with Stone cannot dodge or deal critical damage.',
      harmful: true,
      beneficial: false,
      defaultDuration: 1,
      defaultTurns: 1,
      referenceDurationText: '1 Turn',
      stacking: 'refresh',
      refresh: 'longest',
      mechanics: 'Cannot dodge or deal critical damage; 1 turn (resistant: 50% lower dodge/crit chance).',
      params: {
        blocksDodge: true,
        blocksCrit: true,
        resistantPenaltyPct: 0.5,
      },
      tags: ['debuff', 'stone', 'dodge', 'crit', 'control'],
      conflictIds: [],
      assumptionIds: ['status.stone.dodge_crit'],
      coverageTier: 'exact',
      implemented: true,
    },
    {
      id: 'taunting',
      name: 'Taunting',
      kind: 'buff',
      referenceId: 'buff:taunting',
      text: 'Creatures with Taunting automatically provoke at the end of their turn.',
      harmful: false,
      beneficial: true,
      defaultDuration: D3,
      defaultTurns: D3,
      referenceDurationText: '3 Turns',
      stacking: 'refresh',
      refresh: 'longest',
      mechanics: 'Automatically Provokes at the end of the owner\'s turn.',
      params: { autoAction: 'provoke', timing: 'turn_end', countsAsAction: true },
      tags: ['buff', 'provoke', 'stance', 'auto-action'],
      conflictIds: [],
      assumptionIds: ['status.auto_actions'],
      coverageTier: 'exact',
      implemented: true,
    },
    {
      id: 'vulnerable',
      name: 'Vulnerable',
      kind: 'debuff',
      referenceId: 'debuff:vulnerable',
      text: 'Vulnerable creatures take 50% more damage.',
      harmful: true,
      beneficial: false,
      defaultDuration: D3,
      defaultTurns: D3,
      referenceDurationText: '3 Turns',
      stacking: 'refresh',
      refresh: 'longest',
      mechanics: 'Takes 50% more damage.',
      params: { damageTakenPctBonus: SIM_CONSTANTS.vulnerablePct },
      tags: ['debuff', 'vulnerable', 'damage-taken'],
      conflictIds: [],
      assumptionIds: ['status.modifier_stacking'],
      coverageTier: 'exact',
      implemented: true,
    },
    {
      id: 'warded',
      name: 'Warded',
      kind: 'buff',
      referenceId: 'buff:warded',
      text: 'Creatures with Warded cannot lose stats.',
      harmful: false,
      beneficial: true,
      defaultDuration: D3,
      defaultTurns: D3,
      referenceDurationText: '3 Turns',
      stacking: 'refresh',
      refresh: 'longest',
      mechanics: 'Cannot lose stats while active.',
      params: { blocksStatLoss: true, blocksStatSteal: true },
      tags: ['buff', 'warded', 'stats', 'protection'],
      conflictIds: [],
      assumptionIds: ['status.warded.stat_loss'],
      coverageTier: 'exact',
      implemented: true,
    },
    {
      id: 'weak',
      name: 'Weak',
      kind: 'debuff',
      referenceId: 'debuff:weak',
      text: 'Weak creatures deal 50% less damage.',
      harmful: true,
      beneficial: false,
      defaultDuration: D3,
      defaultTurns: D3,
      referenceDurationText: '3 Turns',
      stacking: 'refresh',
      refresh: 'longest',
      mechanics: 'Deals 50% less damage.',
      params: { damageDealtPctPenalty: SIM_CONSTANTS.weakPct },
      tags: ['debuff', 'weak', 'damage-dealt'],
      conflictIds: [],
      assumptionIds: ['status.modifier_stacking'],
      coverageTier: 'exact',
      implemented: true,
    },
];

export const STATUS_REGISTRY: Readonly<Record<StatusId, StatusDefinition>> = Object.freeze(
  STATUS_DEFINITIONS.reduce<Record<StatusId, StatusDefinition>>((acc, def) => {
    acc[def.id] = def;
    return acc;
  }, {} as Record<StatusId, StatusDefinition>),
);

export const STATUS_LIST: readonly StatusDefinition[] = Object.freeze(
  STATUS_IDS.map((id) => STATUS_REGISTRY[id]),
);

export const STATUS_NAMES: Readonly<Record<StatusId, string>> = Object.freeze(
  STATUS_IDS.reduce<Record<StatusId, string>>((acc, id) => {
    acc[id] = STATUS_REGISTRY[id].name;
    return acc;
  }, {} as Record<StatusId, string>),
);

export const STATUS_REFERENCE_IDS: Readonly<Record<StatusId, string>> = Object.freeze(
  STATUS_IDS.reduce<Record<StatusId, string>>((acc, id) => {
    acc[id] = STATUS_REGISTRY[id].referenceId;
    return acc;
  }, {} as Record<StatusId, string>),
);

export const BUFF_STATUS_IDS: readonly StatusId[] = Object.freeze(
  STATUS_IDS.filter((id) => STATUS_REGISTRY[id].kind === 'buff'),
);

export const DEBUFF_STATUS_IDS: readonly StatusId[] = Object.freeze(
  STATUS_IDS.filter((id) => STATUS_REGISTRY[id].kind === 'debuff'),
);

const EXTRA_STATUS_ALIASES: Record<string, StatusId> = {
  bleed: 'bleeding',
  burns: 'burning',
  burn: 'burning',
  poison: 'poisoned',
  blinded: 'blind',
  freeze: 'frozen',
  fear: 'feared',
  silence: 'silenced',
  scorn: 'scorned',
  sleep: 'sleeping',
  snare: 'snared',
  ward: 'warded',
  confuse: 'confused',
  disarm: 'disarmed',
  protect: 'protected',
  reflect: 'repelling',
  immune: 'immune',
  invisible: 'invisible',
  shell: 'shelled',
  splash: 'splashing',
  taunt: 'taunting',
  vulnerable: 'vulnerable',
  weak: 'weak',
};

function statusSlug(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:/, '')
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/** Normalized alias lookup covering ids, display names, reference ids ("buff:agile") and common synonyms. */
export const STATUS_ALIASES: Readonly<Record<string, StatusId>> = (() => {
  const map: Record<string, StatusId> = {};
  const register = (alias: string, id: StatusId) => {
    const raw = alias.trim().toLowerCase();
    if (raw && !(raw in map)) map[raw] = id;
    const slug = statusSlug(alias);
    if (slug && !(slug in map)) map[slug] = id;
  };
  for (const def of STATUS_LIST) {
    register(def.id, def.id);
    register(def.name, def.id);
    register(def.referenceId, def.id);
  }
  for (const [alias, id] of Object.entries(EXTRA_STATUS_ALIASES)) register(alias, id);
  return Object.freeze(map);
})();

/** Resolve a status id, reference id, display name or synonym to a canonical StatusId. */
export function normalizeStatusId(input: string | null | undefined): StatusId | null {
  if (!input) return null;
  const raw = input.trim().toLowerCase();
  if (raw in STATUS_ALIASES) return STATUS_ALIASES[raw] ?? null;
  const slug = statusSlug(input);
  return slug ? STATUS_ALIASES[slug] ?? null : null;
}

/** Look up a status definition by id/name/reference id; returns null when unknown. */
export function getStatusDefinition(id: string | null | undefined): StatusDefinition | null {
  const canonical = normalizeStatusId(id);
  return canonical ? STATUS_REGISTRY[canonical] : null;
}

export function isBuff(status: string | null | undefined): boolean {
  const def = getStatusDefinition(status);
  return !!def && def.kind === 'buff';
}

export function isDebuff(status: string | null | undefined): boolean {
  const def = getStatusDefinition(status);
  return !!def && def.kind === 'debuff';
}

export function isHarmfulStatus(status: string | null | undefined): boolean {
  const def = getStatusDefinition(status);
  return !!def && def.harmful;
}

export function isBeneficialStatus(status: string | null | undefined): boolean {
  const def = getStatusDefinition(status);
  return !!def && def.beneficial;
}

/** Read a numeric status parameter safely (used by parser/engine helpers). */
export function getStatusNumberParam(id: string, key: string, fallback: number): number {
  const def = getStatusDefinition(id);
  const value = def?.params[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

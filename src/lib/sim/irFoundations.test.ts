// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ASSUMPTIONS,
  ASSUMPTION_BY_ID,
  ASSUMPTION_IDS,
  assumptionById,
  assumptionHeadlines,
  assumptionText,
  assumptionsFor,
  getAssumption,
  missingAssumptionIds,
} from './assumptionRegistry';
import { ASSUMPTION_LINES, SIM_CONSTANTS } from './assumptions';
import type { SimStatus } from './effects';
import {
  ACTION_TYPES,
  COVERAGE_TIERS,
  EFFECT_DURATION_KEYWORDS,
  EFFECT_SOURCE_KINDS,
  TARGET_KINDS,
  collectEffectAssumptionIds,
  collectEffectTags,
  effectiveClauseTier,
  hasExecutableAction,
  isClauseModeled,
  isCoverageTier,
  isUtilityNoopClause,
  makeUtilityClause,
  stableClauseId,
  summarizeEffectIR,
  type ClauseCoverage,
  type CoverageTier,
  type EffectAction,
  type EffectClause,
  type EffectCondition,
  type EffectCoverage,
  type EffectIR,
  type TargetSelector,
} from './ir';
import {
  BUFF_STATUS_IDS,
  DEBUFF_STATUS_IDS,
  STATUS_ALIASES,
  STATUS_IDS,
  STATUS_LIST,
  STATUS_NAMES,
  STATUS_REFERENCE_IDS,
  STATUS_REGISTRY,
  getStatusDefinition,
  getStatusNumberParam,
  isBeneficialStatus,
  isBuff,
  isDebuff,
  isHarmfulStatus,
  normalizeStatusId,
  type StatusId,
} from './statusRegistry';
import {
  TRIGGER_ALIASES,
  TRIGGER_IDS,
  TRIGGER_LIST,
  TRIGGER_REGISTRY,
  getTriggerDefinition,
  isTriggerId,
  normalizeTriggerId,
  triggerIdsByTag,
  type TriggerId,
} from './triggerRegistry';
import type { CoverageEntry, CoverageSummary, CoverageTierCounts } from './types';

interface ReferenceStatus {
  id: string;
  name: string;
  kind: 'buff' | 'debuff';
  text: string;
  meta: { kind: string; defaultDuration?: string };
}

function readReferenceStatuses(): ReferenceStatus[] {
  const url = new URL('../../../public/data/reference.json', import.meta.url);
  const parsed = JSON.parse(fs.readFileSync(url, 'utf8')) as { statuses: ReferenceStatus[] };
  return parsed.statuses;
}

// Compile-time compatibility check: status registry ids must exactly match effects.ts SimStatus.
const statusIdToSimStatus = (id: StatusId): SimStatus => id;
const simStatusToStatusId = (status: SimStatus): StatusId => status;
void statusIdToSimStatus;
void simStatusToStatusId;

describe('status registry', () => {
  const reference = readReferenceStatuses();

  it('registers all 38 reference statuses with matching ids, names, kinds, text and durations', () => {
    expect(STATUS_IDS).toHaveLength(38);
    expect(reference).toHaveLength(38);
    expect(new Set(STATUS_IDS).size).toBe(38);
    expect(STATUS_LIST).toHaveLength(38);
    expect(Object.keys(STATUS_REGISTRY).sort()).toEqual([...STATUS_IDS].sort());

    const names = new Map<string, number>();
    for (const ref of reference) {
      const [refKind, refId] = ref.id.split(':') as ['buff' | 'debuff', string];
      expect(refKind).toBe(ref.kind);
      const def = STATUS_REGISTRY[refId as StatusId];
      expect(def, `missing status ${ref.id}`).toBeTruthy();
      expect(def.id).toBe(refId);
      expect(def.referenceId).toBe(ref.id);
      expect(def.name).toBe(ref.name);
      expect(def.kind).toBe(ref.kind);
      expect(def.text).toBe(ref.text);
      expect(def.referenceDurationText).toBe(ref.meta.defaultDuration ?? '');
      expect(STATUS_NAMES[def.id]).toBe(ref.name);
      expect(STATUS_REFERENCE_IDS[def.id]).toBe(ref.id);
      names.set(ref.name, (names.get(ref.name) ?? 0) + 1);

      const turns = /^(\d+) Turn/.exec(ref.meta.defaultDuration ?? '');
      if (turns) expect(def.defaultDuration).toBe(Number(turns[1]));
      if (ref.meta.defaultDuration === '') {
        expect(typeof def.defaultDuration === 'string' || (def.id === 'mania' && def.defaultDuration === 1)).toBe(true);
      }
      // Default turns must agree with fixed defaultDuration and be null for until-condition durations.
      if (typeof def.defaultDuration === 'number') expect(def.defaultTurns).toBe(def.defaultDuration);
      else expect(def.defaultTurns).toBeNull();

      // Coverage tier is one of the three canonical tiers; implemented flag is part of the contract.
      expect(COVERAGE_TIERS).toContain(def.coverageTier);
      expect(def.implemented).toBe(true);
      expect(def.harmful).toBe(def.kind === 'debuff');
      expect(def.beneficial).toBe(def.kind === 'buff');
      expect(def.mechanics.length).toBeGreaterThan(0);
      expect(def.tags.length).toBeGreaterThan(0);
    }
    expect(names.size).toBe(38);
    expect([...names.values()].every((n) => n === 1)).toBe(true);
  });

  it('has 18 buffs and 20 debuffs matching reference.json', () => {
    const refBuffs = reference.filter((s) => s.kind === 'buff');
    const refDebuffs = reference.filter((s) => s.kind === 'debuff');
    expect(refBuffs).toHaveLength(18);
    expect(refDebuffs).toHaveLength(20);
    expect(BUFF_STATUS_IDS).toHaveLength(18);
    expect(DEBUFF_STATUS_IDS).toHaveLength(20);
    expect([...BUFF_STATUS_IDS, ...DEBUFF_STATUS_IDS].sort()).toEqual([...STATUS_IDS].sort());
    for (const id of BUFF_STATUS_IDS) expect(isBuff(id)).toBe(true);
    for (const id of DEBUFF_STATUS_IDS) expect(isDebuff(id)).toBe(true);
    expect(BUFF_STATUS_IDS.every((id) => isBeneficialStatus(id) && !isHarmfulStatus(id))).toBe(true);
    expect(DEBUFF_STATUS_IDS.every((id) => isHarmfulStatus(id) && !isBeneficialStatus(id))).toBe(true);
  });

  it('encodes source-backed status rules and explicit assumptions/conflicts', () => {
    // Until-condition durations for non-turn statuses.
    expect(STATUS_REGISTRY.arcane.defaultDuration).toBe('until_cast');
    expect(STATUS_REGISTRY.barrier.defaultDuration).toBe('until_depleted');
    expect(STATUS_REGISTRY.invisible.defaultDuration).toBe('until_action');
    expect(STATUS_REGISTRY.frozen.defaultDuration).toBe('until_thaw');
    expect(STATUS_REGISTRY.inverted.defaultDuration).toBe('until_offset');
    expect(STATUS_REGISTRY.bomb.defaultDuration).toBe('until_detonated');
    expect(STATUS_REGISTRY.shelled.defaultDuration).toBe('until_removed');

    // Conflicts are never labeled exact.
    for (const id of ['mending', 'splashing', 'disarmed', 'mania', 'proficient', 'agile', 'savage', 'confused', 'blind', 'inverted'] as StatusId[]) {
      expect(STATUS_REGISTRY[id].coverageTier, `${id} should be approx`).toBe('approx');
      expect(STATUS_REGISTRY[id].assumptionIds.length, `${id} needs assumption ids`).toBeGreaterThan(0);
    }
    for (const id of ['barrier', 'protected', 'rebirth', 'repelling', 'leeching', 'blighted', 'bomb', 'cursed', 'bleeding', 'frozen', 'snared', 'scorned', 'silenced', 'weak', 'vulnerable', 'berserk', 'warded', 'shelled', 'immune', 'invisible', 'stone', 'sleeping', 'feared', 'defensive', 'taunting', 'arcane', 'burning', 'poisoned'] as StatusId[]) {
      expect(STATUS_REGISTRY[id].coverageTier, `${id} should be exact`).toBe('exact');
    }
    // Every assumption referenced by a status must exist.
    for (const def of STATUS_LIST) expect(missingAssumptionIds(def.assumptionIds), def.id).toEqual([]);

    // Mutual overwrite conflict.
    expect(STATUS_REGISTRY.scorned.conflictIds).toEqual(['silenced']);
    expect(STATUS_REGISTRY.silenced.conflictIds).toEqual(['scorned']);

    // Key numeric values.
    expect(STATUS_REGISTRY.confused.params.chance).toBe(SIM_CONSTANTS.confusionChance);
    expect(STATUS_REGISTRY.confused.params.chance).toBe(0.5);
    expect(STATUS_REGISTRY.confused.defaultDuration).toBe(3);
    expect(STATUS_REGISTRY.barrier.params.capHighestStatPct).toBe(2);
    expect(STATUS_REGISTRY.shelled.params.negatesNext).toBe('attack_or_spell');
    expect(STATUS_REGISTRY.rebirth.params.resurrectHpPct).toBe(0.5);
    expect(STATUS_REGISTRY.protected.params.damageTakenPctReduction).toBe(0.5);
    expect(STATUS_REGISTRY.repelling.params.spellIgnoreChance).toBe(0.5);
    expect(STATUS_REGISTRY.leeching.params.healPctOfDamageDealt).toBe(0.25);
    expect(STATUS_REGISTRY.mending.params.healPct).toBe(0.3);
    expect(STATUS_REGISTRY.mending.params.wikiHealPct).toBe(0.25);
    expect(STATUS_REGISTRY.blighted.params.healToDamagePct).toBe(0.5);
    expect(STATUS_REGISTRY.bomb.params.afflictorSpeedPct).toBe(0.8);
    expect(STATUS_REGISTRY.cursed.params.targetAttackPct).toBe(1);
    expect(STATUS_REGISTRY.bleeding.params.currentHpPct).toBe(0.3);
    expect(STATUS_REGISTRY.mania.params.healedPct).toBe(0.03);
    expect(STATUS_REGISTRY.mania.defaultDuration).toBe(1);
    expect(STATUS_REGISTRY.snared.params.breakChance).toBe(0.1);
    expect(STATUS_REGISTRY.snared.params.resistantBreakChance).toBe(0.3);
    expect(STATUS_REGISTRY.frozen.params.thawChance).toBe(0.25);
    expect(STATUS_REGISTRY.frozen.params.resistantThawChance).toBe(0.5);
    expect(STATUS_REGISTRY.frozen.params.doublesEachTurn).toBe(true);
    expect(STATUS_REGISTRY.sleeping.params.wakesOnDamage).toBe(true);
    expect(STATUS_REGISTRY.stone.params.blocksDodge).toBe(true);
    expect(STATUS_REGISTRY.stone.params.blocksCrit).toBe(true);
    expect(STATUS_REGISTRY.weak.params.damageDealtPctPenalty).toBe(0.5);
    expect(STATUS_REGISTRY.vulnerable.params.damageTakenPctBonus).toBe(0.5);
    expect(STATUS_REGISTRY.berserk.params.damageDealtPctBonus).toBe(0.5);
    expect(STATUS_REGISTRY.disarmed.params.preserveHealthBonus).toBe(true);
    expect(STATUS_REGISTRY.disarmed.params.preserveTricks).toBe(true);
    expect(STATUS_REGISTRY.disarmed.params.preserveTraits).toBe(true);
    expect(STATUS_REGISTRY.disarmed.params.loseArtifactStatBonuses).toBe(true);
    expect(STATUS_REGISTRY.splashing.params.splashPct).toBe(0.5);
    expect(STATUS_REGISTRY.splashing.params.wikiSplashPct).toBe(1);
    expect(STATUS_REGISTRY.proficient.params.statSlotBonusPct).toBe(0.3);
    expect(STATUS_REGISTRY.agile.params.dodgeChancePct).toBe(0.2);
    expect(STATUS_REGISTRY.savage.params.critChancePct).toBe(0.2);
  });

  it('normalizes ids, names, reference ids and aliases through helpers', () => {
    expect(normalizeStatusId('buff:agile')).toBe('agile');
    expect(normalizeStatusId('debuff:burning')).toBe('burning');
    expect(normalizeStatusId('Agile')).toBe('agile');
    expect(normalizeStatusId('Blinded')).toBe('blind');
    expect(normalizeStatusId('bleed')).toBe('bleeding');
    expect(normalizeStatusId('not-a-status')).toBeNull();
    expect(getStatusDefinition('burning')?.id).toBe('burning');
    expect(getStatusDefinition('Warded')?.kind).toBe('buff');
    expect(getStatusDefinition('missing')).toBeNull();
    expect(getStatusNumberParam('barrier', 'capHighestStatPct', 0)).toBe(2);
    expect(getStatusNumberParam('barrier', 'missingKey', 7)).toBe(7);
    expect(STATUS_ALIASES['agile']).toBe('agile');
    expect(Object.keys(STATUS_ALIASES).length).toBeGreaterThanOrEqual(38);
  });
});

describe('assumption registry', () => {
  it('has unique ids and complete metadata', () => {
    expect(ASSUMPTIONS.length).toBeGreaterThan(35);
    expect(new Set(ASSUMPTION_IDS).size).toBe(ASSUMPTION_IDS.length);
    expect(Object.keys(ASSUMPTION_BY_ID).sort()).toEqual([...ASSUMPTION_IDS].sort());
    for (const entry of ASSUMPTIONS) {
      expect(entry.id).toBeTruthy();
      expect(entry.text.length).toBeGreaterThan(30);
      expect(entry.category).toBeTruthy();
      expect(entry.confidence).toBeTruthy();
      expect(entry.source).toBeTruthy();
      expect(entry.usedBy.length).toBeGreaterThan(0);
      for (const constantName of entry.constants ?? []) {
        expect(SIM_CONSTANTS, `${entry.id} references missing constant ${constantName}`).toHaveProperty(constantName);
      }
    }
  });

  it('includes dodge, crit, confusion, status conflict, action limit, stat, timeline and minion decisions', () => {
    for (const id of [
      'dodge.formula',
      'dodge.stacking',
      'dodge.enemy_floor_caps',
      'crit.formula',
      'crit.damage_stacking',
      'confusion.chance_duration',
      'confusion.targeting',
      'confusion.aoe',
      'confusion.multihit',
      'spec.serenity.spell_dodge',
      'elegant.mania_on_heal',
      'status.mending.pct',
      'status.splashing.pct',
      'status.disarmed.scope',
      'status.mania.duration',
      'status.proficient.scope',
      'healing.rules',
      'resurrection.rules',
      'actions.limits',
      'stat.floors',
      'stat.gain_diminishing',
      'timeline.rules',
      'minion.rules',
      'minion.leave_chance',
      'parser.coverage_tiers',
    ]) {
      expect(assumptionById(id), id).toBeTruthy();
    }
    const dodge = getAssumption('dodge.formula');
    expect(dodge.params?.basePct).toBe(SIM_CONSTANTS.dodgeBasePct);
    expect(dodge.params?.speedContributionCapPct).toBe(SIM_CONSTANTS.dodgeSpeedContributionCap);
    expect(dodge.params?.overallCapPct).toBe(SIM_CONSTANTS.dodgeOverallCapPct);
    const crit = getAssumption('crit.formula');
    expect(crit.params?.baseChancePct).toBe(SIM_CONSTANTS.critBaseChancePct);
    expect(crit.params?.bonusBasePct).toBe(SIM_CONSTANTS.critDamageBaseBonusPct);
    expect(crit.params?.equalSpeedBonusPct).toBeCloseTo(1.25, 5);
    expect(crit.params?.twoXBonusPct).toBeCloseTo(1.943, 3);
    expect(crit.params?.threeXBonusPct).toBeCloseTo(2.349, 3);
    expect(crit.params?.twentySevenXBonusPct).toBeCloseTo(4.546, 3);
    const confusion = getAssumption('confusion.chance_duration');
    expect(confusion.params?.chance).toBe(0.5);
    expect(confusion.params?.turns).toBe(3);
    expect(getAssumption('actions.limits').params?.perCategoryPerTurn).toBe(15);
    expect(getAssumption('actions.limits').params?.resurrectionsPerBattle).toBe(10);
    expect(getAssumption('actions.limits').params?.extraTraitsAtOnce).toBe(10);
    expect(getAssumption('stat.floors').params?.floorPctOfStart).toBe(0.2);
    expect(getAssumption('stat.gain_diminishing').params?.threshold).toBe(5);
    expect(getAssumption('stat.gain_diminishing').params?.furtherBeyondThreshold).toBe(10);
    expect(getAssumption('status.mending.pct').confidence).toBe('source-conflict');
    expect(getAssumption('status.splashing.pct').confidence).toBe('source-conflict');
    expect(getAssumption('status.disarmed.scope').confidence).toBe('source-conflict');
    expect(getAssumption('status.mania.duration').confidence).toBe('source-conflict');
    expect(getAssumption('status.proficient.scope').confidence).toBe('source-conflict');
  });

  it('provides lookup, missing-reference and headline helpers consistent with assumptions.ts', () => {
    expect(assumptionById('does.not.exist')).toBeUndefined();
    expect(() => getAssumption('does.not.exist')).toThrow(/Unknown assumption id/);
    expect(assumptionText('confusion.chance_duration')).toMatch(/50%/);
    expect(assumptionText('missing.id')).toBe('missing.id');
    expect(missingAssumptionIds(['confusion.chance_duration', 'missing.id', 'missing.id'])).toEqual(['missing.id']);
    expect(assumptionsFor('dodge').length).toBeGreaterThan(2);
    expect(assumptionsFor('status:confused').some((a) => a.id === 'confusion.targeting')).toBe(true);

    const headlines = assumptionHeadlines();
    expect(headlines.length).toBeGreaterThan(5);
    for (const line of headlines) expect(ASSUMPTION_LINES).toContain(line);
    // Existing user-facing assumption lines remain intact.
    expect(ASSUMPTION_LINES.some((line) => /Burning and Poisoned use 30%/.test(line))).toBe(true);
    expect(ASSUMPTION_LINES.some((line) => /Effects the rule engine does not model/.test(line))).toBe(true);
  });
});

describe('trigger registry', () => {
  it('has unique canonical ids with complete metadata and matching record keys', () => {
    expect(TRIGGER_IDS.length).toBeGreaterThan(40);
    expect(new Set(TRIGGER_IDS).size).toBe(TRIGGER_IDS.length);
    expect(TRIGGER_LIST).toHaveLength(TRIGGER_IDS.length);
    expect(Object.keys(TRIGGER_REGISTRY).sort()).toEqual([...TRIGGER_IDS].sort());
    for (const id of TRIGGER_IDS) {
      const def = TRIGGER_REGISTRY[id];
      expect(def.id).toBe(id);
      expect(def.label.length).toBeGreaterThan(0);
      expect(def.timing.length).toBeGreaterThan(0);
      expect(def.description.length).toBeGreaterThan(0);
      expect(Number.isFinite(def.priority)).toBe(true);
      expect(def.owner).toBeTruthy();
      expect(def.tags.length).toBeGreaterThan(0);
      expect(getTriggerDefinition(id)?.id).toBe(id);
      expect(isTriggerId(id)).toBe(true);
    }
  });

  it('contains every required canonical trigger id', () => {
    const required: TriggerId[] = [
      'passive', 'battle_start', 'wave_start', 'turn_start', 'turn_end', 'before_action', 'after_action',
      'after_attack', 'after_attacked', 'after_attack_damage', 'after_spell_damage', 'after_damage_taken',
      'after_dodged', 'after_enemy_dodge', 'after_critical', 'after_crit_received', 'after_cast',
      'after_spell_cast', 'after_defend', 'after_provoke', 'after_heal', 'after_healed', 'after_kill',
      'after_death', 'after_ally_death', 'after_resurrect', 'after_status_applied', 'after_status_tick',
      'after_status_expired', 'after_status_removed', 'after_stat_gain', 'after_stat_loss', 'after_minion_act',
      'after_extra_turn',
    ];
    for (const id of required) expect(TRIGGER_REGISTRY[id], id).toBeTruthy();
  });

  it('normalizes legacy data tags, artifact trigger strings and natural language', () => {
    expect(normalizeTriggerId('start_of_battle')).toBe('battle_start');
    expect(normalizeTriggerId('Start of turn')).toBe('turn_start');
    expect(normalizeTriggerId('end_of_turn')).toBe('turn_end');
    expect(normalizeTriggerId('Attack')).toBe('after_attack');
    expect(normalizeTriggerId('Cast')).toBe('after_cast');
    expect(normalizeTriggerId('Defend')).toBe('after_defend');
    expect(normalizeTriggerId('Provoke')).toBe('after_provoke');
    expect(normalizeTriggerId('after_dodge')).toBe('after_dodged');
    expect(normalizeTriggerId('after_damaged')).toBe('after_damage_taken');
    expect(normalizeTriggerId('after_deals_damage')).toBe('after_damage_dealt');
    expect(normalizeTriggerId('after_afflicted')).toBe('after_status_applied');
    expect(normalizeTriggerId('after_gains_buff')).toBe('after_buff_gained');
    expect(normalizeTriggerId('after_resurrected')).toBe('after_resurrect');
    expect(normalizeTriggerId('after_effect_activates')).toBe('after_effect_activates');
    expect(normalizeTriggerId('after_targeted_by_cast')).toBe('after_targeted_by_cast');
    expect(normalizeTriggerId('after_start_of_battle_effects')).toBe('after_start_of_battle_effects');
    expect(normalizeTriggerId('after_minion_gained')).toBe('after_minion_gained');
    expect(normalizeTriggerId('non_combat')).toBe('passive');
    expect(normalizeTriggerId('when this creature dies')).toBe('after_death');
    expect(normalizeTriggerId('when this creature dodges')).toBe('after_dodged');
    expect(normalizeTriggerId('after an enemy dodges')).toBe('after_enemy_dodge');
    expect(normalizeTriggerId('nonsense event')).toBeNull();
    expect(getTriggerDefinition('Attack')?.id).toBe('after_attack');
    expect(getTriggerDefinition('unknown')).toBeNull();
    expect(TRIGGER_ALIASES['after_dodge']).toBe('after_dodged');
  });

  it('encodes action-limit caps and health-damage requirements', () => {
    expect(TRIGGER_REGISTRY.after_attack.perTurnCap).toBe(15);
    expect(TRIGGER_REGISTRY.after_cast.perTurnCap).toBe(15);
    expect(TRIGGER_REGISTRY.after_damage_taken.perTurnCap).toBe(15);
    expect(TRIGGER_REGISTRY.after_healed.perTurnCap).toBe(15);
    expect(TRIGGER_REGISTRY.after_stat_gain.perTurnCap).toBe(15);
    expect(TRIGGER_REGISTRY.after_stat_loss.perTurnCap).toBe(15);
    expect(TRIGGER_REGISTRY.after_resurrect.perBattleCap).toBe(10);
    expect(TRIGGER_REGISTRY.after_trait_gained.activeCap).toBe(10);
    expect(TRIGGER_REGISTRY.after_attack.requiresHealthDamage).toBe(true);
    expect(TRIGGER_REGISTRY.after_attack_damage.requiresHealthDamage).toBe(true);
    expect(TRIGGER_REGISTRY.battle_start.priority).toBeGreaterThan(TRIGGER_REGISTRY.turn_start.priority);
    expect(TRIGGER_REGISTRY.turn_start.priority).toBeGreaterThan(TRIGGER_REGISTRY.turn_end.priority);
    expect(triggerIdsByTag('timeline')).toContain('after_timeline_move');
    expect(triggerIdsByTag('minion')).toContain('after_minion_act');
    // Alias keys are normalized snake_case and point to valid ids.
    for (const [alias, id] of Object.entries(TRIGGER_ALIASES)) {
      expect(alias).toBe(alias.trim().toLowerCase());
      expect(TRIGGER_REGISTRY[id]).toBeTruthy();
    }
  });
});

describe('effect IR and coverage contracts', () => {
  it('has consistent action/target/source/tier constants', () => {
    expect(COVERAGE_TIERS).toEqual(['exact', 'approx', 'unmodeled']);
    expect(isCoverageTier('exact')).toBe(true);
    expect(isCoverageTier('approx')).toBe(true);
    expect(isCoverageTier('unmodeled')).toBe(true);
    expect(isCoverageTier('partial')).toBe(false);
    expect(new Set(ACTION_TYPES).size).toBe(ACTION_TYPES.length);
    expect(ACTION_TYPES).toContain('dealDamage');
    expect(ACTION_TYPES).toContain('applyStatus');
    expect(ACTION_TYPES).toContain('doNothing');
    expect(TARGET_KINDS).toContain('randomEnemy');
    expect(TARGET_KINDS).toContain('allEnemies');
    expect(TARGET_KINDS).toContain('lowestStat');
    expect(TARGET_KINDS).toContain('deadAlly');
    for (const kind of ['trait', 'spell', 'perk', 'card-tier', 'relic-rank', 'artifact-mod', 'gem-prop']) {
      expect(EFFECT_SOURCE_KINDS).toContain(kind);
    }
    expect(EFFECT_SOURCE_KINDS).toContain('passive');
    expect(EFFECT_DURATION_KEYWORDS).toContain('until_cast');
    expect(EFFECT_DURATION_KEYWORDS).toContain('until_damaged');
    expect(EFFECT_DURATION_KEYWORDS).toContain('until_depleted');
    expect(EFFECT_DURATION_KEYWORDS).toContain('permanent');
  });

  it('keeps doNothing and empty clauses unmodeled and summarizes effect IR counts/tags', () => {
    const sourceText = 'Deal damage. Afflict Confused. Does nothing useful.';
    const id = 'trait:test-ir';
    const damageText = sourceText.slice(0, 12);
    const statusText = sourceText.slice(13, 30);
    const utilityText = sourceText.slice(31);
    const clauses: EffectClause[] = [
      {
        id: stableClauseId(id, 0),
        text: damageText,
        span: { start: 0, end: damageText.length },
        trigger: 'after_attack',
        conditions: [
          { type: 'targetHasStatus', status: 'burning', negate: true },
          { type: 'hpPct', source: 'target', op: '>', value: 0.5 },
          { type: 'allRace', race: 'Efreet' },
          { type: 'allClass', klass: 'Sorcery' },
          { type: 'isDefending', source: 'target' },
          { type: 'isProvoking', source: 'self' },
          { type: 'targetBurning' },
          { type: 'casterStatCompare', stat: 'speed', against: 'target', op: '>' },
          { type: 'chance', value: 0.5 },
        ],
        chance: 0.5,
        target: { kind: 'allEnemies' },
        actions: [
          { type: 'dealDamage', damageKind: 'attack', amount: { scaling: 'attack', value: 1, from: 'actor' }, hits: 1, multiplier: 1 },
          { type: 'applyStatus', status: 'confused', chance: 1, duration: 3, potency: 1 },
        ],
        tier: 'exact',
        assumptionIds: [],
        tags: ['dodge', 'attack'],
      },
      {
        id: stableClauseId(id, 1),
        text: statusText,
        trigger: 'after_dodged',
        conditions: [],
        target: { kind: 'randomEnemy' },
        actions: [
          { type: 'applyStatus', status: 'confused', turns: 3 },
        ],
        tier: 'approx',
        assumptionIds: ['confusion.targeting'],
        tags: ['confusion', 'control'],
      },
      {
        id: stableClauseId(id, 2),
        text: utilityText,
        trigger: 'passive',
        conditions: [],
        target: { kind: 'self' },
        actions: [{ type: 'doNothing', reason: 'flavor text', utility: 'flavor' }],
        tier: 'exact', // deliberately wrong: utility clauses must downgrade to unmodeled
        assumptionIds: [],
        tags: ['flavor'],
      },
      {
        id: stableClauseId(id, 3),
        text: 'Unsupported clause with an executable action.',
        trigger: 'passive',
        conditions: [],
        target: { kind: 'self' },
        actions: [{ type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 1 } }],
        tier: 'unmodeled',
        assumptionIds: ['parser.coverage_tiers'],
        unmodeledReason: 'unsupported mechanic',
        tags: ['empty'],
      },
    ];
    const ir: EffectIR = {
      sourceKind: 'trait',
      sourceId: id,
      name: 'Test IR',
      snapshot: 'test-snapshot',
      version: '1',
      text: sourceText,
      clauses,
      tags: ['minion', 'dodge'],
    };
    const summary = summarizeEffectIR(ir);
    expect(summary.totalClauses).toBe(4);
    expect(summary.exact).toBe(1);
    expect(summary.approx).toBe(1);
    expect(summary.unmodeled).toBe(2);
    expect(summary.tier).toBe('approx');
    expect(summary.modeled).toBe(true);
    expect(summary.exactPct).toBe(0.25);
    expect(summary.modeledPct).toBe(0.5);
    expect(summary.approxPct).toBe(0.25);
    expect(summary.clauseIds).toEqual(clauses.map((c) => c.id));
    expect(summary.clauses[2]?.tier).toBe('unmodeled');
    expect(summary.clauses[1]?.actionTypes).toEqual(['applyStatus']);
    expect(summary.assumptionIds).toEqual(['confusion.targeting', 'parser.coverage_tiers']);
    expect(summary.tags).toEqual(expect.arrayContaining(['minion', 'dodge', 'attack', 'confusion', 'control', 'flavor', 'empty']));
    expect(summary.unmodeledReasons).toEqual(expect.arrayContaining(['utility/no-op', 'unsupported mechanic']));
    expect(collectEffectTags(ir)).toEqual(summary.tags);
    expect(collectEffectAssumptionIds(ir)).toEqual(summary.assumptionIds);
    expect(ir.clauses[0]!.text).toBe(sourceText.slice(ir.clauses[0]!.span!.start, ir.clauses[0]!.span!.end));

    // Utility/no-op and no-action clauses are never modeled.
    expect(isUtilityNoopClause(clauses[2]!)).toBe(true);
    expect(hasExecutableAction(clauses[2]!)).toBe(false);
    expect(effectiveClauseTier(clauses[2]!)).toBe('unmodeled');
    expect(isClauseModeled(clauses[2]!)).toBe(false);
    expect(effectiveClauseTier(clauses[3]!)).toBe('unmodeled');
    expect(hasExecutableAction(clauses[3]!)).toBe(true);
    expect(effectiveClauseTier(clauses[0]!)).toBe('exact');

    const utility = makeUtilityClause({
      id: stableClauseId('perk:test', 0),
      text: 'flavor',
      reason: 'non-combat utility',
      utility: 'non_combat',
      tags: ['utility'],
    });
    expect(utility.tier).toBe('unmodeled');
    expect(utility.unmodeledReason).toBe('non-combat utility');
    expect(utility.actions[0]?.type).toBe('doNothing');
    expect(summarizeEffectIR({ sourceKind: 'perk', sourceId: 'perk:test', name: 'Perk', clauses: [utility], tags: [] }).tier).toBe('unmodeled');

    // All-exact effect is exact; mixed exact+unmodeled without approx is still approx (never exact).
    const exactSummary = summarizeEffectIR({ ...ir, clauses: [clauses[0]!], tags: [] });
    expect(exactSummary.tier).toBe('exact');
    expect(exactSummary.exactPct).toBe(1);
    const mixedSummary = summarizeEffectIR({ ...ir, clauses: [clauses[0]!, clauses[2]!], tags: [] });
    expect(mixedSummary.tier).toBe('approx');
    expect(mixedSummary.exact).toBe(1);
    expect(mixedSummary.unmodeled).toBe(1);
    const emptySummary = summarizeEffectIR({ ...ir, clauses: [], tags: [] });
    expect(emptySummary.tier).toBe('unmodeled');
    expect(emptySummary.modeled).toBe(false);
    expect(emptySummary.modeledPct).toBe(0);
  });

  it('type-checks representative actions, targets, conditions and coverage extensions', () => {
    const target: TargetSelector = { kind: 'statusFiltered', statuses: ['confused'], statusMode: 'any', side: 'enemy', count: 1, select: 'random' };
    const condition: EffectCondition = {
      type: 'statCompare',
      left: { who: 'self', stat: 'speed' },
      right: { who: 'target', stat: 'speed' },
      op: '>=',
      ratio: 2,
    };
    const actions: EffectAction[] = [
      { type: 'dealDamage', damageKind: 'spell', amount: { scaling: 'currentHp', value: 0.3, from: 'target' }, hits: 2, multiplier: 1.2 },
      { type: 'heal', amount: { scaling: 'stat', value: 0.5, stat: 'intelligence' } },
      { type: 'applyStatus', status: 'burning', potency: 0.3, potencyKind: 'pctActorStat', potencyStat: 'intelligence', turns: 3, chance: 0.5, stacks: 1 },
      { type: 'applyRandomStatus', pool: 'debuff', count: 2, exclude: ['inverted', 'mania'] },
      { type: 'removeStatus', mode: 'cleanse', statuses: ['weak'], kind: 'debuff', count: 1 },
      { type: 'modifyStats', operation: 'steal', stats: ['attack'], amount: 0.25, mode: 'percent', permanence: 'permanent', source: 'target', fromStat: 'highestStat', toStat: 'attack' },
      { type: 'grantBarrier', amount: { scaling: 'highestStat', value: 1, from: 'self' } },
      { type: 'gainShield', hits: 1, negates: 'attackOrSpell' },
      { type: 'negate', what: 'spell', mode: 'chance' },
      { type: 'resurrect', hpPct: 0.5, consumesStatus: 'rebirth' },
      { type: 'kill', execute: true, bossImmune: true },
      { type: 'summonMinion', minionName: 'Amalgamation', owner: 'self', stacks: 1 },
      { type: 'addMinionStack', minionName: 'Brim Fiends', stacks: 1, maxStacks: 9 },
      { type: 'removeMinion', minionName: 'Brim Fiends', all: true },
      { type: 'extraAttack', count: 1, multiplier: 0.5 },
      { type: 'extraCast', count: 1, spellName: 'Fireball', random: false },
      { type: 'extraTurn', count: 1, immediate: true },
      { type: 'attack', mode: 'additional', hits: 2, multiplier: 0.75 },
      { type: 'castSpell', spellName: 'Resurrection', manual: false, automatic: true, chance: 0.5 },
      { type: 'defend' },
      { type: 'provoke' },
      { type: 'moveTimeline', to: 'top', resetTurnLimits: true },
      { type: 'modifyCharges', mode: 'prevent_spend', allSpells: true },
      { type: 'grantTrait', traitName: 'Smolder', temporary: true },
      { type: 'grantAbility', ability: 'spell', abilityName: 'Fireball', charges: 3 },
      { type: 'copyBuff', mode: 'steal', kind: 'buff', statuses: ['agile'], from: 'target' },
      { type: 'redirectTarget', redirectTo: { kind: 'self' }, mode: 'next', attackOnly: true },
      { type: 'reflectDamage', fraction: 0.5, damageKind: 'attack' },
      { type: 'modifyRule', rule: 'damageTaken', mode: 'percent', value: -0.25, scope: 'allies', stacking: 'multiplicative' },
      { type: 'modifyDodge', mode: 'flat', value: 0.1, independent: true, stacking: 'independent' },
      { type: 'modifyCrit', stat: 'chance', mode: 'flat', value: 0.1, independent: true },
      { type: 'preventDamage', mode: 'percent', amount: { scaling: 'percent', value: 0.5 }, damageKind: 'spell' },
      { type: 'avoidDamage', kind: 'attack', mode: 'chance', chance: 0.2 },
      { type: 'doNothing', reason: 'utility text', utility: 'status_utility' },
    ];
    // All action types in the union have at least one sample and the runtime list is exhaustive.
    expect(new Set(actions.map((a) => a.type))).toEqual(new Set(ACTION_TYPES));
    expect(actions.length).toBe(ACTION_TYPES.length);
    expect(target.kind).toBe('statusFiltered');
    expect(condition.type).toBe('statCompare');

    const clauseCoverage: ClauseCoverage = {
      clauseId: 'trait:test#clause-0',
      tier: 'approx',
      text: 'Confuse the target.',
      tags: ['confusion'],
      assumptionIds: ['confusion.targeting'],
      trigger: 'after_cast',
      actionTypes: ['applyStatus'],
    };
    const entry: CoverageEntry = {
      kind: 'trait',
      name: 'Test Trait',
      modeled: true,
      rules: ['apply Confused'],
      tier: 'approx',
      clauses: [clauseCoverage],
      assumptionIds: ['confusion.targeting'],
      unmodeledParts: ['flavor text'],
      sourceId: 'trait:test',
    };
    const tierCounts: CoverageTierCounts = { exact: 0, approx: 1, unmodeled: 0 };
    const summary: CoverageSummary = {
      total: 1,
      modeled: 1,
      pct: 100,
      entries: [entry],
      ignored: [],
      exact: 0,
      approx: 1,
      unmodeled: 0,
      clauses: tierCounts,
      tierCounts,
      exactPct: 0,
      approxPct: 100,
      modeledPct: 100,
      byTier: tierCounts,
    };
    expect(summary.entries[0]?.tier).toBe('approx');
    expect(summary.clauses).toEqual({ exact: 0, approx: 1, unmodeled: 0 });
    // Re-exported coverage types from types.ts remain usable.
    const reExportTier: import('./types').CoverageTier = 'unmodeled';
    expect(COVERAGE_TIERS).toContain(reExportTier);
    const effectCoverage: EffectCoverage = summarizeEffectIR({ sourceKind: 'trait', sourceId: 'trait:test', name: 'Test', clauses: [], tags: [] });
    expect(effectCoverage.tier).toBe('unmodeled');
  });
});

describe('extended simulator constants', () => {
  it('keeps legacy SIM_CONSTANTS keys/values and adds all new mechanics constants', () => {
    // Legacy keys remain intact.
    expect(SIM_CONSTANTS.attackBasePct).toBe(0.01);
    expect(SIM_CONSTANTS.indirectDefensePct).toBe(0.2);
    expect(SIM_CONSTANTS.dotPotencyPct).toBe(0.3);
    expect(SIM_CONSTANTS.defaultStatusTurns).toBe(3);
    expect(SIM_CONSTANTS.weakPct).toBe(0.5);
    expect(SIM_CONSTANTS.vulnerablePct).toBe(0.5);
    expect(SIM_CONSTANTS.berserkPct).toBe(0.5);
    expect(SIM_CONSTANTS.burningPotencyMultiplierCap).toBe(1000);
    expect(SIM_CONSTANTS.gateAllyLevel).toBe(100);
    expect(SIM_CONSTANTS.critFromSpeedModeled).toBe(false);

    // Dodge / crit.
    expect(SIM_CONSTANTS.dodgeBasePct).toBe(0.05);
    expect(SIM_CONSTANTS.dodgeSpeedContributionCap).toBe(0.3);
    expect(SIM_CONSTANTS.dodgeOverallCapPct).toBe(0.9);
    expect(SIM_CONSTANTS.dodgeLowLevelCapEqualsLevel).toBe(true);
    expect(SIM_CONSTANTS.dodgeEnemyFloorCap).toBe(0.3);
    expect(SIM_CONSTANTS.dodgeEnemyFloorCapHigh).toBe(0.6);
    expect(SIM_CONSTANTS.critBaseChancePct).toBe(0.05);
    expect(SIM_CONSTANTS.critChanceMinPct).toBe(0.05);
    expect(SIM_CONSTANTS.critChanceSpeedScaling).toBe(true);
    expect(SIM_CONSTANTS.critAppliesToSpells).toBe(true);
    expect(SIM_CONSTANTS.critDamageBaseBonusPct).toBe(0.25);
    expect(SIM_CONSTANTS.critDamageFlatLogPct).toBe(1);
    expect(SIM_CONSTANTS.critDamageLogScale).toBe(1);
    expect(SIM_CONSTANTS.critDamageMinBonusPct).toBe(0.25);

    // Confusion and statuses.
    expect(SIM_CONSTANTS.confusionChance).toBe(0.5);
    expect(SIM_CONSTANTS.confusionTurns).toBe(3);
    expect(SIM_CONSTANTS.agileDodgeChancePct).toBe(0.2);
    expect(SIM_CONSTANTS.savageCritChancePct).toBe(0.2);
    expect(SIM_CONSTANTS.barrierCapHighestStatPct).toBe(2);
    expect(SIM_CONSTANTS.barrierMaxReplace).toBe(true);
    expect(SIM_CONSTANTS.shelledNegatesNextAttackOrSpell).toBe(true);
    expect(SIM_CONSTANTS.rebirthHealthPct).toBe(0.5);
    expect(SIM_CONSTANTS.protectedDamageReductionPct).toBe(0.5);
    expect(SIM_CONSTANTS.repellingSpellIgnorePct).toBe(0.5);
    expect(SIM_CONSTANTS.leechingHealPct).toBe(0.25);
    expect(SIM_CONSTANTS.mendingHealPct).toBe(0.3);
    expect(SIM_CONSTANTS.mendingWikiHealPct).toBe(0.25);
    expect(SIM_CONSTANTS.blightedHealDamagePct).toBe(0.5);
    expect(SIM_CONSTANTS.bombAfflictorSpeedPct).toBe(0.8);
    expect(SIM_CONSTANTS.cursedTargetAttackPct).toBe(1);
    expect(SIM_CONSTANTS.bleedingCurrentHpPct).toBe(0.3);
    expect(SIM_CONSTANTS.maniaHealedPct).toBe(0.03);
    expect(SIM_CONSTANTS.maniaTurns).toBe(1);
    expect(SIM_CONSTANTS.invertedOffsetPotency).toBe(true);
    expect(SIM_CONSTANTS.snaredBreakChancePct).toBe(0.1);
    expect(SIM_CONSTANTS.snaredResistantBreakChancePct).toBe(0.3);
    expect(SIM_CONSTANTS.frozenThawChancePct).toBe(0.25);
    expect(SIM_CONSTANTS.frozenResistantThawChancePct).toBe(0.5);
    expect(SIM_CONSTANTS.frozenThawDoublesEachTurn).toBe(true);
    expect(SIM_CONSTANTS.sleepingWakesOnDamage).toBe(true);
    expect(SIM_CONSTANTS.scornedSilencedOverwriteEachOther).toBe(true);
    expect(SIM_CONSTANTS.stoneDisablesDodgeCrit).toBe(true);
    expect(SIM_CONSTANTS.splashingPct).toBe(0.5);
    expect(SIM_CONSTANTS.splashingWikiPct).toBe(1);
    expect(SIM_CONSTANTS.proficientStatSlotBonusPct).toBe(0.3);
    expect(SIM_CONSTANTS.disarmedArtifactStatBonusesLost).toBe(true);
    expect(SIM_CONSTANTS.disarmedArtifactHealthKept).toBe(true);
    expect(SIM_CONSTANTS.disarmedArtifactTricksKept).toBe(true);
    expect(SIM_CONSTANTS.disarmedArtifactTraitsKept).toBe(true);

    // Healing, action limits, stat floors/diminishing, timeline, minions.
    expect(SIM_CONSTANTS.healOverhealAllowed).toBe(false);
    expect(SIM_CONSTANTS.leechingHealsFromAllDamage).toBe(true);
    expect(SIM_CONSTANTS.actionLimitPerTurn).toBe(15);
    expect(SIM_CONSTANTS.actionCategoryLimitPerTurn).toBe(15);
    expect(SIM_CONSTANTS.resurrectionLimitPerBattle).toBe(10);
    expect(SIM_CONSTANTS.extraTraitLimitAtOnce).toBe(10);
    expect(SIM_CONSTANTS.statFloorPctOfStart).toBe(0.2);
    expect(SIM_CONSTANTS.statGainDiminishingThreshold).toBe(5);
    expect(SIM_CONSTANTS.statGainDiminishingThresholdFurtherBeyond).toBe(10);
    expect(SIM_CONSTANTS.statGainDiminishingMinPct).toBe(0.01);
    expect(SIM_CONSTANTS.statLossOnDeathReset).toBe(true);
    expect(SIM_CONSTANTS.timelineTopSendsTopToBottom).toBe(true);
    expect(SIM_CONSTANTS.timelineBottomImmuneBoss).toBe(true);
    expect(SIM_CONSTANTS.timelineTopResetsTurnLimits).toBe(true);
    expect(SIM_CONSTANTS.minionDefaultLeaveChancePct).toBe(0.25);
    expect(SIM_CONSTANTS.minionLeaveChancePct).toEqual({ lesserDemon: 0.05, standard: 0.25, greaterDemon: 0.35 });
    expect(SIM_CONSTANTS.minionStackCapPerType).toBe(9);
  });
});

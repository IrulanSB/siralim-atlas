// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createEmptyBuild, makeEmptyGem } from '../build';
import type { AppData, Build, PartySlot, Relic, Spell, Trait } from '../types';
import {
  ASSUMPTIONS, ASSUMPTION_BY_ID, ASSUMPTION_IDS, assumptionById, assumptionHeadlines, assumptionText,
  assumptionsFor, getAssumption, missingAssumptionIds,
} from './assumptionRegistry';
import { ASSUMPTION_LINES, SIM_CONSTANTS } from './assumptions';
import { buildIndexes } from './dataCore';
import { deriveParty } from './derive';
import { extractStatuses } from './effectLexicon';
import { parseRelicRankLineIR } from './effectParser';
import {
  MODELED_STATUSES, analyzeArtifactMod, analyzeGemProp, analyzeGenericText, analyzePerk, analyzeRelic,
  analyzeSpell, analyzeTrait, clauseCountsOf, effectTagsOf, modelAssumptionIds, modelCoverageOf, modelIR,
  statusesFromList,
} from './effects';
import type { SimStatus, TraitModel } from './effects';
import { SPELL_CONCEPTS, spellFacts } from './effectTaxonomy';
import type { SpellFacts } from './effectTaxonomy';
import { evaluateBuild, evaluateQuick } from './evaluate';
import {
  ACTION_TYPES, COVERAGE_TIERS, EFFECT_DURATION_KEYWORDS, EFFECT_SOURCE_KINDS, TARGET_KINDS,
  collectEffectAssumptionIds, collectEffectTags, effectiveClauseTier, hasExecutableAction, isClauseModeled,
  isCoverageTier, isUtilityNoopClause, makeUtilityClause, stableClauseId, summarizeEffectIR,
} from './ir';
import type {
  ActionType, EffectAction, EffectClause, EffectCondition, EffectCoverage, EffectIR, TargetKind, TargetSelector,
} from './ir';
import {
  BUFF_STATUS_IDS, DEBUFF_STATUS_IDS, STATUS_ALIASES, STATUS_IDS, STATUS_LIST, STATUS_NAMES,
  STATUS_REFERENCE_IDS, STATUS_REGISTRY, getStatusDefinition, getStatusNumberParam, isBeneficialStatus, isBuff,
  isDebuff, isHarmfulStatus, normalizeStatusId,
} from './statusRegistry';
import type { StatusId } from './statusRegistry';
import {
  TRIGGER_ALIASES, TRIGGER_IDS, TRIGGER_LIST, TRIGGER_REGISTRY, getTriggerDefinition, isTriggerId,
  normalizeTriggerId, triggerIdsByTag,
} from './triggerRegistry';
import type { TriggerId } from './triggerRegistry';
import { DEFAULT_SIM_OPTIONS } from './types';
import type { SimOptions } from './types';

const shardCache = new Map<string, unknown>();
function readShard<T>(name: string): T {
  if (!shardCache.has(name)) {
    const url = new URL(`../../../public/data/${name}.json`, import.meta.url);
    shardCache.set(name, JSON.parse(fs.readFileSync(url, 'utf8')));
  }
  return shardCache.get(name) as T;
}

// The simulator does not depend on the community shared-build library; keep it empty here.
const data = {
  meta: readShard('meta'), creatures: readShard('creatures'), traits: readShard('traits'), materials: readShard('materials'),
  spells: readShard('spells'), specs: readShard('specs'), perks: readShard('perks'), relics: readShard('relics'),
  cards: readShard('cards'), artifactMods: readShard('artifactMods'), gemProps: readShard('gemProps'),
  reference: readShard('reference'), rules: readShard('rules'),
  sharedBuilds: { meta: { schemaVersion: 1, generatedAt: '', count: 0, reviewPolicy: '', note: '' }, builds: [] },
  scenarios: readShard('scenarios'),
} as unknown as AppData;
const index = buildIndexes(data);
const spells: Spell[] = data.spells;

const traitByName = (name: string): Trait => {
  const t = data.traits.find((x) => x.name === name);
  if (!t) throw new Error(`Missing trait ${name}`);
  return t;
};
const spellByName = (name: string): Spell => {
  const s = data.spells.find((x) => x.name === name);
  if (!s) throw new Error(`Missing spell ${name}`);
  return s;
};
const perkByName = (name: string) => {
  const p = data.perks.find((x) => x.name === name);
  if (!p) throw new Error(`Missing perk ${name}`);
  return p;
};
const cardByFamily = (family: string) => {
  const c = data.cards.find((x) => x.family === family);
  if (!c) throw new Error(`Missing card set ${family}`);
  return c;
};
const relicByName = (name: string): Relic => {
  const r = data.relics.find((x) => x.name === name);
  if (!r) throw new Error(`Missing relic ${name}`);
  return r;
};
const factsByName = (name: string): SpellFacts => spellFacts(spellByName(name));

interface Corpus {
  traitIrs: EffectIR[];
  spellIrs: EffectIR[];
  perkIrs: EffectIR[];
  cardIrs: EffectIR[];
  relicLineIrs: EffectIR[];
  relicModelIrs: EffectIR[];
  artifactModIrs: EffectIR[];
  gemPropIrs: EffectIR[];
  allIrs: EffectIR[];
}

function buildCorpus(): Corpus {
  const traitIrs = data.traits.map((t) => analyzeTrait(t).ir!);
  const spellIrs = data.spells.map((s) => analyzeSpell(s).ir!);
  const perkIrs = data.perks.map((p) => analyzePerk(p, p.ranks || 1).ir!);
  const cardIrs = data.cards.flatMap((c) => c.tiers.map((t) => analyzeGenericText(`${c.family} T${t.tier}`, t.text).ir!));
  const relicLineIrs = data.relics.flatMap((r) => r.ranks.map((rk) => parseRelicRankLineIR(r, rk)));
  const relicModelIrs = data.relics.map((r) => analyzeRelic(r, 100).ir!);
  const artifactModIrs = data.artifactMods.map((m) => analyzeArtifactMod(m).ir!);
  const gemPropIrs = data.gemProps.map((p) => analyzeGemProp(p).ir!);
  const allIrs = [...traitIrs, ...spellIrs, ...perkIrs, ...cardIrs, ...relicLineIrs, ...artifactModIrs, ...gemPropIrs];
  return { traitIrs, spellIrs, perkIrs, cardIrs, relicLineIrs, relicModelIrs, artifactModIrs, gemPropIrs, allIrs };
}
const corpus = buildCorpus();

describe('effect parsing coverage and IR contracts', () => {
  it('parses every committed source into clause-level IR with spans, tiers and valid references', () => {
    for (const [label, irs] of Object.entries({
      traits: corpus.traitIrs, spells: corpus.spellIrs, perks: corpus.perkIrs, cards: corpus.cardIrs,
      relicLines: corpus.relicLineIrs, relicModels: corpus.relicModelIrs,
      artifactMods: corpus.artifactModIrs, gemProps: corpus.gemPropIrs,
    })) {
      expect(irs.length, label).toBeGreaterThan(0);
    }
    for (const ir of [...corpus.allIrs, ...corpus.relicModelIrs]) {
      expect(ir.clauses.length, `${ir.sourceId} has no clauses`).toBeGreaterThan(0);
      expect(ir.sourceKind).toBeTruthy();
      expect(ir.sourceId).toBeTruthy();
      expect(ir.name).toBeTruthy();
      let lastStart = -1;
      const ids = new Set<string>();
      for (const clause of ir.clauses) {
        expect(ids.has(clause.id), `duplicate clause id ${clause.id}`).toBe(false);
        ids.add(clause.id);
        expect(clause.text.trim().length, `${clause.id} empty text`).toBeGreaterThan(0);
        expect(clause.span, `${clause.id} missing span`).toBeTruthy();
        expect(clause.span!.start).toBeGreaterThanOrEqual(lastStart);
        expect(clause.span!.end).toBeGreaterThanOrEqual(clause.span!.start);
        lastStart = clause.span!.start;
        expect(ir.text!.slice(clause.span!.start, clause.span!.end), `${clause.id} text/span mismatch`).toBe(clause.text);
        expect(clause.actions.length, `${clause.id} no actions`).toBeGreaterThan(0);
        expect(TRIGGER_IDS).toContain(clause.trigger);
        expect(TARGET_KINDS).toContain(clause.target.kind as TargetKind);
        for (const action of clause.actions) expect(ACTION_TYPES).toContain(action.type as ActionType);
        for (const id of clause.assumptionIds) {
          expect(ASSUMPTION_IDS, `${clause.id} unknown assumption`).toContain(id);
        }
        if (clause.tier === 'approx') {
          expect(clause.assumptionIds.length, `${clause.id} approx without assumptions`).toBeGreaterThan(0);
        } else if (clause.tier === 'exact') {
          expect(clause.assumptionIds, `${clause.id} exact with assumptions`).toEqual([]);
          expect(clause.actions.some((a) => a.type !== 'doNothing'), `${clause.id} exact without executable action`).toBe(true);
        } else if (clause.tier === 'unmodeled') {
          expect(clause.actions.every((a) => a.type === 'doNothing'), `${clause.id} unmodeled with executable action`).toBe(true);
          expect(clause.unmodeledReason?.length ?? 0, `${clause.id} unmodeled without reason`).toBeGreaterThan(0);
        }
        for (const status of extractStatuses(clause.text)) {
          expect(STATUS_IDS).toContain(status as StatusId);
          expect(clause.tags, `${clause.id} missing tag for ${status}`).toContain(status);
        }
      }
    }
  });

  it('keeps utility/no-op and unsupported clauses unmodeled with reasons, never exact', () => {
    const utility = analyzeGenericText('No-op', 'This creature does nothing.');
    expect(utility.modeled).toBe(false);
    expect(utility.tier).toBe('unmodeled');
    expect(utility.ir!.clauses[0]!.actions[0]!.type).toBe('doNothing');
    expect(utility.ignored).toBeTruthy();

    const notoriety = analyzeGenericText('Alemental T1', 'You gain 5% more Notoriety from the Gambling Dwarves.');
    expect(notoriety.modeled).toBe(false);
    expect(notoriety.tier).toBe('unmodeled');
    expect(notoriety.ir!.clauses[0]!.unmodeledReason).toMatch(/notoriety/i);

    const flavor = analyzeTrait(traitByName('Anatidaephobia'));
    expect(flavor.modeled).toBe(false);
    expect(flavor.tier).toBe('unmodeled');
    expect(flavor.unmodeledParts?.length).toBeGreaterThan(0);

    const reasons = new Set<string>();
    for (const ir of corpus.allIrs) {
      for (const clause of ir.clauses) {
        if (clause.tier !== 'unmodeled') continue;
        expect(clause.unmodeledReason, clause.id).toBeTruthy();
        expect(clause.text.length).toBeGreaterThan(0);
        expect(clause.actions.map((a) => a.type)).toEqual(['doNothing']);
        reasons.add(clause.unmodeledReason ?? '');
      }
    }
    for (const reason of reasons) {
      expect(reason).toMatch(/notoriety|glory|currency|loot|spawn|resources|experience|progression|flavor|transformation|utility/i);
    }
  });

  it('requires valid assumptions for approx clauses and agrees with model helpers', () => {
    for (const ir of corpus.allIrs) {
      const summary = summarizeEffectIR(ir);
      expect(missingAssumptionIds(summary.assumptionIds), ir.sourceId).toEqual([]);
      for (const clause of ir.clauses) {
        expect(missingAssumptionIds(clause.assumptionIds), clause.id).toEqual([]);
        if (clause.tier === 'approx') expect(clause.assumptionIds.length).toBeGreaterThan(0);
      }
      if (ir.sourceKind === 'trait') {
        const model = analyzeTrait(data.traits.find((t) => t.id === ir.sourceId)!);
        expect(modelIR(model)).toBe(ir);
        expect(modelCoverageOf(model)!.tier).toBe(summary.tier);
        expect(clauseCountsOf(model)).toEqual({
          total: summary.totalClauses, exact: summary.exact, approx: summary.approx, unmodeled: summary.unmodeled,
        });
        expect(effectTagsOf(model)).toEqual(summary.tags);
        expect(modelAssumptionIds(model)).toEqual(summary.assumptionIds);
        expect(model.tags).toEqual(expect.arrayContaining([...new Set(summary.tags)]));
      }
    }
  });

  it('tags every status mentioned in clause text and surfaces all statuses in IR positions', () => {
    const actionStatuses = new Set<string>();
    const conditionStatuses = new Set<string>();
    for (const ir of corpus.allIrs) {
      for (const clause of ir.clauses) {
        for (const st of extractStatuses(clause.text)) {
          expect(clause.tags, `${clause.id} missing tag for ${st}`).toContain(st);
        }
        for (const action of clause.actions) {
          if (action.type === 'applyStatus') actionStatuses.add(action.status);
          if (action.type === 'removeStatus' && action.statuses) for (const st of action.statuses) actionStatuses.add(st);
        }
        for (const cond of clause.conditions) {
          if ('status' in cond && typeof cond.status === 'string') conditionStatuses.add(cond.status);
        }
      }
    }
    for (const id of STATUS_IDS) {
      expect(actionStatuses.has(id) || conditionStatuses.has(id), `status ${id} never appears in IR status positions`).toBe(true);
    }
  });
});

describe('status coverage fixtures', () => {
  it('includes every status in MODELED_STATUSES and statusesFromList', () => {
    expect(STATUS_IDS.length).toBeGreaterThan(0);
    expect(MODELED_STATUSES.size).toBe(STATUS_IDS.length);
    for (const id of STATUS_IDS) {
      expect(MODELED_STATUSES.has(id as SimStatus)).toBe(true);
      expect(normalizeStatusId(id)).toBe(id);
    }
    const allNames = STATUS_IDS.map((id) => id.charAt(0).toUpperCase() + id.slice(1)).join(', ');
    const parsed = statusesFromList(allNames);
    expect(new Set(parsed)).toEqual(new Set<StatusId>(STATUS_IDS));
    expect(parsed).toHaveLength(STATUS_IDS.length);
  });

  it('does not drop statuses from Stasis, Red Hot Kiss, Delirium or Acid Breath', () => {
    const stasis = analyzeTrait(traitByName('Stasis'));
    expect(stasis).toMatchObject({ modeled: true, tier: 'exact' });
    expect(stasis.attackAppliesStatuses).toContain('confused');
    expect(stasis.ir!.clauses[0]!.actions.some((a) => a.type === 'applyStatus' && a.status === 'confused')).toBe(true);
    expect(stasis.ir!.clauses[0]!.actions.some((a) => a.type === 'modifyRule' && a.rule === 'attackDamage')).toBe(true);
    expect(stasis.tags).toContain('confused');

    const redHotKiss = analyzeTrait(traitByName('Red Hot Kiss'));
    expect(redHotKiss.tier).toBe('exact');
    expect(redHotKiss.periodicEnemyStatuses).toEqual(expect.arrayContaining([
      { status: 'burning', chance: 0.5 },
      { status: 'confused', chance: 0.5 },
    ]));
    expect(redHotKiss.ir!.clauses[0]!.actions).toHaveLength(2);
    expect(redHotKiss.ir!.clauses[0]!.actions.filter((a) => a.type === 'applyStatus')
      .map((a) => (a as Extract<typeof a, { type: 'applyStatus' }>).status)).toEqual(expect.arrayContaining(['burning', 'confused']));

    const delirium = analyzeSpell(spellByName('Delirium'));
    expect(delirium).toMatchObject({ modeled: true, tier: 'exact' });
    expect(delirium.applies).toEqual(expect.arrayContaining(['confused', 'blind', 'berserk', 'savage']));
    expect(delirium.ir!.clauses[0]!.actions.filter((a) => a.type === 'applyStatus')
      .map((a) => (a as Extract<typeof a, { type: 'applyStatus' }>).status).sort()).toEqual(['berserk', 'blind', 'confused', 'savage']);
    expect(delirium.tags).toEqual(expect.arrayContaining(['confused', 'blind', 'berserk', 'savage']));

    const acidBreath = analyzeSpell(spellByName('Acid Breath'));
    expect(acidBreath.applies).toEqual(expect.arrayContaining(['poisoned', 'burning']));
    expect(acidBreath.ir!.clauses[0]!.actions.filter((a) => a.type === 'applyStatus')).toHaveLength(2);
  });
});

describe('dodge, confusion and rank-scaling fixtures', () => {
  it('models dodge traits with structured IR', () => {
    const agility = analyzeTrait(traitByName('Agility Aura'));
    expect(agility).toMatchObject({ modeled: true, tier: 'approx' });
    expect(agility.assumptionIds).toContain('dodge.stacking');
    expect(agility.ir!.clauses[0]!.actions.find((a) => a.type === 'modifyDodge'))
      .toMatchObject({ type: 'modifyDodge', mode: 'flat', value: 0.4, scope: 'allies' });

    const poof = analyzeTrait(traitByName('Poof!'));
    expect(poof.modeled).toBe(true);
    expect(poof.ir!.clauses).toHaveLength(2);
    expect(poof.ir!.clauses[0]!.actions.find((a) => a.type === 'modifyCrit'))
      .toMatchObject({ type: 'modifyCrit', stat: 'chance', mode: 'set', value: 1 });
    expect(poof.ir!.clauses[0]!.actions.find((a) => a.type === 'modifyDodge'))
      .toMatchObject({ type: 'modifyDodge', value: 0.9, independent: true });
    expect(poof.ir!.clauses[1]).toMatchObject({ trigger: 'after_damage_taken' });
    expect(poof.ir!.clauses[1]!.actions[0]).toMatchObject({ type: 'moveTimeline', to: 'bottom' });

    const bob = analyzeTrait(traitByName('Bob and Weave'));
    expect(bob.modeled).toBe(true);
    expect(bob.ir!.clauses[0]!.actions.find((a) => a.type === 'modifyDodge'))
      .toMatchObject({ type: 'modifyDodge', value: 0.25, independent: true, scope: 'allies' });
    expect(bob.ir!.clauses[0]!.conditions.some((c) => c.type === 'perStack' && /buff/i.test(c.per ?? ''))).toBe(true);
    expect(bob.ir!.clauses[0]!.scaling?.per).toBe('buff');
    expect(bob.ir!.clauses[0]!.assumptionIds).toContain('dodge.stacking');

    const brawler = analyzeTrait(traitByName('Drunken Brawler'));
    expect(brawler.tier).toBe('exact');
    expect(brawler.ir!.clauses[0]).toMatchObject({ trigger: 'after_dodged' });
    expect(brawler.ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'extraAttack', kind: 'retaliate', multiplier: 0.4 });
    expect(brawler.tags).toContain('counter');

    const chase = analyzeTrait(traitByName('Chase Down'));
    expect(chase).toMatchObject({ modeled: true, tier: 'exact' });
    expect(chase.ir!.clauses).toHaveLength(2);
    expect(chase.ir!.clauses[0]).toMatchObject({ trigger: 'after_attack' });
    expect(chase.ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'applyStatus', status: 'bleeding' });
    expect(chase.ir!.clauses[1]!.conditions).toContainEqual({ type: 'targetHasStatus', status: 'bleeding' });
    expect(chase.ir!.clauses[1]!.actions[0]).toMatchObject({ type: 'modifyDodge', mode: 'set', value: 0 });
    expect(chase.tags).toEqual(expect.arrayContaining(['bleeding', 'dodge']));
  });

  it('models confusion traits and the Confusion spell with full status lists and triggers', () => {
    const brainBash = analyzeTrait(traitByName('Brain Bash'));
    expect(brainBash.tier).toBe('exact');
    expect(brainBash.ir!.clauses[0]!.trigger).toBe('after_attack');
    const bbStatuses = brainBash.ir!.clauses[0]!.actions.filter((a) => a.type === 'applyStatus');
    expect(bbStatuses).toHaveLength(2);
    expect(bbStatuses[0]).toMatchObject({ status: 'confused', chance: 1 });
    expect(bbStatuses[1]).toMatchObject({ status: 'confused', chance: 0.5 });
    expect(bbStatuses[1]!.targetOverride).toMatchObject({ kind: 'adjacentEnemies', of: 'target' });

    const bigBrained = analyzeTrait(traitByName('Big Brained'));
    expect(bigBrained).toMatchObject({ modeled: true, tier: 'exact' });
    expect(bigBrained.ir!.clauses[0]!.actions[0])
      .toMatchObject({ type: 'modifyRule', rule: 'statusImmunity', status: 'confused', scope: 'allies' });
    expect(bigBrained.tags).toContain('confused');

    const oulala = analyzeTrait(traitByName('Oulala'));
    expect(oulala.modeled).toBe(true);
    expect(oulala.ir!.clauses[0]!.conditions).toContainEqual({ type: 'targetHasStatus', status: 'confused' });
    expect(oulala.ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'modifyRule', rule: 'damageDealt', value: 1.5, scope: 'enemies' });
    expect(oulala.tags).toContain('confused');

    const brainZap = analyzeTrait(traitByName('Brain Zap'));
    expect(brainZap.tier).toBe('exact');
    expect(brainZap.ir!.clauses[0]).toMatchObject({ trigger: 'after_enemy_dodge' });
    expect(brainZap.ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'applyStatus', status: 'confused' });

    const siren = analyzeTrait(traitByName('Siren Charms'));
    expect(siren.ir!.clauses[0]!.trigger).toBe('battle_start');
    expect(siren.ir!.clauses[0]!.target).toMatchObject({ kind: 'allEnemies', count: 3, select: 'random' });
    expect(siren.ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'applyStatus', status: 'confused' });

    const cockatrices = analyzeTrait(traitByName('Master of Cockatrices'));
    expect(cockatrices.ir!.clauses[0]!.conditions).toContainEqual({ type: 'allRace', race: 'Cockatrice' });
    expect(cockatrices.ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'applyStatus', status: 'confused' });

    const skreee = analyzeTrait(traitByName('SKREEE!!'));
    expect(skreee.ir!.clauses[0]!.trigger).toBe('turn_start');
    expect(skreee.ir!.clauses[0]!.actions[0]).toMatchObject({
      type: 'applyStatus', status: 'confused', chance: 0.2, targetOverride: { kind: 'triggerSubject' },
    });

    const soup = analyzeTrait(traitByName('Soup-ffleyed'));
    expect(soup.ir!.clauses).toHaveLength(2);
    expect(soup.ir!.clauses[0]).toMatchObject({ trigger: 'battle_start' });
    expect(soup.ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'applyStatus', status: 'proficient' });
    expect(soup.ir!.clauses[1]).toMatchObject({ trigger: 'after_attacked' });
    expect(soup.ir!.clauses[1]!.actions[0]).toMatchObject({ type: 'applyStatus', status: 'confused', targetOverride: { kind: 'attacker' } });

    const confusionSpell = analyzeSpell(spellByName('Confusion'));
    expect(confusionSpell).toMatchObject({ modeled: true, applies: ['confused'] });
    expect(confusionSpell.ir!.clauses[0]).toMatchObject({ trigger: 'activated' });
    expect(confusionSpell.ir!.clauses[0]!.actions[0]).toMatchObject({
      type: 'applyStatus', status: 'confused', chance: 0.5, targetOverride: { kind: 'allEnemies' },
    });
  });

  it('models confusion perks including rank scaling and multi-status clauses', () => {
    const bafflement = perkByName('Bafflement');
    const b1 = analyzePerk(bafflement, 1);
    expect(b1.modeled).toBe(true);
    for (const [rank, count] of [[1, 1], [4, 4], [10, 6]] as const) {
      const model = analyzePerk(bafflement, rank);
      expect(model.ir!.clauses[0]!.target, `rank ${rank}`).toMatchObject({ kind: 'allEnemies', count, select: 'random' });
    }
    expect(b1.assumptionIds).toContain('parser.rank_scaling');
    expect(b1.ir!.clauses[0]!.scaling?.per).toBe('rank');
    expect(b1.ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'applyStatus', status: 'confused' });
    expect(b1.ir!.rank).toBe(1);

    const massHysteria = analyzePerk(perkByName('Mass Hysteria'), 1);
    expect(massHysteria).toMatchObject({ modeled: true, tier: 'exact' });
    expect(massHysteria.ir!.clauses[0]!.actions.map((a) => (a.type === 'applyStatus' ? a.status : '')))
      .toEqual(expect.arrayContaining(['blind', 'confused']));

    const hex = analyzePerk(perkByName('Hex'), 10);
    expect(hex.modeled).toBe(true);
    expect(hex.assumptionIds).toEqual(expect.arrayContaining(['parser.rank_scaling', 'parser.partial_text']));
    expect(hex.ir!.clauses[0]!.chance).toBeCloseTo(0.5, 5);
    expect(hex.ir!.clauses[0]!.conditions).toContainEqual({ type: 'targetHasStatus', status: 'confused' });
    expect(analyzePerk(perkByName('Hex'), 2).ir!.clauses[0]!.chance).toBeCloseTo(0.1, 5);

    const mumbo = analyzePerk(perkByName('Mumbo Jumbo'), 4);
    expect(mumbo.modeled).toBe(true);
    expect(mumbo.ir!.clauses[0]!.chance).toBeCloseTo(0.2, 5);
    expect(mumbo.ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'applyRandomStatus', pool: 'debuff' });

    const perplex = analyzePerk(perkByName('Perplex'), 10);
    expect(perplex.modeled).toBe(true);
    expect(perplex.ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'applyStatus', status: 'confused', chance: 0.1 });
    expect(analyzePerk(perkByName('Perplex'), 30).ir!.clauses[0]!.actions[0]).toMatchObject({ chance: 0.25 });

    const mock = analyzePerk(perkByName('Mock'), 1);
    expect(mock.modeled).toBe(true);
    expect(mock.ir!.clauses[0]).toMatchObject({ trigger: 'after_cast' });
    expect(mock.ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'applyStatus', status: 'confused', chance: 0.25 });

    const celerity = analyzePerk(perkByName('Celerity'), 1);
    expect(celerity.tier).toBe('exact');
    expect(celerity.ir!.clauses[0]).toMatchObject({ trigger: 'after_dodged' });
    expect(celerity.ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'attack' });
  });

  it('scales perk numeric values per rank with Maximum Bonus caps and scaling metadata', () => {
    const hot = perkByName('Hot Streak');
    const h1 = analyzePerk(hot, 1);
    const h25 = analyzePerk(hot, 25);
    expect(analyzePerk(hot, 10).ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'modifyRule', rule: 'statusPotency', value: 0.2 });
    expect(h1.ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'modifyRule', rule: 'statusPotency', value: 0.02 });
    expect(h25.ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'modifyRule', rule: 'statusPotency', value: 0.5 });
    expect(h25.hotStreakPct).toBeCloseTo(0.5, 5);
    expect(h1.assumptionIds).toContain('parser.rank_scaling');
    expect(h1.ir!.clauses[0]!.scaling).toMatchObject({ per: 'rank', amount: 0.02 });
    expect(h1.ir!.clauses[0]!.meta?.rankScaling).toMatchObject({ percentPerRank: 0.02, maxPercent: 0.5, effectivePercent: 0.02 });

    const burnOut = perkByName('Burn Out');
    expect(analyzePerk(burnOut, 1).ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'dealDamage', additional: true });
    expect(analyzePerk(burnOut, 20).burnOutPct).toBeCloseTo(0.2, 5);
    expect(analyzePerk(burnOut, 50).burnOutPct).toBeCloseTo(0.2, 5);

    const immolation = perkByName('Immolation');
    expect(analyzePerk(immolation, 10).immolationPct).toBeCloseTo(0.5, 5);
    expect(analyzePerk(immolation, 20).immolationPct).toBeCloseTo(1, 5);
    expect(analyzePerk(immolation, 50).immolationPct).toBeCloseTo(1, 5);
    expect(analyzePerk(immolation, 10).ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'modifyRule', rule: 'spellPotency', value: 0.5 });

    const conflagration = analyzePerk(perkByName('Conflagration'), 30);
    expect(conflagration.conflagrationPct).toBeCloseTo(1, 5);
    expect(conflagration.ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'dealDamage', damageKind: 'indirect' });
    expect(conflagration.ir!.clauses[0]!.actions[0]).toMatchObject({ targetOverride: { kind: 'randomEnemy' } });

    const unity = perkByName('Unity');
    expect(analyzePerk(unity, 4).dealtPct.attack).toBeCloseTo(0.1, 5);
    expect(analyzePerk(unity, 20).dealtPct.attack).toBeCloseTo(0.2, 5);
    expect(analyzePerk(unity, 4).ir!.clauses[0]!.scaling?.per).toBe('ally');

    const hybridization = perkByName('Hybridization');
    expect(analyzePerk(hybridization, 5).statPct.attack).toBeCloseTo(0.05, 5);
    expect(analyzePerk(hybridization, 5).ir!.clauses[0]!.scaling?.per).toBe('ally');
  });
});

describe('relic rank passives, artifact mods and gem properties', () => {
  it('models every Prime & Ventus rank with structured IR and coverage', () => {
    const prime = relicByName('Prime & Ventus');
    const byRank = new Map(prime.ranks.map((r) => [r.rank, r]));
    const r10 = parseRelicRankLineIR(prime, byRank.get(10)!);
    expect(r10.clauses[0]).toMatchObject({ tier: 'exact', trigger: 'battle_start' });
    expect(r10.clauses[0]!.actions[0]).toMatchObject({ type: 'applyStatus', status: 'agile' });

    const r20 = parseRelicRankLineIR(prime, byRank.get(20)!);
    expect(r20.clauses[0]!.tier).toBe('approx');
    expect(r20.clauses[0]!.assumptionIds).toContain('dodge.stacking');
    expect(r20.clauses[0]!.actions[0]).toMatchObject({ type: 'modifyDodge', value: 0.25, independent: true, scope: 'self' });

    const r80 = parseRelicRankLineIR(prime, byRank.get(80)!);
    expect(r80.clauses[0]!.trigger).toBe('after_dodged');
    expect(r80.clauses[0]!.meta?.alternateTriggers).toEqual(['after_critical']);
    expect(r80.clauses[0]!.actions[0]).toMatchObject({ type: 'attack', hits: 2, multiplier: 0.5, targetOverride: { kind: 'primaryTarget' } });

    const r100 = parseRelicRankLineIR(prime, byRank.get(100)!);
    expect(r100.clauses[0]!.actions[0]).toMatchObject({ type: 'modifyRule', rule: 'damageDealt', value: 0.03 });
    expect(r100.clauses[0]!.scaling?.formula).toMatch(/per attack\/cast/i);

    const model = analyzeRelic(prime, 100);
    expect(model).toMatchObject({ modeled: true, statBonus: 'speed' });
    expect(model.ir!.clauses).toHaveLength(10);
    expect(model.coverage).toMatchObject({ totalClauses: 10, exact: 4, approx: 6, unmodeled: 0 });
    expect(model.coverage!.clauses.map((c) => c.tier)).toEqual(['exact', 'approx', 'exact', 'approx', 'exact', 'approx', 'approx', 'approx', 'approx', 'exact']);
  });

  it('models every Starwrath rank passive', () => {
    const star = relicByName('Starwrath');
    const lines = star.ranks.map((r) => parseRelicRankLineIR(star, r));
    expect(lines).toHaveLength(10);
    for (const ir of lines) {
      expect(ir.sourceKind).toBe('relic-rank');
      expect(ir.clauses).toHaveLength(1);
      expect(ir.clauses[0]!.tier).not.toBe('unmodeled');
      expect(missingAssumptionIds(ir.clauses[0]!.assumptionIds)).toEqual([]);
    }
    const byRank = new Map(star.ranks.map((r) => [r.rank, r]));
    const clauseAt = (rank: number) => parseRelicRankLineIR(star, byRank.get(rank)!).clauses[0]!;

    const c10 = clauseAt(10);
    expect(c10).toMatchObject({ tier: 'exact', trigger: 'after_defend' });
    expect(c10.actions[0]).toMatchObject({ type: 'applyStatus', status: 'confused', targetOverride: { kind: 'randomEnemy' } });
    const c20 = clauseAt(20);
    expect(c20.conditions).toContainEqual({ type: 'isDefending', source: 'self' });
    expect(c20.actions[0]).toMatchObject({ type: 'modifyRule', rule: 'statLoss', mode: 'set', value: 0 });
    const c30 = clauseAt(30);
    expect(c30.conditions).toContainEqual({ type: 'targetHasStatus', status: 'confused' });
    expect(c30.chance).toBe(0.5);
    expect(c30.actions[0]).toMatchObject({ type: 'modifyRule', rule: 'statGain' });
    const c40 = clauseAt(40);
    expect(c40.target).toMatchObject({ kind: 'statusFiltered', statuses: ['confused'], side: 'enemy', count: 1, select: 'random' });
    expect(c40.actions[0]).toMatchObject({ type: 'attack' });
    expect(clauseAt(50).actions[0]).toMatchObject({ type: 'modifyRule', rule: 'statusChance', value: 0.2, status: 'confused', scope: 'enemies', stacking: 'independent' });
    const c60 = clauseAt(60);
    expect(c60.conditions).toContainEqual({ type: 'isDefending', source: 'self' });
    expect(c60.actions[0]).toMatchObject({ type: 'modifyRule', rule: 'statusChance', value: 0.5, status: 'confused', scope: 'enemies' });
    const c70 = clauseAt(70);
    expect(c70.trigger).toBe('after_heal');
    expect(c70.conditions).toContainEqual({ type: 'targetHasStatus', status: 'confused' });
    expect(c70.chance).toBe(0.5);
    expect(c70.actions[0]).toMatchObject({ type: 'dealDamage' });
    const c80 = clauseAt(80);
    expect(c80.trigger).toBe('after_attack_damage');
    expect(c80.conditions).toContainEqual({ type: 'targetHasStatus', status: 'confused' });
    expect(c80.actions[0]).toMatchObject({ type: 'attack' });
    const c90 = clauseAt(90);
    expect(c90.conditions).toContainEqual({ type: 'isDefending', source: 'self' });
    expect(c90.actions[0]).toMatchObject({ type: 'avoidDamage', kind: 'any', mode: 'chance', chance: 0.1 });
    const c100 = clauseAt(100);
    expect(c100.tier).toBe('approx');
    expect(c100.actions[0]).toMatchObject({ type: 'applyStatus', status: 'confused', chance: 0.1 });

    const model = analyzeRelic(star, 100);
    expect(model).toMatchObject({ modeled: true, statBonus: 'defense', tier: 'approx' });
    expect(model.ir!.clauses).toHaveLength(10);
    expect(model.coverage).toMatchObject({ totalClauses: 10, exact: 6, approx: 4, unmodeled: 0 });
    expect(model.tags).toEqual(expect.arrayContaining(['confused', 'status', 'avoidance', 'healing']));
  });

  it('models all artifact mods with IR and legacy fields', () => {
    expect(data.artifactMods.length).toBeGreaterThan(0);
    for (const mod of data.artifactMods) {
      const model = analyzeArtifactMod(mod);
      expect(model.modeled, mod.id).toBe(true);
      expect(model.ir!.sourceKind).toBe('artifact-mod');
      expect(model.ir!.clauses).toHaveLength(1);
      expect(model.ir!.clauses[0]!.actions.some((a) => a.type !== 'doNothing'), mod.id).toBe(true);
      expect(model.coverage!.tier).not.toBe('unmodeled');
      expect(missingAssumptionIds(model.assumptionIds ?? [])).toEqual([]);
      const actionType = model.ir!.clauses[0]!.actions[0]!.type;
      if (mod.category === 'stat') {
        expect(actionType).toBe('modifyStats');
        expect(Object.keys(model.statPct).length).toBeGreaterThan(0);
      } else if (mod.category === 'spell') {
        expect(actionType).toBe('castSpell');
      } else if (mod.category === 'trait') {
        expect(actionType).toBe('grantTrait');
      }
      if (/ On Damage$/.test(mod.name)) {
        const clause = model.ir!.clauses[0]!;
        expect(clause.trigger).toBe('after_damage_dealt');
        expect(clause.actions[0]!.type).toBe('applyStatus');
        expect(clause.actions[0]!.chance).toBe(0.25);
        expect(clause.assumptionIds).toContain('parser.unstated_chance');
      }
    }
    const modByName = (name: string) => analyzeArtifactMod(data.artifactMods.find((m) => m.name === name)!);
    expect(modByName('Attack Damage').dealtPct.attack).toBeCloseTo(0.2, 5);
    expect(modByName('Spell Potency').dealtPct.spell).toBeCloseTo(0.2, 5);
    expect(modByName('Damage Reduction').takenLessPct).toBeCloseTo(0.15, 5);
    expect(modByName('Chaos Strength').classStrengthPct).toBeCloseTo(0.25, 5);
    expect(modByName('Dodge Chance').ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'modifyDodge', value: 0.1 });
    expect(modByName('Critical Chance').ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'modifyCrit', stat: 'chance', value: 0.1 });
    expect(analyzeArtifactMod(data.artifactMods.find((m) => m.id === 'artmod:confusedondamage')!).ir!.clauses[0]!.actions[0])
      .toMatchObject({ type: 'applyStatus', status: 'confused', chance: 0.25 });
    expect(analyzeArtifactMod(data.artifactMods.find((m) => m.id === 'artmod:burningondamage')!).ir!.clauses[0]!.actions[0])
      .toMatchObject({ type: 'applyStatus', status: 'burning' });
  });

  it('models all gem properties with IR, trigger props and legacy fields', () => {
    expect(data.gemProps.length).toBeGreaterThan(0);
    for (const prop of data.gemProps) {
      const model = analyzeGemProp(prop);
      expect(model.modeled, prop.id).toBe(true);
      expect(model.ir!.sourceKind).toBe('gem-prop');
      expect(model.ir!.clauses).toHaveLength(1);
      expect(model.ir!.clauses[0]!.actions.some((a) => a.type !== 'doNothing'), prop.id).toBe(true);
      expect(model.coverage!.modeled).toBe(true);
      expect(missingAssumptionIds(model.assumptionIds ?? [])).toEqual([]);
    }
    const byId = (id: string) => analyzeGemProp(data.gemProps.find((p) => p.id === id)!);
    expect(byId('gemprop:increaseddamage').damagePct).toBeCloseTo(0.35, 8);
    expect(byId('gemprop:increaseddamage').ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'modifyRule', rule: 'damageDealt', value: 0.35 });
    expect(byId('gemprop:defensepenetration').defensePenPct).toBe(0.01);
    expect(byId('gemprop:castsonextraenemy').extraTarget).toBe(true);
    expect(byId('gemprop:swapchaos').classSwap).toBe('Chaos');

    const actionChecks: [string, Partial<EffectAction>][] = [
      ['gemprop:castonattack', { type: 'castSpell', chance: 0.01 }],
      ['gemprop:caststwice', { type: 'extraCast', chance: 0.58 }],
      ['gemprop:attackafter', { type: 'attack', chance: 0.01 }],
      ['gemprop:defendafter', { type: 'defend', chance: 0.01 }],
      ['gemprop:provokeafter', { type: 'provoke', chance: 0.01 }],
      ['gemprop:increasedhealing', { type: 'modifyRule', rule: 'healingDone', value: 0.35 }],
      ['gemprop:duration', { type: 'modifyRule', rule: 'statusDuration', value: 1 }],
      ['gemprop:morecharges', { type: 'modifyCharges' }],
      ['gemprop:statpotency', { type: 'modifyRule', rule: 'statGain', value: 0.35 }],
    ];
    for (const [id, expected] of actionChecks) {
      expect(byId(id).ir!.clauses[0]!.actions[0], id).toMatchObject(expected);
    }
    for (const [id, trigger] of [
      ['gemprop:castonattack', 'after_attack'], ['gemprop:castondefend', 'after_defend'],
      ['gemprop:castonheal', 'after_heal'], ['gemprop:castonprovoke', 'after_provoke'],
    ] as const) {
      expect(byId(id).ir!.clauses[0]!.trigger, id).toBe(trigger);
    }
    for (const [id, stat] of [
      ['gemprop:potencyattack', 'attack'], ['gemprop:potencyhealth', 'health'],
      ['gemprop:potencydefense', 'defense'], ['gemprop:potencyspeed', 'speed'],
    ] as const) {
      expect(byId(id).ir!.clauses[0]!.actions[0], id).toMatchObject({ type: 'modifyRule', rule: 'spellPotency', stat, value: 0.01 });
      expect(byId(id).tier, id).toBe('approx');
    }
    for (const id of ['gemprop:cascading', 'gemprop:shared', 'gemprop:magnetic', 'gemprop:singular']) {
      expect(byId(id).ir!.clauses[0]!.tier, id).toBe('approx');
      expect(byId(id).ir!.clauses[0]!.assumptionIds.length, id).toBeGreaterThan(0);
    }
    // Gem property magnitudes scale with the socketed gem's tier (default tier 1 stays the printed base).
    const at15 = (id: string) => analyzeGemProp(data.gemProps.find((p) => p.id === id)!, 15);
    const action0 = (model: ReturnType<typeof analyzeGemProp>) => model.ir!.clauses[0]!.actions[0] as { value?: number; chance?: number };
    expect(action0(byId('gemprop:increaseddamage')).value).toBeCloseTo(0.35, 8);
    expect(action0(at15('gemprop:increaseddamage')).value).toBeCloseTo(1.05, 8);
    expect(action0(byId('gemprop:castonattack')).chance).toBeCloseTo(0.01, 8);
    expect(action0(at15('gemprop:castonattack')).chance).toBeCloseTo(0.15, 8);
    expect(action0(byId('gemprop:caststwice')).chance).toBeCloseTo(0.58, 8);
    expect(action0(at15('gemprop:caststwice')).chance).toBeCloseTo(1, 8);
    expect(action0(byId('gemprop:increasedhealing')).value).toBeCloseTo(0.35, 8);
    expect(action0(at15('gemprop:increasedhealing')).value).toBeCloseTo(1.05, 8);
    expect(action0(at15('gemprop:duration')).value).toBe(15);
    expect(action0(byId('gemprop:statpotency')).value).toBeCloseTo(0.35, 8);
    expect(action0(at15('gemprop:statpotency')).value).toBeCloseTo(1.05, 8);
    expect(action0(at15('gemprop:potencyattack')).value).toBeCloseTo(0.15, 8);
    // Pass 3: Generous/Magnetic/Singular/Cascading are potency mechanics, not targeting/recast flags.
    for (const [id, category] of [
      ['gemprop:shared', 'gem-generous'], ['gemprop:magnetic', 'gem-magnetic'],
      ['gemprop:singular', 'gem-singular'], ['gemprop:cascading', 'gem-cascading'],
    ] as const) {
      const clause = byId(id).ir!.clauses[0]!;
      expect(clause.actions[0], id).toMatchObject({ type: 'modifyRule', rule: 'other', limitCategory: category });
      expect(clause.tier, id).toBe('approx');
      expect(clause.assumptionIds.join(' '), id).toMatch(/^gem\./);
    }
  });
});

describe('card tiers, Barrier parsing and legacy model compatibility', () => {
  it('models every card tier through the shared parser and keeps utility tiers unmodeled', () => {
    const totalTiers = data.cards.reduce((sum, c) => sum + c.tiers.length, 0);
    expect(corpus.cardIrs).toHaveLength(totalTiers);
    for (const ir of corpus.cardIrs) {
      expect(ir.sourceKind).toBe('card-tier');
      expect(ir.tags).toContain('card');
    }
    const unmodeledReasons = corpus.cardIrs.flatMap((ir) => ir.clauses.filter((c) => c.tier === 'unmodeled').map((c) => c.unmodeledReason ?? ''));
    expect(unmodeledReasons.length).toBeGreaterThan(0);
    for (const reason of unmodeledReasons) {
      expect(reason).toMatch(/notoriety|glory|currency|loot|spawn|resources|experience/i);
    }

    const abom = cardByFamily('Abomination');
    const t1 = analyzeGenericText('Abomination T1', abom.tiers[0]!.text);
    expect(t1.tier).toBe('exact');
    expect(t1.ir!.clauses[0]!.conditions).toContainEqual({ type: 'targetHasStatus', status: 'vulnerable' });
    expect(t1.ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'modifyRule', rule: 'damageTaken', value: 0.15, scope: 'enemies' });
    const t2 = analyzeGenericText('Abomination T2', abom.tiers[1]!.text);
    expect(t2.tier).toBe('approx');
    expect(t2.ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'modifyDodge', value: -0.1, scope: 'enemies' });
    expect(t2.ir!.clauses[0]!.conditions).toContainEqual({ type: 'targetHasStatus', status: 'vulnerable' });
    const t3 = analyzeGenericText('Abomination T3', abom.tiers[2]!.text);
    expect(t3.tier).toBe('exact');
    expect(t3.ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'modifyRule', rule: 'healingReceived', value: -0.35, scope: 'enemies' });

    const angel = analyzeGenericText('Angel T1', cardByFamily('Angel').tiers[0]!.text);
    expect(angel.tier).toBe('exact');
    expect(angel.ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'modifyRule', rule: 'damageDealt', value: 0.1, klass: 'Life', scope: 'allies' });
    const maniac = analyzeGenericText('Maniac T1', cardByFamily('Maniac').tiers[0]!.text);
    expect(maniac.ir!.clauses[0]!.conditions).toContainEqual({ type: 'actionState', state: 'dead', source: 'ally' });
    expect(maniac.ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'modifyRule', rule: 'damageDealt', value: 0.35, scope: 'allies' });
    const automat = analyzeGenericText('Automaton T1', cardByFamily('Automaton').tiers[0]!.text);
    expect(automat.ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'modifyRule', rule: 'damageDealt', value: 0.15, scope: 'allies' });
    const fiend = analyzeGenericText('Fiend T1', cardByFamily('Fiend').tiers[0]!.text);
    expect(fiend.modeled).toBe(true);
    expect(fiend.ir!.clauses[0]!.conditions).toContainEqual({ type: 'hasStatus', status: 'berserk', source: 'ally' });
    expect(fiend.ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'modifyRule', rule: 'damageDealt', value: 0.15, scope: 'allies' });

    const amaranth = analyzeGenericText('Amaranth', 'Your creatures have 5% more defense.');
    expect(amaranth.modeled).toBe(true);
    expect(amaranth.passive.dealtPct.attack).toBe(0);
    expect(amaranth.ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'modifyStats', operation: 'add', stats: ['defense'], amount: 0.05, mode: 'percent' });

    const utility = analyzeGenericText('Alemental T1', cardByFamily('Alemental').tiers[0]!.text);
    expect(utility).toMatchObject({ modeled: false, tier: 'unmodeled' });
  });

  it('parses Barrier absorption wording as grantBarrier, never as spell damage', () => {
    for (const name of ['Divine Aegis', 'Holy Armor', 'Holy Bulwark', 'Mental Barrier', 'Corpse Shield']) {
      const model = analyzeSpell(spellByName(name));
      const actions = model.ir!.clauses.flatMap((clause) => clause.actions);
      expect(actions.some((a) => a.type === 'dealDamage'), `${name} should not deal damage`).toBe(false);
      expect(actions.some((a) => a.type === 'grantBarrier'), `${name} should grant Barrier`).toBe(true);
      expect(model.damage, `${name} legacy damage`).toBeNull();
    }
    const bloodShield = analyzeSpell(spellByName('Blood Shield'));
    expect(bloodShield.damage?.tier.key).toBe('large');
    expect(bloodShield.ir!.clauses.flatMap((c) => c.actions).some((a) => a.type === 'dealDamage')).toBe(true);
  });

  it('keeps legacy fields populated while exposing IR and coverage helpers', () => {
    const fireball = analyzeSpell(spellByName('Fireball'));
    expect(fireball.damage?.tier.key).toBe('moderate');
    expect(fireball.applies).toContain('burning');
    expect(fireball.modeled).toBe(true);
    expect(fireball.ir!.clauses[0]!.actions.some((a) => a.type === 'applyStatus' && a.status === 'burning')).toBe(true);

    const inferno = analyzeSpell(spellByName('Inferno'));
    expect(inferno.extendBurning).toBe(1);
    expect(inferno.boostBurningPotency).toBe(1);
    expect(inferno.ir!.clauses[0]!.actions.some((a) => a.type === 'modifyRule' && a.rule === 'statusDuration')).toBe(true);

    const ashes = analyzeTrait(traitByName('Ashes to Ashes'));
    expect(ashes.ashesToAshes).toBe(true);
    expect(ashes.ir!.clauses).toHaveLength(2);
    expect(ashes.ir!.clauses[0]).toMatchObject({ trigger: 'after_attack' });
    expect(ashes.ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'applyStatus', status: 'burning' });
    expect(ashes.ir!.clauses[1]!.conditions).toContainEqual({ type: 'targetHasStatus', status: 'burning' });

    const inFlames = analyzeTrait(traitByName('In Flames'));
    expect(inFlames.startAlliesStatuses).toContain('burning');
    expect(inFlames.ir!.clauses.some((c) => c.actions.some((a) => a.type === 'modifyRule' && a.limitCategory === 'burning-heals'))).toBe(true);

    const relic = analyzeRelic(relicByName('Prime & Ventus'), 100);
    expect(relic.statBonus).toBe('speed');
    expect(relic.rules.some((r) => /0\.1%\/rank|10\.0% speed/.test(r))).toBe(true);
    expect(relic.unmodeledParts).toEqual([]);
    expect(relic.modeled).toBe(true);

    const traitModel = analyzeTrait(traitByName('Stasis'));
    expect(effectTagsOf(traitModel)).toContain('confused');
    expect(modelAssumptionIds(traitModel)).toEqual(traitModel.assumptionIds);
    expect(clauseCountsOf(traitModel)).toEqual({ total: 1, exact: 1, approx: 0, unmodeled: 0 });
    expect(modelIR(traitModel)).toBe(traitModel.ir);

    for (const t of data.traits.slice(0, 150)) {
      const m = analyzeTrait(t);
      expect(m.ir).toBeTruthy();
      expect(m.coverage).toBeTruthy();
      expect(m.tier).toBe(m.coverage!.tier);
    }
  });
});

describe('spell taxonomy facts', () => {
  it('memoizes facts for every spell with valid ids and coverage', () => {
    expect(spells.length).toBeGreaterThan(0);
    for (const spell of spells) {
      const a = spellFacts(spell);
      expect(spellFacts(spell)).toBe(a);
      expect(a.id).toBe(spell.id);
      expect(a.name).toBe(spell.name);
      expect(a.coverage.total).toBeGreaterThan(0);
    }
  });

  it('does not treat Barrier absorption spells as damage and keeps Windcutter as damage', () => {
    for (const name of ['Corpse Shield', 'Divine Aegis', 'Holy Armor', 'Holy Bulwark', 'Mental Barrier']) {
      const f = factsByName(name);
      expect(f.concepts.damage, name).toBe(false);
      expect(f.concepts.barrier, name).toBe(true);
      expect(f.damageTierKey, name).toBeNull();
      expect(f.concepts.buff, name).toBe(true);
    }
    const bloodShield = factsByName('Blood Shield');
    expect(bloodShield.concepts.damage).toBe(true);
    expect(bloodShield.concepts.barrier).toBe(true);
    expect(bloodShield.provenance.barrier).toContain('tag');
    expect(factsByName('Windcutter').concepts.barrier).toBe(false);
    expect(factsByName('Windcutter').concepts.damage).toBe(true);
  });

  it('recognizes special-scaling damage spells and ordinary damage spells', () => {
    const fixtures = ['Mutilate', 'Clawing Shadows', 'Unbound Combustion', 'Volatile Strike', 'Holy Fire', 'Fracture'];
    for (const name of fixtures) {
      const f = factsByName(name);
      expect(f.concepts.damage, name).toBe(true);
      expect(f.specialScaling, name).toBe(true);
      expect(f.concepts['special-scaling'], name).toBe(true);
      expect(f.concepts.special, name).toBe(true);
    }
    for (const [name, tier] of [['Mutilate', 'special'], ['Clawing Shadows', 'moderate'], ['Unbound Combustion', 'small'], ['Holy Fire', 'special']] as const) {
      expect(factsByName(name).damageTierKey, name).toBe(tier);
    }
    expect(factsByName('Fireball')).toMatchObject({ specialScaling: false, damageTierKey: 'moderate' });
    expect(factsByName('Chain Lightning').specialScaling).toBe(false);
  });

  it('distinguishes AoE, single-target and chain damage and derives targeting flags', () => {
    const fireball = factsByName('Fireball');
    expect(fireball).toMatchObject({ concepts: { damage: true, aoe: false, 'single-target': true }, targeting: { singleEnemy: true, allEnemies: false } });
    const blastwave = factsByName('Blastwave');
    expect(blastwave).toMatchObject({ concepts: { damage: true, aoe: true, 'single-target': false }, targeting: { allEnemies: true } });
    const chain = factsByName('Chain Lightning');
    expect(chain).toMatchObject({ concepts: { damage: true, chain: true, aoe: false }, targeting: { allAllies: false } });

    expect(factsByName('Blastwave').targeting.allEnemies).toBe(true);
    expect(factsByName('Holy Bulwark').targeting.allAllies).toBe(true);
    expect(factsByName('Divine Aegis').targeting.self).toBe(true);
    expect(factsByName('Euthanasia').targeting.randomEnemy).toBe(true);
    expect(factsByName('Resurrection').targeting.deadAlly).toBe(true);
    expect(factsByName('Healing').targeting.self).toBe(false);
  });

  it('separates ally heals from harmful heals', () => {
    const healing = factsByName('Healing');
    expect(healing.concepts['ally-heal']).toBe(true);
    expect(healing.concepts['harmful-heal']).toBe(false);
    expect(healing.roles).toContain('heal');

    const illFate = factsByName('Ill Fate');
    expect(illFate.concepts['harmful-heal']).toBe(true);
    expect(illFate.concepts['ally-heal']).toBe(false);
    expect(illFate.targeting.allEnemies).toBe(true);
    expect(factsByName('Party in the Back').concepts['harmful-heal']).toBe(true);
    expect(factsByName('Earthen Embrace').concepts['ally-heal']).toBe(true);
    expect(factsByName('Earthen Embrace').concepts.barrier).toBe(true);
  });

  it('classifies status-based concepts, tag-only status gaps and stat_change spells', () => {
    const fireball = factsByName('Fireball');
    expect(fireball.concepts.debuff).toBe(true);
    expect(fireball.provenance.debuff).toContain('ir');

    const boulder = factsByName('Boulder Crush');
    expect(boulder).toMatchObject({ concepts: { damage: true, debuff: true, control: true, 'hard-control': true } });
    expect(boulder.provenance.debuff).toContain('tag');
    expect(boulder.statusesApplied.map((s) => s.status).sort()).toEqual(['bleeding', 'confused', 'vulnerable', 'weak']);
    expect(boulder.statusesApplied.every((s) => s.sources.includes('tag'))).toBe(true);

    const chaosMastery = factsByName('Chaos Mastery');
    expect(chaosMastery.concepts.buff).toBe(true);
    expect(chaosMastery.provenance.buff).toContain('tag');
    expect(chaosMastery.statusesApplied.some((s) => s.status === 'savage' && s.sources.includes('tag'))).toBe(true);

    const ef5 = factsByName('EF5 Twister');
    expect(ef5.statusesApplied.map((s) => s.status).sort()).toEqual(['scorned', 'silenced', 'snared']);
    expect(ef5.concepts['hard-control']).toBe(true);
    expect(factsByName('Living Cloak')).toMatchObject({ concepts: { buff: true } });
    expect(factsByName('Living Cloak').provenance.buff).toContain('tag');
    expect(factsByName('Divine Aegis').concepts.barrier).toBe(true);
    expect(factsByName('Recharge').concepts.charges).toBe(true);
    expect(factsByName('Energize').concepts.charges).toBe(true);

    let tagOnly = 0;
    for (const spell of spells) {
      const f = spellFacts(spell);
      const hasStats = f.concepts['stat-buff'] || f.concepts['stat-debuff'] || f.concepts['stat-steal'];
      if (!hasStats) continue;
      expect(f.roles).toContain('stats');
      const hasIrProvenance = ['stat-buff', 'stat-debuff', 'stat-steal'].some((c) => f.provenance[c as keyof typeof f.provenance]?.includes('ir'));
      if (!hasIrProvenance && (spell.tags?.verbs ?? []).includes('stat_change')) {
        tagOnly += 1;
        const evidences = [...(f.provenance['stat-buff'] ?? []), ...(f.provenance['stat-debuff'] ?? []), ...(f.provenance['stat-steal'] ?? [])];
        expect(evidences, spell.name).toContain('tag');
      }
    }
    expect(tagOnly).toBeGreaterThan(0);
    expect(factsByName('Chrysalis')).toMatchObject({ concepts: { 'stat-buff': true } });
    expect(factsByName('Chrysalis').provenance['stat-buff']).toContain('tag');
    expect(factsByName('Chrysalis').roles).toEqual(expect.arrayContaining(['stats', 'timeline']));
    expect(factsByName('Muster')).toMatchObject({ concepts: { buff: true, 'stat-buff': true } });
    expect(factsByName('Muster').provenance['stat-buff']).toContain('tag');
    expect(factsByName('Treasonous Mind').concepts['stat-steal']).toBe(true);
    expect(factsByName('Treasonous Mind').provenance['stat-steal']).toContain('tag');

    const statsRoleCount = spells.filter((s) => spellFacts(s).roles.includes('stats')).length;
    const statChangeSpellCount = spells.filter((s) => (s.tags?.verbs ?? []).includes('stat_change')).length;
    expect(statsRoleCount).toBe(statChangeSpellCount);
  });

  it('handles cleanse, dispel, resurrect, kill, timeline, minions and buff copy/steal', () => {
    const savingGrace = factsByName('Saving Grace');
    expect(savingGrace.concepts).toMatchObject({ cleanse: true, dispel: false, damage: false, buff: true });
    const corruption = factsByName('Absolute Corruption');
    expect(corruption.concepts).toMatchObject({ dispel: true, cleanse: false });
    expect(factsByName('Resurrection').concepts.resurrect).toBe(true);
    expect(factsByName('Euthanasia').concepts.kill).toBe(true);
    expect(factsByName('Timely Demise').concepts.timeline).toBe(false);
    expect(factsByName('Avalanche')).toMatchObject({ concepts: { timeline: true, damage: true } });
    expect(factsByName('Ritual of Summoning').concepts.minions).toBe(true);
    expect(factsByName('Ancient Prayer').concepts['copy-buff']).toBe(true);
    expect(factsByName('Charity').concepts['copy-buff']).toBe(true);
    expect(factsByName('Arbitration').concepts['steal-buff']).toBe(true);
    expect(factsByName('Dark Ritual').concepts['steal-buff']).toBe(true);
    expect(factsByName('Epidemic').concepts['copy-buff']).toBe(false);
    expect(factsByName('Spreading Plague').concepts['steal-buff']).toBe(false);
  });

  it('flags cannotCastManually / auto-cast-only spells and classifies ultimate/special kinds', () => {
    for (const name of ['Saving Grace', 'Sacrifice to the Light', 'Blitz Howl', 'Lycanthropy']) {
      const f = factsByName(name);
      expect(f, name).toMatchObject({
        cannotCastManually: true, autoCastOnly: true,
        concepts: expect.objectContaining({ 'cannot-cast-manually': true, 'auto-cast-only': true }),
      });
    }
    expect(factsByName('Fireball')).toMatchObject({ autoCastOnly: false, cannotCastManually: false });

    expect(factsByName('Heat Beam')).toMatchObject({ kind: 'Ultimate', ultimate: true, damageTierKey: 'devastating' });
    expect(factsByName('Heat Beam').concepts).toMatchObject({ ultimate: true, special: true });
    expect(factsByName('Living Armor')).toMatchObject({ kind: 'Arsenal', ultimate: false });
    expect(factsByName('Living Armor').concepts).toMatchObject({ special: true, barrier: true });
    expect(factsByName('Amber Ale')).toMatchObject({ kind: 'Booze' });
    expect(factsByName('Amber Ale').concepts.special).toBe(true);
    const ultimateSpells = spells.filter((s) => spellFacts(s).concepts.ultimate);
    expect(ultimateSpells.length).toBeGreaterThan(0);
    for (const spell of ultimateSpells) expect(spellFacts(spell).concepts.special, spell.name).toBe(true);
  });

  it('computes charges bands, coverage, source kinds and aggregate concept counts', () => {
    expect(factsByName('Holy Armor').chargesBand).toBe('low');
    expect(factsByName('Fireball').chargesBand).toBe('mid');
    expect(factsByName('Divine Aegis').chargesBand).toBe('high');
    expect(factsByName('Fireball').coverage.tier).toBe('exact');
    expect(factsByName('Divine Aegis').coverage.tier).toBe('approx');
    expect(factsByName('Lycanthropy').coverage.hasUnmodeled).toBe(true);

    expect(factsByName('Fireball').sourceKinds).toContain('godShop');
    expect(factsByName('Absolute Corruption').sourceKinds).toContain('godShop');
    const inscriptionSpell = spells.find((s) => (s.acquisition ?? []).some((c) => c.kind === 'inscription'));
    expect(inscriptionSpell).toBeTruthy();
    expect(spellFacts(inscriptionSpell!).sourceKinds).toContain('inscription');
    expect(factsByName('Healing').sourceKinds.length).toBeGreaterThan(0);

    const counts: Record<string, number> = {};
    for (const spell of spells) {
      const f = spellFacts(spell);
      for (const c of SPELL_CONCEPTS) if (f.concepts[c]) counts[c] = (counts[c] ?? 0) + 1;
    }
    for (const concept of ['damage', 'barrier', 'resurrect', 'minions', 'timeline', 'charges', 'stat-steal', 'extra-attack'] as const) {
      expect(counts[concept], concept).toBeGreaterThan(0);
    }
    expect(counts.damage).toBeGreaterThanOrEqual(counts.barrier);
    expect(spells.filter((s) => spellFacts(s).isNew2_0).length).toBe(spells.filter((s) => s.isNew2_0).length);
  });
});

describe('doesNotStack trait propagation and deduplication', () => {
  const dummyOpts: SimOptions = {
    ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 1, scenario: 'dummy', dummy: { hp: 10_000_000, defense: 0 },
  };
  function creature(name: string) {
    const c = data.creatures.find((x) => x.name === name);
    if (!c) throw new Error(`Missing creature ${name}`);
    return c;
  }
  function emptyBuild(): Build { return createEmptyBuild(data.meta.snapshot, 'fusion model test'); }
  function fillParty(build: Build, creatureName: string, patch?: (slot: PartySlot, i: number) => void): Build {
    build.party = build.party.map((slot, i) => {
      const next: PartySlot = { ...slot, creatureId: creature(creatureName).id };
      patch?.(next, i);
      return next;
    });
    return build;
  }
  function assignArtifactTrait(build: Build, traitName: string, slotIndices: number[]): Build {
    const id = traitByName(traitName).id;
    for (const i of slotIndices) build.party[i]!.artifactTraitId = id;
    return build;
  }
  function fusedParty(creatureName: string, partnerName: string): Build {
    return fillParty(emptyBuild(), creatureName, (slot) => { slot.fusionId = creature(partnerName).id; });
  }
  function traitPassiveCount(derived: ReturnType<typeof deriveParty>, traitId: string): number {
    return derived.partyPassives.filter((p) => (p.model as TraitModel).traitId === traitId).length;
  }

  it('propagates traitId and doesNotStack from Trait data onto TraitModel', () => {
    const smoking = analyzeTrait(traitByName('Smoking Kills'));
    expect(smoking.traitId).toBe(traitByName('Smoking Kills').id);
    expect(smoking.doesNotStack).toBe(true);
    const hand = analyzeTrait(traitByName('Hand of Light'));
    expect(hand.traitId).toBe(traitByName('Hand of Light').id);
    expect(hand.doesNotStack).toBe(false);
  });

  it('applies Smoking Kills, Capitalize and Divine Form once across six copies', () => {
    const smokingId = traitByName('Smoking Kills').id;
    const none = deriveParty(fillParty(emptyBuild(), 'Aegis Angel'), data, index, dummyOpts);
    const oneBuild = assignArtifactTrait(fillParty(emptyBuild(), 'Aegis Angel'), 'Smoking Kills', [0]);
    const sixBuild = assignArtifactTrait(fillParty(emptyBuild(), 'Aegis Angel'), 'Smoking Kills', [0, 1, 2, 3, 4, 5]);
    const one = deriveParty(oneBuild, data, index, dummyOpts);
    const six = deriveParty(sixBuild, data, index, dummyOpts);
    expect(one.allies[0]!.dealtPct.attack).toBeGreaterThan(none.allies[0]!.dealtPct.attack);
    expect(traitPassiveCount(one, smokingId)).toBe(1);
    expect(traitPassiveCount(six, smokingId)).toBe(1);
    for (let i = 0; i < 6; i += 1) {
      expect(six.allies[i]!.dealtPct.attack).toBeCloseTo(one.allies[i]!.dealtPct.attack, 10);
      expect(six.allies[i]!.dealtPct.spell).toBeCloseTo(one.allies[i]!.dealtPct.spell, 10);
      expect(six.allies[i]!.dealtPct.indirect).toBeCloseTo(one.allies[i]!.dealtPct.indirect, 10);
      expect(six.allies[i]!.takenLessList).toEqual(one.allies[i]!.takenLessList);
    }
    const rOne = evaluateBuild(oneBuild, data, index, dummyOpts, 'smoking-once');
    const rSix = evaluateBuild(sixBuild, data, index, dummyOpts, 'smoking-once');
    expect(rOne.expected.totalDamage).toBeGreaterThan(0);
    expect(rSix.expected.totalDamage).toBe(rOne.expected.totalDamage);

    const capId = traitByName('Capitalize').id;
    const capBaseBuild = fillParty(emptyBuild(), 'King Dumpling');
    const capOneBuild = assignArtifactTrait(fillParty(emptyBuild(), 'King Dumpling'), 'Capitalize', [0]);
    const capSixBuild = assignArtifactTrait(fillParty(emptyBuild(), 'King Dumpling'), 'Capitalize', [0, 1, 2, 3, 4, 5]);
    const capBase = deriveParty(capBaseBuild, data, index, dummyOpts);
    const capOne = deriveParty(capOneBuild, data, index, dummyOpts);
    const capSix = deriveParty(capSixBuild, data, index, dummyOpts);
    expect(capOne.allies[0]!.dealtPct.attack).toBeGreaterThan(capBase.allies[0]!.dealtPct.attack);
    expect(traitPassiveCount(capOne, capId)).toBe(1);
    expect(traitPassiveCount(capSix, capId)).toBe(1);
    for (let i = 0; i < 6; i += 1) {
      expect(capSix.allies[i]!.dealtPct.attack).toBeCloseTo(capOne.allies[i]!.dealtPct.attack, 10);
      expect(capSix.allies[i]!.dealtPct.spell).toBeCloseTo(capOne.allies[i]!.dealtPct.spell, 10);
    }
    const rCapBase = evaluateBuild(capBaseBuild, data, index, dummyOpts, 'capitalize-once');
    const rCapOne = evaluateBuild(capOneBuild, data, index, dummyOpts, 'capitalize-once');
    const rCapSix = evaluateBuild(capSixBuild, data, index, dummyOpts, 'capitalize-once');
    expect(rCapOne.expected.totalDamage).toBeGreaterThan(rCapBase.expected.totalDamage);
    expect(rCapSix.expected.totalDamage).toBe(rCapOne.expected.totalDamage);

    const divineId = traitByName('Divine Form').id;
    const divBaseBuild = fusedParty('Aegis Angel', 'Firewound Angel');
    const divOneBuild = assignArtifactTrait(fusedParty('Aegis Angel', 'Firewound Angel'), 'Divine Form', [0]);
    const divSixBuild = assignArtifactTrait(fusedParty('Aegis Angel', 'Firewound Angel'), 'Divine Form', [0, 1, 2, 3, 4, 5]);
    const divBase = deriveParty(divBaseBuild, data, index, dummyOpts);
    const divOne = deriveParty(divOneBuild, data, index, dummyOpts);
    const divSix = deriveParty(divSixBuild, data, index, dummyOpts);
    expect(traitPassiveCount(divOne, divineId)).toBe(1);
    expect(traitPassiveCount(divSix, divineId)).toBe(1);
    expect(divOne.allies[0]!.stats.health).toBe(divBase.allies[0]!.stats.health * 2);
    for (let i = 0; i < 6; i += 1) expect(divSix.allies[i]!.stats.health).toBe(divOne.allies[i]!.stats.health);

    const selfFused = fusedParty('Draco Chimera', 'Draco Chimera');
    const dSelf = deriveParty(selfFused, data, index, dummyOpts);
    expect(dSelf.allies[0]!.traitNames).toEqual(['Divine Form']);
    expect(dSelf.allies[0]!.traitModels.filter((m) => m.traitId === divineId)).toHaveLength(1);
    expect(traitPassiveCount(dSelf, divineId)).toBe(1);
    expect(dSelf.allies[0]!.stats.intelligence).toBe(1280);
    const sixSelfFused = fusedParty('Draco Chimera', 'Draco Chimera');
    sixSelfFused.party = sixSelfFused.party.map((slot) => ({ ...slot, fusionId: creature('Draco Chimera').id }));
    const dSixSelf = deriveParty(sixSelfFused, data, index, { ...dummyOpts, horizon: 1 });
    expect(traitPassiveCount(dSixSelf, divineId)).toBe(1);
    expect(dSixSelf.allies.every((a) => a.stats.intelligence === 1280)).toBe(true);
  });

  it('keeps non-doesNotStack team-wide traits stacking and dedupes enemy doesNotStack traits', () => {
    const sunsId = traitByName('Triple Suns').id;
    const dOne = deriveParty(assignArtifactTrait(fillParty(emptyBuild(), 'King Dumpling'), 'Triple Suns', [0]), data, index, dummyOpts);
    const dTwo = deriveParty(assignArtifactTrait(fillParty(emptyBuild(), 'King Dumpling'), 'Triple Suns', [0, 1]), data, index, dummyOpts);
    const dSix = deriveParty(assignArtifactTrait(fillParty(emptyBuild(), 'King Dumpling'), 'Triple Suns', [0, 1, 2, 3, 4, 5]), data, index, dummyOpts);
    expect(traitPassiveCount(dOne, sunsId)).toBe(1);
    expect(traitPassiveCount(dTwo, sunsId)).toBe(2);
    expect(traitPassiveCount(dSix, sunsId)).toBe(6);
    expect(dTwo.allies[0]!.statusTakenLess.burning!).toBeGreaterThan(dOne.allies[0]!.statusTakenLess.burning!);
    expect(dSix.allies[0]!.statusTakenLess.burning!).toBeGreaterThan(dTwo.allies[0]!.statusTakenLess.burning!);

    const stackingTrait: Trait = {
      ...traitByName('Jailbreak'), id: 'trait:test-stacking-defense', name: 'Test Stacking Defense',
      text: 'Your creatures have 10% more defense.', doesNotStack: false,
    };
    const localData: AppData = { ...data, traits: [...data.traits, stackingTrait] };
    const localIndex = buildIndexes(localData);
    const make = (slots: number[]) => {
      const b = fillParty(emptyBuild(), 'Aegis Angel');
      for (const i of slots) b.party[i]!.artifactTraitId = stackingTrait.id;
      return b;
    };
    const baseDef = deriveParty(make([]), localData, localIndex, dummyOpts).allies[0]!.stats.defense;
    const oneDef = deriveParty(make([0]), localData, localIndex, dummyOpts).allies[0]!.stats.defense;
    const sixDef = deriveParty(make([0, 1, 2, 3, 4, 5]), localData, localIndex, dummyOpts).allies[0]!.stats.defense;
    expect(oneDef / baseDef).toBeCloseTo(1.1, 2);
    expect(sixDef / baseDef).toBeCloseTo(1.6, 2);

    const enemy = () => ({
      creatureId: creature('Diamond Paragon').id, level: 100, label: 'Paragon', traitIds: [traitByName('Jailbreak').id],
    });
    const custom = (waves: NonNullable<SimOptions['encounter']>['waves']): SimOptions => ({
      ...DEFAULT_SIM_OPTIONS, scenario: 'custom', level: 100, horizon: 1, enemyLevel: 100, encounter: { waves },
    });
    const solo = deriveParty(emptyBuild(), data, index, custom([[enemy()]])).enemyTemplates[0]!;
    const pair = deriveParty(emptyBuild(), data, index, custom([[enemy(), enemy()]])).enemyTemplates;
    expect(pair).toHaveLength(2);
    expect(pair[0]!.stats.defense).toBe(solo.stats.defense);
    expect(pair[1]!.stats.defense).toBe(solo.stats.defense);
  });
});

describe('uncapped enemy damage metrics', () => {
  function creature(name: string) {
    const c = data.creatures.find((x) => x.name === name);
    if (!c) throw new Error(`Missing creature ${name}`);
    return c;
  }
  function emptyBuild(): Build { return createEmptyBuild(data.meta.snapshot, 'fusion model test'); }
  function custom(waves: NonNullable<SimOptions['encounter']>['waves'], patch: Partial<SimOptions> = {}): SimOptions {
    return { ...DEFAULT_SIM_OPTIONS, scenario: 'custom', level: 100, horizon: 1, encounter: { waves }, ...patch };
  }
  const paperTarget = (label = 'Paper Target') => ({ creatureId: creature('Aegis Angel').id, level: 1, label });

  it('tracks raw and overkill damage for a lethal hit beyond remaining HP', () => {
    const b = emptyBuild();
    b.party[0]!.creatureId = creature('Aegis Angel').id;
    const opts = custom([[paperTarget()]], { enemyLevel: 1, horizon: 1 });
    const targetHp = deriveParty(b, data, index, opts).enemyTemplates[0]!.maxHp;
    expect(targetHp).toBeGreaterThan(0);
    expect(targetHp).toBeLessThan(20);
    const res = evaluateBuild(b, data, index, opts, 'overkill-single');
    for (const mode of ['expected', 'best', 'worst'] as const) {
      const m = res[mode];
      expect(m.targetHp).toBe(targetHp);
      if (mode !== 'worst') {
        expect(m.totalDamage).toBe(targetHp);
        expect(m.rawDamage).toBeGreaterThan(m.totalDamage);
        expect(m.overkillDamage).toBeGreaterThan(0);
      }
      expect(m.totalDamage).toBeLessThanOrEqual(targetHp);
      expect(m.rawDamage).toBe(m.totalDamage + m.overkillDamage!);
    }
    if (res.expected.totalDamage < targetHp) throw new Error('expected lethal hit should land');
    const m = res.expected;
    expect(m.overkillDamage!).toBeGreaterThan(100);
    expect(m.breakdown.reduce((sum, row) => sum + row.amount, 0)).toBe(m.totalDamage);
    expect(m.log.some((line) => line.includes('Paper Target') && line.includes('attacks'))).toBe(true);
  });

  it('sums raw and overkill damage across waves and keeps dummy overkill at zero', () => {
    const b = emptyBuild();
    b.party[0]!.creatureId = creature('Aegis Angel').id;
    const one = evaluateBuild(b, data, index, custom([[paperTarget('W1')]], { enemyLevel: 1, horizon: 1 }), 'raw-waves').expected;
    const multi = evaluateBuild(
      b, data, index, custom([[paperTarget('W1')], [paperTarget('W2')]], { enemyLevel: 1, horizon: 3 }), 'raw-waves',
    ).expected;
    const hpEach = one.targetHp;
    expect(hpEach).toBeGreaterThan(0);
    expect(one.totalDamage).toBe(hpEach);
    expect(multi.wavesCleared).toBe(2);
    expect(multi.totalDamage).toBe(hpEach * 2);
    expect(multi.rawDamage).toBe(one.rawDamage! * 2);
    expect(multi.overkillDamage).toBe(multi.rawDamage! - multi.totalDamage);
    expect(multi.rawDamage).toBe(multi.totalDamage + multi.overkillDamage!);

    const dummyOpts: SimOptions = { ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 2, scenario: 'dummy', dummy: { hp: 10, defense: 0 } };
    const dummy = evaluateBuild(b, data, index, dummyOpts, 'raw-dummy');
    for (const mode of ['expected', 'best', 'worst'] as const) {
      expect(dummy[mode].totalDamage).toBeGreaterThan(10);
      expect(dummy[mode].rawDamage).toBe(dummy[mode].totalDamage);
      expect(dummy[mode].overkillDamage).toBe(0);
    }
  });

  it('keeps rawDamage ordered best >= expected >= worst on clear builds', () => {
    const b = emptyBuild();
    b.party[0]!.creatureId = creature('Aegis Angel').id;
    b.party[0]!.artifact.typeId = 'boots';
    b.party[0]!.artifact.tier = 50;
    b.party[0]!.artifact.extraUpgrade = true;
    b.party[0]!.artifact.spellSlotId = spellByName('Fireball').id;
    b.party[0]!.gems = b.party[0]!.gems.map((g, i) => (i === 0 ? { ...makeEmptyGem(), spellId: spellByName('Fireball').id, tier: 10 } : g));
    const opts = custom([[{ creatureId: creature('Fallen Carnage').id, isBoss: true, level: 100, label: 'Dummy Boss' }]], {
      level: 100, horizon: 1, enemyLevel: 100,
    });
    const q = evaluateQuick(b, data, index, opts, 'raw-bounds');
    expect(q.best.rawDamage!).toBeGreaterThanOrEqual(q.expected.rawDamage!);
    expect(q.expected.rawDamage!).toBeGreaterThanOrEqual(q.worst.rawDamage!);
    for (const m of [q.best, q.expected, q.worst]) expect(m.rawDamage).toBe(m.totalDamage + m.overkillDamage!);
  });
});

interface ReferenceStatus {
  id: string;
  name: string;
  kind: 'buff' | 'debuff';
  text: string;
  meta: { kind: string; defaultDuration?: string };
}

describe('status registry', () => {
  const reference = readShard<{ statuses: ReferenceStatus[] }>('reference').statuses;
  const statusIdToSimStatus = (id: StatusId): SimStatus => id;
  void statusIdToSimStatus;
  const simStatusToStatusId = (status: SimStatus): StatusId => status;
  void simStatusToStatusId;

  it('registers every reference status with matching ids, names, kinds, text, durations and buff/debuff sets', () => {
    expect(reference.length).toBeGreaterThan(0);
    expect(STATUS_IDS).toHaveLength(reference.length);
    expect(new Set(STATUS_IDS).size).toBe(reference.length);
    expect(STATUS_LIST).toHaveLength(reference.length);
    expect(Object.keys(STATUS_REGISTRY).sort()).toEqual([...STATUS_IDS].sort());
    const names = new Set<string>();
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
      names.add(ref.name);
      const turns = /^(\d+) Turn/.exec(ref.meta.defaultDuration ?? '');
      if (turns) expect(def.defaultDuration).toBe(Number(turns[1]));
      if (ref.meta.defaultDuration === '') {
        expect(typeof def.defaultDuration === 'string' || (def.id === 'mania' && def.defaultDuration === 1)).toBe(true);
      }
      if (typeof def.defaultDuration === 'number') expect(def.defaultTurns).toBe(def.defaultDuration);
      else expect(def.defaultTurns).toBeNull();
      expect(COVERAGE_TIERS).toContain(def.coverageTier);
      expect(def.implemented).toBe(true);
      expect(def.harmful).toBe(def.kind === 'debuff');
      expect(def.beneficial).toBe(def.kind === 'buff');
      expect(def.mechanics.length).toBeGreaterThan(0);
      expect(def.tags.length).toBeGreaterThan(0);
    }
    expect(names.size).toBe(reference.length);

    const refBuffs = reference.filter((s) => s.kind === 'buff');
    const refDebuffs = reference.filter((s) => s.kind === 'debuff');
    expect(refBuffs.length).toBeGreaterThan(0);
    expect(refDebuffs.length).toBeGreaterThan(0);
    expect(BUFF_STATUS_IDS).toHaveLength(refBuffs.length);
    expect(DEBUFF_STATUS_IDS).toHaveLength(refDebuffs.length);
    expect([...BUFF_STATUS_IDS, ...DEBUFF_STATUS_IDS].sort()).toEqual([...STATUS_IDS].sort());
    for (const id of BUFF_STATUS_IDS) expect(isBuff(id)).toBe(true);
    for (const id of DEBUFF_STATUS_IDS) expect(isDebuff(id)).toBe(true);
    expect(BUFF_STATUS_IDS.every((id) => isBeneficialStatus(id) && !isHarmfulStatus(id))).toBe(true);
    expect(DEBUFF_STATUS_IDS.every((id) => isHarmfulStatus(id) && !isBeneficialStatus(id))).toBe(true);
  });

  it('encodes source-backed status rules, assumptions, conflicts and lookup helpers', () => {
    const untilDurations: [StatusId, string][] = [
      ['arcane', 'until_cast'], ['barrier', 'until_depleted'], ['invisible', 'until_action'], ['frozen', 'until_thaw'],
      ['inverted', 'until_offset'], ['bomb', 'until_detonated'], ['shelled', 'until_removed'],
    ];
    for (const [id, expected] of untilDurations) expect(STATUS_REGISTRY[id].defaultDuration, id).toBe(expected);
    for (const id of ['mending', 'splashing', 'disarmed', 'mania', 'proficient', 'agile', 'savage', 'confused', 'blind', 'inverted'] as StatusId[]) {
      expect(STATUS_REGISTRY[id].coverageTier, `${id} should be approx`).toBe('approx');
      expect(STATUS_REGISTRY[id].assumptionIds.length, `${id} needs assumption ids`).toBeGreaterThan(0);
    }
    for (const id of ['barrier', 'protected', 'rebirth', 'repelling', 'leeching', 'blighted', 'bomb', 'cursed', 'bleeding', 'frozen', 'snared', 'scorned', 'silenced', 'weak', 'vulnerable', 'berserk', 'warded', 'shelled', 'immune', 'invisible', 'stone', 'sleeping', 'feared', 'defensive', 'taunting', 'arcane', 'burning', 'poisoned'] as StatusId[]) {
      expect(STATUS_REGISTRY[id].coverageTier, `${id} should be exact`).toBe('exact');
    }
    for (const def of STATUS_LIST) expect(missingAssumptionIds(def.assumptionIds), def.id).toEqual([]);
    expect(STATUS_REGISTRY.scorned.conflictIds).toEqual(['silenced']);
    expect(STATUS_REGISTRY.silenced.conflictIds).toEqual(['scorned']);

    const numericParams: [StatusId, string, number | string | boolean][] = [
      ['confused', 'chance', 0.5], ['barrier', 'capHighestStatPct', 2], ['shelled', 'negatesNext', 'attack_or_spell'], ['rebirth', 'resurrectHpPct', 0.5],
      ['protected', 'damageTakenPctReduction', 0.5], ['repelling', 'spellIgnoreChance', 0.5], ['leeching', 'healPctOfDamageDealt', 0.25], ['mending', 'healPct', 0.3],
      ['mending', 'wikiHealPct', 0.25], ['blighted', 'healToDamagePct', 0.5], ['bomb', 'afflictorSpeedPct', 0.8], ['cursed', 'targetAttackPct', 1],
      ['bleeding', 'currentHpPct', 0.3], ['mania', 'healedPct', 0.03], ['snared', 'breakChance', 0.1], ['snared', 'resistantBreakChance', 0.3],
      ['frozen', 'thawChance', 0.25], ['frozen', 'resistantThawChance', 0.5], ['frozen', 'doublesEachTurn', true], ['sleeping', 'wakesOnDamage', true],
      ['stone', 'blocksDodge', true], ['stone', 'blocksCrit', true], ['weak', 'damageDealtPctPenalty', 0.5], ['vulnerable', 'damageTakenPctBonus', 0.5],
      ['berserk', 'damageDealtPctBonus', 0.5], ['disarmed', 'preserveHealthBonus', true], ['disarmed', 'preserveTricks', true], ['disarmed', 'preserveTraits', true],
      ['disarmed', 'loseArtifactStatBonuses', true], ['splashing', 'splashPct', 0.5], ['splashing', 'wikiSplashPct', 1], ['proficient', 'statSlotBonusPct', 0.3],
      ['agile', 'dodgeChancePct', 0.2], ['savage', 'critChancePct', 0.2],
    ];
    for (const [id, key, expected] of numericParams) {
      expect((STATUS_REGISTRY[id].params as Record<string, unknown>)[key], `${id}.${key}`).toBe(expected);
    }
    expect(STATUS_REGISTRY.confused.params.chance).toBe(SIM_CONSTANTS.confusionChance);
    expect(STATUS_REGISTRY.confused.defaultDuration).toBe(3);
    expect(STATUS_REGISTRY.mania.defaultDuration).toBe(1);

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
  it('has unique ids, complete metadata and documented decisions', () => {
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
    for (const id of [
      'dodge.formula', 'dodge.stacking', 'dodge.enemy_floor_caps', 'crit.formula', 'crit.damage_stacking',
      'confusion.chance_duration', 'confusion.targeting', 'confusion.aoe', 'confusion.multihit',
      'spec.serenity.spell_dodge', 'elegant.mania_on_heal', 'status.mending.pct', 'status.splashing.pct',
      'status.disarmed.scope', 'status.mania.duration', 'status.proficient.scope', 'healing.rules',
      'resurrection.rules', 'actions.limits', 'stat.floors', 'stat.gain_diminishing', 'timeline.rules',
      'minion.rules', 'minion.leave_chance', 'parser.coverage_tiers',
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
    expect(getAssumption('actions.limits').params).toMatchObject({ perCategoryPerTurn: 15, resurrectionsPerBattle: 10, extraTraitsAtOnce: 10 });
    expect(getAssumption('stat.floors').params?.floorPctOfStart).toBe(0.2);
    expect(getAssumption('stat.gain_diminishing').params).toMatchObject({ threshold: 5, furtherBeyondThreshold: 10 });
    for (const id of ['status.mending.pct', 'status.splashing.pct', 'status.disarmed.scope', 'status.mania.duration', 'status.proficient.scope']) {
      expect(getAssumption(id).confidence, id).toBe('source-conflict');
    }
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
    expect(ASSUMPTION_LINES.some((line) => /Burning and Poisoned use 30%/.test(line))).toBe(true);
    expect(ASSUMPTION_LINES.some((line) => /Effects the rule engine does not model/.test(line))).toBe(true);
  });
});

describe('trigger registry', () => {
  it('has unique canonical ids, required triggers, complete metadata and encoded caps', () => {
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
    for (const id of ['after_attack', 'after_cast', 'after_damage_taken', 'after_healed', 'after_stat_gain', 'after_stat_loss'] as const) {
      expect(TRIGGER_REGISTRY[id].perTurnCap, id).toBe(15);
    }
    expect(TRIGGER_REGISTRY.after_resurrect.perBattleCap).toBe(10);
    expect(TRIGGER_REGISTRY.after_trait_gained.activeCap).toBe(10);
    expect(TRIGGER_REGISTRY.after_attack.requiresHealthDamage).toBe(true);
    expect(TRIGGER_REGISTRY.after_attack_damage.requiresHealthDamage).toBe(true);
    expect(TRIGGER_REGISTRY.battle_start.priority).toBeGreaterThan(TRIGGER_REGISTRY.turn_start.priority);
    expect(TRIGGER_REGISTRY.turn_start.priority).toBeGreaterThan(TRIGGER_REGISTRY.turn_end.priority);
    expect(triggerIdsByTag('timeline')).toContain('after_timeline_move');
    expect(triggerIdsByTag('minion')).toContain('after_minion_act');
    for (const [alias, id] of Object.entries(TRIGGER_ALIASES)) {
      expect(alias).toBe(alias.trim().toLowerCase());
      expect(TRIGGER_REGISTRY[id]).toBeTruthy();
    }
  });

  it('normalizes legacy data tags, artifact trigger strings and natural language', () => {
    const cases: [string, string | null][] = [
      ['start_of_battle', 'battle_start'], ['Start of turn', 'turn_start'], ['end_of_turn', 'turn_end'],
      ['Attack', 'after_attack'], ['Cast', 'after_cast'], ['Defend', 'after_defend'], ['Provoke', 'after_provoke'],
      ['after_dodge', 'after_dodged'], ['after_damaged', 'after_damage_taken'], ['after_deals_damage', 'after_damage_dealt'],
      ['after_afflicted', 'after_status_applied'], ['after_gains_buff', 'after_buff_gained'], ['after_resurrected', 'after_resurrect'],
      ['after_effect_activates', 'after_effect_activates'], ['after_targeted_by_cast', 'after_targeted_by_cast'],
      ['after_start_of_battle_effects', 'after_start_of_battle_effects'], ['after_minion_gained', 'after_minion_gained'],
      ['non_combat', 'passive'], ['when this creature dies', 'after_death'], ['when this creature dodges', 'after_dodged'],
      ['after an enemy dodges', 'after_enemy_dodge'], ['nonsense event', null],
    ];
    for (const [input, expected] of cases) expect(normalizeTriggerId(input), input).toBe(expected);
    expect(getTriggerDefinition('Attack')?.id).toBe('after_attack');
    expect(getTriggerDefinition('unknown')).toBeNull();
    expect(TRIGGER_ALIASES['after_dodge']).toBe('after_dodged');
  });
});

describe('effect IR summaries and constants', () => {
  it('has consistent action, target, source and tier constants', () => {
    expect(COVERAGE_TIERS).toEqual(['exact', 'approx', 'unmodeled']);
    for (const tier of ['exact', 'approx', 'unmodeled'] as const) expect(isCoverageTier(tier)).toBe(true);
    expect(isCoverageTier('partial')).toBe(false);
    expect(new Set(ACTION_TYPES).size).toBe(ACTION_TYPES.length);
    for (const type of ['dealDamage', 'applyStatus', 'doNothing']) expect(ACTION_TYPES).toContain(type);
    for (const kind of ['randomEnemy', 'allEnemies', 'lowestStat', 'deadAlly']) expect(TARGET_KINDS).toContain(kind);
    for (const kind of ['trait', 'spell', 'perk', 'card-tier', 'relic-rank', 'artifact-mod', 'gem-prop', 'passive']) {
      expect(EFFECT_SOURCE_KINDS).toContain(kind);
    }
    for (const keyword of ['until_cast', 'until_damaged', 'until_depleted', 'permanent']) {
      expect(EFFECT_DURATION_KEYWORDS).toContain(keyword);
    }
    const target: TargetSelector = { kind: 'statusFiltered', statuses: ['confused'], statusMode: 'any', side: 'enemy', count: 1, select: 'random' };
    const condition: EffectCondition = {
      type: 'statCompare', left: { who: 'self', stat: 'speed' }, right: { who: 'target', stat: 'speed' }, op: '>=', ratio: 2,
    };
    const sampleAction: EffectAction = {
      type: 'modifyDodge', mode: 'flat', value: 0.1, independent: true, stacking: 'independent',
    };
    expect(target.kind).toBe('statusFiltered');
    expect(condition.type).toBe('statCompare');
    expect(sampleAction.type).toBe('modifyDodge');
  });

  it('keeps doNothing and empty clauses unmodeled and summarizes effect IR counts/tags', () => {
    const sourceText = 'Deal damage. Afflict Confused. Does nothing useful.';
    const id = 'trait:test-ir';
    const clauses: EffectClause[] = [
      {
        id: stableClauseId(id, 0), text: sourceText.slice(0, 12), span: { start: 0, end: 12 }, trigger: 'after_attack',
        conditions: [{ type: 'targetHasStatus', status: 'burning', negate: true }], chance: 0.5,
        target: { kind: 'allEnemies' },
        actions: [
          { type: 'dealDamage', damageKind: 'attack', amount: { scaling: 'attack', value: 1, from: 'actor' }, hits: 1, multiplier: 1 },
          { type: 'applyStatus', status: 'confused', chance: 1, duration: 3, potency: 1 },
        ],
        tier: 'exact', assumptionIds: [], tags: ['dodge', 'attack'],
      },
      {
        id: stableClauseId(id, 1), text: sourceText.slice(13, 30), span: { start: 13, end: 30 }, trigger: 'after_dodged',
        conditions: [], target: { kind: 'randomEnemy' },
        actions: [{ type: 'applyStatus', status: 'confused', turns: 3 }],
        tier: 'approx', assumptionIds: ['confusion.targeting'], tags: ['confusion', 'control'],
      },
      {
        id: stableClauseId(id, 2), text: sourceText.slice(31), span: { start: 31, end: sourceText.length }, trigger: 'passive',
        conditions: [], target: { kind: 'self' }, actions: [{ type: 'doNothing', reason: 'flavor text', utility: 'flavor' }],
        tier: 'exact', assumptionIds: [], tags: ['flavor'],
      },
      {
        id: stableClauseId(id, 3), text: 'Unsupported clause with an executable action.', trigger: 'passive',
        conditions: [], target: { kind: 'self' },
        actions: [{ type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 1 } }],
        tier: 'unmodeled', assumptionIds: ['parser.coverage_tiers'], unmodeledReason: 'unsupported mechanic', tags: ['empty'],
      },
    ];
    const ir: EffectIR = {
      sourceKind: 'trait', sourceId: id, name: 'Test IR', snapshot: 'test-snapshot', version: '1',
      text: sourceText, clauses, tags: ['minion', 'dodge'],
    };
    const summary = summarizeEffectIR(ir);
    expect(summary).toMatchObject({
      totalClauses: 4, exact: 1, approx: 1, unmodeled: 2, tier: 'approx', modeled: true,
      exactPct: 0.25, modeledPct: 0.5, approxPct: 0.25,
    });
    expect(summary.clauseIds).toEqual(clauses.map((c) => c.id));
    expect(summary.clauses[2]?.tier).toBe('unmodeled');
    expect(summary.clauses[1]?.actionTypes).toEqual(['applyStatus']);
    expect(summary.assumptionIds).toEqual(['confusion.targeting', 'parser.coverage_tiers']);
    expect(summary.tags).toEqual(expect.arrayContaining(['minion', 'dodge', 'attack', 'confusion', 'control', 'flavor', 'empty']));
    expect(summary.unmodeledReasons).toEqual(expect.arrayContaining(['utility/no-op', 'unsupported mechanic']));
    expect(collectEffectTags(ir)).toEqual(summary.tags);
    expect(collectEffectAssumptionIds(ir)).toEqual(summary.assumptionIds);
    expect(ir.clauses[0]!.text).toBe(sourceText.slice(ir.clauses[0]!.span!.start, ir.clauses[0]!.span!.end));

    expect(isUtilityNoopClause(clauses[2]!)).toBe(true);
    expect(hasExecutableAction(clauses[2]!)).toBe(false);
    expect(effectiveClauseTier(clauses[2]!)).toBe('unmodeled');
    expect(isClauseModeled(clauses[2]!)).toBe(false);
    expect(effectiveClauseTier(clauses[3]!)).toBe('unmodeled');
    expect(hasExecutableAction(clauses[3]!)).toBe(true);
    expect(effectiveClauseTier(clauses[0]!)).toBe('exact');

    const utility = makeUtilityClause({
      id: stableClauseId('perk:test', 0), text: 'flavor', reason: 'non-combat utility', utility: 'non_combat', tags: ['utility'],
    });
    expect(utility).toMatchObject({ tier: 'unmodeled', unmodeledReason: 'non-combat utility' });
    expect(utility.actions[0]?.type).toBe('doNothing');
    expect(summarizeEffectIR({ sourceKind: 'perk', sourceId: 'perk:test', name: 'Perk', clauses: [utility], tags: [] }).tier).toBe('unmodeled');

    const exactSummary = summarizeEffectIR({ ...ir, clauses: [clauses[0]!], tags: [] });
    expect(exactSummary).toMatchObject({ tier: 'exact', exactPct: 1 });
    const mixedSummary = summarizeEffectIR({ ...ir, clauses: [clauses[0]!, clauses[2]!], tags: [] });
    expect(mixedSummary).toMatchObject({ tier: 'approx', exact: 1, unmodeled: 1 });
    const emptySummary = summarizeEffectIR({ ...ir, clauses: [], tags: [] });
    expect(emptySummary).toMatchObject({ tier: 'unmodeled', modeled: false, modeledPct: 0 });
    const effectCoverage: EffectCoverage = summarizeEffectIR({ sourceKind: 'trait', sourceId: 'trait:test', name: 'Test', clauses: [], tags: [] });
    expect(effectCoverage.tier).toBe('unmodeled');
  });

  it('does not misclassify suppression, gem-property and attack-cap traits as extra chance rules', () => {
    const ruleActions = (name: string): EffectAction[] => {
      const model = analyzeTrait(traitByName(name));
      return (model.ir?.clauses ?? []).flatMap((c) => c.actions);
    };
    for (const name of ['Star Prayer', 'Languid Limbs', 'Life And Other Illusions', 'Peace And Other Myths', 'True Divinity', 'Death Threats', 'Surprise Treat']) {
      const actions = ruleActions(name);
      expect(actions.some((a) => a.type === 'modifyRule' && /^(extra(Attack|Cast|Action)Chance|actionChance)$/.test(a.rule)), name).toBe(false);
    }
    expect(ruleActions('Master of Hunters').some((a) => a.type === 'modifyRule' && a.rule === 'extraActionChance')).toBe(true);
  });

  it('keeps legacy and new mechanics constants at documented values', () => {
    const expected: [keyof typeof SIM_CONSTANTS, unknown][] = [
      ['attackBasePct', 0.01], ['indirectDefensePct', 0.2], ['dotPotencyPct', 0.3], ['defaultStatusTurns', 3], ['weakPct', 0.5], ['burningPotencyMultiplierCap', 1000],
      ['gateAllyLevel', 100], ['dodgeBasePct', 0.05], ['dodgeOverallCapPct', 0.9], ['critBaseChancePct', 0.05], ['critDamageBaseBonusPct', 0.25], ['confusionChance', 0.5],
      ['barrierCapHighestStatPct', 2], ['leechingHealPct', 0.25], ['mendingHealPct', 0.3], ['actionLimitPerTurn', 15], ['statFloorPctOfStart', 0.2], ['minionStackCapPerType', 9],
    ];
    for (const [key, value] of expected) expect(SIM_CONSTANTS[key], key).toEqual(value);
    expect(SIM_CONSTANTS.minionLeaveChancePct).toEqual({ lesserDemon: 0.05, standard: 0.25, greaterDemon: 0.35 });
    expect(SIM_CONSTANTS.critFromSpeedModeled).toBe(false);
    expect(SIM_CONSTANTS.scornedSilencedOverwriteEachOther).toBe(true);
    expect(SIM_CONSTANTS.disarmedArtifactHealthKept).toBe(true);
  });
});

describe('accuracy pass 3 parser models: gated actionChance, status persistence and scoped rules', () => {
  const actionsOf = (name: string) => {
    const model = analyzeTrait(traitByName(name));
    return (model.ir?.clauses ?? []).flatMap((c) => c.actions);
  };
  const actionsOfPerk = (name: string, rank = 1) => {
    const model = analyzePerk(perkByName(name), rank);
    return (model.ir?.clauses ?? []).flatMap((c) => c.actions);
  };
  const actionsOfCard = (family: string, tier: number) => {
    const card = data.cards.find((c) => c.family === family)!;
    const def = card.tiers.find((t) => t.tier === tier)!;
    return (analyzeGenericText(`${family} Tier ${tier}`, def.text).ir?.clauses ?? []).flatMap((c) => c.actions);
  };

  it('gates actionChance rules by their named trigger categories', () => {
    const filterOf = (name: string) => {
      const a = actionsOf(name).find((x) => x.type === 'modifyRule' && x.rule === 'actionChance');
      return a && a.type === 'modifyRule' ? a.triggerFilter ?? [] : [];
    };
    expect(filterOf('Master of Hemomancers')).toEqual(expect.arrayContaining(['attack', 'attacked']));
    expect(filterOf('Master of Asuras')).toEqual(expect.arrayContaining(['critical']));
    expect(filterOf('Master of Amphisbaenas')).toEqual(expect.arrayContaining(['innate']));
    expect(filterOf('Lost In Forever')).toEqual(expect.arrayContaining(['turn_start']));
    expect(filterOf('Outgrow')).toEqual(expect.arrayContaining(['turn_end']));
    expect(filterOf('True North')).toEqual(expect.arrayContaining(['turn_start', 'turn_end']));
    expect(filterOf('Mathemagic')).toEqual(expect.arrayContaining(['attack', 'cast', 'defend', 'provoke']));
    expect(actionsOf('Mathemagic')).toContainEqual(expect.objectContaining({
      type: 'modifyRule', rule: 'actionChance', mode: 'flat', value: 1, chance: 0.5,
    }));
    expect(actionsOf('Mathemagic').some((a) => a.type === 'avoidDamage' || a.type === 'defend' || a.type === 'provoke')).toBe(false);
  });

  it('parses statusChance persistence/wake/detonation, Inverted and limit rules', () => {
    expect(actionsOf('Memoriae')).toContainEqual(expect.objectContaining({
      type: 'modifyRule', rule: 'statusChance', mode: 'flat', value: 0.75, status: 'invisible', limitCategory: 'status-persist',
    }));
    expect(actionsOf('Dream Touch')).toContainEqual(expect.objectContaining({
      type: 'modifyRule', rule: 'statusChance', mode: 'flat', value: -1, status: 'sleeping', limitCategory: 'statusThaw',
    }));
    expect(actionsOf('Not Quite A Dud')).toContainEqual(expect.objectContaining({
      type: 'modifyRule', rule: 'statusChance', mode: 'flat', value: 0.5, status: 'bomb', limitCategory: 'status-persist',
    }));
    expect(actionsOf('Master of Toxdwellers')).toContainEqual(expect.objectContaining({
      type: 'modifyRule', rule: 'statusChance', value: 0.5, status: 'bomb', limitCategory: 'bomb-extra-detonation-toxdwellers',
    }));
    expect(actionsOf('Deathwalker\'s Destruction')).toContainEqual(expect.objectContaining({
      type: 'modifyRule', rule: 'other', limitCategory: 'bomb-repeat-chance',
    }));
    expect(actionsOf('Vivid Nightmares')).toContainEqual(expect.objectContaining({
      type: 'modifyRule', rule: 'other', value: 0.2, limitCategory: 'wake-damage-pct',
    }));
    expect(actionsOf('Languid Limbs')).toContainEqual(expect.objectContaining({
      type: 'modifyRule', rule: 'other', limitCategory: 'cap-attacks-once',
    }));
    expect(actionsOfPerk('Late Confessions', 5)).toContainEqual(expect.objectContaining({
      type: 'modifyRule', rule: 'statusChance', value: 0.25, status: 'inverted', limitCategory: 'inverted-potency-keep',
    }));
    expect(actionsOfPerk('Lucid Dreams')).toContainEqual(expect.objectContaining({
      type: 'modifyRule', rule: 'other', value: 0.5, limitCategory: 'inverted-loss-mult',
    }));
    expect(actionsOfPerk('Dimensional Stability', 2)).toContainEqual(expect.objectContaining({
      type: 'modifyRule', rule: 'other', value: 2, limitCategory: 'bomb-extra-detonations',
    }));
    expect(actionsOfPerk('Escamotage')).toEqual(expect.arrayContaining([
      expect.objectContaining({ rule: 'statusChance', status: 'arcane', value: 0.8, limitCategory: 'status-persist' }),
      expect.objectContaining({ rule: 'statusChance', status: 'shelled', value: 0.8, limitCategory: 'status-persist' }),
    ]));
    expect(actionsOfPerk('Hemostasis')).toContainEqual(expect.objectContaining({
      rule: 'other', limitCategory: 'cap-damage-taken-per-turn',
    }));
    expect(actionsOfPerk('Further Beyond', 10)).toContainEqual(expect.objectContaining({
      rule: 'other', value: 1, limitCategory: 'stat-gain-threshold-pct',
    }));
    expect(actionsOf('Rough Recovery')).toContainEqual(expect.objectContaining({ rule: 'other', limitCategory: 'cap-healing-received-per-turn' }));
    expect(actionsOf('Meaningless Mind')).toContainEqual(expect.objectContaining({ rule: 'other', limitCategory: 'cap-stat-gains-per-turn' }));
    expect(actionsOf('Faulty Fortune')).toContainEqual(expect.objectContaining({ rule: 'other', limitCategory: 'cap-buffs-per-turn' }));
    expect(actionsOfPerk('Diagnosis')).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'applyStatus', status: 'poisoned' }),
      expect.objectContaining({ rule: 'other', value: 0.5, limitCategory: 'poisoned-damage-cap-pct' }),
    ]));
  });

  it('parses card status/crit fixes and scoped crit/dodge modifiers', () => {
    expect(actionsOfCard('Valkyrie', 1)).toContainEqual(expect.objectContaining({
      type: 'modifyCrit', stat: 'chance', mode: 'flat', value: -0.1, scope: 'enemies',
    }));
    expect(actionsOfCard('Reaper', 3)).toContainEqual(expect.objectContaining({
      type: 'modifyCrit', stat: 'minChance', mode: 'set', value: 0.1, scope: 'allies',
    }));
    expect(actionsOfCard('Grimoire', 1)).toContainEqual(expect.objectContaining({
      type: 'modifyRule', rule: 'other', value: 0.05, limitCategory: 'arcane-charge-chance',
    }));
    expect(actionsOfCard('Grimoire', 2)).toContainEqual(expect.objectContaining({
      type: 'modifyRule', rule: 'statusChance', status: 'arcane', value: 0.1, limitCategory: 'status-persist',
    }));
    expect(actionsOfCard('Shade', 2)).toContainEqual(expect.objectContaining({
      type: 'modifyRule', rule: 'statusChance', status: 'invisible', value: 0.1, limitCategory: 'status-persist',
    }));
    expect(actionsOfCard('Yeti', 2)).toContainEqual(expect.objectContaining({
      type: 'modifyRule', rule: 'statusChance', status: 'frozen', value: -0.1, limitCategory: 'statusThaw',
    }));
  });
});

// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { AppData, Relic } from '../types';
import {
  ACTION_TYPES,
  TARGET_KINDS,
  type ActionType,
  type EffectIR,
  type TargetKind,
} from './ir';
import { summarizeEffectIR } from './ir';
import {
  ASSUMPTION_IDS,
  missingAssumptionIds,
} from './assumptionRegistry';
import {
  STATUS_IDS,
  normalizeStatusId,
  type StatusId,
} from './statusRegistry';
import { TRIGGER_IDS, type TriggerId } from './triggerRegistry';
import {
  MODELED_STATUSES,
  analyzeArtifactMod,
  analyzeGemProp,
  analyzeGenericText,
  analyzePerk,
  analyzeRelic,
  analyzeSpell,
  analyzeTrait,
  clauseCountsOf,
  effectTagsOf,
  modelAssumptionIds,
  modelCoverageOf,
  modelIR,
  statusesFromList,
  type SimStatus,
} from './effects';
import { parseRelicRankLineIR } from './effectParser';
import { extractStatuses } from './effectLexicon';

function readShard<T>(name: string): T {
  const url = new URL(`../../../public/data/${name}.json`, import.meta.url);
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T;
}

const data = {
  traits: readShard<AppData['traits']>('traits'),
  spells: readShard<AppData['spells']>('spells'),
  perks: readShard<AppData['perks']>('perks'),
  cards: readShard<AppData['cards']>('cards'),
  relics: readShard<AppData['relics']>('relics'),
  artifactMods: readShard<AppData['artifactMods']>('artifactMods'),
  gemProps: readShard<AppData['gemProps']>('gemProps'),
};

interface SourceStat {
  entries: number;
  modeledEntries: number;
  clauses: number;
  exact: number;
  approx: number;
  unmodeled: number;
}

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
  stats: Record<string, SourceStat>;
}

let corpus: Corpus;

function statOf(irs: EffectIR[]): SourceStat {
  let modeledEntries = 0;
  let clauses = 0;
  let exact = 0;
  let approx = 0;
  let unmodeled = 0;
  for (const ir of irs) {
    const summary = summarizeEffectIR(ir);
    if (summary.modeled) modeledEntries += 1;
    clauses += summary.totalClauses;
    exact += summary.exact;
    approx += summary.approx;
    unmodeled += summary.unmodeled;
  }
  return { entries: irs.length, modeledEntries, clauses, exact, approx, unmodeled };
}

beforeAll(() => {
  const traitIrs = data.traits.map((t) => analyzeTrait(t).ir!);
  const spellIrs = data.spells.map((s) => analyzeSpell(s).ir!);
  const perkIrs = data.perks.map((p) => analyzePerk(p, p.ranks || 1).ir!);
  const cardIrs = data.cards.flatMap((c) => c.tiers.map((t) => analyzeGenericText(`${c.family} T${t.tier}`, t.text).ir!));
  const relicLineIrs = data.relics.flatMap((r) => r.ranks.map((rk) => parseRelicRankLineIR(r, rk)));
  const relicModelIrs = data.relics.map((r) => analyzeRelic(r, 100).ir!);
  const artifactModIrs = data.artifactMods.map((m) => analyzeArtifactMod(m).ir!);
  const gemPropIrs = data.gemProps.map((p) => analyzeGemProp(p).ir!);
  const allIrs = [...traitIrs, ...spellIrs, ...perkIrs, ...cardIrs, ...relicLineIrs, ...artifactModIrs, ...gemPropIrs];
  corpus = {
    traitIrs,
    spellIrs,
    perkIrs,
    cardIrs,
    relicLineIrs,
    relicModelIrs,
    artifactModIrs,
    gemPropIrs,
    allIrs,
    stats: {
      traits: statOf(traitIrs),
      spells: statOf(spellIrs),
      perks: statOf(perkIrs),
      cards: statOf(cardIrs),
      relicLines: statOf(relicLineIrs),
      relicModels: statOf(relicModelIrs),
      artifactMods: statOf(artifactModIrs),
      gemProps: statOf(gemPropIrs),
    },
  };
});

const traitByName = (name: string) => {
  const t = data.traits.find((x) => x.name === name);
  if (!t) throw new Error(`Missing trait ${name}`);
  return t;
};
const spellByName = (name: string) => {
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
const relicByName = (name: string) => {
  const r = data.relics.find((x) => x.name === name);
  if (!r) throw new Error(`Missing relic ${name}`);
  return r;
};

describe('full effect parser coverage', () => {
  it('parses every source into clause-level IR with snapshot counts', () => {
    // Snapshot of exact/approx/unmodeled clauses per source (honest coverage contract).
    expect(corpus.stats.traits).toEqual({ entries: 1780, modeledEntries: 1777, clauses: 2094, exact: 1087, approx: 1004, unmodeled: 3 });
    expect(corpus.stats.spells).toEqual({ entries: 747, modeledEntries: 747, clauses: 952, exact: 503, approx: 448, unmodeled: 1 });
    expect(corpus.stats.perks).toEqual({ entries: 661, modeledEntries: 659, clauses: 741, exact: 218, approx: 520, unmodeled: 3 });
    expect(corpus.stats.cards).toEqual({ entries: 465, modeledEntries: 406, clauses: 465, exact: 363, approx: 43, unmodeled: 59 });
    expect(corpus.stats.relicLines).toEqual({ entries: 310, modeledEntries: 310, clauses: 317, exact: 253, approx: 64, unmodeled: 0 });
    expect(corpus.stats.relicModels).toEqual({ entries: 31, modeledEntries: 31, clauses: 317, exact: 253, approx: 64, unmodeled: 0 });
    expect(corpus.stats.artifactMods).toEqual({ entries: 64, modeledEntries: 64, clauses: 64, exact: 1, approx: 63, unmodeled: 0 });
    expect(corpus.stats.gemProps).toEqual({ entries: 28, modeledEntries: 28, clauses: 28, exact: 16, approx: 12, unmodeled: 0 });

    // Every source has at least one clause; clauses are in source order with verbatim spans.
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
        for (const action of clause.actions) {
          expect(ACTION_TYPES).toContain(action.type as ActionType);
        }
        for (const id of clause.assumptionIds) {
          expect(ASSUMPTION_IDS, `${clause.id} unknown assumption`).toContain(id);
        }
        if (clause.tier === 'approx') {
          expect(clause.assumptionIds.length, `${clause.id} approx without assumptions`).toBeGreaterThan(0);
        }
        if (clause.tier === 'exact') {
          expect(clause.assumptionIds, `${clause.id} exact with assumptions`).toEqual([]);
          expect(clause.actions.some((a) => a.type !== 'doNothing'), `${clause.id} exact without executable action`).toBe(true);
        }
        if (clause.tier === 'unmodeled') {
          expect(clause.actions.every((a) => a.type === 'doNothing'), `${clause.id} unmodeled with executable action`).toBe(true);
          expect(clause.unmodeledReason?.length ?? 0, `${clause.id} unmodeled without reason`).toBeGreaterThan(0);
        }
      }
    }
  });

  it('keeps utility/no-op and truly unsupported clauses unmodeled with reasons, never exact', () => {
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

    // All unmodeled clauses across the corpus carry a concrete reason and original text.
    for (const ir of corpus.allIrs) {
      for (const clause of ir.clauses) {
        if (clause.tier === 'unmodeled') {
          expect(clause.unmodeledReason, `${clause.id}`).toBeTruthy();
          expect(clause.text.length).toBeGreaterThan(0);
          expect(clause.actions.map((a) => a.type)).toEqual(['doNothing']);
        }
      }
    }
    // Remaining unmodeled clusters are only utility/flavor/transform.
    const unmodeledReasons = new Set<string>();
    for (const ir of corpus.allIrs) {
      for (const clause of ir.clauses) if (clause.tier === 'unmodeled') unmodeledReasons.add(clause.unmodeledReason ?? '');
    }
    for (const reason of unmodeledReasons) {
      expect(reason).toMatch(/notoriety|glory|currency|loot|spawn|resources|experience|progression|flavor|transformation|utility/i);
    }
  });

  it('requires valid assumptions for approx and zero assumptions for exact/utility', () => {
    for (const ir of corpus.allIrs) {
      const summary = summarizeEffectIR(ir);
      expect(missingAssumptionIds(summary.assumptionIds), `${ir.sourceId}`).toEqual([]);
      for (const clause of ir.clauses) {
        expect(missingAssumptionIds(clause.assumptionIds), `${clause.id}`).toEqual([]);
        if (clause.tier === 'approx') {
          expect(clause.assumptionIds.length).toBeGreaterThan(0);
        }
      }
      // Every model helper agrees with the IR summary.
      if (ir.sourceKind === 'trait') {
        const model = analyzeTrait(data.traits.find((t) => t.id === ir.sourceId)!);
        expect(modelIR(model)).toBe(ir);
        expect(modelCoverageOf(model)!.tier).toBe(summary.tier);
        expect(clauseCountsOf(model)).toEqual({ total: summary.totalClauses, exact: summary.exact, approx: summary.approx, unmodeled: summary.unmodeled });
        expect(effectTagsOf(model)).toEqual(summary.tags);
        expect(modelAssumptionIds(model)).toEqual(summary.assumptionIds);
        expect(model.tags).toEqual(expect.arrayContaining([...new Set(summary.tags)]));
      }
    }
  });
});

describe('status coverage (no silent filtering, all 38 statuses flow through)', () => {
  it('includes all 38 statuses in MODELED_STATUSES and statusesFromList', () => {
    expect(STATUS_IDS).toHaveLength(38);
    expect(MODELED_STATUSES.size).toBe(38);
    for (const id of STATUS_IDS) {
      expect(MODELED_STATUSES.has(id as SimStatus)).toBe(true);
      expect(normalizeStatusId(id)).toBe(id);
    }
    const allNames = STATUS_IDS.map((id) => id.charAt(0).toUpperCase() + id.slice(1)).join(', ');
    const parsed = statusesFromList(allNames);
    expect(new Set(parsed)).toEqual(new Set<StatusId>(STATUS_IDS));
    expect(parsed).toHaveLength(38);
  });

  it('tags every status mentioned in clause text and surfaces statuses in IR actions/conditions', () => {
    const actionStatuses = new Set<string>();
    const conditionStatuses = new Set<string>();
    for (const ir of corpus.allIrs) {
      for (const clause of ir.clauses) {
        const mentioned = extractStatuses(clause.text);
        for (const st of mentioned) {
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
    // Every registry status is represented in some executable IR action or condition.
    for (const id of STATUS_IDS) {
      expect(actionStatuses.has(id) || conditionStatuses.has(id), `status ${id} never appears in IR status positions`).toBe(true);
    }
  });

  it('does not drop statuses from Stasis, Red Hot Kiss, Delirium, or other multi-status effects', () => {
    const stasis = analyzeTrait(traitByName('Stasis'));
    expect(stasis.modeled).toBe(true);
    expect(stasis.tier).toBe('exact');
    expect(stasis.attackAppliesStatuses).toContain('confused');
    expect(stasis.ir!.clauses[0]!.actions.some((a) => a.type === 'applyStatus' && a.status === 'confused')).toBe(true);
    expect(stasis.ir!.clauses[0]!.actions.some((a) => a.type === 'modifyRule' && a.rule === 'attackDamage')).toBe(true);
    expect(stasis.tags).toContain('confused');

    const redHotKiss = analyzeTrait(traitByName('Red Hot Kiss'));
    expect(redHotKiss.tier).toBe('exact');
    expect(redHotKiss.periodicEnemyStatuses).toEqual(
      expect.arrayContaining([
        { status: 'burning', chance: 0.5 },
        { status: 'confused', chance: 0.5 },
      ]),
    );
    const rhkActions = redHotKiss.ir!.clauses[0]!.actions.filter((a) => a.type === 'applyStatus');
    expect(rhkActions.map((a) => (a as Extract<typeof a, { type: 'applyStatus' }>).status)).toEqual(expect.arrayContaining(['burning', 'confused']));
    expect(redHotKiss.ir!.clauses[0]!.actions).toHaveLength(2);

    const delirium = analyzeSpell(spellByName('Delirium'));
    expect(delirium.modeled).toBe(true);
    expect(delirium.tier).toBe('exact');
    expect(delirium.applies).toEqual(expect.arrayContaining(['confused', 'blind', 'berserk', 'savage']));
    const dActions = delirium.ir!.clauses[0]!.actions.filter((a) => a.type === 'applyStatus');
    expect(dActions.map((a) => (a as Extract<typeof a, { type: 'applyStatus' }>).status).sort()).toEqual(['berserk', 'blind', 'confused', 'savage']);
    expect(delirium.tags).toEqual(expect.arrayContaining(['confused', 'blind', 'berserk', 'savage']));

    const acidBreath = analyzeSpell(spellByName('Acid Breath'));
    expect(acidBreath.applies).toEqual(expect.arrayContaining(['poisoned', 'burning']));
    expect(acidBreath.ir!.clauses[0]!.actions.filter((a) => a.type === 'applyStatus')).toHaveLength(2);
  });
});

describe('dodge and confusion fixtures', () => {
  it('models dodge traits with structured IR', () => {
    const agility = analyzeTrait(traitByName('Agility Aura'));
    expect(agility.modeled).toBe(true);
    expect(agility.tier).toBe('approx');
    expect(agility.assumptionIds).toContain('dodge.stacking');
    const aAction = agility.ir!.clauses[0]!.actions.find((a) => a.type === 'modifyDodge');
    expect(aAction).toMatchObject({ type: 'modifyDodge', mode: 'flat', value: 0.4, scope: 'allies' });

    const poof = analyzeTrait(traitByName('Poof!'));
    expect(poof.modeled).toBe(true);
    expect(poof.ir!.clauses).toHaveLength(2);
    const crit = poof.ir!.clauses[0]!.actions.find((a) => a.type === 'modifyCrit');
    const dodge = poof.ir!.clauses[0]!.actions.find((a) => a.type === 'modifyDodge');
    expect(crit).toMatchObject({ type: 'modifyCrit', stat: 'chance', mode: 'set', value: 1 });
    expect(dodge).toMatchObject({ type: 'modifyDodge', value: 0.9, independent: true });
    expect(poof.ir!.clauses[1]!.trigger).toBe('after_damage_taken');
    expect(poof.ir!.clauses[1]!.actions[0]).toMatchObject({ type: 'moveTimeline', to: 'bottom' });

    const bob = analyzeTrait(traitByName('Bob and Weave'));
    expect(bob.modeled).toBe(true);
    const bDodge = bob.ir!.clauses[0]!.actions.find((a) => a.type === 'modifyDodge');
    expect(bDodge).toMatchObject({ type: 'modifyDodge', value: 0.25, independent: true, scope: 'allies' });
    expect(bob.ir!.clauses[0]!.conditions.some((c) => c.type === 'perStack' && /buff/i.test(c.per ?? ''))).toBe(true);
    expect(bob.ir!.clauses[0]!.scaling?.per).toBe('buff');
    expect(bob.ir!.clauses[0]!.assumptionIds).toContain('dodge.stacking');

    const brawler = analyzeTrait(traitByName('Drunken Brawler'));
    expect(brawler.tier).toBe('exact');
    expect(brawler.ir!.clauses[0]!.trigger).toBe('after_dodged');
    expect(brawler.ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'extraAttack', kind: 'retaliate', multiplier: 0.4 });
    expect(brawler.tags).toContain('counter');

    const chase = analyzeTrait(traitByName('Chase Down'));
    expect(chase.modeled).toBe(true);
    expect(chase.tier).toBe('exact');
    expect(chase.ir!.clauses).toHaveLength(2);
    expect(chase.ir!.clauses[0]!.trigger).toBe('after_attack');
    expect(chase.ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'applyStatus', status: 'bleeding' });
    expect(chase.ir!.clauses[1]!.conditions).toContainEqual({ type: 'targetHasStatus', status: 'bleeding' });
    expect(chase.ir!.clauses[1]!.actions[0]).toMatchObject({ type: 'modifyDodge', mode: 'set', value: 0 });
    expect(chase.tags).toEqual(expect.arrayContaining(['bleeding', 'dodge']));
  });

  it('models confusion traits with full status lists and triggers', () => {
    const brainBash = analyzeTrait(traitByName('Brain Bash'));
    expect(brainBash.tier).toBe('exact');
    expect(brainBash.ir!.clauses[0]!.trigger).toBe('after_attack');
    const bbStatuses = brainBash.ir!.clauses[0]!.actions.filter((a) => a.type === 'applyStatus');
    expect(bbStatuses).toHaveLength(2);
    expect(bbStatuses[0]).toMatchObject({ status: 'confused', chance: 1 });
    expect(bbStatuses[1]).toMatchObject({ status: 'confused', chance: 0.5 });
    expect(bbStatuses[1]!.targetOverride).toMatchObject({ kind: 'adjacentEnemies', of: 'target' });

    const bigBrained = analyzeTrait(traitByName('Big Brained'));
    expect(bigBrained.modeled).toBe(true);
    expect(bigBrained.tier).toBe('exact');
    expect(bigBrained.ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'modifyRule', rule: 'statusImmunity', status: 'confused', scope: 'allies' });
    expect(bigBrained.tags).toContain('confused');

    const oulala = analyzeTrait(traitByName('Oulala'));
    expect(oulala.modeled).toBe(true);
    expect(oulala.ir!.clauses[0]!.conditions).toContainEqual({ type: 'targetHasStatus', status: 'confused' });
    expect(oulala.ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'modifyRule', rule: 'damageDealt', value: 1.5, scope: 'enemies' });
    expect(oulala.tags).toContain('confused');

    const brainZap = analyzeTrait(traitByName('Brain Zap'));
    expect(brainZap.tier).toBe('exact');
    expect(brainZap.ir!.clauses[0]!.trigger).toBe('after_enemy_dodge');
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
    expect(skreee.ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'applyStatus', status: 'confused', chance: 0.2, targetOverride: { kind: 'triggerSubject' } });

    const soup = analyzeTrait(traitByName('Soup-ffleyed'));
    expect(soup.ir!.clauses).toHaveLength(2);
    expect(soup.ir!.clauses[0]!.trigger).toBe('battle_start');
    expect(soup.ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'applyStatus', status: 'proficient' });
    expect(soup.ir!.clauses[1]!.trigger).toBe('after_attacked');
    expect(soup.ir!.clauses[1]!.actions[0]).toMatchObject({ type: 'applyStatus', status: 'confused', targetOverride: { kind: 'attacker' } });

    const stasisSpell = analyzeSpell(spellByName('Confusion'));
    expect(stasisSpell.modeled).toBe(true);
    expect(stasisSpell.applies).toEqual(['confused']);
    expect(stasisSpell.ir!.clauses[0]!.trigger).toBe('activated');
    expect(stasisSpell.ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'applyStatus', status: 'confused', chance: 0.5, targetOverride: { kind: 'allEnemies' } });
  });

  it('models confusion perks including rank scaling and multi-status clauses', () => {
    const bafflement = perkByName('Bafflement');
    const b1 = analyzePerk(bafflement, 1);
    const b4 = analyzePerk(bafflement, 4);
    const b10 = analyzePerk(bafflement, 10);
    expect(b1.modeled).toBe(true);
    expect(b1.ir!.clauses[0]!.target).toMatchObject({ kind: 'allEnemies', count: 1, select: 'random' });
    expect(b4.ir!.clauses[0]!.target).toMatchObject({ kind: 'allEnemies', count: 4, select: 'random' });
    expect(b10.ir!.clauses[0]!.target).toMatchObject({ kind: 'allEnemies', count: 6, select: 'random' });
    expect(b1.assumptionIds).toContain('parser.rank_scaling');
    expect(b1.ir!.clauses[0]!.scaling?.per).toBe('rank');
    expect(b1.ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'applyStatus', status: 'confused' });
    expect(b1.ir!.rank).toBe(1);

    const massHysteria = analyzePerk(perkByName('Mass Hysteria'), 1);
    expect(massHysteria.modeled).toBe(true);
    expect(massHysteria.tier).toBe('exact');
    const mhStatuses = massHysteria.ir!.clauses[0]!.actions.map((a) => (a.type === 'applyStatus' ? a.status : ''));
    expect(mhStatuses).toEqual(expect.arrayContaining(['blind', 'confused']));

    const hex = analyzePerk(perkByName('Hex'), 10);
    expect(hex.modeled).toBe(true);
    expect(hex.assumptionIds).toEqual(expect.arrayContaining(['parser.rank_scaling', 'parser.partial_text']));
    expect(hex.ir!.clauses[0]!.chance).toBeCloseTo(0.5, 5);
    expect(hex.ir!.clauses[0]!.conditions).toContainEqual({ type: 'targetHasStatus', status: 'confused' });
    const hexLow = analyzePerk(perkByName('Hex'), 2);
    expect(hexLow.ir!.clauses[0]!.chance).toBeCloseTo(0.1, 5);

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
    expect(mock.ir!.clauses[0]!.trigger).toBe('after_cast');
    expect(mock.ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'applyStatus', status: 'confused', chance: 0.25 });

    const celerity = analyzePerk(perkByName('Celerity'), 1);
    expect(celerity.tier).toBe('exact');
    expect(celerity.ir!.clauses[0]!.trigger).toBe('after_dodged');
    expect(celerity.ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'attack' });
  });
});

describe('perk rank scaling', () => {
  it('scales numeric values per rank with Maximum Bonus caps and records scaling metadata', () => {
    const hot = perkByName('Hot Streak');
    const h1 = analyzePerk(hot, 1);
    const h10 = analyzePerk(hot, 10);
    const h25 = analyzePerk(hot, 25);
    expect(h1.ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'modifyRule', rule: 'statusPotency', value: 0.02 });
    expect(h10.ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'modifyRule', rule: 'statusPotency', value: 0.2 });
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

    const conflagration = perkByName('Conflagration');
    expect(analyzePerk(conflagration, 30).conflagrationPct).toBeCloseTo(1, 5);
    expect(analyzePerk(conflagration, 30).ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'dealDamage', damageKind: 'indirect' });
    expect(analyzePerk(conflagration, 30).ir!.clauses[0]!.actions[0]).toMatchObject({ targetOverride: { kind: 'randomEnemy' } });

    const unity = perkByName('Unity');
    expect(analyzePerk(unity, 4).dealtPct.attack).toBeCloseTo(0.1, 5);
    expect(analyzePerk(unity, 20).dealtPct.attack).toBeCloseTo(0.2, 5);
    expect(analyzePerk(unity, 4).ir!.clauses[0]!.scaling?.per).toBe('ally');

    const hybridization = perkByName('Hybridization');
    expect(analyzePerk(hybridization, 5).statPct.attack).toBeCloseTo(0.05, 5);
    expect(analyzePerk(hybridization, 5).ir!.clauses[0]!.scaling?.per).toBe('ally');
  });
});

describe('relic rank passives', () => {
  it('models every Prime & Ventus rank with structured IR', () => {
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
    expect(model.modeled).toBe(true);
    expect(model.statBonus).toBe('speed');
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
    const c10 = parseRelicRankLineIR(star, byRank.get(10)!).clauses[0]!;
    expect(c10).toMatchObject({ tier: 'exact', trigger: 'after_defend' });
    expect(c10.actions[0]).toMatchObject({ type: 'applyStatus', status: 'confused', targetOverride: { kind: 'randomEnemy' } });

    const c20 = parseRelicRankLineIR(star, byRank.get(20)!).clauses[0]!;
    expect(c20.conditions).toContainEqual({ type: 'isDefending', source: 'self' });
    expect(c20.actions[0]).toMatchObject({ type: 'modifyRule', rule: 'statLoss', mode: 'set', value: 0 });

    const c30 = parseRelicRankLineIR(star, byRank.get(30)!).clauses[0]!;
    expect(c30.conditions).toContainEqual({ type: 'targetHasStatus', status: 'confused' });
    expect(c30.chance).toBe(0.5);
    expect(c30.actions[0]).toMatchObject({ type: 'modifyRule', rule: 'statGain' });

    const c40 = parseRelicRankLineIR(star, byRank.get(40)!).clauses[0]!;
    expect(c40.target).toMatchObject({ kind: 'statusFiltered', statuses: ['confused'], side: 'enemy', count: 1, select: 'random' });
    expect(c40.actions[0]).toMatchObject({ type: 'attack' });

    const c50 = parseRelicRankLineIR(star, byRank.get(50)!).clauses[0]!;
    expect(c50.actions[0]).toMatchObject({ type: 'modifyRule', rule: 'statusChance', value: 0.2, status: 'confused', scope: 'enemies', stacking: 'independent' });

    const c60 = parseRelicRankLineIR(star, byRank.get(60)!).clauses[0]!;
    expect(c60.conditions).toContainEqual({ type: 'isDefending', source: 'self' });
    expect(c60.actions[0]).toMatchObject({ type: 'modifyRule', rule: 'statusChance', value: 0.5, status: 'confused', scope: 'enemies' });

    const c70 = parseRelicRankLineIR(star, byRank.get(70)!).clauses[0]!;
    expect(c70.trigger).toBe('after_heal');
    expect(c70.conditions).toContainEqual({ type: 'targetHasStatus', status: 'confused' });
    expect(c70.chance).toBe(0.5);
    expect(c70.actions[0]).toMatchObject({ type: 'dealDamage' });

    const c80 = parseRelicRankLineIR(star, byRank.get(80)!).clauses[0]!;
    expect(c80.trigger).toBe('after_attack_damage');
    expect(c80.conditions).toContainEqual({ type: 'targetHasStatus', status: 'confused' });
    expect(c80.actions[0]).toMatchObject({ type: 'attack' });

    const c90 = parseRelicRankLineIR(star, byRank.get(90)!).clauses[0]!;
    expect(c90.conditions).toContainEqual({ type: 'isDefending', source: 'self' });
    expect(c90.actions[0]).toMatchObject({ type: 'avoidDamage', kind: 'any', mode: 'chance', chance: 0.1 });

    const c100 = parseRelicRankLineIR(star, byRank.get(100)!).clauses[0]!;
    expect(c100.tier).toBe('approx');
    expect(c100.actions[0]).toMatchObject({ type: 'applyStatus', status: 'confused', chance: 0.1 });

    const model = analyzeRelic(star, 100);
    expect(model.modeled).toBe(true);
    expect(model.statBonus).toBe('defense');
    expect(model.ir!.clauses).toHaveLength(10);
    expect(model.coverage).toMatchObject({ totalClauses: 10, exact: 6, approx: 4, unmodeled: 0 });
    expect(model.tier).toBe('approx');
    expect(model.tags).toEqual(expect.arrayContaining(['confused', 'status', 'avoidance', 'healing']));
  });
});

describe('artifact mods and gem properties', () => {
  it('models all 64 artifact mods with IR and legacy fields', () => {
    expect(data.artifactMods).toHaveLength(64);
    let trickCount = 0;
    let statCount = 0;
    let spellCount = 0;
    let traitCount = 0;
    for (const mod of data.artifactMods) {
      const model = analyzeArtifactMod(mod);
      expect(model.modeled, mod.id).toBe(true);
      expect(model.ir!.sourceKind).toBe('artifact-mod');
      expect(model.ir!.clauses).toHaveLength(1);
      expect(model.ir!.clauses[0]!.actions.some((a) => a.type !== 'doNothing'), mod.id).toBe(true);
      expect(model.coverage!.tier).not.toBe('unmodeled');
      expect(missingAssumptionIds(model.assumptionIds ?? [])).toEqual([]);
      if (mod.category === 'trick') trickCount += 1;
      if (mod.category === 'stat') {
        statCount += 1;
        expect(model.ir!.clauses[0]!.actions[0]!.type).toBe('modifyStats');
        expect(Object.keys(model.statPct).length).toBeGreaterThan(0);
      }
      if (mod.category === 'spell') {
        spellCount += 1;
        expect(model.ir!.clauses[0]!.actions[0]!.type).toBe('castSpell');
      }
      if (mod.category === 'trait') {
        traitCount += 1;
        expect(model.ir!.clauses[0]!.actions[0]!.type).toBe('grantTrait');
      }
      if (/ On Damage$/.test(mod.name)) {
        const clause = model.ir!.clauses[0]!;
        expect(clause.trigger).toBe('after_damage_dealt');
        expect(clause.actions[0]!.type).toBe('applyStatus');
        expect(clause.actions[0]!.chance).toBe(0.25);
        expect(clause.assumptionIds).toContain('parser.unstated_chance');
      }
    }
    expect(statCount).toBe(15);
    expect(spellCount).toBe(1);
    expect(traitCount).toBe(1);
    expect(trickCount).toBe(47);

    expect(analyzeArtifactMod(data.artifactMods.find((m) => m.name === 'Attack Damage')!).dealtPct.attack).toBeCloseTo(0.2, 5);
    expect(analyzeArtifactMod(data.artifactMods.find((m) => m.name === 'Spell Potency')!).dealtPct.spell).toBeCloseTo(0.2, 5);
    expect(analyzeArtifactMod(data.artifactMods.find((m) => m.name === 'Damage Reduction')!).takenLessPct).toBeCloseTo(0.15, 5);
    expect(analyzeArtifactMod(data.artifactMods.find((m) => m.name === 'Chaos Strength')!).classStrengthPct).toBeCloseTo(0.25, 5);
    expect(analyzeArtifactMod(data.artifactMods.find((m) => m.name === 'Dodge Chance')!).ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'modifyDodge', value: 0.1 });
    expect(analyzeArtifactMod(data.artifactMods.find((m) => m.name === 'Critical Chance')!).ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'modifyCrit', stat: 'chance', value: 0.1 });
    expect(analyzeArtifactMod(data.artifactMods.find((m) => m.id === 'artmod:confusedondamage')!).ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'applyStatus', status: 'confused', chance: 0.25 });
    expect(analyzeArtifactMod(data.artifactMods.find((m) => m.id === 'artmod:burningondamage')!).ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'applyStatus', status: 'burning' });
  });

  it('models all 28 gem properties with IR, trigger props and legacy fields', () => {
    expect(data.gemProps).toHaveLength(28);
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
    expect(byId('gemprop:increaseddamage').damagePctPerTier).toBe(0.01);
    expect(byId('gemprop:increaseddamage').ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'modifyRule', rule: 'damageDealt', value: 0.01 });
    expect(byId('gemprop:defensepenetration').defensePenPerTier).toBe(0.01);
    expect(byId('gemprop:castsonextraenemy').extraTarget).toBe(true);
    expect(byId('gemprop:swapchaos').classSwap).toBe('Chaos');
    expect(byId('gemprop:castonattack').ir!.clauses[0]).toMatchObject({ trigger: 'after_attack' });
    expect(byId('gemprop:castonattack').ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'castSpell', chance: 0.01 });
    expect(byId('gemprop:castondefend').ir!.clauses[0]!.trigger).toBe('after_defend');
    expect(byId('gemprop:castonheal').ir!.clauses[0]!.trigger).toBe('after_heal');
    expect(byId('gemprop:castonprovoke').ir!.clauses[0]!.trigger).toBe('after_provoke');
    expect(byId('gemprop:caststwice').ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'extraCast', chance: 0.01 });
    expect(byId('gemprop:attackafter').ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'attack', chance: 0.01 });
    expect(byId('gemprop:defendafter').ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'defend', chance: 0.01 });
    expect(byId('gemprop:provokeafter').ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'provoke', chance: 0.01 });
    expect(byId('gemprop:increasedhealing').ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'modifyRule', rule: 'healingDone', value: 0.01 });
    expect(byId('gemprop:duration').ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'modifyRule', rule: 'statusDuration', value: 1 });
    expect(byId('gemprop:morecharges').ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'modifyCharges' });
    expect(byId('gemprop:statpotency').ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'modifyRule', rule: 'statGain', value: 0.01 });
    for (const [id, stat] of [
      ['gemprop:potencyattack', 'attack'],
      ['gemprop:potencyhealth', 'health'],
      ['gemprop:potencydefense', 'defense'],
      ['gemprop:potencyspeed', 'speed'],
    ] as const) {
      expect(byId(id).ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'modifyRule', rule: 'spellPotency', stat, value: 0.01 });
      expect(byId(id).tier).toBe('approx');
    }
    for (const id of ['gemprop:cascading', 'gemprop:shared', 'gemprop:magnetic', 'gemprop:singular']) {
      const ir = byId(id).ir!;
      expect(ir.clauses[0]!.tier).toBe('approx');
      expect(ir.clauses[0]!.assumptionIds.length).toBeGreaterThan(0);
    }
  });
});

describe('card tier parsing', () => {
  it('models card tiers through the shared parser and keeps utility tiers unmodeled', () => {
    expect(data.cards.reduce((sum, c) => sum + c.tiers.length, 0)).toBe(465);
    expect(corpus.cardIrs).toHaveLength(465);
    for (const ir of corpus.cardIrs) {
      expect(ir.sourceKind).toBe('card-tier');
      expect(ir.tags).toContain('card');
    }
    const unmodeledReasons = corpus.cardIrs.flatMap((ir) => ir.clauses.filter((c) => c.tier === 'unmodeled').map((c) => c.unmodeledReason ?? ''));
    expect(unmodeledReasons.length).toBe(59);
    for (const reason of unmodeledReasons) {
      expect(reason).toMatch(/notoriety|glory|currency|loot|spawn|resources|experience/i);
    }

    const abom = cardByFamily('Abomination');
    const t1 = analyzeGenericText(`Abomination T1`, abom.tiers[0]!.text);
    const t1c = t1.ir!.clauses[0]!;
    expect(t1.tier).toBe('exact');
    expect(t1c.conditions).toContainEqual({ type: 'targetHasStatus', status: 'vulnerable' });
    expect(t1c.actions[0]).toMatchObject({ type: 'modifyRule', rule: 'damageTaken', value: 0.15, scope: 'enemies' });

    const t2 = analyzeGenericText(`Abomination T2`, abom.tiers[1]!.text);
    expect(t2.tier).toBe('approx');
    expect(t2.ir!.clauses[0]!.actions[0]).toMatchObject({ type: 'modifyDodge', value: -0.1, scope: 'enemies' });
    expect(t2.ir!.clauses[0]!.conditions).toContainEqual({ type: 'targetHasStatus', status: 'vulnerable' });

    const t3 = analyzeGenericText(`Abomination T3`, abom.tiers[2]!.text);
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
    expect(utility.modeled).toBe(false);
    expect(utility.tier).toBe('unmodeled');
  });
});

describe('Barrier absorption parser regression', () => {
  it('parses Barrier absorption wording as grantBarrier, never as spell damage', () => {
    for (const name of ['Divine Aegis', 'Holy Armor', 'Holy Bulwark', 'Mental Barrier', 'Corpse Shield']) {
      const model = analyzeSpell(spellByName(name));
      const actions = model.ir!.clauses.flatMap((clause) => clause.actions);
      expect(actions.some((a) => a.type === 'dealDamage'), `${name} should not deal damage`).toBe(false);
      expect(actions.some((a) => a.type === 'grantBarrier'), `${name} should grant Barrier`).toBe(true);
      expect(model.damage, `${name} legacy damage`).toBeNull();
    }
    // A real damage + Barrier spell keeps its damage action.
    const bloodShield = analyzeSpell(spellByName('Blood Shield'));
    expect(bloodShield.damage?.tier.key).toBe('large');
    expect(bloodShield.ir!.clauses.flatMap((c) => c.actions).some((a) => a.type === 'dealDamage')).toBe(true);
  });
});

describe('legacy model compatibility and helpers', () => {
  it('keeps legacy fields populated while exposing IR/coverage helpers', () => {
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
    expect(ashes.ir!.clauses[0]!.trigger).toBe('after_attack');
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

    // Spell applies and passive status lists use the shared 38-status registry without filtering.
    const allTraitModels = data.traits.slice(0, 150).map((t) => analyzeTrait(t));
    for (const m of allTraitModels) {
      expect(m.ir).toBeTruthy();
      expect(m.coverage).toBeTruthy();
      expect(m.tier).toBe(m.coverage!.tier);
    }
  });

  it('parses named traits, spells, perks, relic rank lines and artifact/gem IR with valid ids', () => {
    for (const ir of corpus.allIrs) {
      for (const clause of ir.clauses) {
        expect(TRIGGER_IDS).toContain(clause.trigger as TriggerId);
        for (const status of extractStatuses(clause.text)) {
          expect(STATUS_IDS).toContain(status as StatusId);
        }
      }
    }
    const relic = relicByName('Starwrath') as Relic;
    expect(relic.ranks).toHaveLength(10);
    expect(analyzeRelic(relic, 100).coverage!.totalClauses).toBe(10);
  });
});

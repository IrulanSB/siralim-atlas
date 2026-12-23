// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData, Build, Creature, Spell, Trait } from '../../../lib/types';
import { createEmptyBuild } from '../../../lib/build';
import { buildIndexes } from '../../../lib/sim/dataCore';
import { evaluateBuild } from '../../../lib/sim/evaluate';
import type { EffectAction, EffectClause, EffectIR, TargetSelector } from '../../../lib/sim/ir';
import type { TriggerId } from '../../../lib/sim/triggerRegistry';
import type { SimOptions } from '../../../lib/sim/types';
import { DEFAULT_SIM_OPTIONS, SIM_TRACE_FULL_MAX_EVENTS, SIM_TRACE_MAX_EVENTS } from '../../../lib/sim/types';

function readShard<T>(name: string): T {
  const url = new URL(`../../../../public/data/${name}.json`, import.meta.url);
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T;
}

const baseData: AppData = {
  meta: readShard('meta'), creatures: readShard('creatures'), traits: readShard('traits'), materials: readShard('materials'),
  spells: readShard('spells'), specs: readShard('specs'), perks: readShard('perks'), relics: readShard('relics'),
  cards: readShard('cards'), artifactMods: readShard('artifactMods'), gemProps: readShard('gemProps'),
  reference: readShard('reference'), rules: readShard('rules'), sharedBuilds: readShard('sharedBuilds'),
  scenarios: readShard('scenarios'),
};

function statBlock(health: number, attack: number, intelligence: number, defense: number, speed: number) {
  return { health, attack, intelligence, defense, speed, total: health + attack + intelligence + defense + speed };
}

function synthCreature(id: string, name: string, klass: string, stats: ReturnType<typeof statBlock>): Creature {
  return {
    id, name, family: 'TestFamily', race: 'TestFamily', klass, baseStats: stats,
    traitName: '', traitId: null, materialName: '', materialId: '', sprite: '', isNew2_0: false,
    masteryTrait: '', realmDepth: 0, acquisition: [], hasStats: true,
  } as unknown as Creature;
}

const TEST_CREATURES: Creature[] = [
  synthCreature('creature:causal-ally', 'Causal Ally', 'Chaos', statBlock(400000, 100, 100, 0, 2000)),
  synthCreature('creature:causal-buddy', 'Causal Buddy', 'Chaos', statBlock(400000, 100, 100, 0, 1000)),
  synthCreature('creature:causal-enemy-a', 'Causal Enemy A', 'Nature', statBlock(1_000_000, 200, 200, 0, 1)),
  synthCreature('creature:causal-enemy-b', 'Causal Enemy B', 'Life', statBlock(1_000_000, 200, 200, 0, 1)),
  synthCreature('creature:causal-brute-a', 'Causal Brute A', 'Death', statBlock(1_000_000, 300, 0, 0, 2000)),
  synthCreature('creature:causal-brute-b', 'Causal Brute B', 'Death', statBlock(1_000_000, 300, 0, 0, 2000)),
];

let irSeq = 0;
function makeClause(trigger: TriggerId, target: TargetSelector, actions: EffectAction[]): EffectClause {
  return {
    id: `causal-clause-${++irSeq}`, text: 'synthetic causal clause', trigger,
    conditions: [], target, actions, tier: 'exact', assumptionIds: [], tags: [],
  };
}

function makeWorld(traitName: string, clauses: EffectClause[]) {
  const traitId = 'trait:causal-test';
  const rawTrait = {
    id: traitId, name: traitName, text: '', textConfidence: 'verified', class: '', family: '', creature: '',
    materialName: '', materialId: '', slots: ['artifact'], doesNotStack: false, tags: [], acquisition: [],
    ir: { sourceKind: 'trait', sourceId: traitId, name: traitName, text: '', clauses, tags: [] } as EffectIR,
  } as unknown as Trait;
  const data: AppData = {
    ...baseData,
    creatures: [...baseData.creatures, ...TEST_CREATURES],
    traits: [...baseData.traits, rawTrait],
  };
  return { data, index: buildIndexes(data), traitId };
}

function buildWithParty(data: AppData, traitId: string, creatures: string[]): Build {
  const build = createEmptyBuild(data.meta.snapshot, 'Causal test');
  build.party = build.party.map((slot, i) => {
    if (i >= creatures.length) return { ...slot, creatureId: null, artifactTraitId: null };
    return { ...slot, creatureId: creatures[i]!, artifactTraitId: i === 0 ? traitId : null };
  });
  return build;
}

function encounter(creatures: string[]): SimOptions {
  return {
    ...DEFAULT_SIM_OPTIONS,
    level: 1,
    enemyLevel: 1,
    horizon: 1,
    scenario: 'custom',
    encounter: {
      waves: [creatures.map((creatureId) => ({ creatureId, level: 1, label: creatureId }))],
    },
  };
}

describe('engine causal trace annotations', () => {
  it('annotates Confused redirects only where the redirect is actually applied', () => {
    const traitName = 'Causal Confusion';
    const { data, index, traitId } = makeWorld(traitName, [
      makeClause('battle_start', { kind: 'allEnemies' }, [
        { type: 'applyStatus', status: 'confused', turns: 3, potency: 1 },
      ]),
    ]);
    // One slow ally (so enemies act first) vs two fast enemies so confusion can redirect to an ally enemy.
    const build = buildWithParty(data, traitId, ['creature:causal-buddy']);
    const opts = encounter(['creature:causal-brute-a', 'creature:causal-brute-b']);
    const result = evaluateBuild(build, data, index, opts, 'causal-confused');

    const bestAttacks = (result.best.trace?.events ?? []).filter((e) => e.kind === 'attack' && e.actorSide === 'enemy');
    const confused = bestAttacks.filter((e) => e.control === 'confused');
    expect(confused.length).toBeGreaterThan(0);
    expect(confused[0]!.note).toBe('Confused → redirected to ally');
    expect(confused[0]!.targetSide).toBe('enemy');

    const expectedAttacks = (result.expected.trace?.events ?? []).filter((e) => e.kind === 'attack' && e.actorSide === 'enemy' && e.control === 'confused');
    expect(expectedAttacks.length).toBeGreaterThan(0);
    expect(expectedAttacks[0]!.note).toBe('Confused → redirected to ally (weighted)');
    expect(expectedAttacks[0]!.targetSide).toBe('enemy');

    const worstAttacks = (result.worst.trace?.events ?? []).filter((e) => e.kind === 'attack' && e.actorSide === 'enemy');
    expect(worstAttacks.some((e) => e.control === 'confused')).toBe(false);
    expect(worstAttacks.some((e) => e.targetSide === 'ally')).toBe(true);
  });

  it('annotates Blinded random-target selection (real modeled behavior, not a miss)', () => {
    const traitName = 'Causal Blind';
    const { data, index, traitId } = makeWorld(traitName, [
      makeClause('battle_start', { kind: 'allAllies' }, [
        { type: 'applyStatus', status: 'blind', turns: 3, potency: 1 },
      ]),
    ]);
    const build = buildWithParty(data, traitId, ['creature:causal-ally', 'creature:causal-buddy']);
    const opts = encounter(['creature:causal-enemy-a', 'creature:causal-enemy-b']);
    const result = evaluateBuild(build, data, index, opts, 'causal-blind');

    for (const mode of ['expected', 'best', 'worst'] as const) {
      const attacks = (result[mode].trace?.events ?? []).filter((e) => (e.kind === 'attack' || e.kind === 'dodge') && e.actorSide === 'ally');
      const blinded = attacks.filter((e) => e.control === 'blind');
      expect(blinded.length, `${mode} blinded attacks`).toBeGreaterThan(0);
      const expectedNote = mode === 'expected' ? 'Blinded → random target (weighted)' : 'Blinded → random target';
      expect(blinded[0]!.note?.startsWith(expectedNote)).toBe(true);
      expect(blinded[0]!.targetSide).toBe('enemy');
    }
  });

  it('respects options.traceLimit (default 1200) and records the applied limit on the trace', async () => {
    // @ts-ignore -- seed helper is plain ESM outside src
    const { seedBuilds } = await import('../../../../scripts/tutorial/seed.mjs');
    const builds = seedBuilds() as Build[];
    const build = builds.find((b) => b.id === 'demo_anim_end');
    expect(build).toBeTruthy();
    const index = buildIndexes(baseData);
    const opts: SimOptions = {
      ...DEFAULT_SIM_OPTIONS,
      level: 100,
      horizon: 5,
      scenario: 'library',
      scenarioId: 'realm:pack:path-of-the-damned:rd415',
    };
    // Small explicit cap proves the option is honored without waiting on the heavy default run.
    const capped = evaluateBuild(build!, baseData, index, opts, 'numbers', ['expected']);
    expect(capped.expected.trace?.limit).toBe(SIM_TRACE_MAX_EVENTS);
    expect(capped.expected.trace!.events.length).toBeLessThanOrEqual(SIM_TRACE_MAX_EVENTS);
    const small = evaluateBuild(build!, baseData, index, { ...opts, traceLimit: 25 }, 'numbers', ['expected']);
    expect(small.expected.trace?.limit).toBe(25);
    expect(small.expected.trace?.events.length).toBe(25);
    expect(small.expected.trace?.truncated).toBe(true);
    // Same engine truth (outcome/turns) at both caps; only trace capture depth differs.
    expect(small.expected.outcome).toBe(capped.expected.outcome);

    expect(capped.expected.trace?.truncated).toBe(true);
    expect(capped.expected.trace!.events.length).toBe(SIM_TRACE_MAX_EVENTS);
    const full = evaluateBuild(build!, baseData, index, { ...opts, traceLimit: SIM_TRACE_FULL_MAX_EVENTS }, 'numbers', ['expected']);
    expect(full.expected.trace?.limit).toBe(SIM_TRACE_FULL_MAX_EVENTS);
    expect(full.expected.trace!.events.length).toBeGreaterThan(capped.expected.trace!.events.length);
    expect(full.expected.outcome).toBe(capped.expected.outcome);
    expect(full.expected.clearTurns).toBe(capped.expected.clearTurns);
  });
});

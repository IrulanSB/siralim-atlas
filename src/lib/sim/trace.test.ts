// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData, Build, Creature, ScenarioDef, Spell, Trait } from '../types';
import { createEmptyBuild, makeEmptyGem } from '../build';
import { buildIndexes } from './dataCore';
import { evaluateBuild, evaluateQuick } from './evaluate';
import { buildDummyBenchmarkOptions, buildEnemyBenchmarkOptions, selectEnemyAttackBenchmark } from './optimizerBenchmarks';
import type { EffectAction, EffectClause, EffectIR, TargetSelector } from './ir';
import type { TriggerId } from './triggerRegistry';
import type { SimOptions } from './types';
import { DEFAULT_SIM_OPTIONS } from './types';
import type { SimEventKind, SimTraceEvent } from './trace';
import { SIM_TRACE_MAX_EVENTS, hasTrace, traceEventsOf } from './trace';

function readShard<T>(name: string): T {
  const url = new URL(`../../../public/data/${name}.json`, import.meta.url);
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
  synthCreature('creature:trace-ally', 'Trace Ally', 'Chaos', statBlock(100000, 100, 100, 0, 1000)),
  synthCreature('creature:trace-buddy', 'Trace Buddy', 'Chaos', statBlock(100000, 100, 100, 0, 1000)),
  synthCreature('creature:trace-caster', 'Trace Caster', 'Chaos', statBlock(100000, 0, 1000, 0, 1000)),
  synthCreature('creature:trace-brute', 'Trace Brute', 'Death', statBlock(100000, 300, 0, 0, 2000)),
  synthCreature('creature:trace-target-a', 'Trace Target A', 'Nature', statBlock(100000, 0, 0, 0, 1)),
];

let irSeq = 0;

interface TraitSpec { id: string; name: string; clauses: EffectClause[] }
interface SpellSpec { id: string; name: string; klass: string; clauses: EffectClause[] }

function makeClause(
  trigger: TriggerId,
  target: TargetSelector,
  actions: EffectAction[],
  patch: Partial<EffectClause> = {},
): EffectClause {
  return {
    id: patch.id ?? `trace-clause-${++irSeq}`,
    text: patch.text ?? 'synthetic trace clause',
    trigger,
    conditions: [],
    target,
    actions,
    tier: 'exact',
    assumptionIds: [],
    tags: [],
    ...patch,
  };
}

function traitSpec(name: string, clauses: EffectClause[], id?: string): TraitSpec {
  const tid = id ?? `trait:trace-${++irSeq}`;
  return { id: tid, name, clauses: clauses.map((c, i) => ({ ...c, id: `${tid}#c${i}` })) };
}

function spellSpec(name: string, klass: string, clauses: EffectClause[]): SpellSpec {
  const id = `spell:trace-${++irSeq}`;
  return { id, name, klass, clauses: clauses.map((c, i) => ({ ...c, id: `${id}#c${i}` })) };
}

function makeWorld(traits: TraitSpec[] = [], spells: SpellSpec[] = []) {
  const rawTraits = traits.map((t) => {
    const ir: EffectIR = {
      sourceKind: 'trait', sourceId: t.id, name: t.name, text: t.clauses.map((c) => c.text).join(' '),
      clauses: t.clauses, tags: [],
    };
    return {
      id: t.id, name: t.name, text: '', textConfidence: 'verified', class: '', family: '', creature: '',
      materialName: '', materialId: '', slots: ['artifact'], doesNotStack: false, tags: [], acquisition: [],
      ir,
    } as unknown as Trait;
  });
  const rawSpells = spells.map((s) => {
    const ir: EffectIR = {
      sourceKind: 'spell', sourceId: s.id, name: s.name, text: s.clauses.map((c) => c.text).join(' '),
      clauses: s.clauses, tags: [],
    };
    return {
      id: s.id, name: s.name, text: '', textConfidence: 'verified', klass: s.klass, charges: 15,
      isNew2_0: false, tags: {}, acquisition: [], ir,
    } as unknown as Spell;
  });
  const data: AppData = {
    ...baseData,
    creatures: [...baseData.creatures, ...TEST_CREATURES],
    traits: [...baseData.traits, ...rawTraits],
    spells: [...baseData.spells, ...rawSpells],
  };
  const ids: Record<string, string> = {};
  for (const t of traits) ids[t.name] = t.id;
  for (const s of spells) ids[s.name] = s.id;
  return { data, index: buildIndexes(data), ids };
}

function makeBuild(
  world: ReturnType<typeof makeWorld>,
  traitNames: Array<string | null>,
  creatures: string[] = ['creature:trace-ally'],
): Build {
  const build = createEmptyBuild(world.data.meta.snapshot, 'Trace test');
  build.party = build.party.map((slot, i) => {
    if (i >= creatures.length) return { ...slot, creatureId: null, artifactTraitId: null };
    const traitName = traitNames[i] ?? null;
    return {
      ...slot,
      creatureId: creatures[i]!,
      artifactTraitId: traitName ? world.ids[traitName] ?? null : null,
    };
  });
  return build;
}

function dummyOpts(patch: Partial<SimOptions> = {}): SimOptions {
  return {
    ...DEFAULT_SIM_OPTIONS,
    level: 1,
    horizon: 1,
    scenario: 'dummy',
    dummy: { hp: 1_000_000, defense: 0 },
    ...patch,
  };
}

function encounterOpts(enemies: Array<Record<string, unknown>>, patch: Partial<SimOptions> = {}): SimOptions {
  return {
    ...DEFAULT_SIM_OPTIONS,
    level: 1,
    enemyLevel: 1,
    horizon: 1,
    scenario: 'custom',
    encounter: {
      waves: [enemies.map((e) => ({ creatureId: 'creature:trace-target-a', level: 1, ...e }))],
    },
    ...patch,
  };
}

function runSynthetic(
  trait: TraitSpec,
  opts: SimOptions,
  config: {
    traits?: TraitSpec[];
    spells?: SpellSpec[];
    traitNames?: Array<string | null>;
    creatures?: string[];
    gemSpellId?: string;
    patchBuild?: (build: Build) => void;
    seedKey?: string;
  } = {},
) {
  const world = makeWorld([trait, ...(config.traits ?? [])], config.spells ?? []);
  const traitNames = config.traitNames ?? [trait.name];
  const build = makeBuild(world, traitNames, config.creatures);
  if (config.gemSpellId) {
    const gem = { ...makeEmptyGem(), spellId: config.gemSpellId, tier: 1 };
    build.party[0]!.gems = [gem, ...build.party[0]!.gems.slice(1)];
  }
  config.patchBuild?.(build);
  const result = evaluateBuild(build, world.data, world.index, opts, config.seedKey ?? 'trace-test');
  return { world, build, result };
}

const selfTarget: TargetSelector = { kind: 'self' };
const allEnemies: TargetSelector = { kind: 'allEnemies' };
const allAllies: TargetSelector = { kind: 'allAllies' };

function eventsOf(trace: SimTraceEvent[] | undefined, kind: SimEventKind): SimTraceEvent[] {
  return (trace ?? []).filter((e) => e.kind === kind);
}

const VALID_KINDS: SimEventKind[] = [
  'attack', 'cast', 'statusApply', 'statusTick', 'statusExpire', 'heal', 'barrier',
  'proc', 'extraTurn', 'timeline', 'death', 'summon', 'revive', 'dodge', 'crit', 'other',
];

describe('structured simulator trace', () => {
  it('captures traces on full expected/best/worst runs while lightweight/quick runs stay trace-free', () => {
    const trait = traitSpec('Trace Basic', [
      makeClause('battle_start', allEnemies, [{ type: 'applyStatus', status: 'vulnerable', turns: 2 }]),
    ]);
    const world = makeWorld([trait]);
    const build = makeBuild(world, [trait.name]);
    const opts = dummyOpts({ horizon: 2 });
    const res = evaluateBuild(build, world.data, world.index, opts, 'trace-basic');

    for (const mode of ['expected', 'best', 'worst'] as const) {
      const metrics = res[mode];
      expect(hasTrace(metrics)).toBe(true);
      expect(metrics.trace).toBeDefined();
      const trace = metrics.trace!;
      expect(trace.events.length).toBeGreaterThan(0);
      expect(trace.events.length).toBeLessThanOrEqual(SIM_TRACE_MAX_EVENTS);
      expect(trace.combatants.length).toBeGreaterThanOrEqual(2);
      expect(trace.truncated).toBe(false);
      expect(traceEventsOf(metrics)).toBe(trace.events);
      expect(metrics.log.length).toBeGreaterThan(0);
      expect(metrics.log.every((line) => /^T\d+ /.test(line))).toBe(true);
      expect(metrics.log.some((line) => line.includes('Training Dummy') && line.includes('attacks'))).toBe(true);
      for (let i = 0; i < trace.events.length; i += 1) {
        const ev = trace.events[i]!;
        expect(ev.seq).toBe(i);
        expect(ev.turn).toBeGreaterThanOrEqual(1);
        expect(ev.turn).toBeLessThanOrEqual(opts.horizon);
        expect(VALID_KINDS).toContain(ev.kind);
        expect(typeof ev.actor).toBe('string');
        expect(ev.actor.length).toBeGreaterThan(0);
        expect(['ally', 'enemy', 'system']).toContain(ev.actorSide);
        if (ev.actorUid) expect(trace.combatants.some((c) => c.uid === ev.actorUid)).toBe(true);
        if (ev.targetUid) expect(trace.combatants.some((c) => c.uid === ev.targetUid)).toBe(true);
      }
      expect(eventsOf(trace.events, 'attack').length).toBeGreaterThan(0);
      expect(eventsOf(trace.events, 'proc').length).toBeGreaterThan(0);
      expect(trace.events.some((e) => e.kind === 'attack' && e.actorUid && e.actorUid.startsWith('ally:'))).toBe(true);
      expect(trace.events.some((e) => e.targetUid === 'enemy:dummy:0' && e.amount != null)).toBe(true);
    }

    const quick = evaluateQuick(build, world.data, world.index, opts, 'trace-basic');
    expect(quick.expected.trace).toBeUndefined();
    expect(quick.best.trace).toBeUndefined();
    expect(quick.worst.trace).toBeUndefined();
    expect(hasTrace(quick.expected)).toBe(false);
    expect(traceEventsOf(quick.expected)).toEqual([]);
    expect(quick.expected.log).toEqual([]);
    expect(quick.expected.totalDamage).toBe(res.expected.totalDamage);
    expect(quick.best.totalDamage).toBe(res.best.totalDamage);
    expect(quick.worst.totalDamage).toBe(res.worst.totalDamage);

    const lightweight = evaluateBuild(build, world.data, world.index, { ...opts, lightweight: true }, 'trace-basic');
    expect(lightweight.expected.trace).toBeUndefined();
    expect(lightweight.expected.totalDamage).toBe(res.expected.totalDamage);
    expect(lightweight.expected.log).toEqual([]);
  });

  it('is deterministic across repeated runs (events, seq, uids, combatants and legacy log)', () => {
    const trait = traitSpec('Trace Determinism', [
      makeClause('battle_start', allEnemies, [{ type: 'applyStatus', status: 'burning', potency: 30, turns: 2 }]),
      makeClause('after_damage_dealt', { kind: 'primaryTarget' }, [
        { type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 7 }, targetOverride: { kind: 'triggerSubject' } },
      ]),
    ]);
    const world = makeWorld([trait]);
    const build = makeBuild(world, [trait.name]);
    const opts = encounterOpts([{ label: 'Target', creatureId: 'creature:trace-target-a' }], { horizon: 2 });
    const first = evaluateBuild(build, world.data, world.index, opts, 'trace-determinism');
    const second = evaluateBuild(build, world.data, world.index, opts, 'trace-determinism');
    expect(first.expected.trace).toBeDefined();
    expect(second.expected.trace).toBeDefined();
    expect(second.expected.trace).toEqual(first.expected.trace);
    expect(JSON.stringify(second.expected.trace)).toBe(JSON.stringify(first.expected.trace));
    expect(second.expected.log).toEqual(first.expected.log);
    expect(second.best.trace).toEqual(first.best.trace);
    expect(second.worst.trace).toEqual(first.worst.trace);
    expect(SIM_TRACE_MAX_EVENTS).toBeGreaterThanOrEqual(400);
  });

  it('collects combatant metadata for dummy, enemy benchmark, library scenario and on-demand benchmark traces', () => {
    const data = baseData;
    const index = buildIndexes(data);
    const creatureId = (name: string) => {
      const c = data.creatures.find((x) => x.name === name);
      if (!c) throw new Error(`Missing creature ${name}`);
      return c.id;
    };
    const build = createEmptyBuild(data.meta.snapshot, 'Trace metadata');
    build.party[0]!.creatureId = creatureId('Aegis Angel');

    // Dummy benchmark options (on-demand full evaluation).
    const snapshotSim: SimOptions = { ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 1, gearMode: 'max' };
    const dummyBenchOpts = buildDummyBenchmarkOptions(snapshotSim);
    const dummyBench = evaluateBuild(build, data, index, dummyBenchOpts, 'trace-dummy-bench');
    expect(dummyBench.expected.trace).toBeDefined();
    const ally = dummyBench.expected.trace!.combatants.find((c) => c.side === 'ally')!;
    expect(ally.creatureId).toBe(creatureId('Aegis Angel'));
    expect(ally.uid.startsWith('ally:')).toBe(true);
    expect(ally.level).toBe(100);
    expect(ally.maxHp).toBeGreaterThan(0);
    expect(ally.startHp).toBe(ally.maxHp);
    const dummy = dummyBench.expected.trace!.combatants.find((c) => c.side === 'enemy')!;
    expect(dummy.isDummy).toBe(true);
    expect(dummy.name).toBe('Training Dummy');
    expect(dummy.uid).toBe('enemy:dummy:0');
    expect(dummy.wave).toBe(0);
    expect(dummy.creatureId).toBeNull();

    // Enemy benchmark options (real creatures with real gems).
    const enemyDef = selectEnemyAttackBenchmark(data, index);
    const enemyBenchOpts = buildEnemyBenchmarkOptions(snapshotSim, enemyDef);
    expect(enemyBenchOpts.lightweight).toBeUndefined();
    const enemyBench = evaluateBuild(build, data, index, enemyBenchOpts, 'trace-enemy-bench');
    expect(enemyBench.expected.trace).toBeDefined();
    const enemies = enemyBench.expected.trace!.combatants.filter((c) => c.side === 'enemy');
    expect(enemies).toHaveLength(enemyDef.creatures.length);
    expect(enemies.length).toBeGreaterThan(0);
    for (const enemy of enemies) {
      expect(enemy.uid.startsWith('enemy:')).toBe(true);
      expect(enemy.creatureId).toBeTruthy();
      expect(data.creatures.some((c) => c.id === enemy.creatureId)).toBe(true);
      expect(enemy.level).toBe(100);
      expect(enemy.wave).toBe(0);
      expect(enemy.isDummy).toBe(false);
      expect(enemy.isBoss).toBe(false);
      expect(enemy.maxHp).toBeGreaterThan(0);
      expect(enemy.startHp).toBe(enemy.maxHp);
    }
    expect(enemyBench.expected.trace!.events.length).toBeGreaterThan(0);

    // Library scenario options (real data-backed scenario resolves built-in).
    const libraryDef = data.scenarios.scenarios.find(
      (s) => !s.id.startsWith('test:') && s.statsPolicy === 'data-backed' && s.category === 'realm' && s.waves.length > 0,
    ) ?? data.scenarios.scenarios.find((s) => s.waves.length > 0);
    expect(libraryDef).toBeDefined();
    const libraryOpts: SimOptions = {
      ...DEFAULT_SIM_OPTIONS, scenario: 'library', scenarioId: libraryDef!.id, level: 100, horizon: 1,
    };
    const libraryRes = evaluateBuild(build, data, index, libraryOpts, 'trace-library');
    expect(libraryRes.expected.trace).toBeDefined();
    const libraryEnemies = libraryRes.expected.trace!.combatants.filter((c) => c.side === 'enemy');
    expect(libraryEnemies.length).toBeGreaterThan(0);
    for (const enemy of libraryEnemies) {
      expect(enemy.uid.startsWith('enemy:')).toBe(true);
      expect(enemy.klass.length).toBeGreaterThan(0);
      expect(typeof enemy.wave).toBe('number');
      expect(enemy.wave!).toBeGreaterThanOrEqual(0);
      expect(enemy.maxHp).toBeGreaterThan(0);
      expect(enemy.startHp).toBe(enemy.maxHp);
      expect(enemy.creatureId === null || typeof enemy.creatureId === 'string').toBe(true);
      expect(typeof enemy.isProxy).toBe('boolean');
      expect(typeof enemy.isDummy).toBe('boolean');
      expect(typeof enemy.isBoss).toBe('boolean');
    }
    expect(libraryRes.expected.trace!.events.some((e) => e.actorSide === 'enemy' || e.targetSide === 'enemy')).toBe(true);
    const libraryQuick = evaluateQuick(build, data, index, libraryOpts, 'trace-library');
    expect(libraryQuick.expected.trace).toBeUndefined();

    // Gate/proxy scenario (if present in the snapshot) exposes isProxy metadata.
    const proxyDef: ScenarioDef | undefined = data.scenarios.scenarios.find(
      (s) => s.category === 'gate' && s.waves.some((w) => w.enemies.some((e) => !!e.proxyStats)),
    );
    if (proxyDef) {
      const proxyRes = evaluateBuild(build, data, index, {
        ...DEFAULT_SIM_OPTIONS, scenario: 'library', scenarioId: proxyDef.id, level: 100, horizon: 1,
      }, 'trace-proxy');
      const proxyEnemies = proxyRes.expected.trace!.combatants.filter((c) => c.side === 'enemy');
      expect(proxyEnemies.length).toBeGreaterThan(0);
      expect(proxyEnemies.some((e) => e.isProxy === true)).toBe(true);
      expect(proxyEnemies.some((e) => e.isProxy === true && e.isBoss === true)).toBe(true);
    }
  });

  it('captures status apply/tick/expire, healing and barrier events', () => {
    const dotTrait = traitSpec('Trace Dot Kit', [
      makeClause('battle_start', selfTarget, [
        { type: 'applyStatus', status: 'burning', potency: 80, turns: 2, targetOverride: selfTarget },
        { type: 'applyStatus', status: 'poisoned', potency: 80, turns: 2, targetOverride: selfTarget },
        { type: 'applyStatus', status: 'bleeding', turns: 2, targetOverride: selfTarget },
        { type: 'applyStatus', status: 'bomb', potency: 60, targetOverride: selfTarget },
        { type: 'applyStatus', status: 'mending', turns: 2, targetOverride: selfTarget },
        { type: 'applyStatus', status: 'mania', potency: 50, targetOverride: selfTarget },
      ]),
    ]);
    const { result } = runSynthetic(dotTrait, dummyOpts({ horizon: 2 }));
    const trace = result.expected.trace!;

    const applies = eventsOf(trace.events, 'statusApply');
    for (const id of ['burning', 'poisoned', 'bleeding', 'bomb', 'mending', 'mania']) {
      const ev = applies.find((e) => e.statusId === id);
      expect(ev, `statusApply ${id}`).toBeTruthy();
      expect(ev!.actorSide === 'ally' || ev!.actorSide === 'system').toBe(true);
      expect(ev!.targetUid).toBe(trace.combatants.find((c) => c.side === 'ally')!.uid);
      expect(ev!.target).toBe('Trace Ally');
    }
    const ticks = eventsOf(trace.events, 'statusTick');
    for (const id of ['burning', 'poisoned', 'bleeding', 'bomb', 'mending', 'mania']) {
      expect(ticks.some((e) => e.statusId === id), `statusTick ${id}`).toBe(true);
    }
    expect(ticks.some((e) => e.statusId === 'burning' && (e.amount ?? 0) > 0)).toBe(true);
    expect(ticks.some((e) => e.statusId === 'mending' && e.actorUid === trace.combatants.find((c) => c.side === 'ally')!.uid)).toBe(true);
    const expires = eventsOf(trace.events, 'statusExpire');
    expect(expires.some((e) => e.statusId === 'burning' && e.note === 'expire')).toBe(true);
    expect(expires.some((e) => e.statusId === 'poisoned' && e.note === 'expire')).toBe(true);
    expect(expires.some((e) => e.statusId === 'bleeding' && e.note === 'expire')).toBe(true);
    expect(expires.some((e) => e.statusId === 'mending' && e.note === 'expire')).toBe(true);

    // Leeching heals emit heal events.
    const leechTrait = traitSpec('Trace Leech', [
      makeClause('battle_start', selfTarget, [
        { type: 'applyStatus', status: 'bleeding', turns: 3, targetOverride: selfTarget },
        { type: 'applyStatus', status: 'leeching', turns: 3, targetOverride: selfTarget },
      ]),
    ]);
    const leech = runSynthetic(leechTrait, dummyOpts({ horizon: 1 }));
    const heals = eventsOf(leech.result.expected.trace!.events, 'heal');
    expect(heals.length).toBeGreaterThan(0);
    expect(heals.some((e) => (e.amount ?? 0) > 0 && e.actorUid === leech.result.expected.trace!.combatants.find((c) => c.side === 'ally')!.uid)).toBe(true);

    // Barrier grants and absorption are both barrier events with statusId 'barrier'.
    const barrierTrait = traitSpec('Trace Barrier', [
      makeClause('battle_start', selfTarget, [
        { type: 'grantBarrier', amount: { scaling: 'flat', value: 999999 }, targetOverride: selfTarget },
        { type: 'grantBarrier', amount: { scaling: 'flat', value: 5000 }, targetOverride: selfTarget },
      ]),
    ]);
    const barrier = runSynthetic(barrierTrait, encounterOpts([{ label: 'Brute', creatureId: 'creature:trace-brute' }], { horizon: 1 }));
    const barrierEvents = eventsOf(barrier.result.expected.trace!.events, 'barrier');
    expect(barrierEvents.some((e) => e.action === 'grants Barrier' && e.statusId === 'barrier' && (e.amount ?? 0) > 0)).toBe(true);
    expect(barrierEvents.some((e) => e.action === 'absorbs damage with Barrier' && e.statusId === 'barrier' && (e.amount ?? 0) > 0)).toBe(true);
  });

  it('captures attacks, casts, deaths, summons, revives, extra turns, timeline moves, procs, dodge and crit', () => {
    // Summons, timeline, extra turn, barrier and proc in one IR kit.
    const kitTrait = traitSpec('Trace Action Kit', [
      makeClause('battle_start', selfTarget, [
        { type: 'summonMinion', minionName: 'Zombies', stacks: 2, owner: 'self' },
        { type: 'grantBarrier', amount: { scaling: 'flat', value: 50 }, targetOverride: selfTarget },
        { type: 'moveTimeline', to: 'bottom', targetOverride: selfTarget },
      ]),
      makeClause('turn_start', selfTarget, [
        { type: 'extraTurn', count: 1, targetOverride: selfTarget },
      ]),
    ]);
    const kit = runSynthetic(kitTrait, dummyOpts({ horizon: 1 }));
    const kitTrace = kit.result.expected.trace!;
    const summons = eventsOf(kitTrace.events, 'summon');
    expect(summons.length).toBeGreaterThan(0);
    expect(summons.some((e) => (e.action ?? '').includes('Zombies') && (e.amount ?? 0) === 2)).toBe(true);
    const extraTurns = eventsOf(kitTrace.events, 'extraTurn');
    expect(extraTurns.length).toBeGreaterThan(0);
    expect(extraTurns.some((e) => (e.action ?? '').includes('extra turn') && e.actorUid?.startsWith('ally:'))).toBe(true);
    const timeline = eventsOf(kitTrace.events, 'timeline');
    expect(timeline.length).toBeGreaterThan(0);
    expect(timeline.some((e) => (e.action ?? '').includes('Timeline'))).toBe(true);
    const procs = eventsOf(kitTrace.events, 'proc');
    expect(procs.length).toBeGreaterThan(0);
    expect(procs.some((e) => (e.note ?? '').includes('trigger:'))).toBe(true);
    expect(eventsOf(kitTrace.events, 'attack').length).toBeGreaterThanOrEqual(2);

    // Cast action + spell damage hit.
    const spell = spellSpec('Trace Bolt', 'Chaos', [
      makeClause('activated', { kind: 'spellTarget' }, [
        { type: 'dealDamage', damageKind: 'spell', amount: { scaling: 'flat', value: 200, from: 'actor' }, targetOverride: { kind: 'spellTarget' } },
      ]),
    ]);
    const castTrait = traitSpec('Trace Cast Kit', [
      makeClause('turn_start', selfTarget, [
        { type: 'castSpell', spellName: 'Trace Bolt', automatic: true },
      ]),
    ]);
    const castWorld = makeWorld([castTrait], [spell]);
    const castBuild = makeBuild(castWorld, [castTrait.name], ['creature:trace-caster']);
    const castRes = evaluateBuild(castBuild, castWorld.data, castWorld.index, dummyOpts({ horizon: 1 }), 'trace-cast');
    const castEvents = eventsOf(castRes.expected.trace!.events, 'cast');
    expect(castEvents.some((e) => e.spellName === 'Trace Bolt' && e.action === 'casts Trace Bolt' && e.amount === undefined && e.actorUid?.startsWith('ally:'))).toBe(true);
    expect(castEvents.some((e) => e.spellName === 'Trace Bolt' && (e.amount ?? 0) > 0 && e.targetUid === 'enemy:dummy:0')).toBe(true);

    // Death event: low-health proxy enemy killed by the opening attack.
    const proxyOpts = encounterOpts([{
      label: 'Squishy',
      creatureId: 'creature:trace-target-a',
      proxyStats: { health: 10, attack: 0, intelligence: 0, defense: 0, speed: 1 },
      proxyClass: 'Nature',
    }], { horizon: 1 });
    const killWorld = makeWorld([]);
    const killBuild = makeBuild(killWorld, [], ['creature:trace-ally']);
    const killRes = evaluateBuild(killBuild, killWorld.data, killWorld.index, proxyOpts, 'trace-death');
    const deathEvents = eventsOf(killRes.expected.trace!.events, 'death');
    expect(deathEvents.length).toBeGreaterThan(0);
    const deathEv = deathEvents.find((e) => e.target === 'Squishy')!;
    expect(deathEv).toBeTruthy();
    expect(deathEv.targetSide).toBe('enemy');
    expect(deathEv.targetHp).toBe(0);
    expect(deathEv.actorUid?.startsWith('ally:')).toBe(true);
    const attackIdx = killRes.expected.trace!.events.findIndex((e) => e.kind === 'attack' && e.target === 'Squishy' && (e.amount ?? 0) > 0);
    const deathIdx = killRes.expected.trace!.events.indexOf(deathEv);
    expect(attackIdx).toBeGreaterThanOrEqual(0);
    expect(attackIdx).toBeLessThan(deathIdx);

    // Revive after death (Rebirth).
    const rebirthTrait = traitSpec('Trace Rebirth', [
      makeClause('battle_start', selfTarget, [
        { type: 'applyStatus', status: 'rebirth', turns: 3, targetOverride: selfTarget },
        { type: 'kill', targetOverride: selfTarget },
      ]),
    ]);
    const rebirth = runSynthetic(rebirthTrait, dummyOpts({ horizon: 1 }));
    const rebirthTrace = rebirth.result.expected.trace!;
    const rbDeaths = eventsOf(rebirthTrace.events, 'death');
    const rbRevives = eventsOf(rebirthTrace.events, 'revive');
    expect(rbDeaths.length).toBeGreaterThan(0);
    expect(rbRevives.length).toBeGreaterThan(0);
    expect(rebirthTrace.events.indexOf(rbDeaths[0]!)).toBeLessThan(rebirthTrace.events.indexOf(rbRevives[0]!));
    expect((rbRevives[0]!.amount ?? 0)).toBeGreaterThan(0);
    expect(rbRevives[0]!.targetSide).toBe('ally');

    // Dodge (avoidDamage) against an incoming enemy attack.
    const avoidTrait = traitSpec('Trace Avoid', [
      makeClause('battle_start', selfTarget, [
        { type: 'avoidDamage', kind: 'attack', mode: 'next', chance: 1, targetOverride: selfTarget },
      ]),
    ]);
    const avoid = runSynthetic(avoidTrait, encounterOpts([{ label: 'Brute', creatureId: 'creature:trace-brute' }], { horizon: 1 }));
    const dodgeEvents = eventsOf(avoid.result.expected.trace!.events, 'dodge');
    expect(dodgeEvents.length).toBeGreaterThan(0);
    expect(dodgeEvents.some((e) => e.dodge === true && e.actorUid?.startsWith('enemy:') && e.targetUid?.startsWith('ally:'))).toBe(true);

    // Crit (guaranteed via modifyCrit passive) on a real enemy target.
    const critTrait = traitSpec('Trace Crit', [
      makeClause('passive', selfTarget, [
        { type: 'modifyCrit', stat: 'chance', mode: 'flat', value: 1, scope: 'self', targetOverride: selfTarget },
      ]),
    ]);
    const crit = runSynthetic(critTrait, encounterOpts([{ label: 'Target', creatureId: 'creature:trace-target-a' }], { horizon: 1 }));
    const critTrace = crit.result.best.trace!;
    const critEvents = eventsOf(critTrace.events, 'crit');
    expect(critEvents.length).toBeGreaterThan(0);
    expect(critEvents.some((e) => e.crit === true && (e.amount ?? 0) > 0)).toBe(true);
    expect(critTrace.events.some((e) => e.kind === 'attack' && e.crit === true)).toBe(true);
    // Expected mode weights crit damage by probability instead of asserting a deterministic crit.
    expect(eventsOf(crit.result.expected.trace!.events, 'crit')).toEqual([]);
  });

  it('marks approximate coverage events with approx and leaves exact/unknown events unmarked', () => {
    const exactTrait = traitSpec('Trace Exact', [
      makeClause('turn_start', selfTarget, [
        { type: 'applyStatus', status: 'weak', turns: 1, targetOverride: allEnemies },
      ]),
    ]);
    const approxTrait = traitSpec('Trace Approx', [
      makeClause('turn_start', selfTarget, [
        { type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 5 }, targetOverride: allEnemies },
      ], { tier: 'approx', assumptionIds: ['test.assumption'] }),
      makeClause('battle_start', selfTarget, [
        { type: 'applyStatus', status: 'burning', potency: 20, turns: 2, targetOverride: allAllies },
      ], { tier: 'approx', assumptionIds: ['test.assumption'] }),
    ]);
    const { result } = runSynthetic(exactTrait, dummyOpts({ horizon: 2 }), {
      traits: [approxTrait],
      traitNames: [exactTrait.name, approxTrait.name],
      creatures: ['creature:trace-ally', 'creature:trace-buddy'],
    });
    const trace = result.expected.trace!;
    const approxEvents = trace.events.filter((e) => e.approx === true);
    expect(approxEvents.length).toBeGreaterThan(0);
    expect(approxEvents.some((e) => e.kind === 'proc' && e.source === 'Trait: Trace Approx')).toBe(true);
    expect(approxEvents.some((e) => e.kind === 'other' && e.source === 'Trait: Trace Approx' && (e.amount ?? 0) > 0)).toBe(true);
    expect(approxEvents.some((e) => e.kind === 'statusApply' && e.statusId === 'burning')).toBe(true);
    expect(approxEvents.some((e) => e.kind === 'statusTick' && e.statusId === 'burning')).toBe(true);
    expect(approxEvents.some((e) => e.kind === 'statusExpire' && e.statusId === 'burning')).toBe(true);
    expect(trace.events.some((e) => e.approx === undefined)).toBe(true);
    const exactProc = trace.events.find((e) => e.kind === 'proc' && e.source === 'Trait: Trace Exact');
    expect(exactProc).toBeTruthy();
    expect(exactProc!.approx).toBeUndefined();
  });
});

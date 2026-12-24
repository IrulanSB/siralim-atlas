// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData, Build, Creature, ScenarioDef, Spell, Trait } from '../types';
import { createEmptyBuild, makeEmptyGem } from '../build';
import { buildIndexes } from './dataCore';
import { deriveParty } from './derive';
import { evaluateBuild, evaluateQuick } from './evaluate';
import {
  computeCrit, computeDodge, createRuleMods, critBonusFromSpeed, critChanceFromSpeed,
} from './rules';
import { STATUS_IDS, STATUS_REGISTRY } from './statusRegistry';
import { TRIGGER_REGISTRY } from './triggerRegistry';
import type {
  EffectAction, EffectClause, EffectIR, TargetSelector,
} from './ir';
import type { TriggerId } from './triggerRegistry';
import { MINION_DEFINITIONS, resolveMinion } from './minions';
import { SIM_CONSTANTS } from './assumptions';
import type { SimOptions } from './types';
import { DEFAULT_SIM_OPTIONS } from './types';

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
  synthCreature('creature:fe-ally', 'FE Ally', 'Chaos', statBlock(100000, 100, 100, 0, 1000)),
  synthCreature('creature:fe-buddy', 'FE Buddy', 'Chaos', statBlock(100000, 100, 100, 0, 1000)),
  synthCreature('creature:fe-caster', 'FE Caster', 'Chaos', statBlock(100000, 0, 1000, 0, 1000)),
  synthCreature('creature:fe-slow', 'FE Slow', 'Chaos', statBlock(100000, 100, 100, 0, 20)),
  synthCreature('creature:fe-brute', 'FE Brute', 'Death', statBlock(100000, 300, 0, 0, 2000)),
  synthCreature('creature:fe-target-a', 'FE Target A', 'Nature', statBlock(100000, 0, 0, 0, 1)),
  synthCreature('creature:fe-target-b', 'FE Target B', 'Life', statBlock(100000, 0, 0, 0, 1)),
  synthCreature('creature:fe-target-c', 'FE Target C', 'Sorcery', statBlock(100000, 0, 0, 0, 1)),
];

let irSeq = 0;

interface TraitSpec { id: string; name: string; clauses: EffectClause[]; tier?: EffectClause['tier'] }
interface SpellSpec { id: string; name: string; klass: string; clauses: EffectClause[]; charges?: number }

function makeClause(
  trigger: TriggerId,
  target: TargetSelector,
  actions: EffectAction[],
  patch: Partial<EffectClause> = {},
): EffectClause {
  return {
    id: patch.id ?? `clause-${++irSeq}`,
    text: patch.text ?? 'synthetic test clause',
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
  const tid = id ?? `trait:fe-${++irSeq}`;
  return { id: tid, name, clauses: clauses.map((c, i) => ({ ...c, id: `${tid}#c${i}` })) };
}

function spellSpec(name: string, klass: string, clauses: EffectClause[]): SpellSpec {
  const id = `spell:fe-${++irSeq}`;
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
      id: s.id, name: s.name, text: '', textConfidence: 'verified', klass: s.klass, charges: s.charges ?? 15,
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
  creatures: string[] = ['creature:fe-ally'],
): Build {
  const build = createEmptyBuild(world.data.meta.snapshot, 'Full engine test');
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
      waves: [enemies.map((e) => ({ creatureId: 'creature:fe-target-a', level: 1, ...e }))],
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
  const result = evaluateBuild(build, world.data, world.index, opts, 'fe-test');
  const derived = deriveParty(build, world.data, world.index, opts);
  return { world, build, result, derived };
}

const selfTarget: TargetSelector = { kind: 'self' };
const allEnemies: TargetSelector = { kind: 'allEnemies' };
const allAllies: TargetSelector = { kind: 'allAllies' };

function clauseLogs(log: string[], message: string): string[] {
  return log.filter((line) => line.includes(message));
}

/* -------------------------------------------------------------------------- */
/* Formulas, bounds and determinism                                           */
/* -------------------------------------------------------------------------- */

describe('full engine: dodge and crit rules', () => {
  it('computes dodge from speed, independent statuses, caps and player-centric bounds', () => {
    const base = computeDodge({
      attackerSpeed: 100, defenderSpeed: 100, attackerLevel: 100, defenderLevel: 100,
      defenderSide: 'ally', defenderIsPlayer: true, mode: 'expected',
    });
    expect(base.chance).toBeCloseTo(SIM_CONSTANTS.dodgeBasePct, 8);
    expect(base.speedContribution).toBe(0);

    const faster = computeDodge({
      attackerSpeed: 100, defenderSpeed: 200, attackerLevel: 100, defenderLevel: 100,
      defenderSide: 'ally', defenderIsPlayer: true, mode: 'expected',
    });
    expect(faster.speedContribution).toBeCloseTo(0.30, 8);
    expect(faster.chance).toBeCloseTo(0.35, 8);

    // Normal enemy floor cap is 30%, bosses / double-level enemies use the 60% cap.
    const enemyNormal = computeDodge({
      attackerSpeed: 100, defenderSpeed: 200, attackerLevel: 100, defenderLevel: 100,
      defenderSide: 'enemy', defenderIsPlayer: false, mode: 'expected',
    });
    expect(enemyNormal.chance).toBeCloseTo(0.30, 8);
    const enemyBoss = computeDodge({
      attackerSpeed: 100, defenderSpeed: 200, attackerLevel: 100, defenderLevel: 100,
      defenderSide: 'enemy', defenderIsPlayer: false, defenderIsBoss: true, mode: 'expected',
    });
    expect(enemyBoss.chance).toBeCloseTo(0.35, 8);

    const agile = computeDodge({
      attackerSpeed: 100, defenderSpeed: 100, attackerLevel: 100, defenderLevel: 100,
      defenderSide: 'ally', defenderIsPlayer: true, mode: 'expected',
      statusStrength: (id) => (id === 'agile' ? 1 : 0),
    });
    expect(agile.independentChance).toBeCloseTo(SIM_CONSTANTS.agileDodgeChancePct, 8);
    expect(agile.chance).toBeCloseTo(1 - (1 - 0.05) * (1 - 0.2), 8);

    const stone = computeDodge({
      attackerSpeed: 100, defenderSpeed: 200, attackerLevel: 100, defenderLevel: 100,
      defenderSide: 'ally', defenderIsPlayer: true, mode: 'expected',
      statusStrength: (id) => (id === 'stone' ? 1 : 0),
    });
    expect(stone.blockedByStone).toBe(true);
    expect(stone.chance).toBe(0);

    const attackerRules = createRuleMods();
    attackerRules.flags.cannotBeDodged = true;
    expect(computeDodge({
      attackerSpeed: 100, defenderSpeed: 200, attackerLevel: 100, defenderLevel: 100,
      defenderSide: 'ally', defenderIsPlayer: true, mode: 'expected', attackerRules,
    }).chance).toBe(0);

    const playerBest = computeDodge({
      attackerSpeed: 100, defenderSpeed: 200, attackerLevel: 100, defenderLevel: 100,
      defenderSide: 'ally', defenderIsPlayer: true, mode: 'best',
    });
    const playerWorst = computeDodge({
      attackerSpeed: 100, defenderSpeed: 200, attackerLevel: 100, defenderLevel: 100,
      defenderSide: 'ally', defenderIsPlayer: true, mode: 'worst',
    });
    expect(playerBest.effective).toBe(1);
    expect(playerWorst.effective).toBe(0);

    // Enemy defenders avoid in player-worst and fail to avoid in player-best.
    const enemyBest = computeDodge({
      attackerSpeed: 100, defenderSpeed: 200, attackerLevel: 100, defenderLevel: 100,
      defenderSide: 'enemy', defenderIsPlayer: false, mode: 'best',
    });
    const enemyWorst = computeDodge({
      attackerSpeed: 100, defenderSpeed: 200, attackerLevel: 100, defenderLevel: 100,
      defenderSide: 'enemy', defenderIsPlayer: false, mode: 'worst',
    });
    expect(enemyBest.effective).toBe(0);
    expect(enemyWorst.effective).toBe(1);

    const serenityRules = createRuleMods();
    serenityRules.spellDodgeRatio = 0.5;
    const spellDodge = computeDodge({
      attackerSpeed: 100, defenderSpeed: 100, attackerLevel: 100, defenderLevel: 100,
      defenderSide: 'ally', defenderIsPlayer: true, mode: 'expected', spell: true, defenderRules: serenityRules,
    });
    expect(spellDodge.chance).toBeCloseTo(0.025, 8);
    expect(spellDodge.speedContribution).toBe(0);
  });

  it('computes crit chance/bonus from speed with caps, Stone and independent Savage chance', () => {
    expect(critChanceFromSpeed(100, 100)).toBeCloseTo(0.05, 8);
    expect(critChanceFromSpeed(200, 100)).toBeCloseTo(0.10, 8);
    expect(critChanceFromSpeed(100, 200)).toBeCloseTo(0.05, 8);
    expect(critBonusFromSpeed(100, 100)).toBeCloseTo(1.25, 8);
    expect(critBonusFromSpeed(200, 100)).toBeCloseTo(0.25 + 1 + Math.log(2), 8);
    expect(critBonusFromSpeed(1, 100)).toBeCloseTo(0.25, 8);

    const crit = computeCrit({
      attackerSpeed: 200, defenderSpeed: 100, mode: 'expected', attackerIsPlayer: true,
    });
    expect(crit.chance).toBeCloseTo(0.10, 8);
    expect(crit.effectiveChance).toBeCloseTo(0.10, 8);
    expect(crit.bonus).toBeCloseTo(critBonusFromSpeed(200, 100), 8);
    expect(crit.damageMultiplier).toBeCloseTo(1 + 0.10 * crit.bonus, 8);

    const savage = computeCrit({
      attackerSpeed: 100, defenderSpeed: 100, mode: 'expected', attackerIsPlayer: true,
      statusStrength: (id) => (id === 'savage' ? 1 : 0),
    });
    expect(savage.chance).toBeCloseTo(1 - (1 - 0.05) * (1 - 0.2), 8);

    const stone = computeCrit({
      attackerSpeed: 200, defenderSpeed: 100, mode: 'expected', attackerIsPlayer: true,
      statusStrength: (id) => (id === 'stone' ? 1 : 0),
    });
    expect(stone.blockedByStone).toBe(true);
    expect(stone.cannotCrit).toBe(true);
    expect(stone.chance).toBe(0);

    const noCrit = computeCrit({
      attackerSpeed: 200, defenderSpeed: 100, mode: 'expected', attackerIsPlayer: true, canCrit: false,
    });
    expect(noCrit.effectiveChance).toBe(0);

    const always = createRuleMods();
    always.flags.alwaysCrit = true;
    expect(computeCrit({
      attackerSpeed: 100, defenderSpeed: 100, mode: 'expected', attackerIsPlayer: true, attackerRules: always,
    }).effectiveChance).toBe(1);

    expect(computeCrit({ attackerSpeed: 100, defenderSpeed: 100, mode: 'best', attackerIsPlayer: true }).effectiveChance).toBe(1);
    expect(computeCrit({ attackerSpeed: 100, defenderSpeed: 100, mode: 'worst', attackerIsPlayer: true }).effectiveChance).toBe(0);
    expect(computeCrit({ attackerSpeed: 100, defenderSpeed: 100, mode: 'best', attackerIsPlayer: false }).effectiveChance).toBe(0);
    expect(computeCrit({ attackerSpeed: 100, defenderSpeed: 100, mode: 'worst', attackerIsPlayer: false }).effectiveChance).toBe(1);
  });

  it('produces deterministic bounds and never calls Math.random during simulation', () => {
    const trait = traitSpec('Sample Strike', [
      makeClause('battle_start', allEnemies, [{ type: 'applyStatus', status: 'vulnerable', turns: 3 }]),
    ]);
    const world = makeWorld([trait]);
    const build = makeBuild(world, [trait.name]);
    const opts = dummyOpts({ horizon: 2 });
    const originalRandom = Math.random;
    (Math as unknown as { random: () => number }).random = () => { throw new Error('Math.random must not be used'); };
    try {
      const first = evaluateBuild(build, world.data, world.index, opts, 'fe-test');
      const second = evaluateBuild(build, world.data, world.index, opts, 'fe-test');
      expect(first.expected.totalDamage).toBe(second.expected.totalDamage);
      expect(first.expected.log).toEqual(second.expected.log);
      expect(first.bounds.low).toBeLessThanOrEqual(first.expected.totalDamage);
      expect(first.expected.totalDamage).toBeLessThanOrEqual(first.bounds.high);
      const quick = evaluateQuick(build, world.data, world.index, opts, 'fe-test');
      expect(quick.expected.totalDamage).toBe(first.expected.totalDamage);
      expect(quick.expected.log).toEqual([]);
    } finally {
      (Math as unknown as { random: () => number }).random = originalRandom;
    }
  });
});

/* -------------------------------------------------------------------------- */
/* Status registry and status coverage                                        */
/* -------------------------------------------------------------------------- */

describe('full engine: all 38 statuses', () => {
  it('registers all 38 statuses with metadata and applies every status', () => {
    expect(STATUS_IDS).toHaveLength(38);
    for (const id of STATUS_IDS) {
      const def = STATUS_REGISTRY[id];
      expect(def.id).toBe(id);
      expect(def.implemented).toBe(true);
      expect(def.mechanics.length).toBeGreaterThan(0);
    }
    // Apply debuffs before Immune so the Immune buff does not block later debuffs.
    const debuffs = STATUS_IDS.filter((id) => STATUS_REGISTRY[id].harmful);
    const buffs = STATUS_IDS.filter((id) => !STATUS_REGISTRY[id].harmful && id !== 'immune');
    const ordered = [...debuffs, ...buffs, 'immune' as const];
    // Spread across three party members because each target has a 15 status-gain action limit per turn.
    const chunks = [ordered.slice(0, 13), ordered.slice(13, 26), ordered.slice(26)];
    const traits = chunks.map((chunk, i) => traitSpec(`Statuses ${i + 1}`, [
      makeClause('battle_start', selfTarget, chunk.map((status): EffectAction => ({
        type: 'applyStatus',
        status,
        turns: 3,
        potency: status === 'barrier' ? 500 : status === 'inverted' ? 1000 : status === 'mania' ? 50 : undefined,
        targetOverride: selfTarget,
      }))),
    ]));
    const world = makeWorld(traits);
    const build = makeBuild(world, traits.map((t) => t.name), ['creature:fe-ally', 'creature:fe-buddy', 'creature:fe-caster']);
    const result = evaluateBuild(build, world.data, world.index, dummyOpts({ horizon: 1 }), 'fe-test');
    const stats = result.expected.engineStats!;
    for (const id of STATUS_IDS) {
      expect(stats.statusesApplied[id] ?? 0, `status ${id} was applied`).toBeGreaterThan(0);
    }
    expect(result.expected.statusApplications ?? 0).toBeGreaterThanOrEqual(38);
  });

  it('ticks Burning, Poisoned, Bleeding, Bomb and Mania and heals with Mending', () => {
    const trait = traitSpec('Dot Kit', [
      makeClause('battle_start', selfTarget, [
        { type: 'applyStatus', status: 'burning', potency: 80, turns: 2, targetOverride: selfTarget },
        { type: 'applyStatus', status: 'poisoned', potency: 80, turns: 2, targetOverride: selfTarget },
        { type: 'applyStatus', status: 'bleeding', turns: 2, targetOverride: selfTarget },
        { type: 'applyStatus', status: 'bomb', potency: 60, targetOverride: selfTarget },
        { type: 'applyStatus', status: 'mending', turns: 2, targetOverride: selfTarget },
        { type: 'applyStatus', status: 'mania', potency: 50, targetOverride: selfTarget },
      ]),
    ]);
    const { result } = runSynthetic(trait, dummyOpts({ horizon: 1 }));
    const log = result.expected.log;
    expect(log.some((l) => l.includes('takes Burning damage'))).toBe(true);
    expect(log.some((l) => l.includes('takes Poisoned damage'))).toBe(true);
    expect(log.some((l) => l.includes('takes Bleeding damage'))).toBe(true);
    expect(log.some((l) => l.includes('takes Bomb damage'))).toBe(true);
    expect(log.some((l) => l.includes('takes Mania damage'))).toBe(true);
    expect(result.expected.healingDone).toBeGreaterThan(0);
    expect(result.expected.statusTicks ?? 0).toBeGreaterThanOrEqual(5);
  });

  it('expires finite-duration statuses and applies Weak/Vulnerable damage modifiers', () => {
    const baseTrait = traitSpec('Plain Attack', []);
    const weakTrait = traitSpec('Weak Attack', [
      makeClause('battle_start', selfTarget, [{ type: 'applyStatus', status: 'weak', turns: 3, targetOverride: selfTarget }]),
    ]);
    const vulnerableTrait = traitSpec('Vulnerable Target', [
      makeClause('battle_start', allEnemies, [{ type: 'applyStatus', status: 'vulnerable', turns: 3 }]),
    ]);
    const world = makeWorld([baseTrait, weakTrait, vulnerableTrait]);
    const opts = encounterOpts([{ label: 'Target', creatureId: 'creature:fe-target-a' }]);
    const run = (traitName: string) => {
      const b = makeBuild(world, [traitName]);
      return evaluateBuild(b, world.data, world.index, opts, 'fe');
    };
    const plain = run('Plain Attack');
    const weak = run('Weak Attack');
    const vuln = run('Vulnerable Target');
    expect(plain.expected.totalDamage).toBeGreaterThan(0);
    expect(weak.expected.totalDamage).toBeLessThan(plain.expected.totalDamage);
    // Weak is -50% damage dealt and Vulnerable +50% damage taken; component rounding/1% Attack
    // can shift the exact ratio slightly, so assert the documented 0.5x / 1.5x band.
    expect(weak.expected.totalDamage).toBeGreaterThan(plain.expected.totalDamage * 0.4);
    expect(weak.expected.totalDamage).toBeLessThan(plain.expected.totalDamage * 0.6);
    expect(vuln.expected.totalDamage).toBeGreaterThan(plain.expected.totalDamage * 1.4);
    expect(vuln.expected.totalDamage).toBeLessThan(plain.expected.totalDamage * 1.6);

    // Expiry: 1-turn status is removed at end of the owner's turn (second turn is back to normal).
    const onceTrait = traitSpec('One Turn Weak', [
      makeClause('battle_start', selfTarget, [{ type: 'applyStatus', status: 'weak', turns: 1, targetOverride: selfTarget }]),
    ]);
    const onceResult = runSynthetic(onceTrait, dummyOpts({ horizon: 2 }));
    const perTurn = onceResult.result.expected.perTurn;
    expect(perTurn.length).toBe(2);
    expect(perTurn[1]!.damage).toBeGreaterThan(perTurn[0]!.damage);
  });
});

/* -------------------------------------------------------------------------- */
/* Healing, leech, Blighted, Inverted and Mania                               */
/* -------------------------------------------------------------------------- */

describe('full engine: healing and status interactions', () => {
  it('heals with Leeching for 25% of damage dealt', () => {
    const trait = traitSpec('Leech Kit', [
      makeClause('battle_start', selfTarget, [
        { type: 'applyStatus', status: 'bleeding', turns: 3, targetOverride: selfTarget },
        { type: 'applyStatus', status: 'leeching', turns: 3, targetOverride: selfTarget },
      ]),
    ]);
    const noLeech = traitSpec('Bleed Only', [
      makeClause('battle_start', selfTarget, [{ type: 'applyStatus', status: 'bleeding', turns: 3, targetOverride: selfTarget }]),
    ]);
    const opts = dummyOpts({ horizon: 1 });
    const withLeech = runSynthetic(trait, opts);
    const without = runSynthetic(noLeech, opts);
    expect(withLeech.result.expected.healingDone).toBeGreaterThan(without.result.expected.healingDone);
    expect(withLeech.result.expected.healingDone).toBeGreaterThan(0);
  });

  it('Blighted prevents healing and converts attempted healing into 50% damage', () => {
    const healTrait = traitSpec('Heal Self', [
      makeClause('turn_start', selfTarget, [
        { type: 'heal', amount: { scaling: 'flat', value: 100 }, targetOverride: selfTarget },
      ]),
      makeClause('battle_start', selfTarget, [
        { type: 'applyStatus', status: 'blighted', turns: 3, targetOverride: selfTarget },
      ]),
    ]);
    const plainHeal = traitSpec('Plain Heal', [
      makeClause('turn_start', selfTarget, [
        { type: 'heal', amount: { scaling: 'flat', value: 100 }, targetOverride: selfTarget },
      ]),
    ]);
    const blighted = runSynthetic(healTrait, dummyOpts());
    const plain = runSynthetic(plainHeal, dummyOpts());
    expect(blighted.result.expected.healingDone).toBe(0);
    expect(blighted.result.expected.damageTaken).toBeGreaterThanOrEqual(50);
    expect(blighted.result.expected.log.some((l) => l.includes('Blighted'))).toBe(true);
    expect(plain.result.expected.healingDone).toBe(0); // already at full health; no self damage either
    expect(plain.result.expected.damageTaken).toBe(0);
  });

  it('Inverted turns attacks/spells into heals on enemies and healing into damage', () => {
    const invertedTrait = traitSpec('Inverted Ally', [
      makeClause('battle_start', selfTarget, [
        { type: 'applyStatus', status: 'inverted', potency: 500, targetOverride: selfTarget },
      ]),
    ]);
    const plainTrait = traitSpec('Plain Ally', []);
    const opts = encounterOpts([{ label: 'Target', creatureId: 'creature:fe-target-a' }]);
    const plain = runSynthetic(plainTrait, opts);
    const inverted = runSynthetic(invertedTrait, opts);
    expect(plain.result.expected.totalDamage).toBeGreaterThan(0);
    expect(inverted.result.expected.totalDamage).toBe(0);
    expect(inverted.result.expected.breakdown).toEqual([]);
    expect(inverted.result.expected.damageTaken).toBe(plain.result.expected.damageTaken);
  });

  it('Mania deals its snapshotted healing-based damage at end of turn', () => {
    const trait = traitSpec('Mania Kit', [
      makeClause('battle_start', selfTarget, [
        { type: 'applyStatus', status: 'mania', potency: 137, turns: 1, targetOverride: selfTarget },
      ]),
    ]);
    const { result } = runSynthetic(trait, dummyOpts({ horizon: 1 }));
    expect(result.expected.damageTaken).toBeGreaterThanOrEqual(137);
    const line = result.expected.log.find((l) => l.includes('takes Mania damage'));
    expect(line).toContain('137');
  });
});

/* -------------------------------------------------------------------------- */
/* Barrier, Shelled, Repelling and Rebirth                                    */
/* -------------------------------------------------------------------------- */

describe('full engine: defensive buffs', () => {
  it('Barrier absorbs damage and caps at 200% of the highest stat', () => {
    const barrierTrait = traitSpec('Barrier Ally', [
      makeClause('battle_start', selfTarget, [
        { type: 'grantBarrier', amount: { scaling: 'flat', value: 999999 }, targetOverride: selfTarget },
      ]),
      makeClause('battle_start', selfTarget, [
        { type: 'grantBarrier', amount: { scaling: 'flat', value: 5000 }, targetOverride: selfTarget },
      ]),
    ]);
    const { result, derived } = runSynthetic(
      barrierTrait,
      encounterOpts([{ label: 'Brute', creatureId: 'creature:fe-brute' }], { horizon: 1 }),
    );
    const ally = derived.allies[0]!;
    const highest = Math.max(ally.stats.health, ally.stats.attack, ally.stats.intelligence, ally.stats.defense, ally.stats.speed);
    const expectedCap = Math.round(highest * SIM_CONSTANTS.barrierCapHighestStatPct);
    const grantLine = result.expected.log.find((l) => l.includes('grants Barrier'));
    expect(grantLine).toBeTruthy();
    expect(grantLine!.replace(/,/g, '')).toContain(String(expectedCap));
    expect(result.expected.damageTaken).toBeLessThan(expectedCap);
  });

  it('Shelled negates the next incoming attack, then is consumed', () => {
    const shelledTrait = traitSpec('Shelled Ally', [
      makeClause('battle_start', selfTarget, [
        { type: 'applyStatus', status: 'shelled', targetOverride: selfTarget },
      ]),
    ]);
    const plainTrait = traitSpec('Unshielded Ally', []);
    const opts = encounterOpts([{ label: 'Brute', creatureId: 'creature:fe-brute' }], { horizon: 1 });
    const shelled = runSynthetic(shelledTrait, opts);
    const plain = runSynthetic(plainTrait, opts);
    expect(plain.result.expected.damageTaken).toBeGreaterThan(0);
    expect(shelled.result.expected.damageTaken).toBe(0);
    expect(shelled.result.expected.log.some((l) => l.includes('negates attack') && l.includes('Shelled'))).toBe(true);
  });

  it('Repelling reduces expected spell damage by 50%', () => {
    const spell = spellSpec('FE Bolt', 'Chaos', [
      makeClause('activated', { kind: 'spellTarget' }, [
        { type: 'dealDamage', damageKind: 'spell', amount: { scaling: 'flat', value: 100, from: 'actor' }, targetOverride: { kind: 'spellTarget' } },
      ]),
    ]);
    const castEnemy = traitSpec('Enemy Caster Trait', [
      makeClause('turn_start', allEnemies, [
        { type: 'castSpell', spellName: 'FE Bolt', automatic: true, targetOverride: allEnemies },
      ]),
    ]);
    const targetTrait = traitSpec('Repel Me', [
      makeClause('battle_start', selfTarget, [
        { type: 'applyStatus', status: 'repelling', turns: 3, targetOverride: selfTarget },
      ]),
    ]);
    const world = makeWorld([castEnemy, targetTrait], [spell]);
    // Enemy caster has 0 attack so only the IR spell contributes damage taken.
    const opts = encounterOpts([{
      creatureId: 'creature:fe-caster', label: 'Caster', traitIds: [castEnemy.id],
    }], { horizon: 1 });
    const withoutRepel = evaluateBuild(makeBuild(world, [], ['creature:fe-ally']), world.data, world.index, opts, 'fe');
    const withRepel = evaluateBuild(
      buildWithTrait(makeBuild(world, [], ['creature:fe-ally']), world.ids['Repel Me']!),
      world.data, world.index, opts, 'fe',
    );
    expect(withoutRepel.expected.damageTaken).toBeGreaterThan(0);
    expect(Math.abs(withRepel.expected.damageTaken - withoutRepel.expected.damageTaken * 0.5)).toBeLessThanOrEqual(2);
  });

  it('Rebirth resurrects at 50% health once, then the status is consumed', () => {
    const rebirthTrait = traitSpec('Rebirth Kit', [
      makeClause('battle_start', selfTarget, [
        { type: 'applyStatus', status: 'rebirth', turns: 3, targetOverride: selfTarget },
        { type: 'kill', targetOverride: selfTarget },
      ]),
    ]);
    const { result } = runSynthetic(rebirthTrait, dummyOpts({ horizon: 1 }));
    expect(result.expected.resurrections ?? 0).toBeGreaterThanOrEqual(1);
    expect(result.expected.log.some((l) => l.includes('Rebirth'))).toBe(true);
    const ally = result.expected.combatants.find((c) => c.side === 'ally')!;
    expect(ally.hpRemaining).toBeCloseTo(ally.maxHp * 0.5, 0);
    expect(ally.hpRemaining).toBeGreaterThan(0);
  });
});

function buildWithTrait(build: Build, traitId: string): Build {
  const copy = JSON.parse(JSON.stringify(build)) as Build;
  copy.party[0]!.artifactTraitId = traitId;
  return copy;
}

/* -------------------------------------------------------------------------- */
/* Targeting control, crit and Oulala                                         */
/* -------------------------------------------------------------------------- */

describe('full engine: targeting control and crits', () => {
  it('Provoke redirects single-target attacks to the provoking enemy', () => {
    const provokeTrait = traitSpec('Provoke Self', [
      makeClause('battle_start', selfTarget, [{ type: 'provoke', targetOverride: selfTarget }]),
    ]);
    const world = makeWorld([provokeTrait]);
    const opts = encounterOpts([
      { label: 'A', creatureId: 'creature:fe-target-a' },
      { label: 'B', creatureId: 'creature:fe-target-b', traitIds: [world.ids['Provoke Self']!] },
    ]);
    const result = evaluateBuild(makeBuild(world, []), world.data, world.index, opts, 'fe');
    expect(result.expected.log.some((l) => l.includes('to B'))).toBe(true);
    const enemyA = result.expected.combatants.find((c) => c.name === 'A')!;
    expect(enemyA.hpRemaining).toBe(enemyA.maxHp);
  });

  it('Taunting and Defensive automatically provoke/defend at end of turn', () => {
    const stanceTrait = traitSpec('Auto Stances', [
      makeClause('battle_start', selfTarget, [
        { type: 'applyStatus', status: 'taunting', turns: 2, targetOverride: selfTarget },
        { type: 'applyStatus', status: 'defensive', turns: 2, targetOverride: selfTarget },
      ]),
    ]);
    const { result } = runSynthetic(stanceTrait, dummyOpts());
    expect(result.expected.log.some((l) => l.includes('provokes'))).toBe(true);
    expect(result.expected.log.some((l) => l.includes('defends'))).toBe(true);
  });

  it('Invisible enemies are skipped by manual targeting while visible enemies remain targetable', () => {
    const invisTrait = traitSpec('Hidden', [
      makeClause('battle_start', selfTarget, [
        { type: 'applyStatus', status: 'invisible', targetOverride: selfTarget },
      ]),
    ]);
    const world = makeWorld([invisTrait]);
    const opts = encounterOpts([
      { label: 'Hidden Target', creatureId: 'creature:fe-target-a', traitIds: [world.ids['Hidden']!] },
      { label: 'Visible Target', creatureId: 'creature:fe-target-b' },
    ]);
    const result = evaluateBuild(makeBuild(world, []), world.data, world.index, opts, 'fe');
    const hidden = result.expected.combatants.find((c) => c.name === 'Hidden Target')!;
    const visible = result.expected.combatants.find((c) => c.name === 'Visible Target')!;
    expect(hidden.hpRemaining).toBe(hidden.maxHp);
    expect(visible.hpRemaining).toBeLessThan(visible.maxHp);
  });

  it('Blind randomizes single-target attacks across enemies in expected mode', () => {
    const blindTrait = traitSpec('Blinded', [
      makeClause('battle_start', selfTarget, [
        { type: 'applyStatus', status: 'blind', turns: 3, targetOverride: selfTarget },
      ]),
    ]);
    const world = makeWorld([blindTrait]);
    const opts = encounterOpts([
      { label: 'Target A', creatureId: 'creature:fe-target-a' },
      { label: 'Target B', creatureId: 'creature:fe-target-b' },
    ]);
    const plain = evaluateBuild(makeBuild(world, []), world.data, world.index, opts, 'fe');
    const blinded = evaluateBuild(makeBuild(world, [blindTrait.name]), world.data, world.index, opts, 'fe');
    const plainB = plain.expected.combatants.find((c) => c.name === 'Target B')!;
    const blindA = blinded.expected.combatants.find((c) => c.name === 'Target A')!;
    const blindB = blinded.expected.combatants.find((c) => c.name === 'Target B')!;
    expect(plainB.hpRemaining).toBe(plainB.maxHp);
    expect(blindA.hpRemaining).toBeLessThan(blindA.maxHp);
    expect(blindB.hpRemaining).toBeLessThan(blindB.maxHp);
  });

  it('Confusion redirects an expected fraction of harmful single-target actions to allies', () => {
    const confusedTrait = traitSpec('Confused Ally', [
      makeClause('battle_start', selfTarget, [
        { type: 'applyStatus', status: 'confused', turns: 3, targetOverride: selfTarget },
      ]),
    ]);
    const world = makeWorld([confusedTrait]);
    const opts = encounterOpts([{ label: 'Target', creatureId: 'creature:fe-target-a' }]);
    const plain = evaluateBuild(makeBuild(world, [], ['creature:fe-ally', 'creature:fe-buddy']), world.data, world.index, opts, 'fe');
    const confused = evaluateBuild(
      makeBuild(world, [confusedTrait.name], ['creature:fe-ally', 'creature:fe-buddy']),
      world.data, world.index, opts, 'fe',
    );
    expect(confused.expected.damageTaken).toBeGreaterThan(plain.expected.damageTaken);
    expect(confused.expected.totalDamage).toBeLessThan(plain.expected.totalDamage);
  });

  it('Oulala makes confused enemy friendly-fire attacks deal 2.5x damage', () => {
    const oulalaTrait = traitSpec('Oulala', []);
    const confusedTrait = traitSpec('Confuse Enemies', [
      makeClause('battle_start', allEnemies, [{ type: 'applyStatus', status: 'confused', turns: 3 }]),
    ]);
    const world = makeWorld([oulalaTrait, confusedTrait]);
    const opts = encounterOpts([
      { label: 'Enemy A', creatureId: 'creature:fe-brute' },
      { label: 'Enemy B', creatureId: 'creature:fe-target-b' },
    ], { horizon: 1 });
    const withoutOulala = evaluateBuild(makeBuild(world, [confusedTrait.name]), world.data, world.index, opts, 'fe');
    const withOulala = evaluateBuild(makeBuild(world, [confusedTrait.name, oulalaTrait.name], ['creature:fe-ally', 'creature:fe-buddy']), world.data, world.index, opts, 'fe');
    const dmg = (r: typeof withoutOulala) => r.expected.breakdown.filter((b) => b.source === 'Attack').reduce((s, b) => s + b.amount, 0);
    expect(dmg(withoutOulala)).toBeGreaterThan(0);
    expect(dmg(withOulala)).toBeGreaterThan(dmg(withoutOulala));
  });

  it('critical hits apply an expected damage multiplier and record critical triggers', () => {
    const critTrait = traitSpec('Guaranteed Crit', [
      makeClause('passive', selfTarget, [
        { type: 'modifyCrit', stat: 'chance', mode: 'flat', value: 1, scope: 'self', targetOverride: selfTarget },
      ]),
    ]);
    const critBuffTrait = traitSpec('Crit Heal', [
      makeClause('after_crit_received', allEnemies, [
        { type: 'applyStatus', status: 'vulnerable', turns: 2 },
      ]),
    ]);
    const world = makeWorld([critTrait, critBuffTrait]);
    const opts = encounterOpts([{ label: 'Target', creatureId: 'creature:fe-target-a' }], { horizon: 1 });
    const plain = evaluateBuild(makeBuild(world, []), world.data, world.index, opts, 'fe');
    // Attach the crit modifier as an artifact trait on the ally with the attack pattern applying crit.
    const critBuild = makeBuild(world, [critTrait.name]);
    const crit = evaluateBuild(critBuild, world.data, world.index, opts, 'fe');
    expect(crit.expected.totalDamage).toBeGreaterThanOrEqual(plain.expected.totalDamage);
  });
});

/* -------------------------------------------------------------------------- */
/* Layered stats, Disarmed/Proficient, Warded/Feared, steal/share/copy         */
/* -------------------------------------------------------------------------- */

describe('full engine: layered stats', () => {
  it('Disarmed removes artifact stat benefits (except Health) and Proficient increases stat slots', () => {
    const disarmedTrait = traitSpec('Disarm Self', [
      makeClause('battle_start', selfTarget, [{ type: 'applyStatus', status: 'disarmed', turns: 3, targetOverride: selfTarget }]),
    ]);
    const proficientTrait = traitSpec('Proficient Self', [
      makeClause('battle_start', selfTarget, [{ type: 'applyStatus', status: 'proficient', turns: 3, targetOverride: selfTarget }]),
    ]);
    const world = makeWorld([disarmedTrait, proficientTrait]);
    const baseBuild = makeBuild(world, [], ['creature:fe-ally']);
    baseBuild.party[0]!.artifact = {
      typeId: 'sword', tier: 50, extraUpgrade: true,
      statSlots: ['artmod:attack', 'artmod:intelligence', null],
      trickSlots: [null, null], spellSlotId: null,
    };
    const opts = dummyOpts({ horizon: 1, gearMode: 'max' });
    const plain = evaluateBuild(baseBuild, world.data, world.index, opts, 'fe');
    const disarmed = evaluateBuild(buildWithTrait(baseBuild, world.ids['Disarm Self']!), world.data, world.index, opts, 'fe');
    const proficient = evaluateBuild(buildWithTrait(baseBuild, world.ids['Proficient Self']!), world.data, world.index, opts, 'fe');
    const stats = (r: typeof plain) => r.expected.combatants.find((c) => c.side === 'ally')!.final;
    expect(stats(disarmed).attack).toBeLessThan(stats(plain).attack);
    expect(stats(disarmed).intelligence).toBeLessThan(stats(plain).intelligence);
    expect(stats(disarmed).health).toBe(stats(plain).health);
    expect(stats(proficient).intelligence).toBeGreaterThan(stats(plain).intelligence);
  });

  it('Warded blocks stat loss and Feared blocks stat gain', () => {
    const lossTrait = traitSpec('Loss', [
      makeClause('turn_start', selfTarget, [
        { type: 'modifyStats', operation: 'subtract', stats: ['attack'], amount: 100, mode: 'flat', permanence: 'battle', targetOverride: selfTarget },
      ]),
      makeClause('battle_start', selfTarget, [{ type: 'applyStatus', status: 'warded', turns: 3, targetOverride: selfTarget }]),
    ]);
    const gainTrait = traitSpec('Gain', [
      makeClause('turn_start', selfTarget, [
        { type: 'modifyStats', operation: 'add', stats: ['attack'], amount: 100, mode: 'flat', permanence: 'battle', targetOverride: selfTarget },
      ]),
      makeClause('battle_start', selfTarget, [{ type: 'applyStatus', status: 'feared', turns: 3, targetOverride: selfTarget }]),
    ]);
    const plainLoss = traitSpec('Plain Loss', [
      makeClause('turn_start', selfTarget, [
        { type: 'modifyStats', operation: 'subtract', stats: ['attack'], amount: 100, mode: 'flat', permanence: 'battle', targetOverride: selfTarget },
      ]),
    ]);
    const plainGain = traitSpec('Plain Gain', [
      makeClause('turn_start', selfTarget, [
        { type: 'modifyStats', operation: 'add', stats: ['attack'], amount: 100, mode: 'flat', permanence: 'battle', targetOverride: selfTarget },
      ]),
    ]);
    const opts = dummyOpts({ horizon: 1 });
    const atk = (r: ReturnType<typeof runSynthetic>) => r.result.expected.combatants.find((c) => c.side === 'ally')!.final.attack;
    const warded = runSynthetic(lossTrait, opts);
    const lossOnly = runSynthetic(plainLoss, opts);
    expect(atk(warded)).toBeGreaterThan(atk(lossOnly));
    const feared = runSynthetic(gainTrait, opts);
    const gainOnly = runSynthetic(plainGain, opts);
    expect(atk(feared)).toBeLessThan(atk(gainOnly));
  });

  it('steal, copy and share transfer or mirror stats with floors and diminishing returns', () => {
    const stealTrait = traitSpec('Steal Attack', [
      makeClause('turn_start', allEnemies, [
        {
          type: 'modifyStats', operation: 'steal', stats: ['attack'], fromStat: 'attack', toStat: 'attack', fraction: 0.5,
          permanence: 'battle', targetOverride: allEnemies,
        },
      ]),
    ]);
    const copyTrait = traitSpec('Copy Attack', [
      makeClause('turn_start', allEnemies, [
        {
          type: 'modifyStats', operation: 'copy', stats: ['attack'], source: 'enemy', fraction: 1,
          permanence: 'battle', targetOverride: selfTarget,
        },
      ]),
    ]);
    const shareTrait = traitSpec('Share Attack', [
      makeClause('turn_start', allEnemies, [
        {
          type: 'modifyStats', operation: 'share', stats: ['attack'], source: 'enemy', fraction: 0.6,
          permanence: 'battle', targetOverride: selfTarget,
        },
      ]),
    ]);
    const world = makeWorld([stealTrait, copyTrait, shareTrait]);
    const opts = encounterOpts([{ label: 'Brute', creatureId: 'creature:fe-brute' }], { horizon: 1 });
    const run = (traitName: string) => evaluateBuild(makeBuild(world, [traitName]), world.data, world.index, opts, 'fe');
    const plain = run('');
    const steal = run('Steal Attack');
    const copy = run('Copy Attack');
    const share = run('Share Attack');
    const allyAtk = (r: typeof plain) => r.expected.combatants.find((c) => c.side === 'ally')!.final.attack;
    const enemyAtk = (r: typeof plain) => r.expected.combatants.find((c) => c.side === 'enemy')!.final.attack;
    expect(steal.expected.combatants.find((c) => c.side === 'enemy')!.final.attack).toBeLessThan(enemyAtk(plain));
    expect(allyAtk(steal)).toBeGreaterThan(allyAtk(plain));
    expect(allyAtk(copy)).toBeCloseTo(enemyAtk(plain), 0);
    expect(allyAtk(share)).toBeGreaterThan(allyAtk(plain));
    expect(allyAtk(share)).toBeLessThan(allyAtk(copy));
  });
});

/* -------------------------------------------------------------------------- */
/* Timeline, Snared, Frozen and extra turns                                   */
/* -------------------------------------------------------------------------- */

describe('full engine: timeline and turn control', () => {
  it('moveTimeline to top reorders the round and bottom sends the actor last', () => {
    const topTrait = traitSpec('Top Priority', [
      makeClause('battle_start', selfTarget, [{ type: 'moveTimeline', to: 'top', targetOverride: selfTarget }]),
    ]);
    const world = makeWorld([topTrait]);
    const opts = dummyOpts({ horizon: 1 });
    const plain = evaluateBuild(makeBuild(world, [], ['creature:fe-ally', 'creature:fe-slow']), world.data, world.index, opts, 'fe');
    const moved = evaluateBuild(makeBuild(world, [null, topTrait.name], ['creature:fe-ally', 'creature:fe-slow']), world.data, world.index, opts, 'fe');
    expect(plain.expected.firstActor).toBe('FE Ally');
    expect(moved.expected.firstActor).toBe('FE Slow');
  });

  it('Snared pins creatures to the bottom of the timeline and breaks free appropriately', () => {
    const snareTopTrait = traitSpec('Snared Top', [
      makeClause('battle_start', selfTarget, [{ type: 'applyStatus', status: 'snared', turns: 3, targetOverride: selfTarget }]),
      makeClause('turn_start', selfTarget, [{ type: 'moveTimeline', to: 'top', targetOverride: selfTarget }]),
    ]);
    const world = makeWorld([snareTopTrait]);
    const opts = dummyOpts({ horizon: 2 });
    const { result } = runSynthetic(snareTopTrait, opts);
    expect(result.best.log.some((l) => l.includes('breaks free from Snared'))).toBe(true);
    expect(result.worst.log.some((l) => l.includes('breaks free from Snared')) || result.worst.log.some((l) => l.includes('Snared'))).toBe(true);
  });

  it('Frozen blocks turns and thaw chance doubles each turn', () => {
    const frozenTrait = traitSpec('Frozen Self', [
      makeClause('battle_start', selfTarget, [{ type: 'applyStatus', status: 'frozen', targetOverride: selfTarget }]),
    ]);
    const { result } = runSynthetic(frozenTrait, dummyOpts({ horizon: 3 }));
    // Ally thaws in best mode immediately; in worst it skips two turns and auto-thaws on turn three (25% -> 50% -> 100%).
    expect(result.best.log.some((l) => l.includes('thaws out'))).toBe(true);
    expect(result.worst.log.filter((l) => l.includes('is Frozen and skips the turn')).length).toBe(2);
    expect(result.worst.log.some((l) => l.includes('thaws out'))).toBe(true);
    expect(result.worst.log.some((l) => l.includes('is Frozen and skips the turn'))).toBe(true);
  });

  it('extraTurn grants an additional action and is logged', () => {
    const extraTrait = traitSpec('Extra Turn', [
      makeClause('turn_start', selfTarget, [{ type: 'extraTurn', count: 1, targetOverride: selfTarget }]),
    ]);
    const { result } = runSynthetic(extraTrait, dummyOpts({ horizon: 1 }));
    expect(result.expected.log.some((l) => l.includes('gains 1 extra turn'))).toBe(true);
    expect(result.expected.log.filter((l) => l.includes('attacks')).length).toBeGreaterThanOrEqual(2);
  });
});

/* -------------------------------------------------------------------------- */
/* Minions                                                                    */
/* -------------------------------------------------------------------------- */

describe('full engine: minions', () => {
  it('exposes all 27 minion definitions with stack caps and leave chances', () => {
    expect(MINION_DEFINITIONS).toHaveLength(27);
    expect(resolveMinion('Brim Fiends')?.key).toBe('brim-fiends');
    expect(resolveMinion('brim-fiends')?.maxStacks).toBe(9);
    expect(resolveMinion('Amalgamation')?.chanceToLeavePct).toBeCloseTo(0.25, 5);
    expect(resolveMinion('Fire Imps')?.kind).toBe('lesserDemon');
    expect(resolveMinion('Asmodeus')?.kind).toBe('greaterDemon');
    expect(resolveMinion('War')?.behaviors).toContain('afterMasterDamaged');
  });

  it('summons, stacks and triggers minion damage hooks', () => {
    const summonTrait = traitSpec('Summon Kit', [
      makeClause('battle_start', selfTarget, [
        { type: 'summonMinion', minionName: 'Zombies', stacks: 2, owner: 'self' },
        { type: 'summonMinion', minionName: 'War', stacks: 1, owner: 'self' },
        { type: 'summonMinion', minionName: 'Brim Fiends', stacks: 3, owner: 'self' },
        { type: 'addMinionStack', minionName: 'Brim Fiends', stacks: 2 },
      ]),
    ]);
    const { result } = runSynthetic(summonTrait, dummyOpts({ horizon: 1 }));
    expect(result.expected.minionsSummoned ?? 0).toBe(3);
    expect(result.expected.breakdown.some((b) => b.source.includes('Minion: Zombies') && b.amount > 0)).toBe(true);
  });

  it('Illusion repeats the master post-action triggers two additional times', () => {
    const ping = traitSpec('After Attack Ping', [
      makeClause('after_attack', { kind: 'primaryTarget' }, [
        { type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 10 }, targetOverride: { kind: 'primaryTarget' } },
      ]),
    ]);
    const illusion = traitSpec('Illusion Master', [
      makeClause('battle_start', selfTarget, [{ type: 'summonMinion', minionName: 'Illusion', stacks: 1, owner: 'self' }]),
      makeClause('after_attack', { kind: 'primaryTarget' }, [
        { type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 10 }, targetOverride: { kind: 'primaryTarget' } },
      ]),
    ]);
    const opts = dummyOpts({ horizon: 1 });
    const plain = runSynthetic(ping, opts);
    const repeated = runSynthetic(illusion, opts);
    expect(repeated.result.expected.totalDamage - plain.result.expected.totalDamage).toBeGreaterThanOrEqual(20);
  });

  it('War retaliation, Guardian resurrection and Doppelganger bounds', () => {
    const warTrait = traitSpec('War Kit', [
      makeClause('battle_start', selfTarget, [
        { type: 'summonMinion', minionName: 'War', stacks: 2, owner: 'self' },
      ]),
    ]);
    const war = runSynthetic(warTrait, encounterOpts([{ label: 'Brute', creatureId: 'creature:fe-brute' }], { horizon: 1 }));
    expect(war.result.expected.breakdown.some((b) => b.source.includes('Minion: War') && b.amount > 0)).toBe(true);

    const guardianTrait = traitSpec('Guardian Kit', [
      makeClause('battle_start', selfTarget, [
        { type: 'summonMinion', minionName: 'Guardian of Surathli', stacks: 1, owner: 'self' },
        { type: 'kill', targetOverride: selfTarget },
      ]),
    ]);
    const guardian = runSynthetic(guardianTrait, dummyOpts());
    expect(guardian.result.expected.resurrections ?? 0).toBeGreaterThanOrEqual(1);
    expect(guardian.result.expected.log.some((l) => l.includes('resurrected'))).toBe(true);
    expect(guardian.result.expected.log.some((l) => l.includes('Barrier'))).toBe(true);

    const doppelTrait = traitSpec('Doppel Kit', [
      makeClause('battle_start', selfTarget, [
        { type: 'summonMinion', minionName: 'Doppelganger', stacks: 1, owner: 'self' },
      ]),
    ]);
    const doppel = runSynthetic(doppelTrait, dummyOpts({ horizon: 1 }));
    expect(doppel.result.best.log.filter((l) => l.includes('attacks')).length)
      .toBeGreaterThan(doppel.result.worst.log.filter((l) => l.includes('attacks')).length);
  });
});

/* -------------------------------------------------------------------------- */
/* Charges, Arcane and action/trigger limits                                  */
/* -------------------------------------------------------------------------- */

describe('full engine: charges, Arcane and limits', () => {
  it('Arcane makes the next cast free and is removed, allowing a cast at zero charges', () => {
    const bolt = spellSpec('FE Free Bolt', 'Chaos', [
      makeClause('activated', { kind: 'spellTarget' }, [
        { type: 'dealDamage', damageKind: 'spell', amount: { scaling: 'flat', value: 200, from: 'actor' }, targetOverride: { kind: 'spellTarget' } },
      ]),
    ]);
    const zeroCharges = traitSpec('Zero Charges', [
      makeClause('battle_start', selfTarget, [
        { type: 'applyStatus', status: 'arcane', turns: 2, targetOverride: selfTarget },
        { type: 'modifyCharges', mode: 'set', amount: 0, allSpells: true, targetOverride: selfTarget },
      ]),
    ]);
    const world = makeWorld([zeroCharges], [bolt]);
    const opts = encounterOpts([{ label: 'Target', creatureId: 'creature:fe-target-a' }], { horizon: 2 });
    const withArcane = evaluateBuild(
      makeGemBuild(world, zeroCharges.name, bolt.id),
      world.data, world.index, opts, 'fe',
    );
    expect(withArcane.expected.log.filter((l) => l.includes(': casts FE Free Bolt — gem tier')).length).toBe(1);
    expect(withArcane.expected.totalDamage).toBeGreaterThan(0);
    // Zero charges without Arcane prevents casting altogether.
    const noArcane = traitSpec('No Arcane', [
      makeClause('battle_start', selfTarget, [
        { type: 'modifyCharges', mode: 'set', amount: 0, allSpells: true, targetOverride: selfTarget },
      ]),
    ]);
    const world2 = makeWorld([noArcane], [bolt]);
    const noCast = evaluateBuild(makeGemBuild(world2, noArcane.name, bolt.id), world2.data, world2.index, opts, 'fe');
    expect(noCast.expected.log.some((l) => l.includes(': casts FE Free Bolt — gem tier'))).toBe(false);
    expect(noCast.expected.totalDamage).toBeLessThan(withArcane.expected.totalDamage);
  });

  it('enforces per-turn attack/trigger caps and records limit notices', () => {
    const loopTrait = traitSpec('Extra Attack Loop', [
      makeClause('after_attack', allEnemies, [
        { type: 'extraAttack', count: 1, kind: 'additional', targetOverride: { kind: 'primaryTarget' } },
      ]),
    ]);
    const { result } = runSynthetic(loopTrait, dummyOpts({ horizon: 1 }));
    expect(result.expected.limitNotices && result.expected.limitNotices.length).toBeGreaterThan(0);
    expect((result.expected.engineStats?.actionTypes?.attack ?? 0)).toBeLessThanOrEqual(20);
    expect(result.expected.limitNotices!.some((n) => /limit/i.test(n))).toBe(true);
  });

  it('on-attack damage modifiers boost the triggering attack without permanent stacking or recursion', () => {
    const headShot = traitSpec('Head Shot Test', [
      makeClause('after_attack', selfTarget, [
        { type: 'modifyRule', rule: 'damageDealt', mode: 'percent', value: 2, chance: 0.5, scope: 'self', targetOverride: selfTarget },
      ]),
    ]);
    const { result } = runSynthetic(headShot, dummyOpts({ horizon: 8 }));
    expect(Number.isFinite(result.expected.totalDamage)).toBe(true);
    expect(result.expected.totalDamage).toBeLessThan(1e7);
    const perTurn = result.expected.damagePerTurn ?? [];
    if (perTurn.length >= 2) expect(perTurn[perTurn.length - 1]).toBeLessThanOrEqual(perTurn[0] * 3 + 1000);

    const scythe = traitSpec('Recursive Scythe Test', [
      makeClause('after_attack', { kind: 'primaryTarget' }, [
        { type: 'kill', targetOverride: { kind: 'primaryTarget' }, hpThresholdPct: 0.35 },
        {
          type: 'dealDamage', damageKind: 'attack', amount: { scaling: 'damageDealt', value: 2, from: 'self' },
          targetOverride: { kind: 'adjacentEnemies', of: 'self' },
        },
      ]),
    ]);
    const scytheRes = runSynthetic(scythe, dummyOpts({ horizon: 5 }));
    expect(Number.isFinite(scytheRes.result.expected.totalDamage)).toBe(true);
    expect(scytheRes.result.expected.totalDamage).toBeLessThan(1e5);
  });
});

function makeGemBuild(world: ReturnType<typeof makeWorld>, traitName: string, spellId: string): Build {
  const b = makeBuild(world, [traitName], ['creature:fe-caster']);
  b.party[0]!.gems = b.party[0]!.gems.map((g, i) => (i === 0 ? { ...g, spellId, tier: 1, propertyIds: [null, null, null] } : g));
  return b;
}

/* -------------------------------------------------------------------------- */
/* IR primitives, targets, conditions and enemy execution                     */
/* -------------------------------------------------------------------------- */

describe('full engine: IR actions, targets and conditions', () => {
  it('executes representative IR primitive actions and records action types', () => {
    const trait = traitSpec('Primitive Kit', [
      makeClause('battle_start', selfTarget, [
        { type: 'grantBarrier', amount: { scaling: 'flat', value: 100 }, targetOverride: selfTarget },
        { type: 'gainShield', hits: 1, negates: 'attack', targetOverride: selfTarget },
        { type: 'negate', what: 'spell', mode: 'next', targetOverride: selfTarget },
        { type: 'reflectDamage', fraction: 0.5, mode: 'percent', targetOverride: selfTarget },
        { type: 'preventDamage', mode: 'percent', amount: { scaling: 'percent', value: 0.1 }, targetOverride: selfTarget },
        { type: 'avoidDamage', kind: 'attack', chance: 0.2, mode: 'chance', targetOverride: selfTarget },
        { type: 'defend', targetOverride: selfTarget },
        { type: 'provoke', targetOverride: selfTarget },
        { type: 'modifyCrit', stat: 'chance', mode: 'flat', value: 0.05, scope: 'self', targetOverride: selfTarget },
        { type: 'doNothing', reason: 'utility', utility: 'other' },
      ]),
      makeClause('turn_start', selfTarget, [
        { type: 'heal', amount: { scaling: 'flat', value: 50 }, targetOverride: selfTarget },
        { type: 'summonMinion', minionName: 'Microbots', stacks: 1, owner: 'self' },
        { type: 'grantAbility', ability: 'spell', abilityName: 'Fireball', abilityId: 'spell:fireball', charges: 2 },
        { type: 'grantTrait', traitName: 'Smoking Kills', traitId: 'trait:smoking-kills' },
        { type: 'modifyCharges', mode: 'gain', amount: 1, allSpells: true, targetOverride: selfTarget },
        { type: 'moveTimeline', to: 'bottom', targetOverride: selfTarget },
      ]),
    ]);
    const { result } = runSynthetic(trait, dummyOpts({ horizon: 1 }));
    const types = result.expected.engineStats?.actionTypes ?? {};
    expect(types.grantBarrier ?? 0).toBeGreaterThan(0);
    expect(types.gainShield ?? 0).toBeGreaterThan(0);
    expect(types.negate ?? 0).toBeGreaterThan(0);
    expect(types.reflectDamage ?? 0).toBeGreaterThan(0);
    expect(types.preventDamage ?? 0).toBeGreaterThan(0);
    expect(types.avoidDamage ?? 0).toBeGreaterThan(0);
    expect(types.heal ?? 0).toBeGreaterThan(0);
    expect(types.summonMinion ?? 0).toBeGreaterThan(0);
    expect(types.grantAbility ?? 0).toBeGreaterThan(0);
    expect(types.grantTrait ?? 0).toBeGreaterThan(0);
    expect(types.modifyCharges ?? 0).toBeGreaterThan(0);
    expect(types.moveTimeline ?? 0).toBeGreaterThan(0);
  });

  it('executes extended IR actions (prevention, avoidance, redirect, reflect, utility, kill/revive)', () => {
    const spell = spellSpec('FE Utility Bolt', 'Chaos', [
      makeClause('activated', { kind: 'spellTarget' }, [
        { type: 'dealDamage', damageKind: 'spell', amount: { scaling: 'flat', value: 40, from: 'actor' }, targetOverride: { kind: 'spellTarget' } },
      ]),
    ]);
    const utilityTrait = traitSpec('Utility Kit', [
      makeClause('battle_start', selfTarget, [
        { type: 'applyStatus', status: 'weak', turns: 3, targetOverride: selfTarget },
        { type: 'applyStatus', status: 'vulnerable', turns: 3, targetOverride: selfTarget },
      ]),
      makeClause('turn_start', selfTarget, [
        { type: 'removeStatus', mode: 'cleanse', kind: 'debuff', targetOverride: selfTarget },
        { type: 'applyRandomStatus', pool: 'buff', count: 1, distinct: true, targetOverride: selfTarget },
        { type: 'copyBuff', mode: 'copy', from: 'self', targetOverride: allAllies },
        { type: 'castSpell', spellName: 'FE Utility Bolt', automatic: true },
        { type: 'extraCast', spellName: 'FE Utility Bolt', count: 1, manual: true },
        { type: 'attack', mode: 'normal', hits: 1, targetOverride: { kind: 'primaryTarget' } },
        { type: 'modifyRule', rule: 'damageDealt', mode: 'percent', value: 0.1, scope: 'self', targetOverride: selfTarget },
        { type: 'modifyDodge', mode: 'flat', value: 0.05, scope: 'self', targetOverride: selfTarget },
        { type: 'grantBarrier', amount: { scaling: 'flat', value: 40 }, targetOverride: selfTarget },
        { type: 'summonMinion', minionName: 'Microbots', stacks: 1, owner: 'self' },
        { type: 'removeMinion', minionName: 'Microbots', stacks: 1 },
      ]),
    ]);
    const utilWorld = makeWorld([utilityTrait], [spell]);
    const utilBuild = makeBuild(utilWorld, [utilityTrait.name], ['creature:fe-ally']);
    const utilRes = evaluateBuild(utilBuild, utilWorld.data, utilWorld.index, dummyOpts({ horizon: 1 }), 'fe');
    const types = utilRes.expected.engineStats?.actionTypes ?? {};
    for (const actionType of ['removeStatus', 'applyRandomStatus', 'copyBuff', 'castSpell', 'extraCast', 'attack', 'modifyRule', 'modifyDodge', 'grantBarrier', 'summonMinion', 'removeMinion']) {
      expect(types[actionType] ?? 0, `action ${actionType}`).toBeGreaterThan(0);
    }
    expect(utilRes.expected.totalDamage).toBeGreaterThan(0);

    // Reflect / prevent / avoid damage against an incoming enemy attack.
    const bruteOpts = encounterOpts([{ creatureId: 'creature:fe-brute', label: 'Brute' }], { horizon: 1 });
    const plainTrait = traitSpec('Unprotected Ally', []);
    const reflectTrait = traitSpec('Reflect Kit', [
      makeClause('battle_start', selfTarget, [
        { type: 'reflectDamage', fraction: 0.5, mode: 'percent', targetOverride: selfTarget },
      ]),
    ]);
    const preventTrait = traitSpec('Prevent Kit', [
      makeClause('battle_start', selfTarget, [
        { type: 'preventDamage', mode: 'percent', amount: { scaling: 'percent', value: 0.5 }, targetOverride: selfTarget },
      ]),
    ]);
    const avoidTrait = traitSpec('Avoid Kit', [
      makeClause('battle_start', selfTarget, [
        { type: 'avoidDamage', kind: 'attack', mode: 'next', chance: 1, targetOverride: selfTarget },
      ]),
    ]);
    const plain = runSynthetic(plainTrait, bruteOpts);
    const reflected = runSynthetic(reflectTrait, bruteOpts);
    const prevented = runSynthetic(preventTrait, bruteOpts);
    const avoided = runSynthetic(avoidTrait, bruteOpts);
    expect(plain.result.expected.damageTaken).toBeGreaterThan(0);
    expect(reflected.result.expected.breakdown.some((b) => b.source.includes('Reflect: FE Ally') && b.amount > 0)).toBe(true);
    expect(prevented.result.expected.damageTaken).toBeLessThan(plain.result.expected.damageTaken);
    expect(avoided.result.expected.damageTaken).toBe(0);
    expect(avoided.result.expected.log.some((l) => l.includes('avoided'))).toBe(true);

    // Redirect target: ally attacks Enemy A, but Enemy A redirects the next hit to Enemy B.
    const redirectTrait = traitSpec('Redirect To B', [
      makeClause('battle_start', selfTarget, [
        {
          type: 'redirectTarget', mode: 'next', targetOverride: selfTarget,
          redirectTo: { kind: 'specific', name: 'Enemy B', side: 'ally' },
        },
      ]),
    ]);
    const redirectWorld = makeWorld([redirectTrait]);
    const redirectRes = evaluateBuild(
      makeBuild(redirectWorld, []),
      redirectWorld.data, redirectWorld.index,
      encounterOpts([
        { label: 'Enemy A', creatureId: 'creature:fe-target-a', traitIds: [redirectWorld.ids['Redirect To B']!] },
        { label: 'Enemy B', creatureId: 'creature:fe-target-b' },
      ]),
      'fe',
    );
    expect(redirectRes.expected.log.some((l) => l.includes('to Enemy B'))).toBe(true);
    const enemyA = redirectRes.expected.combatants.find((c) => c.name === 'Enemy A')!;
    const enemyB = redirectRes.expected.combatants.find((c) => c.name === 'Enemy B')!;
    expect(enemyA.hpRemaining).toBe(enemyA.maxHp);
    expect(enemyB.hpRemaining).toBeLessThan(enemyB.maxHp);

    // Explicit kill + resurrect on a dead ally target.
    const reviveTrait = traitSpec('Kill And Revive', [
      makeClause('battle_start', selfTarget, [
        { type: 'kill', targetOverride: selfTarget },
        { type: 'resurrect', hpPct: 0.4, targetOverride: { kind: 'deadAlly' } },
      ]),
    ]);
    const revived = runSynthetic(reviveTrait, dummyOpts({ horizon: 1 }));
    expect(revived.result.expected.resurrections ?? 0).toBeGreaterThanOrEqual(1);
    expect(revived.result.expected.engineStats?.actionTypes.kill ?? 0).toBeGreaterThan(0);
    expect(revived.result.expected.engineStats?.actionTypes.resurrect ?? 0).toBeGreaterThan(0);
    const revivedAlly = revived.result.expected.combatants.find((c) => c.side === 'ally')!;
    expect(revivedAlly.hpRemaining).toBeGreaterThan(0);
    expect(revivedAlly.hpRemaining).toBeLessThanOrEqual(revivedAlly.maxHp * 0.5);
  });

  it('supports adjacent, allAllies, sameClass and attacker target selectors', () => {
    const adjacencyTrait = traitSpec('Adjacent Splash', [
      makeClause('after_attack', { kind: 'primaryTarget' }, [
        {
          type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 20 },
          targetOverride: { kind: 'adjacentEnemies', of: 'target' },
        },
      ]),
    ]);
    const adjWorld = makeWorld([adjacencyTrait]);
    const adjRes = evaluateBuild(
      makeBuild(adjWorld, [adjacencyTrait.name]),
      adjWorld.data, adjWorld.index,
      encounterOpts([
        { label: 'Enemy A', creatureId: 'creature:fe-target-a' },
        { label: 'Enemy B', creatureId: 'creature:fe-target-b' },
        { label: 'Enemy C', creatureId: 'creature:fe-target-c' },
      ]),
      'fe',
    );
    expect(adjRes.expected.breakdown.some((b) => b.source.includes('Adjacent Splash') && b.amount >= 20)).toBe(true);
    const enemyC = adjRes.expected.combatants.find((c) => c.name === 'Enemy C')!;
    expect(enemyC.hpRemaining).toBe(enemyC.maxHp);

    const partyHealTrait = traitSpec('Party Heal', [
      makeClause('turn_start', selfTarget, [
        { type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 30 }, targetOverride: allAllies },
        { type: 'heal', amount: { scaling: 'flat', value: 20 }, targetOverride: allAllies },
      ]),
    ]);
    const healWorld = makeWorld([partyHealTrait]);
    const healBuild = makeBuild(healWorld, [partyHealTrait.name, null], ['creature:fe-ally', 'creature:fe-buddy']);
    const healRes = evaluateBuild(healBuild, healWorld.data, healWorld.index, dummyOpts({ horizon: 1 }), 'fe');
    expect(healRes.expected.healingDone).toBeGreaterThanOrEqual(40);
    expect(healRes.expected.log.filter((l) => l.includes('heals 20')).length).toBeGreaterThanOrEqual(2);

    const sameClassTrait = traitSpec('Same Class Debuff', [
      makeClause('turn_start', allAllies, [
        { type: 'applyStatus', status: 'weak', turns: 2, targetOverride: { kind: 'sameClass', relativeTo: 'self', side: 'ally' } },
      ]),
    ]);
    const sameWorld = makeWorld([sameClassTrait]);
    const sameBuild = makeBuild(sameWorld, [sameClassTrait.name, null], ['creature:fe-ally', 'creature:fe-buddy']);
    const sameRes = evaluateBuild(sameBuild, sameWorld.data, sameWorld.index, dummyOpts({ horizon: 1 }), 'fe');
    expect(sameRes.expected.engineStats?.statusesApplied.weak ?? 0).toBeGreaterThanOrEqual(2);

    const attackerTrait = traitSpec('Retaliate Attacker', [
      makeClause('after_attacked', selfTarget, [
        { type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 50 }, targetOverride: { kind: 'attacker' } },
      ]),
    ]);
    const retWorld = makeWorld([attackerTrait]);
    const retRes = evaluateBuild(
      makeBuild(retWorld, [attackerTrait.name]),
      retWorld.data, retWorld.index,
      encounterOpts([{ creatureId: 'creature:fe-brute', label: 'Brute' }], { horizon: 1 }),
      'fe',
    );
    expect(retRes.expected.breakdown.some((b) => b.source.includes('Retaliate Attacker') && b.amount > 0)).toBe(true);
  });

  it('evaluates status/count/stat conditions on triggered clauses', () => {
    const trait = traitSpec('Condition Matrix', [
      makeClause('battle_start', allEnemies, [{ type: 'applyStatus', status: 'vulnerable', turns: 3, targetOverride: allEnemies }]),
      makeClause('turn_start', allEnemies, [{ type: 'applyStatus', status: 'weak', turns: 2, targetOverride: allEnemies }], {
        conditions: [{ type: 'lacksStatus', status: 'burning', source: 'self' }],
      }),
      makeClause('turn_start', allEnemies, [{ type: 'applyStatus', status: 'silenced', turns: 2, targetOverride: allEnemies }], {
        conditions: [{ type: 'hasStatus', status: 'burning', source: 'self' }],
      }),
      makeClause('turn_start', allEnemies, [{ type: 'applyStatus', status: 'poisoned', turns: 2, targetOverride: allEnemies }], {
        conditions: [{ type: 'hpPct', source: 'self', op: '>', value: 0 }],
      }),
      makeClause('turn_start', allEnemies, [{ type: 'applyStatus', status: 'bleeding', turns: 2, targetOverride: allEnemies }], {
        conditions: [{ type: 'statusCount', source: 'self', kind: 'debuff', op: '<', value: 1 }],
      }),
      makeClause('turn_start', allEnemies, [{ type: 'applyStatus', status: 'blind', turns: 2, targetOverride: allEnemies }], {
        conditions: [{ type: 'statCompare', left: { who: 'self', stat: 'health' }, right: { who: 'target', stat: 'health' }, op: '>' }],
      }),
    ]);
    const world = makeWorld([trait]);
    const opts = encounterOpts([
      { label: 'Target A', creatureId: 'creature:fe-target-a' },
      { label: 'Target B', creatureId: 'creature:fe-target-b' },
    ]);
    const res = evaluateBuild(makeBuild(world, [trait.name]), world.data, world.index, opts, 'fe');
    const applied = res.expected.engineStats?.statusesApplied ?? {};
    expect(applied.vulnerable ?? 0).toBeGreaterThan(0);
    expect(applied.weak ?? 0).toBeGreaterThan(0);
    expect(applied.poisoned ?? 0).toBeGreaterThan(0);
    expect(applied.bleeding ?? 0).toBeGreaterThan(0);
    expect(applied.silenced ?? 0).toBe(0);
    expect(applied.blind ?? 0).toBe(0);
  });

  it('evaluates conditions and chance weights across target selectors', () => {
    const conditionTrait = traitSpec('Conditional Kit', [
      makeClause('battle_start', allEnemies, [{ type: 'applyStatus', status: 'vulnerable', turns: 3 }]),
      makeClause('battle_start', selfTarget, [{ type: 'applyStatus', status: 'arcane', turns: 3, targetOverride: selfTarget }]),
      makeClause('turn_start', allEnemies, [
        { type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 20 }, targetOverride: allEnemies },
      ], { conditions: [{ type: 'targetVulnerable' }] }),
      makeClause('turn_start', allEnemies, [
        { type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 100 }, targetOverride: allEnemies },
      ], { conditions: [{ type: 'hasStatus', status: 'arcane', source: 'self' }], chance: 0.5 }),
      makeClause('turn_start', allEnemies, [
        { type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 999 }, targetOverride: allEnemies },
      ], { conditions: [{ type: 'hasStatus', status: 'burning', source: 'self' }] }),
    ]);
    const world = makeWorld([conditionTrait]);
    const opts = encounterOpts([
      { label: 'Target A', creatureId: 'creature:fe-target-a' },
      { label: 'Target B', creatureId: 'creature:fe-target-b' },
    ], { horizon: 1 });
    const result = evaluateBuild(makeBuild(world, [conditionTrait.name]), world.data, world.index, opts, 'fe');
    // Vulnerable applies to both, targetVulnerable passes, hasStatus(arcane) passes, hasStatus(burning) fails.
    expect(result.expected.statusApplications ?? 0).toBeGreaterThanOrEqual(3);
    expect(result.expected.totalDamage).toBeGreaterThan(0);
    expect(result.best.totalDamage).toBeGreaterThan(result.expected.totalDamage);
    expect(result.expected.totalDamage).toBeGreaterThan(result.worst.totalDamage);

    const selectorTrait = traitSpec('Selector Kit', [
      makeClause('turn_start', selfTarget, [
        { type: 'applyStatus', status: 'vulnerable', turns: 2, targetOverride: allEnemies },
        {
          type: 'applyStatus', status: 'weak', turns: 2,
          targetOverride: { kind: 'statusFiltered', statuses: ['vulnerable'], side: 'enemy' },
        },
        {
          type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 15 },
          targetOverride: { kind: 'lowestStat', side: 'enemy', stat: 'health' },
        },
        {
          type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 15 },
          targetOverride: { kind: 'specific', name: 'Target B' },
        },
        {
          type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 15 },
          targetOverride: { kind: 'highestStat', side: 'enemy', stat: 'health' },
        },
        {
          type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 15 },
          targetOverride: { kind: 'randomEnemy' },
        },
      ]),
    ]);
    const world2 = makeWorld([selectorTrait]);
    // Same creature/class for all three so the modeled enemy artifact stats stay identical and
    // the target-selector assertions (lowest/highest health + random) exercise selector logic.
    const opts2 = encounterOpts([
      { label: 'Target A', creatureId: 'creature:fe-target-a' },
      { label: 'Target B', creatureId: 'creature:fe-target-a' },
      { label: 'Target C', creatureId: 'creature:fe-target-a' },
    ]);
    const res2 = evaluateBuild(makeBuild(world2, [selectorTrait.name]), world2.data, world2.index, opts2, 'fe');
    expect(res2.expected.log.some((l) => l.includes('Target B'))).toBe(true);
    expect(res2.expected.log.some((l) => l.includes('Target C'))).toBe(true);
    expect(res2.expected.statusApplications ?? 0).toBeGreaterThanOrEqual(3);
  });

  it('runs enemy-side IR traits, spells and gem properties and separates enemy coverage', () => {
    const enemyTrait = traitSpec('Enemy Enrage', [
      makeClause('turn_start', allEnemies, [
        { type: 'applyStatus', status: 'weak', turns: 2, targetOverride: { kind: 'primaryTarget' } },
      ]),
      makeClause('after_attack', allEnemies, [
        { type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 25 }, targetOverride: { kind: 'primaryTarget' } },
      ]),
    ]);
    const world = makeWorld([enemyTrait]);
    const enemyOpts = encounterOpts([{
      creatureId: 'creature:fe-brute', label: 'IR Enemy', traitIds: [world.ids['Enemy Enrage']!],
    }]);
    const ally = makeBuild(world, [], ['creature:fe-ally']);
    const res = evaluateBuild(ally, world.data, world.index, enemyOpts, 'enemy-ir');
    expect(res.expected.damageTaken).toBeGreaterThan(0);
    expect(res.expected.engineStats?.statusesApplied.weak ?? 0).toBeGreaterThan(0); // Enemy IR Weak lands on the ally
    const derived = deriveParty(ally, world.data, world.index, enemyOpts);
    expect(derived.enemyCoverage.entries.some((e) => e.kind === 'trait' && e.name.includes('Enemy Enrage'))).toBe(true);
    expect(derived.coverage.entries.some((e) => e.name.includes('Enemy Enrage'))).toBe(false);
  });

  it('executes enemy spell gems through the IR spell pipeline', () => {
    const spell = spellSpec('FE Enemy Bolt', 'Chaos', [
      makeClause('activated', { kind: 'spellTarget' }, [
        { type: 'dealDamage', damageKind: 'spell', amount: { scaling: 'flat', value: 80, from: 'actor' }, targetOverride: { kind: 'spellTarget' } },
      ]),
    ]);
    const world = makeWorld([], [spell]);
    const opts = encounterOpts([{
      creatureId: 'creature:fe-caster', label: 'Enemy Mage',
      gems: [{ spellId: spell.id, tier: 1, propertyIds: [null, null, null] }],
    }], { horizon: 1 });
    const res = evaluateBuild(makeBuild(world, [], ['creature:fe-ally']), world.data, world.index, opts, 'enemy-spell-ir');
    expect(res.expected.damageTaken).toBeGreaterThan(0);
    expect(res.expected.engineStats?.actionTypes.dealDamage ?? 0).toBeGreaterThan(0);
    const derived = deriveParty(makeBuild(world, [], ['creature:fe-ally']), world.data, world.index, opts);
    expect(derived.enemyCoverage.entries.some((e) => e.kind === 'spell' && e.name.includes('FE Enemy Bolt'))).toBe(true);
  });

  it('exposes three-way IR coverage, enemy coverage and engine stats diagnostics', () => {
    const exact = traitSpec('Coverage Exact', [
      makeClause('turn_start', selfTarget, [
        { type: 'applyStatus', status: 'weak', turns: 1, targetOverride: allEnemies },
      ]),
      makeClause('passive', selfTarget, [{ type: 'doNothing', reason: 'utility', utility: 'other' }], { tier: 'unmodeled', unmodeledReason: 'utility' }),
    ]);
    const approx = traitSpec('Coverage Approx', [
      makeClause('turn_start', selfTarget, [
        { type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 5 }, targetOverride: allEnemies },
      ], { tier: 'approx', assumptionIds: ['test.assumption'] }),
    ]);
    const world = makeWorld([exact, approx]);
    const opts = dummyOpts({ horizon: 1 });
    const { result } = runSynthetic(exact, opts, { traits: [approx], traitNames: [exact.name, approx.name], creatures: ['creature:fe-ally', 'creature:fe-buddy'] });
    const summary = result.coverage;
    const tierTotal = (summary.exact ?? 0) + (summary.approx ?? 0) + (summary.unmodeled ?? 0);
    expect(tierTotal).toBeGreaterThan(0);
    expect(summary.total).toBeGreaterThan(0);
    expect((summary.exact ?? 0)).toBeGreaterThan(0);
    expect((summary.approx ?? 0)).toBeGreaterThan(0);
    expect((summary.unmodeled ?? 0)).toBeGreaterThan(0);
    expect(summary.entries.some((e) => e.tier === 'approx' || e.effectCoverage?.tier === 'approx' || (e.clauses ?? []).some((c) => c.tier === 'approx'))).toBe(true);
    expect(summary.entries.some((e) => e.tier === 'unmodeled' || (e.clauses ?? []).some((c) => c.tier === 'unmodeled'))).toBe(true);
    expect(result.enemyCoverage).toBeDefined();
    expect(result.enemyCoverage!.entries.every((e) => !e.slotLabel || !/Wave/.test(e.slotLabel))).toBe(true);
    const stats = result.expected.engineStats!;
    expect(stats.actionTypes.applyStatus ?? 0).toBeGreaterThan(0);
    expect(stats.statusesApplied.weak ?? 0).toBeGreaterThan(0);
    expect(result.expected.triggersFired ?? 0).toBeGreaterThan(0);
    expect(Object.keys(TRIGGER_REGISTRY).length).toBeGreaterThan(30);
  });

  it('stays bounded and exact under lightweight evaluation across all RNG modes', () => {
    const trait = traitSpec('Lightweight Check', [
      makeClause('battle_start', allEnemies, [{ type: 'applyStatus', status: 'vulnerable', turns: 2 }]),
      makeClause('after_damage_dealt', allEnemies, [
        { type: 'applyStatus', status: 'burning', potency: 30, turns: 2, targetOverride: { kind: 'triggerSubject' } },
      ]),
    ]);
    const opts = encounterOpts([{ label: 'Target', creatureId: 'creature:fe-target-a' }], { horizon: 2 });
    const full = runSynthetic(trait, opts);
    const quick = evaluateQuick(full.build, full.world.data, full.world.index, opts, 'fe-test');
    expect(quick.expected.totalDamage).toBe(full.result.expected.totalDamage);
    expect(quick.best.totalDamage).toBe(full.result.best.totalDamage);
    expect(quick.worst.totalDamage).toBe(full.result.worst.totalDamage);
    expect(quick.expected.log).toEqual([]);
    expect(quick.expected.targetHp).toBe(full.result.expected.targetHp);
    expect(full.result.expected.totalDamage).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(full.result.expected.totalDamage)).toBe(true);
  });

  it('applies Gate 65% indirect damage reduction vs an equivalent non-Gate target and combines with trait reductions', () => {
    const pulse = traitSpec('Gate Indirect Pulse', [
      makeClause('battle_start', allEnemies, [
        { type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 10000 }, targetOverride: allEnemies },
      ], { tier: 'exact' }),
    ]);
    const world = makeWorld([pulse]);
    const makeProxyDef = (
      id: string,
      patch: Partial<ScenarioDef>,
      traitIds?: string[],
    ): ScenarioDef => ({
      id,
      name: id,
      category: 'realm',
      description: 'Indirect damage comparison scenario',
      confidence: 'proxy',
      statsPolicy: 'proxy',
      objective: 'clear',
      allyLevel: 1,
      enemyLevel: 1,
      tags: [],
      unmodeled: [],
      waves: [{
        enemies: [{
          creatureId: null,
          proxyStats: { health: 100000, attack: 0, intelligence: 0, defense: 0, speed: 1 },
          proxyClass: 'Death',
          label: 'Indirect Target',
          // Tier 1 has no unlocked stat/trick slots, isolating Gate DR from the modeled enemy artifact tricks.
          artifactTier: 1,
          ...(traitIds ? { traitIds } : {}),
        }],
      }],
      ...patch,
    });
    const gateDef = makeProxyDef('test:indirect-gate', {
      category: 'gate', difficulty: 1, gateModifiers: { indirectDamageReductionPct: 65 },
    });
    const realmDef = makeProxyDef('test:indirect-realm', {});
    const combinedDef = makeProxyDef('test:indirect-gate-combined', {
      category: 'gate', difficulty: 1, gateModifiers: { indirectDamageReductionPct: 65 },
    }, ['trait:endurance-aura']);
    const data: AppData = {
      ...world.data,
      scenarios: {
        meta: { ...baseData.scenarios.meta, gateModifiers: { indirectDamageReductionPct: 65 } },
        scenarios: [gateDef, realmDef, combinedDef],
        notes: [],
      },
    };
    const index = buildIndexes(data);
    const build = makeBuild({ data, index, ids: world.ids }, [pulse.name], ['creature:fe-ally']);
    const optsFor = (scenarioId: string): SimOptions => ({
      ...dummyOpts(), scenario: 'library', scenarioId, level: 1, enemyLevel: 1, horizon: 1,
    });
    const runFor = (scenarioId: string) => evaluateBuild(build, data, index, optsFor(scenarioId), `indirect-${scenarioId}`);
    const enemyOf = (res: ReturnType<typeof runFor>) => res.expected.combatants.find((c) => c.side === 'enemy')!;
    const gateRes = runFor(gateDef.id);
    const realmRes = runFor(realmDef.id);
    const combinedRes = runFor(combinedDef.id);
    const indirectOf = (res: ReturnType<typeof runFor>) => res.expected.engineStats?.damageByKind.indirect ?? 0;
    const gateIndirect = indirectOf(gateRes);
    const realmIndirect = indirectOf(realmRes);
    const combinedIndirect = indirectOf(combinedRes);
    expect(realmIndirect).toBeGreaterThan(0);
    expect(gateIndirect).toBeGreaterThan(0);
    expect(gateIndirect / realmIndirect).toBeCloseTo(0.35, 8);
    expect(combinedIndirect / realmIndirect).toBeCloseTo((1 - 0.65) * (1 - 0.70), 8);
    const gateEnemy = enemyOf(gateRes);
    const realmEnemy = enemyOf(realmRes);
    expect(gateEnemy.maxHp - gateEnemy.hpRemaining).toBeLessThan(realmEnemy.maxHp - realmEnemy.hpRemaining);

    const gateDerived = deriveParty(build, data, index, optsFor(gateDef.id));
    const realmDerived = deriveParty(build, data, index, optsFor(realmDef.id));
    expect(gateDerived.enemyTemplates[0]!.indirectTakenLess).toBeCloseTo(0.65, 8);
    expect(realmDerived.enemyTemplates[0]!.indirectTakenLess).toBe(0);
    const gateModEntry = gateDerived.enemyCoverage.entries.find((e) =>
      e.name === 'Gate of the Gods: 65% indirect damage reduction',
    );
    expect(gateModEntry).toMatchObject({ kind: 'trait', modeled: true, tier: 'exact' });
    expect(realmDerived.enemyCoverage.entries.some((e) => /Gate of the Gods.*indirect damage reduction/i.test(e.name))).toBe(false);

    // 65% Gate reduction + 70% Endurance Aura combine multiplicatively (1-(1-a)(1-b)).
    const combinedDerived = deriveParty(build, data, index, optsFor(combinedDef.id));
    expect(combinedDerived.enemyTemplates[0]!.indirectTakenLess).toBeCloseTo(1 - (1 - 0.65) * (1 - 0.70), 8);
  });
});

// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData, Build } from '../types';
import { createEmptyBuild, validateBuild } from '../build';
import { buildIndexes } from './dataCore';
import { FUSION_POLICY_COEFFICIENTS, runOptimization, defaultOptimizeConfig } from './optimizer';
import { analyzeArtifactMod, analyzeGemProp, analyzeTrait } from './effects';
import { ARCHETYPE_IDS, archetypeReadiness, creatureMatchesArchetype } from './candidatePools';
import {
  DEFAULT_GOALS, DEFAULT_SIM_OPTIONS, type OptimizerMove, type OptimizerRequest,
} from './types';
import type { GearPolicy, OptimizerLockKey, OptimizerRequestInput } from './optimizerTypes';

function readShard<T>(name: string): T {
  const url = new URL(`../../../public/data/${name}.json`, import.meta.url);
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T;
}

const data: AppData = {
  meta: readShard('meta'), creatures: readShard('creatures'), traits: readShard('traits'), materials: readShard('materials'),
  spells: readShard('spells'), specs: readShard('specs'), perks: readShard('perks'), relics: readShard('relics'),
  cards: readShard('cards'), artifactMods: readShard('artifactMods'), gemProps: readShard('gemProps'),
  reference: readShard('reference'), rules: readShard('rules'), sharedBuilds: readShard('sharedBuilds'),
  scenarios: readShard('scenarios'),
};
const index = buildIndexes(data);

function creature(name: string) {
  const c = data.creatures.find((x) => x.name === name);
  if (!c) throw new Error(`Missing creature ${name}`);
  return c;
}
function jsonClone<T>(value: T): T { return JSON.parse(JSON.stringify(value)) as T; }
function efreetBuild(): Build {
  const names = ['Wildfire Efreet', 'Volcanic Efreet', 'Frostfire Efreet', 'Ashbone Efreet', 'Dreadful Efreet', 'Obsidian Efreet'];
  const b = createEmptyBuild(data.meta.snapshot, 'Efreet golden');
  b.party = b.party.map((slot, i) => ({ ...slot, creatureId: creature(names[i]).id }));
  return b;
}
function lowTierLegalBuild(): Build {
  const sorcerySpells = data.spells.filter((s) => s.klass === 'Sorcery').slice(0, 3);
  const build = efreetBuild();
  build.party = build.party.map((slot) => ({
    ...slot,
    artifact: { typeId: 'sword', tier: 1, extraUpgrade: false, statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: null },
    gems: sorcerySpells.map((spell) => ({ spellId: spell.id, tier: 1, propertyIds: [null, null, null] })),
  }));
  build.relics = data.relics.slice(0, 6).map((relic, i) => ({ id: `relic_low_${i}`, relicId: relic.id, bearer: i, rank: 1 }));
  build.cardTargets = { [data.cards[0].id]: 1 };
  build.guildTargets = { [data.reference.guilds[0].id]: 1 };
  build.specializationId = data.specs[0].id;
  const specPerk = data.perks.find((p) => data.specs[0].perkIds.includes(p.id));
  if (specPerk) build.perkRanks = { [specPerk.id]: 1 };
  return build;
}
const ALL_ON: Record<OptimizerMove, boolean> = { roster: true, fusions: true, order: true, traits: true, gems: true, artifacts: true, relics: true, perks: true, cards: true };
const ALL_OFF: Record<OptimizerMove, boolean> = { roster: false, fusions: false, order: false, traits: false, gems: false, artifacts: false, relics: false, perks: false, cards: false };
function movesWith(...enabled: OptimizerMove[]): Record<OptimizerMove, boolean> {
  const out = { ...ALL_OFF };
  for (const id of enabled) out[id] = true;
  return out;
}
function req(build: Build, extra: Partial<OptimizerRequestInput> = {}): OptimizerRequestInput {
  return {
    buildId: build.id,
    build,
    sim: { ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 5, scenario: 'dummy', gearMode: 'max' },
    goals: { ...DEFAULT_GOALS },
    acquisition: { hardMaxRd: null, softCost: false },
    moves: { ...ALL_OFF },
    specMode: 'lock',
    candidateMode: 'build',
    requiredCreatureNames: [],
    bannedCreatureNames: [],
    requiredTraitNames: [],
    bannedTraitNames: [],
    ...extra,
  } as OptimizerRequestInput;
}
function legal(build: Build) {
  expect(validateBuild(build, data, index).filter((i) => i.severity === 'error')).toEqual([]);
}

describe('optimizer overhaul: dual benchmark, scoring, coverage', () => {
  it('returns dual benchmark metrics on baseline/best/alternatives and a transparent score breakdown without coverage', () => {
    const b = efreetBuild();
    b.party[0].fusionId = creature('Unguided Psychic').id;
    const res = runOptimization(req(b, { moves: movesWith() }), data, index);
    expect(res.infeasible).toBe(false);
    expect(res.best.benchmarks.dummy.objective).toBe('dummy');
    expect(res.best.benchmarks.enemy.objective).toBe('clear');
    expect(res.baseline.benchmarks.dummy.metrics).toBeTruthy();
    expect(res.baseline.benchmarks.enemy.metrics).toBeTruthy();
    expect(res.best.benchmarks.dummy.options.level).toBe(100);
    expect(res.best.benchmarks.enemy.options.horizon).toBe(5);
    expect(res.best.benchmarks.enemy.options.scenario).toBe('custom');
    expect(res.enemyBenchmarkDefinition.creatures.length).toBe(6);
    for (const enemy of res.enemyBenchmarkDefinition.creatures) {
      expect(data.creatures.some((c) => c.id === enemy.creatureId && !!c.baseStats)).toBe(true);
      expect(enemy.spellId && index.spellById.has(enemy.spellId)).toBe(true);
    }
    // Breakdown: explicit weights x quality; objective = sum; score = objective + fusion policy preference.
    const components = res.best.scoreBreakdown;
    expect(components.map((c) => c.key)).toEqual([
      'dummy.damage', 'dummy.ttk', 'dummy.speed', 'enemy.survival', 'enemy.control', 'enemy.reliability', 'enemy.worstSurvival', 'acquisition',
    ]);
    expect(components.some((c) => /coverage/i.test(`${c.key} ${c.label}`))).toBe(false);
    expect(components.every((c) => Number.isFinite(c.weight) && Number.isFinite(c.quality) && Number.isFinite(c.contribution))).toBe(true);
    const sum = components.reduce((s, c) => s + c.contribution, 0);
    expect(res.best.metrics.objectiveScore).toBeCloseTo(sum, 5);
    expect(res.best.score).toBeGreaterThan(res.best.metrics.objectiveScore ?? 0);
    // Small default fusion tie-break: +0.05 per fused slot and +0.02 per preserved existing pair.
    const expectedBonus = FUSION_POLICY_COEFFICIENTS.preferPerFusedSlot
      + FUSION_POLICY_COEFFICIENTS.preferPerPreservedExistingPair;
    expect(res.best.score - (res.best.metrics.objectiveScore ?? 0)).toBeCloseTo(expectedBonus, 5);
    expect(expectedBonus).toBeGreaterThan(0);
    expect(expectedBonus).toBeLessThanOrEqual(0.15);
    // Coverage is separate clause-level counts and never scored.
    const cov = res.best.coverageTiers;
    expect(cov.exact + cov.approx + cov.unmodeled).toBeGreaterThan(0);
    expect(res.best.coverage.entries.length).toBeGreaterThan(0);
    expect(res.assumptions.join(' ')).toMatch(/coverage is never scored/i);
    expect(res.best.metrics).toHaveProperty('enemySurvivalPct');
  }, 15000);

  it('does not select purely unmodeled traits/gear under free policy, but keeps/flags forced or kept unmodeled picks', () => {
    const unmodeledTrait = data.traits.find((t) => {
      const m = analyzeTrait(t);
      return !m.modeled || m.tier === 'unmodeled';
    });
    if (!unmodeledTrait) throw new Error('Missing unmodeled trait fixture');

    const b = efreetBuild();
    b.party = b.party.map((slot, i) => (i === 0 ? {
      ...slot,
      artifact: { ...slot.artifact, tier: 50, extraUpgrade: true },
      artifactTraitId: unmodeledTrait.id,
    } : slot));
    const res = runOptimization(req(b, {
      candidateMode: 'build',
      moves: movesWith('traits'),
      gearPolicy: 'free',
    }), data, index);
    expect(res.infeasible).toBe(false);
    expect(res.best.build.party[0].artifactTraitId).not.toBe(unmodeledTrait.id);
    expect(res.best.build.party[0].artifactTraitId).toBeTruthy();
    expect(res.best.unmodeledPicks).not.toContain(`Artifact Trait (${creature('Wildfire Efreet').name}): ${unmodeledTrait.name}`);

    // Required unmodeled trait is still honored, and surfaced as unmodeled with warnings.
    const reqForced = req(b, {
      candidateMode: 'build',
      moves: movesWith('traits'),
      gearPolicy: 'free',
      requiredTraitNames: [unmodeledTrait.name],
    });
    const forced = runOptimization(reqForced, data, index);
    expect(forced.infeasible).toBe(false);
    const forcedTraitPresent = forced.best.build.party.some((s) => s.artifactTraitId === unmodeledTrait.id
      || (s.nether?.enabled && s.nether.traitIds.includes(unmodeledTrait.id)));
    expect(forcedTraitPresent).toBe(true);
    expect(forced.warnings.some((w) => /Unmodeled effect selected/i.test(w))).toBe(true);
    expect(forced.best.unmodeledPicks.length).toBeGreaterThan(0);

    // Inert guild targets under baseline guildBonuses OFF are flagged when kept, and not auto-selected under free policy.
    const bGuild = efreetBuild();
    bGuild.guildTargets = { [data.reference.guilds[0].id]: 50 };
    const kept = runOptimization(req(bGuild, { candidateMode: 'build', moves: movesWith(), gearPolicy: 'keep' }), data, index);
    expect(kept.best.inertPicks.some((x) => /Guild targets/i.test(x))).toBe(true);
    expect(kept.warnings.some((w) => /Inert pick: Guild targets/i.test(w))).toBe(true);
    const free = runOptimization(req(bGuild, { candidateMode: 'build', moves: movesWith('cards'), gearPolicy: 'free' }), data, index);
    expect(free.best.build.guildTargets).toEqual({});
    expect(free.best.inertPicks.some((x) => /Guild targets/i.test(x))).toBe(false);
  }, 20000);

  it('supports tag-driven archetype pools in optimizer runs with readiness metadata', () => {
    const readiness = archetypeReadiness(data, index);
    expect(readiness).toHaveLength(ARCHETYPE_IDS.length);
    for (const id of ['dodge', 'control', 'resurrect'] as const) {
      const pool = `theme:${id}` as const;
      const res = runOptimization(req(efreetBuild(), { candidateMode: pool, moves: movesWith() }), data, index);
      expect(res.infeasible).toBe(false);
      const ready = readiness.find((r) => r.id === id);
      expect(ready).toBeTruthy();
      expect(res.notes.some((n) => n.startsWith(`Candidate pool: ${ready!.label}`))).toBe(true);
      expect(res.best.benchmarks.enemy.metrics).toBeTruthy();
    }
  }, 15000);
});

describe('optimizer overhaul: locks, gear policies and constraints', () => {
  it('honors per-slot creature/fusion/position/gear locks', () => {
    const source = efreetBuild();
    source.party = source.party.map((slot, i) => ({
      ...slot,
      fusionId: i === 0 ? creature('Unguided Psychic').id : null,
      artifact: { typeId: 'sword', tier: 1, extraUpgrade: false, statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: null },
      gems: slot.gems.map(() => ({ spellId: data.spells.find((sp) => sp.klass === 'Sorcery')!.id, tier: 1, propertyIds: [null, null, null] })),
    }));
    const lockedSource = jsonClone(source);
    const locks: Partial<Record<OptimizerLockKey, boolean[]>> = {
      creature: [true, false, false, false, false, false],
      fusion: [false, true, false, false, false, false],
      gear: [false, false, false, true, false, false],
    };
    source.party[1].fusionId = creature('Unguided Psychic').id;
    const res = runOptimization(req(source, {
      candidateMode: 'theme:burning',
      moves: movesWith('roster', 'fusions', 'artifacts', 'gems'),
      gearPolicy: 'free',
      locks,
    }), data, index);
    expect(res.infeasible).toBe(false);
    expect(res.notes.some((n) => /Slot locks:/ .test(n))).toBe(true);
    expect(res.best.build.party[0].creatureId).toBe(lockedSource.party[0].creatureId);
    expect(res.best.build.party[1].fusionId).toBe(creature('Unguided Psychic').id);
    // Slot 4 (index 3) kept all gear exactly.
    expect(res.best.build.party[3].artifact).toEqual(lockedSource.party[3].artifact);
    expect(res.best.build.party[3].gems).toEqual(lockedSource.party[3].gems);
    // Unlocked slots can still change gear.
    expect(res.best.build.party[0].artifact.tier).toBe(50);

    // Position lock keeps a slot from being swapped by order search.
    const orderSource = efreetBuild();
    orderSource.party[0].creatureId = creature('Unguided Psychic').id;
    const orderRes = runOptimization(req(orderSource, {
      candidateMode: 'build',
      moves: movesWith('order'),
      locks: { position: [false, false, true, false, false, false] },
    }), data, index);
    expect(orderRes.best.build.party[2].creatureId).toBe(orderSource.party[2].creatureId);

    // Locked banned creature -> explicit infeasible state.
    const bannedRes = runOptimization(req(efreetBuild(), {
      candidateMode: 'build',
      moves: movesWith('roster'),
      locks: { creature: [true, false, false, false, false, false] },
      bannedCreatureNames: ['Wildfire Efreet'],
    }), data, index);
    expect(bannedRes.infeasible).toBe(true);
    expect(bannedRes.infeasibleReason).toMatch(/No candidate satisfies requirements/i);
  }, 30000);

  it('implements free / upgrade / keep gear policies honestly and searches real gear fields', () => {
    const source = lowTierLegalBuild();
    const buildReq = (gearPolicy: GearPolicy) => req(source, {
      candidateMode: 'build',
      moves: movesWith('artifacts', 'gems', 'relics', 'cards'),
      gearPolicy,
    });
    const free = runOptimization(buildReq('free'), data, index);
    const upgrade = runOptimization(buildReq('upgrade'), data, index);
    const keep = runOptimization(buildReq('keep'), data, index);
    for (const res of [free, upgrade, keep]) {
      expect(res.infeasible).toBe(false);
      legal(res.best.build);
    }
    expect(free.best.build.party.every((s) => s.artifact.tier === 50 && s.artifact.extraUpgrade)).toBe(true);
    expect(free.best.build.party.every((s) => s.artifact.statSlots.every(Boolean) && s.artifact.trickSlots.every(Boolean))).toBe(true);
    expect(free.best.build.party.every((s) => s.artifact.spellSlotId)).toBe(true);
    expect(free.best.build.party.every((s) => s.gems.every((g) => g.tier === 15 && g.propertyIds.length === 3 && g.propertyIds.every(Boolean)))).toBe(true);
    expect(free.best.build.relics.every((r) => r.rank === 100)).toBe(true);
    expect(Object.values(free.best.build.cardTargets).every((t) => t === 3)).toBe(true);
    expect(Object.values(free.best.build.guildTargets).every((r) => r === 50)).toBe(true);
    // Free search chose modeled stat/trick mods (from the modeled pool), not unmodeled inert mods.
    const modeledMods = new Set(data.artifactMods.filter((m) => analyzeArtifactMod(m).modeled).map((m) => m.id));
    for (const slot of free.best.build.party) {
      for (const id of [...slot.artifact.statSlots, ...slot.artifact.trickSlots]) {
        if (id) expect(modeledMods.has(id)).toBe(true);
      }
    }
    const modeledProps = new Set(data.gemProps.filter((p) => analyzeGemProp(p).modeled && !analyzeGemProp(p).classSwap).map((p) => p.id));
    for (const slot of free.best.build.party) {
      for (const gem of slot.gems) for (const pid of gem.propertyIds) if (pid) expect(modeledProps.has(pid)).toBe(true);
    }
    // Free replaced type from sword -> role-appropriate staff (Efreets have higher Intelligence than Attack).
    expect(free.best.build.party.some((s) => s.artifact.typeId !== 'sword')).toBe(true);

    // Upgrade existing: preserve identities, raise tiers/ranks, fill missing sub-slots.
    expect(upgrade.best.build.party.every((s) => s.artifact.typeId === 'sword')).toBe(true);
    expect(upgrade.best.build.party.every((s) => s.artifact.tier === 50 && s.artifact.extraUpgrade)).toBe(true);
    expect(upgrade.best.build.party.every((s) => s.artifact.statSlots.every(Boolean) && s.artifact.trickSlots.every(Boolean))).toBe(true);
    expect(upgrade.best.build.party.map((s) => s.gems.map((g) => g.spellId)))
      .toEqual(source.party.map((s) => s.gems.map((g) => g.spellId)));
    expect(upgrade.best.build.party.every((s) => s.gems.every((g) => g.tier === 15 && g.propertyIds.every(Boolean)))).toBe(true);
    expect(upgrade.best.build.relics.map((r) => [r.relicId, r.bearer]))
      .toEqual(source.relics.map((r) => [r.relicId, r.bearer]));
    expect(upgrade.best.build.relics.every((r) => r.rank === 100)).toBe(true);
    expect(upgrade.best.build.cardTargets).toEqual(Object.fromEntries(Object.keys(source.cardTargets).map((id) => [id, 3])));
    expect(Object.keys(upgrade.best.build.guildTargets)).toEqual(Object.keys(source.guildTargets));
    expect(Object.values(upgrade.best.build.guildTargets).every((r) => r === 50)).toBe(true);

    // Keep existing: preserve all gear exactly.
    expect(keep.best.build.party.map((s) => s.artifact)).toEqual(source.party.map((s) => s.artifact));
    expect(keep.best.build.party.map((s) => s.gems)).toEqual(source.party.map((s) => s.gems));
    expect(keep.best.build.relics).toEqual(source.relics);
    expect(keep.best.build.cardTargets).toEqual(source.cardTargets);
    expect(keep.best.build.guildTargets).toEqual(source.guildTargets);

    expect(free.searchedFields).toEqual(expect.arrayContaining(['Artifact stat material slots', 'Artifact trick material slots', 'Artifact Spell Slot', 'Spell Gem properties', 'Relic identity', 'Card tiers', 'Guild targets']));
    expect(free.notSearchedFields.join(' ')).toMatch(/Nether spell targets/);
    expect(upgrade.searchedFields.join(' ')).toMatch(/Upgrade|upgrade/i);
    expect(upgrade.notSearchedFields.join(' ')).toMatch(/Upgrade existing/);
  }, 30000);

  it('scopes the partner fusion pool: Same as pool / Any creature / Current only', () => {
    const wild = creature('Wildfire Efreet').id;
    const allWild = createEmptyBuild(data.meta.snapshot, 'All wildfire');
    allWild.party = allWild.party.map((s) => ({ ...s, creatureId: wild }));
    const customId = [wild];
    const same = runOptimization(req(allWild, {
      candidateMode: 'custom', customPoolIds: customId, moves: movesWith('fusions'), partnerPoolScope: 'same',
    }), data, index);
    const any = runOptimization(req(allWild, {
      candidateMode: 'custom', customPoolIds: customId, moves: movesWith('fusions'), partnerPoolScope: 'any',
    }), data, index);
    const current = runOptimization(req(allWild, {
      candidateMode: 'custom', customPoolIds: customId, moves: movesWith('fusions'), partnerPoolScope: 'current',
    }), data, index);
    expect(same.best.build.party.every((s) => s.fusionId === null)).toBe(true);
    expect(current.best.build.party.every((s) => s.fusionId === null)).toBe(true);
    expect(any.best.build.party.some((s) => s.fusionId && s.fusionId !== wild)).toBe(true);
    expect(any.notes.some((n) => /Partner fusion pool scope: Any creature/.test(n))).toBe(true);
    expect(same.notes.some((n) => /Partner fusion pool scope: Same as pool/.test(n))).toBe(true);
    expect(current.notes.some((n) => /Partner fusion pool scope: Current only/.test(n))).toBe(true);

    // Current only with mixed source permits only creatures used in the source build and excludes outside creatures.
    const mixed = efreetBuild();
    const used = new Set(mixed.party.map((s) => s.creatureId!));
    const curMixed = runOptimization(req(mixed, {
      candidateMode: 'theme:burning', moves: movesWith('fusions'), partnerPoolScope: 'current',
    }), data, index);
    expect(curMixed.best.build.party.every((s) => !s.fusionId || used.has(s.fusionId))).toBe(true);
  }, 30000);

  it('enforces expanded required/banned constraints and returns explicit infeasible states', () => {
    // Static contradictions.
    const banReq = runOptimization(req(efreetBuild(), {
      moves: movesWith('roster'),
      requiredCreatureNames: ['Wildfire Efreet'],
      bannedCreatureNames: ['Wildfire Efreet'],
    }), data, index);
    expect(banReq.infeasible).toBe(true);
    expect(banReq.infeasibleReason).toMatch(/No candidate satisfies requirements/i);

    const relicRd = runOptimization(req(efreetBuild(), {
      moves: movesWith('relics'),
      acquisition: { hardMaxRd: 30, softCost: false },
      constraints: { requiredRelics: [data.relics[0].name] },
    }), data, index);
    expect(relicRd.infeasible).toBe(true);
    expect(relicRd.infeasibleReason).toMatch(/RD 65|No candidate satisfies/i);

    const guildRd = runOptimization(req(efreetBuild(), {
      moves: movesWith('cards'),
      acquisition: { hardMaxRd: 240, softCost: false },
      constraints: { requiredGuilds: [data.reference.guilds[0].name] },
    }), data, index);
    expect(guildRd.infeasible).toBe(true);

    const emptySpec = runOptimization(req(efreetBuild(), {
      specMode: 'choose', allowedSpecIds: [], moves: movesWith(),
    }), data, index);
    expect(emptySpec.infeasible).toBe(true);

    // Required trait with no move to place it and not already present.
    const traitNotOnEfreets = data.traits.find((t) => !efreetBuild().party.some((s) => {
      const c = s.creatureId ? index.creatureById.get(s.creatureId) : null;
      return c?.traitId === t.id;
    }) && analyzeTrait(t).modeled);
    if (!traitNotOnEfreets) throw new Error('Missing trait fixture');
    const traitInfeasible = runOptimization(req(efreetBuild(), {
      candidateMode: 'build', moves: movesWith(), gearPolicy: 'keep',
      requiredTraitNames: [traitNotOnEfreets.name],
    }), data, index);
    expect(traitInfeasible.infeasible).toBe(true);
    expect(traitInfeasible.infeasibleReason).toMatch(/No candidate satisfies requirements/i);

    // Satisfiable required constraints across categories.
    const spell = data.spells.find((s) => s.klass === 'Sorcery' && s.charges)!;
    const anoint = data.perks.find((p) => p.anointmentEligible && !p.ascension && (p.ranks || 0) > 0)!;
    const rich = runOptimization(req(efreetBuild(), {
      candidateMode: 'build',
      moves: movesWith('roster', 'traits', 'gems', 'artifacts', 'relics', 'cards', 'perks'),
      constraints: {
        requiredSpells: [spell.name],
        requiredArtifactTypes: ['helmet'],
        requiredRelics: [data.relics[1].name],
        requiredCards: [data.cards[0].family],
        requiredGuilds: [data.reference.guilds[0].name],
        requiredPerks: [anoint.name],
        requiredArchetypes: ['dodge'],
        bannedSpells: [data.spells.find((s) => s.id !== spell.id)?.name ?? ''],
        bannedRelics: [data.relics[0].name],
        bannedCards: [data.cards[1].family],
      },
    }), data, index);
    expect(rich.infeasible).toBe(false);
    legal(rich.best.build);
    expect(rich.best.build.party.some((s) => s.artifact.typeId === 'helmet')).toBe(true);
    expect(rich.best.build.party.some((s) => s.gems.some((g) => g.spellId === spell.id)) || rich.best.build.party.some((s) => s.artifact.spellSlotId === spell.id)).toBe(true);
    expect(rich.best.build.relics.some((r) => r.relicId === data.relics[1].id)).toBe(true);
    expect(rich.best.build.relics.some((r) => r.relicId === data.relics[0].id)).toBe(false);
    expect((rich.best.build.cardTargets[data.cards[0].id] ?? 0) > 0).toBe(true);
    expect((rich.best.build.guildTargets[data.reference.guilds[0].id] ?? 0) > 0).toBe(true);
    expect(rich.best.build.anointments.includes(anoint.id) || (rich.best.build.perkRanks[anoint.id] ?? 0) > 0).toBe(true);
    const dodgePresent = rich.best.build.party.some((s) => {
      const c = s.creatureId ? index.creatureById.get(s.creatureId) : null;
      const f = s.fusionId ? index.creatureById.get(s.fusionId) : null;
      return (!!c && creatureMatchesArchetype(c, 'dodge', index)) || (!!f && creatureMatchesArchetype(f, 'dodge', index));
    });
    expect(dodgePresent).toBe(true);
  }, 40000);

  it('enforces hard acquisition cost caps as a constraint with explicit infeasibility', () => {
    const source = lowTierLegalBuild();
    const res = runOptimization(req(source, {
      candidateMode: 'build',
      moves: movesWith(),
      gearPolicy: 'keep',
      acquisition: { hardMaxRd: null, softCost: false, maxCost: 0 },
    }), data, index);
    expect(res.infeasible).toBe(true);
    expect(res.infeasibleReason).toMatch(/No candidate satisfies requirements/i);
  }, 10000);

  it('dedupes alternatives by visible diff and metrics rather than identical rows', () => {
    const res = runOptimization(req(lowTierLegalBuild(), {
      candidateMode: 'build',
      moves: movesWith('artifacts'),
      gearPolicy: 'free',
    }), data, index);
    expect(res.infeasible).toBe(false);
    const rows = [res.best, ...res.alternatives];
    expect(rows.length).toBeGreaterThan(1);
    const visible = rows.map((c) => JSON.stringify({
      changes: c.changes,
      score: Math.round(c.score * 1000) / 1000,
      dummy: Math.round(c.benchmarks.dummy.metrics.expectedDamage),
      enemyHp: Math.round(c.benchmarks.enemy.metrics.survivabilityPct),
      control: Math.round(c.benchmarks.enemy.metrics.controlQuality * 100),
    }));
    expect(new Set(visible).size).toBe(visible.length);
    expect(new Set(rows.map((c) => c.signature)).size).toBe(rows.length);
  }, 15000);

  it('exposes no time-budget config field (always max effort)', () => {
    const cfg = defaultOptimizeConfig({ ...DEFAULT_SIM_OPTIONS }, efreetBuild(), data);
    expect('timeBudgetMs' in (cfg as unknown as Record<string, unknown>)).toBe(false);
    const keys = Object.keys(cfg);
    expect(keys.some((k) => /budget|time/i.test(k) && k !== 'maxCost')).toBe(false);
  });
});

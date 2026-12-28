// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData, Build } from '../types';
import { createEmptyBuild, makeEmptyGem, validateBuild } from '../build';
import { buildIndexes } from './dataCore';
import { defaultOptimizeConfig, resolveOptimizerGearCaps, runOptimization } from './optimizer';
import { STAGE_ENVELOPES } from '../stagePresets';
import { createMemoryStorage, loadOptimizeConfig, saveOptimizeConfig } from '../optimizeStore';
import { DEFAULT_GOALS, DEFAULT_SIM_OPTIONS, type OptimizerRequest } from './types';
import type { OptimizerRequestExtras } from './optimizerTypes';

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

const NO_MOVES = { roster: false, fusions: false, order: false, traits: false, gems: false, artifacts: false, relics: false, perks: false, cards: false };

const creature = (name: string) => {
  const c = data.creatures.find((x) => x.name === name);
  if (!c) throw new Error(`Missing creature ${name}`);
  return c;
};
function efreetBuild(count = 2): Build {
  const names = ['Wildfire Efreet', 'Volcanic Efreet', 'Frostfire Efreet', 'Ashbone Efreet', 'Dreadful Efreet', 'Obsidian Efreet'];
  const b = createEmptyBuild(data.meta.snapshot, 'Efreet caps fixture');
  b.party = b.party.map((slot, i) => ({ ...slot, creatureId: i < count ? creature(names[i]!).id : null }));
  b.specializationId = 'spec:cleric';
  return b;
}

const clericPerk = data.perks.find((p) => p.specId === 'spec:cleric' && !p.ascension && p.ranks >= 2)!;
const clericAscPerk = data.perks.find((p) => p.specId === 'spec:cleric' && p.ascension)!;
const anointPerk = data.perks.find((p) => p.anointmentEligible)!;
const relicIds = data.relics.slice(0, 2).map((r) => r.id);
const cardIds = data.cards.slice(0, 2).map((c) => c.id);
const guildId = data.reference.guilds[0]!.id;
const statMod = data.artifactMods.find((m) => m.category === 'stat')!.id;
const trickGem = data.artifactMods.find((m) => m.key === 'SPELLGEMSLOTS')!.id;
const trickOther = data.artifactMods.find((m) => m.category === 'trick' && m.key !== 'SPELLGEMSLOTS')!.id;
const traitId = data.traits[0]!.id;
const spellId = data.spells[0]!.id;
const gemPropIds = data.gemProps.slice(0, 3).map((g) => g.id);

function fullGearBuild(): Build {
  const b = efreetBuild(2);
  b.ascensionAllSpecs = true;
  b.perkRanks = { [clericPerk.id]: Math.min(2, clericPerk.ranks), [clericAscPerk.id]: 1 };
  b.perkOrder = [clericPerk.id, clericAscPerk.id];
  b.anointments = [anointPerk.id];
  b.cardTargets = Object.fromEntries(cardIds.map((id) => [id, 3]));
  b.guildTargets = { [guildId]: 50 };
  b.relics = relicIds.map((relicId, i) => ({ id: `relic_plan_${i}`, relicId, bearer: i, rank: 50 }));
  b.party = b.party.map((slot, i) => (i < 2 ? {
    ...slot,
    id: `caps_slot_${i}`,
    artifact: {
      typeId: 'staff',
      tier: 50,
      extraUpgrade: true,
      statSlots: [statMod, statMod, statMod],
      trickSlots: [trickGem, trickOther],
      spellSlotId: spellId,
    },
    artifactTraitId: traitId,
    nether: {
      enabled: true,
      rarity: 300,
      traitIds: [traitId, null, null],
      spellIds: [spellId, null, null],
      extraGemSlots: 1,
      note: 'Nether note.',
    },
    gems: [
      { spellId, tier: 15, propertyIds: [...gemPropIds] },
      makeEmptyGem(),
      makeEmptyGem(),
      makeEmptyGem(),
      makeEmptyGem(),
    ],
  } : slot));
  return b;
}

function baseRequest(build: Build, overrides: Partial<OptimizerRequest & OptimizerRequestExtras> = {}): OptimizerRequest & OptimizerRequestExtras {
  return {
    buildId: build.id,
    build,
    sim: { ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 5, scenario: 'dummy', gearMode: 'max' },
    goals: { ...DEFAULT_GOALS },
    acquisition: { hardMaxRd: null, softCost: false },
    moves: { ...NO_MOVES },
    specMode: 'lock',
    candidateMode: 'build',
    requiredCreatureNames: [],
    bannedCreatureNames: [],
    requiredTraitNames: [],
    bannedTraitNames: [],
    timeBudgetMs: 0,
    ...overrides,
  };
}
function keepRequest(build: Build, overrides: Partial<OptimizerRequest & OptimizerRequestExtras> = {}) {
  return baseRequest(build, {
    gearPolicy: 'keep',
    moves: { ...NO_MOVES },
    sim: { ...DEFAULT_SIM_OPTIONS, gearMode: 'max', baseline: { ...DEFAULT_SIM_OPTIONS.baseline, guildBonuses: true } },
    ...overrides,
  });
}
function errorsOf(build: Build) {
  return validateBuild(build, data, index).filter((i) => i.severity === 'error');
}

describe('resolveOptimizerGearCaps', () => {
  it('returns null for absent/empty caps and resolves stage presets, merges, clamps and schedules', () => {
    expect(resolveOptimizerGearCaps(null, DEFAULT_SIM_OPTIONS, data)).toBeNull();
    expect(resolveOptimizerGearCaps({}, DEFAULT_SIM_OPTIONS, data)).toBeNull();
    expect(resolveOptimizerGearCaps({ gearCaps: {}, stageCaps: null, stageId: null }, DEFAULT_SIM_OPTIONS, data)).toBeNull();
    expect(resolveOptimizerGearCaps({ stageId: 'story' as never }, DEFAULT_SIM_OPTIONS, data)).toBeNull();

    const early = resolveOptimizerGearCaps({ stageId: 'early' }, DEFAULT_SIM_OPTIONS, data)!;
    expect(early).toEqual({ ...STAGE_ENVELOPES.early });
    expect(early).toMatchObject({
      maxArtifactTier: 5, allowExtraUpgrade: false, maxGemTier: 5, maxRelicRank: 0, maxCardTier: 0,
      allowNether: false, allowGuilds: false, allowAnointments: false, allowAscension: false,
      maxCreatureRd: 25, allowExotics: false,
    });
    const partial = resolveOptimizerGearCaps({ gearCaps: { maxArtifactTier: 10 } }, DEFAULT_SIM_OPTIONS, data)!;
    expect(partial).toMatchObject({
      maxArtifactTier: 10, allowExtraUpgrade: true, maxGemTier: 15, maxRelicRank: 100, maxCardTier: 3,
      allowNether: true, allowGuilds: true, allowAnointments: true, allowAscension: true,
      maxCreatureRd: null, allowExotics: true,
    });
    const merged = resolveOptimizerGearCaps({
      stageId: 'gate',
      stageCaps: { maxGemTier: 10, maxCardTier: 1 },
      gearCaps: { maxArtifactTier: 35, allowAnointments: true },
    }, DEFAULT_SIM_OPTIONS, data)!;
    expect(merged).toMatchObject({
      maxArtifactTier: 35, maxGemTier: 10, maxCardTier: 1, allowAnointments: true,
      allowNether: true, allowGuilds: false, allowAscension: false, allowExtraUpgrade: true,
    });
    const clamped = resolveOptimizerGearCaps({
      gearCaps: { maxArtifactTier: 999, maxGemTier: -5, maxRelicRank: 500, maxCardTier: 99, maxCreatureRd: 0 },
    }, DEFAULT_SIM_OPTIONS, data)!;
    expect(clamped).toMatchObject({ maxArtifactTier: 50, maxGemTier: 1, maxRelicRank: 100, maxCardTier: 3, maxCreatureRd: 1 });

    const schedule = [
      { rd: 30, maxArtifactTier: 15 },
      { rd: 1, maxArtifactTier: 5 },
      { rd: 15, maxArtifactTier: 10 },
    ];
    expect(resolveOptimizerGearCaps({ gearCaps: { artifactTierSchedule: schedule } }, { realmDepth: 5 }, data)!.maxArtifactTier).toBe(5);
    expect(resolveOptimizerGearCaps({ gearCaps: { artifactTierSchedule: schedule } }, { realmDepth: 20 }, data)!.maxArtifactTier).toBe(10);
    expect(resolveOptimizerGearCaps({ gearCaps: { artifactTierSchedule: schedule } }, { realmDepth: 50 }, data)!.maxArtifactTier).toBe(15);
    expect(resolveOptimizerGearCaps({
      stageId: 'early', gearCaps: { artifactTierSchedule: schedule },
    }, { realmDepth: 50 }, data)!.maxArtifactTier).toBe(5);
  });
});

describe('optimizer stage caps enforcement', () => {
  it('applies default uncapped behavior, stage envelopes and custom gearCaps', () => {
    const uncapped = runOptimization(keepRequest(fullGearBuild()), data, index);
    expect(uncapped.infeasible).toBe(false);
    expect(uncapped.gearCaps).toBeNull();
    expect(uncapped.stageId).toBeNull();
    expect(uncapped.notes.some((n) => /active gear caps|Stage caps active/i.test(n))).toBe(false);
    expect(uncapped.notSearchedFields.some((n) => /active gear caps/i.test(n))).toBe(false);
    const uncappedBest = uncapped.best.build;
    expect(uncappedBest.party.some((s) => s.artifact.tier > 5)).toBe(true);
    expect(uncappedBest.party.some((s) => s.gems.some((g) => g.tier > 5))).toBe(true);
    expect(uncappedBest.relics.length).toBeGreaterThan(0);
    expect(Object.values(uncappedBest.cardTargets).some((t) => (t ?? 0) >= 2)).toBe(true);
    expect(Object.values(uncappedBest.guildTargets).some((r) => (r ?? 0) > 0)).toBe(true);

    const early = runOptimization(keepRequest(fullGearBuild(), { stageId: 'early' }), data, index);
    expect(early.infeasible).toBe(false);
    expect(early.stageId).toBe('early');
    expect(early.gearCaps).toEqual(STAGE_ENVELOPES.early);
    expect(early.notes.some((n) => /Early .* RD 1.25 stage planning envelope/.test(n))).toBe(true);
    expect(early.notes.some((n) => /not a game restriction/i.test(n))).toBe(true);
    expect(early.notSearchedFields.join(' ')).toMatch(/active gear caps/);
    const earlyBest = early.best.build;
    for (const slot of earlyBest.party) {
      expect(slot.artifact.tier).toBeLessThanOrEqual(5);
      expect(slot.artifact.extraUpgrade).toBe(false);
      expect(slot.artifact.statSlots[1]).toBeNull();
      expect(slot.artifact.statSlots[2]).toBeNull();
      expect(slot.artifact.trickSlots[1]).toBeNull();
      expect(slot.artifactTraitId).toBeNull();
      expect(slot.artifact.spellSlotId).toBeNull();
      for (const gem of slot.gems) expect(gem.tier).toBeLessThanOrEqual(5);
      expect(slot.nether.enabled).toBe(false);
      expect(slot.nether.traitIds.every((x) => x == null)).toBe(true);
    }
    expect(earlyBest.party.some((s) => s.artifact.tier === 5)).toBe(true);
    expect(earlyBest.party.some((s) => s.gems.some((g) => g.tier === 5))).toBe(true);
    expect(earlyBest.relics).toEqual([]);
    expect(earlyBest.cardTargets).toEqual({});
    expect(earlyBest.guildTargets).toEqual({});
    expect(earlyBest.anointments).toEqual([]);
    expect(earlyBest.ascensionAllSpecs).toBe(false);
    expect(errorsOf(earlyBest)).toEqual([]);

    const mid = runOptimization(keepRequest(fullGearBuild(), { stageId: 'mid' }), data, index);
    expect(mid.infeasible).toBe(false);
    expect(mid.stageId).toBe('mid');
    expect(mid.gearCaps).toEqual(STAGE_ENVELOPES.mid);
    const midBest = mid.best.build;
    for (const slot of midBest.party) {
      expect(slot.artifact.tier).toBeLessThanOrEqual(15);
      expect(slot.artifact.extraUpgrade).toBe(false);
      expect(slot.artifact.statSlots[2]).toBeNull();
      expect(slot.artifact.trickSlots[1]).toBeNull();
      expect(slot.artifact.spellSlotId).toBeNull();
      for (const gem of slot.gems) {
        expect(gem.tier).toBeLessThanOrEqual(10);
        expect(gem.propertyIds[2]).toBeNull();
      }
      expect(slot.nether.enabled).toBe(false);
      expect(slot.nether.traitIds.every((x) => x == null)).toBe(true);
      expect(slot.nether.spellIds.every((x) => x == null)).toBe(true);
    }
    expect(midBest.party.some((s) => s.artifact.tier === 15)).toBe(true);
    expect(midBest.party.some((s) => s.gems.some((g) => g.tier === 10))).toBe(true);
    expect(midBest.relics).toEqual([]);
    expect(midBest.cardTargets).toEqual({});
    expect(midBest.guildTargets).toEqual({});
    expect(midBest.anointments).toEqual([]);
    expect(midBest.ascensionAllSpecs).toBe(false);
    expect(Object.entries(midBest.perkRanks).some(([pid, rank]) => (rank ?? 0) > 0 && !!index.perkById.get(pid)?.ascension)).toBe(false);
    expect(mid.notes.some((n) => /Mid .* RD 26.64/.test(n))).toBe(true);
    expect(errorsOf(midBest)).toEqual([]);

    const gate = runOptimization(keepRequest(fullGearBuild(), { stageId: 'gate' }), data, index);
    expect(gate.infeasible).toBe(false);
    expect(gate.stageId).toBe('gate');
    expect(gate.gearCaps).toEqual(STAGE_ENVELOPES.gate);
    const gateBest = gate.best.build;
    for (const slot of gateBest.party.filter((s) => s.creatureId)) {
      expect(slot.artifact.tier).toBeLessThanOrEqual(50);
      expect(slot.artifact.extraUpgrade).toBe(true);
      expect(slot.nether.enabled).toBe(true);
      for (const gem of slot.gems) expect(gem.tier).toBeLessThanOrEqual(15);
    }
    expect(gateBest.party.some((s) => s.artifact.tier === 50)).toBe(true);
    expect(gateBest.party.some((s) => s.artifactTraitId != null)).toBe(true);
    expect(gateBest.relics.length).toBeGreaterThan(0);
    expect(gateBest.relics.every((r) => r.rank <= 100)).toBe(true);
    expect(Object.keys(gateBest.cardTargets).length).toBeGreaterThan(0);
    expect(Object.values(gateBest.cardTargets).every((t) => (t ?? 0) <= 2)).toBe(true);
    expect(Object.values(gateBest.cardTargets).some((t) => t === 2)).toBe(true);
    expect(gateBest.guildTargets).toEqual({});
    expect(gateBest.anointments).toEqual([]);
    expect(gateBest.ascensionAllSpecs).toBe(false);
    expect(Object.entries(gateBest.perkRanks).some(([pid, rank]) => (rank ?? 0) > 0 && !!index.perkById.get(pid)?.ascension)).toBe(false);
    expect(gate.notes.some((n) => /Gate of the Gods .* RD 240.414/.test(n))).toBe(true);
    expect(errorsOf(gateBest)).toEqual([]);

    const endgameBuild = fullGearBuild();
    endgameBuild.ascensionAllSpecs = true;
    const endgame = runOptimization(keepRequest(endgameBuild, { stageId: 'endgame' }), data, index);
    expect(endgame.infeasible).toBe(false);
    expect(endgame.gearCaps).toEqual(STAGE_ENVELOPES.endgame);
    const endgameBest = endgame.best.build;
    expect(endgameBest.ascensionAllSpecs).toBe(true);
    expect(endgameBest.anointments.length).toBeGreaterThan(0);
    expect(Object.values(endgameBest.guildTargets).some((r) => (r ?? 0) > 0)).toBe(true);
    expect(Object.values(endgameBest.cardTargets).some((t) => t === 3)).toBe(true);
    expect(endgameBest.party.every((s) => s.artifact.tier <= 50)).toBe(true);
    expect(endgameBest.party.some((s) => s.artifact.tier === 50 && s.artifact.extraUpgrade)).toBe(true);
    expect(endgameBest.party.some((s) => s.nether.enabled)).toBe(true);
    expect(errorsOf(endgameBest)).toEqual([]);

    const custom = runOptimization(keepRequest(fullGearBuild(), {
      gearCaps: {
        maxArtifactTier: 10, allowExtraUpgrade: false, maxGemTier: 10, maxRelicRank: 10, maxCardTier: 1,
        allowNether: false, allowGuilds: false, allowAnointments: false, allowAscension: false,
      },
    }), data, index);
    expect(custom.infeasible).toBe(false);
    expect(custom.stageId).toBeNull();
    expect(custom.gearCaps).toMatchObject({
      maxArtifactTier: 10, allowExtraUpgrade: false, maxGemTier: 10, maxRelicRank: 10, maxCardTier: 1,
      allowNether: false, allowGuilds: false, allowAnointments: false, allowAscension: false,
    });
    expect(custom.notes.some((n) => /Gear caps active/.test(n))).toBe(true);
    const customBest = custom.best.build;
    for (const slot of customBest.party) {
      expect(slot.artifact.tier).toBeLessThanOrEqual(10);
      expect(slot.artifact.extraUpgrade).toBe(false);
      for (const gem of slot.gems) expect(gem.tier).toBeLessThanOrEqual(10);
      expect(slot.nether.enabled).toBe(false);
    }
    expect(customBest.relics.every((r) => r.rank <= 10)).toBe(true);
    expect(customBest.relics.length).toBeGreaterThan(0);
    expect(Object.values(customBest.cardTargets).every((t) => (t ?? 0) <= 1)).toBe(true);
    expect(customBest.guildTargets).toEqual({});
    expect(customBest.anointments).toEqual([]);
    expect(customBest.ascensionAllSpecs).toBe(false);
    expect(errorsOf(customBest)).toEqual([]);
  }, 60000);

  it('prunes existing over-cap gear and rejects required pieces conflicting with active caps', () => {
    const build = fullGearBuild();
    expect(errorsOf(build)).toEqual([]);
    const pruned = runOptimization(keepRequest(build, { stageId: 'early' }), data, index);
    expect(pruned.infeasible).toBe(false);
    const best = pruned.best.build;
    for (const slot of best.party) {
      expect(slot.artifact.tier).toBeLessThanOrEqual(5);
      expect(slot.artifact.extraUpgrade).toBe(false);
      expect(slot.artifact.statSlots[1]).toBeNull();
      expect(slot.artifact.statSlots[2]).toBeNull();
      expect(slot.artifact.trickSlots[1]).toBeNull();
      expect(slot.artifactTraitId).toBeNull();
      expect(slot.artifact.spellSlotId).toBeNull();
      expect(slot.nether.enabled).toBe(false);
      expect(slot.nether.rarity).toBe(0);
      expect(slot.nether.extraGemSlots).toBe(0);
      expect(slot.nether.traitIds.every((x) => x == null)).toBe(true);
      expect(slot.nether.spellIds.every((x) => x == null)).toBe(true);
      for (const gem of slot.gems) {
        expect(gem.tier).toBeLessThanOrEqual(5);
        expect(gem.propertyIds[1]).toBeNull();
        expect(gem.propertyIds[2]).toBeNull();
      }
      expect(slot.gems.length).toBeLessThanOrEqual(4);
    }
    expect(best.relics).toEqual([]);
    expect(best.cardTargets).toEqual({});
    expect(best.guildTargets).toEqual({});
    expect(best.anointments).toEqual([]);
    expect(best.ascensionAllSpecs).toBe(false);
    expect(best.perkRanks[clericAscPerk.id]).toBeUndefined();
    expect(best.perkRanks[clericPerk.id]).toBeGreaterThan(0);
    expect(best.id).toBe(build.id);
    expect(best.party.map((s) => s.id)).toEqual(build.party.map((s) => s.id));
    expect(errorsOf(best)).toEqual([]);

    const infeasible = runOptimization(baseRequest(efreetBuild(1), {
      stageId: 'early',
      moves: { ...NO_MOVES },
      constraints: {
        requiredRelics: [data.relics[0]!.name],
        requiredGuilds: [data.reference.guilds[0]!.name],
        requiredCards: [data.cards[0]!.family],
      },
    }), data, index);
    expect(infeasible.infeasible).toBe(true);
    const notes = infeasible.notes.join('\n');
    expect(notes).toMatch(/Required relics are excluded/);
    expect(notes).toMatch(/Required guild targets are excluded/);
    expect(notes).toMatch(/Required card sets are excluded/);
  }, 60000);

  it('caps candidate pools for early stages and persists stage/gear caps through OptimizeConfig', () => {
    const build = efreetBuild(1);
    const result = runOptimization(baseRequest(build, {
      stageId: 'early',
      candidateMode: 'all',
      moves: { ...NO_MOVES },
      sim: { ...DEFAULT_SIM_OPTIONS, gearMode: 'max' },
    }), data, index);
    expect(result.evaluatedCreatures).toBe(data.creatures.length);
    expect(result.poolSize).toBeGreaterThan(0);
    expect(result.poolSize).toBeLessThan(data.creatures.length);
    expect(result.notes.some((n) => /creatures available by RD 25/.test(n))).toBe(true);
    expect(result.notes.some((n) => /no Exotic creatures/.test(n))).toBe(true);
    expect(result.notSearchedFields.join(' ')).toMatch(/Creatures unlocking after RD 25/);
    expect(result.notSearchedFields.join(' ')).toMatch(/Exotic creatures/);

    const storage = createMemoryStorage();
    const cfg = defaultOptimizeConfig({ ...DEFAULT_SIM_OPTIONS }, efreetBuild(1), data);
    expect(cfg.stageId).toBeNull();
    expect(cfg.gearCaps).toBeNull();
    const withCaps = {
      ...cfg,
      stageId: 'mid' as const,
      gearCaps: { maxArtifactTier: 12, maxGemTier: 9, allowGuilds: false },
    };
    saveOptimizeConfig('build-caps', withCaps, storage);
    const loaded = loadOptimizeConfig('build-caps', storage);
    expect(loaded?.stageId).toBe('mid');
    expect(loaded?.gearCaps).toEqual({ maxArtifactTier: 12, maxGemTier: 9, allowGuilds: false });
  }, 30000);
});

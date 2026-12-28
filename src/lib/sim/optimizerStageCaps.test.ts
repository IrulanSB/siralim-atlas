// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData, Build } from '../types';
import { createEmptyBuild, makeEmptyGem, validateBuild } from '../build';
import { buildIndexes } from './dataCore';
import { defaultOptimizeConfig, resolveOptimizerGearCaps, runOptimization } from './optimizer';
import { STAGE_ENVELOPES } from '../stagePresets';
import { createMemoryStorage, loadOptimizeConfig, saveOptimizeConfig } from '../optimizeStore';
import type { OptimizerRequest } from './types';
import type { OptimizerRequestExtras } from './optimizerTypes';
import { DEFAULT_GOALS, DEFAULT_SIM_OPTIONS } from './types';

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

const allMovesOn = { roster: true, fusions: true, order: true, traits: true, gems: true, artifacts: true, relics: true, perks: true, cards: true };
const noRosterMoves = { ...allMovesOn, roster: false, fusions: false, order: false };
const noMoves = { roster: false, fusions: false, order: false, traits: false, gems: false, artifacts: false, relics: false, perks: false, cards: false };

const creature = (name: string) => {
  const c = data.creatures.find((x) => x.name === name);
  if (!c) throw new Error(`Missing creature ${name}`);
  return c;
};

function efreetBuild(): Build {
  const names = ['Wildfire Efreet', 'Volcanic Efreet', 'Frostfire Efreet', 'Ashbone Efreet', 'Dreadful Efreet', 'Obsidian Efreet'];
  const b = createEmptyBuild(data.meta.snapshot, 'Efreet caps fixture');
  b.party = b.party.map((slot, i) => ({ ...slot, creatureId: creature(names[i]).id }));
  b.specializationId = 'spec:cleric';
  return b;
}

const clericPerk = data.perks.find((p) => p.specId === 'spec:cleric' && !p.ascension && p.ranks >= 2)!;
const clericAscPerk = data.perks.find((p) => p.specId === 'spec:cleric' && p.ascension)!;
const anointPerk = data.perks.find((p) => p.anointmentEligible)!;
const relicIds = data.relics.slice(0, 6).map((r) => r.id);
const cardIds = data.cards.slice(0, 2).map((c) => c.id);
const guildId = data.reference.guilds[0].id;
const statMod = data.artifactMods.find((m) => m.category === 'stat')!.id;
const trickGem = data.artifactMods.find((m) => m.key === 'SPELLGEMSLOTS')!.id;
const trickOther = data.artifactMods.find((m) => m.category === 'trick' && m.key !== 'SPELLGEMSLOTS')!.id;
const traitId = data.traits[0].id;
const spellId = data.spells[0].id;
const gemPropIds = data.gemProps.slice(0, 3).map((g) => g.id);

function fullGearBuild(): Build {
  const b = efreetBuild();
  b.ascensionAllSpecs = true;
  b.perkRanks = { [clericPerk.id]: Math.min(2, clericPerk.ranks), [clericAscPerk.id]: 1 };
  b.perkOrder = [clericPerk.id, clericAscPerk.id];
  b.anointments = [anointPerk.id];
  b.cardTargets = Object.fromEntries(cardIds.map((id) => [id, 3]));
  b.guildTargets = { [guildId]: 50 };
  b.relics = relicIds.map((relicId, i) => ({ id: `relic_plan_${i}`, relicId, bearer: i, rank: 50 }));
  b.party = b.party.map((slot, i) => ({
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
  }));
  return b;
}

function baseRequest(build: Build, overrides: Partial<OptimizerRequest & OptimizerRequestExtras> = {}): OptimizerRequest & OptimizerRequestExtras {
  return {
    buildId: build.id,
    build,
    sim: { ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 5, scenario: 'dummy', gearMode: 'max' },
    goals: { ...DEFAULT_GOALS },
    acquisition: { hardMaxRd: null, softCost: false },
    moves: { ...noRosterMoves },
    specMode: 'lock',
    candidateMode: 'build',
    requiredCreatureNames: [],
    bannedCreatureNames: [],
    requiredTraitNames: [],
    bannedTraitNames: [],
    // Legacy field (the optimizer always runs the full search); kept tiny so nobody
    // mistakes it for a wait budget in these cap-contract tests.
    timeBudgetMs: 50,
    ...overrides,
  };
}

describe('resolveOptimizerGearCaps', () => {
  it('returns null for absent/empty caps so default behavior is unchanged', () => {
    expect(resolveOptimizerGearCaps(null, DEFAULT_SIM_OPTIONS, data)).toBeNull();
    expect(resolveOptimizerGearCaps({}, DEFAULT_SIM_OPTIONS, data)).toBeNull();
    expect(resolveOptimizerGearCaps({ gearCaps: {}, stageCaps: null, stageId: null }, DEFAULT_SIM_OPTIONS, data)).toBeNull();
    expect(resolveOptimizerGearCaps({ stageId: 'story' as never }, DEFAULT_SIM_OPTIONS, data)).toBeNull();
  });

  it('resolves stage presets, partial caps, alias merge order, clamps and artifact schedules', () => {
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
    // Schedule never raises an explicit/lower cap.
    expect(resolveOptimizerGearCaps({
      stageId: 'early', gearCaps: { artifactTierSchedule: schedule },
    }, { realmDepth: 50 }, data)!.maxArtifactTier).toBe(5);
  });
});

describe('optimizer stage caps enforcement', () => {
  it('leaves default behavior uncapped and reports no caps', () => {
    const build = fullGearBuild();
    const req = baseRequest(build, {
      gearPolicy: 'keep',
      sim: { ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 5, scenario: 'dummy', gearMode: 'max', baseline: { ...DEFAULT_SIM_OPTIONS.baseline, guildBonuses: true } },
      moves: { ...noMoves },
    });
    const result = runOptimization(req, data, index);
    expect(result.infeasible).toBe(false);
    expect(result.gearCaps).toBeNull();
    expect(result.stageId).toBeNull();
    expect(result.notes.some((n) => /active gear caps|Stage caps active/i.test(n))).toBe(false);
    expect(result.notSearchedFields.some((n) => /active gear caps/i.test(n))).toBe(false);
    const best = result.best.build;
    expect(best.party.some((s) => s.artifact.tier > 5)).toBe(true);
    expect(best.party.some((s) => s.gems.some((g) => g.tier > 5))).toBe(true);
    expect(best.relics.length).toBeGreaterThan(0);
    expect(Object.values(best.cardTargets).some((t) => (t ?? 0) >= 2)).toBe(true);
    expect(Object.values(best.guildTargets).some((r) => (r ?? 0) > 0)).toBe(true);
  });

  it('enforces the early stage envelope via real gearCaps (T5 artifacts/gems, nothing later)', () => {
    const build = fullGearBuild();
    const req = baseRequest(build, {
      stageId: 'early',
      gearPolicy: 'keep',
      sim: { ...DEFAULT_SIM_OPTIONS, gearMode: 'max', baseline: { ...DEFAULT_SIM_OPTIONS.baseline, guildBonuses: true } },
      moves: { ...noMoves },
    });
    const result = runOptimization(req, data, index);
    expect(result.infeasible).toBe(false);
    expect(result.stageId).toBe('early');
    expect(result.gearCaps).toEqual(STAGE_ENVELOPES.early);
    expect(result.notes.some((n) => /Early · RD 1–25 stage planning envelope/.test(n))).toBe(true);
    expect(result.notes.some((n) => /not a game restriction/i.test(n))).toBe(true);
    expect(result.notSearchedFields.join(' ')).toMatch(/active gear caps/);
    const best = result.best.build;
    for (const slot of best.party) {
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
    expect(best.party.some((s) => s.artifact.tier === 5)).toBe(true);
    expect(best.party.some((s) => s.gems.some((g) => g.tier === 5))).toBe(true);
    expect(best.relics).toEqual([]);
    expect(best.cardTargets).toEqual({});
    expect(best.guildTargets).toEqual({});
    expect(best.anointments).toEqual([]);
    expect(best.ascensionAllSpecs).toBe(false);
    expect(validateBuild(best, data, index).filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('enforces the mid stage envelope (T15 artifacts, T10 gems, no later systems)', () => {
    const build = fullGearBuild();
    const req = baseRequest(build, {
      stageId: 'mid',
      gearPolicy: 'keep',
      sim: { ...DEFAULT_SIM_OPTIONS, gearMode: 'max', baseline: { ...DEFAULT_SIM_OPTIONS.baseline, guildBonuses: true } },
      moves: { ...noMoves },
    });
    const result = runOptimization(req, data, index);
    expect(result.infeasible).toBe(false);
    expect(result.stageId).toBe('mid');
    expect(result.gearCaps).toEqual(STAGE_ENVELOPES.mid);
    const best = result.best.build;
    for (const slot of best.party) {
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
    expect(best.party.some((s) => s.artifact.tier === 15)).toBe(true);
    expect(best.party.some((s) => s.gems.some((g) => g.tier === 10))).toBe(true);
    expect(best.relics).toEqual([]);
    expect(best.cardTargets).toEqual({});
    expect(best.guildTargets).toEqual({});
    expect(best.anointments).toEqual([]);
    expect(best.ascensionAllSpecs).toBe(false);
    expect(Object.entries(best.perkRanks).some(([pid, rank]) => (rank ?? 0) > 0 && !!index.perkById.get(pid)?.ascension)).toBe(false);
    expect(result.notes.some((n) => /Mid · RD 26–64/.test(n))).toBe(true);
    expect(validateBuild(best, data, index).filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('enforces the gate envelope (T50+extra, Nether, cards ≤T2, no guilds/anointments/ascension)', () => {
    const build = fullGearBuild();
    const req = baseRequest(build, {
      stageId: 'gate',
      gearPolicy: 'keep',
      sim: { ...DEFAULT_SIM_OPTIONS, gearMode: 'max', baseline: { ...DEFAULT_SIM_OPTIONS.baseline, guildBonuses: true } },
      moves: { ...noMoves },
    });
    const result = runOptimization(req, data, index);
    expect(result.infeasible).toBe(false);
    expect(result.stageId).toBe('gate');
    expect(result.gearCaps).toEqual(STAGE_ENVELOPES.gate);
    const best = result.best.build;
    for (const slot of best.party) {
      expect(slot.artifact.tier).toBeLessThanOrEqual(50);
      expect(slot.artifact.extraUpgrade).toBe(true);
      expect(slot.nether.enabled).toBe(true);
      for (const gem of slot.gems) expect(gem.tier).toBeLessThanOrEqual(15);
    }
    expect(best.party.some((s) => s.artifact.tier === 50)).toBe(true);
    expect(best.party.some((s) => s.artifactTraitId != null)).toBe(true);
    expect(best.relics.length).toBeGreaterThan(0);
    expect(best.relics.every((r) => r.rank <= 100)).toBe(true);
    expect(Object.keys(best.cardTargets).length).toBeGreaterThan(0);
    expect(Object.values(best.cardTargets).every((t) => (t ?? 0) <= 2)).toBe(true);
    expect(Object.values(best.cardTargets).some((t) => t === 2)).toBe(true);
    expect(best.guildTargets).toEqual({});
    expect(best.anointments).toEqual([]);
    expect(best.ascensionAllSpecs).toBe(false);
    expect(Object.entries(best.perkRanks).some(([pid, rank]) => (rank ?? 0) > 0 && !!index.perkById.get(pid)?.ascension)).toBe(false);
    expect(result.notes.some((n) => /Gate of the Gods · RD 240–414/.test(n))).toBe(true);
    expect(validateBuild(best, data, index).filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('allows the endgame envelope (cards ≤T3, guilds, anointments, ascension) and preserves ascension flag', () => {
    const build = fullGearBuild();
    build.ascensionAllSpecs = true;
    const req = baseRequest(build, {
      stageId: 'endgame',
      gearPolicy: 'keep',
      sim: { ...DEFAULT_SIM_OPTIONS, gearMode: 'max', baseline: { ...DEFAULT_SIM_OPTIONS.baseline, guildBonuses: true } },
      moves: { ...noMoves },
    });
    const result = runOptimization(req, data, index);
    expect(result.infeasible).toBe(false);
    expect(result.gearCaps).toEqual(STAGE_ENVELOPES.endgame);
    const best = result.best.build;
    expect(best.ascensionAllSpecs).toBe(true);
    expect(best.anointments.length).toBeGreaterThan(0);
    expect(Object.values(best.guildTargets).some((r) => (r ?? 0) > 0)).toBe(true);
    expect(Object.values(best.cardTargets).some((t) => t === 3)).toBe(true);
    expect(best.party.every((s) => s.artifact.tier <= 50)).toBe(true);
    expect(best.party.some((s) => s.artifact.tier === 50 && s.artifact.extraUpgrade)).toBe(true);
    expect(best.party.some((s) => s.nether.enabled)).toBe(true);
    expect(validateBuild(best, data, index).filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('prunes existing over-cap gear, nether, relics, cards, guilds, anointments and ascension under an early preset', () => {
    const build = fullGearBuild();
    expect(validateBuild(build, data, index).filter((i) => i.severity === 'error')).toEqual([]);
    const req = baseRequest(build, {
      stageId: 'early',
      gearPolicy: 'keep',
      moves: { ...noMoves },
      sim: { ...DEFAULT_SIM_OPTIONS, gearMode: 'max', baseline: { ...DEFAULT_SIM_OPTIONS.baseline, guildBonuses: true } },
    });
    const result = runOptimization(req, data, index);
    expect(result.infeasible).toBe(false);
    const best = result.best.build;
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
      // Gem array was trimmed from 5 (trick + Nether) to 4 (retained T5 SPELLGEMSLOTS trick slot only).
      expect(slot.gems.length).toBeLessThanOrEqual(4);
    }
    expect(best.relics).toEqual([]);
    expect(best.cardTargets).toEqual({});
    expect(best.guildTargets).toEqual({});
    expect(best.anointments).toEqual([]);
    expect(best.ascensionAllSpecs).toBe(false);
    expect(best.perkRanks[clericAscPerk.id]).toBeUndefined();
    expect(best.perkRanks[clericPerk.id]).toBeGreaterThan(0);
    // Existing identity/ids/notes preserved by the keep policy.
    expect(best.id).toBe(build.id);
    expect(best.party.map((s) => s.id)).toEqual(build.party.map((s) => s.id));
    expect(validateBuild(best, data, index).filter((i) => i.severity === 'error')).toEqual([]);
  }, 60000);

  it('enforces custom gearCaps (rank/card clamps and no later systems)', () => {
    const build = fullGearBuild();
    const req = baseRequest(build, {
      gearPolicy: 'keep',
      moves: { ...noMoves },
      gearCaps: {
        maxArtifactTier: 10,
        allowExtraUpgrade: false,
        maxGemTier: 10,
        maxRelicRank: 10,
        maxCardTier: 1,
        allowNether: false,
        allowGuilds: false,
        allowAnointments: false,
        allowAscension: false,
      },
      sim: { ...DEFAULT_SIM_OPTIONS, gearMode: 'max', baseline: { ...DEFAULT_SIM_OPTIONS.baseline, guildBonuses: true } },
    });
    const result = runOptimization(req, data, index);
    expect(result.infeasible).toBe(false);
    expect(result.stageId).toBeNull();
    expect(result.gearCaps).toMatchObject({
      maxArtifactTier: 10, allowExtraUpgrade: false, maxGemTier: 10, maxRelicRank: 10, maxCardTier: 1,
      allowNether: false, allowGuilds: false, allowAnointments: false, allowAscension: false,
    });
    expect(result.notes.some((n) => /Gear caps active/.test(n))).toBe(true);
    const best = result.best.build;
    for (const slot of best.party) {
      expect(slot.artifact.tier).toBeLessThanOrEqual(10);
      expect(slot.artifact.extraUpgrade).toBe(false);
      for (const gem of slot.gems) expect(gem.tier).toBeLessThanOrEqual(10);
      expect(slot.nether.enabled).toBe(false);
    }
    expect(best.relics.every((r) => r.rank <= 10)).toBe(true);
    expect(best.relics.length).toBeGreaterThan(0);
    expect(Object.values(best.cardTargets).every((t) => (t ?? 0) <= 1)).toBe(true);
    expect(best.guildTargets).toEqual({});
    expect(best.anointments).toEqual([]);
    expect(best.ascensionAllSpecs).toBe(false);
    expect(validateBuild(best, data, index).filter((i) => i.severity === 'error')).toEqual([]);
  }, 60000);

  it('applies maxCreatureRd/allowExotics candidate pool caps for early stage presets', () => {
    const build = efreetBuild();
    const req = baseRequest(build, {
      stageId: 'early',
      candidateMode: 'all',
      moves: { ...noMoves },
      sim: { ...DEFAULT_SIM_OPTIONS, gearMode: 'max' },
    });
    const result = runOptimization(req, data, index);
    expect(result.evaluatedCreatures).toBe(data.creatures.length);
    expect(result.poolSize).toBeGreaterThan(0);
    expect(result.poolSize).toBeLessThan(data.creatures.length);
    expect(result.notes.some((n) => /creatures available by RD 25/.test(n))).toBe(true);
    expect(result.notes.some((n) => /no Exotic creatures/.test(n))).toBe(true);
    expect(result.notSearchedFields.join(' ')).toMatch(/Creatures unlocking after RD 25/);
    expect(result.notSearchedFields.join(' ')).toMatch(/Exotic creatures/);
  }, 30000);

  it('rejects required pieces that conflict with active caps as infeasible', () => {
    const build = efreetBuild();
    const req = baseRequest(build, {
      stageId: 'early',
      moves: { ...noMoves },
      constraints: {
        requiredRelics: [data.relics[0].name],
        requiredGuilds: [data.reference.guilds[0].name],
        requiredCards: [data.cards[0].family],
      },
    });
    const result = runOptimization(req, data, index);
    expect(result.infeasible).toBe(true);
    const notes = result.notes.join('\n');
    expect(notes).toMatch(/Required relics are excluded/);
    expect(notes).toMatch(/Required guild targets are excluded/);
    expect(notes).toMatch(/Required card sets are excluded/);
  }, 30000);

  it('persists stageId/gearCaps in OptimizeConfig through optimizeStore', () => {
    const storage = createMemoryStorage();
    const cfg = defaultOptimizeConfig({ ...DEFAULT_SIM_OPTIONS }, efreetBuild(), data);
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
  });
});

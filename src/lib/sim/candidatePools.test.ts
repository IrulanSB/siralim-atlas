// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData, Build, Creature, Trait } from '../types';
import { createEmptyBuild } from '../build';
import { buildIndexes } from './dataCore';
import {
  ARCHETYPE_BY_ID,
  ARCHETYPE_DEFS,
  ARCHETYPE_IDS,
  BUILTIN_POOLS,
  FAMILY_NAMES,
  ORIGIN_IDS,
  THEME_IDS,
  archetypeReadiness,
  archetypeTraitMatches,
  creatureMatchesArchetype,
  creatureMatchesPool,
  creatureUnlockRd,
  customPoolFromNames,
  poolTraitAllowed,
  resolveCandidatePool,
  themeForMode,
  themeTraitMatches,
  traitOwnerIds,
  type ArchetypeId,
  type CandidateMode,
  type ThemeId,
} from './candidatePools';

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

const creature = (name: string): Creature => {
  const c = data.creatures.find((x) => x.name === name);
  if (!c) throw new Error(`Missing creature ${name}`);
  return c;
};

function emptyBuild(): Build {
  return createEmptyBuild(data.meta.snapshot, 'Candidate pool test');
}

function efreetBuild(): Build {
  const names = ['Wildfire Efreet', 'Volcanic Efreet', 'Frostfire Efreet', 'Ashbone Efreet', 'Dreadful Efreet', 'Obsidian Efreet'];
  const b = createEmptyBuild(data.meta.snapshot, 'Efreet golden');
  b.party = b.party.map((slot, i) => ({ ...slot, creatureId: creature(names[i]).id }));
  return b;
}

function buildWith(slot0: { creatureId: string | null; fusionId?: string | null }): Build {
  const b = createEmptyBuild(data.meta.snapshot, 'Pool test build');
  b.party = b.party.map((slot, i) => (i === 0
    ? { ...slot, creatureId: slot0.creatureId, fusionId: slot0.fusionId ?? null }
    : slot));
  return b;
}

const statted = data.creatures.filter((c) => !!c.baseStats);

describe('candidatePools', () => {
  it('exposes built-in pools in display group order with unique ids and complete family coverage', () => {
    const groups = BUILTIN_POOLS.map((p) => p.group);
    const order = ['general', 'archetypes', 'themes', 'classes', 'families', 'origins', 'custom'];
    const rank = (g: string) => order.indexOf(g);
    for (let i = 1; i < groups.length; i++) expect(rank(groups[i])).toBeGreaterThanOrEqual(rank(groups[i - 1]));
    expect(groups).not.toContain('custom');
    expect(BUILTIN_POOLS.some((p) => p.id === 'custom')).toBe(false);
    expect(new Set(BUILTIN_POOLS.map((p) => p.id)).size).toBe(BUILTIN_POOLS.length);
    expect(BUILTIN_POOLS.every((p) => p.label.trim().length > 0 && p.description.trim().length > 0)).toBe(true);

    const stattedFamilies = [...new Set(statted.map((c) => c.family))].sort((a, b) => a.localeCompare(b));
    expect(FAMILY_NAMES).toEqual(stattedFamilies);
    expect(BUILTIN_POOLS.filter((p) => p.group === 'families').map((p) => p.id))
      .toEqual(stattedFamilies.map((f) => `family:${f}`));
    const familyPools = BUILTIN_POOLS.filter((p) => p.group === 'families');
    expect(familyPools.some((p) => p.id === 'family:Avatar')).toBe(true);
    expect(familyPools).toHaveLength(164);
    expect(familyPools.find((p) => p.id === 'family:Dragon')?.label).toBe('Dragon family');
    expect(familyPools.some((p) => p.id === 'family:Exotic')).toBe(true);
    expect(familyPools.some((p) => p.id === 'family:Godspawn')).toBe(true);

    for (const theme of THEME_IDS) expect(BUILTIN_POOLS.some((p) => p.id === `theme:${theme}`)).toBe(true);
    for (const archetype of ARCHETYPE_IDS) {
      expect(BUILTIN_POOLS.some((p) => p.id === `theme:${archetype}`)).toBe(true);
      expect(ARCHETYPE_BY_ID[archetype].label.trim().length).toBeGreaterThan(0);
    }
    expect(ARCHETYPE_IDS).toHaveLength(14);
    expect(ARCHETYPE_DEFS.map((d) => d.id)).toEqual([...ARCHETYPE_IDS]);
    expect(BUILTIN_POOLS.filter((p) => p.group === 'archetypes')).toHaveLength(14);
    expect(BUILTIN_POOLS.filter((p) => p.group === 'themes')).toHaveLength(5);
    for (const klass of ['Chaos', 'Death', 'Life', 'Nature', 'Sorcery']) {
      expect(BUILTIN_POOLS.some((p) => p.id === `class:${klass}`)).toBe(true);
    }
    for (const origin of ORIGIN_IDS) expect(BUILTIN_POOLS.some((p) => p.id === `origin:${origin}`)).toBe(true);
    expect(BUILTIN_POOLS.some((p) => p.id === 'efreet-burning')).toBe(false);
  });

  it('resolves every built-in pool to at least one candidate', () => {
    const build = efreetBuild();
    for (const pool of BUILTIN_POOLS) {
      const res = resolveCandidatePool({ data, index, build, mode: pool.id, hardMaxRd: null });
      expect(res.creatures.length, `${pool.id} creatures`).toBeGreaterThan(0);
      expect(res.eligibleCount, `${pool.id} eligible`).toBeGreaterThan(0);
      expect(res.totalCount).toBe(1362);
      expect(res.skippedNoStats).toBe(data.creatures.length - 1362);
      expect(res.poolLabel).toBe(pool.label);
      expect(res.theme).toBe(themeForMode(pool.id));
    }
  });

  it('resolves the all pool to all 1,362 statted creatures with no statless entries', () => {
    const res = resolveCandidatePool({ data, index, build: emptyBuild(), mode: 'all', hardMaxRd: null });
    expect(res.totalCount).toBe(1362);
    expect(res.eligibleCount).toBe(1362);
    expect(res.creatures.length).toBe(1362);
    expect(res.creatures.every((c) => !!c.baseStats && c.hasStats)).toBe(true);
    expect(res.skippedNoStats).toBe(0);
    expect(res.skippedNoStats).toBe(data.creatures.filter((c) => !c.baseStats).length);
    expect(res.theme).toBeNull();
    expect(res.poolLabel).toBe('All creatures');
  });

  it('matches theme traits and returns expected theme counts', () => {
    expect(themeTraitMatches(undefined, 'burning')).toBe(false);
    expect(themeTraitMatches({ name: 'Burning Aura', text: 'No keyword in text' }, 'burning')).toBe(true);
    expect(themeTraitMatches({ name: 'X', text: 'Afflicts the target with Burning.' }, 'burning')).toBe(true);
    expect(themeTraitMatches({ name: 'X', text: 'Afflicts the target with Poisoned.' }, 'poison')).toBe(true);
    expect(themeTraitMatches({ name: 'X', text: 'Afflicts the target with Bleeding.' }, 'bleed')).toBe(true);
    expect(themeTraitMatches({ name: 'X', text: 'Afflicts the target with Frozen.' }, 'frozen')).toBe(true);
    expect(themeTraitMatches({ name: 'X', text: 'Casts Deep Freeze.' }, 'frozen')).toBe(true);
    expect(themeTraitMatches({ name: 'X', text: 'Has an independent chance to dodge attacks.' }, 'dodge')).toBe(true);
    expect(themeTraitMatches({ name: 'X', text: 'Your creatures gain Barrier.' }, 'barrier')).toBe(true);
    expect(themeTraitMatches({ name: 'X', text: 'Gains a random minion.' }, 'minions')).toBe(true);
    expect(themeTraitMatches({ name: 'X', text: 'Casts spells that summon minions.' }, 'minions')).toBe(true);
    expect(themeTraitMatches({ name: 'X', text: 'After an enemy is afflicted with a debuff.' }, 'debuffs')).toBe(true);
    expect(themeTraitMatches({ name: 'X', text: 'Enemies take 10% more damage for each debuff they have.' }, 'debuffs')).toBe(false);
    expect(themeTraitMatches({ name: 'X', text: "Frozen debuff expires, this creature afflicts it with Snared." }, 'debuffs')).toBe(true);
    expect(themeTraitMatches({ name: 'X', text: 'Afflicts enemies with Burning.' }, 'poison')).toBe(false);

    const expectedCounts: Record<string, number> = {
      burning: 27,
      poison: 28,
      bleed: 20,
      frozen: 15,
      debuffs: 46,
      dodge: 55,
      barrier: 26,
      minions: 37,
    };
    const legacyPatternIds = new Set<string>(['burning', 'poison', 'bleed', 'frozen', 'debuffs']);
    for (const theme of THEME_IDS) {
      const mode = `theme:${theme}` as CandidateMode;
      const res = resolveCandidatePool({ data, index, build: emptyBuild(), mode, hardMaxRd: null });
      expect(res.theme).toBe(theme);
      expect(res.eligibleCount).toBe(expectedCounts[theme]);
      expect(res.creatures.length).toBe(expectedCounts[theme]);
      expect(new Set(res.creatures.map((c) => c.id)).size).toBe(res.creatures.length);
      expect(res.creatures.every((c) => creatureMatchesPool(c, mode, emptyBuild(), index))).toBe(true);

      if (legacyPatternIds.has(theme)) {
        const traitOnlyCount = statted.filter((c) => themeTraitMatches(index.traitById.get(c.traitId), theme)).length;
        expect(traitOnlyCount).toBe(expectedCounts[theme]);
      } else {
        // dodge/barrier/minions are tag-driven archetypes now.
        expect(res.creatures.every((c) => creatureMatchesArchetype(c, theme as ArchetypeId, index))).toBe(true);
        expect(statTraitCount(theme)).toBe(expectedCounts[theme]);
      }

      if (legacyPatternIds.has(theme)) {
        const computedCount = statted.filter((c) => {
          if (themeTraitMatches(index.traitById.get(c.traitId), theme)) return true;
          if (theme === 'burning' && (/efreet/i.test(c.family) || /efreet/i.test(c.name))) return true;
          return false;
        }).length;
        expect(res.creatures.length).toBe(computedCount);
      }
    }

    function statTraitCount(theme: ThemeId): number {
      return statted.filter((c) => creatureMatchesArchetype(c, theme as ArchetypeId, index)).length;
    }
  });

  it('exposes tag-driven readiness for all 14 archetype pools with exact/approx/unmodeled counts', () => {
    expect(ARCHETYPE_IDS).toHaveLength(14);
    const readiness = archetypeReadiness(data, index);
    expect(readiness.map((r) => r.id)).toEqual([...ARCHETYPE_IDS]);
    for (const ready of readiness) {
      expect(ready.candidates, ready.id).toBeGreaterThan(0);
      expect(ready.exactCandidates + ready.approxCandidates + ready.unmodeledCandidates, ready.id).toBe(ready.candidates);
      expect(ready.clauseExact + ready.clauseApprox + ready.clauseUnmodeled, ready.id).toBeGreaterThan(0);
      expect(ready.exactCandidates + ready.approxCandidates, ready.id).toBeGreaterThan(0);
      expect(ready.readinessPct, ready.id).toBeGreaterThan(0);
      const mode = `theme:${ready.id}` as CandidateMode;
      expect(themeForMode(mode)).toBe(ready.id);
      const res = resolveCandidatePool({ data, index, build: emptyBuild(), mode, hardMaxRd: null });
      expect(res.eligibleCount, ready.id).toBe(ready.candidates);
      expect(res.creatures.every((c) => creatureMatchesArchetype(c, ready.id, index)), ready.id).toBe(true);
      expect(res.poolLabel, ready.id).toBe(ready.label);
    }
    // Spot-check power archetypes: tag-driven triggers and actions.
    expect(archetypeReadiness(data, index).find((r) => r.id === 'on-dodge')?.candidates).toBeGreaterThan(0);
    expect(archetypeReadiness(data, index).find((r) => r.id === 'resurrect')?.candidates).toBeGreaterThan(0);
    expect(archetypeReadiness(data, index).find((r) => r.id === 'stat-steal')?.candidates).toBeGreaterThan(0);
  });

  it('normalizes theme modes and the legacy efreet-burning alias', () => {
    expect(themeForMode('theme:burning')).toBe('burning');
    expect(themeForMode('theme:minions')).toBe('minions');
    expect(themeForMode('theme:control')).toBe('control');
    expect(themeForMode('theme:on-dodge')).toBe('on-dodge');
    expect(themeForMode('theme:extra-actions')).toBe('extra-actions');
    expect(themeForMode('efreet-burning')).toBe('burning');
    for (const mode of [
      'all', 'build', 'party-family', 'party-class', 'class:Chaos', 'family:Dragon', 'origin:guild', 'custom',
    ] as CandidateMode[]) {
      expect(themeForMode(mode)).toBeNull();
    }
    expect(themeForMode('theme:not-a-theme' as CandidateMode)).toBeNull();

    const modern = resolveCandidatePool({ data, index, build: emptyBuild(), mode: 'theme:burning', hardMaxRd: null });
    const legacy = resolveCandidatePool({ data, index, build: emptyBuild(), mode: 'efreet-burning', hardMaxRd: null });
    expect(legacy.theme).toBe('burning');
    expect(legacy.creatures.map((c) => c.id)).toEqual(modern.creatures.map((c) => c.id));
    expect(legacy.eligibleCount).toBe(modern.eligibleCount);
    expect(legacy.poolLabel).toBe(modern.poolLabel);
    expect(legacy.creatures.length).toBe(27);
    expect(creatureMatchesPool(creature('Wildfire Efreet'), 'efreet-burning', emptyBuild(), index)).toBe(true);
  });

  it('matches class, family and origin pools by their data rules', () => {
    const dragon = resolveCandidatePool({ data, index, build: emptyBuild(), mode: 'family:Dragon', hardMaxRd: null });
    const dragonExpected = statted.filter((c) => c.family === 'Dragon');
    expect(dragon.creatures.length).toBe(dragonExpected.length);
    expect(dragon.creatures.every((c) => c.family === 'Dragon')).toBe(true);
    expect(dragon.creatures.some((c) => c.name === 'Dragon Scout')).toBe(true);
    expect(creatureMatchesPool(creature('Dragon Scout'), 'family:Dragon', emptyBuild(), index)).toBe(true);
    expect(creatureMatchesPool(creature('Elf Monk'), 'family:Dragon', emptyBuild(), index)).toBe(false);

    const nature = resolveCandidatePool({ data, index, build: emptyBuild(), mode: 'class:Nature', hardMaxRd: null });
    expect(nature.creatures.length).toBe(statted.filter((c) => c.klass === 'Nature').length);
    expect(nature.creatures.every((c) => c.klass === 'Nature')).toBe(true);
    expect(creatureMatchesPool(creature('Elf Monk'), 'class:Nature', emptyBuild(), index)).toBe(true);

    const originChecks: [CandidateMode, (c: Creature) => boolean][] = [
      ['origin:godspawn', (c) => c.family === 'Godspawn'],
      ['origin:exotic', (c) => c.family === 'Exotic'],
      ['origin:guild', (c) => (c.acquisition || []).some((cl) => cl.kind === 'guild')],
      ['origin:special', (c) => (c.acquisition || []).some((cl) => cl.kind === 'special')],
    ];
    for (const [mode, predicate] of originChecks) {
      const res = resolveCandidatePool({ data, index, build: emptyBuild(), mode, hardMaxRd: null });
      const expected = statted.filter(predicate);
      expect(res.creatures.length, mode).toBe(expected.length);
      expect(res.eligibleCount, mode).toBe(expected.length);
      expect(res.creatures.length, mode).toBeGreaterThan(0);
      expect(res.creatures.every(predicate), mode).toBe(true);
    }
    expect(resolveCandidatePool({ data, index, build: emptyBuild(), mode: 'origin:guild', hardMaxRd: null }).creatures.length).toBe(69);
    expect(resolveCandidatePool({ data, index, build: emptyBuild(), mode: 'origin:special', hardMaxRd: null }).creatures.length).toBe(29);
  });

  it('handles build, party-family and party-class pools using primaries and fusions', () => {
    const dragon = creature('Dragon Scout');
    const elf = creature('Elf Monk');
    const build = buildWith({ creatureId: dragon.id, fusionId: elf.id });

    const buildPool = resolveCandidatePool({ data, index, build, mode: 'build', hardMaxRd: null });
    expect(buildPool.creatures.map((c) => c.id).sort()).toEqual([dragon.id, elf.id].sort());
    expect(buildPool.eligibleCount).toBe(2);

    const familyPool = resolveCandidatePool({ data, index, build, mode: 'party-family', hardMaxRd: null });
    const expectedFamilies = statted.filter((c) => c.family === dragon.family || c.family === elf.family);
    expect(familyPool.creatures.length).toBe(expectedFamilies.length);
    expect(familyPool.creatures.every((c) => c.family === 'Dragon' || c.family === 'Elf')).toBe(true);
    expect(creatureMatchesPool(creature('Dragon Queen'), 'party-family', build, index)).toBe(true);
    expect(creatureMatchesPool(creature('Angel Bat'), 'party-family', build, index)).toBe(false);

    const classPool = resolveCandidatePool({ data, index, build, mode: 'party-class', hardMaxRd: null });
    const expectedClasses = statted.filter((c) => c.klass === dragon.klass || c.klass === elf.klass);
    expect(classPool.creatures.length).toBe(expectedClasses.length);
    expect(classPool.creatures.every((c) => c.klass === 'Sorcery' || c.klass === 'Nature')).toBe(true);
    expect(creatureMatchesPool(creature('Elf Barbarian'), 'party-class', build, index)).toBe(true);
    expect(creatureMatchesPool(creature('Angel Bat'), 'party-class', build, index)).toBe(false);

    const efreet = efreetBuild();
    const efreetFamily = resolveCandidatePool({ data, index, build: efreet, mode: 'party-family', hardMaxRd: null });
    expect(efreetFamily.creatures.length).toBe(statted.filter((c) => c.family === 'Efreet').length);
    expect(efreetFamily.creatures.every((c) => c.family === 'Efreet')).toBe(true);
  });

  it('computes creature unlock realm depth like the optimizer', () => {
    const base = data.creatures[0];
    const synth = (kinds: string[], realmDepth: number | null = null): Creature => ({
      ...base,
      acquisition: kinds.map((kind) => ({ ...(base.acquisition[0] ?? { label: '', evidence: '', confidence: 'unknown' }), kind })),
      realmDepth,
    });

    expect(creatureUnlockRd(synth(['starter']))).toBe(0);
    expect(creatureUnlockRd(synth(['starter', 'guild']))).toBe(0);
    expect(creatureUnlockRd(synth(['realm'], 12))).toBe(12);
    expect(creatureUnlockRd(synth(['realm'], null))).toBe(1);
    expect(creatureUnlockRd(synth(['exotic']))).toBe(30);
    expect(creatureUnlockRd(synth(['stardust']))).toBe(30);
    expect(creatureUnlockRd(synth(['gotg']))).toBe(240);
    expect(creatureUnlockRd(synth(['guild']))).toBe(415);
    expect(creatureUnlockRd(synth(['special']))).toBe(415);
    expect(creatureUnlockRd(synth(['unknown']))).toBe(999);
    expect(creatureUnlockRd(synth([]))).toBe(999);
    expect(creatureUnlockRd(synth(['guild', 'exotic']))).toBe(30);
    expect(creatureUnlockRd(synth(['guild'], 20))).toBe(20);
    expect(creatureUnlockRd(synth(['gotg'], 591))).toBe(240);
    expect(creatureUnlockRd(creature('Animatus'))).toBe(0);
    expect(creatureUnlockRd(creature('Wildfire Efreet'))).toBe(22);
    expect(creatureUnlockRd(creature('Ashbone Efreet'))).toBe(75);
  });

  it('applies hard max realm depth and rejects illegal required creatures', () => {
    const wildfire = creature('Wildfire Efreet');
    const ashbone = creature('Ashbone Efreet');

    const zero = resolveCandidatePool({ data, index, build: emptyBuild(), mode: 'all', hardMaxRd: 0 });
    const expectedZero = statted.filter((c) => creatureUnlockRd(c) <= 0);
    expect(zero.creatures.length).toBe(expectedZero.length);
    expect(zero.creatures.every((c) => creatureUnlockRd(c) <= 0)).toBe(true);
    expect(zero.creatures.map((c) => c.name).sort()).toEqual(expectedZero.map((c) => c.name).sort());

    const thirty = resolveCandidatePool({ data, index, build: emptyBuild(), mode: 'all', hardMaxRd: 30 });
    const expectedThirty = statted.filter((c) => creatureUnlockRd(c) <= 30);
    expect(thirty.creatures.length).toBe(expectedThirty.length);
    expect(thirty.creatures.every((c) => creatureUnlockRd(c) <= 30)).toBe(true);
    expect(thirty.creatures.some((c) => c.id === wildfire.id)).toBe(true);
    expect(thirty.creatures.some((c) => c.id === ashbone.id)).toBe(false);

    const illegalRequired = resolveCandidatePool({
      data, index, build: emptyBuild(), mode: 'custom', customIds: [], hardMaxRd: 0,
      requiredCreatureIds: [wildfire.id],
    });
    expect(illegalRequired.eligibleCount).toBe(0);
    expect(illegalRequired.creatures.length).toBe(0);

    const legalRequired = resolveCandidatePool({
      data, index, build: emptyBuild(), mode: 'custom', customIds: [], hardMaxRd: 30,
      requiredCreatureIds: [wildfire.id],
    });
    expect(legalRequired.eligibleCount).toBe(0);
    expect(legalRequired.creatures.map((c) => c.id)).toEqual([wildfire.id]);
  });

  it('excludes banned creatures and force-adds legal required creatures outside the pool', () => {
    const wildfire = creature('Wildfire Efreet');
    const volcanic = creature('Volcanic Efreet');
    const dragon = creature('Dragon Scout');
    const statless: Creature = {
      ...creature('Dragon Scout'),
      id: 'creature:synthetic-statless',
      name: 'Synthetic Statless',
      baseStats: null,
      hasStats: false,
    };
    const dataWithStatless: AppData = { ...data, creatures: [...data.creatures, statless] };
    const indexWithStatless = buildIndexes(dataWithStatless);

    const banned = new Set([wildfire.id]);
    const allBanned = resolveCandidatePool({
      data: dataWithStatless, index: indexWithStatless, build: emptyBuild(), mode: 'all', hardMaxRd: null, bannedCreatureIds: banned,
    });
    expect(allBanned.totalCount).toBe(1362);
    expect(allBanned.eligibleCount).toBe(1361);
    expect(allBanned.creatures.length).toBe(1361);
    expect(allBanned.skippedNoStats).toBe(1);
    expect(allBanned.creatures.some((c) => c.id === wildfire.id)).toBe(false);

    const dragonBase = resolveCandidatePool({ data, index, build: emptyBuild(), mode: 'family:Dragon', hardMaxRd: null });
    expect(dragonBase.creatures.some((c) => c.id === wildfire.id)).toBe(false);
    const dragonWithRequired = resolveCandidatePool({
      data: dataWithStatless,
      index: indexWithStatless,
      build: emptyBuild(),
      mode: 'family:Dragon',
      hardMaxRd: null,
      requiredCreatureIds: [wildfire.id, dragon.id, wildfire.id, 'creature:does-not-exist', statless.id],
    });
    expect(dragonWithRequired.totalCount).toBe(1362);
    expect(dragonWithRequired.eligibleCount).toBe(dragonBase.eligibleCount);
    expect(dragonWithRequired.creatures.length).toBe(dragonBase.creatures.length + 1);
    expect(dragonWithRequired.creatures.filter((c) => c.id === wildfire.id).length).toBe(1);
    expect(dragonWithRequired.creatures.filter((c) => c.id === dragon.id).length).toBe(1);
    expect(dragonWithRequired.creatures.some((c) => c.id === statless.id)).toBe(false);
    expect(dragonWithRequired.creatures.find((c) => c.id === wildfire.id)?.baseStats).toBeTruthy();

    const bannedAndRequired = resolveCandidatePool({
      data,
      index,
      build: emptyBuild(),
      mode: 'family:Dragon',
      hardMaxRd: null,
      bannedCreatureIds: new Set([wildfire.id, volcanic.id]),
      requiredCreatureIds: [wildfire.id, volcanic.id],
    });
    expect(bannedAndRequired.creatures.some((c) => c.id === wildfire.id)).toBe(false);
    expect(bannedAndRequired.creatures.some((c) => c.id === volcanic.id)).toBe(false);
    expect(bannedAndRequired.creatures.length).toBe(dragonBase.creatures.length);
  });

  it('resolves custom pools from names and ids', () => {
    const wildfire = creature('Wildfire Efreet');
    const volcanic = creature('Volcanic Efreet');
    const statless: Creature = {
      ...creature('Dragon Scout'),
      id: 'creature:synthetic-statless',
      name: 'Synthetic Statless',
      baseStats: null,
      hasStats: false,
    };
    const dataWithStatless: AppData = { ...data, creatures: [...data.creatures, statless] };
    const indexWithStatless = buildIndexes(dataWithStatless);
    const ids = customPoolFromNames(
      ['  wildfire   efreet ', 'WILDFIRE EFREET', 'Volcanic Efreet', 'Not A Real Creature', statless.name],
      dataWithStatless,
      indexWithStatless,
    );
    expect(ids).toEqual([wildfire.id, volcanic.id]);

    const res = resolveCandidatePool({
      data, index, build: emptyBuild(), mode: 'custom', customIds: ids, hardMaxRd: null,
    });
    expect(res.theme).toBeNull();
    expect(res.poolLabel).toBe('Custom pool');
    expect(res.eligibleCount).toBe(2);
    expect(res.creatures.map((c) => c.id).sort()).toEqual([wildfire.id, volcanic.id].sort());
    expect(creatureMatchesPool(wildfire, 'custom', emptyBuild(), index, new Set(ids))).toBe(true);
    expect(creatureMatchesPool(creature('Dragon Scout'), 'custom', emptyBuild(), index, new Set(ids))).toBe(false);

    const empty = resolveCandidatePool({
      data, index, build: emptyBuild(), mode: 'custom', customIds: [], hardMaxRd: null,
    });
    expect(empty.eligibleCount).toBe(0);
    expect(empty.creatures.length).toBe(0);
    expect(empty.totalCount).toBe(1362);
    expect(empty.poolLabel).toBe('Custom pool');
  });

  it('maps trait owners and filters theme traits correctly', () => {
    const owners = traitOwnerIds(data);
    const wildfire = creature('Wildfire Efreet');
    expect(owners.get(wildfire.traitId)).toContain(wildfire.id);
    for (const c of data.creatures) {
      if (c.traitId) expect(owners.get(c.traitId)).toContain(c.id);
    }

    const ashes = index.traitById.get(wildfire.traitId)!;
    const bland: Trait = { ...ashes, name: 'Bland Trait', text: 'Nothing thematic here.' };
    const poolWithOwner = new Set([wildfire.id]);
    const emptyPool = new Set<string>();

    expect(poolTraitAllowed(bland, { mode: 'theme:poison', poolCreatureIds: poolWithOwner })).toBe(true);
    expect(poolTraitAllowed(bland, { mode: 'theme:poison', poolCreatureIds: emptyPool })).toBe(false);
    expect(poolTraitAllowed(bland, { mode: 'all', poolCreatureIds: emptyPool })).toBe(true);
    expect(poolTraitAllowed(bland, { mode: 'class:Chaos', poolCreatureIds: emptyPool })).toBe(true);
    expect(poolTraitAllowed(bland, { mode: 'custom', poolCreatureIds: emptyPool })).toBe(true);

    const poisonKeyword: Trait = { ...bland, text: 'Afflicts the target with Poisoned.' };
    expect(poolTraitAllowed(poisonKeyword, { mode: 'theme:poison', poolCreatureIds: emptyPool })).toBe(true);

    const master = data.traits.find((t) => t.name === 'Master of Efreets')!;
    const masterNoKeyword: Trait = { ...master, name: 'Master of Efreets', text: 'No keyword in this text.' };
    expect(poolTraitAllowed(masterNoKeyword, { mode: 'theme:burning', poolCreatureIds: emptyPool })).toBe(true);
    expect(poolTraitAllowed(masterNoKeyword, { mode: 'efreet-burning', poolCreatureIds: emptyPool })).toBe(true);
    expect(poolTraitAllowed(masterNoKeyword, { mode: 'theme:poison', poolCreatureIds: emptyPool })).toBe(false);

    expect(poolTraitAllowed(bland, {
      mode: 'theme:poison', poolCreatureIds: emptyPool, requiredTraitIds: [bland.id],
    })).toBe(true);

    const burningTrait: Trait = { ...bland, text: 'Afflicts enemies with Burning.' };
    expect(poolTraitAllowed(burningTrait, { mode: 'theme:burning', poolCreatureIds: emptyPool })).toBe(true);
    expect(poolTraitAllowed(burningTrait, { mode: 'efreet-burning', poolCreatureIds: emptyPool })).toBe(true);

    // Archetype themes are tag-driven too.
    const dodgeTrait: Trait = { ...bland, name: 'Dodge Test', text: 'Has an independent 25% chance to dodge attacks.' };
    expect(archetypeTraitMatches(dodgeTrait, 'dodge')).toBe(true);
    expect(poolTraitAllowed(dodgeTrait, { mode: 'theme:dodge', poolCreatureIds: emptyPool })).toBe(true);
    expect(poolTraitAllowed(burningTrait, { mode: 'theme:resurrect', poolCreatureIds: emptyPool })).toBe(false);
    const resurrectTrait: Trait = { ...bland, name: 'Revive Test', text: 'When this creature dies, resurrect it with 50% Health.' };
    expect(archetypeTraitMatches(resurrectTrait, 'resurrect')).toBe(true);
  });
});
